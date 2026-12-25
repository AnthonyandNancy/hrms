<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\EloquentUserAudienceDirectory;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use App\Shared\Health\WorkflowAssigneeConfiguration;
use Carbon\CarbonImmutable;

/**
 * Resolves a CASE-shaped dynamic anchor from case membership rather than from
 * a concrete case id stored on a role. Any role may declare the anchor; the
 * declaration is the scope shape, and current case membership is the scope
 * value. No role or capability is special-cased here.
 */
final class AssignedCaseAuthority implements WorkflowAssigneeConfiguration
{
    public const CAPABILITY = 'workflow.case.decide';

    public const ANCHOR_KEY = DynamicAnchorCatalog::ASSIGNED_CASE;

    public function __construct(
        private readonly EloquentUserAudienceDirectory $audience,
        private readonly CaseMembershipDirectory $cases,
        private readonly CapabilityAvailability $availability,
    ) {}

    public static function allowsParameter(RoleCapability $grant): bool
    {
        return $grant->anchor_type === 'CASE'
            && $grant->anchor_mode === 'DYNAMIC'
            && $grant->anchor_key === self::ANCHOR_KEY
            && $grant->anchor_id === null;
    }

    public function isConfigured(string $date): bool
    {
        return $this->published()
            && $this->audience->activeRoleBindings($date)
                ->whereHas('role.roleCapabilities', static fn ($query) => $query
                    ->where('anchor_type', 'CASE')
                    ->where('anchor_mode', 'DYNAMIC')
                    ->where('anchor_key', self::ANCHOR_KEY)
                    ->whereNull('anchor_id'))
                ->exists();
    }

    /**
     * @return list<int>
     */
    public function candidateIds(int $caseId, string $date, string $capabilityCode = self::CAPABILITY): array
    {
        if (! $this->availability->isActive($capabilityCode)) {
            return [];
        }

        $assigned = $this->published()
            ? $this->configuredBindings($date)
                ->whereHas('role.roleCapabilities', static fn ($query) => $query
                    ->where('capability_code', $capabilityCode)
                    ->where('anchor_type', 'CASE')
                    ->where('anchor_mode', 'DYNAMIC')
                    ->where('anchor_key', self::ANCHOR_KEY)
                    ->whereNull('anchor_id'))
                ->pluck('user_roles.user_id')
                ->all()
            : [];
        $fixed = BindingValidity::whereActiveOn(AuthorityBinding::query(), $date)
            ->join('users', 'users.id', '=', 'authority_bindings.principal_id')
            ->whereColumn('authority_bindings.auth_version', 'users.auth_version')
            ->where('capability_code', $capabilityCode)
            ->where('anchor_type', 'CASE')
            ->where('anchor_id', $caseId)
            ->pluck('principal_id')
            ->all();

        return array_values(array_unique(array_map('intval', [...$assigned, ...$fixed])));
    }

    /**
     * Expand the current user's dynamic CASE declarations into one authority
     * row per assigned case and per declaring role.
     *
     * @return list<array{id:int,principal_id:int,capability_code:string,anchor_type:string,anchor_id:int,field_profile:string,valid_from:string,valid_to:string|null,auth_version:int,purpose_code:string,source_binding_key:string}>
     */
    public function grants(int $userId, int $authVersion, string $date, ?string $capabilityCode = null): array
    {
        if (! $this->published()) {
            return [];
        }

        $bindings = $this->configuredBindings($date)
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

        $caseIds = $this->cases->assignedApprovalCaseIds($userId);

        $rows = [];
        foreach ($declarations as $declaration) {
            /** @var UserRole $binding */
            $binding = $declaration['binding'];
            [$from, $to] = $this->validityWindow($binding);
            $expanded = false;

            foreach ($caseIds as $caseId) {
                if (! $this->cases->isMember($userId, (int) $caseId, $declaration['capability'])) {
                    continue;
                }

                $rows[] = [
                    'id' => (int) $binding->id,
                    'principal_id' => $userId,
                    'capability_code' => $declaration['capability'],
                    'anchor_type' => 'CASE',
                    'anchor_id' => (int) $caseId,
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
                $rows[] = $this->declarationRow($declaration, $userId, $authVersion, $from, $to);
            }
        }

        return $rows;
    }

    public function hasDynamicDeclaration(int $userId, int $authVersion, string $date, string $capabilityCode): bool
    {
        if (! $this->published() || ! $this->availability->isActive($capabilityCode)) {
            return false;
        }

        return $this->configuredBindings($date)
            ->where('user_roles.user_id', $userId)
            ->where('user_roles.auth_version', $authVersion)
            ->whereHas('role.roleCapabilities', static fn ($query) => $query
                ->where('capability_code', $capabilityCode)
                ->where('anchor_type', 'CASE')
                ->where('anchor_mode', 'DYNAMIC')
                ->where('anchor_key', self::ANCHOR_KEY)
                ->whereNull('anchor_id'))
            ->exists();
    }

    /**
     * A declared scope with no matching object still establishes feature
     * access, exactly as a RuoYi permission string does. The row carries no
     * anchor id, so it can never satisfy an object-level allows() or
     * constrain() check.
     *
     * @param  array{capability:string, field_profile:string, role_code:string, binding:UserRole}  $declaration
     * @return array{id:int,principal_id:int,capability_code:string,anchor_type:string,anchor_id:null,field_profile:string,valid_from:string,valid_to:string|null,auth_version:int,purpose_code:string,source_binding_key:string}
     */
    private function declarationRow(array $declaration, int $userId, int $authVersion, string $from, ?string $to): array
    {
        /** @var UserRole $binding */
        $binding = $declaration['binding'];

        return [
            'id' => (int) $binding->id,
            'principal_id' => $userId,
            'capability_code' => $declaration['capability'],
            'anchor_type' => 'CASE',
            'anchor_id' => null,
            'field_profile' => $declaration['field_profile'],
            'valid_from' => $from,
            'valid_to' => $to,
            'auth_version' => $authVersion,
            'purpose_code' => 'ROLE_'.$declaration['role_code'],
            'source_binding_key' => (string) $binding->binding_key,
        ];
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

    private function published(): bool
    {
        return RoleCapability::query()
            ->where('anchor_type', 'CASE')
            ->where('anchor_mode', 'DYNAMIC')
            ->where('anchor_key', self::ANCHOR_KEY)
            ->whereNull('anchor_id')
            ->exists();
    }

    /**
     * @return \Illuminate\Database\Eloquent\Builder<UserRole>
     */
    private function configuredBindings(string $date): \Illuminate\Database\Eloquent\Builder
    {
        return $this->audience->activeRoleBindings($date)
            ->whereHas('role.roleCapabilities', static fn ($query) => $query
                ->where('anchor_type', 'CASE')
                ->where('anchor_mode', 'DYNAMIC')
                ->where('anchor_key', self::ANCHOR_KEY)
                ->whereNull('anchor_id'));
    }
}
