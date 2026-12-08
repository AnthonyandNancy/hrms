# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` 或 `superpowers:subagent-driven-development`，按本文件顺序逐项实施。使用 checkbox 记录进度；不得把计划中尚未执行的行为或检查写成完成。

**Feature:** 后台管理系统 24 项审计缺陷及相关质量门禁修复。

**Goal:** 闭合已确认的页面、主体、权限、审批、时间、导出与异步执行缺陷，并恢复可证明的回归验证基础。

**Architecture:** 保持模块化单体、单表单写入方、现有 IAM/Authorizer、CommandRunner、Workflow/Payroll 状态机。优先修复既有调用链；仅为缺失的考勤执行证据和关闭后薪资导出证据增加所属模块内的持久记录。

**Tech Stack:** PHP 8.4；Laravel 13.43.0；PHPUnit 12.5.45；Pint 1.32.3；Larastan 3.15.0；Vue 3.5.46；TypeScript 5.9.3；Pinia 3.0.4；Element Plus 2.14.8；Axios 1.21.1；Day.js 1.11.23；Vitest 3.2.7；Playwright 1.62.1；pnpm 10.34.5；根项目 Node >=24。

**Date:** 2026-12-07，计划日期按 Asia/Singapore。

**Audit baseline:** `770d945cb8ba82ae6e72ca45af9ba09d20060177`。

**Plan baseline:** `8fe5b9307e7c63f6783ea3647cfa073610d584e6`。调查结束时，两个基线在 `backend`、`frontend`、`scripts`、`deploy`、`docs/openapi` 无源码差异；执行前必须重新核对。

**Status:** EXECUTING。用户已于 2026-12-07 确认进入 Coding；迁移、数据修复和存量授权仍按各 Step 的边界执行。

## Global Constraints

- 用户已于 2026-12-07 明确确认 Coding；不得自动提交、部署、迁移未知/共享业务库或修改实际业务账户授权。隔离合成测试库可按计划重建。
- 执行阶段只修改各 Step 的 Target 和本文件声明的共享配套文件；遇到阻力、额外文件、原判断不成立，先记录有源码/验证依据的 `Plan Adjustment`，依用户最新授权按仓库原则修订后继续。不得借此引入无关重构、授权绕过或改变不可变历史。
- 遵守根 `AGENTS.md`、`backend/AGENTS.md`、`docs/05-ui-guidelines.md`、ADR-0040/0041/0042/0043/0044/0049。计划创建时 `.ai/rules` 不存在；执行时若出现，先读 index 和路径匹配规则。
- 每个行为修复按有意义的 RED → 最小实现 → GREEN 推进；若现有测试已准确失败，可复用并记录失败原因。纯排版不增加镜像测试。
- Actor 只来自认证会话；员工 subject 显式选择或来自所属领域记录。员工创建不默认创建 IAM 账号；不恢复员工门户、业务 SELF、强制 MFA、租户控制面或永久管理员。
- 一个 IAM、一条角色写路径、一个代码白名单。页面、菜单、UI grant、capability、scope、field ceiling 独立；不以角色名、wildcard、privileged 绕过对象 SoD。
- 表只有一个所属模块写入方；跨模块经 Contracts/投影。新增持久表限于 Step 19 的 Time job 和 Step 25 的 Payroll artifact，不造通用任务/证据平台。
- 不编辑已合并迁移。新迁移使用匿名类；实施前读真实 schema/index，迁移只先在隔离测试库执行。
- 不改变薪资算法、金额精度、发布/审批状态机、冻结历史、已发布快照；金额维持整数最小货币单位。
- UTC 存储 instant；公司 profile 的 IANA zone/calendar 决定业务日期。IAM validity 保留 UTC calendar date 和 exclusive end，不能与公司业务日混用。
- 不加依赖或新 UI 库；复用已有 Element Plus/shared primitives、Day.js 插件、Symfony YAML。
- 新/变更 API 同步 OpenAPI 3.1、route、action、negative tests 和生成物。生成文件只经现有生成器更新。
- 未执行为 `NOT RUN`；缺条件为 `BLOCKED`；失败为 `FAIL`；实际通过才为 `PASS`。历史证据不能继承为本实现版本的 PASS。
- 按用户最新执行要求，优先代码→验证→修正；不逐文件同步文档。`Changed Files Tracking` 最终从实际 diff 汇总；完成 Step 后汇报并更新 `Execution Log`。未获授权不 commit/push。
- 禁止通过 `2>/dev/null`、`2>nul` 等重定向掩盖命令错误；当前 Windows shell 曾产生空 `nul` 文件。既有 `nul` 不属于修复范围，不清理、不 stage。

## 1. Goal

### 1.1 修改目标

1. 覆盖 `docs/testing/后台管理系统全量测试与缺陷审计报告.md` 的 BUG-0001—BUG-0024。
2. 将 103 条登记用例的 27 条历史 FAIL 转成可执行的正负验收，并防止既有 76 条 PASS 的相关流程回归。
3. 修复报告相关门禁问题：145 条 PHPUnit 历史失败的 runner/fixture/契约/生产问题、6 条 PHPStan、真实模块边界违规、532 条前端 lint warning 和 systemPermissions 单测失败。
4. 验证最小真实 HTTP/DB/browser/worker 闭环；保留授权拒绝、历史不可变性和幂等原意。

### 1.2 不包含内容

- 不重新讨论已确认需求，不进行无关重构、全量视觉重做、通用任务平台或未来能力抽象。
- 不恢复旧附件子路由、退役 IAM 写通道、员工业务 SELF 或自动账号开通。
- 不将归档改成离职，不补造任职/归档历史区间，不重写 Payroll 历史人员集合。
- 不移动既有 leave ledger 记账日期，不批量修复存量账户/角色；实际数据修复和存量授权变更须有单独可审阅输入及执行授权。
- 不自动 close/reopen 考勤或薪资，不为未来日期制造 ABSENT，不自定当日结算时间。
- 不把专属 MySQL 测试简单 skip 取得绿灯，不删除原业务断言，不把多个历史独立检查拼成完整 gate PASS。

### 1.3 成功标准

- 24 个缺陷均有对应 Step、准确修复或明确受阻原因、回归结果和剩余风险。
- API、UI、worker、数据库及授权投影的行为一致；错误有明确反馈而非空白、假成功或旧员工数据。
- 新建 Time job 从 202 经真实 worker 得到持久结果；CLOSED Payroll 导出成功且 run 零更新、回执仍可核验。
- 受影响 contract/unit/feature/typecheck/lint/build 和最小真实闭环有证据；完整提交门禁按根规则执行，未运行项目如实标记。
- 每个实际改动文件出现在第 4 节；每个完成步骤在第 7 节有日志；超出范围先获批。

## 2. Current Understanding

### 2.1 当前实现与模块

前端 Vue/Pinia 从 `/me` 和 `/me/permissions` 获取身份、页面、UI grant、capability、scope 信息；Element Plus 页面使用 shared form/search/picker。后端 Laravel 的认证、capability、对象 Authorizer、领域 command 和查询投影分别承担不同层次约束。大量写接口已有 CommandRunner/Time wrapper/领域 source ledger，不能按是否挂 middleware 判断幂等。

主要模块为 IAM、People、Organization、Lifecycle、Workflow、Time、Engagement、Reporting、Payroll、Talent、Platform。跨模块链必须经现有 Contract；表归属由 ModuleBoundaryScanner 等规则约束。

### 2.2 已确认调用链

| 链 | 当前断点 | 执行 Step |
| --- | --- | --- |
| role preset → role authorization → session projection → reports gate | LINE_MANAGER 缺 UI read；无 fallback | 4—5 |
| leave subject → picker → applied query → balances/ledger | read 与 write 混判、picker 卸载、漏 subject、跨主体旧响应 | 6 |
| AppShell → app store → dashboard；DashboardPage → dated dashboard | shell 重复完整快照 | 7 |
| login Axios → store → LoginView | 绕过 ApiError；401 文案缺上下文 | 8 |
| notice command → Unicode summary → JSON/idempotency result | 非 Unicode 分行导致 invalid UTF-8 | 9 |
| notice created_by/publish_at → service/teaser → UI | null 作者；草稿日期被展示为发布时间 | 10 |
| leave request → account → reserve → balance projection | future opened_on 隐藏今日预留；available 被 abs | 11 |
| role assignment UI → server ceiling → versioned binding write | 前端无合法期限投影 | 12 |
| demo install → roles → role-bindings → materializer/session | EMPLOYEE 悬空；初始化顺序与存量 generation | 13 |
| unsafe route → CSRF → authorization → idempotency → owner write | 113 缺 CSRF；部分 middleware replay 次序/事务错误 | 14—16 |
| report export → queued principal → rows/scope → artifact → download | authVersion=1、定义字段不匹配、授权/worker 闭环 | 17 |
| workforce rows → projection upsert/index → metrics | identity 少 metric；当前归档和 freshness 不一致 | 18 |
| recalculate HTTP → Time job → worker → calculator → independent close → payroll | 202 后没有执行链 | 19 |
| onboarding UI → facade/Lifecycle intent → case → effect → assignment | 主管输入不可达/丢失 | 20 |
| manager assignment/link → IAM eligibility → Case task → Decision | 最低 ID 错派、direct task 自审批绕过 | 21 |
| settings file picker → employee detail files Tab → document API/download | 旧 URL；对象授权链尚需闭合 | 22 |
| payroll facts → allowed-actions → action dialog → ApprovalService | SoD 投影不一致、readOnly 禁用动作、付款参数空 | 23—24 |
| payroll export → CLOSED guard → receipt hash | 导出写不可变 run；删除写入又丢回执证据 | 25 |
| training directory/local form → API → UTC DB → display/edit/checkin | boolean 序列化；墙钟拼 Z、编辑截 UTC、签到无 offset | 26—27 |

### 2.3 证据边界和报告校正

- CSV 共 103 条：76 PASS / 27 FAIL；BUG-0010、0019 缺关联 case，BUG-0013 应为 PEOPLE-011。
- ReportsPage 已有 allSettled；EmployeePicker/文件模块已存在；notice 失败链已有外层事务；不能重复修复或据错误 URL 推断模块不存在。
- Reporting 基线无 `scope_snapshot_json`；导出 fingerprint 在 `audit_trail_json`。MetricQueryBuilder 的 row scope 实际用 `reporting.dashboard.read`，必须与 report/export 契约核对。
- archived_at 是当前状态字段，restore 清空；本计划采用当前管理可见状态＋as-of 任职，不宣称永久历史归档区间。
- 文件 capability 和签名不证明 employment scope；完整 exploit 尚未验证，不标安全 PASS 或已确认可利用。
- 145 历史 PHPUnit 失败：MySQL 环境36；Workflow56；Time21；CapabilityGuard1；Import/People fixture6；旧写入口/MFA断言8；角色集合3；Reporting fixture4；Contract8；Architecture2。前置故障修好后，后续断言仍需运行。
- 当前工作区既有 `?? nul`，0 字节，前期 shell 重定向副产物嫌疑；不属于本计划修改。创建计划前业务源码未有本调查写入。

### 2.4 执行顺序与共享文件

按 Step 1→28 顺序执行。只在已完成依赖、文件完全不重叠时才可委派并行任务；协调者统一更新本计划和共享生成物。

下列配套文件是所有明确 API/route/action 改动的预声明范围，仅由实际需要它们的 Step 修改，不能借此更改其他端点：

- `backend/routes/api.php`
- `docs/openapi/openapi.yaml`；IAM 同步片段 `docs/openapi/iam.yaml`
- `frontend/src/generated/api.ts`
- `frontend/src/router/registry.ts`（仅现有页面动作与新考勤局部动作登记，不新建页面）
- `docs/generated/action-input.json`
- `docs/generated/page-actions.json`
- `docs/generated/registered-resources.json`
- `frontend/src/generated/pageActions.ts`
- `backend/app/Modules/IAM/Authorization/pageActions.generated.php`
- `backend/app/Modules/IAM/Authorization/registeredResources.generated.php`
- `docs/implementation/v27/resource-contract.json`
- `docs/implementation/v27/action-disposition.csv`
- `docs/audit/2026-11-25-v11-legacy-routes.md`
- `backend/tests/Contract/OpenApiContractTest.php`
- `backend/tests/Contract/IamOpenApiContractTest.php`
- `backend/tests/Contract/LegacyRouteInventoryTest.php`
- `backend/tests/Contract/V27RegisteredResourceContractTest.php`
- 本执行计划。

仅增加业务 UI permission pair 时才同步现有 UI manifest 生成物：`frontend/src/generated/uiBusinessPermissions.ts`、`backend/app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php`、`docs/generated/ui-business-permissions.json`。生成器实际若输出额外文件，先登记 Plan Adjustment，不能擅自 stage。

### 2.5 通用 RED/GREEN 与命令约定

- 各 Step 的 checklist 是实际执行单位；行为断言先写、运行确认正确失败，再修改生产代码。测试文件修改后重跑同一文件。
- 下文 `PHPUNIT` 指在 `backend` 目录运行：`& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit`。例如 `PHPUNIT tests/Feature/Reporting` 不是新脚本，而是此命令前缀的文档缩写。
- 前端聚焦运行：`pnpm --dir frontend run test:unit <本步骤列出的 tests/unit/... 文件>`；不得通过根转发脚本追加文件参数。
- 新 PHP 文件由对应 Artisan make 命令生成，先查 help，使用 `--no-interaction`；执行前已查找 `testing-best-practices`，当前环境没有该技能；按用户确认，测试规范使用已加载的 TDD/systematic-debugging、`backend/AGENTS.md` 与现有 PHPUnit 测试结构替代。实现前继续加载 TDD/debugging 技能。
- 所有步骤的预期 GREEN 是目标文件行为断言通过且没有对应新失败，不是要求删除告警/弱化 guard。命令和结果写 Execution Log。

## 3. Implementation Steps

### Step 1: 执行基线与环境准入

#### Target

- Read: `AGENTS.md`、`backend/AGENTS.md`、现有 `docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md`、`docs/05-ui-guidelines.md`、ADR-0040—0044/0049。
- Modify: 本计划；尚不修改业务文件。

#### Current Behavior

计划对应 8fe5b930；工作区可能有其他会话变更，且有既有空 nul。历史失败未在本执行环境复跑。

#### Change

- [x] 获批后加载 executing-plans、using-git-worktrees、TDD/debugging 和所需测试技能；检查隔离 worktree，保留既有未提交内容。
- [x] 记录 HEAD、branch、git status、tracked diff、PHP/Node/pnpm 与已安装依赖版本；Composer 不可用时读 installed metadata，不修工具链或换依赖。
- [x] 确认隔离测试 DB/queue/files、合成数据、MySQL Docker runner 可用；不连接生产库写入。
- [x] 对计划目标文件若发现调查基线之后的新改动，先读差异；若改变本计划判断，提交 Plan Adjustment。

#### Reason

防止覆盖他人改动、把环境问题当生产缺陷、把历史结果当本版本证据。

#### Risk

worktree/基础设施可能不可用；仅在明确隔离的环境继续，缺条件记录 BLOCKED，不绕过。

#### Verification

运行只读 `git rev-parse HEAD`、`git status --short`、`git diff --name-only`，记录环境事实。此 Step 不产生应用 PASS。

### Step 2: 恢复可信 fixture、测试 runner 与契约断言

#### Target

- Modify: `backend/phpunit.xml`、`package.json`（仅显式完整 MySQL 验证入口）；`scripts/v27_mysql84_evidence.sh`（仅当调用矩阵确需同步，不改隔离语义）。
- Modify: `backend/tests/Support/WorkflowTestHelpers.php`、`backend/tests/Support/Time/TimeTestCase.php`、`backend/tests/Support/Time/TimeHttpTestCase.php`。
- Modify: `backend/tests/Feature/CapabilityGuardTest.php`、`backend/tests/Feature/Workflow/TemplateVersionTest.php`、`backend/tests/Feature/Workflow/ConcurrentApprovalTest.php`、`backend/tests/Feature/Time/OvertimeRequestTest.php`。
- Modify: `backend/tests/Feature/Imports/ImportPlatformTest.php`、`backend/tests/Feature/Imports/ImportPlatformSecurityTest.php`、`backend/tests/Feature/People/EmployeeChangeWorkflowAdapterTest.php`。
- Modify: `backend/tests/Feature/Authorization/ConcurrencyTest.php`、`backend/tests/Feature/Authorization/SodRiskAcknowledgementTest.php`、`backend/tests/Feature/Authorization/MfaDisabledApiAccessTest.php`。
- Modify: `backend/tests/Unit/Authorization/CapabilityCatalogCoverageTest.php`、`backend/tests/Unit/Authorization/CapabilityCatalogTest.php`、`backend/tests/Unit/Authorization/V27CapabilityCatalogTest.php`。
- Modify: `backend/tests/Feature/Dashboard/DashboardPanelsTest.php`、`backend/tests/Feature/Reporting/DashboardConsistencyTest.php`、`backend/tests/Feature/Reporting/ExportScopeTest.php`。
- Modify: 第2.4节 Contract/ledger 文件、`backend/tests/Architecture/V27IamGovernanceTest.php`、`frontend/tests/unit/systemPermissionsPage.spec.ts`。
- Read: `backend/phpunit.mysql.xml`、`backend/tests/Support/MySql84/MySql84Environment.php`、`docs/testing/evidence/gate-failures-list.txt`。

#### Current Behavior

MySQL专属测试落入默认SQLite；普通 fixture 未发布 catalog/缺角色；旧HTTP写入口返回410；预置投影缺SOURCE_SYNC；自写YAML parser误判合法结构；Pinia全局spy可能绑定其他wrapper。

#### Change

- [x] 聚焦重跑首个前置失败，保存响应 reason/Import row error；不要直接改生产 guard。
- [x] 普通正向 fixture 显式 sync-catalog 并创建所需合成 HR_ADMIN；负向测试保持独立。SELF overtime fixture 改显式管理 subject，申请人与批准人分离。
- [x] 旧写入口测试改当前 role-bindings PUT，保留并发/SoD/client capability拒绝断言；MFA期待改真实capability；角色断言比较完整15角色身份。
- [x] 默认套件排除 MySQL 专属目录；完整验证显式调用既有隔离runner并检查JUnit，不能只exclude不运行。
- [x] Reporting fixture 构造真实source输入或必要SOURCE_SYNC；50,001行上限仍须422；PayrollCost期待匹配已实现目录。
- [x] OpenAPI测试使用已安装Symfony YAML并保留duplicate-key校验；补2条UI-permissions ledger；按registry/disposition身份集合校正action计数，不自比较。
- [x] systemPermissions测试保存每个wrapper自己的Pinia/store并全部unmount；保留3次refresh断言。隔离后若仍失败，先记录新发现，不能随手改生产handler。

#### Reason

先使后续RED/GREEN可信，不以恢复退役通道或放宽目录校验换取绿灯。

#### Risk

共享fixture容易扩大默认授权；只为具体正向场景加所需能力。145项是前置分流，不承诺修完fixture即全部通过。

#### Verification

依次运行PHPUNIT的WorkflowCenter/ConcurrentApproval、Time LeaveWorkflowEffect/OvertimeRequest、Imports和People adapter、Contract/Unit Authorization/Architecture；前端单跑systemPermissionsPage。真实MySQL执行 `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration`，确认到达业务断言。

### Step 3: 修复静态类型与 Workflow 跨模块读取

#### Target

- Modify: `backend/app/Modules/Platform/Demo/Services/DemoSeeder.php`。
- Modify: `backend/app/Modules/Talent/Services/EloquentRecruitmentFunnelDirectory.php`。
- Modify: `backend/app/Modules/Time/Services/TravelService.php`。
- Modify: `backend/app/Modules/Workflow/Contracts/PayrollApprovalWorkflow.php`、`backend/app/Modules/Workflow/Services/PayrollApprovalWorkflowService.php`、`backend/app/Modules/Payroll/Services/ApprovalService.php`。
- Modify: `backend/tests/Feature/Payroll/PayrollApprovalWorkflowAdapterTest.php`；Read/Run: `backend/tests/Feature/Reporting/PayrollRecruitmentDirectoryTest.php`。

#### Current Behavior

未用私有csvLine；聚合alias被按model属性读；PHPDoc附到错误方法；Workflow为标题直接查询PayrollRun。

#### Change

- [x] 运行对应静态检查取得当前错误；更新adapter测试证明标题period由caller传入。
- [x] 删除无调用csvLine；聚合使用 `toBase()->get()` 或精确结果shape，不给CandidateApplication伪造属性。
- [x] 将已有 `list<int>`/filters PHPDoc附回requestProjection。
- [x] `PayrollApprovalWorkflow::open` 增加明确 `string $displayPeriod` 参数，由拥有run的ApprovalService传入；实现只拼展示标题，移除Payroll模型依赖；同步现有fake调用点。

#### Reason

消除6条PHPStan和真实模块读取违规，复用现有Contract，不新增reader或改变审批算法。

#### Risk

Contract调用点/fake遗漏；若发现计划外生产caller先登记调整。

#### Verification

PHPUNIT运行PayrollApprovalWorkflowAdapterTest、PayrollRecruitmentDirectoryTest、Architecture；运行PHPStan、`artisan arch:test`。检查Workflow不再import PayrollRun。

### Step 4: 注册真实共享组件并堵住检查漏洞（BUG-0006）

#### Target

- Modify: `frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue`、`frontend/src/modules/reporting/pages/NoticesPage.vue`、`frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue`：导入UiPermissionGate。
- Modify: `frontend/src/modules/platform/components/SettingsFileTab.vue`：导入BusinessField。
- Modify: `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue`：导入BusinessForm。
- Modify: `frontend/eslint.config.js`。
- Modify: `frontend/tests/unit/DepartmentWorkspace.spec.ts`、`frontend/tests/unit/NoticeLifecycle.spec.ts`、`frontend/tests/unit/LeaveWorkspace.spec.ts`、`frontend/tests/unit/leaveWorkspaceTabs.spec.ts`、`frontend/tests/unit/ReportingWorkspace.spec.ts`、`frontend/tests/unit/SettingsWorkspace.spec.ts`、`frontend/tests/unit/PerformanceWorkspace.spec.ts`。

#### Current Behavior

未知Vue标签渲染children；测试全局补gate掩盖生产导入错误；recommended ESLint未启用no-undef-components。

#### Change

- [x] 移除测试对受审计共享组件的全局补注册，增加只读按钮不存在和真实表单上下文断言，确认RED。
- [x] 按相邻SFC风格显式导入上述组件。
- [x] 启用 `vue/no-undef-components: error`；仅列真实ElementPlus/router全局组件，不豁免shared组件，不用isCustomElement吞未知标签。
- [x] 若规则发现上述范围之外的生产缺失，暂停列出额外文件，不批量修复。

#### Reason

解决生产按钮权限gate失效，并使用现成规则防回归。

#### Risk

测试stub可能不支持真实BusinessForm；修fixture而不修改gate默认拒绝。未导入以外的问题不能顺便清扫。

#### Verification

运行Target前端单测、目标ESLint及ui-permissions/ui-primitives检查；DOM不存在裸ui-permission-gate/business-form/business-field标签；后端写拒绝仍有效。

### Step 5: 恢复主管报表与明确拒绝态（BUG-0001）

#### Target

