<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Services;

use App\Shared\Exceptions\ValidationException;
use Carbon\CarbonImmutable;
use Illuminate\Auth\Access\AuthorizationException;
use Throwable;

final class ReportSubscriptionExecutionPolicy
{
    public const CLASS_AUTHORITY = 'AUTHORITY';

    public const CLASS_CONFIGURATION = 'CONFIGURATION';

    public const CLASS_TEMPORARY = 'TEMPORARY';

    public function classify(Throwable $exception): string
    {
        if ($exception instanceof AuthorizationException) {
            return self::CLASS_AUTHORITY;
        }

        if ($exception instanceof ValidationException) {
            return self::CLASS_CONFIGURATION;
        }

        return self::CLASS_TEMPORARY;
    }

    public function retryAt(CarbonImmutable $failedAt, int $retryNumber): CarbonImmutable
    {
        return $failedAt->addMinutes($retryNumber === 1 ? 5 : 20);
    }

    public function reason(Throwable $exception, string $fallback): string
    {
        $message = trim($exception->getMessage());

        return mb_substr($message === '' ? $fallback : $message, 0, 255);
    }
}
