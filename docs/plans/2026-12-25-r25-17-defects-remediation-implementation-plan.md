# Implementation Plan

> **Feature:** FactoryHR R25 已确认 17 项缺陷的最小根因修复。
>
> **Status:** `IMPLEMENTATION COMPLETE — TARGETED VERIFICATION PASSED`（2026-12-25）。未 commit/push。
>
> **Date:** 2026-12-25（Asia/Singapore）。
>
> **Code baseline:** `main@a485129d`。工作树中已有用户侧审计报告与 R25 evidence 变更，不属于本计划，不得覆盖或清理。
>
> **Verification boundary:** 按用户本轮明确要求，本任务**不要求全量测试**；以定向单元测试/最小回归测试为完成验证即可。全量 PHPUnit、全量 Vitest、Playwright/E2E、真实部署闭环和 `pnpm gate:all` 均不是本任务的完成前置条件。
>
> **Execution rule:** 获批后按 Step 1 → 11 顺序执行；每个 Step 先补失败单元测试/最小回归测试，再做最小实现并运行对应目标验证。若发现影响范围扩大、原 Plan 不准确或需要修改额外文件，必须暂停并更新第 6 节 `Plan Adjustment`，等待确认后继续。

## 1. Goal

### 1.1 修改目标

关闭已确认且当前仍复现的 17 项缺陷：P1 1 项（BUG-0217），P2 9 项（BUG-0216、0218、0219、0222、0029、0171、0172、0192、0197），P3 7 项（BUG-0220、0221、0223、0176、0185、0208、0213）。

核心目标：

1. 修复 IAM 动态锚点跨 capability 污染，确保 `permits/allows/constrain/fields` 与对象动作投影不再越权。
2. 将旧 `POST /v1/employments/{employment_id}/transfer` 确定性退役为 410，保留并继续使用正式 `/v1/lifecycle/transfers`。
3. 补齐 legacy 路由台账缺失项，使 `LegacyRouteInventoryTest` 恢复通过。
4. 补齐岗位/任职的跨域引用校验，阻断新孤儿 ACTIVE 岗位与 MATRIX/其他任职。
5. 明确条款接口不接受工资字段，并防止直接条款追加静默清空已有兼容工资。
6. 使入职/离职清单终态不可被 PATCH 改判或覆盖完成时间。
7. 使 Payroll `allowed_actions` 与真实 `CorrectionService` void guard 一致。
8. 修正 Leave 已用/待占用派生、预览与提交状态守卫一致性、撤销审计双写。
9. 修复请假汇总页签能力名、出差统计重置残留、三个日期控件事件、班次抽屉重复动作、员工详情未分配岗位文案。
10. 验证遵循用户本轮边界：定向单元测试/最小回归测试即可，不要求全量测试或真实部署闭环。

### 1.2 不包含

- 不重新审计或顺带修复 17 项之外的任何缺陷，包括 BUG-0207 的 `releasedMinutes` 响应值、Payroll `reopen`/`assign-member` 其他投影漂移、`PositionRequirementsPanel`/`BenefitsPage` 类似抽屉动作区问题。
- 不新增第二套 transfer 写路径，不恢复跨法人终止/新建 employment 语义。
- 不新增 `time.leave.report.read` 能力，不调整 IAM 角色模板、Seed、能力目录。
- 不新增清单 reopen 命令，不改变前端终态按钮隐藏逻辑。
- 不新增数据库迁移、外键或历史孤儿数据回填；不修改 append-only leave ledger 历史行。
- 不重构 `FormDrawer`/`BusinessForm`/`BusinessDatePicker` 共享组件，不改变其余 54 处 `BusinessDatePicker` 用法。
- 不修改 Payroll 计算公式、工资发布状态机、Workflow 状态机、Leave 冻结/关账规则。
- 不执行部署、共享数据库 DML 清理、commit、push 或生产数据修复。
- 不执行全量测试、全量 `pnpm gate:all`、完整 Playwright/E2E、全量 Feature/Integration/Architecture suite 或真实部署证据；这些不作为本次 Coding 的阻塞条件。

### 1.3 成功标准

1. 17 项缺陷均有对应定向单元测试或最小回归测试，且修复前可复现失败、修复后通过。
2. BUG-0217：Q/R 创建薪资批次、RECRUITER 创建/撤销委托与审批加班、Q/R 结算加班均被路由门禁 403 拒绝且业务表零新增；合法 review/approve/decide/read 不受影响。
3. BUG-0216/0029：旧 transfer 路由可调用并返回 410 `LEGACY_WRITE_RETIRED`、replacement 指向 `/v1/lifecycle/transfers`、零业务写入；OpenAPI 不再声明 2xx；所有 `/v1` 路由 action 可调用性测试通过。
4. BUG-0219：legacy 台账覆盖全部 453 个实际 `/v1` 操作，`LegacyRouteInventoryTest` 全绿。
5. BUG-0218/0192：不存在/无效组织岗位、不存在/跨组织/停用/超期岗位任职均 422 零写入；null 组织/岗位仍保持合法。
6. BUG-0185：direct terms 携带工资字段 422，不新增版本/审计；追加非工资条款不静默清空已有兼容工资。
7. BUG-0197：DONE/WAIVED 清单任务任何新 key PATCH 均 409，`completed_at/waiver_reason/audit` 不变；同 key replay 保持 200。
8. BUG-0176：REGULAR 批次任何状态均不投影 `void-correction`；CORRECTION OPEN pre-publish 才投影；已 VOID/PUBLISHED/PAID/CLOSED 不投影。
9. BUG-0171/0172/0208：撤销后当前/未来 `as_of` 的 `pending=0、used=0`、净余额不变；terminated/archived 预览与提交同码 422；一次撤销恰好一条 `time.leave.request.revoked`。
10. BUG-0220/0221/0222/0223/0213：五个 UI 场景由对应 Vitest 单元测试覆盖；真实页面验证不列为阻塞条件。
11. Step 1–10 所列定向单元测试/最小回归测试通过即可；**不要求全量测试、`pnpm gate:all` 或真实部署闭环证据**。

---

## 2. Current Understanding

### 2.1 当前实现方式

- 后端是模块化单体，采用单一 IAM 授权链、Contracts、CommandRunner/ProjectionResponder、append-only 业务事实和投影读模型。
- 每个 `/v1` 路由由 capability middleware 守卫；OpenAPI 3.1 是契约源，动作清单和前端生成类型由仓库脚本生成。
- Time 使用 append-only `leave_ledger_entries` 作为余额事实，`leave_balances` 是可重建投影；工资/离职/报表消费净额或累计字段。
- Payroll `allowed_actions` 由 `ObjectAllowedActionResolver` 根据对象 state 和 principal 绑定计算，真实写入 guard 在各 owning service。
- 前端为 Vue 3 + TypeScript + Pinia + Element Plus；页面、表格、搜索、表单、抽屉使用共享原语。

### 2.2 涉及模块与关键调用链

| 领域 | 缺陷 | 当前调用/数据流 | 根因 |
| --- | --- | --- | --- |
| IAM / Payroll / Workflow / Time | BUG-0217 | 路由 `capability:*` → `RequireCapability` → `CapabilityAuthorizer::permits/allows/constrain/fields` → `EloquentAuthorityBindingRepository::effectiveBindings` → 静态 `authority_bindings` + `AssignedCaseAuthority::grants` / `AssignedRunAuthority::grants` → `matchingBindingsForIdentity` | 仓库在任意角色存在该 capability 的动态声明时追加当前用户全部动态行；`matchingBindingsForIdentity` 不过滤 capability；`permits` 只看数组非空 |
| People / Lifecycle | BUG-0216 / 0029 | 旧路由 `POST /v1/employments/{employment_id}/transfer` → `EmploymentController@transfer`（不存在）；正式路径 `POST /v1/lifecycle/transfers` → `LifecycleController::transfer` → `LifecycleService` → `LifecycleValidator` → `TransferEffectHandler` | 提交 `64879fe4` 删除法人模型时删除了 controller 方法，但遗留路由、OpenAPI 与动作清单；旧语义与 ADR-0034 单公司模型冲突 |
| Reporting / Contract | BUG-0219 | 实际路由 `GET /v1/reporting/subscription-executions/{executionId}` → `ReportSubscriptionController::execution` → `ReportSubscriptionService::executionContext` | 路由已加入但 `docs/audit/2026-11-25-v11-legacy-routes.md` 未同步，台账 452 行、实际 453 操作 |
| Organization | BUG-0218 | `PositionController::store` → `PositionService::open` → `Position::create` | 控制器只做整数校验和授权，服务只查 code 唯一，不校验非空 `org_unit_id` 存在/ACTIVE/有效期 |
| People / Lifecycle | BUG-0192 | 直接 API `POST /v1/employments/{employment_id}/assignments` → `AssignmentService::open`；Lifecycle/Onboarding/Transfer/Secondment → `PeopleEmploymentWriterService::createAssignment`；两者仅调用 `AssignmentHostValidator::assertHostValid` 校验组织 | `position_id` 未校验存在、组织归属、ACTIVE/有效期；Lifecycle 提交时校验在 effect 阶段没有再次兜底 |
| People | BUG-0185 | `POST /v1/employments/{employment_id}/terms` → `EmploymentController::storeTerms` → `TermsService::append` → `EmploymentTerms::create` | 控制器接受 `base_salary_cents/salary_currency`，服务不写 `base_salary_minor/salary_currency`；OpenAPI `TermsCreate` 无这些字段；正式薪资走 Payroll compensation/lifecycle salary-change |
| Lifecycle | BUG-0197 | `PATCH /v1/onboarding-tasks/{id}` → `LifecycleController::updateChecklistTask` → `ChecklistService::update` | 服务不检查当前状态，每次覆盖 `completed_at/completed_by_user_id`；前端已隐藏终态按钮 |
| Payroll / IAM | BUG-0176 | `GET /v1/payroll/runs/{id}` → `PayrollRunController::show` → `ObjectAllowedActionResolver::for`；真实 guard 在 `CorrectionService::voidUnpaid` | resolver state 未传 `run_type/correction_status`；未知 action 默认 true；真实 guard 要求 CORRECTION + OPEN + pre-publish |
| Time / Leave | BUG-0171 | 提交 `RESERVE`；批准 `LeaveLedgerService::consume` 在请假日写 `RELEASE + CONSUME`；撤销 `LeaveApprovalService::reverseApprovedCase` 在当前日写 `REVERSE`；读 `LeaveController::balances` → `LeaveBalanceService::outstanding/forType` → `LeaveEquation::summarize` | `pending = max(0, reserved - released)` 使用累计值；`used` 使用累计 `consumed`；撤销后未来 `RELEASE` 未在当前日关闭 hold，且 `REVERSE` 未从 `used` 净额化 |
| Time / Leave | BUG-0172 | 前端统一 `POST /v1/time/leave/preview` → `LeaveController::preview` → `TimeRequestScope::subjectEmployment`；提交 `POST /v1/time/leave/requests/on-behalf` → `LeaveOnBehalfController::store` → `TimeRequestScope::activeEmployment` | preview 与通用 request 只检查任职存在/行范围，不检查 status/archived；on-behalf submit 检查 `ACTIVE/PROBATION/LEAVE` 且未归档 |
| Time / Leave | BUG-0208 | 撤销 → `LeaveRequestService::cancel` → Workflow `reverseEffect` → `LeaveApprovalService::reverseApprovedCase`（写审计）→ 返回外层 `LeaveRequestService::cancel`（再写审计） | 同一 request 级事实在 effect 层和 command 层各写一次 `time.leave.request.revoked` |
| Frontend / Time | BUG-0220 | `LeaveWorkspacePage.vue` `TABS` → `visibleTabs` → `session.can(tab.capability)` | reports 页签写成不存在的 `time.leave.report.read`；真实后端/OpenAPI/IAM 使用 `time.leave.read` |
| Frontend / Time | BUG-0221 | `TravelReportPanel.vue` `load()` / SearchPanel reset | 缺日期早退和请求失败分支未清 `asOf/sourceHash/total`，旧元数据与错误同屏 |
| Frontend / Shared UI | BUG-0222 | `BusinessDatePicker` 受控组件；Leave/Training/Benefits 使用 `:model-value` + `@change` | 选择日期通过 `update:modelValue` 更新，父层未写回；受控 prop 重置后 `change` 可能是旧值，页面 handler 相等早退，不提交日期选择 |
| Frontend / Time | BUG-0223 | `AttendanceShiftAdmin.vue` 的 `BusinessForm #actions` + `FormDrawer` 默认 footer | 页面未给 `FormDrawer` 提供 footer 或监听 `@confirm`，形成两组取消/提交，底部默认保存无处理器 |
| Frontend / People | BUG-0213 | `EmployeeDetailPage` → `EmployeeSummary.positionValue()`；后端 `AsOfEmployeeQuery` 返回 `current_assignment.position_id=null, position_title=null` | `position_title` key 存在但值为 null 时被当成“无权查看”；未区分 present-null、key omitted、masked |

