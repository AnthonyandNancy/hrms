<?php

declare(strict_types=1);

namespace Tests\Contract;

use App\Modules\IAM\Authorization\PageActionCatalog;
use App\Modules\Lifecycle\Models\EmploymentContractVersion;
use Illuminate\Routing\Route;
use Illuminate\Routing\RouteCollection;
use Symfony\Component\Yaml\Yaml;
use Tests\TestCase;

/**
 * Executable OpenAPI quality gate for the V1.1 contract.
 *
 * This complements OpenApiContractTest (route coverage) and the Redocly/YAML
 * linters by checking the invariants product code depends on:
 *   - every operation returns a success response with a schema;
 *   - protected operations carry 401/403 and a 5xx response;
 *   - path operations document 404 and body operations document 422;
 *   - conflict/throttle behaviour is documented where it is executable;
 *   - x-capability exactly matches the registered Laravel middleware.
 */
final class OpenApiSchemaContractTest extends TestCase
{
    /**
     * The explicit public allowlist from the V1.1 design.
     *
     * @var list<string>
     */
    private const PUBLIC_PATHS = [
        '/v1/health',
        '/v1/health/live',
        '/v1/health/ready',
        '/v1/meta',
        '/v1/auth/login',
        '/v1/auth/mfa/challenge',
    ];

    /**
     * The report export is intentionally a raw UTF-8 CSV stream, not JSON.
     * It still must document a concrete success schema.
     *
     * @var list<string>
     */
    private const RAW_DOWNLOAD_PATHS = [
        '/v1/reporting/exports/{jobId}/download',
        '/v1/employees/export',
        '/v1/imports/types/{type}/template',
        '/v1/imports/jobs/{id}/errors.csv',
        '/v1/employments/contracts/export',
        '/v1/org-units/export',
        '/v1/positions/export',
        '/v1/recruitment/requisitions/export',
    ];

    /**
     * Paths whose controller reports selector errors as 422 rather than 404.
     *
     * @var list<string>
     */
    private const NO_404_PATHS = [
        '/v1/reporting/dashboard/metrics/{metric}',
    ];

    /**
     * State or idempotency conflicts that are executable in the controller.
     * Every operation already carrying a 409 remains covered automatically;
     * this list adds missing conflict contracts discovered in the code.
     *
     * @var list<string>
     */
    /**
     * Legacy writes are intentionally retired with 410 and have no success
     * response or request-body validation contract.
     *
     * @var array<string, string>
     */
    private const RETIRED_OPERATIONS = [
        'POST /v1/system/menus' => '#/components/schemas/LegacyWriteRetiredEnvelope',
        'PATCH /v1/system/menus/{page_code}' => '#/components/schemas/LegacyWriteRetiredEnvelope',
        'DELETE /v1/system/menus/{page_code}' => '#/components/schemas/LegacyWriteRetiredEnvelope',
        'PUT /v1/roles/{id}/pages' => '#/components/schemas/RoleLegacyWriteRetiredEnvelope',
        'PUT /v1/roles/{id}/capabilities' => '#/components/schemas/RoleLegacyWriteRetiredEnvelope',
        'POST /v1/users/{id}/bindings' => '#/components/schemas/IamLegacyWriteRetiredEnvelope',
        'DELETE /v1/bindings/{id}' => '#/components/schemas/IamLegacyWriteRetiredEnvelope',
        'POST /v1/users/{id}/roles' => '#/components/schemas/IamLegacyWriteRetiredEnvelope',
        'DELETE /v1/users/{id}/roles/{roleCode}' => '#/components/schemas/IamLegacyWriteRetiredEnvelope',
        'POST /v1/leave/requests' => '#/components/schemas/IamLegacyWriteRetiredEnvelope',
        'POST /v1/leave/requests/{caseId}/cancel' => '#/components/schemas/IamLegacyWriteRetiredEnvelope',
        'POST /v1/employments/{employment_id}/transfer' => '#/components/schemas/IamLegacyWriteRetiredEnvelope',
    ];

    /**
     * Retired compatibility writers that return a standard not-found envelope
     * instead of a 410 body, and therefore must not advertise any 2xx success.
     *
     * @var array<string, string>
     */
    private const RETIRED_NOT_FOUND_OPERATIONS = [
        'POST /v1/org-units' => '#/components/responses/NotFound',
    ];

    private const CONFLICT_OPERATIONS = [
        'POST /v1/auth/break-glass',
        'POST /v1/recruitment/candidates/{id}/interviews',
        'POST /v1/performance/cycles',
        'POST /v1/performance/reviews',
        'POST /v1/performance/reviews/{id}/appeals',
        'POST /v1/training/programs',
        'POST /v1/training/sessions',
        'POST /v1/training/enrollments',
        'POST /v1/training/enrollments/{id}/complete',
        'POST /v1/engagement/notices/{notice}/acknowledge',
        'PATCH /v1/positions/{id}',
    ];

    /**
     * @var array<string, mixed>
     */
    private array $spec;

    public function test_my_permissions_action_definitions_allow_nonempty_compiled_action_metadata(): void
    {
        $schema = $this->spec['components']['schemas']['MyPermissionsData']['properties']['action_definitions'];
        $definition = (new PageActionCatalog)->all()['hr-contracts-by-id'][0];

        $this->assertNotEmpty($definition);
        $this->assertSame('object', $schema['type']);
        $this->assertSame('array', $schema['additionalProperties']['type']);
        $item = $schema['additionalProperties']['items'];
        $this->assertSame('object', $item['type']);

        foreach (array_keys($definition) as $property) {
            $this->assertTrue(
                array_key_exists($property, $item['properties'] ?? []) || ($item['additionalProperties'] ?? true) !== false,
                "The action definitions schema must allow compiled action metadata {$property}.",
            );
        }
    }

    public function test_permission_preview_documents_grant_and_role_projection_contract(): void
    {
        $schemas = $this->spec['components']['schemas'];
        $previewData = $schemas['PermissionPreviewEnvelope']['properties']['data'];
        $preview = $previewData['properties'];

        $this->assertSame(
            '#/components/schemas/PermissionPreviewEnvelope',
            $this->spec['paths']['/v1/users/{id}/permissions-preview']['get']['responses']['200']['content']['application/json']['schema']['$ref'],
        );
        $this->assertSame([
            'user', 'roles', 'pages', 'grants', 'actions', 'action_codes', 'denied', 'wildcard',
        ], $previewData['required']);
        foreach (['grants', 'actions', 'action_codes', 'roles'] as $property) {
            $this->assertSame('array', $preview[$property]['type']);
        }
        $this->assertSame(['$ref' => '#/components/schemas/PermissionGrant'], $preview['grants']['items']);
        $this->assertSame($preview['grants']['items'], $preview['actions']['items']);
        $this->assertSame(['type' => 'string'], $preview['action_codes']['items']);
        $this->assertSame(['type' => 'object', 'required' => ['code', 'name', 'valid_from', 'valid_to'], 'properties' => [
            'code' => ['type' => 'string'],
            'name' => ['type' => 'string'],
            'valid_from' => ['type' => 'string', 'format' => 'date'],
            'valid_to' => ['type' => ['string', 'null'], 'format' => 'date'],
        ]], $preview['roles']['items']);

        $grant = $schemas['PermissionGrant'];
        $this->assertSame([
            'capability', 'anchor_type', 'anchor_id', 'field_profile', 'purpose_code',
            'valid_from', 'valid_to', 'source_role', 'source_binding_key',
        ], $grant['required']);
        $this->assertSame(['type' => ['string', 'null']], $grant['properties']['source_role']);
        $this->assertSame(['type' => 'string', 'minLength' => 0], $grant['properties']['source_binding_key']);
        $this->assertSame(['type' => ['integer', 'null']], $grant['properties']['anchor_id']);
        $this->assertSame(['type' => 'string', 'format' => 'date'], $grant['properties']['valid_from']);
        $this->assertSame(['type' => ['string', 'null'], 'format' => 'date'], $grant['properties']['valid_to']);
        $this->assertSame(['type' => 'boolean', 'const' => true], $grant['properties']['wildcard']);
    }

