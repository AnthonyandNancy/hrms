# V2.6 全量搜索/表单与异动动作整改 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把后台管理端的业务筛选统一到左 label、显式查询/重置的 `SearchPanel + SearchField`，把业务表单字段统一到真实 `ElFormItem` 的 `BusinessForm + BusinessField`，并把入职、转正、调岗、调薪、借调、离职统一收敛为员工详情和异动台账中的“发起异动”动作，同时清除用户可见的英文业务动作与原始枚举泄漏。

**Architecture:** 复用现有 V2.6 共享 UI 原语，不新增第二套表单/搜索抽象。先补强静态审计和测试，再按 People、Platform、Talent、Time、Payroll、Reporting 分批迁移；异动动作保留六个独立 capability 和现有 Lifecycle/Workflow API，只合并前端入口与类型选择。

**Tech Stack:** Vue 3.5, TypeScript, Element Plus, Pinia, Vue Router, Vitest, Playwright, Vite, pnpm.

## Global Constraints

- 只修改本计划列出的范围；发现额外文件必须先暂停并提交 Plan Adjustment。
- 不改变已有 page_code、capability、data scope、字段档位、路由、API、OpenAPI 或数据库结构。
- 不新增员工自助能力，不把管理页面改成自助页面。
- 不改变 Lifecycle/Workflow 状态机、审批语义或生效日期语义。
- 不改变 Payroll 金额整数分规则、Reporting 跨模块 owner 边界、Time subject 语义。
- 主界面 zh-CN；能力码、API 路径、字段档位、状态码和既有技术标识允许英文。
- `Offer` 是现有产品术语；保留产品术语的一致性，不为了“去英文”机械改写。
- 业务字段必须使用真实 `ElFormItem`；不得用手写 `<label>` 作为字段标签。
- 筛选使用 `SearchPanel + SearchField`，显式查询/重置；不得在控件变化时自动请求。
- 保留现有 `data-testid`，除非测试同步迁移且没有外部自动化依赖。
- 不进行无关重构、不提前抽象未来能力、不修改无关样式。
- 不要求全量 `gate:all`、37 路由全量视觉矩阵或全量像素基线；本次触及的测试、typecheck、lint、build 和 UI/copy 审计必须真实执行。

## 范围与文档冲突

`docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md` 明确排除了：

- 198 个 Vue 文件全量迁移；
- 464 处手写 label 全量清零；
- 全量 37 路由视觉矩阵。

本次已确认需求要求全项目检查搜索、表单和英文动作文案，因此本计划**显式扩大**旧 V2.6 Plan 的前端 UI 范围。该扩展不改变后端授权、API、状态机或数据结构。

---

# 1. Goal

## 1.1 本次修改目标

1. 全项目业务后台的搜索/筛选统一为左 label、显式“查询/重置”。
2. 全项目业务表单字段统一为 `BusinessForm + BusinessField`，真实 `ElFormItem`、`prop`、`rules`、字段错误。
3. 员工详情和异动台账统一使用“发起异动”入口；六类动作按 capability 过滤。
4. 清除用户可见的英文业务动作、原始 lifecycle 枚举和未映射的 Offer 状态。
5. 通过静态审计和针对性测试防止回退。

## 1.2 不包含内容

- 不改变任何后端模块、数据库 migration、Workflow effect handler、Payroll 计算或 Reporting contract。
- 不新增 lifecycle 类型、页面路由、菜单、capability 或角色模板。
- 不迁移登录页原生表单（登录 hydration 前可用性例外）。
- 不机械迁移纯语义 `<label>`（例如 checkbox 的可访问名称），除非它实际承担字段标签。
- 不重写未触及的表格、卡片、图表、上传、树选择器或布局。
- 不新增 i18n 框架；继续使用现有中文 label/dictionary 函数。
- 不运行全量 `gate:all`、全量 37 路由 E2E 或全量视觉黄金基线。

## 1.3 成功标准

1. 业务筛选控件使用 `SearchPanel + SearchField`；修改控件不自动请求，点击查询/重置才请求。
2. 业务表单字段使用真实 `BusinessField`/`ElFormItem`；服务端字段错误能显示在对应字段旁。
3. 员工详情只显示一个“发起异动”入口；“入职/转正/调岗/调薪/借调/离职”在抽屉内按 capability 显示。
4. 页面不再直接显示 `onboarding`、`secondment` 等 lifecycle 原始枚举。
5. 现有员工、异动、合同、部门、岗位、Payroll、Benefits、Talent、Time 业务断言保持通过。
6. UI 原语审计、用户文案审计、typecheck、lint、build 真实执行；未执行项明确 `NOT RUN`。

---

# 2. Current Understanding

## 2.1 当前实现方式

### 共享 UI 原语

- `frontend/src/shared/ui/SearchPanel.vue`
  - 真实 `ElForm`，`label-position="left"`。
  - 显式 `query/reset` 事件；typed model 和 defaults snapshot。
  - 当前仅 5 个业务调用点。
- `frontend/src/shared/ui/SearchField.vue`
  - 真实 `ElFormItem`，左 label。
- `frontend/src/shared/ui/BusinessForm.vue`
  - 默认 `labelPosition="left"`、`labelWidth="112px"`、`columns=1`。
  - 支持 `rules`、`submitError`、`fieldErrors`。
- `frontend/src/shared/ui/BusinessField.vue`
  - 真实 `ElFormItem`，支持 `prop`、`rules`、`error`、`span`、`help`。
- `frontend/src/shared/ui/FormDrawer.vue` / `FormDialog.vue`
  - body 为唯一滚动区，字段错误和提交错误在 body 内；关闭/焦点契约已工作。

### 实际项目现状

调查统计（`frontend/src/modules`，仅业务组件）：

| 项目 | 数量 |
|---|---:|
| 含表单/筛选的业务 Vue 文件 | 100 |
| 含手写 `<label>` 的业务 Vue 文件 | 96 |
| 手写 `<label>` 总数 | 417 |
| `BusinessForm` 挂载点 | 69 |
| 真正消费 `BusinessField` 的业务文件 | 2 |
| `SearchPanel` 业务调用点 | 5 |
| 含筛选且仍手写 label 的文件 | 18 |

已合规样板：

- `EmployeeFilter.vue`、`AttendanceWorkspacePage.vue`、`TravelRequestsPanel.vue`、`PerformanceWorkspacePage.vue`、`RequisitionWorkspacePage.vue` 的 `SearchPanel + SearchField`。
- `MovementFormDrawer.vue` 与 `EmployeeProfileSection.vue` 的 `BusinessForm + BusinessField`。

主要违规模式：

- `BusinessForm` 内继续使用 `<label><span>标签</span><控件/></label>`；
- 筛选控件 `@change`/`@input` 直接触发查询；
- 手写 `<small>` 显示字段错误，未绑定 `ElFormItem`；
- 页面使用 2 列/自定义 flex 字段布局，未从左 label 契约出发。

### 异动动作

`EmployeeDetailPage.vue`

→ `allowedMovementKinds(session.capabilities)`

→ `EmployeeSummary.vue`

→ 每个 kind 一个按钮

→ `openMovement(kind)`

→ `MovementFormDrawer`

→ `createMovement()`

→ Lifecycle/Workflow API。

`EmployeeSummary.vue` 的标签映射只有：

- `probation`
- `transfer`
- `salary`
- `offboarding`

`onboarding`、`secondment` 缺少映射，模板 `MOVEMENT_LABELS[kind] ?? kind` 直接显示英文枚举。

六类动作分别受以下 capability 约束：

- `lifecycle.onboarding.manage`
- `lifecycle.probation.manage`
- `lifecycle.transfer.manage`
- `lifecycle.terms.manage`
- `lifecycle.secondment.manage`
- `lifecycle.offboard.manage`

`hr-movements` 页面由 `lifecycle.case.read` 控制。既有 IA 文档明确要求“发起异动”作为唯一动作入口，并在类型弹窗中选择六类。

### 英文文案

- `EmployeeSummary.vue`：原始 `kind` fallback。
- `talent/recruiting/api.ts`：
  - `PIPELINE_STAGES` 中 `OFFER` label 为 `offer`；
  - `MOVABLE_STAGES` 同样。
- `CandidatePipeline.vue`：`Offer {{ candidate.offerStatus }}` 直接显示原始状态。
- 少量说明性英文：`SELF / MANAGED / COMPANY`、`Lifecycle`、`effect`、`allowed_actions`。
- 能力码、API、字段档位、技术状态码属于允许保留的英文标识。
- `Offer` 是既有产品术语，需统一使用，不机械删除。

