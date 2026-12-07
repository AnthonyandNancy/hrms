# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Feature:** 页面业务权限新增后刷新不可见缺陷修复

**Goal:** 修复“页面与权限 → 更改权限 → 新增权限项”在无效表单下产生零操作权限项、由前端静默删除后仍返回成功的问题；确保提交意图、服务端快照和刷新后的列表三者一致。

**Architecture:** 保持现有全量快照 PUT 契约和 IAM 单一写路径不变。创建模式在弹窗和父组件两层拒绝零操作意图；保存成功后以重新 GET 的节点快照为权威，确认目标权限项和操作确实存在后才关闭弹窗并提示成功。编辑模式“移除最后一个操作”的既有删除/退役语义保持不变。

**Tech Stack:** Vue 3.5.46、TypeScript 5.9.3、Pinia 3.0.4、Element Plus 2.14.8、Vitest 3.2.7、Playwright 1.62.1、Laravel 13.43.0、PHP 8.4、PHPUnit 12.5.45。

**Baseline:** `818c133fc3cf3e821856303b8210333c2ae570f4`

**Status:** Execution completed. Final verification results are recorded in the Execution Result; awaiting review.

---

## Global Constraints

- 只修改本计划列出的文件；不进行额外重构、不提前抽象未来能力、不改变 IAM 架构。
- 必须 TDD where practical：先写失败测试并运行，确认 RED 后写最小实现，再运行目标测试转绿。
- 保持全量快照 PUT 的既有语义：权限项不出现在 `permissions` 数组中表示移除/退役；创建路径必须保证新项带有至少一个操作，不能把“创建失败”伪装成“未出现”。
- 不得修改后端 API、OpenAPI、数据库迁移、生成物、权限评估器、角色授权写路径或业务算法。
- 不得回退工作区已有的页面标题显示修改，包括 `frontend/tests/unit/systemPageUiPermissionsView.spec.ts` 中未提交的标题断言。
- 编辑模式允许清空操作以沿用现有影响预览和退役流程；创建模式至少需要一个非空操作键。
- 未执行的检查记录为 `NOT RUN`，失败记录为 `FAIL`，不得把未执行检查写成 `PASS`。
- 执行过程中若发现影响范围扩大、原计划不准确或需要修改额外生产文件，必须暂停并提交 Plan Adjustment，等待确认后继续。

---

## 1. Goal

### 1.1 本次修改目标

1. 创建权限项时，权限键不能为空，且至少需要一个有效操作键。
2. 弹窗校验失败时保持打开并展示字段错误，不发出 PUT。
3. 父组件增加创建模式的最终防线，防止绕过弹窗后提交零操作项。
4. PUT 成功后先刷新当前节点权限列表，确认目标权限项及本次操作真实存在；缺失时保持弹窗打开并显示错误，不再提示成功。
5. 用前端单元测试和后端 API 往返测试锁定“创建后刷新仍可见”的验收标准。

### 1.2 不包含内容

- 不重做“从当前节点已登记控件中选择权限项”的候选选择交互。
- 不新增 item-level 权限 CRUD 接口。
- 不修改后端 `PageUiPermissionService`、控制器、路由、OpenAPI 或数据库。
- 不修改角色授权树、会话权限投影、页面导航、菜单或任何 capability 语义。
- 不修复全量快照保存时可能把其他已配置项的有效文案重新写成 override 的既有副作用。
- 不改变编辑模式删除最后一个操作时的既有退役/影响预览行为。
- 不修改全量快照中“缺席即移除”的序列化规则。

### 1.3 成功标准

1. 创建时只填写权限键、不填写操作键，保存不会发出 PUT，弹窗保持打开并显示“新增权限项至少需要一个操作键”类错误。
2. 创建有效权限项后，PUT 请求包含目标 `permission_key` 与操作；保存后当前列表立即出现该项，浏览器刷新后仍存在。
3. 若 PUT 返回成功但重新 GET 的列表不包含目标项，弹窗不得关闭、不得提示保存成功，并显示可理解的错误。
4. 编辑已有权限项并移除最后一个操作时，原有影响预览和空快照提交行为保持通过。
5. 定向 Vitest、后端定向 PHPUnit、TypeScript typecheck、变更文件 ESLint 和前端 build 按计划通过；真实浏览器验证按环境执行并如实记录状态。

