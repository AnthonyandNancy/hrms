<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Services\NoticeGovernanceService;
use App\Shared\Exceptions\ConflictException;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\EngagementAuthorizer;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

final class NoticeRestoreProvenanceTest extends PeopleTestCase
{
    use EngagementFixture;

    /** @return array<string, array{?string}> */
    public static function unknownPreviousStatuses(): array
    {
        return [
            'missing prior status' => [null],
            'unrecognized prior status' => ['UNRECOGNIZED_STATUS'],
            'non-canonical prior status' => ['draft'],
        ];
    }

    #[DataProvider('unknownPreviousStatuses')]
    public function test_restore_rejects_archived_notice_without_recognized_previous_status_provenance(?string $previousStatus): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(\App\Shared\Authorization\Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = Notice::query()->create([
            'title' => 'Synthetic unknown archive provenance',
            'body' => 'Unknown prior status must not be promoted to DRAFT.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-22 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_ARCHIVED,
            'archived_at' => '2026-11-23 00:00:00',
            'archived_by' => $fixture['manager_id'],
            'archive_previous_status' => $previousStatus,
            'archive_reason' => 'Legacy archive with unknown provenance',
            'requires_ack' => true,
            'audience_count' => 0,
        ]);
        $auditCount = DB::table('audit_events')->where('aggregate_id', (int) $notice->id)->count();

        try {
            app(NoticeGovernanceService::class)->restore($principal, (int) $notice->id, '2026-11-23');
            self::fail('An archived notice without a known previous state must not be restored to DRAFT.');
        } catch (ConflictException $exception) {
            $this->assertSame('NOTICE_ARCHIVE_PROVENANCE_UNKNOWN', $exception->details()['reason'] ?? null);
        }

        $notice->refresh();
        $this->assertSame(Notice::STATUS_ARCHIVED, (string) $notice->status);
        $this->assertSame($fixture['manager_id'], (int) $notice->archived_by);
        $this->assertSame('2026-11-23 00:00:00', $notice->archived_at?->toDateTimeString());
        $this->assertSame($previousStatus, $notice->archive_previous_status);
        $this->assertSame('Legacy archive with unknown provenance', $notice->archive_reason);
        $this->assertSame($auditCount, DB::table('audit_events')->where('aggregate_id', (int) $notice->id)->count());
    }

    public function test_restore_preserves_a_known_archived_draft_state(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(\App\Shared\Authorization\Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = Notice::query()->create([
            'title' => 'Synthetic archived draft provenance',
            'body' => 'Known draft provenance restores to draft.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-22 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_ARCHIVED,
            'archived_at' => '2026-11-23 00:00:00',
            'archived_by' => $fixture['manager_id'],
            'archive_previous_status' => Notice::STATUS_DRAFT,
            'archive_reason' => 'Known draft archive provenance',
            'requires_ack' => true,
            'audience_count' => 0,
        ]);
        $auditCount = DB::table('audit_events')->where('aggregate_id', (int) $notice->id)->count();

        $restored = app(NoticeGovernanceService::class)->restore($principal, (int) $notice->id, '2026-11-23');

        $notice->refresh();
        $this->assertSame(Notice::STATUS_DRAFT, (string) $restored['status']);
        $this->assertSame(Notice::STATUS_DRAFT, (string) $notice->status);
        $this->assertNull($notice->archived_at);
        $this->assertNull($notice->archived_by);
        $this->assertNull($notice->archive_previous_status);
        $this->assertSame($auditCount + 1, DB::table('audit_events')->where('aggregate_id', (int) $notice->id)->count());
    }
}
