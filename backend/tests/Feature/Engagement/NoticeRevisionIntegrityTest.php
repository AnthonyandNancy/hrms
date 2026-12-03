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
