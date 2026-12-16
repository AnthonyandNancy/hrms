# BUG-0148–0159 审计缺陷闭环 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有模块边界、单一 IAM、单一授权求值路径与 owning writer 内，修复审计报告 §31.9 确认的 BUG-0148–BUG-0159（1 个 P1 + 11 个 P2），并解除 BUG-0150 对历史缺陷 BUG-0124 的阻塞；不扩大权限、不改业务算法、不删除历史行、不绕过既有门禁。

**Architecture:** 先把“能力 + anchor → employment 范围”和“当前代绑定”下沉到既有 `CapabilityAuthorizer` 与 `TimeActorBridge`/`TimeActor` 窄契约，再让 People/Lifecycle/Talent/Time/Payroll 的控制器与聚合服务消费同一范围，不新增第二套权限评估器。路由只做 feature/anchor 门禁，具体资源范围由 `Authorizer::allows()`/`constrain()` 或按 Case 的 Workflow 决策授权决定。并发写以数据库唯一约束 + 事务 + 稳定 409 兜底；薪资 Reopen 在锁内复用 IAM 授权读取与既有 SoD 规则。迁移全部 forward-only；历史行不删除。

**Tech Stack:** PHP 8.4 / Laravel 13 / PHPUnit 12 / Eloquent；MySQL 8.4 真实并发验证 + SQLite 测试库；Vue 3.5 / TypeScript 5.9 / Pinia 3 / Element Plus；OpenAPI 3.1；pnpm 10。

**Date:** 2026-12-16（Asia/Singapore）

**Baseline:** `c33aff44`（审计对象基线 `d6987b25`；工作树 clean；`backend`/`frontend`/测试/迁移相对 `d6987b25` 无业务代码差异）

**Status:** `PLAN CREATED — NOT STARTED`。编码前必须确认 4 个决策门禁（D1–D4，见 §2.4）；未确认时对应步骤保持 `BLOCKED — DECISION REQUIRED`，不得默认编码。

**Self-check status (2026-12-16):** 已按报告 §31.6 的 12 条验收条件、源码调用链与现有测试逐项复核并修订本计划；发现并补齐了 7 处缺口（见 §2.5）。结论：按本计划执行并在 D1–D4 获得明确决策、真实 MySQL/worker/浏览器证据完成的前提下，可覆盖 BUG-0148–0159 全部验收条件及 BUG-0124 阻塞；本文件仍不含业务代码修改。

## Global Constraints

- 遵守 `AGENTS.md`、`backend/AGENTS.md` 与 Accepted ADRs（尤其 ADR-0012、V2.7 规则 19–22）。
- 保持一个 IAM、一个授权求值路径（`Authorizer`/`CapabilityAuthorizer`）、一个角色写入路径、一个页面目录；不新增第二套权限评估器。
- 页面访问、菜单显示、UI 操作、后端执行、对象范围、字段上限保持独立；不得用 COMPANY、通配符或管理员快捷路径消除失败。
- Actor 只来自服务器认证会话；employee subject 显式选择或来自领域记录；不得把账户 employment 默认成管理对象。
- 保持 one writer per table；跨模块只用 Contracts/投影；禁止跨模块 raw `DB::table` 写入。
- 迁移只能 forward-only、匿名类，禁止修改已合并迁移；不得删除用户、员工、历史 `user_roles`、authority history 或已发布薪资历史。
- 不改工资算法、薪资发布状态机、Workflow 审批状态机、金额处理、已发布快照；V2.7 不扩范围。
- 金额只用整数分/Decimal；时间戳 UTC，业务日期由公司时区与共享 Clock 计算。
- 路由、OpenAPI 3.1、action/resource manifest、生成物与测试同步更新；不手改生成文件。
- 不新增依赖、UI 库、授权服务或未来能力；不做无关重构。
- 只修改本 Plan 白名单文件；范围扩大或发现原计划不准时，暂停并按 §6 Plan Adjustment 提交后等待确认。
- 未执行的检查记 `NOT RUN`，失败记 `FAIL`，环境/决策阻塞记 `BLOCKED`；不得把 mock/focused PASS 写成真实闭环 PASS。
- 测试数据保持合成；不得提交真实个人数据、凭证、`.env`、vendor 或 SQLite 数据库。
- 不提交、暂存、推送或部署，除非用户明确指示。

---

## 1. Goal

### 1.1 本次修改目标

1. 修复 BUG-0148、0149、0150、0151、0152、0153、0154、0155（P1）、0156、0157、0158、0159 共 12 个确认缺陷。
2. 解除 BUG-0150 对历史缺陷 BUG-0124（公告定时发布 UI 闭环）的阻塞，并完成真实 worker 验证。
3. 把“无 org 列时 employment 派生范围”与“当前绑定代际谓词”做成可复用、单一实现的基础设施，支撑 BUG-0148/0152/0153/0158。
4. 每个缺陷先写能在当前生产调用链失败的测试，再做最小实现并验证；记录 Changed Files Tracking 与 Execution Log。
5. 保持所有既有正确行为：范围外对象 404、路由能力不足 403、CSRF 419、SoD、字段 ceiling、freeze、幂等重放、历史不可变性。

### 1.2 不包含内容

- **BUG-0097（功能开关未强制）在获得产品/架构明确决定前不修改**：ADR-0012 明确声明参考实现不接业务路由，与报告 §31.9 列为未闭环缺陷冲突；本计划仅保留条件 Step 11，确认前不改 ADR、不接线。
- **§31.7 源码高置信但未真实复现候选不在本轮直接修**：Workflow C-01 `case.admin` 布尔压缩、`NoticeAccessPolicy` 的 `created_by` 捷径、合同导出分页截断、档案子资源忽略 `effective_from`、Break-glass approver 共享 grant、`AssigneeEligibility` 恒 true、Workflow `case_no` 并发、Benefit 区间边界/不存在 `payroll_run_id`、Reopen 人口变化旧工资单残留、Transfer 目标有效性、跨时区边界。复现后另立 Plan Adjustment。
- 历史 BUG-0116/0127/0146 的完整复测不在本计划实现范围，只在验证阶段回归抽查（不宣称已闭环）。
- 不承诺本轮修复后即“审计验收通过”；真实多角色矩阵、452 路由全正向矩阵、E01–E32 仍按报告另行验收。
- 不修改既有业务算法、薪资计算、Workflow 状态机、人员主数据规则或 ADR。
- 不做无关重构、不提前抽象未来能力、不统一替换其他模块的权限写法。

### 1.3 成功标准

- 每个确认缺陷有 RED→GREEN 测试证据；触发生产调用链的失败原因与报告一致。
- BUG-0155：ORG_UNIT 角色对组织外员工的所有读/写/导出按现有契约返回 403（路由能力）或 404（对象不可见/范围外），范围查询仅返回授权组织及子树，COMPANY/MANAGED/SELF 行为不变。
- BUG-0148：每个 `(user_id, role_code)` 当前代有效绑定 ≤1；清空后当前 ACTIVE 为 0；历史行保留且不参与当前权限；无当前绑定的角色可删除 200/204；存量修复迁移不删历史。
- BUG-0149：未来生效日合同 terminate/amend/activate 不再因操作者绑定窗口误 404，数据库与版本追加/审计一致。
- BUG-0150/0124：MFA 关闭时真实登录可 schedule/cancel 并写 intent；MFA 开启未 step-up 仍 403；真实 worker 按计划发布。
- 多锚点路由族（0151/0152/0153/0154/0157/0158）：合法角色按授权范围成功，范围外拒绝，无全公司数据泄露；OpenAPI/能力/生成物同步通过门禁。
- BUG-0156：并发同 code 稳定 201+409，无 500、无重复行；BUG-0159：并发创建薪资批次一成一败无重复活跃行，非法 Reopen 审批人全部在任何写入前被拒且 DB 不变。
- 所有受影响 Test / Build / Lint / Typecheck / OpenAPI / action / ui-permissions / capability / architecture 有真实输出；未执行项如实 `NOT RUN`。

## 2. Current Understanding

### 2.1 基线、工作树与计划目录

| Item | Established Value |
| --- | --- |
| 当前 HEAD | `c33aff44`（`docs(testing): 新增 d6987b25 基线全量测试与缺陷审计证据`） |
| 审计对象基线 | `d6987b25`（`fix: 修复 BUG-0147 权限审计与 /up 健康页外链`） |
| 代码差异 | 工作树 clean；`d6987b25..HEAD` 对 `backend`/`frontend` 代码改动为 0 |
| 权威报告 | `docs/testing/后台管理系统全量测试与缺陷审计报告.md` §31（NOT ACCEPTED） |
| 计划目录 | 项目正式实现计划集中在 `docs/superpowers/plans/`；`docs/plans/` 仅有 v25 基线资源，因此本文沿用前者 |
| 既有门禁基线 | `pnpm gate:all` 22/22 PASS、PHPUnit 3191 tests / 80218 assertions / 1 skipped；不代表真实多角色闭环通过 |

### 2.2 当前实现与调用链

| Chain / Concern | Producer / Owner | Consumer / Confirmed Break |
| --- | --- | --- |
| 路由授权 | `RequireCapability`（`permits`/`allows`）→ `CapabilityAuthorizer`（精确 anchor 匹配） | 硬编码 `,COMPANY`/`,MANAGED` 拒绝合法多锚点；裸能力门禁未配控制器 `constrain()` 则全局泄露 |
| 当前角色绑定 | `users.auth_version` + `user_roles(state, revoked_at, binding_key)` + `AuthorizationSnapshot::replay()` | replay 复制旧代到新代但保留旧代 ACTIVE；`RoleAdminService::delete/effectiveAssignmentRows/list`、`PermissionAdminService`、`PagePermissionService`、`PageAdminService` 等只查 `state=ACTIVE`，未关联当前 `auth_version` |
| Time 范围 | `TimeActorBridge` → `TimeActor(scope, capabilities, managedEmploymentIds)` | 任意 `ORG_UNIT`/`ORG_SUBTREE`/`COMPANY` 或 manage 类能力折叠为 `COMPANY`；`TimeActor` 无按能力/组织维度；`TimeRequestScope`/`AttendanceRecordQuery`/`AttendanceOpsService`/`LeaveReportService`/`LeaveController`/`OvertimeRequestController`/`TravelController`/`TravelService`/`TravelExpenseController`/`TravelReportController` 沿用单一 scope |
| 合同生命周期 | `ContractLifecycleController::amend/terminate/activate` → `ContractLifecycleService` → `ContractFieldPolicy::effectiveProfile` | 授权 `$asOf` 误用业务 `effective_date`/`effective_from`；未来日期超出绑定有效期 → 无 profile → 404 |
| 招聘需求 | `RecruitmentController::allow/constrain` + `routes/api.php`（1186–1202） | 控制器已支持 ORG_UNIT，但 export/store/update/close 路由硬编码 `,COMPANY` |
| 培训/绩效读投影 | `TrainingController`/`PerformanceCycleController` → `TrainingLifecycleService`/`TrainingService`/`PerformanceCycleService` | 报表/反馈/目标/校准/绩效报表服务无 Principal/范围；部分路由硬编码 `,COMPANY` 或仅裸能力 |
| 员工/Lifecycle/合同导出 | `EmployeeController::assertDirectoryRead`、`LifecycleController` 各 `assertAllows`、`LifecycleCaseListService`/`LifecycleProjectionService`、合同导出路由（384–386） | 只认 COMPANY/MANAGED 或单一 company；列表/详情未按 employment 范围；合同导出路由硬编码 `,COMPANY` |
| 福利约束 | `BenefitService::listEnrollments/listTransactions` → `Authorizer::constrain` → `CapabilityAuthorizer::constrainOrgUnits` | 非 `employments` 表回退 `orgColumn()` 默认 `org_unit_id`；Benefit 表仅 `employment_id` → SQL 500 |
| 并发唯一写 | `PerformanceCycleService::createIndicator`、`PerformanceTemplateService::publish`、`TrainingLifecycleService::createPlan/createCourse`、`PayrollRunService::createRun` | pre-check 后 create，无 `UniqueConstraintViolationException` 捕获；薪资重复检查在事务外、表无活跃唯一约束 |
| Reopen | `PayrollRunController::reopen` → `ReopenService::reopen` → `PayrollStateMachine`/`SnapshotService` | 只校验人数/去重/排除操作者，无审批人存在/启用/权限/SoD 校验；非法审批人可先写 `reopen_approvals_json` 再到 `INPUT_HASH_UNCHANGED` |
| 公告调度 | `NoticePublicationScheduler::schedule/cancel` → `sameHumanActor`；`SessionManager::issue` 固定 `mfa_verified=false` | `sameHumanActor` 无条件要求双方 `hasMfa()`；MFA 关闭时恒 404，阻塞 BUG-0124 |
| 功能开关 | `FeatureFlagService`、`EnsureFeatureEnabled`、`feature` alias | `routes/api.php` 中 `feature:` 使用数为 0；ADR-0012 明确说明参考实现未接线（BUG-0097 决策门禁） |

### 2.3 已确认影响范围

- **共享授权基础设施**：`CapabilityAuthorizer` 被 `PositionService`、`BenefitService`、`CompensationService`、`ContractAccess`、`EmployeeController`、`EmployeeProfileController`、`AsOfEmployeeQuery`、`ContractLifecycleService`、`DocumentService`、`MetricQueryBuilder`、`PerformanceController`、`PerformanceCycleController`、`RecruitmentController` 使用；任何改动必须保持 `employments` 特殊路径（BUG-0129）、直连 `org_unit_id` 路径（Position/Requisition/ProjectionRow）与 derived table alias 行为。
- **当前绑定阅读面**：`RoleAdminService`、`PermissionAdminService`、`PagePermissionService`、`PageAdminService` 的 `user_roles` 统计与守卫；不要误改角色能力/页面动作表中同为 `state=ACTIVE` 的查询（`Capability`、`IamPageAction`、`RoleCapability` 等）。
- **Time 全模块**：考勤记录/导出、考勤运维（班次/月结/设备）、请假余额/申请/报表、加班列表/确认/审批、差旅列表/详情/审批/支出/报表；测试夹具 `TimeTestCase`、`TimeTestFixtures`、`FakeTimeActorResolver`、`TimeTestAuthorizer`、`OvertimeApprovalAuthorizationTest`、`TravelProjectionQueueTest` 等。
- **Talent 读写**：Recruitment 需求列表/导出/创建/更新/关闭；Training 报表/报告/反馈/记录/导出；Performance 目标/反馈/校准/报表以及对应写入命令；仅加范围与授权，不改评分/预算/培训业务规则。
- **People/Lifecycle/Engagement/Payroll**：员工目录/详情/导出、合同导出与生命周期投影、Lifecycle Case 列表/详情/checklist、公告 intent 调度、福利查询、薪资批次创建/迁移/Reopen。
- **契约与生成物**：受路由能力/错误响应变化影响的 `docs/openapi/openapi.yaml`、前端生成 API 类型/契约、注册资源/动作清单/权限矩阵生成文件。当前 OpenAPI 对 indicators/templates/training plans/courses 的 POST 已声明 409；`/v1/payroll/runs/{id}/reopen` 已声明 403、404、409、422。

### 2.4 决策门禁（未确认前不得 Coding 对应步骤）

| Gate | Decision Required | Blocked Steps |
| --- | --- | --- |
| D1 | **BUG-0148 历史行口径**：报告验收要求“清空后 0 条 ACTIVE”，但现有测试保留历史代行（`ConcurrencyTest` 断言旧代行存在；`V27UserRoleBindingApiTest` 断言历史 `binding_id`/`auth_version` 保留，且 `test_full_replacement_does_not_revoke_a_binding_expired_by_company_business_date` 断言**同一当前代**的业务日过期行保持 ACTIVE）。推荐方案 A：旧代行（`auth_version <> users.auth_version`）保持原状态作为不可变历史，**所有读取/成员统计/角色删除守卫/当前绑定写入均严格限定 `auth_version = users.auth_version`**，报告“清空后 0 条 ACTIVE”按当前代口径验收并写入报告处置；同时 `AuthorizationSnapshot::replay()` 仍必须保证旧代行不被复制为当前代有效行（复制发生在写新代后，旧代行不改状态）。备选方案 B：旧代行在 `replay()` 后转 `REVOKED` 并保留行（但不改同代业务日过期 ACTIVE 行）；若选 B 必须同时更新 history API `state` 断言与既有测试。无论 A/B：当前代 `(user_id, role_code)` 活跃绑定 ≤1；清空后当前代 0；角色可删；历史行不删除。 | Step 2（replay/迁移/历史态断言） |
| D2 | **BUG-0159 非法 Reopen 审批人状态码与权限基准**：报告验收写“422/403”。需确认：① 操作者无路由能力=403；审批人不存在/停用/重复/自审/无权/SoD 冲突统一 422（details 带稳定 reason）还是 403；② 审批人“具备审批权限”的判定基准：`payroll.run.approve`（`PAYROLL_APPROVER` 模板持有，`PAYROLL_RUN` 动态/对象范围）还是 `payroll.run.reopen`（当前模板未持有，仅路由使用）；③ 是否允许改测试夹具（`PayrollTestCase` 当前只 `actAs(int)`，需真实 User + run membership/权限）。推荐：审批人须有 `payroll.run.approve` 且对当前 run 有对象权限或 COMPANY；不新增角色模板授权；非法审批人 422。若产品要求 `payroll.run.reopen` 为审批人权限，必须单独批准模板/目录调整。 | Step 8（Reopen 校验响应与夹具） |
| D3 | **BUG-0097 与 ADR-0012 冲突**：保持 ADR（不接线，报告处置为设计确认）还是批准修改 ADR 并给相关路由加 `feature:` 中间件。 | Step 11（仅条件执行） |
| D4 | **BUG-0154 差旅审批路径与 `ATTENDANCE_SPECIALIST`**：`HR_SPECIALIST` 持 `workflow.case.decide` CASE 动态授权；`HR_ADMIN` 持 `workflow.case.decide` CASE/COMPANY + `time.travel.approve` COMPANY；`LINE_MANAGER` 持两者 MANAGED；但 `ATTENDANCE_SPECIALIST` 当前只有 `time.travel.approve` ORG_UNIT，模板中无 `workflow.case.decide`。需确认：A. 保持模板不动，旅行审批按 `time.travel.approve` 目标 employment 范围 + `workflow.case.decide` 对象/CASE 授权**两者同时满足**（则 `ATTENDANCE_SPECIALIST` 需先补 `workflow.case.decide` 动态 CASE 授权才可通过）；B. 批准把 `ATTENDANCE_SPECIALIST` 补上 `workflow.case.decide` CASE 动态授权（并同步 OpenAPI/模板/测试）；C. 维持 `ATTENDANCE_SPECIALIST` 不能审批差旅（仅确认 HR_ADMIN/HR_SPECIALIST/LINE_MANAGER 验收）。不得绕过 Workflow 授权或在控制器跳过 `workflow.case.decide`。 | Step 6e（路由与审批权限矩阵） |

**默认行动计划**：D1/D2/D3/D4 未获答复前，可执行不受其影响的 Step 1、Step 3、Step 4、Step 5、Step 6a–6d、Step 6f、Step 7，以及 Step 2 中不依赖历史态选择的当前代只读过滤修正/测试、Step 8 中活跃批次唯一约束与并发创建部分；涉及历史态迁移、Reopen 错误码/权限基准、BUG-0097、差旅审批权限矩阵的部分必须等待确认。

### 2.4.1 自检闭环结论

