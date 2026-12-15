<?php

declare(strict_types=1);

namespace Tests\Feature\Lifecycle;

use App\Modules\Lifecycle\Models\LifecycleIntent;
use App\Modules\Workflow\Models\CaseModel;
use App\Shared\Authorization\FieldProfile;
use Tests\Support\LifecycleTestCase;

final class LifecycleCaseListTest extends LifecycleTestCase
{
    public function test_onboarding_names_require_field_access_and_the_correct_case_reference(): void
    {
        $org = $this->peopleScenario->orgUnit('SYNTH-ONBOARDING-NAME-ORG');
        $payload = [
            'person' => ['legal_name' => 'Synthetic Draft Person', 'email' => 'private-draft@example.test'],
            'employee_no' => 'SYNTH-NAME-0001',
            'org_unit_id' => $org->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Synthetic plant', 'work_schedule' => 'STANDARD'],
            'submit' => false,
        ];
        $id = (int) $this->createLifecycleCase('onboarding', $payload, 'synthetic-name-draft')
            ->assertCreated()->json('data.case_id');
        $fallbackId = (int) $this->createLifecycleCase('onboarding', array_replace($payload, [
            'person' => ['legal_name' => 'Other Synthetic Draft'],
            'employee_no' => 'SYNTH-NAME-0002',
        ]), 'synthetic-other-name-draft')->assertCreated()->json('data.case_id');

        $case = CaseModel::query()->findOrFail($id);
        $case->forceFill(['title' => 'Onboard SYNTH-NAME-0001'])->save();
        $intent = LifecycleIntent::query()->where('case_id', $id)->firstOrFail();
        $other = LifecycleIntent::query()->where('case_id', $fallbackId)->firstOrFail();
        $other->forceFill(['intent_json' => array_replace($other->intent_json, [
            'onboarding_draft_id' => $intent->intent_json['onboarding_draft_id'],
        ])])->save();

        $this->authorizer->fieldProfiles['lifecycle.case.read'] = FieldProfile::P1_INTERNAL;
        $this->getJson('/v1/lifecycle/cases?kind=onboarding&q=SYNTH-NAME-0001&page_size=1')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.employee_name', 'Synthetic Draft Person')
            ->assertJsonPath('data.items.0.title', '入职办理 · SYNTH-NAME-0001');
        $this->getJson("/v1/lifecycle/cases/{$id}")->assertOk()
            ->assertJsonPath('data.employee_name', 'Synthetic Draft Person')
            ->assertJsonPath('data.title', '入职办理 · SYNTH-NAME-0001')
            ->assertJsonMissingPath('data.payload.person');
        $this->getJson("/v1/lifecycle/cases/{$fallbackId}")->assertOk()->assertJsonPath('data.employee_name', null);
        $this->assertSame('Onboard SYNTH-NAME-0001', $case->refresh()->title, 'Stored title is legacy-compatible while the projection is Chinese.');
        $this->assertSame(
            '入职办理 · LEGACY-0001',
            \App\Modules\Lifecycle\Domain\LifecycleMovementKind::displayTitle('Onboard LEGACY-0001', 'ONBOARDING', 'LEGACY-0001'),
        );
        $this->assertStringNotContainsString('Synthetic Draft Person', (string) json_encode($case->payload_json));

        $this->authorizer->fieldProfiles['lifecycle.case.read'] = FieldProfile::P0_PUBLIC;
        $this->getJson('/v1/lifecycle/cases?kind=onboarding&q=SYNTH-NAME-0001')
            ->assertOk()->assertJsonPath('data.items.0.employee_name', '');
        $this->getJson("/v1/lifecycle/cases/{$id}")->assertOk()->assertJsonPath('data.employee_name', null);
    }

    public function test_lifecycle_cases_can_be_listed_with_type_filter(): void
    {
        $this->intent(101, 'ASSIGNMENT_CHANGE', 'employment', 1);

        $this->getJson('/v1/lifecycle/cases?case_type=ASSIGNMENT_CHANGE')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.case_type', 'ASSIGNMENT_CHANGE')
            ->assertJsonPath('data.items.0.case_id', 101);
    }

