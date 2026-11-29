<?php

declare(strict_types=1);

namespace App\Modules\Platform\Contracts;

/**
 * Optional handler capability for handlers whose raw external key contains
 * sensitive contact data. The platform persists preview rows, so update-mode
 * previews can expose an opaque identity instead of the source contact value.
 */
interface ImportPreviewKeySanitizer
{
    /**
     * @param  array<string, string>  $row
     */
    public function previewExternalKey(array $row, ImportContext $context): ?string;
}
