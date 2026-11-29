<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Platform\Imports\Models\ImportJob;
use App\Modules\Platform\Imports\Services\ImportJobService;
use App\Shared\Auth\AuthenticatedPrincipal;
use App\Shared\Exceptions\ValidationException;
use Illuminate\Support\Facades\Schema;
use Tests\Support\ImportFileFixtures;
use Tests\Support\PeopleTestCase;

final class ImportModeTest extends PeopleTestCase
{
    public function test_import_jobs_have_a_mode_defaulting_to_create(): void
    {
        $this->assertTrue(Schema::hasColumn('import_jobs', 'mode'));
        $job = ImportJob::query()->create([
            'type' => 'employees',
            'schema_version' => 'v1',
            'format' => 'csv',
            'status' => ImportJob::STATUS_UPLOADED,
            'original_name' => 'synthetic.csv',
            'file_hash' => str_repeat('a', 64),
            'file_size' => 10,
            'uploaded_by' => 1,
        ]);
        $this->assertSame(ImportJob::MODE_CREATE, $job->refresh()->mode);
    }

    public function test_upload_persists_the_requested_mode_and_defaults_to_create(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-MODE-ORG');
        $csv = ImportFileFixtures::employeeCsv([
            ['MODE-0001', '合成模式导入', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]);

        $update = $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
            'mode' => 'update',
        ], [
            'file' => $this->fakeUpload('employees-update.csv', $csv),
        ], [
            'Idempotency-Key' => 'mode-update',
        ])->assertCreated()->assertJsonPath('data.mode', 'update');

        $this->assertSame('update', (string) ImportJob::query()->findOrFail((int) $update->json('data.id'))->mode);

        $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
        ], [
            'file' => $this->fakeUpload('employees-create.csv', $csv),
        ], [
            'Idempotency-Key' => 'mode-create-default',
        ])->assertCreated()->assertJsonPath('data.mode', 'create');
    }

    public function test_upload_rejects_an_unknown_mode_before_a_job_exists(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-MODE-INVALID-ORG');
        $csv = ImportFileFixtures::employeeCsv([
            ['MODE-0002', '合成非法模式', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]);
        $before = ImportJob::query()->count();

        $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
            'mode' => 'replace-all',
        ], [
            'file' => $this->fakeUpload('employees-invalid-mode.csv', $csv),
        ], [
            'Idempotency-Key' => 'mode-invalid',
        ])->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonPath('data.reason', 'IMPORT_MODE_INVALID')
            ->assertJsonPath('data.fields.mode.0', '导入模式必须是 create 或 update。')
            // The controller guard owns this localized presentation message;
            // the service fallback uses a different message, so removing the
            // controller guard makes this test fail instead of silently
            // succeeding through defence in depth.
            ->assertJsonPath('message', '请选择有效的导入模式（create 或 update）。');

        $this->assertSame($before, ImportJob::query()->count());
    }

    public function test_template_rejects_an_unknown_mode_with_a_stable_reason(): void
    {
        $this->get('/v1/imports/types/employees/template?mode=replace-all&format=csv')
            ->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonPath('data.reason', 'IMPORT_MODE_INVALID')
            ->assertJsonPath('data.fields.mode.0', '导入模式必须是 create 或 update。')
            ->assertJsonPath('message', '请选择有效的导入模式（create 或 update）。');
    }

    public function test_template_service_rejects_an_unknown_mode_with_a_stable_reason(): void
    {
        try {
            $this->app->make(ImportJobService::class)->template('employees', 'csv', 'replace-all');
            $this->fail('The import service must reject an unknown template mode.');
        } catch (ValidationException $exception) {
            $this->assertSame('IMPORT_MODE_INVALID', (string) ($exception->details()['reason'] ?? ''));
            $this->assertSame(['mode' => ['导入模式必须是 create 或 update。']], (array) ($exception->details()['fields'] ?? []));
        }
    }

    public function test_import_service_rejects_an_unknown_mode_with_a_stable_reason(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-MODE-SERVICE-ORG');
        $csv = ImportFileFixtures::employeeCsv([
            ['MODE-0003', '合成服务模式', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]);

        try {
            $this->app->make(ImportJobService::class)->upload(
                $this->app->make(AuthenticatedPrincipal::class),
                'employees',
                'employees.csv',
                $csv,
                '2026-11-23',
                'replace-all',
            );
            $this->fail('The import service must reject an unknown mode.');
        } catch (ValidationException $exception) {
            $this->assertSame('IMPORT_MODE_INVALID', (string) ($exception->details()['reason'] ?? ''));
            $this->assertSame(['mode' => ['导入模式必须是 create 或 update。']], (array) ($exception->details()['fields'] ?? []));
        }
    }

    public function test_template_download_reports_the_requested_mode(): void
    {
        $this->get('/v1/imports/types/employees/template?mode=update&format=csv')
            ->assertOk()
            ->assertHeader('X-Import-Mode', 'update');

        $this->get('/v1/imports/types/employees/template?format=csv')
            ->assertOk()
            ->assertHeader('X-Import-Mode', 'create');
    }

    public function test_preview_hash_and_payload_are_bound_to_the_job_mode(): void
    {
        $org = $this->scenario()->orgUnit('IMPORT-MODE-HASH-ORG');
        $csv = ImportFileFixtures::employeeCsv([
            ['MODE-0004', '合成模式哈希', (string) $org->code, '2026-12-01', 'FULL_TIME', '15000'],
        ]);

        $createId = $this->uploadAndValidate($csv, 'create');
        $updateId = $this->uploadAndValidate($csv, 'update');

        $create = ImportJob::query()->findOrFail($createId);
        $update = ImportJob::query()->findOrFail($updateId);

        $this->assertSame('create', (string) $create->mode);
        $this->assertSame('update', (string) $update->mode);
        $this->assertSame('create', (string) ($create->preview_json['mode'] ?? null));
        $this->assertSame('update', (string) ($update->preview_json['mode'] ?? null));
        $this->assertNotSame((string) $create->preview_hash, (string) $update->preview_hash);
    }

    private function uploadAndValidate(string $csv, string $mode): int
    {
        $upload = $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
            'mode' => $mode,
        ], [
            'file' => $this->fakeUpload('employees-mode-'.$mode.'.csv', $csv),
        ], [
            'Idempotency-Key' => 'mode-upload-'.$mode.'-'.bin2hex(random_bytes(6)),
        ])->assertCreated();

        $jobId = (int) $upload->json('data.id');
        $preview = $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'mode-validate-'.$mode.'-'.bin2hex(random_bytes(6)),
        ])->assertOk();

        $this->assertSame($mode, (string) $preview->json('data.mode'));
        $this->assertSame($mode, (string) $preview->json('data.preview.mode'));

        return $jobId;
    }
}
