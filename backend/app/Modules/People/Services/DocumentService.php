<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\Document;
use App\Modules\People\Models\Employment;
use App\Modules\Platform\Contracts\FileObjectReader;
use App\Modules\Platform\Contracts\PrivateFileStore;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\PrincipalResolver;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Files\FileMetadataReader;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Projections\ProjectionResult;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\URL;

/**
 * Employee documents (K3).
 *
 * The `documents` row is metadata; bytes live behind Platform's PrivateFileStore
 * contract. This service therefore never touches `file_objects` directly:
 *  - openBytes() stores bytes through Platform and records the metadata row;
 *  - listing() returns a ProjectionResult so the page gets the standard
 *    envelope and a stable source hash;
 *  - signedDownloadUrl() mints a short-lived, capability-guarded URL;
 *  - delete() refuses while a legal hold applies.
 */
final class DocumentService
{
    /** Signed download links are deliberately short-lived. */
    private const SIGNED_URL_TTL_MINUTES = 5;

    public function __construct(
        private readonly AuditRecorder $audit,
        private readonly FileMetadataReader $files,
        private readonly PrivateFileStore $store,
        private readonly FileObjectReader $reader,
        private readonly Clock $clock,
        private readonly Authorizer $authorizer,
        private readonly PrincipalResolver $principals,
        private readonly CompanyBusinessDate $businessDates,
    ) {}

    public function assertEmploymentAccess(int $employmentId, string $capability): void
    {
        $principal = $this->principals->resolve();
        $today = $this->businessDates->today()->value();
        $authorizationDate = $this->clock->now()->utc()->toDateString();
        $employment = Employment::query()->select('employments.*')->selectSub(
            Assignment::query()->select('org_unit_id')
                ->whereColumn('employment_id', 'employments.id')
                ->where('valid_from', '<=', $today)
                ->where('valid_to', '>', $today)
                ->orderByDesc('is_primary')->orderBy('id')->limit(1),
            'org_unit_id',
        );
        $query = Employment::query()->fromSub($employment, 'employments')->whereKey($employmentId);
        foreach (array_unique(['people.employee.read', $capability]) as $required) {
            $this->authorizer->constrain($query, $principal, $required, $authorizationDate);
        }

        if (! $query->exists()) {
            throw new NotFoundOrForbiddenException;
        }
    }

    public function assertDocumentAccess(Document $document, string $capability): void
    {
        if ($document->owner_type !== 'EMPLOYMENT') {
            throw new NotFoundOrForbiddenException;
        }

        $this->assertEmploymentAccess((int) $document->owner_id, $capability);
    }

    /**
     * @param  array<string, mixed>  $input
     */
    public function open(int $employmentId, array $input, ?int $actorUserId): Document
    {
        return DB::transaction(function () use ($employmentId, $input, $actorUserId): Document {
            if (! Employment::query()->whereKey($employmentId)->exists()) {
                throw new NotFoundOrForbiddenException;
            }

            $file = $this->files->metadata((int) $input['file_object_id']);

            if ($file === null) {
                throw new ValidationException(['file_object_id' => ['The file object does not exist.']]);
            }

            return $this->persist($employmentId, $input, $actorUserId, (int) $file->id, (string) $file->sha256);
        });
    }

    /**
     * Store raw bytes through Platform and record the document metadata row.
     *
     * @param  array<string, mixed>  $input
     */
    public function openBytes(
        int $employmentId,
        array $input,
        string $contents,
        string $originalName,
        string $mime,
        ?int $actorUserId,
    ): Document {
        if ($contents === '') {
            throw new ValidationException(['file' => ['The uploaded file is empty.']]);
        }

        if (! Employment::query()->whereKey($employmentId)->exists()) {
            throw new NotFoundOrForbiddenException;
        }

        $fileObjectId = $this->stageBytes($contents, $originalName, $mime, $actorUserId, (string) ($input['category'] ?? 'OTHER'));

        try {
            return DB::transaction(fn (): Document => $this->persist(
                $employmentId,
                $input,
                $actorUserId,
                $fileObjectId,
                hash('sha256', $contents),
            ));
        } catch (\Throwable $exception) {
            $this->store->delete($fileObjectId);

            throw $exception;
        }
    }

    public function stageBytes(string $contents, string $originalName, string $mime, ?int $actorUserId, string $category): int
    {
        if ($contents === '') {
            throw new ValidationException(['file' => ['The uploaded file is empty.']]);
        }

        return $this->store->store(
            contents: $contents,
            originalName: $originalName,
            mime: $mime,
            purpose: 'EMPLOYEE_DOCUMENT',
            ownerUserId: $actorUserId,
            metadata: ['category' => $category],
        );
    }

    public function discardStagedBytes(int $fileObjectId): void
    {
        $this->store->delete($fileObjectId);
    }

