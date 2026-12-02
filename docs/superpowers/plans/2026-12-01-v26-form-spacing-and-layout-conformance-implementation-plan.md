# V2.6 表单与布局间距一致性整改 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复已确认的 V2.6 表单、页面内容和操作按钮间距/宽度问题，并补足针对这些布局所有权的全前端静态与浏览器回归检查。

**Architecture:** 保留 Vue 3、Element Plus 和现有 V2.6 共享 UI 原语；让 `.main-content` 继续拥有页面外边距，`PageShell` 负责页面内容项间距，`BusinessForm` 负责字段布局，`FormDrawer` / `FormDialog` 负责弹层与 footer 间距。只处理已由源码定位的布局根因；运行真实浏览器测量后，若薪酬条目操作区现状已符合间距标准，则不为它添加冗余样式。

**Tech Stack:** Vue 3.5, TypeScript, Element Plus, Vitest, Node.js test runner, Playwright, Vite, pnpm.

## Global Constraints

- 使用 Vue 3、TypeScript、Pinia、Element Plus 和共享 V2.5/V2.6 design tokens；不得加入第二套 UI 库或远端字体。
- 使用 `--v25-space-*` token 表达新增布局间距；不得通过全局重置 `.el-*` 内部样式解决局部布局问题。
- `.main-content` 是唯一外层页面 padding 所有者；搜索使用 `SearchPanel + SearchField`，业务表单使用 `BusinessForm + BusinessField`，浮层使用 `FormDrawer/FormDialog`。
- 只修改本计划列出的范围；如果真实浏览器证据要求改动其他页面/组件，先暂停并写入 Plan Adjustment，等待批准。
- 不改业务 API、数据、筛选/提交状态、请求次数、权限、字段规则或路由；不做无关重构，不迁移所有 37 个路由到新页面组件。
- TDD where practical：先增加针对具体问题的回归测试，验证其能捕捉现状，再实现最小修正并复验。
- V2.6 整改不要求 `pnpm gate:all`；未运行项必须如实标记 `NOT RUN`，真实栈前置条件缺失则标记 `BLOCKED`。

---

## 1. Goal

### 本次修改目标

1. 让 `PageShell` 的正文插槽拥有一致的纵向间距，避免筛选区、空状态和结果区直接相邻。
2. 移除 8 个路由根容器重复添加的外层 padding，遵守 `.main-content` 唯一外边距所有权。
3. 修复劳动合同 Drawer 中 `BusinessForm` 被局部两列网格绕过的问题，使窄 Drawer 内字段回归表单原语的单列/容器宽度布局。
4. 为 `FormDrawer` / `FormDialog` 默认与自定义 footer 建立统一、显式、可复用的按钮间距，同时保留自定义 footer 的左右分布布局。
5. 用实际浏览器尺寸验证工资条查询后的操作区；只有测量证明其按钮间距不足时才为该区域增加显式 gap。
6. 扩展 UI 静态审计及针对性测试，使已确认的页面 padding / PageShell / overlay 布局所有权回归能够被捕获；不把所有旧 CSS 像素值一刀切成失败。

### 不包含内容

- 不更改业务规则、员工/薪酬数据、请求、筛选默认值、API 或权限。
- 不删除任何真实业务日期筛选、状态摘要、错误/空态文案或数据 freshness 信息。
- 不重写 `SearchPanel`、`BusinessForm`、`BusinessField`、DataTable、Picker 的业务契约。
- 不迁移全部 37 路由，也不为所有 SFC 执行像素级重写或建立全量视觉黄金图。
- 不因现有薪酬条目父容器已有 12px `gap` 就预先添加额外间距；该点必须由浏览器测量决定。
- 不改现有无关的未跟踪 V27 计划文件。

### 成功标准

- PageShell 多个直接内容子项间距由 token 化共享规则拥有，单一正文子项仍正常渲染。
- 指定的 8 个路由外层不再自带重复页面 padding，主内容起点由 `.main-content` 决定。
- 合同表单在 640px Drawer 中不再被调用方的固定两列布局挤压；字段顺序、左 label、错误、帮助文本与提交行为不变。
- 默认和自定义 FormDialog/FormDrawer footer 的双按钮都有明确、统一的间隔；整宽或左右分布型自定义 footer 语义保持不变。
- 全部受影响单测和静态审计通过；前端 unit、typecheck、lint、build 实际执行并记录结果。
- 合同 Drawer、薪酬工作区和招聘需求页在真实栈几何验证通过；若合法 demo 凭据不可用，真实栈检查记为 `BLOCKED`，不以 skip 声称通过。

---

## 2. Current Understanding

### 当前实现方式

- `frontend/src/layouts/AppShell.vue` 将路由页面渲染在 `.main-content` 内；`frontend/src/styles/main.css` 中 `.main-content` 已有 `var(--v25-content-padding)` 外边距。
- `frontend/src/shared/ui/PageShell.vue` 外壳是纵向 flex 并有 `var(--v25-space-4)` gap；但正文 `.page-shell__body` 只是普通块级 div，没有布局或 gap。其插槽有多个内容项时，兄弟面板间没有统一间距。
- `RequisitionWorkspacePage.vue` 的 PageShell 正文直接依次渲染 SearchPanel、EmptyState 或 DataTable，属于正文无统一 gap 的可复用实例。
- 8 个路由根组件另设外层 padding，与 `.main-content` 所有权重复：
  - `frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue` — `.payroll-detail`。
  - `frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue` — `.payroll-workspace`。
  - `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue` — `.movement-detail`。
  - `frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue` — `.movement-workspace`。
  - `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue` — `.performance-detail`。
  - `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue` — `.performance-workspace`。
  - `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue` — `.leave-workspace`。
  - `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue` — `.overtime-workspace`。
