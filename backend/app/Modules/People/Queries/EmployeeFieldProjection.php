<?php

declare(strict_types=1);

namespace App\Modules\People\Queries;

use App\Modules\IAM\Contracts\Principal;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\ResourceRef;

final class EmployeeFieldProjection
{
    /**
     * @param  array<string, mixed>  $projection
     * @return array<string, mixed>
     */
    public function project(
        Principal $principal,
        Authorizer $authorizer,
        string $capability,
        array $projection,
        string $businessDate,
    ): array {
        $flat = $this->flatten($projection);
        $fieldSet = $authorizer->fields(
            $principal,
            $capability,
            new ResourceRef(
                resourceType: 'employee',
                id: (int) ($projection['employment_id'] ?? 0),
                row: $flat,
                employmentId: (int) ($projection['employment_id'] ?? 0),
                orgUnitId: $this->orgUnitId($projection),
                businessDate: $businessDate,
            ),
        );

        return $this->restore($projection, $fieldSet->mask($flat));
    }

    /**
     * @param  array<string, mixed>  $value
     * @return array<string, mixed>
     */
    private function flatten(array $value, string $prefix = ''): array
    {
        $flat = [];

        foreach ($value as $key => $child) {
            $path = $prefix === '' ? (string) $key : $prefix.'.'.$key;

            if (is_array($child)) {
                if ($child === []) {
                    $flat[$path] = [];

                    continue;
                }

                $flat = [...$flat, ...$this->flatten($child, $path)];
            } else {
                $flat[$path] = $child;
            }
        }

        return $flat;
    }

    /**
     * @param  array<string, mixed>  $value
     * @param  array<string, mixed>  $masked
     * @return array<string, mixed>
     */
    private function restore(array $value, array $masked, string $prefix = ''): array
    {
        $restored = [];

        foreach ($value as $key => $child) {
            $path = $prefix === '' ? (string) $key : $prefix.'.'.$key;

            if (is_array($child)) {
                $nested = $this->restore($child, $masked, $path);
                if ($nested !== [] || array_key_exists($path, $masked)) {
                    $restored[$key] = $nested;
                }

                continue;
            }

            if (array_key_exists($path, $masked)) {
                $restored[$key] = $masked[$path];
            }
        }

        return $restored;
    }

    /**
     * @param  array<string, mixed>  $projection
     */
    private function orgUnitId(array $projection): ?int
    {
        $orgUnitId = $projection['current_assignment']['org_unit_id'] ?? null;

        return $orgUnitId === null ? null : (int) $orgUnitId;
    }
}
