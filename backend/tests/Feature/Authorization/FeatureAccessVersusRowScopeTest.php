<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Contracts\AuthorityBindingRepository;
use App\Shared\Authorization\FieldProfile;

/**
 * Feature access is decided by the capability grant, exactly like RuoYi's
 * permission-string check. Row scope is a separate, later decision: a
 * task-scoped grant opens the feature but still only covers its own rows.
 */
final class FeatureAccessVersusRowScopeTest extends AuthorizationTestSupport
{
    public function test_dynamic_case_grant_permits_the_feature_but_only_covers_its_own_cases(): void
    {
        $user = $this->userWithDynamicCaseRole('RECRUITER');

        $principal = $this->actingAsUser($user);
        $authorizer = app(CapabilityAuthorizer::class);

        $this->assertTrue(
            $authorizer->permits($principal, 'workflow.case.read', '2026-11-23'),
            'Holding the capability must permit the feature, as in RuoYi sys_role_menu.',
        );

        // Row scope stays deny-by-default: the declaration expands to the
        // user's assigned cases only.
        $this->cases->assignedApprovalCaseIdsByUser[(int) $user->id] = [900];
        $this->cases->casesByUser[(int) $user->id] = [900];
        $this->cases->memberships[900] = ['workflow.case.read'];
        $this->cases->knownCaseIds = [900 => true];

        $this->assertTrue($authorizer->allows(
            $principal,
            'workflow.case.read',
            new AnchorRef(AnchorType::CASE, 900),
            '2026-11-23',
        ));
        $this->assertFalse($authorizer->allows(
            $principal,
            'workflow.case.read',
            new AnchorRef(AnchorType::CASE, 901),
            '2026-11-23',
        ));
    }

    public function test_task_scoped_grant_still_denies_a_capability_the_user_does_not_hold(): void
    {
        $this->userWithDynamicCaseRole('RECRUITER');

        $user = User::factory()->create(['auth_version' => 1]);
        $principal = $this->actingAsUser($user);

        $this->assertFalse(app(CapabilityAuthorizer::class)->permits(
            $principal,
            'payroll.run.approve',
            '2026-11-23',
        ));
    }

    public function test_dynamic_case_declaration_only_grants_its_own_capability(): void
    {
        $user = $this->userWithDynamicCaseRole('RECRUITER');
        $this->otherDynamicCaseRole('HR_SPECIALIST', 'workflow.case.decide');

        $this->cases->assignedApprovalCaseIdsByUser[(int) $user->id] = [900];
        $this->cases->casesByUser[(int) $user->id] = [900];
        $this->cases->memberships[900] = ['workflow.case.read', 'workflow.case.decide'];
        $this->cases->knownCaseIds = [900 => true];

        $principal = $this->actingAsUser($user);
        $authorizer = app(CapabilityAuthorizer::class);

        $this->assertSame(
            [],
            app(AuthorityBindingRepository::class)->effectiveBindings(
                (int) $user->id,
                'workflow.case.decide',
                (int) $user->auth_version,
                '2026-11-23',
            ),
            'A declaration on another role must not append this user\'s read grants for decide.',
        );
        $this->assertTrue($authorizer->permits($principal, 'workflow.case.read', '2026-11-23'));
        $this->assertTrue($authorizer->allows(
            $principal,
            'workflow.case.read',
            new AnchorRef(AnchorType::CASE, 900),
            '2026-11-23',
        ));
        $this->assertFalse($authorizer->permits($principal, 'workflow.case.decide', '2026-11-23'));
        $this->assertFalse($authorizer->allows(
            $principal,
            'workflow.case.decide',
            new AnchorRef(AnchorType::CASE, 900),
            '2026-11-23',
        ));
    }

    private function userWithDynamicCaseRole(string $roleCode): User
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = Role::query()->create([
            'code' => $roleCode,
            'name' => 'Synthetic '.$roleCode,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic recruiter role for feature access.',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $roleCode,
            'capability_code' => 'workflow.case.read',
            'anchor_type' => 'CASE',
            'anchor_mode' => 'DYNAMIC',
            'anchor_key' => 'assigned_case',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'granted_by' => null,
            'reason' => 'Synthetic dynamic case assignment',
            'auth_version' => (int) $user->auth_version,
            'state' => 'ACTIVE',
        ]);

        return $user;
    }

    private function otherDynamicCaseRole(string $roleCode, string $capability): void
    {
        Role::query()->create([
            'code' => $roleCode,
            'name' => 'Synthetic '.$roleCode,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic unassigned dynamic role.',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $roleCode,
            'capability_code' => $capability,
            'anchor_type' => 'CASE',
            'anchor_mode' => 'DYNAMIC',
            'anchor_key' => 'assigned_case',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
    }
}
