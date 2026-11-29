<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\People\Imports\ContractImportHandler;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\People\Services\ContractLifecycleService;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Shared\Exceptions\ConflictException;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

final class ContractUpdateImportTest extends PeopleTestCase
{
    public function test_update_mode_amends_a_draft_contract_and_appends_an_amendment_version(): void
    {
        $usersBefore = DB::table('users')->count();
        [$employment, $contract] = $this->contractFixture('UP-CT-0001', 'UP-C-0001', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $normalized = $handler->normalize($this->updateRow($employment, $contract, [
            'end_date' => '2027-06-30',
        ]), $context);

        $creationVersion = EmploymentContractVersion::query()
            ->where('contract_id', (int) $contract->id)
            ->where('change_type', 'CREATION')
            ->firstOrFail();
        $creationVersionId = (int) $creationVersion->id;
        $creationSnapshot = $creationVersion->snapshot_json;
        $this->assertIsArray($creationSnapshot);
        $this->assertSame('2026-12-31', $creationSnapshot['end_date']);

        $before = $this->businessCounts();
        $preview = $handler->classify($normalized, $context);

        $this->assertSame('update', $preview['action']);
        $this->assertSame('2026-12-31', $preview['summary']['old']['end_date']);
        $this->assertSame('2027-06-30', $preview['summary']['new']['end_date']);
        $this->assertSame($before, $this->businessCounts(), 'An update preview must not write business tables.');

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame('employment_contract', $result['entity_type']);
        $this->assertSame((int) $contract->id, $result['entity_id']);

        $stored = EmploymentContract::query()->findOrFail((int) $contract->id);
        $this->assertSame('2027-06-30', (string) $stored->end_date);
        $this->assertSame('DRAFT', (string) $stored->status);
        // The amendment changes the current end date, but it does not rewrite
        // the contract's identity facts or remove the original row.
        $this->assertSame((string) $contract->contract_no, (string) $stored->contract_no);
        $this->assertSame((string) $contract->contract_type, (string) $stored->contract_type);
        $this->assertSame((string) $contract->start_date, (string) $stored->start_date);
        $this->assertSame((int) $contract->employment_id, (int) $stored->employment_id);

        $versions = EmploymentContractVersion::query()
            ->where('contract_id', (int) $contract->id)
            ->orderBy('document_version')
            ->get();

        $this->assertSame(['CREATION', 'AMENDMENT'], $versions->pluck('change_type')->all());

        // The earlier CREATION evidence is untouched; the amendment is a new
        // immutable row rather than a rewrite of the original version.
        $reloadedCreation = EmploymentContractVersion::query()->findOrFail($creationVersionId);
        $this->assertSame($creationSnapshot, $reloadedCreation->snapshot_json);
        $this->assertSame(1, $reloadedCreation->document_version);

        $amendment = $versions->last();
        $this->assertInstanceOf(EmploymentContractVersion::class, $amendment);
        $this->assertNotSame($creationVersionId, (int) $amendment->id);
        $this->assertSame(2, (int) $amendment->document_version);
        $snapshot = $amendment->snapshot_json;
        $this->assertIsArray($snapshot);
        $this->assertSame('2027-06-30', $snapshot['changes']['end_date']);
        $this->assertSame('2026-12-31', $snapshot['before']['end_date']);
        $this->assertSame('2027-06-30', $snapshot['after']['end_date']);
        $this->assertNoIamUserWasCreated($usersBefore);
    }

    public function test_update_mode_changes_terms_summary_through_the_append_only_ledger(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-TERMS', 'UP-C-TERMS', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $normalized = $handler->normalize($this->updateRow($employment, $contract, [
            'terms_summary' => '合成更新后的合同条款。',
        ]), $context);

        $this->assertSame('合成更新后的合同条款。', $handler->classify($normalized, $context)['summary']['new']['terms_summary']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame(
            '合成更新后的合同条款。',
            (string) DB::table('employment_contracts')->where('id', $contract->id)->value('terms_summary'),
        );

        $amendment = EmploymentContractVersion::query()
            ->where('contract_id', (int) $contract->id)
            ->where('change_type', 'AMENDMENT')
            ->firstOrFail();

        $snapshot = $amendment->snapshot_json;
        $this->assertIsArray($snapshot);
        $this->assertSame('合成更新后的合同条款。', $snapshot['changes']['terms_summary']);
        $this->assertSame('合成原合同条款。', $snapshot['before']['terms_summary']);
    }

    public function test_blank_end_date_leaves_the_existing_end_date_unchanged(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-BLANK', 'UP-C-BLANK', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $normalized = $handler->normalize($this->updateRow($employment, $contract, [
            'end_date' => '   ',
        ]), $context);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('skipped', $result['action']);
        $this->assertSame('employment_contract', $result['entity_type']);
        $this->assertSame((int) $contract->id, $result['entity_id']);
        $this->assertNotSame([], $result['warnings'] ?? []);
        $this->assertSame(
            '2026-12-31',
            (string) DB::table('employment_contracts')->where('id', $contract->id)->value('end_date'),
        );
        $this->assertSame(1, EmploymentContractVersion::query()->where('contract_id', (int) $contract->id)->count());
    }

    public function test_explicit_clear_of_a_fixed_term_end_date_is_rejected(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-CLEAR', 'UP-C-CLEAR', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $normalized = $handler->normalize($this->updateRow($employment, $contract, [
            'end_date' => '__CLEAR__',
        ]), $context);

        $this->assertSame('clear', $handler->classify($normalized, $context)['summary']['new']['end_date']);

        // Draft amendment must enforce the same fixed-term invariant as
        // create: a FIXED_TERM contract always has an end date.
        $this->assertRowError(
            fn (): array => $handler->commit($normalized, $context),
            'CONTRACT_END_REQUIRED',
            'end_date',
        );

        $this->assertSame(
            '2026-12-31',
            (string) DB::table('employment_contracts')->where('id', $contract->id)->value('end_date'),
        );
        $this->assertSame(1, EmploymentContractVersion::query()->where('contract_id', (int) $contract->id)->count());
    }

    public function test_explicit_clear_clears_the_nullable_end_date_on_an_open_ended_contract(): void
    {
        [$employment, $contract] = $this->contractFixture(
            'UP-CT-CLEAR-OPEN',
            'UP-C-CLEAR-OPEN',
            'DRAFT',
            ['contract_type' => 'OPEN_ENDED'],
        );
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $normalized = $handler->normalize($this->updateRow($employment, $contract, [
            'end_date' => '__CLEAR__',
        ]), $context);

        $this->assertSame('clear', $handler->classify($normalized, $context)['summary']['new']['end_date']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $this->assertNull(DB::table('employment_contracts')->where('id', $contract->id)->value('end_date'));
        $this->assertDatabaseHas('employment_contract_versions', [
            'contract_id' => (int) $contract->id,
            'change_type' => 'AMENDMENT',
        ]);
    }

    public function test_explicit_clear_on_a_required_template_field_is_rejected(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-REQUIRED-CLEAR', 'UP-C-REQUIRED-CLEAR', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        // contract_type is required, so the shared clear-marker contract must
        // reject it before any non-updatable comparison can silently ignore it.
        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow($employment, $contract, [
                'contract_type' => '__CLEAR__',
            ]), $context),
            'IMPORT_CLEAR_NOT_ALLOWED',
            'contract_type',
        );
    }

    public function test_update_mode_rejects_an_active_contract(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-ACTIVE', 'UP-C-ACTIVE', 'ACTIVE');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $normalized = $handler->normalize($this->updateRow($employment, $contract), $context);

        $this->assertRowError(
            fn (): array => $handler->classify($normalized, $context),
            'CONTRACT_NOT_DRAFT',
            'contract_no',
        );
        $this->assertSame(1, EmploymentContractVersion::query()->where('contract_id', (int) $contract->id)->count());
    }

    public function test_update_mode_rejects_an_unknown_contract_number(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-KNOWN', 'UP-C-KNOWN', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow($employment, $contract, [
                'contract_no' => 'UP-CT-MISSING',
            ]), $context),
            'CONTRACT_NOT_FOUND',
            'contract_no',
        );
    }

    public function test_update_mode_rejects_real_changes_to_employee_type_or_start_date(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-IDENTITY', 'UP-C-IDENTITY', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow($employment, $contract, [
                'employee_no' => 'UP-C-OTHER',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'employee_no',
        );

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow($employment, $contract, [
                'contract_type' => 'OPEN_ENDED',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'contract_type',
        );

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow($employment, $contract, [
                'start_date' => '2026-02-01',
            ]), $context),
            'IMPORT_FIELD_NOT_UPDATABLE',
            'start_date',
        );
    }

    public function test_update_mode_rejects_real_changes_to_other_create_template_facts(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-OTHER-FACTS', 'UP-C-OTHER-FACTS', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        foreach ([
            'signed_on' => '2025-12-21',
            'work_location' => '不相同的工作地点',
            'probation_end_date' => '2026-05-01',
        ] as $field => $value) {
            $this->assertRowError(
                fn (): array => $handler->normalize($this->updateRow($employment, $contract, [
                    $field => $value,
                ]), $context),
                'IMPORT_FIELD_NOT_UPDATABLE',
                $field,
            );
        }
    }

    public function test_update_mode_rejects_an_end_date_not_after_the_start_date(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-DATE-RANGE', 'UP-C-DATE-RANGE', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $this->assertRowError(
            fn (): array => $handler->normalize($this->updateRow($employment, $contract, [
                'end_date' => '2026-01-01',
            ]), $context),
            'CONTRACT_DATE_RANGE',
            'end_date',
        );
    }

    public function test_template_repeating_current_identity_and_optional_facts_is_accepted(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-REPEAT', 'UP-C-REPEAT', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $normalized = $handler->normalize($this->updateRow($employment, $contract, [
            'employee_no' => (string) $employment->employee_no,
            'contract_type' => (string) $contract->contract_type,
            'start_date' => (string) $contract->start_date,
            'signed_on' => '2025-12-20',
            'work_location' => '上海合成办公室',
            'probation_end_date' => '2026-04-01',
            'terms_summary' => '合成重复当前身份字段后的更新条款。',
        ]), $context);

        $this->assertSame('update', $handler->classify($normalized, $context)['action']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('update', $result['action']);
        $stored = EmploymentContract::query()->findOrFail((int) $contract->id);
        $this->assertSame('FIXED_TERM', (string) $stored->contract_type);
        $this->assertSame('2026-01-01', (string) $stored->start_date);
        $this->assertSame('合成重复当前身份字段后的更新条款。', (string) $stored->terms_summary);
    }

    public function test_update_intents_survive_the_platform_json_round_trip(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-ROUNDTRIP', 'UP-C-ROUNDTRIP', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $normalized = $handler->normalize($this->updateRow($employment, $contract, [
            'end_date' => '2027-03-31',
        ]), $context);

        /** @var array<string, mixed> $decoded */
        $decoded = json_decode(json_encode($normalized, JSON_THROW_ON_ERROR), true, flags: JSON_THROW_ON_ERROR);

        $result = $handler->commit($decoded, $context);

        $this->assertSame('update', $result['action']);
        $this->assertSame(
            '2027-03-31',
            (string) DB::table('employment_contracts')->where('id', $contract->id)->value('end_date'),
        );
    }

    public function test_commit_rechecks_draft_status_before_writing(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-RECHECK', 'UP-C-RECHECK', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $normalized = $handler->normalize($this->updateRow($employment, $contract, [
            'end_date' => '2027-09-30',
        ]), $context);

        $this->assertSame('update', $handler->classify($normalized, $context)['action']);

        // Simulate a concurrent lifecycle transition after preview.
        $contract->forceFill(['status' => 'ACTIVE'])->save();

        $this->assertRowError(
            fn (): array => $handler->commit($normalized, $context),
            'CONTRACT_NOT_DRAFT',
            'contract_no',
        );
        $this->assertSame(
            '2026-12-31',
            (string) DB::table('employment_contracts')->where('id', $contract->id)->value('end_date'),
        );
    }

    public function test_commit_rechecks_draft_status_even_when_no_field_changed(): void
    {
        [$employment, $contract] = $this->contractFixture('UP-CT-RECHECK-NOOP', 'UP-C-RECHECK-NOOP', 'DRAFT');
        $context = $this->contextWithMode('update');
        $handler = $this->contractHandler();

        $normalized = $handler->normalize($this->updateRow($employment, $contract), $context);

        $contract->forceFill(['status' => 'ACTIVE'])->save();

        $this->assertRowError(
            fn (): array => $handler->commit($normalized, $context),
            'CONTRACT_NOT_DRAFT',
            'contract_no',
        );
    }

    public function test_owning_draft_amendment_command_rechecks_status_under_its_lock(): void
    {
        [, $contract] = $this->contractFixture('UP-CT-SERVICE', 'UP-C-SERVICE', 'ACTIVE');

        try {
            app(ContractLifecycleService::class)->amendDraft(
                (int) $contract->id,
                ['end_date' => '2027-12-31'],
                '合成服务重检',
                10,
            );
            $this->fail('The owning draft amendment command must reject a non-draft contract.');
        } catch (ConflictException $exception) {
            $this->assertSame('CONTRACT_NOT_DRAFT', (string) ($exception->details()['reason'] ?? ''));
        }

        $this->assertSame(
            '2026-12-31',
            (string) DB::table('employment_contracts')->where('id', $contract->id)->value('end_date'),
        );
    }

    public function test_draft_amendment_command_rejects_fields_outside_the_import_allowlist(): void
    {
        [, $contract] = $this->contractFixture('UP-CT-SURFACE', 'UP-C-SURFACE', 'DRAFT');

        // The HTTP amend surface accepts more fields than import does. The
        // draft command is intentionally narrowed to the import allowlist.
        try {
            app(ContractLifecycleService::class)->amendDraft(
                (int) $contract->id,
                ['work_location' => '不应允许的导入更新'],
                '合成越权字段',
                10,
            );
            $this->fail('The draft amendment command must reject fields outside the import allowlist.');
        } catch (\App\Shared\Exceptions\ValidationException $exception) {
            $this->assertStringContainsString(
                'Unsupported draft contract amendment field(s): work_location',
                (string) (($exception->details()['fields']['changes'][0] ?? null)),
            );
        }

        $this->assertSame(
            '上海合成办公室',
            (string) DB::table('employment_contracts')->where('id', $contract->id)->value('work_location'),
        );
        $this->assertSame(0, EmploymentContractVersion::query()->where('contract_id', (int) $contract->id)->where('change_type', 'AMENDMENT')->count());
    }

    public function test_create_mode_still_creates_a_contract_without_an_iam_user(): void
    {
        $usersBefore = DB::table('users')->count();
        $scenario = $this->scenario();
        $employment = $scenario->employment(
            $scenario->person(['legal_name' => '合成创建合同员工']),
            'UP-C-CREATE',
        );
        $scenario->assignment($employment, $scenario->orgUnit('UP-ORG-CREATE'));
        $context = $this->contextWithMode('create');
        $handler = $this->contractHandler();

        $normalized = $handler->normalize([
            'employee_no' => 'UP-C-CREATE',
            'contract_no' => 'UP-CT-CREATE',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'signed_on' => '2025-12-20',
            'terms_summary' => '合成创建合同条款。',
            'work_location' => '上海合成办公室',
            'probation_end_date' => '2026-04-01',
        ], $context);

        $this->assertSame('new', $handler->classify($normalized, $context)['action']);

        $result = $handler->commit($normalized, $context);

        $this->assertSame('new', $result['action']);
        $this->assertSame('employment_contract', $result['entity_type']);
        $this->assertDatabaseHas('employment_contracts', [
            'id' => $result['entity_id'],
            'contract_no' => 'UP-CT-CREATE',
            'status' => 'ACTIVE',
            'version' => 1,
            'source_type' => 'IMPORT',
        ]);
        $this->assertNoIamUserWasCreated($usersBefore);
    }

    private function contractHandler(): ContractImportHandler
    {
        return app(ContractImportHandler::class);
    }

    /**
     * @param  array<string, string>  $overrides
     * @return array{0: Employment, 1: EmploymentContract}
     */
    private function contractFixture(string $contractNo, string $employeeNo, string $status, array $overrides = []): array
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment(
            $scenario->person(['legal_name' => '合成合同员工 '.$employeeNo]),
            $employeeNo,
        );
        $scenario->assignment($employment, $scenario->orgUnit('ORG-'.$employeeNo));

        $response = $this->postJson('/v1/employments/'.$employment->id.'/contracts', array_merge([
            'contract_no' => $contractNo,
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'signed_on' => '2025-12-20',
            'terms_summary' => '合成原合同条款。',
            'work_location' => '上海合成办公室',
            'probation_end_date' => '2026-04-01',
            'status' => $status,
        ], $overrides), ['Idempotency-Key' => 'create-'.$contractNo])->assertCreated();

        $contract = EmploymentContract::query()->findOrFail((int) $response->json('data.id'));

        return [$employment, $contract];
    }

    /**
     * @param  array<string, string>  $overrides
     * @return array<string, string>
     */
    private function updateRow(Employment $employment, EmploymentContract $contract, array $overrides = []): array
    {
        return array_merge([
            'employee_no' => (string) $employment->employee_no,
            'contract_no' => (string) $contract->contract_no,
            'contract_type' => (string) $contract->contract_type,
            'start_date' => (string) $contract->start_date,
            'end_date' => '',
            'signed_on' => '',
            'terms_summary' => '',
            'work_location' => '',
            'probation_end_date' => '',
        ], $overrides);
    }

    /**
     * @return array<string, int>
     */
    private function businessCounts(): array
    {
        return [
            'employment_contracts' => (int) DB::table('employment_contracts')->count(),
            'employment_contract_versions' => (int) DB::table('employment_contract_versions')->count(),
            'audit_events' => (int) DB::table('audit_events')->count(),
            'outbox_events' => (int) DB::table('outbox_events')->count(),
        ];
    }

    private function assertNoIamUserWasCreated(int $usersBefore): void
    {
        $this->assertSame($usersBefore, DB::table('users')->count(), 'Contract import must never create an IAM user.');
        $this->assertSame(0, DB::table('employment_user_links')->count(), 'Contract import must never link an IAM account.');
    }

    private function assertRowError(callable $callback, string $code, string $field): void
    {
        try {
            $callback();
            $this->fail('Expected an ImportRowException.');
        } catch (ImportRowException $exception) {
            $this->assertSame($code, $exception->errorCode);
            $this->assertSame($field, $exception->field);
            $this->assertNotSame('', $exception->getMessage());
        }
    }
}
