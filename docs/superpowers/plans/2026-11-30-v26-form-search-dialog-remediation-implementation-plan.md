# V2.6 表单、搜索与新增/编辑弹窗整改 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复全前端业务页面中表单控件不铺满、字段高度不一致、抽屉内双列挤压、筛选自动请求、手写 label 和新增/编辑表单常驻页面的问题，使 37 条实际路由及其业务组件统一遵循 V2.6 的 `SearchPanel/SearchField`、`BusinessForm/BusinessField`、`FormDialog/FormDrawer` 和紧凑对象选择器契约。

**Architecture:** 先修复共享 UI 原语和静态审计，再按“搜索生命周期 → 新增/编辑浮层 → 手写 label → 视觉/几何验证”的顺序迁移页面。所有改动保留现有 API、page_code、capability、data-testid、幂等键、金额整数分和 Time subject 语义，不新增第二套表单或搜索抽象。

**Tech Stack:** Vue 3.5、TypeScript、Element Plus 2.14.8、Pinia、Vue Router、Vitest、Playwright、Vite、pnpm。

**Baseline:** `fe5a6c0c08c4c593842d05316dfa29580abe5695`

**Status:** Implemented — Step 12 (real-stack E2E) BLOCKED pending demo password

---

## Global Constraints

- 只修改前端业务、共享 UI、前端测试和静态审计；不改后端 API、OpenAPI、数据库、migration、capability、角色模板或业务计算。
- 业务筛选必须使用 `SearchPanel + SearchField`，点击“查询/重置”才发起业务请求；控件变化本身不自动请求。
- 业务表单字段必须使用真实 `ElFormItem`，通过 `BusinessForm + BusinessField` 渲染；不得用手写 `<label>` 作为字段标签。
- 新增/编辑/登记等简单实体写操作必须使用 `FormDialog` 或 `FormDrawer`；复杂权限矩阵、页级设置、审批决策和导入步骤可以保留内联。
- 对象引用必须使用紧凑选择器；默认关闭时只占一行，首次展开才加载；不得常驻展示目录列表。
- 保留所有现有 `data-testid`、请求 payload、幂等键、错误映射、权限隐藏和 subject 语义。确需改名时必须同步测试并在 Changed Files Tracking 中说明。
- 不新增 UI 库、不引入远程字体、不增加全局 `.el-*` reset 或 `!important` 大范围覆盖。
- 不进行无关重构、不提前抽象未来能力、不删除业务历史能力。
- 登录页原生表单保留为 hydration 例外；纯语义 checkbox/radio label 保留。
- 本次按“37 条实际路由 + 其直接业务组件 + 简单 CRUD 表单”为完整边界，不对 201 个 SFC 做机械逐文件重写。
- 每个 Step 按 TDD 执行：先补失败测试或审计规则，确认失败原因正确，再做最小实现，最后跑相关测试。
- 本计划不要求全量 `gate:all`；不涉及后端时后端测试标记为 `NOT CHANGED`。前端 typecheck、lint、build、目标单测、静态审计和真实浏览器几何验证必须执行。

---

## 1. Goal

### 1.1 本次修改目标

1. 统一共享表单/搜索布局：
   - 控件在字段内容区铺满；
   - 日期、Select、InputNumber、Picker 同高；
   - 抽屉内双列按表单实际宽度降为单列；
   - 不再出现字段溢出、横向滚动和 32px/36px 混排。
2. 统一页级业务筛选：
   - 使用 `SearchPanel + SearchField`；
   - 左 label、右控件；
   - draft 与 applied 分离；
   - 查询/重置各触发一次业务请求；
   - 删除 `watch`、`@change`、debounce 导致的隐式请求。
3. 统一新增/编辑动作：
   - 福利方案、参保、缴费台账；
   - 角色 CRUD、页面菜单覆盖；
   - 考勤班次、排班、部门成员、岗位任职资格；
   - 候选人七个写操作面板；
   - 差旅费用、加班结算、员工附件上传。
4. 清除浮层内仍存在的业务字段手写 label。
5. 补强静态 UI 审计，使自定义 Picker 和日期控件无法继续绕过规则。
6. 用真实浏览器验证 1920×893、1440×900 和窄抽屉场景，并保存截图证据。

### 1.2 不包含内容

- 不改变任何后端命令、查询、事务、Workflow effect、Payroll 计算或 Time subject 规则。
- 不新增页面、路由、菜单、能力码或角色模板。
- 不重新设计信息架构，不改页面标题、业务文案和状态语义。
- 不把复杂配置一律浮层化：
  - `RolePageTree`、`RoleActionMatrix`、`RoleScopeEditor`、`RoleFieldPolicyEditor`；
  - 薪酬规则编辑器；
  - 公告受众/正文编辑；
  - 设置页公司/参数/字典/日历整体编辑区；
  - 审批决定、异常处理、加班确认、差旅审批；
  - `ImportWizard`。
- 不迁移登录页原生表单和纯语义 checkbox/radio label。
- 不删除业务历史数据、不改变导入模板、不删除既有测试覆盖。
- 不在本计划中统一所有历史表单的本地校验规则与手写 `*` 语义；本轮只修字段结构、布局和浮层归属。校验规则归一需另立计划，避免改变提交时机和错误文案。
- 不运行全量 37 路由像素黄金基线或 `gate:all`。

### 1.3 成功标准

1. 共享字段内 `ElInput`、`ElSelect`、`ElDatePicker`、`ElInputNumber`、五类 Picker 和日期包装控件宽度为字段内容区 100%，无字段级横向溢出。
2. 同一行的字段控件高度一致；搜索动作按钮与筛选控件对齐。
3. 640px 宽度抽屉内的双列表单自动降为单列，`span=2` 同步降为单列，不产生 `scrollWidth > clientWidth`。
4. 目标页面所有业务筛选经 `SearchPanel` 触发，查询/重置各只请求一次；分页读取 applied 值。
5. 目标新增/编辑动作点击后打开 `FormDialog/FormDrawer`，关闭后页面无残留常驻表单。
6. 目标浮层内无手写业务字段 label；字段错误显示在对应 `BusinessField` 下。
7. `DepartmentPicker` 关闭态只占一行，不再常驻独立搜索输入。
8. 静态审计对 `<label><EmployeePicker/></label>`、`<label><BusinessDatePicker/></label>` 和 `BusinessForm` 直接放自定义控件的情况失败。
9. 目标单测、UI 审计、typecheck、lint、frontend build 通过；真实浏览器证据无目标页面级横向溢出。
10. 不新增前端 console error，不破坏现有权限、API、金额、时间、幂等和 subject 断言。

---

## 2. Current Understanding

### 2.1 共享 UI 原语

| 文件 | 当前行为 | 已确认缺口 |
| --- | --- | --- |
| `frontend/src/shared/ui/BusinessField.vue` | 真实 `ElFormItem`，支持 `prop/rules/error/help/span` | 只约束 `content` 宽度，不约束直接子元素、日期包装 `span`、Picker 根 |
| `frontend/src/shared/ui/BusinessForm.vue` | 默认左 label、单列、112px | 双列断点按浏览器视口 879px，640px 抽屉内仍渲染双列 |
| `frontend/src/shared/ui/SearchField.vue` | 真实 `ElFormItem`，默认 80px label | 控件在内容区可保持固有宽度；Picker 会收缩 |
| `frontend/src/shared/ui/SearchPanel.vue` | 三列网格，显式 query/reset，保留 0/false | 按视口 1199/839 断点；动作按钮 32px；Picker 不铺满 |
| `frontend/src/shared/ui/FormDrawer.vue` | body 唯一滚动区，24px padding，dirty/loading/focus 契约 | 调用方仍重复加 18/22/26px padding |
| `frontend/src/shared/ui/FormDialog.vue` | 共享 dialog body/footer，24px padding | 部分目标 CRUD 仍用页面常驻 panel |
| `frontend/src/shared/ui/pickers/DepartmentPicker.vue` | `ElTreeSelect` + 常驻独立 `el-input` 搜索框 | 关闭态占两行，违反紧凑选择器契约 |
| 五类 Picker | 首次展开加载、远程搜索、历史值回显、错误状态 | 根容器被压缩到 218–232px，未铺满字段 |

### 2.2 数据流 / 调用链

#### 搜索/筛选

页面 draft/ref/reactive → 控件 → `@change/watch/debounce` 或 `SearchPanel @query` → 模块 `api.ts` → `resourceClient` → `/v1/*` → 页面 applied 状态和分页。

已确认存在隐式请求的链路：

- `DashboardPage.vue`：`watch(asOf) → load()`。
- `NoticesPage.vue`：chip → `selectFilter → load()`。
- `WorkflowCenterPage.vue`：chip → `setStatus/setType → applyFilters → loadCases()`。
- `DepartmentWorkspacePage.vue`：日期 `@change="loadWorkspace"`。
- `MovementWorkspacePage.vue`：类型 tab → `setTypeFilter → loadRows()`。
- `ContractWorkspacePage.vue`：到期窗口 chip → `setExpiryWindow → load()`。
- `LeaveWorkspacePage.vue`：`watch(selectedEmploymentId) → load()`。
- `OvertimeWorkspacePage.vue`：`watch(selectedEmploymentId) → load()`。
- `PayrollPayslipsPanel.vue`：`watch([employmentId, runId, period]) → load()`。
- `SystemUsersPage.vue`：250ms search debounce → `loadUsers()`。
- `SettingsCalendarTab.vue`：年度变化 → `loadCalendar()`。

#### 表单

页面 draft → 手写 label/Element 控件 → 本地校验/字段错误 → 提交函数 → 模块 API。

目标链路：

页面 draft → `FormDialog/FormDrawer` → `BusinessForm` → `BusinessField`（真实 ElFormItem）→ 本地/服务端错误 → 原提交函数 → 原 API。

#### 对象选择

业务字段 → Picker 根 → `ElSelect/ElTreeSelect` → 首次展开加载 → lookups → `/v1/*`。

### 2.3 已确认影响范围

- 37 条实际路由，定义在 `frontend/src/router/registry.ts`，组件解析在 `frontend/src/router/pageComponents.ts` 和模块 `pages/index.ts`。
- 当前 `frontend/src` 共 201 个 Vue SFC；静态 UI 审计扫描 201 个文件。
- 目标搜索页面 16 组；目标新增/编辑浮层 20 组；目标手写 label 约 46 处（含自定义 Picker/日期控件）。
- 涉及模块：
  - `shared/ui`
  - `people/employees`
  - `people/departments`
  - `people/positions`
  - `people/lifecycle`
  - `people/contracts`
  - `time/attendance`
  - `time/leave`
  - `time/overtime`
  - `time/travel`
  - `payroll`
  - `talent/performance`
  - `talent/recruiting`
  - `talent/training`
  - `platform`
  - `reporting`
- 直接影响共享原语的所有调用方；Picker 删除常驻搜索会影响考勤、差旅、报表、岗位、部门、异动、招聘、福利。
- 不涉及后端和数据库。

### 2.4 文档与代码一致性记录

1. `docs/superpowers/plans/2026-11-30-v26-full-ui-conformance-implementation-plan.md` 记录了筛选/表单迁移完成，但当前代码仍存在隐式请求和手写 label。本计划以 `fe5a6c0c` 实际代码为准。
2. `docs/05-ui-guidelines.md` 和 ADR-0041 要求弹窗正文由 `FormDrawer/FormDialog` 统一 padding；当前多个调用方重复加 padding。本轮保留共享组件为唯一 padding owner。
3. `scripts/audit_ui_primitives.mjs` 的 `FORM_CONTROL_SELECTORS` 不含自定义 Picker 和日期控件，导致 `<label><EmployeePicker/></label>` 仍能通过。本轮先补审计，再迁移。
4. V2.6 文档明确排除 198/201 个 Vue 文件全量机械重写；本计划按路由和实际业务链路收口。
5. 当前部分表单使用本地校验 + 手写 `*`，与 V2.6 的 `rules/required` 文案理想状态不一致。本轮不改提交时机和校验语义；仅将字段放入真实 `ElFormItem`，并把此差异保留为已知风险。

