<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Http\Controllers;

use App\Modules\Engagement\Services\NoticeGovernanceService;
use App\Modules\Engagement\Services\NoticePublicationScheduler;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\PrincipalResolver;
use App\Shared\Commands\CommandDefinition;
use App\Shared\Commands\CommandRunner;
use App\Shared\Projections\ProjectionResponder;
use App\Shared\Validation\BusinessDateRule;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Notice governance API: approval, live audience preview, read evidence,
 * versioned templates and archive/restore. Reads use the projection envelope
 * where the response is a bounded list; all writes are idempotent commands.
 */
final class NoticeGovernanceController
{
    public function __construct(
        private readonly PrincipalResolver $principals,
        private readonly NoticeGovernanceService $notices,
        private readonly NoticePublicationScheduler $scheduler,
        private readonly CommandRunner $commands,
        private readonly ProjectionResponder $projections,
    ) {}

    public function submit(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'business_date' => ['nullable', new BusinessDateRule],
        ]);
        $businessDate = (string) ($data['business_date'] ?? '');
        $result = $this->commands->run(
            new CommandDefinition(
                name: 'engagement.notice.submit',
                capability: 'engagement.notice.manage',
                anchor: AnchorType::COMPANY,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'engagement.notice.submitted',
            ),
            ['notice_id' => $notice, 'business_date' => $businessDate],
            function () use ($notice, $businessDate): array {
                $payload = $this->notices->submit(
                    $this->principals->resolve(),
                    $notice,
                    $businessDate,
                );

                return [
                    'http_status' => 201,
                    'body' => $payload,
                    'resource_type' => 'notice',
                    'resource_id' => (string) $notice,
                ];
            },
            $this->idempotencyKey($request),
        );

        // Fresh submit remains 201; an idempotent replay is a 200.
        $response = ApiResponse::ok($result->body, $result->status);
        if ($result->replayed) {
            $response->headers->set('Idempotency-Replayed', 'true');
        }

        return $response;
    }

    public function decision(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'action' => ['required', 'string', Rule::in(['APPROVE', 'REJECT'])],
            'comment' => ['nullable', 'string', 'max:4000'],
            'reason' => ['nullable', 'string', 'max:2000'],
            'business_date' => ['nullable', new BusinessDateRule],
        ]);
        $action = (string) $data['action'];
        $comment = (string) ($data['comment'] ?? '');
        $reason = isset($data['reason']) ? (string) $data['reason'] : null;
        $businessDate = (string) ($data['business_date'] ?? '');
        $result = $this->commands->run(
            new CommandDefinition(
                name: 'engagement.notice.decision',
                capability: 'engagement.notice.publish',
                anchor: AnchorType::COMPANY,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'engagement.notice.decision',
            ),
            ['notice_id' => $notice, 'action' => $action, 'comment' => $comment, 'business_date' => $businessDate, 'reason' => $reason],
            function () use ($notice, $action, $comment, $businessDate, $reason): array {
                $payload = $this->notices->decide(
                    $this->principals->resolve(),
                    $notice,
                    $action,
                    $comment,
                    $businessDate,
                    $reason,
                );

                return [
                    'http_status' => 200,
                    'body' => $payload,
                    'resource_type' => 'notice',
                    'resource_id' => (string) $notice,
                ];
            },
            $this->idempotencyKey($request),
        );

        return $this->commandResponse($result->status, $result->body, $result->replayed);
    }

    public function publish(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'business_date' => ['nullable', new BusinessDateRule],
        ]);
        $businessDate = (string) ($data['business_date'] ?? '');
        $result = $this->commands->run(
            new CommandDefinition(
                name: 'engagement.notice.publish',
                capability: 'engagement.notice.publish',
                anchor: AnchorType::COMPANY,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'engagement.notice.published',
            ),
            ['notice_id' => $notice, 'business_date' => $businessDate],
            function () use ($notice, $businessDate): array {
                $payload = $this->notices->publish(
                    $this->principals->resolve(),
                    $notice,
                    $businessDate,
                );

                return [
                    'http_status' => 200,
                    'body' => $payload,
                    'resource_type' => 'notice',
                    'resource_id' => (string) $notice,
                ];
            },
            $this->idempotencyKey($request),
        );

        return $this->commandResponse($result->status, $result->body, $result->replayed);
    }

    public function schedule(Request $request, int $notice): JsonResponse
    {
        $intent = $this->scheduler->schedule($this->principals->resolve(), $notice);

        return ApiResponse::created([
            'id' => (int) $intent->id,
            'notice_id' => (int) $intent->notice_id,
            'revision_no' => (int) $intent->revision_no,
            'status' => (string) $intent->status,
            'planned_publish_at' => $intent->planned_publish_at?->toIso8601ZuluString(),
            'authorization_valid_until' => $intent->authorization_valid_until?->toIso8601ZuluString(),
        ]);
    }

    public function cancelSchedule(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['required', 'string', 'max:500'],
        ]);
        $intent = $this->scheduler->cancel($this->principals->resolve(), $notice, (string) $data['reason']);

        return ApiResponse::ok([
            'id' => (int) $intent->id,
            'notice_id' => (int) $intent->notice_id,
            'revision_no' => (int) $intent->revision_no,
            'status' => (string) $intent->status,
            'cancellation_reason' => $intent->cancellation_reason,
            'cancelled_at' => $intent->cancelled_at?->toIso8601ZuluString(),
        ]);
    }

    public function createRevision(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'business_date' => ['nullable', new BusinessDateRule],
        ]);
        $businessDate = (string) ($data['business_date'] ?? '');
        $result = $this->commands->run(
            new CommandDefinition(
                name: 'engagement.notice.revision.create',
                capability: 'engagement.notice.manage',
                anchor: AnchorType::COMPANY,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'engagement.notice.revision.created',
            ),
            ['notice_id' => $notice, 'business_date' => $businessDate],
            function () use ($notice, $businessDate): array {
                $payload = $this->notices->createNextRevision(
                    $this->principals->resolve(),
                    $notice,
                    $businessDate,
                );

                return [
                    'http_status' => 201,
                    'body' => $payload,
                    'resource_type' => 'notice',
                    'resource_id' => (string) $payload['id'],
                ];
            },
            $this->idempotencyKey($request),
        );

        return $this->commandResponse($result->status, $result->body, $result->replayed);
    }

    public function revisions(Request $request, int $notice): JsonResponse
    {
        $principal = $this->principals->resolve();
        $items = $this->notices->revisions($principal, $notice, $this->notices->businessDate());

        return ApiResponse::ok(['items' => $items, 'total' => count($items)]);
    }

    public function audience(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'as_of' => ['nullable', new BusinessDateRule],
        ]);

        return ApiResponse::ok($this->notices->audiencePreview(
            $this->principals->resolve(),
            $notice,
            (string) ($data['as_of'] ?? ''),
        ));
    }

    public function reads(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'page' => ['nullable', 'integer', 'min:1'],
            'page_size' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);
        $page = (int) ($data['page'] ?? 1);
        $pageSize = (int) ($data['page_size'] ?? 20);
        $principal = $this->principals->resolve();
        $result = $this->notices->reads($principal, $notice, $page, $pageSize);

        return $this->projections->ok($this->notices->projection(
            $result['items'],
            $result['total'],
            $result['as_of'],
            $page,
            $pageSize,
            'notice_acknowledgements',
        ), [
            'read_user_ids' => $result['read_user_ids'],
            'unread_user_ids' => $result['unread_user_ids'],
            'read_count' => $result['read_count'],
            'unread_count' => $result['unread_count'],
        ]);
    }

    /**
     * Remind unread audience recipients. This is a CommandRunner command so a
     * retry with the same Idempotency-Key returns the exact stored response;
     * the service still enforces status and audience invariants on a fresh key.
     */
    public function remind(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'business_date' => ['nullable', new BusinessDateRule],
        ]);
        $key = $request->header('Idempotency-Key');
        $businessDate = (string) ($data['business_date'] ?? '');
        $result = $this->commands->run(
            new CommandDefinition(
                name: 'engagement.notice.remind',
                capability: 'engagement.notice.manage',
                anchor: AnchorType::COMPANY,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'engagement.notice.reminded',
            ),
            ['notice_id' => $notice, 'business_date' => $businessDate],
            function () use ($notice, $businessDate): array {
                $reminders = $this->notices->remind(
                    $this->principals->resolve(),
                    $notice,
                    $businessDate,
                );

                return [
                    'http_status' => 200,
                    'body' => $reminders,
                    'resource_type' => 'notice',
                    'resource_id' => (string) $notice,
                ];
            },
            is_string($key) ? $key : '',
        );
        $response = ApiResponse::ok($result->body, $result->status);

        if ($result->replayed) {
            $response->headers->set('Idempotency-Replayed', 'true');
        }

        return $response;
    }

    public function exportReads(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'fields' => ['nullable', 'string', 'max:500'],
        ]);
        $fields = isset($data['fields'])
            ? array_values(array_filter(array_map('trim', explode(',', (string) $data['fields']))))
            : [];

        return ApiResponse::ok($this->notices->exportReads(
            $this->principals->resolve(),
            $notice,
            $fields,
        ));
    }

    public function templates(Request $request): JsonResponse
    {
        $principal = $this->principals->resolve();
        $items = $this->notices->listTemplates($principal);

        return $this->projections->ok($this->notices->projection(
            $items,
            count($items),
            $this->notices->businessDate(),
            1,
            100,
            'notice_templates',
        ));
    }

    public function storeTemplate(Request $request): JsonResponse
    {
        $data = $request->validate([
            'code' => ['required', 'string', 'max:64', 'regex:/^[A-Z][A-Z0-9_]{2,63}$/'],
            'name' => ['required', 'string', 'max:160'],
            'body_template' => ['required', 'string', 'max:20000'],
            'variables' => ['nullable', 'array'],
            'variables.*' => ['string', 'regex:/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/'],
        ]);
        $result = $this->commands->run(
            new CommandDefinition(
                name: 'engagement.notice_template.publish',
                capability: 'engagement.notice.manage',
                anchor: AnchorType::COMPANY,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'engagement.notice_template.published',
            ),
            $data,
            function () use ($data): array {
                $payload = $this->notices->createTemplate($this->principals->resolve(), $data);

                return [
                    'http_status' => 201,
                    'body' => $payload,
                    'resource_type' => 'notice_template',
                    'resource_id' => (string) $payload['id'],
                ];
            },
            $this->idempotencyKey($request),
        );

        return $this->commandResponse($result->status, $result->body, $result->replayed);
    }

    public function archiveIndex(Request $request): JsonResponse
    {
        $data = $request->validate([
            'page' => ['nullable', 'integer', 'min:1'],
            'page_size' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);
        $page = (int) ($data['page'] ?? 1);
        $pageSize = (int) ($data['page_size'] ?? 20);
        $principal = $this->principals->resolve();
        $result = $this->notices->archived($principal, $page, $pageSize);

        return $this->projections->ok($this->notices->projection(
            $result['items'],
            $result['total'],
            $result['as_of'],
            $page,
            $pageSize,
            'notices_archive',
        ));
    }

    public function trash(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
            'business_date' => ['nullable', new BusinessDateRule],
        ]);
        $businessDate = (string) ($data['business_date'] ?? '');
        $result = $this->commands->run(
            new CommandDefinition(
                name: 'engagement.notice.trash',
                capability: 'engagement.notice.manage',
                anchor: AnchorType::COMPANY,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'engagement.notice.trashed',
            ),
            ['notice_id' => $notice, 'reason' => $data['reason'] ?? ''],
            function () use ($notice, $data, $businessDate): array {
                $payload = $this->notices->trash($this->principals->resolve(), $notice, (string) ($data['reason'] ?? ''), $businessDate);

                return ['http_status' => 200, 'body' => $payload, 'resource_type' => 'notice', 'resource_id' => (string) $notice];
            },
            $this->idempotencyKey($request),
        );

        return $this->commandResponse($result->status, $result->body, $result->replayed);
    }

    public function restoreTrash(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'business_date' => ['nullable', new BusinessDateRule],
        ]);
        $businessDate = (string) ($data['business_date'] ?? '');
        $result = $this->commands->run(
            new CommandDefinition(
                name: 'engagement.notice.trash.restore',
                capability: 'engagement.notice.manage',
                anchor: AnchorType::COMPANY,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'engagement.notice.trash.restored',
            ),
            ['notice_id' => $notice],
            function () use ($notice, $businessDate): array {
                $payload = $this->notices->restoreTrash($this->principals->resolve(), $notice, $businessDate);

                return ['http_status' => 200, 'body' => $payload, 'resource_type' => 'notice', 'resource_id' => (string) $notice];
            },
            $this->idempotencyKey($request),
        );

        return $this->commandResponse($result->status, $result->body, $result->replayed);
    }

    public function archive(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
            'business_date' => ['nullable', new BusinessDateRule],
        ]);
        $reason = (string) ($data['reason'] ?? '');
        $businessDate = (string) ($data['business_date'] ?? '');
        $result = $this->commands->run(
            new CommandDefinition(
                name: 'engagement.notice.archive',
                capability: 'engagement.notice.manage',
                anchor: AnchorType::COMPANY,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'engagement.notice.archived',
            ),
            ['notice_id' => $notice, 'reason' => $reason, 'business_date' => $businessDate],
            function () use ($notice, $reason, $businessDate): array {
                $payload = $this->notices->archive(
                    $this->principals->resolve(),
                    $notice,
                    $reason,
                    $businessDate,
                );

                return [
                    'http_status' => 200,
                    'body' => $payload,
                    'resource_type' => 'notice',
                    'resource_id' => (string) $notice,
                ];
            },
            $this->idempotencyKey($request),
        );

        return $this->commandResponse($result->status, $result->body, $result->replayed);
    }

    public function restore(Request $request, int $notice): JsonResponse
    {
        $data = $request->validate([
            'business_date' => ['nullable', new BusinessDateRule],
        ]);
        $businessDate = (string) ($data['business_date'] ?? '');
        $result = $this->commands->run(
            new CommandDefinition(
                name: 'engagement.notice.restore',
                capability: 'engagement.notice.manage',
                anchor: AnchorType::COMPANY,
                idempotent: true,
                invariants: [],
                effect: null,
                auditAction: 'engagement.notice.restored',
            ),
            ['notice_id' => $notice, 'business_date' => $businessDate],
            function () use ($notice, $businessDate): array {
                $payload = $this->notices->restore(
                    $this->principals->resolve(),
                    $notice,
                    $businessDate,
                );

                return [
                    'http_status' => 200,
                    'body' => $payload,
                    'resource_type' => 'notice',
                    'resource_id' => (string) $notice,
                ];
            },
            $this->idempotencyKey($request),
        );

        return $this->commandResponse($result->status, $result->body, $result->replayed);
    }

    private function idempotencyKey(Request $request): string
    {
        $key = $request->header('Idempotency-Key');

        return is_string($key) ? $key : '';
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function commandResponse(int $status, array $body, bool $replayed): JsonResponse
    {
        $response = ApiResponse::ok($body, $status);

        if ($replayed) {
            $response->headers->set('Idempotency-Replayed', 'true');
        }

        return $response;
    }
}
