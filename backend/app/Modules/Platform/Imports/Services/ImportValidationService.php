<?php

declare(strict_types=1);

namespace App\Modules\Platform\Imports\Services;

use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportPreviewKeySanitizer;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Contracts\ImportUpdateIntent;
use App\Modules\Platform\Imports\Models\ImportJob;
use App\Modules\Platform\Imports\Support\ImportFileParser;
use App\Modules\Platform\Imports\Support\ImportTemplateDefinition;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\ValidationException;

/**
 * Pure preview/validation rules for one import job. It never writes business
 * data; ImportJobService owns the Platform row state transition.
 */
final class ImportValidationService
{
    public function __construct(private readonly ImportFileParser $parser) {}

    /**
     * @return array{
     *   entries:list<array<string, mixed>>,
     *   preview:array<string, mixed>,
     *   valid:int,
     *   invalid:int,
     *   status:string,
     *   preview_hash:string
     * }
     */
    public function preview(
        ImportJob $job,
        ImportDomainHandler $handler,
        ImportTemplateDefinition $definition,
        string $contents,
        \App\Modules\Platform\Contracts\ImportContext $context,
    ): array {
        $format = $this->formatOf((string) $job->original_name) ?? (string) $job->format;
        $parsed = $this->parser->parse($contents, $format);
        $this->assertHeaders($parsed['headers'], $definition);

        $headerToKey = $definition->headerToKey();
        $entries = [];

        foreach ($parsed['rows'] as $source) {
            $values = [];
            foreach ($source['values'] as $header => $value) {
                $key = $headerToKey[$header] ?? null;
                if ($key !== null) {
                    $values[$key] = $value;
                }
            }

            $externalKey = $handler instanceof ImportPreviewKeySanitizer
                ? $handler->previewExternalKey($values, $context)
                : $handler->externalKey($values);

            $base = [
                'source_row' => (int) $source['source_row'],
                'external_key' => $externalKey,
                'raw' => $source['values'],
                'normalized' => null,
                'action' => null,
                'preview' => null,
                'error_code' => null,
                'error_field' => null,
                'error' => null,
            ];

            try {
                $base['normalized'] = $handler->normalize($values, $context);
            } catch (ImportRowException $exception) {
                $base['error_code'] = $exception->errorCode;
                $base['error_field'] = $exception->field;
                $base['error'] = $exception->getMessage();
            }

            $entries[] = $base;
        }

        $batchErrors = $handler->validateBatch(array_map(static fn (array $entry): array => [
            'source_row' => (int) $entry['source_row'],
            'normalized' => $entry['normalized'],
            'error' => $entry['error'],
        ], $entries), $context);

        foreach ($entries as $index => $entry) {
            $sourceRow = (int) $entry['source_row'];
            if (! isset($batchErrors[$sourceRow])) {
                continue;
            }

            $entries[$index]['normalized'] = null;
            $entries[$index]['error_code'] = $context->mode === 'update'
                ? (string) ($batchErrors[$sourceRow]['code'] ?? 'BATCH_VALIDATION_FAILED')
                : 'BATCH_VALIDATION_FAILED';
            $entries[$index]['error_field'] = $batchErrors[$sourceRow]['field'];
            $entries[$index]['error'] = $batchErrors[$sourceRow]['message'];
        }

        $preview = [
            'mode' => $context->mode,
            'total' => count($entries),
            'new' => 0,
            'update' => 0,
            'skipped' => 0,
            'error' => count(array_filter($entries, static fn (array $entry): bool => $entry['error'] !== null)),
            'rows' => [],
        ];

        foreach ($entries as $index => $entry) {
            if ($entry['normalized'] !== null) {
                try {
                    $classification = $handler->classify($entry['normalized'], $context);
                    $action = (string) $classification['action'];
                    $entries[$index]['action'] = $action;
                    $entries[$index]['preview'] = $classification;
                    $preview[$action] = (int) ($preview[$action] ?? 0) + 1;
                } catch (ImportRowException $exception) {
                    $entries[$index]['normalized'] = null;
                    $entries[$index]['error_code'] = $exception->errorCode;
                    $entries[$index]['error_field'] = $exception->field;
                    $entries[$index]['error'] = $exception->getMessage();
                    $preview['error']++;
                }
            }

            // Classification above updates the entries array, not this
            // foreach value copy. Re-read the row so the persisted job-level
            // preview carries the same sanitized summary as the row record.
            $entry = $entries[$index];

            /** @var array<string, mixed>|null $rowPreview */
            $rowPreview = $entry['preview'];
            $summary = is_array($rowPreview['summary'] ?? null) ? $rowPreview['summary'] : [];

            $preview['rows'][] = [
                'source_row' => (int) $entry['source_row'],
                'external_key' => $entry['external_key'],
                'status' => $entry['error'] === null ? 'VALID' : 'INVALID',
                'action' => $entry['action'],
                'error_code' => $entry['error_code'],
                'field' => $entry['error_field'],
                'message' => $entry['error'],
                'old' => $summary['old'] ?? null,
                'new' => $summary['new'] ?? null,
                'conflicts' => is_array($rowPreview['conflicts'] ?? null) ? $rowPreview['conflicts'] : [],
            ];
        }

        $clearRows = [];
        if ($context->mode === 'update') {
            foreach ($entries as $entry) {
                $normalized = $entry['normalized'];

                if (is_array($normalized) && $this->containsClearIntent($normalized)) {
                    $clearRows[] = (int) $entry['source_row'];
                }
            }
        }

        sort($clearRows, SORT_NUMERIC);
        $preview['clear_rows'] = $clearRows;
        $preview['requires_clear_confirmation'] = $clearRows !== [];

        $valid = count(array_filter($entries, static fn (array $entry): bool => $entry['error'] === null));
        $invalid = count($entries) - $valid;
        $status = $invalid === 0 && $valid > 0 ? ImportJob::STATUS_READY : ImportJob::STATUS_INVALID;
        $previewHash = hash('sha256', json_encode([
            'schema_version' => $handler->schemaVersion(),
            'file_hash' => $job->file_hash,
            'scope_hash' => $context->scopeHash,
            'mode' => $context->mode,
            'rows' => $preview['rows'],
        ], JSON_THROW_ON_ERROR));

        return [
            'entries' => $entries,
            'preview' => $preview,
            'valid' => $valid,
            'invalid' => $invalid,
            'status' => $status,
            'preview_hash' => $previewHash,
        ];
    }

