<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Http\Middleware;

use App\Modules\Payroll\Services\ManagementPayslipService;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class ResolveManagementPayslipRun
{
    public function __construct(private readonly ManagementPayslipService $payslips) {}

    /**
     * Resolve the published payslip's persisted parent before the capability gate.
     * The resolved route value is server-owned and is never read from request input.
     *
     * @param  Closure(Request): (Response)  $next
     */
    public function handle(Request $request, Closure $next): Response
    {
        $payslipId = $request->route('id');

        if (! is_numeric($payslipId) || (int) $payslipId < 1) {
            throw new NotFoundOrForbiddenException;
        }

        $runId = $this->payslips->resolvePublishedRunId((int) $payslipId);
        $request->route()->setParameter('resolved_payslip_run', (string) $runId);

        return $next($request);
    }
}
