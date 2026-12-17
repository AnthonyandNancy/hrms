# BUG-0160–0164 审计缺陷闭环 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复审计报告 §32.5 确认的 BUG-0160–BUG-0164（5 个 P2），并修复阻断 `pnpm gate:all` 的 3 个 PHPUnit 夹具错误；恢复公告定时发布/取消、薪资批次并发稳定 409、HR 审批主管已指派差旅、预置组织角色默认范围、考勤导出可授权五条真实业务链路。不扩大权限、不改业务算法、不做无关重构。

**Architecture:** 修复落在各自 owning 模块：
- BUG-0160：IAM 证据比较改为 5 字段规范化逐字段比较；Engagement 派发在 `DB::afterCommit` 内经 `PendingDispatch` 获取 `ShouldBeUnique` 唯一锁；Job 增加 `ShouldBeUnique`、`uniqueId()`、`uniqueFor()`（TTL 覆盖完整延迟，不设上限）。
- BUG-0161：`PayrollRunService::createRun()` 去掉不存在行的 `lockForUpdate()` 间隙锁、依赖 `active_run_slot` 唯一索引；`IdempotentCommand` 把 5xx/并发底层异常在 operation 闭包内重抛；`IdempotencyService::run()` 在完整 `DB::transaction` 边界之外对 `DeadlockException`/并发 `QueryException` 做最多 3 次尝试，reservation 生命周期由外层统一管理；失败清理不覆盖原始异常。
- BUG-0162：不新增 capability、不放宽 `workflow.case.decide` 动态 CASE 语义、不给 HR 角色全局 `workflow.case.admin`；在 Time→Workflow 窄端口增加唯一差旅域覆核参数 `overrideDomainCapability='time.travel.approve'` + 有效理由；直派 pending task 分支优先，仅域覆核路径由 Controller/CaseDecisionService/DecisionService 三层校验（`time.travel.approve` + `workflow.case.decide` + `TRAVEL_REQUEST` 类型 + reason≥10），复用既有 `ActingGrant::admin`/`admin_override` 快照/审计与自审批 409；`reason` 缺省回退 `comment`。
- BUG-0163：`RoleTemplateCatalog` 的 4 个组织级模板全部 122 处 `$ou` 改 `$sub`（`ORG_SUBTREE`）；`SeedRolePresetsCommand::templateAnchor()` 既有 `ORG_SUBTREE` → 根组织 `rootOrgUnitId()` 映射保持不变并经种子测试验证（命令文件不改）。
- BUG-0164：`RoleAuthorizationService` 为 `time.attendance.export` 增加唯一窄白名单只读 owner 解析（`RegisteredResourceCatalog::apiCapabilities()` 中 GET API → 页面 `required_apis`），不泛化到所有 GET 能力；`RoleTemplateCatalog` 仅为 `HR_ADMIN`（COMPANY）与 `ATTENDANCE_SPECIALIST`（ORG_SUBTREE）增加导出 grant；`RolePageAssignmentCatalog` 同步两个模板的 `time.attendance` UI `export` 操作；不改 `service_actions`/page actions 计数与生成器。

**Tech Stack:** PHP 8.4 / Laravel 13.43 / PHPUnit 12 / Eloquent；MySQL 8.4 并发验证 + SQLite 测试库；Vue 3.5 / TypeScript 5.9 / Pinia 3 / Element Plus；OpenAPI 3.1；pnpm 10；Redis queue worker。

**Date:** 2026-12-17（Asia/Singapore）

**Baseline:** 部署基线 `e78cd143`；工作树仅含审计文档/证据变更（`docs/testing/`），业务代码与 `e78cd143` 一致。

**Status:** `IMPLEMENTED — FOCUSED/GATE VERIFIED; REAL CLOSED LOOPS PARTIAL`。Step 1–7 已执行；真实 Redis/MySQL/角色会话/浏览器矩阵仍按本计划标记 `NOT RUN`，等待用户复核后决定是否补跑。

**Self-check status (2026-12-17):** 已按审计报告 §32.5 五条缺陷的验收条件逐项复核源码调用链与现有测试，并重写本计划消除所有未决选项与错误统计。二次自检进一步修正：evidence 固定为 5 字段（`binding_id`/`capability`/`anchor_type`/`anchor_id`/`valid_to`）；`IdempotentCommand` 只对 5xx 或并发异常重抛、4xx 保持 passthrough，`IdempotencyService` reservation 清理仅在完整事务边界外执行；BUG-0162 明确直派/域覆核参数传递与 `resolveActingGrant` 尾部参数顺序；BUG-0163 确认 `SeedRolePresetsCommand` 无需改码并修正 docs 计数/行；BUG-0164 负向 ownerless 示例改为实测列表；`pnpm gate:all` 当前为 22 项。结论：每个缺陷只有一个选定方案，无替代选项；以下执行日志记录了实际实现与验证结果，真实闭环缺口继续保持 `NOT RUN`。

---

## Global Constraints

- 遵守 `AGENTS.md`、`backend/AGENTS.md`、ADR-0004/0008/0012/0024/0027/0034/0042 与 V2.7 规则 19–22。
- 不新增 IAM、不新增第二套权限评估器、不新增页面目录、不新增角色写入路径，不扩大角色或通配权限。
- 页面访问、菜单显示、UI 操作、能力执行、对象范围、字段上限保持独立；不得以管理员通配或跳过后端授权消除失败。
- 保持 one writer per table 与模块边界：跨模块只走 Contracts/窄端口；IAM 不直接写 Time/Engagement 表，Time 不直接写 Workflow 表。
- 迁移 forward-only、匿名类；本计划不新增数据库迁移，不改 `active_run_slot` 唯一索引、`notice_publication_intents` 表结构或 `payroll_runs` 结构。
- 金额只用整数分/Decimal；时间戳 UTC，业务日期由共享 Clock/公司时区计算。
- 路由、OpenAPI 3.1、页面动作/资源清单、生成物和测试同步；禁止手改生成物（必须由既有生成器重新生成）。
- 不新增依赖、UI 库或未来抽象；不做无关重构；只修改本 Plan 白名单文件。
- 测试数据保持合成；不提交真实个人数据、凭证、`.env`、vendor 或 SQLite 数据库。
- 不提交、暂存、推送、部署，除非用户明确指示。
- 未执行的检查记 `NOT RUN`，失败记 `FAIL`，环境阻塞记 `BLOCKED`；不得将 focused/mock PASS 写成真实闭环 PASS。
- PHPUnit 必须使用 `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit`；禁止使用 `artisan test` 包装命令（128 MB php.ini 下 OOM）。

---

## 1. Goal

### 1.1 本次修改目标

1. **BUG-0160**：公告定时发布的取消与真实 Redis worker 到点发布恢复可用；重复 dispatch 不产生重复延迟任务；取消后重排返回 409 `NOTICE_PUBLICATION_CANCELLED`；解除 BUG-0150/0124 的阻塞。
2. **BUG-0161**：并发创建同期间同类型薪资批次稳定得到 201 + 409 `PAYROLL_RUN_ALREADY_EXISTS`，DB 活跃批次恒 1，无 500、无 `There is no active transaction`。
3. **BUG-0162**：`HR_ADMIN`/`HR_SPECIALIST`/`LINE_MANAGER` 可审批其 `time.travel.approve` 目标范围内的主管已指派差旅 Case（200），`ATTENDANCE_SPECIALIST`/范围外/自审批继续拒绝且零写入。
4. **BUG-0163**：预置组织级角色（HR_SPECIALIST、RECRUITER、ATTENDANCE_SPECIALIST、REPORT_VIEWER）默认 grant 覆盖根组织子树范围，不再只命中根直属 1–2 人；范围外仍 403/404。
5. **BUG-0164**：`time.attendance.export` 可被角色授权 API 授予（不再 422 `ACTION_OWNER_UNKNOWN`）；刷新后考勤页导出按钮可见；CSV 仅含授权范围数据；相关动作/权限门禁全绿。
6. **门禁恢复**：修复 3 个 PHPUnit `payroll_runs.active_run_slot` 唯一约束夹具错误；完成一次完整 `pnpm gate:all` 全绿。

### 1.2 不包含内容

- BUG-0097（功能开关未强制）保持 ADR-0012 已接受偏差，不改。
- 报告 §32.10 的 NOT RUN/BLOCKED 项（452 路由全矩阵、MFA 双姿态、真实外部通知 provider、跨时区/DST、多币种/个税、未执行并发稳定性统计、保留清理 live 任务、移动端/多浏览器）不在本计划编码范围；仅做本计划相关回归。
- 不修改薪资计算/发布状态机、Workflow 审批状态机、公告业务状态机、员工主数据规则或 ADR。
- 不重构 `CapabilityAuthorizer` 的整体结构、不统一替换其他模块的权限写法、不新增通用“重试框架”或事件总线。
- 不改变 `workflow.case.decide` 的动态 CASE 语义；不给 ATTENDANCE_SPECIALIST 新增审批权；不给 HR_ADMIN/HR_SPECIALIST 全局 `workflow.case.admin`。
- 不新增考勤导出接口/能力/字段；不改导出 CSV 列与审计语义。
- 不新增任何 CapabilityCatalog 能力；BUG-0162 复用既有 `time.travel.approve`/`workflow.case.decide` 与 `DecisionService` 既有管理员覆核机制。
- 不修复 `frontend-unit` 的已知 flaky（`EmployeePicker` 未能稳定复现，仅隔离/完整复跑通过）；若复跑再次失败，按 Plan Adjustment 处理并如实记录。

### 1.3 成功标准

- 五个缺陷各有 RED→GREEN 测试证据，测试触发真实生产调用链；涉及 Redis/MySQL 的缺陷有真实服务验证证据（Redis worker 消费、MySQL 8.4 并发）。
- BUG-0160：同用户 cancel 200 且 intent CANCELLED；真实 worker 消费后 notice PUBLISHED、intent EXECUTED、attempts≥1；重复 dispatch 唯一延迟任务；取消后重排 409 `NOTICE_PUBLICATION_CANCELLED`。
- BUG-0161：20 轮并发 201+409、无 500/死锁泄漏/`no active transaction`；DB 活跃批次恒 1；幂等键失败后可重试。
- BUG-0162：HR_ADMIN/HR_SPECIALIST/LINE_MANAGER 按范围审批 200 且 Case/Decision/Effect/审计正确；ATTENDANCE_SPECIALIST 403、范围外 403/404、自审批 409、零写入。
- BUG-0163：预置组织角色默认锚点为根组织 `ORG_SUBTREE`；约定范围内员工/详情/导出/招聘 200，范围外 404/403；模板/种子/权限文档/测试一致。
- BUG-0164：角色授权 API 可授 `time.attendance.export`；按钮在授权后可见；ORG_UNIT 3 导出不含范围外 E008；无能力 403；`capability:audit`、`audit_action_manifest`、`ui-permissions`、`route-coverage` 全绿。
- `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit` 无 error/failure；`pnpm gate:all` 一次完整运行全项 EXIT=0。

---

## 2. Current Understanding

### 2.1 当前实现方式

- **BUG-0160**
  - 取消：`NoticePublicationScheduler::cancel()` 在锁内调用 `noticePublicationEvidenceIsCurrent()`；该函数对 `authorization_evidence_json`（Eloquent `array` cast 从 MySQL JSON 读回，键序被重排）与当前捕获数组使用 `===` 比较，确定性返回 false → 恒 404。worker：`run()` → `isExecutableIntent()` 同函数同样恒 false → 空操作，不递增 attempts。
  - 重复 dispatch：`QueueNoticePublicationDispatcher::dispatch()` 在 `DB::afterCommit` 中直接 `Queue::later()`/`Queue::push()`；Laravel 的 `ShouldBeUnique` 只在 `PendingDispatch` 析构/`shouldDispatch()` 中通过 `UniqueLock::acquire()` 获取唯一锁，直接调用队列驱动不会被去重。
  - 重排：`schedule()` 对已存在 intent（`SCHEDULED`/`FAILED`）再次 dispatch 并返回 existing；`cancel()` 将 intent 置 `CANCELLED` 后，`schedule()` 的 existing 分支抛 409 `NOTICE_PUBLICATION_CANCELLED`。
- **BUG-0161**
  - 路由 `POST /v1/payroll/runs`：`capability:payroll.run.prepare,COMPANY` + `IdempotentCommand`；`IdempotencyService::run()` 开启外层 `DB::transaction`；内层 `PayrollRunService::createRun()` 再开 `DB::transaction`，对不存在的 `period+run_type` `lockForUpdate()`（间隙锁）后 insert。并发 insert 在生成的 `active_run_slot` 唯一键处触发 MySQL 死锁（40001/1213）；Laravel 在嵌套事务（`transactions > 1`）将并发错误回滚到下一层并抛 `DeadlockException`；路由 `Pipeline` 捕获并渲染 500 `JsonResponse`（经 `ResponseTrait::withException()` 挂载原始异常）；`IdempotentCommand` 拿到 500 响应作为 `replayable=false` 结果；外层事务随后 `commit()`，MySQL 已回滚 → `PDOException: There is no active transaction` 覆盖原异常。
  - `PayrollRunService::createRun()` 当前只捕获 `UniqueConstraintViolationException`；`PayrollRunConcurrencyTest` 只伪造唯一异常，未覆盖死锁/外层事务恢复。
  - 既有夹具错误：`PayrollRecruitmentDirectoryTest` 在同一 `2026-11`/`REGULAR` 插入 3 条活跃 run；`RetentionTest::seedPayslip()` 每次硬编码 `2019-01`/`REGULAR`/`PUBLISHED`，两次调用违反 `active_run_slot` 唯一约束。
- **BUG-0162**
  - `TravelController::approve()` 先检查 `TimeActor::scopeFor('time.travel.approve')` 的雇佣范围，然后对每个待决 Case 强制 `Authorizer::allows(..., 'workflow.case.decide', AnchorRef::case($caseId))`；`WorkflowCaseAdapter → CaseDecisionService::decide()` 又再次检查同一 `workflow.case.decide` CASE 授权。
  - `HR_ADMIN`/`HR_SPECIALIST` 模板的 `workflow.case.decide` 是 `DYNAMIC assigned_case`（仅本人被指派/成员 Case 可展开），且无 `workflow.case.admin`；主管已指派但 HR 非 Case 成员时 403。
  - `DecisionService::resolveActingGrant()` 已支持管理员覆核（`WorkflowPrincipal::can('workflow.case.admin')` + reason≥10 字符 + `admin_override` 快照/审计 + `WorkflowDecisionGuard` 自审批 409），但 Travel 路径未使用该覆核语义；`WorkflowCasePort::decide()` / `CaseDecisionPort::decide()` / `WorkflowCaseAdapter::decide()` / `CaseDecisionService::decide()` / `DecisionService::decide()` 已逐层带 `?string $reason = null`。
- **BUG-0163**
  - `SeedRolePresetsCommand::templateAnchor()` 把所有需要 anchorId 的 `ORG_UNIT`/`ORG_SUBTREE` 统一设到根组织 `rootOrgUnitId()`；`RoleTemplateCatalog` 中 `HR_SPECIALIST`/`RECRUITER`/`ATTENDANCE_SPECIALIST`/`REPORT_VIEWER` 的组织级 grant 全部用 `$ou = AnchorType::ORG_UNIT`（122 处），而 `ORG_UNIT` 语义仅精确匹配单一组织（不含子树），导致默认角色只覆盖根组织直属 1–2 人。
  - `OrganizationBootstrapService` 已写入 closure 自身行（`ancestor_id=root, descendant_id=root, depth=0`）；`EloquentOrganizationScopeDirectory::descendantOrgUnitIds()` 查询 closure 并包含自身。
- **BUG-0164**
  - `CapabilityCatalog` 已有 `time.attendance.export`（`attendance_day`，anchors `[ORG_UNIT, ORG_SUBTREE, COMPANY]`，`P2_SENSITIVE`，high）；OpenAPI、路由 `GET /v1/time/attendance/records/export`、前端 `canExport` 与生成物均存在。
  - `RoleAuthorizationService::assertActionPagesGranted()` 只认 `serviceActions()`、page read codes 或 `PageActionCatalog::pagesForCapability()`；`generate_action_manifest.mjs` 仅把 `WRITE_METHODS` 放入 page actions/service actions，GET export 无 owner，导致 PUT 角色授权 422 `ACTION_OWNER_UNKNOWN`。
  - `RoleAuthorizationService` 构造函数已注入 `PageActionCatalog $actions` 与 `RegisteredResourceCatalog $registered`；不需要改构造/DI。

