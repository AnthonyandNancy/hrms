<?php

declare(strict_types=1);

namespace App\Modules\Organization\Imports;

use App\Modules\Organization\Contracts\OrganizationDirectory;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\Organization\Services\OrgUnitService;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Shared\Exceptions\ConflictException;

/**
 * Organization-owned department importer. Preview only reads existing
 * organization/people references; commit delegates every write to
 * OrgUnitService, which owns org_units and its effective-dated closure.
 */
final class DepartmentImportHandler implements ImportDomainHandler
{
    use ValidatesImportRows;

    public const TYPE = 'departments';

    public function __construct(
        private readonly OrganizationDirectory $organization,
        private readonly PeopleDirectory $people,
        private readonly OrgUnitService $units,
    ) {}

    public function type(): string
    {
        return self::TYPE;
    }

    public function label(): string
    {
        return '组织部门';
    }

    public function capability(): string
    {
        return 'org.unit.import';
    }

    public function schemaVersion(): string
    {
        return 'v1';
    }

    public function columns(): array
    {
        return [
            ['key' => 'code', 'header' => '部门编码', 'required' => true, 'type' => 'string', 'description' => '公司内唯一，导入后不可复用。'],
            ['key' => 'name', 'header' => '部门名称', 'required' => true, 'type' => 'string', 'description' => '部门业务名称。'],
            ['key' => 'parent_code', 'header' => '上级部门编码', 'required' => false, 'type' => 'string', 'description' => '留空表示根部门；可以是同一文件中的其他部门编码。'],
            ['key' => 'type', 'header' => '部门类型', 'required' => true, 'type' => 'enum', 'description' => '组织单元类型。', 'dictionary' => OrgUnit::TYPES],
            ['key' => 'valid_from', 'header' => '生效日期', 'required' => true, 'type' => 'date', 'description' => '格式 YYYY-MM-DD；留空时使用导入业务日期。'],
            ['key' => 'valid_to', 'header' => '失效日期', 'required' => false, 'type' => 'date', 'description' => '格式 YYYY-MM-DD；留空表示长期有效。'],
            ['key' => 'manager_employee_no', 'header' => '负责人员工编号', 'required' => false, 'type' => 'string', 'description' => '必须是生效日期有效的员工编号；负责人可后续补录。'],
        ];
    }

    public function normalize(array $row, ImportContext $context): array
    {
        $code = $this->requiredString($row, 'code', '部门编码', 64);
        $name = $this->requiredString($row, 'name', '部门名称', 160);
        $parentCode = $this->optionalString($row, 'parent_code', '上级部门编码', 64);
        $type = $this->requiredEnum($row, 'type', '部门类型', OrgUnit::TYPES);
        $validFrom = $this->optionalDate($row, 'valid_from', '生效日期') ?? $context->businessDate;
        $validTo = $this->optionalDate($row, 'valid_to', '失效日期');
        $managerEmployeeNo = $this->optionalString($row, 'manager_employee_no', '负责人员工编号', 64);

        if ($validTo !== null && $validTo <= $validFrom) {
            throw new ImportRowException('INVALID_DATE_RANGE', 'valid_to', '失效日期必须晚于生效日期。');
        }

        $tree = $this->organization->tree($context->businessDate);
        $byCode = [];

        foreach ($tree as $unit) {
            $byCode[(string) $unit['code']] = $unit;
        }

        $parentId = $parentCode !== null && isset($byCode[$parentCode])
            ? (int) $byCode[$parentCode]['id']
            : null;

        $managerEmploymentId = null;

        if ($managerEmployeeNo !== null) {
            $managerEmploymentId = $this->managerEmploymentId($managerEmployeeNo, $validFrom);
        }

        return [
            'code' => $code,
            'name' => $name,
            'parent_code' => $parentCode,
            'parent_id' => $parentId,
            'type' => $type,
            'valid_from' => $validFrom,
            'valid_to' => $validTo,
            'manager_employee_no' => $managerEmployeeNo,
            'manager_employment_id' => $managerEmploymentId,
        ];
    }

    public function externalKey(array $row): ?string
    {
        $value = trim((string) ($row['code'] ?? ''));

        return $value === '' ? null : $value;
    }

