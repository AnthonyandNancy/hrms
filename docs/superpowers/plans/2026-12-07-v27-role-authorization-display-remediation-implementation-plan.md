# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Feature:** V2.7 角色授权系统页面过滤与分配角色业务范围展示移除

**Goal:** 让角色授权抽屉不再把服务端判定为不可分配的固定系统页面呈现为可授权节点，并让用户管理「分配角色」抽屉不再展示业务范围字段。

**Architecture:** 复用服务端已有的 `GET /v1/pages/catalog.assignable_page_codes` 作为唯一可分配页面集合，在 `RoleUiPermissionTree` 构建树之前过滤 `ui_nodes`，不新增第二套页面目录或第二套授权判断。用户角色绑定只移除展示层与草稿模型中的 `scope`，保留 OpenAPI 与后端只读 `scope` 投影，保存路径继续只提交角色、有效期、原因和版本。

**Tech Stack:** Vue 3 + TypeScript、Element Plus、Vitest、Playwright、Laravel / PHPUnit、OpenAPI 3.1。

## Global Constraints

- 单一 IAM / 单一授权路径。不得新增第二个页面目录、第二个授权判断或第二套可分配页面列表。
- `assignable_page_codes` 是本次「系统页面」过滤的唯一服务端谓词。它已排除 `login`、`forbidden`、`not-found`、`workspace`、`account`、`kind=base` 与 `required=public` 页面。
- `system-pages`、`system-roles`、`system-users`、`system-audit`、`system-settings` 当前仍在 `assignable_page_codes` 内。若产品将「系统页面」定义为所有 `/system/*` 页面，必须暂停并提交 Plan Adjustment，不得静默扩大后端、角色预设、种子和测试范围。
- 页面准入、`menu_visible`、UI 操作显隐、后端能力、对象范围和字段档位保持独立决定。不得把 `menu_visible` 当作授权过滤条件。
- 用户角色绑定的 `scope` 是角色属性。保留后端与 OpenAPI 的只读投影，只移除「分配角色」抽屉的展示与草稿字段。
- Element Plus 是唯一 UI 库。不引入 Naive UI、第二套 Tree 或第二套表单组件。
- 不新增数据库迁移，不修改 `role_pages`、`role_capabilities`、`role_ui_permissions` 或 `user_roles` 表结构。
- 未经实际执行不得宣称通过。未执行检查记录为 `NOT RUN`，失败记录为 `FAIL`。
- 执行过程中影响范围扩大、计划不准确或需要额外文件时，必须暂停并提交「Plan Adjustment」等待确认。

---

## 1. Goal

### 本次修改目标

1. 角色管理 → 授权抽屉中的业务权限树只显示 `assignable_page_codes` 允许的页面及其操作。
2. 仅用于承载不可分配页面的目录节点被裁剪，不出现空的「系统管理」目录。
3. 已保存但不可分配的固定页面仍在保存时原样回传，避免一次普通保存误删既有 `role_pages`。
4. 用户管理 → 分配角色抽屉不再展示「业务范围」列、只读范围摘要和说明文字。
5. 分配角色保存 payload 继续只包含角色、有效期、原因和版本，不含 `scope` 或旧版 `parameters`。
6. 保留 `UserRoleRow.scope`、`RoleChoice.scope`、`UserRoleBindingScope` 与 `RoleDefinition.scope`，继续兼容服务端只读 `scope` 投影。
7. 同步更新 UI 指南与已过期的真实浏览器测试选择器，使测试与实际界面一致。

### 不包含的内容

- 不把所有 `/system/*` 治理页面从角色授权中移除。
- 不修改 `PermissionResourceCatalog::NON_ASSIGNABLE_PAGE_CODES`。
- 不修改 `RolePageAssignmentCatalog`、`SeedRolePresetsCommand`、角色模板或 `SYSTEM_ADMIN` 页面预设。
- 不修改 `RolePageService::replace()` 的全量替换语义。
- 不删除后端 `scope` 投影，不修改 `UserRoleBindingRow`、`UserRoleBindingScope` 或 `RoleDefinition` 契约。
- 不修改 `RoleMembersDrawer` 中属于角色成员视图的范围摘要。
- 不修改 `SystemUsersPage` 的角色可分配判断、SOD 确认、审计、会话失效或版本控制。
- 不做无关重构，不为未来「系统页面分类」预留抽象。

### 成功标准

1. 角色授权业务树不出现 `assignable_page_codes` 之外的页面或操作。
2. 仅包含不可分配页面的目录不渲染。
3. 不可分配页面的既有已保存 `page_code` 在保存其他授权后仍保留。
4. 用户分配角色抽屉中不存在「业务范围」文本、列或 `binding-scope-summary-*` 节点。
5. 分配角色请求 payload 不含 `scope`、`parameters`。
6. 前端、后端相关测试与静态检查通过。
7. 真实浏览器闭环在更新过期选择器并实际执行后通过；否则记录 `NOT RUN`。

---

## 2. Current Understanding

### 2.1 角色授权页面数据流

1. `frontend/src/modules/platform/pages/SystemRolesPage.vue` 打开 `RoleAuthorizationDrawer`。
2. `RoleAuthorizationDrawer.vue::load()` 并行读取：
   - `GET /v1/roles/{code}/authorization`
   - `GET /v1/pages/catalog`
   - `GET /v1/capabilities`
   - `GET /v1/roles/{code}`
3. `PageAdminController::catalog()` 返回：
   - `pages`
   - `action_definitions`
   - `directories`
   - `ui_nodes`
   - `assignable_page_codes`
