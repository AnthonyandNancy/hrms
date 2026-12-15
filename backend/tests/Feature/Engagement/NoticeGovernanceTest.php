<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Models\Notice;
use App\Shared\Observability\AuditRecorder;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

/**
 * Notice governance acceptance tests.
 *
 * Approval must be a real Workflow Case decision, audience previews must use
 * the live directory, and acknowledgement exports must be whitelisted and
 * leave sensitive-access evidence.
 */
final class NoticeGovernanceTest extends PeopleTestCase
{
    use EngagementFixture;

    public function test_rejected_notice_cannot_be_published_and_approval_is_a_workflow_decision(): void
    {
        $fixture = $this->workforceFixture();
        $this->assignCaseApprover($fixture['user_a_id']);

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $created = $this->postJson('/v1/engagement/notices', [
            'title' => 'Governed synthetic notice',
            'body' => 'Synthetic body that requires an independent workflow decision.',
            'audience' => 'ALL',
            'audienceLabel' => 'All employees',
            'requiresAck' => true,
        ], ['Idempotency-Key' => 'notice-governed-create'])
            ->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT')
            ->json('data');

        $noticeId = (int) $created['id'];
        $submitted = $this->postJson("/v1/engagement/notices/{$noticeId}/submit", [], ['Idempotency-Key' => 'notice-governed-submit'])
            ->assertCreated()
            ->assertJsonPath('data.status', 'PENDING_APPROVAL')
            ->json('data');
        $caseId = (int) $submitted['approval_case_id'];
        $this->assertGreaterThan(0, $caseId);
        $this->assertDatabaseHas('cases', [
            'id' => $caseId,
            'subject_type' => 'notice',
            'subject_id' => $noticeId,
        ]);

        $this->actAs($fixture['user_a_id'], $fixture['employment_b_id']);
        $this->authorizer->deniedCapabilities = ['workflow.case.decide'];
        $this->postJson("/v1/engagement/notices/{$noticeId}/decision", [
            'action' => 'REJECT',
            'comment' => 'Synthetic decision without current case authority.',
        ], ['Idempotency-Key' => 'notice-decision-without-case-authority'])->assertNotFound();
        $this->assertDatabaseCount('decisions', 0);
        $this->assertDatabaseHas('notices', ['id' => $noticeId, 'status' => 'PENDING_APPROVAL']);
        $this->authorizer->deniedCapabilities = [];

        $this->postJson("/v1/engagement/notices/{$noticeId}/decision", [
            'action' => 'REJECT',
            'comment' => 'Synthetic rejection for governance test.',
        ], ['Idempotency-Key' => 'notice-decision-reject'])
            ->assertOk()
            ->assertJsonPath('data.notice_status', 'REJECTED')
            ->assertJsonPath('data.application_status', 'REJECTED');

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $this->postJson("/v1/engagement/notices/{$noticeId}/publish", [], ['Idempotency-Key' => 'notice-publish-rejected'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_NOT_APPROVED');

        $this->assertSame('REJECTED', (string) Notice::query()->whereKey($noticeId)->value('status'));
    }

    public function test_approved_notice_requires_an_approved_case_before_publication(): void
    {
        $fixture = $this->workforceFixture();
        $this->assignCaseApprover($fixture['user_a_id']);

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Approvable synthetic notice',
            'body' => 'Synthetic body that waits for an approved workflow case.',
            'audience' => 'ALL',
            'audienceLabel' => 'All employees',
            'requiresAck' => false,
        ], ['Idempotency-Key' => 'notice-approved-create'])->json('data.id');
        $this->postJson("/v1/engagement/notices/{$noticeId}/submit", [], ['Idempotency-Key' => 'notice-approved-submit'])->assertCreated();

        $this->actAs($fixture['user_a_id'], $fixture['employment_b_id']);
        $this->postJson("/v1/engagement/notices/{$noticeId}/decision", [
            'action' => 'APPROVE',
            'comment' => 'Synthetic approval for governance test.',
        ], ['Idempotency-Key' => 'notice-decision-approve'])
            ->assertOk()
            ->assertJsonPath('data.notice_status', 'APPROVED')
            ->assertJsonPath('data.application_status', 'APPROVED');

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $this->postJson("/v1/engagement/notices/{$noticeId}/publish", [], ['Idempotency-Key' => 'notice-publish-approved'])
            ->assertOk()
            ->assertJsonPath('data.status', 'PUBLISHED');

        $this->assertDatabaseHas('notices', ['id' => $noticeId, 'status' => 'PUBLISHED']);
    }

