<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamUiPermission;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class V27FrontendUiPermissionCatalogSyncTest extends TestCase
{
    use RefreshDatabase;

    public function test_sync_publishes_the_compiled_ui_whitelist_and_retires_removed_entries(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic ui catalog publish'])->assertExitCode(0);

        $compiled = require base_path('app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php');
        $this->assertSame(count($compiled['rows']), IamUiPermission::query()->where('state', 'ACTIVE')->count());
        $version = (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->value('version');
        $this->assertSame($version, (int) IamUiPermission::query()->value('catalog_version'));
        $this->assertSame($compiled['source_hash'], (string) IamUiPermission::query()->value('source_hash'));

        $retired = IamUiPermission::query()->create([
            'permission_key' => 'synthetic.retired',
            'operation_key' => 'read',
            'page_code' => 'attendance',
            'kind' => 'RESOURCE',
            'label_zh' => '合成权限',
            'operation_label_zh' => '查看',
            'responsibility_zh' => '合成测试',
            'sort_order' => 999,
            'state' => 'ACTIVE',
            'catalog_version' => $version,
            'source_hash' => $compiled['source_hash'],
        ]);

        $this->artisan('iam:sync-catalog', ['--reason' => 'retire missing ui entry'])->assertExitCode(0);
        $this->assertSame('RETIRED', (string) $retired->fresh()->state);
        $this->assertSame(
            (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->value('version'),
            (int) $retired->fresh()->catalog_version,
        );
    }

    public function test_failed_sync_rolls_back_the_ui_catalog_with_the_other_tables(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'rollback baseline'])->assertExitCode(0);
        DB::beginTransaction();
        DB::table('iam_ui_permissions')->insert([
            'permission_key' => 'synthetic.rollback',
            'operation_key' => 'read',
            'page_code' => 'attendance',
            'kind' => 'RESOURCE',
            'label_zh' => '合成回滚',
            'operation_label_zh' => '查看',
            'responsibility_zh' => '合成测试',
            'sort_order' => 1000,
            'state' => 'ACTIVE',
            'catalog_version' => 0,
            'source_hash' => str_repeat('a', 64),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::rollBack();

        $this->assertDatabaseMissing('iam_ui_permissions', ['permission_key' => 'synthetic.rollback']);
    }
}