---

## 3. Implementation Steps

### Step 1: 补强共享 UI 审计与布局契约测试

#### Target

- Modify: `scripts/audit_ui_primitives.mjs:104-106,225-253`
- Modify: `scripts/tests/audit_ui_primitives.test.mjs:147-193`
- Modify: `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- Modify: `frontend/src/shared/ui/BusinessField.vue:40-74`
- Modify: `frontend/src/shared/ui/BusinessForm.vue:92-142`
- Modify: `frontend/src/shared/ui/SearchField.vue:21-30`
- Modify: `frontend/src/shared/ui/SearchPanel.vue:100-143`
- Modify: `frontend/src/shared/ui/BusinessDatePicker.vue`
- Modify: `frontend/src/shared/ui/pickers/EmployeePicker.vue:190-200`
- Modify: `frontend/src/shared/ui/pickers/PositionPicker.vue:139-148`
- Modify: `frontend/src/shared/ui/pickers/ContractPicker.vue:139-148`
- Modify: `frontend/src/shared/ui/pickers/SalarySchemePicker.vue:125-134`
- Test: `frontend/tests/e2e/real/form-search-conformance.spec.ts`（Add，Step 12 执行）

#### Interfaces

- `BusinessField` 对外 props 不变：`label`、`prop`、`rules`、`span`、`help`、`error`。
- `BusinessForm` 对外 props 不变：`model`、`rules`、`labelPosition`、`labelWidth`、`columns`、`disabled`、`loading`、`submitError`、`fieldErrors`。
- `SearchPanel` 对外 props/events 不变：`modelValue`、`defaults`、`whitelist`、`loading`、`submitTestId`、`resetTestId`、`query`、`reset`、`update:modelValue`。
- 不新增调用方必须传入的 class 或 prop。

#### Current Behavior

- `BusinessField` 只设置 `.el-form-item__content { min-width:0; width:100% }`。
- 日期控件外层 `<span data-testid="...">` 可能是 inline，内部 date editor 宽 220px，超出 176px 字段内容区。
- Picker 根 `.object-picker` 宽度由内容决定，`EmployeePicker` 在字段内约 218px。
- `SearchPanel` 的 Select 约 32px，日期约 36px；查询按钮 32px。
- `BusinessForm` 只在 viewport ≤879px 降单列；1920px 浏览器中的 640px 抽屉仍双列。
- 审计的 `FORM_CONTROL_SELECTORS` 不含 Picker 和 `BusinessDatePicker/AttendanceDateTimePicker`。

#### Change

1. 先写失败测试：
   - 在 `scripts/tests/audit_ui_primitives.test.mjs` 新增：
     ```js
     test('rejects custom pickers and date controls wrapped in hand-written labels', () => {
       const result = auditUiPrimitives({
         files: [{
           path: 'frontend/src/modules/example/CustomPickerLabel.vue',
           nodes: [
             node('label', [], 2, [
               node('employee-picker', [directive('model', 'employmentId')], 3),
             ]),
             node('label', [], 4, [
               node('business-date-picker', [directive('model', 'startDate')], 5),
             ]),
             node('label', [], 6, [
               node('el-checkbox', [directive('model', 'enabled')], 7),
             ]),
           ],
         }],
       })
       assert.equal(result.ok, false)
       const text = result.failures.join('\n')
       assert.ok(text.includes('employee-picker'))
       assert.ok(text.includes('business-date-picker'))
       assert.ok(!text.includes('el-checkbox'))
     })
     ```
   - 在 `frontend/tests/unit/sharedUiPrimitives.spec.ts` 新增源码级契约断言：
     - `BusinessField` 样式包含 `.el-form-item__content` 的 `width:100%`。
     - 样式包含 `.object-picker` 与 `.el-date-editor` 的宽度约束。
     - `BusinessForm` 样式包含容器查询或等价的宽度响应规则。
     - `SearchPanel` 包含控件高度与动作按钮高度对齐规则。
2. 运行：
   ```bash
   node --test scripts/tests/audit_ui_primitives.test.mjs
   cd frontend && pnpm test:unit -- sharedUiPrimitives.spec.ts
   ```
   预期：新增审计用例失败；共享契约测试失败。
3. 实现审计选择器：
   ```js
   const FORM_CONTROL_SELECTORS = [
     'el-input',
     'el-select',
     'el-date-picker',
     'el-input-number',
     'el-checkbox',
     'el-radio-group',
     'el-switch',
     'employee-picker',
     'department-picker',
     'position-picker',
     'contract-picker',
     'salary-scheme-picker',
     'business-date-picker',
     'attendance-date-time-picker',
   ]
   ```
4. 增加 `BusinessForm` 直接子控件检查覆盖自定义 Picker；保持 checkbox/radio 语义 label 例外。
5. 在共享字段中加入统一约束：
   ```css
   .business-field :deep(.el-form-item__content),
   .search-field :deep(.el-form-item__content) {
     display: flex;
     flex-direction: column;
     align-items: stretch;
     min-width: 0;
     width: 100%;
   }

   .business-field :deep(.el-form-item__content > *),
   .search-field :deep(.el-form-item__content > *) {
     min-width: 0;
     max-width: 100%;
     width: 100%;
   }

   .business-field :deep(.el-date-editor),
   .search-field :deep(.el-date-editor),
   .business-field :deep(.el-input-number),
   .search-field :deep(.el-input-number),
   .business-field :deep(.object-picker),
   .search-field :deep(.object-picker) {
     width: 100%;
   }

   .business-field :deep(.el-select__wrapper),
   .search-field :deep(.el-select__wrapper) {
     min-height: var(--v25-control-height);
   }
   ```
   若直接子元素规则影响帮助/错误文案，限定为控件与包装元素，只对 `.el-input`、`.el-select`、`.el-date-editor`、`.el-input-number`、`.object-picker`、`span`、`div` 生效，并增加注释说明不能在容器外做全局 `.el-*` reset。
6. `BusinessForm` 使用实际宽度响应：
   ```css
   .business-form {
     container-type: inline-size;
   }

   @container (max-width: 759px) {
     .business-form__grid {
       grid-template-columns: minmax(0, 1fr);
     }
     .business-field--span-2 {
       grid-column: span 1;
     }
   }
   ```
   保留现有 `@media (max-width: 879px)` 作为旧浏览器 fallback；不改变 `columns`/`span` 的公开语义。
7. `SearchPanel` 使用面板宽度响应，不只看 viewport：
   ```css
   .search-panel {
     container-type: inline-size;
   }
   @container (max-width: 1199px) {
     .search-panel__grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
   }
   @container (max-width: 839px) {
     .search-panel__grid { grid-template-columns: minmax(0, 1fr); }
   }
   .search-panel__actions :deep(.el-button) {
     min-height: var(--v25-control-height);
   }
   ```
8. 五类 Picker 根增加 `width:100%`；`BusinessDatePicker` 根和 `.el-date-editor` 保持 100%。
9. 重新运行 Step 1 测试，全部预期 PASS。

#### Reason

- 这是截图一、二、三的共同根因；先修一次共享层，避免逐页 CSS 补丁。
- 审计不升级，后续迁移会被同一类手写 label 绕过。

#### Risk

- Element Plus `el-form-item__content` 内部有绝对定位错误节点，强行 flex 可能影响错误位置；必须验证字段错误、help 文案和窄屏换行。
- `container-type` 需 Chromium 支持；真实浏览器验证必须覆盖 640px 抽屉。
- 直接子元素宽度规则可能影响上传控件；迁移后逐页检查。

#### Verification

```bash
node --test scripts/tests/audit_ui_primitives.test.mjs
node scripts/audit_ui_primitives.mjs
cd frontend && pnpm test:unit -- sharedUiPrimitives.spec.ts
```

预期：审计自测 PASS；仓库审计在迁移前仍会报告目标已知违规，Step 2–12 完成后为 0 失败。

---

### Step 2: 收敛 DepartmentPicker 与五类 Picker 宽度

#### Target

- Modify: `frontend/src/shared/ui/pickers/DepartmentPicker.vue:26-75,120-155,157-190`
- Modify: `frontend/src/shared/ui/pickers/EmployeePicker.vue:190-205`
- Modify: `frontend/src/shared/ui/pickers/PositionPicker.vue:139-155`
- Modify: `frontend/src/shared/ui/pickers/ContractPicker.vue:139-155`
- Modify: `frontend/src/shared/ui/pickers/SalarySchemePicker.vue:125-141`
- Test: `frontend/tests/unit/objectPickers.spec.ts:316-445`
- Test: `frontend/tests/e2e/real/form-search-conformance.spec.ts`（Add）

#### Interfaces

- Picker props 不变：
  - `EmployeePicker`：`modelValue`、`asOf`、`multiple`、`orgUnitId`、`status`、`purpose`、`disabled`、`label`
  - `DepartmentPicker`：`modelValue`、`asOf`、`excludeSubtreeOf`、`disabled`、`label`
  - `PositionPicker`：`modelValue`、`departmentId`、`asOf`、`disabled`、`label`
  - `ContractPicker`：`modelValue`、`employmentId`、`asOf`、`disabled`、`label`
  - `SalarySchemePicker`：`modelValue`、`asOf`、`disabled`、`label`
- `DepartmentPicker` 不新增 prop；过滤逻辑改为内部 `filter-node-method`。

#### Current Behavior

- `DepartmentPicker` 在 `ElTreeSelect` 下方渲染独立 `el-input`（第 146 行），`q` 直接过滤 `treeData`。
- 关闭态实际占两行，且 `SearchPanel` 内字段高度为 76–80px，而其他字段为 36px。
- Picker 根宽度由内容决定，字段内容区右侧留白。

#### Change

1. 写测试：
   - `objectPickers.spec.ts` 新增断言：关闭态不存在 `aria-label="搜索部门"` 的额外输入。
   - 打开树选择器后，`filter-node-method` 对 `name/code/fullPath` 匹配，不依赖外部 `q`。
   - 历史值回显、排除子树、403/空态测试保持通过。
2. 删除 `q` 与外部 `<el-input>`，将过滤交给 `ElTreeSelect`：
   ```vue
   <el-tree-select
     ...
     filterable
     :filter-node-method="filterNode"
   />
   ```
   ```ts
   function filterNode(value: string, data: DepartmentNode): boolean {
     const keyword = value.trim().toLowerCase()
     if (keyword === '') return true
     return data.label.toLowerCase().includes(keyword)
       || data.code.toLowerCase().includes(keyword)
   }
   ```
   若 `fullPath` 不在 `DepartmentNode` 中，保留 `rows` 查找：
   ```ts
   const row = rows.value.find((entry) => entry.id === data.id)
   return data.label.toLowerCase().includes(keyword)
     || data.code.toLowerCase().includes(keyword)
     || (row?.fullPath.toLowerCase().includes(keyword) ?? false)
   ```
3. 所有 Picker 根样式加入：
   ```css
   .object-picker {
     width: 100%;
   }
   ```
4. 保留 `department-option-*` testid，确保招聘/异动 E2E 可继续定位。
5. 不改变首次展开加载、历史值只读、错误/空态和 `excludeSubtreeOf` 行为。

#### Reason

- 共享契约要求对象选择器关闭态只占 36px 一行。
- 删除外部输入后，所有使用 `DepartmentPicker` 的筛选/表单立即获得一致高度。

#### Risk

- 现有单元测试或 E2E 可能通过额外搜索 input 输入关键字；需同步改为插件内 `filterable` 的输入。
- `filter-node-method` 的签名和 teleport 行为需在真实浏览器验证。
- 删除 `q` 后不能再按 `fullPath` 做外部过滤，必须确保 `filterNode` 覆盖完整路径。

#### Verification

```bash
cd frontend
pnpm test:unit -- objectPickers.spec.ts
pnpm test:unit -- DepartmentWorkspace.spec.ts PositionWorkspace.spec.ts RecruitmentWorkspace.spec.ts
```

真实浏览器检查 `/attendance`、`/hr/departments`、`/recruitment/requests` 的 DepartmentPicker 关闭态高度和展开搜索。

---

### Step 3: 搜索生命周期迁移 A（Reporting / Workflow / Engagement）

#### Target

- Modify: `frontend/src/modules/reporting/pages/DashboardPage.vue:44,148-180,311-322`
- Modify: `frontend/src/modules/reporting/components/ReportRunner.vue:1-112`
- Modify: `frontend/src/modules/reporting/pages/ReportsPage.vue:55-115,139-165,210-240`
- Modify: `frontend/src/modules/platform/pages/WorkflowCenterPage.vue:45-62,173-270,288-368,414`
- Modify: `frontend/src/modules/reporting/pages/NoticesPage.vue:353-366,440-455`
- Modify: `frontend/src/modules/platform/pages/NotificationsPage.vue:75-95,194-200,299-347`
- Modify: `frontend/src/modules/platform/pages/BenefitsPage.vue:154-162,972-980`
- Test: `frontend/tests/unit/dashboardSections.spec.ts`
- Test: `frontend/tests/unit/ReportingWorkspace.spec.ts`
- Test: `frontend/tests/unit/reportWorkspace.spec.ts`
- Test: `frontend/tests/unit/reportErrorState.spec.ts`
- Test: `frontend/tests/unit/WorkflowCenter.spec.ts`
- Test: `frontend/tests/unit/NotificationAuditWorkspace.spec.ts`
- Test: `frontend/tests/unit/platformWorkspaces.spec.ts`
- Test: `frontend/tests/unit/BenefitsWorkspace.spec.ts`

#### Interfaces

- `SearchPanel` 仍是 query/reset owner。
- `ReportRunner` 新增明确的运行事件：
  ```ts
  type ReportRunPayload = {
    asOf: string
    filters: Record<string, string>
  }

  const emit = defineEmits<{
    'update:asOf': [value: string]
    'update:filters': [value: Record<string, string>]
    run: [payload: ReportRunPayload]
  }>()
  ```
- `ReportsPage.execute(payload?: ReportRunPayload)` 使用 payload 覆盖 `asOf`/`filters` 后再调用 `runReport`。
- `WorkflowCenterPage` 保持 `view` 为导航；`status/type/businessDate` 进入 SearchPanel。
- `NotificationsPage` 保持客户端筛选，不调 API。

#### Current Behavior

- Dashboard `watch(asOf)` 自动 `load()`。
- ReportRunner 用 `BusinessForm + BusinessField`，参数变化即时更新，无 Reset；`prop="field"` 不是真实模型路径。
- Workflow 状态/类型 chip 点击即请求，只有日期是裸 SearchField。
- Notices chip 点击即调用 `load()`。
- Notifications chip 直接改 computed 条件，无 SearchPanel/reset。
- Benefits 参保筛选是 `BusinessField` + computed 即时过滤，无 query/reset。

#### Change

1. Dashboard：
   - 在页头保留刷新按钮；
   - 日期移入 `SearchPanel + SearchField`；
   - 使用 `filterDraft`/`appliedAsOf`；
   - 删除 `watch(asOf, ...)`；
   - 查询/重置分别触发一次快照加载；
   - 默认业务今日。
2. ReportRunner：
   - 将 `BusinessForm + BusinessField` 替换为 `SearchPanel + SearchField`；
   - 使用本地 `draft` 保存 asOf 与 filters；
   - `defaults` 来自报表定义的首个选项与业务今日；
   - 查询/重置均 emit `run`，携带完整 payload；
   - 每个参数字段使用真实 `prop`，不再使用 `prop="field"`。
3. ReportsPage：
   - `execute(payload)` 接收 payload，更新 applied/asOf 后调用原 `runReport`；
   - 不再依赖父组件在事件异步传播后才读取旧 props。
4. WorkflowCenter：
   - 保留 VIEWS 导航和分页；
   - 状态、类型、业务日期放入 `SearchPanel + SearchField`；
   - `applyFilters(value)` 更新 applied 并加载；
   - 删除 `setStatus/setType` 的直接请求，改为仅更新 draft；
   - 重置恢复 `status=''`、`type=''`、`businessDate=''` 并加载一次。
5. Notices：
   - 公告筛选 chip 改为 `SearchField` 的 select；
   - `defaults={ filter:'all' }`；
   - query/reset 各一次 `load()`；
   - 不再用 chip 触发请求。
6. Notifications：
   - 阅读状态、业务类型进入 SearchPanel/SearchField；
   - query 写入 `appliedFilter`/`appliedType`；
   - reset 恢复 `all`/`''`；
   - 客户端 computed 只读 applied；
   - 不新增 API 请求。
7. Benefits 参保筛选：
   - 移入 SearchPanel/SearchField；
   - `appliedEnrollmentFilter` 在 query 时更新；
   - reset 清空；
   - 客户端客户端过滤不调 API。

#### Reason

- 这些页面是业务筛选入口，必须统一 query/reset 生命周期。
- ReportRunner 当前混用 `BusinessForm` 与 `SearchField`，且没有 reset，属于结构契约错误。
- Notifications/Benefits 筛选是客户端，但仍需统一视觉和 reset 体验。

#### Risk

- 报表参数由服务端定义，默认值必须来自 `definition.filters`，不能用空字符串替代有意义的默认选项。
- Workflow 的 `view` 是导航，不应被装入筛选 draft。
- Notifications 是当前账号自己的通知，不能改成跨账号查询。
- 公告 chip 与阅读状态语义不能丢失。

#### Verification

```bash
cd frontend
pnpm test:unit -- dashboardSections.spec.ts ReportingWorkspace.spec.ts reportWorkspace.spec.ts reportErrorState.spec.ts
pnpm test:unit -- WorkflowCenter.spec.ts NotificationAuditWorkspace.spec.ts platformWorkspaces.spec.ts
pnpm test:unit -- BenefitsWorkspace.spec.ts
```

检查请求次数：修改筛选控件不请求；点击查询只请求一次；点击重置只请求一次；分页使用 applied。

---

### Step 4: 搜索生命周期迁移 B（People / Time）

#### Target

- Modify: `frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue:570-582`
- Modify: `frontend/src/modules/people/departments/components/DepartmentTree.vue:76-90`
- Modify: `frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue:292-295,378-455`
- Modify: `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue:265-286,532-593`
- Modify: `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue:247-254,374-393`
- Modify: `frontend/src/modules/time/leave/components/LeaveBalancePanel.vue:150-215`
- Modify: `frontend/src/modules/time/leave/components/LeaveLedgerPanel.vue:155-179`
- Modify: `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue:265-276,400-423`
- Modify: `frontend/src/modules/time/travel/components/TravelReportPanel.vue:108-136`
- Test: `frontend/tests/unit/DepartmentWorkspace.spec.ts`
- Test: `frontend/tests/unit/movementLedgerQuery.spec.ts`
- Test: `frontend/tests/unit/MovementWorkspace.spec.ts`
- Test: `frontend/tests/unit/contractLedgerFilter.spec.ts`
- Test: `frontend/tests/unit/LeaveWorkspace.spec.ts`
- Test: `frontend/tests/unit/leaveWorkspaceTabs.spec.ts`
- Test: `frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts`
- Test: `frontend/tests/unit/TravelWorkspace.spec.ts`

#### Interfaces

- Time subject semantics 不变：
  - 考勤/请假/加班团队台账可留空员工读取授权范围；
  - 月度/余额/补卡/排班/登记/结算仍要求明确主体；
  - 管理页面不默认登录账号本人。
- `MovementWorkspacePage` 的 `typeFilter/statusFilter/employeeFilter/search/effectiveFrom/effectiveTo/page/view` URL 同步保留。
- `ContractWorkspacePage` 的 `within_days` 仍提交服务端。

#### Current Behavior

- 部门业务日期 `@change="loadWorkspace"`；树搜索顶部 span label。
- 异动类型 tab 点击即请求，并与 SearchPanel 类型字段重复。
- 合同到期 chip 点击即请求。
- 请假员工 Picker `watch` 自动加载；余额/流水选择即加载。
- 加班员工 Picker `watch` 自动加载。
- 差旅统计用 `BusinessForm`，无统一 reset。

#### Change

1. 部门：
   - 业务日期移入 SearchPanel；
   - 删除 `@change="loadWorkspace"`；
   - 查询/重置各一次 `loadWorkspace()`；
   - 默认业务今日；
   - `DepartmentTree` 保留即时树过滤，不使用 SearchPanel 的请求生命周期，但视觉字段改为 `SearchField`/真实 ElFormItem 结构。
2. 异动：
   - 顶部类型 tab 只同步 `typeFilter` draft，不直接请求；
   - SearchPanel 查询统一应用全部 draft；
   - 删除重复请求路径；
   - URL query 只写 applied；
   - 分页、报表视图切换继续使用 applied。
3. 合同：
   - 到期窗口 chip 移入 SearchPanel/SearchField；
   - `defaults={ expiryWindow:'60' }`；
   - query 更新 applied 后加载一次；
   - 保留台账/模板两个独立 SearchPanel。
4. 请假：
   - 申请员工 Picker 移入 SearchPanel/SearchField；
   - 删除 `watch(selectedEmploymentId)` 的自动 `load()`；
   - query 更新 `appliedEmploymentId` 后加载一次；
   - reset 清空并加载一次；
   - `LeaveBalancePanel` 的假别选择和 `LeaveLedgerPanel` 的流水选择改为字段结构 + 显式查询，避免 `@change` 即请求；
   - 代申请抽屉内部员工选择、余额预览、写入主体语义保持不变。
5. 加班：
   - 员工 Picker 移入 SearchPanel；
   - 删除 `watch(selectedEmploymentId) → load()`；
   - query/reset 各一次；
   - 规则/结算/调休独立读取语义保留。
6. 差旅统计：
   - `BusinessForm + BusinessField` 改 `SearchPanel + SearchField`；
   - 起止日期 defaults；
   - query/reset 各一次 `load()`。

#### Reason

- 这些页面是截图一、二、三和 P15–P18 施工卡的主要残留。
- 直接删除 watcher/@change 可以保证“控件变化不请求”。

#### Risk

- 请假/加班的 subject 语义敏感，不能为了查询统一而把空主体写操作放开。
- 异动类型 tab 若不直接请求，用户需要再点查询；必须提供文案或保持查询按钮明显，避免误以为 tab 已应用。
- 合同到期窗口的默认 60 天必须保留。
- 部门树搜索是本地即时过滤，不属于列表查询；不能用错误的方式套用 query/reset。

#### Verification

```bash
cd frontend
pnpm test:unit -- DepartmentWorkspace.spec.ts movementLedgerQuery.spec.ts MovementWorkspace.spec.ts contractLedgerFilter.spec.ts
pnpm test:unit -- LeaveWorkspace.spec.ts leaveWorkspaceTabs.spec.ts OvertimeWorkspaceTabs.spec.ts TravelWorkspace.spec.ts
```

真实浏览器检查 `/hr/departments`、`/hr/movements`、`/hr/contracts`、`/leave`、`/overtime`、`/travel?tab=reports`。

---

### Step 5: 搜索生命周期迁移 C（Payroll / Users / Settings）

#### Target

- Modify: `frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue:169-175,197-218`
- Modify: `frontend/src/modules/payroll/components/PayrollConfigPanel.vue:68,116-123,495-515`
- Modify: `frontend/src/modules/platform/pages/SystemUsersPage.vue:144-155,358-378,414-456`
- Modify: `frontend/src/modules/platform/components/SettingsCalendarTab.vue:109-134,285-305`
- Test: `frontend/tests/unit/managementPayslips.spec.ts`
- Test: `frontend/tests/unit/PayrollWorkspace.spec.ts`
- Test: `frontend/tests/unit/PayrollWorkspaceTabs.spec.ts`
- Test: `frontend/tests/unit/systemUsersPage.spec.ts`
- Test: `frontend/tests/unit/SettingsWorkspace.spec.ts`

#### Interfaces

- `PayrollPayslipsPanel` 保留“必须指定员工/批次/期间”的服务端语义。
- `SystemUsersPage` 搜索字段新增 `q` 到同一 SearchPanel；page/pageSize 变化仍独立请求。
- `SettingsCalendarTab` 年度筛选只影响日历读取，不影响发布表单。

#### Current Behavior

- `PayrollPayslipsPanel` 已有 SearchPanel，但 `watch([employmentId,runId,period])` 自动 load。
- `PayrollConfigPanel` 项目搜索在 DataTable `show-search` 内，客户端即时过滤。
- `SystemUsersPage` 搜索在 DataTable 内，250ms debounce 自动请求；reset 不清搜索。
- `SettingsCalendarTab` 年度 input-number `@change="setYear"` 即加载。

#### Change

1. PayrollPayslips：
   - 删除 watcher；
   - `@query="applyPayslipFilters"`，`@reset="resetPayslipFilters"`；
   - reset 使用 defaults，不手写三字段与 SearchPanel 双 owner。
2. PayrollConfig：
   - `itemSearch` 移入 SearchPanel/SearchField；
   - `appliedItemSearch` 在 query 时更新；
   - reset 清空，不请求 API；
   - 表格只按 applied 过滤。
3. SystemUsers：
   - 搜索、状态、角色同一 SearchPanel draft/defaults；
   - 删除 debounce watcher；
   - query 写入 applied 并请求一次；
   - reset 清空 q/status/role 并请求一次；
   - page/pageSize 变化单独请求。
4. SettingsCalendar：
   - 年度选择移入 SearchPanel/SearchField；
   - query 才 `loadCalendar()`；
   - reset 恢复业务当前年；
   - 发布日历仍走原确认 Dialog。

#### Reason

- 消除搜索页剩余的自触发请求和 DataTable 内建搜索双 owner。
- 保证分页和 reset 使用 applied 状态。

#### Risk

- 管理工资条没有筛选时服务端拒绝查询；reset 后空条件必须保持原错误提示，不能变成静默空列表。
- 薪资项目搜索是客户端过滤，不应被误改为服务端调用。
- 用户搜索的 debounce 被删除后，输入期间不会自动刷新；必须由查询按钮明确触发。
- 日历年份有上下一年按钮，需统一改为“更新 draft + 点击查询”还是保留上下一年作为显式导航。计划选择：上下一年按钮保留为显式导航并触发一次加载；输入框变化不自动加载，必须查询。

#### Verification

```bash
cd frontend
pnpm test:unit -- managementPayslips.spec.ts PayrollWorkspace.spec.ts PayrollWorkspaceTabs.spec.ts
pnpm test:unit -- systemUsersPage.spec.ts SettingsWorkspace.spec.ts
```

---

### Step 6: 福利新增/编辑浮层化

#### Target

- Modify: `frontend/src/modules/platform/pages/BenefitsPage.vue:882-925,993-1052,1128-1170,1183-1210`
- Test: `frontend/tests/unit/BenefitsWorkspace.spec.ts`
- Test: `frontend/tests/unit/SettingsWorkspace.spec.ts`

#### Interfaces

- 保留 API：
  - `POST /v1/benefits/plans`
  - `POST /v1/benefits/enrollments`
  - `POST /v1/benefits/transactions`
- 保留幂等键：
  - `benefit-plan`
  - `benefit-enrollment`
  - `benefit-transaction`
- 保留 testid：
  - `benefit-plan-code`、`benefit-plan-name`、`benefit-plan-employer-rate`、`benefit-plan-employee-rate`、`benefit-plan-effective-from`、`benefit-plan-effective-to`、`benefit-plan-submit`
  - `benefit-enrollment-employment`、`benefit-enrollment-plan`、`benefit-enrollment-base`、`benefit-enrollment-effective-from`、`benefit-enrollment-effective-to`、`benefit-enrollment-submit`
  - `benefit-transaction-employment`、`benefit-transaction-enrollment`、`benefit-transaction-period`、`benefit-transaction-payroll-run`、`benefit-transaction-submit`

#### Current Behavior

- 三个新增表单常驻页面，部分字段用 `.benefit-form` flex 和手写 `label.benefit-field`。
- 日期/员工字段与真实 `BusinessField` 混排。
- 页面被 flex 规则推挤到右侧，产生空白和不对齐。

#### Change

1. 新增状态：
   ```ts
   const planEditorOpen = ref(false)
   const enrollmentEditorOpen = ref(false)
   const transactionEditorOpen = ref(false)
   ```
2. 页面入口按钮（仅 `canManage` 显示）：
   - 福利方案 Tab：`新增方案版本`
   - 参保登记 Tab：`登记参保版本`
   - 缴费台账 Tab：`登记缴费台账`
3. 将 882–925 表单移入 `FormDrawer size="md"`，保留原字段和 `data-testid`；所有日期/员工/方案字段改 `BusinessField`。
4. 将 993–1052 表单移入 `FormDrawer size="md"`。
5. 将 1128–1170 表单移入 `FormDialog size="md"`。
6. 保留原提交函数、错误提示和成功消息；提交成功后关闭对应浮层并刷新。
7. 删除 `.benefit-form` 的 flex 布局规则，改为共享 `BusinessForm` 网格；只保留必要的业务卡片布局。
8. 表单字段的 `prop` 与真实 model 对齐：
   - `plan.code/name/employerRate/employeeRate/effectiveFrom/effectiveTo`
   - `enrollment.employmentId/planId/baseYuan/effectiveFrom/effectiveTo`
   - `transaction.employmentId/enrollmentId/period/payrollRunId`

#### Reason

- V2.6 P34 明确要求新增/调整浮层、紧凑选择器、金额日期标准组件。
- 常驻表单与页面卡片布局混排是截图四的直接问题。

#### Risk

- 现有 BenefitsWorkspace 测试默认在页面上直接查找 `benefit-plan-code`；迁入 dialog 后元素位于 Teleport，需要测试显式打开入口或 stub `FormDialog`。
- 参保/台账表单依赖页面已加载的引用数据；打开浮层时要保证 options 已加载或提供 loading/error。
- 金额/费率转换和幂等键不能变。

#### Verification

```bash
cd frontend
pnpm test:unit -- BenefitsWorkspace.spec.ts SettingsWorkspace.spec.ts
```

必须覆盖：
- 打开/关闭浮层；
- 方案新增成功后关闭并刷新；
- 参保/台账 payload 与 idempotencyKey 不变；
- 只读能力不显示入口；
- 422 错误保留输入。

---

### Step 7: 角色 CRUD 与页面目录编辑浮层化

#### Target

- Modify: `frontend/src/modules/platform/pages/SystemRolesPage.vue:542-681,956-1008`
- Modify: `frontend/src/modules/platform/pages/SystemPagesPage.vue:208-280,365-412`
- Test: `frontend/tests/unit/systemRolesPage.spec.ts:390-425`
- Test: `frontend/tests/unit/systemPagesPage.spec.ts:70-155`

#### Interfaces

- Roles:
  - create → `FormDialog size="md"`
  - rename/copy → `FormDialog size="md"`
  - delete → `FormDialog size="sm"`
  - 保留 `role-create-form`、`role-form-code`、`role-form-name`、`role-form-purpose`、`role-form-source`、`role-form-submit`、`role-copy-submit`、`role-delete-form`。
- Pages:
  - 菜单覆盖编辑 → `FormDialog size="sm"`
  - 保留 `menu-label-*`、`menu-visible-*`、`menu-order-*`、`menu-override-save-*`、`menu-override-reset-*`。
- 复杂授权四 Tab、RoleScopeEditor、RoleActionMatrix 保持内联。

#### Current Behavior

- `SystemRolesPage` 的 create/rename/copy/delete 使用页面底部常驻 panel。
- `SystemPagesPage` 在 DataTable 单元格中直接渲染 `el-input/el-checkbox/el-input-number`，没有真实 `ElFormItem`。
- 两者都造成页面下沉和表格操作拥挤。

#### Change

1. Roles：
   - 新增 `roleDialogOpen` 或复用 `formMode` 驱动 FormDialog；
   - 将 956–1008 内容移入 Dialog body；
   - Dialog footer 保留原提交/取消 testid；
   - 删除成功后关闭；
   - 冲突/422 在 Dialog 内显示。
2. Pages：
   - 新增 `menuEditorPageCode` 状态；
   - 表格行操作只保留“编辑展示”按钮；
   - 编辑 Dialog 内使用 `BusinessForm + BusinessField`；
   - 字段为显示名称、可见、排序；
   - 保存/恢复默认/撤销未保存修改均在 Dialog 内；
   - 保留现有 API 和成功后 reload/setDrafts。
3. 不改变 `RolePageTree`、`RoleActionMatrix`、`RoleScopeEditor`、`RoleFieldPolicyEditor` 的布局和内联语义。

#### Reason

- V2.6 P29–P31 明确要求角色 CRUD 和菜单编辑使用标准浮层。
- 表格内直接编辑无 `prop`/字段错误边界，不符合表单契约。

#### Risk

- `SystemRolesPage` 的 `formMode` 同时承载 create/rename/copy/delete，迁移时容易让 delete 也打开错误 title。
- `SystemPagesPage` 的保存/恢复默认按钮原来行内可见，迁入 Dialog 后测试必须打开对应页面行。
- 菜单覆盖的 `idempotencyKey`、label null、visible、sort_order 逻辑不能变。

#### Verification

```bash
cd frontend
pnpm test:unit -- systemRolesPage.spec.ts systemPagesPage.spec.ts
```

覆盖：
- 四类角色动作打开正确标题和字段；
- 删除不可逆确认；
- 菜单保存 POST/PATCH、恢复默认 DELETE；
- 无权限时不显示入口；
- Dialog 关闭后列表状态不丢失。

---

### Step 8: 考勤、部门成员、岗位任职资格浮层化

#### Target

- Modify: `frontend/src/modules/time/attendance/components/AttendanceShiftAdmin.vue:31-164,181-282`
- Modify: `frontend/src/modules/time/attendance/components/AttendanceSchedulePanel.vue:120-155`
- Modify: `frontend/src/modules/time/attendance/components/AttendanceRulePanel.vue:123-155`
- Modify: `frontend/src/modules/time/attendance/components/AttendanceClosingPanel.vue:141-156`
- Modify: `frontend/src/modules/people/departments/components/DepartmentMembersPanel.vue:248-283`
- Modify: `frontend/src/modules/people/positions/components/PositionRequirementsPanel.vue:224-282`
- Test: `frontend/tests/unit/attendanceShiftAdmin.spec.ts`
- Test: `frontend/tests/unit/attendanceWorkspaceTabs.spec.ts`
- Test: `frontend/tests/unit/DepartmentWorkspace.spec.ts`
- Test: `frontend/tests/unit/positionRequirementsPanel.spec.ts`
- Test: `frontend/tests/unit/PositionWorkspace.spec.ts`

#### Interfaces

- Shift:
  - 新建/编辑 → `FormDrawer size="md"`
  - 停用原因 → `FormDialog size="sm"`
  - 保留 `attendance-shift-form`、`attendance-shift-code/name/start/end/break/valid-from/valid-to/submit`、`attendance-shift-disable-*`。
- Schedule:
  - 新增排班 → `FormDialog size="sm"`
  - 保留 `attendance-schedule-form`、`attendance-schedule-employee-picker/date/template/submit`。
- Department members:
  - 调入成员 → `FormDialog size="sm"`
  - 保留 `member-employment-picker`、`member-effective-date`、`member-reason`、`member-add`、`member-add-error`。
- Position requirements:
  - 资格版本 → `FormDrawer size="md"`（若多行动态行超过一屏可用 `lg`）
  - 保留 `position-requirements`、`requirement-input-*`、`position-requirements-save`、`position-requirements-error-*`。

#### Current Behavior

- Shift 新建/编辑和停用原因均在页面常驻展示；手写 `label` 包日期/时间。
- Schedule 三个字段常驻页面。
- DepartmentMembersPanel 调入成员常驻 footer。
- PositionRequirementsPanel 全量动态字段常驻当前 Tab。
- AttendanceRulePanel/ClosingPanel 是页级动作，保留内联但含手写 label。

#### Change

1. Shift：
   - 增加 `formOpen`、`disableOpen` 状态；
   - 新建/编辑进入 FormDrawer，停用进入 FormDialog；
   - 保留 `beginEdit`、`resetForm`、`disable` 函数语义；
   - 手写 label 全部改 BusinessField；
   - 停用按钮只打开 Dialog，不直接提交。
2. Schedule：
   - 增加 `formOpen`，表格上方只保留“新增排班”入口；
   - 表单放入 FormDialog；
   - 提交成功后关闭并清空必要字段。
3. Department members：
   - 增加 `addOpen`；
   - 将 footer 表单移入 FormDialog；
   - 移除 `department-member-form` 的 footer 布局依赖。
4. Position requirements：
   - 增加 `editorOpen`；
   - 版本历史留在页面；
   - 编辑区移入 FormDrawer；
   - `effectiveFrom` 默认 asOf；
   - 保留动态 `draftRows` 和 `firstFieldError`。
5. Agenda：
   - `AttendanceRulePanel` 保留内联，但把生效日 `label` 改 BusinessField。
   - `AttendanceClosingPanel` 保留内联，但把考勤月 `label` 改 BusinessField。
   - 不将规则发布和月结动作改为浮层，避免改变既有操作节奏。

#### Reason

- Shift/Schedule/Member/Requirements 是简单实体写入，符合 V2.6 浮层契约。
- Rule/Closing 是页级配置/命令，保持内联更符合最小改动原则，仅修复字段结构。

#### Risk

- Shift 的“编辑会生成新版本”和停用关窗语义必须保留。
- Schedule 的冲突/关账错误文案不能变。
- Requirement 动态行可能有任意键，`prop` 必须继续使用行 key，不能统一成 `field`。
- 迁移后现有测试的 `trigger('submit')` 需要先打开浮层。

#### Verification

```bash
cd frontend
pnpm test:unit -- attendanceShiftAdmin.spec.ts attendanceWorkspaceTabs.spec.ts
pnpm test:unit -- DepartmentWorkspace.spec.ts positionRequirementsPanel.spec.ts PositionWorkspace.spec.ts
```

---

### Step 9: 候选人七个写操作面板浮层化

#### Target

- Modify: `frontend/src/modules/talent/recruiting/components/CandidateApplicationsPanel.vue:137-175`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateInterviewsPanel.vue:114-160`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateEvaluationsPanel.vue:109-150`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateOffersPanel.vue:177-261`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateCommunicationsPanel.vue:84-119`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateTalentPoolPanel.vue:80-103`
- Modify: `frontend/src/modules/talent/recruiting/components/CandidateConversionPanel.vue:139-170`
- Test: `frontend/tests/unit/RecruitmentWorkspace.spec.ts`
- Test: `frontend/tests/unit/recruitmentCandidateDetailTabs.spec.ts`
- Test: `frontend/tests/unit/recruitmentApplications.spec.ts`
- Test: `frontend/tests/unit/performanceBonusMapping.spec.ts`（仅验证未受影响）
- E2E: `frontend/tests/e2e/real/recruitment-workspace.spec.ts`

