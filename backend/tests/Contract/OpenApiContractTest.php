<?php

declare(strict_types=1);

namespace Tests\Contract;

use Illuminate\Support\Facades\Route;
use Symfony\Component\Yaml\Exception\ParseException;
use Symfony\Component\Yaml\Yaml;
use Tests\TestCase;

/**
 * Keeps the HTTP surface and docs/openapi/openapi.yaml in lockstep.
 *
 * Routes under `storage/` are excluded explicitly; framework probes (`up`)
 * are outside `/v1` and therefore not part of the documented API surface.
 * The installed Symfony YAML parser validates the document syntax, including
 * duplicate keys, before these assertions check the API contract structure.
 */
class OpenApiContractTest extends TestCase
{
    /**
     * @var list<string>
     */
    private const INTERNAL_PATH_PREFIXES = [
        'storage/',
    ];

    public function test_every_v1_route_is_documented_in_openapi(): void
    {
        $documented = $this->documentedPaths();
        $missing = [];

        $registered = Route::getRoutes();

        if (! $registered instanceof \Illuminate\Routing\RouteCollection) {
            $registered = new \Illuminate\Routing\RouteCollection;
        }

        foreach ($registered->getRoutes() as $route) {
            $uri = '/'.trim($route->uri(), '/');

            if (! str_starts_with($uri, '/v1/')) {
                continue;
            }

            if ($this->isInternal($uri)) {
                continue;
            }

            if (! in_array($uri, $documented, true)) {
                $missing[] = $uri;
            }
        }

        sort($missing);

        $this->assertSame([], $missing, 'Register these routes in docs/openapi/openapi.yaml: '.implode(', ', $missing));
    }

    public function test_health_and_meta_document_success_and_error_shapes(): void
    {
        $spec = $this->parseSpec();

        $health = $this->path($spec, '/v1/health');
        $meta = $this->path($spec, '/v1/meta');

        $healthResponses = $health['get']['responses'] ?? [];
        $metaResponses = $meta['get']['responses'] ?? [];

        $this->assertArrayHasKey('200', $healthResponses);
        $this->assertArrayHasKey('503', $healthResponses);
        $this->assertArrayHasKey('200', $metaResponses);

        $schemas = $spec['components']['schemas'];

        foreach (['Envelope', 'ErrorEnvelope', 'HealthData', 'MetaData', 'Pagination'] as $schema) {
            $this->assertArrayHasKey($schema, $schemas);
        }

        $this->assertSame(
            ['status', 'version', 'checks', 'time'],
            $schemas['HealthData']['required'],
        );
        $this->assertSame(
            ['version', 'environment', 'server_time', 'supported_timezones', 'api_version', 'commit', 'build_time', 'spa_build_sha'],
            $schemas['MetaData']['required'],
        );
        $this->assertSame(
            ['items', 'page', 'page_size', 'total'],
            $schemas['Pagination']['required'],
        );
    }

    public function test_openapi_is_31_and_declares_auth_schemes(): void
    {
        $spec = $this->parseSpec();

        $this->assertStringStartsWith('3.1', $spec['openapi']);
        $this->assertSame('apiKey', $spec['components']['securitySchemes']['sessionCookie']['type']);
        $this->assertSame('cookie', $spec['components']['securitySchemes']['sessionCookie']['in']);
        $this->assertSame('hrms_session', $spec['components']['securitySchemes']['sessionCookie']['name']);
        $this->assertSame('apiKey', $spec['components']['securitySchemes']['csrfHeader']['type']);
        $this->assertSame('header', $spec['components']['securitySchemes']['csrfHeader']['in']);
        $this->assertSame('X-CSRF-Token', $spec['components']['securitySchemes']['csrfHeader']['name']);
    }

    public function test_report_operations_document_required_date_and_optional_filters(): void
    {
        $spec = $this->parseSpec();
        $expected = [
            '/v1/time/attendance/records' => ['employment_id', 'from', 'page', 'page_size', 'to'],
            '/v1/time/punches' => ['employment_id', 'from', 'page', 'page_size', 'to'],
            '/v1/time/leave/reports/summary' => ['as_of', 'employment_id', 'from', 'leave_type_id', 'org_unit_id', 'to'],
            '/v1/travel/reports/summary' => ['department_id', 'employment_id', 'from', 'to'],
        ];

        foreach ($expected as $path => $expectedNames) {
            $parameters = $this->path($spec, $path)['get']['parameters'] ?? [];
            $this->assertIsArray($parameters);

            $documented = [];
            foreach ($parameters as $parameter) {
                $this->assertIsArray($parameter);
                $name = (string) ($parameter['name'] ?? '');
                $documented[] = $name;
                $this->assertSame('query', $parameter['in'] ?? null, "{$path} {$name} must be a query parameter.");

                if (in_array($name, ['from', 'to'], true)) {
                    $this->assertTrue($parameter['required'] ?? false, "{$path} {$name} must be required.");
                    $this->assertSame('date', $parameter['schema']['format'] ?? null, "{$path} {$name} must use date format.");
                } else {
                    $this->assertNotSame(true, $parameter['required'] ?? false, "{$path} {$name} must remain optional.");
                }
            }

            sort($documented);
            $this->assertSame($expectedNames, $documented, "{$path} query parameters drifted from runtime validation.");
        }
    }

