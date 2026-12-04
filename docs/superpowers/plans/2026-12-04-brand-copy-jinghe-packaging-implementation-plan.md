# 菁禾包装品牌文案 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将前端未登录页、登录后应用壳层、mock 演示数据和前端测试夹具中的旧品牌“澄明”文案统一替换为短品牌“菁禾包装”；公司法定名称、组织根节点、授权锚点及报表法人字段统一使用“佛山市菁禾包装科技有限公司”。保留合成人名“宋一澄”和真实实例已有的公司资料数据语义。

**Architecture:** 这是纯前端品牌文案替换，不新增品牌服务、配置表、API、权限或状态。登录页与 AppShell 继续使用现有静态品牌字面和 `session.principal?.companyName` 数据流；前端 mock 仅替换其现有公司名字面量；真实实例公司名仍由 Organization 拥有的 `company_profile` 单例和现有公司资料设置页维护。测试采用现有 Vitest 挂载夹具，先红后绿，不修改后端、OpenAPI、迁移或历史验收证据。

**Tech Stack:** Vue 3.5, TypeScript 5.9, Pinia, Element Plus, Vitest 3, Playwright 1.62, Vite 7, pnpm 10.

## Global Constraints

- 只修改本计划 `Changed Files Tracking` 列出的文件；发现额外文件需求必须暂停并写 `Plan Adjustment`，等待确认后再改。
- 严格按 TDD：先写失败测试，运行并确认因旧品牌而失败；再写最小实现；最后复跑确认 GREEN。
- 品牌展示名固定为“菁禾包装”；公司法定名称固定为“佛山市菁禾包装科技有限公司”。不得把两者混用，也不得把 `HRMS`、`HR` 或“人力资源”当成旧品牌一并删除或改写。
- 禁止全局替换单字“澄”。`宋一澄` 是合成人名，必须保留；只替换明确的“澄明”品牌字面量及两个品牌标识中的单字 `澄`。
- 不新增统一品牌常量、品牌配置、主题系统、i18n 框架或未来多公司/多品牌抽象。当前是单公司实例，YAGNI。
- 不改 `/v1/me.company_name`、`company_profile` 表、`GET/PATCH /v1/system/company-profile`、OpenAPI、生成客户端、路由、能力、字段档位或数据库迁移。
- 不手工修改 `frontend/dist`；它是被 Git 忽略的构建产物，由 `VITE_API_MODE=http` 构建重新生成。
- 不修改 `docs/implementation/v24/18-mcp-acceptance/evidence/**` 或历史计划中的旧品牌字符。历史验收快照不是运行时品牌来源，改写会伪造历史证据。
- 当前工作树在 `main` 且有无关未提交改动。执行 Coding 前必须按 `superpowers:using-git-worktrees` 建立隔离 worktree，分支使用 `codex/` 前缀，例如 `codex/jinghe-packaging-brand-copy`；新 worktree 从当前 `main@7f44709d` 创建，不带入无关改动。
- 执行时若工作树未被 Git 忽略，先按 worktree 技能验证 `.worktrees/` 的忽略状态；本仓库已确认 `.worktrees/` 被 `.gitignore` 忽略。
- V2.7 不要求 `pnpm gate:all`。执行受影响前端测试、typecheck、lint、build、文案/单公司审计和最小浏览器闭环；未执行项写 `NOT RUN`，前置缺失写 `BLOCKED`，失败写 `FAIL`。
- 每个任务结束提交一次，使用 `git add` 明确列出本任务文件，禁止 `git add -A`，避免把既有无关后端改动带入提交。
- 若实例 `company_profile.name` 仍含旧品牌，只能通过现有公司资料设置页更新并产生审计记录；不得用迁移、seed 或直接写表方式变更生产数据。

---

## 1. Goal

### 本次修改目标

1. 将登录页的静态品牌标识从 `澄` / `澄明 HR` 改为 `菁` / `菁禾包装 HR`。
2. 将应用壳层的侧栏品牌、页头品牌和页脚品牌改为“菁禾包装”版本。
3. 将前端 mock 演示公司名 `澄明科技（上海）有限公司` 全部改为法定全称 `佛山市菁禾包装科技有限公司`，覆盖当前用户、组织树、授权锚点、报表筛选/标题/行数据。
4. 同步更新受影响的报表演示测试夹具组织根节点为法定全称。
5. 增加品牌文案回归测试，确保旧品牌不回到登录页和壳层，同时明确保护合成人名。

### 不包含内容