---

## 2. Current Understanding

### 2.1 当前实现方式

- 页面管理 `frontend/src/modules/platform/pages/SystemPagesPage.vue` 对目录、页面、详情和系统页统一渲染“更改权限”入口。
- 点击后路由进入 `/system/pages/:pageCode/permissions`，由 `frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue` 管理节点业务权限。
- 列表通过 `GET /v1/system/pages/{pageCode}/ui-permissions` 读取；后端 `PermissionAdminController::pageUiPermissions()` 调用 `PageUiPermissionService::show()`，读取 `iam_ui_permissions` 与当前目录版本。
- “新增权限项”弹窗由 `frontend/src/modules/platform/components/PageUiPermissionItemDialog.vue` 管理表单。
- 保存时，父组件 `snapshotWith()` 合并完整快照，`payloadFor()` 序列化为：
  `PUT /v1/system/pages/{pageCode}/ui-permissions`
- 后端 `PageUiPermissionService::replace()` 校验快照、保存 CUSTOM 行、推进目录版本并写审计。
- 当前父组件在 PUT 返回后立即提示成功、关闭弹窗，再调用 `load()`；没有验证刷新结果是否真的包含目标项。

### 2.2 涉及模块

- `frontend/src/modules/platform/components/PageUiPermissionItemDialog.vue`
- `frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue`
- `frontend/tests/unit/systemPageUiPermissionsView.spec.ts`
- `backend/tests/Feature/IAM/V27PageUiPermissionApiTest.php`（仅测试）
- 只读关联：`PermissionAdminController`、`PageUiPermissionService`、`PageCatalogRepository`、角色授权树、会话权限投影、OpenAPI。

### 2.3 数据流 / 调用链

1. `SystemPagesPage.openPermissions(row)` → router → `SystemPageUiPermissionsView`。
2. 组件 GET `/v1/system/pages/{pageCode}/ui-permissions`。
3. `PageUiPermissionService::detail()` 返回权限项、操作、`catalog_version`。
4. 用户打开 `PageUiPermissionItemDialog`，填写权限键/名称/操作。
5. `PageUiPermissionItemDialog.input()` 过滤空操作键。
6. 父组件 `snapshotWith()` 生成完整权限项快照。
7. 父组件 `payloadFor()` 过滤掉没有已配置操作的权限项。
8. 后端把缺席项解释为未配置/退役，对剩余快照执行替换。
9. PUT 成功后前端刷新 GET，列表重新渲染。

### 2.4 已确认根因

- 创建弹窗不校验权限键和操作键。
- 用户只填写权限键/名称、不填写操作键时，`input().operations` 为 `[]`。
- `snapshotWith()` 仍生成新 CUSTOM 项，但 `payloadFor()` 因零操作而将其从 PUT 请求中静默删除。
- 后端收到的是一个合法的“旧快照/无变化/删除”请求并返回 200。
- 前端将 HTTP 200 等同于“新项创建成功”，关闭弹窗并刷新，列表自然不会出现新项。
- 已在真实部署前端复现：PUT 请求只包含原目录模板项，不含新权限键；弹窗关闭并提示保存成功，刷新后新项不存在。

### 2.5 已确认影响范围

- 受影响的是“节点业务权限配置”的前端创建意图和后置确认。
- 服务端已经具备正确行为：
  - CUSTOM 权限项可持久化并可通过 GET 回读。
  - 零操作权限项会按 `snapshotRules()` 返回 422。
  - 目录、页面、详情和系统页共用同一服务路径。
- 不涉及 capability 授予、角色页面、会话投影或导航。
- 工作区当前不干净；`frontend/tests/unit/systemPageUiPermissionsView.spec.ts` 已有未提交的页面标题断言，本次必须保留。

### 2.6 需求文档与现有代码差异

- 逐步修订文档要求新增权限项时“从当前节点已登记的真实控件中选择权限项，再选择可用操作”；现有弹窗允许自由填写自定义权限键和操作。
- 这是既有交互差异，不是本次“保存后不显示”的直接根因。
- 本计划不扩大到候选选择器重构，只修复创建意图被静默丢弃及成功后置校验缺失。

---

## 3. Implementation Steps

### Step 1: 增加失败测试，锁定创建校验和保存后置条件

