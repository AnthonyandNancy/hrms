<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Support\SeedsRootOrgUnit;
use Tests\TestCase;

final class RolePresetLocalizationTest extends TestCase
{
    use RefreshDatabase;
    use SeedsRootOrgUnit;

    public function test_install_seeds_localized_presets_except_the_employee_template(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'Synthetic preset localization'])->assertSuccessful();
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();

        foreach (RoleTemplateCatalog::templates() as $template) {
            if ($template->code === 'EMPLOYEE') {
                $this->assertDatabaseMissing('roles', ['code' => $template->code]);

                continue;
            }

            $this->assertDatabaseHas('roles', ['code' => $template->code, 'name' => $template->name, 'purpose' => $template->purpose]);
        }
    }

    public function test_upgrade_matches_both_old_fields_exactly_and_preserves_identity_and_history(): void
    {
        $this->artisan('iam:sync-catalog', ['--reason' => 'Synthetic preset localization upgrade'])->assertSuccessful();
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();

        $old = [
            'SUPER_ADMIN' => ['Super administrator', 'Full authority inside the legal entity, time-boxed and reviewed.'],
            'SYSTEM_ADMIN' => ['SYSTEM Administrator', 'IAM, page, permission, role, user, audit and system-settings governance with explicit ordinary-role authority.'],
            'HR_ADMIN' => ['HR administrator', '运营维护的人事角色用途。'],
        ];
        foreach ($old as $code => [$name, $purpose]) {
            DB::table('roles')->where('code', $code)->update(['name' => $name, 'purpose' => $purpose]);
        }

        $before = DB::table('roles')->orderBy('code')->get()->map(fn ($role): array => (array) $role)->all();
        $grants = DB::table('role_capabilities')->orderBy('id')->get()->all();
        $relationships = DB::table('role_pages')->orderBy('id')->get()->all();
        $audit = DB::table('audit_events')->orderBy('id')->get()->all();
        $migration = require database_path('migrations/2026_12_04_000200_localize_v27_role_presets.php');
        $migration->up();
        $migration->up();

        $expected = array_map(static fn (array $role): array => $role['code'] === 'SUPER_ADMIN'
            ? array_replace($role, ['name' => '超级管理员', 'purpose' => '在法定实体范围内拥有完整管理权限，授权需设定时限并定期复核。'])
            : $role, $before);
        $this->assertSame($expected, DB::table('roles')->orderBy('code')->get()->map(fn ($role): array => (array) $role)->all());
        $this->assertEquals($grants, DB::table('role_capabilities')->orderBy('id')->get()->all());
        $this->assertEquals($relationships, DB::table('role_pages')->orderBy('id')->get()->all());
        $this->assertEquals($audit, DB::table('audit_events')->orderBy('id')->get()->all());
    }
}
