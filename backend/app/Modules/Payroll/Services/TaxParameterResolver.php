<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Services;

use App\Modules\Payroll\Domain\TaxBracket as TaxBracketDto;
use App\Modules\Payroll\Domain\TaxTable;
use App\Modules\Payroll\Enums\PayrollParameterSet;
use App\Modules\Payroll\Models\StatutoryParameter;
use App\Modules\Payroll\Models\TaxBracket;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Money\Percentage;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Resolves the approved, effective parameter versions for the company.
 * There is deliberately no default statutory rate in this class.
 */
final class TaxParameterResolver
{
    public function __construct(private readonly Clock $clock) {}

    /**
     * Return the version label effective on the given instant.
     * Parameters effective on that business date are selected; an
     * unconfigured set fails closed rather than inventing rates.
     */
    public function versionFor(string $parameterSet, BusinessDate $on): string
    {
        $date = $on->value();
        $row = $this->resolvableParameters()
            ->where('parameter_set', $parameterSet)
            ->where('effective_from', '<=', $date)
            ->where('effective_to', '>', $date)
            ->orderByDesc('effective_from')
            ->orderByDesc('id')
            ->first();

        if ($row === null) {
            throw new ConflictException("No approved {$parameterSet} parameters are effective for the company.", [
                'reason' => 'STATUTORY_PARAMETERS_MISSING',
                'parameter_set' => $parameterSet,
                'on' => $date,
            ]);
        }

        return (string) $row->version;
    }

    public function taxTable(BusinessDate $on): TaxTable
    {
        $threshold = $this->parameter(PayrollParameterSet::TAX, 'THRESHOLD_CENTS', $on);
        $version = (string) $threshold->version;

        $setRows = $this->resolvableParameters()
            ->where('parameter_set', PayrollParameterSet::TAX->value)
            ->where('version', $version)
            ->where('effective_from', '<=', $on->value())
            ->where('effective_to', '>', $on->value())
            ->orderBy('id')
            ->get();

        return $this->taxTableFromRows($version, $threshold, $setRows);
    }

    public function taxTableForVersion(string $version): TaxTable
    {
        $rows = $this->resolvableParameters()
            ->where('parameter_set', PayrollParameterSet::TAX->value)
            ->where('version', $version)
            ->orderBy('id')
            ->get();
        $threshold = $rows->firstWhere('code', 'THRESHOLD_CENTS');

        if (! $threshold instanceof StatutoryParameter) {
            throw new ConflictException('The selected tax parameter version is missing its threshold.', [
                'reason' => 'STATUTORY_PARAMETER_MISSING',
                'parameter_set' => PayrollParameterSet::TAX->value,
                'code' => 'THRESHOLD_CENTS',
                'parameter_version' => $version,
            ]);
        }

        return $this->taxTableFromRows($version, $threshold, $rows);
    }

    /**
     * @param  Collection<int, StatutoryParameter>  $setRows
     */
    private function taxTableFromRows(string $version, StatutoryParameter $threshold, Collection $setRows): TaxTable
    {
        $bracketRows = TaxBracket::query()
            ->whereIn('parameter_set_id', $setRows->pluck('id')->all())
            ->orderBy('lower_bound_cents')
            ->get();

        if ($bracketRows->isEmpty()) {
            throw new ConflictException('The selected tax parameter version has no brackets.', [
                'reason' => 'TAX_BRACKETS_MISSING',
                'parameter_version' => $version,
            ]);
        }

        $brackets = $bracketRows->map(static fn (TaxBracket $bracket): TaxBracketDto => new TaxBracketDto(
            lowerCents: (int) $bracket->lower_bound_cents,
            upperCents: $bracket->upper_bound_cents !== null ? (int) $bracket->upper_bound_cents : null,
            rate: Percentage::fromScaledInt((int) $bracket->rate_bps * 10000),
            quickDeductionCents: (int) $bracket->quick_deduction_cents,
        ))->values()->all();

        return new TaxTable(
            version: $version,
            thresholdCents: (int) $threshold->value_int,
            brackets: $brackets,
        );
    }