- Modify: `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`。
- Modify: `frontend/src/modules/reporting/pages/ReportsPage.vue`、`frontend/src/modules/reporting/components/ReportRunner.vue`。
- Modify: `backend/tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php`、`backend/tests/Feature/IAM/MePermissionsPageGrantTest.php`、`frontend/tests/unit/ReportingWorkspace.spec.ts`、`frontend/tests/e2e/real/reporting.spec.ts`。
- Read: `backend/app/Modules/IAM/Services/RoleAuthorizationService.php`、`backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php`。

#### Current Behavior

LINE_MANAGER页面和MANAGED grant存在，但无reporting.report:read；外层gate隐藏一切；orgUnits prop没有消费者。

#### Change

- [x] 新增“页面授权但UI read缺失→明确fallback且不请求”“显式read→可运行”的RED。
- [x] preset只加 `reporting.report => ['read']`，不加capability/扩大scope。
- [x] ReportsPage按UI read决定请求，提供fallback；删除无消费者eager org tree链及ReportRunner prop，保留现allSettled和DepartmentPicker局部错误。
- [x] 存量修复仅在隔离验证账号上走GET snapshot→union一个pair→PUT authorization，携expected/catalog version、CSRF、key；409重读，不全量覆盖。实际业务账号变更另行批准。

#### Reason

代码preset只影响新装；必须同时证明规范授权写路径能修存量，不能用capability推导UI。

#### Risk

授权变更使成员旧session失效；保留自定义pair与history。不删除还有公告消费者的listOrgUnits API。

#### Verification

运行Target测试及routerPageGrant/sessionUiPermission；真实主管重登后运行授权报表；部门lookup403只影响控件；首次无旧org/tree请求；语义H1保留而不恢复重复可见标题。

### Step 6: 闭合请假只读主体和选择状态（BUG-0002）

#### Target

- Modify: `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue`。
- Modify: `frontend/src/modules/time/leave/components/LeaveLedgerPanel.vue`、`frontend/src/modules/time/leave/components/LeaveBalancePanel.vue`。
- Modify: `frontend/src/shared/ui/pickers/EmployeePicker.vue`。
- Modify: `frontend/tests/unit/LeaveWorkspace.spec.ts`、`frontend/tests/unit/leaveWorkspaceTabs.spec.ts`、`frontend/tests/unit/objectPickers.spec.ts`、`frontend/tests/e2e/real/time-managed-subjects.spec.ts`。
- Read: `frontend/src/modules/time/leave/components/LeaveRequestDrawer.vue`、已有getLeaveLedger和lookup adapter。

#### Current Behavior

读者被写能力排除；loading卸载picker；流水漏employment；A的余额可能解释B流水。

#### Change

- [x] 加只读MANAGED、无employment管理账号、A→B慢响应/空/错误、查询后姓名保留的RED。
- [x] 页面依据对应read/ledger的现有管理anchor显示subject picker/Tab；范围台账空主体合法，个人余额/流水选定后才请求。
- [x] 搜索/picker保持挂载，只loading数据区域；draft subject仅在查询时成为applied subject。
- [x] Ledger接applied employment，传API现有第三参数；缓存key含subject/type，sequence拒绝旧响应。
- [x] Balance所有值使用同一applied subject，B失败/空不回退A；两个登记入口统一UI/create与onBehalf。
- [x] Picker选择时保存已授权option行，context失效取消debounce/递增sequence；purpose=filter，不造全量目录或假姓名。

#### Reason

修完整读链及跨主体竞态，不把actor employment当业务subject。

#### Risk

共享picker影响其他引用；真实未知/无权预选必须继续未知，不能缓存越过context变更。

#### Verification

运行Target单测/真实spec；余额和流水同employment；无写权限按钮不存在；清空subject仍可范围台账；范围外后端拒绝；drawer原preview/key清理仍有效。

### Step 7: shell使用已有轻量计数（BUG-0003）

#### Target

- Modify: `frontend/src/stores/app.ts`、`frontend/src/layouts/AppShell.vue`。
- Modify: `frontend/tests/unit/shellMenu.spec.ts`、`frontend/tests/unit/keepAliveShell.spec.ts`、`frontend/tests/unit/ReportingWorkspace.spec.ts`、`frontend/tests/e2e/real/reporting.spec.ts`。
- Read: `frontend/src/modules/platform/workbench/api.ts`、notice API、TaskController。

#### Current Behavior

shell和页面各请求完整dashboard；shell只要计数但使用另一快照类型。

#### Change

- [x] 写请求次数和无权限不请求的RED。
- [x] app store有workflow read时调loadMyTasks，有notice read时调unread pageSize=1取total；allSettled互不阻断。
- [x] session/actor/auth变化清计数并失效旧返回；只保留一个触发源，防mounted/watch双发。
- [x] badge文案/aria为“待我处理”，不把范围审批指标与个人待办混同。

#### Reason

复用已有接口，解除shell对完整投影的无必要依赖。

#### Risk

tasks API返回全个人PENDING，现无截断；将来分页是独立变化。历史deadlock未证，不因此增加投影锁或通用cache。

#### Verification

Target测试GREEN；每次日期查询仅一次dashboard；无无日期dashboard；计数单边失败隔离；切账号无旧计数；DashboardPage/后端契约不改。

### Step 8: 登录和CSRF错误反馈（BUG-0007，配套0015）

#### Target

- Modify: `frontend/src/api/http.ts`、`frontend/src/api/errors.ts`、`frontend/src/api/contracts.ts`、`frontend/src/views/LoginView.vue`。
- Modify: `frontend/tests/unit/LoginView.spec.ts`、`frontend/tests/unit/apiErrorFeedback.spec.ts`。

#### Current Behavior

login raw Axios错误透传；通用401为会话过期；ApiError无419/CSRF_FAILED。

#### Change

- [x] adapter入口mock真实Axios/envelope错误，覆盖401/419/429/network与request_id，确认RED。
- [x] login使用已有unwrap/translateHttpError；成功/MFA union、csrf/session/identity流程保持。
- [x] LoginView仅在登录401显示“账号或密码错误”，不泄露账号是否存在；其余错误使用通用映射。
- [x] 增加CSRF_FAILED/419中文“会话安全校验失败，请刷新会话后重试”；保留requestId，不自动retry业务写、不把419当401。

#### Reason

统一错误模型，并使后续113条CSRF校验不产生undefined反馈。

#### Risk

不得改变全局401语义或MFA策略；verifyTotp同型只核查，需额外修改则调整计划。

#### Verification

Target单测；成功登录/匿名失败/MFA响应分支稳定；连续提交锁、空字段与错误表单保留；没有raw Axios英文或undefined。

### Step 9: 公告UTF-8分行（BUG-0004）

#### Target

- Modify: `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`。
- Modify: `backend/tests/Feature/Engagement/NoticeGovernanceTest.php`、`backend/tests/Feature/Engagement/NoticeRevisionIntegrityTest.php`。
- Read: `backend/app/Modules/Engagement/Services/NoticeService.php`、`backend/app/Shared/Commands/CommandRunner.php`。

#### Current Behavior

`preg_split('/\\R/', ...)`可拆UTF-8字节；summary进入JSON与幂等结果时失败。

#### Change

- [x] 新增中文“公”、emoji、多种换行的提交/版本回读RED；失败注入断言业务与ledger回滚。
- [x] 复用另一公告服务已有写法：

```php
$lines = preg_split('/\R/u', (string) $notice->body);
```

- [x] 保留CommandRunner外层事务，测试同key成功重放/失败后重试，不新增通用JSON清洗器。

#### Reason

修损坏源头；现有事务不支持报告所推测的失败部分提交，不能据此重写幂等架构。

#### Risk

摘要行为与版本payload不可无故变化；不以丢弃非法字节吞业务文本。

#### Verification

PHPUNIT运行Target与NoticeDraftLifecycleTest；合法UTF-8 JSON可提交/回读；失败零业务副作用；fresh201/replay200按既有CommandRunner契约。

### Step 10: 公告作者与发布时间语义（BUG-0018）

#### Target

- Modify: `backend/app/Modules/Engagement/Services/NoticeService.php`、`backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`、`backend/app/Modules/Engagement/Services/EloquentNoticeWorkspaceDirectory.php`、`backend/app/Modules/Engagement/Providers/EngagementServiceProvider.php`。
- Modify: `frontend/src/modules/reporting/components/noticeApi.ts`、`frontend/src/modules/reporting/pages/NoticesPage.vue`、`frontend/src/modules/reporting/components/NoticeDetailDrawer.vue`。
- Modify: `backend/tests/Feature/Engagement/NoticeGovernanceTest.php`、`backend/tests/Feature/Engagement/NoticeRestoreProvenanceTest.php`、`frontend/tests/unit/NoticeLifecycle.spec.ts`；共享OpenAPI/生成API。
- Read: `backend/app/Modules/IAM/Contracts/UserAudienceDirectory.php`。

#### Current Behavior

作者null；草稿publish_at默认now被当publishedAt；publish正式路径设置Clock now；archive保留previous status。

#### Change

- [x] RED覆盖草稿/待批/已发布/撤回/归档恢复/未来计划effect；作者为created_by账户名。
- [x] 注入现有UserAudienceDirectory，displayName(created_by)返回可信账号名，失效账号用明确未知显示，不新增IAM姓名功能。
- [x] 只有可由现有状态、archive provenance或发布证据证明已发布的版本才投影publishedAt；未发布为空。计划时间用计划标签；历史不确定值不回填假实际时间。
- [x] 同步service、teaser、adapter、列表/详情/版本及nullable契约；保留recipient snapshot和state machine。

#### Reason

相同公告在管理列表和dashboard应有相同可信元数据，不能把draft默认时间当发布事实。

#### Risk

旧数据可能无充分发布来源，保留null；不新增published_at回填、不改排期/撤回/归档状态。

#### Verification

Target与NoticeTrashLifecycle/NoticeApprovalProjection测试；列表、版本、dashboard teaser作者一致；draft无实际发布时间；publish/replay不产生新时间；restore保留原发布来源。

### Step 11: 修复余额符号与新账户日期（BUG-0005）

#### Target

- Modify: `backend/app/Modules/Time/Http/Controllers/LeaveController.php`、`backend/app/Modules/Time/Services/LeaveRequestService.php`。
- Modify: `backend/tests/Feature/Time/LeaveLedgerBalanceTest.php`、`backend/tests/Feature/Time/LeavePolicyAndOnBehalfTest.php`、`backend/tests/Feature/Time/LeaveWorkflowEffectTest.php`。
- Read: `backend/app/Modules/Time/Services/LeaveAccountService.php`、`LeaveBalanceService.php`、`LeaveLedgerService.php`、`PayrollInputDirectoryService.php`（后3文件同目录）、`backend/app/Modules/Lifecycle/EffectHandlers/OffboardEffectHandler.php`。

#### Current Behavior

available转days时abs丢负号；submit在事务外/内重复用fromDate开户，而reserve使用公司postedOn，未来账户被as-of过滤。

#### Change

- [x] RED断言负available保持负、未来fromDate但今日已有reserve能在今日余额读到；失败提交不留下空账户。
- [x] 仅available展示转换保留符号，canonical minutes/LeaveEquation不改；granted/consumed/reserved的既有magnitude语义不机械改符号。
- [x] 在提交事务内解析一次postedOn，以 `min($fromDate, $postedOn)` 调现有ensureAccount；去掉事务外重复开户，不全局改期初导入默认日期。
- [x] 读取既有异常账户不自动修复；日志记录需要专项数据修复的条件：已有未来opened_on且存在更早ledger。实际清单/更新命令须另获批。

#### Reason

把新账户的可见区间与既定预留生效时间对齐，不移动业务ledger事实。

#### Risk

旧账户不会自动修好；不取消所有opened_on过滤，不移动RESERVE/RELEASE/CONSUME，不通过GET修数据。

#### Verification

PHPUNIT运行Target；关账冻结/撤回/重复source仍正确；PayrollInput读CONSUME/REVERSE不变；离职和负债读取关联检查，不改薪资算法。

### Step 12: 同源投影角色可授予期限（BUG-0008）

#### Target

- Modify: `backend/app/Modules/IAM/Services/AdminProtectionGuard.php`、`backend/app/Modules/IAM/Services/UserRoleBindingService.php`。
- Modify: `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php`、`backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php`。
- Modify: `frontend/src/modules/platform/components/UserRoleDrawer.vue`、`frontend/src/modules/platform/components/RoleMembersDrawer.vue`、`frontend/src/modules/platform/pages/SystemUsersPage.vue`。
- Modify: `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`、`backend/tests/Feature/Authorization/BindingValidityHttpTest.php`、`backend/tests/Feature/Authorization/V27AdminProtectionTest.php`、`frontend/tests/unit/v27UserRoleBindings.spec.ts`、`frontend/tests/unit/v27RoleMembersDrawer.spec.ts`；共享OpenAPI/生成API。

#### Current Behavior

后端写校验已要求单个holder完整覆盖目标grant范围/字段/窗口；前端valid_to默认null，无limits且严格DTO白名单拒绝未知字段。

#### Change

- [x] RED覆盖finite/unbounded、exclusive end等号、role expiry、profile/scope不覆盖、相邻窗口不可拼接和409竞态。
- [x] 在AdminProtectionGuard内部提取只读coverage计算，写校验与投影共用，不在前端建第二evaluator。每grant找同capability/受保护wildcard、足够profile、符合AnchorCoverage/typeCovers且覆盖开始日的holder；该grant取最大end，role取所有grant上限和role expiry的最小值。
- [x] 两个现有GET接可选valid_from，按现有assign权限返回actor/role/start专属validity_limits；无额外route/action。
- [x] 建议DTO固定为 `validity_limits: [{role_code, valid_from, max_valid_to: string|null, unbounded_allowed: boolean, assignable: boolean, reason: string|null}]`，max_valid_to保留UTC exclusive日。两端schema/严格白名单一起更新。
- [x] UserRoleDrawer/RoleMembersDrawer只从limits默认valid_to；开始日/role变更重读；请求失败不以null代表无限。SystemUsersPage不丢role expiry；写时仍锁并重验。
- [x] 保留PRIVILEGE_ESCALATION_FORBIDDEN，期限拒绝增加facet=VALIDITY、role_code/binding_index/max_valid_to/unbounded_allowed；field/scope错误不误译期限。
- [x] 同批对齐UserRoleBindingRow实际scope与旧schema parameters，不新增scope写入口。

#### Reason

向操作者显示实际可提交值，消除合法界面默认值必403；保持服务端权威和竞态保护。

#### Risk

不得合并不同scope/profile/相邻窗口；null end是无穷，仅server unbounded_allowed才可默认。2027-01-05成功并不证明最大只能到该日。

#### Verification

Target tests；assign-only账号可读必要limits但不能读越权信息；两抽屉与真实PUT往返；后端重新校验阻止limits读取后撤权/缩期限。

### Step 13: 修初始化顺序与悬空绑定反馈（BUG-0017）

#### Target

- Modify: `scripts/demo-bootstrap.mjs`、`backend/app/Modules/Platform/Demo/Services/DemoSeeder.php`（仅发现的missing-role绑定创建点）。
- Modify: `backend/app/Modules/IAM/Services/UserRoleBindingService.php`、`frontend/src/modules/platform/components/UserRoleDrawer.vue`（仅悬空角色/旧代说明与合法DTO）。
- Modify: `backend/tests/Feature/IAM/BindRoleCommandTest.php`、`backend/tests/Feature/Install/InstallWorkflowTemplatesTest.php`、`backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`、`frontend/tests/unit/v27UserRoleBindings.spec.ts`。
- Read: `backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php`、RoleAuthorityPlanner及现有materializer。

#### Current Behavior

EMPLOYEE刻意不seed；旧row仍可能存在。规范PUT生成新authVersion/authority并保留历史，已有路径可撤掉当前悬空authority。

#### Change

- [x] RED使用合成missing-role binding证明规范PUT移除后旧session失效、当前generation无该authority、旧row保留。
- [x] 新装按sync-catalog→seed必要普通presets→显式绑定顺序；禁止创建缺失role绑定，禁止恢复EMPLOYEE/account-only页面或业务SELF。
- [x] DTO/UI区分missing role、历史authVersion、当前有效绑定；无法直接作为当前writable行撤的旧记录，通过原合法全量PUT推进generation，不SQL删history。
- [x] 仅在隔离合成账号上验证修复流程；存量demo/真实账号的授权写另列reviewable输入再获批。

#### Reason

修根本初始化和状态反馈，复用一条现有role-write路径，不为坏demo放宽deny。

#### Risk

普通角色已有定制时不可全量reseed；username/角色名不能作为授权判断；实际用户新generation会使旧会话401。

#### Verification

Target tests和session revocation回归；新装不产missing-role bindings；无业务角色账号业务API仍拒绝、仅intrinsic session管理有效。

### Step 14: 认证unsafe路由CSRF闭合（BUG-0015-A）

#### Target

- Modify: `backend/routes/api.php`、`backend/app/Modules/IAM/Http/Middleware/VerifyCsrfHeader.php`（仅统一错误契约/已确认校验问题）；共享OpenAPI/生成API。
- Modify: `backend/tests/Feature/Authorization/CsrfTest.php`、`backend/tests/Contract/IamRouteMatrixTest.php`、`backend/tests/Contract/ErrorCodeContractTest.php`。
- Add: `backend/tests/Contract/AuthenticatedUnsafeRouteProtectionTest.php`。
- Read: `backend/bootstrap/app.php`、现有登录/challenge/session allowlist；前端错误映射由Step8完成。

#### Current Behavior

447条v1，253 unsafe（含2公开auth），251认证unsafe；113无csrf；API global无补救。113中含2恒410、2纯preview及重算202桩，不能说全部已写。

#### Change

- [x] 新route contract测试递归检查认证unsafe分类、CSRF顺序和明确例外；feature测missing/wrong/expired419且零副作用，先RED。
- [x] 在现有auth组后、CommandRunner/replay之前补CSRF，不global覆盖login/challenge/up/boost/storage；cap/MFA/feature/object条件不移除。
- [x] 纯preview按现契约校验；退役410路径保持无写，测试明确缺token可能先419、有token仍410，不挂业务replay。
- [x] OpenAPI补113条实际缺失419 response，沿现global csrfHeader security，不机械重复加参数或宣称原无CSRF契约。
- [x] 测试actor与subject不同、无cap有效token403、失效session401，失败均不执行owner写。

#### Reason

Cookie会话写请求需要真实server校验；前端带token或SameSite不能替代路由覆盖。

#### Risk

middleware顺序可能改变错误优先级；以契约/负例明确，不自动重试写、不扩大登录allowlist。

#### Verification

PHPUNIT运行Csrf、AuthenticatedUnsafeRouteProtection、IamRouteMatrix、ErrorCodeContract；route:list对照覆盖251认证unsafe分类；frontend ApiError419回归及最小真实写/拒绝请求。

### Step 15: 修命令结果重放与授权次序（BUG-0015-B）

#### Target

- Modify: `backend/app/Modules/Platform/Http/Middleware/IdempotentCommand.php`、`backend/app/Modules/Platform/Services/IdempotencyService.php`、`backend/app/Shared/Commands/CommandRunner.php`（仅必要的重放前授权/事务接缝）。
- Modify: `backend/routes/api.php`、`backend/app/Modules/Time/Http/TimeIdempotentCommand.php`（仅共用契约一致性）。
- Modify: `backend/tests/Unit/Commands/CommandRunnerTest.php`、`backend/tests/Unit/IdempotencyServiceTest.php`、`backend/tests/Feature/People/IdempotencyHttpTest.php`。
- Add: `backend/tests/Feature/Platform/IdempotentCommandHttpTest.php`。

#### Current Behavior

49条挂middleware仍允许无key；middleware在capability前；response异常可被Laravel Pipeline转换后缓存；非JSON丢body；重放一律200；ledger与效果不保证同事务。

#### Change

- [x] RED覆盖无key、403/422/500后重试、非JSON、原status、变payload/target、授权撤销、业务回滚ledger不完成及并发同key。
- [x] 将指定业务command的key设required；显式排除token/preview/binary/退役路径，不给202条全面套middleware。
- [x] 顺序为认证→CSRF→feature/cap/MFA→当前target授权→ledger重放/执行。领域target gate不得只在被缓存operation内部；具体owner接缝由Step16/17/22落实。
- [x] middleware仅缓存成功JSON；错误响应释放/回滚reservation，不标COMPLETED；不把失败或空body重放200。既有CommandRunner fresh/replay状态契约保持，HTTP middleware原status规则在OpenAPI中明确。
- [x] 业务和ledger同连接同事务提交；provider/file/queue外部效果不伪装成DB可回滚，交给其所属Step补偿/afterCommit。
- [x] 不对已受CommandRunner保护入口再叠第二ledger；到期记录清理遵守既有ADR重放窗口，不删除执行历史假装新请求。

#### Reason

中间件存在不等于可靠幂等；必须同时满足当前授权、原子效果和可重复响应。

#### Risk

跨模块公共接缝影响广；本Step仅改通用ledger/middleware与列明owner。若新的共享接口/未列caller必须变化，暂停调整，不能把所有operation塞入通用事务。

#### Verification

Target tests；失败不缓存成成功，撤权不读旧body，payload/target变化409，并发仅一个效果；binary/auth单次语义不受影响；负向response与requestId保留。

### Step 16: 修真实owner幂等缺口、Import事务与请求key（BUG-0015-C）

#### Target

- Modify: `backend/app/Modules/IAM/Http/Controllers/BreakGlassController.php`、`backend/app/Modules/IAM/Services/BreakGlassService.php`。
- Modify: `backend/app/Modules/Workflow/Http/Controllers/DelegationController.php`、`backend/app/Modules/Workflow/Services/DelegationService.php`。
- Modify: `backend/app/Modules/Time/Http/Controllers/AttendanceController.php`、`backend/app/Modules/Time/Services/AttendanceCorrectionService.php`。
- Modify: `backend/app/Modules/People/Http/Controllers/PersonController.php`、`backend/app/Modules/People/Http/Controllers/EmploymentController.php`。
- Modify: `backend/app/Modules/Platform/Imports/Services/ImportJobService.php`、`frontend/src/shared/ui/ImportWizard.vue`。
- Modify: `backend/app/Modules/Payroll/Http/Controllers/PayrollRunController.php`、`backend/app/Modules/Payroll/Http/Controllers/PayrollCatalogController.php`、`backend/app/Modules/Payroll/Services/PayrollRunService.php`（仅新建run/scheme-version命令保护）。
- Modify: `backend/app/Modules/Talent/Http/Controllers/RecruitmentFunnelController.php`、`backend/app/Modules/Talent/Http/Controllers/PerformanceCycleController.php`（target纳入payload hash）。
- Modify: `backend/tests/Feature/Authorization/BreakGlassTest.php`、`backend/tests/Feature/Workflow/DelegationTest.php`、`backend/tests/Feature/Time/AttendanceCorrectionTest.php`、`backend/tests/Feature/People/IdempotencyHttpTest.php`、`backend/tests/Feature/Imports/ImportPlatformTest.php`、`backend/tests/Feature/Imports/ImportPlatformSecurityTest.php`、`backend/tests/Feature/Imports/ImportUpdateSafetyTest.php`、`backend/tests/Feature/Payroll/PayrollCommandTest.php`、`backend/tests/Feature/Talent/RecruitmentFunnelTest.php`、`backend/tests/Feature/Talent/PerformanceCycleTest.php`。
- Add: `frontend/tests/unit/importWizardRetry.spec.ts`。

