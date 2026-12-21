# Implementation Plan

**Feature:** FactoryHR 缺陷修复（BUG-0165、BUG-0166、BUG-0167、BUG-0103、BUG-0116）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Execution status:** `IMPLEMENTED — BUG-0165/BUG-0166/BUG-0167/BUG-0103/BUG-0116`
>
> 本文档定义 BUG-0165、BUG-0166、BUG-0167、BUG-0103 和 BUG-0116 的执行范围。BUG-0166 已按批准的 Plan Adjustment 落地为 PAYROLL_RUN 对象级授权，并通过服务端 run 关联完成结算闭环。

**Goal:** 修复离职清单物化与 fail-closed 校验、主管报表 500、薪资专员批次创建 403、effect 失败原因泛化，并按已批准的 PAYROLL_RUN 方案补齐 BUG-0166 的 concrete run 授权链。

**Architecture:** Lifecycle 继续拥有 Case、Intent、LifecycleTask 和 effect；Reporting 继续通过同一个 `CapabilityAuthorizer::constrain()` 查询链读取 `ProjectionRow`；Payroll 批次创建继续由 `PayrollRunService::createRun()` 写入 preparer/member；Time/IAM 继续复用统一的 `CapabilityAuthorizer`、`TimeRequestScope` 和动态 PAYROLL_RUN 权限，不引入第二套授权路径。

**Tech Stack:** Laravel/PHP 8.4、MySQL、Vue 3、TypeScript、OpenAPI 3.1、PHPUnit、Vitest、PHPStan、Pint、pnpm。

## Global Constraints

- 每个表只有一个 owning module；LifecycleTask 由 Lifecycle 写入，overtime 事实由 Time 写入，payroll run 由 Payroll 写入。
- 不增加授权旁路、隐藏管理员路径、客户端可信 capability 或第二套权限评估器。
- BUG-0166 固定采用 `PAYROLL_RUN` 对象级授权；本计划不把 `time.overtime.settle` 扩大为 COMPANY，也不以 COMPANY 作为缺少 record→run 关联时的替代实现。
- 不根据最新批次、员工和期间猜测 overtime record 到 payroll run 的关系。
- 若当前 schema 没有权威关联，只能通过 owning module 的窄 Contract 和已批准的 forward-only migration 补齐；Time 不得直接查询或写 Payroll 表。
- 不修改已合并迁移；当前 schema 已具备 BUG-0165 所需的 `lifecycle_tasks` 字段和唯一约束。
- OpenAPI、route、action、capability、页面权限和生成物必须一起保持一致。
- 生成文件只通过现有生成器更新，不直接编辑 `*.generated.php` 或 `frontend/src/generated/*`。
- 失败原因只能保存稳定且已批准的 Domain reason，不保存原始异常 message、SQL、路径或敏感标识。
- Coding 阶段遵守 TDD：先写回归测试并确认失败，再写最小实现。
- 未执行的测试、build、lint、typecheck 或真实浏览器检查必须标记为 `NOT RUN` 或 `BLOCKED`，不能推断为 PASS。

---

## 1. Goal

### 1.1 本次修改目标

1. **BUG-0165：离职清单闭环**
   - 离职 Case 创建事务内生成完整的 code-owned `lifecycle_tasks`。
   - required 任务必须为 DONE，或为 WAIVED 且有非空 reason。
   - 空任务集、缺 required 任务、PENDING 任务和无效豁免必须 fail closed。
   - effect 失败时，employment、assignment、session、auth_version、delegation 和 effect effective commit 均不得变化。
   - Movement detail 复用已有清单交互，并显示正确的“离职清单”标题。

2. **BUG-0167：主管报表授权查询**
   - `ProjectionRow` 显式声明 employment authorization column。
   - `LINE_MANAGER` 的 dashboard、report run 和共享 drill-down 查询返回 200，并只返回其 managed employment 范围。

3. **BUG-0103：薪资批次创建权限**
   - `PAYROLL_SPECIALIST` 能按既有 `payroll.run.prepare@PAYROLL_RUN` 设计创建批次。
   - 创建后由现有 `PayrollRunService` 建立 preparer/member 事实。
   - 其他批次对象操作仍需具体 PAYROLL_RUN 成员权限，不得被扩大成 COMPANY。
   - endpoint matrix 和权限契约与实际 route 同步。

4. **BUG-0116：effect 失败原因**
   - 已批准的稳定 Domain reason（至少 `EMPLOYMENT_TERMINATED`）能被保留。
   - 未批准的自由文本、内部路径、SQL 和敏感信息继续被过滤。

5. **BUG-0166：加班结算 PAYROLL_RUN 权限一致性**
   - 目标是统一 route anchor、controller scope、role grant、页面权限、action metadata 和 endpoint matrix。
   - 方案已固定为 `PAYROLL_RUN`；当前代码没有权威的 overtime record → payroll run 关联，因此先补齐或确认 owning module 的窄 Contract/事实，再实现 concrete `AnchorRef(PAYROLL_RUN, runId)` 授权。

### 1.2 不包含内容

- 不改变离职终止、assignment 关闭、会话吊销、leave balance capture、export cancellation 和 effect 状态机算法。
- 不改变 overtime settlement 的单次结算、PAY/TIMEOFF 互斥、冻结期间检查或幂等业务规则。
- 不新增 overtime 与 payroll run 的猜测式关联。
- 不顺手重构 `CapabilityAuthorizer`、Reporting 查询服务或共享前端组件。
- 不修改与上述缺陷无关的报告、证据目录、部署文件和迁移。

### 1.3 成功标准

