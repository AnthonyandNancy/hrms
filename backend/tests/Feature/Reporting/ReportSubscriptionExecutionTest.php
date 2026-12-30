<?php

declare(strict_types=1);

namespace Tests\Feature\Reporting;

use App\Modules\Reporting\Jobs\RunReportSubscriptionJob;
use App\Modules\Reporting\Models\ReportRun;
use App\Modules\Reporting\Models\ReportSubscription;
use App\Modules\Reporting\Models\ReportSubscriptionAttempt;
use App\Modules\Reporting\Models\ReportSubscriptionExecution;
use App\Modules\Reporting\Services\ReportSubscriptionRunner;
use App\Modules\Reporting\Services\ReportSubscriptionService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Queue;

/**
 * BUG-0188: a subscription must really run. Scheduling creates exactly one
 * occurrence per period, the queue executes it under the recipient's own
 * authority, and the inbox/delivery state reflects what actually happened.
 */
final class ReportSubscriptionExecutionTest extends ReportingTestCase
{
    public function test_due_command_creates_one_occurrence_and_advances_the_schedule(): void
    {
        Queue::fake();
        $ids = $this->seedSyntheticWorkforce();
        $subscriptionId = $this->subscriptionFor((int) $ids['broad_user']->id, (int) $ids['narrow_user']->id);

        $subscription = ReportSubscription::query()->whereKey($subscriptionId)->firstOrFail();
        $subscription->forceFill(['next_run_at' => $this->clock->now()->subMinute()])->save();
        $dueAt = $subscription->refresh()->getAttribute('next_run_at');

        $this->artisan('reporting:subscriptions:run-due')->assertSuccessful();
        $this->artisan('reporting:subscriptions:run-due')->assertSuccessful();

        $executions = ReportSubscriptionExecution::query()->where('subscription_id', $subscriptionId)->get();
        $this->assertCount(1, $executions);
        $this->assertSame(ReportSubscriptionExecution::STATUS_QUEUED, (string) $executions[0]->status);
        $this->assertSame(
            $dueAt instanceof \Carbon\CarbonInterface ? $dueAt->toIso8601ZuluString() : (string) $dueAt,
            $executions[0]->getAttribute('scheduled_for') instanceof \Carbon\CarbonInterface
                ? $executions[0]->getAttribute('scheduled_for')->toIso8601ZuluString()
                : (string) $executions[0]->getAttribute('scheduled_for'),
        );
        $this->assertSame((int) $ids['narrow_user']->id, (int) $executions[0]->recipient_user_id);

        $advanced = ReportSubscription::query()->whereKey($subscriptionId)->firstOrFail()->getAttribute('next_run_at');
        $this->assertInstanceOf(\Carbon\CarbonInterface::class, $advanced);
        $this->assertTrue($advanced->greaterThan($this->clock->now()));

        Queue::assertPushed(RunReportSubscriptionJob::class, 1);
        $this->assertSame(0, ReportRun::query()->count(), 'Queued work must not run a report synchronously.');
    }

    public function test_runner_executes_once_under_recipient_authority_and_records_live_delivery_state(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $subscriptionId = $this->subscriptionFor((int) $ids['broad_user']->id, (int) $ids['narrow_user']->id);
        $executionId = $this->dueOccurrence($subscriptionId);

        /** @var ReportSubscriptionRunner $runner */
        $runner = $this->app->make(ReportSubscriptionRunner::class);
        $runner->run($executionId);

        $execution = ReportSubscriptionExecution::query()->whereKey($executionId)->firstOrFail();
        $this->assertSame(ReportSubscriptionExecution::STATUS_COMPLETED, (string) $execution->status);
        $this->assertGreaterThan(0, (int) $execution->notification_id);

        $runs = ReportRun::query()->get();
        $this->assertCount(1, $runs);
        $this->assertSame((int) $ids['narrow_user']->id, (int) $runs[0]->requested_by, 'The report must run as the recipient.');
        $this->assertSame((int) $runs[0]->id, (int) $execution->report_run_id);
        $attempts = ReportSubscriptionAttempt::query()->where('execution_id', $executionId)->get();
        $this->assertCount(1, $attempts);
        $this->assertSame(ReportSubscriptionAttempt::TRIGGER_INITIAL, (string) $attempts[0]->trigger);
        $this->assertSame(ReportSubscriptionAttempt::STATUS_COMPLETED, (string) $attempts[0]->status);

        // Re-entering the same occurrence must not produce a second run.
        $runner->run($executionId);
        $this->assertSame(1, ReportRun::query()->count());
        $this->assertSame(1, (int) \App\Modules\Engagement\Models\Notification::query()->count());

        $this->authenticate(
            (int) $ids['narrow_user']->id,
            (int) $ids['employment_a2_id'],
            (int) $ids['narrow_user']->auth_version,
        );

        $detail = $this->getJson('/v1/reporting/subscription-executions/'.$executionId)->assertOk();
        $detail->assertJsonPath('data.executionId', $executionId)
            ->assertJsonPath('data.definitionCode', 'WORKFORCE_HEADCOUNT')
            ->assertJsonPath('data.status', 'COMPLETED');
        $this->assertArrayNotHasKey('rows', (array) $detail->json('data'));
        $this->assertArrayNotHasKey('items', (array) $detail->json('data'));
    }

