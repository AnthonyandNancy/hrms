<?php

declare(strict_types=1);

namespace App\Modules\Lifecycle\Services;

use App\Modules\Lifecycle\Contracts\MigrationRoleReferenceReader;
use Illuminate\Support\Facades\DB;

final class MigrationRoleReferenceReaderService implements MigrationRoleReferenceReader
{
    private const NON_IAM_LABELS = ['HR', 'IT', 'PAYROLL'];

    public function roleReferences(): array
    {
        $references = [];
        $schema = DB::connection()->getSchemaBuilder();
        foreach ([
            ['onboarding_checklist_templates', 'assignee_role'],
            ['lifecycle_tasks', 'assignee_role'],
        ] as [$table, $column]) {
            if (! $schema->hasTable($table) || ! $schema->hasColumn($table, $column)) {
                continue;
            }
            $rows = DB::table($table)
                ->select($column)
                ->selectRaw('COUNT(*) AS reference_count')
                ->whereNotNull($column)
                ->groupBy($column)
                ->orderBy($column)
                ->get();
            foreach ($rows as $row) {
                $code = trim((string) $row->{$column});
                if ($code === '' || in_array(strtoupper($code), self::NON_IAM_LABELS, true)) {
                    continue;
                }
                $references[] = [
                    'role_code' => $code,
                    'source' => $table.'.'.$column,
                    'reference_count' => (int) $row->reference_count,
                ];
            }
        }

        return $references;
    }
}
