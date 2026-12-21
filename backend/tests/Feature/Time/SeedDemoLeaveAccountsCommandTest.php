<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\Time\Models\LeaveAccount;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeaveType;
use App\Modules\Time\Services\LeaveBalanceService;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\PeopleScenario;
use Tests\TestCase;

/**
 * BUG-0135: demo employees 1-6 had no annual leave account/opening balance,
 * while migrated employees were covered by leave_openings. The Time-owned
 * demo seed must open accounts and append an idempotent opening GRANT through
 * the owning services, without ever auto-opening an account on read.
 */
final class SeedDemoLeaveAccountsCommandTest extends TestCase
{
    use RefreshDatabase;

    private FrozenClock $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FrozenClock('2026-12-15T01:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        config()->set('hrms.default_timezone', 'Asia/Shanghai');
    }

    public function test_it_opens_annual_accounts_and_opening_grants_for_demo_employees_idempotently(): void
    {
        $this->annualType('15.00');
        $scenario = new PeopleScenario($this->clock);
        $one = $this->employment($scenario, 'DEMO-0001');
        $two = $this->employment($scenario, 'DEMO-0002');
        $unrelated = $this->employment($scenario, 'DEMO-9999');

        $this->artisan('time:seed-demo', ['--employee-no' => ['DEMO-0001', 'DEMO-0002']])
            ->assertSuccessful();

        $annual = LeaveType::query()->where('code', 'ANNUAL')->firstOrFail();
        $this->assertSame(2, LeaveAccount::query()->where('leave_type_id', $annual->id)->count());
        $this->assertDatabaseHas('leave_accounts', [
            'employment_id' => $one->id,
            'leave_type_id' => $annual->id,
            'opened_on' => '2026-01-01',
        ]);
        $this->assertDatabaseHas('leave_accounts', [
            'employment_id' => $two->id,
            'leave_type_id' => $annual->id,
        ]);
        $this->assertDatabaseMissing('leave_accounts', ['employment_id' => $unrelated->id]);

        $grants = LeaveLedgerEntry::query()->where('source_type', 'DEMO_OPENING')->get();
        $this->assertCount(2, $grants);
        $this->assertSame(7200, (int) $grants->first()->quantity_minutes);

        // Re-running must not duplicate the account or the opening ledger row.
        $this->artisan('time:seed-demo', ['--employee-no' => ['DEMO-0001', 'DEMO-0002']])
            ->assertSuccessful();
        $this->assertSame(2, LeaveAccount::query()->where('leave_type_id', $annual->id)->count());
        $this->assertSame(2, LeaveLedgerEntry::query()->where('source_type', 'DEMO_OPENING')->count());

        $balances = app(LeaveBalanceService::class)->outstanding((int) $one->id, '2026-12-15');
        $this->assertCount(1, $balances);
        $this->assertSame('ANNUAL', $balances[0]['leave_type_code']);
        $this->assertSame(7200, $balances[0]['balance_minutes']);
        $this->assertSame('15.00', $balances[0]['balance_days']);

        // Reading an employee without an account still returns an empty set and
        // never creates an account as a side effect.
        $this->assertSame([], app(LeaveBalanceService::class)->outstanding((int) $unrelated->id, '2026-12-15'));
        $this->assertDatabaseMissing('leave_accounts', ['employment_id' => $unrelated->id]);
    }

    public function test_it_fails_clearly_when_the_annual_leave_type_is_missing(): void
    {
        $this->artisan('time:seed-demo')
            ->expectsOutputToContain('ANNUAL')
            ->assertFailed();

        $this->assertSame(0, LeaveAccount::query()->count());
    }

    public function test_outstanding_includes_a_reservation_effective_before_account_opened_on(): void
    {
        $scenario = new PeopleScenario($this->clock);
        $employment = $this->employment($scenario, 'FUTURE-ACCOUNT-RESERVATION');
        $annual = LeaveType::query()->create([
            'code' => 'ANNUAL',
            'name' => 'Annual',
            'unit' => 'MINUTES',
            'status' => 'ACTIVE',
        ]);
        LeaveAccount::query()->create([
            'employment_id' => $employment->id,
            'leave_type_id' => $annual->id,
            'opened_on' => '2026-12-01',
        ]);
        LeaveLedgerEntry::query()->create([
            'employment_id' => $employment->id,
            'leave_type_id' => $annual->id,
            'account' => 'RESERVE',
            'quantity_minutes' => -480,
            'business_date' => '2026-11-20',
            'effective_on' => '2026-11-20',
            'source_type' => 'TEST',
            'source_id' => 'future-account-reservation',
            'reason' => 'Synthetic reservation visibility regression',
            'entry_hash' => hash('sha256', 'future-account-reservation'),
            'recorded_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
        ]);

        $balances = app(LeaveBalanceService::class)->outstanding((int) $employment->id, '2026-11-23');

        $this->assertCount(1, $balances);
        $this->assertSame(-480, $balances[0]['balance_minutes']);
    }

    public function test_it_refuses_to_run_in_production(): void
    {
        $this->app['env'] = 'production';

        $this->artisan('time:seed-demo')->assertFailed();
        $this->assertSame(0, LeaveAccount::query()->count());
    }

    private function annualType(string $entitlementDays): LeaveType
    {
        return LeaveType::query()->create([
            'code' => 'ANNUAL',
            'name' => '年假',
            'is_statutory' => true,
            'is_annual' => true,
            'unit' => 'DAY',
            'status' => 'ACTIVE',
            'annual_entitlement_days' => $entitlementDays,
            'requires_attachment' => false,
            'allow_negative' => false,
            'expiry_rule_json' => null,
            'legal_basis' => 'Synthetic legal basis',
            'version' => 1,
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);
    }

    private function employment(PeopleScenario $scenario, string $employeeNo): \App\Modules\People\Models\Employment
    {
        $org = \App\Modules\Organization\Models\OrgUnit::query()->first()
            ?? $scenario->orgUnit('SEED-DEMO-ORG');
        $employment = $scenario->employment($scenario->person(['legal_name' => '合成 '.$employeeNo]), $employeeNo);
        $scenario->assignment($employment, $org);

        return $employment;
    }
}
