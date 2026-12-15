<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Lifecycle\Contracts\OnboardingCaseCommand;
use App\Modules\People\Contracts\OnboardingDraftStore;
use App\Modules\People\Imports\EmployeeImportHandler;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\Person;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Imports\Models\ImportJob;
use App\Modules\Platform\Imports\Models\ImportRow;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

final class EmployeeUpdateImportTest extends PeopleTestCase
{
    public function test_update_mode_changes_only_supplied_profile_fields(): void
    {
        $usersBefore = DB::table('users')->count();
        $employment = $this->employee('UP-0001', 'Synthetic Before', 'before@example.test', '13800000001');
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $normalized = $handler->normalize($this->updateRow([
            'employee_no' => 'UP-0001',
            'legal_name' => 'Synthetic After',
            'email' => '',
            'mobile' => '__CLEAR__',
        ]), $context);

        $preview = $handler->classify($normalized, $context);
        $this->assertSame('update', $preview['action']);
        $this->assertSame('Synthetic Before', $preview['summary']['old']['legal_name']);
        $this->assertTrue($preview['summary']['old']['has_email']);
        $this->assertTrue($preview['summary']['old']['has_mobile']);
        $this->assertArrayNotHasKey('email', $preview['summary']['old']);
        $this->assertArrayNotHasKey('mobile', $preview['summary']['old']);
        $this->assertSame('Synthetic After', $preview['summary']['new']['legal_name']);
        $this->assertSame('unchanged', $preview['summary']['new']['email']);
        $this->assertSame('clear', $preview['summary']['new']['mobile']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame('person', $result['entity_type']);
        $this->assertSame((int) $employment->person_id, $result['entity_id']);

        $person = Person::query()->findOrFail((int) $employment->person_id);
        $this->assertSame('Synthetic After', $person->legal_name);
        $this->assertSame('before@example.test', $person->email);
        $this->assertNull($person->getAttribute('mobile_ciphertext'));
        $this->assertNull(DB::table('persons')->where('id', $person->id)->value('mobile_ciphertext'));
        $this->assertNoIamUserWasCreated($usersBefore);
    }

    public function test_update_preview_exposes_contact_presence_and_intent_descriptors_only(): void
    {
        $this->employee(
            'UP-PREVIEW',
            'Synthetic Preview',
            'preview-before@example.test',
            '13800000011',
        );
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $normalized = $handler->normalize($this->updateRow([
            'employee_no' => 'UP-PREVIEW',
            'legal_name' => 'Synthetic Preview After',
            'email' => 'preview-after@example.test',
            'mobile' => '13900000012',
        ]), $context);

        $preview = $handler->classify($normalized, $context);
        $summary = $preview['summary'];

        $this->assertSame('Synthetic Preview', $summary['old']['legal_name']);
        $this->assertTrue($summary['old']['has_email']);
        $this->assertTrue($summary['old']['has_mobile']);
        $this->assertArrayNotHasKey('email', $summary['old']);
        $this->assertArrayNotHasKey('mobile', $summary['old']);
        $this->assertSame('Synthetic Preview After', $summary['new']['legal_name']);
        $this->assertSame('set', $summary['new']['email']);
        $this->assertSame('set', $summary['new']['mobile']);

        $serialized = json_encode($summary, JSON_THROW_ON_ERROR);
        $this->assertStringNotContainsString('preview-before@example.test', $serialized);
        $this->assertStringNotContainsString('preview-after@example.test', $serialized);
        $this->assertStringNotContainsString('13800000011', $serialized);
        $this->assertStringNotContainsString('13900000012', $serialized);
    }

    public function test_contact_previews_are_persisted_and_returned_without_plaintext_values(): void
    {
        $this->employee(
            'UP-PREVIEW-HTTP',
            'Synthetic Preview HTTP',
            'persist-before@example.test',
            '13800000013',
        );
        $csv = implode("\n", [
            '"员工编号","姓名","部门编码","入职日期","雇佣类型","邮箱","手机号"',
            '"UP-PREVIEW-HTTP","Synthetic Preview HTTP After","","","","persist-after@example.test","__CLEAR__"',
        ])."\n";

        $jobId = (int) $this->postFiles('/v1/imports/jobs', [
            'type' => 'employees',
            'mode' => 'update',
        ], [
            'file' => $this->fakeUpload('employees-update-preview.csv', $csv),
        ], [
            'Idempotency-Key' => 'employee-update-preview-upload',
        ])->assertCreated()->json('data.id');

        $this->postJson("/v1/imports/jobs/{$jobId}/validate", [], [
            'Idempotency-Key' => 'employee-update-preview-validate',
        ])->assertOk()
            ->assertJsonPath('data.status', 'READY')
            ->assertJsonPath('data.rows.0.preview.summary.old.has_email', true)
            ->assertJsonPath('data.rows.0.preview.summary.old.has_mobile', true)
            ->assertJsonPath('data.rows.0.preview.summary.new.email', 'set')
            ->assertJsonPath('data.rows.0.preview.summary.new.mobile', 'clear');

        $job = ImportJob::query()->findOrFail($jobId);
        $row = ImportRow::query()->where('job_id', $jobId)->firstOrFail();

        foreach ([$job->preview_json, $row->preview_json] as $payload) {
            $serialized = json_encode($payload, JSON_THROW_ON_ERROR);
            $this->assertStringNotContainsString('persist-before@example.test', $serialized);
            $this->assertStringNotContainsString('persist-after@example.test', $serialized);
            $this->assertStringNotContainsString('13800000013', $serialized);
        }

        $detail = $this->getJson("/v1/imports/jobs/{$jobId}")->assertOk()
            ->assertJsonPath('data.preview.rows.0.old.has_email', true)
            ->assertJsonPath('data.preview.rows.0.old.has_mobile', true)
            ->assertJsonPath('data.preview.rows.0.new.email', 'set')
            ->assertJsonPath('data.preview.rows.0.new.mobile', 'clear')
            ->assertJsonPath('data.rows.0.preview.summary.new.email', 'set');

        $body = (string) $detail->getContent();
        $this->assertStringNotContainsString('persist-before@example.test', $body);
        $this->assertStringNotContainsString('persist-after@example.test', $body);
        $this->assertStringNotContainsString('13800000013', $body);
    }

    public function test_legal_name_clear_marker_is_rejected_in_update_mode(): void
    {
        $this->employee('UP-NAME-CLEAR', 'Synthetic Name Clear', 'name-clear@example.test', '13800000014');
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'employee_no' => 'UP-NAME-CLEAR',
                'legal_name' => '__CLEAR__',
            ]), $context),
            'IMPORT_CLEAR_NOT_ALLOWED',
            'legal_name',
        );
    }

    public function test_update_mode_rejects_an_invalid_email(): void
    {
        $this->employee('UP-BAD-EMAIL', 'Synthetic Bad Email', 'valid@example.test', '13800000015');
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        try {
            $handler->normalize($this->updateRow([
                'employee_no' => 'UP-BAD-EMAIL',
                'email' => 'not-an-email',
            ]), $context);
            $this->fail('Expected an ImportRowException.');
        } catch (ImportRowException $exception) {
            $this->assertSame('INVALID_EMAIL', $exception->errorCode);
            $this->assertSame('email', $exception->field);
            $this->assertSame('邮箱格式不正确。', $exception->getMessage());
        }
    }

    public function test_blank_email_in_update_mode_leaves_the_existing_email_unchanged(): void
    {
        $usersBefore = DB::table('users')->count();
        $employment = $this->employee('UP-BLANK', 'Synthetic Blank', 'keep-me@example.test', '13800000002');
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $normalized = $handler->normalize($this->updateRow([
            'employee_no' => 'UP-BLANK',
            'legal_name' => 'Synthetic Renamed',
            'email' => '   ',
            'mobile' => '',
        ]), $context);

        $handler->commit($normalized, $context);

        $person = Person::query()->findOrFail((int) $employment->person_id);
        $this->assertSame('Synthetic Renamed', $person->legal_name);
        $this->assertSame('keep-me@example.test', $person->email);
        $this->assertSame('13800000002', $person->getAttribute('mobile_ciphertext'));
        $this->assertNoIamUserWasCreated($usersBefore);
    }

    public function test_explicit_clear_clears_mobile_through_the_encrypted_column(): void
    {
        $usersBefore = DB::table('users')->count();
        $employment = $this->employee('UP-CLEAR', 'Synthetic Clear', 'clear@example.test', '13800000003');
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $normalized = $handler->normalize($this->updateRow([
            'employee_no' => 'UP-CLEAR',
            'mobile' => '__CLEAR__',
        ]), $context);

        $handler->commit($normalized, $context);

        $this->assertNull(DB::table('persons')->where('id', $employment->person_id)->value('mobile_ciphertext'));

        $person = Person::query()->findOrFail((int) $employment->person_id);
        $this->assertNull($person->getAttribute('mobile_ciphertext'));
        $this->assertSame('clear@example.test', $person->email);
        $this->assertNoIamUserWasCreated($usersBefore);
    }

    public function test_commit_applies_intents_after_the_platform_json_persistence_round_trip(): void
    {
        $employment = $this->employee('UP-ROUNDTRIP', 'Synthetic Stored Before', 'stored@example.test', '13800000006');
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $normalized = $handler->normalize($this->updateRow([
            'employee_no' => 'UP-ROUNDTRIP',
            'legal_name' => 'Synthetic Stored After',
        ]), $context);

        /** @var array<string, mixed> $decoded */
        $decoded = json_decode(json_encode($normalized, JSON_THROW_ON_ERROR), true, flags: JSON_THROW_ON_ERROR);

        $result = $handler->commit($decoded, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame('Synthetic Stored After', Person::query()->findOrFail((int) $employment->person_id)->legal_name);
    }

    public function test_update_with_no_actual_field_change_is_skipped(): void
    {
        $employment = $this->employee('UP-NOOP', 'Synthetic Noop', 'noop@example.test', '13800000007');
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $normalized = $handler->normalize($this->updateRow([
            'employee_no' => 'UP-NOOP',
            'legal_name' => 'Synthetic Noop',
            'email' => 'noop@example.test',
        ]), $context);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('skipped', $result['action']);
        $this->assertSame((int) $employment->person_id, $result['entity_id']);
        $this->assertNotSame([], $result['warnings'] ?? []);
    }

    public function test_update_mode_stores_a_new_mobile_only_through_the_encrypted_cast(): void
    {
        $employment = $this->employee('UP-MOBILE', 'Synthetic Mobile', 'mobile@example.test', '13800000008');
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $handler->commit($handler->normalize($this->updateRow([
            'employee_no' => 'UP-MOBILE',
            'mobile' => '13900009999',
        ]), $context), $context);

        $rawMobile = DB::table('persons')->where('id', $employment->person_id)->value('mobile_ciphertext');
        $this->assertIsString($rawMobile);
        $this->assertNotSame('13900009999', $rawMobile);
        $this->assertStringNotContainsString('13900009999', $rawMobile);

        $person = Person::query()->findOrFail((int) $employment->person_id);
        $this->assertSame('13900009999', $person->getAttribute('mobile_ciphertext'));

        $directory = $this->app->make(\App\Modules\People\Contracts\PeopleDirectory::class);
        $this->assertSame('13900009999', $directory->personForEmployment((int) $employment->id)['mobile'] ?? null);
    }

    public function test_revise_rejects_a_missing_person_with_not_found_semantics(): void
    {
        $this->expectException(\App\Shared\Exceptions\NotFoundOrForbiddenException::class);

        $this->app->make(\App\Modules\People\Services\PersonService::class)->revise(
            999_999,
            ['legal_name' => 'Synthetic Missing Person'],
            10,
        );
    }

    public function test_update_mode_requires_an_existing_employee_number(): void
    {
        $usersBefore = DB::table('users')->count();
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'employee_no' => 'UP-MISSING-9999',
                'legal_name' => 'Synthetic Missing',
            ]), $context),
            'EMPLOYEE_NOT_FOUND',
            'employee_no',
        );

        $this->assertNoIamUserWasCreated($usersBefore);
    }

    public function test_update_mode_reports_a_missing_employee_before_rejecting_other_cells(): void
    {
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow([
                'employee_no' => 'UP-MISSING-WITH-ORG',
                'org_unit_code' => 'UP-ANY-ORG',
            ]), $context),
            'EMPLOYEE_NOT_FOUND',
            'employee_no',
        );
    }

    public function test_update_mode_rejects_every_non_profile_cell(): void
    {
        $usersBefore = DB::table('users')->count();
        $employment = $this->employee('UP-IMMUTABLE', 'Synthetic Immutable', 'immutable@example.test', '13800000004');
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $forbidden = [
            'org_unit_code' => 'UP-ANY-ORG',
            'position_code' => 'UP-ANY-POSITION',
            'hire_date' => '2026-12-01',
            'employment_type' => 'CONTRACTOR',
            'work_location' => 'Shanghai',
            'salary_minor' => '10000',
            'currency' => 'CNY',
        ];

        foreach ($forbidden as $field => $value) {
            $this->assertRowError(
                fn (): array => $handler->normalize($this->updateRow([
                    'employee_no' => 'UP-IMMUTABLE',
                    'legal_name' => 'Synthetic Rejected',
                    $field => $value,
                ]), $context),
                'IMPORT_FIELD_NOT_UPDATABLE',
                $field,
            );
        }

        $person = Person::query()->findOrFail((int) $employment->person_id);
        $this->assertSame('Synthetic Immutable', $person->legal_name);
        $this->assertNoIamUserWasCreated($usersBefore);
    }

    public function test_revision_audit_is_limited_to_changed_fields_and_never_identity_data(): void
    {
        $employment = $this->employee(
            'UP-AUDIT',
            'Synthetic Audit Before',
            'audit@example.test',
            '13800000005',
            'UP-SECRET-IDENTITY-1',
        );
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $handler->commit($handler->normalize($this->updateRow([
            'employee_no' => 'UP-AUDIT',
            'legal_name' => 'Synthetic Audit After',
        ]), $context), $context);

        $event = DB::table('audit_events')->where('action', 'people.person.revised')->first();
        $this->assertNotNull($event);
        $before = json_decode((string) $event->before_json, true, flags: JSON_THROW_ON_ERROR);
        $after = json_decode((string) $event->after_json, true, flags: JSON_THROW_ON_ERROR);

        $this->assertSame(['legal_name'], array_keys((array) $before));
        $this->assertSame(['legal_name'], array_keys((array) $after));
        $this->assertSame('Synthetic Audit Before', $before['legal_name']);
        $this->assertSame('Synthetic Audit After', $after['legal_name']);

        $rawAudit = (string) $event->before_json.(string) $event->after_json;
        $this->assertStringNotContainsString('UP-SECRET-IDENTITY-1', $rawAudit);
        $this->assertStringNotContainsString('id_number', $rawAudit);

        $person = Person::query()->findOrFail((int) $employment->person_id);
        $this->assertSame('UP-SECRET-IDENTITY-1', $person->getAttribute('id_number_ciphertext'));
    }

    public function test_contact_revision_audit_contains_only_presence_flags(): void
    {
        $beforeEmail = 'contact-audit-before@example.test';
        $beforeMobile = '13800000021';
        $afterEmail = 'contact-audit-after@example.test';
        $afterMobile = '13900000022';
        $this->employee('UP-CONTACT-AUDIT', 'Synthetic Contact Audit', $beforeEmail, $beforeMobile);
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $handler->commit($handler->normalize($this->updateRow([
            'employee_no' => 'UP-CONTACT-AUDIT',
            'email' => $afterEmail,
            'mobile' => $afterMobile,
        ]), $context), $context);

        $event = DB::table('audit_events')->where('action', 'people.person.revised')->first();
        $this->assertNotNull($event);
        $before = json_decode((string) $event->before_json, true, flags: JSON_THROW_ON_ERROR);
        $after = json_decode((string) $event->after_json, true, flags: JSON_THROW_ON_ERROR);

        $this->assertSame(['email_present' => true, 'mobile_present' => true], $before);
        $this->assertSame(['email_present' => true, 'mobile_present' => true], $after);
        $this->assertArrayNotHasKey('email', $before);
        $this->assertArrayNotHasKey('mobile', $before);
        $this->assertArrayNotHasKey('email', $after);
        $this->assertArrayNotHasKey('mobile', $after);

        $serializedAudit = (string) $event->before_json
            .(string) $event->after_json
            .(string) $event->metadata_json;

        foreach ([$beforeEmail, $beforeMobile, $afterEmail, $afterMobile] as $plaintext) {
            $this->assertStringNotContainsString($plaintext, $serializedAudit);
        }
    }

    public function test_create_mode_still_submits_the_onboarding_case(): void
    {
        $usersBefore = DB::table('users')->count();
        $org = $this->scenario()->orgUnit('UP-CREATE-ORG');
        $drafts = new class implements OnboardingDraftStore
        {
            public function reserve(string $employeeNo, string $idempotencyKey, array $person, int $actorUserId): array
            {
                return [
                    'draft_id' => 501,
                    'employee_no' => $employeeNo,
                    'case_id' => null,
                    'idempotency_key' => $idempotencyKey,
                    'status' => 'PENDING',
                    'replayed' => false,
                ];
            }

            public function attachCase(int $draftId, int $caseId): void {}

            public function releaseForCase(int $caseId, int $actorUserId): void {}

            public function displayNamesForCases(array $draftIdsByCaseId): array
            {
                return [];
            }

            public function personFor(int $draftId): array
            {
                return [];
            }

            public function markConsumed(int $draftId): void {}
        };
        $onboarding = new class implements OnboardingCaseCommand
        {
            /** @var list<array<string, mixed>> */
            public array $submissions = [];

            public function submit(int $actorUserId, array $payload, string $idempotencyKey, string $businessDate): array
            {
                $this->submissions[] = $payload;

                return [
                    'case_id' => 321,
                    'case_no' => 'CASE-321',
                    'case_type' => 'ONBOARDING',
                    'application_status' => 'SUBMITTED',
                    'effect_status' => 'PENDING',
                    'canonical_endpoint' => '/v1/lifecycle/onboarding',
                    'replayed' => false,
                ];
            }
        };

        $this->app->instance(OnboardingDraftStore::class, $drafts);
        $this->app->instance(OnboardingCaseCommand::class, $onboarding);

        $context = $this->contextWithMode('create');
        $handler = $this->employeeHandler();
        $normalized = $handler->normalize([
            'employee_no' => 'UP-CREATE-0001',
            'legal_name' => 'Synthetic Created',
            'org_unit_code' => (string) $org->code,
            'position_code' => '',
            'hire_date' => '2026-12-01',
            'employment_type' => 'FULL_TIME',
            'work_location' => '',
            'salary_minor' => '',
            'currency' => '',
            'email' => '',
            'mobile' => '',
        ], $context);

        $this->assertSame('new', $handler->classify($normalized, $context)['action']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('new', $result['action']);
        $this->assertSame('onboarding_case', $result['entity_type']);
        $this->assertSame(321, $result['entity_id']);
        $this->assertCount(1, $onboarding->submissions);
        $this->assertSame('UP-CREATE-0001', $onboarding->submissions[0]['employee_no'] ?? null);
        $this->assertNoIamUserWasCreated($usersBefore);
    }

    public function test_update_mode_accepts_create_template_values_that_match_the_existing_employee(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('UP-CURRENT-ORG', null, 'Synthetic Current Org');
        $employment = $scenario->employment(
            $scenario->person(['legal_name' => 'Synthetic Repeating']),
            'UP-REPEAT',
        );
        $scenario->assignment($employment, $org);
        $context = $this->contextWithMode('update');
        $handler = $this->employeeHandler();

        $normalized = $handler->normalize($this->updateRow([
            'employee_no' => 'UP-REPEAT',
            'legal_name' => 'Synthetic Repeating After',
            'org_unit_code' => 'UP-CURRENT-ORG',
            'hire_date' => '2026-01-01',
            'employment_type' => 'FULL_TIME',
        ]), $context);

        $this->assertSame('update', $handler->classify($normalized, $context)['action']);
        $this->assertArrayNotHasKey('org_unit_code', $normalized);
    }

    private function employeeHandler(): EmployeeImportHandler
    {
        return app(EmployeeImportHandler::class);
    }

    private function employee(
        string $employeeNo,
        string $name,
        string $email,
        string $mobile,
        ?string $idNumber = null,
    ): Employment {
        $scenario = $this->scenario();
        $personOverrides = [
            'legal_name' => $name,
            'email' => $email,
            'mobile' => $mobile,
        ];

        if ($idNumber !== null) {
            $personOverrides['id_number'] = $idNumber;
        }

        return $scenario->employment($scenario->person($personOverrides), $employeeNo);
    }

    /**
     * @param  array<string, string>  $overrides
     * @return array<string, string>
     */
    private function updateRow(array $overrides = []): array
    {
        return array_merge([
            'employee_no' => 'UP-0001',
            'legal_name' => '',
            'email' => '',
            'mobile' => '',
            'org_unit_code' => '',
            'position_code' => '',
            'hire_date' => '',
            'employment_type' => '',
            'work_location' => '',
            'salary_minor' => '',
            'currency' => '',
        ], $overrides);
    }

    private function assertNoIamUserWasCreated(int $usersBefore): void
    {
        $this->assertSame($usersBefore, DB::table('users')->count(), 'Employee import must never create an IAM user.');
        $this->assertSame(0, DB::table('employment_user_links')->count(), 'Employee import must never link an IAM account.');
    }

    private function assertRowError(callable $callback, string $code, string $field): void
    {
        try {
            $callback();
        } catch (ImportRowException $exception) {
            $this->assertSame($code, $exception->errorCode);
            $this->assertSame($field, $exception->field);
            $this->assertNotSame('', $exception->getMessage());

            return;
        }

        $this->fail("Expected ImportRowException {$code} on {$field}.");
    }
}