#### Target

- Modify: `frontend/tests/unit/systemPageUiPermissionsView.spec.ts`
- Test group: `system page UI permission administration`

#### Current Behavior

- 现有 CUSTOM 创建测试只断言 PUT 请求体，不模拟保存后的权威 GET，也不断言新行重新出现。
- 没有测试覆盖“只填权限键、不填操作键”。
- 没有测试覆盖“PUT 返回 200，但刷新列表缺少目标项”。

#### Change

保留当前文件中已有的 `visually-hidden` 标题断言，不删除或重排。

1. 扩展现有测试 `creates and saves a custom permission item with free-form key and operation rows`：

```ts
it('creates and saves a custom permission item with free-form key and operation rows', async () => {
  const created = {
    permission_key: 'synthetic.custom.ui',
    label: '自定义导出',
    kind: 'RESOURCE',
    origin: 'CUSTOM',
    responsibility: '导出合成数据',
    sort_order: 30,
    configured: true,
    operations: [
      { operation_key: 'export', label: '导出数据', configured: true, publication_state: 'ACTIVE', role_usage_count: 0 },
    ],
  }
  const persisted = {
    ...detail,
    catalog_version: 10,
    permissions: [...detail.permissions, created],
  }
  resource.get
    .mockResolvedValueOnce(detail)
    .mockImplementation(() => Promise.resolve(resource.put.mock.calls.length > 0 ? persisted : detail))
  resource.put.mockResolvedValue(persisted)

  const wrapper = mountView()
  await flushPromises()

  await wrapper.get('[data-testid="page-ui-permission-create"]').trigger('click')
  await flushPromises()
  await wrapper.get('[data-testid="page-ui-permission-key"]').setValue('synthetic.custom.ui')
  await wrapper.get('[data-testid="page-ui-permission-label"]').setValue('自定义导出')
  await wrapper.get('[data-testid="page-ui-permission-responsibility"]').setValue('导出合成数据')
  await wrapper.get('[data-testid="page-ui-permission-operation-add"]').trigger('click')
  await wrapper.get('[data-testid="page-ui-permission-operation-key-0"]').setValue('export')
  await wrapper.get('[data-testid="page-ui-permission-operation-label-0"]').setValue('导出数据')
  await wrapper.get('[data-testid="page-ui-permission-save"]').trigger('click')
  await flushPromises()

  expect(resource.put).toHaveBeenCalledWith('/v1/system/pages/hr-employees/ui-permissions', expect.objectContaining({
    permissions: expect.arrayContaining([
      expect.objectContaining({
        permission_key: 'synthetic.custom.ui',
        label: '自定义导出',
        operations: [
          expect.objectContaining({ operation_key: 'export', label: '导出数据' }),
        ],
      }),
    ]),
  }), expect.objectContaining({ idempotencyKey: expect.any(String) }))
  expect(wrapper.get('[data-testid="system-page-ui-permissions-table"]').text()).toContain('自定义导出')
  wrapper.unmount()
})
```

2. 新增“创建必须带权限键和操作键”的测试：

```ts
it('blocks creation until a permission key and operation key are supplied', async () => {
  const wrapper = mountView()
  await flushPromises()

  await wrapper.get('[data-testid="page-ui-permission-create"]').trigger('click')
  await flushPromises()
  await wrapper.get('[data-testid="page-ui-permission-save"]').trigger('click')
  await flushPromises()

  expect(resource.put).not.toHaveBeenCalled()
  expect(document.body.textContent ?? '').toContain('请输入权限键。')
  expect(document.body.textContent ?? '').toContain('新增权限项至少需要一个操作键。')

  await wrapper.get('[data-testid="page-ui-permission-key"]').setValue('synthetic.custom.ui')
  await wrapper.get('[data-testid="page-ui-permission-save"]').trigger('click')
  await flushPromises()

  expect(resource.put).not.toHaveBeenCalled()
  expect(wrapper.get('[data-testid="page-ui-permission-key"]').isVisible()).toBe(true)
  expect(document.body.textContent ?? '').toContain('新增权限项至少需要一个操作键。')
  wrapper.unmount()
})
```

3. 新增“刷新列表缺少目标项时不得静默成功”的测试：

