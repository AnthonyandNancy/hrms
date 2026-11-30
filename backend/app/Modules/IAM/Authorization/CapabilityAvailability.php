<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Models\Capability;

/**
 * Runtime capability-state gate.
 *
 * A capability is active only when it exists in both the code-owned catalog and
 * the published database state as ACTIVE. Database-only rows can never widen
 * runtime authority, and wildcard expansion uses this intersection.
 */
final class CapabilityAvailability
{
    public function __construct(private readonly ?CapabilityCatalog $catalog = null) {}

    public function isActive(string $code): bool
    {
        if ($code === '*' || $code === '' || ! in_array($code, $this->catalog()->activeCodes(), true)) {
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
        $catalogCodes = $this->catalog()->activeCodes();

        if ($catalogCodes === []) {
            return [];
        }

        $active = Capability::query()
            ->whereIn('code', $catalogCodes)
            ->where('state', 'ACTIVE')
            ->pluck('code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $activeSet = array_fill_keys($active, true);
        $codes = array_values(array_filter(
            $catalogCodes,
            static fn (string $code): bool => isset($activeSet[$code]),
        ));
        sort($codes);

        return $codes;
    }

    /**
     * A stable digest over every code-owned capability's database state. The
     * binding cache key includes this value so an in-place DISABLED/RETIRED
     * transition cannot keep serving authority from a prior catalog state.
     */
    public function stateDigest(): string
    {
        $codes = array_map(
            static fn (CapabilityDefinition $definition): string => $definition->code,
            $this->catalog()->all(),
        );

        if ($codes === []) {
            return hash('sha256', '[]');
        }

        $states = Capability::query()
            ->whereIn('code', $codes)
            ->pluck('state', 'code')
            ->all();
        $rows = [];

        foreach ($codes as $code) {
            $rows[] = [$code, (string) ($states[$code] ?? 'MISSING')];
        }

        return hash('sha256', json_encode($rows, JSON_THROW_ON_ERROR));
    }

    private function catalog(): CapabilityCatalog
    {
        return $this->catalog ?? new CapabilityCatalog;
    }
}
