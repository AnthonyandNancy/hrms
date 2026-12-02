# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在隔离 worktree `v27-iam-remediation` 中完成 V2.7 的代码层闭环：先合入当前 `main` 的 V2.6 收尾，再修复 IAM 用户角色绑定、角色/用户管理、细粒度权限、动作合同、Step15 真实动作与导出缺口，最后重新生成合同产物并执行受影响验证。

**Architecture:** 保留现有 Laravel 模块化单体、单一 IAM capability catalog、单一授权投影和 Vue 3 + Element Plus 共享 UI，不新增第二套 RBAC、角色绑定服务或页面目录。所有新写路径从 `routes/api.php` 进入既有 Controller/Service，经同一事务完成校验、绑定写入、权限 materialization、会话失效和审计；所有合同变更同时更新 OpenAPI、action-input、registry 和生成产物。

**Tech Stack:** PHP 8.4 / Laravel / MySQL 8.4 + SQLite 测试 / PHPUnit / OpenAPI 3.1 / Vue 3.5 / TypeScript / Pinia / Vue Router / Element Plus / Vitest / pnpm / Node.js。

## Global Constraints

- 当前隔离 worktree：`D:\code\ai\factoryHR\.worktrees\v27-iam-remediation`；分支：`v27-iam-remediation`；计划开始时 HEAD：`91d7a006`。
- 当前 `main` 为 `e0cd9060`，比 V2.7 分支多 17 个提交；必须先把 `main` 合入 V2.7，再开始其它实现。
- 不修改已合并 migration；任何 schema 变更使用新的匿名类 forward-only migration。
- 每个表只有一个 owner writer；IAM 授权关系只能由 IAM 模块写入。
- 除既有 public allowlist 外，所有 `/v1` 路由必须 capability-guarded；隐藏菜单和按钮不能替代服务端鉴权。
- 旧 IAM 写路径必须 fail-closed，统一返回 `410 LEGACY_WRITE_RETIRED`；GET 兼容路径只能读取同一授权投影。
- 用户角色绑定一次事务提交全部新增、修改和撤销；不得用前端循环 POST/DELETE 形成半提交。
- 新 IAM 日期输入严格使用 `YYYY-MM-DD`；服务器 UTC；区间半开 `[valid_from, valid_to)`；`valid_to=null` 表示无界；同日起止拒绝。
- 本次使用现有 timestamp 列承载 UTC 零点边界，不执行 ADR-0043 的 DATE shadow 生产 cutover；DATE 影子列、真实源库映射、MySQL RR/锁和 Step16 `--apply` 继续标记 BLOCKED，不能用测试或文档伪造完成。
- 页面可见性与页面访问分离；菜单隐藏不阻止合法深链，页面 DISABLED 才阻止访问。
- 页面授权不自动授予动作；新增页面/权限关系不自动授予角色。
- 至少保留一名可用、可登录、可恢复的超级管理员；普通角色不得持有 wildcard。
- 不修改薪酬算法、工资发布状态机、审批状态机、非 IAM 业务日期算法或员工自助范围。
- 不运行 `pnpm gate:all`、E01–E32、21 模块真实数据矩阵、全量 Playwright 或生产 `iam:migrate-v27 --apply`。
- 只运行受影响的 backend/unit/feature/contract/typecheck/lint/build；未执行项标记 `NOT RUN`，失败项标 `FAIL`，不得报告为 `PASS`。
- 所有 OpenAPI、action-input、registry、generated artifacts 必须同批更新；生成物不得手改。
- 如果执行中发现 Plan 外文件、范围扩大、主分支语义冲突超出本文列出的文件，必须暂停并追加 `Plan Adjustment`，等待确认后继续。

---

## 1. Goal

### 1.1 本次修改目标

1. 将 `main` 的 17 个 V2.6 提交合入 `v27-iam-remediation`，恢复 `ACTION_NOT_GRANTED`、隐藏 `/workspace`、canonical menus、`landingPath` 和共享 UI 行为。
2. 打通 Step 10 用户角色绑定：注册 `GET/PUT /v1/users/{id}/role-bindings`，严格日期输入，全量原子替换，稳定 `binding_id`，并保留历史。
3. 关闭旧 IAM 写路径：`/users/{id}/roles*`、`/users/{id}/bindings` 写和 `/bindings/{id}` 删除均返回 410。
4. 完成角色管理：空角色创建、编辑/复制、停用/恢复、角色详情、角色成员查询和批量成员变更。
5. 完成用户管理：持久化 `display_name`、不信任客户端 `is_privileged`、独立 disable/enable/reset-password/revoke-sessions、编辑用户和用户角色分配。
6. 将 `iam.role.*`、`iam.user.*` 细粒度能力真正接到 route middleware、CommandDefinition、page action、role template 和兼容 grant。
7. 完成 Step15 的真实页面动作映射、四个缺失导出端点、四个 capability gap 的退役/重映射和旧 leave 写 alias 410。
8. 重新生成 OpenAPI、action manifest、page actions、registered resources 和前端 typed client，并更新 Implementation Result 中的真实状态。

### 1.2 不包含内容

- 不执行 ADR-0043 的 DATE 影子列生产 cutover、源库数据迁移或 `iam:migrate-v27 --apply`。
- 不执行真实 MySQL 8.4 双连接 RR/锁/Fiber/lease 验收；缺证据项保持 BLOCKED。
- 不运行全量 `gate:all`、E01–E32、21 模块真实数据矩阵或完整视觉/Playwright 验收。
- 不重构非 IAM 业务模块、薪酬规则、审批状态机或员工自助范围。
- 不新增第二套权限目录、角色绑定服务、导出框架或任意动态组件加载。
- 不把未执行检查写成 PASS，不通过修改 gap 计数或测试预期来伪装完成。

### 1.3 成功标准

- 合并后的 `v27-iam-remediation` 包含 `main` 的全部提交，5 个冲突文件和 6 个自动合并文件的 V2.6/V2.7 语义均保留。
- 新角色绑定 HTTP 路由真实可达；旧 IAM 写路径全部 410 且零写入。
- 空角色可从 UI 创建；角色可停用/恢复；角色成员可在抽屉中查询、添加、更新和撤销。
- 用户可从 UI 创建、编辑、停用/启用、重置密码、撤销会话；不绑定员工也可创建并登录；新账号不自动获得业务角色。
- 细粒度能力真实控制路由和按钮；现有粗粒度管理角色通过兼容 mapping 不丢权。
- `valid_from`/`valid_to` API 全链路 strict date-only；null 无界；同日区间 422；用户在列表和绑定抽屉中的当前角色一致。
- Step15 的 30 个真实 NO_UI 写动作、9 个错误归类为 SERVICE_ACTION 的页面动作、4 个真实按钮但 service 化动作均完成修正；11 个无 UI 动作保留明确原因。
- 四个导出端点真实输出 CSV，按范围/字段裁剪，并有受影响的 feature tests。
- `workflow.template.manage` 重映射；`notification.manage`、`reporting.report.create`、`time.travel.manage` 退役并与模板/兼容 grant 同步；旧 leave 写 alias 410。
- 受影响的 PHPUnit、Vitest、OpenAPI/action generation checks、typecheck、lint 和 build 有真实结果；未运行项明确标记 NOT RUN。

---

## 2. Current Understanding

### 2.1 分支和集成状态

- `main`：`e0cd9060`。
- `v27-iam-remediation`：`91d7a006`。
- 共同基线：`fe5a6c0c`。
- `main` 独有 17 个 V2.6 表单、搜索、浮层、布局和导航提交；V2.7 独有 104 个提交。
- 12 个 V2.7 子分支均已合入隔离分支；worktree 当前 clean。
- `git merge-tree --write-tree --name-only main HEAD` 预检冲突：
  - `frontend/src/modules/platform/pages/SystemPagesPage.vue`
  - `frontend/src/modules/platform/pages/SystemRolesPage.vue`
  - `frontend/src/router/navigation.ts`
  - `frontend/src/stores/session.ts`
  - `frontend/tests/unit/systemPagesPage.spec.ts`
- 自动合并但必须语义复核：
  - `frontend/src/modules/platform/pages/SystemUsersPage.vue`
  - `frontend/src/router/index.ts`
  - `frontend/src/shared/ui/FormDrawer.vue`
  - `frontend/tests/unit/navigation.spec.ts`
  - `frontend/tests/unit/sharedUiPrimitives.spec.ts`
  - `frontend/tests/unit/shellMenu.spec.ts`
- 已确认语义回归：
  - 合并预览中 `router/index.ts` 丢失 `ACTION_NOT_GRANTED` 的前端能力守卫。
  - V2.7 `navigation.ts` 重新插入 `/workspace`，与 main 隐藏 management workspace 的语义冲突。
  - `navigation.spec.ts` 同时存在“不能有 workspace”和“必须有 workspace”的矛盾断言。
  - `session.ts` 必须同时保留 main 的 `landingPath` 和 V2.7 的 canonical menus/`canPage`/`canAction`。