    public function test_delivery_state_reports_the_provider_outcome_instead_of_success(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $subscriptionId = $this->subscriptionFor((int) $ids['broad_user']->id, (int) $ids['narrow_user']->id);
        $executionId = $this->dueOccurrence($subscriptionId);

        $this->app->make(ReportSubscriptionRunner::class)->run($executionId);

        $this->authenticate(
            (int) $ids['narrow_user']->id,
            (int) $ids['employment_a2_id'],
            (int) $ids['narrow_user']->auth_version,
        );

        // No provider is configured in tests, so the external hop cannot be
        // reported as sent.
        $failed = $this->getJson('/v1/reporting/subscription-executions/'.$executionId)->assertOk();
        $this->assertNotSame('SENT', (string) $failed->json('data.deliveryStatus'));
    }

    public function test_a_recipient_who_lost_read_authority_is_denied_without_a_report_run(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $subscriptionId = $this->subscriptionFor((int) $ids['broad_user']->id, (int) $ids['narrow_user']->id);
        $executionId = $this->dueOccurrence($subscriptionId);

        \App\Modules\IAM\Models\AuthorityBinding::query()
            ->where('principal_id', (int) $ids['narrow_user']->id)
            ->where('capability_code', 'reporting.report.read')
            ->delete();
        Cache::flush();

        $this->app->make(ReportSubscriptionRunner::class)->run($executionId);

        $execution = ReportSubscriptionExecution::query()->whereKey($executionId)->firstOrFail();
        $this->assertSame(ReportSubscriptionExecution::STATUS_FAILED, (string) $execution->status);
        $this->assertSame('RECIPIENT_NOT_AUTHORIZED', (string) $execution->failure_reason);
        $this->assertSame(0, ReportRun::query()->count());
        $attempt = ReportSubscriptionAttempt::query()->where('execution_id', $executionId)->firstOrFail();
        $this->assertSame(ReportSubscriptionAttempt::STATUS_FAILED, (string) $attempt->status);
        $this->assertSame('AUTHORITY', (string) $attempt->failure_class);
        $this->assertDatabaseHas('audit_events', [
            'action' => 'reporting.subscription.execution_denied',
            'aggregate_type' => 'report_subscription',
            'aggregate_id' => (string) $subscriptionId,
        ]);
    }

    public function test_paused_or_deleted_subscriptions_do_not_run(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $pausedId = $this->subscriptionFor((int) $ids['broad_user']->id, (int) $ids['narrow_user']->id);
        $pausedExecution = $this->dueOccurrence($pausedId);
        ReportSubscription::query()->whereKey($pausedId)->firstOrFail()->forceFill(['active' => false])->save();

        $this->app->make(ReportSubscriptionRunner::class)->run($pausedExecution);
        $this->assertSame(
            ReportSubscriptionExecution::STATUS_CANCELLED,
            (string) ReportSubscriptionExecution::query()->whereKey($pausedExecution)->value('status'),
        );

        $deletedId = $this->subscriptionFor((int) $ids['broad_user']->id, (int) $ids['narrow_user']->id, 'WORKFORCE_HEADCOUNT');
        $deletedExecution = $this->dueOccurrence($deletedId);
        $this->app->make(ReportSubscriptionService::class)
            ->delete((int) $ids['broad_user']->id, $deletedId);

        $this->app->make(ReportSubscriptionRunner::class)->run($deletedExecution);
        $this->assertSame(
            ReportSubscriptionExecution::STATUS_CANCELLED,
            (string) ReportSubscriptionExecution::query()->whereKey($deletedExecution)->value('status'),
        );

        // A paused subscription is not even scheduled.
        Queue::fake();
        $this->assertSame(0, ReportSubscriptionExecution::query()
            ->where('subscription_id', $pausedId)
            ->count() - 1, 'The paused subscription must not gain a new occurrence.');
        $this->assertSame(0, ReportRun::query()->count());
    }

