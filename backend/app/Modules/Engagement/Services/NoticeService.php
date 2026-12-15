<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Services;

use App\Modules\Engagement\Contracts\NoticeApprovalPort;
use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAcknowledgement;
use App\Modules\Engagement\Models\NoticeAggregate;
use App\Modules\IAM\Contracts\Principal;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Carbon\CarbonImmutable;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\DB;

final class NoticeService
{
    public function __construct(
        private readonly NoticeAudienceService $audience,
        private readonly NoticeAccessPolicy $policy,
        private readonly CompanyBusinessDate $businessDates,
        private readonly Clock $clock,
        private readonly NoticeMetadataPresenter $metadata,
        private readonly ?AuditRecorder $audit = null,
        private readonly ?NoticeApprovalPort $approval = null,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function create(Principal $principal, array $input, ?string $businessDate = null): array
    {
        $today = $this->businessDates->resolve($businessDate)->value();
        $plannedAt = $this->plannedInstant($input['publishAt'] ?? $input['publish_at'] ?? null);
        $expiresAt = $this->optionalInstant($input['expiresAt'] ?? $input['expires_at'] ?? null);
        $title = trim((string) ($input['title'] ?? ''));
        $body = trim((string) ($input['body'] ?? ''));

        if ($title === '' || $body === '') {
            throw new ValidationException(
                ['title' => ['Title and body are required.']],
                'The given data was invalid.',
                ['reason' => 'NOTICE_CONTENT_REQUIRED'],
            );
        }

        $notice = DB::transaction(function () use ($principal, $plannedAt, $expiresAt, $title, $body, $input, $today): Notice {
            $this->audience->lockRoleAudienceInput($input);
            $resolved = $this->audience->resolve($input, $today);

            if (! $this->policy->canManageAudience($principal, $resolved['audience_json'], $today)) {
                throw new AuthorizationException('Forbidden.');
            }

            $notice = Notice::query()->create([
                'title' => mb_substr($title, 0, 200),
                'body' => $body,
                'audience_json' => $resolved['audience_json'],
                'publish_at' => $this->clock->now(),
                'planned_publish_at' => $plannedAt,
                'retract_at' => null,
                'expires_at' => $expiresAt,
                'created_by' => $principal->userId(),
                'status' => Notice::STATUS_DRAFT,
                'requires_ack' => (bool) ($input['requiresAck'] ?? $input['requires_ack'] ?? false),
                'audience_count' => $resolved['audience_count'],
                'template_code' => isset($input['template_code']) ? (string) $input['template_code'] : null,
                'revision_no' => 1,
            ]);
            $notice->refresh();

            $this->audit()->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice.created',
                aggregateType: 'notice',
                aggregateId: (int) $notice->id,
                after: [
                    'status' => (string) $notice->status,
                    'audience_type' => (string) $resolved['audience_json']['type'],
                    'audience_count' => (int) $resolved['audience_count'],
                ],
            );

            return $notice;
        });

        return $this->payload($principal, $notice, $today);
    }

    /**
     * Resolve a proposed audience before the notice exists. This is a read-only
     * preview: it returns counts and labels, never the recipient user IDs.
     *
     * @param  array<string, mixed>  $input
     * @return array{audienceType: string, audienceLabel: string, orgUnitIds: list<int>, roleCodes: list<string>, recipientCount: int, employmentCount: int, linkedEmployeeCount: int, hasAccountLinkedEmployees: bool, resolvedOn: string}
     */
    public function previewAudience(Principal $principal, array $input, ?string $businessDate = null): array
    {
        $today = $this->businessDates->resolve($businessDate)->value();
        $resolved = $this->audience->resolve($input, $today);

        if (! $this->policy->canManageAudience($principal, $resolved['audience_json'], $today)) {
            throw new AuthorizationException('Forbidden.');
        }

        return [
            'audienceType' => (string) $resolved['audience_json']['type'],
            'audienceLabel' => (string) $resolved['audience_json']['label'],
            'orgUnitIds' => array_values(array_map('intval', (array) $resolved['audience_json']['org_unit_ids'])),
            'roleCodes' => array_values(array_map('strval', (array) $resolved['audience_json']['role_codes'])),
            'recipientCount' => (int) $resolved['audience_count'],
            'employmentCount' => (int) ($resolved['employment_count'] ?? $resolved['audience_count']),
            'linkedEmployeeCount' => (int) ($resolved['linked_employee_count'] ?? $resolved['audience_count']),
            'hasAccountLinkedEmployees' => (int) ($resolved['linked_employee_count'] ?? $resolved['audience_count']) > 0,
            'resolvedOn' => $today,
        ];
    }

