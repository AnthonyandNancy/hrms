# 角色范围归属整改（BINDING 退场）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把业务范围的所有权从「用户-角色绑定实例」迁回「角色定义」，使用户管理页的「分配角色」只需选择角色；彻底删除 `BINDING` 锚点模式与 `user_role_anchors` 表。

**Architecture:** 学习若依（RuoYi）`sys_user_role` / `sys_role.data_scope` / `sys_role_dept` 的三层结构——用户只持有角色关系，范围是角色属性。本系统授权引擎（`RoleAuthorityPlanner` + `CapabilityAuthorizer`）已是该语义，`FIXED` 分支直接读 `role_capabilities.anchor_id` 并支持同能力多行 OR 并集，因此**引擎不需重写**，只需把范围从绑定层搬到角色层，并把 `BINDING` 的两种真实语义分别落为 `FIXED` 具体锚点与 `DYNAMIC` 动态解析器。

**Tech Stack:** Laravel 11 / PHP 8.4、Vue 3 + TypeScript、Element Plus、OpenAPI 3.1、PHPUnit、Vitest、Pint、PHPStan。

## Global Constraints

- 单一 IAM / 单一授权路径（AGENTS.md 规则 20）。不得留下第二条写入或判定路径。
- 契约即法律（规则 7、16）。OpenAPI 3.1 是 API 事实来源，路由/契约/生成物/测试必须同步。
- 前向迁移（规则 4）。已合并的 migration 不得编辑，只能新增。
- Element Plus 是唯一 UI 库（规则 14）。不引入第二组件库，不覆盖 `.el-*` 全局内部样式。
- 未经证实不得宣称通过（规则 17、22）。未执行的检查记 `NOT RUN`，失败的记 `FAIL`。
- `BINDING` 必须**彻底退场**：包括字面值、`user_role_anchors` 表、`UserRole::anchors()` 关系、`RoleAuthorityPlanner` 的 `BINDING` 分支、`UserRoleBindingParameterInput` 契约、前端模式选择器。**不允许保留为兼容代码路径。**
- 本系统尚未上线，数据可完全重建；不需要数据迁移脚本，只需重建种子与演示数据。
- 页面表格换行修复只改 `<style scoped>`，不覆盖 Element Plus 内部结构。

---

## 0. Plan Adjustment（自检阶段发现并已修正）

本轮自检对照了代码与实际数据，发现初稿有 8 处与事实不符。**A 项是已核实并获得确认的行为变更（功能级门禁由 403 变 200，行级范围不变），B–H 为文档准确性修正。**

### A. 【行为变更，已确认】去掉 `AssignedCaseAuthority` 的角色/能力硬编码

**初稿**：Step 2 只新增 `AssignedRunAuthority`；Step 12 断言「`assigned_case`（HR_ADMIN 按当前待办）行为不变」。

**新发现**

1. `AssignedCaseAuthority::allowsParameter()` 硬编码：
   ```php
   public const ROLE = 'HR_ADMIN';
   public const CAPABILITY = 'workflow.case.decide';
   return $grant->role_code === self::ROLE
       && $grant->capability_code === self::CAPABILITY
       && $grant->anchor_type === 'CASE' ...;
   ```
2. `EloquentAuthorityBindingRepository:77` 仅在 `$capabilityCode === AssignedCaseAuthority::CAPABILITY` 时注入动态行。
3. 实际数据库有 **3 条** `CASE` 授权：
   | role | capability | anchor_mode |
   |---|---|---|
   | `HR_ADMIN` | `workflow.case.decide` | `BINDING case` |
   | `HR_SPECIALIST` | `workflow.case.decide` | `BINDING case` |
   | `RECRUITER` | `workflow.case.read` | `BINDING case` |
4. 实测运行数据：只有 `demo.hr`（`HR_ADMIN`）产生 `CASE` 类型 `authority_bindings` 行。`HR_SPECIALIST`、`RECRUITER` 的 `CASE` 授权**产出零行**。

**对照若依（源码核实）**

- `SysPermissionService.getMenuPermission()`：按 `role.getPermissions()` 权限串**并集**放行，**不按具体角色特判**。
- `DataScopeAspect.dataScopeFilter()`：`sys_role.data_scope` 是角色静态属性，**写时不阻塞、读时零结果**；无匹配时兜底 `AND dept_id = 0`。
- 结论：若依**不会**因为「某角色没配某项范围资源」而在功能级拒绝该角色。功能级按权限串放行，行级靠范围收敛。

按此原则，`RECRUITER` / `HR_SPECIALIST` 持有 `workflow.case.read` / `workflow.case.decide` 权限串，**本应能进入审批中心**；当前被拒是硬编码造成的缺陷，不是设计。

**当前实际行为（逐层核实）**

1. 路由 `capability:workflow.case.read`（`routes/api.php:622`）**未写锚点参数**。
2. `RequireCapability::handle()`（90-100 行）：`$anchor === SELF && $anchorParameter === null` → 走 `permits()`（**功能级**），不是 `allows()`。
3. `CapabilityAuthorizer::permits()`（182-206 行）：遍历 `matchingBindings()`，返回 `false` 当且仅当集合为空或全部 `taskScoped`。
4. `EloquentAuthorityBindingRepository:77`：**仅在 `capability === 'workflow.case.decide'` 时**注入 `AssignedCaseAuthority::grants()`。
5. `RECRUITER` 的 `CASE` 授权针对 **`workflow.case.read`**，不命中该特判 → `matchingBindings()` 为空 → `permits()` = `false` → **仍 403**。

**因此修复后的行为变化**

| 角色 | 能力 | 修复前 | 修复后 |
|---|---|---|---|
| `RECRUITER` | `workflow.case.read` | **403**（`permits()` 空集） | **200** |
| `HR_SPECIALIST` | `workflow.case.decide` | 动态行仅 `HR_ADMIN` 生效，路由按 `CASE` 锚点判定失败 | 按其被指派案例可 `decide` |

**行级数据可见性**：`CaseQueryService::visibleQuery()`（394-412 行）自行维护成员关系（`requester_user_id` / `tasks.assignee_user_id` / `caseMembers(OBSERVER)` / `decisions.actor_user_id`），不消费 `CASE` 锚点。唯一能短路返回全部的能力是 `workflow.case.admin`，实测**无任何角色拥有它**。故行级范围不变，变化仅发生在功能级门禁。

**这项变化的方向与若依一致**，是修正缺陷而非放宽设计。但它确实改变了可观测行为（两个角色首次能进审批中心），因此**如实记录为行为变更**。

**决策记录**：用户已于本计划批准前确认接受该行为变更（`RECRUITER` 与 `HR_SPECIALIST` 首次可进入审批中心；行级数据可见性不变）。故 Step 2 第 5 点及其新增验证项按本节执行，无需再行确认。

**新增范围（并入 Step 2）**

- `AssignedCaseAuthority::allowsParameter()` 改为纯结构判定，去掉 `role_code` / `capability_code` 条件
- `AssignedCaseAuthority::published()` 与 `configuredBindings()`（137-146 行）同样去掉 `self::ROLE` / `self::CAPABILITY` 硬编码
- `EloquentAuthorityBindingRepository` 改为「该能力在角色侧存在 `DYNAMIC` 声明即注入对应解析器」，不按单一 capability 常量特判
- `PermissionProjection:349` 的 `'source_role' => AssignedCaseAuthority::ROLE` 改为形参传入
- `IamAssigneeDirectory:52` 的 `$roleCode === AssignedCaseAuthority::ROLE` 改为 `allowsParameter()` 结构判定
- `AssignedCaseAuthority::CAPABILITY` 保留（`WorkflowAssigneeConfiguration` 契约仍用），但**不得再用于跨角色判定**
- **新增验证**：修复前记录 `RECRUITER` 对 `GET /v1/cases` 的 403，修复后断言 200 且列表仅含其参与案例

### B. 【文档修正】`RoleAssignmentTest` 已整体失败，应删除而非"改断言"

`POST /v1/users/{id}/roles` 路由已指向 `retiredRoleWrite`（返回 `410`），但 `RoleAssignmentTest` 4 个用例仍测试旧行为。**实测**：

```
Tests: 4, Assertions: 24, Failures: 4.
Expected response status code [201] but received 410.
```

初稿写「Modify：`ROLE_ANCHOR_REQUIRED` 断言替换」是错的——该断言已永远不可达。**改为 Delete 整个文件**，其覆盖的语义由 `V27UserRoleBindingApiTest` 承担。

### C. 【文档修正】`assignRole()` 是不可达死代码，但非"仅剩死代码"

`UserAdminController::assignRole()`（572 行）与 `assignRoleWithCatalogLock()`（577 行）确实无路由指向。初稿称其「仅剩死代码」不够准确：它还持有 `resolveRoleAnchors()` 与 `UserRoleAnchor::query()->create()`（770 行），是 `BINDING` 链路的一部分，删除是正确处置。补充：`V27PagePermissionApiTest:1373` 也断言了 `ROLE_ANCHOR_REQUIRED`，需一并更新。

### D. 【文档修正】`SyncCatalogCommand` 的函数名与遗漏分支

初稿写 `normaliseAnchor()`（1948 行），**实际函数是 `anchorIdentityAllowed()`（1937 行）**。且初稿漏掉了 `templateAnchorPlaceholderAllowed()`（1975 行）——它允许模板角色出现 `FIXED` + `anchor_id === null` + `anchor_key === '0'` 的**无锚点**状态，是 Step 1 删除兜底后必须同步处理的分支。

### E. 【文档修正】数据库中没有任何具体锚点（关键约束）

实测：`role_capabilities` 共 430 行，`FIXED` 293 行、`BINDING` 137 行，而 **`FIXED` 中 `anchor_id IS NOT NULL` 的行数为 0**。这意味着：

- 「同一能力多个具体锚点」（若依 `sys_role_dept` 机制）在本库**从未被使用过**，Step 9 的多锚点能力属于**首次引入**，不能假设既有路径已工作。
- Step 6 的种子不是"归一"，而是**必须从零创建具体锚点**（组织根节点等）。初稿「补充默认锚点来源」过于含糊，已改为明确要求。

### F. 【文档修正】`RoleMembersDrawer` 无 `readRoleParameters()` 函数

初稿引用不存在的函数名。实际逻辑内联在 `loadRole()` 的第 153-164 行（构建 `Map<string, RequiredParameter>` 并过滤 `anchor_mode !== 'BINDING'`）。

### G. 【文档修正】`assertRawParameterIds()` 还有第三个调用点

初稿只列了 `UserAdminController` 与 `UserRoleBindingService`，遗漏 `RoleAdminController.php:353`（member-changes 路径）。

### H. 【文档修正】`RoleMemberBindingRow` 通过 `allOf` 继承 `UserRoleBindingRow`

移除 `parameters` 会同时影响角色成员端点，初稿只提到 `changeRoleMembers.changes.parameters`，需明确行结构继承关系。

---