```ts
it('keeps the create dialog open when the refreshed list omits the new item', async () => {
  resource.get.mockResolvedValue(detail)
  resource.put.mockResolvedValue({ ...detail, catalog_version: 10 })

  const wrapper = mountView()
  await flushPromises()

  await wrapper.get('[data-testid="page-ui-permission-create"]').trigger('click')
  await flushPromises()
  await wrapper.get('[data-testid="page-ui-permission-key"]').setValue('synthetic.custom.ui')
  await wrapper.get('[data-testid="page-ui-permission-label"]').setValue('自定义导出')
  await wrapper.get('[data-testid="page-ui-permission-operation-key-0"]').setValue('export')
  await wrapper.get('[data-testid="page-ui-permission-operation-label-0"]').setValue('导出数据')
  await wrapper.get('[data-testid="page-ui-permission-save"]').trigger('click')
  await flushPromises()

  expect(resource.put).toHaveBeenCalled()
  expect(wrapper.get('[data-testid="page-ui-permission-key"]').isVisible()).toBe(true)
  expect(document.body.textContent ?? '').toContain('刷新后的权限列表未包含目标权限项')
  expect(wrapper.get('[data-testid="system-page-ui-permissions-table"]').text()).not.toContain('自定义导出')
  wrapper.unmount()
})
```

#### Reason

先用测试锁定两个真实回归点：

- 无效创建不得产生 PUT。
- HTTP 200 不得被当作成功，必须以刷新后的列表包含目标项为成功条件。

现有有效创建测试改为有状态的 GET/PUT mock，覆盖“创建后刷新仍可见”的主验收路径。

#### Risk

- 测试使用 Element Plus Teleport 后的 DOM 文本，组件卸载后应清理弹窗；断言消息使用唯一文本，避免依赖 DOM 层级。
- 不修改现有删除最后一个操作的影响预览测试；它必须继续通过。
- `document.body.textContent` 可能包含其他残留消息；关键断言只使用本测试新增的唯一文本。
- 不删除当前文件中已有的标题可见性断言。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/systemPageUiPermissionsView.spec.ts
```

Expected RED:

- `blocks creation until a permission key and operation key are supplied` 失败，因为当前仍发出 PUT。
- `keeps the create dialog open when the refreshed list omits the new item` 失败，因为当前立即关闭弹窗。
- 其他既有测试保持通过；有效创建测试在正确 mock 下可先作为主流程回归基线通过或暴露出后置校验缺失。

---

### Step 2: 在弹窗中增加创建模式校验

#### Target

- Modify: `frontend/src/modules/platform/components/PageUiPermissionItemDialog.vue`
- Component: `PageUiPermissionItemDialog`
- Functions: `reset()`, `addOperation()`, `removeOperation()`, `confirm()`

#### Current Behavior

- `confirm()` 对 create/edit 直接 `emit('save', input())`。
- `input()` 会过滤空操作键。
- 表单没有本地错误状态，也没有字段级错误展示。
- 保存按钮只受 loading 状态控制。

#### Change

1. 在现有 `form` 后增加本地错误状态：

```ts
const formErrors = reactive<Record<string, string>>({})

function clearFormErrors(): void {
  for (const key of Object.keys(formErrors)) delete formErrors[key]
}
```

2. `reset()` 开始时清空错误，并在操作增删时清理操作错误：

```ts
function reset(): void {
  clearFormErrors()
  const item = props.item
  form.permission_key = item?.permission_key ?? ''
  form.label = item?.label ?? ''
  form.responsibility = item?.responsibility ?? ''
  form.sort_order = item?.sort_order ?? (props.candidates.length > 0 ? Math.max(...props.candidates.map((candidate) => candidate.sort_order), 0) + 10 : 10)
  const configured = item?.operations.filter((operation) => operation.configured).map((operation) => ({ operation_key: operation.operation_key, label: operation.label })) ?? []
  form.operations = configured.length > 0 ? configured : [{ operation_key: '', label: '' }]
}

function addOperation(): void {
  delete formErrors.operations
  form.operations.push({ operation_key: '', label: '' })
}

