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
     * @param  array<string, array{role_code:string,reference_count:int}>  $references
     */
    private function collectRoleCodes(array $value, array &$references): void
    {
        foreach ($value as $key => $child) {
            if ($key === 'role_code' && is_string($child) && $child !== '') {
                $key = base64_encode($child);
                if (! isset($references[$key])) {
                    $references[$key] = ['role_code' => $child, 'reference_count' => 0];
                }
                $references[$key]['reference_count']++;
            } elseif (is_array($child)) {
                $this->collectRoleCodes($child, $references);
            }
        }
    }

    /**
     * @param  array<string, array<string, array{role_code:string,source:string,reference_count:int,canonical:bool}>>  $references
     */
    private function accumulate(array &$references, string $source, string $roleCode, int $count = 1): void
    {
        $key = base64_encode($roleCode);
        if (! isset($references[$source][$key])) {
            $references[$source][$key] = [
                'role_code' => $roleCode,
                'source' => $source,
                'reference_count' => 0,
                'canonical' => preg_match('/^[A-Z][A-Z0-9_]{2,63}$/D', $roleCode) === 1,
            ];
        }
        $references[$source][$key]['reference_count'] += $count;
    }

    /** @return list<array{role_code:string,source:string,reference_count:int,canonical:bool}> */
    public function roleReferences(): array
    {
        $references = [];
        $connection = DB::connection();
        $schema = $connection->getSchemaBuilder();
        foreach ([
            ['onboarding_checklist_templates', 'assignee_role'],
            ['lifecycle_tasks', 'assignee_role'],
        ] as [$table, $column]) {
            if (! $schema->hasTable($table) || ! $schema->hasColumn($table, $column)) {
                continue;
            }

            $source = $table.'.'.$column;
            DB::table($table)
                ->select(['id', $column])
                ->whereNotNull($column)
                ->orderBy('id')
                ->chunkById(500, function ($rows) use (&$references, $source, $column): void {
                    foreach ($rows as $row) {
                        $code = (string) $row->{$column};
                        if ($code === '' || in_array($code, self::NON_IAM_LABELS, true)) {
                            continue;
                        }
                        $this->accumulate($references, $source, $code);
                    }
                }, 'id');
        }

        if ($schema->hasTable('cases') && $schema->hasColumn('cases', 'template_snapshot_json')) {
            DB::table('cases')
                ->select(['id', 'template_snapshot_json'])
                ->whereNotNull('template_snapshot_json')
                ->orderBy('id')
                ->chunkById(500, function ($cases) use (&$references): void {
                    foreach ($cases as $case) {
                        $snapshot = json_decode((string) $case->template_snapshot_json, true);
                        if (! is_array($snapshot)) {
                            continue;
                        }

                        $caseReferences = [];
                        $this->collectRoleCodes($snapshot, $caseReferences);
                        foreach ($caseReferences as $reference) {
                            $this->accumulate(
                                $references,
                                'cases.template_snapshot_json',
                                $reference['role_code'],
                                $reference['reference_count'],
                            );
                        }
                    }
                }, 'id');
        }

        $result = [];
        foreach ($references as $byRoleCode) {
            foreach ($byRoleCode as $reference) {
                $result[] = $reference;
            }
        }
        usort($result, static fn (array $left, array $right): int => [$left['source'], $left['role_code']] <=> [$right['source'], $right['role_code']]);

        return $result;
    }
}
