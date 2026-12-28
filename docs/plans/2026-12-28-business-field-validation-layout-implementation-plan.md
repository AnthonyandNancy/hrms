# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** `IMPLEMENTATION COMPLETE — BUG-0225 CLOSED; GATE:ALL NOT RUN`

**Feature:** `BUG-0225` — `BusinessField` 校验错误纵向占位

**Goal:** 让共享表单字段中的 Element Plus 校验错误进入正常布局流，从根因上消除错误提示与后续字段标签或控件的重叠，并以真实浏览器几何断言固化回归保护。

**Architecture:** 保留 Element Plus 作为字段错误的唯一渲染和可访问性所有者，不新增错误组件或状态。只调整 `BusinessField` 作用域内错误节点的布局方式和后续字段高度计算，使 CSS Grid、纵向 flex 和抽屉滚动容器根据错误实际换行高度自动扩展。

**Tech Stack:** Vue 3.5、TypeScript 5.9、Element Plus 2.14.8、Vitest 3、Playwright 1.62、pnpm。

## Global Constraints

- 只修复 R27 当前唯一仍复现的 `BUG-0225`；不重新处理已关闭的 `BUG-0224/0226/0227/0228/0229`。
- 不修改后端、数据库、OpenAPI、IAM、权限、工资或业务状态机。
- 不修改员工、部门、岗位、合同等业务页面来补偿共享字段布局。
- 不恢复自定义字段错误节点，不增加全局 `.el-*` reset。
- 不使用固定 `min-height`、固定错误高度或固定 `margin-bottom`。
- 必须遵循 TDD：先添加真实浏览器几何回归并观察其因重叠而失败，再实现最小 CSS 修复。
- 真实浏览器未执行时只能记为 `NOT RUN`，不能由类型检查、lint、构建或 `pnpm gate:all` 推定为 PASS。
- 关闭 `BUG-0225` 不等于系统最终 ACCEPTED；R27 中尚未执行的完整正面闭环继续保留为 `NOT RUN`。
- 不改写 R27 历史结论；验证完成后追加新轮次证据和关闭记录。
- 不创建 git commit；只有用户在后续明确要求时才提交。

---

## 1. Goal

### 1.1 本次修改目标

1. 将 `BusinessField` 中的 Element Plus 错误节点从绝对定位悬浮改为正常流内容，让字段高度包含错误文字及其换行高度。
2. 在桌面和窄屏下消除短错误、长错误与后续字段 label/control 的交集。
3. 覆盖两列员工字段组和单列 `BusinessForm`，同时覆盖带 `help` 文本的字段。
4. 增加持续存在的真实 Chromium 几何回归，不能只断言错误文字存在或只有一个错误节点。

### 1.2 不包含

- 不调整任何字段标签、控件宽度、字段顺序或表单列数。
- 不改变 Element Plus 校验规则、服务端字段错误映射、错误文案或提交逻辑。
- 不增加新的共享表单抽象、错误中心或布局组件。
- 不重构 `BusinessForm`、`FormDrawer`、`FormDialog`、`SearchField` 或业务表单。
- 不运行或补齐 R27 中所有 `NOT RUN` 的正面业务矩阵，也不据此宣称系统最终 ACCEPTED。

### 1.3 成功标准

1. 员工建档空表单提交后仍只有 5 个字段错误，每项只有一个 `role=alert`。
2. 每个错误节点完全位于所属 `.business-field` 的矩形内。
3. 错误节点与任意字段的 label、控件或帮助文本不存在正面积矩形交集。
4. 工资长错误在窄屏换行后会把后续“工作地点”等字段完整下移，不能发生 25px 或其他数值的重叠。
5. 单列表单中的长服务端错误和 `help` 文本均可见且不重叠。
6. 错误清除后字段高度恢复，不留下固定空白。
7. 定向 Vitest、真实 Playwright、TypeScript、ESLint、production build 通过；若进入提交，`pnpm gate:all` 通过。

---

## 2. Current Understanding

### 2.1 当前实现方式

