<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Services;

use App\Modules\Reporting\Contracts\ReportSubscriptionNotifier;

/**
 * Fallback used when Engagement is not bound, for example in isolated module
 * tests. It deliberately delivers nothing instead of pretending success.
 */
final class NullReportSubscriptionNotifier implements ReportSubscriptionNotifier
{
    public function notifyReady(int $recipientUserId, int $executionId): int
    {
        return 0;
    }
}
