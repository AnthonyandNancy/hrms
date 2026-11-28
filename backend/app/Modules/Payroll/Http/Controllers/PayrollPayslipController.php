<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Http\Controllers;

use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Models\Payslip;
use App\Modules\Payroll\Models\PayslipLine;
use App\Modules\Payroll\Services\ManagementPayslipService;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Shared\ApiResponse;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\FieldSet;
use App\Shared\Authorization\PrincipalResolver;
use App\Shared\Authorization\ResourceRef;
use App\Shared\Exceptions\NoActiveEmploymentException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Self-service payslip reads. Another employee's payslip returns 404, not 403,
 * to prevent resource enumeration.
 */
final class PayrollPayslipController
{
    public function __construct(
        private readonly PrincipalResolver $principals,
        private readonly PeopleDirectory $people,
        private readonly Authorizer $authorizer,
        private readonly ManagementPayslipService $management,
    ) {}

    public function management(Request $request): JsonResponse
    {
        $data = $request->validate([
            'run_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'employment_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'period' => ['sometimes', 'nullable', 'string', 'regex:/^\d{4}-(0[1-9]|1[0-2])$/'],
        ]);

        $rows = $this->management->list([
            'run_id' => isset($data['run_id']) ? (int) $data['run_id'] : null,
            'employment_id' => isset($data['employment_id']) ? (int) $data['employment_id'] : null,
            'period' => isset($data['period']) && $data['period'] !== '' ? (string) $data['period'] : null,
        ]);

        return ApiResponse::ok(ApiResponse::list($rows, 1, max(1, count($rows)), count($rows)));
    }

    public function managementShow(int $id): JsonResponse
    {
        return ApiResponse::ok($this->management->detail($id));
    }

    public function managementExport(Request $request): JsonResponse
    {
        $data = $request->validate([
            'run_id' => ['required', 'integer', 'min:1'],
        ]);
        $runId = (int) $data['run_id'];
        $principal = $this->principals->resolve();

        if (! $this->managementMembership()->isMember($principal->userId(), $runId, 'payroll.payslip.read')) {
            throw new NotFoundOrForbiddenException;
        }

        $this->authorizer->fields($principal, 'payroll.export', new ResourceRef(
            resourceType: 'payslip',
            id: $runId,
            row: [],
            payrollRunId: $runId,
        ));

        $run = PayrollRun::query()->whereKey($runId)->first();

        if ($run === null) {
            throw new NotFoundOrForbiddenException;
        }

        $lines = [['payslip_id', 'run_id', 'period', 'employment_id', 'version', 'gross_cents', 'deductions_cents', 'net_cents', 'employer_cost_cents', 'published_at']];

        foreach ($this->management->list(['run_id' => $runId]) as $row) {
            $lines[] = [
                (string) $row['id'],
                (string) $row['run_id'],
                (string) ($row['period'] ?? ''),
                (string) $row['employment_id'],
                (string) $row['version'],
                array_key_exists('gross_cents', $row) ? (string) $row['gross_cents'] : 'HIDDEN',
                array_key_exists('deductions_cents', $row) ? (string) $row['deductions_cents'] : 'HIDDEN',
                array_key_exists('net_cents', $row) ? (string) $row['net_cents'] : 'HIDDEN',
                array_key_exists('employer_cost_cents', $row) ? (string) $row['employer_cost_cents'] : 'HIDDEN',
                (string) ($row['published_at'] ?? ''),
            ];
        }

        $handle = fopen('php://temp', 'r+');

        if ($handle === false) {
            throw new \RuntimeException('Unable to build payslip export.');
        }

        fwrite($handle, "\xEF\xBB\xBF");
        fwrite($handle, "# MANAGEMENT PAYSLIP EXPORT; HIDDEN MEANS FIELD PERMISSION DENIED, NOT ZERO\n");

        foreach ($lines as $line) {
            fputcsv($handle, $line, ',', '"', '\\', "\n");
        }

        rewind($handle);
        $content = (string) stream_get_contents($handle);
        fclose($handle);

        return ApiResponse::ok([
            'filename' => "payslips-{$run->period}-run-{$runId}.csv",
            'content' => $content,
            'sha256' => hash('sha256', $content),
        ]);
    }

