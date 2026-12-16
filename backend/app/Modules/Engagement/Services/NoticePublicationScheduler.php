<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Services;

use App\Modules\Engagement\Contracts\CurrentNoticeActor;
use App\Modules\Engagement\Contracts\NoticeApprovalPort;
use App\Modules\Engagement\Contracts\NoticePublicationDispatcher;
use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAggregate;
use App\Modules\Engagement\Models\NoticePublicationIntent;
use App\Modules\IAM\Contracts\NoticePublicationAuthorizationEvidenceReader;
use App\Modules\IAM\Contracts\NoticePublicationExecutionContext;
use App\Modules\IAM\Contracts\NoticePublicationExecutionContextFactory;
use App\Modules\IAM\Contracts\Principal;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Support\Facades\DB;

final class NoticePublicationScheduler
{
    public function __construct(
        private readonly NoticeAccessPolicy $policy,
        private readonly NoticeApprovalPort $approval,
        private readonly NoticePublicationAuthorizationEvidenceReader $authorizationEvidence,
        private readonly NoticePublicationExecutionContextFactory $executionContexts,
        private readonly NoticePublicationDispatcher $dispatcher,
        private readonly NoticeGovernanceService $governance,
        private readonly CurrentNoticeActor $currentActor,
        private readonly Clock $clock,
        private readonly CompanyBusinessDate $businessDates,
        private readonly AuditRecorder $audit,
    ) {}

    public function schedule(Principal $initiator, int $noticeId): NoticePublicationIntent
    {
        $authenticated = $this->currentActor->current();
        if ($authenticated === null || ! $this->sameHumanActor($authenticated, $initiator)) {
            throw new NotFoundOrForbiddenException;
        }

        $businessDate = $this->businessDates->today()->value();
        $intent = DB::transaction(function () use ($initiator, $noticeId, $businessDate): NoticePublicationIntent {
            $notice = Notice::query()->whereKey($noticeId)->lockForUpdate()->first();
            if ($notice === null || $notice->planned_publish_at === null) {
                throw new NotFoundOrForbiddenException;
            }

            $aggregate = NoticeAggregate::query()->whereKey((int) $notice->aggregate_id)->lockForUpdate()->first();
            if ($aggregate === null
                || $aggregate->isTrashed()
                || (int) $aggregate->current_revision_id !== (int) $notice->id) {
                throw new NotFoundOrForbiddenException;
            }

            $case = $notice->approval_case_id === null
                ? null
                : $this->approval->find((int) $notice->approval_case_id);
            if ($notice->status !== Notice::STATUS_APPROVED
                || ($case['status'] ?? null) !== 'APPROVED'
                || ! isset($case['payload']['notice_id'])
                || (int) $case['payload']['notice_id'] !== (int) $notice->id) {
                throw new ConflictException('A notice must be approved before it can be scheduled.', [
                    'reason' => 'NOTICE_NOT_APPROVED',
                ]);
            }

            $anchors = $this->policy->publishAuthorizationAnchors($initiator, (array) $notice->audience_json, $businessDate);
            if (! $this->policy->canPublish($initiator, $notice, $businessDate)) {
                throw new NotFoundOrForbiddenException;
            }
            /** @var list<array{binding_id: int, capability: string, anchor_type: string, anchor_id: int|null, valid_to: string|null}> $evidence */
            $evidence = $this->authorizationEvidence->captureNoticePublicationEvidence($initiator, $anchors, $businessDate);
            if ($evidence === []) {
                throw new NotFoundOrForbiddenException;
            }

            $existing = NoticePublicationIntent::query()
                ->where('notice_id', (int) $notice->id)
                ->where('revision_no', (int) $notice->revision_no)
                ->lockForUpdate()
                ->first();

            if ($existing instanceof NoticePublicationIntent) {
                if ($existing->status === NoticePublicationIntent::STATUS_CANCELLED) {
                    throw new ConflictException('The notice publication intent has been cancelled.', [
                        'reason' => 'NOTICE_PUBLICATION_CANCELLED',
                    ]);
                }

                $this->dispatcher->dispatch((int) $existing->notice_id, (int) $existing->revision_no);

                return $existing;
            }

            $intent = NoticePublicationIntent::query()->create([
                'notice_id' => (int) $notice->id,
                'revision_no' => (int) $notice->revision_no,
                'initiator_user_id' => $initiator->userId(),
                'initiator_auth_version' => $initiator->authVersion(),
                'authorized_at' => $this->clock->now()->utc(),
                'planned_publish_at' => $notice->planned_publish_at->utc(),
                'authorization_valid_until' => $this->authorizationValidUntil($evidence),
                'authorization_evidence_json' => $evidence,
                'status' => NoticePublicationIntent::STATUS_SCHEDULED,
            ]);

            $this->audit->record(
                actorUserId: $initiator->userId(),
                action: 'engagement.notice.publication.scheduled',
                aggregateType: 'notice',
                aggregateId: (int) $notice->id,
                after: [
                    'intent_id' => (int) $intent->id,
                    'revision_no' => (int) $intent->revision_no,
                    'planned_publish_at' => $intent->planned_publish_at?->toIso8601ZuluString(),
                    'authorization_valid_until' => $intent->authorization_valid_until?->toIso8601ZuluString(),
                    'initiator_user_id' => $initiator->userId(),
                    'initiator_auth_version' => $initiator->authVersion(),
                    'authorization_evidence' => $evidence,
                ],
                metadata: ['executor_kind' => 'HUMAN', 'executor_id' => (string) $initiator->userId()],
            );

            $this->dispatcher->dispatch((int) $intent->notice_id, (int) $intent->revision_no);

            return $intent;
        });

        return $intent;
    }

