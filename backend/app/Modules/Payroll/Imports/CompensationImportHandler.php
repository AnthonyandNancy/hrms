<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Imports;

use App\Modules\Payroll\Models\EmployeeCompensation;
use App\Modules\Payroll\Services\CompensationService;
use App\Modules\People\Contracts\EmploymentSnapshot;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;

/**
 * Import effective-dated employee compensation versions. Every row goes
 * through CompensationService; this handler never writes Payroll tables
 * directly and never targets a payroll run or payslip.
 */
final class CompensationImportHandler implements ImportDomainHandler
{
    use ValidatesImportRows;

    public const TYPE = 'compensations';

    private const EMPLOYMENT_UNAVAILABLE = ['TERMINATED', 'SUSPENDED'];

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

            $key = (string) $normalized['employment_id'].'|'.(string) $normalized['effective_from'];

            if (isset($seen[$key])) {
                $errors[(int) $entry['source_row']] = [
                    'field' => 'effective_from',
                    'message' => '导入文件内同一员工与生效日期重复（首次出现在第 '.$seen[$key].' 行）。',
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