### 2.3 已确认影响范围

- **IAM**：`EloquentAuthorityBindingRepository`、`AssignedCaseAuthority`、`AssignedRunAuthority`、`CapabilityAuthorizer`；影响所有 CASE/PAYROLL_RUN 动态能力，包括自定义角色，不能只针对 Q/R/RECRUITER。
- **必须保持**：`PermissionProjection`、`EloquentPrincipalAuthorityReader`、`TimeActorBridge`、`WorkflowPrincipalBridge` 的全量授权投影；wildcard 静态绑定；无对象时的 `anchor_id=null` 声明行。
- **People**：`PositionService::open` 同时服务 API 与 import；`AssignmentHostValidator`/`PeopleEmploymentWriterService` 同时服务直接任职、onboarding、transfer、secondment；不得只修 controller。
- **Payroll**：`CorrectionService::voidUnpaid` 是权威 guard，投影只能对齐，不能改 guard；前端 `PayrollRunDetailPage.vue` 的 `canVoidCorrection` 已正确。
- **Leave**：`LeaveReportService`、`PayrollInputDirectoryService`、`TimeFactVersionService`、`EloquentLeaveLiabilityDirectory`、`OffboardEffectHandler`、`LedgerReconcileCommand` 依赖累计或净额字段；只允许改余额展示派生，不改变账本写入与冻结规则。
- **UI**：不修改 `FormDrawer`/`BusinessForm`/`BusinessDatePicker` 共享契约；只修 3 个日期调用点、班次抽屉、travel 面板、employee summary。

### 2.4 需求与现有代码不一致

1. 旧 transfer OpenAPI 描述为法人终止/新建 employment，与 ADR-0034 单公司模型及正式 lifecycle assignment transfer 不一致；按既有整改计划退役为 410，不恢复旧语义。
2. `TermsCreate` 未声明工资字段，但控制器接受 `base_salary_cents/salary_currency`；`EmploymentTerms` docblock 写 `base_salary_cents`，实际列为 `base_salary_minor`；Payroll 仍保留 terms 兼容 fallback。本次不迁移薪资事实源，只在 direct terms 边界拒绝并继承旧兼容值。
3. Leave 余额接口 `reservedMinutes/consumedMinutes` 当前是累计值，但 UI 当“当前待占用/已用”展示；本次将余额接口映射为当前有效口径，累计值保留在 ledger summary。
4. `time.leave.report.read` 仅存在于前端页签和测试假能力，不在 IAM 目录/OpenAPI；真实能力为 `time.leave.read`，不新增能力。
5. 审计建议可设计显式 checklist reopen，但当前没有该命令，确认需求只要求禁止终态改判；本次不新增 reopen。
6. Employee assignment OpenAPI/生成类型未声明后端实际返回的 `position_title/org_unit_name`，但这是既存契约缺口，不是 BUG-0213 的必要前置。
7. `docs/implementation/M10/integration.json` 仍保留早期计划中的 `time.leave.report.read` / on-behalf preview 路由表述，但当前可执行 OpenAPI、路由和 IAM 目录使用 `time.leave.read` 且未注册 on-behalf preview；该文件是历史集成记录，本次以当前可执行契约为准，不修改历史记录。

### 2.5 需求方案文档对照

| 需求/方案来源 | 关键约束 | 本计划对应 Step | 结论 |
| --- | --- | --- | --- |
| `docs/02-permissions.md`“七类锚点、单一授权路径”、ADR-0042/0046 | capability 必须精确匹配；CASE/PAYROLL_RUN 动态声明只展开真实成员对象，不能由任意动态行打开无关 capability；`/me/permissions` 仍需全量授权投影 | Step 1 | 计划在 IAM 单一 choke point 按 capability 隔离，并保留全量投影入口，符合方案 |
| `docs/adr/0034-single-company-remove-tenant-and-legal-entity.md`；既有整改计划 `2026-12-07-admin-audit-24-defects-implementation-plan.md` X1 | 单公司模型不恢复法人终止/新建 employment；旧入口应 410 退役，正式路径为 `/v1/lifecycle/transfers` | Step 2 | 计划不实现第二套 transfer，不改正式 Lifecycle 链，符合 ADR 与既有整改方向 |
| `AGENTS.md` 规则 16；`backend/tests/Contract/LegacyRouteInventoryTest.php` | 路由、契约、动作、测试必须同步；实际 `/v1` 路由必须被台账覆盖 | Step 2、Step 3 | 计划保留旧路由并按 410 契约登记，同时补台账行；不修改 frozen baseline 绕过 |
| `docs/03-data-model.md` 组织/岗位/任职关系、`LifecycleValidator::assertPosition()` | `positions.org_unit_id` 可为 null；非空引用必须存在/ACTIVE/有效；任职 position 必须属于目标组织且有效 | Step 4、Step 5 | 计划在 PositionService 和共享 AssignmentHostValidator 两个单写者边界校验，保留 null 合法语义，符合数据模型 |
| ADR-0039；`docs/FactoryHR_V2.4_需求与技术设计说明书.md` 5.1.2 | `employment_terms` 工资字段是历史兼容证据，执行薪酬由 `employee_compensations` 管理；direct terms 不应成为第二金额源 | Step 6 | 计划拒绝 direct terms 工资字段并继承旧兼容值，不修改 Payroll compensation/计算链，符合 ADR-0039 方向 |
| `docs/06-workflows.md`、`docs/05-ui-guidelines.md` 状态语言 | 终态事实不可静默改写；清单 DONE/WAIVED 是终态；同 key replay 与业务改判要区分 | Step 7 | 计划只允许 PENDING→DONE/WAIVED，终态新 key 409，不新增 reopen，符合现有状态语义 |
| ADR-0039 §6、`docs/FactoryHR_V2.4_需求与技术设计说明书.md` 详情 `allowed_actions` | `allowed_actions` 必须服务端计算，并与真实对象 guard 一致；客户端不能自行推导 authority | Step 8 | 计划把 `run_type/correction_status/status` 送入 resolver，并按真实 `CorrectionService` guard 对齐，符合方案 |
| ADR-0006、`docs/07-business-rules.md` Leave ledger、`docs/implementation/v24/07-leave-effects/implementation-report.md` | 账本 append-only；批准=RELEASE+CONSUME；撤销=REVERSE；不能通过删改历史回填；余额/worker 读模型必须区分累计与当前有效 | Step 9 | 计划只改读模型派生 `pending/effective_consumed`，保留累计字段与签名余额，不写新 ledger 行，符合 ADR-0006 |
| `docs/05-ui-guidelines.md` 表单/浮层/状态/空值规则、ADR-0041 | FormDrawer 只能有一个 footer/唯一关闭路径；受控日期控件以 `update:modelValue` 为值事件；空值与遮罩必须区分 | Step 10 | 计划只修页面调用点、班次 footer 和 present-null 文案，不改变共享组件契约，符合 UI 方案 |
| `docs/09-test-acceptance.md` 测试金字塔；`AGENTS.md` 规则 22；`docs/implementation/M10/integration.json` 的 NOT RUN 边界 | 单元/定向测试可作为本任务验证；V2.7 不要求全量 `gate:all`；未执行项必须如实标记 | Step 11、第 5 节 | 计划按用户本轮指示移除全量测试/真实闭环阻塞，保留定向单元/最小回归；不把未运行项写成 PASS |

**自检结论：** 17 项需求均有对应 Step；方案不新增第二套授权、transfer、薪资事实源或 Leave 账本写入路径，符合现有 ADR 与数据所有权。Step 6 只关闭 direct terms 写入口径缺陷，不宣称完成 ADR-0039 的完整历史 fallback 迁移。与方案文档唯一的刻意差异是按用户本轮指示把验证边界收窄为定向单元测试/最小回归，不再要求全量测试、`pnpm gate:all`、Playwright/E2E 或真实部署闭环。

---

## 3. Implementation Steps

### Step 1

#### Target

- 模块：IAM Authorization。
- 文件：
  - `backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php`
  - `backend/app/Modules/IAM/Authorization/AssignedCaseAuthority.php`
  - `backend/app/Modules/IAM/Authorization/AssignedRunAuthority.php`
  - `backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php`
  - `backend/tests/Feature/Authorization/FeatureAccessVersusRowScopeTest.php`
  - `backend/tests/Feature/IAM/AssignedRunAuthorityTest.php`
  - `backend/tests/Feature/Authorization/DynamicAnchorIsolationTest.php`（Add）
- 方法：`effectiveBindings`、`hasDynamicDeclaration`、`AssignedCaseAuthority::grants`、`AssignedRunAuthority::grants`、`matchingBindingsForIdentity`。

#### Current Behavior

- `effectiveBindings($principalId, $capabilityCode, $authVersion, $utcDate)` 先查静态 `authority_bindings`，再按全库 `RoleCapability` 是否存在动态声明，追加当前用户的全部动态 CASE/PAYROLL_RUN 行。
- `matchingBindingsForIdentity()` 只过滤 principal/authVersion/有效日期，不比较 grant 的 `capability_code`。
- `permits()` 只要 `matchingBindings(...) !== []` 即返回 true；`allows/constrain/fields` 也复用同一条匹配链。
- 实际后果：Q/R 仅持有 `payroll.run.review/approve/...` 动态行，却能通过 `payroll.run.prepare` 门禁创建批次；RECRUITER 仅持有 `workflow.case.read`，却能创建/撤销委托并进入加班审批；Reporting 等 `effectiveBindings` 直接消费者也收到跨 capability 行。

