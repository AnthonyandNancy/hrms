# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Approved by the user on 2026-12-07; execution completed. See the Execution Log and final verification statuses below.

**Feature:** 全局移除内容区页面标题展示

**Goal:** 在不删除页面说明、操作按钮、业务状态或可访问性标题的前提下，全局隐藏业务页面内容区的一级页面标题，消除截图所示的重复页面标题展示。

**Architecture:** 复用现有全局 `.visually-hidden` 工具类，给所有页面级 `h1` 添加该类，使标题退出视觉呈现但仍保留在可访问性树中。保留 `PageShell`、`ResourcePage` 和 14 个自定义页头现有组件结构、标题数据、说明、操作区及状态语义，不新增标题抽象层，不修改路由、权限或业务数据流。

**Tech Stack:** Vue 3.5.46、TypeScript、Element Plus 2.14.8、Vitest 3.2.7、Playwright 1.62.1、Node.js 20.19+。

**Baseline:** `818c133fc3cf3e821856303b8210333c2ae570f4`

## Global Constraints

- 只处理页面级 `h1` 的视觉展示；保留 `h1` DOM 与可访问文本，使用现有 `.visually-hidden` 工具类，不得使用 `display: none` 或 `visibility: hidden`。
- 保留页面说明、灰色元数据、操作按钮、返回按钮、加载/空/错误/Forbidden 状态和页面内 `h2`/`h3` 标题。
- 不修改登录页、404 页、Forbidden 页、全局错误边界的 `h1`；它们是独立页面或错误信息主体。
- 不删除或重写标题 props、computed、API 字段和页面状态；只改变标题的视觉呈现。
- 不修改路由、页面注册表、面包屑、全局 Tab、`document.title`、权限、OpenAPI、后端或业务算法。
- Element Plus 仍是唯一 UI 库；不新增依赖、第二套页面壳或未来扩展抽象。
- 不进行无关重构、样式清理或测试重排。
- TDD where practical：先增加失败测试，确认 RED，再做最小实现并转绿。
- 未执行的验证记录为 `NOT RUN`，失败记录为 `FAIL`，不得把未执行检查写成 `PASS`。
- 如果执行中发现影响范围扩大、计划不准确或需要额外生产文件，必须暂停并提交 Plan Adjustment，等待确认后继续。
- 历史计划文档不修改；以新需求覆盖其中“保留可见页面标题”的旧结论，并更新当前 `docs/05-ui-guidelines.md`。

---

## 1. Goal

### In Scope

1. 隐藏 `PageShell.vue` 输出的页面级 `h1`。
2. 隐藏 `ResourcePage.vue` 输出的兜底页面级 `h1`。
3. 对齐未被路由直接消费但仍是共享页面标题原语的 `PageHeader.vue`。
4. 隐藏 14 个自定义页面页头中的页面级 `h1`。
5. 保留标题的辅助技术可访问性、页面说明、操作和全部现有业务行为。
6. 增加共享组件、截图对应嵌套页面、全局源码覆盖和真实浏览器回归验证。
7. 更新当前 UI 指南，使页面结构规范不再要求可见页面标题。

### Out of Scope

- 删除页面说明、页面元数据或操作按钮。
- 删除 `h1` DOM 或修改标题 props/computed。
- 修改全局面包屑、Tab、浏览器标题、路由或页面注册表。
- 修改后端、OpenAPI、数据库、权限、薪资、流程、假勤或其他业务逻辑。
- 修改登录页、404、Forbidden 和全局错误边界标题。
- 修改页面内业务 section 标题、表格标题、弹窗标题或 Tab 标签。
- 重排页头布局、抽取新的标题组件或清理不再需要的标题 CSS。
- 修改历史计划文档中的旧决策。

### Success Criteria

1. 所有业务页面级 `h1` 带 `visually-hidden`，用户看不到内容区页面标题。
2. 所有业务页面仍保留一个可访问的 `h1`，其文本、页面说明和操作按钮保持原值。
3. `/system/pages/hr-employees/permissions` 中内外两层页面标题均不可见，页面编码说明、返回/刷新/新增按钮和权限表仍正常显示。
4. 页面说明、动态详情信息、加载/空/错误/Forbidden 状态标题和终端页面标题不回归。
5. 定向 Vitest、Typecheck、变更文件 ESLint、前端 Build 和真实浏览器回归按计划通过；未执行项明确记录。

---

## 2. Current Understanding

### 2.1 当前实现

- `AppShell.vue` 负责侧栏、顶栏面包屑、全局 Tab 和路由出口；可见页面身份已经由面包屑和 Tab 提供。
- 页面内容区仍有三类页面标题生产者：
  - `frontend/src/shared/ui/PageShell.vue`：`h1.page-shell__title`，标题来自 `props.title`。
  - `frontend/src/components/ResourcePage.vue`：`h1.page-header__title`，标题来自页面注册表标签或 props。
  - 14 个自定义页面：各自在页头模板中输出 `h1`。