- 不新增品牌管理页面、品牌字段、logo 上传、主题切换或多品牌/多租户能力。
- 不修改真实实例的 `company_profile` 结构、迁移、备份或数据；本地 SQLite 当前值为 `Synthetic Company`，不含旧品牌。
- 不修改 favicon、标题 `HRMS · 人事工作台`、`meta description`、包名、Cookie 名、审计事件名、API 字段或后端类名。
- 不修改历史验收证据、历史计划、ZIP 包、构建产物或 `backups/`。
- 不修改 `宋一澄` 等合成人名，也不做单字“澄”的全局替换。
- 不重构 `LoginView`、`AppShell`、mock adapter、报表页或测试基础设施。
- 不运行未受影响的 backend、OpenAPI、capability、arch 或迁移门禁。

### 成功标准

- 未登录 `/login` 显示 `菁`、`菁禾包装 HR`，不再显示 `澄明`。
- 登录后侧栏显示 `菁`、`菁禾包装 HR`，页头显示 `菁禾包装 · 人力资源`，页脚显示 `菁禾包装 HRMS`。
- 登录后公司副标题继续来自 `session.principal?.companyName`，缺失时仍回退到 `HRMS`。
- mock 登录后当前用户公司名、组织树根节点、授权锚点、薪酬成本报表筛选/标题/行数据、组织人数报表副标题均使用法定全称 `佛山市菁禾包装科技有限公司`。
- `frontend/src` 和 `frontend/tests` 中不再有 `澄明`；品牌标识单字 `澄` 也不再出现在登录页和 AppShell；`宋一澄` 仍保留。
- 受影响 Vitest、typecheck、lint、copy audit、single-company audit 和 HTTP production build 通过；浏览器闭环仅在合法 mock/真实栈前置可用时声明 `PASS`。

---

## 2. Current Understanding

### 当前实现方式

- `frontend/src/views/LoginView.vue` 是未登录页，模板第 106 行硬编码单字标识 `澄`，第 108 行硬编码品牌 `澄明 HR`，第 109 行使用 `companyLabel` 显示公司名。
- `LoginView.vue` 的 `companyLabel` 为 `session.principal?.companyName ?? 'HRMS'`；登录页通常是匿名状态，因此副标题在未登录时回退为 `HRMS`。
- `frontend/src/layouts/AppShell.vue` 是登录后共享壳层，模板第 298/300/346/406 行分别硬编码 `澄`、`澄明 HR`、`澄明科技 · 人力资源`、`澄明科技 HRMS`。
- `AppShell.vue` 的侧栏公司副标题使用同一 `companyLabel`，数据来自 `session.principal?.companyName`。
- `frontend/src/stores/session.ts` 保存 `principal`；`frontend/src/api/http.ts` 从 `/v1/me` 的 `company_name` 映射为 `Principal.companyName`。
- `backend/app/Modules/IAM/Http/Controllers/MeController.php` 通过 Organization 的 `CompanyProfileReader` 读取 `company_profile.name` 并返回 `company_name`；后端没有旧品牌字面量。
- `frontend/src/mocks/adapter.ts` 在 mock 模式使用独立的合成数据：`PRINCIPAL.companyName`、`ORG.company.name`、授权锚点、报表筛选和报表行均含 `澄明科技（上海）有限公司`。mock adapter 不读取后端 `company_profile`。
- `frontend/tests/unit/ReportingWorkspace.spec.ts` 的 `ORG_UNITS` 以 `澄明科技` 作为根节点标签，供报表页和公告组织选择测试使用。
- 登录页和 AppShell 当前没有品牌文案测试；`LoginView.spec.ts` 只覆盖表单和登录行为，`shellMenu.spec.ts` 只覆盖菜单展开、导航和权限展示。

### 数据流 / 调用链

```text
未登录：
LoginView.vue
  -> 静态品牌字面量（澄 / 澄明 HR）
  -> companyLabel（匿名时 HRMS）

真实登录后：
GET /v1/me
  -> MeController.companyName()
  -> Organization CompanyProfileReader.current()
  -> company_profile.name
  -> frontend/src/api/http.ts -> Principal.companyName
  -> Pinia session.principal
  -> AppShell companyLabel / LoginView companyLabel

mock 模式：
VITE_API_MODE=mock
  -> frontend/src/mocks/adapter.ts
  -> PRINCIPAL / ORG / reportFor / bindings
  -> Pinia session.principal 和 mock 报表数据
```

### 已确认的影响范围