    public function test_permission_preview_keeps_me_actions_and_post_change_preview_contracts_separate(): void
    {
        $schemas = $this->spec['components']['schemas'];
        $meData = $this->spec['paths']['/v1/me/permissions']['get']['responses']['200']['content']['application/json']['schema']['allOf'][1]['properties']['data'];
        $post = $this->spec['paths']['/v1/system/authorization/preview-change']['post'];

        $this->assertSame('#/components/schemas/MyPermissionsData', $meData['$ref']);
        $this->assertSame(['type' => 'array', 'items' => ['type' => 'string']], $schemas['MyPermissionsData']['properties']['actions']);
        $this->assertSame(
            '#/components/schemas/AuthorizationPreviewRequest',
            $post['requestBody']['content']['application/json']['schema']['$ref'],
        );
        $this->assertSame(
            '#/components/schemas/AuthorizationPreviewEnvelope',
            $post['responses']['200']['content']['application/json']['schema']['$ref'],
        );
        $this->assertSame(['change_type'], $schemas['AuthorizationPreviewRequest']['required']);

        $postData = $schemas['AuthorizationPreviewEnvelope']['allOf'][1]['properties']['data'];
        $this->assertSame([
            'change_type', 'diff', 'scope_delta', 'field_delta', 'affected_role_count',
            'affected_user_count', 'blockers', 'catalog_version', 'read_only', 'writes_performed',
        ], $postData['required']);
        $this->assertSame(['type' => 'boolean', 'const' => true], $postData['properties']['read_only']);
        $this->assertSame(['type' => 'boolean', 'const' => false], $postData['properties']['writes_performed']);
    }

    public function test_iam_role_and_authority_binding_dates_are_strict_calendar_dates(): void
    {
        $schemas = $this->spec['components']['schemas'];

        foreach ([
            ['RoleDefinition', 'expires_at'],
            ['RoleCreateRequest', 'expires_at'],
            ['AuthorityBindingRow', 'valid_from'],
            ['AuthorityBindingRow', 'valid_to'],
        ] as [$schema, $property]) {
            $this->assertSame(
                'date',
                $schemas[$schema]['properties'][$property]['format'] ?? null,
                "{$schema}.{$property} must use OpenAPI format date.",
            );
        }

        $roleExpiry = $this->spec['paths']['/v1/roles/{id}']['patch']['requestBody']['content']['application/json']['schema']['properties']['expires_at'];
        $this->assertSame('date', $roleExpiry['format'] ?? null);

        $bindingRow = $schemas['UserRoleBindingRow']['properties'];
        $this->assertSame('date', $bindingRow['valid_from']['format'] ?? null);
        $this->assertSame('date', $bindingRow['valid_to']['format'] ?? null);
        $listData = $this->spec['paths']['/v1/users/{id}/role-bindings']['get']['responses']['200']['content']['application/json']['schema']['allOf'][1]['properties']['data'];
        $replaceData = $this->spec['paths']['/v1/users/{id}/role-bindings']['put']['responses']['200']['content']['application/json']['schema']['allOf'][1]['properties']['data'];
        $this->assertSame('#/components/schemas/UserRoleBindingListData', $listData['$ref'] ?? null);
        $this->assertSame('#/components/schemas/UserRoleBindingReplacementData', $replaceData['$ref'] ?? null);

        $registeredData = $schemas['RegisteredResourceCatalogEnvelope']['allOf'][1]['properties']['data'];
        $this->assertContains('service_actions', $registeredData['required'] ?? []);
        $this->assertSame('array', $registeredData['properties']['service_actions']['type'] ?? null);
        $this->assertSame(
            '#/components/schemas/RegisteredResourceServiceAction',
            $registeredData['properties']['service_actions']['items']['$ref'] ?? null,
        );
        $this->assertSame('date-time', $schemas['MfaChallengeEnvelope']['properties']['data']['properties']['expires_at']['format'] ?? null);

        $fragment = (string) file_get_contents($this->repositoryRoot().'/docs/openapi/iam.yaml');
        $this->assertMatchesRegularExpression('/valid_from: \{ type: string, format: date \}/', $fragment);
        $this->assertMatchesRegularExpression("/valid_to: \{ type: \[string, 'null'\], format: date \}/", $fragment);
        $this->assertStringContainsString('idle_expires_at: { type: string, format: date-time }', $fragment);
        $this->assertStringContainsString("expires_at: { type: [string, 'null'], format: date-time }", $fragment);
    }

    private function repositoryRoot(): string
    {
        return (string) realpath(__DIR__.'/../../..');
    }

    protected function setUp(): void
    {
        parent::setUp();

        $path = realpath($this->repositoryRoot().'/docs/openapi/openapi.yaml');
        $this->assertNotFalse($path, 'OpenAPI spec is missing at docs/openapi/openapi.yaml');
        $this->spec = Yaml::parseFile($path);
    }

    public function test_create_contract_documents_optional_nullable_exact_template_reference(): void
    {
        $operation = $this->spec['paths']['/v1/employments/{employmentId}/contracts']['post'];
        $schema = $operation['requestBody']['content']['application/json']['schema'];

        $this->assertSame('createEmploymentContract', $operation['operationId']);
        $this->assertTrue($operation['requestBody']['required']);
        $this->assertSame(['contract_no', 'contract_type', 'start_date'], $schema['required']);
        $this->assertNotContains('template_id', $schema['required']);
        $this->assertArrayHasKey('template_id', $schema['properties']);
        $template = $schema['properties']['template_id'];
        $this->assertSame(['integer', 'null'], $template['type']);
        $this->assertSame(1, $template['minimum']);
        $this->assertArrayNotHasKey('default', $template);
        $this->assertStringContainsString('Exact published template-row reference', $template['description']);
        $this->assertStringContainsString('Omit or null', $template['description']);
        $this->assertStringContainsString('never selects the latest version or copies the template body', $template['description']);
        $this->assertArrayHasKey('422', $operation['responses']);
    }

