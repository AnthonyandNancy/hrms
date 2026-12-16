<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Organization\Authorization\EloquentOrganizationScopeDirectory;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\FieldProfile;
use Tests\Support\PeopleTestCase;
use Tests\Support\TestPrincipal;

/**
 * BUG-0129 full HTTP regression: a multi-role administrator holding both
 * COMPANY and ORG_UNIT grants must be able to read employee details, the
 * employment timeline, profile subresources and archive/restore without a
 * 500 from an invalid `employments.org_unit_id` predicate.
 */
final class MultiRoleAdminEmployeeDetailTest extends PeopleTestCase
{
    public function test_multi_role_admin_employee_detail_timeline_profile_and_archive_do_not_500(): void
    {
        $scenario = $this->scenario();
        $mineOrg = $scenario->orgUnit('MRA-MINE');
        $otherOrg = $scenario->orgUnit('MRA-OTHER');

        $inScope = $scenario->employment($scenario->person(['legal_name' => '合成范围内员工']), 'MRA-0001');
        $scenario->assignment($inScope, $mineOrg);
        $outScope = $scenario->employment($scenario->person(['legal_name' => '合成范围外员工']), 'MRA-0002');
        $scenario->assignment($outScope, $otherOrg);

        $this->useRealAuthorization($mineOrg->id, COMPANY: true);

        $this->getJson("/v1/employees/{$inScope->id}?as_of=2026-11-23")
            ->assertOk()
            ->assertJsonPath('data.employment_id', (int) $inScope->id);

        $this->getJson("/v1/employments/{$inScope->id}/timeline")
            ->assertOk();

        foreach (['education', 'experiences', 'contacts', 'certificates', 'change_requests'] as $resource) {
            $this->getJson("/v1/employees/{$inScope->id}/{$resource}")
                ->assertOk();
        }

        // Out-of-scope employee remains invisible (404), a COMPANY grant for
        // read would widen it; this test omits COMPANY for the org-only check
        // via a second user below.
        $this->deleteJson("/v1/employees/{$inScope->id}", ['reason' => '合成多角色管理员归档'])
            ->assertOk()
            ->assertJsonPath('data.archive_reason', '合成多角色管理员归档');

        $this->postJson("/v1/employees/{$inScope->id}/restore")
            ->assertOk()
            ->assertJsonPath('data.archived_at', null);
    }

    public function test_org_only_specialist_reads_in_scope_subresources_and_never_out_of_scope_rows(): void
    {
        $scenario = $this->scenario();
        $mineOrg = $scenario->orgUnit('MRA2-MINE');
        $otherOrg = $scenario->orgUnit('MRA2-OTHER');
        $inScope = $scenario->employment($scenario->person(), 'MRA2-0001');
        $scenario->assignment($inScope, $mineOrg);
        $outScope = $scenario->employment($scenario->person(), 'MRA2-0002');
        $scenario->assignment($outScope, $otherOrg);

        $this->useRealAuthorization($mineOrg->id, COMPANY: false);

        // BUG-0157: an ORG_UNIT specialist opens the directory and employee
        // detail within their authorized organization; out-of-scope rows stay
        // hidden as 404 and never leak existence.
        $list = $this->getJson('/v1/employees?as_of=2026-11-23')->assertOk();
        $employmentIds = array_column($list->json('data.items'), 'employment_id');
        $this->assertContains((int) $inScope->id, $employmentIds);
        $this->assertNotContains((int) $outScope->id, $employmentIds);
        $this->getJson("/v1/employees/{$inScope->id}?as_of=2026-11-23")->assertOk();
        $this->getJson("/v1/employees/{$outScope->id}?as_of=2026-11-23")->assertNotFound();

        // The org-scoped assignment contract must positively resolve the
        // in-scope employment for timeline/profile sub-resources.
        $this->getJson("/v1/employments/{$inScope->id}/timeline")->assertOk();
        $this->getJson("/v1/employees/{$inScope->id}/education")->assertOk();
        $this->getJson("/v1/employees/{$inScope->id}/certificates")->assertOk();

        // Out-of-scope employments remain hidden as 404.
        $this->getJson("/v1/employments/{$outScope->id}/timeline")->assertNotFound();
        $this->getJson("/v1/employees/{$outScope->id}/education")->assertNotFound();
        $this->getJson("/v1/employees/{$outScope->id}/certificates")->assertNotFound();
    }

    private function useRealAuthorization(int $orgUnitId, bool $COMPANY): void
    {
        $this->app->bind(PersonEmploymentDirectory::class, EloquentPersonEmploymentDirectory::class);
        $this->app->bind(OrganizationScopeDirectory::class, EloquentOrganizationScopeDirectory::class);
        $this->app->forgetInstance(\App\Shared\Authorization\Authorizer::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        $this->app['router']->aliasMiddleware('mfa.step-up', \App\Modules\IAM\Http\Middleware\RequireMfaStepUp::class);
        $this->app['router']->aliasMiddleware('mfa.enrolled', \App\Modules\IAM\Http\Middleware\RequireMfaEnrollment::class);
        config(['iam.mfa.enabled' => false]);

        $user = User::factory()->create([
            'auth_version' => 1,
            'status' => User::STATUS_ACTIVE,
            'mfa_enrolled_at' => $this->clock->now(),
        ]);

        $capabilities = [
            'people.employee.read',
            'people.employee.manage',
            'people.employee.archive',
            'people.employee.restore',
            'people.document.read',
            'people.document.download',
        ];
        foreach ($capabilities as $capability) {
            $this->bind($user, $capability, AnchorType::ORG_UNIT, $orgUnitId, FieldProfile::P2_SENSITIVE);
            if ($COMPANY) {
                $this->bind($user, $capability, AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE);
            }
        }

        $principal = new TestPrincipal(userId: (int) $user->id, employmentId: 9999, authVersion: 1, mfa: true);
        $this->app->instance(\App\Modules\IAM\Contracts\Principal::class, $principal);
        $this->app->instance(\App\Shared\Auth\AuthenticatedPrincipal::class, $principal);
        $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->set($principal);
        $this->app->instance(TestPrincipal::class, $principal);
    }

    private function bind(User $user, string $capability, AnchorType $anchor, ?int $anchorId, FieldProfile $profile): void
    {
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor($anchor, $anchorId, $profile)
            ->create([
                'capability_code' => $capability,
                'purpose_code' => 'TEST_MULTI_ROLE_ADMIN',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
    }
}