#### Current Behavior

251静态分类=A177/B31/C30/D12/X1：A已有ledger，B版本/状态，C特殊操作，D真实缺口，X为不存在handler。D3是break-glass/delegation/correction；已有middleware的D9是persons/非主任职/document version/import job四操作/payroll run/scheme。

#### Change

- [x] 各入口先写same-key/retry/concurrent/changed-target RED，保留业务前置和授权，按现owner风格接既有CommandRunner/领域唯一identity。
- [x] correction pending检查移至原mutex内，case+correction原子；break-glass/delegation不得重试新建多个。
- [x] Person/Assignment/Document version与Payroll run/scheme创建确保同key同identity；document物理存储/授权在Step22闭合。
- [x] Import READY→RUNNING以CAS claim；domain handler与row-success marker同row事务，确定性(job,row) identity；失败重试不重复生效。upload先staging，事务失败补偿，不改partial/import算法。
- [x] ImportWizard按阶段保留一次用户意图的key；网络不确定重试同key，改payload换key；upload/validate/commit各自不同key，不自动重试。
- [x] Recruitment candidateId、Performance reviewId进入payload hash；changed target同key409。
- [x] X1 employment transfer旧route指向缺失方法：只按已退役assignment迁移方向，先证明现有canonical管理路径，再将该旧入口明确410并同步ledger/contract负例；若证据表明它仍是受支持入口，必须Plan Adjustment，不实现第二transfer写路径。

#### Reason

针对真实12个缺口及已证边界修复，避免按202条middleware差额制造重复架构。

#### Risk

A/B分类不等于端到端PASS；新发现provider I/O或其他owner缺口先调整。Import事务与文件补偿不得写跨模块表；新并发唯一约束若需额外schema必须审批。

#### Verification

Target tests与PayrollHttpLifecycleTest；同key不增grant/delegation/case/person/version/run；import crash在handler后marker前不重复；变target409；旧transfer有合法迁移路径且410；request key不因网络失败丢失。

### Step 17: 修报表导出契约、实时身份、scope与worker（BUG-0009、0016）

#### Target

- Modify: `backend/app/Modules/Reporting/Services/ExportJobRunner.php`、`ExportPrincipal.php`、`ExportService.php`、`QueueExportDispatcher.php`、`ReportService.php`、`MetricQueryBuilder.php`（均同目录）。
- Modify: `backend/app/Modules/Reporting/Http/Controllers/ReportingController.php`、`backend/app/Modules/Reporting/Providers/ReportingServiceProvider.php`、`backend/config/queue.php`（仅确需修timeout/retry_after关系的已有连接）。
- Modify: `frontend/src/modules/reporting/api.ts`；共享OpenAPI/API/action生成物。
- Modify: `backend/tests/Feature/Reporting/ExportScopeTest.php`、`backend/tests/Feature/Reporting/ExportReauthorizationTest.php`、`backend/tests/Feature/Reporting/ReportSubscriptionTest.php`、`backend/tests/Feature/Reporting/DashboardConsistencyTest.php`、`frontend/tests/unit/ReportingWorkspace.spec.ts`、`frontend/tests/e2e/real/reporting.spec.ts`。
- Add: `backend/tests/Feature/Reporting/ExportWorkerReliabilityTest.php`。
- Read: Shared AccessSubjectStateDirectory、现有订阅principal模式、实际ExportJob/queue job和files Contract。

#### Current Behavior

principal固定版本1；exportRows字段检查用export，rows scope实际dashboard.read；fingerprint仅report/export；dispatch在outer事务提交前，runner无claim/随机产物；definition_code不被接受。

#### Change

- [ ] RED：authVersion>1正常、disabled/revoked/field/scope漂移拒绝、definition_code成功、冲突alias422、并发worker仅一产物、重复投递不重复。
- [ ] 注入现AccessSubjectStateDirectory，enabled且currentVersion>0才构造live ExportPrincipal；不使用会touch/revoke HTTP session的PrincipalResolver，不新建通用目录。
- [ ] create/worker/download共用既有export/report检查；行范围调用明确capability：dashboard保持dashboard.read，report/export使用声明的report读取规则，仍由同Authorizer constrain。fingerprint包含实际相关grant/fields，旧任务缺版本证据fail closed；若需更换授权语义超出此对齐，暂停调整。
- [ ] canonical definition_code优先且与旧alias冲突拒绝；frontend adapter发规范字段，必要兼容不去掉。
- [ ] outer提交后dispatch；失败保存可观察失败/可恢复状态，不遗失queued记录。worker以状态CAS claim、仅claim持有者可完成，file identity按job稳定，失败清所属临时文件；重投读取既有产物而非随机再建。
- [ ] retry_after大于worker最大执行时长，检查默认DB/Redis差别；若既有schema不足支持lease/fencing，停止列新增迁移，不偷偷加字段或新outbox平台。

#### Reason

导出执行时重新授权且可靠产出；只修版本1无法解决范围漂移、提交前消费或重复worker。

#### Risk

scope修正影响报告边界，必须负例证明不变宽；缺旧fingerprint不能视永久授权；不发明scope_snapshot_json，不更改导出状态名。

#### Verification

Target tests；真实database/Redis配置下至少一条worker闭环；撤权/field降级/仅dashboard或report范围改变均有预期拒绝；重复投递/崩溃零重复产物；下载再次授权；50,001上限保留。

### Step 18: 修metric identity、当前归档统计与freshness（BUG-0011、0012）

#### Target

- Modify: `backend/app/Modules/Reporting/Services/ProjectionBuilder.php`。
- Add: `backend/database/migrations/2026_12_07_160000_add_metric_to_reporting_projection_identity.php`（生成时以实际未占用时间戳创建，文件名差异先记入本计划）。
- Modify: `backend/app/Modules/People/Services/DepartmentStaffingService.php`、`PositionOccupancyService.php`、`AssignmentDirectoryService.php`、`EloquentWorkforceReportingDirectory.php`（均People/Services）。
- Modify: `backend/app/Modules/People/Contracts/WorkforceReportingDirectory.php`（仅写明当前archive可见性＋as-of任职口径）。
- Modify: `backend/tests/Feature/Dashboard/DashboardPanelsTest.php`、`backend/tests/Feature/Reporting/DashboardConsistencyTest.php`、`backend/tests/Feature/People/EmployeeCrudTest.php`、`backend/tests/Feature/Organization/DepartmentIntegrationContractTest.php`。
- Add: `backend/tests/Feature/Reporting/ProjectionIdentityTest.php`。

#### Current Behavior

应用identity/unique index少metric；员工archive不关闭assignment；当前staffing/occupancy/workforce无archive过滤，ensure可长期复用日期投影。

#### Change

- [x] RED证明同员工headcount+probation并存、archive/restore后四处统计同口径且Payroll历史不变。
- [x] schema实查唯一索引列，识别tenant-drop后的hash名；新migration替换identity为含metric列，store identity同步，不改旧migration。
- [x] People owner查询排当前archived；按employment去重、保留有效非ACTIVE状态和多组织任职，不过滤全局PeopleDirectory或结束assignment。
- [x] Reporting用已有SOURCE_SYNC marker记录稳定workforce fingerprint；ensure比较hash变化复用事务rebuild。同一dashboard请求只算一次rows/hash，避免各指标重复扫描。
- [ ] 隔离SQLite重建与历史快照回归已验证；MySQL8.4迁移/真实并发重建未执行，不因未证deadlock全局加锁。

#### Reason

修指标碰撞与当前管理统计一致性，保持所属模块单写入方；archive/restore自然使source hash变化。

#### Risk

restore清元数据，所以不是稳定历史archive区间；若业务要求重放该历史，必须新Plan Adjustment。迁移若真实index/数据库差异与假设不符先停。

#### Verification

Target tests、SQLite迁移与MySQL8.4隔离迁移/重复rebuild；历史证据人数16/probation1能同时保留；archive/restore多次刷新一致；历史Payroll导出/组织不变。

### Step 19: 实现Time局部考勤重算任务（BUG-0010）

#### Target

- Modify: `backend/app/Modules/Time/Http/Controllers/AttendanceClosingController.php`、`backend/app/Modules/Time/Providers/TimeServiceProvider.php`。
- Add: `backend/database/migrations/2026_12_07_160100_create_attendance_recalculation_jobs.php`。
- Add: `backend/app/Modules/Time/Models/AttendanceRecalculationJob.php`。
- Add: `backend/app/Modules/Time/Contracts/AttendanceRecalculationDispatcher.php`。
- Add: `backend/app/Modules/Time/Services/AttendanceRecalculationService.php`、`QueueAttendanceRecalculationDispatcher.php`、`AttendanceRecalculationPrincipal.php`（同Time/Services）。
- Add: `backend/app/Modules/Time/Jobs/RecalculateAttendanceJob.php`。
- Modify: `backend/app/Shared/Architecture/ModuleBoundaryScanner.php`、`docs/03-data-model.md`。
- Modify: `frontend/src/modules/time/attendance/api.ts`、`frontend/src/modules/time/attendance/components/AttendanceClosingPanel.vue`；共享route/OpenAPI/action生成物。
- Modify: `backend/tests/Feature/Time/TimeFactVersionTest.php`、`frontend/tests/unit/timePayrollPages.spec.ts`、`frontend/tests/e2e/real/time-managed-subjects.spec.ts`。
- Add: `backend/tests/Feature/Time/AttendanceRecalculationTest.php`。
- Read: AttendanceCalculator、PayrollFreezeGuard、People EmploymentDirectory、Shared AccessSubjectStateDirectory。

#### Current Behavior

HTTP202无job/dispatch/calculation；assertOpen可能写period lock；现有测试在HTTP后手调calculator。整月无punch直接算会制造未来ABSENT。

#### Change

- [ ] RED必须从HTTP产生job和真实执行效果，不测试中补调calculator；覆盖same-key/changed payload/revoked/closed/future。
- [ ] Time-owned表记录month/requested range/processable range、可选employment、requested_by/authVersion、status/counters/cursor/failure、UTC时间；不复制明文session/token。
- [ ] 状态限定QUEUED/RUNNING/COMPLETED/FAILED/BLOCKED；COMPLETED表示可处理范围完成，另明确not_processed范围；不得把未处理未来日期称全月已完成。
- [ ] POST用Time既有idempotent wrapper建业务job，afterCommit dispatcher；新GET `/v1/attendance/recalculations/{id}` 与POST `/{id}/retry`，沿time.attendance.manage及对象范围，面板本地轮询。
- [ ] service按日期取当日active employment集合，有界cursor；每unit事务复用freeze guard+calculator，执行/重试重新读enabled/version/capability/scope。authVersion变更BLOCKED，不能retry借旧身份恢复。
- [ ] 未来日列not_processed；当日若无既有结算边界，保守BLOCKED并Plan Adjustment，不自定截止。job不自动close/reopen，投递失败持久可见并显式retry。
- [ ] 原子claim和cursor提交避免重投重算已完成unit；失败/关账保留已处理计数；复用原hash/version，不改变attendance算法。

#### Reason

补齐“受理→执行→观察→重试”缺失链，使用Time自己的最小记录，不借imports/export/workflow表。

#### Risk

数据量和calendar-day population；现People Contract返回数组，分页需求若实际出现先调整，不预造游标平台。重算产生Time事实仍不等于Payroll CLOSED fact。

#### Verification

PHPUNIT运行新测试、TimeFactVersion/TimeWorkflowIntegration；真实worker历史已发生月→job完成→attendance→独立close→Payroll input；并发/中断/close/revoke/future负例；不能只查database jobs表判断redis执行。

### Step 20: 补齐入职主管输入与冻结映射（BUG-0013）

#### Target

- Modify: `frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue`、`frontend/src/modules/people/employees/api.ts`、`frontend/src/modules/people/lifecycle/components/MovementFormDrawer.vue`。
- Modify: `backend/app/Modules/People/Http/Requests/CreateEmployeeRequest.php`、`backend/app/Modules/People/Http/Controllers/EmployeeController.php`。
- Modify: `backend/app/Modules/Lifecycle/Http/Controllers/LifecycleController.php`、`backend/app/Modules/Lifecycle/Services/LifecycleService.php`、`backend/app/Modules/Lifecycle/Domain/LifecycleValidator.php`、`backend/app/Modules/Lifecycle/EffectHandlers/OnboardingEffectHandler.php`。
- Modify: `backend/tests/Feature/People/CreateEmployeeCommandTest.php`、`backend/tests/Feature/Lifecycle/OnboardingCaseCommandTest.php`、`backend/tests/Feature/Lifecycle/OnboardingEffectTest.php`、`frontend/tests/unit/MovementWorkspace.spec.ts`；共享OpenAPI/生成API。
- Add: `frontend/tests/unit/employeeOnboardingManager.spec.ts`。
- Read: `backend/app/Modules/People/Contracts/EmploymentLifecycleDirectory.php`、`backend/app/Modules/People/Services/EmploymentLifecycleDirectoryService.php`、`backend/app/Modules/People/Services/PeopleEmploymentWriterService.php`。

#### Current Behavior

EmployeeCreateDrawer→OnboardPayload→facade无manager；MovementForm虽build有manager_assignment_id，但selector仅transfer可见且来自预载首页。effect/writer已支持assignment manager字段。

#### Change

- [ ] RED从两个真实入口提交选定主管，断言冻结case payload、最终assignment和People snapshot对应同一主管；无manager保持nullable不默认actor。
- [ ] 两入口用shared compact lazy EmployeePicker选择主管员工，携effective date/purpose；不使用首页100条预载、不裸输入assignment ID。
- [ ] 新公共字段 `manager_employment_id: int|null`；Lifecycle以现primaryAssignmentId(managerEmploymentId, assignmentValidFrom/hireDate)解析，校验后冻结manager_assignment_id。兼容旧manager_assignment_id但同时提交且冲突422。
- [ ] facade/controller/validator/intent映射全链透传；effect执行时复验被冻结assignment对生效日合法，失败显式阻断，不重新选择其他主管。
- [ ] People writer继续唯一写assignment；不新增employment上的第二主管事实，不开IAM账号、不更改workflow规则。

#### Reason

实际审批路由依赖主任职主管；UI缺输入不能靠新增账户或manager字段的另一份冗余事实补救。

#### Risk

主管assignment在申请与生效间可能失效；冻结意图不能静默替换。nullable主管是允许状态，后续无法派审应明确409，与Step21衔接。

#### Verification

Target tests；API规范/旧字段/冲突负例；hire-date有效性；生效后请假经理解析正确；未创建任何IAM用户/角色/session；招聘offer入职路径关联回归不丢字段。

### Step 21: 修经理候选、普通自审批与操作投影（BUG-0014）

#### Target

- Modify: `backend/app/Shared/Authorization/Contracts/EmploymentManagerDirectory.php`、`backend/app/Modules/People/Authorization/EloquentEmploymentManagerDirectory.php`。
- Modify: `backend/app/Modules/Workflow/Contracts/AssigneeDirectory.php`、`backend/app/Modules/IAM/Services/IamAssigneeDirectory.php`、`backend/app/Modules/Workflow/Services/DefaultAssigneeDirectory.php`、`backend/app/Modules/Workflow/Services/CaseService.php`。
- Add: `backend/app/Modules/Workflow/Services/WorkflowDecisionGuard.php`。
- Modify: `backend/app/Modules/Workflow/Services/DecisionService.php`、`backend/app/Modules/Workflow/Services/CaseQueryService.php`、`backend/app/Modules/Workflow/Http/Controllers/CaseController.php`、`backend/app/Modules/Workflow/Providers/WorkflowServiceProvider.php`。
- Modify: `backend/app/Modules/Payroll/Services/ApprovalService.php`（PA-005：仅Workflow requester 来源修正）、`backend/tests/Feature/Payroll/PayrollApprovalWorkflowAdapterTest.php`（合法独立actor与case requester回归）。
- Modify: `backend/tests/Support/FakeAssigneeDirectory.php`、`backend/tests/Feature/Lifecycle/IamAssigneeDirectoryTest.php`、`backend/tests/Feature/Workflow/V27RoleAssigneeTest.php`、`backend/tests/Feature/Workflow/DecisionAssignmentNegativesTest.php`、`backend/tests/Feature/Workflow/DelegationTest.php`、`backend/tests/Feature/Workflow/WorkflowCenterTest.php`、`backend/tests/Feature/Workflow/ReassignTest.php`、`backend/tests/Feature/Workflow/DecisionImmutabilityTest.php`。
- Read: CaseDecisionService/WorkflowCommandService、ADR-0040及docs/02-permissions。

#### Current Behavior

经理link最低user ID；经理assignment未完整as-of；DecisionService directTask提前成功，override另一路也缺对象SoD；UI flags不等于执行许可。

#### Change

- [ ] RED覆盖多账户中请求人ID最小、停用/无决定权限账户、有效候选唯一/零/多、直接与代理自审批、wildcard不豁免。
- [ ] 新candidate-list接缝保留旧单ID兼容，People仅返回有效主任职→有效经理assignment→有效links；不得读取IAM表。
- [ ] IAM候选逐一查live enabled/authVersion，排requester。固定/已有CASE authority仍由现Authorizer检查；尚无task的动态CASE候选沿既有 `AssignedCaseAuthority::candidateIds` 的代码登记角色声明/当前有效binding接缝发现，不调用依赖task membership的最终Authorizer形成循环。仅唯一候选派发，多候选显式歧义，不按角色名、最低ID或privileged。（PA-004）
- [ ] CaseService传server-side case/requester context；unique候选创建task后仍走既有Authorizer/DecisionService的唯一最终对象校验，不造隐式/临时grant或第二evaluator；分别验证pre-task候选与post-task撤权/对象scope。（PA-004）
- [ ] Payroll ApprovalService 在既有四fact SoD通过后，以拥有run的 `prepared_by` 为case requester、认证actor为assignee/decision actor，替代当前把actor同时传成requester/assignee的错误来源。缺失domain requester fail closed，不从client/role/subject type猜测，不改变状态机或实际actor审计。回归prepared=10/reviewed=11/approve=12成功，10/11仍SoD拒绝且零case/effect写。（PA-005）
- [ ] WorkflowDecisionGuard为局部纯对象规则，在任何Decision/effect写前校验actual actor和represented principal；普通批准路径任一为requester均拒绝，包括direct/代理/override。既有override契约不得成为自审批例外。
- [ ] Query/controller flags复用同guard+当前状态/acting grant；保留is_awaiting_me待办事实，不把它当许可。

#### Reason

修真实绕过点并使读写使用同一对象约束，遵守既有Accepted SoD要求，不修改状态机。

#### Risk

新增Contract影响fake/匿名实现；未列生产调用点若需变更先调整。授权日使用当前UTC，业务经理有效日使用case业务日，不混用。

#### Verification

Target与TimeWorkflowIntegration/LeavePolicyAndOnBehalf；overtime/travel/change/correction调用链回归；Decision actor记录不变、append-only及effect幂等仍成立；UI不显示执行必拒的批准操作。

### Step 22: 员工文件真实导航与对象授权（BUG-0019，配套0015）

#### Target

- Modify: `frontend/src/modules/platform/components/SettingsFileTab.vue`。
- Modify: `backend/app/Modules/People/Http/Controllers/EmployeeDocumentController.php`、`backend/app/Modules/People/Services/DocumentService.php`；共享route/OpenAPI仅必要授权契约同步。
- Modify: `frontend/tests/unit/SettingsWorkspace.spec.ts`、`frontend/tests/unit/EmployeeProfileSection.spec.ts`、`frontend/tests/e2e/real/settings-workspace.spec.ts`、`frontend/tests/e2e/real/employee-records.spec.ts`、`backend/tests/Feature/People/EmployeeDocumentTest.php`、`backend/tests/Feature/People/IdempotencyHttpTest.php`。
- Read: `frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue`、EmployeeFileList、Shared files Contract及其他document owner调用方。

#### Current Behavior

默认actor employment，链接旧/files路径；真实detail query tab已可用。现index/content只按owner分组，capability/signed不足以证明对象scope；destroy先lookup再runner使retry可能404。

#### Change

- [ ] RED真实路由导航，保留旧/files404；MANAGED/ORG_UNIT跨范围list/upload/sign/content/delete、撤权后旧URL/token拒绝。
- [ ] Settings subject初始null，purpose=filter；用命名employee-detail+params.id+query.tab=files；page/UI/employee/document read gate明确反馈，无授权不可进入空白。
- [ ] 复用同Authorizer/People owning scope验证employment；index/store/sign/content/delete在对象可用时做当前preflight，签名不能替授权。通用存储层不硬编码People角色。
- [ ] store/file版本写继续owner CommandRunner，当前target授权在replay前；destroy改可在已授权、同payload ledger存在时合法重放，不能先404。已删除对象的授权证据不足则fail closed，不泄露旧body。
- [ ] 文件staging与DB失败补偿只在现DocumentService/files Contract能力内实现；其他模块或新接口需求超范围先调整。

#### Reason

修导航和实际安全边界，复用完整附件模块，不新增route/controller/file平台。

#### Risk

本调查未完成可利用越权复现，必须先负例确认；shared存储可能被多模块用，不能全局按People规则改。signed route仍需session/current object gate。

#### Verification

Target tests；真实选人→detail files→列表/上传/下载/删除；跨范围、归档、失效权限、非法签名/token与同key删除重放；原size/type/retention测试保留。

### Step 23: Payroll SoD规则用于执行和allowed-actions（BUG-0020）

#### Target

- Add: `backend/app/Modules/Payroll/Contracts/PayrollRunSodPolicy.php`、`backend/app/Modules/Payroll/Domain/PayrollRunSodRules.php`。
- Modify: `backend/app/Modules/Payroll/Providers/PayrollServiceProvider.php`、`backend/app/Modules/Payroll/Services/ApprovalService.php`、`backend/app/Modules/Payroll/Http/Controllers/PayrollRunController.php`。
- Modify: `backend/app/Modules/IAM/Authorization/ObjectAllowedActionResolver.php`。
- Modify: `backend/tests/Unit/Authorization/AllowedActionResolverTest.php`、`backend/tests/Feature/Payroll/PayrollHttpLifecycleTest.php`、`backend/tests/Feature/Payroll/PayrollCommandTest.php`、`frontend/tests/unit/payrollAllowedActions.spec.ts`。
- Read: `backend/app/Modules/Payroll/Services/EloquentPayrollRunDirectory.php`、`backend/tests/Feature/IAM/AssignedRunAuthorityTest.php`、ADR-0049。

#### Current Behavior

ApprovalService比对prepared/reviewed/approved/published四actor，UI action resolver未拿到相同facts；membership adapter按cap/member_role的覆盖疑点尚未最终验证。

#### Change

- [ ] RED预填人无review、复核人无approve、冲突发布无publish，独立人保持允许，直接提交仍409 SOD_CONFLICT。
- [ ] Payroll窄Contract签名为 `conflicts(int $actorUserId, array $actors): array`，PHPDoc固定四个 `int|null` facts及返回preparer/reviewer/approver/publisher列表；domain保留现比较/去重。
- [ ] ApprovalService assertSod复用，保留step/conflicts_with/status/锁及幂等publish early return。
- [ ] show补四facts，resolver先cap/anchor/state，再同Contract过滤review/approve/publish；缺facts不默认空放行，测试fake一起补齐。
- [ ] 先为真实membership adapter补cap/member_role负例；若失败需新权限矩阵或owner修改，填写Plan Adjustment，不顺便发明矩阵或放宽权限。

