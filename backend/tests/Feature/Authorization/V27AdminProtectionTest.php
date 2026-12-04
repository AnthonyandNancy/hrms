<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\AdminProtectionGuard;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Exceptions\DomainException;

/**
 * Step 6 anti-escalation and last-SUPER_ADMIN invariants.
 *
 * Ceilings compare the concrete anchor identity, field profile and validity
 * window. Last-admin protection applies only to a genuinely usable protected
 * SUPER_ADMIN, not to an ordinary role manager or a detached role row.
 */
final class V27AdminProtectionTest extends AuthorizationTestSupport
{
    public function test_org_unit_admin_cannot_grant_a_different_org_unit(): void
    {
        $actor = $this->actorWithBinding('iam.role.manage', AnchorType::ORG_UNIT, 7);
        $this->organization->knownUnits[7] = true;
        $this->organization->knownUnits[8] = true;
        $guard = app(AdminProtectionGuard::class);

        $guard->assertGrantWithinActorCeiling(
            (int) $actor->id,
            'iam.role.manage',
            AnchorType::ORG_UNIT->value,
            FieldProfile::P1_INTERNAL->value,
            7,
            '2026-02-01 00:00:00',
            '2026-12-31 00:00:00',
        );
        $this->addToAssertionCount(1);

        $this->expectDomainFailure(
            static fn () => $guard->assertGrantWithinActorCeiling(
                (int) $actor->id,
                'iam.role.manage',
                AnchorType::ORG_UNIT->value,
                FieldProfile::P1_INTERNAL->value,
                8,
                '2026-02-01 00:00:00',
                '2026-12-31 00:00:00',
            ),
            AdminProtectionGuard::REASON_ESCALATION,
            403,
        );
    }

    public function test_org_subtree_admin_may_grant_a_real_descendant_only(): void
    {
        $actor = $this->actorWithBinding('people.employee.read', AnchorType::ORG_SUBTREE, 10);
        $this->organization->knownUnits[10] = true;
        $this->organization->knownUnits[11] = true;
        $this->organization->descendants[10] = [10, 11];
        $guard = app(AdminProtectionGuard::class);

        $guard->assertGrantWithinActorCeiling(
            (int) $actor->id,
            'people.employee.read',
            AnchorType::ORG_UNIT->value,
            FieldProfile::P1_INTERNAL->value,
            11,
        );
        $this->addToAssertionCount(1);

        $this->expectDomainFailure(
            static fn () => $guard->assertGrantWithinActorCeiling(
                (int) $actor->id,
                'people.employee.read',
                AnchorType::ORG_UNIT->value,
                FieldProfile::P1_INTERNAL->value,
                12,
            ),
            AdminProtectionGuard::REASON_ESCALATION,
            403,
        );
    }

    public function test_company_admin_cannot_escalate_field_profile_or_validity_window(): void
    {
        $actor = $this->actorWithBinding('iam.role.manage', AnchorType::COMPANY, null);
        $guard = app(AdminProtectionGuard::class);

        $this->expectDomainFailure(
            static fn () => $guard->assertGrantWithinActorCeiling(
                (int) $actor->id,
                'iam.role.manage',
                AnchorType::COMPANY->value,
                FieldProfile::P2_SENSITIVE->value,
            ),
            AdminProtectionGuard::REASON_ESCALATION,
            403,
        );

        $this->expectDomainFailure(
            static fn () => $guard->assertGrantWithinActorCeiling(
                (int) $actor->id,
                'iam.role.manage',
                AnchorType::COMPANY->value,
                FieldProfile::P1_INTERNAL->value,
                null,
                '2026-01-01 00:00:00',
                '2027-06-01 00:00:00',
            ),
            AdminProtectionGuard::REASON_ESCALATION,
            403,
        );

        $this->expectDomainFailure(
            static fn () => $guard->assertGrantWithinActorCeiling(
                (int) $actor->id,
                'iam.role.manage',
                AnchorType::COMPANY->value,
                FieldProfile::P1_INTERNAL->value,
                null,
                '2025-01-01 00:00:00',
                '2026-12-31 00:00:00',
            ),
            AdminProtectionGuard::REASON_ESCALATION,
            403,
        );
    }

