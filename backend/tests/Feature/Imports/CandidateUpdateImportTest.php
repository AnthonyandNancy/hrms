<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Imports\Models\ImportJob;
use App\Modules\Platform\Imports\Models\ImportRow;
use App\Modules\Talent\Imports\CandidateImportHandler;
use App\Modules\Talent\Models\Candidate;
use App\Modules\Talent\Services\RecruitmentService;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

/**
 * Candidate import update mode.
 *
 * Candidate contact identity is the same email/mobile HMAC contact identity
 * used by the create path. Previews persist presence flags and intent
 * descriptors only; raw email and mobile values never enter preview JSON.
 */
final class CandidateUpdateImportTest extends PeopleTestCase
{
    private CandidateImportHandler $handler;

    protected function setUp(): void
    {
        parent::setUp();

        $this->handler = app(CandidateImportHandler::class);
    }

    public function test_update_mode_changes_display_name_and_source(): void
    {
        $usersBefore = DB::table('users')->count();
        $employmentsBefore = DB::table('employments')->count();
        $candidate = $this->candidate([
            'display_name' => '旧候选人',
            'email' => 'candidate.profile@example.test',
            'source' => '招聘网站',
        ]);
        $context = $this->contextWithMode('update');

        $normalized = $this->handler->normalize($this->updateRow([
            'display_name' => '新候选人',
            'email' => 'candidate.profile@example.test',
            'source' => '内部推荐',
        ]), $context);

        $preview = $this->handler->classify($normalized, $context);

        $this->assertSame('update', $preview['action']);
        $this->assertSame('旧候选人', $preview['summary']['old']['display_name']);
        $this->assertTrue($preview['summary']['old']['has_email']);
        $this->assertFalse($preview['summary']['old']['has_mobile']);
        $this->assertSame('新候选人', $preview['summary']['new']['display_name']);
        $this->assertSame('内部推荐', $preview['summary']['new']['source']);
        $this->assertSame('set', $preview['summary']['new']['email']);

        $result = $this->handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame('candidate', $result['entity_type']);
        $this->assertSame((int) $candidate->id, $result['entity_id']);

        $stored = Candidate::query()->findOrFail((int) $candidate->id);
        $this->assertSame('新候选人', (string) $stored->display_name);
        $this->assertSame('内部推荐', (string) $stored->source);
        $this->assertSame('candidate.profile@example.test', (string) $stored->email);
        $this->assertNoIamUserOrEmploymentWasCreated($usersBefore, $employmentsBefore);
    }

    public function test_blank_email_leaves_the_existing_email_unchanged(): void
    {
        $candidate = $this->candidate([
            'display_name' => '保留邮箱候选人',
            'email' => 'candidate.keep@example.test',
            'mobile' => '+8613900000101',
        ]);
        $context = $this->contextWithMode('update');

        $normalized = $this->handler->normalize($this->updateRow([
            'display_name' => '保留邮箱候选人更新',
            'email' => '   ',
            'mobile' => '+8613900000101',
        ]), $context);

        $this->handler->commit($normalized, $context);

        $stored = Candidate::query()->findOrFail((int) $candidate->id);
        $this->assertSame('保留邮箱候选人更新', (string) $stored->display_name);
        $this->assertSame('candidate.keep@example.test', (string) $stored->email);
        $this->assertSame('+8613900000101', $stored->getAttribute('mobile_ciphertext'));
    }

    public function test_clear_marker_clears_mobile(): void
    {
        $candidate = $this->candidate([
            'display_name' => '清空手机候选人',
            'email' => 'candidate.clear-mobile@example.test',
            'mobile' => '+8613900000102',
        ]);
        $context = $this->contextWithMode('update');

        $normalized = $this->handler->normalize($this->updateRow([
            'email' => 'candidate.clear-mobile@example.test',
            'mobile' => '__CLEAR__',
        ]), $context);

        $preview = $this->handler->classify($normalized, $context);
        $this->assertSame('clear', $preview['summary']['new']['mobile']);

        $result = $this->handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertNull(DB::table('candidates')->where('id', $candidate->id)->value('mobile_ciphertext'));
        $this->assertNull(DB::table('candidates')->where('id', $candidate->id)->value('mobile_hash'));

        $stored = Candidate::query()->findOrFail((int) $candidate->id);
        $this->assertNull($stored->getAttribute('mobile_ciphertext'));
        $this->assertSame('candidate.clear-mobile@example.test', (string) $stored->email);
    }

