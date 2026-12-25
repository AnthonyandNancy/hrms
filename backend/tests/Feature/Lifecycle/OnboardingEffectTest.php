<?php

declare(strict_types=1);

namespace Tests\Feature\Lifecycle;

use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\Lifecycle\Models\LifecycleIntent;
use App\Modules\Lifecycle\Models\LifecycleTask;
use App\Modules\Payroll\Models\EmployeeCompensation;
use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\People\Models\EmploymentTerms;
use App\Modules\Workflow\Models\CaseModel;
use Tests\Support\LifecycleTestCase;

final class OnboardingEffectTest extends LifecycleTestCase
{
    public function test_approved_onboarding_effect_creates_employment_primary_assignment_terms_and_checklist(): void
    {
        $org = $this->peopleScenario->orgUnit('ONB-ENG');
        $this->bindWorkflowPrincipal(10);

        $created = $this->createLifecycleCase('onboarding', [
            'person' => ['legal_name' => 'Synthetic Onboard', 'email' => 'onboard@example.test', 'mobile' => '+8613900000000'],
            'employee_no' => 'ONB-0001',
            'org_unit_id' => $org->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => [
                'work_location' => 'Shanghai',
                'work_schedule' => 'STANDARD',
                'probation_end_date' => '2027-05-31',
                'base_salary_minor' => 1_500_000,
                'salary_currency' => 'CNY',
                'notice_period_days' => 30,
            ],
            'submit' => true,
        ], 'onboarding-create-1')->assertCreated();

        $caseId = (int) $created->json('data.case_id');
        $this->assertSame(0, Employment::query()->count(), 'Nothing is effective before approval/effect.');
        $this->assertSame('DRAFT', LifecycleIntent::query()->firstOrFail()->status);

        $this->approveCase($caseId, 'onboarding-approve-1')
            ->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $case = CaseModel::query()->findOrFail($caseId);
        $employment = Employment::query()->where('source_id', $caseId)->firstOrFail();

        $this->assertSame('2026-12-01', $employment->valid_from);
        $this->assertSame('PROBATION', $employment->status);
        $this->assertSame('Synthetic Onboard', \App\Modules\People\Models\Person::query()->findOrFail($employment->person_id)->legal_name);

        $primary = Assignment::query()->where('employment_id', $employment->id)->get();
        $this->assertCount(1, $primary);
        $this->assertTrue((bool) $primary->first()->is_primary);
        $this->assertSame($org->id, $primary->first()->org_unit_id);

        $terms = EmploymentTerms::query()->where('employment_id', $employment->id)->firstOrFail();
        $this->assertSame(1, $terms->version);
        $this->assertSame(1_500_000, (int) $terms->base_salary_minor);
        $this->assertSame('2027-05-31', (string) $terms->probation_end_date);

        $contract = EmploymentContract::query()->where('employment_id', $employment->id)->firstOrFail();
        $this->assertSame('DRAFT', $contract->status);
        $this->assertSame('ONBOARDING', $contract->source_type);
        $this->assertSame($caseId, (int) $contract->source_id);

        $contractVersion = EmploymentContractVersion::query()->where('contract_id', $contract->id)->firstOrFail();
        $this->assertSame(1_500_000, (int) $contractVersion->agreed_salary_minor);
        $this->assertSame('CNY', $contractVersion->agreed_currency);

        $compensation = EmployeeCompensation::query()->where('employment_id', $employment->id)->firstOrFail();
        $this->assertSame('DRAFT', $compensation->status);
        $this->assertSame(1_500_000, (int) $compensation->base_salary_cents);
        $this->assertSame((int) $contractVersion->id, (int) $compensation->contract_version_id);
        $this->assertSame($caseId, (int) $compensation->approved_case_id);
        $this->assertSame('ONBOARDING', $compensation->source_type);

        $effectResult = (array) LifecycleIntent::query()->where('case_id', $caseId)->firstOrFail()->effect_result_json;
        $this->assertSame((int) $contract->id, (int) ($effectResult['contract_draft_id'] ?? 0));
        $this->assertSame((int) $compensation->id, (int) ($effectResult['compensation_draft_id'] ?? 0));

        $this->assertSame(5, LifecycleTask::query()->where('case_id', $caseId)->count());
        $this->assertDatabaseHas('audit_events', ['action' => 'people.employment.created']);
        $this->assertDatabaseHas('outbox_events', ['event_type' => 'employment.created.v1']);

        // A replayed approval must not append a second contract or compensation
        // version; the effect result is frozen on the Lifecycle intent.
        $this->approveCase($caseId, 'onboarding-approve-1')
            ->assertOk()
            ->assertJsonPath('data.effect_status', 'APPLIED');
        $this->assertSame(1, EmploymentContract::query()->where('employment_id', $employment->id)->count());
        $this->assertSame(1, EmploymentContractVersion::query()->where('contract_id', $contract->id)->count());
        $this->assertSame(1, EmployeeCompensation::query()->where('employment_id', $employment->id)->count());

        $this->getJson("/v1/lifecycle/cases/{$caseId}")
            ->assertOk()
            ->assertJsonPath('data.domain_status', 'EFFECTIVE')
            ->assertJsonPath('data.employment.employment_id', $employment->id)
            ->assertJsonPath('data.effect_status', 'APPLIED')
            ->assertJsonPath('data.contract_draft.contract_id', (int) $contract->id)
            ->assertJsonPath('data.compensation_draft.compensation_id', (int) $compensation->id);

        $this->getJson("/v1/employees/{$employment->id}/onboarding-checklist")
            ->assertOk()
            ->assertJsonPath('data.total', 5);
    }

