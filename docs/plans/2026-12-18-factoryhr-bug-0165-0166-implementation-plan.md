# FactoryHR BUG-0165/0166 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Status:** `PLAN — WAITING FOR APPROVAL`
>
> **Execution rule:** This document is the implementation boundary. Do not modify business code until the plan is approved. The current task only revises this plan; no coding, migration, test, build, deployment, or real browser acceptance is part of this task.

**Goal:** 修复 BUG-0165 离职清单入口与 fail-closed effect，修复 BUG-0166 具体 PAYROLL_RUN 对象级加班结算授权，并完成契约、页面和真实验收闭环规划。

**Architecture:** Lifecycle 负责 OFFBOARD Case、Intent、Task 和 effect；Time 负责加班事实与 settlement；Payroll 通过窄 Contract 提供 concrete run 事实；IAM 通过统一 `CapabilityAuthorizer` 校验 `AnchorRef(PAYROLL_RUN, runId)`。OpenAPI、路由、动作、能力和生成物一起同步，禁止跨模块直接写表或引入第二套授权器。

**Tech Stack:** Laravel/PHP、MySQL/Redis、Vue 3、TypeScript、Element Plus、OpenAPI 3.1、PHPUnit、PHPStan/Pint、pnpm、Playwright MCP。

## Global Constraints

- 只修改本计划文件；获批前不改业务代码、迁移、生成物、证据或部署文件。
- BUG-0166 固定采用 `PAYROLL_RUN`；不得用 COMPANY 扩大 critical settle 执行范围。
- 遵守 one writer、forward-only migration、OpenAPI 3.1 真源、无授权旁路和 V2.6/V2.7 UI/IAM 规则。
- 未执行的测试、构建、门禁和真实浏览器验收必须写 `NOT RUN` 或 `BLOCKED`，不能由 focused test 或旧证据代替。

**Date:** 2026-12-18（Asia/Singapore）

---

# 1. Goal

## 1.1 本次修改目标

1. 修复 **BUG-0165**：离职 Case 创建事务物化由 Lifecycle owning module 管理的 `lifecycle_tasks`；required 任务未完成或豁免原因无效时，离职 effect fail closed，并保持员工、任职、assignment、session、`auth_version`、delegation 和 effect commit 不变。
2. 修复 **BUG-0166**：保留 `time.overtime.settle` 的 `PAYROLL_RUN` 对象级授权，让结算 API 使用具体薪资批次的 `AnchorRef` 做服务端授权，并让加班记录、员工行范围、批次归属、页面动作和 endpoint matrix 使用同一语义。
3. 把离职回归从“审批前直接插入 `LifecycleTask`”改为真实创建 API → 清单读取/更新 → 审批 effect 的闭环。
4. 在 Movement detail 页面展示和处理服务端离职清单，遵守 V2.6 的状态、表单、导航和权限投影约束。
5. 保持 Lifecycle、Time、Payroll、IAM 的 owning module、单写者、OpenAPI 真源、CapabilityAuthorizer 和生成物同步。

## 1.2 已锁定的设计决策

- **BUG-0166 固定采用 `PAYROLL_RUN`。** `PAYROLL_SPECIALIST` 继续使用现有的 `time.overtime.settle@PAYROLL_RUN` grant；本计划不把该 critical 能力改成 COMPANY，也不把 PAYROLL_RUN 展开成全部 employment。
- 结算授权必须使用 `CapabilityAuthorizer::allows(...)` 或项目中同等的统一授权入口，目标为 `AnchorRef(AnchorType::PAYROLL_RUN, concreteRunId)`。Controller 不再以 `time.overtime.manage` 的员工范围替代批次对象授权。
- COMPANY 不是本次实现路径。未来需要公司级加班结算时，另立需求、ADR、角色范围和负向证据；本计划不修改该角色范围。
- 加班记录与具体 Payroll run 的权威关联必须在授权检查之前存在。执行前置核对只接受现有 owning-domain 事实或已批准的窄 Contract/forward-only schema 方案；不得用最新批次、同期间猜测、`latestRunId()`、员工范围展开或客户端字段替代关联。无法建立权威关联时，执行在 BUG-0166 代码修改前停止，写入 Plan Adjustment 并更新本计划/需求记录；不得改用 COMPANY 继续执行。
- 离职清单由 Lifecycle code-owned catalog 定义。当前仓库只有 onboarding template 和 onboarding 默认项，没有权威 offboarding template table；本计划不复用 onboarding 五项，也不新增可配置模板表来掩盖需求缺口。
- OFFBOARD catalog 的最终 tuple 必须来自已批准的需求/方案或审计固定验收清单。审计固定清单已经确认 `ACCOUNT_PROVISION`、`CONTRACT_SIGNATURE` 等 task code 的验收场景；title、required、assignee_role、due-date source 必须按批准 tuple 落盘，开发者不得临时发明或从 onboarding 标题推导。没有批准 tuple 时，Step 1 进入 Plan Adjustment 阻断，不能开始业务代码修改。

## 1.3 不包含内容