## 1. Goal

### 本次修改目标

1. **用户管理「分配角色」只选择角色**：提交 payload 只含 `role_code` + 有效期 + 原因，不含任何 `parameters`。
2. **业务范围归属角色**：范围在角色管理里配置，遵循若依 `sys_role.data_scope` + `sys_role_dept` 的形状。
3. **`BINDING` 与 `user_role_anchors` 彻底删除**：消除双轨与从未生效的第二作者路径。
4. **修复确定性 bug**：`BINDING_PARAMETER_REQUIRED` 422、抽屉样式与信息架构、页面名称/图标换行、失败原因不可见、不可分配角色被列出。

### 不包含的内容

- 不改 `CapabilityAuthorizer` 的行级过滤算法（`SELF`/`MANAGED`/`ORG_*`/`COMPANY` 判定保持原样）。
- 不改 SoD 规则、最后超管保护、会话撤销、审计记录、`expected_version` / `catalog_version` 并发控制。
- 不新增数据权限模板（`iam_data_scope_policies` 保持现有只读语义）。
- 不做多租户/SaaS、不引入外部授权服务（规则 19）。
- 不做无关重构、不为未来功能预留抽象。
- 不重建员工/薪酬等业务域数据模型。

### 成功标准

1. `PUT /v1/users/{id}/role-bindings` 在只提交 `role_code` 时返回 200，不再出现 `BINDING_PARAMETER_REQUIRED`。
2. 数据库中 `role_capabilities.anchor_mode` 取值集合为 `{FIXED, DYNAMIC}`，`BINDING` 为 0 行；`user_role_anchors` 表不存在。
3. 「一个角色、同一能力、两个部门」通过 `role_capabilities` 两行表达，两个部门的员工对该用户均可见。
4. `DYNAMIC assigned_run` 让批次成员自动获得审批能力，被移出成员后立即失效。
5. 页面管理表格中展开箭头与页面名称同行（几何断言通过），超长名称单行省略。
6. 用户分配角色抽屉中无任何范围选择器；范围以只读摘要展示。
7. 所有新增/修改测试通过；Pint、PHPStan、OpenAPI、capability、arch 门禁通过。

---

## 2. Current Understanding

### 2.1 当前实现方式

**用户分配角色（缺陷主体）**

`frontend/src/modules/platform/pages/SystemUsersPage.vue`
→ `loadRoles()` 读 `GET /v1/roles`，只提取每个角色的 `BINDING` 参数键，构造 `RoleChoice.parameters`
→ 打开 `frontend/src/modules/platform/components/UserRoleDrawer.vue`
→ `GET /v1/users/{id}/role-bindings` 取 `current` / `history` 转 `draft`
→ 点「添加实例」`addBinding()` 把参数全部设 `anchor_id: 0`
→ `save()` 用 `scopeConfigured()` 阻断未配置范围的行
→ `buildPayload()` 发送含 `parameters` 的完整 `bindings` 集合
→ `PUT /v1/users/{id}/role-bindings`
→ `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php::replaceRoleBindings()`
→ `backend/app/Modules/IAM/Services/UserRoleBindingService.php::replace()`
→ `validateCandidates()` → `validateParameters()` 要求每个 `BINDING` grant 参数**恰好出现一次**
→ 写 `user_roles` + `user_role_anchors`，重建授权，撤销该用户全部会话

**关键缺陷（已实证）**

- `role-bindings` 是**整表替换**，任一行不合法则整次失败。
- 数据库 `user_role_anchors` **全表 0 行**，但 `PAYROLL_APPROVER` 等角色有 6 个 `BINDING` grant。
- 用户只新增一个 `AUDITOR`（`FIXED` 角色），也会因为**未修改的旧行** `PAYROLL_APPROVER` 缺少锚点而 422：
  ```
  {"code":"VALIDATION_FAILED",
   "data":{"fields":{"bindings.0.parameters":["All role parameters must be supplied exactly once."]},
   "reason":"BINDING_PARAMETER_REQUIRED"},
   "request_id":"01M95JJY9V0SWW6AJJ60WMW57A"}
  ```
- `rejectionCopy()` 把所有 `VALIDATION_FAILED` 折叠成通用文案，丢弃 `serverReason` 与 `fields`。

**页面名称/图标换行（已实证）**

`frontend/src/modules/platform/pages/SystemPagesPage.vue` 的名称单元格里，Element Plus 的 `.el-table__expand-icon` 与 `.page-name-cell` 是 `.cell` 的**同级**子元素；`.page-name-cell` 是 `display: flex`（块级），把箭头挤到上一行。实测 33 行中 10 行有箭头，**10 行全部换行**。

### 2.2 涉及模块

| 层 | 模块/文件 | 角色 |
|---|---|---|
| 契约 | `docs/openapi/openapi.yaml`、`frontend/src/generated/api.ts` | API 事实来源与生成物 |
| 角色定义 | `RoleAdminService`、`RoleAdminController`、`RoleAuthorizationController` | 写入角色能力与锚点 |
| 角色授权 UI | `RoleAuthorizationDrawer.vue`、`RoleScopeEditor.vue` | 配置角色级范围 |
| 用户绑定 | `UserAdminController`、`UserRoleBindingService` | 用户-角色关系写入 |
| 用户绑定 UI | `SystemUsersPage.vue`、`UserRoleDrawer.vue`、`RoleMembersDrawer.vue` | 分配角色 |
| 授权引擎 | `RoleAuthorityPlanner`、`AuthorizationSnapshot`、`CapabilityAuthorizer` | 由角色能力产出授权行 |
| 授权上限 | `AdminProtectionGuard` | Actor 不得超过自身能力/范围 |
| 动态解析 | `AssignedCaseAuthority`、新增 `AssignedRunAuthority` | 按对象成员动态展开 |
| 投影 | `PermissionProjection`、`AuthorizationPreviewController`、`SyncCatalogCommand` | 读侧一致性 |
| 数据 | `user_role_anchors`、`UserRoleAnchor`、`UserRole::anchors()` | 待删除 |

### 2.3 数据流 / 调用链（目标态）

```
角色管理（唯一范围写入口）
  PUT /v1/roles/{id}/authorization
    → RoleAdminService::validateGrants()
        FIXED   : anchor_id 必填（requiresAnchorId 时），同能力可多行 = 多范围
        DYNAMIC : 仅白名单（assigned_case / assigned_run），anchor_id 必须为 null
    → role_capabilities 写入

用户管理（只写关系）
  PUT /v1/users/{id}/role-bindings  { role_code, valid_from, valid_to }
    → UserRoleBindingService::replace()
        validateCandidates(): 只校验角色活跃、日期、Actor 上限、SoD
    → user_roles 写入（无 anchors）
    → AuthorizationMaterializer::rebuildForUser + SessionManager::revokeAllForUser

授权判定（消费角色范围）
  RoleAuthorityPlanner::planForVersion()
    → FIXED   : grantAnchors() 读 role_capabilities.anchor_id（多行 → 多行 authority_bindings）
    → DYNAMIC : 由 AssignedCaseAuthority / AssignedRunAuthority 按成员关系展开
  CapabilityAuthorizer::constrain()/allows()：对 grants 逐条 orWhere，空集 → 1 = 0
```

### 2.4 已确认的影响范围

**必须修改（直接）**

- 后端：`RoleAdminService`、`RoleAdminController`、`RoleAuthorizationController`、`AdminProtectionGuard`、`UserAdminController`、`UserRoleBindingService`、`RoleAuthorityPlanner`、`AuthorizationSnapshot`、`SyncCatalogCommand`、`AuthorizationPreviewController`、`RoleAdminService::payload()`
- 新增：`AssignedRunAuthority`
- 前端：`SystemUsersPage.vue`、`UserRoleDrawer.vue`、`RoleMembersDrawer.vue`、`RoleAuthorizationDrawer.vue`、`RoleScopeEditor.vue`、`SystemPagesPage.vue`
- 删除：`RoleBindingScopeDialog.vue`、`UserRoleAnchor` 模型、`user_role_anchors` 迁移（新增删除迁移）
- 契约：`openapi.yaml` + 生成物
- 种子：`SeedRolePresetsCommand`、`SyncCatalogCommand` 中的 `BINDING` 归一

**必须检查（关联）**

- `RoleMembersDrawer.vue` 与 `/v1/roles/{id}/member-changes` 共用 `applyReplacement()`
- `PermissionProjection` 的 `assignedCases` 注入点需并列注入 `assignedRuns`
- `AssignedCaseAuthority::allowsParameter()` 硬编码 `anchor_mode === 'BINDING'`，须改为 `DYNAMIC`
- `UserAdminController::assignRoleWithCatalogLock` 已退役但仍在代码中，其 `resolveRoleAnchors()` 依赖 `BINDING`，需处理
- `AdminProtectionGuard::assertRoleAssignmentWithinActorCeiling()` 的 `ROLE_ANCHOR_REQUIRED` 分支
- `frontend/src/mocks/adapter.ts` 中 `BINDING_*` 字样（业务动作名，非锚点模式，确认后不动）

**确认无需修改**

- `CapabilityAuthorizer` 的 `SELF`/`MANAGED`/`ORG_*`/`COMPANY` 判定与 `constrainForGrant`
- `AnchorType` 枚举与 `requiresAnchorId()`
- `DataScopeTemplateCatalog` / `iam_data_scope_policies`（模板元数据，与本需求无关）
- `PagePermissionDrawer.vue`（仍被 `SystemPermissionsPage.vue` 使用）
- 旧路由 `POST/DELETE /v1/users/{id}/roles` 的 `410 LEGACY_WRITE_RETIRED`
- SoD 规则、最后超管保护、会话撤销与审计
- `pageActions.generated.php` 中 `system.users.assign-roles` 动作定义（API 不变）

### 2.5 需求与现有代码的不一致（如实记录，不自行改需求）

| 需求 | 现有代码 | 处置 |
|---|---|---|
| 分配角色不涉及业务范围 | 强制每个 `BINDING` grant 配锚点，否则 422 | 本计划解决 |
| 范围是角色的事 | ADR-0048 4b 写「本轮不迁移，留在绑定实例」 | **明确 supersede**，新增 ADR 记录 |
| 范围应可配置多部门 | `RoleScopeEditor` 按 `anchor_type` 去重，同能力只能一个 `ORG_UNIT` | 本计划改为按 `(anchor_type, anchor_id)` 去重 |

---

## 3. Implementation Steps

### Step 1: 后端 — 收敛锚点模式为 FIXED / DYNAMIC

#### Target

- 文件：`backend/app/Modules/IAM/Services/RoleAdminService.php`（`validateGrants()`，约 581-740 行）
- 文件：`backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php:62`、`backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php:58`
- 模块：IAM 角色定义写入

#### Current Behavior

