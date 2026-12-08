<?php

declare(strict_types=1);

namespace App\Modules\People\Contracts;

/**
 * Point-in-time workforce projection for Reporting. Reporting consumes only
 * this contract and never imports People models or tables.
 *
 * Each employment occurs once, using its primary (then lowest-id) valid
 * assignment on the requested date. Other valid organizational assignments
 * remain available to staffing and occupancy through their owning Contracts.
 * Current archived employments are excluded even for an earlier as-of date;
 * archive metadata is not an immutable historical visibility interval.
 * Valid non-ACTIVE statuses remain visible.
 */
interface WorkforceReportingDirectory
{
    /**
     * @return list<WorkforceReportingRow>
     */
    public function rows(string $on): array;
}