#### Change

1. `AssignedCaseAuthority::grants` 和 `AssignedRunAuthority::grants` 增加可选参数 `?string $capabilityCode = null`：
   - 为 null 时保持现有全量行为，供 `PermissionProjection`/`EloquentPrincipalAuthorityReader` 使用；
   - 非 null 时在声明遍历中只保留 `(string) $grant->capability_code === $capabilityCode` 的声明。
2. 两个 resolver 各自增加“当前用户在该日期是否声明了目标 capability 的动态锚点”的检查（限定 `user_roles.user_id`、`user_roles.auth_version`、有效角色绑定、capability、`anchor_mode=DYNAMIC`、`anchor_key`、`anchor_id IS NULL`），替代仓库当前的全局 `hasDynamicDeclaration` 开关。
3. `EloquentAuthorityBindingRepository::effectiveBindings()`：
   - 仅当目标 capability 在当前 principal/authVersion/日期下存在动态声明时，调用对应 resolver；
   - 调用时传入 `$capabilityCode`；
   - 对追加的动态行再做一次防御性 `capability_code === $capabilityCode` 过滤。
4. `CapabilityAuthorizer::matchingBindingsForIdentity()` 增加防御断言：grant 必须满足 `CapabilityWildcard::is($grant->capabilityCode) || $grant->capabilityCode === $capability`。
5. 保留 `anchor_id=null` 的声明行语义：声明仍可打开自身 capability 的 feature access，但绝不能覆盖具体对象；保留 wildcard 静态绑定匹配。

#### Reason

这是 `permits/allows/constrain/fields`、对象动作投影和 Reporting 直接绑定消费者的共同根因。只在控制器逐个加二次检查会遗漏入口并扩大维护成本；必须在 IAM 单一授权边界按 capability 隔离。

#### Risk

- 若误把全量 `grants()` 也过滤，会破坏 `/v1/me/permissions`、`PermissionProjection`、`EloquentPrincipalAuthorityReader` 以及 Workflow/Time bridge 的真实能力列表。
- 若只改 authorizer、不改 repository，`effectiveBindings()` 契约仍会返回错误 capability，Reporting/未来调用方仍有污染风险。
- 若只改 repository、不改 authorizer，自定义/替代 repository 或未来匹配逻辑仍可能跨 capability 放行。
- wildcard、角色到期、authVersion 撤销、无匹配对象、动态成员移除后的即时失效必须保持。

#### Verification

- 先写 RED：
  - 用户 A 只有动态 `workflow.case.read`，另建角色（不分配给 A）声明动态 `workflow.case.decide`：断言 `effectiveBindings(A, 'workflow.case.decide')` 为空、`permits(decide)=false`、对 A 被分派 Case 的 `allows(decide)=false`、`permits(read)=true`、`allows(read, assignedCase)=true`。
  - 用户 A 只有动态 `payroll.run.review`，另建角色声明动态 `payroll.run.prepare`，A 是某 run 的 REVIEWER：断言 `permits(prepare)=false`、`effectiveBindings(prepare)` 无 review 行、`allows(prepare, run)=false`、`constrain(prepare)` 不包含该 run、`permits(review)=true`、`allows(review, run)=true`。
  - HTTP：Q/R `POST /v1/payroll/runs` 403 且 `payroll_runs/payroll_run_members` 零新增；RECRUITER `POST /v1/delegations` 403 且 `delegations` 零新增；RECRUITER `POST /v1/time/overtime/requests/{id}/approve` 403；Q/R `POST /v1/time/overtime/records/{id}/settlements` 403（不得落到 404）。
- 正向回归：真实 Q/R review/approve、PAYROLL_SPECIALIST prepare、HR assigned-case decide、RECRUITER 读取其被分派 Case。
- 运行：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
    --filter='FeatureAccessVersusRowScope|AssignedRunAuthority|DynamicAnchorIsolation|RoleMatrix'
  ```

---

### Step 2

#### Target

- 模块：People 旧 transfer 路由、OpenAPI 契约、契约测试、动作缺口登记。
- 文件：
  - `backend/app/Modules/People/Http/Controllers/EmploymentController.php`（新增 `transfer`）
  - `backend/routes/api.php:469-472`（移除 `IdempotentCommand`，保留认证/CSRF/capability）
  - `docs/openapi/openapi.yaml:15949-16009`
  - `backend/tests/Contract/OpenApiSchemaContractTest.php`
  - `backend/tests/Feature/People/CrossLegalEntityTest.php`
  - `docs/audit/2026-11-26-v2-action-gaps.json:166`
- 生成物：`docs/implementation/v27/action-disposition.csv`、`docs/implementation/v27/resource-contract.json`、`backend/app/Modules/IAM/Authorization/registeredResources.generated.php`、`docs/generated/registered-resources.json`、`frontend/src/generated/api.ts`（按实际 diff 更新）。

#### Current Behavior

- 路由仍绑定不存在的 `EmploymentController@transfer`；任何通过认证与 capability 的请求都会因方法不存在失败。
- OpenAPI 仍声明 `transferEmploymentLegalEntity` 成功 200、请求体、Idempotency-Key 和“终止旧 employment、创建新 employment”的法人语义。
- 正式路径 `POST /v1/lifecycle/transfers` 已完整存在，前端和测试都使用它；旧端点没有真实业务调用方。

#### Change

1. 在 `EmploymentController` 新增公开方法 `transfer(Request $request, int $employmentId): JsonResponse`，确定性返回：
   - HTTP 410；
   - code/message：`LEGACY_WRITE_RETIRED`；
   - data：`reason=LEGACY_WRITE_RETIRED`、`replacement=/v1/lifecycle/transfers`、`employment_transfer_written=false`；
   - 不读取/写入任何业务表，不创建 Case/Assignment/Employment。
2. 路由保留 `auth.session`、`csrf.header` 与 `capability:people.employee.manage`，移除 `IdempotentCommand`，使缺少 Idempotency-Key 的旧调用也稳定得到 410 而不是 422。
3. OpenAPI：
   - 标记 `deprecated: true`；
   - summary/description 明确该旧法人转移端点已退役，使用 `/v1/lifecycle/transfers`；
   - 删除 200、请求体、Idempotency-Key 参数和成功 schema；
   - 保留 path 参数、401/403/410/419/500；410 使用 `IamLegacyWriteRetiredEnvelope`；
   - `x-capability` 保持 `people.employee.manage`，修正描述中的不存在的 `people.employment.manage`。
4. `OpenApiSchemaContractTest::RETIRED_OPERATIONS` 增加 `'POST /v1/employments/{employment_id}/transfer' => '#/components/schemas/IamLegacyWriteRetiredEnvelope'`。
5. 在 `OpenApiSchemaContractTest` 增加全路由 action 可调用性测试：遍历所有注册 `/v1` 路由，对 `Controller@method` 形式断言 class 存在、method 存在且 public；Closure/可调用数组按实际类型处理。
6. `docs/audit/2026-11-26-v2-action-gaps.json` 将旧 transfer 的 disposition 改为 `DEPRECATED`，reason 说明 410 与正式 replacement。
7. 运行 `pnpm actions:generate`、`pnpm openapi:generate`，检查生成物 diff；若产生无关生成变化，暂停并记录 Plan Adjustment。

#### Reason

旧端点语义与 ADR-0034 单公司模型冲突，且正式 lifecycle transfer 已是唯一受支持写入路径。恢复旧 controller 或把旧路由接到 `LifecycleController` 会制造第二套 transfer 语义或绕过审批；410 退役既满足“可调用、契约明确、无 500/缺方法”，也保持单一写路径。

#### Risk

- 这是外部可观察行为变化：旧端点从异常变为 410；必须同步发布说明和契约/生成物。
- 若保留 `IdempotentCommand`，缺 key 请求会先 422，遮蔽 410 的退役语义；必须移除。
- 若 OpenAPI 仍保留 2xx 或 action gap 仍写“保留 owner/API”，动作/契约门禁会不一致。
- 不得修改正式 `/v1/lifecycle/transfers`、`TransferEffectHandler` 或前端 movement API。

#### Verification

- 新增/扩展 `CrossLegalEntityTest`：授权用户不带 Idempotency-Key POST 旧 transfer，断言 410、`code=LEGACY_WRITE_RETIRED`、`data.replacement=/v1/lifecycle/transfers`，且 `employments/assignments/cases` 计数前后不变。
- 全局 callability 测试在修复前应能捕获 `EmploymentController@transfer` 缺失，修复后通过。
- 正向回归：`MovementWorkspaceTest`、`TransferFutureEffectTest`、`LifecycleReferenceValidationTest`、`MovementDetailEffectTest`。
- 运行：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
    --filter='OpenApiSchemaContract|CrossLegalEntity|MovementWorkspace|TransferFutureEffect'
  cd ..
  # 可选、非阻塞：pnpm actions:check；pnpm openapi:check
  ```

---

### Step 3

#### Target

- 模块：路由台账与契约门禁。
- 文件：`docs/audit/2026-11-25-v11-legacy-routes.md`。
- 相关测试：`backend/tests/Contract/LegacyRouteInventoryTest.php`（无需修改断言）。

#### Current Behavior

- 实际注册 `/v1` 操作 453 个，台账 452 行，缺少 `GET /v1/reporting/subscription-executions/{executionId}`。
- 台账头部仍写 452 操作 / 446 有能力 / 291 kernel。
- `LegacyRouteInventoryTest` 因缺行和总数不符失败。

#### Change

1. 在 reporting 区域补一行：
   - 方法/路径：`GET /v1/reporting/subscription-executions/{executionId}`
   - capability：`reporting.report.read`
   - anchor：`—`
   - 类型：`kernel`（`ReportSubscriptionController` 引用 `CommandRunner` 和 `ProjectionResponder`）
   - 迁移 Task：`—`
2. 台账头部更新为：453 操作、447 有 capability、6 公共白名单、292 kernel。
3. 旧 transfer 行保留（Step 2 仍保留路由，只是退役 410）。
4. 不修改 `backend/tests/Contract/fixtures/legacy-routes.frozen.txt` 来绕过失败。
5. 如使用 `php scripts/dump_routes.php` / `.superpowers/sdd/v11-gap/gen_ledger.py` 核对，允许只取该行字段；若全量重生成导致大量无关 anchor 文案 diff，应暂停确认，不把无关改动混入本批。

#### Reason

`LegacyRouteInventoryTest` 要求实际路由与台账精确对应，不能用修改测试或 frozen baseline 掩盖缺行。

#### Risk

- 手工补行必须与生成器字段格式和实际路由完全一致。
- 旧快照与当前路由锚点存在历史格式差异；全量重生成可能产生大 diff，不应顺手改无关内容。

#### Verification