`$mode` 只允许 `FIXED` / `BINDING`：
- `BINDING` + `requiresAnchorId()` → 要求 `anchor_key` 非空非 `0`，且 `anchor_id` 必须为 null
- `FIXED` + `requiresAnchorId()` → 要求 `anchor_id` 必填，除非 `allowUnboundTemplateAnchors`

#### Change

1. 定义代码所有（code-owned）动态锚点白名单常量，放在新文件 `backend/app/Modules/IAM/Authorization/DynamicAnchorCatalog.php`：
   - `assigned_case`（已存在于 `AssignedCaseAuthority::ANCHOR_KEY`）
   - `assigned_run`（新增）
2. `validateGrants()` 改为：
   - `$mode` 只允许 `FIXED` / `DYNAMIC`
   - `FIXED` + `requiresAnchorId()` → `anchor_id` 必填且 `anchor_key === (string) anchor_id`（**删除 `allowUnboundTemplateAnchors` 兜底**）
   - `FIXED` + `!requiresAnchorId()` → `anchor_id` 必须 null、`anchor_key === '0'`
   - `DYNAMIC` → 仅白名单内的 `anchor_key`，`anchor_id` 必须 null，且 `anchor_type` 必须匹配该解析器声明的类型
3. `RoleAdminController::store()` 与 `RoleAuthorizationController` 的验证规则 `in:FIXED,BINDING` → `in:FIXED,DYNAMIC`。
4. 唯一键 `role_capability_grant_unique(role_code, capability_code, anchor_type, anchor_mode, anchor_key)` 保持不变：`FIXED` 时 `anchor_key` 是锚点 ID 字符串，因此同能力多锚点天然允许。

#### Reason

`BINDING` 是「参数键占位、值在绑定实例」的空壳。范围归角色后，只有两种真实语义：具体锚点（`FIXED`）与按成员动态解析（`DYNAMIC`）。保留 `BINDING` 就是双轨。

#### Risk

- `allowUnboundTemplateAnchors` 被 `copy()` 与 `create()` 使用；删除兜底后，**角色复制要求源角色已配齐锚点**。需在 `copy()` 中对未配齐的 `FIXED` grant 明确报错 `CAPABILITY_ANCHOR_ID_REQUIRED`。
- `RoleTemplateCatalog` 的预置模板若含无锚点 `FIXED` grant，会无法种子化；Step 6 一并修复。

#### Verification

```bash
cd backend
php artisan test --filter "RoleAdmin|RoleAuthorization"
vendor/bin/phpstan analyse --no-progress
```

预期：`in:FIXED,DYNAMIC` 断言通过；含 `BINDING` 的请求返回 422 `CAPABILITY_ANCHOR_MODE_INVALID`。

---

### Step 2: 后端 — 新增 AssignedRunAuthority 动态解析器

#### Target

- 新增：`backend/app/Modules/IAM/Authorization/AssignedRunAuthority.php`
- 修改：`backend/app/Modules/IAM/Authorization/PermissionProjection.php`（构造注入 + 合并点，约 340 行）
- 修改：`backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php:77`（并列 `assigned_run` 判定）
- 修改：`backend/app/Modules/IAM/Providers/IamServiceProvider.php`

#### Current Behavior

`PAYROLL_APPROVER` 的 6 个能力用 `BINDING payroll_run`，要求在每个用户的绑定实例上写死 `run_id`。
`AssignedCaseAuthority` 是已有的正确范式：锚点存角色（`anchor_mode='BINDING'`, `anchor_key='case'`, `anchor_id=null`），运行时用 `CaseMembershipDirectory` 展开具体案例。

#### Change

1. `AssignedRunAuthority` 结构**镜像** `AssignedCaseAuthority`：
   ```php
   final class AssignedRunAuthority
   {
       public const ANCHOR_KEY = 'assigned_run';
       public const ANCHOR_TYPES = ['PAYROLL_RUN'];

       public static function allowsParameter(RoleCapability $grant): bool
       {
           return $grant->anchor_type === 'PAYROLL_RUN'
               && $grant->anchor_mode === 'DYNAMIC'
               && $grant->anchor_key === self::ANCHOR_KEY
               && $grant->anchor_id === null
               && $grant->field_profile === 'P1_INTERNAL';
       }

       /** @return list<array{...}> */
       public function grants(int $userId, int $authVersion, string $date): array
       {
           // 用 PayrollRunMembershipDirectory::runIdsForUser($userId, $date) 展开
       }
   }
   ```
2. `PermissionProjection::resolveEffectiveBindings()` 在 `foreach ($this->assignedCases->grants(...))` 之后并列 `foreach ($this->assignedRuns->grants(...))`，`'source_role'` 用角色码。
3. `EloquentAuthorityBindingRepository` 的 `$capabilityCode === AssignedCaseAuthority::CAPABILITY` 特判旁增加 `assigned_run` 的等价特判。
4. `IamServiceProvider` 注册绑定。
5. **（Plan Adjustment A）去掉 `AssignedCaseAuthority` 的硬编码**：
   - 删除 `public const ROLE = 'HR_ADMIN'` 与 `public const CAPABILITY = 'workflow.case.decide'` 作为**判定条件**的用法
   - `allowsParameter()` 改为纯结构判定：
     ```php
     return $grant->anchor_type === 'CASE'
         && $grant->anchor_mode === 'DYNAMIC'
         && $grant->anchor_key === self::ANCHOR_KEY
         && $grant->anchor_id === null
         && $grant->field_profile === 'P1_INTERNAL';
     ```
   - `EloquentAuthorityBindingRepository` 改为按「该能力在角色侧存在 `DYNAMIC` 声明」注入，不按单一 capability 常量特判
   - `PermissionProjection:349` 的 `'source_role' => AssignedCaseAuthority::ROLE` 改为接受形参传入的角色码
   - `IamAssigneeDirectory:52` 的 `$roleCode === AssignedCaseAuthority::ROLE` 改为 `allowsParameter()` 结构判定
   - 保留 `AssignedCaseAuthority::ANCHOR_KEY` 与 `AssignedCaseAuthority::CAPABILITY`（后者仍用于 `WorkflowAssigneeConfiguration` 契约），但**不得再用于跨角色判定**

#### Reason

`payroll_run_members` 已是批次成员的唯一真相。用户级绑定写死 `run_id` 是第二份真相，且必须逐人逐个批次手填——这正是「分配角色为什么要填业务范围」的根源之一。

#### Risk

- `runIdsForUser()` 包含 `prepared_by/reviewed_by/approved_by/published_by` 兼容分支；`DYNAMIC` 展开后这些用户也会获得 `payroll.run.approve`。**必须在展开时按 capability 过滤成员关系**，与 `EloquentPayrollRunMembershipDirectory::isMember()` 的判定保持一致，否则会越权。
- `PAYROLL_SPECIALIST` 的 `payroll.run.prepare` 等能力语义不同，需逐个确认 `runIdsForUser` 对其适用。

#### Verification

```bash
cd backend
php artisan test --filter "AssignedRun|PayrollRun"
```

预期：批次成员获得能力、非成员被拒、移出成员后失效。

---

### Step 3: 后端 — 删除 BINDING 与 user_role_anchors 链路

#### Target

- 文件：`backend/app/Modules/IAM/Services/UserRoleBindingService.php`
  - `replace()` / `applyReplacement()` / `validateCandidates()` / `validateParameters()` / `bindingPayload()` / `bindingPayloads()`
  - `isAssignedCaseAnchor()` / `allowsAssignedCase()` / `resolvedAnchors()` / `assertRawParameterIds()`
- 文件：`backend/app/Modules/IAM/Http/Controllers/UserAdminController.php`
  - `replaceRoleBindings()` 的 `bindings.*.parameters*` 规则（504-509 行）
  - `assertStrictRawBindingDates()` 中对 `assertRawParameterIds` 的调用（559 行）
  - `assignRole()`（572 行）/ `assignRoleWithCatalogLock()`（577 行）/ `resolveRoleAnchors()`（892 行）——无路由指向的不可达死代码
  - 第 770 行 `UserRoleAnchor::query()->create(...)`
- 文件：`backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php:353`
  - member-changes 路径的 `UserRoleBindingService::assertRawParameterIds($change['parameters'] ?? null, ...)`（Plan Adjustment G）
- 文件：`backend/app/Shared/Authorization/RoleAuthorityPlanner.php`
  - `grantAnchors()` 的 `BINDING` 分支（192-214 行）与 `use UserRoleAnchor`
  - `effectiveUserRoles()` 的 `with(['role', 'anchors'])`
- 文件：`backend/app/Shared/Authorization/AuthorizationSnapshot.php`（145、188 行 anchors 复制）
- 文件：`backend/app/Modules/IAM/Models/UserRole.php`（`anchors()` 关系）
- 删除：`backend/app/Modules/IAM/Models/UserRoleAnchor.php`
- 新增迁移：`backend/database/migrations/2026_12_07_000100_drop_user_role_anchors.php`

#### Current Behavior

`applyReplacement()` 先 `delete` 再 `create` `user_role_anchors`；`bindingPayload()` 回传 `parameters`；`RoleAuthorityPlanner` 在 `BINDING` 时按 `parameter_key` 从 anchors 取锚点，缺则返回 `[]`（**静默零授权**）。

#### Change

1. `applyReplacement()`：删除 `UserRoleAnchor` 的 delete/create 块（212-224 行）。
2. `validateCandidates()`：
   - 删除 `$parameters = $this->validateParameters(...)` 调用
   - 候选结构去掉 `parameters`
   - `assertNoOverlaps()` 的重叠键改为「同角色 + 同有效期」，因为范围已在角色上不再区分
   - `assertRoleAssignmentWithinActorCeiling()` 调用改为按角色当前的 `role_capabilities` 校验（不传 `resolvedAnchors`）
3. 删除 `validateParameters()`、`resolvedAnchors()`、`assertRawParameterIds()`、`isAssignedCaseAnchor()`、`allowsAssignedCase()` 及其调用点。
4. `bindingPayload()` / `bindingPayloads()`：移除 `parameters`，改为返回角色范围摘要 `scope: { mode, anchors: [{anchor_type, anchor_id, label}] }`（只读，供前端展示）。
5. `RoleAuthorityPlanner::effectiveUserRoles()`：`with(['role'])`；`grantAnchors()` 删除 `BINDING` 分支，`DYNAMIC` 交由 `AssignedCaseAuthority` / `AssignedRunAuthority` 处理。
6. `AuthorizationSnapshot::copyEffectiveRoles()` / `copyScheduledRoles()`：删除 anchors 复制循环。
7. `UserRole::anchors()` 与 `UserRoleAnchor` 模型删除。
8. 新增迁移删除表（`down()` 重建结构，保证可回滚）。
9. `UserAdminController::replaceRoleBindings()` 删除参数验证规则；`assignRoleWithCatalogLock()` 与 `resolveRoleAnchors()` 一并删除（该路径已 `410` 退役，函数仅剩死代码）。

#### Reason

这是 422 的根因消除，也是「第二条作者路径」的物理删除。表与关系只要还在，就仍可被写入。