4. `RoleAuthorizationDrawer` 将 `assignable_page_codes` 存入 `assignablePageCodes`，但当前只传给技术兼容树 `RolePageTree`。
5. `RoleUiPermissionTree` 只接收 `uiNodes`，通过 `buildRoleTree()` 渲染全部发布节点。
6. `roleTreeSelection.ts::nodeGrantable()` 只判断 `effective_state === 'ACTIVE' && grantable_page === true`。
7. `PageCatalogRepository::uiNodes()` 的 `grantable_page` 只判断页面 ACTIVE、父链 ACTIVE 且非目录，不消费 `assignablePageCodes`。
8. 保存时 `PUT /v1/roles/{id}/authorization` 调用 `RoleAuthorizationService`，再由 `RolePageService::replace()` 全量替换页面。

### 2.2 已确认的直接原因

- 业务树与服务端可分配集合脱节：技术树已使用 `assignablePageCodes`，业务树没有。
- `RoleUiPermissionTree` 没有 `assignablePageCodes` 属性，也没有过滤逻辑。
- `buildRoleTree()` 本身是通用树构建器，不应被改成业务授权专用。
- 抽屉从授权详情读取原始 `page_codes`，因此隐藏页面仍可参与保存回传；这是不修改后端即可保持既有固定页面的基础。

### 2.3 用户角色绑定数据流

1. `SystemUsersPage.vue::loadRoles()` 读取 `GET /v1/roles`，并把只读 `scope` 映射到 `RoleChoice.scope`。
2. `UserRoleDrawer.vue` 读取 `GET /v1/users/{id}/role-bindings`。
3. `parseBindingResponse()` → `isBindingRow()` 要求每行包含合法 `scope`。
4. `toDraft()` 当前把 `scope` 复制到 `DraftBinding`。
5. `queueSelectedRoles()` 当前把 `RoleChoice.scope` 复制到新草稿行。
6. 表格当前显示「业务范围」列，并显示固定/动态标签与 `scopeLabel()` 摘要。
7. `buildPayload()` 只提交 `role_code`、有效期、原因和版本，不提交 `scope` 或 `parameters`。
8. 后端 `UserRoleBindingService::bindingPayload()` 返回只读 `scope` 投影；OpenAPI 仍要求该字段。

### 2.4 已确认的影响范围

- 前端业务树过滤：`RoleUiPermissionTree.vue`、`RoleAuthorizationDrawer.vue`。
- 前端角色分配展示：`UserRoleDrawer.vue`。
- 关联测试：`roleUiPermissionSelection.spec.ts`、`v27RoleAuthorizationDrawer.spec.ts`、`systemUsersPage.spec.ts`、`v27UserRoleBindings.spec.ts`、真实 E2E。
- 文档：`docs/05-ui-guidelines.md` 第 110 行。
- 无需修改后端、OpenAPI、数据库、角色预设或种子。

### 2.5 既有不一致

- `docs/05-ui-guidelines.md:110` 要求分配抽屉展示只读范围摘要，与需求 2 冲突。需求优先，文档需同步修改。
- `frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts` 使用旧 `role-add-*` 选择器，而当前抽屉使用 `role-select` 与 Element Plus 多选下拉。计划中一并修正测试选择器，不改变业务行为。
- `docs/openapi/iam.yaml` 的旧 `parameters` schema 与 canonical `openapi.yaml` 的 `scope` 不一致是既有契约漂移，本次不处理。

---

## 3. Implementation Steps

### Step 1

#### Target

- 文件：`frontend/tests/unit/roleUiPermissionSelection.spec.ts`
- 模块：角色 UI 权限树
- 测试：新增不可分配页面与空目录过滤用例

#### Current Behavior

- `RoleUiPermissionTree` 没有 `assignablePageCodes` 属性，所有 `uiNodes` 都进入树。
- 现有测试没有覆盖不可分配页面的过滤、空目录裁剪和搜索隐藏。

#### Change

在 `roleUiPermissionSelection.spec.ts` 末尾新增以下测试：

```ts
describe('assignable role tree filtering', () => {
  it('hides non-assignable pages and empty system directories before building the tree', async () => {
    const uiNodes: RoleTreeUiNode[] = [
      {
        page_code: 'directory-people',
        node_type: 'DIRECTORY',
        name_zh: '人员',
        effective_state: 'ACTIVE',
        grantable_page: false,
      },
      {
        page_code: 'directory-system',
        node_type: 'DIRECTORY',
        name_zh: '系统管理',
        effective_state: 'ACTIVE',
        grantable_page: false,
      },
      {
        page_code: 'hr-employees',
        node_type: 'PAGE',
        parent_code: 'directory-people',
        name_zh: '员工列表',
        effective_state: 'ACTIVE',
        grantable_page: true,
        ui_permissions: [{
          permission_key: 'people.employee',
          label: '员工档案',
          configured: true,
          grantable: true,
          operations: [{
            operation_key: 'read',
            label: '查看',
            publication_state: 'ACTIVE',
            grantable: true,
          }],
        }],
      },
      {
        page_code: 'system-roles',
        node_type: 'PAGE',
        parent_code: 'directory-system',
        name_zh: '角色管理',
        effective_state: 'ACTIVE',
        grantable_page: true,
        ui_permissions: [{
          permission_key: 'platform.system-roles',
          label: '角色管理',
          configured: true,
          grantable: true,
          operations: [{
            operation_key: 'read',
            label: '查看',
            publication_state: 'ACTIVE',
            grantable: true,
          }],
        }],
      },
    ]
    const wrapper = mount(RoleUiPermissionTree, {
      props: {
        modelValue: [],
        pageCodes: [],
        explicitPageCodes: [],
        uiNodes,
        assignablePageCodes: ['hr-employees'],
      },
      global: { plugins: [ElementPlus] },
    })

    expect(wrapper.find('[data-testid="role-ui-page-hr-employees"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="role-ui-page-system-roles"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="role-ui-directory-directory-people"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="role-ui-directory-directory-system"]').exists()).toBe(false)

    await wrapper.find('input[data-testid="role-ui-tree-search"]').setValue('角色管理')
    await flushPromises()
    expect(wrapper.text()).not.toContain('角色管理')

    wrapper.unmount()
  })
})
```

