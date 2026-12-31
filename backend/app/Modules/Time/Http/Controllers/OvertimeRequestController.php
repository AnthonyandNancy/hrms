<?php

declare(strict_types=1);

namespace App\Modules\Time\Http\Controllers;

use App\Modules\IAM\Contracts\AllowedActionResolver;
use App\Modules\Time\Contracts\TimeActor;
use App\Modules\Time\Http\TimeRequestScope;
use App\Modules\Time\Services\OvertimeRequestService;
use App\Modules\Workflow\Contracts\WorkflowCaseGateway;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\PrincipalResolver;
use App\Shared\Commands\CommandDefinition;
use App\Shared\Commands\CommandResult;
use App\Shared\Commands\CommandRunner;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Projections\ProjectionResponder;
use App\Shared\Projections\ProjectionResult;
use App\Shared\Time\Clock;
use App\Shared\Validation\BusinessDateRule;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class OvertimeRequestController
{
    public function __construct(
        private readonly TimeRequestScope $scope,
        private readonly OvertimeRequestService $requests,
        private readonly CommandRunner $commands,
        private readonly ProjectionResponder $projections,
        private readonly PrincipalResolver $principals,
        private readonly AllowedActionResolver $allowedActions,
        private readonly Authorizer $authorizer,
        private readonly Clock $clock,
        private readonly WorkflowCaseGateway $workflow,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $actor = $this->scope->actor($request);
        $asOf = $this->scope->resolveDate(
            $request->query('as_of') !== null ? (string) $request->query('as_of') : null,
        );

        $data = $request->validate([
            'view' => ['sometimes', 'nullable', 'string', 'in:self,team'],
            'employment_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'status' => ['sometimes', 'nullable', 'string', 'in:SUBMITTED,APPROVED,CONFIRMED,REJECTED,CANCELLED'],
            'from' => ['sometimes', 'nullable', new BusinessDateRule],
            'to' => ['sometimes', 'nullable', new BusinessDateRule],
            'page' => ['sometimes', 'integer', 'min:1'],
            'page_size' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);

        $page = (int) ($data['page'] ?? 1);
        $pageSize = (int) ($data['page_size'] ?? 20);
        $status = isset($data['status']) ? (string) $data['status'] : null;
        $from = isset($data['from']) ? (string) $data['from'] : null;
        $to = isset($data['to']) ? (string) $data['to'] : null;

        if (($data['view'] ?? null) === 'team') {
            [$employmentId, $employmentIds] = $this->teamScope($actor, $data);
        } elseif (($data['view'] ?? null) === 'self') {
            $employmentId = $this->scope->subjectEmployment(
                $actor,
                $asOf,
                null,
                'time.overtime.read',
            )->employmentId;
            $employmentIds = null;
        } else {
            $employmentId = $this->scope->selectedSubjectEmployment(
                $actor,
                $asOf,
                isset($data['employment_id']) ? (int) $data['employment_id'] : null,
                'time.overtime.read',
            )->employmentId;
            $employmentIds = null;
        }

        if ($from !== null && $to !== null && $to < $from) {
            throw new ValidationException(['to' => ['The end date must not precede the start date.']]);
        }

        $result = $this->requests->project(
            employmentId: $employmentId,
            employmentIds: $employmentIds,
            asOf: $asOf,
            status: $status,
            from: $from,
            to: $to,
            page: $page,
            pageSize: $pageSize,
        );

        $items = array_map(fn (array $item): array => $this->withAllowedActions($item), $result->items);
        $result = new ProjectionResult(
            items: $items,
            page: $result->page,
            pageSize: $result->pageSize,
            total: $result->total,
            asOf: $result->asOf,
            freshness: $result->freshness,
            sourceHash: $result->sourceHash,
            partial: $result->partial,
            partialReason: $result->partialReason,
            drilldown: $result->drilldown,
        );

        return $this->projections->ok($result, [
            'view' => ($data['view'] ?? null) === 'team' ? 'team' : 'self',
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $actor = $this->scope->actor($request);
        $data = $request->validate([
            'business_date' => ['required', new BusinessDateRule],
            'declared_minutes' => ['required', 'integer', 'min:1', 'max:10080'],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
            'employment_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ]);

        $businessDate = (string) $data['business_date'];
        $employmentId = $this->scope->subjectEmployment(
            $actor,
            $businessDate,
            isset($data['employment_id']) ? (int) $data['employment_id'] : null,
            'time.overtime.request',
        )->employmentId;

        $payload = [
            'employment_id' => $employmentId,
            'business_date' => $businessDate,
            'declared_minutes' => (int) $data['declared_minutes'],
            'reason' => (string) $data['reason'],
        ];

        $definition = new CommandDefinition(
            name: 'time.overtime.request.apply',
            capability: 'time.overtime.request',
            anchor: AnchorType::SELF,
            idempotent: true,
            invariants: [],
            effect: null,
            auditAction: 'time.overtime.requested',
        );

        $result = $this->commands->run(
            definition: $definition,
            payload: $payload,
            operation: function () use ($actor, $payload): array {
                $created = $this->requests->apply(
                    employmentId: (int) $payload['employment_id'],
                    businessDate: (string) $payload['business_date'],
                    declaredMinutes: (int) $payload['declared_minutes'],
                    reason: (string) $payload['reason'],
                    actorUserId: $actor->userId,
                );

                return [
                    'http_status' => 201,
                    'body' => $this->payloadWithActions($created),
                    'resource_type' => 'overtime_request',
                    'resource_id' => (string) $created->id,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: true);
    }

    public function approve(Request $request, int $id): JsonResponse
    {
        $actor = $this->scope->actor($request);
        $data = $request->validate([
            'decision' => ['required', 'string', 'in:APPROVE,REJECT'],
            'comment' => ['nullable', 'string', 'max:500'],
            'reason' => ['nullable', 'string', 'max:2000'],
        ]);
        $existing = $this->requests->find($id);
        if ($existing === null) {
            throw new NotFoundOrForbiddenException;
        }
        if ($existing->case_id === null || ! $this->authorizer->allows(
            $this->principals->resolve(),
            'workflow.case.decide',
            AnchorRef::case((int) $existing->case_id),
            $this->clock->now()->utc()->toDateString(),
        )) {
            throw new NotFoundOrForbiddenException;
        }
        $this->requests->caseForRequest($existing);
        $payload = [
            'overtime_request_id' => $id,
            'decision' => (string) $data['decision'],
            'comment' => (string) ($data['comment'] ?? ''),
            'reason' => isset($data['reason']) ? (string) $data['reason'] : null,
        ];
        $result = $this->commands->run(
            new CommandDefinition(
                name: 'time.overtime.request.approve',
                capability: 'workflow.case.decide',
                anchor: AnchorType::CASE,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'time.overtime.decided',
            ),
            $payload,
            function () use ($actor, $payload): array {
                $decision = $this->requests->approve(
                    overtimeRequestId: (int) $payload['overtime_request_id'],
                    decision: (string) $payload['decision'],
                    comment: (string) $payload['comment'],
                    actorUserId: $actor->userId,
                    reason: $payload['reason'],
                );

                return [
                    'http_status' => 200,
                    'body' => $this->payloadWithActions($decision),
                    'resource_type' => 'overtime_request',
                    'resource_id' => (string) $decision->id,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function confirm(Request $request, int $id): JsonResponse
    {
        $actor = $this->scope->actor($request);
        $data = $request->validate([
            'confirmed_minutes' => ['required', 'integer', 'min:1', 'max:10080'],
        ]);

        $existing = $this->requests->find($id);

        if ($existing === null) {
            throw new NotFoundOrForbiddenException;
        }

        $this->scope->employment(
            $actor,
            (int) $existing->employment_id,
            $existing->business_date->format('Y-m-d'),
            'time.overtime.confirm',
        );

        $payload = [
            'overtime_request_id' => $id,
            'confirmed_minutes' => (int) $data['confirmed_minutes'],
        ];

        $definition = new CommandDefinition(
            name: 'time.overtime.request.confirm',
            capability: 'time.overtime.confirm',
            anchor: AnchorType::MANAGED,
            idempotent: true,
            invariants: [],
            effect: null,
            auditAction: 'time.overtime.confirmed',
        );

        $result = $this->commands->run(
            definition: $definition,
            payload: $payload,
            operation: function () use ($actor, $payload): array {
                $confirmed = $this->requests->confirm(
                    overtimeRequestId: (int) $payload['overtime_request_id'],
                    confirmedMinutes: (int) $payload['confirmed_minutes'],
                    actorUserId: $actor->userId,
                );

                return [
                    'http_status' => 200,
                    'body' => $this->payloadWithActions($confirmed),
                    'resource_type' => 'overtime_request',
                    'resource_id' => (string) $confirmed->id,
                ];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result, created: false);
    }

    public function timeoffBalances(Request $request): JsonResponse
    {
        $actor = $this->scope->actor($request);
        $asOf = $this->scope->resolveDate(
            $request->query('as_of') !== null ? (string) $request->query('as_of') : null,
        );

        $data = $request->validate([
            'employment_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ]);

        $employmentId = $this->scope->selectedSubjectEmployment(
            $actor,
            $asOf,
            isset($data['employment_id']) ? (int) $data['employment_id'] : null,
            'time.timeoff.read',
        )->employmentId;

        $result = $this->requests->timeoffBalances($employmentId, $asOf);
        $available = array_reduce(
            $result->items,
            static fn (int $total, array $item): int => $total + (int) $item['minutes'],
            0,
        );

        return $this->projections->ok($result, [
            'employment_id' => $employmentId,
            'available_minutes' => $available,
            'settlement_count' => count($result->items),
        ]);
    }

    /**
     * @param  array<string, mixed>  $item
     * @return array<string, mixed>
     */
    private function withAllowedActions(array $item): array
    {
        $principal = $this->principals->resolve();
        $item['allowed_actions'] = $this->allowedActions->for(
            $principal,
            'overtime_request',
            (int) ($item['id'] ?? 0),
            [
                'status' => (string) ($item['status'] ?? ''),
                'subject_employment_id' => (int) ($item['employment_id'] ?? 0),
                'case_id' => isset($item['case_id']) ? (int) $item['case_id'] : null,
            ],
            $this->clock->now()->utc()->toDateString(),
        );

        if (in_array('overtime.request.approve', $item['allowed_actions'], true)) {
            $case = isset($item['case_id']) ? $this->workflow->projection((int) $item['case_id'], $principal) : null;
            if ($case === null || $case['type'] !== 'OVERTIME_REQUEST' || $case['subject_type'] !== 'employment'
                || (int) ($case['subject_id'] ?? 0) !== (int) ($item['employment_id'] ?? 0)
                || ($case['decision_context']['can_decide'] ?? false) !== true) {
                $item['allowed_actions'] = array_values(array_diff($item['allowed_actions'], ['overtime.request.approve']));
            }
        }

        return $item;
    }

    /**
     * @return array<string, mixed>
     */
    private function payloadWithActions(\App\Modules\Time\Models\OvertimeRequest $request): array
    {
        return $this->withAllowedActions($this->requests->payload($request));
    }

    /**
     * Team scopes are derived from the resolved Time actor, never a client
     * scope flag. SELF callers cannot use the team queue.
     *
     * @param  array<string, mixed>  $data
     * @return array{0: int|null, 1: list<int>|null}
     */
    private function teamScope(TimeActor $actor, array $data): array
    {
        $scope = $actor->scopeFor('time.overtime.read');

        if ($scope === [] || $actor->isSelfOnly('time.overtime.read')) {
            throw new NotFoundOrForbiddenException;
        }

        $employmentId = isset($data['employment_id']) ? (int) $data['employment_id'] : null;

        if ($scope !== null) {
            if ($employmentId !== null && ! in_array($employmentId, $scope, true)) {
                throw new NotFoundOrForbiddenException;
            }

            return [$employmentId, $employmentId === null ? $scope : [$employmentId]];
        }

        return [$employmentId, $employmentId === null ? null : [$employmentId]];
    }

    private function respond(CommandResult $result, bool $created): JsonResponse
    {
        $response = $created && ! $result->replayed
            ? ApiResponse::created($result->body)
            : ApiResponse::ok($result->body);

        if ($result->replayed) {
            $response->headers->set('Idempotency-Replayed', 'true');
        }

        return $response;
    }
}
