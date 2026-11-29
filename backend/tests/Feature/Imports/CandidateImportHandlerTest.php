<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Talent\Imports\CandidateImportHandler;
use App\Modules\Talent\Models\Candidate;
use App\Modules\Talent\Models\CandidateImport;
use App\Modules\Talent\Models\Requisition;
use Tests\Support\TalentTestCase;

/**
 * V2.5 candidate import domain handler.
 *
 * The Platform job owns upload/preview/commit state. This suite proves the
 * Talent handler validates and classifies without writes, resolves real
 * requisitions, and delegates execution to the owning recruitment service.
 */
final class CandidateImportHandlerTest extends TalentTestCase
{
    private CandidateImportHandler $handler;

    protected function setUp(): void
    {
        parent::setUp();

        $this->handler = app(CandidateImportHandler::class);
    }

    public function test_template_metadata_is_versioned_and_chinese(): void
    {
        $this->assertSame('candidates', $this->handler->type());
        $this->assertSame('v1', $this->handler->schemaVersion());
        $this->assertSame('recruitment.candidate.import', $this->handler->capability());
        $this->assertNotSame('', $this->handler->label());

        $columns = collect($this->handler->columns())->keyBy('key');

        $this->assertSame(
            [
                'candidate_key' => ['候选人编号', false],
                'display_name' => ['姓名', true],
                'email' => ['邮箱', false],
                'mobile' => ['手机号', false],
                'source' => ['来源', false],
                'requisition_no' => ['招聘需求编号', false],
            ],
            $columns->map(static fn (array $column): array => [$column['header'], $column['required']])->all(),
        );

        foreach ($columns as $column) {
            $this->assertMatchesRegularExpression('/\p{Han}/u', (string) $column['header']);
            $this->assertNotSame('', (string) $column['description']);
        }
    }

    public function test_normalize_and_classify_perform_zero_business_writes(): void
    {
        $requisition = $this->requisition('REQ-IMPORT-ZERO');

        $normalized = $this->handler->normalize([
            'display_name' => '  合成候选人  ',
            'email' => '  SYNTHETIC.CANDIDATE@EXAMPLE.TEST ',
            'mobile' => '  +8613900000000 ',
            'source' => '  招聘网站 ',
            'requisition_no' => ' REQ-IMPORT-ZERO ',
        ], $this->context());

        $this->assertSame('合成候选人', $normalized['display_name']);
        $this->assertSame('synthetic.candidate@example.test', $normalized['email']);
        $this->assertSame('+8613900000000', $normalized['mobile']);
        $this->assertSame('招聘网站', $normalized['source']);
        $this->assertSame((int) $requisition->id, $normalized['requisition_id']);
        $this->assertSame('REQ-IMPORT-ZERO', $normalized['requisition_no']);

        $classification = $this->handler->classify($normalized, $this->context());

        $this->assertSame('new', $classification['action']);
        $this->assertSame([], $classification['conflicts']);
        $this->assertArrayHasKey('summary', $classification);

        $this->assertSame(0, Candidate::query()->count());
        $this->assertSame(0, CandidateImport::query()->count());
    }

    public function test_commit_creates_the_candidate_through_the_owning_service(): void
    {
        $requisition = $this->requisition('REQ-IMPORT-COMMIT');
        $normalized = $this->handler->normalize([
            'display_name' => '合成候选人甲',
            'email' => 'import.commit@example.test',
            'mobile' => '+8613900000001',
            'source' => '招聘网站',
            'requisition_no' => 'REQ-IMPORT-COMMIT',
        ], $this->context());

        $result = $this->handler->commit($normalized, $this->context());

        $this->assertSame('new', $result['action']);
        $this->assertSame('candidate_import', $result['entity_type']);
        $this->assertIsInt($result['entity_id']);
        $this->assertGreaterThan(0, $result['entity_id']);

        $import = CandidateImport::query()->findOrFail($result['entity_id']);
        $this->assertSame((int) $requisition->id, (int) $import->requisition_id);
        $this->assertSame('IMPORT', (string) $import->source);
        $this->assertSame(1, (int) $import->accepted_count);
        $this->assertSame(0, (int) $import->rejected_count);
        $this->assertCount(1, (array) $import->rows_json);

        $candidate = Candidate::query()->where('display_name', '合成候选人甲')->firstOrFail();
        $this->assertSame('import.commit@example.test', (string) $candidate->email);
        $this->assertSame('招聘网站', (string) $candidate->source);
        $this->assertSame('NEW', (string) $candidate->status);
        $this->assertSame(1, Candidate::query()->count());
    }