    /**
     * @return array{version: string, employee_rate: Percentage, employer_rate: Percentage, min_base_cents: int, max_base_cents: int}
     */
    public function insuranceRule(string $set, BusinessDate $on): array
    {
        $parameterSet = PayrollParameterSet::from($set);
        $min = $this->parameter($parameterSet, 'MIN_BASE_CENTS', $on);
        $max = $this->parameter($parameterSet, 'MAX_BASE_CENTS', $on);
        $employee = $this->parameter($parameterSet, 'EMPLOYEE_RATE', $on);
        $employer = $this->parameter($parameterSet, 'EMPLOYER_RATE', $on);

        return $this->insuranceRuleFromRows($parameterSet, $min, $max, $employee, $employer);
    }

    /**
     * @return array{version: string, employee_rate: Percentage, employer_rate: Percentage, min_base_cents: int, max_base_cents: int}
     */
    public function insuranceRuleForVersion(string $set, string $version): array
    {
        $parameterSet = PayrollParameterSet::from($set);
        $rows = $this->resolvableParameters()
            ->where('parameter_set', $parameterSet->value)
            ->where('version', $version)
            ->get()
            ->keyBy('code');
        $required = ['MIN_BASE_CENTS', 'MAX_BASE_CENTS', 'EMPLOYEE_RATE', 'EMPLOYER_RATE'];

        foreach ($required as $code) {
            if (! $rows->get($code) instanceof StatutoryParameter) {
                throw new ConflictException('The selected statutory parameter version is incomplete.', [
                    'reason' => 'STATUTORY_PARAMETER_MISSING',
                    'parameter_set' => $parameterSet->value,
                    'code' => $code,
                    'parameter_version' => $version,
                ]);
            }
        }

        return $this->insuranceRuleFromRows(
            $parameterSet,
            $rows->get('MIN_BASE_CENTS'),
            $rows->get('MAX_BASE_CENTS'),
            $rows->get('EMPLOYEE_RATE'),
            $rows->get('EMPLOYER_RATE'),
        );
    }

    /**
     * @return array{version: string, employee_rate: Percentage, employer_rate: Percentage, min_base_cents: int, max_base_cents: int}
     */
    private function insuranceRuleFromRows(
        PayrollParameterSet $parameterSet,
        StatutoryParameter $min,
        StatutoryParameter $max,
        StatutoryParameter $employee,
        StatutoryParameter $employer,
    ): array {
        $version = (string) $min->version;

        foreach ([$max, $employee, $employer] as $row) {
            if ((string) $row->version !== $version) {
                throw new ConflictException('The effective statutory parameter rows do not share one version.', [
                    'reason' => 'STATUTORY_PARAMETER_VERSION_MIXED',
                    'parameter_set' => $parameterSet->value,
                ]);
            }
        }

        if ((int) $min->value_int > (int) $max->value_int) {
            throw new ValidationException(['statutory_parameters' => ['The minimum base must not exceed the maximum base.']]);
        }

        return [
            'version' => $version,
            'employee_rate' => Percentage::fromPercent((string) $employee->value_decimal),
            'employer_rate' => Percentage::fromPercent((string) $employer->value_decimal),
            'min_base_cents' => (int) $min->value_int,
            'max_base_cents' => (int) $max->value_int,
        ];
    }

    private function parameter(PayrollParameterSet $set, string $code, BusinessDate $date): StatutoryParameter
    {
        $row = $this->resolvableParameters()
            ->where('parameter_set', $set->value)
            ->where('code', $code)
            ->where('effective_from', '<=', $date->value())
            ->where('effective_to', '>', $date->value())
            ->orderByDesc('effective_from')
            ->orderByDesc('id')
            ->first();

        if ($row === null) {
            throw new ConflictException("No approved {$set->value} parameter {$code} is effective for the company.", [
                'reason' => 'STATUTORY_PARAMETER_MISSING',
                'parameter_set' => $set->value,
                'code' => $code,
                'on' => $date->value(),
            ]);
        }

        return $row;
    }