#### Risk

- `assertNoOverlaps()` 改判据后，同角色同有效期的两条绑定会被拒——这是**正确的**，因为范围已相同。
- 删除 `resolvedAnchors()` 会牵连 `AdminProtectionGuard::assertRoleAssignmentWithinActorCeiling()` 签名（Step 4）。

#### Verification

```bash
cd backend
php artisan migrate
php artisan test --filter "V27UserRoleBindingApiTest"
grep -rn "user_role_anchors\|UserRoleAnchor" backend/app backend/tests
```

预期：`grep` 无输出；`BINDING_PARAMETER_REQUIRED` 断言不再被触发。

---

### Step 4: 后端 — 调整 Actor 授权上限校验

#### Target

- 文件：`backend/app/Modules/IAM/Services/AdminProtectionGuard.php`
  - `assertGrantWithinActorCeiling()`（281-303 行，`BINDING` 分支）
  - `assertRoleAssignmentWithinActorCeiling()`（454-527 行）
  - `assertRoleGrantListAllowed()`（`in_array($mode, ['FIXED','BINDING'])`）

#### Current Behavior

`BINDING` 模式要求 `!requiresAnchorId()` 且 `anchorId === null`；`DYNAMIC` 不存在。分配角色时用 `resolvedAnchorsByParameterKey` 逐参数比对 Actor 覆盖。

#### Change

1. `in_array($mode, ['FIXED','BINDING'])` → `['FIXED','DYNAMIC']`。
2. `mode === 'BINDING'` 的两处特判改为 `mode === 'DYNAMIC'`：要求 `anchor_id === null` 且锚点类型在 `DynamicAnchorCatalog` 声明内。
3. `assertRoleAssignmentWithinActorCeiling()`：
   - 删除 `$resolvedAnchorsByParameterKey` 参数
   - 改为直接遍历角色当前 `role_capabilities`：`FIXED` 用 `$grant->anchor_id` 走 `assertGrantWithinActorCeiling`；`DYNAMIC` 按解析器声明的锚点类型走 `typeCovers`
4. 删除 `ROLE_ANCHOR_REQUIRED` / `ROLE_ANCHOR_INVALID` 分支（不再有参数缺失概念）。

#### Reason

Actor 上限必须继续生效（不能因为范围归角色就放宽），但判据改为角色既有锚点而非请求参数。

#### Risk

- `assertRoleAssignmentWithinActorCeiling()` 在 `UserRoleBindingService::validateCandidates()` 调用；签名变更需同步调用点（Step 3 已一并改）。
- 若 Actor 自身范围窄于角色范围，仍须 `403 REASON_ESCALATION`。

#### Verification

```bash
cd backend
php artisan test --filter "AuthorizationCeiling|AdminProtection|RoleAssignment"
```

预期：越权授予仍 403；合法授予 200。

---

### Step 5: 后端 — 契约与生成物同步

#### Target

- 文件：`docs/openapi/openapi.yaml`
  - `RoleCapabilityGrant.anchor_mode` 枚举（4959 行）
  - `UserRoleBindingParameterInput`（5141 行）
  - `UserRoleBindingRow.parameters`（5183-5212 行）
  - `replaceUserRoleBindings` requestBody（27748 行）
  - `changeRoleMembers.changes.parameters`（22032 行）
- 文件：`frontend/src/generated/api.ts`（重新生成）

#### Current Behavior

契约要求 `parameters` 数组，`RoleCapabilityGrant.anchor_mode` 枚举含 `BINDING`。

#### Change

1. `RoleCapabilityGrant.anchor_mode`：`enum: [FIXED, BINDING]` → `[FIXED, DYNAMIC]`，description 改为「DYNAMIC 由服务端按成员关系解析」。
2. 删除 `UserRoleBindingParameterInput` schema。
3. `UserRoleBindingRow`：删除 `parameters`，新增只读 `scope`：
   ```yaml
   scope:
     type: object
     required: [mode]
     properties:
       mode: { type: string, enum: [FIXED, DYNAMIC] }
       anchors:
         type: array
         items:
           type: object
           required: [anchor_type]
           properties:
             anchor_type: { type: string }
             anchor_id: { type: [integer, 'null'] }
             label: { type: string }
   ```
4. `replaceUserRoleBindings` requestBody：`bindings.items` 删除 `parameters`。
5. `changeRoleMembers.changes.items`：删除 `parameters`。
6. **Plan Adjustment H**：`RoleMemberBindingRow` 通过 `allOf` 继承 `UserRoleBindingRow`，移除 `parameters` 会自动影响 `/v1/roles/{id}/members` 响应；须确认 `RoleMembersData` 的 `current` / `history` 两数组同步，且 `RoleMemberBindingRow` 未额外声明 `parameters`。
7. 更新 `description`，说明「范围由角色定义维护，绑定只表达关系与有效期」。
8. 重新生成：`pnpm openapi:generate`。

#### Reason

契约即法律（规则 7、16）。请求仍带 `parameters` 会被 Laravel 白名单拒绝，契约必须先行。

#### Risk

- 生成物是 `openapi:check` 的比对目标；忘记 regenerate 会导致门禁失败。
- `additionalProperties: false` 需确认移除后旧客户端不会被静默接受——Laravel `validate()` 已白名单，多余字段本就 422。

#### Verification

```bash
pnpm openapi:generate
pnpm openapi:check
pnpm openapi:validate
node deploy/scripts/openapi-lint.mjs
```

预期：四条全 PASS；`grep BINDING docs/openapi/openapi.yaml` 无输出。

---

### Step 6: 后端 — 种子与目录同步归一

#### Target

- 文件：`backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php:162`
- 文件：`backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`：`anchorIdentityAllowed()`（1937 行）、`templateAnchorPlaceholderAllowed()`（1975 行）
- 文件：`backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`（模板 grant 定义）

#### Current Behavior

`'anchor_mode' => $requiresAnchorId ? 'BINDING' : 'FIXED'`；`SyncCatalogCommand::anchorIdentityAllowed()` 认为 `BINDING` + 非空 `anchor_key` 合法，`templateAnchorPlaceholderAllowed()` 还允许模板角色无锚点。

#### Change

1. `SeedRolePresetsCommand`：按能力语义选择模式
   - `ORG_UNIT` / `ORG_SUBTREE` 的模板能力 → `FIXED`，`anchor_id` 取该角色预置的默认组织
   - `CASE`（`workflow.case.decide` 与 `workflow.case.read`）→ `DYNAMIC assigned_case`
   - `PAYROLL_RUN` 的批次能力 → `DYNAMIC assigned_run`

   **Plan Adjustment E（关键约束）**：实测 `role_capabilities` 430 行中，`FIXED` 且 `anchor_id IS NOT NULL` 的行为 **0 行**。「角色带具体锚点」在本库从未被使用。本步不是「归一」，而是**首次创建具体锚点**：
   - 默认组织根节点取 `org_units` 中 `parent_id IS NULL` 且 `status='ACTIVE'` 的行
   - 若根组织不存在，抛 `ROLE_TEMPLATE_ANCHOR_UNRESOLVED` 并中止，**不得写入无锚点的 `FIXED`**
   - 种子后断言：`FIXED` 且 `requiresAnchorId()` 类型中 `anchor_id IS NULL` 的行数为 0
2. `SyncCatalogCommand::anchorIdentityAllowed()`：
   - 删除 `BINDING` 分支
   - 增加 `DYNAMIC` 校验（`DynamicAnchorCatalog` 白名单 + `anchor_id === null`）
   - 删除对 `templateAnchorPlaceholderAllowed()` 的兜底调用并删除该函数（Plan Adjustment D）
3. `RoleTemplateCatalog` 的 grant 定义补充默认锚点来源；`ORG_*` 用公司根组织作为默认，配 `FIXED`。

#### Reason

种子是「预置角色」的事实来源。模板若仍是 `BINDING`，新装环境立刻回到缺陷状态。

#### Risk

- 预置模板此前不携带具体组织 ID。改为 `FIXED` 后必须给默认值；若公司组织尚未建立，种子应跳过并报 `ROLE_TEMPLATE_ANCHOR_UNRESOLVED`，不得写入无锚点的 `FIXED`。
- `capability:audit` 会检查角色 capability 的锚点声明；需同步。

#### Verification

```bash
cd backend
php artisan migrate:fresh --seed
php artisan capability:audit
php artisan arch:test
php artisan iam:sync-catalog --dry-run
```

预期：`role_capabilities.anchor_mode` 只有 `FIXED` / `DYNAMIC`；`dry-run` 报 0 变更。

---

### Step 7: 前端 — 分配角色只选角色（RuoYi 式）

#### Target

- 文件：`frontend/src/modules/platform/components/UserRoleDrawer.vue`（重写模板与脚本相关段）
- 删除：`frontend/src/modules/platform/components/RoleBindingScopeDialog.vue`

#### Current Behavior

名称单元格/表单卡平铺五个区块；`addBinding()` 塞 `anchor_id: 0`；`scopeConfigured()` 阻断保存；`buildPayload()` 发 `parameters`；`scopeSummary()` 显示 `#21` 原始 ID。

#### Change

1. **顶部添加区**：`el-select multiple filterable` 列出可分配角色（读取 `roleChoices`，禁用 `!assignable`）。
2. **已分配表格**：`DataTable` 列——角色 / 业务范围（只读摘要）/ 有效期 / 状态 / 操作（撤销）。
3. **底部**：变更原因（`BusinessField`）+ 折叠「授权历史」。
4. **移除**：`scopeConfigured()`、`scopeSummary()`、`assignedCaseParameter()`、`openScope()`、`saveScope()`、`RoleBindingScopeDialog` 引用、`addBinding(anchor_id: 0)`。
5. `DraftBinding` 去掉 `parameters`；`buildPayload()` 只发 `{ binding_id?, role_code, valid_from, valid_to }` + `reason` + `acknowledge_sod_risk`。
6. `rejectionCopy()` 按 `serverReason` 映射中文：
   - `ROLE_INACTIVE` → 「所选角色已停用或过期，请刷新角色列表。」
   - `BINDING_OVERLAP` → 「相同角色和有效期的绑定不能重复。」
   - `ROLE_VERSION_CONFLICT` / `STALE_CATALOG` → 「角色或权限目录已变更，请刷新后重试。」
   - `SOD_RISK_NOT_ACKNOWLEDGED` → 走既有风险确认流程
   - 其他 → 通用文案 + 请求编号，并列出 `fieldErrors` 的中文字段名

#### Reason

这正是若依 `authRole.vue` 的形状：多选角色 + 一次提交，没有逐角色表单卡、没有范围配置、没有差异区。范围由角色管理负责。

#### Risk