## 2.2 数据流 / 调用链

### 搜索/筛选

页面局部 ref/reactive
→ 筛选控件
→ `load()`/`applyFilters()`
→ 模块 API
→ 后端查询。

V2.6 目标：

页面 draft/model
→ `SearchPanel`
→ `query/reset` 事件
→ 页面应用筛选
→ 模块 API。

### 业务表单

页面 `draft/form`
→ 手写 label + Element Plus 控件
→ 本地校验/`fieldErrors`
→ 提交函数
→ 模块 API。

V2.6 目标：

页面 `draft/form`
→ `BusinessForm`
→ `BusinessField`（真实 ElFormItem）
→ 本地 `rules` + 服务端 `fieldErrors`
→ 原提交函数
→ 原模块 API。

### 异动

员工详情
→ capability 过滤后的统一“发起异动”按钮
→ `MovementFormDrawer`
→ 类型下拉（capability 过滤）
→ 对应 API
→ Workflow Case / Effect。

## 2.3 已确认的影响范围

直接修改：

- 共享 UI 审计与必要契约；
- 员工异动入口和类型选择；
- 18 个筛选消费点；
- 约 78 个非筛选业务表单文件；
- 招聘/异动用户可见文案；
- 相关单测、E2E 定位和 UI/copy 审计测试。

关联检查：

- 员工列表新建/异动入口；
- 异动工作台 URL query 和显式查询；
- 合同、岗位、Payroll、Benefits、Talent、Time 的现有提交 payload；
- 现有 `data-testid` 和 E2E 定位；
- `BusinessForm`/`BusinessField` 在响应式和错误场景下的表现。

无需修改：

- 后端 API、OpenAPI、capability、角色授权；
- Workflow/Lifecycle/Payroll 业务逻辑；
- 已合规的 `SearchPanel`/`BusinessField` 样板；
- 登录页原生表单；
- 与字段无关的表格、卡片、图表、上传流程。

## 2.4 文件结构

共享 UI：

- `frontend/src/shared/ui/BusinessForm.vue`
- `frontend/src/shared/ui/BusinessField.vue`
- `frontend/src/shared/ui/SearchPanel.vue`
- `frontend/src/shared/ui/SearchField.vue`
- `frontend/src/shared/ui/ImportWizard.vue`
- `scripts/audit_ui_primitives.mjs`
- `scripts/tests/audit_ui_primitives.test.mjs`
- `scripts/audit_user_copy.mjs`
- `scripts/tests/audit_user_copy.test.mjs`

异动入口：

- `frontend/src/modules/people/employees/components/EmployeeSummary.vue`
- `frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue`
- `frontend/src/modules/people/lifecycle/components/MovementFormDrawer.vue`
- `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue`
- `frontend/tests/unit/EmployeeDetailPage.spec.ts`
- `frontend/tests/unit/MovementWorkspace.spec.ts`

业务模块：见第 3 节 Step 3–9 的逐文件列表。

## 2.5 测试基线

现有 UI 审计命令：

```bash
node --test scripts/tests/audit_ui_primitives.test.mjs
node scripts/audit_ui_primitives.mjs
node --test scripts/tests/audit_user_copy.test.mjs
node scripts/audit_user_copy.mjs
```

当前基线：

- `node scripts/audit_ui_primitives.mjs`：`ok: true`，扫描 201 个 Vue 文件；
- `node scripts/audit_user_copy.mjs`：`ok: true`；
- 但现有规则不覆盖手写 `<label>`，也不覆盖小写 `offer`/lifecycle 枚举。

重点现有测试文件：

