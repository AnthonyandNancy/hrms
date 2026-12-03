<?php

declare(strict_types=1);

namespace App\Shared\Authorization;

use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

/**
 * Writes only nullable IAM DATE shadow columns after an explicit approved
 * manifest covers every preflighted source row. Any unknown row, changed
 * source hash, target mismatch or manifest gap makes the whole transaction a
 * zero-write failure.
 */
final class IamDateShadowBackfill
{
    public function apply(
        IamDateShadowPreflightResult $preflight,
        IamDateShadowManifest $manifest,
    ): IamDateShadowBackfillResult {
        if (! $preflight->isReady()) {
            return $this->blocked($preflight->blockers);
        }

        $connection = DB::connection();
        $pdo = IamDateShadowMySqlSession::prepare($connection);
        if (is_array($pdo)) {
            return $this->blocked([$pdo]);
        }

        try {
            return $connection->transaction(function (Connection $transaction) use ($preflight, $manifest, $pdo): IamDateShadowBackfillResult {
                $contextBlocker = IamDateShadowMySqlSession::transactionContextBlocker($transaction, $pdo);
                if ($contextBlocker !== null) {
                    return $this->blocked([$contextBlocker]);
                }
                $sessionBlocker = IamDateShadowMySqlSession::blocker(IamDateShadowMySqlSession::details($transaction, $pdo));
                if ($sessionBlocker !== null) {
                    return $this->blocked([$sessionBlocker]);
                }

                $blockers = [];
                $usedManifestEntries = [];
                $currentHashes = [];

                foreach (['user_roles', 'authority_bindings', 'roles'] as $table) {
                    $tableRows = array_values(array_filter(
                        $preflight->rows,
                        static fn (array $row): bool => $row['table'] === $table,
                    ));
                    $keyColumn = $table === 'roles' ? 'code' : 'id';
                    $expectedKeys = array_map(
                        static fn (array $row): string => (string) $row['source_key'],
                        $tableRows,
                    );
                    sort($expectedKeys);

                    // Lock the complete owned table before hashing. Under MySQL
                    // REPEATABLE READ this stabilises the source snapshot and
                    // blocks a concurrent row from appearing after validation.
                    $lockedSources = $transaction->table($table)
                        ->orderBy($keyColumn)
                        ->lockForUpdate()
                        ->get()
                        ->keyBy(static fn (object $source): string => (string) $source->{$keyColumn});
                    $currentKeys = $lockedSources->keys()
                        ->map(static fn (mixed $key): string => (string) $key)
                        ->sort()
                        ->values()
                        ->all();

                    if ($currentKeys !== $expectedKeys) {
                        $this->recordBlocker($blockers, $table, 'UNKNOWN_OR_MISSING_SOURCE_ROW');
                    }

                    foreach ($tableRows as $row) {
                        $entry = $manifest->entryFor($table, (string) $row['source_key']);
                        if (! $entry instanceof IamDateShadowManifestEntry) {
                            $this->recordBlocker($blockers, $table, 'MANIFEST_ROW_MISSING');

                            continue;
                        }

                        $identity = $table."\0".$row['source_key'];
                        $usedManifestEntries[$identity] = true;

                        if (! $this->targetMatches($row, $entry)) {
                            $this->recordBlocker($blockers, $table, 'MANIFEST_TARGET_MISMATCH');
                        }

                        $source = $lockedSources->get((string) $row['source_key']);

                        if ($source === null) {
                            $this->recordBlocker($blockers, $table, 'SOURCE_ROW_MISSING');

                            continue;
                        }

                        $currentHash = IamDateShadowManifestEntry::sourceHash($table, (array) $source);
                        $currentHashes[$table][(string) $row['source_key']] = $currentHash;

                        if ($currentHash !== (string) $row['source_hash']) {
                            $this->recordBlocker($blockers, $table, 'SOURCE_ROW_CHANGED_SINCE_PREFLIGHT');
                        }
                        if ($currentHash !== $entry->sourceHash) {
                            $this->recordBlocker($blockers, $table, 'MANIFEST_SOURCE_HASH_MISMATCH');
                        }
                    }
                }

                foreach ($manifest->entries as $entry) {
                    $identity = $entry->table."\0".$entry->sourceKey;
                    if (! isset($usedManifestEntries[$identity])) {
                        $this->recordBlocker($blockers, $entry->table, 'MANIFEST_ENTRY_NOT_IN_PREFLIGHT');
                    }
                }

                if ($blockers !== []) {
                    return $this->blocked($this->normalizeBlockers($blockers));
                }

                $written = ['user_roles' => 0, 'authority_bindings' => 0, 'roles' => 0];
                foreach ($preflight->rows as $row) {
                    $table = (string) $row['table'];
                    $affected = $this->writeShadow($transaction, $table, (string) $row['source_key'], $row);
                    if ($affected !== 1) {
                        throw new RuntimeException("DATE shadow update did not affect exactly one {$table} row.");
                    }
                    $written[$table]++;
                }

                return new IamDateShadowBackfillResult(
                    status: IamDateShadowBackfillResult::STATUS_BACKFILLED,
                    writtenCounts: $written,
                    sourceHashes: $this->aggregateHashes($currentHashes),
                );
            }, 3);
        } catch (Throwable) {
            return $this->blocked([[
                'table' => 'shadow_backfill',
                'reason_code' => 'ATOMIC_WRITE_OR_SOURCE_LOCK_FAILED',
                'count' => 1,
            ]]);
        }
    }

