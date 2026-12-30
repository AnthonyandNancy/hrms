<?php

declare(strict_types=1);

namespace Tests\Contract;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use PHPUnit\Framework\TestCase;

/**
 * Step 3 parity gate for the compiled page/action/API resource contract.
 *
 * The generated JSON is the audit/frontend comparison copy; the generated PHP
 * array is the runtime copy. They must represent exactly the same contract.
 */
final class V27RegisteredResourceContractTest extends TestCase
{
    private const DISPOSITION_COLUMNS = [
        'page_code',
        'action_key',
        'api',
        'current_capability',
        'new_capability',
        'disposition',
        'owner',
        'reason',
    ];

    public function test_generated_resource_json_php_and_resource_contract_are_identical(): void
    {
        $root = $this->repositoryRoot();
        $jsonContents = (string) file_get_contents($root.'/docs/generated/registered-resources.json');
        $contractContents = (string) file_get_contents($root.'/docs/implementation/v27/resource-contract.json');
        /** @var array<string, mixed> $json */
        $json = json_decode($jsonContents, true, flags: JSON_THROW_ON_ERROR);
        /** @var array<string, mixed> $php */
        $php = require $root.'/backend/app/Modules/IAM/Authorization/registeredResources.generated.php';

        $this->assertSame($jsonContents, $contractContents, 'resource-contract.json must be derived from the same generated contract.');
        $this->assertSame($json, $php, 'Generated JSON and runtime PHP contracts must be equivalent.');
        $this->assertSame(['registry_digest', 'pages', 'menus', 'api_capabilities', 'service_apis', 'service_actions'], array_keys($php));
        $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', (string) $php['registry_digest']);

        $payload = json_encode(
            [
                'pages' => $php['pages'],
                'menus' => $php['menus'],
                'api_capabilities' => $php['api_capabilities'],
                'service_apis' => $php['service_apis'],
                'service_actions' => $php['service_actions'],
            ],
            JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE,
        );
        $this->assertSame(hash('sha256', $payload), $php['registry_digest'], 'registry_digest must cover pages, menus, API capabilities, service APIs and service actions.');
    }

    public function test_contract_records_exact_disposition_page_actions_and_system_permissions(): void
    {
        $root = $this->repositoryRoot();
        /** @var array<string, mixed> $resources */
        $resources = json_decode(
            (string) file_get_contents($root.'/docs/generated/registered-resources.json'),
            true,
            flags: JSON_THROW_ON_ERROR,
        );
        $pages = $resources['pages'];
        $serviceActions = $resources['service_actions'];
        $registryIdentities = $this->sortedActionIdentities($pages);
        $dispositionIdentities = $this->dispositionPageActionIdentities($root);

        $this->assertSame($dispositionIdentities, $registryIdentities, 'Generated page actions must match the exact PAGE_ACTION identities in the disposition registry.');
        $this->assertCount(38, $pages);
        $this->assertCount(212, $registryIdentities);
        $this->assertCount(47, $serviceActions);
        $this->assertContains('notifications|notifications.delivery.dispatch|POST /v1/notifications/dispatch|notification.delivery.manage', $registryIdentities);
        $this->assertContains('notifications|notifications.template.create|POST /v1/notification-templates|notification.template.manage', $registryIdentities);

        $serviceActionKeys = array_column($serviceActions, 'action_key');
        $serviceActionApis = array_column($serviceActions, 'api');
        $this->assertNotContains('dispatchNotification', $serviceActionKeys);
        $this->assertNotContains('createNotificationTemplate', $serviceActionKeys);
        $this->assertNotContains('POST /v1/notifications/dispatch', $serviceActionApis);
        $this->assertNotContains('POST /v1/notification-templates', $serviceActionApis);

        $this->assertArrayHasKey('system-permissions', $pages, 'system-permissions must be present after Step 12.');
        $this->assertCount(6, $pages['system-permissions']['actions']);
    }