- 运行：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
    --filter='LegacyRouteInventory'
  # 可选、非阻塞：../.tools/php/php.exe artisan capability:audit
  ```
- 预期：`LegacyRouteInventoryTest` 全部通过；若运行 capability audit，应无新增缺失/未知能力。

---

### Step 4

#### Target

- 模块：Organization 岗位写入。
- 文件：
  - `backend/app/Modules/Organization/Services/PositionService.php`
  - `backend/tests/Feature/Organization/PositionApiTest.php`
  - `backend/tests/Feature/Imports/OrganizationImportHandlersTest.php`（补 commit/TOCTOU 负例）
- 方法：`PositionService::open()`。

#### Current Behavior

- `PositionController::store` 只验证 `org_unit_id` 为 nullable integer/min:1，并做 `assertManagesOrgUnit` 授权。
- `PositionService::open()` 只检查 position code 唯一，然后直接 `Position::create`，不检查组织存在、ACTIVE、有效期。
- `org_unit_id=null` 是合法的公司级岗位语义，OpenAPI 和表结构都允许 null。

#### Change

1. `PositionService` 构造注入同模块契约 `OrganizationFacts`。
2. 在 `open()` 事务内、计算 `$range` 后：
   - 若 `org_unit_id` 为 null：保持合法，跳过组织校验；
   - 若非 null：调用 `$this->organization->orgUnit((int) $input['org_unit_id'])`；
   - 组织不存在：抛 `ValidationException`，字段 `org_unit_id`，稳定 reason `ORG_UNIT_NOT_FOUND`；
   - 组织非 `ACTIVE`，或 `validFrom > $range->validFrom()`，或 `validTo <= $range->validFrom()`：抛 `ValidationException`，字段 `org_unit_id`，reason `ORG_UNIT_NOT_ACTIVE`。
3. 校验必须在创建岗位和写 `org.position.created` 审计之前，保证零岗位/零审计。
4. 不修改 `PositionController::assertManagesOrgUnit`（授权与存在性校验职责不同），不修改岗位更新/职级/资格写入。
5. 导入路径 `PositionImportHandler` 的 preview 已有 code→org 校验；commit 仍走 `PositionService::open`，新增 commit 阶段组织停用/删除负例证明 TOCTOU 被阻断。

#### Reason

岗位是组织数据，孤儿 ACTIVE 岗位会污染岗位列表、任职选择器、岗位编制和报表。只修 controller 无法覆盖 import 和未来服务调用者；`PositionService::open` 是唯一岗位创建写入口。

#### Risk

- 历史已存在孤儿岗位不会自动清理；本次只阻断新增，不新增外键迁移，避免在历史数据上迁移失败。
- 若产品要求岗位在整个 `valid_to` 区间内组织都有效，需要统一口径；本计划按现有 `LifecycleValidator` 语义校验起始日有效。
- 不得把 null 组织误判为非法公司级岗位。

#### Verification

- `PositionApiTest` 新增：
  - `org_unit_id=999999` → 422，`positions` 零新增，`org.position.created` 零新增；
  - 非 ACTIVE 组织 → 422 reason `ORG_UNIT_NOT_ACTIVE`；
  - 起始日不在组织有效期 → 422；
  - `org_unit_id=null` 公司级岗位 → 201 正向控制。
- `OrganizationImportHandlersTest` 新增 commit 阶段组织失效负例，零写入。
- 运行：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
    --filter='PositionApiTest|OrganizationImportHandlersTest'
  ```

---

### Step 5

#### Target

- 模块：People assignment 写入、Lifecycle effect 共享 writer。
- 文件：
  - `backend/app/Modules/People/Services/AssignmentHostValidator.php`
  - `backend/app/Modules/People/Services/AssignmentService.php`
  - `backend/app/Modules/People/Services/PeopleEmploymentWriterService.php`
  - `backend/tests/Feature/People/EmploymentWriteTest.php`
  - `backend/tests/Feature/Lifecycle/OnboardingEffectTest.php`
  - `backend/tests/Feature/Lifecycle/SecondmentTest.php`
- 方法：`AssignmentHostValidator::assertAssignmentHosts()`（新增）、`AssignmentService::open()`、`PeopleEmploymentWriterService::createAssignment()`。

#### Current Behavior

- 直接任职 API 与 Lifecycle/Onboarding/Transfer/Secondment 共享 `AssignmentHostValidator`，但当前只调用 `assertHostValid` 校验组织。
- `position_id` 仅做 nullable integer 校验，直接写入 `assignments`，可产生不存在、跨组织、停用/过期岗位的任职。
- Lifecycle 提交时 `LifecycleValidator::assertPosition()` 已正确校验，但 effect 阶段没有重新校验，存在审批期间岗位失效的 TOCTOU。

#### Change

1. 在 `AssignmentHostValidator` 增加 `assertAssignmentHosts(int $orgUnitId, ?int $positionId, DateRange $range): void`：
   - 先复用现有 `assertHostValid($orgUnitId, $range)`；
   - `position_id` 为 null 时返回；
   - 调用 `OrganizationFacts::position($positionId)`；
   - 岗位不存在或 `position->orgUnitId !== $orgUnitId`：422 `position_id`，reason `POSITION_ORG_MISMATCH`（对齐 `LifecycleValidator`）；
   - 岗位非 `ACTIVE`，或 `position->validFrom > $range->validFrom()`，或 `position->validTo <= $range->validFrom()`：422 `position_id`，reason `POSITION_NOT_ACTIVE`。
2. `AssignmentService::open()` 和 `PeopleEmploymentWriterService::createAssignment()` 改为调用 `assertAssignmentHosts(...)`，覆盖直接 API、onboarding、transfer、secondment、employee create writer。
3. 不修改 `LifecycleValidator::assertPosition()` 的提交时规则；不改 `DepartmentMembershipService::moveMember()`（复制旧岗位属于另一业务语义，不在 17 项内）。

#### Reason

只修 `AssignmentService` 会漏掉 Lifecycle/Onboarding/Secondment 的共享 writer；只修 controller 会漏掉 effect 阶段。把 position host invariant 放到现有共享 validator 是最小且可复用的边界。

#### Risk

- 以前可写入的跨组织/停用岗位任职将被拒绝，这是预期数据完整性修复；需回归所有 Lifecycle 正向夹具。
- 历史孤儿 MATRIX 任职不自动清理；不新增 FK。
- `DepartmentMembershipService::moveMember()` 仍可能复制旧岗位到新组织，需在关联检查中确认但不顺手改。

#### Verification

- `EmploymentWriteTest` 新增：
  - 不存在岗位 422，`assignments` 零新增；
  - 跨组织岗位 422 reason `POSITION_ORG_MISMATCH`；
  - 停用/超期岗位 422 reason `POSITION_NOT_ACTIVE`；
  - 同组织有效岗位 201；
  - null 岗位 201。
- `OnboardingEffectTest`：Case 创建后停用岗位再审批，effect 必须 FAILED 且无 employment/assignment。
- `SecondmentTest`：不存在/跨组织岗位 422 零 assignment。
- 运行：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
    --filter='EmploymentWriteTest|OnboardingEffectTest|SecondmentTest|CrossLegalEntityTest'
  ```

---

### Step 6

#### Target

- 模块：People terms 写入与 OpenAPI 契约。
- 文件：
  - `backend/app/Modules/People/Http/Controllers/EmploymentController.php`
  - `backend/app/Modules/People/Services/TermsService.php`
  - `docs/openapi/openapi.yaml`（`TermsCreate` 描述）
  - `backend/tests/Feature/People/TermsVersionTest.php`
- 方法：`EmploymentController::storeTerms()`、`TermsService::append()`。

#### Current Behavior

- 控制器接受 `base_salary_cents` 和 `salary_currency`；服务不写 `base_salary_minor`/`salary_currency`，响应也不返回。
- OpenAPI `TermsCreate` 不声明工资字段。
- `TermsService::append()` 创建新版本时不继承上一版本的兼容 `base_salary_minor/salary_currency`，可能把已有兼容工资静默清空。

#### Change

1. `EmploymentController::storeTerms()` 对 `base_salary_cents`、`base_salary_minor`、`salary_currency` 使用 `prohibited`，保留 `salary_scheme_code` 和所有非薪酬字段。
2. `TermsService::append()` 增加防御性检查：输入若携带非空工资字段，抛 `ValidationException`（字段级错误），确保内部/未来调用者也不能通过 direct terms 写工资。
3. `TermsService::append()` 创建新版本时，若存在 `$latest`，将 `$latest->base_salary_minor`、`$latest->salary_currency` 复制到新版本；不把工资字段暴露到 `termsPayload`，也不新增 OpenAPI 字段。
4. OpenAPI `TermsCreate` 增加 description：工资金额/币种由 Payroll compensation 或 lifecycle salary-change 管理；本端点拒绝 `base_salary_cents/base_salary_minor/salary_currency`。
5. 不修改 `PeopleEmploymentWriterService::appendTerms`、`TermsChangeEffectHandler`、Payroll `SnapshotService`/`CalculationService` 的兼容 fallback。

#### Reason

直接 terms 端点没有 Payroll compensation 的 P3 权限、审批、合同/方案上下文与敏感字段审计；写入会形成第二套薪资事实源。拒绝并保留旧兼容值既关闭静默丢弃，也避免修复本身造成已有工资被清空。

#### Risk

- 调用旧工资字段的客户端会从 201 静默忽略变为 422；必须引导到正式薪资路径。
- 继承旧兼容工资是过渡行为，不改变 Payroll fallback 现状；若未来 ADR-0039 迁移要求 terms 工资完全只读，应另开迁移。
- 必须确认 `salary_scheme_code` 仍可正常保存。

#### Verification

- `TermsVersionTest` 新增：
  - 携带非空 `base_salary_cents` 或 `salary_currency` → 422，`employment_terms` 零新增、旧版本 `effective_to` 不变、审计/outbox 零新增；
  - 已有兼容工资版本后追加 non-salary terms → 新版本继承 `base_salary_minor/salary_currency`；
  - 正常非工资条款追加仍 201。
- 正向回归：`SalaryChangeHistoryTest`、`PayrollCompensationPendingTest`、`CompensationTest`。
- 运行：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
    --filter='TermsVersionTest|SalaryChangeHistoryTest|PayrollCompensationPendingTest|CompensationTest'
  ```

---

### Step 7

#### Target

- 模块：Lifecycle checklist。
- 文件：
  - `backend/app/Modules/Lifecycle/Services/ChecklistService.php`
  - `backend/tests/Feature/Lifecycle/ChecklistTerminalStateTest.php`（Add）
- 方法：`ChecklistService::update()`。

#### Current Behavior

- 只校验目标 status 为 DONE/WAIVED，以及 required/waiver reason。
- 不检查当前 status；每次 `forceFill` 覆盖 `status/waiver_reason/completed_at/completed_by_user_id` 并写审计。
- 前端 `MovementDetailPage.vue:690-715` 已隐藏 DONE/WAIVED 操作，但直接 PATCH 可绕过。

#### Change

