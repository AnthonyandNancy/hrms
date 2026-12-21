<?php

declare(strict_types=1);

namespace Tests\Feature\Workflow;

use App\Modules\Platform\Models\AuditEvent;
use App\Modules\Workflow\Models\Decision;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\WorkflowTestHelpers;
use Tests\TestCase;

class DelegationTest extends TestCase
{
    use RefreshDatabase;
    use WorkflowTestHelpers;

    public function test_delegation_creation_requires_an_idempotency_key(): void
    {
        $this->bootWorkflow(userId: 10);
        $this->autoIdempotencyTestKeys = false;

        $this->postJson('/v1/delegations', [
            'proxy_user_id' => 20,
            'valid_from' => '2026-11-20',
            'valid_to' => '2026-11-30',
        ])->assertUnprocessable()
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_KEY_REQUIRED');

        $this->assertDatabaseCount('workflow_delegations', 0);
    }

    public function test_audit_failure_rolls_back_delegation_create_and_revoke(): void
    {
        $this->bootWorkflow(userId: 10);
        $recorder = $this->app->make(\App\Shared\Observability\AuditRecorder::class);
        $failing = new class($recorder) implements \App\Shared\Observability\AuditRecorder
        {
            public bool $fail = true;

            public function __construct(private readonly \App\Shared\Observability\AuditRecorder $recorder) {}

            public function record(?int $actorUserId, string $action, string $aggregateType, int|string $aggregateId, array $before = [], array $after = [], array $metadata = []): void
            {
                $this->recorder->record($actorUserId, $action, $aggregateType, $aggregateId, $before, $after, $metadata);
                if ($this->fail) {
                    throw new \RuntimeException('Synthetic audit failure.');
                }
            }
        };
        $payload = ['proxy_user_id' => 20, 'valid_from' => '2026-11-20', 'valid_to' => '2026-11-30'];
        $headers = ['Idempotency-Key' => 'delegation-audit-rollback'];
        $this->app->instance(\App\Shared\Observability\AuditRecorder::class, $failing);
        $this->postJson('/v1/delegations', $payload, $headers)->assertStatus(500);
        $this->assertDatabaseCount('workflow_delegations', 0);
        $this->assertSame(0, AuditEvent::query()->where('action', 'workflow.delegation.created')->count());

        $failing->fail = false;
        $id = $this->postJson('/v1/delegations', $payload, $headers)->assertCreated()->json('data.id');
        $this->app->instance(\App\Shared\Observability\AuditRecorder::class, $failing);
        $failing->fail = true;
        $this->deleteJson("/v1/delegations/{$id}")->assertStatus(500);
        $this->assertDatabaseHas('workflow_delegations', ['id' => $id, 'active' => true, 'revoked_at' => null]);
        $this->assertSame(0, AuditEvent::query()->where('action', 'workflow.delegation.revoked')->count());
    }

    public function test_requester_cannot_approve_as_an_independent_assignees_proxy(): void
    {
        $this->bootWorkflow(userId: 20);
        $template = $this->createTemplate([], $this->singleApprovalDefinition([], 'USER', ['user_id' => 10]));
        $case = $this->submittedCase($template);
        $this->actAs(10);
        $this->postJson('/v1/delegations', [
            'proxy_user_id' => 20, 'valid_from' => '2026-11-20', 'valid_to' => '2026-11-30',
            'scope' => ['case_type' => 'leave.request', 'actions' => ['APPROVE']],
        ], ['Idempotency-Key' => 'requester-proxy-delegation'])->assertCreated();
        $this->actAs(20, ['workflow.case.read', 'workflow.case.decide']);

        $this->decideThroughApi($case->id, 'requester-proxy-approval')->assertConflict()
            ->assertJsonPath('data.reason', 'SELF_APPROVAL_FORBIDDEN');
        $this->assertSame(0, Decision::query()->where('case_id', $case->id)->count());
        $this->assertSame(0, \App\Modules\Workflow\Models\Effect::query()->where('case_id', $case->id)->count());
        $this->assertSame('SUBMITTED', $case->refresh()->status->value);
    }

    public function test_proxy_cannot_approve_on_behalf_of_the_requester(): void
    {
        $this->bootWorkflow(userId: 10);
        $template = $this->createTemplate([], $this->singleApprovalDefinition([], 'USER', ['user_id' => 10]));
        $case = $this->submittedCase($template);
        $this->postJson('/v1/delegations', [
            'proxy_user_id' => 20, 'valid_from' => '2026-11-20', 'valid_to' => '2026-11-30',
            'scope' => ['case_type' => 'leave.request', 'actions' => ['APPROVE']],
        ], ['Idempotency-Key' => 'represented-requester-delegation'])->assertCreated();
        $this->actAs(20, ['workflow.case.read', 'workflow.case.decide']);

        $this->decideThroughApi($case->id, 'represented-requester-approval')->assertConflict()
            ->assertJsonPath('data.reason', 'SELF_APPROVAL_FORBIDDEN');
        $this->assertSame(0, Decision::query()->where('case_id', $case->id)->count());
        $this->assertSame(0, \App\Modules\Workflow\Models\Effect::query()->where('case_id', $case->id)->count());
        $this->assertSame('SUBMITTED', $case->refresh()->status->value);
    }

