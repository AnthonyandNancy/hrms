<?php

declare(strict_types=1);

namespace App\Modules\Lifecycle\Services;

use App\Modules\Lifecycle\Contracts\MigrationRoleReferenceReader;
use Illuminate\Support\Facades\DB;

final class MigrationRoleReferenceReaderService implements MigrationRoleReferenceReader
{
    private const NON_IAM_LABELS = ['HR', 'IT', 'PAYROLL'];

    /**
     * @param  array<array-key, mixed>  $value
     * @param  array<string, int>  $references
     */
    private function collectRoleCodes(array $value, array &$references): void
    {
        foreach ($value as $key => $child) {
            if ($key === 'role_code' && is_string($child) && $child !== '') {
                $signature = $child."\0";
                $references[$signature] = ($references[$signature] ?? 0) + 1;
            } elseif (is_array($child)) {
                $this->collectRoleCodes($child, $references);
            }
        }
    }

    /** @return list<array{role_code:string,source:string,reference_count:int,canonical?:bool}> */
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
                $code = (string) $row->{$column};
                if ($code === '' || in_array($code, self::NON_IAM_LABELS, true)) {
                    continue;
                }
                $references[] = [
                    'role_code' => $code,
                    'source' => $table.'.'.$column,
                    'reference_count' => (int) $row->reference_count,
                    'canonical' => preg_match('/^[A-Z][A-Z0-9_]{2,63}$/D', $code) === 1,
                ];
            }
        }

        if ($schema->hasTable('cases') && $schema->hasColumn('cases', 'template_snapshot_json')) {
            foreach (DB::table('cases')->select('id', 'template_snapshot_json')->whereNotNull('template_snapshot_json')->orderBy('id')->cursor() as $case) {
                $snapshot = json_decode((string) $case->template_snapshot_json, true);
                if (! is_array($snapshot)) {
                    continue;
                }
                $caseReferences = [];
                $this->collectRoleCodes($snapshot, $caseReferences);
                foreach ($caseReferences as $signature => $count) {
                    [$code] = explode("\0", $signature, 2);
                    $references[] = [
                        'role_code' => $code,
                        'source' => 'cases.template_snapshot_json',
                        'reference_count' => $count,
                        'canonical' => preg_match('/^[A-Z][A-Z0-9_]{2,63}$/D', $code) === 1,
                    ];
                }
            }
        }

        return $references;
    }
}
