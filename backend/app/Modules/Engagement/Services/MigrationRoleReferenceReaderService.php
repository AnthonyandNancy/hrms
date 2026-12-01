<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Services;

use App\Modules\Engagement\Contracts\MigrationRoleReferenceReader;
use Illuminate\Support\Facades\DB;

final class MigrationRoleReferenceReaderService implements MigrationRoleReferenceReader
{
    public function roleReferences(): array
    {
        $schema = DB::connection()->getSchemaBuilder();
        if (! $schema->hasTable('notices') || ! $schema->hasColumn('notices', 'audience_json')) {
            return [];
        }

        $references = [];
        foreach (DB::table('notices')->select('id', 'audience_json')->orderBy('id')->cursor() as $notice) {
            $audience = json_decode((string) $notice->audience_json, true);
            if (strtoupper((string) ($audience['type'] ?? '')) !== 'ROLE') {
                continue;
            }
            foreach ((array) ($audience['role_codes'] ?? []) as $roleCode) {
                if (! is_string($roleCode) || $roleCode === '') {
                    continue;
                }
                $codeKey = base64_encode($roleCode);
                if (! isset($references[$codeKey])) {
                    $references[$codeKey] = [
                        'role_code' => $roleCode,
                        'source' => 'notices.audience_json',
                        'reference_count' => 0,
                        'canonical' => preg_match('/^[A-Z][A-Z0-9_]{2,63}$/D', $roleCode) === 1,
                    ];
                }
                $references[$codeKey]['reference_count']++;
            }
        }

        $result = array_values($references);
        usort($result, static fn (array $left, array $right): int => [$left['source'], $left['role_code']] <=> [$right['source'], $right['role_code']]);

        return $result;
    }
}