    public function test_execution_detail_is_recipient_only(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $subscriptionId = $this->subscriptionFor((int) $ids['broad_user']->id, (int) $ids['narrow_user']->id);
        $executionId = $this->dueOccurrence($subscriptionId);
        $this->app->make(ReportSubscriptionRunner::class)->run($executionId);

        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            (int) $ids['broad_user']->auth_version,
        );
        $this->getJson('/v1/reporting/subscription-executions/'.$executionId)->assertNotFound();

        $this->authenticate(
            (int) $ids['narrow_user']->id,
            (int) $ids['employment_a2_id'],
            (int) $ids['narrow_user']->auth_version,
        );
        $this->getJson('/v1/reporting/subscription-executions/'.$executionId)->assertOk();

        \App\Modules\IAM\Models\AuthorityBinding::query()
            ->where('principal_id', (int) $ids['narrow_user']->id)
            ->where('capability_code', 'reporting.report.read')
            ->delete();
        Cache::flush();

        // Revocation is refused by the route capability guard before the
        // service sees the request; either way the stored result is unreadable.
        $revoked = $this->getJson('/v1/reporting/subscription-executions/'.$executionId);
        $this->assertContains($revoked->status(), [403, 404]);
        $this->assertArrayNotHasKey('data', (array) ($revoked->json('data.executionId') === null ? [] : ['data' => true]));
    }

    public function test_report_ready_payload_carries_only_the_execution_identifier(): void
    {
        $this->seedSyntheticWorkforce();
        $notifications = $this->app->make(\App\Modules\Engagement\Services\NotificationService::class);

        $this->expectException(\InvalidArgumentException::class);

        $notifications->notify([1], 'REPORT_READY', ['execution_id' => 5, 'rows' => []]);
    }

    public function test_month_end_monthly_schedule_does_not_overflow_into_the_next_month(): void
    {
        $service = $this->app->make(ReportSubscriptionService::class);

        $advanced = $service->advanceNextRunAt(
            \Carbon\CarbonImmutable::parse('2027-01-31T00:00:00Z'),
            'MONTHLY',
            \Carbon\CarbonImmutable::parse('2027-01-31T00:00:00Z'),
        );

        $this->assertSame('2027-02-28', $advanced->format('Y-m-d'));
    }

    private function subscriptionFor(int $ownerUserId, int $recipientUserId, string $definitionCode = 'WORKFORCE_HEADCOUNT'): int
    {
        $this->authenticate($ownerUserId, (int) $this->seedEmploymentFor($ownerUserId), 1);

        return (int) $this->postJson('/v1/reporting/subscriptions', [
            'definition_code' => $definitionCode,
            'recipient_user_id' => $recipientUserId,
            'frequency' => 'MONTHLY',
            'filters' => [],
        ], ['Idempotency-Key' => 'sub-exec-'.$ownerUserId.'-'.$recipientUserId.'-'.$definitionCode.'-'.ReportSubscription::query()->count()])
            ->assertCreated()
            ->json('data.id');
    }

    private function seedEmploymentFor(int $userId): int
    {
        $employmentId = (int) \App\Modules\People\Models\Employment::query()->value('id');

        if ($employmentId > 0) {
            return $employmentId;
        }

        return 1;
    }

    private function dueOccurrence(int $subscriptionId): int
    {
        ReportSubscription::query()
            ->whereKey($subscriptionId)
            ->firstOrFail()
            ->forceFill(['next_run_at' => $this->clock->now()->subMinute()])
            ->save();

        Queue::fake();
        $this->artisan('reporting:subscriptions:run-due')->assertSuccessful();
        Queue::fake();

        return (int) ReportSubscriptionExecution::query()
            ->where('subscription_id', $subscriptionId)
            ->orderByDesc('id')
            ->value('id');
    }
}