#### Reason

一份Payroll对象规则驱动按钮和执行，IAM只依赖Contract不读Payroll表。

#### Risk

不要把Shared SodRules风险提示当对象规则；wildcard不得绕过。缺facts策略必须保守而非隐藏全部数据问题。

#### Verification

Target tests与PayrollRunLifecycle/WorkflowPayrollApproval；UI action和API一致；未知facts fail closed；普通各独立岗位流程不变；arch:test证明IAM只importContract。

### Step 24: 修发放/关闭动作与付款凭证（BUG-0021）

#### Target

- Modify: `frontend/src/modules/payroll/components/PayrollActionBar.vue`、`frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue`、`frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue`（后者仅既有lint格式）。
- Modify: `frontend/src/modules/payroll/api.ts`（payload类型/已过时文案）。
- Modify: `frontend/tests/unit/payrollAllowedActions.spec.ts`、`frontend/tests/unit/payrollDetail.spec.ts`、`frontend/tests/unit/PayrollWorkspace.spec.ts`、`frontend/tests/e2e/real/payroll-workspace.spec.ts`。
- Read/Run: `backend/tests/Feature/Payroll/MarkPaidEvidenceTest.php`、ApprovalService和现MFA/cap/CSRF/idempotent routes。

#### Current Behavior

readOnly blanket和本地status序列deny覆盖server动作；performAction发空reference；付款凭证展示静态，无真实输入。

#### Change

- [x] RED PUBLISHED allowed mark-paid可用、PAID allowed close可用；无allowed不显示；财务输入仍readonly。
- [x] ActionBar按server allowed_actions，不用本地APPROVED/PUBLISHED/PAID限制重复否决；保持financial edit冻结。
- [x] 复用FormDialog/BusinessForm/BusinessField，事件携action/payload/key；reference UI trim≤160，或manual reason trim10..1000，两分支只提交实际使用字段，不能reference有效却带短manual导致422。
- [x] draft生成一次key，网络不确定重试复用；改payload/new intent换key。成功前不关，loading锁关闭；fieldErrors/requestId显示，不伪造receipt。
- [x] 同文件修531 html-indent和1 multiline换行，保持lint max-warnings=0，不改变其他业务逻辑。

#### Reason

发布后只读的是财务内容，合法生命周期动作仍需可执行且具备真实付款依据。

#### Risk

controller max255与service截160既有差异只在UI按160兼容，不顺手改服务契约；对账总额不是付款凭证。

#### Verification

Target前端、MarkPaidEvidenceTest；成功/422/网络失败重试/重复key/修改payload；真实独立发布→凭证发放→关闭；lint相关两文件零warning。

### Step 25: CLOSED导出与长期回执证据（BUG-0022）

#### Target

- Modify: `backend/app/Modules/Payroll/Services/ExportService.php`、`backend/app/Modules/Payroll/Services/ReceiptReconciliationService.php`。
- Add: `backend/database/migrations/2026_12_07_160200_create_payroll_export_artifacts.php`、`backend/app/Modules/Payroll/Models/PayrollExportArtifact.php`。
- Modify: `backend/app/Shared/Architecture/ModuleBoundaryScanner.php`、`backend/app/Modules/Platform/Retention/RetentionClass.php`、`docs/03-data-model.md`。
- Modify: `backend/tests/Feature/Payroll/PayrollExportTest.php`、`backend/tests/Feature/RetentionTest.php`。
- Add: `backend/tests/Feature/Payroll/ClosedExportReceiptTest.php`。
- Read: PayrollRun CLOSED guard、Receipt模型/schema、RetentionService legal hold/purge。

#### Current Behavior

CLOSED export仍UPDATE run hash/generated_at被guard拒；receipt依赖hash，直接删UPDATE会使首次关闭后导出缺证据；run读无lock有close竞态。

#### Change

- [x] RED首次CLOSED bank/tax导出成功且run全部属性不变、receipt可核验、并发close/export、旧合法hash可用。
- [x] 同事务按既有锁序lockForUpdate读取run；CLOSED分支禁止任何run UPDATE；非CLOSED保留legacy写。
- [x] Payroll-owned artifact字段：run_id、type、csv_sha256、generated_by、generated_at UTC、实际format_version/currency等生成元数据；unique(run_id,type,csv_sha256)，同bytes重复导出insert-or-select，保留不同真实产物而不许篡改旧证据。
- [x] Receipt匹配同run/type artifact hash，legacy run hash兼容；artifact来自实际生成bytes不虚构。当前receipt若已有原始hash即复用，不先加receipt字段；若确需artifact_id持久列，先Plan Adjustment。
- [x] 注册Payroll归属与360个月retention，legal hold优先；不加阻断RetentionService的no-delete，不依赖36个月audit作唯一证据。

#### Reason

财务历史不可变与导出事实追加可共存；保留实际回执依据，不削弱CLOSED guard。

#### Risk

format/currency可能来自live配置，本方案保留实际hash版本而不承诺不同时间必同bytes；若要固定单一产物renderer属于额外需求。新增表先审schema/retention再迁移隔离库。

#### Verification

Target tests与PayrollHttpLifecycle；bank/tax CLOSED首次和重复导出、hash篡改/别run/type拒绝、legacy接受、close并发、legal hold和360mo purge；run DB行及历史payslip完全不变。

### Step 26: 培训目录boolean与显式报名主体（BUG-0023）

#### Target

- Modify: `frontend/src/modules/talent/training/api.ts`、`frontend/src/modules/talent/training/components/TrainingEnrollmentPanel.vue`。
- Modify: `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts`、`frontend/tests/unit/objectPickers.spec.ts`、`backend/tests/Feature/People/EmployeeImportListTest.php`、`frontend/tests/e2e/real/training-workspace.spec.ts`；共享OpenAPI/生成API。

#### Current Behavior

training name-enrichment发include_archived=false；其他adapter发0/1；现picker已存在，mock丢params掩盖422；openEnroll默认employees[0]。

#### Change

- [x] adapter测试断言实际query，API boolean边界0/1/非法值，目录422局部反馈，先RED。
- [x] 唯一false改0或省略默认值；不改global Axios、不放宽Laravel boolean、不重造picker。
- [x] GET employees OpenAPI补include_archived 0/1 query，与实际读取契约一致；生成API。
- [x] 报名初始subject=null，显式选择；目录加载失败仍能看到面板错误并重试，picker成功路径保留。

#### Reason

修最窄adapter错误，保持员工对象选择与actor分离。

#### Risk

不要把后端可直接报名解释为UI不受影响，也不夸大成全部报名能力不可用；历史/筛选用途仍允许1。

#### Verification

Target tests和真实创建场次→选员工→报名/完成；请求无false字符串；People/shared lookup既有0/1测试继续通过；422不吞整页。

### Step 27: 公司IANA时区bootstrap与培训往返（BUG-0024）

#### Target

- Modify: `backend/app/Modules/IAM/Http/Controllers/MeController.php`、`frontend/src/api/http.ts`、`frontend/src/mocks/adapter.ts`。
- Add: `frontend/src/utils/timezone.ts`、`frontend/tests/unit/timezone.spec.ts`、`frontend/tests/unit/companyTimezoneBootstrap.spec.ts`。
- Modify: `frontend/src/modules/talent/training/components/TrainingSessionsPanel.vue`、`frontend/src/modules/talent/training/components/TrainingCheckinPanel.vue`、`frontend/src/modules/talent/training/api.ts`。
- Modify: `backend/app/Modules/Talent/Http/Controllers/TrainingController.php`、`backend/app/Modules/Talent/Services/TrainingService.php`、`backend/app/Modules/Talent/Services/TrainingLifecycleService.php`（后2仅canonical instant输入边界，算法不改）。
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateInterviewsPanel.vue`、`frontend/src/modules/talent/recruiting/api.ts`、`backend/app/Modules/Talent/Http/Controllers/RecruitmentController.php`、`backend/app/Modules/Talent/Services/RecruitmentService.php`（同型面试instant输入/输出边界）。
- Modify: `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts`、`frontend/tests/unit/recruitmentCandidateDetailTabs.spec.ts`、`backend/tests/Feature/IAM/MePermissionsTest.php`、`backend/tests/Feature/Talent/TrainingWorkspaceTest.php`、`backend/tests/Feature/Talent/TrainingLifecycleTest.php`、`backend/tests/Feature/Talent/RecruitmentFunnelTest.php`、`frontend/tests/e2e/real/training-workspace.spec.ts`、`frontend/tests/e2e/real/recruitment-workspace.spec.ts`；共享OpenAPI/生成API。
- Read: `frontend/src/utils/format.ts`、CompanyProfileReader、Time ShiftWindow/AttendanceController正确模式，Performance DATE消费者。

#### Current Behavior

表单拼dateTtimeZ，edit sliceUTC；checkin/interview无offset；Principal.tenantTimezone硬编码上海，settings profile有权限限制不能让培训用户读取。

#### Change

- [x] RED上海09→01Z→09、UTC/非+08、跨日、gap/fall ambiguity、edit再保存、签到、bare local拒绝和DATE不移位。
- [x] /me由现CompanyProfileReader投影 `tenant_timezone`，frontend填既有tenantTimezone；不新增平行companyZone，不增加培训设置权限，bootstrap缺/非法zone显示可理解错误而不默默回默认浏览器时区。
- [x] helper接口：`localDateTimeToUtc(date: string, time: string, ianaZone: string, explicitOffset?: string): string`、`utcInstantToLocalTime(iso: string, ianaZone: string): {date: string; time: string; offset: string}`；复用已装dayjs utc/timezone/customParseFormat插件，不加依赖。
- [x] 严格校验日历值与IANA；通过local→UTC→local校验拒绝gap；枚举目标日期相邻实际zone offset候选并round-trip，0候选gap、>1候选无explicitOffset则拒绝，edit携原offset可保留同一instant，不静默选边。
- [x] Sessions create/edit/display使用同zone；删除拼Z/slice；业务DATE单独保留，不从UTC截日期。Checkin手输local转UTC，null不发由serverClock记录。
- [x] 面试scheduledAt同型转换并编辑回显；服务端拒绝无offset/Z instant，按parse→utc存/出，不改排课/面试算法。Training instructor overlap与end>start按正确instant验证。
- [x] OpenAPI明确canonical instant/offset required，timezone来自bootstrap；不把现API改成local+timezone新请求形状，不改Performance period/due_on DATE。

#### Reason

UTC存储正确但客户端语义错；创建、编辑、签到和同型面试必须使用相同转换，否则单向修复仍漂移。

#### Risk

Dayjs默认会修正gap/选择重复时刻，必须额外严格验证；公司timezone变更按当前profile展示同一instant，不回写历史时间。若要求每记录冻结原公司zone，单独Plan Adjustment。

#### Verification

Target tests与format.spec；HTTP请求09:00→01Z，DB UTC、列表/编辑09不累积偏移、同payload重放不漂移；DST/非法zone/offset、跨日/overlap；Performance DATE完全不变。

### Step 28: 统一契约生成、用例追踪和最终验证

#### Target

- Modify: 第2.4节真正需要变化的规范、manifest、生成物；本计划。
- Modify: `docs/testing/_test_case_register.csv`、`docs/testing/后台管理系统全量测试与缺陷审计报告.md`（只补case对应、修复版本与本次验证事实，不覆写历史证据）。
- Add: `docs/testing/evidence/2026-12-07-admin-audit-remediation/README.md`；该目录下测试日志/脱敏请求、DB断言、截图为运行证据，逐文件登记，不提交密钥/真实个人数据。
- Read/Run: 受影响contract/unit/feature、frontend typecheck/lint/build、real E2E、MySQL runner及权威gate。

#### Current Behavior

历史103例不全覆盖24BUG；门禁日志同次证据副本；完整gate在PHPUnit失败后退出，后续独立PASS不能拼接。

#### Change

- [x] 每个实际API/route/action改动运行现生成器，审查diff只含本计划端点；记录准确输出文件。
- [x] 保留CSV既有列及原103例历史结果；追加 `ATT-001`（family=TIME，考勤重算HTTP→worker→事实闭环，BUG-0010）和 `SYS-009`（设置页员工文件真实Tab及对象范围，BUG-0019），执行前确认ID仍未占用，初值NOT RUN。更正报告BUG0013对应为PEOPLE-011；本次105例的最新状态/HEAD/证据写入新evidence README的独立执行表，不覆盖历史PASS/FAIL或无依据改CSV列。
- [x] 执行第5节矩阵，从最窄到受影响全组；修复后如出现计划外生产问题，暂停调整而非把gate失败归零。
- [x] 记录真实DB/API/browser/worker与下游证据，失败/受阻/未运行分别保留；未关闭风险不能只凭mock完成Step。
- [x] 自审单写入方、授权独立性、scope/field、不可变历史、钱无float、UTC/DATE、不恢复SELF；检查每个git diff文件均在Tracking。
- [x] 编写最终结果，列Changed Files、Completed Steps、Verification Result、Remaining Risks、Final Summary；不自动commit/部署/写存量业务数据。

#### Reason

让实现成果可审阅、可重复验证，不依赖聊天上下文或历史门禁拼接。

#### Risk

完整gate可能被环境/已有证据要求阻塞；如实记录，不修改校验取得假绿；不扩大到全21模块/全部视觉矩阵。

#### Verification

按第5节完成受影响检查和最小真实闭环；提交前按根规则跑 `pnpm gate:all`，明确它不替代MySQL专属runner和实际browser闭环。所有未执行检查NOT RUN。

## 4. Changed Files Tracking

以下仅记录**已经发生的文件操作**。第3节Target是获批后的候选范围，不得提前冒充实际修改记录。Action仅为Add/Modify/Delete；重复改同一文件保留一行并合并Reason。

| File | Action | Reason |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-12-07-admin-audit-24-defects-implementation-plan.md` | Add | 用户要求把已确认Mini Plan转为正式执行文档；初始化范围、步骤、审批、验证、文件跟踪和日志 |

更新规则（按用户最新偏好）：优先代码→验证→修正，不逐文件写日志；全部实现结束时从实际 `git diff`/新增生成物核对本表，一文件一行，不提前填候选Target。各Step完成记录实际范围和验证。Target外变更先记录有依据的PA并依已授权原则检查后继续。既有 `nul`、他人变更和未执行测试不记为本次修改。

## 5. Verification Checklist

### 5.1 当前状态

| Category | Status | Evidence |
| --- | --- | --- |
| 计划文件结构、24缺陷覆盖、目标路径自审 | 计划创建后进行文档自审，不等于应用验证 | 见第7节Planning记录 |
| Test：backend unit/feature/contract/architecture | NOT RUN | Coding未获批 |
| Test：frontend unit | NOT RUN | Coding未获批 |
| Integration：MySQL8.4/worker/API/DB/browser | NOT RUN | Coding未获批 |
| Build / Lint / Typecheck | NOT RUN | Coding未获批 |
| 业务migration/存量role与账户数据修复 | NOT RUN，单独授权边界 | 只计划，不执行 |

### 5.2 主流程与关联流程

- [ ] 主管显式read后运行报表；无UI read明确拒绝，不隐形请求。
- [ ] 只读MANAGED选择subject、范围台账、个人余额/流水、A→B竞态与姓名保留。
- [ ] shell仅请求个人待办/未读计数；页面日期查询一次dashboard；账号变化清旧状态。
- [ ] 中文/emoji公告草稿→提交→审批→发布→阅读/版本；失败回滚、作者与时间一致。
- [ ] 角色期限投影→当前写校验→generation刷新；新装/存量/悬空role分开验证。
- [ ] report definition_code→queue→live授权→scope/fields→产物→download；撤权与重复投递拒绝/去重。
- [ ] headcount与probation共存；archive/restore后当前组织/岗位/reporting一致，Payroll历史不变。
- [ ] 重算HTTP→真实worker→job/status/attendance→独立close→Payroll CLOSED input。
- [ ] 两入职入口主管冻结→assignment→经理候选→独立批准→Time效果；无自动IAM账号。
- [ ] direct/delegation/override的actual/represented requester均不能自批；UI flags与执行一致。
- [ ] settings真实files tab→对象范围→上传/签名/下载/删除；跨scope与撤权拒绝。
- [ ] 独立预填/复核/批准/发布→真实付款证据→关闭→bank/tax导出→receipt。
- [ ] 培训目录0/1→显式报名；公司时区创建/编辑/签到/面试往返；Performance DATE不变。

### 5.3 边界与失败情况

- [ ] 无employment管理账号、scope外/归档员工、partial lookup403、真实未知picker标签。
- [ ] CSRF missing/wrong/expired419；无cap403；session失效401；均零业务副作用。
- [ ] 同key同payload同identity；变payload/target409；失败不缓存200；撤权不能取旧body。
- [ ] 并发、事务rollback、import row crash、provider/file补偿、queue redelivery、close中断与cursor恢复。
- [ ] UTC validity exclusive end、field ceiling、单holder覆盖、role expiry、409后重读。
- [ ] negative balance、future opened_on、closed period、future attendance未处理、无输入不假成功。
- [ ] DST gap/ambiguity、跨日、非法IANA/offset、edit repeated save不漂移、DATE不平移。
- [ ] CLOSED run零更新、旧hash兼容、不同run/type/hash拒绝、legal hold与360个月保留。
- [ ] 既有负例、50,001行cap、decision/effect不可变、普通账号拒绝、无业务SELF均保留。

### 5.4 Test命令与预期

以下为获批Coding后的命令，不代表已运行。PowerShell后端在backend目录，选本Step目标文件优先：

```powershell
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Workflow/WorkflowCenterTest.php tests/Feature/Workflow/ConcurrentApprovalTest.php
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Time
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM tests/Feature/Authorization
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Imports tests/Feature/People tests/Feature/Lifecycle
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Reporting tests/Feature/Dashboard tests/Feature/Engagement
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Payroll tests/Feature/Talent tests/Feature/RetentionTest.php
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit tests/Contract tests/Architecture
```

预期：目标行为RED先正确失败；实现后目标组无对应失败、无新错误；若PHPUnit路径参数在当前版本只执行首个目标，使用明确testsuite/filter或逐文件命令并记录实际收集数，不把未收集当PASS。

MySQL隔离轨在仓库根Git Bash：

```bash
bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration
```

预期：唯一run-id、MySQL8.4真实事务/并发断言执行、JUnit计数正确、隔离清理完成。无Docker/环境缺失为BLOCKED，不能静默skip。

前端聚焦示例在仓库根：

```powershell
pnpm --dir frontend run test:unit tests/unit/ReportingWorkspace.spec.ts tests/unit/objectPickers.spec.ts
pnpm --dir frontend run test:unit tests/unit/LeaveWorkspace.spec.ts tests/unit/leaveWorkspaceTabs.spec.ts
pnpm --dir frontend run test:unit tests/unit/systemPermissionsPage.spec.ts
pnpm --dir frontend run test:unit tests/unit/payrollAllowedActions.spec.ts tests/unit/payrollDetail.spec.ts
pnpm --dir frontend run test:unit tests/unit/timezone.spec.ts tests/unit/TrainingWorkspaceTabs.spec.ts
pnpm test:unit
```

预期：实际收集目标测试、无未卸载wrapper污染、无共享组件全局补注册掩盖；新时间helper及actor/subject负例实际执行。

### 5.5 Lint / Typecheck / Build / Contract

PHP文件修改后在backend运行：

```powershell
& ..\.tools\php\php.exe vendor/bin/pint --dirty --format agent
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
& ..\.tools\php\php.exe -d memory_limit=1G artisan capability:audit
& ..\.tools\php\php.exe -d memory_limit=1G artisan arch:test
```

若已装Pint不支持约定format参数，先查help记录并调整兼容命令，不忽略格式检查或更换版本。只纯文档阶段不运行Pint。

规范或action变化时在仓库根运行现生成器并审diff：

```powershell
pnpm openapi:generate
pnpm actions:generate
pnpm openapi:lint
pnpm openapi:validate
pnpm openapi:check
pnpm actions:check
pnpm ui-permissions:check
pnpm ui-primitives:check
pnpm typecheck
pnpm lint
$env:VITE_API_MODE = 'http'
pnpm --dir frontend run build
Remove-Item Env:VITE_API_MODE
```

只在确实改UI manifest输入时运行 `pnpm ui-permissions:generate` 并登记真实输出；不运行无需要的全量重生成。

预期：生成物与source一致、合法YAML、无未登记route/action、TypeScript无错误、lint零warning、HTTP-mode build成功。capability audit历史exit0仍可能有negative-manifest缺口，日志内容必须审阅。

### 5.6 真实闭环与完整门禁

- [ ] 先检查 `frontend/playwright.real.config.ts`、本地合成测试数据、HTTP后端和queue worker环境，再使用既有真实配置；不在生产账号执行。
- [ ] 最小受影响spec：reporting、time-managed-subjects、settings-workspace、employee-records、workflow-center、payroll-workspace、training-workspace、recruitment-workspace、notice-lifecycle、v27-iam-localization；各Step完成时跑其最小闭环，不要求无关全21模块矩阵。

```powershell
pnpm --dir frontend exec playwright test --config playwright.real.config.ts tests/e2e/real/reporting.spec.ts
pnpm --dir frontend exec playwright test --config playwright.real.config.ts tests/e2e/real/time-managed-subjects.spec.ts
pnpm --dir frontend exec playwright test --config playwright.real.config.ts tests/e2e/real/settings-workspace.spec.ts tests/e2e/real/employee-records.spec.ts
pnpm --dir frontend exec playwright test --config playwright.real.config.ts tests/e2e/real/workflow-center.spec.ts tests/e2e/real/payroll-workspace.spec.ts
pnpm --dir frontend exec playwright test --config playwright.real.config.ts tests/e2e/real/training-workspace.spec.ts tests/e2e/real/recruitment-workspace.spec.ts
```

预期：不能通过if跳过交互来取得绿灯；真实API结果、DB事实及下游断言与浏览器一致；worker采用真实部署连接，不以sync queue代替真实queue证据。

提交前按根规则：

```powershell
pnpm gate:all
```

完整gate fail-fast，若前面退出，后续状态NOT RUN；它不替代独立MySQL轨和真实browser/worker闭环。V2.6/V2.7专项不额外要求全E01—E32或全部视觉基线。未经授权不commit；最终报告写实际执行范围与受阻原因。

### 5.7 验收覆盖映射