- `RoleMembersDrawer.vue` 复用 `RoleBindingScopeDialog`，必须同步改造（Step 8），否则删除组件会编译失败。
- 抽屉现有测试 `v27UserRoleBindings.spec.ts` 大量断言 `binding-scope-*` 与 `parameters`，需整体重写。
- 同角色多实例（不同有效期）仍须支持——表格要能显示同一角色的多行。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/v27UserRoleBindings.spec.ts
pnpm typecheck
```

预期：payload 无 `parameters`；422 显示具体原因；多实例同角色可渲染。

---

### Step 8: 前端 — 角色成员抽屉同步

#### Target

- 文件：`frontend/src/modules/platform/components/RoleMembersDrawer.vue`

#### Current Behavior

`addMember()` 前用 `scopeConfigured()` 校验参数；`RoleBindingScopeDialog` 是添加成员的必经步骤；参数提取内联在 `loadRole()` 第 153-164 行（过滤 `anchor_mode === 'BINDING'`）。

#### Change

1. 删除 `scopeOpen`、`scopeParameters`、`scopeAssignedCaseParameter`、`openScope()`、`saveScope()`、`scopeConfigured()`、`scopeSummary()`、`selectedParameters()`。
2. 删除 `RoleBindingScopeDialog` 引用与模板块。
3. 第 153-164 行的内联参数提取（`new Map<string, RequiredParameter>()` 与 `rowText(capability, 'anchor_mode', 'FIXED') !== 'BINDING'`）删除，改为读取 `/v1/roles/{id}` 返回的角色 `scope` 摘要（只读展示）。（Plan Adjustment F：该文件**没有** `readRoleParameters()` 函数，逻辑在内联处。）
4. `buildPayload()` 的 `changes[].parameters` 移除。
5. `queueValidityUpdate()` 保留原参数的行为改为保留原 `binding_id` + 有效期。

#### Reason

同一后端 `applyReplacement()` 服务两个入口；行为必须一致。

#### Risk

- 该抽屉由 `SystemRolesPage.vue` 使用，`editable` 计算与 `isProtected()` 门禁不能改。
- `v27RoleMembersDrawer.spec.ts` 需同步重写。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/v27RoleMembersDrawer.spec.ts tests/unit/systemUsersPage.spec.ts
```

---

### Step 9: 前端 — 角色管理承担范围配置（支持多锚点）

#### Target

- 文件：`frontend/src/modules/platform/components/RoleScopeEditor.vue`
- 文件：`frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`

#### Current Behavior

`ScopeAnchorMode = 'FIXED' | 'BINDING'`；`supportsBinding()` 决定是否显示模式选择；`anchorsFor()` 按 **`anchor_type`** 去重，导致同一能力只能有一个 `ORG_UNIT` 行；`add-anchor` 按钮按 `anchor_type` 判断是否已存在。

#### Change

1. `ScopeAnchorMode` → `'FIXED' | 'DYNAMIC'`；`supportsDynamic()` 仅对白名单锚点返回 true。
2. **多锚点支持**：`add-anchor` 与 `anchorsFor` 改为按「已存在的 `(anchor_type)` 行数上限」判断，允许同一能力追加**同类型不同锚点**的行；表格 `row-key` 改为 `grant_key`（已含 `anchor_id`）。
3. `FIXED` 行必须选具体锚点（`DepartmentPicker` / `CasePicker` / `PayrollRunPicker` 已有），选空则禁止保存。
4. `DYNAMIC` 行显示只读解析器说明（「按当前待办」/「按当前批次成员」），无 picker。
5. `RoleAuthorizationDrawer` 的本地校验：删除 `BINDING` 三条断言，新增「`FIXED` + `requiresAnchorId` 必须有 `anchor_id`」「`DYNAMIC` 必须命中白名单且 `anchor_id === null`」。
6. `anchorsRequiringId` 集合保持不变（`ORG_UNIT`/`ORG_SUBTREE`/`CASE`/`PAYROLL_RUN`），但 `CASE`/`PAYROLL_RUN` 的 `DYNAMIC` 行不走 picker。

#### Reason

若依用一个 `sys_role_dept` 中间表支持一个角色多个部门；本系统用 `role_capabilities` 多行达成同样效果。当前按 `anchor_type` 去重使得「一个角色管两个部门」无法表达，是范围归角色后的硬阻塞。

#### Risk

- `RoleAdminService::validateGrants()` 的 `$seen[$key]` 去重键是 `(code|anchor_type|mode|anchor_key)`；`FIXED` 多锚点因 `anchor_key` 不同而合法，需确认不会误判 `DUPLICATE_CAPABILITY_GRANT`。
- `RoleActionMatrix` / `RolePageTree` 若按 capability 聚合，需确认多行不被折叠丢失。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/roleScopeEditor.spec.ts tests/unit/v27RoleAuthorizationDrawer.spec.ts
cd backend && php artisan test --filter "RoleAuthorization"
```

预期：同能力两个 `ORG_UNIT` 行可保存；Actor 上限按两行分别校验。

---

### Step 10: 前端 — 页面名称与图标同行

#### Target

- 文件：`frontend/src/modules/platform/pages/SystemPagesPage.vue`（仅 `<style scoped>`，约 889-912 行）

#### Current Behavior

```css
.page-name-cell {
  display: flex;        /* 块级 → 把 .el-table__expand-icon 挤到上一行 */
  flex-wrap: nowrap;
  align-items: center;
  ...
}
```
实测 33 行中 10 行有展开箭头，**10 行全部换行**。

#### Change

```css
.page-name-cell {
  display: inline-flex;
  vertical-align: top;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}

