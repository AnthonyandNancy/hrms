<?php

declare(strict_types=1);

namespace App\Modules\Platform\Imports\Services;

use App\Modules\Platform\Contracts\FileObjectReader;
use App\Modules\Platform\Contracts\ImportAuthorization;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\PrivateFileStore;
use App\Modules\Platform\Imports\Contracts\ImportHandlerRegistry;
use App\Modules\Platform\Imports\Models\ImportJob;
use App\Modules\Platform\Imports\Models\ImportRow;
use App\Modules\Platform\Imports\Support\ImportFileParser;
use App\Modules\Platform\Imports\Support\ImportTemplateDefinition;
use App\Modules\Platform\Imports\Support\ImportTemplateWriter;
use App\Shared\Auth\AuthenticatedPrincipal;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;

/**
 * Platform import spine. It owns upload, schema binding, preview, state
 * transitions, status/audit evidence and retry bookkeeping. Business writes
 * happen only inside the registered domain handler's commit() call.
 */
final class ImportJobService
{
    private const PREVIEW_TTL_HOURS = 24;

    public function __construct(
        private readonly ImportHandlerRegistry $handlers,
        private readonly ImportValidationService $validation,
        private readonly ImportTemplateWriter $templates,
        private readonly PrivateFileStore $files,
        private readonly FileObjectReader $fileReader,
        private readonly ImportAuthorization $authorization,
        private readonly Clock $clock,
        private readonly AuditRecorder $audit,
    ) {}

    /**
     * @return list<ImportTemplateDefinition>
     */
    public function templates(): array
    {
        return $this->handlers->templates();
    }

    /**
     * @return array<string, mixed>
     */
    public function template(string $type, string $format, string $mode = ImportJob::MODE_CREATE): array
    {
        $this->assertMode($mode);

        $handler = $this->handlers->get($type);
        $definition = $this->definition($handler);
        $normalized = strtolower($format);

        if (! in_array($normalized, ['xlsx', 'csv'], true)) {
            throw new ValidationException(['format' => ['仅支持 xlsx 或 csv。']]);
        }

        $contents = $normalized === 'xlsx'
            ? $this->templates->xlsx($definition)
            : $this->templates->csv($definition);

        return [
            'filename' => $type.'-template.'.$normalized,
            'mime' => $normalized === 'xlsx'
                ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                : 'text/csv; charset=UTF-8',
            'contents' => $contents,
            'schema_version' => $handler->schemaVersion(),
            'columns' => $definition->columns,
        ];
    }

    public function upload(
        AuthenticatedPrincipal $principal,
        string $type,
        string $originalName,
        string $contents,
        string $businessDate,
        string $mode = ImportJob::MODE_CREATE,
    ): ImportJob {
        $this->assertMode($mode);

        $handler = $this->handlers->get($type);
        $this->authorization->assertDomainManager($principal, $handler->capability(), $businessDate);

        if (strlen($contents) > ImportFileParser::MAX_FILE_BYTES) {
            throw new ValidationException(['file' => ['导入文件不能超过 10 MB。']]);
        }

        $format = $this->formatOf($originalName);
        if ($format === null) {
            throw new ValidationException(['file' => ['仅支持 .xlsx 或 UTF-8 CSV 文件。']]);
        }

        // Parse before persisting the job so malformed archives fail closed.
        $parsed = $this->fileParser()->parse($contents, $format);
        $definition = $this->definition($handler);
        $this->validation->assertHeaders($parsed['headers'], $definition);

        $fileId = $this->files->store(
            contents: $contents,
            originalName: $originalName,
            mime: $format === 'xlsx'
                ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                : 'text/csv; charset=UTF-8',
            purpose: 'IMPORT_UPLOAD',
            ownerUserId: $principal->userId(),
            metadata: ['schema_version' => $handler->schemaVersion()],
        );

        return DB::transaction(function () use ($principal, $handler, $fileId, $originalName, $contents, $format, $businessDate, $mode): ImportJob {
            $job = ImportJob::query()->create([
                'type' => $handler->type(),
                'mode' => $mode,
                'schema_version' => $handler->schemaVersion(),
                'format' => $format,
                'status' => ImportJob::STATUS_UPLOADED,
                'original_name' => $originalName,
                'file_object_id' => $fileId,
                'file_hash' => hash('sha256', $contents),
                'file_size' => strlen($contents),
                'total_rows' => 0,
                'uploaded_by' => $principal->userId(),
                'expires_at' => $this->clock->now()->addHours(self::PREVIEW_TTL_HOURS),
            ]);

            $this->audit->record(
                actorUserId: $principal->userId(),
                action: 'platform.import.uploaded',
                aggregateType: 'import_job',
                aggregateId: (int) $job->id,
                after: [
                    'type' => $job->type,
                    'mode' => $job->mode,
                    'schema_version' => $job->schema_version,
                    'format' => $job->format,
                    'file_hash' => $job->file_hash,
                    'file_size' => $job->file_size,
                    'business_date' => $businessDate,
                ],
            );

            return $job;
        });
    }