- `frontend/src/modules/people/contracts/components/ContractFormDrawer.vue` 使用 `BusinessForm :columns="1"`，但字段外另套 `.contract-form__grid`，其 scoped style 固定 `grid-template-columns: repeat(2, ...)`；Drawer md 为 640px，这个局部网格绕过 `BusinessForm` 的容器宽度规则。
- `FormDialog.vue` 和 `FormDrawer.vue` 默认 footer 使用具备 8px gap 的 footer 容器。调用方传入 `#footer` 时，当前共享原语直接渲染 slot；有的调用方自带 gap，有的输出裸按钮，间距依赖 Element Plus 隐式按钮相邻 margin，导致契约不统一。
- `PayrollPayslipsPanel.vue` 在 `SearchPanel` 后渲染 `.payroll-payslips__actions`；其外层 `.payroll-payslips` 已有 12px gap，但操作区无专属布局样式。静态源码不足以判断图二是否实际失效，需浏览器测量。
- `scripts/audit_ui_primitives.mjs` 解析 201 个 Vue SFC 的 template/style，但样式违规规则大多只针对 `GLOBAL_STYLE_PATHS`；当前 `ok: true` 不能证明全部业务模块局部布局均符合 V2.6。
- 相关现有测试：`PageShell.spec.ts`、`sharedUiPrimitives.spec.ts`、`ContractWorkspace.spec.ts`、`PayrollWorkspace.spec.ts`、`RecruitmentWorkspace.spec.ts`；现有真实栈几何测试在 `frontend/tests/e2e/real/form-search-conformance.spec.ts`。

### 数据流 / 调用链

本工作包只改变 DOM/CSS 布局，不改变数据路径：

- `AppShell → .main-content → route component → PageShell → page body slot → SearchPanel / EmptyState / DataTable`。
- `ContractWorkspacePage → ContractFormDrawer → FormDrawer → BusinessForm → BusinessField → 原合同 API 提交逻辑`。
- `FormDialog/FormDrawer → footer slot 或默认 footer → Element Plus overlay footer`。
- `PayrollWorkspacePage → PayrollPayslipsPanel → SearchPanel → .payroll-payslips__actions → 原打开批次/导出行为`。
- `RecruitmentWorkspacePage → PageShell body → SearchPanel → EmptyState/DataTable`。

### 已确认影响范围

- 共享页面布局：`PageShell.vue` 与 `PageShell.spec.ts` / `sharedUiPrimitives.spec.ts`。
- 根页面外边距：以上 8 个页面组件及其样式回归断言。
- 表单列布局：劳动合同表单 Drawer 及 `ContractWorkspace.spec.ts`。
- 浮层 footer 间距：`FormDialog.vue`、`FormDrawer.vue` 和共享 UI footer 单测；源码中共有 86 个 `#footer` 命中，但其中不全是浮层 slot。实施时须先区分实际 FormDialog/FormDrawer 消费者，再验证代表性裸按钮、自定义整宽 footer 和左右对齐 footer。
- 薪酬条目操作区：`PayrollPayslipsPanel.vue` 及 `PayrollWorkspace.spec.ts`，是否修改其容器取决于实测。
- 静态治理：`scripts/audit_ui_primitives.mjs` 与 `scripts/tests/audit_ui_primitives.test.mjs`。
- 直接/关联页面验证：劳动合同 `/hr/contracts`、薪酬 `/payroll?tab=payslips`、招聘需求 `/recruitment/requests`；AppShell 保持 `.main-content` 外边距不变。

### 文件职责

- `PageShell.vue`：页面标题、页面状态、统一内容插槽间距。
- 8 个路由页：移除各自根层重复外边距，保留局部内容布局。
- `ContractFormDrawer.vue`：按既有 BusinessForm/BusinessField 契约排列字段，不另建两列布局。
- `FormDrawer.vue` / `FormDialog.vue`：统一默认及自定义 footer slot 外层按钮间距。
- `PayrollPayslipsPanel.vue`：只在真实几何证明必要时给操作按钮组设置显式间距。
- UI audit 脚本与测试：捕捉本计划提及的布局所有权回归，不执行无关 CSS 清理。

---

## 3. Implementation Steps

### Step 1: 扩展 V2.6 布局静态审计

**Files:**
- Modify: `scripts/audit_ui_primitives.mjs`
- Test: `scripts/tests/audit_ui_primitives.test.mjs`
- Test: `frontend/tests/unit/sharedUiPrimitives.spec.ts`

**Interfaces:**
- 保持 `auditStyles({ files })` 输入和 `{ ok, failures }` 输出不变。
- 不增加生产依赖；沿用现有 SFC template AST、style block 扫描与 `node:test` fixture。

- [ ] **Step 1: 写 audit 负例测试**

在 `scripts/tests/audit_ui_primitives.test.mjs` 增加 targeted layout audit fixtures，分别证明：

1. 已知路由根 class（如 `.payroll-workspace`）出现 `padding: 24px` 时会被报告为页面重复外边距。
2. `.page-shell__body` 缺失纵向布局 gap 时会被报告为共享正文间距缺失。
3. 普通内部卡片 `.panel` 的 padding 不会误报为页面根层 padding。
4. 业务表单页在 `BusinessForm columns=1` 下以自身网格再设双列的已登记模式可被候选扫描检出，但 audit 不将合法的内嵌数据表/说明卡片误报。

在 `sharedUiPrimitives.spec.ts` 建立/扩展明确的 V2.6 共享契约断言，覆盖 PageShell 正文 gap 与 footer 样式所有权，而不是扫描页面所有 CSS 数字值。

- [ ] **Step 2: 运行静态测试确认新规则暴露当前代码**

Run: `node --test scripts/tests/audit_ui_primitives.test.mjs`

