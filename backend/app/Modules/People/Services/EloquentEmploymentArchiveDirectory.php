<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\People\Contracts\EmploymentArchiveDirectory;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentArchivePeriod;
use App\Shared\Time\Clock;

final class EloquentEmploymentArchiveDirectory implements EmploymentArchiveDirectory
{
    public function __construct(private readonly Clock $clock) {}

    public function open(int $employmentId, string $businessDate, int $actorUserId, string $reason): void
    {
        $alreadyOpen = EmploymentArchivePeriod::query()
            ->where('employment_id', $employmentId)
            ->whereNull('archived_to')
            ->lockForUpdate()
            ->exists();

        if ($alreadyOpen) {
            return;
        }

        $sameDay = EmploymentArchivePeriod::query()
            ->where('employment_id', $employmentId)
            ->where('archived_from', $businessDate)
            ->lockForUpdate()
            ->first();

        if ($sameDay !== null) {
            $sameDay->forceFill([
                'archived_to' => null,
                'restored_by' => null,
                'restore_reason' => null,
                'archived_by' => $actorUserId,
                'archive_reason' => $reason,
                'recorded_at' => $this->clock->now(),
            ])->save();

            return;
        }

        EmploymentArchivePeriod::query()->create([
            'employment_id' => $employmentId,
            'archived_from' => $businessDate,
            'archived_to' => null,
            'archived_by' => $actorUserId,
            'archive_reason' => $reason,
            'recorded_at' => $this->clock->now(),
        ]);
    }

    public function close(int $employmentId, string $businessDate, int $actorUserId, string $reason): bool
    {
        $period = EmploymentArchivePeriod::query()
            ->where('employment_id', $employmentId)
            ->whereNull('archived_to')
            ->lockForUpdate()
            ->first();

        if ($period === null) {
            return false;
        }

        $period->forceFill([
            'archived_to' => $businessDate,
            'restored_by' => $actorUserId,
            'restore_reason' => $reason,
        ])->save();

        return true;
    }

    public function isArchivedOn(int $employmentId, string $businessDate): bool
    {
        return EmploymentArchivePeriod::query()
            ->where('employment_id', $employmentId)
            ->where('archived_from', '<=', $businessDate)
            ->where(function ($query) use ($businessDate): void {
                $query->whereNull('archived_to')->orWhere('archived_to', '>', $businessDate);
            })
            ->exists();
    }

    public function resetDerivedFacts(): int
    {
        $deleted = EmploymentArchivePeriod::query()->delete();

        Employment::query()->update([
            'archived_at' => null,
            'archived_by' => null,
            'archive_reason' => null,
        ]);

        return $deleted;
    }
}