- 不改变离职 termination、assignment 关闭、session 撤销、leave balance capture、export cancellation 或 effect 状态机的既有算法；只补清单前置控制和真实入口。
- 不改变 `OvertimeSettlementService` 已有的单次结算、PAY/TIMEOFF 互斥、冻结期间检查、幂等和调休台账业务规则。
- 不新增第二套授权器、第二套页面权限目录、隐藏管理员路径或客户端可信能力标记。
- 不直接编辑任何 `*.generated.php`、`frontend/src/generated/*` 或其他生成文件；先改真源，再运行现有生成器并检查差异。
- 不修改当前用户已有的审计报告、测试证据目录、部署证据或其他未提交文件。
- 不把 focused PHPUnit、mock UI、旧部署证据或静态 catalog 检查记录成真实浏览器闭环 PASS。

## 1.4 成功标准

- 创建离职 Case 后，同一事务内立即存在完整 OFFBOARD catalog 对应的 `lifecycle_tasks`；每一项的 `task_code/title/required/assignee_role/due_date` 与批准 catalog 一致，初始 `status=PENDING`，初始 `waiver_reason=null`。
- 离职 Case 创建重放只保留一份 `(case_id, task_code)`；物化失败时 Case、Intent、Task 和创建审计一起回滚。
- 空任务集、缺少 catalog required task、required PENDING、未知状态、WAIVED 空白原因和 WAIVED 缺失原因都不能让离职 effect `APPLIED`；返回 `CHECKLIST_INCOMPLETE` 或等价的 effect failed 结果，且 employment/assignment/session/auth_version/delegation/effect commit 不变。
- 所有 required 任务 DONE，或 WAIVED 且 reason `trim()` 后非空时，离职审批沿用现有成功路径 `APPLIED`；重复审批保持幂等。
- BUG-0165 测试不再直接 `LifecycleTask::create()` 作为生产路径替代；测试通过 POST、GET/PATCH 和审批 API 完成闭环。
- BUG-0166 的真实 PAYROLL_SPECIALIST 对其被授权的 concrete Payroll run 可结算；不同 run、无 run 关联、无 grant、非成员和越界对象被拒绝；结算仍只产生一条 settlement，并保持 PAY/TIMEOFF 互斥和重放语义。
- `/v1/me/permissions`、CapabilityCatalog、RoleTemplateCatalog、endpoint matrix、页面 action、OpenAPI 和生成物不再把本 API 的运行时范围描述成 COMPANY。
- Movement detail 能显示离职清单，清单状态与申请状态/生效状态分开显示；完成/豁免动作经过现有能力和页面动作保护，并显示服务端错误与 request id。
- 受影响的 Test、Build、Lint、Typecheck、OpenAPI、Capability、Architecture 和真实 Playwright MCP 验收结果逐项记录；未执行项记录为 `NOT RUN` 或 `BLOCKED`。

---

# 2. Evidence and Current Understanding

## 2.1 需求、方案和执行资料

| 来源 | 已采用的约束 |
|---|---|
| `docs/07-business-rules.md:418-428` | required task 必须 DONE 或 WAIVED+非空 reason；否则 `CHECKLIST_INCOMPLETE`；termination、assignment、session、auth_version、delegation、leave balance、export cancellation 和 effect commit 同一事务；禁止 partial termination。 |
| `docs/FactoryHR_V2.4_需求与技术设计说明书.md:883-945, 1051-1060, 1285-1294, 1507-1515` | Requirement 无待确认冲突；Lifecycle/Time/Payroll/IAM 分工、批次/Case 对象级成员、审批与业务写入分离、M11 加班/调休闭环、真实 MCP 验收和未执行项边界。 |
| `docs/HRMS_V1.0_解决方案_第一性原理重构.md:1121-1124, 1146-1171` | 能力由动作、锚点、字段档位和风险组成；跨模块通过 Contract；一个业务概念一个 owning writer；授权和架构门禁不能绕过。 |
| `docs/HRMS_V1.0_实施计划_30周路线图.md:179-184, 218-233` | 离职清单位于核心人事主链，时间/薪酬闭环需要审批、账本、批次和权限负测。 |
| `docs/execution/2026-12-16-bug-fixes-round/01-范围与执行记录.md:57-63` | 真实栈、MySQL/Redis、全角色/全路由浏览器矩阵必须如实区分 PASS、NOT RUN 和 BLOCKED；旧证据不能冒充最新部署。 |
| `docs/testing/后台管理系统全量测试与缺陷审计报告.md:9307-9311` | BUG-0165 的复现、审计建议和验收：请求清单未生成任务、空任务集放行、状态未改变也必须保持员工未终止；禁止测试直接插表。 |
| `docs/adr/0041-v26-design-system-and-employee-navigation.md`、`docs/05-ui-guidelines.md`、`docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md` | Movement detail 属于 V2.6 员工导航约束；导航组不决定授权；筛选/表单/浮层使用共享契约；申请状态与生效状态分开；真实后端验收不能由 mock UI 替代。 |

## 2.2 BUG-0165 现状

