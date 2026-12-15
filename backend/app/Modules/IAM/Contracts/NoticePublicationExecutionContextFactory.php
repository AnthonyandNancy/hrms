<?php

declare(strict_types=1);

namespace App\Modules\IAM\Contracts;

interface NoticePublicationExecutionContextFactory
{
    public function forInitiator(int $initiatorUserId, int $initiatorAuthVersion): ?NoticePublicationExecutionContext;
}