function removeOperation(index: number): void {
  delete formErrors.operations
  form.operations.splice(index, 1)
}
```

3. 增加仅针对创建模式的校验，并使用现有的 `input()` 结果判断有效操作：

```ts
function validateCreate(): boolean {
  clearFormErrors()
  if (form.permission_key.trim() === '') {
    formErrors.permission_key = '请输入权限键。'
  }
  if (input().operations.length === 0) {
    formErrors.operations = '新增权限项至少需要一个操作键。'
  }
  return Object.keys(formErrors).length === 0
}

function confirm(): void {
  if (props.mode === 'delete') {
    emit('delete')
    return
  }
  if (props.mode === 'create' && !validateCreate()) {
    return
  }
  emit('save', input())
}
```

4. 将错误绑定到现有 `BusinessField`：

```diff
-      <BusinessField label="权限项" prop="permission_key" help="权限键需在当前页面全局唯一；自定义项只控制前端显示，不产生后端能力。">
+      <BusinessField label="权限项" prop="permission_key" :error="formErrors.permission_key" help="权限键需在当前页面全局唯一；自定义项只控制前端显示，不产生后端能力。">
@@
-      <BusinessField label="操作" :span="2" help="操作键与中文名称保存为精确 permission_key + operation_key 对；编辑时键只读。">
+      <BusinessField label="操作" :span="2" :error="formErrors.operations" help="操作键与中文名称保存为精确 permission_key + operation_key 对；新增时至少填写一个操作键，编辑时键只读。">
```

#### Reason

在创建意图进入全量快照前阻止零操作项。复用 `BusinessField` 已有 `error` 能力和 `FormDialog` 提交流程，不引入第二套校验库或新抽象。

#### Risk

- 不能把校验应用到 edit 模式，否则会破坏“移除最后一个操作 → 影响预览 → 空快照退役”的既有行为。
- delete 模式继续走独立 `emit('delete')`，不经过创建校验。
- `input()` 已 trim 并过滤空操作键，因此“空白字符串”也会被正确视为无操作。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/systemPageUiPermissionsView.spec.ts
```

Expected:

- 创建校验测试转绿，PUT 不再发出。
- 刷新列表缺失目标项的测试仍为 RED，等待父组件后置校验。
- 现有删除最后一个操作的测试保持通过。

---

### Step 3: 在父组件增加创建防线和保存后置校验

#### Target

- Modify: `frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue`
- Function: `save(input: UiPermissionItemInput)`

#### Current Behavior

```ts
await resourcePut<PlatformRow>(...)
ElMessage.success('页面业务权限已保存。')
dialogMode.value = null
await load()
```

- PUT 返回 200 后立即关闭并提示成功。
- 不验证 `input.permission_key` 和本次操作是否出现在刷新后的 `permissions` 中。
- 零操作创建即使绕过弹窗校验，也会被 `payloadFor()` 静默过滤并得到 200。

#### Change

按以下逻辑替换 `save()` 的上半部分；`previewReduction()`、`permissionPairs()` 和 `payloadFor()` 不改：

```ts
async function save(input: UiPermissionItemInput): Promise<void> {
  const mode = dialogMode.value
  const intendedOperationKeys = input.operations
    .map((operation) => operation.operation_key)
    .filter((operationKey) => operationKey !== '')

  if (mode === 'create' && intendedOperationKeys.length === 0) {
    dialogError.value = '新增权限项至少需要一个有效操作。'
    return
  }

  dialogSaving.value = true
  dialogError.value = null
  impact.value = null
  try {
    const next = snapshotWith(input)
    const reduced = [...permissionPairs(catalogSnapshot.value)].some((pair) => !permissionPairs(next).has(pair))
    if (reduced && !await previewReduction(next)) return

    await resourcePut<PlatformRow>(
      `/v1/system/pages/${encodeURIComponent(props.pageCode)}/ui-permissions`,
      payloadFor(next),
      { idempotencyKey: nextIdempotencyKey(`page-ui-permission-${props.pageCode}`) },
    )

    await load()

    const shouldVerifyTarget = mode === 'create' || intendedOperationKeys.length > 0
    if (shouldVerifyTarget) {
      const saved = permissions.value.find((item) => item.permission_key === input.permission_key)
      const savedOperationKeys = new Set(
        saved?.operations
          .filter((operation) => operation.configured)
          .map((operation) => operation.operation_key) ?? [],
      )
      const targetMissing = saved === undefined
        || intendedOperationKeys.some((operationKey) => !savedOperationKeys.has(operationKey))

      if (targetMissing) {
        dialogError.value = '保存请求已完成，但刷新后的权限列表未包含目标权限项，请复核后重试。'
        return
      }
    }

    ElMessage.success('页面业务权限已保存。')
    dialogMode.value = null
  } catch (reason) {
    dialogError.value = errorCopy(reason)
  } finally {
    dialogSaving.value = false
  }
}
```