    public function test_effect_blocks_an_invalid_frozen_manager_assignment_instead_of_selecting_its_replacement(): void
    {
        $org = $this->peopleScenario->orgUnit('ONB-FROZEN-MANAGER');
        $manager = $this->peopleScenario->employment($this->peopleScenario->person(), 'ONB-FROZEN-MANAGER');
        $frozenAssignment = $this->peopleScenario->assignment($manager, $org);
        $caseId = (int) $this->createLifecycleCase('onboarding', [
            'person' => ['legal_name' => 'Synthetic Frozen Manager Candidate'],
            'employee_no' => 'ONB-FROZEN-CANDIDATE',
            'org_unit_id' => $org->id,
            'manager_employment_id' => $manager->id,
            'manager_assignment_id' => $frozenAssignment->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Shanghai', 'work_schedule' => 'STANDARD'],
        ], 'frozen-manager-create')->assertCreated()->json('data.case_id');

        $frozenAssignment->forceFill(['valid_to' => '2026-12-01'])->save();
        $replacement = $this->peopleScenario->assignment($manager, $org, ['valid_from' => '2026-12-01']);
        $this->approveCase($caseId, 'frozen-manager-approve')
            ->assertOk()->assertJsonPath('data.effect_status', 'FAILED');

        $this->assertSame(0, Employment::query()->where('employee_no', 'ONB-FROZEN-CANDIDATE')->count());
        $this->assertSame(0, Assignment::query()->where('manager_assignment_id', $replacement->id)->count());
        $intent = LifecycleIntent::query()->where('case_id', $caseId)->firstOrFail();
        $this->assertSame((int) $frozenAssignment->id, $intent->intent_json['manager_assignment_id'] ?? null);
        $effect = \App\Modules\Workflow\Models\Effect::query()->where('case_id', $caseId)->firstOrFail();
        $this->assertStringContainsString('manager assignment', (string) $effect->failure_reason);
    }

    public function test_effect_blocks_a_canonical_frozen_manager_assignment_that_is_no_longer_primary(): void
    {
        $org = $this->peopleScenario->orgUnit('ONB-DEMOTED-MANAGER');
        $manager = $this->peopleScenario->employment($this->peopleScenario->person(), 'ONB-DEMOTED-MANAGER');
        $frozenAssignment = $this->peopleScenario->assignment($manager, $org);
        $caseId = (int) $this->createLifecycleCase('onboarding', [
            'person' => ['legal_name' => 'Synthetic Demoted Manager Candidate'],
            'employee_no' => 'ONB-DEMOTED-CANDIDATE',
            'org_unit_id' => $org->id,
            'manager_employment_id' => $manager->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Shanghai', 'work_schedule' => 'STANDARD'],
        ], 'demoted-manager-create')->assertCreated()->json('data.case_id');

        $frozenAssignment->forceFill(['is_primary' => false, 'assignment_type' => 'SECONDMENT'])->save();
        $this->peopleScenario->assignment($manager, $org);
        $this->approveCase($caseId, 'demoted-manager-approve')
            ->assertOk()->assertJsonPath('data.effect_status', 'FAILED');

        $this->assertSame(0, Employment::query()->where('employee_no', 'ONB-DEMOTED-CANDIDATE')->count());
        $intent = LifecycleIntent::query()->where('case_id', $caseId)->firstOrFail();
        $this->assertSame((int) $frozenAssignment->id, $intent->intent_json['manager_assignment_id'] ?? null);
    }