    public function test_open_ended_delegation_must_start_within_the_actor_grant(): void
    {
        $actor = $this->actorWithBinding('iam.role.manage', AnchorType::COMPANY, null, validTo: null);
        $guard = app(AdminProtectionGuard::class);

        $this->expectDomainFailure(
            static fn () => $guard->assertGrantWithinActorCeiling(
                (int) $actor->id,
                'iam.role.manage',
                AnchorType::COMPANY->value,
                FieldProfile::P1_INTERNAL->value,
                validFrom: '2025-12-31',
            ),
            AdminProtectionGuard::REASON_ESCALATION,
            403,
        );

        $guard->assertGrantWithinActorCeiling(
            (int) $actor->id,
            'iam.role.manage',
            AnchorType::COMPANY->value,
            FieldProfile::P1_INTERNAL->value,
            validFrom: '2026-01-01',
        );
    }

    public function test_case_and_payroll_binding_require_a_real_membership_identity(): void
    {
        $caseActor = $this->actorWithBinding('workflow.case.decide', AnchorType::CASE, 60);
        $this->cases->casesByUser[(int) $caseActor->id] = [60];
        $this->cases->memberships[60] = ['workflow.case.decide'];
        $guard = app(AdminProtectionGuard::class);

        $guard->assertGrantWithinActorCeiling(
            (int) $caseActor->id,
            'workflow.case.decide',
            AnchorType::CASE->value,
            FieldProfile::P1_INTERNAL->value,
            60,
        );
        $this->addToAssertionCount(1);

        $this->expectDomainFailure(
            static fn () => $guard->assertGrantWithinActorCeiling(
                (int) $caseActor->id,
                'workflow.case.decide',
                AnchorType::CASE->value,
                FieldProfile::P1_INTERNAL->value,
                61,
            ),
            AdminProtectionGuard::REASON_ESCALATION,
            403,
        );

        $payrollActor = $this->actorWithBinding(
            'payroll.run.review',
            AnchorType::PAYROLL_RUN,
            70,
            profile: FieldProfile::P2_SENSITIVE,
        );
        $this->payroll->runsByUser[(int) $payrollActor->id] = [70];
        $this->payroll->memberships[70] = ['payroll.run.review'];

        $guard->assertGrantWithinActorCeiling(
            (int) $payrollActor->id,
            'payroll.run.review',
            AnchorType::PAYROLL_RUN->value,
            FieldProfile::P2_SENSITIVE->value,
            70,
        );
        $this->addToAssertionCount(1);

        $this->expectDomainFailure(
            static fn () => $guard->assertGrantWithinActorCeiling(
                (int) $payrollActor->id,
                'payroll.run.review',
                AnchorType::PAYROLL_RUN->value,
                FieldProfile::P2_SENSITIVE->value,
                71,
            ),
            AdminProtectionGuard::REASON_ESCALATION,
            403,
        );
    }

    public function test_company_admin_cannot_grant_a_nonexistent_org_unit(): void
    {
        $actor = $this->actorWithBinding('iam.role.manage', AnchorType::COMPANY, null);

        $this->expectDomainFailure(
            static fn () => app(AdminProtectionGuard::class)->assertGrantWithinActorCeiling(
                (int) $actor->id,
                'iam.role.manage',
                AnchorType::ORG_UNIT->value,
                FieldProfile::P1_INTERNAL->value,
                999,
            ),
            AdminProtectionGuard::REASON_ESCALATION,
            403,
        );
    }

    public function test_only_a_usable_super_admin_may_grant_the_wildcard_or_super_admin_role(): void
    {
        $detachedWildcard = $this->actorWithBinding(CapabilityWildcard::WILDCARD, AnchorType::COMPANY, null);
        $guard = app(AdminProtectionGuard::class);

        $this->expectDomainFailure(
            static fn () => $guard->assertRoleGrantAllowed((int) $detachedWildcard->id, 'SUPER_ADMIN'),
            AdminProtectionGuard::REASON_SUPER_ADMIN,
            403,
        );

        $this->expectDomainFailure(
            static fn () => $guard->assertGrantWithinActorCeiling(
                (int) $detachedWildcard->id,
                CapabilityWildcard::WILDCARD,
                AnchorType::COMPANY->value,
                FieldProfile::P3_RESTRICTED->value,
            ),
            AdminProtectionGuard::REASON_ESCALATION,
            403,
        );

        $superAdmin = $this->usableSuperAdmin('synthetic.super.one');
        $guard->assertRoleGrantAllowed((int) $superAdmin->id, 'SUPER_ADMIN');
        $guard->assertGrantWithinActorCeiling(
            (int) $superAdmin->id,
            CapabilityWildcard::WILDCARD,
            AnchorType::COMPANY->value,
            FieldProfile::P3_RESTRICTED->value,
        );
        $this->addToAssertionCount(2);
    }

