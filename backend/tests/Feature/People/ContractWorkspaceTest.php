<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Contracts\PrincipalAuthorityReader;
use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use App\Modules\People\Http\Controllers\ContractLifecycleController;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\Platform\Models\AuditEvent;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Observability\AuditRecorder;
use Closure;
use Illuminate\Contracts\Routing\ResponseFactory;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Routing\Exceptions\StreamedResponseException;
use Illuminate\Support\Facades\DB;
use ReflectionMethod;
use RuntimeException;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Tests\Support\PeopleTestCase;
use Throwable;

final class ContractWorkspaceTest extends PeopleTestCase
{
    public function test_hr_creates_a_draft_contract_and_the_creation_is_versioned(): void
    {
        $employment = $this->employment('WS-0001');

        $created = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'WS-C-0001',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'probation_end_date' => '2026-04-01',
            'work_location' => '上海合成办公室',
            'signed_on' => '2025-12-20',
            'status' => 'DRAFT',
            'terms_summary' => 'Synthetic draft terms',
        ])->assertCreated()
            ->assertJsonPath('data.contract_no', 'WS-C-0001')
            ->assertJsonPath('data.status', 'DRAFT')
            ->assertJsonPath('data.version', 1);

        $contractId = (int) $created->json('data.id');

        $this->assertDatabaseHas('employment_contracts', [
            'id' => $contractId,
            'employment_id' => $employment->id,
            'status' => 'DRAFT',
            'version' => 1,
        ]);

        $history = $this->getJson("/v1/employment-contracts/{$contractId}/amendments")
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.change_type', 'CREATION')
            ->assertJsonPath('data.items.0.effective_from', '2026-01-01')
            ->json('data.items.0.snapshot');

        $this->assertSame('上海合成办公室', $history['work_location']);
        $this->assertSame('2026-04-01', $history['probation_end_date']);
    }

    public function test_invalid_end_date_and_probation_are_rejected_with_field_errors(): void
    {
        $employment = $this->employment('WS-0002');

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'WS-C-0002-A',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-06-01',
            'end_date' => '2026-05-01',
            'signed_on' => '2026-05-01',
        ])->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonStructure(['data' => ['fields' => ['end_date']]]);

        // Probation may not outlive the contract.
        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'WS-C-0002-B',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'probation_end_date' => '2027-01-01',
        ])->assertUnprocessable()
            ->assertJsonStructure(['data' => ['fields' => ['probation_end_date']]]);

        // Probation may also not exceed six months.
        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'WS-C-0002-C',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'probation_end_date' => '2026-08-01',
        ])->assertUnprocessable()
            ->assertJsonStructure(['data' => ['fields' => ['probation_end_date']]]);

        // Probation may not start before the contract.
        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'WS-C-0002-D',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'probation_end_date' => '2025-12-31',
        ])->assertUnprocessable()
            ->assertJsonStructure(['data' => ['fields' => ['probation_end_date']]]);

        $this->assertDatabaseCount('employment_contracts', 0);
    }

    public function test_renewal_requires_a_reason_and_appends_a_version_without_overwriting_history(): void
    {
        $employment = $this->employment('WS-0003');

        $initial = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'WS-C-0003',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'signed_on' => '2025-12-20',
            'status' => 'ACTIVE',
        ])->assertCreated();

        $initialId = (int) $initial->json('data.id');

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'WS-C-0004-NO-REASON',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2027-01-01',
            'end_date' => '2027-12-31',
            'renewal_of_contract_id' => $initialId,
        ])->assertUnprocessable()
            ->assertJsonStructure(['data' => ['fields' => ['reason']]]);

        $renewal = $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'WS-C-0004',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2027-01-01',
            'end_date' => '2027-12-31',
            'signed_on' => '2026-12-15',
            'status' => 'ACTIVE',
            'renewal_of_contract_id' => $initialId,
            'reason' => 'Synthetic renewal reason',
        ])->assertCreated()
            ->assertJsonPath('data.version', 2)
            ->assertJsonPath('data.previous_contract_id', $initialId);

        $renewalId = (int) $renewal->json('data.id');

        $this->assertDatabaseHas('employment_contracts', [
            'id' => $initialId,
            'status' => 'RENEWED',
            'renewed_by_id' => $renewalId,
            'contract_no' => 'WS-C-0003',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
        ]);
        $this->assertDatabaseHas('employment_contracts', [
            'id' => $renewalId,
            'previous_contract_id' => $initialId,
            'status' => 'ACTIVE',
        ]);

        $this->assertSame(2, EmploymentContractVersion::query()
            ->where('employment_id', $employment->id)
            ->count());
        $this->assertDatabaseHas('employment_contract_versions', [
            'contract_id' => $initialId,
            'change_type' => 'CREATION',
        ]);
        $this->assertDatabaseHas('employment_contract_versions', [
            'contract_id' => $renewalId,
            'change_type' => 'RENEWAL',
            'reason' => 'Synthetic renewal reason',
        ]);

        $this->getJson("/v1/employment-contracts/{$renewalId}/amendments")
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.change_type', 'RENEWAL')
            ->assertJsonPath('data.items.0.snapshot.previous_contract_id', $initialId);
    }

    public function test_terminating_a_contract_keeps_versions_and_sets_the_effective_end_date(): void
    {
        $employment = $this->employment('WS-0004');

        $contractId = (int) $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'WS-C-0005',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'signed_on' => '2025-12-20',
            'status' => 'ACTIVE',
        ])->assertCreated()->json('data.id');

        $this->postJson("/v1/employment-contracts/{$contractId}/terminate", [
            'effective_date' => '2026-09-30',
            'reason' => 'Synthetic termination',
        ], ['Idempotency-Key' => 'contract-workspace-terminate-1'])
            ->assertOk()
            ->assertJsonPath('data.contract.status', 'TERMINATED')
            ->assertJsonPath('data.contract.end_date', '2026-09-30')
            ->assertJsonPath('data.version.change_type', 'TERMINATION');

        $contract = EmploymentContract::query()->whereKey($contractId)->firstOrFail();
        $this->assertSame('2026-09-30', (string) $contract->end_date);
        $this->assertSame('2026-09-30', (string) $contract->terminated_on);
        $this->assertSame(2, EmploymentContractVersion::query()
            ->where('contract_id', $contractId)
            ->count());
        $this->assertDatabaseHas('employment_contract_versions', [
            'contract_id' => $contractId,
            'change_type' => 'CREATION',
        ]);
        $this->assertDatabaseHas('employment_contract_versions', [
            'contract_id' => $contractId,
            'change_type' => 'TERMINATION',
            'reason' => 'Synthetic termination',
        ]);
    }

    public function test_contract_creation_renewal_and_termination_are_capability_guarded(): void
    {
        $employment = $this->employment('WS-0005');

        $contractId = (int) $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'WS-C-0006',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => '2026-12-31',
            'status' => 'ACTIVE',
        ])->assertCreated()->json('data.id');

        $this->actAs(userId: 999);
        $this->actingAsUserWithCapabilities(['people.contract.read']);

        $this->postJson("/v1/employments/{$employment->id}/contracts", [
            'contract_no' => 'WS-C-0007',
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2027-01-01',
            'end_date' => '2027-12-31',
            'reason' => 'Unauthorized renewal attempt',
        ])->assertForbidden();

        $this->postJson("/v1/employment-contracts/{$contractId}/terminate", [
            'effective_date' => '2026-09-30',
            'reason' => 'Unauthorized termination attempt',
        ], ['Idempotency-Key' => 'contract-workspace-forbidden-1'])
            ->assertForbidden();

        // Reading remains allowed for the read-only role.
        $this->getJson('/v1/employments/contracts')
            ->assertOk()
            ->assertJsonPath('data.total', 1);
    }

    public function test_export_prepares_all_pages_in_one_transaction_and_does_no_work_during_transmission(): void
    {
        $employment = $this->employment('WS-EXPORT-PREPARED');
        $this->exportContracts($employment->id, 101);
        $transactionLevel = DB::connection()->transactionLevel();
        $queryLevels = [];
        DB::listen(static function (QueryExecuted $query) use (&$queryLevels): void {
            if (str_contains($query->sql, 'employment_contracts')) {
                $queryLevels[] = $query->connection->transactionLevel();
            }
        });

        $response = $this->get('/v1/employments/contracts/export?as_of=2026-11-27&page=999&page_size=1')->assertOk();
        $audit = AuditEvent::query()->where('action', 'people.contract.exported')->sole();
        $this->assertSame(['rows' => 101, 'as_of' => '2026-11-27'], $audit->after_json);
        $this->assertSame([
            'phase' => 'FILE_GENERATED',
            'filename' => 'employment-contracts-2026-11-27.csv',
        ], $audit->metadata_json);
        $this->assertNotEmpty($queryLevels);
        $this->assertSame([$transactionLevel + 1], array_values(array_unique($queryLevels)));
        $this->assertSame($transactionLevel, DB::connection()->transactionLevel());
        $queriesBeforeTransmission = count($queryLevels);
        $auditsBeforeTransmission = AuditEvent::query()->orderBy('id')->get()->toArray();

        $csv = $response->streamedContent();

        $this->assertSame(101, substr_count($csv, 'WS-EXPORT-C-'));
        $this->assertSame($queriesBeforeTransmission, count($queryLevels));
        $this->assertSame($auditsBeforeTransmission, AuditEvent::query()->orderBy('id')->get()->toArray());
    }

    public function test_export_fixes_the_default_business_date_before_the_clock_crosses_midnight(): void
    {
        $employment = $this->employment('WS-EXPORT-DATE');
        $this->exportContracts($employment->id, 101);
        $dates = [];
        $this->beforeContractFieldRead(function (Principal $principal, string $businessDate) use (&$dates): void {
            $dates[] = $businessDate;
            $this->clock->set('2026-11-23T16:30:00Z');
        });

        $response = $this->get('/v1/employments/contracts/export')->assertOk();

        $this->assertStringContainsString('employment-contracts-2026-11-23.csv', (string) $response->headers->get('Content-Disposition'));
        $this->assertSame(['2026-11-23'], array_values(array_unique($dates)));
        $this->assertSame(101, substr_count($response->streamedContent(), 'WS-EXPORT-C-'));
        $audit = AuditEvent::query()->where('action', 'people.contract.exported')->sole();
        $this->assertSame(['rows' => 101, 'as_of' => '2026-11-23'], $audit->after_json);
    }

    public function test_export_omits_fields_above_the_export_profile_on_every_page(): void
    {
        $employment = $this->employment('WS-EXPORT-P0');
        $this->exportContracts($employment->id, 101);
        $this->actingAsUserWithCapabilities(['people.contract.export']);
        $this->app->instance(PrincipalAuthorityReader::class, new class implements PrincipalAuthorityReader
        {
            public function grants(Principal $principal, string $businessDate): array
            {
                return [[
                    'capability' => 'people.contract.export',
                    'anchor_type' => 'COMPANY',
                    'anchor_id' => null,
                    'field_profile' => 'P0_PUBLIC',
                ]];
            }
        });

        $response = $this->get('/v1/employments/contracts/export?page=999')->assertOk();
        $csv = $response->streamedContent();
        $lines = explode("\n", rtrim(substr($csv, 3), "\n"));
        array_shift($lines);

        $this->assertCount(101, $lines);
        foreach ($lines as $line) {
            $columns = str_getcsv($line, ',', '"', chr(92));
            $this->assertCount(8, $columns);
            $this->assertSame('', $columns[7]);
        }
        $this->assertStringNotContainsString('2025-12-20', $csv);
        $this->assertStringNotContainsString('Synthetic private export terms', $csv);
    }

    public function test_export_requires_the_export_capability_and_does_not_audit_a_denial(): void
    {
        $this->actingAsUserWithCapabilities(['people.contract.read']);

        $this->get('/v1/employments/contracts/export')->assertForbidden();

        $this->assertDatabaseMissing('audit_events', ['action' => 'people.contract.exported']);
    }

    public function test_later_page_projection_failure_returns_an_error_without_a_generated_file_audit(): void
    {
        $employment = $this->employment('WS-EXPORT-PROJECTION-FAIL');
        $this->exportContracts($employment->id, 101);
        $reads = 0;
        $this->beforeContractFieldRead(static function () use (&$reads): void {
            if (++$reads === 101) {
                throw new NotFoundOrForbiddenException;
            }
        });

        $response = $this->getJson('/v1/employments/contracts/export?page=999')->assertNotFound();

        $this->assertNull($response->headers->get('Content-Disposition'));
        $this->assertDatabaseMissing('audit_events', ['action' => 'people.contract.exported']);
        $this->assertDatabaseCount('employment_contracts', 101);
    }

    public function test_export_total_drift_fails_before_response_and_rolls_back_projection_side_effects(): void
    {
        $employment = $this->employment('WS-EXPORT-TOTAL-FAIL');
        $contracts = $this->exportContracts($employment->id, 101);
        $oldest = $contracts[0];
        $deleted = false;
        $this->beforeContractFieldRead(static function () use ($oldest, &$deleted): void {
            if (! $deleted) {
                $deleted = true;
                EmploymentContract::query()->whereKey($oldest->id)->delete();
            }
        });

        $response = $this->getJson('/v1/employments/contracts/export?page=999')
            ->assertStatus(500)->assertJsonPath('code', 'INTERNAL');

        $this->assertNull($response->headers->get('Content-Disposition'));
        $this->assertDatabaseMissing('audit_events', ['action' => 'people.contract.exported']);
        $this->assertDatabaseHas('employment_contracts', ['id' => $oldest->id, 'deleted_at' => null]);
        $this->assertSame(101, EmploymentContract::query()->count());
    }

    public function test_export_audit_failure_rolls_back_the_generation_event_and_returns_no_file(): void
    {
        $employment = $this->employment('WS-EXPORT-AUDIT-FAIL');
        $this->exportContracts($employment->id, 1);
        $inner = app(AuditRecorder::class);
        $this->app->instance(AuditRecorder::class, new class($inner) implements AuditRecorder
        {
            public function __construct(private readonly AuditRecorder $inner) {}

            public function record(
                ?int $actorUserId,
                string $action,
                string $aggregateType,
                int|string $aggregateId,
                array $before = [],
                array $after = [],
                array $metadata = [],
            ): void {
                $this->inner->record($actorUserId, $action, $aggregateType, $aggregateId, $before, $after, $metadata);
                if ($action === 'people.contract.exported') {
                    throw new RuntimeException('Synthetic contract export audit failure');
                }
            }
        });

        $response = $this->getJson('/v1/employments/contracts/export')
            ->assertStatus(500)->assertJsonPath('code', 'INTERNAL');

        $this->assertNull($response->headers->get('Content-Disposition'));
        $this->assertDatabaseMissing('audit_events', ['action' => 'people.contract.exported']);
        $this->assertDatabaseCount('employment_contracts', 1);
    }

    public function test_csv_preparation_consumes_an_iterable_before_response_and_closes_it_on_failure(): void
    {
        $prepared = null;
        $afterPrepared = false;
        $expected = new RuntimeException('Synthetic contract CSV row failure');
        $rows = (function () use (&$prepared, $expected): \Generator {
            $prepared = $this->preparedCsvStream();
            yield ['CSV-1', 'Synthetic One'];
            throw $expected;
        })();
        $failure = null;
        $response = null;
        ob_start();
        try {
            $response = $this->csvResponse($rows, static function () use (&$afterPrepared): void {
                $afterPrepared = true;
            });
        } catch (Throwable $exception) {
            $failure = $exception;
        } finally {
            $bytes = ob_get_clean();
        }

        $this->assertSame($expected, $failure);
        $this->assertNull($response);
        $this->assertSame('', $bytes);
        $this->assertFalse($afterPrepared);
        $this->assertNotNull($prepared);
        $this->assertFalse(is_resource($prepared));
    }

    public function test_csv_after_prepared_failure_closes_the_complete_resource(): void
    {
        $prepared = null;
        $written = null;
        $expected = new RuntimeException('Synthetic contract CSV audit failure');
        $failure = null;
        try {
            $this->csvResponse([['CSV-1', 'Synthetic One']], function (int $count) use (&$prepared, &$written, $expected): void {
                $written = $count;
                $prepared = $this->preparedCsvStream();
                throw $expected;
            });
        } catch (Throwable $exception) {
            $failure = $exception;
        }

        $this->assertSame($expected, $failure);
        $this->assertSame(1, $written);
        $this->assertNotNull($prepared);
        $this->assertFalse(is_resource($prepared));
    }

    public function test_csv_response_construction_failure_closes_the_prepared_resource(): void
    {
        $prepared = null;
        $written = null;
        $expected = new RuntimeException('Synthetic contract CSV response failure');
        $this->mock(ResponseFactory::class)->shouldReceive('streamDownload')->once()->andThrow($expected);
        $failure = null;
        try {
            $this->csvResponse([['CSV-1', 'Synthetic One']], function (int $count) use (&$prepared, &$written): void {
                $written = $count;
                $prepared = $this->preparedCsvStream();
            });
        } catch (Throwable $exception) {
            $failure = $exception;
        }

        $this->assertSame($expected, $failure);
        $this->assertSame(1, $written);
        $this->assertNotNull($prepared);
        $this->assertFalse(is_resource($prepared));
    }

    public function test_csv_prepares_bom_lf_and_quoted_cells_before_streaming_then_closes_the_resource(): void
    {
        $prepared = null;
        $written = null;
        $preparedBytes = null;
        $response = $this->csvResponse([
            ['CSV-1', 'Synthetic "One", Person'],
            ['CSV-2', "Synthetic\nTwo"],
        ], function (int $count) use (&$prepared, &$written, &$preparedBytes): void {
            $written = $count;
            $prepared = $this->preparedCsvStream();
            if (is_resource($prepared)) {
                $preparedBytes = stream_get_contents($prepared);
            }
        });
        $expected = chr(0xEF).chr(0xBB).chr(0xBF)."合同编号,员工姓名\nCSV-1,\"Synthetic \"\"One\"\", Person\"\nCSV-2,\"Synthetic\nTwo\"\n";

        $this->assertSame(2, $written);
        $this->assertSame($expected, $preparedBytes);
        $this->assertIsResource($prepared);
        ob_start();
        try {
            $response->sendContent();
        } finally {
            $bytes = ob_get_clean();
        }
        $this->assertSame($expected, $bytes);
        $this->assertFalse(is_resource($prepared));
    }

    public function test_csv_write_failure_closes_the_stream_without_running_after_prepared(): void
    {
        $prepared = null;
        $afterPrepared = false;
        $filter = $this->csvFailureFilter();
        $rows = (function () use (&$prepared, $filter): \Generator {
            $prepared = $this->preparedCsvStream();
            if (is_resource($prepared)) {
                stream_filter_append($prepared, $filter, STREAM_FILTER_WRITE);
            }
            yield ['CSV-1', 'Synthetic One'];
        })();
        $failure = null;
        set_error_handler(static fn (int $severity, string $message): bool => str_contains($message, 'fputcsv'), E_WARNING);
        try {
            $this->csvResponse($rows, static function () use (&$afterPrepared): void {
                $afterPrepared = true;
            });
        } catch (Throwable $exception) {
            $failure = $exception;
        } finally {
            restore_error_handler();
        }

        $this->assertInstanceOf(RuntimeException::class, $failure);
        $this->assertSame('Unable to prepare contract CSV.', $failure->getMessage());
        $this->assertFalse($afterPrepared);
        $this->assertNotNull($prepared);
        $this->assertFalse(is_resource($prepared));
    }

    public function test_csv_transfer_failure_closes_the_stream_and_does_not_claim_delivery(): void
    {
        $employment = $this->employment('WS-EXPORT-TRANSFER-FAIL');
        $this->exportContracts($employment->id, 1);
        $response = $this->get('/v1/employments/contracts/export')->assertOk();
        $audits = AuditEvent::query()->orderBy('id')->get()->toArray();
        $audit = AuditEvent::query()->where('action', 'people.contract.exported')->sole();
        $this->assertSame('FILE_GENERATED', $audit->metadata_json['phase'] ?? null);
        $prepared = $this->preparedCsvStream();
        $this->assertIsResource($prepared);
        $expected = new RuntimeException('Synthetic contract output failure');
        $outputFailed = false;
        $failure = null;
        $bufferLevel = ob_get_level();
        ob_start();
        ob_start(static function (string $bytes) use ($expected, &$outputFailed): string {
            if (! $outputFailed) {
                $outputFailed = true;
                throw $expected;
            }

            return '';
        }, 1);
        try {
            $response->baseResponse->sendContent();
        } catch (Throwable $exception) {
            $failure = $exception;
        } finally {
            while (ob_get_level() > $bufferLevel) {
                ob_end_clean();
            }
        }

        $this->assertInstanceOf(StreamedResponseException::class, $failure);
        $this->assertSame($expected, $failure->getInnerException());
        $this->assertFalse(is_resource($prepared));
        $this->assertSame($audits, AuditEvent::query()->orderBy('id')->get()->toArray());
    }

    private function beforeContractFieldRead(Closure $beforeRead): void
    {
        $this->app->instance(PrincipalAuthorityReader::class, new class(app(PrincipalAuthorityReader::class), $beforeRead) implements PrincipalAuthorityReader
        {
            public function __construct(private readonly PrincipalAuthorityReader $inner, private readonly Closure $beforeRead) {}

            public function grants(Principal $principal, string $businessDate): array
            {
                ($this->beforeRead)($principal, $businessDate);

                return $this->inner->grants($principal, $businessDate);
            }
        });
    }

    /** @return list<EmploymentContract> */
    private function exportContracts(int $employmentId, int $count): array
    {
        $contracts = [];
        for ($index = 1; $index <= $count; $index++) {
            $contracts[] = EmploymentContract::query()->create([
                'employment_id' => $employmentId,
                'contract_no' => sprintf('WS-EXPORT-C-%03d', $index),
                'contract_type' => 'FIXED_TERM',
                'start_date' => '2026-01-01',
                'end_date' => '2026-12-31',
                'signed_on' => '2025-12-20',
                'status' => 'ACTIVE',
                'version' => 1,
                'terms_summary' => 'Synthetic private export terms',
                'recorded_at' => $this->clock->now(),
                'source_type' => 'TEST',
            ]);
        }

        return $contracts;
    }

    /**
     * @param  iterable<list<string>>  $rows
     * @param  Closure(int): void  $afterPrepared
     */
    private function csvResponse(iterable $rows, Closure $afterPrepared): StreamedResponse
    {
        return (new ReflectionMethod(ContractLifecycleController::class, 'csvResponse'))->invoke(
            app(ContractLifecycleController::class),
            'employment-contracts-test.csv',
            ['合同编号', '员工姓名'],
            $rows,
            $afterPrepared,
        );
    }

    /** @return resource|null */
    private function preparedCsvStream(): mixed
    {
        foreach (get_resources('stream') as $stream) {
            if ((stream_get_meta_data($stream)['uri'] ?? null) === 'php://temp/maxmemory:2097152') {
                return $stream;
            }
        }

        return null;
    }

    private function csvFailureFilter(): string
    {
        $name = 'factoryhr.contract.csv.failure';
        if (! in_array($name, stream_get_filters(), true)) {
            stream_filter_register($name, ContractCsvFailureFilter::class);
        }

        return $name;
    }

    private function employment(string $employeeNo): \App\Modules\People\Models\Employment
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), $employeeNo);
        $scenario->assignment($employment, $scenario->orgUnit('WS-ORG-'.$employeeNo));

        return $employment;
    }
}

final class ContractCsvFailureFilter extends \php_user_filter
{
    public function filter(mixed $in, mixed $out, mixed &$consumed, bool $closing): int
    {
        return $closing ? PSFS_PASS_ON : PSFS_ERR_FATAL;
    }
}