### 2.2 当前 IAM 数据流

- 前端管理页面：
  - `SystemPagesPage.vue` → `resourceGet/resourcePost/resourcePatch/resourceDelete`
  - `SystemPermissionsPage.vue`
  - `SystemRolesPage.vue`
  - `SystemUsersPage.vue`
  - `UserRoleDrawer.vue`、`RoleMembersDrawer.vue`、`RoleAuthorizationDrawer.vue`
- API 入口：`backend/routes/api.php`
- Controller/Service：
  - `PageAdminController`、`PermissionAdminController`
  - `RoleAdminController`、`RoleAuthorizationController`、`RolePageController`
  - `UserAdminController`、`AuthorizationAdminController`
  - `UserRoleBindingService`、`RoleAdminService`、`RoleAuthorizationService`
- 授权运行时：
  - `PermissionProjection`
  - `RoleAuthorityPlanner`
  - `AuthorizationSnapshot`
  - `AuthorizationMaterializer`
  - `CapabilityAuthorizer`、`RequireCapability`
  - `PermissionProjection` → `/v1/me/permissions` → `session.ts` 的 `accessiblePages/menus/pageActions`
- 合同和生成物：
  - `docs/openapi/iam.yaml` / `docs/openapi/openapi.yaml`
  - `docs/generated/action-input.json`
  - `docs/generated/page-actions.json`
  - `frontend/src/router/registry.ts`
  - `scripts/generate_action_manifest.mjs`
  - `frontend/src/generated/api.ts`、`pageActions.ts`
  - `backend/app/Modules/IAM/Authorization/pageActions.generated.php`
  - `registeredResources.generated.php`

### 2.3 已确认的代码缺口

1. `GET/PUT /v1/users/{id}/role-bindings` 只有 Controller 方法，没有路由、OpenAPI、generated client；前端已调用，实际 404。
2. `POST/DELETE /users/{id}/roles*`、`POST /users/{id}/bindings`、`DELETE /bindings/{id}` 仍可写并返回 200；测试已期望 410。
3. 角色成员接口和 UI 全部缺失。
4. 角色 UI 仍禁用空角色创建、停用/恢复；创建/编辑 payload 丢弃 `kind/status/expires_at`。
5. 用户独立 disable/enable/reset-password/revoke-sessions 和编辑基本信息缺失。
6. 细粒度 `iam.role.*` / `iam.user.*` 已定义但未接到路由、CommandDefinition、page action 和前端判断。
7. IAM 绑定/角色到期仍混用 company business date、timestamp、ISO instant、`datetime-local`。
8. `display_name` 创建时不落库；`is_privileged` 信任客户端；用户列表角色查询遗漏 `state/auth_version/null valid_to`。
9. Step15 未完成：`pnpm actions:check` 当前为 `38 pages / 156 page actions / 89 write gaps / 8 capability gaps`，门禁只是接受缺口。
10. Step16 仅只读盘点：225 条映射全部 `REVIEW_REQUIRED`、0 个 `APPROVED`，`--apply` 硬禁用。
11. `implementation-result.md` 仍记录旧 HEAD 和未合并状态，不符合当前分支事实。

### 2.4 已确认的影响范围

- 直接后端：IAM 路由、Controller、Service、CapabilityCatalog、RoleTemplateCatalog、四个 Step15 export owner Controller。
- 直接前端：四个 IAM 管理页面、角色成员/授权/用户角色组件、Step15 真实动作页面。
- 合同和生成物：OpenAPI、action-input、page actions、registered resources、frontend generated API/page actions、action disposition/gap ledger。
- 测试：IAM HTTP/feature、legacy boundary、role/user UI、navigation/router guard、action manifest、export feature。
- 明确无需修改：PageAdmin/PermissionAdmin 核心 CRUD、RoleAuthorization 原子事务主体、薪酬/审批业务状态机、非 IAM business date 算法。

---

## 3. Implementation Steps

### Step 1

#### Target

- 文件：
  - 修改：`frontend/src/modules/platform/pages/SystemPagesPage.vue`
  - 修改：`frontend/src/modules/platform/pages/SystemRolesPage.vue`
  - 修改：`frontend/src/router/navigation.ts`
  - 修改：`frontend/src/stores/session.ts`
  - 修改：`frontend/tests/unit/systemPagesPage.spec.ts`
  - 复核并必要时修改：`frontend/src/modules/platform/pages/SystemUsersPage.vue`、`frontend/src/router/index.ts`、`frontend/src/shared/ui/FormDrawer.vue`
  - 复核并必要时修改：`frontend/tests/unit/navigation.spec.ts`、`sharedUiPrimitives.spec.ts`、`shellMenu.spec.ts`
  - 修改：`docs/implementation/v27/implementation-result.md`（仅记录基线合并状态）
- 模块：分支集成、共享导航、session 权限投影、V2.6 UI 原语兼容。

#### Current Behavior

- `main` 不是 V2.7 分支祖先；两边各有独立提交。
- 合并预检存在 5 个文本冲突和 6 个语义复核点。
- 当前 preview 会丢失 `ACTION_NOT_GRANTED`，并可能同时保留互相矛盾的 workspace 导航断言。
- 如果不先集成 main，后续 Step15 会基于被 main 重写过的旧页面再次修改，造成返工。

#### Change

1. 在隔离 worktree 执行 `git merge --no-ff main`。
2. 解决 5 个冲突文件，合并原则：
   - `SystemPagesPage.vue`、`SystemRolesPage.vue`：保留 V2.6 FormDialog/FormDrawer/SearchPanel 布局，同时保留 V2.7 API、action key、DataTable、授权抽屉。
   - `navigation.ts`：保留 V2.7 canonical server menus；排除 management `/workspace`；父目录无可见子项不显示。
   - `session.ts`：同时保留 `landingPath`、`accessiblePages`、`serverMenus`、`pageActions`、`canPage`、`canAction`。
   - `systemPagesPage.spec.ts`：保留 V2.6 浮层断言和 V2.7 页面 CRUD/权限断言。
3. 复核 `router/index.ts`：恢复 main 的 `ACTION_NOT_GRANTED` 处理；403 刷新 projection，失权页面退出并清理敏感状态。
4. 复核 `SystemUsersPage.vue`：保留 V2.6 显式 query/filter 行为和 V2.7 用户角色抽屉。
5. 修复 navigation 冲突断言：统一断言 `/workspace` 不出现在 shell menu；服务端 projection 仍可返回，但 visible navigation 过滤。
6. 运行受影响测试，确认无冲突标记并更新 implementation result 的 branch/base/HEAD 事实。

#### Reason

后续所有文件、测试和生成物必须以合并后的唯一代码树为准；先做 Step15 再合 main 会重做 18 个 UI 文件。

#### Risk

- 冲突解决错误会丢失 V2.6 表单间距、离焦关闭、SearchPanel 布局和导航隐藏修复。
- 直接选择 V2.7 或 main 单侧文件会造成语义回归。
- 需要检查自动合并后的测试断言是否互相矛盾，不能只看 Git 无冲突。

#### Verification

```bash
git status --short
git diff --check
rg -n '<<<<<<<|=======|>>>>>>>' frontend/src frontend/tests
pnpm --dir frontend exec vitest run tests/unit/navigation.spec.ts tests/unit/routerPageGrant.spec.ts tests/unit/shellMenu.spec.ts tests/unit/sharedUiPrimitives.spec.ts tests/unit/systemPagesPage.spec.ts
```

预期：

- `git diff --check` 无输出。
- 无 conflict marker。
- workspace 隐藏、`ACTION_NOT_GRANTED`、canonical menus、V2.6 UI 原语测试全部通过。
- 未运行的全量测试不在本步骤声称通过。

### Step 2

#### Target

- 修改：
  - `backend/routes/api.php`
  - `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php`
  - `backend/app/Modules/IAM/Http/Controllers/AuthorizationAdminController.php`
  - `backend/app/Modules/IAM/Services/UserRoleBindingService.php`
  - `backend/app/Shared/Authorization/BindingValidity.php`
  - `backend/app/Modules/IAM/Authorization/PermissionProjection.php`
  - `docs/openapi/iam.yaml`
  - `docs/openapi/openapi.yaml`
- 测试：
  - `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`
  - `backend/tests/Feature/IAM/UserRoleAssignmentApiTest.php`
  - `backend/tests/Feature/Authorization/V27LegacyIamBoundaryTest.php`
- 函数/服务：
  - `UserAdminController::roleBindings`
  - `UserAdminController::replaceRoleBindings`
  - `AuthorizationAdminController::storeBinding`
  - `AuthorizationAdminController::destroyBinding`
  - `UserRoleBindingService::list`
  - `UserRoleBindingService::replace`
  - `UserRoleBindingService::validateCandidates`
  - `UserRoleBindingService::assertNoOverlaps`
  - `UserRoleBindingService::replacementSodRisks`
  - `BindingValidity::whereActiveOn` / `isActiveOn`