- `frontend/src/components/PageHeader.vue` 当前无路由直接消费者，但仍是共享页面标题原语，属于全局契约的一部分。
- `frontend/src/styles/main.css` 已提供 `.visually-hidden`，当前被 `LoadingState`、`DataTable` 等复用；其样式将元素裁剪为 1×1，同时保留在可访问性树中。
- 截图路由 `/system/pages/:pageCode/permissions` 的调用链为：
  1. `SystemPagePermissionWorkspace.vue` 用 `PageShell title="页面与权限"` 渲染外层。
  2. 子路由 `SystemPageUiPermissionsView.vue` 在外层 body 内再渲染一个 `PageShell`。
  3. 内层标题在 `SystemPageUiPermissionsView.vue:39` 由 `页面业务权限 · ${pageName || pageCode}` 计算。
  4. `pageName` 来自 `GET /v1/system/pages/{pageCode}/ui-permissions` 的 `name_zh`；说明来自 `pageCode`、`node_type`、`node_state`。
  5. 因此当前页面同时出现两个可见 `h1` 和一行页面元数据。

### 2.2 数据流与状态

- 页面标题由路由渲染触发，不需要用户操作。
- 静态标题来自页面常量或 props；详情页标题可能由 API 返回对象计算。
- 标题数据只被模板展示消费，不参与权限、状态机、路由守卫或业务判断。
- 全局面包屑来自路由 `meta` 和页面注册表；全局 Tab 来自 `meta.title`；浏览器标题由 `router.afterEach` 维护。这些机制不依赖页面 `h1` 数据。
- 本计划只改变 `h1` 的 class，不删除任何标题数据或消费者，因此不会产生无用数据流或状态清理需求。

### 2.3 已确认影响范围

- 生产文件直接修改 17 个：
  - 3 个共享标题渲染文件。
  - 14 个自定义页头页面。
- 测试修改 6 个：
  - 4 个组件/页面单测。
  - 1 个共享 UI 测试文件，增加全仓源码契约。
  - 1 个真实浏览器导航测试。
- 当前 UI 指南更新 1 个文件。
- 不修改后端、OpenAPI、生成物、路由、权限、Pinia 状态或业务模块数据接口。

### 2.4 需求与现有规范不一致

- `docs/05-ui-guidelines.md` 当前要求“面包屑 → 页面标题与一句业务说明 → 操作区”，并规定页面标题字号。
- 2026-12-07 的 unified breadcrumb / shell navigation 计划也明确要求保留可见页面 `h1`。
- 新需求明确要求全局去掉这类页面标题展示，因此新需求覆盖旧结论。本计划只更新当前 UI 指南，不修改历史计划文档。
- 本次按需求文字只隐藏“标题”，不删除说明和操作；截图中的“页面编码：……”说明行会保留。

---

## 3. Implementation Steps

### Step 1: 添加失败测试，锁定共享标题与全局覆盖契约

#### Target

- Modify: `frontend/tests/unit/PageShell.spec.ts`
- Modify: `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- Modify: `frontend/tests/unit/resourcePage.spec.ts`
- Modify: `frontend/tests/unit/systemPagePermissionWorkspace.spec.ts`
- Modify: `frontend/tests/unit/systemPageUiPermissionsView.spec.ts`

#### Current Behavior

- `PageShell`、`ResourcePage`、内嵌页面标题和系统页面标题均只有业务 class，没有 `visually-hidden`。
- 现有测试仅断言标题文本存在，不断言标题是否被视觉隐藏。
- 没有测试扫描全局页面级 `h1`，未来新增页面可能重新引入可见页面标题。

#### Change

在 `PageShell.spec.ts` 现有标题测试中增加：
```diff
   expect(wrapper.text()).toContain('员工列表')
+  expect(wrapper.get('h1').classes()).toContain('visually-hidden')
   expect(wrapper.text()).toContain('新增员工')
```

在 `sharedUiPrimitives.spec.ts` 的 PageShell 标题测试中增加：
```diff
   expect(wrapper.get('h1').text()).toBe('员工列表')
+  expect(wrapper.get('h1').classes()).toContain('visually-hidden')
   expect(wrapper.text()).toContain('管理员工主数据')
```

在同一文件新增全局源码契约测试，复用已有 `readFileSync`、`readdirSync`、`join`、`resolve`：
```ts
const PAGE_TITLE_EXEMPTIONS = new Set([
  'src/App.vue',
  'src/views/LoginView.vue',
  'src/views/ForbiddenView.vue',
  'src/views/NotFoundView.vue',
])

