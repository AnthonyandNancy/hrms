<?php

declare(strict_types=1);

namespace App\Modules\Organization\Imports;

use App\Modules\Organization\Contracts\OrganizationDirectory;
use App\Modules\Organization\Services\PositionCatalogService;
use App\Modules\Organization\Services\PositionService;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\ValidationException;

/**
 * Organization-owned position importer. Preview resolves department
 * references through the read contract only; commit delegates the write to
 * PositionService, the sole owner of the positions table.
 */
final class PositionImportHandler implements ImportDomainHandler
{
    use ValidatesImportRows;

    public const TYPE = 'positions';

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
                $errors[$sourceRow] = [
                    'field' => 'code',
                    'message' => '导入文件内岗位编码重复（首次出现在第 '.$seen[$code].' 行）。',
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

    private function positionByCode(string $code, string $on): ?\App\Modules\Organization\Models\Position
    {
        return \App\Modules\Organization\Models\Position::query()
            ->where('code', $code)
            ->where('valid_from', '<=', $on)
            ->where('valid_to', '>', $on)
            ->first();
    }
}
