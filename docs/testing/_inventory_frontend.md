# FactoryHR 前端全量静态盘点（路由、页面、操作、字段、权限门控与测试）

> 盘点时间：2026-12-07 12:30–12:50 +08:00。  
> 仓库：`D:/code/ai/factoryHR`；范围：`frontend/src`、`frontend/tests`、`frontend/playwright*.ts`、`frontend/vitest.config.ts`。  
> 约束：只读静态分析；除本文之外没有修改业务代码、路由、测试或生成文件。源码行号以当前工作树为准。

## 0. 结论摘要

| 指标 | 数量 | 口径 |
|---|---:|---|
| Vue SFC | **219** | `frontend/src/**/*.vue`，全部通过 Vue SFC AST 解析，0 parse error |
| Vue 分类 | **48 页面 + 127 模块组件 + 1 模块工作台 + 18 shared/ui + 19 根共享组件 + 5 views/layouts + 1 App** | 与 219 个 SFC 总数核对 |
| TypeScript 文件 | **78** | `frontend/src/**/*.ts` |
| 前端源码文件合计 | **297** | 219 Vue + 78 TS；约 128,366 行（含样式） |
| 路由记录 | **42** | `/login` 1 + AppShell 父路由 1 + home 1 + 36 个 shell 页面 + system UI 子路由 1 + `/not-found` 1 + catch-all 1 |
| 可访问页面路由模板 | **39** | 38 个 PAGE_REGISTRY 页面 + 1 个 `/system/pages/:pageCode/permissions` 子页 |
| PAGE_REGISTRY 页面 | **38** | 4 base + 23 business + 11 platform；7 detail；27 个菜单页 |
| 顶层菜单目录 | **16** | 17 个 registry menu.group 归并为 16 个侧栏目录（部门/岗位合并到“组织与岗位”） |
| 38 registry 页面静态依赖并集 | **173** | 4 base views + 169 module Vue；含包装器/实现/子组件；不含 shared UI、动态 import、system UI 子路由 |
| 静态操作节点 | **789** | 219 个 SFC 中按钮/链接/下拉项/动作 checkbox/switch 的模板定义数，不是运行时实例数 |
| 静态字段控件 | **619** | 输入/选择/日期/上传/自定义对象选择器模板定义数；见分类 |
| 页面可达操作节点 | **761** | 38 页面模块依赖图中排除动作 checkbox/switch 后的按钮、链接、下拉项；复合 system 页有重复条件面板 |
| 按钮/无事件按钮 | **735 / 14** | 732 个 `el-button` + 3 个原生 `button`；14 个无 `@click`，其中 13 个为 submit/dropdown/upload 结构触发，1 个真死入口 |
| 页面可达字段节点（页面图求和） | **658** | 含 system-pages/system-permissions 复合面板重复；无重复的全库静态字段为 619 |
| PageAction 清单 | **207** | 31 个 page code；207 个唯一 key；202 个唯一 API |
| UI business permission | **124 条 / 26 key** | 25 个 page_code；`uiBusinessPermissions.ts` 124 行、source hash 一致 |
| E2E | **29 spec / 89 test + 1 auth setup** | 2 个 mock-mode spec（11 tests）+ 27 个 real spec（78 tests） |
| 业务标签页标签 | **112** | 工作区/详情/抽屉的静态 tab 标签；另有 7 个异动类型筛选 tab、2 个异动视图切换、2 个候选人视图切换 |
| 单元测试 | **142 spec / 1,044 test 声明** | Vitest；不在本次执行，只做静态覆盖点盘点 |

操作节点 tag 分布：`el-button`=732、`a`=17、`RouterLink`=14、`el-dropdown-item`=7、`router-link`=5、`el-checkbox`=9、`el-switch`=2、`button`=3。

字段类型分布：`el-date-picker`=33、`el-input`=284、`el-select`=122、`BusinessDatePicker`=56、`el-checkbox`=41、`EmployeePicker`=24、`ContractPicker`=1、`SalarySchemePicker`=1、`el-radio-group`=1、`DepartmentPicker`=13、`el-input-number`=13、`PositionPicker`=3、`el-upload`=2、`el-switch`=5、`CasePicker`=1、`PayrollRunPicker`=1、`el-checkbox-group`=1、`el-time-picker`=4、`AttendanceDateTimePicker`=11、`BusinessTimePicker`=2。字段分类：`行内/其他`=44、`搜索/筛选`=88、`表单`=465、`表格内`=22。

计数口径：
1. “操作节点”按模板源码中的静态元素定义统计；同一个子组件被两个页面复用时会在两个页面中重复出现，运行时行内重复按钮不重复计数。
2. 动态配置表单（如员工子档案、绩效目标、角色范围/字段策略）按配置项定义，不是每个数组项的模板节点；模板节点 count 会低估运行时字段数。
3. “页面可达”仅沿页面组件的本模块 `.vue` import 递归，共享 UI 组件（SearchPanel/FormDialog 等）的基础按钮单列在 §3.4，不重复算进每页。

## 1. 路由与页面总表

### 1.1 路由记录对账

| 路由/记录 | 数量 | 说明 |
|---|---:|---|
| PAGE_REGISTRY 页面 | 38 | `router/registry.ts:82-168`；`routeRegistry.spec.ts` 也断言 38 |
| 菜单页 | 27 | 详情页 7 + base 4 无菜单；其余 27 个 workspace/governance 有菜单 |
| 动态详情页 | 7 | `:id` 统一加 `(\d+)` 数字约束（`router/index.ts:28-32`） |
| shell 内页面 | 36 | 27 菜单页 + 7 detail + `/workspace` + `/forbidden` |
| 额外子路由 | 1 | `/system/pages/:pageCode/permissions`，`SystemPageUiPermissionsView.vue` |
| 实际 router 页面模板 | 39 | 38 registry + 1 子路由 |
| 路由记录合计（含嵌套） | 42 | login、`/` 父布局、home、36 shell 页面、1 子路由、not-found、catch-all |

> catch-all 将未知 URL 重定向到 `/not-found`（`router/index.ts:87-91`）；home 重定向到 `session.landingPath`；已认证访问 `/login` 也回 landingPath（`router/index.ts:116-121`）。

### 1.2 38 个 PAGE_REGISTRY 页面 + UI 权限子路由

| # | Page code | 路由 | 类型 | 路由标题（浏览器 title） | 实际 H1 | View 源码（entry → implementation） | 权限标识 | 菜单 |
|---:|---|---|---|---|---|---|---|---|
| 1 | `login` | `/login` | base | 登录 | 让每一项人事决定都解释得清楚（品牌 H1）；登录表单标题“欢迎回来” | `views/LoginView.vue` | route:public<br>UI:—<br>PageAction:0 | hidden |
| 2 | `workspace` | `/workspace` | base | 工作台 | 管理工作台 | `views/WorkspaceView.vue` | route:iam.session.manage<br>UI:—<br>PageAction:0 | hidden |
| 3 | `forbidden` | `/forbidden` | base | 无权访问 | 你没有访问此页面的权限 | `views/ForbiddenView.vue` | route:public<br>UI:—<br>PageAction:0 | hidden |
| 4 | `not-found` | `/not-found` | base | 页面不存在 | 页面不存在 | `views/NotFoundView.vue` | route:public<br>UI:—<br>PageAction:0 | hidden |
| 5 | `dashboard` | `/dashboard` | workspace | 首页看板 | 人力仪表盘 | `modules/reporting/pages/DashboardPage.vue` | route:reporting.dashboard.read<br>UI:—<br>PageAction:0 | 仪表盘/首页看板 #1 |
| 6 | `reports` | `/reports` | workspace | 报表目录 | 报表与导出 | `modules/reporting/pages/ReportsPage.vue` | route:reporting.export<br>requiredRead:reporting.report.read（未被消费）<br>UI:reporting.report(2 ops)<br>PageAction:2 | 报表中心/报表目录 #7 |
| 7 | `notices` | `/notices` | workspace | 公告列表 | 公告工作台 | `modules/reporting/pages/NoticesPage.vue` | route:engagement.notice.read<br>UI:platform.notice(6 ops)<br>PageAction:15 | 公告通知/公告列表 #134 |
| 8 | `hr-employees` | `/hr/employees` | workspace | 员工列表 | 员工列表 | `modules/people/pages/EmployeeListPage.vue → modules/people/employees/pages/EmployeeListPage.vue` | route:people.employee.read<br>UI:people.employee(7 ops)<br>PageAction:4 | 员工档案/员工列表 #16 |
| 9 | `employee-detail` | `/hr/employees/:id` | detail | 员工档案详情 | 员工姓名 · 工号（动态） | `modules/people/pages/EmployeeDetailPage.vue → modules/people/employees/pages/EmployeeDetailPage.vue` | route:people.employee.read<br>UI:people.employee.detail(4 ops)<br>PageAction:20 | hidden |
| 10 | `hr-departments` | `/hr/departments` | workspace | 组织架构树 | 部门工作台 | `modules/people/pages/DepartmentTreePage.vue → modules/people/departments/pages/DepartmentWorkspacePage.vue` | route:org.unit.read<br>UI:people.department(5 ops)<br>PageAction:4 | 部门管理/组织架构树 #27 |
| 11 | `hr-positions` | `/hr/positions` | workspace | 岗位目录 | 岗位工作台 | `modules/people/pages/PositionCatalogPage.vue → modules/people/positions/pages/PositionWorkspacePage.vue` | route:org.position.read<br>UI:people.position(5 ops)<br>PageAction:4 | 岗位管理/岗位目录 #33 |
| 12 | `hr-movements` | `/hr/movements` | workspace | 异动列表 | 员工异动工作台 | `modules/people/pages/MovementListPage.vue → modules/people/lifecycle/pages/MovementWorkspacePage.vue` | route:lifecycle.case.read<br>UI:people.movement(4 ops)<br>PageAction:7 | 员工档案/异动列表 #39 |
| 13 | `hr-movements-by-id` | `/hr/movements/:id` | detail | 异动审批详情 | 异动类型详情 + 案例编号（动态） | `modules/people/pages/MovementDetailPage.vue → modules/people/lifecycle/pages/MovementDetailPage.vue` | route:lifecycle.case.read<br>UI:—<br>PageAction:0 | hidden |
| 14 | `hr-contracts` | `/hr/contracts` | workspace | 合同台账 | 劳动合同 | `modules/people/pages/ContractLedgerPage.vue → modules/people/contracts/pages/ContractWorkspacePage.vue` | route:people.contract.read<br>UI:people.contract(6 ops)<br>PageAction:3 | 劳动合同/合同台账 #48 |
| 15 | `hr-contracts-by-id` | `/hr/contracts/:id` | detail | 合同台账详情 | 合同编号（动态；空态“劳动合同详情”） | `modules/people/pages/ContractDetailPage.vue → modules/people/contracts/pages/ContractDetailPage.vue` | route:people.contract.read<br>UI:people.contract.detail(2 ops)<br>PageAction:3 | hidden |
| 16 | `attendance` | `/attendance` | workspace | 员工考勤 | 考勤工作台 | `modules/time/attendance/pages/AttendanceWorkspacePage.vue` | route:time.attendance.read<br>UI:time.attendance(6 ops)<br>PageAction:9 | 考勤打卡/员工考勤 #55 |
| 17 | `leave` | `/leave` | workspace | 请假管理 | 请假与假期余额 | `modules/time/leave/pages/LeaveWorkspacePage.vue` | route:time.leave.read<br>UI:time.leave(5 ops)<br>PageAction:8 | 请假管理/请假管理 #65 |
| 18 | `overtime` | `/overtime` | workspace | 加班管理 | 加班工作台 | `modules/time/overtime/pages/OvertimeWorkspacePage.vue` | route:time.overtime.read<br>UI:time.overtime(4 ops)<br>PageAction:6 | 加班管理/加班管理 #73 |
| 19 | `travel` | `/travel` | workspace | 出差管理 | 出差工作台 | `modules/time/travel/pages/TravelWorkspacePage.vue` | route:time.travel.read<br>UI:time.travel(5 ops)<br>PageAction:6 | 出差管理/出差管理 #79 |
| 20 | `payroll` | `/payroll` | workspace | 薪资概览 | 薪资工作台 | `modules/payroll/pages/PayrollWorkspacePage.vue` | route:payroll.run.read<br>UI:payroll.run(5 ops)<br>PageAction:11 | 薪资管理/薪资概览 #86 |
| 21 | `payroll-run-detail` | `/payroll/runs/:id` | detail | 薪资批次详情 | 期间工资批次（动态；空态“工资批次详情”） | `modules/payroll/pages/PayrollRunDetailPage.vue` | route:payroll.run.read<br>UI:payroll.run.detail(3 ops)<br>PageAction:12 | hidden |
| 22 | `performance` | `/performance` | workspace | 绩效周期 | 绩效考核工作台 | `modules/talent/performance/pages/PerformanceWorkspacePage.vue` | route:performance.cycle.read<br>UI:talent.performance(5 ops)<br>PageAction:5 | 绩效考核/绩效周期 #98 |
| 23 | `performance-cycle-detail` | `/performance/cycles/:id` | detail | 绩效周期详情 | 周期名称（动态；空态“绩效周期详情”） | `modules/talent/performance/pages/PerformanceCycleDetailPage.vue` | route:performance.cycle.read<br>UI:—<br>PageAction:3 | hidden |
| 24 | `recruitment-requests` | `/recruitment/requests` | workspace | 招聘需求列表 | 招聘需求 | `modules/talent/pages/RequisitionListPage.vue → modules/talent/recruiting/pages/RequisitionWorkspacePage.vue` | route:recruitment.requisition.read<br>UI:—<br>PageAction:4 | 招聘需求/招聘需求列表 #108 |
| 25 | `recruitment-candidates` | `/recruitment/candidates` | workspace | 候选人列表 | 候选人管道 | `modules/talent/pages/CandidateListPage.vue → modules/talent/recruiting/pages/CandidateWorkspacePage.vue` | route:recruitment.candidate.read<br>UI:talent.recruitment(4 ops)<br>PageAction:7 | 候选人/候选人列表 #115 |
| 26 | `recruitment-candidates-by-id` | `/recruitment/candidates/:id` | detail | 候选人详情 | 候选人档案 | `modules/talent/pages/CandidateDetailPage.vue → modules/talent/recruiting/pages/CandidateDetailPage.vue` | route:recruitment.candidate.read<br>UI:—<br>PageAction:3 | hidden |
| 27 | `training` | `/training` | workspace | 培训计划 | 培训工作台 | `modules/talent/training/pages/TrainingWorkspacePage.vue` | route:training.program.read<br>UI:talent.training(5 ops)<br>PageAction:15 | 培训管理/培训计划 #125 |
| 28 | `account` | `/account` | governance | 登录与账号安全 | 登录与账号安全 | `modules/platform/pages/AccountSecurityPage.vue` | route:iam.session.manage<br>UI:—<br>PageAction:6 | 系统管理/登录与账号安全 #101 |
| 29 | `system-users` | `/system/users` | governance | 用户管理 | 用户与角色 | `modules/platform/pages/SystemUsersPage.vue` | route:iam.user.read<br>UI:platform.system-users(8 ops)<br>PageAction:7 | 系统管理/用户管理 #102 |
| 30 | `system-roles` | `/system/roles` | governance | 角色管理 | 角色工作台 | `modules/platform/pages/SystemRolesPage.vue` | route:iam.role.read<br>UI:platform.system-roles(7 ops)<br>PageAction:8 | 系统管理/角色管理 #103 |
| 31 | `system-pages` | `/system/pages` | governance | 页面管理 | 页面与权限 | `modules/platform/pages/SystemPagePermissionWorkspace.vue` | route:iam.page.read<br>UI:platform.system-pages(5 ops)<br>UI:platform.page-ui-permissions(4 ops)<br>PageAction:8 | 系统管理/页面管理 #104 |
| 32 | `system-permissions` | `/system/permissions` | governance | 权限管理 | 页面与权限 | `modules/platform/pages/SystemPermissionWorkspaceEntry.vue` | route:iam.permission.read<br>UI:platform.system-permissions(6 ops)<br>PageAction:6 | 系统管理/权限管理 #105 |
| 33 | `workflow` | `/workflow` | governance | 审批流程中心 | 审批流程中心 | `modules/platform/pages/WorkflowCenterPage.vue` | route:workflow.case.read<br>UI:platform.workflow(5 ops)<br>PageAction:4 | 系统管理/审批流程中心 #108 |
| 34 | `workflow-case-detail` | `/workflow/cases/:id` | detail | 审批事项详情 | 审批案例详情 | `modules/platform/workflow/pages/WorkflowCaseDetailPage.vue` | route:workflow.case.read<br>UI:—<br>PageAction:0 | hidden |
| 35 | `benefits` | `/benefits` | governance | 社保公积金与福利 | 社保公积金与福利 | `modules/platform/pages/BenefitsPage.vue` | route:benefit.read<br>UI:benefits.plan(4 ops)<br>PageAction:5 | 系统管理/社保公积金与福利 #110 |
| 36 | `system-settings` | `/system/settings` | governance | 公司设置 | 公司设置 | `modules/platform/pages/SystemSettingsPage.vue` | route:system.settings.manage<br>requiredRead:platform.settings.read（未被消费）<br>UI:—<br>PageAction:5 | 系统管理/公司设置 #112 |
| 37 | `notifications` | `/notifications` | governance | 消息与通知中心 | 消息与通知中心 | `modules/platform/pages/NotificationsPage.vue` | route:notification.read<br>UI:—<br>PageAction:2 | 系统管理/消息与通知中心 #113 |
| 38 | `system-audit` | `/system/audit` | governance | 日志审计与运维 | 日志审计与运维 | `modules/platform/pages/SystemAuditPage.vue` | route:iam.audit.read<br>UI:platform.audit(2 ops)<br>PageAction:5 | 系统管理/日志审计与运维 #114 |
| 39 | `system-pages`（子路由复用 pageCode） | `/system/pages/:pageCode/permissions` | child | 页面业务权限 | 页面业务权限 · pageCode（动态） | `modules/platform/pages/SystemPageUiPermissionsView.vue` | route:system-pages<br>UI:platform.page-ui-permissions(4 ops) | hidden child |

### 1.3 路由可达性、组件映射与菜单事实

- `pageComponents.ts` 的 38 个 registry key 均有成熟 loader；`page-component audit` 结果 `total=38, moduleMapped=34, baseMapped=4, matureViews=38, fallbackViews=0`。
- 11 个 people/talent 页面是 thin wrapper：wrapper 不承载业务 UI，实际实现见上表箭头右侧。
- 共享 `ResourcePage.vue` 是兜底组件，当前 38 个页面均为成熟实现，没有页面走 fallback。  
- 上述 173 个静态依赖并集之外，实际路由还会加载：异步的 `EmployeeImportDrawer.vue`、UI 权限子路由 `SystemPageUiPermissionsView.vue`、`PageUiPermissionItemDialog.vue`，以及各页共享 primitive。
- 路由守卫在 `pageAccessGuard` 中校验：登录态 → 页面 grant（`uiCanPage`）→ 子路由 UI permission → capability fallback（后者在存在 pageCode 时实际不可达，见 §5 风险 R-03）。

## 2. 逐页操作入口、字段与源码位置

> 每页“页面操作”来自模块依赖图的模板 AST；“标签页/视图”来自常量或显式导航；“页面动作清单”来自 `generated/pageActions.ts`。共享 `SearchPanel` 的“查询/重置”、`FormDialog/FormDrawer` 的默认底部“取消/确认”、`DataTable` 分页/表头排序属于共享原始件，不逐页重复枚举，另见 §3.4。

### 2.1 基础页面

#### 2.1.1 /login — 登录

- **Page code / kind**：`login` / `base`
- **View**：`views/LoginView.vue`
- **标题**：路由 meta（浏览器 title）=「登录」；实际 H1=「让每一项人事决定都解释得清楚（品牌 H1）；登录表单标题“欢迎回来”」
- **权限**：路由页面 capability=`public`；UI business permission=—；PageAction=0 个；菜单=hidden
- **标签页/视图**：无页面标签页；密码登录 ⇄ MFA 第二步在同一路由内切换

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L190 登录（native-type=submit）<br>L237 验证并进入工作台（native-type=submit）<br>L246 返回重新输入账号（@click=backToPassword）<br>L267 重新登录（@click=expiredVisible = false） | `views/LoginView.vue` |
| 行内/其他字段 | L158 登录账号或邮箱 {form.username}<br>L175 请输入密码 {form.password}<br>L222 000000 {totpCode} | `views/LoginView.vue` |
| 页面动作清单 | — | `generated/pageActions.ts` |
| 风险/备注 | Mock 固定口令只存在于 mock 适配器；生产构建强制 HTTP。登录页无实际“忘记密码”入口，只有联系 IT 文案。 | 见备注内行号 |

#### 2.1.2 /workspace — 工作台

- **Page code / kind**：`workspace` / `base`
- **View**：`views/WorkspaceView.vue`
- **标题**：路由 meta（浏览器 title）=「工作台」；实际 H1=「管理工作台」
- **权限**：路由页面 capability=`iam.session.manage`；UI business permission=—；PageAction=0 个；菜单=hidden
- **标签页/视图**：无；当前账号 / 管理入口 / 待办 / 公告 4 个区块

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L175 刷新（@click=load \| :disabled=loading）<br>L234 {shortcut.label} {shortcut.path}（@click=go(shortcut.path)） | `views/WorkspaceView.vue` |
| 页面操作 | L74 重试待办（@click=emit('retry')）<br>L90 {task.title ?? '未命名审批任务'} {task.caseNo ?? `案例 #${task.caseId}`} 截止时间： {dueLabel(task.dueAt)} {slaLabel(task.slaState)} …（to=casePath(task.caseId)） | `modules/platform/workbench/MyTasks.vue` |
| 字段 | 无页面级输入字段 | — |
| 页面动作清单 | — | `generated/pageActions.ts` |
| 风险/备注 | 快捷入口来自服务端 shortcut.path，本页不校验其 capability；依赖路由守卫与接口二次授权。 | 见备注内行号 |

#### 2.1.3 /forbidden — 无权访问

- **Page code / kind**：`forbidden` / `base`
- **View**：`views/ForbiddenView.vue`
- **标题**：路由 meta（浏览器 title）=「无权访问」；实际 H1=「你没有访问此页面的权限」
- **权限**：路由页面 capability=`public`；UI business permission=—；PageAction=0 个；菜单=hidden
- **标签页/视图**：无

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L32 返回首页（@click=router.push('/')）<br>L33 返回上一页（@click=router.back()） | `views/ForbiddenView.vue` |
| 字段 | 无页面级输入字段 | — |
| 页面动作清单 | — | `generated/pageActions.ts` |
| 风险/备注 | “返回首页”指向 `/`；无任何页面授权时 landingPath 仍是 `/forbidden`，可能原地循环（ForbiddenView.vue:32、session.ts:61）。 | 见备注内行号 |

#### 2.1.4 /not-found — 页面不存在

- **Page code / kind**：`not-found` / `base`
- **View**：`views/NotFoundView.vue`
- **标题**：路由 meta（浏览器 title）=「页面不存在」；实际 H1=「页面不存在」
- **权限**：路由页面 capability=`public`；UI business permission=—；PageAction=0 个；菜单=hidden
- **标签页/视图**：无

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L13 返回首页（@click=router.push('/')） | `views/NotFoundView.vue` |
| 字段 | 无页面级输入字段 | — |
| 页面动作清单 | — | `generated/pageActions.ts` |
| 风险/备注 | “返回首页”依赖 landingPath；无页面授权时落到 `/forbidden`。 | 见备注内行号 |

### 2.2 报表与公告

#### 2.2.1 /dashboard — 首页看板

- **Page code / kind**：`dashboard` / `workspace`
- **View**：`modules/reporting/pages/DashboardPage.vue`
- **标题**：路由 meta（浏览器 title）=「首页看板」；实际 H1=「人力仪表盘」
- **权限**：路由页面 capability=`reporting.dashboard.read`；UI business permission=—；PageAction=0 个；菜单=仪表盘/首页看板 #1
- **标签页/视图**：无业务 tab；5 个页内锚点：部门人数/员工构成/近期动态/工作提醒/招聘进展（DashboardPage.vue:213-218）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L188 刷新快照（@click=load \| :disabled=loading）<br>L214 部门人数（href=#dashboard-departments）<br>L215 员工构成（href=#dashboard-workforce）<br>L216 近期动态（href=#dashboard-changes）<br>L217 工作提醒（href=#dashboard-tasks）<br>L218 招聘进展（href=#dashboard-recruitment） | `modules/reporting/pages/DashboardPage.vue` |
| 页面操作 | L74 {drillLabel}（@click=emit('drill', metric)） | `modules/reporting/components/MetricCard.vue` |
| 页面操作 | L133 公告中心（to=/notices）<br>L171 流程中心（to=/workflow）<br>L232 进入薪资核算（to=/payroll） | `modules/reporting/components/DashboardSections.vue` |
| 搜索/筛选字段 | L204 业务日期 {searchDraft.asOf} | `modules/reporting/pages/DashboardPage.vue` |
| 页面动作清单 | — | `generated/pageActions.ts` |
| 风险/备注 | 指标下钻只对 6 个已知外链做 capability 判断，其余 `metric.drilldown.route` 原样透传（DashboardPage.vue:100-110），未知路由会 404；公告/流程/薪资链接未按 capability 隐藏。 | 见备注内行号 |

#### 2.2.2 /reports — 报表目录

- **Page code / kind**：`reports` / `workspace`
- **View**：`modules/reporting/pages/ReportsPage.vue`
- **标题**：路由 meta（浏览器 title）=「报表目录」；实际 H1=「报表与导出」
- **权限**：路由页面 capability=`reporting.export`；UI business permission=`reporting.report`；PageAction=2 个；菜单=报表中心/报表目录 #7
- **标签页/视图**：无 tab；左侧报表目录（按域分组）+ 运行参数区 + 结果区 + 导出区

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L192 刷新目录（@click=load \| :disabled=loading） | `modules/reporting/pages/ReportsPage.vue` |
| 页面操作 | L171 创建导出任务（@click=submit \| :disabled=submitting \|\| exportableFields.length === 0）<br>L194 下载 CSV（短效签名）（href=downloadHref \| v-if=downloadHref） | `modules/reporting/components/ExportPanel.vue` |
| 页面操作 | L65 {definition.name} {definition.description}（@click=select(definition.code) \| native-type=button） | `modules/reporting/components/ReportCatalog.vue` |
| 表单字段 | L145 导出目的 {purpose} | `modules/reporting/components/ExportPanel.vue` |
| 行内/其他字段 | L153 未标注 {selectedFields}<br>L154 未标注 | `modules/reporting/components/ExportPanel.vue` |
| 搜索/筛选字段 | L115 业务日期 {draft.asOf}<br>L124 未标注 {orgUnitOf(filter.key)}<br>L132 全部 {draft.filters[filter.key] ?? ''}<br>L144 未标注 {draft.filters[filter.key] ?? ''} | `modules/reporting/components/ReportRunner.vue` |
| 页面动作清单 | reportingExportsStore（创建报表导出；reporting.export；POST /v1/reporting/exports）<br>reportingRun（运行报表；reporting.report.read；POST /v1/reporting/run） | `generated/pageActions.ts` |
| 风险/备注 | 路由 capability 是 `reporting.export`，页面内读取判断是 `reporting.report.read`；两套权限名称需同时满足。页面只消费 `?report=`，`?type=RECRUITMENT_FUNNEL` 被忽略（ReportsPage.vue:53,122）。 | 见备注内行号 |

#### 2.2.3 /notices — 公告列表

- **Page code / kind**：`notices` / `workspace`
- **View**：`modules/reporting/pages/NoticesPage.vue`
- **标题**：路由 meta（浏览器 title）=「公告列表」；实际 H1=「公告工作台」
- **权限**：路由页面 capability=`engagement.notice.read`；UI business permission=`platform.notice`；PageAction=15 个；菜单=公告通知/公告列表 #134
- **标签页/视图**：5 个详情页签：公告内容/审批/受众/阅读记录/模板（NoticeDetailDrawer.vue:132-138）；列表页无路由 tab

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L623 新建公告草稿（@click=openComposer(null)）<br>L625 模板设置（@click=openTemplatesView）<br>L630 新建公告草稿（@click=openComposer(null)）<br>L715 {row.title}（@click=openDetail(row as unknown as Notice)）<br>L744 详情（@click=openDetail(row as unknown as Notice)）<br>L749 编辑草稿（@click=editNotice(row as unknown as Notice)）<br>L755 提交审批（@click=submitApproval(row as unknown as Notice)）<br>L761 发布（@click=publishApproved(row as unknown as Notice)）<br>L773 撤回（@click=retract(row as unknown as Notice)）<br>L785 创建下一版（@click=openComposer(row as unknown as Notice)）<br>L797 归档（@click=requestArchive(row as unknown as Notice)）<br>L808 恢复归档（@click=restoreArchived(row as unknown as Notice)）<br>L819 从回收站恢复（@click=restoreTrash(row as unknown as Notice)）<br>L830 移入回收站（@click=requestTrash(row as unknown as Notice)）<br>L842 确认已读（@click=acknowledge(row as unknown as Notice)）<br>L895 关闭（@click=closeDetail）<br>L940 取消（@click=archiveDialogNotice = null \| :disabled=dialogSaving）<br>L941 确认归档（@click=confirmArchive）<br>L965 取消（@click=trashDialogNotice = null \| :disabled=dialogSaving）<br>L966 移入回收站（@click=confirmTrash） | `modules/reporting/pages/NoticesPage.vue` |
| 页面操作 | L444 {previewingAudience ? '正在解析…' : audienceCount === null ? '读取实时人数' : `${audienceCount} 个可登录接收人`}（@click=refreshAudiencePreview \| :disabled=!canPreview \|\| previewingAudience）<br>L473 取消（@click=close \| :disabled=busy）<br>L480 保存草稿（@click=saveDraft \| :disabled=busy）<br>L496 提交审批（@click=submitForApproval \| :disabled=busy）<br>L506 发布公告（@click=publishApproved \| :disabled=busy）<br>L516 创建下一版草稿（@click=createRevision \| :disabled=busy） | `modules/reporting/components/NoticeComposer.vue` |
| 页面操作 | L414 关闭（@click=emit('closed')）<br>L424 {tab.label}（@click=setTab(tab.key)）<br>L469 确认已读（@click=acknowledge）<br>L527 查看审批案例（href=`/workflow/cases/${notice.approvalCaseId}` \| v-if=notice.approvalCaseId）<br>L541 编辑草稿（@click=actionEdit(notice)）<br>L550 提交审批（@click=actionDetail(notice)）<br>L564 同意（@click=actionDecision(notice, 'APPROVE')）<br>L572 驳回（@click=actionDecision(notice, 'REJECT')）<br>L587 发布公告（@click=actionPublish(notice)）<br>L601 撤回公告（@click=actionRetract(notice)）<br>L616 创建下一版草稿（@click=actionCreateRevision(notice)）<br>L630 归档（@click=actionArchive(notice)）<br>L645 恢复（@click=actionRestore(notice)）<br>L660 移入回收站（@click=actionTrash(notice)）<br>L675 从回收站恢复（@click=actionRestoreTrash(notice)）<br>L721 催阅未读受众（@click=sendReminder）<br>L732 导出阅读明细（@click=exportReads）<br>L841 发布新版本（native-type=submit） | `modules/reporting/components/NoticeDetailDrawer.vue` |
| 搜索/筛选字段 | L645 全部公告 {searchDraft.filter}<br>L656 全部状态 {searchDraft.status}<br>L667 标题、摘要、受众或公告编号 {searchDraft.query} | `modules/reporting/pages/NoticesPage.vue` |
| 表单字段 | L956 可选：填写移入回收站的原因 {trashReason} | `modules/reporting/pages/NoticesPage.vue` |
| 表单字段 | L385 例：十一月薪酬发放安排 {form.title}<br>L389 填写员工实际看到的公告正文 {form.body}<br>L400 公告范围 {form.audience}<br>L413 请选择组织 {form.orgUnitId}<br>L424 请选择角色 {form.roleCodes}<br>L439 阅读确认 {form.requiresAck} | `modules/reporting/components/NoticeComposer.vue` |
| 表单字段 | L823 PAYROLL_REMINDER {templateCode}<br>L826 模板名称 {templateName}<br>L829 模板正文 {templateBody}<br>L838 period, amount {templateVariables} | `modules/reporting/components/NoticeDetailDrawer.vue` |
| 页面动作清单 | engagement.notice-templates.create（发布公告模板版本；engagement.notice.manage；POST /v1/engagement/notice-templates）<br>engagement.notices.archive（归档公告；engagement.notice.manage；POST /v1/engagement/notices/{notice}/archive）<br>engagement.notices.audience-preview（预览公告受众；engagement.notice.manage；POST /v1/engagement/notices/audience-preview）<br>engagement.notices.create（保存公告草稿；engagement.notice.manage；POST /v1/engagement/notices）<br>engagement.notices.create-revision（创建下一版公告草稿；engagement.notice.manage；POST /v1/engagement/notices/{notice}/revisions）<br>engagement.notices.decide（公告审批决定；engagement.notice.publish；POST /v1/engagement/notices/{notice}/decision）<br>engagement.notices.publish-approved（发布已批准公告；engagement.notice.publish；POST /v1/engagement/notices/{notice}/publish）<br>engagement.notices.remind（催阅未读受众；engagement.notice.manage；POST /v1/engagement/notices/{notice}/remind）<br>engagement.notices.restore（恢复公告；engagement.notice.manage；POST /v1/engagement/notices/{notice}/restore）<br>engagement.notices.restore-trash（从回收站恢复公告；engagement.notice.manage；POST /v1/engagement/notices/{notice}/restore-trash）<br>engagement.notices.retract（撤回公告；engagement.notice.publish；POST /v1/engagement/notices/{notice}/retract）<br>engagement.notices.submit（提交公告审批；engagement.notice.manage；POST /v1/engagement/notices/{notice}/submit）<br>engagement.notices.trash（移入回收站；engagement.notice.manage；DELETE /v1/engagement/notices/{notice}）<br>engagement.notices.update（保存公告草稿；engagement.notice.manage；PATCH /v1/engagement/notices/{notice}）<br>engagementNoticesAcknowledge（确认公告；engagement.notice.read；POST /v1/engagement/notices/{notice}/acknowledge） | `generated/pageActions.ts` |
| 风险/备注 | 15 个 PageAction 中 14 个字面出现；绝大多数行操作同时有 UI 权限 + capability。列表、详情、模板管理共用同一路由，详情 5 tab。 | 见备注内行号 |

