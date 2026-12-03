<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Shared\ErrorCode;
use App\Shared\Exceptions\DomainException;

/**
 * Stable page-administration failure. The top-level API code remains the
 * shared CONFLICT/VALIDATION_FAILED/NOT_FOUND code; `data.reason` names the
 * precise page state or compiled-resource invariant that failed.
 */
final class PageAdminException extends DomainException
{
    /**
     * @param  array<string, mixed>  $details
     */
    private function __construct(
        private readonly ErrorCode $status,
        string $reason,
        string $message,
        array $details = [],
    ) {
        parent::__construct($message, ['reason' => $reason, ...$details]);
    }

    /**
     * @param  array<string, mixed>  $details
     */
    public static function notFound(string $reason, string $message, array $details = []): self
    {
        return new self(ErrorCode::NOT_FOUND, $reason, $message, $details);
    }

    /**
     * @param  array<string, mixed>  $details
     */
    public static function conflict(string $reason, string $message, array $details = []): self
    {
        return new self(ErrorCode::CONFLICT, $reason, $message, $details);
    }

    /**
     * @param  list<string>  $fields
     * @param  array<string, mixed>  $details
     */
    public static function invalid(string $reason, string $message, array $fields = [], array $details = []): self
    {
        return new self(ErrorCode::VALIDATION_FAILED, $reason, $message, [
            ...$details,
            'fields' => $fields === []
                ? ['page' => [$message]]
                : array_fill_keys($fields, [$message]),
        ]);
    }

    public function errorCode(): ErrorCode
    {
        return $this->status;
    }
}