    public function test_clear_marker_on_display_name_is_rejected(): void
    {
        $this->candidate([
            'display_name' => '不可清空姓名',
            'email' => 'candidate.clear-name@example.test',
        ]);
        $context = $this->contextWithMode('update');

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow([
                'display_name' => '__CLEAR__',
                'email' => 'candidate.clear-name@example.test',
            ]), $context),
            'IMPORT_CLEAR_NOT_ALLOWED',
            'display_name',
        );
    }

    public function test_update_mode_rejects_an_unknown_candidate_contact(): void
    {
        $context = $this->contextWithMode('update');

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow([
                'display_name' => '不存在候选人',
                'email' => 'candidate.missing@example.test',
            ]), $context),
            'CANDIDATE_NOT_FOUND',
            'email',
        );
    }

    public function test_commit_rechecks_converted_state_under_the_owning_service_lock(): void
    {
        $candidate = $this->candidate([
            'display_name' => '转换前候选人',
            'email' => 'candidate.converted@example.test',
        ]);
        $context = $this->contextWithMode('update');
        $normalized = $this->handler->normalize($this->updateRow([
            'display_name' => '转换后不可更新',
            'email' => 'candidate.converted@example.test',
        ]), $context);

        $this->assertSame('update', $this->handler->classify($normalized, $context)['action']);

        $candidate->forceFill([
            'status' => 'CONVERTED',
            'linked_person_id' => 880001,
        ])->save();

        $this->assertRowError(
            fn (): array => $this->handler->commit($normalized, $context),
            'CANDIDATE_ALREADY_CONVERTED',
            'email',
        );

        $this->assertSame(
            '转换前候选人',
            (string) DB::table('candidates')->where('id', $candidate->id)->value('display_name'),
        );
    }

    public function test_a_real_requisition_change_is_rejected_as_not_updatable(): void
    {
        $this->candidate([
            'display_name' => '需求不可变候选人',
            'email' => 'candidate.requisition@example.test',
        ]);
        $context = $this->contextWithMode('update');

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow([
                'display_name' => '需求不可变候选人',
                'email' => 'candidate.requisition@example.test',
                'requisition_no' => 'REQ-CANDIDATE-CHANGE',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'requisition_no',
        );
    }

    public function test_invalid_email_uses_the_create_path_stable_row_error(): void
    {
        $this->candidate([
            'display_name' => '无效邮箱候选人',
            'email' => 'candidate.valid@example.test',
            'mobile' => '+8613900000103',
        ]);
        $context = $this->contextWithMode('update');

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow([
                'display_name' => '无效邮箱候选人',
                'email' => 'not-an-email',
                'mobile' => '+8613900000103',
            ]), $context),
            'INVALID_EMAIL',
            'email',
        );
    }

    public function test_update_preview_is_persisted_without_raw_contact_plaintext(): void
    {
        $email = 'preview.candidate.before@example.test';
        $mobile = '+8613900000104';
        $this->candidate([
            'display_name' => '预览候选人',
            'email' => $email,
            'mobile' => $mobile,
        ]);
        $csv = implode("\n", [
            '"姓名","邮箱","手机号","来源","招聘需求编号"',
            '"预览候选人更新","'.$email.'","__CLEAR__","内部推荐",""',
        ])."\n";

        $jobId = (int) $this->postFiles('/v1/imports/jobs', [
            'type' => 'candidates',
            'mode' => 'update',
        ], [
            'file' => $this->fakeUpload('candidates-update-preview.csv', $csv),
        ], [
            'Idempotency-Key' => 'candidate-update-preview-upload',
        ])->assertCreated()->json('data.id');

        $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'candidate-update-preview-validate',
        ])->assertOk()
            ->assertJsonPath('data.status', 'READY')
            ->assertJsonPath('data.rows.0.preview.summary.old.has_email', true)
            ->assertJsonPath('data.rows.0.preview.summary.old.has_mobile', true)
            ->assertJsonPath('data.rows.0.preview.summary.new.email', 'set')
            ->assertJsonPath('data.rows.0.preview.summary.new.mobile', 'clear');

        $job = ImportJob::query()->findOrFail($jobId);
        $row = ImportRow::query()->where('job_id', $jobId)->firstOrFail();

        $this->assertStringStartsWith('candidate:', (string) $row->external_key);
        $this->assertStringNotContainsString($email, (string) $row->external_key);
        $this->assertStringNotContainsString($mobile, (string) $row->external_key);

        foreach ([$job->preview_json, $row->preview_json] as $payload) {
            $serialized = json_encode($payload, JSON_THROW_ON_ERROR);
            $this->assertStringNotContainsString($email, $serialized);
            $this->assertStringNotContainsString($mobile, $serialized);
            $this->assertStringNotContainsString('139', $serialized);
        }
    }

    public function test_update_with_no_actual_change_is_skipped_with_a_warning(): void
    {
        $candidate = $this->candidate([
            'display_name' => '无变化候选人',
            'email' => 'candidate.noop@example.test',
            'source' => '招聘网站',
        ]);
        $context = $this->contextWithMode('update');
        $auditBefore = DB::table('audit_events')->count();

        $normalized = $this->handler->normalize($this->updateRow([
            'display_name' => '无变化候选人',
            'email' => 'candidate.noop@example.test',
            'source' => '招聘网站',
        ]), $context);

        $result = $this->handler->commit($normalized, $context);

        $this->assertSame('skipped', $result['action']);
        $this->assertSame('candidate', $result['entity_type']);
        $this->assertSame((int) $candidate->id, $result['entity_id']);
        $this->assertNotSame([], $result['warnings'] ?? []);
        $this->assertSame($auditBefore, DB::table('audit_events')->count());
    }

    public function test_update_audit_contains_only_allowlisted_fields_and_no_contact_plaintext(): void
    {
        $beforeEmail = 'candidate.audit.before@example.test';
        $afterEmail = 'candidate.audit.after@example.test';
        $candidate = $this->candidate([
            'display_name' => '审计前候选人',
            'email' => $beforeEmail,
            'mobile' => '+8613900000106',
            'source' => '招聘网站',
        ]);
        $context = $this->contextWithMode('update');

        // The mobile contact is the resolution key; the email is the mutable
        // allowlisted value. A new email alone could not identify the row.
        $this->assertTrue($candidate->email_hash !== null);
        $normalized = $this->handler->normalize($this->updateRow([
            'display_name' => '审计后候选人',
            'email' => $afterEmail,
            'mobile' => '+8613900000106',
            'source' => '内部推荐',
        ]), $context);

        $this->handler->commit($normalized, $context);

        $event = DB::table('audit_events')
            ->where('action', 'recruitment.candidate.updated')
            ->first();

        $this->assertNotNull($event);
        $before = json_decode((string) $event->before_json, true, flags: JSON_THROW_ON_ERROR);
        $after = json_decode((string) $event->after_json, true, flags: JSON_THROW_ON_ERROR);

        $beforeKeys = array_keys((array) $before);
        $afterKeys = array_keys((array) $after);
        sort($beforeKeys);
        sort($afterKeys);
        $this->assertSame(['display_name', 'email_present', 'source'], $beforeKeys);
        $this->assertSame(['display_name', 'email_present', 'source'], $afterKeys);
        $this->assertSame('审计前候选人', $before['display_name']);
        $this->assertSame('审计后候选人', $after['display_name']);
        $this->assertTrue($before['email_present']);
        $this->assertTrue($after['email_present']);

        $serialized = (string) $event->before_json
            .(string) $event->after_json
            .(string) $event->metadata_json;
        $this->assertStringNotContainsString($beforeEmail, $serialized);
        $this->assertStringNotContainsString($afterEmail, $serialized);
    }

    public function test_update_batch_validation_uses_the_resolved_candidate_not_clear_markers(): void
    {
        $first = $this->candidate([
            'display_name' => '批量更新候选人甲',
            'email' => 'candidate.batch-a@example.test',
            'mobile' => '+8613900000107',
        ]);
        $second = $this->candidate([
            'display_name' => '批量更新候选人乙',
            'email' => 'candidate.batch-b@example.test',
            'mobile' => '+8613900000108',
        ]);
        $context = $this->contextWithMode('update');

        $normalizedFirst = $this->handler->normalize($this->updateRow([
            'email' => 'candidate.batch-a@example.test',
            'mobile' => '__CLEAR__',
        ]), $context);
        $normalizedSecond = $this->handler->normalize($this->updateRow([
            'email' => 'candidate.batch-b@example.test',
            'mobile' => '__CLEAR__',
        ]), $context);

        $errors = $this->handler->validateBatch([
            ['source_row' => 2, 'normalized' => $normalizedFirst, 'error' => null],
            ['source_row' => 3, 'normalized' => $normalizedSecond, 'error' => null],
        ], $context);

        $this->assertSame([], $errors);

        $duplicate = $this->handler->normalize($this->updateRow([
            'email' => 'candidate.batch-a@example.test',
            'source' => '重复行',
        ]), $context);

        $errors = $this->handler->validateBatch([
            ['source_row' => 2, 'normalized' => $normalizedFirst, 'error' => null],
            ['source_row' => 3, 'normalized' => $duplicate, 'error' => null],
        ], $context);

        $this->assertSame('email', $errors[3]['field'] ?? null);
        $this->assertMatchesRegularExpression('/第 2 行/u', (string) ($errors[3]['message'] ?? ''));
        $this->assertSame((int) $first->id, (int) $normalizedFirst['candidate_id']);
        $this->assertSame((int) $second->id, (int) $normalizedSecond['candidate_id']);
    }

    public function test_invalid_email_without_a_resolvable_key_still_uses_the_create_stable_code(): void
    {
        $context = $this->contextWithMode('update');

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow([
                'display_name' => '无效邮箱候选人',
                'email' => 'not-an-email',
            ]), $context),
            'INVALID_EMAIL',
            'email',
        );
    }

    public function test_create_mode_still_creates_a_candidate(): void
    {
        $usersBefore = DB::table('users')->count();
        $employmentsBefore = DB::table('employments')->count();
        $context = $this->contextWithMode('create');

        $normalized = $this->handler->normalize([
            'display_name' => '创建模式候选人',
            'email' => 'candidate.create-regression@example.test',
            'mobile' => '+8613900000105',
            'source' => '招聘网站',
            'requisition_no' => '',
        ], $context);

        $this->assertSame('new', $this->handler->classify($normalized, $context)['action']);

        $result = $this->handler->commit($normalized, $context);

        $this->assertSame('new', $result['action']);
        $this->assertSame('candidate_import', $result['entity_type']);
        $this->assertGreaterThan(0, (int) $result['entity_id']);
        $this->assertDatabaseHas('candidates', [
            'display_name' => '创建模式候选人',
            'email' => 'candidate.create-regression@example.test',
            'source' => '招聘网站',
        ]);
        $this->assertNoIamUserOrEmploymentWasCreated($usersBefore, $employmentsBefore);
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function candidate(array $overrides = []): Candidate
    {
        $result = app(RecruitmentService::class)->createCandidate(
            $this->actAs()->userId(),
            array_merge([
                'display_name' => '合成候选人',
                'source' => '招聘网站',
            ], $overrides),
        );

        return Candidate::query()->findOrFail((int) $result['candidate_id']);
    }

    /**
     * @param  array<string, string>  $overrides
     * @return array<string, string>
     */
    private function updateRow(array $overrides = []): array
    {
        return array_merge([
            'display_name' => '',
            'email' => '',
            'mobile' => '',
            'source' => '',
            'requisition_no' => '',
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
            $this->assertNotSame('', $exception->getMessage());
        }
    }

    private function assertNoIamUserOrEmploymentWasCreated(int $usersBefore, int $employmentsBefore): void
    {
        $this->assertSame($usersBefore, DB::table('users')->count(), 'Candidate import must never create an IAM user.');
        $this->assertSame($employmentsBefore, DB::table('employments')->count(), 'Candidate import must never create an employment.');
        $this->assertSame(0, DB::table('employment_user_links')->count(), 'Candidate import must never link an IAM account.');
    }
}
