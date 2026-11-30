<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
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
        $heldType = AnchorType::tryFrom(strtoupper((string) $held->anchor_type));

        if ($heldType === null
            || ! $this->bindingActive($held)
            || ! $this->heldShapeValid($held, $heldType)
            || ! $this->targetShapeValid($targetType, $targetId)) {
            return false;
        }

        $principalId = (int) $held->principal_id;
        $businessDate = $this->clock->now()->toDateString();

        if (User::query()
            ->whereKey($principalId)
            ->where('status', User::STATUS_ACTIVE)
            ->doesntExist()) {
            return false;
        }

        return match ($heldType) {
            AnchorType::COMPANY => $this->companyCovers($targetType, $targetId),
            AnchorType::ORG_UNIT => $targetType === AnchorType::ORG_UNIT
                && $targetId !== null
                && $held->anchor_id !== null
                && $targetId === (int) $held->anchor_id
                && $this->organization->orgUnitExists($targetId),
            AnchorType::ORG_SUBTREE => $this->subtreeCovers($held, $targetType, $targetId),
            AnchorType::MANAGED => in_array($targetType, [AnchorType::MANAGED, AnchorType::SELF], true)
                && $this->people->managerEmploymentIds($principalId, $businessDate) !== [],
            AnchorType::SELF => $targetType === AnchorType::SELF
                && $this->people->employmentIdsForUser($principalId, $businessDate) !== [],
            AnchorType::CASE => $targetType === AnchorType::CASE
                && $targetId !== null
                && $held->anchor_id !== null
                && $targetId === (int) $held->anchor_id
                && $this->cases->isMember($principalId, $targetId, (string) $held->capability_code),
            AnchorType::PAYROLL_RUN => $targetType === AnchorType::PAYROLL_RUN
                && $targetId !== null
                && $held->anchor_id !== null
                && $targetId === (int) $held->anchor_id
                && $this->payroll->isMember($principalId, $targetId, (string) $held->capability_code),
        };
    }

    private function bindingActive(AuthorityBinding $held): bool
    {
        return BindingValidity::isActiveOn(
            $held->valid_from->format('Y-m-d H:i:s'),
            $held->valid_to->format('Y-m-d H:i:s'),
            $this->clock->now()->toDateString(),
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

    private function companyCovers(AnchorType $targetType, ?int $targetId): bool
    {
        return match ($targetType) {
            AnchorType::ORG_UNIT, AnchorType::ORG_SUBTREE => $targetId !== null
                && $this->organization->orgUnitExists($targetId),
            // The Shared ports do not expose a separate existence call for
            // cases or runs. Identity is still concrete; membership remains
            // enforced when a CASE/PAYROLL_RUN holder delegates that scope.
            AnchorType::CASE, AnchorType::PAYROLL_RUN => $targetId !== null && $targetId > 0,
            AnchorType::SELF, AnchorType::MANAGED, AnchorType::COMPANY => true,
        };
    }

    private function subtreeCovers(AuthorityBinding $held, AnchorType $targetType, ?int $targetId): bool
    {
        if (! in_array($targetType, [AnchorType::ORG_UNIT, AnchorType::ORG_SUBTREE], true)
            || $targetId === null
            || $held->anchor_id === null
            || ! $this->organization->orgUnitExists($targetId)) {
            return false;
        }

        return in_array($targetId, $this->organization->descendantOrgUnitIds((int) $held->anchor_id), true);
    }
}
