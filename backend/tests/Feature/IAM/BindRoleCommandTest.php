<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\RoleAdminService;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class BindRoleCommandTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app->instance(Clock::class, new FrozenClock('2026-11-24T09:00:00Z'));
        $this->seedTemplateRole('SYSTEM_ADMIN', 'NORMAL');
        $this->seedTemplateRole('SUPER_ADMIN', 'PROTECTED');
    }

    public function test_it_binds_the_complete_system_admin_template_for_a_year(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);

        $this->artisan('iam:bind-role', [
            '--user' => (int) $user->id,
            '--role' => 'SYSTEM_ADMIN',
        ])->assertExitCode(0);

        $version = (int) $user->fresh()->auth_version;
        $expected = RoleTemplateCatalog::find('SYSTEM_ADMIN')->capabilityCodes();
        $bindings = AuthorityBinding::query()
            ->where('principal_id', $user->id)
            ->where('auth_version', $version)
            ->get();

        $this->assertCount(count($expected), $bindings);
        $this->assertNotContains('*', $bindings->pluck('capability_code')->all());
        $this->assertContains('iam.role.read', $bindings->pluck('capability_code')->all());
        $this->assertSame(2, $version);
        foreach ($bindings as $binding) {
            $this->assertSame($binding->capability_code === 'iam.session.manage' ? 'SELF' : 'COMPANY', $binding->anchor_type);
            $this->assertNull($binding->anchor_id);
            $this->assertSame(0, (int) $binding->anchor_key);
            $this->assertLessThanOrEqual(366, (int) $binding->valid_from->diffInDays($binding->valid_to));
            $this->assertSame('2026-11-24 00:00:00', $binding->valid_from->toDateTimeString());
            $this->assertSame('2027-11-25 00:00:00', $binding->valid_to->toDateTimeString());
        }
        $this->assertDatabaseHas('user_roles', ['user_id' => (int) $user->id, 'role_code' => 'SYSTEM_ADMIN']);
    }

    public function test_it_refuses_a_super_admin_binding_longer_than_thirty_days(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);

        $this->artisan('iam:bind-role', [
            '--user' => (int) $user->id,
            '--role' => 'SUPER_ADMIN',
            '--days' => 90,
        ])->assertExitCode(1);

        $this->assertSame(0, AuthorityBinding::query()->count());
    }

    public function test_it_defaults_super_admin_to_thirty_days(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);

        $this->artisan('iam:bind-role', [
            '--user' => (int) $user->id,
            '--role' => 'SUPER_ADMIN',
        ])->assertExitCode(0);

        $binding = AuthorityBinding::query()
            ->where('auth_version', (int) $user->fresh()->auth_version)
            ->sole();
        $this->assertSame(30, (int) $binding->valid_from->diffInDays($binding->valid_to));
    }

    public function test_super_admin_binding_stays_idempotent_after_the_authorization_version_changes(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $arguments = ['--user' => (int) $user->id, '--role' => 'SUPER_ADMIN'];

        $this->artisan('iam:bind-role', $arguments)->assertExitCode(0);
        $versionAfterFirst = (int) $user->fresh()->auth_version;
        $this->artisan('iam:bind-role', $arguments)->assertExitCode(0);

        $this->assertSame($versionAfterFirst, (int) $user->fresh()->auth_version);
        // Snapshot replay intentionally leaves the old generation as history.
        // Only the row bound to the current auth_version counts as live.
        $this->assertSame(1, UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('role_code', 'SUPER_ADMIN')
            ->where('auth_version', $versionAfterFirst)
            ->whereNull('revoked_at')
            ->count());
        $this->assertSame(1, AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('capability_code', '*')
            ->where('auth_version', $versionAfterFirst)
            ->count());
    }

    public function test_it_is_idempotent(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $arguments = ['--user' => (int) $user->id, '--role' => 'SYSTEM_ADMIN'];

        $this->artisan('iam:bind-role', $arguments)->assertExitCode(0);
        $this->artisan('iam:bind-role', $arguments)->assertExitCode(0);

        $expected = count(RoleTemplateCatalog::find('SYSTEM_ADMIN')->capabilityCodes());
        $this->assertSame($expected, AuthorityBinding::query()
            ->where('auth_version', (int) $user->fresh()->auth_version)
            ->count());
        $this->assertSame($expected * 2, AuthorityBinding::query()->count());
    }

    public function test_it_rejects_missing_inactive_or_expired_role_rows_before_writes(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        Role::query()->whereKey('SYSTEM_ADMIN')->delete();
        $this->artisan('iam:bind-role', ['--user' => (int) $user->id, '--role' => 'SYSTEM_ADMIN'])
            ->assertExitCode(1);
        $this->assertSame(0, UserRole::query()->where('user_id', (int) $user->id)->count());

        $role = $this->seedTemplateRole('SYSTEM_ADMIN', 'NORMAL');
        $role->forceFill(['status' => 'DRAFT'])->save();
        $this->artisan('iam:bind-role', ['--user' => (int) $user->id, '--role' => 'SYSTEM_ADMIN'])
            ->assertExitCode(1);
        $this->assertDatabaseMissing('user_roles', ['user_id' => (int) $user->id]);

        $role->forceFill([
            'status' => 'ACTIVE',
            'kind' => 'TEMPORARY',
            'expires_at' => '2026-11-24 12:00:00',
        ])->save();
        $this->artisan('iam:bind-role', ['--user' => (int) $user->id, '--role' => 'SYSTEM_ADMIN'])
            ->assertExitCode(1);
        $this->assertDatabaseMissing('user_roles', ['user_id' => (int) $user->id]);
        $this->assertSame(1, (int) $user->fresh()->auth_version);
    }

    public function test_it_locks_the_role_before_the_user_and_rechecks_idempotency_inside_the_transaction(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $reads = [];
        DB::listen(static function (QueryExecuted $query) use (&$reads): void {
            $sql = strtolower($query->sql);
            if (str_starts_with($sql, 'select') && str_contains($sql, 'from "roles"')) {
                $reads[] = ['table' => 'roles', 'level' => DB::transactionLevel(), 'sql' => $sql];
            }
            if (str_starts_with($sql, 'select') && str_contains($sql, 'from "users"')) {
                $reads[] = ['table' => 'users', 'level' => DB::transactionLevel(), 'sql' => $sql];
            }
        });

        $this->artisan('iam:bind-role', ['--user' => (int) $user->id, '--role' => 'SYSTEM_ADMIN'])
            ->assertExitCode(0);

        $roleReadIndex = null;
        foreach ($reads as $index => $read) {
            if ($read['table'] === 'roles' && $read['level'] > 0) {
                $roleReadIndex = $index;
                break;
            }
        }
        $this->assertNotNull($roleReadIndex);

        $roleLevel = $reads[$roleReadIndex]['level'];
        $userReadIndex = null;
        foreach ($reads as $index => $read) {
            if ($index > $roleReadIndex && $read['table'] === 'users' && $read['level'] === $roleLevel) {
                $userReadIndex = $index;
                break;
            }
        }

        $this->assertNotNull($userReadIndex);
        $this->assertLessThan($userReadIndex, $roleReadIndex);
    }

    public function test_it_refuses_an_unknown_role(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);

        $this->artisan('iam:bind-role', [
            '--user' => (int) $user->id,
            '--role' => 'NOT_A_ROLE',
        ])->assertExitCode(1);

        $this->assertSame(0, AuthorityBinding::query()->count());
    }

    public function test_it_rebinds_after_the_current_generation_binding_expires(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $arguments = ['--user' => (int) $user->id, '--role' => 'SYSTEM_ADMIN'];

        $this->artisan('iam:bind-role', $arguments)->assertExitCode(0);
        $this->assertSame(2, UserRole::query()->where('user_id', (int) $user->id)->count());
        $firstVersion = (int) $user->fresh()->auth_version;

        $this->app->instance(Clock::class, new FrozenClock('2028-01-01T09:00:00Z'));
        $this->artisan('iam:bind-role', $arguments)->assertExitCode(0);

        $this->assertSame(4, UserRole::query()->where('user_id', (int) $user->id)->count());
        $this->assertGreaterThan($firstVersion, (int) $user->fresh()->auth_version);
        $this->assertDatabaseHas('user_roles', [
            'user_id' => (int) $user->id,
            'role_code' => 'SYSTEM_ADMIN',
            'auth_version' => (int) $user->fresh()->auth_version,
            'state' => 'ACTIVE',
        ]);
    }

    public function test_cli_binding_is_clipped_to_the_role_expiry_date(): void
    {
        Role::query()->whereKey('SYSTEM_ADMIN')->update([
            'kind' => 'TEMPORARY',
            'expires_at' => '2026-12-01 00:00:00',
        ]);
        $user = User::factory()->create(['auth_version' => 1]);

        $this->artisan('iam:bind-role', ['--user' => (int) $user->id, '--role' => 'SYSTEM_ADMIN'])
            ->assertExitCode(0);

        $this->assertDatabaseHas('user_roles', [
            'user_id' => (int) $user->id,
            'role_code' => 'SYSTEM_ADMIN',
            'valid_to' => '2026-12-01 00:00:00',
        ]);
        $this->assertSame(0, AuthorityBinding::query()
            ->where('principal_id', (int) $user->id)
            ->where('valid_to', '>', '2026-12-01 00:00:00')
            ->count());
    }

    public function test_disabling_or_deleting_a_role_removes_cli_authority_bindings(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $actor = User::factory()->create(['auth_version' => 1]);
        $this->artisan('iam:bind-role', ['--user' => (int) $user->id, '--role' => 'SYSTEM_ADMIN'])
            ->assertExitCode(0);
        $this->assertGreaterThan(0, AuthorityBinding::query()
            ->where('source_type', 'CLI')
            ->where('purpose_code', 'CLI_SYSTEM_ADMIN')
            ->count());

        app(RoleAdminService::class)->disable('SYSTEM_ADMIN', (int) $actor->id, 'Synthetic disable cleanup.');
        $this->assertSame(0, AuthorityBinding::query()
            ->where('source_type', 'CLI')
            ->where('purpose_code', 'CLI_SYSTEM_ADMIN')
            ->count());
        $this->assertDatabaseHas('user_roles', [
            'user_id' => (int) $user->id,
            'role_code' => 'SYSTEM_ADMIN',
            'state' => 'REVOKED',
        ]);

        app(RoleAdminService::class)->delete('SYSTEM_ADMIN');
        $this->assertDatabaseMissing('roles', ['code' => 'SYSTEM_ADMIN']);
        $this->assertSame(0, AuthorityBinding::query()
            ->where('source_type', 'CLI')
            ->where('purpose_code', 'CLI_SYSTEM_ADMIN')
            ->count());
    }

    public function test_it_is_idempotent_even_when_the_clock_advances(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $arguments = ['--user' => (int) $user->id, '--role' => 'SYSTEM_ADMIN'];

        $this->artisan('iam:bind-role', $arguments)->assertExitCode(0);
        $versionAfterFirst = (int) $user->fresh()->auth_version;

        $this->app->instance(Clock::class, new FrozenClock('2026-11-26T09:00:00Z'));
        $this->artisan('iam:bind-role', $arguments)->assertExitCode(0);

        $expected = count(RoleTemplateCatalog::find('SYSTEM_ADMIN')->capabilityCodes());
        $this->assertSame($expected, AuthorityBinding::query()
            ->where('auth_version', $versionAfterFirst)
            ->count());
        $this->assertSame($expected * 2, AuthorityBinding::query()->count());
        $this->assertSame($versionAfterFirst, (int) $user->fresh()->auth_version);
    }

    private function seedTemplateRole(string $code, string $kind): Role
    {
        return Role::query()->create([
            'code' => $code,
            'name' => 'Synthetic '.$code,
            'kind' => $kind,
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic CLI bind role fixture',
            'expires_at' => null,
        ]);
    }
}
