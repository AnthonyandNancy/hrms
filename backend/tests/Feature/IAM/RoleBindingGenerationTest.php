<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\PermissionAdminService;
use App\Modules\IAM\Services\RoleAdminService;
use App\Modules\IAM\Services\UserRoleBindingService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Http\Request;
use Tests\Feature\Authorization\AuthorizationTestSupport;

/**
 * Step 2 / BUG-0148 (D1=A): historical generations stay physically ACTIVE as
 * immutable history, while current-generation reads/writes/deletes only see
 * auth_version = users.auth_version rows.
 */
final class RoleBindingGenerationTest extends AuthorizationTestSupport
{
    public function test_repeated_put_and_clear_keep_current_generation_consistent_and_history_intact(): void
    {
        $actor = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedRole('GENERATION_ROLE', 'people.employee.read');
        $service = app(UserRoleBindingService::class);

        $first = $service->replace(
            (int) $target->id,
            1,
            $this->publishedCatalogVersion(),
            [[
                'role_code' => 'GENERATION_ROLE',
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ]],
            'Synthetic first generation binding',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );
        $bindingId = (string) $first['bindings'][0]['binding_id'];
        $this->assertSame(2, $first['auth_version']);
        $this->assertSame(1, $this->activeCurrentGenerationCount($target, 'GENERATION_ROLE'));

        // D1=A: the previous generation stays physically ACTIVE as immutable history.
        $this->assertSame(1, UserRole::query()
            ->where('user_id', (int) $target->id)
            ->where('role_code', 'GENERATION_ROLE')
            ->where('auth_version', '<', (int) $target->fresh()->auth_version)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->count());

        // Re-save the same binding id/window.
        $second = $service->replace(
            (int) $target->id,
            (int) $first['row_version'],
            $this->publishedCatalogVersion(),
            [[
                'binding_id' => $bindingId,
                'role_code' => 'GENERATION_ROLE',
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ]],
            'Synthetic repeated binding save',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );
        $this->assertSame(1, $this->activeCurrentGenerationCount($target, 'GENERATION_ROLE'));
        $this->assertCount(1, $service->list($target->fresh())['current']);

        // Replace with a fresh currently-effective window without binding_id.
        $third = $service->replace(
            (int) $target->id,
            (int) $second['row_version'],
            $this->publishedCatalogVersion(),
            [[
                'role_code' => 'GENERATION_ROLE',
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-03-01',
            ]],
            'Synthetic new window binding',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );
        $this->assertSame(1, $this->activeCurrentGenerationCount($target, 'GENERATION_ROLE'));
        $newWindowStart = UserRole::query()
            ->where('user_id', (int) $target->id)
            ->where('role_code', 'GENERATION_ROLE')
            ->where('auth_version', (int) $third['auth_version'])
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->value('valid_from');
        $this->assertSame('2026-11-23', \Carbon\CarbonImmutable::parse((string) $newWindowStart)->utc()->toDateString());

        // Clear all bindings: the current generation has zero ACTIVE rows while
        // previous generations remain as history.
        $cleared = $service->replace(
            (int) $target->id,
            (int) $third['row_version'],
            $this->publishedCatalogVersion(),
            [],
            'Synthetic clear all bindings',
            (int) $actor->id,
            Request::create('/test', 'PUT'),
        );
        $this->assertSame(0, $this->activeCurrentGenerationCount($target, 'GENERATION_ROLE'));
        $this->assertSame([], $service->list($target->fresh())['current']);
        $this->assertGreaterThanOrEqual(
            2,
            UserRole::query()
                ->where('user_id', (int) $target->id)
                ->where('role_code', 'GENERATION_ROLE')
                ->where('auth_version', '<', (int) $target->fresh()->auth_version)
                ->where('state', 'ACTIVE')
                ->whereNull('revoked_at')
                ->count(),
            'D1=A keeps previous generation rows physically ACTIVE as immutable history.',
        );
        $this->assertSame($cleared['auth_version'], (int) $target->fresh()->auth_version);

        $deleted = app(RoleAdminService::class)->delete('GENERATION_ROLE');
        $this->assertTrue($deleted['deleted']);
        $this->assertDatabaseMissing('roles', ['code' => 'GENERATION_ROLE']);
    }

