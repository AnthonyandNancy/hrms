<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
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
            'source_hash', 'created_at', 'updated_at',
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
        $this->expectException(\Illuminate\Database\QueryException::class);
        \Illuminate\Support\Facades\DB::table('role_ui_permissions')->insert([
            'role_code' => 'SYNTHETIC_ROLE',
            'permission_key' => 'people.employee',
            'operation_key' => 'read',
            'created_at' => now(),
        ]);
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
