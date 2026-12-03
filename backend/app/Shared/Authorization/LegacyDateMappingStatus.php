<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

enum LegacyDateMappingStatus: string
{
    case MAPPED = 'MAPPED';
    case REVIEW_REQUIRED = 'REVIEW_REQUIRED';
}
