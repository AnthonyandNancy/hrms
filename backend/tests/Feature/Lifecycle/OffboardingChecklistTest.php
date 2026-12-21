<?php

declare(strict_types=1);

namespace Tests\Feature\Lifecycle;

use App\Modules\Lifecycle\Domain\OffboardingChecklistCatalog;
use App\Modules\Lifecycle\Models\LifecycleTask;
use Tests\Support\LifecycleTestCase;

final class OffboardingChecklistTest extends LifecycleTestCase
{
    public function test_offboarding_creation_materializes_code_owned_checklist_and_ignores_client_status(): void
    {
        $scenario = $this->peopleScenario;
        $org = $scenario->orgUnit('OFF-MATERIALIZE-ORG');
        $employment = $scenario->employment($scenario->person(), 'OFF-0003');
        $scenario->assignment($employment, $org);

        $created = $this->createLifecycleCase('offboardings', [
            'employment_id' => $employment->id,
            'last_working_date' => '2026-11-30',
            'termination_type' => 'RESIGNATION',
            'reason_code' => 'PERSONAL',
            'checklist' => [[
                'task_code' => 'ACCOUNT_REVOCATION',
                'status' => 'DONE',
            ]],
            'submit' => true,
        ], 'offboard-materialize-create')->assertCreated();

        $caseId = (int) $created->json('data.case_id');
        $tasks = LifecycleTask::query()->where('case_id', $caseId)->orderBy('id')->get();

        $this->assertSame([
            'ACCOUNT_REVOCATION',
            'ASSET_RETURN',
            'CONTRACT_ARCHIVE',
            'FINAL_PAYROLL',
            'KNOWLEDGE_HANDOVER',
        ], $tasks->pluck('task_code')->all());
        $this->assertSame(['PENDING'], $tasks->pluck('status')->unique()->values()->all());
        $this->assertSame('2026-11-30', (string) $tasks->firstOrFail()->due_date);
    }

    public function test_offboarding_rejects_unresolved_required_checklist_at_effect_time(): void
    {
        $scenario = $this->peopleScenario;
        $org = $scenario->orgUnit('OFF-REJECT-ORG');
        $employment = $scenario->employment($scenario->person(), 'OFF-0002');
        $scenario->assignment($employment, $org);

        $created = $this->createLifecycleCase('offboardings', [
            'employment_id' => $employment->id,
            'last_working_date' => '2026-11-30',
            'termination_type' => 'RESIGNATION',
            'reason_code' => 'PERSONAL',
            'submit' => true,
        ], 'offboard-unresolved-create')->assertCreated();

        $caseId = (int) $created->json('data.case_id');

        LifecycleTask::query()->create([
            'case_id' => $caseId,
            'employment_id' => $employment->id,
            'task_code' => 'ACCOUNT_PROVISION',
            'title' => 'Provision',
            'status' => 'PENDING',
            'required' => true,
            'recorded_at' => $this->clock->now(),
            'source_type' => 'CASE',
            'source_id' => $caseId,
        ]);

        $this->approveCase($caseId, 'offboard-unresolved-approve')
            ->assertOk()
            ->assertJsonPath('data.effect_status', 'FAILED');

        $this->assertSame('ACTIVE', $employment->fresh()?->status);
    }

    public function test_offboarding_rejects_when_a_required_catalog_task_is_missing(): void
    {
        $scenario = $this->peopleScenario;
        $org = $scenario->orgUnit('OFF-MISSING-ORG');
        $employment = $scenario->employment($scenario->person(), 'OFF-0004');
        $scenario->assignment($employment, $org);

        $created = $this->createLifecycleCase('offboardings', [
            'employment_id' => $employment->id,
            'last_working_date' => '2026-11-30',
            'termination_type' => 'RESIGNATION',
            'reason_code' => 'PERSONAL',
            'submit' => true,
        ], 'offboard-missing-required-create')->assertCreated();
        $caseId = (int) $created->json('data.case_id');

        $tasks = LifecycleTask::query()->where('case_id', $caseId)->get();
        foreach ($tasks as $task) {
            if ($task->required) {
                $task->forceFill(['status' => LifecycleTask::STATUS_DONE])->save();
            }
        }
        $missingCode = OffboardingChecklistCatalog::items()[0]['task_code'];
        LifecycleTask::query()->where('case_id', $caseId)->where('task_code', $missingCode)->delete();

        $this->approveCase($caseId, 'offboard-missing-required-approve')
            ->assertOk()
            ->assertJsonPath('data.effect_status', 'FAILED');
        $this->assertSame('ACTIVE', $employment->fresh()?->status);
    }
}