    public function test_audience_preview_uses_live_membership_not_a_stored_guess(): void
    {
        $fixture = $this->workforceFixture();

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Org A audience preview',
            'body' => 'Synthetic org audience preview body.',
            'audience' => 'ORG',
            'audienceLabel' => 'Org A only',
            'orgUnitIds' => [$fixture['org_a_id']],
            'requiresAck' => false,
        ], ['Idempotency-Key' => 'notice-audience-create'])->json('data.id');

        $preview = $this->getJson("/v1/engagement/notices/{$noticeId}/audience")
            ->assertOk()
            ->assertJsonPath('data.audienceType', 'ORG')
            ->assertJsonPath('data.recipientCount', 1)
            ->json('data');

        $this->assertSame([$fixture['user_a_id']], $preview['recipientUserIds']);
    }

    public function test_read_details_and_export_are_whitelisted_and_audited(): void
    {
        $fixture = $this->workforceFixture();

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Acknowledgement evidence notice',
            'body' => 'Synthetic notice used to prove acknowledgement evidence.',
            'audience' => 'ALL',
            'audienceLabel' => 'All employees',
            'requiresAck' => true,
        ], ['Idempotency-Key' => 'notice-reads-create'])->json('data.id');
        $this->publishNoticeForGovernance($noticeId, $fixture['user_a_id']);

        $this->actAs($fixture['user_a_id'], $fixture['employment_a_id']);
        $this->postJson("/v1/engagement/notices/{$noticeId}/acknowledge")->assertOk();

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $this->getJson("/v1/engagement/notices/{$noticeId}/reads")
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.user_id', $fixture['user_a_id']);

        $this->getJson("/v1/engagement/notices/{$noticeId}/reads/export?fields=user_id,acknowledged_at")
            ->assertOk()
            ->assertJsonPath('data.fields', ['user_id', 'acknowledged_at'])
            ->assertJsonPath('data.row_count', 1)
            ->assertJsonPath('data.rows.0.user_id', $fixture['user_a_id']);

        $audit = DB::table('audit_events')
            ->where('action', 'sensitive_field_access')
            ->where('aggregate_type', 'notice_acknowledgement')
            ->orderByDesc('id')
            ->first();

        $this->assertNotNull($audit);
        $metadata = json_decode((string) $audit->metadata_json, true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame(['user_id', 'acknowledged_at'], $metadata['fields']);
        $this->assertSame($noticeId, $metadata['notice_id']);

        $this->getJson("/v1/engagement/notices/{$noticeId}/reads/export?fields=user_id,id_number")
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'EXPORT_FIELD_NOT_ALLOWED');
    }

    public function test_templates_archive_and_restore_use_real_persisted_state(): void
    {
        $fixture = $this->workforceFixture();

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $this->postJson('/v1/engagement/notice-templates', [
            'code' => 'PAYROLL_REMINDER',
            'name' => 'Payroll reminder',
            'body_template' => 'Payroll for {{period}} is scheduled.',
            'variables' => ['period'],
        ], ['Idempotency-Key' => 'notice-template-1'])
            ->assertCreated()
            ->assertJsonPath('data.code', 'PAYROLL_REMINDER')
            ->assertJsonPath('data.version', 1);

        $this->getJson('/v1/engagement/notice-templates')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.code', 'PAYROLL_REMINDER');

        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Archival synthetic notice',
            'body' => 'Synthetic body used for archive and restore.',
            'audience' => 'ALL',
            'audienceLabel' => 'All employees',
            'requiresAck' => false,
        ], ['Idempotency-Key' => 'notice-archive-create'])->json('data.id');
        $this->publishNoticeForGovernance($noticeId, $fixture['user_a_id']);

        $this->postJson("/v1/engagement/notices/{$noticeId}/archive", [
            'reason' => 'Synthetic retention window completed.',
        ], ['Idempotency-Key' => 'notice-archive'])
            ->assertOk()
            ->assertJsonPath('data.status', 'ARCHIVED');

        $this->getJson('/v1/engagement/notices/archive')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.id', $noticeId);

        // V3-B5: the manager view must still list the archived notice, otherwise
        // the restore control disappears on reload and restore is unreachable.
        $managed = $this->getJson('/v1/engagement/notices?filter=managed')
            ->assertOk();
        $managedIds = array_column($managed->json('data.items') ?? [], 'id');
        $this->assertContains($noticeId, $managedIds, 'managed view must include archived notices');

        $this->postJson("/v1/engagement/notices/{$noticeId}/restore", [], ['Idempotency-Key' => 'notice-restore'])
            ->assertOk()
            ->assertJsonPath('data.status', 'PUBLISHED');
    }

    public function test_utf8_notice_body_preserves_every_character_across_governance_projection_and_revision_readback(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $body = "公告第一行：公\r\n第二行 😀 emoji\r第三行\u{2028}第四行\u{2029}末行";
        $expectedLines = ['公告第一行：公', '第二行 😀 emoji', '第三行', '第四行', '末行'];

        $created = $this->postJson('/v1/engagement/notices', [
            'title' => 'UTF-8 synthetic notice',
            'body' => $body,
            'audience' => 'ALL',
            'audienceLabel' => 'All employees',
            'requiresAck' => false,
        ], ['Idempotency-Key' => 'notice-utf8-create'])
            ->assertCreated()
            ->assertJsonPath('data.body', $expectedLines)
            ->json('data');
        $noticeId = (int) $created['id'];

        $this->getJson("/v1/engagement/notices/{$noticeId}/revisions")
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.body', $expectedLines);

        $this->getJson("/v1/engagement/notices/{$noticeId}")
            ->assertOk()
            ->assertJsonPath('data.body', $expectedLines);

        $this->assertSame($body, (string) Notice::query()->whereKey($noticeId)->value('body'));
        $this->assertSame($expectedLines, json_decode(
            (string) DB::table('idempotency_keys')
                ->where('scope', 'CMD:engagement.notice.create')
                ->where('key', 'notice-utf8-create')
                ->value('response_body_json'),
            true,
            flags: JSON_THROW_ON_ERROR,
        )['body']);
    }

    public function test_utf8_projection_failure_rolls_back_business_and_idempotency_ledger_then_allows_same_key_retry(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $failingAudit = new class implements AuditRecorder
        {
            public bool $fail = true;

            public function record(
                ?int $actorUserId,
                string $action,
                string $aggregateType,
                int|string $aggregateId,
                array $before = [],
                array $after = [],
                array $metadata = [],
            ): void {
                if ($this->fail) {
                    throw new RuntimeException('Synthetic audit failure after notice write.');
                }
            }
        };
        $this->app->instance(AuditRecorder::class, $failingAudit);
        $payload = [
            'title' => 'Rollback synthetic notice',
            'body' => "第一行：公\r\n第二行 😀\n第三行",
            'audience' => 'ALL',
            'audienceLabel' => 'All employees',
            'requiresAck' => false,
        ];
        $headers = ['Idempotency-Key' => 'notice-utf8-rollback'];
        $noticesBefore = DB::table('notices')->count();
        $this->withoutExceptionHandling();

        try {
            $this->postJson('/v1/engagement/notices', $payload, $headers);
            $this->fail('The injected audit failure must abort the command.');
        } catch (RuntimeException $exception) {
            $this->assertSame('Synthetic audit failure after notice write.', $exception->getMessage());
        }

        $this->assertSame($noticesBefore, DB::table('notices')->count());
        $this->assertDatabaseMissing('idempotency_keys', [
            'scope' => 'CMD:engagement.notice.create',
            'key' => 'notice-utf8-rollback',
        ]);

        $failingAudit->fail = false;
        $retried = $this->postJson('/v1/engagement/notices', $payload, $headers)
            ->assertCreated()
            ->assertJsonPath('data.body', ['第一行：公', '第二行 😀', '第三行'])
            ->json('data');
        $this->assertSame($noticesBefore + 1, DB::table('notices')->count());
        $this->assertDatabaseHas('idempotency_keys', [
            'scope' => 'CMD:engagement.notice.create',
            'key' => 'notice-utf8-rollback',
            'status' => 'COMPLETED',
        ]);

        $replayed = $this->postJson('/v1/engagement/notices', $payload, $headers)
            ->assertOk()
            ->assertJsonPath('data.id', (int) $retried['id'])
            ->json('data');
        $this->assertSame((int) $retried['id'], (int) $replayed['id']);
        $this->assertSame($noticesBefore + 1, DB::table('notices')->count());
    }

    public function test_notice_author_and_published_time_are_distinguished_from_draft_schedule_across_governance_and_workspace(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $managerName = (string) \App\Modules\IAM\Models\User::query()->whereKey($fixture['manager_id'])->value('username');
        $planned = '2026-11-30T09:30:00Z';

        $draft = $this->postJson('/v1/engagement/notices', [
            'title' => 'Scheduled synthetic notice',
            'body' => 'Synthetic scheduled body.',
            'audience' => 'ALL',
            'audienceLabel' => 'All employees',
            'requiresAck' => false,
            'publishAt' => $planned,
        ], ['Idempotency-Key' => 'notice-metadata-scheduled'])
            ->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT')
            ->assertJsonPath('data.authorName', $managerName)
            ->assertJsonPath('data.scheduledAt', $planned)
            ->assertJsonPath('data.publishedAt', null)
            ->json('data');
        $noticeId = (int) $draft['id'];

        $this->assertEqualsCanonicalizing(
            [$noticeId],
            array_column($this->getJson('/v1/engagement/notices?filter=managed&status=DRAFT')->assertOk()->json('data.items'), 'id'),
        );
        /** @var list<array<string, mixed>> $managedNotices */
        $managedNotices = $this->getJson('/v1/engagement/notices?filter=managed')->assertOk()->json('data.items');
        $managedDraft = collect($managedNotices)->firstWhere('id', $noticeId);
        $this->assertSame($managerName, $managedDraft['authorName']);
        $this->assertSame($planned, $managedDraft['scheduledAt']);
        $this->assertNull($managedDraft['publishedAt']);
        $revisionDraft = $this->getJson("/v1/engagement/notices/{$noticeId}/revisions")
            ->assertOk()
            ->json('data.items.0');
        $this->assertSame($managerName, $revisionDraft['authorName']);
        $this->assertSame($planned, $revisionDraft['scheduledAt']);
        $this->assertNull($revisionDraft['publishedAt']);

        $this->publishNoticeForGovernance($noticeId, $fixture['user_a_id']);
        $published = $this->getJson("/v1/engagement/notices/{$noticeId}")->assertOk()->json('data');
        $this->assertSame($managerName, $published['authorName']);
        $this->assertNotNull($published['publishedAt']);
        $this->assertSame($planned, $published['scheduledAt']);
        $this->assertSame($this->clock->now()->toIso8601ZuluString(), $published['publishedAt']);
        $this->assertNotSame($published['publishedAt'], $published['scheduledAt']);

        $this->postJson("/v1/engagement/notices/{$noticeId}/retract", [], ['Idempotency-Key' => 'notice-metadata-retract'])
            ->assertOk()
            ->assertJsonPath('data.publishedAt', $published['publishedAt'])
            ->assertJsonPath('data.authorName', $managerName);

        $this->postJson("/v1/engagement/notices/{$noticeId}/archive", [
            'reason' => 'Synthetic metadata retention.',
        ], ['Idempotency-Key' => 'notice-metadata-archive'])
            ->assertOk()
            ->assertJsonPath('data.status', 'ARCHIVED')
            ->assertJsonPath('data.publishedAt', $published['publishedAt'])
            ->assertJsonPath('data.authorName', $managerName);

        $this->postJson("/v1/engagement/notices/{$noticeId}/restore", [], ['Idempotency-Key' => 'notice-metadata-restore'])
            ->assertOk()
            ->assertJsonPath('data.status', 'RETRACTED')
            ->assertJsonPath('data.publishedAt', $published['publishedAt'])
            ->assertJsonPath('data.authorName', $managerName);
    }

    public function test_unknown_author_is_explicit_and_future_scheduled_effect_does_not_claim_a_published_time(): void
    {
        $fixture = $this->workforceFixture();
        $notice = Notice::query()->create([
            'title' => 'Unknown author future notice',
            'body' => 'Synthetic future schedule.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-12-31T00:00:00Z',
            'planned_publish_at' => '2026-12-31T00:00:00Z',
            'created_by' => 999999,
            'status' => Notice::STATUS_DRAFT,
            'requires_ack' => false,
            'audience_count' => 0,
        ]);
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $payload = $this->getJson('/v1/engagement/notices/'.(int) $notice->id)->assertOk()->json('data');
        $this->assertSame('未知账号', $payload['authorName']);
        $this->assertNull($payload['publishedAt']);
        $this->assertSame('2026-12-31T00:00:00Z', $payload['scheduledAt']);

        $notice->forceFill(['status' => Notice::STATUS_PUBLISHED])->save();
        $published = $this->getJson('/v1/engagement/notices/'.(int) $notice->id)->assertOk()->json('data');
        $this->assertSame('SCHEDULED', $published['effect_status']);
        $this->assertNull($published['publishedAt']);
        $this->assertSame('2026-12-31T00:00:00Z', $published['scheduledAt']);
    }

    private function publishNoticeForGovernance(int $noticeId, int $approverId): void
    {
        $managerId = (int) Notice::query()->whereKey($noticeId)->value('created_by');
        $this->assignCaseApprover($approverId);
        $this->postJson("/v1/engagement/notices/{$noticeId}/submit", [], ['Idempotency-Key' => 'governance-submit-'.bin2hex(random_bytes(4))])->assertCreated();
        $this->actAs($approverId);
        $this->postJson("/v1/engagement/notices/{$noticeId}/decision", ['action' => 'APPROVE', 'comment' => 'Synthetic fixture approval.'], ['Idempotency-Key' => 'governance-approve-'.bin2hex(random_bytes(4))])->assertOk();
        $this->actAs($managerId);
        $this->postJson("/v1/engagement/notices/{$noticeId}/publish", [], ['Idempotency-Key' => 'governance-publish-'.bin2hex(random_bytes(4))])->assertOk();
    }
}