    public function test_permission_impact_and_role_preview_ignore_old_generation_active_rows(): void
    {
        $actor = $this->roleManager();
        $target = User::factory()->create(['auth_version' => 2, 'row_version' => 1, 'status' => User::STATUS_ACTIVE]);
        $role = Role::query()->create([
            'code' => 'OLD_GEN_IMPACT_ROLE',
            'name' => 'Old generation impact role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => (int) $actor->id,
            'purpose' => 'Synthetic old generation impact fixture',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        // Only an old-generation ACTIVE row exists; it must not count.
        UserRole::query()->create([
            'user_id' => (int) $target->id,
            'role_code' => $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'granted_by' => null,
            'reason' => 'Old generation history row',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);

        $capability = \App\Modules\IAM\Models\Capability::query()->whereKey('people.employee.read')->firstOrFail();
        $impact = app(PermissionAdminService::class)->impact($capability);
        $this->assertNotContains((int) $target->id, $impact['user_ids']);
        $this->assertSame(0, $impact['user_count']);

        $roles = app(RoleAdminService::class)->list();
        $row = collect($roles)->firstWhere('code', $role->code);
        $this->assertNotNull($row);
        $this->assertSame(0, $row['member_count']);
        $this->assertSame(0, $row['active_member_count']);

        // The change preview also derives users from active role bindings.
        $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->set(
            $this->actingAsUser($actor, 1, mfa: true, sessionId: 'preview-session')
        );
        $response = app(\App\Modules\IAM\Http\Controllers\AuthorizationPreviewController::class)->preview(
            Request::create('/v1/system/authorization/preview-change', 'POST', [
                'change_type' => 'ROLE',
                'role_code' => $role->code,
            ])
        );
        $payload = json_decode((string) $response->getContent(), true);
        $this->assertSame(0, (int) ($payload['data']['affected_user_count'] ?? -1));
    }

    public function test_migration_repair_revokes_current_generation_duplicates_and_keeps_history(): void
    {
        $target = User::factory()->create(['auth_version' => 2, 'row_version' => 1]);
        $this->seedRole('MIGRATION_DUP_ROLE', 'people.employee.read');

        $oldActive = UserRole::query()->create([
            'binding_key' => '01J0000000000000000000MIG1',
            'user_id' => (int) $target->id,
            'role_code' => 'MIGRATION_DUP_ROLE',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'granted_by' => null,
            'reason' => 'Old generation history row',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        $currentLow = UserRole::query()->create([
            'binding_key' => '01J0000000000000000000DUP1',
            'user_id' => (int) $target->id,
            'role_code' => 'MIGRATION_DUP_ROLE',
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Current generation duplicate one',
            'auth_version' => 2,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        $currentHigh = UserRole::query()->create([
            'binding_key' => '01J0000000000000000000DUP2',
            'user_id' => (int) $target->id,
            'role_code' => 'MIGRATION_DUP_ROLE',
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Current generation duplicate two',
            'auth_version' => 2,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);

        $migration = require database_path('migrations/2026_12_16_000200_repair_historical_user_roles.php');
        $migration->up();

        $this->assertSame('ACTIVE', (string) $currentLow->fresh()->state);
        $this->assertNull($currentLow->fresh()->revoked_at);
        $this->assertSame('REVOKED', (string) $currentHigh->fresh()->state);
        $this->assertNotNull($currentHigh->fresh()->revoked_at);
        $this->assertSame(2, (int) $currentHigh->fresh()->row_version);
        $this->assertSame('ACTIVE', (string) $oldActive->fresh()->state, 'Historical generation rows must not be modified under D1=A.');
        $this->assertNull($oldActive->fresh()->revoked_at);
        $this->assertSame(3, UserRole::query()->where('user_id', (int) $target->id)->count());
    }

    private function activeCurrentGenerationCount(User $user, string $roleCode): int
    {
        $version = (int) $user->fresh()->auth_version;

        return UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('role_code', $roleCode)
            ->where('auth_version', $version)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->count();
    }

    private function roleManager(): User
    {
        $actor = User::factory()->create(['auth_version' => 1, 'status' => User::STATUS_ACTIVE]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);

        return $actor;
    }

    private function seedRole(string $code, string $capability): void
    {
        Role::query()->create([
            'code' => $code,
            'name' => $code,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic generation test role',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $code,
            'capability_code' => $capability,
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
    }

    private function publishedCatalogVersion(): int
    {
        return (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version');
    }
}