    public function cancel(Principal $initiator, int $noticeId, string $reason): NoticePublicationIntent
    {
        $authenticated = $this->currentActor->current();
        if ($authenticated === null || ! $this->sameHumanActor($authenticated, $initiator)) {
            throw new NotFoundOrForbiddenException;
        }

        return DB::transaction(function () use ($initiator, $noticeId, $reason): NoticePublicationIntent {
            $intent = NoticePublicationIntent::query()
                ->where('notice_id', $noticeId)
                ->orderByDesc('revision_no')
                ->lockForUpdate()
                ->first();
            if ($intent === null
                || (int) $intent->initiator_user_id !== $initiator->userId()
                || (int) $intent->initiator_auth_version !== $initiator->authVersion()) {
                throw new NotFoundOrForbiddenException;
            }

            if (! in_array($intent->status, [
                NoticePublicationIntent::STATUS_SCHEDULED,
                NoticePublicationIntent::STATUS_FAILED,
            ], true)) {
                throw new ConflictException('The scheduled publication intent is not cancellable.', [
                    'reason' => 'NOTICE_PUBLICATION_NOT_CANCELLABLE',
                    'status' => (string) $intent->status,
                ]);
            }

            $notice = Notice::query()->whereKey($noticeId)->lockForUpdate()->first();
            $aggregate = $notice === null
                ? null
                : NoticeAggregate::query()->whereKey((int) $notice->aggregate_id)->lockForUpdate()->first();
            $businessDate = $this->businessDates->today()->value();

            if ($notice === null
                || $aggregate === null
                || (int) $notice->revision_no !== (int) $intent->revision_no
                || (int) $aggregate->current_revision_id !== (int) $notice->id
                || $notice->status !== Notice::STATUS_APPROVED
                || $notice->planned_publish_at === null
                || ! $notice->planned_publish_at->utc()->equalTo($intent->planned_publish_at->utc())) {
                throw new NotFoundOrForbiddenException;
            }

            $anchors = $this->policy->publishAuthorizationAnchors(
                $initiator,
                (array) $notice->audience_json,
                $businessDate,
            );
            if (! $this->authorizationEvidence->noticePublicationEvidenceIsCurrent(
                $initiator->userId(),
                $initiator->authVersion(),
                (array) $intent->authorization_evidence_json,
                $anchors,
                $businessDate,
            )) {
                throw new NotFoundOrForbiddenException;
            }

            $intent->forceFill([
                'status' => NoticePublicationIntent::STATUS_CANCELLED,
                'cancelled_at' => $this->clock->now()->utc(),
                'cancelled_by' => $initiator->userId(),
                'cancellation_reason' => trim($reason) !== '' ? mb_substr(trim($reason), 0, 500) : null,
            ])->save();

            return $intent->refresh();
        });
    }

    public function run(int $noticeId, int $revisionNo): void
    {
        /** @var array{intent: NoticePublicationIntent, context: NoticePublicationExecutionContext}|null $execution */
        $execution = DB::transaction(function () use ($noticeId, $revisionNo): ?array {
            $intent = NoticePublicationIntent::query()
                ->where('notice_id', $noticeId)
                ->where('revision_no', $revisionNo)
                ->lockForUpdate()
                ->first();
            if (! $intent instanceof NoticePublicationIntent || ! $this->isExecutableIntent($intent)) {
                return null;
            }

            $context = $this->executionContexts->forInitiator((int) $intent->initiator_user_id, (int) $intent->initiator_auth_version);
            if (! $context instanceof NoticePublicationExecutionContext || ! $context->isNonHuman()) {
                return null;
            }

            $intent->forceFill([
                'status' => NoticePublicationIntent::STATUS_RUNNING,
                'attempts' => (int) $intent->attempts + 1,
                'last_error' => null,
            ])->save();

            return [
                'intent' => $intent->refresh(),
                'context' => $context,
            ];
        });

        if ($execution === null) {
            return;
        }

        $intent = $execution['intent'];
        $context = $execution['context'];

        try {
            $this->governance->publishScheduled($intent, $context, $this->businessDates->today()->value());

            DB::transaction(function () use ($intent): void {
                $current = NoticePublicationIntent::query()->whereKey((int) $intent->id)->lockForUpdate()->first();
                if ($current === null || $current->status !== NoticePublicationIntent::STATUS_RUNNING) {
                    return;
                }

                $current->forceFill([
                    'status' => NoticePublicationIntent::STATUS_EXECUTED,
                    'executed_at' => $this->clock->now()->utc(),
                ])->save();
            });
        } catch (\Throwable $exception) {
            DB::transaction(function () use ($intent, $exception): void {
                $current = NoticePublicationIntent::query()
                    ->whereKey((int) $intent->id)
                    ->lockForUpdate()
                    ->first();

                if ($current === null || in_array($current->status, [
                    NoticePublicationIntent::STATUS_EXECUTED,
                    NoticePublicationIntent::STATUS_CANCELLED,
                ], true)) {
                    return;
                }

                $current->forceFill([
                    'status' => NoticePublicationIntent::STATUS_FAILED,
                    'last_error' => mb_substr($exception->getMessage(), 0, 2000),
                ])->save();
            });

            throw $exception;
        }
    }

