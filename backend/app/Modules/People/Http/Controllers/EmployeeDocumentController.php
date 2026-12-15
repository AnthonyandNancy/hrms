<?php

declare(strict_types=1);

namespace App\Modules\People\Http\Controllers;

use App\Modules\People\Models\Document;
use App\Modules\People\Services\DocumentService;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\PrincipalResolver;
use App\Shared\Commands\CommandDefinition;
use App\Shared\Commands\CommandRunner;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Projections\ProjectionResponder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\HeaderUtils;

/**
 * Route middleware checks capabilities; People additionally checks the current
 * employee object scope before exposing metadata, bytes or command results.
 */
final class EmployeeDocumentController
{
    public function __construct(
        private readonly CommandRunner $commands,
        private readonly ProjectionResponder $projections,
        private readonly DocumentService $documents,
        private readonly PrincipalResolver $principals,
    ) {}

    public function index(Request $request, int $employmentId): JsonResponse
    {
        $this->documents->assertEmploymentAccess($employmentId, 'people.document.read');
        $data = $request->validate([
            'page' => ['sometimes', 'integer', 'min:1'],
            'page_size' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);

        $result = $this->documents->listing(
            employmentId: $employmentId,
            page: (int) ($data['page'] ?? 1),
            pageSize: (int) ($data['page_size'] ?? 20),
        );

        return $this->projections->ok($result, ['employment_id' => $employmentId]);
    }

    public function store(Request $request, int $employmentId): JsonResponse
    {
        $this->documents->assertEmploymentAccess($employmentId, 'people.document.read');
        $actor = $this->principals->resolve();

        $data = $request->validate([
            'category' => ['required', Rule::in(Document::CATEGORIES)],
            'retention_class' => ['required', 'string', 'max:32'],
            'signed_at' => ['nullable', 'date'],
            'expires_at' => ['nullable', 'date'],
            'legal_hold' => ['nullable', 'boolean'],
            'file' => ['required', 'file', 'max:20480'],
        ]);

        $upload = $request->file('file');
        $contents = (string) file_get_contents((string) $upload->getRealPath());

        $definition = new CommandDefinition(
            name: 'people.document.open',
            capability: 'people.document.read',
            anchor: AnchorType::COMPANY,
            idempotent: true,
            invariants: [],
            effect: null,
            auditAction: 'people.document.attached',
        );

        $fileObjectId = $this->documents->stageBytes(
            $contents,
            (string) $upload->getClientOriginalName(),
            (string) ($upload->getClientMimeType() ?? 'application/octet-stream'),
            $actor->userId(),
            $data['category'],
        );
        $retained = false;
        try {
            $result = $this->commands->run(
                definition: $definition,
                // The idempotency ledger hashes the payload as JSON, so the raw
                // upload cannot be part of it. A content hash plus the metadata is
                // the stable identity of this command.
                payload: [
                    'employment_id' => $employmentId,
                    'category' => $data['category'],
                    'retention_class' => $data['retention_class'],
                    'signed_at' => $data['signed_at'] ?? null,
                    'expires_at' => $data['expires_at'] ?? null,
                    'legal_hold' => (bool) ($data['legal_hold'] ?? false),
                    'content_sha256' => hash('sha256', $contents),
                    'size_bytes' => strlen($contents),
                ],
                operation: function () use ($employmentId, $data, $fileObjectId, $actor): array {
                    $this->documents->assertEmploymentAccess($employmentId, 'people.document.read');
                    $document = $this->documents->open(
                        employmentId: $employmentId,
                        input: [...$data, 'file_object_id' => $fileObjectId],
                        actorUserId: $actor->userId(),
                    );

                    return [
                        'http_status' => 201,
                        'body' => ['id' => (int) $document->id, 'version' => (int) $document->version],
                        'resource_type' => 'document',
                        'resource_id' => (string) $document->id,
                    ];
                },
                idempotencyKey: (string) $request->header('Idempotency-Key', ''),
            );

            $retained = ! $result->replayed;
        } finally {
            if (! $retained) {
                $this->documents->discardStagedBytes($fileObjectId);
            }
        }

        $response = ApiResponse::created($result->body);

        if ($result->replayed) {
            $response->headers->set('Idempotency-Replayed', 'true');
        }

        return $response;
    }

    public function signedDownload(Request $request, int $documentId): JsonResponse
    {
        $actor = $this->principals->resolve();
        $document = $this->documents->findForDownload($documentId);

        if ($document === null) {
            throw new NotFoundOrForbiddenException;
        }

        $this->documents->assertDocumentAccess($document, 'people.document.download');

        return ApiResponse::ok([
            'document_id' => (int) $document->id,
            'url' => $this->documents->signedDownloadUrl($document, $actor->userId()),
            'expires_in_minutes' => 5,
        ]);
    }

    /**
     * A valid signature only binds the URL to a document. Session, capability
     * and current employee object authorization are still required.
     */
    public function content(Request $request, int $documentId): Response
    {
        $document = $this->documents->findForDownload($documentId);

        if ($document === null) {
            throw new NotFoundOrForbiddenException;
        }

        $this->documents->assertDocumentAccess($document, 'people.document.download');

        $download = $this->documents->download($document);

        if ($download === null) {
            throw new NotFoundOrForbiddenException;
        }

        $filename = preg_replace('/[\\x00-\\x1F\\x7F]/u', '', (string) $download['original_name']) ?? '';
        $filename = basename(str_replace('\\', '/', $filename));
        $filename = trim($filename);

        if ($filename === '') {
            $filename = 'document-'.$documentId;
        }

        $asciiFallback = preg_replace('/[^\\x20-\\x7E]/', '_', $filename) ?? 'document-'.$documentId;
        $asciiFallback = str_replace(['%', '/', '\\'], '_', $asciiFallback);
        $asciiFallback = trim($asciiFallback, " .\t\n\r\0\x0B");

        if ($asciiFallback === '') {
            $asciiFallback = 'document-'.$documentId;
        }

        return response($download['contents'], 200, [
            'Content-Type' => $download['mime'],
            'Content-Disposition' => HeaderUtils::makeDisposition('attachment', $filename, $asciiFallback),
        ]);
    }

    public function destroy(Request $request, int $documentId): JsonResponse
    {
        $actor = $this->principals->resolve();
        $document = $this->documents->findForDownload($documentId);

        if ($document !== null) {
            $this->documents->assertDocumentAccess($document, 'people.employee.manage');
        }

        $definition = new CommandDefinition(
            name: 'people.document.delete',
            capability: 'people.employee.manage',
            anchor: AnchorType::COMPANY,
            idempotent: true,
            invariants: [],
            effect: null,
            auditAction: 'people.document.deleted',
        );

        $result = $this->commands->run(
            definition: $definition,
            payload: ['document_id' => $documentId],
            operation: function () use ($documentId, $actor): array {
                $document = $this->documents->findForDownload($documentId);
                if ($document === null) {
                    throw new NotFoundOrForbiddenException;
                }
                $this->documents->assertDocumentAccess($document, 'people.employee.manage');
                $this->documents->delete($document, $actor->userId());

                return ['http_status' => 200, 'body' => ['deleted' => true, '_owner_employment_id' => (int) $document->owner_id], 'resource_type' => 'document', 'resource_id' => (string) $document->id];
            },
            idempotencyKey: (string) $request->header('Idempotency-Key', ''),
        );

        $ownerEmploymentId = $result->body['_owner_employment_id'] ?? null;
        if (! is_int($ownerEmploymentId) || $ownerEmploymentId <= 0) {
            throw new NotFoundOrForbiddenException;
        }
        $this->documents->assertEmploymentAccess($ownerEmploymentId, 'people.employee.manage');
        $body = $result->body;
        unset($body['_owner_employment_id']);
        $response = ApiResponse::ok($body);

        if ($result->replayed) {
            $response->headers->set('Idempotency-Replayed', 'true');
        }

        return $response;
    }
}
