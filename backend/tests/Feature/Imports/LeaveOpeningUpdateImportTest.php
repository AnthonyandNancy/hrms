<?php

declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Time\Imports\LeaveOpeningImportHandler;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeaveType;
use App\Modules\Time\Services\LeaveBalanceService;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;
use Tests\Support\TestPrincipal;

/**
 * Leave-opening import update mode.
 *
 * Opening GRANT rows are append-only history. An update appends an ADJUST (or
 * a REVERSE + replacement GRANT when the effective date moves); it never
 * mutates the original GRANT.
 */
final class LeaveOpeningUpdateImportTest extends PeopleTestCase
{
    private LeaveOpeningImportHandler $handler;

    protected function setUp(): void
    {
        parent::setUp();

        $this->handler = app(LeaveOpeningImportHandler::class);
    }

    public function test_update_adjusts_the_opening_via_an_append_only_entry_and_keeps_the_original_grant(): void
    {
        $employment = $this->employee('0007', 'Synthetic Leave Opening Update');
        $type = $this->leaveType();
        $createContext = $this->context('create', jobId: 77);
        $updateContext = $this->context('update', jobId: 9002);

        $grant = $this->createOpening($createContext);
        $grantBefore = (array) DB::table('leave_ledger_entries')->where('id', $grant->id)->first();

        $normalized = $this->handler->normalize($this->updateRow([
            'opening_minutes' => '4800',
            'reason' => '期初余额更正',
        ]), $updateContext);

        $preview = $this->handler->classify($normalized, $updateContext);

        $this->assertSame('update', $preview['action']);
        $this->assertSame(2400, $preview['summary']['old']['opening_minutes']);
        $this->assertSame(4800, $preview['summary']['new']['opening_minutes']);
        $this->assertSame('2026-10-01', $preview['summary']['new']['effective_on']);
        $this->assertSame(1, LeaveLedgerEntry::query()->count(), 'Preview must not append a ledger entry.');

        $result = $this->handler->commit($normalized, $updateContext);

        $this->assertSame('update', $result['action']);
        $this->assertSame('leave_ledger_entry', $result['entity_type']);
        $this->assertNotSame((int) $grant->id, (int) $result['entity_id']);

        $adjustment = LeaveLedgerEntry::query()->findOrFail((int) $result['entity_id']);
        $this->assertSame('ADJUST', (string) $adjustment->account);
        $this->assertSame(2400, (int) $adjustment->quantity_minutes);
        $this->assertSame('IMPORT', (string) $adjustment->source_type);
        $this->assertSame('2026-10-01', \Carbon\CarbonImmutable::parse((string) $adjustment->effective_on)->format('Y-m-d'));

        $this->assertSame(
            $grantBefore,
            (array) DB::table('leave_ledger_entries')->where('id', $grant->id)->first(),
            'The original opening GRANT must remain byte-identical.',
        );

        $balance = app(LeaveBalanceService::class)->forType(
            (int) $employment->id,
            (int) $type->id,
            '2026-11-30',
        );
        $this->assertSame(2400, $balance['granted']);
        $this->assertSame(2400, $balance['adjusted']);
        $this->assertSame(4800, $balance['balance']);
        $this->assertSame(4800, $balance['available']);
    }

    public function test_replay_with_the_same_import_job_does_not_append_a_second_adjustment(): void
    {
        $this->employee('0007', 'Synthetic Leave Opening Replay');
        $this->leaveType();
        $updateContext = $this->context('update', jobId: 9003);
        $this->createOpening($this->context('create', jobId: 78));

        $normalized = $this->handler->normalize($this->updateRow([
            'opening_minutes' => '4800',
        ]), $updateContext);

        $first = $this->handler->commit($normalized, $updateContext);
        $second = $this->handler->commit($normalized, $updateContext);

        $this->assertSame((int) $first['entity_id'], (int) $second['entity_id']);
        $this->assertSame(2, LeaveLedgerEntry::query()->count());
        $this->assertSame(1, LeaveLedgerEntry::query()->where('account', 'ADJUST')->count());
    }