    public function test_last_usable_super_admin_cannot_be_disabled(): void
    {
        $superAdmin = $this->usableSuperAdmin('synthetic.super.one');
        $guard = app(AdminProtectionGuard::class);

        $this->expectDomainFailure(
            static fn () => $guard->assertNotLastSuperAdmin((int) $superAdmin->id, 'DISABLE'),
            AdminProtectionGuard::REASON_LAST_ADMIN,
            422,
        );

        $this->usableSuperAdmin('synthetic.super.two');
        $guard->assertNotLastSuperAdmin((int) $superAdmin->id, 'DISABLE');
        $this->addToAssertionCount(1);
    }

    public function test_last_usable_super_admin_role_cannot_be_revoked_or_self_demoted(): void
    {
        $superAdmin = $this->usableSuperAdmin('synthetic.super.one');
        $userRole = UserRole::query()
            ->where('user_id', (int) $superAdmin->id)
            ->where('role_code', 'SUPER_ADMIN')
            ->sole();
        $guard = app(AdminProtectionGuard::class);

        $this->expectDomainFailure(
            static fn () => $guard->assertNotLastSuperAdminRoleRemoval(
                (int) $superAdmin->id,
                [(int) $userRole->id],
                (int) $superAdmin->id,
            ),
            AdminProtectionGuard::REASON_LAST_ADMIN,
            422,
        );

        $this->usableSuperAdmin('synthetic.super.two');
        $guard->assertNotLastSuperAdminRoleRemoval(
            (int) $superAdmin->id,
            [(int) $userRole->id],
            (int) $superAdmin->id,
        );
        $this->addToAssertionCount(1);
    }

    public function test_super_admin_role_without_a_current_wildcard_is_not_usable(): void
    {
        $onlyUsable = $this->usableSuperAdmin('synthetic.super.one');
        $detached = $this->usableSuperAdmin('synthetic.super.two');
        AuthorityBinding::query()
            ->where('principal_id', (int) $detached->id)
            ->where('capability_code', CapabilityWildcard::WILDCARD)
            ->update(['valid_to' => '2026-01-01 00:00:00']);

        $this->expectDomainFailure(
            static fn () => app(AdminProtectionGuard::class)->assertNotLastSuperAdmin(
                (int) $onlyUsable->id,
                'DISABLE',
            ),
            AdminProtectionGuard::REASON_LAST_ADMIN,
            422,
        );
    }

    public function test_inactive_user_revoked_assignment_and_inactive_role_are_not_usable_super_admins(): void
    {
        $onlyUsable = $this->usableSuperAdmin('synthetic.super.one');
        $disabled = $this->usableSuperAdmin('synthetic.super.two');
        $disabled->forceFill(['status' => User::STATUS_DISABLED])->save();
        $revoked = $this->usableSuperAdmin('synthetic.super.three');
        UserRole::query()
            ->where('user_id', (int) $revoked->id)
            ->where('role_code', 'SUPER_ADMIN')
            ->update(['state' => 'REVOKED']);

        $this->expectDomainFailure(
            static fn () => app(AdminProtectionGuard::class)->assertNotLastSuperAdmin(
                (int) $onlyUsable->id,
                'DISABLE',
            ),
            AdminProtectionGuard::REASON_LAST_ADMIN,
            422,
        );

        $guard = app(AdminProtectionGuard::class);
        $this->assertTrue($guard->isSuperAdmin((int) $onlyUsable->id));

        Role::query()->whereKey('SUPER_ADMIN')->update(['status' => 'SUSPENDED']);
        $this->assertFalse($guard->isSuperAdmin((int) $onlyUsable->id));

        Role::query()->whereKey('SUPER_ADMIN')->update(['status' => 'ACTIVE']);
        $onlyUsable->forceFill(['status' => User::STATUS_DISABLED])->save();
        $this->assertFalse($guard->isSuperAdmin((int) $onlyUsable->id));
    }