- 直接影响：
  - `frontend/src/views/LoginView.vue`
  - `frontend/src/layouts/AppShell.vue`
  - `frontend/src/mocks/adapter.ts`
  - `frontend/tests/unit/LoginView.spec.ts`
  - `frontend/tests/unit/shellMenu.spec.ts`
  - `frontend/tests/unit/ReportingWorkspace.spec.ts`
- 关联检查：
  - `AccountSecurityPage.vue` 和 `platform/api/account.ts` 继续消费 `/v1/me.company_name`，不需要品牌硬编码修改。
  - `SettingsCompanyTab.vue` / `/v1/system/company-profile` 是真实公司名维护入口，不新增逻辑。
  - `frontend/src/styles/main.css` 的品牌容器尺寸与截断规则需要浏览器检查，但预计不需要改 CSS。
- 确认无需修改：
  - 后端 PHP、OpenAPI、生成客户端、数据库迁移和 `company_profile` 表。
  - favicon、`frontend/index.html`、router document title、package/Cookie 技术标识。
  - 后端 `backend/config/app.php` 和 `backend/.env.example`（产品名 `FactoryHR`，不是“澄明”）。
  - 历史验收 evidence 和历史计划文档。
  - `宋一澄` 合成人名。

### 与需求文字一致 / 不一致点

- 一致：旧品牌字面量只在前端源码、mock/测试夹具和历史证据中出现。
- 不一致：真实公司名并非源码常量，而是单例数据库数据。本次不改数据库；只替换代码中的演示字面量，并在验证中核验实例 `company_profile.name`。
- 不一致：品牌有 `澄明 HR`、`澄明科技 · 人力资源`、`澄明科技 HRMS`、`澄明科技（上海）有限公司` 和单字标识 `澄` 多种形态；本计划分别按其语义替换，不能用一个全局字符串替换。

---

## 3. Implementation Steps

### Step 0: 建立隔离工作区并确认基线

#### Target

- Worktree: `.worktrees/jinghe-packaging-brand-copy`
- Branch: `codex/jinghe-packaging-brand-copy`
- Repository: `D:\\code\\ai\\factoryHR`

#### Current Behavior

当前在 `main`，且有两个与本需求无关的已修改 PHP 文件：
- `backend/app/Modules/Platform/Demo/Services/DemoSeeder.php`
- `backend/app/Modules/Platform/Migration/Adapters/DatabaseMigrationTarget.php`

#### Change

- 先按 `using-git-worktrees` 的 Step 0 检查 GIT_DIR/GIT_COMMON，确认当前不是 linked worktree。
- 在隔离 worktree 中从 `main@7f44709d` 创建 `codex/jinghe-packaging-brand-copy`，不携带无关改动。
- 在 worktree 中确认 `git status --short` 干净，并记录基线：
  - `frontend/src/views/LoginView.vue`
  - `frontend/src/layouts/AppShell.vue`
  - `frontend/src/mocks/adapter.ts`
  - 三个测试文件
- 先跑一次针对性基线测试，只作为基线记录，不当作本次通过证据：

```bash
pnpm --dir frontend exec vitest run tests/unit/LoginView.spec.ts tests/unit/shellMenu.spec.ts tests/unit/ReportingWorkspace.spec.ts
```

#### Reason

避免把现有无关后端改动带入本次品牌提交，并确认执行起点是干净的主线代码。

#### Risk

- 若 worktree 创建或依赖安装失败，不能开始修改；必须先报告 `BLOCKED`。
- 如果执行环境不允许创建 worktree，应暂停并请求用户决定是否接受在 `main` 原地执行；不能默认绕过该技能的前置要求。

#### Verification

- `git rev-parse --git-dir` 与 `git rev-parse --git-common-dir` 在 worktree 中显示不同路径。
- `git branch --show-current` 返回 `codex/jinghe-packaging-brand-copy`。
- `git status --short` 无输出。
- 基线测试结果如实记录到 Execution Log；若基线已有失败，先报告，不归因于本需求。

---

### Step 1: 登录页品牌文案 TDD

#### Target

- Modify: `frontend/tests/unit/LoginView.spec.ts`
- Modify: `frontend/src/views/LoginView.vue`
- Component: `LoginView`, `.login-brand__mark`, `.login-brand__name`

#### Current Behavior

登录页模板固定显示 `澄` 和 `澄明 HR`，测试没有任何品牌断言。

#### Change

在 `frontend/tests/unit/LoginView.spec.ts` 的 `describe('password-only login page', ...)` 内新增一个独立测试，先断言目标品牌：