it('keeps every route-level page h1 accessible but visually hidden', () => {
  const root = resolve(process.cwd(), 'src')
  const violations: string[] = []

  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = join(directory, entry.name)
      if (entry.isDirectory()) {
        visit(absolutePath)
        continue
      }
      if (!entry.name.endsWith('.vue')) continue

      const relativePath = absolutePath
        .slice(resolve(process.cwd()).length + 1)
        .replaceAll('\\', '/')
      if (PAGE_TITLE_EXEMPTIONS.has(relativePath)) continue

      const source = readFileSync(absolutePath, 'utf8')
      for (const match of source.matchAll(/<h1\b[^>]*>/g)) {
        if (!match[0].includes('visually-hidden')) {
          violations.push(`${relativePath}: ${match[0]}`)
        }
      }
    }
  }

  visit(root)
  expect(violations).toEqual([])
})
```

在 `resourcePage.spec.ts` 第一个用例中增加：
```diff
   expect(wrapper.text()).toContain('部门列表')
+  expect(wrapper.get('h1').classes()).toContain('visually-hidden')
   expect(wrapper.text()).toContain('DEP-001')
```

在 `systemPagePermissionWorkspace.spec.ts` 现有工作区用例中增加：
```diff
   expect(wrapper.get('[data-testid="system-page-permission-workspace"]').text()).toContain('页面与权限')
+  expect(wrapper.get('h1').classes()).toContain('visually-hidden')
+  expect(wrapper.get('h1').text()).toBe('页面与权限')
```

在 `systemPageUiPermissionsView.spec.ts` 的加载用例中增加：
```diff
   expect(resource.get).toHaveBeenCalledWith('/v1/system/pages/hr-employees/ui-permissions')
   expect(wrapper.get('[data-testid="system-page-ui-permissions-view"]').text()).toContain('员工档案')
+  expect(wrapper.get('h1').classes()).toContain('visually-hidden')
+  expect(wrapper.get('h1').text()).toBe('页面业务权限 · 员工档案')
+  expect(wrapper.text()).toContain('页面编码：hr-employees · PAGE · ACTIVE')
   expect(wrapper.get('[data-testid="system-page-ui-permissions-table"]').text()).toContain('查看档案')
