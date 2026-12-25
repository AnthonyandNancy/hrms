<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Organization\Imports\DepartmentImportHandler;
use App\Modules\Organization\Imports\PositionImportHandler;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\Organization\Models\PositionGrade;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportRowException;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

/**
 * V2.5 Step 6: the Organization-owned import handlers. Preview must be
 * write-free, same-file departments must be ordered safely, and commit must
 * go through OrgUnitService/PositionService rather than raw table writes.
 */
final class OrganizationImportHandlersTest extends PeopleTestCase
{
    public function test_department_template_metadata_is_backend_owned(): void
    {
        $handler = $this->departmentHandler();

        $this->assertSame('departments', $handler->type());
        $this->assertSame('v1', $handler->schemaVersion());
        $this->assertSame('org.unit.import', $handler->capability());
        $this->assertSame(
            [
                ['code', '部门编码', true, 'string'],
                ['name', '部门名称', true, 'string'],
                ['parent_code', '上级部门编码', false, 'string'],
                ['type', '部门类型', true, 'enum'],
                ['valid_from', '生效日期', true, 'date'],
                ['valid_to', '失效日期', false, 'date'],
                ['manager_employee_no', '负责人员工编号', false, 'string'],
            ],
            array_map(
                static fn (array $column): array => [
                    $column['key'],
                    $column['header'],
                    $column['required'],
                    $column['type'],
                ],
                $handler->columns(),
            ),
        );
        $this->assertSame(
            ['COMPANY', 'DIVISION', 'DEPARTMENT', 'TEAM', 'COST_CENTER', 'SHARED_SERVICE'],
            $handler->columns()[3]['dictionary'] ?? [],
        );
    }

    public function test_position_template_metadata_is_backend_owned(): void
    {
        $handler = $this->positionHandler();

        $this->assertSame('positions', $handler->type());
        $this->assertSame('v1', $handler->schemaVersion());
        $this->assertSame('org.position.import', $handler->capability());
        $this->assertSame(
            [
                ['code', '岗位编码', true, 'string'],
                ['title', '岗位名称', true, 'string'],
                ['org_unit_code', '部门编码', false, 'string'],
                ['grade', '职级', false, 'string'],
                ['headcount_limit', '编制上限', false, 'integer'],
                ['valid_from', '生效日期', false, 'date'],
                ['valid_to', '失效日期', false, 'date'],
            ],
            array_map(
                static fn (array $column): array => [
                    $column['key'],
                    $column['header'],
                    $column['required'],
                    $column['type'],
                ],
                $handler->columns(),
            ),
        );
    }

    public function test_position_normalize_rejects_an_unknown_grade_without_writes(): void
    {
        $before = $this->businessCounts();

        try {
            $this->normalizePosition(['grade' => 'NO-SUCH-GRADE']);
            $this->fail('An unknown grade must be rejected during preview.');
        } catch (ImportRowException $exception) {
            $this->assertSame('POSITION_GRADE_NOT_FOUND', $exception->errorCode);
            $this->assertSame('grade', $exception->field);
            $this->assertSame('职级不存在或已停用。', $exception->getMessage());
        }

        $this->assertSame($before, $this->businessCounts(), 'A rejected grade must not write business tables.');
    }

    public function test_position_normalize_rejects_an_inactive_grade_without_writes(): void
    {
        $this->createGrade('P-INACTIVE', active: false);
        $before = $this->businessCounts();

        try {
            $this->normalizePosition(['grade' => 'P-INACTIVE']);
            $this->fail('An inactive grade must be rejected during preview.');
        } catch (ImportRowException $exception) {
            $this->assertSame('POSITION_GRADE_NOT_FOUND', $exception->errorCode);
            $this->assertSame('grade', $exception->field);
            $this->assertSame('职级不存在或已停用。', $exception->getMessage());
        }

        $this->assertSame($before, $this->businessCounts(), 'A rejected grade must not write business tables.');
    }

    public function test_position_normalize_accepts_an_active_grade_without_writes(): void
    {
        $this->createGrade('P-ACTIVE');
        $before = $this->businessCounts();

        $normalized = $this->normalizePosition(['grade' => 'P-ACTIVE']);

        $this->assertSame('P-ACTIVE', $normalized['grade']);
        $this->assertSame($before, $this->businessCounts(), 'Successful grade validation must not write business tables.');
    }

