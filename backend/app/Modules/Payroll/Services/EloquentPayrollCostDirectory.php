<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Services;

use App\Modules\Payroll\Contracts\PayrollCostDirectory;
use App\Modules\Payroll\Contracts\PayrollCostRow;
use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Models\PayrollScheme;

/**
 * Payroll-owned projection over immutable published payroll runs.
 *
 * Only sealed financial states are included. A run becomes visible to the
 * reporting date once it has been published and its pay date is on or before
 * the requested business date. Amounts remain integer minor units.
 */
final class EloquentPayrollCostDirectory implements PayrollCostDirectory
{
    public function available(): bool
    {
        return true;
    }

    public function unavailableReason(): ?string
    {
        return null;
    }

    /** @return list<PayrollCostRow> */
    public function costByEntity(string $asOf): array
    {
        $runs = PayrollRun::query()
            ->whereIn('status', ['PUBLISHED', 'PAID', 'CLOSED'])
            ->whereNotNull('published_at')
            ->whereDate('pay_date', '<=', $asOf)
            ->orderBy('id')
            ->get(['id', 'scheme_id', 'gross_cents', 'net_cents', 'employer_cost_cents']);

        if ($runs->isEmpty()) {
            return [];
        }

        $currencies = PayrollScheme::query()
            ->whereIn('id', $runs->pluck('scheme_id')->map(static fn (mixed $id): int => (int) $id)->unique()->all())
            ->pluck('currency', 'id');

        return $runs->map(static function (PayrollRun $run) use ($currencies): PayrollCostRow {
            $currency = strtoupper((string) ($currencies[(int) $run->scheme_id] ?? 'CNY'));

            return new PayrollCostRow(
                (int) $run->gross_cents,
                (int) $run->net_cents,
                (int) $run->employer_cost_cents,
                $currency,
            );
        })->all();
    }
}
