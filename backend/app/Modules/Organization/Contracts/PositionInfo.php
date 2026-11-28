<?php

declare(strict_types=1);

namespace App\Modules\Organization\Contracts;

/**
 * Position projection. People and Payroll resolve position titles through
 * this port instead of importing Organization models.
 */
final readonly class PositionInfo
{
    public function __construct(
        public int $id,
        public ?int $orgUnitId,
        public string $code,
        public string $title,
        public ?string $grade,
        public string $status = 'ACTIVE',
        public string $validFrom = '0001-01-01',
        public string $validTo = '9999-12-31',
    ) {}
}