| 缺陷 | Step | 必须保留的关键证明 |
| --- | --- | --- |
| BUG-0001 | 4、5 | 显式UI read，规范存量授权路径，fallback，scope不扩大 |
| BUG-0002 | 6 | 只读管理subject、姓名、同主体余额/流水、竞态 |
| BUG-0003 | 7 | 一次dated dashboard、个人计数口径和失败隔离 |
| BUG-0004 | 9 | UTF-8合法、事务失败回滚、幂等重放 |
| BUG-0005 | 11 | signed available、新账户日期、ledger/payroll语义不变 |
| BUG-0006 | 4 | 五组件真实注册、测试不掩盖、no-undef规则 |
| BUG-0007 | 8 | 真实adapter错误转换、非枚举401文案/requestId |
| BUG-0008 | 12 | 同源coverage limits、exclusive end、事务重验 |
| BUG-0009 | 17 | live version、scope/field、claim/dispatch/download闭环 |
| BUG-0010 | 19 | 真实worker、持久job、future未处理、独立close |
| BUG-0011 | 18 | app/index含metric、真实schema迁移、并发rebuild |
| BUG-0012 | 18 | 当前统计一致、archive/restore freshness、历史不变 |
| BUG-0013 | 20 | 两入职入口主管冻结→assignment→审批，不建账号 |
| BUG-0014 | 21 | 合法唯一经理候选、actual/represented自批拒绝 |
| BUG-0015 | 8、14—17、22 | CSRF、真实D12、当前授权重放、Import/queue安全 |
| BUG-0016 | 17 | definition_code规范、冲突alias拒绝、生成物一致 |
| BUG-0017 | 13 | 初始化有角色、单写入口、旧generation保留/撤会话 |
| BUG-0018 | 10 | trusted作者、未发布无实际时间、archive来源 |
| BUG-0019 | 22 | 真实文件Tab、scope/签名/token、旧URL404 |
| BUG-0020 | 23 | 四actor facts、同SoD、缺facts保守、API409不变 |
| BUG-0021 | 24 | server allowed动作、真实凭证、稳定key/失败反馈 |
| BUG-0022 | 25 | CLOSED零runUPDATE、artifact、receipt/retention |
| BUG-0023 | 26 | training query0/1、显式员工、422局部反馈 |
| BUG-0024 | 27 | profile zone、create/edit/checkin/interview往返、DATE |
| 相关门禁 | 1—4、24、28 | 145项前置分流复跑、6 PHPStan、真实跨界、lint/Pinia |

## 6. Plan Adjustment

**当前状态：执行授权已确认，PA-001 / PA-002 已记录。**

- **PA-001 / Step 1 / 2026-12-07 — 测试技能与隔离执行。** 原计划依赖 `testing-best-practices`；已搜索已装技能、项目及 Boost 路径均缺失。用户确认使用 TDD/systematic-debugging 与仓库 PHPUnit 规范替代，并确认隔离 worktree。修改范围仅本计划执行约定；业务方案不变。
- **PA-002 / Step 2 / 2026-12-07 — 默认测试加密密钥自包含。** 无 `.env` 的隔离 worktree 在 Reporting fixture 报 `MissingAppKeyException`，不是生产业务失败。原测试依赖主检出的本地 `.env`，计划未明确密钥。`backend/phpunit.xml`（原 Target）增加明显的合成 APP_KEY，仅作用于 testing runner；不复制环境文件、真实凭据或变更生产配置。替代方案为每个测试重复配置或复制 `.env`，均不采用。复跑 affected tests、密钥相关 negatives；测试数据按每例隔离。Approval：用户已授权阻力下按原则修订后继续。Resume：Step 2 runner/fixture 验证。
- **PA-003 / Step 2 / 2026-12-07 — MySQL 失败身份脱敏诊断。** 真实 run `23b54e9534ce104282a15df0` 通过空库、UTC/RR、隔离账户及迁移预检，进入业务 suite 后 PHPUnit exit 2；现有 AWK 隐去全部失败身份，verifier fail-closed 返回 `phpunit_nonzero` 且不宣称 counts。原 Target 的 `scripts/v27_mysql84_evidence.sh` 仅扩展严格匹配的 MySql84 测试身份、异常 class 与 SQLSTATE 输出，并在既有 JUnit 自测加入泄露负例；不输出原始消息/JSON/SQL/凭据，不改变36身份/PASS/退出码/资源隔离和清理。替代方案为开启原始日志或变更 verifier 接受非零，不采用。验证：先自测 RED→GREEN，再独立 run；业务失败单列后续修复，不冒充 runner PASS。Approval：用户已授权有依据修订继续。Resume：Step 2 失败分类与门禁整合。

- **PA-004 / Step 21 / 2026-12-07 — 动态CASE候选阶段依赖顺序。** `CaseService::resolveAssignees` 在task创建前调用候选目录；最终 `CapabilityAuthorizer` 的CASE scope依赖 `EloquentCaseMembershipDirectory` 已有task。直接先调用最终allows会循环拒绝所有新动态CASE候选。沿现 `AssignedCaseAuthority::candidateIds` 的当前有效binding/代码声明发现pre-task候选，再由已有task与最终Authorizer授权执行；不新增evaluator/grant/授权捷径。Target仅原候选接缝、guard及测试。验证0/1/many、requester排除、pre/post-task与撤权。Approval：用户授权有依据修订继续；尚未实施。
- **PA-005 / Step 21/23 / 2026-12-07 — Payroll领域requester。** `ApprovalService::approve:70` 当前 `open(actor,run,actor,date)` 使每个正常薪资case requester==approver；计划Step21自审批guard将误拒合法prepared10/reviewed11/approve12流程。Payroll owner在原SoD通过后向既有Contract提供run `prepared_by` requester，actual actor仍为认证approver与decision actor；缺facts拒绝，不例外豁免Workflow guard。追加Step21的ApprovalService/adapter测试Target（已为Step3/23相关文件），不改变状态机、算法、四fact或历史。替代方案为subject/role/admin豁免，不采用。验证独立actor成功及preparer/reviewer拒绝、actor审计不变、零拒绝副作用。Approval：用户授权有依据修订继续；尚未实施。

- **PA-006 / Step 6 / 2026-12-07 — 真实只读闭环前置区分。** 原Step6要求管理anchor主体入口，实际API中types/balances受 `time.leave.read`、ledger受 `time.leave.ledger.read`；前端不能仅凭ledger权限显示一个依赖types/balances却得到403并误报未配置的路径。保留原页面read前置及已有独立ledger检查，负例证明ledger-only零hidden读且明确拒绝，不新增capability或放宽API guard。首次真实浏览器两用例结果1 PASS(MANAGED)/1 FAIL(ORG_UNIT无关联账号员工目录403)。根因在People `EmployeeController::assertDirectoryRead` 只接受COMPANY/MANAGED anchor；Picker正确调用现有GET employees，没有造目录或假姓名。先用现支持的COMPANY只读合成账号验证无employment的管理主体链，MANAGED跨范围拒绝独立保留；ORG_UNIT目录拒绝作为明确未闭合的后端验证项记录，不能把首次FAIL覆写为PASS。Target仍原Step6文件、规范角色授权接口与隔离fixture；新增People owner修复若有必要须再记录精确目标和RED。Verification：最终只读管理闭环、ledger-only负例及scope拒绝；Approval：用户已授权有依据调整继续。Resume：Step6修复与真实验收。

- **PA-007 / Step 18 / 2026-12-07 — dashboard单请求source复用与历史mapper边界。** 原Change要求单dashboard一次rows/hash，但Target遗漏`backend/app/Modules/Reporting/Services/DashboardService.php`、`MetricQueryBuilder.php`；追加此调用生命周期范围。RED证明源不变也重建（row id变化），dashboard扫描workforce 24次；原因是payload source_hash与hash(fingerprint)误比，rebuild又重取源。改读SOURCE_SYNC.attributes_json.fingerprint，ensure/rebuild共享rows/hash，DashboardService通过MetricQueryBuilder::withProjectionSnapshot有界复用并finally恢复。当前staffing另检查employment有效期并去重，保留有效非ACTIVE与多组织；shared occupants不排archive以保留历史secondment。无全局锁/缓存/新表。Approval：用户已授权有依据修订继续。Verification：新RED→GREEN，四模块290/290(3831 assertions)；历史mapper修正后People/Organization/Lifecycle290/290(3369 assertions)；MySQL/并发NOT RUN。Resume：Step18记录、Step19闭环。
- **PA-008 / Step 19 / 2026-12-07 — 无当日结算边界时保守BLOCKED。** 未找到既有当日结算边界；RED证明临时以UTC昨天截断仍将当前月返回COMPLETED，scope外显式employment也被受理。采用company IANA timezone＋Clock业务日期；历史完整月处理，当前/未来月持久BLOCKED，processable range为null，明确notProcessed且零未来事实；不自定截止、不close/reopen。新Time表实际migration名`2026_12_07_141812_create_attendance_recalculation_jobs.php`（未合并），记录日期/employment cursor、claim token/lease并同事务提交事实和进度；无通用平台。新增`frontend/tests/unit/attendanceRecalculationPanel.spec.ts`覆盖恢复，OpenAPI同步nullable范围/五状态/必需key，retry动作208生成物。旧authVersion不能刷新恢复，边界未建立需新请求。Approval：用户已授权有依据修订继续。Verification：前端5/5 RED→GREEN、lint/type/OpenAPI/actions PASS；后端/真实worker进行中。Resume：Step19授权/worker与独立close/Payroll输入。
- **PA-009 / Step 17 / 2026-12-08 — 稳定导出产物复用既有Platform Contract metadata。** 已证`LocalPrivateFileStore`随机key在store返回后至job候选审计提交前硬崩溃会留下不可恢复孤儿；现有`PrivateFileStore::store(...,metadata)`已预留元数据且file_objects.storage_key有唯一约束。批准最小owner调整范围为`backend/app/Modules/Platform/Services/LocalPrivateFileStore.php`、`Contracts/PrivateFileStore.php`（仅metadata语义文档）及对应owner测试；REPORT_EXPORT显式source_key可选稳定身份，其他调用保持原行为。Reporting通过Contract传job源标识，持job行锁校验token后在同事务存file引用/完成状态，稳定物理key使metadata回滚后的重投覆盖同一路径；不新增表/列/通用存储平台，不直接跨owner访问file_objects，不让旧worker删除新产物。替代方案为接受孤儿或扩schema/outbox，不采用。Verification：先覆盖重复源与crash窗口RED，再目标worker/Platform测试、真实database队列；进行中。Approval：用户已授权有依据修订继续。Resume：Step17稳定产物与授权收敛。
- **PA-010 / Step 19 / 2026-12-08 — 授权负例与局部测试身份夹具。** 为新GET/retry同变更补齐授权登记，追加`backend/tests/Feature/Authorization/AttendanceRecalculationRouteProtectionTest.php`、`backend/tests/Authorization/endpoint_matrix.php`为验收范围；真实session覆盖401、无cap403、CSRF419和零job/fact/ledger写入，对象scope由Time重算套件覆盖。全Time232用例实跑2FAIL均因旧测试未提供live主体目录；仅`AttendanceClosingTest.php`与`AttendanceOperationsTest.php`对应测试方法绑定synthetic user10/version1，不恢复TimeHttpTestCase全局授权捷径。稳定failure reason补`DISPATCH_UNCONFIRMED`，复用updated_at判断300s未确认投递，无新schema列；failed_units明确累计失败尝试。Approval：既有授权继续。Verification：新路由3/3(24 assertions)、矩阵/资源16/16(4731 assertions) PASS；两个夹具局部复验中。Resume：Step19收口→Step20。
- **PA-011 / Step 17 / 2026-12-08 — 历史as-of不延长当前导出授权。** 现shared preflight仅以requested as-of查询permits/grants；currentUTC自然到期不bump authVersion，旧历史任务可继续通过worker。追加同一ReportService检查当前UTC report/export capability与当前export field ceiling，并把当前实际grant（与as-of grant标记上下文）纳入共用fingerprint；不把当前日期字符串当指纹字段，避免同grant跨日误拒，不改MetricQueryBuilder既有as-of row scope、不扩历史权限。Target仍Step17已有ReportService及ExportWorkerReliability/ExportReauthorization测试，无新evaluator/schema。替代为改全系统历史scope规则，超范围不采用。Approval：用户有据修订授权。Verification：worker自然到期RED→GREEN进行中。Resume：Step17最终静态/回归后Step20。
- **PA-012 / Step 21 / 2026-12-08 — candidate-list Contract的实际实现清单。** 只读准备确认除已列FakeAssigneeDirectory外，新增候选接缝影响匿名实现；追加`backend/tests/Support/LifecycleTestCase.php`、`tests/Feature/Imports/ImportPlatformTest.php`、`ImportPlatformSecurityTest.php`、`tests/Feature/People/EmployeeChangeWorkflowAdapterTest.php`与`tests/Unit/Shared/SharedSingleCompanyContractTest.php`为兼容/契约验证范围，保留旧单ID方法，仅增加列表接缝及相应truthfulfakes，不扩大业务权限。无新evaluator/角色名捷径。Approval：用户既有授权。Verification：Step21待执行。Resume：先完成Step20。
- **PA-013 / Step 20–21 / 2026-12-08 — 真实响应夹具与独立actor回归边界。** Step20公开OnboardPayload新增nullable主管字段后，现`frontend/tests/unit/onboardingCaseResponse.spec.ts`两响应夹具在vue-tsc-b实际缺字段，追加该测试fixture assignment.manager_employment_id=null，不修改响应业务逻辑。Step21现`backend/tests/Support/WorkflowTestHelpers.php`默认requester/assignee同为10，追加为合法独立身份夹具精确调整目标，明确自审批负例仍显式使用相同actor/requester；不得改guard迎合旧fixture。仅必要测试夹具，无生产授权放宽。Approval：用户已有执行授权。Verification：Step20根代理31/31/type PASS；Step21待执行。
- **PA-014 / Step 21 / 2026-12-08 — 登记经理节点的动态CASE闭环。** 实读`AssignedApprovalNode`现仅准入七类HR_ADMIN ROLE节点；PA004经理候选即使pre-task发现也无法在post-task展开授权。追加同一现有`Workflow/Domain/AssignedApprovalNode.php`与`tests/Unit/Workflow/AssignedApprovalNodeTest.php`目标、现`docs/adr/0046-first-install-assigned-case-approval.md`和`docs/02-permissions.md`同步准入边界：旧ROLE分支不变，仅扩现SeedWorkflowTemplates/CaseTemplateCatalog登记的8类经理模板`leave.request/attendance.correction/travel.request/overtime.request/transfer.request/contract.renewal/onboarding.request/offboarding.request`的`approval` APPROVAL/MANAGER_OF_SUBJECT节点。generic/payroll/未知模板/错误节点拒绝。IAM显式dynamic CASE声明、People经理line、当前唯一候选、真实PENDING task与原Authorizer相交；不隐式授予、不按角色名/管理员特赦，不建新目录/evaluator/事实。替代方案为所有manager节点任意模板准入或派发后制造临时binding，不采用。此为既有resolver可逆准入修正，同步ADR0046复审记录；无不可逆新架构。Verification：pre-task发现不能allows→task后可allows→撤权/改派拒绝，以及未知模板负例；Step21待执行。Approval：用户既有依据修订授权。
- **PA-015 / Step 21 / 2026-12-08 — 完整Workflow回归暴露合法用例旧自审批夹具。** 根代理完整97tests实际22FAIL，按实际失败identity追加最小测试目标：`backend/tests/Feature/Workflow/ApprovedNotEffectiveTest.php`, `backend/tests/Feature/Workflow/AuthorizationTest.php`, `backend/tests/Feature/Workflow/CaseProjectionNamesTest.php`, `backend/tests/Feature/Workflow/CommandsTest.php`, `backend/tests/Feature/Workflow/ConcurrentApprovalTest.php`, `backend/tests/Feature/Workflow/EffectIdempotencyTest.php`, `backend/tests/Feature/Workflow/OutboxOnDecisionTest.php`, `backend/tests/Feature/Workflow/ScheduledEffectTest.php`, `backend/tests/Feature/Workflow/StatusSeparationTest.php`, `backend/tests/Feature/Workflow/TemplateVersionTest.php`。仅将合法批准场景的requester/actor设为独立合成身份并保留actor审计/模板快照/效应幂等原断言，明确self-negative不改；不得把guard放宽迎合fixture，也不得伪改已持久历史作为默认。既有helper新增显式`submittedCaseForIndependentApprover`，不修改全局默认。Approval：用户已有依据修订授权。Verification：逐文件与完整Workflow待执行。
- **PA-016 / Step 21 / 2026-12-08 — 代理合法批准的UI入口。** 实读WorkflowCaseDetailPage额外要求is_awaiting_me或can_admin_override；有效代理即使server can_decide=true仍隐藏入口。追加`frontend/src/modules/platform/workflow/pages/WorkflowCaseDetailPage.vue`与`frontend/tests/unit/WorkflowCenter.spec.ts`最小目标：已有显式server can_decide=true时尊重该对象许可，仍保留closed状态与原legacy无字段兼容，不把代理伪报is_awaiting_me事实。false继续拒绝，admin理由门控不变。同步已有OpenAPI can_decide说明与生成文件，不新增字段或授权捷径。Verification：有效代理is_awaiting_me=false/override=false/can_decide=true先RED→GREEN；现13前端回归不削弱。Approval：用户已有依据修订授权。
- **PA-017 / Step21 / 2026-12-08 — pre-task候选准入上下文。** 新AssigneeDirectory列表方法增加最后可选`bool assignedApproval=false`，仅由CaseService代码登记节点判定并传入，保留真实caseId供fixed CASE allows；动态candidateIds只有该标志true才参与发现。该内部Contract值不能由客户端输入，避免未登记节点候选获动态发现并无后续对象权。同步全部既有实现；追加既有`backend/tests/Feature/People/EmploymentManagerDirectoryTest.php`为经理有效期/多link/noIAM查询RED目标，原单ID签名保留。无第二IAM/evaluator或新grant。Verification：候选/准入正负例与契约待执行。Approval：用户已有依据修订授权。
- **PA-018 / Step21 / 2026-12-08 — 业务调用链身份夹具。** 新列表/guard接入后实际Lifecycle+Time+People+Payroll105tests出现4errors（Time经理链接20无liveIAM身份）和22FAIL（Lifecycle及员工变更合法用例仍requester==approver）。追加最小目标`backend/tests/Support/LifecycleTestCase.php`的显式approve helper独立actor/assignee、`backend/tests/Feature/Time/TimeWorkflowIntegrationTest.php`live经理身份与当前授权夹具、`backend/tests/Feature/People/EmployeeChangeWorkflowAdapterTest.php`独立批准actor。保留原领域fact/effect/actor证据，不放宽guard或候选过滤，不改变已持久case requester。Verification：根代理完整调用链105/623/4errors22FAIL真实RED；三夹具修订与调用链复验待执行。Approval：用户已有依据修订授权。
- **PA-019 / Step21 / 2026-12-08 — 候选声明同一行匹配。** 独立审查发现AssignedCaseAuthority::candidateIds的两个whereHas可把同角色dynamic CASE read与另case fixed decide错误相交；新增V27RoleAssigneeTest混合声明实际RED expected[]/actual[user2]。追加最小生产目标`backend/app/Modules/IAM/Authorization/AssignedCaseAuthority.php`，只在既有candidateIds的capability predicate同一行并入dynamic CASE/assigned_case/nullanchor形状；保留唯一evaluator与固定CASE分支。Verification：混合配置RED已见；修正GREEN及ROLE/manager回归待执行。Approval：用户已有依据修订授权。
- **PA-020 / Step23 / 2026-12-08 — 生产成员职责限定。** 计划要求先验证的真实adapter两条负例均RED：PREPARER对approve/publish错误true；`Shared/Authorization/Contracts/PayrollRunMembershipDirectory`明确capability compatible，Accepted ADR0049:93–94明确preparer不confer approve/publish。追加精确owner目标`backend/app/Modules/Payroll/Authorization/EloquentPayrollRunMembershipDirectory.php`，只将approve限定APPROVER member/旧approved_by、publish限定PUBLISHER member/旧published_by，二者不走泛四actor fallback；其他能力既有语义不变，不发明完整新矩阵。补对应显式职责正例和对象SoD仍拒绝重叠actor例。Verification：64tests235assertions29FAIL中2条来自真实adapter，其余27为本Step对象flags预期RED；生产修正待Step22闭合后实施。Approval：用户已有依据修订授权，既有Accepted ADR恢复一致性。
- **PA-021 / Step23→24 / 2026-12-08 — 职责动作可见性消费。** Step23已列前端payrollAllowedActions新增3条RED要求server不允许的review/approve/publish不显示，但对应生产PayrollActionBar原列Step24；将该文件仅三动作server-list过滤提前到Step23，Step24其余动作/真实凭证按原顺序实施。原有disabled断言精确改为absent保持同一服务端决定，不做客户端职责计算或改变状态机。Verification：三条已实际RED；本最小消费补丁验待执行。Approval：用户已有依据修订授权。
- **PA-022 / Step23 / 2026-12-08 — worktree证据与真实事实夹具。** 旧Payroll子代理错误在主检出写入7source/3test及Step25两test；根代理停写并检查diff后以限定unified patch合入隔离worktree，保留Step21prepared_by requester，不将另一检出RED计作本分支证据。实际worktree首跑69/221出现7个缺Step14必需幂等头422和两个既有PayrollRunLifecycle夹具问题；追加`backend/tests/Feature/Payroll/PayrollRunLifecycleTest.php`的完整四facts/独立publisher13以及必需key，不改领域行为。旧代理主检出改动备份后将仅反向修复已确认本次patch，其他变化不动。Verification：正确隔离worktree窄验和TDD行为再现待执行。Approval：用户既有修订授权；错误位置属本次执行纠正。















- **PA-023 / Step 28 / 2026-12-08 — 全量回归夹具与正式初始化边界对齐。** 原 Step 13 明确禁止恢复 EMPLOYEE/account-only 角色页面，只允许显式账号的 intrinsic session 管理；Step 12/27 已增加 validity 查询日期与公司 IANA timezone。全量前端实跑 1245 tests 中 4 FAIL：`apiErrorFeedback.spec.ts`、`mfaChallenge.spec.ts` 成功 `/me` 夹具缺 `tenant_timezone`，`systemUsersPage.spec.ts` 两断言遗漏 `valid_from` 查询。复核另发现此前为满足 `IamCommandsTest` 的“所有 demo 用户必须有角色”旧断言而加入的 `SeedDemoCommand::ensureAccountOnlyEmployeeRole` 与 Step 13 冲突，并可重启 operator 停用的旧 EMPLOYEE；不能以门禁绿灯保留这一回归。精确追加/修订范围：`backend/app/Modules/IAM/Console/Commands/SeedDemoCommand.php`（移除新建/激活 EMPLOYEE helper，两个 demo 物化阶段都仅使用当前 ACTIVE 已发布角色）、`backend/tests/Unit/IAM/IamCommandsTest.php`（六个管理账号有合法角色；无业务角色 demo.employee 无角色/authority，旧停用角色和孤立 grant 不产生新授权）、上述三个前端测试的真实响应/查询夹具。保留历史用户/角色/authority 行、不重置普通 preset、不加业务 SELF、不放宽 `/me` 时区 fail-closed 或写入有效期校验。替代“新建 account-only 角色、默认 UTC、删旧失败断言”均不采用；先观察准确 RED，再 GREEN，并重新运行受影响类和权威全量门禁，旧全量通过证据不继承。Approval：用户已授权有依据的最小修订并要求继续；Resume：Step 28 回归修复及最终验证。

- **PA-024 / Step 28 / 2026-12-08 — 用户更新验证与本地交付范围。** 用户最新直接要求：“按模块单元测试，不需要全量测试。完成后交付到主分支，不要推送远程”。原计划最终完整 `gate:all` 与不自动 commit 约定由此次明确授权修订：不再启动全量 PHPUnit/前端全套/`gate:all`，改跑受影响模块单测、关键目标 Feature 回归及相关 typecheck/lint/build/contract/architecture；已有失败全量日志保留为历史，不拼接为 PASS。实现与模块检查完成后允许本地任务提交并合入 `main`，不 push、不部署。只读确认主检出 `D:/code/ai/factoryHR` 为 `main@8fe5b9307e7c63f6783ea3647cfa073610d584e6`，无 tracked/staged 变更，仅本任务原始计划和既有 `nul` 未跟踪；交付须保留原计划内容和 `nul`，不 reset/stash 其他会话文件，不写共享 Docker/业务库。真实集成未运行或受阻仍分别记 NOT RUN/BLOCKED，模块 PASS 不代替真实验收。Approval：APPROVED（2026-12-08 用户最新直接指令）；Resume：模块回归→证据/清单→本地交付。

