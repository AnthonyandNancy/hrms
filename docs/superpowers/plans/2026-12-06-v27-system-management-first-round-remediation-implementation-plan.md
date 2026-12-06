# V2.7 System Management First-Round Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复系统管理首轮 7 项可见缺陷：角色树目录入口噪声、页面名称换行、节点权限入口不完整、技术关系重复入口、自定义 UI 权限项、角色分配错误反馈、分配角色与业务范围交互混淆。

**Architecture:** 保持现有单一 IAM 授权路径。目录入口仍作为内部投影目标存在，只从角色树展示层移除；自定义项只扩展 UI 展示权限，不产生后端 capability；`BINDING` 范围和用户角色绑定语义不变，只把范围配置从“选角色”动作中拆成独立交互。

**Tech Stack:** Vue 3、TypeScript、Pinia、Element Plus、Laravel、PHP 8.4、OpenAPI 3.1、Vitest、PHPUnit、Playwright。

## Global Constraints

- 遵循仓库规则 1–22、ADR-0041、ADR-0042、ADR-0045、ADR-0047、ADR-0048 和 `docs/05-ui-guidelines.md`。
- 每个 `/v1` 路由继续由 capability 保护；不得新增未保护的管理入口。
- IAM 是页面、UI 权限、角色授权和用户角色绑定的唯一写入方。
- 自定义 UI 权限项只能控制前端控件显隐，不能授予 API capability、对象范围或字段档位。
- 目录入口是内部投影目标；只隐藏展示，不删除授权数据或侧栏投影逻辑。
- 首轮保持 `BINDING` 模型；不把角色范围迁移到角色表，不修改 `RoleAuthorityPlanner` 的锚点解析。
- 只修改本计划列出的文件；发现范围扩大时先输出 Plan Adjustment 并等待确认。
- 验证结果必须区分本次新增失败与仓库既有基线失败；未执行项记录为 `NOT RUN`，不得写成 `PASS`。

---

## 1. Goal

### 本次修改目标

1. 角色授权树不再显示“显示目录入口”等系统合成节点，同时保留目录入口授权和侧栏投影语义。
2. 页面目录表的名称、缩进和展开图标保持单行；长名称省略且完整值可读。
3. 目录、菜单、页面、详情页和系统页等所有真实节点都能进入“更改权限”。
4. 页面管理不再提供“技术关系”入口；旧能力关系维护仍保留在权限管理页的明确入口。
5. 页面业务权限支持自由新增权限项和操作键，并能在角色树、会话投影和撤权链路中闭环。
6. 用户分配角色时，本地校验和服务端失败统一通过中文 Toast 反馈，同时保留字段级提示和草稿。
7. “分配角色”与“配置业务范围”在交互上分层；`BINDING` 角色未配置范围时明确显示未生效，不静默产生零授权。

### 不包含内容

- 不删除目录入口授权数据或 `entry_permission` 字段。
- 不删除 `PagePermissionDrawer.vue` 或 `/v1/system/pages/{pageCode}/permissions`。
- 不让自定义 UI 权限项成为后端 capability、API、scope 或 field ceiling。
- 不把 `BINDING` 全部改成 `FIXED`。
- 不做角色级数据范围迁移，不修改 `user_role_anchors`、`authority_bindings` 表结构。
- 不重构整个权限模型，不顺手修改其他业务模块。
- 不在首轮实现“自定义权限项自动绑定 Vue 控件”；首轮只标记“自定义，需前端代码消费”。

### 成功标准

- 角色授权抽屉中不再出现“显示目录入口”。
- 页面名称与展开图标在同一行；目录行也有“更改权限”；页面管理无“技术关系”。
- 管理员可输入新的 `permission_key` 和 `operation_key`，保存后可在角色树授予，并出现在 `/me/permissions`。
- 自定义权限项不产生任何后端能力；`iam:sync-catalog` 不覆盖、不退役自定义项。
- 角色分配的所有失败路径都有中文 Toast，草稿保留。
- `BINDING` 角色未配置范围时不能静默保存为已生效。
- 聚焦 Vitest、PHPUnit、typecheck、lint、OpenAPI、capability audit 和 arch test 按本计划执行并记录真实结果。

---

## 2. Current Understanding

### 2.1 角色授权树中的“显示目录入口”

调用链：

1. `backend/app/Modules/IAM/Authorization/PageCatalogRepository.php`
   - `withDirectoryEntryTemplates()` 为每个 `DIRECTORY` 生成合成权限项：
     `nav.directory.entry.<sha256(page_code)> / read`，中文名“显示目录入口”。
2. 同步命令把合成项写入 `iam_ui_permissions`。
3. `PageCatalogRepository::uiNodes()` 返回：
   - `entry_permission: { permission_key, operation_key }`；
   - `ui_permissions` 中的同一合成项。
4. `frontend/src/modules/platform/roleTreeSelection.ts`
   - `buildRoleTree()` 在 `isDirectory && source.entry_permission` 时创建可见 `OPERATION` 子节点；
   - `ui_permissions` 中同键合成项还会再生成一个 `PERMISSION` 节点。
5. `frontend/src/modules/platform/components/RoleUiPermissionTree.vue` 直接渲染节点 `label`。

目录入口同时被 `backend/app/Modules/IAM/Authorization/PermissionProjection.php` 的 `buildMenuDirectory()` 消费，用于没有可见子菜单时仍显示目录。不能只删数据。

### 2.2 页面名称换行

`frontend/src/modules/platform/pages/SystemPagesPage.vue` 的 `#cell-name_zh` 根节点是块级 `<div>`。Element Plus 树表把缩进和展开图标放在同一个单元格内，块级根节点导致图标和名称分成两行。共享 `DataTable.vue` 不负责树表图标布局。

### 2.3 “更改权限”只对非目录开放

`SystemPagesPage.vue` 当前条件包含 `row.type !== 'DIRECTORY'`。后端 `PageUiPermissionService::node()` 和 `SystemPageUiPermissionsView.vue` 本身不排除目录，限制只在页面表按钮条件。

### 2.4 “技术关系”入口

`SystemPagesPage.vue` 的“技术关系”按钮打开 `PagePermissionDrawer.vue`。该抽屉同时请求：

- `/v1/system/pages/{pageCode}/ui-permissions`
- `/v1/system/pages/{pageCode}/permissions`

它与“更改权限”形成重复入口。`PagePermissionDrawer.vue` 仍被 `SystemPermissionsPage.vue` 的“关联页面 → 打开页面权限”使用，不能删除组件。

### 2.5 新增权限项不是自由输入

`frontend/src/modules/platform/components/PageUiPermissionItemDialog.vue` 当前：