- `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- `frontend/tests/unit/EmployeeDetailPage.spec.ts`
- `frontend/tests/unit/MovementWorkspace.spec.ts`
- `frontend/tests/unit/PositionWorkspace.spec.ts`
- `frontend/tests/unit/PayrollWorkspace.spec.ts`
- `frontend/tests/unit/BenefitsWorkspace.spec.ts`
- `frontend/tests/unit/ContractWorkspace.spec.ts`
- `frontend/tests/unit/DepartmentWorkspace.spec.ts`
- `frontend/tests/unit/EmployeeListPage.spec.ts`
- `frontend/tests/unit/RecruitmentWorkspace.spec.ts`
- `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts`
- `frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts`
- `frontend/tests/unit/contractLedgerFilter.spec.ts`
- `frontend/tests/unit/managementPayslips.spec.ts`
- `frontend/tests/unit/employeeImportExportActions.spec.ts`

---

# 3. Implementation Steps

> 每一步先更新/新增失败测试，再实现，再跑相关验证。不得跳过验证或把未执行项写成 PASS。

### Step 1: 共享 UI 契约与全项目结构审计

#### Target

- Modify: `frontend/src/shared/ui/BusinessForm.vue`
- Modify: `frontend/src/shared/ui/BusinessField.vue`
- Modify: `frontend/src/shared/ui/SearchPanel.vue`
- Modify: `frontend/src/shared/ui/SearchField.vue`
- Modify: `frontend/src/shared/ui/ImportWizard.vue`
- Modify: `scripts/audit_ui_primitives.mjs`
- Test: `scripts/tests/audit_ui_primitives.test.mjs`
- Test: `frontend/tests/unit/sharedUiPrimitives.spec.ts`

#### Current Behavior

- 共享组件已支持左 label 和真实 `ElFormItem`。
- `ImportWizard.vue` 仍用外部 `<label for>` + `ElSelect`，不满足字段边界一致性。
- UI 审计只检查控件直接位于 `BusinessForm` 下、`ElFormItem` 是否有 `prop`、永久 listbox、原始 HTML 控件。
- 不检查 `BusinessForm` 内的手写 `<label>`，也不检查业务字段外部标签。

#### Change

1. 保持 `BusinessForm` 默认 `labelPosition="left"`、`labelWidth="112px"`、`columns=1`。
2. 保持 `BusinessField` 的真实 `ElFormItem` 契约，确保 `prop`、`rules`、`error`、`help` 透传；`error` 优先显示且不重复。
3. 若 `BusinessField` 在 `span`、`error`、`help` 或 `ElFormItem` 上有缺口，补最小实现；不得重写已验证行为。
4. `SearchPanel`/`SearchField` 保持显式 `query/reset`，不自动请求。
5. `ImportWizard.vue`：
   - 保留导入步骤、状态、API、`data-testid`；
   - 把三组 `<label for>` + `ElSelect` 改为 `BusinessField` 包裹；
   - 不改变文件上传、模板下载、预览、提交逻辑。
6. `audit_ui_primitives.mjs` 增加结构规则：
   - `BusinessForm` 内的字段控件必须被 `BusinessField`/`ElFormItem` 包裹；
   - 业务模板中的 `<label>` 若包住 Element Plus 字段控件，报“字段必须使用 BusinessField”；
   - 语义 checkbox/radio 的 `<label>` 通过显式、窄范围白名单允许；
   - 继续检查 `ElFormItem` 的 `prop`；
   - 不把表格文字、图表 SVG、附件上传标签误报为字段。
7. 白名单必须包含文件 + tag + 原因 + owner + 到期日；不得用目录通配吞掉整批业务页面。

#### Reason

现有共享契约正确但未推广。先让审计能稳定识别“BusinessForm 内手写标签”和“字段控件外包手写 label”，后续迁移才有可执行的全项目防线。

#### Risk

- 审计规则过宽会误伤表格 checkbox、上传标签和语义 label。
- 审计规则过窄会漏掉 `BusinessForm` 内嵌套 `FormDialog` 的表单字段。
- `ImportWizard` 是共享原语，改动影响员工、招聘等所有导入入口。
- 改动 `BusinessField` 可能破坏已工作的 `MovementFormDrawer`、`EmployeeProfileSection`。

#### Verification

```bash
node --test scripts/tests/audit_ui_primitives.test.mjs
node scripts/audit_ui_primitives.mjs
cd frontend
pnpm test:unit -- sharedUiPrimitives.spec.ts MovementWorkspace.spec.ts EmployeeProfileSection.spec.ts
```

期望：新增负例实现前 FAIL、实现后 PASS；现有 201 个 Vue 文件扫描仍 `ok: true`；`MovementFormDrawer` 与 `EmployeeProfileSection` 现有测试不回退。

---

### Step 2: 员工异动入口统一与文案修复

#### Target

- Modify: `frontend/src/modules/people/employees/components/EmployeeSummary.vue`
- Modify: `frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue`
- Modify: `frontend/src/modules/people/lifecycle/components/MovementFormDrawer.vue`
- Modify: `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue`
- Test: `frontend/tests/unit/EmployeeDetailPage.spec.ts`
- Test: `frontend/tests/unit/MovementWorkspace.spec.ts`
- Test: `frontend/tests/unit/movementDetail.spec.ts`
- Test: `frontend/tests/e2e/real/employee-records.spec.ts`
- Test: `frontend/tests/e2e/real/movement-workspace.spec.ts`

#### Current Behavior

- `EmployeeSummary.vue` 对每个 `kind` 渲染一个按钮；`MOVEMENT_LABELS` 只有 4 个映射；`onboarding`、`secondment` 直接显示英文。
- `EmployeeDetailPage.openMovement(kind)` 先设置 kind 再打开抽屉。
- `MovementFormDrawer` 内已有类型下拉和 `allowedKinds` capability 过滤。

#### Change

1. `EmployeeSummary.vue`：删除六按钮 `v-for`；增加单一 `data-testid="employee-move-open"` 的“发起异动”按钮；只在 `canMove` 且未归档时显示；不再保留 `MOVEMENT_LABELS[kind] ?? kind` 用户文案。
2. `EmployeeDetailPage.vue`：`openMovement()` 不预先决定类型；打开抽屉后由用户选择；传入当前员工 `initialEmploymentId`；保留 `movementKinds` 作为 `allowedKinds`；保留员工/组织加载和提交成功刷新。
3. `MovementFormDrawer.vue`：类型下拉只显示 `allowedKinds`；默认取第一个允许项；标题固定“发起异动 · 中文类型”；保持六类字段和现有 API 提交。
4. `MovementDetailPage.vue`：审批意见/撤回原因的 `<label>` 改为 `BusinessField`；不改变 decisions/withdraw API 和状态机。
5. 测试：更新员工详情断言为单一“发起异动”；验证六类 capability 分别出现/隐藏于抽屉类型下拉；验证员工预填和成功后刷新；移除旧 six-button testid 依赖。

#### Reason

图三英文按钮的直接根因是缺映射和动作拆分。统一入口既消除英文回退，也符合既有 IA“发起异动”的设计；同时不改变服务端授权。

#### Risk

- 现有 E2E 或单测依赖六个独立按钮 testid。
- 默认类型改为第一个允许项后，某些测试可能期望 `transfer`。
- 只有 `secondment` 权限时抽屉需正确默认到借调。
- 没有 `lifecycle.case.read` 但某类 manage 能力存在时，入口语义需与现有页面一致，不能凭前端放行 API。

#### Verification

```bash
cd frontend
pnpm test:unit -- EmployeeDetailPage.spec.ts MovementWorkspace.spec.ts movementDetail.spec.ts
```

期望：单一入口 PASS；六类 capability 过滤 PASS；员工预填 PASS；无权限不显示 PASS；原始 enum 不出现在页面文案。

---

### Step 3: 搜索/筛选共享迁移（People / Organization）

#### Target

- Modify: `frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue`
- Modify: `frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue`
- Modify: `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue`
- Modify: `frontend/src/modules/people/departments/components/DepartmentTree.vue`
- Modify: `frontend/src/modules/time/leave/components/LeaveRequestList.vue`
- Test: `frontend/tests/unit/MovementWorkspace.spec.ts`
- Test: `frontend/tests/unit/PositionWorkspace.spec.ts`
- Test: `frontend/tests/unit/contractLedgerFilter.spec.ts`
- Test: `frontend/tests/unit/DepartmentWorkspace.spec.ts`
- Test: `frontend/tests/unit/LeaveWorkspace.spec.ts`

#### Current Behavior

- `MovementWorkspacePage`：6 个手写 label；类型/状态/员工/日期/搜索变化即 `resetPageAndLoad()`。
- `PositionWorkspacePage`：5 个手写 label；只有查询按钮，无统一重置。
- `ContractWorkspacePage`：台账/模板筛选手写 label；已有独立搜索提交。
- `DepartmentTree`：树搜索手写 label，不是列表筛选生命周期。
- `LeaveRequestList`：状态 chip 与已有 `BusinessForm` 混用，内部有手写字段。

#### Change

1. `MovementWorkspacePage.vue`：筛选区改 `SearchPanel + SearchField`；使用 draft model 和 defaults snapshot；控件变化不请求；查询请求一次并重置到第 1 页；重置恢复默认并请求一次；保留 `typeFilter/statusFilter/employeeFilter/search/effectiveFrom/effectiveTo/page/view` 的 URL query 同步。
2. `PositionWorkspacePage.vue`：筛选区改 `SearchPanel + SearchField`；保留 `q/asOf/status/orgUnit/sort` 服务端查询参数；查询/重置与分页联动；树/编制 Tab 的独立查询不混入列表筛选。
3. `ContractWorkspacePage.vue`：台账搜索与模板搜索各自迁移；保留到期窗口 chip 独立视图；保留 `contract-search-submit`、`contract-template-search-submit` 等现有 testid。
4. `DepartmentTree.vue`：仅把视觉字段改为统一字段结构；树搜索是即时树过滤，不强行套列表 `SearchPanel` 的 query/reset 生命周期。
5. `LeaveRequestList.vue`：状态 chip 保留；字段 label 统一；不改变审批列表状态语义和 API。

#### Reason

这些是用户截图中最直接的筛选问题；迁移到同一契约可消除手写 label、自动请求和重复查询。

#### Risk

- 现有测试依赖自动请求或旧 label 结构。
- URL query 的保留/清理容易出错。
- Contract 台账与模板是两个独立搜索面板，不能错误合并。
- 树搜索即时过滤不应被改成显式提交。

#### Verification

```bash
cd frontend
pnpm test:unit -- MovementWorkspace.spec.ts PositionWorkspace.spec.ts contractLedgerFilter.spec.ts DepartmentWorkspace.spec.ts LeaveWorkspace.spec.ts
```

期望：修改筛选不自动请求；查询/重置各请求一次；现有服务端查询参数和分页断言 PASS。

---

### Step 4: 搜索/筛选共享迁移（Platform / Talent / Payroll）

#### Target

- Modify: `frontend/src/modules/platform/pages/SystemUsersPage.vue`
- Modify: `frontend/src/modules/platform/pages/SystemAuditPage.vue`
- Modify: `frontend/src/modules/platform/pages/WorkflowCenterPage.vue`
- Modify: `frontend/src/modules/talent/training/pages/TrainingWorkspacePage.vue`
- Modify: `frontend/src/modules/talent/training/components/TrainingRecordsPanel.vue`
- Modify: `frontend/src/modules/talent/recruiting/pages/CandidateWorkspacePage.vue`
- Modify: `frontend/src/modules/payroll/components/PayrollBatchesPanel.vue`
- Modify: `frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue`
- Modify: `frontend/src/modules/payroll/components/PayrollReportsPanel.vue`
- Test: `frontend/tests/unit/systemUsersPage.spec.ts`
- Test: `frontend/tests/unit/NotificationAuditWorkspace.spec.ts`
- Test: `frontend/tests/unit/WorkflowCenter.spec.ts`
- Test: `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts`
- Test: `frontend/tests/unit/RecruitmentWorkspace.spec.ts`
- Test: `frontend/tests/unit/PayrollWorkspace.spec.ts`
- Test: `frontend/tests/unit/managementPayslips.spec.ts`

#### Current Behavior

- SystemUsers：用户筛选 3 个手写 label。
- SystemAudit：4 个手写筛选字段；结果 chip 独立。
- WorkflowCenter：日期字段手写 label；状态/类型 chip 独立。
- TrainingWorkspace：项目/计划筛选手写 label；项目变化触发 `selectProgram`。
- TrainingRecords：员工筛选字段手写 label，查询按钮独立。
- CandidateWorkspace：需求/搜索/人才库手写 label；需求变化即 `applyFilters`。
- PayrollBatches：期间/状态手写 label；状态 `@change` 即查询。
- PayrollPayslips：员工/批次/期间手写 label。
- PayrollReports：期间/分组手写 label；分组 `@change` 即刷新。

#### Change

1. 所有页面使用 `SearchPanel + SearchField`。
2. 显式查询/重置：控件变化只更新 draft；查询调用原加载函数；重置恢复默认并调用一次原加载函数。
3. 状态/结果 chip 保留为独立可访问控件，不强行塞入 `SearchField`。
4. Payroll 保留期间校验、服务端分页、`allowed_actions`、金额整数分。
5. Candidate 保留需求 lookups 一次加载、人才库筛选、非法/越权只读语义。
6. TrainingRecords 保留员工 picker 懒加载和导出字段。
7. 保留现有 `data-testid`。

#### Reason

这些页面覆盖后台治理、招聘、培训和薪资；不再让筛选由“选择变化”隐式触发，保证一致操作语义。

#### Risk

- Payroll 状态 `@change` 自动请求的现有测试可能需要改写。
- Candidate requisition filter 的 `@change` 与 pipeline 视图绑定。
- Audit 结果 chip 和日期输入属于不同交互，不应机械统一为文本框。
- Training 的项目筛选会驱动下游 Tab 数据加载，重置时要保持所选项目/场次的有效性。

#### Verification

```bash
cd frontend
pnpm test:unit -- systemUsersPage.spec.ts NotificationAuditWorkspace.spec.ts WorkflowCenter.spec.ts TrainingWorkspaceTabs.spec.ts RecruitmentWorkspace.spec.ts PayrollWorkspace.spec.ts managementPayslips.spec.ts
```

期望：所有筛选左 label；控件变化不请求；查询/重置各请求一次；Payroll/Benefits 金额和权限断言保持。

---

### Step 5: People 业务表单字段迁移

#### Target

- Modify: `frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue`
- Modify: `frontend/src/modules/people/employees/components/EmployeeChangeList.vue`
- Modify: `frontend/src/modules/people/employees/components/EmployeeFileList.vue`
- Modify: `frontend/src/modules/people/contracts/components/ContractFormDrawer.vue`
- Modify: `frontend/src/modules/people/contracts/pages/ContractDetailPage.vue`
- Modify: `frontend/src/modules/people/departments/components/DepartmentFormDrawer.vue`
- Modify: `frontend/src/modules/people/departments/components/DepartmentMembersPanel.vue`
- Modify: `frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue`
- Modify: `frontend/src/modules/people/positions/components/PositionFormDrawer.vue`
- Modify: `frontend/src/modules/people/positions/components/PositionGradesPanel.vue`
- Modify: `frontend/src/modules/people/positions/components/PositionRequirementsPanel.vue`
- Test: `frontend/tests/unit/EmployeeListPage.spec.ts`
- Test: `frontend/tests/unit/EmployeeProfileSection.spec.ts`
- Test: `frontend/tests/unit/employeeChangeWorkflow.spec.ts`
- Test: `frontend/tests/unit/ContractWorkspace.spec.ts`
- Test: `frontend/tests/unit/DepartmentWorkspace.spec.ts`
- Test: `frontend/tests/unit/PositionWorkspace.spec.ts`

#### Current Behavior

- 大量 `<label><span>…</span><控件/></label>`；字段错误用手写 `<small>`。
- 部分页面已在 `BusinessForm` 内，但字段没有进入 `BusinessField`。
- `EmployeeCreateDrawer` 有 17 个手写字段和 4 个 `fieldset`。

#### Change

1. 每个实际表单字段改为 `BusinessField`：`label` 为当前中文标签，`prop` 为现有错误 key，`rules` 只保留现有必填/格式要求，`error` 使用现有 `firstFieldError()` 或等价字段错误。
2. 保留 `fieldset/legend` 分组和业务说明。
3. 保留 picker、日期选择器、checkbox、textarea 的现有类型和事件。
4. 保留所有 `data-testid`、提交函数、payload、幂等键和状态机。
5. `EmployeeFileList` 仅迁移上传分类等字段；文件列表/上传拖拽区不动。

#### Reason

People 是员工档案、异动、合同和组织的核心闭环，也是截图问题最集中的模块；真实 `ElFormItem` 是服务端字段错误可见的结构前提。

#### Risk

- `fieldErrors` key 与 `prop` 不一致会静默丢失错误展示。
- `ContractFormDrawer` 含 renewal comparison 和日期比较，迁移不能改变校验顺序。
- `DepartmentWorkspacePage` 的移动/编制字段是不同业务动作，不能共用错误状态。
- `EmployeeCreateDrawer` 的 `fieldset` 与 `BusinessForm` grid 可能产生重复间距。
- 文件上传的 `<label>` 可能是原生文件选择语义，不能当字段标签误删。

#### Verification

```bash
cd frontend
pnpm test:unit -- EmployeeListPage.spec.ts EmployeeProfileSection.spec.ts employeeChangeWorkflow.spec.ts ContractWorkspace.spec.ts DepartmentWorkspace.spec.ts PositionWorkspace.spec.ts
```

期望：字段结构 PASS；服务端 422 字段错误显示 PASS；原有提交 payload 和权限断言 PASS；无 `BusinessForm` 内字段级手写 `<label>` 新违规。

---

### Step 6: Platform 业务表单字段迁移

#### Target

- Modify: `frontend/src/modules/platform/pages/BenefitsPage.vue`
- Modify: `frontend/src/modules/platform/components/StatutoryParametersPanel.vue`
- Modify: `frontend/src/modules/platform/components/SettingsCompanyTab.vue`
- Modify: `frontend/src/modules/platform/components/SettingsCalendarTab.vue`
- Modify: `frontend/src/modules/platform/components/SettingsDictionaryTab.vue`
- Modify: `frontend/src/modules/platform/components/SettingsFileTab.vue`
- Modify: `frontend/src/modules/platform/components/SettingsParameterTab.vue`
- Modify: `frontend/src/modules/platform/components/UserCreateDialog.vue`
- Modify: `frontend/src/modules/platform/components/UserRoleDrawer.vue`
- Modify: `frontend/src/modules/platform/components/ChangePasswordDialog.vue`
- Modify: `frontend/src/modules/platform/pages/SystemRolesPage.vue`
- Modify: `frontend/src/modules/platform/pages/SystemUsersPage.vue`
- Modify: `frontend/src/modules/platform/components/RoleScopeEditor.vue`
- Modify: `frontend/src/modules/platform/pages/SystemPagesPage.vue`
- Modify: `frontend/src/modules/platform/workflow/components/WorkflowTemplatePanel.vue`
- Modify: `frontend/src/modules/platform/workflow/pages/WorkflowCaseDetailPage.vue`
- Test: `frontend/tests/unit/BenefitsWorkspace.spec.ts`
- Test: `frontend/tests/unit/SettingsWorkspace.spec.ts`
- Test: `frontend/tests/unit/SystemRolesPage.spec.ts`
- Test: `frontend/tests/unit/systemUsersPage.spec.ts`
- Test: `frontend/tests/unit/WorkflowTemplatePanel.spec.ts`
- Test: `frontend/tests/unit/WorkflowEffectRetry.spec.ts`
- Test: `frontend/tests/unit/accountSecurity.spec.ts`

#### Current Behavior

- Benefits：16 个手写 label；3 个 `BusinessForm` 内均未使用 `BusinessField`。
- Statutory：15 个手写 label，复杂参数/税率级距字段。
- Settings：公司、日历、字典、参数、文件字段均为手写 label。
- Users/Roles/Permissions：用户创建、角色、锚点、页面权限字段为手写 label。
- Workflow：模板字段和审批意见/撤回原因字段为手写 label。

#### Change

1. 所有实际业务字段迁移到 `BusinessField`。
2. 保留复杂表单的多字段提交、百分比/小数/整数转换、生效/失效日期比较、服务端字段错误。
3. `BenefitsPage` 三个 `BusinessForm`（方案版本、参保版本、缴费台账）分别迁移，不合并提交。
4. `StatutoryParametersPanel`：参数集、版本、证据引用、费率、级距字段逐个迁移；税率级距的嵌套表格/行编辑不动。
5. `RoleScopeEditor`/`SystemRolesPage`/`SystemPagesPage`：锚点、字段档位、页面权限的字段边界迁移；capability/anchor 值保持不变。
6. `ChangePasswordDialog`：迁移业务字段，但保留原生表单的登录/密码可用性例外。
7. 不改变任何授权写入、差异比较或工作流 API。

#### Reason

Platform 是权限治理、福利和系统配置集中区，手写 label 和错误处理不一致风险最高；统一字段边界后才能保证治理表单在服务端 422 时准确定位。

#### Risk

- Benefits 的 `BusinessForm` 目前有 flex 自定义布局，迁移后可能与默认单列/两列冲突。
- Statutory 级距动态行可能不适合 `BusinessField` 的表单摘要结构。
- 角色授权页面的字段语义比普通表单复杂，不能用纯视觉替换破坏差异计算。
- ChangePassword 的原生表单是认证例外，迁移不能破坏登录可用性。
- Workflow 的审批意见/撤回原因可能属于确认对话框，不应误用“编辑表单”语义。

#### Verification

```bash
cd frontend
pnpm test:unit -- BenefitsWorkspace.spec.ts SettingsWorkspace.spec.ts SystemRolesPage.spec.ts systemUsersPage.spec.ts WorkflowTemplatePanel.spec.ts WorkflowEffectRetry.spec.ts accountSecurity.spec.ts
```

期望：字段结构 PASS；授权/福利/工作流原有业务断言 PASS；服务端字段错误可见；未引入新的手写字段 label。

---

### Step 7: Talent 业务表单字段迁移

#### Target

- Modify: `frontend/src/modules/talent/performance/components/PerformanceBonusMappingDialog.vue`
- Modify: `frontend/src/modules/talent/performance/components/PerformanceScoreDrawer.vue`
- Modify: `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue`
- Modify: `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateApplicationsPanel.vue`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateCommunicationsPanel.vue`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateConversionPanel.vue`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateEvaluationsPanel.vue`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateInterviewsPanel.vue`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateOffersPanel.vue`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateTalentPoolPanel.vue`
- Modify: `frontend/src/modules/talent/recruiting/components/RequisitionDetailTabs.vue`
- Modify: `frontend/src/modules/talent/recruiting/components/RequisitionFormDrawer.vue`
- Modify: `frontend/src/modules/talent/recruiting/pages/CandidateWorkspacePage.vue`
- Modify: `frontend/src/modules/talent/recruiting/pages/RequisitionWorkspacePage.vue`
- Modify: `frontend/src/modules/talent/training/components/TrainingCheckinPanel.vue`
- Modify: `frontend/src/modules/talent/training/components/TrainingCoursesPanel.vue`
- Modify: `frontend/src/modules/talent/training/components/TrainingEnrollmentPanel.vue`
- Modify: `frontend/src/modules/talent/training/components/TrainingExamPanel.vue`
- Modify: `frontend/src/modules/talent/training/components/TrainingFeedbackPanel.vue`
- Modify: `frontend/src/modules/talent/training/components/TrainingPlansPanel.vue`
- Modify: `frontend/src/modules/talent/training/components/TrainingProgramDrawer.vue`
- Modify: `frontend/src/modules/talent/training/components/TrainingSessionsPanel.vue`
- Test: `frontend/tests/unit/PerformanceWorkspace.spec.ts`
- Test: `frontend/tests/unit/PerformanceSnapshotWorkspace.spec.ts`
- Test: `frontend/tests/unit/performanceBonusMapping.spec.ts`
- Test: `frontend/tests/unit/RecruitmentWorkspace.spec.ts`
- Test: `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts`

#### Current Behavior

- 所有上述文件仍含手写 label，部分已有 `BusinessForm`。
- 招聘很多面板的 label 与 `BusinessForm` 内字段直接混排。
- 培训大量表单字段以文本 label + 控件拼接。

#### Change

1. Performance：奖金映射、评分抽屉、周期详情/工作区字段迁移；保留评分、目标、校准、申诉和奖金状态逻辑。
2. Recruitment：候选应聘、沟通、转换、评估、面试、Offer、人才库字段迁移；`Offer` 继续作为产品术语，文案保持一致性；`CandidateOffersPanel` 的金额仍以整数最小单位处理和展示。
3. Training：课程、场次、报名、签到、考试、反馈、计划、项目抽屉字段迁移；保留场次/报名关联和 outcome 状态语义。
4. 保留所有 `data-testid` 和已存在的动态字段循环。

#### Reason

Talent 是第二大盘业务表单区，且招聘 Offer 是用户图中英文动作的相关业务链路；统一字段结构是消除残留手写 label 的必要条件。

#### Risk

- 动态字段（培训考试、绩效目标、招聘申请）不能机械套静态 `BusinessField`。
- 部分 label 是评分辅助文本，不应成为字段标签。
- Offer 金额/状态和转换关系不能受文案重构影响。
- 招聘面板可能包含 `<label>` 作为 checkbox 语义。

#### Verification

```bash
cd frontend
pnpm test:unit -- PerformanceWorkspace.spec.ts PerformanceSnapshotWorkspace.spec.ts performanceBonusMapping.spec.ts RecruitmentWorkspace.spec.ts TrainingWorkspaceTabs.spec.ts
```

期望：字段结构 PASS；绩效、招聘、培训状态断言 PASS；金额、Offer、培训 outcome 不改变；不再新增手写字段 label。

---

### Step 8: Time 业务表单字段迁移

#### Target

- Modify: `frontend/src/modules/time/attendance/components/AttendanceClosingPanel.vue`
- Modify: `frontend/src/modules/time/attendance/components/AttendanceCorrectionDrawer.vue`
- Modify: `frontend/src/modules/time/attendance/components/AttendanceRulePanel.vue`
- Modify: `frontend/src/modules/time/attendance/components/AttendanceSchedulePanel.vue`
- Modify: `frontend/src/modules/time/attendance/components/AttendanceShiftAdmin.vue`
- Modify: `frontend/src/modules/time/leave/components/LeaveLedgerPanel.vue`
- Modify: `frontend/src/modules/time/leave/components/LeavePoliciesPanel.vue`
- Modify: `frontend/src/modules/time/leave/components/LeaveRequestDrawer.vue`
- Modify: `frontend/src/modules/time/leave/components/LeaveTypesPanel.vue`
- Modify: `frontend/src/modules/time/overtime/components/OvertimePolicyPanel.vue`
- Modify: `frontend/src/modules/time/overtime/components/OvertimeRequestDrawer.vue`
- Modify: `frontend/src/modules/time/overtime/components/TravelExpensePanel.vue`
- Modify: `frontend/src/modules/time/overtime/components/TravelRequestDrawer.vue`
- Modify: `frontend/src/modules/time/travel/components/TravelExpensesPanel.vue`
- Modify: `frontend/src/modules/time/travel/components/TravelPoliciesPanel.vue`
- Modify: `frontend/src/modules/time/travel/components/TravelReportPanel.vue`
- Modify: `frontend/src/modules/time/travel/components/TravelRequestDrawer.vue`
- Test: `frontend/tests/unit/AttendanceWorkspace.spec.ts`
- Test: `frontend/tests/unit/attendanceShiftAdmin.spec.ts`
- Test: `frontend/tests/unit/attendancePunchesTab.spec.ts`
- Test: `frontend/tests/unit/LeaveWorkspace.spec.ts`
- Test: `frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts`
- Test: `frontend/tests/unit/TravelWorkspace.spec.ts`

#### Current Behavior

- 考勤、请假、加班、出差均有手写 label。
- 出差已有 `SearchPanel/SearchField` 列表筛选，但登记/费用/政策表单仍手写 label。
- 假勤 subject 语义已在 V2.6 改好，不能在本次迁移中回退。

#### Change

1. 实际字段全部迁入 `BusinessField`。
2. 保留 subject 语义：考勤/请假/加班团队读取可空员工；月度/余额/补卡/结算写入必须主体；出差登记独立选择员工。
3. 保留时长、日期、金额、政策字段的现有转换和 `EmployeePicker`/`DepartmentPicker` 懒加载行为。
4. 不改变审批/结算/关账 API。

#### Reason

Time 是 V2.6 主体语义整改区，手写 label 残留会继续破坏统一体验；迁移必须与既有 subject 规则一起验证。

#### Risk

- 把 subject picker 从手写 label 移入 `BusinessField` 后，错误 key/主体校验可能变化。
- 出差/加班的共享组件被多个页面复用，字段改动会影响多条链路。
- 政策表单存在时间、金额、舍入等专用输入，不能误用普通文本字段。
- 表格内联编辑表单可能不是“字段布局”，不应全部迁移。

#### Verification

```bash
cd frontend
pnpm test:unit -- AttendanceWorkspace.spec.ts attendanceShiftAdmin.spec.ts attendancePunchesTab.spec.ts LeaveWorkspace.spec.ts OvertimeWorkspaceTabs.spec.ts TravelWorkspace.spec.ts
```

期望：字段结构 PASS；空员工读取和写入主体规则 PASS；时间/金额/政策断言 PASS；出差列表筛选和详情不回退。

---

### Step 9: Payroll / Reporting 业务表单字段迁移

#### Target

- Modify: `frontend/src/modules/payroll/components/PayrollConfigPanel.vue`
- Modify: `frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue`
- Modify: `frontend/src/modules/payroll/components/PayrollRuleVersionEditor.vue`
- Modify: `frontend/src/modules/reporting/components/ExportPanel.vue`
- Modify: `frontend/src/modules/reporting/components/NoticeComposer.vue`
- Modify: `frontend/src/modules/reporting/components/NoticeDetailDrawer.vue`
- Modify: `frontend/src/modules/reporting/components/ReportRunner.vue`
- Modify: `frontend/src/modules/reporting/pages/DashboardPage.vue`
- Test: `frontend/tests/unit/PayrollWorkspace.spec.ts`
- Test: `frontend/tests/unit/payrollItemVersion.spec.ts`
- Test: `frontend/tests/unit/payrollRuleEditor.spec.ts`
- Test: `frontend/tests/unit/payrollDetail.spec.ts`
- Test: `frontend/tests/unit/ReportingWorkspace.spec.ts`
- Test: `frontend/tests/unit/reportWorkspace.spec.ts`
- Test: `frontend/tests/unit/NoticeDetailTabs.spec.ts`
- Test: `frontend/tests/unit/dashboard.spec.ts`

#### Current Behavior

- PayrollConfigPanel 有 18 个手写 label，横跨项目、版本、停用、方案、员工薪酬档案 5 个对话框。
- PayrollRunDetailPage 的更多操作字段、规则编辑器 AST/原因等仍手写 label。
- Reporting 导出、公告、报表参数和仪表盘 as-of 仍有手写 label。
- Payroll 金额整数分、状态机、allowed_actions 已工作。

#### Change

1. Payroll 字段迁移到 `BusinessField`。
2. 保留所有 `FormDialog` 打开/关闭、整数分/元转换、状态机/allowed_actions、P3 金额遮罩和字段权限。
3. PayrollRuleVersionEditor 迁移业务字段标签；保留 AST/依赖/规则版本的现有输入和只读逻辑。
4. Reporting 导出字段/目的、公告受众/内容、报表参数迁移；仪表盘 as-of 若属于查询交互，使用 SearchField 或保持既有查询控件，不做无关布局重写。
5. 不改变 Reporting 的 Payroll/Talent Contracts 边界。

#### Reason

Payroll/Reporting 是敏感数据密集区，字段 label 与错误处理必须可预测；统一 `BusinessField` 能保证服务端 422 和字段权限提示不被手写布局吞掉。

#### Risk

- PayrollConfigPanel 五个对话框共享 `saving`，迁移时必须保持互斥状态和关闭路径。
- PayrollRuleVersionEditor 的 AST 文本和依赖输入不能被普通数字/文本规则误校验。
- Dashboard as-of 属于指标查询，不一定是“业务表单”，不能为通过审计强行改。
- Reporting 导出字段与字段权限绑定，迁移不得改变可选字段集合。

#### Verification

```bash
cd frontend
pnpm test:unit -- PayrollWorkspace.spec.ts payrollItemVersion.spec.ts payrollRuleEditor.spec.ts payrollDetail.spec.ts ReportingWorkspace.spec.ts reportWorkspace.spec.ts NoticeDetailTabs.spec.ts dashboard.spec.ts
```

期望：字段结构 PASS；Payroll 金额/状态/权限断言 PASS；Reporting 导出/公告/指标断言 PASS；整数分、字段遮罩和 owner 边界不回退。

---

### Step 10: 英文业务文案与用户文案审计

#### Target

- Modify: `frontend/src/modules/talent/recruiting/api.ts`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidatePipeline.vue`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateOffersPanel.vue`
- Modify: `frontend/src/modules/talent/recruiting/pages/CandidateDetailPage.vue`
- Modify: `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue`
- Modify: `frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue`
- Modify: `frontend/src/modules/payroll/components/PayrollRuleVersionEditor.vue`
- Modify: `frontend/src/modules/payroll/components/PayrollReportsPanel.vue`
- Modify: `scripts/audit_user_copy.mjs`
- Test: `scripts/tests/audit_user_copy.test.mjs`
- Test: `frontend/tests/unit/RecruitmentWorkspace.spec.ts`
- Test: `frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts`

#### Current Behavior

- `PIPELINE_STAGES` / `MOVABLE_STAGES` 的 `OFFER` label 为 `offer`。
- `CandidatePipeline` 显示 `Offer {{ candidate.offerStatus }}`，状态未映射。
- `OvertimeWorkspacePage` 说明文案含 `SELF / MANAGED / COMPANY`。
- Payroll/Rule/Training 少量说明性英文（`effect`、`allowed_actions`、`Lifecycle`、`attempt`）未中文化。
- `audit_user_copy.mjs` 当前只匹配 API 路径、部分大写枚举、开发标记、字段档位；不匹配小写 `offer`、lifecycle 枚举、说明性英文。

#### Change

1. `talent/recruiting/api.ts`：`OFFER` 使用规范中文/产品术语；`MOVABLE_STAGES` 同步；`offerStatusLabel` 作为唯一 offer 状态展示来源。
2. `CandidatePipeline.vue`：使用 `offerStatusLabel(candidate.offerStatus)`。
3. `CandidateOffersPanel.vue` / `CandidateDetailPage.vue`：统一 Offer 产品术语和中文状态；保留 `Offer` 品牌术语不强制翻译。
4. Time/Payroll/Training 说明性英文：补中文解释或改成中文；API 路径、capability、字段档位、状态码保留。
5. `audit_user_copy.mjs` 增加业务英文泄漏规则：lifecycle 原始枚举、小写 `offer` 作为阶段 label、`effect`/`allowed_actions` 等说明性英文、`SELF/MANAGED/COMPANY` 说明性文本。
6. 明确白名单：API 路径、capability、字段档位、状态码、`Offer` 产品术语、`as-of`/`YTD` 等既有技术/产品缩写（如确认保留）。
7. 测试先加负例，确保审计能抓住 `onboarding` 和 `offer` 阶段 label。

#### Reason

“英文按钮”只是表层；真正问题是用户可见区域混入原始枚举和说明性英文。现有 copy audit 覆盖不足，需要针对性扩容。

#### Risk

- 审计过宽会把合法技术标识、状态码、`Offer`、`as-of` 当违规。
- 招聘阶段 key 为 API 枚举，不能改 key。
- 统一“Offer”术语时可能影响现有中文文案一致性。
- 培训/绩效存在英文缩写（如 AST、YTD、SLA），需明确保留集合。

#### Verification

```bash
node --test scripts/tests/audit_user_copy.test.mjs
node scripts/audit_user_copy.mjs
cd frontend
pnpm test:unit -- RecruitmentWorkspace.spec.ts OvertimeWorkspaceTabs.spec.ts
```

期望：新负例 FAIL 后 PASS；页面不再显示 lifecycle 原始枚举；`offer` 阶段显示中文/规范术语；技术标识和 `Offer` 术语不误报。

---

### Step 11: 全项目迁移收口与回归定位

#### Target

- Modify: `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- Modify: `frontend/tests/unit/EmployeeDetailPage.spec.ts`
- Modify: `frontend/tests/unit/MovementWorkspace.spec.ts`
- Modify: `frontend/tests/unit/PositionWorkspace.spec.ts`
- Modify: `frontend/tests/unit/PayrollWorkspace.spec.ts`
- Modify: `frontend/tests/unit/BenefitsWorkspace.spec.ts`
- Modify: `frontend/tests/unit/ContractWorkspace.spec.ts`
- Modify: `frontend/tests/unit/DepartmentWorkspace.spec.ts`
- Modify: `frontend/tests/unit/EmployeeListPage.spec.ts`
- Modify: `frontend/tests/unit/RecruitmentWorkspace.spec.ts`
- Modify: `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts`
- Modify: `frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts`
- Modify: `frontend/tests/e2e/real/employee-records.spec.ts`
- Modify: `frontend/tests/e2e/real/movement-workspace.spec.ts`

