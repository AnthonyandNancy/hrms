<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Contracts\NoticeApprovalPort;
use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAudienceSnapshot;
use App\Modules\Engagement\Models\NoticeReminder;
use App\Modules\Engagement\Models\Notification;
use App\Modules\Engagement\Services\NoticeGovernanceService;
use App\Modules\Engagement\Services\NoticeService;
use App\Modules\Platform\Models\AuditEvent;
use App\Modules\Platform\Models\OutboxEvent;
use App\Shared\Exceptions\ConflictException;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

final class NoticeLifecycleLockTest extends PeopleTestCase
{
    use EngagementFixture;

    public function test_submit_rejects_a_notice_that_left_draft_without_side_effects_inside_transaction(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->notice($fixture['manager_id'], Notice::STATUS_PUBLISHED);
        $caseCount = DB::table('cases')->count();
        $snapshotCount = DB::table('notice_audience_snapshots')->count();
        $auditCount = DB::table('audit_events')->where('aggregate_id', $notice->id)->count();
        $transactionLevelBeforeCall = DB::connection()->transactionLevel();
        $noticeSelects = [];
        DB::listen(static function (QueryExecuted $query) use (&$noticeSelects): void {
            if (preg_match('/from ["`]?notices["`]?/i', $query->sql) === 1) {
                $noticeSelects[] = $query->connection->transactionLevel();
            }
        });

        try {
            app(NoticeGovernanceService::class)->submit($principal, (int) $notice->id, '2026-11-23');
            $this->fail('A published notice must not be submitted for approval.');
        } catch (ConflictException $exception) {
            $this->assertSame('NOTICE_NOT_DRAFT', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(Notice::STATUS_PUBLISHED, (string) $notice->fresh()->status);
        $this->assertSame($caseCount, DB::table('cases')->count());
        $this->assertSame($snapshotCount, DB::table('notice_audience_snapshots')->count());
        $this->assertSame($auditCount, DB::table('audit_events')->where('aggregate_id', $notice->id)->count());
        $this->assertNotEmpty($noticeSelects);
        $this->assertGreaterThan($transactionLevelBeforeCall, $noticeSelects[0]);
    }

    public function test_decide_does_not_call_workflow_after_notice_left_pending_approval_inside_transaction(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->notice($fixture['manager_id'], Notice::STATUS_APPROVED, ['approval_case_id' => 88001]);
        $auditCount = DB::table('audit_events')->where('aggregate_id', $notice->id)->count();
        $approval = $this->mock(NoticeApprovalPort::class);
        $approval->shouldNotReceive('decide');
        $transactionLevelBeforeCall = DB::connection()->transactionLevel();
        $noticeSelects = [];
        DB::listen(static function (QueryExecuted $query) use (&$noticeSelects): void {
            if (preg_match('/from ["`]?notices["`]?/i', $query->sql) === 1) {
                $noticeSelects[] = $query->connection->transactionLevel();
            }
        });

        try {
            app(NoticeGovernanceService::class)->decide($principal, (int) $notice->id, 'APPROVE', '', '2026-11-23');
            $this->fail('A notice outside pending approval must not reach Workflow.');
        } catch (ConflictException $exception) {
            $this->assertSame('NOTICE_NOT_PENDING_APPROVAL', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(Notice::STATUS_APPROVED, (string) $notice->fresh()->status);
        $this->assertSame($auditCount, DB::table('audit_events')->where('aggregate_id', $notice->id)->count());
        $this->assertNotEmpty($noticeSelects);
        $this->assertGreaterThan($transactionLevelBeforeCall, $noticeSelects[0]);
    }

    public function test_retract_conflicts_for_archived_notice_without_overwriting_archive_provenance_inside_transaction(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->notice($fixture['manager_id'], Notice::STATUS_ARCHIVED, [
            'archived_at' => '2026-11-22 23:00:00',
            'archived_by' => $fixture['manager_id'],
            'archive_previous_status' => Notice::STATUS_PUBLISHED,
            'archive_reason' => 'Synthetic archived provenance',
        ]);
        $auditCount = DB::table('audit_events')->where('aggregate_id', $notice->id)->count();
        $transactionLevelBeforeCall = DB::connection()->transactionLevel();
        $noticeSelects = [];
        DB::listen(static function (QueryExecuted $query) use (&$noticeSelects): void {
            if (preg_match('/from ["`]?notices["`]?/i', $query->sql) === 1) {
                $noticeSelects[] = $query->connection->transactionLevel();
            }
        });

        try {
            app(NoticeService::class)->retract($principal, (int) $notice->id);
            $this->fail('An archived notice must not be retracted.');
        } catch (ConflictException $exception) {
            $this->assertSame('NOTICE_NOT_RETRACTABLE', $exception->details()['reason'] ?? null);
        }

        $notice->refresh();
        $this->assertSame(Notice::STATUS_ARCHIVED, (string) $notice->status);
        $this->assertSame('Synthetic archived provenance', (string) $notice->archive_reason);
        $this->assertSame($auditCount, DB::table('audit_events')->where('aggregate_id', $notice->id)->count());
        $this->assertNotEmpty($noticeSelects);
        $this->assertGreaterThan($transactionLevelBeforeCall, $noticeSelects[0]);
    }

    public function test_remind_non_published_notice_creates_no_reminder_or_notification_inside_transaction(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->notice($fixture['manager_id'], Notice::STATUS_ARCHIVED);
        $reminderCount = DB::table('notice_reminders')->count();
        $notificationCount = DB::table('notifications')->where('type', 'NOTICE_REMINDER')->count();
        $auditCount = DB::table('audit_events')->where('aggregate_id', $notice->id)->count();
        $transactionLevelBeforeCall = DB::connection()->transactionLevel();
        $noticeSelects = [];
        DB::listen(static function (QueryExecuted $query) use (&$noticeSelects): void {
            if (preg_match('/from ["`]?notices["`]?/i', $query->sql) === 1) {
                $noticeSelects[] = $query->connection->transactionLevel();
            }
        });

        try {
            app(NoticeGovernanceService::class)->remind($principal, (int) $notice->id, '2026-11-23');
            $this->fail('Only a published notice can be reminded.');
        } catch (ConflictException $exception) {
            $this->assertSame('NOTICE_NOT_PUBLISHED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame($reminderCount, DB::table('notice_reminders')->count());
        $this->assertSame($notificationCount, DB::table('notifications')->where('type', 'NOTICE_REMINDER')->count());
        $this->assertSame($auditCount, DB::table('audit_events')->where('aggregate_id', $notice->id)->count());
        $this->assertNotEmpty($noticeSelects);
        $this->assertGreaterThan($transactionLevelBeforeCall, $noticeSelects[0]);
    }

    public function test_remind_checks_expiry_after_reading_the_notice_inside_transaction(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $expiresAt = $this->clock->now()->addSecond();
        $notice = $this->notice($fixture['manager_id'], Notice::STATUS_PUBLISHED, [
            'expires_at' => $expiresAt,
            'audience_count' => 1,
        ]);
        NoticeAudienceSnapshot::query()->create([
            'notice_id' => (int) $notice->id,
            'user_id' => $fixture['user_a_id'],
            'recorded_at' => $this->clock->now(),
        ]);
        $reminderCount = NoticeReminder::query()->count();
        $notificationCount = Notification::query()->count();
        $outboxCount = OutboxEvent::query()->count();
        $auditCount = AuditEvent::query()->where('action', 'engagement.notice.reminded')->count();
        $transactionLevelBeforeCall = DB::connection()->transactionLevel();
        $noticeSelects = [];
        $clock = $this->clock;
        DB::listen(static function (QueryExecuted $query) use (&$noticeSelects, $clock, $expiresAt): void {
            if (preg_match('/from ["`]?notices["`]?/i', $query->sql) === 1) {
                $noticeSelects[] = $query->connection->transactionLevel();
                $clock->set($expiresAt);
            }
        });

        try {
            app(NoticeGovernanceService::class)->remind($principal, (int) $notice->id, '2026-11-23');
            $this->fail('A notice expiring as its row is read must not create reminders.');
        } catch (ConflictException $exception) {
            $this->assertSame('NOTICE_EXPIRED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(Notice::STATUS_PUBLISHED, (string) $notice->fresh()->status);
        $this->assertSame($reminderCount, NoticeReminder::query()->count());
        $this->assertSame($notificationCount, Notification::query()->count());
        $this->assertSame($outboxCount, OutboxEvent::query()->count());
        $this->assertSame($auditCount, AuditEvent::query()->where('action', 'engagement.notice.reminded')->count());
        $this->assertNotEmpty($noticeSelects);
        $this->assertGreaterThan($transactionLevelBeforeCall, $noticeSelects[0]);
    }

    /** @param array<string, mixed> $attributes */
    private function notice(int $ownerId, string $status, array $attributes = []): Notice
    {
        return Notice::query()->create($attributes + [
            'title' => 'Synthetic lifecycle test notice',
            'body' => 'Synthetic content for a notice lifecycle guard.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $ownerId,
            'status' => $status,
            'requires_ack' => true,
            'audience_count' => 0,
        ]);
    }
}