Expected: 新增负例针对当前未被检查的页面布局规则失败；已有 14 条审计测试继续通过。

- [ ] **Step 3: 实现最小、范围明确的审计规则**

- 沿用 `auditRepository()` 已收集的所有 Vue SFC，不再把硬编码色值/所有 px gap 全仓直接视为错误。
- 对本计划列出的 8 个已核实根页面 selector 建立明确规则，禁止根层再次拥有页面级 padding；合法 `.panel`/表单区块内部 padding 不受影响。
- 在静态测试中固定 PageShell 正文 gap 所有权和 overlay footer 间距约束。
- 保持其他 V2.6 原有的 raw control、overlay、手写 label、`.page` legacy layout 与颜色规则。

- [ ] **Step 4: 复跑静态审计测试与全仓扫描**

Run: `node --test scripts/tests/audit_ui_primitives.test.mjs && node scripts/audit_ui_primitives.mjs`

Expected: fixture tests PASS；扫描 201 个 Vue SFC，当前仓库 `ok: true` 且无 failures。

**Reason:** 用户要求全前端样式检查，而当前样式审计虽遍历 SFC，却没有对大多数业务模块的布局间距规则执行校验；窄范围规则能增加证据而不制造无关 CSS 清理。

**Risk:** 页面根 selector 例外定义过宽会误伤内部容器；测试必须包含合法内部 padding 负例。审计不得把原 V2.6 未批准的全项目像素迁移变成硬门禁。

**Verification:** 两组 Node/Vitest 静态契约测试通过；扫描结果明确输出 `ok: true`、201 个 Vue SFC，无当前基线 failure。

### Step 2: 统一 PageShell 正文兄弟项间距

**Files:**
- Modify: `frontend/src/shared/ui/PageShell.vue`
- Test: `frontend/tests/unit/PageShell.spec.ts`
- Test: `frontend/tests/unit/sharedUiPrimitives.spec.ts`

**Interfaces:**
- PageShell props、slots、事件与 DOM 语义不变；默认 slot 仍位于 `.page-shell__body`。
- 正文间距使用 `--v25-space-4`，与 PageShell 外层现有 token gap 一致。

- [ ] **Step 1: 写失败测试**

在 `frontend/tests/unit/PageShell.spec.ts` 增加测试，挂载包含 SearchPanel 语义块和 EmptyState 语义块的两个正文兄弟项，断言二者仍在 `.page-shell__body` 且正文布局样式使用 token gap。样式源断言放在 `sharedUiPrimitives.spec.ts`：

```ts
it('gives PageShell body a tokenized vertical gap between direct content blocks', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/shared/ui/PageShell.vue'), 'utf8')
  expect(source).toMatch(/\.page-shell__body\s*\{[^}]*display:\s*flex/s)
  expect(source).toMatch(/\.page-shell__body\s*\{[^}]*flex-direction:\s*column/s)
  expect(source).toMatch(/\.page-shell__body\s*\{[^}]*gap:\s*var\(--v25-space-4\)/s)
})
```

- [ ] **Step 2: 运行单测确认失败**

Run: `cd frontend && pnpm exec vitest run tests/unit/PageShell.spec.ts tests/unit/sharedUiPrimitives.spec.ts`

Expected: 新增 gap 契约测试因 `.page-shell__body` 尚无对应 style 而失败；已有测试不应引入新失败。

- [ ] **Step 3: 给正文容器加共享纵向布局**

```css
.page-shell__body {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-4);
  min-width: 0;
}
```

若源码中现存 body 规则不同，合并到该 selector，保持其现有尺寸约束；不在任何调用页增加 margin。

- [ ] **Step 4: 复跑 PageShell 与共享 UI 测试**

Run: `cd frontend && pnpm exec vitest run tests/unit/PageShell.spec.ts tests/unit/sharedUiPrimitives.spec.ts`

Expected: 两个测试文件 PASS；PageShell 标题、actions、正文、partial/empty/error 状态保持原有行为。

**Reason:** 页面正文的多个直接子项缺少间距所有者，招聘搜索条件与空状态/表格等元素因此贴合；共享层修复能够统一全部 PageShell 调用页。

**Risk:** PageShell 有 18 个调用方，直接子项间距可能与局部显式 margin 叠加。只修正文容器 gap；在 Step 6 对合同、招聘、薪酬等代表页面及 PageShell 其他消费者检查重复留白。

**Verification:** PageShell 与共享 UI 单测通过；真实浏览器确认招聘搜索面板至空状态/结果区有 16px token 间距，document 无水平溢出。

### Step 3: 清除路由根容器重复 padding

**Files:**
- Modify: `frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue`
- Modify: `frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue`
- Modify: `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue`
- Modify: `frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue`
- Modify: `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue`
- Modify: `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue`
- Modify: `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue`
- Modify: `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue`
- Test: `scripts/tests/audit_ui_primitives.test.mjs`

**Interfaces:**
- 路由、根 class、页面内容、业务状态与模块 API 不变。
- `.main-content` 保持唯一页面外层 padding；路由根已有 gap 保留。

- [ ] **Step 1: 将 8 个实际根 selector 加入审计回归清单**

通过 `auditStyles()` fixture 分别注入 `.payroll-workspace { padding: 24px; }` 并验证 failure；再注入 `.panel { padding: 16px; }` 并验证通过。将同样的精确 root selector 列表用于仓库审计，不扩大到内部 section/card。

- [ ] **Step 2: 运行目标测试确认重复 padding 被识别**

Run: `node --test scripts/tests/audit_ui_primitives.test.mjs`

Expected: root padding fixture 被拒绝，内部 panel padding fixture 被接受。

- [ ] **Step 3: 移除 8 个根规则的 padding declaration**

