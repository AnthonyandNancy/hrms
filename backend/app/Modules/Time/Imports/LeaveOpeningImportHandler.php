<?php

declare(strict_types=1);

namespace App\Modules\Time\Imports;

use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Platform\Contracts\Concerns\ResolvesImportUpdates;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeaveType;
use App\Modules\Time\Services\LeaveAccountService;
use App\Modules\Time\Services\LeaveLedgerService;
use Carbon\CarbonImmutable;

/**
 * Historical leave opening balances. The handler resolves the employee and
 * leave type without writing; commit opens the real account and appends one
 * idempotent GRANT to the Time-owned ledger. Update mode appends ADJUST or
 * REVERSE plus a replacement GRANT instead of mutating opening history.
 */
final class LeaveOpeningImportHandler implements ImportDomainHandler
{
    use ResolvesImportUpdates;
    use ValidatesImportRows;

    public const TYPE = 'leave_openings';

    private const ACTIVE_STATUSES = ['PROBATION', 'ACTIVE', 'LEAVE'];

    public function __construct(
        private readonly PeopleDirectory $people,
        private readonly LeaveAccountService $accounts,
        private readonly LeaveLedgerService $ledger,
    ) {}

    public function type(): string
    {
        return self::TYPE;
    }

    public function label(): string
    {
        return '假期期初余额';
    }

    public function capability(): string
    {
        return 'time.leave.import';
    }

    public function schemaVersion(): string
    {
        return 'v1';
    }

    public function columns(): array
    {
        return [
            [
                'key' => 'employee_no',
                'header' => '员工编号',
                'required' => true,
                'type' => 'string',
                'description' => '公司内唯一员工编号，文本保留前导零。',
            ],
            [
                'key' => 'leave_type_code',
                'header' => '假期类型编码',
                'required' => true,
                'type' => 'string',
                'description' => '必须是已启用假期类型的准确编码。',
            ],
            [
                'key' => 'opening_minutes',
                'header' => '期初分钟数',
                'required' => true,
                'type' => 'integer',
                'description' => '正整数，统一以分钟记账。',
            ],
            [
                'key' => 'effective_on',
                'header' => '生效日期',
                'required' => true,
                'type' => 'date',
                'description' => '格式 YYYY-MM-DD，记录该期初余额的生效日期。',
            ],
            [
                'key' => 'reason',
                'header' => '原因',
                'required' => false,
                'type' => 'string',
                'description' => '可选；默认“期初导入”。',
            ],
        ];
    }

    public function normalize(array $row, ImportContext $context): array
    {
        $employeeNo = $this->requiredString($row, 'employee_no', '员工编号', 64);
        $typeCode = strtoupper($this->requiredString($row, 'leave_type_code', '假期类型编码', 32));

        if ($context->mode === 'update') {
            return $this->normalizeUpdate($row, $context, $employeeNo, $typeCode);
        }

        $minutes = $this->optionalInteger($row, 'opening_minutes', '期初分钟数');
        $effectiveOn = $this->requiredDate($row, 'effective_on', '生效日期');
        $reason = $this->optionalString($row, 'reason', '原因', 500) ?? '期初导入';

        if ($minutes === null || $minutes <= 0) {
            throw new ImportRowException('OUT_OF_RANGE', 'opening_minutes', '期初分钟数必须是正整数。');
        }

        $employmentId = $this->people->employmentIdByEmployeeNo($employeeNo);

        if ($employmentId === null) {
            throw new ImportRowException('EMPLOYEE_NOT_FOUND', 'employee_no', '员工编号不存在，请核对后重新导入。');
        }

        $snapshot = $this->people->employmentSnapshot($employmentId, $effectiveOn);

        if ($snapshot === null) {
            throw new ImportRowException('EMPLOYMENT_NOT_ACTIVE', 'effective_on', '该员工在生效日期没有有效任职，无法导入假期期初余额。');
        }

        if ($snapshot->archived || ! in_array(strtoupper($snapshot->status), self::ACTIVE_STATUSES, true)) {
            throw new ImportRowException('EMPLOYMENT_NOT_ACTIVE', 'effective_on', '该员工已归档、离职或停职，不能导入新的假期期初余额。');
        }

        $type = LeaveType::query()->where('code', $typeCode)->first();

        if ($type === null) {
            throw new ImportRowException('LEAVE_TYPE_NOT_FOUND', 'leave_type_code', '假期类型编码不存在，请核对后重新导入。');
        }

        if ((string) ($type->status ?? 'ACTIVE') !== 'ACTIVE') {
            throw new ImportRowException('LEAVE_TYPE_INACTIVE', 'leave_type_code', '该假期类型已停用，不能导入新的期初余额。');
        }

        return [
            'employee_no' => $employeeNo,
            'employment_id' => (int) $employmentId,
            'leave_type_code' => (string) $type->code,
            'leave_type_id' => (int) $type->id,
            'opening_minutes' => (int) $minutes,
            'effective_on' => $effectiveOn,
            'reason' => $reason,
            'batch_key' => $employeeNo.'|'.$typeCode,
            'source_id' => 'import:'.$context->jobId.':'.$employeeNo.':'.$typeCode,
        ];
    }