    public function test_every_page_has_a_read_and_shape_valid_action_api_contract(): void
    {
        $root = $this->repositoryRoot();
        /** @var array<string, mixed> $resources */
        $resources = json_decode(
            (string) file_get_contents($root.'/docs/generated/registered-resources.json'),
            true,
            flags: JSON_THROW_ON_ERROR,
        );
        $catalog = new CapabilityCatalog;
        $settingsRead = $catalog->find('platform.settings.read');
        $this->assertNotNull($settingsRead, 'system-settings must use a real code-owned read capability.');
        $this->assertSame('system_setting', $settingsRead->resource);
        $this->assertSame(['read'], $settingsRead->actions);
        $this->assertSame(['COMPANY'], array_map(static fn ($anchor): string => $anchor->value, $settingsRead->anchorTypes));
        $this->assertSame('P1_INTERNAL', $settingsRead->fieldProfileMax->value);
        $this->assertSame('low', $settingsRead->risk);
        $this->assertSame('platform.settings.read', $resources['pages']['system-settings']['required_read_code']);

        foreach ($resources['pages'] as $pageCode => $page) {
            $this->assertSame(
                ['page_code', 'path', 'route_key', 'component_key', 'kind', 'name_zh', 'required_read_code', 'menu_key', 'menu', 'required_apis', 'actions'],
                array_keys($page),
                "{$pageCode}: page contract shape must stay fixed.",
            );
            $this->assertSame($pageCode, $page['page_code']);
            $this->assertSame($pageCode, $page['route_key']);
            $this->assertNotSame('', trim((string) $page['path']), "{$pageCode}: path is required.");
            $this->assertNotSame('', trim((string) $page['component_key']), "{$pageCode}: component_key is required.");
            $this->assertContains($page['kind'], ['base', 'workspace', 'detail', 'governance']);
            $this->assertIsString($page['name_zh'], "{$pageCode}: name_zh must be a string.");
            $this->assertMatchesRegularExpression('/\p{Han}/u', $page['name_zh'], "{$pageCode}: name_zh must contain a Chinese label.");
            $requiredRead = (string) $page['required_read_code'];
            $this->assertNotSame('', $requiredRead, "{$pageCode}: required_read_code is required.");
            $this->assertNotEmpty($page['required_apis'], "{$pageCode}: canonical required APIs must not be empty.");
            $this->assertSame(count($page['required_apis']), count(array_unique($page['required_apis'])), "{$pageCode}: required APIs must be unique.");

            if ($page['menu'] === null) {
                $this->assertNull($page['menu_key'], "{$pageCode}: menu_key must be null without menu metadata.");
            } else {
                $this->assertSame(['key', 'group', 'label', 'order', 'icon'], array_keys($page['menu']));
                $this->assertSame($page['menu']['key'], $page['menu_key'], "{$pageCode}: menu_key must equal menu.key.");
                $this->assertArrayHasKey($page['menu_key'], $resources['menus'], "{$pageCode}: menu_key is absent from the menu map.");
                $this->assertSame($page['menu']['group'], $resources['menus'][$page['menu_key']]['label']);
            }

            if ($requiredRead === 'public') {
                $this->assertContains($pageCode, ['login', 'forbidden', 'not-found'], "{$pageCode}: only the public base pages may skip catalog reads.");
            } else {
                $definition = $catalog->find($requiredRead);
                $this->assertNotNull($definition, "{$pageCode}: required read {$requiredRead} is not in CapabilityCatalog.");
                $this->assertContains('read', $definition->actions, "{$pageCode}: required read {$requiredRead} is not active/readable.");
            }

            $actionKeys = [];
            foreach ($page['actions'] as $action) {
                $this->assertSame(
                    ['action_key', 'capability_code', 'api', 'label'],
                    array_keys($action),
                    "{$pageCode}: PAGE_ACTION shape must stay fixed.",
                );
                $this->assertNotSame('', trim((string) $action['action_key']));
                $this->assertNotSame('', trim((string) $action['label']));
                $this->assertNotSame('', trim((string) $action['api']));
                $this->assertTrue($catalog->has($action['capability_code']), "{$pageCode}: unknown action capability {$action['capability_code']}.");
                $this->assertArrayNotHasKey($action['action_key'], $actionKeys, "{$pageCode}: duplicate action key {$action['action_key']}.");
                $this->assertContains($action['api'], $page['required_apis'], "{$pageCode}: action API {$action['api']} is absent from required_apis.");
                $actionKeys[$action['action_key']] = true;
            }
        }

        $apiCapabilityIndex = [];
        foreach ($resources['api_capabilities'] as $apiCapability) {
            $this->assertSame(['api', 'capability_codes'], array_keys($apiCapability));
            $this->assertNotSame([], $apiCapability['capability_codes']);
            $apiCapabilityIndex[$apiCapability['api']] = $apiCapability['capability_codes'];
        }

        $this->assertSame(['time.punch.read'], $apiCapabilityIndex['GET /v1/time/punches'] ?? []);
        $pageApis = [];
        foreach ($resources['pages'] as $page) {
            foreach ($page['required_apis'] as $api) {
                $pageApis[$api] = true;
            }
            foreach ($page['actions'] as $action) {
                $this->assertArrayHasKey($action['api'], $apiCapabilityIndex, "{$page['page_code']}: action API {$action['api']} has no compiled API capability.");
                $this->assertContains($action['capability_code'], $apiCapabilityIndex[$action['api']]);
            }
        }

        $serviceApiIndex = [];
        foreach ($resources['service_apis'] as $serviceApi) {
            $this->assertSame(['api', 'capability_codes'], array_keys($serviceApi));
            $this->assertArrayNotHasKey($serviceApi['api'], $pageApis, 'Service-only APIs must not also be page APIs.');
            $this->assertSame($apiCapabilityIndex[$serviceApi['api']] ?? null, $serviceApi['capability_codes']);
            $this->assertNotSame([], $serviceApi['capability_codes']);
            $serviceApiIndex[$serviceApi['api']] = $serviceApi['capability_codes'];
        }

        foreach ($resources['service_actions'] as $action) {
            $this->assertArrayHasKey($action['api'], $serviceApiIndex);
            foreach (preg_split('/\s*,\s*/', (string) $action['capability_code']) ?: [] as $capability) {
                $this->assertContains($capability, $serviceApiIndex[$action['api']]);
            }
            $this->assertSame(['action_key', 'capability_code', 'api', 'reason'], array_keys($action));
            $this->assertNotSame('', trim((string) $action['action_key']));
            $this->assertNotSame('', trim((string) $action['reason']));
            foreach (preg_split('/\s*,\s*/', (string) $action['capability_code']) ?: [] as $capability) {
                $this->assertTrue($catalog->has($capability), "Unknown service capability {$capability}.");
            }
        }
    }