1. 在事务内锁任务后、任何写入前检查 `strtoupper((string) $task->status)`：
   - `PENDING`：继续现有 required/waiver 校验并写入 DONE/WAIVED、`completed_at=now()`、`completed_by_user_id`；
   - `DONE` 或 `WAIVED`：抛 `ConflictException`，reason `CHECKLIST_ALREADY_RESOLVED`，不改状态/waiver/completed_at/actor，不写审计；
   - 其他未知状态：抛 `ConflictException`，reason `CHECKLIST_INVALID_TRANSITION`。
2. 相同 `Idempotency-Key` 重放继续由 `LifecycleController::updateChecklistTask` 的 IdempotencyRunner 返回原 200，不进入服务；新 key 的终态请求一律 409。
3. 不新增 reopen 命令；不修改 `ChecklistPolicy::assertResolved` 的 effect 门禁；不修改前端终态隐藏。

#### Reason

清单终态是已发生事实，必须不可被后续 PATCH 覆盖；`status` 是权威，不以 `completed_at` 推测。该服务同时覆盖入职和离职任务。

#### Risk

- 任何依赖“新 key 重复提交同状态返回 200”的调用方会改为 409；正确重试必须使用同一 Idempotency-Key。
- 若未来需要 reopen，必须设计独立权限/原因/历史命令，不能复用本 PATCH。

#### Verification

- 新建 `ChecklistTerminalStateTest`：
  - PENDING → DONE 200，记录 `completed_at/completed_by_user_id`；
  - PENDING → WAIVED 需 reason；
  - DONE → WAIVED 409，状态/waiver/completed_at/审计不变；
  - WAIVED → DONE 409；
  - DONE → DONE（新 key）409；
  - 同 Idempotency-Key 重放 200，无第二次审计；
  - 入职任务和离职任务各覆盖一次，证明同一服务边界。
- 运行：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
    --filter='ChecklistTerminalStateTest|ChecklistPolicyTest|OffboardingOffboardTest'
  ```

---

### Step 8

#### Target

- 模块：Payroll / IAM 对象动作投影。
- 文件：
  - `backend/app/Modules/Payroll/Http/Controllers/PayrollRunController.php`
  - `backend/app/Modules/IAM/Authorization/ObjectAllowedActionResolver.php`
  - `docs/openapi/openapi.yaml`（`PayrollRunDetail` schema）
  - `backend/tests/Unit/Authorization/AllowedActionResolverTest.php`
  - `backend/tests/Feature/Payroll/CorrectionRunTest.php`
  - `backend/tests/Feature/Payroll/PayrollHttpLifecycleTest.php`
- 方法：`PayrollRunController::show()`、`ObjectAllowedActionResolver::stateAllows()`。

#### Current Behavior

- `show()` 传给 resolver 的 state 缺少 `run_type` 和 `correction_status`。
- `stateAllows()` 对 `void-correction` 没有状态规则，落入 `ALLOWED_STATES` 缺失时默认 true。
- 真实 `CorrectionService::voidUnpaid()` 要求 `run_type=CORRECTION`、`correction_status=OPEN`、status 在 pre-publish 集合；因此 CLOSED REGULAR 暴露动作但实际 409。

#### Change

1. `PayrollRunController::show()` 的 state 增加：
   - `run_type`：`$run->run_type instanceof PayrollRunType ? $run->run_type->value : (string) $run->run_type`；
   - `correction_status`：`(string) ($run->correction_status ?? 'OPEN')`。
2. `ObjectAllowedActionResolver::stateAllows()` 在通用 `ALLOWED_STATES` 前增加：
   ```php
   if ($actionKey === 'payroll.run.detail.void-correction') {
       return strtoupper((string) ($state['run_type'] ?? '')) === 'CORRECTION'
           && strtoupper((string) ($state['correction_status'] ?? 'OPEN')) === 'OPEN'
           && in_array(strtoupper((string) ($state['status'] ?? '')), [
               'DRAFT', 'INPUT_LOCKED', 'CALCULATED', 'CALCULATED_WITH_BLOCKERS', 'REVIEWED', 'APPROVED',
           ], true);
   }
   ```
3. OpenAPI `PayrollRunDetail` 增加 `run_type`（enum REGULAR/CORRECTION/OFF_CYCLE/BONUS）、`correction_status`（enum OPEN/VOID）、`correction_of_run_id`（nullable integer）声明，与现有返回一致。
4. 不修改 `CorrectionService::voidUnpaid()`、route capability、action catalog、`PayrollStateMachine` 和前端本地 `canVoidCorrection`。

#### Reason

动作投影必须与真实 guard 使用同一组状态条件，否则前端持续暴露必败动作并误导操作。前端本地 gate 当前已正确，不应反向改前端去迁就错误投影。

#### Risk

- 必须同时覆盖 run_type、correction_status、status 三个条件，只修其中一个分支仍会留下误报。
- 已 VOID 的 correction 真实服务是幂等 no-op，但投影不应再展示已完成动作；该语义需在测试中固定。
- Payroll 其他 action（reopen/assign-member）存在独立漂移，本次不顺手扩大。

#### Verification

- `AllowedActionResolverTest` 增加矩阵：
  - REGULAR 所有状态不包含 `payroll.run.detail.void-correction`；
  - CORRECTION OPEN + 6 个 pre-publish 状态包含；
  - CORRECTION OPEN + PUBLISHED/PAID/CLOSED/CANCELLED 不包含；
  - CORRECTION VOID 不包含；
  - OFF_CYCLE/BONUS 不包含。
- `CorrectionRunTest`/`PayrollHttpLifecycleTest`：
  - closed regular run detail 不包含 void，且 `correct` 仍可投影；
  - open correction detail 包含 void；POST void 成功后再次 GET 不包含；
  - 直接 POST void regular 仍 409 `NOT_CORRECTION_RUN`，run 状态/版本/时间不变。
- 运行：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
    --filter='AllowedActionResolverTest|CorrectionRunTest|PayrollHttpLifecycleTest|PayrollWorkspaceTest'
  ```

---

### Step 9

#### Target

- 模块：Time / Leave 余额派生、预览/提交状态守卫、撤销审计。
- 文件：
  - `backend/app/Modules/Time/Services/LeaveEquation.php`
  - `backend/app/Modules/Time/Services/LeaveBalanceService.php`
  - `backend/app/Modules/Time/Http/Controllers/LeaveController.php`
  - `backend/app/Modules/Time/Http/TimeRequestScope.php`
  - `backend/app/Modules/Time/Services/LeaveApprovalService.php`
  - `docs/openapi/openapi.yaml`（LeaveBalance / ledger summary）
  - `backend/tests/Unit/Time/LeaveEquationTest.php`
  - `backend/tests/Feature/Time/LeaveLedgerBalanceTest.php`
  - `backend/tests/Feature/Time/LeaveWorkflowEffectTest.php`
  - `backend/tests/Feature/Time/LeavePolicyAndOnBehalfTest.php`
  - `backend/tests/Feature/Time/Http/TimeEndpointsTest.php`
- 方法：`LeaveEquation::summarize()`、`LeaveBalanceService::forType()`、`LeaveController::balancePayload/preview/request`、`TimeRequestScope::activeSubjectEmployment`、`LeaveApprovalService::reverseApprovedCase()`。

#### Current Behavior

- `LeaveEquation::summarize()` 累计 `reserved/consumed`，`pending = max(0, reserved - released)`，`available = balance`。
- 撤销未来已批请假后，当前日只有 `GRANT/RESERVE/REVERSE`，`pending` 仍 960；未来日有全部流水，`consumed` 仍 960，`used` 仍 1。
- `LeaveController::preview` 和 `request` 用 `subjectEmployment`，不检查 status/archived；on-behalf submit 用 `activeEmployment`。
- `LeaveApprovalService::reverseApprovedCase()` 和 `LeaveRequestService::cancel()` 各写一次 `time.leave.request.revoked`。
- `LeaveAdminController::balances()` 同源问题但当前无路由/OpenAPI，是死代码。

#### Change

1. `LeaveEquation::summarize()` 保留累计 `granted/reserved/consumed/released/expired/adjusted/reversed/balance/unexplained_difference` 不变；新增/修正派生字段：
   - 按请求 key 分组：优先 `case_id`，否则使用 `source_type:source_id` 兼容键；
   - `pending`：对每个 key，只有当存在 `RESERVE` 且在当前 `asOf` 前没有同 key 的 `RELEASE`、`CONSUME` 或 `source_type=LEAVE_REVOKE` 的 `REVERSE` 时，才计入 `abs(RESERVE)`；
   - `effective_consumed`：对每个 key 汇总 `CONSUME` 数量与 `source_type=LEAVE_REVOKE` 的 `REVERSE` 数量，取 `max(0, -net)` 后求和；非消费目标的 `REVERSE` 不得扣减；
   - `balance`、`available` 仍使用签名合计，不改方程。
2. `LeaveBalanceService::forType()` 输出新 summary；`project()` 仍只存原累计字段，不改 `leave_balances` schema。
3. `LeaveController::balancePayload()`：
   - `used` = `display(effective_consumed)`；
   - `pending` = `display(pending)`；
   - `consumedMinutes` = `abs(effective_consumed)`；
   - `reservedMinutes` = `abs(pending)`；
   - `granted/available/balance` 口径不变；
   - 累计历史继续由 `/v1/time/leave/ledger` 的 `summary.reserved/consumed/...` 提供。
4. `LeaveController::ledger()` 的 summary 自动带出 `pending/effective_consumed`；OpenAPI 补充字段和口径说明。
5. `TimeRequestScope` 新增 `activeSubjectEmployment(TimeActor $actor, string $businessDate, ?int $requestedEmploymentId, ?string $capability): EmploymentSnapshot`：
   - 复用 `subjectEmployment()` 完成行范围解析；
   - 复用从 `activeEmployment()` 抽出的私有 active/archived 断言；
   - `LeaveController::preview()` 与 `LeaveController::request()` 改用它；
   - `LeaveOnBehalfController::store()` 继续使用 `activeEmployment()`；不新增/启用 `LeaveOnBehalfController::preview()` 路由。
6. `LeaveApprovalService::reverseApprovedCase()` 删除 `time.leave.request.revoked` 审计写入，保留 projection 更新、REVERSE/RELEASE 和返回值；`LeaveRequestService::cancel()` 外层审计继续作为 request 级唯一写入点，`applyApprovedCase` 的 approved 审计不变。
7. 不修改 `LeaveLedgerService` 写入/幂等键、`PayrollFreezeGuard`、历史 ledger、`LeaveReportService` 累计报表、`PayrollInputDirectoryService`、`TimeFactVersionService`、`EloquentLeaveLiabilityDirectory`、`OffboardEffectHandler`、`LedgerReconcileCommand`。

#### Reason

BUG-0171 是读模型把累计值当当前有效值，且 `pending` 未扣除撤销；追加撤销日 RELEASE 会破坏净余额、幂等键或冻结期边界，历史数据也无法安全回填。读模型按 case 派生既修复当前/未来 `as_of`，又不改 append-only 事实。

BUG-0172 是状态守卫只存在于部分入口；将“先 scope、后 active”的规则收进 `TimeRequestScope` 可让 self/on-behalf/preview/submit 一致，同时保持范围外 404 不泄露存在性。