- 权限项是 `el-select`，只能选未配置的编译候选项；
- 操作是固定 `el-checkbox-group`，只能勾已有操作；
- 已勾选操作只能改中文名。

后端 `PageUiPermissionService::requestedChanges()` 通过 `PageCatalogRepository::uiPermissionDefinitions()` 构造白名单，未知键返回 `UNKNOWN_UI_PERMISSION` / `UNKNOWN_UI_OPERATION`。`RolePageService::grantableUiPairs()` 也只接受发布白名单中的配对。

### 2.6 分配角色失败提示

`frontend/src/modules/platform/components/UserRoleDrawer.vue` 当前：

- 服务端异常调用 `ElMessage.error()`；
- 本地校验失败只写 `error.value`；
- 模板顶部 `<p data-testid="role-error">` 承担唯一反馈；
- `addBinding()` 遇到 `parameter_error` 静默返回；
- `loadBindings()` 失败只写顶部文本。

### 2.7 分配角色与业务范围

本系统不是若依的“角色即范围”：

- `role_capabilities.anchor_mode = FIXED`：范围属于角色；
- `anchor_mode = BINDING`：角色只声明参数键，具体值属于用户-角色绑定实例。

关键代码：

- `UserRoleBindingService::validateParameters()` 要求每个 `BINDING` 参数恰好提供一次，缺失返回 `BINDING_PARAMETER_REQUIRED`。
- `RoleAuthorityPlanner::grantAnchors()` 找不到 `UserRoleAnchor` 时返回空数组，不产出生效能力。
- `SeedRolePresetsCommand` 对需要具体锚点的能力统一生成 `BINDING`。

因此首轮只能做交互分层，不能直接隐藏范围选择器。

### 2.8 已确认影响范围

- 页面表、角色授权树、页面权限列表、用户角色抽屉和角色成员抽屉。
- IAM `iam_ui_permissions` 模型、页面权限服务、目录投影、角色 UI 权限校验、目录同步命令。
- OpenAPI、生成类型、UI 权限生成物和相关负测。
- 不改 People/Time/Payroll/Workflow 业务模块，不改 payroll/workflow 状态机，不改金额和时间语义。

---

## 3. Implementation Steps

### Step 0

#### Target

- 基线确认与 RED 测试准备。
- 文件：不修改业务代码，只运行现有测试。

#### Current Behavior

现有测试把目录入口同时作为“内部目标”和“可见节点”断言；本地校验测试只断言顶部 `role-error`；页面表没有名称单行和目录行权限测试。

#### Change

运行基线命令并记录：

```bash
pnpm --dir frontend exec vitest run \
  tests/unit/roleUiPermissionSelection.spec.ts \
  tests/unit/systemPagesPage.spec.ts \
  tests/unit/v27UserRoleBindings.spec.ts

cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
  --filter 'V27PageUiPermissionApiTest|RoleUiPermissionAuthorizationApiTest|V27FrontendUiPermissionProjectionTest'
```

在计划执行日志中记录每条命令的退出码和失败分类：

- 基线既有失败；
- 本次预期 RED；
- 环境阻塞（如 MySQL 未启动）。

#### Reason

先建立可复现基线，避免把仓库既有失败误算成本次回归。

#### Risk

基线可能已有 Workflow→Payroll `arch:test` 或 PHPStan 既有诊断，需单独记录。

#### Verification

命令输出保存到 `evidence/v27-system-management-first-round/`，只记录，不修改业务代码。

---

### Step 1

#### Target

- 需求 1：角色授权树隐藏目录入口。
- 文件：
  - `frontend/src/modules/platform/roleTreeSelection.ts`
  - `frontend/src/modules/platform/components/RoleUiPermissionTree.vue`
  - `frontend/tests/unit/roleUiPermissionSelection.spec.ts`
  - `frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts`

#### Current Behavior

`buildRoleTree()` 为 `entry_permission` 创建可见 `OPERATION` 节点；同一合成项还可能在 `ui_permissions` 中生成 `PERMISSION` 节点。

#### Change

1. 在 `roleTreeSelection.ts` 增加判定：

```ts
function isDirectoryEntryKey(permissionKey: string): boolean {
  return permissionKey.startsWith('nav.directory.entry.')
}
```

2. 修改 `buildRoleTree()`：

- 仍为目录 `entry_permission` 创建内部 `GrantTarget`；
- 不再创建可见 `entryNode`；
- 仍把该 target 加入目录页面节点的 `ownTargets` 和分支索引；
- 遍历 `source.ui_permissions` 时，凡是目录合成项（`isDirectory` 且 `isDirectoryEntryKey(permission.permission_key)`）跳过可见 `permissionNode`；
- 不跳过目录下真实自定义权限项。

3. 在 `RoleUiPermissionTree.vue` 渲染层增加第二道保护：

```ts
function isSyntheticDirectoryEntry(node: RoleTreeNode): boolean {
  return node.kind === 'DIRECTORY'
    || (node.kind === 'PERMISSION' && node.page_code.startsWith(''))
      ? false
      : false
}
```

实际过滤条件放在节点可见集合构建处：

```ts
function visibleNodes(nodes: RoleTreeNode[]): RoleTreeNode[] {
  return nodes
    .filter((node) => !(node.kind === 'PERMISSION' && node.key.includes('nav.directory.entry.')))
    .map((node) => ({ ...node, children: visibleNodes(node.children) }))
}
```

最终实现应使用节点 key 或 permission key 的稳定判定，不依赖中文 label。

4. 测试更新：

- 原“目录入口可见”断言改为“目录入口不可见”；
- 保留 `built.index.get('directory:directory-1')` 中目录入口 target 数量为 1 的断言；
- 增加目录下自定义业务权限项仍可见的 fixture 和断言；
- 增加保存后重开目录状态不变的断言。

#### Reason

用户要删除的是无关文本节点，不是目录入口授权能力。保留内部 target 可避免侧栏目录消失。

#### Risk

- 过滤过宽会隐藏目录真实自定义操作。
- 删除 target 会破坏目录侧栏显示。
- `getRoleTreeCheckState` 可能因缺少节点而无法显示半选，需要确认索引仍包含入口。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/roleUiPermissionSelection.spec.ts tests/unit/v27RoleAuthorizationDrawer.spec.ts
pnpm --dir frontend exec vitest run tests/e2e/real/v27-frontend-business-permission.spec.ts --runInBand
```

预期：目录入口文本不存在；目录真实业务操作存在；目录分支全选/清空/保存回显不变。

---

### Step 2

#### Target

- 需求 2：页面名称列单行。
- 文件：
  - `frontend/src/modules/platform/pages/SystemPagesPage.vue`
  - `frontend/tests/unit/systemPagesPage.spec.ts`

#### Current Behavior

`#cell-name_zh` 根节点是块级 `<div>`，Element Plus 展开图标与名称分成两行。

