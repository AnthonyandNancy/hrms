<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAggregate;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

/**
 * Durable invariants for the logical aggregate and immutable revision identity.
 * Existing evidence rows keep exact notice/revision IDs.
 */
final class NoticeRevisionIntegrityTest extends PeopleTestCase
{
    use EngagementFixture;

    public function test_existing_evidence_keeps_its_revision_id_and_backfill_provenance(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $notice = Notice::query()->create([
            'title' => 'Evidence-preserving notice',
            'body' => 'Synthetic body for evidence preservation.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_PUBLISHED,
            'requires_ack' => true,
            'audience_count' => 1,
        ]);

        DB::table('notice_audience_snapshots')->insert([
            'notice_id' => (int) $notice->id,
            'user_id' => $fixture['user_a_id'],
            'recorded_at' => '2026-11-23 00:00:00',
        ]);
        DB::table('notice_acknowledgements')->insert([
            'notice_id' => (int) $notice->id,
            'user_id' => $fixture['user_a_id'],
            'acknowledged_at' => '2026-11-23 01:00:00',
        ]);
        DB::table('notifications')->insert([
            'event_key' => 'notice-published:'.(int) $notice->id,
            'user_id' => (int) $fixture['user_a_id'],
            'type' => 'NOTICE_PUBLISHED',
            'payload_json' => json_encode(['notice_id' => (int) $notice->id], JSON_THROW_ON_ERROR),
            'created_at' => '2026-11-23 00:00:00',
            'updated_at' => '2026-11-23 00:00:00',
        ]);

        $this->assertSame((int) $notice->id, (int) $notice->aggregate_id);
        $this->assertSame(1, (int) $notice->revision_no);
        $this->assertSame((int) $notice->id, (int) NoticeAggregate::query()->findOrFail((int) $notice->id)->current_revision_id);
        $this->assertDatabaseHas('notice_audience_snapshots', ['notice_id' => (int) $notice->id, 'user_id' => $fixture['user_a_id']]);
        $this->assertDatabaseHas('notice_acknowledgements', ['notice_id' => (int) $notice->id, 'user_id' => $fixture['user_a_id']]);
        $this->assertDatabaseHas('notifications', ['event_key' => 'notice-published:'.(int) $notice->id, 'payload_json' => json_encode(['notice_id' => (int) $notice->id], JSON_THROW_ON_ERROR)]);
    }