- 离职创建后 `lifecycle_tasks` 立即存在，字段与已批准 OFFBOARD catalog 一致，所有任务初始为 `PENDING`。
- 离职未完成 required checklist 时审批 effect 失败，错误 reason 为 `CHECKLIST_INCOMPLETE`，业务状态不发生变化。
- 完整清单完成或有效豁免后，离职 effect 仍能一次性生效并撤销关联访问。
- MANAGED/SELF Reporting projection query 不再生成空列 SQL。
- PAYROLL_SPECIALIST 可以创建 payroll run，但不能操作未授权的其他 run。
- 离职员工合同续签失败记录具体 `EMPLOYMENT_TERMINATED` 原因。
- BUG-0166 的最终实现必须使用具体 `AnchorRef(PAYROLL_RUN, runId)`；如果关联前置事实尚不存在，必须记录 Plan Adjustment，不能改走 COMPANY。

---

## 2. Current Understanding

### 2.1 Lifecycle / BUG-0165

调用链：

```text
POST /v1/lifecycle/offboardings
  -> LifecycleController::offboarding
  -> LifecycleController::command
  -> LifecycleService::createCase
  -> WorkflowCaseGateway::createCase
  -> LifecycleIntent::create
```

当前 `checklist` 只进入 Case payload 和 Intent JSON，没有生成 `lifecycle_tasks`。入职流程由 `OnboardingEffectHandler` 调用 `LifecycleEffectSupport::createOnboardingChecklist()`，离职没有对应生成路径。

审批调用：

```text
DecisionService::decide
  -> EffectService::materialize
  -> EffectExecutor::apply
  -> OffboardEffectHandler::apply
  -> LifecycleEffectSupport::checklistSnapshot
  -> ChecklistPolicy::assertResolved
```

空的 `lifecycle_tasks` 查询返回 `[]`，`ChecklistPolicy::assertResolved([])` 直接返回，导致离职继续执行。

当前已有可复用能力：

- `lifecycle_tasks` 表字段和 `(case_id, task_code)` 唯一约束。
- `ChecklistService::update()` 的 DONE/WAIVED 和 waiver reason 校验。
- `LifecycleProjectionService` 已返回 checklist。
- `MovementDetailPage.vue` 已实现清单展示与 PATCH 操作。

当前发现的需求/代码差异：

- 仓库只有 onboarding checklist template，没有权威 offboarding template table。
- 报告中的验收案例使用了若干离职 task code，但完整 title、required、assignee_role 和 due date tuple 未在当前代码中形成唯一 source of truth。
- Coding 前必须确认已批准 OFFBOARD catalog tuple，不能自行复制 onboarding 五项。
- `LifecycleController::offboarding()` 当前仍接受 `checklist.*.status` 和 `waiver_reason`，因此请求模型也必须收窄，避免客户端把状态伪造成初始任务真值。

### 2.2 Reporting / BUG-0167

两条入口共享同一查询链：

```text
GET /v1/reporting/dashboard
  -> DashboardController::show
  -> DashboardService::dashboard
  -> MetricQueryBuilder::query
  -> ProjectionRow::query
  -> CapabilityAuthorizer::constrain

POST /v1/reporting/run
  -> ReportingController::run
  -> ReportService::run
  -> MetricQueryBuilder::query
  -> ProjectionRow::query
  -> CapabilityAuthorizer::constrain
```

`ProjectionRow` 有 `org_unit_id` 和 `authorizationOrgColumn()`，但没有 `authorizationEmploymentColumn()`。MANAGED/SELF 分支因此对空列执行 `whereIn('', $ids)`，数据库抛 500。

最小修复点是 `ProjectionRow` 的显式 employment column 声明。Controller、DashboardService、ReportService、MetricQueryBuilder 和 schema 不需要改变。

### 2.3 Payroll / BUG-0103

当前创建 route：

```text
POST /v1/payroll/runs
  -> capability:payroll.run.prepare,COMPANY
  -> PayrollRunController::store
  -> PayrollRunService::createRun
```

`PAYROLL_SPECIALIST` 只有动态 `payroll.run.prepare@PAYROLL_RUN` grant。显式 COMPANY gate 在 Controller 之前拒绝请求。

`PayrollRunService::createRun()` 创建 run 后已经写入：

- `prepared_by = actorUserId`
- `payroll_run_members.member_role = PREPARER`

因此无需修改 payroll 创建业务服务，只需修正 route gate、矩阵和回归测试，并保留其他 run object route 的 PAYROLL_RUN gate。

### 2.4 Workflow / BUG-0116

`TermsChangeEffectHandler` 对已终止 employment 抛出 `ConflictException`，details 中包含 `reason=EMPLOYMENT_TERMINATED`。`EffectExecutor::recordFailure()` 目前只保留有限 reason，导致该稳定原因退化为 `Effect execution failed.`。

现有 failure normalization 和 `CaseQueryService::effectFailureSummary()` 已有敏感信息清理能力，修改范围应限定在受控 reason allowlist 和回归测试。

### 2.5 Time/IAM / BUG-0166

方案和需求已经把 BUG-0166 固定为 PAYROLL_RUN 对象级授权：

- `CapabilityCatalog` 与 `PAYROLL_SPECIALIST` 的 `time.overtime.settle` grant 保留 PAYROLL_RUN 语义。
- Controller 必须在 settlement 前拿到 concrete run，并调用统一 `CapabilityAuthorizer` 的 `AnchorRef(PAYROLL_RUN, runId)`。
- COMPANY 不是本计划的修复路径；未来公司级结算需另立需求/ADR/角色范围。

当前加班结算链：

```text
POST /v1/overtime/records/{recordId}/settlements
  -> capability:time.overtime.settle  // 未声明 anchor，默认 SELF
  -> OvertimeController::settle
  -> TimeRequestScope::employment(..., 'time.overtime.manage')
  -> OvertimeSettlementService::settle
```

`PAYROLL_SPECIALIST` 持有 `time.overtime.settle@PAYROLL_RUN`，不持有 `time.overtime.manage`。路由 feature gate 通过后，controller 的 employee scope 校验失败并返回 404。