- **缺陷覆盖**：BUG-0148（Step 2）、BUG-0149（Step 4）、BUG-0150 + BUG-0124（Step 5）、BUG-0151（Step 6b）、BUG-0152（Step 6c）、BUG-0153（Step 6d）、BUG-0154（Step 6e + D4）、BUG-0155（Step 3）、BUG-0156（Step 7）、BUG-0157（Step 6a）、BUG-0158（Step 1 + Step 6f）、BUG-0159（Step 8 + D2）均有独立 TDD Step、明确文件/契约与正负向验证；共享基础设施 Step 1/Step 2/Step 3 先于或配套业务消费方落地。
- **仍需外部确认的冲突**：D1 历史行物理状态 vs 当前代口径；D2 Reopen 审批人状态码与权限基准；D3 BUG-0097/ADR-0012；D4 `ATTENDANCE_SPECIALIST` 差旅审批权限。未确认前相应部分保持 `BLOCKED`，不默认改模板/ADR/权限语义。
- **自检中已修正的计划错误**：公告闭环机制应为 `Queue::later()` + `queue:work` 延迟 Job 而非 scheduler 任务；BUG-0148 不得改动同代业务日过期 ACTIVE；BUG-0158 不得猜 employment 列；合同导出必须按 `people.contract.export` 约束；Reopen 不得用 `[11,12]` 假审批人绕过；状态码统一为对象范围外 404/能力拒绝 403/并发唯一 409。
- **不能由计划本身替代的证据**：真实 MySQL 8.4 迁移与并发、真实队列 worker 消费、真实登录会话 MFA 两姿态、浏览器多角色/UI 闭环、452 路由全矩阵与 E01–E32 仍是执行阶段必须运行的证据；未运行只能记 `NOT RUN/BLOCKED`，不得把计划自检写成已修复。

### 2.5 自检发现与计划修订记录

按报告 §31.6 的验收条件与源码交叉核对后，对计划作出以下修订：

1. **BUG-0150/0124 的真实闭环机制**：仓库没有 `routes/console.php` 调度任务；`NoticePublicationScheduler::schedule()` 通过 `Queue::later()` 投递 `PublishScheduledNoticeJob`，由部署的 `php-worker` 执行 `queue:work redis`。计划验证必须使用真实延迟队列 worker 消费（见 Step 5），不得把“scheduler task”当必要条件，也不能只以 `Queue::fake()` 作为闭环证据。
2. **BUG-0148 同代业务日过期语义**：`V27UserRoleBindingApiTest` 明确断言同一当前代但业务日已过期的行保持 `ACTIVE/revoked_at=null`。修复必须限定为**旧代**（`auth_version < users.auth_version`）回收 + 当前代绑定唯一，不得把所有过期 ACTIVE 行改成历史态；且 `UserRoleBindingService::list()`、`membersForRole()` 与 `RoleAdminService`/`PermissionAdminService`/`PagePermissionService`/`PageAdminService` 统一当前代谓词。
3. **BUG-0158 employment 派生安全列解析**：`constrainOrgUnits()` 不能按“表看起来有 employment_id”猜测，必须通过模型显式声明/schema 确认的安全列映射派生 employment IDs；无映射模型 fail-closed；`PerformanceFeedback` 等非标准列由模块先构造受限范围，不能由 Authorizer 猜 `to_employment_id`。
4. **BUG-0157 合同导出能力**：`ContractLifecycleService::visibleEmploymentIds()` 当前固定使用 `people.contract.read`。计划要求导出入口按 `people.contract.export` 能力约束范围（字段投影仍保持现有 ceiling），并补“只有 export 权限、无 read 权限”/HR_SPECIALIST 的组织范围测试，避免导出能力名不副实。
5. **BUG-0154 权限矩阵门禁**：新增 D4，明确 `ATTENDANCE_SPECIALIST` 缺 `workflow.case.decide` 的冲突，禁止控制器跳过 Workflow 授权或静默修改模板。
6. **BUG-0159 Reopen 权限基准与夹具**：新增 D2 的权限基准问题；`PayrollTestCase` 的 `actAs()` 不创建真实 User 行，`PayrollReopenTest` 直接用 `[11,12]` 审批人。计划要求同步改造测试夹具（创建启用用户、授予 `payroll.run.approve`/run membership、准备可触发 `INPUT_HASH_UNCHANGED` 的合法输入），不得为了通过测试放宽审批人校验；`ReopenService` 只能在事务锁 run 后写前校验。
7. **状态码与 OpenAPI 口径统一**：范围外对象统一返回 404（不泄露存在性）；能力/路由级拒绝保留 403；并发唯一冲突统一 409；Reopen 非法审批人按 D2。计划中不得保留“403/404”二义写法；所有新增/变更状态码同步 OpenAPI 3.1、生成物与测试。

## 3. Implementation Steps

> 约定：每个 Step 先写失败测试并运行确认失败原因，再实现；每个子步骤完成后立即更新 §4 Changed Files Tracking 与 §8 Execution Log。测试命令在 `backend` 目录运行：`.tools/php/php.exe` 位于仓库根，实际操作按仓库约定使用 `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit ...` 或先从根调用绝对路径；禁止 `artisan test`。

### Step 0: 基线与环境预检（不修改业务代码）

#### Target

- 仓库：`git status`、`git rev-parse HEAD`
- 工具链：根 `.tools/php/php.exe`、`backend/vendor/bin/phpunit`、pnpm、Node
- 证据环境：确认本地 SQLite 测试库、真实 MySQL 8.4 与 worker 可用路径

#### Current Behavior

工作树 clean；HEAD `c33aff44`，与审计基线 `d6987b25` 无业务代码差异；尚未执行修复后测试。

#### Change

- 仅做只读预检：确认 PHPUnit 可跑、MySQL 8.4 测试环境可用性、worker 启动方式；记录未具备的条件（如真实 MySQL/worker 不可用）为 `BLOCKED/NOT RUN`，不伪造证据。
- 确认 D1/D2/D3/D4 是否已由用户/架构给出结论；未确认则在 Execution Log 标记阻塞步骤。

#### Reason

避免在错误基线或不可验证环境上开工，并为 TDD 失败测试提供真实基线。

#### Risk

环境不可用导致真实 MySQL/worker 验证延迟；不能因此改为 mock PASS。

#### Verification

- `git status --short` 为空；记录 HEAD。
- 受影响测试基线输出（至少一个目标 Feature 测试）可复现当前失败或当前缺口。

---

### Step 1: 共享授权基础设施——`CapabilityAuthorizer` employment 派生范围与 fail-closed（BUG-0158 根因）

#### Target

- Modify: `backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php`
  - `constrainOrgUnits()`、`constrainForGrant()`、`employmentColumn()`、`orgColumn()`、必要的模型范围解析 helper
- 可复用现有契约：`backend/app/Shared/Authorization/Contracts/ScopeableResource.php` 与模型 `authorizationOrgColumn()` 模式；如需显式 employment 列声明，优先扩展现有 `ScopeableResource`/模型方法（如 `authorizationEmploymentColumn()`），不新增第二授权器
- 受影响模型显式清单（逐一核对列，禁止猜列）：
  - 仅 `employment_id`：`BenefitEnrollment`、`BenefitTransaction`、`EmployeeCompensation`、`SalaryAdjustment`、`EmploymentContract`、`PerformanceReview`、`PerformanceGoal`、`TrainingEnrollment`、`TrainingFeedback`（同时有 `employment_id`，按反馈业务语义在模块侧选列）、`TrainingCheckin`
  - 直接 `org_unit_id`：`Position`、`Assignment`、`Requisition`、`LeaveRequestProjection`、`ProjectionRow`（有 `authorizationOrgColumn()`）、`DocumentService` derived `employments`
  - 非标准/关联列：`PerformanceFeedback`（`from_employment_id`/`to_employment_id`）、`PerformanceCalibration`（`review_id` → `PerformanceReview.employment_id`）、`LifecycleIntent`（`employment_id`/`result_employment_id`）——由所属模块先构造受约束的 ID 集，再由 Authorizer 约束或模块查询；Authorizer 不猜列
- Tests:
  - Modify: `backend/tests/Feature/Authorization/EmploymentOrgUnitConstrainTest.php`
  - Add: `backend/tests/Feature/Authorization/EmploymentDerivedOrgScopeTest.php`
  - Add/Modify: `backend/tests/Feature/Payroll/BenefitOrgUnitScopeTest.php` 或扩展 `BenefitSelfScopeTest.php`

#### Current Behavior

`constrainOrgUnits()` 仅当 `$employmentAlias !== null`（`employments` 主表/别名）时调用 `PersonEmploymentDirectory::employmentIdsForOrgUnits()` 并约束 employment id；其他表直接 `whereColumnIn($query, $this->orgColumn($query), $clean)`，`orgColumn()` 默认 `org_unit_id`。`BenefitEnrollment`/`BenefitTransaction`/`EmployeeCompensation`/`SalaryAdjustment`/`EmploymentContract` 等只有 `employment_id` → 对 ORG_UNIT/ORG_SUBTREE grant 生成未知列 `org_unit_id` 或语义错误。`PerformanceFeedback` 无常列 `employment_id`；`PerformanceCalibration` 经 `review_id`；`TrainingPlan/Course/Session` 无 employment 列。`ScopeableResource` 契约已存在但尚无模型实现。

#### Change

1. 在 `constrainOrgUnits()` 内按模型/查询类型选择安全路径：
   - **直接 org 列**：模型表/查询确实有 `org_unit_id` 或模型声明 `authorizationOrgColumn()`（含 `ProjectionRow`、`Position`、`Requisition`、`Assignment`、`LeaveRequestProjection`）→ 维持现状约束 org 列。
   - **employment 派生**：表无直接 org 列、且模型显式声明/可证明存在安全 employment 列（`employment_id`；`employments` 用主键 `id`）→ 经 `PersonEmploymentDirectory::employmentIdsForOrgUnits($unitIds, $businessDate)` 取授权 employment IDs，再 `whereIn($qualifiedEmploymentColumn, $ids)`；组织范围为空时 `1 = 0`，不得退化为全量。对 `employments` 主表/别名保持现有 `employmentAlias.id` 路径（BUG-0129 不回退）。
   - **显式特殊映射**：对非标准列/关联表（如 `PerformanceFeedback` 的 `to_employment_id`/`from_employment_id`、`PerformanceCalibration` 的 `review_id`、`TrainingPlan/Course` 无 employment 列），由所属模块先用受约束的 `PerformanceReview`/`TrainingEnrollment`/`Employment` 构造受限 ID 集再驱动查询；`CapabilityAuthorizer` 不在无映射时猜列。
   - **fail-closed**：无法证明 org/employment 列的表直接 `whereRaw('1 = 0')`，绝不生成未知列；SQLite/MySQL 均不抛 SQL 500。禁止仅凭 `Schema::hasColumn()` 在运行期猜列或对未知 `fromSub` 放任。
2. `employmentColumn()` 保持对 `employments` 主键与子表 `employment_id` 的区分，并为查询别名生成限定列名；`orgColumn()` 保持对 derived table alias 的解析，不破坏 `DocumentService` 的 `fromSub(..., 'employments')` path（该 derived table 已投影 `org_unit_id`）。
3. 不新增第二套权限评估器，不跨模块读取 People 表；所有人员范围经既有 Shared `PersonEmploymentDirectory`/`OrganizationScopeDirectory` 契约获取。
4. 逐项回归调用方：`PositionService`、`BenefitService`、`CompensationService`、`ContractAccess`、`ContractLifecycleService`、`EmployeeController`、`EmployeeProfileController`、`AsOfEmployeeQuery`、`DocumentService`、`MetricQueryBuilder`、`RecruitmentController`、`PerformanceController`、`PerformanceCycleController`。
5. 明确 `ScopeableResource`/模型方法升级的兼容策略：现有 `ProjectionRow::authorizationOrgColumn()` 保留；新增方法仅对已映射模型返回安全列，未映射模型返回 `null` 并由 `constrainOrgUnits()` 转 `1 = 0`。

#### Reason

BUG-0158 的直接根因是 `constrainOrgUnits()` 对无 `org_unit_id` 表猜列；BUG-0152/0153 及部分 BUG-0157 也需要统一的 employment 范围派生。把修复放在唯一 `Authorizer` 实现中，避免各模块自写范围逻辑，并确保未知模型 fail-closed。

#### Risk

- `whereIn` 员工 ID 数量可能很大；需关注查询长度/性能，必要时分批或子查询，但不得跨模块直读 People 表或放宽范围。
- 现有测试 fake `Authorizer`（`TimeTestAuthorizer`、`DirectoryScopeAuthorizer`、`AllowAllAuthorizer` 等）不经过真实 `CapabilityAuthorizer`；新测试必须使用生产绑定路径（参考 `EmploymentOrgUnitConstrainTest` 的 `bind`/`forgetInstance`）。
- 不得把 `Assignment` 自身的 `org_unit_id` 误当 employment 派生，也不得把无列模型放行。

#### Verification

- 新增测试：
  - `BenefitEnrollment`/`BenefitTransaction` 在仅 ORG_UNIT/ORG_SUBTREE grant 下 `constrain(..., 'benefit.read', date)` 生成合法 SQL、只返回授权组织员工的数据，不抛 `Unknown column`。
  - `PerformanceReview`（有 `employment_id`）带 ORG_UNIT 仅返回授权范围；`Position`/`Requisition`（有 `org_unit_id`）维持按 org 列过滤；`DocumentService` derived `employments` 查询维持可用。
  - 无授权/未知表 fail-closed 返回空，无 SQL 异常；COMPANY+ORG_UNIT 并集不退化；SELF/MANAGED 行为不变。
- 运行：`backend/tests/Feature/Authorization/EmploymentOrgUnitConstrainTest.php`、`EmploymentDerivedOrgScopeTest.php`、`backend/tests/Feature/Payroll/BenefitSelfScopeTest.php`、`BenefitOrgUnitScopeTest.php`；再跑受影响 People/Payroll/Talent/Reporting 子集。

---

### Step 2: BUG-0148 角色绑定代际语义与角色管理当前代过滤

> **门禁 D1**：旧代历史行转 `REVOKED`/`SUPERSEDED`，还是保持 `ACTIVE` 仅按当前 `auth_version` 过滤，必须先确认。下面“读取方必须按当前代过滤”是无争议部分；写入/replay/历史迁移的状态变更按 D1 结论执行。

#### Target

- Modify: `backend/app/Shared/Authorization/AuthorizationSnapshot.php`
  - `replay()`、`copyEffectiveRoles()`、`copyScheduledRoles()`、`copyDirectBindings()`
- Modify: `backend/app/Modules/IAM/Services/UserRoleBindingService.php`
  - `list()`、`applyReplacement()`、`lockCurrentBindings()`、`bindingPayload()`（仅必要时）
- Modify: `backend/app/Modules/IAM/Services/RoleAdminService.php`
  - `liveAssignments`（约 247–255）、`delete()`（约 342–358）、`effectiveAssignmentRows()`（约 576–590）、`list()`/`listRow()`（约 406/464）、`disable()`/过期守卫
- Modify: `backend/app/Modules/IAM/Services/PermissionAdminService.php`
  - 约 569–575、799–805 的 `UserRole` 影响面/成员统计
- Modify: `backend/app/Modules/IAM/Services/PagePermissionService.php`
  - 约 920–927、1140–1150 的页面角色活跃用户统计
- Modify: `backend/app/Modules/IAM/Services/PageAdminService.php`
  - 约 1251–1259 的页面影响用户统计
- Add（D1 确认后）: `backend/database/migrations/2026_12_16_<next>_repair_historical_user_roles.php`（forward-only，匿名类）
- Tests:
  - Add: `backend/tests/Feature/IAM/RoleBindingGenerationTest.php`
  - Modify: `backend/tests/Feature/Authorization/ConcurrencyTest.php`
  - Modify: `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`
  - Modify: `backend/tests/Feature/IAM/V27RoleAdminApiTest.php`、`RoleAdminTest.php`、`RoleAdminWriteTest.php`
  - Add: 迁移测试（SQLite 单元 + 真实 MySQL 8.4 样本复演）

#### Current Behavior

- `UserRoleBindingService::applyReplacement()` 在旧 `auth_version` 上新建/更新绑定，随后 `AuthorizationMaterializer::rebuildForUser(..., forceReplay=true)` → `AuthorizationSnapshot::replay()` 复制有效/计划角色到新 `auth_version`，再递增 `users.auth_version`；旧代行保持 `state=ACTIVE`、`revoked_at=NULL`。
- `UserRoleBindingService::list()` 正确把非当前 `auth_version` 放入 history，但 `RoleAdminService::delete()`、`effectiveAssignmentRows()`、`list()`/`listRow()`、`disable()`/过期守卫，以及 `PermissionAdminService`、`PagePermissionService`、`PageAdminService` 只按 `state=ACTIVE`（部分加 `revoked_at IS NULL`/有效期/角色状态）统计，未确认 `user_roles.auth_version = users.auth_version`。结果历史行被当 holders，`DELETE /v1/roles/{code}` 409 `ROLE_IN_USE`，成员数/影响面放大。
- 已确认当前代过滤基准消费者：`UserRoleBindingService::list()`/`membersForRole()` 已按 `auth_version = users.auth_version` 判定 current；`UserAdminController`、`EloquentUserAudienceDirectory::activeRoleBindings()`、`PermissionProjection`、`RoleAuthorityPlanner::effectiveUserRoles()` 已按当前代；不得破坏。
- 存量仍有历史代 ACTIVE 行（报告记录 18 组重复 `(user_id, role_code)`）。
- 既有测试约束：`V27UserRoleBindingApiTest::test_full_replacement_does_not_revoke_a_binding_expired_by_company_business_date` 要求同代业务日过期行保持 `state=ACTIVE`、`revoked_at=null`；不能把所有过期行都改状态。`test_replacement_reuses_binding_identity...` 检查 history 保留旧版本；第 1368 行 scheduled 行在其 `$target` 当前代仍为 ACTIVE，改状态前必须检查代际。

#### Change

1. **当前绑定谓词统一**：在 IAM 当前状态读取/统计/守卫中统一使用“当前有效绑定”语义：`user_roles.user_id = users.id AND user_roles.auth_version = users.auth_version AND state = ACTIVE AND revoked_at IS NULL` + 现有有效期/角色状态条件。优先在 `UserRoleBindingService` 或现有 IAM helper 中集中查询作用域/私有方法（不改变表所有权、不引入第二评估器），再替换 `RoleAdminService`、`PermissionAdminService`、`PagePermissionService`、`PageAdminService` 中对应的 `UserRole` 查询；**不动** `Capability`、`IamPageAction`、`RoleCapability` 等非 `user_roles` 的 `state=ACTIVE` 查询。
2. **替换/清空不累积当前代 ACTIVE**：`UserRoleBindingService::replace()` 保持事务/锁/幂等重放；同一 `(user_id, role_code)` 当前代不出现重复 ACTIVE；清空后当前代 active 行被撤销（`REVOKED` + `revoked_at`，保留行），历史代行为按 D1。
3. **授权生成与历史保留（按 D1）**：
   - 选项 A（当前代过滤方案，D1 推荐）：保持旧代行物理状态与 `binding_key` 不变作为不可变历史；`AuthorizationSnapshot::replay()` 完成向新代复制 effective/scheduled roles 后，所有当前读取/统计/角色删除守卫/写入统一以 `auth_version = users.auth_version` 谓词过滤；旧代 `ACTIVE` 行保留但不被当前 API/守卫计入；报告“清空后 0 条 ACTIVE”按当前代口径处置并记录。
   - 选项 B（旧代转历史态方案）：在 `replay()` 完成向新代复制 effective/scheduled roles 后，将旧代（`auth_version < users.auth_version`）仍为 `ACTIVE` 的 `user_roles` 行转为历史态（若 D1 新增 `SUPERSEDED` 则同步模型/契约/枚举与测试；否则复用 `REVOKED` + `revoked_at`，保留 `binding_key`/行/历史）。复制必须先于旧代状态更新；**不得**修改同一当前代仅因业务日过期而保持 `ACTIVE/revoked_at IS NULL` 的行（既有测试要求）。
   - 无论 A/B，历史行不得删除；`list()` 的 current/history 语义、审计和 `binding_key` 追溯保持。