```

#### Reason

先用失败测试明确两个契约：页面 `h1` 仍存在且文本不变，但必须被视觉隐藏；全局扫描防止只修改截图页面而遗漏其它页面。

#### Risk

- 全局源码扫描依赖文件路径和 `h1` 开标签格式，因此只检查 `src/**/*.vue`，并显式豁免登录、404、Forbidden 和全局错误边界。
- 截图页面的 `node_type`/`node_state` 由测试 fixture 固定为 `PAGE`/`ACTIVE`，断言值与现有 fixture 一致。
- 此步不得修改生产代码。

#### Verification

Run:
```bash
pnpm --dir frontend exec vitest run tests/unit/PageShell.spec.ts tests/unit/sharedUiPrimitives.spec.ts tests/unit/resourcePage.spec.ts tests/unit/systemPagePermissionWorkspace.spec.ts tests/unit/systemPageUiPermissionsView.spec.ts
```
Expected: FAIL。失败原因必须是 `visually-hidden` class 缺失，以及全局扫描列出当前所有未隐藏的页面级 `h1`；不能因测试语法或选择器错误失败。

---

### Step 2: 实现共享页面标题的视觉隐藏

#### Target

- Modify: `frontend/src/shared/ui/PageShell.vue:60`
- Modify: `frontend/src/components/ResourcePage.vue:202`
- Modify: `frontend/src/components/PageHeader.vue:16`

#### Current Behavior

三个共享组件直接渲染可见的页面级 `h1`，没有使用 `.visually-hidden`；页面说明与 actions 插槽和标题在同一 header 内。

#### Change

```diff
- <h1 class="page-shell__title">{{ props.title }}</h1>
+ <h1 class="page-shell__title visually-hidden">{{ props.title }}</h1>
```

```diff
- <h1 class="page-header__title">{{ pageTitle }}</h1>
+ <h1 class="page-header__title visually-hidden">{{ pageTitle }}</h1>
```

```diff
- <h1 class="page-header__title">{{ title }}</h1>
+ <h1 class="page-header__title visually-hidden">{{ title }}</h1>
```

不新增 CSS，不删除 props，不调整 header、description、actions 或 body 插槽结构。

#### Reason

- 覆盖所有 `PageShell` 页面、ResourcePage 兜底页面和共享 PageHeader 原语。
- 复用现有 `.visually-hidden`，保留可访问标题。
- 不动组件接口，因此 21 个 `PageShell` 调用方和所有页面状态逻辑不变。

#### Risk

- 标题变为绝对定位的 1×1 可访问元素；只有说明或 actions 的页头仍需保持正常布局。
- Playwright 会把 1px 裁剪元素仍判定为 `isVisible()`，浏览器测试必须显式检查 class 或几何尺寸。
- `PageHeader.vue` 当前无直接消费者，但修改可防止共享原语继续输出可见标题。

#### Verification

Run:
```bash
pnpm --dir frontend exec vitest run tests/unit/PageShell.spec.ts tests/unit/resourcePage.spec.ts tests/unit/systemPagePermissionWorkspace.spec.ts tests/unit/systemPageUiPermissionsView.spec.ts
```
Expected: PASS。全局扫描测试暂不在本步运行，因为 14 个自定义页面仍是 RED。

---

### Step 3: 隐藏 14 个自定义页头的一级标题

#### Target

- Modify: `frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue`
- Modify: `frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue`
- Modify: `frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue`
- Modify: `frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue`
- Modify: `frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue`
- Modify: `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue`
- Modify: `frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue`
- Modify: `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue`
- Modify: `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue`
- Modify: `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue`
- Modify: `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue`
- Modify: `frontend/src/modules/reporting/pages/DashboardPage.vue`
- Modify: `frontend/src/modules/reporting/pages/ReportsPage.vue`
- Modify: `frontend/src/modules/platform/pages/SystemRolesPage.vue`

#### Current Behavior

14 个页面继续通过自定义页头输出可见 `h1`，不受共享 `PageShell` 修改影响。

#### Change

只给每个页面级 `h1` 追加 `visually-hidden`，保留现有 class 和全部属性：

| File | Current opening tag | New opening tag |
| ---- | ------------------- | --------------- |
| `PayrollWorkspacePage.vue` | `<h1 class="payroll-workspace__title">` | `<h1 class="payroll-workspace__title visually-hidden">` |
| `PayrollRunDetailPage.vue` | `<h1 class="payroll-detail__title">` | `<h1 class="payroll-detail__title visually-hidden">` |
| `DepartmentWorkspacePage.vue` | `<h1 class="page-header__title">` | `<h1 class="page-header__title visually-hidden">` |
| `PositionWorkspacePage.vue` | `<h1 class="position-page-header__title">` | `<h1 class="position-page-header__title visually-hidden">` |
| `MovementWorkspacePage.vue` | `<h1 class="movement-workspace__title">` | `<h1 class="movement-workspace__title visually-hidden">` |
| `MovementDetailPage.vue` | `<h1 class="movement-detail__title">` | `<h1 class="movement-detail__title visually-hidden">` |
| `AttendanceWorkspacePage.vue` | `<h1 class="page-header__title">` | `<h1 class="page-header__title visually-hidden">` |
| `LeaveWorkspacePage.vue` | `<h1 class="leave-workspace__title">` | `<h1 class="leave-workspace__title visually-hidden">` |
| `OvertimeWorkspacePage.vue` | `<h1 class="overtime-workspace__title">` | `<h1 class="overtime-workspace__title visually-hidden">` |
| `PerformanceWorkspacePage.vue` | `<h1 class="performance-workspace__title">` | `<h1 class="performance-workspace__title visually-hidden">` |
| `PerformanceCycleDetailPage.vue` | `<h1 class="performance-detail__title">` | `<h1 class="performance-detail__title visually-hidden">` |
| `DashboardPage.vue` | `<h1 class="page-header__title">` | `<h1 class="page-header__title visually-hidden">` |
| `ReportsPage.vue` | `<h1 class="page-header__title">` | `<h1 class="page-header__title visually-hidden">` |
| `SystemRolesPage.vue` | `<h1>角色工作台</h1>` | `<h1 class="visually-hidden">角色工作台</h1>` |

不清理标题 CSS，不修改 description、actions、back button、状态区或页面逻辑。

#### Reason

这些页面不经过共享 `PageShell`，必须逐页补 class 才能满足“全局”要求；同时保留动态标题 computed 和说明数据，避免扩大数据/状态影响。

#### Risk

- 14 个页面均是大模板，只允许修改 `h1` 开标签，禁止顺手调整其它结构。
- 动态详情标题仍需在 API 数据加载前后保持隐藏；class 是静态的，因此不会出现加载后闪现。
- 页面标题 CSS 仍存在但不再产生视觉布局；这是刻意的最小改动，不做无需求清理。

#### Verification

Run:
```bash
pnpm --dir frontend exec vitest run tests/unit/sharedUiPrimitives.spec.ts
```
Expected: PASS，包括全局源码扫描无违规。

再运行：
```bash
pnpm --dir frontend exec vitest run tests/unit/PageShell.spec.ts tests/unit/resourcePage.spec.ts tests/unit/systemPagePermissionWorkspace.spec.ts tests/unit/systemPageUiPermissionsView.spec.ts
```
Expected: PASS。

---

### Step 4: 更新当前 UI 指南并添加真实浏览器回归

#### Target

- Modify: `docs/05-ui-guidelines.md`
- Modify: `frontend/tests/e2e/real/navigation-layout.spec.ts`

#### Current Behavior

- `docs/05-ui-guidelines.md` 仍规定可见页面标题和页面标题字号。
- `navigation-layout.spec.ts` 用可见 `h1` 判断页面已渲染；没有验证标题是否视觉隐藏，也没有截图对应嵌套路由的回归用例。

#### Change

将 UI 指南桌面页面结构改为：
```md
- 页面结构固定为：全局面包屑/全局 Tab → 页面说明（如有）→ 操作区 → 筛选区 → 数据/工作区。页面级 `h1` 仅保留给辅助技术，不在内容区视觉重复展示；全局面包屑和 Tab 是页面名称的可见来源。`.main-content` 是唯一的外层 padding 所有者，页面不再重复添加容器边距。
```

将字号规则改为：
```md
- 页面级 `h1` 仅对辅助技术可见，不参与视觉字号层级；面板标题 15px，表体 12–13px，辅助文字 10.5–11.5px；正文行高 1.55–1.75。
```

将移动端规则改为：
```md
- ≤ 640px：页面说明与操作区纵向排列；筛选器占满宽度；对话框宽度 `calc(100vw - 24px)`。SearchPanel 在 ≤1199px 两列、≤839px 单列，BusinessForm 在 ≤879px 降为单列，双宽 BusinessField 同断点降为单宽。
```

更新 `navigation-layout.spec.ts` 中依赖可见标题的辅助断言：
```diff
 async function openWorkspace(page: Page): Promise<void> {
   await page.goto('/workspace', { waitUntil: 'load' })
-  await expect(page.getByRole('heading', { name: '管理工作台' })).toBeVisible({ timeout: 20_000 })
+  await expect(page.getByTestId('management-workspace')).toBeVisible({ timeout: 20_000 })
 }
