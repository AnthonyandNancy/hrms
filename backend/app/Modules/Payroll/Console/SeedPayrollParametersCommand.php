<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Console;

use App\Modules\Payroll\Models\StatutoryParameter;
use App\Modules\Payroll\Models\TaxBracket;
use App\Modules\Payroll\Services\TaxParameterResolver;
use App\Shared\Time\BusinessDate;
use Illuminate\Console\Command;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Seeds synthetic DEMO parameters. These values are deliberately not legal
 * advice and must never be presented as authoritative for any jurisdiction.
 */
final class SeedPayrollParametersCommand extends Command
{
    private const TAX_BRACKETS = [
        ['lower_bound_cents' => 0, 'upper_bound_cents' => 1_000_000, 'rate_bps' => 3, 'quick_deduction_cents' => 0],
        ['lower_bound_cents' => 1_000_000, 'upper_bound_cents' => 3_000_000, 'rate_bps' => 10, 'quick_deduction_cents' => 70_000],
        ['lower_bound_cents' => 3_000_000, 'upper_bound_cents' => null, 'rate_bps' => 20, 'quick_deduction_cents' => 370_000],
    ];

    protected $signature = 'payroll:seed-parameters
        {--year= : Tax year to seed}
        {--approved-by= : Approver user id (required evidence)}';

    protected $description = 'Seed DEMO-only, versioned statutory parameters for the company';

    public function handle(TaxParameterResolver $parameters): int
    {
        if (! app()->environment(['local', 'development', 'testing'])) {
            $this->error('DEMO parameter seeding is disabled outside local/development/testing. Use the Payroll API for approved production parameters.');

            return self::FAILURE;
        }

        $year = (int) $this->option('year');
        $approvedBy = (int) $this->option('approved-by');
        $from = BusinessDate::tryFrom(sprintf('%04d-01-01', $year));
        $to = BusinessDate::tryFrom(sprintf('%04d-01-01', $year + 1));

        if (preg_match('/^[0-9]{4}$/', (string) $this->option('year')) !== 1 || $year < 2000 || $from === null || $to === null) {
            $this->error('A four-digit --year with a valid next-year boundary (2000-9998) is required.');

            return self::FAILURE;
        }

        if ($approvedBy < 1) {
            $this->error('--approved-by is required: DEMO parameters still record approval evidence.');

            return self::FAILURE;
        }

        // These are obviously synthetic placeholders, not any jurisdiction's
        // real tax or contribution schedule.
        $version = 'DEMO-'.$year.'-V1';
        $evidence = 'DEMO-SYNTHETIC-NOT-LEGAL-ADVICE';
        $definitions = [
            'TAX' => ['THRESHOLD_CENTS' => 500_000],
            'SOCIAL_INSURANCE' => [
                'MIN_BASE_CENTS' => 400_000,
                'MAX_BASE_CENTS' => 3_000_000,
                'EMPLOYEE_RATE' => '8.000000',
                'EMPLOYER_RATE' => '16.000000',
            ],
            'HOUSING_FUND' => [
                'MIN_BASE_CENTS' => 400_000,
                'MAX_BASE_CENTS' => 3_000_000,
                'EMPLOYEE_RATE' => '7.000000',
                'EMPLOYER_RATE' => '7.000000',
            ],
        ];

        try {
            $result = DB::transaction(function () use ($parameters, $definitions, $version, $from, $to, $approvedBy, $evidence): string {
                $rows = StatutoryParameter::query()->where('version', $version)->orderBy('id')->lockForUpdate()->get();

                if ($rows->isNotEmpty()) {
                    return $this->isCompleteDemoVersion($rows, $definitions, $from->value(), $to->value(), $approvedBy, $evidence)
                        ? 'existing' : 'mismatched';
                }

                foreach ($definitions as $set => $values) {
                    $parameters->createVersion([
                        'parameter_set' => $set,
                        'version' => $version,
                        'effective_from' => $from->value(),
                        'effective_to' => $to->value(),
                        ...$values,
                        ...($set === 'TAX' ? ['brackets' => self::TAX_BRACKETS] : []),
                    ], $approvedBy, true, $evidence);
                }

                return 'seeded';
            });
        } catch (\Throwable) {
            $this->error('DEMO_PARAMETER_SEED_FAILED: DEMO parameter seeding failed; all new parameter rows and brackets were rolled back. Existing history was preserved.');

            return self::FAILURE;
        }

        if ($result === 'mismatched') {
            $this->error('DEMO_PARAMETERS_INCOMPLETE_OR_MISMATCHED: existing version is incomplete or does not match the DEMO approval metadata. Nothing was changed; historical versions must not be repaired by this seeder.');

            return self::FAILURE;
        }

        if ($result === 'existing') {
            $this->info('Complete DEMO parameters already exist for this year; nothing was changed.');

            return self::SUCCESS;
        }

        $this->warn('Seeded DEMO statutory parameters. These are synthetic values, not legal advice, and must not be used for real payroll.');

        return self::SUCCESS;
    }

    /**
     * @param  Collection<int, StatutoryParameter>  $rows
     * @param  array<string, array<string, int|string>>  $definitions
     */
    private function isCompleteDemoVersion(Collection $rows, array $definitions, string $from, string $to, int $approvedBy, string $evidence): bool
    {
        if ($rows->count() !== 9) {
            return false;
        }

        foreach ($rows as $row) {
            $expected = $definitions[$row->parameter_set][$row->code] ?? null;

            if ($expected === null || ! $row->is_demo || $row->approved_by !== $approvedBy || $row->evidence_ref !== $evidence
                || $row->getRawOriginal('effective_from') !== $from || $row->getRawOriginal('effective_to') !== $to
                || $row->getRawOriginal('approved_at') === null
                || (is_int($expected) ? $row->value_int !== $expected || $row->value_decimal !== null : $row->value_decimal !== $expected || $row->value_int !== null)) {
                return false;
            }

            unset($definitions[$row->parameter_set][$row->code]);
        }

        $taxId = (int) $rows->firstWhere('parameter_set', 'TAX')?->id;
        $brackets = TaxBracket::query()->whereIn('parameter_set_id', $rows->modelKeys())->orderBy('lower_bound_cents')->get([
            'parameter_set_id', 'lower_bound_cents', 'upper_bound_cents', 'rate_bps', 'quick_deduction_cents',
        ])->toArray();

        return $brackets === array_map(static fn (array $bracket): array => ['parameter_set_id' => $taxId, ...$bracket], self::TAX_BRACKETS);
    }
}
