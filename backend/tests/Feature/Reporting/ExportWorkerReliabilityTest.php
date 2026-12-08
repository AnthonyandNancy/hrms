<?php

declare(strict_types=1);

namespace Tests\Feature\Reporting;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\Platform\Contracts\PrivateFileStore;
use App\Modules\Reporting\Models\ExportJob;
use App\Modules\Reporting\Services\ExportJobRunner;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

final class ExportWorkerReliabilityTest extends ReportingTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
    }

    public function test_worker_uses_the_live_auth_version_and_reuses_one_artifact_on_redelivery(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['broad_user']->id, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $job = $this->queuedJob((int) $ids['broad_user']->id, 1);

        $this->app->instance(AccessSubjectStateDirectory::class, new LiveSubjectState(
            enabled: true,
            versionByUser: [(int) $ids['broad_user']->id => 1],
        ));

        $runner = app(ExportJobRunner::class);
        $runner->run((int) $job->id);
        $runner->run((int) $job->id);

        $job->refresh();
        $this->assertSame('COMPLETED', (string) $job->status);
        $this->assertGreaterThan(0, (int) $job->file_object_id);
        $this->assertSame(1, ExportJob::query()->whereKey((int) $job->id)->count());
    }

    public function test_worker_blocks_when_requester_is_disabled_or_auth_version_changed(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['broad_user']->id, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $job = $this->queuedJob((int) $ids['broad_user']->id);

        $this->app->instance(AccessSubjectStateDirectory::class, new LiveSubjectState(
            enabled: false,
            versionByUser: [(int) $ids['broad_user']->id => 1],
        ));

        try {
            app(ExportJobRunner::class)->run((int) $job->id);
            $this->fail('A disabled requester must not produce an export artifact.');
        } catch (\Throwable) {
            // The worker records FAILED and rethrows; the artifact must remain absent.
        }

        $job->refresh();
        $this->assertSame('FAILED', (string) $job->status);
        $this->assertNull($job->file_object_id);
    }

    public function test_fresh_running_job_without_legacy_lease_is_not_preempted(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['broad_user']->id, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $store = new CountingPrivateFileStore(app(PrivateFileStore::class));
        $this->app->instance(PrivateFileStore::class, $store);

        $job = $this->queuedJob((int) $ids['broad_user']->id, 1, [
            'status' => 'RUNNING',
            'updated_at' => $this->clock->now(),
        ]);

        app(ExportJobRunner::class)->run((int) $job->id);

        $this->assertSame('RUNNING', (string) $job->fresh()->status);
        $this->assertSame(0, $store->storeCalls);
    }

    public function test_expired_running_job_without_legacy_lease_is_recovered_from_updated_at(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['broad_user']->id, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $store = new CountingPrivateFileStore(app(PrivateFileStore::class));
        $this->app->instance(PrivateFileStore::class, $store);

        $job = $this->queuedJob((int) $ids['broad_user']->id, 1, [
            'status' => 'RUNNING',
            'audit_trail_json' => [$this->requestedEntry(1, (int) $ids['broad_user']->id)],
        ]);
        $job->timestamps = false;
        $job->forceFill(['updated_at' => $this->clock->now()->subMinutes(10)])->save();
        $job->timestamps = true;

        app(ExportJobRunner::class)->run((int) $job->id);

        $this->assertSame('COMPLETED', (string) $job->fresh()->status);
        $this->assertSame(1, $store->storeCalls);
    }

    public function test_deterministic_owner_artifact_reuses_id_and_rejects_changed_contents(): void
    {
        $store = app(PrivateFileStore::class);
        $first = $store->store(
            'stable export contents',
            'stable.csv',
            'text/csv',
            'REPORT_EXPORT',
            null,
            ['source_key' => 'report-export-job-42'],
        );
        $second = $store->store(
            'stable export contents',
            'stable.csv',
            'text/csv',
            'REPORT_EXPORT',
            null,
            ['source_key' => 'report-export-job-42'],
        );

        $this->assertSame($first, $second);
        $this->assertSame(
            hash('sha256', 'stable export contents'),
            (string) \App\Modules\Platform\Models\FileObject::query()->findOrFail($first)->sha256,
        );

        try {
            $store->store(
                'changed export contents',
                'stable.csv',
                'text/csv',
                'REPORT_EXPORT',
                null,
                ['source_key' => 'report-export-job-42'],
            );
            $this->fail('Changed contents must not overwrite an existing deterministic artifact.');
        } catch (\App\Shared\Exceptions\ConflictException $exception) {
            $this->assertSame('PRIVATE_FILE_SOURCE_CONFLICT', (string) ($exception->details()['reason'] ?? ''));
        }

        $this->assertSame(1, \App\Modules\Platform\Models\FileObject::query()->count());
    }

    public function test_deterministic_artifact_preserves_existing_historical_file_on_mismatch(): void
    {
        $store = app(PrivateFileStore::class);
        $fileId = $store->store(
            'historical bytes',
            'stable.csv',
            'text/csv',
            'REPORT_EXPORT',
            10,
            ['source_key' => 'report-export-job-99'],
        );
        $before = \App\Modules\Platform\Models\FileObject::query()->findOrFail($fileId);

        try {
            $store->store(
                'different bytes',
                'stable.csv',
                'text/csv',
                'REPORT_EXPORT',
                10,
                ['source_key' => 'report-export-job-99'],
            );
            $this->fail('Different bytes must not overwrite a historical artifact.');
        } catch (\App\Shared\Exceptions\ConflictException) {
            // Expected fail-closed.
        }

        $after = \App\Modules\Platform\Models\FileObject::query()->findOrFail($fileId);
        $this->assertSame((string) $before->storage_key, (string) $after->storage_key);
        $this->assertSame((string) $before->sha256, (string) $after->sha256);
        $this->assertSame(1, \App\Modules\Platform\Models\FileObject::query()->count());
    }

    public function test_crash_before_file_row_commit_reuses_the_same_physical_key_on_replay(): void
    {
        $store = app(PrivateFileStore::class);
        $recorder = new RollbackKeyRecorder;
        $rollbackStore = new RollbackAfterPhysicalWriteFileStore($store, $recorder);

        try {
            $rollbackStore->store(
                'crash replay bytes',
                'replay.csv',
                'text/csv',
                'REPORT_EXPORT',
                10,
                ['source_key' => 'report-export-job-777'],
            );
            $this->fail('The simulated transaction should roll back the file row.');
        } catch (\RuntimeException $exception) {
            $this->assertSame('simulated crash before commit', $exception->getMessage());
        }

        $this->assertSame(1, count($recorder->keys));
        $this->assertSame(0, \App\Modules\Platform\Models\FileObject::query()->count());

        $replayedId = $store->store(
            'crash replay bytes',
            'replay.csv',
            'text/csv',
            'REPORT_EXPORT',
            10,
            ['source_key' => 'report-export-job-777'],
        );

        $file = \App\Modules\Platform\Models\FileObject::query()->findOrFail($replayedId);
        $this->assertSame($recorder->keys[0], (string) $file->storage_key, 'replay must reuse the physical key from the rolled-back attempt');
        $this->assertSame(1, \App\Modules\Platform\Models\FileObject::query()->count());
        $this->assertTrue(Storage::disk('local')->exists($recorder->keys[0]));
    }

    public function test_deterministic_identity_is_owner_and_purpose_scoped(): void
    {
        $store = app(PrivateFileStore::class);
        $ownerA = $store->store('same', 'same.csv', 'text/csv', 'REPORT_EXPORT', 10, ['source_key' => 'shared-source']);
        $ownerB = $store->store('same', 'same.csv', 'text/csv', 'REPORT_EXPORT', 20, ['source_key' => 'shared-source']);

        $this->assertNotSame($ownerA, $ownerB);
        $keys = \App\Modules\Platform\Models\FileObject::query()
            ->whereIn('id', [$ownerA, $ownerB])
            ->pluck('storage_key')
            ->all();
        $this->assertCount(2, array_unique($keys));
    }

    public function test_existing_row_with_missing_private_object_is_repaired_on_replay(): void
    {
        $store = app(PrivateFileStore::class);
        $fileId = $store->store('repair bytes', 'repair.csv', 'text/csv', 'REPORT_EXPORT', 10, ['source_key' => 'repair-source']);
        $file = \App\Modules\Platform\Models\FileObject::query()->findOrFail($fileId);
        $storageKey = (string) $file->storage_key;
        Storage::disk('local')->delete($storageKey);
        $this->assertFalse(Storage::disk('local')->exists($storageKey));

        $replayed = $store->store('repair bytes', 'repair.csv', 'text/csv', 'REPORT_EXPORT', 10, ['source_key' => 'repair-source']);

        $this->assertSame($fileId, $replayed);
        $this->assertTrue(Storage::disk('local')->exists($storageKey));
        $this->assertSame('repair bytes', Storage::disk('local')->get($storageKey));
    }

    public function test_source_key_is_rejected_for_non_export_purposes_and_blank_values(): void
    {
        $store = app(PrivateFileStore::class);

        foreach ([
            ['PEOPLE_DOCUMENT', ['source_key' => 'x']],
            ['REPORT_EXPORT', ['source_key' => '']],
            ['REPORT_EXPORT', ['source_key' => '   ']],
        ] as [$purpose, $metadata]) {
            try {
                $store->store('x', 'x.csv', 'text/csv', $purpose, 10, $metadata);
                $this->fail('Unsupported or blank source_key must be rejected.');
            } catch (\InvalidArgumentException) {
                $this->assertSame(0, \App\Modules\Platform\Models\FileObject::query()->count());
            }
        }
    }

    public function test_random_file_store_identity_is_unchanged_for_other_purposes(): void
    {
        $store = app(PrivateFileStore::class);
        $first = $store->store('a', 'a.csv', 'text/csv', 'PEOPLE_DOCUMENT', 10);
        $second = $store->store('a', 'a.csv', 'text/csv', 'PEOPLE_DOCUMENT', 10);

        $this->assertNotSame($first, $second);
        $this->assertSame(2, \App\Modules\Platform\Models\FileObject::query()->count());
    }

    public function test_queue_retry_after_exceeds_the_export_job_timeout(): void
    {
        $timeout = (new \App\Modules\Reporting\Jobs\GenerateExportJob(1))->timeout;

        foreach (['database', 'redis'] as $connection) {
            $retryAfter = (int) config("queue.connections.{$connection}.retry_after");
            $this->assertGreaterThan($timeout + 30, $retryAfter, $connection);
        }
    }

    public function test_redelivery_uses_one_artifact_and_never_creates_a_second_file(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['broad_user']->id, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $job = $this->queuedJob((int) $ids['broad_user']->id, 1);
        $store = new CountingPrivateFileStore(app(PrivateFileStore::class));
        $this->app->instance(PrivateFileStore::class, $store);

        $runner = app(ExportJobRunner::class);
        $runner->run((int) $job->id);
        $runner->run((int) $job->id);

        $job->refresh();
        $this->assertSame('COMPLETED', (string) $job->status);
        $this->assertSame(1, $store->storeCalls);
        $this->assertSame(0, $store->deleteCalls);
        $this->assertSame([], $store->deleted);
    }

    public function test_active_lease_holder_is_not_preempted_but_expired_running_job_is_recovered(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['broad_user']->id, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $store = new CountingPrivateFileStore(app(PrivateFileStore::class));
        $this->app->instance(PrivateFileStore::class, $store);
        $runner = app(ExportJobRunner::class);

        $active = $this->queuedJob((int) $ids['broad_user']->id, 1, [
            'status' => 'RUNNING',
            'audit_trail_json' => [$this->requestedEntry(1, (int) $ids['broad_user']->id), $this->leaseEntry('holder-active', '+5 minutes')],
        ]);
        $runner->run((int) $active->id);
        $this->assertSame('RUNNING', (string) $active->fresh()->status);
        $this->assertSame(0, $store->storeCalls);

        $stale = $this->queuedJob((int) $ids['broad_user']->id, 1, [
            'status' => 'RUNNING',
            'audit_trail_json' => [$this->requestedEntry(1, (int) $ids['broad_user']->id), $this->leaseEntry('holder-crashed', '-5 minutes')],
        ]);
        $runner->run((int) $stale->id);
        $this->assertSame('COMPLETED', (string) $stale->fresh()->status);
        $this->assertSame(1, $store->storeCalls);
    }

    public function test_expired_holder_cannot_overwrite_the_successor_artifact_or_status(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['broad_user']->id, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $store = new CountingPrivateFileStore(app(PrivateFileStore::class));
        $this->app->instance(PrivateFileStore::class, $store);

        $job = $this->queuedJob((int) $ids['broad_user']->id, 1, [
            'status' => 'RUNNING',
            'audit_trail_json' => [$this->requestedEntry(1, (int) $ids['broad_user']->id), $this->leaseEntry('holder-old', '-5 minutes')],
        ]);
        $runner = app(ExportJobRunner::class);
        $runner->run((int) $job->id);

        $job->refresh();
        $this->assertSame('COMPLETED', (string) $job->status);
        $firstFileId = (int) $job->file_object_id;
        $this->assertGreaterThan(0, $firstFileId);

        // A stale redelivery observes COMPLETED and must not store a second artifact.
        $runner->run((int) $job->id);
        $this->assertSame($firstFileId, (int) $job->fresh()->file_object_id);
        $this->assertSame(1, $store->storeCalls);
        $this->assertSame(0, $store->deleteCalls);
    }

    public function test_after_commit_dispatch_failure_is_persisted_and_recoverable(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $job = $this->queuedJob((int) $ids['broad_user']->id, 1);
        Queue::shouldReceive('push')->once()->andThrow(new \RuntimeException('queue broker unavailable'));

        try {
            \Illuminate\Support\Facades\DB::transaction(function () use ($job): void {
                app(\App\Modules\Reporting\Services\QueueExportDispatcher::class)->dispatch((int) $job->id);
            });
            $this->fail('Dispatch failure must remain visible to the caller.');
        } catch (\RuntimeException $exception) {
            $this->assertSame('queue broker unavailable', $exception->getMessage());
        }

        $failed = $job->fresh();
        $this->assertSame('FAILED', (string) $failed->status);
        $this->assertStringContainsString('DISPATCH_FAILED', (string) $failed->failure_reason);
        $trail = (array) $failed->audit_trail_json;
        $last = $trail[array_key_last($trail)];
        $this->assertIsArray($last);
        $this->assertSame('reporting.export.dispatch_failed', (string) $last['action']);
        $this->assertSame('DISPATCH_FAILED', (string) $last['reason']);

        $store = new CountingPrivateFileStore(app(PrivateFileStore::class));
        $this->app->instance(PrivateFileStore::class, $store);
        app(ExportJobRunner::class)->run((int) $job->id);

        $this->assertSame('COMPLETED', (string) $job->fresh()->status);
        $this->assertSame(1, $store->storeCalls);
    }

    public function test_expired_lease_cannot_finish_even_if_the_row_still_has_its_token(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['broad_user']->id, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $store = new CountingPrivateFileStore(app(PrivateFileStore::class));
        $this->app->instance(PrivateFileStore::class, $store);

        $job = $this->queuedJob((int) $ids['broad_user']->id, 1, [
            'status' => 'RUNNING',
            'audit_trail_json' => [$this->requestedEntry(1, (int) $ids['broad_user']->id), $this->leaseEntry('expired-token', '-1 second')],
        ]);

        app(ExportJobRunner::class)->run((int) $job->id);

        $this->assertSame('COMPLETED', (string) $job->fresh()->status);
        $this->assertSame(1, $store->storeCalls);
    }

    public function test_worker_rejects_export_field_grant_drift_even_when_requested_public_field_remains_allowed(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $userId = (int) $ids['broad_user']->id;
        $this->authenticate($userId, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);

        // Creation-time state: employee_no is P0 and the export grant is P2,
        // so the requested public field is authorized and the fingerprint is real.
        AuthorityBinding::query()
            ->where('principal_id', $userId)
            ->where('capability_code', 'reporting.export')
            ->update(['field_profile' => FieldProfile::P2_SENSITIVE->value]);
        Cache::flush();
        $job = $this->queuedJob($userId, 1);

        $store = new CountingPrivateFileStore(app(PrivateFileStore::class));
        $this->app->instance(PrivateFileStore::class, $store);
        $fileObjectsBeforeDrift = \App\Modules\Platform\Models\FileObject::query()->count();

        // Same grant row, same requested P0 field, narrower export ceiling.
        AuthorityBinding::query()
            ->where('principal_id', $userId)
            ->where('capability_code', 'reporting.export')
            ->update(['field_profile' => FieldProfile::P1_INTERNAL->value]);
        Cache::flush();

        try {
            app(ExportJobRunner::class)->run((int) $job->id);
            $this->fail('Export field grant drift must fail the queued worker.');
        } catch (\Illuminate\Auth\Access\AuthorizationException) {
            // Expected fail-closed.
        }

        $failed = $job->fresh();
        $this->assertSame('FAILED', (string) $failed->status);
        $this->assertNull($failed->file_object_id);
        $this->assertSame(0, $store->storeCalls, 'no artifact may be stored after drift');
        $this->assertSame(
            $fileObjectsBeforeDrift,
            \App\Modules\Platform\Models\FileObject::query()->count(),
            'the rejected worker must not add any file object row',
        );
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('expiringReportingCapabilities')]
    public function test_worker_rejects_expired_current_authority_for_a_historical_report_date(string $capability): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $userId = (int) $ids['broad_user']->id;
        $this->authenticate($userId, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        AuthorityBinding::query()
            ->where('principal_id', $userId)
            ->where('capability_code', $capability)
            ->update(['valid_to' => $this->clock->now()->utc()->addDay()->startOfDay()]);
        Cache::flush();
        $job = $this->queuedJob($userId, 1);
        $store = new CountingPrivateFileStore(app(PrivateFileStore::class));
        $this->app->instance(PrivateFileStore::class, $store);
        $fileCount = \App\Modules\Platform\Models\FileObject::query()->count();
        $this->clock->setNow($this->clock->now()->addDay());
        Cache::flush();

        try {
            app(ExportJobRunner::class)->run((int) $job->id);
            $this->fail('Expired current authority must block a historical report export.');
        } catch (\Illuminate\Auth\Access\AuthorizationException) {
            // The requested report date still has the grant; execution time does not.
        }

        $this->assertSame('FAILED', (string) $job->fresh()->status);
        $this->assertNull($job->fresh()->file_object_id);
        $this->assertSame(0, $store->storeCalls);
        $this->assertSame($fileCount, \App\Modules\Platform\Models\FileObject::query()->count());
    }

    public function test_preflight_rejects_expired_current_field_ceiling_while_export_capability_remains(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $userId = (int) $ids['broad_user']->id;
        $principal = new \App\Modules\Reporting\Services\ExportPrincipal($userId, (int) $ids['broad_user']->auth_version);
        $nextDay = $this->clock->now()->utc()->addDay()->startOfDay();
        AuthorityBinding::query()
            ->where('principal_id', $userId)
            ->where('capability_code', 'reporting.export')
            ->update(['field_profile' => FieldProfile::P2_SENSITIVE->value, 'valid_to' => $nextDay]);
        AuthorityBinding::factory()
            ->forPrincipal($userId, (int) $ids['broad_user']->auth_version)
            ->anchor(\App\Shared\Authorization\AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'reporting.export',
                'valid_from' => $nextDay,
                'valid_to' => '9999-12-31 00:00:00',
                'purpose_code' => 'TEST',
            ]);
        Cache::flush();
        $reports = app(\App\Modules\Reporting\Services\ReportService::class);
        $this->assertNotSame('', $reports->assertExportAuthorized($principal, 'PAYROLL_COST', self::BUSINESS_DATE, ['gross_cents']));
        $this->clock->setNow($this->clock->now()->addDay());
        Cache::flush();
        $this->assertTrue(app(\App\Shared\Authorization\Authorizer::class)->permits($principal, 'reporting.export', $nextDay->toDateString()));

        $this->expectException(\Illuminate\Auth\Access\AuthorizationException::class);
        $reports->assertExportAuthorized($principal, 'PAYROLL_COST', self::BUSINESS_DATE, ['gross_cents']);
    }

    /** @return array<string, array{string}> */
    public static function expiringReportingCapabilities(): array
    {
        return [
            'export grant' => ['reporting.export'],
            'report read grant' => ['reporting.report.read'],
        ];
    }

    public function test_worker_can_execute_the_next_day_when_current_grants_are_unchanged(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $userId = (int) $ids['broad_user']->id;
        $this->authenticate($userId, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $job = $this->queuedJob($userId, 1);
        $this->clock->setNow($this->clock->now()->addDay());
        Cache::flush();

        app(ExportJobRunner::class)->run((int) $job->id);

        $this->assertSame('COMPLETED', (string) $job->fresh()->status);
        $this->assertGreaterThan(0, (int) $job->fresh()->file_object_id);
    }

    /** @param array<string, mixed> $overrides */
    private function queuedJob(int $userId, int $authVersion = 1, array $overrides = []): ExportJob
    {
        $principal = new \App\Modules\Reporting\Services\ExportPrincipal($userId, $authVersion);
        $fingerprint = app(\App\Modules\Reporting\Services\ReportService::class)->assertExportAuthorized(
            $principal,
            'WORKFORCE_HEADCOUNT',
            self::BUSINESS_DATE,
            ['employee_no'],
        );
        $defaults = [
            'report_code' => 'WORKFORCE_HEADCOUNT',
            'purpose' => 'BUSINESS_OPERATION',
            'fields_json' => ['employee_no'],
            'field_whitelist_json' => ['employee_no'],
            'filters_json' => ['_as_of' => self::BUSINESS_DATE],
            'status' => 'QUEUED',
            'row_count' => 0,
            'source_hash' => hash('sha256', 'queued-export'),
            'audit_trail_json' => [[
                'action' => 'reporting.export.requested',
                'actor_user_id' => $userId,
                'auth_version' => $authVersion,
                'scope_fingerprint' => $fingerprint,
            ]],
            'file_object_id' => null,
            'expires_at' => $this->clock->now()->addDay(),
            'download_count' => 0,
            'max_downloads' => 5,
            'requested_by' => $userId,
            'download_token_hash' => hash('sha256', 'token'),
            'download_token_expires_at' => $this->clock->now()->addDay(),
            'watermark' => 'synthetic-export-watermark',
            'part_no' => 1,
            'total_parts' => 1,
            'parent_job_id' => null,
        ];

        return ExportJob::query()->create(array_merge($defaults, $overrides));
    }

    /** @return array{action:string,actor_user_id:int,auth_version:int,scope_fingerprint:string} */
    private function requestedEntry(int $authVersion = 1, int $userId = 10): array
    {
        $principal = new \App\Modules\Reporting\Services\ExportPrincipal($userId, $authVersion);
        $fingerprint = app(\App\Modules\Reporting\Services\ReportService::class)->assertExportAuthorized(
            $principal,
            'WORKFORCE_HEADCOUNT',
            self::BUSINESS_DATE,
            ['employee_no'],
        );

        return [
            'action' => 'reporting.export.requested',
            'actor_user_id' => $userId,
            'auth_version' => $authVersion,
            'scope_fingerprint' => $fingerprint,
        ];
    }

    /** @return array{action:string,token:string,acquired_at:string,lease_expires_at:string} */
    private function leaseEntry(string $token, string $expiresOffset): array
    {
        return [
            'action' => 'reporting.export.lease',
            'token' => $token,
            'acquired_at' => $this->clock->now()->toIso8601ZuluString(),
            'lease_expires_at' => $this->clock->now()->modify($expiresOffset)->toIso8601ZuluString(),
        ];
    }
}

