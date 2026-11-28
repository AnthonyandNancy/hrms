<?php

declare(strict_types=1);

namespace App\Modules\People\Imports;

use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\People\Services\EmploymentContractService;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Shared\Exceptions\ValidationException;

/**
 * Employment-contract import. The handler owns only contract template,
 * preview and row orchestration; every write goes through the versioned
 * contract service, which preserves prior contract/version history.
 */
final class ContractImportHandler implements ImportDomainHandler
{
    use ValidatesImportRows;

    public const TYPE = 'contracts';

    private const TYPES = ['FIXED_TERM', 'OPEN_ENDED', 'INTERNSHIP', 'CONSULTANT'];

    public function __construct(
        private readonly PeopleDirectory $people,
        private readonly EmploymentContractService $contracts,
    ) {}

    public function type(): string
    {
        return self::TYPE;
    }

    public function label(): string
    {
        return '劳动合同';
    }

    public function capability(): string
    {
        return 'people.contract.import';
    }

    public function schemaVersion(): string
    {
        return 'v1';
    }

    public function columns(): array
    {
        return [
            ['key' => 'employee_no', 'header' => '员工编号', 'required' => true, 'type' => 'string', 'description' => '必须是现有且未归档员工的员工编号。'],
            ['key' => 'contract_no', 'header' => '合同编号', 'required' => true, 'type' => 'string', 'description' => '公司内唯一；已存在时预览标记为跳过。'],
            ['key' => 'contract_type', 'header' => '合同类型', 'required' => true, 'type' => 'enum', 'description' => '固定期限、无固定期限、实习或顾问合同。', 'dictionary' => self::TYPES],
            ['key' => 'start_date', 'header' => '开始日期', 'required' => true, 'type' => 'date', 'description' => '格式 YYYY-MM-DD。'],
            ['key' => 'end_date', 'header' => '结束日期', 'required' => false, 'type' => 'date', 'description' => '格式 YYYY-MM-DD；固定期限合同必填，且必须晚于开始日期。'],
            ['key' => 'signed_on', 'header' => '签署日期', 'required' => false, 'type' => 'date', 'description' => '格式 YYYY-MM-DD。'],
            ['key' => 'terms_summary', 'header' => '条款摘要', 'required' => false, 'type' => 'string', 'description' => '最多 2000 个字符。'],
            ['key' => 'work_location', 'header' => '工作地点', 'required' => false, 'type' => 'string', 'description' => '最多 160 个字符。'],
            ['key' => 'probation_end_date', 'header' => '试用期结束日期', 'required' => false, 'type' => 'date', 'description' => '格式 YYYY-MM-DD。'],
        ];
    }

    public function normalize(array $row, ImportContext $context): array
    {
        $employeeNo = $this->requiredString($row, 'employee_no', '员工编号', 64);
        $contractNo = $this->requiredString($row, 'contract_no', '合同编号', 80);
        $contractType = $this->requiredEnum($row, 'contract_type', '合同类型', self::TYPES);
        $startDate = $this->requiredDate($row, 'start_date', '开始日期');
        $endDate = $this->optionalDate($row, 'end_date', '结束日期');

        if ($contractType === 'FIXED_TERM' && $endDate === null) {
            throw new ImportRowException('CONTRACT_END_REQUIRED', 'end_date', '固定期限合同必须填写结束日期。');
        }

        if ($endDate !== null && $endDate <= $startDate) {
            throw new ImportRowException('CONTRACT_DATE_RANGE', 'end_date', '结束日期必须晚于开始日期。');
        }

        $signedOn = $this->optionalDate($row, 'signed_on', '签署日期');
        $probationEndDate = $this->optionalDate($row, 'probation_end_date', '试用期结束日期');
        $termsSummary = $this->optionalString($row, 'terms_summary', '条款摘要', 2000);
        $workLocation = $this->optionalString($row, 'work_location', '工作地点', 160);
        $employmentId = $this->resolveEmployment($employeeNo);

        return [
            'employment_id' => $employmentId,
            'employee_no' => $employeeNo,
            'contract_no' => $contractNo,
            'contract_type' => $contractType,
            'start_date' => $startDate,
            'end_date' => $endDate,
            'signed_on' => $signedOn,
            'terms_summary' => $termsSummary,
            'work_location' => $workLocation,
            'probation_end_date' => $probationEndDate,
        ];
    }

    public function externalKey(array $row): ?string
    {
        $value = trim((string) ($row['contract_no'] ?? ''));

        return $value === '' ? null : $value;
    }

    public function classify(array $normalized, ImportContext $context): array
    {
        $contractNo = (string) $normalized['contract_no'];

        $existing = EmploymentContract::withTrashed()
            ->where('contract_no', $contractNo)
            ->first(['id', 'contract_no']);

        if ($existing !== null) {
            return [
                'action' => 'skipped',
                'summary' => [
                    'old' => ['id' => (int) $existing->id, 'contract_no' => (string) $existing->contract_no],
                    'new' => null,
                ],
                'conflicts' => ['CONTRACT_NO_EXISTS'],
            ];
        }

        $this->assertNoPeriodOverlap($normalized);

        return [
            'action' => 'new',
            'summary' => [
                'old' => null,
                'new' => $this->summary($normalized),
            ],
            'conflicts' => [],
        ];
    }