    /**
     * @param  array{filter?: string|null, status?: string|null, q?: string|null, page?: int|null, page_size?: int|null}  $filters
     * @return array{items: list<array<string, mixed>>, page: int, page_size: int, total: int}
     */
    public function list(Principal $principal, array $filters): array
    {
        $today = $this->businessDates->today()->value();
        $filter = (string) ($filters['filter'] ?? 'all');
        $page = max(1, (int) ($filters['page'] ?? 1));
        $pageSize = min(100, max(1, (int) ($filters['page_size'] ?? 20)));
        $status = trim((string) ($filters['status'] ?? ''));
        $keyword = trim((string) ($filters['q'] ?? ''));

        if (! in_array($filter, ['all', 'unread', 'acknowledged', 'managed', 'trash'], true)) {
            throw new ValidationException(
                ['filter' => ['Filter must be all, unread, acknowledged, managed or trash.']],
                'The given data was invalid.',
                ['reason' => 'INVALID_NOTICE_FILTER'],
            );
        }

        if ($status !== '' && ! in_array($status, [
            Notice::STATUS_DRAFT,
            Notice::STATUS_PENDING_APPROVAL,
            Notice::STATUS_APPROVED,
            Notice::STATUS_REJECTED,
            Notice::STATUS_PUBLISHED,
            Notice::STATUS_RETRACTED,
            Notice::STATUS_ARCHIVED,
        ], true)) {
            throw new ValidationException(
                ['status' => ['Status must be a lifecycle status.']],
                'The given data was invalid.',
                ['reason' => 'INVALID_NOTICE_STATUS'],
            );
        }

        $query = Notice::query()
            ->when($filter !== 'trash', fn ($builder) => $builder->whereIn('id', NoticeAggregate::query()
                ->whereNull('trashed_at')
                ->select('current_revision_id')))
            ->when($filter === 'trash', fn ($builder) => $builder->whereIn('id', NoticeAggregate::query()
                ->whereNotNull('trashed_at')
                ->select('current_revision_id')))
            ->when($filter !== 'managed' && $filter !== 'trash', fn ($builder) => $builder
                ->where('status', Notice::STATUS_PUBLISHED)
                ->where('publish_at', '<=', $this->clock->now()))
            ->when(in_array($filter, ['managed', 'trash'], true), fn ($builder) => $builder->whereIn('status', [
                Notice::STATUS_DRAFT,
                Notice::STATUS_PENDING_APPROVAL,
                Notice::STATUS_APPROVED,
                Notice::STATUS_REJECTED,
                Notice::STATUS_PUBLISHED,
                Notice::STATUS_RETRACTED,
                Notice::STATUS_ARCHIVED,
            ]))
            ->when($keyword !== '', fn ($builder) => $builder->where(function ($inner) use ($keyword): void {
                $inner->where('title', 'like', '%'.$keyword.'%')
                    ->orWhere('body', 'like', '%'.$keyword.'%');
            }))
            ->when($status !== '' && $filter !== 'trash', function ($builder) use ($status): void {
                if ($status === Notice::STATUS_APPROVED || $status === Notice::STATUS_REJECTED) {
                    // Workflow may be newer than the notice status cache.
                    $builder->whereIn('status', [$status, Notice::STATUS_PENDING_APPROVAL]);
                } else {
                    $builder->where('status', $status);
                }
            })
            ->with('aggregate')
            ->orderByDesc('publish_at')
            ->orderByDesc('id');

        // Route-level permits() already established feature access. Row scope
        // is the audience policy below; constrain() would incorrectly narrow
        // an ALL-audience notice to the caller's own employment row.

        $acknowledgedIds = NoticeAcknowledgement::query()
            ->where('user_id', $principal->userId())
            ->pluck('notice_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        if ($filter === 'acknowledged') {
            $query->whereIn('id', $acknowledgedIds === [] ? [-1] : $acknowledgedIds);
        } elseif ($filter === 'unread') {
            $query->whereNotIn('id', $acknowledgedIds === [] ? [-1] : $acknowledgedIds);
        }

        // Row scope is applied before pagination so an out-of-scope row cannot
        // consume a page slot or leak into the reported total.
        $visible = $query->get()
            ->filter(fn (Notice $notice): bool => $this->policy->canRead($principal, $notice, $today));
        $statuses = null;
        if ($status !== '' && $filter !== 'trash') {
            $statuses = $this->caseStatuses($visible);
            $visible = $visible->filter(fn (Notice $notice): bool => $this->effectiveStatus(
                $notice,
                $statuses[(int) $notice->approval_case_id] ?? null,
            ) === $status);
        }

        $total = $visible->count();
        $pageRows = $visible->slice(($page - 1) * $pageSize, $pageSize);
        $statuses ??= $this->caseStatuses($pageRows);
        $items = $pageRows
            ->map(fn (Notice $notice): array => $this->payload($principal, $notice, $today, $statuses))
            ->values()
            ->all();

        return ['items' => $items, 'page' => $page, 'page_size' => $pageSize, 'total' => $total];
    }

