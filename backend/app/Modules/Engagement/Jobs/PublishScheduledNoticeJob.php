<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Jobs;

use App\Modules\Engagement\Services\NoticePublicationScheduler;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

final class PublishScheduledNoticeJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public int $timeout = 120;

    public function __construct(
        public readonly int $noticeId,
        public readonly int $revisionNo,
    ) {}

    public function handle(NoticePublicationScheduler $scheduler): void
    {
        $scheduler->run($this->noticeId, $this->revisionNo);
    }
}
