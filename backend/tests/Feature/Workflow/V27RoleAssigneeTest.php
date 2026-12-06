<?php

declare(strict_types=1);

namespace Tests\Feature\Workflow;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\IamAssigneeDirectory;
use App\Modules\Workflow\Authorization\EloquentCaseMembershipDirectory;
use App\Modules\Workflow\Models\CaseModel;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use Illuminate\Support\Facades\Cache;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\PeopleTestCase;
use Tests\Support\TestPrincipal;

final class V27RoleAssigneeTest extends PeopleTestCase
{
    /**
     * @param  array<string, mixed>  $userData
     * @param  array<string, mixed>  $roleData
     * @param  array<string, mixed>  $bindingData
     */
    #[DataProvider('membershipCases')]
    public function test_role_assignees_are_limited_to_effective_role_membership(
        bool $effective,
        array $userData = [],
        array $roleData = [],
        array $bindingData = [],
    ): void {
        $user = User::factory()->create($userData + ['auth_version' => 3]);
        $role = Role::query()->create($roleData + ['code' => 'V27_ASSIGNEE_TEST', 'name' => 'Synthetic assignee role', 'purpose' => 'Test']);
        UserRole::query()->create($bindingData + [
            'user_id' => $user->id,
            'role_code' => $role->code,
            'valid_from' => '2026-11-20 00:00:00',
            'valid_to' => '2026-11-26 00:00:00',
            'auth_version' => 3,
            'reason' => 'Synthetic test binding',
        ]);

        $directory = app(IamAssigneeDirectory::class);

        $this->assertSame(
            $effective ? [$user->id] : [],
            $directory->userIdsWithRole($role->code, '2026-11-24'),
        );
    }

    public function test_assigned_case_authority_follows_live_task_and_role(): void
    {
        $approver = User::factory()->create(['auth_version' => 3]);
        $replacement = User::factory()->create();
        Role::query()->create(['code' => 'HR_ADMIN', 'name' => 'Synthetic HR role', 'purpose' => 'Test']);
        $grant = RoleCapability::query()->create([
            'role_code' => 'HR_ADMIN',
            'capability_code' => 'workflow.case.decide',
            'anchor_type' => 'CASE',
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
        ]);
        $binding = UserRole::query()->create([
            'user_id' => $approver->id,
            'role_code' => 'HR_ADMIN',
            'valid_from' => '2026-11-20 00:00:00',
            'valid_to' => '2026-11-24 00:00:00',
            'auth_version' => 3,
            'reason' => 'Synthetic test binding',
        ]);
        $case = CaseModel::query()->create([
            'case_no' => 'SYNTHETIC-APPROVAL-001',
            'type' => 'ONBOARDING',
            'subject_type' => 'person',
            'title' => 'Synthetic onboarding',
            'payload_json' => [],
            'status' => 'SUBMITTED',
            'requester_user_id' => $replacement->id,
            'template_version' => 1,
            'template_snapshot_json' => [
                'code' => 'lifecycle.onboarding',
                'nodes' => [[
                    'key' => 'hr',
                    'type' => 'APPROVAL',
                    'assignee_rule' => ['type' => 'ROLE', 'role_code' => 'HR_ADMIN'],
                ]],
            ],
            'business_date' => '2026-11-23',
        ]);
        $case->instance()->create([
            'current_node_key' => 'hr',
            'status' => 'RUNNING',
            'started_at' => '2026-11-23 01:00:00',
        ]);
        $this->app->bind(CaseMembershipDirectory::class, EloquentCaseMembershipDirectory::class);
        $authorizer = app(CapabilityAuthorizer::class);
        $principal = new TestPrincipal($approver->id, authVersion: 3);
        $capability = 'workflow.case.decide';
        $scope = new AnchorRef(AnchorType::CASE, $case->id);
        $date = '2026-11-23';

        $this->assertFalse($authorizer->allows($principal, $capability, $scope, $date));
        $task = $case->tasks()->create([
            'node_key' => 'hr',
            'assignee_user_id' => $approver->id,
            'status' => 'PENDING',
        ]);
        $this->assertFalse($authorizer->allows($principal, $capability, $scope, $date));

        // The declaration is now dynamic: membership expands to the user's cases.
        $grant->update(['anchor_mode' => 'DYNAMIC', 'anchor_key' => 'assigned_case']);
        $this->assertTrue($authorizer->allows($principal, $capability, $scope, $date));
        $this->assertFalse($authorizer->allows($principal, $capability, new AnchorRef(AnchorType::CASE, $case->id + 1), $date));
        // Feature access follows the capability grant, as in RuoYi's @ss.hasPermi.
        $this->assertTrue($authorizer->permits($principal, $capability, $date));
        $this->assertFalse($authorizer->allows($principal, $capability, $scope, '2026-11-24'));

        $task->update(['assignee_user_id' => $replacement->id]);
        $this->assertFalse($authorizer->allows($principal, $capability, $scope, $date));
        $task->update(['assignee_user_id' => $approver->id]);
        $case->update(['status' => 'WITHDRAWN']);
        $this->assertFalse($authorizer->allows($principal, $capability, $scope, $date));
        $case->update(['status' => 'SUBMITTED']);
        $binding->update(['state' => 'REVOKED']);
        $this->assertFalse($authorizer->allows($principal, $capability, $scope, $date));

        AuthorityBinding::factory()->create([
            'principal_id' => $approver->id,
            'auth_version' => 3,
            'capability_code' => $capability,
            'anchor_type' => 'CASE',
            'anchor_id' => $case->id + 1,
            'anchor_key' => $case->id + 1,
            'valid_from' => '2026-11-20 00:00:00',
            'valid_to' => null,
        ]);
        Cache::flush();
        $this->assertTrue($authorizer->permits($principal, $capability, $date));
        $this->actAs($approver->id);
        $this->app->instance(Principal::class, $principal);
        $this->app->instance(Authorizer::class, $authorizer);
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);

        $this->postJson("/v1/cases/{$case->id}/decisions", ['action' => 'APPROVE'], [
            'Idempotency-Key' => 'other-case-grant-cannot-authorize',
        ])->assertForbidden()->assertJsonPath('data.anchor_type', 'CASE');
        $this->assertDatabaseCount('decisions', 0);
    }

    /** @return iterable<string, list<mixed>> */
    public static function membershipCases(): iterable
    {
        yield 'role expires on the current UTC date' => [false, [], ['expires_at' => '2026-11-23 01:00:01']];
        yield 'current version on requested day' => [true, [], ['expires_at' => '2026-11-25 00:00:00']];
        yield 'old auth version' => [false, [], [], ['auth_version' => 2]];
        yield 'disabled user' => [false, ['status' => User::STATUS_DISABLED]];
        yield 'disabled role' => [false, [], ['status' => 'DISABLED']];
        yield 'role expiry at current instant' => [false, [], ['expires_at' => '2026-11-23 01:00:00']];
        yield 'role expired before current instant' => [false, [], ['expires_at' => '2026-11-23 00:59:59']];
        yield 'binding ending tomorrow remains active on the current UTC date' => [true, [], [], ['valid_to' => '2026-11-24 00:00:00']];
        yield 'binding starts at end of requested day' => [false, [], [], ['valid_from' => '2026-11-25 00:00:00']];
        yield 'open-ended binding' => [true, [], [], ['valid_to' => null]];
        yield 'revoked state' => [false, [], [], ['state' => 'REVOKED']];
        yield 'revocation timestamp' => [false, [], [], ['revoked_at' => '2026-11-23 00:00:00']];
    }
}