#### Interfaces

- 每个面板保留原 props/emits/API：
  - applications: `POST /v1/recruitment/candidates/{id}/applications`
  - interviews: `POST /v1/recruitment/candidates/{id}/interviews`
  - evaluations: `POST /v1/recruitment/candidates/{id}/evaluations`
  - offers: `POST /v1/recruitment/offers`、`POST /v1/recruitment/offers/{id}/accept`
  - communications: `POST /v1/recruitment/candidates/{id}/communications`
  - talent pool: `POST /v1/recruitment/candidates/{id}/talent-pool`
  - conversion: `POST /v1/recruitment/candidates/{id}/convert`
- 保留 testid：`application-*`、`interview-*`、`evaluation-*`、`offer-*`、`communication-*`、`talent-pool-*`、`conversion-*`。

#### Current Behavior

- 除 Offer 接受对话框外，六个面板的新增/登记表单常驻 Tab 内部。
- CandidateTalentPool/Conversion/Offers 仍有手写 label 包 Picker/日期。
- 页面高度和空态被常驻表单占用。

#### Change

1. 每个面板增加独立 open 状态和入口按钮：
   - 应聘申请 → FormDialog md
   - 面试安排 → FormDialog md
   - 面试评价 → FormDrawer md（字段多）
   - Offer 创建 → FormDialog md；保留接受 Offer 的现有 Dialog
   - 沟通记录 → FormDialog md
   - 人才库 → FormDialog sm
   - 录用转入职 → FormDialog md