#### Change

1. 模板改为：

```vue
<template #cell-name_zh="{ row }">
  <div class="page-name-cell" :title="String(row.name_zh ?? '')">
    <strong class="page-name-cell__text">{{ row.name_zh }}</strong>
    <span v-if="row.locator" class="muted small page-name-cell__locator"> · 定位</span>
    <el-collapse v-if="technicalOpen" class="page-name-cell__technical small muted">
      <el-collapse-item title="管理员技术详情">
        <p class="mono">{{ row.page_code }}</p>
        <p v-if="row.description" class="muted">{{ row.description }}</p>
      </el-collapse-item>
    </el-collapse>
  </div>
</template>
```

2. 增加局部样式，只作用于本页：

```css
.page-name-cell {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
  white-space: nowrap;
}

.page-name-cell__text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.page-name-cell__locator {
  flex: none;
}

.page-name-cell__technical {
  flex-basis: 100%;
  white-space: normal;
}
```

3. 不修改 `DataTable.vue`，不覆盖全局 `.el-table__cell` 或 `.el-table__expand-icon`。

4. 增加组件测试：

- `#cell-name_zh` 根节点包含 `page-name-cell` 类；
- `page-name-cell__text` 设置 `title` 完整名称；
- 技术详情折叠区存在时不会让名称文本变成块级；
- 长名称 fixture 的 `title` 等于完整名称。

#### Reason

这是页面槽位布局问题，不需要改共享表格。

#### Risk

- `white-space: nowrap` 可能让长名称撑破单元格；通过 `min-width: 0` 和 `text-overflow` 控制。
- 技术详情折叠区仍要能换行，不能继承 `nowrap`。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/systemPagesPage.spec.ts
```

浏览器检查 1440×900、1024×768、390×844：名称和图标同一行，无重叠，表格内部可横向滚动。

---

### Step 3

#### Target

- 需求 3：所有非定位节点开放“更改权限”。
- 文件：
  - `frontend/src/modules/platform/pages/SystemPagesPage.vue`
  - `frontend/tests/unit/systemPagesPage.spec.ts`
  - `frontend/tests/unit/systemPageUiPermissionsView.spec.ts`

#### Current Behavior

按钮条件包含 `row.type !== 'DIRECTORY'`，目录行不显示“更改权限”。

#### Change

1. 将“更改权限”按钮条件改为：

```vue
v-if="canBindPermissions && canReadPermissions && canReadUiPermissions && !row.locator && !loadError"
```

2. 保留 `openUiPermissions(row.page_code)` 事件，不改路由。
3. 目录节点进入权限列表后，无候选权限项时显示空态和“新增权限”入口。
4. 测试增加：

- 目录行 `page-ui-permissions-dir-people` 存在；
- 点击后 emit `open-ui-permissions`，载荷为目录 `page_code`；
- 定位行没有该按钮；
- 目录空列表时 `SystemPageUiPermissionsView` 显示新增入口。

#### Reason

权限列表后端本来支持任意 `page_code`，入口限制只在页面表。

#### Risk

- 目录没有候选权限时管理员可能误以为页面坏了；必须保留空态说明和新增入口。
- 不能放开 `row.locator`，否则补位定位行会变成可操作对象。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/systemPagesPage.spec.ts tests/unit/systemPageUiPermissionsView.spec.ts
```

预期：目录、菜单、页面、详情页、系统页均可进入权限列表；定位行不可操作。

---

### Step 4

#### Target

- 需求 4：移除页面管理“技术关系”入口。
- 文件：
  - `frontend/src/modules/platform/pages/SystemPagesPage.vue`
  - `frontend/tests/unit/systemPagesPage.spec.ts`
  - `docs/05-ui-guidelines.md`
  - `docs/adr/0048-v27-ui-resource-administration.md`

#### Current Behavior

“技术关系”按钮打开 `PagePermissionDrawer`，页面管理同时加载新 UI 权限和旧 `/permissions` 关系。

#### Change

1. 删除模板中的“技术关系”按钮。
2. 删除 `openTechnicalPermissions()`、`permissionOpen`、`permissionPageCode`、`permissionPageName`。
3. 删除 `PagePermissionDrawer` 的导入和 `<PagePermissionDrawer ... />` 挂载。
4. 保留 `canReadPermissions`，因为“更改权限”按钮仍需要 `iam.permission.read`。
5. 不删除 `PagePermissionDrawer.vue`；`SystemPermissionsPage.vue` 继续使用。
6. 测试断言：

- `[data-testid^="page-permissions-"]` 不存在；
- 点击页面管理行不再请求 `/v1/system/pages/{pageCode}/permissions`；
- `SystemPermissionsPage` 的“关联页面”仍打开 `PagePermissionDrawer`。

7. 文档更新：

- 页面管理日常入口只有“更改权限”；
- 技术关系维护从权限管理页的明确入口进入。

#### Reason

去掉重复入口，同时不破坏权限管理页已有技术关系维护能力。

#### Risk

