<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Contracts;

interface NoticePublicationDispatcher
{
    public function dispatch(int $noticeId, int $revisionNo): void;
}
