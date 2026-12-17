<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Contracts\NoticeApprovalPort;
use App\Modules\Engagement\Contracts\NoticePublicationDispatcher;
use App\Modules\Engagement\Jobs\PublishScheduledNoticeJob;
use App\Modules\Engagement\Models\NoticeAggregate;
use App\Modules\Engagement\Models\NoticePublicationIntent;
use App\Modules\Engagement\Services\NoticeGovernanceService;
use App\Modules\Engagement\Services\NoticePublicationScheduler;
use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Authorization\NoticePublicationAuthorizationEvidence;
use App\Modules\IAM\Contracts\NoticePublicationAuthorizationEvidenceReader;
use App\Modules\IAM\Contracts\NoticePublicationExecutionContext;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Notifications\NotificationReceipt;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;
use Tests\Support\TestPrincipal;

/**
 * Q08 scheduler RED contract. These tests intentionally describe the narrow
 * notice-owned intent and key-only runner seam before its schema/implementation
 * exists. They use SQLite memory through PeopleTestCase.
 */
final class NoticePublicationSchedulerTest extends PeopleTestCase
{
    use EngagementFixture;

    private RecordingNoticePublicationAuthorizationEvidenceReader $publicationEvidence;

    protected function setUp(): void
    {
        parent::setUp();

        Queue::fake();
        $this->publicationEvidence = new RecordingNoticePublicationAuthorizationEvidenceReader($this->authorizer);
        $this->app->instance(NoticePublicationAuthorizationEvidenceReader::class, $this->publicationEvidence);
    }