2. 将原 `BusinessForm` 整块移入浮层 body；列表留原处。
3. 所有手写 label 改 `BusinessField`：
   - Conversion 目标组织
   - Offers 目标组织
   - TalentPool 保留至
4. 保持每个面板的 `canManage` 条件、禁用条件、loading、错误、成功后刷新/emit。
5. 不改变 CandidatePipeline 的卡片内移动阶段选择；那是行级动作。

#### Reason

- V2.6 P22/P25 要求候选人登记使用标准浮层。
- 逐个表单常驻会让候选人详情变成长页面，且与新增/编辑动作统一目标冲突。

#### Risk

- 有些表单字段依赖已加载的 applications/interviews/offers；打开浮层时必须已加载或显示 loading。
- Offer 接受 Dialog 和 Offer 创建 Dialog 不能共用错误状态导致互相覆盖。
- 转换入职是高风险写操作，必须保留确认和幂等语义。
- 真实 E2E 依赖 testid 和可点击入口，迁移后要更新 locator。

#### Verification

```bash
cd frontend
pnpm test:unit -- RecruitmentWorkspace.spec.ts recruitmentCandidateDetailTabs.spec.ts recruitmentApplications.spec.ts
```

真实浏览器：候选人详情七个 Tab 逐个打开/关闭、提交失败保留值、无权限不显示入口。