    public function isExecutable(int $noticeId, int $revisionNo): bool
    {
        $intent = NoticePublicationIntent::query()
            ->where('notice_id', $noticeId)
            ->where('revision_no', $revisionNo)
            ->first();

        return $intent instanceof NoticePublicationIntent && $this->isExecutableIntent($intent);
    }

    private function isExecutableIntent(NoticePublicationIntent $intent): bool
    {
        $businessDate = $this->businessDates->today()->value();

        if (! in_array($intent->status, [
            NoticePublicationIntent::STATUS_SCHEDULED,
            NoticePublicationIntent::STATUS_RUNNING,
            NoticePublicationIntent::STATUS_FAILED,
        ], true)
            || $intent->planned_publish_at === null
            || $this->clock->now()->utc()->lt($intent->planned_publish_at->utc())
            || ($intent->authorization_valid_until !== null
                && $businessDate >= $intent->authorization_valid_until->utc()->toDateString())) {
            return false;
        }

        $notice = Notice::query()->whereKey((int) $intent->notice_id)->with('aggregate')->first();
        if ($notice === null
            || (int) $notice->revision_no !== (int) $intent->revision_no
            || $notice->planned_publish_at === null
            || ! $notice->planned_publish_at->utc()->equalTo($intent->planned_publish_at->utc())
            || $notice->archived_at !== null
            || $notice->status === Notice::STATUS_ARCHIVED
            || $notice->status === Notice::STATUS_REJECTED
            || $notice->expires_at !== null && $notice->expires_at <= $this->clock->now()
            || $notice->aggregate === null
            || $notice->aggregate->isTrashed()
            || (int) $notice->aggregate->current_revision_id !== (int) $notice->id) {
            return false;
        }

        $case = $notice->approval_case_id === null ? null : $this->approval->find((int) $notice->approval_case_id);
        if (($case['status'] ?? null) !== 'APPROVED'
            || ! isset($case['payload']['notice_id'])
            || (int) $case['payload']['notice_id'] !== (int) $notice->id
            || $notice->status !== Notice::STATUS_APPROVED) {
            return false;
        }

        $context = $this->executionContexts->forInitiator((int) $intent->initiator_user_id, (int) $intent->initiator_auth_version);
        if (! $context instanceof NoticePublicationExecutionContext || ! $context->isNonHuman()) {
            return false;
        }

        $anchors = $this->policy->publishAuthorizationAnchorsForUser(
            (int) $intent->initiator_user_id,
            null,
            (array) $notice->audience_json,
            $this->businessDates->today()->value(),
        );

        /** @var list<array{binding_id: int, capability: string, anchor_type: string, anchor_id: int|null, valid_to: string|null}> $evidence */
        $evidence = (array) $intent->authorization_evidence_json;

        return $this->authorizationEvidence->noticePublicationEvidenceIsCurrent(
            (int) $intent->initiator_user_id,
            (int) $intent->initiator_auth_version,
            $evidence,
            $anchors,
            $businessDate,
        );
    }

    /** @param list<array{valid_to: string|null}> $evidence */
    private function authorizationValidUntil(array $evidence): ?string
    {
        $validTo = array_values(array_filter(array_map(
            static fn (array $item): ?string => $item['valid_to'] ?? null,
            $evidence,
        ), static fn (?string $value): bool => $value !== null));

        if (count($validTo) !== count($evidence)) {
            return null;
        }

        sort($validTo);

        return $validTo[0] ?? null;
    }

    private function sameHumanActor(Principal $authenticated, Principal $initiator): bool
    {
        $mfaRequired = (bool) config('iam.mfa.enabled', false);

        return $authenticated->userId() === $initiator->userId()
            && $authenticated->authVersion() === $initiator->authVersion()
            && $authenticated->sessionId() !== null
            && $authenticated->sessionId() === $initiator->sessionId()
            && (! $mfaRequired || ($authenticated->hasMfa() && $initiator->hasMfa()));
    }
}