    /**
     * @return array<string, mixed>
     */
    public function show(Principal $principal, int $noticeId): array
    {
        $today = $this->businessDates->today()->value();

        return $this->payload($principal, $this->findVisible($principal, $noticeId, $today), $today);
    }

    /**
     * Persist edits to the current DRAFT revision. Published and retracted
     * revisions are immutable; a retracted revision must first become the next
     * draft through createNextRevision().
     *
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function updateDraft(Principal $principal, int $noticeId, array $input, ?string $businessDate = null): array
    {
        $today = $this->businessDates->resolve($businessDate)->value();
        $title = trim((string) ($input['title'] ?? ''));
        $body = trim((string) ($input['body'] ?? ''));

        if ($title === '' || $body === '') {
            throw new ValidationException(
                ['title' => ['Title and body are required.']],
                'The given data was invalid.',
                ['reason' => 'NOTICE_CONTENT_REQUIRED'],
            );
        }

        $notice = DB::transaction(function () use ($principal, $noticeId, $input, $title, $body, $today): Notice {
            $current = Notice::query()->whereKey($noticeId)->lockForUpdate()->first();

            if ($current === null || ! $this->policy->canManage($principal, $current, $today)) {
                throw new NotFoundOrForbiddenException;
            }

            if ($current->status !== Notice::STATUS_DRAFT) {
                throw new ConflictException('Only the current draft revision can be edited.', [
                    'reason' => 'NOTICE_NOT_EDITABLE',
                    'status' => (string) $current->status,
                ]);
            }

            $aggregate = NoticeAggregate::query()->whereKey((int) $current->aggregate_id)->lockForUpdate()->first();

            if ($aggregate === null || (int) $aggregate->current_revision_id !== (int) $current->id || $aggregate->trashed_at !== null) {
                throw new ConflictException('This is not the current editable notice revision.', [
                    'reason' => 'NOTICE_NOT_CURRENT_REVISION',
                    'status' => (string) $current->status,
                ]);
            }

            $this->audience->lockRoleAudienceInput($input);
            $resolved = $this->audience->resolve($input, $today);

            if (! $this->policy->canManageAudience($principal, $resolved['audience_json'], $today)) {
                throw new AuthorizationException('Forbidden.');
            }

            $plannedAt = array_key_exists('publishAt', $input) || array_key_exists('publish_at', $input)
                ? $this->plannedInstant($input['publishAt'] ?? $input['publish_at'] ?? null)
                : $current->planned_publish_at;
            $expiresAt = $this->optionalInstant($input['expiresAt'] ?? $input['expires_at'] ?? null);

            $current->forceFill([
                'title' => mb_substr($title, 0, 200),
                'body' => $body,
                'audience_json' => $resolved['audience_json'],
                'planned_publish_at' => $plannedAt,
                'expires_at' => $expiresAt,
                'requires_ack' => (bool) ($input['requiresAck'] ?? $input['requires_ack'] ?? $current->requires_ack),
                'audience_count' => $resolved['audience_count'],
                'template_code' => isset($input['template_code']) ? (string) $input['template_code'] : $current->template_code,
            ])->save();

            $this->audit()->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice.updated',
                aggregateType: 'notice',
                aggregateId: (int) $current->id,
                after: [
                    'status' => (string) $current->status,
                    'revision_no' => (int) $current->revision_no,
                    'audience_type' => (string) $resolved['audience_json']['type'],
                    'audience_count' => (int) $resolved['audience_count'],
                ],
            );

            return $current;
        });

        return $this->payload($principal, $notice, $today);
    }

    /**
     * @return array<string, mixed>
     */
    public function acknowledge(Principal $principal, int $noticeId): array
    {
        $today = $this->businessDates->today()->value();

        return DB::transaction(function () use ($principal, $noticeId, $today): array {
            $notice = Notice::query()->whereKey($noticeId)->lockForUpdate()->first();
            if ($notice === null) {
                throw new NotFoundOrForbiddenException;
            }
            $aggregate = NoticeAggregate::query()->whereKey((int) $notice->aggregate_id)->lockForUpdate()->first();
            $notice->setRelation('aggregate', $aggregate);

            if (! $this->policy->canAcknowledge($principal, $notice, $today)) {
                throw new NotFoundOrForbiddenException;
            }
            if (! $notice->requires_ack) {
                throw new ConflictException('This notice does not require acknowledgement.', ['reason' => 'ACK_NOT_REQUIRED']);
            }

            $acknowledgement = NoticeAcknowledgement::query()->firstOrCreate(
                ['notice_id' => (int) $notice->id, 'user_id' => $principal->userId()],
                ['acknowledged_at' => $this->clock->now()],
            );

            if ($acknowledgement->wasRecentlyCreated) {
                $this->audit()->record(
                    actorUserId: $principal->userId(),
                    action: 'engagement.notice.acknowledged',
                    aggregateType: 'notice',
                    aggregateId: (int) $notice->id,
                    metadata: ['acknowledgement_id' => (int) $acknowledgement->id],
                );
            }

            return $this->payload($principal, $notice->refresh(), $today);
        });
    }

