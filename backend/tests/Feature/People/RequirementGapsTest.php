<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\People\Models\EmploymentTerms;
use Tests\Support\PeopleTestCase;

final class RequirementGapsTest extends PeopleTestCase
{
    public function test_assignment_outside_org_active_window_is_rejected(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('SHORT-ORG', null, 'Short', 'DEPARTMENT', '2026-01-01', '2026-06-01');
        $employment = $scenario->employment($scenario->person(), 'SHORT-EMP');

        $this->postJson("/v1/employments/{$employment->id}/assignments", [
            'org_unit_id' => $org->id,
            'assignment_type' => 'PRIMARY',
            'valid_from' => '2026-01-01',
            'valid_to' => '2026-07-01',
        ])->assertUnprocessable();
    }

    public function test_terms_effective_to_is_clipped_to_employment_window(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'CLIP-EMP', ['valid_to' => '2026-12-31']);

        $response = $this->postJson("/v1/employments/{$employment->id}/terms", [
            'effective_from' => '2026-01-01',
            'effective_to' => '2027-12-31',
            'work_location' => 'Shanghai',
            'work_schedule' => 'STANDARD',
        ], ['Idempotency-Key' => 'terms-clip-0001'])->assertCreated();

        $this->assertSame('2026-12-31', $response->json('data.effective_to'));
    }

    public function test_manager_assignment_must_exist_and_be_valid(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('MGR-VALID');
        $employment = $scenario->employment($scenario->person(), 'MGR-VALID-EMP');

        $this->postJson("/v1/employments/{$employment->id}/assignments", [
            'org_unit_id' => $org->id,
            'assignment_type' => 'PRIMARY',
            'manager_assignment_id' => 999999,
            'valid_from' => '2026-01-01',
        ])->assertUnprocessable();
    }

    public function test_document_requires_an_existing_file_object(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'DOC-TENANT');

        $this->postJson("/v1/employments/{$employment->id}/documents", [
            'file_object_id' => 999999,
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_10Y',
        ])->assertUnprocessable();
    }

    public function test_document_versions_increment_per_category(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'DOC-VER');

        $first = $this->postJson("/v1/employments/{$employment->id}/documents", [
            'file_object_id' => $scenario->fileObject(),
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_10Y',
        ], ['Idempotency-Key' => 'doc-version-0001'])->assertCreated();
        $second = $this->postJson("/v1/employments/{$employment->id}/documents", [
            'file_object_id' => $scenario->fileObject(),
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_10Y',
        ], ['Idempotency-Key' => 'doc-version-0002'])->assertCreated();

        $this->assertSame(1, $first->json('data.version'));
        $this->assertSame(2, $second->json('data.version'));
    }

    public function test_document_same_key_cannot_replay_across_employments(): void
    {
        $scenario = $this->scenario();
        $first = $scenario->employment($scenario->person(), 'DOC-TARGET-A');
        $second = $scenario->employment($scenario->person(), 'DOC-TARGET-B');
        $payload = [
            'file_object_id' => $scenario->fileObject(),
            'category' => 'CONTRACT',
            'retention_class' => 'CONTRACT_10Y',
        ];
        $headers = ['Idempotency-Key' => 'doc-target-identity'];

        $this->postJson("/v1/employments/{$first->id}/documents", $payload, $headers)->assertCreated();

        $this->postJson("/v1/employments/{$second->id}/documents", $payload, $headers)
            ->assertConflict()
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');
    }

    public function test_document_download_returns_no_storage_key_and_requires_both_capabilities(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'DOC-DL');
        $document = $scenario->document($employment, $scenario->fileObject());

        $response = $this->getJson("/v1/documents/{$document->id}/download")->assertOk();
        $this->assertSame([
            'document_id' => (int) $document->id,
            'download_requires_signed_url' => true,
            'storage_key' => null,
        ], $response->json('data'));

        foreach (['people.contract.read', 'people.document.download'] as $capability) {
            $this->authorizer->deniedCapabilities = [$capability];
            $this->getJson("/v1/documents/{$document->id}/download")->assertForbidden();
        }
    }

    public function test_terms_historical_row_is_not_overwritten_when_new_version_closes_it(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'TERMS-HIST');
        $scenario->terms($employment, 1, ['effective_from' => '2026-01-01', 'work_location' => 'Shanghai']);

        $this->postJson("/v1/employments/{$employment->id}/terms", [
            'effective_from' => '2026-06-01',
            'work_location' => 'Singapore',
            'work_schedule' => 'STANDARD',
        ], ['Idempotency-Key' => 'terms-history-0001'])->assertCreated();

        $old = EmploymentTerms::query()->where('version', 1)->firstOrFail();
        $this->assertSame('Shanghai', $old->work_location);
        $this->assertSame('2026-06-01', $old->effective_to);
        $this->assertSame(2, EmploymentTerms::query()->count());
    }
}