逐个编辑上述文件的最外层页面 selector，仅删 `padding: 20px/24px` 或 token padding 声明；保留 `display`、`flex-direction`、`gap`、颜色以及 panel/fieldset 等内层 padding。

- [ ] **Step 4: 运行静态审计并核对差异**

Run: `node --test scripts/tests/audit_ui_primitives.test.mjs && node scripts/audit_ui_primitives.mjs && git diff --check`

Expected: 根 selector padding 回归测试通过，全仓审计 `ok: true`，diff 无空白错误；`AppShell.vue` 与 `main.css` 无改动。

**Reason:** 这些路由根容器已在唯一外层 padding 的 `.main-content` 内，再次 padding 导致各页面内容边线内缩不一；删除重复层可恢复公共基线。

**Risk:** 删除 padding 会改变这些页面内容宽度和根节点子项位置。保留根 gap 与卡片自身 padding；由真实测量验证主内容起点，不改变内部业务布局。

**Verification:** 静态审计拒绝新增根 padding，允许内部卡片 padding；桌面与 640px 检查所选页面无水平溢出。

### Step 4: 让合同 Drawer 字段布局服从 BusinessForm

**Files:**
- Modify: `frontend/src/modules/people/contracts/components/ContractFormDrawer.vue`
- Test: `frontend/tests/unit/ContractWorkspace.spec.ts`
- Test: `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- Browser test: `frontend/tests/e2e/real/form-search-conformance.spec.ts`

**Interfaces:**
- `ContractFormDrawer` props、合同字段顺序、`BusinessField` 的 label/prop/error/help、业务日期和值类型均保持不变。
- 继续复用 `BusinessForm :columns="1"` 的默认左 label 与容器宽度行为。

- [ ] **Step 1: 添加字段布局回归测试**

在 `sharedUiPrimitives.spec.ts` 断言表单没有 `.contract-form__grid` 两列重写；现有 `ContractWorkspace.spec.ts` 保持合同字段和提交行为断言。共享样式测试只禁止合同表单字段网格，不禁止续签摘要 `<dl>` 的合法两列展示：

```ts
it('does not override the contract BusinessForm with a second fixed field grid', () => {
  const source = readFileSync(
    resolve(process.cwd(), 'src/modules/people/contracts/components/ContractFormDrawer.vue'),
    'utf8',
  )
  expect(source).not.toContain('contract-form__grid')
  expect(source).toMatch(/\.contract-form__comparison dl\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s)
  expect(source).not.toMatch(/<BusinessField\b(?:(?!<BusinessField\b)[\s\S])*?:span="2"/g)
})
```

- [ ] **Step 2: 运行合同目标测试确认现状被捕捉**

Run: `cd frontend && pnpm exec vitest run tests/unit/ContractWorkspace.spec.ts tests/unit/sharedUiPrimitives.spec.ts`

Expected: 新增“无二次两列网格”测试因当前 `.contract-form__grid` 而失败；其他合同行为测试保持通过。

- [ ] **Step 3: 移除局部网格 wrapper 与专属两列 CSS**

将 `.contract-form__grid` 中的所有 `BusinessField` 依原顺序直接放回 `BusinessForm` 默认插槽；删除 `contract-form__grid` wrapper 和对应双列 CSS；删除这三个字段上不适用于单列表单的 `:span="2"`；保留 `.contract-form__comparison dl` 的合法双列摘要网格。把 `.contract-form__grid :deep(.el-form-item) { margin-bottom: 0; }` 改为 `.contract-form :deep(.el-form-item) { margin-bottom: 0; }`，不新增另一层 grid。

- [ ] **Step 4: 复跑合同 Drawer 测试**

Run: `cd frontend && pnpm exec vitest run tests/unit/ContractWorkspace.spec.ts tests/unit/sharedUiPrimitives.spec.ts`

Expected: 两个文件 PASS；合同员工选择、日期、字段错误、提交/取消与现有请求断言不变。

**Reason:** 本地固定两列绕过 `BusinessForm` 的容器响应式布局，宽视口中的 640px Drawer 仍可能横向压缩字段。

**Risk:** 从两列改回单列会增加合同表单纵向长度；这是该 Drawer 的 `columns=1` 已声明意图。需验证滚动区、footer 可见性和狭屏无横向滚动。

**Verification:** 640px Drawer 下 BusinessForm 只显示一列、左 label 与控件无挤压；合同表单字段和保存逻辑维持。

### Step 5: 统一 FormDialog / FormDrawer 自定义 footer 间距

**Files:**
- Modify: `frontend/src/shared/ui/FormDialog.vue`
- Modify: `frontend/src/shared/ui/FormDrawer.vue`
- Test: `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- Related consumers to inspect: all 86 custom `#footer` blocks in `frontend/src/modules/**`

**Interfaces:**
- 保持 `FormDialog` / `FormDrawer` props、events、scoped footer slot props（`confirm`、`cancel`、`loading`）不变。
- footer 仍由 Element Plus 原生 footer 区域承载，继续保留同一个关闭路径与 loading 禁止关闭行为。
- 仅包装共享浮层 footer slot 内直接输出的节点；如果调用方本身需要整宽/左右对齐，应通过已有 wrapper 自己占满宽度，不在 slot 中平铺多个需要独立布局的根元素。

- [ ] **Step 1: 添加自定义 footer 间距测试**

分别挂载 `FormDialog` 与 `FormDrawer`，向 `#footer` 提供两个直接按钮，断言按钮处于共享 footer content wrapper 中；在 `sharedUiPrimitives.spec.ts` 源样式断言该 wrapper 用 `display:flex`、`justify-content:flex-end`、`gap:var(--v25-space-2)`，没有单独改 Element Plus 全局按钮 margin。

- [ ] **Step 2: 运行目标测试确认失败**