- `frontend/src/shared/ui/BusinessForm.vue:102` 使用 CSS Grid 排列字段，行高由网格项的内容高度决定。
- `frontend/src/shared/ui/BusinessField.vue:26` 把 `error` 传给真实 `el-form-item`，Element Plus 是唯一错误节点所有者。
- Element Plus 2.14.8 默认使用 `.el-form-item.is-error .el-form-item__error` 的绝对定位规则，错误节点的 `position: absolute` 使其不参与字段高度计算。
- `BusinessField.vue:44` 已把 `.el-form-item__content` 设为纵向 flex，并让控件和帮助文本正常撑开高度；缺口只在错误节点仍是绝对定位。
- `frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue:211` 的本地校验写入 5 个字段错误，其中工资金额错误较长。
- `EmployeeCreateDrawer.vue:456` 的员工字段组使用两列网格和 10px 行间距，`EmployeeCreateDrawer.vue:473` 又把 `.el-form-item` 的默认底部 margin 清零。网格看不到绝对定位错误的高度，因此错误覆盖后续行。
- `BusinessForm.vue:141` 在表单自身宽度不超过 759px 时切换为单列；部门 `FormDrawer` 默认宽 640px，因此部门抽屉在 1920px 与 640px 视口下均为单列，适合作为单列回归场景。员工内部的 `.employee-drawer__group` 独立保持两列，适合作为两列回归场景。

### 2.2 调用链和数据流

1. 用户点击“新建员工”或表单保存。
2. `EmployeeCreateDrawer.validate()` 生成本地 `fieldErrors`；服务端 422 也由 `applyError()` 映射到同一状态。
3. `BusinessField :error` 把值传给 Element Plus `el-form-item`。
4. Element Plus 更新校验状态，并渲染唯一 `.el-form-item__error[role=alert]`。
5. `BusinessField` 的纵向 flex 和外围 Grid 负责尺寸；当前错误节点脱离该尺寸计算。
6. 用户和辅助技术消费错误文字，布局容器消费字段高度；本缺陷不涉及业务数据持久化。

### 2.3 已确认影响范围

- 当前有 94 个源文件实例化 `BusinessField`，共享修复会在所有 `:error` 使用点生效。
- 高风险位置是已经把 `.el-form-item` 设为 `margin-bottom: 0` 的紧凑网格、两列字段组和同时带 `help + error` 的字段。
- 错误进入正常流后，错误出现时字段和后续内容会向下移动；这是预期行为，应由 FormDrawer/FormDialog 的 body 滚动承接。
- 当前单元测试 `frontend/tests/unit/sharedUiPrimitives.spec.ts:671` 已保护“一个字段只有一个错误节点”，但无法在 jsdom 中证明实际矩形不相交。
- `frontend/tests/e2e/real/form-search-conformance.spec.ts` 是现有真实 Chromium 几何测试入口，适合复用真实应用、认证和证据输出。

### 2.4 根因结论

问题不是缺少某个页面的间距，而是 `BusinessField` 未让其唯一错误节点参与字段高度计算。固定增加 margin 只能偶然覆盖当前短文案，无法可靠覆盖长文案、换行、响应式布局或帮助文本；正确修复是让错误成为正常流内容。

### 2.5 与需求及方案文档对齐

| 来源 | 约束 | 本计划落点 |
| --- | --- | --- |
| R27 §5.2 | 每项只能有一个错误来源；短/长提示、两列/单列均不得重叠；至少一组真实浏览器几何断言 | Step 1、Step 2、Step 3、Step 5 |
| `docs/05-ui-guidelines.md` §1、§6、§7 | 业务表单必须使用 `BusinessForm + BusinessField`；错误靠近字段；错误使用文字、边框和 `aria-invalid`；不得全局重置 `.el-*` internals | 保留 Element Plus 的唯一错误节点；只增加 `BusinessField` 作用域内的直接子节点规则 |
| ADR-0041 | `BusinessField` 继续提供真实 `prop/rules/error/span/help` 契约 | 不修改组件 props、emits、模板或调用接口 |
| V2.6 共享 UI 原语计划 | 优先修复共享原语；保持真实 `ElFormItem`；禁止逐页重复补偿 | 只改 `BusinessField`，不修改任何业务表单布局 |
| AGENTS 规则 14 | Element Plus 是唯一 UI 库；不增加第二组件库或全局重置 | 复用 Element Plus 错误节点和现有设计 token，不增加依赖 |