    public function test_position_commit_rejects_a_grade_deactivated_after_preview_without_partial_write(): void
    {
        $this->createGrade('P-TOCTOU');
        $context = $this->context();

        $normalized = $this->normalizePosition([
            'code' => 'IMPORT-TOCTOU-POSITION',
            'grade' => 'P-TOCTOU',
        ]);

        $grade = PositionGrade::query()->where('code', 'P-TOCTOU')->firstOrFail();
        $grade->forceFill(['active' => false])->save();

        $before = $this->businessCounts();
        $exception = null;

        try {
            $this->positionHandler()->commit($normalized, $context);
        } catch (ImportRowException $exception) {
            // Expected once commit revalidates the grade reference.
        }

        $this->assertSame($before, $this->businessCounts(), 'A rejected commit must not write a partial position.');
        $this->assertNotNull($exception, 'Commit must revalidate a grade deactivated after preview.');
        $this->assertSame('POSITION_GRADE_NOT_FOUND', $exception->errorCode);
        $this->assertSame('grade', $exception->field);
        $this->assertSame('职级不存在或已停用。', $exception->getMessage());
        $this->assertDatabaseMissing('positions', ['code' => 'IMPORT-TOCTOU-POSITION']);
    }

    public function test_position_commit_rejects_an_org_unit_that_is_not_active_on_the_position_start_without_writes(): void
    {
        $this->scenario()->orgUnit(
            'IMPORT-EXPIRING-ORG',
            null,
            'Expiring Organization',
            'DEPARTMENT',
            '2026-01-01',
            '2026-12-31',
        );
        $context = $this->context();

        $normalized = $this->positionHandler()->normalize([
            'code' => 'IMPORT-EXPIRED-ORG-POSITION',
            'title' => 'Expired Org Position',
            'org_unit_code' => 'IMPORT-EXPIRING-ORG',
            'grade' => '',
            'headcount_limit' => '',
            'valid_from' => '2027-01-01',
            'valid_to' => '',
        ], $context);

        $before = $this->businessCounts();
        $exception = null;

        try {
            $this->positionHandler()->commit($normalized, $context);
        } catch (\App\Shared\Exceptions\ValidationException $exception) {
            // Expected once the owning service validates the org at commit time.
        }

        $this->assertSame($before, $this->businessCounts(), 'A rejected commit must not write a partial position.');
        $this->assertNotNull($exception, 'Commit must revalidate the department at the position start date.');
        $this->assertSame('ORG_UNIT_NOT_ACTIVE', $exception->details()['reason'] ?? null);
        $this->assertArrayHasKey('org_unit_id', (array) ($exception->details()['fields'] ?? []));
        $this->assertDatabaseMissing('positions', ['code' => 'IMPORT-EXPIRED-ORG-POSITION']);
    }

    public function test_normalize_and_classify_perform_zero_business_writes(): void
    {
        $this->createGrade('P5');
        $unit = $this->scenario()->orgUnit('IMPORT-EXISTING-ORG', null, '已有部门');
        $person = $this->scenario()->person(['legal_name' => '合成负责人']);
        $this->scenario()->employment($person, 'MGR-0001');

        $context = $this->context();
        $before = $this->businessCounts();

        $department = $this->departmentHandler()->normalize([
            'code' => 'IMPORT-NEW-DEPT',
            'name' => '导入新部门',
            'parent_code' => '',
            'type' => 'DEPARTMENT',
            'valid_from' => '2026-12-01',
            'valid_to' => '',
            'manager_employee_no' => 'MGR-0001',
        ], $context);

        $this->assertSame('DEPARTMENT', $department['type']);
        $this->assertSame('MGR-0001', $department['manager_employee_no']);

        $position = $this->positionHandler()->normalize([
            'code' => 'IMPORT-NEW-POSITION',
            'title' => '导入新岗位',
            'org_unit_code' => 'IMPORT-EXISTING-ORG',
            'grade' => 'P5',
            'headcount_limit' => '3',
            'valid_from' => '2026-12-01',
            'valid_to' => '',
        ], $context);

        $this->assertSame((int) $unit->id, $position['org_unit_id']);
        $this->assertSame(3, $position['headcount_limit']);

        $departmentPreview = $this->departmentHandler()->classify($department, $context);
        $positionPreview = $this->positionHandler()->classify($position, $context);

        $this->assertSame('new', $departmentPreview['action']);
        $this->assertSame('new', $positionPreview['action']);
        $this->assertSame($before, $this->businessCounts(), 'normalize()/classify() must not write business tables.');
    }