4. **存量迁移（forward-only，D1 确认后）**：
   - 只读检测现有重复：旧代 `auth_version <> users.auth_version` 的 `ACTIVE` 行按 D1 处理（选项 A 保持行不变且读取按当前代过滤；选项 B 转历史态）；当前代同一 `(user_id, role_code)` 多条有效 ACTIVE 时按确定性规则保留一条（如最早有效/最新更新，在迁移注释写明）、其余标记 `REVOKED` 并记录 reason/审计，不删除行。
   - 不修改已合并迁移；迁移须兼容 SQLite 测试与 MySQL 8.4。若评估新增“当前代活跃唯一”约束，必须使用双库可表达策略，并确认不破坏同角色多段有效期设计；若无法安全加约束，至少在服务层事务/锁/幂等保证并在 Execution Log 说明。
5. **角色删除/停用守卫一致性**：`RoleAdminService::delete()` 的 `holders` 与 `list()`/`listRow()` 当前成员口径一致；`effectiveAssignmentRows()` 与 `disable()`/过期/类型守卫同样只检查当前代有效绑定，避免已无当前成员的角色无法停用/删除或误判。

#### Reason

`user_roles.state` 与 `users.auth_version` 混合表达当前/历史，导致写路径遗留旧代 ACTIVE、读路径口径不一致，既有跨代数据不一致又阻塞角色删除。统一“当前代有效绑定”并修复存量，才能同时满足 BUG-0148 验收与既有历史审计要求。

#### Risk

- D1 未定：方案 A 不改变历史行物理 `state`，但必须确保读取/统计全部当前代过滤；方案 B 会改变历史 API 行 `state` 与既有断言，必须同步更新契约/前端展示。两种方案都不得改动同代 business-date-expired 行保持 ACTIVE 的既有测试。
- 迁移涉及现有生产形态数据；不得静默删除历史行或改审计。MySQL 8.4 与 SQLite DDL 差异需真实验证。
- `replay()` 同时服务角色权限变更、用户角色替换、角色重新物化；改动顺序必须保证 scheduled roles 与 direct/manual bindings 不丢失。`AuthorizationSnapshot` 的 forceReplay 并发锁与 `users.auth_version` 单调性不能破。
- 查询 `UserRole` 的消费者较多；不能误伤 `EloquentUserAudienceDirectory::activeRoleBindings()` 等已正确按当前代过滤的路径。

#### Verification

- 新增/更新测试：
  - 绑定（AUDITOR/自建角色）→ 重复 PUT（同 Idempotency-Key、同窗口带 binding_id、无 binding_id 新窗口）→ 清空；断言当前代每个 `(user_id, role_code)` 有效 ACTIVE ≤1、清空后当前 ACTIVE 为 0、同幂等键重放不新增行；D1 选项 A 断言旧代 ACTIVE 行物理保留但 current/成员统计/`delete` holders 不计入；D1 选项 B 断言旧代转历史态且仍保留行。
- 绑定自建角色再清空 → `DELETE /v1/roles/{code}` 200/204，无 `ROLE_IN_USE`；角色列表成员数、权限影响面、页面角色用户数、`RoleAdminService::effectiveAssignmentRows()`、`liveAssignments`、`disable()`/过期守卫与当前绑定一致；`PermissionAdminService`/`PagePermissionService`/`PageAdminService` 的 UserRole 统计同步。
- 同一当前代但业务日已过期的旧行仍为 `state=ACTIVE`、`revoked_at=null`（`test_full_replacement_does_not_revoke_a_binding_expired_by_company_business_date` 保持通过）。
  - 复演报告 `BUG-0148-role-binding-clean-repro.json` 与 `batch2e-role-binding-consistency.json` 场景；在测试库复演当前库 18 组重复样本跑迁移后断言历史保留、当前代唯一、角色可删。
  - `ConcurrencyTest::test_parallel_binding_changes...` 仍通过，`AuthorizationSnapshotReplayTest` 在 D1 口径下通过。
- 运行：`backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`、`RoleAdminTest.php`、`RoleAdminWriteTest.php`、`V27RoleAdminApiTest.php`、`backend/tests/Feature/Authorization/AuthorizationSnapshotReplayTest.php`、`ConcurrencyTest.php`。

---

### Step 3: BUG-0155（P1）TimeActor 能力/anchor 级范围与全部 Time 消费者

#### Target

- Modify: `backend/app/Modules/IAM/Auth/TimeActorBridge.php`
  - `resolve()`、`scope()` 替换为按能力/anchor 解析范围
- Modify: `backend/app/Modules/Time/Contracts/TimeActor.php`
  - 扩展按能力/employment 范围查询接口，保留向后兼容构造或同步更新全部消费者/夹具
- Modify: Time 全部 scope 消费者：
  - `backend/app/Modules/Time/Http/TimeRequestScope.php`
  - `backend/app/Modules/Time/Services/AttendanceRecordQuery.php`
  - `backend/app/Modules/Time/Services/AttendanceOpsService.php`
  - `backend/app/Modules/Time/Services/LeaveReportService.php`
  - `backend/app/Modules/Time/Services/TravelService.php`
  - `backend/app/Modules/Time/Http/Controllers/LeaveController.php`
  - `backend/app/Modules/Time/Http/Controllers/LeaveAdminController.php`、`LeaveOnBehalfController.php`（执行前 grep 确认）
  - `backend/app/Modules/Time/Http/Controllers/AttendanceOpsController.php`
  - `backend/app/Modules/Time/Http/Controllers/AttendanceRecordController.php`、`AttendanceController.php`、`AttendanceClosingController.php`（按实际 scope 使用）
  - `backend/app/Modules/Time/Http/Controllers/OvertimeRequestController.php`
  - `backend/app/Modules/Time/Http/Controllers/TravelController.php`
  - `backend/app/Modules/Time/Http/Controllers/TravelExpenseController.php`
  - `backend/app/Modules/Time/Http/Controllers/TravelReportController.php`
- Tests:
  - Add: `backend/tests/Feature/Time/TimeOrgUnitScopeTest.php`（真实 `CapabilityAuthorizer`/`TimeActorBridge`，不只用 `TimeTestAuthorizer`）
  - Modify: `backend/tests/Feature/Time/OvertimeApprovalAuthorizationTest.php`、`TravelProjectionQueueTest.php`、`TravelPolicyExpenseTest.php`、`TravelRequestFilterTest.php`、`TravelReportTest.php`、`LeavePolicyAndOnBehalfTest.php`、`AttendanceOperationsTest.php`
  - Modify fixtures: `backend/tests/Support/Time/TimeTestCase.php`、`TimeTestFixtures.php`、`FakeTimeActorResolver.php`、`TimeHttpTestCase.php`、`PlatformScenario.php`（仅构造兼容）

#### Current Behavior

`TimeActorBridge::resolve()` 取 `PrincipalAuthorityReader::grants($principal, $businessDate)` 的全部 capabilities/anchors，`scope()` 只要出现 `ORG_UNIT`/`ORG_SUBTREE`/`COMPANY` 或 `time.attendance.manage`/`time.leave.admin` 就返回 `COMPANY`；否则 `MANAGED`（若 managedEmploymentIds 非空且 grant 含 MANAGED）或 `SELF`。`TimeActor` 只有单一全局 `scope` 字段，`canReadEmployment()` 对 `COMPANY`/`HR`/`ADMIN` 恒 true。结果：仅 ORG_UNIT(3) 的考勤/请假只读角色能读组织 4 员工、`scope=all` 全公司、跨组织写与导出。

#### Change

1. **按能力解析范围**：`TimeActorBridge::resolve()` 以 `PrincipalAuthorityReader::grants()` 的每个 grant 的 `capability` 与 `anchor_type`/`anchor_id` 计算该能力的有效 employment 范围，不再汇总成单一全局 scope：
   - `COMPANY`：该能力公司级；仅明确持有该能力的 COMPANY grant 才返回全公司，且不得由 ORG_UNIT/ORG_SUBTREE 推导。
   - `SELF`：`PersonEmploymentDirectory::employmentIdsForUser($userId, $businessDate)`（或 Time 当前 `employmentId`，与既有语义对齐，不能用 userId 调 employment 方法）。
   - `MANAGED`：核对 `PersonEmploymentDirectory::managerEmploymentIds(int $userId, string $date)` 与 `PeopleDirectory::managedEmploymentIds(int $employmentId, string $on)` 的入参语义，选正确契约，不能混用。
   - `ORG_UNIT`：`employmentIdsForOrgUnits([$anchorId], $businessDate)`。
   - `ORG_SUBTREE`：`OrganizationScopeDirectory::descendantOrgUnitIds($anchorId)` → `employmentIdsForOrgUnits($unitIds, $businessDate)`。
   - 多个 grant OR 并集；同一能力若有 COMPANY 与 ORG_UNIT，允许并集但只有 COMPANY 才为公司全量；无范围=空集（fail-closed）。
   - `CASE`/`PAYROLL_RUN` 不折成公司范围；时间审批等按具体对象/Case 授权另行处理。
2. **TimeActor 契约**：新增按能力获取可读/可写 employment 范围的方法（如 `employmentScopeFor(string $capability): ?array`，`null` 仅表示明确 COMPANY，空数组表示无范围），或等价的能力→范围映射；`canReadEmployment()` 接受能力上下文或保留默认最窄行为。保留旧构造参数默认值让既有测试夹具可迁移；所有生产消费者不得再靠单一 `scope` 决定范围。
3. **消费者改造**：
   - `TimeRequestScope::employment()/subjectEmployment()/canReadCompanyScope()` 用能力范围判定；范围外 `NotFoundOrForbiddenException`（404，不泄露存在性）；非 SELF 管理操作必须显式 subject，不默认回退为操作者自己。
   - `AttendanceRecordQuery::applyEmploymentScope()/assertEmploymentInScope()`、`AttendanceOpsService::applyScheduleScope()`、`LeaveReportService`、`LeaveController`（requests/balances/`scope=all`）、`LeaveAdminController`/`LeaveOnBehalfController`、`OvertimeRequestController::teamScope()/confirm()/approve()`、`TravelController::index()/show()/employmentScope()`、`TravelService::approve()/requestQuery()/listRequests()`、`TravelExpenseController`、`TravelReportController` 全部改为按对应能力范围过滤/断言；`scope=all` 仅在对应能力有 COMPANY 时全量，否则限定范围；无范围时返回空/404，绝不放大。
   - 所有读、写、导出、考勤月结/设备/班次/请假余额与申请路径统一使用能力范围；`TimeTestAuthorizer` 等 fake 需补齐能力范围语义或改用真实 `CapabilityAuthorizer` 测真实路径。
4. **与 BUG-0154 衔接**：差旅审批在 Step 6e 使用本步的 `time.travel.approve` 能力 employment 范围校验目标员工；本步只保证 `TimeActor` 能力范围正确。
5. 不改变 Workflow 状态机、考勤计算、请假余额/加班计算等业务算法。

#### Reason

`TimeActorBridge` 把任意组织/管理能力折叠成 COMPANY 是 P1 跨组织越权根因。只有按能力+anchor 得到真实 employment 范围并在所有消费者使用，才能同时修 BUG-0155、为 BUG-0154 提供正确审批范围，并避免同一用户在不同能力/锚点间互相放大。

#### Risk

- 影响面大：所有 Time Feature 测试与多个 fake/actAs 夹具；需要兼容构造方式或集中更新，避免测试只因夹具缺字段而失真。
- `SELF`、`MANAGED` 语义需核对 actor employment 与 userId 两种契约，混用会导致错误范围。
- 必须确保 `COMPANY` 仍只来自 COMPANY grant；不能因某能力出现 `ORG_SUBTREE` 就把其他能力放大。
- 绩效/差旅/考勤报表的 `department_id`/`org_unit_id` 过滤与授权范围取交集，空集不能退化成全量。

#### Verification

- 新增真实角色测试（模拟报告 `AI_TIME_O3C_*`：`time.attendance.read`/`time.leave.read` 均 `ORG_UNIT(3)`）：
  - `GET /v1/time/attendance/records` 仅返回组织 3 及子树员工；`employment_id=1008`（组织 4）返回 404（对象不可见，不泄露存在性）；`leave/balances?employment_id=1008` 返回 404；`leave/requests?scope=all` 仅授权范围。
  - 加班、差旅、考勤导出、班次、考勤运维写操作同样验证；ORG_UNIT 不可通过任何导出/`scope=all` 取得全公司。
  - 同一用户：attendance 为 ORG_UNIT(3)、travel 为 MANAGED 时，travel 仅下属、attendance 仅组织 3，互不放大；COMPANY 管理员回归全量；SELF 仅本人；MANAGED 仅下属。
- 运行 Time 全部受影响 Feature 测试及 `backend/tests/Feature/Time`；真实 MySQL/HTTP 复演 `batch16`/`batch17` 的 `TIME3-*`/`TIME4-*` 场景（若环境可用）。

---

### Step 4: BUG-0149 合同生命周期授权日期与业务生效日期分离

#### Target

- Modify: `backend/app/Modules/People/Http/Controllers/ContractLifecycleController.php`
  - `amend()`（约 174）、`terminate()`（约 204）、`activate()`（约 236）、`projectMutation()`（约 374–387）、`exportContracts()`/`contracts()`
- Modify: `backend/app/Modules/People/Contracts/ContractFieldPolicy.php`
  - `effectiveProfile()`（约 195–207）与调用方
- Tests:
  - Modify: `backend/tests/Feature/People/ContractLifecycleTest.php`
  - Modify/Regression: `MultiRoleContractAuthorityTest.php`、`ContractWorkspaceTest.php`、`ContractAgreedTermsTest.php`、`ContractVersionAppendTest.php`

#### Current Behavior

`ContractLifecycleController::amend()`/`terminate()`/`activate()` 先以 `businessDates->today()` 调 `ContractAccess::contract()` 做入口授权，但闭包内最终 `projectMutation(..., (string)$data['effective_date'/'effective_from'])`；`projectMutation()` 将该未来日期传给 `ContractFieldPolicy::project()`/`projectSnapshot()` → `effectiveProfile($principal, $contract, 'people.contract.read', $asOf)` → `grants($principal, $asOf)` 与 assignment/manager 的 `$asOf` 判断。操作者绑定在该未来日已过期时无覆盖 grant → profile null → `project()` 抛 `NotFoundOrForbiddenException` 404；写入在事务中因此回滚。

#### Change

1. `projectMutation()` 的授权/字段可见性评估统一使用操作当天的公司业务日 `businessDates->today()->value()`（与入口 `ContractAccess` 一致），不再传入 `effective_date`/`effective_from`；业务生效日仅保留在合同版本记录/领域规则/响应业务字段中。
2. `ContractFieldPolicy` 明确区分“授权评估日”与领域投影/生效日：`effectiveProfile()` 的 grants、employment/manager/assignment 查询继续使用授权评估日；`project()`/`projectSnapshot()` 如共用 `$asOf` 参数，拆成独立参数或保证调用方传入授权评估日，避免列表/历史/导出调用点混用。检查 `projectHistory()`/`amendments()`/`terminate()`/`activate()` 所有调用。
3. `exportContracts()`/`contracts()` 的 `as_of` 是列表/导出业务查询日，不直接改成今天；仅保证其内部字段投影的授权日期与业务查询日语义正确，不破坏合同列表 `as_of` 行为。
4. 确认服务写入与投影在事务/响应顺序安全：若投影仍可能抛异常，应让整个 mutation 事务回滚或确保不出现“已落库但 404”的分裂；不改合同生命周期状态机与版本追加规则。
5. 不修改 `ContractAccess` 的多锚点允许逻辑；若其 `constrain` 直接/fallback 路径受 Step 1 影响，回归确认。

#### Reason

授权窗口判断必须基于“操作者在操作时点的有效授权”，合同业务生效日是领域数据。两者混用使合法未来日期操作被误判为无权限并回滚，也影响同绑定窗口下的管理员/HR 一致性。

#### Risk

- `ContractFieldPolicy` 可能被其他路径（列表/历史/投影）调用，需逐一确认授权评估日语义，避免把列表 `as_of` 查询条件误替换。
- 若入口与退出投影日期不一致，需确认幂等重放/审计/版本响应字段不改变。
- 未来生效日的合同版本/到期计算不变；不得放宽字段 ceiling 或 anchor 规则。

#### Verification

- 测试：主体绑定 `valid_to=2027-01-15`、合同 ACTIVE；以 `2027-06-30` 调 `terminate`/`amend`/DRAFT `activate`：200/201 或被业务规则明确拒绝的 422，但不得 404；HR 对照成功；无路由能力仍 403、范围外合同仍 404；DB 合同状态/位置/版本/审计与预期一致。
- 回归：`ContractLifecycleTest`、`ContractWorkspaceTest`、`ContractAgreedTermsTest`、`MultiRoleContractAuthorityTest`、`ContractVersionAppendTest`；带 `as_of` 的合同列表/历史/导出不回归。
- 真实 API 复演报告 `BUG-0149` 场景（若环境可用）。

---

### Step 5: BUG-0150 公告定时发布 MFA 姿态（解除 BUG-0124 阻塞）

#### Target

- Modify: `backend/app/Modules/Engagement/Services/NoticePublicationScheduler.php`
  - `sameHumanActor()`（约 371–381）、`schedule()`、`cancel()`（必要时）
- Inspect/verify (no second scheduler): `backend/app/Modules/Engagement/Services/QueueNoticePublicationDispatcher.php`、`backend/app/Modules/Engagement/Jobs/PublishScheduledNoticeJob.php`、`backend/routes/console.php`、`deploy/compose/docker-compose.yml`（`php-worker` 运行 `queue:work redis`，`php-scheduler` 运行 `schedule:work` 但目前无任务）
- Tests:
  - Modify: `backend/tests/Feature/Engagement/NoticePublicationSchedulerTest.php`
  - Add/Modify: 真实登录（非 `TestPrincipal`）MFA disabled/enabled 测试
- 前端/集成回归：`frontend/src/modules/reporting/components/noticeApi.ts` 相关测试（如 `NoticeReadSchedule.spec.ts` 存在则运行）；公告 publication worker 真实执行路径

#### Current Behavior

`sameHumanActor($authenticated, $initiator)` 无条件要求 `userId`/`authVersion`/`sessionId` 一致且双方 `hasMfa()`；`SessionManager::issue()` 密码登录固定 `mfa_verified=false`；默认 `config('iam.mfa.enabled')=false`。MFA 关闭时路由 `mfa.enrolled`/`mfa.step-up` 放行，但 `NoticePublicationScheduler::schedule/cancel` 内 `sameHumanActor` 失败并抛 `NotFoundOrForbiddenException` 404，intent 不创建、审计不写，BUG-0124 被阻塞。

#### Change

1. 修改 `sameHumanActor()`：**始终**校验真实 human session 一致性（`userId`、`authVersion`、非空且相等的 `sessionId`）；仅当 `(bool) config('iam.mfa.enabled') === true` 时额外要求 `$authenticated->hasMfa() && $initiator->hasMfa()`。MFA 开启时不得放宽；MFA 关闭时不再要求永远为 false 的 `mfa_verified`。
2. 保留 `schedule()`/`cancel()` 的审批状态、授权证据、captured binding 有效期、审计、intent 幂等与 after-commit dispatch 行为；MFA 开启未 step-up 仍由中间件/业务返回 403。
3. 不修改 `config/iam.php` 默认值，不强制 MFA，不改 `SessionManager` 普通登录语义。
4. 前端 `noticeApi.ts`/公告页面现有 UI 保持不变；仅在需要展示时确认 403（无权限/未 step-up）与 404（对象不存在）文案与后端一致。
5. 验证真实 worker：仓库没有需要注册的 scheduler task；`schedule()` 通过 `QueueNoticePublicationDispatcher::dispatch()` 的 `DB::afterCommit` + `Queue::later()` 投递 `PublishScheduledNoticeJob`，由 `php-worker` 的 `queue:work redis`（或本地对应 queue driver）执行。验证必须使用真实队列消费（非 `Queue::fake()`）确认 SCHEDULED intent 到点执行 `NoticePublicationScheduler::run()` → 通知/审计/回执；若真实队列环境不可用，记录 `BLOCKED/NOT RUN`，不得以 fake dispatch 代替。
6. 特别验证 `authorization_valid_until`/`planned_publish_at` 边界：未来排期超过操作者绑定有效期时按既有“captured evidence 过期不可执行”语义处理并在测试/文档明确；本次不改变该安全语义，只修 MFA 姿态。