    public function test_candidate_detail_retains_the_applications_read_api_and_exact_capability_index(): void
    {
        /** @var array<string, mixed> $resources */
        $resources = json_decode(
            (string) file_get_contents($this->repositoryRoot().'/docs/generated/registered-resources.json'),
            true,
            flags: JSON_THROW_ON_ERROR,
        );
        $detail = $resources['pages']['recruitment-candidates-by-id'];
        $this->assertSame('detail', $detail['kind']);
        $this->assertSame('recruitment.candidate.read', $detail['required_read_code']);
        $this->assertSame([
            'GET /v1/recruitment/candidates',
            'GET /v1/recruitment/candidates/{id}/applications',
            'POST /v1/recruitment/candidates/{id}/communications',
            'POST /v1/recruitment/candidates/{id}/evaluations',
            'POST /v1/recruitment/candidates/{id}/interviews',
        ], $detail['required_apis']);

        $index = array_column($resources['api_capabilities'], 'capability_codes', 'api');
        $this->assertSame(['recruitment.candidate.read'], $index['GET /v1/recruitment/candidates/{id}/applications']);
        $this->assertSame(['recruitment.candidate.manage'], $index['POST /v1/recruitment/candidates/{id}/applications']);
        $this->assertSame(['recruitment.candidate.read'], $index['GET /v1/recruitment/candidates']);
        $this->assertNotContains('POST /v1/recruitment/candidates/{id}/applications', $detail['required_apis']);
    }

