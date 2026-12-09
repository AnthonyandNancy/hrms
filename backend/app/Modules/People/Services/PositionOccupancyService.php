<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\People\Contracts\PositionOccupancyDirectory;
use Illuminate\Support\Facades\DB;

final class PositionOccupancyService implements PositionOccupancyDirectory
{
    public function occupancy(array $positionIds, string $on): array
    {
        if ($positionIds === []) {
            return [];
        }

        return DB::table('assignments')
            ->whereIn('position_id', $positionIds)
            ->whereExists(fn ($query) => $query->select(DB::raw(1))
                ->from('employments')
                ->whereColumn('employments.id', 'assignments.employment_id')
                ->where('employments.valid_from', '<=', $on)
                ->where('employments.valid_to', '>', $on)
                ->whereNotExists(fn ($archive) => $archive->selectRaw('1')
                    ->from('employment_archive_periods as archive_periods')
                    ->whereColumn('archive_periods.employment_id', 'employments.id')
                    ->where('archive_periods.archived_from', '<=', $on)
                    ->where(fn ($inner) => $inner->whereNull('archive_periods.archived_to')
                        ->orWhere('archive_periods.archived_to', '>', $on))))
            ->where('valid_from', '<=', $on)
            ->where('valid_to', '>', $on)
            ->groupBy('position_id')
            ->pluck(DB::raw('count(distinct employment_id)'), 'position_id')
            ->mapWithKeys(static fn (mixed $count, mixed $id): array => [(int) $id => (int) $count])
            ->all();
    }
}