- `POST /v1/lifecycle/offboardings` 在 `backend/routes/api.php:1098-1100`，由 `lifecycle.offboard.manage` 保护。
- `LifecycleController::offboarding()` 在 `backend/app/Modules/Lifecycle/Http/Controllers/LifecycleController.php:166-187` 校验请求后把 payload 交给 `LifecycleService::createCase()`。
- `LifecycleService::createCase()` 在 `backend/app/Modules/Lifecycle/Services/LifecycleService.php:86-167` 在一个事务内创建 Case 和 `LifecycleIntent`，但 checklist 只进入 `intent_json`，没有生成 `LifecycleTask`。
- `LifecycleEffectSupport::createOnboardingChecklist()` 在 `backend/app/Modules/Lifecycle/Services/LifecycleEffectSupport.php:214-247` 只读取 onboarding template/默认项；当前没有 offboarding catalog producer 或 offboarding template table。
- `OffboardEffectHandler` 在 `backend/app/Modules/Lifecycle/EffectHandlers/OffboardEffectHandler.php:41-72` 从 case snapshot 调用 `ChecklistPolicy::assertResolved()`；空数组现在自然通过。
- `ChecklistPolicy` 当前只对传入 task 逐项判定，其他调用方只有 unit test；空集保护应固定在 OFFBOARD handler，避免改变其他生命周期语义。
- `ChecklistService::update()` 只能更新已有任务；`LifecycleProjectionService` 和现有清单 API 已能读取/更新真实任务。
- `backend/tests/Feature/Lifecycle/OffboardingOffboardTest.php` 与 `backend/tests/Integration/LifecycleToIamTest.php` 在 Case 创建后直接插入 `LifecycleTask`，掩盖生产入口缺口。
- 现有 onboarding 默认项是 `ACCOUNT_PROVISION`、`CONTRACT_SIGNATURE`、`EQUIPMENT`、`PAYROLL_ENROLLMENT`、`PROBATION_END_DATE`；这些值的入职 title/required/assignee 不能直接成为 OFFBOARD catalog。

## 2.3 BUG-0166 现状

- `POST /v1/overtime/records/{recordId}/settlements` 在 `backend/routes/api.php:910-915` 只有 `capability:time.overtime.settle`，运行时默认 feature gate 走 SELF；endpoint matrix 在 `backend/tests/Authorization/endpoint_matrix.php:1596-1601` 仍标为 COMPANY。
- `OvertimeController::settle()` 在 `backend/app/Modules/Time/Http/Controllers/OvertimeController.php:121-186` 当前用 `time.overtime.manage` 对 `OvertimeRecord.employment_id` 做员工范围校验；这会把合法 PAYROLL_RUN grant 变成 404。
- `PAYROLL_SPECIALIST` 在 `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php:374` 已有 `time.overtime.settle@PAYROLL_RUN`，没有 `time.overtime.manage`。
- `CapabilityCatalog.php:179` 的 settle 能力支持 PAYROLL_RUN 和 COMPANY，风险为 critical；`TimeActorBridge` 不把 PAYROLL_RUN 自动展开成员工范围。
- `OvertimeRecord` 没有 `payroll_run_id`；`overtime_settlements.payroll_run_id` 可空但当前 service 不写入。`payroll_run_employees` 记录的是批次员工行，不是现有的加班记录关联。
- `AssignedRunAuthority` 的 bare declaration 只能让 feature gate 通过，不能覆盖 concrete run；最终检查必须带具体 `AnchorRef`。
- `PayrollRunDirectory::latestRunId()` 只用于组合/demo seed，不能作为 settlement 的归属规则。
- `CapabilityCatalog.php`、`RoleTemplateCatalog.php`、`PageActionCatalog.php` 是代码真源；`pageActions.generated.php`、`registeredResources.generated.php`、`uiBusinessPermissions.generated.php` 等是生成物，不能手改。

## 2.4 需求覆盖矩阵

| 需求/验收点 | 计划步骤 | 覆盖方式 | 当前缺口处理 |
|---|---|---|---|
| 离职创建立即有完整 required checklist | Step 1–2 | Lifecycle code-owned OFFBOARD catalog + Case 事务内 materializer + DB/API 断言 | 现有 offboarding tuple 未在代码中定义，先执行明确的 catalog Plan Adjustment。 |
| required 未解决时 fail closed、无 partial termination | Step 3–4 | handler 空集/缺项保护、`CHECKLIST_INCOMPLETE`、事务前后 employment/assignment/session/auth_version/delegation 快照 | 用真实 Case API，不再直接插表。 |
| DONE 或 WAIVED+reason 才能 APPLIED | Step 3–4、7 | API PATCH 更新后批准，覆盖空 reason/trim reason/重复审批 | 复用现有 `ChecklistPolicy` 非空项逻辑。 |
| M07 离转调闭环和 Movement detail 可见 | Step 5、7 | `/hr/movements/{caseId}` 清单显示与动作权限，真实浏览器证据 | 仅改 Lifecycle detail 需要的 UI；共享 primitive 不扩展范围。 |
| M11 加班确认、PAY/TIMEOFF 互斥、单次结算 | Step 6、7 | 现有 settlement service 回归 + concrete run 授权正负测 | 不修改既有结算算法。 |
| PAYROLL_RUN 对象级授权、批次成员隔离 | Step 0、6 | record→run 权威关联、`AnchorRef(PAYROLL_RUN, concreteRunId)`、AssignedRunAuthority 负测 | 无权威关联时停止并做 Plan Adjustment，不扩大到 COMPANY。 |
| 页面/动作/API/权限一致 | Step 5–7 | Capability/role/action/endpoint matrix/OpenAPI/生成器和 `/v1/me/permissions` 检查 | 生成文件由现有 generator 更新。 |
| 需求要求的真实人工验收 | Step 7 | Playwright MCP 真实登录、真实 API/DB/页面闭环 | 未部署或数据不足的项写 `NOT RUN`/`BLOCKED`。 |

---

# 3. Implementation Steps

## Step 0：锁定 PAYROLL_RUN 并完成关联前置核对

### Target

