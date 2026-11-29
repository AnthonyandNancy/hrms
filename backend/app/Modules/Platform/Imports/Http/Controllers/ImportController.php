<?php

declare(strict_types=1);

namespace App\Modules\Platform\Imports\Http\Controllers;

use App\Modules\Platform\Contracts\ImportAuthorization;
use App\Modules\Platform\Imports\Models\ImportJob;
use App\Modules\Platform\Imports\Models\ImportRow;
use App\Modules\Platform\Imports\Services\ImportJobService;
use App\Shared\ApiResponse;
use App\Shared\Authorization\PrincipalResolver;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Versioned import platform API. Generic job operations are guarded by the
 * job capability; the owning domain capability is rechecked inside the
 * service for template/upload/validate/commit/retry.
 */
final class ImportController
{
    public function __construct(
        private readonly ImportJobService $imports,
        private readonly ImportAuthorization $authorization,
        private readonly PrincipalResolver $principals,
        private readonly CompanyBusinessDate $businessDates,
    ) {}

    public function types(Request $request): JsonResponse
    {
        $principal = $this->principals->resolve();
        $businessDate = $this->businessDates->today()->value();
        $types = [];

        foreach ($this->imports->templates() as $template) {
            if (! $this->authorization->canManage($principal, $template->capability, $businessDate)) {
                continue;
            }

            $types[] = [
                'type' => $template->type,
                'label' => $template->label,
                'schema_version' => $template->schemaVersion,
                'capability' => $template->capability,
                'columns' => $template->columns,
            ];
        }

        return ApiResponse::ok(['items' => $types]);
    }

    public function index(Request $request): JsonResponse
    {
        $principal = $this->principals->resolve();
        $data = $request->validate([
            'page' => ['nullable', 'integer', 'min:1'],
            'page_size' => ['nullable', 'integer', 'min:1', 'max:100'],
            'type' => ['nullable', 'string', 'max:64'],
        ]);
        $page = max(1, (int) ($data['page'] ?? 1));
        $pageSize = max(1, min(100, (int) ($data['page_size'] ?? 20)));
        $businessDate = $this->businessDates->today()->value();
        $allowedTypes = [];

        foreach ($this->imports->templates() as $template) {
            if ($this->authorization->canManage($principal, $template->capability, $businessDate)) {
                $allowedTypes[] = $template->type;
            }
        }

        if (isset($data['type']) && (string) $data['type'] !== '') {
            $requested = (string) $data['type'];
            if (! in_array($requested, $allowedTypes, true)) {
                throw new AuthorizationException('Forbidden.');
            }
            $allowedTypes = [$requested];
        }

        if ($allowedTypes === []) {
            throw new AuthorizationException('Forbidden.');
        }

        $query = ImportJob::query()
            ->whereIn('type', $allowedTypes)
            ->orderByDesc('id');
        $total = (int) (clone $query)->count();
        $items = $query->forPage($page, $pageSize)->get()->map(fn (ImportJob $job): array => [
            'id' => (int) $job->id,
            'type' => (string) $job->type,
            'schema_version' => (string) $job->schema_version,
            'format' => (string) $job->format,
            'status' => (string) $job->status,
            'original_name' => (string) $job->original_name,
            'total_rows' => (int) $job->total_rows,
            'valid_rows' => (int) $job->valid_rows,
            'invalid_rows' => (int) $job->invalid_rows,
            'committed_rows' => (int) $job->committed_rows,
            'failed_rows' => (int) $job->failed_rows,
            'validated_at' => $this->iso($job->validated_at),
            'committed_at' => $this->iso($job->committed_at),
            'created_at' => $this->iso($job->created_at),
        ])->all();

        return ApiResponse::ok([
            'items' => $items,
            'page' => $page,
            'page_size' => $pageSize,
            'total' => $total,
        ]);
    }