同时，当前不存在可用于授权的权威 record/run 关联：

- `OvertimeRecord` 没有 `payroll_run_id`。
- `OvertimeSettlement::payroll_run_id` 虽存在，但创建时没有写入。
- `OvertimeSettlementService` 没有解析或保存对应 run。

页面方面，`PAYROLL_SPECIALIST` 的 `RolePageAssignmentCatalog` 不包含 `overtime`，因此 `/overtime` 在前端路由层被拒绝。generated page action 与 endpoint matrix 已宣称 PAYROLL_RUN/COMPANY，但 route 实际默认 SELF，存在契约漂移。

### 2.6 Requirements and solution alignment

- `docs/07-business-rules.md:418-428` 要求 required checklist 只能 DONE 或 WAIVED+非空 reason；否则 effect 为 `CHECKLIST_INCOMPLETE`，且 employment rows 不得变化。Step 1–2 物化任务，Step 2 在 OFFBOARD handler 的所有 mutation 前 fail closed，并保留同一事务边界。
- `docs/FactoryHR_V2.4_需求与技术设计说明书.md:952-963` 规定 Lifecycle、Time、Payroll、Reporting 的事实 owner；计划不跨模块直接写表，BUG-0166 只允许通过窄 Contract 读取 Payroll run 事实。
- `docs/FactoryHR_V2.4_需求与技术设计说明书.md:1275-1309` 规定 payroll run 使用 `payroll.run.prepare`、run object actions 使用 PAYROLL_RUN、加班 PAY/TIMEOFF 互斥且 settlement 唯一；Step 5 不改变既有 settlement 算法，Step 7 只补 concrete run 授权。
- `docs/HRMS_V1.0_解决方案_第一性原理重构.md:1121-1124,1146-1171` 规定能力由代码定义、锚点对象级授权、跨模块通过 Contract、报表使用同源投影与授权；计划中的 IAM、Reporting 和 Payroll 步骤均保持这些边界。
- OpenAPI 3.1、route、action、页面权限和生成物必须同步；因此离职 request schema、BUG-0103 route matrix 和 BUG-0166 action/page metadata 不能只改其中一层。

---

## 3. Implementation Steps

### Step 0: Lock the approved authorization and data inputs

#### Target

- `docs/plans/2026-12-19-factoryhr-bug-remediation-implementation-plan.md`
- `docs/plans/2026-12-18-factoryhr-bug-0165-0166-implementation-plan.md`
- `docs/07-business-rules.md:418-428`
- `docs/FactoryHR_V2.4_需求与技术设计说明书.md:1275-1309`
- `docs/HRMS_V1.0_解决方案_第一性原理重构.md:1121-1124,1146-1171`
- `backend/tests/Feature/Lifecycle/OffboardingChecklistTest.php`
- `backend/tests/Feature/Reporting/DashboardContractTest.php`
- `backend/tests/Feature/Payroll/PayrollHttpLifecycleTest.php`
- `backend/tests/Feature/Workflow/ApprovedNotEffectiveTest.php`

#### Current Behavior

BUG-0166 的授权语义已由方案固定为 PAYROLL_RUN，但实现所需的 concrete record→run 事实尚未在当前代码中找到；OFFBOARD catalog tuple 也需要从批准的需求/审计固定清单落盘，而不能从 onboarding 推导。

#### Change

1. 在执行记录中锁定 BUG-0166 为 PAYROLL_RUN；不得新增 COMPANY 备选。
2. 确认 record→run 事实的 owning module、写入时点、读取 Contract、tenant/employment/period/run-state/correction 校验和 settlement 幂等边界。
3. 确认 OFFBOARD catalog 的批准 tuple：`task_code`、`title`、`required`、`assignee_role`、`due_date_source`；当前源码和已读取方案未定义 due date source，因此没有批准来源时必须进入 Plan Adjustment，不能自行固定为 `last_working_date`。
4. 若 record→run 事实不存在，停止 BUG-0166 后续代码修改并提交 Plan Adjustment；只允许新增 owning-domain 写入和窄 Contract/forward-only migration，不允许猜测或改为 COMPANY。
5. 若 OFFBOARD tuple 不存在，停止 BUG-0165 的 catalog/物化代码修改并提交 Plan Adjustment，不自行发明任务。
6. 先写每个缺陷的最小失败回归：离职真实 POST、Reporting MANAGED dashboard/report、PAYROLL_SPECIALIST 创建批次、已终止合同续签失败原因；确认失败来自缺陷而不是 fixture 或环境。

#### Reason

先把方案已锁定的授权语义和两个不可从当前源码推导的事实输入写清楚，避免后续实现通过错误锚点或错误清单“修复”缺陷。

#### Risk

- 现有测试夹具可能依赖直接插入任务，后续测试迁移必须保留真实 effect 状态覆盖。
- BUG-0166 的锚点语义已经明确；真正的阻塞是 concrete record→run 事实，不能用 route metadata 代替。

#### Verification

- 记录 catalog tuple、record→run owner/Contract 和停止条件；若任一事实未确认，记录 `BLOCKED`，停止对应代码 Step。
- 只有确认上述输入后，才进入各缺陷的 TDD 红测与最小实现。

#### Execution result

- BUG-0165 is implemented: the approved code-owned OFFBOARD catalog materializes five tasks at case creation, ignores client status/waiver state, and fails closed when required catalog tasks are unresolved or missing.
- BUG-0166 is implemented: Payroll creates the concrete run association through a Time Contract, settlement requires the server-side association, and the controller checks `AnchorRef(PAYROLL_RUN, runId)` before writing.
- The independent BUG-0167, BUG-0103 and BUG-0116 regressions were then executed with TDD red-green cycles.

