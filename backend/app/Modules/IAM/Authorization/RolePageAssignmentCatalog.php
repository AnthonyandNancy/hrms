<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamUiPermission;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;

/**
 * Code-owned role-to-page assignment matrix.
 *
 * A role assignment is a declaration for the visual role editor, not a second
 * authorization engine: the API still checks capabilities on every request.
 * Parent menu groups are only navigation containers; each page is listed by
 * its stable page_code so granting one page never implies another.
 */
final class RolePageAssignmentCatalog
{
    /** @var array<string, array<string, mixed>>|null */
    private ?array $assignments = null;

    /**
     * @return array<string, array{
     *     role_code: string,
     *     name: string,
     *     default_anchor: string,
     *     field_profile_max: string,
     *     sod_groups: list<string>,
     *     pages: list<string>,
     *     actions: list<string>
     * }>
     */
    public function allAssignments(): array
    {
        return $this->assignments ??= $this->build();
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function pagesForRole(string $code): array
    {
        $assignment = $this->allAssignments()[strtoupper($code)] ?? null;

        if ($assignment === null) {
            return [];
        }

        $catalog = new PermissionResourceCatalog;
        $pages = [];

        foreach ($assignment['pages'] as $pageCode) {
            $page = $catalog->find($pageCode);

            if ($page === null) {
                continue;
            }

            $pages[] = [
                ...$page,
                'default_anchor' => $assignment['default_anchor'],
                'field_profile_max' => $assignment['field_profile_max'],
                'sod_groups' => $assignment['sod_groups'],
            ];
        }

        return $pages;
    }

    /**
     * Code-owned UI operation preset for each role. An empty list means the
     * role receives no UI business-operation grant beyond explicit page entry.
     *
     * Presets are selected from the active, database-published catalog. This
     * method never manufactures a definition that the current publication has
     * not activated, so a newly DRAFT page cannot produce a foreign-key error.
     *
     * @return list<array{permission_key: string, operations: list<string>}>
     */
    public function uiPermissionsForRole(string $code): array
    {
        $code = strtoupper($code);

        if ($code === 'SUPER_ADMIN') {
            return $this->groupedUiRows($this->activeUiDefinitions());
        }

        $presets = [
            'SYSTEM_ADMIN' => [
                'platform.system-pages' => ['read'],
                'platform.page-ui-permissions' => ['create', 'delete', 'read', 'update'],
                'platform.system-permissions' => ['read'],
                'platform.system-roles' => ['read'],
                'platform.system-users' => ['read'],
                'platform.audit' => ['read', 'export'],
            ],
            'HR_ADMIN' => [
                'people.employee' => ['create', 'delete', 'export', 'import', 'read', 'restore', 'update'],
                'people.employee.detail' => ['create', 'delete', 'read', 'update'],
                'people.department' => ['create', 'delete', 'export', 'read', 'update'],
                'people.position' => ['create', 'export', 'import', 'read', 'update'],
                'people.movement' => ['approve', 'create', 'read', 'update'],
                'people.contract' => ['archive', 'create', 'create_template', 'publish_template', 'read', 'update'],
                'people.contract.detail' => ['read', 'update'],
                'time.attendance' => ['create', 'delete', 'export', 'import', 'read', 'update'],
                'time.leave' => ['approve', 'create', 'delete', 'read', 'update'],
                'time.overtime' => ['approve', 'create', 'read', 'update'],
                'time.travel' => ['approve', 'create', 'publish', 'read', 'update'],
                'talent.performance' => ['approve', 'create', 'publish', 'read', 'update'],
                'talent.recruitment' => ['approve', 'create', 'read', 'update'],
                'talent.training' => ['create', 'delete', 'publish', 'read', 'update'],
                'payroll.run' => ['read'],
                'payroll.run.detail' => ['read'],
                'benefits.plan' => ['create', 'delete', 'read', 'update'],
                'platform.notice' => ['archive', 'create', 'delete', 'publish', 'read', 'update'],
                'platform.workflow' => ['approve', 'create', 'read', 'review', 'update'],
                'reporting.report' => ['export', 'read'],
                'platform.notification.delivery' => ['create', 'read', 'update'],
                'platform.notification.template' => ['create', 'read'],
            ],
            'HR_SPECIALIST' => [
                'people.employee' => ['read', 'import'],
                'people.employee.detail' => ['read'],
                'people.department' => ['read'],
                'people.position' => ['read'],
                'people.movement' => ['read'],
                'people.contract' => ['read'],
                'people.contract.detail' => ['read'],
                'time.attendance' => ['read'],
                'time.leave' => ['read'],
                'time.overtime' => ['read'],
                'time.travel' => ['read'],
                'reporting.report' => ['read'],
            ],
            'ONBOARDING_CLERK' => [
                'people.employee' => ['read'],
                'people.employee.detail' => ['read'],
                'platform.workflow' => ['read'],
            ],
            'RECRUITER' => [
                'talent.recruitment' => ['read'],
                'reporting.report' => ['read'],
                'platform.workflow' => ['read'],
            ],
            'PAYROLL_SPECIALIST' => [
                'payroll.run' => ['read'],
                'payroll.run.detail' => ['read'],
                'reporting.report' => ['read'],
            ],
            'PAYROLL_APPROVER' => [
                'payroll.run' => ['read', 'approve', 'publish'],
                'payroll.run.detail' => ['read', 'publish'],
                'reporting.report' => ['read'],
            ],
            'ATTENDANCE_SPECIALIST' => [
                'time.attendance' => ['read', 'export'],
                'time.leave' => ['read'],
                'time.overtime' => ['read'],
                'time.travel' => ['read'],
                'reporting.report' => ['read'],
            ],
            'LINE_MANAGER' => [
                'reporting.report' => ['read'],
                'people.employee' => ['read'],
                'people.employee.detail' => ['read'],
                'time.attendance' => ['read'],
                'time.leave' => ['read'],
                'time.overtime' => ['read'],
                'time.travel' => ['read'],
                'talent.performance' => ['read'],
                'platform.workflow' => ['read'],
            ],
            'AUDITOR' => [
                'platform.audit' => ['read'],
                'platform.system-pages' => ['read'],
                'platform.workflow' => ['read'],
                'reporting.report' => ['read'],
            ],
            'TRAINING_ADMIN' => [
                'talent.training' => ['read'],
                'reporting.report' => ['read'],
            ],
            'BENEFITS_ADMIN' => [
                'benefits.plan' => ['read'],
                'reporting.report' => ['read'],
            ],
            'REPORT_VIEWER' => [
                'reporting.report' => ['read'],
            ],
        ];

        $chosen = $presets[$code] ?? [];
        $available = [];

        foreach ($this->activeUiDefinitions() as $definition) {
            $available[(string) $definition->permission_key][(string) $definition->operation_key] = true;
        }

        $rows = [];
        foreach ($chosen as $permissionKey => $operations) {
            if (! isset($available[$permissionKey])) {
                continue;
            }

            $selected = array_values(array_filter(
                $operations,
                static fn (string $operation): bool => isset($available[$permissionKey][$operation]),
            ));
            sort($selected);

            if ($selected !== []) {
                $rows[] = ['permission_key' => $permissionKey, 'operations' => $selected];
            }
        }

        return $rows;
    }

    /**
     * @return list<IamUiPermission>
     */
    private function activeUiDefinitions(): array
    {
        $activePageCodes = array_fill_keys(
            IamPage::query()
                ->where('state', 'ACTIVE')
                ->where('node_type', '!=', 'DIRECTORY')
                ->pluck('page_code')
                ->map(static fn (mixed $pageCode): string => (string) $pageCode)
                ->all(),
            true,
        );

        return IamUiPermission::query()
            ->where('state', 'ACTIVE')
            ->whereIn('page_code', array_keys($activePageCodes))
            ->orderBy('permission_key')
            ->orderBy('operation_key')
            ->get()
            ->all();
    }

    /**
     * @param  list<IamUiPermission>  $definitions
     * @return list<array{permission_key: string, operations: list<string>}>
     */
    private function groupedUiRows(array $definitions): array
    {
        $grouped = [];

        foreach ($definitions as $definition) {
            $grouped[(string) $definition->permission_key][] = (string) $definition->operation_key;
        }

        $rows = [];
        foreach ($grouped as $permissionKey => $operations) {
            $operations = array_values(array_unique($operations));
            sort($operations);
            $rows[] = ['permission_key' => (string) $permissionKey, 'operations' => $operations];
        }

        usort($rows, static fn (array $left, array $right): int => $left['permission_key'] <=> $right['permission_key']);

        return $rows;
    }

    /**
     * @return list<string>
     */
    public function rolesForPage(string $pageCode): array
    {
        $roles = [];

        foreach ($this->allAssignments() as $roleCode => $assignment) {
            if (in_array($pageCode, $assignment['pages'], true)) {
                $roles[] = $roleCode;
            }
        }

        sort($roles);

        return $roles;
    }

    /**
     * @return list<string>
     */
    public function missingPageCodes(): array
    {
        $assigned = [];

        foreach ($this->allAssignments() as $assignment) {
            foreach ($assignment['pages'] as $pageCode) {
                $assigned[$pageCode] = true;
            }
        }

        $missing = [];

        foreach ((new PermissionResourceCatalog)->pageCodes() as $pageCode) {
            if (! isset($assigned[$pageCode])) {
                $missing[] = $pageCode;
            }
        }

        sort($missing);

        return $missing;
    }

    /**
     * @return array<string, array<string, mixed>>
     */
    private function build(): array
    {
        $pages = (new PermissionResourceCatalog)->pages();
        $pageCodes = array_column($pages, 'page_code', 'path');
        $byPath = [];

        foreach ($pages as $page) {
            $byPath[$page['path']] = $page['page_code'];
        }

        $rolePages = [];
        $rolePages['SUPER_ADMIN'] = array_values($pageCodes);
        $rolePages['SYSTEM_ADMIN'] = [
            'account', 'system-audit', 'system-pages', 'system-permissions',
            'system-roles', 'system-settings', 'system-users', 'workspace',
        ];
        $rolePages['HR_ADMIN'] = [
            'account', 'attendance', 'benefits', 'dashboard', 'employee-detail',
            'hr-contracts', 'hr-contracts-by-id', 'hr-departments', 'hr-employees', 'hr-movements',
            'hr-movements-by-id', 'hr-positions', 'leave', 'notices', 'notifications',
            'overtime', 'performance', 'performance-cycle-detail', 'recruitment-candidates', 'recruitment-candidates-by-id',
            'recruitment-requests', 'reports', 'system-settings', 'training', 'travel',
            'workflow', 'workflow-case-detail', 'workspace',
        ];
        $rolePages['ONBOARDING_CLERK'] = [
            'account', 'employee-detail', 'hr-employees', 'workflow', 'workflow-case-detail', 'workspace',
        ];
        $rolePages['HR_SPECIALIST'] = [
            'account', 'attendance', 'dashboard', 'employee-detail', 'hr-contracts',
            'hr-contracts-by-id', 'hr-departments', 'hr-employees', 'hr-movements', 'hr-movements-by-id',
            'hr-positions', 'leave', 'notices', 'notifications', 'overtime',
            'reports', 'system-settings', 'travel', 'workspace',
        ];
        $rolePages['RECRUITER'] = [
            'account', 'dashboard', 'notices', 'notifications', 'recruitment-candidates',
            'recruitment-candidates-by-id', 'recruitment-requests', 'reports', 'workflow', 'workflow-case-detail',
            'workspace',
        ];
        $rolePages['PAYROLL_SPECIALIST'] = [
            'account', 'benefits', 'dashboard', 'notifications', 'payroll',
            'payroll-run-detail', 'reports', 'workspace',
        ];
        $rolePages['PAYROLL_APPROVER'] = [
            'account', 'dashboard', 'notifications', 'payroll', 'payroll-run-detail',
            'reports', 'workspace',
        ];
        $rolePages['ATTENDANCE_SPECIALIST'] = [
            'account', 'attendance', 'dashboard', 'leave', 'notices',
            'notifications', 'overtime', 'reports', 'system-settings', 'travel',
            'workspace',
        ];
        $rolePages['LINE_MANAGER'] = [
            'account', 'attendance', 'dashboard', 'employee-detail', 'hr-employees',
            'leave', 'notices', 'notifications', 'overtime', 'performance',
            'performance-cycle-detail', 'reports', 'training', 'travel', 'workflow',
            'workflow-case-detail', 'workspace',
        ];
        // Account-only template: business pages are management surfaces and
        // must be granted through an explicit management role. Keeping only
        // the two base-security pages prevents the shell from advertising a
        // self-service portal the backend no longer authorizes.
        $rolePages['EMPLOYEE'] = ['account', 'workspace'];
        $rolePages['AUDITOR'] = [
            'account', 'dashboard', 'notices', 'notifications', 'reports',
            'system-audit', 'system-pages', 'workflow', 'workflow-case-detail', 'workspace',
        ];
        $rolePages['TRAINING_ADMIN'] = [
            'account', 'dashboard', 'notices', 'notifications', 'reports',
            'training', 'workspace',
        ];
        $rolePages['BENEFITS_ADMIN'] = [
            'account', 'benefits', 'dashboard', 'notifications', 'reports',
            'workspace',
        ];
        $rolePages['REPORT_VIEWER'] = [
            'account', 'dashboard', 'notifications', 'reports', 'workspace',
        ];

        $workflowCode = $byPath['/workflow'] ?? null;
        $workflowDetailCode = $byPath['/workflow/cases/:id'] ?? null;

        if ($workflowCode !== null && $workflowDetailCode !== null) {
            foreach ($rolePages as &$codes) {
                if (in_array($workflowCode, $codes, true)) {
                    $codes[] = $workflowDetailCode;
                }
            }
            unset($codes);
        }

        $assignments = [];

        foreach (RoleTemplateCatalog::templates() as $template) {
            $actions = $template->capabilityCodes();
            $anchor = $template->grants[0]->anchorType->value;
            $fieldProfile = $this->fieldProfileMax($template);
            $assigned = $rolePages[$template->code] ?? [];
            $assigned = array_values(array_unique(array_filter(
                $assigned,
                static fn (string $code): bool => in_array($code, $pageCodes, true),
            )));
            sort($assigned);

            $assignments[$template->code] = [
                'role_code' => $template->code,
                'name' => $template->name,
                'default_anchor' => $anchor,
                'field_profile_max' => $fieldProfile->value,
                'sod_groups' => $this->sodGroups($actions),
                'pages' => $assigned,
                'actions' => $actions,
            ];
        }

        $this->assertEveryPageAssigned($assignments, $pages);

        return $assignments;
    }

    private function fieldProfileMax(RoleTemplate $template): FieldProfile
    {
        $max = FieldProfile::P0_PUBLIC;

        foreach ($template->grants as $grant) {
            if ($grant->fieldProfile->rank() > $max->rank()) {
                $max = $grant->fieldProfile;
            }
        }

        return $max;
    }

    /**
     * @param  list<string>  $actions
     * @return list<string>
     */
    private function sodGroups(array $actions): array
    {
        $catalog = new CapabilityCatalog;
        $groups = [];

        foreach ($actions as $action) {
            if (CapabilityWildcard::is($action)) {
                foreach ($catalog->all() as $definition) {
                    if ($definition->sodGroup !== null) {
                        $groups[$definition->sodGroup] = true;
                    }
                }

                continue;
            }

            $definition = $catalog->find($action);

            if ($definition?->sodGroup !== null) {
                $groups[$definition->sodGroup] = true;
            }
        }

        $rows = array_keys($groups);
        sort($rows);

        return $rows;
    }

    /**
     * @param  array<string, array<string, mixed>>  $assignments
     * @param  list<array<string, mixed>>  $pages
     */
    private function assertEveryPageAssigned(array $assignments, array $pages): void
    {
        $assigned = [];

        foreach ($assignments as $assignment) {
            foreach ($assignment['pages'] as $pageCode) {
                $assigned[$pageCode] = true;
            }
        }

        foreach ($pages as $page) {
            if (! isset($assigned[$page['page_code']])) {
                throw new \LogicException("Page {$page['page_code']} has no role assignment.");
            }
        }
    }
}
