<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class PermissionPreviewApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(Clock::class, new FrozenClock('2026-11-26T09:00:00Z'));
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic preview baseline'])
            ->assertExitCode(0);
    }

    public function test_preview_reports_visible_pages_and_explicit_denial_reasons(): void
    {
        [, $headers] = $this->viewer(true);
        $target = User::factory()->create(['auth_version' => 1]);
        $this->previewRole();
        $assignment = UserRole::query()->create([
            'user_id' => (int) $target->id,
            'role_code' => 'HR_SPECIALIST',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'granted_by' => 10,
            'reason' => 'Synthetic preview test',
            'auth_version' => 1,
            'created_at' => now(),
        ]);
        foreach (['hr-employees', 'employee-detail'] as $pageCode) {
            RolePage::query()->updateOrCreate(
                ['role_code' => 'HR_SPECIALIST', 'page_code' => $pageCode],
                ['created_at' => now()],
            );
        }
        AuthorityBinding::factory()
            ->forPrincipal((int) $target->id, (int) $target->auth_version)
            ->anchor(AnchorType::ORG_UNIT, 101, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => 'people.employee.read',
                'purpose_code' => 'role-preview-fixture',
                'source_type' => 'ROLE',
                'source_binding_key' => $assignment->binding_key,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $target->id, (int) $target->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'iam.user.read',
                'purpose_code' => 'direct-preview-fixture',
                'source_binding_key' => '',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2026-11-27 00:00:00',
            ]);

        $data = $this->getJson('/v1/users/'.$target->id.'/permissions-preview', $headers)->assertOk()->json('data');

        $this->assertSame($data['grants'], $data['actions']);
        $this->assertSame(['iam.user.read', 'people.employee.read'], $data['action_codes']);
        $this->assertSame([
            'capability' => 'iam.user.read',
            'anchor_type' => 'COMPANY',
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
            'purpose_code' => 'direct-preview-fixture',
            'valid_from' => '2026-01-01',
            'valid_to' => '2026-11-27',
            'source_role' => null,
            'source_binding_key' => '',
        ], $data['grants'][0]);
        $this->assertSame([
            'capability' => 'people.employee.read',
            'anchor_type' => 'ORG_UNIT',
            'anchor_id' => 101,
            'field_profile' => 'P2_SENSITIVE',
            'purpose_code' => 'role-preview-fixture',
            'valid_from' => '2026-01-01',
            'valid_to' => '2027-01-01',
            'source_role' => 'HR_SPECIALIST',
            'source_binding_key' => $assignment->binding_key,
        ], $data['grants'][1]);
        $this->assertSame([
            'code' => 'HR_SPECIALIST',
            'name' => 'Synthetic preview role',
            'valid_from' => '2026-01-01',
            'valid_to' => null,
        ], $data['roles'][0]);
        $this->assertArrayNotHasKey('wildcard', $data['grants'][0]);
        $this->assertArrayNotHasKey('wildcard', $data['grants'][1]);

        $paths = array_column($data['pages'], 'path');
        $detail = $this->pageByCode($data['pages'], 'employee-detail');
        $compiled = app(RegisteredResourceCatalog::class)->find('employee-detail');

        $this->assertNotNull($compiled);
        $this->assertSame($data['pages'], $data['accessible_pages']);
        $this->assertContains('/hr/employees', $paths);
        $this->assertContains('/hr/employees/:id', $paths);
        $this->assertNotContains('/payroll/runs', $paths);
        $this->assertSame($compiled['required_apis'], $detail['required_apis']);
        $this->assertContains('GET /v1/employees/{employment_id}', $detail['required_apis']);
        $this->assertContains('POST /v1/employments/{employment_id}/assignments', $detail['required_apis']);
        $this->assertSame('员工档案', $detail['menu_group']);

        $denied = $this->deniedByCode($data['denied'], 'payroll');
        $this->assertSame('PAGE_NOT_GRANTED', $denied['reason'] ?? null);
        $this->assertContains('people.employee.read', array_column($data['actions'], 'capability'));
        $this->assertSame(['HR_SPECIALIST'], array_column($data['roles'], 'code'));
    }

    public function test_preview_marks_only_wildcard_expansions_while_preserving_role_sources(): void
    {
        [$viewer, $headers] = $this->viewer(true);
        $target = User::factory()->create(['auth_version' => 1]);
        $role = Role::query()->create([
            'code' => 'PREVIEW_WILDCARD',
            'name' => 'Synthetic wildcard preview role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'purpose' => 'Synthetic wildcard permission preview role.',
            'expires_at' => null,
        ]);
        $assignment = UserRole::query()->create([
            'user_id' => (int) $target->id,
            'role_code' => $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => (int) $viewer->id,
            'reason' => 'Synthetic wildcard preview assignment',
            'auth_version' => (int) $target->auth_version,
            'state' => 'ACTIVE',
            'created_at' => now(),
        ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $target->id, (int) $target->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => '*',
                'purpose_code' => 'wildcard-preview-fixture',
                'source_type' => 'ROLE',
                'source_binding_key' => $assignment->binding_key,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $target->id, (int) $target->auth_version)
            ->anchor(AnchorType::ORG_UNIT, 204, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'people.employee.read',
                'purpose_code' => 'concrete-preview-fixture',
                'source_type' => 'ROLE',
                'source_binding_key' => $assignment->binding_key,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);

        $data = $this->getJson('/v1/users/'.$target->id.'/permissions-preview', $headers)
            ->assertOk()
            ->json('data');
        $sameCapability = array_values(array_filter(
            $data['grants'],
            static fn (array $grant): bool => $grant['capability'] === 'people.employee.read',
        ));
        $wildcardExpansion = array_values(array_filter(
            $sameCapability,
            static fn (array $grant): bool => ($grant['wildcard'] ?? false) === true,
        ));
        $concreteGrant = array_values(array_filter(
            $sameCapability,
            static fn (array $grant): bool => ! array_key_exists('wildcard', $grant),
        ));

        $this->assertTrue($data['wildcard']);
        $this->assertSame($data['grants'], $data['actions']);
        $this->assertCount(1, $wildcardExpansion);
        $this->assertSame('COMPANY', $wildcardExpansion[0]['anchor_type']);
        $this->assertSame('PREVIEW_WILDCARD', $wildcardExpansion[0]['source_role']);
        $this->assertSame($assignment->binding_key, $wildcardExpansion[0]['source_binding_key']);
        $this->assertCount(1, $concreteGrant);
        $this->assertSame(204, $concreteGrant[0]['anchor_id']);
        $this->assertSame('PREVIEW_WILDCARD', $concreteGrant[0]['source_role']);
        $this->assertSame($assignment->binding_key, $concreteGrant[0]['source_binding_key']);
        $this->assertSame([
            'code' => 'PREVIEW_WILDCARD',
            'name' => 'Synthetic wildcard preview role',
            'valid_from' => '2026-01-01',
            'valid_to' => '2027-01-01',
        ], $data['roles'][0]);
    }

    public function test_granted_page_without_the_required_capability_is_capability_denied(): void
    {
        [, $headers] = $this->viewer(true);
        $target = User::factory()->create(['auth_version' => 1]);
        $this->previewRole();
        UserRole::query()->create([
            'user_id' => (int) $target->id,
            'role_code' => 'HR_SPECIALIST',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => 10,
            'reason' => 'Synthetic preview test',
            'auth_version' => 1,
            'created_at' => now(),
        ]);
        RolePage::query()->updateOrCreate(['role_code' => 'HR_SPECIALIST', 'page_code' => 'hr-employees'], ['created_at' => now()]);

        $data = $this->getJson('/v1/users/'.$target->id.'/permissions-preview', $headers)->assertOk()->json('data');
        $denied = $this->deniedByCode($data['denied'], 'hr-employees');
        $this->assertSame('CAPABILITY_NOT_GRANTED', $denied['reason'] ?? null);
        $this->assertNotContains('/hr/employees', array_column($data['pages'], 'path'));
    }

    public function test_me_permissions_keeps_actions_as_a_string_code_list(): void
    {
        [$actor, $headers] = $this->viewer(true);
        $this->grant($actor, 'people.employee.read', FieldProfile::P1_INTERNAL);

        $actions = $this->getJson('/v1/me/permissions', $headers)
            ->assertOk()
            ->json('data.actions');

        $this->assertSame(['iam.user.read', 'people.employee.read'], $actions);
    }

    public function test_preview_is_capability_guarded(): void
    {
        $target = User::factory()->create(['auth_version' => 1]);
        [, $headers] = $this->viewer(false);

        $this->getJson('/v1/users/'.$target->id.'/permissions-preview', $headers)->assertForbidden();
    }

    /**
     * @param  list<array<string, mixed>>  $pages
     * @return array<string, mixed>
     */
    private function pageByCode(array $pages, string $pageCode): array
    {
        foreach ($pages as $page) {
            if (($page['page_code'] ?? null) === $pageCode) {
                return $page;
            }
        }

        $this->fail("Page {$pageCode} is absent from the preview.");
    }

    /**
     * @param  list<array<string, mixed>>  $denied
     * @return array<string, mixed>
     */
    private function deniedByCode(array $denied, string $pageCode): array
    {
        foreach ($denied as $row) {
            if (($row['page_code'] ?? null) === $pageCode) {
                return $row;
            }
        }

        return [];
    }

    /**
     * @return array{0: User, 1: array<string, string>}
     */
    private function viewer(bool $grantRead): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        if ($grantRead) {
            $this->grant($actor, 'iam.user.read', FieldProfile::P1_INTERNAL);
        }
        $this->people->employmentByUser[(int) $actor->id] = [1];
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }

    private function previewRole(): void
    {
        Role::query()->firstOrCreate(
            ['code' => 'HR_SPECIALIST'],
            [
                'name' => 'Synthetic preview role',
                'kind' => 'NORMAL',
                'status' => 'ACTIVE',
                'purpose' => 'Synthetic permission preview role.',
                'expires_at' => null,
            ],
        );
    }

    private function grant(User $target, string $capability, FieldProfile $profile): void
    {
        AuthorityBinding::factory()
            ->forPrincipal((int) $target->id, (int) $target->auth_version)
            ->anchor(AnchorType::COMPANY, null, $profile)
            ->create([
                'capability_code' => $capability,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
    }
}
