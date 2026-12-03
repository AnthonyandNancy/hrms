<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Auth\AuthenticatedPrincipal;
use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\AllowAllAuthorizer;
use Tests\Support\SeedsCapabilityStates;
use Tests\TestCase;

/**
 * /v1/me/workspace is a management workbench. It must not compose a personal
 * employee projection or require an employee link, and it must not invent
 * shortcuts for capabilities the caller does not hold.
 */
final class ManagementWorkspaceProjectionTest extends TestCase
{
    use RefreshDatabase;
    use SeedsCapabilityStates;

    private FrozenClock $clock;

    protected function setUp(): void
    {
        parent::setUp();

        $this->clock = new FrozenClock(CarbonImmutable::parse('2026-11-23T09:00:00Z', 'UTC'));
        $this->app->instance(Clock::class, $this->clock);
        $this->app->instance(\App\Shared\Authorization\Authorizer::class, new AllowAllAuthorizer);
        $this->seedActiveCapabilityStates();
    }

    public function test_workspace_projects_management_shortcuts_and_not_employment_terms(): void
    {
        $user = User::factory()->create(['username' => 'hr.workbench']);
        $this->grant($user, 'people.employee.read');
        $this->grant($user, 'people.contract.read');
        $this->grant($user, 'time.attendance.read');
        $this->actAs($user, 7);

        $response = $this->getJson('/v1/me/workspace')->assertOk();

        $response->assertJsonPath('data.employment_linked', true);
        $response->assertJsonPath('data.actor.username', 'hr.workbench');
        $response->assertJsonStructure([
            'data' => [
                'employment_linked',
                'actor' => ['userId', 'username', 'roles'],
                'businessDate',
                'shortcuts',
                'notices',
                'freshness',
            ],
        ]);

        $paths = array_column((array) $response->json('data.shortcuts'), 'path');
        $this->assertContains('/hr/employees', $paths);
        $this->assertContains('/hr/contracts', $paths);
        $this->assertContains('/attendance', $paths);

        foreach (['profile', 'contract', 'attendanceSummary', 'attendanceMonth', 'leaveBalances', 'myRequests', 'payslips'] as $key) {
            $response->assertJsonMissingPath('data.'.$key);
        }
    }

    public function test_workspace_without_an_employment_still_returns_a_management_projection(): void
    {
        $user = User::factory()->create(['username' => 'account.only']);
        $this->grant($user, 'iam.audit.read');
        $this->actAs($user, null);

        $response = $this->getJson('/v1/me/workspace')->assertOk();

        $response->assertJsonPath('data.employment_linked', false);
        $response->assertJsonStructure([
            'data' => ['actor' => ['userId', 'username', 'roles'], 'shortcuts', 'notices', 'freshness'],
        ]);
        $this->assertSame(
            ['/system/audit'],
            array_column((array) $response->json('data.shortcuts'), 'path'),
        );
    }

    public function test_workspace_task_assignments_are_not_part_of_the_projection(): void
    {
        $user = User::factory()->create(['username' => 'auditor.workbench']);
        $this->grant($user, 'workflow.case.read');
        $this->actAs($user, null);

        $this->getJson('/v1/me/workspace')
            ->assertOk()
            ->assertJsonMissingPath('data.tasks')
            ->assertJsonPath('data.shortcuts.0.path', '/workflow');
    }

    private function actAs(User $user, ?int $employmentId): void
    {
        $principal = new AuthenticatedPrincipal(
            userId: (int) $user->id,
            employmentId: $employmentId,
            authVersion: (int) $user->auth_version,
            privileged: false,
            mfa: true,
            sessionId: 'synthetic-session',
        );
        $this->app->instance(Principal::class, $principal);
        $this->app->instance(AuthenticatedPrincipal::class, $principal);
        $this->app->make(AuthenticationContext::class)->set($principal);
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
}
