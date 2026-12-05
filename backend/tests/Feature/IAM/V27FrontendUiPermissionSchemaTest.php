<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Symfony\Component\Yaml\Yaml;
use Tests\TestCase;

final class V27FrontendUiPermissionSchemaTest extends TestCase
{
    use RefreshDatabase;

    public function test_schema_has_minimal_iam_owned_ui_permission_tables(): void
    {
        $this->assertTrue(Schema::hasTable('iam_ui_permissions'));
        $this->assertTrue(Schema::hasTable('role_ui_permissions'));
        $this->assertTrue(Schema::hasColumns('iam_ui_permissions', [
            'id', 'permission_key', 'operation_key', 'page_code', 'kind', 'label_zh',
            'operation_label_zh', 'responsibility_zh', 'sort_order', 'state', 'catalog_version',
            'source_hash', 'configured', 'source_present', 'label_zh_override', 'operation_label_zh_override',
            'responsibility_zh_override', 'sort_order_override', 'created_at', 'updated_at',
        ]));
        $this->assertTrue(Schema::hasColumns('role_ui_permissions', [
            'id', 'role_code', 'permission_key', 'operation_key', 'created_at',
        ]));
        foreach (['api', 'capability', 'scope', 'field_profile', 'component_path', 'condition'] as $forbidden) {
            $this->assertFalse(Schema::hasColumn('iam_ui_permissions', $forbidden), $forbidden);
            $this->assertFalse(Schema::hasColumn('role_ui_permissions', $forbidden), $forbidden);
        }
    }

    public function test_catalog_and_role_operation_unique_keys_are_enforced(): void
    {
        $this->assertTrue($this->hasUniqueIndex('iam_ui_permissions', ['permission_key', 'operation_key']));
        $this->assertTrue($this->hasUniqueIndex('role_ui_permissions', ['role_code', 'permission_key', 'operation_key']));
    }

    public function test_role_operation_requires_a_catalog_row(): void
    {
        $this->expectException(QueryException::class);
        DB::table('role_ui_permissions')->insert([
            'role_code' => 'SYNTHETIC_ROLE',
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
            'created_at' => now(),
        ]);
    }

    public function test_page_ui_permissions_openapi_requires_a_typed_business_catalog_envelope(): void
    {
        foreach (['iam.yaml', 'openapi.yaml'] as $filename) {
            $spec = Yaml::parseFile(base_path('../docs/openapi/'.$filename));
            $path = ($filename === 'iam.yaml' ? '' : '/v1').'/system/pages/{pageCode}/ui-permissions';
            $response = $spec['paths'][$path]['get']['responses']['200']['content']['application/json']['schema'];
            $this->assertSame('#/components/schemas/PageUiPermissionEnvelope', $response['$ref']);
            $data = $spec['components']['schemas']['PageUiPermissionEnvelope']['allOf'][1]['properties']['data'];
            $this->assertSame(['page_code', 'name_zh', 'node_type', 'node_state', 'catalog_version', 'permissions'], $data['required']);
            $item = $spec['components']['schemas']['PageUiPermissionItem'];
            $this->assertSame(['permission_key', 'label', 'kind', 'responsibility', 'sort_order', 'configured', 'operations'], $item['required']);
            $operation = $spec['components']['schemas']['PageUiPermissionOperation'];
            $this->assertSame(['operation_key', 'label', 'configured', 'publication_state', 'role_usage_count'], $operation['required']);
            foreach (['api', 'capability', 'scope', 'field_profile'] as $forbidden) {
                $this->assertArrayNotHasKey($forbidden, $item['properties']);
                $this->assertArrayNotHasKey($forbidden, $operation['properties']);
            }
        }
    }