---

### Step 10: 差旅费用、加班结算、员工附件与浮层内手写 label

#### Target

- Modify: `frontend/src/modules/time/travel/components/TravelExpensesPanel.vue:243-285`
- Modify: `frontend/src/modules/time/overtime/components/OvertimeSettlementPanel.vue:148-181`
- Modify: `frontend/src/modules/people/employees/components/EmployeeFileList.vue:471-527`
- Modify: `frontend/src/modules/time/travel/components/TravelRequestDrawer.vue:199-210`
- Modify: `frontend/src/modules/time/overtime/components/TravelRequestDrawer.vue:147-165`
- Modify: `frontend/src/modules/time/overtime/components/TravelExpensePanel.vue:198-266`
- Modify: `frontend/src/modules/platform/components/ChangePasswordDialog.vue:165-224`
- Modify: `frontend/src/modules/platform/components/StatutoryParametersPanel.vue:519-551`
- Modify: `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue:382-394`
- Modify: `frontend/src/modules/talent/recruiting/components/RequisitionFormDrawer.vue:242-331`
- Modify: `frontend/src/modules/talent/training/components/TrainingCheckinPanel.vue:197-210`
- Modify: `frontend/src/modules/talent/training/components/TrainingEnrollmentPanel.vue:295-333`
- Modify: `frontend/src/modules/talent/training/components/TrainingSessionsPanel.vue:321-337`
- Modify: `frontend/src/modules/time/attendance/components/AttendanceCorrectionDrawer.vue:139-170`
- Modify: `frontend/src/modules/time/leave/components/LeavePoliciesPanel.vue:303-320`
- Modify: `frontend/src/modules/time/leave/components/LeaveRequestDrawer.vue:357-418`
- Modify: `frontend/src/modules/platform/components/SettingsFileTab.vue:27-47`
- Test: `frontend/tests/unit/TravelWorkspace.spec.ts`
- Test: `frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts`
- Test: `frontend/tests/unit/OvertimeTravelWorkspace.spec.ts`
- Test: `frontend/tests/unit/employeeImportExportActions.spec.ts`
- Test: `frontend/tests/unit/AccountSecurityPage.spec.ts`
- Test: `frontend/tests/unit/SettingsWorkspace.spec.ts`
- Test: `frontend/tests/unit/PerformanceWorkspace.spec.ts`
- Test: `frontend/tests/unit/RecruitmentWorkspace.spec.ts`
- Test: `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts`
- Test: `frontend/tests/unit/AttendanceWorkspace.spec.ts`
- Test: `frontend/tests/unit/LeaveWorkspace.spec.ts`

#### Interfaces

- Travel expenses:
  - `FormDialog size="md"`；入口“登记费用”仅 `canSubmit` 显示。
  - 保留 `travel-expense-form`、`travel-expense-request/category/amount-cents/note/submit`。
- Overtime settlement:
  - `FormDialog size="sm"`；入口在待结算行。
  - 保留 `overtime-settlement-method-*`、`overtime-settlement-reason-*`、`overtime-settlement-confirm-*`。
- Employee file upload:
  - `FormDialog size="sm"`；入口“上传附件”。
  - 保留 `file-upload-input/category/retention/submit`。
- 其余手写 label 只迁移结构，不改变字段、校验和提交函数。

#### Current Behavior

- 三类写操作仍常驻页面。
- 12 个浮层内仍有 `label` 包自定义 Picker/日期控件。
- `time/overtime/components/TravelRequestDrawer.vue` 和 `TravelExpensePanel.vue` 是未挂载到 37 路由的重复旧实现；当前只被单测直接引用。

#### Change

1. Travel expenses：
   - 增加 `formOpen`，列表上方只保留登记入口；
   - 表单移入 FormDialog；
   - `resetClaim()` 后关闭；
   - 保留 `approvedRequests` 为空时的只读提示。
2. Overtime settlement：
   - 增加 `settlementOpen` 和 target record；
   - 将行内表单移入 FormDialog；
   - 保留 `activeRecordId` 或改为 target 对象，确保同一时间只结算一条；
   - 冻结工资期间禁用 PAY 的逻辑不变。
3. Employee file upload：
   - 增加 `uploadOpen`；
   - 上传表单移入 FormDialog；
   - 保留 `el-upload`、进度、成功/失败提示和审计语义。
4. 所有列出的浮层内手写 label 用 `BusinessField` 替换；日期/Picker 不额外包裹 label。
5. 重复 Travel 组件：
   - 不删除，避免影响现有单测；
   - 仅做字段结构迁移，保持 API/行为；
   - 在最终报告标注为“未在 37 路由中挂载的兼容组件，后续可单独清理”。
6. `SettingsFileTab` 员工选择改为真实字段结构；不新增 SearchPanel（它不是列表筛选，是文件入口选择）。

#### Reason

- 这三类写操作属于 V2.6 的简单登记动作，应使用统一浮层。
- 浮层内手写 label 是静态审计升级后的直接失败项，需要清空。

#### Risk

- 上传进度和错误必须在 Dialog body 内，且上传中不可关闭。
- 加班结算只能一条一次，Dialog 打开状态必须绑定明确 record。
- 差旅费用金额仍为整数分，`stableSubmissionKey` 不能重置错误。
- 重复旧组件若改坏会影响单测；若时间允许可单独删除，但本计划选择保留以控制风险。

#### Verification

```bash
cd frontend
pnpm test:unit -- TravelWorkspace.spec.ts OvertimeWorkspaceTabs.spec.ts OvertimeTravelWorkspace.spec.ts
pnpm test:unit -- employeeImportExportActions.spec.ts AccountSecurityPage.spec.ts SettingsWorkspace.spec.ts
pnpm test:unit -- PerformanceWorkspace.spec.ts RecruitmentWorkspace.spec.ts TrainingWorkspaceTabs.spec.ts
pnpm test:unit -- AttendanceWorkspace.spec.ts LeaveWorkspace.spec.ts
```