Run: `cd frontend && pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts`

Expected: 自定义 footer wrapper contract 测试失败；默认 footer lifecycle / loading / close request 测试继续通过。

- [ ] **Step 3: 给自定义 footer slot 增加共享布局容器**

在 Dialog 与 Drawer 的 `#footer` slot 中增加自身 scoped class 的 wrapper，直接按钮默认右对齐并使用 `var(--v25-space-2)` gap；默认 footer 仍保持原始 footer 样式/内边距。确认包含 `width:100%` 的左右分布型自定义 footer（如 PayslipDrawer 的实发合计+关闭按钮）仍可占满 footer 并自行左右对齐；已有 caller wrapper 的局部 gap 不再重复套在直接按钮层，或在调用方 wrapper 不含按钮 siblings 时保持其原有样式。

- [ ] **Step 4: 检查代表性 custom footer 调用方**

静态核验并在单测中覆盖三种形式：裸按钮 siblings、具备自有 class/gap 的按钮组、整宽 `footer` 且 `justify-content:space-between` 的摘要+单按钮 footer。检查通用 wrapping 不改变顺序、事件和可访问名称。

- [ ] **Step 5: 复跑共享 UI 测试**

Run: `cd frontend && pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts`

Expected: 自定义/default footer 样式与事件测试 PASS；无双重 padding、按钮重叠或默认 slot 丢失。

**Reason:** 自定义 footer slot 当前跳过共享 gap owner，导致各业务页面按钮间距不一致且依赖 Element Plus 隐式规则。

**Risk:** 86 个调用方中存在整宽摘要 footer、单按钮 footer、loading footer 和复杂确认 footer。wrapper 必须不侵入 footer 子项的宽度、flex 对齐、footer-height 和动作回调；若单测/浏览器发现 wrapper 影响业务布局，先按影响范围增加 Plan Adjustment，不私自扩改 86 个调用方。

**Verification:** 默认和自定义 footer 均有 token gap；Payroll、合同、员工、权限、绩效、招聘、培训、假勤代表性自定义 footer 的内容顺序与左右对齐不变。

### Step 6: 量测工资条操作区并完成目标页浏览器验证

**Files:**
- Conditional Modify: `frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue`（只有 browser measurement 证明本身间距不足才改）
- Modify: `frontend/tests/e2e/real/form-search-conformance.spec.ts`
- Test: `frontend/tests/unit/PayrollWorkspace.spec.ts`
- Test: `frontend/tests/unit/RecruitmentWorkspace.spec.ts`
- Test: `frontend/tests/unit/ContractWorkspace.spec.ts`

**Interfaces:**
- 不更改三个页面 route、API query、请求次数、业务按钮事件或权限。
- 复用现有真实栈 conformance spec、evidence 目录与已有测试账号环境变量。

- [ ] **Step 1: 为三张目标页增加几何断言**

在 `form-search-conformance.spec.ts` 增加三条目标场景：

1. 合同 Drawer：`/hr/contracts`，打开 `contract-create`，断言 `.form-drawer__body` 首字段边距由共享 24px padding 提供、表单列数为 1、页面无横向溢出。
2. 薪酬工资条：`/payroll?tab=payslips`，断言 SearchPanel 与 `.payroll-payslips__actions` 之间的垂直间距符合父级 token gap，两个按钮之间的间距非负且符合 Element Plus / 显式 footer/action gap 规范；保存 geometry JSON。
3. 招聘需求：`/recruitment/requests`，断言 SearchPanel 到 EmptyState 或 DataTable 间距为 `--v25-space-4`，并检查 `.main-content` 左边距只包含 24px shell padding，无 document 水平溢出。

每个测量用 `getBoundingClientRect()` 和 `getComputedStyle()`，不以 class 名存在代替 computed geometry。

- [ ] **Step 2: 运行真实栈测试确认可用条件**

Run: `cd frontend && pnpm exec playwright test --config=playwright.real.config.ts tests/e2e/real/form-search-conformance.spec.ts`

Expected: 有合法 `HRMS_DEMO_PASSWORD` 或 `DEMO_SEED_PASSWORD` 且真实服务可用时，目标浏览器用例真实运行并生成当前 SHA 的 `evidence/v26-form-search/`；若口令/真实栈不可用，测试为 `BLOCKED`，不得记为 PASS。

- [ ] **Step 3: 按测量结果条件性修复薪酬按钮组**

- 若现有 `.payroll-payslips` 父级 12px gap 和 Element Plus sibling margin 已满足目标，保持 `PayrollPayslipsPanel.vue` 不变，并记录 evidence。
- 若按钮组内部 sibling spacing 实际为 0 或布局发生挤压，给 `.payroll-payslips__actions` 设置 flex、`gap: var(--v25-space-2)`、`flex-wrap: wrap`，不改父级 12px 间距。

- [ ] **Step 4: 复跑三个业务页面回归**

Run: `cd frontend && pnpm exec vitest run tests/unit/ContractWorkspace.spec.ts tests/unit/PayrollWorkspace.spec.ts tests/unit/RecruitmentWorkspace.spec.ts`

Expected: 合同查询/创建/列表、工资查询/打开批次/导出、招聘需求查询/空状态/表单测试 PASS；只变布局，不改变 API 参数和请求调用次数。

**Reason:** 结合截图目标对实际 computed layout 做证据验证；Payroll action strip 静态上无局部 style，但有父容器 gap，不能在没有证据时制造多余间距。

**Risk:** 真实栈 Playwright 需要有效 demo credentials、running backend 和正确服务状态；缺少前置条件需报告 BLOCKED。合同 Drawer 测量需要可用合同权限与创建入口；招聘空/表格状态依赖环境数据，因此断言需兼容 EmptyState 与 DataTable 两种已批准结果。

