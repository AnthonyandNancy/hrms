<?php

declare(strict_types=1);

namespace App\Modules\Platform\Services;

use App\Modules\Platform\Contracts\PrivateFileStore;
use App\Modules\Platform\Models\FileObject;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundException;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

final class LocalPrivateFileStore implements PrivateFileStore
{
    public function store(
        string $contents,
        string $originalName,
        string $mime,
        string $purpose,
        ?int $ownerUserId = null,
        array $metadata = [],
    ): int {
        $sourceKey = $metadata['source_key'] ?? null;

        if ($sourceKey !== null || array_key_exists('source_key', $metadata)) {
            if ($purpose !== 'REPORT_EXPORT') {
                throw new \InvalidArgumentException('source_key is only supported for REPORT_EXPORT artifacts.');
            }

            if (! is_string($sourceKey) || trim($sourceKey) === '') {
                throw new \InvalidArgumentException('source_key must be a non-empty string.');
            }

            return $this->storeDeterministic($contents, $originalName, $mime, $purpose, $ownerUserId, $sourceKey);
        }

        $disk = Storage::disk(config('filesystems.default', 'local'));
        $key = sprintf('private/reporting/%s-%s', bin2hex(random_bytes(8)), preg_replace('/[^A-Za-z0-9._-]/', '_', $originalName) ?? 'export.csv');

        if (! $disk->put($key, $contents)) {
            throw new RuntimeException('Private file storage rejected the write.');
        }

        $file = FileObject::query()->create([
            'storage_key' => $key,
            'sha256' => hash('sha256', $contents),
            'original_name' => $originalName,
            'mime' => $mime,
            'size_bytes' => strlen($contents),
            'owner_user_id' => $ownerUserId,
            'purpose' => $purpose,
            'retention_class' => 'REPORT_EXPORT_24H',
            'legal_hold' => false,
            'created_at' => now('UTC'),
        ]);

        return (int) $file->id;
    }

    /**
     * Stable artifact identity: one physical key and one file_objects row per
     * (purpose, owner, source key). Identical bytes replay the same id;
     * different bytes for the same identity fail closed.
     */
    private function storeDeterministic(
        string $contents,
        string $originalName,
        string $mime,
        string $purpose,
        ?int $ownerUserId,
        string $sourceKey,
    ): int {
        $hash = hash('sha256', $contents);
        $safeName = preg_replace('/[^A-Za-z0-9._-]/', '_', $originalName) ?? 'export.csv';
        $ownerScope = $ownerUserId === null ? 'anonymous' : (string) $ownerUserId;
        // Hash the raw namespace tuple so sanitising cannot merge two distinct
        // source keys/owners/purposes into one path. The contents hash is not
        // part of the key: different bytes for the same source identity must
        // fail closed instead of silently creating a second historical file.
        $namespace = hash('sha256', json_encode([$purpose, $ownerScope, $sourceKey], JSON_THROW_ON_ERROR));
        $key = sprintf('private/reporting/%s/%s', $namespace, $safeName);
        // The key is derived only from owner source identity, so a crash after
        // the physical write but before the file_objects row commits leaves the
        // exact same path for the replay. Changed bytes are rejected instead of
        // overwriting the prior artifact.

        $disk = Storage::disk(config('filesystems.default', 'local'));

        $existing = FileObject::query()->where('storage_key', $key)->first();

        if ($existing !== null) {
            if (! hash_equals((string) $existing->sha256, $hash)) {
                throw new ConflictException('The deterministic artifact identity already has different contents.', [
                    'reason' => 'PRIVATE_FILE_SOURCE_CONFLICT',
                ]);
            }

            if (! $disk->exists((string) $existing->storage_key)) {
                // The DB row is authoritative metadata, but a missing private
                // object would make a later download fail. Repair it only when
                // the bytes are byte-identical to the persisted hash.
                if (! $disk->put((string) $existing->storage_key, $contents)) {
                    throw new RuntimeException('Private file storage could not repair the missing artifact.');
                }
            }

            return (int) $existing->id;
        }

        if (! $disk->put($key, $contents)) {
            throw new RuntimeException('Private file storage rejected the write.');
        }

        $file = FileObject::query()->firstOrCreate(
            ['storage_key' => $key],
            [
                'sha256' => $hash,
                'original_name' => $originalName,
                'mime' => $mime,
                'size_bytes' => strlen($contents),
                'owner_user_id' => $ownerUserId,
                'purpose' => $purpose,
                'retention_class' => 'REPORT_EXPORT_24H',
                'legal_hold' => false,
                'created_at' => now('UTC'),
            ],
        );

        if (! hash_equals((string) $file->sha256, $hash)) {
            throw new ConflictException('The deterministic artifact identity already has different contents.', [
                'reason' => 'PRIVATE_FILE_SOURCE_CONFLICT',
            ]);
        }

        return (int) $file->id;
    }

    public function delete(int $fileObjectId): bool
    {
        $file = FileObject::query()
            ->whereKey($fileObjectId)
            ->first();

        if ($file === null) {
            throw new NotFoundException;
        }

        Storage::disk(config('filesystems.default', 'local'))->delete((string) $file->storage_key);
        $file->delete();

        return true;
    }
}