#### Reason

先用失败测试锁定行为：不可分配页面、空目录和搜索结果都必须消失，而可分配页面仍可渲染。

#### Risk

- 该测试会因 `assignablePageCodes` 尚不存在而在类型检查前失败；Vitest 运行时可能忽略额外属性，但断言会失败，属于正确的红灯。
- 不覆盖目录级级联选择；Step 2 的既有测试会继续覆盖选择算法。

#### Verification

```bash
cd frontend
pnpm exec vitest run tests/unit/roleUiPermissionSelection.spec.ts
```

预期：新增用例失败，原因是不存在 `assignablePageCodes` 过滤，`role-ui-page-system-roles` 仍被渲染。

- [ ] 新增失败测试
- [ ] 运行并确认红灯原因正确

---

### Step 2

#### Target

- 文件：`frontend/src/modules/platform/components/RoleUiPermissionTree.vue`
- 组件：`RoleUiPermissionTree`
- 函数：`props`、`assignableUiNodes`、`roleTree`

#### Current Behavior

- `props` 只有 `uiNodes`、`pageCodes`、`explicitPageCodes` 等。
- `roleTree = computed(() => buildRoleTree(cascadeEnabled.value ? (props.uiNodes ?? []) : fallbackUiNodes()))`。
- `visibleNodes()` 只过滤 `nav.directory.entry.*` 合成节点。

#### Change

1. 为 props 增加：

```ts
assignablePageCodes?: string[]
```

2. 在 `cascadeEnabled` 之后增加过滤后的节点集合：

```ts
const assignableUiNodes = computed<RoleTreeUiNode[]>(() => {
  const nodes = props.uiNodes ?? []
  if (!Array.isArray(props.assignablePageCodes)) return nodes

  const assignable = new Set(props.assignablePageCodes)
  const byCode = new Map(nodes.map((node) => [node.page_code, node]))
  const visible = new Set(
    nodes
      .filter((node) => node.node_type !== 'DIRECTORY' && assignable.has(node.page_code))
      .map((node) => node.page_code),
  )

  // Keep only directories that can still lead to a selectable page.
  for (const pageCode of [...visible]) {
    const page = byCode.get(pageCode)
    let parentCode = page?.detail_of ?? page?.parent_code ?? null
    const visited = new Set<string>()

    while (parentCode && !visited.has(parentCode)) {
      visited.add(parentCode)
      const parent = byCode.get(parentCode)
      if (!parent) break
      if (parent.node_type === 'DIRECTORY') visible.add(parentCode)
      parentCode = parent.parent_code ?? null
    }
  }

  return nodes.filter((node) => visible.has(node.page_code))
})
```

3. 改为：

```ts
const roleTree = computed(() => buildRoleTree(cascadeEnabled.value ? assignableUiNodes.value : fallbackUiNodes()))
```

4. 保持以下逻辑不变：
   - `cascadeEnabled` 使用 `props.uiNodes` 是否非空判断，避免全部被过滤时错误回退到 `fallbackUiNodes()`。
   - `visibleNodes()` 继续过滤 `nav.directory.entry.*`。
   - `roleTreeDraft`、`getRoleTreeCheckState()`、`applyRoleTreeChange()` 和事件 emit 不变。
   - `fallbackUiNodes()` 保持不变；生产路径始终由目录接口提供 `ui_nodes`。

#### Reason

- 过滤必须在 `buildRoleTree()` 之前完成，这样被过滤节点不会进入 `roleTree.index`，无法通过级联、搜索或程序路径被选中。
- 不改 `roleTreeSelection.ts` 的通用树算法，避免影响其他消费者和既有选择测试。
- 目录只在存在可分配后代页面时保留，避免渲染空「系统管理」目录。

#### Risk

- 如果页面挂在不可分配父页面下，父页面被过滤后该页面可能成为根节点；当前目录契约中页面父节点为目录，风险低。
- 如果目录只包含被过滤页面，目录被移除；这是期望行为。
- 已保存的不可分配页面不在树中显示，但仍留在 `explicitPageCodes` 中，保存时由 Step 3 验证保留。

#### Verification

```bash
cd frontend
pnpm exec vitest run tests/unit/roleUiPermissionSelection.spec.ts
```

预期：新增用例通过，既有角色树选择测试继续通过。

- [ ] 增加 `assignablePageCodes` 属性
- [ ] 增加 `assignableUiNodes` 过滤
- [ ] 更新 `roleTree` 数据源
- [ ] 运行角色树单元测试

---

### Step 3

#### Target

- 文件：`frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`
- 文件：`frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts`
- 组件：`RoleAuthorizationDrawer`
- 函数：模板中的 `RoleUiPermissionTree` 调用、测试中的目录与保存断言

#### Current Behavior

- 抽屉读取 `assignablePageCodes`，但只传给 `RolePageTree`。
- `RoleUiPermissionTree` 没有收到可分配页面集合。
- 业务树会显示 `workspace` 等不可分配页面。
- 保存 payload 使用 `explicitlyGrantedPageCodes`，它来自授权详情原始 `page_codes`。

#### Change

1. 在模板的 `<RoleUiPermissionTree>` 上增加：

