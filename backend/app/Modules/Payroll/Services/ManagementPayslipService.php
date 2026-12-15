<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Services;

use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Models\Payslip;
use App\Modules\Payroll\Models\PayslipLine;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\PayrollRunMembershipDirectory;
use App\Shared\Authorization\FieldSet;
use App\Shared\Authorization\PrincipalResolver;
use App\Shared\Authorization\ResourceRef;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Database\Eloquent\Builder;

/**
 * Management payslip projection.
 *
 * The run anchor is the authorization boundary: a caller must be a recorded
 * member of the run and hold payroll.payslip.read. Amounts are then resolved
 * through the P3 field set per payslip; a missing key means "not authorized",
 * never zero.
 */
final class ManagementPayslipService
{
    public function __construct(
        private readonly PrincipalResolver $principals,
        private readonly Authorizer $authorizer,
        private readonly PayrollRunMembershipDirectory $membership,
        private readonly CompanyBusinessDate $businessDates,
    ) {}

    /**
     * @param  array{run_id?: int|null, employment_id?: int|null, period?: string|null}  $filters
     * @return list<array<string, mixed>>
     */
    public function list(array $filters): array
    {
        $principal = $this->principals->resolve();
        $businessDate = $this->businessDates->today()->value();
        $runIds = $this->membership->runIdsForUser($principal->userId(), $businessDate);

        $query = Payslip::query()
            ->whereIn('run_id', $runIds === [] ? [-1] : $runIds)
            ->whereNotNull('published_at')
            ->when(isset($filters['run_id']), fn (Builder $query): Builder => $query->where('run_id', (int) $filters['run_id']))
            ->when(isset($filters['employment_id']), fn (Builder $query): Builder => $query->where('employment_id', (int) $filters['employment_id']))
            ->when(isset($filters['period']), fn (Builder $query): Builder => $query->whereIn(
                'run_id',
                PayrollRun::query()->where('period', (string) $filters['period'])->pluck('id')->all() ?: [-1],
            ))
            ->orderByDesc('published_at')
            ->orderByDesc('id');

        $runs = PayrollRun::query()
            ->whereIn('id', (clone $query)->pluck('run_id')->unique()->all() ?: [-1])
            ->get()
            ->keyBy('id');

        return $query->get()->map(fn (Payslip $payslip): array => $this->summary(
            $payslip,
            $this->fieldsFor($payslip, $businessDate),
            $runs->get((int) $payslip->run_id),
        ))->all();
    }

    public function resolvePublishedRunId(int $payslipId): int
    {
        $payslip = Payslip::query()
            ->whereKey($payslipId)
            ->whereNotNull('published_at')
            ->first();

        if ($payslip === null) {
            throw new NotFoundOrForbiddenException;
        }

        return (int) $payslip->run_id;
    }

    /**
     * @return array<string, mixed>
     */
    public function detail(int $id): array
    {
        $payslip = Payslip::query()->whereKey($id)->first();

        if ($payslip === null || $payslip->published_at === null) {
            throw new NotFoundOrForbiddenException;
        }

        $principal = $this->principals->resolve();
        $businessDate = $this->businessDates->today()->value();

        if (! $this->membership->isMember($principal->userId(), (int) $payslip->run_id, 'payroll.payslip.read')) {
            throw new NotFoundOrForbiddenException;
        }

        $run = PayrollRun::query()->whereKey((int) $payslip->run_id)->first();
        $fields = $this->fieldsFor($payslip, $businessDate);

        return [
            ...$this->summary($payslip, $fields, $run),
            'lines' => PayslipLine::query()
                ->where('payslip_id', $payslip->id)
                ->orderBy('sort_order')
                ->get()
                ->map(fn (PayslipLine $line): array => [
                    'item_code' => (string) $line->item_code,
                    'category' => (string) $line->category,
                    'quantity_scaled' => (int) $line->quantity_scaled,
                    'unit' => (string) $line->unit,
                    ...($fields->isVisible('gross') ? [
                        'rate_scaled' => (int) $line->rate_scaled,
                        'amount_cents' => (int) $line->amount_cents,
                    ] : []),
                    'taxable' => (bool) $line->taxable,
                    'source_type' => (string) $line->source_type,
                    'source_id' => (string) $line->source_id,
                ])->all(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function summaryForRun(Payslip $payslip, PayrollRun $run): array
    {
        return $this->summary(
            $payslip,
            $this->fieldsFor($payslip, $this->businessDates->today()->value()),
            $run,
        );
    }

    /**
     * @return array<string, mixed>
     */
    private function summary(Payslip $payslip, FieldSet $fields, ?PayrollRun $run): array
    {
        return [
            'id' => (int) $payslip->id,
            'run_id' => (int) $payslip->run_id,
            'employment_id' => (int) $payslip->employment_id,
            'version' => (int) $payslip->version,
            'period' => $run?->period,
            'pay_date' => $run !== null ? substr((string) $run->pay_date, 0, 10) : null,
            'published_at' => $payslip->published_at?->toIso8601ZuluString(),
            ...($fields->isVisible('gross') ? ['gross_cents' => (int) $payslip->gross_cents] : []),
            ...($fields->isVisible('deductions') ? ['deductions_cents' => (int) $payslip->deductions_cents] : []),
            ...($fields->isVisible('net') ? ['net_cents' => (int) $payslip->net_cents] : []),
            ...($fields->isVisible('employer_cost') ? ['employer_cost_cents' => (int) $payslip->employer_cost_cents] : []),
        ];
    }

    private function fieldsFor(Payslip $payslip, string $businessDate): FieldSet
    {
        $principal = $this->principals->resolve();

        return $this->authorizer->fields(
            $principal,
            'payroll.payslip.read',
            new ResourceRef(
                resourceType: 'payslip',
                id: (int) $payslip->id,
                row: [],
                employmentId: (int) $payslip->employment_id,
                payrollRunId: (int) $payslip->run_id,
            ),
        );
    }
}