```ts
it('uses the Jinghe Packaging brand on the anonymous login screen', async () => {
  const { wrapper } = await mountLogin()

  expect(wrapper.get('.login-brand__mark').text()).toBe('菁')
  expect(wrapper.get('.login-brand__name').text()).toBe('菁禾包装 HR')
  expect(wrapper.text()).not.toContain('澄明')
})
```

运行测试，观察失败原因是当前仍为 `澄` / `澄明 HR`：

```bash
pnpm --dir frontend exec vitest run tests/unit/LoginView.spec.ts -t 'uses the Jinghe Packaging brand on the anonymous login screen'
```

Expected RED:
- `expected '澄' to be '菁'`，或
- `expected '澄明 HR' to be '菁禾包装 HR'`。

实现最小改动，只改模板字面量：
- `.login-brand__mark` 文本：`菁`
- `.login-brand__name` 文本：`菁禾包装 HR`

不改 `companyLabel`、登录逻辑、MFA 逻辑或任何 CSS。

#### Reason

登录页是未登录用户看到的第一品牌面，必须和其余新品牌一致。

#### Risk

`菁禾包装 HR` 比 `澄明 HR` 更长；需要浏览器确认 360px 与桌面下没有溢出。单字标识仍只有 1 个字，保持现有 40px 方形容器。

#### Verification

- RED 结果与上述断言匹配，记录到 Execution Log。
- GREEN：

```bash
pnpm --dir frontend exec vitest run tests/unit/LoginView.spec.ts
```

Expected: `PASS`，且没有测试错误或 unhandled rejection。

---

### Step 2: 应用壳层品牌文案 TDD

#### Target

- Modify: `frontend/tests/unit/shellMenu.spec.ts`
- Modify: `frontend/src/layouts/AppShell.vue`
- Component: `AppShell`

#### Current Behavior

侧栏品牌为 `澄` / `澄明 HR`，页头为 `澄明科技 · 人力资源`，页脚为 `澄明科技 HRMS`；现有测试只验证菜单行为。

#### Change

在 `frontend/tests/unit/shellMenu.spec.ts` 的 `describe('V1.1 expandable shell menu', ...)` 内新增独立品牌测试：

```ts
it('renders the Jinghe Packaging brand across the sidebar, topbar and footer', async () => {
  const wrapper = await mountShell()

  expect(wrapper.get('.sidebar__mark').text()).toBe('菁')
  expect(wrapper.get('.sidebar__name').text()).toBe('菁禾包装 HR')
  expect(wrapper.get('.topbar__eyebrow').text()).toBe('菁禾包装 · 人力资源')
  expect(wrapper.get('footer.app-footer').text()).toContain('菁禾包装 HRMS')
  expect(wrapper.text()).not.toContain('澄明')
})
```

运行测试，观察 RED：

```bash
pnpm --dir frontend exec vitest run tests/unit/shellMenu.spec.ts -t 'renders the Jinghe Packaging brand across the sidebar, topbar and footer'
```

Expected RED: `.sidebar__mark` 仍为 `澄`，或 `.sidebar__name`、页头、页脚文本仍含 `澄明`。

实现最小改动：
- `AppShell.vue` 第 298 行 `澄` → `菁`
- 第 300 行 `澄明 HR` → `菁禾包装 HR`
- 第 346 行 `澄明科技 · 人力资源` → `菁禾包装 · 人力资源`
- 第 406 行 `澄明科技 HRMS` → `菁禾包装 HRMS`

不改 `companyLabel`、路由、菜单、权限、状态或 CSS。

#### Reason

AppShell 是所有登录后页面共享的唯一壳层，四处旧品牌字面量必须同时替换，否则不同页面会出现品牌不一致。

#### Risk

侧栏是固定宽度容器；`菁禾包装 HR` 更长，必须检查展开态和折叠态。现有 `.sidebar__brand-copy` 已有 `min-width: 0`，但没有 `text-overflow`，浏览器检查将确认是否需要后续独立布局修复；本步骤不提前改 CSS。

#### Verification

- RED 结果与品牌断言匹配。
- GREEN：

```bash
pnpm --dir frontend exec vitest run tests/unit/shellMenu.spec.ts
```

Expected: `PASS`。

---

### Step 3: mock 演示公司名与报表演示夹具 TDD

#### Target

- Modify: `frontend/src/mocks/adapter.ts`
- Modify: `frontend/tests/unit/ReportingWorkspace.spec.ts`
- Data owners:
  - `PRINCIPAL.companyName`
  - `ORG.company.name`
  - `bindings()[].anchorName`
  - `PAYROLL_COST` report filter
  - `reportFor()` subtitle and row `legal_entity`