```vue
:assignable-page-codes="assignablePageCodes"
```

2. 在 `v27RoleAuthorizationDrawer.spec.ts` 新增测试：

```ts
it('hides a non-assignable saved page but keeps its page code when saving', async () => {
  resource.get.mockImplementation(async (path: string) => {
    if (path === '/v1/roles/CUSTOM_HR/authorization') {
      return { version: 7, catalog_version: 12, page_codes: ['workspace'], ui_permissions: [], grants: [] }
    }
    if (path === '/v1/pages/catalog') {
      return {
        pages: [
          { ...pages[0], page_code: 'hr-employees', menu_label: '员工列表' },
          { page_code: 'workspace', path: '/workspace', menu_group: '工作台', menu_label: '工作台', required_read_code: 'iam.session.manage', order: 1 },
        ],
        directories: [],
        assignable_page_codes: ['hr-employees'],
        catalog_version: 12,
        action_definitions: { 'hr-employees': [] },
        ui_nodes: [
          { page_code: 'hr-employees', node_type: 'PAGE', name_zh: '员工列表', effective_state: 'ACTIVE', grantable_page: true, ui_permissions: [] },
          { page_code: 'workspace', node_type: 'PAGE', name_zh: '工作台', effective_state: 'ACTIVE', grantable_page: true, ui_permissions: [] },
        ],
      }
    }
    return defaultGet(path)
  })
  const wrapper = await mountDrawer()
  onTestFinished(() => wrapper.unmount())

  const tree = wrapper.get('[data-testid="role-ui-permission-tree"]')
  expect(tree.text()).toContain('员工列表')
  expect(tree.text()).not.toContain('工作台')

  await wrapper.get('[data-testid="role-ui-page-toggle-hr-employees"] input').setValue(true)
  await flushPromises()
  await wrapper.get('[data-testid="save-role"]').trigger('click')
  await clickTeleported('[data-testid="confirm-save-role"]')

  expect(resource.put.mock.calls.at(-1)?.[1]).toMatchObject({
    pages: ['hr-employees', 'workspace'],
  })
})
```

#### Reason

- 抽屉是唯一生产调用方，必须把服务端可分配集合传入业务树。
- 保存必须继续使用原始 `page_codes`，不能因为树隐藏而把不可分配页面从角色中删除。
- 测试同时覆盖「展示隐藏」和「保存保留」两个关键行为。

#### Risk

- 如果未来 `RoleUiPermissionTree` 有其他调用方，`assignablePageCodes` 缺失时保持原行为，不影响兼容调用。
- 该测试 mock 的授权详情只有 `workspace`，新增 `hr-employees` 后保存会包含两者；这正验证保留语义。
- 后端仍允许直接 API 提交不含固定页面的完整列表；本次不修改该服务端全量替换语义，风险在「Remaining Risks」中记录。

#### Verification

```bash
cd frontend
pnpm exec vitest run tests/unit/v27RoleAuthorizationDrawer.spec.ts tests/unit/roleUiPermissionSelection.spec.ts
```

预期：抽屉测试和角色树测试通过。

- [ ] 传递 `assignable-page-codes`
- [ ] 新增保存保留测试
- [ ] 运行抽屉与角色树测试

---

### Step 4

#### Target

- 文件：`frontend/tests/unit/v27UserRoleBindings.spec.ts`
- 文件：`frontend/tests/unit/systemUsersPage.spec.ts`
- 模块：用户管理 → 分配角色

#### Current Behavior

- `v27UserRoleBindings.spec.ts` 断言抽屉包含「业务范围由角色本身决定」和「部门及子部门」。
- `systemUsersPage.spec.ts` 使用 `binding-scope-summary-*` 统计表格行，并断言存在业务范围说明和范围摘要。

#### Change

1. `v27UserRoleBindings.spec.ts` 第一个用例改名为「loads current and history bindings without business scope」，并改断言：

```ts
expect(wrapper.text()).not.toContain('业务范围')
expect(wrapper.text()).not.toContain('部门及子部门')
expect(wrapper.find('[data-testid^="binding-scope-summary-"]').exists()).toBe(false)
```

2. 第二个用例末尾删除：

```ts
expect(wrapper.text()).toContain('部门及子部门')
```

改为：

```ts
expect(wrapper.text()).not.toContain('业务范围')
```

3. `systemUsersPage.spec.ts` 的行数辅助函数改为使用角色绑定表格：

```ts
/** Element Plus teleports its dropdown; rows are counted from the actual binding table. */
function bindingRows(wrapper: Awaited<ReturnType<typeof mountPage>>) {
  return wrapper.get('[data-testid="role-binding-table"]').findAll('tbody tr')
}
```

4. 「assigns a role through the multi-select with no business scope input」用例中：

```ts
expect(bindingRows(wrapper)).toHaveLength(1)
expect(wrapper.text()).not.toContain('业务范围')
```

5. 「shows the role-owned scope for every assignable role without asking for parameters」用例改名为「assigns multiple roles without displaying business scope and sends only the relationship」，删除范围摘要断言，改为：

```ts
expect(bindingRows(wrapper)).toHaveLength(2)
expect(wrapper.text()).not.toContain('业务范围')
expect(wrapper.findAll('[data-testid^="binding-scope-summary-"]')).toHaveLength(0)
expect(wrapper.findAllComponents({ name: 'DepartmentPicker' })).toHaveLength(0)
expect(wrapper.findAllComponents({ name: 'CasePicker' })).toHaveLength(0)
```

保留保存 payload 断言：

```ts
expect(JSON.stringify(payload)).not.toContain('parameters')
expect(payload.bindings.map((row: { role_code: string }) => row.role_code)).toEqual(['MULTI_SCOPE', 'DYNAMIC_SCOPE'])
```