- 不修改业务代码。
- 将 BUG-0166 的能力、对象、API 和页面语义固定为 `PAYROLL_RUN`。
- 在任何 BUG-0166 代码改动前，确认加班记录到 concrete Payroll run 的权威事实来源。

### Change

1. 将本计划/执行记录写明：`time.overtime.settle` 使用 `PAYROLL_RUN`；COMPANY 不属于本次实现。
2. 沿确认加班 → `OvertimeRecord` → settlement API 的生产链路核对关联产生时点、owner、持久化字段和幂等边界。
3. 接受的实现依据只有：
   - 已存在且由 Time/Payroll owning module 维护的 concrete run 关联；或
   - 经过 Plan Adjustment 记录的窄 Contract 与 forward-only schema 变更，由 owning module 写入并能在 settlement 授权前读取。
4. 关联至少验证 tenant、employment、earning period、run 状态和 correction 语义；授权不能依赖最新 run、期间模糊匹配、客户端传入的未经授权 run id 或员工范围展开。
5. 无法证明权威关联时，停止 Step 6 的代码修改，记录阻断事实、需要补充的业务规则、受影响文件和新的验证用例，再更新本计划；不得选择 COMPANY 继续实现。

### Verification

- [ ] 计划执行记录包含 `PAYROLL_RUN` 决策。
- [ ] 关联来源、owner、写入时点、读取 Contract 和数据一致性断言已写入 Plan Adjustment 或现有设计记录。
- [ ] 关联缺失时的停止条件已演练为 `BLOCKED`，没有修改业务代码或扩大权限。

## Step 1：建立服务端拥有的 OFFBOARD checklist catalog

### Target

- `backend/app/Modules/Lifecycle/Services/LifecycleEffectSupport.php` 或 Lifecycle 模块内专责 catalog 文件。
- `backend/app/Modules/Lifecycle/Models/LifecycleTask.php` 只补充所需类型/注释，不改变表 owner。

### Change

1. 在 Lifecycle owning module 内增加独立 OFFBOARD catalog；onboarding template/default catalog 保持原语义和数量不变。
2. 在编码前将批准 tuple 固定为以下字段：`task_code`、`title`、`required`、`assignee_role`、`due_date_source`。来源优先级为已批准需求/方案，其次为审计固定验收清单；不得从 onboarding title 或测试临时值推导。
3. 审计已固定的 `ACCOUNT_PROVISION`、`CONTRACT_SIGNATURE` 场景必须在 tuple 评审中逐项处置；新增或重命名必须在 Plan Adjustment 中说明来源和验收影响。
4. OFFBOARD due date source 固定为请求中的 `last_working_date`，不接受客户端为单项任务覆盖日期；初始 status 固定 `PENDING`，初始 waiver reason 固定 `null`。
5. catalog 采用 code-owned 结构；本计划不新增 onboarding 风格的数据库模板表，不开放管理员在数据库中创造 task code。

### Verification

- [ ] catalog unit test 断言每个 tuple 的 code/title/required/assignee_role/due-date source。
- [ ] onboarding catalog 测试和任务数量保持不变。
- [ ] catalog 缺少批准 tuple 时记录 `BLOCKED`，不进入 Step 2。

## Step 2：在 Lifecycle Case 创建事务内物化离职任务

### Target

- `backend/app/Modules/Lifecycle/Services/LifecycleService.php:86-167`
- `backend/app/Modules/Lifecycle/Services/LifecycleEffectSupport.php`
- `backend/app/Modules/Lifecycle/Http/Controllers/LifecycleController.php:166-187`

### Change

1. `createCase()` 创建 Workflow Case 获得 `case_id` 后，调用 OFFBOARD materializer；Case、Intent、Task、创建审计保持同一 `DB::transaction`。
2. materializer 为完整 OFFBOARD catalog 创建任务，写入 employment id、case id、`last_working_date`、`source_type=CASE`、`source_id=case_id` 和初始 PENDING 状态。
3. 使用现有 `(case_id, task_code)` 唯一键和 `firstOrCreate`/等价幂等逻辑；重放不会改变已完成/已豁免任务。
4. POST 请求中的 `checklist` 不得成为初始持久化真值。请求只保留受控的 task code 选择/兼容输入；`status`、`waiver_reason` 不写入初始任务，首个真实状态变化必须通过现有 PATCH 任务命令完成。
5. materializer 失败回滚 Case、Intent、Task 和对应审计；不能跨模块直接写 People、Time 或 Payroll 表。

### Verification

- [ ] `POST /v1/lifecycle/offboardings` 201 后立即可通过 Case detail/checklist projection 读取完整任务。
- [ ] 重放只保留一份 `(case_id, task_code)`，并保留已有任务状态。
- [ ] 事务注入失败时 Case、Intent、Task 和创建审计均不存在。
- [ ] POST 传入 DONE/WAIVED 或 waiver reason 不会创建已完成/已豁免任务。

## Step 3：离职清单 fail closed

### Target

- `backend/app/Modules/Lifecycle/EffectHandlers/OffboardEffectHandler.php:41-72`
- `backend/app/Modules/Lifecycle/Domain/ChecklistPolicy.php` 只在调用契约确实需要变化时调整；默认不改变其他生命周期调用方。

### Change