- Test fixture: `ORG_UNITS`

#### Current Behavior

mock 中共有 10 处 `澄明科技（上海）有限公司`，分别出现在当前用户、组织树、授权锚点、报表筛选、报表标题和报表行；`ReportingWorkspace.spec.ts` 根组织仍为 `澄明科技`。

#### Change

先给 mock 输出增加回归测试。为了保持测试职责清晰，在 `frontend/tests/unit/ReportingWorkspace.spec.ts` 的现有报表测试中增加对报表请求和结果的品牌断言，不改生产组件：

```ts
it('uses the Jinghe Packaging demo company in mock-facing report data', async () => {
  const { createMockAdapter } = await import('@/mocks/adapter')
  const adapter = createMockAdapter({ delay: 0 })

  const session = await adapter.auth.login({ username: 'admin@demo.example', password: 'Demo!2026' })
  expect(session.authenticated).toBe(true)
  expect(session.principal?.companyName).toBe('佛山市菁禾包装科技有限公司')

  const organizations = await adapter.organization.getOrgTree('2026-11-23')
  expect(organizations[0]?.name).toBe('佛山市菁禾包装科技有限公司')

  const report = await adapter.reporting.runReport('PAYROLL_COST', {})
  expect(report.subtitle).toContain('佛山市菁禾包装科技有限公司')
  expect(report.rows[0]?.legal_entity).toBe('佛山市菁禾包装科技有限公司')
})
```

> `ApiAdapter.OrganizationApi.getOrgTree(asOf: string): Promise<OrgNode[]>` 和 `ApiAdapter.ReportingApi.runReport(code: string, filters: Record<string, string>): Promise<ReportResult>` 是当前真实签名，测试必须按此调用，不新增 mock 方法。

同时把 `ORG_UNITS` 根节点改为：

```ts
const ORG_UNITS: OrgUnitOption[] = [
  { id: 1, parentId: null, name: '佛山市菁禾包装科技有限公司', label: '佛山市菁禾包装科技有限公司' },
  { id: 12, parentId: 1, name: '人力资源部', label: '　人力资源部' },
]
```

运行 RED：

```bash
pnpm --dir frontend exec vitest run tests/unit/ReportingWorkspace.spec.ts -t 'uses the Jinghe Packaging demo company in mock-facing report data'
```

Expected RED: mock 仍返回 `澄明科技（上海）有限公司`。

实现最小替换：
- `frontend/src/mocks/adapter.ts` 中所有 `澄明科技（上海）有限公司` → `佛山市菁禾包装科技有限公司`
- `frontend/tests/unit/ReportingWorkspace.spec.ts` 中 `澄明科技` → `佛山市菁禾包装科技有限公司`
- 明确不修改 `宋一澄` 的 7 处出现。

替换后应复核 mock 的每一处数据语义：
1. `PRINCIPAL.companyName`：新公司名
2. `ORG.company.name`：新公司名
3. `bindings()[1].anchorName`：新公司名
4. `PAYROLL_COST` filter options：新公司名
5. `reportFor('PAYROLL_COST').subtitle`：新公司名
6. 四个 `legal_entity` 报表行：新公司名
7. `reportFor()` 默认 HEADCOUNT subtitle：新公司名

#### Reason

mock 是本地开发、Playwright mock suite 和测试的演示数据源，不经过后端 `company_profile`；如果不替换，注册页/组织树/报表仍会出现旧品牌。

#### Risk

- 用单字 `澄` 全局替换会误伤 `宋一澄`，必须按完整字符串替换。
- 测试必须使用真实契约 `organization.getOrgTree(asOf)` 与 `reporting.runReport(code, filters)`；不得为了测试新增 mock 方法或生产 seam。
- mock 数据量大，容易遗漏报表行；用精确的 `rg -n '澄明'` 和计数检查兜底。

#### Verification

- RED 结果由旧 mock 公司名引起。
- GREEN：

```bash
pnpm --dir frontend exec vitest run tests/unit/ReportingWorkspace.spec.ts
```

Expected: `PASS`。

额外静态检查：

```bash
rg -n '澄明' frontend/src/mocks/adapter.ts frontend/tests/unit/ReportingWorkspace.spec.ts
```

Expected: 无输出。

```bash
rg -n '宋一澄' frontend/src/mocks/adapter.ts
```