    public function test_an_ordinary_role_manager_is_not_a_protected_admin(): void
    {
        $roleManager = $this->actorWithBinding('iam.role.manage', AnchorType::COMPANY, null);
        $guard = app(AdminProtectionGuard::class);

        $guard->assertNotLastAdminDisable((int) $roleManager->id);
        $this->addToAssertionCount(1);
    }

    public function test_anchor_coverage_rejects_a_revoked_source_role_binding(): void
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        $role = Role::query()->create([
            'code' => 'REVOKED_SOURCE_ROLE',
            'name' => 'Synthetic revoked source role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic role for stale source coverage.',
            'expires_at' => null,
        ]);
        $userRole = UserRole::query()->create([
            'user_id' => (int) $actor->id,
            'role_code' => $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2029-12-31 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic revoked source assignment.',
            'auth_version' => 1,
            'state' => 'REVOKED',
        ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::ORG_UNIT, 7, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'iam.role.manage',
                'source_type' => 'ROLE',
                'source_binding_key' => (string) $userRole->binding_key,
                'purpose_code' => 'ROLE_REVOKED_SOURCE_ROLE',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2029-12-31 00:00:00',
            ]);
        $this->organization->knownUnits[7] = true;

        $this->expectDomainFailure(
            static fn () => app(AdminProtectionGuard::class)->assertGrantWithinActorCeiling(
                (int) $actor->id,
                'iam.role.manage',
                AnchorType::ORG_UNIT->value,
                FieldProfile::P1_INTERNAL->value,
                7,
            ),
            AdminProtectionGuard::REASON_ESCALATION,
            403,
        );
    }

    public function test_role_sourced_wildcard_must_come_from_the_protected_super_admin_assignment(): void
    {
        $superRole = Role::query()->create([
            'code' => 'SUPER_ADMIN',
            'name' => 'Super administrator',
            'kind' => 'PROTECTED',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic protected super administrator role.',
            'expires_at' => null,
        ]);
        $ordinaryRole = Role::query()->create([
            'code' => 'ORDINARY_WILDCARD_SOURCE',
            'name' => 'Ordinary wildcard source',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic ordinary role that must not source a super wildcard.',
            'expires_at' => null,
        ]);
        $user = User::factory()->create(['auth_version' => 1]);
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => (string) $superRole->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2029-12-31 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic super-admin assignment.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
        ]);
        $ordinaryRoleBinding = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => (string) $ordinaryRole->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2029-12-31 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic ordinary assignment.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
        ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'source_type' => 'ROLE',
                'source_binding_key' => (string) $ordinaryRoleBinding->binding_key,
                'purpose_code' => 'ROLE_ORDINARY_WILDCARD_SOURCE',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2029-12-31 00:00:00',
            ]);

        $this->assertFalse(app(AdminProtectionGuard::class)->isSuperAdmin((int) $user->id));
    }

    public function test_empty_source_role_wildcard_requires_an_active_protected_super_admin_assignment(): void
    {
        $guard = app(AdminProtectionGuard::class);

        foreach ([
            ['EMPTY_SOURCE_ORDINARY', 'NORMAL', false],
            ['SUPER_ADMIN', 'PROTECTED', true],
        ] as [$roleCode, $kind, $expected]) {
            $role = Role::query()->create([
                'code' => $roleCode,
                'name' => 'Synthetic '.$roleCode,
                'kind' => $kind,
                'status' => 'ACTIVE',
                'version' => 1,
                'owner' => null,
                'purpose' => 'Synthetic empty-source wildcard provenance role.',
                'expires_at' => null,
            ]);
            $user = User::factory()->create(['auth_version' => 1]);
            UserRole::query()->create([
                'user_id' => (int) $user->id,
                'role_code' => (string) $role->code,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2029-12-31 00:00:00',
                'granted_by' => null,
                'reason' => 'Synthetic empty-source wildcard.',
                'auth_version' => 1,
                'state' => 'ACTIVE',
            ]);
            AuthorityBinding::factory()
                ->forPrincipal((int) $user->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
                ->create([
                    'capability_code' => CapabilityWildcard::WILDCARD,
                    'source_type' => 'ROLE',
                    'source_binding_key' => '',
                    'purpose_code' => 'ROLE_'.$roleCode,
                    'valid_from' => '2026-01-01 00:00:00',
                    'valid_to' => '2029-12-31 00:00:00',
                ]);

            $this->assertSame($expected, $guard->isSuperAdmin((int) $user->id));
        }
    }

    public function test_mixed_empty_source_ordinary_wildcard_does_not_count_with_a_valid_protected_assignment(): void
    {
        $ordinary = Role::query()->create([
            'code' => 'EMPTY_SOURCE_ORDINARY',
            'name' => 'Synthetic ordinary role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic ordinary wildcard source role.',
            'expires_at' => null,
        ]);
        $protected = Role::query()->create([
            'code' => 'SUPER_ADMIN',
            'name' => 'Synthetic protected role',
            'kind' => 'PROTECTED',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => null,
            'purpose' => 'Synthetic protected wildcard source role.',
            'expires_at' => null,
        ]);
        $user = User::factory()->create(['auth_version' => 1]);

        foreach ([$ordinary, $protected] as $role) {
            UserRole::query()->create([
                'user_id' => (int) $user->id,
                'role_code' => (string) $role->code,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2029-12-31 00:00:00',
                'granted_by' => null,
                'reason' => 'Synthetic mixed assignment.',
                'auth_version' => 1,
                'state' => 'ACTIVE',
            ]);
        }

        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'source_type' => 'ROLE',
                'source_binding_key' => '',
                'purpose_code' => 'ROLE_'.$ordinary->code,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2029-12-31 00:00:00',
            ]);

        $guard = app(AdminProtectionGuard::class);
        $this->assertFalse($guard->isSuperAdmin((int) $user->id));

        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'source_type' => 'ROLE',
                'source_binding_key' => '',
                'purpose_code' => 'ROLE_'.$protected->code,
                'valid_from' => '2026-02-01 00:00:00',
                'valid_to' => '2029-12-31 00:00:00',
            ]);

        $this->assertTrue($guard->isSuperAdmin((int) $user->id));
    }

    private function actorWithBinding(
        string $capability,
        AnchorType $anchor,
        ?int $anchorId,
        string $validFrom = '2026-01-01 00:00:00',
        ?string $validTo = '2026-12-31 00:00:00',
        FieldProfile $profile = FieldProfile::P1_INTERNAL,
    ): User {
        $user = User::factory()->create(['auth_version' => 1]);

        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor($anchor, $anchorId, $profile)
            ->create([
                'capability_code' => $capability,
                'source_type' => 'MANUAL',
                'purpose_code' => 'TEST',
                'valid_from' => $validFrom,
                'valid_to' => $validTo,
            ]);

        return $user;
    }

    private function usableSuperAdmin(string $username): User
    {
        $role = Role::query()->firstOrCreate(
            ['code' => 'SUPER_ADMIN'],
            [
                'name' => 'Super administrator',
                'kind' => 'PROTECTED',
                'status' => 'ACTIVE',
                'version' => 1,
                'owner' => null,
                'purpose' => 'Synthetic protected super administrator role.',
                'expires_at' => null,
            ],
        );

        if (! $role->wasRecentlyCreated) {
            $role->forceFill(['kind' => 'PROTECTED', 'status' => 'ACTIVE'])->save();
        }

        RoleCapability::query()->firstOrCreate(
            [
                'role_code' => 'SUPER_ADMIN',
                'capability_code' => CapabilityWildcard::WILDCARD,
                'anchor_type' => AnchorType::COMPANY->value,
                'anchor_mode' => 'FIXED',
                'anchor_key' => '0',
            ],
            [
                'anchor_id' => null,
                'field_profile' => FieldProfile::P3_RESTRICTED->value,
            ],
        );

        $user = User::factory()->create([
            'username' => $username,
            'auth_version' => 1,
        ]);
        $userRole = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'SUPER_ADMIN',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2029-12-31 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic protected super administrator',
            'auth_version' => 1,
            'state' => 'ACTIVE',
        ]);

        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'source_type' => 'ROLE',
                'source_binding_key' => (string) $userRole->binding_key,
                'purpose_code' => 'ROLE_SUPER_ADMIN',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2029-12-31 00:00:00',
            ]);

        return $user;
    }

    private function expectDomainFailure(callable $operation, string $reason, int $status): void
    {
        try {
            $operation();
        } catch (DomainException $exception) {
            $this->assertSame($reason, $exception->details()['reason'] ?? null);
            $this->assertSame($status, $exception->errorCode()->status());

            return;
        }

        $this->fail("Expected {$reason} ({$status}).");
    }
}
