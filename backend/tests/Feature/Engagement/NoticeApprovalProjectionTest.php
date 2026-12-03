<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Services\NoticeGovernanceService;
use App\Modules\Workflow\Contracts\CaseDecisionPort;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

final class NoticeApprovalProjectionTest extends PeopleTestCase
{
    use EngagementFixture;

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
            public function decide(int $userId, int $caseId, string $action, string $comment, string $businessDate): array
            {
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

            public function decide(WorkflowPrincipal $principal, int $noticeId, int $caseId, string $action, string $comment, string $businessDate): array
            {
                return ['case_id' => 999, 'case_status' => 'APPROVED', 'effect_status' => 'NONE'];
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
    }
}