---

## 3. Implementation Steps

### Step 1

#### Target

- 文件：`frontend/tests/e2e/real/form-search-conformance.spec.ts`
- 模块：真实浏览器表单布局回归
- Component：`BusinessField`、`EmployeeCreateDrawer`、`DepartmentFormDrawer`

#### Current Behavior

现有真实浏览器测试验证控件宽度、列数和横向溢出，但没有校验 `.el-form-item__error` 是否位于自身字段矩形内，也没有检测错误与后续字段 label/control 的纵向碰撞。

#### Change

1. 在 Playwright 类型导入中增加 `Locator`：

```ts
import { expect, test, type Locator, type Page } from '@playwright/test'
```

2. 在现有 `fieldGeometry()` 后增加几何辅助函数。该函数返回每个错误的位置、是否位于所属字段内，以及与字段 label、控件和 help 的碰撞：

```ts
async function validationGeometry(dialog: Locator) {
  return dialog.evaluate((root) => {
    const fields = Array.from(root.querySelectorAll<HTMLElement>('.business-field'))
    const errors = Array.from(
      root.querySelectorAll<HTMLElement>('.business-field .el-form-item__error'),
    )

    return errors.map((error) => {
      const owner = error.closest<HTMLElement>('.business-field')
      if (owner === null) throw new Error('validation error is not owned by BusinessField')

      const asRect = (rect: DOMRect) => ({
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      })
      const errorRect = error.getBoundingClientRect()
      const ownerRect = owner.getBoundingClientRect()
      const peers = fields.flatMap((field) => {
        const label = field.querySelector<HTMLElement>('.el-form-item__label')
        const content = field.querySelector<HTMLElement>('.el-form-item__content')
        const children = content
          ? Array.from(content.children).filter(
              (node): node is HTMLElement =>
                node instanceof HTMLElement &&
                !node.classList.contains('el-form-item__error'),
            )
          : []
        return [...(label === null ? [] : [label]), ...children]
      })

      const collisions = peers.flatMap((peer) => {
        const peerRect = peer.getBoundingClientRect()
        const horizontal =
          Math.min(errorRect.right, peerRect.right) - Math.max(errorRect.left, peerRect.left)
        const vertical =
          Math.min(errorRect.bottom, peerRect.bottom) - Math.max(errorRect.top, peerRect.top)

        return horizontal > 0.5 && vertical > 0.5
          ? [{
              className: peer.className,
              text: peer.textContent?.trim() ?? '',
              horizontal,
              vertical,
              rect: asRect(peerRect),
            }]
          : []
      })

      return {
        text: error.textContent?.trim() ?? '',
        errorRect: asRect(errorRect),
        ownerRect: asRect(ownerRect),
        insideOwner:
          errorRect.top >= ownerRect.top - 0.5 &&
          errorRect.bottom <= ownerRect.bottom + 0.5 &&
          errorRect.left >= ownerRect.left - 0.5 &&
          errorRect.right <= ownerRect.right + 0.5,
        collisions,
      }
    })
  })
}
```

3. 增加员工空表单几何测试。复用现有真实员工页面，在两个视口分别执行，证明两列字段组中的短错误和工资长错误均参与布局：