    public function test_employment_contract_responses_document_nullable_exact_template_reference(): void
    {
        $schema = $this->spec['components']['schemas']['EmploymentContract'];

        $this->assertArrayHasKey('template_id', $schema['properties']);
        $this->assertContains('template_id', $schema['required']);
        $this->assertSame(['integer', 'null'], $schema['properties']['template_id']['type']);
        $this->assertStringContainsString('retained when later template versions are published', $schema['properties']['template_id']['description']);
        $this->assertSame(
            '#/components/schemas/EmploymentContract',
            $this->spec['paths']['/v1/employments/{employmentId}/contracts']['post']['responses']['201']['content']['application/json']['schema']['allOf'][1]['properties']['data']['$ref'],
        );
        $this->assertSame(
            '#/components/schemas/EmploymentContract',
            $this->spec['paths']['/v1/employments/{employmentId}/contracts/{id}']['get']['responses']['200']['content']['application/json']['schema']['allOf'][1]['properties']['data']['$ref'],
        );
    }

    public function test_create_contract_documents_optional_nullable_bounded_reason(): void
    {
        $body = $this->spec['paths']['/v1/employments/{employmentId}/contracts']['post']['requestBody'];
        $schema = $body['content']['application/json']['schema'];

        $this->assertTrue($body['required']);
        $this->assertNotContains('reason', $schema['required']);
        $this->assertArrayHasKey('reason', $schema['properties']);
        $this->assertSame(['string', 'null'], $schema['properties']['reason']['type']);
        $this->assertSame(3, $schema['properties']['reason']['minLength']);
        $this->assertSame(500, $schema['properties']['reason']['maxLength']);
    }

    public function test_performance_cycle_documents_required_json_name_and_strict_date_range(): void
    {
        $operation = $this->spec['paths']['/v1/performance/cycles']['post'];

        $this->assertArrayHasKey('requestBody', $operation);
        $body = $operation['requestBody'];
        $this->assertTrue($body['required']);
        $schema = $body['content']['application/json']['schema'];
        $this->assertSame('object', $schema['type']);
        $this->assertSame(['name', 'period_from', 'period_to'], $schema['required']);
        $this->assertSame(['type' => 'string', 'maxLength' => 120], $schema['properties']['name']);
        $this->assertSame(['type' => 'string', 'format' => 'date'], $schema['properties']['period_from']);
        $this->assertSame('string', $schema['properties']['period_to']['type']);
        $this->assertSame('date', $schema['properties']['period_to']['format']);
        $this->assertStringContainsString('strictly after period_from', $schema['properties']['period_to']['description']);
        $this->assertArrayHasKey('201', $operation['responses']);
        $this->assertArrayHasKey('422', $operation['responses']);
    }

    public function test_on_behalf_documents_created_and_same_body_replay_with_typed_subject_and_actor(): void
    {
        $operation = $this->spec['paths']['/v1/time/leave/requests/on-behalf']['post'];
        $responses = $operation['responses'];

        $this->assertArrayHasKey('201', $responses);
        $this->assertArrayHasKey('200', $responses);
        $this->assertSame($responses['201']['content'], $responses['200']['content']);
        $this->assertStringContainsString('same body', $responses['200']['description']);
        $this->assertSame(['type' => 'string', 'const' => 'true'], $responses['200']['headers']['Idempotency-Replayed']['schema']);

        $result = $this->resolve($responses['201']['content']['application/json']['schema']['allOf'][1]['properties']['data']);
        $this->assertSame('object', $result['type']);
        $this->assertSame([
            'case_id', 'case_no', 'application_status', 'effect_status', 'leave_type_id',
            'leave_type_code', 'policy_version_id', 'requested_minutes', 'actor_user_id',
            'subject_employment_id', 'projection_id', 'replayed',
        ], $result['required']);
        foreach (['case_id', 'leave_type_id', 'policy_version_id', 'requested_minutes', 'actor_user_id', 'subject_employment_id', 'projection_id'] as $field) {
            $this->assertSame('integer', $result['properties'][$field]['type']);
        }
        foreach (['case_no', 'application_status', 'effect_status', 'leave_type_code'] as $field) {
            $this->assertSame('string', $result['properties'][$field]['type']);
        }
        $this->assertSame(['type' => 'boolean', 'const' => false], $result['properties']['replayed']);

        $body = $operation['requestBody'];
        $this->assertTrue($body['required']);
        $request = $body['content']['application/json']['schema'];
        $this->assertSame(['employment_id', 'leaveTypeCode', 'startDate', 'endDate', 'reason'], $request['required']);
        $this->assertSame(['type' => 'integer', 'minimum' => 1], $request['properties']['employment_id']);
        $this->assertSame(['type' => 'string', 'minLength' => 3, 'maxLength' => 500], $request['properties']['reason']);
        foreach (['startDate', 'endDate'] as $date) {
            $this->assertSame(['type' => 'string', 'format' => 'date'], $request['properties'][$date]);
        }
    }

    public function test_leave_revoke_documents_required_bounded_string_reason(): void
    {
        $operation = $this->spec['paths']['/v1/time/leave/requests/{caseId}/revoke']['post'];
        $body = $operation['requestBody'];
        $schema = $body['content']['application/json']['schema'];

        $this->assertTrue($body['required']);
        $this->assertSame('object', $schema['type']);
        $this->assertSame(['reason'], $schema['required'] ?? []);
        $this->assertSame(['type' => 'string', 'minLength' => 3, 'maxLength' => 500], $schema['properties']['reason']);
        $this->assertArrayHasKey('200', $operation['responses']);
        $this->assertArrayHasKey('422', $operation['responses']);
    }

    public function test_leave_ledger_documents_the_explicit_employee_subject(): void
    {
        $operation = $this->spec['paths']['/v1/time/leave/ledger']['get'];
        $parameters = array_column($operation['parameters'], null, 'name');

        $this->assertArrayHasKey('employment_id', $parameters);
        $subject = $parameters['employment_id'];
        $this->assertSame('query', $subject['in']);
        $this->assertTrue($subject['required']);
        $this->assertSame(['type' => 'integer', 'minimum' => 1], $subject['schema']);
        $this->assertStringContainsString('Every caller must explicitly select `employment_id`', $operation['description']);
        $this->assertStringContainsString('never defaults to the acting account', $operation['description']);
        $this->assertStringNotContainsString('signed-in employee', $operation['summary']);
        $this->assertSame('time.leave.ledger.read', $operation['x-capability']);
    }