    public function test_old_revision_cannot_be_republished_after_next_revision_exists(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $this->app->instance(\App\Modules\Engagement\Contracts\NoticeApprovalPort::class, new class implements \App\Modules\Engagement\Contracts\NoticeApprovalPort
        {
            public function ensureTemplate(): void {}

            public function open(\App\Modules\Workflow\Contracts\WorkflowPrincipal $principal, int $noticeId, string $title, int $audienceCount, array $recipientUserIds, string $businessDate): array
            {
                return ['case_id' => 7001, 'case_no' => 'CASE-7001', 'status' => 'SUBMITTED'];
            }

            public function decide(\App\Modules\Workflow\Contracts\WorkflowPrincipal $principal, int $noticeId, int $caseId, string $action, string $comment, string $businessDate, ?string $reason = null): array
            {
                return ['case_id' => 7001, 'case_status' => 'APPROVED', 'effect_status' => 'NONE'];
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

        $first = Notice::query()->create([
            'title' => 'Published revision one',
            'body' => 'Synthetic body for the first published revision.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_PUBLISHED,
            'approval_case_id' => 7001,
            'requires_ack' => true,
            'audience_count' => 1,
        ]);
        DB::table('notice_audience_snapshots')->insert([
            ['notice_id' => (int) $first->id, 'user_id' => $fixture['user_a_id'], 'recorded_at' => '2026-11-23 00:00:00'],
            ['notice_id' => (int) $first->id, 'user_id' => $fixture['user_b_id'], 'recorded_at' => '2026-11-23 00:00:00'],
        ]);
        $first->forceFill(['status' => Notice::STATUS_RETRACTED, 'retract_at' => '2026-11-23 01:00:00'])->save();

        $snapshotBefore = DB::table('notice_audience_snapshots')
            ->where('notice_id', (int) $first->id)
            ->orderBy('id')
            ->pluck('id')
            ->all();
        $notificationBefore = DB::table('notifications')->where('type', 'NOTICE_PUBLISHED')->count();

        $second = $this->postJson("/v1/engagement/notices/{$first->id}/revisions", [])
            ->assertCreated()
            ->json('data');
        $this->assertSame((int) $first->aggregate_id, (int) $second['aggregate_id']);

        // Republishing the historical revision must fail closed.
        $this->postJson("/v1/engagement/notices/{$first->id}/publish", [])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_NOT_CURRENT_REVISION');

        $snapshotAfter = DB::table('notice_audience_snapshots')
            ->where('notice_id', (int) $first->id)
            ->orderBy('id')
            ->pluck('id')
            ->all();

        $this->assertSame($snapshotBefore, $snapshotAfter);
        $this->assertSame($notificationBefore, DB::table('notifications')->where('type', 'NOTICE_PUBLISHED')->count());
        $this->assertSame(Notice::STATUS_RETRACTED, (string) $first->refresh()->status);
    }

    public function test_repeated_publish_of_the_same_current_revision_keeps_the_same_snapshot_evidence(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $notice = Notice::query()->create([
            'title' => 'Single published revision',
            'body' => 'Synthetic body published exactly once.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_PUBLISHED,
            'requires_ack' => false,
            'audience_count' => 1,
        ]);
        DB::table('notice_audience_snapshots')->insert([
            'notice_id' => (int) $notice->id,
            'user_id' => $fixture['user_a_id'],
            'recorded_at' => '2026-11-23 00:00:00',
        ]);

        $snapshotBefore = DB::table('notice_audience_snapshots')
            ->where('notice_id', (int) $notice->id)
            ->orderBy('id')
            ->pluck('id')
            ->all();

        $notificationBefore = DB::table('notifications')->where('type', 'NOTICE_PUBLISHED')->count();

        $this->postJson("/v1/engagement/notices/{$notice->id}/publish", [], ['Idempotency-Key' => 'repeat-publish-a'])
            ->assertOk()
            ->assertJsonPath('data.status', 'PUBLISHED');
        $this->postJson("/v1/engagement/notices/{$notice->id}/publish", [], ['Idempotency-Key' => 'repeat-publish-b'])
            ->assertOk()
            ->assertJsonPath('data.status', 'PUBLISHED');

        $snapshotAfter = DB::table('notice_audience_snapshots')
            ->where('notice_id', (int) $notice->id)
            ->orderBy('id')
            ->pluck('id')
            ->all();

        $this->assertSame($snapshotBefore, $snapshotAfter);
        $this->assertSame($notificationBefore, DB::table('notifications')->where('type', 'NOTICE_PUBLISHED')->count());
    }

    public function test_approved_revision_with_existing_publication_evidence_fails_closed(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $notice = Notice::query()->create([
            'title' => 'Anomalous evidence-bearing revision',
            'body' => 'Synthetic body for contradictory evidence state.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_APPROVED,
            'requires_ack' => false,
            'audience_count' => 1,
        ]);
        DB::table('notice_audience_snapshots')->insert([
            'notice_id' => (int) $notice->id,
            'user_id' => $fixture['user_a_id'],
            'recorded_at' => '2026-11-23 00:00:00',
        ]);
        DB::table('notifications')->insert([
            'event_key' => 'notice-published:'.(int) $notice->id,
            'user_id' => (int) $fixture['user_a_id'],
            'type' => 'NOTICE_PUBLISHED',
            'payload_json' => json_encode(['notice_id' => (int) $notice->id], JSON_THROW_ON_ERROR),
            'created_at' => '2026-11-23 00:00:00',
            'updated_at' => '2026-11-23 00:00:00',
        ]);

        $snapshotBefore = DB::table('notice_audience_snapshots')
            ->where('notice_id', (int) $notice->id)
            ->orderBy('id')
            ->get()
            ->map(static fn (object $row): array => (array) $row)
            ->all();
        $notificationBefore = DB::table('notifications')
            ->where('event_key', 'notice-published:'.(int) $notice->id)
            ->get()
            ->map(static fn (object $row): array => (array) $row)
            ->all();

        $this->postJson("/v1/engagement/notices/{$notice->id}/publish", [])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_PUBLICATION_EVIDENCE_EXISTS');

        $snapshotAfter = DB::table('notice_audience_snapshots')
            ->where('notice_id', (int) $notice->id)
            ->orderBy('id')
            ->get()
            ->map(static fn (object $row): array => (array) $row)
            ->all();
        $notificationAfter = DB::table('notifications')
            ->where('event_key', 'notice-published:'.(int) $notice->id)
            ->get()
            ->map(static fn (object $row): array => (array) $row)
            ->all();

        $this->assertSame($snapshotBefore, $snapshotAfter);
        $this->assertSame($notificationBefore, $notificationAfter);
        $this->assertSame(Notice::STATUS_APPROVED, (string) $notice->refresh()->status);
    }

    public function test_duplicate_revision_number_for_the_same_aggregate_is_rejected(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $first = Notice::query()->create([
            'title' => 'Revision one',
            'body' => 'Synthetic revision one body.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_DRAFT,
            'requires_ack' => false,
            'audience_count' => 0,
        ]);

        $this->expectException(QueryException::class);

        DB::table('notices')->insert([
            'title' => 'Duplicate revision number',
            'body' => 'Synthetic duplicate revision body.',
            'audience_json' => json_encode(['type' => 'ALL', 'label' => 'All employees'], JSON_THROW_ON_ERROR),
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_DRAFT,
            'requires_ack' => false,
            'audience_count' => 0,
            'aggregate_id' => (int) $first->aggregate_id,
            'revision_no' => 1,
            'created_at' => '2026-11-23 00:00:00',
            'updated_at' => '2026-11-23 00:00:00',
        ]);
    }
}
