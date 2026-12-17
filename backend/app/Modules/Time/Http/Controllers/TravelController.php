<?php

declare(strict_types=1);

namespace App\Modules\Time\Http\Controllers;

use App\Modules\Time\Contracts\TimeActor;
use App\Modules\Time\Http\TimeRequestScope;
use App\Modules\Time\Models\BusinessTripRecord;
use App\Modules\Time\Models\TravelRequestChange;
use App\Modules\Time\Services\TravelService;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\PrincipalResolver;
use App\Shared\Commands\CommandDefinition;
use App\Shared\Commands\CommandResult;
use App\Shared\Commands\CommandRunner;
use App\Shared\Exceptions\NoActiveEmploymentException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Projections\ProjectionResponder;
use App\Shared\Time\Clock;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Self-service travel requests plus the manager approval command.
 *
 * Approval is a Workflow Case decision delegated through TravelService. The
 * controller never writes a status; the expense endpoint is a separate claim
 * command that cannot create a payment.
 */
final class TravelController
{
    public function __construct(
        private readonly TimeRequestScope $scope,
        private readonly TravelService $travel,
        private readonly CommandRunner $commands,
        private readonly ProjectionResponder $projections,
        private readonly PersonEmploymentDirectory $people,
        private readonly Authorizer $authorizer,
        private readonly PrincipalResolver $principals,
        private readonly Clock $clock,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $actor = $this->scope->actor($request);
        $today = $this->scope->today()->value();
        $requestedView = $request->query('view');
        $requestedEmploymentId = $request->query('employment_id');
        $hasEmploymentId = (is_string($requestedEmploymentId) || is_int($requestedEmploymentId))
            && trim((string) $requestedEmploymentId) !== '';
        $travelScope = $actor->scopeFor('time.travel.read');
        $isSelf = $travelScope !== null && $actor->employmentId !== null
            && $travelScope === [$actor->employmentId];
        $view = is_string($requestedView) && $requestedView !== ''
            ? $requestedView
            : (! $isSelf && $hasEmploymentId ? 'team' : 'my');

        // V2.5 management views must not default to the caller's own
        // employment. The query's explicit employment_id (validated below) is
        // the subject; `my` is retained only for a SELF caller's historical
        // self read. A management caller that supplies an explicit subject
        // without a view reads through the team view so the subject is not
        // intersected with a zero self employment id.
        $employmentId = $view === 'my' && $isSelf
            ? $this->selfEmploymentId($actor)
            : 0;
        $data = $request->validate([
            'view' => ['sometimes', 'nullable', 'string', 'in:my,my_approvals,team'],
            'status' => ['sometimes', 'nullable', 'string', 'in:DRAFT,PENDING_APPROVAL,APPROVED,REJECTED,CANCELLED,COMPLETED'],
            'from' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'to' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'employment_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'department_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'page' => ['sometimes', 'integer', 'min:1'],
            'page_size' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);

        if (! isset($data['view']) || $data['view'] === '') {
            $data['view'] = $view;
        }

        // `view=my` is the SELF caller's own employment projection. It must
        // never silently become an empty management read: reject it
        // explicitly so a management caller selects a subject, team or
        // my_approvals view instead (BUG-0141).
        if (! $isSelf && is_string($requestedView) && $requestedView === 'my') {
            throw new ValidationException(
                ['view' => ['view=my is reserved for SELF callers.']],
                'view=my is reserved for SELF callers.',
                ['reason' => 'VIEW_NOT_ALLOWED'],
            );
        }

        // Management views require an explicit subject or an explicit team /
        // approval view. A missing subject must not become a company-wide
        // read via the `my` query fallback.
        if (! $isSelf
            && ! isset($data['employment_id'])
            && ! in_array((string) ($data['view'] ?? ''), ['team', 'my_approvals'], true)) {
            throw new ValidationException(
                ['employment_id' => ['An explicit employee subject or team view is required for management travel reads.']],
                'An explicit employee subject or team view is required for management travel reads.',
                ['reason' => 'SUBJECT_REQUIRED'],
            );
        }

        $employmentScope = $travelScope;
        $departmentEmploymentIds = null;

        if (isset($data['employment_id'])) {
            $this->scope->employment($actor, (int) $data['employment_id'], $today, 'time.travel.read');
        }

        if (isset($data['department_id'])) {
            $departmentEmploymentIds = $this->people->employmentIdsForOrgUnits(
                [(int) $data['department_id']],
                $today,
            );

            if ($departmentEmploymentIds === []) {
                throw new NotFoundOrForbiddenException;
            }

            if ($employmentScope !== null) {
                $departmentEmploymentIds = array_values(array_intersect($employmentScope, $departmentEmploymentIds));

                if ($departmentEmploymentIds === []) {
                    throw new NotFoundOrForbiddenException;
                }
            }
        }

        $result = $this->travel->requestProjection(
            selfEmploymentId: $employmentId,
            managedEmploymentIds: $actor->managedEmploymentIds,
            employmentScope: $employmentScope,
            filters: [
                'view' => isset($data['view']) ? (string) $data['view'] : $view,
                'status' => isset($data['status']) && $data['status'] !== '' ? (string) $data['status'] : null,
                'from' => isset($data['from']) && $data['from'] !== '' ? (string) $data['from'] : null,
                'to' => isset($data['to']) && $data['to'] !== '' ? (string) $data['to'] : null,
                'employment_id' => isset($data['employment_id']) && (int) $data['employment_id'] > 0 ? (int) $data['employment_id'] : null,
                'department_id' => isset($data['department_id']) && (int) $data['department_id'] > 0 ? (int) $data['department_id'] : null,
                'employment_ids' => $departmentEmploymentIds,
            ],
            page: (int) ($data['page'] ?? 1),
            pageSize: (int) ($data['page_size'] ?? 20),
            asOf: $today,
        );

        return $this->projections->ok($result);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $actor = $this->scope->actor($request);
        $record = BusinessTripRecord::query()->whereKey($id)->first();

        if ($record === null) {
            throw new NotFoundOrForbiddenException;
        }

        $this->scope->employment(
            $actor,
            (int) $record->employment_id,
            $record->from_date->format('Y-m-d'),
            'time.travel.read',
        );

        return ApiResponse::ok($this->travel->requestDetail($record));
    }

    public function change(Request $request, int $id): JsonResponse
    {
        $actor = $this->scope->actor($request);
        $data = $request->validate([
            'from_date' => ['required', 'date_format:Y-m-d'],
            'to_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:from_date'],
            'destination' => ['required', 'string', 'max:160'],
            'purpose' => ['required', 'string', 'min:3', 'max:500'],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        // Change derives its subject from the persisted trip, not a
        // client-supplied subject. The service performs the ownership check.
        $record = BusinessTripRecord::query()->whereKey($id)->first();

        if ($record === null) {
            throw new NotFoundOrForbiddenException;
        }

        $employment = $this->scope->subjectEmployment(
            $actor,
            $record->from_date->format('Y-m-d'),
            (int) $record->employment_id,
            'time.travel.request',
        );
        $employmentId = $employment->employmentId;
        $payload = [
            'employment_id' => $employmentId,
            'travel_id' => $id,
            'from_date' => (string) $data['from_date'],
            'to_date' => (string) $data['to_date'],
            'destination' => (string) $data['destination'],
            'purpose' => (string) $data['purpose'],
            'reason' => (string) $data['reason'],
        ];

        $result = $this->commands->run(
            new CommandDefinition(
                name: 'time.travel.request.change',
                capability: 'time.travel.request',
                anchor: AnchorType::SELF,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'time.travel.change_requested',
            ),
            $payload,
            function () use ($actor, $employmentId, $id, $payload): array {
                $body = $this->travel->requestChange($employmentId, $id, $payload, $actor->userId);

                return [
                    'http_status' => 201,
                    'body' => $body,
                    'resource_type' => 'travel_request_change',
                    'resource_id' => (string) $body['change_id'],
                ];
            },
            (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result);
    }

    public function store(Request $request): JsonResponse
    {
        $actor = $this->scope->actor($request);
        $data = $request->validate([
            'employment_id' => ['required', 'integer', 'min:1'],
            'from_date' => ['required', 'date_format:Y-m-d'],
            'to_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:from_date'],
            'destination' => ['required', 'string', 'max:160'],
            'purpose' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $employmentId = $this->scope->subjectEmployment(
            $actor,
            (string) $data['from_date'],
            (int) $data['employment_id'],
            'time.travel.request',
        )->employmentId;
        $fromDate = (string) $data['from_date'];
        $payload = [
            'employment_id' => $employmentId,
            'from_date' => $fromDate,
            'to_date' => (string) $data['to_date'],
            'destination' => (string) $data['destination'],
            'purpose' => (string) $data['purpose'],
        ];

        $result = $this->commands->run(
            new CommandDefinition(
                name: 'time.travel.request.open',
                capability: 'time.travel.request',
                anchor: AnchorType::SELF,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'time.travel.requested',
            ),
            $payload,
            function () use ($actor, $payload): array {
                $body = $this->travel->openRequest((int) $payload['employment_id'], $payload, $actor->userId);

                return [
                    'http_status' => 201,
                    'body' => $body,
                    'resource_type' => 'business_trip',
                    'resource_id' => (string) $body['travel_id'],
                ];
            },
            (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result);
    }

    public function cancel(Request $request, int $id): JsonResponse
    {
        $actor = $this->scope->actor($request);
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        // Cancellation derives the subject from the trip row; a client cannot
        // cancel another employee's trip by sending a different subject.
        $record = BusinessTripRecord::query()->whereKey($id)->first();

        if ($record === null) {
            throw new NotFoundOrForbiddenException;
        }

        $employmentId = $this->scope->subjectEmployment(
            $actor,
            $record->from_date->format('Y-m-d'),
            (int) $record->employment_id,
            'time.travel.request',
        )->employmentId;
        $payload = ['travel_id' => $id, 'reason' => (string) $data['reason']];

        $result = $this->commands->run(
            new CommandDefinition(
                name: 'time.travel.request.cancel',
                capability: 'time.travel.request',
                anchor: AnchorType::SELF,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'time.travel.cancelled',
            ),
            ['employment_id' => $employmentId, ...$payload],
            function () use ($actor, $employmentId, $id, $payload): array {
                $body = $this->travel->cancel($employmentId, $id, (string) $payload['reason'], $actor->userId);

                return [
                    'http_status' => 200,
                    'body' => $body,
                    'resource_type' => 'business_trip',
                    'resource_id' => (string) $id,
                ];
            },
            (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result);
    }

    public function approve(Request $request, int $id): JsonResponse
    {
        $actor = $this->scope->actor($request);
        $data = $request->validate([
            'decision' => ['required', 'string', Rule::in(['APPROVE', 'REJECT'])],
            'comment' => ['sometimes', 'nullable', 'string', 'max:4000'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ]);

        $trip = BusinessTripRecord::query()->whereKey($id)->first();
        if ($trip === null) {
            throw new NotFoundOrForbiddenException;
        }

        $approveScope = $actor->scopeFor('time.travel.approve');
        $companyWide = $approveScope === null;

        if (! $companyWide && ! in_array((int) $trip->employment_id, $approveScope, true)) {
            throw new NotFoundOrForbiddenException;
        }

        $pendingChange = TravelRequestChange::query()
            ->where('travel_id', $id)
            ->where('status', TravelRequestChange::STATUS_PENDING)
            ->first();
        $decisionCaseIds = [];

        if ((string) $trip->status === 'PENDING_APPROVAL' && $trip->case_id !== null) {
            $decisionCaseIds[] = (int) $trip->case_id;
        }

        if ($pendingChange !== null
            && $pendingChange->case_id !== null
            && in_array((string) $trip->status, ['PENDING_APPROVAL', 'APPROVED'], true)) {
            $decisionCaseIds[] = (int) $pendingChange->case_id;
        }

        $principal = $this->principals->resolve();
        $today = $this->clock->now()->utc()->toDateString();
        $direct = true;

        foreach (array_values(array_unique($decisionCaseIds)) as $caseId) {
            if (! $this->authorizer->allows($principal, 'workflow.case.decide', AnchorRef::case($caseId), $today)) {
                $direct = false;
                break;
            }
        }

        $requestedReason = trim((string) ($data['reason'] ?? ''));
        $effectiveReason = $requestedReason !== ''
            ? $requestedReason
            : trim((string) ($data['comment'] ?? ''));

        if (! $direct) {
            $domainQualified = $this->authorizer->permits($principal, 'time.travel.approve', $today)
                && $this->authorizer->permits($principal, 'workflow.case.decide', $today);

            if (! $domainQualified) {
                throw new AuthorizationException('This action is unauthorized.');
            }

            if (mb_strlen($effectiveReason) < 10) {
                throw new ValidationException(
                    ['reason' => ['A travel approval override requires a reason of at least 10 characters.']],
                    'A travel approval override requires a reason of at least 10 characters.',
                    ['reason' => 'TRAVEL_APPROVAL_REASON_REQUIRED'],
                );
            }
        }

        $travelOverrideDomainCapability = $direct ? null : 'time.travel.approve';
        $travelOverrideReason = $direct ? null : ($effectiveReason !== '' ? $effectiveReason : null);

        $payload = [
            'travel_id' => $id,
            'decision' => (string) $data['decision'],
            'comment' => (string) ($data['comment'] ?? ''),
            'reason' => $data['reason'] ?? null,
        ];

        $result = $this->commands->run(
            new CommandDefinition(
                name: 'time.travel.request.decide',
                capability: 'time.travel.approve',
                anchor: AnchorType::SELF,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'time.travel.decided',
            ),
            $payload,
            function () use (
                $actor,
                $id,
                $payload,
                $approveScope,
                $companyWide,
                $travelOverrideReason,
                $travelOverrideDomainCapability,
            ): array {
                $body = $this->travel->approve(
                    $id,
                    (string) $payload['decision'],
                    (string) $payload['comment'],
                    $actor->userId,
                    $approveScope ?? [],
                    $companyWide,
                    $travelOverrideReason,
                    $travelOverrideDomainCapability,
                );

                return [
                    'http_status' => 200,
                    'body' => $body,
                    'resource_type' => 'business_trip',
                    'resource_id' => (string) $id,
                ];
            },
            (string) $request->header('Idempotency-Key', ''),
        );

        return $this->respond($result);
    }

    private function respond(CommandResult $result): JsonResponse
    {
        $response = match ($result->status) {
            201 => ApiResponse::created($result->body),
            default => ApiResponse::ok($result->body),
        };

        if ($result->replayed) {
            $response->headers->set('Idempotency-Replayed', 'true');
        }

        return $response;
    }

    private function selfEmploymentId(TimeActor $actor): int
    {
        if ($actor->employmentId === null || $actor->employmentId <= 0) {
            throw new NoActiveEmploymentException('time.travel.read');
        }

        return $actor->employmentId;
    }
}