```

在现有 shell 测试中，将标题可见性断言改成 shell 身份或隐藏契约：
```diff
-  await expect(page.getByRole('heading', { name: '人力仪表盘', level: 1 })).toBeVisible()
+  await expect(page.getByTestId('dashboard-page')).toBeVisible()
   await expect(tablist.getByRole('tab')).toHaveCount(2)

   await tablist.getByRole('tab', { name: '管理工作台' }).click()
-  await expect(page.getByRole('heading', { name: '管理工作台', level: 1 })).toBeVisible()
+  await expect(page.getByTestId('management-workspace')).toBeVisible()
```

在连续路由测试中，将可见标题断言改成 class 断言：
```diff
-    await expect(page.locator('#main-content h1')).toBeVisible()
+    await expect(page.locator('#main-content h1').first()).toHaveClass(/visually-hidden/)
@@
-  await expect(page.getByRole('heading', { name: '员工档案详情', level: 1 })).toBeVisible({ timeout: 20_000 })
+  await expect(page.locator('#main-content h1').first()).toHaveClass(/visually-hidden/)
```

新增截图对应真实浏览器回归：
```ts
test('@real route page headings are visually hidden while shell context stays visible', async ({ page }) => {
  await openWorkspace(page)
  await page.goto('/system/pages/hr-employees/permissions', { waitUntil: 'load' })

  const headings = page.locator('#main-content h1')
  await expect(headings).toHaveCount(2)
  await expect(headings.nth(0)).toHaveClass(/visually-hidden/)
  await expect(headings.nth(1)).toHaveClass(/visually-hidden/)

  await expect(
    page.locator('.page-shell__description').filter({ hasText: '页面编码：hr-employees' }),
  ).toBeVisible()
  await expect(page.getByTestId('page-ui-permissions-back')).toBeVisible()
  await expect(page.getByTestId('system-page-ui-permissions-table')).toBeVisible()

  const dimensions = await headings.evaluateAll((nodes) => nodes.map((node) => {
    const box = node.getBoundingClientRect()
    return { width: box.width, height: box.height }
  }))
  expect(dimensions.every(({ width, height }) => width <= 1 && height <= 1)).toBe(true)
})
```

#### Reason

- 当前规范与新需求直接冲突，必须同步当前规范，避免后续页面继续输出可见标题。
- 现有真实浏览器测试用可见 `h1` 判断路由渲染，需要改为页面根元素或隐藏标题契约。
- 新增测试直接覆盖截图中的双层 PageShell、页面说明、操作按钮和表格，并检查实际标题几何，不依赖 Playwright 对 1px 文本的 `isVisible()` 判定。

#### Risk

- 真实浏览器用例依赖真实栈、登录态和 `/system/pages/hr-employees/permissions` 权限；服务不可用时只能记录 `NOT RUN`。
- 页面标题被裁剪后仍会被 Playwright 判定为 visible；因此必须保留 `toHaveClass` 和 `getBoundingClientRect()` 两类断言。
- 不在本步修改其它业务 E2E 的标题断言；它们不作为本次隐藏标题的验收证据。

#### Verification

Run:
```bash
pnpm --dir frontend exec playwright test --config=playwright.real.config.ts tests/e2e/real/navigation-layout.spec.ts --grep "page headings are visually hidden"
```
Expected: PASS when the real stack is available. Otherwise record `NOT RUN` with the unavailable precondition; no substitute PASS.

Run:
```bash
git diff -- docs/05-ui-guidelines.md frontend/tests/e2e/real/navigation-layout.spec.ts
```
Expected: only the documented guideline and focused browser-test changes are present.

---

### Step 5: 执行完整受影响验证并记录结果

#### Target

- No production file changes.
- Update Execution Log in this plan after each completed step, and record final verification outcomes.

#### Current Behavior

- All implementation and focused tests are expected green after Steps 1–4.
- No complete verification has yet been run for the final state.

#### Change

- Run the complete affected unit suite.
- Run typecheck.
- Run changed-file ESLint.
- Run frontend build with HTTP API mode.
- Run UI primitives audit.
- Run representative real browser test if the real stack is available.
- Manually inspect desktop and narrow-width rendering for the screenshot route and representative PageShell/custom pages.
- Update the Changed Files Tracking actions from planned to actual status and add an Execution Log with each step’s modified files, changes, reason and verification result.
- If any command fails, record `FAIL`, stop final reporting, and fix only in-plan regressions; if a fix requires an unplanned file, pause for Plan Adjustment.

#### Reason

- The requirement is visual and global; focused tests plus final type/build/lint checks are required to prevent missing pages or accessibility regressions.
- Repo rules require evidence, not inferred success.

#### Risk

- Full repository lint is known to have unrelated warnings; use changed-file ESLint for this scope and disclose any unresolved baseline issue.
- Real Playwright may be unavailable; this must be recorded as `NOT RUN`.
- Frontend build may emit existing large-chunk warnings; only non-zero exit or new errors count as failure.

#### Verification

Run:
```bash
pnpm --dir frontend exec vitest run tests/unit/PageShell.spec.ts tests/unit/sharedUiPrimitives.spec.ts tests/unit/resourcePage.spec.ts tests/unit/systemPagePermissionWorkspace.spec.ts tests/unit/systemPageUiPermissionsView.spec.ts
```
Expected: PASS.

Run:
```bash
pnpm --dir frontend typecheck
```
Expected: PASS.

Run changed-file ESLint with the exact modified source/test file list from section 4. Expected: PASS with `--max-warnings=0`.

Run:
```bash
VITE_API_MODE=http pnpm --dir frontend run build
```
Expected: build exit code 0.

Run:
```bash
node scripts/audit_ui_primitives.mjs
```
Expected: exit code 0 and no new failures.

Run the focused browser command from Step 4. Expected: PASS or documented `NOT RUN` with reason.

Manual checks:
- `/system/pages/hr-employees/permissions` at 1440×900 and 640×900: no visible page titles; metadata, actions and table visible; no horizontal overflow.
- Representative `/hr/employees`, `/dashboard`, `/payroll`, `/hr/movements`, `/system/roles`: no visible page title; description/actions/back buttons present.
- Loading/error/forbidden states and `/forbidden`, `/login`, `/not-found`: state/error `h1`/`h2` remain visible as before.

---

## 4. Changed Files Tracking

| File | Action | Change |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-12-07-global-page-title-display-removal-implementation-plan.md` | Add | 创建正式执行计划，并记录实际修改、执行日志和验证结果 |
| `frontend/src/shared/ui/PageShell.vue` | Modify | 给页面级 `h1.page-shell__title` 增加 `visually-hidden` |
| `frontend/src/components/ResourcePage.vue` | Modify | 给兜底页面级 `h1.page-header__title` 增加 `visually-hidden` |
| `frontend/src/components/PageHeader.vue` | Modify | 给共享页头 `h1.page-header__title` 增加 `visually-hidden` |
| `frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue` | Modify | 给 `h1.payroll-workspace__title` 增加 `visually-hidden` |
| `frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue` | Modify | 给 `h1.payroll-detail__title` 增加 `visually-hidden` |
| `frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue` | Modify | 给 `h1.page-header__title` 增加 `visually-hidden` |
| `frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue` | Modify | 给 `h1.position-page-header__title` 增加 `visually-hidden` |
| `frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue` | Modify | 给 `h1.movement-workspace__title` 增加 `visually-hidden` |
| `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue` | Modify | 给 `h1.movement-detail__title` 增加 `visually-hidden` |
| `frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue` | Modify | 给 `h1.page-header__title` 增加 `visually-hidden` |
| `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue` | Modify | 给 `h1.leave-workspace__title` 增加 `visually-hidden` |
| `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue` | Modify | 给 `h1.overtime-workspace__title` 增加 `visually-hidden` |
| `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue` | Modify | 给 `h1.performance-workspace__title` 增加 `visually-hidden` |
| `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue` | Modify | 给 `h1.performance-detail__title` 增加 `visually-hidden` |
| `frontend/src/modules/reporting/pages/DashboardPage.vue` | Modify | 给 `h1.page-header__title` 增加 `visually-hidden` |
| `frontend/src/modules/reporting/pages/ReportsPage.vue` | Modify | 给 `h1.page-header__title` 增加 `visually-hidden` |
| `frontend/src/modules/platform/pages/SystemRolesPage.vue` | Modify | 给无 class 的 `h1` 增加 `visually-hidden` |
| `frontend/tests/unit/PageShell.spec.ts` | Modify | 断言共享 PageShell 标题仍存在且带 `visually-hidden` |
| `frontend/tests/unit/sharedUiPrimitives.spec.ts` | Modify | 断言 PageShell 标题隐藏，并增加全仓 `src/**/*.vue` 页面级 `h1` 源码扫描 |
| `frontend/tests/unit/resourcePage.spec.ts` | Modify | 断言 ResourcePage 标题隐藏且表格行为不变 |
| `frontend/tests/unit/systemPagePermissionWorkspace.spec.ts` | Modify | 断言截图外层 PageShell 标题隐藏且文本保留 |
| `frontend/tests/unit/systemPageUiPermissionsView.spec.ts` | Modify | 断言截图内层标题隐藏，同时保留页面编码说明、操作和权限表 |
| `frontend/tests/e2e/real/navigation-layout.spec.ts` | Modify | 将可见 `h1` 路由断言改为页面根元素/隐藏标题契约，并新增嵌套权限页标题几何回归 |
| `docs/05-ui-guidelines.md` | Modify | 更新页面结构、标题字号和窄屏布局规范，明确 `h1` 仅供辅助技术 |

