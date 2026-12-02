<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

use InvalidArgumentException;

final readonly class IamDateShadowManifest
{
    /** @var list<IamDateShadowManifestEntry> */
    public array $entries;

    /**
     * @param  list<IamDateShadowManifestEntry>  $entries
     */
    public function __construct(array $entries)
    {
        $indexed = [];
        foreach ($entries as $entry) {
            if (! $entry instanceof IamDateShadowManifestEntry) {
                throw new InvalidArgumentException('IAM date shadow manifest entries have an invalid type.');
            }

            $identity = self::identity($entry->table, $entry->sourceKey);
            if (isset($indexed[$identity])) {
                throw new InvalidArgumentException("Duplicate IAM date shadow manifest entry: {$identity}");
            }
            $indexed[$identity] = $entry;
        }

        $this->entries = array_values($entries);
    }

    public function entryFor(string $table, string $sourceKey): ?IamDateShadowManifestEntry
    {
        foreach ($this->entries as $entry) {
            if ($entry->table === $table && $entry->sourceKey === $sourceKey) {
                return $entry;
            }
        }

        return null;
    }

    public function count(): int
    {
        return count($this->entries);
    }

    private static function identity(string $table, string $sourceKey): string
    {
        return $table."\0".$sourceKey;
    }
}
