<?php

declare(strict_types=1);

namespace App\Modules\Talent\EffectHandlers;

use App\Modules\Talent\Models\PerformanceAppeal;
use App\Modules\Talent\Models\PerformanceReview;
use App\Modules\Talent\Services\TalentEffectSupport;
use App\Modules\Workflow\Contracts\DomainEffectCommand;
use App\Modules\Workflow\Contracts\DomainEffectHandler;
use App\Modules\Workflow\Contracts\DomainEffectResult;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundException;

final class PerformanceAppealCloseEffectHandler implements DomainEffectHandler
{
    public function __construct(private readonly TalentEffectSupport $support) {}

    public function supports(string $effectType): bool
    {
        return $effectType === 'talent.performance_appeal.close';
    }

    public function apply(DomainEffectCommand $command): DomainEffectResult
    {
        return $this->support->transactional(function () use ($command): DomainEffectResult {
            $appeal = PerformanceAppeal::query()
                ->where('case_id', $command->caseId)
                ->lockForUpdate()
                ->first();

            if ($appeal === null) {
                throw NotFoundException::forResource();
            }

            $status = match ($command->decisionAction) {
                'APPROVE' => 'APPROVED',
                'REJECT' => 'REJECTED',
                default => throw new ConflictException('A performance appeal close effect needs an approval decision.', [
                    'reason' => 'PERFORMANCE_APPEAL_DECISION_REQUIRED',
                    'case_id' => $command->caseId,
                ]),
            };

            if ((string) $appeal->status === $status) {
                return DomainEffectResult::applied();
            }

            if ((string) $appeal->status !== 'OPEN') {
                throw new ConflictException('A performance appeal is already closed.', [
                    'reason' => 'PERFORMANCE_APPEAL_CLOSED',
                    'status' => (string) $appeal->status,
                ]);
            }

            $review = PerformanceReview::query()
                ->whereKey((int) $appeal->review_id)
                ->lockForUpdate()
                ->first();

            if ($review === null) {
                throw NotFoundException::forResource();
            }

            $appeal->forceFill(['status' => $status])->save();
            $review->forceFill(['status' => 'SUBMITTED'])->save();

            return DomainEffectResult::applied();
        });
    }

    public function reverse(DomainEffectCommand $command): DomainEffectResult
    {
        throw new \RuntimeException('Performance appeal closure cannot be automatically reversed.');
    }
}
