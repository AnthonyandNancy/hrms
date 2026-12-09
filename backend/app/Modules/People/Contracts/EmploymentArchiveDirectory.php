<?php

declare(strict_types=1);

namespace App\Modules\People\Contracts;

/**
 * Append-only archive intervals owned by People. A row is opened when an
 * employment is archived and closed when it is restored; history is never
 * deleted, so a past `as_of` can still observe that the employment was
 * archived on that day.
 */
interface EmploymentArchiveDirectory
{
    /**
     * Open an archived interval starting on the given company business date.
     * Calling it for an already-open interval is a no-op.
     */
    public function open(int $employmentId, string $businessDate, int $actorUserId, string $reason): void;

    /**
     * Close the currently open interval. Returns false when the employment was
     * not archived, so callers never invent a closing boundary.
     */
    public function close(int $employmentId, string $businessDate, int $actorUserId, string $reason): bool;

    /** True when an archived interval covers the given company business date. */
    public function isArchivedOn(int $employmentId, string $businessDate): bool;

    /**
     * Drop derived archive facts before a demo reseed. Intervals are rebuilt
     * from the employment archive flag, so the flag is cleared as well.
     * Returns the number of deleted intervals.
     */
    public function resetDerivedFacts(): int;
}
