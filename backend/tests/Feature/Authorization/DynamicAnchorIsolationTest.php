<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Authorization\AssignedCaseAuthority;
use App\Modules\IAM\Authorization\AssignedRunAuthority;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Support\Facades\DB;
use Tests\Support\AuthorizationMatrixScenario;

/**
 * R25 BUG-0217: a dynamic declaration on another role must not open a route
 * capability for a user who only holds a different dynamic capability.
 */
final class DynamicAnchorIsolationTest extends AuthorizationMatrixScenario
{
    public function test_payroll_reviewer_cannot_create_a_run_from_an_unassigned_prepare_declaration(): void
    {
        $reviewer = $this->dynamicUser(
            'R25_PAYROLL_REVIEWER',
            'payroll.run.review',
            'PAYROLL_RUN',
            AssignedRunAuthority::ANCHOR_KEY,
        );
        $this->unassignedDynamicRole(
            'R25_PAYROLL_PREPARE_DECLARATION',
            'payroll.run.prepare',
            'PAYROLL_RUN',
            AssignedRunAuthority::ANCHOR_KEY,
        );
        $this->loginAs($reviewer);

        $before = DB::table('payroll_runs')->count();

        $this->postJson('/v1/payroll/runs', [])
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'CAPABILITY_DENIED')
            ->assertJsonPath('data.capability', 'payroll.run.prepare');

        $this->assertSame($before, DB::table('payroll_runs')->count());
    }

    public function test_recruiter_cannot_create_a_delegation_from_an_unassigned_decide_declaration(): void
    {
        $recruiter = $this->dynamicUser(
            'R25_RECRUITER_READ',
            'workflow.case.read',
            'CASE',
            AssignedCaseAuthority::ANCHOR_KEY,
        );
        $this->unassignedDynamicRole(
            'R25_RECRUITER_DECIDE_DECLARATION',
            'workflow.case.decide',
            'CASE',
            AssignedCaseAuthority::ANCHOR_KEY,
        );
        $this->loginAs($recruiter);

        $before = DB::table('workflow_delegations')->count();

        $this->postJson('/v1/delegations', [])
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'CAPABILITY_DENIED')
            ->assertJsonPath('data.capability', 'workflow.case.decide');

        $this->assertSame($before, DB::table('workflow_delegations')->count());
    }

    public function test_recruiter_cannot_approve_overtime_from_an_unassigned_decide_declaration(): void
    {
        $recruiter = $this->dynamicUser(
            'R25_RECRUITER_OVERTIME_READ',
            'workflow.case.read',
            'CASE',
            AssignedCaseAuthority::ANCHOR_KEY,
        );
        $this->unassignedDynamicRole(
            'R25_RECRUITER_OVERTIME_DECIDE_DECLARATION',
            'workflow.case.decide',
            'CASE',
            AssignedCaseAuthority::ANCHOR_KEY,
        );
        $this->loginAs($recruiter);

        $before = DB::table('overtime_requests')->count();

        $this->postJson('/v1/time/overtime/requests/999999/approve', [])
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'CAPABILITY_DENIED')
            ->assertJsonPath('data.capability', 'workflow.case.decide');

        $this->assertSame($before, DB::table('overtime_requests')->count());
    }

    public function test_payroll_reviewer_cannot_settle_overtime_from_an_unassigned_settle_declaration(): void
    {
        $reviewer = $this->dynamicUser(
            'R25_OVERTIME_SETTLE_REVIEWER',
            'payroll.run.review',
            'PAYROLL_RUN',
            AssignedRunAuthority::ANCHOR_KEY,
        );
        $this->unassignedDynamicRole(
            'R25_OVERTIME_SETTLE_DECLARATION',
            'time.overtime.settle',
            'PAYROLL_RUN',
            AssignedRunAuthority::ANCHOR_KEY,
        );
        $this->loginAs($reviewer);

        $before = DB::table('overtime_settlements')->count();

        $this->postJson('/v1/overtime/records/999999/settlements', [])
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'CAPABILITY_DENIED')
            ->assertJsonPath('data.capability', 'time.overtime.settle');

        $this->assertSame($before, DB::table('overtime_settlements')->count());
    }

    private function dynamicUser(
        string $roleCode,
        string $capability,
        string $anchorType,
        string $anchorKey,
    ): User {
        $this->createRoleWithDynamicCapability($roleCode, $capability, $anchorType, $anchorKey);

        $user = User::factory()->create(['auth_version' => 1]);
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $roleCode,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'granted_by' => null,
            'reason' => 'Synthetic R25 dynamic anchor role.',
            'auth_version' => (int) $user->auth_version,
            'state' => 'ACTIVE',
        ]);

        return $user;
    }

    private function unassignedDynamicRole(
        string $roleCode,
        string $capability,
        string $anchorType,
        string $anchorKey,
    ): void {
        $this->createRoleWithDynamicCapability($roleCode, $capability, $anchorType, $anchorKey);
    }

    private function createRoleWithDynamicCapability(
        string $roleCode,
        string $capability,
        string $anchorType,
        string $anchorKey,
    ): void {
        Role::query()->create([
            'code' => $roleCode,
            'name' => 'Synthetic '.$roleCode,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic R25 dynamic anchor isolation.',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $roleCode,
            'capability_code' => $capability,
            'anchor_type' => $anchorType,
            'anchor_mode' => 'DYNAMIC',
            'anchor_key' => $anchorKey,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
    }
}