```ts
test('employee field errors reserve vertical space at desktop and narrow widths', async ({ page }) => {
  const evidence: unknown[] = []

  for (const width of [1920, 640] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/hr/employees')
    await page.getByTestId('employee-create').click()

    const dialog = page.getByRole('dialog', { name: '新建员工' })
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog.locator('.el-form-item__error')).toHaveCount(5)
    await expect(dialog.locator('.el-form-item__error').first()).toBeVisible()

    const columns = await dialog
      .locator('.employee-drawer__group')
      .first()
      .evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length)
    expect(columns).toBe(2)

    const geometry = await validationGeometry(dialog)
    expect(geometry).toHaveLength(5)
    expect(geometry.filter(({ insideOwner }) => !insideOwner)).toEqual([])
    expect(geometry.flatMap(({ collisions }) => collisions)).toEqual([])

    const salaryError = geometry.find(({ text }) => text.includes('工资金额'))
    expect(salaryError).toBeDefined()
    expect(salaryError?.text.length).toBeGreaterThan(20)

    evidence.push({ width, columns, geometry })
    if (width === 640) {
      await dialog.getByTestId('employee-salary-yuan').scrollIntoViewIfNeeded()
      await test.info().attach('employee-form-validation.png', {
        body: await dialog.screenshot(),
        contentType: 'image/png',
      })
    }
  }

  await test.info().attach('employee-form-geometry.json', {
    body: JSON.stringify(evidence, null, 2),
    contentType: 'application/json',
  })
})
```

4. 增加单列表单几何测试。拦截部门创建请求并返回合成 422，不写入数据库；把错误放在带 help 的“部门失效日期”字段上：

```ts
test('a long server error and help text reserve vertical space in a one-column form', async ({ page }) => {
  const evidence: unknown[] = []

  await page.route('**/v1/departments', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 'VALIDATION_FAILED',
        message: '提交内容未通过校验',
        data: {
          fields: {
            valid_to: [
              '该日期不能早于当前组织有效期，且不能把仍有有效任职成员的部门直接关闭；请先完成人员调整并核对历史记录。',
            ],
          },
        },
        request_id: 'SYNTH-BUG-0225-422',
      }),
    })
  })

  for (const width of [1920, 640] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/hr/departments')
    await page.getByTestId('department-create').click()

    const dialog = page.getByTestId('department-form-drawer')
    await dialog.getByTestId('department-name').fill('合成验证部门')
    await dialog.getByTestId('department-code').fill(`SYN-0225-${width}`)
    await dialog.getByTestId('department-save').click()
    const field = dialog.getByTestId('field-error-valid-to')
    await expect(field.locator('.el-form-item__error')).toHaveCount(1)
    await expect(field.locator('.el-form-item__error')).toContainText('仍有有效任职成员')
    await expect(field.locator('.business-field__help')).toBeVisible()

    const columns = await dialog
      .locator('.business-form__grid')
      .evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length)
    expect(columns).toBe(1)

    const geometry = await validationGeometry(dialog)
    expect(geometry).toHaveLength(1)
    expect(geometry[0]?.insideOwner).toBe(true)
    expect(geometry[0]?.collisions).toEqual([])
    expect(geometry[0]?.text).toContain('仍有有效任职成员')

    evidence.push({ width, columns, geometry })
    if (width === 640) {
      await field.scrollIntoViewIfNeeded()
      await test.info().attach('department-form-validation.png', {
        body: await dialog.screenshot(),
        contentType: 'image/png',
      })
    }
  }

  await test.info().attach('department-single-column-geometry.json', {
    body: JSON.stringify(evidence, null, 2),
    contentType: 'application/json',
  })
})
```

#### Reason

这是唯一能证明浏览器实际矩形不相交的测试层。当前 jsdom 单测只能证明错误节点数量，无法发现 2px、3px 或 25px 的视觉重叠。员工场景覆盖真实两列网格和长短错误；部门场景用浏览器拦截的合成 422 载荷覆盖单列表单和 `help + error` 的组件渲染。该合成响应只作为几何夹具，不作为真实后端校验或业务闭环 PASS 的证据；真实本地员工校验流程仍覆盖组件到页面的完整浏览器调用链。

#### Risk

- 最多只拦截精确的 `POST /v1/departments`；其他请求必须 `continue()`。
- 测试使用合成名称、编号和请求编号，不创建或修改业务数据。
- 元素位置应在 Element Plus 错误进入动画稳定后测量；`toHaveCount(5)`/`toHaveCount(1)` 之后直接读取几何即可，若动画仍导致亚像素变化，允许的容差不超过 `0.5px`。
- 合成 422 只证明真实浏览器中的单列错误布局；报告必须明确其来源，不得写成真实部门 API 校验结果。

#### Verification

执行：

