<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

/**
 * Authorized management destinations for the workspace shell.
 *
 * The workspace does not project the caller's employee profile. It offers
 * management shortcuts only when the caller holds the destination page's
 * required capability. Page authorization is still enforced by the router and
 * every API route; this catalog is a projection, not an authorization source.
 */
final class ManagementShortcutCatalog
{
    /**
     * @return list<array{key: string, label: string, path: string, capability: string}>
     */
    public static function all(): array
    {
        return [
            ['key' => 'employees', 'label' => '员工列表', 'path' => '/hr/employees', 'capability' => 'people.employee.read'],
            ['key' => 'departments', 'label' => '组织架构树', 'path' => '/hr/departments', 'capability' => 'org.unit.read'],
            ['key' => 'positions', 'label' => '岗位目录', 'path' => '/hr/positions', 'capability' => 'org.position.read'],
            ['key' => 'contracts', 'label' => '合同台账', 'path' => '/hr/contracts', 'capability' => 'people.contract.read'],
            ['key' => 'movements', 'label' => '异动列表', 'path' => '/hr/movements', 'capability' => 'lifecycle.case.read'],
            ['key' => 'attendance', 'label' => '员工考勤', 'path' => '/attendance', 'capability' => 'time.attendance.read'],
            ['key' => 'leave', 'label' => '请假管理', 'path' => '/leave', 'capability' => 'time.leave.read'],
            ['key' => 'overtime', 'label' => '加班管理', 'path' => '/overtime', 'capability' => 'time.overtime.read'],
            ['key' => 'travel', 'label' => '出差管理', 'path' => '/travel', 'capability' => 'time.travel.read'],
            ['key' => 'payroll', 'label' => '薪资概览', 'path' => '/payroll', 'capability' => 'payroll.run.read'],
            ['key' => 'performance', 'label' => '绩效周期', 'path' => '/performance', 'capability' => 'performance.cycle.read'],
            ['key' => 'recruitment', 'label' => '招聘需求列表', 'path' => '/recruitment/requests', 'capability' => 'recruitment.requisition.read'],
            ['key' => 'candidates', 'label' => '候选人看板', 'path' => '/recruitment/candidates', 'capability' => 'recruitment.candidate.read'],
            ['key' => 'training', 'label' => '培训管理', 'path' => '/training', 'capability' => 'training.program.read'],
            ['key' => 'workflow', 'label' => '审批中心', 'path' => '/workflow', 'capability' => 'workflow.case.read'],
            ['key' => 'notices', 'label' => '公告通知', 'path' => '/notices', 'capability' => 'engagement.notice.read'],
            ['key' => 'users', 'label' => '用户管理', 'path' => '/system/users', 'capability' => 'iam.user.read'],
            ['key' => 'roles', 'label' => '角色管理', 'path' => '/system/roles', 'capability' => 'iam.role.manage'],
            ['key' => 'audit', 'label' => '日志审计与运维', 'path' => '/system/audit', 'capability' => 'iam.audit.read'],
            ['key' => 'settings', 'label' => '系统设置', 'path' => '/system/settings', 'capability' => 'system.settings.manage'],
        ];
    }

    /**
     * @param  array<string, bool>  $actionCodes
     * @return list<array{key: string, label: string, path: string, capability: string}>
     */
    public static function forActions(array $actionCodes): array
    {
        $pages = [];

        foreach ((new PermissionResourceCatalog)->pages() as $page) {
            $pages[(string) $page['path']] = $page;
        }

        return array_values(array_filter(
            self::all(),
            static function (array $shortcut) use ($actionCodes, $pages): bool {
                if (! isset($actionCodes[$shortcut['capability']])) {
                    return false;
                }

                $page = $pages[$shortcut['path']] ?? null;

                // A shortcut must point at a registered page whose requirement
                // is exactly the capability used to advertise it. This keeps
                // the workspace projection tied to the same authorization
                // catalog as the router and API.
                return is_array($page) && (string) $page['required_capability'] === $shortcut['capability'];
            },
        ));
    }
}
