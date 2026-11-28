<?php

declare(strict_types=1);

namespace App\Modules\Time\Imports;

use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Time\Models\PunchRecord;
use App\Modules\Time\Services\BusinessCalendar;
use App\Modules\Time\Services\PunchService;
use DateTimeImmutable;
use DateTimeZone;
use Throwable;

/**
 * Raw attendance punch import. The template is versioned by Time; execution
 * always passes through PunchService so raw evidence, period freezes and
 * idempotency are owned by the Time domain rather than written directly.
 */
final class PunchImportHandler implements ImportDomainHandler
{
    use ValidatesImportRows;

    public const TYPE = 'punches';

    private const SOURCES = ['DEVICE', 'MANUAL', 'IMPORT'];

    private const ACTIVE_STATUSES = ['PROBATION', 'ACTIVE', 'LEAVE'];

    public function __construct(
        private readonly PeopleDirectory $people,
        private readonly PunchService $punches,
        private readonly BusinessCalendar $calendar,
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
                'description' => '公司业务时区下的本地时间，格式 YYYY-MM-DD HH:MM:SS。',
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
        ];
    }

    public function normalize(array $row, ImportContext $context): array
    {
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

    public function classify(array $normalized, ImportContext $context): array
    {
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

            $key = (string) ($normalized['dedup_key'] ?? '');
            $sourceRow = (int) $entry['source_row'];

            if ($key === '') {
                continue;
            }

            if (isset($seen[$key])) {
                $errors[$sourceRow] = [
                    'field' => 'punched_at',
                    'message' => '导入文件内存在重复打卡（同一员工、打卡时间、设备和来源），首次出现在第 '.$seen[$key].' 行。',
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
