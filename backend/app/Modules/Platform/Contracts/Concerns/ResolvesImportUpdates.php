<?php

declare(strict_types=1);

namespace App\Modules\Platform\Contracts\Concerns;

use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Contracts\ImportUpdateIntent;

trait ResolvesImportUpdates
{
    /**
     * @param  array<string, string>  $row
     */
    protected function importIntent(array $row, string $key, bool $required, string $mode): ImportUpdateIntent
    {
        $raw = trim((string) ($row[$key] ?? ''));

        if ($raw === '') {
            return ImportUpdateIntent::absent();
        }

        if ($raw === '__CLEAR__') {
            if ($mode !== 'update') {
                throw new ImportRowException('IMPORT_CLEAR_IN_CREATE', $key, '新增模式不能使用 __CLEAR__ 清空字段。');
            }

            if ($required) {
                throw new ImportRowException('IMPORT_CLEAR_NOT_ALLOWED', $key, '必填字段不能清空。');
            }

            return ImportUpdateIntent::clear();
        }

        return ImportUpdateIntent::value($raw);
    }
}
