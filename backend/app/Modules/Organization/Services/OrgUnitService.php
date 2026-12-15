<?php

declare(strict_types=1);

namespace App\Modules\Organization\Services;

use App\Modules\Organization\Models\OrgUnit;
use App\Modules\Organization\Models\OrgUnitClosure;
use App\Modules\People\Contracts\OrgAssignmentImpactDirectory;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Observability\OutboxRecorder;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use App\Shared\Time\DateRange;
use Illuminate\Support\Facades\DB;

/**
 * The single Organization writer for `org_units` and its versioned closure.
 *
 * `open()` creates the stable unit identity; `revise()` changes non-temporal
 * facts; `move()` only ends and appends closure paths. Department endpoints are
 * the only HTTP create/update surface.
 */
final class OrgUnitService
{
    public function __construct(
        private readonly Clock $clock,
        private readonly CompanyBusinessDate $businessDates,
        private readonly AuditRecorder $audit,
        private readonly OutboxRecorder $outbox,
        private readonly OrgAssignmentImpactDirectory $assignmentImpact,
        private readonly PeopleDirectory $people,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     */
    public function open(array $input, ?int $actorUserId): OrgUnit
    {
        return DB::transaction(function () use ($input, $actorUserId): OrgUnit {
            $parentId = (int) ($input['parent_id'] ?? 0) ?: null;
            $code = trim((string) $input['code']);

            if (OrgUnit::query()->where('code', $code)->exists()) {
                throw new ConflictException(
                    'Organization unit code must be unique within the company.',
                    ['reason' => 'ORG_UNIT_CODE_DUPLICATE'],
                );
            }

            $now = $this->clock->now();
            $validFrom = (string) ($input['valid_from'] ?? $this->businessDates->today()->value());
            $validTo = (string) ($input['valid_to'] ?? BusinessDate::OPEN_END);
            $range = new DateRange($validFrom, $validTo);
            $managerEmploymentId = isset($input['manager_employment_id'])
                ? (int) $input['manager_employment_id']
                : null;

            if ($parentId !== null) {
                $parent = OrgUnit::query()
                    ->whereKey($parentId)
                    ->where('status', 'ACTIVE')
                    ->where('valid_from', '<=', $range->validFrom()->value())
                    ->where('valid_to', '>', $range->validFrom()->value())
                    ->first();

                if ($parent === null) {
                    throw new ValidationException(['parent_id' => ['The parent organization is not active on the effective date.']]);
                }
            }

            $this->assertManager($managerEmploymentId, $range->validFrom()->value());

            $unit = new OrgUnit;
            $unit->forceFill([
                'manager_employment_id' => $managerEmploymentId,
                'parent_id' => $parentId,
                'code' => $code,
                'name' => trim((string) $input['name']),
                'type' => (string) $input['type'],
                'status' => (string) ($input['status'] ?? 'ACTIVE'),
                'valid_from' => $range->validFrom()->value(),
                'valid_to' => $range->validTo()->value(),
                'recorded_at' => $now,
                'source_type' => 'API',
            ])->save();

            $this->appendClosure($unit, $range, $now);

            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'org.unit.created',
                aggregateType: 'org_unit',
                aggregateId: $unit->id,
                after: [
                    'code' => (string) $unit->code,
                    'parent_id' => $parentId,
                    'manager_employment_id' => $managerEmploymentId,
                    'valid_from' => (string) $unit->valid_from,
                ],
            );

            $this->outbox->record(
                eventType: 'organization.unit.changed.v1',
                aggregateType: 'org_unit',
                aggregateId: (string) $unit->id,
                aggregateVersion: 1,
                payload: [
                    'org_unit_id' => (int) $unit->id,
                    'valid_from' => (string) $unit->valid_from,
                ],
            );

            return $unit;
        });
    }

