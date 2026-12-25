<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\EloquentUserAudienceDirectory;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\Contracts\PayrollRunMembershipDirectory;
use Carbon\CarbonImmutable;

/**
 * Resolves a PAYROLL_RUN-shaped dynamic anchor from payroll run membership
 * rather than from concrete run ids stored per user. Batch membership is the
 * single source of truth for who may act on a run.
 */
final class AssignedRunAuthority
{
    public const ANCHOR_KEY = DynamicAnchorCatalog::ASSIGNED_RUN;

    public function __construct(
        private readonly EloquentUserAudienceDirectory $audience,
        private readonly PayrollRunMembershipDirectory $payroll,
        private readonly CapabilityAvailability $availability,
    ) {}

    public static function allowsParameter(RoleCapability $grant): bool
    {
        return $grant->anchor_type === 'PAYROLL_RUN'
            && $grant->anchor_mode === 'DYNAMIC'
            && $grant->anchor_key === self::ANCHOR_KEY
            && $grant->anchor_id === null;
    }

    /**
     * Expand the user's dynamic PAYROLL_RUN declarations into one authority row
     * per run and capability the membership directory says the user may touch.
     *
     * @return list<array{id:int,principal_id:int,capability_code:string,anchor_type:string,anchor_id:int,field_profile:string,valid_from:string,valid_to:string|null,auth_version:int,purpose_code:string,source_binding_key:string}>
     */
    public function grants(int $userId, int $authVersion, string $date, ?string $capabilityCode = null): array
    {
        $bindings = $this->audience->activeRoleBindings($date)
            ->where('user_roles.user_id', $userId)
            ->where('user_roles.auth_version', $authVersion)
            ->with(['role.roleCapabilities'])
            ->orderBy('user_roles.id')
            ->get();
        if ($bindings->isEmpty()) {
            return [];
        }

        /** @var list<array{capability:string, field_profile:string, role_code:string, binding:UserRole}> $declarations */
        $declarations = [];
        foreach ($bindings as $binding) {
            $role = $binding->role;
            if ($role === null) {
                continue;
            }

            foreach ($role->roleCapabilities as $grant) {
                if (! self::allowsParameter($grant)) {
                    continue;
                }

                if ($capabilityCode !== null && (string) $grant->capability_code !== $capabilityCode) {
                    continue;
                }

                if (! $this->availability->isActive((string) $grant->capability_code)) {
                    continue;
                }

                $declarations[] = [
                    'capability' => (string) $grant->capability_code,
                    'field_profile' => (string) $grant->field_profile,
                    'role_code' => (string) $binding->role_code,
                    'binding' => $binding,
                ];
            }
        }

        if ($declarations === []) {
            return [];
        }

        $runIds = $this->payroll->runIdsForUser($userId, $date);

        $rows = [];
        foreach ($declarations as $declaration) {
            /** @var UserRole $binding */
            $binding = $declaration['binding'];
            [$from, $to] = $this->validityWindow($binding);
            $expanded = false;

            foreach ($runIds as $runId) {
                // Membership is capability-specific: being the preparer of a run
                // must not imply the right to approve or publish it.
                if (! $this->payroll->isMember($userId, (int) $runId, $declaration['capability'])) {
                    continue;
                }

                $rows[] = [
                    'id' => (int) $binding->id,
                    'principal_id' => $userId,
                    'capability_code' => $declaration['capability'],
                    'anchor_type' => 'PAYROLL_RUN',
                    'anchor_id' => (int) $runId,
                    'field_profile' => $declaration['field_profile'],
                    'valid_from' => $from,
                    'valid_to' => $to,
                    'auth_version' => $authVersion,
                    'purpose_code' => 'ROLE_'.$declaration['role_code'],
                    'source_binding_key' => (string) $binding->binding_key,
                ];
                $expanded = true;
            }

            if (! $expanded) {
                // The declaration alone establishes feature access; the row has
                // no anchor id so it can never cover a concrete run.
                $rows[] = [
                    'id' => (int) $binding->id,
                    'principal_id' => $userId,
                    'capability_code' => $declaration['capability'],
                    'anchor_type' => 'PAYROLL_RUN',
                    'anchor_id' => null,
                    'field_profile' => $declaration['field_profile'],
                    'valid_from' => $from,
                    'valid_to' => $to,
                    'auth_version' => $authVersion,
                    'purpose_code' => 'ROLE_'.$declaration['role_code'],
                    'source_binding_key' => (string) $binding->binding_key,
                ];
            }
        }

        return $rows;
    }

    public function hasDynamicDeclaration(int $userId, int $authVersion, string $date, string $capabilityCode): bool
    {
        if (! $this->availability->isActive($capabilityCode)) {
            return false;
        }

        return $this->audience->activeRoleBindings($date)
            ->where('user_roles.user_id', $userId)
            ->where('user_roles.auth_version', $authVersion)
            ->whereHas('role.roleCapabilities', static fn ($query) => $query
                ->where('capability_code', $capabilityCode)
                ->where('anchor_type', 'PAYROLL_RUN')
                ->where('anchor_mode', 'DYNAMIC')
                ->where('anchor_key', self::ANCHOR_KEY)
                ->whereNull('anchor_id'))
            ->exists();
    }

    /**
     * @return array{0: string, 1: string|null}
     */
    private function validityWindow(UserRole $binding): array
    {
        $from = CarbonImmutable::parse((string) $binding->valid_from)->utc()->toDateTimeString();
        $to = $binding->valid_to === null ? null : CarbonImmutable::parse((string) $binding->valid_to)->utc()->toDateTimeString();
        $roleExpiry = $binding->role?->getAttribute('expires_at');
        if ($roleExpiry instanceof \DateTimeInterface) {
            $expiry = BindingValidity::dayStart(CarbonImmutable::instance($roleExpiry)->utc()->toDateString());
            if ($to === null || $expiry < $to) {
                $to = $expiry;
            }
        }

        return [$from, $to];
    }
}