#### Reason

业务层要求与部署 MFA 姿态冲突，导致默认配置下公告定时发布不可用。以配置为单一事实源：关闭时不强求 MFA，开启时保留强要求，才能既恢复功能又不削弱安全姿态。

#### Risk

- MFA 关闭时仅靠 sessionId/userId/authVersion 保证 same-human；必须确认这些字段来自真实服务器会话且不可伪造。
- MFA 开启测试需要真实/模拟 step-up session 状态，不能把测试 principal 的 `mfa=true` 当成真实登录证据。
- worker 真实运行依赖队列/数据库环境；若不可用须记 `BLOCKED/NOT RUN`，不得把 FakeJob 当真实闭环。

#### Verification

- 测试：
  - MFA disabled（默认 `config('iam.mfa.enabled', false)`）：真实密码登录会话（`SessionManager::issue`/真实登录端点）创建公告→提交→审批→`POST /schedule` 201 生成 SCHEDULED intent；`POST /schedule/cancel` 200；审计与幂等重放正确。
  - MFA enabled：未 step-up 的 schedule/cancel 返回 403；完成 step-up 后成功；`sameHumanActor` 的 userId/authVersion/sessionId 校验保持。
- `NoticePublicationSchedulerTest` 全部既有测试通过。
  - 真实 worker（`queue:work` 消费延迟 `PublishScheduledNoticeJob`）到点发布：DB intent `EXECUTED`、notice `PUBLISHED`、审计与通知 receipt；`schedule:list` 不存在任务不应被误判为缺陷。
  - 浏览器端公告定时发布 UI 闭环（BUG-0124）：schedule/cancel 按钮与状态反馈；若前端环境不可用记录 `NOT RUN`。

---

### Step 6: 多锚点路由/控制器与读投影族

> 依赖 Step 1（范围派生）与 Step 3（Time 范围）；各子步可独立验证，但都必须更新 Changed Files/Execution Log。

#### Step 6a: BUG-0157 员工目录/生命周期/合同导出

##### Target

- Modify: `backend/app/Modules/People/Http/Controllers/EmployeeController.php`
  - `assertDirectoryRead()`（约 314–320）及 `index()`/`export()`/`show()`
- Modify: `backend/app/Modules/Lifecycle/Http/Controllers/LifecycleController.php`
  - `cases()`、`showCase()`、`onboardingChecklist()`（约 237–290）及其他 `assertAllows(..., AnchorRef::company(), ...)` 读取/写入入口按能力范围确认
- Modify: `backend/app/Modules/Lifecycle/Services/LifecycleCaseListService.php`
  - `paginate()`/`intentQuery()`（约 226–252）按 employment 范围过滤 `LifecycleIntent`
- Modify: `backend/app/Modules/Lifecycle/Services/LifecycleProjectionService.php`
  - `detail()`/`onboardingNames()`/`checklistForEmployment()` 范围校验
- Modify: `backend/routes/api.php`（约 384–386 合同导出路由）
- Modify: `ContractLifecycleController` / `ContractLifecycleService::visibleEmploymentIds()`（仅导出路径能力/范围衔接）
- Tests:
  - Modify: `backend/tests/Feature/People/EmployeeCrudTest.php`、`EmployeeExportTest.php`、`ContractLifecycleTest.php`、`MultiRoleContractAuthorityTest.php`
  - Modify: `backend/tests/Feature/Lifecycle/LifecycleCaseListTest.php`、`LifecycleAuthorizationTest.php`
  - Add: `backend/tests/Feature/Lifecycle/LifecycleOrgScopeTest.php`

##### Current Behavior

- `EmployeeController::assertDirectoryRead()` 只允许 `people.employee.read` 的 COMPANY 或 MANAGED anchor → HR_SPECIALIST ORG_UNIT 403；而 `AsOfEmployeeQuery` 已调用 `authorizer->constrain()`、`show()` 已有 `constrain(Employment::query()->whereKey(...))`。
- `LifecycleController::cases()/showCase()/onboardingChecklist()` 只调 `assertAllows($principal, 'lifecycle.case.read', AnchorRef::company(), today)`；`LifecycleCaseListService::paginate()` 接收 `Principal` 但未按 `employment_id`/`result_employment_id` 过滤 `LifecycleIntent`；`LifecycleProjectionService::detail()` 直接查 `LifecycleIntent` + Workflow 投影，无 Case employment 范围校验。
- `GET /employments/contracts/export` 路由硬编码 `capability:people.contract.export,COMPANY` → HR_SPECIALIST 403；`ContractLifecycleService::visibleEmploymentIds()` 已对 Employment 做 `constrain` 并 fallback Assignment，控制器已有按 principal 的字段投影。
- `HR_SPECIALIST` 模板同时拥有 `people.contract.read`/`manage`/`export`、`people.employee.read`、`lifecycle.case.read` 等 ORG_UNIT。

##### Change

1. `EmployeeController::assertDirectoryRead()`：允许 `people.employee.read` 的 COMPANY、MANAGED、ORG_UNIT、ORG_SUBTREE（通过 `Authorizer::allows()` 相应 anchor 或 `permits` + 后续 `constrain`；不得放行 SELF/无 grant 的管理目录请求）。保持 `index()`/`export()` 的 `AsOfEmployeeQuery` 行过滤与 `show()` 的 `constrain` 可见性判定；范围外详情 404。
2. Lifecycle 读取：
   - `cases()`/`showCase()`/`onboardingChecklist()` 使用 `lifecycle.case.read` 的真实多 anchor 授权范围，移除仅 `AnchorRef::company()` 的门禁；使用 Step 1 的 `Authorizer::constrain` 对 `Employment`/`LifecycleIntent` 或 `PersonEmploymentDirectory` 派生范围（不新增第二授权器）。
   - `LifecycleCaseListService::paginate()`/`intentQuery()` 限制 `employment_id` 在授权范围（`result_employment_id` 同样处理）；`secondmentRows`/`matchingEmploymentIds` 不得绕过范围。COMPANY 全量、ORG_UNIT/ORG_SUBTREE/MANAGED 仅授权范围、无范围返回空。
   - `LifecycleProjectionService::detail()` 对 `LifecycleIntent` 的 `employment_id`/`result_employment_id` 范围校验，范围外抛 `NotFoundOrForbiddenException`；`onboardingNames()` 不为范围外 Case 拉取敏感姓名。
3. 合同导出路由：将 `GET /employments/contracts/export` 中间件从 `capability:people.contract.export,COMPANY` 改为正确多 anchor 门禁（裸 `capability:people.contract.export` + 控制器检查，或与能力目录一致的锚点）；`exportContracts()`/`contracts()` 必须按 `people.contract.export` 计算 `visibleEmploymentIds()`（当前 `visibleEmploymentIds()` 固定使用 `people.contract.read` 需改为接收 capability 参数：列表传 `people.contract.read`，导出传 `people.contract.export`，字段投影仍使用 `ContractFieldPolicy`），导出仅含授权组织合同；范围外对象返回 404，无路由能力返回 403。
4. 不改 HR_ADMIN COMPANY 行为；不把 HR_SPECIALIST 降为 COMPANY。

##### Reason

`HR_SPECIALIST` 的 ORG_UNIT 是模板与能力目录的合法设计，但入口守卫和查询未按组织范围处理；入口允许该锚点并让服务层真正约束行，既修 403 又防止扩大访问。

##### Risk

- Lifecycle 读取还包括 secondment 投影与 onboarding checklist；遗漏任一读模型会继续泄露。
- 合同导出同时依赖 read/export 能力与字段策略；需核对 OpenAPI `x-capability`、路由 middleware 和 `capability:audit` 一致。
- 导出按 `people.contract.export` 计算范围后，`contracts()` 列表仍须使用 `people.contract.read`，不能相互串用；需补“有 export 无 read / 有 read 无 export”的边界测试与字段 ceiling 断言。
- 直接放宽 `assertDirectoryRead` 时若漏掉 `constrain` 会造成全公司泄露，必须同时补负向测试。

##### Verification

- HR_SPECIALIST（ORG_UNIT(1)）：
  - `GET /v1/employees?as_of=...` 200 仅含组织 1；`GET /v1/employees/{outOfScope}` 404；
  - `GET /v1/lifecycle/cases?kind=all` 仅授权范围；`GET /v1/lifecycle/cases/{outOfScope}` 404；`onboarding-checklist` 范围外 404；
  - `GET /v1/employments/contracts/export` 200 CSV 仅授权组织合同。
  - HR_ADMIN 全量；无路由能力 403，范围外对象 404。
- 合同导出能力测试：HR_SPECIALIST/ORG_UNIT 有 `people.contract.export` 时导出成功且仅含授权组织；仅有 `people.contract.read` 无 export 时 403；仅有 export 无 read 时导出按 export 范围执行但字段不超出 `ContractFieldPolicy` ceiling（按现有字段 schema）。
- 回归 `EmployeeCrudTest`、`EmployeeExportTest`、`ContractLifecycleTest`、`LifecycleCaseListTest`、`LifecycleAuthorizationTest`；真实 API 复演 BUG-0157 四请求。

---

#### Step 6b: BUG-0151 招聘需求创建/导出/更新/关闭多锚点

##### Target

- Modify: `backend/routes/api.php`（约 1186–1202）
  - `/requisitions/export`、`POST /requisitions`、`PATCH /requisitions/{id}`、`POST /requisitions/{id}/close` 去掉硬编码 `,COMPANY`
- Modify: `backend/app/Modules/Talent/Http/Controllers/RecruitmentController.php`
  - `requisitions()`/`exportRequisitions()`/`storeRequisition()`/`updateRequisition()`/`closeRequisition()`/`allow()`/`validateOwnerEmployment()` 范围复核
- Tests:
  - Modify: `backend/tests/Feature/Talent/RequisitionCreateResponseTest.php`、`RequisitionOwnerCloseTest.php`、`Step42RecruitmentScopeBoundaryTest.php`、`RecruitmentWorkspaceTest.php`
  - Add: `backend/tests/Feature/Talent/RecruitmentOrgUnitScopeTest.php`

##### Current Behavior

`routes/api.php` 导出/创建/更新/关闭需求路由硬编码 `capability:recruitment.requisition.export,COMPANY` / `manage,COMPANY`，`RequireCapability` 精确匹配 anchor 导致 `RECRUITER`(ORG_UNIT) 在控制器前 403；控制器 `storeRequisition()` 已对请求 `org_unit_id` 调 `allow(..., AnchorRef::orgUnit(...))`；`updateRequisition()`/`closeRequisition()` 已对现有 `org_unit_id` 和新目标 org 调 `allow`；`exportRequisitions()` 对 `org_unit_id` 按 `recruitment.requisition.read` 做 `constrain`（导出能力/读取能力组合需核对 OpenAPI 与能力目录）。

##### Change

1. 移除上述路由的 `,COMPANY` 锚点硬编码，保留 `capability:recruitment.requisition.manage` / `export`（及读导出所需组合，按现有设计/契约确认）作为 feature gate；确保控制器对每个写/导出请求执行具体范围检查，不能在移除路由锚点后变成任意人可用。
2. `storeRequisition()`：保留目标 `org_unit_id` 的 `allow`（支持 ORG_UNIT、ORG_SUBTREE、COMPANY）；`validateOwnerEmployment()` 保持 owner 在授权阅读/管理范围内。
3. `updateRequisition()`/`closeRequisition()`：对现有需求 `org_unit_id` 做 `recruitment.requisition.manage` 的 `allow`；修改目标 `org_unit_id` 时同时校验新目标；范围外对象返回 404（保持当前 `allow` 抛 `AuthorizationException` 的路径在范围外统一转 404 或按现有契约实现并在测试固定，不保留二义）。
4. `requisitions()`/`exportRequisitions()`：列表使用 `recruitment.requisition.read` 的 `constrain`；导出确认使用正确能力（若 OpenAPI/能力目录定义导出需要 `recruitment.requisition.export`，则导出查询使用该能力约束或同时验证 read/export，最终行集不超出 RECRUITER ORG_UNIT 范围）；CSV 仅含授权组织需求。
5. 不降级 `RECRUITER` 模板，不改 `CapabilityCatalog` 的合法锚点集合。

##### Reason

模板与能力目录允许 ORG_UNIT，路由却硬编码 COMPANY，造成合法角色被路由层拒绝。入口只应做 feature gate，实际资源范围由 `Authorizer` 的行范围或具体资源 `allow()` 决定。

##### Risk

- 移除 `,COMPANY` 后若导出/创建遗漏控制器 `allow`/`constrain` 会扩大访问；负向测试必须先红后绿。
- 导出路由当前同时挂 export 与 read 两个 capability middleware；改为裸能力/正确锚点后需与 OpenAPI `x-capability`、action manifest 和 `capability:audit` 同步。
- `updateRequisition` 改 `org_unit_id` 时需同时校验原目标和新目标。

##### Verification

- RECRUITER（ORG_UNIT(1)）：
  - `GET /v1/recruitment/requisitions` 200 仅授权组织；
  - `GET /v1/recruitment/requisitions/export` 200 CSV 仅授权组织；
  - `POST /v1/recruitment/requisitions` 本组织 201；其他组织 404；
  - `PATCH`/`close` 本组织成功、范围外 404；改到范围外组织拒绝；owner 范围外拒绝。
  - HR_ADMIN(COMPANY) 原有行为不变。
- 运行招聘相关 Feature 测试子集与 OpenAPI/actions 门禁；真实 API 复演 `BUG-0151`。

---

#### Step 6c: BUG-0152 培训报表范围与反馈锚点

##### Target

- Modify: `backend/routes/api.php`（约 1405–1422）
  - `training.feedback.manage`、`training.record.read`、`training.report.read` 路由锚点对齐
- Modify: `backend/app/Modules/Talent/Http/Controllers/TrainingController.php`
  - 注入 `Authorizer`/Principal 解析；`feedback()`、`storeFeedback()`、`records()`、`exportRecords()`、`reports()`、`report()`
- Modify: `backend/app/Modules/Talent/Services/TrainingLifecycleService.php`
  - `feedback()`、`records()`、`exportRecords()`、`reports()` 接受并应用授权 employment 范围/受限 ID 集
- Modify: `backend/app/Modules/Talent/Services/TrainingService.php`
  - `report()` 接受范围/受限数据
- Tests:
  - Modify: `backend/tests/Feature/Talent/TrainingLifecycleTest.php`、`TrainingLifecycleWritesTest.php`、`TrainingWorkspaceTest.php`
  - Add: `backend/tests/Feature/Talent/TrainingManagerScopeTest.php`

##### Current Behavior

- `GET/POST /training/feedback` 固定 `capability:training.feedback.manage,COMPANY` → `LINE_MANAGER` MANAGED 403；`training/records`/`records/export` 固定 `,COMPANY`；`training/reports`/`report` 裸能力。
- `TrainingController` 各方法直接调用 service，无 Principal；`TrainingLifecycleService` 全表聚合 `TrainingPlan`/`TrainingEnrollment`/`TrainingCheckin`/`TrainingFeedback`；`TrainingService::report()` 无范围。
- 数据模型：`TrainingEnrollment`/`TrainingFeedback`/`TrainingCheckin` 有 `employment_id`；`TrainingSession` 有 `plan_id`/`course_id`/`program_id`；`TrainingPlan`/`TrainingCourse` 无 employment/org 列，需经 enrollment/session 派生。

##### Change

1. 路由锚点：`training.feedback.manage` 去掉 `,COMPANY`（裸能力或与 `CapabilityCatalog` 一致的多 anchor 门禁）；`training.record.read` 对 `records`/`records/export` 同样处理，确保 `CapabilityAuthorizer` 合法锚点（MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY）不被中间件拒绝；控制器/服务执行行范围。若需核对 `CapabilityCatalog` 允许锚点，按已发布目录与模板执行，不改模板降权。
2. `TrainingController` 注入 `Authorizer` 并解析 `Principal`：
   - `feedback()`：`enrollment_id` 若提供，先校验其 `employment_id` 在授权范围；否则只返回范围内 feedback；范围外返回 404。
   - `storeFeedback()`：命令/事务内校验目标 enrollment 的 `employment_id` 在 `training.feedback.manage` 授权范围，再创建；范围外拒绝，不写审计。
   - `records()`/`exportRecords()`：指定 `employment_id` 范围外拒绝；无 `employment_id` 时只返回/导出授权范围记录；导出审计字段/行数只反映授权范围。
   - `reports()`/`report()`：无 `plan_id`/`program_id` 时仅聚合可见计划；指定计划时若无可见 enrollment/session，按现有契约返回空或 404（统一并测试）；所有计数（enrolled/completed/study_minutes/feedback avg）不得包含范围外 enrollment/checkin/feedback。
3. 服务层：
   - 用 `Authorizer::constrain(TrainingEnrollment::query(), $principal, 'training.report.read'/'training.record.read'/'training.feedback.manage', $asOf)` 获取受限 enrollment ID 集，再驱动 `TrainingCheckin`/`TrainingFeedback`/`TrainingSession` 聚合；不得尝试对无列 Plan/Course 直接 constrain 出 `org_unit_id`（Step 1 fail-closed 阻止）。
   - `TrainingLifecycleService::records/reports` 与 `TrainingService::report` 公开方法签名兼容已有调用方（可选范围/Principal 参数由 controller 传入），禁止默认全量作为无范围回退；生产路径必须传入范围。
   - 当计划无任何可见 enrollment/session 时，不得泄露全公司 totals；按报告 BUG-0152 验收（LINE_MANAGER 不返回全公司 2 计划全量课程/费用/人数；只返回对其下属有数据的计划或范围内聚合，不泄露公司级未授权计数）。实现前核对现有 UI/契约对“无数据计划”的期望并保持契约一致。
4. `LINE_MANAGER`(MANAGED) feedback 入口不再 403 且仅操作/读取下属 enrollment；HR/TRAINING_ADMIN COMPANY 全量不变；范围外 `/training/feedback?enrollment_id=...` 固定返回 404（不泄露存在性；若既有契约已固定为 403 则保留 403 并测试），`POST` 不写库。
5. 不改培训业务规则、预算/费率计算、考试/签到逻辑。

##### Reason

培训读聚合是全公司全表，且反馈入口锚点与角色模板冲突；需要在统一授权范围内派生 enrollment/feedback/checkin 范围，才能同时修“合法经理 403”和“全公司泄露”。

##### Risk

- 培训计划/课程/场次无 employment 列，派生关系需正确处理 session 直接挂 plan 与通过 course 挂 plan 两条路径（`reports()` 已按二者取 sessionIds）；限制 enrollment 后不能改变 `studyMinutes`/`feedback avg`/`completion` 的业务算法公式。
- 指定 `plan_id` 但无可见数据时返回空集还是 404 会影响既有测试与 UI；需按能力范围与 OpenAPI 现有错误集统一并测试。
- `training.record.read`/`training.feedback.manage` 的 anchor 列表要核对；不能改角色模板绕过。

##### Verification

- LINE_MANAGER（MANAGED，下属 2/3）：
  - `GET /training/feedback` 200 且仅下属反馈；`GET /training/feedback?enrollment_id=<非下属>` 404；
  - `POST /training/feedback` 对下属 enrollment 201，对非下属 404 且 DB 无新增；
  - `GET /training/reports`、`GET /training/report`、`GET /training/records`、`GET /training/records/export` 仅含下属数据，计数/统计不含范围外；不得出现全公司 totals（按验收断言）。
  - COMPANY 管理员全量不变；范围外 `employment_id` 404；`training.feedback.manage` 原 403 消失。所有状态码以 OpenAPI/控制器既有异常约定为准并同步测试，不保留二义。
- 回归 `TrainingLifecycleTest`、`TrainingLifecycleWritesTest`、`TrainingWorkspaceTest`；真实 API 复演 BUG-0152。

---

#### Step 6d: BUG-0153 绩效目标/反馈/校准/报表范围

##### Target

