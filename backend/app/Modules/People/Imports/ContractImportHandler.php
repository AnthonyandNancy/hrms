<?php

declare(strict_types=1);

namespace App\Modules\People\Imports;

use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\People\Services\ContractLifecycleService;
use App\Modules\People\Services\EmploymentContractService;
use App\Modules\Platform\Contracts\Concerns\ResolvesImportUpdates;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Contracts\ImportUpdateIntent;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;

/**
 * Employment-contract import. The handler owns only contract template,
 * preview and row orchestration; every write goes through the versioned
 * contract service, which preserves prior contract/version history.
 */
final class ContractImportHandler implements ImportDomainHandler
{
    use ResolvesImportUpdates;
    use ValidatesImportRows;

    public const TYPE = 'contracts';

    private const TYPES = ['FIXED_TERM', 'OPEN_ENDED', 'INTERNSHIP', 'CONSULTANT'];

    /**
     * Create-template columns that remain facts of the existing contract in
     * update mode. Blank means unchanged; a repeated current value is allowed.
     */
    private const NON_UPDATABLE_FIELDS = ['employee_no', 'contract_type', 'start_date'];

    public function __construct(
        private readonly PeopleDirectory $people,
        private readonly EmploymentContractService $contracts,
        private readonly ContractLifecycleService $lifecycle,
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
        if ($context->mode === 'update') {
            return $this->normalizeUpdate($row, $context);
        }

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
        if ($context->mode === 'update') {
            $existing = $this->contractForUpdate($normalized);

            if ((string) $existing->status !== 'DRAFT') {
                throw new ImportRowException('CONTRACT_NOT_DRAFT', 'contract_no', '只有草稿合同可以通过导入更新。');
            }

            return [
                'action' => 'update',
                'summary' => [
                    'old' => $this->existingSummary($existing),
                    'new' => $this->intentSummary($normalized, $existing),
                ],
                'conflicts' => [],
            ];
        }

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
        if ($context->mode === 'update') {
            return $this->commitUpdate($normalized, $context);
        }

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

        // The generic duplicate-key check is also valid for update rows.

        foreach ($entries as $entry) {
            $normalized = $entry['normalized'];

            if (! is_array($normalized)) {
                continue;
            }

            $contractNo = (string) $normalized['contract_no'];
            $key = mb_strtoupper($contractNo);
            $sourceRow = (int) $entry['source_row'];

            if (isset($seen[$key])) {
                $message = '导入文件内合同编号重复（首次出现在第 '.$seen[$key].' 行）。';

                if ($context->mode === 'update') {
                    $message = '导入文件内业务键重复（第 '.$seen[$key].' 行与第 '.$sourceRow.' 行）。';
                    $errors[$seen[$key]] = [
                        'field' => 'contract_no',
                        'message' => $message,
                        'code' => 'IMPORT_DUPLICATE_KEY',
                    ];
                }

                $errors[$sourceRow] = [
                    'field' => 'contract_no',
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
     * Update mode resolves the business key, compares the identity columns
     * carried by the create template, then resolves only the nullable
     * allowlisted facts. It never writes.
     *
     * @param  array<string, string>  $row
     * @return array<string, mixed>
     */
    private function normalizeUpdate(array $row, ImportContext $context): array
    {
        $contractNo = $this->requiredString($row, 'contract_no', '合同编号', 80);
        $existing = $this->contractByNo($contractNo);

        if ($existing === null) {
            throw new ImportRowException('CONTRACT_NOT_FOUND', 'contract_no', '更新模式下合同编号必须存在。');
        }

        $this->assertNonUpdatableColumnsUnchanged($row, $existing);
        $this->assertOtherCreateTemplateFactsUnchanged($row, $existing);

        $endDateIntent = $this->importIntent($row, 'end_date', false, $context->mode);

        if ($endDateIntent->kind === 'value') {
            $endDate = $this->requiredDate(['end_date' => (string) $endDateIntent->value], 'end_date', '结束日期');

            if ($endDate <= (string) $existing->start_date) {
                throw new ImportRowException('CONTRACT_DATE_RANGE', 'end_date', '结束日期必须晚于开始日期。');
            }

            $endDateIntent = ImportUpdateIntent::value($endDate);
        }

        $termsIntent = $this->importIntent($row, 'terms_summary', false, $context->mode);

        if ($termsIntent->kind === 'value' && mb_strlen((string) $termsIntent->value) > 2000) {
            throw new ImportRowException('FIELD_TOO_LONG', 'terms_summary', '条款摘要不能超过 2000 个字符。');
        }

        return [
            'contract_no' => $contractNo,
            'contract_id' => (int) $existing->id,
            'end_date_intent' => $endDateIntent,
            'terms_intent' => $termsIntent,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function commitUpdate(array $normalized, ImportContext $context): array
    {
        $existing = $this->contractForUpdate($normalized);

        // Any actual write rechecks this again under amendDraft()'s row lock.
        // The early check also keeps a no-op row from reporting success after
        // the contract has left DRAFT between preview and commit.
        if ((string) $existing->status !== 'DRAFT') {
            throw new ImportRowException('CONTRACT_NOT_DRAFT', 'contract_no', '只有草稿合同可以通过导入更新。');
        }

        $changes = [];

        $endDateIntent = $this->intentFrom($normalized['end_date_intent'] ?? null);

        if ($endDateIntent->kind === 'value' && (string) $existing->end_date !== $endDateIntent->value) {
            $changes['end_date'] = $endDateIntent->value;
        }

        if ($endDateIntent->kind === 'clear' && $existing->end_date !== null) {
            $changes['end_date'] = null;
        }

        $termsIntent = $this->intentFrom($normalized['terms_intent'] ?? null);

        if ($termsIntent->kind === 'value' && (string) $existing->terms_summary !== $termsIntent->value) {
            $changes['terms_summary'] = $termsIntent->value;
        }

        if ($termsIntent->kind === 'clear' && $existing->terms_summary !== null) {
            $changes['terms_summary'] = null;
        }

        if ($changes === []) {
            return [
                'action' => 'skipped',
                'entity_type' => 'employment_contract',
                'entity_id' => (int) $existing->id,
                'warnings' => ['没有需要更新的字段。'],
            ];
        }

        try {
            $result = $this->lifecycle->amendDraft(
                (int) $existing->id,
                $changes,
                '合同导入更新（导入任务 '.$context->jobId.'）',
                $context->principal->userId(),
            );
        } catch (ConflictException $exception) {
            $reason = (string) ($exception->details()['reason'] ?? 'CONTRACT_UPDATE_CONFLICT');
            $message = $reason === 'CONTRACT_NOT_DRAFT'
                ? '只有草稿合同可以通过导入更新。'
                : $exception->getMessage();

            throw new ImportRowException($reason, 'contract_no', $message);
        } catch (NotFoundOrForbiddenException) {
            throw new ImportRowException('CONTRACT_NOT_FOUND', 'contract_no', '更新模式下合同编号必须存在。');
        } catch (ValidationException $exception) {
            $fields = (array) ($exception->details()['fields'] ?? []);
            $field = (string) (array_key_first($fields) ?? 'end_date');
            $message = (string) (($fields[$field][0] ?? null) ?? $exception->getMessage());

            throw new ImportRowException((string) ($exception->details()['reason'] ?? 'CONTRACT_UPDATE_INVALID'), $field, $message);
        }

        $contract = (array) ($result['contract'] ?? []);

        return [
            'action' => 'update',
            'entity_type' => 'employment_contract',
            'entity_id' => (int) ($contract['id'] ?? $existing->id),
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function contractForUpdate(array $normalized): EmploymentContract
    {
        $contractNo = (string) ($normalized['contract_no'] ?? '');
        $contract = $this->contractByNo($contractNo);

        if ($contract === null || (int) ($normalized['contract_id'] ?? 0) !== (int) $contract->id) {
            throw new ImportRowException('CONTRACT_NOT_FOUND', 'contract_no', '更新模式下合同编号必须存在。');
        }

        return $contract;
    }

    private function contractByNo(string $contractNo): ?EmploymentContract
    {
        $contract = EmploymentContract::query()
            ->where('contract_no', $contractNo)
            ->first();

        return $contract instanceof EmploymentContract ? $contract : null;
    }

    /**
     * A template may repeat the current employee, type and start date. Only a
     * real difference is rejected; blank always means "leave unchanged".
     *
     * @param  array<string, string>  $row
     */
    private function assertNonUpdatableColumnsUnchanged(array $row, EmploymentContract $contract): void
    {
        $employmentNo = Employment::query()
            ->whereKey((int) $contract->employment_id)
            ->value('employee_no');
        $current = [
            'employee_no' => is_string($employmentNo) ? $employmentNo : '',
            'contract_type' => (string) $contract->contract_type,
            'start_date' => (string) $contract->start_date,
        ];

        foreach (self::NON_UPDATABLE_FIELDS as $field) {
            $supplied = trim((string) ($row[$field] ?? ''));

            if ($supplied === '') {
                continue;
            }

            if ($supplied === '__CLEAR__') {
                // Resolve through the shared marker contract so a clear on a
                // required identity field fails with IMPORT_CLEAR_NOT_ALLOWED
                // rather than leaking into the comparison below.
                $this->importIntent($row, $field, true, 'update');
            }

            if ($field === 'contract_type') {
                $supplied = strtoupper($supplied);
            }

            if ($supplied === $current[$field]) {
                continue;
            }

            throw new ImportRowException(
                'IMPORT_FIELD_NOT_UPDATABLE',
                $field,
                '合同导入更新模式不能修改员工编号、合同类型或开始日期。',
            );
        }
    }

    /**
     * The create template also carries signed_on, work_location and
     * probation_end_date. Update mode is deliberately limited to end_date and
     * terms_summary, so a real difference in any of those facts is rejected;
     * a repeated current value is accepted as template evidence.
     *
     * @param  array<string, string>  $row
     */
    private function assertOtherCreateTemplateFactsUnchanged(array $row, EmploymentContract $contract): void
    {
        $current = [
            'signed_on' => $contract->signed_on !== null ? (string) $contract->signed_on : null,
            'work_location' => $contract->work_location !== null ? (string) $contract->work_location : null,
            'probation_end_date' => $contract->probation_end_date !== null ? (string) $contract->probation_end_date : null,
        ];

        foreach ($current as $field => $stored) {
            $supplied = trim((string) ($row[$field] ?? ''));

            if ($supplied === '') {
                continue;
            }

            if ($supplied === '__CLEAR__') {
                throw new ImportRowException(
                    'IMPORT_FIELD_NOT_UPDATABLE',
                    $field,
                    '合同导入更新模式不能修改签署日期、工作地点或试用期结束日期。',
                );
            }

            if ($stored !== null && $supplied === $stored) {
                continue;
            }

            throw new ImportRowException(
                'IMPORT_FIELD_NOT_UPDATABLE',
                $field,
                '合同导入更新模式不能修改签署日期、工作地点或试用期结束日期。',
            );
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function existingSummary(EmploymentContract $contract): array
    {
        return [
            'id' => (int) $contract->id,
            'contract_no' => (string) $contract->contract_no,
            'contract_type' => (string) $contract->contract_type,
            'start_date' => (string) $contract->start_date,
            'end_date' => $contract->end_date !== null ? (string) $contract->end_date : null,
            'terms_summary' => $contract->terms_summary !== null ? (string) $contract->terms_summary : null,
            'status' => (string) $contract->status,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function intentSummary(array $normalized, EmploymentContract $contract): array
    {
        $summary = [];
        $endDateIntent = $this->intentFrom($normalized['end_date_intent'] ?? null);

        if ($endDateIntent->kind === 'value') {
            $summary['end_date'] = (string) $contract->end_date === $endDateIntent->value
                ? 'unchanged'
                : $endDateIntent->value;
        } elseif ($endDateIntent->kind === 'clear') {
            $summary['end_date'] = 'clear';
        } else {
            $summary['end_date'] = 'unchanged';
        }

        $termsIntent = $this->intentFrom($normalized['terms_intent'] ?? null);

        if ($termsIntent->kind === 'value') {
            $summary['terms_summary'] = (string) $contract->terms_summary === $termsIntent->value
                ? 'unchanged'
                : $termsIntent->value;
        } elseif ($termsIntent->kind === 'clear') {
            $summary['terms_summary'] = 'clear';
        } else {
            $summary['terms_summary'] = 'unchanged';
        }

        return $summary;
    }

    private function intentFrom(mixed $intent): ImportUpdateIntent
    {
        if ($intent instanceof ImportUpdateIntent) {
            return $intent;
        }

        // Platform persists normalized rows as JSON and commit hydrates them
        // back as arrays; resume the immutable value object from kind/value.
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
