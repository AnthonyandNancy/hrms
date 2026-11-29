<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\Payroll\Imports\BenefitImportHandler;
use App\Modules\Payroll\Models\BenefitEnrollment;
use App\Modules\Payroll\Models\BenefitPlan;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportRowException;
use Illuminate\Support\Facades\DB;
use Tests\Support\PayrollTestCase;

/**
 * Benefit enrollment import update mode. Business key is the existing
 * employee/plan/effective-date triple, and every change is an append-only
 * enrollment version written by the owning BenefitService.
 */
final class BenefitUpdateImportTest extends PayrollTestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        $this->seedPayrollBase(1_004_567);
    }

    public function test_update_appends_a_new_version_row_and_leaves_the_prior_row_untouched(): void
    {
        $plan = $this->plan('MEDICAL', '2026-01-01', null);
        $created = $this->createEnrollment('MEDICAL', '2026-02-01');
        $prior = (array) DB::table('benefit_enrollments')->where('id', (int) $created['entity_id'])->first();
        $context = $this->context('update');
        $handler = app(BenefitImportHandler::class);

        $normalized = $handler->normalize($this->updateRow('MEDICAL', [
            'base_amount' => '9876.54',
        ]), $context);
        $preview = $handler->classify($normalized, $context);

        $this->assertSame('update', $preview['action']);
        $this->assertSame(234_567, $preview['summary']['old']['base_amount_cents']);
        $this->assertSame(987_654, $preview['summary']['new']['base_amount_cents']);
        $this->assertSame(1, BenefitEnrollment::query()->count(), 'Preview must not write.');

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame('benefit_enrollment', $result['entity_type']);
        $this->assertNotSame((int) $created['entity_id'], (int) $result['entity_id']);

        $new = DB::table('benefit_enrollments')->where('id', (int) $result['entity_id'])->first();
        $this->assertNotNull($new);
        $this->assertSame((int) $plan->id, (int) $new->plan_id);
        $this->assertSame(987_654, $new->base_amount_cents);
        $this->assertIsInt($new->base_amount_cents);
        $this->assertSame(2, (int) $new->version);
        $this->assertSame('2026-02-01', (string) $new->effective_from);

        $this->assertSame(
            $prior,
            (array) DB::table('benefit_enrollments')->where('id', (int) $created['entity_id'])->first(),
            'The prior enrollment version must remain byte-identical.',
        );
        $this->assertSame(2, BenefitEnrollment::query()->count());
    }

    public function test_replay_of_the_same_normalized_update_does_not_append_another_version(): void
    {
        $this->plan('MEDICAL', '2026-01-01', null);
        $created = $this->createEnrollment('MEDICAL', '2026-02-01');
        $context = $this->context('update');
        $handler = app(BenefitImportHandler::class);

        $normalized = $handler->normalize($this->updateRow('MEDICAL', [
            'base_amount' => '9876.54',
        ]), $context);

        $first = $handler->commit($normalized, $context);
        $this->assertSame('update', $first['action']);
        $this->assertNotSame((int) $created['entity_id'], (int) $first['entity_id']);
        $this->assertSame(2, BenefitEnrollment::query()->count());

        $second = $handler->commit($normalized, $context);

        $this->assertSame('replay', $second['action']);
        $this->assertSame((int) $first['entity_id'], (int) $second['entity_id']);
        $this->assertSame(2, BenefitEnrollment::query()->count(), 'A replay must not append another version.');
        $this->assertSame(
            [1, 2],
            BenefitEnrollment::query()->orderBy('version')->pluck('version')->map(static fn (mixed $version): int => (int) $version)->all(),
        );
        $this->assertSame(987_654, (int) BenefitEnrollment::query()->findOrFail((int) $first['entity_id'])->base_amount_cents);
    }

    public function test_reversed_benefit_transaction_blocks_an_enrollment_update_without_writing(): void
    {
        $this->plan('MEDICAL', '2026-01-01', null);
        $created = $this->createEnrollment('MEDICAL', '2026-02-01');
        $context = $this->context('update');
        $handler = app(BenefitImportHandler::class);
        $normalized = $handler->normalize($this->updateRow('MEDICAL', [
            'base_amount' => '9876.54',
        ]), $context);

        $benefits = app(\App\Modules\Payroll\Services\BenefitService::class);
        $transaction = $benefits->createTransaction(10, [
            'enrollment_id' => (int) $created['entity_id'],
            'period' => '2026-02',
        ]);
        $benefits->reverseTransaction(11, (int) $transaction->id, 'Synthetic reversed enrollment update guard.');

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow('MEDICAL', [
                'base_amount' => '9876.54',
            ]), $context),
            'BENEFIT_NOT_UPDATABLE',
            'plan_code',
        );
        $this->assertRowError(
            fn (): array => $handler->commit($normalized, $context),
            'BENEFIT_NOT_UPDATABLE',
            'plan_code',
        );

        $this->assertSame(1, BenefitEnrollment::query()->count());
        $this->assertSame(
            234_567,
            (int) DB::table('benefit_enrollments')->where('id', (int) $created['entity_id'])->value('base_amount_cents'),
        );
        $this->assertSame(2, DB::table('benefit_transactions')->count());
    }

    public function test_blank_base_amount_leaves_the_existing_amount_unchanged(): void
    {
        $this->plan('MEDICAL', '2026-01-01', null);
        $created = $this->createEnrollment('MEDICAL', '2026-02-01');
        $context = $this->context('update');
        $handler = app(BenefitImportHandler::class);

        $normalized = $handler->normalize($this->updateRow('MEDICAL', [
            'base_amount' => '   ',
        ]), $context);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('skipped', $result['action']);
        $this->assertSame('benefit_enrollment', $result['entity_type']);
        $this->assertSame((int) $created['entity_id'], (int) $result['entity_id']);
        $this->assertNotSame([], $result['warnings'] ?? []);
        $this->assertSame(1, BenefitEnrollment::query()->count());
        $this->assertSame(
            234_567,
            (int) DB::table('benefit_enrollments')->where('id', (int) $created['entity_id'])->value('base_amount_cents'),
        );
    }

    public function test_explicit_clear_clears_effective_to_on_a_new_version(): void
    {
        $this->plan('MEDICAL', '2026-01-01', null);
        $created = $this->createEnrollment('MEDICAL', '2026-02-01', '2026-12-31');
        $context = $this->context('update');
        $handler = app(BenefitImportHandler::class);

        $normalized = $handler->normalize($this->updateRow('MEDICAL', [
            'effective_to' => '__CLEAR__',
        ]), $context);
        $preview = $handler->classify($normalized, $context);

        $this->assertSame('update', $preview['action']);
        $this->assertSame('clear', $preview['summary']['new']['effective_to']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertNull(
            DB::table('benefit_enrollments')->where('id', (int) $result['entity_id'])->value('effective_to'),
        );
        $this->assertSame(
            '2026-12-31',
            (string) DB::table('benefit_enrollments')->where('id', (int) $created['entity_id'])->value('effective_to'),
        );
    }

    public function test_unknown_enrollment_key_is_a_stable_row_error(): void
    {
        $this->plan('MEDICAL', '2026-01-01', null);
        $this->createEnrollment('MEDICAL', '2026-02-01');
        $context = $this->context('update');
        $handler = app(BenefitImportHandler::class);

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow('MEDICAL', [
                'effective_from' => '2026-03-01',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'effective_from',
        );

        $this->assertSame(1, BenefitEnrollment::query()->count());
    }

    public function test_changing_the_effective_date_is_rejected_as_non_updatable(): void
    {
        $this->plan('MEDICAL', '2026-01-01', null);
        $created = $this->createEnrollment('MEDICAL', '2026-02-01');
        $context = $this->context('update');
        $handler = app(BenefitImportHandler::class);

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow('MEDICAL', [
                'effective_from' => '2026-03-01',
                'base_amount' => '9876.54',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'effective_from',
        );

        $this->assertSame(1, BenefitEnrollment::query()->count());
        $this->assertSame(
            234_567,
            (int) DB::table('benefit_enrollments')->where('id', (int) $created['entity_id'])->value('base_amount_cents'),
        );
    }

    public function test_changing_the_employee_identity_is_rejected(): void
    {
        $this->plan('MEDICAL', '2026-01-01', null);
        $this->createEnrollment('MEDICAL', '2026-02-01');
        $this->scenario->employment('E0002', 900_000);
        $context = $this->context('update');
        $handler = app(BenefitImportHandler::class);

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow('MEDICAL', [
                'employee_no' => 'E0002',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'employee_no',
        );
    }

    public function test_create_mode_still_creates_an_enrollment(): void
    {
        $plan = $this->plan('MEDICAL', '2026-01-01', null);
        $context = $this->context('create');
        $handler = app(BenefitImportHandler::class);
        $normalized = $handler->normalize($this->benefitRow('MEDICAL', '2026-02-01'), $context);

        $this->assertSame('new', $handler->classify($normalized, $context)['action']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('new', $result['action']);
        $this->assertSame('benefit_enrollment', $result['entity_type']);
        $this->assertSame(1, BenefitEnrollment::query()->count());

        $row = BenefitEnrollment::query()->findOrFail((int) $result['entity_id']);
        $this->assertSame((int) $plan->id, (int) $row->plan_id);
        $this->assertSame(234_567, (int) $row->base_amount_cents);
        $this->assertSame(1, (int) $row->version);
    }

    /**
     * @return array<string, mixed>
     */
    private function createEnrollment(string $planCode, string $effectiveFrom, ?string $effectiveTo = null): array
    {
        $handler = app(BenefitImportHandler::class);
        $context = $this->context('create', 51);
        $row = $this->benefitRow($planCode, $effectiveFrom);

        if ($effectiveTo !== null) {
            $row['effective_to'] = $effectiveTo;
        }

        return $handler->commit($handler->normalize($row, $context), $context);
    }

    private function context(string $mode, int $jobId = 52): ImportContext
    {
        return new ImportContext(
            principal: $this->app->make(Principal::class),
            jobId: $jobId,
            businessDate: '2026-11-23',
            scopeHash: str_repeat($mode === 'update' ? 'd' : 'b', 64),
            mode: $mode,
        );
    }

    /**
     * @return array<string, string>
     */
    private function benefitRow(string $planCode, string $effectiveFrom): array
    {
        return [
            'employee_no' => 'E0001',
            'plan_code' => $planCode,
            'base_amount' => '2345.67',
            'effective_from' => $effectiveFrom,
            'effective_to' => '',
        ];
    }

    /**
     * @param  array<string, string>  $overrides
     * @return array<string, string>
     */
    private function updateRow(string $planCode, array $overrides = []): array
    {
        return array_merge([
            'employee_no' => 'E0001',
            'plan_code' => $planCode,
            'base_amount' => '',
            'effective_from' => '2026-02-01',
            'effective_to' => '',
        ], $overrides);
    }

    private function plan(string $code, string $from, ?string $to): BenefitPlan
    {
        return BenefitPlan::query()->create([
            'code' => $code,
            'name' => 'Synthetic '.$code,
            'employer_rate' => '0.160000',
            'employee_rate' => '0.080000',
            'effective_from' => $from,
            'effective_to' => $to,
            'version' => 1,
            'created_by' => 10,
            'created_at' => $this->clock->now(),
        ]);
    }

    /**
     * @param  callable(): array<string, mixed>  $operation
     */
    private function assertRowError(callable $operation, string $code, string $field): void
    {
        try {
            $operation();
            $this->fail("Expected ImportRowException {$code}.");
        } catch (ImportRowException $exception) {
            $this->assertSame($code, $exception->errorCode);
            $this->assertSame($field, $exception->field);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $exception->getMessage());
        }
    }
}
