<?php

declare(strict_types=1);

namespace App\Modules\Platform\Contracts;

final readonly class ImportUpdateIntent
{
    private function __construct(public string $kind, public ?string $value) {}

    public static function absent(): self
    {
        return new self('absent', null);
    }

    public static function value(string $value): self
    {
        return new self('value', $value);
    }

    public static function clear(): self
    {
        return new self('clear', null);
    }
}