- 误删 `PagePermissionDrawer.vue` 会破坏 `SystemPermissionsPage`。
- `canReadPermissions` 不能一起删，否则“更改权限”会被误隐藏。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/systemPagesPage.spec.ts tests/unit/systemPermissionsPage.spec.ts tests/unit/systemPagePermissionWorkspace.spec.ts
```

预期：页面管理无技术关系；权限管理页旧抽屉仍可用。

---

### Step 5

#### Target

- 需求 5 后端：自定义 UI 权限项。
- 文件：
  - 新增 `backend/database/migrations/2026_12_06_000100_add_origin_to_iam_ui_permissions.php`
  - `backend/app/Modules/IAM/Models/IamUiPermission.php`
  - `backend/app/Modules/IAM/Services/PageUiPermissionService.php`
  - `backend/app/Modules/IAM/Authorization/PageCatalogRepository.php`
  - `backend/app/Modules/IAM/Services/RolePageService.php`
  - `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`
  - `backend/app/Modules/IAM/Services/UiPermissionCatalogMaterializer.php`
  - `backend/tests/Feature/IAM/V27PageUiPermissionApiTest.php`
  - `backend/tests/Feature/IAM/V27FrontendUiPermissionProjectionTest.php`
  - `backend/tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php`
  - `backend/tests/Feature/IAM/V27FrontendUiPermissionCatalogSyncTest.php`

#### Current Behavior

后端只接受编译白名单中的 `permission_key + operation_key`。`uiNodes()` 只投影有编译定义的数据库行。`SyncCatalogCommand` 会把不在编译清单中的行标记退役。

#### Change

1. 新迁移：

```php
Schema::table('iam_ui_permissions', function (Blueprint $table): void {
    $table->string('origin', 16)->default('COMPILED')->after('page_code')->index();
    $table->string('source_hash', 64)->nullable()->change();
});
```

历史行由默认值回填 `COMPILED`。迁移只前向，不编辑已合并迁移。

2. `IamUiPermission`：

- `origin` 加入 `$fillable`；
- 增加 `origin` 字符串属性说明；
- 不需要在模型中新增业务逻辑。

3. `PageUiPermissionService::requestedChanges()`：

- 保留编译项白名单校验；
- 新增自定义项分支：
  - 新增 `permission_key` 必须非空、长度 ≤120、全局唯一；
  - 新增 `operation_key` 必须非空、长度 ≤64、同一权限项内唯一；
  - 不允许自定义 `permission_key` 与另一页面的键冲突；
  - 不允许自定义操作混入已有编译权限键；
  - 配置项至少一个操作；
  - 自定义项默认 `kind = RESOURCE`。
- 校验失败返回明确 reason：
  - `CUSTOM_PERMISSION_KEY_REQUIRED`
  - `CUSTOM_PERMISSION_KEY_CONFLICT`
  - `CUSTOM_OPERATION_KEY_REQUIRED`
  - `CUSTOM_OPERATION_KEY_DUPLICATE`
  - `CUSTOM_PERMISSION_REQUIRES_OPERATION`

4. `PageUiPermissionService::replace()`：

- 在 `$before = $this->detail($node)` 之后、构建最终 changes 之前，创建缺失的自定义行；
- 自定义行属性：
  - `origin = CUSTOM`
  - `source_present = true`
  - `configured = true`
  - `state = ACTIVE`
  - `catalog_version = 当前发布的 version`
  - `source_hash = null`
  - `kind = RESOURCE`
- 删除/减少仍调用 `removedPairs()`、`uiPermissionImpact()`、`recoveryBlockers()`；
- 新增项不产生 capability 校验。

5. `PageCatalogRepository::uiNodes()`：

- 编译定义仍从 `uiPermissionDefinitions()` 查找；
- 当定义不存在且 `origin = CUSTOM` 且 `source_present = true` 时，用数据库行构造投影定义；
- 自定义项不产生 `entry_permission`；
- 自定义项必须仍受 `parent_chain_active` 和 `state` 约束。

6. `RolePageService::grantableUiPairs()`：

- 编译项继续按编译定义和当前节点校验；
- 自定义项按 `origin = CUSTOM`、`state = ACTIVE`、`configured = true`、`source_present = true`、当前节点和父链有效判断；
- 跨节点或已停用自定义项不可授予。

7. `SyncCatalogCommand`：

- `uiPermissionPlan()` 跳过 `origin = CUSTOM`；
- `publishUiPermissions()` 不退役自定义项；
- 同步差异不包含自定义项的 `added/changed/retired`。

8. `UiPermissionCatalogMaterializer`：

- 继续只物化编译定义；
- 不删除自定义行；
- 不覆盖自定义行文案和状态。

9. 后端测试新增：

- 新建自定义权限项并回读；
- 修改自定义项中文名、说明、排序；
- 删除自定义项并验证影响预览、角色撤权、审计；
- 自定义键与编译键冲突拒绝；
- 自定义键跨页面冲突拒绝；
- 角色保存自定义 UI 权限后 `GET /v1/roles/{id}/authorization` 可见；
- `/me/permissions` 返回自定义 `ui_business_permissions`；
- `iam:sync-catalog` 后自定义项仍存在；
- 自定义项不会产生 `capabilities` 授权或 `AuthorityBinding`。

#### Reason

只改前端会被服务端白名单拒绝；不增加 `origin` 会让同步命令把自定义项当退役项清理；不扩展投影和角色校验会让自定义项“配置了但不可授”。

#### Risk

- 自定义 `permission_key` 是全局唯一，跨页面重复会造成角色授权歧义，必须拒绝。
- 自定义项若没有前端消费者，会成为“配置了但不生效”的孤儿项；前端必须标记。
- 删除自定义项必须复用现有撤权事务和 `impact_hash`，不能静默级联删除角色选择。
- 迁移使用 `->change()`，需在 SQLite 测试和 MySQL 8.4 都验证。

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
  --filter 'V27PageUiPermissionApiTest|V27FrontendUiPermissionProjectionTest|RoleUiPermissionAuthorizationApiTest|V27FrontendUiPermissionCatalogSyncTest'
```

预期：自定义项可增删改查、可授予、可投影、删除有审计；同步不覆盖；不产生后端能力。

---

### Step 6

#### Target

- 需求 5 前端与契约：自定义权限项输入和展示。
- 文件：
  - `frontend/src/modules/platform/components/PageUiPermissionItemDialog.vue`
  - `frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue`
  - `frontend/tests/unit/systemPageUiPermissionsView.spec.ts`
  - `docs/openapi/iam.yaml`
  - `docs/openapi/openapi.yaml`
  - `frontend/src/generated/api.ts`

#### Current Behavior

权限项和操作只能从固定候选选择；`snapshotWith()` 对新增键不会加入快照；列表没有来源标记。

#### Change

1. `PageUiPermissionItemDialog.vue`：

- 类型增加：

```ts
export type UiPermissionItem = {
  permission_key: string
  label: string
  kind: string
  responsibility: string
  sort_order: number
  configured: boolean
  origin?: 'COMPILED' | 'CUSTOM'
  operations: UiPermissionOperation[]
}
```

- 创建模式：
  - `permission_key` 使用 `el-input`，`data-testid="page-ui-permission-key"`；
  - 操作使用可增删行：
    - 每行 `operation_key` 输入；
    - 每行 `label` 输入；
    - “添加操作”“删除操作”按钮；
    - 至少保留一个操作。
- 编辑模式：
  - `permission_key` 只读；
  - `operation_key` 只读；
  - `label`、`responsibility`、`sort_order` 可改；
  - 操作中文名可改。
- `input()` 返回：

```ts
{
  permission_key: form.permission_key.trim(),
  label: form.label.trim() || null,
  responsibility: form.responsibility.trim() || null,
  sort_order: Number(form.sort_order) || 0,
  operations: form.operations.map((operation) => ({
    operation_key: operation.key.trim(),
    label: operation.label.trim() || null,
  })),
}
```

2. `SystemPageUiPermissionsView.vue`：