    public function test_blank_minutes_and_date_leave_the_opening_unchanged(): void
    {
        $this->employee('0007', 'Synthetic Leave Opening Blank');
        $this->leaveType();
        $grant = $this->createOpening($this->context('create', jobId: 83));
        $grantBefore = (array) DB::table('leave_ledger_entries')->where('id', $grant->id)->first();
        $updateContext = $this->context('update', jobId: 9008);

        $normalized = $this->handler->normalize($this->updateRow(), $updateContext);
        $preview = $this->handler->classify($normalized, $updateContext);

        $this->assertSame('update', $preview['action']);
        $this->assertSame(2400, $preview['summary']['old']['opening_minutes']);
        $this->assertSame(2400, $preview['summary']['new']['opening_minutes']);
        $this->assertSame('2026-10-01', $preview['summary']['new']['effective_on']);

        $result = $this->handler->commit($normalized, $updateContext);

        $this->assertSame('skipped', $result['action']);
        $this->assertSame((int) $grant->id, (int) $result['entity_id']);
        $this->assertSame(1, LeaveLedgerEntry::query()->count());
        $this->assertSame(
            $grantBefore,
            (array) DB::table('leave_ledger_entries')->where('id', $grant->id)->first(),
        );
    }

    public function test_a_later_update_job_adjusts_from_the_current_opening_not_the_original_grant(): void
    {
        $employment = $this->employee('0007', 'Synthetic Leave Opening Sequential');
        $type = $this->leaveType();
        $this->createOpening($this->context('create', jobId: 84));

        $firstContext = $this->context('update', jobId: 9009);
        $firstNormalized = $this->handler->normalize($this->updateRow(['opening_minutes' => '4800']), $firstContext);
        $first = $this->handler->commit($firstNormalized, $firstContext);

        $this->assertDatabaseHas('leave_ledger_entries', [
            'account' => 'ADJUST',
            'quantity_minutes' => 2400,
        ]);

        $secondContext = $this->context('update', jobId: 9010);
        $secondNormalized = $this->handler->normalize(
            $this->updateRow(['opening_minutes' => '6000']),
            $secondContext,
        );
        $preview = $this->handler->classify($secondNormalized, $secondContext);

        $this->assertSame(4800, $preview['summary']['old']['opening_minutes']);
        $this->assertSame(6000, $preview['summary']['new']['opening_minutes']);

        $second = $this->handler->commit($secondNormalized, $secondContext);
        $adjustment = LeaveLedgerEntry::query()->findOrFail((int) $second['entity_id']);

        $this->assertSame('ADJUST', (string) $adjustment->account);
        $this->assertSame(1200, (int) $adjustment->quantity_minutes);
        $this->assertSame(3, LeaveLedgerEntry::query()->count());
        $this->assertNotSame((int) $first['entity_id'], (int) $second['entity_id']);

        $balance = app(LeaveBalanceService::class)->forType(
            (int) $employment->id,
            (int) $type->id,
            '2026-11-30',
        );
        $this->assertSame(2400, $balance['granted']);
        $this->assertSame(3600, $balance['adjusted']);
        $this->assertSame(6000, $balance['balance']);
    }

    public function test_a_later_date_move_reverses_the_current_opening_not_the_original_grant(): void
    {
        $employment = $this->employee('0007', 'Synthetic Leave Opening Re-date Twice');
        $type = $this->leaveType();
        $this->createOpening($this->context('create', jobId: 85));

        $amountContext = $this->context('update', jobId: 9011);
        $this->handler->commit(
            $this->handler->normalize($this->updateRow(['opening_minutes' => '4800']), $amountContext),
            $amountContext,
        );

        $moveContext = $this->context('update', jobId: 9012);
        $normalized = $this->handler->normalize($this->updateRow([
            'opening_minutes' => '6000',
            'effective_on' => '2026-10-15',
        ]), $moveContext);
        $preview = $this->handler->classify($normalized, $moveContext);

        $this->assertSame(4800, $preview['summary']['old']['opening_minutes']);
        $this->assertSame('2026-10-01', $preview['summary']['old']['effective_on']);

        $result = $this->handler->commit($normalized, $moveContext);

        $this->assertDatabaseHas('leave_ledger_entries', [
            'account' => 'REVERSE',
            'quantity_minutes' => -4800,
            'effective_on' => '2026-10-01',
        ]);
        $replacement = LeaveLedgerEntry::query()->findOrFail((int) $result['entity_id']);
        $this->assertSame('GRANT', (string) $replacement->account);
        $this->assertSame(6000, (int) $replacement->quantity_minutes);
        $this->assertSame('2026-10-15', \Carbon\CarbonImmutable::parse((string) $replacement->effective_on)->format('Y-m-d'));

        $balance = app(LeaveBalanceService::class)->forType(
            (int) $employment->id,
            (int) $type->id,
            '2026-11-30',
        );
        $this->assertSame(8400, $balance['granted']);
        $this->assertSame(2400, $balance['adjusted']);
        $this->assertSame(-4800, $balance['reversed']);
        $this->assertSame(6000, $balance['balance']);
    }

