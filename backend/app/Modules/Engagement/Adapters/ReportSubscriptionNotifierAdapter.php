<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Adapters;

use App\Modules\Engagement\Services\NotificationService;
use App\Modules\Reporting\Contracts\ReportSubscriptionNotifier;

/**
 * Engagement adapter for Reporting's outbound subscription seam. Only the
 * execution identifier crosses the boundary; the inbox carries no rows.
 */
final class ReportSubscriptionNotifierAdapter implements ReportSubscriptionNotifier
{
    public function __construct(private readonly NotificationService $notifications) {}

    public function notifyReady(int $recipientUserId, int $executionId): int
    {
        $ids = $this->notifications->notify(
            [$recipientUserId],
            'REPORT_READY',
            ['execution_id' => $executionId],
            'report-subscription-execution:'.$executionId,
        );

        return (int) ($ids[0] ?? 0);
    }
}
