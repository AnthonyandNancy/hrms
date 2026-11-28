<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Imports;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\Payroll\Models\BenefitEnrollment;
use App\Modules\Payroll\Models\BenefitPlan;
use App\Modules\Payroll\Services\BenefitService;
use App\Modules\People\Contracts\EmploymentSnapshot;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use RuntimeException;

/**
 * Import effective-dated benefit enrollments. The plan is resolved by its
 * exact uppercase code within its effective range, and every row executes
 * through BenefitService::createEnrollment. This handler never writes Payroll
 * tables directly or targets a payroll run or payslip.
 */
final class BenefitImportHandler implements ImportDomainHandler
{
    use ValidatesImportRows;

    public const TYPE = 'benefit_enrollments';

    private const EMPLOYMENT_UNAVAILABLE = ['TERMINATED', 'SUSPENDED'];

    public function __construct(
        private readonly PeopleDirectory $people,
        private readonly BenefitService $benefits,
    ) {}

    public function type(): string
    {
        return self::TYPE;
    }

    public function label(): string
    {
        return '员工参保';
    }

    public function capability(): string
    {
        return 'benefit.import';
    }

    public function schemaVersion(): string
    {
        return 'v1';
    }

    public function columns(): array
    {
        return [
            ['key' => 'employee_no', 'header' => '员工编号', 'required' => true, 'type' => 'string', 'description' => '员工业务对象的唯一编号，保留前导零。'],
            ['key' => 'plan_code', 'header' => '福利方案编码', 'required' => true, 'type' => 'string', 'description' => '按精确大写编码匹配有效方案版本。'],
            ['key' => 'base_amount', 'header' => '缴费基数', 'required' => true, 'type' => 'decimal', 'description' => '元，最多两位小数；后端精确转换为整数分。'],
            ['key' => 'effective_from', 'header' => '生效日期', 'required' => true, 'type' => 'date', 'description' => '格式 YYYY-MM-DD，且必须在方案有效期内。'],
            ['key' => 'effective_to', 'header' => '失效日期', 'required' => false, 'type' => 'date', 'description' => '可选；必须晚于生效日期。'],
        ];
    }

    public function normalize(array $row, ImportContext $context): array
    {
        $employeeNo = $this->requiredString($row, 'employee_no', '员工编号', 64);
        $planCode = strtoupper($this->requiredString($row, 'plan_code', '福利方案编码', 64));
        $baseAmountCents = $this->requiredMoneyMinor($row, 'base_amount', '缴费基数');
        $effectiveFrom = $this->requiredDate($row, 'effective_from', '生效日期');
        $effectiveTo = $this->optionalDate($row, 'effective_to', '失效日期');

        if ($effectiveTo !== null && $effectiveTo <= $effectiveFrom) {
            throw new ImportRowException('INVALID_EFFECTIVE_RANGE', 'effective_to', '失效日期必须晚于生效日期。');
        }

        $employment = $this->resolveEmployment($employeeNo, $effectiveFrom);
        $plan = BenefitPlan::query()
            ->where('code', $planCode)
            ->where('effective_from', '<=', $effectiveFrom)
            ->where(function ($query) use ($effectiveFrom): void {
                $query->whereNull('effective_to')
                    ->orWhere('effective_to', '>=', $effectiveFrom);
            })
            ->orderByDesc('version')
            ->first();

        if ($plan === null) {
            $exists = BenefitPlan::query()->where('code', $planCode)->exists();

            throw new ImportRowException(
                $exists ? 'BENEFIT_PLAN_NOT_EFFECTIVE' : 'BENEFIT_PLAN_NOT_FOUND',
                'plan_code',
                $exists ? '福利方案编码在生效日期不在有效期内。' : '福利方案编码不存在。',
            );
        }

        return [
            'employee_no' => $employeeNo,
            'employment_id' => $employment->employmentId,
            'plan_code' => $planCode,
            'plan_id' => (int) $plan->id,
            'base_amount_cents' => $baseAmountCents,
            'effective_from' => $effectiveFrom,
            'effective_to' => $effectiveTo,
        ];
    }

    public function externalKey(array $row): ?string
    {
        $employeeNo = trim((string) ($row['employee_no'] ?? ''));
        $planCode = strtoupper(trim((string) ($row['plan_code'] ?? '')));
        $effectiveFrom = trim((string) ($row['effective_from'] ?? ''));

        if ($employeeNo === '' || $planCode === '' || $effectiveFrom === '') {
            return null;
        }

        return $employeeNo.'|'.$planCode.'|'.$effectiveFrom;
    }

