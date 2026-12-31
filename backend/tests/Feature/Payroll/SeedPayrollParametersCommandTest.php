<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Payroll\Models\StatutoryParameter;
use App\Modules\Payroll\Models\TaxBracket;
use App\Modules\Payroll\Services\TaxParameterResolver;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

final class SeedPayrollParametersCommandTest extends TestCase
{
    use RefreshDatabase;

    private FrozenClock $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FrozenClock('2026-12-15T09:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
    }

    public function test_clean_demo_is_complete_and_same_year_rerun_preserves_rows_and_brackets(): void
    {
        $this->artisan('payroll:seed-parameters', $this->seedOptions())->assertSuccessful();

        $rows = StatutoryParameter::query()->where('version', 'DEMO-2026-V1')->get();
        $this->assertCount(9, $rows);
        $this->assertSame(['HOUSING_FUND' => 4, 'SOCIAL_INSURANCE' => 4, 'TAX' => 1], $rows->countBy('parameter_set')->sortKeys()->all());
        foreach ($rows as $row) {
            $this->assertTrue($row->is_demo);
            $this->assertSame('DEMO-SYNTHETIC-NOT-LEGAL-ADVICE', $row->evidence_ref);
            $this->assertSame(99, $row->approved_by);
            $this->assertSame('2026-12-15T09:00:00+00:00', $row->approved_at->toIso8601String());
            $this->assertSame('2026-01-01', $row->getRawOriginal('effective_from'));
            $this->assertSame('2027-01-01', $row->getRawOriginal('effective_to'));
        }
        $this->assertSame($this->brackets(), TaxBracket::query()->orderBy('lower_bound_cents')->get([
            'lower_bound_cents', 'upper_bound_cents', 'rate_bps', 'quick_deduction_cents',
        ])->toArray());
        $before = $this->history();
        $this->clock->setNow('2026-12-16T09:00:00Z');

        $this->artisan('payroll:seed-parameters', $this->seedOptions())->assertSuccessful();

        $this->assertSame($before, $this->history());
    }

    #[DataProvider('incompleteVersions')]
    public function test_partial_or_mismatched_version_is_rejected_without_changing_history(string $defect): void
    {
        $this->existingVersion($defect);
        $before = $this->history();

        $exit = Artisan::call('payroll:seed-parameters', $this->seedOptions());
        $output = Artisan::output();

        $this->assertSame(1, $exit, $output);
        $this->assertStringContainsString('DEMO_PARAMETERS_INCOMPLETE_OR_MISMATCHED', $output);
        $this->assertStringNotContainsString('already exist', $output);
        $this->assertSame($before, $this->history());
    }

    /** @return iterable<string, array{string}> */
    public static function incompleteVersions(): iterable
    {
        foreach (['partial', 'non_demo', 'evidence', 'effective_from', 'effective_to', 'approver', 'brackets'] as $defect) {
            yield $defect => [$defect];
        }
    }

    #[DataProvider('failedSets')]
    public function test_failure_in_any_set_rolls_back_all_new_rows_and_brackets(string $failedSet): void
    {
        $this->existingVersion('complete', 'LIVE-2025-V1', '2025-01-01', '2026-01-01');
        $before = $this->history();
        StatutoryParameter::creating(static function (StatutoryParameter $row) use ($failedSet): void {
            if ($row->parameter_set === $failedSet && $row->version === 'DEMO-2026-V1') {
                throw new \RuntimeException('SQLSTATE synthetic-secret sql-binding@example.test');
            }
        });

        $exit = Artisan::call('payroll:seed-parameters', $this->seedOptions());
        $output = Artisan::output();

        $this->assertSame(1, $exit, $output);
        $this->assertSame($before, $this->history());
        $this->assertStringContainsString('DEMO_PARAMETER_SEED_FAILED', $output);
        $this->assertStringNotContainsString('SQLSTATE', $output);
        $this->assertStringNotContainsString('synthetic-secret', $output);
        $this->assertStringNotContainsString('sql-binding@example.test', $output);
    }

