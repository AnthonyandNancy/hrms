<?php

declare(strict_types=1);

namespace App\Shared\Validation;

use App\Shared\Time\CanonicalInstant;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

final class CanonicalInstantRule implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! CanonicalInstant::isValid($value)) {
            $fail('The :attribute field must be an RFC3339 instant with an explicit UTC offset or Z.');
        }
    }
}
