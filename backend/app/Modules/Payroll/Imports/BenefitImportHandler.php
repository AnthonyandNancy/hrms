<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Imports;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\Payroll\Models\BenefitEnrollment;
use App\Modules\Payroll\Models\BenefitPlan;
use App\Modules\Payroll\Models\BenefitTransaction;
use App\Modules\Payroll\Services\BenefitService;
use App\Modules\People\Contracts\EmploymentSnapshot;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Platform\Contracts\Concerns\ResolvesImportUpdates;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Contracts\ImportUpdateIntent;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Import effective-dated benefit enrollments. The plan is resolved by its
 * exact uppercase code within its effective range, and every row executes
 * through BenefitService. This handler never writes Payroll tables directly
 * or targets a payroll run or payslip.
 *
 * Update mode resolves the existing (employee, plan, effective_from) key and
 * appends a new enrollment version through the owning service; historical
 * enrollment rows are never rewritten.
 */
final class BenefitImportHandler implements ImportDomainHandler
{
    use ResolvesImportUpdates;
    use ValidatesImportRows;

    public const TYPE = 'benefit_enrollments';

    private const EMPLOYMENT_UNAVAILABLE = ['TERMINATED', 'SUSPENDED'];

    private const NON_UPDATABLE_FIELDS = ['employee_no', 'plan_code', 'effective_from'];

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
        if ($context->mode === 'update') {
            return $this->normalizeUpdate($row, $context);
        }

        $employeeNo = $this->requiredString($row, 'employee_no', '员工编号', 64);
        $planCode = strtoupper($this->requiredString($row, 'plan_code', '福利方案编码', 64));
        $baseAmountCents = $this->requiredMoneyMinor($row, 'base_amount', '缴费基数');
        $effectiveFrom = $this->requiredDate($row, 'effective_from', '生效日期');
        $effectiveTo = $this->optionalDate($row, 'effective_to', '失效日期');

        if ($effectiveTo !== null && $effectiveTo <= $effectiveFrom) {
            throw new ImportRowException('INVALID_EFFECTIVE_RANGE', 'effective_to', '失效日期必须晚于生效日期。');
        }

        $employment = $this->resolveEmployment($employeeNo, $effectiveFrom);
        $plan = $this->planFor($planCode, $effectiveFrom);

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
        if ($context->mode === 'update') {
            $existing = $this->enrollmentForUpdate($normalized);

            return [
                'action' => 'update',
                'summary' => [
                    'old' => $this->existingSummary($existing),
                    'new' => $this->intentSummary($normalized, $existing),
                ],
                'conflicts' => [],
            ];
        }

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