BUG-0208 是同一 request 级审计在两个层各写一次；保留拥有完整业务上下文的 `LeaveRequestService::cancel()` 作为唯一写入点，Workflow effect 仍保留 `workflow.effect.reversed`。

#### Risk

- 余额接口 `reservedMinutes/consumedMinutes` 从累计改为当前有效口径，属于展示契约澄清；必须同步 OpenAPI 描述并在验证中确认 ledger summary 仍保留累计值。
- `pending`/`effective_consumed` 必须按 case/source 分组，不能用全局 `reserved - released - reversed`，否则多 case 或非消费 REVERSE 会误抵扣。
- `REVERSE` 当前未持久化 target account，按 `source_type=LEAVE_REVOKE` 识别消费冲正是与现有 `LeaveApprovalService` 兼容的最小方案；不得把其他来源 REVERSE 计入消费。
- 预览必须先做行范围授权再检查状态，避免用 422 枚举范围外员工；terminated/archived 与 on-behalf submit 必须同码。
- 不新增 RELEASE/REVERSE 行，不修改历史，不触发冻结期写失败。

#### Verification

- `LeaveEquationTest`/`LeaveLedgerBalanceTest`：
  - `RESERVE` 当前日 + 未来 `RELEASE/CONSUME` + 当前日 `REVERSE`：当前日 `pending=0`、`effective_consumed=0`、balance 不变；未来日 `pending=0`、`effective_consumed=0`、balance 不变；
  - 非消费 REVERSE 不影响 `pending/effective_consumed`；
  - 多 case 同类型时各自独立；
  - 同日 consume→reverse 仍恢复净额。
- `LeaveWorkflowEffectTest`：真实未来假提交→批准→撤销，当前日和未来请假日的余额/ledger；断言账本行数/日期不变、`pending=0`、`used=0`、`available=7200`；`audit_events` 中该 case 的 `time.leave.request.revoked` 恰 1 条、`workflow.effect.reversed` 恰 1 条，重放不增。
- `LeavePolicyAndOnBehalfTest`：terminated 和 archived 员工对同一载荷 `/preview` 与 `/on-behalf` 均 422 `EMPLOYMENT_NOT_ACTIVE`，cases/ledger/projections 前后不变；范围外 404；ACTIVE 正向 200/201；通用 self request 同守卫。
- `TimeEndpointsTest`：balance payload 当前字段与 ledger summary 累计字段同时正确；DAY/HOUR 账户均正确。
- 运行：
  ```bash
  cd backend
  ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
    --filter='LeaveEquationTest|LeaveLedgerBalanceTest|LeaveWorkflowEffectTest|LeavePolicyAndOnBehalfTest|TimeEndpointsTest|LeaveRevokeFreezeTest'
  ```

---

### Step 10

#### Target

- 模块：Frontend 页面与组件。
- 文件：
  - `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue`
  - `frontend/src/modules/time/travel/components/TravelReportPanel.vue`
  - `frontend/src/modules/talent/training/pages/TrainingWorkspacePage.vue`
  - `frontend/src/modules/platform/pages/BenefitsPage.vue`
  - `frontend/src/modules/time/attendance/components/AttendanceShiftAdmin.vue`
  - `frontend/src/modules/people/employees/components/EmployeeSummary.vue`
  - `frontend/tests/unit/leaveWorkspaceTabs.spec.ts`
  - `frontend/tests/unit/LeaveWorkspace.spec.ts`
  - `frontend/tests/unit/TravelWorkspace.spec.ts`
  - `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts`
  - `frontend/tests/unit/BenefitsWorkspace.spec.ts`
  - `frontend/tests/unit/attendanceShiftAdmin.spec.ts`
  - `frontend/tests/unit/EmployeeDetailPage.spec.ts`

#### Current Behavior

- Leave reports 页签 capability 写成不存在的 `time.leave.report.read`，永久隐藏。
- TravelReportPanel 在日期缺失/请求失败时残留 `asOf/sourceHash/total`，与错误同屏。
- Leave/Training/Benefits 三个受控日期控件使用 `@change`，在 `:model-value` 模式下选择后旧值早退、不发 `as_of` 请求。
- AttendanceShiftAdmin 同时渲染 `BusinessForm #actions` 和 `FormDrawer` 默认 footer，底部保存无处理器。
- EmployeeSummary 将 `position_title:null` 的未分配岗位显示为“无权查看”。

#### Change

1. `LeaveWorkspacePage.vue`：
   - `TABS` reports 的 capability 改为 `time.leave.read`；
   - 日期控件 `:model-value="leaveRequestAsOf ?? ''"` 的监听由 `@change` 改为 `@update:model-value`。
2. `TrainingWorkspacePage.vue:419` 和 `BenefitsPage.vue:884`：保留 `:model-value`，监听改为 `@update:model-value`；不改变各自 handler 对空字符串的现有处理。
3. `TravelReportPanel.vue`：
   - 增加统一清理 helper，清 `rows=[]`、`total=0`、`asOf=''`、`sourceHash=''`、`errorCode=''`、`errorRequestId=null`；
   - 在 `load()` 开始、缺日期早退分支、catch 分支调用；校验/错误消息随后按分支设置；
   - 模板可保留 `v-if="errorMessage === '' && asOf !== ''"` 作为防御，但不改变成功态展示。
4. `AttendanceShiftAdmin.vue`：
   - 删除 `BusinessForm` 内 `#actions` 的取消/提交按钮；
   - 使用 `FormDrawer` 唯一 `#footer`（或默认 footer + `@confirm="submit"`），保留 `attendance-shift-submit` testid；
   - 传入 `:confirm-loading="saving"`，footer 取消使用 slot `cancel` 走统一关闭路径；
   - `BusinessForm @submit="submit"` 保留以支持键盘提交。
5. `EmployeeSummary.vue::positionValue()`：
   - `current_assignment` key 缺失或非对象（masked/不可用）→ `HIDDEN`；
   - `current_assignment` 为 null 或 `position_id` 为 null/0 且 `position_title` 为 null/空 → `未分配岗位`；
   - `position_id>0` 且 `position_title` 为空 → `岗位 #id`；
   - `position_title` 为 masked 对象 → `无权查看`；
   - 正常 title → `text(title)`。
6. 不修改 `BusinessDatePicker`、`FormDrawer`、`BusinessForm` 共享组件；不修改 `TravelReportPanel` 的两个 `v-model` 日期控件；不修改其他 `v-model` 日期用法。
7. 测试更新：
   - `leaveWorkspaceTabs.spec.ts` 移除假 `time.leave.report.read`，补 `time.leave.read` 下 reports 可见/`?tab=reports` 选中；日期测试由 emit `change` 改为 emit `update:modelValue`；
   - `TrainingWorkspaceTabs.spec.ts`、`BenefitsWorkspace.spec.ts` 同样改为真实 `update:modelValue` 时序；
   - `TravelWorkspace.spec.ts` 增加 success→reset 清空元数据、success→失败清空元数据、再次成功恢复新元数据；
   - `attendanceShiftAdmin.spec.ts` 增加打开抽屉后取消/提交各 1 个、footer 提交触发 POST 一次；
   - `EmployeeDetailPage.spec.ts` 增加 present-null 未分配岗位、positive id 无 title 回退 `岗位 #id`、omitted/masked 仍“无权查看”；
   - `LeaveWorkspace.spec.ts` 增加 DAY/HOUR 账户在撤销后 `pending/used` 展示为 0（消费后端当前有效字段）。

#### Reason

这些缺陷分别是错误 capability、未清状态、受控组件事件误用、重复动作区、present-null 与 absent/masked 混淆；均可在页面层最小修复，不需要改共享组件或后端。

#### Risk

- 日期 handler 仍忽略空字符串（清空不自动查询），这是既有行为；本次只修“选择日期不提交”，不要顺带改变清空语义。
- 修改三个调用点为 `@update:model-value` 后，测试不能再直接 emit `change`，否则会掩盖真实事件时序。
- 班次抽屉提交成功后是否自动关闭属于既有行为，不在本次修改。
- 其他抽屉（PositionRequirementsPanel、BenefitsPage 方案/参保）有类似重复动作迹象，但未列入 17 项，不在本步修改。

#### Verification

- 运行：
  ```bash
  pnpm --dir frontend exec vitest run \
    tests/unit/leaveWorkspaceTabs.spec.ts \
    tests/unit/LeaveWorkspace.spec.ts \
    tests/unit/TravelWorkspace.spec.ts \
    tests/unit/TrainingWorkspaceTabs.spec.ts \
    tests/unit/BenefitsWorkspace.spec.ts \
    tests/unit/attendanceShiftAdmin.spec.ts \
    tests/unit/EmployeeDetailPage.spec.ts
  ```
- 可选真实页面复核（不阻塞本任务）：reports 页签可见且可打开；travel 重置后无旧 asOf/hash；Leave/Training/Benefits 选择日期后请求带新 `as_of`；班次抽屉仅一组动作且 footer 保存 POST 一次；员工详情未分配岗位显示“未分配岗位”。若未执行，记录 `NOT RUN`，不以浏览器证据作为完成前置。

---

### Step 11

#### Target

- 模块：契约生成物、文档、最终自检。
- 文件：
  - `docs/openapi/openapi.yaml`
  - `docs/audit/2026-11-25-v11-legacy-routes.md`
  - `docs/audit/2026-11-26-v2-action-gaps.json`
  - 生成物：`docs/implementation/v27/action-disposition.csv`、`docs/implementation/v27/resource-contract.json`、`backend/app/Modules/IAM/Authorization/registeredResources.generated.php`、`docs/generated/registered-resources.json`、`frontend/src/generated/api.ts`
  - 如实际 diff 产生：`backend/app/Modules/IAM/Authorization/pageActions.generated.php`、`frontend/src/generated/pageActions.ts`、`docs/generated/page-actions.json`
- 工具：`pnpm actions:generate`、`pnpm openapi:generate`、`git diff --check`；不要求 `pnpm gate:all`。

#### Current Behavior

- OpenAPI、动作缺口、路由台账和前端生成类型需要与代码变更同步；手工修改生成物会触发 `actions:check`/`openapi:check` 失败。

#### Change

1. 所有产品代码和测试完成后，运行 `pnpm actions:generate` 与 `pnpm openapi:generate`。
2. 审查生成物 diff：
   - 只接受由旧 transfer 退役、PayrollRunDetail 字段、Leave summary 字段、ledger 台账变化导致的内容；
   - 若出现无关生成变化，暂停并在第 6 节记录 Plan Adjustment。
3. 回填第 4 节 `Changed Files Tracking` 为实际 `git diff --name-only` / `git status --porcelain` 结果，并写第 7 节 Execution Log。
4. 运行 Step 1–10 所列定向单元测试/最小回归测试，记录真实结果；不要求全量测试、全量 PHPUnit/Vitest、Playwright/E2E 或真实部署闭环。若未执行某个可选检查，记录 `NOT RUN`，不得写 PASS。

#### Reason