#### Reason

测试必须描述新需求：分配角色只展示角色和有效期，不展示业务范围；同时仍验证严格 DTO 能接受服务端返回的 `scope`，保存 payload 仍只含关系字段。

#### Risk

- `role-binding-table` 的 `tbody tr` 可能包含 Element Plus 空状态行；测试只在已选择角色后计数，风险低。
- 不删除测试 fixture 中的 `scope`，因为服务端仍返回该字段，必须继续验证严格解析兼容性。

#### Verification

```bash
cd frontend
pnpm exec vitest run tests/unit/v27UserRoleBindings.spec.ts tests/unit/systemUsersPage.spec.ts
```

预期：测试失败，因为抽屉仍渲染业务范围列和摘要。

- [ ] 更新绑定抽屉断言
- [ ] 更新用户页面表格行数辅助函数
- [ ] 运行并确认红灯原因正确

---

### Step 5

#### Target

- 文件：`frontend/src/modules/platform/components/UserRoleDrawer.vue`
- 组件：`UserRoleDrawer`
- 类型：`DraftBinding`
- 函数：`toDraft()`、`queueSelectedRoles()`
- 模板：角色选择说明、「当前角色」表格
- 样式：`.scope-cell`、`.scope-cell__text`

#### Current Behavior

- `DraftBinding` 含 `scope?: RoleScopeSummary`。
- `toDraft()` 复制 `row.scope`。
- `queueSelectedRoles()` 复制 `role.scope`。
- 表格有「业务范围」列，使用 `scopeLabel()` 和 `scopeTagType()`。
- 存在 `anchorLabels`、`.scope-cell` 样式和说明文字。

#### Change

1. 从 `DraftBinding` 删除：

```ts
scope?: RoleScopeSummary
```

2. `toDraft()` 删除：

```ts
scope: row.scope,
```

3. `queueSelectedRoles()` 的 push 改为：

```ts
draft.value.push({
  renderKey: 'draft-' + ++nextDraftKey,
  role_code: code,
  role_name: role.name,
  valid_from: todayUtc,
  valid_to: null,
})
```

4. 删除仅用于展示范围的：

```ts
const anchorLabels: Record<string, string> = { ... }
function scopeLabel(...): string { ... }
function scopeTagType(...): 'info' | 'warning' { ... }
```

5. 删除角色选择区说明：

```vue
<span class="muted small">业务范围由角色本身决定，分配时无需配置。</span>
```

6. 删除「当前角色」表格中的整个「业务范围」列：

```vue
<el-table-column label="业务范围" min-width="200">
  ...
</el-table-column>
```

7. 将样式从：

```css
.role-cell,
.scope-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.scope-cell {
  flex-direction: row;
  align-items: center;
  gap: 6px;
}
.scope-cell__text {
  min-width: 0;
  overflow-wrap: anywhere;
}
```

改为：

```css
.role-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
```

8. 保留：
   - `UserRoleRow.scope`
   - `RoleChoice.scope`
   - `RoleScopeSummary`
   - `isScope()`
   - `isBindingRow()` 对 `scope` 的严格校验
   - `SystemUsersPage.vue` 的 `/v1/roles` 到 `RoleChoice.scope` 映射
   - `buildPayload()` 现有字段

#### Reason

- 需求只要求移除「显示出来太多」的业务范围字段，不要求改变绑定 API。
- 保留 DTO 字段可避免把服务端合法返回当作未知字段拒绝。
- 不修改保存 payload，确保只提交角色关系、有效期、原因和版本。

#### Risk

- `noUnusedLocals` 会检查删除后的残留变量；必须彻底删除 `anchorLabels`、`scopeLabel()`、`scopeTagType()`。
- `RoleChoice.scope` 在抽屉内不再使用，但仍是导出类型并由 `SystemUsersPage` 映射；不要为消除未使用检查而删除 API 字段。
- 角色成员抽屉仍展示范围摘要，不能被误删。

#### Verification

```bash
cd frontend
pnpm exec vitest run tests/unit/v27UserRoleBindings.spec.ts tests/unit/systemUsersPage.spec.ts tests/unit/v27RoleMembersDrawer.spec.ts
```

预期：用户角色绑定与用户页面测试通过，角色成员抽屉既有范围摘要测试继续通过。

- [ ] 删除草稿 scope 字段
- [ ] 删除范围展示函数和样式
- [ ] 删除业务范围列与说明
- [ ] 运行相关单元测试

---

### Step 6

#### Target

- 文件：`docs/05-ui-guidelines.md`
- 文件：`frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts`
- 文档：V2.7 权限治理界面第 110 行
- 测试：真实浏览器角色授权与分配角色闭环

#### Current Behavior

- UI 指南要求分配抽屉以只读摘要展示角色范围，与需求 2 冲突。
- E2E 使用旧的 `role-add-*` 按钮选择器，当前抽屉已改为 `role-select` + Element Plus 多选。
- E2E 没有断言分配抽屉不展示业务范围。

#### Change

1. 将 `docs/05-ui-guidelines.md:110` 改为：

```markdown
- “分配角色”只选择角色和有效期，不展示业务范围字段；范围是角色属性，由角色授权页维护（`FIXED` 具体锚点，可多行表达多部门；`DYNAMIC` 由服务端按成员关系解析）。绑定层不得设置或覆盖范围。
```

2. 在 E2E 文件顶部导入 `Locator`：

```ts
import { expect, test, type Locator, type Page, type Response, type TestInfo } from '@playwright/test'
```

3. 增加角色选择辅助函数：