    /**
     * Preview is zero-write for business tables. It persists only the Platform
     * job/row validation state and a hash-bound preview.
     */
    public function validate(AuthenticatedPrincipal $principal, int $jobId, string $businessDate): ImportJob
    {
        $job = $this->jobFor($principal, $jobId, $businessDate);
        $this->assertState($job, [ImportJob::STATUS_UPLOADED, ImportJob::STATUS_READY, ImportJob::STATUS_INVALID]);

        $handler = $this->handlers->get((string) $job->type);
        $this->authorization->assertDomainManager($principal, $handler->capability(), $businessDate);
        $definition = $this->definition($handler);
        $contents = $this->fileReader->contents((int) $job->file_object_id);

        if (! hash_equals((string) $job->file_hash, hash('sha256', $contents))) {
            throw new ConflictException('The uploaded file changed after it was accepted.', [
                'reason' => 'IMPORT_FILE_HASH_MISMATCH',
            ]);
        }

        $context = $this->context($principal, $job, $businessDate);
        $result = $this->validation->preview($job, $handler, $definition, $contents, $context);
        $entries = $result['entries'];

        DB::transaction(function () use ($job, $entries, $result, $principal): void {
            ImportRow::query()->where('job_id', (int) $job->id)->delete();

            foreach ($entries as $entry) {
                ImportRow::query()->create([
                    'job_id' => (int) $job->id,
                    'source_row' => (int) $entry['source_row'],
                    'external_key' => $entry['external_key'],
                    'raw_json' => $entry['raw'],
                    'normalized_json' => $entry['normalized'],
                    'preview_json' => $entry['preview'],
                    'validation_status' => $entry['error'] === null ? ImportRow::VALIDATION_VALID : ImportRow::VALIDATION_INVALID,
                    'action' => $entry['action'],
                    'error_code' => $entry['error_code'],
                    'error_field' => $entry['error_field'],
                    'error_message' => $entry['error'],
                    'retryable' => $entry['error'] !== null,
                ]);
            }

            $job->forceFill([
                'status' => $result['status'],
                'total_rows' => count($entries),
                'valid_rows' => $result['valid'],
                'invalid_rows' => $result['invalid'],
                'preview_hash' => $result['preview_hash'],
                'preview_json' => $result['preview'],
                'validated_by' => $principal->userId(),
                'validated_at' => $this->clock->now(),
            ])->save();

            $this->audit->record(
                actorUserId: $principal->userId(),
                action: 'platform.import.validated',
                aggregateType: 'import_job',
                aggregateId: (int) $job->id,
                after: [
                    'status' => $result['status'],
                    'total_rows' => count($entries),
                    'valid_rows' => $result['valid'],
                    'invalid_rows' => $result['invalid'],
                    'preview_hash' => $result['preview_hash'],
                ],
            );
        });

        return $job->refresh()->load('rows');
    }

    public function commit(AuthenticatedPrincipal $principal, int $jobId, string $businessDate, string $previewHash): ImportJob
    {
        $job = $this->jobFor($principal, $jobId, $businessDate);
        $this->assertState($job, [ImportJob::STATUS_READY]);
        $this->validation->assertPreviewCurrent($job, $previewHash);
        $this->validation->assertNotExpired($job, $this->clock);

        $handler = $this->handlers->get((string) $job->type);
        $this->authorization->assertDomainManager($principal, $handler->capability(), $businessDate);
        $context = $this->context($principal, $job, $businessDate);
        $rows = $this->validRows($job);
        $rows = $handler->orderForCommit($rows);

        $claimed = ImportJob::query()
            ->whereKey((int) $job->id)
            ->where('status', ImportJob::STATUS_READY)
            ->update([
                'status' => ImportJob::STATUS_RUNNING,
                'committed_by' => $principal->userId(),
            ]);

        if ($claimed !== 1) {
            throw new ConflictException('The import job is already being committed.', [
                'reason' => 'IMPORT_JOB_STATE_CONFLICT',
                'current_status' => (string) ImportJob::query()->whereKey((int) $job->id)->value('status'),
            ]);
        }

        $job->refresh();
        [$succeeded, $failed] = $this->executeRows($job, $handler, $context, $rows);

        $status = $failed === 0
            ? ImportJob::STATUS_SUCCEEDED
            : ($succeeded > 0 ? ImportJob::STATUS_PARTIAL : ImportJob::STATUS_FAILED);

        $job->forceFill([
            'status' => $status,
            'committed_rows' => $succeeded,
            'failed_rows' => $failed,
            'committed_at' => $this->clock->now(),
        ])->save();

        $this->audit->record(
            actorUserId: $principal->userId(),
            action: 'platform.import.committed',
            aggregateType: 'import_job',
            aggregateId: (int) $job->id,
            after: [
                'status' => $status,
                'committed_rows' => $succeeded,
                'failed_rows' => $failed,
                'preview_hash' => $job->preview_hash,
            ],
        );

        return $job->refresh()->load('rows');
    }

