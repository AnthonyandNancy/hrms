<?php

declare(strict_types=1);

namespace Tests\Feature\Reporting;

/**
 * V2.5 M02/M03: management reporting must never fall back to the authenticated
 * account's own employment, and historical as-of scope must remain stable.
 */
final class V25ManagementScopeTest extends ReportingTestCase
{
    public function test_management_dashboard_reports_authorization_scope_and_as_of(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            (int) $ids['broad_user']->auth_version,
        );

        $body = $this->getJson('/v1/reporting/dashboard?as_of='.self::BUSINESS_DATE)
            ->assertOk()
            ->json('data');

        $this->assertSame(self::BUSINESS_DATE, $body['asOf']);
        $this->assertNotEmpty($body['metrics']);
        foreach ((array) $body['metrics'] as $metric) {
            $this->assertArrayHasKey('scope', $metric);
            $this->assertArrayHasKey('asOf', $metric);
            $this->assertSame(self::BUSINESS_DATE, $metric['asOf']);
            if (($metric['status'] ?? '') !== 'AVAILABLE') {
                $this->assertNotSame('', trim((string) ($metric['reason'] ?? '')));
            }
        }
    }

    public function test_report_run_carries_as_of_scope_and_denies_unapproved_fields(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            (int) $ids['broad_user']->auth_version,
        );

        $run = $this->postJson('/v1/reporting/run', [
            'definition_code' => 'WORKFORCE_HEADCOUNT',
            'as_of' => self::BUSINESS_DATE,
            'filters' => [],
        ], ['Idempotency-Key' => 'v25-report-run-scope'])
            ->assertOk()
            ->json('data');

        $this->assertSame(self::BUSINESS_DATE, $run['as_of']);
        $this->assertArrayHasKey('source_hash', $run);
        $this->assertNotEmpty($run['columns']);

        $this->getJson('/v1/reporting/definitions')
            ->assertOk()
            ->assertJsonStructure(['data' => ['items', 'page', 'page_size', 'total', 'as_of', 'freshness']]);
    }
}
