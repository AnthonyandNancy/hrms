<?php

declare(strict_types=1);

namespace App\Modules\IAM\Auth;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Contracts\PrincipalAuthorityReader;
use App\Modules\Time\Contracts\TimeActor;
use App\Modules\Time\Contracts\TimeActorResolver;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use Illuminate\Http\Request;

/**
 * IAM-owned bridge that maps a live session principal and its effective
 * authority bindings into Time's narrow actor. Time never imports IAM
 * internals, and IAM only imports Time Contracts.
 */
final class TimeActorBridge implements TimeActorResolver
{
    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly PrincipalAuthorityReader $authorities,
        private readonly PersonEmploymentDirectory $people,
        private readonly OrganizationScopeDirectory $organization,
        private readonly Clock $clock,
    ) {}

    public function resolve(Request $request): ?TimeActor
    {
        $principal = $this->context->principalOrNull();

        if ($principal === null) {
            return null;
        }

        $businessDate = BusinessDate::today(
            (string) config('hrms.default_timezone', 'Asia/Shanghai'),
            $this->clock,
        )->value();
        $grants = $this->authorities->grants($principal, $businessDate);
        $ownEmploymentIds = $this->people->employmentIdsForUser($principal->userId(), $businessDate);
        $employmentId = $principal->employmentId() ?? $ownEmploymentIds[0] ?? null;
        $managedEmploymentIds = $this->people->managerEmploymentIds($principal->userId(), $businessDate);
        $capabilityScopes = $this->capabilityScopes($principal, $grants, $businessDate, $ownEmploymentIds, $managedEmploymentIds);
        $capabilityAnchors = $this->capabilityAnchors($grants);

        return new TimeActor(
            userId: $principal->userId(),
            employmentId: $employmentId,
            scope: $this->scope($grants, $managedEmploymentIds),
            capabilities: array_values(array_unique(array_column($grants, 'capability'))),
            managedEmploymentIds: $managedEmploymentIds,
            capabilityScopes: $capabilityScopes,
            capabilityAnchors: $capabilityAnchors,
        );
    }

    /**
     * @param  list<array{capability: string, anchor_type: string, anchor_id: int|null, field_profile: string}>  $grants
     * @return array<string, list<string>>
     */
    private function capabilityAnchors(array $grants): array
    {
        $anchors = [];

        foreach ($grants as $grant) {
            $capability = (string) $grant['capability'];
            $type = strtoupper((string) $grant['anchor_type']);
            $anchors[$capability] ??= [];
            $anchors[$capability][] = $type;
            $anchors[$capability] = array_values(array_unique($anchors[$capability]));
        }

        return $anchors;
    }

    /**
     * Resolve an exact employment scope per capability from each effective
     * grant. CASE/PAYROLL_RUN grants stay object-scoped and never widen a
     * Time employment scope.
     *
     * @param  list<array{capability: string, anchor_type: string, anchor_id: int|null, field_profile: string}>  $grants
     * @param  list<int>  $ownEmploymentIds
     * @param  list<int>  $managedEmploymentIds
     * @return array<string, list<int>|null>
     */
    private function capabilityScopes(
        Principal $principal,
        array $grants,
        string $businessDate,
        array $ownEmploymentIds,
        array $managedEmploymentIds,
    ): array {
        $scopes = [];

        foreach ($grants as $grant) {
            $capability = (string) $grant['capability'];
            $anchorType = strtoupper((string) $grant['anchor_type']);
            $anchorId = $grant['anchor_id'] !== null ? (int) $grant['anchor_id'] : null;

            $scope = match ($anchorType) {
                'COMPANY' => null,
                'SELF' => $ownEmploymentIds,
                'MANAGED' => $managedEmploymentIds,
                'ORG_UNIT' => $anchorId === null
                    ? []
                    : $this->people->employmentIdsForOrgUnits([$anchorId], $businessDate),
                'ORG_SUBTREE' => $this->orgSubtreeEmploymentIds($anchorId, $businessDate),
                // CASE/PAYROLL_RUN are concrete object anchors, not an
                // employment-wide Time scope.
                default => [],
            };

            if (! array_key_exists($capability, $scopes) || $scopes[$capability] === null || $scope === null) {
                $scopes[$capability] = $scope;

                continue;
            }

            $scopes[$capability] = array_values(array_unique([...$scopes[$capability], ...$scope]));
        }

        return $scopes;
    }

    /** @return list<int> */
    private function orgSubtreeEmploymentIds(?int $anchorId, string $businessDate): array
    {
        if ($anchorId === null) {
            return [];
        }

        $unitIds = $this->organization->descendantOrgUnitIds($anchorId);

        return $unitIds === []
            ? []
            : $this->people->employmentIdsForOrgUnits($unitIds, $businessDate);
    }

    /**
     * @param  list<array{capability: string, anchor_type: string, anchor_id: int|null, field_profile: string}>  $grants
     * @param  list<int>  $managedEmploymentIds
     */
    private function scope(array $grants, array $managedEmploymentIds): string
    {
        $anchors = array_map(static fn (array $grant): string => strtoupper($grant['anchor_type']), $grants);

        if (in_array('COMPANY', $anchors, true)) {
            return 'COMPANY';
        }

        if ($managedEmploymentIds !== [] && in_array('MANAGED', $anchors, true)) {
            return 'MANAGED';
        }

        return 'SELF';
    }
}