#### Current Behavior

- 现有测试大量依赖手写 label 文案、六按钮 testid、自动查询调用次数。
- 迁移后部分旧结构断言会自然失效。

#### Change

1. 只调整因结构变化失效的测试定位。
2. 保留原业务断言：状态、金额、权限、ID、payload、幂等、错误。
3. 新增：单一“发起异动”入口测试；抽屉类型 capability 过滤测试；筛选显式查询/重置测试；`BusinessField` 字段结构测试；英文 enum 泄漏负例。
4. 不重写整个测试文件，不删除有效业务测试。

#### Reason

全项目迁移会改变 DOM 结构和交互触发方式；测试必须跟随契约变化，同时保留业务回归价值。

#### Risk

- 过度修改测试可能掩盖真实回归。
- E2E 依赖浏览器可见文本，迁移后可能需更新选择器。
- 如果现有测试依赖自动请求，必须验证新的显式请求是设计目标而不是漏请求。

#### Verification

```bash
cd frontend
pnpm test:unit -- sharedUiPrimitives.spec.ts EmployeeDetailPage.spec.ts MovementWorkspace.spec.ts PositionWorkspace.spec.ts PayrollWorkspace.spec.ts BenefitsWorkspace.spec.ts ContractWorkspace.spec.ts DepartmentWorkspace.spec.ts EmployeeListPage.spec.ts RecruitmentWorkspace.spec.ts TrainingWorkspaceTabs.spec.ts OvertimeWorkspaceTabs.spec.ts
```

