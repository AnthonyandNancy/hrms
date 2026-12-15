<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\Payroll\Contracts\CompensationVersionDirectory;
use App\Modules\Payroll\Models\EmployeeCompensation;
use App\Modules\Payroll\Models\PayrollInputSnapshot;
use App\Modules\Payroll\Models\PayrollScheme;
use App\Modules\Payroll\Services\CompensationService;
use App\Modules\Payroll\Services\PayrollRunService;
use App\Shared\Exceptions\ConflictException;
use Tests\Fakes\SpySensitiveAccessAuditor;
use Tests\Support\PayrollTestCase;

final class CompensationTest extends PayrollTestCase
{
    private SpySensitiveAccessAuditor $sensitiveAuditor;

    protected function setUp(): void
    {
        parent::setUp();

        $this->sensitiveAuditor = new SpySensitiveAccessAuditor;
        $this->app->instance(\App\Shared\Authorization\Contracts\SensitiveAccessAuditor::class, $this->sensitiveAuditor);
    }

    public function test_active_successor_terminates_only_the_resolved_prior_interval_without_rewriting_history(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $service = app(CompensationService::class);
        $first = $service->createCompensation(10, [
            'employment_id' => $employmentId,
            'effective_from' => '2026-01-01',
            'base_salary_cents' => 1_000_000,
            'currency' => 'CNY',
        ]);
        $firstBefore = $first->getRawOriginal();
        $run = app(PayrollRunService::class)->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-06']);
        app(PayrollRunService::class)->lockInputs((int) $run->id, 10);
        $snapshot = PayrollInputSnapshot::query()->where('run_id', $run->id)->firstOrFail();
        $snapshotBefore = $snapshot->getRawOriginal();

        $second = $service->createCompensation(10, [
            'employment_id' => $employmentId,
            'effective_from' => '2026-07-01',
            'base_salary_cents' => 1_200_000,
            'currency' => 'CNY',
        ]);
        $directory = app(CompensationVersionDirectory::class);
        $segments = $directory->segmentsForPeriod($employmentId, '2026-06-01', '2026-07-31');

        $this->assertSame((int) $first->id, $second->supersedes_id);
        $this->assertSame([
            [(int) $first->id, '2026-06-01', '2026-06-30', 1_000_000],
            [(int) $second->id, '2026-07-01', '2026-07-31', 1_200_000],
        ], array_map(static fn (array $segment): array => [
            $segment['compensation_id'], $segment['segment_from'], $segment['segment_to'], $segment['base_salary_cents'],
        ], $segments));
        $this->assertSame('2026-06-30', $directory->effectiveForEmployment($employmentId, '2026-06-30')['effective_to']);
        $this->assertSame((int) $second->id, $directory->effectiveForEmployment($employmentId, '2026-07-01')['compensation_id']);
        $this->assertSame($firstBefore, $first->refresh()->getRawOriginal());
        $this->assertSame($snapshotBefore, $snapshot->refresh()->getRawOriginal());

        $this->assertCount(1, $directory->segmentsForPeriod($employmentId, '2026-07-01', '2026-07-31'));
    }

    public function test_forward_successor_does_not_revive_the_prior_rate_after_its_effective_to(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $service = app(CompensationService::class);
        $first = $service->createCompensation(10, [
            'employment_id' => $employmentId,
            'effective_from' => '2026-01-01',
            'base_salary_cents' => 1_000_000,
        ]);
        $service->createCompensation(10, [
            'employment_id' => $employmentId,
            'effective_from' => '2026-07-01',
            'effective_to' => '2026-07-31',
            'base_salary_cents' => 1_200_000,
        ]);
        $directory = app(CompensationVersionDirectory::class);

        $this->assertSame((int) $first->id, $directory->effectiveForEmployment($employmentId, '2026-06-30')['compensation_id']);
        $this->assertNull($directory->effectiveForEmployment($employmentId, '2026-08-01'));
        $this->assertSame([], $directory->segmentsForPeriod($employmentId, '2026-08-01', '2026-08-31'));
        $this->assertNull($first->refresh()->effective_to);
        $this->assertSame('ACTIVE', $first->status);
    }