    public function test_page_codes_and_generated_menu_keys_are_exactly_consistent(): void
    {
        $root = $this->repositoryRoot();
        /** @var array<string, mixed> $resources */
        $resources = json_decode(
            (string) file_get_contents($root.'/docs/generated/registered-resources.json'),
            true,
            flags: JSON_THROW_ON_ERROR,
        );

        $pageCodes = array_keys($resources['pages']);
        $menuKeys = array_keys($resources['menus']);
        $pageMenuKeys = [];

        foreach ($resources['pages'] as $pageCode => $page) {
            $this->assertSame($pageCode, $page['page_code']);
            if ($page['menu'] !== null) {
                $this->assertSame($page['menu_key'], $page['menu']['key']);
                $pageMenuKeys[$page['menu_key']] = true;
                $this->assertSame(['menu_key', 'label', 'order', 'icon'], array_keys($resources['menus'][$page['menu_key']]));
                $this->assertSame($page['menu_key'], $resources['menus'][$page['menu_key']]['menu_key']);
            }
        }

        $sortedPageCodes = $pageCodes;
        sort($sortedPageCodes);
        $sortedPageMenuKeys = array_keys($pageMenuKeys);
        sort($sortedPageMenuKeys);
        $sortedMenuKeys = $menuKeys;
        sort($sortedMenuKeys);

        $this->assertCount(38, $sortedPageCodes);
        $this->assertCount(17, $sortedMenuKeys);
        $this->assertSame($sortedPageMenuKeys, $sortedMenuKeys, 'The menu map must exactly equal page menu_key references.');
    }