本系统尚未上线，用户授权隔离执行数据可清理，无需增加存量兼容或修复存量授权的额外执行工作；授权、保留历史、冻结状态等产品规则和测试负例仍不可削弱。

用户于 2026-12-07 在执行准入确认后补充授权：“如果遇到阻力，可以联网查看 若依后台管理系统或者同类后台管理系统，根据原则找出最优解，修订方案后继续执行”；并明确本系统尚未上线、数据可清理，无需为存量兼容增加工作。遇到有源码/测试依据的阻力，先记录本节的精确调整，再按仓库既定原则继续，不为相同已获授权调整重复等待。外部实现只作参考，不替代本系统的 IAM、对象范围、SoD、单表 owner、UTC 和不可变业务历史约束；不可逆架构变更仍按 ADR 规则处理。实际清理仅针对确认属于本执行的隔离合成数据；不自动删除其他会话文件、部署、commit/push 或操作未知业务库。

每次调整追加固定字段，审批前不把新文件写入实际Changed Files：

| Field | Required content |
| --- | --- |
| Adjustment ID / Date | PA-编号、发生日期、对应Step |
| Original Plan | 原Target、原行为假设、原Change |
| New Finding | 可定位的文件/行、失败测试或环境证据 |
| Why Change Is Needed | 原计划无法达标的具体原因 |
| Added/Changed Scope | 精确文件、API/表/Contract/行为及下游 |
| Alternatives | 可行的较小方案及不采用原因 |
| Verification Impact | 新增/改变验证、旧证据失效范围 |
| Approval | WAITING / APPROVED / REJECTED及用户消息依据 |
| Resume Point | 获批后从哪个Step/checklist继续 |

## 7. Execution Log

### Planning Document Created — 2026-12-07

Modified:

- `docs/superpowers/plans/2026-12-07-admin-audit-24-defects-implementation-plan.md` — Add。

Changes:

- 将既有调查/Impact Map/Mini Plan转为28个有Target/Current Behavior/Change/Reason/Risk/Verification的执行步骤。
- 初始化实际文件记录、批准边界、24缺陷映射、验证矩阵和Plan Adjustment流程。

Reason:

- 用户要求先生成正式Implementation Plan，暂停等确认；当前未授权Coding。

Verification:

- 已做只读文档结构检查：28个Step均具备Target/Current Behavior/Change/Reason/Risk/Verification，BUG-0001—0024全部映射；检查现有Target文件存在，缺失项均为本计划Add。已扫描未解决占位符；自审纠正面试实际RecruitmentController和scheme创建owner路径。应用Test/Build/Lint/Typecheck/DB/API/worker/browser全部NOT RUN。
- 既有 `nul` 未纳入本计划、不清理、不stage。

### Coding Execution Status

- Step 1：COMPLETED（只读准入，不产生应用 PASS）。
- Step 2：COMPLETED（fixture/runner/contract目标闭合；真实MySQL仍FAIL，见Step2记录及Step28诊断清单）。
- Step 3：COMPLETED（类型检查与Workflow Contract边界闭合；PHPStan、架构、目标测试通过）。
- Step 4：COMPLETED（五个显式导入、测试去补注册和no-undef规则闭合；96/96目标单测及审查通过）。
- Step 5：COMPLETED（主管UI read、明确拒绝态、规范union修复、真实主管报表运行验证通过）。
- Step 6：COMPLETED（77/77目标单测、2/2真实MANAGED/COMPANY管理闭环、构建及复审通过；PA006的ORG目录限制独立记录）。
- Step 7：COMPLETED（55/55目标单测、真实主管1/1、lint/type/build及复审通过）。
- Step 8：COMPLETED（41/41目标单测、lint、app/node noemit通过）。
- Step 9：COMPLETED（治理+草稿/版本回归17/17，Pint通过；UTF-8 RED→GREEN）。
- Step 10：COMPLETED（后端相关31/31、前端48/48、Pint/OpenAPI/generate/build通过）。
- Step 11：COMPLETED（Time目标/回归48/48、前端29/29、Pint/type/build通过）。
- Step 12：COMPLETED（后端58/58、前端18/18、OpenAPI/generate/lint/type/build通过）。
- Step 13：COMPLETED（后端58/58、前端19/19、Pint/type/build通过）。
- Step 14：COMPLETED（路由/契约11/11、广域回归268/268、OpenAPI/generate/lint/type/build通过）。
- Step 15：COMPLETED（目标/契约27/27、业务回归239/239、OpenAPI/生成/type/lint通过）。
- Step 16：COMPLETED（目标194/194、Import217/217、People155/155、Organization80/80、前端18/18、type/lint/build/OpenAPI通过）。
- Step 17：IMPLEMENTATION VERIFIED（Reporting78/78、worker撤权/自然到期与真实database导出/下载/重投；Redis/MySQL并发待Step28）。
- Step 18：实现与SQLite回归已验证；MySQL8.4迁移/并发验收待Step28。
- Step 19：IMPLEMENTATION VERIFIED（重算22/22、完整Time232/232、真实database worker→独立close→Payroll输入；Redis/MySQL与自动化真实spec待Step28）。
- Step 20：IMPLEMENTATION VERIFIED（后端30/30、前端92/92及根代理31/31/type、契约13/13；两个真实UI入口→独立HR批准→APPLIED冻结assignment PASS）。
- Step 21：IMPLEMENTATION VERIFIED（Workflow137/137、调用链105/105、候选/契约43/43，独立审查项已修；真实经理派发→独立批准PASS）。
- Step 22：IMPLEMENTATION VERIFIED（后端28/28、前端30/30、scoped PHPStan/Pint/lint；E2E collection5/5，真实文件闭环待执行）。
- Step 23：IMPLEMENTATION VERIFIED（正确worktree70/70 PASS275、前端职责4/4、scopedPHPStan/Pint/arch PASS；真实薪资流程待执行）。
- Step 24：IMPLEMENTATION VERIFIED（前端薪资模块 21 tests、后端薪资/导出/保留模块目标 56 tests PASS；真实独立发布→凭证→关闭 NOT RUN）。
- Step 25：IMPLEMENTATION VERIFIED（CLOSED 导出 artifact、retention、并发/legacy 目标 56 tests 组 PASS；真实 MySQL 并发 NOT RUN）。
- Step 26：IMPLEMENTATION VERIFIED（培训报名 0/1 目录、显式主体及 People 目录模块 105 tests 组 PASS；真实浏览器报名 NOT RUN）。
- Step 27：IMPLEMENTATION VERIFIED（timezone 8 tests、bootstrap 6 tests、培训/招聘往返 146 tests 组，typecheck/lint/build/OpenAPI PASS；真实浏览器 DST/往返 NOT RUN）。
- Step 28：IMPLEMENTATION VERIFIED（105 例矩阵、CSV ATT-001/SYS-009 NOT RUN、历史报告追溯、实际文件清单；全量 `gate:all` 按用户最新范围 NOT RUN）。
- Approval：APPROVED（2026-12-07 用户确认 Coding 与阻力下有依据的计划调整后继续；2026-12-08 用户要求模块单测并本地交付 main、不推送远程）。
- 不把模块测试或历史日志拼接为真实 browser/MySQL/worker PASS。

### Step 1 Completed — 2026-12-07

Modified:
- 本执行计划：审批状态、PA-001、最新执行/记录约定；业务源码未修改。

Changes:
- 在已忽略的 `.worktrees/admin-audit-24-defects` 创建 `codex/admin-audit-24-defects`，HEAD `8fe5b9307e7c63f6783ea3647cfa073610d584e6`；计划复制前后 SHA-256 一致。主检出不执行应用修改。
- 隔离 worktree 使用现有锁定依赖的本地副本（Windows Git Bash 的目录链接实际转为副本），不更新锁文件；PHP 反射确认 App/Tests autoload 指向当前 worktree。
- `.ai/rules` 不存在；读取根/backend规则、UI规范、V2.6计划与 ADR-0040—0044/0049。PHP 8.4.28、Node 24.19.0、pnpm 10.34.5；Laravel/PHPUnit/Pint/Larastan/YAML installed metadata 与计划版本一致。Docker 29.9.2 及 MySQL 8.4 image 可用。
- 默认 PHPUnit 明确 SQLite `:memory:`、array cache/session、sync queue；真实 MySQL 由独立 run-id runner 保证；未对既有数据库执行 migrate/seed/清理。

Verification:
- `git rev-parse HEAD`、branch、status、tracked diff：基线相符，业务源码无差异；既有/环境 `nul` 不修改、不 stage。
- 环境准备后的定向基线：`WorkflowCenterTest.php` 8 tests / 8 assertions / 8 FAIL，均创建 case 201→403；交由 Step 2 查 reason 与 fixture。
- `systemPermissionsPage.spec.ts` 14/14 PASS（定向基线，不是整体 gate PASS），历史单测失败未在单文件独立运行中复现。
- 全量 gate、真实 MySQL business suite、browser/worker 尚 NOT RUN。

### Step 2 Completed — 2026-12-07

Modified:
- `backend/phpunit.xml`、`package.json`、`scripts/v27_mysql84_evidence.sh`。
- `backend/tests/Support/WorkflowTestHelpers.php`、`backend/tests/Support/Time/TimeTestCase.php`、`backend/tests/Support/Time/TimeHttpTestCase.php`。
- `backend/tests/Feature/CapabilityGuardTest.php`、`backend/tests/Feature/Workflow/TemplateVersionTest.php`、`backend/tests/Feature/Time/OvertimeRequestTest.php`。
- `backend/tests/Feature/Imports/ImportPlatformTest.php`、`backend/tests/Feature/Imports/ImportPlatformSecurityTest.php`、`backend/tests/Feature/People/EmployeeChangeWorkflowAdapterTest.php`。
- `backend/tests/Feature/Authorization/ConcurrencyTest.php`、`backend/tests/Feature/Authorization/SodRiskAcknowledgementTest.php`、`backend/tests/Feature/Authorization/MfaDisabledApiAccessTest.php`。
- `backend/tests/Unit/Authorization/CapabilityCatalogCoverageTest.php`、`backend/tests/Unit/Authorization/CapabilityCatalogTest.php`、`backend/tests/Unit/Authorization/V27CapabilityCatalogTest.php`。
- `backend/tests/Feature/Dashboard/DashboardPanelsTest.php`、`backend/tests/Feature/Reporting/DashboardConsistencyTest.php`、`backend/tests/Feature/Reporting/ExportScopeTest.php`。
- `backend/tests/Contract/OpenApiContractTest.php`、`backend/tests/Contract/V27RegisteredResourceContractTest.php`、`backend/tests/Architecture/V27IamGovernanceTest.php`、`docs/audit/2026-11-25-v11-legacy-routes.md`、`frontend/tests/unit/systemPermissionsPage.spec.ts`。
- 原Target `ConcurrentApprovalTest.php`、`IamOpenApiContractTest.php`、`LegacyRouteInventoryTest.php`等无需改动，仍纳入验证；无生产业务代码改动。

Changes / Reason:
- 精确RED：Workflow case创建 `CAPABILITY_DENIED / workflow.case.create / INACTIVE`；正向fixture发布catalog与所需合成HR_ADMIN；模板写显式cap；Time改MANAGED显式员工、独立approver，不改通用SELF helper或生产guard。
- 退役POST不恢复：规范role-bindings PUT保留[2,3,4]、三current role/scope与历史；SoD包括role/role和既有MANUAL+ROLE、警告/审计、client cap不可信、410负例。审查发现mixed-source覆盖P2已修正并复核通过。
- 默认SQLite排除精确MySQL目录，独立入口仍执行36身份；合成APP_KEY（PA-002）；严格脱敏失败诊断（PA-003）不放宽验证。SOURCE_SYNC仅deliberate预置投影和上限fixture；真实目录正常重建；Symfony YAML及duplicate negative；15角色完整身份与207action/256disposition独立集合；台账2GET/PUT行。原台账generator不在检出，直接修已批准ledger并用现route dumper和contract验证，不新增工具。
- Pinia每wrapper显式store/auto-unmount，原refresh3次等断言保留。最终Changed Files Tracking按实际diff统一填写。

Verification:
- 主进程最终Step2目标23路径组合：143 tests / 11,915 assertions PASS；P2修正后Concurrency+SoD：8 tests / 120 assertions PASS；全dirty Pint `--format agent` PASS；`git diff --check` PASS。
- 主进程Workflow目录+LeaveEffect+Overtime：115 / 899 PASS；42 / 5,648 Reporting/contract PASS；28 / 5,611 catalog/MFA PASS；前端systemPermissions14/14 PASS；子任务Time全目录208 / 1,272 PASS。四组独立spec+quality审查通过（auth P2闭合）。报告在 `.scratch/admin-audit-step2-*-report.md`/`*-review.md`。
- Contract/Unit Authorization/Architecture扩展：225 / 15,962，1 FAIL是已有Workflow→Payroll模型边界 (`ArchTestCommandTest`)；源码baseline `artisan arch:test`唯一同类违规，交Step3，不修改该测试期待。
- MySQL实际run `23b54e9534ce104282a15df0`、`84e6b99a356b17e54fb01197`：8.4.13、空库、UTC/RR、app账号仅run库、迁移准备完成，suite执行至catalog lock观察；PHPUnit exit2、JUnit FAIL/null counts，cleanup按run-id验证PASS。第二次保留5失败/错误身份，根因均UNCLASSIFIED而非5个已证业务缺陷。完整FAIL证据保留 `evidence/v27-iam-mysql84/<run-id>/`；`.scratch/admin-audit-mysql-failure-triage.md`。Step28必须补脱敏failure node/line/worker phase诊断和最终MySQL验收，不能把本Step完成当MySQL PASS。
- runner `--self-test-junit`：新增失败身份缺失RED→13 transport/退出码/无PRIVATE泄露checks GREEN；静态收集36MySQL身份/24默认非MySQL身份，零漏收。无共享数据库、commit/stage/deploy操作。

### Step 3 Completed — 2026-12-07

Modified:
- `backend/app/Modules/Platform/Demo/Services/DemoSeeder.php`、`backend/app/Modules/Talent/Services/EloquentRecruitmentFunnelDirectory.php`、`backend/app/Modules/Time/Services/TravelService.php`。
- `backend/app/Modules/Workflow/Contracts/PayrollApprovalWorkflow.php`、`backend/app/Modules/Workflow/Services/PayrollApprovalWorkflowService.php`、`backend/app/Modules/Payroll/Services/ApprovalService.php`。
- `backend/tests/Feature/Payroll/PayrollApprovalWorkflowAdapterTest.php`。
- `backend/tests/Support/Time/TimeTestCase.php`：为 Step 2 helper 补充 `list<string>` PHPDoc，消除完整 PHPStan 的剩余类型错误。

Changes / Reason:
- 删除未使用 DemoSeeder::csvLine；Recruitment 聚合查询使用 query builder base rows；Travel filters/scope PHPDoc 归位到 requestProjection。
- Payroll 拥有 run period，通过 Workflow Contract 的 `displayPeriod` 传入；Workflow 只负责展示标题，不读取 PayrollRun；adapter 用真实 run `2026-01` 传入 `2026-02` 验证 caller-owned display period，未改审批状态机或算法。
- TimeTestCase 注释仅修复 Step 2 helper 类型声明，不改变授权行为。

Verification:
- RED：adapter 2 tests / 9 assertions，1 intended title failure（caller `2026-02` 被旧实现读成 `2026-01`）。
- GREEN：adapter + Reporting directory 4 tests / 24 assertions；Architecture 40 tests / 221 assertions；后续整合 44 tests / 245 assertions。
- PHPStan `No errors`；Pint `--dirty --format agent` PASS；`artisan arch:test` 897 files / 0 violations / 7 nonblocking warnings；`artisan capability:audit` PASS；Step 3 scoped review Spec PASS / Quality Approve。

### Step 4 Completed — 2026-12-07

Modified:
- 五个 SFC：DepartmentWorkspacePage、NoticesPage、LeaveWorkspacePage 显式导入 UiPermissionGate；SettingsFileTab 导入 BusinessField；PerformanceWorkspacePage 导入 BusinessForm。
- `frontend/eslint.config.js` 启用 `vue/no-undef-components: error`，仅白名单实际注册的 111 个 Element Plus 组件及 RouterLink/RouterView，完整锚定，不豁免共享组件。
- Target 七个 unit spec 去掉全局 gate 补注册及无用 import；补最小拒绝读取和真实 BusinessForm/BusinessField 上下文断言。实际 13 文件 / 80 insertions / 22 deletions，保持各文件既有换行。

Verification:
- RED：96 total / 7 FAIL / 89 PASS，明确暴露权限按钮泄漏和缺失真实表单组件。
- GREEN：主进程七 spec 96/96 PASS，zero stderr；子任务最终复跑同通过。Scoped ESLint 0 errors/warnings，config syntax PASS；app/tooling typecheck noEmit PASS；UI primitives 219 Vue PASS，UI permissions 124 rows PASS。
- 全量 lint 0 errors / 532 warnings（PayrollRunDetailPage 494、PayrollWorkspacePage 38），按原 Step 24 处理；新 no-undef-components 无计划外发现。`git -c core.whitespace=cr-at-eol diff --check` PASS。独立 review Spec PASS / Quality Approve，111/111 全局名称独立核对，无遗留发现。

### Step 5 Completed — 2026-12-07

Modified:
- `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`、`backend/tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php`、`backend/tests/Feature/IAM/MePermissionsPageGrantTest.php`。
- `frontend/src/modules/reporting/pages/ReportsPage.vue`、`frontend/src/modules/reporting/components/ReportRunner.vue`、`frontend/tests/unit/ReportingWorkspace.spec.ts`、`frontend/tests/e2e/real/reporting.spec.ts`。

Changes / Reason:
- LINE_MANAGER仅新增 `reporting.report/read` UI pair，原MANAGED/FIXED/P2报表capability不变；测试验证preset、permissions投影以及missing-cap负例。规范snapshot→union→PUT保留custom UI/pages/grants/history，409后fresh reread重合并，不覆盖用户自定义。
- UI read/capability独立检查先于load/execute；页壳和语义H1在gate外，fallback明确拒绝。删无消费者eager org tree/runner prop，保留allSettled、局部DepartmentPicker 403、目录partial/error、查询/reset和独立export gate。
- 在新建 `.scratch/admin-audit-browser.sqlite` 迁移及现有install/people seed合成环境；仅现有CLI安装和真实HTTP规范owner写入。安装环境变量密码映射未支持，改用命令现有合成密码参数成功，不改配置。真实创建合成audit.manager(user2)并关联合成人员1，绑定既有LINE_MANAGER；目标valid_to曾超操作者2027-01-06 ceiling而403，收敛后200，guard未改。
- 真实主管在UI read缺失时显示中文拒绝且没有definitions/run/org-tree请求；管理员GET fresh role snapshot→union一个pair→带CSRF/key/expected/catalog PUT，version1→2，pages/grants完全不变。重登真实主管E2E通过，无IAM demo seed/EMPLOYEE/business SELF。数据库/报告忽略，不涉及共享数据。

Verification:
- 后端RED：4 tests/40 assertions，3个missing-pair失败；GREEN及主进程两次23 tests/227 assertions PASS。前端RED：5 failed/15 passed；主进程4 files/40 tests PASS，覆盖zero hidden request、revocation no POST、read-only run、真实picker403局部错误。
- 真实Playwright `real-chromium --no-deps --grep manager`：1/1 PASS (12.2s)，实际UI登录→permissions含UI read/MANAGED→实时目录→workforce report200及正rows/hash/count；无export、无eager org-tree。既有HR export用例尚未运行，交Step17/28，不与此PASS混同。
- scoped ESLint/typechecks/UI primitives PASS；完整PHPStan No errors；dirty Pint PASS；`git -c core.whitespace=cr-at-eol diff --check` PASS。UI/IAM独立review Spec PASS/Quality Approve。报告 `.scratch/admin-audit-step5-*-report.md` / `*-review.md`。

### Step 6 Completed — 2026-12-07

Modified:
- `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue`、`components/LeaveLedgerPanel.vue`、`components/LeaveBalancePanel.vue`；`frontend/src/shared/ui/pickers/EmployeePicker.vue`。
- `frontend/tests/unit/LeaveWorkspace.spec.ts`、`leaveWorkspaceTabs.spec.ts`、`objectPickers.spec.ts`；`frontend/tests/e2e/real/time-managed-subjects.spec.ts`。

Changes / Reason:
- 根据已有read/ledger管理anchor显示只读tab和显式subject；管理范围台账可空subject，余额/流水只读applied subject；保留原leave.read页面前置，不虚构ledger-only可用路径。draft仅查询/reset应用，搜索和picker加载期间不卸载、不禁用superseding query/reset，主/子响应与缓存拒绝过期subject/type/date。
- Ledger传现有API第三employment参数，Balance受控模式使用父查询subject且不造第二picker；独立模式先query应用，B空/错/clear不回退A。两登记入口统一UI create/onBehalf/已选subject。Picker缓存当前已授权选项，context变更取消debounce、递增sequence、清姓名缓存，未知/403保持未知。
- 初审发现两P2：旧SELF余额隐藏、旧SELF申请列表不可达；取得RED后仅在既有非管理分支恢复关联employment及可见requests，管理分支仍仅显式subject；复审通过。无新SELF授权/路由。
- 隔离Time owner服务为合成员工2/3建账户并各GRANT 1440/2880整数分钟；真实管理员API创建无employment只读账号，首次ORG_UNIT目录403为FAIL(见PA006)。使用新建COMPANY只读角色与规范全量绑定替换隔离账号，旧行保留；未修改People guard。尝试原角色capabilities PUT得到ACTION_OWNER_UNKNOWN/time.leave.ledger.read 422，未写入；使用既有规范role create→UI-only authorization→user bindings完成配置。此owner发布拒绝列后续门禁诊断，不绕过whitelist。

Verification:
- Picker RED10 failed/24 passed→34/34；页面RED5/7、panel RED4/15；type/date loading和subject reset补RED；ledger-only及两P2各先RED再GREEN。最终主进程3files/77tests PASS，无stderr。目标8文件ESLint及app/node no-emit typecheck PASS，UI primitives219files/0failures。
- 首次真实浏览器MANAGED PASS/ORG_UNIT无关联账号FAIL(目录403)，不覆盖历史失败；最终MANAGED主管+无employment COMPANY只读账号2/2 PASS(41.8s)：真实登录/permissions、scope请求、lazy picker、A/B查询前后3/6天余额和流水同subject、名称保留、clear零personal读、零写、MANAGED跨范围4拒绝。慢响应/空/错由真实组件单测验证，不冒充浏览器网络故障注入。
- 首次build未设置VITE_API_MODE，现有保护拒绝(exit1)；使用既有要求VITE_API_MODE=http重跑PASS，2350modules、16.25s。保留>1200KB chunk warning，不调整打包阈值。EOL与git -c core.whitespace=cr-at-eol diff --check PASS。Picker review批准；leave初审2P2修复后复审Spec PASS/Quality Approve。
- 详见忽略报告 `.scratch/admin-audit-step6-*-report.md`、`*-review.md`、`*-rereview.md`。全量gate和其他Time旧M09-M12跨模块场景尚未运行，交Step28。