---

### Step 11: 删除浮层调用方重复 padding

#### Target

- Modify: `frontend/src/modules/people/departments/components/DepartmentFormDrawer.vue:266-285`
- Modify: `frontend/src/modules/time/leave/components/LeaveRequestDrawer.vue:515-530`
- Modify: `frontend/src/modules/time/travel/components/TravelRequestDrawer.vue:345-360`
- Modify: `frontend/src/modules/people/contracts/components/ContractFormDrawer.vue:478-490`
- Modify: `frontend/src/modules/people/positions/components/PositionFormDrawer.vue:345-375`
- Modify: `frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue:430-450`
- Modify: `frontend/src/modules/talent/training/components/TrainingProgramDrawer.vue:140-170`
- Test: `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- Test: 真实浏览器几何断言

#### Interfaces

- `FormDrawer/FormDialog` 保持唯一 body padding owner。
- 业务内层只保留 `gap`、区块 padding、border，不重复 18/22/24/26px 四边页面 padding。

#### Current Behavior

- `FormDrawer` body 已有 24px padding。
- 多个调用方又给 `.department-form`、`.leave-drawer__form`、`.travel-drawer__form` 等加 18/22/26px padding，形成双重留白。
- 部分 CSS 是旧自定义 drawer 的遗留，迁移后可能已无对应模板。

#### Change

1. 对每个迁移后的浮层：
   - 删除最外层表单的 `padding`；
   - 删除 `background`/`border` 若只是外层容器；
   - 保留字段间 `gap`、分区卡片 padding 和帮助文案样式。
2. 对已不存在的旧 panel CSS 类，删除对应未使用规则；只删除与本次浮层直接相关的样式，不清理无关 CSS。
3. 在真实浏览器测量：
   - `.form-drawer__body` 与第一个字段的左右间距约 24px；
   - Dialog 同理；
   - 不存在额外 18/22px 叠加。
4. 不修改 `FormDrawer/FormDialog` 的共享 padding，避免所有页面回归。

#### Reason

- V2.6 ADR-0041 规定浮层统一拥有正文 padding。
- 双重 padding 是截图一显示内容拥挤但右侧留白的原因之一。

#### Risk

- 有些内层 padding 是业务卡片样式，不是外层表单 padding；删除前必须看模板对应关系。
- 窄屏 16px 规则仍由共享组件负责，调用方不能重复设置。

#### Verification

- `sharedUiPrimitives.spec.ts` 检查 Drawer/Dialog 唯一 body padding。
- 浏览器测量 640px 抽屉：
  - `body.scrollWidth === body.clientWidth`
  - 首字段左侧 = 24px（窄屏 = 16px）
  - 无双重 padding。

---

### Step 12: 真实浏览器几何、交互与视觉验证

#### Target

- Add: `frontend/tests/e2e/real/form-search-conformance.spec.ts`
- Test: `frontend/tests/e2e/real/form-search-conformance.spec.ts`
- Evidence: `evidence/v26-form-search/`（Add，截图和测量 JSON）

#### Interfaces

- 使用现有真实栈配置 `playwright.real.config.ts` 的认证 setup。
- 环境变量：
  - `HRMS_DEMO_PASSWORD`
  - `HRMS_FRONTEND_URL`
  - `HRMS_BACKEND_URL`
- 若密码缺失，测试必须明确 `test.skip`，最终报告写 `BLOCKED`，不得写 PASS。

#### Current Behavior

- 没有覆盖表单几何和搜索请求次数的专用 E2E。
- 现有真实 E2E 更关注业务闭环，不检查 640px 抽屉内字段溢出。

#### Change

新增真实栈测试，至少覆盖：

1. `/hr/departments`
   - 打开“新增部门”；
   - 断言 Drawer body 无横向滚动；
   - 断言 `.business-form__grid` 为 1 列；
   - 断言日期控件宽度不超过内容区；
   - 断言 DepartmentPicker 关闭态高度约 36px，且无额外搜索 input。
2. `/attendance`
   - 断言 SearchPanel 三个字段控件同高；
   - 断言员工/部门 Picker 宽度充满内容区；
   - 查询/重置各请求一次（通过 `page.waitForRequest` 计数）。
3. `/benefits`
   - 打开方案/参保/台账浮层；
   - 断言表单字段左 label、控件 100%、无页面横向滚动。
4. `/leave`
   - 打开请假抽屉；
   - 断言日期字段、事由、预览区 span 正确；
   - 640px viewport 下无横向滚动。
5. `/workflow`
   - 修改筛选控件不请求；
   - 点击查询请求一次；
   - 点击重置恢复默认并请求一次。
6. `/system/users`
   - 输入搜索不自动请求；
   - 查询一次；
   - 重置清空 q/status/role 并请求一次。

在 1920×893、1440×900、640×900 下执行；保存截图和测量 JSON 到 `evidence/v26-form-search/`。

#### Reason

- 共享 CSS 和容器查询只有在真实浏览器才能证明有效。
- 用户明确要求可用 Playwright 检查页面。

#### Risk

- 测试依赖 demo 数据；选择器和文本要使用稳定 `data-testid`。
- 640px 抽屉测试需要先关闭移动端侧栏或使用键盘导航。
- 真实后端请求计数可能受初始化请求影响，必须只统计用户动作窗口。

#### Verification

```bash
cd frontend
HRMS_DEMO_PASSWORD='<seeded password>' \
HRMS_FRONTEND_URL=http://127.0.0.1:5180 \
HRMS_BACKEND_URL=http://127.0.0.1:8000 \
pnpm exec playwright test --config=playwright.real.config.ts \
  tests/e2e/real/form-search-conformance.spec.ts \
  tests/e2e/real/movement-workspace.spec.ts \
  tests/e2e/real/recruitment-workspace.spec.ts \
  tests/e2e/real/time-managed-subjects.spec.ts \
  tests/e2e/real/training-workspace.spec.ts
```

预期：
- 几何断言 PASS；
- 搜索请求计数 PASS；
- 目标业务 E2E PASS；
- 无 console error；
- 截图和测量 JSON 存在。

---

### Step 13: 全量目标测试、审计和文档收口

#### Target

- Modify: `docs/superpowers/plans/2026-11-30-v26-form-search-dialog-remediation-implementation-plan.md`（Updated Changed Files Tracking / Execution Log / Verification Result）
- Test: 所有受影响单测
- Test: `scripts/tests/audit_ui_primitives.test.mjs`
- Test: `scripts/audit_ui_primitives.mjs`
- Test: `scripts/audit_user_copy.mjs`
- Evidence: `evidence/v26-form-search/`

#### Current Behavior

- 现有审计 `ok:true` 但漏掉自定义 Picker label。
- 当前计划执行完成后，目标页面应不再有结构违规。

#### Change

1. 运行 UI 审计：
   ```bash
   node --test scripts/tests/audit_ui_primitives.test.mjs
   node scripts/audit_ui_primitives.mjs
   node --test scripts/tests/audit_user_copy.test.mjs
   node scripts/audit_user_copy.mjs
   ```
   预期：
   - 自测全 PASS；
   - `audit_ui_primitives.mjs` 返回 `ok:true, failures:[]`；
   - user copy audit `ok:true`。
2. 运行目标单测（见 Verification Checklist）。
3. 运行：
   ```bash
   cd frontend
   pnpm typecheck
   pnpm lint
   pnpm build
   ```
4. 运行真实 E2E 或记录 `BLOCKED`。
5. 更新 Changed Files Tracking：
   - 每修改一个文件立即补一行；
   - 记录 Add/Modify/Delete；
   - 记录实际原因。
6. 更新 Execution Log：
   - 每个 Step 完成后写 Modified/Changes/Reason/Verification。
7. 如发现影响范围扩大：
   - 暂停；
   - 增加 `## Plan Adjustment`；
   - 说明原计划、新发现、原因、新增范围；
   - 等待确认。

#### Reason

- 保证静态契约、单元行为、构建和真实浏览器证据同时成立。
- 不允许只凭 `ok:true` 或截图目测声称完成。

#### Risk

- 真实 E2E 可能因 demo 密码缺失而 BLOCKED；必须按未执行项报告。
- `pnpm lint` 可能受现有历史 warning 影响；只修本计划引入的问题，不批量修无关文件。
- Build 可能暴露动态 import/类型问题；必须修复本计划相关错误。

#### Verification

完整命令见第 5 节 Verification Checklist。

---

## 4. Changed Files Tracking

> 本节为执行完成后的实际记录（依据 `git diff --name-only fe5a6c0c`），不是计划阶段清单。

### 4.1 Actual changed files

