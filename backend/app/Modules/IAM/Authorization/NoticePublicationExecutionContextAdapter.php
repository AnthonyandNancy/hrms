<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Contracts\NoticePublicationExecutionContext;
use App\Modules\IAM\Contracts\NoticePublicationExecutionContextFactory;
use App\Modules\IAM\Models\User;

final class NoticePublicationExecutionContextAdapter implements NoticePublicationExecutionContext, NoticePublicationExecutionContextFactory
{
    private const KIND = 'NON_HUMAN';

    private const ID = 'engagement.notice.scheduler';

    public function executorKind(): string
    {
        return self::KIND;
    }

    public function executorId(): string
    {
        return self::ID;
    }

    public function isNonHuman(): bool
    {
        return true;
    }

    public function canExecute(int $initiatorUserId, int $initiatorAuthVersion): bool
    {
        $user = User::query()->whereKey($initiatorUserId)->first();

        return $user instanceof User
            && $user->isActive()
            && (int) $user->auth_version === $initiatorAuthVersion;
    }

    public function forInitiator(int $initiatorUserId, int $initiatorAuthVersion): ?NoticePublicationExecutionContext
    {
        return $this->canExecute($initiatorUserId, $initiatorAuthVersion) ? $this : null;
    }
}
