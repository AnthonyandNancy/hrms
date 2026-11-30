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
        $this->assertSame(['registry_digest', 'pages', 'service_actions'], array_keys($php));
        $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', (string) $php['registry_digest']);

        $payload = json_encode(
            ['pages' => $php['pages'], 'service_actions' => $php['service_actions']],
            JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE,
        );
        $this->assertSame(hash('sha256', $payload), $php['registry_digest'], 'registry_digest must cover pages and service_actions.');
    }

    public function test_contract_records_37_pages_147_page_actions_82_service_actions_and_no_system_permissions_yet(): void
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
        $pageActions = array_merge(...array_values(array_map(
            static fn (array $page): array => $page['actions'],
            $pages,
        )));

        $this->assertCount(37, $pages);
        $this->assertCount(147, $pageActions);
        $this->assertCount(82, $serviceActions);
        $this->assertArrayNotHasKey('system-permissions', $pages, 'system-permissions must remain absent until Step 12.');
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
                ['page_code', 'path', 'route_key', 'component_key', 'kind', 'required_read_code', 'actions'],
                array_keys($page),
                "{$pageCode}: page contract shape must stay fixed.",
            );
            $this->assertSame($pageCode, $page['page_code']);
            $this->assertSame($pageCode, $page['route_key']);
            $this->assertNotSame('', trim((string) $page['path']), "{$pageCode}: path is required.");
            $this->assertNotSame('', trim((string) $page['component_key']), "{$pageCode}: component_key is required.");
            $this->assertContains($page['kind'], ['base', 'workspace', 'detail', 'governance']);
            $requiredRead = (string) $page['required_read_code'];
            $this->assertNotSame('', $requiredRead, "{$pageCode}: required_read_code is required.");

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
                $actionKeys[$action['action_key']] = true;
            }
        }

        foreach ($resources['service_actions'] as $action) {
            $this->assertSame(['action_key', 'capability_code', 'api', 'reason'], array_keys($action));
            $this->assertNotSame('', trim((string) $action['action_key']));
            $this->assertNotSame('', trim((string) $action['reason']));
            foreach (preg_split('/\s*,\s*/', (string) $action['capability_code']) ?: [] as $capability) {
                $this->assertTrue($catalog->has($capability), "Unknown service capability {$capability}.");
            }
        }
    }

    public function test_action_disposition_csv_covers_every_page_action_gap_without_fabricating_ui(): void
    {
        $root = $this->repositoryRoot();
        $csv = (string) file_get_contents($root.'/docs/implementation/v27/action-disposition.csv');
        $lines = preg_split('/\r\n|\n|\r/', trim($csv)) ?: [];
        $header = str_getcsv((string) array_shift($lines), ',', '"', '');
        $this->assertSame(self::DISPOSITION_COLUMNS, $header);

        $rows = array_map(static fn (string $line): array => str_getcsv($line, ',', '"', ''), $lines);
        $this->assertCount(237, $rows);
        $this->assertCount(147, array_filter($rows, static fn (array $row): bool => $row[5] === 'PAGE_ACTION'));
        $this->assertSame([], array_values(array_filter(
            $rows,
            static fn (array $row): bool => count($row) !== count(self::DISPOSITION_COLUMNS)
                || count(array_filter($row, static fn (string $value): bool => trim($value) === '')) > 0,
        )), 'Every disposition row must have all eight non-empty columns.');

        $allowed = ['PAGE_ACTION', 'SERVICE_ACTION', 'INTERNAL_ACTION', 'DEPRECATED', 'NO_UI'];
        foreach ($rows as $row) {
            $this->assertContains($row[5], $allowed);
            $this->assertNotSame('system-permissions', $row[0], 'system-permissions must not be fabricated as a UI action.');
        }

        $gapDocument = json_decode(
            (string) file_get_contents($root.'/docs/audit/2026-11-26-v2-action-gaps.json'),
            true,
            flags: JSON_THROW_ON_ERROR,
        );
        $this->assertCount(82, $gapDocument['gaps']);
        $this->assertCount(8, $gapDocument['capabilityGaps']);
        $nonPageDispositions = ['SERVICE_ACTION', 'INTERNAL_ACTION', 'DEPRECATED', 'NO_UI'];
        foreach (array_merge($gapDocument['gaps'], $gapDocument['capabilityGaps']) as $gap) {
            $this->assertContains($gap['disposition'] ?? null, $nonPageDispositions, 'Every gap must carry an explicit non-page disposition.');
        }
        $this->assertSame('Volume 2 Task 12', $gapDocument['pageGaps'][0]['owner']);
        $this->assertSame('system-permissions', $gapDocument['pageGaps'][0]['page']);
        $this->assertArrayHasKey('historical', $gapDocument['measurement']);
        $this->assertSame([
            'measuredAt' => '2026-11-30',
            'capabilityGuardedWrites' => 225,
            'labelledWrites' => 225,
            'unlabelledWrites' => 0,
            'unguardedPublicWrites' => ['POST /v1/auth/login', 'POST /v1/auth/mfa/challenge'],
            'registeredPages' => 37,
            'pageActions' => 147,
            'uniquePageActionApis' => 143,
            'serviceActions' => 82,
            'writeGaps' => 82,
            'capabilityGaps' => 8,
            'dispositionRows' => 237,
        ], $gapDocument['measurement']['current']);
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

    private function registryCapability(string $root, string $pageCode): ?string
    {
        $source = (string) file_get_contents($root.'/frontend/src/router/registry.ts');
        $pattern = '/name:\s*'.preg_quote($pageCode, '/').'\b.*?capability:\s*[\'"]([^\'"]+)[\'"]/s';

        return preg_match($pattern, $source, $matches) === 1 ? $matches[1] : null;
    }
}