    public function test_schedule_requires_publish_object_authority_even_when_initiator_created_notice(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $this->authorizer->deniedCapabilities = ['engagement.notice.publish'];

        $this->expectException(NotFoundOrForbiddenException::class);

        app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);
    }

    public function test_schedule_requires_the_current_authenticated_human_session(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->clear();

        $this->expectException(NotFoundOrForbiddenException::class);

        app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);
    }

    public function test_schedule_fails_closed_without_a_stable_matching_binding(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $this->publicationEvidence->hasStableEvidence = false;

        $this->expectException(NotFoundOrForbiddenException::class);

        app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);
    }

    public function test_schedule_records_human_initiator_authorization_evidence_and_dispatches_only_after_commit(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $dispatcher = new RecordingNoticePublicationDispatcher;
        $this->app->instance(NoticePublicationDispatcher::class, $dispatcher);

        DB::transaction(function () use ($principal, $notice, $dispatcher): void {
            $intent = app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);

            self::assertSame((int) $principal->userId(), (int) $intent->initiator_user_id);
            self::assertSame((int) $principal->authVersion(), (int) $intent->initiator_auth_version);
            self::assertNotNull($intent->authorized_at);
            self::assertSame((int) $notice->id, (int) $intent->notice_id);
            self::assertSame((int) $notice->revision_no, (int) $intent->revision_no);
            self::assertSame([], $dispatcher->keys);
        });

        self::assertSame([[(int) $notice->id, (int) $notice->revision_no]], $dispatcher->keys);
    }

    public function test_rollback_leaves_no_intent_and_dispatches_no_provider(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $dispatcher = new RecordingNoticePublicationDispatcher;
        $channel = new RecordingNoticeProvider;
        $this->app->instance(NoticePublicationDispatcher::class, $dispatcher);
        $this->app->instance(\App\Modules\Engagement\Contracts\ExternalNotificationChannel::class, $channel);

        try {
            DB::transaction(function () use ($principal, $notice): void {
                app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);
                throw new \RuntimeException('SYNTHETIC_ROLLBACK');
            });
        } catch (\RuntimeException $exception) {
            self::assertSame('SYNTHETIC_ROLLBACK', $exception->getMessage());
        }

        self::assertDatabaseCount('notice_publication_intents', 0);
        self::assertSame([], $dispatcher->keys);
        self::assertSame(0, $channel->calls);
    }

    public function test_after_commit_dispatches_the_same_notice_revision_key_once_on_replay(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $dispatcher = new RecordingNoticePublicationDispatcher;
        $this->app->instance(NoticePublicationDispatcher::class, $dispatcher);

        $intent = app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);
        $dispatcher->dispatch((int) $intent->notice_id, (int) $intent->revision_no);
        $dispatcher->dispatch((int) $intent->notice_id, (int) $intent->revision_no);

        self::assertSame([[(int) $notice->id, (int) $notice->revision_no]], $dispatcher->keys);
    }

    public function test_stale_cancelled_archived_or_not_due_intent_is_not_executable(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        foreach (['stale_revision', 'cancelled', 'archived', 'not_due', 'expired'] as $state) {
            $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
            $scheduler = app(NoticePublicationScheduler::class);
            $intent = $scheduler->schedule($principal, (int) $notice->id);

            match ($state) {
                'stale_revision' => NoticeAggregate::query()->whereKey((int) $notice->aggregate_id)->update(['current_revision_id' => (int) $notice->id + 1]),
                'cancelled' => $intent->forceFill(['status' => 'CANCELLED', 'cancelled_at' => $this->clock->now(), 'cancellation_reason' => 'SYNTHETIC'])->save(),
                'archived' => NoticeAggregate::query()->whereKey((int) $notice->aggregate_id)->update(['trashed_at' => $this->clock->now()]),
                'not_due' => $this->setPlan($notice, $intent, $this->clock->now()->addMinute()),
                'expired' => $notice->forceFill(['expires_at' => $this->clock->now()->subSecond()])->save(),
            };

            self::assertFalse($scheduler->isExecutable((int) $intent->notice_id, (int) $intent->revision_no));
        }
    }

    public function test_captured_authorization_validity_is_unbounded_or_expires_at_exclusive_valid_to_date(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);

        $unbounded = app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);
        self::assertNull($unbounded->authorization_valid_until);

        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $this->publicationEvidence->authorizationValidUntil = '2026-11-24 00:00:00';
        $finite = app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);
        self::assertSame('2026-11-24 00:00:00', $finite->authorization_valid_until?->utc()->format('Y-m-d H:i:s'));

        $this->clock->setNow(new \Carbon\CarbonImmutable('2026-11-24T00:00:00Z'));
        self::assertFalse(app(NoticePublicationScheduler::class)->isExecutable((int) $finite->notice_id, (int) $finite->revision_no));
    }

    public function test_captured_authorization_validity_uses_the_earliest_boundary_from_multiple_bindings(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $this->publicationEvidence->authorizationValidUntilValues = [
            '2026-12-01 00:00:00',
            '2026-11-24 00:00:00',
        ];

        $intent = app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);

        self::assertSame('2026-11-24 00:00:00', $intent->authorization_valid_until?->utc()->format('Y-m-d H:i:s'));
    }

    public function test_runner_fails_closed_when_the_initiator_or_captured_binding_changes(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $scheduler = app(NoticePublicationScheduler::class);
        $intent = $scheduler->schedule($principal, (int) $notice->id);

        User::query()->whereKey($fixture['manager_id'])->update(['auth_version' => $principal->authVersion() + 1]);
        self::assertFalse($scheduler->isExecutable((int) $intent->notice_id, (int) $intent->revision_no));

        User::query()->whereKey($fixture['manager_id'])->update(['auth_version' => $principal->authVersion()]);
        $this->publicationEvidence->hasStableEvidence = false;
        self::assertFalse($scheduler->isExecutable((int) $intent->notice_id, (int) $intent->revision_no));
    }

    public function test_runner_requires_a_current_approved_case_for_this_notice(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $scheduler = app(NoticePublicationScheduler::class);
        $intent = $scheduler->schedule($principal, (int) $notice->id);
        $approval = $this->app->make(NoticeApprovalPort::class);

        self::assertInstanceOf(RecordingNoticeApprovalPort::class, $approval);
        $approval->status = 'REJECTED';
        self::assertFalse($scheduler->isExecutable((int) $intent->notice_id, (int) $intent->revision_no));

        $approval->status = 'APPROVED';
        $approval->noticeId = (int) $notice->id + 1;
        self::assertFalse($scheduler->isExecutable((int) $intent->notice_id, (int) $intent->revision_no));
    }

    public function test_cancel_records_actor_reason_and_disables_the_revision_intent(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $scheduler = app(NoticePublicationScheduler::class);
        $intent = $scheduler->schedule($principal, (int) $notice->id);

        $cancelled = $scheduler->cancel($principal, (int) $notice->id, 'Changed publication plan.');

        self::assertSame(NoticePublicationIntent::STATUS_CANCELLED, $cancelled->status);
        self::assertSame((int) $principal->userId(), (int) $cancelled->cancelled_by);
        self::assertSame('Changed publication plan.', $cancelled->cancellation_reason);
        self::assertNotNull($cancelled->cancelled_at);
        self::assertSame(\App\Modules\Engagement\Models\Notice::STATUS_APPROVED, $notice->fresh()->status);
        self::assertFalse($scheduler->isExecutable((int) $intent->notice_id, (int) $intent->revision_no));
    }

    public function test_capability_authorizer_evidence_comparison_is_key_order_independent(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $this->createNoticePublishBinding($principal);
        $authorizer = app(CapabilityAuthorizer::class);
        $anchors = [AnchorRef::company()];
        $evidence = $authorizer->noticePublicationEvidence($principal, $anchors, '2026-11-23');
        $identityEvidence = $authorizer->noticePublicationEvidenceForIdentity(
            $principal->userId(),
            $principal->authVersion(),
            $anchors,
            '2026-11-23',
        );

        self::assertNotEmpty($evidence);
        self::assertSame(
            ['binding_id', 'capability', 'anchor_type', 'anchor_id', 'valid_to'],
            array_keys($evidence[0]),
        );
        self::assertSame(array_keys($evidence[0]), array_keys($identityEvidence[0]));

        $reordered = array_map(static fn (array $row): array => array_reverse($row, true), $identityEvidence);

        self::assertTrue($authorizer->noticePublicationEvidenceIsCurrent(
            $principal->userId(),
            $principal->authVersion(),
            $reordered,
            $anchors,
            '2026-11-23',
        ));

        foreach ([
            'binding_id' => $reordered[0]['binding_id'] + 1,
            'valid_to' => '2027-11-23 00:00:00',
            'anchor_id' => 999,
        ] as $field => $value) {
            $changed = $reordered;
            $changed[0][$field] = $value;

            self::assertFalse($authorizer->noticePublicationEvidenceIsCurrent(
                $principal->userId(),
                $principal->authVersion(),
                $changed,
                $anchors,
                '2026-11-23',
            ));
        }
    }

    public function test_cancel_succeeds_with_reordered_persisted_evidence_and_reschedule_returns_409(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $this->createNoticePublishBinding($principal);
        $authorizer = app(CapabilityAuthorizer::class);
        $this->app->instance(
            NoticePublicationAuthorizationEvidenceReader::class,
            new NoticePublicationAuthorizationEvidence($authorizer),
        );
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $scheduler = app(NoticePublicationScheduler::class);
        $intent = $scheduler->schedule($principal, (int) $notice->id);
        $reordered = array_map(
            static fn (array $row): array => array_reverse($row, true),
            (array) $intent->authorization_evidence_json,
        );
        $intent->forceFill(['authorization_evidence_json' => $reordered])->save();

        $cancelled = $scheduler->cancel($principal, (int) $notice->id, 'Reordered evidence cancellation.');

        self::assertSame(NoticePublicationIntent::STATUS_CANCELLED, $cancelled->status);
        self::assertSame(\App\Modules\Engagement\Models\Notice::STATUS_APPROVED, $notice->fresh()->status);
        self::assertFalse($scheduler->isExecutable((int) $intent->notice_id, (int) $intent->revision_no));

        try {
            $scheduler->schedule($principal, (int) $notice->id);
            self::fail('A cancelled publication intent must not be rescheduled.');
        } catch (ConflictException $exception) {
            self::assertSame('NOTICE_PUBLICATION_CANCELLED', $exception->details()['reason'] ?? null);
        }
    }

    public function test_cancel_rejects_a_running_intent_and_preserves_running_state(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $scheduler = app(NoticePublicationScheduler::class);
        $intent = $scheduler->schedule($principal, (int) $notice->id);
        $intent->forceFill(['status' => NoticePublicationIntent::STATUS_RUNNING])->save();

        try {
            $scheduler->cancel($principal, (int) $notice->id, 'Cancel while running.');
            self::fail('A running publication intent must not be cancellable.');
        } catch (ConflictException $exception) {
            self::assertSame('NOTICE_PUBLICATION_NOT_CANCELLABLE', $exception->details()['reason'] ?? null);
        }

        self::assertSame(
            NoticePublicationIntent::STATUS_RUNNING,
            (string) NoticePublicationIntent::query()->whereKey((int) $intent->id)->value('status'),
        );
    }

    public function test_cancel_requires_current_publish_evidence_even_when_initiator_created_notice(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $scheduler = app(NoticePublicationScheduler::class);
        $intent = $scheduler->schedule($principal, (int) $notice->id);
        $this->publicationEvidence->hasStableEvidence = false;

        $this->expectException(NotFoundOrForbiddenException::class);

        $scheduler->cancel($principal, (int) $notice->id, 'Evidence no longer valid.');
    }

    public function test_direct_scheduled_publish_rejects_a_cancelled_intent(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $intent = app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);
        $intent->forceFill(['status' => NoticePublicationIntent::STATUS_CANCELLED])->save();

        $this->expectException(ConflictException::class);

        app(NoticeGovernanceService::class)->publishScheduled(
            $intent,
            $this->app->make(NoticePublicationExecutionContext::class),
            app(\App\Shared\Time\CompanyBusinessDate::class)->today()->value(),
        );
    }

    public function test_future_schedule_queues_at_planned_time_and_runs_when_due(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $plannedAt = $this->clock->now()->addHour();
        $notice->forceFill(['planned_publish_at' => $plannedAt])->save();

        $intent = app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);

        Queue::assertPushed(PublishScheduledNoticeJob::class, 1);
        self::assertSame(1, Queue::delayedSize());

        $this->clock->setNow($plannedAt);
        app(NoticePublicationScheduler::class)->run((int) $intent->notice_id, (int) $intent->revision_no);

        self::assertDatabaseHas('notice_publication_intents', [
            'id' => (int) $intent->id,
            'status' => NoticePublicationIntent::STATUS_EXECUTED,
        ]);
        self::assertDatabaseHas('notices', [
            'id' => (int) $notice->id,
            'status' => \App\Modules\Engagement\Models\Notice::STATUS_PUBLISHED,
        ]);
    }

    public function test_duplicate_dispatch_queues_one_delayed_job_and_keeps_long_unique_ttl(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $plannedAt = $this->clock->now()->addDays(10);
        $notice->forceFill(['planned_publish_at' => $plannedAt])->save();
        $scheduler = app(NoticePublicationScheduler::class);
        $intent = $scheduler->schedule($principal, (int) $notice->id);

        $scheduler->schedule($principal, (int) $notice->id);

        Queue::assertPushed(PublishScheduledNoticeJob::class, 1);
        self::assertSame(1, Queue::delayedSize());
        $job = new PublishScheduledNoticeJob((int) $intent->notice_id, (int) $intent->revision_no, $plannedAt->toIso8601String());
        self::assertSame(10 * 86400 + 3600, $job->uniqueFor());
        self::assertNotSame($job->uniqueId(), (new PublishScheduledNoticeJob(
            (int) $intent->notice_id,
            (int) $intent->revision_no,
            $plannedAt->addSecond()->toIso8601String(),
        ))->uniqueId());
    }

    public function test_cancelled_or_rescheduled_old_job_is_safe_noop_at_due_time(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $scheduler = app(NoticePublicationScheduler::class);
        $intent = $scheduler->schedule($principal, (int) $notice->id);
        $oldJob = new PublishScheduledNoticeJob((int) $notice->id, (int) $notice->revision_no);
        $intent->forceFill(['status' => NoticePublicationIntent::STATUS_CANCELLED])->save();

        $oldJob->handle($scheduler);

        self::assertSame(0, (int) $intent->fresh()->attempts);
        self::assertSame(NoticePublicationIntent::STATUS_CANCELLED, $intent->fresh()->status);
        self::assertSame(\App\Modules\Engagement\Models\Notice::STATUS_APPROVED, $notice->fresh()->status);
    }

    public function test_rescheduled_old_job_is_safe_noop_at_the_new_due_time(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $scheduler = app(NoticePublicationScheduler::class);
        $intent = $scheduler->schedule($principal, (int) $notice->id);
        $oldJob = new PublishScheduledNoticeJob((int) $notice->id, (int) $notice->revision_no);
        $newPlannedAt = $this->clock->now()->addHour();
        $notice->forceFill(['planned_publish_at' => $newPlannedAt])->save();
        $this->clock->setNow($newPlannedAt);

        $oldJob->handle($scheduler);

        self::assertSame(0, (int) $intent->fresh()->attempts);
        self::assertSame(NoticePublicationIntent::STATUS_SCHEDULED, $intent->fresh()->status);
        self::assertSame(\App\Modules\Engagement\Models\Notice::STATUS_APPROVED, $notice->fresh()->status);
    }

    public function test_schedule_api_creates_an_intent_for_the_authenticated_mfa_session(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);

        $this->postJson("/v1/engagement/notices/{$notice->id}/schedule", [], [
            'Idempotency-Key' => 'notice-schedule-api',
        ])->assertCreated()
            ->assertJsonPath('data.notice_id', (int) $notice->id)
            ->assertJsonPath('data.status', NoticePublicationIntent::STATUS_SCHEDULED);
    }

    public function test_schedule_api_requires_an_authenticated_session_and_mfa(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $this->forgetPrincipal();

        $this->postJson("/v1/engagement/notices/{$notice->id}/schedule", [], [
            'Idempotency-Key' => 'notice-schedule-unauthenticated',
        ])->assertUnauthorized();

        $mfaPrincipal = new TestPrincipal($fixture['manager_id'], $fixture['employment_a_id'], mfa: false);
        $this->app->instance(Principal::class, $mfaPrincipal);
        $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->set($mfaPrincipal);
        config()->set('iam.mfa.enabled', true);

        $this->postJson("/v1/engagement/notices/{$notice->id}/schedule", [], [
            'Idempotency-Key' => 'notice-schedule-no-mfa',
        ])->assertForbidden();
    }

    public function test_schedule_and_cancel_api_succeed_without_mfa_when_mfa_is_disabled(): void
    {
        config()->set('iam.mfa.enabled', false);
        $fixture = $this->workforceFixture();
        $mfaDisabled = new TestPrincipal(
            $fixture['manager_id'],
            $fixture['employment_a_id'],
            mfa: false,
            sessionId: 'test-session',
        );
        $this->app->instance(Principal::class, $mfaDisabled);
        $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->set($mfaDisabled);
        $notice = $this->scheduledApprovedNotice($mfaDisabled, $fixture['manager_id']);

        $this->postJson("/v1/engagement/notices/{$notice->id}/schedule", [], [
            'Idempotency-Key' => 'notice-schedule-mfa-disabled',
        ])->assertCreated()
            ->assertJsonPath('data.status', NoticePublicationIntent::STATUS_SCHEDULED);

        $this->postJson("/v1/engagement/notices/{$notice->id}/schedule/cancel", [
            'reason' => 'MFA disabled cancellation.',
        ], [
            'Idempotency-Key' => 'notice-cancel-mfa-disabled',
        ])->assertOk()
            ->assertJsonPath('data.status', NoticePublicationIntent::STATUS_CANCELLED);
    }

    public function test_schedule_api_requires_approval_and_cancel_api_records_reason(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $approval = $this->app->make(NoticeApprovalPort::class);
        self::assertInstanceOf(RecordingNoticeApprovalPort::class, $approval);
        $approval->status = 'PENDING';

        $this->postJson("/v1/engagement/notices/{$notice->id}/schedule", [], [
            'Idempotency-Key' => 'notice-schedule-not-approved',
        ])->assertConflict()->assertJsonPath('data.reason', 'NOTICE_NOT_APPROVED');

        $approval->status = 'APPROVED';
        $this->postJson("/v1/engagement/notices/{$notice->id}/schedule", [], [
            'Idempotency-Key' => 'notice-schedule-approved',
        ])->assertCreated();

        $this->postJson("/v1/engagement/notices/{$notice->id}/schedule/cancel", [
            'reason' => 'Changed publication plan.',
        ], [
            'Idempotency-Key' => 'notice-cancel-api',
        ])->assertOk()
            ->assertJsonPath('data.status', NoticePublicationIntent::STATUS_CANCELLED)
            ->assertJsonPath('data.cancellation_reason', 'Changed publication plan.');
    }

    public function test_key_only_job_carries_only_notice_and_revision_ids(): void
    {
        $job = new PublishScheduledNoticeJob(77, 4);

        self::assertSame(77, $job->noticeId);
        self::assertSame(4, $job->revisionNo);
        self::assertArrayHasKey('noticeId', get_object_vars($job));
        self::assertArrayHasKey('revisionNo', get_object_vars($job));
        self::assertArrayNotHasKey('initiator', get_object_vars($job));
        self::assertArrayNotHasKey('principal', get_object_vars($job));
        self::assertArrayNotHasKey('authVersion', get_object_vars($job));
    }

    public function test_scheduled_job_uses_plan_time_for_unique_lock_and_ttl(): void
    {
        $job = new PublishScheduledNoticeJob(77, 4, '2026-11-23T04:00:00+00:00');

        self::assertInstanceOf(ShouldBeUnique::class, $job);
        self::assertSame('77:4:2026-11-23T04:00:00+00:00', $job->uniqueId());
        self::assertSame(14400, $job->uniqueFor());
    }

    public function test_provider_failure_keeps_notification_retryable_and_receipt_is_recorded_once(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $channel = new RecordingNoticeProvider([
            NotificationReceipt::failed('SYNTHETIC_PROVIDER_TIMEOUT'),
            NotificationReceipt::delivered('synthetic-provider-message-1'),
        ]);
        $this->app->instance(\App\Modules\Engagement\Contracts\ExternalNotificationChannel::class, $channel);

        $intent = app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);
        app(NoticePublicationScheduler::class)->run((int) $intent->notice_id, (int) $intent->revision_no);
        app(NoticePublicationScheduler::class)->run((int) $intent->notice_id, (int) $intent->revision_no);

        self::assertSame(3, $channel->calls);
        self::assertDatabaseCount('notice_audience_snapshots', 3);
        self::assertDatabaseCount('notifications', 3);
        self::assertDatabaseCount('notification_deliveries', 3);
        self::assertDatabaseHas('notification_deliveries', [
            'status' => 'SENT',
            'provider_message_id' => 'synthetic-provider-message-1',
        ]);
    }

    public function test_scheduled_provider_calls_wait_for_the_outer_publication_commit(): void
    {
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->scheduledApprovedNotice($principal, $fixture['manager_id']);
        $channel = new RecordingNoticeProvider;
        $this->app->instance(\App\Modules\Engagement\Contracts\ExternalNotificationChannel::class, $channel);

        $intent = app(NoticePublicationScheduler::class)->schedule($principal, (int) $notice->id);

        DB::transaction(function () use ($intent, $channel): void {
            app(NoticePublicationScheduler::class)->run((int) $intent->notice_id, (int) $intent->revision_no);

            self::assertSame(0, $channel->calls);
        });

        self::assertSame(3, $channel->calls);
    }

    private function scheduledApprovedNotice(Principal $principal, int $ownerId): \App\Modules\Engagement\Models\Notice
    {
        $notice = \App\Modules\Engagement\Models\Notice::query()->create([
            'title' => 'Synthetic scheduled notice',
            'body' => 'Synthetic scheduled notice body.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 01:00:00',
            'planned_publish_at' => '2026-11-23 01:00:00',
            'created_by' => $ownerId,
            'status' => \App\Modules\Engagement\Models\Notice::STATUS_APPROVED,
            'requires_ack' => false,
            'audience_count' => 1,
            'approval_case_id' => 70001,
            'approved_at' => '2026-11-23 00:30:00',
            'approved_by' => $ownerId,
        ]);

        $this->app->instance(NoticeApprovalPort::class, new RecordingNoticeApprovalPort((int) $notice->id));

        return $notice->refresh();
    }

    private function setPlan(\App\Modules\Engagement\Models\Notice $notice, \Illuminate\Database\Eloquent\Model $intent, \Carbon\CarbonImmutable $plannedAt): void
    {
        $notice->forceFill(['planned_publish_at' => $plannedAt])->save();
        $intent->forceFill(['planned_publish_at' => $plannedAt])->save();
    }

    private function createNoticePublishBinding(TestPrincipal $principal): AuthorityBinding
    {
        return AuthorityBinding::factory()
            ->forPrincipal($principal->userId(), $principal->authVersion())
            ->anchor(AnchorType::COMPANY, null)
            ->create([
                'capability_code' => 'engagement.notice.publish',
                'valid_from' => $this->clock->now()->subDay()->startOfDay()->utc(),
                'valid_to' => $this->clock->now()->addDay()->endOfDay()->utc(),
            ]);
    }
}

