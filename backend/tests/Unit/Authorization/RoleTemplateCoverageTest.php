<?php

declare(strict_types=1);

namespace Tests\Unit\Authorization;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use PHPUnit\Framework\TestCase;

final class RoleTemplateCoverageTest extends TestCase
{
    public function test_only_super_admin_holds_exactly_one_wildcard_grant(): void
    {
        $super = RoleTemplateCatalog::find('SUPER_ADMIN');
        $this->assertNotNull($super);
        $this->assertCount(1, $super->grants, 'SUPER_ADMIN must have exactly one grant.');
        $this->assertSame([CapabilityWildcard::WILDCARD], $super->capabilityCodes(), 'SUPER_ADMIN must be a single wildcard grant.');
        $this->assertSame(AnchorType::COMPANY, $super->grants[0]->anchorType);
        $this->assertSame(FieldProfile::P3_RESTRICTED, $super->grants[0]->fieldProfile);

        $system = RoleTemplateCatalog::find('SYSTEM_ADMIN');
        $this->assertNotNull($system);
        $this->assertNotContains(CapabilityWildcard::WILDCARD, $system->capabilityCodes());
        $this->assertGreaterThan(1, count($system->grants));
        $this->assertContains('iam.page.read', $system->capabilityCodes());
        $this->assertContains('iam.permission.read', $system->capabilityCodes());
        $this->assertContains('iam.role.authorize', $system->capabilityCodes());
        $this->assertContains('iam.user.assign-roles', $system->capabilityCodes());
        $this->assertContains('iam.audit.export', $system->capabilityCodes());
        $this->assertContains('platform.settings.read', $system->capabilityCodes());
        $this->assertSame(0, count(array_filter(
            $system->grants,
            static fn ($grant): bool => $grant->fieldProfile === FieldProfile::P3_RESTRICTED,
        )));
    }

    public function test_only_super_admin_may_carry_the_wildcard(): void
    {
        foreach (RoleTemplateCatalog::templates() as $template) {
            if ($template->code === 'SUPER_ADMIN') {
                continue;
            }

            $this->assertNotContains(CapabilityWildcard::WILDCARD, $template->capabilityCodes(), "{$template->code} must not hold the wildcard.");
        }
    }

    public function test_formerly_orphaned_capabilities_are_catalogued_and_wildcard_reachable(): void
    {
        $formerlyOrphaned = [
            'payroll.run.review',
            'payroll.run.approve',
            'payroll.run.publish',
            'payroll.run.close',
            'payroll.run.reopen',
            'payroll.parameters.manage',
            'workflow.case.admin',
            'talent.performance.manage',
            'talent.training.manage',
        ];
        $catalog = new CapabilityCatalog;

        $wildcardHolders = array_values(array_filter(
            RoleTemplateCatalog::templates(),
            static fn ($template): bool => in_array(CapabilityWildcard::WILDCARD, $template->capabilityCodes(), true),
        ));
        $this->assertNotEmpty($wildcardHolders, 'At least one role template must hold the wildcard.');

        $reachableThroughWildcard = [];
        foreach ($wildcardHolders as $template) {
            $reachableThroughWildcard = [...$reachableThroughWildcard, ...$catalog->codes()];
        }

        foreach ($formerlyOrphaned as $code) {
            $this->assertTrue($catalog->has($code), "{$code} must remain in CapabilityCatalog.");
            $this->assertContains(
                $code,
                $reachableThroughWildcard,
                "{$code} must be reachable through a template-held wildcard.",
            );
        }
    }

    public function test_every_catalog_capability_is_issued_by_some_template(): void
    {
        $issued = [];

        foreach (RoleTemplateCatalog::templates() as $template) {
            $issued = [...$issued, ...$template->capabilityCodes()];
        }

        $intrinsic = ['iam.session.manage'];

        foreach ((new CapabilityCatalog)->codes() as $code) {
            if (in_array($code, $intrinsic, true)) {
                continue;
            }

            $covered = in_array($code, $issued, true) || in_array(CapabilityWildcard::WILDCARD, $issued, true);
            $this->assertTrue($covered, "No role template issues {$code}.");
        }
    }

    public function test_each_template_has_a_chinese_name_and_purpose(): void
    {
        foreach (RoleTemplateCatalog::templates() as $template) {
            $this->assertMatchesRegularExpression('/\p{Han}/u', $template->name, $template->code);
            $this->assertMatchesRegularExpression('/\p{Han}/u', $template->purpose, $template->code);
        }
    }

    public function test_attendance_export_is_granted_only_to_admin_and_attendance_specialist_templates(): void
    {
        $hrAdmin = RoleTemplateCatalog::find('HR_ADMIN');
        $attendanceSpecialist = RoleTemplateCatalog::find('ATTENDANCE_SPECIALIST');
        $hrSpecialist = RoleTemplateCatalog::find('HR_SPECIALIST');
        $lineManager = RoleTemplateCatalog::find('LINE_MANAGER');

        $this->assertNotNull($hrAdmin);
        $this->assertNotNull($attendanceSpecialist);
        $this->assertNotNull($hrSpecialist);
        $this->assertNotNull($lineManager);
        $this->assertCount(138, $hrAdmin->grants);
        $this->assertCount(39, $attendanceSpecialist->grants);
        $this->assertSame(33, count(array_filter(
            $attendanceSpecialist->grants,
            static fn ($grant): bool => $grant->anchorType === AnchorType::ORG_SUBTREE,
        )));

        $hrAdminExport = array_values(array_filter(
            $hrAdmin->grants,
            static fn ($grant): bool => $grant->capabilityCode === 'time.attendance.export',
        ));
        $attendanceExport = array_values(array_filter(
            $attendanceSpecialist->grants,
            static fn ($grant): bool => $grant->capabilityCode === 'time.attendance.export',
        ));

        $this->assertCount(1, $hrAdminExport);
        $this->assertSame(AnchorType::COMPANY, $hrAdminExport[0]->anchorType);
        $this->assertSame(FieldProfile::P2_SENSITIVE, $hrAdminExport[0]->fieldProfile);
        $this->assertCount(1, $attendanceExport);
        $this->assertSame(AnchorType::ORG_SUBTREE, $attendanceExport[0]->anchorType);
        $this->assertSame(FieldProfile::P2_SENSITIVE, $attendanceExport[0]->fieldProfile);
        $this->assertNotContains('time.attendance.export', $hrSpecialist->capabilityCodes());
        $this->assertNotContains('time.attendance.export', $lineManager->capabilityCodes());
    }
}
