<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Models\Capability;

/**
 * Runtime capability-state gate.
 *
 * The published `capabilities` table is the only runtime authority state.
 * Missing rows, DRAFT/DEPRECATED/DISABLED/RETIRED states and every unknown code
 * fail closed. The wildcard is a grant selector, never an active capability.
 */
final class CapabilityAvailability
{
    public function isActive(string $code): bool
    {
        if ($code === '*' || $code === '') {
            return false;
        }

        return Capability::query()
            ->whereKey($code)
            ->where('state', 'ACTIVE')
            ->exists();
    }

    /**
     * @return list<string>
     */
    public function activeCodes(): array
    {
        return Capability::query()
            ->where('state', 'ACTIVE')
            ->orderBy('code')
            ->pluck('code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
    }

    /**
     * A stable digest of the complete runtime state map. The binding cache key
     * includes this value so an in-place DISABLED/RETIRED transition cannot
     * keep serving authority from a prior catalog state.
     */
    public function stateDigest(): string
    {
        $rows = Capability::query()
            ->orderBy('code')
            ->get(['code', 'state'])
            ->map(static fn (Capability $capability): array => [
                (string) $capability->code,
                (string) $capability->state,
            ])
            ->all();

        return hash('sha256', json_encode($rows, JSON_THROW_ON_ERROR));
    }
}
