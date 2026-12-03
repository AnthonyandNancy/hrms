<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

final readonly class LegacyBindingDateMappingResult
{
    public function __construct(
        public LegacyDateMappingStatus $status,
        public ?BindingDateRange $range,
        public string $reasonCode,
    ) {}
}