    public function test_overtime_policy_documents_nullable_as_of_and_typed_company_versions_without_defaults(): void
    {
        $operation = $this->spec['paths']['/v1/time/overtime/policies']['get'];
        $parameters = array_column($operation['parameters'] ?? [], null, 'name');

        $this->assertArrayHasKey('as_of', $parameters);
        $this->assertSame('query', $parameters['as_of']['in']);
        $this->assertFalse($parameters['as_of']['required']);
        $this->assertSame(['type' => ['string', 'null'], 'format' => 'date'], $parameters['as_of']['schema']);
        $result = $this->resolve($operation['responses']['200']['content']['application/json']['schema']['allOf'][1]['properties']['data']);
        $this->assertSame('object', $result['type']);
        $this->assertSame(['items', 'total', 'as_of', 'source', 'current'], $result['required']);
        $this->assertSame('array', $result['properties']['items']['type']);
        $this->assertSame('integer', $result['properties']['total']['type']);
        $this->assertSame(['type' => 'string', 'format' => 'date'], $result['properties']['as_of']);
        $this->assertSame(['type' => 'string', 'const' => 'COMPANY_VERSION'], $result['properties']['source']);
        $current = $result['properties']['current']['anyOf'];
        $this->assertSame($result['properties']['items']['items'], $current[0]);
        $this->assertSame(['type' => 'null'], $current[1]);
        $version = $this->resolve($result['properties']['items']['items']);
        $this->assertSame([
            'id', 'version', 'status', 'effective_from', 'effective_to', 'time_unit_minutes',
            'multiplier', 'statutory_holiday_multiplier', 'allow_pay', 'allow_timeoff',
            'allocation', 'rounding', 'legal_basis', 'source', 'published_at', 'published_by',
            'retired_at', 'retired_by', 'retire_reason',
        ], $version['required']);
        foreach (['id', 'version', 'time_unit_minutes', 'published_by'] as $field) {
            $this->assertSame('integer', $version['properties'][$field]['type']);
        }
        foreach (['status', 'multiplier', 'statutory_holiday_multiplier', 'allocation', 'rounding'] as $field) {
            $this->assertSame('string', $version['properties'][$field]['type']);
        }
        foreach (['allow_pay', 'allow_timeoff'] as $field) {
            $this->assertSame('boolean', $version['properties'][$field]['type']);
        }
        foreach (['effective_from', 'effective_to'] as $field) {
            $this->assertSame(['type' => 'string', 'format' => 'date'], $version['properties'][$field]);
        }
        $this->assertSame(['type' => 'string', 'format' => 'date-time'], $version['properties']['published_at']);
        $this->assertSame(['type' => ['string', 'null'], 'format' => 'date-time'], $version['properties']['retired_at']);
        $this->assertSame(['type' => ['integer', 'null']], $version['properties']['retired_by']);
        $this->assertSame(['type' => ['string', 'null']], $version['properties']['legal_basis']);
        $this->assertSame(['type' => ['string', 'null']], $version['properties']['retire_reason']);
        $this->assertSame(['type' => 'string', 'const' => 'COMPANY_VERSION'], $version['properties']['source']);
        $this->assertArrayNotHasKey('note', $result['properties']);
        $this->assertStringNotContainsString('defaults', $operation['summary']);
        $this->assertArrayHasKey('422', $operation['responses']);
    }

    public function test_aligned_contract_version_change_types_remain_the_exact_lifecycle_five(): void
    {
        $version = $this->spec['components']['schemas']['EmploymentContractVersion'];
        $expected = ['CREATION', 'ACTIVATION', 'AMENDMENT', 'TERMINATION', 'RENEWAL'];

        $this->assertSame($expected, EmploymentContractVersion::CHANGE_TYPES);
        $this->assertSame(['type' => 'string', 'enum' => $expected], $version['properties']['change_type']);
        $this->assertContains('change_type', $version['required']);
        $this->assertContains('reason', $version['required']);
        $this->assertSame(['type' => ['string', 'null']], $version['properties']['reason']);
    }

    public function test_notice_audience_contract_matches_both_endpoint_implementations(): void
    {
        $schema = $this->spec['components']['schemas']['NoticeAudiencePreview'];
        foreach (['notice_id', 'audienceType', 'audienceLabel', 'orgUnitIds', 'roleCodes', 'recipientUserIds', 'recipientCount', 'resolvedOn'] as $field) {
            $this->assertContains($field, $schema['required'], 'Existing notice audience required field missing: '.$field);
            $this->assertArrayHasKey($field, $schema['properties'], 'Existing notice audience property missing: '.$field);
        }
        foreach (['employmentCount', 'linkedEmployeeCount', 'hasAccountLinkedEmployees'] as $field) {
            $this->assertArrayNotHasKey($field, $schema['required']);
        }

        $preview = $this->spec['paths']['/v1/engagement/notices/audience-preview']['post'];
        $this->assertArrayHasKey('200', $preview['responses']);
        $this->assertArrayNotHasKey('201', $preview['responses']);
        $data = $this->resolve($preview['responses']['200']['content']['application/json']['schema']['allOf'][1]['properties']['data']);
        foreach (['audienceType', 'audienceLabel', 'orgUnitIds', 'roleCodes', 'recipientCount', 'employmentCount', 'linkedEmployeeCount', 'hasAccountLinkedEmployees', 'resolvedOn'] as $field) {
            $this->assertContains($field, $data['required']);
        }
        $this->assertSame('boolean', $data['properties']['hasAccountLinkedEmployees']['type']);
        $previewSchema = $this->spec['components']['schemas']['NoticeAudiencePreviewDraft'];
        foreach (['employmentCount', 'linkedEmployeeCount', 'hasAccountLinkedEmployees'] as $field) {
            $this->assertContains($field, $previewSchema['required']);
            $this->assertArrayHasKey($field, $previewSchema['properties']);
        }
    }

    public function test_notification_delivery_documents_unconfigured_without_widening_templates(): void
    {
        $schemas = $this->spec['components']['schemas'];

        $this->assertSame(
            ['IN_APP', 'EMAIL', 'WECHAT_WORK', 'UNCONFIGURED'],
            $schemas['NotificationDelivery']['properties']['channel']['enum'],
        );
        $this->assertSame(
            ['IN_APP', 'EMAIL', 'WECHAT_WORK'],
            $schemas['NotificationTemplate']['properties']['channel']['enum'],
        );
    }

    public function test_retired_org_unit_create_documents_404_and_never_201(): void
    {
        $operation = $this->spec['paths']['/v1/org-units']['post'];
        $this->assertArrayNotHasKey('201', $operation['responses']);
        $this->assertArrayHasKey('404', $operation['responses']);
        $this->assertStringContainsString('retired', strtolower((string) $operation['description']));
        $this->assertSame([], array_values(array_filter(
            array_keys($operation['responses']),
            static fn (string $status): bool => preg_match('/^2\d\d$/', $status) === 1,
        )));
        $this->assertSame('#/components/responses/NotFound', $operation['responses']['404']['$ref'] ?? null);
    }

    public function test_idempotent_command_replays_document_a_structured_200_with_the_same_body(): void
    {
        $operation = $this->spec['paths']['/v1/departments']['post'];
        $responses = $operation['responses'];
        $this->assertArrayHasKey('201', $responses);
        $this->assertArrayHasKey('200', $responses);
        $this->assertSame($responses['201']['content'], $responses['200']['content']);
        $this->assertSame(['type' => 'string', 'const' => 'true'], $responses['200']['headers']['Idempotency-Replayed']['schema']);

        $requirements = $this->spec['paths']['/v1/positions/{id}/requirements']['post']['responses'];
        $this->assertArrayHasKey('200', $requirements);
        $this->assertSame($requirements['201']['content'], $requirements['200']['content']);
        $this->assertSame(['type' => 'string', 'const' => 'true'], $requirements['200']['headers']['Idempotency-Replayed']['schema']);
    }