    /**
     * @param  array<string, mixed>  $input
     */
    private function persist(
        int $employmentId,
        array $input,
        ?int $actorUserId,
        int $fileObjectId,
        string $sha256,
    ): Document {
        $version = (int) Document::query()
            ->where('owner_type', 'EMPLOYMENT')
            ->where('owner_id', $employmentId)
            ->where('category', (string) $input['category'])
            ->max('version') + 1;

        $document = Document::query()->create([
            'owner_type' => 'EMPLOYMENT',
            'owner_id' => $employmentId,
            'category' => (string) $input['category'],
            'file_object_id' => $fileObjectId,
            'version' => $version,
            'signed_at' => $input['signed_at'] ?? null,
            'sha256' => $sha256,
            'expires_at' => $input['expires_at'] ?? null,
            'retention_class' => (string) $input['retention_class'],
            'legal_hold' => (bool) ($input['legal_hold'] ?? false),
        ]);

        $this->audit->record(
            actorUserId: $actorUserId,
            action: 'people.document.attached',
            aggregateType: 'employment',
            aggregateId: $employmentId,
            after: ['document_id' => (int) $document->id, 'category' => (string) $document->category, 'version' => $version],
        );

        return $document;
    }

    /**
     * List documents for one employment as a standard projection.
     */
    public function listing(int $employmentId, int $page, int $pageSize): ProjectionResult
    {
        $query = Document::query()
            ->where('owner_type', 'EMPLOYMENT')
            ->where('owner_id', $employmentId)
            ->orderByDesc('id');

        $total = (int) $query->clone()->count();

        $rows = $query
            ->forPage($page, $pageSize)
            ->get()
            ->map(fn (Document $document): array => $this->payload($document))
            ->all();

        return new ProjectionResult(
            items: $rows,
            page: $page,
            pageSize: $pageSize,
            total: $total,
            asOf: $this->clock->now()->toDateString(),
            freshness: ProjectionResult::FRESHNESS_LIVE,
            sourceHash: hash('sha256', json_encode($rows, JSON_THROW_ON_ERROR)),
            partial: false,
            partialReason: null,
            drilldown: null,
        );
    }

    public function findForDownload(int $documentId): ?Document
    {
        return Document::query()
            ->whereKey($documentId)
            ->first();
    }

    /**
     * Mint a short-lived URL bound to the document id. Delivery still requires
     * an authenticated session and current employee/document authority.
     */
    public function signedDownloadUrl(Document $document, ?int $actorUserId = null): string
    {
        // Sign against the wall clock the `signed` middleware validates with,
        // not the business clock: a frozen business clock would mint URLs that
        // are already expired relative to the request validator.
        $url = URL::temporarySignedRoute(
            'documents.content',
            CarbonImmutable::now('UTC')->addMinutes(self::SIGNED_URL_TTL_MINUTES),
            ['document_id' => (int) $document->id],
        );

        $this->audit->record(
            actorUserId: $actorUserId,
            action: 'people.document.download_signed',
            aggregateType: 'document',
            aggregateId: (int) $document->id,
            after: ['expires_in_minutes' => self::SIGNED_URL_TTL_MINUTES],
        );

        return $url;
    }

    /**
     * @return array{contents: string, mime: string, original_name: string}|null
     */
    public function download(Document $document): ?array
    {
        $file = $this->files->metadata((int) $document->getAttribute('file_object_id'));

        if ($file === null) {
            return null;
        }

        return [
            'contents' => $this->reader->contents((int) $file->id),
            'mime' => $file->mime,
            'original_name' => $file->originalName,
        ];
    }

    public function contents(Document $document): string
    {
        return $this->reader->contents((int) $document->getAttribute('file_object_id'));
    }

    public function delete(Document $document, ?int $actorUserId): void
    {
        if ((bool) $document->legal_hold) {
            throw new ConflictException(
                'This document is under legal hold and cannot be deleted.',
                ['reason' => 'DOCUMENT_UNDER_LEGAL_HOLD'],
            );
        }

        DB::transaction(function () use ($document, $actorUserId): void {
            $fileObjectId = (int) $document->getAttribute('file_object_id');

            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'people.document.deleted',
                aggregateType: 'document',
                aggregateId: (int) $document->id,
                before: ['category' => (string) $document->category, 'version' => (int) $document->version],
            );

            $document->delete();
            $this->store->delete($fileObjectId);
        });
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(Document $document): array
    {
        $file = $this->files->metadata((int) $document->getAttribute('file_object_id'));

        if ($file === null) {
            throw new NotFoundOrForbiddenException;
        }

        return [
            'id' => (int) $document->id,
            'employment_id' => (int) $document->owner_id,
            'category' => (string) $document->category,
            'version' => (int) $document->version,
            'original_name' => $file->originalName,
            'mime' => $file->mime,
            'size_bytes' => $file->sizeBytes,
            'sha256' => (string) $document->getAttribute('sha256'),
            'signed_at' => $document->getAttribute('signed_at') !== null
                ? CarbonImmutable::parse((string) $document->getAttribute('signed_at'))->toIso8601ZuluString()
                : null,
            'expires_at' => $document->getAttribute('expires_at'),
            'retention_class' => (string) $document->retention_class,
            'legal_hold' => (bool) $document->legal_hold,
            'created_at' => $document->created_at?->toIso8601ZuluString(),
        ];
    }
}
