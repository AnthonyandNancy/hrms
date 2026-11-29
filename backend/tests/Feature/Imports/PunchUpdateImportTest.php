<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Time\Contracts\WorkflowCasePort;
use App\Modules\Time\Imports\PunchImportHandler;
use App\Modules\Time\Models\AttendanceCorrection;
use App\Modules\Time\Models\PunchRecord;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;
use Tests\Support\TestPrincipal;
use Tests\Support\Time\FakeWorkflowCasePort;

/**
 * Punch import update mode.
 *
 * Raw punch rows are immutable evidence. An update creates a real attendance
 * correction request through AttendanceCorrectionService; it never edits or
 * deletes the original punch row.
 */
final class PunchUpdateImportTest extends PeopleTestCase
{
    private PunchImportHandler $handler;

    private FakeWorkflowCasePort $workflow;

    private ImportContext $context;

    protected function setUp(): void
    {
        parent::setUp();

        $this->workflow = new FakeWorkflowCasePort;
        $this->app->instance(FakeWorkflowCasePort::class, $this->workflow);
        $this->app->instance(WorkflowCasePort::class, $this->workflow);

        $this->handler = app(PunchImportHandler::class);
        $this->context = new ImportContext(
            principal: new TestPrincipal(userId: 901, employmentId: null),
            jobId: 77,
            businessDate: '2026-11-29',
            scopeHash: 'punch-update-test-scope',
            mode: 'update',
        );
    }

    public function test_update_creates_a_correction_request_and_never_changes_the_original_punch(): void
    {
        $employment = $this->employee('UP-P-0001', 'Synthetic Punch Update');
        $created = $this->createPunch('UP-P-0001', '2026-12-01 09:00:00', 'D-07');
        $punch = PunchRecord::query()->whereKey((int) $created['entity_id'])->firstOrFail();
        $before = (array) DB::table('punch_records')->where('id', $punch->id)->first();

        $normalized = $this->handler->normalize([
            'employee_no' => 'UP-P-0001',
            'punched_at' => '2026-12-01 09:05:00',
            'device_id' => 'D-07',
            'source' => 'IMPORT',
            'source_key' => (string) $punch->raw_payload_hash,
            'reason' => '设备时钟偏差五分钟',
        ], $this->context);

        $preview = $this->handler->classify($normalized, $this->context);

        $this->assertSame('update', $preview['action']);
        $this->assertTrue((bool) ($preview['summary']['new']['correction_request'] ?? false));
        $this->assertSame(0, AttendanceCorrection::query()->count(), 'Preview must not create a correction.');

        $result = $this->handler->commit($normalized, $this->context);

        $this->assertSame('update', $result['action']);
        $this->assertSame('attendance_correction', $result['entity_type']);

        $correction = AttendanceCorrection::query()->findOrFail((int) $result['entity_id']);
        $this->assertSame((int) $employment->id, (int) $correction->employment_id);
        $this->assertSame('2026-12-01', $correction->business_date->format('Y-m-d'));
        $this->assertGreaterThan(0, (int) $correction->case_id);
        $case = $this->workflow->case((int) $correction->case_id);
        $this->assertNotNull($case);
        $this->assertSame('ATTENDANCE_CORRECTION', $case->type);
        $this->assertSame((int) $employment->id, $case->subjectId);

        $this->assertContains('2026-12-01T01:05:00Z', (array) $correction->corrected_punches_json);
        $this->assertStringContainsString((string) $punch->raw_payload_hash, (string) $correction->reason);
        $this->assertStringContainsString('原始打卡 #'.(int) $punch->id, (string) $correction->reason);

        $after = (array) DB::table('punch_records')->where('id', $punch->id)->first();
        $this->assertSame($before, $after, 'A punch correction must never mutate raw evidence.');
        $this->assertSame(1, PunchRecord::query()->count());
    }

    public function test_replay_with_the_same_import_key_does_not_create_a_second_correction(): void
    {
        $this->employee('UP-P-REPLAY', 'Synthetic Punch Replay');
        $created = $this->createPunch('UP-P-REPLAY', '2026-12-01 09:00:00');
        $punch = PunchRecord::query()->whereKey((int) $created['entity_id'])->firstOrFail();

        $normalized = $this->handler->normalize($this->updateRow(
            'UP-P-REPLAY',
            (string) $punch->raw_payload_hash,
            '2026-12-01 09:05:00',
        ), $this->context);

        $first = $this->handler->commit($normalized, $this->context);
        $second = $this->handler->commit($normalized, $this->context);

        $this->assertSame((int) $first['entity_id'], (int) $second['entity_id']);
        $this->assertSame(1, AttendanceCorrection::query()->count());
    }

