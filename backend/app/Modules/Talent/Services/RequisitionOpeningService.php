<?php

declare(strict_types=1);

namespace App\Modules\Talent\Services;

use App\Modules\Talent\Models\Requisition;
use App\Modules\Talent\Models\RequisitionOpening;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;

/**
 * Only an APPROVED requisition may publish a hiring opening. Duplicate
 * channel openings are idempotent rather than silently duplicated.
 */
final class RequisitionOpeningService
{
    public function __construct(
        private readonly Clock $clock,
        private readonly AuditRecorder $audit,
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function open(int $requisitionId, string $channel, int $actorUserId): array
    {
        return DB::transaction(function () use ($requisitionId, $channel, $actorUserId): array {
            $requisition = Requisition::query()
                ->whereKey($requisitionId)
                ->lockForUpdate()
                ->first();

            if ($requisition === null) {
                throw new NotFoundOrForbiddenException;
            }

            if ((string) $requisition->status === 'CLOSED') {
                throw new ConflictException('A closed requisition cannot publish a new opening.', [
                    'reason' => 'REQUISITION_CLOSED',
                    'status' => 'CLOSED',
                ]);
            }

            if ((string) $requisition->status !== 'APPROVED') {
                throw new ConflictException('A requisition must be approved before it can be opened.', [
                    'reason' => 'REQUISITION_NOT_APPROVED',
                    'status' => (string) $requisition->status,
                ]);
            }

            $opening = RequisitionOpening::query()->firstOrCreate(
                ['requisition_id' => $requisitionId, 'channel' => $channel],
                ['status' => 'OPEN', 'published_at' => $this->clock->now(), 'recorded_at' => $this->clock->now()],
            );
            $created = $opening->wasRecentlyCreated;

            if ($created) {
                $this->audit->record($actorUserId, 'talent.requisition_opening.published', 'requisition_opening', (int) $opening->id, after: [
                    'requisition_id' => $requisitionId,
                    'channel' => $channel,
                ]);
            }

            return [
                'opening_id' => (int) $opening->id,
                'requisition_id' => $requisitionId,
                'channel' => (string) $opening->channel,
                'status' => (string) $opening->status,
                'published_at' => $opening->published_at?->toIso8601ZuluString(),
                'replayed' => ! $created,
            ];
        });
    }

    /**
     * The caller holds the parent requisition lock in its close transaction.
     * Opening publication takes that same parent lock before touching children.
     */
    public function closeOpenForRequisition(Requisition $requisition, int $actorUserId, ?string $reason = null): void
    {
        $openings = RequisitionOpening::query()
            ->where('requisition_id', (int) $requisition->id)
            ->where('status', 'OPEN')
            ->orderBy('id')
            ->lockForUpdate()
            ->get();
        $now = $this->clock->now();

        foreach ($openings as $opening) {
            $before = [
                'status' => (string) $opening->status,
                'closed_at' => $opening->closed_at?->toIso8601ZuluString(),
            ];
            $opening->forceFill(['status' => 'CLOSED', 'closed_at' => $now])->save();
            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'talent.requisition_opening.closed',
                aggregateType: 'requisition_opening',
                aggregateId: (int) $opening->id,
                before: $before,
                after: [
                    'status' => (string) $opening->status,
                    'closed_at' => $opening->closed_at?->toIso8601ZuluString(),
                    'requisition_id' => (int) $requisition->id,
                ],
                metadata: ['reason' => $reason],
            );
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function list(int $requisitionId): array
    {
        return RequisitionOpening::query()
            ->where('requisition_id', $requisitionId)
            ->orderBy('id')
            ->get()
            ->map(static fn (RequisitionOpening $opening): array => [
                'opening_id' => (int) $opening->id,
                'requisition_id' => (int) $opening->requisition_id,
                'channel' => (string) $opening->channel,
                'status' => (string) $opening->status,
                'published_at' => $opening->published_at?->toIso8601ZuluString(),
            ])->all();
    }
}