1. 在 OFFBOARD handler 读取 snapshot 后，先检查 snapshot 非空并包含批准 catalog 的全部 required task；空集、缺项、required/代码不一致统一抛出 `CHECKLIST_INCOMPLETE`。
2. 对完整 snapshot 调用现有 `ChecklistPolicy::assertResolved()`，保留 DONE 与 WAIVED+trim 后非空 reason 规则。
3. fail-closed 检查必须发生在读取 leave balance、冻结 employment/assignment、撤销 session/delegation、更新 auth_version 和写 EFFECTIVE intent 之前，并继续处于现有 effect transaction 内。
4. 不把空集保护改成全局 policy 规则，避免改变 onboarding 或其他调用方语义。

### Verification

- [ ] 空任务集阻止 effect。
- [ ] 缺 required task、PENDING、未知 status、WAIVED 空白 reason、WAIVED 缺 reason 都返回 `CHECKLIST_INCOMPLETE` 或等价 effect failed。
- [ ] 失败前后 employment、assignment、session、auth_version、delegation、leave balance capture 和 effect commit 快照完全一致。
- [ ] 全部 required DONE 或 WAIVED+非空 reason 后 effect 按现有路径 APPLIED。

## Step 4：把 BUG-0165 测试改为真实 API 闭环

### Target

- `backend/tests/Feature/Lifecycle/OffboardingChecklistTest.php`
- `backend/tests/Feature/Lifecycle/OffboardingOffboardTest.php`
- `backend/tests/Integration/LifecycleToIamTest.php`
- 必要的 Lifecycle projection/API 测试文件

### Change

1. 删除 Case 创建后直接 `LifecycleTask::query()->create()` 的生产路径替代；测试只能通过 POST 创建 Case，读取任务，再调用真实 PATCH。
2. 覆盖以下用例：
   - 创建后完整 catalog 立即存在；
   - required PENDING 阻止审批；
   - DONE 后可推进；
   - WAIVED 空字符串、空白字符串和缺失 reason 均阻止；
   - WAIVED+非空 trim reason 可推进；
   - POST 伪造初始 status 不改变 PENDING；
   - 创建重放不重复任务；
   - effect 失败不改变 employment/assignment/session/auth_version/delegation；
   - 成功审批和重复审批保持既有幂等。
3. 任务 code/title/required/assignee/due date 断言从 OFFBOARD catalog 读取，避免测试重新发明第二套清单。

### Verification

- [ ] 受影响 Lifecycle feature/integration PHPUnit 通过。
- [ ] 测试源码不含离职 Case 后直接 `LifecycleTask::create()`/`query()->create()` 路径。
- [ ] 失败和成功路径均有 API response、DB 状态和 owning-domain 下游断言。

## Step 5：同步 BUG-0165 API 契约和 Movement detail

### Target

- `backend/app/Modules/Lifecycle/Http/Controllers/LifecycleController.php`
- `docs/openapi/openapi.yaml`
- `frontend/src/modules/people/lifecycle/api.ts`
- `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue`
- `frontend/tests/unit/movementDetail.spec.ts`
- 由 OpenAPI/权限生成器产生的 `frontend/src/generated/*` 和 IAM generated files

### Change

1. OpenAPI 和 Controller 同步描述：创建请求不能把 `status`/`waiver_reason` 当作初始任务状态；PATCH 任务仍是完成/豁免的唯一状态写入口。生成 API 类型通过现有生成器更新。
2. Movement detail 按 case kind 显示“离职清单”或“入职清单”，不能用入职标题覆盖离职语义；清单数据来自 Case detail/真实 projection。
3. 页面同时显示申请状态和生效状态，失败时显示 `CHECKLIST_INCOMPLETE`/request id/原数据未改变，并只在服务端返回 allowed action 且当前页面动作授权存在时显示 PATCH/审批动作。
4. UI 继续使用现有 Element Plus 和 lifecycle 页面结构；不改共享 primitive、不新增菜单组授权、不把菜单组当数据范围。页面行为遵守 `docs/05-ui-guidelines.md` 的状态文字、键盘焦点、加载/空/错误/403/404 和 V2.6 `MovementDetail` 导航约束。
5. 生成文件由现有生成命令产生；禁止直接编辑 generated output。

### Verification

- [ ] Movement detail unit tests 覆盖 OFFBOARD 文案、PENDING/DONE/WAIVED、空 reason、权限隐藏、PATCH 失败保留输入和 request id。
- [ ] OpenAPI validate/check、action manifest、UI permission 和 generated artifact 检查通过。
- [ ] 前端 typecheck、lint、unit 和 build 通过。

## Step 6：实现 BUG-0166 的 PAYROLL_RUN 对象级授权

### Target

- `backend/routes/api.php:910-915`
- `backend/app/Modules/Time/Http/Controllers/OvertimeController.php:121-186`
- Step 0 确定的 Time/Payroll Contract、owner service、model 和 forward-only migration
- `backend/tests/Feature/Time/OvertimeSettlementTest.php`
- `backend/tests/Feature/IAM/AssignedRunAuthorityTest.php`
- `backend/tests/Authorization/endpoint_matrix.php:1596-1601`
- `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php` 和 `RoleTemplateCatalog.php` 作为只读真源核对；保留 `PAYROLL_RUN/COMPANY` 能力定义及现有 PAYROLL_SPECIALIST `@PAYROLL_RUN` grant
- `backend/app/Modules/IAM/Authorization/PageActionCatalog.php` 只读核对 action 来源；无对应真源 action 时不新增伪 action
- `backend/app/Modules/Time/Http/Controllers/OvertimeController.php` 内 `CommandDefinition::anchor` 从 COMPANY 改为 PAYROLL_RUN