| File | Action | Change |
| --- | --- | --- |
| `frontend/src/modules/payroll/components/PayrollConfigPanel.vue` | Modify | 薪资项目搜索移入 SearchPanel applied |
| `frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue` | Modify | 删除 watcher，query/reset 统一 |
| `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue` | Modify | 到期窗口改字段 + 显式查询，默认 60 天保留 |
| `frontend/src/modules/people/departments/components/DepartmentMembersPanel.vue` | Modify | 调入成员改 FormDialog |
| `frontend/src/modules/people/departments/components/DepartmentTree.vue` | Modify | 树搜索改真实 ElFormItem 结构（本地即时过滤保留） |
| `frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue` | Modify | 业务日期改 SearchPanel，删除 @change load |
| `frontend/src/modules/people/employees/components/EmployeeFileList.vue` | Modify | 上传附件改 FormDialog，保留上传进度与错误 |
| `frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue` | Modify | 类型 tab 只写 draft，查询是唯一请求路径 |
| `frontend/src/modules/people/positions/components/PositionRequirementsPanel.vue` | Modify | 任职资格版本改 FormDrawer |
| `frontend/src/modules/platform/components/ChangePasswordDialog.vue` | Modify | 三个密码字段改 BusinessField，保留字段错误 testid |
| `frontend/src/modules/platform/components/SettingsCalendarTab.vue` | Modify | 年度改为 draft + 查询，上下一年保留显式导航 |
| `frontend/src/modules/platform/components/SettingsFileTab.vue` | Modify | 员工选择改真实字段结构 |
| `frontend/src/modules/platform/components/StatutoryParametersPanel.vue` | Modify | 生效/失效日改 BusinessField |
| `frontend/src/modules/platform/pages/BenefitsPage.vue` | Modify | 参保筛选改 SearchPanel；方案/参保/台账新增改 Drawer/Dialog |
| `frontend/src/modules/platform/pages/NotificationsPage.vue` | Modify | 客户端筛选改 applied 快照 SearchPanel，无 API 变更 |
| `frontend/src/modules/platform/pages/SystemPagesPage.vue` | Modify | 菜单覆盖编辑改 FormDialog + BusinessField |
| `frontend/src/modules/platform/pages/SystemRolesPage.vue` | Modify | 角色 CRUD 改 FormDialog，保留原 testid 与幂等键 |
| `frontend/src/modules/platform/pages/SystemUsersPage.vue` | Modify | 搜索并入 SearchPanel，删除 debounce 与表格内建搜索 |
| `frontend/src/modules/platform/pages/WorkflowCenterPage.vue` | Modify | 状态/类型/日期统一 SearchPanel，chip 改为真实字段，删除隐式请求 |
| `frontend/src/modules/reporting/components/ReportRunner.vue` | Modify | 报表参数改 SearchPanel，补 reset 并携带完整 run payload |
| `frontend/src/modules/reporting/pages/DashboardPage.vue` | Modify | 业务日期改 SearchPanel draft/applied，删除 watch 自动请求 |
| `frontend/src/modules/reporting/pages/NoticesPage.vue` | Modify | 公告筛选改 SearchPanel select，query/reset 各一次 |
| `frontend/src/modules/reporting/pages/ReportsPage.vue` | Modify | execute 接受 payload，先应用再执行，重试一致 |
| `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue` | Modify | 周期开始/结束日期改 BusinessField |
| `frontend/src/modules/talent/recruiting/components/CandidateApplicationsPanel.vue` | Modify | 新增应聘申请改 FormDialog |
| `frontend/src/modules/talent/recruiting/components/CandidateCommunicationsPanel.vue` | Modify | 沟通记录改 FormDialog |
| `frontend/src/modules/talent/recruiting/components/CandidateConversionPanel.vue` | Modify | 录用转入职改 FormDialog；目标组织改 BusinessField |
| `frontend/src/modules/talent/recruiting/components/CandidateEvaluationsPanel.vue` | Modify | 记录评价改 FormDialog |
| `frontend/src/modules/talent/recruiting/components/CandidateInterviewsPanel.vue` | Modify | 安排面试改 FormDialog |
| `frontend/src/modules/talent/recruiting/components/CandidateOffersPanel.vue` | Modify | 创建 Offer 改 FormDialog；接受 Offer 手写 label 改 BusinessField |
| `frontend/src/modules/talent/recruiting/components/CandidateTalentPoolPanel.vue` | Modify | 人才库改 FormDialog；保留至日期改 BusinessField |
| `frontend/src/modules/talent/recruiting/components/RequisitionFormDrawer.vue` | Modify | 组织/岗位/负责人/目标日期改 BusinessField |
| `frontend/src/modules/talent/training/components/TrainingCheckinPanel.vue` | Modify | 已报名员工改 BusinessField |
| `frontend/src/modules/talent/training/components/TrainingEnrollmentPanel.vue` | Modify | 员工/完成日期改 BusinessField |
| `frontend/src/modules/talent/training/components/TrainingSessionsPanel.vue` | Modify | 开始/结束日期与时间改 BusinessField |
| `frontend/src/modules/time/attendance/components/AttendanceClosingPanel.vue` | Modify | 考勤月改 BusinessField（保持内联） |
| `frontend/src/modules/time/attendance/components/AttendanceCorrectionDrawer.vue` | Modify | 考勤日/上下班时间改 BusinessField |
| `frontend/src/modules/time/attendance/components/AttendanceRulePanel.vue` | Modify | 生效日改 BusinessField（保持内联页级动作） |
| `frontend/src/modules/time/attendance/components/AttendanceSchedulePanel.vue` | Modify | 新增排班改 FormDialog |
| `frontend/src/modules/time/attendance/components/AttendanceShiftAdmin.vue` | Modify | 班次新建/编辑改 Drawer，停用原因改 Dialog，手写 label 清除 |
| `frontend/src/modules/time/leave/components/LeavePoliciesPanel.vue` | Modify | 生效/失效日改 BusinessField（保留语义 checkbox label） |
| `frontend/src/modules/time/leave/components/LeaveRequestDrawer.vue` | Modify | 开始/结束日期改 BusinessField；删除重复 body padding |
| `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue` | Modify | 申请员工改 SearchPanel，删除 watch 自动加载 |
| `frontend/src/modules/time/overtime/components/OvertimeSettlementPanel.vue` | Modify | 结算改 FormDialog 并绑定目标记录，PAY 冻结禁用保留 |
| `frontend/src/modules/time/overtime/components/TravelRequestDrawer.vue` | Modify | 出发/返回日期改 BusinessField（兼容组件） |
| `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue` | Modify | 员工筛选改 SearchPanel，删除 watch 自动加载 |
| `frontend/src/modules/time/travel/components/TravelExpensesPanel.vue` | Modify | 费用登记改 FormDialog，关闭后刷新 |
| `frontend/src/modules/time/travel/components/TravelReportPanel.vue` | Modify | 统计筛选改 SearchPanel，查询/reset 各一次 |
| `frontend/src/modules/time/travel/components/TravelRequestDrawer.vue` | Modify | 员工选择改 BusinessField；删除重复 body padding |
| `frontend/src/shared/ui/BusinessField.vue` | Modify | 字段内容区成为控件宽度唯一 owner；日期/Picker/Select 铺满并统一高度 |
| `frontend/src/shared/ui/BusinessForm.vue` | Modify | 表单按自身宽度降单列，保留 viewport 媒体查询兜底 |
| `frontend/src/shared/ui/SearchField.vue` | Modify | 筛选控件铺满、Select 与日期同高 |
| `frontend/src/shared/ui/SearchPanel.vue` | Modify | 面板宽度容器查询；动作按钮与控件同高 |
| `frontend/src/shared/ui/pickers/ContractPicker.vue` | Modify | Picker 根容器铺满字段 |
| `frontend/src/shared/ui/pickers/DepartmentPicker.vue` | Modify | 删除常驻第二个搜索输入，改用 filterNode 内部过滤；根宽 100% |
| `frontend/src/shared/ui/pickers/EmployeePicker.vue` | Modify | Picker 根容器铺满字段 |
| `frontend/src/shared/ui/pickers/PositionPicker.vue` | Modify | Picker 根容器铺满字段 |
| `frontend/src/shared/ui/pickers/SalarySchemePicker.vue` | Modify | Picker 根容器铺满字段 |
| `frontend/tests/e2e/real/form-search-conformance.spec.ts` | Add | 新增真实栈几何/请求次数/EVIDENCE 规范 |
| `frontend/tests/e2e/real/notification-audit.spec.ts` | Modify | 通知筛选 chip 改为 SearchPanel select 的断言 |
| `frontend/tests/unit/BenefitsWorkspace.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/DepartmentWorkspace.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/EmployeeProfileSection.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/MovementWorkspace.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/PositionWorkspace.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/ReportingWorkspace.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/SettingsWorkspace.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/TravelWorkspace.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/attendanceShiftAdmin.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/attendanceWorkspaceTabs.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/contractLedgerFilter.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/leaveWorkspaceTabs.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/objectPickers.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/platformWorkspaces.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/positionRequirementsPanel.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/recruitmentCandidateDetailTabs.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/reportErrorState.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/sharedUiPrimitives.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `frontend/tests/unit/systemPagesPage.spec.ts` | Modify | 断言迁移到「打开浮层后操作」与显式查询契约 |
| `scripts/audit_ui_primitives.mjs` | Modify | 把自定义 Picker 与日期包装控件纳入表单控件审计 |
| `scripts/tests/audit_ui_primitives.test.mjs` | Modify | 新增漏检回归用例（手写 label 包 Picker/日期、BusinessForm 直挂 Picker） |

---

## 5. Verification Checklist

### 5.1 主流程验证

- [ ] `/dashboard`：业务日期查询/reset 各一次；刷新按钮仍刷新已应用快照。
- [ ] `/reports`：报表参数、reset、运行一次；服务端默认 filters 保留。
- [ ] `/workflow`：状态/类型/日期筛选；查询/reset 各一次；视图切换语义不变。
- [ ] `/notices`：公告筛选 query/reset 各一次；阅读状态不丢失。
- [ ] `/notifications`：阅读状态/业务类型客户端筛选；无 API 请求。
- [ ] `/benefits`：参保筛选 query/reset；三个新增浮层打开/提交/关闭/刷新。
- [ ] `/hr/departments`：业务日期 SearchPanel；部门树即时过滤；新增/编辑部门、迁移、编制、成员浮层。
- [ ] `/hr/movements`：类型/状态/员工/日期筛选；类型 tab 与查询统一；URL query 正确。
- [ ] `/hr/contracts`：台账/模板搜索独立；到期窗口显式查询。
- [ ] `/leave`：申请员工筛选、余额/流水、代申请抽屉；空主体读取语义不变。
- [ ] `/overtime`：员工筛选、规则/结算/调休独立；结算浮层。
- [ ] `/travel`：台账筛选、统计筛选、费用登记浮层。
- [ ] `/payroll`：批次、工资条、薪资项目、薪酬方案/档案浮层。
- [ ] `/system/users`：搜索/状态/角色同一 SearchPanel；查询/reset 各一次。
- [ ] `/system/roles`：角色 CRUD Dialog；授权四 Tab 内联保持。
- [ ] `/system/pages`：菜单编辑 Dialog；保存/恢复默认/撤销。
- [ ] `/system/settings`：日历年度显式查询；其他设置表单不回退。
- [ ] `/talent/performance`：周期创建字段结构。
- [ ] `/recruitment/requests`、`/recruitment/candidates/:id`：需求/候选人表单与七个写操作浮层。
- [ ] `/training`：签到/报名/完成/场次日期时间字段。

### 5.2 关联流程验证

- [ ] 分页只读取 applied 筛选，不读取未提交 draft。
- [ ] 点击查询只请求一次；点击重置只请求一次；input 输入/select 变化/日期变化不请求。
- [ ] `0/false` 筛选值不被丢弃；空字符串不进入 query，但 reset 能恢复。
- [ ] Picker 首次展开前不加载；搜索 300ms debounce；旧响应不覆盖新响应。
- [ ] 已选对象不在当前页仍能回显；历史失效值只读；清除后不提交陈旧 ID。
- [ ] 换部门/生效日期时，PositionPicker/ContractPicker 失效选择清理。
- [ ] 员工异动、合同、招聘、培训、福利的写操作仍走原 API 和幂等键。
- [ ] 服务端 422 字段错误显示在对应 `BusinessField`。
- [ ] 提交失败保留输入；成功后关闭浮层并刷新列表。
- [ ] X、Esc、遮罩、取消、footer 按钮走同一关闭路径；loading 阻止关闭。
- [ ] 关闭后焦点回到触发按钮。
- [ ] 多因素/密码/权限隐藏仍然由后端和 `ActionGate/Can` 双重保障。

### 5.3 边界情况验证

- [ ] 1920×893、1440×900、960×900、640×900、360×844。
- [ ] 640px Drawer 内双列降单列；`span=2` 降单列。
- [ ] 长部门名、长员工名、长 label、长 placeholder 不挤压邻列。
- [ ] 日期范围失效日早于生效日时在字段下显示错误。
- [ ] 空选项/403/网络错误/空结果/历史值分别在 Picker 内可见。
- [ ] 表格横向滚动不导致 document 横向滚动。
- [ ] 抽屉 body 是唯一滚动区；页面背景滚动被锁定。
- [ ] Popper/TreeSelect 不被 Drawer 裁切。
- [ ] 表单错误不重复显示在整页顶部和字段下方（保留现有 `fieldErrors` 摘要除外）。
- [ ] `prefers-reduced-motion` 下无布局跳动。
- [ ] 写入主体为空时仍由服务端 422 拒绝，前端不静默替代。
- [ ] 管理工资条空筛选时保持服务端错误，不伪装成 0 行。
- [ ] 公告/通知筛选 reset 后可恢复完整列表。
- [ ] 部门树搜索清空后层级展开状态仍合理。
- [ ] 角色/页面 Dialog 关闭后未保存内容丢弃或保留，行为与现有 dirty 策略一致。

### 5.4 Test

```bash
node --test scripts/tests/audit_ui_primitives.test.mjs
node scripts/audit_ui_primitives.mjs
node --test scripts/tests/audit_user_copy.test.mjs
node scripts/audit_user_copy.mjs
```

预期：
- 所有 node tests PASS；
- `audit_ui_primitives.mjs` 输出 `ok: true` 且 `failures: []`；
- `audit_user_copy.mjs` 输出 `ok: true`。

```bash
cd frontend
pnpm test:unit -- sharedUiPrimitives.spec.ts objectPickers.spec.ts
pnpm test:unit -- BenefitsWorkspace.spec.ts SettingsWorkspace.spec.ts systemRolesPage.spec.ts systemPagesPage.spec.ts
pnpm test:unit -- DepartmentWorkspace.spec.ts PositionWorkspace.spec.ts positionRequirementsPanel.spec.ts
pnpm test:unit -- attendanceShiftAdmin.spec.ts attendanceWorkspaceTabs.spec.ts
pnpm test:unit -- LeaveWorkspace.spec.ts leaveWorkspaceTabs.spec.ts OvertimeWorkspaceTabs.spec.ts TravelWorkspace.spec.ts OvertimeTravelWorkspace.spec.ts
pnpm test:unit -- RecruitmentWorkspace.spec.ts recruitmentCandidateDetailTabs.spec.ts recruitmentApplications.spec.ts
pnpm test:unit -- ReportingWorkspace.spec.ts reportWorkspace.spec.ts reportErrorState.spec.ts WorkflowCenter.spec.ts
pnpm test:unit -- NotificationAuditWorkspace.spec.ts platformWorkspaces.spec.ts systemUsersPage.spec.ts
pnpm test:unit -- PayrollWorkspace.spec.ts PayrollWorkspaceTabs.spec.ts managementPayslips.spec.ts
pnpm test:unit -- employeeImportExportActions.spec.ts AccountSecurityPage.spec.ts PerformanceWorkspace.spec.ts
pnpm test:unit -- dashboardSections.spec.ts EmployeeFilter.spec.ts ContractWorkspace.spec.ts contractLedgerFilter.spec.ts
pnpm test:unit -- MovementWorkspace.spec.ts movementLedgerQuery.spec.ts EmployeeDetailPage.spec.ts employeeProfileRetire.spec.ts PageShell.spec.ts
```

### 5.5 Build

```bash
cd frontend
pnpm build
```

预期：`vue-tsc -b` 和 `vite build` PASS。

### 5.6 Lint

```bash
cd frontend
pnpm lint
```

预期：0 error，0 warning（`--max-warnings=0`）。

### 5.7 Typecheck

```bash
cd frontend
pnpm typecheck
```

预期：PASS，无 Vue/TS 类型错误。

### 5.8 Real Browser / E2E

```bash
cd frontend
HRMS_DEMO_PASSWORD='<seeded password>' \
HRMS_FRONTEND_URL=http://127.0.0.1:5180 \
HRMS_BACKEND_URL=http://127.0.0.1:8000 \
pnpm exec playwright test --config=playwright.real.config.ts \
  tests/e2e/real/form-search-conformance.spec.ts \
  tests/e2e/real/movement-workspace.spec.ts \
  tests/e2e/real/recruitment-workspace.spec.ts \
  tests/e2e/real/time-managed-subjects.spec.ts \
  tests/e2e/real/training-workspace.spec.ts \
  tests/e2e/real/payroll-benefits-management.spec.ts