    public function mine(Request $request): JsonResponse
    {
        $principal = $this->principals->resolve();
        $employmentId = $principal->employmentId()
            ?? $this->people->employmentForUser($principal->userId());

        if ($employmentId === null) {
            throw new NoActiveEmploymentException('payroll.payslip.read.self');
        }

        $query = Payslip::query()
            ->where('employment_id', $employmentId)
            ->whereNotNull('published_at')
            ->orderByDesc('published_at');

        $period = $request->query('period');

        if (is_string($period) && $period !== '') {
            $runIds = PayrollRun::query()
                ->where('period', $period)
                ->pluck('id')
                ->all();
            $query->whereIn('run_id', $runIds);
        }

        $payslips = $query->get();
        $runs = PayrollRun::query()->whereIn('id', $payslips->pluck('run_id')->all())->get()->keyBy('id');

        return ApiResponse::ok(ApiResponse::list(
            $payslips->map(fn (Payslip $payslip): array => $this->summary(
                $payslip,
                $this->fieldsFor($payslip),
                $runs->get((int) $payslip->run_id),
            ))->all(),
            1,
            20,
            $payslips->count(),
        ));
    }

    public function show(int $id): JsonResponse
    {
        $principal = $this->principals->resolve();
        $payslip = Payslip::query()
            ->whereKey($id)
            ->first();

        if ($payslip === null || $payslip->published_at === null) {
            throw new NotFoundOrForbiddenException;
        }

        $employmentIds = array_values(array_unique(array_filter([
            $principal->employmentId(),
            $this->people->employmentForUser($principal->userId()),
        ])));

        if (! in_array((int) $payslip->employment_id, array_map('intval', $employmentIds), true)) {
            // Cross-employee access is indistinguishable from a missing row.
            throw new NotFoundOrForbiddenException;
        }

        $run = PayrollRun::query()
            ->whereKey((int) $payslip->run_id)
            ->first();

        return ApiResponse::ok([
            ...$this->summary($payslip, $this->fieldsFor($payslip), $run),
            'lines' => PayslipLine::query()
                ->where('payslip_id', $payslip->id)
                ->orderBy('sort_order')
                ->get()
                ->map(static fn (PayslipLine $line): array => [
                    'item_code' => (string) $line->item_code,
                    'category' => (string) $line->category,
                    'quantity_scaled' => (int) $line->quantity_scaled,
                    'unit' => (string) $line->unit,
                    'rate_scaled' => (int) $line->rate_scaled,
                    'amount_cents' => (int) $line->amount_cents,
                    'taxable' => (bool) $line->taxable,
                    'source_type' => (string) $line->source_type,
                    'source_id' => (string) $line->source_id,
                ])->all(),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function summary(Payslip $payslip, FieldSet $fields, ?PayrollRun $run = null): array
    {
        return [
            'id' => (int) $payslip->id,
            'run_id' => (int) $payslip->run_id,
            'period' => $run !== null ? (string) $run->period : null,
            'pay_date' => $run !== null ? substr((string) $run->pay_date, 0, 10) : null,
            'employment_id' => (int) $payslip->employment_id,
            'version' => (int) $payslip->version,
            ...($fields->isVisible('gross') ? ['gross_cents' => (int) $payslip->gross_cents] : []),
            ...($fields->isVisible('deductions') ? ['deductions_cents' => (int) $payslip->deductions_cents] : []),
            ...($fields->isVisible('net') ? ['net_cents' => (int) $payslip->net_cents] : []),
            ...($fields->isVisible('employer_cost') ? ['employer_cost_cents' => (int) $payslip->employer_cost_cents] : []),
            'published_at' => $payslip->published_at?->toIso8601ZuluString(),
        ];
    }

    private function managementMembership(): \App\Shared\Authorization\Contracts\PayrollRunMembershipDirectory
    {
        return app(\App\Shared\Authorization\Contracts\PayrollRunMembershipDirectory::class);
    }

    private function fieldsFor(Payslip $payslip): FieldSet
    {
        $principal = $this->principals->resolve();

        try {
            return $this->authorizer->fields($principal, 'payroll.payslip.read.self', new ResourceRef(
                resourceType: 'payslip',
                id: (int) $payslip->id,
                row: [],
                employmentId: (int) $payslip->employment_id,
                payrollRunId: (int) $payslip->run_id,
            ));
        } catch (NotFoundOrForbiddenException) {
            return new FieldSet([
                'gross' => FieldProfile::P3_RESTRICTED,
                'deductions' => FieldProfile::P3_RESTRICTED,
                'net' => FieldProfile::P3_RESTRICTED,
                'employer_cost' => FieldProfile::P3_RESTRICTED,
            ]);
        }
    }
}