### 2.3 员工与组织

#### 2.3.1 /hr/employees — 员工列表

- **Page code / kind**：`hr-employees` / `workspace`
- **View**：`modules/people/pages/EmployeeListPage.vue → modules/people/employees/pages/EmployeeListPage.vue`
- **标题**：路由 meta（浏览器 title）=「员工列表」；实际 H1=「员工列表」
- **权限**：路由页面 capability=`people.employee.read`；UI business permission=`people.employee`；PageAction=4 个；菜单=员工档案/员工列表 #16
- **标签页/视图**：无 tab；筛选区 + 员工表 + 新建抽屉 + 导入向导/导入历史抽屉

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L314 刷新（@click=load \| :disabled=loading）<br>L316 新建员工（@click=openCreate \| v-if=canOnboard）<br>L320 导入员工（@click=openWizard \| v-if=canImport）<br>L321 导入历史（@click=openImports \| v-if=canImport）<br>L326 导出（@click=onExport \| :disabled=loading \|\| exporting）<br>L351 查看 Case {pendingCase.case_no}（to=`/hr/movements/${pendingCase.case_id}` \| v-if=pendingCase && canReadLifecycleCase）<br>L376 返回首页（@click=router.push('/')） | `modules/people/employees/pages/EmployeeListPage.vue` |
| 页面操作 | L140 查看（href=`/hr/employees/${row.employment_id}`）<br>L141 归档（@click=emit('archive', row) \| v-if=canArchive && !isArchived(row)）<br>L151 恢复（@click=emit('restore', row) \| v-if=canRestore && isArchived(row)） | `modules/people/employees/components/EmployeeTable.vue` |
| 搜索/筛选字段 | L81 搜索员工 {local.q}<br>L91 业务日期 {local.asOf}<br>L101 按部门筛选 {local.orgUnitId}<br>L112 包含已归档 {local.includeArchived} | `modules/people/employees/components/EmployeeFilter.vue` |
| 表单字段 | L341 姓 {draft.family_name}<br>L344 名 {draft.given_name}<br>L347 邮箱 {draft.email}<br>L350 手机号 {draft.mobile}<br>L353 证件号 {draft.national_id}<br>L360 员工编号 {draft.employee_no}<br>L363 入职日期 {draft.hire_date}<br>L366 用工类型 {draft.employment_type}<br>L375 选择任职部门 {draft.org_unit_id}<br>L384 选择任职岗位 {draft.position_id}<br>L392 任职生效日 {draft.valid_from}<br>L406 薪酬状态 {draft.compensationPending}<br>L411 例如 15000.00 {draft.salaryMinorYuan}<br>L414 币种 {draft.currency}<br>L417 工作地点 {draft.work_location}<br>L420 工作安排 {draft.work_schedule}<br>L423 条款生效日 {draft.effective_from} | `modules/people/employees/components/EmployeeCreateDrawer.vue` |
| 页面动作清单 | hr.employees.contract.create（签订劳动合同；people.contract.manage；POST /v1/employments/{employmentId}/contracts）<br>hr.employees.create.employment（新建任职；people.employee.manage；POST /v1/employments）<br>people.employee.import.upload（导入员工主数据；platform.import.job.manage；POST /v1/imports/jobs）<br>people.employee.onboard（发起员工入职；people.employee.manage；POST /v1/employees/onboard） | `generated/pageActions.ts` |
| 风险/备注 | 导入/导出按钮有 ActionGate 或能力检查；4 个 PageAction key 均未在页面源码字面绑定，实际由多个 capability 组合控制。 | 见备注内行号 |

#### 2.3.2 /hr/employees/:id — 员工档案详情

