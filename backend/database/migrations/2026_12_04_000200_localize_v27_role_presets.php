<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /** @var array<string, array{string, string, string, string}> */
    private const PRESETS = [
        'SUPER_ADMIN' => ['Super administrator', 'Full authority inside the legal entity, time-boxed and reviewed.', '超级管理员', '在法定实体范围内拥有完整管理权限，授权需设定时限并定期复核。'],
        'SYSTEM_ADMIN' => ['System administrator', 'IAM, page, permission, role, user, audit and system-settings governance with explicit ordinary-role authority.', '系统管理员', '管理页面、权限、角色、用户、审计与系统设置，普通角色权限需明确授予。'],
        'HR_ADMIN' => ['HR administrator', 'Own people data, organization structure and HR policy execution.', '人力资源管理员', '管理人事数据和组织架构，执行人力资源政策。'],
        'HR_SPECIALIST' => ['HR specialist', 'Day-to-day employee, assignment and contract maintenance.', '人事专员', '维护员工资料、任职关系和劳动合同。'],
        'RECRUITER' => ['Recruiter', 'Recruitment pipeline and candidate case work.', '招聘专员', '跟进招聘流程与候选人事项。'],
        'PAYROLL_SPECIALIST' => ['Payroll specialist', 'Prepare payroll runs and read payroll inputs; approval and publication are separate.', '薪资专员', '准备薪资批次并读取薪资基础数据。审批与发布由薪资审批人负责。'],
        'PAYROLL_APPROVER' => ['Payroll approver', 'Review, approve, publish and close payroll runs; preparation remains with the payroll specialist.', '薪资审批人', '复核、审批、发布和关闭薪资批次。准备工作由薪资专员负责。'],
        'ATTENDANCE_SPECIALIST' => ['Attendance specialist', 'Attendance correction and leave account administration.', '考勤专员', '处理考勤更正并管理休假账户。'],
        'LINE_MANAGER' => ['Line manager', 'Team approvals, attendance visibility and team dashboards.', '直属主管', '处理团队审批，查看团队考勤与看板。'],
        'EMPLOYEE' => ['Employee account (account security only)', 'Account security for employees who require a login. It grants no employee self-service business capability.', '员工账号安全角色', '用于有登录需求的员工账号，仅授予账号安全相关权限。'],
        'AUDITOR' => ['Auditor', 'Read-only audit evidence and organization context; cannot manage grants.', '审计员', '只读查看审计证据与组织信息。'],
        'TRAINING_ADMIN' => ['Training administrator', 'Manage training programmes, sessions, enrollments, completion records and reports.', '培训管理员', '管理培训项目、场次、报名、完成记录与报表。'],
        'BENEFITS_ADMIN' => ['Benefits administrator', 'Maintain statutory base plans, benefit plans, monthly movements and benefit ledgers.', '福利管理员', '维护法定基数方案、福利方案、月度变动与福利台账。'],
        'REPORT_VIEWER' => ['Report viewer', 'Read and export authorized reports within a department anchor and field profile.', '报表查看员', '按授权部门范围和字段档位查看并导出报表。'],
    ];

    public function up(): void
    {
        foreach (self::PRESETS as $code => [$oldName, $oldPurpose, $name, $purpose]) {
            DB::transaction(function () use ($code, $oldName, $oldPurpose, $name, $purpose): void {
                $role = DB::table('roles')->where('code', $code)->lockForUpdate()->first();

                if ($role !== null && $role->code === $code && $role->name === $oldName && $role->purpose === $oldPurpose) {
                    DB::table('roles')->where('code', $code)->update(['name' => $name, 'purpose' => $purpose]);
                }
            });
        }
    }
};