    public function test_missing_punch_source_is_a_stable_row_error(): void
    {
        $this->employee('UP-P-MISSING', 'Synthetic Punch Missing');

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow(
                'UP-P-MISSING',
                hash('sha256', 'does-not-exist'),
                '2026-12-01 09:05:00',
            ), $this->context),
            'PUNCH_NOT_FOUND',
            'punched_at',
        );
    }

    public function test_employee_change_is_rejected_without_writing(): void
    {
        $this->employee('UP-P-OWNER', 'Synthetic Punch Owner');
        $this->employee('UP-P-OTHER', 'Synthetic Punch Other');
        $created = $this->createPunch('UP-P-OWNER', '2026-12-01 09:00:00');
        $punch = PunchRecord::query()->whereKey((int) $created['entity_id'])->firstOrFail();

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow(
                'UP-P-OTHER',
                (string) $punch->raw_payload_hash,
                '2026-12-01 09:05:00',
            ), $this->context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'employee_no',
        );

        $this->assertSame(0, AttendanceCorrection::query()->count());
        $this->assertDatabaseHas('punch_records', [
            'id' => (int) $punch->id,
            'employment_id' => (int) $punch->employment_id,
            'raw_payload_hash' => (string) $punch->raw_payload_hash,
        ]);
    }

    public function test_source_key_is_resolved_within_the_supplied_employee(): void
    {
        $owner = $this->employee('UP-P-SCOPE-A', 'Synthetic Punch Scope A');
        $other = $this->employee('UP-P-SCOPE-B', 'Synthetic Punch Scope B');
        $created = $this->createPunch('UP-P-SCOPE-A', '2026-12-01 09:00:00');
        $ownerPunch = PunchRecord::query()->whereKey((int) $created['entity_id'])->firstOrFail();

        app(\App\Modules\Time\Services\PunchService::class)->record(
            (int) $other->id,
            '2026-12-01T01:00:00Z',
            'IMPORT',
            (string) $ownerPunch->raw_payload_hash,
            'D-07',
            '+08:00',
        );

        $ownerCorrection = $this->handler->commit(
            $this->handler->normalize($this->updateRow(
                'UP-P-SCOPE-A',
                (string) $ownerPunch->raw_payload_hash,
                '2026-12-01 09:05:00',
            ), $this->context),
            $this->context,
        );
        $otherCorrection = $this->handler->commit(
            $this->handler->normalize($this->updateRow(
                'UP-P-SCOPE-B',
                (string) $ownerPunch->raw_payload_hash,
                '2026-12-01 09:10:00',
            ), $this->context),
            $this->context,
        );

        $this->assertSame(
            (int) $owner->id,
            AttendanceCorrection::query()->findOrFail((int) $ownerCorrection['entity_id'])->employment_id,
        );
        $this->assertSame(
            (int) $other->id,
            AttendanceCorrection::query()->findOrFail((int) $otherCorrection['entity_id'])->employment_id,
        );
        $this->assertSame(2, AttendanceCorrection::query()->count());
    }

    public function test_commit_rejects_an_archived_employment_without_creating_a_correction(): void
    {
        $employment = $this->employee('UP-P-ARCHIVE', 'Synthetic Punch Archive');
        $created = $this->createPunch('UP-P-ARCHIVE', '2026-12-01 09:00:00');
        $punch = PunchRecord::query()->whereKey((int) $created['entity_id'])->firstOrFail();
        $normalized = $this->handler->normalize($this->updateRow(
            'UP-P-ARCHIVE',
            (string) $punch->raw_payload_hash,
            '2026-12-01 09:05:00',
        ), $this->context);

        $employment->forceFill(['archived_at' => $this->clock->now()])->save();

        $this->assertRowError(
            fn (): array => $this->handler->commit($normalized, $this->context),
            'EMPLOYMENT_NOT_ACTIVE',
            'employee_no',
        );
        $this->assertSame(0, AttendanceCorrection::query()->count());
    }

    public function test_update_requires_the_original_source_key(): void
    {
        $this->employee('UP-P-KEY', 'Synthetic Punch Key');

        $this->assertRowError(
            fn (): array => $this->handler->normalize([
                'employee_no' => 'UP-P-KEY',
                'punched_at' => '2026-12-01 09:05:00',
                'device_id' => '',
                'source' => 'IMPORT',
                'source_key' => '',
                'reason' => '',
            ], $this->context),
            'IMPORT_SOURCE_KEY_REQUIRED',
            'source_key',
        );
    }

    public function test_create_mode_still_imports_a_punch_and_ignores_source_key(): void
    {
        $this->employee('UP-P-CREATE', 'Synthetic Punch Create');
        $createContext = new ImportContext(
            principal: new TestPrincipal(userId: 901, employmentId: null),
            jobId: 78,
            businessDate: '2026-11-29',
            scopeHash: 'punch-create-test-scope',
            mode: 'create',
        );

        $normalized = $this->handler->normalize([
            'employee_no' => 'UP-P-CREATE',
            'punched_at' => '2026-12-01 08:30:00',
            'device_id' => 'D-CREATE',
            'source' => 'IMPORT',
            'source_key' => 'ignored-in-create-mode',
            'reason' => 'ignored in create mode',
        ], $createContext);

        $this->assertSame('new', $this->handler->classify($normalized, $createContext)['action']);

        $result = $this->handler->commit($normalized, $createContext);

        $this->assertSame('new', $result['action']);
        $this->assertSame('punch_record', $result['entity_type']);
        $this->assertDatabaseHas('punch_records', [
            'id' => (int) $result['entity_id'],
            'raw_payload_hash' => hash('sha256', 'UP-P-CREATE|2026-12-01 08:30:00|D-CREATE|IMPORT'),
        ]);
    }

    public function test_create_mode_upload_without_the_optional_source_key_column_still_validates(): void
    {
        $this->employee('UP-P-UPLOAD', 'Synthetic Punch Upload');

        $csv = implode("\n", [
            '"员工编号","打卡时间","设备编号","来源"',
            '"UP-P-UPLOAD","2026-12-01 08:30:00","D-UPLOAD","IMPORT"',
        ])."\n";

        $jobId = (int) $this->postFiles('/v1/imports/jobs', [
            'type' => 'punches',
        ], [
            'file' => $this->fakeUpload('punches-without-source-key.csv', $csv),
        ], [
            'Idempotency-Key' => 'punch-create-without-source-key-upload',
        ])->assertCreated()->json('data.id');

        $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'punch-create-without-source-key-validate',
        ])->assertOk()
            ->assertJsonPath('data.status', 'READY')
            ->assertJsonPath('data.valid_rows', 1)
            ->assertJsonPath('data.invalid_rows', 0);
    }

    /**
     * @return array<string, mixed>
     */
    private function createPunch(string $employeeNo, string $localTime, string $deviceId = 'D-07'): array
    {
        $createContext = new ImportContext(
            principal: new TestPrincipal(userId: 901, employmentId: null),
            jobId: 76,
            businessDate: '2026-11-29',
            scopeHash: 'punch-create-fixture-scope',
            mode: 'create',
        );

        $normalized = $this->handler->normalize([
            'employee_no' => $employeeNo,
            'punched_at' => $localTime,
            'device_id' => $deviceId,
            'source' => 'IMPORT',
        ], $createContext);

        return $this->handler->commit($normalized, $createContext);
    }

    /**
     * @return array<string, string>
     */
    private function updateRow(string $employeeNo, string $sourceKey, string $correctedLocalTime): array
    {
        return [
            'employee_no' => $employeeNo,
            'punched_at' => $correctedLocalTime,
            'device_id' => 'D-07',
            'source' => 'IMPORT',
            'source_key' => $sourceKey,
            'reason' => '导入更正打卡时间',
        ];
    }

    /**
     * @param  callable(): array<string, mixed>  $operation
     */
    private function assertRowError(callable $operation, string $code, string $field): void
    {
        try {
            $operation();
            $this->fail("Expected ImportRowException {$code}.");
        } catch (ImportRowException $exception) {
            $this->assertSame($code, $exception->errorCode);
            $this->assertSame($field, $exception->field);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $exception->getMessage());
        }
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function employee(string $employeeNo, string $name, array $overrides = []): \App\Modules\People\Models\Employment
    {
        $scenario = $this->scenario();
        $person = $scenario->person(['legal_name' => $name]);
        $employment = $scenario->employment($person, $employeeNo, $overrides);
        $org = $scenario->orgUnit('ORG-'.$employeeNo);
        $scenario->assignment($employment, $org);

        return $employment;
    }
}