    /**
     * Revise basic department facts. Temporal validity and parent changes are
     * deliberately not rewritten here: the closure is the effective-dated
     * hierarchy fact and a parent change must go through move().
     *
     * @param  array<string, mixed>  $input
     */
    public function revise(int $orgUnitId, array $input, ?int $actorUserId): OrgUnit
    {
        return DB::transaction(function () use ($orgUnitId, $input, $actorUserId): OrgUnit {
            /** @var OrgUnit|null $unit */
            $unit = OrgUnit::query()
                ->whereKey($orgUnitId)
                ->lockForUpdate()
                ->first();

            if ($unit === null) {
                throw new NotFoundOrForbiddenException;
            }

            $before = [
                'code' => (string) $unit->code,
                'name' => (string) $unit->name,
                'type' => (string) $unit->type,
                'status' => (string) $unit->status,
                'manager_employment_id' => $unit->getAttribute('manager_employment_id') !== null
                    ? (int) $unit->getAttribute('manager_employment_id')
                    : null,
            ];

            $requestedValidFrom = array_key_exists('valid_from', $input)
                ? (string) $input['valid_from']
                : (string) $unit->valid_from;
            $requestedValidTo = array_key_exists('valid_to', $input)
                ? (string) ($input['valid_to'] ?? BusinessDate::OPEN_END)
                : (string) $unit->valid_to;

            if ($requestedValidFrom !== (string) $unit->valid_from || $requestedValidTo !== (string) $unit->valid_to) {
                throw new ValidationException([
                    'valid_from' => ['The department validity window is immutable after creation; move the department instead.'],
                ]);
            }

            if (array_key_exists('code', $input)) {
                $code = trim((string) $input['code']);

                if (OrgUnit::query()->where('code', $code)->whereKeyNot($orgUnitId)->exists()) {
                    throw new ConflictException(
                        'Organization unit code must be unique within the company.',
                        ['reason' => 'ORG_UNIT_CODE_DUPLICATE'],
                    );
                }
            }

            $managerEmploymentId = $unit->getAttribute('manager_employment_id') !== null
                ? (int) $unit->getAttribute('manager_employment_id')
                : null;

            if (array_key_exists('manager_employment_id', $input)) {
                $managerEmploymentId = $input['manager_employment_id'] !== null
                    ? (int) $input['manager_employment_id']
                    : null;
                $this->assertManager($managerEmploymentId, $this->managerValidationDate($unit));
            }

            $changes = ['manager_employment_id' => $managerEmploymentId];

            foreach (['code', 'name', 'type', 'status'] as $field) {
                if (array_key_exists($field, $input)) {
                    $changes[$field] = is_string($input[$field]) ? trim($input[$field]) : $input[$field];
                }
            }

            $unit->forceFill($changes)->save();

            $after = [
                'code' => (string) $unit->code,
                'name' => (string) $unit->name,
                'type' => (string) $unit->type,
                'status' => (string) $unit->status,
                'manager_employment_id' => $managerEmploymentId,
            ];

            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'org.unit.updated',
                aggregateType: 'org_unit',
                aggregateId: (int) $unit->id,
                before: $before,
                after: $after,
            );

            return $unit->refresh();
        });
    }

    /**
     * A move ends the current closure paths at effective_from and appends new
     * paths. org_units.id stays stable so assignments and external references
     * never churn; the hierarchy fact lives in the versioned closure.
     *
     * @param  array<string, mixed>  $input
     * @return array{org_unit: OrgUnit, moved: bool, old_id: int}
     */
    public function move(int $orgUnitId, array $input, ?int $actorUserId): array
    {
        return DB::transaction(function () use ($orgUnitId, $input, $actorUserId): array {
            $effectiveFrom = BusinessDate::from((string) $input['effective_from']);
            $newParentId = (int) ($input['new_parent_id'] ?? 0) ?: null;

            /** @var OrgUnit|null $unit */
            $unit = OrgUnit::query()
                ->whereKey($orgUnitId)
                ->lockForUpdate()
                ->first();

            if ($unit === null) {
                throw new NotFoundOrForbiddenException;
            }

            $currentFrom = BusinessDate::from((string) $unit->valid_from);
            $currentTo = BusinessDate::from((string) $unit->valid_to);

            if (! $effectiveFrom->isAfter($currentFrom) || $effectiveFrom->compareTo($currentTo) >= 0) {
                throw new ValidationException(['effective_from' => ['The move must take effect inside the current organization validity window.']]);
            }

            if ($newParentId === $orgUnitId) {
                throw new ValidationException(
                    ['new_parent_id' => ['An organization cannot be its own parent.']],
                    'The move would create an organization cycle.',
                    ['reason' => 'ORG_CYCLE'],
                );
            }

            if ($newParentId !== null) {
                $parent = OrgUnit::query()
                    ->whereKey($newParentId)
                    ->where('valid_from', '<=', $effectiveFrom->value())
                    ->where('valid_to', '>', $effectiveFrom->value())
                    ->first();

                if ($parent === null) {
                    throw new ValidationException(['new_parent_id' => ['The new parent is not active on the effective date.']]);
                }

                if ($this->wouldCycle($orgUnitId, $newParentId, $effectiveFrom->value())) {
                    throw new ValidationException(
                        ['new_parent_id' => ['The move would create an organization cycle.']],
                        'The move would create an organization cycle.',
                        ['reason' => 'ORG_CYCLE'],
                    );
                }
            }

            $latestClosureFrom = OrgUnitClosure::query()
                ->where(function ($query) use ($unit): void {
                    $query->where('ancestor_id', $unit->id)->orWhere('descendant_id', $unit->id);
                })
                ->max('valid_from');

            if (is_string($latestClosureFrom)) {
                $latestClosureDate = BusinessDate::from($latestClosureFrom);
                $comparison = $effectiveFrom->compareTo($latestClosureDate);

                if ($comparison < 0) {
                    $this->throwClosureConflict((int) $unit->id);
                }

                if ($comparison === 0) {
                    throw new ValidationException(['effective_from' => ['A new organization move must start after the latest closure version.']]);
                }
            }

            $origParentId = $unit->parent_id !== null ? (int) $unit->parent_id : null;
            $now = $this->clock->now();
            $range = new DateRange($effectiveFrom->value(), $currentTo->value());

            // Validate all rows before ending historical paths or changing the
            // stable parent reference so conflicts leave the transaction clean.
            $candidateUnit = clone $unit;
            $candidateUnit->parent_id = $newParentId;
            $moveClosurePlan = $this->buildMoveClosureRows($unit, $candidateUnit, $range, $now);
            $plannedPathExists = false;
            if ($moveClosurePlan['rows'] !== []) {
                $plannedPathExists = OrgUnitClosure::query()
                    ->where('valid_from', $effectiveFrom->value())
                    ->where(function ($query) use ($moveClosurePlan): void {
                        foreach ($moveClosurePlan['rows'] as $row) {
                            $query->orWhere(function ($pathQuery) use ($row): void {
                                $pathQuery->where('ancestor_id', (int) $row['ancestor_id'])
                                    ->where('descendant_id', (int) $row['descendant_id']);
                            });
                        }
                    })
                    ->exists();
            }

            if ($plannedPathExists) {
                $this->throwClosureConflict((int) $unit->id);
            }

            // End only old external-ancestor paths for the moved subtree.
            // Internal subtree paths remain the same effective-dated facts.
            $pathsToEnd = DB::table('org_unit_closure')
                ->whereIn('descendant_id', $moveClosurePlan['descendant_ids'])
                ->where(function ($query) use ($moveClosurePlan, $unit): void {
                    $query->whereNotIn('ancestor_id', $moveClosurePlan['descendant_ids'])
                        ->orWhere(function ($query) use ($unit): void {
                            $query->where('ancestor_id', $unit->id)
                                ->where('descendant_id', $unit->id);
                        });
                })
                ->where('valid_from', '<=', $effectiveFrom->value())
                ->where('valid_to', '>', $effectiveFrom->value());

            if ((clone $pathsToEnd)->where('valid_from', $effectiveFrom->value())->exists()) {
                $this->throwClosureConflict((int) $unit->id);
            }

            $pathsToEnd->update(['valid_to' => $effectiveFrom->value(), 'superseded_at' => $now]);

            $unit->forceFill(['parent_id' => $newParentId])->save();

            if ($moveClosurePlan['rows'] !== []) {
                DB::table('org_unit_closure')->insert($moveClosurePlan['rows']);
            }

            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'org.unit.moved',
                aggregateType: 'org_unit',
                aggregateId: $unit->id,
                before: ['org_unit_id' => (int) $unit->id, 'parent_id' => $origParentId],
                after: ['org_unit_id' => (int) $unit->id, 'parent_id' => $newParentId, 'valid_from' => $effectiveFrom->value()],
            );

            $this->outbox->record(
                eventType: 'organization.unit.moved.v1',
                aggregateType: 'org_unit',
                aggregateId: (string) $unit->id,
                aggregateVersion: 2,
                payload: [
                    'org_unit_id' => (int) $unit->id,
                    'old_parent_id' => $origParentId,
                    'new_parent_id' => $newParentId,
                    'effective_from' => $effectiveFrom->value(),
                ],
            );

            return ['org_unit' => $unit->refresh(), 'moved' => true, 'old_id' => (int) $unit->id];
        });
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array{affected_employee_count: int, affected_manager_count: int, payroll_cost_center_count: int, cross_entity_warning: bool, cycle_refused: bool}
     */
    public function impact(int $orgUnitId, array $input, string $on): array
    {
        $unit = OrgUnit::query()->whereKey($orgUnitId)->first();

        if ($unit === null) {
            throw new NotFoundOrForbiddenException;
        }

        $newParentId = (int) ($input['new_parent_id'] ?? 0) ?: null;

        if ($newParentId !== null && ! OrgUnit::query()->whereKey($newParentId)->exists()) {
            throw new NotFoundOrForbiddenException;
        }

        $descendantIds = OrgUnitClosure::query()
            ->where('ancestor_id', $orgUnitId)
            ->where('valid_from', '<=', $on)
            ->where('valid_to', '>', $on)
            ->pluck('descendant_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();

        $impact = $this->assignmentImpact->impactCounts(
            $descendantIds !== [] ? $descendantIds : [$orgUnitId],
            $on,
        );

        return [
            'affected_employee_count' => $impact->employeeCount,
            'affected_manager_count' => $impact->managerCount,
            'payroll_cost_center_count' => 0,
            'cross_entity_warning' => false,
            'cycle_refused' => $this->wouldCycle($orgUnitId, $newParentId, $on),
        ];
    }

    /**
     * Shared preflight used by both impact preview and move confirmation.
     */
    public function wouldCycle(int $orgUnitId, ?int $newParentId, string $on): bool
    {
        if ($newParentId === null) {
            return false;
        }

        if ($newParentId === $orgUnitId) {
            return true;
        }

        return in_array($orgUnitId, $this->ancestorIds($newParentId, $on), true);
    }

    private function assertManager(?int $managerEmploymentId, string $on): void
    {
        if ($managerEmploymentId === null) {
            return;
        }

        if ($this->people->employmentSnapshot($managerEmploymentId, $on) === null) {
            throw new ValidationException([
                'manager_employment_id' => ['The manager employment must be active on the effective date.'],
            ]);
        }
    }

    private function managerValidationDate(OrgUnit $unit): string
    {
        $today = $this->businessDates->today()->value();
        $from = (string) $unit->valid_from;
        $to = (string) $unit->valid_to;

        if ($today < $from) {
            return $from;
        }

        if ($today >= $to) {
            return $from;
        }

        return $today;
    }

    private function appendClosure(OrgUnit $unit, DateRange $range, \Carbon\CarbonImmutable $now): void
    {
        DB::table('org_unit_closure')->insert($this->buildClosureRows($unit, $range, $now));
    }

    /**
     * @return array{descendant_ids: list<int>, rows: list<array<string, mixed>>}
     */
    private function buildMoveClosureRows(OrgUnit $unit, OrgUnit $candidateUnit, DateRange $range, \Carbon\CarbonImmutable $now): array
    {
        $rootId = (int) $unit->id;
        $validFrom = $range->validFrom()->value();
        $targetId = $candidateUnit->parent_id !== null ? (int) $candidateUnit->parent_id : null;
        $sourceAncestorIds = [];
        $sourceAncestorId = $unit->parent_id !== null ? (int) $unit->parent_id : null;
        $visitedSourceAncestorIds = [];

        while ($sourceAncestorId !== null) {
            if (isset($visitedSourceAncestorIds[$sourceAncestorId])) {
                $this->throwClosureConflict($sourceAncestorId);
            }

            $visitedSourceAncestorIds[$sourceAncestorId] = true;
            $sourceAncestorIds[] = $sourceAncestorId;
            $sourceAncestorId = OrgUnit::query()->whereKey($sourceAncestorId)->value('parent_id');
            $sourceAncestorId = $sourceAncestorId !== null ? (int) $sourceAncestorId : null;
        }

        $rootPaths = OrgUnitClosure::query()
            ->where('ancestor_id', $rootId)
            ->where('valid_from', '<=', $validFrom)
            ->where('valid_to', '>', $validFrom)
            ->get();
        $depthByDescendant = [];

        foreach ($rootPaths as $path) {
            $descendantId = (int) $path->descendant_id;
            $depth = (int) $path->depth;

            if (isset($depthByDescendant[$descendantId]) && $depthByDescendant[$descendantId] !== $depth) {
                $this->throwClosureConflict($rootId);
            }

            $depthByDescendant[$descendantId] = $depth;
        }

        if (($depthByDescendant[$rootId] ?? null) !== 0) {
            $this->throwClosureConflict($rootId);
        }

        $targetPaths = $targetId !== null
            ? OrgUnitClosure::query()
                ->where('descendant_id', $targetId)
                ->where('valid_from', '<=', $validFrom)
                ->where('valid_to', '>', $validFrom)
                ->get()
            : collect();
        $targetAncestorIds = $targetPaths
            ->pluck('ancestor_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->unique()
            ->values()
            ->all();
        $relevantDescendantIds = array_values(array_unique([
            ...array_map('intval', array_keys($depthByDescendant)),
            ...$sourceAncestorIds,
            ...$targetAncestorIds,
        ]));
        $activePaths = OrgUnitClosure::query()
            ->whereIn('descendant_id', $relevantDescendantIds)
            ->where('valid_from', '<=', $validFrom)
            ->where('valid_to', '>', $validFrom)
            ->get();
        $pathsByDescendant = [];
        $parentByDescendant = [];

        foreach ($activePaths as $path) {
            $ancestorId = (int) $path->ancestor_id;
            $descendantId = (int) $path->descendant_id;
            $depth = (int) $path->depth;
            $pathsByDescendant[$descendantId][] = $path;

            if ($depth === 1) {
                if (isset($parentByDescendant[$descendantId]) && $parentByDescendant[$descendantId] !== $ancestorId) {
                    $this->throwClosureConflict($ancestorId);
                }

                $parentByDescendant[$descendantId] = $ancestorId;
            }
        }

        $activeUnits = OrgUnit::query()
            ->where('valid_from', '<=', $validFrom)
            ->where('valid_to', '>', $validFrom)
            ->get();
        $unitsById = [];
        $childrenByParent = [];

        foreach ($activeUnits as $activeUnit) {
            $activeUnitId = (int) $activeUnit->id;
            $unitsById[$activeUnitId] = $activeUnit;

            if ($activeUnit->parent_id !== null) {
                $childrenByParent[(int) $activeUnit->parent_id][] = $activeUnitId;
            }
        }

        $descendantIds = array_map('intval', array_keys($depthByDescendant));
        $closureSubtreeIds = $descendantIds;
        sort($closureSubtreeIds, SORT_NUMERIC);
        $stableSubtree = [$rootId => true];
        $pending = [$rootId];

        for ($index = 0; isset($pending[$index]); $index++) {
            $parentId = $pending[$index];

            foreach ($childrenByParent[$parentId] ?? [] as $childId) {
                if (isset($stableSubtree[$childId])) {
                    $this->throwClosureConflict($childId);
                }

                $stableSubtree[$childId] = true;
                $pending[] = $childId;
            }
        }

        $stableSubtreeIds = array_map('intval', array_keys($stableSubtree));
        sort($stableSubtreeIds, SORT_NUMERIC);

        if ($closureSubtreeIds !== $stableSubtreeIds) {
            $this->throwClosureConflict($rootId);
        }

        foreach ($descendantIds as $descendantId) {
            $descendantUnit = $unitsById[$descendantId] ?? null;

            if ($descendantUnit === null) {
                $this->throwClosureConflict($descendantId);
            }

            $expectedAncestorDepths = $this->assertStableParentChainMatchesClosure(
                $descendantId,
                $unitsById,
                $parentByDescendant,
            );

            if ($descendantId !== $rootId && ! array_key_exists($rootId, $expectedAncestorDepths)) {
                $this->throwClosureConflict($descendantId);
            }

            $supportedTo = min($range->validTo()->value(), (string) $descendantUnit->valid_to);

            if ($supportedTo <= $validFrom) {
                $this->throwClosureConflict($descendantId);
            }

            foreach (array_keys($expectedAncestorDepths) as $ancestorId) {
                if (! isset($unitsById[$ancestorId]) || (string) $unitsById[$ancestorId]->valid_to < $supportedTo) {
                    $this->throwClosureConflict($ancestorId);
                }
            }

            $this->assertClosureNodePaths(
                $descendantId,
                $expectedAncestorDepths,
                $pathsByDescendant[$descendantId] ?? [],
                $supportedTo,
            );
        }

        $targetAncestorIds = [];
        if ($candidateUnit->parent_id !== null) {
            $targetId = (int) $candidateUnit->parent_id;

            if (isset($depthByDescendant[$targetId])) {
                $this->throwClosureConflict($targetId);
            }

            if (! isset($unitsById[$targetId])) {
                $this->throwClosureConflict($targetId);
            }

            $targetAncestorDepths = $this->assertStableParentChainMatchesClosure(
                $targetId,
                $unitsById,
                $parentByDescendant,
            );
            $targetAncestorIds = array_map('intval', array_keys($targetAncestorDepths));

            foreach ($targetAncestorIds as $ancestorId) {
                if ((string) $unitsById[$ancestorId]->valid_to < $range->validTo()->value()) {
                    $this->throwClosureConflict($ancestorId);
                }
            }

            $this->assertClosureNodePaths(
                $targetId,
                $targetAncestorDepths,
                $pathsByDescendant[$targetId] ?? [],
                $range->validTo()->value(),
            );
        }

        $futurePaths = OrgUnitClosure::query()
            ->where('valid_from', '>', $validFrom)
            ->where(function ($query) use ($descendantIds, $targetAncestorIds): void {
                $query->whereIn('ancestor_id', $descendantIds)
                    ->orWhereIn('descendant_id', $descendantIds);

                if ($targetAncestorIds !== []) {
                    $query->orWhereIn('descendant_id', $targetAncestorIds);
                }
            })
            ->exists();

        if ($futurePaths) {
            $this->throwClosureConflict($rootId);
        }

        $rootRows = $this->buildClosureRows($candidateUnit, $range, $now);
        $rowsByPath = [];

        foreach ($rootRows as $rootRow) {
            $ancestorId = (int) $rootRow['ancestor_id'];

            if ($ancestorId === $rootId) {
                $rowsByPath[$rootId.':'.$rootId] = $rootRow;

                continue;
            }

            foreach ($depthByDescendant as $descendantId => $internalDepth) {
                $row = $rootRow;
                $row['descendant_id'] = $descendantId;
                $row['depth'] = (int) $rootRow['depth'] + $internalDepth;
                $row['valid_to'] = min((string) $rootRow['valid_to'], (string) $unitsById[$descendantId]->valid_to);
                $pathKey = $ancestorId.':'.$descendantId;

                if (isset($rowsByPath[$pathKey])) {
                    $existing = $rowsByPath[$pathKey];

                    if (
                        $existing['depth'] !== $row['depth']
                        || $existing['valid_from'] !== $row['valid_from']
                        || $existing['valid_to'] !== $row['valid_to']
                    ) {
                        $this->throwClosureConflict($ancestorId);
                    }

                    continue;
                }

                $rowsByPath[$pathKey] = $row;
            }
        }

        return [
            'descendant_ids' => $descendantIds,
            'rows' => array_values($rowsByPath),
        ];
    }

    /**
     * @param  array<int, OrgUnit>  $unitsById
     * @param  array<int, int>  $parentByDescendant
     * @return array<int, int>
     */
    private function assertStableParentChainMatchesClosure(int $unitId, array $unitsById, array $parentByDescendant): array
    {
        $stableDepths = [];
        $currentId = $unitId;
        $depth = 0;

        while (true) {
            if (isset($stableDepths[$currentId])) {
                $this->throwClosureConflict($currentId);
            }

            $currentUnit = $unitsById[$currentId] ?? null;

            if ($currentUnit === null) {
                $this->throwClosureConflict($currentId);
            }

            $stableDepths[$currentId] = $depth++;
            $parentId = $currentUnit->parent_id !== null ? (int) $currentUnit->parent_id : null;

            if ($parentId === null) {
                break;
            }

            $currentId = $parentId;
        }

        $closureDepths = [];
        $currentId = $unitId;
        $depth = 0;

        while (true) {
            if (isset($closureDepths[$currentId])) {
                $this->throwClosureConflict($currentId);
            }

            if (! isset($unitsById[$currentId])) {
                $this->throwClosureConflict($currentId);
            }

            $closureDepths[$currentId] = $depth++;
            $parentId = $parentByDescendant[$currentId] ?? null;

            if ($parentId === null) {
                break;
            }

            $currentId = $parentId;
        }

        if ($stableDepths !== $closureDepths) {
            $this->throwClosureConflict($unitId);
        }

        return $closureDepths;
    }

    /**
     * @param  array<int, int>  $expectedAncestorDepths
     * @param  list<OrgUnitClosure>  $paths
     */
    private function assertClosureNodePaths(int $descendantId, array $expectedAncestorDepths, array $paths, string $supportedTo): void
    {
        $actualByAncestor = [];
        $unsupported = false;

        foreach ($paths as $path) {
            $ancestorId = (int) $path->ancestor_id;
            $depth = (int) $path->depth;

            if (! array_key_exists($ancestorId, $expectedAncestorDepths) || $expectedAncestorDepths[$ancestorId] !== $depth) {
                $this->throwClosureConflict($ancestorId);
            }

            $clippedTo = min((string) $path->valid_to, $supportedTo);

            if (isset($actualByAncestor[$ancestorId])) {
                $existing = $actualByAncestor[$ancestorId];

                if ($existing['depth'] !== $depth || $existing['valid_to'] !== $clippedTo) {
                    $this->throwClosureConflict($ancestorId);
                }
            } else {
                $actualByAncestor[$ancestorId] = ['depth' => $depth, 'valid_to' => $clippedTo];
            }

            if ((string) $path->valid_to < $supportedTo) {
                $unsupported = true;
            }
        }

        $expectedAncestors = array_map('intval', array_keys($expectedAncestorDepths));
        $actualAncestors = array_map('intval', array_keys($actualByAncestor));
        sort($expectedAncestors, SORT_NUMERIC);
        sort($actualAncestors, SORT_NUMERIC);

        if ($expectedAncestors !== $actualAncestors || $unsupported) {
            $this->throwClosureConflict($descendantId);
        }
    }

    private function throwClosureConflict(?int $ancestorId = null): never
    {
        $details = ['reason' => 'ORG_CLOSURE_CONFLICT'];

        if ($ancestorId !== null) {
            $details['ancestor_id'] = $ancestorId;
        }

        throw new ConflictException(
            'Organization closure paths conflict for the effective move.',
            $details,
        );
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function buildClosureRows(OrgUnit $unit, DateRange $range, \Carbon\CarbonImmutable $now): array
    {
        $validFrom = $range->validFrom()->value();
        $validTo = $range->validTo()->value();
        $descendantId = (int) $unit->id;
        $rowsByAncestor = [
            $descendantId => [
                'ancestor_id' => $descendantId,
                'descendant_id' => $descendantId,
                'depth' => 0,
                'valid_from' => $validFrom,
                'valid_to' => $validTo,
                'recorded_at' => $now,
                'source_type' => 'API',
            ],
        ];

        if ($unit->parent_id !== null) {
            $ancestors = OrgUnitClosure::query()
                ->where('descendant_id', (int) $unit->parent_id)
                ->where('valid_from', '<=', $validFrom)
                ->where('valid_to', '>', $validFrom)
                ->get();

            foreach ($ancestors as $ancestor) {
                $ancestorId = (int) $ancestor->ancestor_id;
                $depth = (int) $ancestor->depth + 1;
                $row = [
                    'ancestor_id' => $ancestorId,
                    'descendant_id' => $descendantId,
                    'depth' => $depth,
                    'valid_from' => $validFrom,
                    'valid_to' => min($validTo, (string) $ancestor->valid_to),
                    'recorded_at' => $now,
                    'source_type' => 'API',
                ];

                if (isset($rowsByAncestor[$ancestorId])) {
                    $existing = $rowsByAncestor[$ancestorId];

                    if (
                        $existing['depth'] !== $row['depth']
                        || $existing['valid_from'] !== $row['valid_from']
                        || $existing['valid_to'] !== $row['valid_to']
                    ) {
                        throw new ConflictException(
                            'Organization closure paths conflict for the effective move.',
                            ['reason' => 'ORG_CLOSURE_CONFLICT', 'ancestor_id' => $ancestorId],
                        );
                    }

                    continue;
                }

                $rowsByAncestor[$ancestorId] = $row;
            }
        }

        foreach ($rowsByAncestor as $ancestorId => $row) {
            if ((int) $ancestorId !== $descendantId && $row['valid_to'] !== $validTo) {
                $this->throwClosureConflict((int) $ancestorId);
            }
        }

        return array_values($rowsByAncestor);
    }

    /**
     * @return list<int>
     */
    private function ancestorIds(int $orgId, string $on): array
    {
        return OrgUnitClosure::query()
            ->where('descendant_id', $orgId)
            ->where('valid_from', '<=', $on)
            ->where('valid_to', '>', $on)
            ->pluck('ancestor_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->all();
    }
}