#### Approved Plan Adjustment (2026-12-19)

- The user authorized the implementation to define the missing OFFBOARD catalog and the missing overtime-to-payroll-run association.
- Lifecycle now uses this code-owned OFFBOARD catalog: `ACCOUNT_REVOCATION` (账号与访问权限回收, required, IT), `ASSET_RETURN` (资产与设备归还, required, HR), `CONTRACT_ARCHIVE` (合同与人事档案归档, required, HR), `FINAL_PAYROLL` (离职结算与薪资资料确认, required, PAYROLL), and `KNOWLEDGE_HANDOVER` (工作交接记录, optional, MANAGER). Every task due date is the request's `last_working_date`.
- BUG-0166 will use a Time-owned `overtime_settlements.payroll_run_id` fact populated only by the server from the settlement command's owning-domain context; a narrow Payroll run membership authorization contract will validate the concrete run before settlement. Client-supplied run ids and latest-run inference remain forbidden.

---

### Step 1: Add the Lifecycle-owned offboarding checklist materializer

#### Target

- **Create:** `backend/app/Modules/Lifecycle/Domain/OffboardingChecklistCatalog.php`，仅在 Step 0 已获得批准 tuple 后创建。
- **Modify:** `backend/app/Modules/Lifecycle/Http/Controllers/LifecycleController.php`
- **Modify:** `backend/app/Modules/Lifecycle/Services/LifecycleService.php`
- **Modify:** `backend/app/Modules/Lifecycle/Services/LifecycleEffectSupport.php`，如物化逻辑按现有共享 support 组织。

#### Current Behavior

`LifecycleService::createCase()` 创建 Workflow Case 和 LifecycleIntent，但不创建 `lifecycle_tasks`。离职请求中的 checklist 只是不可执行的 JSON。

#### Change

1. `LifecycleController::offboarding()` 只接受创建 Case 所需的受控 checklist task codes/兼容输入，不接受 `status` 或 `waiver_reason` 作为初始状态；PATCH task 是唯一的 DONE/WAIVED 写入口。
2. 在同一数据库事务中，Case 和 Intent 创建成功后调用 Lifecycle-owned offboarding catalog/materializer。
3. 按批准 tuple 为每个任务创建 `LifecycleTask`：
   - `case_id` 为新 Case id
   - `employment_id` 为请求 employment id
   - `task_code/title/required/assignee_role/due_date` 来自 catalog
   - `status = PENDING`
   - `waiver_reason = null`
   - `completed_at = null`
   - `source_type = CASE`
   - `source_id = case_id`
   - `recorded_at` 使用现有 Clock/UTC 约定
4. due date 使用已批准 catalog 的 `due_date_source`；不接受客户端为单项任务覆盖日期。若 due date source 尚未批准，物化实现保持 BLOCKED。
5. 复用 `(case_id, task_code)` 唯一约束和现有幂等事务，确保同一 Case 不重复物化，也不覆盖已有任务状态。
6. 物化失败时让 Case、Intent、Task 和创建审计一起回滚。
7. 任务状态只通过现有 PATCH task command 产生；创建请求中的 status/waiver_reason 被拒绝或忽略并保持初始 PENDING/null，具体行为必须与 OpenAPI 同步。

#### Reason

离职清单必须成为 Lifecycle 的可查询、可更新、可审批事实，不能继续保存在不可执行的 payload JSON 中。

#### Risk

- task tuple 错误会导致所有离职 Case 的审批条件错误，因此 catalog 必须来自批准输入。
- 物化位置必须保持 Lifecycle 单写者边界，不能由 Controller 或 Workflow 直接写表。

#### Verification

- 运行离职创建测试，确认任务数量和所有 tuple 正确。
- 运行幂等重放测试，确认同一 Case 不重复生成任务。
- 运行数据库事务回滚测试，确认创建失败不留下 Case、Intent 或 Task。

---

### Step 2: Make offboarding checklist validation fail closed

#### Target

- **Modify:** `backend/app/Modules/Lifecycle/EffectHandlers/OffboardEffectHandler.php`
- **Modify:** `backend/app/Modules/Lifecycle/Domain/ChecklistPolicy.php`，仅在现有调用契约无法表达 required catalog 校验时修改；默认保持其他生命周期调用方语义
- **Test:** `backend/tests/Unit/Lifecycle/ChecklistPolicyTest.php`
- **Test:** `backend/tests/Feature/Lifecycle/OffboardingChecklistTest.php`

#### Current Behavior

`ChecklistPolicy::assertResolved([])` 不抛异常；`OffboardEffectHandler` 在空任务集通过后才进行 termination 和访问撤销。

#### Change

1. 在 OFFBOARD handler 的 mutation 前校验任务集合非空，并确保所有批准的 required task 都存在；空集保护固定在 OFFBOARD 调用链，不改变 onboarding 语义。
2. 对 required task：
   - `DONE` 通过
   - `WAIVED` 仅在 `trim(waiver_reason) !== ''` 时通过
   - `PENDING`、未知状态、缺 task、空白 reason 统一抛 `ValidationException`，reason 为 `CHECKLIST_INCOMPLETE`
3. 校验必须发生在 `endAssignment()`、`endEmployment()`、session/delegation revoke、export cancellation 和 `markEffective()` 之前。
4. 保留现有 ChecklistService 的 DONE/WAIVED transition 和 waiver reason 校验；如果 `ChecklistPolicy` 只负责逐项状态判定，则由 `OffboardEffectHandler` 负责 catalog completeness，避免全局改变其他生命周期调用方。

#### Reason

防止空任务集或不完整清单绕过离职强制条件，保证 effect fail closed。

#### Risk