#### Current Behavior

- GET/PUT `/users/{id}/role-bindings` 未注册，前端调用 404。
- `valid_from`/`valid_to` validation 使用通用 `date`，service 使用 Carbon 任意解析。
- `list()` 和 `isCurrentWritableBinding()` 使用 `CompanyBusinessDate`、2038 sentinel 和 ISO timestamp。
- 旧写路由仍直接写表；`DELETE /bindings/{id}` 会物理删除并返回 200。
- 用户列表角色查询使用 `$now` 精确比较，未过滤 state/revoked，且排除 null 终止日期。

#### Change

1. 在 `routes/api.php` 注册：
   - `GET /v1/users/{id}/role-bindings`，`whereNumber('id')`，`mfa.enrolled`，`capability:iam.user.read,COMPANY`。
   - `PUT /v1/users/{id}/role-bindings`，`whereNumber('id')`，`mfa.enrolled`，`mfa.step-up`，`capability:iam.user.assign-roles,COMPANY`。
2. 将以下旧写路由指向明确返回 410 的方法或统一 `retiredWrite` adapter：
   - `POST /v1/users/{id}/roles`
   - `DELETE /v1/users/{id}/roles/{roleCode}`
   - `POST /v1/users/{id}/bindings`
   - `DELETE /v1/bindings/{id}`
   - 旧 GET `/users/{id}/bindings` 保留只读兼容。
3. 旧写 410 响应体固定：
   ```json
   {
     "code": "LEGACY_WRITE_RETIRED",
     "message": "此写入接口已退役，请使用用户角色绑定接口。",
     "data": {
       "reason": "LEGACY_WRITE_RETIRED",
       "replacement": "/v1/users/{id}/role-bindings"
     }
   }
   ```
4. `replaceRoleBindings` validation 固定为：
   - `expected_version`: required integer min 1
   - `catalog_version`: required integer min 0
   - `bindings`: present array，maximum 50
   - `bindings.*.binding_id`: optional ULID size 26
   - `bindings.*.role_code`: required string max 64
   - `bindings.*.parameters`: array
   - `bindings.*.parameters.*.key`: required string max 64
   - `bindings.*.parameters.*.anchor_type`: required enum `ORG_UNIT|ORG_SUBTREE|CASE|PAYROLL_RUN`
   - `bindings.*.parameters.*.anchor_id`: required integer min 1
   - `bindings.*.valid_from`: required `date_format:Y-m-d`
   - `bindings.*.valid_to`: nullable `date_format:Y-m-d`
   - `reason`: required min 3 max 255
   - `acknowledge_sod_risk`: boolean
5. `UserRoleBindingService` 使用 `BindingDateRange::fromRequest()`：
   - `valid_from` 存储为 `YYYY-MM-DD 00:00:00` UTC。
   - `valid_to` 存储为 exclusive end 的 `YYYY-MM-DD 00:00:00` UTC；null 表示无界。
   - 同日起止、反向日期、带时间/offset/whitespace 输入均 422。
   - `list()`、`isCurrentWritableBinding()`、overlap、SoD、last-super-admin、scheduled rows 使用同一 `Clock::now()->utc()->toDateString()`。
   - 不再在 IAM binding current/writable 分类中使用 `CompanyBusinessDate`。
   - 输出 `valid_from`/`valid_to` 为 `Y-m-d`，不再输出 ISO instant。
6. `BindingValidity` 支持 nullable end：
   - SQL 使用 `whereNull('valid_to')->orWhere('valid_to','>', dayStart)`。
   - `isActiveOn(?string $validTo)` 支持 null。
   - authority_bindings 的旧非空 sentinel 仍可读取，但新 user_roles 不产生 sentinel。
7. `UserAdminController::index()` 角色查询和角色摘要改为：
   - `state = ACTIVE`
   - `revoked_at IS NULL`
   - `auth_version = users.auth_version`
   - `valid_from <= current UTC date end`
   - `(valid_to IS NULL OR valid_to > current UTC day start)`
   - 角色摘要输出 date-only。
8. `PermissionProjection` 的 role/expiry/date 输出同步改为 UTC date-only；DETAIL grant 的 null `valid_to` 不再触发 `->utc()` 空值错误。

#### Reason

用户角色页面必须调用真实新路由；旧路径若不 fail-closed，会绕过全量事务并物理删除历史。日期语义不一致会导致 UI、列表、planner、materializer 和运行态在日界处产生不同结果。

#### Risk

- 旧客户端会立即收到 410，必须和新前端、OpenAPI、generated client 同批提交。
- `valid_to=null` 支持会影响多个投影查询，必须检查所有 `->utc()` 和 SQL 比较。
- 历史非午夜 timestamp 仍可能存在；本步骤只统一新写入和读取的 IAM 当前日期语义，不执行 DATE shadow cutover。

#### Verification

先写 RED：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27UserRoleBindingApiTest.php tests/Feature/IAM/UserRoleAssignmentApiTest.php tests/Feature/Authorization/V27LegacyIamBoundaryTest.php
```

预期 RED：

- GET/PUT `/role-bindings` 404。
- 旧写路径返回 200 而非 410。
- `valid_from=2026-12-01T00:00:00Z` 未被拒绝。
- null end 在当前角色摘要中缺失。

实现后运行同一命令，预期 PASS。新增断言至少覆盖：

- GET/PUT 真实 HTTP 200。
- 旧 4 类写路由 410 且数据库零写入。
- strict date 422。
- `[2026-12-01,2026-12-02)`：12-01 有效、12-02 无效。
- `valid_to=null` 在列表、投影和角色摘要可见。
- 第二项失败时所有 binding、版本和审计回滚。

### Step 3

#### Target

- 修改：
  - `backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php`
  - `backend/app/Modules/IAM/Services/RoleAdminService.php`
  - `backend/app/Modules/IAM/Services/UserRoleBindingService.php`
  - `backend/routes/api.php`
  - `frontend/src/modules/platform/pages/SystemRolesPage.vue`
  - `frontend/src/modules/platform/components/RoleMembersDrawer.vue`
  - `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`
  - `docs/generated/action-input.json`
  - `frontend/src/router/registry.ts`
  - `docs/openapi/iam.yaml`
  - `docs/openapi/openapi.yaml`
- 测试：
  - `backend/tests/Feature/IAM/V27RoleAdminApiTest.php`
  - `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`
  - `frontend/tests/unit/systemRolesPage.spec.ts`
  - `frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts`

#### Current Behavior

- 后端支持空角色和角色生命周期，但 UI 禁止空角色创建并永久禁用停用/恢复。
- 角色表单提交只包含 `name/purpose`，忽略 `code/kind/status/expires_at`。
- 没有 `GET /roles/{id}`。
- 没有 `GET /roles/{code}/members` 和 `POST /roles/{code}/member-changes`。
- `RoleMembersDrawer.vue` 只显示占位警告。
- 授权抽屉仍读兼容 `/roles/{id}/pages`。

#### Change

1. 增加 `GET /v1/roles/{id}`：
   - 返回 role 基础字段、版本、保护状态、capabilities、页面数和成员计数。
   - 复用 `RoleAdminService::payload/listRow` 的字段，不新增数据模型。
2. 增加 `GET /v1/roles/{code}/members`：
   - 返回 `role_code`、`expected_role_version`、`current`、`history`。
   - `current` 行含 `binding_id`、`user_id`、`username`、`display_name`、`parameters`、`valid_from`、`valid_to`、`granted_by`、`state`。
3. 增加 `POST /v1/roles/{code}/member-changes`：
   ```json
   {
     "expected_role_version": 3,
     "catalog_version": 12,
     "reason": "调整角色成员",
     "changes": [
       {
         "user_id": 12,
         "expected_user_version": 4,
         "operation": "UPSERT",
         "binding_id": "01J...",
         "parameters": [
           {"key": "department", "anchor_type": "ORG_SUBTREE", "anchor_id": 21}
         ],
         "valid_from": "2026-12-01",
         "valid_to": null
       },
       {
         "user_id": 13,
         "expected_user_version": 2,
         "operation": "REVOKE",
         "binding_id": "01J..."
       }
     ]
   }
   ```
   - `changes` 最多 50 个用户。
   - 外层一个事务；user id 排序加锁；复用 `UserRoleBindingService` 的候选校验、anchor 校验、SoD、last-super-admin 和历史保留。
   - 任一用户失败全部回滚；每个受影响用户只 replay 一次。
4. 角色成员 service 方法放在现有 `UserRoleBindingService` 内：
   - `membersForRole(string $roleCode): array`
   - `replaceMembers(string $roleCode, array $changes, ...): array`
   - 不新建 `RoleMembershipService`，避免第二套绑定路径。
5. 前端角色页：
   - 删除 `formBlocked = formMode === 'create'`。
   - 创建 payload 改为 `{code,name,purpose,kind,status,expires_at}`，不发送 `capabilities`。
   - 编辑 payload 发送 `name/purpose/kind/expires_at`；`status` 仍走生命周期接口。
   - 启用停用/恢复按钮；先用 `GET /roles/{id}/disable-preview` 展示受影响用户，再 POST disable/activate。
   - 使用 `ActionGate` 和动作 key：`system.roles.create`、`system.roles.rename`、`system.roles.delete`、`system.roles.copy`、`system.roles.save-authorization`、`system.roles.disable`、`system.roles.activate`、`system.roles.members`。
6. `RoleMembersDrawer`：
   - 顶部显示角色摘要和成员数。
   - 远程搜索 `/v1/users?q=...` 选择账号，不展示员工档案。
   - 表格展示当前/历史绑定、范围、有效期、授予人。
   - 添加/撤销/修改有效期生成 `changes` 数组，保存一次 member-changes。
   - 失败保持输入并显示中文 409/422。
7. `RoleAuthorizationDrawer` 改用 canonical `GET /roles/{id}/authorization`，删除兼容 pages GET。

#### Reason

角色管理必须完成“空角色创建 → 授权 → 分配用户 → 停用/恢复”的完整闭环；成员维护如果绕过同一绑定事务会破坏原子性和历史。

#### Risk

- 角色成员跨用户批量事务复杂，任何逐用户事务都会出现半提交。
- 前端成员抽屉搜索用户需要避免一次加载全部账号。
- 角色停用/恢复必须保持最后超管和引用检查。

#### Verification

先写 RED：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27RoleAdminApiTest.php tests/Feature/IAM/V27UserRoleBindingApiTest.php
cd ../frontend
pnpm exec vitest run tests/unit/systemRolesPage.spec.ts tests/unit/v27RoleAuthorizationDrawer.spec.ts
```

