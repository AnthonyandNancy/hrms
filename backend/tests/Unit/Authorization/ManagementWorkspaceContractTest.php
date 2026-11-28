<?php

declare(strict_types=1);

namespace Tests\Unit\Authorization;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\ManagementShortcutCatalog;
use App\Modules\IAM\Authorization\PermissionResourceCatalog;
use App\Modules\IAM\Authorization\RolePageAssignmentCatalog;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use PHPUnit\Framework\TestCase;

/**
 * V2.5 account/employee separation:
 * - EMPLOYEE is an account-security template, not a self-service portal.
 * - the management workspace never advertises a page it cannot authorize.
 */
final class ManagementWorkspaceContractTest extends TestCase
{
    public function test_employee_template_grants_only_intrinsic_session_management(): void
    {
        $template = RoleTemplateCatalog::find('EMPLOYEE');

        $this->assertNotNull($template);
        $this->assertSame(['iam.session.manage'], $template->capabilityCodes());
        $this->assertCount(1, $template->grants);
        $this->assertSame('SELF', $template->grants[0]->anchorType->value);
        $this->assertSame('P0_PUBLIC', $template->grants[0]->fieldProfile->value);
    }

    public function test_employee_role_assigns_only_workspace_and_account_security(): void
    {
        $pages = array_column((new RolePageAssignmentCatalog)->pagesForRole('EMPLOYEE'), 'path');
        sort($pages);

        $this->assertSame(['/account', '/workspace'], $pages);
    }

    public function test_no_template_grants_obsolete_self_business_capabilities(): void
    {
        $obsolete = [
            'people.employee.read',
            'people.contract.read',
            'performance.cycle.read',
            'performance.appeal.manage',
            'training.program.read',
            'time.attendance.read',
            'time.leave.read',
            'time.leave.request',
            'time.leave.request.cancel',
            'time.leave.ledger.read',
            'time.attendance.correct.request',
            'payroll.payslip.read.self',
            'time.overtime.read',
            'time.overtime.request',
            'time.travel.read',
            'time.travel.request',
            'time.travel.expense',
            'benefit.read',
            'reporting.report.read',
            'performance.goal.manage',
            'training.record.read',
        ];

        $violations = [];
        foreach (RoleTemplateCatalog::templates() as $template) {
            foreach ($template->grants as $grant) {
                if (in_array($grant->capabilityCode, $obsolete, true) && $grant->anchorType->value === 'SELF') {
                    $violations[] = "{$template->code} still grants {$grant->capabilityCode} at SELF";
                }
            }
        }

        $this->assertSame([], $violations, implode('; ', $violations));
    }

    public function test_management_shortcuts_are_registered_and_capability_consistent(): void
    {
        $pages = [];
        foreach ((new PermissionResourceCatalog)->pages() as $page) {
            $pages[(string) $page['path']] = $page;
        }

        foreach (ManagementShortcutCatalog::all() as $shortcut) {
            $page = $pages[$shortcut['path']] ?? null;
            $this->assertNotNull($page, "Unknown shortcut path {$shortcut['path']}.");
            $this->assertSame(
                $shortcut['capability'],
                $page['required_capability'],
                "Shortcut {$shortcut['key']} advertises a capability different from its page.",
            );
            $this->assertTrue((new CapabilityCatalog)->has($shortcut['capability']));
        }
    }

    public function test_shortcuts_are_filtered_by_live_actions(): void
    {
        $this->assertSame([], ManagementShortcutCatalog::forActions([]));
        $this->assertSame(
            ['/workflow'],
            array_column(
                ManagementShortcutCatalog::forActions(['workflow.case.read' => true]),
                'path',
            ),
        );
    }
}
