<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Contracts;

/**
 * Live read re-authorization for a stored subscription execution. Both the
 * inbox (Engagement) and the execution detail endpoint ask this seam so a
 * revoked or paused subscription can never serve a stale result.
 */
interface ReportSubscriptionAccessChecker
{
    public function canOpen(int $executionId, int $userId): bool;
}