    public function test_proxy_within_range_and_scope_can_approve_on_behalf_of_assignee(): void
    {
        $this->bootWorkflow(userId: 20);
        $template = $this->createTemplate();
        $case = $this->submittedCaseForIndependentApprover($template);

        $this->actAs(10);
        $delegation = $this->postJson('/v1/delegations', [
            'proxy_user_id' => 20,
            'valid_from' => '2026-11-20',
            'valid_to' => '2026-11-30',
            'max_amount_minor' => 2000,
            'scope' => ['case_type' => 'leave.request', 'actions' => ['APPROVE']],
        ], ['Idempotency-Key' => 'delegation-key-1'])->assertCreated()->json('data');

        $this->actAs(20, ['workflow.case.read', 'workflow.case.create', 'workflow.case.decide']);
        $this->decideThroughApi($case->id, 'delegated-decision-key-1')->assertSuccessful();

        $decision = Decision::query()->where('case_id', $case->id)->firstOrFail();
        $this->assertSame(20, $decision->actor_user_id);
        $this->assertSame(10, $decision->actor_snapshot_json['on_behalf_of_user_id']);
        $this->assertSame($delegation['id'], $decision->actor_snapshot_json['delegation_id']);

        $this->assertDatabaseHas('audit_events', [
            'action' => 'workflow.delegation.used',
            'aggregate_type' => 'case',
            'aggregate_id' => (string) $case->id,
        ]);
    }

    public function test_repeating_the_same_delegation_intent_reuses_one_delegation(): void
    {
        $this->bootWorkflow(userId: 20);
        $this->actAs(10);
        $payload = [
            'proxy_user_id' => 20,
            'valid_from' => '2026-11-20',
            'valid_to' => '2026-11-30',
            'scope' => ['case_type' => 'leave.request', 'actions' => ['APPROVE']],
        ];
        $headers = ['Idempotency-Key' => 'delegation-same-intent'];

        $first = $this->postJson('/v1/delegations', $payload, $headers)->assertCreated();
        $this->assertSame(1, AuditEvent::query()->where('action', 'workflow.delegation.created')->count());
        $createdAudit = AuditEvent::query()->where('action', 'workflow.delegation.created')->firstOrFail();
        $this->assertSame(10, $createdAudit->actor_user_id);
        $this->assertSame('workflow_delegation', $createdAudit->aggregate_type);
        $this->assertSame((string) $first->json('data.id'), $createdAudit->aggregate_id);
        $this->assertNotEmpty($first->json('request_id'));
        $this->assertSame((string) $first->json('request_id'), $createdAudit->request_id);
        $this->assertNull($createdAudit->before_json);
        $this->assertNull($createdAudit->metadata_json);
        $this->assertSame([
            'proxy_user_id' => 20,
            'principal_user_id' => 10,
            'valid_from' => '2026-11-20',
            'valid_to' => '2026-11-30',
            'max_amount_minor' => null,
            'active' => true,
        ], $createdAudit->after_json);
        $this->assertArrayNotHasKey('scope', $createdAudit->after_json);

        $second = $this->postJson('/v1/delegations', $payload, $headers)->assertOk();

        $this->assertSame($first->json('data.id'), $second->json('data.id'));
        $this->assertDatabaseCount('workflow_delegations', 1);
        $this->assertSame(1, AuditEvent::query()->where('action', 'workflow.delegation.created')->count());
    }

    public function test_failed_delegation_create_and_revoke_do_not_audit(): void
    {
        $this->bootWorkflow(userId: 10);

        $this->postJson('/v1/delegations', [
            'proxy_user_id' => 10,
            'valid_from' => '2026-11-20',
            'valid_to' => '2026-11-30',
        ], ['Idempotency-Key' => 'delegation-failed-create'])
            ->assertStatus(422);

        $this->deleteJson('/v1/delegations/999999')->assertNotFound();

        $this->assertSame(0, AuditEvent::query()->whereIn('action', [
            'workflow.delegation.created',
            'workflow.delegation.revoked',
        ])->count());
    }