**Verification:** 三个目标页面在 1920×893、1440×900 与 640px 视口均检查关键盒尺寸、主内容边线和水平溢出；页面业务测试维持通过。

### Step 7: 集成验证并更新执行记录

**Files:**
- Test: 本计划第 5 节列出的单测、静态审计、frontend gates、真实浏览器测试。
- Modify: 本计划文件（Changed Files Tracking、Execution Log、Verification Result），仅在获批 Coding 后。

- [ ] **Step 1: 运行受影响单测组**

Run: `cd frontend && pnpm exec vitest run tests/unit/PageShell.spec.ts tests/unit/sharedUiPrimitives.spec.ts tests/unit/ContractWorkspace.spec.ts tests/unit/PayrollWorkspace.spec.ts tests/unit/RecruitmentWorkspace.spec.ts`

Expected: 所有指定测试文件通过。

- [ ] **Step 2: 运行 V2.6 UI 静态审计**

Run: `node --test scripts/tests/audit_ui_primitives.test.mjs && node scripts/audit_ui_primitives.mjs`

Expected: Node fixture tests 全通过；201 个 Vue SFC 审计 `ok:true`。

- [ ] **Step 3: 运行前端全量验证**

Run from repository root:

```bash
cd frontend
pnpm test:unit
pnpm typecheck
pnpm lint
VITE_API_MODE=http pnpm build
```

Expected: 每条命令退出码为 0；如 build 有已知 chunk warning，记录 warning，不将其误报为错误。

- [ ] **Step 4: 运行针对性真实浏览器验证并回填状态**

Run: `cd frontend && pnpm exec playwright test --config=playwright.real.config.ts tests/e2e/real/form-search-conformance.spec.ts`

Expected: 有有效环境则所有本次新增浏览器断言通过；否则将 E2E 记录为 BLOCKED 并说明缺失的凭据/服务。`pnpm gate:all` 与 37 路由全量截图矩阵不属于本计划必跑项。

- [ ] **Step 5: 复核 diff 与 Changed Files Tracking**

Run: `git diff --check && git status --short && git diff --name-only`

Expected: 变更仅限本计划清单内文件、执行记录和本计划文件；发现额外文件或影响范围扩大时暂停并写 Plan Adjustment。

**Reason:** 将公共布局改动、调用方和审计规则作为一个可复核闭环，避免仅凭源码修改声称达成视觉验收。

**Risk:** 单测无法证明真实盒模型；真实栈被 BLOCKED 时只能完成静态和组件验证，最终报告必须明确保留该风险。

**Verification:** 按上列命令记录实际结果、计数和 BLOCKED/NOT RUN 状态；不提交、不推送、不部署，除非用户另行指示。

---

## 4. Changed Files Tracking

> 最终记录，按隔离 worktree 中的实际 `git status` / diff 核对。未修改的计划候选文件不列入本表。

