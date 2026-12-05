<?php

declare(strict_types=1);

namespace Tests\Architecture;

use Tests\TestCase;

final class V27FrontendBusinessPermissionAdrTest extends TestCase
{
    private string $repositoryRoot;

    protected function setUp(): void
    {
        parent::setUp();

        $this->repositoryRoot = dirname(__DIR__, 3);
    }

    public function test_adr_0047_records_the_frontend_business_permission_boundary(): void
    {
        $this->assertDocumentContains(
            'docs/adr/0047-v27-frontend-business-permission-boundary.md',
            [
                '## Status',
                'Accepted',
                '## Decision',
                'effective_pages = published_pages intersect (explicit role_pages union pages owned by explicitly granted UI operations)',
                'A page grant adds no UI operation',
                'An operation grant adds no sibling operation',
                'An operation grant adds no backend capability, object scope or field ceiling',
                'Directories are display-only',
                'ui_business_permissions',
                'role_ui_permissions',
                'generated whitelist',
                'catalog_version',
                'single PermissionProjection',
                'single role authorization writer',
                'PUT /v1/system/roles/{roleCode}/authorization',
                'existing /v1 capability guards remain',
                'CatalogPublicationLock',
                'forward-only',
                '## Validation',
                '## Review triggers',
            ],
        );
    }

    public function test_adr_0047_names_required_evidence_and_preserves_prior_decisions(): void
    {
        $this->assertDocumentContains(
            'docs/adr/0047-v27-frontend-business-permission-boundary.md',
            [
                'Amends: ADR-0033, ADR-0035, ADR-0036, ADR-0042',
                'real HTTP',
                'MySQL 8.4',
                'Playwright',
                'capability:audit',
                'arch:test',
                'ui-permissions:check',
                'page access, menu visibility, UI business-operation visibility, backend action execution, object scope and field ceiling',
                'payroll algorithms',
                'workflow/approval state machines',
                'employee-account relationships',
                'UNEXECUTED checks are NOT RUN',
                'FAIL',
            ],
        );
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
