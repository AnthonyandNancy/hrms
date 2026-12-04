<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Modules\Lifecycle\Models\OnboardingChecklistTemplate;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\Person;
use App\Modules\Talent\Models\PerformanceTemplate;
use App\Modules\Talent\Models\TrainingProgram;
use App\Modules\Time\Models\ShiftTemplate;
use App\Modules\Workflow\Models\CaseModel;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Tests\Support\LifecycleTestCase;

final class SeedChineseReferenceDataTest extends LifecycleTestCase
{
    use RefreshDatabase;

    public function test_demo_and_reference_seeders_create_chinese_business_display_values(): void
    {
        config([
            'iam.demo_seed_password' => 'Synthetic!Demo2026',
            'iam.mfa.enabled' => false,
        ]);

        $this->artisan('hrms:install', [
            '--company-code' => 'FACTORYHR',
            '--company-name' => '演示制造有限公司',
            '--country' => 'CN',
            '--timezone' => 'Asia/Shanghai',
            '--currency' => 'CNY',
            '--admin-username' => 'demo.admin',
            '--admin-email' => 'demo.admin@example.test',
            '--admin-password' => 'Synthetic!Demo2026',
            '--annual-days' => '15.00',
            '--legal-basis' => '演示制度，不作为法律意见',
        ])->assertSuccessful();

        $this->artisan('iam:seed-demo')->assertSuccessful();
        $this->artisan('people:seed-demo')->assertSuccessful();
        $this->artisan('talent:seed-demo')->assertSuccessful();
        $this->artisan('lifecycle:seed-templates')->assertSuccessful();

        $this->assertDatabaseHas('org_units', ['code' => 'FACTORYHR-HQ', 'name' => '演示制造有限公司总部']);
        $roots = OrgUnit::query()->where('type', 'COMPANY')->whereNull('parent_id')->get(['id', 'code', 'name'])->toArray();
        $this->assertCount(1, $roots, json_encode($roots, JSON_UNESCAPED_UNICODE));
        $this->assertDatabaseHas('org_units', ['code' => 'ORG-ENG', 'name' => '演示研发部']);
        $this->assertDatabaseHas('org_units', ['code' => 'ORG-PLATFORM', 'name' => '演示平台组']);
        $this->assertDatabaseHas('org_units', ['code' => 'ORG-SALES', 'name' => '演示销售部']);

        $this->assertDatabaseHas('persons', ['legal_name' => '张伟']);
        $this->assertDatabaseHas('persons', ['legal_name' => '李娜']);
        $this->assertDatabaseHas('persons', ['legal_name' => '王强']);
        $this->assertDatabaseHas('persons', ['legal_name' => '赵敏']);
        $this->assertDatabaseHas('employment_terms', ['work_location' => '上海']);
        $this->assertGreaterThanOrEqual(4, Employment::query()->count());
        $this->assertGreaterThanOrEqual(4, Person::query()->count());

        $this->assertDatabaseHas('shift_templates', ['code' => 'STANDARD', 'name' => '标准工作日']);
        $this->assertDatabaseHas('training_programs', ['code' => 'DEMO-SAFETY', 'title' => '职场安全培训']);
        $this->assertDatabaseHas('performance_templates', ['code' => 'DEMO-ANNUAL', 'name' => '年度绩效评估']);
        $this->assertDatabaseHas('onboarding_checklist_templates', ['task_code' => 'ACCOUNT_PROVISION', 'title' => '开通用户账号与访问权限']);
        $this->assertDatabaseHas('onboarding_checklist_templates', ['task_code' => 'CONTRACT_SIGNATURE', 'title' => '取得已签署的劳动合同']);
        $this->assertDatabaseHas('onboarding_checklist_templates', ['task_code' => 'EQUIPMENT', 'title' => '准备办公设备与工位']);
        $this->assertDatabaseHas('onboarding_checklist_templates', ['task_code' => 'PAYROLL_ENROLLMENT', 'title' => '办理薪资与福利登记']);
        $this->assertDatabaseHas('onboarding_checklist_templates', ['task_code' => 'PROBATION_END_DATE', 'title' => '登记试用期结束日期']);

        $this->assertSame(5, OnboardingChecklistTemplate::query()->count());
        $this->assertSame(0, OrgUnit::query()->where('name', 'like', '%Demo%')->count());
        $this->assertSame(0, TrainingProgram::query()->where('title', 'like', '%Demo%')->count());
        $this->assertSame(0, PerformanceTemplate::query()->where('name', 'like', '%Demo%')->count());
        $this->assertSame(0, ShiftTemplate::query()->where('name', 'like', '%Standard%')->count());
    }

    public function test_lifecycle_case_titles_are_chinese(): void
    {
        $result = Artisan::call('lifecycle:demo', [
            '--scenario' => 'transfer',
            '--user' => 10,
        ]);

        $this->assertSame(0, $result);
        $this->assertDatabaseHas('cases', ['type' => 'ASSIGNMENT_CHANGE']);
        $transfer = CaseModel::query()
            ->where('type', 'ASSIGNMENT_CHANGE')
            ->latest('id')
            ->firstOrFail();
        $this->assertStringStartsWith('办理岗位调动 · ', $transfer->title);
        $this->assertSame('演示异动场景', $transfer->payload_json['reason'] ?? null);

        $rehireResult = Artisan::call('lifecycle:demo', [
            '--scenario' => 'rehire',
            '--user' => 10,
        ]);

        $this->assertSame(0, $rehireResult);
        $rehire = CaseModel::query()
            ->where('type', 'REHIRE')
            ->latest('id')
            ->firstOrFail();
        $this->assertSame('办理返聘 · '.$rehire->payload_json['employee_no'], $rehire->title);
    }
}
