<?php

declare(strict_types=1);

namespace App\Modules\Time\EffectHandlers;

use App\Modules\Time\Services\TravelService;
use App\Modules\Workflow\Contracts\DomainEffectCommand;
use App\Modules\Workflow\Contracts\DomainEffectHandler;
use App\Modules\Workflow\Contracts\DomainEffectResult;
use App\Shared\Exceptions\ConflictException;
use App\Shared\RequestContext;

/** Workflow owns the decision; TravelService owns the one case application. */
final class TravelApprovalEffectHandler implements DomainEffectHandler
{
    public const APPLY = 'time.travel.apply';

    public function __construct(private readonly TravelService $travel) {}

    public function supports(string $effectType): bool
    {
        return $effectType === self::APPLY;
    }

    public function apply(DomainEffectCommand $command): DomainEffectResult
    {
        if (! $this->supports($command->effectType)) {
            throw new ConflictException('Unsupported travel approval effect.');
        }

        $this->travel->applyDecidedCase($command->caseId, RequestContext::userId(), $command);

        return DomainEffectResult::applied();
    }

    public function reverse(DomainEffectCommand $command): DomainEffectResult
    {
        throw new ConflictException('Travel approval does not declare a reversal effect.');
    }
}