- `snapshotWith()` 支持新增项：

```ts
function snapshotWith(input: UiPermissionItemInput): UiPermissionItem[] {
  const next = catalogSnapshot.value.map((item) => ({
    ...item,
    operations: item.operations.map((operation) => ({ ...operation })),
  }))
  const index = next.findIndex((item) => item.permission_key === input.permission_key)
  const source = permissions.value.find((item) => item.permission_key === input.permission_key)
    ?? dialogItem.value
  if (source === null && index < 0) {
    next.push({
      permission_key: input.permission_key,
      label: input.label ?? input.permission_key,
      kind: 'RESOURCE',
      responsibility: input.responsibility ?? '',
      sort_order: input.sort_order,
      configured: true,
      origin: 'CUSTOM',
      operations: input.operations.map((operation) => ({
        operation_key: operation.operation_key,
        label: operation.label ?? operation.operation_key,
        configured: true,
        publication_state: 'ACTIVE',
        role_usage_count: 0,
      })),
    })
    return next
  }
  // 已存在项：沿用现有替换逻辑，合并 operations
  // ...
}
```

- `payloadFor()` 发送完整权限项快照。
- 列表列增加来源标记：
  - `COMPILED`：已登记
  - `CUSTOM`：自定义
- 自定义项增加提示：“自定义权限项，需前端代码消费后才控制具体控件。”
- 删除自定义项继续走 `previewReduction()` 和 `impact_hash`。

3. OpenAPI：

- `PageUiPermissionItem` 增加 `origin`，`enum: [COMPILED, CUSTOM]`；
- PUT 描述更新：允许当前页面新增自定义 UI 项，但自定义项不产生 API、capability、scope 或 field ceiling；
- 保持 `expected_version`、`catalog_version`、`impact_hash` 语义。

4. 生成物：

```bash
pnpm openapi:generate
pnpm openapi:check
pnpm ui-permissions:check
```

#### Reason

前端必须能构造新项，后端必须接收新项，契约和生成类型必须同步，否则会出现 422 或类型漂移。

#### Risk

- `snapshotWith` 对已存在项和新项的分支必须区分，否则新增项会覆盖旧项。
- 编辑时不能改 `permission_key` 和 `operation_key`，否则会破坏已保存的角色选择和审计追溯。
- 自定义项如果没有消费者，界面必须明确提示，不能假装已生效。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/systemPageUiPermissionsView.spec.ts
pnpm openapi:generate
pnpm openapi:check
pnpm ui-permissions:check
```

预期：输入新权限键和操作键可保存；列表回显“自定义”；角色树可授予；删除有影响预览。

---

### Step 7

#### Target

- 需求 6：分配角色失败统一 Toast。
- 文件：
  - `frontend/src/modules/platform/components/UserRoleDrawer.vue`
  - `frontend/tests/unit/v27UserRoleBindings.spec.ts`
  - `frontend/tests/unit/systemUsersPage.spec.ts`

#### Current Behavior

本地校验只写 `error.value`，顶部文本是唯一反馈；`parameter_error` 静默返回；加载失败只写顶部文本。

#### Change

1. 将错误状态拆为：

```ts
const loadError = ref('')
const actionError = ref('')
```

2. 增加统一失败函数：

```ts
function fail(message: string): void {
  actionError.value = message
  ElMessage.error(message)
}
```

3. 以下路径全部调用 `fail()`：

- `!hasChanges`：`没有需要保存的授权变更。`
- `reason.length < 3`：`请填写至少 3 个字符的变更原因。`
- 日期无效：`请输入有效的 YYYY-MM-DD 日期。`
- 截止日期不晚于起始日期：`有效期截止日期必须晚于起始日期。`
- 有效期重叠：`相同角色和业务范围的有效期不能重叠。`
- 范围未配置：`请先为角色 X 配置业务范围。`
- `parameter_error`：`角色 X 缺少有效绑定参数，不能分配。`
- 服务端 422/403/409/网络/5xx：沿用 `rejectionCopy()`。

4. `loadBindings()` 失败：

- 设置 `loadError`；
- 调用 `ElMessage.error()`；
- 保留“刷新授权”按钮；
- 不把加载错误写进动作错误区。

5. 模板：

- 顶部只保留 `loadError` 的内联错误；
- `actionError` 不再作为唯一展示；
- 字段级错误仍保留在字段旁；
- 成功提示不变。

6. 测试更新：

- 所有本地校验用例增加 `ElMessage.error` spy；
- 断言 `role-error` 不再作为唯一反馈；
- 增加加载失败 Toast；
- 增加 `parameter_error` Toast；
- 保留草稿断言；
- 保留 SoD 确认流程。

#### Reason

角色增删是动作型操作，失败必须动作级可见；字段错误仍应字段级定位。

#### Risk

- 不要把加载错误和动作错误混成一个 ref，否则重试状态会被 Toast 覆盖。
- 不要重复弹同一条 Toast（例如服务端错误既设置 actionError 又调用 fail 两次）。
- 提交中禁用重复提交仍必须保留。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/v27UserRoleBindings.spec.ts tests/unit/systemUsersPage.spec.ts
```

预期：本地校验和服务端失败都有中文 Toast，草稿保留，字段错误仍可见。

---

### Step 8

#### Target

- 需求 7：分配角色与业务范围交互分层。
- 新增 `frontend/src/modules/platform/components/RoleBindingScopeDialog.vue`
- 修改：
  - `frontend/src/modules/platform/components/UserRoleDrawer.vue`
  - `frontend/src/modules/platform/components/RoleMembersDrawer.vue`
  - `frontend/tests/unit/v27UserRoleBindings.spec.ts`
  - `frontend/tests/unit/v27RoleMembersDrawer.spec.ts`
  - `frontend/tests/unit/systemUsersPage.spec.ts`

#### Current Behavior

`UserRoleDrawer` 和 `RoleMembersDrawer` 都把部门/案例/薪资批次选择器直接混在“添加角色/成员”区域；`BINDING` 参数未配置时前端只提示“请选择每项授权的业务范围”。

#### Change

1. 新增 `RoleBindingScopeDialog.vue`：

```ts
export type RoleScopeParameter = {
  key: string
  anchor_type: 'ORG_UNIT' | 'ORG_SUBTREE' | 'CASE' | 'PAYROLL_RUN'
  anchor_id: number | null
  assigned_case?: true
}

const props = withDefaults(defineProps<{
  modelValue: boolean
  roleName: string
  parameters: RoleScopeParameter[]
  assignedCaseParameter?: string | null
  saving?: boolean
}>(), {
  assignedCaseParameter: null,
  saving: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [parameters: RoleScopeParameter[]]
}>()
```

