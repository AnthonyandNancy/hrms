<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Authorization\AssignedCaseAuthority;
use App\Modules\IAM\Authorization\AssignedRunAuthority;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\Time\Models\OvertimeRecord;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\Contracts\AuthorityBindingRepository;
use App\Shared\Authorization\FieldProfile;
use Tests\Feature\Authorization\AuthorizationTestSupport;

/**
 * Dynamic anchors declare the scope shape on the role and resolve the scope
 * value from business membership. Neither resolver may special-case a role.
 */
final class AssignedRunAuthorityTest extends AuthorizationTestSupport
{
    public function test_assigned_run_grants_follow_capability_specific_run_membership(): void
    {
        $user = $this->userWithDynamicRole('PAYROLL_DYNAMIC_ROLE', 'payroll.run.approve');
        $other = $this->userWithDynamicRole('PAYROLL_OTHER_ROLE', 'payroll.run.approve');

        // The user is a preparer of run 11 but the declaration targets approve.
        $this->payroll->runsByUser[(int) $user->id] = [11];
        $this->payroll->memberships[11] = ['payroll.run.prepare'];
        $this->payroll->runsByUser[(int) $other->id] = [22];
        $this->payroll->memberships[22] = ['payroll.run.approve'];
        $this->payroll->knownRunIds = [11 => true, 22 => true];

        $rows = $this->app->make(AssignedRunAuthority::class)
            ->grants((int) $user->id, (int) $user->auth_version, '2026-11-23');

        // The declaration still opens the feature, but it must not name run 11:
        // a preparer cannot approve the run they prepared.
        $this->assertSame([], $this->concreteAnchors($rows), 'A preparer must not receive a concrete approve scope.');

        $this->payroll->memberships[11] = ['payroll.run.approve'];
        $rows = $this->app->make(AssignedRunAuthority::class)
            ->grants((int) $user->id, (int) $user->auth_version, '2026-11-23');

        $this->assertCount(1, $rows);
        $this->assertSame('payroll.run.approve', $rows[0]['capability_code']);
        $this->assertSame(11, $rows[0]['anchor_id']);
        $this->assertSame('PAYROLL_DYNAMIC_ROLE', str_replace('ROLE_', '', $rows[0]['purpose_code']));
    }

    public function test_assigned_run_grants_stop_when_membership_is_removed(): void
    {
        $user = $this->userWithDynamicRole('PAYROLL_REMOVAL_ROLE', 'payroll.run.approve');
        $this->payroll->runsByUser[(int) $user->id] = [33];
        $this->payroll->memberships[33] = ['payroll.run.approve'];
        $this->payroll->knownRunIds = [33 => true];

        $before = $this->app->make(AssignedRunAuthority::class)
            ->grants((int) $user->id, (int) $user->auth_version, '2026-11-23');
        $this->assertSame([33], $this->concreteAnchors($before));

        $this->payroll->runsByUser[(int) $user->id] = [];

        $after = $this->app->make(AssignedRunAuthority::class)
            ->grants((int) $user->id, (int) $user->auth_version, '2026-11-23');

        // Removal must revoke the concrete run scope immediately. The bare
        // declaration may remain for feature access; it names no run.
        $this->assertSame([], $this->concreteAnchors($after));
    }

    public function test_case_dynamic_anchor_is_not_limited_to_one_role(): void
    {
        $this->assertTrue(AssignedCaseAuthority::allowsParameter($this->dynamicGrant('CASE', 'assigned_case', 'workflow.case.read', 'RECRUITER')));
        $this->assertTrue(AssignedCaseAuthority::allowsParameter($this->dynamicGrant('CASE', 'assigned_case', 'workflow.case.decide', 'HR_SPECIALIST')));

        $this->cases->assignedApprovalCaseIdsByUser[77] = [501];
        $this->cases->memberships[501] = ['workflow.case.decide'];
        $this->cases->knownCaseIds = [501 => true];

        $user = $this->userWithDynamicRole('HR_SPECIALIST', 'workflow.case.decide', anchorType: 'CASE');

        $rows = $this->app->make(AssignedCaseAuthority::class)
            ->grants((int) $user->id, (int) $user->auth_version, '2026-11-23');

        $this->assertSame(
            [],
            $this->concreteAnchors($rows),
            'Unassigned cases must never be expanded into a concrete CASE scope.'
        );
    }

