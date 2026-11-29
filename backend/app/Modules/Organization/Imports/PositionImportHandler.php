<?php

declare(strict_types=1);

namespace App\Modules\Organization\Imports;

use App\Modules\Organization\Contracts\OrganizationDirectory;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\Organization\Models\Position;
use App\Modules\Organization\Services\PositionCatalogService;
use App\Modules\Organization\Services\PositionService;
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
 * Organization-owned position importer. Preview resolves department
 * references through the read contract only; commit delegates the write to
 * PositionService, the sole owner of the positions table.
 */
final class PositionImportHandler implements ImportDomainHandler
{
    use ResolvesImportUpdates;
    use ValidatesImportRows;

    public const TYPE = 'positions';

    /**
     * Create-template columns that remain facts of the existing position in
     * update mode. Blank means unchanged; a repeated current value is accepted.
     */
    private const NON_UPDATABLE_FIELDS = [
        'org_unit_code',
        'valid_from',
        'valid_to',
    ];

    public function __construct(
        private readonly OrganizationDirectory $organization,
        private readonly PositionService $positions,
        private readonly PositionCatalogService $catalog,
    ) {}

    public function type(): string
    {
        return self::TYPE;
    }

    public function label(): string
    {
        return '岗位目录';
    }

    public function capability(): string
    {
        return 'org.position.import';
    }

    public function schemaVersion(): string
    {
        return 'v1';
    }

    public function columns(): array
    {
        return [
            ['key' => 'code', 'header' => '岗位编码', 'required' => true, 'type' => 'string', 'description' => '公司内唯一，导入后不可复用。'],
            ['key' => 'title', 'header' => '岗位名称', 'required' => true, 'type' => 'string', 'description' => '岗位业务名称。'],
            ['key' => 'org_unit_code', 'header' => '部门编码', 'required' => false, 'type' => 'string', 'description' => '必须是业务日期有效的部门编码；留空表示公司级岗位。'],
            ['key' => 'grade', 'header' => '职级', 'required' => false, 'type' => 'string', 'description' => '职级目录中的有效编码。'],
            ['key' => 'headcount_limit', 'header' => '编制上限', 'required' => false, 'type' => 'integer', 'description' => '非负整数；留空表示不限制。'],
            ['key' => 'valid_from', 'header' => '生效日期', 'required' => false, 'type' => 'date', 'description' => '格式 YYYY-MM-DD；留空时使用导入业务日期。'],
            ['key' => 'valid_to', 'header' => '失效日期', 'required' => false, 'type' => 'date', 'description' => '格式 YYYY-MM-DD；留空表示长期有效。'],
        ];
    }

    public function normalize(array $row, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            return $this->normalizeUpdate($row, $context);
        }

        $code = $this->requiredString($row, 'code', '岗位编码', 64);
        $title = $this->requiredString($row, 'title', '岗位名称', 160);
        $orgUnitCode = $this->optionalString($row, 'org_unit_code', '部门编码', 64);
        $grade = $this->optionalString($row, 'grade', '职级', 32);
        $headcountLimit = $this->optionalInteger($row, 'headcount_limit', '编制上限', 0);
        $validFrom = $this->optionalDate($row, 'valid_from', '生效日期') ?? $context->businessDate;
        $validTo = $this->optionalDate($row, 'valid_to', '失效日期');

        if ($validTo !== null && $validTo <= $validFrom) {
            throw new ImportRowException('INVALID_DATE_RANGE', 'valid_to', '失效日期必须晚于生效日期。');
        }

        if ($grade !== null) {
            try {
                $this->catalog->assertActiveGrade($grade);
            } catch (ValidationException $exception) {
                throw new ImportRowException('POSITION_GRADE_NOT_FOUND', 'grade', '职级不存在或已停用。');
            }
        }

        $orgUnitId = null;

        if ($orgUnitCode !== null) {
            $orgUnitId = $this->orgUnitIdByCode($orgUnitCode, $context->businessDate);

            if ($orgUnitId === null) {
                throw new ImportRowException('ORG_UNIT_NOT_FOUND', 'org_unit_code', '部门编码不存在或在该业务日期无效。');
            }
        }