组件内复用：

- `DepartmentPicker` 处理 `ORG_UNIT` / `ORG_SUBTREE`；
- `CasePicker` 处理 `CASE`；
- `PayrollRunPicker` 处理 `PAYROLL_RUN`；
- 保留“按当前待办授权”复选框，仅在 `assignedCaseParameter` 匹配时显示。

2. `UserRoleDrawer.vue`：

- 删除内联 picker 和 `selectedAnchors`；
- `DraftBinding` 保留 `parameters`，但初始 `anchor_id` 仍为 `0`；
- 新增：

```ts
const scopeOpen = ref(false)
const scopeIndex = ref<number | null>(null)
```

- 每个带参数的绑定行显示：

```vue
<el-button
  text
  size="small"
  :data-testid="`binding-scope-${index}`"
  @click="openScope(index)"
>
  {{ binding.parameters.every((parameter) => parameter.anchor_id !== null || parameter.assigned_case) ? '修改范围' : '配置范围' }}
</el-button>
```

- 未配置范围时显示：

```vue
<span class="inline-warning">该角色需要配置业务范围，配置后才生效</span>
```

- `openScope(index)` 把当前参数传给 `RoleBindingScopeDialog`；
- `saveScope(parameters)` 写回 `draft[index].parameters`；
- `save()` 中范围缺失调用 `fail('请先为角色 X 配置业务范围。')`，不提交。

3. `RoleMembersDrawer.vue`：

- 删除 `addAnchors`、`addAssignedCase` 内联表单；
- 新增同样的 `scopeOpen` / `scopeIndex`；
- “添加成员”只负责用户、有效期；
- 增加“配置范围”按钮；
- `addMember()` 前校验所有参数：
  - `anchor_id > 0` 或 `assigned_case === true`；
  - 否则 `error.value` + `ElMessage.error()`；
- `RoleBindingScopeDialog` 与用户抽屉共用。

4. 不修改后端：

- `UserRoleBindingService::validateParameters()` 不变；
- `RoleAuthorityPlanner` 不变；
- `user_role_anchors` 不变；
- 提交 payload 结构不变。

5. 测试：

- `UserRoleDrawer`：
  - 带 `BINDING` 参数的角色显示“配置范围”；
  - 点击打开范围弹窗；
  - 选择部门/案例/薪资批次后写回草稿；
  - 未配置时保存被阻断并 Toast；
  - 配置后可保存，`parameters` 与原结构一致。
- `RoleMembersDrawer`：
  - 添加成员同样走范围弹窗；
  - 成员变更 payload 不变。
- `systemUsersPage.spec.ts`：
  - 角色选择仍是只选角色；
  - 范围在独立步骤配置；
  - 页面级错误和抽屉错误分离。

#### Reason

用户感知上“分配角色”不再混入范围配置；同时保持 `BINDING` 授权语义，避免零授权。

#### Risk

- 不能把范围弹窗做成新的授权模型；它只是编辑同一个 `parameters` 数组。
- 用户管理和角色管理必须共用同一组件，否则两边行为漂移。
- 现有 `RoleMembersDrawer` 的 `queueValidityUpdate` 必须保留原参数，不能因为改 UI 而丢失。
- `assigned_case` 的 `anchor_id = null` 是合法值，校验时不能误判为未配置。

#### Verification

```bash
pnpm --dir frontend exec vitest run \
  tests/unit/v27UserRoleBindings.spec.ts \
  tests/unit/v27RoleMembersDrawer.spec.ts \
  tests/unit/systemUsersPage.spec.ts
```

预期：分配角色只选角色；范围通过独立弹窗配置；未配置不能静默保存；已有绑定和 SoD 流程不变。

---

### Step 9

#### Target

- 文档、契约和全量回归。
- 文件：
  - `docs/05-ui-guidelines.md`
  - `docs/adr/0048-v27-ui-resource-administration.md`
  - OpenAPI 与生成物
  - 本计划文件的 Changed Files Tracking 和 Execution Log。

#### Current Behavior

文档仍把目录入口描述为可授 UI 操作，并把技术关系作为页面管理入口；自定义 UI 权限项没有文档边界。

#### Change

1. 更新 UI 规范：

- 目录入口是内部投影目标，不在角色树显示；
- 页面管理日常入口只有“更改权限”；
- 自定义 UI 权限项只控制前端显示，必须在真实控件消费后才生效；
- 分配角色与范围配置分层，首轮保持 `BINDING`。

2. 更新 ADR-0048：

- 增加“目录入口展示与内部 target 分离”；
- 增加“自定义 UI 项来源 `origin=CUSTOM`”；
- 增加“角色范围交互分层，不改 `BINDING` 语义”。

3. 重新生成：

```bash
pnpm openapi:generate
pnpm openapi:check
pnpm ui-permissions:generate
pnpm ui-permissions:check
pnpm actions:check
pnpm page-model:check
pnpm ui-primitives:check
```

4. 更新本计划：

- 填充 Changed Files Tracking；
- 记录每个 Step 的 Execution Log；
- 记录未执行项和阻塞项。

#### Reason

实现、契约和文档必须同步，否则后续审计会判定实现偏离已批准架构。

#### Risk

生成物必须由脚本生成，不能手改；`ui-permissions:check` 不应因自定义项失败，因为自定义项不进入编译清单。

#### Verification

执行第 5 节完整验证清单，并按 PASS / FAIL / NOT RUN 记录。

---

## 4. Changed Files Tracking

> 本节为执行完成后的实际记录；`UiPermissionCatalogMaterializer.php` 经调查确认无需修改，因此未列入。
> `frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts` 未修改，Playwright 未执行。