```ts
async function selectRole(page: Page, drawer: Locator, code: string): Promise<void> {
  await drawer.getByTestId('role-select').click()
  await page.locator('.el-select-dropdown__item').filter({ hasText: code }).click()
}
```

4. 将三处旧选择器替换为：

```ts
await selectRole(page, bindings, 'V27_BROWSER_ROLE')
await selectRole(page, sodDrawer, 'SYSTEM_ADMIN')
await selectRole(page, toastDrawer, 'V27_BROWSER_TOAST_ROLE')
```

5. 在分配抽屉可见断言后增加：

```ts
await expect(bindings).not.toContainText('业务范围')
await expect(sodDrawer).not.toContainText('业务范围')
await expect(toastDrawer).not.toContainText('业务范围')
```

6. 保持 E2E 的既有断言：
   - 角色授权树仍可选择 `hr-employees` 操作。
   - 保存 payload 仍为 `pages: []`、`ui_permissions: [...]`。
   - 角色绑定 PUT 返回 200。
   - SOD 风险确认和 Toast 失败路径不变。

#### Reason

- 文档必须与需求一致，不能继续要求展示已删除字段。
- 真实浏览器测试必须与当前 Element Plus 多选交互一致，否则无法提供有效闭环证据。
- 该 E2E 覆盖本次两个需求的关键路径，属于必要验证，不是额外功能开发。

#### Risk

- `.el-select-dropdown__item` 是 Element Plus 当前 DOM 结构；未来升级可能需要调整选择器。
- 如果角色名或 code 重复出现在其他下拉项中，`filter({ hasText: code })` 可能匹配多个；当前角色 code 唯一，风险低。
- 更新选择器不改变业务行为，但会让原本过期的 E2E 重新可执行；必须在真实环境实际运行后才记为 PASS。

#### Verification

```bash
cd frontend
pnpm exec playwright test tests/e2e/real/v27-frontend-business-permission.spec.ts --project=chromium
```

预期：在具备 V2.7 合成测试数据和环境变量时通过。若环境不可用，记录 `NOT RUN`。

- [ ] 更新 UI 指南
- [ ] 更新 E2E 角色选择器
- [ ] 增加无业务范围断言
- [ ] 实际运行真实浏览器闭环或记录 NOT RUN

---

### Step 7

#### Target

- 全量验证本次改动
- 文件：本计划第 4 节列出的全部改动文件及测试

#### Current Behavior

- 尚未执行任何修改后的验证。

#### Change

按第 5 节 Verification Checklist 顺序执行：

1. 前端聚焦单元测试。
2. 前端类型检查。
3. 前端 lint。
4. 前端生产构建。
5. 后端相关回归测试。
6. OpenAPI、capability、arch 检查。
7. 真实浏览器 E2E。

每完成一项，将实际命令、退出码、通过数量和失败信息记录到本计划的 Execution Log。未执行项写 `NOT RUN`，失败项写 `FAIL`。

#### Reason

- 证明两个需求在展示层、保存层和契约兼容层均成立。
- 证明没有破坏角色成员范围摘要、后端 scope 投影、OpenAPI 和既有授权路径。

#### Risk

- 全量 `gate:all` 可能受仓库既有失败或环境限制影响；V2.7 只要求受影响门禁和真实闭环，未执行项必须诚实记录。
- 如果后端或契约检查出现与本次改动无关的既有失败，应记录为既有问题，不擅自修复。

#### Verification

见第 5 节完整命令和预期结果。

- [ ] 执行聚焦单元测试
- [ ] 执行 typecheck
- [ ] 执行 lint
- [ ] 执行 build
- [ ] 执行后端相关回归
- [ ] 执行契约、能力、架构检查
- [ ] 执行真实浏览器 E2E 或记录 NOT RUN

---

## 4. Changed Files Tracking

| File | Action | Reason |
| ---- | ------ | ------ |
| `frontend/src/modules/platform/components/RoleUiPermissionTree.vue` | Modify | 增加 `assignablePageCodes`，在 `buildRoleTree()` 前过滤不可分配页面并裁剪无可分配后代的目录 |
| `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue` | Modify | 将服务端 `assignable_page_codes` 传给业务权限树 |
| `frontend/src/modules/platform/components/UserRoleDrawer.vue` | Modify | 删除分配角色抽屉的业务范围列、说明、草稿 `scope`、只读摘要函数与范围样式 |
| `frontend/tests/unit/roleUiPermissionSelection.spec.ts` | Modify | 新增不可分配页面、空目录和搜索隐藏用例 |
| `frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts` | Modify | 新增隐藏不可分配页面且保存仍回传原始 `page_codes` 的用例；删除已随 `3a381f0c` 退役的 2 个 BINDING 过期用例 |
| `frontend/tests/unit/systemUsersPage.spec.ts` | Modify | 移除业务范围展示断言，改用实际绑定表格 `tbody tr` 统计行 |
| `frontend/tests/unit/v27UserRoleBindings.spec.ts` | Modify | 断言分配抽屉不展示业务范围，同时继续验证服务端 `scope` DTO 兼容与保存 payload |
| `frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts` | Modify | 用 `role-select` + Element Plus 下拉替换旧 `role-add-*` 选择器，并断言无业务范围 |
| `docs/05-ui-guidelines.md` | Modify | 第 110 行改为分配角色不展示业务范围字段 |
| `docs/superpowers/plans/2026-12-07-v27-role-authorization-display-remediation-implementation-plan.md` | Add | 本计划的正式执行文档与实际执行记录 |

执行过程中每修改一个文件，必须在本表补充实际状态；新增文件必须追加 Add 行。

---

## 5. Verification Checklist

### 主流程验证