    public function test_same_file_departments_validate_and_commit_parent_before_child(): void
    {
        $context = $this->context();
        $childRow = [
            'code' => 'IMPORT-CHILD',
            'name' => '导入子部门',
            'parent_code' => 'IMPORT-PARENT',
            'type' => 'TEAM',
            'valid_from' => '2026-12-01',
            'valid_to' => '',
            'manager_employee_no' => '',
        ];
        $parentRow = [
            'code' => 'IMPORT-PARENT',
            'name' => '导入父部门',
            'parent_code' => '',
            'type' => 'DIVISION',
            'valid_from' => '2026-12-01',
            'valid_to' => '',
            'manager_employee_no' => '',
        ];

        $child = $this->departmentHandler()->normalize($childRow, $context);
        $parent = $this->departmentHandler()->normalize($parentRow, $context);

        $this->assertNull($child['parent_id'], 'A same-file parent remains unresolved during normalize().');
        $this->assertSame('IMPORT-PARENT', $child['parent_code']);

        $entries = [
            ['source_row' => 2, 'normalized' => $child, 'error' => null],
            ['source_row' => 3, 'normalized' => $parent, 'error' => null],
        ];

        $this->assertSame([], $this->departmentHandler()->validateBatch($entries, $context));
        $ordered = $this->departmentHandler()->orderForCommit($entries);

        $this->assertSame([3, 2], array_column($ordered, 'source_row'));

        foreach ($ordered as $entry) {
            $this->assertSame('new', $this->departmentHandler()->commit($entry['normalized'], $context)['action']);
        }

        $parentId = (int) OrgUnit::query()->where('code', 'IMPORT-PARENT')->value('id');
        $this->assertDatabaseHas('org_units', [
            'code' => 'IMPORT-CHILD',
            'parent_id' => $parentId,
        ]);
        $this->assertDatabaseHas('org_unit_closure', [
            'ancestor_id' => $parentId,
            'depth' => 1,
        ]);
    }

    public function test_missing_same_file_parent_and_cycles_are_batch_errors(): void
    {
        $context = $this->context();
        $normalize = fn (string $code, string $parent): array => $this->departmentHandler()->normalize([
            'code' => $code,
            'name' => '合成'.$code,
            'parent_code' => $parent,
            'type' => 'DEPARTMENT',
            'valid_from' => '2026-12-01',
            'valid_to' => '',
            'manager_employee_no' => '',
        ], $context);

        $missingParent = $normalize('ORPHAN-DEPT', 'NOT-IN-FILE');
        $missingErrors = $this->departmentHandler()->validateBatch([
            ['source_row' => 1, 'normalized' => $missingParent, 'error' => null],
        ], $context);
        $this->assertArrayHasKey(1, $missingErrors);
        $this->assertSame('parent_code', $missingErrors[1]['field']);
        $this->assertStringContainsString('上级部门编码不存在', $missingErrors[1]['message']);

        $cycleErrors = $this->departmentHandler()->validateBatch([
            ['source_row' => 1, 'normalized' => $normalize('CYCLE-A', 'CYCLE-B'), 'error' => null],
            ['source_row' => 2, 'normalized' => $normalize('CYCLE-B', 'CYCLE-A'), 'error' => null],
        ], $context);

        $this->assertArrayHasKey(1, $cycleErrors);
        $this->assertArrayHasKey(2, $cycleErrors);
        $this->assertStringContainsString('循环', $cycleErrors[1]['message']);
        $this->assertStringContainsString('循环', $cycleErrors[2]['message']);
    }

    public function test_existing_codes_are_skipped_in_preview(): void
    {
        $unit = $this->scenario()->orgUnit('IMPORT-DUPLICATE-DEPT', null, '重复部门');
        $position = $this->scenario()->position($unit, 'IMPORT-DUPLICATE-POSITION');

        $context = $this->context();
        $before = $this->businessCounts();

        $department = $this->departmentHandler()->normalize([
            'code' => 'IMPORT-DUPLICATE-DEPT',
            'name' => '重复部门',
            'parent_code' => '',
            'type' => 'DEPARTMENT',
            'valid_from' => '2026-12-01',
            'valid_to' => '',
            'manager_employee_no' => '',
        ], $context);
        $positionRow = $this->positionHandler()->normalize([
            'code' => 'IMPORT-DUPLICATE-POSITION',
            'title' => '重复岗位',
            'org_unit_code' => 'IMPORT-DUPLICATE-DEPT',
            'grade' => '',
            'headcount_limit' => '',
            'valid_from' => '2026-12-01',
            'valid_to' => '',
        ], $context);

        $departmentPreview = $this->departmentHandler()->classify($department, $context);
        $positionPreview = $this->positionHandler()->classify($positionRow, $context);

        $this->assertSame('skipped', $departmentPreview['action']);
        $this->assertSame(['ORG_UNIT_CODE_EXISTS'], $departmentPreview['conflicts']);
        $this->assertSame((int) $unit->id, $departmentPreview['summary']['old']['id']);
        $this->assertSame('skipped', $positionPreview['action']);
        $this->assertSame(['POSITION_CODE_EXISTS'], $positionPreview['conflicts']);
        $this->assertSame((int) $position->id, $positionPreview['summary']['old']['id']);
        $this->assertSame($before, $this->businessCounts());
    }

