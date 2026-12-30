<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Services;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\Organization\Contracts\CompanyProfileReader;
use App\Modules\Reporting\Contracts\ReportSubscriptionAccessChecker;
use App\Modules\Reporting\Jobs\RunReportSubscriptionJob;
use App\Modules\Reporting\Models\ReportSubscription;
use App\Modules\Reporting\Models\ReportSubscriptionAttempt;
use App\Modules\Reporting\Models\ReportSubscriptionExecution;
use App\Modules\Reporting\Models\ReportSubscriptionSkip;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Projections\ProjectionResult;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;

/**
 * Report subscription lifecycle. A subscription is metadata only: every run
 * re-authorizes the recipient through the live authorization engine before a
 * report projection may be built, and the stored execution keeps only the run
 * identity, never the rows.
 */
final class ReportSubscriptionService implements ReportSubscriptionAccessChecker
{
    /** @var list<string> */
    public const FREQUENCIES = ReportSchedulePolicy::FREQUENCIES;

    public function __construct(
        private readonly ReportService $reports,
        private readonly Authorizer $authorizer,
        private readonly AccessSubjectStateDirectory $subjects,
        private readonly AuditRecorder $audit,
        private readonly CompanyBusinessDate $businessDates,
        private readonly Clock $clock,
        private readonly ReportSchedulePolicy $schedule,
        private readonly CompanyProfileReader $companyProfiles,
    ) {}

    public function canOpen(int $executionId, int $userId): bool
    {
        $execution = ReportSubscriptionExecution::query()->whereKey($executionId)->first();

        if ($execution === null || (string) $execution->status !== ReportSubscriptionExecution::STATUS_COMPLETED) {
            return false;
        }

        $recipient = ReportSubscriptionAttempt::query()
            ->where('execution_id', $executionId)
            ->where('recipient_user_id', $userId)
            ->where('status', ReportSubscriptionAttempt::STATUS_COMPLETED)
            ->exists();

        if (! $recipient) {
            return false;
        }

        try {
            $this->reports->definition((string) $execution->definition_code);
        } catch (\Throwable) {
            return false;
        }

        return $this->recipientCanRead($userId);
    }

    /**
     * The occurrence detail a recipient may open. Anyone else, including the
     * subscription owner, receives a 404 so existence is not leaked.
     *
     * @return array<string, mixed>
     */
    public function executionContext(Principal $principal, int $executionId): array
    {
        $execution = ReportSubscriptionExecution::query()->whereKey($executionId)->first();
        $userId = (int) $principal->userId();

        if ($execution === null || ! ReportSubscriptionAttempt::query()
            ->where('execution_id', $executionId)
            ->where('recipient_user_id', $userId)
            ->exists()) {
            throw new NotFoundOrForbiddenException;
        }

        if (! $this->authorizer->permits($principal, 'reporting.report.read', $this->businessDates->today()->value())) {
            throw new NotFoundOrForbiddenException;
        }

        return [
            'executionId' => (int) $execution->id,
            'subscriptionId' => (int) $execution->subscription_id,
            'definitionCode' => (string) $execution->definition_code,
            'asOf' => (string) $execution->as_of,
            'filters' => (array) ($execution->filters_json ?? []),
            'status' => (string) $execution->status,
            'resultKind' => $execution->result_kind,
            'failureReason' => $execution->failure_reason,
            'failureClass' => $execution->failure_class,
            'reportRunId' => $execution->report_run_id !== null ? (int) $execution->report_run_id : null,
            'notificationId' => $execution->notification_id !== null && (int) $execution->notification_id > 0
                ? (int) $execution->notification_id
                : null,
            'deliveryStatus' => $this->deliveryStatus($execution),
            'deliveryError' => null,
            'notificationState' => (string) $execution->notification_state,
            'notificationAttempts' => (int) $execution->notification_attempts,
            'plannedBusinessDate' => $execution->planned_business_date instanceof CarbonInterface
                ? $execution->planned_business_date->format('Y-m-d')
                : $execution->planned_business_date,
            'scheduleTimezone' => $execution->schedule_timezone,
            'scheduledFor' => $this->isoOrNull($execution->getAttribute('scheduled_for')),
            'nextAttemptAt' => $this->isoOrNull($execution->getAttribute('next_attempt_at')),
            'completedAt' => $this->isoOrNull($execution->getAttribute('completed_at')),
            'attempts' => $this->attemptPayloads($executionId),
            'allowedActions' => $this->allowedActions($principal, $execution),
        ];
    }