    public function commit(array $normalized, ImportContext $context): array
    {
        $employmentId = (int) $normalized['employment_id'];
        $employeeNo = (string) $normalized['employee_no'];

        // Preview and commit are separated in time. Re-resolve the real
        // subject and recheck every uniqueness/period invariant immediately
        // before the owning command executes.
        if ($this->resolveEmployment($employeeNo) !== $employmentId) {
            throw new ImportRowException('EMPLOYMENT_NOT_FOUND', 'employee_no', '员工编号对应的任职已变化，请重新预检。');
        }

        $contractNo = (string) $normalized['contract_no'];

        if (EmploymentContract::withTrashed()->where('contract_no', $contractNo)->exists()) {
            throw new ImportRowException('CONTRACT_NO_EXISTS', 'contract_no', '合同编号已存在，不能重复导入。');
        }

        $this->assertNoPeriodOverlap($normalized);

        try {
            $payload = $this->contracts->open(
                $employmentId,
                [
                    'contract_no' => $contractNo,
                    'contract_type' => (string) $normalized['contract_type'],
                    'start_date' => (string) $normalized['start_date'],
                    'end_date' => $normalized['end_date'] !== null ? (string) $normalized['end_date'] : null,
                    'signed_on' => $normalized['signed_on'] !== null ? (string) $normalized['signed_on'] : null,
                    'status' => 'ACTIVE',
                    'terms_summary' => $normalized['terms_summary'] !== null ? (string) $normalized['terms_summary'] : null,
                    'work_location' => $normalized['work_location'] !== null ? (string) $normalized['work_location'] : null,
                    'probation_end_date' => $normalized['probation_end_date'] !== null ? (string) $normalized['probation_end_date'] : null,
                    'source_type' => 'IMPORT',
                    'source_id' => $context->jobId,
                ],
                $context->principal->userId(),
            );
        } catch (ValidationException $exception) {
            // Preserve the owning service's stable reason at the import row
            // boundary instead of leaking a generic 422.
            $reason = (string) ($exception->details()['reason'] ?? 'CONTRACT_INVALID');
            $field = array_key_first((array) ($exception->details()['fields'] ?? [])) ?? 'start_date';
            $message = (string) (($exception->details()['fields'][$field][0] ?? null) ?? $exception->getMessage());

            throw new ImportRowException($reason, $field, $message);
        }

        return [
            'action' => 'new',
            'entity_type' => 'employment_contract',
            'entity_id' => (int) $payload['id'],
            'warnings' => [],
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

            $contractNo = (string) $normalized['contract_no'];
            $key = mb_strtoupper($contractNo);

            if (isset($seen[$key])) {
                $errors[(int) $entry['source_row']] = [
                    'field' => 'contract_no',
                    'message' => '导入文件内合同编号重复（首次出现在第 '.$seen[$key].' 行）。',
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
     * Resolve through the frozen People read contract, then reject archived
     * employments. Archived records stay readable elsewhere but cannot receive
     * a new operational contract through import.
     */
    private function resolveEmployment(string $employeeNo): int
    {
        $employmentId = $this->people->employmentIdByEmployeeNo($employeeNo);

        if ($employmentId === null) {
            throw new ImportRowException('EMPLOYMENT_NOT_FOUND', 'employee_no', '员工编号不存在。');
        }

        $employment = Employment::query()
            ->whereKey($employmentId)
            ->first(['id', 'archived_at']);

        if ($employment === null) {
            throw new ImportRowException('EMPLOYMENT_NOT_FOUND', 'employee_no', '员工编号不存在。');
        }

        if ($employment->archived_at !== null) {
            throw new ImportRowException('EMPLOYMENT_ARCHIVED', 'employee_no', '员工已归档，不能导入新合同。');
        }

        return (int) $employment->id;
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function assertNoPeriodOverlap(array $normalized): void
    {
        $start = (string) $normalized['start_date'];
        $end = $normalized['end_date'] !== null ? (string) $normalized['end_date'] : '9999-12-31';

        $overlap = EmploymentContract::query()
            ->where('employment_id', (int) $normalized['employment_id'])
            ->whereIn('status', EmploymentContract::PERIOD_RESERVING_STATUSES)
            ->where('start_date', '<=', $end)
            ->where(function ($query) use ($start): void {
                $query->whereNull('end_date')->orWhere('end_date', '>=', $start);
            })
            ->exists();

        if ($overlap) {
            throw new ImportRowException(
                'CONTRACT_PERIOD_OVERLAP',
                'start_date',
                '该员工在所选期间已有生效合同，合同期间不能重叠。',
            );
        }
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function summary(array $normalized): array
    {
        return [
            'employee_no' => (string) $normalized['employee_no'],
            'contract_no' => (string) $normalized['contract_no'],
            'contract_type' => (string) $normalized['contract_type'],
            'start_date' => (string) $normalized['start_date'],
            'end_date' => $normalized['end_date'],
            'work_location' => $normalized['work_location'],
        ];
    }
}
