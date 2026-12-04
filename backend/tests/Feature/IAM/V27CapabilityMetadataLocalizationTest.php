<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class V27CapabilityMetadataLocalizationTest extends TestCase
{
    use RefreshDatabase;

    public function test_install_publishes_the_code_owned_chinese_metadata(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'Synthetic localization install'])->assertSuccessful();

        foreach ((new CapabilityCatalog)->all() as $definition) {
            $this->assertDatabaseHas('capabilities', [
                'code' => $definition->code,
                'name_zh' => $definition->nameZh,
                'module_code' => $definition->moduleCode,
            ]);
        }
    }

    public function test_upgrade_only_replaces_placeholders_and_preserves_other_fields(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'Synthetic localization upgrade'])->assertSuccessful();

        $legacy = [
            'benefit.import' => ['name_zh' => null, 'module_code' => null],
            'engagement.notice.publish' => ['name_zh' => 'engagement.notice.publish', 'module_code' => '运营公告组'],
            'engagement.notice.read' => ['name_zh' => '运营公告读取', 'module_code' => null],
            'training.exam.manage' => ['name_zh' => 'Training.Exam.Manage', 'module_code' => null],
        ];
        foreach ($legacy as $code => $metadata) {
            DB::table('capabilities')->where('code', $code)->update($metadata);
        }

        $before = DB::table('capabilities')->orderBy('code')->get()->map(fn ($capability): array => (array) $capability)->all();
        $audit = DB::table('audit_events')->orderBy('id')->get()->all();
        $migration = require database_path('migrations/2026_12_04_000400_localize_v27_capability_metadata.php');
        $migration->up();
        $migration->up();

        $expected = array_map(static fn (array $capability): array => match ($capability['code']) {
            'benefit.import' => array_replace($capability, ['name_zh' => '导入福利数据', 'module_code' => '福利管理']),
            'engagement.notice.publish' => array_replace($capability, ['name_zh' => '发布或撤回公告']),
            default => $capability,
        }, $before);
        $this->assertSame($expected, DB::table('capabilities')->orderBy('code')->get()->map(fn ($capability): array => (array) $capability)->all());
        $this->assertEquals($audit, DB::table('audit_events')->orderBy('id')->get()->all());
    }
}
