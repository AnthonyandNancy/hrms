<?php

declare(strict_types=1);

namespace App\Modules\Time\Imports;

use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportPreviewKeySanitizer;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Time\Models\AttendanceCorrection;
use App\Modules\Time\Models\PunchRecord;
use App\Modules\Time\Services\AttendanceCalculator;
use App\Modules\Time\Services\AttendanceCorrectionService;
use App\Modules\Time\Services\BusinessCalendar;
use App\Modules\Time\Services\PunchService;
use App\Modules\Time\Services\ShiftWindow;
use App\Shared\Exceptions\ConflictException;
use Carbon\CarbonImmutable;
use DateTimeImmutable;
use DateTimeZone;
use Throwable;

/**
 * Raw attendance punch import. The template is versioned by Time; execution
 * always passes through Time-owned services so raw evidence, period freezes
 * and idempotency are owned by the Time domain rather than written directly.
 *
 * Update mode never edits a punch. The optional `source_key` column carries the
 * original punch raw_payload_hash; `punched_at` carries the corrected time and
 * commit opens a real attendance correction Case.
 */
final class PunchImportHandler implements ImportDomainHandler, ImportPreviewKeySanitizer
{
    use ValidatesImportRows;

    public const TYPE = 'punches';

    private const SOURCES = ['DEVICE', 'MANUAL', 'IMPORT'];

    private const ACTIVE_STATUSES = ['PROBATION', 'ACTIVE', 'LEAVE'];

    public function __construct(
        private readonly PeopleDirectory $people,
        private readonly PunchService $punches,
        private readonly BusinessCalendar $calendar,
        private readonly AttendanceCalculator $attendance,
        private readonly ShiftWindow $windows,
        private readonly AttendanceCorrectionService $corrections,
    ) {}

    public function type(): string
    {
        return self::TYPE;
    }

    public function label(): string
    {
        return '打卡原始记录';
    }

