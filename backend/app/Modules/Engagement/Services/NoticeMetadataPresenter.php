<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Services;

use App\Modules\Engagement\Models\Notice;
use App\Modules\IAM\Contracts\UserAudienceDirectory;
use App\Shared\Time\Clock;

/**
 * One read-only projection of notice author and publication provenance.
 *
 * Explicit publication plans are separate from actual publication evidence.
 * Historical overloaded publish_at values are not inferred to be schedules.
 */
final class NoticeMetadataPresenter
{
    /** @var array<int, string> */
    private array $authorNames = [];

    public function __construct(
        private readonly UserAudienceDirectory $users,
        private readonly Clock $clock,
    ) {}

    public function authorName(Notice $notice): string
    {
        $userId = (int) $notice->created_by;

        if (! array_key_exists($userId, $this->authorNames)) {
            $name = $this->users->displayName($userId);
            $this->authorNames[$userId] = is_string($name) && trim($name) !== ''
                ? trim($name)
                : '未知账号';
        }

        return $this->authorNames[$userId];
    }

    public function scheduledAt(Notice $notice): ?string
    {
        return $notice->planned_publish_at?->toIso8601ZuluString();
    }

    public function publishedAt(Notice $notice): ?string
    {
        $publishAt = $notice->publish_at;

        if ($publishAt === null || ! $this->hasPublicationEvidence($notice, $publishAt)) {
            return null;
        }

        return $publishAt->toIso8601ZuluString();
    }

    private function hasPublicationEvidence(Notice $notice, \Carbon\CarbonImmutable $publishAt): bool
    {
        return match ((string) $notice->status) {
            Notice::STATUS_PUBLISHED => $publishAt <= $this->clock->now(),
            Notice::STATUS_RETRACTED => $notice->retract_at !== null,
            Notice::STATUS_ARCHIVED => in_array((string) $notice->archive_previous_status, [
                Notice::STATUS_PUBLISHED,
                Notice::STATUS_RETRACTED,
            ], true),
            default => false,
        };
    }
}