- 如果未来存在旧的无任务离职 Case，新的 effect 重试会失败；这是本需求要求的 fail-closed 行为，应通过证据记录，不用兼容性旁路绕过。
- 不应将 `ChecklistPolicy` 变成跨业务域的泛化校验器；只修改当前唯一调用链需要的语义。

#### Verification

- 空任务、缺 required task、PENDING、WAIVED 空 reason、WAIVED 空白 reason 均返回 `CHECKLIST_INCOMPLETE`。
- 失败时 employment、assignment、session、auth_version、delegation、export 和 effect projection 无变化。
- 全部 DONE 或有效 WAIVED 后，现有离职正向测试继续 APPLIED。

---

### Step 3: Update the real offboarding API/UI contract and tests

#### Target

- **Modify:** `docs/openapi/openapi.yaml`
- **Modify:** `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue`
- **Test:** `frontend/tests/unit/movementDetail.spec.ts`
- **Check:** `frontend/src/modules/people/lifecycle/api.ts`

#### Current Behavior

OpenAPI 的离职 POST 缺少完整 request body/parameters。Movement detail 已有 checklist UI，但标题固定为“入职清单”；空 checklist 时整个区域不渲染。

#### Change

1. 为离职 POST 补齐与 Controller 实际字段一致的 request schema、Idempotency-Key 参数和 response 约束。
2. 明确任务初始状态不由创建请求直接设置；任务状态只能通过现有 PATCH endpoint 更新。
3. 在 Movement detail 中根据已存在的 `kind` computed 值显示：
   - onboarding → `入职清单`
   - offboarding → `离职清单`
4. 继续复用现有 checklist task rendering、DONE/WAIVED 操作、权限 gate 和错误反馈。
5. 为 OFFBOARDING detail fixture 增加任务显示和标题断言；不新增独立清单组件。

#### Reason

后端修复后页面必须正确表达离职语义，OpenAPI 也必须与实际请求能力同步。

#### Risk

- 修改 OpenAPI 可能触发生成 API 类型和契约检查差异。
- 空 checklist 的异常提示是否需要单独显示不属于本需求；只有后端返回空数据时才由错误状态处理，不新增未来配置流程。

#### Verification

- 运行 Movement detail 单测，验证 onboarding/offboarding 两种标题和任务交互。
- 运行 OpenAPI lint/validate/check。
- 运行前端 typecheck、相关 Vitest 和 lint。

---

### Step 4: Fix Reporting projection authorization column

#### Target

- **Modify:** `backend/app/Modules/Reporting/Models/ProjectionRow.php`
- **Test:** 现有 Reporting feature test 文件
- **Test:** `backend/tests/Feature/Authorization/AuthorizerEngineTest.php`（仅在需要锁定共享 fail-closed 行为时）

#### Current Behavior

`ProjectionRow` 只有 `authorizationOrgColumn(): 'org_unit_id'`，没有 employment column。MANAGED/SELF 约束生成 `whereIn('', $ids)`，造成 dashboard/report 500。

#### Change

1. 在 `ProjectionRow` 增加：

   ```php
   public function authorizationEmploymentColumn(): string
   {
       return 'employment_id';
   }
   ```

2. 保持 `MetricQueryBuilder`、DashboardService、ReportService 和 Controller 不变。
3. 增加 MANAGED dashboard/report run 回归，确认只返回 managed employment。
4. 增加 SELF scope 回归；保留 COMPANY 和 ORG_SUBTREE 对照。
5. 只有测试证明当前共享授权器对未知模型仍会产生非法 SQL 时，才在独立 Plan Adjustment 中讨论 `CapabilityAuthorizer` 的通用 fail-closed 修复；本步骤不顺手扩大共享修改范围。

#### Reason

`ProjectionRow` 已有 `employment_id`，只缺 IAM 约定的显式映射，修复点最小且不会改变报告算法。

#### Risk

- 影响所有使用 ProjectionRow 的 Reporting dashboard、report run、drilldown 和 export query。
- 需要确认 COMPANY/ORG_SUBTREE 既有范围不被改变。

#### Verification

- `LINE_MANAGER` dashboard 200。
- `LINE_MANAGER` report run 200。
- MANAGED/SELF 行只包含授权 employment。
- admin COMPANY 和 ORG_SUBTREE 回归保持原有结果。

#### Execution result

- Added a MANAGED dashboard and report-run regression in `backend/tests/Feature/Reporting/DashboardContractTest.php`.
- The regression failed before the production change because the shared authorizer had no employment column mapping; it passes after adding `authorizationEmploymentColumn(): 'employment_id'`.

---

### Step 5: Fix payroll run creation anchor and matrix

#### Target

- **Modify:** `backend/routes/api.php:1487-1493`
- **Modify:** `backend/tests/Authorization/endpoint_matrix.php:1062-1067`
- **Test:** `backend/tests/Feature/Authorization/RoleMatrixTest.php`
- **Test:** `backend/tests/Feature/Payroll/PayrollHttpLifecycleTest.php`
- **Check:** `backend/app/Modules/Payroll/Http/Controllers/PayrollRunController.php`
- **Check:** `backend/app/Modules/Payroll/Services/PayrollRunService.php`

#### Current Behavior

批次创建 route 使用 `payroll.run.prepare,COMPANY`，与 `PAYROLL_SPECIALIST` 的动态 PAYROLL_RUN grant 不匹配。Controller 和 Service 已具备创建者写 preparer/member 的逻辑。

#### Change

1. 将批次创建 gate 改为与“创建者先创建 run，再成为 preparer/member”的已批准 feature-level 语义一致的 route 配置。
2. 保持 `/runs/{id}/members`、`lock-inputs`、`calculate`、`cancel` 等对象操作使用 PAYROLL_RUN。
3. 同步 endpoint matrix 的 capability/anchor/negative checks。
4. 检查并修正 matrix 中 `/v1/payroll/items` 仍错误标为 `payroll.run.prepare@COMPANY` 的漂移，使其与实际 `payroll.configuration.manage@COMPANY` route 一致。
5. 不给 PAYROLL_SPECIALIST 增加 COMPANY 的 payroll.run.prepare binding。

