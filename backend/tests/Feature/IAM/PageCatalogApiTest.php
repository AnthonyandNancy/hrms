<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class PageCatalogApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    protected function setUp(): void
    {
        parent::setUp();
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic page catalog baseline'])
            ->assertExitCode(0);
    }

    public function test_catalog_returns_all_38_active_pages_to_a_page_reader(): void
    {
        [, $headers] = $this->viewer(true);

        $data = $this->getJson('/v1/pages/catalog', $headers)->assertOk()->json('data');

        $this->assertCount(38, $data['pages']);
        $this->assertTrue($data['read_only']);
        $codes = array_column($data['pages'], 'page_code');
        $this->assertContains('hr-employees', $codes);
        $this->assertContains('system-roles', $codes);
        $this->assertContains('system-pages', $codes);
        $this->assertSame(2, $data['catalog_version']);
    }

    public function test_catalog_compatibility_alias_omits_draft_and_disabled_pages(): void
    {
        [, $headers] = $this->viewer(true);

        IamPage::query()->where('page_code', 'system-roles')->update(['state' => 'DRAFT']);
        IamPage::query()->where('page_code', 'system-users')->update(['state' => 'DISABLED']);

        $data = $this->getJson('/v1/pages/catalog', $headers)->assertOk()->json('data');
        $codes = array_column($data['pages'], 'page_code');

        $this->assertCount(36, $data['pages']);
        $this->assertNotContains('system-roles', $codes);
        $this->assertNotContains('system-users', $codes);
        $this->assertContains('system-pages', $codes);
    }

    public function test_catalog_sync_localizes_old_default_names_and_preserves_custom_names(): void
    {
        $this->assertDatabaseHas('iam_pages', ['page_code' => 'employee-detail', 'name_zh' => '员工档案详情']);
        IamPage::query()->where('page_code', 'employee-detail')->update(['name_zh' => 'Employee Detail']);
        IamPage::query()->where('page_code', 'payroll-run-detail')->update(['name_zh' => '合成自定义批次名称']);

        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic localized catalog sync'])->assertSuccessful();

        $this->assertDatabaseHas('iam_pages', ['page_code' => 'employee-detail', 'name_zh' => '员工档案详情']);
        $this->assertDatabaseHas('iam_pages', ['page_code' => 'payroll-run-detail', 'name_zh' => '合成自定义批次名称']);
    }

    public function test_catalog_is_capability_guarded(): void
    {
        [, $headers] = $this->viewer(false);

        $this->getJson('/v1/pages/catalog', $headers)->assertForbidden();
    }

    /**
     * @return array{0: User, 1: array<string, string>}
     */
    private function viewer(bool $grant): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        if ($grant) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                ->create([
                    'capability_code' => 'iam.page.read',
                    'valid_from' => '2025-01-01 00:00:00',
                    'valid_to' => '2030-01-01 00:00:00',
                ]);
        }
        $this->people->employmentByUser[(int) $actor->id] = [1];
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }
}
