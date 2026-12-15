<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\People\Contracts\DepartmentMembershipPort;
use App\Modules\People\Models\Assignment;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;

final class DepartmentMembershipService implements DepartmentMembershipPort
{
    public function __construct(
        private readonly Clock $clock,
        private readonly AuditRecorder $audit,
    ) {}

    public function removeMember(int $orgUnitId, int $employmentId, string $effectiveFrom, ?int $actorUserId): array
    {
        return DB::transaction(function () use ($orgUnitId, $employmentId, $effectiveFrom, $actorUserId): array {
            $current = Assignment::query()
                ->where('employment_id', $employmentId)
                ->where('org_unit_id', $orgUnitId)
                ->where('is_primary', true)
                ->where('valid_from', '<=', $effectiveFrom)
                ->where('valid_to', '>', $effectiveFrom)
                ->orderByDesc('valid_from')
                ->lockForUpdate()
                ->first();

            if ($current === null) {
                $firstAssignment = Assignment::query()
                    ->where('employment_id', $employmentId)
                    ->where('org_unit_id', $orgUnitId)
                    ->where('is_primary', true)
                    ->orderBy('valid_from')
                    ->lockForUpdate()
                    ->first();

                if ($firstAssignment !== null
                    && BusinessDate::from($effectiveFrom)->isBefore(BusinessDate::from((string) $firstAssignment->valid_from))) {
                    throw new ValidationException(['effective_from' => ['The effective date must be after the current assignment start.']]);
                }

                throw new NotFoundOrForbiddenException;
            }

            $effectiveDate = BusinessDate::from($effectiveFrom);
            if (! $effectiveDate->isAfter(BusinessDate::from((string) $current->valid_from))) {
                throw new ValidationException(['effective_from' => ['The effective date must be after the current assignment start.']]);
            }

            // Effective-dated removal: the historical row keeps its validity and
            // the member simply stops having a live assignment here. Deleting the
            // row would rewrite history and break as-of reporting.
            $current->forceFill(['valid_to' => $effectiveFrom])->save();

            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'people.department.member_removed',
                aggregateType: 'org_unit',
                aggregateId: $orgUnitId,
                before: ['assignment_valid_to' => (string) $current->getOriginal('valid_to')],
                after: ['employment_id' => $employmentId, 'valid_to' => $effectiveFrom],
            );

            return [
                'employment_id' => $employmentId,
                'assignment_id' => (int) $current->id,
                'effective_from' => $effectiveFrom,
            ];
        });
    }

    public function moveMember(int $targetOrgUnitId, int $employmentId, string $effectiveFrom, ?int $actorUserId): array
    {
        return DB::transaction(function () use ($targetOrgUnitId, $employmentId, $effectiveFrom, $actorUserId): array {
            $current = Assignment::query()
                ->where('employment_id', $employmentId)
                ->where('is_primary', true)
                ->where('valid_from', '<=', $effectiveFrom)
                ->where('valid_to', '>', $effectiveFrom)
                ->orderByDesc('valid_from')
                ->lockForUpdate()
                ->first();

            if ($current === null) {
                $firstAssignment = Assignment::query()
                    ->where('employment_id', $employmentId)
                    ->where('is_primary', true)
                    ->orderBy('valid_from')
                    ->lockForUpdate()
                    ->first();

                if ($firstAssignment !== null
                    && BusinessDate::from($effectiveFrom)->isBefore(BusinessDate::from((string) $firstAssignment->valid_from))) {
                    throw new ValidationException(['effective_from' => ['The effective date must be after the current assignment start.']]);
                }

                throw new NotFoundOrForbiddenException;
            }

            $effectiveDate = BusinessDate::from($effectiveFrom);
            if (! $effectiveDate->isAfter(BusinessDate::from((string) $current->valid_from))) {
                throw new ValidationException(['effective_from' => ['The effective date must be after the current assignment start.']]);
            }

            if ((int) $current->org_unit_id === $targetOrgUnitId) {
                throw new ConflictException('The employee is already a member of the target department.', ['reason' => 'ALREADY_IN_DEPARTMENT']);
            }

            $originalValidTo = (string) $current->valid_to;
            $current->forceFill(['valid_to' => $effectiveFrom])->save();

            /** @var Assignment $next */
            $next = Assignment::query()->create([
                'employment_id' => $employmentId,
                'org_unit_id' => $targetOrgUnitId,
                'position_id' => $current->position_id,
                'manager_assignment_id' => null,
                'assignment_type' => 'PRIMARY',
                'is_primary' => true,
                'valid_from' => $effectiveFrom,
                'valid_to' => $originalValidTo,
                'recorded_at' => $this->clock->now(),
                'source_type' => 'API',
            ]);

            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'people.department.member_moved',
                aggregateType: 'assignment',
                aggregateId: $next->id,
                before: ['org_unit_id' => (int) $current->org_unit_id],
                after: ['org_unit_id' => $targetOrgUnitId, 'effective_from' => $effectiveFrom],
            );

            return [
                'assignment_id' => (int) $next->id,
                'employment_id' => $employmentId,
                'org_unit_id' => $targetOrgUnitId,
                'valid_from' => $effectiveFrom,
            ];
        });
    }
}