- Modify: `backend/app/Modules/Talent/Http/Controllers/PerformanceCycleController.php`
  - `goals()`、`storeGoal()`、`feedback()`、`storeFeedback()`、`calibrations()`、`storeCalibration()`、`reports()`
- Modify: `backend/app/Modules/Talent/Services/PerformanceCycleService.php`
  - `goals()`、`feedback()`、`calibrations()`、`reports()` 接受/应用授权范围；`createGoal()`、`createFeedback()`、`calibrate()` 写前范围校验
- Tests:
  - Modify: `backend/tests/Feature/Talent/PerformanceCycleTest.php`、`PerformanceWorkspaceTest.php`、`PerformanceResultSnapshotTest.php`
  - Add: `backend/tests/Feature/Talent/PerformanceManagerScopeTest.php`

##### Current Behavior

- 路由 `GET /performance/goals`、`GET/POST /performance/feedback`、`GET /performance/calibration`、`GET /performance/reports` 为裸能力门禁；`LINE_MANAGER` 持 MANAGED 的 `performance.goal.manage`/`feedback.manage`/`calibration.manage`/`report.read`。
- `goals()`/`feedback()`/`calibrations()`/`reports()` 直接调 service，无 Principal；service 全表 `get()`/聚合。`results()`/`cycles()` 已有正确 `Authorizer::constrain(PerformanceReview::query(), ...)` 模式。
- 模型：`PerformanceGoal.employment_id`；`PerformanceFeedback.from_employment_id`/`to_employment_id`；`PerformanceCalibration.review_id` → `PerformanceReview.employment_id`；`PerformanceReview.employment_id`。
- 写路径 `createGoal()`/`createFeedback()`/`calibrate()` 对目标 employment/review 无范围校验。

##### Change

1. 控制器所有读取与写入解析 `Principal` 和 `$asOf`，按能力使用 `Authorizer::constrain` 或服务层范围过滤：
   - `goals()`：`PerformanceGoal` 有 `employment_id`，按 `performance.goal.manage` 授权 scope 约束（Step 1 派生路径）。
   - `feedback()`：按 `to_employment_id`（被评价人）可见范围约束，同时核对 `from_employment_id`（评价人）是否仅用于写入/匿名保护，避免以 `from` 放大；由控制器对授权 employment 集或受约束的 `PerformanceReview` 构造查询，不在通用 Authorizer 中猜列。
   - `calibrations()`：先按 `performance.calibration.manage`/`performance.report.read` 获取受限 `PerformanceReview` ID/employment 范围，再约束 `PerformanceCalibration.review_id`；不能全表读校准。
   - `reports()`：只聚合授权范围内 cycles/reviews/snapshots/calibrations；无范围返回空，COMPANY 全量。
   - `storeGoal()`/`storeFeedback()`/`storeCalibration()`：写前校验目标 `employment_id`/`to_employment_id`/`review_id` 在对应能力范围；范围外 404 且不写库/审计。校准前确认目标 review employment 在授权范围。
2. 复用 `cycles()`/`results()` 已有 `Authorizer::constrain(PerformanceReview::query(), ...)` 模式与 SELF/COMPANY 特判；不改变绩效评分、目标权重、校准业务规则。
3. 路由保持现有能力名与 OpenAPI 契约；若为多锚点权限调整 middleware，仅使其与 `CapabilityCatalog`/模板一致并在控制器做范围，不降级角色模板。
4. SELF 只读本人（沿用现有 `results()`/cycle 语义）；COMPANY 管理员全量不变。

##### Reason

绩效目标是有 employment 的业务行、反馈有双 employment 列、校准通过 review 关联，必须分别映射到同一授权范围；否则 MANAGED 经理可读全公司目标/反馈/校准/报表并越权写入。

##### Risk

- `PerformanceFeedback` 双 employment 列不能由通用 `employment_id` fallback 猜；必须明确可见语义并用测试固定，避免校准/匿名/同级反馈语义改变。
- 反馈/目标/校准写入路径也需范围校验，只修 GET 不修 POST 会继续越权写。
- `reports()` 聚合需先取受限 review/employment 再计算，不能先全表 count 再过滤；避免通过 totals 推断全公司数据。

##### Verification

- LINE_MANAGER（MANAGED，下属 2/3）：`goals`/`feedback`/`calibration`/`reports` 只返回下属数据；范围外 `employment_id`/`review_id` 固定 404（不泄露存在性）；`POST /goals`、`POST /feedback`、`POST /reviews/{id}/calibration` 对范围外目标拒绝且 DB 无新增；COMPANY 管理员全量；SELF 仅本人。
- 复演报告 `BUG-0153`：`GOAL 1002/8/2` 等泄露样本对 manager 不可见。
- 回归 `PerformanceCycleTest`、`PerformanceWorkspaceTest`、`PerformanceResultSnapshotTest`；真实 API 复演 BUG-0153。

---

#### Step 6e: BUG-0154 差旅审批多锚点授权（依赖 D4 决策）

> **门禁 D4**：`ATTENDANCE_SPECIALIST` 当前只有 `time.travel.approve` ORG_UNIT，模板无 `workflow.case.decide`（`HR_SPECIALIST` 有 CASE 动态授权）。编码前必须确认 D4 选 A/B/C：不得跳过 Workflow 授权或静默修改角色模板。若选 B（补 `workflow.case.decide` CASE 动态授权），须先经批准并在同一变更中同步 `RoleTemplateCatalog`、预置角色测试、OpenAPI 说明与 UI 权限生成物；若选 C（维持不能审批），则正向验收只覆盖 HR_ADMIN/HR_SPECIALIST/LINE_MANAGER，并在 Execution Log/报告写明 `ATTENDANCE_SPECIALIST` 差异。

##### Target

- Modify: `backend/routes/api.php`（约 883–886）
  - 移除 `POST /travel/requests/{id}/approve` 的 `capability:time.travel.approve,MANAGED` 固定锚点
- Modify: `backend/app/Modules/Time/Http/Controllers/TravelController.php`
  - `approve()`（约 330–370）、`employmentScope()`（约 396–405）
- Modify: `backend/app/Modules/Time/Services/TravelService.php`
  - `approve()` 改为接收能力/范围集合；保留 Workflow 决策与领域效果
- Tests:
  - Modify: `backend/tests/Feature/Time/TravelRequestTest.php`、`TravelPolicyExpenseTest.php`、`TravelProjectionQueueTest.php`
  - Add: `backend/tests/Feature/Time/TravelApprovalAuthorizationTest.php`

##### Current Behavior

- 路由中间件固定 `capability:time.travel.approve,MANAGED` → HR_ADMIN(COMPANY)、HR_SPECIALIST(ORG_UNIT) 在控制器前 403。
- `TravelController::approve()` 构造 `CommandDefinition(capability:'time.travel.approve', anchor: AnchorType::MANAGED)`，调用 `TravelService::approve(..., $actor->managedEmploymentIds, $actor->scope === 'COMPANY')`；`TravelService::approve()` 只检查 `$legalEntityWide || in_array($trip->employment_id, $managedEmploymentIds)`，再 `$this->workflow->decide(...)`。
- 加班审批正确模式：路由 `capability:workflow.case.decide`；控制器按具体 Case `Authorizer::allows(principal, 'workflow.case.decide', AnchorRef::case($caseId), today)`。
- 角色模板：HR_ADMIN 持 `time.travel.approve` COMPANY + `workflow.case.decide` CASE；HR_SPECIALIST 持两者 ORG_UNIT/CASE；LINE_MANAGER 持 `workflow.case.decide` MANAGED；`ATTENDANCE_SPECIALIST` 有 `time.travel.approve` ORG_UNIT，但 `RoleTemplateCatalog` 中未见 `workflow.case.decide` 授权（动态 `CASE` 授权由 `AssignedCaseAuthority` 解析）。执行前必须实测该角色是否具备 Case 授权，不能假设。

##### Change

1. 路由：`/travel/requests/{id}/approve` 改为与加班审批一致的能力门禁（如 `capability:workflow.case.decide`，或保留 `time.travel.approve` 裸能力并按实际能力目录/OpenAPI 核对）；不得保留固定 `,MANAGED`。控制器必须对具体 trip/case 校验，不得裸放行。按 D4 结论决定是否保留 `time.travel.approve` 与 `workflow.case.decide` 的双重对象校验：**工作流内部 `CaseDecisionService::decide()` 已强制 `workflow.case.decide + CASE`**，控制器不得绕过。
2. `TravelController::approve()`：
   - 加载目标 trip（不存在 404）；解析当前 `TimeActor`；
   - 按 `time.travel.approve` 的能力 employment 范围（Step 3 `TimeActor` + 目标 trip `employment_id`）确认可审批该员工；范围外固定 404（对象存在性隐藏，除非既有契约要求 403）；
   - 对实际待审批 Case 做 `Authorizer::allows($principal, 'workflow.case.decide', AnchorRef::case($caseId), $today)`（初始 Case 与待处理 change Case 都要查），与 `OvertimeRequestController` 一致；
   - `CommandDefinition` 的 capability/anchor 与路由一致，并把已解析范围传入 service。
3. `TravelService::approve()`：
   - 改为明确范围参数（如范围 employment 集 + `companyWide` 或等价），仅当目标 trip 的 `employment_id` 在授权范围内（或 COMPANY）才允许；无授权抛 `NotFoundOrForbiddenException`；
   - 保留 Case 状态检查、`workflow->decide`（内部 `CaseDecisionService` 仍校验 `workflow.case.decide` CASE 授权）、SoD/effect/幂等/审计不变；
   - 明确 `time.travel.approve` 与 workflow 决策权限并存要求，不通过改模板降权。
4. 不改 `OvertimeRequestController` 已修复行为；不改 Workflow 状态机。
5. 如实际验证发现 `ATTENDANCE_SPECIALIST` 缺动态 CASE 授权或 `AssignedCaseAuthority` 不覆盖，先按 Plan Adjustment 报告确认后再决定是否补模板，不静默扩大角色。

##### Reason

HR/专员/经理均持合法 `workflow.case.decide`/`time.travel.approve` 锚点，固定 MANAGED 阻断合法审批；按具体 Case + 目标 employment 授权与加班审批对齐，既支持多角色又保持 SoD 与范围。

##### Risk

- 差旅可能存在初始 Case 与变更 Case 多个 caseId；必须按 `TravelService` 当前逻辑对正确 decision case(s) 校验，不能只查 trip 初始 case 漏掉 change case。
- `ATTENDANCE_SPECIALIST` 有无 `workflow.case.decide`/动态 CASE 授权需要实证；若没有须在 Plan Adjustment 决策，不得静默加权。
- `TravelService::approve()` 现有 `$managedEmploymentIds` 调用方（测试或其它控制器）需兼容更新。

##### Verification

- 角色测试：
  - HR_ADMIN(COMPANY) 本公司任意待审批差旅 200，DB trip/case/decision/effect/审计正确；
  - HR_SPECIALIST(ORG_UNIT(1)) 授权组织 200，组织外 404；
  - ATTENDANCE_SPECIALIST 按 D4 实测能力矩阵（选 A/B 时 200；选 C 时按现有能力矩阵 403，并在 Execution Log/报告写明）；
  - LINE_MANAGER(MANAGED) 仅下属可审批；SELF/无 `time.travel.approve` 或 `workflow.case.decide` 403；
  - 已决 Case 409；范围外/无权限零写入、零 effect、零审计副作用；MFA/step-up 与幂等重放保持。
- 回归全部 Travel/TimeApprovalEffect 测试；真实 API 复演 BUG-0154（`demo.hr`）。

---

#### Step 6f: BUG-0158 福利查询 ORG_UNIT 验证

##### Target

- 依赖 Step 1 的 `CapabilityAuthorizer` 修复；仅在必要时 Modify `BenefitService`（查询 distinct/alias、employment 列限定）
- Tests:
  - Add/Modify: `backend/tests/Feature/Payroll/BenefitOrgUnitScopeTest.php`
  - 回归: `BenefitSelfScopeTest.php`、`BenefitVersionHistoryTest.php`、`BenefitReferencePickerTest.php`

##### Current Behavior

`BenefitService::listEnrollments()`（约 137–160）和 `listTransactions()`（约 548–575）调用 `authorizer->constrain(BenefitEnrollment::query()/BenefitTransaction::query(), $principal, 'benefit.read', today)`；表只有 `employment_id`，Step 1 之前 `constrainOrgUnits()` 生成 `org_unit_id` → SQL 500。

##### Change

- Step 1 完成后验证两方法经统一 Authorizer 返回授权 employment 范围；如存在列限定/别名问题仅做最小查询修正，不改福利业务规则；不新增福利模块自建权限判断。
- 如数据模型需要显式 employment 列映射，只通过 Step 1 统一机制/模型声明，不绕过 Authorizer。

##### Reason

BUG-0158 是 Step 1 缺失 employment 派生的直接消费者；单独验证确保福利参保/交易查询修复且不改变 SELF/MANAGED/COMPANY 语义。

##### Risk

- 福利参保/交易结果可能含关联 `plan_id`/`enrollment_id` 等敏感数据，范围外行不得因 join/聚合回显；确认分页 total 也受约束。
- 不能因修复 500 而把 `benefit.read` ORG_UNIT 变成全局可读。

##### Verification

- ORG_UNIT/ORG_SUBTREE 绑定账号：`GET /v1/payroll/benefits/enrollments`、`/transactions` 200，仅授权组织员工数据，无 `Unknown column`；范围外员工不可见；COMPANY/MANAGED/SELF 回归；SQL 日志无错误列。
- 运行 `backend/tests/Feature/Payroll` 相关测试并复演报告 `BUG-0158`。

---

### Step 7: BUG-0156 绩效指标/模板与培训计划/课程并发唯一冲突转 409

#### Target

- Modify: `backend/app/Modules/Talent/Services/PerformanceCycleService.php`
  - `createIndicator()`（约 43–64）
- Modify: `backend/app/Modules/Talent/Services/PerformanceTemplateService.php`
  - `publish()`（约 28–68）
- Modify: `backend/app/Modules/Talent/Services/TrainingLifecycleService.php`
  - `createPlan()`（约 66–95）、`createCourse()`（约 97–155）；评估同文件其他唯一冲突路径（已有 catch 模式约 192）
- Audit/Modify: `backend/app/Modules/Talent/Services/TrainingService.php::createProgram()`（`firstOrCreate`，确认并发唯一异常是否可能 500）
- Tests:
  - Add/Modify: `backend/tests/Feature/Talent/TalentConcurrencyConflictTest.php`（确定性撞唯一键，断言 409 reason、无重复行、事务回滚）
  - Modify: `PerformanceCycleTest.php`、`TrainingLifecycleTest.php`、`TrainingLifecycleWritesTest.php`
  - 真实 MySQL 8.4 并发脚本/证据（复演 `CONC-INDICATOR-DUP`、`CONC-PERF-TEMPLATE`、`CONC-TRAINING-PLAN`）

#### Current Behavior

- `createIndicator()`：事务内 `where('code')->first()` 后 `create()`；唯一键冲突抛 `UniqueConstraintViolationException` 未捕获 → 500 INTERNAL。
- `publish()`：算 `max(version)+1` 后 `create()`，唯一键 `(tenant_id, code, version)` 并发相撞未捕获 → 500。
- `createPlan()`/`createCourse()`：`exists()` 预检查后 `create()`，唯一键 `(tenant_id, code)` 并发相撞未捕获 → 500。
- 正确模式：`RecruitmentService::createRequisition()` 捕获 `UniqueConstraintViolationException` 转 `ConflictException`。

#### Change

1. 在所有 pre-check-then-create 路径的 `DB::transaction` 内捕获 `Illuminate\Database\UniqueConstraintViolationException`，转稳定 `ConflictException`（409），reason 约定：
   - `PERFORMANCE_INDICATOR_DUPLICATE`（保持已有预检查 reason）；
   - `PERFORMANCE_TEMPLATE_VERSION_CONFLICT`（需与现有测试/OpenAPI 错误集一致）；
   - `TRAINING_PLAN_DUPLICATE`；
   - `TRAINING_COURSE_DUPLICATE`。
   - 仅捕获唯一约束冲突；其他数据库异常不得伪装为 409。
2. 事务必须回滚，失败方不留审计/行；成功方正常 201/201/201/201；审计仅在成功路径记录。
3. `createProgram()` 若存在并发唯一风险同样捕获并转 409（稳定 reason，如 `TRAINING_PROGRAM_DUPLICATE`）；核对迁移中 `training_programs` 唯一约束后实现。
4. 检查 OpenAPI 对应 POST 操作：当前 indicators/templates/training plans/courses 已有 409；若错误响应结构/reason 文档需同步 `docs/openapi/openapi.yaml` 与生成物（不手改生成文件）。
5. 不修改唯一索引本身、不改业务校验规则（模板权重总和 100 等）。

#### Reason

预检查存在 TOCTOU；数据库唯一约束是最终保障，未转译导致并发 500。复用已有捕获模式可稳定返回 409、无重复行且错误可读。

#### Risk

- 捕获范围要准确：不同路径可能因唯一索引不同而抛异常，不能吞掉非唯一数据库错误。
- `publish()` 的 `max(version)+1` 并发冲突是版本竞争；若产品要求自动递增而非 409，需先 Plan Adjustment；当前按报告验收 201+409。
- 并发测试不能仅顺序重放；需确定性唯一冲突测试 + 真实双连接 MySQL 证据。

#### Verification

- PHPUnit：模拟两次同 code 创建（第一次成功后第二次触发唯一/预检查）断言 409、reason 正确；直接触发唯一冲突断言转换且事务回滚；`[201,409]` 无 500、无重复行。
- 真实 MySQL 8.4：两独立连接/HTTP 同时 POST indicators/templates/training plans/courses，断言一成一败 `201+409`、DB 行数 1、无 500。
- 回归 `PerformanceCycleTest`、`TrainingLifecycleTest`、`TrainingLifecycleWritesTest`；OpenAPI 409 契约测试通过。

---

### Step 8: BUG-0159 薪资批次活跃唯一性与 Reopen 审批人校验

> **门禁 D2**：Reopen 非法审批人 422/403 统一状态码需先确认；活跃批次唯一性与并发创建部分不受 D2 阻塞。
> **D2 已核实的权限事实**：`RoleTemplateCatalog` 的 `PAYROLL_APPROVER` 持 `payroll.run.approve` (PAYROLL_RUN)，但当前没有任何模板持 `payroll.run.reopen`；路由 `POST /runs/{id}/reopen` 要求 `capability:payroll.run.reopen,PAYROLL_RUN`；`PayrollTestCase::actAs(int)` 不创建真实 User 行，`PayrollReopenTest` 直接传 `[11,12]` 审批人。因此实现前必须按 D2 确认“审批人权限用 `payroll.run.approve` 还是 `payroll.run.reopen`”并同步改造测试夹具与生产授权读取；不得为了绿灯跳过审批人校验。

#### Target

- Modify: `backend/app/Modules/Payroll/Services/PayrollRunService.php`
  - `createRun()`（约 45–140）
- Modify: `backend/app/Modules/Payroll/Services/CorrectionService.php`
  - `create()` 并发路径
- Modify: `backend/app/Modules/Payroll/Services/ReopenService.php`
  - 构造函数注入 IAM 授权/用户状态/SoD 依赖（通过 Contracts）
  - `reopen()`（约 32–115）写前校验审批人
- Modify（按 D2）: `backend/app/Modules/Payroll/Http/Controllers/PayrollRunController.php::reopen()`
- Add: `backend/database/migrations/2026_12_16_<next>_add_active_payroll_run_unique.php`（forward-only，匿名类）
- Tests:
  - Add: `backend/tests/Feature/Payroll/PayrollRunConcurrencyTest.php`
  - Modify: `PayrollReopenTest.php`、`PayrollSnapshotTest.php`、`PayrollRunLifecycleTest.php`、`CorrectionRunTest.php`
  - Add: 迁移前重复样本（2027-09 DRAFT id=4/5）与迁移后断言
  - 真实 MySQL 8.4 并发脚本/证据

#### Current Behavior