    public function test_a_draft_successor_does_not_terminate_active_compensation(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $service = app(CompensationService::class);
        $first = $service->createCompensation(10, [
            'employment_id' => $employmentId,
            'effective_from' => '2026-01-01',
            'base_salary_cents' => 1_000_000,
        ]);
        $service->createCompensation(10, [
            'employment_id' => $employmentId,
            'effective_from' => '2026-07-01',
            'base_salary_cents' => 1_200_000,
            'status' => 'DRAFT',
        ]);

        $segments = app(CompensationVersionDirectory::class)->segmentsForPeriod($employmentId, '2026-07-01', '2026-07-31');
        $this->assertCount(1, $segments);
        $this->assertSame((int) $first->id, $segments[0]['compensation_id']);
        $this->assertSame('2026-07-31', $segments[0]['segment_to']);
    }

    public function test_an_active_successor_skips_draft_predecessors_without_rewriting_either_row(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $service = app(CompensationService::class);
        $first = $service->createCompensation(10, [
            'employment_id' => $employmentId,
            'effective_from' => '2026-01-01',
            'base_salary_cents' => 1_000_000,
        ]);
        $draft = $service->createCompensation(10, [
            'employment_id' => $employmentId,
            'effective_from' => '2026-04-01',
            'base_salary_cents' => 1_100_000,
            'status' => 'DRAFT',
        ]);
        $firstBefore = $first->getRawOriginal();
        $draftBefore = $draft->getRawOriginal();

        $successor = $service->createCompensation(10, [
            'employment_id' => $employmentId,
            'effective_from' => '2026-07-01',
            'base_salary_cents' => 1_200_000,
        ]);

        $this->assertSame((int) $first->id, $successor->supersedes_id);
        $directory = app(CompensationVersionDirectory::class);
        $this->assertSame('2026-06-30', $directory->effectiveForEmployment($employmentId, '2026-06-30')['effective_to']);
        $this->assertSame((int) $successor->id, $directory->effectiveForEmployment($employmentId, '2026-07-01')['compensation_id']);
        $this->assertSame($firstBefore, $first->refresh()->getRawOriginal());
        $this->assertSame($draftBefore, $draft->refresh()->getRawOriginal());
    }

    public function test_an_active_successor_cannot_branch_from_an_older_active_predecessor(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $service = app(CompensationService::class);
        $first = $service->createCompensation(10, ['employment_id' => $employmentId, 'effective_from' => '2026-01-01', 'base_salary_cents' => 1_000_000]);
        $second = $service->createCompensation(10, ['employment_id' => $employmentId, 'effective_from' => '2026-04-01', 'base_salary_cents' => 1_100_000]);
        $firstBefore = $first->getRawOriginal();
        $secondBefore = $second->getRawOriginal();

        try {
            $service->createCompensation(10, [
                'employment_id' => $employmentId,
                'effective_from' => '2026-07-01',
                'base_salary_cents' => 1_200_000,
                'supersedes_id' => (int) $first->id,
            ]);
            $this->fail('A forward successor must not create an ambiguous predecessor branch.');
        } catch (ConflictException $exception) {
            $this->assertSame('COMPENSATION_PREDECESSOR_MISMATCH', $exception->details()['reason']);
        }

        $this->assertSame(2, EmployeeCompensation::query()->where('employment_id', $employmentId)->count());
        $this->assertSame($firstBefore, $first->refresh()->getRawOriginal());
        $this->assertSame($secondBefore, $second->refresh()->getRawOriginal());
    }

