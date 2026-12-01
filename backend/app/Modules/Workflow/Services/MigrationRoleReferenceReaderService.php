<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Services;

use App\Modules\Workflow\Contracts\MigrationRoleReferenceReader;
use App\Modules\Workflow\Models\WorkflowTemplate;
use App\Modules\Workflow\Models\WorkflowTemplateNode;
use Illuminate\Support\Facades\DB;

final class MigrationRoleReferenceReaderService implements MigrationRoleReferenceReader
{
    public function roleReferences(): array
    {
        $references = [];
        $schema = DB::connection()->getSchemaBuilder();
        foreach ([
            ['workflow_templates', 'definition_json'],
            ['workflow_template_nodes', 'assignee_rule_json'],
        ] as [$table, $column]) {
            if (! $schema->hasTable($table) || ! $schema->hasColumn($table, $column)) {
                continue;
            }
            $model = $table === 'workflow_templates' ? WorkflowTemplate::class : WorkflowTemplateNode::class;
            foreach ($model::query()->select('id', $column)->orderBy('id')->cursor() as $row) {
                $value = $row->{$column};
                if (is_string($value)) {
                    $value = json_decode($value, true);
                }
                if (! is_array($value)) {
                    continue;
                }
                $this->collect($value, $table.'.'.$column, $references);
            }
        }

        ksort($references);
        $result = [];
        foreach ($references as $signature => $count) {
            [$code, $source] = explode("\0", $signature, 2);
            $result[] = [
                'role_code' => $code,
                'source' => $source,
                'reference_count' => $count,
                'canonical' => preg_match('/^[A-Z][A-Z0-9_]{2,63}$/D', $code) === 1,
            ];
        }

        return $result;
    }

    /** @param array<string, int> $references */
    /**
     * @param  array<array-key, mixed>  $value
     * @param  array<string, int>  $references
     */
    private function collect(array $value, string $source, array &$references): void
    {
        foreach ($value as $key => $child) {
            if ($key === 'role_code' && is_string($child) && $child !== '') {
                $signature = $child."\0".$source;
                $references[$signature] = ($references[$signature] ?? 0) + 1;
            } elseif (is_array($child)) {
                $this->collect($child, $source, $references);
            }
        }
    }
}