    public function test_page_ui_permission_replace_openapi_uses_a_complete_permissions_snapshot(): void
    {
        foreach (['iam.yaml', 'openapi.yaml'] as $filename) {
            $spec = Yaml::parseFile(base_path('../docs/openapi/'.$filename));
            $path = ($filename === 'iam.yaml' ? '' : '/v1').'/system/pages/{pageCode}/ui-permissions';
            $schema = $spec['paths'][$path]['put']['requestBody']['content']['application/json']['schema'];
            $this->assertSame('#/components/schemas/PageUiPermissionReplaceRequest', $schema['$ref'] ?? null);
            $request = $spec['components']['schemas']['PageUiPermissionReplaceRequest'];
            $this->assertSame(['expected_version', 'catalog_version', 'reason'], $request['required']);
            $this->assertSame([['permissions'], ['operations']], array_column($request['oneOf'], 'required'));
            $this->assertSame('array', $request['oneOf'][0]['properties']['permissions']['type'] ?? null);
            $this->assertFalse($request['oneOf'][0]['properties']['operations']);
            $this->assertFalse($request['oneOf'][1]['properties']['permissions']);
            $this->assertFalse($request['additionalProperties']);
            $this->assertArrayHasKey('impact_hash', $request['properties']);
            $item = $spec['components']['schemas']['PageUiPermissionInput'];
            $this->assertSame(['permission_key', 'label', 'responsibility', 'sort_order', 'operations'], $item['required']);
            $this->assertSame(1, $item['properties']['operations']['minItems']);
        }
    }

    public function test_authorization_preview_openapi_adds_ui_permission_without_losing_existing_changes(): void
    {
        foreach (['iam.yaml', 'openapi.yaml'] as $filename) {
            $spec = Yaml::parseFile(base_path('../docs/openapi/'.$filename));
            $request = $spec['components']['schemas']['AuthorizationPreviewRequest'];
            foreach (['UI_PERMISSION', 'PAGE', 'PERMISSION', 'ROLE', 'USER', 'page', 'permission', 'role', 'user'] as $type) {
                $this->assertContains($type, $request['properties']['change_type']['enum']);
            }
            $this->assertArrayHasKey('page_code', $request['properties']['target']['properties']);
            $this->assertArrayHasKey('permissions', $request['properties']['proposed']['properties']);
            $this->assertSame(['catalog_version', 'target', 'proposed'], $request['allOf'][0]['then']['required']);
            $this->assertSame(['change_type', 'catalog_version', 'target', 'proposed'], $request['oneOf'][1]['required'] ?? null);
            $this->assertSame(['page_code'], $request['oneOf'][1]['properties']['target']['required']);
            $this->assertSame(['permissions'], $request['oneOf'][1]['properties']['proposed']['required']);
            $this->assertNotContains('ui_permission', $request['properties']['change_type']['enum']);
            $this->assertFalse($request['oneOf'][1]['properties']['target']['additionalProperties'] ?? true);
            $this->assertFalse($request['oneOf'][1]['properties']['proposed']['additionalProperties'] ?? true);
            $data = $spec['components']['schemas']['AuthorizationPreviewEnvelope']['allOf'][1]['properties']['data'];
            $this->assertContains('UI_PERMISSION', $data['properties']['change_type']['enum']);
            $this->assertTrue($data['properties']['read_only']['const']);
            $this->assertFalse($data['properties']['writes_performed']['const']);
        }
    }

    public function test_ui_permission_output_contract_matches_service_fields_and_guards(): void
    {
        foreach (['iam.yaml', 'openapi.yaml'] as $filename) {
            $schemas = Yaml::parseFile(base_path('../docs/openapi/'.$filename))['components']['schemas'];
            $base = $schemas['PageUiPermissionEnvelope']['allOf'][1]['properties']['data'];
            $replace = $schemas['PageUiPermissionReplaceEnvelope']['allOf'][1]['properties']['data'];
            $fields = [...$base['required'], 'impact_hash', 'removed_operations', 'revoked_role_count', 'affected_roles'];
            $this->assertSame($fields, $replace['required'] ?? []);
            $this->assertSame($fields, array_keys($replace['properties']));
            $this->assertFalse($replace['additionalProperties']);
            $removed = $schemas['UiPermissionRemovedOperation'];
            $this->assertSame(['permission_key', 'operation_key', 'label', 'operation_label'], $removed['required']);
            $this->assertSame($removed['required'], array_keys($removed['properties']));
            $this->assertFalse($removed['additionalProperties']);
            $this->assertSame('#/components/schemas/UiPermissionRemovedOperation', $replace['properties']['removed_operations']['items']['$ref']);
            foreach ([$base, $replace, $schemas['PageUiPermissionItem'], $schemas['PageUiPermissionOperation']] as $publicSchema) {
                $this->assertArrayNotHasKey('source_present', $publicSchema['properties']);
            }
            foreach (['label', 'responsibility'] as $field) {
                $this->assertSame(['string', 'null'], $schemas['PageUiPermissionInput']['properties'][$field]['type']);
            }
            $this->assertSame(['string', 'null'], $schemas['PageUiPermissionOperationInput']['properties']['label']['type']);
            $this->assertSame(['operation_key', 'label'], $schemas['PageUiPermissionOperationInput']['required']);
            $this->assertSame(['ACTIVE', 'RETIRED'], $schemas['PageUiPermissionOperation']['properties']['publication_state']['enum']);
        }
    }

