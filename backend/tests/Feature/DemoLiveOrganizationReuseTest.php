<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Modules\Organization\Models\OrgUnit;
use App\Modules\People\Models\Employment;
use App\Modules\Platform\Demo\Services\DemoSeeder;
use App\Modules\Platform\Migration\Models\MigrationRun;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

final class DemoLiveOrganizationReuseTest extends TestCase
{
    use RefreshDatabase;

    public function test_live_demo_reuses_the_installed_company_root_and_has_one_department_lookup_per_code(): void
    {
        config([
            'iam.demo_seed_password' => 'Synthetic!Demo2026',
            'iam.mfa.enabled' => false,
        ]);

        Artisan::call('hrms:install', [
            '--company-code' => 'FACTORYHR',
            '--company-name' => '演示制造有限公司',
            '--country' => 'CN',
            '--timezone' => 'Asia/Shanghai',
            '--currency' => 'CNY',
            '--admin-username' => 'superadmin',
            '--admin-email' => 'superadmin@example.test',
            '--admin-password' => 'Synthetic!Demo2026',
            '--annual-days' => '15.00',
            '--legal-basis' => '演示制度，不作为法律意见',
        ]);
        Artisan::call('iam:seed-demo');
        Artisan::call('people:seed-demo');

        $result = app(DemoSeeder::class)->seed(true);

        $this->assertSame('LIVE', $result['mode']);
        $this->assertSame('APPLIED', $result['domains']['organizations']['status']);
        $this->assertSame(1, MigrationRun::query()->where('domain', 'organizations')->where('status', 'APPLIED')->count());
        $this->assertSame(1, OrgUnit::query()->where('type', 'COMPANY')->whereNull('parent_id')->count());
        $this->assertSame(0, OrgUnit::query()->where('code', 'ORG-HQ')->count());
        $this->assertSame(1, OrgUnit::query()->where('code', 'ORG-ENG')->count());
        $this->assertSame(1, OrgUnit::query()->where('code', 'ORG-SALES')->count());

        $root = OrgUnit::query()->where('code', 'FACTORYHR-HQ')->sole();
        $this->assertSame($root->id, OrgUnit::query()->where('code', 'ORG-ENG')->value('parent_id'));
        $this->assertSame($root->id, OrgUnit::query()->where('code', 'ORG-SALES')->value('parent_id'));

        // 12 migration-fixture employments (E001-E012) + 4 demo operator
        // employments (DEMO-0001..0004) + 2 independent manager employments
        // (DEMO-0005/0006) added so each operator account has its own
        // employment and workflow assignee resolution stays unambiguous.
        $this->assertSame(18, Employment::query()->count());
    }
}