    public function capability(): string
    {
        return 'time.attendance.import';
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
                'key' => 'punched_at',
                'header' => '打卡时间',
                'required' => true,
                'type' => 'datetime',
                'description' => '公司业务时区下的本地时间，格式 YYYY-MM-DD HH:MM:SS；更新模式填写更正后的时间。',
            ],
            [
                'key' => 'device_id',
                'header' => '设备编号',
                'required' => false,
                'type' => 'string',
                'description' => '来源设备编号；手工或导入来源可留空。',
            ],
            [
                'key' => 'source',
                'header' => '来源',
                'required' => false,
                'type' => 'enum',
                'description' => '默认 IMPORT。',
                'dictionary' => self::SOURCES,
            ],
            [
                'key' => 'source_key',
                'header' => '原始打卡键',
                'required' => false,
                'type' => 'string',
                'description' => '仅更新模式使用：原始打卡记录的 raw_payload_hash，用于定位要更正的打卡。',
            ],
            [
                'key' => 'reason',
                'header' => '原因',
                'required' => false,
                'type' => 'string',
                'description' => '仅更新模式使用：补卡申请原因，最多 500 个字符。',
            ],
        ];
    }

    public function normalize(array $row, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            return $this->normalizeUpdate($row, $context);
        }

        $employeeNo = $this->requiredString($row, 'employee_no', '员工编号', 64);
        $localValue = $this->requiredString($row, 'punched_at', '打卡时间');
        $deviceId = $this->optionalString($row, 'device_id', '设备编号', 64);
        $source = $this->optionalEnum($row, 'source', '来源', self::SOURCES) ?? 'IMPORT';

        [$local, $timezone, $offset] = $this->parseLocalDateTime($localValue, 'punched_at', '打卡时间');
        $employmentId = $this->people->employmentIdByEmployeeNo($employeeNo);

        if ($employmentId === null) {
            throw new ImportRowException('EMPLOYEE_NOT_FOUND', 'employee_no', '员工编号不存在，请核对后重新导入。');
        }

        $snapshot = $this->people->employmentSnapshot($employmentId, $local->format('Y-m-d'));

        if ($snapshot === null) {
            throw new ImportRowException('EMPLOYMENT_NOT_ACTIVE', 'employee_no', '该员工在打卡日期没有有效任职，无法导入打卡。');
        }

        if ($snapshot->archived || ! in_array(strtoupper($snapshot->status), self::ACTIVE_STATUSES, true)) {
            throw new ImportRowException('EMPLOYMENT_NOT_ACTIVE', 'employee_no', '该员工已归档、离职或停职，不能导入新的打卡记录。');
        }

        $punchedAtUtc = $local
            ->setTimezone(new DateTimeZone('UTC'))
            ->format('Y-m-d\TH:i:s\Z');

        $dedupKey = $this->dedupKey($employeeNo, $localValue, $deviceId, $source);

        return [
            'employee_no' => $employeeNo,
            'employment_id' => (int) $employmentId,
            'punched_at_local' => $localValue,
            'punched_at_utc' => $punchedAtUtc,
            'timezone' => $timezone,
            'source_local_offset' => $offset,
            'device_id' => $deviceId,
            'source' => $source,
            'dedup_key' => $dedupKey,
            'raw_payload_hash' => hash('sha256', $dedupKey),
        ];
    }

    public function externalKey(array $row): ?string
    {
        $employeeNo = trim((string) ($row['employee_no'] ?? ''));
        $punchedAt = trim((string) ($row['punched_at'] ?? ''));

        if ($employeeNo === '' || $punchedAt === '') {
            return null;
        }

        $deviceId = trim((string) ($row['device_id'] ?? ''));
        $source = strtoupper(trim((string) ($row['source'] ?? ''))) ?: 'IMPORT';

        return $this->dedupKey($employeeNo, $punchedAt, $deviceId !== '' ? $deviceId : null, $source);
    }

    /**
     * Update-mode previews use the immutable source key rather than a derived
     * corrected-time key. Create-mode external keys are unchanged.
     */
    public function previewExternalKey(array $row, ImportContext $context): ?string
    {
        if ($context->mode === 'update') {
            $sourceKey = trim((string) ($row['source_key'] ?? ''));

            return $sourceKey !== '' ? $sourceKey : null;
        }

        return $this->externalKey($row);
    }

    public function classify(array $normalized, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            $existing = $this->punchForUpdate($normalized);

            return [
                'action' => 'update',
                'summary' => [
                    'old' => [
                        'punch_record_id' => (int) $existing->id,
                        'employee_no' => (string) $normalized['employee_no'],
                        'punched_at' => $existing->punched_at_utc
                            ->setTimezone(new DateTimeZone((string) $normalized['timezone']))
                            ->format('Y-m-d H:i:s'),
                        'source' => (string) $existing->source,
                        'device_id' => $existing->device_id !== null ? (string) $existing->device_id : null,
                    ],
                    'new' => [
                        'punched_at' => (string) $normalized['punched_at_local'],
                        'punched_at_utc' => (string) $normalized['punched_at_utc'],
                        'correction_request' => true,
                    ],
                ],
                'conflicts' => [],
            ];
        }

        $existing = PunchRecord::query()
            ->where('employment_id', (int) $normalized['employment_id'])
            ->where('raw_payload_hash', (string) $normalized['raw_payload_hash'])
            ->first();

        if ($existing !== null) {
            return [
                'action' => 'skipped',
                'summary' => [
                    'old' => ['punch_record_id' => (int) $existing->id],
                    'new' => null,
                ],
                'conflicts' => ['DUPLICATE_PUNCH'],
            ];
        }

        return [
            'action' => 'new',
            'summary' => [
                'old' => null,
                'new' => [
                    'employee_no' => (string) $normalized['employee_no'],
                    'punched_at' => (string) $normalized['punched_at_local'],
                    'punched_at_utc' => (string) $normalized['punched_at_utc'],
                    'source' => (string) $normalized['source'],
                    'device_id' => $normalized['device_id'] !== null ? (string) $normalized['device_id'] : null,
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
        $this->assertEmploymentStillActive(
            $employmentId,
            (string) $normalized['punched_at_local'],
            (string) $normalized['employee_no'],
        );

        $records = $this->punches->import($employmentId, [[
            'punched_at_utc' => (string) $normalized['punched_at_utc'],
            'source' => (string) $normalized['source'],
            'device_id' => $normalized['device_id'] !== null ? (string) $normalized['device_id'] : null,
            'source_local_offset' => (string) $normalized['source_local_offset'],
            'raw_payload_hash' => (string) $normalized['raw_payload_hash'],
        ]]);

        $record = $records[0] ?? null;

        if ($record === null) {
            throw new ImportRowException('PUNCH_IMPORT_FAILED', 'punched_at', '打卡记录未能写入，请重试或联系管理员。');
        }

        return [
            'action' => 'new',
            'entity_type' => 'punch_record',
            'entity_id' => (int) $record->id,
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

            $sourceRow = (int) $entry['source_row'];
            $key = $context->mode === 'update'
                ? trim((string) ($normalized['source_key'] ?? ''))
                : (string) ($normalized['dedup_key'] ?? '');

            if ($key === '') {
                continue;
            }

            $key = $context->mode === 'update' ? 'update|'.$key : 'create|'.$key;

            if (isset($seen[$key])) {
                $message = $context->mode === 'update'
                    ? '导入文件内同一原始打卡键重复，首次出现在第 '.$seen[$key].' 行。'
                    : '导入文件内存在重复打卡（同一员工、打卡时间、设备和来源），首次出现在第 '.$seen[$key].' 行。';

                if ($context->mode === 'update') {
                    $message = '导入文件内业务键重复（第 '.$seen[$key].' 行与第 '.$sourceRow.' 行）。';
                    $errors[$seen[$key]] = [
                        'field' => 'source_key',
                        'message' => $message,
                        'code' => 'IMPORT_DUPLICATE_KEY',
                    ];
                }

                $errors[$sourceRow] = [
                    'field' => $context->mode === 'update' ? 'source_key' : 'punched_at',
                    'message' => $message,
                    ...($context->mode === 'update' ? ['code' => 'IMPORT_DUPLICATE_KEY'] : []),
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

    /**
     * Resolve the immutable punch and the mutable corrected-time intent. The
     * source key is the only identity input; device/source may repeat current
     * values but cannot retarget or rewrite the raw evidence.
     *
     * @param  array<string, string>  $row
     * @return array<string, mixed>
     */
    private function normalizeUpdate(array $row, ImportContext $context): array
    {
        $employeeNo = $this->requiredString($row, 'employee_no', '员工编号', 64);
        $sourceKey = trim((string) ($row['source_key'] ?? ''));

        if ($sourceKey === '') {
            throw new ImportRowException('IMPORT_SOURCE_KEY_REQUIRED', 'source_key', '更新模式下原始打卡键为必填项。');
        }

        $localValue = $this->requiredString($row, 'punched_at', '打卡时间');
        $deviceId = $this->optionalString($row, 'device_id', '设备编号', 64);
        $source = $this->optionalEnum($row, 'source', '来源', self::SOURCES);
        $reason = $this->optionalString($row, 'reason', '原因', 500) ?? '导入更正打卡时间';

        [$local, $timezone, $offset] = $this->parseLocalDateTime($localValue, 'punched_at', '打卡时间');
        $employmentId = $this->people->employmentIdByEmployeeNo($employeeNo);

        if ($employmentId === null) {
            throw new ImportRowException('EMPLOYEE_NOT_FOUND', 'employee_no', '员工编号不存在，请核对后重新导入。');
        }

        $existing = $this->punchForSource($sourceKey, $employmentId);

        if ($deviceId !== null && $deviceId !== (string) $existing->device_id) {
            throw new ImportRowException('IMPORT_FIELD_NOT_UPDATABLE', 'device_id', '打卡导入更新模式不能修改设备编号。');
        }

        if ($source !== null && $source !== (string) $existing->source) {
            throw new ImportRowException('IMPORT_FIELD_NOT_UPDATABLE', 'source', '打卡导入更新模式不能修改来源。');
        }

        $snapshot = $this->people->employmentSnapshot($employmentId, $local->format('Y-m-d'));

        if ($snapshot === null || $snapshot->archived || ! in_array(strtoupper($snapshot->status), self::ACTIVE_STATUSES, true)) {
            throw new ImportRowException('EMPLOYMENT_NOT_ACTIVE', 'employee_no', '该员工在更正后的打卡日期没有有效任职，无法发起补卡。');
        }

        $punchedAtUtc = $local
            ->setTimezone(new DateTimeZone('UTC'))
            ->format('Y-m-d\TH:i:s\Z');
        $businessDate = $this->businessDateFor($existing, $timezone);
        $marker = $this->correctionMarker($context->jobId, $existing, $sourceKey);

        return [
            'employee_no' => $employeeNo,
            'employment_id' => $employmentId,
            'punch_record_id' => (int) $existing->id,
            'source_key' => $sourceKey,
            'punched_at_local' => $localValue,
            'punched_at_utc' => $punchedAtUtc,
            'timezone' => $timezone,
            'source_local_offset' => $offset,
            'device_id' => $existing->device_id !== null ? (string) $existing->device_id : null,
            'source' => (string) $existing->source,
            'business_date' => $businessDate,
            'reason' => $reason,
            'correction_marker' => $marker,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function commitUpdate(array $normalized, ImportContext $context): array
    {
        $existing = $this->punchForUpdate($normalized);
        $this->assertEmploymentStillActive(
            (int) $existing->employment_id,
            (string) $normalized['punched_at_local'],
            (string) $normalized['employee_no'],
        );
        $marker = (string) $normalized['correction_marker'];

        $replayed = AttendanceCorrection::query()
            ->where('employment_id', (int) $existing->employment_id)
            ->where('business_date', (string) $normalized['business_date'])
            ->where('reason', 'like', '%'.$marker.'%')
            ->first();

        if ($replayed !== null) {
            return [
                'action' => 'update',
                'entity_type' => 'attendance_correction',
                'entity_id' => (int) $replayed->id,
            ];
        }

        $corrected = $this->correctedPunches(
            $existing,
            (string) $normalized['business_date'],
            (string) $normalized['punched_at_utc'],
            (string) $normalized['timezone'],
        );
        $reason = $this->correctionReason((string) $normalized['reason'], $marker, (int) $existing->id);

        try {
            $correction = $this->corrections->request(
                employmentId: (int) $existing->employment_id,
                businessDate: (string) $normalized['business_date'],
                requestedBy: $context->principal->userId(),
                reason: $reason,
                correctedPunches: $corrected,
            );
        } catch (ConflictException $exception) {
            $reasonCode = (string) ($exception->details()['reason'] ?? 'PUNCH_CORRECTION_CONFLICT');

            throw new ImportRowException(
                $reasonCode === 'CORRECTION_ALREADY_PENDING' ? 'PUNCH_CORRECTION_PENDING' : $reasonCode,
                'punched_at',
                $reasonCode === 'CORRECTION_ALREADY_PENDING'
                    ? '该员工当天已有待审批的补卡申请，请先处理后再导入。'
                    : '补卡申请未能创建，请稍后重试。',
            );
        }

        return [
            'action' => 'update',
            'entity_type' => 'attendance_correction',
            'entity_id' => (int) $correction->id,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function punchForUpdate(array $normalized): PunchRecord
    {
        $sourceKey = (string) ($normalized['source_key'] ?? '');
        $employmentId = (int) ($normalized['employment_id'] ?? 0);
        $existing = $this->punchForSource($sourceKey, $employmentId);

        if ((int) ($normalized['punch_record_id'] ?? 0) !== (int) $existing->id) {
            throw new ImportRowException('PUNCH_NOT_FOUND', 'punched_at', '更新模式下原始打卡记录必须存在。');
        }

        return $existing;
    }

    /**
     * Resolve the immutable punch for the supplied employee. The source key is
     * globally derived but the table uniqueness is per employment, so the same
     * opaque key may exist for two employments. A key that exists only on a
     * different employment is an attempted employee change, not a missing row.
     */
    private function punchForSource(string $sourceKey, int $employmentId): PunchRecord
    {
        if ($sourceKey === '') {
            throw new ImportRowException('PUNCH_NOT_FOUND', 'punched_at', '更新模式下原始打卡记录必须存在。');
        }

        $records = PunchRecord::query()
            ->where('raw_payload_hash', $sourceKey)
            ->limit(3)
            ->get();

        if ($records->isEmpty()) {
            throw new ImportRowException('PUNCH_NOT_FOUND', 'punched_at', '更新模式下原始打卡记录必须存在。');
        }

        $existing = $records
            ->first(static fn (PunchRecord $record): bool => (int) $record->employment_id === $employmentId);

        if (! $existing instanceof PunchRecord) {
            throw new ImportRowException('IMPORT_FIELD_NOT_UPDATABLE', 'employee_no', '打卡导入更新模式不能修改员工编号。');
        }

        return $existing;
    }

    /**
     * The correction applies to the original punch's business day. Shift
     * windows own overnight punches; without a shift the local date is used.
     */
    private function businessDateFor(PunchRecord $punch, string $timezone): string
    {
        $localDate = $punch->punched_at_utc
            ->setTimezone(new DateTimeZone($timezone))
            ->format('Y-m-d');
        $previousDate = CarbonImmutable::parse($localDate, $timezone)->subDay()->format('Y-m-d');

        foreach ([$previousDate, $localDate] as $candidate) {
            $shift = $this->attendance->shiftAssignment((int) $punch->employment_id, $candidate);

            if ($shift === null) {
                continue;
            }

            $belongs = $this->windows->businessDate(
                $timezone,
                (string) $shift->start_local_time,
                (string) $shift->end_local_time,
                (bool) $shift->crosses_midnight,
                $punch->punched_at_utc->toIso8601ZuluString(),
            );

            if ($belongs === $candidate) {
                return $candidate;
            }
        }

        return $localDate;
    }

    /**
     * Build the complete corrected punch set for the business day so applying
     * the correction never drops other raw punches from that day.
     *
     * @return list<string>
     */
    private function correctedPunches(
        PunchRecord $target,
        string $businessDate,
        string $correctedUtc,
        string $timezone,
    ): array {
        $employmentId = (int) $target->employment_id;
        $shift = $this->attendance->shiftAssignment($employmentId, $businessDate);
        $center = CarbonImmutable::parse($businessDate.' 12:00:00', $timezone);
        $from = $center->subDays(2)->utc();
        $to = $center->addDays(2)->utc();

        $raw = PunchRecord::query()
            ->where('employment_id', $employmentId)
            ->where('punched_at_utc', '>=', $from)
            ->where('punched_at_utc', '<', $to)
            ->orderBy('punched_at_utc')
            ->orderBy('id')
            ->get();

        $values = [];

        foreach ($raw as $punch) {
            if ($shift !== null) {
                $belongs = $this->windows->businessDate(
                    $timezone,
                    (string) $shift->start_local_time,
                    (string) $shift->end_local_time,
                    (bool) $shift->crosses_midnight,
                    $punch->punched_at_utc->toIso8601ZuluString(),
                );
            } else {
                $belongs = $punch->punched_at_utc->setTimezone(new DateTimeZone($timezone))->format('Y-m-d');
            }

            if ($belongs !== $businessDate) {
                continue;
            }

            $values[] = (int) $punch->id === (int) $target->id
                ? $correctedUtc
                : $punch->punched_at_utc->toIso8601ZuluString();
        }

        if (! in_array($correctedUtc, $values, true)) {
            $values[] = $correctedUtc;
        }

        $values = array_values(array_unique($values));
        sort($values);

        return $values;
    }

    private function correctionMarker(int $jobId, PunchRecord $punch, string $sourceKey): string
    {
        return '[import-correction:'.$jobId.':'.(int) $punch->id.':'.$sourceKey.']';
    }

    private function correctionReason(string $reason, string $marker, int $punchId): string
    {
        $suffix = ' 原始打卡 #'.$punchId.' '.$marker;
        $available = max(1, 500 - mb_strlen($suffix));

        return mb_substr(trim($reason), 0, $available).$suffix;
    }

    /**
     * @return array{0: DateTimeImmutable, 1: string, 2: string}
     */
    private function parseLocalDateTime(string $value, string $field, string $label): array
    {
        if (! preg_match('/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/', $value, $matches)
            || ! checkdate((int) $matches[2], (int) $matches[3], (int) $matches[1])
            || (int) $matches[4] > 23
            || (int) $matches[5] > 59
            || (int) $matches[6] > 59) {
            throw new ImportRowException('INVALID_DATETIME', $field, "{$label}必须是有效的本地时间（YYYY-MM-DD HH:MM:SS）。");
        }

        $timezone = $this->calendar->timezone()
            ?? (string) config('hrms.default_timezone', 'Asia/Shanghai');

        try {
            $zone = new DateTimeZone($timezone);
        } catch (Throwable) {
            throw new ImportRowException('INVALID_TIMEZONE', $field, '公司业务时区配置无效，无法转换打卡时间。');
        }

        $local = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $value, $zone);

        if (! $local instanceof DateTimeImmutable || $local->format('Y-m-d H:i:s') !== $value) {
            throw new ImportRowException('INVALID_DATETIME', $field, "{$label}必须是有效的本地时间（YYYY-MM-DD HH:MM:SS）。");
        }

        $offset = $local->format('P');

        return [$local, $timezone, $offset];
    }

    private function assertEmploymentStillActive(int $employmentId, string $localValue, string $employeeNo): void
    {
        $date = substr($localValue, 0, 10);
        $snapshot = $this->people->employmentSnapshot($employmentId, $date);

        if ($snapshot === null
            || $snapshot->archived
            || ! in_array(strtoupper($snapshot->status), self::ACTIVE_STATUSES, true)
            || $snapshot->employeeNo !== $employeeNo) {
            throw new ImportRowException('EMPLOYMENT_NOT_ACTIVE', 'employee_no', '员工任职状态已变化，不能导入该打卡记录。');
        }
    }

    private function dedupKey(string $employeeNo, string $localValue, ?string $deviceId, string $source): string
    {
        return implode('|', [
            trim($employeeNo),
            trim($localValue),
            trim((string) $deviceId),
            strtoupper(trim($source)),
        ]);
    }
}
