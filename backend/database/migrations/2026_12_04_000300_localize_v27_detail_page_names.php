<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /** @var array<string, array{string, string}> */
    private const PAGES = [
        'login' => ['Login', '登录'],
        'workspace' => ['Workspace', '工作台'],
        'forbidden' => ['Forbidden', '无权访问'],
        'not-found' => ['Not Found', '页面不存在'],
        'employee-detail' => ['Employee Detail', '员工档案详情'],
        'hr-movements-by-id' => ['Hr Movements By Id', '异动审批详情'],
        'hr-contracts-by-id' => ['Hr Contracts By Id', '合同台账详情'],
        'payroll-run-detail' => ['Payroll Run Detail', '薪资批次详情'],
        'performance-cycle-detail' => ['Performance Cycle Detail', '绩效周期详情'],
        'recruitment-candidates-by-id' => ['Recruitment Candidates By Id', '候选人详情'],
        'workflow-case-detail' => ['Workflow Case Detail', '审批事项详情'],
    ];

    public function up(): void
    {
        foreach (self::PAGES as $code => [$oldDefault, $name]) {
            DB::transaction(function () use ($code, $oldDefault, $name): void {
                $page = DB::table('iam_pages')->where('page_code', $code)->lockForUpdate()->first();

                if ($page !== null && $page->page_code === $code && in_array($page->name_zh, [$oldDefault, $code], true)) {
                    DB::table('iam_pages')->where('id', $page->id)->update(['name_zh' => $name]);
                }
            });
        }
    }
};
