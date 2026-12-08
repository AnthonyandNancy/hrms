<?php

declare(strict_types=1);

namespace Tests\Unit\Authorization;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\CapabilityDefinition;
use App\Modules\IAM\Authorization\RolePageAssignmentCatalog;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use PHPUnit\Framework\TestCase;

final class V27CapabilityCatalogTest extends TestCase
{
    /**
     * Capabilities required to inspect and repair the authorization catalog.
     * Destructive lifecycle operations remain grantable so a recovery
     * administrator can still retire or disable a broken resource.
     *
     * @var list<string>
     */
    private const PROTECTED_RECOVERY_CAPABILITIES = [
        'iam.user.read',
        'iam.audit.read',
        'iam.audit.export',
        'iam.permission.read',
        'iam.permission.create',
        'iam.permission.update',
        'iam.permission.retire',
        'iam.permission.activate',
        'iam.page.read',
        'iam.page.create',
        'iam.page.update',
        'iam.page.publish',
        'iam.page.sync',
        'iam.page.bind-permission',
        'iam.role.read',
        'iam.role.authorize',
        'iam.role.assign-users',
        'iam.user.assign-roles',
    ];

    /** @var list<string> */
    private const V27_IAM_CAPABILITIES = [
        'iam.page.read',
        'iam.page.create',
        'iam.page.update',
        'iam.page.delete',
        'iam.page.publish',
        'iam.page.disable',
        'iam.page.sync',
        'iam.page.bind-permission',
        'iam.permission.read',
        'iam.permission.create',
        'iam.permission.update',
        'iam.permission.retire',
        'iam.permission.activate',
        'iam.role.read',
        'iam.role.create',
        'iam.role.update',
        'iam.role.delete',
        'iam.role.copy',
        'iam.role.authorize',
        'iam.role.assign-users',
        'iam.user.read',
        'iam.user.create',
        'iam.user.update',
        'iam.user.disable',
        'iam.user.reset-password',
        'iam.user.assign-roles',
        'iam.user.revoke-session',
        'iam.audit.read',
        'iam.audit.export',
    ];

    public function test_v27_iam_capabilities_are_active_and_carry_code_owned_metadata(): void
    {
        $catalog = new CapabilityCatalog;

        foreach (self::V27_IAM_CAPABILITIES as $code) {
            $definition = $catalog->find($code);

            $this->assertInstanceOf(CapabilityDefinition::class, $definition, "Missing capability {$code}.");
            $this->assertSame($code, $definition->registryRef, "{$code} must carry its registry reference.");
            $this->assertNotSame('', (string) $definition->nameZh, "{$code} must carry its Chinese display name.");
            $this->assertSame('IAM', $definition->moduleCode);
            $this->assertSame('ACTIVE', $definition->state);
            $this->assertSame(
                in_array($code, self::PROTECTED_RECOVERY_CAPABILITIES, true),
                $definition->protected,
                "{$code} has an unexpected recovery-governance protection flag.",
            );
            $this->assertSame(1, $definition->version);
        }
    }

    public function test_capability_definition_metadata_is_backward_compatible_and_optional(): void
    {
        $default = new CapabilityDefinition(
            'synthetic.read',
            'synthetic',
            ['read'],
            [AnchorType::COMPANY],
            FieldProfile::P1_INTERNAL,
            'low',
            null,
            'Synthetic read capability.',
        );

        $this->assertNull($default->nameZh);
        $this->assertNull($default->moduleCode);
        $this->assertSame('ACTIVE', $default->state);
        $this->assertFalse($default->protected);
        $this->assertSame(1, $default->version);
        $this->assertNull($default->registryRef);

        $metadata = new CapabilityDefinition(
            'synthetic.manage',
            'synthetic',
            ['update'],
            [AnchorType::COMPANY],
            FieldProfile::P1_INTERNAL,
            'high',
            'synthetic_admin',
            'Synthetic manage capability.',
            nameZh: '合成管理能力',
            moduleCode: 'SYNTHETIC',
            state: 'DEPRECATED',
            protected: true,
            version: 4,
            registryRef: 'synthetic.manage',
        );

        $this->assertSame('合成管理能力', $metadata->nameZh);
        $this->assertSame('SYNTHETIC', $metadata->moduleCode);
        $this->assertSame('DEPRECATED', $metadata->state);
        $this->assertTrue($metadata->protected);
        $this->assertSame(4, $metadata->version);
        $this->assertSame('synthetic.manage', $metadata->registryRef);
        $this->assertSame('DEPRECATED', $metadata->toCatalogRow()['state']);
        $this->assertSame('SYNTHETIC', $metadata->toCatalogRow()['module_code']);
        $this->assertTrue($metadata->toCatalogRow()['protected']);
    }

