<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

/**
 * Reader for the generated compile-time resource contract.
 *
 * This catalog describes what the application shipped (routes, components,
 * action API bindings and presentation metadata). It never decides runtime
 * authorization: page/action/capability publication state is held in the IAM
 * database and read through PageCatalogRepository, PageActionCatalog and
 * CapabilityAvailability.
 */
final class RegisteredResourceCatalog
{
    /**
     * Presentation metadata is compile-owned. Keep only menu atoms here; route,
     * component, capability and action truth still come from the generated PHP.
     *
     * @var array<string, array{0: string, 1: string, 2: int, 3: string}>
     */
    private const MENU = [
        'login' => ['工作台与安全', '登录', 0, 'Lock'],
        'workspace' => ['工作台与安全', '管理工作台', 0, 'HomeFilled'],
        'forbidden' => ['工作台与安全', '无权限', 0, 'Lock'],
        'not-found' => ['工作台与安全', '页面不存在', 0, 'QuestionFilled'],
        'dashboard' => ['仪表盘', '首页看板', 1, 'Menu'],
        'reports' => ['报表中心', '报表目录', 7, 'Menu'],
        'hr-employees' => ['员工档案', '员工列表', 16, 'Menu'],
        'employee-detail' => ['员工档案', '档案详情', 18, 'Menu'],
        'hr-departments' => ['部门管理', '组织架构树', 27, 'Menu'],
        'hr-positions' => ['岗位管理', '岗位目录', 33, 'Menu'],
        'hr-movements' => ['员工档案', '异动列表', 39, 'User'],
        'hr-movements-by-id' => ['员工档案', '异动审批详情', 46, 'User'],
        'hr-contracts' => ['劳动合同', '合同台账', 48, 'Menu'],
        'hr-contracts-by-id' => ['劳动合同', '合同详情', 50, 'Menu'],
        'attendance' => ['考勤打卡', '员工考勤', 55, 'Menu'],
        'leave' => ['请假管理', '请假管理', 65, 'Menu'],
        'overtime' => ['加班管理', '加班管理', 73, 'Menu'],
        'travel' => ['出差管理', '出差管理', 79, 'Menu'],
        'payroll' => ['薪资管理', '薪资概览', 86, 'Menu'],
        'performance' => ['绩效考核', '绩效周期', 98, 'Menu'],
        'recruitment-requests' => ['招聘需求', '招聘需求列表', 108, 'Menu'],
        'recruitment-candidates' => ['候选人', '候选人列表', 115, 'Menu'],
        'recruitment-candidates-by-id' => ['候选人', '候选人档案', 116, 'Menu'],
        'training' => ['培训管理', '培训计划', 125, 'Menu'],
        'notices' => ['公告通知', '公告列表', 134, 'Menu'],
        'account' => ['系统管理', '登录与账号安全', 101, 'Menu'],
        'system-users' => ['系统管理', '用户管理', 102, 'Menu'],
        'system-roles' => ['系统管理', '角色管理', 103, 'Menu'],
        'system-pages' => ['系统管理', '页面目录', 104, 'Menu'],
        'workflow' => ['系统管理', '审批流程中心', 108, 'Menu'],
        'benefits' => ['系统管理', '社保公积金与福利', 110, 'Menu'],
        'system-settings' => ['系统管理', '公司设置', 112, 'Menu'],
        'notifications' => ['系统管理', '消息与通知中心', 113, 'Menu'],
        'system-audit' => ['系统管理', '日志审计与运维', 114, 'Menu'],
        'payroll-run-detail' => ['薪资管理', '工资批次详情', 0, 'Menu'],
        'performance-cycle-detail' => ['绩效考核', '绩效周期详情', 0, 'Menu'],
        'workflow-case-detail' => ['系统管理', '审批案例详情', 0, 'Menu'],
    ];

    /** @var array<string, mixed>|null */
    private ?array $resources = null;

    /**
     * @return array<string, mixed>
     */
    public function resources(): array
    {
        if ($this->resources === null) {
            /** @var mixed $resources */
            $resources = require __DIR__.'/registeredResources.generated.php';

            if (! is_array($resources)
                || ! is_array($resources['pages'] ?? null)
                || ! is_array($resources['service_actions'] ?? null)
                || ! is_string($resources['registry_digest'] ?? null)) {
                throw new \RuntimeException('The generated IAM resource contract is missing or malformed.');
            }

            $this->resources = $resources;
        }

        return $this->resources;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function pages(): array
    {
        /** @var array<string, mixed> $pages */
        $pages = $this->resources()['pages'];
        $rows = [];

        foreach ($pages as $pageCode => $page) {
            if (! is_array($page)) {
                continue;
            }

            $rows[] = [
                ...$page,
                'page_code' => (string) ($page['page_code'] ?? $pageCode),
                'actions' => $this->actionsFor((string) ($page['page_code'] ?? $pageCode)),
            ];
        }

        usort($rows, static fn (array $left, array $right): int => (string) $left['page_code'] <=> (string) $right['page_code']);

        return $rows;
    }

    /**
     * @return array<string, mixed>|null
     */
    public function find(string $pageCode): ?array
    {
        foreach ($this->pages() as $page) {
            if ((string) $page['page_code'] === $pageCode) {
                return $page;
            }
        }

        return null;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function actionsFor(string $pageCode): array
    {
        $page = $this->resources()['pages'][$pageCode] ?? null;

        if (! is_array($page) || ! is_array($page['actions'] ?? null)) {
            return [];
        }

        return array_values(array_filter(
            $page['actions'],
            static fn (mixed $action): bool => is_array($action),
        ));
    }

    /**
     * @return list<string>
     */
    public function pageCodes(): array
    {
        return array_map(static fn (array $page): string => (string) $page['page_code'], $this->pages());
    }

    public function registryDigest(): string
    {
        return (string) $this->resources()['registry_digest'];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function serviceActions(): array
    {
        /** @var list<array<string, mixed>> $actions */
        $actions = $this->resources()['service_actions'];

        return $actions;
    }

    /**
     * @return array{group: string, label: string, order: int, icon: string}|null
     */
    public function menuFor(string $pageCode): ?array
    {
        $menu = self::MENU[$pageCode] ?? null;

        if ($menu === null) {
            return null;
        }

        return [
            'group' => $menu[0],
            'label' => $menu[1],
            'order' => $menu[2],
            'icon' => $menu[3],
        ];
    }

    public function detailParentFor(string $pageCode): ?string
    {
        $page = $this->find($pageCode);

        if ($page === null || (string) ($page['kind'] ?? '') !== 'detail') {
            return null;
        }

        $detailPath = (string) ($page['path'] ?? '');
        $bestParent = null;
        $bestLength = 0;

        foreach ($this->pages() as $candidate) {
            $candidateCode = (string) $candidate['page_code'];

            if ($candidateCode === $pageCode || in_array((string) ($candidate['kind'] ?? ''), ['base', 'detail'], true)) {
                continue;
            }

            $candidatePath = rtrim((string) ($candidate['path'] ?? ''), '/');

            if ($candidatePath === '' || $candidatePath === '/' || ! str_starts_with($detailPath, $candidatePath.'/')) {
                continue;
            }

            if (strlen($candidatePath) > $bestLength) {
                $bestParent = $candidateCode;
                $bestLength = strlen($candidatePath);
            }
        }

        return $bestParent;
    }
}
