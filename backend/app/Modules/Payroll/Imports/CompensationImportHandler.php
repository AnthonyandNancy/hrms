<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Imports;

use App\Modules\Payroll\Models\EmployeeCompensation;
use App\Modules\Payroll\Services\CompensationService;
use App\Modules\People\Contracts\EmploymentSnapshot;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Platform\Contracts\Concerns\ResolvesImportUpdates;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Contracts\ImportUpdateIntent;

/**
 * Import effective-dated employee compensation versions. Every row goes
 * through CompensationService; this handler never writes Payroll tables
 * directly and never targets a payroll run or payslip.
 *
 * Update mode resolves the existing (employee, effective_from) business key
 * and allows only the facts carried by the update template to change. A row
 * referenced by any payroll input snapshot is frozen financial evidence and
 * cannot be revised through import.
 */
final class CompensationImportHandler implements ImportDomainHandler
{
    use ResolvesImportUpdates;
    use ValidatesImportRows;

    public const TYPE = 'compensations';

    private const EMPLOYMENT_UNAVAILABLE = ['TERMINATED', 'SUSPENDED'];

    /**
     * Create-template columns that remain facts of the existing version in
     * update mode. A repeated current value is accepted; a real change is
     * rejected because only base_salary, currency, salary_scheme_code and
     * effective_to are import-addressable facts.
     */
    private const NON_UPDATABLE_FIELDS = ['employee_no', 'effective_from'];

    public function __construct(
        private readonly PeopleDirectory $people,
        private readonly CompensationService $compensations,
    ) {}

    public function type(): string
    {
        return self::TYPE;
    }

    public function label(): string
    {
        return '员工薪酬';
    }

    public function capability(): string
    {
        return 'payroll.compensation.import';
    }

    public function schemaVersion(): string
    {
        return 'v1';
    }

    public function columns(): array
    {
        return [
            ['key' => 'employee_no', 'header' => '员工编号', 'required' => true, 'type' => 'string', 'description' => '员工业务对象的唯一编号，保留前导零。'],
            ['key' => 'effective_from', 'header' => '生效日期', 'required' => true, 'type' => 'date', 'description' => '格式 YYYY-MM-DD。'],
            ['key' => 'base_salary', 'header' => '基本工资', 'required' => true, 'type' => 'decimal', 'description' => '元，最多两位小数；后端精确转换为整数分。'],
            ['key' => 'currency', 'header' => '币种', 'required' => true, 'type' => 'string', 'description' => '三位 ISO 币种代码，例如 CNY。'],
            ['key' => 'salary_scheme_code', 'header' => '薪资方案编码', 'required' => false, 'type' => 'string', 'description' => '可选；必须与员工薪酬方案一致。'],
            ['key' => 'effective_to', 'header' => '失效日期', 'required' => false, 'type' => 'date', 'description' => '可选；必须晚于生效日期。'],
        ];
    }

    public function normalize(array $row, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            return $this->normalizeUpdate($row, $context);
        }

        $employeeNo = $this->requiredString($row, 'employee_no', '员工编号', 64);
        $effectiveFrom = $this->requiredDate($row, 'effective_from', '生效日期');
        $baseSalaryCents = $this->requiredMoneyMinor($row, 'base_salary', '基本工资');
        $currency = strtoupper($this->requiredString($row, 'currency', '币种', 3));
        $salarySchemeCode = $this->optionalString($row, 'salary_scheme_code', '薪资方案编码', 64);
        $effectiveTo = $this->optionalDate($row, 'effective_to', '失效日期');

        if (preg_match('/^[A-Z]{3}$/', $currency) !== 1) {
            throw new ImportRowException('INVALID_CURRENCY', 'currency', '币种必须是三位 ISO 代码。');
        }

        if ($effectiveTo !== null && $effectiveTo <= $effectiveFrom) {
            throw new ImportRowException('INVALID_EFFECTIVE_RANGE', 'effective_to', '失效日期必须晚于生效日期。');
        }

        $employment = $this->resolveEmployment($employeeNo, $effectiveFrom);