- **Page code / kind**：`employee-detail` / `detail` / detailOf=`hr-employees`
- **View**：`modules/people/pages/EmployeeDetailPage.vue → modules/people/employees/pages/EmployeeDetailPage.vue`
- **标题**：路由 meta（浏览器 title）=「员工档案详情」；实际 H1=「员工姓名 · 工号（动态）」
- **权限**：路由页面 capability=`people.employee.read`；UI business permission=`people.employee.detail`；PageAction=20 个；菜单=hidden
- **标签页/视图**：8 个：基本信息/任职与异动/合同/证照与附件/教育经历/工作经历/联系方式/变更申请（EmployeeTabs.vue:22-31）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L327 返回员工列表（@click=backToList）<br>L341 返回员工列表（@click=backToList）<br>L348 返回员工列表（@click=backToList） | `modules/people/employees/pages/EmployeeDetailPage.vue` |
| 页面操作 | L169 编辑（@click=emit('edit') \| v-if=!archived && canEdit; :disabled=busy）<br>L176 发起异动（@click=emit('move') \| v-if=!archived && canMove; :disabled=busy）<br>L186 归档（@click=emit('archive') \| v-if=!archived && canArchive; :disabled=busy）<br>L196 恢复（@click=emit('restore') \| v-if=archived && canRestore; :disabled=busy） | `modules/people/employees/components/EmployeeSummary.vue` |
| 页面操作 | L356 {tab.label}（@click=selectTab(tab.key)）<br>L404 重试（@click=load(activeTab, true)） | `modules/people/employees/components/EmployeeTabs.vue` |
| 页面操作 | L520 {config.addLabel}（@click=openCreate）<br>L551 编辑（@click=openEdit(Number(row.id))）<br>L562 退役（@click=retire(Number(row.id)) \| :disabled=retiringId === Number(row.id)） | `modules/people/employees/components/EmployeeProfileSection.vue` |
| 页面操作 | L448 下载（@click=downloadById(Number(row.id)) \| :disabled=busyId === Number(row.id)）<br>L460 删除（@click=removeById(Number(row.id)) \| :disabled=busyId === Number(row.id)）<br>L477 上传附件（@click=uploadOpen = true）<br>L494 选择文件（:disabled=upload.uploading）<br>L522 取消（@click=cancel \| :disabled=confirmLoading）<br>L524 {upload.uploading ? '上传中…' : '上传'}（@click=submitUpload \| :disabled=confirmLoading） | `modules/people/employees/components/EmployeeFileList.vue` |
| 页面操作 | L441 新建变更申请（@click=openCreate）<br>L472 查看（@click=selectedId = Number(row.id)）<br>L482 提交（@click=submitRequest(rows.find((item) => item.id === Numbe… \| v-if=rows.find((item) => item.id === Number(row.id))?.status =…; :disabled=submitting）<br>L510 编辑草稿（@click=openEdit(selected) \| v-if=selected.status === 'DRAFT'）<br>L557 查看审批案例 # {selected.caseId}（to=`/workflow/cases/${selected.caseId}`） | `modules/people/employees/components/EmployeeChangeList.vue` |
| 页面操作 | L793 取消（@click=close \| :disabled=submitting !== null）<br>L796 {submitting === 'draft' ? '保存中…' : '保存草稿'}（@click=saveDraft \| v-if=isWorkflow; :disabled=submitting !== null）<br>L804 {submitting === 'submit' ? '提交中…' : isSecondment ? '提交借调' : '提交审批'}（@click=submitForApproval \| :disabled=submitting !== null） | `modules/people/lifecycle/components/MovementFormDrawer.vue` |
| 表单字段 | L595 未标注 {String(draft[field.key] ?? '')}<br>L605 未标注 {String(draft[field.key] ?? '')}<br>L613 未标注 {draft[field.key] === true}<br>L620 未标注 {String(draft[field.key] ?? '')}<br>L629 未标注 {draft[field.key] === '' ? null : Number(draft[field.key])}<br>L637 未标注 {String(draft[field.key] ?? '')} | `modules/people/employees/components/EmployeeProfileSection.vue` |
| 表单字段 | L484 文件<br>L498 分类 {upload.category}<br>L503 保留类别 {upload.retentionClass} | `modules/people/employees/components/EmployeeFileList.vue` |
| 表单字段 | L589 变更类型 {draft.changeType}<br>L594 目标子档案 {draft.resource}<br>L599 记录编号 {draft.recordId}<br>L602 变更字段 {draft.field}<br>L607 新值 {draft.newValue}<br>L610 变更原因 {draft.reason} | `modules/people/employees/components/EmployeeChangeList.vue` |
| 表单字段 | L569 异动类型 {draft.kind}<br>L587 选择异动员工 {draft.employmentId === '' ? null : Number(draft.employmentId)}<br>L598 员工姓名 {draft.personLegalName}<br>L601 工号 {draft.employeeNo}<br>L604 邮箱 {draft.personEmail}<br>L607 入职日期 {draft.effectiveDate}<br>L610 用工类型 {draft.employmentType}<br>L620 选择入职组织 {draft.orgUnitId === '' ? null : Number(draft.orgUnitId)}<br>L629 工作地点 {draft.workLocation}<br>L632 工作安排 {draft.workSchedule}<br>L637 试用期结束日期 {draft.probationEndDate}<br>L649 未标注 {draft.lastWorkingDate}<br>L654 未标注 {draft.effectiveDate}<br>L662 转正意见 {draft.comment}<br>L672 选择目标组织 {draft.orgUnitId === '' ? null : Number(draft.orgUnitId)}<br>L682 选择目标岗位 {draft.positionId === '' ? null : Number(draft.positionId)}<br>L698 直属主管任职 {draft.managerAssignmentId}<br>L716 例如 123456 表示 ¥1,234.56 {draft.salaryMinor}<br>L719 币种 {draft.salaryCurrency}<br>L722 选择薪资方案 {draft.salarySchemeCode}<br>L738 选择借调接收组织 {draft.hostOrgUnitId === '' ? null : Number(draft.hostOrgUnitId)}<br>L747 借调结束日期 {draft.secondmentTo}<br>L753 离职类型 {draft.terminationType}<br>L758 离职原因代码 {draft.reasonCode}<br>L761 需要最终薪资结算 {draft.finalPayrollRequired}<br>L767 最终薪资豁免原因 {draft.finalPayrollWaiverReason}<br>L779 原因 {draft.reason} | `modules/people/lifecycle/components/MovementFormDrawer.vue` |
| 页面动作清单 | createEmployeeCertificates（新增员工证书；people.employee.manage；POST /v1/employees/{employmentId}/certificates）<br>createEmployeeChangeRequests（新增资料变更申请；people.employee.manage；POST /v1/employees/{employmentId}/change_requests）<br>createEmployeeContacts（新增员工联系人；people.employee.manage；POST /v1/employees/{employmentId}/contacts）<br>createEmployeeEducation（新增教育经历；people.employee.manage；POST /v1/employees/{employmentId}/education）<br>createEmployeeExperiences（新增工作经历；people.employee.manage；POST /v1/employees/{employmentId}/experiences）<br>deleteDocument（删除员工附件；people.employee.manage；DELETE /v1/documents/{document_id}）<br>employee.change.submit（提交资料变更审批；people.employee.manage；POST /v1/employees/{employmentId}/change_requests/{id}/submit）<br>employee.detail.archive（归档员工；people.employee.archive；DELETE /v1/employees/{employment_id}）<br>employee.detail.assign（调整任职；people.assignment.manage；POST /v1/employments/{employment_id}/assignments）<br>employee.detail.restore（恢复员工；people.employee.restore；POST /v1/employees/{employment_id}/restore）<br>employee.profile.certificates.retire（退役子档案记录；people.employee.manage；DELETE /v1/employees/{employmentId}/certificates/{id}）<br>employee.profile.contacts.retire（退役子档案记录；people.employee.manage；DELETE /v1/employees/{employmentId}/contacts/{id}）<br>employee.profile.education.retire（退役子档案记录；people.employee.manage；DELETE /v1/employees/{employmentId}/education/{id}）<br>employee.profile.experiences.retire（退役子档案记录；people.employee.manage；DELETE /v1/employees/{employmentId}/experiences/{id}）<br>updateEmployeeCertificates（更新员工证书；people.employee.manage；PATCH /v1/employees/{employmentId}/certificates/{id}）<br>updateEmployeeChangeRequests（更新资料变更申请；people.employee.manage；PATCH /v1/employees/{employmentId}/change_requests/{id}）<br>updateEmployeeContacts（更新员工联系人；people.employee.manage；PATCH /v1/employees/{employmentId}/contacts/{id}）<br>updateEmployeeEducation（更新教育经历；people.employee.manage；PATCH /v1/employees/{employmentId}/education/{id}）<br>updateEmployeeExperiences（更新工作经历；people.employee.manage；PATCH /v1/employees/{employmentId}/experiences/{id}）<br>uploadEmploymentDocumentFile（上传员工附件；people.document.read；POST /v1/employments/{employment_id}/document-files） | `generated/pageActions.ts` |
| 风险/备注 | 20 个 PageAction 中 8 个 key 未字面出现；子档案是动态配置表单（EmployeeProfileSection.vue:118-183），静态字段计数会低估。“编辑”实际跳到“变更申请”tab。 | 见备注内行号 |

#### 2.3.3 /hr/departments — 组织架构树

- **Page code / kind**：`hr-departments` / `workspace`
- **View**：`modules/people/pages/DepartmentTreePage.vue → modules/people/departments/pages/DepartmentWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「组织架构树」；实际 H1=「部门工作台」
- **权限**：路由页面 capability=`org.unit.read`；UI business permission=`people.department`；PageAction=4 个；菜单=部门管理/组织架构树 #27
- **标签页/视图**：4 个：概览/列表/成员/编制（DepartmentWorkspacePage.vue:51-54）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L599 刷新（@click=loadWorkspace \| :disabled=loading）<br>L601 新增部门（@click=openCreate() \| v-if=canManage && !forbidden）<br>L645 重试（@click=loadWorkspace）<br>L662 重试（@click=loadWorkspace）<br>L712 新增部门（@click=openCreate() \| v-if=canManage）<br>L746 添加下级（@click=openCreate(selectedNode.id) \| v-if=canManage）<br>L756 编辑部门（@click=openEdit \| v-if=canManage）<br>L765 迁移部门（@click=openMove \| v-if=canManage）<br>L777 {tab.label}（@click=changeTab(tab.value)）<br>L862 {row.name}（@click=selectDepartment(Number(row.id))）<br>L876 刷新成员（@click=refreshMembers）<br>L932 刷新编制（@click=refreshStaffing）<br>L936 追加编制版本（@click=openHeadcount \| v-if=canManage）<br>L1068 取消（@click=closeMove）<br>L1069 预览影响（@click=enterMoveConfirmation \| v-if=moveStep === 'choose'; :disabled=moveTargetParent === null \|\| moveDate === ''）<br>L1079 确认迁移（@click=confirmMove）<br>L1116 取消（@click=headcountOpen = false）<br>L1117 保存编制版本（@click=submitHeadcount） | `modules/people/departments/pages/DepartmentWorkspacePage.vue` |
| 页面操作 | L96 {isExpanded(row.node.id) ? '▾' : '▸'}（@click=toggle(row.node.id) \| v-if=row.node.children.length > 0） | `modules/people/departments/components/DepartmentTree.vue` |
| 页面操作 | L251 取消（@click=open = false \| :disabled=saving）<br>L252 {saving ? '保存中…' : '保存'}（@click=submit \| :disabled=saving） | `modules/people/departments/components/DepartmentFormDrawer.vue` |
| 页面操作 | L197 重试（@click=emit('refresh')）<br>L218 员工关系 # {member.employment_id}（to=`/hr/employees/${member.employment_id}`）<br>L237 移除（@click=askRemove(member) \| v-if=canManage）<br>L255 调入成员（@click=addOpen = true）<br>L282 取消（@click=cancel \| :disabled=confirmLoading）<br>L284 {adding ? '提交中…' : '调入成员'}（@click=submitAdd \| :disabled=confirmLoading）<br>L328 取消（@click=cancel \| :disabled=confirmLoading）<br>L329 确认移除（@click=confirm \| :disabled=removalDate === '' \|\| loading） | `modules/people/departments/components/DepartmentMembersPanel.vue` |
| 搜索/筛选字段 | L625 搜索部门 {searchDraft.q}<br>L628 业务日期 {searchDraft.asOf} | `modules/people/departments/pages/DepartmentWorkspacePage.vue` |
| 表单字段 | L1022 新的上级部门 {moveParentId}<br>L1035 迁移生效日期 {moveDate}<br>L1103 编制上限 * {headcountLimit}<br>L1107 编制版本生效日期 {headcountDate} | `modules/people/departments/pages/DepartmentWorkspacePage.vue` |
| 表单字段 | L154 部门名称 * {draft.name}<br>L163 部门编码 * {draft.code}<br>L172 选择上级部门 {draft.parentId}<br>L182 组织类型 {draft.type}<br>L194 部门生效日期 {draft.validFrom}<br>L206 部门失效日期 {draft.validTo}<br>L218 选择部门负责人 {draft.managerEmploymentId} | `modules/people/departments/components/DepartmentFormDrawer.vue` |
| 表单字段 | L267 选择调入员工 {draft.employmentId}<br>L275 成员生效日期 {draft.effectiveFrom}<br>L278 调整原因 {draft.reason}<br>L316 移除生效日期 {removalDate}<br>L320 移除原因 * {removalReason} | `modules/people/departments/components/DepartmentMembersPanel.vue` |
| 页面动作清单 | addDepartmentMember（添加部门成员；org.unit.manage；POST /v1/departments/{id}/members）<br>org.departments.create（新建部门；org.unit.manage；POST /v1/departments）<br>org.departments.move（调整部门层级；org.unit.manage；PATCH /v1/departments/{id}）<br>org.departments.remove.member（移除部门成员；org.unit.manage；DELETE /v1/departments/{id}/members/{employmentId}） | `generated/pageActions.ts` |
| 风险/备注 | `requiredApis` 与 UI 权限都声明导出，但页面没有导出按钮；新增/编辑/迁移/成员操作未按 PageAction key 绑定。 | 见备注内行号 |

#### 2.3.4 /hr/positions — 岗位目录

- **Page code / kind**：`hr-positions` / `workspace`
- **View**：`modules/people/pages/PositionCatalogPage.vue → modules/people/positions/pages/PositionWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「岗位目录」；实际 H1=「岗位工作台」
- **权限**：路由页面 capability=`org.position.read`；UI business permission=`people.position`；PageAction=4 个；菜单=岗位管理/岗位目录 #33
- **标签页/视图**：外层 3 个：岗位目录/编制/职级（PositionWorkspacePage.vue:51-53）；详情内 4 个：概览/在岗人员/任职资格/编制（:57-60）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L482 刷新（@click=loadWorkspace \| :disabled=loading）<br>L490 导入岗位（@click=importOpen = true \| v-if=canManage && state !== 'forbidden'）<br>L499 新增岗位（@click=openCreate \| v-if=canManage && state !== 'forbidden'）<br>L530 重试（@click=loadWorkspace）<br>L535 {tab.label}（@click=selectTab(tab.name)）<br>L631 新增岗位（@click=openCreate \| v-if=canManage）<br>L672 编辑岗位（@click=openEdit(selected) \| v-if=canManage）<br>L682 {selected.status === DISPLAY_CODES.positionStatus.active ? '停用岗位' : '启用岗位'}（@click=toggleSelectedStatus \| v-if=canManage; :disabled=statusSaving）<br>L691 关闭（@click=closeDetail）<br>L698 {tab.label}（@click=selectDetailTab(tab.name)）<br>L790 调整编制（@click=openEdit(selected) \| v-if=canManage） | `modules/people/positions/pages/PositionWorkspacePage.vue` |
| 页面操作 | L173 查看（@click=emit('view', row)）<br>L192 上一页（@click=previousPage \| :disabled=page <= 1）<br>L202 下一页（@click=nextPage \| :disabled=page >= pageCount） | `modules/people/positions/components/PositionTable.vue` |
| 页面操作 | L330 取消（@click=open = false \| :disabled=saving）<br>L331 {saving ? '保存中…' : '保存'}（@click=submit \| :disabled=saving） | `modules/people/positions/components/PositionFormDrawer.vue` |
| 页面操作 | L187 刷新（@click=load \| :disabled=loading \|\| !canManage \|\| positionId === null）<br>L216 重试（@click=load）<br>L229 编辑任职资格（@click=editorOpen = true）<br>L291 取消（@click=editorOpen = false \| :disabled=saving）<br>L292 {saving ? '保存中…' : '保存为新版本'}（@click=save \| :disabled=saving） | `modules/people/positions/components/PositionRequirementsPanel.vue` |
| 页面操作 | L95 刷新（@click=load \| :disabled=loading \|\| positionId === null \|\| !canRead）<br>L118 重试（@click=load） | `modules/people/positions/components/PositionStaffPanel.vue` |
| 页面操作 | L181 刷新（@click=load \| :disabled=loading）<br>L188 新增职级（@click=openCreate）<br>L207 重试（@click=load）<br>L241 编辑（@click=openEdit(grade)）<br>L290 取消（@click=cancel \| :disabled=confirmLoading）<br>L291 {confirmLoading ? '保存中…' : '保存'}（@click=confirm \| :disabled=confirmLoading） | `modules/people/positions/components/PositionGradesPanel.vue` |
| 搜索/筛选字段 | L562 搜索岗位 {qInput}<br>L565 业务日期 {asOfInput}<br>L568 按状态筛选 {statusFilter}<br>L575 按部门筛选 {orgUnitFilter}<br>L581 排序 {sort} | `modules/people/positions/pages/PositionWorkspacePage.vue` |
| 表单字段 | L228 岗位编码 * {draft.code}<br>L238 岗位名称 * {draft.title}<br>L242 选择所属部门 {draft.orgUnitId}<br>L252 职级 {draft.grade}<br>L260 核定编制 {draft.headcountLimit}<br>L270 岗位生效日期 {draft.validFrom}<br>L282 岗位失效日期 {draft.validTo} | `modules/people/positions/components/PositionFormDrawer.vue` |
| 表单字段 | L257 未标注 {row.value}<br>L266 任职资格生效日期 {effectiveFrom} | `modules/people/positions/components/PositionRequirementsPanel.vue` |
| 表单字段 | L264 职级代码 * {draft.code}<br>L273 名称 * {draft.name}<br>L276 序号 * {draft.level}<br>L279 启用 {draft.active} | `modules/people/positions/components/PositionGradesPanel.vue` |
| 页面动作清单 | org.positions.create（新增岗位；org.position.manage；POST /v1/positions）<br>org.positions.edit（编辑岗位；org.position.manage；PATCH /v1/positions/{id}）<br>org.positions.grade.upsert（维护岗位职级；org.position.grade.manage；POST /v1/positions/grades）<br>org.positions.requirements.version（追加任职资格版本；org.position.qualification.manage；POST /v1/positions/{id}/requirements） | `generated/pageActions.ts` |
| 风险/备注 | 声明 `/v1/positions/export` 与 `people.position.export`，但无导出入口；ImportWizard 会走平台导入，registry.requiredApis 与 PageAction 清单却没有对应 imports 动作。 | 见备注内行号 |

#### 2.3.5 /hr/movements — 异动列表

- **Page code / kind**：`hr-movements` / `workspace`
- **View**：`modules/people/pages/MovementListPage.vue → modules/people/lifecycle/pages/MovementWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「异动列表」；实际 H1=「员工异动工作台」
- **权限**：路由页面 capability=`lifecycle.case.read`；UI business permission=`people.movement`；PageAction=7 个；菜单=员工档案/异动列表 #39
- **标签页/视图**：7 个类型筛选 tab：全部异动/入职办理/试用期转正/调岗调部门/调薪/借调/离职办理（MovementWorkspacePage.vue:90 + lifecycle/api.ts:30-68）；另有台账/日历 2 个视图切换

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L354 刷新（@click=load \| :disabled=loading）<br>L356 发起异动（@click=drawerOpen = true \| v-if=canCreate）<br>L393 {tab.label}（@click=setTypeFilter(tab.value)）<br>L406 台账（@click=setView('ledger')）<br>L414 日历（@click=setView('calendar')）<br>L521 {row.caseId === null ? '查看借调任职' : '查看详情'}（@click=openCase(row) \| v-if=row.caseId !== null \|\| row.secondmentAssignmentId !== null）<br>L535 上一页（@click=previousPage \| :disabled=page <= 1）<br>L536 下一页（@click=nextPage \| :disabled=page >= pageCount） | `modules/people/lifecycle/pages/MovementWorkspacePage.vue` |
| 页面操作 | L793 取消（@click=close \| :disabled=submitting !== null）<br>L796 {submitting === 'draft' ? '保存中…' : '保存草稿'}（@click=saveDraft \| v-if=isWorkflow; :disabled=submitting !== null）<br>L804 {submitting === 'submit' ? '提交中…' : isSecondment ? '提交借调' : '提交审批'}（@click=submitForApproval \| :disabled=submitting !== null） | `modules/people/lifecycle/components/MovementFormDrawer.vue` |
| 搜索/筛选字段 | L435 异动类型 {typeFilter}<br>L441 案例状态 {statusFilter}<br>L446 员工 {employeeFilter}<br>L452 生效日期从 {effectiveFrom}<br>L455 生效日期至 {effectiveTo}<br>L458 案例编号、员工姓名或工号 {search} | `modules/people/lifecycle/pages/MovementWorkspacePage.vue` |
| 表单字段 | L569 异动类型 {draft.kind}<br>L587 选择异动员工 {draft.employmentId === '' ? null : Number(draft.employmentId)}<br>L598 员工姓名 {draft.personLegalName}<br>L601 工号 {draft.employeeNo}<br>L604 邮箱 {draft.personEmail}<br>L607 入职日期 {draft.effectiveDate}<br>L610 用工类型 {draft.employmentType}<br>L620 选择入职组织 {draft.orgUnitId === '' ? null : Number(draft.orgUnitId)}<br>L629 工作地点 {draft.workLocation}<br>L632 工作安排 {draft.workSchedule}<br>L637 试用期结束日期 {draft.probationEndDate}<br>L649 未标注 {draft.lastWorkingDate}<br>L654 未标注 {draft.effectiveDate}<br>L662 转正意见 {draft.comment}<br>L672 选择目标组织 {draft.orgUnitId === '' ? null : Number(draft.orgUnitId)}<br>L682 选择目标岗位 {draft.positionId === '' ? null : Number(draft.positionId)}<br>L698 直属主管任职 {draft.managerAssignmentId}<br>L716 例如 123456 表示 ¥1,234.56 {draft.salaryMinor}<br>L719 币种 {draft.salaryCurrency}<br>L722 选择薪资方案 {draft.salarySchemeCode}<br>L738 选择借调接收组织 {draft.hostOrgUnitId === '' ? null : Number(draft.hostOrgUnitId)}<br>L747 借调结束日期 {draft.secondmentTo}<br>L753 离职类型 {draft.terminationType}<br>L758 离职原因代码 {draft.reasonCode}<br>L761 需要最终薪资结算 {draft.finalPayrollRequired}<br>L767 最终薪资豁免原因 {draft.finalPayrollWaiverReason}<br>L779 原因 {draft.reason} | `modules/people/lifecycle/components/MovementFormDrawer.vue` |
| 页面动作清单 | lifecycle.checklist.update（更新入职任务；lifecycle.checklist.manage；PATCH /v1/onboarding-tasks/{id}）<br>lifecycle.offboarding.create（发起离职；lifecycle.offboard.manage；POST /v1/lifecycle/offboardings）<br>lifecycle.onboarding.create（发起入职；lifecycle.onboarding.manage；POST /v1/lifecycle/onboarding）<br>lifecycle.probation.create（发起转正；lifecycle.probation.manage；POST /v1/lifecycle/probation-confirmations）<br>lifecycle.salary-change.create（发起调薪；lifecycle.terms.manage；POST /v1/lifecycle/salary-changes）<br>lifecycle.secondment.create（发起借调；lifecycle.secondment.manage；POST /v1/lifecycle/secondments）<br>lifecycle.transfer.create（发起调岗；lifecycle.transfer.manage；POST /v1/lifecycle/transfers） | `generated/pageActions.ts` |
| 风险/备注 | 7 个 PageAction 均未用 action-key 绑定；发起/审批入口由 capability 和抽屉状态控制。类型 tab 仅改筛选草稿，不自动查询（源码注释）。 | 见备注内行号 |

#### 2.3.6 /hr/movements/:id — 异动审批详情

- **Page code / kind**：`hr-movements-by-id` / `detail` / detailOf=`hr-movements`
- **View**：`modules/people/pages/MovementDetailPage.vue → modules/people/lifecycle/pages/MovementDetailPage.vue`
- **标题**：路由 meta（浏览器 title）=「异动审批详情」；实际 H1=「异动类型详情 + 案例编号（动态）」
- **权限**：路由页面 capability=`lifecycle.case.read`；UI business permission=—；PageAction=0 个；菜单=hidden
- **标签页/视图**：无 tab；摘要/时间线/审批操作分区

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L487 ← 返回员工异动（@click=backToList）<br>L496 刷新（@click=load）<br>L497 查看员工档案（@click=openEmployee \| v-if=lifecycle !== null && (lifecycle.employmentId !== null \|\|…）<br>L629 {decisionSubmitting === 'SUBMIT' ? '提交中…' : '提交审批'}（@click=submitDraft \| :disabled=decisionSubmitting !== null）<br>L663 {decisionSubmitting === 'WITHDRAW' ? '撤回中…' : '撤回申请'}（@click=withdraw \| :disabled=decisionSubmitting !== null）<br>L698 {decisionSubmitting === 'REJECT' ? '提交中…' : '驳回'}（@click=decide('REJECT') \| :disabled=decisionSubmitting !== null）<br>L708 {decisionSubmitting === 'APPROVE' ? '提交中…' : '批准'}（@click=decide('APPROVE') \| :disabled=decisionSubmitting !== null） | `modules/people/lifecycle/pages/MovementDetailPage.vue` |
| 行内/其他字段 | L652 必填：说明撤回原因 {comment}<br>L686 可选：填写本次审批意见 {comment} | `modules/people/lifecycle/pages/MovementDetailPage.vue` |
| 页面动作清单 | — | `generated/pageActions.ts` |
| 风险/备注 | PageAction 清单为空，但存在提交草稿/撤回/批准/驳回 4 类写入口；只用 capability + `workflow.canDecide` 门控，清单缺口。 | 见备注内行号 |

#### 2.3.7 /hr/contracts — 合同台账

- **Page code / kind**：`hr-contracts` / `workspace`
- **View**：`modules/people/pages/ContractLedgerPage.vue → modules/people/contracts/pages/ContractWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「合同台账」；实际 H1=「劳动合同」
- **权限**：路由页面 capability=`people.contract.read`；UI business permission=`people.contract`；PageAction=3 个；菜单=劳动合同/合同台账 #48
- **标签页/视图**：3 个：合同台账/到期管理/合同模板（ContractWorkspacePage.vue:480-496）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L436 刷新（@click=activeTab === 'templates' ? loadTemplates() : load() \| :disabled=loading）<br>L443 新建合同（@click=openCreate \| v-if=canManage && !forbidden && activeTab !== 'templates'）<br>L452 新建模板（@click=openTemplateDialog \| v-if=canManageTemplates && !forbidden && activeTab === 'templa…）<br>L475 重试（@click=load）<br>L480 合同台账（@click=setTab('ledger')）<br>L488 到期管理（@click=setTab('expiry')）<br>L496 合同模板（@click=setTab('templates')）<br>L671 {row.contract_no}（@click=view(row as unknown as Contract)）<br>L695 详情（@click=view(row as unknown as Contract)）<br>L697 续签（@click=openRenew(row as unknown as Contract) \| v-if=canManage && (row as unknown as Contract).display_status_…）<br>L712 终止（@click=view(row as unknown as Contract) \| v-if=canTerminate && (row as unknown as Contract).display_stat…）<br>L741 发布（@click=publishTemplate(row as unknown as ContractTemplate) \| v-if=canManageTemplates && (row as unknown as ContractTemplate…）<br>L812 取消（@click=templateDialogOpen = false）<br>L814 保存草稿（@click=saveTemplate） | `modules/people/contracts/pages/ContractWorkspacePage.vue` |
| 页面操作 | L453 取消（@click=cancel）<br>L454 {mode === 'edit' ? '追加变更版本' : mode === 'renew' ? '确认续签' : draft.activateImmediately ? '保存并生效' : '保存草稿'}（@click=submit） | `modules/people/contracts/components/ContractFormDrawer.vue` |
| 搜索/筛选字段 | L567 搜索劳动合同 {search}<br>L591 到期窗口 {expiryWindowDraft}<br>L615 搜索合同模板 {templateSearch} | `modules/people/contracts/pages/ContractWorkspacePage.vue` |
| 表单字段 | L791 例如 CN-FIXED {templateDraft.code}<br>L794 例如 固定期限劳动合同 {templateDraft.name}<br>L797 输入合同条款正文 {templateDraft.body} | `modules/people/contracts/pages/ContractWorkspacePage.vue` |
| 表单字段 | L340 员工 {employeeLabel}<br>L347 选择合同员工 {draft.employmentId === '' ? null : Number(draft.employmentId)}<br>L357 合同编号 * {draft.contractNo}<br>L367 合同类型 * {draft.contractType}<br>L373 开始日期 * {draft.startDate}<br>L381 结束日期 {draft.endDate}<br>L388 试用期结束 {draft.probationEndDate}<br>L395 工作地点 {draft.workLocation}<br>L403 签署日期 {draft.signedOn}<br>L410 变更生效日期 * {draft.effectiveDate}<br>L422 reason {draft.reason}<br>L426 条款摘要 {draft.termsSummary}<br>L445 立即生效 {draft.activateImmediately} | `modules/people/contracts/components/ContractFormDrawer.vue` |
| 页面动作清单 | createContractTemplate（新增合同模板；people.contract.template.manage；POST /v1/contract-templates）<br>people.contracts.create（签订劳动合同；people.contract.manage；POST /v1/employments/{employmentId}/contracts）<br>publishContractTemplate（发布合同模板；people.contract.template.manage；POST /v1/contract-templates/{id}/publish） | `generated/pageActions.ts` |
| 风险/备注 | registry 要求 `GET /v1/employments/contracts/export`，但页面无导出按钮；行“终止”只打开详情，实际终止动作在详情弹窗。 | 见备注内行号 |

#### 2.3.8 /hr/contracts/:id — 合同台账详情

- **Page code / kind**：`hr-contracts-by-id` / `detail` / detailOf=`hr-contracts`
- **View**：`modules/people/pages/ContractDetailPage.vue → modules/people/contracts/pages/ContractDetailPage.vue`
- **标题**：路由 meta（浏览器 title）=「合同台账详情」；实际 H1=「合同编号（动态；空态“劳动合同详情”）」
- **权限**：路由页面 capability=`people.contract.read`；UI business permission=`people.contract.detail`；PageAction=3 个；菜单=hidden
- **标签页/视图**：无 tab；合同摘要/版本时间线/附件区

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L344 返回台账（@click=backToList）<br>L346 激活合同（@click=openActivate \| v-if=canActivate）<br>L356 变更合同（@click=openEdit \| v-if=canEditCurrent）<br>L359 终止合同（@click=openTerminate \| v-if=canTerminate && isTerminable）<br>L382 重试（@click=load）<br>L519 下载（@click=downloadAttachment(attachment)）<br>L573 取消（@click=activateOpen = false）<br>L574 确认激活（@click=confirmActivate）<br>L616 取消（@click=terminateOpen = false）<br>L617 确认终止（不可撤销）（@click=confirmTerminate） | `modules/people/contracts/pages/ContractDetailPage.vue` |
| 页面操作 | L453 取消（@click=cancel）<br>L454 {mode === 'edit' ? '追加变更版本' : mode === 'renew' ? '确认续签' : draft.activateImmediately ? '保存并生效' : '保存草稿'}（@click=submit） | `modules/people/contracts/components/ContractFormDrawer.vue` |
| 表单字段 | L564 激活生效日期 {activateDate}<br>L567 激活原因 {activateReason}<br>L607 终止生效日期 {terminateDate}<br>L610 终止原因 {terminateReason} | `modules/people/contracts/pages/ContractDetailPage.vue` |
| 表单字段 | L340 员工 {employeeLabel}<br>L347 选择合同员工 {draft.employmentId === '' ? null : Number(draft.employmentId)}<br>L357 合同编号 * {draft.contractNo}<br>L367 合同类型 * {draft.contractType}<br>L373 开始日期 * {draft.startDate}<br>L381 结束日期 {draft.endDate}<br>L388 试用期结束 {draft.probationEndDate}<br>L395 工作地点 {draft.workLocation}<br>L403 签署日期 {draft.signedOn}<br>L410 变更生效日期 * {draft.effectiveDate}<br>L422 reason {draft.reason}<br>L426 条款摘要 {draft.termsSummary}<br>L445 立即生效 {draft.activateImmediately} | `modules/people/contracts/components/ContractFormDrawer.vue` |
| 页面动作清单 | people.contract.detail.activate（激活劳动合同；people.contract.manage；POST /v1/employment-contracts/{id}/activate）<br>people.contract.detail.amend（新增合同变更；people.contract.amend；POST /v1/employment-contracts/{id}/amendments）<br>people.contract.detail.terminate（终止劳动合同；people.contract.terminate；POST /v1/employment-contracts/{id}/terminate） | `generated/pageActions.ts` |
| 风险/备注 | 三个写入口同时要求 `people.contract.detail.update` UI 权限和 activate/amend/terminate capability；双重门控可能比服务端动作更严格。 | 见备注内行号 |

### 2.4 假勤

#### 2.4.1 /attendance — 员工考勤

- **Page code / kind**：`attendance` / `workspace`
- **View**：`modules/time/attendance/pages/AttendanceWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「员工考勤」；实际 H1=「考勤工作台」
- **权限**：路由页面 capability=`time.attendance.read`；UI business permission=`time.attendance`；PageAction=9 个；菜单=考勤打卡/员工考勤 #55
- **标签页/视图**：10 个：员工考勤/明细/日历/异常/补卡/规则/班次/排班/月结/设备（AttendanceWorkspacePage.vue:62-71）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L703 补卡（@click=openCorrection() \| v-if=canRequestCorrection）<br>L712 刷新（@click=loadActiveTab \| :disabled=loading \|\| !canRead）<br>L728 {tab.label}（@click=selectTab(tab.key)） | `modules/time/attendance/pages/AttendanceWorkspacePage.vue` |
| 页面操作 | L184 {cell.dayNumber \|\| ''} {statusLabel(cell.day.status)} 无记录（@click=openDay(cell) \| :disabled=cell.businessDate === null）<br>L219 关闭（@click=closeDetail）<br>L250 补卡（@click=emit('correct', selectedDay.businessDate) \| v-if=props.canCorrect） | `modules/time/attendance/components/AttendanceCalendar.vue` |
| 页面操作 | L196 取消（@click=cancel \| :disabled=submitting）<br>L197 {submitting ? '提交中…' : '提交'}（@click=submit \| :disabled=submitting） | `modules/time/attendance/components/AttendanceCorrectionDrawer.vue` |
| 页面操作 | L123 取消（@click=cancelResolve \| :disabled=resolvingKey !== null）<br>L126 {resolvingKey === exceptionKey(exception) ? '处理中…' : '确认提交'}（@click=confirmResolve(exception) \| :disabled=resolvingKey !== null）<br>L138 处理（@click=startResolve(exception) \| v-else-if=isResolvable(exception)） | `modules/time/attendance/components/AttendanceExceptionList.vue` |
| 页面操作 | L114 {exporting ? '导出中…' : '导出 CSV'}（@click=emit('export') \| :disabled=exporting \|\| loading）<br>L162 发起补卡（@click=emit('correct', row as unknown as AttendanceRecord)） | `modules/time/attendance/components/AttendanceRecordTable.vue` |
| 页面操作 | L202 新建班次（@click=mode = 'create'; resetForm(); formOpen = true）<br>L236 编辑（@click=beginEdit(row as unknown as ShiftTemplate); formOpe…）<br>L244 停用（@click=openDisable(row as unknown as ShiftTemplate) \| :disabled=disablingId !== null）<br>L287 取消（@click=formOpen = false \| :disabled=saving）<br>L288 {saving ? '提交中…' : mode === 'create' ? '创建班次' : '发布新版本'}（native-type=submit）<br>L309 取消（@click=disableOpen = false \| :disabled=disablingId !== null）<br>L310 确认停用（@click=disable()） | `modules/time/attendance/components/AttendanceShiftAdmin.vue` |
| 页面操作 | L150 {saving ? '发布中…' : '发布版本'}（native-type=submit） | `modules/time/attendance/components/AttendanceRulePanel.vue` |
| 页面操作 | L123 新增排班（@click=formOpen = true）<br>L182 取消（@click=cancel \| :disabled=confirmLoading）<br>L183 {saving ? '保存中…' : '保存排班'}（@click=submit \| :disabled=confirmLoading） | `modules/time/attendance/components/AttendanceSchedulePanel.vue` |
| 页面操作 | L153 关账（native-type=submit）<br>L154 重算（@click=recalculate \| :disabled=saving）<br>L190 重开（@click=reopen(row as unknown as AttendanceClosure) \| :disabled=saving） | `modules/time/attendance/components/AttendanceClosingPanel.vue` |
| 页面操作 | L110 发起补卡（@click=emit('request-correction', { businessDate: String(r… \| v-if=props.canRequest） | `modules/time/attendance/components/AttendanceCorrectionPanel.vue` |
| 搜索/筛选字段 | L753 业务月份 {filterForm.month}<br>L756 筛选员工 {filterForm.employee}<br>L759 筛选组织单元 {filterForm.orgUnit} | `modules/time/attendance/pages/AttendanceWorkspacePage.vue` |
| 表单字段 | L151 考勤日 {form.date}<br>L155 更正类型 {form.correctionType}<br>L161 上班时间 {form.firstIn}<br>L165 下班时间 {form.lastOut}<br>L169 原因 {form.reason} | `modules/time/attendance/components/AttendanceCorrectionDrawer.vue` |
| 表单字段 | L109 请填写核实结论或处理依据 {note} | `modules/time/attendance/components/AttendanceExceptionList.vue` |
| 表单字段 | L261 编码 {form.code}<br>L264 名称 {form.name}<br>L267 上班时间 {form.startLocalTime}<br>L270 下班时间 {form.endLocalTime}<br>L273 跨夜 {form.crossesMidnight}<br>L278 休息分钟 {form.breakMinutes}<br>L281 生效日 {form.validFrom}<br>L284 失效日（不含） {form.validTo}<br>L300 至少 5 个字符 {disableReason} | `modules/time/attendance/components/AttendanceShiftAdmin.vue` |
| 表单字段 | L132 版本号 {form.version}<br>L135 生效日 {form.effectiveFrom}<br>L138 迟到宽限来源 {form.lateGraceSource}<br>L145 不完整阈值（分钟） {form.incompleteThresholdMinutes}<br>L147 计入休息扣除 {form.countBreak}<br>L148 排班后计加班 {form.overtimeAfterScheduled} | `modules/time/attendance/components/AttendanceRulePanel.vue` |
| 表单字段 | L160 选择排班员工 {form.employmentId}<br>L168 业务日期 {form.businessDate}<br>L171 选择班次 {form.shiftTemplateId} | `modules/time/attendance/components/AttendanceSchedulePanel.vue` |
| 表单字段 | L150 考勤月 {closeForm.month} | `modules/time/attendance/components/AttendanceClosingPanel.vue` |
| 表格内字段 | L183 重开原因（≥5字，会审计） {reopenReason} | `modules/time/attendance/components/AttendanceClosingPanel.vue` |
| 页面动作清单 | attendance.close（考勤关账；time.attendance.manage；POST /v1/time/attendance/closings）<br>attendance.correction.request（发起补卡；time.attendance.correct.request；POST /v1/time/attendance/corrections）<br>attendance.recalculate（重算考勤月；time.attendance.manage；POST /v1/time/attendance/recalculate）<br>attendance.reopen（重开考勤月结；time.attendance.reopen；POST /v1/time/attendance/closings/{id}/reopen）<br>attendance.rule.publish（发布考勤规则版本；time.attendance.rule.manage；POST /v1/time/attendance/rules）<br>attendance.schedule.create（保存排班；time.shift.schedule.manage；POST /v1/time/shift-schedules）<br>attendance.shift.create（创建班次；time.shift.manage；POST /v1/time/shifts）<br>attendance.shift.disable（停用班次；time.shift.manage；POST /v1/time/shifts/{id}/disable）<br>attendance.shift.version（发布班次新版本；time.shift.manage；PATCH /v1/time/shifts/{id}） | `generated/pageActions.ts` |
| 风险/备注 | 9 个 PageAction 只有少量 key 字面出现，绝大多数写入口依赖 capability；设备 tab 明确只读且无 HTTP 写接口，不算死入口。 | 见备注内行号 |

#### 2.4.2 /leave — 请假管理

- **Page code / kind**：`leave` / `workspace`
- **View**：`modules/time/leave/pages/LeaveWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「请假管理」；实际 H1=「请假与假期余额」
- **权限**：路由页面 capability=`time.leave.read`；UI business permission=`time.leave`；PageAction=8 个；菜单=请假管理/请假管理 #65
- **标签页/视图**：6 个：请假台账/假期类型/假期规则/假期余额/假期日历/假期汇总（LeaveWorkspacePage.vue:60-68；部分按权限隐藏）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L314 申请请假（@click=openSelfDrawer \| v-if=session.uiCan('time.leave', 'create') && canRequest && ac…）<br>L322 为员工登记请假（@click=openManagementDrawer \| v-if=session.uiCan('time.leave', 'create') && canOnBehalf && a…; :disabled=selectedEmploymentId === null）<br>L331 刷新（@click=load \| :disabled=loading）<br>L336 {tab.label}（@click=selectTab(tab.key)）<br>L379 前往假期类型（@click=selectTab('types') \| v-if=canManageTypes）<br>L407 为员工登记请假（@click=openOnBehalfDrawer \| :disabled=onBehalfSubjectValue() === null \|\| activeTypes.length ===…） | `modules/time/leave/pages/LeaveWorkspacePage.vue` |
| 页面操作 | L492 取消（@click=cancel \| :disabled=submitting）<br>L493 {submitting ? '正在提交…' : '提交请假申请'}（@click=submit \| :disabled=submitting \|\| !previewFresh \|\| previewLoading） | `modules/time/leave/components/LeaveRequestDrawer.vue` |
| 页面操作 | L256 代员工申请（@click=emit('on-behalf') \| v-if=props.showOnBehalf && props.canOnBehalf）<br>L267 {filter.label} {counts[filter.key]}（@click=activeFilter = filter.key）<br>L340 撤回（@click=openCancel(row) \| v-if=canCancelRequest(row)）<br>L350 销假（@click=openRevoke(row) \| v-else-if=revocable(row)）<br>L405 保留申请（@click=cancel \| :disabled=localCancelling）<br>L406 {localCancelling ? '正在处理…' : (cancelRevoke ? '确认销假' : '确认撤回')}（@click=confirmCancel \| :disabled=localCancelling） | `modules/time/leave/components/LeaveRequestList.vue` |
| 页面操作 | L172 刷新账本（@click=load(selectedCode) \| :disabled=selectedCode === '' \|\| current.loading）<br>L208 重试（@click=load(selectedCode)） | `modules/time/leave/components/LeaveLedgerPanel.vue` |
| 页面操作 | L188 {showInactive ? '只看启用类型' : '查看已停用类型'}（@click=showInactive = !showInactive）<br>L191 新增假期类型（@click=openCreate \| v-if=props.canManage）<br>L240 编辑（@click=openEdit(row)）<br>L243 {row.status === STATUS_ACTIVE ? '停用' : '启用'}（@click=toggleStatus(row)）<br>L299 取消（@click=cancel \| :disabled=saving）<br>L300 保存（@click=save） | `modules/time/leave/components/LeaveTypesPanel.vue` |
| 页面操作 | L223 {showRetired ? '只看已发布' : '显示已停用版本'}（@click=showRetired = !showRetired）<br>L226 新建规则版本（@click=openCreate \| v-if=props.canManage）<br>L279 复制为新版本（@click=openCopy(row)）<br>L282 停用（@click=openRetire(row) \| v-if=row.status === STATUS_PUBLISHED）<br>L366 取消（@click=cancel \| :disabled=saving）<br>L367 发布版本（@click=save）<br>L400 取消（@click=cancel \| :disabled=retiring）<br>L401 确认停用（@click=confirmRetire） | `modules/time/leave/components/LeavePoliciesPanel.vue` |
| 页面操作 | L174 查看员工（@click=loadScoped \| :disabled=selectedEmploymentId === null）<br>L175 查看流水（@click=openLedger \| :disabled=selectedCode === ''）<br>L176 假期汇总（@click=openSummary）<br>L183 {balance.leaveTypeName} {formatLeaveNumber(balance.available)} {leaveUnitLabel(balance.unit)} 可用 应享 {formatLeaveNumber(…（@click=selectedCode = balance.leaveTypeCode）<br>L249 汇总（@click=loadSummary） | `modules/time/leave/components/LeaveBalancePanel.vue` |
| 页面操作 | L105 {typeName(entry)}（⚠ 无绑定事件） | `modules/time/leave/components/LeaveCalendarPanel.vue` |
| 搜索/筛选字段 | L400 选择员工 {subjectSearchDraft.employmentId} | `modules/time/leave/pages/LeaveWorkspacePage.vue` |
| 表单字段 | L365 假期类型 {form.leaveTypeCode}<br>L390 开始日期 {form.startDate}<br>L393 结束日期 {form.endDate}<br>L397 仅请半天（开始与结束必须为同一天） {form.halfDay}<br>L407 请填写审批人可见的具体事由 {form.reason} | `modules/time/leave/components/LeaveRequestDrawer.vue` |
| 表单字段 | L387 撤回原因 {cancelReason} | `modules/time/leave/components/LeaveRequestList.vue` |
| 表单字段 | L163 假期类型 {selectedCode} | `modules/time/leave/components/LeaveLedgerPanel.vue` |
| 表单字段 | L271 例如 ANNUAL {form.code}<br>L281 中文名称 * {form.name}<br>L284 计量单位 {form.unit}<br>L291 法定假期 {form.is_statutory}<br>L292 年假 {form.is_annual}<br>L293 需要附件 {form.requires_attachment}<br>L294 允许负余额 {form.allow_negative} | `modules/time/leave/components/LeaveTypesPanel.vue` |
| 表单字段 | L310 请选择假期类型 {form.leaveTypeId}<br>L315 生效日 {form.effectiveFrom}<br>L318 失效日 {form.effectiveTo}<br>L321 发放周期 {form.accrualMode}<br>L326 年度额度（天） * {form.entitlementDays}<br>L337 提前申请天数 {form.minNoticeDays}<br>L340 连续请假上限（天） {form.maxConsecutiveDays}<br>L349 超过多少天需附件 {form.attachmentOverDays}<br>L358 允许半天请假 {form.allowHalfDay}<br>L361 备注 / 法律依据 {form.legalBasis}<br>L388 请填写停用原因（至少 3 个字） {retireForm.reason} | `modules/time/leave/components/LeavePoliciesPanel.vue` |
| 行内/其他字段 | L168 选择员工 {selectedEmploymentId}<br>L210 未标注 {selectedCode}<br>L247 开始日期 {summaryFrom}<br>L248 结束日期 {summaryTo} | `modules/time/leave/components/LeaveBalancePanel.vue` |
| 页面动作清单 | leave.policy.create（发布假期规则版本；time.leave.policy.manage；POST /v1/time/leave/policies）<br>leave.policy.retire（停用假期规则版本；time.leave.policy.manage；POST /v1/time/leave/policies/{id}/retire）<br>leave.request.cancel（撤回请假申请；time.leave.request.cancel；POST /v1/time/leave/requests/{caseId}/cancel）<br>leave.request.on-behalf（代员工申请请假；time.leave.request.on-behalf；POST /v1/time/leave/requests/on-behalf）<br>leave.request.revoke（销假冲正；time.leave.admin；POST /v1/time/leave/requests/{caseId}/revoke）<br>leave.request.self（提交本人请假；time.leave.request；POST /v1/time/leave/requests）<br>leave.type.create（新增假期类型；time.leave.type.manage；POST /v1/time/leave/types）<br>leave.type.update（编辑假期类型；time.leave.type.manage；PATCH /v1/time/leave/types/{id}） | `generated/pageActions.ts` |
| 风险/备注 | “申请请假”对已绑员工账号可见（LeaveWorkspacePage.vue:314），与“无员工自助门户”的边界需确认。日历中的假期条目是 `<el-button>` 但无 `@click`（LeaveCalendarPanel.vue:105），是明确未绑定按钮。 | 见备注内行号 |

#### 2.4.3 /overtime — 加班管理

- **Page code / kind**：`overtime` / `workspace`
- **View**：`modules/time/overtime/pages/OvertimeWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「加班管理」；实际 H1=「加班工作台」
- **权限**：路由页面 capability=`time.overtime.read`；UI business permission=`time.overtime`；PageAction=6 个；菜单=加班管理/加班管理 #73
- **标签页/视图**：5 个：加班台账/加班规则/加班确认/调休余额/结算记录（OvertimeWorkspacePage.vue:39-43；按权限隐藏）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L335 为员工登记加班（@click=openDrawer \| v-if=session.uiCan('time.overtime', 'create') && canRequest &&…）<br>L343 刷新（@click=load \| :disabled=loading \|\| !canRead）<br>L361 {candidate.label}（@click=tab = candidate.name） | `modules/time/overtime/pages/OvertimeWorkspacePage.vue` |
| 页面操作 | L348 取消（@click=cancel \| :disabled=submitting）<br>L349 {submitting ? '提交中…' : '提交'}（@click=submit \| :disabled=submitting） | `modules/time/overtime/components/OvertimeRequestDrawer.vue` |
| 页面操作 | L194 新建规则版本（@click=openEditor \| v-if=canManage）<br>L244 取消（@click=cancelRetire \| :disabled=retireSubmitting）<br>L245 确认停用（@click=retire \| :disabled=retireSubmitting）<br>L256 停用（@click=startRetire(row as unknown as OvertimePolicy) \| v-else-if=canManage && row.status !== 'RETIRED' && row.retiredAt ==…）<br>L341 取消（@click=closeEditor \| :disabled=submitting）<br>L342 {submitting ? '发布中…' : '发布版本'}（@click=submit \| :disabled=submitting） | `modules/time/overtime/components/OvertimePolicyPanel.vue` |
| 页面操作 | L153 取消（@click=cancel \| :disabled=submitting）<br>L154 {submitting ? '确认中…' : '确认加班'}（@click=submit(row as unknown as OvertimeRequest) \| :disabled=submitting）<br>L165 确认实际分钟（@click=start(row as unknown as OvertimeRequest)） | `modules/time/overtime/components/OvertimeConfirmPanel.vue` |
| 页面操作 | L161 结算（@click=start(row as unknown as OvertimeRequest)）<br>L200 取消（@click=cancel \| :disabled=submitting）<br>L201 {submitting ? '结算中…' : '确认结算'}（@click=confirmSettle() \| :disabled=submitting） | `modules/time/overtime/components/OvertimeSettlementPanel.vue` |
| 搜索/筛选字段 | L432 筛选加班员工 {subjectSearchDraft.employmentId} | `modules/time/overtime/pages/OvertimeWorkspacePage.vue` |
| 表单字段 | L253 选择加班员工 {form.employmentId}<br>L284 加班日期 {form.businessDate}<br>L289 18:00 {form.startTime}<br>L296 20:00 {form.endTime}<br>L310 补偿偏好 {form.compensation}<br>L325 请说明加班事项与必要性 {form.reason} | `modules/time/overtime/components/OvertimeRequestDrawer.vue` |
| 表格内字段 | L236 停用原因 {retireReason} | `modules/time/overtime/components/OvertimePolicyPanel.vue` |
| 表单字段 | L285 生效开始 {form.effectiveFrom}<br>L293 生效结束 {form.effectiveTo}<br>L301 时间单位（分钟） {form.timeUnitMinutes}<br>L306 工作日倍率 {form.multiplier}<br>L309 法定节假日倍率 {form.statutoryHolidayMultiplier}<br>L312 补偿分配 {form.allocation}<br>L322 舍入方式 {form.rounding}<br>L332 可选 {form.legalBasis}<br>L335 允许折算加班费 {form.allowPay}<br>L336 允许调休 {form.allowTimeoff} | `modules/time/overtime/components/OvertimePolicyPanel.vue` |
| 表格内字段 | L143 确认分钟 {minutes} | `modules/time/overtime/components/OvertimeConfirmPanel.vue` |
| 表单字段 | L180 结算方式 {method}<br>L186 例如：本月选择调休 {reason} | `modules/time/overtime/components/OvertimeSettlementPanel.vue` |
| 页面动作清单 | overtime.policy.create（新建加班规则版本；time.overtime.manage；POST /v1/time/overtime/policies）<br>overtime.policy.retire（停用加班规则版本；time.overtime.manage；POST /v1/time/overtime/policies/{id}/retire）<br>overtime.request.approve（审批加班申请；time.overtime.manage；POST /v1/time/overtime/requests/{id}/approve）<br>overtime.request.confirm（确认加班时长；time.overtime.confirm；POST /v1/time/overtime/requests/{id}/confirm）<br>overtime.request.self（提交本人加班；time.overtime.request；POST /v1/time/overtime/requests）<br>overtime.settlement.create（结算加班；time.overtime.settle；POST /v1/overtime/records/{recordId}/settlements） | `generated/pageActions.ts` |
| 风险/备注 | 6 个 PageAction 未在页面图中字面绑定；规则/确认/结算主要由 capability + uiCan 控制。无公司规则时页面显示 unconfigured，不补默认值。 | 见备注内行号 |

#### 2.4.4 /travel — 出差管理

- **Page code / kind**：`travel` / `workspace`
- **View**：`modules/time/travel/pages/TravelWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「出差管理」；实际 H1=「出差工作台」
- **权限**：路由页面 capability=`time.travel.read`；UI business permission=`time.travel`；PageAction=6 个；菜单=出差管理/出差管理 #79
- **标签页/视图**：5 个：出差台账/差旅政策/出差审批/出差统计/费用交接（TravelWorkspacePage.vue:34-40；按权限隐藏）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L124 清除（@click=clearDetailTravelId） | `modules/time/travel/pages/TravelWorkspacePage.vue` |
| 页面操作 | L140 刷新（@click=load \| :disabled=loading）<br>L199 返回（@click=stopDecision \| :disabled=submitting）<br>L200 {submitting ? '处理中…' : decision === 'APPROVE' ? '确认批准' : '确认驳回'}（@click=submitDecision(row as unknown as TravelRequest) \| :disabled=submitting）<br>L213 批准（@click=startDecision(row as unknown as TravelRequest, 'APP…）<br>L221 驳回（@click=startDecision(row as unknown as TravelRequest, 'REJ…） | `modules/time/travel/components/TravelApprovalPanel.vue` |
| 页面操作 | L196 刷新（@click=load \| :disabled=loading）<br>L248 登记费用（@click=formOpen = true）<br>L283 取消（@click=cancel \| :disabled=confirmLoading）<br>L284 {submitting ? '提交中…' : '登记费用'}（@click=submit \| :disabled=confirmLoading） | `modules/time/travel/components/TravelExpensesPanel.vue` |
| 页面操作 | L175 刷新（@click=load \| :disabled=loading）<br>L176 发布新版本（@click=createPolicy \| v-if=props.canPublish）<br>L257 取消（@click=closeForm \| :disabled=submitting）<br>L258 {submitting ? '发布中…' : '发布版本'}（@click=submit \| :disabled=submitting） | `modules/time/travel/components/TravelPoliciesPanel.vue` |
| 页面操作 | L202 查看明细（@click=openDetail(row as unknown as TravelReportRow)） | `modules/time/travel/components/TravelReportPanel.vue` |
| 页面操作 | L324 刷新（@click=load \| :disabled=loading）<br>L327 为员工登记出差（@click=openRequestDrawer \| v-if=props.canRequest）<br>L432 详情（@click=openDetail(row as unknown as TravelRequest)）<br>L441 变更（@click=startChange(row as unknown as TravelRequest) \| v-if=canChange && ['PENDING_APPROVAL', 'APPROVED'].includes(St…）<br>L451 取消（@click=startCancel(row as unknown as TravelRequest) \| v-if=canCancel && !['CANCELLED', 'COMPLETED', 'REJECTED'].incl…）<br>L498 关闭（@click=closeDetail） | `modules/time/travel/components/TravelRequestsPanel.vue` |
| 页面操作 | L275 取消（@click=close \| :disabled=submitting）<br>L276 {submitting ? '提交中…' : isChange ? '提交变更' : '提交申请'}（@click=submit \| :disabled=submitting） | `modules/time/travel/components/TravelRequestDrawer.vue` |
| 表格内字段 | L190 可填写审批说明 {comment} | `modules/time/travel/components/TravelApprovalPanel.vue` |
| 表单字段 | L257 请选择已批准的出差 {form.travelId}<br>L270 费用类别 {form.category}<br>L275 例如 5000 {form.amountCents}<br>L279 可填写票据说明 {form.note} | `modules/time/travel/components/TravelExpensesPanel.vue` |
| 表单字段 | L237 城市档位 {form.cityTier}<br>L240 选择生效日期 {form.effectiveFrom}<br>L249 住宿上限（整数分） {form.hotelCapCents}<br>L252 交通上限（整数分） {form.transportCapCents} | `modules/time/travel/components/TravelPoliciesPanel.vue` |
| 搜索/筛选字段 | L132 统计开始日期 {searchDraft.fromFilter}<br>L140 统计结束日期 {searchDraft.toFilter} | `modules/time/travel/components/TravelReportPanel.vue` |
| 搜索/筛选字段 | L348 全部状态 {statusFilter}<br>L353 选择开始日期 {fromFilter}<br>L356 选择结束日期 {toFilter}<br>L359 筛选出差员工 {employmentFilter}<br>L362 筛选出差部门 {departmentFilter} | `modules/time/travel/components/TravelRequestsPanel.vue` |
| 表单字段 | L515 取消原因 {cancelReason} | `modules/time/travel/components/TravelRequestsPanel.vue` |
| 表单字段 | L201 选择出差员工 {form.employmentId}<br>L216 选择出发日期 {form.fromDate}<br>L225 选择返回日期 {form.toDate}<br>L236 填写出差目的地 {form.destination}<br>L240 请说明出差事项 {form.purpose}<br>L251 请说明变更原因，将与审批案例一起留痕 {form.reason} | `modules/time/travel/components/TravelRequestDrawer.vue` |
| 页面动作清单 | travel.expense.claim（登记出差费用；time.travel.expense.manage；POST /v1/travel/expenses）<br>travel.policy.publish（发布差旅政策；time.travel.policy.manage；POST /v1/travel/policies）<br>travel.request.approve（审批出差申请；time.travel.approve；POST /v1/travel/requests/{id}/approve）<br>travel.request.cancel（取消出差申请；time.travel.request；POST /v1/travel/requests/{id}/cancel）<br>travel.request.change（申请出差变更；time.travel.request；POST /v1/travel/requests/{id}/change）<br>travel.request.create（申请出差；time.travel.request；POST /v1/travel/requests） | `generated/pageActions.ts` |
| 风险/备注 | 写入口使用 capability + uiCan；RequisitionReportsPanel 的 `/reports?type=...` query 在报表页未被消费。 | 见备注内行号 |

### 2.5 薪资

#### 2.5.1 /payroll — 薪资概览

- **Page code / kind**：`payroll` / `workspace`
- **View**：`modules/payroll/pages/PayrollWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「薪资概览」；实际 H1=「薪资工作台」
- **权限**：路由页面 capability=`payroll.run.read`；UI business permission=`payroll.run`；PageAction=11 个；菜单=薪资管理/薪资概览 #86
- **标签页/视图**：外层 4 个：批次/配置/工资条/报表（PayrollWorkspacePage.vue:25-28）；配置内 3 个：薪资项目/薪酬方案/员工薪资档案（PayrollConfigPanel.vue:477-479）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L118 {tab.label}（@click=selectTab(tab.key)） | `modules/payroll/pages/PayrollWorkspacePage.vue` |
| 页面操作 | L253 刷新（@click=load \| :disabled=loading）<br>L254 创建批次（@click=openCreate \| v-if=canCreate; :disabled=loading）<br>L378 取消（@click=cancel）<br>L379 创建（@click=saveRun \| :disabled=activeSchemes.length === 0） | `modules/payroll/components/PayrollBatchesPanel.vue` |
| 页面操作 | L100 {row.period}（@click=emit('open', asRun(row))）<br>L146 打开详情（@click=emit('open', asRun(row))） | `modules/payroll/components/PayrollRunTable.vue` |
| 页面操作 | L471 刷新（@click=load \| :disabled=loading）<br>L475 {tab.label}（@click=activeTab = tab.key）<br>L498 新增薪资项目（@click=openCreateItem \| :disabled=!canPrepare \|\| loading）<br>L506 社保公积金参数（前往福利）（@click=emit('open-statutory')）<br>L545 复制为新版本（@click=openVersion(row as unknown as PayrollItemRecord)）<br>L548 停用（@click=openRetire(row as unknown as PayrollItemRecord)）<br>L560 新增薪资项目（@click=openCreateItem \| v-if=canPrepare）<br>L566 新建薪酬方案（@click=openCreateScheme \| :disabled=!canPrepare \|\| loading）<br>L569 规则版本（@click=ruleEditorOpen = true \| :disabled=!canPrepare \|\| loading）<br>L593 新增薪资档案版本（@click=openCompensation \| :disabled=!canCompensate \|\| loading）<br>L677 取消（@click=itemDialogOpen = false）<br>L678 保存（@click=saveItem）<br>L705 取消（@click=versionDialogOpen = false）<br>L706 追加版本（@click=saveVersion）<br>L726 取消（@click=retireDialogOpen = false）<br>L727 确认停用（@click=confirmRetire）<br>L761 取消（@click=schemeDialogOpen = false）<br>L762 保存（@click=saveScheme）<br>L810 取消（@click=compensationDialogOpen = false）<br>L811 保存（@click=saveCompensation） | `modules/payroll/components/PayrollConfigPanel.vue` |
| 页面操作 | L183 加载版本（@click=load \| :disabled=!canPrepare）<br>L200 创建草稿（@click=create）<br>L218 发布（@click=publish(row as PayrollRuleVersionRecord) \| v-if=row.status === 'DRAFT' && canPrepare）<br>L228 退役（@click=retire(row as PayrollRuleVersionRecord) \| v-if=row.status === 'PUBLISHED' && canPrepare）<br>L247 关闭（@click=close） | `modules/payroll/components/PayrollRuleVersionEditor.vue` |
| 页面操作 | L187 刷新（@click=load \| :disabled=loading）<br>L219 打开批次（@click=openRun \| :disabled=runId === null）<br>L220 导出批次工资条（@click=exportRun \| v-if=canExport; :disabled=runId === null \|\| exporting）<br>L277 明细（@click=openDetail(row as unknown as MyPayslip)） | `modules/payroll/components/PayrollPayslipsPanel.vue` |
| 页面操作 | L106 刷新（@click=refreshSummary \| :disabled=loading） | `modules/payroll/components/PayrollReportsPanel.vue` |
| 搜索/筛选字段 | L283 2026-11 {periodFilter}<br>L286 状态 {statusFilter} | `modules/payroll/components/PayrollBatchesPanel.vue` |
| 表单字段 | L354 2026-11 {createPeriod}<br>L357 薪酬方案 {createSchemeId}<br>L367 选择发放日（可选） {createPayDate} | `modules/payroll/components/PayrollBatchesPanel.vue` |
| 搜索/筛选字段 | L520 项目编码或名称 {itemSearchDraft.itemSearch} | `modules/payroll/components/PayrollConfigPanel.vue` |
| 表单字段 | L644 例如 PERFORMANCE_BONUS {itemForm.code}<br>L647 中文名称 {itemForm.name}<br>L650 类别 {itemForm.type}<br>L658 计算方式 {itemForm.calculation}<br>L667 生效日 {itemForm.effectiveFrom}<br>L671 计税 {itemForm.taxable}<br>L672 计社保 {itemForm.insurable}<br>L692 中文名称 {versionForm.name}<br>L696 生效日 {versionForm.effectiveFrom}<br>L701 计税 {versionForm.taxable}<br>L702 计社保 {versionForm.insurable}<br>L722 停用原因 {retireReason}<br>L742 方案编码 {schemeForm.code}<br>L745 方案名称 {schemeForm.name}<br>L748 币种 {schemeForm.currency}<br>L752 生效日 {schemeForm.validFrom}<br>L756 加班倍率（十进制字符串） {schemeForm.overtimeMultiplier}<br>L775 选择薪资档案员工 {compensationForm.employmentId}<br>L783 选择劳动合同版本 {compensationForm.contractVersionId}<br>L793 生效日 {compensationForm.effectiveFrom}<br>L797 例如 8000.00 {compensationForm.baseSalaryYuan}<br>L800 选择薪酬方案 {compensationForm.salarySchemeId} | `modules/payroll/components/PayrollConfigPanel.vue` |
| 表单字段 | L182 方案项目编号 {schemeItemId}<br>L188 阶段 {stage}<br>L190 取整 {roundingMode}<br>L197 依赖规则版本编号（逗号分隔） {dependenciesText}<br>L199 AST JSON {astText}<br>L242 退役原因 {retireReason} | `modules/payroll/components/PayrollRuleVersionEditor.vue` |
| 搜索/筛选字段 | L207 筛选工资条员工 {employmentId}<br>L210 全部已发布批次 {runId}<br>L215 例如 2026-11 {period} | `modules/payroll/components/PayrollPayslipsPanel.vue` |
| 搜索/筛选字段 | L126 2026-11 {period}<br>L129 分组 {groupBy} | `modules/payroll/components/PayrollReportsPanel.vue` |
| 页面动作清单 | payroll.compensation.create（新增薪资档案版本；payroll.compensation.manage；POST /v1/payroll/employee-plans）<br>payroll.item.create（新增薪资项目；payroll.run.prepare；POST /v1/payroll/items）<br>payroll.item.retire（停用薪资项目；payroll.run.prepare；POST /v1/payroll/items/{id}/retire）<br>payroll.item.version（复制薪资项目为新版本；payroll.run.prepare；POST /v1/payroll/items/{id}/versions）<br>payroll.rule-version.create（创建薪酬规则版本；payroll.run.prepare；POST /v1/payroll/scheme-items/{id}/rules）<br>payroll.rule-version.publish（发布薪酬规则版本；payroll.run.prepare；POST /v1/payroll/rules/{id}/publish）<br>payroll.rule-version.retire（退役薪酬规则版本；payroll.run.prepare；POST /v1/payroll/rules/{id}/retire）<br>payroll.run.create（创建工资批次；payroll.run.prepare；POST /v1/payroll/runs）<br>payroll.run.publish（发布工资批次；payroll.run.publish；POST /v1/payroll/runs/{id}/publish）<br>payroll.run.review（复核工资批次；payroll.run.review；POST /v1/payroll/runs/{id}/review）<br>payroll.scheme.create（新建薪酬方案；payroll.run.prepare；POST /v1/payroll/schemes） | `generated/pageActions.ts` |
| 风险/备注 | 11 个 PageAction 均未字面绑定，主要依赖 capability 与服务端 allowedActions；配置区依赖敏感字段权限，缺 `payroll.compensation.read` 时不请求员工薪资档案。 | 见备注内行号 |

#### 2.5.2 /payroll/runs/:id — 薪资批次详情

- **Page code / kind**：`payroll-run-detail` / `detail` / detailOf=`payroll`
- **View**：`modules/payroll/pages/PayrollRunDetailPage.vue`
- **标题**：路由 meta（浏览器 title）=「薪资批次详情」；实际 H1=「期间工资批次（动态；空态“工资批次详情”）」
- **权限**：路由页面 capability=`payroll.run.read`；UI business permission=`payroll.run.detail`；PageAction=12 个；菜单=hidden
- **标签页/视图**：5 个：计薪输入/复核/发放登记/工资条/导出（PayrollRunDetailPage.vue:171-176）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L493 ← 返回薪资工作台（@click=backToWorkspace）<br>L606 取消批次（@click=openMore('cancel') \| v-if=allows('payroll.run.detail.cancel')）<br>L607 重开批次（@click=openMore('reopen') \| v-if=allows('payroll.run.detail.reopen')）<br>L608 创建更正（@click=openMore('correction') \| v-if=allows('payroll.run.detail.correct')）<br>L609 分配成员（@click=openMore('assign-member') \| v-if=allows('payroll.run.detail.assign-member')）<br>L633 取消（@click=closeMore）<br>L633 确认（@click=submitMore）<br>L640 {tab.label}（@click=selectDetailTab(tab.key)）<br>L737 {exportKind === 'bank' ? '正在生成…' : '银行代发导出'}（@click=download('bank') \| :disabled=!canExportCapability \|\| exportKind !== null \|\| !['APPROVE…）<br>L746 {exportKind === 'tax' ? '正在生成…' : '税务申报导出'}（@click=download('tax') \| :disabled=!canExportCapability \|\| exportKind !== null \|\| !['APPROVE…）<br>L837 作废未支付更正（@click=voidCorrection）<br>L1060 查看工资条（@click=openPayslip(asPayrollEmployee(row))） | `modules/payroll/pages/PayrollRunDetailPage.vue` |
| 页面操作 | L172 {view.label}（@click=requestAction(view) \| :disabled=view.disabled）<br>L205 取消（@click=cancelConfirm \| :disabled=submitting != null）<br>L208 确认执行（@click=confirm） | `modules/payroll/components/PayrollActionBar.vue` |
| 页面操作 | L151 关闭（@click=close） | `modules/payroll/components/PayslipDrawer.vue` |
| 表单字段 | L621 YYYY-MM {morePeriod}<br>L622 审批人用户编号（逗号分隔，至少两人） {moreApprovers}<br>L623 成员用户编号 {moreUserId}<br>L625 成员角色 {moreRole}<br>L630 原因 {moreReason} | `modules/payroll/pages/PayrollRunDetailPage.vue` |
| 行内/其他字段 | L836 至少 10 个字符的作废原因 {correctionVoidReason} | `modules/payroll/pages/PayrollRunDetailPage.vue` |
| 页面动作清单 | payroll.run.detail.approve（审批工资批次；payroll.run.approve；POST /v1/payroll/runs/{id}/approve）<br>payroll.run.detail.assign-member（预分配工资批次成员；payroll.run.prepare；POST /v1/payroll/runs/{id}/members）<br>payroll.run.detail.calculate（试算工资批次；payroll.run.prepare；POST /v1/payroll/runs/{id}/calculate）<br>payroll.run.detail.cancel（取消工资批次；payroll.run.prepare；POST /v1/payroll/runs/{id}/cancel）<br>payroll.run.detail.close（关闭工资批次；payroll.run.close；POST /v1/payroll/runs/{id}/close）<br>payroll.run.detail.correct（创建冲正批次；payroll.run.correct；POST /v1/payroll/runs/{id}/corrections）<br>payroll.run.detail.lock-inputs（锁定计薪数据；payroll.run.prepare；POST /v1/payroll/runs/{id}/lock-inputs）<br>payroll.run.detail.mark-paid（登记工资发放；payroll.run.close；POST /v1/payroll/runs/{id}/mark-paid）<br>payroll.run.detail.publish（发布工资批次；payroll.run.publish；POST /v1/payroll/runs/{id}/publish）<br>payroll.run.detail.reopen（重开工资批次；payroll.run.reopen；POST /v1/payroll/runs/{id}/reopen）<br>payroll.run.detail.review（复核工资批次；payroll.run.review；POST /v1/payroll/runs/{id}/review）<br>payroll.run.detail.void-correction（作废未支付更正；payroll.run.correct；POST /v1/payroll/runs/{id}/corrections/void） | `generated/pageActions.ts` |
| 风险/备注 | 主操作条由服务端 `detail.allowedActions` 动态驱动；“作废未支付更正”只按 runType/status/canCorrect 判断，不使用 PageAction key；导出要求 APPROVED/PUBLISHED/PAID/CLOSED。 | 见备注内行号 |

### 2.6 人才

#### 2.6.1 /performance — 绩效周期

- **Page code / kind**：`performance` / `workspace`
- **View**：`modules/talent/performance/pages/PerformanceWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「绩效周期」；实际 H1=「绩效考核工作台」
- **权限**：路由页面 capability=`performance.cycle.read`；UI business permission=`talent.performance`；PageAction=5 个；菜单=绩效考核/绩效周期 #98
- **标签页/视图**：无 tab；周期搜索/分页/创建周期 + 奖金映射抽屉

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L231 绩效奖金映射（@click=bonusDialogOpen = true \| v-if=session.uiCan('talent.performance', 'publish') && canMapB…）<br>L238 创建周期（@click=openCreateCycle \| v-if=session.uiCan('talent.performance', 'create') && canManage）<br>L246 刷新（@click=load \| :disabled=loading）<br>L355 查看详情（to=`/performance/cycles/${(row as unknown as PerformanceCycleSummary).id…）<br>L368 上一页（@click=changePage(page - 1) \| :disabled=page <= 1 \|\| loading）<br>L369 下一页（@click=changePage(page + 1) \| :disabled=page >= totalPages \|\| loading）<br>L396 取消（@click=createOpen = false）<br>L397 创建（@click=submitCreateCycle） | `modules/talent/performance/pages/PerformanceWorkspacePage.vue` |
| 页面操作 | L178 创建草稿（@click=submit）<br>L198 批准（@click=approve(row as PerformanceBonusMapping) \| v-if=row.approvable）<br>L212 关闭（@click=close） | `modules/talent/performance/components/PerformanceBonusMappingDialog.vue` |
| 搜索/筛选字段 | L269 例如 2026 {searchModel.name as string}<br>L278 状态 {searchModel.status as string} | `modules/talent/performance/pages/PerformanceWorkspacePage.vue` |
| 表单字段 | L385 例如 2026 年度绩效 {cycleForm.name}<br>L388 周期开始日期 {cycleForm.periodFrom}<br>L391 周期结束日期 {cycleForm.periodTo} | `modules/talent/performance/pages/PerformanceWorkspacePage.vue` |
| 表单字段 | L163 绩效快照编号 {form.snapshotId}<br>L166 工资项编码 {form.payrollItemCode}<br>L169 YYYY-MM {form.period}<br>L172 奖金金额（元） {form.amountYuan}<br>L175 映射版本 {form.mappingVersion} | `modules/talent/performance/components/PerformanceBonusMappingDialog.vue` |
| 页面动作清单 | performance.appeal.create（提交绩效申诉；performance.appeal.manage；POST /v1/performance/reviews/{id}/appeals）<br>performance.bonus-mapping.approve（审批绩效奖金映射；performance.result.publish；POST /v1/performance/bonus-mappings/{id}/approve）<br>performance.bonus-mapping.create（创建绩效奖金映射；performance.result.publish；POST /v1/performance/bonus-mappings）<br>performance.cycle.create（新建绩效周期；performance.cycle.manage；POST /v1/performance/cycles）<br>performance.cycle.publish（发布绩效结果；performance.result.publish；POST /v1/performance/cycles/{id}/publish） | `generated/pageActions.ts` |
| 风险/备注 | 5 个 PageAction 未按 action-key 绑定；创建/发布使用 UI 权限 + capability，奖金映射审批只用 `canMapBonus`。 | 见备注内行号 |

#### 2.6.2 /performance/cycles/:id — 绩效周期详情

- **Page code / kind**：`performance-cycle-detail` / `detail` / detailOf=`performance`
- **View**：`modules/talent/performance/pages/PerformanceCycleDetailPage.vue`
- **标题**：路由 meta（浏览器 title）=「绩效周期详情」；实际 H1=「周期名称（动态；空态“绩效周期详情”）」
- **权限**：路由页面 capability=`performance.cycle.read`；UI business permission=—；PageAction=3 个；菜单=hidden
- **标签页/视图**：10 个：概览/模板/指标库/目标计划/考核评价/360 反馈/绩效校准/结果发布/申诉/报表（PerformanceCycleDetailPage.vue:147-156）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L608 ← 返回绩效考核工作台（@click=backToWorkspace）<br>L620 发布结果（@click=requestPublish \| v-if=activeTab === 'results' \|\| activeTab === 'overview'; :disabled=publishDisabledReason !== '' \|\| publishing）<br>L656 {tab.label}（@click=selectTab(tab.key)）<br>L673 重试（@click=loadTab(activeTab)）<br>L725 申诉（@click=openAppeal(row as unknown as PerformanceReviewRow) \| v-if=row.reviewId !== undefined && canAppeal && row.snapshot）<br>L827 添加参与者（@click=openParticipantDialog）<br>L888 {!readOnlyCycle && canScoreReview(String(row.status)) ? '评分' : '查看'}（@click=openScoreDrawer(row.id as number) \| v-if=activeTab === 'reviews' && row.id !== undefined; :disabled=!canManage）<br>L903 校准（@click=openCalibration(row as unknown as PerformanceReview…）<br>L912 申诉（@click=openAppeal(row as unknown as PerformanceReviewRow) \| v-if=row.id !== undefined && canAppeal && readOnlyCycle && row…）<br>L943 取消（@click=calibrationOpen = false）<br>L945 确认校准（@click=confirmCalibration）<br>L964 取消（@click=appealOpen = false）<br>L965 提交申诉（@click=confirmAppeal）<br>L980 取消（@click=publishConfirmOpen = false）<br>L981 确认发布（@click=confirmPublish）<br>L1008 取消（@click=participantOpen = false）<br>L1010 添加（@click=createParticipantReview） | `modules/talent/performance/pages/PerformanceCycleDetailPage.vue` |
| 页面操作 | L296 关闭（@click=close）<br>L302 保存（@click=requestSave \| :disabled=!canSave）<br>L316 提交主管复核（@click=requestSubmit \| :disabled=!canSubmit）<br>L341 取消（@click=confirmSaveOpen = false）<br>L343 确认保存（@click=confirmSave）<br>L361 取消（@click=confirmSubmitOpen = false）<br>L363 确认提交（@click=confirmSubmit） | `modules/talent/performance/components/PerformanceScoreDrawer.vue` |
| 页面操作 | L200 移除（@click=removeGoal(Number(row.index))）<br>L211 添加目标（@click=addGoal \| v-if=!readOnly） | `modules/talent/performance/components/PerformanceGoalTable.vue` |
| 表单字段 | L936 例如 MEETS {calibrationRating}<br>L939 校准原因 {calibrationReason}<br>L960 申诉原因 {appealReason}<br>L990 选择绩效员工 {participantForm.employmentId}<br>L998 选择主管 {participantForm.managerEmploymentId} | `modules/talent/performance/pages/PerformanceCycleDetailPage.vue` |
| 表单字段 | L221 0-100 {selfRating}<br>L235 0-100 {managerRating}<br>L251 自评说明 {selfAssessment}<br>L261 主管评语 {managerAssessment} | `modules/talent/performance/components/PerformanceScoreDrawer.vue` |
| 表格内字段 | L116 目标标题 {String(row.title)}<br>L129 未标注 {String(row.weight)}<br>L146 目标值 {String(row.targetValue)}<br>L162 0-100 {String(row.selfScore)}<br>L183 0-100 {String(row.managerScore)} | `modules/talent/performance/components/PerformanceGoalTable.vue` |
| 页面动作清单 | calibratePerformanceReview（校准绩效评估；performance.calibration.manage；POST /v1/performance/reviews/{id}/calibration）<br>performanceReviewsStore（新增绩效评估；performance.review.manage；POST /v1/performance/reviews）<br>performanceReviewsSubmit（提交绩效评估；performance.review.submit；POST /v1/performance/reviews/{id}/submit） | `generated/pageActions.ts` |
| 风险/备注 | 3 个 PageAction 均通过 ActionGate；发布/申诉/参与者等额外写入口只用 capability。目标/评分字段在动态表格中，静态字段计数低估。 | 见备注内行号 |

#### 2.6.3 /recruitment/requests — 招聘需求列表

- **Page code / kind**：`recruitment-requests` / `workspace`
- **View**：`modules/talent/pages/RequisitionListPage.vue → modules/talent/recruiting/pages/RequisitionWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「招聘需求列表」；实际 H1=「招聘需求」
- **权限**：路由页面 capability=`recruitment.requisition.read`；UI business permission=—；PageAction=4 个；菜单=招聘需求/招聘需求列表 #108
- **标签页/视图**：列表页无 tab；需求详情抽屉 6 个：概览/审批/岗位开放/预算与编制/进度看板/招聘统计（RequisitionDetailTabs.vue:43-50）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L247 刷新（@click=load \| :disabled=loading）<br>L248 新建招聘需求（@click=openCreate \| v-if=canManage && !forbidden）<br>L349 详情（@click=openDetail(row as unknown as Requisition)）<br>L358 编辑（@click=openEdit(row as unknown as Requisition) \| v-if=canManage; :disabled=row.status === 'CLOSED'）<br>L369 关闭（@click=askClose(row as unknown as Requisition) \| v-if=canManage; :disabled=row.status === 'CLOSED'）<br>L429 取消（@click=cancel \| :disabled=closing）<br>L430 {closing ? '关闭中…' : '确认关闭'}（@click=confirmClose） | `modules/talent/recruiting/pages/RequisitionWorkspacePage.vue` |
| 页面操作 | L242 取消（@click=cancel \| :disabled=loading）<br>L243 {loading ? '保存中…' : '保存'}（@click=confirm \| :disabled=loading） | `modules/talent/recruiting/components/RequisitionFormDrawer.vue` |
| 页面操作 | L164 查看审批案件（href=workflowHref）<br>L193 {openingSaving ? '发布中…' : '发布岗位'}（@click=publishOpening \| native-type=submit \| :disabled=openingSaving \|\| requisition.status !== 'APPROVED'）<br>L222 关闭（@click=cancel） | `modules/talent/recruiting/components/RequisitionDetailTabs.vue` |
| 页面操作 | L51 打开报表中心 · 招聘漏斗（href=/reports?type=RECRUITMENT_FUNNEL） | `modules/talent/recruiting/components/RequisitionReportsPanel.vue` |
| 搜索/筛选字段 | L289 状态 {searchModel.status as string}<br>L299 岗位或需求编号 {searchModel.search as string} | `modules/talent/recruiting/pages/RequisitionWorkspacePage.vue` |
| 表单字段 | L425 例如：编制取消、需求合并 {closeReason} | `modules/talent/recruiting/pages/RequisitionWorkspacePage.vue` |
| 表单字段 | L259 选择招聘需求所属组织单元 {draft.orgUnitId}<br>L268 选择招聘岗位 {draft.positionId}<br>L280 例如：合成工程师 {draft.title}<br>L290 选择招聘需求负责人 {draft.ownerEmploymentId}<br>L300 需求编号 {draft.requisitionNo}<br>L311 编制人数 * {draft.headcount}<br>L316 可选，例如 25000.50 {draft.budgetMinor}<br>L327 CNY {draft.budgetCurrency}<br>L331 目标到岗日期 {draft.targetStartDate} | `modules/talent/recruiting/components/RequisitionFormDrawer.vue` |
| 表单字段 | L189 渠道 {openingChannel} | `modules/talent/recruiting/components/RequisitionDetailTabs.vue` |
| 页面动作清单 | publishRequisitionOpening（发布招聘职位；recruitment.requisition.manage；POST /v1/recruitment/requisitions/{id}/openings）<br>recruitment.requisitions.close（关闭招聘需求；recruitment.requisition.manage；POST /v1/recruitment/requisitions/{id}/close）<br>recruitment.requisitions.create（发起招聘需求；recruitment.requisition.manage；POST /v1/recruitment/requisitions）<br>recruitment.requisitions.update（修改招聘需求；recruitment.requisition.manage；PATCH /v1/recruitment/requisitions/{id}） | `generated/pageActions.ts` |
| 风险/备注 | 4 个 PageAction 仅部分字面使用；registry 声明 `GET /v1/recruitment/requisitions/export`，但页面没有导出按钮。需求详情抽屉有 6 个内层 tab。 | 见备注内行号 |

#### 2.6.4 /recruitment/candidates — 候选人列表

- **Page code / kind**：`recruitment-candidates` / `workspace`
- **View**：`modules/talent/pages/CandidateListPage.vue → modules/talent/recruiting/pages/CandidateWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「候选人列表」；实际 H1=「候选人管道」
- **权限**：路由页面 capability=`recruitment.candidate.read`；UI business permission=`talent.recruitment`；PageAction=7 个；菜单=候选人/候选人列表 #115
- **标签页/视图**：2 个视图切换：流程看板/列表（CandidateWorkspacePage.vue:264-272）；无路由级 tab

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L264 流程看板（@click=setViewMode('pipeline')）<br>L272 列表（@click=setViewMode('list')）<br>L282 导入简历（@click=openImport \| v-if=canImport）<br>L291 刷新（@click=load \| :disabled=loading）<br>L377 {row.displayName}（to=`/recruitment/candidates/${row.id}`）<br>L415 取消（@click=cancel \| :disabled=moving）<br>L416 {moving ? '移动中…' : '确认移动'}（@click=confirmMove） | `modules/talent/recruiting/pages/CandidateWorkspacePage.vue` |
| 页面操作 | L88 {candidate.displayName}（to=`/recruitment/candidates/${candidate.id}`）<br>L117 移动（@click=emit('move', candidate, targetFor(candidate)) \| :disabled=movingId === candidate.id） | `modules/talent/recruiting/components/CandidatePipeline.vue` |
| 页面操作 | L40 关闭（@click=close） | `modules/talent/recruiting/components/CandidateImportDrawer.vue` |
| 搜索/筛选字段 | L325 招聘需求 {requisitionFilter}<br>L340 候选人姓名 {search}<br>L347 人才库 {talentPoolOnly} | `modules/talent/recruiting/pages/CandidateWorkspacePage.vue` |
| 表单字段 | L411 例如：初筛通过 {moveReason} | `modules/talent/recruiting/pages/CandidateWorkspacePage.vue` |
| 表单字段 | L107 移动到阶段 {targetFor(candidate)} | `modules/talent/recruiting/components/CandidatePipeline.vue` |
| 页面动作清单 | recruitment.applications.create（新增应聘申请；recruitment.candidate.manage；POST /v1/recruitment/candidates/{id}/applications）<br>recruitment.candidates.convert（录用转入职；recruitment.candidate.convert；POST /v1/recruitment/candidates/{id}/convert）<br>recruitment.candidates.import（导入候选人；recruitment.candidate.import；POST /v1/recruitment/candidates/imports）<br>recruitment.candidates.move.stage（推进候选人阶段；recruitment.candidate.manage；PATCH /v1/recruitment/candidates/{id}/stage）<br>recruitment.candidates.talent-pool（加入人才库；recruitment.talent-pool.manage；POST /v1/recruitment/candidates/{id}/talent-pool）<br>recruitment.offers.accept（接受录用通知；recruitment.offer.accept；POST /v1/recruitment/offers/{id}/accept）<br>recruitment.offers.create（创建 Offer；recruitment.offer.manage；POST /v1/recruitment/offers） | `generated/pageActions.ts` |
| 风险/备注 | 7 个 PageAction 未字面绑定，候选人移动/导入/Offer 等主要靠 capability；流程看板/列表是同一路由内视图切换。 | 见备注内行号 |

#### 2.6.5 /recruitment/candidates/:id — 候选人详情

- **Page code / kind**：`recruitment-candidates-by-id` / `detail` / detailOf=`recruitment-candidates`
- **View**：`modules/talent/pages/CandidateDetailPage.vue → modules/talent/recruiting/pages/CandidateDetailPage.vue`
- **标题**：路由 meta（浏览器 title）=「候选人详情」；实际 H1=「候选人档案」
- **权限**：路由页面 capability=`recruitment.candidate.read`；UI business permission=—；PageAction=3 个；菜单=hidden
- **标签页/视图**：动态最多 8 个：概览/应聘申请/面试安排/面试评价/Offer/沟通记录/人才库/录用转入职（CandidateDetailPage.vue:87-99）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L222 刷新（@click=load \| :disabled=loading）<br>L288 # {offer.onboardingCaseId}（href=`/workflow/cases/${offer.onboardingCaseId}`） | `modules/talent/recruiting/pages/CandidateDetailPage.vue` |
| 页面操作 | L141 新增应聘申请（@click=formOpen = true）<br>L183 取消（@click=formOpen = false \| :disabled=saving）<br>L184 提交（@click=submit） | `modules/talent/recruiting/components/CandidateApplicationsPanel.vue` |
| 页面操作 | L90 记录沟通（@click=formOpen = true）<br>L133 取消（@click=formOpen = false \| :disabled=saving）<br>L135 提交（@click=submit） | `modules/talent/recruiting/components/CandidateCommunicationsPanel.vue` |
| 页面操作 | L126 查看入职案件（href=onboardingHref \| v-if=onboardingHref !== null）<br>L130 查看员工档案（href=employeeHref \| v-if=employeeHref !== null）<br>L141 录用转入职（@click=formOpen = true）<br>L182 取消（@click=formOpen = false \| :disabled=submitting）<br>L183 提交（@click=submit） | `modules/talent/recruiting/components/CandidateConversionPanel.vue` |
| 页面操作 | L115 记录评价（@click=formOpen = true）<br>L164 取消（@click=formOpen = false \| :disabled=saving）<br>L166 提交（@click=submit） | `modules/talent/recruiting/components/CandidateEvaluationsPanel.vue` |
| 页面操作 | L120 安排面试（@click=formOpen = true）<br>L172 取消（@click=formOpen = false \| :disabled=saving）<br>L174 提交（@click=submit） | `modules/talent/recruiting/components/CandidateInterviewsPanel.vue` |
| 页面操作 | L164 审批案件 # {offer.caseId}（href=`/workflow/cases/${offer.caseId}` \| v-if=offer.caseId !== null）<br>L165 入职案件 # {offer.onboardingCaseId}（href=`/workflow/cases/${offer.onboardingCaseId}` \| v-if=offer.onboardingCaseId !== null）<br>L169 接受 Offer（@click=openAccept(offer) \| v-if=canAccept && offer.status === 'APPROVED'）<br>L181 创建 Offer（@click=offerFormOpen = true）<br>L217 取消（@click=offerFormOpen = false \| :disabled=saving）<br>L218 提交 Offer 审批（@click=submit）<br>L254 取消（@click=cancel \| :disabled=saving）<br>L255 {saving ? '接受中…' : '确认接受'}（@click=submitAccept） | `modules/talent/recruiting/components/CandidateOffersPanel.vue` |
| 页面操作 | L84 加入人才库（@click=formOpen = true）<br>L110 取消（@click=formOpen = false \| :disabled=saving）<br>L111 提交（@click=submit） | `modules/talent/recruiting/components/CandidateTalentPoolPanel.vue` |
| 表单字段 | L156 招聘需求 {form.requisitionId}<br>L168 请选择该需求的岗位渠道 {form.openingId}<br>L178 来源（可选） {form.source} | `modules/talent/recruiting/components/CandidateApplicationsPanel.vue` |
| 表单字段 | L106 渠道 {form.channel}<br>L116 方向 {form.direction}<br>L122 主题（可选） {form.subject}<br>L125 正文 {form.body}<br>L128 例如 APPLICATION {form.consentBasis} | `modules/talent/recruiting/components/CandidateCommunicationsPanel.vue` |
| 表单字段 | L154 选择目标组织单元 {form.orgUnitId}<br>L163 员工编号 {form.employeeNo}<br>L167 选择入职日期 {form.hireDate} | `modules/talent/recruiting/components/CandidateConversionPanel.vue` |
| 表单字段 | L131 关联面试 {form.interviewId}<br>L142 评分（1-5） {form.rating}<br>L145 建议 {form.recommendation}<br>L153 优势 {form.strengths}<br>L156 顾虑 {form.concerns}<br>L159 意见 {form.comments} | `modules/talent/recruiting/components/CandidateEvaluationsPanel.vue` |
| 表单字段 | L137 应聘需求 {form.requisitionId}<br>L148 选择面试时间 {form.scheduledAt}<br>L157 面试官 {form.interviewer}<br>L160 时长（分钟） {form.durationMinutes}<br>L163 方式 {form.mode} | `modules/talent/recruiting/components/CandidateInterviewsPanel.vue` |
| 表单字段 | L195 应聘需求 {form.requisitionId}<br>L207 基本薪资（最小单位） {form.baseSalaryMinor}<br>L210 币种 {form.salaryCurrency}<br>L213 预计入职日期 {form.startDate}<br>L238 选择目标组织单元 {acceptForm.orgUnitId}<br>L246 员工编号 {acceptForm.employeeNo}<br>L249 入职日期 {acceptForm.hireDate} | `modules/talent/recruiting/components/CandidateOffersPanel.vue` |
| 表单字段 | L99 标签 {form.tag}<br>L102 原因（可选） {form.reason}<br>L105 保留至（可选） {form.retentionUntil} | `modules/talent/recruiting/components/CandidateTalentPoolPanel.vue` |
| 页面动作清单 | recruitmentCandidateCommunicationsStore（记录候选人沟通；recruitment.communication.manage；POST /v1/recruitment/candidates/{id}/communications）<br>recruitmentCandidateEvaluationsStore（记录候选人评估；recruitment.evaluation.manage；POST /v1/recruitment/candidates/{id}/evaluations）<br>recruitmentInterviewsStore（安排候选人面试；recruitment.interview.manage；POST /v1/recruitment/candidates/{id}/interviews） | `generated/pageActions.ts` |
| 风险/备注 | 3 个 PageAction 全部通过 ActionGate；8 个 tab 按能力动态出现。Offer/入职案件链接是普通 `<a href>`，会整页刷新。 | 见备注内行号 |

#### 2.6.6 /training — 培训计划

- **Page code / kind**：`training` / `workspace`
- **View**：`modules/talent/training/pages/TrainingWorkspacePage.vue`
- **标题**：路由 meta（浏览器 title）=「培训计划」；实际 H1=「培训工作台」
- **权限**：路由页面 capability=`training.program.read`；UI business permission=`talent.training`；PageAction=15 个；菜单=培训管理/培训计划 #125
- **标签页/视图**：9 个：计划/课程/场次/报名/签到/考试/反馈/档案/报表（TrainingWorkspacePage.vue:41-49）；场次操作中心为嵌套抽屉

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L350 刷新（@click=load \| :disabled=loading）<br>L351 新建培训项目（@click=openCreate \| v-if=session.uiCan('talent.training', 'create') && canManagePr…） | `modules/talent/training/pages/TrainingWorkspacePage.vue` |
| 页面操作 | L127 取消（@click=close \| :disabled=submitting === true）<br>L128 保存（@click=submit） | `modules/talent/training/components/TrainingProgramDrawer.vue` |
| 页面操作 | L137 新建计划（@click=openCreate \| v-if=canManage）<br>L186 取消（@click=formOpen = false）<br>L188 保存（@click=submit） | `modules/talent/training/components/TrainingPlansPanel.vue` |
| 页面操作 | L202 新建课程（@click=openCreate \| v-if=canManage）<br>L242 编辑（@click=openEdit(row as unknown as TrainingCourse) \| v-if=canManage）<br>L251 停用（@click=archive(row as unknown as TrainingCourse) \| v-if=canManage && row.status === DISPLAY_CODES.userStatus.acti…）<br>L281 取消（@click=drawerOpen = false）<br>L282 保存（@click=submit） | `modules/talent/training/components/TrainingCoursesPanel.vue` |
| 页面操作 | L240 新建场次（@click=openCreate \| v-if=canManage; :disabled=programId === null）<br>L295 操作中心（@click=emit('open-session', row as unknown as TrainingSess…）<br>L298 编辑（@click=openEdit(row as unknown as TrainingSession) \| v-if=canManage）<br>L301 结束（@click=finish(row as unknown as TrainingSession, 'COMPLETE… \| v-if=canManage && row.status === 'SCHEDULED'）<br>L310 取消（@click=finish(row as unknown as TrainingSession, 'CANCELLE… \| v-if=canManage && row.status === 'SCHEDULED'）<br>L350 取消（@click=formOpen = false）<br>L351 保存（@click=submit） | `modules/talent/training/components/TrainingSessionsPanel.vue` |
| 页面操作 | L253 报名（@click=openEnroll \| v-if=canRead）<br>L312 取消（@click=enrollOpen = false）<br>L314 确认报名（@click=submitEnrollment）<br>L343 取消（@click=completeOpen = false）<br>L345 确认登记（@click=submitCompletion）<br>L359 返回（@click=cancelOpen = false）<br>L360 确认取消报名（@click=submitCancel） | `modules/talent/training/components/TrainingEnrollmentPanel.vue` |
| 页面操作 | L72 {row.employeeName}（href=`/hr/employees/${row.employmentId}`）<br>L88 登记完成（@click=emit('complete', row as unknown as EnrollmentDispla… \| :disabled=completionReason(row as unknown as EnrollmentDisplayRow) …）<br>L106 取消报名（@click=emit('cancel', row as unknown as EnrollmentDisplayR… \| :disabled=cancelReason(row as unknown as EnrollmentDisplayRow) !== …） | `modules/talent/training/components/TrainingEnrollmentTable.vue` |
| 页面操作 | L144 登记签到（@click=openCreate \| v-if=canManage）<br>L222 取消（@click=formOpen = false）<br>L224 保存（@click=submit） | `modules/talent/training/components/TrainingCheckinPanel.vue` |
| 页面操作 | L227 新建考试（@click=openCreate \| v-if=canManage; :disabled=sessionId === null）<br>L283 发布（@click=publish(row as unknown as TrainingExam)）<br>L292 提交成绩（@click=openAttempt(row as unknown as TrainingExam)）<br>L333 关闭（@click=attemptOpen = false）<br>L334 提交成绩（@click=submitAttempt）<br>L349 取消（@click=formOpen = false）<br>L351 保存（@click=submit） | `modules/talent/training/components/TrainingExamPanel.vue` |
| 页面操作 | L152 追加反馈（@click=openCreate \| v-if=canManage）<br>L212 取消（@click=formOpen = false）<br>L214 追加（@click=submit） | `modules/talent/training/components/TrainingFeedbackPanel.vue` |
| 页面操作 | L134 导出（@click=exportRecords \| v-if=canRead; :disabled=exporting） | `modules/talent/training/components/TrainingRecordsPanel.vue` |
| 页面操作 | L108 关闭（@click=cancel） | `modules/talent/training/components/SessionOperationDrawer.vue` |
| 搜索/筛选字段 | L392 培训项目 {programFilter}<br>L401 项目关联的计划由课程与场次事实派生 {selectedProgram?.code ?? ''} | `modules/talent/training/pages/TrainingWorkspacePage.vue` |
| 表单字段 | L86 项目编码 {draft.code}<br>L95 项目名称 {draft.title}<br>L104 默认容量 {draft.defaultCapacity} | `modules/talent/training/components/TrainingProgramDrawer.vue` |
| 表单字段 | L178 计划编码 {draft.code}<br>L179 计划名称 {draft.title}<br>L180 年度<br>L181 预算（整数分）<br>L182 币种 {draft.currency} | `modules/talent/training/components/TrainingPlansPanel.vue` |
| 表单字段 | L267 课程编码 {draft.code}<br>L268 课程名称 {draft.title}<br>L269 讲师 {draft.instructor}<br>L271 交付形式 {draft.deliveryMode}<br>L275 时长（分钟）<br>L276 成本（整数分）<br>L277 资源说明 {draft.materials} | `modules/talent/training/components/TrainingCoursesPanel.vue` |
| 表单字段 | L328 关联课程 {draft.courseId}<br>L334 开始日期 {draft.startsOn}<br>L337 结束日期 {draft.endsOn}<br>L340 开始时间 {draft.startsAt}<br>L343 结束时间 {draft.endsAt}<br>L345 容量<br>L346 地点 {draft.location} | `modules/talent/training/components/TrainingSessionsPanel.vue` |
| 表单字段 | L301 选择报名员工 {enrollEmployeeId}<br>L329 完成结果 {completeResult}<br>L336 选择完成日期 {completeDate}<br>L338 考试分数（0–100，可留空） {completeScore}<br>L339 本人实际出席 {completeAttended}<br>L355 取消原因 {cancelReason} | `modules/talent/training/components/TrainingEnrollmentPanel.vue` |
| 表单字段 | L208 选择已报名员工 {employmentId}<br>L216 签到时间 {checkedInAt}<br>L217 签退时间 {checkedOutAt} | `modules/talent/training/components/TrainingCheckinPanel.vue` |
| 表单字段 | L310 请选择本场次有效报名 {attemptDraft.enrollmentId}<br>L325 得分 {attemptDraft.score}<br>L341 考试编码 {draft.code}<br>L342 考试名称 {draft.title}<br>L343 及格分<br>L344 满分<br>L345 保存后立即发布 {draft.publish} | `modules/talent/training/components/TrainingExamPanel.vue` |
| 表单字段 | L202 报名记录 {draft.enrollmentId}<br>L207 评分（1–5，可留空） {draft.rating}<br>L208 反馈内容 {draft.comments} | `modules/talent/training/components/TrainingFeedbackPanel.vue` |
| 搜索/筛选字段 | L162 筛选培训档案员工 {employmentFilter} | `modules/talent/training/components/TrainingRecordsPanel.vue` |
| 行内/其他字段 | L215 {field} {exportFields.includes(field)} | `modules/talent/training/components/TrainingRecordsPanel.vue` |
| 页面动作清单 | training.courses.update（更新培训课程；training.course.manage；PATCH /v1/training/courses/{id}）<br>training.enrollments.cancel（取消培训报名；training.enrollment.manage；POST /v1/training/enrollments/{id}/cancel）<br>training.exam.attempt（提交培训考试；training.exam.manage；POST /v1/training/exams/{id}/attempts）<br>training.program.create（新建培训项目；training.program.manage；POST /v1/training/programs）<br>training.programs.update（更新培训项目；training.program.manage；PATCH /v1/training/programs/{id}）<br>training.sessions.update（更新培训场次；training.session.manage；PATCH /v1/training/sessions/{id}）<br>trainingCoursesStore（新增培训课程；training.course.manage；POST /v1/training/courses）<br>trainingEnrollmentsComplete（完成培训报名；training.completion.manage；POST /v1/training/enrollments/{id}/complete）<br>trainingEnrollmentsStore（新增培训报名；training.enrollment.manage；POST /v1/training/enrollments）<br>trainingExamsPublish（发布培训考试；training.exam.manage；POST /v1/training/exams/{id}/publish）<br>trainingExamsStore（新增培训考试；training.exam.manage；POST /v1/training/exams）<br>trainingFeedbackStore（提交培训反馈；training.feedback.manage；POST /v1/training/feedback）<br>trainingPlansStore（新增培训计划；training.plan.manage；POST /v1/training/plans）<br>trainingSessionCheckinsStore（培训签到；training.checkin.manage；POST /v1/training/sessions/{id}/checkins）<br>trainingSessionsStore（新增培训场次；training.session.manage；POST /v1/training/sessions） | `generated/pageActions.ts` |
| 风险/备注 | 15 个 PageAction 中 9 个字面绑定；计划/课程/场次使用 `v-model.number`（模型表达式提取不完整），不改变字段存在性。SessionOperationDrawer 是嵌套操作中心。 | 见备注内行号 |

### 2.7 平台治理

#### 2.7.1 /account — 登录与账号安全

- **Page code / kind**：`account` / `governance`
- **View**：`modules/platform/pages/AccountSecurityPage.vue`
- **标题**：路由 meta（浏览器 title）=「登录与账号安全」；实际 H1=「登录与账号安全」
- **权限**：路由页面 capability=`iam.session.manage`；UI business permission=—；PageAction=6 个；菜单=系统管理/登录与账号安全 #101
- **标签页/视图**：无 tab；账号资料/登录会话/MFA 3 个区块

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L271 修改密码（@click=passwordOpen = true \| :disabled=!session.can('iam.session.manage')）<br>L274 刷新（@click=loadAll）<br>L395 我已保存恢复码（@click=recoveryCodes = []）<br>L412 确认绑定（@click=confirmEnrollment）<br>L415 取消（@click=enrollment = null \| :disabled=confirming）<br>L425 启用多因素认证（@click=beginEnrollment \| v-if=!mfaStatus.enrolled; :disabled=!canManageMfa）<br>L435 停用多因素认证（@click=showDisable = !showDisable \| :disabled=!canManageMfa）<br>L464 确认停用（@click=submitDisable）<br>L467 取消（@click=showDisable = false \| :disabled=disabling） | `modules/platform/pages/AccountSecurityPage.vue` |
| 页面操作 | L223 取消（@click=close \| :disabled=submitting）<br>L224 保存新密码（native-type=submit \| :disabled=!canSubmit）<br>L231 重新登录（@click=emit('reauth') \| v-if=step === 'done'）<br>L234 取消（@click=close \| :disabled=submitting） | `modules/platform/components/ChangePasswordDialog.vue` |
| 页面操作 | L53 退出全部会话（@click=emit('revokeAll') \| v-if=sessions.length > 0 && canManage）<br>L78 重试（@click=emit('retry')）<br>L87 {showOtherSessions ? '收起其他会话' : `展开其他会话（${otherSessionCount}）`}（@click=showOtherSessions = !showOtherSessions \| v-if=otherSessionCount > 0）<br>L117 {session.current ? '退出此会话' : '撤销会话'}（@click=emit('revoke', session) \| v-if=canManage; :disabled=revokingId !== null） | `modules/platform/components/SessionList.vue` |
| 行内/其他字段 | L403 动态验证码 {enrollmentCode}<br>L451 验证方式 {disableFactorType}<br>L455 停用验证码 {disableCode} | `modules/platform/pages/AccountSecurityPage.vue` |
| 表单字段 | L181 当前密码 {form.currentPassword}<br>L195 新密码 {form.newPassword}<br>L209 确认新密码 {form.confirmation} | `modules/platform/components/ChangePasswordDialog.vue` |
| 页面动作清单 | account.mfa.confirm（确认动态口令；iam.session.manage；POST /v1/auth/mfa/totp/confirm）<br>account.mfa.disable（停用双因素认证；iam.session.manage；POST /v1/auth/mfa/totp/disable）<br>account.mfa.enroll（绑定动态口令；iam.session.manage；POST /v1/auth/mfa/totp/enroll）<br>account.password.change（修改登录密码；iam.session.manage；POST /v1/auth/password）<br>account.sessions.revoke（撤销会话；iam.session.manage；DELETE /v1/auth/sessions/{id}）<br>account.sessions.revoke.all（退出全部会话；iam.session.manage；POST /v1/auth/logout-all） | `generated/pageActions.ts` |
| 风险/备注 | 6 个 PageAction 均未按 action-key 绑定，全部依赖 `iam.session.manage`；AppShell 账户菜单的 MFA 入口被 `mfaEnabled = false` 硬隐藏（AppShell.vue:99,467），但 `/account` 内仍有 MFA 管理区。 | 见备注内行号 |

#### 2.7.2 /system/users — 用户管理

- **Page code / kind**：`system-users` / `governance`
- **View**：`modules/platform/pages/SystemUsersPage.vue`
- **标题**：路由 meta（浏览器 title）=「用户管理」；实际 H1=「用户与角色」
- **权限**：路由页面 capability=`iam.user.read`；UI business permission=`platform.system-users`；PageAction=7 个；菜单=系统管理/用户管理 #102
- **标签页/视图**：无 tab；用户表 + 新增/编辑/重置密码/角色分配/权限预览 5 类抽屉/对话框

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L478 新增用户（@click=openCreate）<br>L570 分配角色（@click=openRoleDrawer(row as PlatformRow)）<br>L579 权限预览（@click=openPreview(row as PlatformRow) \| v-if=canRead）<br>L589 编辑（@click=openEdit(row as PlatformRow)）<br>L599 停用（@click=askDisable(row as PlatformRow) \| v-if=rowText(row as PlatformRow, 'status', '') === DISPLAY_COD…）<br>L611 启用（@click=askEnable(row as PlatformRow) \| v-if=([DISPLAY_CODES.userStatus.locked, DISPLAY_CODES.userStat…）<br>L622 重置密码（@click=openResetPassword(row as PlatformRow)）<br>L633 撤销全部会话（@click=askRevokeSessions(row as PlatformRow)）<br>L669 关闭（@click=cancel）<br>L693 取消（@click=cancel \| :disabled=confirmBusy）<br>L694 确认（@click=confirm） | `modules/platform/pages/SystemUsersPage.vue` |
| 页面操作 | L466 刷新授权（@click=loadBindings \| v-if=loadFailed）<br>L493 {row.binding_id ? '撤销' : '移除'}（@click=removeBinding($index) \| :disabled=submitting）<br>L530 取消（@click=sodConfirmationOpen = false \| :disabled=submitting）<br>L531 确认风险并保存（@click=confirmSodRisk） | `modules/platform/components/UserRoleDrawer.vue` |
| 页面操作 | L218 重试（@click=emit('retry')） | `modules/platform/components/UserPermissionPreview.vue` |
| 搜索/筛选字段 | L516 用户名、显示名称或邮箱 {search}<br>L519 状态 {filters.status}<br>L527 角色 {filters.roleCode} | `modules/platform/pages/SystemUsersPage.vue` |
| 表单字段 | L687 至少 3 个字符 {statusReason} | `modules/platform/pages/SystemUsersPage.vue` |
| 表单字段 | L194 例如 demo.hr {form.username}<br>L208 可选，用于登录通知 {form.email}<br>L223 例如 王小明 {form.displayName}<br>L237 初始密码 * {form.password}<br>L258 选择要绑定任职的员工 {form.employmentId} | `modules/platform/components/UserCreateDialog.vue` |
| 表单字段 | L432 搜索并选择要分配的角色 {selectedRoles}<br>L517 至少 3 个字符 {reason} | `modules/platform/components/UserRoleDrawer.vue` |
| 表格内字段 | L478 有效期起（UTC） {row.valid_from}<br>L483 有效期止（UTC，不含） {row.valid_to ?? ''} | `modules/platform/components/UserRoleDrawer.vue` |
| 表单字段 | L65 用户名 {props.user?.username ?? ''}<br>L66 显示名称 {form.display_name}<br>L67 邮箱 {form.email}<br>L68 至少 3 个字符 {form.reason} | `modules/platform/components/UserEditDialog.vue` |
| 表单字段 | L70 新密码 {form.new_password}<br>L71 确认新密码 {form.confirm_password}<br>L72 至少 3 个字符 {form.reason} | `modules/platform/components/UserResetPasswordDialog.vue` |
| 页面动作清单 | system.users.assign.roles（分配角色；iam.user.assign-roles；PUT /v1/users/{id}/role-bindings）<br>system.users.create（新增用户；iam.user.create；POST /v1/users）<br>system.users.disable（停用用户；iam.user.disable；POST /v1/users/{id}/disable）<br>system.users.edit（编辑用户；iam.user.update；PATCH /v1/users/{id}）<br>system.users.enable（启用用户；iam.user.update；POST /v1/users/{id}/enable）<br>system.users.reset-password（重置密码；iam.user.reset-password；POST /v1/users/{id}/reset-password）<br>system.users.revoke-sessions（撤销全部会话；iam.user.revoke-session；POST /v1/users/{id}/revoke-sessions） | `generated/pageActions.ts` |
| 风险/备注 | 7 个 PageAction 中 5 个字面出现；新增用户/分配角色依赖 UI 权限与 capability。新增/编辑/重置密码对话框使用 FormDialog 默认底部确认，未逐实例计入页面模板操作数。 | 见备注内行号 |

#### 2.7.3 /system/roles — 角色管理

- **Page code / kind**：`system-roles` / `governance`
- **View**：`modules/platform/pages/SystemRolesPage.vue`
- **标题**：路由 meta（浏览器 title）=「角色管理」；实际 H1=「角色工作台」
- **权限**：路由页面 capability=`iam.role.read`；UI business permission=`platform.system-roles`；PageAction=8 个；菜单=系统管理/角色管理 #103
- **标签页/视图**：无路由 tab；角色授权抽屉含页面树/动作矩阵/UI 权限树/范围/字段策略分区

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L261 刷新（@click=load \| :disabled=loading）<br>L262 新增角色（@click=openCreate）<br>L271 重试（@click=refreshSessionPermissions）<br>L284 {rowText(row, 'name')}（@click=openAuthorization(row as PlatformRow)）<br>L294 查看（@click=openAuthorization(row as PlatformRow)）<br>L295 编辑（@click=openEdit(row as PlatformRow) \| v-if=!isProtected(row as PlatformRow) && (row.actions as Platf…）<br>L296 授权（@click=openAuthorization(row as PlatformRow)）<br>L298 更多（dropdown trigger）<br>L300 分配用户（@click=openMembers(row as PlatformRow) \| :disabled=isProtected(row as PlatformRow) \|\| (row.actions as Platfo…）<br>L301 复制（@click=openCopy(row as PlatformRow)）<br>L302 停用（@click=askDisable(row as PlatformRow) \| v-if=rowText(row as PlatformRow, 'status') === 'ACTIVE' && !is…）<br>L303 恢复（@click=askActivate(row as PlatformRow) \| v-if=['DRAFT', 'DISABLED'].includes(rowText(row as PlatformRow…）<br>L304 删除（@click=openDelete(row as PlatformRow) \| v-if=!isProtected(row as PlatformRow) && (row.actions as Platf…）<br>L323 取消（@click=cancel \| :disabled=isLoading）<br>L323 {formMode === 'copy' ? '复制角色' : formMode === 'edit' ? '保存' : '创建角色'}（@click=confirm \| :disabled=formMode === 'copy' ? !allowed('system.roles.copy') : for…）<br>L336 取消（@click=confirmDelete = false \| :disabled=deleting）<br>L336 确认删除（@click=removeRole） | `modules/platform/pages/SystemRolesPage.vue` |
| 页面操作 | L546 重试读取（@click=load）<br>L575 范围与字段（@click=editingNode = editingNode === nodeId ? '' : nodeId）<br>L602 保留页面（@click=pageRemovalPrompt = false; pendingRemoval = null）<br>L602 移除页面并清除动作（@click=confirmPageRemoval）<br>L605 取消（@click=highRiskDialogOpen = false）<br>L605 确认继续（@click=acceptHighRisk）<br>L612 保留授权（@click=actionRemovalOpen = false）<br>L612 确认撤销（@click=actionRemoval && removeCapability(actionRemoval.cap…）<br>L617 继续编辑（@click=diffOpen = false \| :disabled=saving）<br>L617 确认原子保存（@click=confirmSave \| :disabled=saving）<br>L621 关闭（@click=cancel \| :disabled=saving）<br>L621 保存授权（@click=requestSave \| v-if=props.editable !== false; :disabled=!loaded \|\| !authorizationSnapshotReady \|\| saving） | `modules/platform/components/RoleAuthorizationDrawer.vue` |
| 页面操作 | L50 全选低风险动作（@click=selectAll \| :disabled=props.disabled） | `modules/platform/components/RoleActionMatrix.vue` |
| 页面操作 | L256 清空分支（@click=clearCascade(data) \| v-if=['DIRECTORY', 'PAGE', 'DETAIL', 'PERMISSION'].includes(da…; :disabled=props.disabled） | `modules/platform/components/RoleUiPermissionTree.vue` |
| 页面操作 | L119 增加范围（@click=emit('add-anchor', row.capability) \| v-if=canAddRange()） | `modules/platform/components/RoleScopeEditor.vue` |
| 页面操作 | L370 加入待保存变更（@click=addMember）<br>L400 更新有效期（@click=queueValidityUpdate(row as MemberBinding)）<br>L401 撤销（@click=queueRevoke(row as MemberBinding)）<br>L413 移除（@click=removePending(index)）<br>L434 关闭（@click=close \| :disabled=saving）<br>L435 保存成员变更（@click=save \| v-if=props.editable; :disabled=!canSave） | `modules/platform/components/RoleMembersDrawer.vue` |
| 搜索/筛选字段 | L277 搜索名称、稳定编号或用途 {query.keyword}<br>L278 全部状态 {query.status}<br>L279 全部类型 {query.kind} | `modules/platform/pages/SystemRolesPage.vue` |
| 表单字段 | L318 例如 HR_SPECIALIST {form.code}<br>L319 角色名称 {form.name}<br>L320 用途说明 {form.purpose}<br>L321 是否临时 {form.temporary}<br>L321 有效期至 {form.expires_at}<br>L321 状态 {form.status}<br>L331 停用原因 {lifecycleReason} | `modules/platform/pages/SystemRolesPage.vue` |
| 行内/其他字段 | L174 搜索页面或动作 {query}<br>L185 未标注 {directoryStates.get(data.id) === 'true'}<br>L197 {data.label} {selectedPages.has(data.page.page_code)}<br>L215 {data.label} {selectedPages.has(data.pageCode) && selectedCapabilities.has(data.action.capability)} | `modules/platform/components/RolePageTree.vue` |
| 表格内字段 | L52 动作 {countOf(row.capability) > 0} | `modules/platform/components/RoleActionMatrix.vue` |
| 行内/其他字段 | L234 搜索业务页面或操作 {query}<br>L247 {data.label} {nodeState(data) === 'checked' \|\| nodeState(data) === 'mixed'}<br>L274 {pageLabel(pageCode)} {pageSelected(pageCode) \|\| pageOperationCount(pageCode) > 0}<br>L280 {operationLabel(entry.key, operation.key)} {has(entry.key, operation.key)} | `modules/platform/components/RoleUiPermissionTree.vue` |
| 表格内字段 | L93 范围类型 {row.anchor_type}<br>L97 模式 {modeOf(row)}<br>L110 范围对象 {row.anchor_id ?? null}<br>L111 范围对象 {row.anchor_id ?? null}<br>L112 范围对象 {row.anchor_id ?? null} | `modules/platform/components/RoleScopeEditor.vue` |
| 表格内字段 | L44 字段档位 {profileOf(row)} | `modules/platform/components/RoleFieldPolicyEditor.vue` |
| 表单字段 | L344 输入账号、显示名称或邮箱搜索 {selectedUserId}<br>L358 生效日期 {addValidFrom}<br>L361 截止日期（不含） {addValidTo}<br>L416 变更原因 {reason} | `modules/platform/components/RoleMembersDrawer.vue` |
| 表格内字段 | L392 有效期 {validityDrafts[row.binding_id]?.valid_from ?? row.valid_from}<br>L393 有效期 {validityDrafts[row.binding_id]?.valid_to ?? row.valid_to ?? ''} | `modules/platform/components/RoleMembersDrawer.vue` |
| 页面动作清单 | system.roles.activate（启用角色；iam.role.update；POST /v1/roles/{id}/activate）<br>system.roles.copy（复制角色；iam.role.copy；POST /v1/roles/{id}/copy）<br>system.roles.create（新增角色；iam.role.create；POST /v1/roles）<br>system.roles.delete（删除角色；iam.role.delete；DELETE /v1/roles/{id}）<br>system.roles.disable（停用角色；iam.role.update；POST /v1/roles/{id}/disable）<br>system.roles.members（维护角色成员；iam.user.assign-roles；POST /v1/roles/{id}/member-changes）<br>system.roles.rename（重命名角色；iam.role.update；PATCH /v1/roles/{id}）<br>system.roles.save-authorization（保存角色授权；iam.role.authorize；PUT /v1/roles/{id}/authorization） | `generated/pageActions.ts` |
| 风险/备注 | 8 个 PageAction 全部字面出现；角色动作矩阵、页面树、UI 权限树、范围和字段策略都是动态授权表单，静态字段计数不能覆盖运行时行数。 | 见备注内行号 |

#### 2.7.4 /system/pages — 页面管理

- **Page code / kind**：`system-pages` / `governance`
- **View**：`modules/platform/pages/SystemPagePermissionWorkspace.vue`
- **标题**：路由 meta（浏览器 title）=「页面管理」；实际 H1=「页面与权限」
- **权限**：路由页面 capability=`iam.page.read`；UI business permission=`platform.system-pages`、`platform.page-ui-permissions`；PageAction=8 个；菜单=系统管理/页面管理 #104
- **标签页/视图**：无路由 tab；页面目录与条件显示的关联权限表；/system/pages/:pageCode/permissions 为子路由

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L594 刷新（@click=refreshAfterMutation \| :disabled=loading）<br>L595 新增目录（@click=openCreateDirectory \| v-if=canCreate）<br>L603 新增页面（@click=openCreatePage \| v-if=canCreate）<br>L611 同步资源（@click=previewSync \| v-if=canSync）<br>L676 重试（@click=load \| v-if=loadError）<br>L737 编辑（@click=openEdit(row) \| v-if=canUpdate）<br>L746 更改权限（@click=openPermissions(row) \| v-if=canBindPermissions && canReadPermissions && canReadUiPerm…）<br>L755 发布（@click=publish(row) \| v-if=canPublish && (row.state === 'DRAFT' \|\| row.state === 'DI…）<br>L764 停用（@click=askDisable(row) \| v-if=canDisable && row.state === 'ACTIVE'）<br>L774 删除草稿（@click=askDelete(row) \| v-if=canDelete && row.state === 'DRAFT'）<br>L815 取消（@click=pendingDisable = null）<br>L816 确认停用（@click=confirmDisable）<br>L829 取消（@click=pendingDelete = null）<br>L830 确认（@click=confirmDelete）<br>L849 取消（@click=syncOpen = false \| :disabled=syncLoading）<br>L850 应用同步（@click=applySync \| :disabled=syncLoading \|\| syncPreview === null） | `modules/platform/pages/SystemPagesPage.vue` |
| 页面操作 | L281 取消（@click=close \| :disabled=props.saving）<br>L282 保存（@click=submit \| :disabled=props.saving \|\| form.name.trim() === '' \|\| (props.mode ==…） | `modules/platform/components/PageEditDrawer.vue` |
| 页面操作 | L628 {props.canViewAll === false ? '关闭关联权限' : '查看全部权限'}（@click=emit('clear-related-page') \| v-if=props.relatedPage）<br>L629 刷新（@click=load \| :disabled=loading）<br>L630 新增权限（@click=openCreatePermission \| v-if=session.uiCan('platform.system-permissions', 'create') &&…）<br>L691 重试（@click=load \| v-if=loadError）<br>L762 详情（@click=openDetail(row)）<br>L766 {canUpdate ? '编辑' : '调整归属'}（@click=openEdit(row) \| v-if=canUpdate \|\| canBindPage）<br>L776 关联页面（@click=openBindPage(row) \| v-if=session.uiCan('platform.system-permissions', 'update') &&…）<br>L785 角色（@click=openRoles(row)）<br>L788 停用（@click=askRetire(row) \| v-if=session.uiCan('platform.system-permissions', 'deactivate'…）<br>L797 恢复（@click=activate(row) \| v-if=session.uiCan('platform.system-permissions', 'activate') …）<br>L807 删除草稿（@click=askDeleteDraft(row) \| v-if=canDelete && row.state === 'DRAFT'）<br>L834 收起详情（@click=detail = null \| :disabled=detailLoading）<br>L898 重试（@click=loadBindPageOptions \| v-if=bindPageError）<br>L916 取消（@click=bindPageOpen = false）<br>L917 打开页面权限（@click=confirmBindPage \| v-if=session.uiCan('platform.system-permissions', 'create'); :disabled=bindPageCode === ''）<br>L946 取消（@click=pendingRetire = null）<br>L947 确认停用（@click=confirmRetire \| v-if=session.uiCan('platform.system-permissions', 'deactivate')）<br>L960 取消（@click=pendingDelete = null）<br>L962 确认删除（@click=confirmDeleteDraft \| v-if=session.uiCan('platform.system-permissions', 'delete')）<br>L976 关闭（@click=roleOpen = false） | `modules/platform/pages/SystemPermissionsPage.vue` |
| 页面操作 | L501 保存业务权限（@click=saveUi \| v-if=props.canWrite; :disabled=!uiDirty \|\| uiLoading）<br>L531 {uiCollapsed ? '显示兼容能力关系（管理员）' : '收起兼容能力关系'}（@click=uiCollapsed = !uiCollapsed）<br>L565 确认移除并重试（@click=confirmOrphanRemoval）<br>L595 移除（@click=toggle(action.action_key) \| v-if=props.canWrite && !isReadOnlyHistory(action.action_key)）<br>L626 {selectedSet.has(action.action_key) ? '已关联' : '添加'}（@click=toggle(action.action_key) \| v-if=props.canWrite; :disabled=selectedSet.has(action.action_key) \|\| action.allowed === …）<br>L654 关闭（@click=close \| :disabled=saving）<br>L655 保存权限关系（@click=save \| v-if=props.canWrite; :disabled=saving \|\| detail === null \|\| orphanConfirmation !== null） | `modules/platform/components/PagePermissionDrawer.vue` |
| 页面操作 | L159 取消（@click=close \| :disabled=props.saving）<br>L160 创建权限草稿（@click=submit \| :disabled=props.saving \|\| form.code === '' \|\| form.name.trim() === …） | `modules/platform/components/PermissionCreateDialog.vue` |
| 页面操作 | L313 重新读取关系（@click=loadRelations \| v-if=relationError; :disabled=moveWorking）<br>L329 预览归属变更（@click=previewMove \| v-if=target; :disabled=moveConflict）<br>L336 确认调整归属（@click=commitMove \| :disabled=movePreview.blockers.length > 0）<br>L344 取消（@click=cancel \| :disabled=props.saving \|\| moveWorking）<br>L345 保存（@click=submit \| v-if=props.canEditMetadata; :disabled=props.saving \|\| moveWorking \|\| form.name.trim() === ''） | `modules/platform/components/PermissionEditDialog.vue` |
| 搜索/筛选字段 | L643 页面名称 {filters.name as string}<br>L646 类型 {filters.type as string}<br>L654 状态 {filters.state as string}<br>L662 菜单显示 {filters.menu_visible as string}<br>L668 所属目录 {filters.parent as string}<br>L671 模块/权限编码 {filters.module as string} | `modules/platform/pages/SystemPagesPage.vue` |
| 行内/其他字段 | L789 显示管理员技术详情 {technicalOpen} | `modules/platform/pages/SystemPagesPage.vue` |
| 表单字段 | L191 从已编译、已注册的页面资源中选择 {form.resource}<br>L217 中文名称 {form.name}<br>L227 根目录 {form.parentId}<br>L245 排序 {form.sortOrder}<br>L255 Element Plus 图标名 {form.icon}<br>L264 菜单显示 {form.menuVisible}<br>L269 说明 {form.description} | `modules/platform/components/PageEditDrawer.vue` |
| 搜索/筛选字段 | L661 中文名称 {filters.name as string}<br>L664 权限编码 {filters.code as string}<br>L667 模块 {filters.module as string}<br>L670 动作类型 {filters.action as string}<br>L673 状态 {filters.state as string}<br>L681 风险 {filters.risk as string} | `modules/platform/pages/SystemPermissionsPage.vue` |
| 行内/其他字段 | L823 显示管理员技术详情 {technicalOpen} | `modules/platform/pages/SystemPermissionsPage.vue` |
| 表单字段 | L899 按名称或编号搜索页面 {bindPageCode} | `modules/platform/pages/SystemPermissionsPage.vue` |
| 表单字段 | L513 {operation.label} 已退役 {operation.role_usage_count} 个角色正在使用 {uiSelectedSet().has(permission.permission_key + '\|' + operation.operation_key)}<br>L611 搜索动作或能力 {search} | `modules/platform/components/PagePermissionDrawer.vue` |
| 表单字段 | L106 从编译页面合同或注册资源中选择 {form.code}<br>L127 权限中文名称 {form.name}<br>L137 模块编码 {form.module}<br>L146 说明为何从编译合同登记此权限草稿 {form.reason} | `modules/platform/components/PermissionCreateDialog.vue` |
| 表单字段 | L260 中文名称 {form.name}<br>L270 模块编码（仅中文元数据） {form.module}<br>L279 中文说明 {form.description}<br>L318 选择当前归属 {sourceKey}<br>L323 选择可承接该动作的页面 {targetKey} | `modules/platform/components/PermissionEditDialog.vue` |
| 页面动作清单 | system.pages.configure-permissions（配置页面权限；iam.page.bind-permission；PUT /v1/system/pages/{pageCode}/permissions）<br>system.pages.create（新增页面节点；iam.page.create；POST /v1/system/pages）<br>system.pages.delete（删除或退役页面；iam.page.delete；DELETE /v1/system/pages/{pageCode}）<br>system.pages.disable（停用页面；iam.page.disable；POST /v1/system/pages/{pageCode}/disable）<br>system.pages.publish（发布页面；iam.page.publish；POST /v1/system/pages/{pageCode}/publish）<br>system.pages.sync（同步页面资源；iam.page.sync；POST /v1/system/pages/sync）<br>system.pages.ui-permissions.manage（维护页面业务权限；iam.page.bind-permission；PUT /v1/system/pages/{pageCode}/ui-permissions）<br>system.pages.update（编辑页面元数据；iam.page.update；PATCH /v1/system/pages/{pageCode}） | `generated/pageActions.ts` |
| 风险/备注 | `SystemPagePermissionWorkspace` 同时条件渲染 SystemPagesPage + SystemPermissionsPage；按页面依赖聚合时会把两块面板的操作/字段重复计入。正常只有具备对应页面权限的面板显示。 | 见备注内行号 |

#### 2.7.5 /system/permissions — 权限管理

- **Page code / kind**：`system-permissions` / `governance`
- **View**：`modules/platform/pages/SystemPermissionWorkspaceEntry.vue`
- **标题**：路由 meta（浏览器 title）=「权限管理」；实际 H1=「页面与权限」
- **权限**：路由页面 capability=`iam.permission.read`；UI business permission=`platform.system-permissions`；PageAction=6 个；菜单=系统管理/权限管理 #105
- **标签页/视图**：无路由 tab；权限目录与条件显示的页面面板；同 composite 组件

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L594 刷新（@click=refreshAfterMutation \| :disabled=loading）<br>L595 新增目录（@click=openCreateDirectory \| v-if=canCreate）<br>L603 新增页面（@click=openCreatePage \| v-if=canCreate）<br>L611 同步资源（@click=previewSync \| v-if=canSync）<br>L676 重试（@click=load \| v-if=loadError）<br>L737 编辑（@click=openEdit(row) \| v-if=canUpdate）<br>L746 更改权限（@click=openPermissions(row) \| v-if=canBindPermissions && canReadPermissions && canReadUiPerm…）<br>L755 发布（@click=publish(row) \| v-if=canPublish && (row.state === 'DRAFT' \|\| row.state === 'DI…）<br>L764 停用（@click=askDisable(row) \| v-if=canDisable && row.state === 'ACTIVE'）<br>L774 删除草稿（@click=askDelete(row) \| v-if=canDelete && row.state === 'DRAFT'）<br>L815 取消（@click=pendingDisable = null）<br>L816 确认停用（@click=confirmDisable）<br>L829 取消（@click=pendingDelete = null）<br>L830 确认（@click=confirmDelete）<br>L849 取消（@click=syncOpen = false \| :disabled=syncLoading）<br>L850 应用同步（@click=applySync \| :disabled=syncLoading \|\| syncPreview === null） | `modules/platform/pages/SystemPagesPage.vue` |
| 页面操作 | L281 取消（@click=close \| :disabled=props.saving）<br>L282 保存（@click=submit \| :disabled=props.saving \|\| form.name.trim() === '' \|\| (props.mode ==…） | `modules/platform/components/PageEditDrawer.vue` |
| 页面操作 | L628 {props.canViewAll === false ? '关闭关联权限' : '查看全部权限'}（@click=emit('clear-related-page') \| v-if=props.relatedPage）<br>L629 刷新（@click=load \| :disabled=loading）<br>L630 新增权限（@click=openCreatePermission \| v-if=session.uiCan('platform.system-permissions', 'create') &&…）<br>L691 重试（@click=load \| v-if=loadError）<br>L762 详情（@click=openDetail(row)）<br>L766 {canUpdate ? '编辑' : '调整归属'}（@click=openEdit(row) \| v-if=canUpdate \|\| canBindPage）<br>L776 关联页面（@click=openBindPage(row) \| v-if=session.uiCan('platform.system-permissions', 'update') &&…）<br>L785 角色（@click=openRoles(row)）<br>L788 停用（@click=askRetire(row) \| v-if=session.uiCan('platform.system-permissions', 'deactivate'…）<br>L797 恢复（@click=activate(row) \| v-if=session.uiCan('platform.system-permissions', 'activate') …）<br>L807 删除草稿（@click=askDeleteDraft(row) \| v-if=canDelete && row.state === 'DRAFT'）<br>L834 收起详情（@click=detail = null \| :disabled=detailLoading）<br>L898 重试（@click=loadBindPageOptions \| v-if=bindPageError）<br>L916 取消（@click=bindPageOpen = false）<br>L917 打开页面权限（@click=confirmBindPage \| v-if=session.uiCan('platform.system-permissions', 'create'); :disabled=bindPageCode === ''）<br>L946 取消（@click=pendingRetire = null）<br>L947 确认停用（@click=confirmRetire \| v-if=session.uiCan('platform.system-permissions', 'deactivate')）<br>L960 取消（@click=pendingDelete = null）<br>L962 确认删除（@click=confirmDeleteDraft \| v-if=session.uiCan('platform.system-permissions', 'delete')）<br>L976 关闭（@click=roleOpen = false） | `modules/platform/pages/SystemPermissionsPage.vue` |
| 页面操作 | L501 保存业务权限（@click=saveUi \| v-if=props.canWrite; :disabled=!uiDirty \|\| uiLoading）<br>L531 {uiCollapsed ? '显示兼容能力关系（管理员）' : '收起兼容能力关系'}（@click=uiCollapsed = !uiCollapsed）<br>L565 确认移除并重试（@click=confirmOrphanRemoval）<br>L595 移除（@click=toggle(action.action_key) \| v-if=props.canWrite && !isReadOnlyHistory(action.action_key)）<br>L626 {selectedSet.has(action.action_key) ? '已关联' : '添加'}（@click=toggle(action.action_key) \| v-if=props.canWrite; :disabled=selectedSet.has(action.action_key) \|\| action.allowed === …）<br>L654 关闭（@click=close \| :disabled=saving）<br>L655 保存权限关系（@click=save \| v-if=props.canWrite; :disabled=saving \|\| detail === null \|\| orphanConfirmation !== null） | `modules/platform/components/PagePermissionDrawer.vue` |
| 页面操作 | L159 取消（@click=close \| :disabled=props.saving）<br>L160 创建权限草稿（@click=submit \| :disabled=props.saving \|\| form.code === '' \|\| form.name.trim() === …） | `modules/platform/components/PermissionCreateDialog.vue` |
| 页面操作 | L313 重新读取关系（@click=loadRelations \| v-if=relationError; :disabled=moveWorking）<br>L329 预览归属变更（@click=previewMove \| v-if=target; :disabled=moveConflict）<br>L336 确认调整归属（@click=commitMove \| :disabled=movePreview.blockers.length > 0）<br>L344 取消（@click=cancel \| :disabled=props.saving \|\| moveWorking）<br>L345 保存（@click=submit \| v-if=props.canEditMetadata; :disabled=props.saving \|\| moveWorking \|\| form.name.trim() === ''） | `modules/platform/components/PermissionEditDialog.vue` |
| 搜索/筛选字段 | L643 页面名称 {filters.name as string}<br>L646 类型 {filters.type as string}<br>L654 状态 {filters.state as string}<br>L662 菜单显示 {filters.menu_visible as string}<br>L668 所属目录 {filters.parent as string}<br>L671 模块/权限编码 {filters.module as string} | `modules/platform/pages/SystemPagesPage.vue` |
| 行内/其他字段 | L789 显示管理员技术详情 {technicalOpen} | `modules/platform/pages/SystemPagesPage.vue` |
| 表单字段 | L191 从已编译、已注册的页面资源中选择 {form.resource}<br>L217 中文名称 {form.name}<br>L227 根目录 {form.parentId}<br>L245 排序 {form.sortOrder}<br>L255 Element Plus 图标名 {form.icon}<br>L264 菜单显示 {form.menuVisible}<br>L269 说明 {form.description} | `modules/platform/components/PageEditDrawer.vue` |
| 搜索/筛选字段 | L661 中文名称 {filters.name as string}<br>L664 权限编码 {filters.code as string}<br>L667 模块 {filters.module as string}<br>L670 动作类型 {filters.action as string}<br>L673 状态 {filters.state as string}<br>L681 风险 {filters.risk as string} | `modules/platform/pages/SystemPermissionsPage.vue` |
| 行内/其他字段 | L823 显示管理员技术详情 {technicalOpen} | `modules/platform/pages/SystemPermissionsPage.vue` |
| 表单字段 | L899 按名称或编号搜索页面 {bindPageCode} | `modules/platform/pages/SystemPermissionsPage.vue` |
| 表单字段 | L513 {operation.label} 已退役 {operation.role_usage_count} 个角色正在使用 {uiSelectedSet().has(permission.permission_key + '\|' + operation.operation_key)}<br>L611 搜索动作或能力 {search} | `modules/platform/components/PagePermissionDrawer.vue` |
| 表单字段 | L106 从编译页面合同或注册资源中选择 {form.code}<br>L127 权限中文名称 {form.name}<br>L137 模块编码 {form.module}<br>L146 说明为何从编译合同登记此权限草稿 {form.reason} | `modules/platform/components/PermissionCreateDialog.vue` |
| 表单字段 | L260 中文名称 {form.name}<br>L270 模块编码（仅中文元数据） {form.module}<br>L279 中文说明 {form.description}<br>L318 选择当前归属 {sourceKey}<br>L323 选择可承接该动作的页面 {targetKey} | `modules/platform/components/PermissionEditDialog.vue` |
| 页面动作清单 | deleteAdminPermissionDraft（删除权限草稿；iam.permission.retire；DELETE /v1/system/permissions/{code}）<br>system.permissions.activate（恢复权限资源；iam.permission.activate；POST /v1/system/permissions/{code}/activate）<br>system.permissions.bind-page（关联页面权限；iam.page.bind-permission；PUT /v1/system/pages/{pageCode}/permissions）<br>system.permissions.create（新增权限资源；iam.permission.create；POST /v1/system/permissions）<br>system.permissions.retire（停用权限资源；iam.permission.retire；POST /v1/system/permissions/{code}/retire）<br>system.permissions.update（编辑权限元数据；iam.permission.update；PATCH /v1/system/permissions/{code}） | `generated/pageActions.ts` |
| 风险/备注 | 同 system-pages：共享 composite 导致聚合数重复；页面实际条件取决于 `iam.page.read`/`iam.permission.read` 与关联权限读取能力。 | 见备注内行号 |

#### 2.7.6 /workflow — 审批流程中心

- **Page code / kind**：`workflow` / `governance`
- **View**：`modules/platform/pages/WorkflowCenterPage.vue`
- **标题**：路由 meta（浏览器 title）=「审批流程中心」；实际 H1=「审批流程中心」
- **权限**：路由页面 capability=`workflow.case.read`；UI business permission=`platform.workflow`；PageAction=4 个；菜单=系统管理/审批流程中心 #108
- **标签页/视图**：5 个视图：我的待办/我发起的/我审批的/抄送我的/模板设置（WorkflowCenterPage.vue:92-96）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L311 刷新（@click=retry \| v-if=!templatesView）<br>L315 {view.label}（@click=changeView(view.key) \| native-type=button）<br>L404 重试（@click=retry）<br>L471 查看详情（to=`/workflow/cases/${row.id}`） | `modules/platform/pages/WorkflowCenterPage.vue` |
| 页面操作 | L196 刷新（@click=load）<br>L197 新建版本（@click=openCreate \| v-if=canManage）<br>L220 重试（@click=load）<br>L298 取消（@click=drawerOpen = false）<br>L299 保存版本（@click=submit） | `modules/platform/workflow/components/WorkflowTemplatePanel.vue` |
| 搜索/筛选字段 | L341 全部状态 {searchDraft.status}<br>L352 全部类型 {searchDraft.type}<br>L364 业务日期 {searchDraft.businessDate} | `modules/platform/pages/WorkflowCenterPage.vue` |
| 表单字段 | L265 例如 leave.request {draft.code}<br>L274 模板名称 * {draft.name}<br>L277 版本号 * {draft.version}<br>L280 状态 {draft.status}<br>L287 节点结构（只读摘要） {draft.nodeSummary}<br>L290 留空表示无生效声明 {draft.effectSummary} | `modules/platform/workflow/components/WorkflowTemplatePanel.vue` |
| 页面动作清单 | workflow.case.decide（处理审批决定；workflow.case.decide；POST /v1/cases/{caseId}/decisions）<br>workflow.case.withdraw（撤回审批事项；workflow.case.create；POST /v1/cases/{id}/withdraw）<br>workflow.effect.retry（重试失效效果；workflow.case.admin；POST /v1/effects/{id}/retry）<br>workflow.template.version.create（新建流程模板版本；workflow.template.manage；POST /v1/workflow/templates） | `generated/pageActions.ts` |
| 风险/备注 | 4 个 PageAction 未按 action-key 绑定；模板设置只在选中模板视图且具备模板管理能力时可见；4 个案例视图 + 模板共 5 个。 | 见备注内行号 |

#### 2.7.7 /workflow/cases/:id — 审批事项详情

- **Page code / kind**：`workflow-case-detail` / `detail` / detailOf=`workflow`
- **View**：`modules/platform/workflow/pages/WorkflowCaseDetailPage.vue`
- **标题**：路由 meta（浏览器 title）=「审批事项详情」；实际 H1=「审批案例详情」
- **权限**：路由页面 capability=`workflow.case.read`；UI business permission=—；PageAction=0 个；菜单=hidden
- **标签页/视图**：无 tab；摘要/时间线/审批决定/效果重试分区

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L438 返回流程中心（to=/workflow）<br>L470 重试（@click=retry）<br>L564 撤回申请（@click=withdrawError = ''; withdrawOpen = true）<br>L614 同意（@click=openDecision('APPROVE') \| :disabled=deciding !== null）<br>L624 退回补充（@click=openDecision('RETURN') \| :disabled=deciding !== null）<br>L634 驳回（@click=openDecision('REJECT') \| :disabled=deciding !== null）<br>L644 提交 {selectedAction === null ? '决定' : decisionActionLabel(selectedAction)}（@click=submitDecision \| :disabled=decisionSubmitDisabled）<br>L696 重试生效（@click=openRetry(effect) \| v-if=canAdmin）<br>L774 取消（@click=withdrawOpen = false）<br>L775 确认撤回（@click=submitWithdraw）<br>L815 取消（@click=retryEffectId = null）<br>L816 提交重试（@click=submitRetry） | `modules/platform/workflow/pages/WorkflowCaseDetailPage.vue` |
| 表单字段 | L588 请说明同意、驳回或退回补充的依据 {comment}<br>L599 直属主管长期休假，由管理员按制度代批 {adminOverrideReason}<br>L763 请说明撤回原因 {withdrawComment}<br>L801 已修复下游服务，按幂等键重试 {retryReason} | `modules/platform/workflow/pages/WorkflowCaseDetailPage.vue` |
| 页面动作清单 | — | `generated/pageActions.ts` |
| 风险/备注 | PageAction 清单为空，但存在撤回/同意/退回/驳回/重试效果 5 类写入口；门控由 capability、服务端 decisionContext 和角色决定，清单缺口。 | 见备注内行号 |

#### 2.7.8 /benefits — 社保公积金与福利

- **Page code / kind**：`benefits` / `governance`
- **View**：`modules/platform/pages/BenefitsPage.vue`
- **标题**：路由 meta（浏览器 title）=「社保公积金与福利」；实际 H1=「社保公积金与福利」
- **权限**：路由页面 capability=`benefit.read`；UI business permission=`benefits.plan`；PageAction=5 个；菜单=系统管理/社保公积金与福利 #110
- **标签页/视图**：4 个：福利方案/参保登记/缴费台账/法定参数（BenefitsPage.vue:46-49；法定参数按权限显示）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L800 刷新（@click=refreshCurrentTab \| :disabled=loading）<br>L860 重试（@click=retry）<br>L911 新增方案版本（@click=planEditorOpen = true）<br>L936 重试（@click=retry）<br>L988 登记参保版本（@click=enrollmentEditorOpen = true）<br>L1013 重试（@click=retry）<br>L1044 冲销（@click=reverseTransactionRow(asBenefitTransactionRow(row)) \| v-if=canManage && row.reverseAvailable）<br>L1065 登记缴费台账（@click=transactionEditorOpen = true）<br>L1095 取消（@click=planEditorOpen = false \| :disabled=saving）<br>L1096 创建方案版本（@click=submitPlan）<br>L1145 取消（@click=enrollmentEditorOpen = false \| :disabled=enrollmentSaving）<br>L1146 登记参保版本（@click=submitEnrollment）<br>L1191 取消（@click=cancel \| :disabled=confirmLoading）<br>L1192 登记缴费台账（@click=submitTransaction \| :disabled=confirmLoading） | `modules/platform/pages/BenefitsPage.vue` |
| 页面操作 | L438 新增参数版本（@click=openEditor \| v-if=canManage）<br>L475 重试（@click=retry）<br>L613 移除第 {index + 1} 级（@click=removeBracket(index)）<br>L641 添加税率级距（@click=addBracket）<br>L650 取消（@click=cancel \| :disabled=saving）<br>L652 登记参数版本（@click=submit） | `modules/platform/components/StatutoryParametersPanel.vue` |
| 搜索/筛选字段 | L968 输入任职编号、方案编号或名称 {enrollmentSearchDraft.enrollmentFilter} | `modules/platform/pages/BenefitsPage.vue` |
| 表单字段 | L1077 例如 SUPPLEMENTARY_MEDICAL {form.code}<br>L1080 方案名称 {form.name}<br>L1083 例如 16 {form.employerRate}<br>L1086 例如 8 {form.employeeRate}<br>L1089 生效日 {form.effectiveFrom}<br>L1092 失效日 {form.effectiveTo}<br>L1111 选择参保员工 {enrollmentForm.employmentId}<br>L1119 福利方案 {enrollmentForm.planId}<br>L1136 0.00 {enrollmentForm.baseYuan}<br>L1139 参保生效日 {enrollmentForm.effectiveFrom}<br>L1142 参保失效日 {enrollmentForm.effectiveTo}<br>L1161 选择台账员工 {transactionEmployeeId}<br>L1169 参保版本 {transactionForm.enrollmentId}<br>L1184 YYYY-MM {transactionForm.period}<br>L1187 工资批次编号（可选） {transactionForm.payrollRunId} | `modules/platform/pages/BenefitsPage.vue` |
| 表单字段 | L528 参数集 {form.parameterSet}<br>L534 例如 SI-2026.2 {form.version}<br>L539 生效日 {form.effectiveFrom}<br>L546 失效日 {form.effectiveTo}<br>L555 例如公司薪酬委员会 2026 年 6 月决议编号 {form.evidenceRef}<br>L563 这是演示数据，不可作为正式参数 {form.isDemo}<br>L568 0.00 {form.minBaseYuan}<br>L571 0.00 {form.maxBaseYuan}<br>L576 例如 8 {form.employeePercent}<br>L579 例如 16 {form.employerPercent}<br>L586 取整方式 {form.mode}<br>L594 0.00 {form.thresholdYuan}<br>L627 级距下限（元） {bracketDraft.lowerBoundYuan}<br>L630 级距上限（元，留空表示无上限） {bracketDraft.upperBoundYuan}<br>L635 税率（%） {bracketDraft.ratePercent}<br>L638 速算扣除数（元） {bracketDraft.quickDeductionYuan} | `modules/platform/components/StatutoryParametersPanel.vue` |
| 页面动作清单 | benefit.enrollment.create（新增参保登记；benefit.manage；POST /v1/benefits/enrollments）<br>benefit.plan.create（创建福利方案版本；benefit.manage；POST /v1/benefits/plans）<br>benefit.transaction.record（登记福利发放；benefit.manage；POST /v1/benefits/transactions）<br>benefit.transaction.reverse（冲销福利缴款；benefit.manage；POST /v1/benefits/transactions/{id}/reverse）<br>payrollv1_payroll_statutory_parameters_post（新增法定参数版本；payroll.parameters.manage；POST /v1/payroll/statutory-parameters） | `generated/pageActions.ts` |
| 风险/备注 | 5 个 PageAction 中仅法定参数 action key 字面出现；方案/参保/台账主要由 capability + UI gate 控制。法定参数税率级距是动态行字段，静态计数低估。 | 见备注内行号 |

#### 2.7.9 /system/settings — 公司设置

- **Page code / kind**：`system-settings` / `governance`
- **View**：`modules/platform/pages/SystemSettingsPage.vue`
- **标题**：路由 meta（浏览器 title）=「公司设置」；实际 H1=「公司设置」
- **权限**：路由页面 capability=`system.settings.manage`；UI business permission=—；PageAction=5 个；菜单=系统管理/公司设置 #112
- **标签页/视图**：5 个：公司/日历/字典/参数/文件（SystemSettingsPage.vue:15-19；按不同 capability 独立显示）

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L113 刷新（@click=load \| :disabled=loading）<br>L128 重试（@click=load）<br>L157 保存公司资料（native-type=submit \| :disabled=!canManage） | `modules/platform/components/SettingsCompanyTab.vue` |
| 页面操作 | L243 刷新（@click=retry \| :disabled=loading \|\| !canRead）<br>L244 发布工作日历（@click=askPublish \| v-if=canRead && canManage && calendar !== null）<br>L289 重试（@click=retry）<br>L304 ←（@click=changeYear(-1) \| :disabled=year <= 1970）<br>L306 →（@click=changeYear(1) \| :disabled=year >= 9999）<br>L413 {zone.label}（@click=form.timezone = zone.value）<br>L459 {type.label}（@click=holidayDraft.type = type.value）<br>L473 添加（@click=addHoliday）<br>L481 移除（@click=removeHoliday(holiday.date)）<br>L500 取消（@click=cancel \| :disabled=confirmBusy）<br>L501 确认发布（@click=publishCalendar） | `modules/platform/components/SettingsCalendarTab.vue` |
| 页面操作 | L98 刷新（@click=load \| :disabled=loading）<br>L114 重试（@click=load）<br>L130 编辑（@click=openEdit(entry) \| v-if=canManage）<br>L152 取消（@click=cancel \| :disabled=confirmBusy）<br>L153 保存字典项（@click=save） | `modules/platform/components/SettingsDictionaryTab.vue` |
| 页面操作 | L237 刷新（@click=reload \| :disabled=flagsLoading \|\| parametersLoading）<br>L261 重试（@click=loadFlags）<br>L305 重试（@click=loadParameters）<br>L321 编辑（@click=openParameter(parameters.find((item) => item.id ===… \| v-if=parameter.editable）<br>L365 取消（@click=cancel \| :disabled=confirmBusy）<br>L366 确认变更（@click=confirmFlag）<br>L415 取消（@click=cancel \| :disabled=confirmBusy）<br>L416 保存参数（@click=saveParameter） | `modules/platform/components/SettingsParameterTab.vue` |
| 页面操作 | L37 打开员工附件页（to=filesRoute \| v-if=filesRoute） | `modules/platform/components/SettingsFileTab.vue` |
| 表单字段 | L142 公司名称 * {draft.name}<br>L145 CN {draft.countryCode}<br>L148 时区 * {draft.timezone}<br>L153 CNY {draft.currencyCode} | `modules/platform/components/SettingsCompanyTab.vue` |
| 搜索/筛选字段 | L320 日历年份 {yearDraft} | `modules/platform/components/SettingsCalendarTab.vue` |
| 表单字段 | L430 标准工作日分钟 {form.standardDayMinutes} | `modules/platform/components/SettingsCalendarTab.vue` |
| 行内/其他字段 | L437 {day.label} {form.workweek.includes(day.value)}<br>L451 节假日日期 {holidayDraft.date}<br>L457 节假日名称 {holidayDraft.name} | `modules/platform/components/SettingsCalendarTab.vue` |
| 表单字段 | L147 字典名称 * {draft.label}<br>L148 排序 {draft.sortOrder}<br>L149 启用该字典项 {draft.active} | `modules/platform/components/SettingsDictionaryTab.vue` |
| 行内/其他字段 | L277 未标注 {flag.enabled} | `modules/platform/components/SettingsParameterTab.vue` |
| 表单字段 | L353 至少 8 个字符，例如：季度发布窗口已批准 {flagReason}<br>L384 参数值 {parameterDraft.value === 'true'}<br>L393 参数值（数值） {parameterDraft.value}<br>L396 value {parameterDraft.value}<br>L404 保存为敏感参数（读取时将遮罩） {parameterDraft.sensitive} | `modules/platform/components/SettingsParameterTab.vue` |
| 表单字段 | L30 选择员工文件 {employmentId} | `modules/platform/components/SettingsFileTab.vue` |
| 页面动作清单 | system.settings.calendar.publish（发布工作日历；time.calendar.manage；POST /v1/system/calendars/publish）<br>system.settings.company-profile.save（保存公司资料；system.settings.manage；PATCH /v1/system/company-profile）<br>system.settings.dictionary.update（保存字典项；system.dictionary.manage；PATCH /v1/system/dictionaries/{id}）<br>system.settings.feature.update（变更功能开关；platform.feature.manage；PUT /v1/platform/features/{flag}）<br>system.settings.parameter.update（保存系统参数；system.parameter.manage；PUT /v1/system/parameters） | `generated/pageActions.ts` |
| 风险/备注 | 5 个 PageAction 均未字面绑定，tabs 由不同 capability 独立显示；文件 tab 生成 `/hr/employees/{id}/files`，该路径已被删除，点击会落到 `/not-found`（SettingsFileTab.vue:10-15,37）。 | 见备注内行号 |

#### 2.7.10 /notifications — 消息与通知中心

- **Page code / kind**：`notifications` / `governance`
- **View**：`modules/platform/pages/NotificationsPage.vue`
- **标题**：路由 meta（浏览器 title）=「消息与通知中心」；实际 H1=「消息与通知中心」
- **权限**：路由页面 capability=`notification.read`；UI business permission=—；PageAction=2 个；菜单=系统管理/消息与通知中心 #113
- **标签页/视图**：无 tab；筛选/未读分组/公告与关联对象跳转

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L292 刷新（@click=retry \| :disabled=loading \|\| markingAll）<br>L298 全部标记已读（@click=markAllRead）<br>L383 重试（@click=retry）<br>L403 在公告工作台查看（to=`/notices?notice=${openedNotice.id}`）<br>L433 {openingNoticeId === item.id ? '正在读取公告…' : '查看公告'}（@click=openNotice(item) \| v-if=item.isNotice; :disabled=openingNoticeId === item.id）<br>L445 查看关联对象（to=item.link \| v-else-if=item.link !== null）<br>L451 标记已读（@click=markRead(item) \| :disabled=markingAll） | `modules/platform/pages/NotificationsPage.vue` |
| 搜索/筛选字段 | L333 全部 {searchDraft.filter}<br>L340 全部类型 {searchDraft.type} | `modules/platform/pages/NotificationsPage.vue` |
| 页面动作清单 | engagementNotificationsRead（标记通知已读；notification.read；POST /v1/engagement/notifications/{notification}/read）<br>notifications.delivery.retry（重试消息投递；notification.delivery.manage；POST /v1/notifications/deliveries/{id}/retry） | `generated/pageActions.ts` |
| 风险/备注 | 2 个 PageAction 仅 1 个字面出现；没有 UI business permission 清单，读取只靠 `notification.read`。消息中心已读不等于公告阅读回执。 | 见备注内行号 |

#### 2.7.11 /system/audit — 日志审计与运维

- **Page code / kind**：`system-audit` / `governance`
- **View**：`modules/platform/pages/SystemAuditPage.vue`
- **标题**：路由 meta（浏览器 title）=「日志审计与运维」；实际 H1=「日志审计与运维」
- **权限**：路由页面 capability=`iam.audit.read`；UI business permission=`platform.audit`；PageAction=5 个；菜单=系统管理/日志审计与运维 #114
- **标签页/视图**：无 tab；审计筛选/审计事件/导入批次历史/事件详情对话框

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 页面操作 | L248 刷新（@click=loadEvents \| :disabled=loading）<br>L249 导出安全审计（@click=exportEvents \| v-if=session.uiCan('platform.audit', 'export') && canRead）<br>L277 清除筛选（@click=resetFilters）<br>L298 {option.label}（@click=filters.result = option.value）<br>L344 重试（@click=loadEvents）<br>L386 查看明细（@click=inspect(events.find((entry) => entry.id === row.id)…）<br>L399 刷新导入历史（@click=loadImportHistory \| :disabled=importLoading）<br>L424 # {row.id}（to=`/system/audit?import=${row.id}`） | `modules/platform/pages/SystemAuditPage.vue` |
| 页面操作 | L41 刷新健康状态（@click=load \| :disabled=loading）<br>L52 重试（@click=load） | `modules/platform/components/AuditHealthPanel.vue` |
| 搜索/筛选字段 | L291 例如 15 {filters.actor}<br>L294 例如 login {filters.action}<br>L314 开始日期 {filters.from}<br>L317 结束日期 {filters.to} | `modules/platform/pages/SystemAuditPage.vue` |
| 页面动作清单 | platform.imports.commit（提交导入；platform.import.job.manage；POST /v1/imports/jobs/{id}/commit）<br>platform.imports.retry（重试失败行；platform.import.job.manage；POST /v1/imports/jobs/{id}/retry-failed）<br>platform.imports.upload（上传导入文件；platform.import.job.manage；POST /v1/imports/jobs）<br>platform.imports.validate（校验导入文件；platform.import.job.manage；POST /v1/imports/jobs/{id}/validate）<br>system.audit.export（导出安全审计；iam.audit.read；POST /v1/audit/events/export） | `generated/pageActions.ts` |
| 风险/备注 | 5 个 PageAction 均未字面绑定；导入区仅展示历史，无 upload/validate/commit/retry UI；导入批次 # 链接写 `?import=id`，页面不读取该 query，点击无效果（SystemAuditPage.vue:424）。 | 见备注内行号 |

### 2.8 页面业务权限子路由（非 PAGE_REGISTRY 页面）

- **路由**：`/system/pages/:pageCode/permissions`（`router/index.ts:66-80`）；Page code 复用 `system-pages`
- **View**：`modules/platform/pages/SystemPageUiPermissionsView.vue`；弹窗 `modules/platform/components/PageUiPermissionItemDialog.vue`
- **权限**：route pageCode=`system-pages`，额外 UI=`platform.page-ui-permissions`（read/create/update/delete）
- **标签页/视图**：无 tab；搜索 + 权限项表格 + 详情/新增/编辑/删除对话框

| 类别 | 可见入口 / 字段（源码行） | 源码文件 |
|---|---|---|
| 顶部操作 | `L324 返回页面管理`、`L325 刷新`、`L326 新增权限项` | `modules/platform/pages/SystemPageUiPermissionsView.vue` |
| 行操作 | `L337 权限项详情`（链接按钮）、`L338 编辑`、`L339 删除` | 同上 |
| 搜索字段 | `L331 名称或说明 {q}` | 同上 |
| 权限项表单 | `权限键`、`权限中文名`、`业务说明`、`排序`、动态操作键/操作名（`PageUiPermissionItemDialog.vue:171-186`） | `modules/platform/components/PageUiPermissionItemDialog.vue` |
| 风险/备注 | 这是未进入 PAGE_REGISTRY 的子路由；pageCode 仍复用 `system-pages`，额外要求 `platform.page-ui-permissions.read`。需要单独权限和 E2E 覆盖。 | 见源码行 |

### 2.9 自动提取的例外补充（共享组件/动态动作）

> 下列入口由共享 primitive 或动态配置渲染，因此不属于某个页面模板的直接 button 节点；它们仍是用户可见操作，必须纳入测试。

| 页面/范围 | 可见操作 | 源码 |
|---|---|---|
| 所有 34 个 SearchPanel 宿主 | “查询”（form submit）与“重置” | `shared/ui/SearchPanel.vue:74-95` |
| 88 个 FormDialog、37 个 FormDrawer 宿主 | 默认/自定义 footer 的取消、确认；dirty 状态弹“继续编辑/放弃并关闭”；Esc/遮罩关闭 | `shared/ui/FormDialog.vue:136-159`; `shared/ui/FormDrawer.vue:148-171` |
| 所有 PageShell 宿主 | error 状态“重试”、forbidden 状态“返回上一页” | `shared/ui/PageShell.vue:98-105` |
| 员工列表 / 岗位列表 / 候选人列表 | ImportWizard：下载模板 → 上传并校验 → 确认提交导入 → 下载错误行 → 仅重试失败行 → 继续导入；类型/模式/格式字段 | `shared/ui/ImportWizard.vue:298-477` |
| 员工列表 | 导入历史抽屉：刷新历史、批次表、空态/无权状态；新建/导入入口见 §2.3.1 | `modules/people/employees/components/EmployeeImportDrawer.vue:120-160` |
| 薪资批次详情 | 动态批次动作条：准备（锁定输入）/试算/提交复核/批准/发布/标记发放/关闭批次（另有取消/重开/更正/分配成员在“其他批次操作”） | `modules/payroll/components/PayrollActionBar.vue:24-72`；`PayrollRunDetailPage.vue:603-634` |
| 空态带操作 | 员工“新建员工/清空筛选”；招聘需求“新建招聘需求”；薪资批次“清除筛选”；绩效周期“清除筛选”；合同详情“返回台账” | 各页面 `EmptyState :action-label` 绑定 |
| 5 个空态页面 | EmptyState 的 action 按钮会 emit `action`，实际处理须看父页面绑定 | `components/EmptyState.vue:16-24` |

## 3. 死入口、未绑定事件、占位/模拟逻辑与前端权限门控

### 3.1 明确死入口/未绑定事件（静态可确认）

| 严重度 | 入口 | 事实 | 源码证据 |
|---|---|---|---|
| 高 | 员工附件设置链接 | 生成 `/hr/employees/{id}/files`；该路径不在 registry，员工 E2E 明确把 `/files` 当作已删除/应 404 的 legacy route | `modules/platform/components/SettingsFileTab.vue:10-15,37`; `tests/e2e/real/employee-records.spec.ts:120-140` |
| 中 | 假期日历中的假期条目 | `<el-button>` 没有 `@click`、`href`、`to`，也没有表单/上传/dropdown 语义，点击无动作 | `modules/time/leave/components/LeaveCalendarPanel.vue:100-108` |
| 中 | 报表中心“招聘漏斗”深链 | 链接带 `?type=RECRUITMENT_FUNNEL`，ReportsPage 只读取 `route.query.report`，type 被忽略 | `modules/talent/recruiting/components/RequisitionReportsPanel.vue:51`; `modules/reporting/pages/ReportsPage.vue:53,122` |
| 低 | 审计导入批次 # 链接 | 链接到同一页 `?import=id`，页面没有任何 `route.query.import` 消费，点击不打开单批详情 | `modules/platform/pages/SystemAuditPage.vue:424` |
| 中 | AppShell MFA 菜单 | `mfaEnabled = false` 硬编码，`command="mfa"` 的 dropdown item 永不渲染；但账号页仍提供 MFA 管理 | `layouts/AppShell.vue:99,467-469` |
| 低 | 无页面授权时的 Forbidden 返回首页 | `/` 会重定向到 `landingPath`；无任何页面时 `firstNavigationPath` 返回 `/forbidden`，可能原地回到当前页 | `views/ForbiddenView.vue:32`; `router/navigation.ts:476-483`; `stores/session.ts:61` |
| 低 | 通知/公告/薪资快捷链接 | DashboardSections 和 AppShell 顶部铃铛无条件显示，缺少对应页面 grant 时会跳到 `/forbidden` | `layouts/AppShell.vue:451`; `modules/reporting/components/DashboardSections.vue:133,171,231` |

> 全库仅有 1 个真正无事件按钮（LeaveCalendarPanel.vue:105）；其余 13 个“无 `@click` 按钮”已核为：原生/`BusinessForm` submit、dropdown trigger、el-upload 选择文件或 FormDialog 默认确认按钮。

### 3.2 占位、模拟、只读与“无接口”逻辑

| 类型 | 位置/事实 | 判断 |
|---|---|---|
| Mock 适配器默认开启 | `api/index.ts:6` 默认 `mock`；开发模式懒加载 `mocks/adapter.ts`；生产构建强制 `VITE_API_MODE=http`（`vite.config.ts:5-12`） | 开发便利，但默认开发态是合成数据；生产不应打包 mock |
| Mock 路由过期 | `mocks/adapter.ts:2319` 仍把待办 link 写成 `/cases/{id}`；`:2126-2205` dashboard 形状仍是旧 greeting/KPI，不匹配当前 `/workflow/cases/:id` 与 `DashboardPage` 新契约 | 默认 mock 的 smoke/a11y 与当前页面契约不一致 |
| 合成员工种子 | `mocks/adapter.ts:51+` 使用固定 `MOCK_NOW=2026-11-23` 与合成员工/组织 | 仅测试/演示；不得作为生产证据 |
| 只读/无写接口 | 考勤设备 tab 明确“没有 HTTP 写接口”；设置文件 tab 明确“容量与全局访问策略尚无 API” | 这些是诚实的只读占位，不是伪造写入口 |
| 长任务轮询 | 报表导出用 2.5s 轮询导出历史（`ExportPanel.vue:109`）；失败停止轮询，不伪造完成状态 | 可接受，但依赖后端状态权威 |
| 动态数据不补 0 | 薪资/报表/看板多处明确缺字段不补 0、不估算 | 与产品口径一致 |

### 3.3 前端权限门控

| 机制 | 位置/数量 | 行为 |
|---|---:|---|
| 路由页码 grant | `router/index.ts:134-137` | 非 public/terminal 页面必须有 server-projected `ACTIVE` page；缺失→`PAGE_NOT_GRANTED` |
| 子路由 UI permission | `router/index.ts:138-142` | 仅 system-pages 子路由声明 `uiPermission`，读 `platform.page-ui-permissions.read` |
| capability 路由 fallback | `router/index.ts:144-145` | 当 pageCode 存在时上一分支已返回，永远不会执行；38 个 registry 页面都带 pageCode，故 route capability 实际不参与前端判定 |
| `requiredRead` 字段 | 2 个声明（`reports`、`system-settings`），0 个消费者 | `RegistryPageSpec.requiredRead` 只存在于类型/registry，router、session、页面均未读取；required-read 能力在前端没有独立门控 |
| `UiPermissionGate` | 71 处；49 处命令式 `session.uiCan` + 17 处模板 `v-if` | 精确 permission_key+operation；无匹配时不渲染 slot |
| `ActionGate` | 65 处 | pageCode+actionKey 调 `session.canAction`；可有 capability-only 用法；`mode=disable` 可显示拒绝提示 |
| `Can` | 9 处 | capability 或 action identity；无 action identity 且无 capability 时 false |
| 命令式 capability | `session.can` 218 处；`session.canPage` 4 处；`session.canAction` 16 处 | 页面/组件自行判断；服务端仍必须二次授权 |
| UI permission 静态引用校验 | 本文脚本扫描 | 0 个不存在的 `permission_key/operation` 组合；124 行 generated manifest 与源 catalog 的 26 key/124 ops 对齐 |
| PageAction 静态引用 | 本文脚本扫描 | 207 action key 中 88 个在对应页面的可达源码中字面出现；119 个未字面绑定，需用 capability/状态判断或运行时服务端 `allowedActions` 解释 |

**门控风险：**

1. **权限投影加载失败没有显式 shell 状态**：`stores/session.ts:160-166` 明确写“shell must render an explicit failure state”，但 `AppShell.vue` 从未读取 `session.permissionsError`；初始化/登录后 `/v1/me/permissions` 失败可能让导航与路由处于空状态或导航错误，而不是可读错误页。
2. **路由 capability 描述与实际判定不一致**：`router/index.ts:144-145` 的 `ACTION_NOT_GRANTED` 分支被 `pageCode && !projectedPage` 提前短路；单测 `routerPageGrant.spec.ts` 甚至明确断言“页面 grant + capabilities=[] 时允许”。如果页面 grant 被视为唯一前端页面准入，这是设计选择；否则就是失效校验，应统一注释/字段。
3. **页面动作清单与 UI 的绑定率低**：`actions:check` 通过只说明清单/合同/服务动作层面自洽，不代表每个 PageAction 在 UI 有对应 action-key 门控。大量页面只用 `session.can(...)`，例如 payroll/HR 的写入口。
4. **页面级 UI 业务权限覆盖不全**：38 个页面中只有 25 个有 UI business permission page_code；13 个页面（base 4、dashboard、hr-movements-by-id、performance-cycle-detail、recruitment-requests、recruitment-candidates-by-id、account、workflow-case-detail、system-settings、notifications）没有对应 UI 权限 key，写操作只能靠 capability 或服务端动作。
5. **页面访问/动作执行/数据范围/字段上限在 UI 上仍混合**：多个页面既检查 UI operation 又检查 backend capability（如合同详情三个 actions），两层语义不同；若配置只授予一层，会出现“看得到读页面但看不到动作”或反之。

### 3.4 共享操作与全局组件

| 共享组件 | 使用次数（模块页面） | 提供的可见操作/字段 | 源码 |
|---|---:|---|---|
| SearchPanel | 34 | 查询（native submit）、重置；承载 SearchField 子项 | `shared/ui/SearchPanel.vue:74-95` |
| FormDialog | 88 | 默认底部取消/确认；dirty 拦截、错误字段聚焦 | `shared/ui/FormDialog.vue:136-142` |
| FormDrawer | 37 | 默认底部取消/确认；dirty 拦截、焦点管理 | `shared/ui/FormDrawer.vue:148-154` |
| ImportWizard | 3（员工/岗位/候选人） | 导入类型/模式/格式、下载模板、上传校验、提交、失败行下载、重试失败行 | `shared/ui/ImportWizard.vue:298-477` |
| EmptyState | 68 | 可选空态 action-label 按钮（5 处页面绑定） | `components/EmptyState.vue:16-24` |
| WorkspaceTabs | 1（travel） | 动态 tab 条 + update:modelValue | `shared/ui/WorkspaceTabs.vue:1-24` |
| NavigationTabs | 全局 shell | 打开页签切换/关闭/刷新当前页 | `shared/ui/NavigationTabs.vue:66-97` |

**无引用/疑似死代码组件（静态 import 扫描）：**

| 组件 | 事实 |
|---|---|
| `modules/talent/training/components/EmployeeTrainingRecordsPanel.vue` | 无任何源码 import/模板引用 |
| `modules/time/overtime/components/OvertimeRecordTable.vue` | 无任何源码 import/模板引用 |
| `modules/time/overtime/components/TravelExpensePanel.vue` | 无任何源码 import；与 travel 模块同名组件重复 |
| `modules/time/overtime/components/TravelRequestDrawer.vue` | 无任何源码 import；travel 实际使用 `modules/time/travel/components/TravelRequestDrawer.vue` |
| `components/CapabilityGate.vue`、`PageHeader.vue`、`FreshnessNote.vue`、`AsOfDatePicker.vue`、`DateRangePicker.vue`、`Timeline.vue` | 无源码引用；仅保留为未消费的共享组件 |
| `components/ResourcePage.vue` | router fallback 使用，但当前 38 页都有成熟 loader，运行时不进入；作为兜底保留 |

## 4. 现有 E2E 测试文件与覆盖点

### 4.1 配置与数量

| 配置 | 事实 |
|---|---|
| `playwright.config.ts` | mock suite；`testIgnore: **/real/**`；启动 `pnpm dev` 且 `VITE_API_MODE=mock`；workers=1 |
| `playwright.real.config.ts` | real suite；project `auth-setup` + `real-chromium`；依赖 `test-results/auth/hr.json`；启动 `pnpm dev --port 5174`，`VITE_API_MODE=http` |
| 认证 setup | `tests/e2e/real-auth.setup.ts`：一次登录 admin/hr/manager/employee/payroll 5 个合成账号并保存 storageState；缺 `HRMS_DEMO_PASSWORD` 时 skip |
| 文件数 | 29 个 `.spec.ts`：2 个 mock-mode（a11y/smoke）+ 27 个 real；另有 1 个 auth setup + `support/sessionApi.ts` |
| test 声明数 | 89 个 spec test + 1 个 setup test；部分 test 在循环内展开 viewport/路由矩阵，因此执行 case 数大于声明数 |

### 4.2 E2E 文件、测试点与目标

| # | 文件 | test 数 | 覆盖点（test 名称） | 主要路由/证据 |
|---:|---|---:|---|---|
| 1 | `tests/e2e/a11y.spec.ts` | 4 | mock a11y：login/dashboard/case detail/payroll run detail 无 critical/serious axe<br>login page has no critical or serious axe violations<br>dashboard has no critical or serious axe violations<br>case detail has no critical or serious axe violations<br>payroll run detail has no critical or serious axe violations | /login、/dashboard、/cases/8204（当前不存在）、/payroll/runs/7001 |
| 2 | `tests/e2e/smoke.spec.ts` | 7 | mock 关键旅程：登录→看板→KPI 下钻、审批、失败效果重试、工资条、导出、employee 导航、MFA<br>login -> dashboard -> KPI drill-down with matching total<br>case center separates statuses and approves a pending case<br>failed effect is visible, retryable and never shown as a single completed status<br>payroll run -> payslip detail from my payslips<br>report export dialog requires purpose and acknowledges watermark<br>employee role sees self-service navigation without admin<br>MFA step-up flow accepts a valid six digit code | 旧 `/cases`、`/payroll/my-payslips` 与当前 registry 不一致 |
| 3 | `tests/e2e/real/contract-workspace.spec.ts` | 5 | 合同台账真实行/到期筛选、创建抽屉本地日期、详情终止文案、未知合同 404、附件/员工合同入口<br>renders the live ledger and keeps the expiry filter on real rows<br>opens the draft drawer for a manager with contract.manage and validates local dates<br>opens a contract detail timeline and shows the irreversible termination copy<br>deep link to an unknown contract shows the honest not-found state<br>exposes the current employee contract route only through the real ledger | /hr/contracts、/hr/contracts/:id |
| 4 | `tests/e2e/real/dashboard.spec.ts` | 1 | M02 dashboard metrics/units/drilldown 共享同一 server projection<br>@real M02 dashboard metrics, units and drilldown share one server projection | /dashboard |
| 5 | `tests/e2e/real/employee-records.spec.ts` | 1 | 员工目录、详情 tabs、教育子档案、变更申请、附件、8 个退休子路由 404<br>@real M04 employee directory, detail tabs, profile/change actions and deleted sub-routes | /hr/employees、/hr/employees/:id?tab=… |
| 6 | `tests/e2e/real/form-search-conformance.spec.ts` | 12 | 部门/考勤/工作流/用户/福利/休假/合同/招聘的表单与搜索布局、查询/重置语义、窄屏/200% zoom<br>department drawer keeps one column, full-width dates and a compact picker<br>department picker stays one row when closed and filters through the tree select<br>attendance search controls share one height and pickers fill the field<br>workflow filters request only on query and reset<br>system users search waits for query and reset clears every filter<br>benefit editors open as overlays without page-level horizontal scroll<br>leave drawer has no horizontal overflow at 640px<br>contract search is bounded and has no standalone business-date hint<br>contract drawer follows a single business-form column at desktop and narrow viewports<br>search and action controls keep measured spacing<br>requisition search has page-shell spacing and shares the main-content baseline<br>captures the conformance viewports | 跨 8 个 workspace |
| 7 | `tests/e2e/real/import-update.spec.ts` | 2 | 员工更新（保留空白/明确清空）、岗位导入未知职级拒绝<br>employee update changes a value, keeps a blank and applies a confirmed clear<br>position import rejects an unknown grade | /hr/employees、/hr/positions、ImportWizard |
| 8 | `tests/e2e/real/journeys.spec.ts` | 8 | HR 工作台、未登录重定向、员工列表、employee 角色 403、Cookie/CSRF、6 个 workspace、公告 dashboard、登录 axe<br>HR lands on the management workspace and sees its real account projection<br>unauthenticated visitor is redirected to login<br>HR can list employees from the real directory<br>employee role cannot read the HR directory<br>session cookie is HttpOnly and the CSRF token is not in localStorage<br>HR can open dashboard, org tree, leave, attendance, notices and reports<br>dashboard notice panel is populated from a real published notice<br>login page is accessible with no critical axe violations | /workspace、/hr/employees、/dashboard、/hr/departments、/leave、/attendance、/notices、/reports |
| 9 | `tests/e2e/real/movement-workspace.spec.ts` | 2 | 入职草稿重开、调岗草稿列表/时间线<br>HR saves a pending onboarding draft and reopens it with the projected employee name<br>HR creates a transfer draft, sees it in the real movement list, and opens its real timeline | /hr/movements |
| 10 | `tests/e2e/real/navigation-layout.spec.ts` | 5 | 侧栏 16 group 对齐/缩进、移动抽屉、面包屑/keepalive tabs、连续菜单不白屏、隐藏 h1、UI permission 子路由<br>@real sidebar groups share the top-level baseline and indent their children<br>@real sidebar groups stay aligned in the mobile drawer<br>@real shell breadcrumb and keepalive tabs stay operable<br>@real consecutive menu pages never leave the main outlet blank<br>@real route page headings are visually hidden while shell context stays visible | /workspace、/system/pages/hr-employees/permissions 等 |
| 11 | `tests/e2e/real/notice-lifecycle.spec.ts` | 2 | 公告草稿→编辑→归档→回收站→恢复，employee 只读<br>save draft, reopen and edit, archive separately, trash and restore with history intact<br>read-only employee cannot save or trash notice lifecycle records | /notices |
| 12 | `tests/e2e/real/notification-audit.spec.ts` | 2 | 通知 inbox、渠道偏好缺口、标已读；审计字段/服务端筛选/详情 code<br>notification center reads the caller inbox, discloses the channel-preference gap and marks a real unread item read<br>audit workspace shows real actor/action/resource/result/request-id fields, applies server filters and keeps the event code in the detail only | /notifications、/system/audit |
| 13 | `tests/e2e/real/payroll-benefits-management.spec.ts` | 2 | run-member payslips/字段遮罩/福利 pickers；福利管理员 employee/plan/enrollment pickers<br>run-member payslips, field masking and benefit pickers<br>benefits administrator uses employee, plan and enrollment pickers | /payroll、/payroll/runs/:id、/benefits |
| 14 | `tests/e2e/real/payroll-workspace.spec.ts` | 3 | 真实跑批列表/整数分/中文阶段、详情员工金额/权限、已发布只读与导出 endpoint<br>renders only real payroll runs with Chinese stages and integer-cent money<br>opens a real run detail and shows employee amounts or the permission explanation<br>shows a published run as read-only while exports keep their real endpoint | /payroll、/payroll/runs/:id |
| 15 | `tests/e2e/real/performance-workspace.spec.ts` | 4 | 绩效周期列表/详情/参与者、评分提交、已发布只读<br>manager sees the real cycle list with Chinese status, participants and progress<br>manager opens a real cycle detail and sees participant review statuses<br>manager scores a direct report through the real review and submit endpoints<br>published cycle is read-only and no score action is offered | /performance、/performance/cycles/:id |
| 16 | `tests/e2e/real/platform-workspaces.spec.ts` | 5 | workflow case/detail、calendar、notifications、settings、audit 5 个平台 workspace<br>workflow center reads the real case projection and opens a case detail<br>calendar workspace renders the current real version and holiday snapshot<br>notifications workspace reads the caller inbox and never shows another user message<br>settings workspace reads real flags and typed parameters without inventing rows<br>audit workspace lists real security events and discloses loaded-page filtering | /workflow、/workflow/cases/:id、/system/settings、/notifications、/system/audit |
| 17 | `tests/e2e/real/recruitment-workspace.spec.ts` | 6 | 招聘需求真实行/创建、候选人 pipeline/import wizard/详情转换、未知候选人 404<br>lists only real requisitions with Chinese status, org unit, headcount and opened date<br>creates a synthetic requisition in the real drawer and surfaces either a draft or approval status<br>renders the real candidate pipeline with requisition filter and no fabricated rows<br>candidate import opens the versioned platform wizard and exposes candidate columns without writing on preview<br>opens a candidate detail and exposes the picker-based conversion contract without manual foreign keys<br>deep link to an unknown candidate shows the honest not-found state | /recruitment/requests、/recruitment/candidates、/recruitment/candidates/:id |
| 18 | `tests/e2e/real/registry-audit.spec.ts` | 1 | 循环 PAGE_REGISTRY 每个路由渲染、无 router 404/error boundary、无 5xx（503 例外）<br>every registered page renders without a router 404 or error boundary | 38 registry paths |
| 19 | `tests/e2e/real/release-browser-matrix.spec.ts` | 1 | 循环 38 routes × 1440/1920/1280/1024、200% zoom、reduced motion、FormDrawer/Dialog focus/Escape、键盘导航<br>@real 37-route browser matrix: widths, zoom, keyboard, motion and overlays | PAGE_REGISTRY、/system/users、/recruitment/requests、/workspace |
| 20 | `tests/e2e/real/reporting.spec.ts` | 1 | 报表目录/运行/导出/短效下载二次授权<br>@real M03 report catalog, run, export and download reauthorization | /reports |
| 21 | `tests/e2e/real/role-matrix.spec.ts` | 2 | 导出拒绝由真实 API 执行且文案可读；role/page/action 权限矩阵<br>@real ${roleCase.role} sees only its permitted surface<br>@real an export denial is enforced by the real API and stays human-readable | /reports、/hr/employees、IAM 页面 |
| 22 | `tests/e2e/real/self-service.spec.ts` | 1 | M01 登录、management workspace、account 三区块、退休 `/self-service`、`/account/mfa`、`/account/sessions`<br>@real M01 login, management workspace and account security | /login、/workspace、/account |
| 23 | `tests/e2e/real/settings-workspace.spec.ts` | 3 | calendar single snapshot、福利 decimal rates、capability tabs/file ownership<br>calendar reads one company snapshot and never asks for a legal entity or tenant<br>benefits shows decimal rates as percentages and real enrolments<br>settings exposes only real capability tabs and file ownership | /system/settings?tab=calendar、/benefits、/system/settings |
| 24 | `tests/e2e/real/time-managed-subjects.spec.ts` | 1 | M09–M12 管理主体、显式 picker、真实 Time reads<br>@real M09-M12 management subjects, explicit pickers and real Time reads | /attendance、/leave、/overtime、/travel |
| 25 | `tests/e2e/real/training-workspace.spec.ts` | 3 | training program projection/empty state/program detail sessions/enrollment<br>program projection carries live capacity and delivery facts<br>renders the training workspace from real rows or an honest empty state<br>opens a real program detail with sessions and enrollment states | /training?program_id=… |
| 26 | `tests/e2e/real/v27-frontend-business-permission.spec.ts` | 1 | 真实角色/page operation/user-role 闭环<br>real role, page-operation and user-role closed loop | /system/users、/system/roles、/system/pages 等 |
| 27 | `tests/e2e/real/v27-iam-localization.spec.ts` | 1 | 升级 IAM workspace、角色授权/ownership move、5 viewport/材质/键盘/日志<br>upgraded IAM workspace, role authorization, and ownership move use the real catalog | /system/users、/system/roles、/system/pages、/system/permissions |
| 28 | `tests/e2e/real/v27-published-escape-matrix.temp.spec.ts` | 1 | authorization drawer 键盘/关闭矩阵（临时 spec）<br>published fix: authorization drawer keyboard and close matrix | IAM 页面 |
| 29 | `tests/e2e/real/workflow-center.spec.ts` | 2 | 待办列表/详情 timeline；已决只读；非 assignee decision 后端拒绝<br>manager lists tasks with the real view filter and opens a case detail with timeline<br>decided cases are read-only and a non-assignee decision is rejected by the backend | /workflow、/workflow/cases/:id |

### 4.3 E2E 静态差异与覆盖缺口

| 严重度 | 事实 | 证据 |
|---|---|---|
| 高 | mock-mode a11y 使用 `/cases/8204`，但当前 registry 没有 `/cases`；`loginAsAdmin` 期待的 dashboard 问候语也不在当前 DashboardPage H1 中 | `tests/e2e/a11y.spec.ts:14-47`; `router/registry.ts` |
| 高 | mock smoke 使用旧 `/cases`、`/payroll/my-payslips`、旧 heading/testid（审批中心、我的工资条、对账与差异） | `tests/e2e/smoke.spec.ts:35-110` |
| 中 | real suite 的 `registry-audit.spec.ts` 注释称 160-page，`release-browser-matrix.spec.ts` 称 37-route；实际循环 PAGE_REGISTRY=38，且 UI permission 子路由不在循环中 | 两文件头注释/标题与 `PAGE_REGISTRY` |
| 中 | Page registry 的 38 个 `e2e` 标签中只有 `16-hr-employees` 能在现有测试中字面命中；其余是追溯 ID，不是可执行 test name | `router/registry.ts:82-168`；`frontend/tests` 扫描 |
| 中 | 18 个 real spec 有顶层 `test.skip(PASSWORD==='')`，movement 用 beforeEach skip；没有 `HRMS_DEMO_PASSWORD` 时 real suite 大量 skip，不能当 PASS | `tests/e2e/real/*.spec.ts` |
| 中 | UI permission 子路由仅在 navigation-layout 以 `/system/pages/hr-employees/permissions` 被覆盖；38-page registry matrix 不包含它 | `tests/e2e/real/navigation-layout.spec.ts:178-190`；`router/index.ts:66-80` |
| 低 | 存在临时测试 `v27-published-escape-matrix.temp.spec.ts`；real config 的 `testMatch /real/.*.spec.ts/` 会收集它 | `playwright.real.config.ts:28-31` |

### 4.4 单元测试（作为静态覆盖补充）

- **142** 个 `tests/unit/*.spec.ts`，**1,044** 个 `it/test` 声明；覆盖路由守卫、页面/动作 manifest、权限树、导入、表单 primitive、各 workspace tabs、API normaliser、a11y/dictionary/formatting。
- 与本次最相关的单测：`routeRegistry.spec.ts`（38/4/23/11）、`routerPageGrant.spec.ts`（页面 grant 可绕过 client capability）、`actionManifest.spec.ts`、`sessionUiPermission.spec.ts`、`uiPermissionGate.spec.ts`、`sharedUiPrimitives.spec.ts`、`peoplePages.spec.ts`、`talentPages.spec.ts`、`timePayrollPages.spec.ts`、`platformPages.spec.ts`。
- 注意：`leaveWorkspaceTabs.spec.ts` 名称写“seven-tab closure”，但 `LeaveWorkspacePage.vue` 的 `TABS` 实际 6 项；测试可能通过动态/兼容断言掩盖命名漂移，需复核。

## 5. 路由/菜单/页面清单可疑差异与主要风险

| ID | 严重度 | 差异/风险 | 源码证据 | 建议动作 |
|---|---|---|---|---|
| R-01 | 高 | 默认 mock 的路由/数据形状与当前真实路由不一致：待办仍生成 `/cases/{id}`，dashboard 仍返回旧 greeting/KPI 形状 | `mocks/adapter.ts:2126-2205,2319,2386`; `router/registry.ts` | 同步 mock adapter 到 `/workflow/cases/:id` 和新 Dashboard 契约，或删除过时 mock smoke；生产继续强制 http |
| R-02 | 高 | 设置页“打开员工附件页”链接指向已删除的 `/hr/employees/{id}/files` | `modules/platform/components/SettingsFileTab.vue:10-15,37`; `tests/e2e/real/employee-records.spec.ts` legacy 404 列表 | 改为 `/hr/employees/{id}?tab=credentials` 或删除链接 |
| R-03 | 中 | 路由 `meta.capability` 在存在 pageCode 的页面 grant 后不参与判定，`ACTION_NOT_GRANTED` 分支实际不可达；`requiredRead` 声明 2 处但全库无消费者 | `router/index.ts:134-145`; `router/registry.ts:48,135,165`; `tests/unit/routerPageGrant.spec.ts` | 确认页面 grant/capability/required-read 三者语义；删除未消费字段或补 required-read 门控与负向测试 |
| R-04 | 中 | 权限投影加载失败没有 shell 显式错误状态；`permissionsError` 只在 store 写入，没有任何 UI 消费 | `stores/session.ts:160-166,191`; `layouts/AppShell.vue` 全文 | 在 AppShell 增加 blocking/error 状态并禁用导航或给重试 |
| R-05 | 中 | PageAction 清单与 UI 的 action-key 绑定弱：207 action 中 88 个在页面源字面出现，119 个未字面绑定；部分页面 PageAction=0 却有写入口 | `generated/pageActions.ts`; `hr-movements-by-id`/`workflow-case-detail` 页面 | 建立 manifest→组件 action-key 静态门，所有独立动作至少绑定 ActionGate 或服务端 allowedActions |
| R-06 | 中 | 13/38 页面没有 UI business permission page_code，写操作仅 capability/服务端动作控制 | 38页表；“UI:—” 页面 | 决定是否需要 UI 操作权限；不需要则在文档/测试明确是 capability-only |
| R-07 | 中 | departments/positions/contracts/recruitment-requests 有 export API 声明，UI 无导出按钮；departments/positions UI 权限还声明 export | registry requiredApis + 各页源码 | 补导出入口/导出 E2E，或从 registry/permission 清单移除未交付能力 |
| R-08 | 中 | 系统设置文件 tab 只有 EmployeePicker + 已删除路由链接，没有附件上传/列表；附件实际由员工详情维护 | `SettingsFileTab.vue`; `EmployeeFileList.vue` | 明确“文件入口”只跳转员工详情或移除独立 tab |
| R-09 | 中 | route coverage audit 输出自相矛盾：`entries=38` 但 layers 为 business=134/platform=10/base=4（合计 148，且实际源码/test 为 23/11/4），仍返回 ok=true（scaffold） | `scripts/audit_route_coverage.mjs:249-259` 输出 vs `router/registry.ts`、`routeRegistry.spec.ts` | 修复 audit 的硬编码/旧 inventory 解析，纳入 gate:all 前必须可解释 |
| R-10 | 低 | 30/38 路由 browser title 与实际 H1 文本不一致，详情页为动态标题 | §1.2 表；如 `/hr/departments` 组织架构树↔部门工作台、`/system/users` 用户管理↔用户与角色 | 统一页面标题/面包屑/tab title 来源，至少为详情页提供稳定 title 模板 |
| R-11 | 低 | system-pages/system-permissions 在无 canonical menu 时折叠为一个“页面与权限”入口，但 URL 与页面仍两条；17 menu.group 归并成 16 侧栏组，benefits/notifications 的 group override 与面包屑 group 不一致 | `router/navigation.ts:377-403`; `GROUP_OVERRIDE_BY_PAGE`; `breadcrumbs.ts` | 统一 canonical menu 与 breadcrumb 来源，补双入口可访问性测试 |
| R-12 | 高（测试可信度） | mock-mode E2E 使用已删除的 `/cases`、`/payroll/my-payslips` 和旧 heading/testid；没有环境时 real suite 大量 skip | `tests/e2e/a11y.spec.ts`; `tests/e2e/smoke.spec.ts`; 18 个 real spec 顶层 skip | 重写 mock smoke 到当前 38+1 路由，real gate 不可将 skip 记 PASS |
| R-13 | 中 | `/system/pages/:pageCode/permissions` 子路由不在 PAGE_REGISTRY，也不在 38-route/37-route matrix；只有导航布局测试覆盖一次 | `router/index.ts:66-80`; `navigation-layout.spec.ts:178-190` | 将该子路由纳入独立 route/page 清单与权限负向测试 |
| R-14 | 低 | 全库明确 1 个无事件按钮（假期日历）；4 个模块组件 + 6 个根共享组件无引用，ResourcePage 仅保留为 fallback；其中 overtime/travel 组件是旧路径重复 | `LeaveCalendarPanel.vue:105`; §3.4 | 删除死组件或接入；为日历条目补点击/明确非交互标签 |
| R-15 | 低 | registry e2e 标签 38 个仅 36 唯一（`platform-03B-4` 和 `platform-03B-8` 各重复），且大都不在测试名中出现 | `router/registry.ts` e2e 字段；测试文件扫描 | e2e 字段改为可解析的 spec/test id，或从 registry 删除未执行的假覆盖字段 |

## 附录 A：PageAction 全清单（207）

| Page code | 数量 | key（label；capability；api） |
|---|---:|---|
| `reports` | 2 | reportingExportsStore（创建报表导出；reporting.export；POST /v1/reporting/exports）<br>reportingRun（运行报表；reporting.report.read；POST /v1/reporting/run） |
| `hr-employees` | 4 | hr.employees.contract.create（签订劳动合同；people.contract.manage；POST /v1/employments/{employmentId}/contracts）<br>hr.employees.create.employment（新建任职；people.employee.manage；POST /v1/employments）<br>people.employee.import.upload（导入员工主数据；platform.import.job.manage；POST /v1/imports/jobs）<br>people.employee.onboard（发起员工入职；people.employee.manage；POST /v1/employees/onboard） |
| `employee-detail` | 20 | createEmployeeCertificates（新增员工证书；people.employee.manage；POST /v1/employees/{employmentId}/certificates）<br>createEmployeeChangeRequests（新增资料变更申请；people.employee.manage；POST /v1/employees/{employmentId}/change_requests）<br>createEmployeeContacts（新增员工联系人；people.employee.manage；POST /v1/employees/{employmentId}/contacts）<br>createEmployeeEducation（新增教育经历；people.employee.manage；POST /v1/employees/{employmentId}/education）<br>createEmployeeExperiences（新增工作经历；people.employee.manage；POST /v1/employees/{employmentId}/experiences）<br>deleteDocument（删除员工附件；people.employee.manage；DELETE /v1/documents/{document_id}）<br>employee.change.submit（提交资料变更审批；people.employee.manage；POST /v1/employees/{employmentId}/change_requests/{id}/submit）<br>employee.detail.archive（归档员工；people.employee.archive；DELETE /v1/employees/{employment_id}）<br>employee.detail.assign（调整任职；people.assignment.manage；POST /v1/employments/{employment_id}/assignments）<br>employee.detail.restore（恢复员工；people.employee.restore；POST /v1/employees/{employment_id}/restore）<br>employee.profile.certificates.retire（退役子档案记录；people.employee.manage；DELETE /v1/employees/{employmentId}/certificates/{id}）<br>employee.profile.contacts.retire（退役子档案记录；people.employee.manage；DELETE /v1/employees/{employmentId}/contacts/{id}）<br>employee.profile.education.retire（退役子档案记录；people.employee.manage；DELETE /v1/employees/{employmentId}/education/{id}）<br>employee.profile.experiences.retire（退役子档案记录；people.employee.manage；DELETE /v1/employees/{employmentId}/experiences/{id}）<br>updateEmployeeCertificates（更新员工证书；people.employee.manage；PATCH /v1/employees/{employmentId}/certificates/{id}）<br>updateEmployeeChangeRequests（更新资料变更申请；people.employee.manage；PATCH /v1/employees/{employmentId}/change_requests/{id}）<br>updateEmployeeContacts（更新员工联系人；people.employee.manage；PATCH /v1/employees/{employmentId}/contacts/{id}）<br>updateEmployeeEducation（更新教育经历；people.employee.manage；PATCH /v1/employees/{employmentId}/education/{id}）<br>updateEmployeeExperiences（更新工作经历；people.employee.manage；PATCH /v1/employees/{employmentId}/experiences/{id}）<br>uploadEmploymentDocumentFile（上传员工附件；people.document.read；POST /v1/employments/{employment_id}/document-files） |
| `hr-departments` | 4 | addDepartmentMember（添加部门成员；org.unit.manage；POST /v1/departments/{id}/members）<br>org.departments.create（新建部门；org.unit.manage；POST /v1/departments）<br>org.departments.move（调整部门层级；org.unit.manage；PATCH /v1/departments/{id}）<br>org.departments.remove.member（移除部门成员；org.unit.manage；DELETE /v1/departments/{id}/members/{employmentId}） |
| `hr-positions` | 4 | org.positions.create（新增岗位；org.position.manage；POST /v1/positions）<br>org.positions.edit（编辑岗位；org.position.manage；PATCH /v1/positions/{id}）<br>org.positions.grade.upsert（维护岗位职级；org.position.grade.manage；POST /v1/positions/grades）<br>org.positions.requirements.version（追加任职资格版本；org.position.qualification.manage；POST /v1/positions/{id}/requirements） |
| `hr-movements` | 7 | lifecycle.checklist.update（更新入职任务；lifecycle.checklist.manage；PATCH /v1/onboarding-tasks/{id}）<br>lifecycle.offboarding.create（发起离职；lifecycle.offboard.manage；POST /v1/lifecycle/offboardings）<br>lifecycle.onboarding.create（发起入职；lifecycle.onboarding.manage；POST /v1/lifecycle/onboarding）<br>lifecycle.probation.create（发起转正；lifecycle.probation.manage；POST /v1/lifecycle/probation-confirmations）<br>lifecycle.salary-change.create（发起调薪；lifecycle.terms.manage；POST /v1/lifecycle/salary-changes）<br>lifecycle.secondment.create（发起借调；lifecycle.secondment.manage；POST /v1/lifecycle/secondments）<br>lifecycle.transfer.create（发起调岗；lifecycle.transfer.manage；POST /v1/lifecycle/transfers） |
| `hr-contracts` | 3 | createContractTemplate（新增合同模板；people.contract.template.manage；POST /v1/contract-templates）<br>people.contracts.create（签订劳动合同；people.contract.manage；POST /v1/employments/{employmentId}/contracts）<br>publishContractTemplate（发布合同模板；people.contract.template.manage；POST /v1/contract-templates/{id}/publish） |
| `hr-contracts-by-id` | 3 | people.contract.detail.activate（激活劳动合同；people.contract.manage；POST /v1/employment-contracts/{id}/activate）<br>people.contract.detail.amend（新增合同变更；people.contract.amend；POST /v1/employment-contracts/{id}/amendments）<br>people.contract.detail.terminate（终止劳动合同；people.contract.terminate；POST /v1/employment-contracts/{id}/terminate） |
| `attendance` | 9 | attendance.close（考勤关账；time.attendance.manage；POST /v1/time/attendance/closings）<br>attendance.correction.request（发起补卡；time.attendance.correct.request；POST /v1/time/attendance/corrections）<br>attendance.recalculate（重算考勤月；time.attendance.manage；POST /v1/time/attendance/recalculate）<br>attendance.reopen（重开考勤月结；time.attendance.reopen；POST /v1/time/attendance/closings/{id}/reopen）<br>attendance.rule.publish（发布考勤规则版本；time.attendance.rule.manage；POST /v1/time/attendance/rules）<br>attendance.schedule.create（保存排班；time.shift.schedule.manage；POST /v1/time/shift-schedules）<br>attendance.shift.create（创建班次；time.shift.manage；POST /v1/time/shifts）<br>attendance.shift.disable（停用班次；time.shift.manage；POST /v1/time/shifts/{id}/disable）<br>attendance.shift.version（发布班次新版本；time.shift.manage；PATCH /v1/time/shifts/{id}） |
| `leave` | 8 | leave.policy.create（发布假期规则版本；time.leave.policy.manage；POST /v1/time/leave/policies）<br>leave.policy.retire（停用假期规则版本；time.leave.policy.manage；POST /v1/time/leave/policies/{id}/retire）<br>leave.request.cancel（撤回请假申请；time.leave.request.cancel；POST /v1/time/leave/requests/{caseId}/cancel）<br>leave.request.on-behalf（代员工申请请假；time.leave.request.on-behalf；POST /v1/time/leave/requests/on-behalf）<br>leave.request.revoke（销假冲正；time.leave.admin；POST /v1/time/leave/requests/{caseId}/revoke）<br>leave.request.self（提交本人请假；time.leave.request；POST /v1/time/leave/requests）<br>leave.type.create（新增假期类型；time.leave.type.manage；POST /v1/time/leave/types）<br>leave.type.update（编辑假期类型；time.leave.type.manage；PATCH /v1/time/leave/types/{id}） |
| `overtime` | 6 | overtime.policy.create（新建加班规则版本；time.overtime.manage；POST /v1/time/overtime/policies）<br>overtime.policy.retire（停用加班规则版本；time.overtime.manage；POST /v1/time/overtime/policies/{id}/retire）<br>overtime.request.approve（审批加班申请；time.overtime.manage；POST /v1/time/overtime/requests/{id}/approve）<br>overtime.request.confirm（确认加班时长；time.overtime.confirm；POST /v1/time/overtime/requests/{id}/confirm）<br>overtime.request.self（提交本人加班；time.overtime.request；POST /v1/time/overtime/requests）<br>overtime.settlement.create（结算加班；time.overtime.settle；POST /v1/overtime/records/{recordId}/settlements） |
| `travel` | 6 | travel.expense.claim（登记出差费用；time.travel.expense.manage；POST /v1/travel/expenses）<br>travel.policy.publish（发布差旅政策；time.travel.policy.manage；POST /v1/travel/policies）<br>travel.request.approve（审批出差申请；time.travel.approve；POST /v1/travel/requests/{id}/approve）<br>travel.request.cancel（取消出差申请；time.travel.request；POST /v1/travel/requests/{id}/cancel）<br>travel.request.change（申请出差变更；time.travel.request；POST /v1/travel/requests/{id}/change）<br>travel.request.create（申请出差；time.travel.request；POST /v1/travel/requests） |
| `payroll` | 11 | payroll.compensation.create（新增薪资档案版本；payroll.compensation.manage；POST /v1/payroll/employee-plans）<br>payroll.item.create（新增薪资项目；payroll.run.prepare；POST /v1/payroll/items）<br>payroll.item.retire（停用薪资项目；payroll.run.prepare；POST /v1/payroll/items/{id}/retire）<br>payroll.item.version（复制薪资项目为新版本；payroll.run.prepare；POST /v1/payroll/items/{id}/versions）<br>payroll.rule-version.create（创建薪酬规则版本；payroll.run.prepare；POST /v1/payroll/scheme-items/{id}/rules）<br>payroll.rule-version.publish（发布薪酬规则版本；payroll.run.prepare；POST /v1/payroll/rules/{id}/publish）<br>payroll.rule-version.retire（退役薪酬规则版本；payroll.run.prepare；POST /v1/payroll/rules/{id}/retire）<br>payroll.run.create（创建工资批次；payroll.run.prepare；POST /v1/payroll/runs）<br>payroll.run.publish（发布工资批次；payroll.run.publish；POST /v1/payroll/runs/{id}/publish）<br>payroll.run.review（复核工资批次；payroll.run.review；POST /v1/payroll/runs/{id}/review）<br>payroll.scheme.create（新建薪酬方案；payroll.run.prepare；POST /v1/payroll/schemes） |
| `payroll-run-detail` | 12 | payroll.run.detail.approve（审批工资批次；payroll.run.approve；POST /v1/payroll/runs/{id}/approve）<br>payroll.run.detail.assign-member（预分配工资批次成员；payroll.run.prepare；POST /v1/payroll/runs/{id}/members）<br>payroll.run.detail.calculate（试算工资批次；payroll.run.prepare；POST /v1/payroll/runs/{id}/calculate）<br>payroll.run.detail.cancel（取消工资批次；payroll.run.prepare；POST /v1/payroll/runs/{id}/cancel）<br>payroll.run.detail.close（关闭工资批次；payroll.run.close；POST /v1/payroll/runs/{id}/close）<br>payroll.run.detail.correct（创建冲正批次；payroll.run.correct；POST /v1/payroll/runs/{id}/corrections）<br>payroll.run.detail.lock-inputs（锁定计薪数据；payroll.run.prepare；POST /v1/payroll/runs/{id}/lock-inputs）<br>payroll.run.detail.mark-paid（登记工资发放；payroll.run.close；POST /v1/payroll/runs/{id}/mark-paid）<br>payroll.run.detail.publish（发布工资批次；payroll.run.publish；POST /v1/payroll/runs/{id}/publish）<br>payroll.run.detail.reopen（重开工资批次；payroll.run.reopen；POST /v1/payroll/runs/{id}/reopen）<br>payroll.run.detail.review（复核工资批次；payroll.run.review；POST /v1/payroll/runs/{id}/review）<br>payroll.run.detail.void-correction（作废未支付更正；payroll.run.correct；POST /v1/payroll/runs/{id}/corrections/void） |
| `performance` | 5 | performance.appeal.create（提交绩效申诉；performance.appeal.manage；POST /v1/performance/reviews/{id}/appeals）<br>performance.bonus-mapping.approve（审批绩效奖金映射；performance.result.publish；POST /v1/performance/bonus-mappings/{id}/approve）<br>performance.bonus-mapping.create（创建绩效奖金映射；performance.result.publish；POST /v1/performance/bonus-mappings）<br>performance.cycle.create（新建绩效周期；performance.cycle.manage；POST /v1/performance/cycles）<br>performance.cycle.publish（发布绩效结果；performance.result.publish；POST /v1/performance/cycles/{id}/publish） |
| `performance-cycle-detail` | 3 | calibratePerformanceReview（校准绩效评估；performance.calibration.manage；POST /v1/performance/reviews/{id}/calibration）<br>performanceReviewsStore（新增绩效评估；performance.review.manage；POST /v1/performance/reviews）<br>performanceReviewsSubmit（提交绩效评估；performance.review.submit；POST /v1/performance/reviews/{id}/submit） |
| `recruitment-requests` | 4 | publishRequisitionOpening（发布招聘职位；recruitment.requisition.manage；POST /v1/recruitment/requisitions/{id}/openings）<br>recruitment.requisitions.close（关闭招聘需求；recruitment.requisition.manage；POST /v1/recruitment/requisitions/{id}/close）<br>recruitment.requisitions.create（发起招聘需求；recruitment.requisition.manage；POST /v1/recruitment/requisitions）<br>recruitment.requisitions.update（修改招聘需求；recruitment.requisition.manage；PATCH /v1/recruitment/requisitions/{id}） |
| `recruitment-candidates` | 7 | recruitment.applications.create（新增应聘申请；recruitment.candidate.manage；POST /v1/recruitment/candidates/{id}/applications）<br>recruitment.candidates.convert（录用转入职；recruitment.candidate.convert；POST /v1/recruitment/candidates/{id}/convert）<br>recruitment.candidates.import（导入候选人；recruitment.candidate.import；POST /v1/recruitment/candidates/imports）<br>recruitment.candidates.move.stage（推进候选人阶段；recruitment.candidate.manage；PATCH /v1/recruitment/candidates/{id}/stage）<br>recruitment.candidates.talent-pool（加入人才库；recruitment.talent-pool.manage；POST /v1/recruitment/candidates/{id}/talent-pool）<br>recruitment.offers.accept（接受录用通知；recruitment.offer.accept；POST /v1/recruitment/offers/{id}/accept）<br>recruitment.offers.create（创建 Offer；recruitment.offer.manage；POST /v1/recruitment/offers） |
| `recruitment-candidates-by-id` | 3 | recruitmentCandidateCommunicationsStore（记录候选人沟通；recruitment.communication.manage；POST /v1/recruitment/candidates/{id}/communications）<br>recruitmentCandidateEvaluationsStore（记录候选人评估；recruitment.evaluation.manage；POST /v1/recruitment/candidates/{id}/evaluations）<br>recruitmentInterviewsStore（安排候选人面试；recruitment.interview.manage；POST /v1/recruitment/candidates/{id}/interviews） |
| `training` | 15 | training.courses.update（更新培训课程；training.course.manage；PATCH /v1/training/courses/{id}）<br>training.enrollments.cancel（取消培训报名；training.enrollment.manage；POST /v1/training/enrollments/{id}/cancel）<br>training.exam.attempt（提交培训考试；training.exam.manage；POST /v1/training/exams/{id}/attempts）<br>training.program.create（新建培训项目；training.program.manage；POST /v1/training/programs）<br>training.programs.update（更新培训项目；training.program.manage；PATCH /v1/training/programs/{id}）<br>training.sessions.update（更新培训场次；training.session.manage；PATCH /v1/training/sessions/{id}）<br>trainingCoursesStore（新增培训课程；training.course.manage；POST /v1/training/courses）<br>trainingEnrollmentsComplete（完成培训报名；training.completion.manage；POST /v1/training/enrollments/{id}/complete）<br>trainingEnrollmentsStore（新增培训报名；training.enrollment.manage；POST /v1/training/enrollments）<br>trainingExamsPublish（发布培训考试；training.exam.manage；POST /v1/training/exams/{id}/publish）<br>trainingExamsStore（新增培训考试；training.exam.manage；POST /v1/training/exams）<br>trainingFeedbackStore（提交培训反馈；training.feedback.manage；POST /v1/training/feedback）<br>trainingPlansStore（新增培训计划；training.plan.manage；POST /v1/training/plans）<br>trainingSessionCheckinsStore（培训签到；training.checkin.manage；POST /v1/training/sessions/{id}/checkins）<br>trainingSessionsStore（新增培训场次；training.session.manage；POST /v1/training/sessions） |
| `notices` | 15 | engagement.notice-templates.create（发布公告模板版本；engagement.notice.manage；POST /v1/engagement/notice-templates）<br>engagement.notices.archive（归档公告；engagement.notice.manage；POST /v1/engagement/notices/{notice}/archive）<br>engagement.notices.audience-preview（预览公告受众；engagement.notice.manage；POST /v1/engagement/notices/audience-preview）<br>engagement.notices.create（保存公告草稿；engagement.notice.manage；POST /v1/engagement/notices）<br>engagement.notices.create-revision（创建下一版公告草稿；engagement.notice.manage；POST /v1/engagement/notices/{notice}/revisions）<br>engagement.notices.decide（公告审批决定；engagement.notice.publish；POST /v1/engagement/notices/{notice}/decision）<br>engagement.notices.publish-approved（发布已批准公告；engagement.notice.publish；POST /v1/engagement/notices/{notice}/publish）<br>engagement.notices.remind（催阅未读受众；engagement.notice.manage；POST /v1/engagement/notices/{notice}/remind）<br>engagement.notices.restore（恢复公告；engagement.notice.manage；POST /v1/engagement/notices/{notice}/restore）<br>engagement.notices.restore-trash（从回收站恢复公告；engagement.notice.manage；POST /v1/engagement/notices/{notice}/restore-trash）<br>engagement.notices.retract（撤回公告；engagement.notice.publish；POST /v1/engagement/notices/{notice}/retract）<br>engagement.notices.submit（提交公告审批；engagement.notice.manage；POST /v1/engagement/notices/{notice}/submit）<br>engagement.notices.trash（移入回收站；engagement.notice.manage；DELETE /v1/engagement/notices/{notice}）<br>engagement.notices.update（保存公告草稿；engagement.notice.manage；PATCH /v1/engagement/notices/{notice}）<br>engagementNoticesAcknowledge（确认公告；engagement.notice.read；POST /v1/engagement/notices/{notice}/acknowledge） |
| `account` | 6 | account.mfa.confirm（确认动态口令；iam.session.manage；POST /v1/auth/mfa/totp/confirm）<br>account.mfa.disable（停用双因素认证；iam.session.manage；POST /v1/auth/mfa/totp/disable）<br>account.mfa.enroll（绑定动态口令；iam.session.manage；POST /v1/auth/mfa/totp/enroll）<br>account.password.change（修改登录密码；iam.session.manage；POST /v1/auth/password）<br>account.sessions.revoke（撤销会话；iam.session.manage；DELETE /v1/auth/sessions/{id}）<br>account.sessions.revoke.all（退出全部会话；iam.session.manage；POST /v1/auth/logout-all） |
| `system-users` | 7 | system.users.assign.roles（分配角色；iam.user.assign-roles；PUT /v1/users/{id}/role-bindings）<br>system.users.create（新增用户；iam.user.create；POST /v1/users）<br>system.users.disable（停用用户；iam.user.disable；POST /v1/users/{id}/disable）<br>system.users.edit（编辑用户；iam.user.update；PATCH /v1/users/{id}）<br>system.users.enable（启用用户；iam.user.update；POST /v1/users/{id}/enable）<br>system.users.reset-password（重置密码；iam.user.reset-password；POST /v1/users/{id}/reset-password）<br>system.users.revoke-sessions（撤销全部会话；iam.user.revoke-session；POST /v1/users/{id}/revoke-sessions） |
| `system-roles` | 8 | system.roles.activate（启用角色；iam.role.update；POST /v1/roles/{id}/activate）<br>system.roles.copy（复制角色；iam.role.copy；POST /v1/roles/{id}/copy）<br>system.roles.create（新增角色；iam.role.create；POST /v1/roles）<br>system.roles.delete（删除角色；iam.role.delete；DELETE /v1/roles/{id}）<br>system.roles.disable（停用角色；iam.role.update；POST /v1/roles/{id}/disable）<br>system.roles.members（维护角色成员；iam.user.assign-roles；POST /v1/roles/{id}/member-changes）<br>system.roles.rename（重命名角色；iam.role.update；PATCH /v1/roles/{id}）<br>system.roles.save-authorization（保存角色授权；iam.role.authorize；PUT /v1/roles/{id}/authorization） |
| `system-pages` | 8 | system.pages.configure-permissions（配置页面权限；iam.page.bind-permission；PUT /v1/system/pages/{pageCode}/permissions）<br>system.pages.create（新增页面节点；iam.page.create；POST /v1/system/pages）<br>system.pages.delete（删除或退役页面；iam.page.delete；DELETE /v1/system/pages/{pageCode}）<br>system.pages.disable（停用页面；iam.page.disable；POST /v1/system/pages/{pageCode}/disable）<br>system.pages.publish（发布页面；iam.page.publish；POST /v1/system/pages/{pageCode}/publish）<br>system.pages.sync（同步页面资源；iam.page.sync；POST /v1/system/pages/sync）<br>system.pages.ui-permissions.manage（维护页面业务权限；iam.page.bind-permission；PUT /v1/system/pages/{pageCode}/ui-permissions）<br>system.pages.update（编辑页面元数据；iam.page.update；PATCH /v1/system/pages/{pageCode}） |
| `system-permissions` | 6 | deleteAdminPermissionDraft（删除权限草稿；iam.permission.retire；DELETE /v1/system/permissions/{code}）<br>system.permissions.activate（恢复权限资源；iam.permission.activate；POST /v1/system/permissions/{code}/activate）<br>system.permissions.bind-page（关联页面权限；iam.page.bind-permission；PUT /v1/system/pages/{pageCode}/permissions）<br>system.permissions.create（新增权限资源；iam.permission.create；POST /v1/system/permissions）<br>system.permissions.retire（停用权限资源；iam.permission.retire；POST /v1/system/permissions/{code}/retire）<br>system.permissions.update（编辑权限元数据；iam.permission.update；PATCH /v1/system/permissions/{code}） |
| `workflow` | 4 | workflow.case.decide（处理审批决定；workflow.case.decide；POST /v1/cases/{caseId}/decisions）<br>workflow.case.withdraw（撤回审批事项；workflow.case.create；POST /v1/cases/{id}/withdraw）<br>workflow.effect.retry（重试失效效果；workflow.case.admin；POST /v1/effects/{id}/retry）<br>workflow.template.version.create（新建流程模板版本；workflow.template.manage；POST /v1/workflow/templates） |
| `benefits` | 5 | benefit.enrollment.create（新增参保登记；benefit.manage；POST /v1/benefits/enrollments）<br>benefit.plan.create（创建福利方案版本；benefit.manage；POST /v1/benefits/plans）<br>benefit.transaction.record（登记福利发放；benefit.manage；POST /v1/benefits/transactions）<br>benefit.transaction.reverse（冲销福利缴款；benefit.manage；POST /v1/benefits/transactions/{id}/reverse）<br>payrollv1_payroll_statutory_parameters_post（新增法定参数版本；payroll.parameters.manage；POST /v1/payroll/statutory-parameters） |
| `system-settings` | 5 | system.settings.calendar.publish（发布工作日历；time.calendar.manage；POST /v1/system/calendars/publish）<br>system.settings.company-profile.save（保存公司资料；system.settings.manage；PATCH /v1/system/company-profile）<br>system.settings.dictionary.update（保存字典项；system.dictionary.manage；PATCH /v1/system/dictionaries/{id}）<br>system.settings.feature.update（变更功能开关；platform.feature.manage；PUT /v1/platform/features/{flag}）<br>system.settings.parameter.update（保存系统参数；system.parameter.manage；PUT /v1/system/parameters） |
| `notifications` | 2 | engagementNotificationsRead（标记通知已读；notification.read；POST /v1/engagement/notifications/{notification}/read）<br>notifications.delivery.retry（重试消息投递；notification.delivery.manage；POST /v1/notifications/deliveries/{id}/retry） |
| `system-audit` | 5 | platform.imports.commit（提交导入；platform.import.job.manage；POST /v1/imports/jobs/{id}/commit）<br>platform.imports.retry（重试失败行；platform.import.job.manage；POST /v1/imports/jobs/{id}/retry-failed）<br>platform.imports.upload（上传导入文件；platform.import.job.manage；POST /v1/imports/jobs）<br>platform.imports.validate（校验导入文件；platform.import.job.manage；POST /v1/imports/jobs/{id}/validate）<br>system.audit.export（导出安全审计；iam.audit.read；POST /v1/audit/events/export） |

## 附录 B：UI business permission 全清单（26 key / 124 ops）

| permission_key | page_code | kind | 操作 |
|---|---|---|---|
| `time.attendance` | `attendance` | TAB | create（登记考勤）、delete（删除记录）、export（导出考勤）、import（导入考勤）、read（查看考勤）、update（修正考勤） |
| `benefits.plan` | `benefits` | RESOURCE | create（新增方案）、delete（冲销记录）、read（查看福利）、update（编辑福利） |
| `people.employee.detail` | `employee-detail` | RESOURCE | create（新增明细）、delete（删除明细）、read（查看详情）、update（编辑明细） |
| `people.contract` | `hr-contracts` | RESOURCE | archive（归档合同）、create（新增合同）、create_template（新建合同模板）、publish_template（发布合同模板）、read（查看合同）、update（编辑合同） |
| `people.contract.detail` | `hr-contracts-by-id` | RESOURCE | read（查看合同详情）、update（续签合同） |
| `people.department` | `hr-departments` | RESOURCE | create（新增部门）、delete（移除成员）、export（导出组织）、read（查看组织）、update（编辑部门） |
| `people.employee` | `hr-employees` | RESOURCE | create（新增员工）、delete（归档员工）、export（导出员工）、import（导入员工）、read（查看档案）、restore（恢复员工）、update（编辑员工） |
| `people.movement` | `hr-movements` | RESOURCE | approve（审批异动）、create（发起异动）、read（查看异动）、update（编辑异动） |
| `people.position` | `hr-positions` | RESOURCE | create（新增岗位）、export（导出岗位）、import（导入岗位）、read（查看岗位）、update（编辑岗位） |
| `time.leave` | `leave` | TAB | approve（审批请假）、create（代申请请假）、delete（撤回或销假）、read（查看请假）、update（调整请假） |
| `platform.notice` | `notices` | RESOURCE | archive（归档公告）、create（新建公告）、delete（移入回收站）、publish（发布公告）、read（查看公告）、update（编辑公告） |
| `time.overtime` | `overtime` | TAB | approve（审批加班）、create（登记加班）、read（查看加班）、update（编辑加班） |
| `payroll.run` | `payroll` | RESOURCE | approve（审批薪资）、create（创建批次）、publish（发布薪资）、read（查看薪资）、update（编辑批次） |
| `payroll.run.detail` | `payroll-run-detail` | RESOURCE | publish（发布批次）、read（查看详情）、update（修正批次） |
| `talent.performance` | `performance` | RESOURCE | approve（审核绩效）、create（创建绩效）、publish（发布绩效）、read（查看绩效）、update（编辑绩效） |
| `talent.recruitment` | `recruitment-candidates` | RESOURCE | approve（审批录用）、create（新增候选人）、read（查看招聘）、update（推进候选人） |
| `reporting.report` | `reports` | RESOURCE | export（导出报表）、read（查看报表） |
| `platform.audit` | `system-audit` | SECTION | export（导出审计）、read（查看审计） |
| `platform.system-pages` | `system-pages` | TAB | create（新增页面）、deactivate（停用页面）、publish（发布页面）、read（查看页面）、update（编辑页面） |
| `platform.page-ui-permissions` | `system-pages` | SECTION | create（新增业务权限）、delete（删除业务权限）、read（查看业务权限）、update（编辑业务权限） |
| `platform.system-permissions` | `system-permissions` | TAB | activate（恢复权限）、create（新增权限）、deactivate（停用权限）、delete（删除权限草稿）、read（查看权限）、update（编辑权限） |
| `platform.system-roles` | `system-roles` | TAB | activate（启用角色）、assign（分配成员）、create（新增角色）、deactivate（停用角色）、delete（删除角色）、read（查看角色）、update（编辑角色） |
| `platform.system-users` | `system-users` | TAB | activate（启用用户）、assign（分配角色）、create（新增用户）、deactivate（停用用户）、read（查看用户）、reset_password（重置密码）、revoke_sessions（撤销会话）、update（编辑用户） |
| `talent.training` | `training` | RESOURCE | create（创建培训）、delete（取消报名）、publish（发布考试）、read（查看培训）、update（编辑培训） |
| `time.travel` | `travel` | RESOURCE | approve（审批出差）、create（申请出差）、publish（发布差旅政策）、read（查看出差）、update（变更出差） |
| `platform.workflow` | `workflow` | RESOURCE | approve（处理审批）、create（创建模板）、read（查看审批）、review（重试效果）、update（撤回事项） |

## 附录 C：盘点方法与可复核命令

- 路由/页面以 `router/registry.ts` 的 `PAGE_REGISTRY` 为源，解析 38 项；实际 router 记录从 `router/index.ts` 逐项重建。
- Vue 文件使用 `@vue/compiler-sfc` parse（219 个文件，0 error），遍历 template AST 提取 `el-button`、links、tab、form controls，保留 SFC 行号。
- 字段分类：搜索/筛选（祖先 SearchPanel/SearchField）、表单（BusinessField/BusinessForm/FormDialog/FormDrawer/el-form）、表格内、行内其他。
- PageAction 与 UI business permission 分别解析 `generated/pageActions.ts` 与 `generated/uiBusinessPermissions.ts`；与 UI 源码的 permission key 做了静态引用校验。
- 实测只运行只读审计命令：`node scripts/audit_page_components.mjs`（ok）、`node scripts/audit_action_manifest.mjs`（ok，38 pages/207 actions/49 service actions/49 write gaps）、`node scripts/audit_page_model.mjs`（ok）、`node scripts/audit_frontend_modules.mjs`（ok，220 files scanned）、`node scripts/audit_ui_business_permission_manifest.mjs`（ok，124 rows）。没有运行 browser/real backend。
- 未执行 `pnpm test:unit`、`pnpm test:e2e` 或 `gate:all`；本文所有通过/失败判断均为静态源码事实，未把 skip/未执行写成 PASS。

> 本盘点没有把任何未执行的测试写成 PASS；E2E/单元测试数量为源码声明数，执行结果不在本次范围内。

