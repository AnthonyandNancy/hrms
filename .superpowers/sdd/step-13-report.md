# V2.7 Step 13 — 角色工作台 UI 交付记录

日期：2026-12-01
分支：`v27-step13-roles-ui`
基线：Step 9A `c10ab4eb`

## 状态

**PARTIAL — 已交付并验证角色列表与授权 drawer/UI；Step 9B/10 生命周期及成员 API 集成未实现。** 未将缺少后端支持的部分报告为完成或 PASS。

## 实现

- 角色列表改为 `SearchPanel` + `DataTable`，支持名称/编号/用途、状态、类型筛选，固定操作列、分页及紧凑行操作。
- 使用真实 `ActionGate` + 当前 `session.canAction('system-roles', action)`，并保留服务端 role action policy 的 `edit/delete/assign_users` 判断。`SUPER_ADMIN` 的编辑/删除/停用操作不提供。
- 新增 `RoleAuthorizationDrawer`、`RoleMembersDrawer`。授权职责独立于列表；通过已存在 Step 9A `GET /roles/{code}/pages` 读取统一页面/授权快照与角色 `version`，通过 `GET /pages/catalog` 读取 `catalog_version`、已发布页面与动作定义，并由代码登记的 action registry 白名单过滤。
- 授权写入仅使用 `PUT /roles/{code}/authorization`，一次提交 `expected_version`、`catalog_version`、`pages`、标准化 grants，并传 `Idempotency-Key`。保存前校验页面 read grant、固定 anchor 对象和显式高风险动作确认；409 保留 draft，并在 drawer 和父页显示冲突提示，不以重新读取覆盖输入。
- `RolePageTree` 使用标准 `ElTree`/checkbox 和搜索；父目录只组织页面或批量选择，不自动授予动作，详情页依赖有明确标记。动作/范围/字段使用固定布局表格、独立多 anchor 行键与 Department/Case/PayrollRun picker，不使用裸 ID 输入。
- 成员抽屉明确提示当前基线无成员查询/变更接口，并 fail-closed 禁用操作；未绕过 Step 10 绑定服务。
- 空角色创建 UI 可展示，但现有 Step 9A `POST /roles` 仍要求至少一个 capability；提交按钮禁用且不发请求。状态停用/恢复操作禁用并标注待 Step 9B。删除仅当服务器返回 role action policy 允许时显示，并在删除前展示引用影响；尚未验证相应生命周期 HTTP 实际闭环。

## 测试证据

### RED

实现前运行原有指定 suite：

```text
pnpm --dir frontend exec vitest run tests/unit/systemRolesPage.spec.ts tests/unit/v27RoleAuthorizationDrawer.spec.ts
```

原有 role workbench 用例通过；授权 drawer 文件当时不存在。随后加入 Step 13 用例并重跑，确认旧 UI 缺共享列表组件、protected/action gating 与授权抽屉，失败原因符合预期。

### GREEN

最终运行完全相同命令：

```text
✓ tests/unit/v27RoleAuthorizationDrawer.spec.ts (3 tests)
✓ tests/unit/systemRolesPage.spec.ts (8 tests)
Test Files  2 passed (2)
Tests       11 passed (11)
Start at    14:07:44
Duration    15.71s
```

覆盖 drawer 真实加载/父页挂载、Step 9A version/catalog/idempotency payload、页面 read 校验、scope picker + field policy 同笔 PUT、409 draft 保留、角色列表 ActionGate、树与 action projection、生命周期控件 fail-closed。

### 静态门禁

- `pnpm typecheck`：**PASS**（最终运行，exit 0）。
- `pnpm lint`：**PASS**（`eslint . --max-warnings=0`，最终运行，exit 0）。
- `git diff --check`：**PASS**（最终运行，无 whitespace errors）。
- 前期 lint 发现并修复一个 tree callback ESLint error 与 Vue SFC 格式 warnings；随后最终 lint 全绿。此前 Vitest 运行出现 SearchPanel 的 `v-model` const-to-let Vue 编译警告；父页改成显式 `model-value` / `update:model-value` 对 reactive query 合并后，最终 Vitest 未再输出该警告。

## NOT IMPLEMENTED / NOT RUN

以下不得作为 Step 13 全量完成证据：

1. **空角色 create：NOT IMPLEMENTED / fail-closed。** Step 9A 后端校验 capabilities 至少一项，前端不发空授权伪造请求；等待获批的 Step 9B 生命周期合同。
2. **角色 rename/copy/delete/disable/activate 完整写流程：PARTIAL / HTTP NOT RUN。** 测试覆盖受支持列表可见性与服务器 action policy gate；本任务没有验证真实后端 lifecycle HTTP 闭环，且当前 main baseline 无计划中的 9B API 全集。无接口的状态动作禁用；不得推断端到端已实现。
3. **成员 query/add/revoke/expiry update：NOT IMPLEMENTED / fail-closed。** 当前 main baseline 没有 `GET /roles/{code}/members` 与 `POST /roles/{code}/member-changes`。等待 Step 9B/10 实际合同和后端原子绑定实现；没有添加/猜测路由，也未实现假写路径。
4. **真实后端 HTTP/feature 集成：NOT RUN。** 本次没有调用 Laravel/MySQL 真实服务端验证授权或生命周期闭环。
5. **真实浏览器/Playwright、小屏宽度布局：NOT RUN。** 当前执行未启动真实浏览器/开发服务；无视觉或 viewport 实测证据。
6. `pnpm gate:all`：**NOT RUN**，不属于本 Step 13 计划要求。

## 变更范围说明

仅修改 Step 13 brief 指定的角色页面、四个共享角色授权组件及两份指定 unit test；添加 brief 指定的授权/成员 drawer 与报告。`SystemRolesPage.vue` 从约 1,000 行旧内联工作台替换为列表 + 职责拆分 drawer；原有基础断言保留并迁移至真实 drawer/page flow。没有修改计划外接口、路由、Action Registry、OpenAPI 或后端文件。
