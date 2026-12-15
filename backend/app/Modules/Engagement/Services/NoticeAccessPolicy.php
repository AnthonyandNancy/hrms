<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Services;

use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAudienceSnapshot;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Contracts\UserAudienceDirectory;
use App\Modules\People\Contracts\NoticeAudienceDirectory;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\Authorizer;
use App\Shared\Time\Clock;

final class NoticeAccessPolicy
{
    public function __construct(
        private readonly Authorizer $authorizer,
        private readonly PeopleDirectory $people,
        private readonly NoticeAudienceDirectory $audience,
        private readonly UserAudienceDirectory $users,
        private readonly Clock $clock,
    ) {}

    public function canManage(Principal $principal, Notice $notice, string $businessDate): bool
    {
        if ((int) $notice->created_by === $principal->userId()) {
            return true;
        }

        return $this->canManageAudience($principal, (array) $notice->audience_json, $businessDate);
    }

    /**
     * Manage authority is evaluated through the frozen authorizer, never by
     * comparing role names or trusting client audience claims.
     *
     * @param  array<string, mixed>  $audience
     */
    public function canManageAudience(Principal $principal, array $audience, string $businessDate): bool
    {
        $iamDate = $this->iamAuthorizationDate();
        $employmentId = $principal->employmentId()
            ?? $this->people->employmentForUser($principal->userId());
        $snapshot = $employmentId !== null
            ? $this->people->employmentSnapshot($employmentId, $businessDate)
            : null;

        if ($snapshot !== null
            && $this->authorizer->allows($principal, 'engagement.notice.manage', AnchorRef::company(), $iamDate)) {
            return true;
        }

        $orgIds = array_map(static fn (mixed $id): int => (int) $id, (array) ($audience['org_unit_ids'] ?? []));

        foreach (array_values(array_unique($orgIds)) as $orgId) {
            if ($orgId <= 0) {
                continue;
            }

            if ($this->authorizer->allows($principal, 'engagement.notice.manage', AnchorRef::orgUnit($orgId), $iamDate)
                || $this->authorizer->allows($principal, 'engagement.notice.manage', AnchorRef::orgSubtree($orgId), $iamDate)) {
                return true;
            }
        }

        if ($snapshot?->orgUnitId !== null
            && $this->authorizer->allows($principal, 'engagement.notice.manage', AnchorRef::orgUnit((int) $snapshot->orgUnitId), $iamDate)) {
            return true;
        }

        return $this->authorizer->allows($principal, 'engagement.notice.manage', AnchorRef::self(), $iamDate);
    }

    /**
     * Object scope for publish-class actions. This answers "may this principal
     * act on this notice?" without requiring the authoring capability. Route
     * capability, MFA and object scope remain independent decisions.
     */
    public function canPublish(Principal $principal, Notice $notice, string $businessDate): bool
    {
        if ((int) $notice->created_by === $principal->userId()) {
            return true;
        }

        return $this->canPublishAudience($principal, (array) $notice->audience_json, $businessDate);
    }