final class RecordingNoticePublicationDispatcher implements NoticePublicationDispatcher
{
    /** @var list<array{int, int}> */
    public array $keys = [];

    public function dispatch(int $noticeId, int $revisionNo): void
    {
        $key = [$noticeId, $revisionNo];
        DB::afterCommit(function () use ($key): void {
            if (! in_array($key, $this->keys, true)) {
                $this->keys[] = $key;
            }
        });
    }
}

final class RecordingNoticePublicationAuthorizationEvidenceReader implements NoticePublicationAuthorizationEvidenceReader
{
    public bool $hasStableEvidence = true;

    public ?string $authorizationValidUntil = null;

    /** @var list<string|null> */
    public array $authorizationValidUntilValues = [];

    public function __construct(private readonly \Tests\Support\AllowAllAuthorizer $authorizer) {}

    /**
     * @param  list<AnchorRef>  $anchors
     * @return list<array{binding_id: int, capability: string, anchor_type: string, anchor_id: int|null, valid_to: string|null}>
     */
    public function captureNoticePublicationEvidence(Principal $principal, array $anchors, string $businessDate): array
    {
        if (! $this->hasStableEvidence) {
            return [];
        }

        $evidence = [];
        foreach ($anchors as $index => $anchor) {
            if ($this->authorizer->allows($principal, 'engagement.notice.publish', $anchor, $businessDate)) {
                $validToValues = $this->authorizationValidUntilValues !== []
                    ? $this->authorizationValidUntilValues
                    : [$this->authorizationValidUntil];

                foreach ($validToValues as $valueIndex => $validTo) {
                    $evidence[] = [
                        'binding_id' => ($index * 100) + $valueIndex + 1,
                        'capability' => 'engagement.notice.publish',
                        'anchor_type' => $anchor->type->value,
                        'anchor_id' => $anchor->id,
                        'valid_to' => $validTo,
                    ];
                }
            }
        }

        return $evidence;
    }