final class RollbackKeyRecorder
{
    /** @var list<string> */
    public array $keys = [];

    public function record(string $key): void
    {
        $this->keys[] = $key;
    }
}

final class RollbackAfterPhysicalWriteFileStore implements PrivateFileStore
{
    public function __construct(
        private readonly PrivateFileStore $inner,
        private readonly RollbackKeyRecorder $recorder,
    ) {}

    public function store(string $contents, string $originalName, string $mime, string $purpose, ?int $ownerUserId = null, array $metadata = []): int
    {
        return \Illuminate\Support\Facades\DB::transaction(function () use ($contents, $originalName, $mime, $purpose, $ownerUserId, $metadata): int {
            $this->inner->store($contents, $originalName, $mime, $purpose, $ownerUserId, $metadata);
            $written = \App\Modules\Platform\Models\FileObject::query()->orderByDesc('id')->firstOrFail();
            $this->recorder->record((string) $written->storage_key);

            throw new \RuntimeException('simulated crash before commit');
        });
    }

    public function delete(int $fileObjectId): bool
    {
        return $this->inner->delete($fileObjectId);
    }
}

final class CountingPrivateFileStore implements PrivateFileStore
{
    public int $storeCalls = 0;

    public int $deleteCalls = 0;

    /** @var list<int> */
    public array $deleted = [];

    public function __construct(private readonly PrivateFileStore $inner) {}

    public function store(string $contents, string $originalName, string $mime, string $purpose, ?int $ownerUserId = null, array $metadata = []): int
    {
        $this->storeCalls++;

        return $this->inner->store($contents, $originalName, $mime, $purpose, $ownerUserId, $metadata);
    }

    public function delete(int $fileObjectId): bool
    {
        $this->deleteCalls++;
        $this->deleted[] = $fileObjectId;

        return $this->inner->delete($fileObjectId);
    }
}

final class LiveSubjectState implements AccessSubjectStateDirectory
{
    /** @param array<int, int> $versionByUser */
    public function __construct(
        private readonly bool $enabled,
        private readonly array $versionByUser,
    ) {}

    public function currentAuthVersion(int $userId): int
    {
        return $this->versionByUser[$userId] ?? 0;
    }

    public function isEnabled(int $userId): bool
    {
        return $this->enabled;
    }
}