### Step 7 Completed — 2026-12-07

Modified: frontend/src/stores/app.ts、frontend/src/layouts/AppShell.vue、frontend/tests/unit/shellMenu.spec.ts、keepAliveShell.spec.ts、ReportingWorkspace.spec.ts、frontend/tests/e2e/real/reporting.spec.ts。

Changes / Reason:
- 移除shell完整dashboard读取与无消费者dashboardCache；只按workflow.case.read复用loadMyTasks计个人PENDING条数、按engagement.notice.read用unread/page1/page_size1的total。allSettled与独立更新隔离单边失败。
- store唯一immediate watch触发源，移除mounted双入口；status、actor、principal/session authVersion、csrf session identity、有效capabilities变更清计数/sample与ack去重，并用generation/identity拒绝旧响应。导航badge文案和aria为“待我处理”。旧ack helper保留server total按唯一id递减，不把1行sample算成全量。
- DashboardPage、TaskController、接口及权限契约均未改。真实HTTP路径复用，未加入锁/通用cache。

Verification:
- 正确RED：shell两spec15 failed/19 passed；根进程独立复现同样结果（5.81s），具体为旧dashboard99对实际tasks2、无权限仍发dashboard、notice page_size100、单边错误/身份切换/ack total失败。实现后writer34/34，主进程三spec55/55 PASS（11.94s）；既有测试router缺少虚拟路由warning保留，不称无stderr。
- Reporting集成新增测试未取得有效RED：初次错误cwd collection失败，修正后代码已实现而GREEN；明确不计RED。主进程修复前真实网络独立见同一登录同时有日期和无日期完整dashboard请求。新增集成测试实际AppShell+DashboardPage证明每次query/reset一次带日期投影、shell轻量请求各一次。
- 真实主管UI登录、permissions200、tasks/notices/dashboard200与date draft/query/reset闭环1/1 PASS（10.5s），无mock/routefulfill/睡眠/早退。每次日期查询仅一条dashboard，无无日期请求，任务及公告始终各1。
- 目标六文件ESLint PASS；初次类型检查及build发现Notice参数Pick过窄TS2353，恢复完整Notice参数后HTTP模式build PASS（2350modules，13.14s），node noemit+scopedlint重跑PASS。保留既有>1200KB warning。git -c core.whitespace=cr-at-eol diff --check及原EOL校验PASS。
- 开发服务器watch atomic临时文件出现Windows EBUSY后退出；重启原HTTP隔离Vite5174成功，未改配置。静态review Spec PASS/Quality APPROVE，无开放P0–P3。报告在.scratch/admin-audit-step7-*-report.md与admin-audit-step7-review.md。全量gate仍交Step28。

### Step 8 Completed — 2026-12-07

Modified: frontend/src/api/http.ts、frontend/src/api/errors.ts、frontend/src/api/contracts.ts、frontend/src/views/LoginView.vue、frontend/tests/unit/LoginView.spec.ts、frontend/tests/unit/apiErrorFeedback.spec.ts。

Changes / Reason:
- Http adapter login与verifyTotp复用既有unwrap/translateHttpError语义，Axios/envelope 401/419/429/network都转成ApiError并保留body优先request_id；不重试写请求。成功AUTHENTICATED、MFA_REQUIRED union、csrf/session/loadIdentity与verifyTotp流程保持。
- 单一ApiErrorCode新增CSRF_FAILED→419→中文“会话安全校验失败，请刷新会话后重试。”；STATUS_ERROR_CODE补419。errorCopy增加login上下文，仅登录401映射“账号或密码错误”，其他仍通用，不泄露账号存在性，419不冒充401。
- LoginView提交入口增加submitting/totpSubmitting同步锁，防止Enter与form submit并发；保留空字段校验、连续提交、success/MFA路由与错误表单。

Verification:
- 正确RED：新增测试后2files 9 failed/32 passed。失败为419→INTERNAL、login raw Axios未translate、network raw，登录401显示会话过期、419无alert、三重并发提交(3 calls)；证明是目标缺口。
- 最小修复后同命令2files/41tests PASS，4.39s；无stderr。覆盖401/419/429/network、request_id、成功identity/csrf/session、MFA union、登录中文fallback、空字段与单请求锁。
- 目标6文件ESLint --max-warnings=0、vue-tsc app noemit、tsc node noemit、diff --check全部exit0。无依赖/API/路由/契约生成改动；全局401语义和MFA策略未变。报告事实追加于本记录。

### Step 9 Completed — 2026-12-07

Modified: backend/app/Modules/Engagement/Services/NoticeGovernanceService.php、backend/tests/Feature/Engagement/NoticeGovernanceTest.php。

Changes / Reason:
- 治理投影正文由preg_split('/\R/')改为preg_split('/\R/u')，与既有公告NoticeService一致；只修损坏源头，不添加JSON清洗器、不丢字节、不改摘要语义。
- 覆盖中文“公”、emoji、CRLF、CR、Unicode LS/PS，创建响应、治理版本历史、详情与幂等ledger回存均保持五行完整。CommandRunner自身事务内注入审计失败，验证notice业务行/idempotency reservation均回滚，同key可在恢复后成功重试，再重放返回同一资源、不得重复业务行。

Verification:
- 真实PHP证实无/u时CRLF后中文被字节拆坏；正确RED：NoticeGovernanceTest 1 failure(Malformed UTF-8 500)/1 error(audit injection)。最小修复与确定性注入后7tests/84assertions PASS(6.30s)。
- NoticeGovernance+NoticeRevisionIntegrity+NoticeDraftLifecycle 3files/17tests/151assertions PASS(9.14s)；Pint --test两文件PASS。ScopedTarget无API/权限/状态机改动；全量契约与PHPStan留Step28/final gate。

### Step 10 Completed — 2026-12-07

Modified: backend/app/Modules/Engagement/Services/NoticeMetadataPresenter.php（Add）、NoticeService.php、NoticeGovernanceService.php、EloquentNoticeWorkspaceDirectory.php、Providers/EngagementServiceProvider.php；backend/tests/Feature/Engagement/NoticeGovernanceTest.php、backend/tests/Feature/Dashboard/DashboardPanelsTest.php；frontend/src/modules/reporting/api.ts、components/noticeApi.ts、pages/NoticesPage.vue、components/NoticeDetailDrawer.vue、components/DashboardSections.vue；frontend/tests/unit/NoticeLifecycle.spec.ts、NoticeDetailTabs.spec.ts、dashboardSections.spec.ts、ReportingWorkspace.spec.ts、shellMenu.spec.ts；docs/openapi/openapi.yaml、frontend/src/generated/api.ts。

Changes / Reason:
- 单一NoticeMetadataPresenter统一作者、计划时间、实际发布时间：作者经现有IAM UserAudienceDirectory::displayName(created_by)，空白/失效显式“未知账号”；scheduledAt始终投影存储的计划/请求时间，publishedAt仅在PUBLISHED且计划时刻已到、RETRACTED有retract_at、ARCHIVED provenance为PUBLISHED/RETRACTED时投影，未发布/未知历史不造实际时间。
- NoticeService、治理列表/版本/归档/恢复和dashboard teaser复用同一投影；列表、版本、详情、dashboard teaser作者与时点一致。前端DTO补scheduledAt，列表/详情/版本明确“计划发布”标签，dashboard缺失作者显示“未知账号”而非“系统发布”。OpenAPI补可选scheduledAt并由现有生成器同步generated/api.ts。

Verification:
- 正确RED：新增后端元数据测试2项先因authorName null/scheduledAt缺失失败；测试推进后实现；后端公告+治理+草稿+版本+恢复+Dashboard 6files/31tests/341assertions PASS（14.23s）；Pint --dirty PASS。
- 前端NoticeLifecycle/NoticeDetailTabs/dashboardSections/ReportingWorkspace 4files/48tests PASS（8.87s；既有RouterLink stub warning保留）。初版前端断言误把固定表头“发布时间”当单元格而失败，收窄到公告行后GREEN；该UI测试在业务实现已存在后编写，不宣称独立RED。
- vue-tsc app与tsc node noemit PASS；openapi-lint 348paths/447ops/3.1.0 PASS；openapi:check发现并把仅Notice publishedAt描述+scheduledAt的生成diff写入frontend/src/generated/api.ts，重跑current PASS；HTTP build PASS，保留既有>1200KB warning。计划时间替代方案是新增字段而非改动历史publish_at存量。
- 全量OpenAPI validate/backend phpstan/arch/capability及全gate留Step28。

### Step 11 Completed — 2026-12-07

Modified: backend/app/Modules/Time/Http/Controllers/LeaveController.php、backend/app/Modules/Time/Services/LeaveRequestService.php、backend/tests/Feature/Time/Http/TimeEndpointsTest.php；frontend/tests/unit/LeaveWorkspace.spec.ts。

Changes / Reason:
- balancePayload仅available展示转换去除abs，保留服务端负号；canonical availableMinutes/balanceMinutes及LeaveEquation、granted/consumed/reserved magnitude未改。
- 删除submit事务外ensureAccount；事务内只解析一次postedOn，并以min(fromDate,postedOn)调既有ensureAccount，再以同一postedOn写RESERVE。未来开始日的新账户今日可见；失败提交由同一事务回滚账户/ledger，不自动修旧异常账户或改期初导入默认日期。
- 未移动RESERVE/RELEASE/CONSUME、不取消opened_on过滤、不在GET修数据。

Verification:
- 正确RED：负available返回2而非-2；未来请求因事务外未来开户/今日as-of不可见。初次未来用例因缺少期初额度先被余额规则拒绝，调整夹具后目标用例3/3 PASS（18 assertions）；错误失败状态按既有余额规则改为409并断言零账户/零ledger副作用。
- Time回归：LeaveLedgerBalance/LeavePolicyOnBehalf/LeaveWorkflowEffect/HttpTimeEndpoints/LeaveConcurrency/LeaveRevokeFreeze 6files/48tests/324assertions PASS（23.96s）；最终4 files/41tests/279assertions PASS，Pint --dirty PASS。
- 前端LeaveWorkspace 29/29 PASS含新增负余额显示；scoped ESLint、vue-tsc app noemit PASS；HTTP build PASS（2350 modules，10.98s；既有>1200KB warning保留）。PayrollInput/关账冻结/撤回/重复source均由上述回归覆盖；全量Payroll/full gate留Step28。

### Step 12 Completed — 2026-12-07

Modified: backend/app/Modules/IAM/Services/RoleValidityLimitService.php（Add）、AdminProtectionGuard.php、Http/Controllers/UserAdminController.php、RoleAdminController.php；backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php；frontend/src/modules/platform/components/UserRoleDrawer.vue、RoleMembersDrawer.vue；frontend/tests/unit/v27UserRoleBindings.spec.ts、v27RoleMembersDrawer.spec.ts；docs/openapi/openapi.yaml、frontend/src/generated/api.ts。

Changes / Reason:
- AdminProtectionGuard新增只读coverageFor，逐holder检查capability/wildcard、field profile、起始日、anchor coverage、exclusive end，并返回该grant允许的最大end；写校验assertGrantWithinActorCeiling改为调用同一方法，不再复制规则。targetFrom可空，保持旧调用方“开放窗口”语义；当targetTo=null但targetFrom存在时，表示从头开放，有限holder max_valid_to仍被返回。
- RoleValidityLimitService按角色permission grant逐项调用同一guard coverage，取最大end交集、角色expires_at上限；SUPER_ADMIN仍走既有superadmin判断。返回{role_code,valid_from,max_valid_to,unbounded_allowed,assignable,reason}。两个现有GET加可选valid_from，用actor和role/start返validity_limits；无新增route/action/evaluator。
- UserRoleDrawer严格DTO接受validity_limits，新增角色默认valid_to取max_valid_to；开始日变更重读；不可授予limit阻断。RoleMembersDrawer同样解析limits，添加表单默认max_valid_to，开始日变更重读，显示limit原因并禁用添加。写仍走既有PUT/命令和最终服务端重验，前端不可授权。

Verification:
- 后端正确RED后GREEN：V27UserRoleBindingApiTest新增有限窗口/无限holder/不可授予anchor/role expiry等断言。目标与回归V27UserRoleBindingApiTest+BindingValidityHttpTest+V27AdminProtectionTest共58tests/393assertions PASS（26.75s）。新增读后撤权/缩期限仍403且零user_roles，证明limits非授权来源。
- 初版共享重构对targetFrom null调用TypeError，已恢复旧开放窗口兼容；open-ended target与有限holder的max_valid_to组合已由测试修正并验证。前端两drawer 18tests PASS（11.00s）；初版todayUtc声明顺序与重复const、member重复limit声明已修复。
- Pint --dirty PASS；前端scoped ESLint、vue-tsc app noemit PASS；HTTP build PASS（2350modules，13.92s，保留既有chunk warning）。OpenAPI补RoleValidityLimit、两处validity_limits、GET可选valid_from；openapi-lint 348paths/447ops PASS，generate后openapi:check current。全量OpenAPI validate/full gate仍交Step28。

### Step 13 Completed — 2026-12-07

Modified: scripts/demo-bootstrap.mjs、backend/app/Modules/IAM/Console/Commands/SeedDemoCommand.php、backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php、backend/tests/Feature/Install/InstallAndDemoGuardTest.php、frontend/src/modules/platform/components/UserRoleDrawer.vue、frontend/tests/unit/v27UserRoleBindings.spec.ts。

Changes / Reason:
- bootstrap顺序改为migrate:fresh→iam:sync-capabilities→iam:seed-role-presets→demo:seed，保证演示身份绑定前角色预设存在；不恢复EMPLOYEE/account-only页面或业务SELF。
- iam:seed-demo逐角色检查ACTIVE Role存在；缺失时warn并跳过user_roles及authority写入，不再制造悬空绑定。已有显式角色仍按既有逻辑幂等创建。
- 悬空绑定经规范PUT推进auth_version并revokeAllForUser：旧session失效，当前generation无该authority，旧user_roles历史行保留；未SQL删除历史。前端历史行明确标注角色缺失/停用及历史授权版本，合法DTO/严格白名单保持。

Verification:
- 正确RED：悬空规范PUT测试初始失败（expectation调整按保留历史语义后）；bootstrap静态测试缺iam:seed-role-presets失败；iam:seed-demo未预设角色仍写7条user_roles失败。
- 修复后Step13目标2/2 PASS（17 assertions）；新增seed-demo no-danger regression 1/1 PASS（3 assertions）；目标+回归V27UserRoleBindingApiTest、BindRoleCommandTest、InstallWorkflowTemplatesTest、InstallAndDemoGuardTest共58/58 PASS（765 assertions）；Pint --dirty PASS。
- 前端drawer目标19/19 PASS；scoped ESLint、vue-tsc app noemit PASS；HTTP build PASS（2350modules，13.08s，保留既有chunk warning）；git -c core.whitespace=cr-at-eol diff --check PASS。RoleMembersDrawer原文CRLF已恢复，diff仅真实54行。
- 全量安装/演示真实MySQL流程未在本Step重跑，未称PASS；全量gate留Step28。报告事实为本记录及目标测试输出。

### Step 14 Completed — 2026-12-07

Modified: backend/routes/api.php、backend/tests/Contract/AuthenticatedUnsafeRouteProtectionTest.php（Add）、backend/tests/Feature/Authorization/CsrfTest.php、docs/openapi/openapi.yaml、frontend/src/generated/api.ts。

Changes / Reason:
- 现有auth.session组/前缀后统一追加csrf.header，顺序保持auth.session→csrf.header→capability→MFA→domain handler；登录、MFA challenge、health/meta保持公开，不global包裹，不扩大allowlist。
- 新增递归契约测试：对全部v1 unsafe method核对csrf在session auth之后、公开unsafe不裹会话CSRF；另核对每会话unsafe OpenAPI operation必有419引用。实际RED列出113条路由与236个operation缺失（含既有443/447基线差异，以运行输出为准）。
- OpenAPI对实际缺少419的unsafe operation补CsrfFailed；保留全局sessionCookie+csrfHeader安全声明，不机械重复参数。generate/api.ts、openapi:check、openapi-lint通过。
- CsrfTest新增真实业务写负例：缺失token访问engagement notification read返回419 CSRF_FAILED，通知总数和read_at数均不变，证明middleware先于owner写且失败零副作用。既有missing/wrong token和GET豁免保留。

Verification:
- 正确RED：AuthenticatedUnsafeRouteProtectionTest初始失败，具体列出113条missing csrf.header；补中间件后GREEN。
- Step14目标：CsrfTest+IamRouteMatrixTest+ErrorCodeContractTest+AuthenticatedUnsafeRouteProtectionTest共11/11 PASS，224 assertions；补副作用用例后CsrfTest单跑4/4 PASS，22 assertions。
- 广域回归tests/Feature/Authorization全组+V27UserRoleBindingApiTest+TimeEndpointsTest+NoticeGovernanceTest共268/268 PASS，2990 assertions（1m45s）；未测真实CSRF cookie浏览器闭环，留Step28。
- OpenAPI契约OpenApiContractTest+UnsafeProtection共8/8 PASS，66 assertions；openapi-lint 348paths/447ops PASS，openapi:generate/check current。Pint --dirty PASS；git diff --check PASS（cr-at-eol）。
- 未声称全量gate/MySQL/browser PASS；结论仅基于上述执行输出。

### Step 15 Completed — 2026-12-07

Modified: backend/app/Modules/Platform/Http/Middleware/IdempotentCommand.php、Platform/Services/IdempotencyService.php、Platform/Contracts/IdempotentResult.php、backend/routes/api.php；backend/tests/Feature/Platform/IdempotentCommandHttpTest.php（Add）、backend/tests/Contract/IdempotentRouteOrderingTest.php（Add）；docs/openapi/openapi.yaml、frontend/src/generated/api.ts。

Changes / Reason:
- 49条已有IdempotentCommand路由重排为session→CSRF→capability/MFA→ledger，领域handler仍在ledger operation内；新增契约测试递归检查所有ledger路由顺序，防止ledger成为授权oracle。
- middleware对受保护命令强制Idempotency-Key：缺失/空白/超128为422 IDEMPOTENCY_KEY_REQUIRED，且不执行operation、不写ledger。
- ledger仅缓存2xx JSON；错误/non-JSON直通且reservation释放，不伪造成功或空body重放。相同key+payload重放HTTP200+Idempotency-Replayed，首次保留原状态；不同payload为409。IdempotencyService以DB事务包住operation与COMPLETED写入，异常回滚后事务外释放reservation，避免业务回滚但ledger残留。
- OpenAPI把createPerson/createEmployment/createOrgUnit实际必填的key改为IdempotencyKeyRequired，并统一说明missing/blank=422、replay=200、changed payload=409；未改变token/preview/binary/退役路径语义，未给202操作全面套middleware。

Verification:
- 正确RED：IdempotentCommandHttpTest初始无key返回201并写Person；422响应被缓存为ledger；non-JSON得到403（测试seam问题后移除过度gate）且空成功可重放。IdempotencyServiceTest失败reservation初始残留。
- Step15目标+契约：IdempotentCommandHttpTest+People/IdempotencyHttpTest+Unit/IdempotencyServiceTest+CommandRunnerTest+IdempotentRouteOrderingTest+AuthenticatedUnsafeRouteProtectionTest+OpenApiContractTest共27/27 PASS，144 assertions；Pint --dirty PASS。
- 受影响业务回归People Idempotency、Imports全组、Time HTTP、PayrollCommandTest共239/239 PASS，1835 assertions（1m09s）；未重跑全量gate，未称PASS。
- openapi-lint 348paths/447ops PASS；openapi:generate/check current；vue-tsc app noemit PASS；git diff --check（cr-at-eol）PASS。路由diff 166行，来源49条middleware顺序调整。
- 未进行真实并发同key多进程测试和真实binary/download闭环，作NOT RUN留Step28；本Step结论仅覆盖已执行测试。

### Step 16 Completed — 2026-12-07

Modified: backend/app/Modules/IAM/Services/BreakGlassService.php、IAM/Http/Controllers/BreakGlassController.php、Workflow/Services/DelegationService.php、Workflow/Http/Controllers/DelegationController.php、Time/Services/AttendanceCorrectionService.php、Time/Http/Controllers/AttendanceController.php、Platform/Imports/Services/ImportJobService.php、Platform/Http/Middleware/IdempotentCommand.php、backend/routes/api.php、tests/TestCase.php、tests/Support/PeopleTestCase.php；对应BreakGlass/Delegation/AttendanceCorrection/TimeEndpoints/ImportPlatform/People/Platform测试；docs/openapi/openapi.yaml、frontend/src/generated/api.ts、frontend/src/shared/ui/ImportWizard.vue、frontend/tests/unit/importWizard.spec.ts。

Changes / Reason:
- break-glass activate、delegation create、attendance correction request改为owner服务内接既有IdempotencyRunner；同key同payload返回200原body，不新增grant/delegation/case/correction，不重复audit/outbox。correction pending检查移入幂等闭包；HTTP入口传key，direct service/import无key保持兼容。
- 通用IdempotentCommand把route template作为scope、route参数归一化后纳入payload，同key跨employment target返回409；修正People/Organization路由capability→ledger顺序。
- Import commit/retry以条件UPDATE READY/PARTIAL→RUNNING进行CAS claim，失败返回409；domain handler commit与row SUCCEEDED marker同DB事务。ImportWizard按阶段保存意图key：网络失败重试复用，文件/模式/job/preview变化换key；成功完成清key。
- OpenAPI为break-glass/delegation/correction补IdempotencyKeyRequired与replay/409说明，修正delegation请求字段为proxy_user_id/valid_from/valid_to。测试基类仅PeopleTestCase启用自动业务key，缺key契约测试显式opt-out；未放宽生产middleware。

Verification:
- 正确RED：break-glass/delegation重复intent分别201新增；correction第二次409 CORRECTION_ALREADY_PENDING；Import RUNNING可被二次claim；ImportWizard commit失败重试换key。修复后均GREEN。
- Step16目标194/194 PASS，1420 assertions（BreakGlass、Delegation、AttendanceCorrection、TimeEndpoints、People全组、ImportPlatform、PlatformIdempotent、路由契约）；Pint --dirty PASS。
- Import全组217/217 PASS，1721 assertions；People155/155 PASS，1132 assertions；Organization80/80 PASS，1699 assertions；此前affected broad Time/Payroll/Workflow/Imports 737用例中4个兼容问题已修复，34/34邻域复跑PASS。
- 前端ImportWizard18/18 PASS；vue-tsc app noemit、ESLint、HTTP build（2350modules，11.21s）PASS；OpenAPI lint 348paths/447ops、generate/check current。git diff --check PASS。
- 未执行真实多进程并发/真实私有文件存储/MySQL闭环，作NOT RUN交Step28；未称全量gate PASS。

### Step 18 Implementation Verified — 2026-12-07（真实MySQL/并发验收待执行）

Modified: backend/app/Modules/Reporting/Services/ProjectionBuilder.php、People/Services/DepartmentStaffingService.php、PositionOccupancyService.php、AssignmentDirectoryService.php、EloquentWorkforceReportingDirectory.php；backend/database/migrations/2026_12_07_141001_add_metric_to_reporting_projection_identity.php（Add，实际生成时间戳）；backend/tests/Feature/Reporting/ProjectionIdentityTest.php（Add）、Dashboard/DashboardPanelsTest.php、Reporting/ExportScopeTest.php、Reporting/ReportingTestCase.php、Organization/PositionStaffProjectionTest.php。