    public function externalKey(array $row): ?string
    {
        $employeeNo = trim((string) ($row['employee_no'] ?? ''));
        $typeCode = strtoupper(trim((string) ($row['leave_type_code'] ?? '')));

        if ($employeeNo === '' || $typeCode === '') {
            return null;
        }

        return $employeeNo.'|'.$typeCode;
    }

    public function classify(array $normalized, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            $existing = LeaveLedgerEntry::query()
                ->whereKey((int) $normalized['ledger_entry_id'])
                ->first();

            if ($existing === null) {
                throw new ImportRowException('LEAVE_LEDGER_ENTRY_NOT_FOUND', 'employee_no', '更新模式下假期期初记录必须存在。');
            }

            $minutesIntent = $normalized['minutes_intent'];
            $effectiveIntent = $normalized['effective_intent'];

            return [
                'action' => 'update',
                'summary' => [
                    'old' => [
                        'leave_ledger_entry_id' => (int) $existing->id,
                        'opening_minutes' => (int) $existing->quantity_minutes,
                        'effective_on' => CarbonImmutable::parse((string) $existing->effective_on)->format('Y-m-d'),
                    ],
                    'new' => [
                        'opening_minutes' => $minutesIntent->kind === 'value'
                            ? (int) $minutesIntent->value
                            : (int) $existing->quantity_minutes,
                        'effective_on' => $effectiveIntent->kind === 'value'
                            ? (string) $effectiveIntent->value
                            : CarbonImmutable::parse((string) $existing->effective_on)->format('Y-m-d'),
                    ],
                ],
                'conflicts' => [],
            ];
        }

        $existing = LeaveLedgerEntry::query()
            ->where('employment_id', (int) $normalized['employment_id'])
            ->where('leave_type_id', (int) $normalized['leave_type_id'])
            ->where('source_type', 'IMPORT')
            ->where('source_id', (string) $normalized['source_id'])
            ->where('account', 'GRANT')
            ->first();

        if ($existing !== null) {
            return [
                'action' => 'skipped',
                'summary' => [
                    'old' => [
                        'leave_ledger_entry_id' => (int) $existing->id,
                        'quantity_minutes' => (int) $existing->quantity_minutes,
                    ],
                    'new' => null,
                ],
                'conflicts' => ['DUPLICATE_LEAVE_OPENING'],
            ];
        }