| File | Action | Change |
| ---- | ------ | ------ |
| `frontend/src/modules/platform/roleTreeSelection.ts` | Modify | 目录入口保留内部 target，不再生成可见 operation/permission 节点，并跳过 `nav.directory.entry.*` 合成项 |
| `frontend/src/modules/platform/components/RoleUiPermissionTree.vue` | Modify | 渲染层增加合成目录入口过滤 |
| `frontend/tests/unit/roleUiPermissionSelection.spec.ts` | Modify | 断言目录入口不可见、分支 target 保留、目录自定义操作仍可见 |
| `frontend/src/modules/platform/pages/SystemPagesPage.vue` | Modify | 名称槽位单行布局；所有非定位行开放“更改权限”；删除技术关系状态、导入和抽屉挂载 |
| `frontend/tests/unit/systemPagesPage.spec.ts` | Modify | 增加名称单行、目录行权限入口、无技术关系断言；移除旧抽屉页面级测试 |
| `backend/database/migrations/2026_12_06_000100_add_origin_to_iam_ui_permissions.php` | Add | `iam_ui_permissions` 增加 `origin` 并允许 `source_hash` 为空 |
| `backend/app/Modules/IAM/Models/IamUiPermission.php` | Modify | fillable/casts 支持 `origin` |
| `backend/app/Modules/IAM/Services/PageUiPermissionService.php` | Modify | 区分编译项与自定义项；支持自定义项创建、校验、更新、删除与影响预览 |
| `backend/app/Modules/IAM/Authorization/PageCatalogRepository.php` | Modify | `uiNodes()` 投影 `origin=CUSTOM` 项，并输出 `origin` |
| `backend/app/Modules/IAM/Services/RolePageService.php` | Modify | 自定义项可被角色授予和回读 |
| `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php` | Modify | 同步退役逻辑跳过 `origin=CUSTOM` |
| `backend/tests/Feature/IAM/V27PageUiPermissionApiTest.php` | Modify | 新增自定义项 CRUD、撤权、冲突、非法键测试 |
| `backend/tests/Feature/IAM/V27FrontendUiPermissionProjectionTest.php` | Modify | 新增自定义项进入会话投影且不产生能力测试 |
| `backend/tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php` | Modify | 新增自定义项角色授予与回读测试 |
| `backend/tests/Feature/IAM/V27FrontendUiPermissionCatalogSyncTest.php` | Modify | 新增同步保留自定义项测试 |
| `backend/tests/Feature/IAM/PageCatalogApiTest.php` | Modify | 同步目录投影新增 `origin` 字段断言 |
| `frontend/src/modules/platform/components/PageUiPermissionItemDialog.vue` | Modify | 权限键与操作改为自由输入；编辑时键只读；显示来源与未绑定消费提示 |
| `frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue` | Modify | 支持新增自定义项快照、来源列和“需前端代码消费”标记 |
| `frontend/tests/unit/systemPageUiPermissionsView.spec.ts` | Modify | 新增自定义项创建、来源提示测试；适配操作行编辑器 |
| `frontend/src/modules/platform/components/RoleBindingScopeDialog.vue` | Add | 共享的用户角色绑定业务范围配置弹窗 |
| `frontend/src/modules/platform/components/UserRoleDrawer.vue` | Modify | 本地校验与加载失败统一 Toast；范围选择拆为独立弹窗；未配置范围阻断保存 |
| `frontend/src/modules/platform/components/RoleMembersDrawer.vue` | Modify | 复用共享范围弹窗；成员添加与保存失败增加 Toast |
| `frontend/tests/unit/v27UserRoleBindings.spec.ts` | Modify | 覆盖 Toast、范围弹窗、未配置阻断、assigned-case |
| `frontend/tests/unit/v27RoleMembersDrawer.spec.ts` | Modify | 覆盖角色成员范围弹窗与未配置提示 |
| `frontend/tests/unit/systemUsersPage.spec.ts` | Modify | 适配范围弹窗、Toast 和动态绑定行索引 |
| `docs/openapi/iam.yaml` | Modify | 新增加自定义 UI 项说明与 `origin` 字段 |
| `docs/openapi/openapi.yaml` | Modify | 根契约同步 `origin` 与自定义项语义 |
| `frontend/src/generated/api.ts` | Modify | 重新生成 OpenAPI 类型 |
| `docs/05-ui-guidelines.md` | Modify | 同步目录入口、自定义权限项、范围分层和 Toast 口径 |
| `docs/adr/0048-v27-ui-resource-administration.md` | Modify | 记录目录入口展示/内部分离、`origin=CUSTOM` 与 `BINDING` 范围分层 |

---

## 5. Verification Checklist

### 主流程验证

- [ ] 角色授权抽屉不出现“显示目录入口”；目录真实业务权限项可见。
- [ ] 勾选目录、菜单、单个操作，保存后重开，授权状态一致。
- [ ] 页面名称、缩进、展开图标同一行；长名称省略且 `title` 可读。
- [ ] 目录、菜单、页面、详情页、系统页都有“更改权限”。
- [ ] 页面管理无“技术关系”按钮，且不再请求旧 `/permissions`。
- [ ] 目录进入权限列表后无候选时显示空态和新增入口。
- [ ] 输入新的权限键和操作键可保存并列表回显。
- [ ] 自定义项可在角色树授予，保存后重开可见。
- [ ] 分配用户后 `/me/permissions` 返回自定义 UI 操作，`session.uiCan` 为 true。
- [ ] 删除自定义项显示影响角色数，确认后撤回角色选择并写审计。
- [ ] 角色分配的所有本地校验失败都有中文 Toast，草稿保留。
- [ ] `BINDING` 角色未配置范围时不能静默保存；范围通过独立弹窗配置。

### 关联流程验证

- [ ] `PermissionProjection::buildMenuDirectory()`：只授子页面、只授目录自定义操作、只授目录入口三种情况侧栏正确。
- [ ] `PermissionProjection::uiBusinessPermissions()`：自定义项进入会话投影。
- [ ] `RolePageService::grantableUiPairs()`：自定义项可授，停用/删除/跨节点不可授。
- [ ] `RoleAuthorizationDrawer.vue`：半选、全选、`清空分支` 覆盖内部目录入口。
- [ ] `SystemPermissionsPage.vue`：旧 `PagePermissionDrawer` 仍可通过“关联页面”打开。
- [ ] `AppShell.vue` / `router/navigation.ts`：隐藏菜单深链和目录空态不变。
- [ ] `iam:sync-catalog --dry-run` 和正式同步不覆盖、不退役自定义项。
- [ ] 自定义项不产生 `capabilities`、`AuthorityBinding`、scope 或 field ceiling。

### 边界情况验证

- [ ] 自定义权限键重复、操作键重复、空键、超长键、非法字符被拒绝。
- [ ] 自定义键与编译键冲突被拒绝。
- [ ] 自定义键跨页面冲突被拒绝。
- [ ] 新增自定义项后立即删除，影响预览和 `impact_hash` 一致。
- [ ] 自定义项无消费者时列表显示“自定义，需前端代码消费”。
- [ ] 目录无候选权限项时页面不报错。
- [ ] 目录入口授权存在但全部子页面 `menu_visible=false` 时侧栏空态正确。
- [ ] `BINDING` 角色无参数、参数缺失、参数重复、参数不存在均被阻断。
- [ ] `assigned_case` 的 `anchor_id = null` 被视为合法配置。
- [ ] 用户角色抽屉关闭再打开、刷新后错误 Toast 不重复。
- [ ] 分配成功但会话刷新失败时保留成功事实，只提示刷新失败。