    public function retryFailed(AuthenticatedPrincipal $principal, int $jobId, string $businessDate, string $previewHash): ImportJob
    {
        $job = $this->jobFor($principal, $jobId, $businessDate);
        $this->assertState($job, [ImportJob::STATUS_PARTIAL, ImportJob::STATUS_FAILED]);
        $this->validation->assertPreviewCurrent($job, $previewHash);
        $this->validation->assertNotExpired($job, $this->clock);

        $handler = $this->handlers->get((string) $job->type);
        $this->authorization->assertDomainManager($principal, $handler->capability(), $businessDate);
        $context = $this->context($principal, $job, $businessDate);
        $rows = ImportRow::query()
            ->where('job_id', (int) $job->id)
            ->whereIn('result_status', [ImportRow::RESULT_FAILED, ImportRow::RESULT_SKIPPED])
            ->where('retryable', true)
            ->orderBy('source_row')
            ->get()
            ->map(static fn (ImportRow $row): array => [
                'source_row' => (int) $row->source_row,
                'normalized' => (array) $row->normalized_json,
                'error' => null,
            ])
            ->all();
        $rows = $handler->orderForCommit($rows);

        $claimed = ImportJob::query()
            ->whereKey((int) $job->id)
            ->whereIn('status', [ImportJob::STATUS_PARTIAL, ImportJob::STATUS_FAILED])
            ->update(['status' => ImportJob::STATUS_RUNNING]);

        if ($claimed !== 1) {
            throw new ConflictException('The import job is already being retried.', [
                'reason' => 'IMPORT_JOB_STATE_CONFLICT',
                'current_status' => (string) ImportJob::query()->whereKey((int) $job->id)->value('status'),
            ]);
        }

        $job->refresh();
        [$retried, $failed] = $this->executeRows($job, $handler, $context, $rows);
        $succeeded = (int) $job->committed_rows + $retried;

        $job->forceFill([
            'status' => $failed === 0 ? ImportJob::STATUS_SUCCEEDED : ImportJob::STATUS_PARTIAL,
            'committed_rows' => $succeeded,
            'failed_rows' => $failed,
        ])->save();

        $this->audit->record(
            actorUserId: $principal->userId(),
            action: 'platform.import.retried',
            aggregateType: 'import_job',
            aggregateId: (int) $job->id,
            after: ['committed_rows' => $succeeded, 'failed_rows' => $failed],
        );

        return $job->refresh()->load('rows');
    }

    public function show(AuthenticatedPrincipal $principal, int $jobId, string $businessDate): ImportJob
    {
        return $this->jobFor($principal, $jobId, $businessDate)->load('rows');
    }

    /**
     * @return list<ImportRow>
     */
    public function errors(AuthenticatedPrincipal $principal, int $jobId, string $businessDate): array
    {
        $job = $this->jobFor($principal, $jobId, $businessDate);

        return ImportRow::query()
            ->where('job_id', (int) $job->id)
            ->where(function ($query): void {
                $query->where('validation_status', ImportRow::VALIDATION_INVALID)
                    ->orWhere('result_status', ImportRow::RESULT_FAILED);
            })
            ->orderBy('source_row')
            ->get()
            ->all();
    }

    /**
     * @param  list<array{source_row:int, normalized:array<string, mixed>|null, error:string|null}>  $rows
     * @return array{0:int,1:int}
     */
    private function executeRows(
        ImportJob $job,
        ImportDomainHandler $handler,
        ImportContext $context,
        array $rows,
    ): array {
        $succeeded = 0;
        $failed = 0;

        foreach ($rows as $entry) {
            $row = ImportRow::query()
                ->where('job_id', (int) $job->id)
                ->where('source_row', (int) $entry['source_row'])
                ->first();

            if ($row === null || ! is_array($entry['normalized'])) {
                continue;
            }

            try {
                DB::transaction(function () use ($handler, $entry, $context, $row): void {
                    $result = $handler->commit($entry['normalized'], $context);
                    $row->forceFill([
                        'result_status' => ImportRow::RESULT_SUCCEEDED,
                        'entity_type' => (string) $result['entity_type'],
                        'entity_id' => $result['entity_id'] !== null ? (int) $result['entity_id'] : null,
                        'error_code' => null,
                        'error_field' => null,
                        'error_message' => null,
                        'retryable' => false,
                    ])->save();
                });
                $succeeded++;
            } catch (\Throwable $exception) {
                $row->forceFill([
                    'result_status' => ImportRow::RESULT_FAILED,
                    'error_code' => $this->errorCode($exception),
                    'error_field' => $this->errorField($exception),
                    'error_message' => $this->errorMessage($exception),
                    'retryable' => true,
                ])->save();
                $failed++;
            }
        }

        return [$succeeded, $failed];
    }

