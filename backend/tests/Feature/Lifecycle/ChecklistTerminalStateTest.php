<?php

declare(strict_types=1);

namespace Tests\Feature\Lifecycle;

use App\Modules\Lifecycle\Models\LifecycleTask;
use App\Modules\Platform\Models\AuditEvent;
use Tests\Support\LifecycleTestCase;

final class ChecklistTerminalStateTest extends LifecycleTestCase
{
    public function test_pending_onboarding_task_can_be_completed(): void
    {
        $task = $this->onboardingTask();

        $this->patchJson("/v1/onboarding-tasks/{$task->id}", [
            'status' => 'DONE',
        ], ['Idempotency-Key' => 'checklist-onboarding-done'])->assertOk()
            ->assertJsonPath('data.id', $task->id)
            ->assertJsonPath('data.status', 'DONE');

        $task->refresh();
        $this->assertNotNull($task->completed_at);
        $this->assertSame(10, (int) $task->completed_by_user_id);
        $this->assertDatabaseHas('audit_events', [
            'action' => 'lifecycle.checklist.updated',
            'aggregate_type' => 'lifecycle_task',
            'aggregate_id' => $task->id,
        ]);
    }

    public function test_pending_offboarding_task_requires_a_reason_before_it_can_be_waived(): void
    {
        $task = $this->offboardingTask();

        $this->patchJson("/v1/onboarding-tasks/{$task->id}", [
            'status' => 'WAIVED',
        ], ['Idempotency-Key' => 'checklist-offboarding-waive-missing-reason'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'CHECKLIST_WAIVER_REASON_REQUIRED');

        $this->assertSame('PENDING', (string) $task->fresh()->status);

        $this->patchJson("/v1/onboarding-tasks/{$task->id}", [
            'status' => 'WAIVED',
            'waiver_reason' => 'Synthetic manager handover exemption.',
        ], ['Idempotency-Key' => 'checklist-offboarding-waived'])->assertOk()
            ->assertJsonPath('data.status', 'WAIVED')
            ->assertJsonPath('data.waiver_reason', 'Synthetic manager handover exemption.');

        $task->refresh();
        $this->assertNotNull($task->completed_at);
        $this->assertSame(10, (int) $task->completed_by_user_id);
    }

    public function test_done_task_cannot_be_changed_to_waived_and_keeps_its_completion_facts(): void
    {
        $task = $this->offboardingTask();
        $this->resolveTask($task, 'DONE', 'checklist-done-before-waive');

        $task->refresh();
        $before = $this->terminalSnapshot($task);
        $auditCount = AuditEvent::query()->count();

        $this->patchJson("/v1/onboarding-tasks/{$task->id}", [
            'status' => 'WAIVED',
            'waiver_reason' => 'Synthetic late waiver attempt.',
        ], ['Idempotency-Key' => 'checklist-done-to-waived'])->assertStatus(409)
            ->assertJsonPath('code', 'CONFLICT')
            ->assertJsonPath('data.reason', 'CHECKLIST_ALREADY_RESOLVED');

        $task->refresh();
        $this->assertSame($before, $this->terminalSnapshot($task));
        $this->assertSame($auditCount, AuditEvent::query()->count());
    }

    public function test_waived_task_cannot_be_changed_to_done_and_keeps_its_completion_facts(): void
    {
        $task = $this->offboardingTask();
        $this->resolveTask($task, 'WAIVED', 'checklist-waived-before-done', 'Synthetic waiver reason.');

        $task->refresh();
        $before = $this->terminalSnapshot($task);
        $auditCount = AuditEvent::query()->count();

        $this->patchJson("/v1/onboarding-tasks/{$task->id}", [
            'status' => 'DONE',
        ], ['Idempotency-Key' => 'checklist-waived-to-done'])->assertStatus(409)
            ->assertJsonPath('code', 'CONFLICT')
            ->assertJsonPath('data.reason', 'CHECKLIST_ALREADY_RESOLVED');

        $task->refresh();
        $this->assertSame($before, $this->terminalSnapshot($task));
        $this->assertSame($auditCount, AuditEvent::query()->count());
    }

    public function test_done_task_with_a_new_idempotency_key_is_a_conflict_without_a_second_audit(): void
    {
        $task = $this->offboardingTask();
        $this->resolveTask($task, 'DONE', 'checklist-done-replay-base');

        $auditCount = AuditEvent::query()
            ->where('action', 'lifecycle.checklist.updated')
            ->where('aggregate_id', $task->id)
            ->count();

        $this->patchJson("/v1/onboarding-tasks/{$task->id}", [
            'status' => 'DONE',
        ], ['Idempotency-Key' => 'checklist-done-new-key'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'CHECKLIST_ALREADY_RESOLVED');

        $this->assertSame($auditCount, AuditEvent::query()
            ->where('action', 'lifecycle.checklist.updated')
            ->where('aggregate_id', $task->id)
            ->count());
    }

    public function test_unknown_current_task_status_is_a_conflict_without_a_write_or_audit(): void
    {
        $task = $this->offboardingTask();
        $task->forceFill(['status' => 'BLOCKED'])->save();
        $auditCount = AuditEvent::query()->count();

        $this->patchJson("/v1/onboarding-tasks/{$task->id}", [
            'status' => 'DONE',
        ], ['Idempotency-Key' => 'checklist-unknown-status'])->assertStatus(409)
            ->assertJsonPath('code', 'CONFLICT')
            ->assertJsonPath('data.reason', 'CHECKLIST_INVALID_TRANSITION');

        $task->refresh();
        $this->assertSame('BLOCKED', (string) $task->status);
        $this->assertNull($task->completed_at);
        $this->assertNull($task->completed_by_user_id);
        $this->assertSame($auditCount, AuditEvent::query()->count());
    }

    public function test_same_idempotency_key_replays_the_resolution_without_a_second_audit(): void
    {
        $task = $this->offboardingTask();
        $payload = ['status' => 'DONE'];
        $headers = ['Idempotency-Key' => 'checklist-same-key-replay'];

        $first = $this->patchJson("/v1/onboarding-tasks/{$task->id}", $payload, $headers)->assertOk();
        $replay = $this->patchJson("/v1/onboarding-tasks/{$task->id}", $payload, $headers)->assertOk();

        $this->assertSame($first->json('data'), $replay->json('data'));
        $this->assertSame(1, AuditEvent::query()
            ->where('action', 'lifecycle.checklist.updated')
            ->where('aggregate_id', $task->id)
            ->count());
    }

    private function onboardingTask(): LifecycleTask
    {
        $org = $this->peopleScenario->orgUnit('CHECKLIST-ONBOARDING-ORG');
        $this->bindWorkflowPrincipal(10);

        $created = $this->createLifecycleCase('onboarding', [
            'person' => ['legal_name' => 'Synthetic Checklist Onboarding'],
            'employee_no' => 'CHECKLIST-ONBOARDING-1',
            'org_unit_id' => $org->id,
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'terms' => ['work_location' => 'Shanghai', 'work_schedule' => 'STANDARD'],
            'submit' => true,
        ], 'checklist-onboarding-create')->assertCreated();

        $caseId = (int) $created->json('data.case_id');

        $this->approveCase($caseId, 'checklist-onboarding-approve')
            ->assertOk()
            ->assertJsonPath('data.effect_status', 'APPLIED');

        return LifecycleTask::query()
            ->where('case_id', $caseId)
            ->where('status', LifecycleTask::STATUS_PENDING)
            ->orderBy('id')
            ->firstOrFail();
    }

    private function offboardingTask(): LifecycleTask
    {
        $org = $this->peopleScenario->orgUnit('CHECKLIST-OFFBOARDING-ORG');
        $employment = $this->peopleScenario->employment($this->peopleScenario->person(), 'CHECKLIST-OFFBOARDING-1');
        $this->peopleScenario->assignment($employment, $org);

        $created = $this->createLifecycleCase('offboardings', [
            'employment_id' => $employment->id,
            'last_working_date' => '2026-11-30',
            'termination_type' => 'RESIGNATION',
            'reason_code' => 'PERSONAL',
            'submit' => true,
        ], 'checklist-offboarding-create')->assertCreated();

        return LifecycleTask::query()
            ->where('case_id', (int) $created->json('data.case_id'))
            ->where('status', LifecycleTask::STATUS_PENDING)
            ->orderBy('id')
            ->firstOrFail();
    }

    private function resolveTask(
        LifecycleTask $task,
        string $status,
        string $idempotencyKey,
        ?string $waiverReason = null,
    ): void {
        $payload = ['status' => $status];

        if ($waiverReason !== null) {
            $payload['waiver_reason'] = $waiverReason;
        }

        $this->patchJson("/v1/onboarding-tasks/{$task->id}", $payload, [
            'Idempotency-Key' => $idempotencyKey,
        ])->assertOk()->assertJsonPath('data.status', $status);
    }

    /**
     * @return array{status: string, waiver_reason: string|null, completed_at: string|null, completed_by_user_id: int|null}
     */
    private function terminalSnapshot(LifecycleTask $task): array
    {
        return [
            'status' => (string) $task->status,
            'waiver_reason' => $task->waiver_reason !== null ? (string) $task->waiver_reason : null,
            'completed_at' => $task->completed_at?->toIso8601ZuluString(),
            'completed_by_user_id' => $task->completed_by_user_id !== null ? (int) $task->completed_by_user_id : null,
        ];
    }
}