        return [
            'action' => 'new',
            'summary' => [
                'old' => null,
                'new' => [
                    'employee_no' => (string) $normalized['employee_no'],
                    'leave_type_code' => (string) $normalized['leave_type_code'],
                    'opening_minutes' => (int) $normalized['opening_minutes'],
                    'effective_on' => (string) $normalized['effective_on'],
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

        $employmentId = (int) $normalized['employment_id'];
        $leaveTypeId = (int) $normalized['leave_type_id'];
        $employeeNo = (string) $normalized['employee_no'];
        $typeCode = (string) $normalized['leave_type_code'];
        $effectiveOn = (string) $normalized['effective_on'];

        $snapshot = $this->people->employmentSnapshot($employmentId, $effectiveOn);

        if ($snapshot === null
            || $snapshot->archived
            || ! in_array(strtoupper($snapshot->status), self::ACTIVE_STATUSES, true)
            || $snapshot->employeeNo !== $employeeNo) {
            throw new ImportRowException('EMPLOYMENT_NOT_ACTIVE', 'employee_no', '员工任职状态已变化，不能导入该假期期初余额。');
        }

        $type = LeaveType::query()->whereKey($leaveTypeId)->first();

        if ($type === null || strtoupper((string) $type->code) !== $typeCode) {
            throw new ImportRowException('LEAVE_TYPE_NOT_FOUND', 'leave_type_code', '假期类型已变化，请重新预检后导入。');
        }

        if ((string) ($type->status ?? 'ACTIVE') !== 'ACTIVE') {
            throw new ImportRowException('LEAVE_TYPE_INACTIVE', 'leave_type_code', '该假期类型已停用，不能导入新的期初余额。');
        }

        $this->accounts->ensureAccount($employmentId, $leaveTypeId, $context->businessDate);

        $entry = $this->ledger->grant(
            employmentId: $employmentId,
            leaveTypeId: $leaveTypeId,
            minutes: (int) $normalized['opening_minutes'],
            businessDate: $context->businessDate,
            sourceType: 'IMPORT',
            sourceId: (string) $normalized['source_id'],
            reason: (string) $normalized['reason'],
            effectiveOn: $effectiveOn,
        );

        return [
            'action' => 'new',
            'entity_type' => 'leave_ledger_entry',
            'entity_id' => (int) $entry->id,
        ];
    }

    /**
     * @param  array<string, string>  $row
     * @return array<string, mixed>
     */
    private function normalizeUpdate(array $row, ImportContext $context, string $employeeNo, string $typeCode): array
    {
        $employmentId = $this->people->employmentIdByEmployeeNo($employeeNo);

        if ($employmentId === null) {
            throw new ImportRowException('EMPLOYEE_NOT_FOUND', 'employee_no', '员工编号不存在，请核对后重新导入。');
        }

        $type = LeaveType::query()->where('code', $typeCode)->first();

        if ($type === null) {
            throw new ImportRowException('LEAVE_TYPE_NOT_FOUND', 'leave_type_code', '假期类型编码不存在，请核对后重新导入。');
        }

        $existing = LeaveLedgerEntry::query()
            ->where('employment_id', (int) $employmentId)
            ->where('leave_type_id', (int) $type->id)
            ->where('source_type', 'IMPORT')
            ->where('source_id', 'import:'.$context->jobId.':'.$employeeNo.':'.$typeCode)
            ->where('account', 'GRANT')
            ->first();

        if ($existing === null) {
            $existing = LeaveLedgerEntry::query()
                ->where('employment_id', (int) $employmentId)
                ->where('leave_type_id', (int) $type->id)
                ->where('source_type', 'IMPORT')
                ->where('account', 'GRANT')
                ->orderBy('id')
                ->first();
        }

        if ($existing === null) {
            throw new ImportRowException('LEAVE_LEDGER_ENTRY_NOT_FOUND', 'employee_no', '更新模式下假期期初记录必须存在。');
        }

        $minutesIntent = $this->importIntent($row, 'opening_minutes', true, $context->mode);
        $effectiveIntent = $this->importIntent($row, 'effective_on', true, $context->mode);

        if ($minutesIntent->kind === 'absent' && $effectiveIntent->kind === 'absent') {
            throw new ImportRowException('REQUIRED_FIELD', 'opening_minutes', '更新模式至少需要填写期初分钟数或生效日期。');
        }

        $minutes = $existing->quantity_minutes;
        if ($minutesIntent->kind === 'value') {
            if (! preg_match('/^\d+$/', (string) $minutesIntent->value) || (int) $minutesIntent->value <= 0) {
                throw new ImportRowException('OUT_OF_RANGE', 'opening_minutes', '期初分钟数必须是正整数。');
            }
            $minutes = (int) $minutesIntent->value;
        }

        $effectiveOn = CarbonImmutable::parse((string) $existing->effective_on)->format('Y-m-d');
        if ($effectiveIntent->kind === 'value') {
            $value = (string) $effectiveIntent->value;
            if (! preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $m) || ! checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
                throw new ImportRowException('INVALID_DATE', 'effective_on', '生效日期必须是有效日期（YYYY-MM-DD）。');
            }
            $effectiveOn = $value;
        }

        return [
            'employee_no' => $employeeNo,
            'employment_id' => (int) $employmentId,
            'leave_type_code' => (string) $type->code,
            'leave_type_id' => (int) $type->id,
            'ledger_entry_id' => (int) $existing->id,
            'original_minutes' => (int) $existing->quantity_minutes,
            'original_effective_on' => CarbonImmutable::parse((string) $existing->effective_on)->format('Y-m-d'),
            'minutes' => (int) $minutes,
            'effective_on' => (string) $effectiveOn,
            'minutes_intent' => $minutesIntent,
            'effective_intent' => $effectiveIntent,
            'batch_key' => $employeeNo.'|'.$typeCode,
            'source_id' => 'import:'.$context->jobId.':'.$employeeNo.':'.$typeCode,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array{action: string, entity_type: string, entity_id: int}
     */
    private function commitUpdate(array $normalized, ImportContext $context): array
    {
        $employmentId = (int) $normalized['employment_id'];
        $leaveTypeId = (int) $normalized['leave_type_id'];
        $existing = LeaveLedgerEntry::query()->whereKey((int) $normalized['ledger_entry_id'])->first();

        if ($existing === null) {
            throw new ImportRowException('LEAVE_LEDGER_ENTRY_NOT_FOUND', 'employee_no', '更新模式下假期期初记录必须存在。');
        }

        $this->accounts->ensureAccount($employmentId, $leaveTypeId, $context->businessDate);

        $delta = (int) $normalized['minutes'] - (int) $normalized['original_minutes'];
        $dateMoved = (string) $normalized['effective_on'] !== (string) $normalized['original_effective_on'];

        if ($dateMoved) {
            $this->ledger->reverse(
                employmentId: $employmentId,
                leaveTypeId: $leaveTypeId,
                minutes: -((int) $normalized['original_minutes']),
                businessDate: $context->businessDate,
                sourceType: 'IMPORT',
                sourceId: (string) $normalized['source_id'].':reverse',
                reason: '期初余额更正：原生效日 '.$normalized['original_effective_on'],
                reversedEntryId: (int) $existing->id,
                effectiveOn: (string) $normalized['original_effective_on'],
            );

            $entry = $this->ledger->grant(
                employmentId: $employmentId,
                leaveTypeId: $leaveTypeId,
                minutes: (int) $normalized['minutes'],
                businessDate: $context->businessDate,
                sourceType: 'IMPORT',
                sourceId: (string) $normalized['source_id'].':replace',
                reason: '期初余额更正',
                effectiveOn: (string) $normalized['effective_on'],
            );
        } elseif ($delta !== 0) {
            $entry = $this->ledger->adjust(
                employmentId: $employmentId,
                leaveTypeId: $leaveTypeId,
                minutes: $delta,
                businessDate: $context->businessDate,
                sourceType: 'IMPORT',
                sourceId: (string) $normalized['source_id'].':adjust',
                reason: '期初余额更正',
                effectiveOn: (string) $normalized['effective_on'],
            );
        } else {
            return [
                'action' => 'skipped',
                'entity_type' => 'leave_ledger_entry',
                'entity_id' => (int) $existing->id,
            ];
        }

        return [
            'action' => 'update',
            'entity_type' => 'leave_ledger_entry',
            'entity_id' => (int) $entry->id,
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

            $key = (string) ($normalized['batch_key'] ?? '');
            $sourceRow = (int) $entry['source_row'];

            if ($key === '') {
                continue;
            }

            if (isset($seen[$key])) {
                $errors[$sourceRow] = [
                    'field' => 'leave_type_code',
                    'message' => '导入文件内同一员工和假期类型重复，首次出现在第 '.$seen[$key].' 行。',
                    'code' => 'IMPORT_DUPLICATE_KEY',
                ];

                continue;
            }

            $seen[$key] = $sourceRow;
        }

        return $errors;
    }

    public function orderForCommit(array $entries): array
    {
        usort(
            $entries,
            static fn (array $left, array $right): int => (int) $left['source_row'] <=> (int) $right['source_row'],
        );

        return $entries;
    }
}