    /**
     * @return array<string, mixed>
     */
    public function retract(Principal $principal, int $noticeId): array
    {
        $today = $this->businessDates->today()->value();

        return DB::transaction(function () use ($principal, $noticeId, $today): array {
            $notice = Notice::query()
                ->whereKey($noticeId)
                ->lockForUpdate()
                ->first();

            if ($notice === null || ! $this->policy->canPublish($principal, $notice, $today)) {
                throw new NotFoundOrForbiddenException;
            }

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

            if ($notice->status === Notice::STATUS_RETRACTED) {
                return $this->payload($principal, $notice, $today);
            }

            if ($notice->status !== Notice::STATUS_PUBLISHED) {
                throw new ConflictException('Only a published notice can be retracted.', [
                    'reason' => 'NOTICE_NOT_RETRACTABLE',
                    'status' => (string) $notice->status,
                ]);
            }

            $previous = (string) $notice->status;
            $notice->forceFill([
                'status' => Notice::STATUS_RETRACTED,
                'retract_at' => $this->clock->now(),
            ])->save();

            $this->audit()->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notice.retracted',
                aggregateType: 'notice',
                aggregateId: (int) $notice->id,
                before: ['status' => $previous],
                after: ['status' => Notice::STATUS_RETRACTED],
            );

            return $this->payload($principal, $notice->refresh(), $today);
        });
    }

    public function findVisible(Principal $principal, int $noticeId, string $today): Notice
    {
        $notice = Notice::query()
            ->whereKey($noticeId)
            ->first();

        if ($notice === null) {
            throw new NotFoundOrForbiddenException;
        }

        $aggregate = NoticeAggregate::query()->whereKey((int) $notice->aggregate_id)->first();

        if ($aggregate?->trashed_at !== null && ! $this->policy->canManage($principal, $notice, $today)) {
            throw new NotFoundOrForbiddenException;
        }

        if (! $this->policy->canRead($principal, $notice, $today)) {
            throw new NotFoundOrForbiddenException;
        }

        return $notice;
    }

    /**
     * @param  array<int, string>|null  $caseStatuses
     * @return array<string, mixed>
     */
    public function payload(Principal $principal, Notice $notice, string $today, ?array $caseStatuses = null): array
    {
        if (! $notice->relationLoaded('aggregate')) {
            $notice->load('aggregate');
        }

        $acknowledgementCount = NoticeAcknowledgement::query()
            ->where('notice_id', $notice->id)
            ->count();
        $acknowledged = NoticeAcknowledgement::query()
            ->where('notice_id', $notice->id)
            ->where('user_id', $principal->userId())
            ->exists();
        $audience = (array) $notice->audience_json;
        $caseStatuses ??= $this->caseStatuses([$notice]);
        $applicationStatus = $caseStatuses[(int) $notice->approval_case_id] ?? null;

        return [
            'id' => (int) $notice->id,
            'title' => (string) $notice->title,
            'summary' => mb_substr(trim(preg_replace('/\s+/', ' ', (string) $notice->body) ?? ''), 0, 120),
            'body' => array_values(array_filter(array_map('trim', preg_split('/\R/u', (string) $notice->body) ?: []))),
            'status' => $this->effectiveStatus($notice, $applicationStatus),
            'application_status' => $applicationStatus,
            'effect_status' => $this->effectStatus($notice),
            'storedStatus' => (string) $notice->status,
            'trashed' => $notice->aggregate?->isTrashed() ?? false,
            'audience' => (string) ($audience['type'] ?? 'ALL'),
            'audienceLabel' => (string) ($audience['label'] ?? ''),
            'orgUnitIds' => array_values(array_map('intval', (array) ($audience['org_unit_ids'] ?? []))),
            'roleCodes' => array_values(array_map('strval', (array) ($audience['role_codes'] ?? []))),
            'publishedAt' => $this->metadata->publishedAt($notice),
            'scheduledAt' => $this->metadata->scheduledAt($notice),
            'retractedAt' => $notice->retract_at?->toIso8601ZuluString(),
            'expiresAt' => $notice->expires_at?->toIso8601ZuluString(),
            'authorName' => $this->metadata->authorName($notice),
            'requiresAck' => (bool) $notice->requires_ack,
            'acknowledged' => $acknowledged,
            'allowed' => $this->policy->allowed($principal, $notice, $today, $acknowledged),
            'acknowledgementCount' => $acknowledgementCount,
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
     * @param  iterable<Notice>  $notices
     * @return array<int, string>
     */
    private function caseStatuses(iterable $notices): array
    {
        $ids = [];
        foreach ($notices as $notice) {
            if ($notice->approval_case_id !== null) {
                $ids[] = (int) $notice->approval_case_id;
            }
        }

        return $this->approval?->statuses(array_values(array_unique($ids))) ?? [];
    }

    private function effectStatus(Notice $notice): string
    {
        if ($notice->status === Notice::STATUS_ARCHIVED) {
            return 'ARCHIVED';
        }
        if ($notice->status === Notice::STATUS_RETRACTED) {
            return 'RETRACTED';
        }
        if ($notice->status !== Notice::STATUS_PUBLISHED) {
            return 'NONE';
        }

        if ($this->policy->isExpired($notice)) {
            return 'EXPIRED';
        }

        return $notice->publish_at !== null && $notice->publish_at > $this->clock->now() ? 'SCHEDULED' : 'PUBLISHED';
    }

    private function effectiveStatus(Notice $notice, ?string $caseStatus): string
    {
        if ($notice->status !== Notice::STATUS_PENDING_APPROVAL || $notice->approval_case_id === null) {
            return (string) $notice->status;
        }

        return match ($caseStatus) {
            'APPROVED' => Notice::STATUS_APPROVED,
            'REJECTED' => Notice::STATUS_REJECTED,
            default => (string) $notice->status,
        };
    }

    private function audit(): AuditRecorder
    {
        return $this->audit ?? app(AuditRecorder::class);
    }

    private function optionalInstant(mixed $value): ?CarbonImmutable
    {
        if ($value === null || (is_string($value) && trim($value) === '')) {
            return null;
        }

        try {
            return CarbonImmutable::parse((string) $value, 'UTC')->utc();
        } catch (\Throwable) {
            throw new ValidationException(
                ['expiresAt' => ['expiresAt must be a valid ISO-8601 timestamp.']],
                'The given data was invalid.',
                ['reason' => 'INVALID_EXPIRES_AT'],
            );
        }
    }

    private function plannedInstant(mixed $value): ?CarbonImmutable
    {
        if ($value === null || $value === '') {
            return null;
        }

        return $this->instant((string) $value);
    }

    private function instant(string $value): CarbonImmutable
    {
        try {
            return CarbonImmutable::parse($value, 'UTC')->utc();
        } catch (\Throwable) {
            throw new ValidationException(
                ['publishAt' => ['publishAt must be a valid ISO-8601 timestamp.']],
                'The given data was invalid.',
                ['reason' => 'INVALID_PUBLISH_AT'],
            );
        }
    }
}