### 2.2 涉及模块

| 模块 | 角色 | 文件 |
|---|---|---|
| IAM | 证据比较、角色模板、种子锚点、owner 解析、UI 预设 | `CapabilityAuthorizer.php`、`RoleAuthorizationService.php`、`RoleTemplateCatalog.php`、`RolePageAssignmentCatalog.php`（`SeedRolePresetsCommand.php` 仅验证既有映射，不改） |
| Engagement | 公告定时调度/取消/worker、队列派发、Job 唯一锁 | `QueueNoticePublicationDispatcher.php`、`PublishScheduledNoticeJob.php`（`NoticePublicationScheduler.php` 不改） |
| Platform | 幂等命令异常传播、reservation 生命周期、完整事务边界重试 | `IdempotentCommand.php`、`IdempotencyService.php`、`IdempotencyRunner.php` |
| Payroll | 薪资批次创建、唯一索引兜底 | `PayrollRunService.php` |
| Time | 差旅审批范围/覆核、考勤导出范围 | `TravelController.php`、`TravelService.php`、`WorkflowCasePort.php`、`WorkflowCaseAdapter.php`、`AttendanceWorkspacePage.vue`（已有门控，不改） |
| Workflow | Case 决定、域覆核资格、管理员覆核复用 | `CaseDecisionPort.php`、`CaseDecisionService.php`、`DecisionService.php` |

### 2.3 调用链

- **公告定时**：`POST /v1/engagement/notices/{notice}/schedule` → `NoticeGovernanceController::schedule()` → `NoticePublicationScheduler::schedule()` → `DB::transaction`（写 intent + audit）→ `DB::afterCommit` → `QueueNoticePublicationDispatcher::dispatch()` → `PendingDispatch` → `UniqueLock::acquire()` → Queue；到点 worker → `PublishScheduledNoticeJob::handle()` → `NoticePublicationScheduler::run()` → `isExecutableIntent()`（证据比较）→ `NoticeGovernanceService::publishScheduled()`。
- **薪资批次**：`POST /v1/payroll/runs` → `IdempotentCommand` → `IdempotencyService::run()`（外层 `DB::transaction`）→ `PayrollRunService::createRun()`（内层 `DB::transaction`）→ `PayrollRun`/`PayrollRunMember`/audit → 唯一约束 `active_run_slot`。
- **差旅审批**：`POST /v1/travel/requests/{id}/approve` → `TravelController::approve()`（目标雇佣范围、直派/域覆核资格）→ `CommandRunner` → `TravelService::approve()` → `WorkflowCaseAdapter::decide()` → `CaseDecisionService::decide()`（直派能力检查；非直派时校验 `time.travel.approve` + `workflow.case.decide` + `TRAVEL_REQUEST` + reason）→ `DecisionService::decide()`（node/task/delegation/域覆核 → `ActingGrant::admin`；自审批 409；Decision/CaseEvent/Effect/audit）。
- **组织角色种子**：`iam:seed-role-presets` → `SeedRolePresetsCommand` → `RoleTemplateCatalog` → `templateAnchor()` → `role_capabilities`/`role_pages`/`role_ui_permissions`。
- **考勤导出**：`PUT /v1/roles/{code}/authorization` → `RoleAuthorizationService::assertActionPagesGranted()` → `time.attendance.export` 窄白名单 owner 解析；`GET /v1/time/attendance/records/export` → capability middleware → `AttendanceRecordController::export()` → `AttendanceRecordQuery::exportRows()`。

### 2.4 已确认的影响范围

- `HR_ADMIN`、`HR_SPECIALIST`、`LINE_MANAGER` 差旅审批在真实模板下：主管直接指派 Case 时经理 200；HR 非 Case 成员时 403（BUG-0162）。
- `ATTENDANCE_SPECIALIST` 无 `workflow.case.decide`，范围内审批应保持 403（D4=C 边界，非回归）。
- 预置组织角色的 122 处 `ORG_UNIT` grant 全部只覆盖根组织 id=1。
- `time.attendance.export` 全库 23 个角色持有数为 0；角色授权接口 422，原因 `ACTION_OWNER_UNKNOWN`。
- `payroll_runs.active_run_slot` 已有唯一索引，无需新增迁移；夹具需修正。
- `WorkflowPrincipalBridge` 只传 capability 字符串列表；`WorkflowPrincipal::can()` 不携带 anchor 语义；`AssignedCaseAuthority` 在无具体 Case 时生成 `anchor_id=null` 的 declaration row，使 HR/LINE_MANAGER 的 `WorkflowPrincipal::can('workflow.case.decide')` 为 true，ATTENDANCE_SPECIALIST 为 false。

### 2.5 已核实的关键实现细节

- `CapabilityAuthorizer::noticePublicationEvidence()` / `noticePublicationEvidenceForIdentity()` 返回固定 5 字段：`array{binding_id:int, capability:string, anchor_type:string, anchor_id:int|null, valid_to:string|null}`；`noticePublicationEvidenceIsCurrent()` 当前 `$candidate === $captured`。
- Laravel `PendingDispatch::__destruct()` → `shouldDispatch()` → `UniqueLock::acquire()`；`uniqueId()`/`uniqueFor()` 生效；`UniqueLock::getKey()` 格式 `laravel_unique_job:<xxh128(displayName)>:<uniqueId>`；Job 携带 delay 时 `Dispatcher::pushCommandToQueue()` 调 `Queue::later($delay, ...)`。
- `Queue::fake()` 记录 `pushed`/`delayed`；`PendingDispatch` 经 Bus Dispatcher 最终走 fake 实例，`Queue::assertPushed` / `delayedSize()` 仍可用；`QueueFake` 记录 `uniqueJobs` 并提供 `releaseUniqueJobLocks()`。
- `IdempotencyService::run()` 当前 `execute()` catch 中删除 reservation，外层 catch 再次删除；计划：reservation 只在 `run()` 创建，重试期间保留并在成功时更新为 `COMPLETED`，最终失败在完整 `DB::transaction` 边界外删除一次（try/catch 包裹清理，删除失败不覆盖原异常；不增加“事务层级为 0 才删除”的守卫，避免 RefreshDatabase 测试漏删）。
- `IdempotentCommand` 的 operation closure 目前把任何非 2xx/非 JSON 响应设为 `replayable=false` 返回，不重抛；Laravel `ResponseTrait` 在 `JsonResponse` 上有 `public $exception`，路由 `Pipeline::handleException()`（`prepareDestination()` 捕获 controller 异常）通过 `withException($e)` 挂载原始异常。**4xx 渲染响应同样带 `$exception`**，因此重抛条件必须限制为 `status >= 500` 或并发/死锁异常，不得无条件重抛 `$response->exception`。
- `ManagesTransactions::handleTransactionException()`：MySQL 并发错误在 `transactions > 1` 时回滚到下一层并抛 `DeadlockException`；若 `transactions === 1` 则 `rollBack()` 后（attempt 内不再重试时）直接抛出。`IdempotencyService` 外层 catch 时 `DB::transaction` 已回滚/事务级归零，清理 reservation 不会触发 `There is no active transaction`。
- `PayrollRunService::createRun()` 只 catch `UniqueConstraintViolationException` 并返回 409 `PAYROLL_RUN_ALREADY_EXISTS`；`active_run_slot` 生成列规则：CANCELLED → NULL；CORRECTION OPEN → `CORRECTION:<correction_of_run_id>:<period>`；CORRECTION 非 OPEN → NULL；其余 → `period:run_type`。
- `DecisionService::resolveActingGrant()` 当前签名 `(WorkflowPrincipal $principal, CaseModel $case, DecisionAction $action, array $node, ?string $reason, bool $requireReason = true): ?ActingGrant`；顺序：直接 pending task → null；有效 delegation → delegation；`$principal->can('workflow.case.admin')` → admin override（reason≥10）；否则 `NotFoundException::forResource()`。计划在参数末尾追加 `?string $overrideDomainCapability = null`（放在 `$requireReason` 之后，保持 `approvalContext()` 的 `(..., false)` 位置调用兼容），在 delegation 后、`workflow.case.admin` 前增加差旅域覆核分支。`WorkflowDecisionGuard::assertAllowed()` 对 APPROVE 禁止 requester 自审批（409 `SELF_APPROVAL_FORBIDDEN`），对 admin override 同样生效。`approvalContext()` 的 `can_admin_override` 仅按 `workflow.case.admin`。
- `WorkflowPrincipalBridge` 的 capabilities 来自 `PrincipalAuthorityReader::grants()`；`EloquentAuthorityBindingRepository::effectiveBindings()` 在角色存在 DYNAMIC CASE 声明时追加 `AssignedCaseAuthority::grants()`，无具体 Case 时仍返回 `anchor_id=null` 的 declaration row，因此真实 HR_ADMIN/HR_SPECIALIST/LINE_MANAGER 的 `WorkflowPrincipal::can('workflow.case.decide')` 为 true、ATTENDANCE_SPECIALIST 为 false；`CapabilityAuthorizer::permits()` 以 `matchingBindings !== []` 判定 feature 级声明，`allows(CASE caseId)` 才校验具体 anchor/membership。
- `RoleTemplateCatalog` 15 个模板（测试固定 `assertCount(15)`）；4 个组织模板的 `ORG_UNIT` grant 精确为 HR_SPECIALIST 55、RECRUITER 27、ATTENDANCE_SPECIALIST 32、REPORT_VIEWER 8，共 122 处；替换后这 4 个模板的总 grant 数保持 61/29/38/9（其中 ATTENDANCE_SPECIALIST 在 BUG-0164 再加 1 条 `ORG_SUBTREE` 后为 39）。`templates()` 返回 15 个模板，但 `RoleTemplateCatalog` 类注释与 `docs/02-permissions.md` 表头仍写 "Fourteen" 且 docs 模板表缺 `ONBOARDING_CLERK` 行；本计划同步修正为 Fifteen 并补齐该行，实际模板数量保持 15。
- `RegisteredResourceCatalog::apiCapabilities()` 返回列表（每项 `['api' => 'GET /v1/...', 'capability_codes' => list<string>]`）；`pages()` 返回列表，每项含 `page_code`、`required_read_code`、`required_apis`、`actions`。实测当前 30 个 ownerless GET 能力（含 `time.attendance.export`）；`GET /v1/time/attendance/records/export` 的 owning page 只有 `attendance`（`required_read_code=time.attendance.read`）。**不能采用通用 GET owner 规则**，否则会意外解锁其余 29 个，例如 `time.punch.read`、`time.calendar.read`、`time.attendance.rule.read`、`org.tree.read`、`payroll.payslip.read`（注：`time.attendance.manage`、`platform.import.job.manage`、`system.settings.manage` 已有 page/service owner，不在该 ownerless 集合中）。
- `Step42AuthorizationBoundaryTest::test_shipped_hr_ui_presets_remain_read_only` 的 data provider `hrRoles()` 仅覆盖 `HR_ADMIN`、`HR_SPECIALIST`，并断言每个 preset 的所有 operations 均为 `['read']`；BUG-0164 修改 `HR_ADMIN` 的 `time.attendance` 后必须精确更新该测试。
- `TravelController::approve()` 请求体当前只有 `decision`、`comment`；OpenAPI `approveTravelRequest` 无 `reason`；前端 `TravelApprovalPanel.vue` 提交 `{ decision, comment }`，`TravelWorkspace.spec.ts` 断言无 reason 时精确 body 为 `{ decision: 'APPROVE', comment: 'Synthetic approval' }`。
- `TravelService::approve()` 内部对 primary case 与 pending change case 分别调用 `$this->workflow->decide($decisionCaseId, $action, $comment)` / `$this->workflow->decide($changeCaseId, $action, $comment)`，目前未传 reason/覆核参数；`TimeApprovalEffectTest` 有源码断言要求 `approve()` 方法内出现 `$this->workflow->decide(` 且不含 `->lockForUpdate(`/`->forceFill(` 等。
- `RoleAuthorizationService::assertActionPagesGranted()` 内已有 `$serviceActions`、`$pageReadCodes`、`$this->actions->pagesForCapability($capability)` 判定；owner 为空时 422 `ACTION_OWNER_UNKNOWN`；owned pages 未被角色页面覆盖时 422 `PAGE_REQUIRED_FOR_ACTION`。
- `RolePageAssignmentCatalog::uiPermissionsForRole()` 当前 `HR_ADMIN`、`HR_SPECIALIST`、`ATTENDANCE_SPECIALIST`、`LINE_MANAGER` 的 `time.attendance` 均为 `['read']`；`ui_business_permissions` 的 `time.attendance` 已有 `export` 操作（前端目录已存在）。
- `backend/tests/Contract/V27RegisteredResourceContractTest.php` 固定 38 pages / 210 page actions / 49 service actions / 238 writes；不得改变 `service_actions`、`page_actions`、`scripts/generate_action_manifest.mjs` 或生成物计数。

---

## 3. Implementation Steps

### Step 1: 修复 BUG-0160（公告证据比较、取消/worker、重复 dispatch）

#### Target

- `CapabilityAuthorizer::noticePublicationEvidenceIsCurrent()` 不再对关联数组用 `===`；evidence 生产方法与比较方法共用同一 5 字段规范化 helper。
- `QueueNoticePublicationDispatcher::dispatch()` 在 `DB::afterCommit()` 内经 `PendingDispatch` 派发，使 `ShouldBeUnique` 生效。
- `PublishScheduledNoticeJob` 实现 `ShouldBeUnique`，`uniqueId()` 包含 `noticeId`、`revisionNo`、计划发布时间；`uniqueFor()` TTL 覆盖完整延迟 + 1 小时，不设固定上限（长延迟不截断）。
- 旧 delayed job 到点必须经 `isExecutableIntent()` 安全 no-op；取消后再次 schedule 必须 409 `NOTICE_PUBLICATION_CANCELLED`。
- `NoticePublicationScheduler.php` **不修改**（其状态机、证据调用与本缺陷修复无关）。
- 补键序重排、cancel、真实 worker、重复 dispatch 去重、取消后重排 409、BUG-0150/0124 回归测试。

#### Current Behavior

- `CapabilityAuthorizer::noticePublicationEvidenceIsCurrent()` 用 `$candidate === $captured`，MySQL JSON 键序重排导致恒 false；取消返回 404，worker 空操作且 attempts=0。
- `QueueNoticePublicationDispatcher::dispatch()` 直接 `Queue::later()`/`Queue::push()`，绕过 `PendingDispatch`，同一 revision 多次调度产生重复延迟任务。
- `PublishScheduledNoticeJob` 仅有 `noticeId`/`revisionNo`，无唯一锁语义。

#### Change

1. **`backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php`**
   - 新增私有规范化 helper：
     ```php
     /**
      * @param  array<string, mixed>  $evidence
      * @return array{binding_id:int, capability:string, anchor_type:string, anchor_id:int|null, valid_to:string|null}
      */
     private function normalizeNoticePublicationEvidence(array $evidence): array
     {
         return [
             'binding_id' => (int) ($evidence['binding_id'] ?? 0),
             'capability' => (string) ($evidence['capability'] ?? ''),
             'anchor_type' => strtoupper((string) ($evidence['anchor_type'] ?? '')),
             'anchor_id' => isset($evidence['anchor_id']) ? (int) $evidence['anchor_id'] : null,
             'valid_to' => isset($evidence['valid_to']) ? (string) $evidence['valid_to'] : null,
         ];
     }
     ```
   - 新增私有比较 helper（固定 5 字段顺序，逐字段 `===`）：
     ```php
     /**
      * @param  array<string, mixed>  $left
      * @param  array<string, mixed>  $right
      */
     private function noticePublicationEvidenceMatches(array $left, array $right): bool
     {
         $left = $this->normalizeNoticePublicationEvidence($left);
         $right = $this->normalizeNoticePublicationEvidence($right);

         return $left['binding_id'] === $right['binding_id']
             && $left['capability'] === $right['capability']
             && $left['anchor_type'] === $right['anchor_type']
             && $left['anchor_id'] === $right['anchor_id']
             && $left['valid_to'] === $right['valid_to'];
     }
     ```
   - `noticePublicationEvidence()` 与 `noticePublicationEvidenceForIdentity()` 构造数组后逐项经 `normalizeNoticePublicationEvidence()` 返回，保持原字段名/契约不变。
   - `noticePublicationEvidenceIsCurrent()` 将 `if ($candidate === $captured)` 改为 `if ($this->noticePublicationEvidenceMatches($candidate, $captured))`。
   - 不改变 `matchingBindings`/`matchingAnchorType`/`anchorAllows` 授权语义；不新增字段。