```bash
cd frontend
pnpm exec playwright test --config playwright.real.config.ts tests/e2e/real/form-search-conformance.spec.ts
```

运行前必须具备真实前端、后端和合成演示身份，并设置 `HRMS_DEMO_PASSWORD` 或 `DEMO_SEED_PASSWORD`。该 spec 在凭证缺失时会跳过整个 describe；跳过只能记为 `NOT RUN`，不能作为 TDD RED。

期望：当前未修复代码下，新增用例因为错误节点不在所属字段矩形内或存在正面积碰撞而失败。失败不能来自未登录、找不到按钮、后端未启动或断言超时。

---

### Step 2

#### Target

- 文件：`frontend/src/shared/ui/BusinessField.vue`
- Component：`BusinessField`
- CSS 选择器：`.business-field > :deep(.el-form-item__content > .el-form-item__error)`

#### Current Behavior

Element Plus 的 `.el-form-item__error` 使用 `position: absolute`，不贡献高度。`BusinessField` 没有覆盖该定位，导致内容区和外围 Grid 都按无错误的字段高度计算。

#### Change

在 `BusinessField.vue` 的 scoped style 中，内容区规则后增加仅作用于字段直接错误子节点的规则：

```css
.business-field > :deep(.el-form-item__content > .el-form-item__error) {
  position: static;
  width: 100%;
  max-width: 100%;
  min-width: 0;
}
```

不修改 template、props、emits、Element Plus `:error` 绑定或错误插槽。

#### Reason

正常流节点会按真实文字高度参与纵向 flex 尺寸计算；字段高度增加后，CSS Grid 自动扩展当前行，并把后续字段下移。长错误无论换几行都按内容撑开，不需要猜测固定高度。直接子代选择器把影响限制在 `BusinessField` 自己的错误节点，不覆盖全局或嵌套表单。

#### Risk

- 错误出现时表单会纵向增长，这是目标行为；需要确认滚动仍由 FormDrawer/FormDialog body 承担。
- 不增加固定高度，因此不同文案和视口的字段高度可以不同。
- Element Plus 仍唯一拥有 `role=alert`、错误状态和错误文案，不会重新引入双份错误。

#### Verification

重新运行：

```bash
cd frontend
pnpm exec playwright test --config playwright.real.config.ts tests/e2e/real/form-search-conformance.spec.ts
```

期望：两个新增几何用例 PASS；每个错误的 `insideOwner=true` 且 `collisions=[]`。

---

### Step 3

#### Target

- 文件：`frontend/tests/unit/sharedUiPrimitives.spec.ts`
- Component：`BusinessField`
- 现有测试：`renders one accessible error for a shared business field`

#### Current Behavior

生产组件已由 Step 2 修复，共享字段仍由 Element Plus 渲染唯一 `.el-form-item__error[role=alert]`。

#### Change

不增加 jsdom 几何测试，也不修改断言。运行现有共享组件测试，确认布局 CSS 修复没有改变单一错误所有者、文本、`role=alert` 或对自定义 `.business-field__error` 的禁止约束。

#### Reason

几何断言必须运行在真实浏览器；jsdom 没有完整布局引擎，无法可靠证明矩形碰撞。现有 Vitest 继续负责错误的 DOM 和可访问性语义。

#### Risk

无生产代码变化。若现有单测失败，说明 CSS 修复意外改变了模板或错误所有者，必须停止并更新计划，不能用放宽测试解决。

#### Verification

```bash
cd frontend
pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts
```

期望：全部 PASS，尤其 `el-form-item__error` 数量仍为 1、`role=alert` 数量仍为 1。

---

### Step 4

#### Target

- 模块：前端共享表单、员工建档、部门抽屉
- 文件：无新增修改
- 验证入口：真实 Playwright、TypeScript、ESLint、Vite production build

#### Current Behavior

共享 CSS 修复已生效，尚未完成关联上下文和工程门禁验证。

#### Change

依次验证：

1. 员工空表单在 1920px 与 640px 下的五个错误。
2. 单列表单携带 `help + error` 的长合成 422 字段错误载荷。
3. 清除错误后字段高度恢复，不保留错误空行。
4. 抽屉内容只在 body 内纵向滚动，页脚仍可见，页面和抽屉没有横向溢出。
5. 不修改任何业务页面或调用方样式。

