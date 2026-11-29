<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Organization\Contracts\OrganizationDirectory;
use App\Modules\Organization\Imports\PositionImportHandler;
use App\Modules\Organization\Models\PositionGrade;
use App\Modules\Organization\Services\PositionCatalogService;
use App\Modules\Organization\Services\PositionService;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

final class PositionUpdateImportTest extends PeopleTestCase
{
    public function test_update_mode_renames_a_position_and_returns_an_update_review_without_writes(): void
    {
        $this->createGrade('UP-P6');
        $unit = $this->scenario()->orgUnit('UP-POS-ORG');
        $position = $this->scenario()->position($unit, 'UP-POS', [
            'title' => '旧岗位',
            'grade' => 'UP-P6',
            'headcount_limit' => 2,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
        ]);
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-POS',
            'title' => '新岗位',
            'org_unit_code' => 'UP-POS-ORG',
            'grade' => 'UP-P6',
            'headcount_limit' => '2',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
        ]), $context);

        $before = $this->businessCounts();
        $preview = $handler->classify($normalized, $context);

        $this->assertSame('update', $preview['action']);
        $this->assertSame('旧岗位', $preview['summary']['old']['title']);
        $this->assertSame('新岗位', $preview['summary']['new']['title']);
        $this->assertSame('unchanged', $preview['summary']['new']['grade']);
        $this->assertSame('unchanged', $preview['summary']['new']['headcount_limit']);
        $this->assertSame($before, $this->businessCounts(), 'An update preview must not write business tables.');

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame('position', $result['entity_type']);
        $this->assertSame((int) $position->id, $result['entity_id']);
        $this->assertSame('新岗位', (string) DB::table('positions')->where('id', $position->id)->value('title'));
        $this->assertSame('UP-P6', (string) DB::table('positions')->where('id', $position->id)->value('grade'));
        $this->assertSame(2, (int) DB::table('positions')->where('id', $position->id)->value('headcount_limit'));
    }

    public function test_blank_title_in_update_mode_leaves_the_title_unchanged_and_skips_the_write(): void
    {
        $unit = $this->scenario()->orgUnit('UP-POS-BLANK-ORG');
        $position = $this->scenario()->position($unit, 'UP-POS-BLANK', [
            'title' => '保留岗位名称',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
        ]);
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-POS-BLANK',
            'title' => '   ',
            'org_unit_code' => 'UP-POS-BLANK-ORG',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
        ]), $context);

        $this->assertSame('update', $handler->classify($normalized, $context)['action']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('skipped', $result['action']);
        $this->assertSame('position', $result['entity_type']);
        $this->assertSame((int) $position->id, $result['entity_id']);
        $this->assertNotSame([], $result['warnings'] ?? []);
        $this->assertSame('保留岗位名称', (string) DB::table('positions')->where('id', $position->id)->value('title'));
    }

    public function test_clear_marker_clears_the_optional_grade(): void
    {
        $this->createGrade('UP-P6');
        $unit = $this->scenario()->orgUnit('UP-POS-CLEAR-GRADE-ORG');
        $position = $this->scenario()->position($unit, 'UP-POS-CLEAR-GRADE', [
            'title' => '清空职级岗位',
            'grade' => 'UP-P6',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
        ]);
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-POS-CLEAR-GRADE',
            'grade' => '__CLEAR__',
        ]), $context);

        $preview = $handler->classify($normalized, $context);
        $this->assertSame('update', $preview['action']);
        $this->assertSame('UP-P6', $preview['summary']['old']['grade']);
        $this->assertSame('clear', $preview['summary']['new']['grade']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertNull(DB::table('positions')->where('id', $position->id)->value('grade'));
    }

    public function test_clear_marker_on_required_title_is_rejected(): void
    {
        $this->scenario()->orgUnit('UP-POS-CLEAR-TITLE-ORG');
        $this->scenario()->position(null, 'UP-POS-CLEAR-TITLE', [
            'title' => '不可清空岗位名称',
        ]);
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'code' => 'UP-POS-CLEAR-TITLE',
                'title' => '__CLEAR__',
            ]), $context),
            'IMPORT_CLEAR_NOT_ALLOWED',
            'title',
        );
    }

    public function test_headcount_limit_is_parsed_as_an_integer_when_supplied(): void
    {
        $unit = $this->scenario()->orgUnit('UP-POS-HEADCOUNT-ORG');
        $position = $this->scenario()->position($unit, 'UP-POS-HEADCOUNT', [
            'title' => '调整编制岗位',
            'headcount_limit' => 2,
        ]);
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-POS-HEADCOUNT',
            'headcount_limit' => '5',
        ]), $context);

        $preview = $handler->classify($normalized, $context);
        $this->assertSame(5, $preview['summary']['new']['headcount_limit']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame(5, (int) DB::table('positions')->where('id', $position->id)->value('headcount_limit'));
    }

    public function test_clear_marker_clears_the_optional_headcount_limit(): void
    {
        $unit = $this->scenario()->orgUnit('UP-POS-CLEAR-HEADCOUNT-ORG');
        $position = $this->scenario()->position($unit, 'UP-POS-CLEAR-HEADCOUNT', [
            'title' => '清空编制岗位',
            'headcount_limit' => 3,
        ]);
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-POS-CLEAR-HEADCOUNT',
            'headcount_limit' => '__CLEAR__',
        ]), $context);

        $preview = $handler->classify($normalized, $context);
        $this->assertSame('clear', $preview['summary']['new']['headcount_limit']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertNull(DB::table('positions')->where('id', $position->id)->value('headcount_limit'));
    }

    public function test_update_mode_rejects_an_unknown_position_code(): void
    {
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'code' => 'UP-POS-MISSING',
                'title' => '不存在岗位',
            ]), $context),
            'POSITION_NOT_FOUND',
            'code',
        );
    }

    public function test_a_real_org_unit_change_is_rejected_as_not_updatable(): void
    {
        $currentUnit = $this->scenario()->orgUnit('UP-POS-CURRENT-ORG');
        $newUnit = $this->scenario()->orgUnit('UP-POS-NEW-ORG');
        $position = $this->scenario()->position($currentUnit, 'UP-POS-ORG-CHANGE');
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'code' => 'UP-POS-ORG-CHANGE',
                'org_unit_code' => 'UP-POS-NEW-ORG',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'org_unit_code',
        );

        $this->assertSame(
            (int) $currentUnit->id,
            (int) DB::table('positions')->where('id', $position->id)->value('org_unit_id'),
        );
    }

    public function test_template_repeating_current_org_and_validity_is_accepted(): void
    {
        $unit = $this->scenario()->orgUnit('UP-POS-TEMPLATE-ORG');
        $position = $this->scenario()->position($unit, 'UP-POS-TEMPLATE', [
            'title' => '模板旧名称',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
        ]);
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-POS-TEMPLATE',
            'title' => '模板新名称',
            'org_unit_code' => 'UP-POS-TEMPLATE-ORG',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
        ]), $context);

        $this->assertSame('update', $handler->classify($normalized, $context)['action']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $row = DB::table('positions')->where('id', $position->id)->first();
        $this->assertSame('模板新名称', (string) $row->title);
        $this->assertSame((int) $unit->id, (int) $row->org_unit_id);
        $this->assertSame('2026-01-01', (string) $row->valid_from);
        $this->assertSame('9999-12-31', (string) $row->valid_to);
    }

    public function test_clearing_a_grade_then_supplying_an_unknown_grade_is_rejected_on_the_later_update(): void
    {
        $this->createGrade('UP-P6');
        $unit = $this->scenario()->orgUnit('UP-POS-LATER-ORG');
        $position = $this->scenario()->position($unit, 'UP-POS-LATER', [
            'title' => '后续更新岗位',
            'grade' => 'UP-P6',
        ]);
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $handler->commit($handler->normalize($this->updateRow([
            'code' => 'UP-POS-LATER',
            'grade' => '__CLEAR__',
        ]), $context), $context);
        $this->assertNull(DB::table('positions')->where('id', $position->id)->value('grade'));

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'code' => 'UP-POS-LATER',
                'grade' => 'UP-UNKNOWN-GRADE',
            ]), $context),
            'POSITION_GRADE_NOT_FOUND',
            'grade',
        );
    }

    public function test_commit_revalidates_the_grade_after_preview(): void
    {
        $this->createGrade('UP-P6');
        $unit = $this->scenario()->orgUnit('UP-POS-TOCTOU-ORG');
        $position = $this->scenario()->position($unit, 'UP-POS-TOCTOU', [
            'title' => '预览后停用职级岗位',
            'grade' => 'UP-P6',
        ]);
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-POS-TOCTOU',
            'title' => '不应写入的岗位名称',
            'grade' => 'UP-P6',
        ]), $context);

        PositionGrade::query()->where('code', 'UP-P6')->update(['active' => false]);

        $this->assertRowError(
            fn (): array => $handler->commit($normalized, $context),
            'POSITION_GRADE_NOT_FOUND',
            'grade',
        );
        $this->assertSame('预览后停用职级岗位', (string) DB::table('positions')->where('id', $position->id)->value('title'));
    }

    public function test_commit_rejects_a_position_id_that_does_not_match_the_business_key(): void
    {
        $unit = $this->scenario()->orgUnit('UP-POS-KEY-ORG');
        $keyedPosition = $this->scenario()->position($unit, 'UP-POS-KEY-A', [
            'title' => '业务键岗位',
        ]);
        $tamperedTarget = $this->scenario()->position($unit, 'UP-POS-KEY-B', [
            'title' => '不应被更新的岗位',
        ]);
        $context = $this->contextWithMode('update');
        $handler = $this->positionHandler();

        $normalized = $handler->normalize($this->updateRow([
            'code' => 'UP-POS-KEY-A',
            'title' => '业务键岗位的新名称',
        ]), $context);

        // Simulate a tampered persisted normalized_json whose id points at a
        // different existing position than the business key in the payload.
        $normalized['position_id'] = (int) $tamperedTarget->id;
        $rowsBefore = DB::table('positions')
            ->whereIn('id', [$keyedPosition->id, $tamperedTarget->id])
            ->orderBy('id')
            ->get()
            ->map(static fn (object $row): array => (array) $row)
            ->all();

        $this->assertRowError(
            fn (): array => $handler->commit($normalized, $context),
            'POSITION_NOT_FOUND',
            'code',
        );
        $this->assertSame(
            $rowsBefore,
            DB::table('positions')
                ->whereIn('id', [$keyedPosition->id, $tamperedTarget->id])
                ->orderBy('id')
                ->get()
                ->map(static fn (object $row): array => (array) $row)
                ->all(),
            'A tampered position_id must not update either the keyed position or the other row.',
        );
    }

    public function test_owning_position_command_rechecks_the_business_key_under_its_lock(): void
    {
        $unit = $this->scenario()->orgUnit('UP-POS-SERVICE-ORG');
        $keyedPosition = $this->scenario()->position($unit, 'UP-POS-SERVICE-A', [
            'title' => '服务业务键岗位',
        ]);
        $tamperedTarget = $this->scenario()->position($unit, 'UP-POS-SERVICE-B', [
            'title' => '服务不应更新岗位',
        ]);

        try {
            app(PositionService::class)->reviseByCode(
                (int) $tamperedTarget->id,
                'UP-POS-SERVICE-A',
                ['title' => '不应写入'],
                10,
            );
            $this->fail('The owning command must reject an id that does not match the code.');
        } catch (NotFoundOrForbiddenException) {
            $this->assertSame(
                '服务不应更新岗位',
                (string) DB::table('positions')->where('id', $tamperedTarget->id)->value('title'),
            );
        }

        $this->assertSame(
            '服务业务键岗位',
            (string) DB::table('positions')->where('id', $keyedPosition->id)->value('title'),
        );
    }

    public function test_create_mode_still_creates_a_position(): void
    {
        $unit = $this->scenario()->orgUnit('UP-POS-CREATE-ORG');
        $context = $this->contextWithMode('create');
        $handler = $this->positionHandler();

        $normalized = $handler->normalize([
            'code' => 'UP-POS-CREATE',
            'title' => '新建岗位',
            'org_unit_code' => 'UP-POS-CREATE-ORG',
            'grade' => '',
            'headcount_limit' => '4',
            'valid_from' => '2026-01-01',
            'valid_to' => '',
        ], $context);

        $this->assertSame('new', $handler->classify($normalized, $context)['action']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('new', $result['action']);
        $this->assertSame('position', $result['entity_type']);
        $this->assertDatabaseHas('positions', [
            'id' => $result['entity_id'],
            'code' => 'UP-POS-CREATE',
            'title' => '新建岗位',
            'org_unit_id' => (int) $unit->id,
            'headcount_limit' => 4,
            'valid_from' => '2026-01-01',
        ]);
    }

    private function positionHandler(): PositionImportHandler
    {
        return new PositionImportHandler(
            app(OrganizationDirectory::class),
            app(PositionService::class),
            app(PositionCatalogService::class),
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
            'title' => '',
            'org_unit_code' => '',
            'grade' => '',
            'headcount_limit' => '',
            'valid_from' => '',
            'valid_to' => '',
        ], $overrides);
    }

    private function createGrade(string $code): void
    {
        PositionGrade::query()->create([
            'code' => $code,
            'name' => "Synthetic Grade {$code}",
            'level' => 6,
            'active' => true,
        ]);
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
            'positions' => (int) DB::table('positions')->count(),
            'audit_events' => (int) DB::table('audit_events')->count(),
            'outbox_events' => (int) DB::table('outbox_events')->count(),
        ];
    }
}