2. **`backend/app/Modules/Engagement/Services/QueueNoticePublicationDispatcher.php`**
   - 保留 `DB::afterCommit()` 与 intent 查询/`planned_publish_at` 空值保护。
   - 用以下唯一实现替换 `Queue::later()`/`Queue::push()`（移除 `Queue` facade import）：
     ```php
     $job = new PublishScheduledNoticeJob(
         $noticeId,
         $revisionNo,
         $intent->planned_publish_at->utc()->toIso8601String(),
     );
     $delaySeconds = max(
         0,
         (int) ceil($this->clock->now()->utc()->diffInSeconds($intent->planned_publish_at->utc(), false)),
     );
     dispatch($job->delay($delaySeconds));
     ```
     `dispatch($job->delay($delaySeconds))` 返回临时 `PendingDispatch`；语句结束时其析构函数立即执行 `shouldDispatch()` → `UniqueLock::acquire()`，随后经 Bus Dispatcher 调 `Queue::later()`（`delay` 已设置，含 0 延迟）或 `Queue::push()`。所有派发都在 `DB::afterCommit` 回调内完成，不再直接调用 `Queue::later()`/`Queue::push()`。
   - 不得吞派发异常；保持调用方传播。

3. **`backend/app/Modules/Engagement/Jobs/PublishScheduledNoticeJob.php`**
   - `final class PublishScheduledNoticeJob implements ShouldQueue, ShouldBeUnique`。
   - 构造函数（新增私有只读计划时间，保持既有两参数调用兼容，且 `get_object_vars()` 在类外只暴露 public 属性）：
     ```php
     public function __construct(
         public readonly int $noticeId,
         public readonly int $revisionNo,
         private readonly ?string $plannedPublishAt = null,
     ) {}
     ```
   - 新增（使用容器 `Clock` 计算 TTL，测试 `FrozenClock` 下可精确断言；需 `use App\Shared\Time\Clock;` 与 `use Carbon\CarbonImmutable;`）：
     ```php
     public function uniqueId(): string
     {
         return sprintf('%d:%d:%s', $this->noticeId, $this->revisionNo, $this->plannedPublishAt ?? '');
     }

     public function uniqueFor(): int
     {
         if ($this->plannedPublishAt === null) {
             return 3600;
         }

         $plannedAt = CarbonImmutable::parse($this->plannedPublishAt, 'UTC');
         $delay = max(0, (int) ceil(app(Clock::class)->now()->utc()->diffInSeconds($plannedAt, false)));

         return max(3600, $delay + 3600);
     }
     ```
   - `uniqueFor()` 不设上限（Laravel `Lock` TTL 支持任意秒数）；计划时间缺失时返回 3600；延迟多久 TTL 都等于 `max(3600, delay + 3600)`。
   - `handle()` 保持 `$scheduler->run($this->noticeId, $this->revisionNo)` 不变。
   - 既有 `test_key_only_job_carries_only_notice_and_revision_ids` 仍通过（两参数构造、public 字段仅 `noticeId`/`revisionNo`、无 `initiator`/`principal`/`authVersion`）。

4. **`backend/app/Modules/Engagement/Services/NoticePublicationScheduler.php` — 明确不修改**
   - `schedule()`/`cancel()`/`run()`/`isExecutableIntent()` 已包含完整状态机、evidence 校验、计划时间比对、旧 job no-op 与 attempts 递增；修复 evidence 比较后即恢复。
   - 不将本文件列入 Changed Files；若实施时发现确有必要修改，必须先以 Plan Adjustment 审批。

5. **OpenAPI / 前端**
   - 本缺陷不改 API 契约与前端；仅调度/取消/worker 行为恢复。

#### Reason

规范化逐字段比较消除 MySQL JSON 键序依赖；`PendingDispatch` + `ShouldBeUnique` 是 Laravel 唯一锁的唯一入口；`uniqueId()` 含 `noticeId`/`revisionNo`/计划时间，使同一计划时间的重复 dispatch 被 `UniqueLock` 去重、不同计划时间生成不同唯一键；`uniqueFor()` 覆盖完整延迟 + 1 小时避免锁提前过期；旧任务到点安全 no-op 保证取消后的状态机一致性。

#### Risk

- `Queue::fake()` 下 `PendingDispatch` 仍先经 `UniqueLock::acquire()`（测试环境 `CACHE_STORE=array`）；`QueueFake` 记录 `uniqueJobs` 并支持 `releaseUniqueJobLocks()`。同一测试内若需在同一 `uniqueId` 被去重后再次真实派发，测试须显式调用 `Queue::releaseUniqueJobLocks()`，不得依赖隐式释放。
- `uniqueFor()` 通过容器 `Clock` 读取当前 UTC 时间；测试使用 `FrozenClock` 可精确断言 `delay + 3600`，不使用真实系统时钟近似。
- `noticePublicationEvidenceIsCurrent()` 改为逐字段比较后，仍只比较 5 个白名单字段，不引入额外授权语义。
- 不在 `QueueNoticePublicationDispatcher` 捕获异常；派发失败继续向调用方传播。
- 不修改 `NoticePublicationIntent` 表结构或状态机；不新增队列连接。

#### Verification

- Focused 单测/特性（TDD：先 RED 后 GREEN）：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Engagement/NoticePublicationSchedulerTest.php tests/Feature/Engagement/NoticeApprovalProjectionTest.php
  ```
- 需新增测试：
  - `test_capability_authorizer_evidence_comparison_is_key_order_independent`：在真实 `CapabilityAuthorizer` + 真实 `AuthorityBinding`（`engagement.notice.publish`）下，用 `noticePublicationEvidenceForIdentity()` 捕获 5 字段 evidence，逐行 `array_reverse(..., true)` 重排键序后调用 `noticePublicationEvidenceIsCurrent()` 必须 true；修改 `binding_id`/`valid_to`/anchor 后必须 false；`noticePublicationEvidence()` 与 `noticePublicationEvidenceForIdentity()` 输出固定 5 字段顺序。
  - `test_cancel_succeeds_with_reordered_persisted_evidence`：通过测试 helper 为 manager 建立匹配发布锚点的真实 `AuthorityBinding`（`engagement.notice.publish`），将 `NoticePublicationAuthorizationEvidenceReader` 绑定为真实 `NoticePublicationAuthorizationEvidence`（不是现有 `Recording...` fake）；`schedule()` 后将 intent 的 `authorization_evidence_json` 每行键序反转再保存；`cancel()` 返回 200、intent `CANCELLED`、notice 保持 `APPROVED`、`isExecutable()` false；随后再 `schedule()` 返回 409 `NOTICE_PUBLICATION_CANCELLED`。
  - 在既有 `test_cancel_records_actor_reason_and_disables_the_revision_intent` 中保留/补充 notice 仍 `APPROVED` 断言。
  - `test_reschedule_after_cancel_returns_409_notice_publication_cancelled`：cancel 后再次 schedule 409 `NOTICE_PUBLICATION_CANCELLED`。
  - `test_duplicate_dispatch_creates_one_delayed_job_and_uses_unique_lock`：同一 notice/revision/plan 重复 dispatch，`Queue::assertPushed(PublishScheduledNoticeJob::class, 1)`、`delayedSize() === 1`；Job 实现 `ShouldBeUnique`；`uniqueId()` 随 `noticeId`/`revisionNo`/`plannedAt` 变化；`uniqueFor()` 在 `FrozenClock` 下等于 `max(3600, delay + 3600)`。
  - 既有 `test_future_schedule_queues_at_planned_time_and_runs_when_due` 保持通过并继续断言 `Queue::assertPushed(PublishScheduledNoticeJob::class, 1)` 与 `delayedSize() === 1`。
  - `test_cancelled_or_rescheduled_old_job_is_safe_noop_at_due_time`：旧 job 到点（intent CANCELLED 或 plannedAt 不匹配）`run()` 不发布、不增 attempts。
  - 真实队列 worker 闭环（部署 compose 为 `queue:work redis`；需环境，未执行记 `NOT RUN`/`BLOCKED`）：启动真实 worker 后将计划时间设为当前/过去，worker 消费后断言 notice `PUBLISHED`、intent `EXECUTED`、attempts≥1；随后复测 BUG-0150 与 BUG-0124 链路。
- 契约/门禁：`node scripts/audit_action_manifest.mjs`、`pnpm openapi:lint`、`pnpm openapi:validate`、`pnpm openapi:check` 无变化仍绿。

---

### Step 2: 修复 BUG-0161（并发创建薪资批次的事务异常传播与死锁处理）

#### Target

- `PayrollRunService::createRun()` 不持有不存在行的间隙锁；并发由 `active_run_slot` 唯一索引仲裁；唯一冲突返回 409 `PAYROLL_RUN_ALREADY_EXISTS`（尽量带 `run_id`）。
- `IdempotentCommand` 识别 5xx/并发底层异常并在 operation 闭包内重抛，不再把 500 响应当业务结果返回；4xx 业务失败保持 `replayable=false` 不缓存。
- `IdempotencyService` 在完整 `DB::transaction` 边界之外对死锁做有限重试，reservation 由 `run()` 统一创建/删除；清理失败不覆盖原始异常。
- 修复 3 个夹具错误；真实并发 20 轮验证无 500/无 `There is no active transaction`。

#### Current Behavior

- `createRun()` 在 `DB::transaction` 内查现有活跃 run 并 `lockForUpdate()`，不存在行产生 gap lock，并发 insert 在 `active_run_slot` 唯一键处死锁。
- 死锁触发 MySQL 隐式回滚整个事务；错误经路由渲染为 500 响应，`IdempotentCommand` 将其作为 `replayable=false` 结果返回，外层 `IdempotencyService` 再次 commit 抛 `PDOException: There is no active transaction`。
- `PayrollRunService` 仅 catch `UniqueConstraintViolationException`，无并发错误传播/重试分层。

#### Change

1. **`backend/app/Modules/Payroll/Services/PayrollRunService.php`**
   - `createRun()` 保持全部业务校验（period、scheme、runType、CORRECTION 拒绝、audit、成员写入）。
   - 移除 `lockForUpdate()`；改为普通快照读的快速检查（无锁 `first()`，若已存在活跃 run 直接抛 409 `PAYROLL_RUN_ALREADY_EXISTS` 并带 `run_id`），该查询不作为并发防线。
   - 保留内层 `DB::transaction` 用于 run + member + audit 原子性；内层**不 catch 死锁、不重试**。
   - 在内层 `DB::transaction` 外捕获 `UniqueConstraintViolationException`（含 `active_run_slot`）：映射 409 `PAYROLL_RUN_ALREADY_EXISTS`；在 catch 中尽力以普通读查回已有 active run 返回 `run_id`，查不到只返回 `reason`；不吞其他异常（尤其不 catch `DeadlockException`）。

2. **`backend/app/Modules/Platform/Contracts/IdempotencyRunner.php`**
   - `run()` 增加带默认值的尾部参数 `bool $retryOnDeadlock = false`（既有调用不受影响）：
     ```php
     public function run(
         int $principalId,
         string $scope,
         string $key,
         array $payload,
         Closure $operation,
         bool $retryOnDeadlock = false,
     ): IdempotentResult;
     ```

3. **`backend/app/Modules/Platform/Http/Middleware/IdempotentCommand.php`**
   - 在 operation closure 中拿到 `$response = $next($request)` 后：
     ```php
     $status = $response->getStatusCode();
     $exception = $response instanceof JsonResponse ? $response->exception : null;

     if ($exception instanceof Throwable
         && ($status >= 500 || $this->isConcurrencyFailure($exception))) {
         throw $exception;
     }

     if ($status >= 500) {
         throw new RuntimeException('The command failed with a server error response.');
     }

     if (! $response instanceof JsonResponse || $status < 200 || $status >= 300) {
         $passthrough = $response;

         return [
             'http_status' => $status,
             'body' => [],
             'replayable' => false,
         ];
     }
     ```
     新增私有 helper（add imports `Illuminate\Database\DeadlockException`、`Illuminate\Database\QueryException`、`RuntimeException`、`Throwable`）：
     ```php
     private function isConcurrencyFailure(Throwable $exception): bool
     {
         if ($exception instanceof DeadlockException) {
             return true;
         }

         if ($exception instanceof QueryException) {
             $sqlState = (string) ($exception->errorInfo[0] ?? $exception->getCode());
             $driverCode = (int) ($exception->errorInfo[1] ?? 0);

             if ($sqlState === '40001' || $driverCode === 1213 || (int) $exception->getCode() === 40001) {
                 return true;
             }
         }

         return (new \Illuminate\Database\ConcurrencyErrorDetector)->causedByConcurrencyError($exception)
             || ($exception->getPrevious() !== null && $this->isConcurrencyFailure($exception->getPrevious()));
     }
     ```
   - 该重抛发生在 operation closure 内，由 `IdempotencyService::run()` 的 `DB::transaction` catch 捕获；不在中间件层重试。
   - 5xx/并发重抛检查必须在设置 `$passthrough` 之前执行；仅 4xx/非 JSON/非 2xx 分支设置 `$passthrough = $response` 并返回 `replayable=false`。
   - 4xx 业务异常（Validation/Conflict/NotFound/Authorization 等渲染的 `JsonResponse`，即使 `$response->exception` 已挂载）因 `status < 500` 且 `isConcurrencyFailure()` false，保持既有 `replayable=false` passthrough，不重抛、不缓存、不改错误语义；成功 201/200 replay、非 JSON 成功不存储逻辑保持不变。
   - 5xx 但有 `$response->exception` 时重抛原异常；5xx 无异常（或非 `JsonResponse` 500）时抛 `RuntimeException`，确保外层事务感知失败而非被当作普通响应提交。
   - `idempotency->run(...)` 调用尾部传 `retryOnDeadlock: true`。

4. **`backend/app/Modules/Platform/Services/IdempotencyService.php`**
   - `run()` 增加尾部 `bool $retryOnDeadlock = false`；reservation 创建逻辑（含唯一冲突竞态处理）保持不变，但创建后进入：
     ```php
     $attempts = $retryOnDeadlock ? 3 : 1;
     $attempt = 0;

     while (true) {
         $attempt++;

         try {
             return DB::transaction(fn (): IdempotentResult => $this->execute($record, $operation));
         } catch (Throwable $exception) {
             if ($attempt < $attempts && $this->isDeadlockException($exception)) {
                 usleep(random_int(50_000, 150_000));

                 continue;
             }

             $this->releaseReservation($record);

             throw $exception;
         }
     }
     ```
   - `isDeadlockException(Throwable $e): bool`：`$e instanceof DeadlockException`，或 `$e instanceof QueryException` 且满足以下任一：SQLSTATE `40001`（`$e->getCode()` / `$e->errorInfo[0]`），或 `errorInfo[1] === 1213`，或消息包含 Laravel `ConcurrencyErrorDetector` 的死锁/锁等待关键词（`Deadlock found when trying to get lock`、`deadlock detected`、`Lock wait timeout exceeded`、`database is locked` 等）；同时沿 `$e->getPrevious()` 链检查一层，以覆盖包装异常。
   - `execute()` 中 **删除 catch 内的 `$record->delete()`**：仅 `replayable=false` 删除 reservation 并返回；成功写 `COMPLETED`；Throwable 直接向上抛，由 `run()` 在完整事务边界外统一清理。
   - `releaseReservation(IdempotencyKey $record): void`：仅在最终失败且 `DB::transaction` 已回滚/展开后调用，直接执行 `IdempotencyKey::query()->whereKey($record->getKey())->delete()`，整体包裹 `try/catch (Throwable)` 确保清理失败（如连接异常）不覆盖原始异常。**不增加“事务层级为 0 才删除”的守卫**：RefreshDatabase 测试仍在外层测试事务中，删除应在该事务内生效（既有 `test_failed_key_is_released_and_can_be_reused` 依赖此行为）；测试环境下 `DB::transaction` 抛错后内层 savepoint 已回滚，删除本身安全。
   - 重试期间 reservation 保留为 `IN_PROGRESS` 并复用同一 `$record`，不重新插入；只有最终失败或 `replayable=false` 才删除。
   - 保持 `resume()`/`hash()`/`normalize()` 与同 key 异 payload 409、成功 replay、4xx 不缓存、非 JSON 成功不存储语义不变。
   - `CommandRunner` 等其他 `IdempotencyRunner` 调用不传 `retryOnDeadlock`，保持默认 false（不在已开启的外层事务里重试）。

5. **夹具修复（与 Step 6 同一批测试文件，本步先写失败测试）**
   - `backend/tests/Feature/Reporting/PayrollRecruitmentDirectoryTest.php`：
     - 保留 `2026-11`/`REGULAR` 的 PUBLISHED run（gross 200000、published_at 2026-11-20）；
     - DRAFT run 改为 `2026-10`（`earning_period_start=2026-10-01`、`earning_period_end=2026-10-31`、`posting_period=2026-10`、`pay_date=2026-10-31`、`cutoff_at=2026-10-31 00:00:00`）；
     - 未来 PUBLISHED run 改为 `2026-12`（`earning_period_start=2026-12-01`、`earning_period_end=2026-12-31`、`posting_period=2026-12`、`pay_date=2026-12-20`、`cutoff_at=2026-12-20 00:00:00`、`published_at=2026-12-20 00:00:00`）；
     - 保持 `costByEntity('2026-11-23')` 只返回 1 条 200000/150000/123456 的断言。
   - `backend/tests/Feature/RetentionTest.php::seedPayslip(string $publishedAt)`：
     - `$period = substr($publishedAt, 0, 7);`（现有调用月份为 `2019-01`、`2019-02`、`2025-01`，均不同）；
     - `period`/`posting_period` 用 `$period`，`earning_period_start = $period.'-01'`，`earning_period_end = date('Y-m-t', strtotime($period.'-01'))`，`pay_date` 用同一月末 `date('Y-m-t', strtotime($period.'-01'))`；`cutoff_at`/`published_at`/时间戳保持 `$publishedAt.' 00:00:00'`；
     - 不改变 payslip `published_at` 与 retention 候选/清理断言语义。

6. **OpenAPI / 前端**
   - 不改契约；错误响应仍按既有 201/409/500 契约，修复后并发稳定 201/409。

#### Reason

间隙锁是死锁根因，唯一索引已是数据库最终仲裁；异常必须在完整事务边界外处理才能避免 `There is no active transaction`；有限重试只在 `IdempotencyService::run()` 的完整事务边界之外做，内层不重试；`retryOnDeadlock` 仅由 `IdempotentCommand` 开启，避免 `CommandRunner` 等嵌套事务调用方在已回滚外层事务中不安全重试。

#### Risk

- 移除 `lockForUpdate()` 后依赖 `active_run_slot` 唯一索引：不修改既有迁移；保留非锁定快速检查仅改善常见重复请求的 409 文案。
- 重试最多 3 次尝试（首次 + 2 次重试），仅对 40001/1213/死锁消息生效；其他异常立即传播。
- `IdempotentCommand` 的 5xx 重抛会使 5xx 经 `IdempotencyService` 清理 reservation 后抛给全局异常处理渲染；不得把 5xx 缓存为成功。
- 仅 5xx 或 `DeadlockException`/并发 `QueryException` 重抛；4xx `JsonResponse` 即使挂载 `$response->exception` 也不得重抛，避免改变 Validation/Conflict/NotFound/Authorization 的 passthrough 语义。
- SQLite 下 `RefreshDatabase` 外层事务与 MySQL 嵌套事务语义不同：单元测试显式传入 `retryOnDeadlock: true` 验证重试与清理；生产路径由 `IdempotentCommand` 开启。
- 409 的 `run_id` 为尽力而为；不能为查 `run_id` 引入跨模块写或锁。

#### Verification

- Focused（TDD）：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Payroll/PayrollRunConcurrencyTest.php tests/Feature/Platform/IdempotentCommandHttpTest.php tests/Unit/IdempotencyServiceTest.php tests/Feature/Reporting/PayrollRecruitmentDirectoryTest.php tests/Feature/RetentionTest.php
  ```