- [ ] 打开角色管理 → 授权抽屉，业务权限树不出现 `login`、`forbidden`、`not-found`、`workspace`、`account` 等不可分配页面。
- [ ] 仅包含不可分配页面的目录不渲染。
- [ ] 可分配业务页面仍可展开、搜索、勾选页面和操作。
- [ ] 保存后 `PUT /v1/roles/{id}/authorization` 的 `pages` 与 `ui_permissions` 正确。
- [ ] 打开用户管理 → 分配角色抽屉，不出现「业务范围」列、摘要或说明文字。
- [ ] 选择角色、设置有效期、填写原因并保存，PUT 返回成功。
- [ ] 保存 payload 不含 `scope` 和 `parameters`。

### 关联流程验证

- [ ] 技术兼容树 `RolePageTree` 仍只显示 `assignablePageCodes` 内页面。
- [ ] 角色成员抽屉 `RoleMembersDrawer` 的范围摘要保持原样。
- [ ] `UserRoleBindingRow` 的严格 DTO 继续接受服务端只读 `scope`。
- [ ] `RoleDefinition.scope` 与 `UserRoleBindingScope` 契约未变。
- [ ] SOD 风险确认路径仍可提交 `acknowledge_sod_risk: true`。
- [ ] 角色删除后的 Toast 失败路径仍可显示。

### 边界情况验证

- [ ] `assignablePageCodes` 缺失时，`RoleUiPermissionTree` 保持旧行为，不从生产目录回退到静态业务权限。
- [ ] `uiNodes` 全部被过滤时，业务树为空且不回退到 `fallbackUiNodes()`。
- [ ] 已保存的不可分配页面在其他授权保存后仍保留在 `pages` 提交集合中。
- [ ] 搜索不可分配页面名称不返回节点。
- [ ] 目录没有可分配后代时不渲染。
- [ ] 服务端返回 `scope` 时，分配抽屉仍能正常加载，不触发 `BindingDtoError`。

### Test

```bash
cd frontend
pnpm exec vitest run \
  tests/unit/roleUiPermissionSelection.spec.ts \
  tests/unit/v27RoleAuthorizationDrawer.spec.ts \
  tests/unit/systemUsersPage.spec.ts \
  tests/unit/v27UserRoleBindings.spec.ts \
  tests/unit/v27RoleMembersDrawer.spec.ts
```

```bash
cd backend
.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
  tests/Feature/IAM/PageCatalogApiTest.php \
  tests/Feature/IAM/RoleAuthorizationApiTest.php \
  tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php \
  tests/Feature/IAM/RolePagesTest.php \
  tests/Contract/PagePermissionCoverageTest.php
```

### Build

```bash
cd frontend
pnpm build
```

### Lint

```bash
cd frontend
pnpm lint
```

### Typecheck

```bash
cd frontend
pnpm typecheck
```

### Contract / Capability / Architecture

```bash
node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
```

```bash
cd backend
.tools/php/php.exe artisan capability:audit
.tools/php/php.exe artisan arch:test
```

### Real Browser Closed Loop

```bash
cd frontend
pnpm exec playwright test tests/e2e/real/v27-frontend-business-permission.spec.ts --project=chromium
```

真实 E2E 必须验证：

1. 角色授权树不出现不可分配系统页面。
2. 可分配页面操作仍可选择和保存。
3. 用户分配角色抽屉不出现业务范围。
4. 角色绑定 PUT 成功。
5. SOD 风险确认与 Toast 失败路径仍工作。

未具备环境时记录 `NOT RUN`，不得记为 `PASS`。

---

## 6. Plan Self-Review

### Spec Coverage

- 需求 1 由 Step 1、Step 2、Step 3 覆盖。
- 需求 2 由 Step 4、Step 5 覆盖。
- 文档不一致由 Step 6 覆盖。
- 真实浏览器证据由 Step 6、Step 7 覆盖。
- 不扩大 `/system/*` 范围、不改后端和契约，已在 Goal 与 Global Constraints 中明确。

### Placeholder Scan

- 无 TBD、TODO、「稍后实现」、「类似上文」等占位。
- 每个实现步骤包含明确文件、当前行为、变更代码、原因、风险和验证命令。
- 测试步骤包含实际断言，不依赖未定义的类型或函数。

### Type Consistency

- `RoleUiPermissionTree` 新属性统一命名为 `assignablePageCodes`。
- 抽屉模板使用 `:assignable-page-codes="assignablePageCodes"`。
- `DraftBinding` 删除 `scope` 后，`toDraft()`、`queueSelectedRoles()` 和表格不再引用该字段。
- `UserRoleRow.scope`、`RoleChoice.scope`、`isScope()` 保留，避免 DTO 类型与后端契约不一致。
- E2E 辅助函数使用已存在的 `role-select` 测试标识和 Element Plus 下拉类名。

---

## 7. Execution Log

执行阶段每完成一个 Step，在此追加记录：

### Step 1–3 Completed

**Modified:**

- `frontend/tests/unit/roleUiPermissionSelection.spec.ts`
- `frontend/src/modules/platform/components/RoleUiPermissionTree.vue`
- `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`
- `frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts`

**Changes:**

- 新增 `assignablePageCodes` 属性，在构建树前过滤不可分配页面并裁剪空目录。
- 抽屉把 `assignable_page_codes` 传入业务树。
- 新增过滤测试与「隐藏页面仍随保存回传」测试。
- 删除 2 个依赖已退役 `BINDING` 模式的过期用例。

**Reason:**

- 复用服务端唯一可分配页面集合，避免 UI 展示与服务端校验脱节。

**Verification:**