    public function classify(array $normalized, ImportContext $context): array
    {
        $employmentId = (int) $normalized['employment_id'];
        $planId = (int) $normalized['plan_id'];
        $effectiveFrom = (string) $normalized['effective_from'];

        $duplicate = BenefitEnrollment::query()
            ->where('employment_id', $employmentId)
            ->where('plan_id', $planId)
            ->where('effective_from', $effectiveFrom)
            ->first();

        if ($duplicate !== null) {
            return [
                'action' => 'skipped',
                'summary' => [
                    'old' => ['effective_from' => $effectiveFrom, 'base_amount_cents' => (int) $duplicate->base_amount_cents],
                    'new' => ['effective_from' => $effectiveFrom, 'base_amount_cents' => (int) $normalized['base_amount_cents']],
                ],
                'conflicts' => ['BENEFIT_ENROLLMENT_DUPLICATE_EFFECTIVE_DATE'],
            ];
        }

        $later = BenefitEnrollment::query()
            ->where('employment_id', $employmentId)
            ->where('plan_id', $planId)
            ->where('effective_from', '>', $effectiveFrom)
            ->exists();

        if ($later) {
            return [
                'action' => 'skipped',
                'summary' => [
                    'old' => ['latest_effective_from' => (string) BenefitEnrollment::query()
                        ->where('employment_id', $employmentId)
                        ->where('plan_id', $planId)
                        ->orderByDesc('effective_from')
                        ->value('effective_from')],
                    'new' => ['effective_from' => $effectiveFrom],
                ],
                'conflicts' => ['BENEFIT_ENROLLMENT_EFFECTIVE_DATE_OUT_OF_ORDER'],
            ];
        }

        return [
            'action' => 'new',
            'summary' => [
                'old' => null,
                'new' => [
                    'employee_no' => (string) $normalized['employee_no'],
                    'plan_code' => (string) $normalized['plan_code'],
                    'effective_from' => $effectiveFrom,
                    'base_amount_cents' => (int) $normalized['base_amount_cents'],
                ],
            ],
            'conflicts' => [],
        ];
    }

    public function commit(array $normalized, ImportContext $context): array
    {
        $principal = $context->principal;

        if (! $principal instanceof Principal) {
            throw new RuntimeException('Benefit import requires an App\\Modules\\IAM\\Contracts\\Principal; the supplied import principal is not an IAM Principal.');
        }

        $payload = [
            'employment_id' => (int) $normalized['employment_id'],
            'plan_id' => (int) $normalized['plan_id'],
            'base_amount_cents' => (int) $normalized['base_amount_cents'],
            'effective_from' => (string) $normalized['effective_from'],
        ];

        if (($normalized['effective_to'] ?? null) !== null) {
            $payload['effective_to'] = (string) $normalized['effective_to'];
        }

        $enrollment = $this->benefits->createEnrollment($principal, $payload);

        return [
            'action' => 'new',
            'entity_type' => 'benefit_enrollment',
            'entity_id' => (int) $enrollment->id,
        ];
    }

    public function validateBatch(array $entries, ImportContext $context): array
    {
        $errors = [];
        $seen = [];

        foreach ($entries as $entry) {
            $normalized = $entry['normalized'];

            if (! is_array($normalized)) {
                continue;
            }

            $key = (string) $normalized['employment_id'].'|'.(string) $normalized['plan_id'].'|'.(string) $normalized['effective_from'];

            if (isset($seen[$key])) {
                $errors[(int) $entry['source_row']] = [
                    'field' => 'effective_from',
                    'message' => '导入文件内同一员工、福利方案与生效日期重复（首次出现在第 '.$seen[$key].' 行）。',
                ];
            } else {
                $seen[$key] = (int) $entry['source_row'];
            }
        }

        return $errors;
    }

    public function orderForCommit(array $entries): array
    {
        usort($entries, static fn (array $left, array $right): int => (int) $left['source_row'] <=> (int) $right['source_row']);

        return $entries;
    }

    private function resolveEmployment(string $employeeNo, string $effectiveFrom): EmploymentSnapshot
    {
        $employmentId = $this->people->employmentIdByEmployeeNo($employeeNo);

        if ($employmentId === null) {
            throw new ImportRowException('EMPLOYEE_NOT_FOUND', 'employee_no', '员工编号不存在。');
        }

        $employment = $this->people->employmentSnapshot($employmentId, $effectiveFrom);

        if ($employment === null) {
            throw new ImportRowException('EMPLOYMENT_NOT_EFFECTIVE', 'effective_from', '员工在生效日期没有有效任职。');
        }

        if ($employment->archived || in_array(strtoupper($employment->status), self::EMPLOYMENT_UNAVAILABLE, true)) {
            throw new ImportRowException('EMPLOYMENT_NOT_IMPORTABLE', 'employee_no', '已归档、终止或停薪留职的员工不能导入参保。');
        }

        return $employment;
    }

    /**
     * Strict required decimal-string conversion. No float enters the
     * calculation; non-numeric values raise a row error rather than 0.
     *
     * @param  array<string, string>  $row
     */
    private function requiredMoneyMinor(array $row, string $key, string $label): int
    {
        $value = trim((string) ($row[$key] ?? ''));

        if ($value === '') {
            throw new ImportRowException('REQUIRED_FIELD', $key, "{$label}为必填项。");
        }

        $minor = $this->optionalMoneyMinor($row, $key, $label);

        if ($minor === null) {
            throw new ImportRowException('REQUIRED_FIELD', $key, "{$label}为必填项。");
        }

        return $minor;
    }
}