- `createRun()`：在 `DB::transaction` 外查询 `period + run_type + status NOT IN CANCELLED` 是否已存在，再开事务 `create()`；无锁、无唯一异常捕获；`payroll_runs` 仅有普通索引 `(tenant_id, period, run_type)`，无活跃唯一约束。并发可同时通过预检查创建两条 DRAFT。
- `ReopenService::reopen()`：校验 reason 长度、`approver_user_ids` 去重后 ≥2、排除 actor；未查审批人是否存在/启用/具有审批权限，也未用现有 `PayrollRunSodPolicy` 校验与 preparer/reviewer/approver/publisher 冲突；随后写 `reopen_approvals_json`、转 INPUT_LOCKED，再 `snapshots->lock()`；`INPUT_HASH_UNCHANGED` 在写入后判断。
- 既有 `PayrollRunSodPolicy`/`PayrollRunSodRules::conflicts()`、`ApprovalService::assertSod()`（约 315–331）已有可复用 SoD 校验；`EloquentPayrollRunMembershipDirectory::isMember()` 已有 `payroll.run.approve` 判定；`RoleTemplateCatalog` 中 `PAYROLL_APPROVER` 持 `payroll.run.approve` (PAYROLL_RUN)，grep 未发现任何角色模板持有 `payroll.run.reopen`（执行前需核对路由所需 `payroll.run.reopen` 与模板/成员目录关系）。
- 路由 `POST /v1/payroll/runs/{id}/reopen`：`['mfa.step-up','capability:payroll.run.reopen,PAYROLL_RUN']`；OpenAPI 已声明 403、404、409、422。

#### Change

**A. 并发创建活跃批次唯一性（可在 D2 前实施）**

1. `PayrollRunService::createRun()`：将重复检查移入事务并锁定稳定序列化资源/事务边界，或依赖数据库唯一约束；捕获 `UniqueConstraintViolationException` 转 `ConflictException`，保持现有 `PAYROLL_RUN_ALREADY_EXISTS` reason（见约 81 行），保证并发一成一败、无重复活跃行、事务回滚干净。
2. 新增 forward-only 迁移为 `payroll_runs` 建立“同租户/期间/类型最多一个非 CANCELLED 活跃批次”的 DB 保障：
   - 覆盖 `REGULAR`/`OFF_CYCLE`/`BONUS`/`CORRECTION` 既有规则；`CANCELLED` 不占用活跃槽（取消后可重建）。
   - 设计 MySQL 8.4 与 SQLite 测试库均可工作方案（例如 nullable active-slot 列 + 唯一索引，或数据库生成列/可空唯一键），不编辑已合并迁移；迁移测试验证两库。
   - 对既有重复活跃样本（报告 2027-09 DRAFT id=4/5）：迁移不得静默删除业务/薪资历史；先只读检测/报告，采用明确可审计处置（例如检测到重复时中止并提示人工处理，或仅对确认重复 DRAFT 以确定性规则保留一条、其余标记 CANCELLED 并写迁移审计）；执行前确认处置策略并写入 Execution Log；找不到安全策略时 `BLOCKED` 而非删行。
3. `CorrectionService::create()`：现有查询 `correction_of_run_id + period + OPEN` 后 create 的并发路径在数据库约束允许范围内加唯一保障/捕获冲突，避免并发重复更正批次；不改变更正基数/序列算法。
4. 检查 `PayrollRun`/模型 cast 与所有 `PayrollRun::create` 路径是否需填充新增 active 列；优先用数据库生成列/表达式减少代码改动，避免遗漏调用方。

**B. Reopen 审批人校验（D2 确认后实施）**

5. 在 `ReopenService::reopen()` 事务内锁定 run 后、任何修改（`reopen_approvals_json`、状态 transition、snapshot lock）之前校验全部审批人：
   - `approver_user_ids` 去重后至少 2 人、全部 >0、排除 `$actorUserId`（保留现有校验与 reason）；
   - 每个审批人真实存在且启用（通过 Shared/IAM 契约如 `AccessSubjectStateDirectory::isEnabled()` + `UserAudienceDirectory`/窄 IAM contract；不得跨模块直读 IAM 表；若需新增 contract 方法先按 Plan Adjustment 确认）；
   - 每个审批人持有 D2 确认的审批权限（推荐 `payroll.run.approve`；复用 `Authorizer::allows`/`PrincipalAuthorityReader` 与 `PayrollRunMembershipDirectory` 检查当前 run 的 `PAYROLL_RUN`/COMPANY 范围，禁止只按“有角色”判断）；按实际模板与 run membership 判定并测试；若 D2 选 `payroll.run.reopen`，须先经批准处理模板/目录/API 契约缺口；
   - 用现有 `PayrollRunSodPolicy::conflicts($approverId, [prepared_by/reviewed_by/approved_by/published_by])` 校验每个审批人与 run 人员不冲突（复用 `PayrollRunSodRules`，不另写 SoD 规则）；
   - 非法审批人按 D2 状态码拒绝（422 建议用领域验证异常并带稳定 reason；403 按契约），不得写 `reopen_approvals_json`/状态/快照/审计。
6. 保留 `INPUT_HASH_UNCHANGED` 作为审批人校验后的有效重开场景 409；保留合法双审批人成功路径与 `snapshot_version`/`reopen_count`/审计字段；不改薪资计算/发布状态机。
7. 若需把 `payroll.run.reopen` 加入 `PAYROLL_APPROVER` 模板（先核对当前模板是否已有）：仅在能力矩阵/报告明确要求且不扩大最小权限前提下按 Plan Adjustment 处理，不静默加权。
8. 更新 OpenAPI（若新增/明确状态码或错误 reason）与生成物；核对路由 `capability:payroll.run.reopen,PAYROLL_RUN` 与模板/成员目录一致，不为测试放宽路由。
9. **测试夹具改造**：为 `PayrollReopenTest`/`PayrollSnapshotTest`/`PayrollRunLifecycleTest`/`PayrollCommandTest` 创建真实启用用户（或复用测试 User factory）、授予 D2 确认的审批能力与当前 run membership；合法双审批人用例须用真实 ID；不存在/停用/无权/SoD 用例单独构造。禁止通过让 `AllowAllAuthorizer` 绕过审批人权限校验来制造假 PASS；若保留 `AllowAllAuthorizer`，必须直接绑定真实 `PayrollRunMembershipDirectory`/授权读取实现以覆盖新校验。

#### Reason

唯一性仅靠应用层预检查在并发下会穿透，必须数据库级活跃唯一 + 事务/409；Reopen 是双人审批控制点，当前只验证“两个整数”而不验证“两个人真实、有权限、符合 SoD”，使审批人伪造/越权成为可能并可直接完成状态重开。

#### Risk

- 薪资批次有 `CANCELLED`、更正链、同期间多种 run_type；唯一约束过窄会阻断合法场景，过宽无法防重。必须先写规则测试（同 period/type 非取消唯一；CANCELLED 后可新建；不同 period/type 正常；更正链规则）并在真实 MySQL 8.4 验证。
- 存量重复 DRAFT（2027-09 id=4/5）是薪资业务数据；V2.7 规则不允许静默修改历史；迁移前检测/处置必须可审计，不能简单 DELETE。
- Reopen 审批人权限判断可能涉及 PAYROLL_RUN 动态成员 vs COMPANY grant；不能以“有角色”替代“对当前 run 有权限”。若找不到不扩大权限的授权路径先 Plan Adjustment。
- 新增跨模块依赖须走既有 Contracts；若必须新增 narrow IAM contract 方法，会超出原白名单，须执行前 Plan Adjustment 获批。
- 真实 MySQL 8.4 迁移/并发证据不可由 SQLite 替代。

#### Verification

- **并发创建**：
  - 确定性测试：强制唯一冲突后 409、reason `PAYROLL_RUN_ALREADY_EXISTS`、无重复行、事务回滚；
  - 真实 MySQL 8.4 两连接同时 POST 同 period/run_type：一成一败（201/409）、DB 活跃行 1；
  - `CANCELLED` 后同 period 重建成功；不同 period/type/更正链正常；
  - 迁移在 SQLite 与 MySQL 8.4 均成功；既有重复样本按确认策略处置并可审计，历史行不被静默删除。
- **Reopen**：
  - 不存在/停用/重复/操作者本人/无审批权限/SoD 冲突审批人按 D2 契约拒绝（422/403），DB `reopen_approvals_json`/状态/`snapshot_version`/审计零变化；
  - 合法双审批人成功重开，`snapshot_version`+1、`reopen_count`+1、审计完整；
  - 有效审批人但输入无变化仍 409 `INPUT_HASH_UNCHANGED`；发布/已关闭批次不能 reopen 的既有语义不变。
- 回归 `PayrollReopenTest`、`PayrollSnapshotTest`、`PayrollRunLifecycleTest`、`CorrectionRunTest`、`PayrollCommandTest`；真实 API 复演 `BUG-0159`。
- 真实双人重开用例必须覆盖“审批人有权限但未在当前 run 成员表/对象范围”被拒，以及“当前 run 的 APPROVER 成员/COMPANY 授权”通过；禁止仅用 `[11,12]` 整数通过。

---

### Step 9: 契约/生成物/前端同步与能力/架构审计

#### Target

- Modify（按实际字段/路由/错误响应变更）：`docs/openapi/openapi.yaml`
- 生成（禁止手改）：前端 API 类型/契约、资源注册表、动作清单、权限矩阵等（按仓库脚本与白名单）
- Inspect/Modify（仅受影响前端调用/展示）：`frontend/src/modules/reporting/components/noticeApi.ts`、公告页面；员工目录/合同导出、招聘、培训、绩效、差旅、福利、薪资页面 API 错误/权限展示（必要时）
- Tests:
  - `OpenApiSchemaContractTest` 与路由/能力相关契约测试
  - 受影响前端 Vitest

#### Current Behavior

OpenAPI 对 indicators/templates/training plans/courses 的 POST 已有 409；`/payroll/runs/{id}/reopen` 已声明 403、404、409、422；路由改动（去硬编码锚点/合同导出等）可能触发 `openapi:check`、`actions:check`、`capability:audit`、`arch:test`、`ui-permissions:check` 偏差。`noticeApi.ts` 与 `NoticeReadSchedule.spec.ts` 已存在；多角色页面按钮/错误提示可能需随 API 行为调整（不改页面目录/第二 UI 权限）。

#### Change

1. 对每个实际改动的 OpenAPI 操作核对并同步能力名/锚点描述、错误响应（新增/确认 409/422/403/404）、请求/响应字段（Reopen 错误 details、并发错误 reason）。
2. 运行仓库生成器更新前端生成类型/契约与后端注册资源/动作/权限矩阵生成物：`pnpm openapi:generate`、`pnpm actions:generate`、`pnpm ui-permissions:generate`（按实际变更按需）；随后 `openapi:check`、`actions:check`、`ui-permissions:check` 复核，不手改生成文件。
3. 前端仅在受影响 API 行为（新增 409/422 或原 403 变 200）需调整类型/错误提示/按钮可用性时做最小修改；公告定时发布页面/API 在 BUG-0150 修复后确认真实闭环（BUG-0124）；不新增第二页面目录、不改 Element Plus/设计系统。
4. 将 D1/D2/D3/D4 决策与最终处置记录到计划 Execution Log/适当文档；未经授权不改 ADR-0012、旧迁移或权威历史证据；BUG-0097 若需改 ADR 单走 ADR 流程。

#### Reason

路由/能力/错误响应变化必须与 OpenAPI/生成物/测试同步，否则契约门禁失败或前端类型/权限展示不一致（AGENTS 规则 16）。

#### Risk

- 生成物改动可能包含既有差异；只保留本次契约/能力变化产生的差异，避免无关 churn。
- 前端测试可能依赖旧 403 行为；需按新 API 契约与负向用例同步。
- 不通过放宽 OpenAPI/action/ui-permissions 门禁来让检查通过。

#### Verification

- `node deploy/scripts/openapi-lint.mjs`
- `pnpm openapi:validate`
- `pnpm openapi:check`（如 OpenAPI 变更）
- `pnpm actions:check` + `node scripts/audit_action_manifest.mjs`（如动作/能力变更）
- `pnpm ui-permissions:check`
- `pnpm typecheck`、`pnpm lint`、`pnpm test:unit`
- 前端构建：`VITE_API_MODE=http pnpm build`（PowerShell：`$env:VITE_API_MODE='http'; pnpm build`）
- 记录所有输出；未运行项记 `NOT RUN`。

---

### Step 10: 完整验证、Execution Log 与 Final Report

#### Target

- 运行受影响后端测试与全量质量门禁
- 运行真实集成/并发/worker/浏览器闭环（在可用环境）
- 更新 Changed Files Tracking（§4）、Execution Log（§8），生成 Final Report（§9）

#### Current Behavior

尚未实施修复；待所有编码 Step 完成并逐一验证。

#### Change

- 运行完整门禁（见 §5）；将每个 Step 的 RED/GREEN 命令、结果、未运行项、阻塞项如实记录。
- 只有所有确认缺陷通过定向测试 + 真实闭环证据（或明确标注环境阻塞）后，才更新最终结论；不得用既有 22/22 PASS 掩盖缺陷。

#### Reason

确保修复可复现、无回归、契约/架构/安全门禁不回退，并满足 V2.7 证据纪律。

#### Risk

- 本地可能缺真实 MySQL/worker/浏览器环境；不能伪造 PASS，须明确 `NOT RUN/BLOCKED`。
- 全量 PHPUnit 可能耗时较长；必须用 `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit`，避免 `artisan test` OOM。

#### Verification

- 见 §5 Verification Checklist；全量或受影响测试、lint、static analysis、capability/arch、openapi/actions/ui-permissions、frontend unit/typecheck/lint/build、真实 MySQL 并发/worker/浏览器证据。

---

### Step 11: 条件步骤——BUG-0097 功能开关（仅 D3 决定“要修”时执行）

> **门禁 D3**：ADR-0012 与报告 §31.9 冲突必须先有产品/架构结论。未批准时本 Step 为 `BLOCKED — DECISION REQUIRED`，不编码、不改 ADR。

#### Target

- Modify（若批准接线）：`backend/routes/api.php` 中批准范围内的路由添加已有 `feature:<flag>` 中间件；不新增第二开关评估
- Modify（若需）：相关 Feature 测试、OpenAPI/能力审计

#### Current Behavior

`FeatureFlagService` 存在、`EnsureFeatureEnabled` 中间件/`feature` alias 已注册且有 `FeatureFlagService::set()` 审计，但 `backend/routes/api.php` 中 `feature:` 使用次数为 0；ADR-0012 第 87–90 行明确写着参考实现不把 feature flags 接到真实业务路由；`batch18-concurrency-featureflags.json` 实测 flag=false 的 GET 仍 200。

#### Change

- 若 D3 批准接线：在批准的具体领域路由加 `feature:<flag>` 中间件（按现有 alias/语义，不修改 `EnsureFeatureEnabled` 评估机制），补 flag=false 拒绝（按既有契约状态码）、flag=true 正常与审计测试；同步 OpenAPI/能力/生成物；不扩展到未批准路由。
- 若 D3 决定保持 ADR：不修改代码；在 Execution Log/报告处置中记录 ADR-0012 契约依据与 BUG-0097 的接受偏差，不得写成已修复。

#### Reason

文档/设计冲突不能由实现者自行决定，必须显式决策；若接线则使用已有单一开关机制，防止出现第二套功能开关评估。

#### Risk

- 接线会改变现有 4 个 flag=false 但 200 的行为；确认不影响未启用 flag 的正常业务与健康/公开路由。
- 自行改 ADR 违反规则；必须走正式决策记录。

#### Verification

- 若批准：flag=false 受影响路由返回约定拒绝；flag=true 正常；`FeatureFlagService::set` 审计与既有 `feature` 测试/OpenAPI/actions/capability 门禁通过。
- 若保持 ADR：记录决策依据与未修改；相关测试保持现有参考行为，不宣称修复。

## 4. Changed Files Tracking

> 初始为空；每修改/新增/删除一个文件必须即时更新下表。不得提前填写未发生的修改。