    /**
     * Re-authorize a stored subscription's recipient right before a run. A
     * denied recipient produces audit evidence and no report.
     */
    public function recipientAuthorizedForStoredSubscription(ReportSubscription $subscription): bool
    {
        $authorized = $this->recipientCanRead((int) $subscription->recipient_user_id);

        if (! $authorized) {
            $this->audit->record(
                actorUserId: (int) $subscription->owner_user_id,
                action: 'reporting.subscription.execution_denied',
                aggregateType: 'report_subscription',
                aggregateId: (int) $subscription->id,
                metadata: ['reason' => 'RECIPIENT_NOT_AUTHORIZED'],
            );
        }

        return $authorized;
    }

    /**
     * Move a schedule forward past the given instant without ever shortening a
     * period: a monthly schedule that starts on the 31st stays on the last day
     * of the next month instead of overflowing into the month after.
     */
    public function advanceNextRunAt(CarbonImmutable $scheduledFor, string $frequency, CarbonImmutable $now): CarbonImmutable
    {
        $timezone = $this->companyProfiles->current()->timezone;
        $local = $scheduledFor->setTimezone(new \DateTimeZone($timezone));

        return $this->schedule->nextAfter(
            $local->format('Y-m-d'),
            $local->format('H:i:s'),
            $frequency,
            $now,
            $timezone,
        );
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function create(int $actorUserId, array $input): array
    {
        $definitionCode = strtoupper(trim((string) ($input['definition_code'] ?? '')));
        $definition = $this->reports->definition($definitionCode);
        $frequency = strtoupper((string) ($input['frequency'] ?? ''));
        $recipientUserId = (int) ($input['recipient_user_id'] ?? 0);
        $filters = $this->approvedFilters($definition, $input['filters'] ?? []);

        if (! in_array($frequency, self::FREQUENCIES, true)) {
            throw new ValidationException(['frequency' => ['Frequency must be DAILY, WEEKLY, MONTHLY or QUARTERLY.']], 'The given data was invalid.', ['reason' => 'INVALID_SUBSCRIPTION_FREQUENCY']);
        }

        if ($recipientUserId <= 0) {
            throw new ValidationException(['recipient_user_id' => ['A valid recipient_user_id is required.']], 'The given data was invalid.', ['reason' => 'RECIPIENT_REQUIRED']);
        }

        if (! $this->recipientCanRead($recipientUserId)) {
            throw new ValidationException(['recipient_user_id' => ['The recipient must currently hold reporting.report.read.']], 'The given data was invalid.', ['reason' => 'RECIPIENT_NOT_AUTHORIZED']);
        }

        $now = $this->clock->now();
        $timezone = $this->companyProfiles->current()->timezone;
        $anchor = $this->schedule->capture($now, $timezone);

        $subscription = ReportSubscription::query()->create([
            'owner_user_id' => $actorUserId,
            'recipient_user_id' => $recipientUserId,
            'definition_code' => (string) $definition['code'],
            'frequency' => $frequency,
            'filters_json' => $filters,
            'active' => true,
            'last_run_at' => null,
            'anchor_local_date' => $anchor['anchor_local_date'],
            'anchor_local_time' => $anchor['anchor_local_time'],
            'schedule_revision' => 1,
            'config_revision' => 1,
            'schedule_timezone' => $timezone,
            'next_run_at' => $this->schedule->nextAfter(
                $anchor['anchor_local_date'],
                $anchor['anchor_local_time'],
                $frequency,
                $now,
                $timezone,
            ),
        ]);

        $this->audit->record(
            actorUserId: $actorUserId,
            action: 'reporting.subscription.created',
            aggregateType: 'report_subscription',
            aggregateId: (int) $subscription->id,
            after: $this->payload($subscription),
        );

        return $this->payload($subscription);
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function update(int $actorUserId, int $subscriptionId, array $input): array
    {
        return DB::transaction(function () use ($actorUserId, $subscriptionId, $input): array {
            $subscription = ReportSubscription::query()
                ->where('owner_user_id', $actorUserId)
                ->whereKey($subscriptionId)
                ->lockForUpdate()
                ->first();

            if ($subscription === null) {
                throw new NotFoundOrForbiddenException;
            }

            $before = $this->payload($subscription);
            $changes = [];
            $action = null;
            $configChanged = false;
            $scheduleChanged = false;
            $active = (bool) $subscription->active;

            if (array_key_exists('active', $input)) {
                $active = filter_var($input['active'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);

                if ($active === null) {
                    throw new ValidationException(['active' => ['active must be a boolean.']], 'The given data was invalid.', ['reason' => 'INVALID_SUBSCRIPTION_STATE']);
                }

                if ((bool) $subscription->active !== $active) {
                    $action = $active ? 'reporting.subscription.resumed' : 'reporting.subscription.paused';
                    $changes['active'] = $active;
                    $scheduleChanged = true;
                }
            }

            if (array_key_exists('definition_code', $input)) {
                $definition = $this->reports->definition(strtoupper((string) $input['definition_code']));
                $changes['definition_code'] = (string) $definition['code'];
                $changes['filters_json'] = $this->approvedFilters($definition, $input['filters'] ?? $subscription->filters_json ?? []);
                $configChanged = true;
            }

            if (array_key_exists('recipient_user_id', $input)) {
                $recipientUserId = (int) $input['recipient_user_id'];

                if ($recipientUserId <= 0 || ! $this->recipientCanRead($recipientUserId)) {
                    throw new ValidationException(['recipient_user_id' => ['The recipient must currently hold reporting.report.read.']], 'The given data was invalid.', ['reason' => 'RECIPIENT_NOT_AUTHORIZED']);
                }

                $changes['recipient_user_id'] = $recipientUserId;
                $configChanged = true;
            }

            $frequency = (string) $subscription->frequency;
            $anchor = $this->scheduleAnchor($subscription);

            if (array_key_exists('frequency', $input)) {
                $frequency = strtoupper((string) $input['frequency']);

                if (! in_array($frequency, self::FREQUENCIES, true)) {
                    throw new ValidationException(['frequency' => ['Frequency must be DAILY, WEEKLY, MONTHLY or QUARTERLY.']], 'The given data was invalid.', ['reason' => 'INVALID_SUBSCRIPTION_FREQUENCY']);
                }

                if ($frequency !== (string) $subscription->frequency) {
                    $anchor = $this->schedule->capture(
                        $this->clock->now(),
                        $this->companyProfiles->current()->timezone,
                    );
                    $changes['frequency'] = $frequency;
                    $changes['anchor_local_date'] = $anchor['anchor_local_date'];
                    $changes['anchor_local_time'] = $anchor['anchor_local_time'];
                    $scheduleChanged = true;
                }
            }

            if (array_key_exists('filters', $input) && ! array_key_exists('filters_json', $changes)) {
                $definition = $this->reports->definition((string) $subscription->definition_code);
                $changes['filters_json'] = $this->approvedFilters($definition, $input['filters']);
                $configChanged = true;
            }

            if ($scheduleChanged) {
                $changes['schedule_revision'] = (int) $subscription->schedule_revision + 1;

                if ($active) {
                    $changes['next_run_at'] = $this->schedule->nextAfter(
                        $anchor['anchor_local_date'],
                        $anchor['anchor_local_time'],
                        $frequency,
                        $this->clock->now(),
                        $this->companyProfiles->current()->timezone,
                    );
                    $changes['schedule_timezone'] = $this->companyProfiles->current()->timezone;
                }
            }

            if ($configChanged) {
                $changes['config_revision'] = (int) $subscription->config_revision + 1;
            }

            if ($changes === []) {
                throw new ValidationException(['active' => ['At least one subscription field must be supplied.']], 'The given data was invalid.', ['reason' => 'NO_SUBSCRIPTION_CHANGES']);
            }

            $subscription->forceFill($changes)->save();
            $subscription->refresh();

            $this->audit->record(
                actorUserId: $actorUserId,
                action: $action ?? 'reporting.subscription.updated',
                aggregateType: 'report_subscription',
                aggregateId: (int) $subscription->id,
                before: $before,
                after: $this->payload($subscription),
            );

            return $this->payload($subscription);
        });
    }

    /**
     * @return array<string, mixed>
     */
    public function delete(int $actorUserId, int $subscriptionId): array
    {
        $subscription = $this->owned($actorUserId, $subscriptionId);
        $before = $this->payload($subscription);
        $subscription->delete();

        $this->audit->record(
            actorUserId: $actorUserId,
            action: 'reporting.subscription.deleted',
            aggregateType: 'report_subscription',
            aggregateId: $subscriptionId,
            before: $before,
        );

        return ['id' => $subscriptionId, 'deleted' => true];
    }

    /**
     * @return array<string, mixed>
     */
    public function payloadForId(int $actorUserId, int $subscriptionId): array
    {
        return $this->payload($this->owned($actorUserId, $subscriptionId));
    }

    public function listing(int $actorUserId, int $page, int $pageSize): ProjectionResult
    {
        $query = ReportSubscription::query()
            ->where('owner_user_id', $actorUserId)
            ->orderByDesc('id');

        $total = (int) $query->clone()->count();
        $items = $query->forPage($page, $pageSize)
            ->get()
            ->map(fn (ReportSubscription $subscription): array => $this->payload($subscription))
            ->all();

        return new ProjectionResult(
            items: $items,
            page: $page,
            pageSize: $pageSize,
            total: $total,
            asOf: $this->businessDates->today()->value(),
            freshness: ProjectionResult::FRESHNESS_LIVE,
            sourceHash: hash('sha256', json_encode($items, JSON_THROW_ON_ERROR)),
            partial: false,
            partialReason: null,
            drilldown: null,
        );
    }

    /**
     * @return array{items: list<array<string, mixed>>, page: int, page_size: int, total: int}
     */
    public function executionHistory(int $actorUserId, int $page, int $pageSize): array
    {
        $executions = ReportSubscriptionExecution::query()
            ->whereHas('attempts', static fn ($query) => $query->where('recipient_user_id', $actorUserId))
            ->orderByDesc('scheduled_for')
            ->get()
            ->map(fn (ReportSubscriptionExecution $execution): array => [
                ...$this->executionSummary($execution),
                'kind' => 'EXECUTION',
            ]);

        $subscriptionIds = ReportSubscription::query()
            ->withTrashed()
            ->where('recipient_user_id', $actorUserId)
            ->pluck('id');
        $skips = [];

        foreach (ReportSubscriptionSkip::query()
            ->whereIn('subscription_id', $subscriptionIds)
            ->orderByDesc('skipped_until')
            ->get() as $skip) {
            $skips[] = [
                'kind' => 'SKIPPED',
                'id' => (int) $skip->id,
                'subscriptionId' => (int) $skip->subscription_id,
                'status' => 'SKIPPED',
                'scheduledFor' => CarbonImmutable::parse((string) $skip->getAttribute('skipped_from'))->toIso8601ZuluString(),
                'skippedUntil' => CarbonImmutable::parse((string) $skip->getAttribute('skipped_until'))->toIso8601ZuluString(),
                'occurrences' => (int) $skip->occurrences,
                'reason' => (string) $skip->reason,
            ];
        }

        $items = $executions->concat(collect($skips))
            ->sortByDesc(static fn (array $item): string => (string) ($item['scheduledFor'] ?? ''))
            ->values();
        $total = $items->count();

        return [
            'items' => $items->forPage($page, $pageSize)->values()->all(),
            'page' => $page,
            'page_size' => $pageSize,
            'total' => $total,
        ];
    }

    /**
     * Retry the failed report attempt, or only the missing inbox notification
     * when the report itself succeeded. The same occurrence is always reused.
     *
     * @return array<string, mixed>
     */
    public function retryExecution(int $actorUserId, int $executionId): array
    {
        $result = DB::transaction(function () use ($actorUserId, $executionId): array {
            $execution = ReportSubscriptionExecution::query()
                ->whereKey($executionId)
                ->lockForUpdate()
                ->first();

            if ($execution === null) {
                throw new NotFoundOrForbiddenException;
            }

            $latestAttempt = ReportSubscriptionAttempt::query()
                ->where('execution_id', $executionId)
                ->orderByDesc('attempt_no')
                ->first();

            if ($latestAttempt === null || (int) $latestAttempt->recipient_user_id !== $actorUserId) {
                throw new NotFoundOrForbiddenException;
            }

            $subscription = ReportSubscription::query()
                ->whereKey((int) $execution->subscription_id)
                ->lockForUpdate()
                ->first();

            if ((string) $execution->status === ReportSubscriptionExecution::STATUS_COMPLETED
                && (string) $execution->notification_state === 'FAILED'
                && (int) $execution->notification_id === 0) {
                $execution->forceFill([
                    'notification_state' => 'RETRY_WAIT',
                    'notification_attempts' => 0,
                    'notification_next_attempt_at' => $this->clock->now(),
                ])->save();

                DB::afterCommit(static fn () => RunReportSubscriptionJob::dispatch($executionId));

                return $this->executionContextForId($executionId);
            }

            if ($subscription === null
                || ! (bool) $subscription->active
                || (string) $execution->status !== ReportSubscriptionExecution::STATUS_FAILED
                || (int) $subscription->recipient_user_id !== $actorUserId
                || ! $this->recipientCanRead($actorUserId)) {
                throw new ValidationException(
                    ['execution' => ['This subscription execution cannot be retried.']],
                    'This subscription execution cannot be retried.',
                    ['reason' => 'SUBSCRIPTION_EXECUTION_NOT_RETRYABLE'],
                );
            }

            $execution->forceFill([
                'status' => ReportSubscriptionExecution::STATUS_QUEUED,
                'next_attempt_at' => null,
                'completed_at' => null,
            ])->save();

            $result = $this->executionContextForId($executionId);
            DB::afterCommit(static fn () => RunReportSubscriptionJob::dispatch($executionId));

            return $result;
        });

        return $result;
    }

    /**
     * Re-authorize the recipient immediately before a run. The caller must own
     * the subscription; a denied recipient produces audit evidence and no run.
     */
    public function authorizeForExecution(int $actorUserId, int $subscriptionId): bool
    {
        $subscription = ReportSubscription::query()
            ->whereKey($subscriptionId)
            ->first();

        if ($subscription === null
            || (int) $subscription->owner_user_id !== $actorUserId
            || ! (bool) $subscription->active) {
            return false;
        }

        $authorized = $this->recipientCanRead((int) $subscription->recipient_user_id);

        if (! $authorized) {
            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'reporting.subscription.execution_denied',
                aggregateType: 'report_subscription',
                aggregateId: (int) $subscription->id,
                metadata: ['reason' => 'RECIPIENT_NOT_AUTHORIZED'],
            );
        }

        return $authorized;
    }

    /**
     * @param  array<string, mixed>  $definition
     * @return array<string, mixed>
     */
    private function approvedFilters(array $definition, mixed $filters): array
    {
        if ($filters === null || $filters === []) {
            return [];
        }

        if (! is_array($filters) || array_is_list($filters)) {
            throw new ValidationException(['filters' => ['Filters must be an object keyed by approved filter names.']], 'The given data was invalid.', ['reason' => 'INVALID_REPORT_FILTERS']);
        }

        $allowed = [];

        foreach ((array) ($definition['filters'] ?? []) as $filter) {
            /** @var array<string, mixed> $filter */
            $allowed[(string) ($filter['key'] ?? '')] = true;
        }

        $approved = [];

        foreach ($filters as $key => $value) {
            $name = (string) $key;

            if (! isset($allowed[$name])) {
                throw new ValidationException(['filters' => ["Filter {$name} is not approved for this definition."]], 'The given data was invalid.', ['reason' => 'UNKNOWN_REPORT_FILTER']);
            }

            if (is_array($value) || is_object($value)) {
                throw new ValidationException(['filters' => ["Filter {$name} must be a scalar value."]], 'The given data was invalid.', ['reason' => 'INVALID_REPORT_FILTER_VALUE']);
            }

            $approved[$name] = $value;
        }

        return $approved;
    }

    private function recipientCanRead(int $recipientUserId): bool
    {
        $authVersion = $this->subjects->currentAuthVersion($recipientUserId);

        if ($authVersion <= 0 || ! $this->subjects->isEnabled($recipientUserId)) {
            return false;
        }

        try {
            return $this->authorizer->permits(
                new ReportSubscriptionPrincipal($recipientUserId, $authVersion),
                'reporting.report.read',
                $this->businessDates->today()->value(),
            );
        } catch (\Throwable) {
            return false;
        }
    }

    private function owned(int $actorUserId, int $subscriptionId): ReportSubscription
    {
        $subscription = ReportSubscription::query()
            ->where('owner_user_id', $actorUserId)
            ->whereKey($subscriptionId)
            ->first();

        if ($subscription === null) {
            throw new NotFoundOrForbiddenException;
        }

        return $subscription;
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(ReportSubscription $subscription): array
    {
        return [
            'id' => (int) $subscription->id,
            'definitionCode' => (string) $subscription->definition_code,
            'recipientUserId' => (int) $subscription->recipient_user_id,
            'frequency' => (string) $subscription->frequency,
            'filters' => (array) ($subscription->filters_json ?? []),
            'active' => (bool) $subscription->active,
            'lastRunAt' => $subscription->last_run_at instanceof CarbonInterface
                ? $subscription->last_run_at->toIso8601ZuluString()
                : null,
            'nextRunAt' => $subscription->next_run_at instanceof CarbonInterface
                ? $subscription->next_run_at->toIso8601ZuluString()
                : null,
            'createdAt' => $subscription->created_at?->toIso8601ZuluString(),
        ];
    }

    private function isoOrNull(mixed $value): ?string
    {
        if ($value instanceof CarbonInterface) {
            return $value->toIso8601ZuluString();
        }

        if (! is_string($value) || $value === '') {
            return null;
        }

        return CarbonImmutable::parse($value)->toIso8601ZuluString();
    }

    private function deliveryStatus(ReportSubscriptionExecution $execution): string
    {
        if ((int) ($execution->notification_id ?? 0) > 0) {
            return 'DELIVERED';
        }

        return match ((string) $execution->notification_state) {
            'FAILED' => 'FAILED',
            'RETRY_WAIT', 'PENDING' => 'PENDING',
            default => 'UNAVAILABLE',
        };
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function attemptPayloads(int $executionId): array
    {
        return ReportSubscriptionAttempt::query()
            ->where('execution_id', $executionId)
            ->orderBy('attempt_no')
            ->get()
            ->map(static fn (ReportSubscriptionAttempt $attempt): array => [
                'id' => (int) $attempt->id,
                'attemptNo' => (int) $attempt->attempt_no,
                'trigger' => (string) $attempt->trigger,
                'configRevision' => (int) $attempt->config_revision,
                'recipientUserId' => (int) $attempt->recipient_user_id,
                'definitionCode' => (string) $attempt->definition_code,
                'asOf' => $attempt->as_of instanceof CarbonInterface
                    ? $attempt->as_of->format('Y-m-d')
                    : (string) $attempt->as_of,
                'status' => (string) $attempt->status,
                'failureClass' => $attempt->failure_class,
                'failureReason' => $attempt->failure_reason,
                'reportRunId' => $attempt->report_run_id !== null ? (int) $attempt->report_run_id : null,
                'startedAt' => $attempt->getAttribute('started_at')?->toIso8601ZuluString(),
                'completedAt' => $attempt->getAttribute('completed_at')?->toIso8601ZuluString(),
            ])->all();
    }

    /**
     * @return array<string, mixed>
     */
    private function executionSummary(ReportSubscriptionExecution $execution): array
    {
        return [
            'id' => (int) $execution->id,
            'executionId' => (int) $execution->id,
            'subscriptionId' => (int) $execution->subscription_id,
            'status' => (string) $execution->status,
            'resultKind' => $execution->result_kind,
            'scheduledFor' => $this->isoOrNull($execution->getAttribute('scheduled_for')),
            'plannedBusinessDate' => $execution->planned_business_date instanceof CarbonInterface
                ? $execution->planned_business_date->format('Y-m-d')
                : $execution->planned_business_date,
            'failureClass' => $execution->failure_class,
            'failureReason' => $execution->failure_reason,
            'notificationState' => (string) $execution->notification_state,
        ];
    }

    /**
     * @return list<string>
     */
    private function allowedActions(Principal $principal, ReportSubscriptionExecution $execution): array
    {
        $userId = (int) $principal->userId();
        $latest = ReportSubscriptionAttempt::query()
            ->where('execution_id', (int) $execution->id)
            ->orderByDesc('attempt_no')
            ->first();

        if ($latest === null || (int) $latest->recipient_user_id !== $userId) {
            return [];
        }

        if ((string) $execution->status === ReportSubscriptionExecution::STATUS_COMPLETED
            && (string) $execution->notification_state === 'FAILED'
            && (int) $execution->notification_id === 0) {
            return ['retry_notification'];
        }

        if ((string) $execution->status === ReportSubscriptionExecution::STATUS_FAILED) {
            $subscription = ReportSubscription::query()->whereKey((int) $execution->subscription_id)->first();

            if ($subscription !== null
                && (bool) $subscription->active
                && (int) $subscription->recipient_user_id === $userId
                && $this->recipientCanRead($userId)) {
                return ['retry_execution'];
            }
        }

        return [];
    }

    /**
     * @return array<string, mixed>
     */
    private function executionContextForId(int $executionId): array
    {
        $execution = ReportSubscriptionExecution::query()->whereKey($executionId)->firstOrFail();
        $attempt = ReportSubscriptionAttempt::query()
            ->where('execution_id', $executionId)
            ->orderByDesc('attempt_no')
            ->firstOrFail();
        $principal = new ReportSubscriptionPrincipal((int) $attempt->recipient_user_id, 1);

        return [
            'executionId' => $executionId,
            'subscriptionId' => (int) $execution->subscription_id,
            'definitionCode' => (string) $execution->definition_code,
            'asOf' => $execution->as_of instanceof CarbonInterface ? $execution->as_of->format('Y-m-d') : (string) $execution->as_of,
            'filters' => (array) $execution->filters_json,
            'status' => (string) $execution->status,
            'resultKind' => $execution->result_kind,
            'failureReason' => $execution->failure_reason,
            'failureClass' => $execution->failure_class,
            'reportRunId' => $execution->report_run_id !== null ? (int) $execution->report_run_id : null,
            'notificationId' => (int) $execution->notification_id > 0 ? (int) $execution->notification_id : null,
            'deliveryStatus' => $this->deliveryStatus($execution),
            'notificationState' => (string) $execution->notification_state,
            'plannedBusinessDate' => $execution->planned_business_date instanceof CarbonInterface
                ? $execution->planned_business_date->format('Y-m-d')
                : $execution->planned_business_date,
            'scheduleTimezone' => $execution->schedule_timezone,
            'scheduledFor' => $this->isoOrNull($execution->getAttribute('scheduled_for')),
            'nextAttemptAt' => $this->isoOrNull($execution->getAttribute('next_attempt_at')),
            'completedAt' => $this->isoOrNull($execution->getAttribute('completed_at')),
            'attempts' => $this->attemptPayloads($executionId),
            'allowedActions' => $this->allowedActions($principal, $execution),
        ];
    }

    /**
     * @return array{anchor_local_date: string, anchor_local_time: string}
     */
    private function scheduleAnchor(ReportSubscription $subscription): array
    {
        if (is_string($subscription->anchor_local_date) && is_string($subscription->anchor_local_time)) {
            return [
                'anchor_local_date' => $subscription->anchor_local_date,
                'anchor_local_time' => $subscription->anchor_local_time,
            ];
        }

        $legacy = $subscription->getAttribute('next_run_at');

        if ($legacy instanceof CarbonImmutable) {
            return $this->schedule->capture(
                $legacy,
                $this->companyProfiles->current()->timezone,
            );
        }

        return $this->schedule->capture(
            $subscription->created_at instanceof CarbonImmutable ? $subscription->created_at : $this->clock->now(),
            $this->companyProfiles->current()->timezone,
        );
    }
}