    /** @return iterable<string, array{string}> */
    public static function failedSets(): iterable
    {
        foreach (['TAX', 'SOCIAL_INSURANCE', 'HOUSING_FUND'] as $set) {
            yield $set => [$set];
        }
    }

    public function test_demo_year_includes_december_31_but_not_the_next_january_1(): void
    {
        $this->artisan('payroll:seed-parameters', $this->seedOptions())->assertSuccessful();
        $resolver = app(TaxParameterResolver::class);

        foreach (['TAX', 'SOCIAL_INSURANCE', 'HOUSING_FUND'] as $set) {
            try {
                $version = $resolver->versionFor($set, BusinessDate::from('2026-12-31'));
            } catch (ConflictException) {
                $this->fail('The DEMO version must include December 31.');
            }
            $this->assertSame('DEMO-2026-V1', $version);
            try {
                $resolver->versionFor($set, BusinessDate::from('2027-01-01'));
                $this->fail('The DEMO version must not apply in the next year.');
            } catch (ConflictException $exception) {
                $this->assertSame('STATUTORY_PARAMETERS_MISSING', $exception->details()['reason']);
            }
        }
        $this->assertSame('DEMO-2026-V1', $resolver->taxTable(BusinessDate::from('2026-12-31'))->version);
        $this->assertSame('DEMO-2026-V1', $resolver->insuranceRule('SOCIAL_INSURANCE', BusinessDate::from('2026-12-31'))['version']);
        $this->assertSame('DEMO-2026-V1', $resolver->insuranceRule('HOUSING_FUND', BusinessDate::from('2026-12-31'))['version']);
    }

    public function test_direct_demo_seeding_is_refused_in_production_without_changing_history(): void
    {
        $this->existingVersion('complete', 'LIVE-2025-V1', '2025-01-01', '2026-01-01');
        $before = $this->history();
        $this->app['env'] = 'production';

        $exit = Artisan::call('payroll:seed-parameters', $this->seedOptions());
        $output = Artisan::output();

        $this->assertSame(1, $exit, $output);
        $this->assertStringContainsString('DEMO parameter seeding is disabled', $output);
        $this->assertSame($before, $this->history());
    }