    public function test_action_disposition_csv_covers_every_page_action_gap_without_fabricating_ui(): void
    {
        $root = $this->repositoryRoot();
        $csv = (string) file_get_contents($root.'/docs/implementation/v27/action-disposition.csv');
        $lines = preg_split('/\r\n|\n|\r/', trim($csv)) ?: [];
        $header = str_getcsv((string) array_shift($lines), ',', '"', '');
        $this->assertSame(self::DISPOSITION_COLUMNS, $header);

        $rows = array_map(static fn (string $line): array => str_getcsv($line, ',', '"', ''), $lines);
        $this->assertCount(259, $rows);
        $this->assertCount(212, array_filter($rows, static fn (array $row): bool => $row[5] === 'PAGE_ACTION'));
        $this->assertSame([], array_values(array_filter(
            $rows,
            static fn (array $row): bool => count($row) !== count(self::DISPOSITION_COLUMNS)
                || count(array_filter($row, static fn (string $value): bool => trim($value) === '')) > 0,
        )), 'Every disposition row must have all eight non-empty columns.');

        $allowed = ['PAGE_ACTION', 'SERVICE_ACTION', 'INTERNAL_ACTION', 'DEPRECATED', 'NO_UI'];
        foreach ($rows as $row) {
            $this->assertContains($row[5], $allowed);
        }
        $systemPermissionRows = array_values(array_filter(
            $rows,
            static fn (array $row): bool => $row[0] === 'system-permissions',
        ));
        $this->assertCount(6, $systemPermissionRows);
        $this->assertSame(['PAGE_ACTION'], array_values(array_unique(array_column($systemPermissionRows, 5))));

        $gapDocument = json_decode(
            (string) file_get_contents($root.'/docs/audit/2026-11-26-v2-action-gaps.json'),
            true,
            flags: JSON_THROW_ON_ERROR,
        );
        $this->assertCount(47, $gapDocument['gaps']);
        $gapApis = array_column($gapDocument['gaps'], 'api');
        $this->assertNotContains('POST /v1/notifications/dispatch', $gapApis);
        $this->assertNotContains('POST /v1/notification-templates', $gapApis);
        $this->assertCount(0, $gapDocument['capabilityGaps']);
        $nonPageDispositions = ['SERVICE_ACTION', 'INTERNAL_ACTION', 'DEPRECATED', 'NO_UI'];
        foreach (array_merge($gapDocument['gaps'], $gapDocument['capabilityGaps']) as $gap) {
            $this->assertContains($gap['disposition'] ?? null, $nonPageDispositions, 'Every gap must carry an explicit non-page disposition.');
        }
        $this->assertSame([], $gapDocument['pageGaps'], 'The final Step 12 page no longer has a page gap.');
        $this->assertArrayHasKey('historical', $gapDocument['measurement']);
        // The dated 2026-12-01 snapshot remains immutable; live identities are checked above.
        $this->assertSame([
            'measuredAt' => '2026-12-01',
            'capabilityGuardedWrites' => 238,
            'labelledWrites' => 238,
            'unlabelledWrites' => 0,
            'unguardedPublicWrites' => ['POST /v1/auth/login', 'POST /v1/auth/mfa/challenge'],
            'registeredPages' => 38,
            'pageActions' => 206,
            'uniquePageActionApis' => 201,
            'serviceActions' => 49,
            'writeGaps' => 49,
            'capabilityGaps' => 0,
            'dispositionRows' => 255,
        ], $gapDocument['measurement']['current']);
    }

    /**
     * @param  array<string, array<string, mixed>>  $pages
     * @return list<string>
     */
    private function sortedActionIdentities(array $pages): array
    {
        $identities = [];

        foreach ($pages as $page) {
            foreach ($page['actions'] as $action) {
                $identities[] = implode('|', [
                    (string) $page['page_code'],
                    (string) $action['action_key'],
                    (string) $action['api'],
                    (string) $action['capability_code'],
                ]);
            }
        }

        sort($identities);

        return $identities;
    }

    /**
     * @return list<string>
     */
    private function dispositionPageActionIdentities(string $root): array
    {
        $lines = preg_split('/\r\n|\n|\r/', trim((string) file_get_contents($root.'/docs/implementation/v27/action-disposition.csv'))) ?: [];
        array_shift($lines);
        $identities = [];

        foreach ($lines as $line) {
            $row = str_getcsv($line, ',', '"', '');

            if (($row[5] ?? null) !== 'PAGE_ACTION') {
                continue;
            }

            $identities[] = implode('|', [
                (string) $row[0],
                (string) $row[1],
                (string) $row[2],
                (string) $row[4],
            ]);
        }

        sort($identities);

        return $identities;
    }

    public function test_generated_php_is_a_runtime_safe_array_without_executable_payloads(): void
    {
        $root = $this->repositoryRoot();
        $contents = (string) file_get_contents($root.'/backend/app/Modules/IAM/Authorization/registeredResources.generated.php');

        $this->assertSame(1, substr_count($contents, '<?php'));
        $this->assertStringNotContainsString('<?=', $contents);
        $this->assertStringNotContainsString('<script', $contents);
        $this->assertStringNotContainsString('</script', $contents);
        $this->assertStringNotContainsString('__DIR__', $contents);
        $this->assertStringNotContainsString('Closure', $contents);
        $this->assertStringNotContainsString('file_get_contents', $contents);
        $this->assertMatchesRegularExpression('/\nreturn \[.*\];\n$/s', $contents);
    }

    private function repositoryRoot(): string
    {
        return dirname(__DIR__, 3);
    }
}