期望：所有受影响单测 PASS；新增结构与文案测试 PASS；原有业务断言仍存在。

---

### Step 12: 全项目审计收口与文档状态

#### Target

- Modify: `scripts/audit_ui_primitives.mjs`
- Modify: `scripts/tests/audit_ui_primitives.test.mjs`
- Modify: `scripts/audit_user_copy.mjs`
- Modify: `scripts/tests/audit_user_copy.test.mjs`
- Modify: `docs/05-ui-guidelines.md`
- Modify: `docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md`

#### Current Behavior

- 旧 V2.6 Plan 排除全量迁移。
- UI/copy 审计不覆盖手写字段 label 和 lifecycle 英文枚举。
- UI 指南有左 label 规则，但没有“全项目手写 label 清零”的实施状态记录。

#### Change

1. 保持并完善新增审计规则，使全项目扫描可重复执行。
2. 更新 `docs/05-ui-guidelines.md`：注明手写 `<label>` 不再作为业务字段合规实现；注明 SearchPanel/BusinessField 是唯一搜索/表单契约；保留认证原生表单和语义 checkbox 例外。
3. 在旧 V2.6 Plan 的执行记录中补充本次范围扩展、全项目 UI 迁移状态、未运行全量 gate 的 `NOT RUN` 事实。
4. 不删除历史计划，不改旧计划的历史结论。

