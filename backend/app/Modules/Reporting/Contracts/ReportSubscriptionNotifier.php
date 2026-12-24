<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Contracts;

/**
 * Reporting-owned outbound seam invoked after a subscription execution
 * commits. The implementation is Engagement's adapter; Reporting never
 * imports Engagement classes. Only the execution identifier crosses.
 */
interface ReportSubscriptionNotifier
{
    /**
     * @return int Notification identifier, or 0 when nothing was delivered.
     */
    public function notifyReady(int $recipientUserId, int $executionId): int;
}