#### Reason

`BusinessField` 被 94 个源文件复用。修复必须依靠共享布局规则自然工作，不能只为员工页打补丁；回归验证应覆盖高风险的网格、单列、help 和滚动组合。

#### Risk

若某个调用方仍依赖固定高度或绝对定位补偿，测试可能暴露新的布局问题。发现影响范围扩大时必须暂停，填写 Plan Adjustment，等待确认后再改计划外文件。

#### Verification

```bash
cd frontend
pnpm exec playwright test --config playwright.real.config.ts tests/e2e/real/form-search-conformance.spec.ts
pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts
pnpm typecheck
pnpm lint
VITE_API_MODE=http pnpm run build
```

期望：新增 BUG-0225 真实浏览器用例、共享组件单测、typecheck、lint 和 build 通过。若完整 conformance spec 的非目标用例在进入错误布局路径前因既有身份/数据基线失败，必须单独记录为未通过，不得修改无关用例或把完整 spec 宣称为 PASS。真实浏览器若因凭证或运行环境缺失而无法执行，必须记为 `NOT RUN`。

---

### Step 5

#### Target

- 文件：`docs/testing/后台管理系统全量测试与缺陷审计报告.md`
- 文件：`docs/testing/evidence/R28_20261228_business-field-validation/employee-form-geometry.json`
- 文件：`docs/testing/evidence/R28_20261228_business-field-validation/department-single-column-geometry.json`
- 文件：`docs/testing/evidence/R28_20261228_business-field-validation/employee-form-validation.png`
- 文件：`docs/testing/evidence/R28_20261228_business-field-validation/department-form-validation.png`

#### Current Behavior

R27 正确记录 `BUG-0225` 在部署 `542170b4` 上仍复现。当前代码修复和新增自动化还没有形成新的审计结论。

#### Change

1. 从真实 Playwright 的通过运行中保存两个几何附件及对应截图，归并到上述 R28 证据目录。
2. 在报告末尾追加新的权威 R28 段落，记录：
   - 本次代码提交身份；
   - 执行的命令和真实结果；
   - 1920px 与 640px 的五组员工错误几何；
   - 单列表单 `help + error` 几何；
   - 五组原 R27 碰撞均已消除；
   - `BUG-0225` 的关闭结论；
   - 仍未执行的 R27 `NOT RUN` 范围继续为 `NOT RUN`。
3. 保留 R27 及其之前全部原文，不改写为 PASS，不删除旧证据。
4. 不把系统最终状态改成 ACCEPTED；本次只关闭当前唯一已知 P3 缺陷。
5. 更新本计划 `Changed Files Tracking` 和 `Execution Log`。

#### Reason

规则 17 要求关闭缺陷使用真实正向和负向证据，旧的门禁 PASS 或代码存在不能替代本轮浏览器验证。追加新轮次既保留可追溯历史，也明确本次关闭依据。

#### Risk

- 证据必须来自已包含修复的前端构建，不能拿 R27 旧部署截图充当 R28 结果。
- 如果真实浏览器检查未执行，新报告只能记录 `NOT RUN`，不能关闭 `BUG-0225`。
- 报告不得暗示完整正面矩阵已经通过。

#### Verification

最终证据文件中的每条结论都能回指到本轮命令、几何 JSON 或截图；`BUG-0225` 仅在所有 `insideOwner=true` 且 `collisions=[]` 的真实浏览器断言通过后关闭。

若本轮需要提交代码，执行仓库规则要求的完整门禁：

```bash
cd D:\code\ai\factoryHR
pnpm gate:all
```

期望：退出码为 0。该结果只证明工程回归门禁通过，不能代替真实浏览器几何结果。

---

## 4. Changed Files Tracking