### Change

1. 路由和 endpoint matrix 的运行时资源语义统一为 PAYROLL_RUN；route feature gate 不得写 COMPANY。具体对象授权在 Controller 拿到 concrete run 后完成。
2. 从 Step 0 确定的 owning Contract/关联字段解析 `OvertimeRecord` 对应的 concrete run；解析不到、记录与 run 不一致、run 已取消/不适用或跨 tenant 时拒绝。
3. 用统一 `CapabilityAuthorizer` 检查当前 principal 的 `time.overtime.settle` 与 `AnchorRef(AnchorType::PAYROLL_RUN, concreteRunId)`；不再用 `time.overtime.manage` 或 TimeActorBridge 的员工范围展开替代这次检查。
4. 结算写入保留 concrete `payroll_run_id` 来源和幂等边界；关联由 Time owning writer 写入，Payroll 只通过窄 Contract 提供批次事实，禁止 Time 直接查询或写 Payroll 表。
5. `OvertimeController::CommandDefinition` 的 `anchor` 从当前 COMPANY 改为 PAYROLL_RUN，并让实际 object check 使用 concrete run；CapabilityCatalog 保留现有 PAYROLL_RUN/COMPANY 能力声明，COMPANY 仅作为未来单独产品能力，不由本次 endpoint 获得。RoleTemplateCatalog 保留现有 PAYROLL_SPECIALIST `@PAYROLL_RUN` grant。页面 action、registered resources、UI permission 和 OpenAPI 扩展通过 generator 同步，禁止手改生成文件。
6. 不修改 `OvertimeSettlementService` 的 PAY/TIMEOFF 互斥、单次唯一约束、冻结期间、重放和调休 ledger 算法；只接入 concrete run 归属和授权需要的字段/Contract。

### Verification

- [ ] 真实 PAYROLL_SPECIALIST、拥有 concrete run member authority 的 session 可结算该 run 中的 overtime record。
- [ ] 同一角色访问另一 run、非成员 run、缺少 record→run 关联、跨 tenant 或无效 run 时被拒绝，且不写 settlement。
- [ ] 只有 `time.overtime.settle@PAYROLL_RUN` 的角色不再因 `time.overtime.manage` 缺失而 404；无 settle grant 的角色仍被拒绝。
- [ ] 同一 record 的 PAY/TIMEOFF 互斥、同方法幂等和 settlement 行唯一约束保持通过。
- [ ] `AssignedRunAuthorityTest` 证明 bare declaration 不能绕过 concrete run check。
- [ ] endpoint matrix、Capability audit、`/v1/me/permissions` 和 generated action/resource projection 都显示 PAYROLL_RUN 语义，不出现本 API 的 COMPANY 执行路径。

## Step 7：执行分层验证和真实 MCP 验收

### Target

- 后端 focused/full gates、前端 gates、OpenAPI/IAM/Architecture gates。
- 真实部署后的 Playwright MCP 人工闭环和证据台账。

### Change

1. 按第 5 节命令顺序运行测试和门禁；每个结果写入 Execution Log。
2. 真实浏览器验收使用真实 HTTP、真实登录会话和已部署的当前提交；mock UI、旧镜像和隔离 fixture 不作为真实 PASS。
3. BUG-0165 MCP 闭环：
   - 使用 HR/admin 管理账号登录；
   - 创建一个 synthetic OFFBOARD Case；
   - 打开 `/hr/movements/{caseId}`，确认清单立即出现、required/状态/离职文案正确；
   - 保持 required PENDING，进入审批并记录 409/FAILED、`CHECKLIST_INCOMPLETE`、员工 ACTIVE、assignment 未关闭、session 未吊销、`auth_version` 未增加；
   - 通过页面/API PATCH 完成或填写非空豁免原因，刷新页面，再次审批；
   - 通过 UI/API/DB 同时确认 APPLIED、termination、assignment end、session revoke、auth_version、delegation 和 effect evidence；
   - 重复刷新/重复审批确认幂等。
4. BUG-0166 MCP 闭环：
   - 使用真实 `demo.payroll` PAYROLL_SPECIALIST session；
   - 使用已有 concrete Payroll run member 和该 run 的 synthetic overtime record；
   - 从加班管理页面执行 PAY/TIMEOFF settlement，确认页面动作、API response、settlement row 和 `payroll_run_id` 一致；
   - 使用无 settle grant、另一 run member、非成员和 record 无关联的负向 session/对象验证拒绝且无写入；
   - 对照 `/v1/me/permissions`、页面 action 和 API response 验证同一对象范围。
5. 每个真实步骤保存 request id、页面路径、角色、对象 id、DB 结果和截图/网络证据；环境、部署、数据或 provider 缺失时写 `NOT RUN`/`BLOCKED`。

### Verification

- [ ] Test、Build、Lint、Typecheck、OpenAPI、Capability、Architecture 结果逐项记录。
- [ ] BUG-0165 正向/负向真实闭环证据完成。
- [ ] BUG-0166 正向/负向真实闭环证据完成。
- [ ] 未执行的完整矩阵不被 focused gate 替代或改写成 PASS。

---

# 4. Changed Files Tracking

本表是执行前白名单。每次实际修改文件前更新 Action 和原因；生成文件只记录生成命令和差异，不手工编辑。当前计划修订阶段只修改本计划文件。

## 4.1 确定的 BUG-0165 文件

