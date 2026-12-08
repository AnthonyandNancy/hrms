<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Services;

use App\Modules\Platform\Contracts\PrivateFileStore;
use App\Modules\Reporting\Models\ExportJob;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
use App\Shared\Time\Clock;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\DB;

/**
 * Worker-side execution of one export job.
 *
 * The export row has no lease columns, so a bounded lease is persisted in the
 * existing append-only audit trail. Every state transition is guarded by a
 * row lock and compares the worker token, never by a SQL JSON predicate. This
 * keeps a hard-crashed RUNNING job recoverable after its lease expires without
 * allowing an old worker to overwrite a successor's artifact.
 */
final class ExportJobRunner
{
    /**
     * Must exceed GenerateExportJob::$timeout (120s) but stay below the queue
     * retry_after (180s), otherwise a hard-crashed attempt is redelivered while
     * its lease still looks active and no later attempt ever recovers it.
     */
    private const LEASE_SECONDS = 150;

    private const TOKEN_KEY = 'worker_token';

    private const LEASE_KEY = 'lease_expires_at';

    public function __construct(
        private readonly ReportService $reports,
        private readonly PrivateFileStore $files,
        private readonly \App\Modules\Platform\Contracts\FileObjectReader $fileReader,
        private readonly Clock $clock,
        private readonly AccessSubjectStateDirectory $subjects,
    ) {}

    public function run(int $exportJobId): void
    {
        $token = $this->claim($exportJobId);

        if ($token === null) {
            return;
        }

        try {
            $job = ExportJob::query()->whereKey($exportJobId)->firstOrFail();

            if (! $this->subjects->isEnabled((int) $job->requested_by)) {
                throw new AuthorizationException('The export requester is no longer enabled.');
            }

            $liveVersion = $this->subjects->currentAuthVersion((int) $job->requested_by);
            $storedVersion = $this->storedAuthVersion($job);

            if ($liveVersion <= 0 || $storedVersion === null || $liveVersion !== $storedVersion) {
                throw new AuthorizationException('The export requester authorization version changed.');
            }

            /** @var array<string, mixed> $filters */
            $filters = (array) $job->filters_json;
            $asOf = (string) ($filters['_as_of'] ?? $this->clock->now()->toDateString());
            unset($filters['_as_of']);
            $principal = new ExportPrincipal((int) $job->requested_by, $liveVersion);
            $fields = array_values(array_map('strval', (array) $job->fields_json));
            $storedFingerprint = $this->storedScopeFingerprint($job);

            if ($storedFingerprint === null) {
                throw new AuthorizationException('The export job has no creation-time scope fingerprint.');
            }

            $this->reports->assertExportAuthorized(
                $principal,
                (string) $job->report_code,
                $asOf,
                $fields,
                $storedFingerprint,
            );

            $result = $this->reports->exportRows(
                $principal,
                (string) $job->report_code,
                $asOf,
                $filters,
                $fields,
            );
            $contents = $this->csv($result['fields'], $result['rows'], (string) $job->watermark);

            $completed = DB::transaction(function () use ($exportJobId, $token, $contents, $job, $result, $asOf, $storedFingerprint, $liveVersion): bool {
                /** @var ExportJob|null $locked */
                $locked = ExportJob::query()->whereKey($exportJobId)->lockForUpdate()->first();

                if ($locked === null || ! $this->holdsLease($locked, $token)) {
                    return false;
                }

                $lockedFields = array_values(array_map('strval', (array) $locked->fields_json));
                $this->reports->assertExportAuthorized(
                    new ExportPrincipal((int) $locked->requested_by, (int) $liveVersion),
                    (string) $locked->report_code,
                    $asOf,
                    $lockedFields,
                    $storedFingerprint,
                );

                $fileId = $this->files->store(
                    contents: $contents,
                    originalName: strtolower((string) $job->report_code).'-'.$job->id.'.csv',
                    mime: 'text/csv; charset=UTF-8',
                    purpose: 'REPORT_EXPORT',
                    ownerUserId: (int) $job->requested_by,
                    metadata: ['source_key' => 'report-export-job-'.$job->id],
                );

                $trail = (array) ($locked->audit_trail_json ?? []);
                $trail[] = [
                    'action' => 'reporting.export.candidate',
                    self::TOKEN_KEY => $token,
                    'file_object_id' => $fileId,
                    'at' => $this->clock->now()->toIso8601ZuluString(),
                ];
                $trail[] = [
                    'action' => 'reporting.export.completed',
                    self::TOKEN_KEY => $token,
                    'file_object_id' => $fileId,
                    'at' => $this->clock->now()->toIso8601ZuluString(),
                ];

                $locked->forceFill([
                    'status' => 'COMPLETED',
                    'row_count' => count($result['rows']),
                    'file_object_id' => $fileId,
                    'audit_trail_json' => $trail,
                ])->save();

                return true;
            });

            if (! $completed) {
                throw new \RuntimeException('The export worker lost its lease before attaching the artifact.');
            }
        } catch (\Throwable $exception) {
            $this->fail($exportJobId, $token, $exception->getMessage());

            throw $exception;
        }
    }