    public function test_repeated_commit_is_rejected_by_contact_hash_without_creating_a_duplicate(): void
    {
        $this->requisition('REQ-IMPORT-REPEAT');
        $normalized = $this->handler->normalize([
            'display_name' => '合成候选人重复提交',
            'email' => 'repeat.commit@example.test',
            'mobile' => '+8613900000005',
            'requisition_no' => 'REQ-IMPORT-REPEAT',
        ], $this->context());

        $first = $this->handler->commit($normalized, $this->context());
        $this->assertSame('candidate_import', $first['entity_type']);
        $this->assertSame(1, Candidate::query()->count());
        $this->assertSame(1, CandidateImport::query()->count());

        try {
            $this->handler->commit($normalized, $this->context());
            $this->fail('A repeated commit must not create a second candidate.');
        } catch (ImportRowException $exception) {
            $this->assertSame('CANDIDATE_CONTACT_EXISTS', $exception->errorCode);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $exception->getMessage());
        }

        $this->assertSame(1, Candidate::query()->count());
        $this->assertSame(1, CandidateImport::query()->count());
    }

    public function test_classify_skips_an_existing_contact_without_writing(): void
    {
        $this->requisition('REQ-IMPORT-DUP');
        $existing = Candidate::query()->create([
            'display_name' => '合成已有候选人',
            'email' => 'existing.contact@example.test',
            'email_hash' => hash_hmac('sha256', 'existing.contact@example.test', (string) config('hrms.pii_hmac_key')),
            'mobile_ciphertext' => '+8613900000002',
            'mobile_hash' => hash_hmac('sha256', '+8613900000002', (string) config('hrms.pii_hmac_key')),
            'status' => 'NEW',
            'recorded_at' => $this->clock->now(),
        ]);

        $byEmail = $this->handler->normalize([
            'display_name' => '合成重复候选人',
            'email' => 'existing.contact@example.test',
            'requisition_no' => 'REQ-IMPORT-DUP',
        ], $this->context());
        $byMobile = $this->handler->normalize([
            'display_name' => '合成重复候选人',
            'mobile' => '+8613900000002',
            'requisition_no' => 'REQ-IMPORT-DUP',
        ], $this->context());

        foreach ([$byEmail, $byMobile] as $normalized) {
            $classification = $this->handler->classify($normalized, $this->context());
            $this->assertSame('skipped', $classification['action']);
            $this->assertSame(['CANDIDATE_CONTACT_EXISTS'], $classification['conflicts']);
        }

        $this->assertSame(1, Candidate::query()->count());
        $this->assertSame((int) $existing->id, (int) Candidate::query()->firstOrFail()->id);
    }

    public function test_commit_rejects_a_candidate_that_appeared_after_preview_without_creating_a_duplicate(): void
    {
        $this->requisition('REQ-IMPORT-RACE');
        $normalized = $this->handler->normalize([
            'display_name' => '合成并发候选人',
            'email' => 'race.contact@example.test',
            'requisition_no' => 'REQ-IMPORT-RACE',
        ], $this->context());

        $this->assertSame('new', $this->handler->classify($normalized, $this->context())['action']);
        $existing = Candidate::query()->create([
            'display_name' => '合成并发候选人',
            'email' => 'race.contact@example.test',
            'email_hash' => hash_hmac('sha256', 'race.contact@example.test', (string) config('hrms.pii_hmac_key')),
            'status' => 'NEW',
            'recorded_at' => $this->clock->now(),
        ]);

        try {
            $this->handler->commit($normalized, $this->context());
            $this->fail('Commit should reject a duplicate contact discovered after preview.');
        } catch (ImportRowException $exception) {
            $this->assertSame('CANDIDATE_CONTACT_EXISTS', $exception->errorCode);
            $this->assertSame('email', $exception->field);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $exception->getMessage());
        }

        $this->assertSame(1, Candidate::query()->count());
        $this->assertSame((int) $existing->id, (int) Candidate::query()->firstOrFail()->id);
    }

    public function test_invalid_email_is_rejected_with_stable_row_error(): void
    {
        try {
            $this->handler->normalize([
                'display_name' => '合成无效邮箱',
                'email' => 'not-an-email',
            ], $this->context());
            $this->fail('Invalid email must be rejected.');
        } catch (ImportRowException $exception) {
            $this->assertSame('INVALID_EMAIL', $exception->errorCode);
            $this->assertSame('email', $exception->field);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $exception->getMessage());
        }

        $this->assertSame(0, Candidate::query()->count());
    }

    public function test_unknown_requisition_is_rejected_with_stable_row_error(): void
    {
        $this->requisition('REQ-IMPORT-KNOWN');

        try {
            $this->handler->normalize([
                'display_name' => '合成未知需求',
                'requisition_no' => 'REQ-DOES-NOT-EXIST',
            ], $this->context());
            $this->fail('Unknown requisition must be rejected.');
        } catch (ImportRowException $exception) {
            $this->assertSame('REQUISITION_NOT_FOUND', $exception->errorCode);
            $this->assertSame('requisition_no', $exception->field);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $exception->getMessage());
        }
    }

    public function test_duplicate_email_or_mobile_within_the_same_file_is_rejected_by_batch_validation(): void
    {
        $this->requisition('REQ-IMPORT-BATCH');
        $context = $this->context();

        $first = $this->handler->normalize([
            'display_name' => '合成候选人乙',
            'email' => 'batch.duplicate@example.test',
            'mobile' => '+8613900000003',
            'requisition_no' => 'REQ-IMPORT-BATCH',
        ], $context);
        $duplicateEmail = $this->handler->normalize([
            'display_name' => '合成候选人丙',
            'email' => 'BATCH.DUPLICATE@EXAMPLE.TEST',
            'mobile' => '+8613900000004',
            'requisition_no' => 'REQ-IMPORT-BATCH',
        ], $context);
        $duplicateMobile = $this->handler->normalize([
            'display_name' => '合成候选人丁',
            'email' => 'batch.other@example.test',
            'mobile' => '+8613900000003',
            'requisition_no' => 'REQ-IMPORT-BATCH',
        ], $context);

        $errors = $this->handler->validateBatch([
            ['source_row' => 2, 'normalized' => $first, 'error' => null],
            ['source_row' => 3, 'normalized' => $duplicateEmail, 'error' => null],
            ['source_row' => 4, 'normalized' => $duplicateMobile, 'error' => null],
        ], $context);

        $this->assertArrayNotHasKey(2, $errors);
        $this->assertSame('email', $errors[3]['field'] ?? null);
        $this->assertSame('mobile', $errors[4]['field'] ?? null);
        $this->assertMatchesRegularExpression('/第 2 行/u', (string) ($errors[3]['message'] ?? ''));
        $this->assertMatchesRegularExpression('/第 2 行/u', (string) ($errors[4]['message'] ?? ''));
        $this->assertSame(0, Candidate::query()->count());
    }

    public function test_external_key_order_and_batch_validation_are_deterministic(): void
    {
        $this->requisition('REQ-IMPORT-KEY');

        $this->assertSame('REQ-IMPORT-KEY|synthetic.key@example.test', $this->handler->externalKey([
            'requisition_no' => ' REQ-IMPORT-KEY ',
            'email' => ' SYNTHETIC.KEY@EXAMPLE.TEST ',
        ]));
        $this->assertNull($this->handler->externalKey(['display_name' => 'No contact key']));

        $entries = [
            ['source_row' => 3, 'normalized' => null, 'error' => 'x'],
            ['source_row' => 1, 'normalized' => null, 'error' => null],
            ['source_row' => 2, 'normalized' => null, 'error' => null],
        ];

        $this->assertSame(
            [1, 2, 3],
            array_column($this->handler->orderForCommit($entries), 'source_row'),
        );
    }

    private function context(): ImportContext
    {
        return new ImportContext(
            principal: $this->actAs(10),
            jobId: 9001,
            businessDate: '2026-11-29',
            scopeHash: hash('sha256', 'candidate-import-handler-test'),
        );
    }

    private function requisition(string $number): Requisition
    {
        $org = $this->peopleScenario->orgUnit('ORG-'.$number);

        return Requisition::query()->create([
            'org_unit_id' => (int) $org->id,
            'requisition_no' => $number,
            'title' => 'Synthetic '.$number,
            'status' => 'APPROVED',
            'headcount' => 2,
            'budget_minor' => 12000000,
            'budget_currency' => 'CNY',
            'recorded_at' => $this->clock->now(),
        ]);
    }
}