    /**
     * @param  list<array{binding_id: int, capability: string, anchor_type: string, anchor_id: int|null, valid_to: string|null}>  $evidence
     * @param  list<AnchorRef>  $anchors
     */
    public function noticePublicationEvidenceIsCurrent(
        int $userId,
        int $authVersion,
        array $evidence,
        array $anchors,
        string $businessDate,
    ): bool {
        if (! $this->hasStableEvidence || $evidence === []) {
            return false;
        }

        foreach ($evidence as $captured) {
            foreach ($anchors as $anchor) {
                if ($captured['anchor_type'] === $anchor->type->value
                    && $captured['anchor_id'] === $anchor->id
                    && in_array(
                        $captured['valid_to'],
                        $this->authorizationValidUntilValues !== []
                            ? $this->authorizationValidUntilValues
                            : [$this->authorizationValidUntil],
                        true,
                    )) {
                    return true;
                }
            }
        }

        return false;
    }
}

final class RecordingNoticeApprovalPort implements NoticeApprovalPort
{
    public string $status = 'APPROVED';

    public function __construct(public int $noticeId = 1) {}

    public function ensureTemplate(): void {}

    public function open(
        \App\Modules\Workflow\Contracts\WorkflowPrincipal $principal,
        int $noticeId,
        string $title,
        int $audienceCount,
        array $recipientUserIds,
        string $businessDate,
    ): array {
        return ['case_id' => 70001, 'case_no' => 'CASE-70001', 'status' => 'SUBMITTED'];
    }