    public function test_management_query_contracts_express_explicit_subjects_and_collections(): void
    {
        $spec = $this->parseSpec();
        $requiredParameters = [
            '/v1/time/attendance/records/export' => ['from', 'to'],
            '/v1/time/overtime/settlements' => ['employment_id'],
            '/v1/time/attendance' => ['month', 'employment_id'],
            '/v1/time/leave/balances' => ['employment_id'],
            '/v1/time/leave/ledger' => ['employment_id', 'leave_type'],
            '/v1/time/overtime/timeoff-balances' => ['employment_id'],
        ];

        foreach ($requiredParameters as $path => $names) {
            $parameters = array_column($this->path($spec, $path)['get']['parameters'], null, 'name');

            foreach ($names as $name) {
                $this->assertTrue($parameters[$name]['required'] ?? false, "{$path} {$name} must be required.");
            }
        }

        foreach ([
            '/v1/time/leave/requests',
            '/v1/time/overtime/requests',
            '/v1/travel/requests',
        ] as $path) {
            $query = $this->path($spec, $path)['get']['x-query-schema'];

            $this->assertIsArray($query);
            $this->assertSame('object', $query['type']);
            $this->assertNotEmpty($query['anyOf']);
        }

        $overtime = array_column(
            $this->path($spec, '/v1/time/overtime/requests')['get']['parameters'],
            null,
            'name',
        );
        $this->assertSame(['self', 'team'], $overtime['view']['schema']['enum']);
    }

    public function test_dashboard_response_documents_its_bounded_panels(): void
    {
        $spec = $this->parseSpec();
        $schemas = $spec['components']['schemas'];

        foreach (['DashboardData', 'DashboardMetric', 'DashboardSections', 'DashboardPendingApproval', 'DashboardNotice', 'DashboardContractAlert'] as $schema) {
            $this->assertArrayHasKey($schema, $schemas);
        }

        $this->assertSame(
            ['asOf', 'freshness', 'freshnessState', 'metrics', 'sections', 'pendingApprovals', 'recentNotices', 'contractAlerts'],
            $schemas['DashboardData']['required'],
        );
        $this->assertArrayNotHasKey('greeting', $schemas['DashboardData']['properties']);
        $this->assertSame(
            ['code', 'label', 'value', 'unit', 'unitLabel', 'status', 'availability', 'reason', 'scope', 'scopeLabel', 'period', 'predicate', 'asOf', 'drilldown', 'trend', 'sourceHash', 'computedAt', 'preview'],
            $schemas['DashboardMetric']['required'],
        );
        $this->assertArrayNotHasKey('trendDirection', $schemas['DashboardMetric']['properties']);
        $this->assertArrayNotHasKey('drilldownLabel', $schemas['DashboardMetric']['properties']);
        $this->assertSame(
            ['departments', 'workforce', 'recruitment'],
            $schemas['DashboardSections']['required'],
        );
        $this->assertSame(
            ['id', 'caseNo', 'title', 'status', 'statusLabel', 'ageDays', 'dueAt'],
            $schemas['DashboardPendingApproval']['required'],
        );
        $this->assertSame(
            ['id', 'title', 'publishedAt', 'requiresAck', 'acknowledged', 'authorName'],
            $schemas['DashboardNotice']['required'],
        );
        $this->assertSame(
            ['employmentId', 'employeeName', 'employeeNo', 'orgName', 'endDate', 'daysRemaining'],
            $schemas['DashboardContractAlert']['required'],
        );
        $this->assertSame(5, $schemas['DashboardData']['properties']['pendingApprovals']['maxItems']);
        $this->assertSame(5, $schemas['DashboardData']['properties']['recentNotices']['maxItems']);
        $this->assertSame(5, $schemas['DashboardData']['properties']['contractAlerts']['maxItems']);
    }

    public function test_yaml_parser_rejects_duplicate_mapping_keys(): void
    {
        $this->expectException(ParseException::class);
        $this->expectExceptionMessage('Duplicate key "type"');

        $this->readYaml("schema:\n  type: object\n  type: string\n");
    }

    private function repositoryRoot(): string
    {
        return (string) realpath(__DIR__.'/../../..');
    }

    /**
     * @return list<string>
     */
    private function documentedPaths(): array
    {
        return array_keys($this->parseSpec()['paths']);
    }

    /**
     * @return array<string, mixed>
     */
    private function parseSpec(): array
    {
        $path = realpath($this->repositoryRoot().'/docs/openapi/openapi.yaml');
        $this->assertNotFalse($path, 'OpenAPI spec is missing at docs/openapi/openapi.yaml');

        $contents = (string) file_get_contents($path);
        $spec = $this->readYaml($contents);

        $this->assertArrayHasKey('paths', $spec);
        $this->assertIsArray($spec['paths']);

        return $spec;
    }

    /**
     * @return array<string, mixed>
     */
    private function readYaml(string $contents): array
    {
        $spec = Yaml::parse($contents);
        $this->assertIsArray($spec, 'The OpenAPI YAML document must be a mapping.');

        return $spec;
    }

    /**
     * @param  array<string, mixed>  $spec
     * @return array<string, mixed>
     */
    private function path(array $spec, string $path): array
    {
        $this->assertArrayHasKey($path, $spec['paths']);

        return $spec['paths'][$path];
    }

    private function isInternal(string $uri): bool
    {
        foreach (self::INTERNAL_PATH_PREFIXES as $prefix) {
            if (str_starts_with(ltrim($uri, '/'), $prefix)) {
                return true;
            }
        }

        return false;
    }
}