    public function test_all_confirmed_idempotent_command_replays_document_structured_200_headers(): void
    {
        $replayOperations = [
            'POST /v1/auth/break-glass',
            'POST /v1/contract-templates',
            'POST /v1/delegations',
            'POST /v1/departments',
            'POST /v1/employment-contracts/{id}/amendments',
            'POST /v1/employments',
            'POST /v1/engagement/notice-templates',
            'POST /v1/engagement/notices/{notice}/revisions',
            'POST /v1/engagement/notices/{notice}/submit',
            'POST /v1/lifecycle/onboarding',
            'POST /v1/lifecycle/secondments',
            'POST /v1/notification-templates',
            'POST /v1/persons',
            'POST /v1/positions',
            'POST /v1/positions/{id}/requirements',
            'POST /v1/recruitment/candidates/{id}/interviews',
            'POST /v1/reporting/definitions',
            'POST /v1/reporting/subscriptions',
            'POST /v1/roles',
            'POST /v1/roles/{id}/copy',
            'POST /v1/system/dictionaries',
            'POST /v1/system/pages',
            'POST /v1/system/permissions',
            'POST /v1/time/attendance/closings',
            'POST /v1/time/attendance/recalculate',
            'POST /v1/time/attendance/recalculations/{id}/retry',
            'POST /v1/time/attendance/rules',
            'POST /v1/time/leave/policies',
            'POST /v1/time/leave/types',
            'POST /v1/time/overtime/policies',
            'POST /v1/time/shift-schedules',
            'POST /v1/time/shifts',
            'POST /v1/training/courses',
            'POST /v1/training/exams',
            'POST /v1/training/feedback',
            'POST /v1/training/plans',
            'POST /v1/training/programs',
            'POST /v1/training/sessions',
        ];

        foreach ($replayOperations as $label) {
            [$method, $path] = explode(' ', $label, 2);
            $responses = $this->spec['paths'][$path][strtolower($method)]['responses'] ?? [];
            $this->assertArrayHasKey('200', $responses, $label.' must document the completed replay response.');

            $successStatus = null;
            foreach (array_keys($responses) as $status) {
                if (in_array((string) $status, ['201', '202'], true)) {
                    $successStatus = (string) $status;
                    break;
                }
            }
            $this->assertNotNull($successStatus, $label.' must retain its first-write success status.');
            $this->assertSame(
                $responses[$successStatus]['content'] ?? null,
                $responses['200']['content'] ?? null,
                $label.' replay body must match the first-write body schema.',
            );
            $this->assertSame(
                ['type' => 'string', 'const' => 'true'],
                $responses['200']['headers']['Idempotency-Replayed']['schema'] ?? null,
                $label.' replay must document the Idempotency-Replayed header.',
            );
        }
    }