预期 RED：

- `/roles/{id}/members` 404。
- 空角色创建按钮 disabled。
- 生命周期 dropdown item disabled。
- 成员抽屉仍显示“尚未接入”。

实现后预期 PASS。新增断言至少覆盖：

- 空角色创建无 capabilities，DB 无 role_pages/role_capabilities/user_roles。
- 生命周期停用/激活按钮可用且调用正确 API。
- 成员批量：两个用户，一个新增一个撤销，同一事务。
- 第二个用户失败时第一个用户零变化。
- canonical authorization GET 被调用。

### Step 4

#### Target

- 修改：
  - `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php`
  - `backend/routes/api.php`
  - `frontend/src/modules/platform/pages/SystemUsersPage.vue`
  - `frontend/src/modules/platform/components/UserCreateDialog.vue`
  - `frontend/src/modules/platform/components/UserRoleDrawer.vue`
  - 新增：`frontend/src/modules/platform/components/UserEditDialog.vue`
  - 新增：`frontend/src/modules/platform/components/UserResetPasswordDialog.vue`
  - `docs/generated/action-input.json`
  - `frontend/src/router/registry.ts`
  - `docs/openapi/iam.yaml`
  - `docs/openapi/openapi.yaml`
- 测试：
  - `backend/tests/Feature/Authorization/V27LegacyIamBoundaryTest.php`
  - 新增/修改用户管理 feature test
  - `frontend/tests/unit/systemUsersPage.spec.ts`
  - `frontend/tests/unit/v27UserRoleBindings.spec.ts`

#### Current Behavior

- 只有 `PATCH /users/{id}` 状态更新；没有独立 disable/enable/reset-password/revoke-sessions。
- “撤销全部会话”实际重复提交当前 status。
- 无编辑用户和重置密码 UI。
- `store()` 接收但未持久化 `display_name`，且信任客户端 `is_privileged`。
- 用户列表显示名只用员工或 username 回退。
- `UserRoleDrawer` 使用 `datetime-local` 和 ISO instant。

#### Change

1. 增加路由：
   - `POST /v1/users/{id}/disable` → `capability:iam.user.disable,COMPANY`
   - `POST /v1/users/{id}/enable` → `capability:iam.user.update,COMPANY`
   - `POST /v1/users/{id}/reset-password` → `capability:iam.user.reset-password,COMPANY`
   - `POST /v1/users/{id}/revoke-sessions` → `capability:iam.user.revoke-session,COMPANY`
   - 均保留 `mfa.enrolled`/`mfa.step-up`（按现有敏感写规则）并写审计。
2. `UserAdminController`：
   - `changeStatus(int $id, string $status, string $reason)` 抽取现有 updateWithCatalogLock 的状态事务，disable/enable 调用同一方法。
   - `resetPassword`：校验 new_password min 12、reason；事务内锁用户；密码 hash；auth_version+1；重建授权投影；撤销所有会话；审计；不返回密码。
   - `revokeSessions`：锁用户后只调用 `SessionManager::revokeAllForUser`，不改变角色和权限版本；审计。
   - `update`：支持 `display_name/email` 更新；`status` 不再通过 PATCH 修改，返回 422 指向 dedicated endpoints。
   - `store`：持久化 `display_name`；移除 `is_privileged` 客户端输入；新用户 `is_privileged=false`，由服务端后续策略计算。
   - `index`：搜索包含 `display_name`；显示名优先 `users.display_name`，其次员工姓名，最后 username；角色摘要 date-only。
3. 前端：
   - `SystemUsersPage` 行操作增加编辑、重置密码；停用/启用/撤销会话分别调用 dedicated endpoint。
   - 新增 `UserEditDialog`：username 只读，编辑 display_name/email；保存 PATCH `/users/{id}`。
   - 新增 `UserResetPasswordDialog`：新密码、确认密码、原因；不展示旧密码。
   - 所有按钮使用 `ActionGate`/`canAction`。
   - `UserRoleDrawer` 改 strict `YYYY-MM-DD`：
     - 输入 type=date。
     - DTO `valid_from`/`valid_to` 接受 null 或 strict date。
     - `valid_to` 半开；同日起止客户端先阻止，服务端仍 422。
     - overlap 按日期字符串或 UTC millis 计算，不使用 `datetime-local`。
     - 保存一次 PUT；catalog_version=0 仍合法；失败保留输入。
4. OpenAPI 和 action-input 增加：
   - `system.users.edit`
   - `system.users.disable`
   - `system.users.enable`
   - `system.users.reset-password`
   - `system.users.revoke-sessions`
   - `system.users.assign.roles`
   - `system.users.preview`
   - 每个动作对应真实 API/capability。

#### Reason

用户管理必须支持真实账号生命周期，且不能把重置密码、撤会话、停用等不同权限混在同一个状态 PATCH 中。

#### Risk

- reset-password 会 bump auth_version；必须同时重建授权投影，避免正常角色因版本变化丢失。
- revoke-sessions 不应 bump auth_version 或改变角色。
- 撤会话与停用 API 不能共用错误审计。
- display_name 优先级变化会影响现有用户显示。

#### Verification