关键约束：

- `mode === 'edit'` 且操作列表为空时，`shouldVerifyTarget` 为 `false`，继续保留既有“删除最后一个操作”的退役流程。
- 只有刷新后的权威列表包含目标权限键和本次所有操作键时才显示成功。
- `payloadFor()` 的“零操作项不进入快照”规则不改，因为该规则同时承担编辑删除/退役语义。
- 本次仍只调用一次既有 PUT，不新增网络请求。

#### Reason

- 弹窗校验负责 UX，父层防线负责防止未来入口绕过弹窗。
- 刷新后的 GET 是用户实际看到的数据源；以它作为成功条件，而不是以 HTTP 200 作为创建成功证明。
- 区分 create 与 edit，保留全量快照的既有删除语义。

#### Risk

- `load()` 失败时 `permissions` 可能保留旧数据，目标校验会失败并保持弹窗打开；这是 fail-closed 行为，优于假成功。
- 如果列表有搜索筛选，目标项仍存在于未筛选的 `permissions` 中时校验会通过；筛选是否隐藏该行属于独立显示状态，不在本次修改范围。
- 若后端返回成功但刷新数据被缓存为旧值，弹窗保持打开并显示错误；需要按现有缓存策略另案处理，不能在本计划中绕过。
- 不检查权限项标签或排序的最终值，只验证创建/更新的身份和操作键是否生效，避免把服务端规范化文案误判为失败。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/systemPageUiPermissionsView.spec.ts
```

Expected PASS:

- 创建校验测试通过。
- 有效创建后刷新列表显示新项。
- 刷新列表缺少目标项时弹窗保持打开并显示错误。
- 编辑移除最后一个操作的影响预览测试继续通过。
- 现有加载、编辑、自定义来源展示测试继续通过。

---

### Step 4: 增加后端自定义权限 GET 往返回归断言

#### Target

- Modify: `backend/tests/Feature/IAM/V27PageUiPermissionApiTest.php`
- Test: `test_custom_ui_permission_item_can_be_created_read_updated_and_removed_with_role_revocation`

#### Current Behavior

- 该测试执行 CUSTOM 权限 PUT，并断言 PUT 响应和数据库行。
- 没有在创建后再次 GET，无法锁定“列表刷新回读”这一验收路径。
- 后端实现本身已经正确，因此这是回归契约测试，不是生产缺陷修复。

#### Change

在现有 `$this->assertDatabaseHas('iam_ui_permissions', [...])` 之后增加：

```php
$this->getJson('/v1/system/pages/hr-employees/ui-permissions', $headers)
    ->assertOk()
    ->assertJsonPath('data.permissions.1.permission_key', 'synthetic.custom.item')
    ->assertJsonPath('data.permissions.1.origin', 'CUSTOM')
    ->assertJsonPath('data.permissions.1.operations.0.operation_key', 'export')
    ->assertJsonPath('data.permissions.1.operations.0.configured', true);
```

#### Reason

用真实 API GET 锁定创建后的权威回读结果，防止未来服务端快照投影或排序回归导致前端刷新不可见。

#### Risk

- 断言依赖现有 fixture 的排序：`people.employee` 的 `sort_order=10` 在 CUSTOM 项的 `50` 之前，因此 CUSTOM 位于 `permissions.1`。
- 不修改后端生产代码；如果该断言失败，必须先停止并提交 Plan Adjustment，而不是改实现迁就测试。

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter V27PageUiPermissionApiTest
```

Expected PASS: 24 个现有页面业务权限 API 测试及新增 GET 断言全部通过。

---

### Step 5: 执行聚焦验证与真实浏览器闭环

#### Target

- No production file changes.
- Verify the complete frontend → API → database → GET refresh → table rendering loop.

#### Current Behavior

- 现有前端单测只覆盖请求构造，不覆盖真实服务端持久化和浏览器刷新。
- 真实部署环境已确认目录节点权限列表可达；修复后必须重新验证创建和刷新。