| File | Action | Reason |
| ---- | ------ | ------ |
| `backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php` | Modify | Step 1/2/3/6e: derived employment scope, fail-closed unknown model, `workflow.case.decide` CASE/MANAGED and PAYROLL_RUN run-membership semantics, COMPANY wildcard anchor coverage, explicit-column qualification |
| `backend/app/Shared/Authorization/Contracts/PersonEmploymentDirectory.php` | Modify | Step 1: add `orgUnitIdForEmployment` for derived organization scope in IAM |
| `backend/app/Modules/People/Authorization/EloquentPersonEmploymentDirectory.php` | Modify | Step 1: implement `orgUnitIdForEmployment` over dated assignments |
| `backend/tests/Fakes/FakePersonEmploymentDirectory.php` | Modify | Step 1: test fake implements the new contract method |
| `backend/app/Modules/People/Contracts/EmploymentScopeDirectory.php` | Add | Step 6a/6c/6d/9: People-owned scope port so Lifecycle/Talent use the single Authorizer without importing `People\Models\Employment` (arch gate) |
| `backend/app/Modules/People/Authorization/EloquentEmploymentScopeDirectory.php` | Add | Step 6a/6c/6d/9: production adapter for the employment-scope port |
| `backend/app/Modules/People/Providers/PeopleServiceProvider.php` | Modify | Step 6a/9: bind employment-scope port |
| `backend/app/Modules/IAM/Services/RoleAdminService.php` | Modify | Step 2 (D1=A): current-generation-only role member/impact/guard reads |
| `backend/app/Modules/IAM/Services/PermissionAdminService.php` | Modify | Step 2 (D1=A): current-generation-only binding counts |
| `backend/app/Modules/IAM/Services/PagePermissionService.php` | Modify | Step 2 (D1=A): current-generation-only page permission reads |
| `backend/app/Modules/IAM/Services/PageAdminService.php` | Modify | Step 2 (D1=A): current-generation-only page admin guards |
| `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php` | Modify | Step 1/2: authorization preview uses current generation and fail-closed scope |
| `backend/database/migrations/2026_12_16_000200_repair_historical_user_roles.php` | Add | Step 2 (D1=A): forward-only repair of current-generation duplicates; historical rows untouched |
| `backend/app/Modules/Engagement/Services/NoticePublicationScheduler.php` | Modify | Step 5 (BUG-0150): MFA-disabled schedule/cancel path and scheduler evidence |
| `backend/app/Modules/Time/Contracts/TimeActor.php` | Modify | Step 3 (BUG-0155): per-capability scope/anchor storage |
| `backend/app/Modules/IAM/Auth/TimeActorBridge.php` | Modify | Step 3: resolve each capability's own scope/anchor for Time |
| `backend/app/Modules/Time/Http/TimeRequestScope.php` | Modify | Step 3: SELF-only/no-employment error semantics preserving 409 `NO_ACTIVE_EMPLOYMENT` |
| `backend/app/Modules/Time/Http/Controllers/AttendanceController.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Http/Controllers/AttendanceOpsController.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Http/Controllers/AttendanceRecordController.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Http/Controllers/LeaveAdminController.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Http/Controllers/LeaveController.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Http/Controllers/LeaveOnBehalfController.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Http/Controllers/OvertimeController.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Http/Controllers/OvertimeRequestController.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Http/Controllers/ShiftAdminController.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Http/Controllers/TravelController.php` | Modify | Step 3 + Step 6e (D4=C): per-capability travel scope; approval requires target employment range AND `workflow.case.decide` for pending/change cases; route anchor removed |
| `backend/app/Modules/Time/Http/Controllers/TravelExpenseController.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Http/Controllers/TravelReportController.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Services/TravelService.php` | Modify | Step 3/6e: scope-aware approval query/list; `approvedEmploymentIds`/`companyWide` parameter rename |
| `backend/app/Modules/Time/Services/AttendanceOpsService.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Services/AttendanceRecordQuery.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Services/LeaveReportService.php` | Modify | Step 3: capability-specific scope |
| `backend/app/Modules/Time/Models/LeaveRequestProjection.php` | Modify | Step 1/3: declare `authorizationEmploymentColumn` for derived org scope |
| `backend/app/Modules/Lifecycle/Http/Controllers/LifecycleController.php` | Modify | Step 6a (BUG-0157): multi-anchor lifecycle reads and range checks |
| `backend/app/Modules/Lifecycle/Services/LifecycleCaseListService.php` | Modify | Step 6a: visible employment scope through People contract; secondment/matching filters cannot bypass |
| `backend/app/Modules/Lifecycle/Services/LifecycleProjectionService.php` | Modify | Step 6a: detail/checklist range checks via People scope contract (404 outside scope) |
| `backend/app/Modules/People/Http/Controllers/EmployeeController.php` | Modify | Step 6a (BUG-0157): allow COMPANY/MANAGED/ORG_UNIT/ORG_SUBTREE directory reads with row scope |
| `backend/app/Modules/People/Http/Controllers/ContractLifecycleController.php` | Modify | Step 6a: contract export uses `people.contract.export` scope and field ceiling |
| `backend/app/Modules/People/Services/ContractLifecycleService.php` | Modify | Step 6a: capability-parameterised visible employment IDs |
| `backend/app/Modules/People/Contracts/ContractFieldPolicy.php` | Modify | Step 6a: field projection accepts export capability ceiling |
| `backend/app/Modules/People/Models/Assignment.php` | Modify | Step 1/6a: `authorizationOrgColumn` declaration |
| `backend/app/Modules/People/Models/EmploymentContract.php` | Modify | Step 1/6a: `authorizationEmploymentColumn` declaration |
| `backend/app/Modules/Organization/Models/Position.php` | Modify | Step 1: explicit organization column declaration for derived scope |
| `backend/app/Modules/Payroll/Models/BenefitEnrollment.php` | Modify | Step 6f (BUG-0158): explicit `authorizationEmploymentColumn` |
| `backend/app/Modules/Payroll/Models/BenefitTransaction.php` | Modify | Step 6f: explicit `authorizationEmploymentColumn` |
| `backend/app/Modules/Payroll/Models/EmployeeCompensation.php` | Modify | Step 1: explicit `authorizationEmploymentColumn` |
| `backend/app/Modules/Payroll/Models/SalaryAdjustment.php` | Modify | Step 1: explicit `authorizationEmploymentColumn` |
| `backend/app/Modules/Payroll/Services/PayrollRunService.php` | Modify | Step 8A (BUG-0159): duplicate check inside transaction with lock + unique conflict converted to 409 |
| `backend/app/Modules/Payroll/Services/CorrectionService.php` | Modify | Step 8A: correction unique race converted to 409 without changing sequence/baseline logic |
| `backend/app/Modules/Payroll/Services/ReopenService.php` | Modify | Step 8B (D2=A): write-before validation of approver existence/enabled/authority/run membership/SoD; stable 422 reasons |
| `backend/database/migrations/2026_12_16_000300_add_active_payroll_run_unique.php` | Add | Step 8A: forward-only active-run unique slot (generated column + unique index; duplicate preflight aborts with inventory) |
| `backend/app/Modules/Talent/Http/Controllers/RecruitmentController.php` | Modify | Step 6b (BUG-0151): multi-anchor requisition create/update/close/export with row scope and 404 outside scope |
| `backend/app/Modules/Talent/Http/Controllers/PerformanceCycleController.php` | Modify | Step 6d (BUG-0153): goals/feedback/calibration/reports scoped via People scope contract; writes reject out-of-scope |
| `backend/app/Modules/Talent/Http/Controllers/TrainingController.php` | Modify | Step 6c (BUG-0152): feedback/records/export/reports scoped via People scope contract |
| `backend/app/Modules/Talent/Services/PerformanceCycleService.php` | Modify | Step 6d: visible employment filters for reads and writes |
| `backend/app/Modules/Talent/Services/TrainingLifecycleService.php` | Modify | Step 6c: visible employment filters for feedback/export/reports |
| `backend/app/Modules/Talent/Services/TrainingService.php` | Modify | Step 6c: visible employment filter for reports |
| `backend/app/Modules/Talent/Services/PerformanceTemplateService.php` | Modify | Step 7 (BUG-0156): template version unique conflict to 409 |
| `backend/app/Modules/Talent/Models/PerformanceGoal.php` | Modify | Step 1/6d: explicit employment column |
| `backend/app/Modules/Talent/Models/PerformanceReview.php` | Modify | Step 1/6d: explicit employment column |
| `backend/app/Modules/Talent/Models/Requisition.php` | Modify | Step 1/6b: explicit organization column |
| `backend/app/Modules/Talent/Models/TrainingCheckin.php` | Modify | Step 1/6c: explicit employment column |
| `backend/app/Modules/Talent/Models/TrainingEnrollment.php` | Modify | Step 1/6c: explicit employment column |
| `backend/app/Modules/Talent/Models/TrainingFeedback.php` | Modify | Step 1/6c: explicit employment column |
| `backend/routes/api.php` | Modify | Step 6a/6b/6c/6e: remove hardcoded COMPANY/MANAGED anchors so controller/service scope decides; route capability stays narrow |
| `backend/tests/Feature/Authorization/AuthorizerEngineTest.php` | Modify | Step 1/6e: fail-closed + derived scope coverage |
| `backend/tests/Feature/Authorization/BindingValidityHttpTest.php` | Modify | Step 1: derived-table alias qualification test uses explicit model column declaration |
| `backend/tests/Feature/Authorization/EmploymentDerivedOrgScopeTest.php` | Add | Step 1: employment-derived ORG_UNIT scope and fail-closed coverage |
| `backend/tests/Feature/IAM/RoleBindingGenerationTest.php` | Add | Step 2 (D1=A): current-generation bindings, historical rows preserved, role deletion allowed |
| `backend/tests/Feature/IAM/V27RoleAdminApiTest.php` | Modify | Step 2: current-generation role member/impact assertions |
| `backend/tests/Feature/Engagement/NoticePublicationSchedulerTest.php` | Modify | Step 5: MFA-disabled schedule/cancel behavior |
| `backend/tests/Feature/Lifecycle/LifecycleOrgScopeTest.php` | Add | Step 6a: ORG_UNIT lifecycle list/detail/checklist scoping |
| `backend/tests/Feature/Payroll/BenefitOrgUnitScopeTest.php` | Add | Step 6f: ORG_UNIT benefit enrollment/transaction scope without SQL errors |
| `backend/tests/Feature/Payroll/PayrollReopenTest.php` | Modify | Step 8B: real enabled approvers with `payroll.run.approve` instead of fake `[11,12]` |
| `backend/tests/Feature/Payroll/PayrollReopenApproverAuthorizationTest.php` | Add | Step 8B (D2=A): invalid/disabled/nonexistent/unauthorized/out-of-run/SoD => 422, zero writes; COMPANY and run-membership success; HTTP 422/409/200/403; `INPUT_HASH_UNCHANGED` after valid approvers |
| `backend/tests/Feature/Payroll/PayrollRunConcurrencyTest.php` | Add | Step 8A: 409 duplicate create, deterministic unique race rollback, CANCELLED rebuild, multiple run types, correction chain/void/race |
| `backend/tests/Feature/Payroll/PayrollRunActiveUniqueMigrationTest.php` | Add | Step 8A: unique slot enforced; duplicate preflight aborts with inventory and leaves rows untouched |
| `backend/tests/Feature/People/MultiRoleAdminEmployeeDetailTest.php` | Modify | Step 6a: ORG_UNIT specialist can open scoped directory/detail; out-of-scope 404 |
| `backend/tests/Feature/People/MultiRoleContractAuthorityTest.php` | Modify | Step 6a: contract export capability/field-ceiling coverage |
| `backend/tests/Feature/Talent/PerformanceManagerScopeTest.php` | Add | Step 6d (BUG-0153): manager sees only subordinate goals/feedback/calibration/reports; writes outside scope rejected |
| `backend/tests/Feature/Talent/RecruitmentOrgUnitScopeTest.php` | Add | Step 6b (BUG-0151): recruiter ORG_UNIT list/export/create/update/close scoped; out-of-scope 404 |
| `backend/tests/Feature/Talent/Step42RecruitmentScopeBoundaryTest.php` | Modify | Step 6b: updated scope-boundary HTTP assertions to 404 outside scope |
| `backend/tests/Feature/Talent/TalentConcurrencyConflictTest.php` | Add | Step 7 (BUG-0156): deterministic unique conflict => 409 for indicators/templates/training plans/courses |
| `backend/tests/Feature/Talent/TrainingManagerScopeTest.php` | Add | Step 6c (BUG-0152): manager feedback/reports/records scoped; no company totals leak |
| `backend/tests/Feature/Time/TimeOrgUnitScopeTest.php` | Add | Step 3 (BUG-0155): TimeActorBridge capability-specific ORG_UNIT/MANAGED/COMPANY scopes |
| `backend/tests/Feature/Time/TravelApprovalAuthorizationTest.php` | Add | Step 6e (D4=C): travel approve requires `time.travel.approve` target scope plus `workflow.case.decide`; ATTENDANCE_SPECIALIST 403 with zero writes |
| `backend/tests/Support/Time/TimeTestCase.php` | Modify | Step 6e: travel manager fixture holds `workflow.case.decide` to match production contract |
| `backend/tests/Support/Time/TimeTestFixtures.php` | Modify | Step 3: per-capability scope/anchor fixture support |
| `docs/openapi/openapi.yaml` | Modify | Step 9: document Reopen request body, idempotency/CSRF headers, 200 response, 409/422 stable reasons |
| `frontend/src/generated/api.ts` | Modify | Step 9: regenerated by `pnpm openapi:generate` from OpenAPI (not hand-edited) |
| `docs/superpowers/plans/2026-12-16-bug-0148-0159-audit-remediation-implementation-plan.md` | Modify | Step 10: tracking, execution log, final report |

## 5. Verification Checklist

### 5.1 主流程验证

- [ ] BUG-0148：绑定/重绑/清空后当前代 ACTIVE ≤1，清空后当前 0；解绑后 `DELETE /v1/roles/{code}` 200/204；成员/影响面计数与当前绑定一致；历史行按 D1 保留且不参与当前权限。
- [ ] BUG-0149：未来生效日合同 terminate/amend/activate 不再误 404；管理员（绑定窗口短于业务日）与 HR 对照正确；DB 版本/审计一致。
- [ ] BUG-0150/BUG-0124：MFA 关闭真实登录 schedule 201→intent→cancel 200；MFA 开启未 step-up 403；真实 worker 到点发布。
- [ ] BUG-0151：RECRUITER ORG_UNIT 导出 200 仅授权组织、创建本组织 201、范围外拒绝；HR_ADMIN 不变。
- [ ] BUG-0152：LINE_MANAGER 培训反馈不再 403、报表/反馈仅下属数据，无全公司 totals；COMPANY 全量不变。
- [ ] BUG-0153：LINE_MANAGER 绩效目标/反馈/校准/报表仅授权范围，写入范围外拒绝；COMPANY/SELF 不变。
- [ ] BUG-0154：HR_ADMIN/HR_SPECIALIST/LINE_MANAGER 按范围审批差旅 200；范围外/无权限拒绝；Case/Decision/Effect/审计正确。
- [ ] BUG-0155（P1）：ORG_UNIT 角色所有 Time 读/写/导出仅授权组织；组织外对象 404（路由能力不足 403）；COMPANY/MANAGED/SELF 不退化；多能力多锚点互不放大。
- [ ] BUG-0156：绩效指标/模板、培训计划/课程并发同 code 稳定 `201+409`，无 500、无重复行。
- [ ] BUG-0157：HR_SPECIALIST ORG_UNIT 员工目录/详情、Lifecycle Case/checklist、合同导出 200 且仅授权范围；范围外 404；COMPANY 不变。
- [ ] BUG-0158：ORG_UNIT/ORG_SUBTREE 福利参保/交易查询 200 仅授权范围，无 SQL 500。
- [ ] BUG-0159：并发创建薪资批次一成一败无重复活跃行；CANCELLED 后可重建；非法 Reopen 审批人写前拒绝且 DB 不变；合法双审批人成功。
- [ ] BUG-0097（条件）：按 D3 决策执行或记录接受偏差，不宣称未确认修复。

### 5.2 关联流程验证

- [ ] 共享 `constrainOrgUnits` 改造回归：Position、Compensation、Contract、Document（derived `employments`）、Reporting ProjectionRow、Recruitment、PerformanceReview、Employee 目录/详情；未知/无列模型 fail-closed。
- [ ] IAM 当前绑定消费者回归：`MeController`、`UserAdminController`、`EloquentUserAudienceDirectory`、`PermissionProjection`、`AnchorCoverageService`、`RoleAuthorityPlanner`、`AssignedCaseAuthority`/`AssignedRunAuthority`；不误伤非 `user_roles` 的 `state=ACTIVE` 查询。
- [ ] Time 全部消费者与测试夹具兼容；同用户不同能力/锚点互不放大；`department_id`/`org_unit_id` 过滤与范围交集；导出/`scope=all` 不绕过。
- [ ] Lifecycle secondment/onboarding checklist/Workflow 投影不泄露范围外 Case；Employee 详情/导出不泄露范围外员工。
- [ ] 培训 plan/course/session 通过两种关联路径派生可见性；匿名反馈脱敏不回显范围外身份；绩效反馈 `from`/`to` 语义正确。
- [ ] 合同列表/历史/导出 `as_of` 查询与授权评估日分离不回归；合同字段 ceiling/多锚点权限不退化。
- [ ] 差旅初始 Case 与变更 Case 均校验；加班既有审批不回归；SoD/幂等/CSRF/MFA 保持。
- [ ] 前端受影响页面（公告调度、员工/Lifecycle/合同导出、招聘、培训、绩效、差旅审批、福利、薪资 Reopen）真实 API 错误/按钮状态一致。
- [ ] OpenAPI/actions/ui-permissions 生成与审计；`capability:audit`、`arch:test` 通过。
- [ ] §31.7 高置信候选（Workflow C-01、NoticeAccessPolicy `created_by` 捷径、合同分页、档案 `effective_from`、Break-glass、AssigneeEligibility、case_no 并发、Benefit 边界、Reopen 人口残留、Transfer 有效性、跨时区）逐项标注复现/未复现状态，不作为本批默认修复。

### 5.3 边界情况验证

- [ ] 空组织范围/无 employment 范围返回空或 404（路由能力不足 403），不放大；未知模型/表 fail-closed。
- [ ] 范围外 ID 不泄露存在性（404 优先）；不存在/跨租户 ID；SELF 不可看他人；MANAGED 不可看非下属；ORG_UNIT 不含兄弟/祖先/子树外。
- [ ] 多锚点同能力（COMPANY+ORG_UNIT）为并集，但非 COMPANY 能力不放大；不同能力不同 anchor 互不影响。
- [ ] 历史多代 `user_roles`（含存量重复 ACTIVE 样本）与业务日过期行：当前/history API 符合 D1；迁移不删历史、不破坏审计。
- [ ] 未来生效合同（跨绑定窗口、跨业务日）、当前日合同、无权限合同；投影失败不出现“写库+404”分裂。
- [ ] MFA disabled/enabled 两姿态；未 step-up；sessionId/authVersion 不一致；审批/Case 变更后 captured binding 失效。
- [ ] 并发同 code/同期间：201+409、事务回滚、无重复行；CANCELLED 后可重建；更正链/多 run_type 正常。
- [ ] Reopen：不存在/停用/重复/本人/无权/SoD 冲突审批人（写前拒绝）；合法双人；`INPUT_HASH_UNCHANGED` 409 仅在有效审批人后发生。
- [ ] 薪资迁移在 SQLite 与真实 MySQL 8.4；既有重复 DRAFT 样本处置可审计、不静默删除。
- [ ] 跨日/时区边界回归（合同到期、公告发布、考勤/加班业务日）不因授权日期修复产生偏移。

### 5.4 Test

- [ ] 受影响 Feature 测试逐 Step RED→GREEN 记录。
- [ ] 后端全量：在 `backend` 执行 `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit`（禁止 `artisan test`）。
- [ ] 契约测试：`OpenApiSchemaContractTest` 及路由/能力相关测试。
- [ ] 前端单元：`pnpm test:unit`（至少受影响 Vitest；完整按环境）。
- [ ] 真实集成：真实 MySQL 8.4 并发/迁移；真实 worker 公告发布；真实登录会话 MFA 两姿态；浏览器冒烟/UI 闭环（若环境不可用标 `NOT RUN/BLOCKED`）。

### 5.5 Build

- [ ] 后端无构建步骤；如前端契约/类型变更，在 `frontend` 执行 `VITE_API_MODE=http pnpm build`（PowerShell 设 env）。
- [ ] 生成物通过对应脚本更新并编译通过（不手改生成物）。

### 5.6 Lint / Static

- [ ] `../.tools/php/php.exe vendor/bin/pint --test`（在 `backend`）
- [ ] `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress`（在 `backend`）
- [ ] `../.tools/php/php.exe -d memory_limit=1G artisan capability:audit`（在 `backend`）
- [ ] `../.tools/php/php.exe -d memory_limit=1G artisan arch:test`（在 `backend`）
- [ ] `node deploy/scripts/openapi-lint.mjs`
- [ ] `pnpm openapi:validate`
- [ ] `pnpm actions:check` + `node scripts/audit_action_manifest.mjs`（若动作/能力变更）
- [ ] `pnpm openapi:check`（若 OpenAPI 变更）
- [ ] `pnpm ui-permissions:check`

### 5.7 Typecheck / Frontend

- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] 前端构建（如前端有变更，见 5.5）
- [ ] `pnpm gate:all`（记录本轮实际结果；不把旧 22/22 当本轮验证）
- [ ] `scripts/verify_v25_real_gate_evidence.mjs` 仅静态证据，不计作真实闭环证据

### 5.8 证据与未执行项

- [ ] 每缺陷保存：RED 测试/repro、GREEN 测试、真实 API/DB 证据、门禁输出；失败 `FAIL`，未跑 `NOT RUN`，环境阻塞 `BLOCKED`。
- [ ] 所有未执行检查（真实 MySQL 并发、真实 worker、浏览器多角色、452 路由矩阵、E01–E32、§31.7 候选）明确列出，不以 mock/PASS 替代。
- [ ] 不提交/暂存/推送/部署，除非用户明确要求。

## 6. Plan Adjustment

> 执行中发现原 Plan 不准确、范围扩大、需新增文件/契约或 D1/D2/D3/D4 改变路径时，先在此登记并暂停等待确认；不得静默扩范围。

### Adjustment N（模板，未启用）

- **原计划**：
- **新发现**：
- **为什么需要调整**：
- **新增/变更修改范围**：
- **等待确认**：

## 7. 决策与执行规则（摘要）

- 每个 Step 独立执行：先 RED（写失败测试/运行确认失败原因），再最小实现，再 GREEN 与回归；完成后立即更新 §4 Changed Files Tracking 与 §8 Execution Log。
- 禁止在 RED 之前先改生产代码；禁止跳过失败原因确认；禁止用既有门禁替代新行为测试。
- 发现新文件/跨模块契约/范围扩大 → 先 §6 Plan Adjustment 经用户确认。
- D1/D2/D3/D4 未决时，不实施其阻塞部分；继续可执行的无依赖步骤并明确记录阻塞。
- 所有证据、状态、未运行项按 AGENTS 规则 17/22 纪律如实记录。

## 8. Execution Log

### Gate Decisions（2026-12-16）