先写 RED：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Authorization/V27LegacyIamBoundaryTest.php tests/Feature/IAM/V27UserRoleBindingApiTest.php
cd ../frontend
pnpm exec vitest run tests/unit/systemUsersPage.spec.ts tests/unit/v27UserRoleBindings.spec.ts
```

预期 RED：

- dedicated endpoints 404。
- 撤会话仍走 PATCH。
- display_name 刷新后丢失。
- `datetime-local`/ISO instant 仍被发送。
- null end 或 same-day date 未被拒绝。

实现后预期 PASS。新增断言至少覆盖：

- disable 禁用户、撤会话、last-super-admin 保护。
- enable 恢复账号但不恢复已撤销角色。
- reset-password 不返回密码，旧会话失效，角色仍有效。
- revoke-sessions 只撤会话。
- 创建无员工账号成功、无默认角色、display_name 持久化、is_privileged 不接受客户端 true。
- 用户角色 bindings 两个不同范围一次保存。

### Step 5

#### Target

- 修改：
  - `backend/routes/api.php`
  - `backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php`
  - `backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php`
  - `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php`
  - `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php`
  - `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`
  - `frontend/src/router/registry.ts`
  - `docs/generated/action-input.json`
  - `docs/openapi/iam.yaml`
  - `docs/openapi/openapi.yaml`
- 新增：
  - `backend/database/migrations/2026_12_02_000100_bridge_v27_granular_iam_capabilities.php`
- 测试：
  - `backend/tests/Feature/IAM/V27RoleAdminApiTest.php`
  - `backend/tests/Feature/Authorization/V27LegacyIamBoundaryTest.php`
  - 新增 granular capability feature test
  - `frontend/tests/unit/systemRolesPage.spec.ts`
  - `frontend/tests/unit/systemUsersPage.spec.ts`

#### Current Behavior

- `CapabilityCatalog` 已有细粒度能力，但路由和 CommandDefinition 主要仍使用 `iam.role.manage`/`iam.user.manage`。
- 页面 action 和 registry 仍绑定粗粒度码。
- 现有角色只持有粗粒度 grant；直接切换会失权。
- `generate_action_manifest.mjs` 注释承认旧粗粒度能力保留到 Step15 remap。

#### Change

1. 路由 middleware 映射固定为：
   - `GET /roles`、`GET /roles/{id}`、`GET /roles/{id}/pages`、`GET /roles/{id}/authorization` → `iam.role.read`
   - `POST /roles` → `iam.role.create`
   - `PATCH /roles/{id}`、disable、activate → `iam.role.update`
   - `DELETE /roles/{id}` → `iam.role.delete`
   - `POST /roles/{id}/copy` → `iam.role.copy`
   - `PUT /roles/{id}/authorization` → `iam.role.authorize`
   - role members GET → 同时要求 `iam.role.read` 和 `iam.user.read`
   - member-changes、user role-bindings PUT → `iam.user.assign-roles`
   - role-bindings GET、permissions-preview → `iam.user.read`
   - `POST /users` → `iam.user.create`
   - `PATCH /users/{id}` → `iam.user.update`
   - disable → `iam.user.disable`
   - enable → `iam.user.update`
   - reset-password → `iam.user.reset-password`
   - revoke-sessions → `iam.user.revoke-session`
2. `RoleAdminController::definition()` 和 `RoleAuthorizationController` 的 CommandDefinition capability 使用对应细粒度码，不再统一 `iam.role.manage`。
3. `CapabilityCatalog`：
   - 保留旧粗粒度码用于历史读取/迁移映射。
   - 新路由不再依赖旧粗粒度码。
   - `iam.user.revoke-session` 保持当前 code，不另造别名。
4. `RoleTemplateCatalog`：
   - SYSTEM_ADMIN 增加全部 role/user 细粒度管理能力。
   - 普通角色如需角色/用户管理，按现有模板职责补最少必要细粒度 grant。
   - 不在普通角色模板中加 wildcard。
5. 新增兼容 migration：
   - 对持有 `iam.role.manage` 的 role，补齐缺失的 `iam.role.read/create/update/delete/copy/authorize/assign-users` role_capabilities。
   - 对持有 `iam.user.manage` 的 role，补齐缺失的 `iam.user.create/update/disable/reset-password/assign-roles/revoke-session`。
   - 不自动把 `iam.binding.manage` 映射为 `iam.user.assign-roles`；旧 direct binding 写已退役，避免扩大权限。
   - migration 只在缺失时 insert，不删除旧 grant；down 不删除历史。
6. `registry.ts`：
   - `system-roles` capability 改为 `iam.role.read`。
   - `system-users` 保持 `iam.user.read`。
   - `requiredApis` 增加 `/role-bindings`、role members、user dedicated endpoints；移除旧写 route。
   - page action keys 映射到细粒度 capability。
7. `action-input.json` 和 OpenAPI 同步 action key/capability/API/x-action-label。

#### Reason

细粒度权限只有在路由真正校验、页面按钮真正按 action key 判断、已有粗粒度角色被兼容迁移后才成立。

#### Risk

- 兼容 migration 会扩大现有粗粒度管理角色的细粒度能力，但这是保持旧 `manage` 路由等价能力的必要兼容，不能扩大到角色模板外。
- 如果只在 fresh template 加 grant，已有数据库升级后管理后台会 403。
- 旧 `iam.binding.manage` 不能自动映射成角色分配能力，否则会扩大权限。

#### Verification

先写 RED：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27RoleAdminApiTest.php tests/Feature/Authorization/V27LegacyIamBoundaryTest.php
```

预期 RED：

- 只有 `iam.role.manage` 的 actor 访问 role create/delete；路由仍只检查 manage。
- 只有 `iam.user.manage` 的 actor 访问 reset/disable；路由仍只检查 manage。
- page action 仍返回粗粒度 capability。
- 兼容 migration 缺失。

实现后预期 PASS。新增断言至少覆盖：

- actor 只有 `iam.role.read` 时 GET roles 成功，POST roles 403。
- actor 只有 `iam.role.create` 时 POST roles 成功，DELETE roles 403。
- actor 只有 `iam.user.disable` 时 disable 成功，reset-password 403。
- 旧 `role.manage` 角色升级后拥有等价细粒度 grant。
- `binding.manage` 不自动获得 `iam.user.assign-roles`。

### Step 6

#### Target

- 修改：
  - `backend/routes/api.php`
  - `backend/app/Modules/People/Http/Controllers/ContractLifecycleController.php`
  - `backend/app/Modules/People/Services/ContractLifecycleService.php`
  - `backend/app/Modules/Organization/Http/Controllers/OrgUnitController.php`
  - `backend/app/Modules/Organization/Services/OrganizationDirectoryService.php`
  - `backend/app/Modules/Organization/Http/Controllers/PositionController.php`
  - `backend/app/Modules/Organization/Services/PositionService.php`
  - `backend/app/Modules/Talent/Http/Controllers/RecruitmentController.php`
  - `backend/app/Modules/Talent/Services/RecruitmentFunnelService.php`
  - `backend/app/Modules/Workflow/Http/Controllers/TemplateController.php`
  - `backend/app/Modules/Workflow/Services/WorkflowCommandService.php`
  - 现有真实页面动作文件（见 Change 表）
  - `docs/generated/action-input.json`
  - `frontend/src/router/registry.ts`
  - `docs/openapi/openapi.yaml`
  - `docs/audit/2026-11-26-v2-action-gaps.json`
  - `docs/implementation/v27/action-disposition.csv`
- 新增 migration：
  - `backend/database/migrations/2026_12_02_000200_retire_v27_legacy_capabilities.php`
- 测试：
  - 新增 export feature tests
  - 已有各模块 page action/action manifest tests
  - `backend/tests/Contract/ActionManifestParityTest.php`
  - `backend/tests/Contract/OpenApiActionLabelTest.php`
  - `backend/tests/Contract/PagePermissionCoverageTest.php`

#### Current Behavior

- `actions:check` 当前 89 write gaps / 8 capability gaps。
- 30 个真实前端写调用被标为 `NO_UI`。
- 9 个存在真实页面动作的 API 被标为 `SERVICE_ACTION`。
- 11 个无 UI 动作可以继续保持 NO_UI。
- 四个 export capability 无真实端点：
  - `GET /v1/employments/contracts/export`
  - `GET /v1/org-units/export`
  - `GET /v1/positions/export`
  - `GET /v1/recruitment/requisitions/export`
- `workflow.template.manage` 未实际路由；`notification.manage`、`reporting.report.create`、`time.travel.manage` 是宽泛/被替代 capability。
- 旧 leave alias `POST /v1/leave/requests` 和 cancel 仍写 200。

#### Change

1. 将以下 30 个真实页面动作从 `NO_UI` 改为 `PAGE_ACTION`，补 page_code/action_key/API/capability，并在对应页面按钮加 `ActionGate`：

| 页面/组件 | action keys |
| --- | --- |
| `EmployeeFileList.vue` | `deleteDocument`, `uploadEmploymentDocumentFile` |
| `EmployeeProfileSection.vue` | `updateEmployeeCertificates`, `updateEmployeeChangeRequests`, `updateEmployeeContacts`, `updateEmployeeEducation`, `updateEmployeeExperiences`, `createEmployeeCertificates`, `createEmployeeChangeRequests`, `createEmployeeContacts`, `createEmployeeEducation`, `createEmployeeExperiences` |
| `NoticesPage.vue` | `engagementNoticesAcknowledge` |
| `NotificationsPage.vue` | `engagementNotificationsRead` |
| `PerformanceCycleDetailPage.vue` | `performanceReviewsStore`, `calibratePerformanceReview`, `performanceReviewsSubmit` |
| `CandidateCommunicationsPanel.vue` | `recruitmentCandidateCommunicationsStore` |
| `CandidateEvaluationsPanel.vue` | `recruitmentCandidateEvaluationsStore` |
| `CandidateInterviewsPanel.vue` | `recruitmentInterviewsStore` |
| `RequisitionDetailTabs.vue` | `publishRequisitionOpening` |
| `TrainingPlansPanel.vue` | `trainingPlansStore` |
| `TrainingCoursesPanel.vue` | `trainingCoursesStore` |
| `TrainingSessionsPanel.vue` | `trainingSessionsStore` |
| `TrainingEnrollmentPanel.vue` | `trainingEnrollmentsStore`, `trainingEnrollmentsComplete` |
| `TrainingCheckinPanel.vue` | `trainingSessionCheckinsStore` |
| `TrainingExamPanel.vue` | `trainingExamsStore`, `trainingExamsPublish` |
| `TrainingFeedbackPanel.vue` | `trainingFeedbackStore` |