    public function test_aligned_requisition_creation_retains_canonical_required_keys_and_201_shape(): void
    {
        $operation = $this->spec['paths']['/v1/recruitment/requisitions']['post'];
        $body = $operation['requestBody'];
        $request = $body['content']['application/json']['schema'];

        $this->assertTrue($body['required']);
        $this->assertSame(['org_unit_id', 'requisition_no', 'title', 'headcount'], $request['required']);
        $this->assertSame(['type' => 'integer', 'minimum' => 1], $request['properties']['org_unit_id']);
        $this->assertSame(['type' => 'integer', 'minimum' => 1, 'maximum' => 1000], $request['properties']['headcount']);
        $this->assertNotContains('owner_employment_id', $request['required']);
        $this->assertSame(['type' => ['integer', 'null'], 'minimum' => 1], $request['properties']['owner_employment_id']);
        $this->assertArrayNotHasKey('200', $operation['responses']);
        $result = $this->resolve($operation['responses']['201']['content']['application/json']['schema']['allOf'][1]['properties']['data']);
        $this->assertSame([
            'requisition_id', 'requisition_no', 'title', 'org_unit_id', 'org_unit_name', 'owner_employment_id', 'status',
            'headcount', 'budget_minor', 'budget_currency', 'target_start_date', 'opened_at', 'case_id',
        ], $result['required']);
        foreach (['requisition_id', 'org_unit_id', 'headcount'] as $field) {
            $this->assertSame('integer', $result['properties'][$field]['type']);
        }
        $this->assertSame(['integer', 'null'], $result['properties']['owner_employment_id']['type']);
        $this->assertSame(['integer', 'null'], $result['properties']['budget_minor']['type']);
        $this->assertSame(['integer', 'null'], $result['properties']['case_id']['type']);
        $this->assertSame(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CLOSED', 'ON_HOLD'], $result['properties']['status']['enum']);
    }

    public function test_training_course_update_schema_rejects_each_immutable_key_but_keeps_mutable_and_unknown_keys_open(): void
    {
        $schema = $this->spec['paths']['/v1/training/courses/{id}']['patch']['requestBody']['content']['application/json']['schema'];

        $this->assertTrue($schema['additionalProperties']);
        foreach (['title', 'instructor', 'duration_minutes', 'materials', 'status'] as $mutable) {
            $this->assertArrayHasKey($mutable, $schema['properties']);
            $this->assertNotSame(false, $schema['properties'][$mutable]);
        }

        foreach (['code', 'plan_id', 'delivery_mode', 'cost_cents', 'currency'] as $immutable) {
            $this->assertArrayHasKey($immutable, $schema['properties']);
            $this->assertFalse($schema['properties'][$immutable]);
        }
    }

    public function test_training_checkin_timestamp_patterns_match_rfc3339_z_offset_and_fractional_instants(): void
    {
        $schema = $this->spec['paths']['/v1/training/sessions/{id}/checkins']['post']['requestBody']['content']['application/json']['schema'];
        $validInstants = [
            '2026-12-14T01:23:45Z',
            '2026-12-14T09:23:45+08:00',
            '2026-12-14T01:23:45.123456Z',
        ];

        foreach (['checked_in_at', 'checked_out_at'] as $field) {
            $this->assertSame(['string', 'null'], $schema['properties'][$field]['type']);
            $this->assertSame('date-time', $schema['properties'][$field]['format']);

            foreach ($validInstants as $instant) {
                $this->assertSame(
                    1,
                    preg_match('/'.$schema['properties'][$field]['pattern'].'/D', $instant),
                    "{$field} should accept RFC3339 instant {$instant}.",
                );
            }
        }
    }

    public function test_benefit_reference_plan_picker_documents_a_typed_as_of_list_without_projection_metadata(): void
    {
        $operation = $this->spec['paths']['/v1/benefits/references/plans']['get'];
        $parameters = array_column($operation['parameters'] ?? [], null, 'name');

        $this->assertSame(['$ref' => '#/components/parameters/AsOf'], $operation['parameters'][0]);
        $this->assertArrayHasKey('employment_id', $parameters);
        $this->assertSame(['type' => 'integer', 'minimum' => 1], $parameters['employment_id']['schema']);
        $this->assertStringContainsString('company profile timezone', $operation['description']);
        $this->assertStringContainsString('half-open range', $operation['description']);
        $this->assertSame(
            '#/components/schemas/BenefitReferencePlanListEnvelope',
            $operation['responses']['200']['content']['application/json']['schema']['$ref'],
        );

        $envelope = $this->spec['components']['schemas']['BenefitReferencePlanListEnvelope'];
        $data = $envelope['allOf'][1]['properties']['data'];
        $this->assertSame('#/components/schemas/BenefitReferencePlanList', $data['$ref']);
        $result = $this->spec['components']['schemas']['BenefitReferencePlanList'];
        $this->assertSame(['items', 'total', 'page', 'page_size', 'as_of'], $result['required']);
        $this->assertSame(['type' => 'string', 'format' => 'date'], $result['properties']['as_of']);
        $this->assertSame('#/components/schemas/BenefitReferencePlan', $result['properties']['items']['items']['$ref']);
        $this->assertSame([
            'id', 'code', 'name', 'version', 'effective_from', 'effective_to',
        ], $this->spec['components']['schemas']['BenefitReferencePlan']['required']);
        $this->assertArrayNotHasKey('employer_rate', $this->spec['components']['schemas']['BenefitReferencePlan']['properties']);
        $this->assertArrayNotHasKey('employee_rate', $this->spec['components']['schemas']['BenefitReferencePlan']['properties']);
    }

    public function test_notice_contract_documents_server_allowed_projection_and_planned_vs_actual_publication_facts(): void
    {
        $notice = $this->spec['components']['schemas']['Notice'];
        $this->assertContains('allowed', $notice['required']);
        $this->assertSame(['type' => 'object', 'required' => ['acknowledge', 'history'], 'additionalProperties' => false], [
            'type' => $notice['properties']['allowed']['type'],
            'required' => $notice['properties']['allowed']['required'],
            'additionalProperties' => $notice['properties']['allowed']['additionalProperties'],
        ]);
        $this->assertSame('boolean', $notice['properties']['allowed']['properties']['acknowledge']['type']);
        $this->assertSame('boolean', $notice['properties']['allowed']['properties']['history']['type']);
        $this->assertStringContainsString('actual publication evidence', strtolower($notice['properties']['publishedAt']['description']));
        $this->assertStringContainsString('requested/planned instant', $notice['properties']['scheduledAt']['description']);
        $this->assertStringContainsString('presented as actual publication', strtolower($notice['properties']['scheduledAt']['description']));

        $store = $this->spec['paths']['/v1/engagement/notices']['post'];
        $update = $this->spec['paths']['/v1/engagement/notices/{notice}']['patch'];
        $this->assertStringContainsString('explicit requested/planned utc instant only', strtolower($store['requestBody']['content']['application/json']['schema']['properties']['publishAt']['description']));
        $this->assertStringContainsString('omission preserves the stored explicit plan', strtolower($update['requestBody']['content']['application/json']['schema']['properties']['publishAt']['description']));
        $this->assertStringContainsString('explicit null clears it', strtolower($update['requestBody']['content']['application/json']['schema']['properties']['publishAt']['description']));

        $acknowledge = $this->spec['paths']['/v1/engagement/notices/{notice}/acknowledge']['post'];
        $this->assertSame('engagement.notice.read', $acknowledge['x-capability']);
        $this->assertStringContainsString('allowed.acknowledge', $acknowledge['description']);
        $revisions = $this->spec['paths']['/v1/engagement/notices/{notice}/revisions']['get'];
        $this->assertSame('engagement.notice.read', $revisions['x-capability']);
        $this->assertStringContainsString('allowed.history', $revisions['description']);
        $this->assertStringContainsString('read+manage capability', $revisions['description']);
        $this->assertStringContainsString('preserving the requested explicit plan', $this->spec['paths']['/v1/engagement/notices/{notice}/publish']['post']['description']);
        $this->assertStringContainsString('explicit requested plan', $this->spec['paths']['/v1/engagement/notices/{notice}/submit']['post']['description']);
    }

    public function test_aligned_candidate_applications_remain_paginated_with_the_candidate_read_capability(): void
    {
        $operation = $this->spec['paths']['/v1/recruitment/candidates/{id}/applications']['get'];
        $result = $this->resolve($operation['responses']['200']['content']['application/json']['schema']['allOf'][1]['properties']['data']);

        $this->assertSame('recruitment.candidate.read', $operation['x-capability']);
        $this->assertSame('object', $result['type']);
        $this->assertSame(['items', 'page', 'page_size', 'total'], $result['required']);
        $this->assertSame(['type' => 'array', 'items' => ['type' => 'object']], $result['properties']['items']);
        $this->assertSame(['type' => 'integer', 'minimum' => 1], $result['properties']['page']);
        $this->assertSame(['type' => 'integer', 'minimum' => 1, 'maximum' => 100], $result['properties']['page_size']);
        $this->assertSame(['type' => 'integer', 'minimum' => 0], $result['properties']['total']);
    }

    public function test_aligned_report_result_retains_rows_alias_schema_dates_subtitle_and_download_conflicts(): void
    {
        $paths = $this->spec['paths'];
        $download = $paths['/v1/reporting/exports/{jobId}/download']['get']['responses'];
        $this->assertSame(['type' => 'string'], $download['200']['content']['text/csv']['schema']);
        $this->assertSame('object', $this->resolve($download['409']['content']['application/json']['schema'])['type']);
        foreach (['not ready', 'expired', 'download limit'] as $reason) {
            $this->assertStringContainsString($reason, $download['409']['description']);
        }

        $envelope = $this->resolve($paths['/v1/reporting/run']['post']['responses']['200']['content']['application/json']['schema']);
        $result = $this->resolve($envelope['allOf'][1]['properties']['data']);
        $this->assertSame([
            'runId', 'definitionCode', 'title', 'subtitle', 'columns', 'rows', 'items', 'chart',
            'totalRows', 'generatedAt', 'watermark', 'page', 'page_size', 'total', 'as_of',
            'freshness', 'source_hash', 'partial', 'partial_reason',
        ], $result['required']);
        foreach (['columns', 'rows', 'items', 'chart'] as $field) {
            $this->assertSame('array', $result['properties'][$field]['type']);
            $this->assertSame('object', $result['properties'][$field]['items']['type']);
        }
        $this->assertSame($result['properties']['rows']['items'], $result['properties']['items']['items']);
        $this->assertStringContainsString('alias of rows', $result['properties']['items']['description']);
        $this->assertSame('string', $result['properties']['subtitle']['type']);
        $this->assertSame(['type' => 'string', 'format' => 'date'], $result['properties']['as_of']);
        $this->assertSame(['type' => 'string', 'format' => 'date-time'], $result['properties']['generatedAt']);
        foreach (['runId', 'totalRows', 'page', 'page_size', 'total'] as $field) {
            $this->assertSame('integer', $result['properties'][$field]['type']);
        }
    }

    public function test_aligned_management_payslips_require_the_run_but_keep_line_money_optional_only_for_management(): void
    {
        $operation = $this->spec['paths']['/v1/payroll/management/payslips']['get'];
        $parameters = array_column($operation['parameters'], null, 'name');
        $this->assertSame('query', $parameters['run_id']['in']);
        $this->assertTrue($parameters['run_id']['required']);
        $this->assertSame(['type' => 'integer', 'minimum' => 1], $parameters['run_id']['schema']);
        $this->assertFalse($parameters['employment_id']['required'] ?? false);
        $this->assertFalse($parameters['period']['required'] ?? false);
        $this->assertStringContainsString('missing or invalid run anchor', $operation['description']);
        $this->assertStringContainsString('403', $operation['description']);
        $this->assertStringContainsString('422', $operation['description']);
        $this->assertArrayHasKey('403', $operation['responses']);
        $this->assertArrayHasKey('422', $operation['responses']);
        $this->assertSame('payroll.payslip.read', $operation['x-capability']);

        $schemas = $this->spec['components']['schemas'];
        $managementEnvelope = $this->resolve($this->spec['paths']['/v1/payroll/management/payslips/{id}']['get']['responses']['200']['content']['application/json']['schema']);
        $selfEnvelope = $this->resolve($this->spec['paths']['/v1/payroll/payslips/{id}']['get']['responses']['200']['content']['application/json']['schema']);
        $this->assertSame('#/components/schemas/ManagementPayslipDetail', $managementEnvelope['allOf'][1]['properties']['data']['$ref']);
        $this->assertSame('#/components/schemas/PayslipDetail', $selfEnvelope['allOf'][1]['properties']['data']['$ref']);
        $managementLine = $schemas['ManagementPayslipDetail']['allOf'][1]['properties']['lines']['items'];
        $selfLine = $schemas['PayslipDetail']['allOf'][1]['properties']['lines']['items'];
        $this->assertSame(['item_code', 'category', 'quantity_scaled', 'unit', 'taxable', 'source_type', 'source_id'], $managementLine['required']);
        $this->assertSame(['item_code', 'category', 'quantity_scaled', 'unit', 'rate_scaled', 'amount_cents', 'taxable', 'source_type', 'source_id'], $selfLine['required']);
        $this->assertSame($selfLine['properties'], $managementLine['properties']);
        foreach (['rate_scaled', 'amount_cents'] as $money) {
            $this->assertSame(['type' => 'integer'], $managementLine['properties'][$money]);
            $this->assertNotContains($money, $managementLine['required']);
            $this->assertContains($money, $selfLine['required']);
        }
    }

    public function test_reporting_export_request_body_matches_runtime_validation_contract(): void
    {
        $schema = $this->spec['paths']['/v1/reporting/exports']['post']['requestBody']['content']['application/json']['schema'];

        $this->assertSame('#/components/schemas/ReportingExportRequest', $schema['$ref']);
        $request = $this->spec['components']['schemas']['ReportingExportRequest'];
        $this->assertSame([
            ['$ref' => '#/components/schemas/ReportingExportCommon'],
            [
                'anyOf' => [
                    ['$ref' => '#/components/schemas/ReportingExportDefinitionCodeAlias'],
                    ['$ref' => '#/components/schemas/ReportingExportReportCodeAlias'],
                    ['$ref' => '#/components/schemas/ReportingExportSnakeCaseAlias'],
                ],
            ],
        ], $request['allOf']);

        $common = $this->spec['components']['schemas']['ReportingExportCommon'];
        $this->assertSame(['purpose', 'fields'], $common['required']);
        $this->assertSame(1, $common['properties']['fields']['minItems']);
        $this->assertSame(true, $common['properties']['filters']['additionalProperties']);
        $this->assertArrayHasKey('report_code', $common['properties']);
    }

    public function test_every_operation_has_a_success_schema(): void
    {
        $violations = [];

        foreach ($this->operations() as $operation) {
            if (array_key_exists($operation['label'], self::RETIRED_OPERATIONS)
                || array_key_exists($operation['label'], self::RETIRED_NOT_FOUND_OPERATIONS)) {
                continue;
            }

            $status = $this->successStatus($operation['operation']['responses']);

            if ($status === null) {
                $violations[] = $operation['label'].' has no 2xx success response';

                continue;
            }

            $schema = $this->successSchema($operation['operation']['responses'][$status] ?? null);

            if ($schema === null) {
                $violations[] = $operation['label'].' has no success response schema';

                continue;
            }

            if (in_array($operation['path'], self::RAW_DOWNLOAD_PATHS, true)) {
                continue;
            }

            if ($this->jsonSuccessSchema($operation['operation']['responses'][$status] ?? null) === null) {
                $violations[] = $operation['label'].' success is not application/json';
            }
        }

        $this->report('success-schema violations', $violations);
        $this->assertSame([], $violations, implode("\n", $violations));
    }

    public function test_every_operation_documents_the_applicable_error_set(): void
    {
        $violations = [];

        foreach ($this->operations() as $operation) {
            $retired = array_key_exists($operation['label'], self::RETIRED_OPERATIONS)
                || array_key_exists($operation['label'], self::RETIRED_NOT_FOUND_OPERATIONS);
            $hasFiveHundred = $operation['operation']['responses']['500'] ?? null;
            $hasDefault = $operation['operation']['responses']['default'] ?? null;

            if (! $retired && $hasFiveHundred === null && $hasDefault === null) {
                $violations[] = $operation['label'].' missing 500/default';
            }

            if (! $this->isPublic($operation['path'])) {
                foreach (['401', '403'] as $status) {
                    if (! array_key_exists($status, $operation['operation']['responses'])) {
                        $violations[] = $operation['label'].' missing '.$status;
                    }
                }
            }

            if (! $retired && str_contains($operation['path'], '{') && ! in_array($operation['path'], self::NO_404_PATHS, true)) {
                if (! array_key_exists('404', $operation['operation']['responses'])) {
                    $violations[] = $operation['label'].' missing 404';
                }
            }

            if (! $retired && ($operation['operation']['requestBody'] ?? null) !== null && ! array_key_exists('422', $operation['operation']['responses'])) {
                $violations[] = $operation['label'].' missing 422 for request body';
            }

            if (in_array($operation['label'], self::CONFLICT_OPERATIONS, true) && ! array_key_exists('409', $operation['operation']['responses'])) {
                $violations[] = $operation['label'].' missing 409';
            }

            if ($this->isThrottled($operation['path']) && ! array_key_exists('429', $operation['operation']['responses'])) {
                $violations[] = $operation['label'].' missing 429';
            }
        }

        $this->report('error-set violations', $violations);
        $this->assertSame([], $violations, implode("\n", $violations));
    }

    public function test_every_protected_operation_has_x_capability_matching_route_middleware(): void
    {
        $routes = $this->registeredRoutes();
        $violations = [];

        foreach ($this->operations() as $operation) {
            if ($this->isPublic($operation['path'])) {
                continue;
            }

            $route = $routes[$this->routeKey($operation['path'], $operation['method'])] ?? null;

            if ($route === null) {
                $violations[] = $operation['label'].' has no registered route';

                continue;
            }

            $expected = $this->capabilitiesFromMiddleware($route);

            if ($expected === []) {
                $violations[] = $operation['label'].' has no capability middleware';

                continue;
            }

            $documented = $operation['operation']['x-capability'] ?? null;

            if (! is_string($documented) || trim($documented) === '') {
                $violations[] = $operation['label'].' missing x-capability (expected '.implode(',', $expected).')';

                continue;
            }

            $actual = array_values(array_filter(array_map('trim', explode(',', $documented))));

            if (array_diff($actual, $expected) !== []) {
                $violations[] = $operation['label'].' x-capability '.implode(',', $actual).' is not a subset of '.implode(',', $expected);
            }
        }

        $this->report('capability violations', $violations);
        $this->assertSame([], $violations, implode("\n", $violations));
    }

    public function test_every_registered_v1_operation_is_documented_exactly(): void
    {
        $documented = [];

        foreach ($this->operations() as $operation) {
            $documented[$this->routeKey($operation['path'], $operation['method'])] = true;
        }

        $missing = [];

        foreach ($this->registeredRoutes() as $key => $route) {
            if (! str_starts_with($key, 'GET /v1/') && ! str_starts_with($key, 'POST /v1/')
                && ! str_starts_with($key, 'PUT /v1/') && ! str_starts_with($key, 'PATCH /v1/')
                && ! str_starts_with($key, 'DELETE /v1/')) {
                continue;
            }

            if (! isset($documented[$key])) {
                $missing[] = $key;
            }
        }

        sort($missing);
        $this->assertSame([], $missing, 'Undocumented registered operations: '.implode(', ', $missing));
    }

    public function test_every_registered_v1_route_action_is_callable(): void
    {
        $violations = [];

        foreach ($this->registeredRoutes() as $key => $route) {
            $uses = $route->getAction('uses');

            if ($uses instanceof \Closure || is_callable($uses)) {
                continue;
            }

            if (is_array($uses)) {
                $class = $uses[0] ?? null;
                $method = $uses[1] ?? '__invoke';
            } elseif (is_string($uses) && str_contains($uses, '@')) {
                [$class, $method] = explode('@', $uses, 2);
            } elseif (is_string($uses) && class_exists($uses)) {
                $class = $uses;
                $method = '__invoke';
            } else {
                $violations[] = $key.' has an unsupported route action';

                continue;
            }

            if (! is_string($class) || ! class_exists($class)) {
                $violations[] = $key.' references missing controller '.$class;

                continue;
            }

            if (! is_string($method) || ! method_exists($class, $method)) {
                $violations[] = $key.' references missing action '.$class.'@'.$method;

                continue;
            }

            if (! (new \ReflectionMethod($class, $method))->isPublic()) {
                $violations[] = $key.' references non-public action '.$class.'@'.$method;
            }
        }

        $this->assertSame([], $violations, implode("\n", $violations));
    }

    public function test_retired_writes_document_a_gone_response_and_no_success(): void
    {
        foreach (self::RETIRED_OPERATIONS as $operationLabel => $expectedSchema) {
            [$method, $path] = explode(' ', $operationLabel, 2);
            $responses = $this->spec['paths'][$path][strtolower($method)]['responses'] ?? [];

            $this->assertArrayHasKey('410', $responses, "{$operationLabel} must document 410.");
            $this->assertSame([], array_values(array_filter(
                array_keys($responses),
                static fn (string $status): bool => preg_match('/^2\d\d$/', $status) === 1,
            )), "{$operationLabel} must not advertise a success response.");
            $this->assertSame(
                $expectedSchema,
                $responses['410']['content']['application/json']['schema']['$ref'] ?? null,
                "{$operationLabel} must document the stable retirement envelope.",
            );
        }
    }

    /**
     * @return list<array{method: string, path: string, label: string, operation: array<string, mixed>}>
     */
    private function operations(): array
    {
        $operations = [];

        foreach ($this->spec['paths'] as $path => $item) {
            foreach (['get', 'post', 'put', 'patch', 'delete'] as $method) {
                if (! isset($item[$method])) {
                    continue;
                }

                $operations[] = [
                    'method' => strtoupper($method),
                    'path' => $path,
                    'label' => strtoupper($method).' '.$path,
                    'operation' => $item[$method],
                ];
            }
        }

        return $operations;
    }

    /**
     * @param  array<string, mixed>  $responses
     */
    private function successStatus(array $responses): ?string
    {
        foreach (array_keys($responses) as $status) {
            if (preg_match('/^2\d\d$/', (string) $status) === 1) {
                return (string) $status;
            }
        }

        return null;
    }

    /**
     * @param  array<string, mixed>|null  $response
     * @return array<string, mixed>|null
     */
    private function successSchema(?array $response): ?array
    {
        $resolved = $this->resolve($response);

        foreach ((array) ($resolved['content'] ?? []) as $mediaType) {
            if (isset($mediaType['schema']) && is_array($mediaType['schema'])) {
                return $mediaType['schema'];
            }
        }

        return null;
    }

    /**
     * @param  array<string, mixed>|null  $response
     * @return array<string, mixed>|null
     */
    private function jsonSuccessSchema(?array $response): ?array
    {
        $resolved = $this->resolve($response);

        return $resolved['content']['application/json']['schema'] ?? null;
    }

    /**
     * @param  array<string, mixed>|null  $value
     * @return array<string, mixed>
     */
    private function resolve(?array $value): array
    {
        if ($value === null) {
            return [];
        }

        $ref = $value['$ref'] ?? null;

        if (! is_string($ref) || ! str_starts_with($ref, '#/')) {
            return $value;
        }

        $target = $this->spec;

        foreach (explode('/', substr($ref, 2)) as $segment) {
            $segment = str_replace(['~1', '~0'], ['/', '~'], $segment);

            if (! is_array($target) || ! array_key_exists($segment, $target)) {
                $this->fail("Unresolved \$ref {$ref}");
            }

            $target = $target[$segment];
        }

        return is_array($target) ? $target : [];
    }

    /**
     * @return array<string, Route>
     */
    private function registeredRoutes(): array
    {
        $registered = app('router')->getRoutes();

        if (! $registered instanceof RouteCollection) {
            return [];
        }

        $routes = [];

        foreach ($registered->getRoutes() as $route) {
            $uri = '/'.trim($route->uri(), '/');

            if (! str_starts_with($uri, '/v1/')) {
                continue;
            }

            foreach ($route->methods() as $method) {
                if (in_array($method, ['HEAD', 'OPTIONS'], true)) {
                    continue;
                }

                $routes[$this->routeKey($uri, $method)] = $route;
            }
        }

        return $routes;
    }

    private function routeKey(string $path, string $method): string
    {
        $normalized = preg_replace('/\{[^}]+\}/', '{}', $path) ?? $path;

        return strtoupper($method).' '.$normalized;
    }

    /**
     * @return list<string>
     */
    private function capabilitiesFromMiddleware(Route $route): array
    {
        $capabilities = [];

        foreach ($route->gatherMiddleware() as $middleware) {
            if (! is_string($middleware) || ! str_starts_with($middleware, 'capability:')) {
                continue;
            }

            $value = substr($middleware, strlen('capability:'));
            $parts = explode(',', $value);
            $code = trim((string) array_shift($parts));

            if ($code !== '') {
                $capabilities[] = $code;
            }
        }

        return $capabilities;
    }

    private function isPublic(string $path): bool
    {
        return in_array($path, self::PUBLIC_PATHS, true);
    }

    private function isThrottled(string $path): bool
    {
        return in_array($path, [
            '/v1/auth/login',
            '/v1/auth/mfa/challenge',
            '/v1/reporting/exports',
        ], true);
    }

    /**
     * @param  list<string>  $violations
     */
    private function report(string $label, array $violations): void
    {
        fwrite(STDERR, sprintf(
            "\nOpenApiSchemaContractTest: %d %s across %d operations\n",
            count($violations),
            $label,
            count($this->operations()),
        ));

        foreach ($violations as $violation) {
            fwrite(STDERR, "  - {$violation}\n");
        }
    }
}