Expected: 7 处仍存在，证明没有误改人名。

---

### Step 4: 残留扫描、全量前端验证和真实公司资料核验

#### Target

- Modify: `docs/superpowers/plans/2026-12-04-brand-copy-jinghe-packaging-implementation-plan.md`
- Verification only: 前端源码/测试、现有公司资料设置入口、实例 `company_profile.name`
- No production code expected in this step.

#### Current Behavior

源码与 mock 替换后，仍可能残留历史证据中的旧品牌；这些不属于运行时。实例 SQLite 当前 `company_profile.name = Synthetic Company`。

#### Change

更新本计划的 `Changed Files Tracking` 和 `Execution Log`，记录实际修改与验证结果。执行以下检查：

1. 源码残留扫描：

```bash
rg -n '澄明' frontend/src frontend/tests
```

Expected: 无输出。

2. 单字标识残留扫描：

```bash
rg -n 'aria-hidden="true">澄<' frontend/src/views/LoginView.vue frontend/src/layouts/AppShell.vue
```

Expected: 无输出。

3. 合成人名保护：

```bash
rg -n '宋一澄' frontend/src/mocks/adapter.ts
```

Expected: 7 处仍存在。

4. 受影响单测：

```bash
pnpm --dir frontend exec vitest run tests/unit/LoginView.spec.ts tests/unit/shellMenu.spec.ts tests/unit/ReportingWorkspace.spec.ts
```

Expected: `PASS`。

5. 全量前端单测：

```bash
pnpm test:unit
```

Expected: `PASS`；如出现已存在且可复现的基线失败，必须记录为 `FAIL` 并区分基线，不能写成 PASS。

6. 静态门禁：

```bash
pnpm typecheck
pnpm lint
pnpm copy:check
pnpm single-company:check
```

Expected: 全部 `PASS`；失败时保留原始输出并修复本需求导致的问题。

7. HTTP 生产构建：

```powershell
$env:VITE_API_MODE='http'
pnpm --dir frontend build
Remove-Item Env:VITE_API_MODE
```

Expected: `PASS`，不得出现 mock adapter 泄漏到生产构建。

8. 旧品牌在构建产物中不存在：

```bash
rg -n '澄明|aria-hidden="true">澄<' frontend/dist/assets
```

Expected: 无输出；构建产物的文件名为 hash，不手工编辑。

9. 实例公司资料只读核验：

