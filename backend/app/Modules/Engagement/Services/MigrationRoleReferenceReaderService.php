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
                $code = $roleCode;
                $signature = $code."\0notices.audience_json";
                $references[$signature] = ($references[$signature] ?? 0) + 1;
            }
        }

        ksort($references);
        $result = [];
        foreach ($references as $signature => $count) {
            [$code, $source] = explode("\0", $signature, 2);
            $result[] = ['role_code' => $code, 'source' => $source, 'reference_count' => $count, 'canonical' => preg_match('/^[A-Z][A-Z0-9_]{2,63}$/D', $code) === 1];
        }

        return $result;
    }
}
