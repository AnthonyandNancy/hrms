<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Jobs;

use App\Modules\Engagement\Services\NoticePublicationScheduler;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

final class PublishScheduledNoticeJob implements ShouldBeUnique, ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $timeout = 120;

    public function __construct(
        public readonly int $noticeId,
        public readonly int $revisionNo,
        private readonly ?string $plannedPublishAt = null,
    ) {}

    public function uniqueId(): string
    {
        return sprintf('%d:%d:%s', $this->noticeId, $this->revisionNo, $this->plannedPublishAt ?? '');
    }

    public function uniqueFor(): int
    {
        if ($this->plannedPublishAt === null) {
            return 3600;
        }

        $plannedAt = CarbonImmutable::parse($this->plannedPublishAt, 'UTC');
        $delay = max(0, (int) ceil(app(Clock::class)->now()->utc()->diffInSeconds($plannedAt, false)));

        return max(3600, $delay + 3600);
    }

    public function handle(NoticePublicationScheduler $scheduler): void
    {
        $scheduler->run($this->noticeId, $this->revisionNo);
    }
}
