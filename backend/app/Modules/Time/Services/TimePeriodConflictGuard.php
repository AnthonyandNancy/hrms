<?php

declare(strict_types=1);

namespace App\Modules\Time\Services;

use App\Modules\Time\Models\AttendanceDay;
use App\Modules\Time\Models\BusinessTripRecord;
use App\Modules\Time\Models\LeaveRequestProjection;
use App\Modules\Time\Models\OvertimeRequest;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/** Time-owned conflicts; write callers hold the company month mutexes first. */
final class TimePeriodConflictGuard
{
    /**
     * @return list<array{code: string, severity: string, message: string}>
     */
    public function travelConflicts(
        int $employmentId,
        string $fromDate,
        string $toDate,
        ?int $excludeTravelId = null,
        bool $currentRead = false,
    ): array {
        $conflicts = [];
        $travel = BusinessTripRecord::query()
            ->where('employment_id', $employmentId)
            ->whereIn('status', ['PENDING_APPROVAL', 'APPROVED'])
            ->where('from_date', '<=', $toDate)
            ->where('to_date', '>=', $fromDate);

        if ($excludeTravelId !== null) {
            $travel->whereKeyNot($excludeTravelId);
        }

        if ($this->hasConflict($travel, $currentRead)) {
            $conflicts[] = [
                'code' => 'TRAVEL_OVERLAP',
                'severity' => 'BLOCKING',
                'message' => 'An active travel request overlaps this period.',
            ];
        }

        if ($this->hasConflict(LeaveRequestProjection::query()
            ->where('employment_id', $employmentId)
            ->whereIn('state', ['SUBMITTED', 'APPROVED', 'CONSUMED'])
            ->where('from_date', '<=', $toDate)
            ->where('to_date', '>=', $fromDate), $currentRead)) {
            $conflicts[] = [
                'code' => 'TRAVEL_LEAVE_CONFLICT',
                'severity' => 'BLOCKING',
                'message' => 'Travel overlaps a leave request; resolve the conflict before applying.',
            ];
        }

        if ($this->hasConflict(OvertimeRequest::query()
            ->where('employment_id', $employmentId)
            ->whereIn('status', [OvertimeRequest::STATUS_APPROVED, OvertimeRequest::STATUS_CONFIRMED])
            ->whereBetween('business_date', [$fromDate, $toDate]), $currentRead)) {
            $conflicts[] = [
                'code' => 'TRAVEL_OVERTIME_CONFLICT',
                'severity' => 'BLOCKING',
                'message' => 'Travel overlaps approved overtime; resolve the conflict before applying.',
            ];
        }

        if ($this->hasConflict(AttendanceDay::query()
            ->where('employment_id', $employmentId)
            ->whereBetween('business_date', [$fromDate, $toDate])
            ->where('worked_minutes', '>', 0), $currentRead)) {
            $conflicts[] = [
                'code' => 'TRAVEL_ATTENDANCE_CONFLICT',
                'severity' => 'BLOCKING',
                'message' => 'Travel overlaps recorded attendance; travel credit cannot double-count work.',
            ];
        }

        return $conflicts;
    }

    /**
     * @return list<array{code: string, severity: string, message: string}>
     */
    public function activeTravelConflicts(
        int $employmentId,
        string $fromDate,
        string $toDate,
        bool $currentRead = false,
    ): array {
        $travel = BusinessTripRecord::query()
            ->where('employment_id', $employmentId)
            ->whereIn('status', ['PENDING_APPROVAL', 'APPROVED'])
            ->where('from_date', '<=', $toDate)
            ->where('to_date', '>=', $fromDate);

        return $this->hasConflict($travel, $currentRead) ? [[
            'code' => 'ACTIVE_TRAVEL_CONFLICT',
            'severity' => 'BLOCKING',
            'message' => 'An active travel request overlaps this period.',
        ]] : [];
    }

    /**
     * @template TModel of Model
     *
     * @param  Builder<TModel>  $query
     */
    private function hasConflict(Builder $query, bool $currentRead): bool
    {
        if ($currentRead) {
            $query->lockForUpdate();
        }

        return $query->orderBy('id')->first(['id']) !== null;
    }
}