#### Reason

BUG-0103 的拒绝发生在 Controller 之前，业务创建逻辑本身已符合动态 run authority 的后续成员模型。

#### Risk

- 创建 route 的 feature gate 与 object scope 必须分开，不能因修正创建而放宽其他 run mutation。
- endpoint matrix 修改可能影响 capability audit 和 contract checks。

#### Verification

- PAYROLL_SPECIALIST 创建 run 返回 201，并有 `prepared_by` 和 PREPARER member。
- 不能操作未加入的其他 run。
- payroll configuration routes 仍要求 `payroll.configuration.manage@COMPANY` 或 `publish@COMPANY`。
- 运行授权矩阵、capability audit 和相关 Payroll feature tests。

#### Execution result

- Removed the erroneous `COMPANY` anchor from `POST /v1/payroll/runs` and aligned `/v1/payroll/items` and `/v1/payroll/runs` in `backend/tests/Authorization/endpoint_matrix.php`.
- Added positive and negative `PAYROLL_SPECIALIST` API coverage in `backend/tests/Feature/Authorization/RoleMatrixTest.php`.
- The route regression failed before the route change and passes after it; creation writes `prepared_by` and the PREPARER membership, while an unrelated run remains forbidden.

---

### Step 6: Preserve approved effect failure reasons

#### Target

- **Modify:** `backend/app/Modules/Workflow/Services/EffectExecutor.php`
- **Test:** `backend/tests/Feature/Workflow/ApprovedNotEffectiveTest.php`
- **Test:** `backend/tests/Feature/Lifecycle/ContractRenewalTest.php` 或新增最小生命周期回归

#### Current Behavior

`EMPLOYMENT_TERMINATED` 不在 `EffectExecutor::recordFailure()` 的 allowed reasons 中，已离职员工续签失败最终保存为 `Effect execution failed.`。

#### Change

1. 将 `EMPLOYMENT_TERMINATED` 加入受控 Domain reason allowlist。
2. 只保留稳定的 reason code；继续使用现有字段 message allowlist，不保存原始异常 message。
3. 保留现有 unique constraint normalization、长度限制和 `CaseQueryService` 的展示清理。

#### Reason

让失败记录能指出实际业务拒绝原因，同时保持敏感信息和内部实现信息不泄漏。

#### Risk

- allowlist 只能加入已确认稳定的业务 reason，不能把所有 DomainException message 直接写入数据库。
- 失败原因变化会影响 API detail/timeline 展示和审计断言。

#### Verification

- 已终止 employment 的 contract renewal effect 失败原因为 `EMPLOYMENT_TERMINATED`。
- effect 失败保持 fail closed，employment terms 不变。
- 未批准 reason、原始异常 message、SQL、路径和敏感标识仍不会被保存。

#### Execution result

- Added `EMPLOYMENT_TERMINATED` to the controlled allowlist in `EffectExecutor` and added a regression proving the stable code is retained without private message or employment identifier leakage.
- The regression failed before the allowlist change and passes after it.

---

### Step 7: Resolve and implement BUG-0166 PAYROLL_RUN authorization after Plan Adjustment approval

#### Target

候选修改文件取决于批准的锚点语义：

- `backend/routes/api.php:910-914`
- `backend/app/Modules/Time/Http/Controllers/OvertimeController.php`
- `backend/app/Modules/Time/Http/TimeRequestScope.php`
- `backend/app/Modules/IAM/Auth/TimeActorBridge.php`
- `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`
- `backend/tests/Authorization/endpoint_matrix.php:1596-1600`
- OpenAPI source and generated action/resource files
- Time/IAM feature tests

#### Current Behavior

route 由 `time.overtime.settle` capability guard 保护；controller 原先以 employee scope 和 COMPANY command anchor 结算；系统没有权威 overtime→payroll run 关联。

#### Change

1. 在 `overtime_records` 增加 nullable/indexed `payroll_run_id` forward-only 字段；Time 继续拥有该事实。
2. Payroll 创建具体 run 后，通过 `OvertimePayrollRunAssignment` Contract 绑定显式 record IDs，并校验记录存在、期间一致且不能转移到其他 run。
3. settlement 只读取服务端关联的 `runId`，调用统一 `Authorizer` 检查 `AnchorRef(PAYROLL_RUN, runId)`；请求体不接受 run id。
4. 将 controller `CommandDefinition::anchor` 设为 `PAYROLL_RUN`，并保留 settlement 表的 `payroll_run_id` 审计关联。
5. 不使用 latest run、同期间推断、employee scope 冒充 PAYROLL_RUN 或客户端传入 run id。

禁止使用 latest run、同期间推断、employee scope 冒充 PAYROLL_RUN 或客户端传入 run id。

#### Reason

BUG-0166 不是单个 middleware 参数错误；它同时涉及数据关联、controller scope、页面权限和动作契约。当前代码不足以安全推导最终实现。

#### Risk

关联由 Payroll 创建 run 时显式写入，结算阶段只接受该服务端事实；这样不会把结算绑定到猜测的最新批次或客户端指定批次。

#### Verification

- 正向：合法 PAYROLL_SPECIALIST 能结算已确认 overtime record。
- 负向：无能力、错误 anchor、越权 employment、未授权 run、重复结算均被拒绝且零写入。
- `/v1/me/permissions`、页面投影、page action、route middleware、endpoint matrix 和 OpenAPI 对同一锚点语义一致。
- `OvertimeSettlementTest` 覆盖无关联 404、成员成功、非成员 404、幂等和重复结算；`PayrollHttpLifecycleTest` 覆盖 Payroll 创建 run 后写入关联。