    public function classify(array $normalized, ImportContext $context): array
    {
        $code = (string) $normalized['code'];
        $existing = $this->unitByCode($code, $context->businessDate);

        if ($existing !== null) {
            return [
                'action' => 'skipped',
                'summary' => [
                    'old' => [
                        'id' => (int) $existing['id'],
                        'code' => (string) $existing['code'],
                        'name' => (string) $existing['name'],
                        'parent_id' => $existing['parent_id'],
                        'type' => (string) $existing['type'],
                    ],
                    'new' => null,
                ],
                'conflicts' => ['ORG_UNIT_CODE_EXISTS'],
            ];
        }

        return [
            'action' => 'new',
            'summary' => [
                'old' => null,
                'new' => [
                    'code' => $code,
                    'name' => (string) $normalized['name'],
                    'parent_code' => $normalized['parent_code'],
                    'type' => (string) $normalized['type'],
                    'valid_from' => (string) $normalized['valid_from'],
                    'valid_to' => $normalized['valid_to'],
                    'manager_employee_no' => $normalized['manager_employee_no'],
                ],
            ],
            'conflicts' => [],
        ];
    }

    public function commit(array $normalized, ImportContext $context): array
    {
        $code = (string) $normalized['code'];

        if ($this->unitByCode($code, $context->businessDate) !== null) {
            throw new ImportRowException('ORG_UNIT_CODE_EXISTS', 'code', '部门编码已存在，已跳过重复创建。');
        }

        $parentId = $this->resolveParentId($normalized, $context);
        $managerEmploymentId = $this->resolveManagerEmploymentId($normalized, (string) $normalized['valid_from']);

        try {
            $unit = $this->units->open([
                'code' => $code,
                'name' => (string) $normalized['name'],
                'parent_id' => $parentId,
                'type' => (string) $normalized['type'],
                'status' => 'ACTIVE',
                'manager_employment_id' => $managerEmploymentId,
                'valid_from' => (string) $normalized['valid_from'],
                'valid_to' => $normalized['valid_to'],
            ], $context->principal->userId());
        } catch (ConflictException $exception) {
            $reason = (string) ($exception->details()['reason'] ?? 'ORG_UNIT_IMPORT_CONFLICT');

            throw new ImportRowException($reason, 'code', $reason === 'ORG_UNIT_CODE_DUPLICATE'
                ? '部门编码已存在，已跳过重复创建。'
                : '部门写入冲突，请重新预检后再试。');
        }

        return [
            'action' => 'new',
            'entity_type' => 'org_unit',
            'entity_id' => (int) $unit->id,
        ];
    }

    public function validateBatch(array $entries, ImportContext $context): array
    {
        $errors = [];
        $normalizedByRow = [];
        $codes = [];
        $firstRowByCode = [];

        foreach ($entries as $entry) {
            $normalized = $entry['normalized'];

            if (! is_array($normalized)) {
                continue;
            }

            $sourceRow = (int) $entry['source_row'];
            $code = (string) $normalized['code'];
            $normalizedByRow[$sourceRow] = $normalized;

            if (isset($firstRowByCode[$code])) {
                $errors[$sourceRow] = [
                    'field' => 'code',
                    'message' => '导入文件内部门编码重复（首次出现在第 '.$firstRowByCode[$code].' 行）。',
                ];

                continue;
            }

            $firstRowByCode[$code] = $sourceRow;
            $codes[$code] = true;
        }

        foreach ($normalizedByRow as $sourceRow => $normalized) {
            $parentCode = $normalized['parent_code'] !== null ? (string) $normalized['parent_code'] : null;

            if ($parentCode === null || $normalized['parent_id'] !== null || isset($codes[$parentCode])) {
                continue;
            }

            if (! isset($errors[$sourceRow])) {
                $errors[$sourceRow] = [
                    'field' => 'parent_code',
                    'message' => '上级部门编码不存在于公司组织树，也不在本导入文件中。',
                ];
            }
        }

        // Follow each same-file parent edge. Every node on a discovered loop
        // receives an actionable row error; the caller will not commit a cycle.
        foreach (array_keys($normalizedByRow) as $startRow) {
            $path = [];
            $position = [];
            $cursor = (string) $normalizedByRow[$startRow]['code'];

            while (true) {
                if (isset($position[$cursor])) {
                    $cycle = array_slice($path, $position[$cursor]);

                    foreach ($cycle as $cycleCode) {
                        $row = $firstRowByCode[$cycleCode] ?? null;

                        if ($row !== null && ! isset($errors[$row])) {
                            $errors[$row] = [
                                'field' => 'parent_code',
                                'message' => '部门上级关系存在循环，无法按顺序创建。',
                            ];
                        }
                    }

                    break;
                }

                if (! isset($normalizedByRow[$firstRowByCode[$cursor]])) {
                    break;
                }

                $position[$cursor] = count($path);
                $path[] = $cursor;
                $parentCode = $normalizedByRow[$firstRowByCode[$cursor]]['parent_code'];

                if ($parentCode === null || ! isset($codes[(string) $parentCode])) {
                    break;
                }

                $cursor = (string) $parentCode;
            }
        }

        return $errors;
    }