    public function test_production_resolver_excludes_demo_history_and_rejects_demo_writes_but_accepts_official_versions(): void
    {
        $this->artisan('payroll:seed-parameters', $this->seedOptions())->assertSuccessful();
        $this->assertDatabaseCount('statutory_parameters', 9);
        $this->assertDatabaseCount('tax_brackets', 3);
        $before = $this->history();
        $resolver = app(TaxParameterResolver::class);
        $on = BusinessDate::from('2026-12-31');
        $this->app['env'] = 'production';

        $outcomes = [];
        foreach ([
            'versionFor TAX' => static fn (): string => $resolver->versionFor('TAX', $on),
            'taxTable' => static fn (): string => $resolver->taxTable($on)->version,
            'insuranceRule SI' => static fn (): string => $resolver->insuranceRule('SOCIAL_INSURANCE', $on)['version'],
            'insuranceRule HF' => static fn (): string => $resolver->insuranceRule('HOUSING_FUND', $on)['version'],
        ] as $path => $resolve) {
            try {
                $outcomes[$path] = 'resolved:'.$resolve();
            } catch (ConflictException $exception) {
                $outcomes[$path] = $exception->details()['reason'];
            }
        }

        try {
            $resolver->createVersion([
                'parameter_set' => 'TAX',
                'version' => 'DEMO-API-2026-V1',
                'effective_from' => '2026-01-01',
                'effective_to' => '2027-01-01',
                'evidence_ref' => 'SQLSTATE synthetic-secret sql-binding@example.test',
                'THRESHOLD_CENTS' => 500_000,
                'brackets' => $this->brackets(),
            ], 99, isDemo: true);
            $outcomes['createVersion DEMO'] = 'created';
        } catch (ConflictException $exception) {
            $outcomes['createVersion DEMO'] = $exception->details()['reason'];
            $this->assertSame('DEMO statutory parameters are disabled in production.', $exception->getMessage());
            $this->assertSame(['reason' => 'DEMO_PARAMETERS_DISABLED_IN_PRODUCTION'], $exception->details());
        }

        $this->assertSame([
            'versionFor TAX' => 'STATUTORY_PARAMETERS_MISSING',
            'taxTable' => 'STATUTORY_PARAMETER_MISSING',
            'insuranceRule SI' => 'STATUTORY_PARAMETER_MISSING',
            'insuranceRule HF' => 'STATUTORY_PARAMETER_MISSING',
            'createVersion DEMO' => 'DEMO_PARAMETERS_DISABLED_IN_PRODUCTION',
        ], $outcomes);
        $this->assertSame($before, $this->history());

        $version = 'SYNTHETIC-APPROVED-2026-V1';
        $definitions = [
            'TAX' => ['THRESHOLD_CENTS' => 500_000, 'brackets' => $this->brackets()],
            'SOCIAL_INSURANCE' => ['MIN_BASE_CENTS' => 400_000, 'MAX_BASE_CENTS' => 3_000_000, 'EMPLOYEE_RATE' => '8.000000', 'EMPLOYER_RATE' => '16.000000'],
            'HOUSING_FUND' => ['MIN_BASE_CENTS' => 400_000, 'MAX_BASE_CENTS' => 3_000_000, 'EMPLOYEE_RATE' => '7.000000', 'EMPLOYER_RATE' => '7.000000'],
        ];
        foreach ($definitions as $set => $values) {
            $rows = $resolver->createVersion([
                'parameter_set' => $set,
                'version' => $version,
                'effective_from' => '2026-01-01',
                'effective_to' => '2027-01-01',
                'evidence_ref' => 'SYNTHETIC-OFFICIAL-APPROVAL-FIXTURE',
                ...$values,
            ], 99, isDemo: false);
            foreach ($rows as $row) {
                $this->assertFalse($row->is_demo);
            }
            $this->assertSame($version, $resolver->versionFor($set, $on));
        }
        $this->assertDatabaseCount('statutory_parameters', 18);
        $this->assertDatabaseCount('tax_brackets', 6);
        $this->assertSame($before['parameters'], StatutoryParameter::query()->where('is_demo', true)->orderBy('id')->get()->toArray());
        $table = $resolver->taxTable($on);
        $this->assertSame($version, $table->version);
        $this->assertSame(500_000, $table->thresholdCents);
        $this->assertCount(3, $table->brackets);
        foreach (['SOCIAL_INSURANCE', 'HOUSING_FUND'] as $set) {
            $rule = $resolver->insuranceRule($set, $on);
            $this->assertSame($version, $rule['version']);
            $this->assertSame(400_000, $rule['min_base_cents']);
            $this->assertSame(3_000_000, $rule['max_base_cents']);
        }

        $this->app['env'] = 'testing';
        $resolver->createVersion([
            'parameter_set' => 'TAX',
            'version' => $version,
            'effective_from' => '2026-02-01',
            'effective_to' => '2027-01-01',
            'evidence_ref' => 'DEMO-SYNTHETIC-NOT-LEGAL-ADVICE',
            ...$definitions['TAX'],
            'THRESHOLD_CENTS' => 123_456,
        ], 99, isDemo: true);
        $before = $this->history();
        $this->app['env'] = 'production';

        $table = $resolver->taxTable($on);
        $this->assertSame($version, $table->version);
        $this->assertSame(500_000, $table->thresholdCents);
        $this->assertCount(3, $table->brackets, 'DEMO rows sharing an official version must not contribute brackets.');
        $this->assertSame($before, $this->history());
    }

    public function test_parameter_dates_are_typed_and_locked_versions_remain_loadable(): void
    {
        $this->artisan('payroll:seed-parameters', $this->seedOptions())->assertSuccessful();
        $resolver = app(TaxParameterResolver::class);

        $this->assertSame(
            'DEMO-2026-V1',
            $resolver->versionFor('TAX', BusinessDate::from('2026-12-31')),
        );
        $this->assertSame(
            'DEMO-2026-V1',
            $resolver->taxTableForVersion('DEMO-2026-V1')->version,
        );
        $this->expectException(ConflictException::class);
        $resolver->versionFor('TAX', BusinessDate::from('2027-01-01'));
    }

