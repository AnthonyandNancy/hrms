<?php

declare(strict_types=1);

namespace Tests\Support;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Publish the code-owned capability states into the runtime read model for
 * tests that exercise the real authorizer without needing the full page tree.
 */
trait SeedsCapabilityStates
{
    protected function seedActiveCapabilityStates(): void
    {
        $now = CarbonImmutable::now('UTC');
        $rows = [];

        foreach ((new CapabilityCatalog)->all() as $definition) {
            $rows[] = [
                'code' => $definition->code,
                'resource' => $definition->resource,
                'actions_json' => json_encode($definition->actions, JSON_THROW_ON_ERROR),
                'anchor_types_json' => json_encode(
                    array_map(static fn ($anchor): string => $anchor->value, $definition->anchorTypes),
                    JSON_THROW_ON_ERROR,
                ),
                'field_profile_max' => $definition->fieldProfileMax->value,
                'risk' => $definition->risk,
                'sod_group' => $definition->sodGroup,
                'description' => $definition->description,
                'name_zh' => $definition->nameZh,
                'module_code' => $definition->moduleCode,
                'state' => $definition->state,
                'protected' => $definition->protected,
                'version' => $definition->version,
                'registry_ref' => $definition->registryRef,
                'synced_at' => $now,
            ];
        }

        foreach (array_chunk($rows, 100) as $chunk) {
            DB::table('capabilities')->insertOrIgnore($chunk);
        }
    }
}