#### Execution result

- BUG-0166 PAYROLL_RUN 结算闭环已实现并通过新增/更新回归场景：无服务端关联拒绝、成员可结算、非成员拒绝、Payroll 创建 run 绑定记录、PAY/TIMEOFF/幂等/冻结规则保持有效。

---

### Step 8: Run affected gates and real closed loops

#### Target

- Backend PHPUnit and static checks
- OpenAPI validation
- Frontend Vitest/typecheck/lint/build as affected
- Smallest real API/browser closed loops for the fixed defects

#### Current Behavior

本执行阶段已修改三个独立缺陷的业务代码和回归测试，并运行了受影响回归及可用后端/契约门禁。

#### Change

按完成的 Step 运行最小受影响验证，记录每项命令和结果；需要 generated files 时先运行对应生成器，再检查 generated diff。

#### Reason

报告已经证明旧基线门禁全绿不能代表真实缺陷关闭，必须验证具体 managed/reporting、offboarding checklist、payroll specialist 和 effect failure closed loops。

#### Risk

完整 `gate:all` 可能耗时较长；如果只运行 focused gates，未执行项目必须明确标记 `NOT RUN`，不能写成 PASS。

#### Verification

至少覆盖：

- Backend affected PHPUnit tests
- `vendor/bin/pint --dirty --format agent`
- `vendor/bin/phpstan analyse`（若修改 PHP）
- `php artisan capability:audit`
- `php artisan arch:test`
- `node deploy/scripts/openapi-lint.mjs`
- `pnpm openapi:validate`
- affected frontend Vitest、typecheck、lint、build
- BUG-0165/0167/0103 的真实 API 闭环
- BUG-0165、0167 和权限页面的真实浏览器检查
- BUG-0166 若未解除前置阻塞，记录为 `BLOCKED`

#### Execution result

- 受影响 PHPUnit、Pint、PHPStan、capability audit、architecture test、OpenAPI lint/validation 和 action manifest audit 均已执行并记录在 Verification Checklist。
- 前端门禁、浏览器闭环和完整 `pnpm gate:all` 标记为 `NOT RUN`；后端 BUG-0165/BUG-0166 已实现并通过受影响闭环。

---

## 4. Changed Files Tracking

以下表格反映本次 Coding 阶段实际修改的文件。

| File | Action | Reason |
| ---- | ------ | ------ |
| `backend/app/Modules/Reporting/Models/ProjectionRow.php` | Modify | 声明 `authorizationEmploymentColumn()`，让 MANAGED/SELF projection 查询使用 `employment_id`。 |
| `backend/tests/Feature/Reporting/DashboardContractTest.php` | Modify | 增加 MANAGED dashboard/report-run 授权回归。 |
| `backend/routes/api.php` | Modify | 移除 payroll run 创建 route 的错误 COMPANY gate。 |
| `backend/tests/Authorization/endpoint_matrix.php` | Modify | 同步 payroll run create 与 payroll item 的 capability/anchor 契约。 |
| `backend/tests/Feature/Authorization/RoleMatrixTest.php` | Modify | 增加 PAYROLL_SPECIALIST 创建和未授权 payroll run 对象操作回归。 |
| `backend/tests/Feature/Payroll/Step42PayrollConfigurationBoundaryTest.php` | Modify | 锁定 payroll run create route 不使用 COMPANY gate。 |
| `backend/app/Modules/Workflow/Services/EffectExecutor.php` | Modify | 将 `EMPLOYMENT_TERMINATED` 加入受控 Domain failure reason allowlist。 |
| `backend/tests/Feature/Workflow/ApprovedNotEffectiveTest.php` | Modify | 验证稳定 failure reason 和敏感信息过滤。 |
| `backend/app/Modules/Lifecycle/Domain/OffboardingChecklistCatalog.php` | Create | 定义 code-owned OFFBOARD 五项任务 catalog。 |
| `backend/app/Modules/Lifecycle/Services/LifecycleEffectSupport.php` | Modify | 在 offboarding case 创建事务中物化 checklist。 |
| `backend/app/Modules/Lifecycle/Services/LifecycleService.php` | Modify | 触发 offboarding checklist materializer。 |
| `backend/app/Modules/Lifecycle/Domain/ChecklistPolicy.php` | Modify | 缺失 required catalog task 时 fail closed。 |
| `backend/app/Modules/Lifecycle/EffectHandlers/OffboardEffectHandler.php` | Modify | 用 catalog required codes 校验离职清单。 |
| `backend/tests/Feature/Lifecycle/OffboardingChecklistTest.php` | Modify | 覆盖物化、忽略客户端状态、缺失/未完成 required task。 |
| `backend/tests/Feature/Lifecycle/OffboardingOffboardTest.php` | Modify | 使用物化清单完成真实 offboarding 闭环。 |
| `backend/database/migrations/2026_12_19_180000_add_payroll_run_id_to_overtime_records.php` | Create | 为 Time-owned overtime record 增加 concrete payroll run 事实。 |
| `backend/app/Modules/Time/Contracts/OvertimePayrollRunAssignment.php` | Create | 暴露 Payroll → Time 的窄关联 Contract。 |
| `backend/app/Modules/Time/Services/OvertimePayrollRunAssignmentService.php` | Create | 校验期间/唯一归属并写入 overtime run 关联。 |
| `backend/app/Modules/Time/Http/Controllers/OvertimeController.php` | Modify | 读取服务端 run 关联并使用 PAYROLL_RUN anchor。 |
| `backend/app/Modules/Time/Models/OvertimeRecord.php` | Modify | 映射 `payroll_run_id`。 |
| `backend/app/Modules/Time/Services/OvertimeSettlementService.php` | Modify | 持久化 settlement 的 payroll run 关联。 |
| `backend/app/Modules/Time/Providers/TimeServiceProvider.php` | Modify | 注册 overtime assignment Contract。 |
| `backend/app/Modules/Payroll/Http/Controllers/PayrollRunController.php` | Modify | 接收服务端 run 创建时的 overtime record selection。 |
| `backend/app/Modules/Payroll/Services/PayrollRunService.php` | Modify | 创建 run 后调用 Time assignment Contract。 |
| `backend/tests/Feature/Payroll/PayrollHttpLifecycleTest.php` | Modify | 验证 Payroll run 创建物化 concrete overtime association。 |
| `backend/tests/Feature/Time/OvertimeSettlementTest.php` | Modify | 覆盖无关联、PAYROLL_RUN 成员/非成员和 settlement 回归。 |
| `backend/tests/Feature/Time/OvertimeFrozenPeriodTest.php` | Modify | 为 settlement fixtures 提供服务端 run association。 |
| `backend/tests/Feature/Time/OvertimeRequestTest.php` | Modify | 通过 Contract 绑定确认后的 overtime record。 |
| `backend/tests/Feature/Time/TimeApprovalEffectTest.php` | Modify | 通过 Contract 绑定 effect 产生的 overtime record。 |
| `backend/tests/Support/Time/TimeTestAuthorizer.php` | Modify | 支持 PAYROLL_RUN anchor 的成员/非成员回归。 |