    public function test_demo_year_must_have_a_valid_four_digit_exclusive_end(): void
    {
        $this->artisan('payroll:seed-parameters', [...$this->seedOptions(), '--year' => '9999'])->assertFailed();
        $this->assertSame(0, StatutoryParameter::query()->count());
        $this->assertSame(0, TaxBracket::query()->count());

        $this->artisan('payroll:seed-parameters', [...$this->seedOptions(), '--year' => '9998'])->assertSuccessful();
        $this->assertDatabaseHas('statutory_parameters', [
            'version' => 'DEMO-9998-V1', 'effective_to' => '9999-01-01',
        ]);
    }

    /** @return array<string, string> */
    private function seedOptions(): array
    {
        return ['--year' => '2026', '--approved-by' => '99'];
    }

    private function existingVersion(string $defect, string $version = 'DEMO-2026-V1', string $from = '2026-01-01', string $to = '2027-01-01'): void
    {
        $values = [
            'TAX' => ['THRESHOLD_CENTS' => 500_000],
            'SOCIAL_INSURANCE' => ['MIN_BASE_CENTS' => 400_000, 'MAX_BASE_CENTS' => 3_000_000, 'EMPLOYEE_RATE' => '8.000000', 'EMPLOYER_RATE' => '16.000000'],
            'HOUSING_FUND' => ['MIN_BASE_CENTS' => 400_000, 'MAX_BASE_CENTS' => 3_000_000, 'EMPLOYEE_RATE' => '7.000000', 'EMPLOYER_RATE' => '7.000000'],
        ];

        foreach ($values as $set => $codes) {
            foreach ($codes as $code => $value) {
                $row = StatutoryParameter::query()->create([
                    'parameter_set' => $set,
                    'code' => $code,
                    'value_int' => is_int($value) ? $value : null,
                    'value_decimal' => is_string($value) ? $value : null,
                    'version' => $version,
                    'is_demo' => $defect !== 'non_demo' && $version === 'DEMO-2026-V1',
                    'evidence_ref' => $defect === 'evidence' ? 'SYNTHETIC-WRONG-EVIDENCE' : 'DEMO-SYNTHETIC-NOT-LEGAL-ADVICE',
                    'effective_from' => $defect === 'effective_from' ? '2026-02-01' : $from,
                    'effective_to' => $defect === 'effective_to' ? '2026-12-31' : $to,
                    'approved_by' => $defect === 'approver' ? 100 : 99,
                    'approved_at' => app(Clock::class)->now(),
                ]);

                if ($set === 'TAX' && $defect !== 'brackets') {
                    foreach ($this->brackets() as $bracket) {
                        TaxBracket::query()->create(['parameter_set_id' => $row->id, ...$bracket, 'created_at' => app(Clock::class)->now()]);
                    }
                }
                if ($defect === 'partial') {
                    return;
                }
            }
        }
    }

    /** @return list<array{lower_bound_cents: int, upper_bound_cents: int|null, rate_bps: int, quick_deduction_cents: int}> */
    private function brackets(): array
    {
        return [
            ['lower_bound_cents' => 0, 'upper_bound_cents' => 1_000_000, 'rate_bps' => 3, 'quick_deduction_cents' => 0],
            ['lower_bound_cents' => 1_000_000, 'upper_bound_cents' => 3_000_000, 'rate_bps' => 10, 'quick_deduction_cents' => 70_000],
            ['lower_bound_cents' => 3_000_000, 'upper_bound_cents' => null, 'rate_bps' => 20, 'quick_deduction_cents' => 370_000],
        ];
    }

    /** @return array{parameters: list<array<string, mixed>>, brackets: list<array<string, mixed>>} */
    private function history(): array
    {
        return [
            'parameters' => StatutoryParameter::query()->orderBy('id')->get()->toArray(),
            'brackets' => TaxBracket::query()->orderBy('id')->get()->toArray(),
        ];
    }
}
