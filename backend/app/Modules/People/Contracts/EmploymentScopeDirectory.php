<?php

declare(strict_types=1);

namespace App\Modules\People\Contracts;

use App\Modules\IAM\Contracts\Principal;

/**
 * People-owned port that resolves the employment IDs visible to one principal
 * under a capability. `null` means company-wide (no row restriction); an empty
 * list denies all rows. Other modules use this instead of importing the
 * People Employment model to apply Authorizer::constrain().
 */
interface EmploymentScopeDirectory
{
    /**
     * @return list<int>|null
     */
    public function visibleEmploymentIds(Principal $principal, string $capability, string $businessDate): ?array;
}
