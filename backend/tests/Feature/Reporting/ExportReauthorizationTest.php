<?php

declare(strict_types=1);

namespace Tests\Feature\Reporting;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\Payroll\Contracts\PayrollCostDirectory;
use App\Modules\Payroll\Contracts\PayrollCostRow;
use App\Modules\Reporting\Models\ExportJob;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;

/**
 * A download link is not a capability. Every download re-resolves the live
 * principal, auth version, bindings, row scope and field policy before bytes
 * leave the server.
 */
final class ExportReauthorizationTest extends ReportingTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
    }

    public function test_download_is_denied_after_field_profile_is_revoked(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            (int) $ids['broad_user']->auth_version,
        );

        // The default payroll port is unavailable; inject one published row
        // so export creation exercises the real projection and field policy.
        $this->app->instance(PayrollCostDirectory::class, new ReauthorizationPayrollDirectory([
            new PayrollCostRow(200000, 150000, 123456, 'CNY'),
        ]));

        // Replace the fixture's P0 export ceiling with P2 so the creation
        // succeeds, then revoke it to P0 before the download attempt.
        AuthorityBinding::query()
            ->where('principal_id', (int) $ids['broad_user']->id)
            ->where('capability_code', 'reporting.export')
            ->delete();
        Cache::flush();
        $this->grant(
            $ids['broad_user'],
            'reporting.export',
            AnchorType::COMPANY,
            null,
            FieldProfile::P2_SENSITIVE,
        );

        $created = $this->postExport('PAYROLL_COST', [
            'fields' => ['gross_cents'],
        ])->assertAccepted()->json('data');

        // Replace the export grant with a P0-only grant. The job was created
        // while the P2 profile allowed gross_cents; the old link must fail now.
        AuthorityBinding::query()
            ->where('principal_id', (int) $ids['broad_user']->id)
            ->where('capability_code', 'reporting.export')
            ->delete();
        Cache::flush();
        $this->grant(
            $ids['broad_user'],
            'reporting.export',
            AnchorType::COMPANY,
            null,
            FieldProfile::P0_PUBLIC,
        );

        $this->getJson('/v1/reporting/exports/'.$created['id'].'/download?token='.$created['downloadToken'])
            ->assertForbidden();

        $this->getJson((string) $created['downloadUrl'])->assertForbidden();
        $this->assertSame(0, (int) ExportJob::query()->whereKey((int) $created['id'])->value('download_count'));
    }

    public function test_download_is_denied_after_report_read_is_revoked_even_with_valid_token(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            (int) $ids['broad_user']->auth_version,
        );

        $created = $this->postExport('WORKFORCE_HEADCOUNT', [
            'fields' => ['employee_no'],
        ])->assertAccepted()->json('data');

        AuthorityBinding::query()
            ->where('principal_id', (int) $ids['broad_user']->id)
            ->where('capability_code', 'reporting.report.read')
            ->delete();
        Cache::flush();

        $this->getJson('/v1/reporting/exports/'.$created['id'].'/download?token='.$created['downloadToken'])
            ->assertForbidden();
    }

    public function test_historical_download_is_denied_when_current_report_authority_expires(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $userId = (int) $ids['broad_user']->id;
        $this->authenticate($userId, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        AuthorityBinding::query()->where('principal_id', $userId)->where('capability_code', 'reporting.report.read')
            ->update(['valid_to' => $this->clock->now()->utc()->addDay()->startOfDay()]);
        Cache::flush();
        $created = $this->postExport('WORKFORCE_HEADCOUNT', ['fields' => ['employee_no']])->assertAccepted()->json('data');
        $this->clock->setNow($this->clock->now()->addDay());
        Cache::flush();

        $this->getJson('/v1/reporting/exports/'.$created['id'].'/download?token='.$created['downloadToken'])->assertForbidden();
        $this->assertSame(0, (int) ExportJob::query()->findOrFail((int) $created['id'])->download_count);
    }

    public function test_historical_download_is_denied_when_current_sensitive_field_authority_expires(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $userId = (int) $ids['broad_user']->id;
        $this->authenticate($userId, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $this->app->instance(PayrollCostDirectory::class, new ReauthorizationPayrollDirectory([
            new PayrollCostRow(200000, 150000, 123456, 'CNY'),
        ]));
        AuthorityBinding::query()->where('principal_id', $userId)->where('capability_code', 'reporting.export')
            ->update(['field_profile' => FieldProfile::P2_SENSITIVE->value, 'valid_to' => $this->clock->now()->utc()->addDay()->startOfDay()]);
        Cache::flush();
        $created = $this->postExport('PAYROLL_COST', ['fields' => ['gross_cents']])->assertAccepted()->json('data');
        $this->clock->setNow($this->clock->now()->addDay());
        AuthorityBinding::factory()->forPrincipal($userId)->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)->create([
            'capability_code' => 'reporting.export', 'auth_version' => (int) $ids['broad_user']->auth_version,
            'valid_from' => $this->clock->now()->utc()->startOfDay(),
        ]);
        Cache::flush();

        $this->getJson('/v1/reporting/exports/'.$created['id'].'/download?token='.$created['downloadToken'])->assertForbidden();
        $this->assertSame(0, (int) ExportJob::query()->findOrFail((int) $created['id'])->download_count);
    }

    public function test_download_is_denied_after_scope_changes(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            (int) $ids['broad_user']->auth_version,
        );

        $created = $this->postExport('WORKFORCE_HEADCOUNT', [
            'fields' => ['employee_no'],
        ])->assertAccepted()->json('data');

        AuthorityBinding::query()
            ->where('principal_id', (int) $ids['broad_user']->id)
            ->where('capability_code', 'reporting.report.read')
            ->delete();
        Cache::flush();
        $this->grant(
            $ids['broad_user'],
            'reporting.report.read',
            AnchorType::ORG_UNIT,
            (int) $ids['org_a_id'],
            FieldProfile::P2_SENSITIVE,
        );

        $this->getJson('/v1/reporting/exports/'.$created['id'].'/download?token='.$created['downloadToken'])
            ->assertForbidden();
    }

    public function test_download_rejects_export_field_grant_drift_even_when_requested_public_field_remains_allowed(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['broad_user']->id, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        AuthorityBinding::query()
            ->where('principal_id', (int) $ids['broad_user']->id)
            ->where('capability_code', 'reporting.export')
            ->update(['field_profile' => FieldProfile::P2_SENSITIVE->value]);
        Cache::flush();
        $created = $this->postExport('WORKFORCE_HEADCOUNT', ['fields' => ['employee_no']])
            ->assertAccepted()->json('data');

        AuthorityBinding::query()
            ->where('principal_id', (int) $ids['broad_user']->id)
            ->where('capability_code', 'reporting.export')
            ->update(['field_profile' => FieldProfile::P1_INTERNAL->value]);
        Cache::flush();

        $this->getJson('/v1/reporting/exports/'.$created['id'].'/download?token='.$created['downloadToken'])
            ->assertForbidden();
        $this->assertSame(0, (int) ExportJob::query()->whereKey((int) $created['id'])->value('download_count'));
    }

    public function test_download_is_denied_after_auth_version_bump(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            (int) $ids['broad_user']->auth_version,
        );

        $created = $this->postExport('WORKFORCE_HEADCOUNT', [
            'fields' => ['employee_no'],
        ])->assertAccepted()->json('data');

        $ids['broad_user']->forceFill(['auth_version' => 2])->save();
        Cache::flush();
        $this->grant(
            $ids['broad_user'],
            'reporting.report.read',
            AnchorType::COMPANY,
            null,
            FieldProfile::P2_SENSITIVE,
        );
        $this->grant(
            $ids['broad_user'],
            'reporting.export',
            AnchorType::COMPANY,
            null,
            FieldProfile::P2_SENSITIVE,
        );
        // The v2 principal genuinely holds fresh company-wide grants. The
        // download still fails because the job was bound to auth_version 1.
        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            2,
        );

        $this->getJson('/v1/reporting/exports/'.$created['id'].'/download?token='.$created['downloadToken'])
            ->assertForbidden();
    }

    public function test_download_cap_holds_after_repeated_sequential_downloads(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            (int) $ids['broad_user']->auth_version,
        );

        $created = $this->postExport('WORKFORCE_HEADCOUNT', [
            'fields' => ['employee_no'],
        ])->assertAccepted()->json('data');

        $jobId = (int) $created['id'];
        $max = (int) ExportJob::query()->whereKey($jobId)->value('max_downloads');
        $url = (string) $created['downloadUrl'];

        for ($i = 0; $i < $max; $i++) {
            $this->getJson($url)->assertOk();
        }

        // The cap is the authority: further downloads must be refused and no
        // extra counter increment or audit trail entry may be written.
        $this->getJson($url)
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'EXPORT_DOWNLOAD_LIMIT_REACHED');

        $job = ExportJob::query()->findOrFail($jobId);
        $this->assertSame($max, (int) $job->download_count);
        $downloaded = array_values(array_filter(
            (array) $job->audit_trail_json,
            static fn (mixed $entry): bool => is_array($entry) && ($entry['action'] ?? null) === 'reporting.export.downloaded',
        ));
        $this->assertCount($max, $downloaded);
    }
}

final class ReauthorizationPayrollDirectory implements PayrollCostDirectory
{
    /** @param list<PayrollCostRow> $rows */
    public function __construct(private readonly array $rows) {}

    public function available(): bool
    {
        return true;
    }

    public function unavailableReason(): ?string
    {
        return null;
    }

    /** @return list<PayrollCostRow> */
    public function costByEntity(string $asOf): array
    {
        return $this->rows;
    }
}