- 新增/增强测试：
  - `IdempotencyServiceTest::test_retry_on_deadlock_reenters_full_transaction_and_completes`：`retryOnDeadlock: true`，operation 首次抛 `DeadlockException`、第二次成功；断言 operation 执行 2 次、最终 `COMPLETED`、无残留 reservation、无 `There is no active transaction`。
  - `IdempotencyServiceTest::test_persistent_deadlock_cleans_reservation_and_propagates_original_exception`：连续抛死锁至上限；断言 reservation 清零（在 RefreshDatabase 外层事务中仍可见删除）、抛出的仍是原始 `DeadlockException`、无 `There is no active transaction`。
  - `IdempotencyServiceTest::test_retry_flag_defaults_off`：默认不重试，operation 只执行 1 次并传播异常。
  - `IdempotentCommandHttpTest::test_5xx_exception_is_rethrown_and_not_cached`：注册测试路由在 `IdempotentCommand` 下抛 `RuntimeException`；断言 HTTP 500、不写入 `COMPLETED`、reservation 释放、再次调用可执行（非 replay）。
  - `IdempotentCommandHttpTest::test_deadlock_exception_is_retried_by_middleware`：测试路由首次抛 `DeadlockException('Deadlock found when trying to get lock; try restarting transaction')`、第二次返回 201；断言最终 201、路由执行 2 次、idempotency key 最终 `COMPLETED`。
  - `IdempotentCommandHttpTest::test_4xx_validation_remains_non_replayable_passthrough`：沿用既有 422 不缓存断言。
  - `PayrollRunConcurrencyTest::test_create_run_does_not_lock_missing_slot`：用反射读取 `PayrollRunService::createRun()` 方法源码并断言不含 `lockForUpdate(`；既有唯一冲突 409 零残留/取消释放 slot 测试保持通过。
  - 两个夹具测试文件的原有断言全部通过且 3 errors 消失。
- 真实 MySQL 8.4 并发（需环境，未执行记 `NOT RUN`）：20 轮、2/6 并发 `POST /v1/payroll/runs` 同 period/run_type/不同 Idempotency-Key；断言只出现 201/409、无 500、无 `There is no active transaction` 日志、DB 每 period/type 活跃 run=1；同 key 并发 replay 正常。
- 全量门禁首项使用 `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit`，禁用 `artisan test` 包装命令。

---

### Step 3: 修复 BUG-0162（HR_ADMIN/HR_SPECIALIST/LINE_MANAGER 审批主管已指派差旅）

#### Target

- 本缺陷不新增 capability、不改 `RoleTemplateCatalog`（模板调整仅在 Step 4/5）、不放宽 `workflow.case.decide` 动态 CASE 语义、不给 HR 全局 `workflow.case.admin`。
- `HR_ADMIN`/`HR_SPECIALIST` 在 `time.travel.approve` 目标雇佣范围内、非 Case 成员且无 pending task 时，凭有效理由（≥10 字符，缺省回退 `comment`）走差旅域覆核审批 `TRAVEL_REQUEST` Case，返回 200，并写 Decision/CaseEvent/Effect、`admin_override` 快照与 `workflow.decision.admin_override` 审计。
- `LINE_MANAGER`（MANAGED 锚点）作为 pending task 审批人且 `time.travel.approve` MANAGED 范围覆盖 trip employment 时无需 reason → 200 直派路径；非 pending task 审批人不因 MANAGED `allows(CASE)` 为 true 获得管理员覆核（保持既有 404，不扩大对象权限）。
- `ATTENDANCE_SPECIALIST`（无 `workflow.case.decide`）继续 403；范围外 403/404；自审批 409 `SELF_APPROVAL_FORBIDDEN`；所有拒绝零写入。
- BUG-0154/D4=C 回归通过。

#### Current Behavior

`TravelController::approve()` 对每个待决 Case 调 `Authorizer::allows(principal, 'workflow.case.decide', AnchorRef::case($caseId))`，HR 非 Case 成员被拒 403；`CaseDecisionService::decide()` 再次做同一检查；`DecisionService::resolveActingGrant()` 仅在 `WorkflowPrincipal::can('workflow.case.admin')` 时才返回 `ActingGrant::admin()`，但 HR 模板无该能力且 `WorkflowPrincipalBridge` 只传 capability 字符串，不携带 CASE/COMPANY anchor 信息。既有 `TravelApprovalAuthorizationTest::useRealApprovalAuthorization()` 给 Fake principal 注入了 `workflow.case.admin`，因此旧测试掩盖了真实模板缺口；真实模板中 `WorkflowPrincipal::can('workflow.case.decide')` 对 HR_ADMIN/HR_SPECIALIST/LINE_MANAGER 为 true、对 ATTENDANCE_SPECIALIST 为 false，权限判定必须结合 `CapabilityAuthorizer::permits()` 与 `WorkflowPrincipalBridge` 的真实能力列表。

#### Change

**唯一方案（写死）：差旅专用域覆核（domain-scoped override）**，复用既有 `Authorizer`、`WorkflowDecisionGuard`、`DecisionService` 管理员覆核/审计，不引入第二授权器、不新增能力。

1. **`backend/app/Modules/Time/Contracts/WorkflowCasePort.php`**
   - `decide()` 签名写死为：
     ```php
     public function decide(
         int $caseId,
         string $action,
         string $comment,
         ?string $reason = null,
         ?string $overrideDomainCapability = null,
     ): void;
     ```
     `$overrideDomainCapability` 仅允许 `null` 或 `'time.travel.approve'`；其他非 null 值在 TravelService/CaseDecisionService/DecisionService fail closed（`NotFoundOrForbiddenException`/403），不得退回或扩宽直接授权检查。

2. **`backend/app/Modules/Time/Adapters/WorkflowCaseAdapter.php`**
   - `decide()` 同步签名并将 `reason` 与 `overrideDomainCapability` 通过命名参数透传：
     ```php
     $this->decisions->decide(
         userId: $principal->userId,
         caseId: $caseId,
         action: $action,
         comment: $comment,
         businessDate: $case['business_date'],
         reason: $reason,
         overrideDomainCapability: $overrideDomainCapability,
     );
     ```
   - `OvertimeRequestService`（4 参数调用）与其他调用不传新参数时保持原行为（`null`）。

3. **`backend/app/Modules/Time/Http/Controllers/TravelController.php`**
   - 请求体验证新增非必填 `reason`：
     ```php
     'reason' => ['sometimes', 'nullable', 'string', 'max:2000'],
     ```
   - 保留现有 `time.travel.approve` 目标雇佣范围检查（范围外 `NotFoundOrForbiddenException` 404）。
   - 收集并去重 `$decisionCaseIds`（trip primary case + pending change case，保持现有来源）。
   - 计算 `$effectiveReason`：
     ```php
     $requestedReason = trim((string) ($data['reason'] ?? ''));
     $effectiveReason = $requestedReason !== '' ? $requestedReason : trim((string) ($data['comment'] ?? ''));
     ```
   - 直接授权判定与域资格：
     ```php
     $direct = true;
     foreach ($decisionCaseIds as $caseId) {
         if (! $this->authorizer->allows(
             $principal,
             'workflow.case.decide',
             AnchorRef::case($caseId),
             $today,
         )) {
             $direct = false;
             break;
         }
     }

     $domainQualified = $this->authorizer->permits($principal, 'time.travel.approve', $today)
         && $this->authorizer->permits($principal, 'workflow.case.decide', $today);

     if (! $direct) {
         if (! $domainQualified) {
             throw new AuthorizationException('This action is unauthorized.');
         }

         if (mb_strlen($effectiveReason) < 10) {
             throw new ValidationException(
                 ['reason' => ['A travel approval override requires a reason of at least 10 characters.']],
                 'A travel approval override requires a reason of at least 10 characters.',
                 ['reason' => 'TRAVEL_APPROVAL_REASON_REQUIRED'],
             );
         }
     }

     $travelOverrideDomainCapability = $direct ? null : 'time.travel.approve';
     $travelOverrideReason = $direct ? null : ($effectiveReason !== '' ? $effectiveReason : null);
     ```
   - 语义说明：
     - 并非全部直接授权时，资格不成立抛 `AuthorizationException` 403（ATTENDANCE_SPECIALIST 因无 `workflow.case.decide` 在此 403）；资格成立但 `effectiveReason < 10` 在 `CommandRunner`/事务前抛 422，零写入。
     - 全部直接授权时 `$travelOverrideDomainCapability = null`、`$travelOverrideReason = null`：直派 pending task/delegation 由 `DecisionService` 既有分支处理（无需 reason）；固定 CASE 成员或无 pending task 的 MANAGED `allows(CASE)` 调用方不会借域覆核升级为 `ActingGrant::admin`，仍按既有 `NotFound` 拒绝。
   - 构造 `$payload` 含 `travel_id`、`decision`、`comment`、`reason`（原始请求值 `reason`，保证同一 `Idempotency-Key` 不同理由触发 payload mismatch），并在 closure 调用：
     ```php
     $this->travel->approve(
         $id,
         (string) $payload['decision'],
         (string) $payload['comment'],
         $actor->userId,
         $approveScope ?? [],
         $companyWide,
         $travelOverrideReason,
         $travelOverrideDomainCapability,
     );
     ```
     closure `use` 列表同步加入 `$travelOverrideReason` 与 `$travelOverrideDomainCapability`。
   - 保持 `CommandDefinition` 名 `time.travel.request.decide`、capability `time.travel.approve`、anchor `SELF`、auditAction `time.travel.decided` 不变。

4. **`backend/app/Modules/Time/Services/TravelService.php`**
   - `approve()` 签名增加带默认值的尾部参数：
     ```php
     public function approve(
         int $travelId,
         string $decision,
         string $comment,
         int $actorUserId,
         array $approvedEmploymentIds = [],
         bool $companyWide = false,
         ?string $overrideReason = null,
         ?string $overrideDomainCapability = null,
     ): array
     ```
   - 服务内复核：若 `$overrideDomainCapability !== null`，仅允许 `'time.travel.approve'`（其他非 null 值直接 `NotFoundOrForbiddenException`）；保留 trip 的 `employment_id` 必须在 `$approvedEmploymentIds` 内或 `$companyWide === true` 的既有范围校验（否则 404，零写入）。
   - `DB::transaction` 闭包 `use` 列表加入 `$overrideReason`、`$overrideDomainCapability`。
   - 两处 `$this->workflow->decide(...)` 分别改为：
     ```php
     $this->workflow->decide(
         $decisionCaseId,
         $action,
         $comment,
         $overrideReason,
         $overrideDomainCapability,
     );
     ```
     以及 pending change case 同样传参。
   - 保持方法内无 `->lockForUpdate(` / `->forceFill(` / `->applyDecidedCase(`（`TimeApprovalEffectTest` 源码断言保持通过）；保留现有事务与状态机逻辑。

5. **`backend/app/Modules/Workflow/Contracts/CaseDecisionPort.php`**
   - 签名扩展（默认值保持向后兼容）：
     ```php
     public function decide(
         int $userId,
         int $caseId,
         string $action,
         string $comment,
         string $businessDate,
         ?string $reason = null,
         ?string $overrideDomainCapability = null,
     ): array;
     ```
   - 更新 `NoticeApprovalProjectionTest` 匿名实现签名；同步更新 Time 侧 `FakeWorkflowCasePort::decide()` 为 5 参数；`NoticeApprovalWorkflowAdapter` 不传新参数保持 Notice 行为不变；`PayrollApprovalWorkflowService`/`CaseCommandService`/`WorkflowCommandService` 不传保持兼容。

