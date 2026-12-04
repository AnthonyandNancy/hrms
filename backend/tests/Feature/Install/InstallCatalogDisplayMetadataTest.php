<?php

declare(strict_types=1);

namespace Tests\Feature\Install;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class InstallCatalogDisplayMetadataTest extends TestCase
{
    use RefreshDatabase;

    public function test_first_install_publishes_chinese_names_and_descriptions_for_every_compiled_capability(): void
    {
        $catalog = app(CapabilityCatalog::class);

        $this->install();

        $capabilities = Capability::query()->get()->keyBy('code');
        $this->assertEqualsCanonicalizing($catalog->codes(), $capabilities->keys()->all());

        foreach ($catalog->all() as $definition) {
            $capability = $capabilities->get($definition->code);
            $this->assertInstanceOf(Capability::class, $capability);

            $name = (string) $capability->getAttribute('name_zh');
            $description = (string) $capability->getAttribute('description_zh');
            $this->assertSame($definition->nameZh, $name, $definition->code);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $name, "{$definition->code} needs a Chinese name.");
            $this->assertMatchesRegularExpression('/\p{Han}/u', $description, "{$definition->code} needs a Chinese description.");
            $this->assertNotSame($name, $description, "{$definition->code} needs a description that explains the permission.");
            $this->assertSame($definition->toCatalogRow()['description_zh'], $description, $definition->code);
        }
    }

    public function test_first_install_publishes_all_compiled_menu_directories_pages_and_page_actions_with_chinese_labels(): void
    {
        $catalog = app(RegisteredResourceCatalog::class);
        $menus = $catalog->menus();
        $pages = $catalog->pages();

        $this->install();

        $nodes = IamPage::query()->get()->keyBy('page_code');
        $actions = IamPageAction::query()->get();
        $this->assertEqualsCanonicalizing(
            [...array_keys($menus), ...array_column($pages, 'page_code')],
            $nodes->keys()->all(),
        );
        $this->assertCount(array_sum(array_map(static fn (array $page): int => count($page['actions']), $pages)), $actions);
        $actionsByPage = $actions->groupBy('page_code');

        foreach ($menus as $menuKey => $menu) {
            $directory = $nodes->get($menuKey);
            $this->assertInstanceOf(IamPage::class, $directory);
            $this->assertSame('DIRECTORY', $directory->node_type, $menuKey);
            $this->assertSame('ACTIVE', $directory->state, $menuKey);
            $this->assertTrue($directory->menu_visible, $menuKey);
            $this->assertSame($menu['label'], $directory->name_zh, $menuKey);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $directory->name_zh, $menuKey);
        }

        foreach ($pages as $resource) {
            $pageCode = $resource['page_code'];
            $page = $nodes->get($pageCode);
            $this->assertInstanceOf(IamPage::class, $page);
            $this->assertSame($resource['kind'], $page->node_type, $pageCode);
            $this->assertSame('ACTIVE', $page->state, $pageCode);
            $this->assertSame($resource['name_zh'], $page->name_zh, $pageCode);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $page->name_zh, $pageCode);

            $menu = $catalog->menuFor($pageCode);
            $this->assertSame($menu !== null, $page->menu_visible, $pageCode);
            if ($menu !== null) {
                $directory = $nodes->get($menu['key']);
                $this->assertInstanceOf(IamPage::class, $directory);
                $this->assertSame($directory->id, $page->parent_id, $pageCode);
                $this->assertMatchesRegularExpression('/\p{Han}/u', $menu['label'], $pageCode);
            } else {
                $this->assertNull($page->parent_id, $pageCode);
            }

            $pageActions = $actionsByPage->get($pageCode, collect())->keyBy('action_key');
            $this->assertEqualsCanonicalizing(
                array_column($resource['actions'], 'action_key'),
                $pageActions->keys()->all(),
                $pageCode,
            );

            foreach ($resource['actions'] as $action) {
                $actionKey = $action['action_key'];
                $published = $pageActions->get($actionKey);
                $context = "{$pageCode}/{$actionKey}";
                $this->assertInstanceOf(IamPageAction::class, $published);
                $this->assertSame('ACTIVE', $published->state, $context);
                $this->assertSame($action['label'], $published->label_zh, $context);
                $this->assertMatchesRegularExpression('/\p{Han}/u', $published->label_zh, $context);
            }
        }
    }

    private function install(): void
    {
        $this->artisan('hrms:install', [
            '--company-code' => 'DISPLAY-TEST',
            '--company-name' => '合成安装测试公司',
            '--admin-username' => 'display-test-admin',
            '--admin-email' => 'display-test-admin@example.test',
            '--admin-password' => 'Install!2026Synthetic',
        ])->assertSuccessful();
    }
}
