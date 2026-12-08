<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PayrollRunMembershipDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Time\Clock;

/**
 * Concrete coverage checks for a held authority binding.
 *
 * Anchor types are never sufficient on their own: organization ids are
 * compared (including the as-of closure for subtrees), and MANAGED, SELF,
 * CASE and PAYROLL_RUN are resolved through their owning Shared contracts.
 */
final class AnchorCoverageService
{
    public function __construct(
        private readonly Clock $clock,
        private readonly OrganizationScopeDirectory $organization,
        private readonly PersonEmploymentDirectory $people,
        private readonly CaseMembershipDirectory $cases,
        private readonly PayrollRunMembershipDirectory $payroll,
    ) {}

    public function covers(AuthorityBinding $held, AnchorType $targetType, ?int $targetId): bool
    {
        /** @var User|null $user */
        $user = User::query()->whereKey((int) $held->principal_id)->first();

        if (! $user instanceof User) {
            return false;
        }

        return $this->coversMany($user, [[
            'held' => $held,
            'target_type' => $targetType,
            'target_id' => $targetId,
        ]])[0];
    }

    /**
     * Batch anchor coverage for one principal. Actor identity, active role
     * source keys and repeated anchor lookups are loaded once for the call.
     *
     * @param  list<array{held: AuthorityBinding, target_type: AnchorType, target_id: int|null}>  $queries
     * @return list<bool>
     */
    public function coversMany(User $principal, array $queries): array
    {
        $utcDate = $this->clock->now()->utc()->toDateString();

        if (! $principal->isActive()) {
            return array_fill(0, count($queries), false);
        }

        $roleSourceKeys = $this->activeRoleSourceKeys($principal, $utcDate);
        $orgUnitCache = [];
        $descendantCache = [];
        $managerEmploymentIds = null;
        $selfEmploymentIds = null;
        $caseMembershipCache = [];
        $payrollMembershipCache = [];

        $results = [];
        foreach ($queries as $query) {
            $held = $query['held'];
            $targetType = $query['target_type'];
            $targetId = $query['target_id'];
            $heldType = AnchorType::tryFrom(strtoupper((string) $held->anchor_type));

            if ($heldType === null
                || (int) $held->principal_id !== (int) $principal->id
                || (int) $held->auth_version !== (int) $principal->auth_version
                || ! $this->bindingActive($held)
                || ! $this->heldShapeValid($held, $heldType)
                || ! $this->targetShapeValid($targetType, $targetId)
                || ! $this->heldSourceRoleCurrent($held, $roleSourceKeys)) {
                $results[] = false;

                continue;
            }

            $results[] = match ($heldType) {
                AnchorType::COMPANY => $this->companyCovers(
                    $targetType,
                    $targetId,
                    $orgUnitCache,
                ),
                AnchorType::ORG_UNIT => $targetType === AnchorType::ORG_UNIT
                    && $targetId !== null
                    && $held->anchor_id !== null
                    && $targetId === (int) $held->anchor_id
                    && $this->orgUnitExists($targetId, $orgUnitCache),
                AnchorType::ORG_SUBTREE => $this->subtreeCovers(
                    $held,
                    $targetType,
                    $targetId,
                    $orgUnitCache,
                    $descendantCache,
                ),
                AnchorType::MANAGED => in_array($targetType, [AnchorType::MANAGED, AnchorType::SELF], true)
                    && ($managerEmploymentIds ??= $this->people->managerEmploymentIds((int) $principal->id, $utcDate)) !== [],
                AnchorType::SELF => $targetType === AnchorType::SELF
                    && ($selfEmploymentIds ??= $this->people->employmentIdsForUser((int) $principal->id, $utcDate)) !== [],
                AnchorType::CASE => $targetType === AnchorType::CASE
                    && $targetId !== null
                    && $held->anchor_id !== null
                    && $targetId === (int) $held->anchor_id
                    && $this->caseMembership(
                        (int) $principal->id,
                        $targetId,
                        (string) $held->capability_code,
                        $caseMembershipCache,
                    ),
                AnchorType::PAYROLL_RUN => $targetType === AnchorType::PAYROLL_RUN
                    && $targetId !== null
                    && $held->anchor_id !== null
                    && $targetId === (int) $held->anchor_id
                    && $this->payrollMembership(
                        (int) $principal->id,
                        $targetId,
                        (string) $held->capability_code,
                        $payrollMembershipCache,
                    ),
            };
        }

        return $results;
    }