    /**
     * @param  list<string>  $headers
     */
    public function assertHeaders(array $headers, ImportTemplateDefinition $definition): void
    {
        $allowed = $definition->headers();
        $unknown = array_values(array_diff($headers, $allowed));

        if ($unknown !== []) {
            throw new ValidationException(['file' => ['导入文件包含未知表头：'.implode('、', $unknown).'。']]);
        }

        foreach ($definition->columns as $column) {
            if ($column['required'] && ! in_array((string) $column['header'], $headers, true)) {
                throw new ValidationException(['file' => ['导入文件缺少必需表头：'.$column['header'].'。']]);
            }
        }
    }

    public function assertPreviewCurrent(ImportJob $job, string $previewHash): void
    {
        if ($previewHash === '' || ! is_string($job->preview_hash) || ! hash_equals((string) $job->preview_hash, $previewHash)) {
            throw new ConflictException('The preview is stale or does not belong to this job.', [
                'reason' => 'IMPORT_PREVIEW_STALE',
            ]);
        }
    }

    public function assertNotExpired(ImportJob $job, \App\Shared\Time\Clock $clock): void
    {
        $expires = $job->expires_at;

        if ($expires !== null) {
            $instant = $expires instanceof \DateTimeInterface
                ? \Carbon\CarbonImmutable::instance($expires)
                : \Carbon\CarbonImmutable::parse((string) $expires);

            if (! $instant->greaterThan($clock->now())) {
                throw new ConflictException('The import preview has expired; upload and validate the file again.', [
                    'reason' => 'IMPORT_PREVIEW_EXPIRED',
                ]);
            }
        }
    }

    /**
     * Explicit clear markers are resolved to ImportUpdateIntent value objects
     * during normalization; persisted/hydrated normalized rows can carry the
     * same shape as arrays. Search the row recursively so domain handlers keep
     * ownership of their own normalized structure.
     *
     * @param  array<string, mixed>  $normalized
     */
    private function containsClearIntent(array $normalized): bool
    {
        foreach ($normalized as $value) {
            if ($value instanceof ImportUpdateIntent && $value->kind === 'clear') {
                return true;
            }

            if (is_array($value) && (($value['kind'] ?? null) === 'clear' || $this->containsClearIntent($value))) {
                return true;
            }
        }

        return false;
    }

    private function formatOf(string $name): ?string
    {
        $extension = strtolower((string) pathinfo($name, PATHINFO_EXTENSION));

        return in_array($extension, ['xlsx', 'csv'], true) ? $extension : null;
    }
}