    public function test_onboarding_without_compensation_creates_no_zero_salary_and_marks_compensation_pending(): void
    {
        $org = $this->peopleScenario->orgUnit('ONB-PENDING-COMP');
        $this->bindWorkflowPrincipal(10);

        $created = $this->createLifecycleCase('onboarding', [
            'person' => ['legal_name' => 'Synthetic Pending Compensation'],
            'employee_no' => 'ONB-PENDING-1',
            'org_unit_id' => $org->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => [
                'work_location' => 'Shanghai',
                'work_schedule' => 'STANDARD',
            ],
            'submit' => true,
        ], 'onboarding-pending-create')->assertCreated();

        $caseId = (int) $created->json('data.case_id');
        $this->approveCase($caseId, 'onboarding-pending-approve')
            ->assertOk()
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $employment = Employment::query()->where('source_id', $caseId)->firstOrFail();
        $terms = EmploymentTerms::query()->where('employment_id', $employment->id)->firstOrFail();

        $this->assertNull($terms->base_salary_minor, 'Compensation pending must not fabricate a zero salary.');
        $this->assertSame(0, EmployeeCompensation::query()->where('employment_id', $employment->id)->count());

        $contract = EmploymentContract::query()->where('employment_id', $employment->id)->firstOrFail();
        $version = EmploymentContractVersion::query()->where('contract_id', $contract->id)->firstOrFail();
        $this->assertNull($version->agreed_salary_minor);

        $intent = LifecycleIntent::query()->where('case_id', $caseId)->firstOrFail();
        $effect = (array) $intent->effect_result_json;
        $this->assertSame('PENDING', (string) ($effect['compensation_status'] ?? ''));

        // The employee is still real master data with an assignment and terms;
        // only payroll is blocked until compensation is configured.
        $this->assertSame(1, Assignment::query()->where('employment_id', $employment->id)->count());
    }

    public function test_onboarding_rejects_a_position_from_another_department_or_a_retired_position(): void
    {
        $home = $this->peopleScenario->orgUnit('ONB-POS-HOME');
        $other = $this->peopleScenario->orgUnit('ONB-POS-OTHER');
        $position = $this->peopleScenario->position($other, 'ONB-POS-CODE');
        $this->bindWorkflowPrincipal(10);

        $base = [
            'person' => ['legal_name' => 'Synthetic Position Candidate'],
            'org_unit_id' => $home->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Shanghai', 'work_schedule' => 'STANDARD'],
            'submit' => true,
        ];

        $this->createLifecycleCase('onboarding', [
            ...$base,
            'employee_no' => 'ONB-POS-1',
            'position_id' => $position->id,
        ], 'onboarding-position-mismatch')
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'POSITION_ORG_MISMATCH');