        if ($context->mode === 'update') {
            return $this->commitUpdate($normalized, $principal);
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

            $employeeKey = trim((string) ($normalized['employee_no'] ?? $normalized['employment_id'] ?? ''));
            $planKey = trim((string) ($normalized['plan_code'] ?? $normalized['plan_id'] ?? ''));
            $effectiveFrom = (string) ($normalized['effective_from'] ?? '');
            $key = $employeeKey.'|'.$planKey.'|'.$effectiveFrom;
            $sourceRow = (int) $entry['source_row'];

            if ($employeeKey === '' || $planKey === '' || $effectiveFrom === '') {
                continue;
            }

            if (isset($seen[$key])) {
                $message = '导入文件内同一员工、福利方案与生效日期重复（首次出现在第 '.$seen[$key].' 行）。';

                if ($context->mode === 'update') {
                    $message = '导入文件内业务键重复（第 '.$seen[$key].' 行与第 '.$sourceRow.' 行）。';
                    $errors[$seen[$key]] = [
                        'field' => 'effective_from',
                        'message' => $message,
                        'code' => 'IMPORT_DUPLICATE_KEY',
                    ];
                }

                $errors[$sourceRow] = [
                    'field' => 'effective_from',
                    'message' => $message,
                    ...($context->mode === 'update' ? ['code' => 'IMPORT_DUPLICATE_KEY'] : []),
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

    /**
     * Resolve the business key and capture only import-addressable intents.
     * Identity changes are rejected deterministically; unknown keys are row
     * errors and every write waits for commit.
     *
     * @param  array<string, string>  $row
     * @return array<string, mixed>
     */
    private function normalizeUpdate(array $row, ImportContext $context): array
    {
        $employeeNo = $this->requiredString($row, 'employee_no', '员工编号', 64);
        $planCode = strtoupper($this->requiredString($row, 'plan_code', '福利方案编码', 64));
        $effectiveFrom = $this->requiredDate($row, 'effective_from', '生效日期');
        $employmentId = $this->people->employmentIdByEmployeeNo($employeeNo);

        if ($employmentId === null) {
            throw new ImportRowException('EMPLOYEE_NOT_FOUND', 'employee_no', '员工编号不存在。');
        }

        $planIds = BenefitPlan::query()
            ->where('code', $planCode)
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        $existing = $this->latestEnrollmentForStableKey((int) $employmentId, $planIds, $effectiveFrom);

        if ($existing === null) {
            $sameEmployeePlan = $this->latestEnrollmentForStableKey((int) $employmentId, $planIds);

            if ($sameEmployeePlan !== null) {
                throw new ImportRowException(
                    'IMPORT_FIELD_NOT_UPDATABLE',
                    'effective_from',
                    '参保导入更新模式不能修改生效日期。',
                );
            }
        }

        $employment = $this->resolveEmployment($employeeNo, $effectiveFrom);
        $plan = $this->planFor($planCode, $effectiveFrom);

        if ($existing === null) {
            $existing = $this->latestEnrollment((int) $employmentId, (int) $plan->id, $effectiveFrom);
        }

        if ($existing === null) {
            // A changed employee_no or plan_code still resolves to the
            // original business date's movement, so report the immutable
            // identity field rather than pretending the enrollment is absent.
            $sameMovement = $this->latestEnrollmentForMovement((int) $plan->id, $effectiveFrom, (int) $employmentId);

            if ($sameMovement !== null) {
                throw new ImportRowException('IMPORT_FIELD_NOT_UPDATABLE', 'employee_no', '参保导入更新模式不能修改员工编号。');
            }

            $sameEmployee = $this->latestEnrollmentForEmployee($employmentId, $effectiveFrom, (int) $plan->id);

            if ($sameEmployee !== null) {
                throw new ImportRowException('IMPORT_FIELD_NOT_UPDATABLE', 'plan_code', '参保导入更新模式不能修改福利方案编码。');
            }

            throw new ImportRowException('BENEFIT_ENROLLMENT_NOT_FOUND', 'plan_code', '更新模式下参保记录必须存在。');
        }

        $this->assertEnrollmentNotReversed($existing);

        foreach (self::NON_UPDATABLE_FIELDS as $field) {
            $supplied = trim((string) ($row[$field] ?? ''));

            if ($supplied === '') {
                continue;
            }

            if ($supplied === '__CLEAR__') {
                $this->importIntent($row, $field, true, 'update');
            }

            $current = match ($field) {
                'employee_no' => (string) $employment->employeeNo,
                'plan_code' => strtoupper((string) $plan->code),
                default => (string) $existing->effective_from,
            };
            $normalizedField = $field === 'plan_code' ? strtoupper($supplied) : $supplied;

            if ($normalizedField !== $current) {
                throw new ImportRowException(
                    'IMPORT_FIELD_NOT_UPDATABLE',
                    $field,
                    match ($field) {
                        'employee_no' => '参保导入更新模式不能修改员工编号。',
                        'plan_code' => '参保导入更新模式不能修改福利方案编码。',
                        default => '参保导入更新模式不能修改生效日期。',
                    },
                );
            }
        }

        $baseIntent = $this->importIntent($row, 'base_amount', true, $context->mode);

        if ($baseIntent->kind === 'value') {
            $minor = $this->optionalMoneyMinor(['base_amount' => (string) $baseIntent->value], 'base_amount', '缴费基数');

            if ($minor === null) {
                throw new ImportRowException('REQUIRED_FIELD', 'base_amount', '缴费基数为必填项。');
            }

            $baseIntent = ImportUpdateIntent::value((string) $minor);
        }

        $effectiveToIntent = $this->importIntent($row, 'effective_to', false, $context->mode);

        if ($effectiveToIntent->kind === 'value') {
            $effectiveTo = $this->requiredDate(
                ['effective_to' => (string) $effectiveToIntent->value],
                'effective_to',
                '失效日期',
            );

            if ($effectiveTo <= $effectiveFrom) {
                throw new ImportRowException('INVALID_EFFECTIVE_RANGE', 'effective_to', '失效日期必须晚于生效日期。');
            }

            $effectiveToIntent = ImportUpdateIntent::value($effectiveTo);
        }

        return [
            'employee_no' => $employeeNo,
            'employment_id' => (int) $employmentId,
            'plan_code' => strtoupper((string) $plan->code),
            'plan_id' => (int) $existing->plan_id,
            'enrollment_id' => (int) $existing->id,
            'effective_from' => $effectiveFrom,
            'base_amount_intent' => $baseIntent,
            'effective_to_intent' => $effectiveToIntent,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function commitUpdate(array $normalized, Principal $principal): array
    {
        return DB::transaction(function () use ($normalized, $principal): array {
            $existing = $this->enrollmentForUpdate($normalized);
            BenefitPlan::query()
                ->whereKey((int) $existing->plan_id)
                ->lockForUpdate()
                ->firstOrFail();

            $existing = BenefitEnrollment::query()
                ->whereKey((int) $existing->id)
                ->lockForUpdate()
                ->first();

            if ($existing === null
                || (string) $existing->effective_from !== (string) ($normalized['effective_from'] ?? '')
                || (int) $existing->employment_id !== (int) ($normalized['employment_id'] ?? 0)
                || (int) $existing->plan_id !== (int) ($normalized['plan_id'] ?? 0)) {
                throw new ImportRowException('BENEFIT_ENROLLMENT_NOT_FOUND', 'plan_code', '更新模式下参保记录必须存在。');
            }

            $latest = BenefitEnrollment::query()
                ->where('employment_id', (int) $existing->employment_id)
                ->where('plan_id', (int) $existing->plan_id)
                ->where('effective_from', (string) $existing->effective_from)
                ->lockForUpdate()
                ->orderByDesc('version')
                ->orderByDesc('id')
                ->firstOrFail();

            $this->assertEnrollmentNotReversed($latest);

            $baseIntent = $this->intentFrom($normalized['base_amount_intent'] ?? null);
            $effectiveToIntent = $this->intentFrom($normalized['effective_to_intent'] ?? null);
            $hasIntent = $baseIntent->kind !== 'absent' || $effectiveToIntent->kind !== 'absent';
            $changes = [];

            if ($baseIntent->kind === 'value' && (int) $latest->base_amount_cents !== (int) $baseIntent->value) {
                $changes['base_amount_cents'] = (int) $baseIntent->value;
            }

            if ($effectiveToIntent->kind === 'value' && (string) ($latest->effective_to ?? '') !== $effectiveToIntent->value) {
                $changes['effective_to'] = $effectiveToIntent->value;
            } elseif ($effectiveToIntent->kind === 'clear' && $latest->effective_to !== null) {
                $changes['effective_to'] = null;
            }

            if (! $hasIntent) {
                return [
                    'action' => 'skipped',
                    'entity_type' => 'benefit_enrollment',
                    'entity_id' => (int) $latest->id,
                    'warnings' => ['没有需要更新的字段。'],
                ];
            }

            if ($changes === []) {
                return [
                    'action' => 'replay',
                    'entity_type' => 'benefit_enrollment',
                    'entity_id' => (int) $latest->id,
                    'warnings' => ['该参保版本已处于目标状态，未追加重复版本。'],
                ];
            }

            $result = $this->benefits->reviseEnrollmentIfChanged($principal, (int) $existing->id, $changes);
            $revised = $result['enrollment'];

            return [
                'action' => $result['changed'] ? 'update' : 'replay',
                'entity_type' => 'benefit_enrollment',
                'entity_id' => (int) $revised->id,
                ...($result['changed'] ? [] : ['warnings' => ['该参保版本已处于目标状态，未追加重复版本。']]),
            ];
        });
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function enrollmentForUpdate(array $normalized): BenefitEnrollment
    {
        $id = (int) ($normalized['enrollment_id'] ?? 0);
        $existing = $id > 0 ? BenefitEnrollment::query()->whereKey($id)->first() : null;

        if ($existing === null
            || (string) $existing->effective_from !== (string) ($normalized['effective_from'] ?? '')
            || (int) $existing->employment_id !== (int) ($normalized['employment_id'] ?? 0)
            || (int) $existing->plan_id !== (int) ($normalized['plan_id'] ?? 0)) {
            throw new ImportRowException('BENEFIT_ENROLLMENT_NOT_FOUND', 'plan_code', '更新模式下参保记录必须存在。');
        }

        return $existing;
    }

    /**
     * Any reversal in this enrollment movement freezes the whole movement.
     * Reversals live on a version row with their own reversal_of_id, so every
     * version under the stable employee/plan/effective-date key is checked.
     */
    private function assertEnrollmentNotReversed(BenefitEnrollment $enrollment): void
    {
        $enrollmentIds = BenefitEnrollment::query()
            ->where('employment_id', (int) $enrollment->employment_id)
            ->where('plan_id', (int) $enrollment->plan_id)
            ->where('effective_from', (string) $enrollment->effective_from)
            ->pluck('id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        $hasReversal = BenefitTransaction::query()
            ->whereIn('enrollment_id', $enrollmentIds)
            ->whereNotNull('reversal_of_id')
            ->exists();

        if ($hasReversal) {
            throw new ImportRowException(
                'BENEFIT_NOT_UPDATABLE',
                'plan_code',
                '该参保记录已发生冲销，不能通过导入更新。',
            );
        }
    }

    private function latestEnrollment(int $employmentId, int $planId, string $effectiveFrom): ?BenefitEnrollment
    {
        $row = BenefitEnrollment::query()
            ->where('employment_id', $employmentId)
            ->where('plan_id', $planId)
            ->where('effective_from', $effectiveFrom)
            ->orderByDesc('version')
            ->orderByDesc('id')
            ->first();

        return $row instanceof BenefitEnrollment ? $row : null;
    }

    /**
     * Resolve by the stable employee + plan identity. The mutable effective
     * date is an optional filter so a changed date can be reported as an
     * identity change rather than a missing enrollment.
     *
     * @param  list<int>  $planIds
     */
    private function latestEnrollmentForStableKey(int $employmentId, array $planIds, ?string $effectiveFrom = null): ?BenefitEnrollment
    {
        if ($planIds === []) {
            return null;
        }

        $row = BenefitEnrollment::query()
            ->where('employment_id', $employmentId)
            ->whereIn('plan_id', $planIds)
            ->when($effectiveFrom !== null, static fn ($query) => $query->where('effective_from', $effectiveFrom))
            ->orderByDesc('effective_from')
            ->orderByDesc('version')
            ->orderByDesc('id')
            ->first();

        return $row instanceof BenefitEnrollment ? $row : null;
    }

    private function latestEnrollmentForMovement(int $planId, string $effectiveFrom, int $exceptEmploymentId): ?BenefitEnrollment
    {
        $row = BenefitEnrollment::query()
            ->where('plan_id', $planId)
            ->where('effective_from', $effectiveFrom)
            ->where('employment_id', '!=', $exceptEmploymentId)
            ->orderByDesc('version')
            ->orderByDesc('id')
            ->first();

        return $row instanceof BenefitEnrollment ? $row : null;
    }

    private function latestEnrollmentForEmployee(int $employmentId, string $effectiveFrom, int $exceptPlanId): ?BenefitEnrollment
    {
        $row = BenefitEnrollment::query()
            ->where('employment_id', $employmentId)
            ->where('effective_from', $effectiveFrom)
            ->where('plan_id', '!=', $exceptPlanId)
            ->orderByDesc('version')
            ->orderByDesc('id')
            ->first();

        return $row instanceof BenefitEnrollment ? $row : null;
    }

    /**
     * @return array<string, mixed>
     */
    private function existingSummary(BenefitEnrollment $existing): array
    {
        return [
            'employee_no' => (string) ($this->people->employmentSnapshot(
                (int) $existing->employment_id,
                (string) $existing->effective_from,
            )?->employeeNo),
            'plan_id' => (int) $existing->plan_id,
            'effective_from' => (string) $existing->effective_from,
            'base_amount_cents' => (int) $existing->base_amount_cents,
            'effective_to' => $existing->effective_to !== null ? (string) $existing->effective_to : null,
            'version' => (int) $existing->version,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function intentSummary(array $normalized, BenefitEnrollment $existing): array
    {
        $summary = [
            'employee_no' => (string) $normalized['employee_no'],
            'plan_code' => (string) $normalized['plan_code'],
            'effective_from' => (string) $existing->effective_from,
            'base_amount_cents' => (int) $existing->base_amount_cents,
            'effective_to' => $existing->effective_to !== null ? (string) $existing->effective_to : null,
        ];

        $baseIntent = $this->intentFrom($normalized['base_amount_intent'] ?? null);

        if ($baseIntent->kind === 'value') {
            $summary['base_amount_cents'] = (int) $baseIntent->value;
        }

        $effectiveToIntent = $this->intentFrom($normalized['effective_to_intent'] ?? null);

        if ($effectiveToIntent->kind === 'value') {
            $summary['effective_to'] = $effectiveToIntent->value;
        } elseif ($effectiveToIntent->kind === 'clear') {
            $summary['effective_to'] = 'clear';
        }

        return $summary;
    }

    private function intentFrom(mixed $intent): ImportUpdateIntent
    {
        if ($intent instanceof ImportUpdateIntent) {
            return $intent;
        }

        if (is_array($intent)) {
            $kind = (string) ($intent['kind'] ?? 'absent');

            if ($kind === 'value') {
                return ImportUpdateIntent::value((string) ($intent['value'] ?? ''));
            }

            if ($kind === 'clear') {
                return ImportUpdateIntent::clear();
            }
        }

        return ImportUpdateIntent::absent();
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

    private function planFor(string $planCode, string $effectiveFrom): BenefitPlan
    {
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

        return $plan;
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