    public function decide(
        \App\Modules\Workflow\Contracts\WorkflowPrincipal $principal,
        int $noticeId,
        int $caseId,
        string $action,
        string $comment,
        string $businessDate,
        ?string $reason = null,
    ): array {
        return ['case_id' => 70001, 'case_status' => 'APPROVED', 'effect_status' => 'NONE'];
    }

    public function find(int $caseId): array
    {
        return ['status' => $this->status, 'payload' => ['notice_id' => $this->noticeId]];
    }

    public function statuses(array $caseIds): array
    {
        return array_fill_keys($caseIds, 'APPROVED');
    }
}

final class RecordingNoticeProvider implements \App\Modules\Engagement\Contracts\ExternalNotificationChannel
{
    public int $calls = 0;

    /** @var list<NotificationReceipt> */
    private array $receipts;

    /**
     * @param  list<NotificationReceipt>  $receipts
     */
    public function __construct(array $receipts = [])
    {
        $this->receipts = $receipts;
    }

    public function channel(): string
    {
        return 'LOG_STUB';
    }

    /** @param  array<string, mixed>  $payload */
    public function send(string $type, int $userId, array $payload): NotificationReceipt
    {
        $this->calls++;

        return array_shift($this->receipts) ?? NotificationReceipt::delivered('synthetic-provider-message-'.$this->calls);
    }
}
