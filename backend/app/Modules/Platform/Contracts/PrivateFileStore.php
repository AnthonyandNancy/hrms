<?php

declare(strict_types=1);

namespace App\Modules\Platform\Contracts;

/**
 * Private file writer for business modules that own a file reference but must
 * never touch Platform's file_objects table or storage keys directly.
 */
interface PrivateFileStore
{
    /**
     * Store bytes on the private disk and return the Platform file-object id.
     *
     * Optional owner-scoped metadata may carry `source_key` for a deterministic
     * artifact identity. It is currently accepted only for the REPORT_EXPORT
     * purpose. The same purpose + owner + source key + identical bytes reuses
     * one stored object; differing bytes for that identity fail closed with
     * PRIVATE_FILE_SOURCE_CONFLICT rather than overwriting history. A blank
     * or non-string source key is rejected. Callers must not treat this as an
     * authorization decision; it is an idempotency aid owned by Platform.
     *
     * @param  array<string, mixed>  $metadata
     */
    public function store(
        string $contents,
        string $originalName,
        string $mime,
        string $purpose,
        ?int $ownerUserId = null,
        array $metadata = [],
    ): int;

    public function delete(int $fileObjectId): bool;
}
