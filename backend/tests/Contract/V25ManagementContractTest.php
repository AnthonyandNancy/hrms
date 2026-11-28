<?php

declare(strict_types=1);

namespace Tests\Contract;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\PermissionResourceCatalog;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use PHPUnit\Framework\TestCase;

/**
 * V2.5 Step 2 freezes the management actor / employee subject contract before
 * any route or controller is changed. These assertions intentionally fail
 * while the contract is still the V2.4 self-service model.
 */
final class V25ManagementContractTest extends TestCase
{
    private const IMPORT_CAPABILITIES = [
        'people.employee.import',
        'org.unit.import',
        'org.position.import',
        'people.contract.import',
        'time.attendance.import',
        'time.leave.import',
        'payroll.compensation.import',
        'benefit.import',
    ];

    public function test_import_orchestration_capabilities_are_catalogued_and_separate_from_the_job_gate(): void
    {
        $catalog = new CapabilityCatalog;

        foreach (self::IMPORT_CAPABILITIES as $capability) {
            $definition = $catalog->find($capability);
            $this->assertNotNull($definition, "{$capability} must be catalogued for the V2.5 import platform.");
            $this->assertContains('import', $definition->actions, "{$capability} must declare the import verb.");
            $this->assertNotContains(AnchorType::SELF, $definition->anchorTypes, "{$capability} must never be a self-service import.");
        }

        $job = $catalog->find('platform.import.job.manage');
        $this->assertNotNull($job);
        $this->assertContains(AnchorType::COMPANY, $job->anchorTypes);
        $this->assertSame(FieldProfile::P2_SENSITIVE, $job->fieldProfileMax);
    }

    public function test_existing_candidate_import_capability_reuses_the_candidate_create_verb(): void
    {
        $definition = (new CapabilityCatalog)->find('recruitment.candidate.import');
        $this->assertNotNull($definition);
        $this->assertSame(['create'], $definition->actions);
    }

    public function test_import_capabilities_are_issued_by_at_least_one_non_wildcard_template(): void
    {
        $issued = [];
        $wildcardOnly = [];

        foreach (RoleTemplateCatalog::templates() as $template) {
            foreach ($template->capabilityCodes() as $capability) {
                if ($capability === '*') {
                    $wildcardOnly[] = $template->code;

                    continue;
                }
                $issued[$capability] = true;
            }
        }

        $this->assertNotSame([], $wildcardOnly);
        foreach (self::IMPORT_CAPABILITIES as $capability) {
            $this->assertTrue(isset($issued[$capability]), "{$capability} is only reachable through a wildcard; the import contract needs an explicit domain owner.");
        }
        $this->assertTrue(isset($issued['platform.import.job.manage']), 'The import job capability needs at least one explicit role template.');
    }

    public function test_accepted_adr_and_binding_v25_rules_are_recorded(): void
    {
        $root = dirname(__DIR__, 3);
        $adr = (string) file_get_contents($root.'/docs/adr/0040-v25-management-actor-subject-ui-and-import.md');
        $agents = (string) file_get_contents($root.'/AGENTS.md');

        $this->assertStringContainsString('Status:** Accepted', $adr);
        $this->assertStringContainsString('management actor and employee subject are separate', strtolower($adr));
        $this->assertStringContainsString('Element Plus is the only UI component library', $adr);
        $this->assertStringContainsString('Import is a versioned platform with domain-owned execution', $adr);

        foreach ([
            'Management actor and employee subject are separate',
            'Employees are business objects, not accounts',
            'No employee self-service portal',
            'Element Plus is the only UI library',
            'Contracts, routes, actions and tests move together',
        ] as $rule) {
            $this->assertStringContainsString($rule, $agents, "AGENTS.md must retain the V2.5 rule: {$rule}");
        }
    }

    public function test_management_pages_have_management_labels_and_actor_subject_metadata(): void
    {
        $pages = new PermissionResourceCatalog;
        $expected = [
            'attendance' => '员工考勤',
            'leave' => '请假管理',
            'overtime' => '加班管理',
            'travel' => '出差管理',
        ];

        foreach ($expected as $pageCode => $label) {
            $page = $pages->find($pageCode);
            $this->assertNotNull($page);
            $this->assertSame($label, $page['menu_label'], "{$pageCode} must use the V2.5 management label.");
            $this->assertSame('managed_subject', $page['subject_mode'] ?? null, "{$pageCode} must declare an explicit managed subject.");
            $this->assertSame('management', $page['actor_mode'] ?? null, "{$pageCode} must declare the authenticated management actor.");
        }
    }
}
