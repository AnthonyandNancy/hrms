<?php

declare(strict_types=1);

namespace App\Modules\Lifecycle\Domain;

/**
 * The approved, code-owned OFFBOARD checklist. Task state is always created as
 * PENDING; the request may not provide an initial status or waiver.
 */
final class OffboardingChecklistCatalog
{
    /**
     * @return list<array{task_code:string,title:string,required:bool,assignee_role:string}>
     */
    public static function items(): array
    {
        return [
            ['task_code' => 'ACCOUNT_REVOCATION', 'title' => '回收账号与访问权限', 'required' => true, 'assignee_role' => 'IT'],
            ['task_code' => 'ASSET_RETURN', 'title' => '完成资产与设备归还', 'required' => true, 'assignee_role' => 'HR'],
            ['task_code' => 'CONTRACT_ARCHIVE', 'title' => '归档合同与人事档案', 'required' => true, 'assignee_role' => 'HR'],
            ['task_code' => 'FINAL_PAYROLL', 'title' => '确认离职结算与薪资资料', 'required' => true, 'assignee_role' => 'PAYROLL'],
            ['task_code' => 'KNOWLEDGE_HANDOVER', 'title' => '记录工作交接', 'required' => false, 'assignee_role' => 'MANAGER'],
        ];
    }
}