    public function orderForCommit(array $entries): array
    {
        usort($entries, static fn (array $left, array $right): int => (int) $left['source_row'] <=> (int) $right['source_row']);

        $byCode = [];
        $remainder = [];

        foreach ($entries as $entry) {
            $normalized = $entry['normalized'];

            if (is_array($normalized)) {
                $byCode[(string) $normalized['code']] = $entry;
            } else {
                $remainder[] = $entry;
            }
        }

        $ordered = [];
        $state = [];

        $visit = function (string $code) use (&$visit, &$ordered, &$state, $byCode): void {
            if (($state[$code] ?? null) === 'done') {
                return;
            }

            // validateBatch rejects cycles before commit; this guard keeps the
            // ordering function total even if called directly in a fixture.
            if (($state[$code] ?? null) === 'visiting') {
                return;
            }

            $state[$code] = 'visiting';
            $entry = $byCode[$code];
            $parentCode = $entry['normalized']['parent_code'] ?? null;

            if (is_string($parentCode) && isset($byCode[$parentCode])) {
                $visit($parentCode);
            }

            $state[$code] = 'done';
            $ordered[] = $entry;
        };

        foreach (array_keys($byCode) as $code) {
            $visit($code);
        }

        return [...$ordered, ...$remainder];
    }

    private function managerEmploymentId(string $employeeNo, string $validFrom): int
    {
        $employmentId = $this->people->employmentIdByEmployeeNo($employeeNo);

        if ($employmentId === null) {
            throw new ImportRowException('MANAGER_EMPLOYEE_NOT_FOUND', 'manager_employee_no', '负责人员工编号不存在。');
        }

        if ($this->people->employmentSnapshot($employmentId, $validFrom) === null) {
            throw new ImportRowException('MANAGER_EMPLOYEE_NOT_ACTIVE', 'manager_employee_no', '负责人必须在部门生效日期有效在职。');
        }

        return $employmentId;
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function resolveParentId(array $normalized, ImportContext $context): ?int
    {
        $parentCode = $normalized['parent_code'] !== null ? (string) $normalized['parent_code'] : null;

        if ($parentCode === null) {
            return null;
        }

        $parent = $this->unitByCode($parentCode, $context->businessDate);

        if ($parent === null) {
            throw new ImportRowException('PARENT_ORG_UNIT_NOT_FOUND', 'parent_code', '上级部门编码不存在或在该业务日期无效。');
        }

        return (int) $parent['id'];
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function resolveManagerEmploymentId(array $normalized, string $validFrom): ?int
    {
        $employeeNo = $normalized['manager_employee_no'] !== null
            ? (string) $normalized['manager_employee_no']
            : null;

        if ($employeeNo === null) {
            return null;
        }

        return $this->managerEmploymentId($employeeNo, $validFrom);
    }

    /**
     * @return array{id:int, parent_id:int|null, code:string, name:string, type:string}|null
     */
    private function unitByCode(string $code, string $on): ?array
    {
        foreach ($this->organization->tree($on) as $unit) {
            if ((string) $unit['code'] === $code) {
                return $unit;
            }
        }

        return null;
    }
}