```powershell
Set-Location backend
..\\.tools\\php\\php.exe -r "`$pdo = new PDO('sqlite:database/database.sqlite'); `$row = `$pdo->query('select name from company_profile order by id limit 1')->fetch(PDO::FETCH_ASSOC); echo json_encode(`$row, JSON_UNESCAPED_UNICODE), PHP_EOL;"
```

Expected: 当前本地值 `Synthetic Company`，不含旧品牌。若其他真实实例仍显示旧品牌，通过现有 `/system/settings?tab=company` 页面修改并审计；不直接写数据库。

10. 浏览器闭环：
- mock 模式：`pnpm --dir frontend test:e2e -- smoke.spec.ts a11y.spec.ts`，至少确认登录页与登录后壳层品牌。
- 真实栈：若已有合法 `HRMS_DEMO_PASSWORD` 和已登录 session，运行最小 `settings-workspace.spec.ts` 或冒烟流程，确认 `/v1/me.company_name` 展示真实公司名；没有凭据时记 `BLOCKED`。

#### Reason

完成需求不等于只让单测变绿；还要证明没有遗漏旧品牌、没有误改人名、没有影响生产构建和单公司约束。

#### Risk

- 全量前端单测可能包含与本需求无关的既有失败；必须用基线对照，不得把失败归因于品牌改动。
- 真实浏览器需要运行中的服务和凭据；没有时只能如实标 `BLOCKED`。
- `frontend/dist` 被 Git 忽略，不能用 `git status` 证明构建结果；必须用 grep 和构建 exit code 证明。

#### Verification

- 上述 1–9 命令的真实输出写入 `Execution Log`。
- 浏览器状态按实际结果记录 `PASS`、`FAIL` 或 `BLOCKED`。
- 如有功能回归，只修复本计划范围内的品牌文案问题，不扩大为布局/路由重构。

---

## 4. Changed Files Tracking

| File | Action | Change |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-12-04-brand-copy-jinghe-packaging-implementation-plan.md` | Add | 正式执行计划、实际变更清单、验证结果和未执行项记录。 |
| `frontend/tests/unit/LoginView.spec.ts` | Modify | 增加匿名登录页 `菁`、`菁禾包装 HR` 且不含 `澄明` 的回归断言。 |
| `frontend/src/views/LoginView.vue` | Modify | 登录页单字标识 `澄` → `菁`，品牌名 `澄明 HR` → `菁禾包装 HR`。 |
| `frontend/tests/unit/shellMenu.spec.ts` | Modify | 增加侧栏、页头、页脚 `菁禾包装` 品牌回归断言。 |
| `frontend/src/layouts/AppShell.vue` | Modify | 替换壳层四处静态品牌文案为 `菁`、`菁禾包装 HR`、`菁禾包装 · 人力资源`、`菁禾包装 HRMS`。 |
| `frontend/tests/unit/ReportingWorkspace.spec.ts` | Modify | 增加 mock 登录/组织/报表法定全称回归，组织根节点夹具改为 `佛山市菁禾包装科技有限公司`。 |
| `frontend/src/mocks/adapter.ts` | Modify | 10 处旧公司名替换为 `佛山市菁禾包装科技有限公司`，保留 7 处合成人名 `宋一澄`。 |

执行规则：每修改上述任一文件，必须更新对应行的状态；若执行需要新增文件，先写入 `Plan Adjustment` 并暂停，等待确认。

---

## 5. Verification Checklist

### Main flow

- [x] 未登录 `/login` 的源码与品牌回归测试确认 `菁` 和 `菁禾包装 HR`。
- [x] 登录后侧栏、页头和页脚的品牌回归测试通过。
- [x] mock 登录、组织树根节点和报表数据法定全称回归测试通过。
- [x] `/v1/me.company_name`、`company_profile` 和对应 API 文件未改动；真实实例读取核验为 BLOCKED。

### Related flows

- [ ] 登录、MFA、权限跳转、菜单展开/折叠、通知 badge 和账户菜单行为不变。
- [x] 账号安全相关测试 12/12 通过，相关代码未改。
- [x] 设置工作区测试通过，设置页和后端能力写入路径未改。
- [ ] 报表页的法人筛选、报表副标题、报表行和组织选择器使用新 mock 公司名。
- [x] `宋一澄` 仍为 7 处。

### Edge cases

- [ ] 360px 和桌面宽度下登录页品牌名不溢出、不遮挡表单。
- [ ] 侧栏展开/折叠和 960px 移动导航下 `菁禾包装 HR` 可读。
- [ ] `session.principal?.companyName` 缺失时仍回退到 `HRMS`，不出现空标签或旧品牌。
- [ ] 只替换完整“澄明”字面量；任何单字“澄”替换都必须有明确品牌上下文。
- [ ] 历史验收证据和 `docs/superpowers/plans` 中的旧记录不被改写。

### Test

- [x] Step 1 RED 和 GREEN 均记录。
- [x] Step 2 RED 和 GREEN 均记录。
- [x] Step 3 RED 和 GREEN 均记录。
- [x] 品牌目标测试、shellMenu 9/9、ReportingWorkspace 15/15 通过；LoginView 仅有既有 `/forbidden` 基线失败。
- [x] 全量前端 Vitest 记录为 FAIL：923/939 通过，16 个无关既有失败。

### Build

- [x] `$env:VITE_API_MODE='http'; pnpm --dir frontend build` 通过。
- [x] 构建后 `rg -n '澄明' frontend/dist/assets` 无输出。
- [x] dist 由构建生成，未手工编辑。

### Lint

- [x] `pnpm lint` 通过。
- [x] `pnpm copy:check` 通过。
- [x] `pnpm single-company:check` 通过。

### Typecheck

- [x] `pnpm typecheck` 通过。

### Browser / Real stack

- [ ] mock Playwright 壳层检查 BLOCKED：登录页 axe 通过，其余请求因 mock/dev 代理失败；用户要求停止全量测试。
- [ ] 真实栈核验 BLOCKED：缺少 HRMS_DEMO_PASSWORD、DEMO_SEED_PASSWORD 和登录态。
- [x] 未执行项均记录为 BLOCKED 或 FAIL，未写成 PASS。

---

## 6. Execution Log

### Step 0 Completed

Modified:
- None. Created isolated worktree `D:\code\ai\factoryHR\.worktrees\jinghe-packaging-brand-copy` on `codex/jinghe-packaging-brand-copy` at `7f44709d`.

Changes:
- Installed locked frontend dependencies with `pnpm install --frozen-lockfile`.
- Baseline targeted run: `LoginView.spec.ts`, `shellMenu.spec.ts`, `ReportingWorkspace.spec.ts`.

Reason:
- Keep unrelated main-worktree backend changes out of this brand change.

Verification:
- Worktree clean before coding; branch and base recorded.
- Baseline: 26 passed, 1 failed. Existing failure: `LoginView.spec.ts > lands on the first granted menu page when no redirect is requested` expected `/account` but routed to `/forbidden`. This same failure appeared after the brand change.

### Step 1 Completed

Modified:
- `frontend/tests/unit/LoginView.spec.ts`
- `frontend/src/views/LoginView.vue`

Changes:
- Added anonymous login brand regression test.
- Replaced login mark `澄` with `菁` and brand `澄明 HR` with `菁禾包装 HR`.

Reason:
- Align the first unauthenticated brand surface with the approved brand.

Verification:
- RED: `expected '澄' to be '菁'`.
- GREEN target: 1 passed.
- Full `LoginView.spec.ts`: new brand test passed; only the pre-existing `/forbidden` test failed.
- Committed as `7115e4a9`.

### Step 2 Completed

Modified:
- `frontend/tests/unit/shellMenu.spec.ts`
- `frontend/src/layouts/AppShell.vue`

Changes:
- Added shell brand regression test.
- Replaced sidebar mark/name, topbar eyebrow and footer brand copy.

Reason:
- All authenticated pages share this shell, so old and new brands must not coexist.

Verification:
- RED: `expected '澄' to be '菁'`.
- GREEN target: 1 passed.
- Full `shellMenu.spec.ts`: 9/9 passed.
- Committed as `456febc1`.

### Step 3 Completed

Modified:
- `frontend/tests/unit/ReportingWorkspace.spec.ts`
- `frontend/src/mocks/adapter.ts`

Changes:
- Added mock login/org tree/report legal-name regression test.
- Updated `ORG_UNITS` root to the legal company name.
- Replaced all 10 old company-name occurrences with `佛山市菁禾包装科技有限公司`.
- Kept all 7 `宋一澄` occurrences unchanged.

Reason:
- Mock mode does not read backend `company_profile`; its separate company data must match the approved legal name.

Verification:
- First test draft had an invalid `LoginResult` assertion; aligned it with the existing discriminated result before implementation.
- RED: `expected '澄明科技（上海）有限公司' to be '佛山市菁禾包装科技有限公司'`.
- GREEN target: 1 passed.
- Full `ReportingWorkspace.spec.ts`: 15/15 passed.
- Committed as `5d1dd6cc`.

### Step 4 Completed

Modified:
- `docs/superpowers/plans/2026-12-04-brand-copy-jinghe-packaging-implementation-plan.md`

Changes:
- Recorded actual changed files, real verification results, baseline-only failures and blocked environment checks.

Verification:
- Production source has no `澄明`; two remaining matches are negative assertions in the new tests.
- No old single-character brand mark remains in `LoginView.vue` or `AppShell.vue`.
- `宋一澄` remains 7 times.
- Targeted three-file run: 29 passed, 1 failed; the failure is the same pre-existing `LoginView` `/forbidden` baseline failure.
- Account security/settings related tests: 21/21 passed.
- `pnpm typecheck`: PASS.
- `pnpm lint`: PASS.
- `pnpm copy:check`: PASS (`ok: true`).
- `pnpm single-company:check`: PASS (`ok: true`).
- HTTP production build: PASS.
- `frontend/dist/assets`: no `澄明` or old `澄` mark; new brand strings present in HTTP build.
- Company-profile SQLite read-only check: BLOCKED. Fresh worktree has no ignored local DB schema/table.
- Real-stack browser check: BLOCKED. No `HRMS_DEMO_PASSWORD`, `DEMO_SEED_PASSWORD` or saved auth state.
- Mock Playwright attempt: first login-page axe check passed; remaining runs failed because the launched mock/dev web server still proxied `/v1` requests and received socket hangups. Stopped after user instruction not to run full testing. Not claimed as PASS.
- User explicitly cancelled full-suite verification; no additional full run was started after that instruction.
- Full frontend Vitest previously ran once: 134 files, 923/939 tests passed, 8 files/16 tests failed on unrelated existing action-manifest, contract-template, role/permission-registry and module-boundary assertions.

---

## 7. Plan Adjustment

None.

If execution discovers an additional file, a wrong assumption, or a larger scope, stop before editing and append:
- 原计划
- 新发现
- 为什么需要调整
- 新增修改范围
- 等待确认
