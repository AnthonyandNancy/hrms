<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use App\Modules\Workflow\Contracts\WorkflowPrincipalResolver;
use Illuminate\Support\Facades\DB;
use Tests\Support\EngagementFixture;
use Tests\Support\FakeWorkflowPrincipalResolver;
use Tests\Support\PeopleTestCase;

final class NoticeAdminOverrideTest extends PeopleTestCase
{
    use EngagementFixture;

    public function test_non_assignee_administrator_can_decide_with_audited_override_reason(): void
    {
        [$noticeId, $caseId, $fixture] = $this->pendingNotice();
        $this->administrator($fixture['user_b_id']);
        $reason = 'Synthetic independent administrator review reason.';

        $this->postJson("/v1/engagement/notices/{$noticeId}/decision", [
            'action' => 'APPROVE',
            'comment' => 'Synthetic notice approved.',
            'reason' => $reason,
        ], ['Idempotency-Key' => 'notice-admin-valid-reason'])
            ->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')
            ->assertJsonPath('data.notice_status', 'APPROVED');

        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'APPROVED']);
        $this->assertDatabaseHas('notices', ['id' => $noticeId, 'status' => 'APPROVED', 'approved_by' => $fixture['user_b_id']]);
        $this->assertDatabaseCount('decisions', 1);
        $this->assertDatabaseHas('decisions', ['case_id' => $caseId, 'actor_user_id' => $fixture['user_b_id'], 'action' => 'APPROVE']);
        $event = DB::table('audit_events')->where('action', 'workflow.decision.admin_override')->first();
        $this->assertNotNull($event);
        $metadata = json_decode((string) $event->metadata_json, true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame($reason, $metadata['reason']);

        $this->postJson("/v1/engagement/notices/{$noticeId}/decision", [
            'action' => 'APPROVE', 'comment' => 'Synthetic notice approved.', 'reason' => $reason,
        ], ['Idempotency-Key' => 'notice-admin-valid-reason'])->assertOk()->assertHeader('Idempotency-Replayed', 'true');
        $this->assertDatabaseCount('decisions', 1);
    }

    public function test_missing_or_short_override_reason_does_not_write_a_decision(): void
    {
        [$noticeId, $caseId, $fixture] = $this->pendingNotice();
        $this->administrator($fixture['user_b_id']);

        foreach ([null, 'short', '          '] as $index => $reason) {
            $this->postJson("/v1/engagement/notices/{$noticeId}/decision", [
                'action' => 'APPROVE', 'reason' => $reason,
            ], ['Idempotency-Key' => 'notice-admin-invalid-'.$index])
                ->assertUnprocessable()->assertJsonStructure(['data' => ['fields' => ['reason']]]);
        }

        $this->assertDatabaseCount('decisions', 0);
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'SUBMITTED']);
        $this->assertDatabaseHas('notices', ['id' => $noticeId, 'status' => 'PENDING_APPROVAL', 'approved_by' => null]);
    }

    public function test_assigned_hr_can_decide_without_override_reason(): void
    {
        [$noticeId, $caseId, $fixture] = $this->pendingNotice();
        $this->actAs($fixture['user_a_id'], $fixture['employment_a_id']);

        $this->postJson("/v1/engagement/notices/{$noticeId}/decision", [
            'action' => 'REJECT', 'comment' => 'Synthetic independent HR rejection.',
        ])->assertOk()->assertJsonPath('data.application_status', 'REJECTED');

        $this->assertDatabaseHas('cases', ['id' => $caseId, 'status' => 'REJECTED']);
        $this->assertDatabaseHas('notices', ['id' => $noticeId, 'status' => 'REJECTED']);
        $this->assertDatabaseMissing('audit_events', ['action' => 'workflow.decision.admin_override']);
    }

    /** @return array{int, int, array<string, mixed>} */
    private function pendingNotice(): array
    {
        $fixture = $this->workforceFixture();
        $this->assignCaseApprover($fixture['user_a_id']);
        $this->actAs($fixture['manager_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic administrator override notice',
            'body' => 'Synthetic notice body for the real Case decision path.',
            'audience' => 'ALL',
        ])->assertCreated()->json('data.id');
        $caseId = (int) $this->postJson("/v1/engagement/notices/{$noticeId}/submit")
            ->assertCreated()->json('data.approval_case_id');

        return [$noticeId, $caseId, $fixture];
    }

    private function administrator(int $userId): void
    {
        $this->actAs($userId);
        $resolver = new FakeWorkflowPrincipalResolver;
        $resolver->setPrincipal(new WorkflowPrincipal(
            userId: $userId, employmentId: null, authVersion: 1, isPrivileged: false,
            capabilities: ['workflow.case.read', 'workflow.case.decide', 'workflow.case.admin'],
        ));
        $this->app->instance(WorkflowPrincipalResolver::class, $resolver);
    }
}