2. 将以下 9 个真实页面动作从 `SERVICE_ACTION` 改为 `PAGE_ACTION`：

| 页面/组件 | action keys |
| --- | --- |
| `SystemPermissionsPage.vue` | `deleteAdminPermissionDraft` |
| `DepartmentMembersPanel.vue` | `addDepartmentMember` |
| `MovementDetailPage.vue` | `transferEmploymentLegalEntity` |
| `EmployeeListPage.vue` | `onboardEmployee` |
| `ContractWorkspacePage.vue` | `createContractTemplate`, `publishContractTemplate` |
| `StatutoryParametersPanel.vue` | `payrollv1_payroll_statutory_parameters_post` |
| `ExportPanel.vue` | `reportingExportsStore` |
| `ReportsPage.vue` | `reportingRun` |

3. 以下 11 个确认当前无前端 UI 调用的动作继续保持 `NO_UI`，并把 reason 写成“当前无前端调用，保留 owner/API”，不能使用泛化占位理由：
   - `softDeleteEmploymentContract` — `DELETE /v1/employment-contracts/{id}`
   - `restoreEmploymentContract` — `POST /v1/employment-contracts/{id}/restore`
   - `attachDocument` — `POST /v1/employments/{employment_id}/documents`
   - `appendTerms` — `POST /v1/employments/{employment_id}/terms`
   - `engagementNoticesRetract` — `POST /v1/engagement/notices/{notice}/retract`
   - `createPerformanceFeedback` — `POST /v1/performance/feedback`
   - `createPerformanceGoal` — `POST /v1/performance/goals`
   - `createPerformanceIndicator` — `POST /v1/performance/indicators`
   - `publishPerformanceTemplate` — `POST /v1/performance/templates`
   - `recruitmentCandidatesStore` — `POST /v1/recruitment/candidates`
   - `createDictionaryEntry` — `POST /v1/system/dictionaries`
4. 四个 export 端点：
   - 复用对应 list service 的过滤条件和字段白名单。
   - 返回 `text/csv; charset=UTF-8`，设置 `Content-Disposition: attachment`。
   - 应用行范围、字段档位和权限校验。
   - 对敏感导出写审计事件。
   - OpenAPI 增加 CSV success schema/response、x-capability、x-action-label。
5. capability gap 处置：
   - `workflow.template.manage`：将 `TemplateController::store` 和 `WorkflowCommandService::createTemplate` 的 capability 从 `workflow.case.admin` 改为 `workflow.template.manage`。
   - `notification.manage`：退役；角色兼容 migration 补 `notification.template.manage` 和 `notification.delivery.manage`。
   - `reporting.report.create`：退役；角色兼容 migration 补 `reporting.definition.manage`。
   - `time.travel.manage`：退役；角色兼容 migration 补现有 `time.travel.request` 和 `time.travel.approve`，不新增宽泛 travel manage 端点。
6. 旧 leave alias 返回 410：
   - `POST /v1/leave/requests`
   - `POST /v1/leave/requests/{caseId}/cancel`
   - replacement 指向 `/v1/time/leave/requests`。
7. 更新 action-disposition/gap ledger 和 generator expectedCounts。只有真实端点、真实按钮和真实 capability 完成后才删除 gap。

#### Reason

Step15 的完成定义是整个系统的页面按钮、API、capability 和对象范围一致；只增加 IAM 页面而不处理真实业务动作，会继续产生“权限有、按钮无”或“按钮有、权限无”的幽灵资源。

#### Risk

- 30/9 个动作分布在 People、Time、Performance、Training、Recruitment、Reporting、Platform；必须先完成 main 合并，否则部分文件语义会被 V2.6 改动覆盖。
- export 必须按范围和字段裁剪，不能只检查页面读权限。
- capability 退役需要兼容已有角色，不然会失权。
- 修改 gap 计数必须与真实 action/API 变化一致，不能先改 expectedCounts。

#### Verification

先写 RED：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Contract/ActionManifestParityTest.php tests/Contract/OpenApiActionLabelTest.php tests/Contract/PagePermissionCoverageTest.php
```

预期 RED：

- 30 个 action 缺失或仍为 NO_UI。
- 9 个页面动作仍缺 API/capability 映射。
- 4 个 export 路由不存在。
- 4 个 capability gap 未处置。
- 旧 leave alias 200。

实现后运行同一命令，预期 PASS。另运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='Export|ActionManifest|PagePermission'
cd ..
pnpm actions:check
```

预期：

- 四个导出端点实际返回 CSV 且范围/字段断言通过。
- 所有真实页面按钮具有 action key/capability/API/middleware/OpenAPI。
- 11 个真 NO_UI 仍有明确 reason。
- 旧 leave alias 410 且零写入。

### Step 7

#### Target

- 修改/生成：
  - `docs/generated/page-actions.json`
  - `docs/generated/action-input.json`
  - `docs/generated/registered-resources.json`
  - `backend/app/Modules/IAM/Authorization/pageActions.generated.php`
  - `backend/app/Modules/IAM/Authorization/registeredResources.generated.php`
  - `docs/implementation/v27/resource-contract.json`
  - `frontend/src/generated/pageActions.ts`
  - `frontend/src/generated/api.ts`
  - `docs/implementation/v27/action-disposition.csv`
  - `docs/audit/2026-11-26-v2-action-gaps.json`
  - `docs/implementation/v27/implementation-result.md`
  - `docs/implementation/v27/release-checklist.md`
- 测试：
  - 受影响 PHPUnit/Vitest 列表见 `## 5. Verification Checklist`

#### Current Behavior

- OpenAPI、action input、frontend generated client 与当前分支实际路由不一致。
- 多个 feature tests 固化旧行为：
  - 空角色创建按钮 disabled。
  - 撤会话走 PATCH。
  - `DELETE /bindings/{id}` 预期 410 但实现 200。
  - role-bindings 只调用 Controller 不验证 HTTP 路由。
- `implementation-result.md` 仍写旧 HEAD、旧未合并状态和过时测试数字。

#### Change

1. 先按 Step 1–6 的真实源码修改更新 OpenAPI 源和 action-input 源。
2. 运行仓库生成器，不手改生成物：
   ```bash
   pnpm actions:generate
   pnpm openapi:generate
   ```
3. 对照 generator 输出更新 expectedCounts，确保计数来自 source，不是手工猜测。
4. 更新测试：
   - `V27UserRoleBindingApiTest` 使用真实 HTTP GET/PUT，而非直接调 Controller。
   - `UserRoleAssignmentApiTest` 统一断言旧写 410。
   - `SystemRolesPage.spec` 移除“创建按钮 disabled”旧断言。
   - `SystemUsersPage.spec` 移除“撤会话走 PATCH”旧断言。
   - `v27UserRoleBindings.spec` 改用 strict date 和 null end。
5. 更新 implementation result：
   - 记录实际 HEAD/merge base。
   - 每一步 PASS/FAIL/BLOCKED/NOT RUN 的真实状态。
   - Step16、DATE shadow、MySQL RR 继续标 BLOCKED/NOT RUN。
6. 更新 release checklist：本次不宣称 production GO。

#### Reason

合同源、生成物、测试和文档必须反映同一代码事实，否则执行后会出现远端 API 与前端 typed client 不一致。

#### Risk

- 运行 generator 前若源合同仍有重复/孤儿 action，生成会失败；必须修复源，不得手工拼接生成物。
- expectedCounts 不能为了绿灯随意修改。
- 生成物改动很大，必须检查 diff 只包含预期合同变化。

#### Verification

```bash
pnpm actions:generate
pnpm openapi:generate
pnpm actions:check
pnpm openapi:validate
pnpm openapi:check
pnpm page-model:check
git diff --check
```

预期：

- generator 成功，无重复 action、未知 API、孤儿 action。
- OpenAPI validate/check 通过；若有既有 warning，逐条记录，不隐瞒。
- 所有生成物 diff 可由源合同解释。
- `implementation-result.md` 不包含与当前 HEAD 矛盾的旧状态。

### Step 8

#### Target

- 修改：
  - `docs/implementation/v27/implementation-result.md`
  - `docs/implementation/v27/release-checklist.md`
  - `docs/implementation/v27/utc-iam-consumer-inventory.md`（仅补本次日期边界实现状态）
- 不修改：
  - `backend/app/Modules/IAM/Console/Commands/MigrateV27IamCommand.php` 的 apply 禁用保护
  - 已合并 migration
  - production/staging/shared DB
- 模块：Step16 和不可伪造外部证据的显式边界。

#### Current Behavior

- `iam:migrate-v27 --apply` 无条件 BLOCKED，225 条 mapping 全部 `REVIEW_REQUIRED`。
- 没有 approved source DB、R01–R09 证据、MySQL RR/锁验证。
- 本次执行范围不包含生产 cutover。

#### Change