    public function test_active_codes_returns_the_published_contract_and_preserves_the_existing_catalog(): void
    {
        $catalog = new CapabilityCatalog;

        $this->assertCount(204, $catalog->codes(), 'V2.7 catalog includes 23 net additional IAM capabilities after broad-capability retirement.');
        $this->assertSame($catalog->codes(), $catalog->activeCodes());
        $this->assertSame(count($catalog->codes()), count(array_unique($catalog->codes())));

        // Existing action-bound capabilities stay present until Step 15 can
        // remap the generated page/action contract without a security gap.
        foreach (['iam.user.manage', 'iam.role.manage', 'iam.binding.manage', 'iam.menu.manage'] as $legacyCode) {
            $this->assertTrue($catalog->has($legacyCode), "{$legacyCode} must remain published.");
        }
    }

    public function test_iam_session_manage_remains_an_intrinsic_self_capability(): void
    {
        $session = (new CapabilityCatalog)->find('iam.session.manage');

        $this->assertInstanceOf(CapabilityDefinition::class, $session);
        $this->assertSame([AnchorType::SELF], $session->anchorTypes);
        $this->assertSame(['read', 'revoke'], $session->actions);
        $this->assertSame('ACTIVE', $session->state);
    }

    public function test_only_super_admin_holds_a_wildcard_and_system_admin_is_explicit(): void
    {
        $wildcardRoles = [];
        $systemAdmin = null;

        foreach (RoleTemplateCatalog::templates() as $template) {
            foreach ($template->grants as $grant) {
                if (CapabilityWildcard::is($grant->capabilityCode)) {
                    $wildcardRoles[] = $template->code;
                }
            }

            if ($template->code === 'SYSTEM_ADMIN') {
                $systemAdmin = $template;
            }
        }

        sort($wildcardRoles);

        $this->assertSame(['SUPER_ADMIN'], $wildcardRoles);
        $this->assertNotNull($systemAdmin);
        $this->assertNotContains(CapabilityWildcard::WILDCARD, $systemAdmin->capabilityCodes());

        foreach (['iam.page.read', 'iam.permission.read', 'iam.role.authorize', 'iam.user.assign-roles', 'iam.audit.export', 'iam.binding.manage', 'platform.settings.read', 'system.settings.manage'] as $code) {
            $this->assertContains($code, $systemAdmin->capabilityCodes(), "SYSTEM_ADMIN must explicitly grant {$code}.");
        }

        foreach ($systemAdmin->grants as $grant) {
            $this->assertStringStartsNotWith('payroll.', $grant->capabilityCode);
            $this->assertNotSame(FieldProfile::P3_RESTRICTED, $grant->fieldProfile, 'SYSTEM_ADMIN must not carry a restricted-field blanket.');

            if ($grant->capabilityCode !== 'iam.session.manage') {
                $this->assertSame(AnchorType::COMPANY, $grant->anchorType);
            }
        }
    }

    public function test_settings_page_read_is_granted_to_every_preset_that_owns_the_page(): void
    {
        $rolePages = (new RolePageAssignmentCatalog)->allAssignments();

        foreach (['HR_ADMIN', 'HR_SPECIALIST', 'ATTENDANCE_SPECIALIST', 'SYSTEM_ADMIN'] as $roleCode) {
            $template = RoleTemplateCatalog::find($roleCode);

            $this->assertNotNull($template);
            $this->assertContains('platform.settings.read', $template->capabilityCodes(), "{$roleCode} must retain settings-page read access.");
            $this->assertContains('system-settings', $rolePages[$roleCode]['pages'], "{$roleCode} must retain the settings page.");
        }
    }

    public function test_fifteen_templates_remain_code_owned(): void
    {
        $templates = RoleTemplateCatalog::templates();

        $this->assertCount(15, $templates);
        $this->assertSame([
            'SUPER_ADMIN',
            'SYSTEM_ADMIN',
            'HR_ADMIN',
            'ONBOARDING_CLERK',
            'HR_SPECIALIST',
            'RECRUITER',
            'PAYROLL_SPECIALIST',
            'PAYROLL_APPROVER',
            'ATTENDANCE_SPECIALIST',
            'LINE_MANAGER',
            'EMPLOYEE',
            'AUDITOR',
            'TRAINING_ADMIN',
            'BENEFITS_ADMIN',
            'REPORT_VIEWER',
        ], array_map(static fn ($template): string => $template->code, $templates));
    }

    public function test_every_definition_has_a_localized_name_and_a_module(): void
    {
        $catalog = new CapabilityCatalog;

        foreach ($catalog->all() as $definition) {
            $this->assertMatchesRegularExpression('/\p{Han}/u', $definition->nameZh ?? '', $definition->code);
            $this->assertNotEmpty($definition->moduleCode, $definition->code);
        }

        $this->assertSame('导入福利数据', $catalog->find('benefit.import')?->nameZh);
        $this->assertSame('读取公告', $catalog->find('engagement.notice.read')?->nameZh);
        $this->assertSame('发布或撤回公告', $catalog->find('engagement.notice.publish')?->nameZh);
    }
}