    public function test_real_commit_creates_departments_and_positions_through_owning_services(): void
    {
        $this->createGrade('P6');
        $context = $this->context();
        $person = $this->scenario()->person(['legal_name' => '合成组织负责人']);
        $employment = $this->scenario()->employment($person, 'ORG-MGR-0001');

        $department = $this->departmentHandler()->normalize([
            'code' => 'SERVICE-DEPT-001',
            'name' => '服务写入部门',
            'parent_code' => '',
            'type' => 'DEPARTMENT',
            'valid_from' => '2026-12-01',
            'valid_to' => '',
            'manager_employee_no' => 'ORG-MGR-0001',
        ], $context);

        $departmentResult = $this->departmentHandler()->commit($department, $context);
        $this->assertSame('new', $departmentResult['action']);
        $this->assertSame('org_unit', $departmentResult['entity_type']);
        $this->assertDatabaseHas('org_units', [
            'id' => $departmentResult['entity_id'],
            'code' => 'SERVICE-DEPT-001',
            'manager_employment_id' => (int) $employment->id,
            'valid_from' => '2026-12-01',
        ]);

        $position = $this->positionHandler()->normalize([
            'code' => 'SERVICE-POS-001',
            'title' => '服务写入岗位',
            'org_unit_code' => 'SERVICE-DEPT-001',
            'grade' => 'P6',
            'headcount_limit' => '4',
            'valid_from' => '',
            'valid_to' => '',
        ], $context);

        $positionResult = $this->positionHandler()->commit($position, $context);
        $this->assertSame('new', $positionResult['action']);
        $this->assertSame('position', $positionResult['entity_type']);
        $this->assertDatabaseHas('positions', [
            'id' => $positionResult['entity_id'],
            'code' => 'SERVICE-POS-001',
            'org_unit_id' => $departmentResult['entity_id'],
            'title' => '服务写入岗位',
            'grade' => 'P6',
            'headcount_limit' => 4,
            'valid_from' => '2026-12-01',
        ]);
    }

    public function test_handlers_have_no_raw_table_or_offline_migration_write_path(): void
    {
        foreach ([
            base_path('app/Modules/Organization/Imports/DepartmentImportHandler.php'),
            base_path('app/Modules/Organization/Imports/PositionImportHandler.php'),
        ] as $path) {
            $source = (string) file_get_contents($path);

            $this->assertStringNotContainsString('DB::', $source);
            $this->assertStringNotContainsString('DatabaseMigrationTarget', $source);
            $this->assertStringNotContainsString('migrate:domain', $source);
        }
    }

    private function departmentHandler(): DepartmentImportHandler
    {
        // Instantiate directly: a separate in-progress import provider outside
        // this task's ownership can currently prevent global provider boot.
        return new DepartmentImportHandler(
            app(\App\Modules\Organization\Contracts\OrganizationDirectory::class),
            app(\App\Modules\People\Contracts\PeopleDirectory::class),
            app(\App\Modules\Organization\Services\OrgUnitService::class),
        );
    }

    private function positionHandler(): PositionImportHandler
    {
        return new PositionImportHandler(
            app(\App\Modules\Organization\Contracts\OrganizationDirectory::class),
            app(\App\Modules\Organization\Services\PositionService::class),
            app(\App\Modules\Organization\Services\PositionCatalogService::class),
        );
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function normalizePosition(array $overrides = []): array
    {
        return $this->positionHandler()->normalize(array_merge([
            'code' => 'IMPORT-GRADE-POSITION',
            'title' => '导入职级岗位',
            'org_unit_code' => '',
            'grade' => '',
            'headcount_limit' => '',
            'valid_from' => '2026-12-01',
            'valid_to' => '',
        ], $overrides), $this->context());
    }

    private function createGrade(string $code, bool $active = true): void
    {
        PositionGrade::query()->create([
            'code' => $code,
            'name' => "Synthetic Grade {$code}",
            'level' => 5,
            'active' => $active,
        ]);
    }

    private function context(): ImportContext
    {
        return new ImportContext(
            principal: $this->actAs(),
            jobId: 9001,
            businessDate: '2026-12-01',
            scopeHash: hash('sha256', 'organization-import-test'),
        );
    }

    /**
     * @return array<string, int>
     */
    private function businessCounts(): array
    {
        return [
            'org_units' => (int) DB::table('org_units')->count(),
            'org_unit_closure' => (int) DB::table('org_unit_closure')->count(),
            'positions' => (int) DB::table('positions')->count(),
            'audit_events' => (int) DB::table('audit_events')->count(),
            'outbox_events' => (int) DB::table('outbox_events')->count(),
        ];
    }
}