    public function test_lifecycle_cases_can_be_filtered_by_employment(): void
    {
        $this->intent(102, 'ASSIGNMENT_CHANGE', 'employment', 1);
        $this->intent(103, 'TERMS_CHANGE', 'employment', 2);

        $this->getJson('/v1/lifecycle/cases?employment_id=1')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.employment_id', 1);

        $this->getJson('/v1/lifecycle/cases?employment_id=999')
            ->assertOk()
            ->assertJsonPath('data.total', 0);
    }

    public function test_lifecycle_cases_are_company_wide(): void
    {
        $this->intent(104, 'ASSIGNMENT_CHANGE', 'employment', 1);
        $this->intent(105, 'TERMS_CHANGE', 'employment', 2);

        $this->getJson('/v1/lifecycle/cases')
            ->assertOk()
            ->assertJsonPath('data.total', 2);
    }

    public function test_lifecycle_list_and_detail_use_the_same_real_workflow_viewer(): void
    {
        [$employment, , $host] = $this->seedEmploymentWithOrg();
        $this->actAs(12, employmentId: $employment->id, privileged: false);
        $this->bindWorkflowPrincipal(12, $employment->id);

        $created = $this->createLifecycleCase('transfers', [
            'employment_id' => $employment->id,
            'org_unit_id' => $host->id,
            'effective_date' => '2026-12-01',
            'reason' => 'Synthetic viewer consistency transfer',
            'submit' => true,
        ], 'lifecycle-viewer-consistency')->assertCreated();
        $caseId = (int) $created->json('data.case_id');

        $this->actAs(20, privileged: false);
        $this->bindWorkflowPrincipal(20);

        $list = $this->getJson('/v1/lifecycle/cases?kind=transfer')
            ->assertOk()
            ->assertJsonPath('data.items.0.case_id', $caseId)
            ->assertJsonPath('data.items.0.current_assignee_user_id', 20)
            ->assertJsonPath('data.items.0.is_awaiting_me', true);
        $detail = $this->getJson("/v1/lifecycle/cases/{$caseId}")
            ->assertOk()
            ->assertJsonPath('data.case_id', $caseId)
            ->assertJsonPath('data.current_assignee_user_id', 20)
            ->assertJsonPath('data.is_mine', false)
            ->assertJsonPath('data.is_awaiting_me', true);

        $this->assertSame(
            $list->json('data.items.0.current_assignee_user_id'),
            $detail->json('data.current_assignee_user_id'),
        );
        $this->assertSame(
            $list->json('data.items.0.is_awaiting_me'),
            $detail->json('data.is_awaiting_me'),
        );
    }

    public function test_terminal_cases_use_an_explicit_terminal_lane_instead_of_pending_approval(): void
    {
        $org = $this->peopleScenario->orgUnit('TERMINAL-LANE-ORG');
        $caseId = (int) $this->createLifecycleCase('onboarding', [
            'person' => ['legal_name' => 'Synthetic Terminal Lane Candidate'],
            'employee_no' => 'TERMINAL-LANE-1',
            'org_unit_id' => (int) $org->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Synthetic Plant', 'work_schedule' => 'STANDARD'],
            'submit' => true,
        ], 'terminal-lane-create')->assertCreated()->json('data.case_id');

        $this->postJson("/v1/cases/{$caseId}/withdraw", [
            'comment' => 'Synthetic terminal lane test.',
        ], ['Idempotency-Key' => 'terminal-lane-withdraw'])->assertOk();

        $this->getJson('/v1/lifecycle/cases?kind=onboarding')
            ->assertOk()
            ->assertJsonPath('data.items.0.case_id', $caseId)
            ->assertJsonPath('data.items.0.application_status', 'WITHDRAWN')
            ->assertJsonPath('data.items.0.effect_status', 'NONE')
            ->assertJsonPath('data.items.0.lane', 'TERMINAL');
    }

    private function intent(int $caseId, string $caseType, string $subjectType, int $employmentId): LifecycleIntent
    {
        return LifecycleIntent::query()->create([
            'case_id' => $caseId,
            'case_type' => $caseType,
            'status' => 'SUBMITTED',
            'subject_type' => $subjectType,
            'subject_id' => $employmentId,
            'intent_json' => [],
            'employment_id' => $employmentId,
            'recorded_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
        ]);
    }
}