.page-name-cell__text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.page-name-cell__technical {
  flex: 0 0 100%;
  white-space: normal;
}
```

#### Reason

Element Plus 把展开箭头与单元格内容放在同一个 `.cell` 里作为兄弟节点；只有让名称容器成为**行内级**（`inline-flex`），箭头才能与它同处一行。

#### Risk

- `table-layout: fixed` 下名称列宽 180px；`inline-flex` 后需确认窄视口不溢出。
- `__technical`（技术详情折叠）必须整行，故 `flex-basis: 100%`。

#### Verification

真实浏览器 1440px 与 640px，几何断言：箭头与名称 `y` 差 < 8px 的行数 = 有箭头的行数；超长名称 `scrollWidth > clientWidth` 且 `title` 存在。

#### 实测依据（本轮已用浏览器验证）

注入上述 CSS 后：换行 **10 → 0**；超长名称 `scrollWidth 350 > clientWidth 155`（省略号生效）；`title` 保留。

---

### Step 11: 前端 — 只列可分配角色

#### Target

- 文件：`frontend/src/modules/platform/pages/SystemUsersPage.vue`（`loadRoles()`，约 198-250 行）
- 文件：`frontend/src/modules/platform/components/UserRoleDrawer.vue`（`RoleChoice` 类型）

#### Current Behavior

`loadRoles()` 只提取 `BINDING` 参数键，**丢弃** `status`、`protected`、`actions.assign_users`。`DRAFT`/`DISABLED` 角色也出现在添加列表，点选后保存必然 `ROLE_INACTIVE`。

#### Change

1. `RoleChoice` 增加：`status: 'DRAFT' | 'ACTIVE' | 'DISABLED' | 'RETIRED'`、`assignable: boolean`、`scope: { mode, anchors }`（只读）。
2. `loadRoles()`（服务端 `/v1/roles` 每行已返回 `status`、`actions.assign_users`、`last_superadmin_safe.can_assign_users`）：
   - 先在文件顶部把导入改为 `import { isRecord, rowText, rowsFrom, type PlatformRow } from '../platformRead'`（`isRecord` 已存在于 `platformRead.ts:6`，当前未导入）。
   ```ts
   const status = rowText(role, 'status', 'ACTIVE')
   const actions = isRecord(role.actions) ? role.actions : {}
   const safety = isRecord(role.last_superadmin_safe) ? role.last_superadmin_safe : {}
   const assignable = status === 'ACTIVE'
     && actions.assign_users !== false
     && safety.can_assign_users !== false
   const unassignableReason = status !== 'ACTIVE'
     ? '角色已停用或未发布'
     : (actions.assign_users === false || safety.can_assign_users === false)
       ? '受保护角色，不能分配'
       : undefined
   ```
   以服务端 `actions.assign_users` 与 `last_superadmin_safe.can_assign_users` 为准；两者都缺失时按 `status === 'ACTIVE'` 放行。
3. 不可分配角色在下拉中 `disabled` 并显示原因（「已停用」/「受保护角色」）。
4. 删除 `parameters`、`assigned_case_parameter`、`anchor_types`、`parameter_error` 字段与相关校验。

#### Reason

`/v1/roles` 已经返回 `status` 与 `actions.assign_users`，前端丢弃它们是「选了必失败」的直接原因。

#### Risk

- `ActionMatrix` 的 `actions` 结构需确认字段名；缺失时应回退到 `status` 而非一律禁用。

#### Verification

```bash
pnpm --dir frontend exec vitest run tests/unit/systemUsersPage.spec.ts
```

预期：`DISABLED` 角色 disabled；payload 无 `parameters`。

---

### Step 12: 测试与文档

#### Target

- 后端：`backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`、**删除** `backend/tests/Feature/Authorization/RoleAssignmentTest.php`、新增 `AssignedRunAuthorityTest`
- 前端：`frontend/tests/unit/v27UserRoleBindings.spec.ts`、`v27RoleMembersDrawer.spec.ts`、`systemUsersPage.spec.ts`、`systemPagesPage.spec.ts`、`roleScopeEditor.spec.ts`
- 文档：新增 ADR、更新 ADR-0048、更新 `docs/05-ui-guidelines.md`

#### Current Behavior

现有后端夹具全用 `FIXED` 角色（`seedFixedBindingRole`），**正好绕过**缺陷；前端 `systemPagesPage.spec.ts` 只断言文字内容，不断言几何，因此换行未被捕获。

#### Change

1. **后端**
   - `test_role_only_assignment_succeeds_without_parameters`：只发 `role_code` + 有效期 → 200
   - `test_role_scope_is_resolved_from_role_definition`：角色两行 `ORG_UNIT`，两个部门都可访问
   - `test_assigned_run_grants_only_to_run_members`：成员可审批、非成员 403、移出后失效
   - `test_fixed_grant_requires_concrete_anchor`：`FIXED` + `ORG_UNIT` 无 `anchor_id` → 422 `CAPABILITY_ANCHOR_ID_REQUIRED`
   - `test_binding_mode_is_rejected`：`anchor_mode: 'BINDING'` → 422 `CAPABILITY_ANCHOR_MODE_INVALID`
   - `test_dynamic_case_is_not_limited_to_one_role`：`HR_SPECIALIST` / `RECRUITER` 的 `CASE` 授权也能产出动态行（Plan Adjustment A）
   - 保留：日期/重叠/过期角色/Actor 上限/SoD/最后超管/会话撤销/审计
2. **前端**
   - `v27UserRoleBindings.spec.ts`：多选角色、payload 无 `parameters`、422 显示具体原因、同角色多实例
   - `systemPagesPage.spec.ts`：**几何断言**——有箭头的行中，箭头与名称 `y` 差 < 8px
   - `roleScopeEditor.spec.ts`：同能力两个 `ORG_UNIT` 行可保存
3. **文档**
   - 新增 `docs/adr/0049-role-scope-ownership.md`：记录若依对照、`BINDING` 退场、`user_role_anchors` 删除、替代方案、后果、验证、复审触发条件
   - 更新 `docs/adr/0048-v27-ui-resource-administration.md` 的 4b：标注被 ADR-0049 supersede
   - 更新 `docs/05-ui-guidelines.md`：分配角色不含范围；范围在角色管理；多锚点表达多部门

#### Reason

TDD（规则 1）：先写失败测试锁定行为。现有夹具的盲区正是缺陷长期未被发现的原因。

#### Risk

- 后端既有基线有 37 errors / 113 failures（部署证据），必须区分新增与既有。
- 重写前端测试时容易削弱断言；需保留原有的失败分类与草稿保留断言。

#### Verification

```bash
cd backend && php artisan test --filter "V27UserRoleBindingApiTest|AssignedRun"
pnpm --dir frontend exec vitest run tests/unit/v27UserRoleBindings.spec.ts tests/unit/v27RoleMembersDrawer.spec.ts tests/unit/systemUsersPage.spec.ts tests/unit/systemPagesPage.spec.ts tests/unit/roleScopeEditor.spec.ts
```

---

## 4. Changed Files Tracking

> 依据实际 `git status` 填写（不含 `evidence/` 下既有证据目录与本计划文档自身）。

| File | Action | Change |
| ---- | ------ | ------ |
| `backend/app/Modules/IAM/Authorization/DynamicAnchorCatalog.php` | Add | 代码所有的动态锚点白名单：`assigned_case`→CASE、`assigned_run`→PAYROLL_RUN |
| `backend/app/Modules/IAM/Authorization/AssignedRunAuthority.php` | Add | 按 `PayrollRunMembershipDirectory` 将 `DYNAMIC assigned_run` 展开为具体批次行；成员关系按能力过滤 |
| `backend/app/Modules/IAM/Authorization/AssignedCaseAuthority.php` | Modify | 去掉 `ROLE`/`CAPABILITY`/`PARAMETER` 硬编码；改为按角色 `DYNAMIC CASE` 声明展开；无具体对象时产出 `anchor_id = null` 的声明行以表达功能级准入 |
| `backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php` | Modify | 由「按 capability 常量特判」改为「按角色侧是否存在对应 `DYNAMIC` 声明」注入 CASE / PAYROLL_RUN 解析器 |
| `backend/app/Modules/IAM/Authorization/PermissionProjection.php` | Modify | 并列注入 `AssignedRunAuthority`；`source_role` 由 `purpose_code` 推导，不再引用单一角色常量 |
| `backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php` | Modify | `permits()` 恢复为「持有能力即功能准入」（对齐若依权限串）；不再以 `taskScoped` 作功能级判据 |
| `backend/app/Modules/IAM/Services/RoleAdminService.php` | Modify | `validateGrants()` 收敛为 `FIXED`/`DYNAMIC`；`FIXED` 强制具体锚点、删除 `allowUnboundTemplateAnchors` 兜底；`payload()` 新增只读 `scope` |
| `backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php` | Modify | `anchor_mode` 校验交由服务层统一产出 `CAPABILITY_ANCHOR_MODE_INVALID` |
| `backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php` | Modify | 同上 |
| `backend/app/Modules/IAM/Services/AdminProtectionGuard.php` | Modify | 模式判定改为 `FIXED`/`DYNAMIC`；`assertRoleAssignmentWithinActorCeiling()` 删除参数映射入参，改为按角色既有 `role_capabilities` 校验 |
| `backend/app/Modules/IAM/Services/UserRoleBindingService.php` | Modify | 删除 `validateParameters()`/`resolvedAnchors()`/`assertRawParameterIds()` 等参数链路与 `user_role_anchors` 写入；`parameters` 载荷改为只读 `scope`；重叠判据改为「同角色 + 同窗口」；移除不再使用的 Organization/Case/Payroll 依赖 |
| `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php` | Modify | 删除 `bindings.*.parameters*` 规则与原始参数校验；删除不可达的 `assignRole`/`assignRoleWithCatalogLock`/`resolveRoleAnchors` 及 `UserRoleAnchor` 写入；移除不再使用的依赖 |
| `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php` | Modify | 删除预览阶段的锚点参数解析与 `ROLE_ANCHOR_REQUIRED` 分支；Actor 上限改为按角色定义校验 |
| `backend/app/Modules/IAM/Models/UserRole.php` | Modify | 删除 `anchors()` 关系 |
| `backend/app/Modules/IAM/Models/UserRoleAnchor.php` | Delete | 绑定层锚点模型退场 |
| `backend/app/Modules/IAM/Services/RoleAssignmentRevalidationHook.php` | Delete | 仅服务于已删除的 `assignRole` 死路径的测试缝，无调用方 |
| `backend/app/Modules/IAM/Services/IamAssigneeDirectory.php` | Modify | 「是否为 assigned-case 候选」由 `HR_ADMIN` 角色码改为「该角色是否声明 `DYNAMIC CASE`」 |
| `backend/app/Modules/IAM/Services/V27IamMigrationPlanner.php` | Modify | 从必查/遗留表清单中移除 `user_role_anchors` |
| `backend/app/Shared/Architecture/ModuleBoundaryScanner.php` | Modify | 从 IAM 拥有表清理移除 `user_role_anchors` |
| `backend/app/Shared/Authorization/RoleAuthorityPlanner.php` | Modify | 删除 `BINDING` 分支与 anchors 依赖；`DYNAMIC` 声明不再产出静态行 |
| `backend/app/Shared/Authorization/AuthorizationSnapshot.php` | Modify | 删除 anchors 复制循环（生效与排期两条路径） |
| `backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php` | Modify | 种子按能力语义写 `FIXED` 具体锚点或 `DYNAMIC` 解析器；无根组织时抛 `ROLE_TEMPLATE_ANCHOR_UNRESOLVED`；根组织改由 `OrganizationDirectory` 契约读取 |
| `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php` | Modify | `anchorIdentityAllowed()` 支持 `DYNAMIC` 白名单校验；删除 `templateAnchorPlaceholderAllowed()` 兜底与 `RoleTemplateCatalog` 依赖 |
| `backend/database/migrations/2026_12_07_000100_drop_user_role_anchors.php` | Add | 前向迁移删除 `user_role_anchors`（`down()` 重建结构） |
| `backend/tests/Feature/IAM/AssignedRunAuthorityTest.php` | Add | `DYNAMIC assigned_run` 能力特定成员关系、移出后失效、不跨用户继承 |
| `backend/tests/Feature/Authorization/FeatureAccessVersusRowScopeTest.php` | Add | 动态声明可准入功能，但对象级 `allows()` 仍按成员关系拒绝 |
| `backend/tests/Support/SeedsRootOrgUnit.php` | Add | 直接调用种子的测试所需根组织前置夹具 |
| `backend/tests/Feature/IAM/RoleAuthorizationApiTest.php` | Modify | 新增 `DYNAMIC` 接受、`BINDING` 拒绝、白名单/类型/具体 id 拒绝用例 |
| `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php` | Modify | 夹具改为角色持有锚点；删除绑定层参数用例；新增「同角色窗口重叠被拒」；`scope` 只读断言 |
| `backend/tests/Feature/IAM/V27IamSchemaTest.php` | Modify | `user_role_anchors` 列/索引/外键断言改为「表不存在」 |
| `backend/tests/Feature/IAM/V27RoleAdminApiTest.php` | Modify | 复制用例改用 `FIXED` 具体锚点 |
| `backend/tests/Feature/IAM/V27CatalogSyncTest.php` | Modify | 占位符用例改写为「模板锚点必须具体或动态」；`BINDING` 用例改为 `DYNAMIC` |
| `backend/tests/Feature/IAM/V27PagePermissionApiTest.php` | Modify | 预览锚点阻断用例改为按角色范围的 Actor 上限校验 |
| `backend/tests/Feature/IAM/RoleAdminTest.php` | Modify | 增加根组织夹具 |
| `backend/tests/Feature/IAM/RoleAdminWriteTest.php` | Modify | 增加根组织夹具 |
| `backend/tests/Feature/IAM/RolePagesApiTest.php` | Modify | 增加根组织夹具 |
| `backend/tests/Feature/IAM/RolePagesTest.php` | Modify | 增加根组织夹具 |
| `backend/tests/Feature/IAM/RolePresetLocalizationTest.php` | Modify | 增加根组织夹具 |
| `backend/tests/Feature/IAM/SuperadminBaselineTest.php` | Modify | 增加根组织夹具 |
| `backend/tests/Feature/IAM/UserRoleAssignmentApiTest.php` | Modify | 增加根组织夹具 |
| `backend/tests/Feature/IAM/V27FrontendUiPermissionCatalogSyncTest.php` | Modify | 增加根组织夹具 |
| `backend/tests/Feature/Authorization/SodRiskAcknowledgementTest.php` | Modify | 增加根组织夹具（其断言仍针对已退役路由，见 Notes） |
| `backend/tests/Unit/IAM/IamCommandsTest.php` | Modify | 增加根组织夹具；角色数期望改为 14（15 模板减 EMPLOYEE） |
| `backend/tests/Feature/Authorization/V27AuthorizationMaterializerTest.php` | Modify | 删除 `BINDING` 展开用例；共享 planner 用例改用具体 `PAYROLL_RUN` 锚点 |
| `backend/tests/Feature/Authorization/AuthorizationSnapshotReplayTest.php` | Modify | 快照重放断言改为按角色锚点断言 `authority_bindings` |
| `backend/tests/Feature/Authorization/V27LegacyIamBoundaryTest.php` | Modify | 双参数用例改写为「角色持有两行 `ORG_UNIT`」；保留 Actor 上限负例 |
| `backend/tests/Feature/Authorization/RoleAssignmentTest.php` | Delete | 4 个用例全部测试已退役路由（HEAD 实测 4/4 收到 410）；语义由 `V27UserRoleBindingApiTest` 承担 |
| `backend/tests/Feature/Workflow/V27RoleAssigneeTest.php` | Modify | 改用 `DYNAMIC assigned_case`；`permits()` 期望改为 true（功能级准入） |
| `backend/tests/Support/PeopleTestCase.php` | Modify | `assignCaseApprover()` 改为写 `DYNAMIC CASE` 角色声明，不再写 `user_role_anchors` |
| `backend/tests/Fakes/FakeCaseMembershipDirectory.php` | Modify | 新增可按用户设置 `assignedApprovalCaseIds` 的测试能力 |
| `docs/openapi/openapi.yaml` | Modify | `anchor_mode` 枚举 `FIXED/DYNAMIC`；删除 `UserRoleBindingParameterInput`/`UserRoleBindingParameter` 与请求体 `parameters`；新增只读 `UserRoleBindingScope`（绑定行与 `RoleDefinition.scope`） |
| `frontend/src/generated/api.ts` | Modify | `pnpm openapi:generate` 产物 |
| `frontend/src/modules/platform/components/UserRoleDrawer.vue` | Modify | 重写为若依式：多选角色 + 当前角色表格（角色/只读范围/有效期/撤销）+ 可折叠历史 + 变更原因；删除范围配置与 `parameters` 载荷；失败原因按 `serverReason` 与字段名映射 |
| `frontend/src/modules/platform/components/RoleBindingScopeDialog.vue` | Delete | 范围不再属于绑定实例 |
| `frontend/src/modules/platform/components/RoleMembersDrawer.vue` | Modify | 删除范围配置弹窗与参数载荷；范围改为只读摘要；有效期更新只带 `binding_id` |
| `frontend/src/modules/platform/components/RoleScopeEditor.vue` | Modify | `FIXED/DYNAMIC`；允许同能力多锚点（按行而非按类型去重）；动态行显示解析器说明、无 picker；切换锚点类型时重置为固定 |
| `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue` | Modify | 本地校验改为 `DYNAMIC` 白名单/无具体 id；`normaliseGrant`/`canonicalRows`/`updateGrant` 全面改用 `DYNAMIC` |
| `frontend/src/modules/platform/pages/SystemUsersPage.vue` | Modify | `loadRoles()` 读取 `status`/`actions.assign_users`/`last_superadmin_safe` 与只读 `scope`，不再解析参数键；不可分配角色 `disabled` 并给出原因 |
| `frontend/src/modules/platform/pages/SystemPagesPage.vue` | Modify | 名称单元格 `inline-flex` + `vertical-align: top`，技术详情 `flex: 0 0 100%`，修复展开箭头换行 |
| `frontend/tests/unit/v27UserRoleBindings.spec.ts` | Modify | 重写为多选角色、payload 无 `parameters`、具体原因映射、字段名提示、同角色防重复、SoD 确认、DTO 校验、失败保留草稿 |
| `frontend/tests/unit/v27RoleMembersDrawer.spec.ts` | Modify | 范围只读、成员变更无 `parameters` |
| `frontend/tests/unit/systemUsersPage.spec.ts` | Modify | 可分配角色过滤、范围只读、payload 无 `parameters`、diff 文案 |
| `frontend/tests/unit/systemPagesPage.spec.ts` | Modify | 新增名称单元格样式契约断言（`inline-flex`/省略号/技术详情整行） |
| `frontend/tests/unit/roleScopeEditor.spec.ts` | Modify | 同能力两锚点、增加范围、`DYNAMIC` 切换与解析器标签、锚点类型变更重置 |
| `docs/adr/0049-role-scope-ownership.md` | Add | 记录若依对照、`BINDING` 退场、`user_role_anchors` 删除、替代方案、后果、验证与复审触发条件 |
| `docs/adr/0048-v27-ui-resource-administration.md` | Modify | 4b 标注被 ADR-0049 supersede |
| `docs/05-ui-guidelines.md` | Modify | 分配角色不含范围输入；范围在角色管理；多锚点表达多部门 |

---

## 5. Verification Checklist

### 验证结果（实测，2026-12-06）

**通过 ✅**

| 门禁 | 命令 | 结果 |
| ---- | ---- | ---- |
| IAM feature 全量 | `phpunit tests/Feature/IAM/` | **452 tests, 7560 assertions — OK** |
| 绑定 API | `phpunit tests/Feature/IAM/V27UserRoleBindingApiTest.php` | **35 tests — OK** |
| 角色授权 API | `phpunit tests/Feature/IAM/RoleAuthorizationApiTest.php` | **18 tests — OK** |
| 角色管理 API | `phpunit tests/Feature/IAM/V27RoleAdminApiTest.php` | **33 tests — OK** |
| 目录同步 | `phpunit tests/Feature/IAM/V27CatalogSyncTest.php` | **36 tests — OK** |
| Schema | `phpunit tests/Feature/IAM/V27IamSchemaTest.php` | **16 tests — OK** |
| 授权快照重放 | `phpunit tests/Feature/Authorization/AuthorizationSnapshotReplayTest.php` | **11 tests — OK** |
| Materializer | `phpunit tests/Feature/Authorization/V27AuthorizationMaterializerTest.php` | **11 tests — OK** |
| Legacy IAM 边界 | `phpunit tests/Feature/Authorization/V27LegacyIamBoundaryTest.php` | **10 tests — OK** |
| 动态解析器 | `phpunit tests/Feature/IAM/AssignedRunAuthorityTest.php` | **3 tests — OK** |
| 功能准入 vs 行范围 | `phpunit tests/Feature/Authorization/FeatureAccessVersusRowScopeTest.php` | **2 tests — OK** |
| Workflow assignee | `phpunit tests/Feature/Workflow/V27RoleAssigneeTest.php` | **13 tests — OK** |
| 前端 5 个 spec | `vitest run v27UserRoleBindings / v27RoleMembersDrawer / systemUsersPage / systemPagesPage / roleScopeEditor` | **5 files, 65 tests — OK** |
| Typecheck | `pnpm typecheck` | **PASS** |
| Lint（改动文件） | `eslint` 仅针对改动文件 | **0 errors, 0 warnings** |
| Build | `VITE_API_MODE=http pnpm --dir frontend run build` | **PASS**（`vue-tsc -b && vite build`，14.08s） |
| OpenAPI generate/check | `pnpm openapi:generate` / `pnpm openapi:check` | **PASS**（生成物 current） |
| OpenAPI validate | `pnpm openapi:validate` | **PASS**（3.1.0 valid） |
| OpenAPI lint | `node deploy/scripts/openapi-lint.mjs` | **PASS**（348 paths / 447 operations） |
| capability:audit | `php artisan capability:audit` | **OK** |
| arch:test | `php artisan arch:test` | **1 violation**（仅剩既有 Workflow→Payroll，见下） |
| Pint | `vendor/bin/pint --dirty` | **已修正全部改动文件** |

**未通过 / 未执行（如实记录）**

| 项目 | 状态 | 说明 |
| ---- | ---- | ---- |
| 后端全量 `phpunit` | **2540 tests, 37 errors, 108 failures** | 与 HEAD 基线（2545 / 37 / 113）对比：错误数持平、失败数 **-5**。所有剩余失败/错误均在 HEAD 同样复现，且无一个位于本次改动文件内。分类见下 |
| `arch:test` 的 Workflow→Payroll 违规 | **FAIL（既有）** | `Workflow/Services/PayrollApprovalWorkflowService.php:159` 直接 import Payroll 模型；该文件本次未改动，HEAD 同样违规 |
| PHPStan | **6 errors（全部既有）** | 均在未改动的 `DemoSeeder`、`EloquentRecruitmentFunnelDirectory`、`TravelService`；本次改动文件 0 error |
| `pnpm lint` 全量 | **FAIL（既有）** | 534 条 `vue/html-indent` warning 全在两个未改动的 payroll 页面 |
| Contract 测试 | **8 failures（既有）** | HEAD 同样 8 failures；含 `OpenApiContractTest` 的 "Unexpected indentation at line 4626"（HEAD 已存在）与 `V27RegisteredResourceContractTest` 的 206/207 计数 |
| MySQL 8.4 集成测试 | **BLOCKED** | 缺 `V27_MYSQL84_RUN_ID` 环境变量，37 个 errors 中的大部分来源 |
| 真浏览器几何复测（1440/640px） | **NOT RUN** | 本轮以组件样式契约断言替代；计划 Step 10 的浏览器实测依据来自本计划起草阶段 |
| 真实 MySQL 端到端（`migrate:fresh --seed`） | **NOT RUN** | 未在本轮连接真实数据库执行 |
| Playwright 视觉/axe 基线 | **NOT RUN** | 未在 V2.7 要求范围内 |

**全量失败分布（2540 tests，按类）**

`Time\LeaveWorkflowEffectTest`(12)、`Workflow\DecisionAssignmentNegativesTest`(9)、`Time\OvertimeRequestTest`(9)、
`Integration\IAM\MySql84*`(29，环境阻塞)、`Workflow\WorkflowCenterTest`(8)、`Authorization\SodRiskAcknowledgementTest`(6)、
`Workflow\*` 其余(26)、`Contract\*`(6)、其余各 1–2 例。已逐类抽样验证：Workflow/Time 类是 HEAD 既有的
`403 vs 200/201`（测试使用已退役的 role-assignment 写路径建夹具），`SodRiskAcknowledgementTest` 的 6 例
全部请求 `/v1/users/{id}/bindings` 与 `/v1/users/{id}/roles`（HEAD 即返回 410）。

---

### 主流程验证

- [x] 只提交 `role_code` + 有效期 + 原因 → `PUT /v1/users/{id}/role-bindings` 返回 200 — 单元/接口层：`V27UserRoleBindingApiTest`、`systemUsersPage.spec.ts`、`v27UserRoleBindings.spec.ts`
- [x] 该用户 `auth_version` +1，`user_roles` 新增对应行，`user_role_anchors` 不存在 — `V27UserRoleBindingApiTest`、`V27IamSchemaTest`（`assertFalse(Schema::hasTable('user_role_anchors'))`）
- [x] 审计出现 `iam.user.role-bindings.replaced` — `V27UserRoleBindingApiTest` 既有用例
- [x] 该用户全部会话被撤销（旧 cookie 请求 401） — `V27UserRoleBindingApiTest` 既有会话撤销断言
- [x] `GET /v1/users/{id}/role-bindings` 返回 `scope` 只读摘要，无 `parameters` — `v27UserRoleBindings.spec.ts`、`v27RoleMembersDrawer.spec.ts`
- [x] 角色管理配置两个 `ORG_UNIT` → 该角色用户对两部门员工均可见 — 接口层：`RoleAuthorizationApiTest::test_same_capability_can_be_granted_for_two_org_units`、`V27LegacyIamBoundaryTest`（两行 `ORG_UNIT` → 2 条 `authority_bindings`）；前端：`roleScopeEditor.spec.ts`。**跨部门可见性的真实数据联调：NOT RUN**

### 关联流程验证

- [x] `POST /v1/roles/{id}/member-changes` 同一语义，payload 无 `parameters` — `v27RoleMembersDrawer.spec.ts`
- [x] 角色改能力/范围 → 该角色所有用户 `authority_bindings` 重建 + 会话撤销 — `V27RoleAdminApiTest`、`RoleAuthorizationApiTest` 既有用例
- [x] `GET /v1/users/{id}/permissions-preview` 与角色级范围一致 — `V27PagePermissionApiTest`（32/32）
- [x] `assigned_case` 按当前待办行为 — `V27RoleAssigneeTest`(13/13)、`AssignedRunAuthorityTest`。**注：不再是 HR_ADMIN 专有，见 PA-1**
- [x] `RECRUITER` 对 `GET /v1/cases` 由 403 变为 200，且列表仅含其参与案例 — `FeatureAccessVersusRowScopeTest`（功能准入 true + 非成员案例 `allows()` false）。**真实 HTTP 联调：NOT RUN**
- [x] `CaseQueryService::visibleQuery()` 的成员关系过滤保持不变 — 该文件未改动（`git diff` 为空）
- [x] 无任何角色拥有 `workflow.case.admin`，`visibleQuery()` 短路旁路仍关闭 — 字符码检索确认无模板授予；`visibleQuery()` 未改动。**真实数据库复核：NOT RUN**
- [x] `assigned_run` 批次成员可审批、非成员 403、移出后失效 — `AssignedRunAuthorityTest`（能力特定成员关系、移出后具体锚点归零）

### 边界情况验证

- [x] `anchor_mode: 'BINDING'` 请求 → 422 `CAPABILITY_ANCHOR_MODE_INVALID` — `RoleAuthorizationApiTest`
- [x] `FIXED` + `ORG_UNIT` 缺 `anchor_id` → 422 `CAPABILITY_ANCHOR_ID_REQUIRED` — `RoleAuthorizationApiTest` 既有用例
- [x] `DYNAMIC` + 非白名单 `anchor_key` → 422 `CAPABILITY_ANCHOR_KEY_NOT_SUPPORTED` — `RoleAuthorizationApiTest`
- [x] 日期越界 / 有效期重叠 / 过期角色 → 各自 422 — `V27UserRoleBindingApiTest`
- [x] Actor 范围窄于角色范围 → 403 `PRIVILEGE_ESCALATION_FORBIDDEN` — `V27LegacyIamBoundaryTest`、`V27PagePermissionApiTest`
- [x] SoD 未确认 → 422，确认后 200 — `V27UserRoleBindingApiTest`（SOD 用例）＋ `v27UserRoleBindings.spec.ts` 确认流程。**注：`SodRiskAcknowledgementTest` 6 例仍指向已退役路由（HEAD 即 410）**
- [x] 最后超管移除 → 拒绝 — `V27UserRoleBindingApiTest` 既有用例
- [x] 无 `iam.user.assign-roles` → 403；旧写路由 → 410 — `V27UserAdminApiTest`、`retiredRoleWrite`
- [x] `DRAFT`/`DISABLED` 角色在下拉中 disabled — `v27UserRoleBindings.spec.ts`、`systemUsersPage.spec.ts`
- [x] 页面表格箭头与名称同行、超长名称省略 — 组件样式契约断言（`systemPagesPage.spec.ts`）；**真实浏览器 1440px/640px 几何复测：NOT RUN**

### Test

```bash
cd backend
php artisan test --filter "V27UserRoleBindingApiTest|AssignedRun|RoleAuthorization|AuthorizationCeiling"
cd ..
pnpm --dir frontend exec vitest run \
  tests/unit/v27UserRoleBindings.spec.ts \
  tests/unit/v27RoleMembersDrawer.spec.ts \
  tests/unit/systemUsersPage.spec.ts \
  tests/unit/systemPagesPage.spec.ts \
  tests/unit/roleScopeEditor.spec.ts
