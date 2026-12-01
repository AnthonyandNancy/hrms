<?php

declare(strict_types=1);

namespace App\Modules\Lifecycle\Services;

use App\Modules\Lifecycle\Contracts\RoleReferenceReader;
use App\Modules\Lifecycle\Domain\CaseTemplateCatalog;

final class LifecycleRoleReferenceReader implements RoleReferenceReader
{
    public function __construct(private readonly CaseTemplateCatalog $templates) {}

    public function countRoleReferences(string $roleCode): int
    {
        $count = 0;
        foreach ($this->templates->all() as $template) {
            foreach ((array) ($template['definition']['nodes'] ?? []) as $node) {
                if (strtoupper((string) ($node['assignee_rule']['role_code'] ?? '')) === strtoupper($roleCode)) {
                    $count++;
                }
            }
        }

        return $count;
    }
}