    public function test_revoke_audits_only_the_first_revoke(): void
    {
        $this->bootWorkflow(userId: 10);
        $delegation = $this->postJson('/v1/delegations', [
            'proxy_user_id' => 20,
            'valid_from' => '2026-11-20',
            'valid_to' => '2026-11-30',
        ], ['Idempotency-Key' => 'delegation-revoke-create'])->assertCreated();

        $delegationId = (int) $delegation->json('data.id');
        $first = $this->deleteJson("/v1/delegations/{$delegationId}")->assertOk();
        $this->assertSame(1, AuditEvent::query()->where('action', 'workflow.delegation.revoked')->count());
        $revokedAudit = AuditEvent::query()->where('action', 'workflow.delegation.revoked')->firstOrFail();
        $this->assertSame(10, $revokedAudit->actor_user_id);
        $this->assertSame('workflow_delegation', $revokedAudit->aggregate_type);
        $this->assertSame((string) $delegationId, $revokedAudit->aggregate_id);
        $this->assertNotEmpty($first->json('request_id'));
        $this->assertSame((string) $first->json('request_id'), $revokedAudit->request_id);
        $this->assertSame(['active' => true], $revokedAudit->before_json);
        $this->assertFalse($revokedAudit->after_json['active']);
        $this->assertArrayHasKey('revoked_at', $revokedAudit->after_json);

        $this->deleteJson("/v1/delegations/{$delegationId}")->assertOk();

        $this->assertSame(1, AuditEvent::query()->where('action', 'workflow.delegation.revoked')->count());
    }

    public function test_expired_delegation_is_rejected(): void
    {
        $this->bootWorkflow(userId: 20);
        $template = $this->createTemplate();
        $case = $this->submittedCase($template);

        $this->actAs(10);
        $this->postJson('/v1/delegations', [
            'proxy_user_id' => 20,
            'valid_from' => '2026-11-01',
            'valid_to' => '2026-11-10',
            'scope' => ['case_type' => 'leave.request'],
        ], ['Idempotency-Key' => 'delegation-key-2'])->assertCreated();

        $this->actAs(20, ['workflow.case.read', 'workflow.case.create', 'workflow.case.decide']);
        $this->decideThroughApi($case->id, 'expired-delegation-key-1')
            ->assertNotFound()
            ->assertJsonPath('code', 'NOT_FOUND');

        $this->assertSame(0, Decision::query()->count());
    }

    public function test_delegation_amount_limit_is_enforced(): void
    {
        $this->bootWorkflow(userId: 20);
        $template = $this->createTemplate();
        $case = $this->submittedCase($template, ['payload' => ['amount_minor' => 5000]]);

        $this->actAs(10);
        $this->postJson('/v1/delegations', [
            'proxy_user_id' => 20,
            'valid_from' => '2026-11-20',
            'valid_to' => '2026-11-30',
            'max_amount_minor' => 1000,
            'scope' => ['case_type' => 'leave.request'],
        ], ['Idempotency-Key' => 'delegation-key-3'])->assertCreated();

        $this->actAs(20, ['workflow.case.read', 'workflow.case.create', 'workflow.case.decide']);
        $this->decideThroughApi($case->id, 'over-limit-key-1')->assertNotFound();
    }

    public function test_delegation_out_of_scope_is_rejected(): void
    {
        $this->bootWorkflow(userId: 20);
        $template = $this->createTemplate(['code' => 'transfer.request']);
        $case = $this->submittedCase($template, ['type' => 'transfer.request']);

        $this->actAs(10);
        $this->postJson('/v1/delegations', [
            'proxy_user_id' => 20,
            'valid_from' => '2026-11-20',
            'valid_to' => '2026-11-30',
            'scope' => ['case_type' => 'leave.request'],
        ], ['Idempotency-Key' => 'delegation-key-4'])->assertCreated();

        $this->actAs(20, ['workflow.case.read', 'workflow.case.create', 'workflow.case.decide']);
        $this->decideThroughApi($case->id, 'wrong-scope-key-1')->assertNotFound();
    }

    public function test_revoked_delegation_cannot_be_used(): void
    {
        $this->bootWorkflow(userId: 20);
        $template = $this->createTemplate();
        $case = $this->submittedCase($template);

        $this->actAs(10);
        $delegationId = $this->postJson('/v1/delegations', [
            'proxy_user_id' => 20,
            'valid_from' => '2026-11-20',
            'valid_to' => '2026-11-30',
        ], ['Idempotency-Key' => 'delegation-key-5'])->assertCreated()->json('data.id');

        $this->deleteJson("/v1/delegations/{$delegationId}")
            ->assertOk()
            ->assertJsonPath('data.active', false);

        $this->actAs(20, ['workflow.case.read', 'workflow.case.create', 'workflow.case.decide']);
        $this->decideThroughApi($case->id, 'revoked-key-1')->assertNotFound();
    }
}