    /**
     * @return list<array{source_row:int, normalized:array<string, mixed>|null, error:string|null}>
     */
    private function validRows(ImportJob $job): array
    {
        return ImportRow::query()
            ->where('job_id', (int) $job->id)
            ->where('validation_status', ImportRow::VALIDATION_VALID)
            ->orderBy('source_row')
            ->get()
            ->map(static fn (ImportRow $row): array => [
                'source_row' => (int) $row->source_row,
                'normalized' => (array) $row->normalized_json,
                'error' => null,
            ])
            ->all();
    }

    private function jobFor(AuthenticatedPrincipal $principal, int $jobId, string $businessDate): ImportJob
    {
        $job = ImportJob::query()->whereKey($jobId)->first();

        if (! $job instanceof ImportJob) {
            throw new NotFoundException;
        }

        if ((int) $job->uploaded_by !== $principal->userId()
            && ! $this->authorization->canReadAnyJob($principal, $businessDate)) {
            throw new NotFoundException;
        }

        $handler = $this->handlers->get((string) $job->type);
        $this->authorization->assertDomainManager($principal, $handler->capability(), $businessDate);

        return $job;
    }

    private function definition(ImportDomainHandler $handler): ImportTemplateDefinition
    {
        return new ImportTemplateDefinition(
            type: $handler->type(),
            label: $handler->label(),
            schemaVersion: $handler->schemaVersion(),
            capability: $handler->capability(),
            columns: $handler->columns(),
        );
    }

    private function assertMode(string $mode): void
    {
        if (! in_array($mode, [ImportJob::MODE_CREATE, ImportJob::MODE_UPDATE], true)) {
            throw new ValidationException(
                ['mode' => ['导入模式必须是 create 或 update。']],
                'The import mode is invalid.',
                ['reason' => 'IMPORT_MODE_INVALID'],
            );
        }
    }

    private function context(AuthenticatedPrincipal $principal, ImportJob $job, string $businessDate): ImportContext
    {
        return new ImportContext(
            principal: $principal,
            jobId: (int) $job->id,
            businessDate: $businessDate,
            scopeHash: hash('sha256', json_encode([
                'actor' => $principal->userId(),
                'type' => $job->type,
                'schema' => $job->schema_version,
                'file' => $job->file_hash,
                'mode' => $job->mode,
            ], JSON_THROW_ON_ERROR)),
            mode: (string) $job->mode,
        );
    }

    /**
     * @param  list<string>  $states
     */
    private function assertState(ImportJob $job, array $states): void
    {
        if (! in_array((string) $job->status, $states, true)) {
            throw new ConflictException('The import job is not in a state that allows this action.', [
                'reason' => 'IMPORT_JOB_STATE_CONFLICT',
                'current_status' => (string) $job->status,
            ]);
        }
    }

    private function formatOf(string $name): ?string
    {
        $extension = strtolower((string) pathinfo($name, PATHINFO_EXTENSION));

        return in_array($extension, ['xlsx', 'csv'], true) ? $extension : null;
    }

    private function fileParser(): ImportFileParser
    {
        return app(ImportFileParser::class);
    }

    private function errorCode(\Throwable $exception): string
    {
        if ($exception instanceof \App\Modules\Platform\Contracts\ImportRowException) {
            return $exception->errorCode;
        }

        if ($exception instanceof ConflictException || $exception instanceof ValidationException) {
            $reason = $exception->details()['reason'] ?? null;

            return is_string($reason) && $reason !== '' ? $reason : 'DOMAIN_REJECTED';
        }

        return 'DOMAIN_ERROR';
    }

    private function errorField(\Throwable $exception): ?string
    {
        if ($exception instanceof \App\Modules\Platform\Contracts\ImportRowException) {
            return $exception->field;
        }

        if ($exception instanceof ValidationException) {
            $fields = (array) ($exception->details()['fields'] ?? []);

            return is_string(array_key_first($fields)) ? (string) array_key_first($fields) : null;
        }

        return null;
    }

    private function errorMessage(\Throwable $exception): string
    {
        if ($exception instanceof ValidationException) {
            $fields = (array) ($exception->details()['fields'] ?? []);
            $first = array_values($fields)[0] ?? null;

            if (is_array($first) && isset($first[0]) && is_string($first[0])) {
                return $first[0];
            }
        }

        return mb_substr($exception->getMessage(), 0, 1000);
    }
}