    /**
     * @return array<string, true>
     */
    private function activeRoleSourceKeys(User $principal, string $utcDate): array
    {
        $activeKeys = BindingValidity::whereActiveOn(
            UserRole::query()
                ->where('user_id', (int) $principal->id)
                ->where('auth_version', (int) $principal->auth_version)
                ->where('state', 'ACTIVE')
                ->whereNull('revoked_at')
                ->whereHas('role', static fn ($query) => BindingValidity::whereRoleActiveOn(
                    $query->where('status', 'ACTIVE'),
                    $utcDate,
                )),
            $utcDate,
        )->pluck('binding_key')
            ->map(static fn (mixed $key): string => (string) $key)
            ->values()
            ->all();
        $keys = [];

        foreach ($activeKeys as $key) {
            $keys[$key] = true;
        }

        return $keys;
    }

    /**
     * @param  array<string, true>  $activeRoleSourceKeys
     */
    private function heldSourceRoleCurrent(AuthorityBinding $held, array $activeRoleSourceKeys): bool
    {
        if (strtoupper((string) $held->source_type) !== 'ROLE') {
            return true;
        }

        $sourceKey = (string) $held->source_binding_key;

        return $sourceKey !== '' && isset($activeRoleSourceKeys[$sourceKey]);
    }

    private function bindingActive(AuthorityBinding $held): bool
    {
        return BindingValidity::isActiveOn(
            $held->valid_from->format('Y-m-d H:i:s'),
            $held->valid_to?->format('Y-m-d H:i:s'),
            $this->clock->now()->utc()->toDateString(),
        );
    }

    private function heldShapeValid(AuthorityBinding $held, AnchorType $heldType): bool
    {
        if ($heldType->requiresAnchorId()) {
            return $held->anchor_id !== null && (int) $held->anchor_id > 0;
        }

        return $held->anchor_id === null;
    }

    private function targetShapeValid(AnchorType $targetType, ?int $targetId): bool
    {
        if ($targetType->requiresAnchorId()) {
            return $targetId !== null && $targetId > 0;
        }

        return $targetId === null || $targetId === 0;
    }

    /**
     * @param  array<int, bool>  $orgUnitCache
     */
    private function companyCovers(AnchorType $targetType, ?int $targetId, array &$orgUnitCache): bool
    {
        return match ($targetType) {
            AnchorType::ORG_UNIT, AnchorType::ORG_SUBTREE => $targetId !== null
                && $this->orgUnitExists($targetId, $orgUnitCache),
            // The Shared ports do not expose a separate existence call for
            // cases or runs. Identity is still concrete; membership remains
            // enforced when a CASE/PAYROLL_RUN holder delegates that scope.
            AnchorType::CASE, AnchorType::PAYROLL_RUN => $targetId !== null && $targetId > 0,
            AnchorType::SELF, AnchorType::MANAGED, AnchorType::COMPANY => true,
        };
    }

    /**
     * @param  array<int, bool>  $orgUnitCache
     * @param  array<int, list<int>>  $descendantCache
     */
    private function subtreeCovers(
        AuthorityBinding $held,
        AnchorType $targetType,
        ?int $targetId,
        array &$orgUnitCache,
        array &$descendantCache,
    ): bool {
        if (! in_array($targetType, [AnchorType::ORG_UNIT, AnchorType::ORG_SUBTREE], true)
            || $targetId === null
            || $held->anchor_id === null
            || ! $this->orgUnitExists($targetId, $orgUnitCache)) {
            return false;
        }

        $heldAnchorId = (int) $held->anchor_id;
        $descendants = $descendantCache[$heldAnchorId]
            ??= $this->organization->descendantOrgUnitIds($heldAnchorId);

        return in_array($targetId, $descendants, true);
    }

    /**
     * @param  array<int, bool>  $orgUnitCache
     */
    private function orgUnitExists(int $orgUnitId, array &$orgUnitCache): bool
    {
        return $orgUnitCache[$orgUnitId] ??= $this->organization->orgUnitExists($orgUnitId);
    }

    /**
     * @param  array<string, bool>  $cache
     */
    private function caseMembership(int $userId, int $caseId, string $capabilityCode, array &$cache): bool
    {
        $key = $userId.'|'.$caseId.'|'.$capabilityCode;

        return $cache[$key] ??= $this->cases->isMember($userId, $caseId, $capabilityCode);
    }

    /**
     * @param  array<string, bool>  $cache
     */
    private function payrollMembership(int $userId, int $runId, string $capabilityCode, array &$cache): bool
    {
        $key = $userId.'|'.$runId.'|'.$capabilityCode;

        return $cache[$key] ??= $this->payroll->isMember($userId, $runId, $capabilityCode);
    }
}
