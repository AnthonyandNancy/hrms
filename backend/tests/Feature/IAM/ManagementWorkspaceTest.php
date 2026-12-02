<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\WorkflowTask;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\AllowAllAuthorizer;
use Tests\Support\TestPrincipal;
use Tests\TestCase;

/**
 * V2.5 management workspace: an authenticated account gets authorized
 * management shortcuts without needing an employment link. No personal
 * employee projection is returned.
 */
final class ManagementWorkspaceTest extends TestCase
{
    use RefreshDatabase;

    private FrozenClock $clock;

    protected function setUp(): void
    {
        parent::setUp();

        $this->clock = new FrozenClock('2026-11-23T09:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        $this->app->instance(\App\Shared\Authorization\Authorizer::class, new AllowAllAuthorizer);
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        config()->set('hrms.default_timezone', 'Asia/Shanghai');
    }

    public function test_no_employment_hr_gets_management_shortcuts_and_no_personal_projection(): void
    {
        $user = User::factory()->create(['username' => 'no-employment.hr']);
        $this->grant($user, 'people.employee.read');
        $this->grant($user, 'time.leave.read');
        $this->grant($user, 'workflow.case.read');
        $this->actAs($user, null);

        $response = $this->getJson('/v1/me/workspace')->assertOk();

        $response->assertJsonPath('data.employment_linked', false);
        $response->assertJsonPath('data.actor.userId', (int) $user->id);

        $paths = array_column((array) $response->json('data.shortcuts'), 'path');
        $this->assertContains('/hr/employees', $paths);
        $this->assertContains('/leave', $paths);
        $this->assertContains('/workflow', $paths);

        // No personal employee data, balances, requests or payslips may appear.
        foreach (['profile', 'contract', 'attendanceSummary', 'leaveBalances', 'myRequests', 'payslips'] as $key) {
            $response->assertJsonMissingPath('data.'.$key);
        }

        // A shortcut without its page capability is not advertised.
        $this->assertNotContains('/payroll', $paths);
        $this->assertNotContains('/system/users', $paths);
    }

    public function test_shortcuts_are_derived_from_live_capabilities_not_role_names(): void
    {
        $user = User::factory()->create(['username' => 'mixed.manager']);
        $this->grant($user, 'payroll.run.read');
        $this->actAs($user, 999);

        $paths = array_column((array) $this->getJson('/v1/me/workspace')->assertOk()->json('data.shortcuts'), 'path');

        $this->assertContains('/payroll', $paths);
        $this->assertNotContains('/hr/employees', $paths);
        $this->assertNotContains('/system/audit', $paths);
    }

    public function test_notice_feed_requires_the_notice_read_capability(): void
    {
        $user = User::factory()->create(['username' => 'account.only']);
        $this->actAs($user, null);

        $this->getJson('/v1/me/workspace')
            ->assertOk()
            ->assertJsonPath('data.notices', [])
            ->assertJsonPath('data.shortcuts', []);
    }

    public function test_workspace_requires_authentication(): void
    {
        $this->forgetPrincipal();

        $this->getJson('/v1/me/workspace')->assertUnauthorized();
    }

    public function test_my_tasks_remain_assignee_scoped_and_not_request_controlled(): void
    {
        $first = User::factory()->create();
        $second = User::factory()->create();
        $this->task($first, 'CASE-FIRST', '合成管理待办 A');
        $this->task($second, 'CASE-SECOND', '合成管理待办 B');

        $this->actAs($first, null);
        $this->getJson('/v1/tasks/my?assignee_user_id='.(int) $second->id)
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.case_no', 'CASE-FIRST')
            ->assertJsonMissing(['case_no' => 'CASE-SECOND']);
    }

    private function actAs(User $user, ?int $employmentId): void
    {
        $principal = new TestPrincipal(
            userId: (int) $user->id,
            employmentId: $employmentId,
            authVersion: (int) $user->auth_version,
        );

        $this->app->instance(Principal::class, $principal);
        $this->app->instance(\App\Shared\Auth\AuthenticatedPrincipal::class, $principal);
        $this->app->make(AuthenticationContext::class)->set($principal);
    }

    private function forgetPrincipal(): void
    {
        $this->app->forgetInstance(Principal::class);
        $this->app->forgetInstance(\App\Shared\Auth\AuthenticatedPrincipal::class);
        $this->app->make(AuthenticationContext::class)->clear();
    }

    private function grant(User $user, string $capability): void
    {
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => $capability,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
    }

    private function task(User $assignee, string $caseNo, string $title): WorkflowTask
    {
        $case = CaseModel::query()->create([
            'case_no' => $caseNo,
            'type' => 'leave.request',
            'subject_type' => 'employment',
            'subject_id' => 1,
            'title' => $title,
            'payload_json' => [],
            'status' => 'SUBMITTED',
            'effect_status' => 'NONE',
            'requester_user_id' => (int) $assignee->id,
            'template_id' => null,
            'template_version' => 1,
            'template_snapshot_json' => [],
            'business_date' => '2026-11-23',
            'submitted_at' => $this->clock->now(),
            'closed_at' => null,
        ]);

        return WorkflowTask::query()->create([
            'case_id' => (int) $case->id,
            'node_key' => 'manager_approval',
            'assignee_user_id' => (int) $assignee->id,
            'status' => 'PENDING',
            'due_at' => '2026-11-24T09:00:00Z',
            'acted_at' => null,
            'created_at' => $this->clock->now(),
        ]);
    }
}
