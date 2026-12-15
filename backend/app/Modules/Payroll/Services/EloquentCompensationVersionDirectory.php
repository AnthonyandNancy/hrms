<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Services;

use App\Modules\Payroll\Contracts\CompensationVersionDirectory;
use App\Modules\Payroll\Models\EmployeeCompensation;
use App\Shared\Time\BusinessDate;
use Illuminate\Database\Eloquent\Collection;

/**
 * Read-only effective compensation resolver. DRAFT/PENDING/SUPERSEDED rows
 * are never valid payroll inputs; activation is an explicit Payroll command.
 */
final class EloquentCompensationVersionDirectory implements CompensationVersionDirectory
{
    public function segmentsForPeriod(int $employmentId, string $periodStart, string $periodEnd): array
    {
        $rows = $this->activeRowsForEmployment($employmentId);

        return $rows
            ->filter(function (EmployeeCompensation $row) use ($rows, $periodStart, $periodEnd): bool {
                $effectiveTo = $this->resolvedEffectiveTo($row, $rows);

                return (string) $row->effective_from <= $periodEnd
                    && ($effectiveTo === null || $effectiveTo >= $periodStart);
            })
            ->sortBy(static fn (EmployeeCompensation $row): string => (string) $row->effective_from.'|'.str_pad((string) $row->id, 20, '0', STR_PAD_LEFT))
            ->map(function (EmployeeCompensation $row) use ($periodStart, $periodEnd, $rows): array {
                $effectiveTo = $this->resolvedEffectiveTo($row, $rows);
                $from = (string) $row->effective_from > $periodStart ? (string) $row->effective_from : $periodStart;
                $to = $effectiveTo !== null && $effectiveTo < $periodEnd
                    ? $effectiveTo
                    : $periodEnd;

                return [
                    'compensation_id' => (int) $row->id,
                    'segment_from' => $from,
                    'segment_to' => $to,
                    'base_salary_cents' => (int) $row->base_salary_cents,
                    'currency' => (string) $row->currency,
                    'contract_version_id' => $row->contract_version_id !== null ? (int) $row->contract_version_id : null,
                    'payroll_scheme_id' => $row->payroll_scheme_id !== null ? (int) $row->payroll_scheme_id : null,
                    'payroll_scheme_version' => $row->payroll_scheme_version !== null ? (int) $row->payroll_scheme_version : null,
                    'salary_scheme_code' => $row->salary_scheme_code !== null ? (string) $row->salary_scheme_code : null,
                    'parameter_overrides' => (array) ($row->parameter_overrides_json ?? []),
                ];
            })
            ->values()
            ->all();
    }

    public function effectiveForEmployment(int $employmentId, string $asOf): ?array
    {
        $rows = $this->activeRowsForEmployment($employmentId);
        $row = $rows
            ->filter(function (EmployeeCompensation $candidate) use ($asOf, $rows): bool {
                $effectiveTo = $this->resolvedEffectiveTo($candidate, $rows);

                return (string) $candidate->effective_from <= $asOf
                    && ($effectiveTo === null || $effectiveTo >= $asOf);
            })
            ->sortByDesc(static fn (EmployeeCompensation $candidate): string => (string) $candidate->effective_from.'|'.str_pad((string) $candidate->id, 20, '0', STR_PAD_LEFT))
            ->first();

        if ($row === null) {
            return null;
        }

        return [
            'compensation_id' => (int) $row->id,
            'employment_id' => (int) $row->employment_id,
            'contract_version_id' => $row->contract_version_id !== null ? (int) $row->contract_version_id : null,
            'effective_from' => (string) $row->effective_from,
            'effective_to' => $this->resolvedEffectiveTo($row, $rows),
            'status' => (string) $row->status,
            'base_salary_cents' => (int) $row->base_salary_cents,
            'currency' => (string) $row->currency,
            'salary_scheme_code' => $row->salary_scheme_code !== null ? (string) $row->salary_scheme_code : null,
            'payroll_scheme_id' => $row->payroll_scheme_id !== null ? (int) $row->payroll_scheme_id : null,
            'payroll_scheme_version' => $row->payroll_scheme_version !== null ? (int) $row->payroll_scheme_version : null,
            'parameter_overrides' => (array) ($row->parameter_overrides_json ?? []),
        ];
    }

    /** @return Collection<int, EmployeeCompensation> */
    private function activeRowsForEmployment(int $employmentId): Collection
    {
        return EmployeeCompensation::query()
            ->where('employment_id', $employmentId)
            ->where('status', 'ACTIVE')
            ->orderBy('effective_from')
            ->orderBy('id')
            ->get();
    }

    /**
     * Resolve a successor's forward termination as a read-time fact. Existing
     * rows stay append-only; ambiguous successor branches intentionally return
     * the stored bound so the payroll overlap blocker remains authoritative.
     *
     * @param  Collection<int, EmployeeCompensation>  $rows
     */
    private function resolvedEffectiveTo(EmployeeCompensation $row, Collection $rows): ?string
    {
        $stored = $row->effective_to !== null ? (string) $row->effective_to : null;
        $successors = $rows->filter(static fn (EmployeeCompensation $candidate): bool => (int) ($candidate->supersedes_id ?? 0) === (int) $row->id
            && (string) $candidate->effective_from > (string) $row->effective_from
        );

        if ($successors->count() !== 1) {
            return $stored;
        }

        $successor = $successors->first();
        $forwardTo = BusinessDate::from((string) $successor->effective_from)->addDays(-1)->value();

        return $stored === null || $forwardTo < $stored ? $forwardTo : $stored;
    }
}