    public function test_an_active_successor_cannot_reference_another_employments_compensation(): void
    {
        $base = $this->seedPayrollBase();
        $service = app(CompensationService::class);
        $first = $service->createCompensation(10, ['employment_id' => (int) $base['employment_id'], 'effective_from' => '2026-01-01', 'base_salary_cents' => 1_000_000]);
        $other = $this->scenario->employment('SYN-Q09-OTHER', 1_200_000);
        $firstBefore = $first->getRawOriginal();

        try {
            $service->createCompensation(10, [
                'employment_id' => (int) $other->id,
                'effective_from' => '2026-07-01',
                'base_salary_cents' => 1_200_000,
                'supersedes_id' => (int) $first->id,
            ]);
            $this->fail('A forward termination must belong to the same employment.');
        } catch (ConflictException $exception) {
            $this->assertSame('COMPENSATION_PREDECESSOR_MISMATCH', $exception->details()['reason']);
        }

        $this->assertSame(0, EmployeeCompensation::query()->where('employment_id', $other->id)->count());
        $this->assertSame($firstBefore, $first->refresh()->getRawOriginal());
    }

    public function test_unrelated_or_ambiguous_successors_do_not_remove_payroll_overlap_protection(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $first = EmployeeCompensation::query()->create([
            'employment_id' => $employmentId,
            'effective_from' => '2026-01-01',
            'base_salary_cents' => 1_000_000,
            'currency' => 'CNY',
            'status' => 'ACTIVE',
            'created_by' => 10,
            'created_at' => $this->clock->now(),
        ]);
        foreach (['2026-04-01', '2026-05-01'] as $from) {
            EmployeeCompensation::query()->create([
                'employment_id' => $employmentId,
                'effective_from' => $from,
                'base_salary_cents' => 1_200_000,
                'currency' => 'CNY',
                'status' => 'ACTIVE',
                'supersedes_id' => (int) $first->id,
                'created_by' => 10,
                'created_at' => $this->clock->now(),
            ]);
        }
        $segments = app(CompensationVersionDirectory::class)->segmentsForPeriod($employmentId, '2026-05-01', '2026-05-31');
        $this->assertCount(3, $segments, 'An ambiguous branch is not a valid forward termination fact.');

        $run = app(PayrollRunService::class)->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => '2026-05']);
        app(PayrollRunService::class)->lockInputs((int) $run->id, 10);
        $snapshot = PayrollInputSnapshot::query()->where('run_id', $run->id)->firstOrFail();
        $this->assertContains('COMPENSATION_SEGMENT_OVERLAP', array_column($snapshot->payload_json['blockers'], 'code'));
    }

    public function test_an_active_version_cannot_be_inserted_before_a_later_committed_version(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $service = app(CompensationService::class);
        $service->createCompensation(10, ['employment_id' => $employmentId, 'effective_from' => '2026-01-01', 'base_salary_cents' => 1_000_000]);
        $service->createCompensation(10, ['employment_id' => $employmentId, 'effective_from' => '2026-07-01', 'base_salary_cents' => 1_200_000]);

        try {
            $service->createCompensation(10, ['employment_id' => $employmentId, 'effective_from' => '2026-04-01', 'base_salary_cents' => 1_100_000]);
            $this->fail('A new forward version cannot rewrite an already committed successor interval.');
        } catch (ConflictException $exception) {
            $this->assertSame('COMPENSATION_SUCCESSOR_EXISTS', $exception->details()['reason']);
        }

        $this->assertSame(2, EmployeeCompensation::query()->where('employment_id', $employmentId)->count());
    }

    public function test_compensation_is_versioned_and_amounts_are_integer_cents(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];

        $this->postJson('/v1/payroll/employee-plans', [
            'employment_id' => $employmentId,
            'effective_from' => '2026-01-01',
            'base_salary_cents' => 1000000,
            'currency' => 'CNY',
        ], $this->headers('comp-1'))->assertCreated();

        $this->postJson('/v1/payroll/employee-plans', [
            'employment_id' => $employmentId,
            'effective_from' => '2026-07-01',
            'base_salary_cents' => 1200000,
            'currency' => 'CNY',
        ], $this->headers('comp-2'))->assertCreated();

        $rows = EmployeeCompensation::query()->where('employment_id', $employmentId)->orderBy('effective_from')->get();

        $this->assertCount(2, $rows, 'A new version must not overwrite the prior effective-dated row.');
        $this->assertSame('2026-01-01', (string) $rows[0]->effective_from);
        $this->assertSame(1000000, $rows[0]->base_salary_cents);
        $this->assertSame('2026-07-01', (string) $rows[1]->effective_from);
        $this->assertSame(1200000, $rows[1]->base_salary_cents);
        $this->assertIsInt($rows[0]->base_salary_cents);
    }

    public function test_the_same_employment_and_effective_date_conflicts_with_stable_reason(): void
    {
        $base = $this->seedPayrollBase();
        $payload = [
            'employment_id' => (int) $base['employment_id'],
            'effective_from' => '2026-01-01',
            'base_salary_cents' => 1000000,
            'currency' => 'CNY',
        ];

        $this->postJson('/v1/payroll/employee-plans', $payload, $this->headers('dup-1'))->assertCreated();
        $conflict = $this->postJson('/v1/payroll/employee-plans', $payload, $this->headers('dup-2'))->assertConflict();

        $this->assertSame('COMPENSATION_EFFECTIVE_DATE_EXISTS', $conflict->json('data.reason'));
        $this->assertSame(1, EmployeeCompensation::query()->count());
    }

    public function test_a_write_without_an_idempotency_key_is_422(): void
    {
        $base = $this->seedPayrollBase();

        $this->postJson('/v1/payroll/employee-plans', [
            'employment_id' => (int) $base['employment_id'],
            'effective_from' => '2026-02-01',
            'base_salary_cents' => 1100000,
        ], ['X-CSRF-Token' => 'test-csrf-token'])->assertUnprocessable();
        $this->assertSame(0, EmployeeCompensation::query()->count());
    }

    public function test_a_replay_returns_200_and_does_not_duplicate_the_version(): void
    {
        $base = $this->seedPayrollBase();
        $payload = [
            'employment_id' => (int) $base['employment_id'],
            'effective_from' => '2026-03-01',
            'base_salary_cents' => 900000,
            'currency' => 'CNY',
        ];

        $this->postJson('/v1/payroll/employee-plans', $payload, $this->headers('replay-1'))->assertCreated();
        $replay = $this->postJson('/v1/payroll/employee-plans', $payload, $this->headers('replay-1'))->assertOk();

        $replay->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame(1, EmployeeCompensation::query()->count());
    }

    public function test_a_same_key_with_a_different_payload_is_409(): void
    {
        $base = $this->seedPayrollBase();
        $payload = [
            'employment_id' => (int) $base['employment_id'],
            'effective_from' => '2026-04-01',
            'base_salary_cents' => 900000,
            'currency' => 'CNY',
        ];

        $this->postJson('/v1/payroll/employee-plans', $payload, $this->headers('mismatch-1'))->assertCreated();
        $conflict = $this->postJson('/v1/payroll/employee-plans', [
            ...$payload,
            'base_salary_cents' => 950000,
        ], $this->headers('mismatch-1'))->assertConflict();

        $this->assertSame('IDEMPOTENCY_PAYLOAD_MISMATCH', $conflict->json('data.reason'));
    }

    public function test_a_contract_version_from_another_employment_is_rejected(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $other = $this->scenario->employment('E0002', 900000);
        $otherVersion = EmploymentContractVersion::query()->create([
            'employment_id' => (int) $other->id,
            'terms_version' => 1,
            'document_version' => 1,
            'effective_from' => '2026-01-01',
            'effective_to' => '2026-12-31',
            'agreed_currency' => 'CNY',
            'status' => 'RECORDED',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        $this->postJson('/v1/payroll/employee-plans', [
            'employment_id' => $employmentId,
            'effective_from' => '2026-01-01',
            'base_salary_cents' => 1000000,
            'currency' => 'CNY',
            'contract_version_id' => (int) $otherVersion->id,
        ], $this->headers('contract-mismatch-1'))
            ->assertConflict()
            ->assertJsonPath('data.reason', 'COMPENSATION_CONTRACT_EMPLOYMENT_MISMATCH');

        $this->assertSame(0, EmployeeCompensation::query()->count());
    }

    public function test_a_retired_payroll_scheme_is_rejected_for_new_compensation(): void
    {
        $base = $this->seedPayrollBase();
        $scheme = PayrollScheme::query()->create([
            'code' => 'SCHEME-RETIRED',
            'name' => 'Synthetic retired scheme',
            'frequency' => 'MONTHLY',
            'currency' => 'CNY',
            'version' => 1,
            'status' => 'RETIRED',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'proration_divisor' => 'ANNUAL_DAYS_365',
            'rounding_mode' => 'HALF_UP',
            'overtime_multiplier' => '1.500000',
            'allow_negative_net' => false,
            'base_salary_cents' => 0,
        ]);

        $this->postJson('/v1/payroll/employee-plans', [
            'employment_id' => (int) $base['employment_id'],
            'effective_from' => '2026-01-01',
            'base_salary_cents' => 1000000,
            'currency' => 'CNY',
            'payroll_scheme_id' => (int) $scheme->id,
        ], $this->headers('retired-scheme-1'))
            ->assertConflict()
            ->assertJsonPath('data.reason', 'COMPENSATION_SCHEME_NOT_ACTIVE');

        $this->assertSame(0, EmployeeCompensation::query()->count());
    }

    public function test_a_p2_reader_gets_compensation_metadata_without_the_p3_amount(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $this->postJson('/v1/payroll/employee-plans', [
            'employment_id' => $employmentId,
            'effective_from' => '2026-05-01',
            'base_salary_cents' => 1000000,
        ], $this->headers('read-p2-1'))->assertCreated();

        /** @var \Tests\Support\AllowAllAuthorizer $authorizer */
        $authorizer = app(\App\Shared\Authorization\Authorizer::class);
        $authorizer->fieldProfiles['payroll.compensation.read'] = \App\Shared\Authorization\FieldProfile::P2_SENSITIVE;

        $response = $this->getJson('/v1/payroll/employee-plans', $this->headers())->assertOk();

        $this->assertCount(1, $response->json('data.items'));
        $this->assertSame($employmentId, $response->json('data.items.0.employment_id'));
        $this->assertArrayNotHasKey('base_salary_cents', $response->json('data.items.0'));
        $this->assertFalse($response->json('data.partial'));
    }

    public function test_a_p3_reader_gets_the_amount_and_a_read_audit_record(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $this->postJson('/v1/payroll/employee-plans', [
            'employment_id' => $employmentId,
            'effective_from' => '2026-06-01',
            'base_salary_cents' => 1234567,
        ], $this->headers('read-p3-1'))->assertCreated();

        /** @var \Tests\Support\AllowAllAuthorizer $authorizer */
        $authorizer = app(\App\Shared\Authorization\Authorizer::class);
        $authorizer->fieldProfiles['payroll.compensation.read'] = \App\Shared\Authorization\FieldProfile::P3_RESTRICTED;

        $response = $this->getJson('/v1/payroll/employee-plans', $this->headers())->assertOk();

        $this->assertSame(1234567, $response->json('data.items.0.base_salary_cents'));

        $reads = array_values(array_filter(
            $this->sensitiveAuditor->records,
            static fn (array $record): bool => ($record['context']['access'] ?? null) === 'READ',
        ));

        $this->assertNotEmpty($reads, 'A P3 field read must leave sensitive access evidence.');
        $this->assertSame('payroll.compensation.read', $reads[0]['capability']);
        $this->assertContains('base_salary_cents', $reads[0]['fields']);
        $this->assertStringNotContainsString('1234567', json_encode($reads, JSON_THROW_ON_ERROR));
    }

    public function test_a_compensation_write_leaves_p3_write_audit_without_the_value(): void
    {
        $base = $this->seedPayrollBase();

        $this->postJson('/v1/payroll/employee-plans', [
            'employment_id' => (int) $base['employment_id'],
            'effective_from' => '2026-08-01',
            'base_salary_cents' => 7654321,
        ], $this->headers('write-audit-1'))->assertCreated();

        $writes = array_values(array_filter(
            $this->sensitiveAuditor->records,
            static fn (array $record): bool => ($record['context']['access'] ?? null) === 'WRITE',
        ));

        $this->assertNotEmpty($writes, 'A P3 write must leave sensitive access evidence.');
        $this->assertSame('payroll.compensation.manage', $writes[0]['capability']);
        $this->assertContains('base_salary_cents', $writes[0]['fields']);
        $this->assertStringNotContainsString('7654321', json_encode($writes, JSON_THROW_ON_ERROR));
    }

    public function test_salary_adjustment_requires_an_approved_case(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $caseId = $this->createCase('IN_REVIEW');

        $conflict = $this->postJson('/v1/payroll/adjustments', [
            'employment_id' => $employmentId,
            'effective_from' => '2026-09-01',
            'base_salary_cents' => 1300000,
            'currency' => 'CNY',
            'reason' => 'Synthetic approved salary change',
            'case_id' => $caseId,
        ], $this->headers('adjust-unapproved-1'))->assertConflict();

        $this->assertSame('SALARY_ADJUSTMENT_CASE_NOT_APPROVED', $conflict->json('data.reason'));
        $this->assertDatabaseCount('salary_adjustments', 0);

        $this->postJson('/v1/payroll/adjustments', [
            'employment_id' => $employmentId,
            'effective_from' => '2026-09-01',
            'base_salary_cents' => 1300000,
            'currency' => 'CNY',
            'reason' => 'Synthetic approved salary change',
            'case_id' => $this->createCase('DRAFT'),
        ], $this->headers('adjust-draft-1'))->assertConflict();
        $this->assertDatabaseCount('salary_adjustments', 0);
    }

    public function test_an_approved_case_creates_a_version_and_an_adjustment_row(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $caseId = $this->createCase('APPROVED', [
            'employment_id' => $employmentId,
            'effective_date' => '2026-10-01',
            'base_salary_cents' => 1400000,
        ]);

        $response = $this->postJson('/v1/payroll/adjustments', [
            'employment_id' => $employmentId,
            'effective_from' => '2026-10-01',
            'base_salary_cents' => 1400000,
            'currency' => 'CNY',
            'reason' => 'Synthetic approved salary change',
            'case_id' => $caseId,
        ], $this->headers('adjust-approved-1'))->assertCreated();

        $this->assertSame($caseId, $response->json('data.case_id'));
        $this->assertDatabaseHas('salary_adjustments', ['case_id' => $caseId, 'base_salary_cents' => 1400000]);
        $this->assertDatabaseHas('employee_compensations', ['employment_id' => $employmentId, 'base_salary_cents' => 1400000]);
    }

    public function test_an_approved_case_can_only_be_applied_once(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $caseId = $this->createCase('APPROVED', [
            'employment_id' => $employmentId,
            'effective_date' => '2026-11-01',
            'base_salary_cents' => 1500000,
        ]);
        $payload = [
            'employment_id' => $employmentId,
            'effective_from' => '2026-11-01',
            'base_salary_cents' => 1500000,
            'currency' => 'CNY',
            'reason' => 'Synthetic approved salary change',
            'case_id' => $caseId,
        ];

        $this->postJson('/v1/payroll/adjustments', $payload, $this->headers('adjust-once-1'))->assertCreated();
        $conflict = $this->postJson('/v1/payroll/adjustments', $payload, $this->headers('adjust-once-2'))->assertConflict();

        $this->assertSame('SALARY_ADJUSTMENT_CASE_ALREADY_APPLIED', $conflict->json('data.reason'));
        $this->assertSame(1, \App\Modules\Payroll\Models\SalaryAdjustment::query()->count());
    }

    public function test_adjustment_amount_must_match_the_approved_case(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $caseId = $this->createCase('APPROVED', [
            'employment_id' => $employmentId,
            'effective_date' => '2026-12-01',
            'base_salary_cents' => 1500000,
        ]);

        $conflict = $this->postJson('/v1/payroll/adjustments', [
            'employment_id' => $employmentId,
            'effective_from' => '2026-12-01',
            'base_salary_cents' => 1600000,
            'currency' => 'CNY',
            'reason' => 'Synthetic approved salary change',
            'case_id' => $caseId,
        ], $this->headers('adjust-amount-1'))->assertConflict();

        $this->assertSame('SALARY_ADJUSTMENT_AMOUNT_MISMATCH', $conflict->json('data.reason'));
        $this->assertSame(0, EmployeeCompensation::query()->count());
    }

    public function test_adjustments_list_returns_the_real_projection_envelope(): void
    {
        $base = $this->seedPayrollBase();
        $employmentId = (int) $base['employment_id'];
        $caseId = $this->createCase('APPROVED', [
            'employment_id' => $employmentId,
            'effective_date' => '2026-12-15',
            'base_salary_cents' => 1750000,
        ]);
        $this->postJson('/v1/payroll/adjustments', [
            'employment_id' => $employmentId,
            'effective_from' => '2026-12-15',
            'base_salary_cents' => 1750000,
            'currency' => 'CNY',
            'reason' => 'Synthetic approved salary change',
            'case_id' => $caseId,
        ], $this->headers('adjust-list-1'))->assertCreated();

        /** @var \Tests\Support\AllowAllAuthorizer $authorizer */
        $authorizer = app(\App\Shared\Authorization\Authorizer::class);
        $authorizer->fieldProfiles['payroll.compensation.read'] = \App\Shared\Authorization\FieldProfile::P3_RESTRICTED;

        $response = $this->getJson('/v1/payroll/adjustments', $this->headers())->assertOk();

        $this->assertSame('LIVE', $response->json('data.freshness'));
        $this->assertFalse($response->json('data.partial'));
        $this->assertSame(1, $response->json('data.total'));
        $this->assertSame($caseId, $response->json('data.items.0.case_id'));
        $this->assertIsInt($response->json('data.items.0.base_salary_cents'));
    }

    public function test_a_denied_read_capability_is_403(): void
    {
        $this->seedPayrollBase();

        /** @var \Tests\Support\AllowAllAuthorizer $authorizer */
        $authorizer = app(\App\Shared\Authorization\Authorizer::class);
        $authorizer->deniedCapabilities = ['payroll.compensation.read'];

        $this->getJson('/v1/payroll/employee-plans', $this->headers())->assertForbidden();
        $this->getJson('/v1/payroll/adjustments', $this->headers())->assertForbidden();
    }

    public function test_an_unauthenticated_read_is_401(): void
    {
        $this->seedPayrollBase();
        $this->app->forgetInstance(\App\Modules\IAM\Contracts\Principal::class);

        $this->getJson('/v1/payroll/employee-plans', $this->headers())->assertUnauthorized();
    }

    /**
     * @return array<string, string>
     */
    private function headers(string $idempotencyKey = ''): array
    {
        $headers = [
            'X-CSRF-Token' => 'test-csrf-token',
        ];

        if ($idempotencyKey !== '') {
            $headers['Idempotency-Key'] = $idempotencyKey;
        }

        return $headers;
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function createCase(string $status, array $payload = []): int
    {
        $case = \App\Modules\Workflow\Models\CaseModel::query()->create([
            'case_no' => 'SYN-'.bin2hex(random_bytes(4)),
            'type' => 'TERMS_CHANGE',
            'subject_type' => 'employment',
            'subject_id' => (int) ($payload['employment_id'] ?? 1),
            'title' => 'Synthetic salary change',
            'payload_json' => $payload,
            'status' => $status,
            'effect_status' => 'NONE',
            'requester_user_id' => 10,
            'template_id' => null,
            'template_version' => 1,
            'template_snapshot_json' => ['synthetic' => true],
            'business_date' => '2026-11-23',
            'submitted_at' => $status === 'DRAFT' ? null : '2026-11-23 01:00:00',
            'closed_at' => in_array($status, ['APPROVED', 'REJECTED'], true) ? '2026-11-23 02:00:00' : null,
        ]);

        return (int) $case->id;
    }
}