        return [
            'code' => $code,
            'title' => $title,
            'org_unit_code' => $orgUnitCode,
            'org_unit_id' => $orgUnitId,
            'grade' => $grade,
            'headcount_limit' => $headcountLimit,
            'valid_from' => $validFrom,
            'valid_to' => $validTo,
        ];
    }

    public function externalKey(array $row): ?string
    {
        $value = trim((string) ($row['code'] ?? ''));

        return $value === '' ? null : $value;
    }

    public function classify(array $normalized, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            $existing = $this->positionForUpdate($normalized);

            if ($existing === null) {
                throw new ImportRowException('POSITION_NOT_FOUND', 'code', '更新模式下岗位编码必须存在。');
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

        $code = (string) $normalized['code'];
        $existing = $this->positionByCode($code, $context->businessDate);

        if ($existing !== null) {
            return [
                'action' => 'skipped',
                'summary' => [
                    'old' => [
                        'id' => (int) $existing->id,
                        'code' => (string) $existing->code,
                        'title' => (string) $existing->title,
                        'org_unit_id' => $existing->org_unit_id !== null ? (int) $existing->org_unit_id : null,
                        'grade' => $existing->grade !== null ? (string) $existing->grade : null,
                        'headcount_limit' => $existing->headcount_limit !== null ? (int) $existing->headcount_limit : null,
                    ],
                    'new' => null,
                ],
                'conflicts' => ['POSITION_CODE_EXISTS'],
            ];
        }

        return [
            'action' => 'new',
            'summary' => [
                'old' => null,
                'new' => [
                    'code' => $code,
                    'title' => (string) $normalized['title'],
                    'org_unit_code' => $normalized['org_unit_code'],
                    'org_unit_id' => $normalized['org_unit_id'],
                    'grade' => $normalized['grade'],
                    'headcount_limit' => $normalized['headcount_limit'],
                    'valid_from' => (string) $normalized['valid_from'],
                    'valid_to' => $normalized['valid_to'],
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

        $code = (string) $normalized['code'];

        if ($this->positionByCode($code, $context->businessDate) !== null) {
            throw new ImportRowException('POSITION_CODE_EXISTS', 'code', '岗位编码已存在，已跳过重复创建。');
        }

        // Revalidate the department reference at execution time; the preview
        // may be up to 24 hours old.
        $orgUnitCode = $normalized['org_unit_code'] !== null ? (string) $normalized['org_unit_code'] : null;
        $orgUnitId = null;

        if ($orgUnitCode !== null) {
            $orgUnitId = $this->orgUnitIdByCode($orgUnitCode, $context->businessDate);

            if ($orgUnitId === null) {
                throw new ImportRowException('ORG_UNIT_NOT_FOUND', 'org_unit_code', '部门编码不存在或在该业务日期无效。');
            }
        }

        // Revalidate the grade reference at execution time as well; the
        // preview may be up to 24 hours old and the grade may be deactivated.
        $grade = $normalized['grade'] !== null ? trim((string) $normalized['grade']) : null;

        if ($grade !== null && $grade !== '') {
            try {
                $this->catalog->assertActiveGrade($grade);
            } catch (ValidationException $exception) {
                throw new ImportRowException('POSITION_GRADE_NOT_FOUND', 'grade', '职级不存在或已停用。');
            }
        }

        try {
            $position = $this->positions->open([
                'code' => $code,
                'title' => (string) $normalized['title'],
                'org_unit_id' => $orgUnitId,
                'grade' => $normalized['grade'],
                'headcount_limit' => $normalized['headcount_limit'],
                'valid_from' => (string) $normalized['valid_from'],
                'valid_to' => $normalized['valid_to'],
            ], $context->principal->userId());
        } catch (ConflictException $exception) {
            $reason = (string) ($exception->details()['reason'] ?? 'POSITION_IMPORT_CONFLICT');

            throw new ImportRowException($reason, 'code', $reason === 'POSITION_CODE_DUPLICATE'
                ? '岗位编码已存在，已跳过重复创建。'
                : '岗位写入冲突，请重新预检后再试。');
        }

        return [
            'action' => 'new',
            'entity_type' => 'position',
            'entity_id' => (int) $position->id,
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

            $code = (string) $normalized['code'];
            $sourceRow = (int) $entry['source_row'];

            if (isset($seen[$code])) {
                $message = '导入文件内岗位编码重复（首次出现在第 '.$seen[$code].' 行）。';

                if ($context->mode === 'update') {
                    $message = '导入文件内业务键重复（第 '.$seen[$code].' 行与第 '.$sourceRow.' 行）。';
                    $errors[$seen[$code]] = [
                        'field' => 'code',
                        'message' => $message,
                        'code' => 'IMPORT_DUPLICATE_KEY',
                    ];
                }

                $errors[$sourceRow] = [
                    'field' => 'code',
                    'message' => $message,
                    ...($context->mode === 'update' ? ['code' => 'IMPORT_DUPLICATE_KEY'] : []),
                ];

                continue;
            }

            $seen[$code] = $sourceRow;
        }

        return $errors;
    }

    public function orderForCommit(array $entries): array
    {
        usort($entries, static fn (array $left, array $right): int => (int) $left['source_row'] <=> (int) $right['source_row']);

        return $entries;
    }

    private function orgUnitIdByCode(string $code, string $on): ?int
    {
        foreach ($this->organization->tree($on) as $unit) {
            if ((string) $unit['code'] === $code) {
                return (int) $unit['id'];
            }
        }

        return null;
    }

    private function positionByCode(string $code, string $on): ?Position
    {
        return Position::query()
            ->where('code', $code)
            ->where('valid_from', '<=', $on)
            ->where('valid_to', '>', $on)
            ->first();
    }

    /**
     * Update mode resolves the business key and compares template columns with
     * the existing row before resolving the three mutable intents. Reads only.
     *
     * @param  array<string, string>  $row
     * @return array<string, mixed>
     */
    private function normalizeUpdate(array $row, ImportContext $context): array
    {
        $code = $this->requiredString($row, 'code', '岗位编码', 64);
        $existing = $this->positionByCode($code, $context->businessDate);

        if ($existing === null) {
            throw new ImportRowException('POSITION_NOT_FOUND', 'code', '更新模式下岗位编码必须存在。');
        }

        $this->assertNonUpdatableColumnsUnchanged($row, $existing);

        $titleIntent = $this->importIntent($row, 'title', true, $context->mode);

        if ($titleIntent->kind === 'value' && mb_strlen((string) $titleIntent->value) > 160) {
            throw new ImportRowException('FIELD_TOO_LONG', 'title', '岗位名称不能超过 160 个字符。');
        }

        $gradeIntent = $this->importIntent($row, 'grade', false, $context->mode);

        if ($gradeIntent->kind === 'value') {
            $this->assertGradeExists((string) $gradeIntent->value);
        }

        $headcountIntent = $this->importIntent($row, 'headcount_limit', false, $context->mode);

        if ($headcountIntent->kind === 'value') {
            $headcount = $this->optionalInteger(
                ['headcount_limit' => (string) $headcountIntent->value],
                'headcount_limit',
                '编制上限',
                0,
            );
            $headcountIntent = ImportUpdateIntent::value((string) $headcount);
        }

        return [
            'code' => $code,
            'position_id' => (int) $existing->id,
            'title_intent' => $titleIntent,
            'grade_intent' => $gradeIntent,
            'headcount_limit_intent' => $headcountIntent,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function commitUpdate(array $normalized, ImportContext $context): array
    {
        $existing = $this->positionForUpdate($normalized);

        if ($existing === null) {
            throw new ImportRowException('POSITION_NOT_FOUND', 'code', '更新模式下岗位编码必须存在。');
        }

        $gradeIntent = $this->intentFrom($normalized['grade_intent'] ?? null);

        // Revalidate at execution time; an active grade from preview may have
        // been deactivated in the meantime. A clear resolves to null and is
        // always catalogue-valid.
        if ($gradeIntent->kind !== 'absent') {
            $this->assertGradeExists($gradeIntent->kind === 'value' ? (string) $gradeIntent->value : null);
        }

        $changes = [];
        $titleIntent = $this->intentFrom($normalized['title_intent'] ?? null);

        if ($titleIntent->kind === 'value' && (string) $existing->title !== $titleIntent->value) {
            $changes['title'] = $titleIntent->value;
        }

        if ($gradeIntent->kind === 'value' && (string) $existing->grade !== $gradeIntent->value) {
            $changes['grade'] = $gradeIntent->value;
        }

        if ($gradeIntent->kind === 'clear' && $existing->grade !== null) {
            $changes['grade'] = null;
        }

        $headcountIntent = $this->intentFrom($normalized['headcount_limit_intent'] ?? null);

        if ($headcountIntent->kind === 'value' && $existing->headcount_limit !== (int) $headcountIntent->value) {
            $changes['headcount_limit'] = (int) $headcountIntent->value;
        }

        if ($headcountIntent->kind === 'clear' && $existing->headcount_limit !== null) {
            $changes['headcount_limit'] = null;
        }

        if ($changes === []) {
            return [
                'action' => 'skipped',
                'entity_type' => 'position',
                'entity_id' => (int) $existing->id,
                'warnings' => ['没有需要更新的字段。'],
            ];
        }

        try {
            // The owning command re-resolves the id from the business key
            // under its row lock, so a tampered normalized position_id cannot
            // redirect this write to a different position.
            $updated = $this->positions->reviseByCode(
                (int) $existing->id,
                (string) $normalized['code'],
                $changes,
                $context->principal->userId(),
            );
        } catch (NotFoundOrForbiddenException) {
            throw new ImportRowException('POSITION_NOT_FOUND', 'code', '更新模式下岗位编码必须存在。');
        }

        return [
            'action' => 'update',
            'entity_type' => 'position',
            'entity_id' => (int) $updated->id,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function positionForUpdate(array $normalized): ?Position
    {
        $positionId = (int) ($normalized['position_id'] ?? 0);
        $code = trim((string) ($normalized['code'] ?? ''));

        if ($positionId <= 0 || $code === '') {
            return null;
        }

        $position = Position::query()->whereKey($positionId)->first();

        // A persisted normalized row is untrusted input. The id must resolve
        // back to the same business key; otherwise fail closed before the
        // owning command's locked re-resolution.
        return $position !== null && (string) $position->code === $code ? $position : null;
    }

    /**
     * A template may carry the current department and validity values. Only a
     * real difference is rejected; blank always means "leave unchanged".
     *
     * @param  array<string, string>  $row
     */
    private function assertNonUpdatableColumnsUnchanged(array $row, Position $existing): void
    {
        $current = [
            'org_unit_code' => $this->orgUnitCode($existing),
            'valid_from' => (string) $existing->valid_from,
            'valid_to' => (string) $existing->valid_to,
        ];

        foreach (self::NON_UPDATABLE_FIELDS as $field) {
            $supplied = trim((string) ($row[$field] ?? ''));

            if ($supplied === '' || $supplied === $current[$field]) {
                continue;
            }

            throw new ImportRowException(
                'IMPORT_FIELD_NOT_UPDATABLE',
                $field,
                '岗位导入更新模式不能修改所属部门、生效日期或失效日期。',
            );
        }
    }

    private function orgUnitCode(Position $position): ?string
    {
        if ($position->org_unit_id === null) {
            return null;
        }

        $code = OrgUnit::query()->whereKey((int) $position->org_unit_id)->value('code');

        return is_string($code) ? $code : null;
    }

    /**
     * @return array<string, mixed>
     */
    private function existingSummary(Position $position): array
    {
        return [
            'id' => (int) $position->id,
            'code' => (string) $position->code,
            'title' => (string) $position->title,
            'org_unit_id' => $position->org_unit_id !== null ? (int) $position->org_unit_id : null,
            'org_unit_code' => $this->orgUnitCode($position),
            'grade' => $position->grade !== null ? (string) $position->grade : null,
            'headcount_limit' => $position->headcount_limit !== null ? (int) $position->headcount_limit : null,
            'valid_from' => (string) $position->valid_from,
            'valid_to' => (string) $position->valid_to,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function intentSummary(array $normalized, Position $existing): array
    {
        $titleIntent = $this->intentFrom($normalized['title_intent'] ?? null);
        $gradeIntent = $this->intentFrom($normalized['grade_intent'] ?? null);
        $headcountIntent = $this->intentFrom($normalized['headcount_limit_intent'] ?? null);

        $title = 'unchanged';

        if ($titleIntent->kind === 'value') {
            $title = (string) $existing->title === $titleIntent->value ? 'unchanged' : $titleIntent->value;
        }

        $grade = 'unchanged';

        if ($gradeIntent->kind === 'value') {
            $grade = $existing->grade !== null && (string) $existing->grade === $gradeIntent->value
                ? 'unchanged'
                : $gradeIntent->value;
        } elseif ($gradeIntent->kind === 'clear') {
            $grade = 'clear';
        }

        $headcount = 'unchanged';

        if ($headcountIntent->kind === 'value') {
            $headcount = $existing->headcount_limit !== null
                && (int) $existing->headcount_limit === (int) $headcountIntent->value
                    ? 'unchanged'
                    : (int) $headcountIntent->value;
        } elseif ($headcountIntent->kind === 'clear') {
            $headcount = 'clear';
        }

        return [
            'title' => $title,
            'grade' => $grade,
            'headcount_limit' => $headcount,
        ];
    }

    private function intentFrom(mixed $intent): ImportUpdateIntent
    {
        if ($intent instanceof ImportUpdateIntent) {
            return $intent;
        }

        // Platform persists normalized rows as JSON and commit hydrates them
        // back as arrays. Resume the immutable value object from kind/value.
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

    private function assertGradeExists(?string $code): void
    {
        try {
            $this->catalog->assertActiveGrade($code);
        } catch (ValidationException $exception) {
            throw new ImportRowException('POSITION_GRADE_NOT_FOUND', 'grade', '职级不存在或已停用。');
        }
    }
}
