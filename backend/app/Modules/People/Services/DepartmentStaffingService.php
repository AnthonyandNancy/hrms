<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\People\Contracts\DepartmentStaffingDirectory;
use Illuminate\Support\Facades\DB;

final class DepartmentStaffingService implements DepartmentStaffingDirectory
{
    public function activeHeadcount(array $orgUnitIds, string $on): array
    {
        if ($orgUnitIds === []) {
            return [];
        }

        return DB::table('assignments')
            ->whereIn('org_unit_id', $orgUnitIds)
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
            ->groupBy('org_unit_id')
            ->pluck(DB::raw('count(distinct employment_id)'), 'org_unit_id')
            ->mapWithKeys(static fn (mixed $count, mixed $id): array => [(int) $id => (int) $count])
            ->all();
    }

    public function members(int $orgUnitId, string $on): array
    {
        return DB::table('assignments')
            ->where('org_unit_id', $orgUnitId)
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
            ->orderBy('employment_id')
            ->orderByDesc('is_primary')
            ->orderBy('id')
            ->get()
            ->unique('employment_id')
            ->values()
            ->map(static fn (object $row): array => [
                'employment_id' => (int) $row->employment_id,
                'assignment_id' => (int) $row->id,
                'assignment_type' => (string) $row->assignment_type,
                'is_primary' => (bool) $row->is_primary,
                'valid_from' => (string) $row->valid_from,
                'valid_to' => (string) $row->valid_to,
            ])
            ->all();
    }
}
