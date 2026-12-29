<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Services;

use App\Modules\Engagement\Contracts\NoticeApprovalPort;
use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAcknowledgement;
use App\Modules\Engagement\Models\NoticeAggregate;
use App\Modules\Engagement\Models\NoticeAudienceSnapshot;
use App\Modules\Engagement\Models\NoticePublicationIntent;
use App\Modules\Engagement\Models\NoticeReminder;
use App\Modules\Engagement\Models\NoticeTemplate;
use App\Modules\IAM\Contracts\NoticePublicationExecutionContext;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use App\Modules\Workflow\Contracts\WorkflowPrincipalResolver;
use App\Shared\Authorization\Contracts\SensitiveAccessAuditor;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Projections\ProjectionResult;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Support\Facades\DB;

/**
 * Notice governance: approval lifecycle, audience preview, read evidence,
 * versioned templates and archive/restore.
 *
 * Approval is never a notice status write: decisions are recorded by Workflow
 * through NoticeApprovalPort, and publication re-reads the Case status.
 */
final class NoticeGovernanceService
{
    private const EXPORT_FIELDS = [
        'user_id',
        'acknowledged_at',
        'employment_id',
        'employee_no',
        'display_name',
        'notice_id',
    ];

    public function __construct(
        private readonly NoticeAudienceService $audience,
        private readonly NoticeAccessPolicy $policy,
        private readonly NotificationService $notifications,
        private readonly NoticeApprovalPort $approval,
        private readonly AuditRecorder $audit,
        private readonly SensitiveAccessAuditor $sensitiveAuditor,
        private readonly CompanyBusinessDate $businessDates,
        private readonly Clock $clock,
        private readonly NoticeMetadataPresenter $metadata,
        private readonly ?NoticeRecipientDirectory $recipientDirectory = null,
    ) {}

    public function approvalTemplate(): void
    {
        $this->approval->ensureTemplate();
    }

    public function businessDate(): string
    {
        return $this->businessDates->today()->value();
    }

    /**
     * Mutable ROLE audience writers must acquire IAM role locks before the
     * owner notice row lock. A pre-read supplies the audience codes; the
     * audited notice audience itself is immutable after creation.
     */
    private function lockRoleAudienceBeforeNoticeLock(int $noticeId): void
    {
        $notice = Notice::query()->whereKey($noticeId)->first();

        if ($notice instanceof Notice) {
            $this->audience->lockRoleAudience((array) $notice->audience_json);
        }
    }

