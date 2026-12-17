<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Services;

use App\Modules\Engagement\Contracts\NoticePublicationDispatcher;
use App\Modules\Engagement\Jobs\PublishScheduledNoticeJob;
use App\Modules\Engagement\Models\NoticePublicationIntent;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;

final class QueueNoticePublicationDispatcher implements NoticePublicationDispatcher
{
    public function __construct(private readonly Clock $clock) {}

    public function dispatch(int $noticeId, int $revisionNo): void
    {
        DB::afterCommit(function () use ($noticeId, $revisionNo): void {
            $intent = NoticePublicationIntent::query()
                ->where('notice_id', $noticeId)
                ->where('revision_no', $revisionNo)
                ->first();

            if (! $intent instanceof NoticePublicationIntent || $intent->planned_publish_at === null) {
                return;
            }

            $job = new PublishScheduledNoticeJob(
                $noticeId,
                $revisionNo,
                $intent->planned_publish_at->utc()->toIso8601String(),
            );
            $delaySeconds = max(
                0,
                (int) ceil($this->clock->now()->utc()->diffInSeconds($intent->planned_publish_at->utc(), false)),
            );

            dispatch($job->delay($delaySeconds));
        });
    }
}
