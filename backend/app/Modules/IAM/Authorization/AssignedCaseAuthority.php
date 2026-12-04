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
use Illuminate\Database\Eloquent\Builder;

final class AssignedCaseAuthority implements WorkflowAssigneeConfiguration
{
    public const ROLE = 'HR_ADMIN';

    public const CAPABILITY = 'workflow.case.decide';

    public const PARAMETER = 'case';

    public const ANCHOR_KEY = 'assigned_case';

    public function __construct(
        private readonly EloquentUserAudienceDirectory $audience,
        private readonly CaseMembershipDirectory $cases,
        private readonly CapabilityAvailability $availability,
    ) {}

    public static function allowsParameter(RoleCapability $grant): bool
    {
        return $grant->role_code === self::ROLE
            && $grant->capability_code === self::CAPABILITY
            && $grant->anchor_type === 'CASE'
            && $grant->anchor_mode === 'BINDING'
            && $grant->anchor_key === self::PARAMETER
            && $grant->anchor_id === null
            && $grant->field_profile === 'P1_INTERNAL';
    }

    public function isConfigured(string $date): bool
    {
        return $this->published() && $this->configuredBindings($date)->exists();
    }

    /** @return list<int> */
    public function candidateIds(int $caseId, string $date): array
    {
        if (! $this->availability->isActive(self::CAPABILITY)) {
            return [];
        }

        $assigned = $this->published()
            ? $this->configuredBindings($date)->pluck('user_roles.user_id')->all()
            : [];
        $fixed = BindingValidity::whereActiveOn(AuthorityBinding::query(), $date)
            ->join('users', 'users.id', '=', 'authority_bindings.principal_id')
            ->whereColumn('authority_bindings.auth_version', 'users.auth_version')
            ->where('capability_code', self::CAPABILITY)
            ->where('anchor_type', 'CASE')
            ->where('anchor_id', $caseId)
            ->whereIn('principal_id', $this->audience->userIdsWithRoles([self::ROLE], $date))
            ->pluck('principal_id')
            ->all();

        return array_values(array_unique(array_map('intval', [...$assigned, ...$fixed])));
    }

    /**
     * @return list<array{id:int,principal_id:int,capability_code:string,anchor_type:string,anchor_id:int,field_profile:string,valid_from:string,valid_to:string|null,auth_version:int,purpose_code:string,source_binding_key:string}>
     */
    public function grants(int $userId, int $authVersion, string $date): array
    {
        if (! $this->published()) {
            return [];
        }

        $bindings = $this->configuredBindings($date)
            ->where('user_roles.user_id', $userId)
            ->where('user_roles.auth_version', $authVersion)
            ->orderBy('user_roles.id')
            ->get(['user_roles.*', 'roles.expires_at as role_expires_at']);
        if ($bindings->isEmpty()) {
            return [];
        }

        $rows = [];
        foreach ($this->cases->assignedApprovalCaseIds($userId) as $caseId) {
            foreach ($bindings as $binding) {
                $from = CarbonImmutable::parse((string) $binding->valid_from)->utc()->toDateTimeString();
                $to = $binding->valid_to === null ? null : CarbonImmutable::parse((string) $binding->valid_to)->utc()->toDateTimeString();
                $roleExpiry = $binding->getAttribute('role_expires_at');
                if (is_string($roleExpiry)) {
                    $expiry = BindingValidity::dayStart(substr($roleExpiry, 0, 10));
                    if ($to === null || $expiry < $to) {
                        $to = $expiry;
                    }
                }

                $rows[] = [
                    'id' => (int) $binding->id,
                    'principal_id' => $userId,
                    'capability_code' => self::CAPABILITY,
                    'anchor_type' => 'CASE',
                    'anchor_id' => $caseId,
                    'field_profile' => 'P1_INTERNAL',
                    'valid_from' => $from,
                    'valid_to' => $to,
                    'auth_version' => $authVersion,
                    'purpose_code' => 'ROLE_HR_ADMIN',
                    'source_binding_key' => (string) $binding->binding_key,
                ];
            }
        }

        return $rows;
    }

    private function published(): bool
    {
        return $this->availability->isActive(self::CAPABILITY)
            && RoleCapability::query()
                ->where('role_code', self::ROLE)
                ->where('capability_code', self::CAPABILITY)
                ->where('anchor_type', 'CASE')
                ->where('anchor_mode', 'BINDING')
                ->where('anchor_key', self::PARAMETER)
                ->whereNull('anchor_id')
                ->where('field_profile', 'P1_INTERNAL')
                ->exists();
    }

    /** @return Builder<UserRole> */
    private function configuredBindings(string $date): Builder
    {
        return $this->audience->activeRoleBindings($date)
            ->where('user_roles.role_code', self::ROLE)
            ->whereHas('anchors', static fn (Builder $query): Builder => $query
                ->where('parameter_key', self::PARAMETER)
                ->where('anchor_type', 'CASE')
                ->whereNull('anchor_id')
                ->where('anchor_key', self::ANCHOR_KEY));
    }
}
