<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The forward-only Step 7 authorization migration must remove the obsolete
 * employee self-service grants without deleting accounts, employments or audit
 * history and without downgrading a mixed management account.
 */
final class EmployeeSelfServiceRetirementMigrationTest extends TestCase
{
    private const MIGRATION = '2026_11_29_000200_retire_employee_self_service.php';

    protected function setUp(): void
    {
        parent::setUp();

        $this->assertSame('sqlite', DB::connection()->getDriverName());
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());
        $paths = glob(database_path('migrations/*.php')) ?: [];
        $previousMigrations = array_values(array_filter(
            $paths,
            static fn (string $path): bool => strcmp(basename($path), self::MIGRATION) < 0,
        ));
        $this->artisan('migrate', ['--path' => $previousMigrations, '--realpath' => true])->assertSuccessful();
    }

    public function test_pure_employee_keeps_account_security_but_loses_self_business_grants(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $this->role($user, 'EMPLOYEE');
        $this->binding($user, 'iam.session.manage', 'P0_PUBLIC');
        $this->binding($user, 'time.leave.request', 'P0_PUBLIC');
        $this->binding($user, 'payroll.payslip.read.self', 'P3_RESTRICTED');
        $this->rolePage('EMPLOYEE', 'leave');
        $this->rolePage('EMPLOYEE', 'workspace');
        $this->rolePage('EMPLOYEE', 'account');

        $this->migrateUp();

        $fresh = $user->fresh();
        $this->assertNotNull($fresh, 'The account must survive.');
        $this->assertSame(2, (int) $fresh->auth_version);

        $active = $this->activeCapabilities($fresh);
        $this->assertContains('iam.session.manage', $active);
        $this->assertNotContains('time.leave.request', $active);
        $this->assertNotContains('payroll.payslip.read.self', $active);
        $this->assertSame(
            ['iam.session.manage'],
            array_values(array_unique($active)),
            'Only the intrinsic session capability may survive.',
        );

        // Role history is retained: the old version and the replayed version.
        $this->assertSame(1, DB::table('user_roles')->where('user_id', $user->id)->where('auth_version', 1)->count());
        $this->assertSame(1, DB::table('user_roles')->where('user_id', $user->id)->where('auth_version', 2)->count());
        $this->assertSame(['account', 'workspace'], DB::table('role_pages')->where('role_code', 'EMPLOYEE')->orderBy('page_code')->pluck('page_code')->all());
    }

    public function test_mixed_management_account_keeps_its_management_grants_and_is_not_escalated(): void
    {
        $user = User::factory()->create(['auth_version' => 4]);
        $this->role($user, 'EMPLOYEE');
        $this->role($user, 'HR_ADMIN');
        $this->binding($user, 'iam.session.manage', 'P0_PUBLIC');
        $this->binding($user, 'time.leave.request', 'P0_PUBLIC');
        $this->binding($user, 'people.employee.read', 'P2_SENSITIVE', 'ROLE_HR_ADMIN', AnchorType::COMPANY);
        $this->binding($user, 'people.employee.manage', 'P2_SENSITIVE', 'ROLE_HR_ADMIN', AnchorType::COMPANY);

        $this->migrateUp();

        $fresh = $user->fresh();
        $this->assertSame(5, (int) $fresh->auth_version);
        $active = $this->activeCapabilities($fresh);

        $this->assertContains('people.employee.read', $active);
        $this->assertContains('people.employee.manage', $active);
        $this->assertContains('iam.session.manage', $active);
        $this->assertNotContains('time.leave.request', $active);

        $this->assertSame(
            ['COMPANY'],
            array_values(array_unique(DB::table('authority_bindings')
                ->where('principal_id', $user->id)
                ->where('auth_version', 5)
                ->whereIn('capability_code', ['people.employee.read', 'people.employee.manage'])
                ->pluck('anchor_type')
                ->all())),
            'A management grant keeps its original anchor; no auto-escalation.',
        );
        $this->assertSame(2, DB::table('user_roles')->where('user_id', $user->id)->where('auth_version', 5)->count());
    }

    public function test_migration_is_idempotent_and_preserves_audit_history(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $this->role($user, 'EMPLOYEE');
        $this->binding($user, 'iam.session.manage', 'P0_PUBLIC');
        $this->binding($user, 'time.leave.request', 'P0_PUBLIC');

        DB::table('audit_events')->insert([
            'actor_user_id' => (int) $user->id,
            'actor_type' => 'USER',
            'action' => 'user.created',
            'aggregate_type' => 'user',
            'aggregate_id' => (string) $user->id,
            'occurred_at' => now('UTC'),
        ]);

        $this->migrateUp();
        $first = (int) $user->fresh()->auth_version;

        // Replaying the same forward migration must not bump the version again.
        $this->migrateUp();
        $this->assertSame($first, (int) $user->fresh()->auth_version);
        $this->assertDatabaseHas('audit_events', ['actor_user_id' => (int) $user->id, 'action' => 'user.created']);
    }

    private function migrateUp(): void
    {
        $path = database_path('migrations/'.self::MIGRATION);
        $migration = require $path;
        $migration->up();
    }

    /** @return list<string> */
    private function activeCapabilities(User $user): array
    {
        return DB::table('authority_bindings')
            ->where('principal_id', $user->id)
            ->where('auth_version', (int) $user->auth_version)
            ->where('valid_to', '>', now('UTC'))
            ->pluck('capability_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
    }

    private function role(User $user, string $code): void
    {
        DB::table('user_roles')->insert([
            'user_id' => (int) $user->id,
            'role_code' => $code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '9999-12-31 00:00:00',
            'granted_by' => null,
            'reason' => 'TEST',
            'auth_version' => (int) $user->auth_version,
            'created_at' => now(),
        ]);
    }

    private function binding(
        User $user,
        string $capability,
        string $profile,
        string $purpose = 'ROLE_EMPLOYEE',
        AnchorType $anchor = AnchorType::SELF,
    ): AuthorityBinding {
        return AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor($anchor, null, FieldProfile::from($profile))
            ->create([
                'capability_code' => $capability,
                'purpose_code' => $purpose,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '9999-12-31 00:00:00',
            ]);
    }

    private function rolePage(string $role, string $page): void
    {
        DB::table('role_pages')->insert([
            'role_code' => $role,
            'page_code' => $page,
            'created_at' => now(),
        ]);
    }
}
