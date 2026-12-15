<?php

declare(strict_types=1);

namespace Tests\Feature\Lifecycle;

use App\Modules\Lifecycle\Contracts\OnboardingCaseCommand;
use App\Modules\Lifecycle\Models\LifecycleIntent;
use App\Modules\People\Contracts\OnboardingDraftStore;
use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentTerms;
use App\Modules\People\Models\OnboardingDraft;
use App\Modules\People\Models\Person;
use App\Modules\Time\Contracts\WorkflowCasePort;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Contracts\CaseCommandPort;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use App\Modules\Workflow\Enums\CaseEffectStatus;
use App\Modules\Workflow\Enums\CaseStatus;
use App\Modules\Workflow\Models\CaseModel;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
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
        $case = CaseModel::query()->findOrFail($caseId);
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

    public function test_reusing_an_onboarding_key_for_a_different_employee_number_conflicts_before_attach(): void
    {
        $org = $this->peopleScenario->orgUnit('KEY-EMPLOYEE-MISMATCH-ORG');
        $assignees = new FakeAssigneeDirectory;
        $this->app->instance(AssigneeDirectory::class, $assignees);
        $firstPayload = $this->managerPayload((int) $org->id, 'KEY-EMPLOYEE-MISMATCH-1');
        $this->createLifecycleCase('onboarding', $firstPayload, 'key-employee-mismatch')
            ->assertConflict()
            ->assertJsonPath('data.reason', 'WORKFLOW_ASSIGNEE_UNRESOLVED');
        $this->assertDatabaseCount('cases', 0);
        $this->assertDatabaseCount('people_onboarding_drafts', 1);
        $this->assertDatabaseMissing('idempotency_keys', [
            'principal_id' => 10,
            'scope' => 'CMD:lifecycle.onboarding.create',
            'key' => 'key-employee-mismatch',
        ]);

        $replacement = array_replace_recursive($firstPayload, [
            'person' => ['legal_name' => 'Synthetic Wrong Employee Payload'],
            'employee_no' => 'KEY-EMPLOYEE-MISMATCH-2',
        ]);
        $this->createLifecycleCase('onboarding', $replacement, 'key-employee-mismatch')
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'ONBOARDING_DRAFT_KEY_EMPLOYEE_MISMATCH');

        $this->assertDatabaseCount('cases', 0);
        $this->assertDatabaseCount('lifecycle_intents', 0);
        $this->assertDatabaseCount('people_onboarding_drafts', 1);
        $this->assertDatabaseHas('people_onboarding_drafts', [
            'employee_no' => 'KEY-EMPLOYEE-MISMATCH-1',
            'case_id' => null,
            'status' => OnboardingDraft::STATUS_PENDING,
        ]);
        $this->assertSame(
            'Synthetic Managed Onboarding',
            app(OnboardingDraftStore::class)->personFor((int) OnboardingDraft::query()->value('id'))['legal_name'],
        );
    }

    public function test_a_failed_first_command_cannot_reuse_the_same_employee_key_with_changed_person_payload(): void
    {
        $org = $this->peopleScenario->orgUnit('KEY-PAYLOAD-MISMATCH-ORG');
        $assignees = new FakeAssigneeDirectory;
        $this->app->instance(AssigneeDirectory::class, $assignees);
        $firstPayload = $this->managerPayload((int) $org->id, 'KEY-PAYLOAD-MISMATCH-1');

        $this->createLifecycleCase('onboarding', $firstPayload, 'key-payload-mismatch')
            ->assertConflict()
            ->assertJsonPath('data.reason', 'WORKFLOW_ASSIGNEE_UNRESOLVED');
        $this->assertDatabaseMissing('idempotency_keys', [
            'principal_id' => 10,
            'scope' => 'CMD:lifecycle.onboarding.create',
            'key' => 'key-payload-mismatch',
        ]);
        $this->assertDatabaseCount('cases', 0);
        $this->assertDatabaseCount('people_onboarding_drafts', 1);

        $assignees->roleUsers['HR_ADMIN'] = [11];
        $replacement = array_replace_recursive($firstPayload, [
            'person' => ['legal_name' => 'Synthetic Changed Person Payload'],
        ]);

        $this->createLifecycleCase('onboarding', $replacement, 'key-payload-mismatch')
            ->assertConflict()
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');

        $this->assertDatabaseCount('cases', 0);
        $this->assertDatabaseCount('lifecycle_intents', 0);
        $this->assertDatabaseCount('people_onboarding_drafts', 1);
        $this->assertDatabaseHas('people_onboarding_drafts', [
            'employee_no' => 'KEY-PAYLOAD-MISMATCH-1',
            'case_id' => null,
            'status' => OnboardingDraft::STATUS_PENDING,
        ]);
        $this->assertSame(
            'Synthetic Managed Onboarding',
            app(OnboardingDraftStore::class)->personFor((int) OnboardingDraft::query()->value('id'))['legal_name'],
        );
    }

    public function test_a_raced_key_collision_rejects_the_winner_for_a_different_employee_number(): void
    {
        $triggered = false;
        $employeeNo = 'RACE-EMPLOYEE-1';
        $idempotencyKey = 'race-key-employee-mismatch';
        $clock = app(Clock::class);

        OnboardingDraft::creating(function (OnboardingDraft $draft) use (&$triggered, $employeeNo, $idempotencyKey, $clock): void {
            if ($triggered || (string) $draft->employee_no !== $employeeNo || (string) $draft->idempotency_key !== $idempotencyKey) {
                return;
            }

            $triggered = true;
            OnboardingDraft::withoutEvents(function () use ($clock, $idempotencyKey): void {
                OnboardingDraft::query()->create([
                    'employee_no' => 'RACE-EMPLOYEE-OTHER',
                    'pending_employee_no' => 'RACE-EMPLOYEE-OTHER',
                    'idempotency_key' => $idempotencyKey,
                    'status' => OnboardingDraft::STATUS_PENDING,
                    'payload_ciphertext' => Crypt::encryptString(json_encode(
                        ['legal_name' => 'Synthetic Raced Winner'],
                        JSON_THROW_ON_ERROR,
                    )),
                    'created_by' => 10,
                    'created_at' => $clock->now(),
                    'updated_at' => $clock->now(),
                ]);
            });
        });

        try {
            app(OnboardingDraftStore::class)->reserve(
                $employeeNo,
                $idempotencyKey,
                ['legal_name' => 'Synthetic Raced Request'],
                10,
            );
            $this->fail('A raced idempotency key must reject a different employee number.');
        } catch (ValidationException $exception) {
            $this->assertSame('ONBOARDING_DRAFT_KEY_EMPLOYEE_MISMATCH', $exception->details()['reason']);
        } finally {
            OnboardingDraft::flushEventListeners();
        }

        $this->assertTrue($triggered);
        $this->assertDatabaseCount('people_onboarding_drafts', 0);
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

        $assignees->roleUsers['HR_ADMIN'] = [11];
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

    public function test_withdrawn_onboarding_releases_its_draft_for_a_new_rehire_key_without_deleting_history(): void
    {
        $org = $this->peopleScenario->orgUnit('TERMINAL-ONB-ORG');
        $payload = [
            'person' => ['legal_name' => 'Synthetic First Onboarding'],
            'employee_no' => 'TERMINAL-ONB-1',
            'org_unit_id' => (int) $org->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Synthetic Plant A', 'work_schedule' => 'STANDARD'],
            'submit' => true,
        ];

        $created = $this->createLifecycleCase('onboarding', $payload, 'terminal-onb-original')
            ->assertCreated();
        $caseId = (int) $created->json('data.case_id');
        $draftId = (int) $created->json('data.onboarding_draft_id');
        $releaseAuditQuery = DB::table('audit_events')
            ->where('action', 'people.onboarding_draft.released')
            ->where('aggregate_id', (string) $draftId);

        $this->postJson("/v1/cases/{$caseId}/withdraw", [
            'comment' => 'Synthetic candidate withdrew before hire.',
        ], ['Idempotency-Key' => 'terminal-onb-withdraw'])
            ->assertOk()
            ->assertJsonPath('data.application_status', 'WITHDRAWN');

        $this->postJson("/v1/cases/{$caseId}/withdraw", [
            'comment' => 'Synthetic candidate withdrew before hire.',
        ], ['Idempotency-Key' => 'terminal-onb-withdraw'])
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true')
            ->assertJsonPath('data.application_status', 'WITHDRAWN');

        $this->assertSame(1, $releaseAuditQuery->count());
        $this->assertSame(10, (int) $releaseAuditQuery->value('actor_user_id'));

        $this->assertDatabaseHas('people_onboarding_drafts', [
            'id' => $draftId,
            'case_id' => $caseId,
            'status' => 'RELEASED',
            'pending_employee_no' => null,
        ]);

        $replacement = array_replace_recursive($payload, [
            'person' => ['legal_name' => 'Synthetic Rehire Candidate'],
            'terms' => ['work_location' => 'Synthetic Plant B'],
        ]);
        $rehire = $this->createLifecycleCase('onboarding', $replacement, 'terminal-onb-rehire')
            ->assertCreated();

        $this->assertNotSame($caseId, (int) $rehire->json('data.case_id'));
        $this->assertDatabaseCount('people_onboarding_drafts', 2);
        $this->assertDatabaseHas('people_onboarding_drafts', [
            'idempotency_key' => 'terminal-onb-rehire',
            'employee_no' => 'TERMINAL-ONB-1',
            'status' => OnboardingDraft::STATUS_PENDING,
            'pending_employee_no' => 'TERMINAL-ONB-1',
        ]);

        $original = app(OnboardingDraftStore::class)->personFor($draftId);
        $this->assertSame('Synthetic First Onboarding', $original['legal_name']);
    }

    public function test_non_http_workflow_case_adapter_cancel_releases_an_onboarding_draft(): void
    {
        $org = $this->peopleScenario->orgUnit('ADAPTER-ONB-ORG');
        $payload = [
            'person' => ['legal_name' => 'Synthetic Adapter Onboarding'],
            'employee_no' => 'ADAPTER-ONB-1',
            'org_unit_id' => (int) $org->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Synthetic Plant A', 'work_schedule' => 'STANDARD'],
            'submit' => true,
        ];

        $created = $this->createLifecycleCase('onboarding', $payload, 'adapter-onb-cancel')
            ->assertCreated();
        $caseId = (int) $created->json('data.case_id');
        $draftId = (int) $created->json('data.onboarding_draft_id');

        app(WorkflowCasePort::class)->requestCancel(
            caseId: $caseId,
            actorUserId: 10,
            reason: 'Synthetic non-HTTP onboarding cancellation.',
        );

        $this->assertDatabaseHas('people_onboarding_drafts', [
            'id' => $draftId,
            'case_id' => $caseId,
            'status' => OnboardingDraft::STATUS_RELEASED,
            'pending_employee_no' => null,
        ]);
    }

    public function test_withdrawing_an_unrelated_case_with_an_onboarding_payload_does_not_release_the_draft(): void
    {
        $drafts = app(OnboardingDraftStore::class);
        $draft = $drafts->reserve(
            employeeNo: 'UNRELATED-CASE-1',
            idempotencyKey: 'unrelated-case-draft',
            person: ['legal_name' => 'Synthetic Unrelated Draft'],
            actorUserId: 10,
        );
        $case = CaseModel::query()->create([
            'case_no' => 'CASE-UNRELATED-ONB-1',
            'type' => 'LEAVE_REQUEST',
            'subject_type' => 'employment',
            'subject_id' => 100,
            'title' => 'Synthetic unrelated case',
            'payload_json' => ['onboarding_draft_id' => (int) $draft['draft_id']],
            'status' => CaseStatus::SUBMITTED,
            'effect_status' => CaseEffectStatus::NONE,
            'requester_user_id' => 10,
            'template_id' => null,
            'template_version' => 1,
            'template_snapshot_json' => [],
            'business_date' => '2026-11-23',
            'submitted_at' => $this->clock->now(),
            'closed_at' => null,
        ]);
        $drafts->attachCase((int) $draft['draft_id'], (int) $case->id);

        app(CaseCommandPort::class)->withdraw(
            principal: new WorkflowPrincipal(
                userId: 10,
                employmentId: null,
                authVersion: 1,
                isPrivileged: false,
            ),
            caseId: (int) $case->id,
            reason: 'Synthetic unrelated case withdrawal.',
        );

        $this->assertDatabaseHas('people_onboarding_drafts', [
            'id' => $draft['draft_id'],
            'case_id' => $case->id,
            'status' => OnboardingDraft::STATUS_PENDING,
            'pending_employee_no' => 'UNRELATED-CASE-1',
        ]);
    }

    public function test_withdrawing_onboarding_with_a_non_integer_draft_id_does_not_release_the_draft(): void
    {
        foreach ([true, false, 1.5, [], null, 0, -1, '', '0', '-1', '1x'] as $index => $invalidDraftId) {
            $suffix = (string) ($index + 1);
            $drafts = app(OnboardingDraftStore::class);
            $draft = $drafts->reserve(
                employeeNo: 'INVALID-DRAFT-ID-'.$suffix,
                idempotencyKey: 'invalid-draft-id-'.$suffix,
                person: ['legal_name' => 'Synthetic Invalid Draft ID'],
                actorUserId: 10,
            );
            $case = CaseModel::query()->create([
                'case_no' => 'CASE-INVALID-DRAFT-'.$suffix,
                'type' => 'ONBOARDING',
                'subject_type' => 'intent',
                'subject_id' => null,
                'title' => 'Synthetic invalid onboarding draft id',
                'payload_json' => ['onboarding_draft_id' => $invalidDraftId],
                'status' => CaseStatus::SUBMITTED,
                'effect_status' => CaseEffectStatus::NONE,
                'requester_user_id' => 10,
                'template_id' => null,
                'template_version' => 1,
                'template_snapshot_json' => [],
                'business_date' => '2026-11-23',
                'submitted_at' => $this->clock->now(),
                'closed_at' => null,
            ]);
            $drafts->attachCase((int) $draft['draft_id'], (int) $case->id);

            app(CaseCommandPort::class)->withdraw(
                principal: new WorkflowPrincipal(
                    userId: 10,
                    employmentId: null,
                    authVersion: 1,
                    isPrivileged: false,
                ),
                caseId: (int) $case->id,
                reason: 'Synthetic invalid onboarding draft id.',
            );

            $this->assertDatabaseHas('people_onboarding_drafts', [
                'id' => $draft['draft_id'],
                'case_id' => $case->id,
                'status' => OnboardingDraft::STATUS_PENDING,
                'pending_employee_no' => (string) $draft['employee_no'],
            ]);
        }
    }

    public function test_withdrawing_onboarding_with_a_positive_integer_string_draft_id_releases_the_draft(): void
    {
        $drafts = app(OnboardingDraftStore::class);
        $draft = $drafts->reserve(
            employeeNo: 'STRING-DRAFT-ID-1',
            idempotencyKey: 'string-draft-id',
            person: ['legal_name' => 'Synthetic String Draft ID'],
            actorUserId: 10,
        );
        $case = CaseModel::query()->create([
            'case_no' => 'CASE-STRING-DRAFT-ID-1',
            'type' => 'ONBOARDING',
            'subject_type' => 'intent',
            'subject_id' => null,
            'title' => 'Synthetic integer string onboarding draft id',
            'payload_json' => ['onboarding_draft_id' => (string) $draft['draft_id']],
            'status' => CaseStatus::SUBMITTED,
            'effect_status' => CaseEffectStatus::NONE,
            'requester_user_id' => 10,
            'template_id' => null,
            'template_version' => 1,
            'template_snapshot_json' => [],
            'business_date' => '2026-11-23',
            'submitted_at' => $this->clock->now(),
            'closed_at' => null,
        ]);
        $drafts->attachCase((int) $draft['draft_id'], (int) $case->id);

        app(CaseCommandPort::class)->withdraw(
            principal: new WorkflowPrincipal(
                userId: 10,
                employmentId: null,
                authVersion: 1,
                isPrivileged: false,
            ),
            caseId: (int) $case->id,
            reason: 'Synthetic positive integer string onboarding draft id.',
        );

        $this->assertDatabaseHas('people_onboarding_drafts', [
            'id' => $draft['draft_id'],
            'case_id' => $case->id,
            'status' => OnboardingDraft::STATUS_RELEASED,
            'pending_employee_no' => null,
        ]);
    }

    public function test_an_old_idempotency_key_takes_precedence_over_a_new_pending_reservation(): void
    {
        $drafts = app(OnboardingDraftStore::class);
        $original = $drafts->reserve('REPLAY-REHIRE-1', 'replay-original-key', [
            'legal_name' => 'Synthetic Original Draft',
        ], 10);
        $drafts->attachCase($original['draft_id'], 901);
        OnboardingDraft::query()->whereKey($original['draft_id'])->update([
            'status' => 'RELEASED',
            'pending_employee_no' => null,
        ]);

        $rehire = $drafts->reserve('REPLAY-REHIRE-1', 'replay-new-rehire-key', [
            'legal_name' => 'Synthetic Rehire Draft',
        ], 10);
        $drafts->attachCase($rehire['draft_id'], 902);

        $replay = $drafts->reserve('REPLAY-REHIRE-1', 'replay-original-key', [
            'legal_name' => 'Synthetic Replacement Must Not Attach',
        ], 10);

        $this->assertSame($original['draft_id'], $replay['draft_id']);
        $this->assertSame(901, $replay['case_id']);
        $this->assertSame('replay-original-key', $replay['idempotency_key']);
        $this->assertSame('RELEASED', $replay['status']);
        $this->assertTrue($replay['replayed']);
        $this->assertDatabaseCount('people_onboarding_drafts', 2);
        $this->assertSame('Synthetic Rehire Draft', $drafts->personFor($rehire['draft_id'])['legal_name']);
        $this->assertSame('Synthetic Original Draft', $drafts->personFor($original['draft_id'])['legal_name']);
    }

    public function test_replaying_a_pending_onboarding_key_cannot_replace_its_person_payload(): void
    {
        $org = $this->peopleScenario->orgUnit('REPLAY-PERSON-ORG');
        $payload = $this->managerPayload((int) $org->id, 'REPLAY-PERSON-1');
        $created = $this->createLifecycleCase('onboarding', $payload, 'replay-person-key')
            ->assertCreated();
        $payload['person']['legal_name'] = 'Synthetic Unattached Replacement';

        $this->createLifecycleCase('onboarding', $payload, 'replay-person-key')
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true')
            ->assertJsonPath('data.case_id', $created->json('data.case_id'));

        $this->assertSame(
            'Synthetic Managed Onboarding',
            app(OnboardingDraftStore::class)->personFor((int) $created->json('data.onboarding_draft_id'))['legal_name'],
        );
        $this->assertDatabaseCount('people_onboarding_drafts', 1);
        $this->assertDatabaseCount('cases', 1);
    }

    public function test_released_drafts_cannot_be_consumed_by_a_later_effect(): void
    {
        $drafts = app(OnboardingDraftStore::class);
        $draft = $drafts->reserve('RELEASED-NOT-CONSUMED-1', 'released-not-consumed', [
            'legal_name' => 'Synthetic Terminal Draft',
        ], 10);
        $drafts->attachCase($draft['draft_id'], 903);
        $drafts->releaseForCase(903, 10);

        try {
            $drafts->markConsumed($draft['draft_id']);
            $this->fail('A released draft must not be consumed.');
        } catch (ConflictException $exception) {
            $this->assertSame('ONBOARDING_DRAFT_NOT_CONSUMABLE', $exception->details()['reason']);
        }

        $this->assertDatabaseHas('people_onboarding_drafts', [
            'id' => $draft['draft_id'],
            'status' => 'RELEASED',
            'pending_employee_no' => null,
            'consumed_at' => null,
        ]);
    }
}