| 文件 | Action | 原因 |
|---|---|---|
| `backend/app/Modules/Lifecycle/Services/LifecycleEffectSupport.php` | Modify | OFFBOARD catalog、materializer、catalog snapshot/审计。 |
| `backend/app/Modules/Lifecycle/Services/LifecycleService.php` | Modify | Case 创建事务调用 OFFBOARD materializer。 |
| `backend/app/Modules/Lifecycle/Http/Controllers/LifecycleController.php` | Modify | 收窄创建请求，禁止客户端状态成为初始真值。 |
| `backend/app/Modules/Lifecycle/EffectHandlers/OffboardEffectHandler.php` | Modify | 空集/缺 required fail closed，保持 effect transaction。 |
| `backend/tests/Feature/Lifecycle/OffboardingChecklistTest.php` | Modify | 从真实创建 API 验证任务物化和更新。 |
| `backend/tests/Feature/Lifecycle/OffboardingOffboardTest.php` | Modify | 真实审批成功/失败/幂等闭环。 |
| `backend/tests/Integration/LifecycleToIamTest.php` | Modify | 真实 Lifecycle→IAM session/auth_version 闭环。 |
| `docs/openapi/openapi.yaml` | Modify | 创建请求和任务状态写入口契约。 |
| `frontend/src/modules/people/lifecycle/api.ts` | Modify | OFFBOARD 清单类型/投影解析和 API 输入契约。 |
| `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue` | Modify | 离职清单文案、状态和动作投影。 |
| `frontend/tests/unit/movementDetail.spec.ts` | Modify | Movement detail 清单正负向测试。 |

## 4.2 确定的 BUG-0166 文件

| 文件 | Action | 原因 |
|---|---|---|
| `backend/routes/api.php` | Modify | 结算 route 的声明与 PAYROLL_RUN 运行时语义同步。 |
| `backend/app/Modules/Time/Http/Controllers/OvertimeController.php` | Modify | 解析 concrete run 并调用统一 object-level authorizer。 |
| `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php` | Inspect only | 保留既有 PAYROLL_RUN/COMPANY 能力声明；确认本 API 的 concrete object check 不由 COMPANY grant 旁路。 |
| `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php` | Inspect only | 保留现有 PAYROLL_SPECIALIST `time.overtime.settle@PAYROLL_RUN` grant，不改为 COMPANY。 |
| `backend/app/Modules/IAM/Authorization/PageActionCatalog.php` | Inspect only | 核对 action 真源；没有对应 action 时不创建伪 action。 |
| `backend/tests/Authorization/endpoint_matrix.php` | Modify | 将结算 endpoint anchor 从 COMPANY 改为 PAYROLL_RUN，并保留 critical negative matrix。 |
| `backend/tests/Feature/Time/OvertimeSettlementTest.php` | Modify | concrete run 正向、越界、无关联和幂等回归。 |
| `backend/tests/Feature/IAM/AssignedRunAuthorityTest.php` | Modify | bare declaration 与 concrete run authority 隔离回归。 |

## 4.3 Step 0 通过后才能加入的文件

以下文件不是当前计划修订阶段的修改对象。只有 Step 0 记录了 owner、字段/Contract、写入时点和迁移验证后，才把具体文件名和 Action 加入本表：

| 文件类别 | 加入条件和边界 |
|---|---|
| Time owning model/service | 关联由 Time 写入时才修改；不把 Payroll model 引入 Time。 |
| Payroll Contract/adapter | 只提供读取 concrete run/member 的窄 Contract；不允许 Time 直接查 Payroll 表。 |
| 新 anonymous forward-only migration | 只有现有 schema 无法承载权威关联且 Plan Adjustment 批准后新增；执行时记录真实生成文件名、up/down 验证和回滚证据。 |
| `OvertimeSettlementService.php` | 只有 settlement 写入需要保留已确定的 concrete run 来源时修改；不重写结算算法。 |
| `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php` | 当前只读核对；不得把 PAYROLL_SPECIALIST grant 改成 COMPANY。 |

## 4.4 生成文件

- `docs/generated/page-actions.json`
- `docs/generated/registered-resources.json`
- `docs/implementation/v27/resource-contract.json`
- `docs/implementation/v27/action-disposition.csv`
- `frontend/src/generated/api.ts`
- `frontend/src/generated/pageActions.ts`
- `backend/app/Modules/IAM/Authorization/pageActions.generated.php`
- `backend/app/Modules/IAM/Authorization/registeredResources.generated.php`
- `backend/app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php`

以上文件只能由仓库现有 OpenAPI/IAM/action generator 更新。执行记录必须写生成命令、source hash、差异文件和检查结果；不得手工编辑 generated output。

---

# 5. Verification Checklist

## 5.1 先决条件和证据纪律

- [ ] 本计划获批准后才开始业务代码修改。
- [ ] Step 0 的 PAYROLL_RUN 决策、concrete run 关联来源和 owner 已记录。
- [ ] OFFBOARD catalog 的批准 tuple 已记录；没有 tuple 时执行状态为 `BLOCKED`。
- [ ] 当前部署 commit、数据库/Redis/worker 状态和真实账号已记录。
- [ ] 不覆盖工作区已有审计报告、evidence、deployment evidence 或其他用户未提交文件。

## 5.2 BUG-0165 API/DB