- `pnpm exec vitest run tests/unit/roleUiPermissionSelection.spec.ts` → PASS 13/13
- `pnpm exec vitest run tests/unit/v27RoleAuthorizationDrawer.spec.ts` → PASS 35/35

### Step 4–5 Completed

**Modified:**

- `frontend/tests/unit/v27UserRoleBindings.spec.ts`
- `frontend/tests/unit/systemUsersPage.spec.ts`
- `frontend/src/modules/platform/components/UserRoleDrawer.vue`

**Changes:**

- 删除分配角色抽屉「业务范围」列、说明、只读摘要、草稿 `scope` 与相关样式。
- 保留 `UserRoleRow.scope`、`RoleChoice.scope` 与严格 DTO 校验。
- 保存 payload 保持只提交角色、有效期、原因和版本。

**Reason:**

- 需求 2 只移除展示字段；API scope 投影与角色成员抽屉保持原语义。

**Verification:**

- `pnpm exec vitest run tests/unit/v27UserRoleBindings.spec.ts tests/unit/systemUsersPage.spec.ts tests/unit/v27RoleMembersDrawer.spec.ts` → PASS 41/41

### Step 6 Completed

**Modified:**

- `docs/05-ui-guidelines.md`
- `frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts`

**Changes:**

- 更新 UI 指南第 110 行，分配角色不展示业务范围字段。
- E2E 用真实 `role-select` 多选替换旧 `role-add-*`，并断言分配抽屉无业务范围。
- 真实浏览器用例可被 `playwright.real.config.ts` 正确发现（2 tests listed）。

**Reason:**

- 文档与需求对齐；过期 E2E 选择器必须先修复才可能提供闭环证据。

**Verification:**

- `pnpm exec playwright test --config=playwright.real.config.ts tests/e2e/real/v27-frontend-business-permission.spec.ts --list` → 2 tests listed
- 实际浏览器执行 → NOT RUN（本机 8000/5174 未启动，`V27_IAM_BROWSER_*` 环境变量未设置）

### Step 7 Completed

**Modified:**

- 无生产代码变更；执行验证

**Changes:**

- 按 Verification Checklist 执行聚焦测试、typecheck、lint、build、后端回归、OpenAPI、capability、arch。

**Verification:**

- 聚焦 Vitest 5 specs → PASS 89/89
- `pnpm typecheck` → PASS
- 变更文件定向 ESLint（`--max-warnings=0`）→ PASS
- 全仓库 `pnpm lint` → FAIL（仅 `PayrollRunDetailPage.vue`、`PayrollWorkspacePage.vue` 既有 532 个 `vue/html-indent` warning，基线在 `main` 同样存在）
- `VITE_API_MODE=http pnpm run build` → PASS
- 后端相关 PHPUnit → PASS（56 tests, 1917 assertions）
- `node deploy/scripts/openapi-lint.mjs` → PASS（348 paths, 447 operations）
- `pnpm openapi:validate` → PASS（valid，16 既有 warning）
- `php artisan capability:audit` → PASS
- `php artisan arch:test` → FAIL（既有 `Workflow/Services/PayrollApprovalWorkflowService.php:159` 模块边界违规，`main` 基线同样存在）
- `pnpm ui-permissions:check` → PASS
- 真实浏览器 E2E → NOT RUN

---

## 8. Plan Adjustment

执行阶段如发现影响范围扩大、原计划不准确或需要额外文件，在此记录：

### Adjustment 1

**原计划:**

- Step 3 验证 `v27RoleAuthorizationDrawer.spec.ts`，未计划处理该文件中的 `BINDING` 相关用例。

**新发现:**

- `main` 基线该文件已有 2 个失败用例，原因是最新提交 `3a381f0c` 已退役 `BINDING` 锚点模式，但测试仍断言旧行为。
- `BINDING` 在 `frontend/src` 与 `backend/app` 的生产代码中已无锚点模式残留，仅测试保留过期引用。

**为什么需要调整:**

- 不清理这 2 个过期用例，Step 3 的验证命令无法在干净基线上通过，且失败与本计划无关。
- 该文件本来就在本计划 Step 3 修改范围内，因此删除过期用例不构成新的生产范围。

**新增修改范围:**

- 删除 `v27RoleAuthorizationDrawer.spec.ts` 中两个依赖已退役 `BINDING` 模式的用例。
- 保留 `grant with array anchor mode` 快照校验用例；不恢复 `BINDING` 兼容路径。

**用户确认:**

- 用户以「BINDING 不是已经彻底移除了吗」确认生产路径已移除，同意按过期测试清理处理。

### Adjustment 2

**原计划:**

- 全仓库 `pnpm lint` 预期通过。

**新发现:**

- 全仓库 lint 在基线 `main` 上已有 532 个 `vue/html-indent` warning，仅位于 `PayrollRunDetailPage.vue` 与 `PayrollWorkspacePage.vue`。
- 同样，`arch:test` 在基线存在 1 个既有 Workflow→Payroll 模型导入违规。

**为什么需要调整:**

- 这些失败与本次需求无关，修复它们属于计划外重构，违反最小修改范围。

**新增修改范围:**

- 无代码变更。仅将全仓库 lint 与 arch 记录为既有基线失败，并以变更文件定向 lint 提供本次证据。

---

## 9. Final Report Template

Coding 完成后按以下结构输出：

# Implementation Result

## Changed Files

| File | Change |
| ---- | ------ |

## Completed Steps

- Step 1
- Step 2

## Verification Result

说明实际执行的命令、退出码、通过数量和失败信息。

## Remaining Risks

说明已知风险和未覆盖场景。

## Final Summary

简要说明本次修改完成内容、未修改内容以及是否符合原始 Mini Plan。
