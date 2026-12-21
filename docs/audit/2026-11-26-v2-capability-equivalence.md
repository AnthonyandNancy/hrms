# FactoryHR V2.1 能力等价表

- 生成命令：`node scripts/generate_route_disposition.mjs`
- 来源：`frontend/src/router/registry.ts` 的页面能力域与 `HRMS-V1.1实施书.md` 的 133 个 03A 页面/能力点。
- 等价口径：V1.1 的每个业务能力点都保留一个 keep/action/view/flow 去向；合并只改变入口形态，不删除能力、API、权限或测试要求。
- 统计口径：业务能力点按注册表 `layer: business` 的 {business} 条计数；平台与基础页面同样列出，但不计入 V1.1 业务能力点。
- 废弃规则：本表没有用户签认废弃项，因此 `deprecate` 为 0。

| # | V1.1 能力点（旧页面码） | 路径 | 层 | 能力码（保持） | 处置 | 目标页面码 | Owner | 证据 |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `login` | `/login` | base | `public` | keep | `login` | Platform | 基础登录页保留，作为账号密码单步登录入口。 |
| 2 | `workspace` | `/workspace` | base | `iam.session.manage` | keep | `workspace` | Platform | 我的工作台保留，汇总当前用户有权进入的待办与入口。 |
| 3 | `forbidden` | `/forbidden` | base | `public` | keep | `forbidden` | Platform | 无权限基础页保留，用于统一 403 状态。 |
| 4 | `not-found` | `/not-found` | base | `public` | keep | `not-found` | Platform | 页面不存在基础页保留，用于统一 404 状态。 |
| 5 | `dashboard` | `/dashboard` | business | `reporting.dashboard.read` | keep | `dashboard` | Reporting | 首页看板保留为 V2.1 登录后的默认工作台。 |
| 6 | `reports` | `/reports` | business | `reporting.export` | keep | `reports` | Reporting | 报表目录保留为报表中心主工作台。 |
| 7 | `hr-employees` | `/hr/employees` | business | `people.employee.read` | keep | `employees` | People | 员工列表收敛为 employees 主工作台，承载查询、新建入口与行操作。 |
| 8 | `employee-detail` | `/hr/employees/:id` | business | `people.employee.read` | keep | `employee-detail` | People | 员工档案详情保留为 employee-detail 深链接；brief 中旧码 hr-employees-by-id 已收敛为当前注册表码。 |
| 9 | `hr-departments` | `/hr/departments` | business | `org.unit.read` | keep | `departments` | Organization | 组织架构树收敛为 departments 主工作台。 |
| 10 | `hr-positions` | `/hr/positions` | business | `org.position.read` | keep | `positions` | Organization | 岗位目录收敛为 positions 主工作台。 |
| 11 | `hr-movements` | `/hr/movements` | business | `lifecycle.case.read` | keep | `movements` | Lifecycle | 异动列表收敛为 movements 主工作台。 |
| 12 | `hr-movements-by-id` | `/hr/movements/:id` | business | `lifecycle.case.read` | keep | `movement-detail` | Lifecycle | 异动审批详情保留为 movement-detail 深链接，承载审批轨迹与操作。 |
| 13 | `hr-contracts` | `/hr/contracts` | business | `people.contract.read` | keep | `contracts` | Contracts | 合同台账收敛为 contracts 主工作台。 |
| 14 | `hr-contracts-by-id` | `/hr/contracts/:id` | business | `people.contract.read` | keep | `contract-detail` | Contracts | 合同详情保留为 contract-detail 深链接，承载版本与附件。 |
| 15 | `attendance` | `/attendance` | business | `time.attendance.read` | keep | `attendance` | Attendance | 我的打卡收敛为 attendance 主工作台。 |
| 16 | `leave` | `/leave` | business | `time.leave.read` | keep | `leave` | Leave | 请假申请收敛为 leave 主工作台。 |
| 17 | `overtime` | `/overtime` | business | `time.overtime.read` | keep | `overtime` | Overtime | 加班申请收敛为 overtime 主工作台。 |
| 18 | `travel` | `/travel` | business | `time.travel.read` | keep | `travel` | Travel | 出差申请收敛为 travel 主工作台。 |
| 19 | `payroll` | `/payroll` | business | `payroll.run.read` | keep | `payroll` | Payroll | 薪资概览收敛为 payroll 主工作台。 |
| 20 | `payroll-run-detail` | `/payroll/runs/:id` | business | `payroll.run.read` | keep | `payroll-run-detail` | Payroll | 工资批次详情保留为 payroll 深链接，menu: null，由批次列表进入。 |
| 21 | `performance` | `/performance` | business | `performance.cycle.read` | keep | `performance` | Performance | 绩效周期收敛为 performance 主工作台。 |
| 22 | `performance-cycle-detail` | `/performance/cycles/:id` | business | `performance.cycle.read` | keep | `performance-cycle-detail` | Performance | 绩效周期详情保留为审批与结果查看的独立工作区。 |
| 23 | `recruitment-requests` | `/recruitment/requests` | business | `recruitment.requisition.read` | keep | `recruitment-requests` | Recruitment | 招聘需求列表收敛为 recruitment-requests 主工作台。 |
| 24 | `recruitment-candidates` | `/recruitment/candidates` | business | `recruitment.candidate.read` | keep | `recruitment-candidates` | Recruitment | 候选人列表收敛为 recruitment-candidates 主工作台。 |
| 25 | `recruitment-candidates-by-id` | `/recruitment/candidates/:id` | business | `recruitment.candidate.read` | keep | `recruitment-candidate-detail` | Recruitment | 候选人档案保留为 recruitment-candidate-detail 深链接。 |
| 26 | `training` | `/training` | business | `training.program.read` | keep | `training` | Training | 培训计划收敛为 training 主工作台。 |
| 27 | `notices` | `/notices` | business | `engagement.notice.read` | keep | `notices` | Engagement | 公告列表收敛为 notices 主工作台。 |
| 28 | `account` | `/account` | platform | `iam.session.manage` | keep | `account` | Platform | 我的账号平台页保留，聚合账号安全与自助入口。 |
| 29 | `system-users` | `/system/users` | platform | `iam.user.read` | keep | `system-users` | Platform | 用户管理保留为 system-users 治理工作台。 |
| 30 | `system-roles` | `/system/roles` | platform | `iam.role.read` | keep | `system-roles` | Platform | 角色管理保留为 system-roles 治理工作台。 |
| 31 | `system-pages` | `/system/pages` | platform | `iam.page.read` | keep | `system-pages` | Platform | 页面管理为 DB 发布页面/目录的唯一入口；页面停用和菜单隐藏分离。 |
| 32 | `system-permissions` | `/system/permissions` | platform | `iam.permission.read` | keep | `system-permissions` | Platform | 权限管理为独立入口；能力身份只读，中文元数据、生命周期和页面关系由服务端校验。 |
| 33 | `workflow` | `/workflow` | platform | `workflow.case.read` | keep | `workflow` | Platform | 审批流程中心保留为 workflow 治理与待办工作台。 |
| 34 | `workflow-case-detail` | `/workflow/cases/:id` | platform | `workflow.case.read` | keep | `workflow-case-detail` | Platform | 审批案例详情保留为 workflow 深链接，menu: null，由案例列表进入。 |
| 35 | `benefits` | `/benefits` | platform | `benefit.read` | keep | `benefits` | Platform | 社保公积金与福利保留为 benefits 治理工作台。 |
| 36 | `system-settings` | `/system/settings` | platform | `system.settings.manage` | keep | `system-settings` | Platform | 字典、参数与文件保留为 system-settings 治理工作台。 |
| 37 | `notifications` | `/notifications` | platform | `notification.read` | keep | `notifications` | Platform | 消息与通知中心保留为 notifications 个人与投递工作台。 |
| 38 | `system-audit` | `/system/audit` | platform | `iam.audit.read` | keep | `system-audit` | Platform | 日志审计与运维保留为 system-audit 治理工作台。 |

## 完整性断言

- V1.1 业务能力点：23
- 已映射到 keep/action/view/flow：23
- 用户签认废弃：0
- 未映射：0

## 判定

- 23 个业务能力点全部有目标页面码与处置，无未映射项。
- 用户签认废弃为 0；本表不依赖任何未签认废弃。
- 平台 11 条与基础 4 条也全部有处置，注册表总计 38 条。