- [ ] 创建 Case 后立即读取完整 OFFBOARD task set。
- [ ] POST payload 不能把 status/waiver_reason 写成初始状态。
- [ ] PENDING/无效 WAIVED 阻止 effect，response reason 可诊断。
- [ ] 失败路径 employment、assignment、session、auth_version、delegation 和 effect evidence 无变化。
- [ ] DONE/WAIVED+reason 成功 APPLIED，重复审批幂等。
- [ ] 创建重放不重复 task，物化异常全事务回滚。
- [ ] 测试不直接插入 LifecycleTask 绕过生产 API。

## 5.3 BUG-0166 API/权限/数据

- [ ] PAYROLL_SPECIALIST 的 concrete PAYROLL_RUN positive settlement 通过。
- [ ] cross-run、non-member、no-grant、missing-association、cross-tenant negative settlement 被拒绝且零写入。
- [ ] `CapabilityAuthorizer` 接收 concrete `AnchorRef(PAYROLL_RUN, runId)`；没有员工范围自动展开。
- [ ] PAY/TIMEOFF 互斥、一次性唯一约束和重放行为未改变。
- [ ] settlement row 的 payroll run 来源和 record 关联可追溯。
- [ ] endpoint matrix 与 `OvertimeController::CommandDefinition` 使用 PAYROLL_RUN；CapabilityCatalog 保留既有 PAYROLL_RUN/COMPANY 声明，role grant、page action、OpenAPI 和 `/v1/me/permissions` 不提供本 API 的 COMPANY 执行旁路。

## 5.4 Architecture and capability

- [ ] `php artisan capability:audit` 通过。
- [ ] `php artisan arch:test` 通过，无跨模块 Model/DB 违规。
- [ ] Time→Payroll 只通过 Contract/DTO；Lifecycle 不直接写 People/Time/Payroll 表。
- [ ] 没有新增第二个 Authorizer、第二个 page catalog 或客户端权限旁路。
- [ ] `node scripts/audit_action_manifest.mjs` 与 UI permission 检查通过。

## 5.5 Test commands

从仓库根目录进入 `backend` 后使用项目规定的 bundled PHP 路径，并保持所有后端命令在 `backend` 工作目录执行。

```bash
cd backend
.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Lifecycle/OffboardingChecklistTest.php tests/Feature/Lifecycle/OffboardingOffboardTest.php tests/Integration/LifecycleToIamTest.php
.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Time/OvertimeSettlementTest.php tests/Feature/IAM/AssignedRunAuthorityTest.php tests/Feature/Time/TimeOrgUnitScopeTest.php
.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter Lifecycle
.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter OvertimeSettlement
.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter AssignedRunAuthority
.tools/php/php.exe -d memory_limit=1G vendor/bin/pint --test
.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
.tools/php/php.exe artisan capability:audit
.tools/php/php.exe artisan arch:test
cd ..
node scripts/audit_action_manifest.mjs
node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
pnpm openapi:check
pnpm typecheck
pnpm lint
pnpm --dir frontend test:unit -- movementDetail.spec.ts
pnpm --dir frontend build
```

提交前按仓库规则运行 `pnpm gate:all`；任何未运行、失败或环境阻塞项分别记录为 `NOT RUN`、`FAIL` 或 `BLOCKED`，不由其他分项结果推断。

## 5.6 Playwright MCP 真实验收

- [ ] BUG-0165 使用真实管理账号、真实 HTTP、当前部署提交完成创建→Movement detail→清单 PATCH→审批→DB/下游状态闭环。
- [ ] BUG-0165 的 PENDING/无效豁免失败路径证明无 partial termination。
- [ ] BUG-0166 使用真实 `demo.payroll` PAYROLL_SPECIALIST、真实 run member、真实 overtime record 完成 settlement API/UI/DB 闭环。
- [ ] BUG-0166 的不同 run、无权限角色、非成员和缺关联对象负向路径均无 settlement 写入。
- [ ] 页面动作、`/v1/me/permissions`、API 403/404/409 和 DB 结果使用同一 concrete run 证据对账。
- [ ] 真实闭环未执行时明确写 `NOT RUN`/`BLOCKED`，不以 focused test 或旧部署证据替代。

---

# Execution Log

本计划自检阶段只修改本 Implementation Plan，未修改业务代码、生成文件、数据库或证据目录；未运行测试、构建、lint、typecheck、OpenAPI、Capability、Architecture 或 Playwright MCP。

## Plan revision record

- [x] BUG-0166 固定为 PAYROLL_RUN object-level authorization，删除 COMPANY 产品分支和用户待决策步骤。
- [x] 明确 concrete overtime record→Payroll run 关联是授权前置事实；缺失时停止并做 Plan Adjustment，不猜测、不扩大为 COMPANY。
- [x] 明确 OFFBOARD catalog 的 owning module、字段来源、初始状态和没有批准 tuple 时的阻断条件。
- [x] 补充 Case 事务物化、空集/缺项 fail closed、真实 API 测试闭环和 client status 不可信边界。
- [x] 补充 V2.6 UI 指南、ADR-0041、Movement detail 状态/导航/权限约束。
- [x] 补充真实 Playwright MCP 正向/负向验收和 `NOT RUN`/`BLOCKED` 纪律。
- [x] 修正 backend bundled PHP 命令路径，移除 migration placeholder 和生成文件手改边界。

## Execution status

- Status: `NOT STARTED`
- Business code: `NOT RUN`
- Tests/build/gates: `NOT RUN`
- Real browser acceptance: `NOT RUN`
