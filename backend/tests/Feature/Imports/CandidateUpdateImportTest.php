<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Imports\Models\ImportJob;
use App\Modules\Platform\Imports\Models\ImportRow;
use App\Modules\Talent\Imports\CandidateImportHandler;
use App\Modules\Talent\Models\Candidate;
use App\Modules\Talent\Models\CandidateApplication;
use App\Modules\Talent\Models\CandidateConversion;
use App\Modules\Talent\Models\Requisition;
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
        ], $candidate), $context);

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
        ], $candidate), $context);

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
        ], $candidate), $context);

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
        $candidate = $this->candidate([
            'display_name' => '不可清空姓名',
            'email' => 'candidate.clear-name@example.test',
        ]);
        $context = $this->contextWithMode('update');

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow([
                'display_name' => '__CLEAR__',
                'email' => 'candidate.clear-name@example.test',
            ], $candidate), $context),
            'IMPORT_CLEAR_NOT_ALLOWED',
            'display_name',
        );
    }

    public function test_update_mode_rejects_an_unknown_candidate_key(): void
    {
        $context = $this->contextWithMode('update');

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow([
                'candidate_key' => '999999',
                'display_name' => '不存在候选人',
                'email' => 'candidate.missing@example.test',
            ]), $context),
            'CANDIDATE_NOT_FOUND',
            'candidate_key',
        );
    }

    public function test_update_mode_requires_a_candidate_key(): void
    {
        $context = $this->contextWithMode('update');

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow([
                'display_name' => '缺少候选人编号',
                'email' => 'candidate.missing-key@example.test',
            ]), $context),
            'CANDIDATE_KEY_REQUIRED',
            'candidate_key',
        );
    }

    public function test_tampered_candidate_id_cannot_retarget_a_contactless_update(): void
    {
        $service = app(RecruitmentService::class);
        $actorUserId = $this->actAs()->userId();
        $candidateA = $this->candidate([
            'display_name' => '无联系方式候选人甲',
            'email' => 'candidate.contactless.a@example.test',
            'source' => '来源甲',
        ]);
        $candidateB = $this->candidate([
            'display_name' => '无联系方式候选人乙',
            'email' => 'candidate.contactless.b@example.test',
            'source' => '来源乙',
        ]);

        // Build two candidates with null email/mobile hashes. Both writes go
        // through the owning service; the second one cannot be created
        // contactless directly because the legacy create dedupe treats an
        // empty contact predicate as a duplicate.
        foreach ([$candidateA, $candidateB] as $candidate) {
            $service->updateCandidate($actorUserId, (int) $candidate->id, [
                'email' => null,
                'mobile' => null,
            ]);
        }

        $candidateA->refresh();
        $candidateB->refresh();
        $this->assertNull($candidateA->email_hash);
        $this->assertNull($candidateA->mobile_hash);
        $this->assertNull($candidateB->email_hash);
        $this->assertNull($candidateB->mobile_hash);

        $context = $this->contextWithMode('update');
        $normalized = $this->handler->normalize($this->updateRow([
            'candidate_key' => (string) $candidateA->id,
            'display_name' => '篡改标识不应更新',
            'source' => '篡改来源',
        ], $candidateA), $context);

        $this->assertSame((int) $candidateA->id, (int) $normalized['candidate_id']);
        $this->assertSame((string) $candidateA->id, (string) $normalized['candidate_key']);

        // Simulate a forged persisted normalized_json: the stable key still
        // names A, while the resolved id is retargeted to B.
        $normalized['candidate_id'] = (int) $candidateB->id;

        $before = DB::table('candidates')
            ->whereIn('id', [(int) $candidateA->id, (int) $candidateB->id])
            ->orderBy('id')
            ->get()
            ->map(static fn (object $row): array => (array) $row)
            ->all();

        // Commit is asserted first so its locked guard is independently
        // mutation-testable, not masked by the earlier classify check.
        $this->assertRowError(
            fn (): array => $this->handler->commit($normalized, $context),
            'CANDIDATE_NOT_FOUND',
            'candidate_key',
            '更新模式下候选人标识与记录不一致。',
        );

        $this->assertRowError(
            fn (): array => $this->handler->classify($normalized, $context),
            'CANDIDATE_NOT_FOUND',
            'candidate_key',
            '更新模式下候选人标识与记录不一致。',
        );

        $after = DB::table('candidates')
            ->whereIn('id', [(int) $candidateA->id, (int) $candidateB->id])
            ->orderBy('id')
            ->get()
            ->map(static fn (object $row): array => (array) $row)
            ->all();

        $this->assertSame($before, $after);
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
        ], $candidate), $context);

        $this->assertSame('update', $this->handler->classify($normalized, $context)['action']);

        $candidate->forceFill([
            'status' => 'CONVERTED',
            'linked_person_id' => 880001,
        ])->save();

        $this->assertRowError(
            fn (): array => $this->handler->commit($normalized, $context),
            'CANDIDATE_ALREADY_CONVERTED',
            'candidate_key',
        );

        $this->assertSame(
            '转换前候选人',
            (string) DB::table('candidates')->where('id', $candidate->id)->value('display_name'),
        );
    }

    public function test_classify_rejects_an_already_converted_candidate(): void
    {
        $candidate = $this->candidate([
            'display_name' => '已转换预览候选人',
            'email' => 'candidate.classify-converted@example.test',
        ]);
        $candidate->forceFill([
            'status' => 'CONVERTED',
            'linked_person_id' => 880011,
        ])->save();
        $context = $this->contextWithMode('update');

        $normalized = $this->handler->normalize($this->updateRow([
            'display_name' => '不可预览更新',
            'email' => 'candidate.classify-converted@example.test',
        ], $candidate), $context);

        $this->assertRowError(
            fn (): array => $this->handler->classify($normalized, $context),
            'CANDIDATE_ALREADY_CONVERTED',
            'candidate_key',
        );

        $this->assertSame(
            '已转换预览候选人',
            (string) DB::table('candidates')->where('id', $candidate->id)->value('display_name'),
        );
    }

    public function test_classify_treats_a_candidate_conversion_row_as_converted_without_status_or_person_link(): void
    {
        $candidate = $this->candidate([
            'display_name' => '仅转换记录候选人',
            'email' => 'candidate.conversion-only@example.test',
        ]);
        $this->assertSame('NEW', (string) $candidate->status);
        $this->assertNull($candidate->linked_person_id);

        CandidateConversion::query()->create([
            'candidate_id' => (int) $candidate->id,
            'employment_id' => 880021,
            'person_id' => 880022,
            'offer_id' => 880023,
            'org_unit_id' => 880024,
            'employee_no' => 'SYN-CONVERSION-ONLY-01',
            'onboarding_case_id' => 880025,
            'status' => 'COMPLETED',
            'recorded_at' => $this->clock->now(),
        ]);

        $context = $this->contextWithMode('update');
        $normalized = $this->handler->normalize($this->updateRow([
            'display_name' => '不应更新',
            'email' => 'candidate.conversion-only@example.test',
        ], $candidate), $context);

        $this->assertRowError(
            fn (): array => $this->handler->classify($normalized, $context),
            'CANDIDATE_ALREADY_CONVERTED',
            'candidate_key',
        );
    }

    public function test_a_real_requisition_change_is_rejected_while_the_current_requisition_is_accepted(): void
    {
        $current = $this->requisition('REQ-CANDIDATE-CURRENT');
        $replacement = $this->requisition('REQ-CANDIDATE-REPLACEMENT');
        $candidate = $this->candidate([
            'display_name' => '需求不可变候选人',
            'email' => 'candidate.requisition@example.test',
        ]);
        CandidateApplication::query()->create([
            'candidate_id' => (int) $candidate->id,
            'requisition_id' => (int) $current->id,
            'stage' => 'NEW',
            'status' => 'ACTIVE',
            'source' => 'TEST',
            'recorded_at' => $this->clock->now(),
        ]);
        $context = $this->contextWithMode('update');

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow([
                'display_name' => '需求不可变候选人',
                'email' => 'candidate.requisition@example.test',
                'requisition_no' => (string) $replacement->requisition_no,
            ], $candidate), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'requisition_no',
        );

        $normalized = $this->handler->normalize($this->updateRow([
            'display_name' => '需求不可变候选人',
            'email' => 'candidate.requisition@example.test',
            'requisition_no' => (string) $current->requisition_no,
        ], $candidate), $context);

        $this->assertSame((int) $candidate->id, (int) $normalized['candidate_id']);
    }

    public function test_commit_rejects_a_concurrent_contact_rekey_and_leaves_the_candidate_unchanged(): void
    {
        $originalEmail = 'candidate.concurrency.before@example.test';
        $concurrentEmail = 'candidate.concurrency.after@example.test';
        $candidate = $this->candidate([
            'display_name' => '并发联系人候选人',
            'email' => $originalEmail,
            'mobile' => '+8613900000201',
        ]);
        $context = $this->contextWithMode('update');

        $normalized = $this->handler->normalize($this->updateRow([
            'display_name' => '并发更新不应落库',
            'email' => $originalEmail,
            'mobile' => '+8613900000201',
        ], $candidate), $context);

        // Simulate another writer re-keying the contact after preview but
        // before this row acquires the owning service lock.
        $candidate->forceFill([
            'email' => $concurrentEmail,
            'email_hash' => $this->contactHash($concurrentEmail),
        ])->save();

        $this->assertRowError(
            fn (): array => $this->handler->commit($normalized, $context),
            'CANDIDATE_CONTACT_CHANGED',
            'candidate_key',
        );

        $stored = Candidate::query()->findOrFail((int) $candidate->id);
        $this->assertSame('并发联系人候选人', (string) $stored->display_name);
        $this->assertSame($concurrentEmail, (string) $stored->email);
        $this->assertSame($this->contactHash($concurrentEmail), (string) $stored->email_hash);
    }

    public function test_candidate_key_can_rekey_email_and_mobile_in_one_row(): void
    {
        $candidate = $this->candidate([
            'display_name' => '双联系方式更新候选人',
            'email' => 'candidate.rekey.before@example.test',
            'mobile' => '+8613900000202',
        ]);
        $context = $this->contextWithMode('update');

        $normalized = $this->handler->normalize($this->updateRow([
            'candidate_key' => (string) $candidate->id,
            'email' => 'candidate.rekey.after@example.test',
            'mobile' => '+8613900000203',
        ]), $context);

        $preview = $this->handler->classify($normalized, $context);
        $this->assertSame('update', $preview['action']);
        $this->assertSame('set', $preview['summary']['new']['email']);
        $this->assertSame('set', $preview['summary']['new']['mobile']);

        $result = $this->handler->commit($normalized, $context);
        $this->assertSame('update', $result['action']);

        $stored = Candidate::query()->findOrFail((int) $candidate->id);
        $this->assertSame('candidate.rekey.after@example.test', (string) $stored->email);
        $this->assertSame('+8613900000203', $stored->getAttribute('mobile_ciphertext'));
        $this->assertSame($this->contactHash('candidate.rekey.after@example.test'), (string) $stored->email_hash);
        $this->assertSame($this->contactHash('+8613900000203'), (string) $stored->mobile_hash);
    }

    public function test_candidate_key_can_clear_both_contacts_in_one_row(): void
    {
        $candidate = $this->candidate([
            'display_name' => '清空双联系方式候选人',
            'email' => 'candidate.clear-both@example.test',
            'mobile' => '+8613900000204',
        ]);
        $context = $this->contextWithMode('update');

        $normalized = $this->handler->normalize($this->updateRow([
            'candidate_key' => (string) $candidate->id,
            'email' => '__CLEAR__',
            'mobile' => '__CLEAR__',
        ]), $context);

        $preview = $this->handler->classify($normalized, $context);
        $this->assertSame('update', $preview['action']);
        $this->assertSame('clear', $preview['summary']['new']['email']);
        $this->assertSame('clear', $preview['summary']['new']['mobile']);

        $result = $this->handler->commit($normalized, $context);
        $this->assertSame('update', $result['action']);

        $stored = Candidate::query()->findOrFail((int) $candidate->id);
        $this->assertNull($stored->email);
        $this->assertNull($stored->getAttribute('mobile_ciphertext'));
        $this->assertNull($stored->email_hash);
        $this->assertNull($stored->mobile_hash);
    }

    public function test_create_job_preview_is_sanitized_and_still_commits(): void
    {
        $email = 'create.preview.pii@example.test';
        $mobile = '+8613900000205';
        $csv = implode("\n", [
            '"候选人编号","姓名","邮箱","手机号","来源","招聘需求编号"',
            '"","创建预览候选人","'.$email.'","'.$mobile.'","招聘网站",""',
        ])."\n";

        $jobId = (int) $this->postFiles('/v1/imports/jobs', [
            'type' => 'candidates',
            'mode' => 'create',
        ], [
            'file' => $this->fakeUpload('candidates-create-preview.csv', $csv),
        ], [
            'Idempotency-Key' => 'candidate-create-preview-pii-upload',
        ])->assertCreated()->json('data.id');

        $validated = $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'candidate-create-preview-pii-validate',
        ])->assertOk()
            ->assertJsonPath('data.status', 'READY')
            ->assertJsonPath('data.preview.new', 1)
            ->assertJsonPath('data.rows.0.external_key', fn (mixed $key): bool => is_string($key) && str_starts_with($key, 'candidate:'));

        $job = ImportJob::query()->findOrFail($jobId);
        $row = ImportRow::query()->where('job_id', $jobId)->firstOrFail();

        $this->assertStringStartsWith('candidate:', (string) $row->external_key);
        $this->assertStringNotContainsString($email, (string) $row->external_key);
        $this->assertStringNotContainsString($mobile, (string) $row->external_key);

        foreach ([$job->preview_json, $row->preview_json] as $payload) {
            $serialized = json_encode($payload, JSON_THROW_ON_ERROR);
            $this->assertStringNotContainsString($email, $serialized);
            $this->assertStringNotContainsString($mobile, $serialized);
        }

        $validateBody = (string) $validated->getContent();
        $this->assertStringNotContainsString($email, $validateBody);
        $this->assertStringNotContainsString($mobile, $validateBody);

        $detailBody = (string) $this->getJson("/v1/imports/jobs/{$jobId}")
            ->assertOk()
            ->assertJsonPath('data.preview.rows.0.external_key', fn (mixed $key): bool => is_string($key) && str_starts_with($key, 'candidate:'))
            ->getContent();
        $this->assertStringNotContainsString($email, $detailBody);
        $this->assertStringNotContainsString($mobile, $detailBody);

        $this->postJson("/v1/imports/jobs/{$jobId}/commit", [
            'preview_hash' => (string) $validated->json('data.preview_hash'),
        ], [
            'Idempotency-Key' => 'candidate-create-preview-pii-commit',
        ])->assertOk()
            ->assertJsonPath('data.status', 'SUCCEEDED')
            ->assertJsonPath('data.committed_rows', 1);

        $this->assertDatabaseHas('candidates', [
            'display_name' => '创建预览候选人',
            'email' => $email,
        ]);
    }

    public function test_invalid_email_uses_the_create_path_stable_row_error(): void
    {
        $candidate = $this->candidate([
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
            ], $candidate), $context),
            'INVALID_EMAIL',
            'email',
        );
    }

    public function test_update_preview_is_persisted_without_raw_contact_plaintext(): void
    {
        $email = 'preview.candidate.before@example.test';
        $mobile = '+8613900000104';
        $candidate = $this->candidate([
            'display_name' => '预览候选人',
            'email' => $email,
            'mobile' => $mobile,
        ]);
        $csv = implode("\n", [
            '"候选人编号","姓名","邮箱","手机号","来源","招聘需求编号"',
            '"'.$candidate->id.'","预览候选人更新","'.$email.'","__CLEAR__","内部推荐",""',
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
        ], $candidate), $context);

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
        ], $candidate), $context);

        $this->handler->commit($normalized, $context);

        $event = DB::table('audit_events')
            ->where('action', 'talent.candidate.updated')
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
        ], $first), $context);
        $normalizedSecond = $this->handler->normalize($this->updateRow([
            'email' => 'candidate.batch-b@example.test',
            'mobile' => '__CLEAR__',
        ], $second), $context);

        $errors = $this->handler->validateBatch([
            ['source_row' => 2, 'normalized' => $normalizedFirst, 'error' => null],
            ['source_row' => 3, 'normalized' => $normalizedSecond, 'error' => null],
        ], $context);

        $this->assertSame([], $errors);

        $duplicate = $this->handler->normalize($this->updateRow([
            'email' => 'candidate.batch-a@example.test',
            'source' => '重复行',
        ], $first), $context);

        $errors = $this->handler->validateBatch([
            ['source_row' => 2, 'normalized' => $normalizedFirst, 'error' => null],
            ['source_row' => 3, 'normalized' => $duplicate, 'error' => null],
        ], $context);

        $this->assertSame('candidate_key', $errors[3]['field'] ?? null);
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
    private function updateRow(array $overrides = [], ?Candidate $candidate = null): array
    {
        return array_merge([
            'candidate_key' => $candidate !== null ? (string) $candidate->id : '',
            'display_name' => '',
            'email' => '',
            'mobile' => '',
            'source' => '',
            'requisition_no' => '',
        ], $overrides);
    }

    private function requisition(string $number): Requisition
    {
        $org = $this->scenario()->orgUnit('ORG-'.$number);

        return Requisition::query()->create([
            'org_unit_id' => (int) $org->id,
            'requisition_no' => $number,
            'title' => 'Synthetic '.$number,
            'status' => 'APPROVED',
            'headcount' => 1,
            'budget_minor' => 12000000,
            'budget_currency' => 'CNY',
            'recorded_at' => $this->clock->now(),
        ]);
    }

    private function contactHash(string $value): string
    {
        return hash_hmac('sha256', $value, (string) config('hrms.pii_hmac_key'));
    }

    private function assertRowError(callable $callback, string $code, string $field, ?string $message = null): void
    {
        try {
            $callback();
            $this->fail('Expected an ImportRowException.');
        } catch (ImportRowException $exception) {
            $this->assertSame($code, $exception->errorCode);
            $this->assertSame($field, $exception->field);
            $this->assertNotSame('', $exception->getMessage());

            if ($message !== null) {
                $this->assertSame($message, $exception->getMessage());
            }
        }
    }

    private function assertNoIamUserOrEmploymentWasCreated(int $usersBefore, int $employmentsBefore): void
    {
        $this->assertSame($usersBefore, DB::table('users')->count(), 'Candidate import must never create an IAM user.');
        $this->assertSame($employmentsBefore, DB::table('employments')->count(), 'Candidate import must never create an employment.');
        $this->assertSame(0, DB::table('employment_user_links')->count(), 'Candidate import must never link an IAM account.');
    }
}