- **D1 = A**：旧代 `user_roles`（`auth_version <> users.auth_version`）保持物理 `ACTIVE` 作为不可变历史；所有当前读取/成员统计/角色删除守卫/当前绑定写入严格限定 `auth_version = users.auth_version`；不删除、不改写历史行。执行：Step 2 已完成；当前代重复迁移为 `2026_12_16_000200_repair_historical_user_roles.php`。
- **D2 = A**：Reopen 审批人须持有 `payroll.run.approve` 且对当前 run 或 `COMPANY` 有对象权限；非法审批人统一 **422 + 稳定 reason**，写前拒绝、零写入；操作者无路由能力为 403；不新增/修改角色模板授权；测试夹具改为真实启用用户。执行：Step 8B 已完成。
- **D3 = 保持 ADR-0012**：不接线 feature flag，Step 11（BUG-0097）标记 `BLOCKED — DECISION REQUIRED`（设计确认），不编码、不改 ADR；报告中记录接受偏差，不宣称 BUG-0097 已修复。
- **D4 = C**：`ATTENDANCE_SPECIALIST` 维持不能审批差旅（无 `workflow.case.decide` 时 403、零写入）；差旅审批同时要求 `time.travel.approve` 目标 employment 范围与 `workflow.case.decide` CASE/对象授权，不修改角色模板。执行：Step 6e 已完成。
- **Step 8A 迁移处置 = A**：活跃批次迁移前检测既有重复；发现重复即中止并输出清单（`PAYROLL_RUN_ACTIVE_DUPLICATE_PRE_MIGRATION`）交人工审计，不静默删除/修改历史；SQLite/MySQL 干净库可成功。

### Step 1（BUG-0158 根因 / 共享授权基础设施）— Completed

Changed:

- `CapabilityAuthorizer`：无显式 org 列时通过 `PersonEmploymentDirectory` 派生 employment scope；未知模型 fail-closed；显式 `authorizationOrgColumn()`/`authorizationEmploymentColumn()` 声明；derived table alias 限定列；PAYROLL_RUN run membership 与 `workflow.case.decide` CASE/MANAGED 语义。
- Models/Contracts 声明：`Position`、`Assignment`、`EmploymentContract`、`LeaveRequestProjection`、Benefit/Compensation/Talent 模型；`PersonEmploymentDirectory::orgUnitIdForEmployment()`。
- Tests：`EmploymentDerivedOrgScopeTest`、`AuthorizerEngineTest`、`BindingValidityHttpTest`。

Verification:

- `tests/Feature/Authorization` + `tests/Feature/IAM`：**719 tests / 12598 assertions PASS**
- `artisan arch:test`：Module boundaries OK（7 non-blocking warnings）

### Step 2（BUG-0148 / D1=A）— Completed

Changed:

- 当前代谓词收敛到 `RoleAdminService`、`PermissionAdminService`、`PagePermissionService`、`PageAdminService`、`AuthorizationPreviewController`；新增 forward-only `2026_12_16_000200_repair_historical_user_roles.php`（只修当前代重复，历史行不改）。
- Tests：`RoleBindingGenerationTest`、`V27RoleAdminApiTest`。

Verification: `tests/Feature/IAM` 全量 PASS（含当前代历史保留/角色删除）。真实 MySQL 存量库迁移：`NOT RUN`（见 §5.8）。

### Step 3（BUG-0155 Time 能力级范围）— Completed

Changed:

- `TimeActor` 改为逐能力 scope/anchor；`TimeActorBridge` 不再把 ORG_UNIT 折叠成 COMPANY；Time 全部读/写/导出按对应能力范围过滤或 404；SELF-only 无 employment 保留 409 `NO_ACTIVE_EMPLOYMENT`。
- Tests：`TimeOrgUnitScopeTest`、`TimeTestCase`/`TimeTestFixtures` 适配。

Verification: `tests/Feature/Time` 全量 **296 tests / 2473 assertions PASS**。

### Step 4（BUG-0149 合同生命周期授权日期）— Completed

Changed: 合同 terminate/amend/activate 将授权评估日与未来业务生效日分离；不改变最终业务生效日期与审计/版本写入。Verification: 合同相关 Feature 与 People 全量回归 PASS。

### Step 5（BUG-0150 / BUG-0124 公告定时发布 MFA 姿态）— Completed

Changed: `NoticePublicationScheduler` 在 `iam.mfa.enabled=false` 时允许 schedule/cancel（无 MFA step-up），开启时仍要求 step-up；延迟发布 Job 由真实 queue worker 消费。Tests：`NoticePublicationSchedulerTest`。Verification: Engagement 全量回归 PASS；真实 worker 消费：`NOT RUN`（环境阻塞，见 §5.8）。

### Step 6a（BUG-0157 员工目录/Lifecycle/合同导出）— Completed

Changed: Employee 目录/详情允许 COMPANY/MANAGED/ORG_UNIT/ORG_SUBTREE 并按行范围约束；Lifecycle list/detail/checklist/secondment 全路径范围过滤，范围外 404；合同导出按 `people.contract.export` 范围 + 字段 ceiling；新增 People `EmploymentScopeDirectory` 契约以保持 arch 边界。

Verification: `tests/Feature/People`、`tests/Feature/Lifecycle`、`tests/Feature/Authorization` 相关用例 PASS；`LifecycleOrgScopeTest`、`MultiRoleAdminEmployeeDetailTest`、`MultiRoleContractAuthorityTest` PASS。

### Step 6b（BUG-0151 招聘多锚点）— Completed

Changed: 需求创建/更新/关闭/导出移除硬编码 COMPANY 路由锚点，控制器按 `recruitment.requisition.manage/export/read` 真实范围约束；范围外对象 404。Tests：`RecruitmentOrgUnitScopeTest`、`Step42RecruitmentScopeBoundaryTest`。Verification: Talent 全量回归 PASS。

### Step 6c（BUG-0152 培训范围与反馈锚点）— Completed

Changed: 培训反馈/记录/导出/报表移除 COMPANY 硬编码并按 `training.*` 可见 employment 范围过滤；无全公司 totals。Tests：`TrainingManagerScopeTest`。Verification: Talent 全量回归 PASS。

### Step 6d（BUG-0153 绩效范围）— Completed

Changed: 目标/反馈/校准/报表按真实可见 employment 范围查询与聚合；写入前校验范围，范围外 404 且零写入。Tests：`PerformanceManagerScopeTest`。Verification: Talent 全量回归 PASS。

### Step 6e（BUG-0154 / D4=C 差旅审批）— Completed

Changed: `POST /travel/requests/{id}/approve` 中间件由 `capability:time.travel.approve,MANAGED` 改为裸 `capability:time.travel.approve`；`TravelController::approve()` 校验 `time.travel.approve` 目标 employment 范围（范围外 404）并对所有待裁决 Case（pending application 及 pending change case）校验 `workflow.case.decide`（失败 403、写前）；`CommandDefinition` anchor 改为 SELF；`TravelService::approve()` 接收 `approvedEmploymentIds`/`companyWide` 保留既有范围判断。

Verification: `TravelApprovalAuthorizationTest` 5 tests/32 assertions PASS（`ATTENDANCE_SPECIALIST` 403 零写入；HR_SPECIALIST/LINE_MANAGER 正向）；`tests/Feature/Time` 296/2473 PASS。

### Step 6f（BUG-0158 福利 ORG_UNIT）— Completed

Changed: Benefit 模型声明 `authorizationEmploymentColumn`，`CapabilityAuthorizer` employment 派生范围使福利参保/交易查询对 ORG_UNIT 返回范围内行且无 SQL 500。Tests：`BenefitOrgUnitScopeTest`。Verification: Payroll 全量回归 PASS。

### Step 7（BUG-0156 并发唯一冲突）— Completed

Changed: 绩效指标/模板、培训计划/课程预检查后创建路径捕获 `UniqueConstraintViolationException` 转稳定 `ConflictException` 409，事务回滚、无重复行；保持既有 reason。Tests：`TalentConcurrencyConflictTest`。Verification: Talent 全量回归 PASS。

### Step 8A（BUG-0159 活跃批次唯一/并发，处置 A）— Completed

Changed:

- 新增 `2026_12_16_000300_add_active_payroll_run_unique.php`：stored generated column `active_run_slot` + unique index `payroll_runs_active_run_slot_unique`；规则 `REGULAR/OFF_CYCLE/BONUS = period:run_type`，OPEN `CORRECTION = CORRECTION:correction_of_run_id:period`，CANCELLED/VOID 释放槽；迁移前重复检测中止并输出 JSON 清单，不改历史行。
- `PayrollRunService::createRun()`：重复检查移入事务 + `lockForUpdate()`，捕获唯一冲突转 409 `PAYROLL_RUN_ALREADY_EXISTS`。
- `CorrectionService::create()`：捕获唯一冲突转 409 `PAYROLL_CORRECTION_ALREADY_EXISTS`，不改变更正基数/序列算法。
- Tests：`PayrollRunConcurrencyTest`、`PayrollRunActiveUniqueMigrationTest`。

Verification:

- `tests/Feature/Payroll/PayrollRunConcurrencyTest.php` + `PayrollRunActiveUniqueMigrationTest.php`：**7 tests / 40 assertions PASS**
- `tests/Feature/Payroll` 全量：**228 tests / 1727 assertions PASS**（含 Step 8B）
- 真实 MySQL 8.4 并发/迁移：`NOT RUN`（无可用真实 MySQL 环境，未以 SQLite 结果替代；见 §5.8）

### Step 8B（BUG-0159 Reopen 审批人校验 / D2=A）— Completed

Changed:

- `ReopenService::reopen()` 在事务内 `lockRun()` 后、任何写入前，对去重后每个审批人依次校验：真实存在且启用（`AccessSubjectStateDirectory::isEnabled` + `currentAuthVersion`）、持 `payroll.run.approve` 且覆盖 `COMPANY` 或当前 `PAYROLL_RUN`（含 run APPROVER 成员/`approved_by` 语义）、经 `PayrollRunSodPolicy::conflicts()` 不与 preparer/reviewer/approver/publisher 冲突。非法审批人统一 422，稳定 reason：`REOPEN_APPROVER_NOT_ACTIVE`、`REOPEN_APPROVER_NOT_AUTHORIZED`、`REOPEN_APPROVER_SOD_CONFLICT`；写前失败零写入。
- 保留既有 reason/人数/去重/排除操作者校验与 `RUN_NOT_REOPENABLE` 409；`INPUT_HASH_UNCHANGED` 409 在审批人校验之后发生；合法双审批人成功路径 `snapshot_version+1`、`reopen_count+1`、审计字段不变。
- 测试夹具与测试：`PayrollReopenTest` 改为真实启用用户 + COMPANY/run 授权；新增 `PayrollReopenApproverAuthorizationTest`（9 服务级 + 2 HTTP 级测试，覆盖不存在/停用/重复/本人/无权/非成员/范围外/SoD/COMPANY 授权/run 成员授权/`INPUT_HASH_UNCHANGED`/HTTP 422-409-200/路由 403）。

Verification:

- `PayrollReopenApproverAuthorizationTest.php`：**10 tests / 49 assertions PASS**
- `PayrollReopenTest.php` + `PayrollSnapshotTest.php`：**17 tests / 89 assertions PASS**
- `PayrollRunLifecycleTest`/`PayrollHttpLifecycleTest`/`CorrectionRunTest`/`PayrollCommandTest`：**45 tests / 287 assertions PASS**
- `tests/Feature/Payroll` 全量：**228 tests / 1727 assertions PASS**

### Step 9（OpenAPI/生成物/能力/架构同步）— Completed

Changed:

- `docs/openapi/openapi.yaml`：`POST /v1/payroll/runs/{id}/reopen` 补齐请求体（`reason`、`approver_user_ids`）、必填 `Idempotency-Key`/`X-CSRF-Token` 头、200 明确响应、409/422 稳定 reason 说明，移除未使用的 201。
- `frontend/src/generated/api.ts`：由 `pnpm openapi:generate` 重新生成（未手改）。

Verification:

- `node deploy/scripts/openapi-lint.mjs`：PASS（352 paths, 452 operations, 3.1.0）
- `pnpm openapi:validate`：PASS（18 既有 warning）
- `pnpm openapi:check`：PASS
- `artisan capability:audit`：PASS（输出既有 negative-test manifest 清单，最终 `Capability audit OK`）
- `artisan arch:test`：PASS（Module boundaries OK，7 non-blocking warnings）
- `pnpm actions:check` / `node scripts/audit_action_manifest.mjs`：PASS（38 pages, 210 page actions）
- `pnpm ui-permissions:check`：PASS（rows=124）
- `tests/Contract` 全量：**110 tests / 9805 assertions PASS**（OpenAPI schema 452 operations：0 success-schema/error-set/capability violations）

### Step 10（完整验证、静态与最终报告）— Completed（真实环境项 NOT RUN/BLOCKED）

Verification:

- `tests/Feature/People tests/Feature/Lifecycle tests/Feature/IAM tests/Feature/Authorization tests/Feature/Time tests/Feature/Talent tests/Feature/Payroll tests/Feature/Engagement`：**1886 tests / 22448 assertions PASS**（最终一轮，含 Contract/OpenAPI 回归修复后复跑；见下方最终结果）
- `phpunit tests/Feature/Payroll`：**228 tests / 1727 assertions PASS**
- `tests/Contract`：**110 tests / 9805 assertions PASS**
- `pint --test`：PASS
- `phpstan analyse --no-progress`：PASS（0 errors）
- `pnpm typecheck`：PASS
- `pnpm lint`：PASS
- `pnpm test:unit`：PASS（152 files / 1582 tests）
- `VITE_API_MODE=http pnpm build`（frontend）：PASS（built in ~34s，既有 chunk size warning）
- `node scripts/audit_route_coverage.mjs`、`audit_page_model.mjs`、`audit_ui_primitives.mjs`、`audit_user_copy.mjs`、`audit_page_components.mjs`、`audit_frontend_modules.mjs`、`audit_single_company.mjs`：全部 exit 0 / `failures: []`
- 真实 MySQL 8.4 并发/迁移：`NOT RUN`
- 真实 queue worker（公告到点发布）：`NOT RUN`
- 真实登录会话 MFA 两姿态 / 浏览器多角色 UI 闭环 / 452 路由完整矩阵 / E01–E32：`NOT RUN`
- `pnpm gate:all`：`NOT RUN`（未以部分门禁结果冒充全量矩阵）

### Step 11（BUG-0097 功能开关）— BLOCKED — DECISION REQUIRED

按 D3（保持 ADR-0012）未编码、未改 ADR。验收状态为设计确认/接受偏差：`backend/routes/api.php` 中 `feature:` 仍为 0 次；BUG-0097 不宣称已修复。需产品/架构正式决策并更新 ADR 后方可另行实施。

## 9. Final Report Template

# Implementation Result

> 本报告对应 2026-12-16 审计整改执行轮次。真实环境未运行项按 AGENTS 规则 17/22 明确标记 `NOT RUN` 或 `BLOCKED`，不以 SQLite/单测结果替代真实闭环证据。

## Changed Files

完整清单见 §4 Changed Files Tracking（92 个文件变更：74 个修改 + 18 个新增，其中含 13 个新增测试文件、2 个新增 People scope 契约/适配器、2 个 forward-only 迁移及本计划文档）。

---

## Completed Steps

- Step 1（BUG-0158 共享授权基础设施）— Completed
- Step 2（BUG-0148 / D1=A）— Completed
- Step 3（BUG-0155）— Completed
- Step 4（BUG-0149）— Completed
- Step 5（BUG-0150 + BUG-0124）— Completed
- Step 6a（BUG-0157）— Completed
- Step 6b（BUG-0151）— Completed
- Step 6c（BUG-0152）— Completed
- Step 6d（BUG-0153）— Completed
- Step 6e（BUG-0154 / D4=C）— Completed
- Step 6f（BUG-0158）— Completed
- Step 7（BUG-0156）— Completed
- Step 8A（BUG-0159 唯一性/并发 / 处置 A）— Completed（真实 MySQL 证据 NOT RUN）
- Step 8B（BUG-0159 Reopen / D2=A）— Completed
- Step 9（契约/生成物/能力/架构）— Completed
- Step 10（验证与报告）— Completed（真实环境项 NOT RUN/BLOCKED）
- Step 11（BUG-0097 / D3）— BLOCKED — DECISION REQUIRED（未编码）

---

## Verification Result

| 检查 | 结果 |
| ---- | ---- |
| `tests/Feature/People/Lifecycle/IAM/Authorization/Time/Talent/Payroll/Engagement` | PASS（1886 tests / 22448 assertions，最终复跑） |
| `tests/Feature/Payroll`（含 Step 8A/8B） | PASS（228 tests / 1727 assertions） |
| `tests/Contract` | PASS（110 tests / 9805 assertions；452 operations schema/capability 0 violations） |
| `pint --test` | PASS（`{"result":"passed"}`） |
| `phpstan analyse --no-progress` | PASS（0 errors） |
| `artisan capability:audit` | PASS（Capability audit OK） |
| `artisan arch:test` | PASS（Module boundaries OK；7 non-blocking warnings） |
| `node deploy/scripts/openapi-lint.mjs` | PASS（352 paths, 452 operations, 3.1.0） |
| `pnpm openapi:validate` | PASS（18 既有 warning） |
| `pnpm openapi:check` | PASS（generated API current） |
| `pnpm actions:check` / `audit_action_manifest.mjs` | PASS（38 pages, 210 page actions） |
| `pnpm ui-permissions:check` | PASS（rows=124） |
| `pnpm typecheck` | PASS |
| `pnpm lint` | PASS |
| `pnpm test:unit` | PASS（152 files / 1582 tests） |
| `VITE_API_MODE=http pnpm build` | PASS（既有 chunk warning） |
| 路由/页面/UI/文案/模块/单公司审计脚本 | PASS（全部 exit 0，`failures: []`） |
| 真实 MySQL 8.4 迁移/并发（BUG-0159） | `NOT RUN`（无真实 MySQL 环境） |
| 真实 queue worker 公告到点发布（BUG-0150/0124） | `NOT RUN`（无 worker 环境） |
| 真实登录会话 MFA 两姿态 / 浏览器多角色 UI 闭环 | `NOT RUN` |
| 452 路由完整矩阵 / E01–E32 / §31.7 候选逐项复演 | `NOT RUN` |
| `pnpm gate:all` | `NOT RUN` |
| BUG-0097 / D3 | `BLOCKED — DECISION REQUIRED`（保持 ADR-0012，未编码） |

---

## Remaining Risks

- 真实 MySQL 8.4 的生成列 `active_run_slot` 唯一索引/并发事务与迁移重复中止逻辑尚未在真实 MySQL 验证；SQLite 测试仅覆盖同一 SQL 语义的本地路径。上线前必须在 MySQL 8.4 跑迁移预检与双连接并发证据。
- 存量数据库若存在 2027-09 DRAFT 等既有活跃重复样本，迁移将按处置 A 中止并输出清单；上线流程需先人工审计处置后重新迁移。
- 公告延迟发布依赖真实 `queue:work` worker；本轮仅验证代码/队列路径与测试，无真实 worker 消费证据。
- MFA 两姿态的真实浏览器/登录闭环、多角色前端 UI 以及 452 路由矩阵未在真实环境复演。
- `arch:test` 仍有 7 条既有非阻断 warning（动态表名），未在本批处理。
- D4=C 下 `ATTENDANCE_SPECIALIST` 仍无 `workflow.case.decide`，不能审批差旅；这是已确认的产品/权限矩阵差异，不是回归。
- BUG-0097 按 D3 保持 ADR-0012 不接线，属于已接受偏差，未修复。

---

## Final Summary

本次按已确认的 D1=A、D2=A、D3（保持 ADR）、D4=C 与 Step 8 迁移处置 A，完成 BUG-0148–0159 共 12 个确认缺陷的代码修复与 7 个测试/契约新增（含 BUG-0150 解除的 BUG-0124 路径）；未修改角色模板、未放宽授权、未改薪资计算/发布状态机、未删除或改写历史业务行、未改 ADR-0012、未提交/推送。后端受影响 Feature 全量、Contract、Pint、PHPStan、capability/arch、OpenAPI/actions/ui-permissions 及前端 typecheck/lint/unit/build 均在本轮通过；真实 MySQL 8.4 并发/迁移、真实 queue worker、真实登录 MFA/浏览器闭环与全量 `gate:all` 因环境不可用标记为 `NOT RUN`，BUG-0097 按 D3 标记 `BLOCKED — DECISION REQUIRED`，未以既有证据替代本轮真实闭环。