#### Change

1. 运行前端定向测试、TypeScript、变更文件 ESLint 和 build。
2. 运行后端定向 PHPUnit。
3. 在有可用真实环境时，登录管理员，从目录行和普通页面行分别进入“更改权限”：
   - 新增一个带有效权限键和操作键的 CUSTOM 权限项；
   - 确认保存后当前表格出现新行；
   - 刷新浏览器并重新 GET，确认新行仍存在；
   - 打开角色授权页，确认该 CUSTOM 项可作为候选出现；
   - 清空操作键再次新增，确认不发出 PUT 且字段错误可见。
4. 记录每条命令的退出码和真实结果；环境不可用项标记 `NOT RUN`。

#### Reason

单元测试证明前端分支；PHPUnit 证明 API 契约；只有真实浏览器闭环能证明用户看到的列表刷新、权限投影和筛选状态没有回归。

#### Risk

- 真实环境需要可用的管理员会话、目录/页面节点和权限配置写能力；缺失时不得伪造证据。
- 新增数据应使用合成权限键并在验收后按现有删除流程清理；不得使用真实个人信息。
- 若真实环境版本不是基线 `818c133f...`，必须记录实际 commit 和构建 SHA。

#### Verification

见第 5 节完整命令和通过标准。

---

## 4. Changed Files Tracking

实际修改结果：

| File | Action | Change |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-12-07-page-business-permission-create-refresh-implementation-plan.md` | Add | 新增本次缺陷修复的执行计划并记录最终状态与验证结果 |
| `frontend/tests/unit/systemPageUiPermissionsView.spec.ts` | Modify | 增加空权限键/空操作拦截、保存后回显和刷新缺失目标项测试；有效创建测试改为状态化 GET/PUT mock；保留既有页面标题断言 |
| `frontend/src/modules/platform/components/PageUiPermissionItemDialog.vue` | Modify | 创建模式增加权限键与至少一个操作键校验、字段错误状态及 `BusinessField` 错误展示；编辑/删除语义保持不变 |
| `frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue` | Modify | 增加父层零操作创建防线；PUT 后先刷新列表并校验目标权限键与操作，缺失时保持弹窗并显示错误，确认成功后才关闭和提示 |
| `backend/tests/Feature/IAM/V27PageUiPermissionApiTest.php` | Modify | 在 CUSTOM 权限创建测试中增加 PUT 后 GET 往返断言，锁定权限键、来源、操作和配置状态回读 |

未修改后端生产代码、OpenAPI、数据库迁移、权限评估器或角色授权写路径。工作区中 `evidence/deploy-main-818c133f/` 为执行前已存在且与本任务无关的未跟踪目录，未纳入本次变更。

---

## 5. Verification Checklist

### 5.1 主流程验证

- [ ] 从目录行点击“更改权限”，进入 `/system/pages/:pageCode/permissions`。
- [ ] 新增带有效权限键、名称和至少一个操作键的 CUSTOM 权限项。
- [ ] 断言 PUT 请求体包含目标权限键和操作键。
- [ ] 保存成功后当前列表出现新权限项，显示正确中文名、来源“自定义”和已配置操作。
- [ ] 浏览器刷新或重新进入同一节点后，新权限项仍存在。
- [ ] 普通页面、详情页和系统页执行同一流程，确认无目录特例。

### 5.2 关联流程验证

- [ ] 编辑已有权限项的中文名、说明、排序和操作标签，刷新后回显正确。
- [ ] 编辑已有权限项并移除最后一个操作，仍触发影响预览并提交空快照，保持既有退役行为。
- [ ] 删除权限项仍经过影响预览和授权撤销流程。
- [ ] 新增 CUSTOM 项后，角色授权树刷新可见该候选；不自动授予任何角色。
- [ ] `impact_hash`、`catalog_version` 冲突和 409 错误路径保持原行为。

### 5.3 边界情况验证

- [ ] 创建时权限键为空：不发出 PUT，显示“请输入权限键。”
- [ ] 创建时只有权限键/名称，没有有效操作键：不发出 PUT，显示“新增权限项至少需要一个操作键。”
- [ ] 创建时操作键为空白字符串：按无操作处理并阻止提交。
- [ ] 节点没有任何既有候选权限项时，新增仍可成功并刷新显示。
- [ ] 节点已有多个权限项时，新增不会误删旧项。
- [ ] 保存后列表缺少目标项：弹窗保持打开，显示错误，不显示成功。
- [ ] RETIRED 节点仍只读，不能打开新增提交。
- [ ] 直接向后端 PUT 零操作项仍返回 422，目录版本和数据库不变化。
- [ ] 搜索筛选存在时区分“数据不存在”和“筛选隐藏”；清空筛选后新项可见。

### 5.4 Test

```bash
pnpm --dir frontend exec vitest run tests/unit/systemPageUiPermissionsView.spec.ts
```

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter V27PageUiPermissionApiTest
```

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter 'V27PageUiPermissionApiTest|V27FrontendUiPermissionSchemaTest|V27FrontendUiPermissionCatalogSyncTest|RoleUiPermissionAuthorizationApiTest'
```

通过标准：

- 前端定向 Vitest 全部 PASS。
- 后端页面业务权限相关测试全部 PASS。
- 未执行项明确标记 `NOT RUN`，失败项标记 `FAIL`。

### 5.5 Build

```bash
pnpm --dir frontend run build
```

通过标准：`vue-tsc -b && vite build` 退出码为 0，无构建错误。

### 5.6 Lint

```bash
pnpm --dir frontend exec eslint \
  src/modules/platform/components/PageUiPermissionItemDialog.vue \
  src/modules/platform/pages/SystemPageUiPermissionsView.vue \
  tests/unit/systemPageUiPermissionsView.spec.ts \
  --max-warnings=0