```

### Build

```bash
pnpm --dir frontend run build
```

### Lint

```bash
pnpm lint
cd backend && vendor/bin/pint --test
```

### Typecheck

```bash
pnpm typecheck
cd backend && php -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
```

### 契约与架构门禁

```bash
pnpm openapi:generate
pnpm openapi:check
pnpm openapi:validate
node deploy/scripts/openapi-lint.mjs
pnpm actions:check
cd backend
php artisan capability:audit
php artisan arch:test
```

### 证据纪律

- 未执行的检查记 `NOT RUN`，失败记 `FAIL`，不得记为 `PASS`（规则 17、22）。
- 后端既有基线 37 errors / 113 failures 必须与新增失败分开陈述。
- 真实 MySQL 与真浏览器复测若未跑，记 `NOT RUN`。

---

## Execution Log

按 Step 顺序执行，每步先写失败测试再实现（TDD，AGENTS.md 规则 1）。

| Step | 内容 | 结果 |
| ---- | ---- | ---- |
| 1 | 收敛锚点模式为 FIXED/DYNAMIC；新增 `DynamicAnchorCatalog`；删除 `allowUnboundTemplateAnchors` | 完成。`RoleAuthorizationApiTest` 新增 4 例先失败后通过 |
| 2 | 新增 `AssignedRunAuthority`；`AssignedCaseAuthority` 去硬编码；仓库改为「按声明注入」；`permits()` 对齐若依语义 | 完成。新增 `AssignedRunAuthorityTest`(3) 与 `FeatureAccessVersusRowScopeTest`(2) |
| 3 | 删除 `BINDING` 与 `user_role_anchors` 全链路（服务/控制器/planner/snapshot/模型/迁移） | 完成。`V27UserRoleBindingApiTest` 35/35；`app/` 内无 `user_role_anchors` 残留 |
| 4 | Actor 上限改为按角色既有 `role_capabilities` 校验 | 完成（与 Step 3 同批改，签名与调用点同步） |
| 5 | OpenAPI 契约与生成物同步 | 完成。`openapi:generate/check/validate` 与 `openapi-lint` 全通过 |
| 6 | 种子与目录归一：具体锚点或动态解析器；`ROLE_TEMPLATE_ANCHOR_UNRESOLVED` fail-closed | 完成。14 个测试类的根组织夹具补齐；`V27CatalogSyncTest` 36/36 |
| 7 | 分配角色抽屉改为若依式（多选 + 表格 + 只读范围） | 完成。`v27UserRoleBindings.spec.ts` 11/11 |
| 8 | 角色成员抽屉同步 | 完成。`v27RoleMembersDrawer.spec.ts` 3/3 |
| 9 | 角色范围编辑器支持多锚点与 DYNAMIC | 完成。`roleScopeEditor.spec.ts` 5/5 |
| 10 | 页面名称/图标同行 | 完成。`systemPagesPage.spec.ts` 19/19（含样式契约断言） |
| 11 | 只列可分配角色 | 完成。`systemUsersPage.spec.ts` 27/27 |
| 12 | 测试与文档 | 完成（ADR-0049 新增、ADR-0048 标注、UI 规范更新） |

---

## Plan Adjustment

（如执行中发现范围变化，在此记录并等待确认）

### PA-1. 【执行中发现，已获确认】`permits()` 的 `taskScoped` 闸门与若依语义冲突

**原计划**（0-A 节 65、71、74 行）：断言去掉 `AssignedCaseAuthority` 的能力硬编码后，
`RECRUITER` 对 `GET /v1/cases` 由 403 变 200。因果链只识别了
`EloquentAuthorityBindingRepository:77` 一处特判。

**新发现**：`CapabilityAuthorizer::permits()`（198-204 行）还有第二道闸：

```php
foreach ($this->matchingBindings($p, $capability, $businessDate) as $grant) {
    if (! $grant->taskScoped) { return true; }
}
return false;
```

而 `EloquentAuthorityBindingRepository:92` 把任何带 `source_binding_key` 的行标为
`taskScoped: true`。故即使去掉能力硬编码，`matchingBindings()` 仍全为 task-scoped 行，
`permits()` 仍返回 `false` → 仍是 403。计划 0-A 的行为结论在所列范围内**不可达**。

**为什么需要调整（第一性原理）**：`taskScoped` 闸门把「是否拥有非任务级锚点」当成
**功能级**准入条件。若依不是这样：

| 层 | 若依 | 本系统（修复前） |
|---|---|---|
| 功能准入 | `sys_role_menu` + 权限串并集 | 额外要求存在非 task-scoped 授权行 |
| 行级范围 | `sys_role.data_scope` + `sys_role_dept` | `constrain()` / `allows()` / 领域查询 |

**调整（用户已确认「学习若依后台管理系统的方案，融合到本系统」）**

- `CapabilityAuthorizer::permits()` 删除 `taskScoped` 排除循环，恢复「持有该能力即通过功能准入」。
- `BindingGrant::taskScoped` 保留为来源标记，不再作功能级判据。
- 行级安全由既有三层保证，未改：`constrain()` 空集返回 `1 = 0`；`allows()` 逐对象校验成员关系；
  领域查询自带过滤（`CaseQueryService::visibleQuery()`、`runIdsForUser()`）。
- 实现补充：`DYNAMIC` 声明在无具体对象时产出 `anchor_id = null` 的声明行，只满足功能准入，
  永远无法满足对象级检查。这比计划原文更精确地表达了「声明即准入、对象另行校验」。

**影响与残余风险（如实记录）**

1. 功能级放宽是**可观测行为变更**：`RECRUITER` 首次可进审批中心，`HR_SPECIALIST` 首次可按
   被指派案例作决定。用户已确认；行级可见性不变。
2. `GET /v1/workflow/templates` 对 `workflow.case.read` 持有者放开：返回流程模板定义元数据
   （code/name/version/status/node_count），非个人数据；记录为已知放宽，未新增过滤。
3. `taskScoped` 不再影响准入，故 `AssignedRunAuthority` 的动态行也不会挡住 PAYROLL_RUN 集合入口。

### PA-2. 【执行中发现】控制器 `in:` 规则会吞掉机器可读 reason

计划 Step 1 第 3 点要求控制器规则改为 `in:FIXED,DYNAMIC`，但 Step 1 验证与第 5 节边界清单
要求 `anchor_mode: 'BINDING'` 返回 `422 CAPABILITY_ANCHOR_MODE_INVALID`。Laravel 的 `in:`
只产出字段错误、不携带 `reason`。

**调整**：控制器规则改为 `['sometimes','string','max:16']`，模式合法性由
`RoleAdminService::validateGrants()` 单点判定，产出 `CAPABILITY_ANCHOR_MODE_INVALID`。
严格性不变（非法值仍 422），且保持单一校验权威。

### PA-3. 【执行中发现】为通过架构门禁移除对 Payroll 表的直接读取

计划 Step 6 曾计划用 `payroll_runs` 取默认批次。`arch:test` 判定 IAM 直接访问 Payroll 属违规，
且 `PAYROLL_RUN` 已改为 `DYNAMIC`，无需默认 id。根组织改由 `OrganizationDirectory::tree()`
契约读取。架构违规由 3 降为 1（仅剩既有 Workflow→Payroll 违规）。

### PA-4. 【执行中发现】计划外但必要的删除

`RoleAssignmentRevalidationHook` 仅被已删除的 `assignRole` 死路径使用；保留会成为无调用方的
测试缝。已一并删除，并同步从 `UserAdminController` 构造器移除。

### PA-5. 【执行中发现】契约文件行尾被脚本改写后已复原

批量文本编辑曾把 `docs/openapi/openapi.yaml` 与 `docs/05-ui-guidelines.md` 的 LF 行尾
改为 CRLF，导致整文件 diff。已转回 LF，两文件 diff 恢复为最小变更（30/49、1/1 行）。
