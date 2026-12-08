<?php

declare(strict_types=1);

namespace Tests\Architecture;

use Tests\TestCase;

final class V27IamGovernanceTest extends TestCase
{
    private string $repositoryRoot;

    protected function setUp(): void
    {
        parent::setUp();

        $this->repositoryRoot = dirname(__DIR__, 3);
    }

    public function test_adr_0042_separates_code_contract_from_published_runtime_metadata(): void
    {
        $this->assertDocumentContains(
            'docs/adr/0042-v27-iam-resource-catalog-and-role-governance.md',
            [
                '## Decision',
                'Code-owned executable contract',
                'Database-published runtime metadata',
                'route/component/API/action/capability/scope/field ceiling',
                'compiled whitelist',
                'single projection',
                'iam_pages',
                'iam_page_actions',
                'catalog_version',
                'menu_visible',
                'source_binding_key',
                'must not load arbitrary components, scripts, URLs, SQL, or controllers',
            ],
        );
    }

    public function test_adr_0042_preserves_v27_authorization_and_role_invariants(): void
    {
        $this->assertDocumentContains(
            'docs/adr/0042-v27-iam-resource-catalog-and-role-governance.md',
            [
                'Page access',
                'menu visibility',
                'action execution',
                'object scope',
                'field ceiling',
                'SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/CASE/PAYROLL_RUN/COMPANY',
                'P0_PUBLIC/P1_INTERNAL/P2_SENSITIVE/P3_RESTRICTED',
                'the only protected role is `SUPER_ADMIN`',
                'only `SUPER_ADMIN` may hold the wildcard',
                'normal role templates are ordinary editable roles after first installation',
                'at least one active, login-capable, recoverable SUPER_ADMIN',
                '`iam.role.manage`',
                '`iam.menu.manage`',
                '`iam.user.manage`',
                '`iam.binding.manage`',
                'explicit migration',
                'must not authorize new write endpoints',
                'A page grant never grants an action',
                'Publishing a page or action relation never grants a role',
                'one transaction',
                'actual anchor_id',
            ],
        );
    }

    public function test_page_access_rules_explicitly_deny_draft_disabled_and_retired_pages(): void
    {
        foreach ([
            'docs/adr/0042-v27-iam-resource-catalog-and-role-governance.md',
            'docs/02-permissions.md',
            'docs/05-ui-guidelines.md',
        ] as $relativePath) {
            $this->assertDocumentContains($relativePath, [
                '`DRAFT/DISABLED/RETIRED` pages deny runtime access',
                '`menu_visible` remains display-only',
            ]);
        }
    }

    public function test_source_binding_key_is_required_and_deterministic(): void
    {
        foreach ([
            'docs/adr/0042-v27-iam-resource-catalog-and-role-governance.md',
            'docs/01-architecture.md',
            'docs/02-permissions.md',
        ] as $relativePath) {
            $this->assertDocumentContains($relativePath, [
                '`authority_bindings.source_binding_key` is required and non-null',
                'Every role-derived/direct binding write must supply a stable deterministic source key',
                'migration/legacy reconciliation must preserve it',
            ]);
        }
    }

    public function test_v27_architecture_and_permission_docs_register_the_single_iam_model(): void
    {
        $this->assertDocumentContains('docs/01-architecture.md', [
            'iam_pages',
            'iam_page_actions',
            'catalog_version',
            'menu_visible',
            'source_binding_key',
            'single projection',
            'Only the IAM module writes IAM tables and authorization relations',
        ]);

        $this->assertDocumentContains('docs/02-permissions.md', [
            'Code-owned executable contract',
            'Database-published runtime metadata',
            'Page access, menu visibility, action execution, object scope and field ceiling are five independent questions',
            '`SUPER_ADMIN`',
            '`SYSTEM_ADMIN`',
            'no wildcard',
            'ordinary editable role template',
            'explicit migration',
            'one transaction',
            'actual anchor_id',
            'catalog_version',
            'source_binding_key',
            'An IAM user remains a management actor account',
            'does not create employee or business data',
        ]);
    }

    public function test_v27_ui_and_agents_rules_encode_governance_boundaries(): void
    {
        $this->assertDocumentContains('docs/05-ui-guidelines.md', [
            'fixed governance tables',
            'wide authorization drawer',
            'object picker',
            '目录、菜单、页面和隐藏详情都使用代码登记的稳定节点',
            '`menu_visible`',
            'Page access',
            'action execution',
            'object scope',
            'field ceiling',
        ]);

        $this->assertDocumentContains('AGENTS.md', [
            '## V2.7 IAM remediation rules',
            'employee self-service',
            'second IAM',
            'second permission evaluator',
            'second page catalog',
            'second role-write path',
            'payroll algorithms',
            'workflow/approval state machine',
            'fast path',
            'NOT RUN',
        ]);
    }

    public function test_v27_implementation_index_registers_fixed_artifact_paths(): void
    {
        $this->assertDocumentContains('docs/implementation/v27/README.md', [
            'docs/superpowers/plans/2026-11-30-v27-iam-permission-remediation-implementation-plan.md',
            'docs/adr/0042-v27-iam-resource-catalog-and-role-governance.md',
            'docs/implementation/v27/resource-contract.md',
            'docs/implementation/v27/permission-matrix.md',
            'docs/implementation/v27/migration-map.md',
            'docs/implementation/v27/evidence/',
            'docs/implementation/v27/release-checklist.md',
            'backend/tests/Architecture/V27IamGovernanceTest.php',
        ]);
    }

    /**
     * @param  list<string>  $needles
     */
    private function assertDocumentContains(string $relativePath, array $needles): void
    {
        $path = $this->repositoryRoot.DIRECTORY_SEPARATOR.str_replace('/', DIRECTORY_SEPARATOR, $relativePath);

        $this->assertFileExists($path, "Missing repository file: {$relativePath}");

        $contents = (string) file_get_contents($path);
        $normalized = (string) preg_replace('/\s+/', ' ', $contents);

        foreach ($needles as $needle) {
            $this->assertStringContainsString(
                $needle,
                $normalized,
                "{$relativePath} must state: {$needle}",
            );
        }
    }
}