    /**
     * @return Builder<StatutoryParameter>
     */
    private function resolvableParameters(): Builder
    {
        $query = StatutoryParameter::query();

        if (app()->environment('production')) {
            $query->where('is_demo', false);
        }

        return $query;
    }

    /**
     * Persist a complete, approved parameter version and its brackets. Input
     * rates are decimal strings; bps conversion is exact (percentage * 100).
     *
     * @param  array<string, mixed>  $data
     * @return list<StatutoryParameter>
     */
    public function createVersion(array $data, int $approvedBy, bool $isDemo = false, ?string $evidenceRef = null): array
    {
        if ($isDemo && app()->environment('production')) {
            throw new ConflictException('DEMO statutory parameters are disabled in production.', [
                'reason' => 'DEMO_PARAMETERS_DISABLED_IN_PRODUCTION',
            ]);
        }

        $set = PayrollParameterSet::from((string) $data['parameter_set']);
        $version = (string) $data['version'];
        $from = BusinessDate::from((string) $data['effective_from'])->value();
        $to = BusinessDate::from((string) ($data['effective_to'] ?? BusinessDate::OPEN_END))->value();
        $evidence = $evidenceRef ?? (string) ($data['evidence_ref'] ?? '');

        if (trim($evidence) === '') {
            throw new ValidationException(['evidence_ref' => ['Statutory parameter versions require approval evidence.']]);
        }

        return DB::transaction(function () use ($set, $version, $from, $to, $data, $approvedBy, $isDemo, $evidence): array {
            $rows = [];
            $now = $this->clock->now();

            foreach ($this->requiredCodes($set) as $code) {
                $value = $data[$code] ?? null;

                if ($value === null) {
                    throw new ValidationException([$code => ["The {$code} value is required for {$set->value}."]]);
                }

                $row = StatutoryParameter::query()->create([
                    'parameter_set' => $set->value,
                    'code' => $code,
                    'value_decimal' => is_string($value) ? $value : null,
                    'value_int' => is_int($value) ? $value : (is_numeric($value) && str_contains((string) $value, '.') === false ? (int) $value : null),
                    'effective_from' => $from,
                    'effective_to' => $to,
                    'version' => $version,
                    'approved_by' => $approvedBy,
                    'approved_at' => $now,
                    'evidence_ref' => $evidence,
                    'is_demo' => $isDemo,
                ]);

                $rows[] = $row;
            }

            if ($set === PayrollParameterSet::TAX) {
                $brackets = (array) ($data['brackets'] ?? []);

                if ($brackets === []) {
                    throw new ValidationException(['brackets' => ['Tax parameter versions require brackets.']]);
                }

                foreach ($brackets as $bracket) {
                    // Keep relationships explicit: the THRESHOLD row carries
                    // the set version; brackets reference it.
                    TaxBracket::query()->create([
                        'parameter_set_id' => (int) $rows[0]->id,
                        'lower_bound_cents' => (int) $bracket['lower_bound_cents'],
                        'upper_bound_cents' => $bracket['upper_bound_cents'] !== null ? (int) $bracket['upper_bound_cents'] : null,
                        'rate_bps' => (int) $bracket['rate_bps'],
                        'quick_deduction_cents' => (int) ($bracket['quick_deduction_cents'] ?? 0),
                        'created_at' => $now,
                    ]);
                }
            }

            return $rows;
        });
    }

    /**
     * @return list<string>
     */
    private function requiredCodes(PayrollParameterSet $set): array
    {
        return match ($set) {
            PayrollParameterSet::TAX => ['THRESHOLD_CENTS'],
            PayrollParameterSet::SOCIAL_INSURANCE, PayrollParameterSet::HOUSING_FUND => ['MIN_BASE_CENTS', 'MAX_BASE_CENTS', 'EMPLOYEE_RATE', 'EMPLOYER_RATE'],
            PayrollParameterSet::ROUNDING => ['MODE'],
        };
    }
}