```

预期：PASS，或缺少口令时明确 `BLOCKED`（不得写 PASS）。

### 5.9 明确不执行

- 后端 `php artisan test`、`pint`、`phpstan`、`capability:audit`、`arch:test`：本计划不改后端；执行时标记 `NOT CHANGED`。
- `pnpm gate:all`：不在本计划范围。
- 全量 37 路由像素黄金基线、所有 Tab 截图矩阵：不在本计划范围。
- 全量 201 Vue 文件的机械重写：不在本计划范围。
- 删除历史迁移、修改 OpenAPI、修改数据库：不在本计划范围。

---

## Execution Log

### Step 1: 共享 UI 审计与布局契约

- Modified: `BusinessField.vue`、`SearchField.vue`、`BusinessForm.vue`、`SearchPanel.vue`、五类 Picker、`scripts/audit_ui_primitives.mjs`、其自测、`sharedUiPrimitives.spec.ts`
- Changes: 字段内容区成为宽度唯一 owner；日期/Picker/Select/InputNumber 铺满；BusinessForm 与 SearchPanel 使用容器查询按自身宽度折叠；审计把自定义 Picker 与日期包装控件视为表单控件。
- Reason: 截图一、二、三的共同根因，先修一次共享层。
- Verification: `node --test scripts/tests/audit_ui_primitives.test.mjs` 14/14 PASS；`sharedUiPrimitives.spec.ts` 27/27 PASS。

### Step 2: DepartmentPicker 紧凑化

- Modified: `pickers/DepartmentPicker.vue`、`objectPickers.spec.ts`
- Changes: 删除常驻 `<el-input aria-label="搜索部门">`，改为 `filterable` + `filter-node-method`（匹配 name/code/fullPath）；根宽 100%。
- Reason: 关闭态必须只占一行。
- Verification: `objectPickers.spec.ts` 22/22 PASS，含新增「关闭态无第二个输入且 filterNode 生效」用例。

### Step 3: 搜索生命周期 A

- Modified: `DashboardPage`、`ReportRunner`、`ReportsPage`、`WorkflowCenterPage`、`NoticesPage`、`NotificationsPage`、`BenefitsPage`
- Changes: 全部改为 draft/applied 双快照；查询/重置各触发一次；删除 watcher 与 chip 直连请求；ReportRunner 改 SearchPanel 并 emit `RunPayload`。
- Verification: `ReportingWorkspace`、`reportErrorState`、`WorkflowCenter`、`NotificationAuditWorkspace`、`platformWorkspaces`、`BenefitsWorkspace` PASS。

### Step 4: 搜索生命周期 B

- Modified: `DepartmentWorkspacePage`、`DepartmentTree`、`MovementWorkspacePage`、`ContractWorkspacePage`、`LeaveWorkspacePage`、`OvertimeWorkspacePage`、`TravelReportPanel`
- Changes: 业务日期/类型 tab/到期窗口/申请员工/统计区间全部显式查询；删除 `watch(selectedEmploymentId)`、`@change="loadWorkspace"`、tab 直连请求。
- Verification: 8 个相关 spec 共 83/83 PASS。

### Step 5: 搜索生命周期 C

- Modified: `PayrollPayslipsPanel`、`PayrollConfigPanel`、`SystemUsersPage`、`SettingsCalendarTab`
- Changes: 删除工资条 watcher 与 250ms debounce；用户关键词并入 SearchPanel；薪资项目搜索改 applied；年度改 draft + 查询，上下一年保留显式导航。
- Verification: `managementPayslips`、`PayrollWorkspace`、`PayrollWorkspaceTabs`、`systemUsersPage`、`SettingsWorkspace` PASS。

### Step 6: 福利浮层化

- Modified: `BenefitsPage.vue`、`BenefitsWorkspace.spec.ts`、`SettingsWorkspace.spec.ts`
- Changes: 方案/参保/台账三个新增表单移入 FormDrawer + FormDrawer + FormDialog，入口按钮仅 `canManage` 显示；手写 label 改 BusinessField；删除 `.benefit-form` flex 规则；成功与失败语义、幂等键、testid 全保留。
- Verification: 15/15 与 9/9 PASS。

### Step 7: 角色与页面菜单浮层化

- Modified: `SystemRolesPage.vue`、`SystemPagesPage.vue` 及其 spec
- Changes: 角色 create/rename/copy/delete 与菜单覆盖编辑改为 FormDialog；表格内 `el-input/el-checkbox/el-input-number` 移除；复杂授权四 Tab 保持内联。
- Verification: `systemRolesPage` 9/9、`systemPagesPage` 5/5 PASS。

### Step 8: 考勤/成员/任职资格浮层化

- Modified: `AttendanceShiftAdmin`、`AttendanceSchedulePanel`、`AttendanceRulePanel`、`AttendanceClosingPanel`、`DepartmentMembersPanel`、`PositionRequirementsPanel`
- Changes: 班次与停用、排班、调入成员、任职资格版本改浮层；Rule/Closing 按计划保留内联只修字段结构。
- Verification: 相关 spec 全部 PASS。

### Step 9: 候选人七个写操作浮层化

- Modified: 7 个 `Candidate*Panel.vue` 及 spec
- Changes: 应聘/面试/评价/Offer 创建/沟通/人才库/转入职全部进入 FormDialog；目标组织与日期改 BusinessField。
- Verification: `RecruitmentWorkspace`、`recruitmentCandidateDetailTabs`、`recruitmentApplications` 26/26 PASS。

### Step 10: 差旅费用、加班结算、附件与手写 label

- Modified: `TravelExpensesPanel`、`OvertimeSettlementPanel`、`EmployeeFileList` 及 12 个手写 label 组件
- Changes: 三类写操作浮层化；浮层内手写 label 全部替换为 BusinessField；`time/overtime` 兼容差旅组件按计划保留并只做结构迁移。
- Verification: 相关 spec 全部 PASS。

### Step 11: 删除调用方重复 padding

- Modified: `LeaveRequestDrawer.vue`、`TravelRequestDrawer.vue`、`sharedUiPrimitives.spec.ts`
- Changes: 删除 `18px 22px 26px` / `18px 22px 24px` 重复 body padding，保留 gap 与卡片 padding；新增「Drawer/Dialog 是唯一 padding owner」契约测试。
- Verification: 契约测试 PASS。

### Step 12: 真实浏览器验证

- Added: `frontend/tests/e2e/real/form-search-conformance.spec.ts`
- Result: **BLOCKED**。本机后端 `/v1/auth/login` 对仓库内可用口令返回 `BAD_CREDENTIALS`，合法 demo 口令不可得；测试已按契约在缺少 `HRMS_DEMO_PASSWORD` 时 `test.skip`，实跑结果为 8 skipped，未产生 `evidence/v26-form-search/`。未执行项按 `BLOCKED` 报告，不记为 PASS。

### Step 13: 收口

- Modified: 本 Plan 文档（Changed Files Tracking / Execution Log / Verification Result）
- Verification: 见第 5 节与下方 Verification Result。

---

## Verification Result

| Gate | Command | Result |
| --- | --- | --- |
| UI 审计自测 | `node --test scripts/tests/audit_ui_primitives.test.mjs` | PASS 14/14 |
| UI 审计 | `node scripts/audit_ui_primitives.mjs` | PASS `ok:true, failures:[], scannedVueFiles:201` |
| Copy 自测 | `node --test scripts/tests/audit_user_copy.test.mjs` | PASS 3/3 |
| Copy 审计 | `node scripts/audit_user_copy.mjs` | PASS `ok:true, failures:[]` |
| 全量单测 | `cd frontend && pnpm exec vitest run tests/unit` | PASS 123 files / 786 tests |
| Typecheck | `cd frontend && pnpm typecheck` | PASS |
| Lint | `cd frontend && pnpm lint`（`--max-warnings=0`） | PASS 0 errors / 0 warnings |
| Build | `cd frontend && VITE_API_MODE=http pnpm build` | PASS |
| 真实栈 E2E | `playwright test --config=playwright.real.config.ts tests/e2e/real/form-search-conformance.spec.ts` | **BLOCKED**（demo 口令不可得，8 skipped） |
| 后端 gate | `php artisan test` / `pint` / `phpstan` / `capability:audit` / `arch:test` | NOT CHANGED（未修改后端） |
| `pnpm gate:all` | — | NOT RUN（本计划不要求） |

---

## Plan Adjustment

### Adjustment 1: 合同到期窗口使用 radio group 而非 el-select

- 原计划: Step 4 要求把到期窗口 chip 改成 `SearchField` + `el-select`。
- 新发现: 该页面在 jsdom 下以 `teleport: true` 桩渲染时，`el-select` 触发 `Maximum recursive updates exceeded in <ElSelect>`；真实浏览器不受影响。
- 为什么需要调整: 严格使用 `el-select` 会让既有 `contractLedgerFilter.spec.ts` 无法通过，属于测试基础设施限制而非产品缺陷。
- 新增修改范围: 仅该字段改用 `el-radio-group`（仍是真实 `SearchField` 字段、仍只在查询/重置时应用），其余页面保持 `el-select`。

### Adjustment 2: Step 12 真实栈 E2E 记为 BLOCKED

- 原计划: 期望真实浏览器几何断言 PASS 并产出 `evidence/v26-form-search/`。
- 新发现: 仓库内无可读的 `DEMO_SEED_PASSWORD`；可用口令登录返回 `BAD_CREDENTIALS`，历史 storageState 已过期。
- 为什么需要调整: 无合法会话时无法测量真实页面，伪造或复用过期会话会违反 evidence 规则。
- 处理: 测试已按契约在缺少口令时 `test.skip`；本轮记为 `BLOCKED`，不产出伪造证据，待提供合法口令后按 5.8 节命令补跑。