6. **`backend/app/Modules/Workflow/Services/CaseDecisionService.php`**
   - `decide()` 增加尾部 `?string $overrideDomainCapability = null`。
   - 新增 `use App\Modules\Workflow\Models\CaseModel;`。
   - 保留 principal identity 校验。
   - 授权校验写死为：
     ```php
     $requestPrincipal = $this->requestPrincipal->resolve();
     $today = $this->clock->now()->utc()->toDateString();
     $direct = $this->authorizer->allows(
         $requestPrincipal,
         'workflow.case.decide',
         new AnchorRef(AnchorType::CASE, $caseId),
         $today,
     );

     if (! $direct) {
         if ($overrideDomainCapability !== 'time.travel.approve') {
             throw new NotFoundOrForbiddenException;
         }

         $travelCase = CaseModel::query()->whereKey($caseId)->first();
         $eligible = $travelCase !== null
             && $travelCase->type === 'TRAVEL_REQUEST'
             && $this->authorizer->permits($requestPrincipal, 'time.travel.approve', $today)
             && $this->authorizer->permits($requestPrincipal, 'workflow.case.decide', $today);

         if (! $eligible) {
             throw new NotFoundOrForbiddenException;
         }

         if (! is_string($reason) || mb_strlen(trim($reason)) < 10) {
             throw new ValidationException(
                 ['reason' => ['A travel approval override requires a reason of at least 10 characters.']],
                 'A travel approval override requires a reason of at least 10 characters.',
                 ['reason' => 'TRAVEL_APPROVAL_REASON_REQUIRED'],
             );
         }
     }

     $effectiveOverrideCapability = $direct
         ? null
         : ($overrideDomainCapability === 'time.travel.approve' ? 'time.travel.approve' : null);
     ```
   - `$direct === true` 时强制 `$effectiveOverrideCapability = null`、不要求 reason：直派 pending task/delegation 由 `DecisionService` 既有分支处理；若 `allows(CASE)` 因 MANAGED 锚点为 true 但实际无 pending task/delegation，则 `DecisionService` 走既有 NotFound 404，不升级为管理员覆核。
   - `DecisionService::decide(...)` 调用透传 `reason: $reason` 与 `overrideDomainCapability: $effectiveOverrideCapability`。
   - 注意 Workflow 不能导入 Time 模型：这里只查 Workflow 自有 `CaseModel` 的 `type`，能力校验用同一 `Authorizer`。

7. **`backend/app/Modules/Workflow/Services/DecisionService.php`**
   - 签名固定为（保持 `$reason` 位置不变，新参数带默认值）：
     ```php
     public function decide(
         WorkflowPrincipal $principal,
         int $caseId,
         DecisionAction $action,
         string $comment,
         ?int $targetUserId,
         ?string $reason,
         ?string $overrideDomainCapability = null,
     ): CaseModel
     ```
     `DB::transaction` 闭包 `use` 加入 `$overrideDomainCapability`，并调用 `$this->resolveActingGrant(..., $reason, true, $overrideDomainCapability)`。
   - `resolveActingGrant()` 的尾部参数加在 **`$requireReason` 之后**（保持既有 6 参位置调用兼容）：
     ```php
     private function resolveActingGrant(
         WorkflowPrincipal $principal,
         CaseModel $case,
         DecisionAction $action,
         array $node,
         ?string $reason,
         bool $requireReason = true,
         ?string $overrideDomainCapability = null,
     ): ?ActingGrant
     ```
   - 分支顺序固定为：
     1. 直接 pending task → `null`；
     2. 有效 delegation → delegation；
     3. 新增域覆核分支（仅 `$overrideDomainCapability === 'time.travel.approve'` 且 `$case->type === 'TRAVEL_REQUEST'` 且 `$principal->can('time.travel.approve')` 且 `$principal->can('workflow.case.decide')`）：
        - `$requireReason` 且 `trim($reason)` 长度 <10 → 抛 `ValidationException`（`fields.reason`，reason code 同上）；
        - 返回 `ActingGrant::admin($principal->userId, trim((string) $reason))`；
     4. 既有 `$principal->can('workflow.case.admin')` 分支不变；
     5. 否则 `NotFoundException::forResource()`。
   - 复用 `ActingGrant::admin` → `snapshotFor()` 的 `admin_override`/`admin_override_reason`、`CaseEvent` 与 `workflow.decision.admin_override` 审计；不新增 audit action/schema。
   - `approvalContext()` 调用 `resolveActingGrant(..., null, false)` 的 6 参形式不变，不传 `$overrideDomainCapability`；`can_admin_override` 仍只按 `$principal->can('workflow.case.admin')`，不因域覆核扩大全局 Workflow UI 指示。
   - 自审批：`WorkflowDecisionGuard::assertAllowed()` 保持 APPROVE 禁止 requester 自审批；带有效 reason 进入域覆核分支的自审批必须 409 `SELF_APPROVAL_FORBIDDEN` 且零 Decision 写入（测试覆盖）。

8. **OpenAPI 3.1（`docs/openapi/openapi.yaml`）**
   - `approveTravelRequest` requestBody schema 新增非必填属性：
     ```yaml
     reason:
       type: string
       maxLength: 2000
       description: 非直接待办/非 Case 成员走差旅域覆核时的审批理由（≥10 字符）；直接待办审批可省略，省略时回退 comment。
     ```
   - 不新增路由、不改 `x-capability: time.travel.approve`、不改 403/404/409 响应契约。
   - 经既有生成器更新 `frontend/src/generated/api.ts`（`pnpm openapi:generate`）；禁止手改生成物。

9. **前端**
   - `frontend/src/modules/time/travel/api.ts`：`approveTravelRequest(travelId, decision, comment, idempotencyKey, reason?: string)`；仅当 `reason?.trim()` 非空时在 body 加入 `reason` 字段，无 reason 时 body 保持精确 `{ decision, comment }`。
   - `frontend/src/modules/time/travel/components/TravelApprovalPanel.vue`：
     - 新增 `reason` ref；`startDecision()`/`stopDecision()` 清空；
     - 审批表单在"审批意见"旁增加非必填"审批理由"输入（`data-testid="travel-decision-reason-${row.travelId}"`、`maxlength=2000`，非直接待办覆核需 ≥10 字符）；
     - 提交 payload 仅当 `reason.trim() !== ''` 时包含 `reason`（否则不出现该 key，保持既有精确 body）；`decisionFingerprint` 包含实际发送的 body，使修改理由后重新生成 Idempotency-Key；
     - 调用 `approveTravelRequest(row.travelId, decision.value, payload.comment, decisionKey.value, payload.reason)`；
     - 不改变按钮权限门控 `session.can('time.travel.approve')` / `uiCan('time.travel','approve')`。
   - 保持现有 `TravelWorkspace.spec.ts` 无 reason 时精确 body `{ decision: 'APPROVE', comment: 'Synthetic approval' }` 断言；新增填写 reason 后 body 含 `reason` 且新 Idempotency-Key 的断言。

#### Reason

HR_ADMIN/HR_SPECIALIST/LINE_MANAGER 的模板真实持有 `workflow.case.decide` 与 `time.travel.approve`，缺的是“非 Case 成员但有域审批范围”的窄覆核路径；复用 `DecisionService` 既有管理员覆核与审计、由同一 `Authorizer` 三层校验域能力、`workflow.case.decide` 与 `TRAVEL_REQUEST` 类型，既不扩大 `workflow.case.admin`，也不放宽 `workflow.case.decide` 动态 CASE 语义，ATTENDANCE_SPECIALIST 仍因无 `workflow.case.decide` 被拒。直派 pending task 分支优先于域覆核，故已指派审批无需 reason；`reason` 缺省回退 `comment` 使现有 live 脚本（无 `reason`、`comment` ≥10 字符）兼容并留下有效审计理由。

#### Risk

- 若 `WorkflowPrincipalBridge` 的 capabilities 列表不含 `time.travel.approve` 或 `workflow.case.decide`（例如上下文/绑定失效），域覆核会保守拒绝；测试必须用真实模板/授权绑定验证，不能只 mock principal。
- 既有 `TravelApprovalAuthorizationTest::useRealApprovalAuthorization()` 的 Fake principal 含 `workflow.case.admin`，会掩盖真实模板缺口；必须新增不注入 `workflow.case.admin`、以真实模板种子 + `AuthorizationMaterializer` + `WorkflowPrincipalBridge` 驱动的矩阵测试。
- `overrideDomainCapability` 若被其他调用方伪造传入：只有 Controller 的目标范围校验 + `TravelService` 复核 + `CaseDecisionService`/`DecisionService` 双层校验 + Case type 校验全部满足才生效；普通 Workflow 决策入口（`DecisionController`）不传该参数，无法触达。
- LINE_MANAGER 的 MANAGED `workflow.case.decide` 可能在无 pending task 时也让 `allows(CASE)` 返回 true；Controller/CaseDecisionService 在 direct 路径强制 override=null，`DecisionService` 保持最终门禁（direct task → delegation → 域覆核 → 既有 admin → NotFound），此类无待办调用仍 404，不得升级为管理员覆核。
- 域覆核与既有 `workflow.case.admin` 覆核一致要求有效理由 ≥10 字符（`reason` 优先，缺省回退 `comment`）；真实/回归脚本调用非成员 HR 审批须传 `reason` 或 ≥10 字符 `comment`（batch8 BUG-0162 脚本的 comment 已满足），不得为迁就短 comment 弱化审计理由要求。
- `approvalContext()` 不改变全局 `can_admin_override` 提示。
- 非直接覆核的 reason 校验在 Controller 于 `CommandRunner`/事务前抛出 422；`allows(CASE)` 为 true 但无 pending task/delegation 时，reason 校验在 `DecisionService` 事务内抛出 422 并回滚，均零写入。
- 自审批 409 在写 Decision 前由 guard 抛出，不产生 CaseEvent/Decision/Effect。
- OpenAPI 变更会触发 `openapi:check`/生成物：只运行既有生成器，不手改。
- 不改变 Overtime/Notice 等其它 Case 类型的授权与 reason 语义。

#### Verification

- Focused（TDD）：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Time/TravelApprovalAuthorizationTest.php tests/Feature/Time/TravelApprovalRealTemplateMatrixTest.php tests/Feature/Time/TimeApprovalEffectTest.php tests/Feature/Time/TravelProjectionQueueTest.php tests/Feature/Workflow/DecisionAssignmentNegativesTest.php tests/Feature/Engagement/NoticeAdminOverrideTest.php tests/Feature/Engagement/NoticeApprovalProjectionTest.php tests/Feature/Time/OvertimeApprovalAuthorizationTest.php
  ```
- 新增 `backend/tests/Feature/Time/TravelApprovalRealTemplateMatrixTest.php`（RED→GREEN）：用 `iam:sync-catalog` + `seedRootOrgUnit` + `iam:seed-role-presets` + `UserRole` + `AuthorizationMaterializer::rebuildForUser` 生成真实 `authority_bindings`，绑定真实 `CapabilityAuthorizer` 与 `WorkflowPrincipalBridge`，并让 `AuthenticationContext`/共享 `Principal` 与目标用户/auth_version 一致；**不得**绑定带合成 `workflow.case.admin` 的 `FakeWorkflowPrincipalResolver`。
  - `HR_ADMIN`（COMPANY `time.travel.approve`）非 Case 成员审批范围内 PENDING_APPROVAL 差旅（显式 reason ≥10）→ 200；DB：trip `APPROVED`、case `APPROVED`、Decision/CaseEvent 存在、`actor_snapshot_json.admin_override=true`、`admin_override_reason` 落库、audit `workflow.decision.admin_override` 含 action/reason；attendance link 正确。
  - `HR_SPECIALIST`（ORG_SUBTREE 范围内）非 Case 成员审批，无显式 `reason` 但 `comment` ≥10（回退）→ 200 且审计 reason 为 comment 文本；范围外 → 404 且零写入。
  - `LINE_MANAGER`（MANAGED 范围内）作为 pending task 审批人不传 `reason` → 200 直派路径；同角色非 pending task 审批人（即便 MANAGED `allows(CASE)` 为 true）→ 404 且零写入（不获得管理员覆核）；范围外 → 404 零写入。
  - `ATTENDANCE_SPECIALIST`（有 `time.travel.approve`、无 `workflow.case.decide`）范围内 → 403 且零写入。
  - 非 Case 成员且无 `time.travel.approve` → 403/404；有 `time.travel.approve` 但无 `workflow.case.decide` → 403。
  - 非直接覆核：无 `reason` 且 `comment` 为空/<10 → 422 `VALIDATION_FAILED`（`fields.reason`、`TRAVEL_APPROVAL_REASON_REQUIRED`）零写入；显式 `reason` <10 且 `comment` ≥10 → 仍 422（显式 reason 优先，不回退 comment）。
  - 非直接覆核：显式 `reason` ≥10 → 200；无 `reason` 但 `comment` ≥10 → 200 且审计 reason 为 comment 文本。
  - 直接指派 Case 审批不传 `reason` → 200（不回归）。
  - 自审批（requester 即 actor，带有效 reason）→ 409 `SELF_APPROVAL_FORBIDDEN`，零 Decision 写入。
  - 回归 BUG-0154/D4=C、Notice 审批（`NoticeApprovalProjectionTest`）、Overtime 审批（4 参数调用兼容）。
- 契约/门禁：
  ```bash
  pnpm openapi:lint
  pnpm openapi:validate
  pnpm openapi:check
  cd backend && ../.tools/php/php.exe -d memory_limit=1G artisan capability:audit && ../.tools/php/php.exe -d memory_limit=1G artisan arch:test
  ```
- 前端：
  ```bash
  pnpm typecheck
  pnpm lint
  cd frontend && pnpm exec vitest run tests/unit/TravelWorkspace.spec.ts
  ```
  断言无 reason 时精确 body 不变、带 reason 时 body 含 `reason` 且修改 reason 会生成新 Idempotency-Key。

---

### Step 4: 修复 BUG-0163（预置组织角色默认锚点范围）

#### Target

- `RoleTemplateCatalog` 的 4 个组织级模板（`HR_SPECIALIST`、`RECRUITER`、`ATTENDANCE_SPECIALIST`、`REPORT_VIEWER`）的全部 `$ou = AnchorType::ORG_UNIT` grant 改为 `$sub = AnchorType::ORG_SUBTREE`（共 122 处）。
- `SeedRolePresetsCommand::templateAnchor()` 已核实无需修改：现有映射已把 `ORG_SUBTREE`（及保留的 `ORG_UNIT`）锚定到根组织 `rootOrgUnitId()`；全新种子写入 `ORG_SUBTREE` 锚点。
- 全新种子后，上述角色按各自模板授权能力覆盖根组织子树内对应数据（HR_SPECIALIST 员工/合同/招聘等、RECRUITER 招聘、REPORT_VIEWER 报表、ATTENDANCE_SPECIALIST 考勤读取；考勤导出由 Step 5 追加）；范围外 404/403；不扩大权限。
- 明确已有部署角色不会自动改变；本计划不改写既有 `role_capabilities`。
- 保持 15 个模板与各模板总 grant 数不变：HR_SPECIALIST 61、RECRUITER 29、ATTENDANCE_SPECIALIST 38（本步后）、REPORT_VIEWER 9。

#### Current Behavior

`SeedRolePresetsCommand::templateAnchor()` 把所有需要 anchorId 的 `ORG_UNIT`/`ORG_SUBTREE` 统一使用根组织 id=1；模板用 `ORG_UNIT`（精确匹配单组织），因此只覆盖根组织直属 1–2 人。

#### Change

1. **`backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`**
   - 类注释中的 `Fourteen` 同步改为 `Fifteen`（实际模板数组保持 15 个）。
   - 保留 `$sub = AnchorType::ORG_SUBTREE`；将以下 4 个模板中全部 `$ou` 逐处替换为 `$sub`：
     - `HR_SPECIALIST`：55 处（替换后 total 61：ORG_SUBTREE 55、COMPANY 4、CASE 1、SELF 1）
     - `RECRUITER`：27 处（total 29：ORG_SUBTREE 27、CASE 1、SELF 1）
     - `ATTENDANCE_SPECIALIST`：32 处（本步后 total 38：ORG_SUBTREE 32、COMPANY 5、SELF 1；Step 5 再加 1 条 ORG_SUBTREE `time.attendance.export` 后 total 39、ORG_SUBTREE 33）
     - `REPORT_VIEWER`：8 处（total 9：ORG_SUBTREE 8、SELF 1）
   - 替换后 `$ou` 局部变量无任何使用 → **删除 `$ou = AnchorType::ORG_UNIT;`**（Pint/PHPStan 不再有未使用变量）。
   - 不改 `HR_ADMIN`、`LINE_MANAGER`、`SYSTEM_ADMIN` 等其他模板锚点；不改 `workflow.case.decide` 的 `$case` 动态锚点；不改 `RECRUITER` 的 `workflow.case.read` 既有 `$case` 锚点；不改任何 capability 的锚点列表；不改模板数量（15）。
   - 这 4 个模板的全部能力均已在 `CapabilityCatalog` 允许 `ORG_SUBTREE`（已核对 122 项，bad=0），不修改能力目录。

2. **`backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php` — 已核实无需修改**
   - 现有 `templateAnchor()` 已包含：`CASE` → `['DYNAMIC', null, DynamicAnchorCatalog::ASSIGNED_CASE]`；`PAYROLL_RUN` → `['DYNAMIC', null, DynamicAnchorCatalog::ASSIGNED_RUN]`；`! $anchorType->requiresAnchorId()` → `['FIXED', null, '0']`；`AnchorType::ORG_UNIT, AnchorType::ORG_SUBTREE` → `['FIXED', $rootOrgUnitId, (string) $rootOrgUnitId]`；无根组织 → `ROLE_TEMPLATE_ANCHOR_UNRESOLVED`。
   - 保持现有“已存在角色整体 skip”的幂等语义；不修改该命令文件，不新增迁移，不静默覆盖运营编辑。

3. **`docs/02-permissions.md`**
   - 修正模板表标题 `## Fourteen role templates` → `## Fifteen role templates`，并补齐缺失的 `ONBOARDING_CLERK` 行（Representative anchors 为实际模板中的 `COMPANY`），使表内行数与 15 个代码模板一致（仅改模板表内上述行，不做其他文档改动）。
   - 受影响行的 Representative anchors 改为：
     - `HR_SPECIALIST`：`ORG_SUBTREE`
     - `RECRUITER`：`ORG_SUBTREE, CASE`
     - `ATTENDANCE_SPECIALIST`：`ORG_SUBTREE`
     - `REPORT_VIEWER`：`ORG_SUBTREE`（替换后该模板不再有 `COMPANY` grant）
   - 同表内 `TRAINING_ADMIN`、`BENEFITS_ADMIN` 的现有 Representative anchors 写作 `ORG_UNIT, COMPANY`，但当前模板实际只有 `COMPANY`（+ intrinsic `SELF`）；本次仅做同表文档对齐改为 `COMPANY`，不改这两个模板。
   - 在模板表后增加一句种子锚点说明：`iam:seed-role-presets` 将 `ORG_SUBTREE` 模板 grant 锚定到根组织；已部署角色不会被种子自动改写，需管理员通过既有角色授权 API 按目标组织重新授权。

