<?php

declare(strict_types=1);

namespace Tests\Feature\Lifecycle;

use App\Modules\Lifecycle\Contracts\OnboardingCaseCommand;
use App\Modules\Lifecycle\Models\LifecycleIntent;
use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentTerms;
use App\Modules\People\Models\Person;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use Tests\Support\FakeAssigneeDirectory;
use Tests\Support\LifecycleTestCase;

final class OnboardingCaseCommandTest extends LifecycleTestCase
{
    public function test_people_can_submit_the_canonical_onboarding_case_without_domain_rows(): void
    {
        $org = $this->peopleScenario->orgUnit('CONTRACT-ONB-ORG');
        $command = app(OnboardingCaseCommand::class);

        $created = $command->submit(
            actorUserId: 10,
            payload: [
                'person' => ['legal_name' => 'Synthetic Contract Onboarding'],
                'employee_no' => 'CONTRACT-ONB-1',
                'org_unit_id' => (int) $org->id,
                'hire_date' => '2026-12-01',
                'employment_type' => 'FULL_TIME',
                'terms' => [
                    'work_location' => 'Shanghai',
                    'work_schedule' => 'STANDARD',
                    'base_salary_minor' => 1_500_000,
                    'salary_currency' => 'CNY',
                ],
            ],
            idempotencyKey: 'contract-onboarding-1',
            businessDate: '2026-11-23',
        );

        $this->assertGreaterThan(0, $created['case_id']);
        $this->assertNotSame('', $created['case_no']);
        $this->assertSame('SUBMITTED', $created['application_status']);
        $this->assertSame('NONE', $created['effect_status']);
        $this->assertSame('/v1/lifecycle/onboarding', $created['canonical_endpoint']);
        $this->assertFalse($created['replayed']);

        $this->assertSame(1, LifecycleIntent::query()->where('case_id', $created['case_id'])->count());
        $this->assertSame(0, Person::query()->count());
        $this->assertSame(0, Employment::query()->count());
        $this->assertSame(0, Assignment::query()->count());
        $this->assertSame(0, EmploymentTerms::query()->count());
    }

    public function test_the_lifecycle_entry_freezes_the_selected_manager_and_effect_keeps_the_same_people_fact(): void
    {
        $org = $this->peopleScenario->orgUnit('LIFECYCLE-MANAGER-ORG');
        $manager = $this->peopleScenario->employment($this->peopleScenario->person(), 'LIFECYCLE-MANAGER');
        $selectedAssignment = $this->peopleScenario->assignment($manager, $org);
        $payload = $this->managerPayload((int) $org->id, 'LIFECYCLE-MANAGED');
        $payload['manager_employment_id'] = (int) $manager->id;
        $caseId = (int) $this->createLifecycleCase('onboarding', $payload, 'lifecycle-selected-manager')
            ->assertCreated()->json('data.case_id');

        $frozen = (array) LifecycleIntent::query()->where('case_id', $caseId)->firstOrFail()->intent_json;
        $this->assertSame((int) $manager->id, $frozen['manager_employment_id'] ?? null);
        $this->assertSame((int) $selectedAssignment->id, $frozen['manager_assignment_id'] ?? null);
        $case = \App\Modules\Workflow\Models\CaseModel::query()->findOrFail($caseId);
        $this->assertSame((int) $selectedAssignment->id, $case->payload_json['manager_assignment_id'] ?? null);
        $this->approveCase($caseId, 'lifecycle-selected-manager-approve')->assertOk()->assertJsonPath('data.effect_status', 'APPLIED');

        $employee = Employment::query()->where('source_id', $caseId)->firstOrFail();
        $this->assertDatabaseHas('assignments', ['employment_id' => $employee->id, 'manager_assignment_id' => $selectedAssignment->id]);
        $snapshot = app(\App\Modules\People\Contracts\PeopleDirectory::class)->employmentSnapshot((int) $employee->id, '2026-12-01');
        $this->assertSame((int) $manager->id, $snapshot?->managerEmploymentId);
    }