    public function test_a_second_date_move_uses_the_current_replacement_as_the_baseline(): void
    {
        $this->employee('0007', 'Synthetic Leave Opening Re-date Three');
        $this->leaveType();
        $this->createOpening($this->context('create', jobId: 86));

        $firstMove = $this->context('update', jobId: 9013);
        $this->handler->commit(
            $this->handler->normalize($this->updateRow([
                'opening_minutes' => '4800',
                'effective_on' => '2026-10-15',
            ]), $firstMove),
            $firstMove,
        );

        $secondMove = $this->context('update', jobId: 9014);
        $normalized = $this->handler->normalize($this->updateRow([
            'opening_minutes' => '6000',
            'effective_on' => '2026-11-01',
        ]), $secondMove);
        $preview = $this->handler->classify($normalized, $secondMove);

        $this->assertSame(4800, $preview['summary']['old']['opening_minutes']);
        $this->assertSame('2026-10-15', $preview['summary']['old']['effective_on']);

        $result = $this->handler->commit($normalized, $secondMove);

        $this->assertDatabaseHas('leave_ledger_entries', [
            'account' => 'REVERSE',
            'quantity_minutes' => -4800,
            'effective_on' => '2026-10-15',
        ]);
        $this->assertSame(
            '2026-11-01',
            \Carbon\CarbonImmutable::parse((string) LeaveLedgerEntry::query()
                ->findOrFail((int) $result['entity_id'])->effective_on)->format('Y-m-d'),
        );
        $this->assertSame(5, LeaveLedgerEntry::query()->count());
    }

    public function test_update_keeps_the_create_mode_minute_validation_codes(): void
    {
        $this->employee('0007', 'Synthetic Leave Opening Invalid');
        $this->leaveType();
        $this->createOpening($this->context('create', jobId: 87));
        $updateContext = $this->context('update', jobId: 9015);

        foreach ([
            '0' => 'OUT_OF_RANGE',
            '-30' => 'INVALID_INTEGER',
            '1.5' => 'INVALID_INTEGER',
            'abc' => 'INVALID_INTEGER',
        ] as $value => $code) {
            $this->assertRowError(
                fn (): array => $this->handler->normalize(
                    $this->updateRow(['opening_minutes' => $value]),
                    $updateContext,
                ),
                $code,
                'opening_minutes',
            );
        }

        $this->assertSame(1, LeaveLedgerEntry::query()->count());
    }