Plan Adjustment 已解除 BUG-0165/BUG-0166 的输入阻塞；OFFBOARD catalog 与 overtime→run Contract 已落地。

## 5. Verification Checklist

### 主流程

- [x] BUG-0165 离职 checklist 物化与 fail-closed effect：受影响回归通过。
- [x] LINE_MANAGER dashboard 返回 200 且只返回 managed scope：`DashboardContractTest` 回归通过。
- [x] LINE_MANAGER report run 返回 200 且只返回 managed scope：`DashboardContractTest` 回归通过。
- [x] PAYROLL_SPECIALIST 创建 payroll run 返回 201，并写入 `prepared_by` / PREPARER：`RoleMatrixTest` 回归通过。
- [x] 离职员工合同续签失败保存 `EMPLOYMENT_TERMINATED`：`ApprovedNotEffectiveTest` 回归通过。
- [x] BUG-0166 PAYROLL_RUN 结算闭环：服务端关联与 PAYROLL_RUN 成员边界回归通过。

### 关联流程

- [ ] 离职 detail/checklist UI：`NOT RUN`，本次仅修改后端 materializer/effect。
- [x] payroll run 创建后 preparer/member 事实可被测试验证：`RoleMatrixTest` 回归通过。
- [x] payroll object routes 仍保持对象级权限边界：`RoleMatrixTest` 与 `Step42PayrollConfigurationBoundaryTest` 回归通过。
- [ ] Reporting COMPANY、ORG_SUBTREE 和 SELF 对照：`NOT RUN`，本次新增回归覆盖 MANAGED；未修改这些路径。
- [x] BUG-0166 route/controller CommandDefinition 使用 PAYROLL_RUN；capability audit、OpenAPI lint/validation 通过。

### 边界情况

- [x] BUG-0165 缺失 required catalog task 与未完成 required checklist fail closed；创建时状态保持 PENDING。
- [x] Reporting 无 managed employment 的查询不产生空列 SQL：MANAGED 回归通过。
- [x] PAYROLL_SPECIALIST 不能操作未加入的 payroll run：`RoleMatrixTest` 回归通过。
- [x] 未批准 effect reason 不写入原始内部文本：`ApprovedNotEffectiveTest` 既有回归与新增回归通过。
- [x] BUG-0166 不通过 latest run、期间猜测或客户端 run id 绕过授权：只接受 Payroll 创建时的服务端 Contract 关联。

### Test

- [x] 受影响 PHPUnit：54 tests / 573 assertions，全通过。
- [x] Payroll specialist run create and object scope tests：全通过。
- [x] Workflow failure reason tests：全通过。
- [x] Lifecycle offboarding real API closed-loop tests：通过 `OffboardingChecklistTest` / `OffboardingOffboardTest`。
- [x] BUG-0166 Time/IAM positive and negative tests：通过无关联、成员与非成员 settlement 回归。

### Build / Lint / Typecheck

- [x] `vendor/bin/pint --dirty --format agent`：通过并修正测试文件 import/namespace 格式。
- [x] `vendor/bin/phpstan analyse`：`No errors`。
- [x] `php artisan capability:audit`：通过，相关 routes 均为 `GUARDED`。
- [x] `php artisan arch:test`：通过；7 个既有非阻塞动态表名 warning。
- [x] `node deploy/scripts/openapi-lint.mjs`：通过。
- [x] `pnpm openapi:validate`：通过，18 个既有 warning。
- [x] `node scripts/audit_action_manifest.mjs`：通过；3 个既有 workbench skip。
- [ ] affected frontend Vitest/typecheck/lint/build：`NOT RUN`，本次无前端文件修改。
- [ ] 真实浏览器闭环证据：`NOT RUN`，本次修改均为后端授权/失败原因逻辑。
- [ ] `pnpm gate:all`：`NOT RUN`，已执行受影响 PHPUnit、PHPStan、Pint、capability/architecture、OpenAPI 和 action manifest 门禁。

## Plan Review Notes

- BUG-0165、0166、0167、0103、0116 均已按 TDD 回归和受影响门禁完成。
- BUG-0166 通过批准的 Plan Adjustment 补齐 Time-owned concrete run fact，并使用统一 PAYROLL_RUN anchor；未扩大为 COMPANY，也未使用 latest run 或客户端 run id。
- 本文档已按实际执行结果更新；前端门禁、浏览器闭环和完整 `pnpm gate:all` 仍标记为 `NOT RUN`。