    /**
     * Submit a draft notice for approval. The notice must already have been
     * created with approval_required=true.
     */
    /**
     * @return array<string, mixed>
     */
    public function submit(Principal $principal, int $noticeId, string $businessDate): array
    {
        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();

        return DB::transaction(function () use ($principal, $noticeId, $today): array {
            $this->lockRoleAudienceBeforeNoticeLock($noticeId);
            $notice = Notice::query()
                ->whereKey($noticeId)
                ->lockForUpdate()
                ->first();

            if ($notice === null || ! $this->policy->canManage($principal, $notice, $today)) {
                throw new NotFoundOrForbiddenException;
            }

            $this->currentRevisionOrFail($notice);

            if ($notice->status !== Notice::STATUS_DRAFT) {
                throw new ConflictException('Only a draft notice can be submitted for approval.', [
                    'reason' => 'NOTICE_NOT_DRAFT',
                    'status' => (string) $notice->status,
                ]);
            }

            $workflowPrincipal = $this->workflowPrincipal($principal);
            $audience = (array) $notice->audience_json;
            $recipients = $this->audience->recipientsForSnapshot($audience, $today);
            $case = $this->approval->open(
                principal: $workflowPrincipal,
                noticeId: (int) $notice->id,
                title: (string) $notice->title,
                audienceCount: count($recipients),
                recipientUserIds: $recipients,
                businessDate: $today,
            );

            $notice->forceFill([
                'status' => Notice::STATUS_PENDING_APPROVAL,
                'approval_case_id' => $case['case_id'],
                'audience_count' => count($recipients),
            ])->save();

            $this->audit->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice.submitted',
                aggregateType: 'notice',
                aggregateId: (int) $notice->id,
                after: ['case_id' => $case['case_id'], 'case_no' => $case['case_no']],
            );

            return $this->noticesPayload($principal, $notice->refresh(), $today);
        });
    }

    /**
     * Create the next editable DRAFT revision from a RETRACTED current
     * revision. The prior revision and all of its evidence stay untouched.
     *
     * @return array<string, mixed>
     */
    public function createNextRevision(Principal $principal, int $noticeId, string $businessDate): array
    {
        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();

        return DB::transaction(function () use ($principal, $noticeId, $today): array {
            $source = Notice::query()->whereKey($noticeId)->lockForUpdate()->first();

            if ($source === null || ! $this->policy->canManage($principal, $source, $today)) {
                throw new NotFoundOrForbiddenException;
            }

            $aggregate = NoticeAggregate::query()->whereKey((int) $source->aggregate_id)->lockForUpdate()->first();

            if ($aggregate === null
                || $aggregate->trashed_at !== null
                || (int) $aggregate->current_revision_id !== (int) $source->id
                || $source->status !== Notice::STATUS_RETRACTED) {
                throw new ConflictException('Only the current retracted revision can create a new draft.', [
                    'reason' => 'NOTICE_NOT_RETRACTED_CURRENT',
                    'status' => (string) $source->status,
                ]);
            }

            $nextRevisionNo = ((int) Notice::query()->where('aggregate_id', (int) $aggregate->id)->max('revision_no')) + 1;

            $next = Notice::query()->create([
                'title' => (string) $source->title,
                'body' => (string) $source->body,
                'audience_json' => (array) $source->audience_json,
                'publish_at' => $this->clock->now(),
                'retract_at' => null,
                'expires_at' => $source->expires_at,
                'created_by' => $principal->userId(),
                'status' => Notice::STATUS_DRAFT,
                'requires_ack' => (bool) $source->requires_ack,
                'audience_count' => (int) $source->audience_count,
                'template_id' => $source->template_id,
                'template_version' => $source->template_version,
                'template_code' => $source->template_code,
                'aggregate_id' => (int) $aggregate->id,
                'revision_no' => $nextRevisionNo,
                'previous_revision_id' => (int) $source->id,
            ]);

            $aggregate->forceFill(['current_revision_id' => (int) $next->id])->save();

            $this->audit->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice.revision.created',
                aggregateType: 'notice',
                aggregateId: (int) $next->id,
                after: [
                    'logical_id' => (int) $aggregate->id,
                    'revision_no' => $nextRevisionNo,
                    'previous_revision_id' => (int) $source->id,
                    'status' => Notice::STATUS_DRAFT,
                ],
            );

            return $this->noticesPayload($principal, $next->refresh(), $today);
        });
    }

    /**
     * Apply an APPROVE/REJECT decision through Workflow, then mirror the Case
     * state onto the notice. A notice can never be approved by this method
     * without the Case decision actually succeeding.
     */
    /**
     * @return array<string, mixed>
     */
    public function decide(Principal $principal, int $noticeId, string $action, string $comment, string $businessDate, ?string $reason = null): array
    {
        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();

        return DB::transaction(function () use ($principal, $noticeId, $action, $comment, $today, $reason): array {
            $notice = Notice::query()
                ->whereKey($noticeId)
                ->lockForUpdate()
                ->first();

            if ($notice === null || ! $this->policy->canPublish($principal, $notice, $today)) {
                throw new NotFoundOrForbiddenException;
            }

            $this->currentRevisionOrFail($notice);

            if ($notice->status !== Notice::STATUS_PENDING_APPROVAL || $notice->approval_case_id === null) {
                throw new ConflictException('This notice has no approval case awaiting a decision.', [
                    'reason' => 'NOTICE_NOT_PENDING_APPROVAL',
                    'status' => (string) $notice->status,
                ]);
            }

            $decision = $this->approval->decide(
                principal: $this->workflowPrincipal($principal),
                noticeId: (int) $notice->id,
                caseId: (int) $notice->approval_case_id,
                action: $action,
                comment: $comment,
                businessDate: $today,
                reason: $reason,
            );

            $caseStatus = strtoupper($decision['case_status']);
            $status = match ($caseStatus) {
                'APPROVED' => Notice::STATUS_APPROVED,
                'REJECTED' => Notice::STATUS_REJECTED,
                default => Notice::STATUS_PENDING_APPROVAL,
            };

            $notice->forceFill([
                'status' => $status,
                'approved_at' => $caseStatus === 'APPROVED' ? $this->clock->now() : null,
                'approved_by' => $caseStatus === 'APPROVED' ? $principal->userId() : null,
            ])->save();

            $this->audit->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice.decision',
                aggregateType: 'notice',
                aggregateId: (int) $notice->id,
                after: [
                    'case_id' => $decision['case_id'],
                    'case_status' => $caseStatus,
                    'notice_status' => $status,
                    'action' => strtoupper($action),
                ],
            );

            $payload = $this->noticesPayload($principal, $notice->refresh(), $today);

            return [
                ...$payload,
                'notice_status' => $status,
                'application_status' => $caseStatus,
                'case_id' => $decision['case_id'],
            ];
        });
    }

    /**
     * A revision is mutable only while it is the aggregate's current revision
     * and the aggregate is not trashed. Historical revisions and trashed
     * aggregates fail closed before any lifecycle write.
     */
    private function currentRevisionOrFail(Notice $notice): void
    {
        $aggregate = NoticeAggregate::query()
            ->whereKey((int) $notice->aggregate_id)
            ->lockForUpdate()
            ->first();

        if ($aggregate === null) {
            throw new ConflictException('The notice has no aggregate provenance.', [
                'reason' => 'NOTICE_AGGREGATE_MISSING',
                'status' => (string) $notice->status,
            ]);
        }

        if ($aggregate->trashed_at !== null) {
            throw new ConflictException('A trashed notice must be restored before any lifecycle action.', [
                'reason' => 'NOTICE_TRASHED',
                'status' => (string) $notice->status,
            ]);
        }

        if ((int) $aggregate->current_revision_id !== (int) $notice->id) {
            throw new ConflictException('Only the current revision can change lifecycle state.', [
                'reason' => 'NOTICE_NOT_CURRENT_REVISION',
                'status' => (string) $notice->status,
            ]);
        }

    }

    /**
     * @return array<string, mixed>
     */
    public function publish(Principal $principal, int $noticeId, string $businessDate): array
    {
        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();

        return DB::transaction(function () use ($principal, $noticeId, $today): array {
            $this->lockRoleAudienceBeforeNoticeLock($noticeId);
            $notice = Notice::query()
                ->whereKey($noticeId)
                ->lockForUpdate()
                ->first();

            if ($notice === null || ! $this->policy->canPublish($principal, $notice, $today)) {
                throw new NotFoundOrForbiddenException;
            }

            $this->currentRevisionOrFail($notice);

            if ($notice->status === Notice::STATUS_PUBLISHED) {
                return $this->noticesPayload($principal, $notice, $today);
            }

            $this->publishCore($notice, $today, humanActor: $principal);

            return $this->noticesPayload($principal, $notice->refresh(), $today);
        });
    }

    /**
     * Scheduled publication entry point. The scheduler has already validated
     * the immutable human authorization intent; this method reuses the same
     * locked publication core while keeping the non-human executor separate.
     *
     * @return array<string, mixed>
     */
    public function publishScheduled(
        NoticePublicationIntent $intent,
        NoticePublicationExecutionContext $executor,
        string $businessDate,
    ): array {
        if (! $executor->isNonHuman()) {
            throw new ConflictException('Scheduled publication requires a non-human executor context.', [
                'reason' => 'NOTICE_SCHEDULER_EXECUTOR_INVALID',
            ]);
        }

        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();

        return DB::transaction(function () use ($intent, $executor, $today): array {
            $persistedIntent = NoticePublicationIntent::query()
                ->whereKey((int) $intent->id)
                ->lockForUpdate()
                ->first();
            if ($persistedIntent === null
                || $persistedIntent->status !== NoticePublicationIntent::STATUS_RUNNING
                || (int) $persistedIntent->notice_id !== (int) $intent->notice_id
                || (int) $persistedIntent->revision_no !== (int) $intent->revision_no) {
                throw new ConflictException('The scheduled publication intent is not running.', [
                    'reason' => 'NOTICE_PUBLICATION_INTENT_NOT_RUNNING',
                ]);
            }

            $intent = $persistedIntent;
            $this->lockRoleAudienceBeforeNoticeLock((int) $intent->notice_id);
            $notice = Notice::query()
                ->whereKey((int) $intent->notice_id)
                ->lockForUpdate()
                ->first();

            if ($notice === null
                || (int) $notice->revision_no !== (int) $intent->revision_no
                || $notice->planned_publish_at === null
                || ! $notice->planned_publish_at->utc()->equalTo($intent->planned_publish_at->utc())) {
                throw new ConflictException('The scheduled notice revision no longer matches its intent.', [
                    'reason' => 'NOTICE_PUBLICATION_INTENT_STALE',
                ]);
            }

            $this->currentRevisionOrFail($notice);

            if ($notice->status === Notice::STATUS_PUBLISHED) {
                return $this->noticesPayloadForScheduler($notice, $today);
            }

            $this->publishCore($notice, $today, executor: $executor, intent: $intent);

            return $this->noticesPayloadForScheduler($notice->refresh(), $today);
        });
    }

    private function publishCore(
        Notice $notice,
        string $today,
        ?Principal $humanActor = null,
        ?NoticePublicationExecutionContext $executor = null,
        ?NoticePublicationIntent $intent = null,
    ): void {
        if ($humanActor === null && ($executor === null || ! $executor->isNonHuman())) {
            throw new ConflictException('Publication requires a recognized executor.', [
                'reason' => 'NOTICE_PUBLICATION_EXECUTOR_INVALID',
            ]);
        }

        $snapshotExists = NoticeAudienceSnapshot::query()
            ->where('notice_id', (int) $notice->id)
            ->exists();

        if ($snapshotExists) {
            throw new ConflictException('Published evidence already exists for this revision.', [
                'reason' => 'NOTICE_PUBLICATION_EVIDENCE_EXISTS',
                'status' => (string) $notice->status,
            ]);
        }

        $case = $notice->approval_case_id === null ? null : $this->approval->find((int) $notice->approval_case_id);
        if ($notice->approval_case_id !== null && ($case['status'] ?? null) !== 'APPROVED') {
            throw new ConflictException('A notice must be approved by its Workflow Case before publication.', [
                'reason' => 'NOTICE_NOT_APPROVED',
                'notice_status' => (string) $notice->status,
                'case_status' => $case['status'] ?? null,
            ]);
        }

        if ($notice->status === Notice::STATUS_REJECTED
            || ($notice->status !== Notice::STATUS_APPROVED && ($case['status'] ?? null) !== 'APPROVED')) {
            throw new ConflictException('Only an approved notice can be published.', [
                'reason' => 'NOTICE_NOT_APPROVED',
                'notice_status' => (string) $notice->status,
            ]);
        }

        $recipients = $this->audience->recipientsForSnapshot((array) $notice->audience_json, $today);
        $publishedAt = $this->clock->now();
        $notice->forceFill([
            'status' => Notice::STATUS_PUBLISHED,
            'publish_at' => $publishedAt,
            'audience_count' => count($recipients),
        ])->save();

        foreach (array_values(array_unique($recipients)) as $userId) {
            NoticeAudienceSnapshot::query()->create([
                'notice_id' => (int) $notice->id,
                'user_id' => (int) $userId,
                'recorded_at' => $publishedAt,
            ]);
        }

        $this->notifications->notify(
            userIds: $recipients,
            type: 'NOTICE_PUBLISHED',
            payload: ['notice_id' => (int) $notice->id, 'requires_ack' => (bool) $notice->requires_ack],
            eventKey: 'notice-published:'.(int) $notice->id,
        );

        $metadata = [];
        $after = ['recipient_count' => count($recipients)];
        $actorUserId = null;
        if ($humanActor !== null) {
            $actorUserId = $humanActor->userId();
            $metadata = ['executor_kind' => 'HUMAN', 'executor_id' => (string) $humanActor->userId()];
        } elseif ($executor !== null) {
            $metadata = [
                'executor_kind' => $executor->executorKind(),
                'executor_id' => $executor->executorId(),
            ];
            $after['initiator_user_id'] = $intent?->initiator_user_id;
            $after['initiator_auth_version'] = $intent?->initiator_auth_version;
            $after['authorized_at'] = $intent?->authorized_at?->toIso8601ZuluString();
            $after['authorization_evidence'] = $intent?->authorization_evidence_json;
        }

        $this->audit->record(
            actorUserId: $actorUserId,
            action: 'engagement.notice.published',
            aggregateType: 'notice',
            aggregateId: (int) $notice->id,
            after: $after,
            metadata: $metadata,
        );
    }

    /** @return array<string, mixed> */
    private function noticesPayloadForScheduler(Notice $notice, string $today): array
    {
        return [
            'id' => (int) $notice->id,
            'status' => (string) $notice->status,
            'revision_no' => (int) $notice->revision_no,
            'audienceCount' => (int) $notice->audience_count,
            'publishedAt' => $notice->publish_at?->toIso8601ZuluString(),
            'resolvedOn' => $today,
        ];
    }

    /**
     * Authorized revision history for one logical notice. Historical revisions
     * remain readable to managers even after retraction or republishing.
     *
     * @return list<array<string, mixed>>
     */
    public function revisions(Principal $principal, int $noticeId, string $businessDate): array
    {
        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();
        $current = $this->noticeOrFail($noticeId);

        if (! $this->policy->canReadHistory($principal, $current, $today)) {
            throw new NotFoundOrForbiddenException;
        }

        $aggregate = NoticeAggregate::query()->whereKey((int) $current->aggregate_id)->first();

        if ($aggregate === null) {
            return [$this->noticesPayload($principal, $current, $today)];
        }

        return Notice::query()
            ->where('aggregate_id', (int) $aggregate->id)
            ->with('aggregate')
            ->orderByDesc('revision_no')
            ->orderByDesc('id')
            ->get()
            ->filter(fn (Notice $notice): bool => $this->policy->canReadHistory($principal, $notice, $today))
            ->map(fn (Notice $notice): array => $this->noticesPayload($principal, $notice, $today))
            ->values()
            ->all();
    }

    /**
     * Resolve the audience against the live directory at request time.
     *
     * @return array<string, mixed>
     */
    public function audiencePreview(Principal $principal, int $noticeId, string $businessDate): array
    {
        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();
        $notice = $this->manageable($principal, $noticeId, $today);
        $audience = (array) $notice->audience_json;
        $recipients = $this->audience->recipientsForSnapshot($audience, $today);

        return [
            'notice_id' => (int) $notice->id,
            'audienceType' => (string) ($audience['type'] ?? 'ALL'),
            'audienceLabel' => (string) ($audience['label'] ?? ''),
            'orgUnitIds' => array_values(array_map('intval', (array) ($audience['org_unit_ids'] ?? []))),
            'roleCodes' => array_values(array_map('strval', (array) ($audience['role_codes'] ?? []))),
            'recipientUserIds' => $recipients,
            'recipientCount' => count($recipients),
            'resolvedOn' => $today,
        ];
    }

    /**
     * Read-detail projection. The export variant is whitelisted and audited.
     *
     * Read and unread counts are derived from the current audience snapshot,
     * not from notifications: a notification marked read is not a notice
     * acknowledgement. Receipt rows stay the immutable acknowledgement ledger,
     * while the counts describe who in the live audience has not acknowledged
     * the notice yet.
     *
     * @return array{
     *     items: list<array<string, mixed>>,
     *     total: int,
     *     as_of: string,
     *     read_user_ids: list<int>,
     *     unread_user_ids: list<int>,
     *     read_count: int,
     *     unread_count: int
     * }
     */
    public function reads(Principal $principal, int $noticeId, int $page, int $pageSize): array
    {
        $today = $this->businessDates->today()->value();
        $notice = $this->manageable($principal, $noticeId, $today);

        $query = NoticeAcknowledgement::query()
            ->where('notice_id', (int) $notice->id)
            ->orderBy('acknowledged_at')
            ->orderBy('id');

        $total = (int) (clone $query)->count();
        $acks = $query->forPage($page, $pageSize)->get();
        $profiles = $this->recipientProfiles(
            $acks->map(static fn (NoticeAcknowledgement $ack): int => (int) $ack->user_id)->all(),
            $today,
        );

        $items = $acks->map(static function (NoticeAcknowledgement $ack) use ($profiles): array {
            $profile = $profiles[(int) $ack->user_id] ?? [
                'employment_id' => null,
                'employee_no' => null,
                'display_name' => null,
            ];

            return [
                'user_id' => (int) $ack->user_id,
                'acknowledged_at' => $ack->acknowledged_at?->toIso8601ZuluString(),
                'employment_id' => $profile['employment_id'],
                'employee_no' => $profile['employee_no'],
                'display_name' => $profile['display_name'],
            ];
        })->all();

        $recipients = $this->snapshotRecipients($notice, $today);
        $acknowledgedUserIds = NoticeAcknowledgement::query()
            ->where('notice_id', (int) $notice->id)
            ->whereIn('user_id', $recipients === [] ? [-1] : $recipients)
            ->orderBy('user_id')
            ->pluck('user_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->unique()
            ->values()
            ->all();
        $acknowledged = array_fill_keys($acknowledgedUserIds, true);
        $readUserIds = array_values(array_filter(
            $recipients,
            static fn (int $userId): bool => isset($acknowledged[$userId]),
        ));
        $unreadUserIds = array_values(array_filter(
            $recipients,
            static fn (int $userId): bool => ! isset($acknowledged[$userId]),
        ));

        return [
            'items' => $items,
            'total' => $total,
            'as_of' => $today,
            'read_user_ids' => array_values(array_map('intval', $readUserIds)),
            'unread_user_ids' => array_values(array_map('intval', $unreadUserIds)),
            'read_count' => count($readUserIds),
            'unread_count' => count($unreadUserIds),
        ];
    }

    /**
     * Remind every current audience recipient who has not acknowledged the
     * notice. Reminder delivery evidence is separate from the acknowledgement
     * ledger and from notification read state.
     *
     * The controller runs this inside CommandRunner, so the same idempotency
     * key replays the stored result. The per-(notice,user,requester) unique row
     * additionally prevents a different retry from duplicating notifications.
     *
     * @return array{reminded_count: int, notification_ids: list<int>}
     */
    public function remind(Principal $principal, int $noticeId, string $businessDate): array
    {
        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();

        return DB::transaction(function () use ($principal, $noticeId, $today): array {
            $notice = Notice::query()
                ->whereKey($noticeId)
                ->lockForUpdate()
                ->first();

            if ($notice === null || ! $this->policy->canManage($principal, $notice, $today)) {
                throw new NotFoundOrForbiddenException;
            }

            $this->currentRevisionOrFail($notice);

            if ($notice->status !== Notice::STATUS_PUBLISHED) {
                throw new ConflictException('Only a published notice can be reminded.', [
                    'reason' => 'NOTICE_NOT_PUBLISHED',
                    'status' => (string) $notice->status,
                ]);
            }

            if ($this->policy->isExpired($notice)) {
                throw new ConflictException('An expired notice cannot be reminded.', [
                    'reason' => 'NOTICE_EXPIRED',
                ]);
            }

            $recipients = $this->snapshotRecipients($notice, $today);
            $acknowledged = NoticeAcknowledgement::query()
                ->where('notice_id', (int) $notice->id)
                ->whereIn('user_id', $recipients === [] ? [-1] : $recipients)
                ->pluck('user_id')
                ->map(static fn (mixed $id): int => (int) $id)
                ->all();
            $acknowledgedSet = array_fill_keys($acknowledged, true);
            $unread = array_values(array_filter(
                $recipients,
                static fn (int $userId): bool => ! isset($acknowledgedSet[$userId]),
            ));

            $remindedCount = 0;
            $notificationIds = [];

            foreach ($unread as $userId) {
                $reminder = NoticeReminder::query()->firstOrCreate(
                    [
                        'notice_id' => (int) $notice->id,
                        'user_id' => (int) $userId,
                        'requested_by' => $principal->userId(),
                    ],
                    [
                        'recorded_at' => $this->clock->now(),
                    ],
                );

                if ($reminder->notification_id === null) {
                    $ids = $this->notifications->notify(
                        userIds: [(int) $userId],
                        type: 'NOTICE_REMINDER',
                        payload: [
                            'notice_id' => (int) $notice->id,
                            'requires_ack' => (bool) $notice->requires_ack,
                        ],
                        eventKey: 'notice-reminder:'.(int) $notice->id.':'.(int) $userId.':'.(int) $principal->userId(),
                    );

                    $notificationId = $ids[0] ?? null;
                    $reminder->forceFill(['notification_id' => $notificationId])->save();
                }

                if ($reminder->notification_id !== null) {
                    $notificationIds[] = (int) $reminder->notification_id;
                    $remindedCount += 1;
                }
            }

            $this->audit->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice.reminded',
                aggregateType: 'notice',
                aggregateId: (int) $notice->id,
                after: [
                    'unread_count' => count($unread),
                    'reminded_count' => $remindedCount,
                    'notification_ids' => $notificationIds,
                ],
                metadata: ['business_date' => $today],
            );

            return [
                'reminded_count' => $remindedCount,
                'notification_ids' => array_values(array_map('intval', $notificationIds)),
            ];
        });
    }

    /**
     * @param  list<string>  $requestedFields
     * @return array{fields: list<string>, rows: list<array<string, mixed>>, row_count: int, as_of: string}
     */
    public function exportReads(Principal $principal, int $noticeId, array $requestedFields): array
    {
        $today = $this->businessDates->today()->value();
        $notice = $this->manageable($principal, $noticeId, $today);

        $fields = $requestedFields === []
            ? ['user_id', 'acknowledged_at']
            : array_values(array_unique($requestedFields));

        $forbidden = array_values(array_diff($fields, self::EXPORT_FIELDS));

        if ($forbidden !== []) {
            throw new ValidationException(
                ['fields' => ['The requested export fields are not in the whitelist.']],
                'The given data was invalid.',
                ['reason' => 'EXPORT_FIELD_NOT_ALLOWED', 'forbidden_fields' => $forbidden],
            );
        }

        $acks = NoticeAcknowledgement::query()
            ->where('notice_id', (int) $notice->id)
            ->orderBy('acknowledged_at')
            ->orderBy('id')
            ->get();
        $profiles = $this->recipientProfiles(
            $acks->map(static fn (NoticeAcknowledgement $ack): int => (int) $ack->user_id)->all(),
            $today,
        );

        $rows = $acks
            ->map(static function (NoticeAcknowledgement $ack) use ($fields, $profiles): array {
                $profile = $profiles[(int) $ack->user_id] ?? [
                    'employment_id' => null,
                    'employee_no' => null,
                    'display_name' => null,
                ];
                $row = [
                    'user_id' => (int) $ack->user_id,
                    'acknowledged_at' => $ack->acknowledged_at?->toIso8601ZuluString(),
                    'employment_id' => $profile['employment_id'],
                    'employee_no' => $profile['employee_no'],
                    'display_name' => $profile['display_name'],
                    'notice_id' => (int) $ack->notice_id,
                ];

                return array_intersect_key($row, array_fill_keys($fields, true));
            })
            ->all();

        $this->sensitiveAuditor->record(
            userId: $principal->userId(),
            capabilityCode: 'engagement.notice.export',
            resourceType: 'notice_acknowledgement',
            resourceId: (int) $notice->id,
            fields: $fields,
            context: ['notice_id' => (int) $notice->id, 'export' => true, 'row_count' => count($rows)],
        );

        $this->audit->record(
            actorUserId: $principal->userId(),
            action: 'engagement.notice.reads.exported',
            aggregateType: 'notice',
            aggregateId: (int) $notice->id,
            metadata: ['fields' => $fields, 'row_count' => count($rows)],
        );

        return [
            'fields' => $fields,
            'rows' => $rows,
            'row_count' => count($rows),
            'as_of' => $today,
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listTemplates(Principal $principal): array
    {
        return NoticeTemplate::query()
            ->orderBy('code')
            ->orderByDesc('version')
            ->get()
            ->map(fn (NoticeTemplate $template): array => $this->templatePayload($template))
            ->all();
    }

    /**
     * @param  array{code: string, name: string, body_template: string, variables?: list<string>|null}  $data
     * @return array<string, mixed>
     */
    public function createTemplate(Principal $principal, array $data): array
    {
        $code = strtoupper(trim((string) $data['code']));
        $variables = array_values(array_unique(array_map('strval', (array) ($data['variables'] ?? []))));

        foreach ($variables as $variable) {
            if (preg_match('/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/', $variable) !== 1) {
                throw new ValidationException(
                    ['variables' => ['Template variables must be simple identifiers.']],
                    'The given data was invalid.',
                    ['reason' => 'NOTICE_TEMPLATE_VARIABLE_INVALID'],
                );
            }
        }

        return DB::transaction(function () use ($principal, $data, $code, $variables): array {
            $latest = NoticeTemplate::query()
                ->where('code', $code)
                ->lockForUpdate()
                ->orderByDesc('version')
                ->first();

            $template = NoticeTemplate::query()->create([
                'code' => $code,
                'name' => trim((string) $data['name']),
                'version' => $latest === null ? 1 : ((int) $latest->version) + 1,
                'body_template' => (string) $data['body_template'],
                'variables_json' => $variables,
                'status' => NoticeTemplate::STATUS_PUBLISHED,
                'created_by' => $principal->userId(),
            ]);

            $this->audit->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice_template.published',
                aggregateType: 'notice_template',
                aggregateId: (int) $template->id,
                after: ['code' => $code, 'version' => (int) $template->version],
            );

            return $this->templatePayload($template);
        });
    }

    /**
     * @return array{items: list<array<string, mixed>>, total: int, as_of: string}
     */
    public function archived(Principal $principal, int $page, int $pageSize): array
    {
        $today = $this->businessDates->today()->value();
        $query = Notice::query()
            ->where('status', Notice::STATUS_ARCHIVED)
            ->orderByDesc('archived_at')
            ->orderByDesc('id');

        $total = (int) (clone $query)->count();
        $items = $query->forPage($page, $pageSize)->get()
            ->filter(fn (Notice $notice): bool => $this->policy->canManage($principal, $notice, $today))
            ->map(fn (Notice $notice): array => $this->noticesPayload($principal, $notice, $today))
            ->values()
            ->all();

        return ['items' => $items, 'total' => count($items), 'as_of' => $today];
    }

    /**
     * Move a logical notice aggregate to recoverable trash. Only the current
     * DRAFT/RETRACTED revision is eligible; evidence and history are retained.
     *
     * @return array<string, mixed>
     */
    public function trash(Principal $principal, int $noticeId, string $reason, string $businessDate): array
    {
        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();

        return DB::transaction(function () use ($principal, $noticeId, $reason, $today): array {
            $notice = Notice::query()->whereKey($noticeId)->lockForUpdate()->first();

            if ($notice === null || ! $this->policy->canManage($principal, $notice, $today)) {
                throw new NotFoundOrForbiddenException;
            }

            $aggregate = NoticeAggregate::query()->whereKey((int) $notice->aggregate_id)->lockForUpdate()->first();

            if ($aggregate === null
                || (int) $aggregate->current_revision_id !== (int) $notice->id
                || ! in_array((string) $notice->status, [Notice::STATUS_DRAFT, Notice::STATUS_RETRACTED], true)) {
                throw new ConflictException('Only a current draft or retracted notice can be moved to trash.', [
                    'reason' => 'NOTICE_NOT_TRASHABLE',
                    'status' => (string) $notice->status,
                ]);
            }

            if ($aggregate->trashed_at !== null) {
                return $this->noticesPayload($principal, $notice, $today);
            }

            $previous = (string) $notice->status;
            $aggregate->forceFill([
                'trashed_at' => $this->clock->now(),
                'trashed_by' => $principal->userId(),
                'trash_reason' => trim($reason) !== '' ? mb_substr(trim($reason), 0, 500) : null,
                'trash_previous_status' => $previous,
            ])->save();

            $this->audit->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice.trashed',
                aggregateType: 'notice',
                aggregateId: (int) $notice->id,
                before: ['status' => $previous],
                after: ['trashed' => true, 'reason' => $aggregate->trash_reason, 'logical_id' => (int) $aggregate->id],
            );

            return $this->noticesPayload($principal, $notice->refresh(), $today);
        });
    }

    /**
     * Restore a trashed logical notice to its prior eligible state without
     * republishing or reopening approval.
     *
     * @return array<string, mixed>
     */
    public function restoreTrash(Principal $principal, int $noticeId, string $businessDate): array
    {
        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();

        return DB::transaction(function () use ($principal, $noticeId, $today): array {
            $notice = Notice::query()->whereKey($noticeId)->lockForUpdate()->first();

            if ($notice === null || ! $this->policy->canManage($principal, $notice, $today)) {
                throw new NotFoundOrForbiddenException;
            }

            $aggregate = NoticeAggregate::query()->whereKey((int) $notice->aggregate_id)->lockForUpdate()->first();

            if ($aggregate === null
                || $aggregate->trashed_at === null
                || (int) $aggregate->current_revision_id !== (int) $notice->id) {
                throw new ConflictException('Only the current trashed notice can be restored.', [
                    'reason' => 'NOTICE_NOT_TRASHED',
                    'status' => (string) $notice->status,
                ]);
            }

            $restored = (string) $aggregate->trash_previous_status;

            if (! in_array($restored, [Notice::STATUS_DRAFT, Notice::STATUS_RETRACTED], true)) {
                throw new ConflictException('The trashed notice has no recognized prior-state provenance.', [
                    'reason' => 'NOTICE_TRASH_PROVENANCE_UNKNOWN',
                    'status' => (string) $notice->status,
                ]);
            }

            $aggregate->forceFill([
                'trashed_at' => null,
                'trashed_by' => null,
                'trash_reason' => null,
                'trash_previous_status' => null,
            ])->save();

            $this->audit->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice.trash.restored',
                aggregateType: 'notice',
                aggregateId: (int) $notice->id,
                after: ['status' => $restored, 'logical_id' => (int) $aggregate->id],
            );

            return $this->noticesPayload($principal, $notice->refresh(), $today);
        });
    }

    /**
     * @return array<string, mixed>
     */
    public function archive(Principal $principal, int $noticeId, string $reason, string $businessDate): array
    {
        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();

        return DB::transaction(function () use ($principal, $noticeId, $reason, $today): array {
            $notice = Notice::query()
                ->whereKey($noticeId)
                ->lockForUpdate()
                ->first();

            if ($notice === null || ! $this->policy->canManage($principal, $notice, $today)) {
                throw new NotFoundOrForbiddenException;
            }

            $this->currentRevisionOrFail($notice);

            if ($notice->status === Notice::STATUS_ARCHIVED) {
                return $this->noticesPayload($principal, $notice, $today);
            }

            $previous = (string) $notice->status;

            $notice->forceFill([
                'archive_previous_status' => $previous,
                'status' => Notice::STATUS_ARCHIVED,
                'archived_at' => $this->clock->now(),
                'archived_by' => $principal->userId(),
                'archive_reason' => trim($reason) !== '' ? mb_substr(trim($reason), 0, 500) : null,
            ])->save();

            $this->audit->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice.archived',
                aggregateType: 'notice',
                aggregateId: (int) $notice->id,
                before: ['status' => $previous],
                after: ['status' => Notice::STATUS_ARCHIVED, 'reason' => $notice->archive_reason],
            );

            return $this->noticesPayload($principal, $notice->refresh(), $today);
        });
    }

    /**
     * @return array<string, mixed>
     */
    public function restore(Principal $principal, int $noticeId, string $businessDate): array
    {
        $today = $this->businessDates->resolve($businessDate !== '' ? $businessDate : null)->value();

        return DB::transaction(function () use ($principal, $noticeId, $today): array {
            $notice = Notice::query()
                ->whereKey($noticeId)
                ->lockForUpdate()
                ->first();

            if ($notice === null || ! $this->policy->canManage($principal, $notice, $today)) {
                throw new NotFoundOrForbiddenException;
            }

            if ($notice->status !== Notice::STATUS_ARCHIVED) {
                throw new ConflictException('Only an archived notice can be restored.', [
                    'reason' => 'NOTICE_NOT_ARCHIVED',
                    'status' => (string) $notice->status,
                ]);
            }

            $restored = (string) $notice->archive_previous_status;
            $restorableStatuses = [
                Notice::STATUS_DRAFT,
                Notice::STATUS_PENDING_APPROVAL,
                Notice::STATUS_APPROVED,
                Notice::STATUS_REJECTED,
                Notice::STATUS_PUBLISHED,
                Notice::STATUS_RETRACTED,
            ];

            if (! in_array($restored, $restorableStatuses, true)) {
                throw new ConflictException('The archived notice has no recognized prior-state provenance.', [
                    'reason' => 'NOTICE_ARCHIVE_PROVENANCE_UNKNOWN',
                    'status' => (string) $notice->status,
                ]);
            }
            $notice->forceFill([
                'status' => $restored,
                'archived_at' => null,
                'archived_by' => null,
                'archive_previous_status' => null,
                'archive_reason' => null,
            ])->save();

            $this->audit->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice.restored',
                aggregateType: 'notice',
                aggregateId: (int) $notice->id,
                after: ['status' => $restored],
            );

            return $this->noticesPayload($principal, $notice->refresh(), $today);
        });
    }

    /**
     * @param  list<array<string, mixed>>  $items
     */
    public function projection(array $items, int $total, string $asOf, int $page, int $pageSize, string $resource): ProjectionResult
    {
        return new ProjectionResult(
            items: $items,
            page: $page,
            pageSize: $pageSize,
            total: $total,
            asOf: $asOf,
            freshness: ProjectionResult::FRESHNESS_LIVE,
            sourceHash: '',
            partial: false,
            partialReason: null,
            drilldown: ['resource' => $resource],
        );
    }

    /**
     * @return array<string, mixed>
     */
    public function templatePayload(NoticeTemplate $template): array
    {
        return [
            'id' => (int) $template->id,
            'code' => (string) $template->code,
            'name' => (string) $template->name,
            'version' => (int) $template->version,
            'body_template' => (string) $template->body_template,
            'variables' => array_values(array_map('strval', (array) $template->variables_json)),
            'status' => (string) $template->status,
        ];
    }

    /** @return list<int> */
    private function snapshotRecipients(Notice $notice, string $today): array
    {
        $publishedDerived = in_array($notice->status, [
            Notice::STATUS_PUBLISHED,
            Notice::STATUS_RETRACTED,
            Notice::STATUS_ARCHIVED,
        ], true);

        if ($publishedDerived) {
            $snapshot = NoticeAudienceSnapshot::query()
                ->where('notice_id', (int) $notice->id)
                ->orderBy('user_id')
                ->pluck('user_id')
                ->map(static fn (mixed $id): int => (int) $id)
                ->values()
                ->all();

            return $snapshot;
        }

        return $this->audience->recipientsForSnapshot((array) $notice->audience_json, $today);
    }

    private function manageable(Principal $principal, int $noticeId, string $today): Notice
    {
        $notice = $this->noticeOrFail($noticeId);

        if (! $this->policy->canManage($principal, $notice, $today)) {
            throw new NotFoundOrForbiddenException;
        }

        return $notice;
    }

    private function noticeOrFail(int $noticeId): Notice
    {
        $notice = Notice::query()
            ->whereKey($noticeId)
            ->first();

        if ($notice === null) {
            throw new NotFoundOrForbiddenException;
        }

        return $notice;
    }

    /**
     * @return array<string, mixed>
     */
    /**
     * Effective approval status for a pending revision. Workflow is the source
     * of truth; the notice row keeps an immediately-written cache for the
     * notice-specific decision endpoint. Generic case decisions are reflected
     * here without mutating Workflow or a second approval state machine.
     */
    public function effectiveStatus(Notice $notice): string
    {
        if ($notice->status !== Notice::STATUS_PENDING_APPROVAL || $notice->approval_case_id === null) {
            return (string) $notice->status;
        }

        $case = $this->approval->find((int) $notice->approval_case_id);
        $caseStatus = strtoupper((string) ($case['status'] ?? ''));

        return match ($caseStatus) {
            'APPROVED' => Notice::STATUS_APPROVED,
            'REJECTED' => Notice::STATUS_REJECTED,
            default => (string) $notice->status,
        };
    }

    /**
     * @return array<string, mixed>
     */
    private function noticesPayload(Principal $principal, Notice $notice, string $today): array
    {
        $acknowledged = NoticeAcknowledgement::query()
            ->where('notice_id', (int) $notice->id)
            ->where('user_id', $principal->userId())
            ->exists();

        return [
            'id' => (int) $notice->id,
            'title' => (string) $notice->title,
            'summary' => mb_substr(trim(preg_replace('/\s+/', ' ', (string) $notice->body) ?? ''), 0, 120),
            'body' => array_values(array_filter(array_map('trim', preg_split('/\R/u', (string) $notice->body) ?: []))),
            'status' => $this->effectiveStatus($notice),
            'storedStatus' => (string) $notice->status,
            'trashed' => $notice->aggregate?->isTrashed() ?? false,
            'audience' => (string) ($notice->audience_json['type'] ?? 'ALL'),
            'audienceLabel' => (string) ($notice->audience_json['label'] ?? ''),
            'orgUnitIds' => array_values(array_map('intval', (array) ($notice->audience_json['org_unit_ids'] ?? []))),
            'roleCodes' => array_values(array_map('strval', (array) ($notice->audience_json['role_codes'] ?? []))),
            'publishedAt' => $this->metadata->publishedAt($notice),
            'scheduledAt' => $this->metadata->scheduledAt($notice),
            'retractedAt' => $notice->retract_at?->toIso8601ZuluString(),
            'authorName' => $this->metadata->authorName($notice),
            'requiresAck' => (bool) $notice->requires_ack,
            'acknowledged' => $acknowledged,
            'allowed' => $this->policy->allowed($principal, $notice, $today, $acknowledged),
            'acknowledgementCount' => (int) NoticeAcknowledgement::query()
                ->where('notice_id', (int) $notice->id)
                ->count(),
            'audienceCount' => (int) $notice->audience_count,
            'approvalCaseId' => $notice->approval_case_id !== null ? (int) $notice->approval_case_id : null,
            'approval_case_id' => $notice->approval_case_id !== null ? (int) $notice->approval_case_id : null,
            'approvedAt' => $notice->approved_at?->toIso8601ZuluString(),
            'archivedAt' => $notice->archived_at?->toIso8601ZuluString(),
            'templateCode' => $notice->template_code !== null ? (string) $notice->template_code : null,
            'templateVersion' => $notice->template_version !== null ? (int) $notice->template_version : null,
            'aggregate_id' => $notice->aggregate_id !== null ? (int) $notice->aggregate_id : null,
            'logicalId' => $notice->aggregate_id !== null ? (int) $notice->aggregate_id : null,
            'revision_no' => (int) $notice->revision_no,
            'previous_revision_id' => $notice->previous_revision_id !== null ? (int) $notice->previous_revision_id : null,
            'is_current' => $notice->aggregate?->current_revision_id === $notice->id,
        ];
    }

    /**
     * @param  list<int>  $userIds
     * @return array<int, array{employment_id: int|null, employee_no: string|null, display_name: string|null}>
     */
    private function recipientProfiles(array $userIds, string $businessDate): array
    {
        $directory = $this->recipientDirectory ?? app(NoticeRecipientDirectory::class);

        return $directory->profilesForUsers($userIds, $businessDate);
    }

    private function workflowPrincipal(Principal $principal): WorkflowPrincipal
    {
        $resolver = app(WorkflowPrincipalResolver::class);
        $workflowPrincipal = $resolver->resolve();

        if ($workflowPrincipal === null || $workflowPrincipal->userId !== $principal->userId()) {
            return new WorkflowPrincipal(
                userId: $principal->userId(),
                employmentId: $principal->employmentId(),
                authVersion: $principal->authVersion(),
                isPrivileged: $principal->isPrivileged(),
                capabilities: ['engagement.notice.manage', 'engagement.notice.publish', 'workflow.case.create', 'workflow.case.decide'],
            );
        }

        return $workflowPrincipal;
    }
}