4. **已有部署角色处理口径**
   - 本计划不新增迁移、不自动更新既有 `role_capabilities`；全新安装/重新种子环境使用新模板语义；已部署角色保持现状，由管理员通过既有角色授权 API 按需重新授权。若产品要求自动升级既有角色，需另立 forward-only 数据迁移 Plan Adjustment。

#### Reason

`ORG_UNIT` 只精确匹配单一组织，与组织级角色的业务目的不符；`ORG_SUBTREE` 是 `CapabilityCatalog` 与 `CapabilityAuthorizer` 已支持的子树锚点，且 4 个模板的全部能力均允许该锚点，不需要新增能力或放宽能力目录。

#### Risk

- 既有测试 `V27CatalogSyncTest::test_template_role_anchors_are_concrete_or_dynamic_and_never_placeholders`（约 1202–1209 行）断言 `HR_SPECIALIST` + `people.employee.read` 的 `anchor_type='ORG_UNIT'`，必须同步改为 `ORG_SUBTREE`；已核对其他 `ORG_UNIT` 测试断言均为自定义能力夹具，不涉及这 4 个模板，不需改动。
- `ORG_SUBTREE` 的 `descendantOrgUnitIds()` 已核实包含自身（closure depth=0 行）；测试仍需覆盖根组织自身与子组织。
- 已有角色不会自动升级：验收脚本必须在全新种子/新建角色上验证；报告不能把已有旧角色仍 404 误判为本计划失败。
- 不修改 `RoleTemplateCoverageTest` 的“formerly orphaned/wildcard”契约；不改 `workflow.case.admin` 可达性说明。
- `RoleTemplateCatalog` 类注释同步改为 "Fifteen"；模板数组数量保持 15，不因注释/文档更新改变任何 grant。

#### Verification