    public function template(Request $request, string $type): Response
    {
        $principal = $this->principals->resolve();
        $businessDate = $this->businessDates->today()->value();
        $data = $request->validate([
            'format' => ['nullable', 'string', 'in:xlsx,csv'],
            'mode' => ['nullable', 'string'],
        ]);
        $format = strtolower((string) ($data['format'] ?? 'xlsx'));
        $mode = $this->requestedMode($data['mode'] ?? null);
        $template = $this->imports->template($type, $format, $mode);
        $this->authorization->assertDomainManager(
            $principal,
            $this->handlerCapability($type),
            $businessDate,
        );

        return response((string) $template['contents'], 200, [
            'Content-Type' => (string) $template['mime'],
            'Content-Disposition' => 'attachment; filename="'.$template['filename'].'"',
            'Cache-Control' => 'no-store, private',
            'X-Schema-Version' => (string) $template['schema_version'],
            'X-Import-Mode' => $mode,
        ]);
    }

    public function upload(Request $request): JsonResponse
    {
        $principal = $this->principals->resolve();
        $data = $request->validate([
            'type' => ['required', 'string', 'max:64'],
            'mode' => ['nullable', 'string'],
            'file' => ['required', 'file', 'max:10240'],
        ]);
        $mode = $this->requestedMode($data['mode'] ?? null);
        $file = $request->file('file');

        if ($file === null) {
            throw new ValidationException(['file' => ['请选择要导入的文件。']]);
        }

        $contents = $file->get();
        $job = $this->imports->upload(
            $principal,
            (string) $data['type'],
            (string) $file->getClientOriginalName(),
            is_string($contents) ? $contents : '',
            $this->businessDates->today()->value(),
            $mode,
        );

        return ApiResponse::created($this->jobPayload($job));
    }

    public function validate(Request $request, int $id): JsonResponse
    {
        $principal = $this->principals->resolve();
        $job = $this->imports->validate($principal, $id, $this->businessDates->today()->value());

        return ApiResponse::ok($this->jobPayload($job, includeRows: true));
    }

    public function commit(Request $request, int $id): JsonResponse
    {
        $principal = $this->principals->resolve();
        $data = $request->validate([
            'preview_hash' => ['required', 'string', 'size:64'],
        ]);
        $job = $this->imports->commit(
            $principal,
            $id,
            $this->businessDates->today()->value(),
            (string) $data['preview_hash'],
        );

        return ApiResponse::ok($this->jobPayload($job, includeRows: true));
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $principal = $this->principals->resolve();
        $job = $this->imports->show($principal, $id, $this->businessDates->today()->value());

        return ApiResponse::ok($this->jobPayload($job, includeRows: true));
    }

    public function errors(Request $request, int $id): JsonResponse
    {
        $principal = $this->principals->resolve();
        $rows = $this->imports->errors($principal, $id, $this->businessDates->today()->value());

        return ApiResponse::ok([
            'items' => array_map(fn (ImportRow $row): array => $this->rowPayload($row), $rows),
            'total' => count($rows),
        ]);
    }

