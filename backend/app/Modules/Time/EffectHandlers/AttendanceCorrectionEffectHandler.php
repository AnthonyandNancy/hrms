<?php

declare(strict_types=1);

namespace App\Modules\Time\EffectHandlers;

use App\Modules\Time\Services\AttendanceCorrectionService;
use App\Modules\Workflow\Contracts\DomainEffectCommand;
use App\Modules\Workflow\Contracts\DomainEffectHandler;
use App\Modules\Workflow\Contracts\DomainEffectResult;
use App\Shared\Exceptions\ConflictException;

/** Reuses correction application and recalculation; raw punches stay immutable. */
final class AttendanceCorrectionEffectHandler implements DomainEffectHandler
{
    public const APPLY = 'time.attendance.correction.apply';

    public function __construct(private readonly AttendanceCorrectionService $corrections) {}

    public function supports(string $effectType): bool
    {
        return $effectType === self::APPLY;
    }

    public function apply(DomainEffectCommand $command): DomainEffectResult
    {
        if (! $this->supports($command->effectType)) {
            throw new ConflictException('Unsupported attendance correction effect.');
        }

        $this->corrections->applyEffect($command->caseId);

        return DomainEffectResult::applied();
    }

    public function reverse(DomainEffectCommand $command): DomainEffectResult
    {
        throw new ConflictException('Attendance correction does not declare a reversal effect.');
    }
}
