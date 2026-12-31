<?php

declare(strict_types=1);

namespace Tests\Feature\Time\Http;

use App\Modules\Time\Models\AttendanceDay;
use App\Modules\Time\Models\LeaveAccount;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeaveRequestProjection;
use App\Modules\Time\Models\OvertimePolicyVersion;
use App\Modules\Time\Models\PunchRecord;
use App\Modules\Time\Services\LeaveBalanceService;
use App\Modules\Time\Services\LeaveLedgerService;
use App\Modules\Time\Services\LeavePolicyService;
use Tests\Support\Time\TimeHttpTestCase;
use Tests\Support\Time\TimeTestFixtures;

final class TimeEndpointsTest extends TimeHttpTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->calendar();
    }

    public function test_leave_report_requires_the_contract_date_range(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor(
            userId: 10,
            employmentId: 1,
            scope: 'COMPANY',
            capabilities: ['time.leave.read'],
        ));

        $this->getJson('/v1/time/leave/reports/summary')
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['from', 'to'], 'data.fields');

        $this->getJson('/v1/time/leave/reports/summary?from=2026-12-01&to=2026-12-31')
            ->assertOk();
    }

    public function test_on_behalf_first_write_is_201_and_same_key_replays_the_exact_body_as_200(): void
    {
        $type = $this->leaveType();
        $this->ensureLeavePolicy((int) $type->id);
        $this->people->add(TimeTestFixtures::employment(2, managerEmploymentId: 1));
        $this->people->bindUser(20, 2);
        $this->leaveAccount($type, 2);
        app(LeaveLedgerService::class)->grant(2, (int) $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening');
        $this->actAsHttp(TimeTestFixtures::actor(
            userId: 10,
            employmentId: 1,
            scope: 'COMPANY',
            capabilities: ['time.leave.request.on-behalf'],
        ));
        $payload = [
            'employment_id' => 2,
            'leaveTypeCode' => 'ANNUAL',
            'startDate' => '2026-12-01',
            'endDate' => '2026-12-02',
            'halfDay' => false,
            'reason' => 'Synthetic on-behalf contract request.',
        ];
        $headers = ['Idempotency-Key' => 'on-behalf-contract-replay'];

        $created = $this->postJson('/v1/time/leave/requests/on-behalf', $payload, $headers)
            ->assertCreated()
            ->assertHeaderMissing('Idempotency-Replayed')
            ->assertJsonPath('code', 'CREATED')
            ->assertJsonPath('data.application_status', 'SUBMITTED')
            ->assertJsonPath('data.effect_status', 'NONE')
            ->assertJsonPath('data.leave_type_id', (int) $type->id)
            ->assertJsonPath('data.leave_type_code', 'ANNUAL')
            ->assertJsonPath('data.requested_minutes', 960)
            ->assertJsonPath('data.actor_user_id', 10)
            ->assertJsonPath('data.subject_employment_id', 2)
            ->assertJsonPath('data.replayed', false);

        $data = $created->json('data');
        $this->assertSame([
            'case_id', 'case_no', 'application_status', 'effect_status', 'leave_type_id',
            'leave_type_code', 'policy_version_id', 'requested_minutes', 'actor_user_id',
            'subject_employment_id', 'projection_id', 'replayed',
        ], array_keys($data));
        foreach (['case_id', 'leave_type_id', 'policy_version_id', 'requested_minutes', 'actor_user_id', 'subject_employment_id', 'projection_id'] as $field) {
            $this->assertIsInt($data[$field]);
        }
        $this->assertSame('CASE-'.$data['case_id'], $data['case_no']);
        $this->assertDatabaseHas('leave_request_projections', [
            'id' => $data['projection_id'],
            'case_id' => $data['case_id'],
            'employment_id' => 2,
            'actor_user_id' => 10,
            'leave_policy_version_id' => $data['policy_version_id'],
            'minutes' => 960,
        ]);

        $replayed = $this->postJson('/v1/time/leave/requests/on-behalf', $payload, $headers)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame($created->getContent(), $replayed->getContent());
        $this->assertSame(1, LeaveRequestProjection::query()->where('employment_id', 2)->count());
        $this->assertDatabaseHas('leave_ledger_entries', [
            'employment_id' => 2,
            'case_id' => $data['case_id'],
            'account' => 'RESERVE',
            'quantity_minutes' => -960,
        ]);
        $this->assertDatabaseMissing('leave_request_projections', ['employment_id' => 1]);
    }

    public function test_on_behalf_leave_without_manager_returns_actionable_field_error_before_submission(): void
    {
        $type = $this->leaveType();
        $this->ensureLeavePolicy((int) $type->id);
        $this->people->add(TimeTestFixtures::employment(2, managerEmploymentId: null));
        $this->people->bindUser(20, 2);
        $this->actAsHttp(TimeTestFixtures::actor(
            userId: 10,
            employmentId: 1,
            scope: 'COMPANY',
            capabilities: ['time.leave.request.on-behalf'],
        ));

        $this->postJson('/v1/time/leave/requests/on-behalf', [
            'employment_id' => 2,
            'leaveTypeCode' => 'ANNUAL',
            'startDate' => '2026-12-01',
            'endDate' => '2026-12-02',
            'reason' => 'Synthetic no-manager leave request.',
        ], ['Idempotency-Key' => 'on-behalf-no-manager'])->assertUnprocessable()
            ->assertJsonPath('data.reason', 'LEAVE_MANAGER_REQUIRED')
            ->assertJsonPath('data.fields.manager_employment_id.0', 'A manager must be assigned before requesting leave on behalf of an employee.');

        $this->assertDatabaseCount('leave_request_projections', 0);
        $this->assertDatabaseCount('leave_ledger_entries', 0);
    }

    public function test_leave_revoke_validates_required_reason_before_looking_up_the_projection(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor(scope: 'COMPANY', capabilities: ['time.leave.admin']));

        foreach ([[], ['reason' => null], ['reason' => 123], ['reason' => 'ab'], ['reason' => str_repeat('R', 501)]] as $index => $payload) {
            $this->postJson('/v1/time/leave/requests/999999/revoke', $payload, ['Idempotency-Key' => 'leave-revoke-invalid-'.$index])
                ->assertUnprocessable()
                ->assertJsonPath('code', 'VALIDATION_FAILED')
                ->assertJsonStructure(['data' => ['fields' => ['reason']]]);
        }

        foreach (['New', str_repeat('R', 500)] as $index => $reason) {
            $this->postJson('/v1/time/leave/requests/999999/revoke', ['reason' => $reason], ['Idempotency-Key' => 'leave-revoke-boundary-'.$index])
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'LEAVE_REQUEST_NOT_FOUND');
        }

        $this->assertDatabaseCount('leave_request_projections', 0);
        $this->assertDatabaseCount('leave_ledger_entries', 0);
    }

    public function test_leave_ledger_requires_an_explicit_management_subject_and_never_uses_the_actor_balance(): void
    {
        $type = $this->leaveType();
        $this->people->add(TimeTestFixtures::employment(2));
        $this->leaveAccount($type, 1);
        $this->leaveAccount($type, 2);
        $ledger = app(LeaveLedgerService::class);
        $ledger->grant(1, (int) $type->id, 480, '2026-01-01', 'ACCRUAL', 'actor', 'Actor opening');
        $ledger->grant(2, (int) $type->id, 960, '2026-01-01', 'ACCRUAL', 'subject', 'Subject opening');
        $this->actAsHttp(TimeTestFixtures::actor(
            userId: 10,
            employmentId: 1,
            scope: 'MANAGED',
            capabilities: ['time.leave.ledger.read'],
            managedEmploymentIds: [2],
        ));

        $this->getJson('/v1/time/leave/ledger?leave_type=ANNUAL&as_of=2026-11-23')
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'SUBJECT_REQUIRED')
            ->assertJsonStructure(['data' => ['fields' => ['employment_id']]]);
        $this->getJson('/v1/time/leave/ledger?employment_id=2&leave_type=ANNUAL&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.closing_minutes', 960)
            ->assertJsonPath('data.summary.balance', 960)
            ->assertJsonPath('data.entries.0.reason', 'Subject opening')
            ->assertJsonCount(1, 'data.entries');
        $this->getJson('/v1/time/leave/ledger?employment_id=1&leave_type=ANNUAL&as_of=2026-11-23')
            ->assertNotFound();
    }

    public function test_leave_ledger_self_omission_keeps_the_existing_subject_and_cannot_widen_scope(): void
    {
        $type = $this->leaveType();
        $this->people->add(TimeTestFixtures::employment(2));
        $this->leaveAccount($type);
        app(LeaveLedgerService::class)->grant(1, (int) $type->id, 480, '2026-01-01', 'ACCRUAL', 'self', 'Self opening');
        $this->actAsHttp(TimeTestFixtures::actor(
            userId: 10,
            employmentId: 1,
            scope: 'SELF',
            capabilities: ['time.leave.ledger.read'],
        ));

        $this->getJson('/v1/time/leave/ledger?leave_type=ANNUAL&as_of=2026-11-23')
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'SUBJECT_REQUIRED');
        $this->getJson('/v1/time/leave/ledger?employment_id=1&leave_type=ANNUAL&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.closing_minutes', 480)
            ->assertJsonPath('data.entries.0.reason', 'Self opening');
        $this->getJson('/v1/time/leave/ledger?employment_id=2&leave_type=ANNUAL&as_of=2026-11-23')
            ->assertNotFound();
    }

    public function test_overtime_policy_returns_no_defaults_then_the_exact_date_effective_company_version(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor(capabilities: ['time.overtime.read']));

        foreach (['/v1/time/overtime/policies', '/v1/time/overtime/policies?as_of='] as $uri) {
            $this->getJson($uri)->assertOk()->assertJsonPath('data', [
                'items' => [],
                'total' => 0,
                'as_of' => '2026-11-23',
                'source' => 'COMPANY_VERSION',
                'current' => null,
            ]);
        }

        $policy = OvertimePolicyVersion::query()->create([
            'version' => 1,
            'status' => OvertimePolicyVersion::STATUS_PUBLISHED,
            'effective_from' => '2026-01-01',
            'effective_to' => '2026-12-31',
            'time_unit_minutes' => 15,
            'multiplier' => '2.000000',
            'statutory_holiday_multiplier' => '3.000000',
            'allow_pay' => true,
            'allow_timeoff' => false,
            'allocation' => 'PAY',
            'rounding' => 'HALF_UP',
            'legal_basis' => 'Synthetic policy contract',
            'published_at' => $this->clock->now(),
            'published_by' => 10,
            'created_at' => $this->clock->now(),
        ]);
        $version = [
            'id' => (int) $policy->id,
            'version' => 1,
            'status' => 'PUBLISHED',
            'effective_from' => '2026-01-01',
            'effective_to' => '2026-12-31',
            'time_unit_minutes' => 15,
            'multiplier' => '2.000000',
            'statutory_holiday_multiplier' => '3.000000',
            'allow_pay' => true,
            'allow_timeoff' => false,
            'allocation' => 'PAY',
            'rounding' => 'HALF_UP',
            'legal_basis' => 'Synthetic policy contract',
            'source' => 'COMPANY_VERSION',
            'published_at' => '2026-11-23T09:00:00Z',
            'published_by' => 10,
            'retired_at' => null,
            'retired_by' => null,
            'retire_reason' => null,
        ];

        foreach (['2026-01-01', '2026-11-20', '2026-12-31'] as $asOf) {
            $this->getJson('/v1/time/overtime/policies?as_of='.$asOf)
                ->assertOk()
                ->assertJsonPath('data', [
                    'items' => [$version],
                    'total' => 1,
                    'as_of' => $asOf,
                    'source' => 'COMPANY_VERSION',
                    'current' => $version,
                ]);
        }
        foreach (['2025-12-31', '2027-01-01'] as $asOf) {
            $this->getJson('/v1/time/overtime/policies?as_of='.$asOf)
                ->assertOk()
                ->assertJsonPath('data.items', [$version])
                ->assertJsonPath('data.total', 1)
                ->assertJsonPath('data.as_of', $asOf)
                ->assertJsonPath('data.current', null);
        }
    }

    public function test_overtime_policy_rejects_invalid_as_of_instead_of_selecting_a_default(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor(capabilities: ['time.overtime.read']));

        foreach (['2026-02-30', 'not-a-date', '2026-11-20T09:00:00Z'] as $asOf) {
            $this->getJson('/v1/time/overtime/policies?as_of='.urlencode($asOf))
                ->assertUnprocessable()
                ->assertJsonPath('code', 'VALIDATION_FAILED')
                ->assertJsonStructure(['data' => ['fields' => ['as_of']]]);
        }
    }

    public function test_punch_import_is_idempotent_by_payload_hash(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor(scope: 'COMPANY'));

        $payload = [
            'employment_id' => 1,
            'punches' => [
                ['punched_at_utc' => '2026-11-23T01:00:00Z', 'device_id' => 'D1'],
                ['punched_at_utc' => '2026-11-23T10:00:00Z', 'device_id' => 'D1'],
            ],
        ];

        $first = $this->postJson('/v1/time/punches/import', $payload, ['Idempotency-Key' => 'punch-import-first'])->assertOk();
        $second = $this->postJson('/v1/time/punches/import', $payload, ['Idempotency-Key' => 'punch-import-second'])->assertOk();

        $this->assertSame(2, PunchRecord::query()->count());
        $this->assertSame(2, $first->json('data.created'));
        $this->assertSame(0, $second->json('data.created'));
        $this->assertSame(2, $second->json('data.total'));
    }

    public function test_attendance_month_read_returns_frontend_contract(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor());

        AttendanceDay::query()->create([
            'employment_id' => 1,
            'business_date' => '2026-11-23',
            'scheduled_minutes' => 480,
            'worked_minutes' => 470,
            'status' => 'LATE',
            'rule_version' => 'TEST',
            'source_hash' => hash('sha256', 'day'),
            'calculated_at' => $this->clock->now(),
        ]);

        $response = $this->getJson('/v1/time/attendance?month=2026-11&employment_id=1')
            ->assertOk()
            ->assertJsonPath('data.month', '2026-11')
            ->assertJsonPath('data.timezone', 'Asia/Shanghai')
            ->assertJsonPath('data.days.0.date', '2026-11-01');

        $this->assertIsArray($response->json('data.summary'));
        $days = (array) $response->json('data.days');
        $this->assertSame(1, count(array_filter($days, static fn (array $day): bool => $day['status'] === 'LATE')));
    }

    public function test_attendance_scoped_read_returns_projection_rows(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor(scope: 'COMPANY'));
        AttendanceDay::query()->create([
            'employment_id' => 1,
            'business_date' => '2026-11-23',
            'scheduled_minutes' => 480,
            'worked_minutes' => 480,
            'status' => 'NORMAL',
            'rule_version' => 'TEST',
            'source_hash' => hash('sha256', 'normal'),
            'calculated_at' => $this->clock->now(),
        ]);

        $this->getJson('/v1/time/attendance/1?from=2026-11-01&to=2026-11-30')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.status', 'NORMAL')
            ->assertJsonPath('data.items.0.worked_minutes', 480);
    }

    public function test_attendance_correction_creates_case_and_keeps_raw_punches(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor());

        $response = $this->postJson('/v1/time/attendance/corrections', [
            'date' => '2026-11-23',
            'correctionType' => 'MISSING_PUNCH',
            'firstIn' => '09:00',
            'lastOut' => '18:00',
            'reason' => 'Device missed the punch',
        ])->assertOk()
            ->assertJsonPath('data.accepted', true)
            ->assertJsonPath('data.businessDate', '2026-11-23');

        $caseId = (int) $response->json('data.caseId');
        $this->assertGreaterThan(0, $caseId);
        $this->assertSame('SUBMITTED', $this->workflow->case($caseId)?->status);
        $this->assertSame(0, PunchRecord::query()->count());
    }

    public function test_attendance_correction_requires_an_idempotency_key(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor());
        $this->autoIdempotencyTestKeys = false;

        $this->postJson('/v1/time/attendance/corrections', [
            'date' => '2026-11-23',
            'correctionType' => 'MISSING_PUNCH',
            'firstIn' => '09:00',
            'lastOut' => '18:00',
            'reason' => 'Device missed the punch',
        ])->assertUnprocessable()
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_KEY_REQUIRED');

        $this->assertDatabaseCount('attendance_corrections', 0);
    }

    public function test_repeating_the_same_correction_intent_reuses_one_case_and_correction(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor());
        $payload = [
            'date' => '2026-11-23',
            'correctionType' => 'MISSING_PUNCH',
            'firstIn' => '09:00',
            'lastOut' => '18:00',
            'reason' => 'Device missed the punch',
        ];
        $headers = ['Idempotency-Key' => 'attendance-correction-same-intent'];

        $first = $this->postJson('/v1/time/attendance/corrections', $payload, $headers)->assertOk();
        $second = $this->postJson('/v1/time/attendance/corrections', $payload, $headers)->assertOk();

        $this->assertSame($first->json('data.caseId'), $second->json('data.caseId'));
        $this->assertSame($first->json('data.correctionId'), $second->json('data.correctionId'));
        $this->assertDatabaseCount('attendance_corrections', 1);
    }

    public function test_leave_balances_and_preview_use_ledger_projection(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        app(LeaveLedgerService::class)->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening');
        $this->ensureLeavePolicy((int) $type->id);

        $this->actAsHttp(TimeTestFixtures::actor());

        $this->getJson('/v1/time/leave/balances?employment_id=1&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.0.leaveTypeCode', 'ANNUAL')
            ->assertJsonPath('data.0.available', 10);

        $this->postJson('/v1/time/leave/preview', [
            'leaveTypeCode' => 'ANNUAL',
            'startDate' => '2026-11-24',
            'endDate' => '2026-11-25',
            'halfDay' => false,
            'reason' => 'Family trip',
        ])->assertOk()
            ->assertJsonPath('data.requestedDays', 2)
            ->assertJsonPath('data.availableBefore', 10)
            ->assertJsonPath('data.availableAfter', 8);
    }

    public function test_leave_balances_endpoint_includes_effective_reservation_before_account_opened_on(): void
    {
        $type = $this->leaveType(['allow_negative' => true]);
        LeaveAccount::query()->create([
            'employment_id' => 1,
            'leave_type_id' => $type->id,
            'opened_on' => '2026-12-01',
        ]);
        LeaveLedgerEntry::query()->create([
            'employment_id' => 1,
            'leave_type_id' => $type->id,
            'account' => 'RESERVE',
            'quantity_minutes' => -480,
            'business_date' => '2026-11-20',
            'effective_on' => '2026-11-20',
            'source_type' => 'TEST',
            'source_id' => 'http-future-account-reservation',
            'reason' => 'Synthetic HTTP reservation visibility regression',
            'entry_hash' => hash('sha256', 'http-future-account-reservation'),
            'recorded_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
        ]);
        $this->actAsHttp(TimeTestFixtures::actor());

        $this->getJson('/v1/time/leave/balances?employment_id=1&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.0.leaveTypeCode', 'ANNUAL')
            ->assertJsonPath('data.0.available', -1)
            ->assertJsonPath('data.0.availableMinutes', -480)
            ->assertJsonPath('data.0.balanceMinutes', -480);
    }

    public function test_leave_request_reserves_and_cancel_releases_exactly_once(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        app(LeaveLedgerService::class)->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening');
        $this->ensureLeavePolicy((int) $type->id);

        $this->actAsHttp(TimeTestFixtures::actor());

        $response = $this->postJson('/v1/time/leave/requests', [
            'leaveTypeCode' => 'ANNUAL',
            'startDate' => '2026-11-24',
            'endDate' => '2026-11-25',
            'halfDay' => false,
            'reason' => 'Family trip',
        ], ['Idempotency-Key' => 'leave-request-1'])->assertCreated();

        $caseId = (int) $response->json('data.caseId');
        $this->assertGreaterThan(0, $caseId);
        $this->assertDatabaseHas('leave_ledger_entries', ['case_id' => $caseId, 'account' => 'RESERVE', 'quantity_minutes' => -960]);

        $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", ['reason' => 'Plans changed'], ['Idempotency-Key' => 'leave-cancel-1'])
            ->assertOk()
            ->assertJsonPath('data.state', 'CANCELLED')
            ->assertJsonPath('data.replayed', false);

        $this->postJson("/v1/time/leave/requests/{$caseId}/cancel", ['reason' => 'Plans changed'], ['Idempotency-Key' => 'leave-cancel-2'])
            ->assertOk()
            ->assertJsonPath('data.replayed', true)
            ->assertJsonPath('data.releasedMinutes', 0);

        $this->assertSame(1, LeaveLedgerEntry::query()->where('case_id', $caseId)->where('account', 'RELEASE')->count());
        $this->assertSame(4800, app(LeaveBalanceService::class)->available(1, $type->id, '2026-11-23'));
    }

    public function test_negative_available_display_keeps_its_sign_while_canonical_minutes_remain_signed(): void
    {
        $type = $this->leaveType(['allow_negative' => true]);
        $this->leaveAccount($type);
        app(LeaveLedgerService::class)->reserve(1, (int) $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', 'case-negative', 'Overbook allowed');
        $this->actAsHttp(TimeTestFixtures::actor());

        $this->getJson('/v1/time/leave/balances?employment_id=1&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.0.available', -2)
            ->assertJsonPath('data.0.availableMinutes', -960)
            ->assertJsonPath('data.0.balanceMinutes', -960);
    }

    public function test_future_request_date_opens_account_at_posted_on_so_todays_reserve_is_visible(): void
    {
        $type = $this->leaveType(['allow_negative' => true]);
        $this->ensureLeavePolicy((int) $type->id);
        $this->actAsHttp(TimeTestFixtures::actor());

        $this->postJson('/v1/time/leave/requests', [
            'leaveTypeCode' => 'ANNUAL',
            'startDate' => '2026-12-01',
            'endDate' => '2026-12-01',
            'halfDay' => false,
            'reason' => 'Future planned leave.',
        ], ['Idempotency-Key' => 'leave-future-open'])->assertCreated();

        $this->getJson('/v1/time/leave/balances?employment_id=1&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.0.leaveTypeCode', 'ANNUAL')
            ->assertJsonPath('data.0.pending', 1)
            ->assertJsonPath('data.0.available', -1)
            ->assertJsonPath('data.0.availableMinutes', -480);

        $this->assertDatabaseHas('leave_accounts', [
            'employment_id' => 1,
            'leave_type_id' => (int) $type->id,
            'opened_on' => '2026-11-23',
        ]);
        $this->assertDatabaseHas('leave_ledger_entries', [
            'employment_id' => 1,
            'leave_type_id' => (int) $type->id,
            'account' => 'RESERVE',
            'business_date' => '2026-11-23',
            'effective_on' => '2026-11-23',
        ]);
    }

    public function test_failed_future_request_does_not_leave_an_empty_leave_account(): void
    {
        $type = $this->leaveType(['allow_negative' => false]);
        $this->ensureLeavePolicy((int) $type->id);
        $this->actAsHttp(TimeTestFixtures::actor());

        $this->postJson('/v1/time/leave/requests', [
            'leaveTypeCode' => 'ANNUAL',
            'startDate' => '2026-12-01',
            'endDate' => '2026-12-01',
            'halfDay' => false,
            'reason' => 'Insufficient future balance.',
        ], ['Idempotency-Key' => 'leave-future-fail'])->assertStatus(409);

        $this->assertDatabaseCount('leave_accounts', 0);
        $this->assertDatabaseCount('leave_ledger_entries', 0);
    }

    public function test_leave_ledger_drilldown_matches_balance_equation(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        $ledger = app(LeaveLedgerService::class);
        $ledger->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening');
        $ledger->reserve(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', 'case-1', 'Leave');
        $ledger->consume(1, $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', 'case-1', 'Approved');

        $this->actAsHttp(TimeTestFixtures::actor());

        $balance = app(LeaveBalanceService::class)->forType(1, $type->id, '2026-11-23');
        $response = $this->getJson('/v1/time/leave/ledger?employment_id=1&leave_type=ANNUAL&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.leave_type_code', 'ANNUAL')
            ->assertJsonPath('data.summary.balance', $balance['balance'])
            ->assertJsonPath('data.closing_minutes', $balance['balance']);

        $this->assertCount(4, $response->json('data.entries'));
        $this->assertSame([4800, 3840, 4800, 3840], $response->json('data.balance_after'));
    }

    public function test_calendar_and_shift_reads_are_company_scoped(): void
    {
        $shift = $this->shift();
        $this->actAsHttp(TimeTestFixtures::actor());

        $this->getJson('/v1/time/calendars?year=2026')
            ->assertOk()
            ->assertJsonPath('data.timezone', 'Asia/Shanghai')
            ->assertJsonPath('data.standard_day_minutes', 480);

        $this->getJson('/v1/time/shifts')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.id', $shift->id);
    }

    public function test_brief_leave_alias_routes_are_company_scoped(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        app(LeaveLedgerService::class)->grant(1, $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening');

        $this->actAsHttp(TimeTestFixtures::actor(scope: 'COMPANY'));

        $this->getJson('/v1/leave/balances/1?as_of=2026-11-23')->assertOk()->assertJsonPath('data.0.leaveTypeCode', 'ANNUAL');
        $this->getJson('/v1/leave/ledger/1?leave_type_id='.$type->id.'&as_of=2026-11-23')->assertOk()->assertJsonPath('data.leave_type_code', 'ANNUAL');
    }

    public function test_out_of_scope_employment_balance_is_not_visible_as_404(): void
    {
        $this->people->add(TimeTestFixtures::employment(88));
        $this->actAsHttp(TimeTestFixtures::actor(employmentId: 1, scope: 'SELF'));

        $this->getJson('/v1/leave/balances/88?as_of=2026-11-23')->assertNotFound();
    }

    public function test_leave_balances_map_effective_usage_while_ledger_summary_keeps_cumulative_totals(): void
    {
        $type = $this->leaveType();
        $this->leaveAccount($type);
        $ledger = app(LeaveLedgerService::class);
        $ledger->grant(1, (int) $type->id, 4800, '2026-01-01', 'ACCRUAL', '2026', 'Opening');
        $ledger->reserve(1, (int) $type->id, 960, '2026-11-23', 'LEAVE_REQUEST', 'case-701', 'Future leave', caseId: 701);
        $ledger->consume(1, (int) $type->id, 960, '2026-12-01', 'LEAVE_REQUEST', 'case-701', 'Approved future leave', caseId: 701);
        $ledger->reverse(
            employmentId: 1,
            leaveTypeId: (int) $type->id,
            minutes: 960,
            businessDate: '2026-11-23',
            sourceType: 'LEAVE_REVOKE',
            sourceId: 'case-701',
            reason: 'Revoked future leave',
            targetAccount: 'CONSUME',
            caseId: 701,
        );

        $this->actAsHttp(TimeTestFixtures::actor());

        $this->getJson('/v1/time/leave/balances?employment_id=1&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.0.leaveTypeCode', 'ANNUAL')
            ->assertJsonPath('data.0.granted', 10)
            ->assertJsonPath('data.0.used', 0)
            ->assertJsonPath('data.0.pending', 0)
            ->assertJsonPath('data.0.available', 10)
            ->assertJsonPath('data.0.grantedMinutes', 4800)
            ->assertJsonPath('data.0.consumedMinutes', 0)
            ->assertJsonPath('data.0.reservedMinutes', 0)
            ->assertJsonPath('data.0.availableMinutes', 4800)
            ->assertJsonPath('data.0.balanceMinutes', 4800);

        $this->getJson('/v1/time/leave/ledger?employment_id=1&leave_type=ANNUAL&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.summary.reserved', 960)
            ->assertJsonPath('data.summary.consumed', 0)
            ->assertJsonPath('data.summary.released', 0)
            ->assertJsonPath('data.summary.reversed', 960)
            ->assertJsonPath('data.summary.pending', 0)
            ->assertJsonPath('data.summary.effective_consumed', 0)
            ->assertJsonPath('data.summary.balance', 4800);

        $this->getJson('/v1/time/leave/balances?employment_id=1&as_of=2026-12-01')
            ->assertOk()
            ->assertJsonPath('data.0.used', 0)
            ->assertJsonPath('data.0.pending', 0)
            ->assertJsonPath('data.0.available', 10)
            ->assertJsonPath('data.0.consumedMinutes', 0)
            ->assertJsonPath('data.0.reservedMinutes', 0)
            ->assertJsonPath('data.0.balanceMinutes', 4800);

        $this->getJson('/v1/time/leave/ledger?employment_id=1&leave_type=ANNUAL&as_of=2026-12-01')
            ->assertOk()
            ->assertJsonPath('data.summary.reserved', 960)
            ->assertJsonPath('data.summary.consumed', 960)
            ->assertJsonPath('data.summary.released', 960)
            ->assertJsonPath('data.summary.reversed', 960)
            ->assertJsonPath('data.summary.pending', 0)
            ->assertJsonPath('data.summary.effective_consumed', 0)
            ->assertJsonPath('data.summary.balance', 4800);
    }

    public function test_leave_balances_map_effective_usage_and_pending_for_hour_accounts(): void
    {
        $type = $this->leaveType([
            'code' => 'COMP_TIME',
            'name' => 'Compensatory time',
            'is_statutory' => false,
            'is_annual' => false,
            'unit' => 'HOUR',
            'annual_entitlement_days' => null,
        ]);
        $this->leaveAccount($type);
        $ledger = app(LeaveLedgerService::class);
        $ledger->grant(1, (int) $type->id, 600, '2026-01-01', 'ACCRUAL', '2026', 'Opening');

        $ledger->reserve(1, (int) $type->id, 120, '2026-11-23', 'LEAVE_REQUEST', 'case-801', 'Future comp time', caseId: 801);
        $ledger->consume(1, (int) $type->id, 120, '2026-12-01', 'LEAVE_REQUEST', 'case-801', 'Approved comp time', caseId: 801);
        $ledger->reverse(
            employmentId: 1,
            leaveTypeId: (int) $type->id,
            minutes: 120,
            businessDate: '2026-11-23',
            sourceType: 'LEAVE_REVOKE',
            sourceId: 'case-801',
            reason: 'Revoked comp time',
            targetAccount: 'CONSUME',
            caseId: 801,
        );

        $ledger->reserve(1, (int) $type->id, 90, '2026-11-23', 'LEAVE_REQUEST', 'case-802', 'Pending comp time', caseId: 802);

        $this->actAsHttp(TimeTestFixtures::actor());

        $this->getJson('/v1/time/leave/balances?employment_id=1&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.0.leaveTypeCode', 'COMP_TIME')
            ->assertJsonPath('data.0.unit', 'HOUR')
            ->assertJsonPath('data.0.granted', 10)
            ->assertJsonPath('data.0.used', 0)
            ->assertJsonPath('data.0.pending', 1.5)
            ->assertJsonPath('data.0.available', 8.5)
            ->assertJsonPath('data.0.grantedMinutes', 600)
            ->assertJsonPath('data.0.consumedMinutes', 0)
            ->assertJsonPath('data.0.reservedMinutes', 90)
            ->assertJsonPath('data.0.availableMinutes', 510)
            ->assertJsonPath('data.0.balanceMinutes', 510);

        $this->getJson('/v1/time/leave/ledger?employment_id=1&leave_type=COMP_TIME&as_of=2026-11-23')
            ->assertOk()
            ->assertJsonPath('data.summary.reserved', 210)
            ->assertJsonPath('data.summary.consumed', 0)
            ->assertJsonPath('data.summary.released', 0)
            ->assertJsonPath('data.summary.reversed', 120)
            ->assertJsonPath('data.summary.pending', 90)
            ->assertJsonPath('data.summary.effective_consumed', 0)
            ->assertJsonPath('data.summary.balance', 510);

        $this->getJson('/v1/time/leave/ledger?employment_id=1&leave_type=COMP_TIME&as_of=2026-12-01')
            ->assertOk()
            ->assertJsonPath('data.summary.reserved', 210)
            ->assertJsonPath('data.summary.consumed', 120)
            ->assertJsonPath('data.summary.released', 120)
            ->assertJsonPath('data.summary.reversed', 120)
            ->assertJsonPath('data.summary.pending', 90)
            ->assertJsonPath('data.summary.effective_consumed', 0)
            ->assertJsonPath('data.summary.balance', 510);
    }

    private function ensureLeavePolicy(int $leaveTypeId): void
    {
        app(LeavePolicyService::class)->append([
            'leave_type_id' => $leaveTypeId,
            'effective_from' => '2026-01-01',
            'effective_to' => '2026-12-31',
            'accrual' => ['mode' => 'ANNUAL_FIXED', 'minutes_per_year' => 4800],
            'payroll_treatment' => 'PAID',
            'min_notice_days' => 0,
            'allow_half_day' => true,
        ], 10);
    }
}