        return [
            'employee_no' => $employeeNo,
            'employment_id' => $employment->employmentId,
            'effective_from' => $effectiveFrom,
            'effective_to' => $effectiveTo,
            'base_salary_cents' => $baseSalaryCents,
            'currency' => $currency,
            'salary_scheme_code' => $salarySchemeCode,
        ];
    }

    public function externalKey(array $row): ?string
    {
        $employeeNo = trim((string) ($row['employee_no'] ?? ''));
        $effectiveFrom = trim((string) ($row['effective_from'] ?? ''));

        if ($employeeNo === '' || $effectiveFrom === '') {
            return null;
        }

        return $employeeNo.'|'.$effectiveFrom;
    }

    public function classify(array $normalized, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            $existing = $this->compensationForUpdate($normalized);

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
        $effectiveFrom = (string) $normalized['effective_from'];

        $duplicate = EmployeeCompensation::query()
            ->where('employment_id', $employmentId)
            ->where('effective_from', $effectiveFrom)
            ->first();

        if ($duplicate !== null) {
            return [
                'action' => 'skipped',
                'summary' => [
                    'old' => ['effective_from' => $effectiveFrom, 'base_salary_cents' => (int) $duplicate->base_salary_cents],
                    'new' => ['effective_from' => $effectiveFrom, 'base_salary_cents' => (int) $normalized['base_salary_cents']],
                ],
                'conflicts' => ['COMPENSATION_DUPLICATE_EFFECTIVE_DATE'],
            ];
        }

        $later = EmployeeCompensation::query()
            ->where('employment_id', $employmentId)
            ->where('effective_from', '>', $effectiveFrom)
            ->exists();

        if ($later) {
            return [
                'action' => 'skipped',
                'summary' => [
                    'old' => ['latest_effective_from' => (string) EmployeeCompensation::query()
                        ->where('employment_id', $employmentId)
                        ->orderByDesc('effective_from')
                        ->value('effective_from')],
                    'new' => ['effective_from' => $effectiveFrom],
                ],
                'conflicts' => ['COMPENSATION_EFFECTIVE_DATE_OUT_OF_ORDER'],
            ];
        }

        return [
            'action' => 'new',
            'summary' => [
                'old' => null,
                'new' => [
                    'employee_no' => (string) $normalized['employee_no'],
                    'effective_from' => $effectiveFrom,
                    'base_salary_cents' => (int) $normalized['base_salary_cents'],
                    'currency' => (string) $normalized['currency'],
                ],
            ],
            'conflicts' => [],
        ];
    }

    public function commit(array $normalized, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            return $this->commitUpdate($normalized, $context);
        }

        $payload = [
            'employment_id' => (int) $normalized['employment_id'],
            'effective_from' => (string) $normalized['effective_from'],
            'base_salary_cents' => (int) $normalized['base_salary_cents'],
            'currency' => (string) $normalized['currency'],
        ];

        if (($normalized['salary_scheme_code'] ?? null) !== null) {
            $payload['salary_scheme_code'] = (string) $normalized['salary_scheme_code'];
        }

        if (($normalized['effective_to'] ?? null) !== null) {
            $payload['effective_to'] = (string) $normalized['effective_to'];
        }

        $compensation = $this->compensations->createCompensation(
            $context->principal->userId(),
            $payload,
            null,
            'payroll.compensation.import',
        );

        return [
            'action' => 'new',
            'entity_type' => 'employee_compensation',
            'entity_id' => (int) $compensation->id,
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
            $effectiveFrom = (string) ($normalized['effective_from'] ?? '');
            $key = $employeeKey.'|'.$effectiveFrom;
            $sourceRow = (int) $entry['source_row'];

            if ($employeeKey === '' || $effectiveFrom === '') {
                continue;
            }

            if (isset($seen[$key])) {
                $message = '导入文件内同一员工与生效日期重复（首次出现在第 '.$seen[$key].' 行）。';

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
     * Update mode resolves the business key, compares identity columns and
     * captures only import-addressable intents. The lock rule is checked here
     * for a truthful preview and again under the service's row lock.
     *
     * @param  array<string, string>  $row
     * @return array<string, mixed>
     */
    private function normalizeUpdate(array $row, ImportContext $context): array
    {
        $employeeNo = $this->requiredString($row, 'employee_no', '员工编号', 64);
        $effectiveFrom = $this->requiredDate($row, 'effective_from', '生效日期');
        $employmentId = $this->people->employmentIdByEmployeeNo($employeeNo);

        if ($employmentId === null) {
            throw new ImportRowException('EMPLOYEE_NOT_FOUND', 'employee_no', '员工编号不存在。');
        }

        $existing = EmployeeCompensation::query()
            ->where('employment_id', $employmentId)
            ->where('effective_from', $effectiveFrom)
            ->first();

        if ($existing === null) {
            // A date change is an identity change, not a missing record: the
            // employee still has exactly one current compensation version.
            $existingDates = EmployeeCompensation::query()
                ->where('employment_id', $employmentId)
                ->pluck('effective_from')
                ->map(static fn (mixed $date): string => substr((string) $date, 0, 10))
                ->all();

            if ($existingDates !== [] && ! in_array($effectiveFrom, $existingDates, true)) {
                throw new ImportRowException('IMPORT_FIELD_NOT_UPDATABLE', 'effective_from', '薪酬导入更新模式不能修改生效日期。');
            }
            // The employee number is part of the business key. When the date
            // still matches another employee's version, the caller attempted
            // an identity change; report that immutable fact deterministically
            // instead of a misleading missing-record error.
            $otherEmployeeVersion = EmployeeCompensation::query()
                ->where('effective_from', $effectiveFrom)
                ->where('employment_id', '!=', $employmentId)
                ->exists();

            if ($otherEmployeeVersion) {
                throw new ImportRowException('IMPORT_FIELD_NOT_UPDATABLE', 'employee_no', '薪酬导入更新模式不能修改员工编号。');
            }

            throw new ImportRowException('COMPENSATION_NOT_FOUND', 'effective_from', '更新模式下薪酬记录必须存在。');
        }

        foreach (self::NON_UPDATABLE_FIELDS as $field) {
            $supplied = trim((string) ($row[$field] ?? ''));

            if ($supplied === '') {
                continue;
            }

            if ($supplied === '__CLEAR__') {
                $this->importIntent($row, $field, true, 'update');
            }

            $current = $field === 'employee_no' ? $employeeNo : (string) $existing->effective_from;

            if ($field === 'employee_no' && $supplied !== $employeeNo) {
                throw new ImportRowException('IMPORT_FIELD_NOT_UPDATABLE', 'employee_no', '薪酬导入更新模式不能修改员工编号。');
            }

            if ($field !== 'employee_no' && $supplied !== $current) {
                throw new ImportRowException('IMPORT_FIELD_NOT_UPDATABLE', 'effective_from', '薪酬导入更新模式不能修改生效日期。');
            }
        }

        if ($this->compensations->compensationIsFrozen((int) $existing->id)) {
            throw new ImportRowException('COMPENSATION_LOCKED', 'effective_from', '该薪酬记录已被工资批次冻结，不能通过导入修改。');
        }

        $baseIntent = $this->importIntent($row, 'base_salary', true, $context->mode);
        $currencyIntent = $this->importIntent($row, 'currency', true, $context->mode);
        $schemeIntent = $this->importIntent($row, 'salary_scheme_code', false, $context->mode);
        $effectiveToIntent = $this->importIntent($row, 'effective_to', false, $context->mode);

        if ($baseIntent->kind === 'value') {
            $minor = $this->optionalMoneyMinor(['base_salary' => (string) $baseIntent->value], 'base_salary', '基本工资');

            if ($minor === null) {
                throw new ImportRowException('REQUIRED_FIELD', 'base_salary', '基本工资为必填项。');
            }

            $baseIntent = ImportUpdateIntent::value((string) $minor);
        }

        if ($currencyIntent->kind === 'value') {
            $currency = strtoupper((string) $currencyIntent->value);

            if (preg_match('/^[A-Z]{3}$/', $currency) !== 1) {
                throw new ImportRowException('INVALID_CURRENCY', 'currency', '币种必须是三位 ISO 代码。');
            }

            $currencyIntent = ImportUpdateIntent::value($currency);
        }

        $effectiveTo = $effectiveToIntent->kind === 'value'
            ? $this->requiredDate(['effective_to' => (string) $effectiveToIntent->value], 'effective_to', '失效日期')
            : null;
        $resolvedEffectiveTo = $effectiveToIntent->kind === 'value' ? $effectiveTo : null;

        if ($resolvedEffectiveTo !== null && $resolvedEffectiveTo <= $effectiveFrom) {
            throw new ImportRowException('INVALID_EFFECTIVE_RANGE', 'effective_to', '失效日期必须晚于生效日期。');
        }

        if ($effectiveToIntent->kind === 'value') {
            $effectiveToIntent = ImportUpdateIntent::value((string) $resolvedEffectiveTo);
        }

        return [
            'employee_no' => $employeeNo,
            'employment_id' => $employmentId,
            'compensation_id' => (int) $existing->id,
            'effective_from' => $effectiveFrom,
            'base_salary_intent' => $baseIntent,
            'currency_intent' => $currencyIntent,
            'salary_scheme_code_intent' => $schemeIntent,
            'effective_to_intent' => $effectiveToIntent,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function commitUpdate(array $normalized, ImportContext $context): array
    {
        $existing = $this->compensationForUpdate($normalized);
        $changes = [];

        $baseIntent = $this->intentFrom($normalized['base_salary_intent'] ?? null);

        if ($baseIntent->kind === 'value' && (int) $existing->base_salary_cents !== (int) $baseIntent->value) {
            $changes['base_salary_cents'] = (int) $baseIntent->value;
        }

        $currencyIntent = $this->intentFrom($normalized['currency_intent'] ?? null);

        if ($currencyIntent->kind === 'value' && (string) $existing->currency !== $currencyIntent->value) {
            $changes['currency'] = $currencyIntent->value;
        }

        $schemeIntent = $this->intentFrom($normalized['salary_scheme_code_intent'] ?? null);

        if ($schemeIntent->kind === 'value' && (string) ($existing->salary_scheme_code ?? '') !== $schemeIntent->value) {
            $changes['salary_scheme_code'] = $schemeIntent->value;
        } elseif ($schemeIntent->kind === 'clear' && $existing->salary_scheme_code !== null) {
            $changes['salary_scheme_code'] = null;
        }

        $effectiveToIntent = $this->intentFrom($normalized['effective_to_intent'] ?? null);

        if ($effectiveToIntent->kind === 'value' && (string) ($existing->effective_to ?? '') !== $effectiveToIntent->value) {
            $changes['effective_to'] = $effectiveToIntent->value;
        } elseif ($effectiveToIntent->kind === 'clear' && $existing->effective_to !== null) {
            $changes['effective_to'] = null;
        }

        if ($changes === []) {
            return [
                'action' => 'skipped',
                'entity_type' => 'employee_compensation',
                'entity_id' => (int) $existing->id,
                'warnings' => ['没有需要更新的字段。'],
            ];
        }

        $revised = $this->compensations->reviseCompensation(
            $context->principal->userId(),
            (int) $existing->id,
            $normalized,
            $changes,
        );

        return [
            'action' => 'update',
            'entity_type' => 'employee_compensation',
            'entity_id' => (int) $revised->id,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function compensationForUpdate(array $normalized): EmployeeCompensation
    {
        $id = (int) ($normalized['compensation_id'] ?? 0);
        $existing = $id > 0 ? EmployeeCompensation::query()->whereKey($id)->first() : null;

        if ($existing === null
            || (string) $existing->effective_from !== (string) ($normalized['effective_from'] ?? '')
            || (int) $existing->employment_id !== (int) ($normalized['employment_id'] ?? 0)) {
            throw new ImportRowException('COMPENSATION_NOT_FOUND', 'effective_from', '更新模式下薪酬记录必须存在。');
        }

        if ($this->compensations->compensationIsFrozen($id)) {
            throw new ImportRowException('COMPENSATION_LOCKED', 'effective_from', '该薪酬记录已被工资批次冻结，不能通过导入修改。');
        }

        return $existing;
    }

    /**
     * @return array<string, mixed>
     */
    private function existingSummary(EmployeeCompensation $existing): array
    {
        return [
            'employee_no' => (string) $this->people->employmentSnapshot((int) $existing->employment_id, (string) $existing->effective_from)?->employeeNo,
            'effective_from' => (string) $existing->effective_from,
            'base_salary_cents' => (int) $existing->base_salary_cents,
            'currency' => (string) $existing->currency,
            'salary_scheme_code' => $existing->salary_scheme_code !== null ? (string) $existing->salary_scheme_code : null,
            'effective_to' => $existing->effective_to !== null ? (string) $existing->effective_to : null,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function intentSummary(array $normalized, EmployeeCompensation $existing): array
    {
        $summary = [
            'employee_no' => (string) $normalized['employee_no'],
            'effective_from' => (string) $existing->effective_from,
            'base_salary_cents' => (int) $existing->base_salary_cents,
            'currency' => (string) $existing->currency,
            'salary_scheme_code' => $existing->salary_scheme_code !== null ? (string) $existing->salary_scheme_code : null,
            'effective_to' => $existing->effective_to !== null ? (string) $existing->effective_to : null,
        ];

        $baseIntent = $this->intentFrom($normalized['base_salary_intent'] ?? null);

        if ($baseIntent->kind === 'value') {
            $summary['base_salary_cents'] = (int) $baseIntent->value;
        }

        $currencyIntent = $this->intentFrom($normalized['currency_intent'] ?? null);

        if ($currencyIntent->kind === 'value') {
            $summary['currency'] = $currencyIntent->value;
        }

        $schemeIntent = $this->intentFrom($normalized['salary_scheme_code_intent'] ?? null);

        if ($schemeIntent->kind === 'value') {
            $summary['salary_scheme_code'] = $schemeIntent->value;
        } elseif ($schemeIntent->kind === 'clear') {
            $summary['salary_scheme_code'] = null;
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
            throw new ImportRowException('EMPLOYMENT_NOT_IMPORTABLE', 'employee_no', '已归档、终止或停薪留职的员工不能导入薪酬。');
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
