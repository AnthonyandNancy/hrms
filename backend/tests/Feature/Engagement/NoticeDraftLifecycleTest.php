<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAcknowledgement;
use App\Modules\Engagement\Models\NoticeAggregate;
use App\Modules\Engagement\Models\NoticeAudienceSnapshot;
use App\Modules\Engagement\Services\NoticeGovernanceService;
use Illuminate\Support\Facades\DB;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

/**
 * Draft authoring and immutable revision behavior.
 */
final class NoticeDraftLifecycleTest extends PeopleTestCase
{
    use EngagementFixture;

    public function test_create_persists_a_draft_without_publishing_or_notifying(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $created = $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic draft notice',
            'body' => 'Synthetic draft body that must not publish.',
            'audience' => 'ALL',
            'audienceLabel' => 'All employees',
            'requiresAck' => true,
        ], ['Idempotency-Key' => 'notice-draft-create'])
            ->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT')
            ->json('data');

        $notice = Notice::query()->findOrFail((int) $created['id']);
        $this->assertSame(1, (int) $notice->revision_no);
        $this->assertSame((int) $notice->id, (int) $notice->aggregate_id);
        $this->assertSame((int) $notice->id, (int) NoticeAggregate::query()->findOrFail((int) $notice->aggregate_id)->current_revision_id);
        $this->assertDatabaseCount('notice_audience_snapshots', 0);
        $this->assertDatabaseCount('notice_acknowledgements', 0);
        $this->assertSame(0, DB::table('notifications')->where('type', 'NOTICE_PUBLISHED')->count());
    }

    public function test_draft_can_be_reopened_and_updated_without_publishing(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Reopenable draft',
            'body' => 'Draft body before update.',
            'audience' => 'ALL',
            'requiresAck' => false,
        ])->assertCreated()->json('data.id');

        $this->getJson("/v1/engagement/notices/{$noticeId}")
            ->assertOk()
            ->assertJsonPath('data.title', 'Reopenable draft')
            ->assertJsonPath('data.status', 'DRAFT');

        $updated = $this->patchJson("/v1/engagement/notices/{$noticeId}", [
            'title' => 'Reopenable draft updated',
            'body' => 'Updated draft body before publication.',
            'audience' => 'ALL',
            'requiresAck' => true,
        ])->assertOk()
            ->assertJsonPath('data.status', 'DRAFT')
            ->assertJsonPath('data.title', 'Reopenable draft updated')
            ->json('data');

        $this->assertSame('DRAFT', (string) Notice::query()->whereKey($noticeId)->value('status'));
        $this->assertSame(0, DB::table('notice_audience_snapshots')->count());
        $this->assertSame(0, DB::table('notifications')->where('type', 'NOTICE_PUBLISHED')->count());
        $this->assertSame(1, (int) $updated['revision_no']);
    }

    public function test_published_revision_cannot_be_updated_in_place(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $notice = Notice::query()->create([
            'title' => 'Published immutable notice',
            'body' => 'Published body must not be edited.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_PUBLISHED,
            'requires_ack' => false,
            'audience_count' => 0,
        ]);

        $this->patchJson("/v1/engagement/notices/{$notice->id}", [
            'title' => 'Attempted overwrite',
            'body' => 'Attempted overwrite body.',
            'audience' => 'ALL',
        ])->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_NOT_EDITABLE');

        $notice->refresh();
        $this->assertSame('Published immutable notice', (string) $notice->title);
    }

    public function test_retracted_revision_creates_a_new_draft_revision(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $first = Notice::query()->create([
            'title' => 'Retracted source revision',
            'body' => 'Content of the first published revision.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-21 00:00:00',
            'retract_at' => '2026-11-22 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_RETRACTED,
            'requires_ack' => true,
            'audience_count' => 1,
        ]);
        NoticeAudienceSnapshot::query()->create([
            'notice_id' => (int) $first->id,
            'user_id' => $fixture['user_a_id'],
            'recorded_at' => '2026-11-21 00:00:00',
        ]);
        NoticeAcknowledgement::query()->create([
            'notice_id' => (int) $first->id,
            'user_id' => $fixture['user_a_id'],
            'acknowledged_at' => '2026-11-21 01:00:00',
        ]);

        $second = $this->postJson("/v1/engagement/notices/{$first->id}/revisions", [])
            ->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT')
            ->assertJsonPath('data.revision_no', 2)
            ->assertJsonPath('data.previous_revision_id', (int) $first->id)
            ->json('data');

        $this->assertNotSame((int) $first->id, (int) $second['id']);
        $this->assertSame((int) $first->aggregate_id, (int) $second['aggregate_id']);
        $this->assertSame((int) $second['id'], (int) NoticeAggregate::query()->findOrFail((int) $first->aggregate_id)->current_revision_id);
        $this->assertSame(1, NoticeAudienceSnapshot::query()->where('notice_id', (int) $first->id)->count());
        $this->assertSame(1, NoticeAcknowledgement::query()->where('notice_id', (int) $first->id)->count());
    }

    public function test_revision_creation_rejects_a_published_current_revision(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $notice = Notice::query()->create([
            'title' => 'Published current revision',
            'body' => 'A published revision must not spawn a draft without retraction.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_PUBLISHED,
            'requires_ack' => false,
            'audience_count' => 2,
        ]);

        $this->expectException(\App\Shared\Exceptions\ConflictException::class);

        app(NoticeGovernanceService::class)->createNextRevision(
            $this->actAs($fixture['manager_id'], $fixture['employment_a_id']),
            (int) $notice->id,
            '2026-11-23',
        );
    }
}