| File | Action | Change |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-12-01-v26-form-spacing-and-layout-conformance-implementation-plan.md` | Add | 正式执行计划；记录 Step 4 已批准的 span/续签摘要调整、实际文件清单、执行记录和验证结果 |
| `scripts/audit_ui_primitives.mjs` | Modify | 增加 PageShell 纵向 gap、8 个指定路由根 padding（含分组/媒体查询/逻辑 padding）、合同固定网格的有界布局审计 |
| `scripts/tests/audit_ui_primitives.test.mjs` | Modify | 增加横向 gap、重复根 padding bypass、合法 panel padding、合同固定网格的正负例 |
| `frontend/src/shared/ui/PageShell.vue` | Modify | 正文 slot 改用纵向 flex 与 16px token gap |
| `frontend/tests/unit/PageShell.spec.ts` | Modify | 覆盖多个正文 block 保持在共享 body slot 中 |
| `frontend/tests/unit/sharedUiPrimitives.spec.ts` | Modify | 覆盖 PageShell gap、合同表单网格、FormDrawer/FormDialog 自定义 footer 间距契约 |
| `frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue` | Modify | 移除 `.payroll-detail` 根 padding，保留 gap |
| `frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue` | Modify | 移除 `.payroll-workspace` 根 padding，保留 gap |
| `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue` | Modify | 移除 `.movement-detail` 根 padding，保留 gap |
| `frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue` | Modify | 移除 `.movement-workspace` 根 padding，保留 gap |
| `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue` | Modify | 移除 `.performance-detail` 根 padding，保留 gap |
| `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue` | Modify | 移除 `.performance-workspace` 根 padding，保留 gap |
| `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue` | Modify | 移除 `.leave-workspace` 根 padding，保留 gap |
| `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue` | Modify | 移除 `.overtime-workspace` 根 padding，保留 gap |
| `frontend/src/modules/people/contracts/components/ContractFormDrawer.vue` | Modify | 移除双列字段 wrapper/CSS 和三个单列无效 `:span="2"`；保留续签摘要双列布局 |
| `frontend/src/shared/ui/FormDialog.vue` | Modify | 自定义/默认 footer 共用 token gap wrapper；仅清除直接 Element Plus sibling button margin |
| `frontend/src/shared/ui/FormDrawer.vue` | Modify | 自定义/默认 footer 共用 token gap wrapper；仅清除直接 Element Plus sibling button margin |
| `frontend/tests/e2e/real/form-search-conformance.spec.ts` | Modify | 增加合同 Drawer、工资条操作区和招聘页的 1920×893、1440×900、640px 几何断言 |

---

## 5. Verification Checklist

### 主流程

- [ ] PageShell 页面标题、操作区、正文插槽正常；多内容块之间有 token gap。
- [ ] 合同创建 Drawer 保持字段顺序、左 label、员工 picker、业务日期、保存/取消行为。
- [ ] 招聘需求页面筛选、空态/真实表格、详情/创建入口工作正常。
- [ ] 薪酬工作区工资条筛选、打开批次、导出入口无布局遮挡且行为不变。

### 关联流程

- [ ] 抽查 PageShell 的员工、合同、通知、候选人、培训、出差调用页，确认内容区 gap 不产生双重留白。
- [ ] Dialog 与 Drawer 自定义 footer 中的原有按钮顺序、`cancel/confirm/loading` 回调和权限显示不变。
- [ ] 工资批次/异动/绩效/请假/加班路由的外层基线以 `.main-content` 为准；内部 panel padding 保留。
- [ ] 搜索状态、API query、分页、权限和服务端错误处理不改变。

### 边界情况

- [ ] 640px 合同 Drawer 中字段单列，长 label/help/error 不造成水平溢出。
- [ ] 自定义 footer 覆盖裸按钮、按钮组、整宽左右分布摘要 footer、单按钮和空 footer。
- [ ] PageShell 只有一个正文子项时无异常；正文多子项时统一 gap。
- [ ] 招聘空结果与有结果两种状态均可见，切换不叠加空白 margin。
- [ ] 1920×893、1440×900、640px 下 document 无水平溢出。

### Test

```bash
cd frontend
pnpm exec vitest run tests/unit/PageShell.spec.ts tests/unit/sharedUiPrimitives.spec.ts tests/unit/ContractWorkspace.spec.ts tests/unit/PayrollWorkspace.spec.ts tests/unit/RecruitmentWorkspace.spec.ts
pnpm test:unit
```

### UI audit

```bash
node --test scripts/tests/audit_ui_primitives.test.mjs
node scripts/audit_ui_primitives.mjs
```

### Build / Lint / Typecheck

```bash
cd frontend
pnpm typecheck
pnpm lint
VITE_API_MODE=http pnpm build
```

### Real browser

```bash
cd frontend
pnpm exec playwright test --config=playwright.real.config.ts tests/e2e/real/form-search-conformance.spec.ts
```

- 有有效凭据和真实服务时记录真实通过结果与 evidence；缺少凭据/服务时记为 `BLOCKED`，不能把 skip 当作 PASS。
- 本计划不要求 `pnpm gate:all`、后端 gates 或全量 37 路由视觉黄金矩阵。

---

## Execution Log

### Step 1 Completed — 扩展 V2.6 布局静态审计

- **Modified:** `scripts/audit_ui_primitives.mjs`, `scripts/tests/audit_ui_primitives.test.mjs`。
- **Changes:** 新增针对 8 个已确认页面根 selector、PageShell body 纵向 token gap 和合同双列字段网格的精确样式检查；CSS 检查遍历指定 selector 所有规则（含媒体查询、分组 selector 和逻辑 padding），并要求 PageShell 正文保持 `display:flex; flex-direction:column` 与 token 化纵向 gap。
- **Reason:** 现有审计解析全部 SFC，但只对共享/白名单样式执行布局规则，无法发现这些业务模块布局回归。
- **Verification:** 初始 3 条负例先失败；审查又识别横向 gap、逻辑 padding、媒体查询/分组 selector 绕过及无分号声明漏判，针对性负例先失败后修复。最终静态审计测试 PASS 22/22（追加 PageShell 横排 flex 负例）；全仓扫描 `ok:true`, `failures:[]`, `scannedVueFiles:201`。

### Step 2 Completed — 统一 PageShell 正文兄弟项间距

- **Modified:** `frontend/src/shared/ui/PageShell.vue`, `frontend/tests/unit/PageShell.spec.ts`, `frontend/tests/unit/sharedUiPrimitives.spec.ts`。
- **Changes:** `.page-shell__body` 增加纵向 flex、`gap: var(--v25-space-4)` 和 `min-width: 0`；PageShell 测试覆盖多个正文 block，共享 UI 测试锁定 token gap。
- **Reason:** PageShell 原正文块没有统一布局，招聘搜索和后续空态/结果区没有共享的间距 owner。
- **Verification:** 新共享 gap 测试在实现前失败；实现后 PageShell/shared UI 两文件测试 PASS 32/32。

### Step 3 Completed — 清除 8 个路由根容器重复 padding

- **Modified:** PayrollRunDetailPage、PayrollWorkspacePage、MovementDetailPage、MovementWorkspacePage、PerformanceCycleDetailPage、PerformanceWorkspacePage、LeaveWorkspacePage、OvertimeWorkspacePage（路径见 Changed Files Tracking）。
- **Changes:** 仅移除各自页面根 selector 的 20px/24px 外层 padding，保留 gap、颜色和内部面板 padding。
- **Reason:** `.main-content` 已独占页面外边距；页面根重复 padding 使主内容基线出现二次内缩。
- **Verification:** 静态审计不再报告 8 个根 selector；`git diff --check` 通过；内部 panel padding 正例仍通过。

### Step 4 Completed — 合同 Drawer 字段服从 BusinessForm 单列契约

- **Modified:** `frontend/src/modules/people/contracts/components/ContractFormDrawer.vue`, `frontend/tests/unit/sharedUiPrimitives.spec.ts`。
- **Changes:** 将字段从固定双列 wrapper 还原到 BusinessForm 默认插槽；删除三个不适用于单列表单的 `:span="2"`；将字段项 margin-bottom 规则绑定到合同表单；保留续签摘要 `dl` 的合法两列网格。
- **Reason:** 单列 BusinessForm 被局部固定双列网格覆盖，窄 Drawer 里字段会被压缩；原始测试草案也可能误禁合法摘要网格。
- **Verification:** 先运行共享 UI 回归确认其因 `contract-form__grid` 失败；修改后 `ContractWorkspace.spec.ts` + `sharedUiPrimitives.spec.ts` PASS 41/41。独立样式契约实际位于 `sharedUiPrimitives.spec.ts`，合同业务字段/提交断言仍由 `ContractWorkspace.spec.ts` 覆盖。该调整已于 2026-12-01 经用户确认并记录在 Plan Adjustment。

### Step 5 Completed — 统一 FormDialog / FormDrawer footer 间距

- **Modified:** `frontend/src/shared/ui/FormDialog.vue`, `frontend/src/shared/ui/FormDrawer.vue`, `frontend/tests/unit/sharedUiPrimitives.spec.ts`。
- **Changes:** 将 default footer 与自定义 slot 包在同一个 footer flex container 中，统一使用 8px token gap；仅把直接相邻 Element Plus 按钮的 margin-left 清零，保留调用方既有 wrapper 和其左右分布样式。
- **Reason:** 自定义 footer 原先跳过共享间距容器，间距依赖调用方样式/Element Plus 隐式 sibling margin。
- **Verification:** 自定义 Drawer/Dialog 双按钮 slot 回归先失败（找不到共享 footer wrapper）；随后新增默认 footer 单 wrapper、单按钮、裸双按钮、整宽 `space-between` 自有 footer 的测试。最终共享 UI 单测 37/37 通过；实现后 lint 和 production build 通过。抽查实际自定义 footer 结构：双按钮直接子项受共享 gap 管理，带自有 wrapper 的 summary footer 继续在自有容器中分布。

### Step 6 Completed — 添加目标页几何验证

- **Modified:** `frontend/tests/e2e/real/form-search-conformance.spec.ts`。
- **Changes:** 增加合同 Drawer 字段单列/正文 padding/footer button gap，工资条 SearchPanel 到 action strip 与按钮间距，以及招聘 SearchPanel 到后继内容/PageShell/main-content padding 的 1920×893、1440×900、640px 几何检查。
- **Reason:** 静态源码无法证明截图中的最终 computed layout；PayrollPayslipsPanel 的父级已经有 12px gap，不能在未测量前增写间距。
- **Verification:** `pnpm exec playwright test --config=playwright.real.config.ts tests/e2e/real/form-search-conformance.spec.ts` 已正确解析 13 个用例，但全部 skipped，因为没有设置 `HRMS_DEMO_PASSWORD` 或 `DEMO_SEED_PASSWORD`；该项为 **BLOCKED**，没有浏览器几何 evidence。因此没有修改 `PayrollPayslipsPanel.vue`。工资条用例使用 `test-results/auth/payroll.json`，要求实际 seed 的 `demo.payroll` 拥有 `payroll.run.read`、`payroll.payslip.read`、`payroll.export`；招聘用例等待 `[data-testid="requisition-filters"]` 可见后才测量，避免读取 loading 分支。

### Step 7 Completed — 集成验证与执行记录

- **Modified:** 本计划文件（本节、Changed Files Tracking、Plan Adjustment）。
- **Changes:** 按 `git status` 更新实际变更文件；记录完整验证结果、基线错误与浏览器 blocked 原因。
- **Reason:** 计划最终状态必须反映真实代码和实际门禁，而不是初始拟修改清单。
- **Verification:** 最终受影响五个测试文件 PASS 79/79；UI audit 22/22，仓库扫描 201 SFC `ok:true`；typecheck、lint、production build 通过；全量 `pnpm test:unit` 有 124 files/796 tests pass，但因 24 个未处理 ElSelect recursive-update 错误退出码 1。该同一错误也在未修改的 `main` worktree 单独复现（NotificationFactsBoundary.spec.ts，2 tests pass + 24 errors），为已存在问题；真实浏览器 13 个用例全部 skip，BLOCKED。`git diff --check` 通过。

### Verification Result

| Gate | Command | Result |
| --- | --- | --- |
| Targeted unit | `pnpm exec vitest run tests/unit/PageShell.spec.ts tests/unit/sharedUiPrimitives.spec.ts tests/unit/ContractWorkspace.spec.ts tests/unit/PayrollWorkspace.spec.ts tests/unit/RecruitmentWorkspace.spec.ts` | PASS 5 files / 79 tests |
| UI audit fixtures | `node --test scripts/tests/audit_ui_primitives.test.mjs` | PASS 22/22 |
| Repository UI audit | `node scripts/audit_ui_primitives.mjs` | PASS `ok:true`, 201 Vue SFC, no failures |
| Frontend Typecheck | `pnpm typecheck` | PASS |
| Frontend lint | `pnpm lint` | PASS `--max-warnings=0` |
| Production build | `VITE_API_MODE=http pnpm build` | PASS; existing >1200kB chunk warning remains |
| Full frontend unit | `pnpm test:unit` | FAIL exit 1: 124 files/796 tests pass, plus 24 unhandled ElSelect recursion errors in NotificationFactsBoundary; independently reproduced on unchanged main |
| Targeted real Playwright | `pnpm exec playwright test --config=playwright.real.config.ts tests/e2e/real/form-search-conformance.spec.ts` | BLOCKED: 13 skipped because demo password variables are unset; no geometry evidence generated |
| `pnpm gate:all` / 37-route screenshot matrix | Not run | NOT RUN per plan scope |

## Plan Adjustment

| Date | Original Plan | New Finding | Required Adjustment | Approved |
| ---- | ------------- | ----------- | ------------------- | -------- |
| 2026-12-01 | Step 4 移除合同 Drawer 固定两列网格 | `:span="2"` 在单列表单中会产生隐式列；同文件还有合法续签摘要双列网格 | 删除表单字段上的三个 `:span="2"`，保留 `.contract-form__comparison dl` 两列规则；样式回归只针对 `.contract-form__grid`，不拒绝摘要网格 | 用户已确认 |