1. 保留 `--apply` fail-closed，不把测试环境开关当成生产开关。
2. 在 implementation result 和 release checklist 中明确：
   - 本次完成的是代码层 V2.7 闭环。
   - DATE shadow cutover、MySQL RR/locks、source restore、R08 reconciliation、Step16 apply 均 `BLOCKED/NOT RUN`。
   - 不宣称 production GO。
3. 若执行过程中需要真实源数据库，必须停止并请求独立批准；不得连接共享库或生产库。

#### Reason

用户已确认不做全量门禁和测试，但没有授权伪造生产迁移证据或破坏真实数据；保持 fail-closed 是正确完成条件。

#### Risk

- 如果不明确标注，代码层完成可能被误读成生产迁移完成。
- 任何打开 `--apply` 的行为都会超出本计划，必须 Plan Adjustment。

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G artisan iam:migrate-v27 --dry-run
../.tools/php/php.exe -d memory_limit=1G artisan iam:migrate-v27 --apply --backup-confirmed --reason='plan guard check'
```

预期：

- dry-run 返回 `mutation_enabled=false` 或 `BLOCKED`。
- apply 仍返回 BLOCKED，数据库零写入。
- 不执行真实数据库命令；如测试使用临时 SQLite，输出文件名/环境明确标注。

---

## 4. Changed Files Tracking

执行时每修改一个文件必须在下表追加实际记录；未修改的预期文件不得提前写入。

| File | Action | Reason |
| --- | --- | --- |
| `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Authorization/ManagementShortcutCatalog.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Authorization/PermissionProjection.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Authorization/pageActions.generated.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Authorization/registeredResources.generated.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Console/Commands/BindRoleCommand.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Http/Controllers/AuthorizationAdminController.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Services/RoleAdminService.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/IAM/Services/UserRoleBindingService.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Modules/Organization/Http/Controllers/OrgUnitController.php` | Modify | 有作用域和字段白名单的 CSV 导出 |
| `backend/app/Modules/Organization/Http/Controllers/PositionController.php` | Modify | 有作用域和字段白名单的 CSV 导出 |
| `backend/app/Modules/People/Http/Controllers/ContractLifecycleController.php` | Modify | 有作用域和字段白名单的 CSV 导出 |
| `backend/app/Modules/Talent/Http/Controllers/RecruitmentController.php` | Modify | 有作用域和字段白名单的 CSV 导出 |
| `backend/app/Modules/Time/Http/Controllers/LeaveController.php` | Modify | 旧 leave 写别名 410 退役 |
| `backend/app/Modules/Workflow/Services/WorkflowCommandService.php` | Modify | 流程模板写权限改用专用 capability |
| `backend/app/Shared/Authorization/BindingValidity.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/app/Shared/Authorization/LegacyBindingDateMapper.php` | Modify | IAM 能力、角色绑定、UTC 或退役写实现 |
| `backend/database/migrations/2026_12_02_000100_bridge_v27_granular_iam_capabilities.php` | Add | 前向迁移：权限桥接或旧宽能力退役 |
| `backend/database/migrations/2026_12_02_000200_retire_v27_legacy_capabilities.php` | Add | 前向迁移：权限桥接或旧宽能力退役 |
| `backend/routes/api.php` | Modify | capability 保护的真实路由注册 |
| `backend/tests/Authorization/endpoint_matrix.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Authorization/iam_endpoint_matrix.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Contract/ActionManifestParityTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Contract/IamOpenApiContractTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Contract/OpenApiSchemaContractTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Contract/V27RegisteredResourceContractTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/Authorization/V27LegacyIamBoundaryTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/BindRoleCommandTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/ManagementWorkspaceTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/MeCapabilitiesWildcardTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/RoleAuthorizationApiTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/RolePagesApiTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/SyncCapabilitiesPreservesCustomGrantsTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/UserRoleAssignmentApiTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/V27CatalogSyncTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/V27ExportApiTest.php` | Add | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/V27GranularIamCapabilityApiTest.php` | Add | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/V27PagePermissionApiTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/V27RoleAdminApiTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/V27UserAdminApiTest.php` | Add | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Unit/Authorization/BindingValidityTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Unit/Authorization/CapabilityCatalogCoverageTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Unit/Authorization/CapabilityCatalogTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Unit/Authorization/LegacyBindingDateMapperTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `backend/tests/Unit/Authorization/V27CapabilityCatalogTest.php` | Modify | 后端契约、负向、生命周期或导出回归测试 |
| `docs/audit/2026-11-25-v11-legacy-routes.md` | Modify | 新路由的 legacy ledger 分类 |
| `docs/audit/2026-11-26-v2-action-gaps.json` | Modify | 真实页面动作提升和残余 gap 处置 |
| `docs/generated/action-input.json` | Modify | 由 action/OpenAPI 源重新生成的契约产物 |
| `docs/generated/page-actions.json` | Modify | 由 action/OpenAPI 源重新生成的契约产物 |
| `docs/generated/registered-resources.json` | Modify | 由 action/OpenAPI 源重新生成的契约产物 |
| `docs/implementation/v27/action-disposition.csv` | Modify | 由生成器输出的动作/资源处置契约 |
| `docs/implementation/v27/implementation-result.md` | Modify | 当前代码交付和 BLOCKED 边界结果 |
| `docs/implementation/v27/release-checklist.md` | Modify | 代码层交付状态和生产 NO-GO 边界 |
| `docs/implementation/v27/resource-contract.json` | Modify | 由生成器输出的动作/资源处置契约 |
| `docs/implementation/v27/utc-iam-consumer-inventory.md` | Modify | UTC 日期实现状态及 DATE cutover 未完成说明 |
| `docs/openapi/iam.yaml` | Modify | V2.7 IAM/export 契约和退役写说明 |
| `docs/openapi/openapi.yaml` | Modify | V2.7 IAM/export 契约和退役写说明 |
| `docs/superpowers/plans/2026-12-02-v27-iam-remaining-remediation-implementation-plan.md` | Add | 正式实施计划、Plan Adjustment 和执行记录 |
| `frontend/src/generated/api.ts` | Modify | 重生成的前端 typed action/API 契约 |
| `frontend/src/generated/pageActions.ts` | Modify | 重生成的前端 typed action/API 契约 |
| `frontend/src/mocks/adapter.ts` | Modify | V2.7 隔离整改相关更新 |
| `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/people/departments/components/DepartmentMembersPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/people/employees/components/EmployeeFileList.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/people/employees/components/EmployeeProfileSection.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/people/employees/pages/EmployeeListPage.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/platform/components/RoleMembersDrawer.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/platform/components/StatutoryParametersPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/platform/components/UserEditDialog.vue` | Add | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/platform/components/UserResetPasswordDialog.vue` | Add | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/platform/components/UserRoleDrawer.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/platform/pages/NotificationsPage.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/platform/pages/SystemPermissionsPage.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/platform/pages/SystemRolesPage.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/platform/pages/SystemUsersPage.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/reporting/components/ExportPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/reporting/components/NoticeComposer.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/reporting/pages/NoticesPage.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/reporting/pages/ReportsPage.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/performance/components/PerformanceScoreDrawer.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/recruiting/components/CandidateCommunicationsPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/recruiting/components/CandidateEvaluationsPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/recruiting/components/CandidateInterviewsPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/recruiting/components/RequisitionDetailTabs.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/training/components/TrainingCheckinPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/training/components/TrainingCoursesPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/training/components/TrainingEnrollmentPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/training/components/TrainingEnrollmentTable.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/training/components/TrainingExamPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/training/components/TrainingFeedbackPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/training/components/TrainingPlansPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/modules/talent/training/components/TrainingSessionsPanel.vue` | Modify | 真实业务动作 ActionGate 或生命周期 UI |
| `frontend/src/router/registry.ts` | Modify | 页面 requiredApis 和 IAM capability 对齐 |
| `frontend/tests/unit/BenefitsWorkspace.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/ContractWorkspace.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/DepartmentWorkspace.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/EmployeeListPage.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/EmployeeProfileSection.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/NoticeDetailTabs.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/NotificationAuditWorkspace.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/PerformanceSnapshotWorkspace.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/PerformanceWorkspace.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/RecruitmentWorkspace.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/ReportingWorkspace.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/employeeProfileRetire.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/navigation.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/pageModel.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/platformWorkspaces.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/recruitmentCandidateDetailTabs.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/shellMenu.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/systemPermissionsPage.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/systemRolesPage.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/systemUsersPage.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/v27ActionGate.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/v27RoleMembersDrawer.spec.ts` | Add | 前端 action-gate/生命周期回归测试 |
| `frontend/tests/unit/v27UserRoleBindings.spec.ts` | Modify | 前端 action-gate/生命周期回归测试 |
| `scripts/audit_action_manifest.mjs` | Modify | 动作生成/审计 expectedCounts 与真实源同步 |
| `scripts/generate_action_manifest.mjs` | Modify | 动作生成/审计 expectedCounts 与真实源同步 |

## 5. Verification Checklist

### 5.1 主流程验证

- [ ] main 合并后无冲突标记，`navigation`、`session`、`router` 测试同时通过。
- [ ] 空角色创建成功，DB 无页面、能力或成员授权。
- [ ] 角色授权页面、动作、范围和字段一次原子保存。
- [ ] 角色停用后成员失效、旧会话失效；恢复不恢复历史成员。
- [ ] 用户不绑定员工可创建、可登录，初始无业务角色。
- [ ] 用户角色绑定 GET/PUT 真实 HTTP 可用，两个不同部门角色一次保存。
- [ ] 角色成员批量新增/撤销与用户侧结果、审计一致。
- [ ] 页面/权限两个入口关系一致，新增关系不自动授予角色。
- [ ] 旧 IAM 写路径和旧 leave alias 全部 410 且零写入。
- [ ] 四个导出真实输出 CSV，范围/字段裁剪正确。

### 5.2 关联流程验证

- [ ] `/v1/me/permissions`、服务端菜单、路由守卫、按钮 action 与实际授权一致。
- [ ] 细粒度角色/用户能力控制真实路由；旧粗粒度管理角色通过兼容 migration 不失权。
- [ ] 角色停用/删除时 Workflow/Lifecycle/Engagement 引用返回 409 或明确处置。
- [ ] 用户 disable/reset-password/revoke-sessions 分别产生正确会话和审计结果。
- [ ] 页面隐藏但仍可合法深链；页面 DISABLED 不可访问。
- [ ] main 的 `/workspace` 隐藏和 V2.7 canonical menu 同时成立。
- [ ] action manifest 的 30/9/11/4 分类来自重新核对后的源清单。

### 5.3 边界情况验证

- [ ] `valid_from == valid_to` 422。
- [ ] `valid_from > valid_to` 422。
- [ ] 带时间、offset、空白的日期 422。
- [ ] `[valid_from, valid_to)` 首日有效、截止日无效。
- [ ] `valid_to=null` 在列表、预览、运行态和角色成员中可见。
- [ ] 同角色同范围重叠拒绝；不同部门允许。
- [ ] 第二项失败时全部 binding、auth_version、row_version、审计回滚。
- [ ] 最后超管不可通过 disable、revoke、成员批量、角色改写移除。
- [ ] 角色成员 batch 超过 50 返回 422。
- [ ] 旧写路径 `DELETE /bindings/{id}` 返回 410，不进入 user/catalog lock。

### 5.4 Test

- [ ] `V27UserRoleBindingApiTest` 使用真实 HTTP 路由并 PASS。
- [ ] `V27RoleAdminApiTest` 覆盖空角色、生命周期、详情、成员 PASS。
- [ ] `V27LegacyIamBoundaryTest`/`UserRoleAssignmentApiTest` 覆盖旧写 410 PASS。
- [ ] 新增导出 feature tests PASS。
- [ ] `systemRolesPage.spec.ts`、`systemUsersPage.spec.ts`、`v27UserRoleBindings.spec.ts`、`v27RoleAuthorizationDrawer.spec.ts` PASS。
- [ ] `navigation.spec.ts`、`routerPageGrant.spec.ts`、`sharedUiPrimitives.spec.ts`、`shellMenu.spec.ts` PASS。
- [ ] `pnpm actions:check` PASS，且计数反映真实动作，不保留已实现 gap。

### 5.5 Build

- [ ] `pnpm --dir frontend build` 在受影响代码完成后通过；已有大 chunk warning 单独记录。
- [ ] 不运行全量 Playwright；未运行项标 NOT RUN。

### 5.6 Lint

- [ ] 受影响 PHP 文件 Pint PASS。
- [ ] `pnpm lint` PASS。
- [ ] `git diff --check` 无输出。

### 5.7 Typecheck

- [ ] `pnpm typecheck` PASS。
- [ ] 若仓库既有 PHPStan 错误与本次无关，记录原诊断，不把整仓 PHPStan失败算作本次通过。
- [ ] OpenAPI validate/check 和 generated client check PASS。

---

## 6. Execution Log

本计划刚创建，尚未执行 Coding。

---

## 7. Plan Adjustments

暂无。执行中发现 Plan 外文件、范围扩大、原型不准确或主分支语义冲突超出本文件列出的范围时，必须在此追加：

```text
## Plan Adjustment