    /**
     * @param  array<string, mixed>  $audience
     */
    public function canPublishAudience(Principal $principal, array $audience, string $businessDate): bool
    {
        $iamDate = $this->iamAuthorizationDate();

        foreach ($this->publishAuthorizationAnchors($principal, $audience, $businessDate) as $anchor) {
            if ($this->authorizer->allows($principal, 'engagement.notice.publish', $anchor, $iamDate)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Resolve the concrete object anchors used by publish authorization. This
     * is shared with scheduled publication so the scheduler cannot fall back
     * to the notice creator shortcut.
     *
     * @param  array<string, mixed>  $audience
     * @return list<AnchorRef>
     */
    public function publishAuthorizationAnchors(Principal $principal, array $audience, string $businessDate): array
    {
        return $this->publishAuthorizationAnchorsForUser($principal->userId(), $principal->employmentId(), $audience, $businessDate);
    }

    /**
     * @param  array<string, mixed>  $audience
     * @return list<AnchorRef>
     */
    public function publishAuthorizationAnchorsForUser(int $userId, ?int $employmentId, array $audience, string $businessDate): array
    {
        $employmentId ??= $this->people->employmentForUser($userId);
        $snapshot = $employmentId !== null
            ? $this->people->employmentSnapshot($employmentId, $businessDate)
            : null;
        $anchors = [];

        if ($snapshot !== null) {
            $anchors[] = AnchorRef::company();
        }

        $orgIds = array_map(static fn (mixed $id): int => (int) $id, (array) ($audience['org_unit_ids'] ?? []));

        foreach (array_values(array_unique($orgIds)) as $orgId) {
            if ($orgId > 0) {
                $anchors[] = AnchorRef::orgUnit($orgId);
                $anchors[] = AnchorRef::orgSubtree($orgId);
            }
        }

        if ($snapshot?->orgUnitId !== null) {
            $anchors[] = AnchorRef::orgUnit((int) $snapshot->orgUnitId);
        }

        $anchors[] = AnchorRef::self();

        return $anchors;
    }

    /**
     * The audience snapshot is frozen at publication, but it is not a blank
     * cheque: the principal must still be a recorded recipient and still match
     * the current live target. This makes old links die after a retraction,
     * expiry, audience change or org/role move.
     */
    public function isTarget(Principal $principal, Notice $notice, string $businessDate): bool
    {
        $audience = (array) $notice->audience_json;
        $type = strtoupper((string) ($audience['type'] ?? ''));
        $employmentId = $principal->employmentId()
            ?? $this->people->employmentForUser($principal->userId());

        $liveMatch = match ($type) {
            'ALL' => true,
            'ROLE' => array_intersect(
                array_map(static fn (mixed $code): string => (string) $code, (array) ($audience['role_codes'] ?? [])),
                $this->users->roleCodesForUser($principal->userId(), $this->iamAuthorizationDate()),
            ) !== [],
            'ORG' => $employmentId !== null
                && array_intersect(
                    $this->audience->employmentOrgUnitIds($employmentId, $businessDate),
                    array_map('intval', (array) ($audience['org_unit_ids'] ?? [])),
                ) !== [],
            default => false,
        };

        if (! $liveMatch) {
            return false;
        }

        // Published notices are frozen when this table is created: the
        // migration backfills existing published rows. No snapshot rows
        // therefore means an empty recipient set, never a live fallback.
        return NoticeAudienceSnapshot::query()
            ->where('notice_id', (int) $notice->id)
            ->where('user_id', $principal->userId())
            ->exists();
    }

    private function iamAuthorizationDate(): string
    {
        // IAM binding membership is evaluated on the UTC calendar date while
        // the domain business date remains explicit per call. Mixing in the
        // company business date broke the frozen IAM date contract.
        return $this->clock->now()->utc()->toDateString();
    }

    public function isExpired(Notice $notice): bool
    {
        return $notice->expires_at !== null && $notice->expires_at <= $this->clock->now();
    }

    public function canRead(Principal $principal, Notice $notice, string $businessDate): bool
    {
        if ($this->canManage($principal, $notice, $businessDate)) {
            return true;
        }

        return $notice->status === Notice::STATUS_PUBLISHED
            && ! $this->isExpired($notice)
            && $notice->publish_at <= $this->clock->now()
            && $this->isTarget($principal, $notice, $businessDate);
    }

    public function canReadHistory(Principal $principal, Notice $notice, string $businessDate): bool
    {
        $iamDate = $this->iamAuthorizationDate();

        return $this->authorizer->permits($principal, 'engagement.notice.read', $iamDate)
            && $this->authorizer->permits($principal, 'engagement.notice.manage', $iamDate)
            && $this->canManage($principal, $notice, $businessDate);
    }

    public function canAcknowledge(Principal $principal, Notice $notice, string $businessDate): bool
    {
        if (! $this->authorizer->permits($principal, 'engagement.notice.read', $this->iamAuthorizationDate())
            || $notice->status !== Notice::STATUS_PUBLISHED
            || $this->isExpired($notice)
            || $notice->publish_at > $this->clock->now()) {
            return false;
        }

        if (! $notice->relationLoaded('aggregate')) {
            $notice->load('aggregate');
        }

        return $notice->aggregate !== null
            && ! $notice->aggregate->isTrashed()
            && (int) $notice->aggregate->current_revision_id === (int) $notice->id
            && $this->isTarget($principal, $notice, $businessDate);
    }

    /** @return array{acknowledge: bool, history: bool} */
    public function allowed(Principal $principal, Notice $notice, string $businessDate, bool $acknowledged): array
    {
        return [
            'acknowledge' => $notice->requires_ack && ! $acknowledged && $this->canAcknowledge($principal, $notice, $businessDate),
            'history' => $this->canReadHistory($principal, $notice, $businessDate),
        ];
    }

    /**
     * A notification link is valid only while the referenced notice can still
     * be read by the same principal. The check is executed on every list/open
     * and read call; possession of the old notification is not authority.
     */
    public function canOpenNoticeNotification(Principal $principal, int $noticeId, string $businessDate): bool
    {
        $notice = Notice::query()->whereKey($noticeId)->first();

        return $notice !== null && $this->canRead($principal, $notice, $businessDate);
    }
}