    public function test_dynamic_run_declaration_only_grants_its_own_capability(): void
    {
        $user = $this->userWithDynamicRole('PAYROLL_REVIEW_DYNAMIC', 'payroll.run.review');
        $this->otherDynamicRole('PAYROLL_PREPARE_DECLARATION', 'payroll.run.prepare');

        $this->payroll->runsByUser[(int) $user->id] = [11];
        $this->payroll->memberships[11] = ['payroll.run.review', 'payroll.run.prepare'];
        $this->payroll->knownRunIds = [11 => true];

        $principal = $this->actingAsUser($user);
        $authorizer = app(CapabilityAuthorizer::class);

        $this->assertSame(
            [],
            app(AuthorityBindingRepository::class)->effectiveBindings(
                (int) $user->id,
                'payroll.run.prepare',
                (int) $user->auth_version,
                '2026-11-23',
            ),
            'Another role\'s prepare declaration must not append this user\'s review grant.',
        );
        $this->assertFalse($authorizer->permits($principal, 'payroll.run.prepare', '2026-11-23'));
        $this->assertFalse($authorizer->allows(
            $principal,
            'payroll.run.prepare',
            AnchorRef::payrollRun(11),
            '2026-11-23',
        ));
        $this->assertTrue($authorizer->permits($principal, 'payroll.run.review', '2026-11-23'));
        $this->assertTrue($authorizer->allows(
            $principal,
            'payroll.run.review',
            AnchorRef::payrollRun(11),
            '2026-11-23',
        ));

        $denied = $authorizer->constrain(
            OvertimeRecord::query(),
            $principal,
            'payroll.run.prepare',
            '2026-11-23',
        );
        $this->assertStringContainsString('1 = 0', $denied->toSql());

        $allowed = $authorizer->constrain(
            OvertimeRecord::query(),
            $principal,
            'payroll.run.review',
            '2026-11-23',
        );
        $this->assertStringContainsString('payroll_run_id', $allowed->toSql());
        $this->assertSame([11], $allowed->getBindings());
    }

    private function dynamicGrant(string $anchorType, string $anchorKey, string $capability, string $roleCode): RoleCapability
    {
        return new RoleCapability([
            'role_code' => $roleCode,
            'capability_code' => $capability,
            'anchor_type' => $anchorType,
            'anchor_mode' => 'DYNAMIC',
            'anchor_key' => $anchorKey,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
    }

    private function userWithDynamicRole(string $roleCode, string $capability, string $anchorType = 'PAYROLL_RUN'): User
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = Role::query()->create([
            'code' => $roleCode,
            'name' => 'Synthetic '.$roleCode,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic dynamic anchor role.',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => (string) $role->code,
            'capability_code' => $capability,
            'anchor_type' => $anchorType,
            'anchor_mode' => 'DYNAMIC',
            'anchor_key' => $anchorType === 'CASE'
                ? AssignedCaseAuthority::ANCHOR_KEY
                : AssignedRunAuthority::ANCHOR_KEY,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'granted_by' => null,
            'reason' => 'Synthetic dynamic assignment',
            'auth_version' => (int) $user->auth_version,
            'state' => 'ACTIVE',
        ]);

        return $user;
    }

    private function otherDynamicRole(string $roleCode, string $capability): void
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
            'anchor_type' => 'PAYROLL_RUN',
            'anchor_mode' => 'DYNAMIC',
            'anchor_key' => AssignedRunAuthority::ANCHOR_KEY,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return list<int>
     */
    private function concreteAnchors(array $rows): array
    {
        return array_values(array_map(
            static fn (array $row): int => (int) $row['anchor_id'],
            array_filter($rows, static fn (array $row): bool => $row['anchor_id'] !== null),
        ));
    }
}
