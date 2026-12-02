<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Services;

use App\Modules\Workflow\Contracts\RoleReferenceReader;
use App\Modules\Workflow\Models\WorkflowTemplate;

final class EloquentRoleReferenceReader implements RoleReferenceReader
{
    public function countRoleReferences(string $roleCode): int
    {
        return WorkflowTemplate::query()->get(['definition_json'])->filter(
            static function (WorkflowTemplate $template) use ($roleCode): bool {
                $definition = (array) $template->definition_json;
                foreach ((array) ($definition['nodes'] ?? []) as $node) {
                    $rule = (array) ($node['assignee_rule'] ?? []);
                    if (strtoupper((string) ($rule['role_code'] ?? '')) === strtoupper($roleCode)) {
                        return true;
                    }
                }

                return false;
            },
        )->count();
    }
}