    public function test_ui_permission_preview_has_typed_impacts_and_conditional_required_fields(): void
    {
        foreach (['iam.yaml', 'openapi.yaml'] as $filename) {
            $schemas = Yaml::parseFile(base_path('../docs/openapi/'.$filename))['components']['schemas'];
            $data = $schemas['AuthorizationPreviewEnvelope']['allOf'][1]['properties']['data'];
            foreach (['target', 'removed_operations', 'affected_roles', 'affected_role_details', 'impact_hash', 'allowed'] as $field) {
                $this->assertContains($field, $data['allOf'][0]['then']['required'] ?? []);
            }
            $this->assertSame('#/components/schemas/UiPermissionRemovedOperation', $data['properties']['removed_operations']['items']['$ref']);
            $this->assertSame('#/components/schemas/UiPermissionRemovedOperation', $data['properties']['diff']['properties']['removed_operations']['items']['$ref']);
            $this->assertSame(['page_code', 'name_zh'], $data['allOf'][0]['then']['properties']['target']['required']);
            $role = $schemas['UiPermissionAffectedRole'];
            $this->assertSame(['role_code', 'name', 'version'], $role['required']);
            $this->assertSame($role['required'], array_keys($role['properties']));
            $this->assertFalse($role['additionalProperties']);
            $this->assertSame('#/components/schemas/UiPermissionAffectedRole', $data['properties']['affected_role_details']['items']['$ref']);
            $blocker = $schemas['UiPermissionRecoveryBlocker'];
            $this->assertSame(['reason', 'permission_key', 'operation_key'], $blocker['required']);
            $this->assertSame('PROTECTED_UI_PERMISSION_IMMUTABLE', $blocker['properties']['reason']['const']);
            $this->assertSame('#/components/schemas/UiPermissionRecoveryBlocker', $data['allOf'][0]['then']['properties']['blockers']['items']['$ref']);
            $this->assertSame('boolean', $data['properties']['allowed']['type']);
        }
    }

    public function test_endpoint_matrix_preserves_company_dual_guards_and_negative_cases(): void
    {
        $matrix = require base_path('tests/Authorization/endpoint_matrix.php');
        $put = $matrix['PUT /v1/system/pages/{pageCode}/ui-permissions'];
        $preview = $matrix['POST /v1/system/authorization/preview-change'];
        $guards = ['iam.permission.read', 'iam.page.bind-permission'];
        $this->assertSame($guards, $put['required_capabilities']);
        $this->assertSame($guards, $preview['conditional_capabilities']['UI_PERMISSION']);
        $this->assertSame('COMPANY', $put['anchor']);
        $this->assertSame('COMPANY', $preview['anchor']);
        foreach (['snapshot_required', 'ambiguous_snapshot', 'retired_node_read_only', 'protected_ui_operation', 'impact_hash_conflict'] as $negative) {
            $this->assertContains($negative, $put['negative_tests']);
        }
        foreach (['missing_ui_permission_bind', 'ui_permission_non_company_scope', 'role_names_without_role_read', 'protected_ui_operation'] as $negative) {
            $this->assertContains($negative, $preview['negative_tests']);
        }
    }

    /** @param list<string> $columns */
    private function hasUniqueIndex(string $table, array $columns): bool
    {
        $signature = implode(',', $columns);
        foreach (Schema::getIndexes($table) as $index) {
            if (($index['unique'] ?? false) && implode(',', $index['columns']) === $signature) {
                return true;
            }
        }

        return false;
    }
}