- Focused（TDD）：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27CatalogSyncTest.php tests/Feature/IAM/OrganizationTemplateScopeTest.php tests/Feature/Authorization/V27LegacyIamBoundaryTest.php tests/Feature/IAM/RolePresetLocalizationTest.php tests/Unit/Authorization/RoleTemplateCoverageTest.php tests/Unit/Authorization/CapabilityCatalogCoverageTest.php tests/Unit/Authorization/CapabilityCatalogTest.php tests/Unit/Authorization/V27CapabilityCatalogTest.php
  ```
- 新增/增强测试：
  - 新增 `backend/tests/Feature/IAM/OrganizationTemplateScopeTest.php`（RED→GREEN）：在全新种子角色与真实 `AuthorityBinding` 物化后，按各模板实际授权验证 org3/org4 范围内数据可达（HR_SPECIALIST 员工列表/详情/合同导出、RECRUITER 招聘需求、REPORT_VIEWER 报表、ATTENDANCE_SPECIALIST 考勤读取；考勤导出在 Step 5 补齐后加入断言），范围外 org 404/403；同时覆盖根组织自身与子组织。
  - 模板级：HR_SPECIALIST/RECRUITER/ATTENDANCE_SPECIALIST/REPORT_VIEWER 的 `ORG_UNIT` grant 数为 0；仅 BUG-0163 完成后 `ORG_SUBTREE` 数分别为 55/27/32/8，总 grant 数 61/29/38/9；每项 grant 的 anchor 均被 `CapabilityCatalog` 允许。
  - 种子级：`iam:seed-role-presets` 后这 4 个模板写入 `role_capabilities.anchor_type='ORG_SUBTREE'`、`anchor_id=rootOrgUnitId()`、`anchor_mode='FIXED'`、`anchor_key=(string) rootOrgUnitId()`；重复执行 skip 不修改已有角色版本。
  - 范围级回归：`OrganizationTemplateScopeTest` 覆盖 BUG-0151/0157 范围边界，确保范围外 404/403 且不扩大权限。
  - 组织目录：`descendantOrgUnitIds(root)` 包含 root 自身与子孙 org3/org4。
- 完成后确认 `RoleTemplateCatalog` 中该 4 个模板块无 `ORG_UNIT`/`$ou` 残留（`$ou` 局部变量已删除）。

---

### Step 5: 修复 BUG-0164（考勤导出动作 owner 与可授权路径）

#### Target

- 角色授权 API 可为拥有 `attendance` 页面 + `time.attendance.read` 的角色授予 `time.attendance.export`，不再 422 `ACTION_OWNER_UNKNOWN`。
- `AttendanceWorkspacePage.vue` 的导出按钮在授权并刷新 `/v1/me/permissions` 后可见可用。
- 导出 CSV 严格按角色范围过滤（ORG_UNIT 3 不含范围外 E008）；无能力 403；显式请求范围外对象返回 404（与既有对象范围语义一致）。
- 不放宽写动作契约、不改 `service_actions`/page actions 数量、不手改生成物。

#### Current Behavior

`RoleAuthorizationService::assertActionPagesGranted()` 仅从 `serviceActions()`、page read codes、`PageActionCatalog::pagesForCapability()` 查找 owner；GET export 不在 write-only 动作清单中，因此 `time.attendance.export` 判为 `ACTION_OWNER_UNKNOWN`（422），全库 23 个角色均无该能力；模板/UI 预设也无 `export`。

#### Change

**唯一方案（写死）：`time.attendance.export` 单能力白名单的只读 owner 解析 + 最小模板/UI 预设补齐**

1. **`backend/app/Modules/IAM/Services/RoleAuthorizationService.php`**
   - 新增私有常量与窄白名单解析方法（**不得泛化为所有 GET 能力**）：
     ```php
     private const READ_ONLY_EXPORT_OWNER_CAPABILITIES = ['time.attendance.export'];

     /**
      * @return list<string>
      */
     private function pagesOwningReadOnlyCapability(string $capability): array
     {
         if (! in_array($capability, self::READ_ONLY_EXPORT_OWNER_CAPABILITIES, true)) {
             return [];
         }

         $apis = [];
         foreach ($this->registered->apiCapabilities() as $row) {
             $api = (string) ($row['api'] ?? '');
             if (! str_starts_with($api, 'GET ')) {
                 continue;
             }

             if (in_array($capability, (array) ($row['capability_codes'] ?? []), true)) {
                 $apis[] = $api;
             }
         }

         if ($apis === []) {
             return [];
         }

         $pages = [];
         foreach ($this->registered->pages() as $page) {
             $pageCode = (string) ($page['page_code'] ?? '');
             if ($pageCode === '') {
                 continue;
             }

             if (array_intersect($apis, (array) ($page['required_apis'] ?? [])) !== []) {
                 $pages[] = $pageCode;
             }
         }

         $pages = array_values(array_unique($pages));
         sort($pages);

         return $pages;
     }
     ```
   - `assertActionPagesGranted()` 中，在 `$ownedPages = $this->actions->pagesForCapability($capability);` 之后：
     ```php
     if ($ownedPages === []) {
         $ownedPages = $this->pagesOwningReadOnlyCapability($capability);
     }
     ```
     后续 `if ($ownedPages === [])` → 422 `ACTION_OWNER_UNKNOWN`；未授页面 → 422 `PAGE_REQUIRED_FOR_ACTION` 的逻辑保持不变。
   - 该实现使 `time.attendance.export` 的 owning page 解析为 `['attendance']`；`iam.role.assign-users` 仍 422 `ACTION_OWNER_UNKNOWN`；`iam.binding.manage` 仍因 `serviceActions()` 命中而 allowed；`people.employee.read` 等 page read 保持 allowed；其他 29 个 ownerless GET 能力仍 422 `ACTION_OWNER_UNKNOWN`（负向测试锁定）。
   - 不改 `PageActionCatalog`、不改 `service_actions`/`page_actions`、不改 `scripts/generate_action_manifest.mjs`、不改任何 `*.generated.php`/`docs/generated/*`。

2. **`backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`（在 Step 4 替换完成之后追加）**
   - 仅给以下两个模板增加 `time.attendance.export`（`FieldProfile::P2_SENSITIVE`）：
     - `HR_ADMIN`：`$grant('HR_ADMIN', 'time.attendance.export', $le, FieldProfile::P2_SENSITIVE)`（COMPANY，不计入 ORG_SUBTREE；HR_ADMIN total 由 137 → 138）。
     - `ATTENDANCE_SPECIALIST`：`$grant('ATTENDANCE_SPECIALIST', 'time.attendance.export', $sub, FieldProfile::P2_SENSITIVE)`（本步 final: ORG_SUBTREE 33、total 39）。
   - 不给 `HR_SPECIALIST`、`LINE_MANAGER` 等默认授予。
   - 保持 15 个模板；最终计数写死：HR_SPECIALIST 55 ORG_SUBTREE / total 61；RECRUITER 27 / total 29；ATTENDANCE_SPECIALIST 33 / total 39；REPORT_VIEWER 8 / total 9；HR_ADMIN 138 total（1 条 COMPANY export）。

3. **`backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`**
   - 仅将以下两个模板的 `time.attendance` UI 操作从 `['read']` 改为 `['read', 'export']`：
     - `HR_ADMIN`
     - `ATTENDANCE_SPECIALIST`
   - `HR_SPECIALIST`、`LINE_MANAGER` 保持 `['read']`；其他 preset 不变。
   - 前端 `uiBusinessPermissionCatalog.ts` 中 `time.attendance` 已声明 `export` 操作，无需修改生成物定义；只通过既有生成器/校验命令确认一致。

4. **`frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue` — 明确不修改**
   - 已存在 `canExport = session.can('time.attendance.export')` 与 `:can-export="session.uiCan('time.attendance', 'export') && canExport"`；修复模板/UI 预设与 owner 解析后按钮即正确显示。
   - 在 `frontend/tests/unit/attendanceWorkspaceTabs.spec.ts` 增加页面级断言：同时具备 `time.attendance.export` 能力与 `uiBusinessPermissions` 的 `time.attendance.operations` 含 `export` 时 `[data-testid="attendance-export"]` 可见；任一缺失时不可见。`AttendanceWorkspacePage.vue` 不改代码。

5. **同步与生成物**
   - 本缺陷不修改 OpenAPI 与动作清单生成器；模板/UI 预设变更后运行：
     ```bash
     node scripts/audit_action_manifest.mjs
     node scripts/audit_ui_business_permission_manifest.mjs
     pnpm ui-permissions:check
     ```
     本缺陷不改生成物源清单，预期 `docs/generated/*` 无 diff；校验失败时按 Plan Adjustment 记录，禁止手改生成物。

#### Reason

能力、路由、OpenAPI 与 UI 操作都已存在，缺的是 IAM owner 解析对 `time.attendance.export` 的页面归属；以单能力白名单复用 `RegisteredResourceCatalog` 的生成契约，是最小且唯一不破坏 write-only 动作清单、不误放行其他 29 个 ownerless GET 能力的路径。给两个最小模板补齐 export 能力与 UI 操作保证全新种子业务角色可用，同时保留角色授权 API 为自定义角色授权的能力。

#### Risk

- `assertActionPagesGranted()` 改动必须严格限定在 `READ_ONLY_EXPORT_OWNER_CAPABILITIES`；负向测试必须覆盖仍为 ownerless GET 的 `time.punch.read`、`time.calendar.read`、`time.attendance.rule.read`、`org.tree.read` 等 422 `ACTION_OWNER_UNKNOWN`；`iam.role.assign-users` 仍 422，`iam.binding.manage` 仍 allowed。`time.attendance.manage`、`platform.import.job.manage`、`system.settings.manage` 已有 page/service owner，不得误当 ownerless 负例。
- 模板新增 grant 改变精确计数：ATTENDANCE_SPECIALIST total 38→39、ORG_SUBTREE 32→33；HR_ADMIN 137→138；测试必须按最终值断言，不得同时保留旧总数。
- `RolePageAssignmentCatalog` 新增 `export` 后，`Step42AuthorizationBoundaryTest::test_shipped_hr_ui_presets_remain_read_only`（data provider 含 HR_ADMIN、HR_SPECIALIST）会失败；必须精确更新为：HR_SPECIALIST 所有 preset 仍 `['read']`；HR_ADMIN 仅 `time.attendance` 允许 `['read','export']`，其余 preset 仍 `['read']`；不得削弱其他断言。
- `backend/tests/Contract/V27RegisteredResourceContractTest.php` 的 38 pages / 210 page actions / 49 service actions / 238 writes 必须不变。
- `RolePageService::uiPermissionSnapshot` 按 `permission_key`/`operation_key` 排序，`/v1/me/permissions` 的测试应断言 `operations` 集合含 `read`/`export`（例如 `assertEqualsCanonicalizing`），不得写死顺序。
- 已有部署角色的 UI 权限不会自动获得 `export`（种子对已存在角色仅在无任何 UI 行时补 preset）；需管理员通过既有授权 API 更新。测试必须区分全新种子与已有角色。

#### Verification

- Focused（TDD）：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/RoleAuthorizationApiTest.php tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php tests/Feature/IAM/Step42AuthorizationBoundaryTest.php tests/Feature/IAM/MePermissionsPageGrantTest.php tests/Feature/IAM/V27CatalogSyncTest.php tests/Contract/V27RegisteredResourceContractTest.php tests/Unit/Authorization/RoleTemplateCoverageTest.php tests/Feature/Time/AttendanceRecordFilterTest.php
  ```
- 新增/增强测试：
  - `RoleAuthorizationApiTest::test_role_authorization_accepts_time_attendance_export_when_attendance_page_granted`：自定义角色 PUT 授权 `pages:['attendance']` + `time.attendance.read` + `time.attendance.export`（ORG_UNIT 3）→ 200；`role_capabilities` 写入 `time.attendance.export`；materialize 生效。
  - `RoleAuthorizationApiTest::test_attendance_export_requires_owning_page`：无 `attendance` 页面 → 422 `PAGE_REQUIRED_FOR_ACTION`。
  - `RoleAuthorizationApiTest` 负向：`iam.role.assign-users` 仍 422 `ACTION_OWNER_UNKNOWN`；`time.punch.read`/`time.calendar.read`/`time.attendance.rule.read`/`org.tree.read` 等仍 422 `ACTION_OWNER_UNKNOWN`；`iam.binding.manage` 仍 allowed。
  - `RoleAuthorizationApiTest` 物化断言：角色授权成功后为分配用户执行 `AuthorizationMaterializer`，断言 `authority_bindings` 生成 `time.attendance.export` + `ORG_UNIT` 3 且 `CapabilityAuthorizer::permits()` 为 true。
  - `RoleUiPermissionAuthorizationApiTest`/`MePermissionsPageGrantTest`：全新种子后 `HR_ADMIN`/`ATTENDANCE_SPECIALIST` 的 `role_ui_permissions` 含 `time.attendance` 的 `read`+`export`；`/v1/me/permissions` 的 `ui_business_permissions` 断言集合含 `read` 与 `export`（不写死排序）；HR_SPECIALIST/LINE_MANAGER 仍仅 `read`。
  - `AttendanceRecordFilterTest` 新增 `test_export_csv_respects_org_unit_export_scope_and_audits`：测试内新增 employment 3（范围内）与 employment 4（范围外，合成 `employee_no='E008'` 的 `EmploymentSnapshot`/考勤日夹具），actor 持 `time.attendance.read`+`time.attendance.export` 且 `TimeTestFixtures::actor(..., capabilityScopes: ['time.attendance.export' => [3]])`；断言 `GET /v1/time/attendance/records/export` 200 CSV 仅含范围内行、含范围内工号且不含 E008；无 `time.attendance.export` 能力 403；显式过滤范围外 `employment_id=4` 返回 404（`NotFoundOrForbiddenException`）；audit `time.attendance.exported` 写入。
  - `Step42AuthorizationBoundaryTest` 更新后通过。
- 前端：
  ```bash
  pnpm typecheck
  pnpm lint
  cd frontend && pnpm exec vitest run tests/unit/attendanceWorkspaceTabs.spec.ts tests/unit/attendancePunchesTab.spec.ts
  ```
- 生成物/门禁：
  ```bash
  node scripts/audit_action_manifest.mjs
  node scripts/audit_ui_business_permission_manifest.mjs
  pnpm ui-permissions:check
  pnpm openapi:check
  cd backend && ../.tools/php/php.exe -d memory_limit=1G artisan capability:audit && ../.tools/php/php.exe -d memory_limit=1G artisan arch:test
  ```

---

### Step 6: 修复 PHPUnit 3 个夹具错误（恢复门禁）

#### Target

- `backend/tests/Feature/Reporting/PayrollRecruitmentDirectoryTest.php` 不再在同一 `2026-11`/`REGULAR` 插入多条活跃 run。
- `backend/tests/Feature/RetentionTest.php::seedPayslip()` 按 `$publishedAt` 年月派生唯一 period，不再对同一 `2019-01`/`REGULAR` 重复插入活跃 `PUBLISHED` run。
- 不修改 `active_run_slot` 迁移/唯一索引；不删除任何审计/历史断言。
- `pnpm gate:all` 首项 PHPUnit 可完整通过，不因夹具唯一约束失败。

#### Current Behavior

`active_run_slot` 生成列唯一索引约束同一 `period:run_type` 仅允许一条活跃 run（非 CANCELLED 等）；两个测试夹具违反约束，导致基线 PHPUnit 3 errors，`pnpm gate:all` 首项失败。

#### Change

1. **`backend/tests/Feature/Reporting/PayrollRecruitmentDirectoryTest.php`**
   - 第一条 `2026-11`/`REGULAR`/`PUBLISHED`（`published_at=2026-11-20`、gross 200000）保留。
   - DRAFT 条改为 `2026-10`：`earning_period_start=2026-10-01`、`earning_period_end=2026-10-31`、`posting_period=2026-10`、`pay_date=2026-10-31`、`cutoff_at=2026-10-31 00:00:00`，其余（gross/net/employer_cost 999999、published_at=null）不变。
   - 未来 PUBLISHED 条改为 `2026-12`：`earning_period_start=2026-12-01`、`earning_period_end=2026-12-31`、`posting_period=2026-12`、`pay_date=2026-12-20`、`cutoff_at=2026-12-20 00:00:00`、`published_at=2026-12-20 00:00:00`，其余（888888）不变。
   - 断言保持：`costByEntity('2026-11-23')` 返回 1 条、gross 200000、net 150000、employer_cost 123456、CNY。

2. **`backend/tests/Feature/RetentionTest.php::seedPayslip()`**
   - 增加 `$period = substr($publishedAt, 0, 7);` 并从 `$period` 派生 `period`、`posting_period`、`earning_period_start`（`$period.'-01'`）、`earning_period_end`（`date('Y-m-t', strtotime($period.'-01'))`）、`pay_date`（同一月末 `date('Y-m-t', strtotime($period.'-01'))`）；`cutoff_at`/`published_at`/`created_at`/`updated_at` 保持 `$publishedAt.' 00:00:00'`。
   - 不改 retention 查询/清理逻辑与 `published_at` 语义；现有测试调用月份 `2019-01`/`2019-02`/`2025-01` 均不同，无需序号。

3. **全量测试确认**
   - 运行这两个文件及 `pnpm gate:all` 首项；若出现其他因同一约束导致的夹具错误，按同一原则修复并记入 Changed Files Tracking（新增文件需在计划审批后经 Plan Adjustment 记录）。

#### Reason

夹具违反数据库业务唯一约束，属测试数据问题而非生产缺陷；修复夹具可恢复门禁，无需改生产 schema 或放宽唯一性。

#### Risk

- 修改夹具 period 可能改变保留测试的清理数量断言；现调用月份均不同，仅改变 period 列值，不改变 `published_at` 与候选时间逻辑。
- 不得通过删除历史 run、改唯一索引或把状态改为 CANCELLED 掩盖问题。

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Reporting/PayrollRecruitmentDirectoryTest.php tests/Feature/RetentionTest.php
```

- 断言两个文件原 3 errors 消失且所有原断言通过；随后在 Step 7 跑完整 `pnpm gate:all`。

---

### Step 7: 门禁、真实闭环验证与报告更新

#### Target

- 一次完整 `pnpm gate:all` 当前 22 个 gate 全部 EXIT=0（首项 PHPUnit 使用 `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit`）。
- 五条缺陷的真实闭环证据（MySQL 8.4/Redis worker/真实角色会话/浏览器）与未执行项明确区分。
- 审计报告更新：只写本轮实际执行结果；未执行项 `NOT RUN`，失败 `FAIL`，不得将 focused/mock PASS 写成真实闭环 PASS。
- 不提交/不暂存/不推送。

#### Current Behavior

当前 `package.json` 的 `gate:all` 共 22 个 gate。此前基线只读测量（本轮未重跑）：首项 `backend:phpunit` 有 3 个夹具 errors；其余 21 个 gate 在此前逐项检查中均通过过，其中 `frontend-unit` 存在已知 `EmployeePicker` flaky（隔离/完整重跑通过，不记为稳定 PASS）。修复后是否全绿以新一次完整 `pnpm gate:all` 实际结果为准。五条缺陷真实闭环之外还有 §32.10 未执行项。

#### Change

1. **门禁**：
   ```bash
   pnpm gate:all
   ```
   - 从仓库根执行一次完整运行并记录每项 EXIT 与耗时；`frontend-unit` 若再次出现 flaky，按实际记录并隔离/重跑复现情况，不写成稳定 PASS 或掩盖为 PASS。
   - 若仍有失败，按 RED→GREEN 修复并更新本计划 Execution Log，不跳过门禁项。

2. **真实闭环证据**（在可用的本地真实环境执行；不可用则 `NOT RUN`/`BLOCKED` 并写明原因）：
   - **BUG-0160**：真实队列 worker（部署 compose 为 `queue:work redis`；本地按 `QUEUE_CONNECTION` 使用对应驱动），完整走 notice 创建→submit→approve→schedule(future)→cancel→重排 409；再设到点计划让真实 worker 消费，断言 notice `PUBLISHED`、intent `EXECUTED`、attempts≥1、无重复延迟任务；回归 BUG-0150 与 BUG-0124。
   - **BUG-0161**：MySQL 8.4 真实并发 20 轮、2/6 并发 `POST /v1/payroll/runs` 同 period/type；断言全部 201+409、无 500、无 `no active transaction` 日志、DB 活跃 run=1；幂等 replay。
   - **BUG-0162**：真实登录会话（HR_ADMIN/HR_SPECIALIST/LINE_MANAGER/ATTENDANCE_SPECIALIST）走 `POST /v1/travel/requests/{id}/approve`；核对非成员 HR 域覆核（reason≥10/comment 回退）、LINE_MANAGER 作为 Case 指派审批人直派待办（无需 reason；无待办不获覆核）、状态码、trip/case/decision/audit/attendance link 与零写入负向；浏览器审批面板 UI 可见/提交（含 reason 与无 reason 回退 comment）。
   - **BUG-0163**：全新种子后 HR_SPECIALIST/RECRUITER/ATTENDANCE_SPECIALIST/REPORT_VIEWER 对 org3/org4 范围内数据 200、范围外 404/403；记录已有角色不自动升级的边界。
   - **BUG-0164**：角色授权 API 授予 `time.attendance.export` 200；刷新 `/v1/me/permissions` 后考勤页导出按钮可见；ORG_UNIT 3 导出 CSV 不含 E008；无能力 403、显式范围外对象 404；`ui-permissions:check` 通过。

3. **审计报告更新（`docs/testing/后台管理系统全量测试与缺陷审计报告.md`，用户已有未提交修改，按现有格式追加/更新本轮结论，不覆盖用户已有内容）**
   - 添加本计划执行后的验证记录：时间、基线/工作树 commit、命令与结果、证据路径（新证据写入 `docs/testing/evidence/2026-12-17-bug0160-0164-fix/`，不改用户已有 `docs/testing/evidence/2026-12-17-e78cd143-live/`）。
   - `NOT RUN`/`BLOCKED` 如实标注；不得把 focused/mock 写成 20 轮 MySQL/Redis 真实闭环通过。
   - 保留 §32.5 原始缺陷记录作为历史；只新增/更新验证结论与残余项。
   - 不修改任何真实个人数据、凭证、Cookie、密码。

4. **交付/停止**
   - 不运行 `git add`/`git commit`/`git push`。
   - 完成后输出改动文件清单、每项验证命令与结果、未执行项与风险，交给用户审批。

#### Reason

工程规则要求以真实门禁与真实闭环证据验证缺陷修复，不能用 focused 或 mock 替代；报告必须如实记录未执行/失败状态。

#### Risk

- 真实 MySQL/队列 worker（部署 `queue:work redis`）环境可能不可用（Windows 本地环境）；此时相关真实闭环记 `NOT RUN`/`BLOCKED`，不得伪称 PASS。
- 完整 `pnpm gate:all` 耗时约 1300 秒量级且 `frontend-unit` 有已知 flaky；需记录实际运行结果与重跑证据。
- 报告/证据目录为未跟踪/已修改文件，操作时注意不覆盖用户已写内容、不提交。
- 不引入任何环境临时文件到仓库（`.env`、SQLite、vendor 等）。

#### Verification

- 必须实际运行并记录：
  ```bash
  pnpm gate:all
  ```
- 受影响 focused 回归（可按缺陷分组）：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Engagement/NoticePublicationSchedulerTest.php
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Payroll/PayrollRunConcurrencyTest.php tests/Feature/Platform/IdempotentCommandHttpTest.php tests/Unit/IdempotencyServiceTest.php
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Time/TravelApprovalAuthorizationTest.php tests/Feature/Time/TravelApprovalRealTemplateMatrixTest.php tests/Feature/Time/TimeApprovalEffectTest.php tests/Feature/Time/TravelProjectionQueueTest.php tests/Feature/Workflow/DecisionAssignmentNegativesTest.php tests/Feature/Engagement/NoticeAdminOverrideTest.php tests/Feature/Engagement/NoticeApprovalProjectionTest.php tests/Feature/Time/OvertimeApprovalAuthorizationTest.php
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/RoleAuthorizationApiTest.php tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php tests/Feature/IAM/Step42AuthorizationBoundaryTest.php tests/Feature/IAM/MePermissionsPageGrantTest.php tests/Feature/IAM/V27CatalogSyncTest.php tests/Feature/IAM/OrganizationTemplateScopeTest.php tests/Contract/V27RegisteredResourceContractTest.php tests/Unit/Authorization/RoleTemplateCoverageTest.php tests/Feature/Time/AttendanceRecordFilterTest.php
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Reporting/PayrollRecruitmentDirectoryTest.php tests/Feature/RetentionTest.php
  ```
- 契约/生成/静态：
  ```bash
  node scripts/audit_action_manifest.mjs
  node scripts/audit_ui_business_permission_manifest.mjs
  pnpm openapi:lint
  pnpm openapi:validate
  pnpm openapi:check
  pnpm ui-permissions:check
  cd backend && ../.tools/php/php.exe -d memory_limit=1G artisan capability:audit && ../.tools/php/php.exe -d memory_limit=1G artisan arch:test
  ```

---

## 4. Changed Files Tracking

> 审批后实施时按此表逐项勾选；新增/修改后实际落盘文件必须与表一致，否则先更新计划（Plan Adjustment）。

| 文件 | 操作 | 关联 Step | 说明 |
|---|---|---|---|
| `backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php` | Modify | Step 1 | 5 字段规范化逐字段 evidence 比较 |
| `backend/app/Modules/Engagement/Services/QueueNoticePublicationDispatcher.php` | Modify | Step 1 | `DB::afterCommit` 内经 `PendingDispatch` 派发 + delay |
| `backend/app/Modules/Engagement/Jobs/PublishScheduledNoticeJob.php` | Modify | Step 1 | `ShouldBeUnique`、私有 `plannedPublishAt`、`uniqueId()`、`uniqueFor()` |
| `backend/app/Modules/Payroll/Services/PayrollRunService.php` | Modify | Step 2 | 移除 gap lock、唯一冲突 409、不内层重试 |
| `backend/app/Modules/Platform/Contracts/IdempotencyRunner.php` | Modify | Step 2 | `run()` 增加尾部带默认值参数 `bool $retryOnDeadlock = false` |
| `backend/app/Modules/Platform/Http/Middleware/IdempotentCommand.php` | Modify | Step 2 | 5xx/异常重抛，4xx 保持 passthrough；传 `retryOnDeadlock: true` |
| `backend/app/Modules/Platform/Services/IdempotencyService.php` | Modify | Step 2 | 外层统一 reservation 清理、完整事务边界死锁有限重试 |
| `backend/app/Modules/Time/Contracts/WorkflowCasePort.php` | Modify | Step 3 | `decide()` 增加 `overrideDomainCapability` 参数 |
| `backend/app/Modules/Time/Adapters/WorkflowCaseAdapter.php` | Modify | Step 3 | 透传 reason/overrideDomainCapability |
| `backend/app/Modules/Time/Services/TravelService.php` | Modify | Step 3 | `approve()` 接收并复核/透传域覆核参数 |
| `backend/app/Modules/Time/Http/Controllers/TravelController.php` | Modify | Step 3 | `reason` 校验、直派/覆核分流、effectiveReason 回退、调用参数 |
| `backend/app/Modules/Workflow/Contracts/CaseDecisionPort.php` | Modify | Step 3 | `decide()` 增加 `overrideDomainCapability` 参数 |
| `backend/app/Modules/Workflow/Services/CaseDecisionService.php` | Modify | Step 3 | 域覆核资格（能力/类型/reason）窄入口校验 |
| `backend/app/Modules/Workflow/Services/DecisionService.php` | Modify | Step 3 | `resolveActingGrant` 差旅域覆核分支复用 `ActingGrant::admin` |
| `docs/openapi/openapi.yaml` | Modify | Step 3 | `approveTravelRequest` 增加非必填 `reason` |
| `frontend/src/generated/api.ts` | Generated | Step 3 | 由 `pnpm openapi:generate` 生成，不手改 |
| `frontend/src/modules/time/travel/api.ts` | Modify | Step 3 | `approveTravelRequest` 尾部带默认值 `reason?: string`，非空才传 |
| `frontend/src/modules/time/travel/components/TravelApprovalPanel.vue` | Modify | Step 3 | 非必填审批理由输入、清空、条件 payload |
| `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php` | Modify | Step 4,5 | 4 模板 122 处 `$ou → $sub`；HR_ADMIN/ATTENDANCE_SPECIALIST 补 `time.attendance.export` |
| `docs/02-permissions.md` | Modify | Step 4 | 模板表标题改 Fifteen、补 ONBOARDING_CLERK、更新 4 个角色 anchors、对齐 TRAINING_ADMIN/BENEFITS_ADMIN 与种子说明 |
| `backend/app/Modules/IAM/Services/RoleAuthorizationService.php` | Modify | Step 5 | `time.attendance.export` 单能力白名单 GET owner 解析 |
| `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php` | Modify | Step 5 | HR_ADMIN/ATTENDANCE_SPECIALIST `time.attendance` 增 `export` UI 操作 |
| `backend/tests/Feature/Engagement/NoticePublicationSchedulerTest.php` | Modify | Step 1 | 键序/cancel/去重/旧 job no-op/重排 409/unique 测试 |
| `backend/tests/Feature/Payroll/PayrollRunConcurrencyTest.php` | Modify | Step 2 | 无 gap lock、死锁/幂等/409 零残留测试 |
| `backend/tests/Feature/Platform/IdempotentCommandHttpTest.php` | Modify | Step 2 | 5xx 重抛不缓存、4xx passthrough 测试 |
| `backend/tests/Unit/IdempotencyServiceTest.php` | Modify | Step 2 | 死锁重试/持久失败清理/默认不重试测试 |
| `backend/tests/Support/Time/FakeWorkflowCasePort.php` | Modify | Step 3 | 同步 `decide()` 签名 |
| `backend/tests/Feature/Time/TravelApprovalAuthorizationTest.php` | Modify | Step 3 | 既有直派/范围负向回归与接口签名适配 |
| `backend/tests/Feature/Time/TravelApprovalRealTemplateMatrixTest.php` | Add | Step 3 | 真实种子模板 + `UserRole`/`AuthorizationMaterializer` + 生产 bridges；覆盖 HR_ADMIN、HR_SPECIALIST、LINE_MANAGER、ATTENDANCE_SPECIALIST、REPORT_VIEWER，含 reason、自审批、无待办与 MANAGED 范围外零写入 |
| `backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php` | Modify | Step 3 | 同步匿名 `CaseDecisionPort` 实现签名 |
| `frontend/tests/unit/TravelWorkspace.spec.ts` | Modify | Step 3 | 无 reason 精确 body 保持 + 带 reason 断言 |
| `backend/tests/Feature/IAM/V27CatalogSyncTest.php` | Modify | Step 4 | `ORG_SUBTREE` 种子锚点、已有角色 skip 断言 |
| `backend/tests/Feature/IAM/OrganizationTemplateScopeTest.php` | Add | Step 4 | 真实种子 preset/materialized bindings + production `RequireCapability`/`CapabilityAuthorizer`/Eloquent scope；覆盖员工 list/detail/合同 export、招聘需求、WORKFORCE_HEADCOUNT 报表、考勤 read 与 detached outside 拒绝 |
| `backend/tests/Unit/Authorization/RoleTemplateCoverageTest.php` | Modify | Step 4,5 | 模板 ORG_SUBTREE 计数与 export grant 断言 |
| `backend/tests/Feature/IAM/RoleAuthorizationApiTest.php` | Modify | Step 5 | 导出 owner 正向/缺页面/其他 ownerless GET 负向测试 |
| `backend/tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php` | Modify | Step 5 | 新种子 UI export 预设测试 |
| `backend/tests/Feature/IAM/Step42AuthorizationBoundaryTest.php` | Modify | Step 5 | HR_ADMIN `time.attendance` 允许 `read+export`；HR_SPECIALIST 保持全只读 |
| `backend/tests/Feature/IAM/MePermissionsPageGrantTest.php` | Modify | Step 5 | `/v1/me/permissions` 返回 export UI 操作 |
| `backend/tests/Feature/Time/AttendanceRecordFilterTest.php` | Modify | Step 5 | ORG_UNIT export scope 下 CSV 不含 E008、无能力 403、audit |
| `frontend/tests/unit/attendanceWorkspaceTabs.spec.ts` | Modify | Step 5 | 页面级导出按钮同时受 capability 与 UI export 操作门控断言 |
| `backend/tests/Feature/Reporting/PayrollRecruitmentDirectoryTest.php` | Modify | Step 2,6 | 夹具 period 唯一化 |
| `backend/tests/Feature/RetentionTest.php` | Modify | Step 2,6 | `seedPayslip()` 按 `$publishedAt` 派生 period |
| `docs/plans/2026-12-17-factoryhr-bug-0160-0164-implementation-plan.md` | Modify | Step 7 | 更新实际执行状态、Changed Files Tracking、Execution Log、Plan Adjustment 与 handoff |
| `docs/testing/后台管理系统全量测试与缺陷审计报告.md` | Modify | Step 7 | 追加本轮实际验证结果（不覆盖既有内容） |
| `docs/testing/evidence/2026-12-17-bug0160-0164-fix/` | Add | Step 7 | 已创建 `verification.md`；记录 focused/gate PASS 与真实闭环 `NOT RUN`（不改用户已有审计证据目录） |

**明确不改动：** `backend/app/Modules/Engagement/Services/NoticePublicationScheduler.php`、`backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php`（已核实现有 `ORG_SUBTREE → rootOrgUnitId` 映射满足要求）、`frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue`、`backend/database/migrations/*`、`backend/app/Modules/IAM/Authorization/pageActions.generated.php`、`registeredResources.generated.php`、`docs/generated/*`（除非经既有生成器实际刷新）、`scripts/generate_action_manifest.mjs`、`scripts/generate_ui_business_permission_manifest.mjs`、用户已有 `docs/testing/evidence/2026-12-17-e78cd143-live/`。

---

## 5. Verification Checklist

### 主流程验证

- [x] `pnpm gate:all` 完整运行；最新运行 22 个 gate 全部 EXIT=0，耗时 1,270.9s，首项 PHPUnit 使用 `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit`。
- [x] BUG-0160 focused：evidence 键序、取消/重排、重复 dispatch、旧 job no-op、TTL 测试通过；真实队列 worker 到点闭环 `NOT RUN`。
- [x] BUG-0161：focused 唯一冲突/幂等测试通过；20 轮 MySQL 8.4（2/6 并发）真实统计 `NOT RUN`。
- [x] BUG-0162：focused workflow/travel/notice、前端和 `TravelApprovalRealTemplateMatrixTest.php` 通过；真实 cookie/session 角色浏览器矩阵 `NOT RUN`。
- [x] BUG-0163：catalog/docs focused 与 `OrganizationTemplateScopeTest.php` API 范围矩阵通过；部署 org3/org4 的真实登录/数据矩阵 `NOT RUN`。
- [x] BUG-0164：角色授权、范围 CSV、UI gate focused 测试通过；真实角色刷新会话并浏览器导出 `NOT RUN`。

### 关联流程验证

- [x] BUG-0150 公告审批/定时发布 focused 回归通过；真实 worker 相关 BUG-0124 闭环 `NOT RUN`。
- [x] BUG-0154/D4=C focused 差旅审批与 Overtime/Notice 既有审批/覆核测试通过；真实角色矩阵 `NOT RUN`。
- [x] BUG-0151/BUG-0157、BUG-0159、BUG-0155 相关 focused 回归通过；真实并发/组织范围闭环 `NOT RUN`。
- [x] 既有负向授权测试（含 `RoleAuthorizationApiTest`、`RoleTemplateCoverageTest`、`Step42AuthorizationBoundaryTest`）和新增真实模板/API 集成矩阵通过；测试数据库身份 seam 不计作真实部署登录。

### 边界情况验证

- [ ] BUG-0160：键序重排、CANCELLED/已执行/过期/stale revision/未到点旧任务均安全 no-op；不同计划时间生成不同唯一键；长延迟（超过一周）TTL = max(3600, delay + 3600) 不截断。
- [ ] BUG-0161：唯一冲突、死锁注入、无活跃事务、4xx 业务失败不缓存、同 key 异 payload 409、重试后成功、默认 `retryOnDeadlock=false` 不重试。
- [ ] BUG-0162：缺/短 reason 且 comment 也 <10 → 422 零写入；comment ≥10 回退生效；非 `TRAVEL_REQUEST` Case 不可用该覆核路径；伪造 `overrideDomainCapability` 不生效；重复/已决 Case 409；无 `workflow.case.decide` 的 `time.travel.approve` 持有者 403；自审批 409。
- [ ] BUG-0163：根组织自身与子组织均命中；组织子树为空/无组织时安全拒绝（`ROLE_TEMPLATE_ANCHOR_UNRESOLVED`）；已有旧角色保持旧锚点且不误报为新种子失败。
- [ ] BUG-0164：未在白名单或页面 `required_apis` 声明的能力仍 422；同属 ownerless GET 的 `time.punch.read`/`time.calendar.read`/`time.attendance.rule.read`/`org.tree.read` 仍 422；`iam.role.assign-users` 仍 422 且 `iam.binding.manage` 仍 allowed；无 `attendance` 页面但有 export 能力的请求被 `PAGE_REQUIRED_FOR_ACTION` 拒绝；已有部署角色不自动获得 export 的边界已记录。

### Test / Build / Lint / Typecheck

- [x] 后端 focused：BUG-0162/0163 计划内组合 159 tests / 8,696 assertions PASS；两份真实模板集成测试合计 12 tests / 898 assertions PASS。
- [x] 后端全量：`pnpm gate:all` 完整运行通过，22 gates / 1,270.9s；PHPUnit 3,279 tests / 81,640 assertions / 1 skipped。
- [x] 类型/静态：Pint 1,781 files、PHPStan 0 errors，由完整 gate fresh 执行并通过。
- [x] 契约/生成：action/UI manifests、OpenAPI lint/validate/check、capability audit、arch test 全部通过；OpenAPI validate 保留 18 个非阻塞 warning。
- [x] 前端：完整 gate 中 typecheck/lint/unit/build 通过；Vitest 152 files / 1,586 tests；targeted attendance Vitest 29 tests 通过。
- [ ] 真实环境：容器健康可用但本轮未运行 MySQL 并发、Redis worker、真实角色登录或浏览器审批/导出；均记 `NOT RUN`。

### Plan Adjustment 触发条件

出现以下任一情况，先更新本计划并取得审批，不直接实施：
- 需要新增/修改数据库迁移、唯一索引或表结构；
- 需要新增 CapabilityCatalog 能力、页面动作/service_actions 条目、UI 组件库或依赖；
- 需要给 HR_ADMIN/HR_SPECIALIST 全局授予 `workflow.case.admin`，或改变 `workflow.case.decide` 动态 CASE 语义；
- `ORG_SUBTREE` 在 `OrganizationScopeDirectory` 中不包含根组织自身或行为与预期不符，需要改组织目录契约；
- 需要自动升级既有部署角色的权限；
- BUG-0162 实施时发现 `WorkflowPrincipalBridge` 无法在不新增能力的前提下提供所需 capability；
- BUG-0164 实施时发现 `time.attendance.export` 之外还有其他能力必须通过同一路径解锁；
- 需要修改 `scripts/generate_action_manifest.mjs` 或 `service_actions` 契约计数；
- 需要修改 `NoticePublicationScheduler.php`、`AttendanceWorkspacePage.vue` 或其他未列入 Changed Files Tracking 的源文件。

---

## 6. Execution Log

- 2026-12-17：完成审计报告 §32.5 BUG-0160–BUG-0164 独立自审与源码/测试核对；本计划已重写为单一方案、无未决选项；**尚未开始 Coding**；未修改业务代码、未暂存/提交/推送。
- 2026-12-17（二次自检）：修正 evidence 为 5 字段、`IdempotentCommand` 4xx/5xx 分流与 reservation 清理、`TravelController` 直派/域覆核参数传参与 `DecisionService` 参数顺序、`SeedRolePresetsCommand` 无需改码与 `docs/02-permissions.md` 行、BUG-0164 ownerless 负例与验证路径/前端命令、当前 `gate:all` 计数为 22；仍未修改业务代码、未运行修复后测试、未暂存/提交/推送。
- 前置事实（来自此前只读检查，本轮未重跑）：当前 `package.json` 的 `gate:all` 共 22 个 gate；首项 `backend:phpunit` 基线 3 errors（夹具违反 `active_run_slot`）；其余 21 个 gate 在此前逐项检查中均通过过，`frontend-unit` 已知 flaky 已记录，未作为稳定 PASS 宣称。
- 待审批后执行 Step 1 → Step 7；每个 Step 先写 RED 测试再实现与 GREEN 验证，并按 Changed Files Tracking 记录实际改动。
- 2026-12-17（执行结果）：Step 1–6 已完成；focused 回归与第二次完整 `pnpm gate:all` 通过。第一次完整 gate 在 PHPStan 因 `PayrollRunConcurrencyTest.php` 回调共享状态静态分析失败，改为引用捕获的可变 array shape 后重跑通过。
- 2026-12-17（Step 7）：新增 `docs/testing/evidence/2026-12-17-bug0160-0164-fix/verification.md`，审计报告追加 §33；MySQL/Redis/真实角色/浏览器闭环及 `TravelApprovalRealTemplateMatrixTest.php`、`OrganizationTemplateScopeTest.php` 均 `NOT RUN`/未创建，未将 focused PASS 写成真实闭环 PASS。
- 2026-12-18（补齐 Step 3/4 计划内矩阵）：新增 `TravelApprovalRealTemplateMatrixTest.php`（9 tests / 164 assertions）与扩展后的 `OrganizationTemplateScopeTest.php`（3 tests / 734 assertions）。前者用真实种子角色/物化绑定/生产 IAM bridges 验证审批路径，后者经真实 capability middleware 调用员工、合同、招聘、报表、考勤 API。两文件 focused 合计 12 tests / 898 assertions；BUG-0162/0163 计划内组合 159 tests / 8,696 assertions；Pint、PHPStan、全量 `pnpm gate:all` 均 fresh 通过。测试首次失败为测试身份 CSRF seam 配置错误，修正后通过；本次补测未修改生产代码，不伪称对已完成修复重新制造业务 RED。
- 2026-12-18（最终门禁）：`pnpm gate:all` 22 gates / 1,270.9s PASS；PHPUnit 3,279 tests / 81,640 assertions / 1 skipped，Pint 1,781 files，PHPStan 0 errors，Vitest 152 files / 1,586 tests；真实 MySQL 并发、Redis worker、cookie-backed 真实登录和浏览器闭环仍 `NOT RUN`。

### Plan Adjustment

- 2026-12-17：执行结果调整。两个计划中的真实模板矩阵文件（`TravelApprovalRealTemplateMatrixTest.php`、`OrganizationTemplateScopeTest.php`）本轮未创建；原因是未执行真实角色/组织部署矩阵，避免用 fake principal 或合成 focused 测试冒充真实闭环。对应验收项保留为 `NOT RUN`，需后续用户批准并提供可复现真实矩阵后再补充。
- 2026-12-18 状态补记：上一条准确记录了 2026-12-17 当时的工作树状态，已由本计划内 synthetic real-template/API 集成测试补齐并 supersede。新增测试使用 SQLite 测试数据库和测试身份 seam，不代表真实部署登录、MySQL/Redis 或浏览器闭环，这些仍保持 `NOT RUN`；未扩大生产权限语义，也未修改生产代码。

---

## 7. Execution Handoff

- 当前状态：Step 1–7 已执行；Step 3/4 计划内真实模板/API 集成测试已补齐；focused 回归、Pint、PHPStan 与完整 `pnpm gate:all` 均通过。
- 已完成：BUG-0160–0164 生产修复、测试/夹具更新、OpenAPI/前端同步、Travel 与组织 scope 模板矩阵、审计报告 §33–34 与 fix-specific evidence。
- 未完成的真实部署闭环：Redis worker 到点消费、MySQL 8.4 20 轮并发、真实 cookie/session 登录、浏览器审批与导出；均保持 `NOT RUN`。新增测试使用测试数据库及 identity seam，不替代这些实环境检查。
- 严格保持未提交/未暂存/未推送；禁止文件和用户已有 live evidence 未修改。
- 用户后续若要求真实验收，应在获授权的环境继续执行并独立记录；当前代码与自动化门禁结果交由用户复核。