原计划：
新发现：
为什么必须调整：
新增修改范围：
影响：
等待确认：
```

---

## Plan Adjustment

原计划：
- Step 2 只修改 IAM 路由、Controller、Service、BindingValidity、PermissionProjection 和 OpenAPI 源，新增 `GET/PUT /v1/users/{id}/role-bindings`；action-input、registry 和生成物统一留到 Step 5/7。
- Step 2 验证期望真实 HTTP GET/PUT 返回 200。

新发现：
- `RequireCapability` 会在控制器前读取 `RegisteredResourceCatalog` 的编译所有权。新路由未进入 action/API 源和 `registeredResources.generated.php` 时，`iam.user.read` 路由返回 `403 PAGE_OWNER_UNKNOWN`。
- 如果等到 Step 5/7 才补 manifest/生成物，Step 2 无法执行其计划中的真实 HTTP 验证；手工修改生成物又违反合同源规则。

为什么必须调整：
- 仓库规则 16 要求路由、合同、动作和生成物同批落地。提前更新 role-binding 路由所有权是使 Step 2 可验证的必要依赖，不是额外功能。

新增修改范围：
- `docs/generated/action-input.json`
- `frontend/src/router/registry.ts`
- 由 `pnpm actions:generate` / `pnpm openapi:generate` 生成的合同和前端产物
- 仅为 role-binding GET/PUT 路由补必要的 page action、required API 和 capability 映射；Step 5 的其他细粒度能力迁移、Step 6 action disposition 和 Step 7 最终生成/文档刷新仍按原计划执行。

影响：
- Step 2 的真实 HTTP 验证可以在不弱化 `RequireCapability` 的情况下完成。
- 生成器可能同时刷新与其他已修改源相关的产物；执行时会检查 diff，只接受可由合同源解释的变化。

等待确认：
- 已获用户确认，按推荐方案执行。

## Plan Adjustment

原计划：
- Step 4 要求在 `docs/generated/action-input.json` 增加 `system.users.preview` 页面动作。

新发现：
- 当前 action manifest 只接受写操作；`GET /v1/users/{id}/permissions-preview` 是读取操作，不能登记为 `PAGE_ACTION`。生成器会拒绝 GET action。

为什么必须调整：
- 为预览增加写动作会破坏页面访问与动作权限分离；预览已经由 `iam.user.read` 页面读取权限和 `canRead` 控制。

新增修改范围：
- 无新增文件。`permissions-preview` 保留在 `system-users.requiredApis`，UI 继续以 `canRead` 显示，不放入 action-input。

影响：
- Step 4 的预览权限仍真实受服务端能力校验，但不会被伪造成写动作；其余用户生命周期动作保持 `PAGE_ACTION`。

等待确认：
- 按用户“直接执行推荐方案”的授权执行。

## Plan Adjustment

原计划：
- Step 6 将 `MovementDetailPage.vue` 的 `transferEmploymentLegalEntity` 从 `SERVICE_ACTION` 提升为 `PAGE_ACTION`。

新发现：
- `MovementDetailPage` 只调用 Workflow Case 的提交、撤回和决策 API，没有调用 `POST /v1/employments/{employment_id}/transfer` 的按钮或写路径。

为什么必须调整：
- 为该 API 伪造一个页面动作会违反“页面按钮、API、capability 一致”的完成定义。

新增修改范围：
- 无新增文件。`transferEmploymentLegalEntity` 保留为显式 `SERVICE_ACTION`，reason 记录“当前无前端调用，保留 owner/API”。

影响：
- Step 6 实际提升 38 个真实页面动作，保留 12 个无 UI 的服务动作；最终 action 计数由真实源重新生成。

等待确认：
- 按用户“直接执行推荐方案”的授权执行。

---

## 8. Self-Review Checklist

- [ ] 目标覆盖：main 合并、Step10、角色/用户闭环、细粒度权限、Step15、导出、旧写 410、生成物。
- [ ] 不包含项明确：DATE shadow、Step16 apply、全量门禁、生产 MySQL。
- [ ] 所有文件路径来自当前仓库。
- [ ] 所有新增 route 有 capability、MFA/CSRF、OpenAPI、action/test 同批要求。
- [ ] 所有 old write 有 410 替代路径和零写入验证。
- [ ] 所有日期输入使用 strict `YYYY-MM-DD`、半开区间、null 无界。
- [ ] 角色成员和用户角色绑定复用同一 service/transaction。
- [ ] 30 个真实 NO_UI、9 个错误 SERVICE_ACTION、11 个真 NO_UI、4 个 export 已明确分类。
- [ ] 未执行项不会被写成 PASS。
- [ ] 执行前等待用户批准。
