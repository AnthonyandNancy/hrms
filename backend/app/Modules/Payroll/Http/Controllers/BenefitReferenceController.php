<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Http\Controllers;

use App\Modules\Payroll\Models\BenefitEnrollment;
use App\Modules\Payroll\Models\BenefitPlan;
use App\Shared\ApiResponse;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\PrincipalResolver;
use App\Shared\Authorization\ResourceRef;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Object-picker references for benefits. These reads answer "which employee
 * and plan may I choose", not "what is this employee's amount". Returned
 * identifiers are already authorized; the write still re-resolves the
 * employment and plan on the server.
 */
final class BenefitReferenceController
{
    public function __construct(
        private readonly PrincipalResolver $principals,
        private readonly Authorizer $authorizer,
        private readonly CompanyBusinessDate $businessDates,
    ) {}

    public function plans(Request $request): JsonResponse
    {
        $principal = $this->principals->resolve();
        $asOf = $this->businessDates->resolve(
            $request->query('as_of') !== null ? (string) $request->query('as_of') : null,
        )->value();
        $data = $request->validate([
            'employment_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ]);

        $query = BenefitPlan::query()
            ->where('effective_from', '<=', $asOf)
            ->where(static function ($query) use ($asOf): void {
                $query->whereNull('effective_to')->orWhere('effective_to', '>', $asOf);
            })
            ->when(array_key_exists('employment_id', $data) && $data['employment_id'] !== null, function ($query) use ($data, $asOf): void {
                $planIds = BenefitEnrollment::query()
                    ->where('employment_id', (int) $data['employment_id'])
                    ->where('effective_from', '<=', $asOf)
                    ->where(static function ($query) use ($asOf): void {
                        $query->whereNull('effective_to')->orWhere('effective_to', '>', $asOf);
                    })
                    ->pluck('plan_id')
                    ->map(static fn (mixed $id): int => (int) $id)
                    ->all();

                $query->whereIn('id', $planIds);
            })
            ->orderBy('code')
            ->orderByDesc('version');

        $rows = $query->get()->map(static fn (BenefitPlan $plan): array => [
            'id' => (int) $plan->id,
            'code' => (string) $plan->code,
            'name' => (string) $plan->name,
            'version' => (int) $plan->version,
            'effective_from' => (string) $plan->effective_from,
            'effective_to' => $plan->effective_to !== null ? (string) $plan->effective_to : null,
        ])->all();

        return ApiResponse::ok([
            ...ApiResponse::list($rows, 1, max(1, count($rows)), count($rows)),
            'as_of' => $asOf,
        ]);
    }

    public function enrollment(Request $request, int $id): JsonResponse
    {
        $principal = $this->principals->resolve();
        $businessDate = $this->businessDates->today()->value();
        $enrollment = BenefitEnrollment::query()->whereKey($id)->first();

        if ($enrollment === null) {
            throw new NotFoundOrForbiddenException;
        }

        $plan = BenefitPlan::query()->whereKey((int) $enrollment->plan_id)->first();

        if ($plan === null) {
            throw new NotFoundOrForbiddenException;
        }

        $fields = $this->authorizer->fields(
            $principal,
            'benefit.read',
            new ResourceRef(
                resourceType: 'benefit_enrollment',
                id: (int) $enrollment->id,
                row: [],
                employmentId: (int) $enrollment->employment_id,
            ),
        );

        return ApiResponse::ok([
            'id' => (int) $enrollment->id,
            'employment_id' => (int) $enrollment->employment_id,
            'plan_id' => (int) $enrollment->plan_id,
            'plan' => [
                'code' => (string) $plan->code,
                'name' => (string) $plan->name,
                'version' => (int) $plan->version,
            ],
            'base_amount_cents' => $fields->isVisible('base_amount_cents') ? (int) $enrollment->base_amount_cents : null,
            'effective_from' => (string) $enrollment->effective_from,
            'effective_to' => $enrollment->effective_to !== null ? (string) $enrollment->effective_to : null,
            'as_of' => $businessDate,
        ]);
    }
}