    public function test_the_lifecycle_entry_rejects_a_manager_without_a_primary_assignment_on_the_hire_date(): void
    {
        $org = $this->peopleScenario->orgUnit('MANAGER-DATE-ORG');
        $manager = $this->peopleScenario->employment($this->peopleScenario->person(), 'MANAGER-DATE');
        $this->peopleScenario->assignment($manager, $org, ['valid_from' => '2026-12-02']);
        $payload = $this->managerPayload((int) $org->id, 'MANAGER-DATE-CANDIDATE');
        $payload['manager_employment_id'] = (int) $manager->id;

        $this->createLifecycleCase('onboarding', $payload, 'manager-date-invalid')
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'MANAGER_NOT_ACTIVE');
        $this->assertSame(0, LifecycleIntent::query()->count());
    }

    public function test_the_lifecycle_entry_rejects_conflicting_or_explicitly_null_canonical_manager_references(): void
    {
        $org = $this->peopleScenario->orgUnit('MANAGER-CONFLICT-ORG');
        $manager = $this->peopleScenario->employment($this->peopleScenario->person(), 'MANAGER-CONFLICT');
        $assignment = $this->peopleScenario->assignment($manager, $org);
        $other = $this->peopleScenario->employment($this->peopleScenario->person(), 'OTHER-MANAGER-CONFLICT');
        $otherAssignment = $this->peopleScenario->assignment($other, $org);
        $payload = $this->managerPayload((int) $org->id, 'MANAGER-CONFLICT-CANDIDATE');
        $payload['manager_employment_id'] = (int) $manager->id;
        $payload['manager_assignment_id'] = (int) $otherAssignment->id;

        $this->createLifecycleCase('onboarding', $payload, 'manager-conflict-invalid')
            ->assertUnprocessable()->assertJsonPath('data.reason', 'MANAGER_REFERENCE_CONFLICT');
        $payload['manager_employment_id'] = null;
        $payload['manager_assignment_id'] = (int) $assignment->id;
        $this->createLifecycleCase('onboarding', $payload, 'manager-null-conflict-invalid')
            ->assertUnprocessable()->assertJsonPath('data.reason', 'MANAGER_REFERENCE_CONFLICT');
        $this->assertSame(0, LifecycleIntent::query()->count());
    }

    public function test_the_lifecycle_entry_accepts_matching_and_legacy_only_manager_assignment_references(): void
    {
        $org = $this->peopleScenario->orgUnit('MANAGER-LEGACY-ORG');
        $manager = $this->peopleScenario->employment($this->peopleScenario->person(), 'MANAGER-LEGACY');
        $assignment = $this->peopleScenario->assignment($manager, $org);

        foreach ([false, true] as $canonical) {
            $payload = $this->managerPayload((int) $org->id, 'MANAGER-LEGACY-CANDIDATE-'.(int) $canonical);
            $payload['manager_assignment_id'] = (int) $assignment->id;
            if ($canonical) {
                $payload['manager_employment_id'] = (int) $manager->id;
            }
            $caseId = (int) $this->createLifecycleCase('onboarding', $payload, 'manager-legacy-'.(int) $canonical)
                ->assertCreated()->json('data.case_id');
            $frozen = (array) LifecycleIntent::query()->where('case_id', $caseId)->firstOrFail()->intent_json;
            $this->assertSame((int) $assignment->id, $frozen['manager_assignment_id'] ?? null);
        }
    }

    public function test_nullable_manager_never_defaults_to_the_management_actor(): void
    {
        $org = $this->peopleScenario->orgUnit('NULLABLE-MANAGER-ORG');
        $actor = $this->peopleScenario->employment($this->peopleScenario->person(), 'NULLABLE-MANAGER-ACTOR');
        $this->peopleScenario->assignment($actor, $org);
        $this->actAs(10, (int) $actor->id);
        $this->bindWorkflowPrincipal(10, (int) $actor->id);
        $payload = $this->managerPayload((int) $org->id, 'NULLABLE-MANAGER-CANDIDATE');
        $payload['manager_employment_id'] = null;
        $caseId = (int) $this->createLifecycleCase('onboarding', $payload, 'nullable-manager')->assertCreated()->json('data.case_id');
        $frozen = (array) LifecycleIntent::query()->where('case_id', $caseId)->firstOrFail()->intent_json;
        $this->assertArrayHasKey('manager_assignment_id', $frozen);
        $this->assertNull($frozen['manager_assignment_id']);
        $this->approveCase($caseId, 'nullable-manager-approve')->assertOk()->assertJsonPath('data.effect_status', 'APPLIED');
        $employee = Employment::query()->where('source_id', $caseId)->firstOrFail();
        $this->assertNull(Assignment::query()->where('employment_id', $employee->id)->firstOrFail()->manager_assignment_id);
        $this->assertSame(0, \App\Modules\People\Models\EmploymentUserLink::query()->where('employment_id', $employee->id)->count());
    }

    /**
     * @return array<string, mixed>
     */
    private function managerPayload(int $orgUnitId, string $employeeNo): array
    {
        return [
            'person' => ['legal_name' => 'Synthetic Managed Onboarding'],
            'employee_no' => $employeeNo,
            'org_unit_id' => $orgUnitId,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Shanghai', 'work_schedule' => 'STANDARD'],
        ];
    }

    public function test_the_contract_replays_the_same_case_for_the_same_idempotency_key(): void
    {
        $org = $this->peopleScenario->orgUnit('CONTRACT-REPLAY-ORG');
        $payload = [
            'person' => ['legal_name' => 'Synthetic Contract Replay'],
            'employee_no' => 'CONTRACT-REPLAY-1',
            'org_unit_id' => (int) $org->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Shanghai', 'work_schedule' => 'STANDARD'],
        ];
        $command = app(OnboardingCaseCommand::class);

        $first = $command->submit(10, $payload, 'contract-replay-key', '2026-11-23');
        $second = $command->submit(10, $payload, 'contract-replay-key', '2026-11-23');

        $this->assertSame($first['case_id'], $second['case_id']);
        $this->assertSame($first['case_no'], $second['case_no']);
        $this->assertTrue($second['replayed']);
        $this->assertSame(1, LifecycleIntent::query()->count());
        $this->assertSame(0, Employment::query()->count());
    }

    public function test_canonical_onboarding_conflict_leaves_one_unattached_draft_for_retry(): void
    {
        $org = $this->peopleScenario->orgUnit('CONFLICT-ONB-ORG');
        $assignees = new FakeAssigneeDirectory;
        $this->app->instance(AssigneeDirectory::class, $assignees);
        $payload = [
            'person' => ['legal_name' => 'Synthetic Conflict Onboarding'],
            'employee_no' => 'CONFLICT-ONB-1',
            'org_unit_id' => (int) $org->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Shanghai', 'work_schedule' => 'STANDARD'],
            'submit' => true,
        ];
        $this->createLifecycleCase('onboarding', $payload, 'conflict-onboarding')
            ->assertConflict()
            ->assertJsonPath('code', 'CONFLICT')
            ->assertJsonPath('data.reason', 'WORKFLOW_ASSIGNEE_UNRESOLVED')
            ->assertJsonStructure(['request_id']);
        $this->assertDatabaseCount('cases', 0);
        $this->assertDatabaseCount('workflow_tasks', 0);
        $this->assertDatabaseCount('lifecycle_intents', 0);
        $this->assertDatabaseHas('people_onboarding_drafts', ['case_id' => null]);

        $assignees->roleUsers['HR_ADMIN'] = [10];
        $caseId = $this->createLifecycleCase('onboarding', $payload, 'conflict-onboarding')
            ->assertCreated()
            ->assertJsonPath('data.application_status', 'SUBMITTED')
            ->json('data.case_id');
        $this->assertDatabaseCount('cases', 1);
        $this->assertDatabaseCount('workflow_tasks', 1);
        $this->assertDatabaseCount('people_onboarding_drafts', 1);
        $this->assertDatabaseHas('people_onboarding_drafts', ['case_id' => $caseId]);
        $this->assertDatabaseCount('employments', 0);
    }
}
