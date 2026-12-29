<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\Document;
use App\Modules\People\Models\Employment;
use App\Modules\People\Services\DocumentService;
use App\Modules\Platform\Contracts\FileObjectReader;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Files\FileMetadata;
use App\Shared\Files\FileMetadataReader;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\PeopleTestCase;

/**
 * K3 — employee document list, signed download and deletion.
 *
 * The document row is metadata only: bytes live in Platform's private store and
 * are referenced by a file-object id. These tests prove the full round trip and
 * the two safety rules that make deletion safe: a held document is never
 * removed, and a download only reveals bytes through a short-lived signed URL.
 */
final class EmployeeDocumentTest extends PeopleTestCase
{
    private function employment(string $employeeNo = 'DOC-0001'): Employment
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('DOC-ORG-'.$employeeNo);
        $employment = $scenario->employment($scenario->person(), $employeeNo);
        $scenario->assignment($employment, $org);

        return $employment;
    }

    public function test_document_round_trip_from_upload_through_signed_download(): void
    {
        $employment = $this->employment();
        $bytes = "%PDF-1.4 synthetic contract body\n";

        $created = $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_7Y',
            'file' => $this->fakeUpload('contract.pdf', $bytes),
        ], ['Idempotency-Key' => 'doc-upload-1'])->assertCreated();

        $documentId = (int) $created->json('data.id');
        $this->assertGreaterThan(0, $documentId);

        $list = $this->getJson("/v1/employments/{$employment->id}/document-files")
            ->assertOk()
            ->json('data');

        $this->assertSame(1, $list['total']);
        $this->assertSame('CONTRACT', $list['items'][0]['category']);
        $this->assertSame('contract.pdf', $list['items'][0]['original_name']);
        $this->assertArrayHasKey('source_hash', $list);
        $this->assertSame('LIVE', $list['freshness']);

        // The signed URL is the only way to obtain bytes, and the content route
        // additionally requires the download capability.
        $signed = $this->getJson("/v1/documents/{$documentId}/signed-download")
            ->assertOk()
            ->json('data');

        $download = $this->get($signed['url'])->assertOk();
        $this->assertSame($bytes, $download->getContent());

        // Without a valid signature the same bytes are unreachable.
        $this->getJson("/v1/documents/{$documentId}/content")->assertForbidden();
    }

    public function test_download_uses_platform_metadata_for_mime_and_safe_utf8_filename(): void
    {
        $employment = $this->employment('DOC-METADATA');
        $bytes = 'metadata-backed bytes';

        $documentId = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('upload.pdf', $bytes),
        ], ['Idempotency-Key' => 'doc-metadata'])->assertCreated()->json('data.id');

        $this->assertSame(hash('sha256', $bytes), (string) Document::query()->whereKey($documentId)->value('sha256'));
        $fileObjectId = (int) Document::query()->whereKey($documentId)->value('file_object_id');
        $this->app->instance(FileMetadataReader::class, new class($fileObjectId) implements FileMetadataReader
        {
            public function __construct(private readonly int $fileObjectId) {}

            public function metadata(int $fileObjectId): ?FileMetadata
            {
                if ($fileObjectId !== $this->fileObjectId) {
                    return null;
                }

                return new FileMetadata(
                    id: $fileObjectId,
                    sha256: hash('sha256', 'metadata-backed bytes'),
                    mime: 'application/x-employee-document',
                    sizeBytes: strlen('metadata-backed bytes'),
                    retentionClass: 'GENERAL_2Y',
                    legalHold: false,
                    originalName: "合同/版本\\版本\"签署\".pdf\r\n\u{0001}",
                );
            }
        });

        $url = $this->getJson("/v1/documents/{$documentId}/signed-download")
            ->assertOk()
            ->json('data.url');

        $download = $this->get($url)->assertOk();
        $this->assertSame($bytes, $download->getContent());
        $this->assertSame('application/x-employee-document', $download->headers->get('Content-Type'));
        $disposition = (string) $download->headers->get('Content-Disposition');
        $this->assertStringStartsWith('attachment; ', $disposition);
        preg_match('/filename\\*=utf-8\'\'([^;]+)/', $disposition, $matches);
        $this->assertSame('版本"签署".pdf', rawurldecode($matches[1] ?? ''));
        $this->assertStringContainsString('filename="', $disposition);
        $this->assertStringNotContainsString('/', $disposition);
        $this->assertStringNotContainsString('\\\\', $disposition);
        $this->assertStringNotContainsString("\r", $disposition);
        $this->assertStringNotContainsString("\n", $disposition);
        $this->assertStringNotContainsString('%01', $disposition);
    }

    public function test_download_returns_not_found_when_platform_metadata_is_missing(): void
    {
        $employment = $this->employment('DOC-METADATA-MISSING');
        $documentId = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('missing.pdf', 'metadata missing bytes'),
        ], ['Idempotency-Key' => 'doc-metadata-missing'])->assertCreated()->json('data.id');

        $url = $this->getJson("/v1/documents/{$documentId}/signed-download")
            ->assertOk()
            ->json('data.url');
        $this->app->instance(FileMetadataReader::class, new class implements FileMetadataReader
        {
            public function metadata(int $fileObjectId): ?FileMetadata
            {
                return null;
            }
        });

        $this->get($url)->assertNotFound();
    }

    public function test_expired_signed_document_url_remains_denied(): void
    {
        $employment = $this->employment('DOC-EXPIRED');
        $documentId = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('expired.pdf', 'expired bytes'),
        ], ['Idempotency-Key' => 'doc-expired'])->assertCreated()->json('data.id');

        $expired = URL::temporarySignedRoute('documents.content', now()->subMinute(), ['document_id' => $documentId]);

        $this->get($expired)->assertForbidden();
    }

    public function test_a_document_under_legal_hold_cannot_be_deleted(): void
    {
        $employment = $this->employment();

        $documentId = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'ID',
            'retention_class' => 'IDENTITY_10Y',
            'legal_hold' => '1',
            'file' => $this->fakeUpload('id.pdf', 'synthetic id'),
        ], ['Idempotency-Key' => 'doc-upload-held'])->assertCreated()->json('data.id');

        $this->deleteJson("/v1/documents/{$documentId}", [], ['Idempotency-Key' => 'doc-delete-held'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'DOCUMENT_UNDER_LEGAL_HOLD');

        $this->assertDatabaseHas('documents', ['id' => $documentId]);
    }

    public function test_a_released_document_can_be_deleted_and_its_file_object_is_removed(): void
    {
        $employment = $this->employment();

        $documentId = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('note.pdf', 'synthetic note'),
        ], ['Idempotency-Key' => 'doc-upload-free'])->assertCreated()->json('data.id');

        $fileObjectId = (int) Document::query()->whereKey($documentId)->value('file_object_id');

        $this->deleteJson("/v1/documents/{$documentId}", [], ['Idempotency-Key' => 'doc-delete-free'])
            ->assertOk();

        $this->assertDatabaseMissing('documents', ['id' => $documentId]);
        $this->assertFalse(app(FileObjectReader::class)->exists($fileObjectId));
    }

    public function test_documents_are_employment_scoped(): void
    {
        $employment = $this->employment('DOC-0002');
        $other = $this->employment('DOC-0003');

        $documentId = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('a.pdf', 'a'),
        ], ['Idempotency-Key' => 'doc-scope-1'])->assertCreated()->json('data.id');

        $this->assertSame(0, $this->getJson("/v1/employments/{$other->id}/document-files")->assertOk()->json('data.total'));

        $this->getJson("/v1/documents/{$documentId}/signed-download")->assertOk();
    }

    /** @return iterable<string, array{string, string}> */
    public static function objectScopeOperations(): iterable
    {
        foreach (['MANAGED', 'ORG_UNIT'] as $scope) {
            foreach (['list', 'upload', 'sign', 'content', 'delete'] as $operation) {
                yield $scope.' '.$operation => [$scope, $operation];
            }
        }
    }

    #[DataProvider('objectScopeOperations')]
    public function test_current_object_scope_denies_every_cross_scope_document_operation(string $scope, string $operation): void
    {
        [$allowed, $outside] = $this->scopedDocuments($scope);
        $this->getJson("/v1/employments/{$allowed->id}/document-files")->assertOk();
        $document = app(DocumentService::class)->openBytes(
            (int) $outside->id,
            ['category' => 'OTHER', 'retention_class' => 'GENERAL_2Y'],
            'synthetic outside bytes', 'outside.pdf', 'application/pdf', 10,
        );
        $signedUrl = URL::temporarySignedRoute('documents.content', now()->addMinutes(5), ['document_id' => $document->id]);

        $response = match ($operation) {
            'list' => $this->getJson("/v1/employments/{$outside->id}/document-files"),
            'upload' => $this->postMultipart("/v1/employments/{$outside->id}/document-files", [
                'category' => 'OTHER',
                'retention_class' => 'GENERAL_2Y',
                'file' => $this->fakeUpload('denied.pdf', 'synthetic denied upload'),
            ], ['Idempotency-Key' => 'denied-upload-'.$scope]),
            'sign' => $this->getJson("/v1/documents/{$document->id}/signed-download"),
            'content' => $this->getJson($signedUrl),
            'delete' => $this->deleteJson("/v1/documents/{$document->id}", [], ['Idempotency-Key' => 'denied-delete-'.$scope]),
            default => throw new \LogicException('Unknown document operation.'),
        };

        $response->assertNotFound();
        $this->assertStringNotContainsString('synthetic outside bytes', $response->getContent());
        $this->assertDatabaseHas('documents', ['id' => $document->id]);
        $this->assertDatabaseCount('documents', 1);
    }

    /** @return iterable<string, array{string}> */
    public static function objectScopes(): iterable
    {
        yield 'manager' => ['MANAGED'];
        yield 'department' => ['ORG_UNIT'];
    }

    #[DataProvider('objectScopes')]
    public function test_legacy_download_descriptor_conceals_outside_and_missing_documents(string $scope): void
    {
        [$allowed, $outside] = $this->scopedDocuments($scope);
        $documents = app(DocumentService::class);
        $allowedDocument = $documents->openBytes(
            (int) $allowed->id,
            ['category' => 'OTHER', 'retention_class' => 'GENERAL_2Y'],
            'synthetic descriptor allowed bytes', 'allowed.pdf', 'application/pdf', 10,
        );
        $outsideDocument = $documents->openBytes(
            (int) $outside->id,
            ['category' => 'OTHER', 'retention_class' => 'GENERAL_2Y'],
            'synthetic descriptor outside bytes', 'outside.pdf', 'application/pdf', 10,
        );

        $descriptor = $this->getJson("/v1/documents/{$allowedDocument->id}/download")->assertOk();
        $this->assertSame([
            'document_id' => (int) $allowedDocument->id,
            'download_requires_signed_url' => true,
            'storage_key' => null,
        ], $descriptor->json('data'));

        $missing = $this->getJson('/v1/documents/999999/download')
            ->assertNotFound()
            ->assertJsonPath('code', 'NOT_FOUND');
        $denied = $this->getJson("/v1/documents/{$outsideDocument->id}/download")->assertNotFound();

        $this->assertSame($missing->json('code'), $denied->json('code'));
        $this->assertSame($missing->json('message'), $denied->json('message'));
        $this->assertSame([], $missing->json('data'));
        $this->assertSame($missing->json('data'), $denied->json('data'));
        foreach ([$descriptor, $missing, $denied] as $response) {
            $this->assertStringNotContainsString('private/', $response->getContent());
            $this->assertStringNotContainsString('synthetic descriptor allowed bytes', $response->getContent());
            $this->assertStringNotContainsString('synthetic descriptor outside bytes', $response->getContent());
        }
        $this->assertDatabaseHas('documents', ['id' => $outsideDocument->id, 'owner_id' => $outside->id]);
        $this->assertDatabaseCount('documents', 2);
    }

    #[DataProvider('objectScopes')]
    public function test_in_scope_document_round_trip_uses_the_real_authorizer(string $scope): void
    {
        [$employment] = $this->scopedDocuments($scope);
        $id = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('allowed.pdf', 'synthetic allowed bytes'),
        ], ['Idempotency-Key' => 'allowed-upload'])->assertCreated()->json('data.id');

        $this->getJson("/v1/employments/{$employment->id}/document-files")->assertOk()->assertJsonPath('data.total', 1);
        $url = $this->getJson("/v1/documents/{$id}/signed-download")->assertOk()->json('data.url');
        $this->assertSame('synthetic allowed bytes', $this->get($url)->assertOk()->getContent());
        $this->deleteJson("/v1/documents/{$id}", [], ['Idempotency-Key' => 'allowed-delete'])->assertOk();
    }

    #[DataProvider('objectScopes')]
    public function test_old_signed_url_is_denied_after_current_employee_scope_is_removed(string $scope): void
    {
        [$employment, $outside] = $this->scopedDocuments($scope);
        $document = app(DocumentService::class)->openBytes(
            (int) $employment->id,
            ['category' => 'OTHER', 'retention_class' => 'GENERAL_2Y'],
            'synthetic revocable bytes', 'revocable.pdf', 'application/pdf', 10,
        );
        $url = $this->getJson("/v1/documents/{$document->id}/signed-download")->assertOk()->json('data.url');
        $this->get($url)->assertOk();
        $outsideOrg = Assignment::query()->where('employment_id', $outside->id)->value('org_unit_id');
        Assignment::query()->where('employment_id', $employment->id)->update([
            'manager_assignment_id' => null,
            'org_unit_id' => $outsideOrg,
        ]);

        $denied = $this->getJson($url)->assertNotFound();
        $this->assertStringNotContainsString('synthetic revocable bytes', $denied->getContent());
    }

    public function test_upload_cleans_staged_bytes_when_the_owner_command_ledger_fails(): void
    {
        Storage::fake('local');
        $employment = $this->employment('DOC-LEDGER-FAILURE');
        DB::unprepared("CREATE TRIGGER fail_document_ledger BEFORE UPDATE ON idempotency_keys BEGIN SELECT RAISE(ABORT, 'synthetic ledger failure'); END");

        $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('failed.pdf', 'synthetic rollback bytes'),
        ], ['Idempotency-Key' => 'document-ledger-failure'])->assertStatus(500);

        $this->assertDatabaseCount('documents', 0);
        $this->assertDatabaseCount('file_objects', 0);
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_document_authority_uses_utc_date_at_company_midnight_boundary(): void
    {
        $this->clock->set('2026-11-23T23:30:00Z');
        [$employment] = $this->scopedDocuments('MANAGED');
        AuthorityBinding::query()->update(['valid_to' => '2026-11-24 00:00:00']);

        $this->getJson("/v1/employments/{$employment->id}/document-files")->assertOk();
    }

    /** @return array{Employment, Employment} */
    private function scopedDocuments(string $scope): array
    {
        $scenario = $this->scenario();
        $mine = $scenario->orgUnit('DOC-SCOPE-MINE');
        $other = $scenario->orgUnit('DOC-SCOPE-OTHER');
        $manager = $scenario->employment($scenario->person(), 'DOC-SCOPE-MANAGER');
        $managerAssignment = $scenario->assignment($manager, $mine);
        $allowed = $scenario->employment($scenario->person(), 'DOC-SCOPE-ALLOWED');
        $scenario->assignment($allowed, $mine, ['manager_assignment_id' => $managerAssignment->id]);
        $outside = $scenario->employment($scenario->person(), 'DOC-SCOPE-OUTSIDE');
        $scenario->assignment($outside, $other);
        $user = User::factory()->create(['auth_version' => 1]);
        $scenario->userLink((int) $user->id, $manager);
        $this->actAs((int) $user->id, (int) $manager->id);
        foreach (['people.employee.read', 'people.contract.read', 'people.document.read', 'people.document.download', 'people.employee.manage'] as $capability) {
            AuthorityBinding::factory()->forPrincipal((int) $user->id)->anchor(AnchorType::from($scope), $scope === 'ORG_UNIT' ? (int) $mine->id : null)
                ->create(['capability_code' => $capability]);
        }
        $this->app->instance(PersonEmploymentDirectory::class, new EloquentPersonEmploymentDirectory);
        $this->app->instance(Authorizer::class, $this->app->make(CapabilityAuthorizer::class));
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);

        return [$allowed, $outside];
    }

    public function test_download_requires_the_download_capability_not_just_read(): void
    {
        $employment = $this->employment();

        $documentId = (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('b.pdf', 'b'),
        ], ['Idempotency-Key' => 'doc-cap-1'])->assertCreated()->json('data.id');

        $this->actingAsUserWithCapabilities(['people.document.read']);

        $this->getJson("/v1/documents/{$documentId}/signed-download")->assertForbidden();
    }
}
