<?php

declare(strict_types=1);

namespace Tests\Support;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Models\Role;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\People\Models\Employment;
use App\Modules\Workflow\Domain\EffectRegistry;
use App\Shared\Authorization\Authorizer;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

abstract class LifecycleTestCase extends TestCase
{
    use LifecycleEffectBinding;
    use RefreshDatabase;

    protected FrozenClock $clock;

    protected AllowAllAuthorizer $authorizer;

    protected PeopleScenario $peopleScenario;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('hrms.default_timezone', 'Asia/Shanghai');
        config()->set('hrms.pii_hmac_key', 'test-pii-hmac-key');
        config()->set('lifecycle.probation_max_days', 180);

        $this->clock = new FrozenClock(CarbonImmutable::parse('2026-11-23T01:00:00Z'));
        $this->app->instance(Clock::class, $this->clock);
        $this->authorizer = new AllowAllAuthorizer;
        $this->app->instance(Authorizer::class, $this->authorizer);
        $this->artisan('iam:sync-catalog', ['--reason' => 'Lifecycle authorization fixture baseline'])
            ->assertExitCode(0);
        Role::query()->firstOrCreate(
            ['code' => 'HR_ADMIN'],
            ['name' => 'Synthetic HR approver role', 'purpose' => 'Lifecycle approval fixture'],
        );
        $this->app->forgetInstance(EffectRegistry::class);
        $this->bindLifecycleEffects();

        $this->actAs(10);
        $this->peopleScenario = new PeopleScenario($this->clock);
        $this->bindWorkflowPrincipal(10);
        $this->app->instance(Authorizer::class, $this->authorizer);
    }

    protected function actAs(int $userId, ?int $employmentId = null, bool $privileged = true): TestPrincipal
    {
        $principal = new TestPrincipal(
            userId: $userId,
            employmentId: $employmentId,
            authVersion: 1,
            privileged: $privileged,
        );
        $this->app->instance(Principal::class, $principal);
        $this->app->instance(\App\Shared\Auth\AuthenticatedPrincipal::class, $principal);

        if ($this->app->bound(\App\Modules\IAM\Auth\AuthenticationContext::class)) {
            $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->set($principal);
        }

        return $principal;
    }

    /**
     * @return array{0: Employment, 1: OrgUnit, 2: OrgUnit}
     */
    protected function seedEmploymentWithOrg(): array
    {
        $home = $this->peopleScenario->orgUnit('HOME-ORG');
        $host = $this->peopleScenario->orgUnit('HOST-ORG');
        $employment = $this->peopleScenario->employment($this->peopleScenario->person(), 'SEC-0001');
        $this->peopleScenario->assignment($employment, $home);

        return [$employment, $home, $host];
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return TestResponse<\Symfony\Component\HttpFoundation\Response>
     */
    protected function createLifecycleCase(string $path, array $payload, string $key): TestResponse
    {
        return $this->postJson("/v1/lifecycle/{$path}", $payload, ['Idempotency-Key' => $key]);
    }

    /**
     * @return TestResponse<\Symfony\Component\HttpFoundation\Response>
     */
    protected function approveCase(int $caseId, string $key = 'approve-key'): TestResponse
    {
        $principal = $this->app->make(Principal::class);
        $resolver = $this->app->make(\App\Modules\Workflow\Contracts\WorkflowPrincipalResolver::class);
        $this->assertInstanceOf(FakeWorkflowPrincipalResolver::class, $resolver);
        $workflowPrincipal = $resolver->resolve();
        $this->actAs(20, privileged: false);
        $resolver->setPrincipal(new \App\Modules\Workflow\Contracts\WorkflowPrincipal(
            userId: 20,
            employmentId: null,
            authVersion: 1,
            isPrivileged: false,
            capabilities: ['workflow.case.read', 'workflow.case.decide'],
        ));

        try {
            return $this->postJson("/v1/cases/{$caseId}/decisions", [
                'action' => 'APPROVE',
                'comment' => 'Approved by HR.',
            ], ['Idempotency-Key' => $key]);
        } finally {
            $resolver->setPrincipal($workflowPrincipal);
            $this->app->instance(Principal::class, $principal);
            $this->app->instance(\App\Shared\Auth\AuthenticatedPrincipal::class, $principal);
            $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->set($principal);
        }
    }

    protected function bindWorkflowPrincipal(int $userId, ?int $employmentId = null): void
    {
        $resolver = new FakeWorkflowPrincipalResolver;
        $resolver->setPrincipal(new \App\Modules\Workflow\Contracts\WorkflowPrincipal(
            userId: $userId,
            employmentId: $employmentId,
            authVersion: 1,
            isPrivileged: false,
            capabilities: [
                'workflow.case.read',
                'workflow.case.create',
                'workflow.case.decide',
                'workflow.case.admin',
            ],
        ));
        $this->app->instance(\App\Modules\Workflow\Contracts\WorkflowPrincipalResolver::class, $resolver);
        $this->app->instance(\App\Modules\Workflow\Contracts\ActorDirectory::class, new FakeActorDirectory);
        $this->app->instance(\App\Modules\Workflow\Contracts\AssigneeDirectory::class, new class implements \App\Modules\Workflow\Contracts\AssigneeDirectory
        {
            /** @return list<int> */
            public function managerUserIdsForSubject(string $subjectType, int $subjectId, string $businessDate, int $caseId, int $requesterUserId, bool $assignedApproval = false): array
            {
                $id = $this->managerUserIdForSubject($subjectType, $subjectId, $businessDate);

                return $id !== null && $id !== $requesterUserId ? [$id] : [];
            }

            public function managerUserIdForSubject(string $subjectType, int $subjectId, string $businessDate): ?int
            {
                return null;
            }

            public function orgHeadUserIdsForSubject(string $subjectType, int $subjectId, string $businessDate): array
            {
                return [];
            }

            public function userIdsWithRole(string $roleCode, string $businessDate, ?int $assignedApprovalCaseId = null): array
            {
                return [20];
            }

            public function independentAdministratorIds(int $caseId, int $requesterUserId, string $businessDate): array
            {
                return [];
            }

            public function reassignmentCandidates(int $caseId, int $currentAssigneeId, string $businessDate): array
            {
                return [];
            }
        });
        $this->app->instance(\App\Modules\Workflow\Contracts\AssigneeEligibility::class, new FakeAssigneeEligibility);
        $this->app->instance(\App\Modules\Workflow\Contracts\WorkflowPrincipalResolver::class, $resolver);
    }
}