契约、动作清单、路由台账、前端生成类型是代码正确性的一部分；必须在同一改动中保持一致。生成物同步不是“全量测试”要求，本次仍执行；验证边界按用户指示收窄为定向单元测试/最小回归。

#### Risk

- 生成器可能重写格式或无关生成物；必须逐项检查 diff。
- 本轮不运行 `pnpm gate:all`、全量后端 PHPUnit、全量前端 Vitest、Playwright/E2E 或真实部署证据；这些不是本任务完成条件。生成命令可能重写无关生成物，必须检查 diff。

#### Verification

```bash
pnpm actions:generate
pnpm openapi:generate
git diff --check
# 然后运行 Step 1–10 所列定向单元测试/最小回归测试
```

---

## 4. Changed Files Tracking

> 本节为 Coding 完成后按实际 `git status --porcelain` 结果填写的最终记录。仅列本次实现修改/新增的文件；工作树中已存在的用户侧 `docs/testing/后台管理系统全量测试与缺陷审计报告.md`、`docs/testing/evidence/R25/`、`evidence/deploy-a485129d-20261224T060607Z/` 不属于本次改动，未列入。

| File | Action | Change |
| ---- | ------ | ------ |
| `backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php` | Modify | BUG-0217：matchingBindingsForIdentity 按 capability/wildcard 过滤，阻止跨 capability 授权。 |
| `backend/app/Modules/IAM/Authorization/AssignedCaseAuthority.php` | Modify | BUG-0217：grants 增加 capability 过滤，新增当前用户动态 CASE 声明检查。 |
| `backend/app/Modules/IAM/Authorization/AssignedRunAuthority.php` | Modify | BUG-0217：grants 增加 capability 过滤，新增当前用户动态 PAYROLL_RUN 声明检查。 |
| `backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php` | Modify | BUG-0217：按请求 capability 展开动态行，移除全库动态声明开关并增加防御过滤。 |
| `backend/app/Modules/IAM/Authorization/ObjectAllowedActionResolver.php` | Modify | BUG-0176：void-correction 投影要求 CORRECTION + OPEN + pre-publish。 |
| `backend/app/Modules/IAM/Authorization/registeredResources.generated.php` | Modify | 生成物：同步旧 transfer DEPRECATED disposition 与资源契约。 |
| `backend/app/Modules/Lifecycle/Services/ChecklistService.php` | Modify | BUG-0197：终态 DONE/WAIVED 返回 409 且不覆盖完成事实。 |
| `backend/app/Modules/Organization/Services/PositionService.php` | Modify | BUG-0218：非空 org_unit_id 校验存在/ACTIVE/起始日有效期，null 保持合法。 |
| `backend/app/Modules/Payroll/Http/Controllers/PayrollRunController.php` | Modify | BUG-0176：detail state 传入 run_type/correction_status。 |
| `backend/app/Modules/People/Http/Controllers/EmploymentController.php` | Modify | BUG-0216/0029：transfer 返回 410；BUG-0185：terms 拒绝工资字段。 |
| `backend/app/Modules/People/Services/AssignmentHostValidator.php` | Modify | BUG-0192：共享组织/岗位 host 校验，覆盖存在、同组织、ACTIVE、有效期。 |
| `backend/app/Modules/People/Services/AssignmentService.php` | Modify | BUG-0192：直接任职改走共享岗位校验。 |
| `backend/app/Modules/People/Services/PeopleEmploymentWriterService.php` | Modify | BUG-0192：Lifecycle/共享 writer 改走共享岗位校验。 |
| `backend/app/Modules/People/Services/TermsService.php` | Modify | BUG-0185：防御性拒绝工资字段，追加条款继承旧兼容工资。 |
| `backend/app/Modules/Time/Http/Controllers/LeaveController.php` | Modify | BUG-0171：余额映射当前有效口径；BUG-0172：preview/request 使用 activeSubjectEmployment。 |
| `backend/app/Modules/Time/Http/TimeRequestScope.php` | Modify | BUG-0172：抽取 activeSubjectEmployment，统一先 scope 后 active/archived 校验。 |
| `backend/app/Modules/Time/Services/LeaveApprovalService.php` | Modify | BUG-0208：删除内层重复 revoked 审计，保留外层唯一审计。 |
| `backend/app/Modules/Time/Services/LeaveBalanceService.php` | Modify | BUG-0171：输出 pending/effective_consumed 派生字段。 |
| `backend/app/Modules/Time/Services/LeaveEquation.php` | Modify | BUG-0171：按 case/source 派生当前 pending 与 effective_consumed，保留累计字段。 |
| `backend/routes/api.php` | Modify | BUG-0216/0029：旧 transfer 移除 IdempotentCommand，保留认证/CSRF/capability。 |
| `backend/tests/Contract/OpenApiSchemaContractTest.php` | Modify | BUG-0216/0029：retired transfer 410 契约与全路由 action callability 测试。 |
| `backend/tests/Feature/Authorization/FeatureAccessVersusRowScopeTest.php` | Modify | BUG-0217：动态 CASE capability 隔离回归。 |
| `backend/tests/Feature/Authorization/DynamicAnchorIsolationTest.php` | Add | BUG-0217：Q/R 建批次、RECRUITER 委托/加班审批、Q/R 结算的 HTTP 403 零写入。 |
| `backend/tests/Feature/IAM/AssignedRunAuthorityTest.php` | Modify | BUG-0217：动态 PAYROLL_RUN capability 隔离与 constrain 回归。 |
| `backend/tests/Feature/Imports/OrganizationImportHandlersTest.php` | Modify | BUG-0218：import commit 阶段组织失效负例。 |
| `backend/tests/Feature/Lifecycle/OnboardingEffectTest.php` | Modify | BUG-0192：审批期间岗位失效的 effect 兜底。 |
| `backend/tests/Feature/Lifecycle/SecondmentTest.php` | Modify | BUG-0192：借调岗位引用负例。 |
| `backend/tests/Feature/Lifecycle/ChecklistTerminalStateTest.php` | Add | BUG-0197：终态改判、replay、完成时间与审计不变量。 |
| `backend/tests/Feature/Organization/PositionApiTest.php` | Modify | BUG-0218：不存在/无效组织与 null 公司级岗位正负例。 |
| `backend/tests/Feature/Payroll/CorrectionRunTest.php` | Modify | BUG-0176：regular/correction/void 生命周期投影。 |
| `backend/tests/Feature/Payroll/PayrollHttpLifecycleTest.php` | Modify | BUG-0176：HTTP detail allowed_actions 与真实 guard 对照。 |
| `backend/tests/Feature/People/CrossLegalEntityTest.php` | Modify | BUG-0216/0029：旧 transfer 410 且零业务写入。 |
| `backend/tests/Feature/People/EmploymentWriteTest.php` | Modify | BUG-0192：不存在/跨组织/停用/超期/null 岗位正负例。 |
| `backend/tests/Feature/People/TermsVersionTest.php` | Modify | BUG-0185：工资字段 422、旧兼容工资继承与正常条款回归。 |
| `backend/tests/Feature/Time/Http/TimeEndpointsTest.php` | Modify | BUG-0171/0172：余额/台账当前口径与状态负例。 |
| `backend/tests/Feature/Time/LeaveLedgerBalanceTest.php` | Modify | BUG-0171：当前/未来 as_of、多 case、净余额不变量。 |
| `backend/tests/Feature/Time/LeavePolicyAndOnBehalfTest.php` | Modify | BUG-0172：terminated/archived preview/submit 一致 422 零写入。 |
| `backend/tests/Feature/Time/LeaveWorkflowEffectTest.php` | Modify | BUG-0171/0208：未来假撤销计数与 revoked 审计精确一条。 |
| `backend/tests/Unit/Authorization/AllowedActionResolverTest.php` | Modify | BUG-0176：void-correction 状态矩阵与 fail-closed 用例。 |
| `backend/tests/Unit/Time/LeaveEquationTest.php` | Modify | BUG-0171：pending/effective_consumed 派生与非消费 REVERSE 边界。 |
| `docs/audit/2026-11-25-v11-legacy-routes.md` | Modify | BUG-0219：补 subscription-executions 行，计数更新为 453/447/6/292。 |
| `docs/audit/2026-11-26-v2-action-gaps.json` | Modify | BUG-0216/0029：旧 transfer disposition 改为 DEPRECATED 并更新原因。 |
| `docs/generated/registered-resources.json` | Modify | 生成物：同步旧 transfer 与资源契约。 |
| `docs/implementation/v27/action-disposition.csv` | Modify | 生成物：旧 transfer DEPRECATED disposition 同步。 |
| `docs/implementation/v27/resource-contract.json` | Modify | 生成物：服务动作原因/资源契约同步。 |
| `docs/openapi/openapi.yaml` | Modify | 旧 transfer 410 退役；TermsCreate 工资禁止说明；PayrollRunDetail correction_status；Leave 当前口径字段说明。 |
| `frontend/src/generated/api.ts` | Modify | 生成物：同步 transfer 410、PayrollRunDetail、TermsCreate、Leave 类型。 |
| `frontend/src/modules/people/employees/components/EmployeeSummary.vue` | Modify | BUG-0213：区分未分配岗位、岗位 #id、omitted/masked。 |
| `frontend/src/modules/platform/pages/BenefitsPage.vue` | Modify | BUG-0222：日期监听改为 @update:model-value。 |
| `frontend/src/modules/talent/training/pages/TrainingWorkspacePage.vue` | Modify | BUG-0222：日期监听改为 @update:model-value。 |
| `frontend/src/modules/time/attendance/components/AttendanceShiftAdmin.vue` | Modify | BUG-0223：删除重复动作区，改用 FormDrawer 唯一 footer。 |
| `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue` | Modify | BUG-0220：reports capability 改为 time.leave.read；BUG-0222：日期监听改为 update:modelValue。 |
| `frontend/src/modules/time/travel/components/TravelReportPanel.vue` | Modify | BUG-0221：加载/缺日期/失败统一清理 rows/asOf/sourceHash/total/错误字段。 |
| `frontend/tests/unit/BenefitsWorkspace.spec.ts` | Modify | BUG-0222：真实 update:modelValue 触发 as_of 的回归。 |
| `frontend/tests/unit/EmployeeDetailPage.spec.ts` | Modify | BUG-0213：present-null、position id 回退、omitted/masked 四象限。 |
| `frontend/tests/unit/LeaveWorkspace.spec.ts` | Modify | BUG-0171：DAY/HOUR 撤销后 pending/used 为 0 的前端契约回归。 |
| `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts` | Modify | BUG-0222：真实 update:modelValue 触发 as_of 的回归。 |
| `frontend/tests/unit/TravelWorkspace.spec.ts` | Modify | BUG-0221：重置/失败元数据清理与再次成功恢复。 |
| `frontend/tests/unit/attendanceShiftAdmin.spec.ts` | Modify | BUG-0223：唯一动作组与 footer 提交一次。 |
| `frontend/tests/unit/leaveWorkspaceTabs.spec.ts` | Modify | BUG-0220/0222：真实 reports capability 与 update:modelValue 时序。 |
| `docs/plans/2026-12-25-r25-17-defects-remediation-implementation-plan.md` | Add | 本任务实现计划；执行完成后回填 Changed Files Tracking 与 Execution Log。 |