#### Reason

代码迁移如果没有文档和审计同步，下一次页面新增会再次回到手写 label；范围扩展也必须在计划历史中可追溯。

#### Risk

- 在旧计划中改动历史章节可能造成误解；只追加执行记录/范围说明，不改原步骤结论。
- UI 指南与实现不一致会导致后续评审冲突。
- 审计若误报会阻塞正常开发。

#### Verification

```bash
node --test scripts/tests/audit_ui_primitives.test.mjs
node scripts/audit_ui_primitives.mjs
node --test scripts/tests/audit_user_copy.test.mjs
node scripts/audit_user_copy.mjs
```

期望：两个审计 `ok: true`；扫描文件数覆盖全部 `frontend/src` Vue 文件；文档明确本次范围扩展。

---

# 4. Changed Files Tracking

> 本节按实际工作区修改结果生成，包含本次执行的全部实际改动文件。

| File | Action | Change |
| ---- | ------ | ------ |
| `frontend/src/modules/payroll/components/PayrollBatchesPanel.vue` | Modify | 工资批次筛选迁移到 SearchPanel，创建字段进入 BusinessField |
| `frontend/src/modules/payroll/components/PayrollConfigPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue` | Modify | 工资条筛选迁移到 SearchPanel |
| `frontend/src/modules/payroll/components/PayrollReportsPanel.vue` | Modify | 工资报表筛选迁移到 SearchPanel |
| `frontend/src/modules/payroll/components/PayrollRuleVersionEditor.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/contracts/components/ContractFormDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/contracts/pages/ContractDetailPage.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue` | Modify | 台账/模板搜索迁移到 SearchPanel，模板字段进入 BusinessField |
| `frontend/src/modules/people/departments/components/DepartmentFormDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/departments/components/DepartmentMembersPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/departments/components/DepartmentTree.vue` | Modify | 树搜索改为左标签结构，保留即时过滤 |
| `frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/employees/components/EmployeeChangeList.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/employees/components/EmployeeFileList.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/employees/components/EmployeeSummary.vue` | Modify | 单一“发起异动”入口，删除 lifecycle 原始枚举文案 |
| `frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue` | Modify | 统一打开异动抽屉并预填员工 |
| `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue` | Modify | 审批/撤回字段进入真实 ElFormItem |
| `frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue` | Modify | 筛选迁移到 SearchPanel，显式查询/重置 |
| `frontend/src/modules/people/positions/components/PositionFormDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/positions/components/PositionGradesPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/positions/components/PositionRequirementsPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue` | Modify | 筛选迁移到 SearchPanel，显式查询/重置 |
| `frontend/src/modules/platform/components/RoleScopeEditor.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/platform/components/SettingsCalendarTab.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/platform/components/SettingsCompanyTab.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/platform/components/SettingsDictionaryTab.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/platform/components/SettingsParameterTab.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/platform/components/StatutoryParametersPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/platform/components/UserCreateDialog.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/platform/components/UserRoleDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/platform/pages/BenefitsPage.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/platform/pages/SystemAuditPage.vue` | Modify | 审计筛选迁移到 SearchPanel，显式查询/重置 |
| `frontend/src/modules/platform/pages/SystemRolesPage.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/platform/pages/SystemUsersPage.vue` | Modify | 用户筛选迁移到 SearchPanel，确认原因进入 BusinessField |
| `frontend/src/modules/platform/pages/WorkflowCenterPage.vue` | Modify | 工作流日期筛选改为左标签字段，显式查询 |
| `frontend/src/modules/platform/workflow/components/WorkflowTemplatePanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/platform/workflow/pages/WorkflowCaseDetailPage.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/reporting/components/ExportPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/reporting/components/NoticeComposer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/reporting/components/NoticeDetailDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/reporting/components/ReportRunner.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/performance/components/PerformanceBonusMappingDialog.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/performance/components/PerformanceScoreDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/recruiting/api.ts` | Modify | Offer 阶段与状态改为规范中文/产品术语 |
| `frontend/src/modules/talent/recruiting/components/CandidateApplicationsPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/recruiting/components/CandidateCommunicationsPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/recruiting/components/CandidateConversionPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/recruiting/components/CandidateEvaluationsPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/recruiting/components/CandidateInterviewsPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/recruiting/components/CandidateOffersPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/recruiting/components/CandidatePipeline.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/recruiting/components/CandidateTalentPoolPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/recruiting/components/RequisitionDetailTabs.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/recruiting/components/RequisitionFormDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/recruiting/pages/CandidateWorkspacePage.vue` | Modify | 候选人筛选迁移到 SearchPanel，移动原因进入 BusinessField |
| `frontend/src/modules/talent/recruiting/pages/RequisitionWorkspacePage.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/training/components/TrainingCheckinPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/training/components/TrainingCoursesPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/training/components/TrainingEnrollmentPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/training/components/TrainingExamPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/training/components/TrainingFeedbackPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/training/components/TrainingPlansPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/training/components/TrainingProgramDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/training/components/TrainingRecordsPanel.vue` | Modify | 培训档案员工筛选迁移到 SearchPanel |
| `frontend/src/modules/talent/training/components/TrainingSessionsPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/talent/training/pages/TrainingWorkspacePage.vue` | Modify | 培训项目筛选迁移到 SearchPanel |
| `frontend/src/modules/time/attendance/components/AttendanceCorrectionDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/attendance/components/AttendanceExceptionList.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/attendance/components/AttendanceRulePanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/attendance/components/AttendanceSchedulePanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/attendance/components/AttendanceShiftAdmin.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/leave/components/LeaveLedgerPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/leave/components/LeavePoliciesPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/leave/components/LeaveRequestDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/leave/components/LeaveRequestList.vue` | Modify | 撤回原因字段进入 BusinessField |
| `frontend/src/modules/time/leave/components/LeaveTypesPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/overtime/components/OvertimeConfirmPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/overtime/components/OvertimePolicyPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/overtime/components/OvertimeRecordTable.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/overtime/components/OvertimeRequestDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/overtime/components/OvertimeSettlementPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/overtime/components/TravelExpensePanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/overtime/components/TravelRequestDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/travel/components/TravelApprovalPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/travel/components/TravelExpensesPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/travel/components/TravelPoliciesPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/travel/components/TravelReportPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/travel/components/TravelRequestDrawer.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/modules/time/travel/components/TravelRequestsPanel.vue` | Modify | 业务字段迁移到 BusinessForm + BusinessField |
| `frontend/src/shared/ui/ImportWizard.vue` | Modify | 共享导入字段迁移到 BusinessField |
| `frontend/src/shared/ui/SearchPanel.vue` | Modify | 增加可选提交/重置按钮 testid 透传 |
| `frontend/tests/unit/EmployeeDetailPage.spec.ts` | Modify | 同步显式查询/字段结构/文案断言，保留业务断言 |
| `frontend/tests/unit/NotificationAuditWorkspace.spec.ts` | Modify | 同步显式查询/字段结构/文案断言，保留业务断言 |
| `frontend/tests/unit/OvertimeTravelWorkspace.spec.ts` | Modify | 同步显式查询/字段结构/文案断言，保留业务断言 |
| `frontend/tests/unit/PayrollWorkspace.spec.ts` | Modify | 同步显式查询/字段结构/文案断言，保留业务断言 |
| `frontend/tests/unit/PositionWorkspace.spec.ts` | Modify | 筛选迁移到 SearchPanel，显式查询/重置 |
| `frontend/tests/unit/RecruitmentWorkspace.spec.ts` | Modify | 同步显式查询/字段结构/文案断言，保留业务断言 |
| `frontend/tests/unit/managementPayslips.spec.ts` | Modify | 同步显式查询/字段结构/文案断言，保留业务断言 |
| `frontend/tests/unit/peoplePages.spec.ts` | Modify | 同步显式查询/字段结构/文案断言，保留业务断言 |
| `frontend/tests/unit/platformPages.spec.ts` | Modify | 同步显式查询/字段结构/文案断言，保留业务断言 |
| `frontend/tests/unit/systemUsersPage.spec.ts` | Modify | 同步显式查询/字段结构/文案断言，保留业务断言 |
| `frontend/tests/unit/talentPages.spec.ts` | Modify | 同步显式查询/字段结构/文案断言，保留业务断言 |
| `scripts/audit_ui_primitives.mjs` | Modify | 增加手写字段 label 结构审计 |
| `scripts/audit_user_copy.mjs` | Modify | 增加 lifecycle 枚举、小写 offer 与说明性英文审计 |
| `scripts/tests/audit_ui_primitives.test.mjs` | Modify | 增加手写字段 label 审计负例 |
| `scripts/tests/audit_user_copy.test.mjs` | Modify | 增加业务英文泄漏审计负例 |
| `docs/05-ui-guidelines.md` | Modify | 明确 SearchPanel/BusinessField 唯一契约与手写 label 例外 |
| `docs/superpowers/plans/2026-11-30-v26-full-ui-conformance-implementation-plan.md` | Add | 本次执行计划 |
| `docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md` | Modify | 追加本次全项目 UI 扩展执行记录 |

