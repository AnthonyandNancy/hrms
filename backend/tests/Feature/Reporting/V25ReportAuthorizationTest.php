<?php

declare(strict_types=1);

namespace Tests\Feature\Reporting;

/**
 * V2.5 M03: report fields/exports are reauthorized server-side. A caller with
 * report read but no export capability cannot create or download an export.
 */
final class V25ReportAuthorizationTest extends ReportingTestCase
{
    public function test_report_read_without_export_cannot_create_an_export_job(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $readOnly = \App\Modules\IAM\Models\User::factory()->create();
        $this->grant(
            $readOnly,
            'reporting.report.read',
            \App\Shared\Authorization\AnchorType::COMPANY,
            null,
            \App\Shared\Authorization\FieldProfile::P2_SENSITIVE,
        );
        $this->authenticate(
            (int) $readOnly->id,
            (int) $ids['employment_a1_id'],
            (int) $readOnly->auth_version,
        );

        $this->postJson('/v1/reporting/exports', [
            'report_code' => 'WORKFORCE_HEADCOUNT',
            'purpose' => 'AUDIT',
            'fields' => ['employee_no'],
            'as_of' => self::BUSINESS_DATE,
        ], ['Idempotency-Key' => 'v25-export-denied'])->assertForbidden();

        $this->assertDatabaseCount('export_jobs', 0);
    }

    public function test_report_export_fields_are_filtered_by_the_callers_field_profile(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate(
            (int) $ids['narrow_user']->id,
            (int) $ids['employment_a2_id'],
            (int) $ids['narrow_user']->auth_version,
        );

        $this->postJson('/v1/reporting/exports', [
            'report_code' => 'WORKFORCE_HEADCOUNT',
            'purpose' => 'AUDIT',
            'fields' => ['employee_no', 'national_id'],
            'as_of' => self::BUSINESS_DATE,
        ], ['Idempotency-Key' => 'v25-export-fields'])->assertUnprocessable()
            ->assertJsonPath('data.reason', 'EXPORT_FIELD_NOT_ALLOWED');
    }
}