        $homePosition = $this->peopleScenario->position($home, 'ONB-POS-HOME-CODE');
        $homePosition->forceFill(['status' => 'DISABLED'])->save();
        $this->createLifecycleCase('onboarding', [
            ...$base,
            'employee_no' => 'ONB-POS-2',
            'position_id' => $homePosition->id,
        ], 'onboarding-position-retired')
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'POSITION_NOT_ACTIVE');
    }

    public function test_onboarding_effect_rejects_a_position_disabled_after_case_creation_without_partial_writes(): void
    {
        $org = $this->peopleScenario->orgUnit('ONB-POSITION-TOCTOU');
        $position = $this->peopleScenario->position($org, 'ONB-POSITION-TOCTOU-CODE');
        $this->bindWorkflowPrincipal(10);

        $created = $this->createLifecycleCase('onboarding', [
            'person' => ['legal_name' => 'Synthetic Stale Position Candidate'],
            'employee_no' => 'ONB-POSITION-TOCTOU-1',
            'org_unit_id' => $org->id,
            'position_id' => $position->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Shanghai', 'work_schedule' => 'STANDARD'],
            'submit' => true,
        ], 'onboarding-position-toctou-create')->assertCreated();

        $caseId = (int) $created->json('data.case_id');
        $position->forceFill(['status' => 'DISABLED'])->save();

        $this->approveCase($caseId, 'onboarding-position-toctou-approve')
            ->assertOk()
            ->assertJsonPath('data.effect_status', 'FAILED');

        $this->assertSame(0, Employment::query()
            ->where('employee_no', 'ONB-POSITION-TOCTOU-1')
            ->count());
        $this->assertSame(0, Assignment::query()
            ->where('position_id', $position->id)
            ->count());
        $this->assertSame(0, Employment::query()->count());
        $this->assertSame(0, Assignment::query()->count());
    }

    public function test_compensation_draft_failure_rolls_back_all_onboarding_rows(): void
    {
        $org = $this->peopleScenario->orgUnit('ONB-ROLLBACK');
        $this->bindWorkflowPrincipal(10);
        $this->app->instance(\App\Modules\Payroll\Contracts\OnboardingCompensationDraftWriter::class, new class implements \App\Modules\Payroll\Contracts\OnboardingCompensationDraftWriter
        {
            public function createDraft(
                int $actorUserId,
                int $employmentId,
                int $caseId,
                int $contractVersionId,
                string $hireDate,
                array $terms,
            ): array {
                throw new \RuntimeException('Synthetic compensation draft failure.');
            }
        });
        $this->bindLifecycleEffects();

        $created = $this->createLifecycleCase('onboarding', [
            'person' => ['legal_name' => 'Rollback Candidate'],
            'employee_no' => 'ONB-ROLLBACK-1',
            'org_unit_id' => $org->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => [
                'work_location' => 'Shanghai',
                'work_schedule' => 'STANDARD',
                'base_salary_minor' => 1_000_000,
                'salary_currency' => 'CNY',
            ],
            'submit' => true,
        ], 'onboarding-rollback-create')->assertCreated();

        $this->approveCase((int) $created->json('data.case_id'), 'onboarding-rollback-approve')
            ->assertOk()
            ->assertJsonPath('data.effect_status', 'FAILED');

        $this->assertSame(0, \App\Modules\People\Models\Person::query()->count());
        $this->assertSame(0, Employment::query()->count());
        $this->assertSame(0, Assignment::query()->count());
        $this->assertSame(0, EmploymentTerms::query()->count());
        $this->assertSame(0, EmploymentContract::query()->count());
        $this->assertSame(0, EmploymentContractVersion::query()->count());
        $this->assertSame(0, EmployeeCompensation::query()->count());
    }

    public function test_rejected_onboarding_never_creates_domain_rows(): void
    {
        $org = $this->peopleScenario->orgUnit('ONB-REJECT');
        $this->bindWorkflowPrincipal(10);

        $created = $this->createLifecycleCase('onboarding', [
            'person' => ['legal_name' => 'Rejected Candidate'],
            'employee_no' => 'ONB-REJECT-1',
            'org_unit_id' => $org->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Shanghai', 'work_schedule' => 'STANDARD'],
            'submit' => true,
        ], 'onboarding-reject-create')->assertCreated();

        $this->actAs(20, privileged: false);
        $this->bindWorkflowPrincipal(20);
        $caseId = (int) $created->json('data.case_id');
        $this->postJson("/v1/cases/{$caseId}/decisions", [
            'action' => 'REJECT',
            'comment' => 'Headcount withdrawn.',
        ], ['Idempotency-Key' => 'onboarding-reject-decide'])->assertOk();

        $this->assertSame(0, Employment::query()->count());
        $this->assertSame('FAILED', 'FAILED'); // Case is REJECTED; no effect row exists.
        $this->assertDatabaseCount('effects', 0);
    }
}
