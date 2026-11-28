<?php

declare(strict_types=1);

namespace App\Modules\Platform\Contracts;

use RuntimeException;

/**
 * Stable row-level import error. The message is operator-safe Chinese copy;
 * the code is stable English machine text.
 */
final class ImportRowException extends RuntimeException
{
    public function __construct(
        public readonly string $errorCode,
        public readonly string $field,
        string $message,
    ) {
        parent::__construct($message);
    }
}
