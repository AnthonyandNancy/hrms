<?php

declare(strict_types=1);

namespace App\Modules\Time\EffectHandlers;

use App\Modules\Time\Services\OvertimeRequestService;
use App\Modules\Workflow\Contracts\DomainEffectCommand;
use App\Modules\Workflow\Contracts\DomainEffectHandler;
use App\Modules\Workflow\Contracts\DomainEffectResult;
use App\Shared\Exceptions\ConflictException;
use App\Shared\RequestContext;

/** Approval never confirms minutes, materialises records or settles overtime. */
final class OvertimeApprovalEffectHandler implements DomainEffectHandler
{
    public const APPLY = 'time.overtime.apply';

    public function __construct(private readonly OvertimeRequestService $requests) {}

    public function supports(string $effectType): bool
    {
        return $effectType === self::APPLY;
    }

    public function apply(DomainEffectCommand $command): DomainEffectResult
    {
        if (! $this->supports($command->effectType)) {
            throw new ConflictException('Unsupported overtime approval effect.');
        }

        $this->requests->applyDecidedCase($command->caseId, RequestContext::userId());

        return DomainEffectResult::applied();
    }

    public function reverse(DomainEffectCommand $command): DomainEffectResult
    {
        throw new ConflictException('Overtime approval does not declare a reversal effect.');
    }
}