    public function downloadErrors(Request $request, int $id): Response
    {
        $principal = $this->principals->resolve();
        $rows = $this->imports->errors($principal, $id, $this->businessDates->today()->value());
        $stream = fopen('php://temp', 'r+');

        if ($stream === false) {
            throw new \RuntimeException('Unable to build the import error file.');
        }

        fwrite($stream, "\xEF\xBB\xBF");
        fputcsv($stream, ['源行', '错误代码', '字段', '错误信息', '结果'], ',', '"', '');
        foreach ($rows as $row) {
            fputcsv($stream, [
                (int) $row->source_row,
                $this->safeCell((string) ($row->error_code ?? '')),
                $this->safeCell((string) ($row->error_field ?? '')),
                $this->safeCell((string) ($row->error_message ?? '')),
                $this->safeCell((string) ($row->result_status ?? $row->validation_status)),
            ], ',', '"', '');
        }

        rewind($stream);
        $contents = stream_get_contents($stream);
        fclose($stream);

        return response(is_string($contents) ? $contents : "\xEF\xBB\xBF", 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="import-'.$id.'-errors.csv"',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    public function retryFailed(Request $request, int $id): JsonResponse
    {
        $principal = $this->principals->resolve();
        $data = $request->validate([
            'preview_hash' => ['required', 'string', 'size:64'],
        ]);
        $job = $this->imports->retryFailed(
            $principal,
            $id,
            $this->businessDates->today()->value(),
            (string) $data['preview_hash'],
        );

        return ApiResponse::ok($this->jobPayload($job, includeRows: true));
    }

    /**
     * @return array<string, mixed>
     */
    private function jobPayload(ImportJob $job, bool $includeRows = false): array
    {
        $payload = [
            'id' => (int) $job->id,
            'type' => (string) $job->type,
            'mode' => (string) $job->mode,
            'schema_version' => (string) $job->schema_version,
            'format' => (string) $job->format,
            'status' => (string) $job->status,
            'original_name' => (string) $job->original_name,
            'file_hash' => (string) $job->file_hash,
            'file_size' => (int) $job->file_size,
            'total_rows' => (int) $job->total_rows,
            'valid_rows' => (int) $job->valid_rows,
            'invalid_rows' => (int) $job->invalid_rows,
            'committed_rows' => (int) $job->committed_rows,
            'failed_rows' => (int) $job->failed_rows,
            'preview_hash' => $job->preview_hash,
            'preview' => $job->preview_json,
            'expires_at' => $this->iso($job->expires_at),
            'validated_at' => $this->iso($job->validated_at),
            'committed_at' => $this->iso($job->committed_at),
            'created_at' => $this->iso($job->created_at),
            'updated_at' => $this->iso($job->updated_at),
        ];

        if ($includeRows) {
            $payload['rows'] = $job->rows->map(fn (ImportRow $row): array => $this->rowPayload($row))->all();
        }

        return $payload;
    }

    /**
     * @return array<string, mixed>
     */
    private function rowPayload(ImportRow $row): array
    {
        return [
            'source_row' => (int) $row->source_row,
            'external_key' => $row->external_key,
            'validation_status' => (string) $row->validation_status,
            'action' => $row->action,
            'error_code' => $row->error_code,
            'error_field' => $row->error_field,
            'error_message' => $row->error_message,
            'entity_type' => $row->entity_type,
            'entity_id' => $row->entity_id !== null ? (int) $row->entity_id : null,
            'result_status' => $row->result_status,
            'retryable' => (bool) $row->retryable,
            'preview' => $row->preview_json,
        ];
    }

    private function iso(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }

        if ($value instanceof \DateTimeInterface) {
            return \Carbon\CarbonImmutable::instance($value)->toIso8601ZuluString();
        }

        return is_string($value) && $value !== ''
            ? \Carbon\CarbonImmutable::parse($value)->toIso8601ZuluString()
            : null;
    }

    private function requestedMode(mixed $value): string
    {
        $mode = $value === null || $value === '' ? ImportJob::MODE_CREATE : (string) $value;

        if (! in_array($mode, [ImportJob::MODE_CREATE, ImportJob::MODE_UPDATE], true)) {
            throw new ValidationException(
                ['mode' => ['导入模式必须是 create 或 update。']],
                '请选择有效的导入模式（create 或 update）。',
                ['reason' => 'IMPORT_MODE_INVALID'],
            );
        }

        return $mode;
    }

    private function handlerCapability(string $type): string
    {
        foreach ($this->imports->templates() as $template) {
            if ($template->type === $type) {
                return $template->capability;
            }
        }

        throw new ConflictException('Unknown import type.', ['reason' => 'IMPORT_TYPE_UNKNOWN']);
    }

    private function safeCell(string $value): string
    {
        return preg_match('/^[=+\-@]/', $value) === 1 ? "'".$value : $value;
    }
}