```

通过标准：变更文件 ESLint 退出码为 0。全量 lint 存在既有 warning 基线时，必须单独记录，不能把既有失败归因于本修复。

### 5.7 Typecheck

```bash
pnpm typecheck
```

通过标准：退出码为 0，无新增 TypeScript 错误。

### 5.8 Real Browser / Evidence

在具备 `HRMS_DEMO_PASSWORD` 或等价合成管理员凭据的环境执行：

```bash
pnpm --dir frontend exec playwright test \
  --config=playwright.real.config.ts \
  --project=real-chromium \
  --no-deps \
  tests/e2e/real/v27-frontend-business-permission.spec.ts
```

补充人工/Playwright 场景若未纳入现有 spec，必须记录：

- 环境 URL 和实际 commit/build SHA；
- 目录节点和普通页面节点各一次创建；
- 空操作拦截；
- 保存后立即回显；
- 浏览器刷新后回显；
- 角色授权树候选出现；
- 失败时记录 `NOT RUN` 或 `FAIL`，不得推断为 `PASS`。

### 5.9 Final Gate

```bash
git diff --check
```

通过标准：无空白错误。若进入合并/部署阶段，再按 `AGENTS.md` 执行受影响门禁；本次未修改 OpenAPI、数据库或后端生产代码，因此不要求重新生成 OpenAPI 或迁移。

---

## 6. Plan Adjustment Policy

执行过程中若出现以下任一情况，必须暂停并更新本计划，等待确认后再继续：

- 需要修改第 4 节表格外的文件。
- 需要修改后端生产代码、OpenAPI、数据库或共享 UI 原语。
- 现有编辑移除最后一个操作的测试与计划冲突。
- 真实环境证明目标节点路径与本计划描述不一致。
- 新增校验会改变 delete 或 edit 模式的既有语义。

Plan Adjustment 必须包含：

- 原计划；
- 新发现；
- 为什么需要调整；
- 新增修改范围；
- 新的验证命令和风险。

---

## 7. Self-Review

- [x] Goal、Out of Scope、Success Criteria 对应已确认缺陷和 Mini Plan。
- [x] 直接修改仅包含两个前端生产文件、前端测试和后端测试。
- [x] 明确保留 `payloadFor()` 的“缺席即移除”语义，不破坏编辑删除。
- [x] 明确创建模式与编辑模式的差异。
- [x] 测试覆盖有效创建、空操作拦截、刷新缺失目标项和既有退役流程。
- [x] 所有文件路径、函数名、测试名和命令均来自当前代码库。
- [x] 没有占位符、TODO 或未定义类型。
- [x] 未执行验证将按 `NOT RUN` 记录。