Changes / Reason:
- Projection identity由(source_projection,business_date,entity_type,entity_id)扩为含metric_code；store()同步以metric为identity，使同员工同日headcount与probation并存。迁移按Schema::getIndexes()识别tenant-drop后实际legacy unique名再替换，兼容SQLite/MySQL，不修改旧migration。
- People owner查询排除archived_at：workforce rows、assignment incumbents、department activeHeadcount/members、position occupancy一致按当前非归档口径；保留有效非ACTIVE状态、多组织任职与as-of assignment，不结束assignment、不改全局PeopleDirectory。
- ProjectionBuilder写workforce SOURCE_SYNC marker（source_hash为workforce contract rows稳定fingerprint）；ensure()比较已存marker hash，变化即复用既有事务rebuild，archive/restore无需手调rebuild。未改Payroll snapshots/earning-period数据。

Verification:
- 正确RED：同员工PROBATION时projection仅存probation、headcount被唯一键覆盖；归档后position staff仍1、workforce headcount仍4；ensure不因archive重建。修复后ProjectionIdentityTest 3/3（14 assertions）、PositionStaffProjectionTest相关10/10（53 assertions）。
- 迁移初版按硬编码旧index名在SQLite失败，实查发现tenant-drop后名称不同；改为按列识别后SQLite通过。未执行MySQL8.4隔离迁移（NOT RUN，交Step28真实MySQL矩阵）。
- 最终Reporting+Dashboard+People+Organization全组286/286 PASS，3784 assertions（1m52s）；Pint --dirty、git diff --check PASS。
- Dashboard/Export手写projection fixture已写匹配workforce marker，避免ensure rebuild清空测试数据；未改生产业务算法或Payroll历史。

### Step 18 Follow-up Verification — 2026-12-07

Modified（补充）: Reporting/Services/DashboardService.php、MetricQueryBuilder.php、ProjectionBuilder.php；People/Contracts/WorkforceReportingDirectory.php、People/Services/DepartmentStaffingService.php、PositionOccupancyService.php、AssignmentDirectoryService.php；Reporting/ProjectionIdentityTest.php、People/EmployeeCrudTest.php、Organization/DepartmentIntegrationContractTest.php。

Changes / Reason:
- 前一记录的marker source_hash口径不准确：store仍hash完整payload；freshness比较marker attributes_json.fingerprint，同批rows稳定比较，单dashboard只扫一次源。
- 当前任职要求非归档且employment/assignment在as-of有效，按employment去重，LEAVE/SUSPENDED与多组织各自staffing保留；归档/恢复不结束assignment、不改PayrollInputSnapshot。
- 独立审查发现shared occupants过滤误隐藏历史借调，已RED→GREEN修正，仅当前positionIncumbents排归档。

Verification:
- 新RED：源未变化重建row id、dashboard rows调用24次、失效employment计入staffing、archive后secondment历史归零；均按原因修复。
- ProjectionIdentity5/5 PASS(21 assertions)；统计/快照/任职14/14 PASS(107 assertions)；Reporting+Dashboard+People+Organization290/290 PASS(3831 assertions，2m01s)。
- 历史mapper修正后People+Organization+Lifecycle290/290 PASS(3369 assertions，1m32s)。独立审查`.scratch/admin-audit-tasks/step-18-review.md`一项Important已解决、无Critical。
- MySQL8.4迁移/真实并发重建NOT RUN，顺序dashboard请求不算并发证据；留Step28。Pint最终统一复跑。

### Step 19 Frontend / Contract Progress — 2026-12-07（未完成）

- 面板本地轮询持久job，中文状态/原因、手动刷新、卸载与陈旧响应代次保护；不确定提交/retry复用intent key，新月份换key；retry按page action gate，身份/未来/当日边界不可恢复原因不显示重试。
- API严格五状态与nullable processable range；OpenAPI GET/retry/POST必需key、action208同步。route移除重复Platform ledger，由Time owner wrapper唯一处理写幂等。
- 新前端5/5 RED→GREEN；eslint零warning、vue-tsc -b、OpenAPI350paths/449ops、actions208 PASS，API类型已生成。真实异步queue、完整Time回归/下游待补；未标Step19完成。

- 后续主体回归：panel prop读取已应用employee，深链初始化同步filterForm/appliedFilters；RED实证漏传employee→null，修复后前端3文件20/20 PASS；轮询仅首次COMPLETED触发父级refresh，查询中禁retry。API生成/check PASS；HTTP build2350modules PASS(11.54s，既有chunk提示保留)。
- Contract14/14 PASS(4766 assertions)；CSRF7/7 PASS(31 assertions)。PHPStan整体验证FAIL51，部分为编辑中Time类型、既有步骤注释与路由middleware参数类型；正在分类修复，不冒充静态检查PASS。
- 真实环境准备：exact scratch DB身份确认；两条新migration已forward应用，health ready；当前database queue为空，父检出Docker栈独立且未访问。实际HTTP→worker/下游验收执行中，未标PASS。

### Step 20 Implementation Verified — 2026-12-08

Modified：People CreateEmployeeRequest/EmployeeController，LifecycleController/LifecycleService/LifecycleValidator/OnboardingEffectHandler；EmployeeCreateDrawer/employees.api/MovementFormDrawer；3后端目标测试、新employeeOnboardingManager/MovementWorkspace/responsefixture；OpenAPI两个入口manager字段与canonical requestBody/generated API。无新增owner目录Contract或业务事实表。

Changes / Reason：canonical manager_employment_id两个入口贯通，Lifecycle按assignment_valid_from或hire_date解析primaryAssignmentId并冻结exact manager_assignment_id到Case/intent，null不默认actor，无IAM创建。legacy-only保留日期合法性，双字段含显式null冲突422；生效前复验frozenid，失效不重选；canonical再查既有assignments快照exactid/primary/date，降任职阻断且零People写。两个UI用compact lazy write EmployeePicker、asOf随生效日、nullable与字段错误映射，transfer旧assignmentID语义保留。

Verification：后端初始8test7FAIL（字段丢失/冲突/无效日期/冻结失效）正确RED；修后7文件34/34 PASS339assertions；新增canonical降任职RED APPLIEDvsFAILED后最终3目标30/30 PASS300assertions，Pint9files PASS。前端新增7+6RED后相关92/92 PASS；根代理新主管/Movement/响应fixture31/31 PASS、ESLint/vue-tsc-b PASS。OpenAPI350paths449ops lint、生成/check、schema/route13/13 PASS144assertions。独立有限审查`.scratch/admin-audit-tasks/step-20-review.md`未发现Critical/Important；真实浏览器employeecreate→approval→People/manager downstream留Step28/Step21，NOT RUN不报PASS。

### Step 17 Implementation Verified — 2026-12-08

Modified：Reporting ExportService/ReportService/MetricQueryBuilder/ExportJobRunner/ExportPrincipal/QueueExportDispatcher/provider/controller，Platform PrivateFileStore Contract metadata文档与LocalPrivateFileStore owner实现、config/queue.php及worker job timeout；ReportScope/Reauthorization/Worker tests等既有Step17目标。

Changes / Reason：canonical definition_code与所有旧alias两两冲突422；ReportService以report.read行范围查询，dashboard默认不变，export独立字段cap；create/worker/download共享fingerprint覆盖actualgrants/fields/liveauthVersion。worker行锁claim+150s租约/token fencing，timeout120<retry_after180，afterCommit失败持久FAILED，稳定owner source key与store/attach同事务，重投不重复产物。PA009支持物理写后DB回滚重放复用key，未新增schema/state。独立审查唯一Important是历史as-of掩盖当前授权自然到期，PA011加入当前UTC同Authorizer capability/field检查与双contextgrant fingerprint，未改数据as-of范围；初步身份漏检疑点经Authorizer.assertLiveSubject调用链核实撤回。

Verification：scope RED4vs2、alias202vs422、moneylabelvs200000均GREEN；最终Reporting78/78 PASS1063assertions（含worker current-export/current-report expiry/unchanged-nextday3/3，16assertions）；worker前一版18/18 PASS99assertions，包含field漂移/lease/dispatch/crashkey。Platform+Reporting前序121/121 PASS1407assertions；全PHPStan0、Pint/diffcheck PASS。真实HTTP202→独立有限database worker→COMPLETED4rows→download200 CSV337bytes，重投file id1不变；当前授权期外历史请求403未扩大有效期。最后current field expiry直调preflight窄验4/4 PASS21assertions；根代理新增历史download current-report/current-P2-field自然到期两条HTTP负例2/2 PASS10assertions，download_count均0，P1 export gate仍有效场景由shared preflight拒绝。末次两个测试未改生产源；Redis/MySQL并发与最终浏览器矩阵留Step28。

### Step 19 Implementation Verified — 2026-12-08

Modified：Time migration/model/job/dispatch Contract与queue dispatcher/Principal/RecalculationService/provider/controller/routes；前端api/ClosingPanel/WorkspacePage及panel/workspace tests；OpenAPI/generated/action artifacts；Time AttendanceRecalculationTest/TimeFactVersionTest、两个旧局部身份夹具、真实认证route test和manifest；真实time-managed-subjects spec资产。实际文件跟踪最终按diff核对。

Changes / Reason：Time持久五状态任务，afterCommit真实队列，100unit有界游标、token/lease、逐unit live身份/权限/scope/freeze、事实与游标同事务，当前/未来月null range持久BLOCKED，GET与显式retry恢复。QUEUED300s未确认可观察失败；旧authVersion不能刷新。UI保存不确定请求key、显式主体、轮询竞态与手动刷新、权限门控retry。独立审查发现retry先改身份失败可污染COMPLETED/RUNNING，新增RED后先检查FAILED/BLOCKED并约束token-null更新，保留终态/计数；无新schema。

Verification：根代理最终22/22 PASS207assertions（含两终态保护，先RED后GREEN）；此前完整Time232/232 PASS1641assertions，两处旧局部身份夹具25/25 PASS155assertions；真实session/CSRF3/3 PASS24assertions；合同/矩阵16/16 PASS4731assertions；前端21/21 PASS，ESLint/vue-tsc-b/Pint/scopedPHPStan PASS。真实HTTP120unit→外部有限database worker→COMPLETED120/0→独立close201 CLOSEDv1→Payroll21factrows/sourcehash PASS。自动化真实spec仅新增/type/lint，NOT RUN；Redis/MySQL并发留Step28。审查`.scratch/admin-audit-tasks/step-19-final-disposition.md`唯一终态缺陷已按上述修复；其余无新增Important。

### Step 17–19 Real Acceptance — 2026-12-08

- exact scratch SQLite由环境事实确认，HTTP backend :8000/frontend :5174；database queue独立有限worker，父检出Docker/MySQL/Redis未触碰。
- Step19：HTTP POST历史11月QUEUED120单元→真实worker两投递DONE→GET COMPLETED120/0→attendance employment1 30rows→HTTP独立close201 CLOSED v1→PayrollInputDirectory closedFact21rows、scheduled10080、source hash；未自动close/reopen。证据`.scratch/admin-audit-step17-19-environment-check.md`及worker log。
- Step17：asOf2026-12-08 POST202 QUEUED→真实worker timeout130 DONE→history COMPLETED4rows→同actor/token下载200 CSV337bytes；owner dispatcher重投+独立worker后file_object_id1不变。历史11月asOf早于12月7日授权返回403，未扩大有效期。
- 新retry动作通过GET/PUT system/pages/attendance/permissions按编译候选正式选择，保留原9项，最终208action、retry ACTIVE，无raw IAM写/role重设。
- 完整Time232/232 PASS1641assertions；局部旧夹具25/25 PASS155assertions；新session/CSRF3/3 PASS24assertions；manifest+资源16/16 PASS4731assertions；前端21/21 PASS，ESLint/vue-tsc-b/API生成check/OpenAPI350paths449ops/actions208/Pint PASS。独立审查最后Time retry终态写保护收敛中；Step17 current-grant expiry补回归中。
- 版本化真实Step19 spec已新增，必须开放历史月且显式员工/新job/close fact；已有closed分支不得当成功。新spec自动运行NOT RUN；上述手工真实HTTP/worker证据单独保留，Redis/MySQL并发留Step28。

完成一步后追加以下格式，内容必须是实际事实：

```markdown
### Step N Completed — YYYY-MM-DD

Modified:
- 精确实际文件路径（同时已登记第4节）

Changes:
- 实际实现及接口/行为变化

Reason:
- 对应缺陷和当前Step目标

Verification:
- 命令、环境/版本、实际收集测试数、结果与证据路径
- 未执行/受阻项目及原因
- 仍存风险或已获批PA编号
```

## 8. Implementation Result（Coding完成后填写）

当前未进入Coding，不生成实施完成报告。完成或因条件受阻交付时使用以下结构并只填写事实：

1. `# Implementation Result`。
2. `## Changed Files`：从第4节生成File/Change表，区别Add/Modify/Delete。
3. `## Completed Steps`：只列实际完成Step和获批Adjustment；未完成单列状态。
4. `## Verification Result`：实际Test/Build/Lint/Typecheck/contract/integration命令与结果，不能继承历史PASS。
5. `## Remaining Risks`：数据修复、未运行场景、环境、并发/外部provider限制等真实剩余项。
6. `## Final Summary`：完成内容、范围外内容、与原Mini Plan/本计划的一致性及调整。

## 9. Approval Checkpoint

**Implementation Plan approved and execution started.**

**Plan file:** `docs/superpowers/plans/2026-12-07-admin-audit-24-defects-implementation-plan.md`

**Approval:** User confirmed continuation on 2026-12-07. Missing `testing-best-practices` is replaced by the loaded TDD/systematic-debugging skills and repository PHPUnit rules; no implementation scope is expanded by this substitution.

**Execution:** Steps 1–16 completed; Steps 17–19 implementation verified; Step 20 implementation verified; Step 21 in progress; Steps 22–28 not implemented. Real MySQL/concurrency and final acceptance pending. Final full gates, real MySQL and browser/worker acceptance remain pending. Do not commit, deploy or modify unknown/shared production data. Evidence-grounded adjustments are authorized after being recorded and checked against repository principles; isolated synthetic test data may be reset.

### Step 21 Implementation Verified — 2026-12-08

Modified：People经理目录列表与Shared Contract、Workflow候选列表Contract与全部Default/Fake/四匿名实现、IAM候选过滤、CaseService唯一派发、登记8类经理节点、AssignedCaseAuthority候选同一声明匹配、WorkflowDecisionGuard/DecisionService/CaseQueryService/CaseController、Payroll请求者prepared_by、Workflow详情代理入口；相应真实独立身份/负例/契约/UI及OpenAPI生成同步。PA012–019为精确扩展范围。

Reason：People只返回业务日期有效primary经理assignment全部有效links；IAM用live enabled/currentauth/currentUTC与真实CASE允许或登记dynamic候选过滤，requester排除，0未解决/1派发/多明确AMBIGUOUS。实际/代理代表requester均不可APPROVE；REJECT不变。读flags复用同guard、当前node、acting grant、eligibility与CASE授权，pending事实不改。Payroll requester为prepared_by而actualapprover保持认证actor，无豁免。

Verification：People多link/日期4条RED后GREEN；guard直接/代理actual/代理represented/override零写入RED后GREEN；Payroll合法独立角色及缺事实5/5 PASS32；额外资格失效读写1/1 PASS10。独立审查唯一Important为candidateIds把dynamic read与fixed decide跨行相交，实际RED expected[]actual[2]，同一whereHas形状修正后混合/动态2/2 PASS9；候选/登记/People/IAM/Shared43/43 PASS187。最终Feature+Unit Workflow137/137 PASS851（32.718s）；Lifecycle+Time+People+Payroll调用链105/105 PASS853（37.984s）。前端Workflow14/14、ESLint/vue-tsc-b PASS；OpenAPI350paths449ops lint/生成已验。两批scoped PHPStan均0errors，Pint/diffcheck PASS；Import两个匿名实现+OpenAPI32/32 PASS314，449operations success/error/capability违规均0；arch:test906files/7既有nonblockingwarn PASS，capability:audit PASS（47既有negative manifest warning保留）。独立审查`.scratch/admin-audit-tasks/step-21-review.md`无开放Critical/Important。全量gate/实际经理派发闭环并非上述mock替代，真实环境正在执行，最终Step28记录。

### Step 22 Implementation Verified — 2026-12-08

Modified：EmployeeDocumentController/DocumentService、SettingsFileTab、两个People授权/幂等测试与两个前端单测、两个现有真实E2E文件。无新route/Platform policy/Contract，无数据迁移。

Reason：选人初始null/filter、命名employee-detail+id+tab=files，独立page/UI/employee/document四gate及明确反馈；index/store/sign/content/delete将当前People owning employment范围与read/实际cap通过既有Authorizer相交，签名不代授权。硬删除后仅凭同actor/key/payload存储owner证据重新授权，内部owner字段不暴露，无证据fail closed。上传先在命令外暂存、既有open绑定，失败及重放清理未使用暂存，保持owner CommandRunner/版本写。

Verification：初始对象scope及重放25/113共15FAIL后GREEN25/153；根代理/审查追加发现跨公司午夜授权误用业务日，实际UTC边界404vs200 RED1/2；外层ledger UPDATE失败后磁盘孤儿RED1/5（DB回滚rows0但private bytes残留）。两项修正后最终27/27 PASS160（13.433s），scopedPHPStan4files0errors/Pint/diffcheck PASS。前端初始7RED后两文件30/30PASS，五文件ESLint maxwarnings0 PASS。真实E2E不再条件绕过，settings显式展开lookup/选择/新href/documents200，employee-records保留8legacy404；collection5/5 PASS含authsetup，实际浏览器NOT RUN。全量vue-tsc最后被已准备Step27 timezone.spec引用尚未实施helper阻断，未将其报为本Step或最终PASS；Step27实现后统一重验。独立审查`.scratch/admin-audit-tasks/step-22-review.md`外层事务唯一Important按上述修正，已source复核并关闭；根代理追加成功上传重放原identity+documents/file_objects/disk均唯一用例，最终28/28 PASS170（13.765s），Pint/diffcheck PASS。真实上传/下载/删除闭环与完整gate仍交Step28。

### Step 20–21 Real Minimal Closed Loop — 2026-12-08

Evidence：`.scratch/admin-audit-step20-21-real-check.md`59lines。隔离SQLite realpath预验，使用canonical IAM users/role publication/binding，没有DB权限写/shortcut。早期UTC Dec7与公司日期Dec8跨日绑定区间问题如实保留；最终合成普通requester6/HR7连续Dec7-Jan5显式范围，仅所需page/action。

Step20：实际People UI选manageremp1 POST onboard202→case1；Movement UI选manageremp1 POST201→case2；普通独立HR7的真实tasks2/4分别批准200 APPROVED/APPLIED，effects1/2 attempts1。DB只读emp5/6 assignments7/8均manager_assignment_id1，自Dec7有效；新员工IAM link零，用户数保持7。Step21：HR7 canonical POST cases201 travel.request template3/newemployee5→case3，manager2 tasks/my200唯一task5并approve200 APPROVED/APPLIED noop effect3；manager当前People范围包含新employees5/6。requester7直接approve返回403 CAPABILITY_DENIED/CASE，这条是scope负例，不伪报409对象SoD；实际409/proxy/disabled矩阵浏览器NOT RUN，自动目标单列保留。真实最低闭环不能替最终MySQL/Redis并发与完整门禁。

### Step 23 Implementation Verified — 2026-12-08

Modified：PayrollRunSodPolicy/PayrollRunSodRules/provider、ApprovalService委托、PayrollRunController传四facts、IAMObjectAllowedActionResolver仅三动作同规则、PA020生产成员approve/publish职责、PA021ActionBar三个动作消费及相应4backend/1frontend测试。

Reason：执行与按钮复用Payroll owner纯对象规则；cap/anchor/state独立且先检查，完整int|null四facts缺失/非法failclosed仅review/approve/publish。保留lock/status/Step21prepared_by requester/actualactor及publish earlyreturn。真实成员目录只按既有ADR修approve APPPROVER/legacyapproved_by及publish PUBLISHER/legacypublished_by，其他能力未发明新矩阵；显式职责不豁免四facts对象SoD。

Verification：错误检出代理证据不替代本分支；Root实际worktree转入test后明确Http flags3+member2行为RED，其余missing新class/headers/setuperrors单列不冒充领域RED。限定patch迁入后补当前必需key与独立完整facts夹具，最终正确worktree5targets70/70 PASS275（18.248s）；含12冲突/12缺facts、HTTP投影、6直接409及6table/audit不变、独立actor/orthogonal、显式成员正例+重叠SoD、published重放及Workflow requester adapter。前端三职责隐藏+baseline4/4 PASS，另4项Step24故意未运行/仍RED；ESLint PASS。scopedPHPStan11files0errors、Pint PASS、arch:test908files边界PASS/7既有warnings。审查初步无Important/Critical，最终记录待收。Step25两测试已转正确worktree并实际3tests3assertions3errors，均CLOSED immutablerun guard为预期RED，尚未实施或宣称GREEN。


### Step 24–28 Module Verification — 2026-12-08

Modified：Payroll ActionBar/Detail/API 与目标单测；Payroll SoD Contract/Rules、ExportService/ReceiptReconciliation、PayrollExportArtifact 与 migration、RetentionClass、ModuleBoundaryScanner；Training/Recruitment canonical instant 前后端、共享 CanonicalInstant/Rule、timezone helper、/me tenant_timezone 与 bootstrap；Step 28 证据 README、105 例矩阵、CSV、历史报告追溯与实际文件清单。另修正 Step13 `SeedDemoCommand`：不创建/恢复 EMPLOYEE role、页面或业务 SELF，plain demo.employee 无存储 role/authority；六管理 demo 仅绑定 ACTIVE 已发布角色，授权投影复用同一有效角色边界。

Verification：Step13 IAM RED 3 failures（默认 EMPLOYEE、恢复旧 grant、孤立 HR_ADMIN authority）→ `IamCommandsTest` 6/6 PASS 69 assertions，IAM unit module 21/21 PASS 106 assertions；新增回归覆盖停用/启用旧角色完整行与 grants/pages 不变、无角色演示账号无 user_roles/authority、未发布角色 orphan grant 不投影。前端旧契约 RED 4 failures（2 个 `/me` 缺 tenant_timezone、2 个 validity query 漏日期）→ 三文件 58/58 PASS；Step24–27 前端 12 文件 146/146 PASS，后端 15 文件 105/105 PASS 899 assertions。`vue-tsc -b`、ESLint max-warnings=0、HTTP production build 2357 modules、OpenAPI lint 350/449/3.1.0、generated check、actions 38/208/49、page components、产品审计、PHPStan 0 errors、Pint dirty/full、arch:test、capability:audit 均 PASS；保留既有 nonblocking warnings。真实 browser/MySQL/Redis/worker 未执行：`HRMS_DEMO_PASSWORD` 未设置、前端 5174 未监听、本地 ready 503 且 migration pending；两个 MySQL run-scoped 记录均 STATUS=FAIL/PHPUNIT_EXIT_CODE=2，JUnit counts NOT VERIFIED。按用户最新要求不启动全量 `gate:all`；交付本地 main，不 push、不部署。