| File | Action | Reason |
| --- | --- | --- |
| `docs/plans/2026-12-28-business-field-validation-layout-implementation-plan.md` | Add | 固化并回填 BUG-0225 的执行、调整、实际改动、验证和证据结果 |
| `frontend/tests/e2e/real/form-search-conformance.spec.ts` | Modify | 增加员工两列和部门单列真实浏览器几何、清空恢复及溢出回归 |
| `frontend/src/shared/ui/BusinessField.vue` | Modify | 将 Element Plus 唯一错误节点改为正常流并参与字段高度计算 |
| `docs/testing/evidence/R28_20261228_business-field-validation/employee-form-geometry.json` | Add | 保存员工桌面和窄屏错误几何证据 |
| `docs/testing/evidence/R28_20261228_business-field-validation/department-single-column-geometry.json` | Add | 保存单列表单及 help 文本组合的几何证据 |
| `docs/testing/evidence/R28_20261228_business-field-validation/employee-form-validation.png` | Add | 保存员工错误提示无重叠的浏览器截图 |
| `docs/testing/evidence/R28_20261228_business-field-validation/department-form-validation.png` | Add | 保存单列长错误和 help 无重叠的浏览器截图 |
| `docs/testing/后台管理系统全量测试与缺陷审计报告.md` | Modify | 新增 R28 真实浏览器证据并关闭 BUG-0225，同时保留系统 NOT ACCEPTED 与未覆盖边界 |

执行过程中每实际修改一个文件都必须更新本表。实际 diff 与本表不一致时，必须先填写 Plan Adjustment。

---

## 5. Verification Checklist

- [x] **TDD RED：** 新真实浏览器测试在当前实现下失败，失败原因确为错误节点超出所属字段或与后续字段相交。
- [x] **主流程：** 员工建档空表单提交仍只产生 5 个错误，每项只有一个 `role=alert`。
- [x] **长错误：** 工资错误在 1920px 和 640px 下完整换行，错误位于自身字段内且不与任何 label、control 或 help 相交。
- [x] **两列布局：** 员工两列字段组在错误出现后行高由内容自动撑开，后续字段整体下移。
- [x] **单列布局：** 部门单列表单中的长合成 422 字段错误不覆盖其他字段。
- [x] **help + error：** “部门失效日期”的帮助文本和错误文本同时可见且不重叠。
- [x] **清除状态：** 错误清空后字段高度恢复，不留下固定错误空行。
- [x] **滚动和溢出：** 抽屉 body 承担纵向增长，页脚保持可用，页面和抽屉无横向溢出。
- [x] **单一错误所有者：** `sharedUiPrimitives.spec.ts` 仍证明只有一个 `.el-form-item__error` 和一个 `role=alert`，不存在自定义重复错误。
- [x] **真实浏览器：** Playwright real spec 的定向运行 PASS，并保留几何 JSON 和截图。
- [x] **Test：** 定向 Vitest PASS。
- [x] **Typecheck：** `pnpm typecheck` PASS。
- [x] **Lint：** `pnpm lint` PASS。
- [x] **Build：** `VITE_API_MODE=http pnpm --dir frontend run build` PASS。
- [ ] **Full gate：** 若进行提交，`pnpm gate:all` PASS；未执行时如实记为 `NOT RUN`。
- [x] **Evidence：** R28 只追加、不改写 R27，且明确系统级 `NOT RUN` 范围没有被宣称为 PASS。

---

## Plan Adjustment

- 原计划：使用既有 Playwright 真实栈运行新增几何回归，然后执行完整 conformance spec、Vitest、typecheck、lint 和 build。
- 新发现：
  - 新回归必须使用管理员存储会话才能看到员工/部门创建入口；默认 `demo.hr` 会话看不到这些按钮。
  - 合成 422 会产生浏览器资源错误日志，测试只在请求 URL 精确为 `/v1/departments` 且状态为 422 时排除该预期日志。
  - `getComputedStyle(...).gridTemplateColumns` 对 `repeat(2, ...)` 不能按空格计数；改为读取第一行字段的实际左右坐标。
  - production build 必须设置仓库规定的 `VITE_API_MODE=http`。
  - 完整 `form-search-conformance.spec.ts` 在当前本地身份/数据基线上为 8 passed、6 failed、1 skipped；新增两条回归均通过，失败发生在前置入口/既有选择器断言，不来自本次 CSS。