实际变更共 25 个文件：1 个新增计划文档、17 个生产文件、6 个测试文件、1 个当前规范文档；未修改 Plan 外生产文件。

---

## Execution Log

### Step 1 Completed

Modified:

- `frontend/tests/unit/PageShell.spec.ts`
- `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- `frontend/tests/unit/resourcePage.spec.ts`
- `frontend/tests/unit/systemPagePermissionWorkspace.spec.ts`
- `frontend/tests/unit/systemPageUiPermissionsView.spec.ts`

Changes:

- 增加页面标题 `visually-hidden` 断言和全局源码扫描；截图外层/内层标题分别锁定。

Reason:

- 先证明测试能捕获当前可见标题，再允许修改生产代码。

Verification:

- 定向 Vitest RED：5 个测试文件、6 个失败、69 个通过。
- 失败均来自 `visually-hidden` 缺失或全局扫描列出 17 个未隐藏页面级 `h1`，符合预期。

### Step 2 Completed

Modified:

- `frontend/src/shared/ui/PageShell.vue`
- `frontend/src/components/ResourcePage.vue`
- `frontend/src/components/PageHeader.vue`

Changes:

- 三个共享页面标题 `h1` 追加既有 `visually-hidden` class；未改 props、说明、actions、body 或状态逻辑。

Reason:

- 覆盖所有 PageShell 页面、通用兜底页面和共享页头原语。

Verification:

- `pnpm exec vitest run tests/unit/PageShell.spec.ts tests/unit/resourcePage.spec.ts tests/unit/systemPagePermissionWorkspace.spec.ts tests/unit/systemPageUiPermissionsView.spec.ts` → 4 files / 23 tests PASS。

### Step 3 Completed

Modified:

- 14 个自定义页头页面文件（Payroll 2、People 4、Time 3、Performance 2、Reporting 2、Platform 1）。

Changes:

- 仅对页面级 `h1` 追加 `visually-hidden`，保留原 class、动态标题表达式、说明、操作和业务结构。

Reason:

- 这些页面绕过 PageShell，必须逐页覆盖才能满足全局隐藏要求。

Verification:

- `pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts` → 52/52 PASS，全局扫描无违规。
- 其余 4 个定向测试文件 → 23/23 PASS。

### Step 4 Completed

Modified:

- `docs/05-ui-guidelines.md`
- `frontend/tests/e2e/real/navigation-layout.spec.ts`

Changes:

- 当前 UI 指南改为全局面包屑/Tab 提供可见身份、`h1` 仅供辅助技术。
- 真实浏览器测试改用页面根元素/隐藏标题契约，并新增截图路由双层标题、说明、按钮、表格和 1×1 几何断言。

Reason:

- 消除当前规范与需求的冲突，并为截图场景提供真实浏览器回归。

Verification:

- `git diff -- docs/05-ui-guidelines.md frontend/tests/e2e/real/navigation-layout.spec.ts` 仅包含计划内修改。
- 真实 Playwright：`NOT RUN`。认证 setup 因 `HRMS_DEMO_PASSWORD` / `DEMO_SEED_PASSWORD` 未设置而跳过，缺少 `test-results/auth/hr.json`；应用断言未执行。

### Step 5 Completed

Modified:

- 无生产文件；仅更新本计划文档的最终追踪与验证记录。

Changes:

- 执行完整受影响单测、typecheck、build、UI audit、变更文件 lint 统计和 mock 浏览器几何检查。
- 记录真实栈 E2E 和手工截图路由验收的未执行原因。

Reason:

- 按 Verification Checklist 收集真实证据，并严格区分 PASS、FAIL、NOT RUN。

Verification:

- 受影响 Vitest：5 files / 75 tests PASS。
- `pnpm --dir frontend typecheck`：PASS。
- `VITE_API_MODE=http pnpm --dir frontend run build`：PASS（仅既有 chunk-size warning）。
- `node scripts/audit_ui_primitives.mjs`：PASS，219 files，0 failures。
- 变更文件 ESLint `--max-warnings=0`：FAIL；实际为 0 errors、532 条仓库既有 warnings。移除 warning ceiling 后 ESLint exit 0。
- `git -c core.whitespace=cr-at-eol diff --check`：PASS。
- Mock 浏览器：`/workspace` 与 `/dashboard` 在 1440px 和 640px 下标题均为 1×1、说明/操作保留、横向溢出为 0。
- 真实截图路由 E2E：`NOT RUN`，缺少真实认证口令与 storage state。

---

## 5. Verification Checklist

### 主流程验证

- [ ] `/system/pages/hr-employees/permissions` 不再显示“页面与权限”或“页面业务权限 · 员工档案”的可见标题。— `NOT RUN`：真实认证前置缺失；两层标题的隐藏 class 已由单测覆盖。
- [x] 同一页面仍显示页面编码说明、返回页面管理、刷新、新增权限项按钮和权限表。— 定向单测 PASS。
- [ ] 顶栏面包屑和全局 Tab 仍显示当前页面身份。— 真实截图路由未执行；相关代码未修改。

### 关联流程验证

- [x] `PageShell` 代表页面：员工列表、合同台账、公告工作台、工作台页面无可见页面标题，说明与操作正常。— 共享组件单测 PASS；`/workspace` mock 浏览器在 1440/640px 验证标题为 1×1、说明和刷新按钮存在。
- [x] 自定义页头代表页面无可见页面标题。— 全仓源码扫描覆盖全部页面；`/dashboard` mock 浏览器验证标题为 1×1。
- [ ] 动态详情页在加载前后均不闪现标题。— `NOT RUN`：真实详情路由未执行；静态 class 覆盖已通过。
- [x] 动态标题数据仍在 DOM 中可访问。— `h1` DOM 和文本断言保留并通过。

### 边界情况验证

- [ ] 页面只有隐藏标题和 no-action/no-description header 时无异常大块留白。— `NOT RUN`，未取得该形态的真实浏览器布局证据。
- [x] 640px 宽度下说明与操作不重叠、无水平溢出。— `/workspace` mock 浏览器通过；未覆盖全部页面。
- [x] `visually-hidden` 标题实际边界约为 1×1，无可见残影。— `/workspace` 与 `/dashboard` mock 浏览器实测均为 1×1。
- [x] Loading、empty、error、forbidden 状态标题仍可见且语义正确。— PageShell state 单测 PASS。
- [x] `/login`、`/not-found`、`/forbidden` 和全局错误边界 `h1` 保持可见。— 源码豁免保持；mock 浏览器 `/forbidden` 的 `h1` 实测为可见。

### Test

- [x] `pnpm --dir frontend exec vitest run tests/unit/PageShell.spec.ts tests/unit/sharedUiPrimitives.spec.ts tests/unit/resourcePage.spec.ts tests/unit/systemPagePermissionWorkspace.spec.ts tests/unit/systemPageUiPermissionsView.spec.ts` — PASS，5 files / 75 tests。

### Build

- [x] `VITE_API_MODE=http pnpm --dir frontend run build` — PASS，仅既有 chunk-size warning。

### Lint

- [ ] 对 Changed Files Tracking 中所有修改的源码与测试文件运行 ESLint `--max-warnings=0` — `FAIL`：0 errors、532 条仓库既有 warnings；移除 warning ceiling 后 exit 0。
- [x] `node scripts/audit_ui_primitives.mjs` — PASS，219 files / 0 failures。
- [x] `git -c core.whitespace=cr-at-eol diff --check` — PASS。

### Typecheck

- [x] `pnpm --dir frontend typecheck` — PASS。

### Browser / E2E

- [ ] `pnpm --dir frontend exec playwright test --config=playwright.real.config.ts tests/e2e/real/navigation-layout.spec.ts --grep "page headings are visually hidden"` — `NOT RUN`：`HRMS_DEMO_PASSWORD` / `DEMO_SEED_PASSWORD` 未设置，认证 setup 跳过，缺少 storage state。
- [x] Mock 浏览器补充验证：`/workspace`、`/dashboard` 标题 1×1，说明/操作保留，1440px 与 `/workspace` 640px 无横向溢出。

### Evidence Discipline

- [x] 每个已执行命令记录实际结果，不得只写“应该通过”。
- [x] 失败记录 `FAIL`；未执行记录 `NOT RUN`；只有实际成功才能记录 `PASS`。
- [x] 不运行与本需求无关的全量后端/OpenAPI 门禁，除非执行中发现跨范围影响。

---

## 6. Approval and Plan Adjustment

- 用户已明确批准执行本计划。
- 执行过程中未发现 Plan 外生产文件或范围扩大；无需 Plan Adjustment。
- 只修改计划列出的 17 个生产文件、6 个测试文件、1 个当前规范文档和本计划文档。
- 真实栈认证前置缺失、ESLint 既有 warnings 和未覆盖的手工布局检查已记录为 `NOT RUN` 或 `FAIL`，未伪装为 PASS。
