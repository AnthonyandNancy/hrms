<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAcknowledgement;
use App\Modules\Engagement\Models\NoticeAggregate;
use App\Modules\Engagement\Models\NoticeAudienceSnapshot;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

final class NoticeTrashLifecycleTest extends PeopleTestCase
{
    use EngagementFixture;

    public function test_draft_can_be_trashed_and_restored_without_losing_evidence(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Trashable draft',
            'body' => 'Draft body that can be moved to recoverable trash.',
            'audience' => 'ALL',
            'requiresAck' => true,
        ])->assertCreated()->json('data.id');

        $this->deleteJson("/v1/engagement/notices/{$noticeId}", ['reason' => 'Synthetic cleanup'])
            ->assertOk()
            ->assertJsonPath('data.is_current', true);

        $aggregate = NoticeAggregate::query()->whereKey($noticeId)->firstOrFail();
        $this->assertNotNull($aggregate->trashed_at);
        $this->assertSame('DRAFT', (string) $aggregate->trash_previous_status);
        $this->assertSame('Synthetic cleanup', (string) $aggregate->trash_reason);

        $this->getJson('/v1/engagement/notices?filter=trash')->dump()->assertOk();

        $this->postJson("/v1/engagement/notices/{$noticeId}/restore-trash")
            ->assertOk()
            ->assertJsonPath('data.status', 'DRAFT');

        $this->assertNull(NoticeAggregate::query()->whereKey($noticeId)->firstOrFail()->trashed_at);
        $this->assertSame(0, NoticeAudienceSnapshot::query()->count());
        $this->assertSame(0, NoticeAcknowledgement::query()->count());
    }

    public function test_trashed_draft_cannot_be_submitted_decided_published_retracted_archived_or_reminded(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(\App\Modules\Engagement\Contracts\NoticeApprovalPort::class, new class implements \App\Modules\Engagement\Contracts\NoticeApprovalPort
        {
            public function ensureTemplate(): void {}

            public function open(\App\Modules\Workflow\Contracts\WorkflowPrincipal $principal, int $noticeId, string $title, int $audienceCount, array $recipientUserIds, string $businessDate): array
            {
                return ['case_id' => 6001, 'case_no' => 'CASE-6001', 'status' => 'SUBMITTED'];
            }

            public function decide(\App\Modules\Workflow\Contracts\WorkflowPrincipal $principal, int $noticeId, int $caseId, string $action, string $comment, string $businessDate, ?string $reason = null): array
            {
                return ['case_id' => 6001, 'case_status' => 'APPROVED', 'effect_status' => 'NONE'];
            }

            public function statuses(array $caseIds): array
            {
                return array_fill_keys($caseIds, 'APPROVED');
            }

            public function find(int $caseId): array
            {
                return ['status' => 'APPROVED', 'payload' => []];
            }
        });
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Trashed lifecycle guard',
            'body' => 'Trashed drafts must not escape into approval or publication.',
            'audience' => 'ALL',
            'requiresAck' => false,
        ])->assertCreated()->json('data.id');

        $this->deleteJson("/v1/engagement/notices/{$noticeId}", ['reason' => 'Synthetic trash guard'])
            ->assertOk();

        $aggregate = NoticeAggregate::query()->whereKey($noticeId)->firstOrFail();
        $this->assertNotNull($aggregate->trashed_at);

        $this->postJson("/v1/engagement/notices/{$noticeId}/submit", [])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_TRASHED');
        $this->postJson("/v1/engagement/notices/{$noticeId}/decision", ['action' => 'APPROVE'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_TRASHED');
        $this->postJson("/v1/engagement/notices/{$noticeId}/publish", [])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_TRASHED');
        $this->postJson("/v1/engagement/notices/{$noticeId}/retract", [])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_TRASHED');
        $this->postJson("/v1/engagement/notices/{$noticeId}/archive", ['reason' => 'Synthetic trash archive'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_TRASHED');
        $this->postJson("/v1/engagement/notices/{$noticeId}/remind", [])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_TRASHED');

        $this->assertSame(Notice::STATUS_DRAFT, (string) Notice::query()->whereKey($noticeId)->value('status'));
        $this->assertSame(0, NoticeAudienceSnapshot::query()->count());
        $this->assertSame(0, NoticeAcknowledgement::query()->count());

        // Restore-trash is the only lifecycle command that succeeds on trash.
        $this->postJson("/v1/engagement/notices/{$noticeId}/restore-trash")
            ->assertOk()
            ->assertJsonPath('data.status', 'DRAFT');
    }

    public function test_published_notice_cannot_be_trashed(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $notice = Notice::query()->create([
            'title' => 'Published trash rejection',
            'body' => 'Published content must be retracted before trash.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_PUBLISHED,
            'requires_ack' => false,
            'audience_count' => 1,
        ]);

        $this->deleteJson("/v1/engagement/notices/{$notice->id}")
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_NOT_TRASHABLE');
    }

    public function test_archived_notice_cannot_be_trashed_and_archive_remains_distinct(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $notice = Notice::query()->create([
            'title' => 'Archived notice',
            'body' => 'Archived state is filing, not trash.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_ARCHIVED,
            'archive_previous_status' => Notice::STATUS_PUBLISHED,
            'archived_at' => '2026-11-23 01:00:00',
            'requires_ack' => false,
            'audience_count' => 1,
        ]);

        $this->deleteJson("/v1/engagement/notices/{$notice->id}")
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_NOT_TRASHABLE');

        $this->postJson("/v1/engagement/notices/{$notice->id}/restore")
            ->assertOk()
            ->assertJsonPath('data.status', 'PUBLISHED');
    }
}