## 5. Verification Checklist

### 5.1 主流程验证

- [ ] Q/R 创建薪资批次、RECRUITER 创建/撤销委托与审批加班、Q/R 结算加班全部 403，相关业务表零新增；合法 Q review、R approve/publish、HR decide、RECRUITER 读 assigned case 成功。
- [ ] 旧 transfer 授权请求返回 410 `LEGACY_WRITE_RETIRED`，replacement 正确，employments/assignments/cases 零变化；正式 `/v1/lifecycle/transfers` 仍能创建/审批/应用 assignment effect。
- [ ] `LegacyRouteInventoryTest` 两项全绿；实际 453 操作与台账一致。
- [ ] 不存在/无效组织创建岗位 422 零写入；不存在/跨组织/停用/超期岗位任职 422 零写入；有效岗位/任职与 null 组织/岗位正向成功。
- [ ] direct terms 带工资字段 422 零版本/审计；追加非工资条款保留旧兼容工资；正式 salary-change/Payroll compensation 仍成功。
- [ ] 清单 PENDING→DONE/WAIVED 成功；DONE→WAIVED、WAIVED→DONE、同状态新 key 409，`completed_at/waiver/audit` 不变；同 key replay 200。
- [ ] Payroll CLOSED REGULAR detail 不投影 void-correction；CORRECTION OPEN pre-publish 投影；VOID/PUBLISHED/PAID/CLOSED 不投影；真实 regular void 仍 409。
- [ ] 未来请假批准后撤销：当前日和未来请假日的 API/UI `pending=0、used=0`、净余额 7200；ledger 原行不改；一次撤销恰好一条 `time.leave.request.revoked`。
- [ ] terminated/archived 员工 preview 与 on-behalf submit 同为 422 `EMPLOYMENT_NOT_ACTIVE`，cases/ledger/projections 零变化。
- [ ] 五个 UI 场景：reports 页签可见、travel reset 无残留、三个日期控件提交 as_of、班次抽屉单组动作可提交、未分配岗位显示“未分配岗位”。

### 5.2 关联流程验证

- [ ] `PermissionProjection`/`EloquentPrincipalAuthorityReader` 仍返回用户全部动态能力；wildcard/SUPER_ADMIN、无对象动态声明、角色到期/撤销仍正确。
- [ ] Reporting `effectiveBindings()` 消费者不再收到跨 capability 动态行，正常字段/导出权限不回归。
- [ ] Lifecycle onboarding/transfer/secondment 正向流程在共享岗位校验下仍成功；stale effect 被拒绝且无部分写入。
- [ ] Terms 旧兼容工资继承后 Payroll snapshot 仍按既有优先级读取；不引入新 blocker/零工资。
- [ ] Leave `LeaveReportService` 月度累计、PayrollInputDirectory 净额、TimeFact 版本、离职折算、LedgerReconcile 均不回归。
- [ ] Payroll 前端 `canVoidCorrection` 与后端 `allowed_actions` 一致，不重复修改前端 gate。

### 5.3 边界情况验证

- [ ] 动态锚点：多 capability 混合、不同 authVersion、角色有效期边界、对象成员移除、无匹配对象时 declaration row 只开 feature 不开对象。
- [ ] 引用完整性：null 组织/岗位、组织/岗位起始日边界、跨组织岗位、审批期间岗位停用、历史孤儿数据只读。
- [ ] Terms：空值/null 工资字段、`base_salary_cents=0`、旧版本有工资/无工资、非单调生效日。
- [ ] Checklist：入职与离职任务、同 key 重放、并发/锁行、未知状态。
- [ ] Payroll：REGULAR/CORRECTION/OFF_CYCLE/BONUS、全部 pre-publish、CANCELLED/VOID、SOD/MFA。
- [ ] Leave：跨月/跨年、多个 case、DAY/HOUR、非消费 REVERSE、重复撤销、关闭工资期间、未来 as_of、取消在途 hold。
- [ ] UI：清空日期、重复点击、失败后重试、present-null/absent/masked 三种员工字段形态。

### 5.4 Test（必需）与可选静态检查

> **本轮验证边界：** 用户明确要求**不需要全量测试，单元测试即可**。因此本计划只要求 Step 1–10 的定向单元测试/最小回归测试；全量测试、真实 E2E 和 `gate:all` 不作为阻塞条件。

- [x] **必需**：后端 Step 1–9 定向 PHPUnit 测试通过；最终合并套件 303 tests / 2231 assertions OK。
- [x] **必需**：前端 Step 10 定向 Vitest 通过；7 files / 205 tests OK。
- [x] **必需**：每个修复点保留 RED→GREEN 证据；未运行检查已记录为 `NOT RUN`，未写成 PASS。
- [—] **不要求**：全量后端 PHPUnit、全量 Frontend Vitest、全量 Contract/Feature/Integration/Architecture suite、Playwright/E2E、真实部署闭环。
- [—] **不要求**：`pnpm gate:all`；该命令不在本任务完成条件内。
- [x] **可选、非阻塞**：已运行 `pnpm typecheck`、`pnpm actions:check`、`pnpm openapi:check`、`pnpm openapi:lint`、`pnpm openapi:validate`；`pnpm lint` 与 build 未运行，标记 `NOT RUN`。

### 5.5 真实闭环与验收边界

- 本轮不要求真实部署、Playwright/E2E、真实 API/DB 闭环或截图证据；这些不作为 Coding 完成前置。
- 定向单元测试/最小回归测试通过即可作为本任务完成验证。
- 如另行执行真实环境验证，应独立记录请求 ID、前后数据计数和脱敏证据，不写入 Cookie/CSRF/密码等敏感值；未执行项记录 `NOT RUN`。

### 5.6 实际验证结果

- 后端合并定向套件：`OK (303 tests, 2231 assertions)`。
- 前端定向 Vitest：`Test Files 7 passed (7); Tests 205 passed (205)`。
- `pnpm typecheck`：exit 0。
- `pnpm actions:check`：OK（38 pages / 210 page actions / 49 service actions / 49 write gaps）。
- `pnpm openapi:check`：OK；`pnpm openapi:lint`：OK（353 paths / 453 operations / 3.1.0）。
- `pnpm openapi:validate`：valid；19 个 warning，其中 transfer 退役操作的“无 2xx”警告为预期，其余为既有 warning。
- `git diff --check`：无输出。
- `NOT RUN`：全量 PHPUnit、全量 Vitest、`pnpm gate:all`、Playwright/E2E、真实部署闭环、`pnpm lint`、frontend build。

---

## 6. Plan Adjustment

### Plan Adjustment 0 — Plan Self-Review Revision（Coding 前）

- 原计划：第 1.3/5.4/5.5 节把全量 PHPUnit、Pint/PHPStan、capability/arch、OpenAPI/action checks、全量前端测试、`pnpm gate:all` 和真实部署闭环列为完成条件。
- 新发现：用户本轮明确要求“不需要全量测试，单元测试即可”；仓库 `AGENTS.md` 规则 22 也明确 V2.7 不要求全量 `gate:all`；历史 M10 集成记录同样把 `gate:all` 标为 NOT RUN，并保留定向测试边界。
- 为什么需要调整：避免把全仓库回归、真实环境和未要求模块纳入本任务，保持 17 项缺陷修复的范围和验证成本最小。
- 新增/修改范围：仅修改本计划文档的验证边界；不新增产品代码、测试文件、迁移或生成物范围。定向单元测试/最小回归测试仍保留。
- 风险与验证：单元测试覆盖弱于全量集成/真实环境，可能漏掉跨模块回归；执行时保留 RED→GREEN 和最小 HTTP/DB 回归，若发现某项缺陷无法由定向测试证明，登记 Plan Adjustment 后再扩大测试范围。
- 等待确认：否（计划已按用户指令修正，现等待整体计划批准）。

执行结果：Coding 过程中未新增 Plan Adjustment；所有产品/测试/契约修改均在计划允许文件范围内，未发现需扩大范围的遗漏。

执行中如出现以下情况，必须暂停并在此记录，等待用户确认：

- 原计划文件/行为与调查不一致；
- 需要修改 Plan 之外的产品代码、测试、迁移、OpenAPI 或生成物；
- 发现需要扩大范围才能关闭某项缺陷；
- 生成物出现无关 diff 或门禁要求额外变更。

记录模板：

```text
### Plan Adjustment N

- 原计划：
- 新发现：
- 为什么需要调整：
- 新增/修改范围：
- 风险与验证：
- 等待确认：是
```

---

## 7. Execution Log

### Step 1 Completed

- 修改 IAM dynamic CASE/PAYROLL_RUN 授权隔离和 authorizer capability 过滤。
- RED：新增用例在未修复时返回错误的 read/review grant；GREEN：定向授权测试 20 tests / 147 assertions OK。

### Step 2 Completed

- 旧 transfer 固定 410；OpenAPI retired operation；移除 IdempotentCommand；新增 route action callability 测试。
- `OpenApiSchemaContractTest` 32 tests / 580 assertions OK；`CrossLegalEntityTest` 6 tests / 26 assertions OK；`actions:check`、`openapi:check` OK。

### Step 3 Completed

- legacy 台账补齐 subscription-executions 行，头部更新为 453/447/6/292。
- `LegacyRouteInventoryTest` 8 tests / 27 assertions OK。

### Step 4–7 Completed

- 岗位/任职引用校验、Terms 工资字段边界、Checklist 终态保护完成。
- People/Organization/Import/Lifecycle 定向测试 72 tests / 557 assertions OK；代理额外回归覆盖 Terms/Onboarding/Secondment/Checklist，均 GREEN。

### Step 8 Completed

- Payroll detail 传入 `run_type/correction_status`，void-correction 投影对齐真实 guard；OpenAPI 补 `correction_status`。
- `AllowedActionResolverTest|CorrectionRunTest|PayrollHttpLifecycleTest|PayrollWorkspaceTest` 110 tests / 361 assertions OK。

### Step 9 Completed

- Leave 当前有效 pending/used 派生、preview/request active guard、单次 revoked 审计完成；OpenAPI 补当前口径说明。
- Time 定向测试 74 tests / 730 assertions OK；代理额外回归 79 tests / 535 assertions OK。

### Step 10 Completed

- 五个前端缺陷修复，未改共享组件；前端定向 Vitest 7 files / 205 tests OK；`pnpm typecheck` 通过。

### Step 11 Completed

- 已运行 `pnpm actions:generate`、`pnpm openapi:generate`、`pnpm actions:check`、`pnpm openapi:check`。
- 最终后端合并定向套件：303 tests / 2231 assertions OK。
- `pnpm openapi:lint` OK（453 operations）；`pnpm openapi:validate` 通过但有 19 个既有 warning；`git diff --check` OK。
- 未运行全量 PHPUnit、全量 Vitest、`pnpm gate:all`、Playwright/E2E 或真实部署闭环，按用户验证边界标记 `NOT RUN`，不声明 PASS。