- 为什么需要调整：上述均是测试执行环境和夹具细节，不改变产品范围、验收目标或目标文件。
- 新增修改范围：无。所有改动仍限于计划已列文件。
- 状态：已执行，无范围扩大；未通过的完整 spec 与未运行的 `gate:all` 均按 `NOT RUN`/FAIL 如实记录，没有宣称为 PASS。

---

## Execution Log

当前状态：`IMPLEMENTATION COMPLETE — BUG-0225 CLOSED; GATE:ALL NOT RUN`

### Step 1 Completed

Modified:

- `frontend/tests/e2e/real/form-search-conformance.spec.ts`

Changes:

- 增加员工两列、部门单列、长错误与 `help + error` 的真实 Chromium 几何回归。
- 使用管理员存储会话；只对精确的合成 `/v1/departments` 422 资源日志做测试级隔离。
- 用字段实际坐标计算渲染列数，并保存几何 JSON 与 640px 截图附件。

Reason:

- 证明错误矩形实际位于所属字段内，而不是只断言错误节点存在。

Verification:

- 修复前 RED：员工 5 个错误全部 `insideOwner=false`，工资错误与后续控件发生 28px 纵向交集；部门错误 `insideOwner=false`。

### Step 2 Completed

Modified:

- `frontend/src/shared/ui/BusinessField.vue`

Changes:

- 将 `BusinessField` 根元素的直接 Element Plus 错误子节点改为正常流，限制宽度且不设置固定高度。

Reason:

- 让错误文字及其换行自然参与字段高度，由 Grid 自动推动后续字段。

Verification:

- 定向真实 Playwright：2/2 PASS；员工与部门场景在 1920px、640px 下均 `insideOwner=true` 且 `collisions=[]`。

### Step 3 Completed

Modified:

- 无

Changes:

- 保留既有共享组件单元测试，不向 jsdom 添加不可信的几何断言。

Reason:

- 真实浏览器负责 Layout，Vitest 继续保护单错误来源和无障碍语义。

Verification:

- `sharedUiPrimitives.spec.ts`：53/53 PASS。

### Step 4 Completed

Modified:

- `frontend/tests/e2e/real/form-search-conformance.spec.ts`（补充清除状态与溢出断言）

Changes:

- 验证错误清除并重新打开后字段高度恢复。
- 验证员工和部门抽屉 body 以及 document 无横向溢出。

Reason:

- 正常流错误会增加高度，必须证明滚动容器承接变化且不留下固定空白。

Verification:

- 定向真实 Playwright：2/2 PASS，最终附件已保存。
- `pnpm typecheck`：PASS。
- `pnpm lint`：PASS。
- `VITE_API_MODE=http pnpm run build`：PASS，仅有既有大 chunk 提示。
- 完整 conformance spec：8 passed、6 failed、1 skipped，不记为 PASS；新增 BUG-0225 回归均通过。

### Step 5 Completed

Modified:

- `docs/testing/evidence/R28_20261228_business-field-validation/employee-form-geometry.json`
- `docs/testing/evidence/R28_20261228_business-field-validation/department-single-column-geometry.json`
- `docs/testing/evidence/R28_20261228_business-field-validation/employee-form-validation.png`
- `docs/testing/evidence/R28_20261228_business-field-validation/department-form-validation.png`
- `docs/testing/后台管理系统全量测试与缺陷审计报告.md`
- `docs/plans/2026-12-28-business-field-validation-layout-implementation-plan.md`

Changes:

- 保存最终 Playwright 几何附件与截图。
- 在报告顶部新增 R28 关闭记录，保留 R27 原文。
- 更新本计划实际改动、验证清单和执行日志。

Reason:

- 按证据驱动规则关闭当前唯一开放缺陷，同时保留系统级 `NOT RUN` 边界。

Verification:

- 员工：2 个视口共 10 个错误，`insideOwner` 全为 true，碰撞数 0。
- 部门：2 个视口共 2 个错误，`insideOwner` 全为 true，碰撞数 0。
- R28 明确记录真实浏览器结果、合成 422 边界、完整 spec 未全绿及 `pnpm gate:all` 为 `NOT RUN`。