### Test

```bash
pnpm --dir frontend exec vitest run \
  tests/unit/roleUiPermissionSelection.spec.ts \
  tests/unit/v27RoleAuthorizationDrawer.spec.ts \
  tests/unit/systemPagesPage.spec.ts \
  tests/unit/systemPageUiPermissionsView.spec.ts \
  tests/unit/systemPermissionsPage.spec.ts \
  tests/unit/systemPagePermissionWorkspace.spec.ts \
  tests/unit/v27UserRoleBindings.spec.ts \
  tests/unit/v27RoleMembersDrawer.spec.ts \
  tests/unit/systemUsersPage.spec.ts
```

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit \
  --filter 'V27PageUiPermissionApiTest|RoleUiPermissionAuthorizationApiTest|PageCatalogApiTest|V27FrontendUiPermissionProjectionTest|V27FrontendUiPermissionCatalogSyncTest|V27UserRoleBindingApiTest'
```

### Build

```bash
pnpm --dir frontend build
```

### Lint

```bash
pnpm --dir frontend lint
cd backend
../.tools/php/php.exe vendor/bin/pint --test
```

### Typecheck

```bash
pnpm --dir frontend typecheck
```

### Contract / Generated / Architecture

```bash
pnpm openapi:generate
pnpm openapi:check
pnpm openapi:validate
node deploy/scripts/openapi-lint.mjs
pnpm ui-permissions:generate
pnpm ui-permissions:check
pnpm actions:check
pnpm page-model:check
pnpm ui-primitives:check
cd backend
../.tools/php/php.exe artisan capability:audit
../.tools/php/php.exe artisan arch:test
```

### Real Closure

- [ ] 使用 MySQL 8.4 和真实 HTTP 创建目录自定义权限项。
- [ ] 新建角色授予自定义项并分配用户。
- [ ] 登录验证前端控件显示/隐藏。
- [ ] 删除自定义项，验证角色选择撤回、审计存在、投影消失。
- [ ] Playwright 覆盖角色树无目录入口、页面名称单行、目录行更改权限、无技术关系、自定义项 CRUD、角色分配 Toast 和范围配置弹窗。

### 记录规则

- [ ] 每条验证记录命令、退出码、环境（SQLite/MySQL/浏览器）。
- [ ] 未执行项标记 `NOT RUN`。
- [ ] 失败项标记 `FAIL`，不得写成 PASS。
- [ ] 仓库既有失败单独列出，并说明与本次改动的关系。

---

## 6. Execution Log

### Step 0 Completed

- Baseline: frontend 57 tests PASS; backend 45 tests PASS.
- Plan matched current code; no Plan Conflict.

### Step 1 Completed

- Modified: `roleTreeSelection.ts`, `RoleUiPermissionTree.vue`, `roleUiPermissionSelection.spec.ts`.
- Result: directory entry remains an internal grant target; no visible `read`/“显示目录入口” node; directory custom operations remain visible.
- Verification: `roleUiPermissionSelection` + `v27RoleAuthorizationDrawer` = 48 tests PASS.

### Step 2/3/4 Completed

- Modified: `SystemPagesPage.vue`, `systemPagesPage.spec.ts`.
- Result: single-line name cell; directory rows receive “更改权限”; technical-relations entry and drawer mount removed from page management.
- Verification: `systemPagesPage` 18 tests PASS; `systemPermissionsPage` + workspace + UI permissions view 22 tests PASS.

### Step 5 Completed

- Modified: migration, `IamUiPermission`, `PageUiPermissionService`, `PageCatalogRepository`, `RolePageService`, `SyncCatalogCommand`, four backend test files.
- Result: `origin=COMPILED|CUSTOM`; custom UI pairs can be created, read, granted, projected and removed with the existing impact/revocation path; sync preserves custom rows; no capability/scope/field ceiling is produced.
- `UiPermissionCatalogMaterializer.php` did not require modification; its compiled-definition filter already leaves custom rows untouched.
- Verification: focused backend suite 111 tests / 941 assertions PASS.

### Step 6 Completed

- Modified: `PageUiPermissionItemDialog.vue`, `SystemPageUiPermissionsView.vue`, `systemPageUiPermissionsView.spec.ts`, OpenAPI source/bundle/generated type.
- Result: free-form permission key and operation rows; custom origin label and unbound-consumer warning; new-item snapshot supported.
- Verification: UI permission view 7 tests PASS; OpenAPI lint/validate/generate/check PASS; UI permission manifest check PASS.

### Step 7/8 Completed

- Modified: `UserRoleDrawer.vue`, `RoleMembersDrawer.vue`, new `RoleBindingScopeDialog.vue`, three frontend test files.
- Result: local validation and load failures use Chinese Toast; scope configuration moved to a shared dialog; unconfigured `BINDING` bindings are marked not yet effective and cannot be saved silently. No backend authorization semantics changed.
- Verification: `v27UserRoleBindings` 27 tests PASS; `v27RoleMembersDrawer` 3 tests PASS; `systemUsersPage` 27 tests PASS.

### Step 9 Completed

- Documentation updated: UI guidelines and ADR-0048.
- Final focused regression: frontend 94 tests PASS; backend 111 tests PASS.
- Full frontend unit suite: 139 files / 1065 tests PASS.
- Typecheck: PASS. Build (`VITE_API_MODE=http`): PASS. Pint: PASS (1668 files). Changed-file frontend ESLint: PASS.
- Product/contract audits: `openapi:check`, `openapi:validate`, `openapi-lint`, `ui-permissions:check`, `actions:check`, `page-model:check`, `ui-primitives:check`, `page-components:check` PASS.
- Capability audit: PASS. PHPStan: 6 pre-existing diagnostics remain outside changed files; no diagnostics in changed files. Architecture audit: 1 pre-existing Workflow→Payroll dependency; 7 non-blocking dynamic-table warnings.
- NOT RUN: real MySQL 8.4 HTTP closed loop; Playwright browser evidence; dedicated `systemPagesPage` visual viewport checks.

### Plan Adjustments

1. `UiPermissionCatalogMaterializer.php` was listed as “Modify” in the original tracking but required no code change; it was removed from actual tracking.
2. `frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts` was listed as “Modify” but no browser execution was available in this session; the unit-level equivalent was added instead and Playwright remains NOT RUN.
3. `PageCatalogApiTest.php` and the `PageCatalogUiPermission` schema required an additional `origin` field to keep the published-node contract and exact-key test synchronized. This was a direct consequence of Step 5, not an expansion of scope.
4. Line-ending normalization was applied only to touched files to remove incidental full-file diffs; content changes were preserved.
