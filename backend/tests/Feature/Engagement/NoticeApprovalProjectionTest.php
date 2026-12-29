<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAggregate;
use App\Modules\Engagement\Services\NoticeGovernanceService;
use App\Modules\IAM\Models\Role;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Contracts\CaseDecisionPort;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use Illuminate\Support\Facades\DB;
use Tests\Support\EngagementFixture;
use Tests\Support\FakeAssigneeDirectory;
use Tests\Support\PeopleTestCase;

final class NoticeApprovalProjectionTest extends PeopleTestCase
{
    use EngagementFixture;

    public function test_notice_assignee_conflict_preserves_the_draft_and_submission_key(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        Role::query()->firstOrCreate(
            ['code' => 'HR_ADMIN'],
            ['name' => 'Synthetic HR approver role', 'purpose' => 'Notice approval fixture'],
        );
        $assignees = new FakeAssigneeDirectory;
        $this->app->instance(AssigneeDirectory::class, $assignees);
        $noticeId = $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic notice awaiting a configured approver',
            'body' => 'Synthetic body for notice approval conflict coverage.',
            'audience' => 'ALL',
        ], ['Idempotency-Key' => 'create-approval-conflict-notice'])->assertCreated()->json('data.id');
        $headers = ['Idempotency-Key' => 'submit-approval-conflict-notice'];

        $this->postJson("/v1/engagement/notices/{$noticeId}/submit", [], $headers)
            ->assertConflict()
            ->assertJsonPath('data.reason', 'WORKFLOW_ASSIGNEE_UNRESOLVED')
            ->assertJsonStructure(['request_id']);
        $this->assertDatabaseCount('cases', 0);
        $this->assertDatabaseCount('workflow_tasks', 0);
        $this->assertDatabaseHas('notices', ['id' => $noticeId, 'status' => 'DRAFT', 'approval_case_id' => null]);

        $assignees->roleUsers['HR_ADMIN'] = [$fixture['user_a_id']];
        $this->postJson("/v1/engagement/notices/{$noticeId}/submit", [], $headers)
            ->assertCreated()
            ->assertJsonPath('data.status', 'PENDING_APPROVAL');
        $this->assertDatabaseCount('notices', 1);
        $this->assertDatabaseCount('cases', 1);
        $this->assertDatabaseCount('workflow_tasks', 1);
    }

    public function test_generic_workflow_decision_is_reflected_by_notice_effective_status(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $notice = Notice::query()->create([
            'title' => 'Projection approval notice',
            'body' => 'Synthetic body for generic workflow projection.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_PENDING_APPROVAL,
            'approval_case_id' => 999,
            'requires_ack' => false,
            'audience_count' => 2,
        ]);
        $this->app->instance(CaseDecisionPort::class, new class implements CaseDecisionPort
        {
            public function pendingCaseIds(int $userId, array $caseTypes): array
            {
                return [];
            }

            public function approvalContext(int $userId, int $caseId, ?string $overrideDomainCapability = null): array
            {
                return ['can_decide' => false, 'can_admin_override' => false, 'requires_reason' => false];
            }

            public function decideMany(
                int $userId,
                array $caseIds,
                string $action,
                string $comment,
                ?string $reason = null,
                ?string $overrideDomainCapability = null,
            ): array {
                return array_fill_keys($caseIds, ['case_id' => 999, 'case_status' => 'APPROVED', 'effect_status' => 'NONE']);
            }

            public function decide(
                int $userId,
                int $caseId,
                string $action,
                string $comment,
                string $businessDate,
                ?string $reason = null,
                ?string $overrideDomainCapability = null,
            ): array {
                return ['case_id' => 999, 'case_status' => 'APPROVED', 'effect_status' => 'NONE', 'business_date' => '2026-11-23'];
            }
        });
        $this->app->instance(\App\Modules\Engagement\Contracts\NoticeApprovalPort::class, new class implements \App\Modules\Engagement\Contracts\NoticeApprovalPort
        {
            public function ensureTemplate(): void {}

            public function open(WorkflowPrincipal $principal, int $noticeId, string $title, int $audienceCount, array $recipientUserIds, string $businessDate): array
            {
                return ['case_id' => 999, 'case_no' => 'CASE-999', 'status' => 'SUBMITTED'];
            }

            public function decide(WorkflowPrincipal $principal, int $noticeId, int $caseId, string $action, string $comment, string $businessDate, ?string $reason = null): array
            {
                return ['case_id' => 999, 'case_status' => 'APPROVED', 'effect_status' => 'NONE'];
            }

            public function statuses(array $caseIds): array
            {
                return array_fill_keys($caseIds, 'APPROVED');
            }

            public function find(int $caseId): array
            {
                return ['status' => 'APPROVED', 'payload' => ['notice_id' => 1]];
            }
        });

        $payload = app(NoticeGovernanceService::class)->revisions(
            $this->actAs($fixture['manager_id'], $fixture['employment_a_id']),
            (int) $notice->id,
            '2026-11-23',
        );

        $this->assertSame('APPROVED', $payload[0]['status']);
        $this->assertSame('PENDING_APPROVAL', $payload[0]['storedStatus']);
        $this->assertSame('PENDING_APPROVAL', (string) $notice->refresh()->status);

        $this->getJson('/v1/engagement/notices/'.(int) $notice->id)
            ->assertOk()
            ->assertJsonPath('data.status', 'APPROVED')
            ->assertJsonPath('data.application_status', 'APPROVED')
            ->assertJsonPath('data.effect_status', 'NONE')
            ->assertJsonPath('data.storedStatus', 'PENDING_APPROVAL');

        $this->getJson('/v1/engagement/notices?filter=managed')
            ->assertOk()
            ->assertJsonPath('data.items.0.status', 'APPROVED')
            ->assertJsonPath('data.items.0.application_status', 'APPROVED')
            ->assertJsonPath('data.items.0.effect_status', 'NONE')
            ->assertJsonPath('data.items.0.storedStatus', 'PENDING_APPROVAL');
    }

    public function test_keyword_and_status_filters_are_applied_before_pagination(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        Notice::query()->create([
            'title' => 'Unrelated published notice',
            'body' => 'Synthetic unrelated body.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-22 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_PUBLISHED,
            'requires_ack' => false,
            'audience_count' => 1,
        ]);
        $target = Notice::query()->create([
            'title' => 'Unique sentinel keyword',
            'body' => 'Synthetic body carrying the unique sentinel keyword.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-21 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_PUBLISHED,
            'requires_ack' => false,
            'audience_count' => 1,
        ]);

        $this->getJson('/v1/engagement/notices?filter=managed&q=sentinel&page=1&page_size=1')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.id', (int) $target->id);

        $draft = Notice::query()->create([
            'title' => 'Synthetic draft status filter',
            'body' => 'Synthetic draft body.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_DRAFT,
            'requires_ack' => false,
            'audience_count' => 1,
        ]);

        $this->getJson('/v1/engagement/notices?filter=managed&status=DRAFT')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.id', (int) $draft->id);
    }

    public function test_revision_history_reports_each_revisions_own_acknowledgement_facts(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $first = Notice::query()->create([
            'title' => 'Revision one acknowledgement facts',
            'body' => 'Synthetic first revision body.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-21 00:00:00',
            'retract_at' => '2026-11-22 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_RETRACTED,
            'requires_ack' => true,
            'audience_count' => 2,
        ]);
        DB::table('notice_acknowledgements')->insert([
            ['notice_id' => (int) $first->id, 'user_id' => $fixture['user_a_id'], 'acknowledged_at' => '2026-11-21 01:00:00'],
            ['notice_id' => (int) $first->id, 'user_id' => $fixture['user_b_id'], 'acknowledged_at' => '2026-11-21 02:00:00'],
        ]);

        $aggregate = NoticeAggregate::query()->whereKey((int) $first->aggregate_id)->firstOrFail();
        $second = Notice::query()->create([
            'title' => 'Revision two acknowledgement facts',
            'body' => 'Synthetic second revision body.',
            'audience_json' => ['type' => 'ORG', 'label' => 'Org A', 'org_unit_ids' => [$fixture['org_a_id']]],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_DRAFT,
            'requires_ack' => false,
            'audience_count' => 1,
            'aggregate_id' => (int) $aggregate->id,
            'revision_no' => 2,
            'previous_revision_id' => (int) $first->id,
        ]);
        $aggregate->forceFill(['current_revision_id' => (int) $second->id])->save();

        $history = $this->getJson('/v1/engagement/notices/'.(int) $second->id.'/revisions')
            ->assertOk()
            ->json('data.items');

        $this->assertCount(2, $history);
        $this->assertSame((int) $second->id, (int) $history[0]['id']);
        $this->assertSame(0, (int) $history[0]['acknowledgementCount']);
        $this->assertSame((int) $first->id, (int) $history[1]['id']);
        $this->assertSame(2, (int) $history[1]['acknowledgementCount']);
        $this->assertSame(['Synthetic first revision body.'], $history[1]['body']);
        $this->assertSame('ALL', $history[1]['audience']);
        $this->assertTrue((bool) $history[1]['trashed'] === false);
        $this->assertFalse((bool) $history[1]['is_current']);

        $this->getJson('/v1/engagement/notices/'.(int) $second->id)
            ->assertOk()
            ->assertJsonPath('data.acknowledgementCount', 0);
    }
}