    /**
     * Claim QUEUED/FAILED, or recover a RUNNING job whose persisted lease has
     * expired. An active holder is never preempted.
     */
    private function claim(int $exportJobId): ?string
    {
        return DB::transaction(function () use ($exportJobId): ?string {
            /** @var ExportJob|null $job */
            $job = ExportJob::query()->whereKey($exportJobId)->lockForUpdate()->first();

            if ($job === null) {
                return null;
            }

            $status = (string) $job->status;
            $expired = $this->activeLeaseExpired($job);

            if (! in_array($status, ['QUEUED', 'FAILED'], true)
                && ! ($status === 'RUNNING' && $expired)) {
                return null;
            }

            $token = bin2hex(random_bytes(24));
            $trail = (array) ($job->audit_trail_json ?? []);
            $trail[] = [
                'action' => 'reporting.export.lease',
                self::TOKEN_KEY => $token,
                self::LEASE_KEY => $this->clock->now()->addSeconds(self::LEASE_SECONDS)->toIso8601ZuluString(),
                'acquired_at' => $this->clock->now()->toIso8601ZuluString(),
                'recovered_expired' => $status === 'RUNNING',
            ];

            $job->forceFill([
                'status' => 'RUNNING',
                'failure_reason' => null,
                'audit_trail_json' => $trail,
            ])->save();

            return $token;
        });
    }

    private function fail(int $exportJobId, string $token, string $reason): void
    {
        DB::transaction(function () use ($exportJobId, $token, $reason): void {
            /** @var ExportJob|null $job */
            $job = ExportJob::query()->whereKey($exportJobId)->lockForUpdate()->first();

            if ($job === null || ! $this->holdsLease($job, $token) || (string) $job->status === 'COMPLETED') {
                return;
            }

            $trail = (array) ($job->audit_trail_json ?? []);
            $trail[] = [
                'action' => 'reporting.export.failed',
                self::TOKEN_KEY => $token,
                'reason' => mb_substr($reason, 0, 1000),
                'at' => $this->clock->now()->toIso8601ZuluString(),
            ];

            $job->forceFill([
                'status' => 'FAILED',
                'failure_reason' => mb_substr($reason, 0, 1000),
                'audit_trail_json' => $trail,
            ])->save();
        });
    }

    private function holdsLease(ExportJob $job, string $token): bool
    {
        if ((string) $job->status !== 'RUNNING') {
            return false;
        }

        $lease = $this->currentLease($job);

        if ($lease === null || $lease['worker_token'] === null) {
            return false;
        }

        if (! hash_equals($lease['worker_token'], $token)) {
            return false;
        }

        return $lease['lease_expires_at'] !== null && $this->clock->now()->lessThan($lease['lease_expires_at']);
    }

    private function activeLeaseExpired(ExportJob $job): bool
    {
        $lease = $this->currentLease($job);

        if ($lease === null) {
            $updatedAt = $job->updated_at;

            return $updatedAt === null
                || $this->clock->now()->greaterThanOrEqualTo($updatedAt->addSeconds(self::LEASE_SECONDS));
        }

        return $lease['lease_expires_at'] === null
            || $this->clock->now()->greaterThanOrEqualTo($lease['lease_expires_at']);
    }

    /** @return array{action:string,worker_token:string|null,lease_expires_at:string|null}|null */
    private function currentLease(ExportJob $job): ?array
    {
        $entries = array_values(array_filter(
            (array) ($job->audit_trail_json ?? []),
            static fn (mixed $entry): bool => is_array($entry) && ($entry['action'] ?? null) === 'reporting.export.lease',
        ));

        $last = end($entries);

        if (! is_array($last)) {
            return null;
        }

        return [
            'action' => (string) ($last['action'] ?? ''),
            'worker_token' => isset($last[self::TOKEN_KEY]) && is_string($last[self::TOKEN_KEY]) ? $last[self::TOKEN_KEY] : null,
            'lease_expires_at' => isset($last[self::LEASE_KEY]) && is_string($last[self::LEASE_KEY]) ? $last[self::LEASE_KEY] : null,
        ];
    }

    private function storedScopeFingerprint(ExportJob $job): ?string
    {
        foreach ((array) ($job->audit_trail_json ?? []) as $entry) {
            if (is_array($entry)
                && ($entry['action'] ?? null) === 'reporting.export.requested'
                && isset($entry['scope_fingerprint'])
                && is_string($entry['scope_fingerprint'])
                && $entry['scope_fingerprint'] !== '') {
                return $entry['scope_fingerprint'];
            }
        }

        return null;
    }

    private function storedAuthVersion(ExportJob $job): ?int
    {
        foreach ((array) ($job->audit_trail_json ?? []) as $entry) {
            if (is_array($entry)
                && ($entry['action'] ?? null) === 'reporting.export.requested'
                && isset($entry['auth_version'])
                && is_int($entry['auth_version'])) {
                return $entry['auth_version'];
            }
        }

        return null;
    }

    public function contents(int $fileObjectId): string
    {
        return $this->fileReader->contents($fileObjectId);
    }

    /**
     * @param  list<array<string, mixed>>  $fields
     * @param  list<array<string, mixed>>  $rows
     */
    private function csv(array $fields, array $rows, string $watermark): string
    {
        $stream = fopen('php://temp', 'r+');
        fwrite($stream, "\xEF\xBB\xBF");
        fputcsv($stream, [...array_map(static fn (array $field): string => (string) $field['label'], $fields), 'watermark'], ',', '"', '');
        $stamp = $this->clock->now()->toIso8601ZuluString();

        foreach ($rows as $row) {
            $line = [];

            foreach ($fields as $field) {
                $value = $row[(string) $field['key']] ?? null;
                $line[] = $value === null ? '' : (string) $value;
            }

            $line[] = $watermark.' · '.$stamp;
            fputcsv($stream, $line, ',', '"', '');
        }

        rewind($stream);
        $contents = stream_get_contents($stream);
        fclose($stream);

        return is_string($contents) ? $contents : "\xEF\xBB\xBF";
    }
}
