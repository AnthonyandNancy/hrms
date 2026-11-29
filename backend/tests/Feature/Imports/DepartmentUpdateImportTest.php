<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Organization\Contracts\OrganizationDirectory;
use App\Modules\Organization\Imports\DepartmentImportHandler;
use App\Modules\Organization\Services\OrgUnitService;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Imports\Models\ImportJob;
use App\Modules\Platform\Imports\Models\ImportRow;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

final class DepartmentUpdateImportTest extends PeopleTestCase
{
    public function test_update_mode_renames_a_department(): void
    {
        $unit = $this->scenario()->orgUnit('UP-DEPT-RENAME', null, '旧部门名');
        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-DEPT-RENAME',
            'name' => '新部门名',
        ]), $context);

        $before = $this->businessCounts();
        $preview = $handler->classify($normalized, $context);

        $this->assertSame('update', $preview['action']);
        $this->assertSame('旧部门名', $preview['summary']['old']['name']);
        $this->assertFalse($preview['summary']['old']['has_manager']);
        $this->assertArrayNotHasKey('manager_employment_id', $preview['summary']['old']);
        $this->assertSame('新部门名', $preview['summary']['new']['name']);
        $this->assertSame('unchanged', $preview['summary']['new']['manager_employee_no']);
        $this->assertSame($before, $this->businessCounts(), 'Update preview must not write business tables.');

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame('org_unit', $result['entity_type']);
        $this->assertSame((int) $unit->id, $result['entity_id']);
        $this->assertSame(
            '新部门名',
            (string) DB::table('org_units')->where('id', $unit->id)->value('name'),
        );
    }

    public function test_blank_name_leaves_the_existing_name_unchanged(): void
    {
        $unit = $this->scenario()->orgUnit('UP-DEPT-BLANK', null, '保留部门名');
        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-DEPT-BLANK',
            'name' => '   ',
        ]), $context);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('skipped', $result['action']);
        $this->assertSame('org_unit', $result['entity_type']);
        $this->assertSame((int) $unit->id, $result['entity_id']);
        $this->assertNotSame([], $result['warnings'] ?? []);
        $this->assertSame(
            '保留部门名',
            (string) DB::table('org_units')->where('id', $unit->id)->value('name'),
        );
    }

    public function test_name_clear_marker_is_rejected(): void
    {
        $this->scenario()->orgUnit('UP-DEPT-NAME-CLEAR', null, '不可清空名称');
        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'code' => 'UP-DEPT-NAME-CLEAR',
                'name' => '__CLEAR__',
            ]), $context),
            'IMPORT_CLEAR_NOT_ALLOWED',
            'name',
        );
    }

    public function test_manager_employee_number_sets_the_department_manager(): void
    {
        $unit = $this->scenario()->orgUnit('UP-DEPT-SET-MGR', null, '设置负责人部门');
        $manager = $this->scenario()->employment($this->scenario()->person(['legal_name' => '合成新负责人']), 'UP-MGR-SET-0001');
        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-DEPT-SET-MGR',
            'manager_employee_no' => 'UP-MGR-SET-0001',
        ]), $context);

        $preview = $handler->classify($normalized, $context);
        $this->assertSame('update', $preview['action']);
        $this->assertFalse($preview['summary']['old']['has_manager']);
        $this->assertArrayNotHasKey('manager_employment_id', $preview['summary']['old']);
        $this->assertSame('set', $preview['summary']['new']['manager_employee_no']);
        $this->assertStringNotContainsString('UP-MGR-SET-0001', json_encode($preview['summary'], JSON_THROW_ON_ERROR));

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame(
            (int) $manager->id,
            (int) DB::table('org_units')->where('id', $unit->id)->value('manager_employment_id'),
        );
    }

    public function test_update_mode_rejects_an_unknown_manager_employee_number(): void
    {
        $this->scenario()->orgUnit('UP-DEPT-BAD-MGR', null, '无效负责人部门');
        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'code' => 'UP-DEPT-BAD-MGR',
                'manager_employee_no' => 'UP-NO-SUCH-MANAGER',
            ]), $context),
            'MANAGER_EMPLOYEE_NOT_FOUND',
            'manager_employee_no',
        );
    }

    public function test_explicit_clear_clears_the_department_manager(): void
    {
        $unit = $this->scenario()->orgUnit('UP-DEPT-CLEAR-MGR', null, '清空负责人部门');
        $manager = $this->scenario()->employment($this->scenario()->person(['legal_name' => '合成部门负责人']), 'UP-MGR-0001');
        $unit->forceFill(['manager_employment_id' => (int) $manager->id])->save();

        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-DEPT-CLEAR-MGR',
            'manager_employee_no' => '__CLEAR__',
        ]), $context);

        $preview = $handler->classify($normalized, $context);
        $this->assertSame('update', $preview['action']);
        $this->assertTrue($preview['summary']['old']['has_manager']);
        $this->assertArrayNotHasKey('manager_employment_id', $preview['summary']['old']);
        $this->assertSame('clear', $preview['summary']['new']['manager_employee_no']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertNull(
            DB::table('org_units')->where('id', $unit->id)->value('manager_employment_id'),
        );
    }

    public function test_update_mode_rejects_a_missing_department_code(): void
    {
        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'code' => 'UP-DEPT-MISSING',
                'name' => '不存在部门',
            ]), $context),
            'ORG_UNIT_NOT_FOUND',
            'code',
        );
    }

    public function test_real_parent_code_change_is_rejected(): void
    {
        $currentParent = $this->scenario()->orgUnit('UP-DEPT-PARENT-OLD', null, '旧上级', 'DIVISION');
        $newParent = $this->scenario()->orgUnit('UP-DEPT-PARENT-NEW', null, '新上级', 'DIVISION');
        $unit = $this->scenario()->orgUnit('UP-DEPT-PARENT-CHILD', $currentParent, '子部门');
        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'code' => 'UP-DEPT-PARENT-CHILD',
                'parent_code' => (string) $newParent->code,
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'parent_code',
        );

        $this->assertSame(
            (int) $currentParent->id,
            (int) DB::table('org_units')->where('id', $unit->id)->value('parent_id'),
        );
    }

    public function test_malformed_type_change_is_rejected_as_non_updatable(): void
    {
        $this->scenario()->orgUnit('UP-DEPT-TYPE-CHANGE', null, '类型不可改部门', 'TEAM');
        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'code' => 'UP-DEPT-TYPE-CHANGE',
                'type' => 'NOT_A_REAL_TYPE',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'type',
        );
    }

    public function test_template_repeating_current_parent_type_and_validity_is_accepted(): void
    {
        $parent = $this->scenario()->orgUnit('UP-DEPT-TEMPLATE-PARENT', null, '模板上级', 'DIVISION');
        $unit = $this->scenario()->orgUnit(
            'UP-DEPT-TEMPLATE-CHILD',
            $parent,
            '模板旧名称',
            'TEAM',
            '2026-01-01',
            '9999-12-31',
        );
        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-DEPT-TEMPLATE-CHILD',
            'name' => '模板新名称',
            'parent_code' => (string) $parent->code,
            'type' => 'TEAM',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
        ]), $context);

        $this->assertSame('update', $handler->classify($normalized, $context)['action']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $row = DB::table('org_units')->where('id', $unit->id)->first();
        $this->assertSame('模板新名称', (string) $row->name);
        $this->assertSame((int) $parent->id, (int) $row->parent_id);
        $this->assertSame('TEAM', (string) $row->type);
        $this->assertSame('2026-01-01', (string) $row->valid_from);
        $this->assertSame('9999-12-31', (string) $row->valid_to);
    }

    public function test_update_intents_survive_the_platform_json_round_trip(): void
    {
        $unit = $this->scenario()->orgUnit('UP-DEPT-ROUNDTRIP', null, '往返旧名称');
        $manager = $this->scenario()->employment($this->scenario()->person(['legal_name' => '合成往返负责人']), 'UP-MGR-ROUNDTRIP');
        $unit->forceFill(['manager_employment_id' => (int) $manager->id])->save();
        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-DEPT-ROUNDTRIP',
            'name' => '往返新名称',
            'manager_employee_no' => '__CLEAR__',
        ]), $context);

        /** @var array<string, mixed> $decoded */
        $decoded = json_decode(json_encode($normalized, JSON_THROW_ON_ERROR), true, flags: JSON_THROW_ON_ERROR);

        $result = $handler->commit($decoded, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame('往返新名称', (string) DB::table('org_units')->where('id', $unit->id)->value('name'));
        $this->assertNull(DB::table('org_units')->where('id', $unit->id)->value('manager_employment_id'));
    }

    public function test_update_mode_batch_validation_does_not_require_create_only_columns(): void
    {
        $this->scenario()->orgUnit('UP-DEPT-BATCH-A', null, '批更新甲');
        $this->scenario()->orgUnit('UP-DEPT-BATCH-B', null, '批更新乙');
        $context = $this->contextWithMode('update');
        $handler = $this->departmentHandler();

        $entries = [
            [
                'source_row' => 2,
                'normalized' => $handler->normalize($this->updateRow([
                    'code' => 'UP-DEPT-BATCH-A',
                    'name' => '批更新甲新名',
                ]), $context),
                'error' => null,
            ],
            [
                'source_row' => 3,
                'normalized' => $handler->normalize($this->updateRow([
                    'code' => 'UP-DEPT-BATCH-B',
                    'name' => '批更新乙新名',
                ]), $context),
                'error' => null,
            ],
        ];

        $this->assertSame([], $handler->validateBatch($entries, $context));
        $this->assertSame([2, 3], array_column($handler->orderForCommit($entries), 'source_row'));
    }

    public function test_create_preview_persists_manager_presence_without_the_raw_employee_number(): void
    {
        $this->scenario()->employment(
            $this->scenario()->person(['legal_name' => '合成创建负责人']),
            'UP-CREATE-MGR-0001',
        );

        $csv = implode("\n", [
            '"部门编码","部门名称","上级部门编码","部门类型","生效日期","失效日期","负责人员工编号"',
            '"UP-DEPT-CREATE-PREVIEW","导入新建部门","","DEPARTMENT","2026-12-01","","UP-CREATE-MGR-0001"',
        ])."\n";

        $jobId = (int) $this->postFiles('/v1/imports/jobs', [
            'type' => 'departments',
        ], [
            'file' => $this->fakeUpload('departments-create-preview.csv', $csv),
        ], [
            'Idempotency-Key' => 'department-create-preview-upload',
        ])->assertCreated()->json('data.id');

        $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'department-create-preview-validate',
        ])->assertOk()
            ->assertJsonPath('data.status', 'READY')
            ->assertJsonPath('data.preview.rows.0.new.has_manager', true);

        $job = ImportJob::query()->findOrFail($jobId);
        $row = ImportRow::query()->where('job_id', $jobId)->firstOrFail();
        $jobPreview = $job->preview_json;
        $rowPreview = $row->preview_json;

        if (! is_array($jobPreview) || ! is_array($rowPreview)) {
            $this->fail('Expected both persisted previews to be decoded arrays.');
        }

        $this->assertSame([
            'code' => 'UP-DEPT-CREATE-PREVIEW',
            'name' => '导入新建部门',
            'parent_code' => null,
            'type' => 'DEPARTMENT',
            'valid_from' => '2026-12-01',
            'valid_to' => null,
            'has_manager' => true,
        ], $jobPreview['rows'][0]['new']);
        $this->assertSame(
            $jobPreview['rows'][0]['new'],
            $rowPreview['summary']['new'],
        );

        foreach ([$jobPreview, $rowPreview] as $payload) {
            $serialized = json_encode($payload, JSON_THROW_ON_ERROR);
            $this->assertStringNotContainsString('UP-CREATE-MGR-0001', $serialized);
        }

        $detail = $this->getJson("/v1/imports/jobs/{$jobId}")->assertOk()
            ->assertJsonPath('data.preview.rows.0.new.has_manager', true)
            ->assertJsonPath('data.rows.0.preview.summary.new.has_manager', true);
        $this->assertStringNotContainsString('UP-CREATE-MGR-0001', (string) $detail->getContent());
    }

    public function test_create_mode_still_creates_a_department(): void
    {
        $context = $this->contextWithMode('create');
        $handler = $this->departmentHandler();

        $normalized = $handler->normalize([
            'code' => 'UP-DEPT-CREATE',
            'name' => '新建部门',
            'parent_code' => '',
            'type' => 'DEPARTMENT',
            'valid_from' => '2026-12-01',
            'valid_to' => '',
            'manager_employee_no' => '',
        ], $context);

        $this->assertSame('new', $handler->classify($normalized, $context)['action']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('new', $result['action']);
        $this->assertSame('org_unit', $result['entity_type']);
        $this->assertDatabaseHas('org_units', [
            'id' => $result['entity_id'],
            'code' => 'UP-DEPT-CREATE',
            'name' => '新建部门',
            'type' => 'DEPARTMENT',
        ]);
    }

    private function departmentHandler(): DepartmentImportHandler
    {
        return new DepartmentImportHandler(
            app(OrganizationDirectory::class),
            app(\App\Modules\People\Contracts\PeopleDirectory::class),
            app(OrgUnitService::class),
        );
    }

    /**
     * @param  array<string, string>  $overrides
     * @return array<string, string>
     */
    private function updateRow(array $overrides = []): array
    {
        return array_merge([
            'code' => '',
            'name' => '',
            'parent_code' => '',
            'type' => '',
            'valid_from' => '',
            'valid_to' => '',
            'manager_employee_no' => '',
        ], $overrides);
    }

    private function assertRowError(callable $callback, string $code, string $field): void
    {
        try {
            $callback();
            $this->fail('Expected an ImportRowException.');
        } catch (ImportRowException $exception) {
            $this->assertSame($code, $exception->errorCode);
            $this->assertSame($field, $exception->field);
        }
    }

    /**
     * @return array<string, int>
     */
    private function businessCounts(): array
    {
        return [
            'org_units' => (int) DB::table('org_units')->count(),
            'org_unit_closure' => (int) DB::table('org_unit_closure')->count(),
            'audit_events' => (int) DB::table('audit_events')->count(),
            'outbox_events' => (int) DB::table('outbox_events')->count(),
        ];
    }
}