---

# 5. Verification Checklist

## 5.1 主流程

- [ ] 员工详情只显示单一“发起异动”；抽屉内按 capability 显示类型；员工已预填。
- [ ] 六类异动分别可提交到原 API；成功后列表刷新。
- [ ] 异动工作台筛选：修改不自动请求，查询/重置各请求一次。
- [ ] 岗位、合同、Payroll、Benefits、Talent、Time 主要表单字段左 label，提交 payload 不变。
- [ ] 招聘 Offer 阶段和状态显示中文/规范术语，不再显示原始 `offer` 或未映射状态。

## 5.2 关联流程

- [ ] 员工新建 / 合同 / 部门成员 / 岗位 / 福利 / 培训：打开、保存、取消、错误、重试不回退。
- [ ] 考勤/请假/加班/出差 subject 语义不回退。
- [ ] Payroll 整数分、字段遮罩、allowed_actions 不回退。
- [ ] Reporting 导出字段和 owner contract 不回退。
- [ ] `data-testid` 保留，现有 E2E 定位仍有效或同步更新。

## 5.3 边界情况

- [ ] 无 lifecycle manage 能力：无“发起异动”。
- [ ] 仅 secondment 能力：抽屉只显示借调并正确默认。
- [ ] 归档员工：无“发起异动”。
- [ ] 服务端 422：错误显示在对应 `BusinessField` 旁。
- [ ] 筛选重置只请求一次；筛选变化不请求。
- [ ] 语义 checkbox/radio 不误判为字段 label。
- [ ] 小屏 `BusinessField` 双宽降为单宽，筛选面板单列。
- [ ] 技术标识、能力码、API、字段档位、Offer 产品术语不被 copy audit 误报。

