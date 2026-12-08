<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\Person;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use Tests\Support\PeopleTestCase;

final class IdempotencyHttpTest extends PeopleTestCase
{
    public function test_idempotency_key_replays_the_original_command_response_without_duplicate_write(): void
    {
        $payload = ['legal_name' => 'Idempotent Person'];
        $headers = ['Idempotency-Key' => 'people-idem-0001'];

        $first = $this->postJson('/v1/persons', $payload, $headers)->assertCreated();
        $second = $this->postJson('/v1/persons', $payload, $headers)->assertOk();

        $this->assertSame($first->json('data.id'), $second->json('data.id'));
        $this->assertSame('true', $second->headers->get('Idempotency-Replayed'));
        $this->assertSame(1, Person::query()->count());
    }

    public function test_document_delete_replays_after_the_document_has_been_removed(): void
    {
        $employment = $this->documentSubject();
        $id = $this->uploadDocument($employment, 'delete-replay-upload');
        $headers = ['Idempotency-Key' => 'document-delete-replay'];
        $first = $this->deleteJson("/v1/documents/{$id}", [], $headers)->assertOk();
        $this->assertDatabaseMissing('documents', ['id' => $id]);

        $retry = $this->deleteJson("/v1/documents/{$id}", [], $headers)->assertOk();

        $retry->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame($first->json('data'), $retry->json('data'));
        $this->assertSame(['deleted' => true], $retry->json('data'));
    }

    public function test_document_delete_rejects_same_key_with_a_different_document_before_lookup(): void
    {
        $employment = $this->documentSubject();
        $id = $this->uploadDocument($employment, 'delete-mismatch-upload');
        $headers = ['Idempotency-Key' => 'document-delete-mismatch'];
        $this->deleteJson("/v1/documents/{$id}", [], $headers)->assertOk();

        $unknownId = $id + 10000;
        $this->deleteJson("/v1/documents/{$unknownId}", [], $headers)
            ->assertConflict()->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');
    }

    public function test_successful_upload_replay_discards_unused_staging_and_preserves_the_original_file(): void
    {
        \Illuminate\Support\Facades\Storage::fake('local');
        $employment = $this->documentSubject();
        $id = $this->uploadDocument($employment, 'successful-document-replay');
        $originalFiles = \Illuminate\Support\Facades\Storage::disk('local')->allFiles();
        $this->assertCount(1, $originalFiles);

        $retry = $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('replay.pdf', 'synthetic replay bytes'),
        ], ['Idempotency-Key' => 'successful-document-replay'])->assertCreated();

        $retry->assertHeader('Idempotency-Replayed', 'true')->assertJsonPath('data.id', $id);
        $this->assertDatabaseCount('documents', 1);
        $this->assertDatabaseCount('file_objects', 1);
        $this->assertSame($originalFiles, \Illuminate\Support\Facades\Storage::disk('local')->allFiles());
    }

    public function test_document_upload_replay_rechecks_current_subject_authority(): void
    {
        $employment = $this->documentSubject();
        $id = $this->uploadDocument($employment, 'document-upload-replay');
        Assignment::query()->where('employment_id', $employment->id)->update(['manager_assignment_id' => null]);

        $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('replay.pdf', 'synthetic replay bytes'),
        ], ['Idempotency-Key' => 'document-upload-replay'])->assertNotFound()->assertHeaderMissing('Idempotency-Replayed');
        $this->assertDatabaseCount('documents', 1);
        $this->assertDatabaseHas('documents', ['id' => $id]);
    }

    public function test_deleted_document_replay_fails_closed_after_subject_authority_is_removed(): void
    {
        $employment = $this->documentSubject();
        $id = $this->uploadDocument($employment, 'delete-revoked-upload');
        $headers = ['Idempotency-Key' => 'document-delete-revoked'];
        $this->deleteJson("/v1/documents/{$id}", [], $headers)->assertOk();
        Assignment::query()->where('employment_id', $employment->id)->update(['manager_assignment_id' => null]);

        $retry = $this->deleteJson("/v1/documents/{$id}", [], $headers)->assertNotFound();
        $retry->assertHeaderMissing('Idempotency-Replayed');
        $this->assertArrayNotHasKey('deleted', $retry->json('data') ?? []);
    }

    private function uploadDocument(Employment $employment, string $key): int
    {
        return (int) $this->postMultipart("/v1/employments/{$employment->id}/document-files", [
            'category' => 'OTHER',
            'retention_class' => 'GENERAL_2Y',
            'file' => $this->fakeUpload('replay.pdf', 'synthetic replay bytes'),
        ], ['Idempotency-Key' => $key])->assertCreated()->json('data.id');
    }

    private function documentSubject(): Employment
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('DOCUMENT-IDEMPOTENCY');
        $manager = $scenario->employment($scenario->person(), 'DOCUMENT-IDEM-MANAGER');
        $assignment = $scenario->assignment($manager, $org);
        $subject = $scenario->employment($scenario->person(), 'DOCUMENT-IDEM-SUBJECT');
        $scenario->assignment($subject, $org, ['manager_assignment_id' => $assignment->id]);
        $user = User::factory()->create(['auth_version' => 1]);
        $scenario->userLink((int) $user->id, $manager);
        $this->actAs((int) $user->id, (int) $manager->id);
        foreach (['people.employee.read', 'people.document.read', 'people.document.download', 'people.employee.manage'] as $capability) {
            AuthorityBinding::factory()->forPrincipal((int) $user->id)->anchor(AnchorType::MANAGED, null)
                ->create(['capability_code' => $capability]);
        }
        $this->app->instance(PersonEmploymentDirectory::class, new EloquentPersonEmploymentDirectory);
        $this->app->instance(Authorizer::class, $this->app->make(CapabilityAuthorizer::class));
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);

        return $subject;
    }

    public function test_same_key_with_different_payload_is_409(): void
    {
        $headers = ['Idempotency-Key' => 'people-idem-0002'];
        $this->postJson('/v1/persons', ['legal_name' => 'One'], $headers)->assertCreated();

        $this->postJson('/v1/persons', ['legal_name' => 'Two'], $headers)
            ->assertConflict()
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');
    }
}