    /** @param array<string, mixed> $row */
    private function targetMatches(array $row, IamDateShadowManifestEntry $entry): bool
    {
        return (string) $entry->sourceHash === (string) $row['source_hash']
            && $entry->validFromDate === $row['valid_from_date']
            && $entry->validToDate === $row['valid_to_date']
            && $entry->expiresAtDate === $row['expires_at_date'];
    }

    /** @param array<string, mixed> $row */
    private function writeShadow(Connection $connection, string $table, string $sourceKey, array $row): int
    {
        return match ($table) {
            'user_roles' => $connection->table('user_roles')->where('id', $sourceKey)->update([
                'valid_from_date' => $row['valid_from_date'],
                'valid_to_date' => $row['valid_to_date'],
            ]),
            'authority_bindings' => $connection->table('authority_bindings')->where('id', $sourceKey)->update([
                'valid_from_date' => $row['valid_from_date'],
                'valid_to_date' => $row['valid_to_date'],
            ]),
            'roles' => $connection->table('roles')->where('code', $sourceKey)->update([
                'expires_at_date' => $row['expires_at_date'],
            ]),
            default => throw new \InvalidArgumentException("Unsupported IAM date shadow table: {$table}"),
        };
    }

    /**
     * @param  array<string, array<string, string>>  $hashes
     * @return array<string, string>
     */
    private function aggregateHashes(array $hashes): array
    {
        $aggregated = [];
        foreach ($hashes as $table => $rows) {
            ksort($rows);
            $aggregated[$table] = hash('sha256', json_encode($rows, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
        }

        return $aggregated;
    }

    /** @param array<string, int> $blockers */
    private function recordBlocker(array &$blockers, string $table, string $reasonCode): void
    {
        $key = $table.'|'.$reasonCode;
        $blockers[$key] = ($blockers[$key] ?? 0) + 1;
    }

    /**
     * @param  array<string, int>  $blockers
     * @return list<array{table: string, reason_code: string, count: int}>
     */
    private function normalizeBlockers(array $blockers): array
    {
        $rows = [];
        foreach ($blockers as $key => $count) {
            [$table, $reasonCode] = explode('|', $key, 2);
            $rows[] = ['table' => $table, 'reason_code' => $reasonCode, 'count' => $count];
        }
        usort($rows, static fn (array $left, array $right): int => [$left['table'], $left['reason_code']] <=> [$right['table'], $right['reason_code']]);

        return $rows;
    }

    /**
     * @param  list<array{table: string, reason_code: string, count: int}>  $blockers
     */
    private function blocked(array $blockers): IamDateShadowBackfillResult
    {
        return new IamDateShadowBackfillResult(
            status: IamDateShadowBackfillResult::STATUS_BLOCKED,
            writtenCounts: [],
            sourceHashes: [],
            blockers: $blockers,
        );
    }
}