## 5.4 Test

```bash
cd frontend
pnpm test:unit -- sharedUiPrimitives.spec.ts EmployeeDetailPage.spec.ts MovementWorkspace.spec.ts movementDetail.spec.ts PositionWorkspace.spec.ts PayrollWorkspace.spec.ts BenefitsWorkspace.spec.ts ContractWorkspace.spec.ts DepartmentWorkspace.spec.ts EmployeeListPage.spec.ts RecruitmentWorkspace.spec.ts TrainingWorkspaceTabs.spec.ts OvertimeWorkspaceTabs.spec.ts AttendanceWorkspace.spec.ts LeaveWorkspace.spec.ts TravelWorkspace.spec.ts ReportingWorkspace.spec.ts
```

## 5.5 UI / Copy Audit

```bash
node --test scripts/tests/audit_ui_primitives.test.mjs
node scripts/audit_ui_primitives.mjs
node --test scripts/tests/audit_user_copy.test.mjs
node scripts/audit_user_copy.mjs
```

## 5.6 Typecheck

```bash
cd frontend
pnpm typecheck
```

## 5.7 Lint

```bash
cd frontend
pnpm lint
```

## 5.8 Build

```bash
cd frontend
VITE_API_MODE=http pnpm build
```

## 5.9 明确不执行

以下项目本次 **NOT RUN**，不得写成 PASS：

- 全量 `pnpm gate:all`；
- 全量 37 路由 Playwright 浏览器矩阵；
- 全量像素级视觉黄金基线；
- 后端 PHPUnit/Pint/PHPStan（本次无后端改动；若后续 Plan Adjustment 触及后端则必须补跑）。

---

# 6. Plan Adjustment Log

> 执行期间若发现额外文件、范围冲突或原 Plan 不准确，必须在此记录并暂停等待确认。

| Date | Original Plan | New Finding | Required Adjustment | Approved |
| ---- | ------------- | ----------- | ------------------- | -------- |
|      |               |             |                     |          |

---

# 7. Execution Log

## Step 1–2 Completed

共享审计规则、ImportWizard、员工单一“发起异动”入口与异动详情字段迁移完成；对应测试通过。

## Step 3–4 Completed

People/Organization、Platform/Talent/Payroll 筛选迁移到 `SearchPanel + SearchField`，控件变化不再自动请求；相关单测通过。

## Step 5–9 Completed

People、Platform、Talent、Time、Payroll/Reporting 业务字段迁移到 `BusinessForm + BusinessField`；恢复内联日期控件，修正重复属性与表单嵌套；前端单测 776/776 通过。

## Step 10 Completed

招聘 Offer 阶段/状态改为规范术语；移除说明性英文；`audit_user_copy.mjs` 规则与 3/3 测试通过。

## Step 11–12 Completed

同步受影响测试定位与文案断言；两个审计均为 `ok: true`；更新 UI 指南与旧计划执行记录。

# 8. Final Report Template

执行结束后按以下结构输出：

# Implementation Result

## Changed Files

| File | Change |
| ---- | ------ |

## Completed Steps

- Step 1
- ...

## Verification Result

- 实际执行命令与结果
- 未执行项与原因

## Remaining Risks

- 已知风险
- 未覆盖场景

## Final Summary

- 完成内容
- 未修改内容
- 是否符合原始 Mini Plan
