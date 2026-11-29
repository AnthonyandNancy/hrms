<?php

declare(strict_types=1);

namespace App\Modules\Time\Imports;

use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Platform\Contracts\Concerns\ResolvesImportUpdates;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Contracts\ImportUpdateIntent;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeaveType;
use App\Modules\Time\Services\LeaveAccountService;
use App\Modules\Time\Services\LeaveLedgerService;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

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
            $original = $this->openingGrant(
                (int) ($normalized['employment_id'] ?? 0),
                (int) ($normalized['leave_type_id'] ?? 0),
            );
            $current = $original !== null
                ? $this->currentOpening($original)
                : null;
            $minutesIntent = $normalized['minutes_intent'] ?? null;
            $effectiveIntent = $normalized['effective_intent'] ?? null;

            if ($current === null) {
                throw new ImportRowException('LEAVE_LEDGER_ENTRY_NOT_FOUND', 'employee_no', '更新模式下假期期初记录必须存在。');
            }

            return [
                'action' => 'update',
                'summary' => [
                    'old' => [
                        'leave_ledger_entry_id' => $current['latest_entry_id'],
                        'opening_minutes' => $current['minutes'],
                        'effective_on' => $current['effective_on'],
                    ],
                    'new' => [
                        'opening_minutes' => $this->intentKind($minutesIntent) === 'value'
                            ? (int) $normalized['minutes']
                            : $current['minutes'],
                        'effective_on' => $this->intentKind($effectiveIntent) === 'value'
                            ? (string) $normalized['effective_on']
                            : $current['effective_on'],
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

        $original = $this->openingGrant((int) $employmentId, (int) $type->id);
        $current = $original !== null ? $this->currentOpening($original) : null;

        if ($original === null || $current === null) {
            throw new ImportRowException('LEAVE_LEDGER_ENTRY_NOT_FOUND', 'employee_no', '更新模式下假期期初记录必须存在。');
        }

        // Later jobs append to the same immutable opening chain. The original
        // source prefix is the business key; the request hash differentiates
        // retries from genuinely later corrections.
        $sourceId = $original['source_prefix'];
        $effectiveIntent = $this->importIntent($row, 'effective_on', true, $context->mode);
        $minutesIntent = $this->importIntent($row, 'opening_minutes', true, $context->mode);

        $minutes = $current['minutes'];
        if ($minutesIntent->kind === 'value') {
            $rawMinutes = (string) $minutesIntent->value;

            if (! preg_match('/^\d+$/', $rawMinutes)) {
                throw new ImportRowException('INVALID_INTEGER', 'opening_minutes', '期初分钟数必须是非负整数。');
            }

            if ((int) $rawMinutes <= 0) {
                throw new ImportRowException('OUT_OF_RANGE', 'opening_minutes', '期初分钟数必须是正整数。');
            }

            $minutes = (int) $rawMinutes;
        }

        $effectiveOn = $current['effective_on'];
        if ($effectiveIntent->kind === 'value') {
            $value = (string) $effectiveIntent->value;
            if (! preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $m) || ! checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
                throw new ImportRowException('INVALID_DATE', 'effective_on', '生效日期必须是有效日期（YYYY-MM-DD）。');
            }
            $effectiveOn = $value;
        }

        if ($minutes === $current['minutes'] && $effectiveOn === $current['effective_on']) {
            return [
                'employee_no' => $employeeNo,
                'employment_id' => (int) $employmentId,
                'leave_type_code' => (string) $type->code,
                'leave_type_id' => (int) $type->id,
                'latest_entry_id' => $current['latest_entry_id'],
                'base_minutes' => $current['minutes'],
                'base_effective_on' => $current['effective_on'],
                'minutes' => $minutes,
                'effective_on' => $effectiveOn,
                'minutes_intent' => $minutesIntent,
                'effective_intent' => $effectiveIntent,
                'batch_key' => $employeeNo.'|'.$typeCode,
                'source_id' => $sourceId,
                'request_hash' => $this->requestHash($current, $minutes, $effectiveOn, $context->jobId),
            ];
        }

        return [
            'employee_no' => $employeeNo,
            'employment_id' => (int) $employmentId,
            'leave_type_code' => (string) $type->code,
            'leave_type_id' => (int) $type->id,
            'latest_entry_id' => $current['latest_entry_id'],
            'base_minutes' => $current['minutes'],
            'base_effective_on' => $current['effective_on'],
            'minutes' => $minutes,
            'effective_on' => $effectiveOn,
            'minutes_intent' => $minutesIntent,
            'effective_intent' => $effectiveIntent,
            'batch_key' => $employeeNo.'|'.$typeCode,
            'source_id' => $sourceId,
            'request_hash' => $this->requestHash($current, $minutes, $effectiveOn, $context->jobId),
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array{action: string, entity_type: string, entity_id: int}
     */
    private function commitUpdate(array $normalized, ImportContext $context): array
    {
        return DB::transaction(function () use ($normalized, $context): array {
            $employmentId = (int) $normalized['employment_id'];
            $leaveTypeId = (int) $normalized['leave_type_id'];
            $original = $this->openingGrant($employmentId, $leaveTypeId);

            if ($original === null) {
                throw new ImportRowException('LEAVE_LEDGER_ENTRY_NOT_FOUND', 'employee_no', '更新模式下假期期初记录必须存在。');
            }

            $current = $this->currentOpening($original, lockForUpdate: true);

            if ($current === null) {
                throw new ImportRowException('LEAVE_LEDGER_ENTRY_NOT_FOUND', 'employee_no', '更新模式下假期期初记录必须存在。');
            }

            if ($current['request_hash'] !== null
                && $current['request_hash'] === (string) $normalized['request_hash']) {
                return [
                    'action' => 'update',
                    'entity_type' => 'leave_ledger_entry',
                    'entity_id' => (int) $current['latest_entry_id'],
                ];
            }

            if ((int) $normalized['latest_entry_id'] !== (int) $current['latest_entry_id']
                || (int) $normalized['base_minutes'] !== (int) $current['minutes']
                || (string) $normalized['base_effective_on'] !== (string) $current['effective_on']) {
                throw new ImportRowException('LEAVE_OPENING_CHANGED', 'opening_minutes', '期初余额已被其他更新修改，请重新预检后再导入。');
            }

            if ($current['minutes'] === (int) $normalized['minutes']
                && $current['effective_on'] === (string) $normalized['effective_on']) {
                return [
                    'action' => 'skipped',
                    'entity_type' => 'leave_ledger_entry',
                    'entity_id' => (int) $current['latest_entry_id'],
                ];
            }

            $this->accounts->ensureAccount($employmentId, $leaveTypeId, $context->businessDate);

            $sourceId = (string) $normalized['source_id'];
            $requestHash = (string) $normalized['request_hash'];

            if ($current['effective_on'] !== (string) $normalized['effective_on']) {
                $this->ledger->reverse(
                    employmentId: $employmentId,
                    leaveTypeId: $leaveTypeId,
                    minutes: -$current['minutes'],
                    businessDate: $context->businessDate,
                    sourceType: 'IMPORT',
                    sourceId: $sourceId.':reverse:'.$requestHash,
                    reason: '期初余额更正：原生效日 '.$current['effective_on'],
                    effectiveOn: $current['effective_on'],
                );

                $entry = $this->ledger->grant(
                    employmentId: $employmentId,
                    leaveTypeId: $leaveTypeId,
                    minutes: (int) $normalized['minutes'],
                    businessDate: $context->businessDate,
                    sourceType: 'IMPORT',
                    sourceId: $sourceId.':replace:'.$requestHash,
                    reason: '期初余额更正',
                    effectiveOn: (string) $normalized['effective_on'],
                );
            } else {
                $entry = $this->ledger->adjust(
                    employmentId: $employmentId,
                    leaveTypeId: $leaveTypeId,
                    minutes: (int) $normalized['minutes'] - $current['minutes'],
                    businessDate: $context->businessDate,
                    sourceType: 'IMPORT',
                    sourceId: $sourceId.':adjust:'.$requestHash,
                    reason: '期初余额更正',
                    effectiveOn: (string) $normalized['effective_on'],
                );
            }

            return [
                'action' => 'update',
                'entity_type' => 'leave_ledger_entry',
                'entity_id' => (int) $entry->id,
            ];
        });
    }

    /**
     * The immutable opening GRANT for this employee and leave type. All later
     * changes are append-only ADJUST/REVERSE/GRANT rows carrying the same
     * import source prefix.
     *
     * @return array{entry: LeaveLedgerEntry, source_prefix: string}|null
     */
    private function openingGrant(int $employmentId, int $leaveTypeId): ?array
    {
        $entry = LeaveLedgerEntry::query()
            ->where('employment_id', $employmentId)
            ->where('leave_type_id', $leaveTypeId)
            ->where('source_type', 'IMPORT')
            ->where('source_id', 'like', 'import:%')
            ->where('account', 'GRANT')
            ->where('source_id', 'not like', 'import:%:replace:%')
            ->orderBy('id')
            ->first();

        if (! $entry instanceof LeaveLedgerEntry) {
            return null;
        }

        $sourceId = (string) $entry->source_id;
        $parts = explode(':', $sourceId);

        if (count($parts) < 4 || $parts[0] !== 'import') {
            return null;
        }

        return [
            'entry' => $entry,
            'source_prefix' => implode(':', array_slice($parts, 0, 4)),
        ];
    }

    /**
     * Resolve the current logical opening from the append-only chain. The
     * latest REPLACE GRANT wins; adjustments since the last replacement are
     * folded into its amount.
     *
     * @param  array{entry: LeaveLedgerEntry, source_prefix: string}  $original
     * @return array{minutes: int, effective_on: string, latest_entry_id: int, request_hash: string|null, request_source_id: string|null}|null
     */
    private function currentOpening(array $original, bool $lockForUpdate = false): ?array
    {
        $query = LeaveLedgerEntry::query()
            ->where('employment_id', (int) $original['entry']->employment_id)
            ->where('leave_type_id', (int) $original['entry']->leave_type_id)
            ->where('source_type', 'IMPORT')
            ->where(function ($query) use ($original): void {
                $query->where('source_id', $original['source_prefix'])
                    ->orWhere('source_id', 'like', $original['source_prefix'].':%');
            })
            ->orderBy('id');

        if ($lockForUpdate) {
            $query->lockForUpdate();
        }

        $entries = $query->get();

        if ($entries->isEmpty()) {
            return null;
        }

        $latestGrant = null;
        $reversesAfterGrant = 0;
        $adjustmentsAfterGrant = 0;
        $latestEntryId = 0;

        foreach ($entries as $entry) {
            $sourceId = (string) $entry->source_id;

            if ($entry->account === 'REVERSE') {
                $reversesAfterGrant += (int) $entry->quantity_minutes;

                continue;
            }

            if ($entry->account === 'GRANT'
                && (str_contains($sourceId, ':replace:') || (int) $entry->id === (int) $original['entry']->id)) {
                $latestGrant = $entry;
                $reversesAfterGrant = 0;
                $adjustmentsAfterGrant = 0;
            } elseif ($entry->account === 'ADJUST') {
                $adjustmentsAfterGrant += (int) $entry->quantity_minutes;
            }

            $latestEntryId = max($latestEntryId, (int) $entry->id);
        }

        if (! $latestGrant instanceof LeaveLedgerEntry) {
            return null;
        }

        $minutes = (int) $latestGrant->quantity_minutes
            + $adjustmentsAfterGrant
            + $reversesAfterGrant;

        if ($minutes <= 0) {
            return null;
        }

        $requestEntry = $entries->last();
        $requestSourceId = null;
        $requestHash = null;

        if (str_contains((string) $requestEntry->source_id, ':reverse:')
            || str_contains((string) $requestEntry->source_id, ':adjust:')
            || str_contains((string) $requestEntry->source_id, ':replace:')) {
            $requestSourceId = preg_replace('/:(reverse|adjust|replace):.*$/', '', (string) $requestEntry->source_id);
            $requestHash = substr((string) $requestEntry->source_id, strrpos((string) $requestEntry->source_id, ':') + 1);
        }

        return [
            'minutes' => $minutes,
            'effective_on' => CarbonImmutable::parse((string) $latestGrant->effective_on)->format('Y-m-d'),
            'latest_entry_id' => $latestEntryId > 0 ? $latestEntryId : (int) $latestGrant->id,
            'request_hash' => $requestHash,
            'request_source_id' => $requestSourceId,
        ];
    }

    /**
     * @param  array{minutes: int, effective_on: string, latest_entry_id: int, request_hash: string|null, request_source_id: string|null}  $current
     */
    private function requestHash(array $current, int $minutes, string $effectiveOn, int $jobId): string
    {
        return substr(hash('sha256', implode('|', [
            $jobId,
            $current['latest_entry_id'],
            $current['minutes'],
            $current['effective_on'],
            $minutes,
            $effectiveOn,
        ])), 0, 32);
    }

    /**
     * Intent objects are value objects in memory but arrays after the platform
     * persists the normalized row; one reader handles both.
     */
    private function intentKind(mixed $intent): string
    {
        if ($intent instanceof ImportUpdateIntent) {
            return $intent->kind;
        }

        return is_array($intent) ? (string) ($intent['kind'] ?? 'absent') : 'absent';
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

            $employeeNo = trim((string) ($normalized['employee_no'] ?? ''));
            $typeCode = strtoupper(trim((string) ($normalized['leave_type_code'] ?? '')));
            $key = $employeeNo.'|'.$typeCode;
            $sourceRow = (int) $entry['source_row'];

            if ($employeeNo === '' || $typeCode === '') {
                continue;
            }

            if (isset($seen[$key])) {
                $message = '导入文件内同一员工和假期类型重复，首次出现在第 '.$seen[$key].' 行。';

                if ($context->mode === 'update') {
                    $message = '导入文件内业务键重复（第 '.$seen[$key].' 行与第 '.$sourceRow.' 行）。';
                    $errors[$seen[$key]] = [
                        'field' => 'leave_type_code',
                        'message' => $message,
                        'code' => 'IMPORT_DUPLICATE_KEY',
                    ];
                }

                $errors[$sourceRow] = [
                    'field' => 'leave_type_code',
                    'message' => $message,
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