    public function test_clear_marker_on_opening_minutes_is_rejected(): void
    {
        $this->employee('0007', 'Synthetic Leave Opening Clear');
        $this->leaveType();
        $this->createOpening($this->context('create', jobId: 79));
        $updateContext = $this->context('update', jobId: 9004);

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow([
                'opening_minutes' => '__CLEAR__',
            ]), $updateContext),
            'IMPORT_CLEAR_NOT_ALLOWED',
            'opening_minutes',
        );

        $this->assertSame(1, LeaveLedgerEntry::query()->count());
    }

    public function test_clear_marker_on_effective_on_is_rejected(): void
    {
        $this->employee('0007', 'Synthetic Leave Opening Clear Date');
        $this->leaveType();
        $this->createOpening($this->context('create', jobId: 80));
        $updateContext = $this->context('update', jobId: 9005);

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow([
                'effective_on' => '__CLEAR__',
            ]), $updateContext),
            'IMPORT_CLEAR_NOT_ALLOWED',
            'effective_on',
        );

        $this->assertSame(1, LeaveLedgerEntry::query()->count());
    }

    public function test_missing_opening_ledger_entry_is_a_stable_row_error(): void
    {
        $this->employee('0007', 'Synthetic Leave Opening Missing');
        $this->leaveType();
        $updateContext = $this->context('update', jobId: 9006);

        $this->assertRowError(
            fn (): array => $this->handler->normalize($this->updateRow(), $updateContext),
            'LEAVE_LEDGER_ENTRY_NOT_FOUND',
            'employee_no',
        );

        $this->assertSame(0, LeaveLedgerEntry::query()->count());
    }

    public function test_moving_the_effective_date_reverses_and_replaces_the_opening_without_touching_the_grant(): void
    {
        $this->employee('0007', 'Synthetic Leave Opening Re-date');
        $this->leaveType();
        $grant = $this->createOpening($this->context('create', jobId: 81));
        $grantBefore = (array) DB::table('leave_ledger_entries')->where('id', $grant->id)->first();
        $updateContext = $this->context('update', jobId: 9007);

        $normalized = $this->handler->normalize($this->updateRow([
            'opening_minutes' => '4800',
            'effective_on' => '2026-10-15',
        ]), $updateContext);

        $result = $this->handler->commit($normalized, $updateContext);

        $this->assertSame('update', $result['action']);
        $this->assertSame('leave_ledger_entry', $result['entity_type']);

        $this->assertSame(
            $grantBefore,
            (array) DB::table('leave_ledger_entries')->where('id', $grant->id)->first(),
            'The original opening GRANT must remain byte-identical.',
        );
        $this->assertDatabaseHas('leave_ledger_entries', [
            'account' => 'REVERSE',
            'quantity_minutes' => -2400,
            'effective_on' => '2026-10-01',
        ]);
        $replacement = LeaveLedgerEntry::query()->findOrFail((int) $result['entity_id']);
        $this->assertSame('GRANT', (string) $replacement->account);
        $this->assertSame(4800, (int) $replacement->quantity_minutes);
        $this->assertSame('2026-10-15', \Carbon\CarbonImmutable::parse((string) $replacement->effective_on)->format('Y-m-d'));
    }

    public function test_create_mode_still_grants_an_opening_balance(): void
    {
        $employment = $this->employee('0007', 'Synthetic Leave Opening Create');
        $type = $this->leaveType();
        $createContext = $this->context('create', jobId: 82);

        $normalized = $this->handler->normalize($this->leaveOpeningRow(), $createContext);
        $this->assertSame('new', $this->handler->classify($normalized, $createContext)['action']);

        $result = $this->handler->commit($normalized, $createContext);

        $this->assertSame('new', $result['action']);
        $this->assertSame('leave_ledger_entry', $result['entity_type']);
        $this->assertDatabaseHas('leave_ledger_entries', [
            'id' => (int) $result['entity_id'],
            'employment_id' => (int) $employment->id,
            'leave_type_id' => (int) $type->id,
            'account' => 'GRANT',
            'quantity_minutes' => 2400,
            'source_type' => 'IMPORT',
            'source_id' => 'import:82:0007:ANNUAL',
        ]);
    }

    private function createOpening(ImportContext $context): LeaveLedgerEntry
    {
        $normalized = $this->handler->normalize($this->leaveOpeningRow(), $context);
        $result = $this->handler->commit($normalized, $context);

        return LeaveLedgerEntry::query()->findOrFail((int) $result['entity_id']);
    }

    private function context(string $mode, int $jobId): ImportContext
    {
        return new ImportContext(
            principal: new TestPrincipal(userId: 901, employmentId: null),
            jobId: $jobId,
            businessDate: '2026-11-29',
            scopeHash: 'leave-opening-update-test-scope',
            mode: $mode,
        );
    }

    /**
     * @param  array<string, string>  $overrides
     * @return array<string, string>
     */
    private function updateRow(array $overrides = []): array
    {
        return array_merge([
            'employee_no' => '0007',
            'leave_type_code' => 'annual',
            'opening_minutes' => '',
            'effective_on' => '',
            'reason' => '',
        ], $overrides);
    }

    /**
     * @return array<string, string>
     */
    private function leaveOpeningRow(): array
    {
        return [
            'employee_no' => '0007',
            'leave_type_code' => 'annual',
            'opening_minutes' => '2400',
            'effective_on' => '2026-10-01',
            'reason' => '期初导入',
        ];
    }

    private function leaveType(): LeaveType
    {
        return LeaveType::query()->create([
            'code' => 'ANNUAL',
            'name' => '年假',
            'is_statutory' => false,
            'is_annual' => false,
            'unit' => 'MINUTE',
            'status' => 'ACTIVE',
            'requires_attachment' => false,
            'allow_negative' => false,
            'version' => 1,
        ]);
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function employee(string $employeeNo, string $name, array $overrides = []): \App\Modules\People\Models\Employment
    {
        $scenario = $this->scenario();
        $person = $scenario->person(['legal_name' => $name]);
        $employment = $scenario->employment($person, $employeeNo, $overrides);
        $org = $scenario->orgUnit('ORG-'.$employeeNo);
        $scenario->assignment($employment, $org);

        return $employment;
    }

    /**
     * @param  callable(): array<string, mixed>  $operation
     */
    private function assertRowError(callable $operation, string $code, string $field): void
    {
        try {
            $operation();
            $this->fail("Expected ImportRowException {$code}.");
        } catch (ImportRowException $exception) {
            $this->assertSame($code, $exception->errorCode);
            $this->assertSame($field, $exception->field);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $exception->getMessage());
        }
    }
}
