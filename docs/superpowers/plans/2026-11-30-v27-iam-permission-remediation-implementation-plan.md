# FactoryHR V2.7 IAM 权限等专项整改 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按已确认的 V2.7 专项，把代码拥有的页面/权限目录升级为“代码注册合同 + 数据库运行态发布目录”，支持页面与权限、角色管理和用户角色绑定，并让菜单、页面访问、动作、API、数据范围、字段和旧会话由同一授权投影即时生效。

**UI 决策接续（2026-12-04）** 侧栏、工作区、角色授权及用户预览的交互以[系统管理工作台实施计划](2026-12-04-v27-system-management-workbench-implementation-plan.md)为准。页面与权限的两个原路径保留各自的准入及动作身份。侧栏至多显示一个「页面与权限」入口。角色授权在单树中准备待保存的页面、必需查看能力和动作，服务端继续分别判定页面准入、菜单显示、动作、范围和字段档位。[ADR-0042](../../adr/0042-v27-iam-resource-catalog-and-role-governance.md) · [ADR-0045](../../adr/0045-iam-catalog-publication-transaction-lock.md)

**Architecture:** 保留 Laravel 模块化单体、现有七种 anchor、P0-P3 字段档位、`CapabilityAuthorizer`、`RequireCapability`、`AuthorizationSnapshot` 和 Vue 3 + Element Plus。代码继续拥有可执行路由/组件/API/动作及范围/字段上限；数据库只拥有已发布的中文元数据、启停状态、合法页面动作关系和角色/用户授权。运行时只读取一份数据库发布目录和一份当前授权投影，旧 code-owned 页面目录与 `menu_overrides` 不再作为第二套授权真相。

**Tech Stack:** PHP 8.4 / Laravel / SQLite+MySQL / PHPUnit / OpenAPI 3.1 / Vue 3.5 / TypeScript / Pinia / Vue Router / Element Plus / Vitest / Playwright / pnpm.

## Global Constraints

- 当前基线为 `fe5a6c0c`；该提交包含 V2.6 收尾。V2.7 整改包的 `028d6e23` 仅作为历史静态库存基线，进入实施前必须重新扫描实际代码和数据库索引。
- 不编辑已合并 migration；所有数据库结构变更使用新的匿名类 migration。
- 每个表只有一个写入 owner；IAM 表和 IAM 授权关系只能由 IAM 模块写。
- 不建立第二套 IAM、权限求值器、页面目录或角色授权写路径。
- `/v1/health`、`/v1/meta` 等既有 public allowlist 之外，所有 `/v1` 路由继续使用真实 capability 中间件；隐藏按钮和菜单不能代替服务端鉴权。
- 七种 anchor 固定为 `SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/CASE/PAYROLL_RUN/COMPANY`；字段档位固定为 `P0_PUBLIC/P1_INTERNAL/P2_SENSITIVE/P3_RESTRICTED`。
- 普通角色不得持有 wildcard；只有受保护 `SUPER_ADMIN` 可以使用 wildcard。至少保留一名可登录、有效、具备恢复能力的超级管理员。
- 页面可见性与页面访问分离：菜单隐藏不阻止合法深链；页面停用/草稿才阻止访问。
- 页面授权不自动授予动作；新增权限关联不自动授予任何角色。
- 用户角色绑定一次事务提交全部新增、修改和撤销；不能逐个 POST/DELETE 形成半成品。
- 授权校验必须比较实际 `anchor_id`、有效期和字段上限，不能只比较 anchor 类型。
- 金额使用整数最小货币单位；本次不修改薪酬算法、工资发布状态机、审批状态机或业务数据。
- 新页面只能在已编译、已注册的 route/component 白名单内发布；数据库不能加载任意组件、脚本、URL、SQL 或控制器。
- 不新增员工自助、SaaS、租户、强制 MFA 或外置授权服务。
- 不运行全量 `gate:all`、完整 E01-E32、21 模块真实数据矩阵或全量 37/38 路由视觉黄金基线；必须执行受影响的 contract/unit/feature/typecheck/lint/build 和最小真实闭环。未执行项标记 `NOT RUN`，不能报告为 `PASS`。
- **Plan Adjustment under ADR-0043 (2026-12-01):** IAM `user_roles`/role expiry inputs use strict UTC `YYYY-MM-DD` and half-open `[valid_from, valid_to)`; `valid_to` is first inactive date, same-date endpoints are empty/rejected. This overrides any RFC3339 offset examples/tests and IAM authorization-preview as-of calculations below (preview evaluates IAM grants using server UTC date). It does not change non-IAM business DATE algorithms or explicit reporting `as_of` contracts. Follow ADR-0043 plus `docs/superpowers/plans/2026-12-01-v27-remaining-iam-remediation-plan.md` for all IAM time behavior and migration gates.
- 任何计划外文件、范围扩大或原计划不准确，必须先暂停并追加 `Plan Adjustment` 等待确认。

---

## 1. Goal

### 1.1 本次修改目标

1. **页面管理 `/system/pages`**：支持目录/页面/详情/系统节点的数据库发布、编辑展示元数据、发布/停用/归档、注册资源选择、页面动作关系和影响预览；运行时页面、菜单、路由都以发布目录为准。
2. **权限管理 `/system/permissions`**：原路径进入「页面与权限」工作区，展示数据库能力元数据、真实实现/API、关联页面、授权角色、风险及启停状态；能力代码/API/范围/字段上限仍由代码合同限制。
3. **角色管理 `/system/roles`**：主页面改为标准角色列表；新增空角色、编辑普通预设、复制、停用、归档、授权抽屉和成员抽屉；仅 `SUPER_ADMIN` 受保护。
4. **用户管理 `/system/users`**：保留账号 CRUD，新增独立用户角色绑定实例、逐绑定范围/有效期/参数、全量原子保存、角色侧成员维护和有效权限预览。
5. **统一授权求值**：菜单、可访问页面、页面动作、API、查询范围、导出/下载、队列/审批角色消费者使用当前 `auth_version`、当前角色状态和同一权限投影；菜单隐藏与页面停用严格区分。
6. **真实能力拆分**：按 `05_147动作权限与API逐项审计.csv`、OpenAPI 和真实按钮，拆分可独立授权的动作能力；同一 API/同一业务动作可共享能力，不同业务动作不再共用假独立按钮。
7. **I2/I3 影响收口**：正确迁移旧 capability、角色、用户绑定和 menu override；保留用户、员工、业务历史、审计和稳定 role_code；旧写路径退役或委托同一服务。
8. **UI 最小闭环**：IAM 页面使用既有 V2.6 UI 原语；表格固定布局、数值列宽、固定操作列、内部横滚；角色授权使用宽抽屉；组织/案例/工资批次使用业务选择器。

### 1.2 不包含内容

- 不重做员工、组织、合同、考勤、请假、加班、出差、薪酬、绩效、招聘、培训、公告、审批等业务规则和状态机。
- 不向员工默认创建账号，不恢复员工自助业务权限。
- 不改写历史审批、公告受众快照、工资数据、审计记录或历史授权快照。
- 不删除正式业务数据；破坏性 IAM 重建只在显式维护命令、隔离副本和备份验证之后执行。
- 不新增第二套 UI 库、动态低代码页面、数据库自定义 API、任意 SQL 谓词或可编辑 capability 字符串。
- 不把全量门禁缺失解释为验收通过；快速路径不等于 V2.7 03 的生产 GO。
- 不为未来插件化/多租户提前抽象。

### 1.3 成功标准

1. 新库安装只产生一名可登录 `SUPER_ADMIN`；重复安装不复制账号、不重置密码、不覆盖普通角色。
2. 管理员创建真实注册页面、发布、配置权限、角色授权、分配用户后，不重新打包即可在菜单、路由、按钮和 API 四层生效。
3. 未知组件、未注册 API/action、循环目录、受保护页面、伪造 capability 均被拒绝；草稿不能授权或出现在导航。
4. 隐藏菜单后合法深链仍可访问；停用页面后路由和 API 均拒绝；权限停用后旧会话直接调用真实 API 被拒绝。
5. 普通角色可编辑、可建空角色、可复制且不复制成员；同步代码不覆盖普通角色；只有 `SUPER_ADMIN` 不可被普通管理员编辑/删除/授予。
6. 同一用户可为同一角色保存两个不同组织范围；同能力多 anchor 实例不因唯一键冲突；撤销一个来源不删除另一个合法来源。
7. 角色/用户绑定保存第二项失败时全部回滚；并发修改同一个角色只允许一个成功，其余返回 409。
8. A 部门管理员不能授予自己或他人 B 部门同类型范围；A 范围低字段与 B 范围高字段不能拼接；按具体记录和字段裁剪。
9. 最后超级管理员的停用、角色撤销、密码/权限破坏性操作由事务锁保护，至少保留一名可登录超管。
10. 四入口在 1440、1920、1280、1024 宽度下无单字换行、操作列固定、表格内部横滚、弹层头尾固定、控件高度 36px、页面 padding 24px。
11. `actions:check`、`page-model:check`、受影响 OpenAPI contract、targeted PHPUnit、targeted Vitest、typecheck、lint、build 和最小 Playwright 闭环真实执行；未执行项为 `NOT RUN`。

---

## 2. Current Understanding

### 2.1 当前实现方式

#### 页面与菜单

- 前端 `frontend/src/router/registry.ts` 的 `PAGE_REGISTRY` 是编译期路由/组件/菜单/页面 capability 的唯一前端注册表。
- 后端 `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php` 另维护 37 页硬编码目录。
- `PageActionCatalog.php` 读取 `pageActions.generated.php`；生成的 TS/PHP/JSON 由 `frontend/src/router/registry.ts`、`CapabilityCatalog.php`、OpenAPI 和 `docs/generated/action-input.json` 生成。
- `SystemPagesPage.vue` 调用 `/v1/pages/catalog`、`/v1/system/menus`、`/v1/capabilities`，仅能内联编辑菜单 label/visible/sort_order。
- `MenuAdminController` 通过 Platform 的 `MenuOverrideReader/Writer` 写入 `menu_overrides`。
- `PermissionProjection` 将 `authority_bindings`、`user_roles`、`role_pages`、硬编码页面目录和 `menu_overrides` 组合为 `/me/permissions`。
- `menu_visible=false` 当前会让页面进入 `denied` 并从可见页面排除，导致隐藏菜单但无法深链。

#### 权限目录

- 当前没有 `/system/permissions` 页面、路由、控制器、OpenAPI 或数据库页面。
- `/v1/capabilities` 只读，`CapabilityCatalog` 说明能力定义代码拥有，数据库 `capabilities` 是同步读模型。
- 147 个动作映射到 79 个 capability；多个语义不同动作共用粗粒度 capability。
- `SyncCapabilitiesCommand` 会删除重建 14 个模板 grants 和 role_pages，普通配置可能被覆盖。
- `docs/audit/2026-11-26-v2-action-gaps.json` 当前记录 82 个写 API 无页面动作映射、8 个 capability gap。

#### 角色

- `roles`、`role_capabilities`、`role_pages` 保存角色和授权；`role_capabilities` 有 `anchor_id`，但唯一键没有包含它。
- `RoleTemplateCatalog` 有 14 个代码模板；`SUPER_ADMIN` 和 `SYSTEM_ADMIN` 都持有 wildcard，安装器绑定 `SYSTEM_ADMIN`。
- 普通模板当前在 API 中不可编辑/删除；新增角色必须从已有角色复制至少一项 capability。
- `SystemRolesPage.vue` 左侧角色列表、右侧四 Tab，授权选项来自前端 `PAGE_REGISTRY`。
- `RoleAuthorizationController` 已使用 `CommandRunner` 和数据库事务，但 `expected_version` 可选、没有 `catalog_version`、使用 `iam.role.manage`。
- 角色 capability 修改后只 `AuthorizationSnapshot::replay()` 复制旧 authority bindings，没有按新 role_capabilities 重建派生授权。
- `AdminProtectionGuard` 的权限上限比较只比较 anchor 类型，忽略实际 `anchor_id` 和有效期。

#### 用户角色

- `SystemUsersPage.vue` + `UserRoleDrawer.vue` 逐个 POST/DELETE 角色。
- `binding_anchors` 按 anchor_type 汇总，多个角色同类型范围会互相覆盖；组织、案例、工资批次使用手工数字 ID。
- `user_roles` 无稳定 binding key、状态、row_version；`valid_to` 非空。
- `authority_bindings` 没有来源 binding key，撤销一个角色来源可能误删同能力其他来源。
- `users.display_name` 未持久化；无员工关联账号只能显示 username。
- `AuthorizationSnapshot` 复制绑定和角色，但不复制 role binding anchors，也不重建角色变更后的能力。

#### 跨模块消费者

- Workflow 通过 `IamAssigneeDirectory::userIdsWithRole()` 查角色成员。
- Engagement 通过 `EloquentUserAudienceDirectory` 查公告受众和用户角色。
- Lifecycle 模板/任务保存 role_code 或 assignee_role。
- Payroll 使用用户成员关系、`ApprovalService` 和 SoD 规则。
- 上述消费者没有统一过滤当前 `users.auth_version`、启用用户、有效角色和过期时间，历史 `user_roles` 行可能继续被视为当前成员。

### 2.2 涉及模块

- IAM：认证、权限、角色、用户、CLI、安装、审计。
- Shared Authorization：authorizer、snapshot、binding validity、anchor 类型、字段档位。
- Platform：现有 menu override 服务退出运行时写路径，安装状态与命令注册。
- Workflow：role assignee 与模板 role_code。
- Lifecycle：入职/异动任务角色引用。
- Engagement：公告受众、通知分发。
- Payroll：用户成员和职责分离。
- Organization/People：只通过既有 Contracts 提供 anchor 存在性、子树、员工/任职查询。
- Frontend Platform：四个 IAM 入口、共享 UI 原语、session/router/navigation。
- Build/Contract：OpenAPI、action manifest、page model、资源合同生成。

### 2.3 数据流 / 调用链

1. **编译期**
   - `registry.ts` + `pageComponents.ts` + OpenAPI + `CapabilityCatalog` + `action-input.json`
   - → `pageActions.generated.php` / `pageActions.ts` / `page-actions.json`
   - → `PAGE_REGISTRY.actions` 和角色动作矩阵。

2. **发布期**
   - 目标：注册资源合同 → `iam:sync-catalog --dry-run` diff → 单事务发布 `iam_pages`、`iam_page_actions`、`capabilities`、`iam_catalog_revisions`。
   - 当前：`iam:sync-capabilities` 覆盖模板 grants/page grants，没有页面 DB CRUD 和 catalog revision。

3. **角色授权**
   - 目标：`PUT /roles/{code}/authorization`
   - → 校验 page/read/action/anchor/field/catalog version
   - → 写 `role_pages`、`role_capabilities`
   - → 重建受影响用户 role-derived `authority_bindings`
   - → 一次 replay，bump `auth_version`，撤销旧会话
   - → 写审计。

4. **用户角色**
   - 目标：`PUT /users/{id}/role-bindings`
   - → 校验全部 binding/parameters/validity/role status
   - → 写当前快照的 `user_roles` 与 `user_role_anchors`
   - → 重建 authority bindings
   - → 一次 replay
   - → 审计和会话失效。

5. **运行态**
   - `users.auth_version` + 当前 `user_roles` + `user_role_anchors` + `role_capabilities` + `role_pages`
   - + 已发布 `iam_pages`/`iam_page_actions` + active `capabilities`
   - → `PermissionProjection`
   - → `/me/permissions`、`/me/capabilities` 兼容视图、用户预览
   - → 前端菜单、路由、按钮、API 中间件、对象 `allowed_actions`、Workflow/Engagement 成员解析。

### 2.4 已确认影响范围

- 直接改动数据库结构、IAM 写路径、授权求值、安装/升级、OpenAPI、生成物和四个 IAM 前端入口。
- 关联改动 Workflow/Lifecycle/Engagement/Payroll 的角色消费者查询，但不改变其业务状态机。
- 维护 147 个动作、82 个显式写 API 缺口、8 个 capability gap 的处置表；只有真实页面按钮或真实服务入口才能进入授权目录。
- 现有固定 37 页、14 模板、SYSTEM_ADMIN wildcard、模板不可编辑、system-pages 只读等测试必须随需求更新。
- 目标页面数增加 `system-permissions` 后为 38；页面 code 和已有 route/path 保持不变。

### 2.5 规格与源码差异

1. V2.7 包基线是 `028d6e23`，当前 HEAD 是 `fe5a6c0c`；04/05 行号和 UI 结构需要重扫描。
2. 规格建议 `users.employment_id`，当前权威关系是 `employment_user_links`；保留现有关系表，API 暴露当前绑定，不增加重复真值。
3. 规格目标角色字段 `kind/status`，当前是 `is_template`；需前向迁移并停止用 `is_template` 作为普通角色保护依据。
4. 当前 `docs/openapi/iam.yaml` 是历史 fragment，canonical `docs/openapi/openapi.yaml` 才是合并契约；两者都要与测试同步。
5. 当前安装器绑定 `SYSTEM_ADMIN`，而 V2.7 要求只有 `SUPER_ADMIN` 是保护角色且安装器创建/绑定超级管理员。
6. V2.7 文件头仍写“待确认”，但用户本轮已明确确认实施；按用户确认执行，不重新讨论需求。
7. 用户要求“不做全量门禁和测试”，但 03 把 E01-E32、21 模块和真实 Playwright 作为生产 GO 条件；本计划排除全量 `gate:all`，但不会把未执行 E2E 报告为 PASS 或 GO。

---

## 3. Implementation Steps

每个 Step 都按 TDD 执行：先写/改测试并确认因目标行为缺失而失败，再做最小实现，最后运行该 Step 的验证命令。所有写入必须限制在已列文件；发现新文件先追加 Plan Adjustment。

### Step 1

#### Target

- 文件：
  - Add `docs/adr/0042-v27-iam-resource-catalog-and-role-governance.md`
  - Add `backend/tests/Architecture/V27IamGovernanceTest.php`
  - Modify `docs/01-architecture.md`
  - Modify `docs/02-permissions.md`
  - Modify `docs/05-ui-guidelines.md`
  - Modify `AGENTS.md`
  - Add `docs/implementation/v27/README.md`
- 模块：架构治理、IAM 不变量、执行基线。
- 函数/组件：无业务函数；新增架构测试断言 ADR 和文档中的稳定不变量。

#### Current Behavior

- ADR-0027/0028/0033/0036 仍声明 code-owned 页面目录、SYSTEM_ADMIN wildcard、模板不可编辑等旧规则。
- 04/05 的静态行号和 37 页基线来自 `028d6e23`，当前源码已包含 V2.6 提交。
- 没有 V2.7 正式 ADR、资源合同/权限矩阵/迁移映射/证据目录。

#### Change

- 在 ADR-0042 明确：
  - 代码是 route/component/API/action/capability/范围/字段上限合同。
  - 数据库是发布后的页面、动作关系、中文元数据、启停和授权状态。
  - 唯一受保护角色是 `SUPER_ADMIN`；普通角色模板首次安装后均普通可编辑。
  - 页面访问、菜单显示、动作执行、对象范围和字段是五个独立问题。
  - 旧 `iam.role.manage`、`iam.menu.manage`、`iam.user.manage`、`iam.binding.manage` 只做显式迁移，不作为新写接口鉴权。
- 更新 `docs/01-architecture.md` 的 IAM 表 owner 和运行时目录说明。
- 更新 `docs/02-permissions.md` 的页面/权限/角色/用户模型。
- 更新 `docs/05-ui-guidelines.md` 的固定表格、宽授权抽屉、对象选择器和四入口分离规则。
- 在 `AGENTS.md` 增加 V2.7 执行约束：不恢复员工自助、不双轨鉴权、不修改业务算法、快速路径不冒充实测通过。
- 在 `docs/implementation/v27/README.md` 登记计划、合同、矩阵、迁移映射、证据和发布清单的固定路径。
- 架构测试读取 ADR/文档，断言关键词：`iam_pages`、`iam_page_actions`、`catalog_version`、`SUPER_ADMIN`、`menu_visible`、`source_binding_key`、`single projection`。

#### Reason

先固定 V2.7 的不变量，避免实现时继续沿用旧 ADR 或在两个目录/两套授权之间漂移。

#### Risk

- 文档可能被误解为允许任意数据库页面或任意 capability 字符串；ADR 必须同时强调编译白名单和代码上限。
- AGENTS.md 是仓库级指令，修改会影响后续所有执行者，措辞必须只覆盖 V2.7 范围。

#### Verification

先运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Architecture/V27IamGovernanceTest.php
```

预期 RED：`V27IamGovernanceTest` 找不到或 ADR-0042 不存在。

实现后同一命令预期 PASS；并运行：

```bash
git diff --check
```

预期：无空白错误。

---

### Step 2

#### Target

- 文件：
  - Add `backend/database/migrations/2026_11_30_100000_create_v27_iam_catalog_tables.php`
  - Add `backend/database/migrations/2026_11_30_100100_evolve_v27_iam_authorization.php`
  - Add `backend/app/Modules/IAM/Models/IamPage.php`
  - Add `backend/app/Modules/IAM/Models/IamPageAction.php`
  - Add `backend/app/Modules/IAM/Models/IamCatalogRevision.php`
  - Add `backend/app/Modules/IAM/Models/UserRoleAnchor.php`
  - Modify `backend/app/Modules/IAM/Models/Capability.php`
  - Modify `backend/app/Modules/IAM/Models/Role.php`
  - Modify `backend/app/Modules/IAM/Models/RoleCapability.php`
  - Modify `backend/app/Modules/IAM/Models/UserRole.php`
  - Modify `backend/app/Modules/IAM/Models/User.php`
  - Modify `backend/app/Modules/IAM/Models/AuthorityBinding.php`
  - Add `backend/tests/Feature/IAM/V27IamSchemaTest.php`
- 模块：IAM 数据库结构、Eloquent 模型。
- 函数/组件：模型 `$fillable`、`casts()`、关系；migration `up(): void`、`down(): void`。

#### Current Behavior

- 没有 `iam_pages`、`iam_page_actions`、`iam_catalog_revisions`、`user_role_anchors`。
- `capabilities` 没有中文名称、模块、状态、registry_ref、version、protected。
- `roles` 无 kind/status；`is_template` 仍决定模板不可编辑。
- `role_capabilities` 唯一键是 `(role_code, capability_code, anchor_type)`，允许不了同类型多个 anchor_id。
- `user_roles.valid_to` 非空；无 binding_key/state/row_version/revoked 信息。
- `authority_bindings` 无 source_binding_key，多个来源同 capability/anchor/日期会合并。
- `users` 没有 display_name 和 row_version。

#### Change

创建 `iam_pages`：

```text
id
page_code string(160) unique
node_type string(16)              DIRECTORY|PAGE|DETAIL|SYSTEM
parent_id unsignedBigInteger nullable index
route_key string(160) nullable
component_key string(160) nullable
name_zh string(160)
icon_key string(64) nullable
sort_order integer default 0
menu_visible boolean default true
state string(16) default DRAFT     DRAFT|ACTIVE|DISABLED|RETIRED
required_read_code string(120) nullable
detail_of string(160) nullable index
protected boolean default false
version unsignedInteger default 1
created_by/updated_by unsignedBigInteger nullable
timestamps
index(node_type, state)
index(parent_id, sort_order)
```

创建 `iam_page_actions`：

```text
id
page_code string(160)
action_key string(120)
capability_code string(120)
label_zh string(160)
sort_order integer default 0
state string(16) default ACTIVE
registry_ref string(160)
version unsignedInteger default 1
timestamps
unique(page_code, action_key)
FK page_code -> iam_pages.page_code
FK capability_code -> capabilities.code
```

创建 `iam_catalog_revisions`：

```text
id
version unsignedBigInteger unique
registry_digest string(64)
status string(16)                 DRAFT|PUBLISHED|SUPERSEDED
actor_user_id unsignedBigInteger nullable
diff_json json
reason string(255)
published_at timestamp nullable
timestamps
```

扩展 `capabilities`：

```text
name_zh string(160) nullable
module_code string(64) nullable index
description_zh text nullable
state string(16) default ACTIVE   DRAFT|ACTIVE|DISABLED|RETIRED
protected boolean default false
version unsignedInteger default 1
registry_ref string(160) nullable
```

扩展 `roles`：增加 `kind`（PROTECTED/NORMAL/TEMPORARY，默认 NORMAL）、`status`（DRAFT/ACTIVE/DISABLED/RETIRED，默认 ACTIVE）；将现有 `is_template=1` 回填 `kind=NORMAL`，仅 `SUPER_ADMIN` 回填 `kind=PROTECTED`；删除 `is_template` 列。

扩展 `role_capabilities`：增加 `anchor_mode`（FIXED/BINDING，默认 FIXED）和 `anchor_key`（string(120)，固定范围回填 `CAST(anchor_id AS CHAR)` 或 `'0'`）；删除旧唯一键，新增唯一键 `(role_code, capability_code, anchor_type, anchor_mode, anchor_key)`。

扩展 `user_roles`：增加 `binding_key`（ULID string(26)，按现有行回填）、`state`（ACTIVE/REVOKED/EXPIRED，默认 ACTIVE）、`row_version`（默认 1）、`revoked_at`/`revoked_by` nullable、`updated_at` nullable；将 `valid_to` 改为 nullable；增加索引 `(binding_key, auth_version)` 和 `(user_id, state, auth_version)`。

创建 `user_role_anchors`：

```text
id
user_role_id unsignedBigInteger
parameter_key string(64)
anchor_type string(24)
anchor_id unsignedBigInteger nullable
anchor_key string(120) default '0'
timestamps
unique(user_role_id, parameter_key)
FK user_role_id -> user_roles.id cascadeOnDelete
index(anchor_type, anchor_id)
```

扩展 `authority_bindings`：增加 `source_binding_key` string(26) default `''`；重建唯一键为 `(principal_id, capability_code, anchor_type, anchor_key, valid_from, auth_version, source_binding_key)`；增加索引 `(source_binding_key, auth_version)`。

扩展 `users`：增加 `display_name` string(120) nullable、`row_version` unsignedInteger default 1。

#### Reason

后续页面发布、合法动作关系、多 anchor 角色、稳定用户角色绑定、来源可追溯和乐观并发都需要真实结构；现有唯一键会直接阻断 V2.7 的 E17。

#### Risk

- 修改 `roles` 结构会触发现有 `is_template` 读取点；Step 4/9 必须全部替换。
- 现有 `user_roles` 行回填 binding_key 必须稳定且唯一；生产 MySQL 用 ULID 或 UUID 生成，SQLite 测试也要一致。
- 修改唯一键可能暴露既有重复数据；迁移应在事务中先校验，发现重复时中止并输出重复键。

#### Verification

先运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27IamSchemaTest.php
```

预期 RED：找不到 `iam_pages` 表或 `display_name` 列。

实现并迁移后预期 PASS；测试需覆盖：

- 新表/列存在。
- `role_capabilities` 可保存同 role+capability+ORG_UNIT 的两个不同 anchor_id。
- 完全重复 grant 被唯一键拒绝。
- `user_roles.valid_to` 可为 null。
- `user_role_anchors` 随 user_role 删除级联。
- `authority_bindings` 同 capability/anchor/日期可保存不同 source_binding_key。

补充 schema 检查：

```bash
cd backend
../.tools/php/php.exe artisan migrate:fresh --env=testing
../.tools/php/php.exe artisan migrate:status
```

预期：全部 migration 成功，无 pending。

---

### Step 3

#### Target

- 文件：
  - Modify `scripts/generate_action_manifest.mjs`
  - Modify `scripts/audit_action_manifest.mjs`
  - Modify `scripts/tests/generate_action_manifest.test.mjs`
  - Modify `scripts/tests/audit_action_manifest.test.mjs`
  - Modify `docs/generated/action-input.json`
  - Modify `docs/audit/2026-11-26-v2-action-gaps.json`
  - Add `docs/generated/registered-resources.json`
  - Add `backend/app/Modules/IAM/Authorization/registeredResources.generated.php`
  - Add `docs/implementation/v27/action-disposition.csv`
  - Add `docs/implementation/v27/resource-contract.json`
  - Modify `frontend/src/router/registry.ts`（字段解析支持，不新增页面）
  - Add `backend/tests/Contract/V27RegisteredResourceContractTest.php`
- 模块：注册合同生成、动作/页面/API 一致性校验。
- 函数/组件：
  - `buildRegisteredResources({pages, catalog, openapi, actions})`
  - `renderRegisteredResourcesPhp(resources)`
  - `validateRegisteredResources({resources, pages, catalog, openapi, actions})`
  - `validateActionDisposition({actions, gaps, resources})`

#### Current Behavior

- 生成器只输出 page actions，缺少 route_key/component_key/required_read/capability 合法性/服务动作分类。
- 82 个显式写 API 缺口和 8 个 capability gap 只被记录，没有统一处置字段。
- 页面动作和能力关系仍分散在 `PermissionResourceCatalog`、`registry.ts`、`action-input.json` 和 OpenAPI。

#### Change

- 扩展 `parseRegistryPages`，读取并输出 `componentKey`、`kind`、`menu`、`detailOf`、`requiredApis`；未在 `PAGE_REGISTRY` 的 registered capability 不得生成运行态页面。
- 生成 `registeredResources.generated.php`，结构固定为：

```php
[
  'registry_digest' => '<sha256>',
  'pages' => [
    '<page_code>' => [
      'page_code' => '<page_code>',
      'path' => '/...',
      'route_key' => '<route_name>',
      'component_key' => '<component key>',
      'kind' => 'base|workspace|detail|governance',
      'required_read_code' => '<capability|public>',
      'actions' => [
        ['action_key' => '...', 'capability_code' => '...', 'api' => 'POST /v1/...', 'label' => '...'],
      ],
    ],
  ],
  'service_actions' => [
    ['action_key' => '...', 'capability_code' => '...', 'api' => 'POST /v1/...', 'reason' => '...'],
  ],
]
```

- `docs/generated/registered-resources.json` 与 PHP 内容等价，供审计/前端对比使用；运行时只读 PHP。
- 为 `action-disposition.csv` 建立固定列：

```text
page_code,action_key,api,current_capability,new_capability,disposition,owner,reason
```

  其中 `disposition` 只允许 `PAGE_ACTION`、`SERVICE_ACTION`、`INTERNAL_ACTION`、`DEPRECATED`、`NO_UI`。
- 使用现有 147 条 action、82 条 gap、8 条 capability gap 初始化 CSV；每行必须有具体新 capability 或处理原因，不能留空。
- 生成器新增错误：
  - page action 的 API 在 OpenAPI 不存在；
  - OpenAPI 写 API 没有真实 capability；
  - action capability 不在 CapabilityCatalog；
  - action 和 route middleware 的 capability 不一致；
  - page required_read 不存在或不是 active read capability；
  - 同 page 同 action_key 重复；
  - `PAGE_ACTION` 无 UI pageCode；
  - `SERVICE_ACTION` 没有服务入口理由或 owner。
- `validateActionDisposition` 确保所有 147/82/8 行都有处置，并且只有 `PAGE_ACTION` 出现在页面动作矩阵。

#### Reason

后续角色页面树、权限反查、按钮授权和 OpenAPI 必须共享同一份合同；手工维护四份目录会继续漂移。

#### Risk

- 当前 147 action 中有些是 read-like POST（preview/validate），不能一律当写动作；处置文件必须区分页面动作与服务动作。
- 82 个 gap 中有内部 auth/MFA/import 动作，不能为了通过检查造 UI 按钮。
- `registeredResources.generated.php` 不能包含原始 HTML、闭包、磁盘路径或运行时可执行 PHP 代码。

#### Verification

先运行：

```bash
pnpm actions:check
```

预期 RED：缺少 registered resources 输出或 disposition 不完整。

实现后预期 PASS，并运行：

```bash
node scripts/generate_action_manifest.mjs
pnpm actions:check
node scripts/audit_page_components.mjs
```

测试须覆盖：

- 删除一个 registry page 后生成器报出 action orphan。
- action capability 与 route middleware 不一致时报错。
- same API 的多个 page action 可以共享 capability。
- 两个不同 API 不得伪装成同一页面 action capability，除非 disposition=`SERVICE_ACTION`。
- 37 个现有页面仍全部有 required_read/action/API 合同。
- `system-permissions` 尚未加入 registry 时，生成器明确列出等待 Step 12 的 page gap，不得静默通过。

---

### Step 4

#### Target

- 文件：
  - Modify `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php`
  - Modify `backend/app/Modules/IAM/Authorization/CapabilityDefinition.php`
  - Modify `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`
  - Modify `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`
  - Add `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`
  - Add `backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php`
  - Modify `backend/app/Modules/IAM/Console/Commands/SyncCapabilitiesCommand.php`
  - Modify `backend/app/Modules/IAM/Console/Commands/InstallCommand.php`
  - Modify `backend/tests/Feature/IAM/SyncCapabilitiesPreservesCustomGrantsTest.php`
  - Add `backend/tests/Feature/IAM/V27CatalogSyncTest.php`
  - Add `backend/tests/Unit/Authorization/V27CapabilityCatalogTest.php`
- 模块：能力目录、页面/动作目录发布、角色预设初始化。
- 函数/组件：
  - `SyncCatalogCommand` 签名 `iam:sync-catalog {--dry-run} {--reason=} {--accept-security-reduction}`
  - `SeedRolePresetsCommand` 签名 `iam:seed-role-presets`
  - `CapabilityCatalog::all(): array`, `find(string): ?CapabilityDefinition`, `activeCodes(): array`

#### Current Behavior

- `SyncCapabilitiesCommand` 覆盖 `Capability` 行，删除未在代码的能力，重写普通 14 个角色 grants/page grants。
- 安装器运行 `iam:sync-capabilities` 并绑定 `SYSTEM_ADMIN`。
- 角色模板中 `SYSTEM_ADMIN` 和 `SUPER_ADMIN` 都持有 wildcard。
- 没有 catalog revision、dry-run 或非破坏性元数据保留。

#### Change

- 将 `SyncCapabilitiesCommand` 改为兼容入口：输出 deprecation 提示后调用 `SyncCatalogCommand` 的同一服务；旧测试改为断言同步不再覆盖普通角色。
- `SyncCatalogCommand` 读取 `registeredResources.generated.php` 和 `CapabilityCatalog`：
  - `--dry-run` 只输出新增/变化/退役资源、受影响角色/用户和硬上限下降。
  - 非 dry-run 在单事务中写 `capabilities`、`iam_pages`、`iam_page_actions`、`iam_catalog_revisions`。
  - 已存在页面只更新代码拥有字段（route/component/required_read/action set），保留 `name_zh/parent_id/sort_order/icon_key/menu_visible/state/protected`。
  - 新页面默认 `DRAFT`；全新安装基线页面显式发布为 `ACTIVE`。
  - 新增能力默认 `ACTIVE` 但不授予任何角色；新增页面动作关系不授予角色。
  - 缺失代码/退役资源标记 `RETIRED`，不 `whereNotIn()->delete()`。
  - 若代码上限降低导致现有 grant 超限：dry-run 列出；apply 时必须带 `--accept-security-reduction`，否则失败；带参数时按新上限裁剪 field_profile，删除不允许的 anchor，重建受影响用户并写审计。
  - 发布成功后 version+1 并写 `iam_catalog_revisions`。
- 首次发布时把 `menu_overrides` 的 label/visible/sort_order 导入对应 `iam_pages`，随后不再读取旧表。
- `SeedRolePresetsCommand`：
  - 只在角色不存在时创建普通预设。
  - 普通预设全部 `kind=NORMAL`、`status=ACTIVE`、`expires_at=NULL`。
  - `SUPER_ADMIN` 是唯一 `kind=PROTECTED`，持有 wildcard；role_pages 指向所有已发布 active 页面。
  - `SYSTEM_ADMIN` 改为普通角色，移除 wildcard，显式授予 IAM 页面/权限/角色/用户/审计/设置相关能力；不默认授予薪资、证件、银行字段。
  - `EMPLOYEE` 不再自动创建或默认绑定；若升级库中已存在则保留并由迁移决定是否改为普通/退役。
- `InstallCommand` 改为调用 `iam:sync-catalog` 和 `iam:seed-role-presets`，绑定 `SUPER_ADMIN`。
- 新增/更新 V2.7 IAM capability code：
  - Page：`iam.page.read/create/update/delete/publish/disable/sync/bind-permission`
  - Permission：`iam.permission.read/create/update/retire/activate`
  - Role：`iam.role.read/create/update/delete/copy/authorize/assign-users`
  - User：`iam.user.read/create/update/disable/reset-password/assign-roles/revoke-session`
  - Audit：`iam.audit.read/export`
  - 保留 `iam.session.manage` 为 intrinsic SELF。
- 为业务模块按 `action-disposition.csv` 增加细粒度能力；同一真实 API 共用同一能力，不同可独立控制动作拆成不同能力。

#### Reason

版本升级不能重置角色，能力目录和页面目录必须版本化、可预检、可审计；安装器必须创建保护超管而不是普通 SYSTEM_ADMIN。

#### Risk

- 旧粗粒度能力的迁移会扩大/缩小权限；必须按 Step 3 disposition 和 Step 16 映射逐项执行，不得用通配自动迁移。
- 修改 RoleTemplateCatalog 会触发现有模板覆盖测试和安装测试。
- 代码能力上限降低时非法 grant 的裁剪必须有审计和 dry-run；不能在普通安装中静默执行。

#### Verification

先运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27CatalogSyncTest.php tests/Unit/Authorization/V27CapabilityCatalogTest.php
```

预期 RED：`iam:sync-catalog` 不存在，capability 数量/状态不匹配。

实现后预期 PASS，测试至少覆盖：

- dry-run 不写 DB。
- 二次同步不覆盖自定义角色 name/purpose/status/page grants/capability grants。
- 新页面默认 DRAFT 且不在角色授权树。
- 普通角色预设可编辑；SUPER_ADMIN 是唯一 protected/wildcard。
- 缺失资源被标 RETIRED，历史 grant 保留但运行时拒绝。
- 上限降低缺 `--accept-security-reduction` 时失败且 DB 不变。
- 带参数时只裁剪非法部分，其他 grant 保留。
- 重复执行 `iam:seed-role-presets` 不复制角色、不重置密码/绑定。

命令验证：

```bash
cd backend
../.tools/php/php.exe artisan iam:sync-catalog --dry-run --reason="v27 dry run"
../.tools/php/php.exe artisan iam:sync-catalog --reason="v27 baseline"
../.tools/php/php.exe artisan iam:seed-role-presets
```

预期：dry-run 写 0 行；正式同步后只产生一个 published revision；重复 seed 输出 skipped。

---

### Step 5

#### Target

- 文件：
  - Add `backend/app/Modules/IAM/Authorization/CapabilityAvailability.php`
  - Add `backend/app/Modules/IAM/Authorization/PageCatalogRepository.php`
  - Add `backend/app/Modules/IAM/Authorization/RegisteredResourceCatalog.php`
  - Modify `backend/app/Modules/IAM/Authorization/PermissionProjection.php`
  - Modify `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php`
  - Modify `backend/app/Modules/IAM/Authorization/PageActionCatalog.php`
  - Modify `backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php`
  - Modify `backend/app/Modules/IAM/Http/Middleware/RequireCapability.php`
  - Modify `backend/app/Modules/IAM/Http/Controllers/MeController.php`
  - Modify `backend/app/Modules/IAM/Http/Controllers/PermissionPreviewController.php`
  - Modify `backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php`
  - Modify `backend/app/Modules/Platform/Contracts/MenuOverrideReader.php`（停止 IAM 依赖）
  - Add `backend/tests/Feature/IAM/V27PermissionProjectionTest.php`
  - Modify `backend/tests/Feature/IAM/MePermissionsTest.php`
  - Modify `backend/tests/Feature/IAM/MePermissionsPageGrantTest.php`
- 模块：运行态权限投影、页面/菜单分离、能力状态默认拒绝。
- 函数/组件：
  - `CapabilityAvailability::isActive(string $code): bool`
  - `PageCatalogRepository::findActive(string $pageCode): ?array`
  - `PageCatalogRepository::publishedPages(): array`
  - `RegisteredResourceCatalog::pages(): array`
  - `RegisteredResourceCatalog::actionsFor(string $pageCode): array`
  - `PermissionProjection::forUser(int $userId, int $authVersion): array`

#### Current Behavior

- `PermissionProjection` 从硬编码 `PermissionResourceCatalog` 读取页面。
- `menu_visible=false` 被记录为 `MENU_HIDDEN` 并从页面列表排除。
- `actions` 按 capability 去重，字段档位取最大；`granted_by_role` 是全部角色集合。
- wildcard 展开不检查数据库 capability 是否停用/退役。
- `/me/permissions` 没有 `catalog_version`、accessible pages/menus 分离、真实来源。
- `MeController` 从硬编码页面目录构建 menus。

#### Change

- `CapabilityAvailability` 从 `capabilities` 读取 `state=ACTIVE`；DEPRECATED/RETIRED/unknown 统一 false。wildcard 只能展开 active code catalog。
- `PageCatalogRepository` 只返回 `state=ACTIVE` 且父链有效的页面；`menu_visible` 不参与可访问集合。
- `RegisteredResourceCatalog` 读取 generated PHP，仅用于发布合同和已有编译页面资源查询，不作为运行时授权状态。
- `PermissionProjection::forUser` 输出并保持以下兼容字段：

```php
[
  'catalog_version' => int,
  'auth_version' => int,
  'roles' => [['code'=>string,'name'=>string,'valid_from'=>string,'valid_to'=>?string]],
  'accessible_pages' => [...],
  'menus' => [['key'=>string,'label'=>string,'icon'=>string,'children'=>[...]]],
  'page_actions' => [pageCode => [action_key...]],
  'grants' => [
    ['capability'=>string,'anchor_type'=>string,'anchor_id'=>?int,'field_profile'=>string,'valid_from'=>string,'valid_to'=>string,'source_role'=>string,'source_binding_key'=>string],
  ],
  'actions' => list<string>,          // 兼容旧客户端，由 grants 去重派生
  'action_codes' => list<string>,     // Step 12 后前端主要使用 page_actions
  'denied' => [...],
]
```

- 页面可访问条件：存在当前 `user_roles` 页面授权 + active page + required read capability 满足。角色 page 必须来自 current auth_version。
- 菜单条件：页面 active + `menu_visible=true` + 父链可见；菜单隐藏页面仍出现在 `accessible_pages`。
- 页面停用/草稿：不进入 accessible/menus，route 和实际资源 API 拒绝。
- 每个 grant 保留具体 anchor_id、field_profile、role code 和 source binding key；不得按 capability 只保留第一条，不得跨 grant 合并最大字段档位。
- `/me/permissions` 返回同一 projection，并保持 `pages`/`actions`/`scope_labels`/`wildcard` 兼容键；`menus` 改为服务端链表而非按中文组推导。
- `CapabilityAuthorizer` 在 `permits/allows/constrain/fields` 入口先检查 active capability；disabled/retired/unknown 直接拒绝。
- `EloquentAuthorityBindingRepository` 的 cache key 加入 catalog_version 和 capability state digest。
- `PermissionResourceCatalog` 保留为 deprecated facade，内部转发 `PageCatalogRepository` + `RegisteredResourceCatalog`，避免旧调用点立即断裂；不得再硬编码第二份页面数组。

#### Reason

这是 V2.7“唯一运行态权限投影”和“隐藏≠停用”的核心；不先修复它，页面/角色/用户 UI 即使能保存也不会得到一致结果。

#### Risk

- 现有后端和前端测试大量依赖 `pages` 含义；需要保留兼容输出但改变其生成来源。
- 菜单树结构与 V2.6 侧栏依赖的 `NavigationItem` shape 必须兼容，Step 14 再切换前端；Step 5 先保证 API shape。
- 删除 `PermissionResourceCatalog` 硬编码会触发大量旧测试；目标是改测试，不是删除行为断言。

#### Verification

先运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27PermissionProjectionTest.php tests/Feature/IAM/MePermissionsTest.php tests/Feature/IAM/MePermissionsPageGrantTest.php
```

预期 RED：`catalog_version` 缺失、隐藏页面仍不可访问、停用能力仍授权、多 anchor grant 丢失。

实现后预期 PASS，并测试：

- 页面菜单隐藏但 `accessible_pages` 含该页面。
- 页面 DISABLED/DRAFT 不进 accessible，深链/API 拒绝。
- capability DISABLED/RETIRED 时 wildcard 也不授权。
- 同一 capability 两个 org anchor 的 projection 保留两条 grant。
- 角色 page 源角色只显示实际授予该页面的角色。
- catalog_version 变化导致授权缓存 miss。
- `/me/capabilities` 与 `/me/permissions` 的当前授权一致。

---

### Step 6

#### Target

- 文件：
  - Add `backend/app/Modules/IAM/Services/AuthorizationMaterializer.php`
  - Add `backend/app/Modules/IAM/Services/AnchorCoverageService.php`
  - Modify `backend/app/Shared/Authorization/AuthorizationSnapshot.php`
  - Modify `backend/app/Modules/IAM/Services/AdminProtectionGuard.php`
  - Modify `backend/app/Modules/IAM/Services/RoleAdminService.php`
  - Modify `backend/app/Modules/IAM/Services/RolePageService.php`
  - Add `backend/tests/Feature/Authorization/V27AuthorizationMaterializerTest.php`
  - Add `backend/tests/Feature/Authorization/V27AdminProtectionTest.php`
  - Modify `backend/tests/Feature/Authorization/AdminProtectionTest.php`
  - Modify `backend/tests/Feature/Authorization/AuthorizationSnapshotReplayTest.php`
- 模块：角色派生授权重建、防提权、最后超管、快照 replay。
- 函数/组件：
  - `AuthorizationMaterializer::rebuildForUser(User $user, string $reason): int`
  - `AuthorizationMaterializer::rebuildForRole(string $roleCode, string $reason): array`
  - `AuthorizationMaterializer::rebuildForUsers(array $userIds, string $reason): int`
  - `AnchorCoverageService::covers(AuthorityBinding $held, AnchorType $targetType, ?int $targetId): bool`
  - `AdminProtectionGuard::assertGrantWithinActorCeiling(...)`
  - `AdminProtectionGuard::assertNotLastSuperAdmin(...)`

#### Current Behavior

- `RoleAdminService::replaceCapabilities` 只 replay 旧 bindings，角色 capability 变化不传给用户。
- `AuthorizationSnapshot` 复制 user_roles/authority_bindings，不复制 `user_role_anchors`。
- `AdminProtectionGuard` 的 `anchorCovers` 只比较类型，不看 anchor_id。
- 最后管理员检查基于粗粒度管理能力和角色 code，不是受保护 SUPER_ADMIN 的实际有效性。

#### Change

- `AuthorizationMaterializer::rebuildForUser`：
  - 锁定 user，读取 current auth_version 的有效 `user_roles`，限定 active user、active role、未过期、有效日期。
  - 删除当前 auth_version `source_type='ROLE'` 的 authority bindings。
  - 对每个 role grant：FIXED 使用 grant anchor_id；BINDING 使用 user_role_anchors 参数；生成一条或多条 authority_binding，保留 `source_binding_key`、`purpose_code='ROLE_'.$roleCode`、field_profile、有效窗口交集。
  - 不修改 manual/CLI/break-glass 来源；只重建 role-derived 行。
  - 返回新增/更新行数；无有效 grant 时返回 0 并清空 role-derived 行。
- `rebuildForRole` 先读取 current auth_version 持有该 role 的用户，按 user_id 排序，逐个 `rebuildForUser`，最后每名用户只 replay 一次；整个 fan-out 单事务。
- `AuthorizationSnapshot::replay` 复制 user_roles 时复制 user_role_anchors；复制 authority_bindings 时保留 source_binding_key；所有复制保持同一 binding_key。
- `AnchorCoverageService`：
  - COMPANY 覆盖全公司。
  - ORG_UNIT 只覆盖同一 unit id。
  - ORG_SUBTREE 覆盖同 id 及其真实后代；必须使用 OrganizationScopeDirectory 的业务日期子节点。
  - MANAGED/SELF/CASE/PAYROLL_RUN 使用现有 Contracts 检查真实成员/关系。
  - 不允许仅凭 anchor 类型相同返回 true。
- `AdminProtectionGuard`：
  - 用 `anchor_id`、`anchor_type`、field_profile 和有效期比较 actor 的 grant。
  - 目标 anchor 必须是实际存在且 actor 可见/覆盖的对象。
  - 授权有效期不得超过 actor 自身 grant 的有效期。
  - 只有 actor 是有效 SUPER_ADMIN 才能编辑/删除/授予 SUPER_ADMIN role。
  - 最后超管检查使用 active user + active role + wildcard/company + current auth_version + 有效日期；锁 user 和 role 行。
- `RoleAdminService` 禁止通过 name/purpose/status/copy 间接修改 PROTECTED role；普通角色可编辑。
- `RolePageService` 只保留单页关系查询/替换的兼容入口；所有写操作委托 Step 9 的 RoleAuthorizationService。

#### Reason

V2.7 的安全闭环要求角色改权立即生效，且同类型不同范围不能越权；当前实现存在实质授权不生效和越权风险，必须在 UI 前修复。

#### Risk

- 重建 role-derived bindings 可能让已有用户失去旧权限；迁移时必须显式 dry-run 和审计，不能静默。
- 多角色 grant 同 capability/anchor 时按 source key 共存，authorizer 需要继续以并集求值。
- 最后超管检查中若 wildcard binding 丢失但 role 仍在，应判定不可用。

#### Verification

先运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Authorization/V27AuthorizationMaterializerTest.php tests/Feature/Authorization/V27AdminProtectionTest.php
```

预期 RED：角色改权后用户 capability 仍为旧值；A ORG_UNIT 可授 B ORG_UNIT；撤销最后超管成功。

实现后预期 PASS，并覆盖：

- 角色新增/删除/字段档位改动后受影响用户 cookie 旧版本不能继续。
- 同角色两个 ORG_UNIT 生成两条 authority bindings。
- BINDING 参数产生多个 anchor 行。
- 删除一个 role source 后另一个 source 的 capability 仍存在。
- A 部门管理员授 B 部门范围返回 403/422。
- 字段档位和有效期不能超过 actor。
- 两个并发请求不能同时移除最后超管。
- 快照复制包含 user_role_anchors。

---

### Step 7

#### Target

- 文件：
  - Add `backend/app/Modules/IAM/Http/Controllers/PageAdminController.php`
  - Add `backend/app/Modules/IAM/Http/Controllers/RegisteredResourceController.php`
  - Add `backend/app/Modules/IAM/Services/PageAdminService.php`
  - Modify `backend/app/Modules/IAM/Http/Controllers/MenuAdminController.php`
  - Modify `backend/app/Modules/IAM/Providers/IamServiceProvider.php`
  - Modify `backend/routes/api.php`
  - Modify `docs/openapi/openapi.yaml`
  - Modify `docs/openapi/iam.yaml`
  - Add `backend/tests/Feature/IAM/V27PageAdminApiTest.php`
  - Modify `backend/tests/Feature/IAM/PageCatalogApiTest.php`
- 模块：页面/目录 CRUD、发布/停用、注册资源、旧菜单桥。
- 接口：
  - `GET /v1/system/pages`
  - `GET /v1/system/pages/{code}`
  - `POST /v1/system/pages`
  - `PATCH /v1/system/pages/{code}`
  - `POST /v1/system/pages/{code}/publish`
  - `POST /v1/system/pages/{code}/disable`
  - `DELETE /v1/system/pages/{code}`
  - `POST /v1/system/pages/sync`
  - `GET /v1/system/registered-resources`
  - `GET /v1/pages/catalog` 兼容别名
  - `GET /v1/system/menus` 兼容只读
  - `POST/PATCH/DELETE /v1/system/menus*` 返回 410 LEGACY_WRITE_RETIRED

#### Current Behavior

- `/v1/pages/catalog` 返回硬编码只读页面。
- `/v1/system/menus` 通过 Platform `menu_overrides` 写入 label/visible/sort_order。
- 没有 `/v1/system/pages` CRUD 或 `/registered-resources`。

#### Change

- `PageAdminService`：
  - `list(array $filters): array` 返回树/分页；白名单排序。
  - `create(array $data, int $actorId): array` 只接受 generated registered resource 中 page_code/route_key/component_key/required_read_code；目录节点需要名称/父级，页面节点需要真实 route/component。
  - `update(string $code, array $data, int $expectedVersion, int $actorId): array` 不允许修改 page_code/route_key/component_key 身份；可改中文名、父级、排序、图标、菜单显示、描述、状态。
  - `publish(string $code, int $expectedVersion, int $actorId): array` 要求真实 route/component/action/read 合同，父链无环，state 从 DRAFT/DISABLED 到 ACTIVE。
  - `disable(string $code, int $expectedVersion, string $reason, int $actorId): array` 先返回/校验影响：关联角色、用户、依赖详情；页面 DISABLED 不撤销 role_pages，但运行时拒绝。
  - `delete(string $code, int $expectedVersion, int $actorId): array` 只允许无引用 DRAFT；已发布页面退役而非物理删除；protected 页面拒绝。
  - `sync(string $reason, bool $dryRun, int $actorId): array` 委托 `SyncCatalogCommand`，只返回 diff。
- 受保护节点至少包括 `login`、`forbidden`、`not-found`、`workspace`、`account`；不得停用 base login/error routes。
- `RegisteredResourceController` 返回 page/route/component/action/api/兼容范围与字段上限，不返回磁盘路径。
- 所有页面写操作使用 `expected_version`、`Idempotency-Key`、CSRF、catalog revision 校验和审计。
- `MenuAdminController` GET 映射 `iam_pages` 的 label/visible/sort_order；所有旧写路由返回 410，除非同一请求明确转为新 `/system/pages` 写接口。
- OpenAPI 增加所有新 paths、schemas、x-capability、x-action-label、`expected_version`、`catalog_version`。

#### Reason

页面管理必须是真实数据库资源管理，旧 menu override 只能保留读兼容，不能继续作为第二份写入真相。

#### Risk

- 新页面默认 DRAFT，页面列表对普通管理员可能看不到草稿；管理态 filter 必须明确。
- `DELETE` 语义容易误删被角色引用页面；必须使用引用检查和状态退役。
- 旧 `/pages/catalog` 客户端需要临时兼容，不能直接 404。

#### Verification

先运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27PageAdminApiTest.php tests/Feature/IAM/PageCatalogApiTest.php
```

预期 RED：404 `/v1/system/pages`，旧菜单写入仍成功。

实现后预期 PASS，覆盖：

- 创建目录/页面、发布、改中文名/排序、父级循环拒绝。
- 未知 component/route/page_code 不得创建为可发布页面。
- 草稿不能授权，ACTIVE 页面才进入 `/system/registered-resources` 可发布集合。
- menu_visible=false 仍是 ACTIVE，深链可用；DISABLED 深链拒绝。
- protected page 停用/删除拒绝。
- 旧 menu write 返回 410，DB `menu_overrides` 不变。
- OpenAPI 与 route capability 一致。

---

### Step 8

#### Target

- 文件：
  - Add `backend/app/Modules/IAM/Http/Controllers/PermissionAdminController.php`
  - Add `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php`
  - Add `backend/app/Modules/IAM/Services/PermissionAdminService.php`
  - Add `backend/app/Modules/IAM/Services/PagePermissionService.php`
  - Modify `backend/app/Modules/IAM/Http/Controllers/AuthorizationAdminController.php`
  - Modify `backend/routes/api.php`
  - Modify `docs/openapi/openapi.yaml`
  - Modify `docs/openapi/iam.yaml`
  - Add `backend/tests/Feature/IAM/V27PermissionAdminApiTest.php`
  - Add `backend/tests/Feature/IAM/V27PagePermissionApiTest.php`
- 模块：权限目录元数据、启停/退役、页面动作关系、影响预览。
- 接口：
  - `GET /v1/system/permissions`
  - `GET /v1/system/permissions/{code}`
  - `POST /v1/system/permissions`
  - `PATCH /v1/system/permissions/{code}`
  - `POST /v1/system/permissions/{code}/retire`
  - `POST /v1/system/permissions/{code}/activate`
  - `DELETE /v1/system/permissions/{code}`
  - `GET /v1/system/pages/{code}/permissions`
  - `PUT /v1/system/pages/{code}/permissions`
  - `POST /v1/system/authorization/preview-change`

#### Current Behavior

- `/v1/capabilities` 只读；权限没有独立管理页和反向关系。
- 页面动作在代码 manifest 和角色授权中读取，没有 DB 关系写接口。
- 新动作关联不能持久化，也无法预览受影响角色/用户。

#### Change

- `PermissionAdminService`：
  - list/detail 返回 code、中文名、模块、动作类型、关联页面（最多 2 个+N）、状态、风险、授权角色数、真实 API/实现状态。
  - create 只接受 `CapabilityCatalog` 和 registered resources 中的 code；已存在 code 返回 409；未实现合同只能 DRAFT，不能授权。
  - update 只允许 name_zh、module_code、description_zh；不允许改 code/resource/actions/anchor_types/field_profile_max/risk/registry_ref。
  - retire 先计算角色、页面、用户影响；有引用时标记 RETIRED，不物理删除；立即阻止真实 API。`protected=true` 的恢复治理能力不可停用/退役。
  - activate 重新校验 registered implementation；恢复后不自动恢复已撤销 role grant。
  - delete 只允许无引用 DRAFT。
- 角色页面树只展示可授权的业务页面；`login/forbidden/not-found` 等 public/terminal route 和系统基础入口不进入业务授权树。
- `PagePermissionService`：
  - show 返回页面摘要、已有 read/action 关系、可添加的注册 action、影响角色/用户、共享页面数量。
  - replace 请求固定：

```json
{
  "expected_version": 5,
  "catalog_version": 12,
  "read_capability": "iam.page.read",
  "actions": [
    {"action_key": "system.pages.create", "capability_code": "iam.page.create", "sort_order": 10, "state": "ACTIVE"}
  ],
  "reason": "明确页面动作合同",
  "confirm_remove_orphans": false
}
```

  - 只接受 registered page action_key 和允许的 capability_code；不接受任意 API/方法。
  - 新增关系不授予任何角色。
  - 解除关系时保留其他页面/服务仍在使用的 capability grant；若无合法用途，在未确认时返回 422 和影响清单，确认后在同一事务清理失去用途的 role_capability 并重建受影响用户。
  - 一次发布 page version、catalog revision 和审计。
- `AuthorizationPreviewController` 对 page/permission/role/user 变更返回 diff、受影响角色数、用户数、阻断项，不写业务表。
- `/v1/capabilities` 保留兼容 GET，内部返回同一 published capability catalog。
- OpenAPI 同步所有请求/响应 schema 和 `x-capability`。

#### Reason

页面和权限必须双向维护同一关系；权限目录需要独立管理，但可执行语义不能由后台自由创建。

#### Risk

- 清理失去用途的 role capability 会影响角色授权；必须影响预览 + 明确确认 + 同事务回滚。
- RETIRED 权限被 route 继续引用时需要同步标记 route/action 不合法，否则出现幽灵入口。
- `/system/permissions` 页面尚未在 Step 12 落地之前，不允许把它当作可授权页面。

#### Verification

先运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27PermissionAdminApiTest.php tests/Feature/IAM/V27PagePermissionApiTest.php
```

预期 RED：新 endpoints 404，页面-动作关系不可持久化。

实现后预期 PASS，覆盖：

- 权限中文名/模块/风险/关联页面/角色反查。
- 代码拥有的 API/范围/字段上限不可修改。
- DRAFT capability 不出现在角色授权选项。
- DISABLED/RETIRED 权限直调真实 API 被拒绝；activate 不恢复旧角色 grant。
- 页面关系双向一致；新增关系不授予角色。
- 共享 capability 从一个页面解除后其他页面仍可用。
- 无合法用途 grant 需 confirm，未确认时 422 且 DB 不变。
- 并发 version/catalog conflict 返回 409。

---

### Step 9

#### Target

- 文件：
  - Add `backend/app/Modules/IAM/Services/RoleAuthorizationService.php`
  - Modify `backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php`
  - Modify `backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php`
  - Modify `backend/app/Modules/IAM/Http/Controllers/RolePageController.php`
  - Modify `backend/app/Modules/IAM/Http/Controllers/AuthorizationAdminController.php`
  - Modify `backend/app/Modules/IAM/Services/RoleAdminService.php`
  - Modify `backend/app/Modules/IAM/Services/RolePageService.php`
  - Modify `backend/routes/api.php`
  - Modify `docs/openapi/openapi.yaml`
  - Modify `docs/openapi/iam.yaml`
  - Add `backend/tests/Feature/IAM/V27RoleAdminApiTest.php`
  - Modify `backend/tests/Feature/IAM/RoleAdminTest.php`
  - Modify `backend/tests/Feature/IAM/RoleAuthorizationApiTest.php`
  - Modify `backend/tests/Feature/IAM/RoleAuthorizationConcurrencyTest.php`
- 模块：角色生命周期、角色授权事务、旧拆分接口收口。
- 接口：
  - `GET /v1/roles`
  - `GET /v1/roles/{code}`
  - `POST /v1/roles`
  - `PATCH /v1/roles/{code}`
  - `POST /v1/roles/{code}/copy`
  - `POST /v1/roles/{code}/disable`
  - `POST /v1/roles/{code}/activate`
  - `DELETE /v1/roles/{code}`
  - `GET /v1/roles/{code}/authorization`
  - `PUT /v1/roles/{code}/authorization`

#### Current Behavior

- `POST /roles` 要求 `capabilities` 至少 1 项，前端还要求复制来源角色。
- 普通 template 不可编辑/删除；只有 SUPER_ADMIN 保护规则不成立。
- `PUT /roles/{id}/authorization` 使用 `iam.role.manage`，expected_version 可选，无 catalog_version。
- `/roles/{id}/pages` 和 `/roles/{id}/capabilities` 是独立写路径。

#### Change

- 角色 create request 固定为：

```json
{
  "code": "ATTENDANCE_SPECIALIST",
  "name": "考勤专员",
  "purpose": "负责授权部门的考勤维护和异常处理",
  "kind": "NORMAL",
  "status": "ACTIVE",
  "expires_at": null,
  "reason": "新增职责角色"
}
```

  `TEMPORARY` 才要求 `expires_at`；常设角色可为 null。
- update 修改 name/purpose/kind/status/expires_at；code 不可变；SUPER_ADMIN 只允许有效超管操作。
- copy 复制 role_pages、role_capabilities、anchor_mode/key 和页面依赖；不复制 user_roles、审计、成员；新角色默认 `status=DRAFT`，不自动绑定用户。
- disable 需要影响预览；active user role bindings 标 REVOKED，role-derived bindings 清除，受影响用户 replay/session revocation。
- delete 仅允许无 active/未来绑定且无 Workflow/Lifecycle/Engagement 角色引用的普通角色；否则 409 带引用。SUPER_ADMIN 永远拒绝。
- `PUT /roles/{code}/authorization` request：

```json
{
  "expected_version": 7,
  "catalog_version": 12,
  "pages": ["hr-employees", "employee-detail"],
  "grants": [
    {
      "capability": "people.employee.read",
      "anchor_type": "ORG_UNIT",
      "anchor_mode": "FIXED",
      "anchor_id": 21,
      "anchor_key": "21",
      "field_profile": "P1_INTERNAL"
    },
    {
      "capability": "people.employee.update",
      "anchor_type": "ORG_SUBTREE",
      "anchor_mode": "BINDING",
      "anchor_id": null,
      "anchor_key": "department",
      "field_profile": "P1_INTERNAL"
    }
  ],
  "reason": "调整人事专员部门范围"
}
```

  - role lock + catalog revision lock。
  - 必须有 `Idempotency-Key`、CSRF、expected_version、catalog_version。
  - 每个 PAGE 页面 required read 必须在 grants 中。
  - 每个 action grant 必须属于至少一个 granted page，或为注册 service action。
  - 每个 anchor 必须允许、存在、被 actor 覆盖，字段/有效期不超过 actor。
  - 同一 role/capability/anchor_mode/anchor_key 重复拒绝。
  - 一次写 role_pages/role_capabilities，更新 role.version，重建 role-derived bindings，受影响用户 replay 一次，撤销会话并审计。
  - 任何一步失败全部回滚。
- `/roles/{id}/pages`、`/roles/{id}/capabilities` 写接口改为 410 LEGACY_WRITE_RETIRED；GET 兼容返回统一授权结果。
- `AuthorizationAdminController::roles()` 改为使用新 role list service，不再自己拼接旧 template 行为。

#### Reason

V2.7 要求角色是普通业务数据、空角色可创建、仅超管保护，并且页面/动作/范围/字段必须原子保存。

#### Risk

- 将 system/other preset 改为可编辑会改变旧测试和权限维护行为。
- `role_capabilities` 多 anchor + BINDING 会显著增加授权组合，需确保 UI/API 都能显示。
- 角色 disable/delete 会影响 Workflow/notice 引用，必须检查引用而不是级联删除。

#### Verification

先运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27RoleAdminApiTest.php tests/Feature/IAM/RoleAuthorizationConcurrencyTest.php tests/Feature/IAM/RoleAuthorizationApiTest.php
```

预期 RED：空角色创建失败、普通模板不可编辑、expected_version/catalog_version 可缺失、拆分接口仍可写。

实现后预期 PASS，覆盖：

- 空角色 success 且无页面/能力/成员。
- SUPER_ADMIN 只能由有效超管修改/授予；普通预设可编辑。
- copy 不复制成员，新角色 DRAFT。
- 非法 page-action 组合 422；缺少页面 read 422。
- 同 role 同 capability 两个 ORG_UNIT 保存成功；重复相同 grant 422。
- 两个管理员并发保存一次 200、一次 409。
- 第二项非法时页面、grants、version、audit 均回滚。
- 旧拆分写接口返回 410 且无 DB 写入。

---

### Step 10

#### Target

- 文件：
  - Add `backend/app/Modules/IAM/Services/UserRoleBindingService.php`
  - Modify `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php`
  - Modify `backend/app/Modules/IAM/Http/Controllers/PermissionPreviewController.php`
  - Modify `backend/app/Modules/IAM/Console/Commands/BindRoleCommand.php`
  - Modify `backend/app/Modules/IAM/Console/Commands/SeedDemoCommand.php`
  - Modify `backend/routes/api.php`
  - Modify `docs/openapi/openapi.yaml`
  - Modify `docs/openapi/iam.yaml`
  - Add `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`
  - Modify `backend/tests/Feature/IAM/UserRoleAssignmentApiTest.php`
  - Modify `backend/tests/Feature/Authorization/RoleAssignmentTest.php`
- 模块：用户账号、角色绑定实例、角色成员反向维护。
- 接口：
  - `GET /v1/users`
  - `POST /v1/users`
  - `PATCH /v1/users/{id}`
  - `POST /v1/users/{id}/disable`
  - `POST /v1/users/{id}/enable`
  - `POST /v1/users/{id}/reset-password`
  - `POST /v1/users/{id}/revoke-sessions`
  - `GET /v1/users/{id}/role-bindings`
  - `PUT /v1/users/{id}/role-bindings`
  - `GET /v1/users/{id}/permissions-preview`
  - `GET /v1/roles/{code}/members`
  - `POST /v1/roles/{code}/member-changes`

#### Current Behavior

- 用户创建能接收 `is_privileged`，display_name 不持久化。
- 无独立 disable/enable/reset-password/revoke-sessions 端点；`PATCH /users/{id}` 兼任状态变更。
- 角色分配逐个 POST/DELETE，binding_anchors 按 anchor 类型覆盖。
- 没有 role-bindings、role members 或 per-binding range。
- `UserRoleAssignmentApiTest` 只断言简化合并行为。

#### Change

- users schema use `display_name` 持久化，员工绑定通过 `employment_user_links` 暴露为 current binding；不新增 `users.employment_id` 重复列。
- 创建用户：
  - username/password/display_name/email/status/optional employment_id。
  - 不创建员工，不自动授予任何角色。
  - 不信任客户端 `is_privileged`；服务端根据实际权限/策略计算提示位，普通账号默认 false。
- 用户 status/disable/enable：只用 server status；disable 撤销全部会话、bump auth_version、最后超管保护。
- reset-password：要求新密码 12+、reason、当前 actor 权限；服务端 hash，撤销会话，不返回密码。
- revoke-sessions：独立 API，撤销会话但不改变权限快照。
- `GET /users/{id}/role-bindings` 返回 current + history：`binding_id`（binding_key）、role、state、parameters、valid_from/valid_to、granted_by、reason、source。
- `PUT /users/{id}/role-bindings`：

```json
{
  "expected_version": 3,
  "catalog_version": 12,
  "bindings": [
    {
      "binding_id": "01J...",
      "role_code": "HR_SPECIALIST",
      "parameters": [
        {"key": "department", "anchor_type": "ORG_SUBTREE", "anchor_id": 21}
      ],
      "valid_from": "2026-12-01T00:00:00+08:00",
      "valid_to": null
    },
    {
      "role_code": "ATTENDANCE_SPECIALIST",
      "parameters": [
        {"key": "department", "anchor_type": "ORG_SUBTREE", "anchor_id": 35}
      ],
      "valid_from": "2026-12-01T00:00:00+08:00",
      "valid_to": null
    }
  ],
  "reason": "人事和考勤分别负责两个部门"
}
```

  - user row lock + catalog lock。
  - 全量候选集合：未列出 current active binding 标记 REVOKED，不物理删除历史。
  - binding_id 稳定复用；新增生成 ULID。
  - 逐 binding 校验 role ACTIVE、未过期、起止、参数、anchor 存在、actor 覆盖、同 role/anchor/日期不重叠。
  - role 侧与 user 侧使用同一 service。
  - 全部校验后一次事务写 user_roles/user_role_anchors，rebuild authority bindings，一次 replay，revoke sessions，audit。
- 角色成员 `GET` 查 current binding，并复用 user role service；`POST member-changes` 接受批量 upsert/revoke，最多 50 个用户，全成或全败；超过限制要求分批明确结果。
- `GET /users/{id}/permissions-preview` 支持可选 `resource_type`/`resource_id`：返回该用户对具体对象的能力、范围、字段档位、真实来源和拒绝原因；不提供冒充登录或修改用户。
- 用户权限预览与 `/me/permissions` 调用同一 `PermissionProjection`；页面、动作、数据范围、字段来源不得由前端重新拼接。
- `BindRoleCommand` 改为仅 bootstrap 路径并调用 `UserRoleBindingService`；不能用旧直接 SQL/增量绑定绕过。
- `SeedDemoCommand` 改为创建普通预设/显式 SUPER_ADMIN，不使用 SYSTEM_ADMIN wildcard；demo 只在非 production 执行。
- 旧 `POST /users/{id}/roles`、`DELETE /users/{id}/roles/{roleCode}`、直接 `/users/{id}/bindings` 写接口返回 410，GET 可保留只读兼容。
- OpenAPI 同步新 endpoints 和 errors（LAST_SUPER_ADMIN、ROLE_INACTIVE、BINDING_OVERLAP、STALE_CATALOG 等）。

#### Reason

一用户多角色、多范围必须逐绑定保存；全量事务和稳定 binding_id 是防止覆盖、半提交和误撤销的唯一可行路径。

#### Risk

- 历史快照和 stable binding_key 的复制逻辑复杂；必须在 Step 6 的 replay 基础上实现，不要在 controller 内重写。
- 角色成员和用户绑定要使用相同校验/审计；任何一条旧写路径保留都会绕过事务。
- 用户 display_name 与 Person 名称冲突时，需规定优先顺序：显式用户 display_name > 关联员工姓名 > username。

#### Verification

先运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27UserRoleBindingApiTest.php tests/Feature/IAM/UserRoleAssignmentApiTest.php tests/Feature/Authorization/RoleAssignmentTest.php
```

预期 RED：`/role-bindings` 404，逐 POST/DELETE 仍可半提交，第二个角色参数覆盖第一个角色。

实现后预期 PASS，覆盖：

- 无员工账号可创建、无默认角色、可登录。
- display_name 持久化。
- 两个角色不同 department 参数分别保存；GET 显示两个 binding_id。
- 第二项非法时第一项和 user row_version 不写。
- 撤销一个人事角色后考勤来源仍有效。
- 角色侧/用户侧产生相同 DB 结果和审计。
- 过期/停用角色拒绝绑定。
- 最后超管不能 disable/reset protected role/holder。
- 用户权限预览对具体 `resource_type/resource_id` 返回与运行时 authorizer 一致的能力、范围、字段和拒绝原因。
- 旧单角色写接口 410，无 DB 变化。

---

### Step 11

#### Target

- 文件：
  - Modify `frontend/src/components/DataTable.vue`
  - Modify `frontend/src/shared/ui/FormDrawer.vue`
  - Modify `frontend/src/components/Can.vue`
  - Modify `frontend/src/components/ActionGate.vue`
  - Modify `frontend/src/api/contracts.ts`
  - Modify `frontend/src/api/http.ts`
  - Modify `frontend/src/stores/session.ts`
  - Add `frontend/src/shared/ui/pickers/CasePicker.vue`
  - Add `frontend/src/shared/ui/pickers/PayrollRunPicker.vue`
  - Modify `frontend/src/shared/ui/pickers/lookups.ts`
  - Add `frontend/tests/unit/v27IamPrimitives.spec.ts`
  - Modify `frontend/tests/unit/sessionPageGuard.spec.ts`
- 模块：共享前端原语和类型边界。
- 函数/组件：
  - `DataTableColumn.width/minWidth: number | string`；新增页面统一传 number 并由组件规范化为 px，既有页面字符串列宽保持兼容。
  - `DataTable` 新增受控 `layout?: 'auto' | 'fixed'`（默认 `auto`）；四个 IAM 页面显式传 `fixed`，并使用 `min-width:0` 容器。
  - `FormDrawer` size `'sm'|'md'|'lg'|'xl'`，`xl=1100px`。
  - `session.canAction(pageCode, actionKey, allowedActions?)`
  - `session.permissionSnapshot` 保存 catalogVersion/authVersion/accessiblePages/menus/pageActions。

#### Current Behavior

- `DataTable` 固定 `table-layout="auto"`，列宽是字符串，页面名可被压成单字。
- `FormDrawer` 最大 800px，角色授权树空间不足。
- `Can/ActionGate` 只接受 capability，没有 action key 语义。
- API contract 只有 pages/actions/menus unknown，没有 catalog_version/accessible_pages/page_actions/grants。
- 没有 CasePicker/PayrollRunPicker，角色和用户仍手工输入 ID。

#### Change

- `DataTableColumn` 支持数值并规范化为 px；所有 IAM 页面列宽使用数字。四个 IAM 页面显式启用 `layout="fixed"`，scroller `min-width:0; overflow-x:auto`，操作列 `fixed="right"`。
- `RoleActionMatrix`、`RoleFieldPolicyEditor` 同步改成 `layout="fixed"` + 数值宽度。
- `FormDrawer` 增加 `xl` 1100px；正文滚动、footer 固定。
- `session` 新增：
  - `catalogVersion: number|null`
  - `accessiblePages: PermissionPage[]`
  - `serverMenus: MenuNode[]`
  - `pageActions: Record<string, string[]>`
  - `canPage(pageCodeOrPath)`
  - `canAction(pageCode, actionKey, allowedActions?)`
- `Can.vue` 保持 capability 兼容，新增可选 `page-code/action-key/allowed-actions` props；只有 actionKey 存在时优先 action-level。
- `ActionGate` 支持 `pageCode`、`actionKey`、`allowedActions`，没有 page action 时不渲染。
- `auth.permissions()` 类型改为新 projection；保留旧 `pages/actions` 兼容字段解析。
- `CasePicker` 使用 `/v1/cases`，选中返回 case id；`PayrollRunPicker` 使用 `/v1/payroll/runs`，只显示 actor 可见结果；加载失败显示 forbidden/error，不回退到手工 ID。
- 更新 `lookups.ts` 增加 case/payroll 查询和严格响应解析。

#### Reason

后续四个页面必须共享同一固定表格、宽抽屉、对象选择器和 action-level 前端判断，避免每个页面重复修补布局或重新引入手工 ID。

#### Risk

- DataTable 全局 fixed 布局可能影响未触碰页面；本计划只改 IAM 页面列宽，其他页面保留兼容字符串/自动布局直到另行批准，避免范围扩张。
- ActionGate 同时支持 capability/actionKey 时容易双判；必须规定 actionKey 存在时不再单独判断 capability。
- Pickers 使用现有 API，必须确认列表返回 shape；不能增加第二套后端查询。

#### Verification

先运行：

```bash
pnpm --dir frontend exec vitest run tests/unit/v27IamPrimitives.spec.ts tests/unit/sessionPageGuard.spec.ts
```

预期 RED：新 session 字段不存在，DataTable 仍 auto，Case/Payroll picker 不存在。

实现后预期 PASS，并覆盖：

- 数字列宽渲染 px。
- DataTable 在 1024px 下容器内部横滚，不产生页面横向溢出。
- FormDrawer xl 宽 1100，正文滚动、footer 固定。
- actionKey 未授权时 ActionGate 不渲染，即使 capability 存在。
- allowedActions 含 actionKey 时渲染。
- Case/Payroll picker forbidden/empty/error 三态。

```bash
pnpm typecheck
pnpm lint
```

预期：PASS。

---

### Step 12

#### Target

- 文件：
  - Add `frontend/src/modules/platform/pages/SystemPermissionsPage.vue`
  - Add `frontend/src/modules/platform/components/PageEditDrawer.vue`
  - Add `frontend/src/modules/platform/components/PagePermissionDrawer.vue`
  - Add `frontend/src/modules/platform/components/PermissionEditDialog.vue`
  - Modify `frontend/src/modules/platform/pages/SystemPagesPage.vue`
  - Modify `frontend/src/modules/platform/pages/index.ts`
  - Modify `frontend/src/router/registry.ts`
  - Modify `frontend/src/router/pageComponents.ts`
  - Modify `frontend/tests/unit/systemPagesPage.spec.ts`
  - Add `frontend/tests/unit/systemPermissionsPage.spec.ts`
  - Modify `frontend/tests/unit/routeRegistry.spec.ts`
  - Modify `frontend/tests/unit/pageModel.spec.ts`
  - Modify `frontend/tests/unit/shellMenu.spec.ts`
  - Modify `frontend/tests/unit/navigation.spec.ts`
- 模块：页面管理 UI、权限管理 UI、第 38 页注册。
- 函数/组件：
  - `SystemPagesPage.vue` 使用 DB pages CRUD、资源选择、发布/停用、同步 diff。
  - `SystemPermissionsPage.vue` 使用 permission list/detail/edit/relations。
  - `PagePermissionDrawer` 同时服务页面页和权限页。
  - `PAGE_REGISTRY` 新增 `system-permissions`。
  - `PAGE_COMPONENTS['system/system-permissions']`。

#### Current Behavior

- SystemPages 是只读页面目录 + 内联 menu override。
- 没有 system-permissions page。
- 前后端页面数固定 37；导航/registry 测试硬编码。
- 页面和权限关系没有 UI。

#### Change

- `SystemPagesPage.vue`：
  - `PageShell + SearchPanel + DataTable`。
  - 筛选：页面名称、模块/权限编码、类型、状态、是否菜单显示、所属目录；分页和服务端排序白名单。
  - 顶部按钮：刷新、新增目录、新增页面、同步资源（按 `iam.page.sync` 显示）。
  - 列：页面名称 min 180、类型 100、所属目录 160、状态 90、菜单显示 100、排序 80、权限数量 100、更新时间 160、操作固定 200。
  - 行操作：查看/编辑、配置权限、发布/停用、删除草稿、技术详情折叠。
  - 所有编辑在 PageEditDrawer；新增目录只需名称/父级/排序/图标；新增页面从 `/system/registered-resources` 选择 route，自动显示 path/component/read。
  - 不再在列表内放整段编辑表单；不再直接写 `/system/menus`。
- `PagePermissionDrawer.vue`：
  - 页面摘要、`该页面已关联权限/可添加权限` 两栏/树、搜索、分组、依赖提示、共享页面数、受影响角色/用户预览。
  - 保存 payload 与 Step 8 完全一致；冲突 409 重新加载。
- `SystemPermissionsPage.vue`：
  - 独立页面，SearchPanel 支持中文名/编码、模块、动作类型、状态、风险。
  - DataTable 列：名称 180、模块 130、动作类型 100、关联页面 220（最多 2 tag）、状态 90、风险 90、角色数 100、操作固定 180。
  - 行操作详情、编辑、关联页面、查看角色、停用/恢复、删除草稿；能力编码只放次级/技术详情。
  - 编辑对话框只允许中文元数据；真实 capability/API/范围/字段上限只读。
- 注册 `system-permissions`：path `/system/permissions`，component `system/system-permissions`，required read `iam.permission.read`；动作按钮为 `system.permissions.create/update/retire/activate/bind-page`。
- 更新所有固定 37 为 38，其中 platform layer 从 10 变 11。
- `system-pages` 的页面入口能力改为 `iam.page.read`，actions 改为 `system.pages.create/update/publish/disable/delete/sync/configure-permissions`。
- 更新 page action generated artifacts；`system-permissions` 加入 `PAGE_COMPONENTS`。

#### Reason

V2.7 保留页面与权限的独立运行时身份。两个深链共用工作区，侧栏入口按授权投影择一。页面维护使用现有版本化 API 和已发布目录。 [工作台实施计划 Step 4](2026-12-04-v27-system-management-workbench-implementation-plan.md#step-4)

#### Risk

- 新页面改变所有 37 数量断言；必须统一改为从 registry/capability 数据推导，不再硬编码固定数字。
- 页面管理新增/发布会改变运行时导航；UI 层不得直接假设 saved 后菜单立即刷新，需要重新读取 session projection。
- 权限列表中“关联页面”关系必须和页面抽屉调用同一 API，不能出现两套保存逻辑。

#### Verification

先运行：

```bash
pnpm --dir frontend exec vitest run tests/unit/systemPagesPage.spec.ts tests/unit/systemPermissionsPage.spec.ts tests/unit/routeRegistry.spec.ts tests/unit/pageModel.spec.ts
```

预期 RED：`system-permissions` 未注册，SystemPages 仍只读，固定 37 断言失败。

实现后预期 PASS，覆盖：

- 页面列表加载、筛选、空/错/forbidden states。
- 新增目录/页面、选择真实 registered resource、发布、停用、删除草稿。
- 页面权限抽屉保存、共享能力影响和 409 重载。
- 权限列表/详情/中文元数据编辑/停用恢复。
- 能力编码不出现在主列优先文案。
- registry 共 38 页，所有路径/名称/组件唯一。
- 新页面 `/system/permissions` 有 component loader 和 actions。

```bash
pnpm actions:check
pnpm page-model:check
pnpm typecheck
pnpm lint
```

预期：PASS。

---

### Step 13

#### Target

- 文件：
  - Add `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`
  - Add `frontend/src/modules/platform/components/RoleMembersDrawer.vue`
  - Modify `frontend/src/modules/platform/pages/SystemRolesPage.vue`
  - Modify `frontend/src/modules/platform/components/RolePageTree.vue`
  - Modify `frontend/src/modules/platform/components/RoleActionMatrix.vue`
  - Modify `frontend/src/modules/platform/components/RoleScopeEditor.vue`
  - Modify `frontend/src/modules/platform/components/RoleFieldPolicyEditor.vue`
  - Modify `frontend/tests/unit/systemRolesPage.spec.ts`
  - Add `frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts`
- 模块：角色列表、角色 CRUD、授权抽屉、成员抽屉。
- 函数/组件：
  - `SystemRolesPage.vue` 使用 SearchPanel/DataTable、角色 Dialog、授权/成员 Drawer。
  - `RoleAuthorizationDrawer` props: `roleCode`, `roleVersion`, `catalogVersion`, `open`; emits saved/conflict.
  - `RoleMembersDrawer` 使用角色成员查询和 member-changes。

#### Current Behavior

- 左侧角色按钮列表 + 右侧四 Tab；授权树/动作矩阵嵌在列表右侧。
- 内置角色只读；新增必须选来源角色；无成员抽屉；授权用静态 PAGE_REGISTRY。
- 表格不是标准 DataTable，操作低密度/布局拥挤。

#### Change

- `SystemRolesPage.vue` 主列表：
  - 搜索角色名称/编号、状态、类型。
  - 列：角色名称 160、编号/用途、状态、类型、用户数、页面数、权限数、更新时间、操作固定 220。
  - 行操作：查看、编辑、授权、分配用户、复制、停用/恢复、删除（more 收纳）。
  - 顶部新增角色 Dialog：名称、稳定编号、用途、是否临时、有效期（仅临时）、状态；不要求任何业务权限。
  - 删除/停用前显示引用和影响；SUPER_ADMIN 不显示编辑/删除/停用按钮。
- `RoleAuthorizationDrawer`：
  - FormDrawer `xl`，固定头部/底部。
  - 顶部角色摘要 + catalog/version。
  - `RolePageTree` 使用可搜索的目录 → 页面 → 动作树。选中页面准备页面和必需查看能力，选中动作一并准备所属页面及查看能力，目录按后代派生勾选状态。高风险动作需显式确认。
  - 在对应节点内编辑范围与字段。组织使用 DepartmentPicker，CASE/PAYROLL_RUN 使用业务对象选择器，允许同能力多 anchor 行。 [工作台实施计划 Step 3](2026-12-04-v27-system-management-workbench-implementation-plan.md#step-3)
  - 共享 capability 标注共享页面；取消页面展示依赖和受影响 actions；保存前 diff、受影响用户数、冲突 409。
  - 保存 payload 使用 Step 9 接口字段；脏表单每次关闭请求只确认一次；继续编辑或失败时保留输入。
- `RoleMembersDrawer`：
  - 只展示用户账号，不展示员工档案列表。
  - 用户摘要、角色筛选、当前绑定表（用户名、范围、有效期、状态、授予人）。
  - 添加/撤销/更新走 `/roles/{code}/member-changes`；批量上限 50；失败全回滚并显示中文原因。
- `RolePageTree` 改为标准 `el-tree`/`el-table` 授权选择，不使用自绘按钮模拟节点；父目录半选状态明确。
- `RoleActionMatrix`、`RoleScopeEditor`、`RoleFieldPolicyEditor` 使用数值列宽、固定布局、标准 row key；同名 capability 多 anchor 不作为单 map 覆盖。

#### Reason

V2.7 要求角色主页面和授权职责分离，空角色可建，普通角色可维护，范围/字段和动作在一处原子保存。

#### Risk

- 现有 `SystemRolesPage.vue` 较大（约 1075 行）；拆出授权抽屉会改变测试选择器，但不应改变业务断言。
- RoleActionMatrix 当前按 capability 去重；多 anchor 需要允许同一 capability 多行，UI 必须避免 `Map<capability, grant>`。
- 角色页面分配依赖详情页面；需在页面树中明确 DETAIL 依赖，不能自动授写。

#### Verification

先运行：

```bash
pnpm --dir frontend exec vitest run tests/unit/systemRolesPage.spec.ts tests/unit/v27RoleAuthorizationDrawer.spec.ts
```

预期 RED：角色新增仍要求来源 capability，授权树仍嵌在主列表，成员入口不存在。

实现后预期 PASS，覆盖：

- 空角色对话框可提交，无 source role。
- 普通 SYSTEM_ADMIN 可编辑；SUPER_ADMIN 无编辑/删除/停用。
- 角色复制不复制成员。
- 授权抽屉打开/关闭焦点恢复、脏表单确认、409 保留输入。
- 页面勾选不自动授予写；未勾 read 阻止保存。
- 同一 capability 两个 ORG_UNIT anchor 显示/保存。
- 成员抽屉添加/撤销/更新有效期，失败全回滚提示。
- 1024/1280/1440/1920 宽度表格无单字折行。

```bash
pnpm typecheck
pnpm lint
```

预期：PASS。

---

### Step 14

#### Target

- 文件：
  - Modify `frontend/src/modules/platform/pages/SystemUsersPage.vue`
  - Modify `frontend/src/modules/platform/components/UserRoleDrawer.vue`
  - Modify `frontend/src/modules/platform/components/UserCreateDialog.vue`
  - Modify `frontend/src/modules/platform/components/UserPermissionPreview.vue`
  - Modify `frontend/src/router/index.ts`
  - Modify `frontend/src/router/navigation.ts`
  - Modify `frontend/src/stores/session.ts`
  - Modify `frontend/src/api/http.ts`
  - Modify `frontend/tests/unit/systemUsersPage.spec.ts`
  - Modify `frontend/tests/unit/navigation.spec.ts`
  - Add `frontend/tests/unit/v27UserRoleBindings.spec.ts`
  - Add `frontend/tests/unit/v27ActionGate.spec.ts`
- 模块：用户列表/创建/账号操作、绑定实例、服务端导航、route guard、action buttons。
- 函数/组件：
  - `SystemUsersPage` 调用 `/users/{id}/role-bindings`。
  - `UserRoleDrawer` binding model `{binding_id, role_code, parameters, valid_from, valid_to}`。
  - `navigation.ts` `navigationFromServer(menus)`。
  - `router/index.ts` `pageAccessGuard` 使用 `session.canPage` 和 accessible pages。

#### Current Behavior

- 用户角色抽屉只显示角色 code；逐 POST/DELETE；手工 anchor 输入；无有效期。
- SystemUsers 状态操作复用 PATCH status，无法独立撤销会话/重置密码。
- session.navigation 由 `PAGE_REGISTRY` + capability 推导，非服务端菜单。
- router 同时检查 page 和静态 capability；隐藏菜单不能深链。
- `firstAllowedPath`/`visibleNavigation` 依赖静态中文字段分组。

#### Change

- SystemUsersPage：
  - 保留 SearchPanel/DataTable 结构；筛选用户名/显示名称、状态、角色、部门（仅关联员工者）；列：账号 150、显示名称 160、关联员工 180、角色摘要 220、状态 100、最近登录 160、操作固定 260。
  - 新增/编辑用户 Dialog 使用 display_name、email、optional employment；新增不创建员工、不自动角色。
  - 行操作：编辑、停用/启用、重置密码、撤销会话、分配角色、权限预览。
  - 密码重置不回显，确认原因；错误中文映射。
- UserRoleDrawer：
  - 顶部用户摘要；已绑定角色按 binding 实例显示，不是按 role code 去重。
  - 可添加角色实例；每个实例独立参数、valid_from/to、reason；同角色不同部门允许，完全重复/重叠阻止。
  - 组织使用 DepartmentPicker；CASE 使用 CasePicker；PAYROLL_RUN 使用 PayrollRunPicker；不再手工 ID。
  - 保存一次 `PUT /users/{id}/role-bindings`；失败保持输入；成功后刷新当前用户和 session。
- UserPermissionPreview：
  - 显示 roles with validity、pages、actions with source role/anchor/field、denied reasons；支持按业务模块检索；读取同一 projection。
  - 可输入/选择一个具体业务对象查看该对象上的范围与字段解释；结果必须来自服务端 preview，不提供冒充登录或修改用户。
  - 不改变用户，不模拟登录。
- session/router/navigation：
  - `loadPermissions()` 保存 `accessiblePages/menus/pageActions/catalogVersion`。
  - `navigation` 从服务端 menus 构建；只有静态 `pageComponents` 用于解析组件，不再用 `GROUP_BY_MENU`/capability 推导权限。
  - router guard 仅按 `canPage(pageCode)`；public/terminal routes 例外；隐藏菜单不阻止深链；页面 DISABLED 不在 accessible。
  - 403 时刷新 projection；若当前页失权，跳 forbidden；清除敏感页面状态/导出链接。
  - `document.title` 使用服务端 menu_label，回退静态 title。
- 所有 IAM 页面按钮使用 `ActionGate`/`canAction`，不再只判断 capability；业务页面中与本次 147/82 处置直接相关的按钮在 Step 15 统一替换。

#### Reason

用户角色关系必须逐实例维护并一次提交；菜单/路由必须消费服务端 projection，才能实现“改配置不重新打包”。

#### Risk

- 改变 navigation shape 会影响 AppShell 和现有导航测试；保留旧 `NavigationItem` 的 `key/label/path/children` 字段兼容，只改变数据来源。
- 页面组件仍必须静态可解析；DB menu 只能控制发布/显示，不能动态 import 任意组件。
- 撤销权限后已打开页面需要主动刷新；不允许乐观保留敏感数据。

#### Verification

先运行：

```bash
pnpm --dir frontend exec vitest run tests/unit/systemUsersPage.spec.ts tests/unit/v27UserRoleBindings.spec.ts tests/unit/navigation.spec.ts tests/unit/v27ActionGate.spec.ts
```

预期 RED：UserRoleDrawer 没有 binding_id/日期/参数，navigation 不是服务端菜单，隐藏菜单深链仍失败。

实现后预期 PASS，覆盖：

- 无员工账号创建成功、无默认角色。
- 两角色不同部门实例保存一次 PUT；第二项失败无半提交。
- 撤销一个来源后另一个仍保留。
- 成员/绑定范围/有效期显示正确。
- 用户筛选用户名/显示名称、状态、角色、部门可用，部门只匹配有员工关联的账号。
- 权限预览可按模块检索，并对具体对象展示服务端范围/字段解释。
- 服务端 menus 隐藏页面不出侧栏，但 `canPage` 允许深链；DISABLED 不允许。
- actionKey 未授予时不渲染，即使相同 capability 有别的 action。
- 403 后刷新 projection、退出失权页、敏感缓存不保留。
- 1024/1280/1440/1920 宽度四入口无单字折行，操作列固定。

```bash
pnpm actions:check
pnpm page-model:check
pnpm typecheck
pnpm lint
```

预期：PASS。

---

### Step 15

#### Target

- 文件：
  - Modify `backend/app/Modules/IAM/Services/IamAssigneeDirectory.php`
  - Modify `backend/app/Modules/IAM/Services/EloquentUserAudienceDirectory.php`
  - Modify `backend/app/Modules/Engagement/Services/NoticeAudienceService.php`
  - Modify `backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php`
  - Modify `backend/app/Modules/Workflow/Services/TemplateService.php`
  - Modify `backend/app/Modules/Lifecycle/Domain/CaseTemplateCatalog.php`
  - Modify `backend/app/Modules/Payroll/Services/ApprovalService.php`（仅角色/能力调用适配）
  - Modify `backend/routes/api.php`
  - Modify `docs/openapi/openapi.yaml`
  - Modify `docs/generated/action-input.json`
  - Modify `docs/audit/2026-11-26-v2-action-gaps.json`
  - Modify `frontend/src/modules/platform/pages/SystemAuditPage.vue`
  - Modify `frontend/src/modules/platform/pages/NotificationsPage.vue`
  - Modify 包含受影响 action 按钮的真实业务页面（由 `action-disposition.csv` 精确决定）
  - Add `backend/tests/Feature/IAM/V27ActionCoverageTest.php`
  - Add `backend/tests/Feature/Engagement/V27RoleAudienceTest.php`
  - Add `backend/tests/Feature/Workflow/V27RoleAssigneeTest.php`
  - Add `frontend/tests/e2e/real/v27-iam.spec.ts`
- 模块：21 模块角色消费者、82 个写 API gap、8 个 capability gap、真实按钮动作。
- 函数/组件：
  - `IamAssigneeDirectory` / `EloquentUserAudienceDirectory` 统一当前 auth_version + active user/role validation。
  - `ActionDisposition` 生成与 runtime route capability 对照。
  - `CasePicker`/`PayrollRunPicker` 的后端列表接口保持现有 contracts。

#### Current Behavior

- 82 个写 API 未映射到页面 action；8 个 capability gap 记录缺失合同。
- 147 个 action 中多个动作共用粗粒度 capability。
- Workflow/notice 角色查询没有 current auth_version 条件。
- 部分页面只检查 `session.can(capability)`，没有 action key/对象状态。
- 真实导出能力缺少合同/端点：contract export、org unit export、position export、requisition export；travel/workflow/notification/reporting 有 capability gap。

#### Change

1. **完成 action disposition**
   - `docs/implementation/v27/action-disposition.csv` 必须覆盖所有 147 个现有 action、82 个 gap、8 个 capability gap；每行必须指定 `PAGE_ACTION|SERVICE_ACTION|INTERNAL_ACTION|DEPRECATED|NO_UI` 和真实 capability/API。
   - 真实页面按钮：
     - 更新对应页面/组件的 action gate；
     - 在 `action-input.json` 增加 action key/label/capability/api/ui/confirm；
     - 在 OpenAPI 增加/更新 `x-capability`、`x-action-label`；
     - 在 route middleware 使用同一 capability；
     - 在 `PAGE_REGISTRY.requiredApis` 同步 API。
   - 真实服务动作：添加到 `registeredResources.service_actions`，不进入页面动作树，但仍由角色 capability/命令权限治理。
   - 内部/无 UI 动作：保留明确 reason 和 owner，不允许出现在角色授权树，也不允许作为伪造按钮。
2. **补齐缺失真实端点**
   - `GET /v1/employments/contracts/export` → `people.contract.export`
   - `GET /v1/org-units/export` → `org.unit.export`
   - `GET /v1/positions/export` → `org.position.export`
   - `GET /v1/recruitment/requisitions/export` → `recruitment.requisition.export`
   - 每个端点必须有真实 controller/action、OpenAPI、CSV/导出格式测试、范围/字段裁剪和审计；不能返回空文件冒充实现。
   - 将 `workflow.template.manage`、`notification.manage`、`reporting.report.create`、`time.travel.manage` 的剩余 gap 按实际 route/action 重新映射；无真实入口的 capability 标 retired/deprecated。
3. **角色消费者修复**
   - `IamAssigneeDirectory::userIdsWithRole` join `users`/`roles`，限定：
     - `user_roles.auth_version = users.auth_version`
     - user status ACTIVE
     - role status ACTIVE
     - role expiry 未过
     - binding valid_from/to 覆盖 business date
   - `EloquentUserAudienceDirectory` 同样过滤；历史公告快照不改写。
   - Workflow `TemplateService` 只允许现有 active role code 或明确 service role；不得删除历史 definition。
   - Lifecycle `CaseTemplateCatalog` 保留历史 role_code 字符串，但新模板只引用 active role。
   - Payroll `ApprovalService` 只适配新的能力/角色判断，不改变批准/发布 SoD。
4. **前端动作替换**
   - 对 `PAGE_ACTION` 涉及的真实按钮，把 `session.can('coarse.capability')`/`ActionGate capability` 改为 `canAction(pageCode, actionKey, row.allowed_actions)`。
   - 保留纯页面读取判断（`canPage`）和对象状态判断；actionKey 不替代业务状态机。
   - `allowed_actions` 从服务端读取，不在前端自行拼接权限。
5. **旧接口收口**
   - `POST/PUT/PATCH/DELETE` 旧拆分 IAM 写路径统一返回 `410 LEGACY_WRITE_RETIRED`，中文提示升级调用方或使用新入口。
   - 旧 `/users/{id}/roles` 和 direct binding 写路径不得再直接改表。
   - 所有 GET 兼容路径只读，与新版投影同源。

#### Reason

V2.7 的完成定义是全系统按钮/API/范围/字段一致，而不是只完成四个 IAM 页面；“页面存在但没有真实 action/API”继续会制造权限幽灵。

#### Risk

- 82/8 项覆盖涉及大量真实页面，必须以 disposition CSV 为唯一范围，不得顺手重构其他页面。
- 历史 role_code 可能不在当前角色表；消费者不能自动把未知角色赋给新角色，也不能删除历史引用。
- 导出端点必须遵守字段级别和行级范围；不能因为新增导出能力给普通角色默认授权。
- 旧路径直接 410 会破坏未更新客户端；本系统为内部后台，前端同提交更新，保留只读兼容。

#### Verification

先运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27ActionCoverageTest.php tests/Feature/Engagement/V27RoleAudienceTest.php tests/Feature/Workflow/V27RoleAssigneeTest.php
```

预期 RED：82/8 未处置、旧 auth_version 角色参与 assignee/audience、缺少真实 export route。

实现后预期 PASS：

- disposition 覆盖 147+82+8 且无空 decision/reason。
- 所有真实写 button 有 action key/capability/API/middleware/OpenAPI 五方一致。
- 旧 auth_version 角色不出现在 assignee/audience。
- 角色停用后公告/审批下一请求不再解析为当前成员。
- 四个新增导出端点真实输出 CSV/数据，按范围/字段裁剪并有审计。
- 旧写接口 410。
- `frontend/tests/e2e/real/v27-iam.spec.ts` 至少覆盖四个入口和一个非 IAM action 的 allow/deny。

```bash
pnpm actions:check
pnpm page-model:check
pnpm typecheck
pnpm lint
```

预期：PASS。

---

### Step 16

#### Target

- 文件：
  - Add `backend/app/Modules/IAM/Console/Commands/MigrateV27IamCommand.php`
  - Add `backend/app/Modules/IAM/Services/V27IamMigrationPlanner.php`
  - Modify `backend/app/Modules/IAM/Console/Commands/InstallCommand.php`
  - Modify `backend/app/Modules/IAM/Console/Commands/VerifySuperadminCommand.php`
  - Modify `backend/app/Modules/IAM/Console/Commands/BindRoleCommand.php`
  - Modify `backend/app/Modules/IAM/Console/Commands/SeedDemoCommand.php`
  - Add `backend/tests/Feature/IAM/V27IamMigrationTest.php`
  - Add `docs/implementation/v27/migration-map.csv`
  - Add `docs/implementation/v27/permission-matrix.csv`
  - Add `docs/implementation/v27/test-evidence/README.md`
  - Add `docs/implementation/v27/release-checklist.md`
  - Modify `README.md`（若安装/迁移说明存在）
- 模块：全新安装、旧 IAM 重建、角色/capability 映射、证据和发布清单。
- 命令：
  - `iam:migrate-v27 {--dry-run} {--backup-confirmed} {--apply} {--reason=}`
  - `iam:verify-superadmin {--username=}`
  - `iam:bind-role` 兼容 bootstrap

#### Current Behavior

- 安装器绑定 `SYSTEM_ADMIN`，同步会重置模板角色。
- 没有旧 IAM 数据迁移计划、映射、备份/恢复门禁、业务数据对账或 rollback 说明。
- 没有 V2.7 证据目录和 release checklist。
- 当前本地 DB 可能有 14 模板、373 role_capabilities、205 role_pages、23 user_roles、787 authority_bindings；不能直接在生产运行破坏性操作。

#### Change

- `MigrateV27IamCommand` 按 R01-R09：
  - R01 检查 DB 指纹、migration 状态、备份确认、业务停写/队列停写。
  - R02 备份旧 IAM 数据到受限文件/临时表，记录行数、关键业务汇总和授权基线。
  - R03 读取 Step 3 `migration-map.csv`，将旧 capability 映射到新 granular code；未知/歧义拒绝。
  - R04 将普通预设转为可编辑角色，`SUPER_ADMIN` 保持 protected，`SYSTEM_ADMIN` 移除 wildcard 并按明确 IAM 权限映射；EMPLOYEE 不自动赋给新用户。
  - R05 重建 role_pages/role_capabilities/user_roles/user_role_anchors/authority_bindings；多 anchor 不受旧唯一键影响；用户身份和历史审计保留。
  - R06 处理 Workflow assignee、Lifecycle 模板、Notice audience 的 role_code 引用；未知引用不自动改写，列入待处理清单并阻断切换。
  - R07 发布 catalog revision，重算 auth_version/缓存，撤销旧会话。
  - R08 在隔离副本跑 V2.7 targeted acceptance，核对员工/合同/薪酬/审批/审计行数和关键金额。
  - R09 恢复服务，监控 403/待办/工资报表/队列；失败使用事务/备份恢复流程。
- `--dry-run` 不写 DB；`--apply` 需要 `--backup-confirmed` 和 `--reason`；普通安装/普通迁移不自动运行。
- `InstallCommand`：
  - 全新库先迁移、同步完整目录、创建唯一超管 `SUPER_ADMIN`，普通预设可选 seed。
  - 重复安装检查 installation state，不复制管理员、不重置密码、不覆盖普通角色。
  - 不创建演示业务数据。
- `VerifySuperadminCommand`：
  - 检查至少一名 active SUPER_ADMIN、protected role、wildcard/company、当前 auth_version、有效期限。
  - 检查所有 active 页面/capability 合同完整；不要求每个普通角色都持有全部资源。
- `BindRoleCommand`：
  - 只允许 bootstrap/system 场景，内部委托 `UserRoleBindingService`，不再直接生成另一套 SQL。
  - 普通运行期角色分配通过 API。
- `SeedDemoCommand`：
  - 只在非 production 显式运行；使用 SUPER_ADMIN/普通角色，不恢复 SYSTEM_ADMIN wildcard；密码只从配置读取，不打印。
- 证据：
  - `migration-map.csv` 每行 old code → new code、page/capability、策略、owner、验证。
  - `permission-matrix.csv` 每个 action/API/page/capability/anchor/field 和最终 disposition。
  - `test-evidence/README.md` 记录命令、时间、结果、DB before/after、截图路径；未执行自动标 `NOT RUN`。
  - `release-checklist.md` 列出 GO 需要但本次快速路径未跑的 E01-E32/21 模块项，不允许空占位。
- 更新安装/迁移 README，明确 `hrms:install`、`iam:sync-catalog`、`iam:migrate-v27` 的顺序和禁止事项。

#### Reason

V2.7 允许重建 IAM 数据，但必须保留用户/业务/审计并具备可恢复路径；安装和升级不能继续沿用 SYSTEM_ADMIN wildcard/模板重置。

#### Risk

- 任何正式库破坏性迁移风险高；本 Step 只实现命令和测试，不在当前共享 DB 执行 `--apply`。
- 旧 role_code 可能被 Workflow/Lifecycle/Engagement JSON 引用；映射错误会导致待办/公告失联，必须 dry-run + 引用清单。
- 迁移后无法简单回滚业务新写入；rollback 需要代码、schema、目录、角色快照和会话一起恢复。
- `SUPER_ADMIN` 可用性必须在迁移开始、切换和恢复各阶段验证。

#### Verification

先运行：

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27IamMigrationTest.php
```

预期 RED：command 不存在、SYSTEM_ADMIN 仍 wildcard、重复安装产生第二个账号/重置普通角色。

实现后预期 PASS，测试在临时 SQLite/MySQL 副本覆盖：

- fresh install exactly one SUPER_ADMIN，普通角色无默认用户。
- repeat install no second account/no password reset/no ordinary role reset。
- dry-run no writes；apply without backup-confirmed 失败。
- old role/capability mapping exact；unknown handle 阻断。
- user IDs、employee links、workflow/notice history、audit rows unchanged。
- multi-anchor role caps survive migration。
- old menu_overrides becomes iam_pages presentation fields once; runtime no old table read。
- old sessions fail after auth_version bump。
- business count/hash before/after 对账通过。

运行：

```bash
cd backend
../.tools/php/php.exe artisan migrate:fresh --env=testing
../.tools/php/php.exe artisan iam:sync-catalog --dry-run --reason="v27 install dry run"
../.tools/php/php.exe artisan hrms:install --help
```

预期：命令帮助/选项存在，dry-run 无业务写入。

---

## 4. Changed Files Tracking

| File | Action | Reason |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-11-30-v27-iam-permission-remediation-implementation-plan.md` | Add | V2.7 formal execution plan |
| `docs/adr/0042-v27-iam-resource-catalog-and-role-governance.md` | Add | 固化 V2.7 IAM 架构决策 |
| `docs/01-architecture.md` | Modify | 更新 IAM 数据 owner 和运行时目录 |
| `docs/02-permissions.md` | Modify | 更新权限/页面/角色/用户模型 |
| `docs/05-ui-guidelines.md` | Modify | 表格/抽屉/选择器/四入口 UI 规则 |
| `AGENTS.md` | Modify | 增加 V2.7 实施约束 |
| `backend/database/migrations/2026_11_30_100000_create_v27_iam_catalog_tables.php` | Add | 页面、动作关系、catalog revision |
| `backend/database/migrations/2026_11_30_100100_evolve_v27_iam_authorization.php` | Add | 角色、能力、用户角色、anchor、来源绑定 |
| `backend/app/Modules/IAM/Models/IamPage.php` | Add | 页面目录模型 |
| `backend/app/Modules/IAM/Models/IamPageAction.php` | Add | 页面动作关系模型 |
| `backend/app/Modules/IAM/Models/IamCatalogRevision.php` | Add | 目录发布版本模型 |
| `backend/app/Modules/IAM/Models/UserRoleAnchor.php` | Add | 用户角色参数锚点模型 |
| `backend/app/Modules/IAM/Models/Capability.php` | Modify | 能力元数据/状态字段 |
| `backend/app/Modules/IAM/Models/Role.php` | Modify | kind/status/version |
| `backend/app/Modules/IAM/Models/RoleCapability.php` | Modify | anchor_mode/key/多 anchor |
| `backend/app/Modules/IAM/Models/UserRole.php` | Modify | binding key/state/row version |
| `backend/app/Modules/IAM/Models/User.php` | Modify | display_name/row_version |
| `backend/app/Modules/IAM/Models/AuthorityBinding.php` | Modify | source binding key |
| `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php` | Modify | V2.7 granular capabilities |
| `backend/app/Modules/IAM/Authorization/CapabilityDefinition.php` | Modify | 元数据/注册引用 |
| `backend/app/Modules/IAM/Authorization/CapabilityAvailability.php` | Add | 能力 active/default deny |
| `backend/app/Modules/IAM/Authorization/PageCatalogRepository.php` | Add | DB 页面读取和可访问集合 |
| `backend/app/Modules/IAM/Authorization/RegisteredResourceCatalog.php` | Add | generated 注册合同读取 |
| `backend/app/Modules/IAM/Authorization/PermissionProjection.php` | Modify | 唯一运行态投影 |
| `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php` | Modify | deprecated facade |
| `backend/app/Modules/IAM/Authorization/PageActionCatalog.php` | Modify | generated action 合同 |
| `backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php` | Modify | catalog/version cache |
| `backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php` | Modify | active capability/默认拒绝 |
| `backend/app/Modules/IAM/Http/Middleware/RequireCapability.php` | Modify | 统一 capability gate |
| `backend/app/Modules/IAM/Services/AuthorizationMaterializer.php` | Add | 角色派生授权重建 |
| `backend/app/Modules/IAM/Services/AnchorCoverageService.php` | Add | 实际 anchor 覆盖判断 |
| `backend/app/Shared/Authorization/AuthorizationSnapshot.php` | Modify | 复制 role anchors/source keys |
| `backend/app/Modules/IAM/Services/AdminProtectionGuard.php` | Modify | 防提权/最后超管 |
| `backend/app/Modules/IAM/Services/RoleAdminService.php` | Modify | 普通角色 CRUD/无默认权限 |
| `backend/app/Modules/IAM/Services/RolePageService.php` | Modify | 收口旧拆分写路径 |
| `backend/app/Modules/IAM/Services/RoleAuthorizationService.php` | Add | 角色页面/动作/范围原子保存 |
| `backend/app/Modules/IAM/Services/PageAdminService.php` | Add | 页面 CRUD/发布/停用 |
| `backend/app/Modules/IAM/Services/PermissionAdminService.php` | Add | 权限元数据/启停 |
| `backend/app/Modules/IAM/Services/PagePermissionService.php` | Add | 页面-权限共享关系 |
| `backend/app/Modules/IAM/Services/UserRoleBindingService.php` | Add | 用户角色全量事务 |
| `backend/app/Modules/IAM/Services/IamAssigneeDirectory.php` | Modify | Workflow 当前角色过滤 |
| `backend/app/Modules/IAM/Services/EloquentUserAudienceDirectory.php` | Modify | Engagement 当前角色过滤 |
| `backend/app/Modules/IAM/Http/Controllers/PageAdminController.php` | Add | 页面管理 API |
| `backend/app/Modules/IAM/Http/Controllers/PermissionAdminController.php` | Add | 权限管理 API |
| `backend/app/Modules/IAM/Http/Controllers/RegisteredResourceController.php` | Add | 注册资源 API |
| `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php` | Add | 影响预览 API |
| `backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php` | Modify | 角色 CRUD |
| `backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php` | Modify | 原子授权/版本 |
| `backend/app/Modules/IAM/Http/Controllers/RolePageController.php` | Modify | 旧接口兼容 |
| `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php` | Modify | 用户 CRUD/绑定实例 |
| `backend/app/Modules/IAM/Http/Controllers/PermissionPreviewController.php` | Modify | 统一 projection |
| `backend/app/Modules/IAM/Http/Controllers/MenuAdminController.php` | Modify | 旧菜单只读桥 |
| `backend/app/Modules/IAM/Http/Controllers/MeController.php` | Modify | 新 projection 输出 |
| `backend/app/Modules/IAM/Http/Controllers/AuthorizationAdminController.php` | Modify | 角色列表/兼容读 |
| `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php` | Add | 非破坏性目录发布 |
| `backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php` | Add | 一次性普通角色预设 |
| `backend/app/Modules/IAM/Console/Commands/SyncCapabilitiesCommand.php` | Modify | 兼容 alias |
| `backend/app/Modules/IAM/Console/Commands/MigrateV27IamCommand.php` | Add | 旧 IAM 数据迁移 |
| `backend/app/Modules/IAM/Console/Commands/InstallCommand.php` | Modify | 全新安装 SUPER_ADMIN |
| `backend/app/Modules/IAM/Console/Commands/VerifySuperadminCommand.php` | Modify | 新超管基线 |
| `backend/app/Modules/IAM/Console/Commands/BindRoleCommand.php` | Modify | 统一 binding service |
| `backend/app/Modules/IAM/Console/Commands/SeedDemoCommand.php` | Modify | 移除 SYSTEM_ADMIN wildcard |
| `backend/app/Modules/IAM/Providers/IamServiceProvider.php` | Modify | 新 service/controller 绑定 |
| `backend/routes/api.php` | Modify | V2.7 routes/legacy retirement |
| `docs/openapi/openapi.yaml` | Modify | canonical API contract |
| `docs/openapi/iam.yaml` | Modify | IAM fragment/test contract |
| `scripts/generate_action_manifest.mjs` | Modify | registered resources 生成 |
| `scripts/audit_action_manifest.mjs` | Modify | 新合同校验 |
| `scripts/tests/generate_action_manifest.test.mjs` | Modify | 生成器回归 |
| `scripts/tests/audit_action_manifest.test.mjs` | Modify | 审计回归 |
| `docs/generated/action-input.json` | Modify | V2.7 action disposition 输入 |
| `docs/generated/registered-resources.json` | Add | 注册资源审计输出 |
| `backend/app/Modules/IAM/Authorization/registeredResources.generated.php` | Add | 后端运行时注册合同 |
| `frontend/src/router/registry.ts` | Modify | 第 38 页/actions/required APIs |
| `frontend/src/router/pageComponents.ts` | Modify | system-permissions loader |
| `frontend/src/modules/platform/pages/index.ts` | Modify | system-permissions export |
| `frontend/src/modules/platform/pages/SystemPagesPage.vue` | Modify | 页面 CRUD UI |
| `frontend/src/modules/platform/pages/SystemPermissionsPage.vue` | Add | 权限管理 UI |
| `frontend/src/modules/platform/pages/SystemRolesPage.vue` | Modify | 角色列表/抽屉 |
| `frontend/src/modules/platform/pages/SystemUsersPage.vue` | Modify | 用户 CRUD/绑定实例 |
| `frontend/src/modules/platform/components/PageEditDrawer.vue` | Add | 页面编辑 |
| `frontend/src/modules/platform/components/PagePermissionDrawer.vue` | Add | 页面权限关系 |
| `frontend/src/modules/platform/components/PermissionEditDialog.vue` | Add | 权限元数据编辑 |
| `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue` | Add | 角色授权 |
| `frontend/src/modules/platform/components/RoleMembersDrawer.vue` | Add | 角色成员 |
| `frontend/src/modules/platform/components/RolePageTree.vue` | Modify | 标准树/多依赖 |
| `frontend/src/modules/platform/components/RoleActionMatrix.vue` | Modify | 多 anchor/动作矩阵 |
| `frontend/src/modules/platform/components/RoleScopeEditor.vue` | Modify | 范围选择器 |
| `frontend/src/modules/platform/components/RoleFieldPolicyEditor.vue` | Modify | 字段策略/固定表格 |
| `frontend/src/modules/platform/components/UserRoleDrawer.vue` | Modify | binding 实例/全量 PUT |
| `frontend/src/modules/platform/components/UserCreateDialog.vue` | Modify | display_name/无默认权限 |
| `frontend/src/modules/platform/components/UserPermissionPreview.vue` | Modify | 统一 grant 来源 |
| `frontend/src/components/DataTable.vue` | Modify | fixed layout/数值列宽 |
| `frontend/src/shared/ui/FormDrawer.vue` | Modify | xl 授权抽屉 |
| `frontend/src/components/Can.vue` | Modify | action-level gate |
| `frontend/src/components/ActionGate.vue` | Modify | action-level gate |
| `frontend/src/shared/ui/pickers/CasePicker.vue` | Add | 案例选择 |
| `frontend/src/shared/ui/pickers/PayrollRunPicker.vue` | Add | 工资批次选择 |
| `frontend/src/shared/ui/pickers/lookups.ts` | Modify | picker 查询 |
| `frontend/src/stores/session.ts` | Modify | catalog/access/menu/action projection |
| `frontend/src/router/index.ts` | Modify | accessible page guard |
| `frontend/src/router/navigation.ts` | Modify | 服务端菜单树 |
| `frontend/src/api/contracts.ts` | Modify | V2.7 projection 类型 |
| `frontend/src/api/http.ts` | Modify | bootstrap/permissions transport |
| `backend/app/Modules/Engagement/Services/NoticeAudienceService.php` | Modify | active role consumer |
| `backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php` | Modify | role audience current version |
| `backend/app/Modules/Workflow/Services/TemplateService.php` | Modify | active role validation |
| `backend/app/Modules/Lifecycle/Domain/CaseTemplateCatalog.php` | Modify | role presets/reference validation |
| `backend/app/Modules/Payroll/Services/ApprovalService.php` | Modify | capability adapter only |
| `docs/implementation/v27/action-disposition.csv` | Add | 147/82/8 动作处置 |
| `docs/implementation/v27/resource-contract.json` | Add | 页面/动作/API 合同 |
| `docs/implementation/v27/migration-map.csv` | Add | 旧→新 IAM 数据映射 |
| `docs/implementation/v27/permission-matrix.csv` | Add | 权限/API/页面/范围矩阵 |
| `docs/implementation/v27/test-evidence/README.md` | Add | 验证证据 |
| `docs/implementation/v27/release-checklist.md` | Add | 上线/未运行项 |
| `backend/tests/Feature/IAM/V27IamSchemaTest.php` | Add | schema regression |
| `backend/tests/Contract/V27RegisteredResourceContractTest.php` | Add | resource contract |
| `backend/tests/Unit/Authorization/V27CapabilityCatalogTest.php` | Add | capability split |
| `backend/tests/Feature/IAM/V27CatalogSyncTest.php` | Add | sync non-destructive |
| `backend/tests/Feature/IAM/V27PermissionProjectionTest.php` | Add | runtime projection |
| `backend/tests/Feature/Authorization/V27AuthorizationMaterializerTest.php` | Add | role-derived bindings |
| `backend/tests/Feature/Authorization/V27AdminProtectionTest.php` | Add | anti-escalation/last superadmin |
| `backend/tests/Feature/IAM/V27PageAdminApiTest.php` | Add | page API |
| `backend/tests/Feature/IAM/V27PermissionAdminApiTest.php` | Add | permission API |
| `backend/tests/Feature/IAM/V27PagePermissionApiTest.php` | Add | shared relation |
| `backend/tests/Feature/IAM/V27RoleAdminApiTest.php` | Add | role CRUD/authorization |
| `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php` | Add | atomic user bindings |
| `backend/tests/Feature/IAM/V27ActionCoverageTest.php` | Add | 147/82/8 disposition |
| `backend/tests/Feature/IAM/V27IamMigrationTest.php` | Add | R01-R09 |
| `backend/tests/Feature/Engagement/V27RoleAudienceTest.php` | Add | notice role consumers |
| `backend/tests/Feature/Workflow/V27RoleAssigneeTest.php` | Add | workflow role consumers |
| `frontend/tests/unit/systemPagesPage.spec.ts` | Modify | page CRUD |
| `frontend/tests/unit/systemPermissionsPage.spec.ts` | Add | permission UI |
| `frontend/tests/unit/systemRolesPage.spec.ts` | Modify | role list/drawer |
| `frontend/tests/unit/systemUsersPage.spec.ts` | Modify | binding instances |
| `frontend/tests/unit/v27IamPrimitives.spec.ts` | Add | table/drawer/pickers |
| `frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts` | Add | role auth drawer |
| `frontend/tests/unit/v27UserRoleBindings.spec.ts` | Add | user binding UI |
| `frontend/tests/unit/v27ActionGate.spec.ts` | Add | action gate |
| `frontend/tests/e2e/real/v27-iam.spec.ts` | Add | 最小真实闭环 |
| `frontend/tests/e2e/real/v27-ui-measure.spec.ts` | Add | 四入口尺寸测量 |

---

## 5. Verification Checklist

### 主流程验证

- [ ] Fresh DB migrate + install → one SUPER_ADMIN, no demo employees/users.
- [ ] Repeat install/sync → no duplicate admin, password reset, or ordinary role overwrite.
- [ ] Create directory + registered page → publish → bind read/actions → role page/read → assign user → login → menu/page/button/API all consistent.
- [ ] Menu hidden page remains accessible by deep link; disabled page rejects route/API.
- [ ] Permission disable blocks real API immediately; activate does not restore old grants.
- [ ] Role create empty, edit ordinary preset, copy without members, authorize pages/actions/scopes/fields atomically.
- [ ] User create without employment, assign two role instances with different department parameters, one PUT transaction.
- [ ] Revoke one role source and preserve the other source/capability.
- [ ] Role-side and user-side binding changes produce same DB/audit result.

### 关联流程验证

- [ ] Workflow role assignee only sees current auth_version + active role/user.
- [ ] Engagement role audience only resolves current role members; notice history unchanged.
- [ ] Lifecycle role references remain readable; new references require active role.
- [ ] Payroll approval/publish SoD unchanged.
- [ ] Page action relationship change reflects in page management, permission detail and role authorization.
- [ ] Old menu write endpoints return 410 and no `menu_overrides` mutation.
- [ ] Old role page/capability/user single-role write paths return 410.
- [ ] Four new export endpoints are real, scope/field-filtered, audited.

### 边界情况验证

- [ ] Unknown component/route/page/action/capability rejected.
- [ ] Directory cycle/protected page/system base route rejected.
- [ ] Draft/catalog page cannot be authorized or appear in nav.
- [ ] Same capability two ORG_UNIT anchor ids persisted.
- [ ] Exact duplicate grant rejected.
- [ ] A actor cannot grant B department same type.
- [ ] Field profile/validity cannot exceed actor.
- [ ] Low/high field grants across records are not concatenated.
- [ ] Role/authorization second-item failure rolls back all.
- [ ] Concurrent role save yields one 200 + one 409.
- [ ] Concurrent last-superadmin removal preserves one usable superadmin.
- [ ] Role expiry/user disable/password reset/revoke-sessions invalidate old sessions.
- [ ] Download/export/import/queue/approval recheck current permission.
- [ ] 82 write API gaps and 8 capability gaps all dispositioned; no fake actions.
- [ ] Existing 37 page codes/paths and V2.6 menu grouping remain; only system-permissions added.

### Test

- [ ] Backend targeted unit/feature/contract tests for all new V2.7 test files.
- [ ] Existing affected IAM/Authorization/Workflow/Engagement tests updated and green.
- [ ] Frontend unit tests for four IAM pages, primitives, action gate, navigation.
- [ ] Playwright minimal real IAM flow with browser assertion, not `--list`.
- [ ] Migration dry-run/apply/backup-restore on isolated DB copy.
- [ ] No full E01-E32/21-module matrix run; mark `NOT RUN`.

### Build

- [ ] `pnpm --dir frontend build` PASS.
- [ ] Generated `pageActions.ts`/PHP/JSON and `registered-resources.*` in sync.
- [ ] OpenAPI validate/lint PASS for changed contract.

### Lint

- [ ] `pnpm lint` PASS.
- [ ] `../.tools/php/php.exe vendor/bin/pint --test` for changed PHP files or targeted equivalent.
- [ ] No new global `.el-*` reset or raw `<label>` in IAM forms.
- [ ] No accidental dynamic imports / arbitrary component paths.

### Typecheck

- [ ] `pnpm typecheck` PASS.
- [ ] No `any` introduced for permission/binding models; all response types strict.
- [ ] No stringly typed anchor/field/status added outside existing code-owned enums.

### Static Contract

```bash
pnpm actions:check
pnpm page-model:check
pnpm page-components:check
node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
```

- [ ] All PASS or precise NOT RUN with reason.

### Targeted Backend

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='V27'
```

- [ ] PASS.

### Targeted Frontend

```bash
pnpm --dir frontend exec vitest run \
  tests/unit/systemPagesPage.spec.ts \
  tests/unit/systemPermissionsPage.spec.ts \
  tests/unit/systemRolesPage.spec.ts \
  tests/unit/systemUsersPage.spec.ts \
  tests/unit/v27IamPrimitives.spec.ts \
  tests/unit/v27RoleAuthorizationDrawer.spec.ts \
  tests/unit/v27UserRoleBindings.spec.ts \
  tests/unit/v27ActionGate.spec.ts \
  tests/unit/navigation.spec.ts
```

- [ ] PASS.

### Real Browser

- [ ] `frontend/tests/e2e/real/v27-iam.spec.ts` PASS on isolated stack.
- [ ] `frontend/tests/e2e/real/v27-ui-measure.spec.ts` PASS at 1440×900, 1920×1080, 1280×720, 1024px.
- [ ] Menu hide/deep link, page disable, role revoke, user role atomic save, direct API 403 verified.
- [ ] Screenshots stored in `docs/implementation/v27/test-evidence/`.

### Explicitly NOT RUN

- [ ] Full `pnpm gate:all`.
- [ ] Full V2.7 E01-E32.
- [ ] Full 21-module real data matrix.
- [ ] Full 37/38 route visual golden baseline.
- [ ] Production `iam:migrate-v27 --apply`.

Status for every unchecked item is `NOT RUN`, never `PASS` or `GO`.

---

## 6. Execution Log

Status: IN PROGRESS — approved V2.7 execution is continuing in the isolated worktree; Step 8 targeted implementation checks are green, with independent review still outstanding.

### Step 8 verification checkpoint — 2026-12-01

- Implemented code and coupled tests were exercised in the integration worktree; Adjustment 15a updated the directly coupled API fixture without weakening the assignable-page boundary.
- Historical verification before r2: targeted Step 8 and role authorization suites — 80 tests / 1,480 assertions PASS; resource/OpenAPI contracts — 22 tests / 6,590 assertions PASS; `actions:check`, `capability:audit`, `arch:test`, targeted Pint/PHPStan, frontend typecheck/lint, OpenAPI lint/validate/check and diff-check passed.
- Independent review found Step 8 r2 gaps; fixes committed as `2c1cf152`. Current independent r3 review found USER-preview effective-role parity still missing. Dedicated r3 fix is in progress on branch `v27-step8-r3-fix`; Step 8 is not marked complete until its regression and re-review are green.

### Step 9A independent review checkpoint — 2026-12-01

- Commit `c10ab4eb` implemented atomic role authorization writes; focused suites were reported 14 tests / 149 assertions and coupled suite 66 tests / 1,087 assertions PASS.
- Independent review verdict: Spec compliance FAIL; Task quality FAIL. Findings: (P1) current `SystemRolesPage` omits required `expected_version` / `catalog_version` and fails every authorization save; (P2) version-0 first publication race because role authorization did not use the shared `CatalogPublicationLock`; (P2) unowned active capabilities could pass the page/service-action ownership guard. CASE/PAYROLL_RUN fixed-anchor existence remains BLOCKED as already recorded by Adjustment 14. Step 9B is addressing backend contract gaps; Step 13 is addressing caller fields.

### Step 12 review checkpoint — 2026-12-01

- Commit `32f10e06` implemented the original Step 12 UI and passed its reported focused suites/build/typecheck/lint.
- Independent review verdict: Spec compliance FAIL; Task quality FAIL. Findings: DRAFT permissions lacked an activation action; historical uncompiled RETIRED page-action relations could not survive replacement saves; permission metadata updates did not refresh session projection; SYSTEM_ADMIN page mapping did not backfill existing roles.
- Frontend fixes committed separately: `5a9f0be5` adds DRAFT activation and metadata projection refresh, verified by 26 Vitest / typecheck / lint / HTTP build. UI handling for uncompiled retired history is in progress separately; frontend-only GREEN does not prove server-side preservation.
- Backend findings remain blocked: the Step 12 worktree vendor autoload points at main, `composer.lock` differs from installed Symfony YAML (8.1.12 vs 8.1.11), and runtime package metadata also includes lock-external Boost/MCP/Roster packages. No PHP tests or backend changes were run by the backend fix agent; it ended BLOCKED without edits. A later deterministic dependency setup or validation in an exact-lock integration runtime is required before closing those server-side findings.
- Existing SYSTEM_ADMIN single-page repair still requires a RED test, safe additive writer/materialization path and fresh-install/upgrade sequence validation. No review item is treated as complete without re-review.

### Step 15 scope reconciliation — 2026-12-01

- Read-only audit measured `action-disposition.csv`: 250 unique action keys (150 PAGE_ACTION + 92 write-gap dispositions + 8 capability gaps); `docs/audit/2026-11-26-v2-action-gaps.json` measured current 150 page actions, 92 service/write gaps, 8 capability gaps. Step 15's old 147/82 text is stale and must be reconciled by a recorded plan adjustment before implementation.
- 150 CSV PAGE_ACTION rows equal `docs/generated/action-input.json`; 5 APIs repeat across page contexts; API strings are not unique identifiers.
- Audit located real current UI calls wrongly classified NO_UI in employee-change requests, notice acknowledge/notifications read, performance review/submit/calibration, training actions and recruitment communications/evaluations/interviews/openings. A further implementation must update only these already-existing controls and their exact action/API contracts; no new business/self-service controls.
- Step 15 must not retire old user-role mutation routes until Step 10 replacement role-binding API and frontend caller are live in the same integrated contract. Page/OpenAPI/action manifest/generated artifacts have one integration owner and must be updated serially.
- Read-only audit did not modify code and ran no tests.
- Additional exact inventory: 30 rows currently marked `NO_UI` have proven live frontend write calls (Employee files/profile/change requests; notice acknowledge/notification read; performance review/calibration/submit; 9 training writes; 4 recruitment detail writes). These are existing management actions, not new self-service scope; their disposition and action gates must be corrected before Step 15 can claim full coverage. Rows with no frontend call stay `NO_UI`.
- Four export capability gaps are true route/OpenAPI gaps and need real owner-module handlers, format/scope/field/audit tests; do not invent export buttons absent plan disposition.
- Replacement role-binding/member-change routes and frontend caller are Step 10 prerequisites; keep old split writes live until replacements are tested and integrated, then retire old writes in the same contract/UI change.

When a Step is executed, append:

```markdown
### Step N Completed

Modified:
- `path/to/file`

Changes:
- concrete behavior changed

Reason:
- why it changed

Verification:
- command
- result
```

---

## 7. Plan Adjustment

### Adjustment 1 — 架构所有权登记与跟踪生成物

- 原计划：Step 2 只创建 IAM schema/model；Step 3 只修改 action manifest 生成器和源合同；Step 15 只修改 OpenAPI 源合同。
- 新发现：`AGENTS.md` 要求新增表在同一迁移提交中登记 `ModuleBoundaryScanner::TABLE_OWNERS`；仓库还跟踪 action manifest 与 OpenAPI 的机械生成物，`actions:check` / `openapi:check` 要求它们与源合同同步。
- 为什么需要调整：遗漏表所有权会使 `arch:test` 失真；遗漏生成物会使受影响的 contract gate 无法通过。
- 新增修改范围：
  - `backend/app/Shared/Architecture/ModuleBoundaryScanner.php`
  - `backend/app/Modules/IAM/Authorization/pageActions.generated.php`
  - `frontend/src/generated/pageActions.ts`
  - `docs/generated/page-actions.json`
  - `frontend/src/generated/api.ts`
- 风险与验证：仅登记新表 owner 并按现有生成器重写生成物，不改变产品范围；执行 `arch:test`、`actions:check`、`openapi:check` 及对应 targeted tests。

### Adjustment 2 — 命令注册与架构文档回填

- 原计划：Step 4/16 只新增 Console Command 类，Step 7 才修改 `IamServiceProvider`；Step 2 的架构 owner 文档同步未明确回填到 `docs/01-architecture.md`。
- 新发现：Laravel 不会自动发现本仓库模块内的新命令，未加入 `IamServiceProvider::COMMANDS` 的 `iam:sync-catalog`、`iam:seed-role-presets`、`iam:migrate-v27` 无法通过 Artisan 调用；Step 2 review 还发现 IAM owner 表目录缺 `iam_catalog_revisions` 和 `user_role_anchors`。
- 为什么需要调整：命令无法注册会直接阻断后续 Step 的发布、初始化和迁移验证；owner 文档缺项会使架构说明与 scanner 不一致。
- 新增修改范围：
  - `backend/app/Modules/IAM/Providers/IamServiceProvider.php`
  - `docs/01-architecture.md`
- 风险与验证：仅注册新命令并补齐已有 owner 表名，不新增运行行为或数据路径；Step 4/16 运行相应 Artisan 命令，最终运行 `arch:test`。

### Adjustment 3 — 设置页真实读取能力

- 原计划：Step 3 允许 `system-settings` 暂时把 `platform.feature.manage` 作为 `required_read_code`。
- 新发现：该桥接会让仅持功能开关能力的账号获得设置页，同时使已持 `system.settings.manage` 的普通角色失去页面读取；单值 `required_read_code` 没有 any-of 语义，不能安全临时桥接。
- 为什么需要调整：页面读取、动作执行和特性开关管理必须保持独立；必须使用真实只读能力，而不是把管理能力或无关能力塞入页面读取字段。
- 新增修改范围：
  - `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php` — 新增 `platform.settings.read`（COMPANY、P1_INTERNAL、只读、非退出保护）。
  - `frontend/src/router/registry.ts` — `system-settings.requiredRead = platform.settings.read`。
  - Step 3/4 生成物与 `RoleTemplateCatalog` 角色预设 — 同步新读取能力；拥有设置管理职责的普通预设显式授予读取。
- 风险与验证：仅新增一个代码拥有的只读能力，不扩大数据范围或 API；`actions:check`、生成物 freshness、V27 capability catalog tests 必须通过，Step 4 同步后确认既有设置管理角色仍可进入页面。

### Adjustment 4 — 能力目录现有测试同步

- 原计划：Adjustment 3 只列出新能力、registry 与生成物。
- 新发现：新增 `platform.settings.read` 会改变现有 capability 数量和元数据断言，`backend/tests/Unit/Authorization/CapabilityCatalogTest.php` 必须同步，否则 targeted test 必然失败。
- 为什么需要调整：测试是同一能力合同变更的直接关联变更，不能通过放宽或跳过测试解决。
- 新增修改范围：
  - `backend/tests/Unit/Authorization/CapabilityCatalogTest.php`
- 风险与验证：只更新新增读取能力的预期和断言；运行 targeted capability catalog test、`actions:check` 与 PHP contract tests。

### Adjustment 5 — Step 4 旧基线测试同步

- 原计划：Step 4 只更新 `SyncCapabilitiesPreservesCustomGrantsTest` 一个旧测试。
- 新发现：7 个现有测试文件仍断言 `SYSTEM_ADMIN` wildcard、`roles.is_template`、旧同步命令隐式 seed 角色/page grants、安装器绑定 `SYSTEM_ADMIN` 等已废弃语义，产生 11 个已知失败。
- 为什么需要调整：这些测试直接耦合 Step 4 已批准的新合同；不更新会留下已知红灯，或诱使实现回退到旧双轨语义。
- 新增修改范围：
  - `backend/tests/Unit/Authorization/CapabilityCatalogCoverageTest.php`
  - `backend/tests/Unit/Authorization/RoleTemplateCoverageTest.php`
  - `backend/tests/Feature/IAM/RolePagesTest.php`
  - `backend/tests/Feature/IAM/SuperadminBaselineTest.php`
  - `backend/tests/Feature/Install/InstallCommandTest.php`
  - `backend/tests/Unit/IAM/IamCommandsTest.php`
  - `backend/tests/Feature/Authorization/RoleAssignmentTest.php`
- 风险与验证：只更新 fixture/断言到 `kind/status`、`SUPER_ADMIN` 和独立 `iam:seed-role-presets`，不放宽安全断言；运行这 7 个测试及 Step 4 targeted matrix。其余 `is_template` 生产读写点按既有 Step 6/8/9/10 范围处理。

### Adjustment 6 — 发布命令改用编译注册合同

- 原计划：Step 4 `SyncCatalogCommand` 从 `PermissionResourceCatalog` 读取菜单组元数据；Step 5 把该 catalog 改为数据库运行态 facade。
- 新发现：首次发布时数据库页面尚未写入，facade 将返回空集合，导致 17 个菜单目录及父子层级丢失。发布期必须读取代码合同，而运行态才读取数据库。
- 为什么需要调整：菜单元数据来源必须区分发布期 compile contract 与运行期 published catalog，避免循环依赖和首次发布空目录。
- 新增修改范围：
  - `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`
- 风险与验证：仅把发布期菜单来源切到 `RegisteredResourceCatalog`/generated resources，保持 Step 4 的 54 个页面节点和 revision 输出；运行 V27 catalog sync、projection 与 actions 验证。

### Adjustment 7 — Step 5 直接耦合测试与兼容 facade 同步

- 状态：用户已在 Step 5 review 后明确批准，与 Adjustment 8 一并实施。
- 原计划：Step 5 只修改 `V27PermissionProjectionTest`、`MePermissionsTest`、`MePermissionsPageGrantTest`。
- 新发现：运行时现在默认拒绝数据库中不存在的 capability，而多组既有 feature/contract fixtures 只写 `authority_bindings`、未发布 `capabilities`；`PermissionResourceCatalog` 改为无页面数组的兼容 facade 后，旧的 `required_apis`/layer/SYSTEM_ADMIN 断言也需要区分编译合同与运行态。
- 为什么需要调整：这些测试直接调用本次改为 fail-closed 的 authorizer、`/me` projection 或 facade；不更新会留下与 Step 5 语义直接冲突的已知红灯，或诱使实现回退到硬编码页面/无状态能力。
- 新增修改范围：
  - `backend/app/Modules/IAM/Authorization/ManagementShortcutCatalog.php` — 设置快捷入口改读真实页面读取能力 `platform.settings.read`。
  - `backend/tests/Feature/IAM/V27CatalogSyncTest.php` — Adjustment 6 发布期 compile menu 断言。
  - `backend/tests/Feature/IAM/MeCapabilitiesWildcardTest.php`
  - `backend/tests/Feature/IAM/MePermissionsPageGrantTest.php`
  - `backend/tests/Feature/IAM/PermissionPreviewApiTest.php`
  - `backend/tests/Feature/IAM/PermissionPreviewApiTest.php`
  - `backend/tests/Feature/IAM/PageCatalogApiTest.php`
  - `backend/tests/Feature/Authorization/AuthorizationTestSupport.php`
  - `backend/tests/Feature/Authorization/AuthorizationConsistencyTest.php`
  - `backend/tests/Feature/Authorization/AuthorizationScopeTest.php`
  - `backend/tests/Feature/Authorization/EmploymentScopeColumnTest.php`
  - `backend/tests/Feature/Authorization/ManagementWorkspaceProjectionTest.php`
  - `backend/tests/Feature/Authorization/PasswordOnlyLoginTest.php`
  - `backend/tests/Feature/Reporting/ReportingTestCase.php`
  - `backend/tests/Support/SeedsCapabilityStates.php`（Add）
  - `backend/tests/Contract/PeopleOrgApiContractTest.php`
  - `backend/tests/Contract/PagePermissionCoverageTest.php`
- 风险与验证：测试 helper 只发布代码 owned 的 ACTIVE capability 状态，不授予任何 role/page/action 权限；concrete grants 的多 anchor 断言改为保留每一条，不合并；兼容 facade contract 当时只校验 action API 格式；其读取 API/菜单缺口由用户批准的 Adjustment 8 在本轮补齐。运行 Step 5 targeted matrix、Authorization feature suite（SOD 角色写入除外）、Contract suite 与 `actions:check`。

### Adjustment 8 — 编译期 API/菜单所有权合同与精确运行态门禁

- 状态：用户已在 Step 5 review 反馈中明确批准；无需再次确认。
- 原计划：`registeredResources.generated.php` 只包含页面、动作和 service action；运行态页面门禁只能按 capability 猜测页面，菜单元数据在 `RegisteredResourceCatalog` 中另有一份 37 项硬编码表。
- 新发现：
  - 页面/动作停用必须精确到 request method + normalized path；按 capability “任意页面 active”会放行 DISABLED detail/action API。
  - 生成合同缺少 registry `requiredApis` 和菜单 group/label/order/icon，导致兼容 facade 丢失读取 API、页面目录出现第二份菜单事实源。
  - service-only API（含读取服务 API）必须显式编译，不能因 capability 同时被页面使用而被历史 page/action 行阻断。
  - 页面 `required_apis` 中的辅助读取 API（例如 attendance 的 `GET /v1/time/punches` → `time.punch.read`）也可能不是页面 primary read 或 PAGE_ACTION capability；必须由生成的 exact API capability map 标记为页面 owned，否则页面停用会被绕过。
  - 运行态页面行的 `required_apis` 必须保留 registry read+write 完整清单，详情页 `menu_group` 必须来自 `detail_of` 父页面所属菜单目录。
  - wildcard 与 concrete grant 是不同授权身份，不能互相抑制；只可去重完全相同的 tuple。
  - DB-only ACTIVE capability 不得进入运行态能力集合。
- 新增修改范围：
  - `scripts/generate_action_manifest.mjs`
  - `scripts/tests/generate_action_manifest.test.mjs`
  - `frontend/src/router/registry.ts`（补齐 forbidden/not-found 的 canonical `GET /v1/me/permissions`）
  - `backend/app/Modules/IAM/Authorization/registeredResources.generated.php`（generated）
  - `docs/generated/registered-resources.json`（generated）
  - `docs/implementation/v27/resource-contract.json`（generated）
  - `backend/app/Modules/IAM/Authorization/RegisteredResourceCatalog.php`
  - `backend/app/Modules/IAM/Authorization/PageCatalogRepository.php`
  - `backend/app/Modules/IAM/Http/Middleware/RequireCapability.php`
  - `backend/app/Modules/IAM/Authorization/CapabilityAvailability.php`
  - `backend/app/Modules/IAM/Authorization/PermissionProjection.php`
  - `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php`
  - `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`
  - `backend/tests/Feature/IAM/V27PermissionProjectionTest.php`
  - `backend/tests/Feature/IAM/V27CatalogSyncTest.php`
  - `backend/tests/Feature/IAM/MeCapabilitiesWildcardTest.php`
  - `backend/tests/Feature/IAM/MePermissionsPageGrantTest.php`
  - `backend/tests/Feature/IAM/PermissionPreviewApiTest.php`
  - `backend/tests/Feature/Authorization/AuthorizationScopeTest.php`
  - `backend/tests/Feature/Reporting/ReportingTestCase.php`
  - `backend/tests/Support/PeopleTestCase.php`
  - `backend/tests/Support/LifecycleTestCase.php`
  - `backend/tests/Support/PayrollTestCase.php`
  - `backend/tests/Support/Time/TimeHttpTestCase.php`
  - `backend/tests/Contract/V27RegisteredResourceContractTest.php`
  - `backend/tests/Contract/PagePermissionCoverageTest.php`
  - `backend/tests/Contract/PeopleOrgApiContractTest.php`
- 风险与验证：
  - 生成合同新增 `menus`、`api_capabilities`、`service_apis`、page `menu_key/menu/required_apis`，registry digest 覆盖这些事实；
  - `api_capabilities` 是 OpenAPI exact operation → capability 的编译映射；页面 `required_apis` 中任何 guard capability 都参与 page-owned 判定；
  - 运行态 exact route 门禁只接受 ACTIVE 页面/动作 owner，RETIRED 永不计入；辅助页面读取 API 同样受 owner page 门禁；共享 API 至少一个 ACTIVE exact owner；service API 明确旁路页面停用；
  - 菜单目录 page_code 直接等于 generated menu key，删除硬编码菜单表；
  - wildcard expansion 与 concrete grants 均保留，仅完全相同 tuple 去重；
  - 页面/动作精确门禁要求测试 harness 发布一致的 ACTIVE capability/page baseline；受影响的 People、Lifecycle、Payroll、Time HTTP、Reporting 与 Authorization harness 均在同一 fixture 中运行 `iam:sync-catalog`，避免测试以“无页面”状态误判运行态合同。
  - 运行 generator tests、Step 5 projection/Me、V27 registered contract/parity、catalog sync、People/Platform/Payroll/Time HTTP 回归、`actions:check`、`arch:test`、Pint/PHPStan 与直接耦合 contract tests。

### Adjustment 9 — Step 11 前端共享原语与导航合同

- 状态：用户明确要求并行执行，Step 11 review 后批准直接耦合文件调整。
- 原计划：Step 11 只列共享组件、session/http、pickers 与两个测试文件。
- 新发现：`AuthApi.permissions()` 的 mock adapter 也必须产出统一 canonical projection；canonical 菜单驱动的导航需要修改 `frontend/src/router/navigation.ts` 并增加 `navigation.spec.ts` 覆盖。
- 为什么需要调整：否则 mock/legacy 路径形状与真实 `/me/permissions` 不一致，且隐藏菜单/服务端菜单无法在侧栏正确生效。
- 新增修改范围：
  - `frontend/src/mocks/adapter.ts`
  - `frontend/src/router/navigation.ts`
  - `frontend/tests/unit/navigation.spec.ts`
- 风险与验证：导航只消费投影并保持 legacy 兼容，不新增授权真值；运行 Step 11 targeted、navigation/shell/primitive 测试、typecheck、lint、build。

### Adjustment 10 — Step 6 legacy 路由安全边界

- 原计划：Step 6 的服务层重建、防提权、最后超管与 replay 修复已提交，但真实 legacy 路由仍可绕过。
- 审查发现：用户角色撤销把 role primary key 当作 `user_roles.id`；legacy role store/copy/capability、user-role assignment、direct binding create/destroy 未全部经过 actor-aware guard；`assignRole` 仍写裸 role-derived authority；snapshot 会复活空 `source_binding_key` 的旧 ROLE 行；禁用用户 rematerialize 存在删除后不重建；RoleAuthorization 双次 replay；BINDING 分配只校验类型。
- 为什么需要调整：这些是 Step 6 安全边界的直接可达入口，不修复则最后超管、anchor/field/validity ceiling 和 replay 语义仍可被绕过。
- 新增/修改范围：
  - `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php` — role-code 级最后超管检查、真实 BINDING anchor/validity、user_roles + user_role_anchors、materializer 单次 replay。
  - `backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php` — legacy create/copy/capability actor guard。
  - `backend/app/Modules/IAM/Http/Controllers/AuthorizationAdminController.php` — direct binding create/destroy actor guard 与 role-derived delete 保护。
  - `backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php` — capabilities/pages 先写后统一 materialize/replay 一次。
  - `backend/app/Modules/IAM/Models/Role.php` — 统一 `kind=PROTECTED OR code=SUPER_ADMIN` 的 protected 判定。
  - Add `backend/tests/Feature/Authorization/V27LegacyIamBoundaryTest.php`
  - Modify `backend/tests/Feature/Authorization/V27AuthorizationMaterializerTest.php`
  - Modify `backend/tests/Feature/Authorization/V27AdminProtectionTest.php`
  - Modify `backend/tests/Feature/Authorization/AuthorizationSnapshotReplayTest.php`
  - Modify `backend/tests/Feature/Authorization/SodRiskAcknowledgementTest.php`
  - Modify `backend/tests/Feature/IAM/RoleAuthorizationApiTest.php`
  - Modify `backend/tests/Feature/IAM/UserRoleAssignmentApiTest.php`
  - Modify `backend/tests/Feature/Authorization/ConcurrencyTest.php` — direct-binding actor ceiling fixture.
- 风险与验证：新增 audit/preview 与 legacy source-key repair；业务日有效性统一；BINDING 分配校验实际 anchor id 和 assignment window。运行 Step 6 required suite、coupled RoleAdmin/RolePage/UserRole/RoleAssignment/SOD tests、`arch:test`、Pint/PHPStan、`actions:check`；OpenAPI/frontend role response 与 MySQL 行锁并发实证保持 BLOCKED，交由 Step 9/12。

### Adjustment 11 — Step 7 direct-coupled persistence and contract artifacts

- 原计划：Step 7 只新增/修改页面服务、两个控制器、菜单桥、路由、OpenAPI 与两份 feature tests。
- 新发现：`iam_pages` 尚无页面说明字段；旧菜单写入测试仍断言成功；新增六个写入 operation 会改变生成资源合同、action-gap 统计、negative-test/route ledger，并使 `/v1/pages/catalog` 的旧 `iam.role.manage` 守卫与新 `iam.page.read` 语义不一致。精确 404/409/422 `data.reason` 也需要一个 IAM 内部域异常承载。
- 为什么需要调整：不补齐会留下与 Step 7 行为直接冲突的已知红灯，或让 OpenAPI、route ledger、capability audit 与生成的注册资源合同漂移。
- 新增/修改范围：
  - Add `backend/database/migrations/2026_11_30_100200_add_description_to_iam_pages.php`；同步 `IamPage` fillable（仅可编辑展示说明，不承载 route/component/read 身份）。
  - Add `backend/app/Modules/IAM/Services/PageAdminException.php`（稳定 reason + 404/409/422 status）。
  - Modify `backend/tests/Feature/Platform/MenuOverrideTest.php`、`backend/tests/Feature/IAM/GovernanceAdminValidationTest.php` — 旧菜单写改为 410 且 `menu_overrides` 不变，后者的能力 fixture 改为真实 ACTIVE capability + wildcard binding。
  - Modify `frontend/src/router/registry.ts`、`docs/generated/action-input.json` — `system-pages` 入口改 `iam.page.read`，移除三条旧菜单动作并登记六条 Step 7 页面管理动作及服务引用。
  - Modify `backend/tests/Contract/V27RegisteredResourceContractTest.php`、`backend/tests/Contract/OpenApiSchemaContractTest.php`、`backend/tests/Contract/IamOpenApiContractTest.php`、`backend/tests/Feature/IAM/SyncCapabilitiesPreservesCustomGrantsTest.php`、`backend/tests/Authorization/endpoint_matrix.php`、`docs/audit/2026-11-25-v11-legacy-routes.md`、`docs/audit/2026-11-26-v2-action-gaps.json`、`scripts/audit_action_manifest.mjs`、`scripts/generate_action_manifest.mjs` — 新路由/生成资源/负向矩阵/current counts/410 no-2xx contract；同时补齐既有 `GET /v1/travel/requests/{id}` 缺失的 kernel ledger 行（该缺口由 contract gate 暴露）。
  - Regenerate tracked page-action and registered-resource artifacts (`docs/generated/*`, `backend/.../pageActions.generated.php`, `registeredResources.generated.php`, `frontend/src/generated/pageActions.ts`, `docs/implementation/v27/*`) from the route/OpenAPI changes.
- 风险与验证：不新增 Step 8 权限关系 API、不恢复菜单覆写、不改变既有业务路由；运行 Step 7 targeted tests、`capability:audit`、OpenAPI lint/validate、`actions:check`、`page-components:check`、`arch:test`、Pint/PHPStan 与 `git diff --check`。全量 `gate:all` 仍标记 NOT RUN。

### Adjustment 12 — Step 7 review remediation: directory provenance, subtree protection and canonical sync preview

- 状态：用户已在 Step 7 review 后明确要求修复，并预先批准必要调整。
- 新增/修改范围：
  - Add `backend/database/migrations/2026_11_30_100300_add_origin_to_iam_pages.php`（forward-only，`CATALOG`/`MANUAL` provenance；API 目录为 `MANUAL`）；同步 `IamPage` fillable/constant/schema test。
  - Modify `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php` — 提取并公开结构化 preview，dry-run、PageAdminService 与 apply 共用同一 planner/diff；目录计划仅更新/退役 `CATALOG` 节点，并保护含受保护页面的同步祖先。
  - Modify `backend/app/Modules/IAM/Services/PageAdminService.php` — 目录 DRAFT→ACTIVE 发布、活动父链校验、受保护子树生命周期/reparent 拒绝、action capability/identity drift 对账，以及 sync 改用 command preview。
  - Modify `backend/tests/Feature/IAM/V27PageAdminApiTest.php`、`backend/tests/Feature/IAM/V27CatalogSyncTest.php`、`backend/tests/Feature/IAM/V27IamSchemaTest.php` — synced protected ancestor、API directory publish、MANUAL preservation、inactive-parent PATCH、dry-run/apply parity、changed-capability 与 migration schema 覆盖；测试 fixture 只发布 page-admin recovery surface。
- 不新增范围：不实现页面管理 UI（Step 12 deferred）、不修改 Step 6 auth/role 文件、不改变业务算法或既有路由/OpenAPI operation。
- 风险与验证：运行 Step 7 exact tests、coupled sync/catalog/contract/page-component suites、OpenAPI validate/check、actions、typecheck、Pint、PHPStan、capability:audit、arch:test 与 `git diff --check`；全量 `gate:all` 仍标记 **NOT RUN**。

### Adjustment 13 — Step 6 authority materialization and legacy security boundary

- 状态：用户预先批准并行执行与必要范围调整；Step 6 review 最终 Approved。
- 原计划：Step 6 只修改 materializer、anchor coverage、snapshot、admin guard、RoleAdminService/RolePageService 与四组测试。
- 新发现：真实 legacy 路由仍可绕过 ceiling/last-superadmin；用户角色分配写裸 binding；snapshot 复制旧 ROLE 行会复活失效能力；disabled 用户重建/启用、双 replay、manual source key、历史删除与 BINDING 参数长度也需要收口；snapshot 与 materializer 必须共享同一角色授权投影。
- 为什么需要调整：这些都是 Step 6 单一授权写路径与最后超管不变量的直接安全边界，不在后续 UI/API Step 前修复会留下可提权或授权丢失路径。
- 新增/修改范围：
  - Add `backend/app/Shared/Authorization/RoleAuthorityPlanner.php`、`backend/app/Shared/Authorization/RoleAuthoritySource.php`、`backend/app/Modules/IAM/Services/RoleAssignmentRevalidationHook.php`
  - Modify `AuthorizationSnapshot.php`、`AuthorizationMaterializer.php`、`AdminProtectionGuard.php`、`AnchorCoverageService.php`
  - Modify `UserAdminController.php`、`RoleAdminController.php`、`AuthorizationAdminController.php`、`RoleAuthorizationController.php`、`RolePageController.php`、`RoleAdminService.php`、`RolePageService.php`、`Role.php`
  - Add/Modify `V27LegacyIamBoundaryTest.php`、`V27AuthorizationMaterializerTest.php`、`V27AdminProtectionTest.php`、`AuthorizationSnapshotReplayTest.php`、`SodRiskAcknowledgementTest.php`、角色/用户授权 API 测试与 binding fixtures
- 风险与验证：ROLE authority 只由 `RoleAuthorityPlanner` 从当前角色定义/有效 user_role/anchor 生成；snapshot 不复制持久化 ROLE 行；manual/direct/history、disabled/enable、exactly-once replay、actual anchor/validity、reserved role code 与 wildcard provenance 均有负向测试。运行 Step 6 exact/coupled/whole Authorization、arch:test、capability:audit、actions:check、Pint/PHPStan、diff check。
- 明确 BLOCKED：MySQL 真实并发锁交错证据、COMPANY 持有者下 CASE/PAYROLL 独立存在性（Shared contract 限制）、OpenAPI/frontend 角色响应迁移（Step 9/12）。

### Adjustment 13a — Step 7 re-review: atomic catalog apply, retirement safety and origin backfill

- 状态：Step 7 re-review 后按用户指示执行；UI 仍交 Step 12。
- 新增/修改范围：
  - `SyncCatalogCommand` 增加事务内 `publish(expectedCatalogVersion, reason, actorUserId)`：锁定并复核 `PUBLISHED` revision，在同一事务内重建 apply plan；CLI apply 与 PageAdmin sync 共用；dry-run preview 保持只读。
  - Step 7 sync 增加 stale-version/并发写入回归，要求 409 且无 catalog/page/action/audit 写入。
  - 目录/页面退役前检查受保护节点及模拟 reparent 后的子树；compiled menu key 变化时先把受影响页面原子迁移到新目录，并将新保护祖先置为 ACTIVE。
  - `100300_add_origin_to_iam_pages` 对 pre-origin API 目录按 `node_type=DIRECTORY AND created_by IS NOT NULL` 回填 `MANUAL`；增加 pre-origin schema upgrade + sync preservation 测试。
  - 页面列表的 descendant 扫描增加 visited set 与 per-list subtree cache；增加 malformed direct parent cycle 测试。
  - Tests: `V27CatalogSyncTest`, `V27PageAdminApiTest`, `V27IamSchemaTest`。
- 验证：运行 Step 7 exact/coupled/contract/OpenAPI/actions/page-components/typecheck/Pint/PHPStan/arch/capability/diff；full `gate:all` 仍为 **NOT RUN**。

### Adjustment 14 — Step 7 third review: shared catalog lock, MANUAL repair target and cycle rendering

- 状态：Step 7 third review 后按用户指示执行；UI 仍交 Step 12。
- 新增/修改范围：
  - Add `backend/app/Modules/IAM/Services/CatalogPublicationLock.php`，使用 cache lock 序列化 first publication、CLI/API catalog apply 及全部 PageAdmin 写命令；PageAdminService 内统一为 lock→PUBLISHED revision→page。
  - Step 7 tests 增加 held-lock seam（页面写与 sync 共用同一锁）、stale conflict 409/no-write、MANUAL menu-key repair target 的 atomic state promotion、cycle tree payload 覆盖。
  - `SyncCatalogCommand` apply 对 MANUAL repair target 仅更新 `state=ACTIVE`，保留 name/order/icon/visibility；cycle members 在 `tree()` 中作为 roots 输出。
- 验证：运行 Step7 exact/coupled/full Contract/OpenAPI/actions/page-components/typecheck/Pint/PHPStan/arch/capability/diff；full `gate:all` 仍为 **NOT RUN**。

### Adjustment 15 — Step 8 direct-coupled services, generated resources and contract tests

- 状态：用户已预先批准本 Step 的必要 Plan Adjustment，要求记录后继续。
- 原计划：Step 8 只新增/修改两个服务、两个控制器、`AuthorizationAdminController`、路由、OpenAPI 与两份 feature tests。
- 新发现：
  - `system-permissions` 页面按计划在 Step 12 才进入 `PAGE_REGISTRY`，因此 Step 8 的七个 capability-guarded 写 operation 必须登记为显式 `SERVICE_ACTION` 写缺口，不能伪造页面动作。
  - 新 operation 会改变 canonical/historical OpenAPI、generated registered-resource 合同、action disposition、negative-test matrix 与 legacy route ledger。
  - “角色页面树只展示可授权业务页面”要求运行态角色页面 catalog 排除 `login/forbidden/not-found/workspace/account`，同时保留 `/me`、菜单和会话的运行时可达性。
  - Step 6 已移除 `roles.is_template`；Step 8 读取角色列表和角色页面关系时必须使用 `kind`/`status`/`protected`/`version`，并让既有并发授权测试改用业务页面而非 base route。
- 为什么需要调整：不补齐会让 Step 8 的路由/OpenAPI/生成资源/route ledger 漂移，或让数据库字段/角色模型语义停留在已删除的 `is_template` 双轨上。
- 新增/修改范围：
  - Modify `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php`、`backend/app/Modules/IAM/Services/RolePageService.php` — 提供并强制可授权业务页面集合，排除 base/public/account 入口。
  - Modify `backend/tests/Contract/V27RegisteredResourceContractTest.php`、`backend/tests/Contract/IamOpenApiContractTest.php`、`backend/tests/Authorization/endpoint_matrix.php`、`backend/tests/Feature/IAM/RoleAuthorizationConcurrencyTest.php` — 同步 92 service actions / 92 write gaps / 250 disposition rows，补齐 Step 8 负向矩阵，并把 base route fixture 改为业务页面。
  - Modify `docs/audit/2026-11-26-v2-action-gaps.json`、`docs/audit/2026-11-25-v11-legacy-routes.md`、`scripts/audit_action_manifest.mjs`、`scripts/generate_action_manifest.mjs`、`scripts/tests/audit_action_manifest.test.mjs` — 登记七个 service action 写缺口、kernel ledger 行与 current counts。
  - Regenerate `docs/generated/registered-resources.json`、`backend/app/Modules/IAM/Authorization/registeredResources.generated.php`、`docs/implementation/v27/resource-contract.json`、`docs/implementation/v27/action-disposition.csv`、`frontend/src/generated/api.ts`。
- 风险与验证：不新增 `system-permissions` 页面动作，不改变 Step 9 角色写事务，不恢复 base route 作为 role grant 选项；运行 Step 8 targeted tests、generated action/resource tests、`actions:check`、OpenAPI lint/validate/check、`capability:audit`、`arch:test`、Pint/PHPStan、typecheck/lint 与 `git diff --check`。全量 `gate:all`/E2E 标记 NOT RUN。

### Adjustment 15a — Step 8 coupled role-authorization fixture

- 状态：用户于 2026-12-01 明确批准本项调整后继续。
- 原计划/已批准范围：Step 8 已更新 `RoleAuthorizationConcurrencyTest` 使用可授权业务页，但 Step 8 影响清单遗漏同样提交 `workspace`/`account` 旧基础页面的 API fixture。
- 新发现：Step 8 的角色授权树现只允许业务页面；`RoleAuthorizationApiTest::test_atomic_role_authorization_bumps_each_member_generation_once` 因提交 `workspace`、`account` 返回 422，与测试所验证的“单次 authorization replay”无关。
- 为什么需要调整：保持生产角色页限制不变，同时让被直接耦合的测试仍验证版本递增；不得为了旧夹具放宽产品页面边界。
- 新增修改范围：Modify `backend/tests/Feature/IAM/RoleAuthorizationApiTest.php`，将该用例页面 fixture 改为 `hr-employees` 与 `hr-departments`。
- 验证：修改后单例测试 1/1、6 assertions 通过；Step 8 coupled suite 80/80、1,480 assertions 通过。

### Adjustment 16a — Step 12 direct-coupled role page assignments and contract counts

- 状态：用户已明确要求按已批准计划推荐方案继续；本调整限于 Step 12 新增页面的直接消费者，不改角色授权业务写路径。
- 原批准范围：Adjustment 16 允许 Step 12 前端、生成器、页面统计、action/source 与直接耦合测试/生成合同更新；原文未列后端角色页面静态分配和 PHP count contract tests。
- 新发现：`system-permissions` 已按编译注册合同作为 governance 页面注册并绑定 `iam.permission.read`，但现有 `RolePageAssignmentCatalog` 对 `SYSTEM_ADMIN` 使用的显式页面 grant 不含该 page_code；该角色即使拥有读取 capability 仍没有页面访问授权。只授 capability 会违反 capability×page grant 双重门禁。Step 12 生成合同由 37→38 页、250→251 disposition 后，直接断言旧数字的 PHP resource/page-coverage contracts 也必然失败。组件审计中的 AccountSecurityView shared allowlist 是无真实共享关系的过期例外，必须保留真实空例外集。
- 为什么需要调整：页面新增与已有授权 preset、合同消费者必须一起维护；不能通过 capability-only 逻辑绕过 role_pages，也不能跳过旧断言测试。
- 新增/修改范围：Modify `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`，仅为现有 `SYSTEM_ADMIN` 页面 grant 列表补入 `system-permissions`，不改变 SUPER_ADMIN 保护/普通角色可编辑语义、角色写事务或 Step 13/14 UI；Modify `backend/tests/Contract/V27RegisteredResourceContractTest.php`、`backend/tests/Contract/PagePermissionCoverageTest.php` 等经同源 autoload 证实直接受 38 页/251 disposition 影响的 fixture；Modify `scripts/audit_page_components_lib.mjs` 保持无共享页面组件例外。
- 测试环境约束：当前 `backend/vendor` 是指向主工作目录的 symlink，可能导致测试进程加载错误 checkout 的 `App` 类。必须先确保隔离工作树 PHP autoload 指向本工作树，再将代码回归与 contract fixtures 失败归因；混合 checkout 测试输出只记 BLOCKED/不确定，不按它修改 unrelated semantics。
- 验证：使用本工作树同源 autoload 运行 38 页/251 disposition resource contracts、角色页面分配测试、Step 12 targeted Vitest/navigation/shell、`actions:check`、`page-model:check`、`page-components:check`、typecheck/lint/build；完整 `gate:all`、E2E 和视觉黄金基线标记 NOT RUN。

### Adjustment 15b — Step 8 review: compiled protection sync, inactive grants and shared page-relation preview

- 状态：Step 8 独立审查发现后按用户“按推荐执行、后续无需逐项询问”的指示处理。
- 原批准范围：Adjustment 15 列出新服务/控制器、授权树页面过滤、生成资源/合同测试和生成物，但未明确列出编译能力保护标记、目录同步保护字段、新授权 grant 状态拒绝，以及页面 preview 与写侧共享校验。
- 新发现：受保护恢复能力必须同时由编译定义、目录同步和写命令锁内校验维护，否则仅靠 DB 标记可被绕过；角色授权保存必须拒绝 DISABLED/RETIRED capability；权限反查在页面已发布时只能使用 `iam_page_actions` 的 ACTIVE 关系，不能继续把编译动作显示为 PUBLISHED；页面影响预览必须复用写服务的 action/read 校验和 orphan 计算，才能报告与写入一致的阻断和受影响角色/用户。
- 新增/修改范围：`backend/app/Modules/IAM/Authorization/CapabilityCatalog.php` 的恢复治理能力 `protected` 定义；`backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php` 的 `protected` 同步字段；`backend/app/Modules/IAM/Services/RoleAdminService.php` 的非 ACTIVE capability grant 拒绝；`backend/app/Modules/IAM/Services/PermissionAdminService.php` 的已发布关系反查；`backend/app/Modules/IAM/Services/PagePermissionService.php` 与 `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php` 的只读预览共享校验；相应的 `V27PermissionAdminApiTest.php`、`V27PagePermissionApiTest.php`、`V27CapabilityCatalogTest.php` 回归（后者显式区分 recovery-governance 保护集与仍可授权的生命周期能力）。
- 风险与验证：不改变角色写事务语义，不在预览中写入，不恢复 base/public 页面 grant；预览校验与写侧共享同一 service 逻辑。运行 Step 8 exact/coupled suite、contract/OpenAPI/actions、capability:audit、arch:test、Pint/PHPStan、typecheck/lint 与 `git diff --check`；完整 `gate:all`/E2E 仍标记 NOT RUN。
### Adjustment 15c — Step 8 preview parity, orphan versioning and persistent page-action relations

- 状态：Step 8 第二轮审查发现后按用户指示在隔离 worktree 修复；本调整只覆盖 Step 8 直接耦合文件，不进入 Step 9 role lifecycle、Step 10 user-role UI 或业务算法/薪资。
- 原计划/已批准范围：Step 8 的 `AuthorizationPreviewController` 只依赖路由 `iam.permission.read` guard，ROLE/USER preview 也随之暴露 grant 明细；页面关系 preview 已复用部分关系校验，但 ROLE/USER preview 未完全复用写侧 assignable page、actor ceiling、last-super-admin、SOD 与 assignment window 规则；PERMISSION preview 只覆盖 state lifecycle。
- 新发现：
  - `POST /v1/system/authorization/preview-change` 必须保留基础 route guard，同时在 controller 按 `change_type` 用现有 `Authorizer::permits` 以 principal 与 company business date 二次授权：PAGE `iam.page.read`（动作/read relation 还需 `iam.permission.read`）、PERMISSION `iam.permission.read`、ROLE `iam.role.read`/`iam.role.manage`、USER `iam.user.read`；仅有 `iam.permission.read` 不得读取 ROLE/USER grant 明细。
  - ROLE preview 必须与写侧共享 assignable/published page 规则、`AdminProtectionGuard::assertRoleGrantListAllowed` actor ceiling，并用 `PageActionCatalog` 要求 action capability 属于已选页面或注册 service action；USER preview 必须复用 role ACTIVE/expiry、assignment validity/anchor resolution、last-super-admin、SOD 与 actor-ceiling 只读校验，避免 preview 无 blocker 而写入 403/422。
  - PERMISSION preview 需返回 metadata diff，并把 `code/resource/actions/anchor_types/field_profile_max/risk/registry_ref` 等代码所有字段报告为 `CAPABILITY_IDENTITY_IMMUTABLE` blocker。
  - `PagePermissionService::removeOrphans` 在同一事务删除 `role_capabilities` 后未锁定并递增受影响 `roles.version`/`updated_at`，旧 `expected_version` 仍可能覆盖清理结果；清理必须使角色授权 save 返回 409 且不能恢复 grant。
  - `PageAdminService::publish` 与 `SyncCatalogCommand` 会在 republish/sync 时把管理员通过 page replace 删除的 compiled page action 静默重建；首次创建/首次发布且 page version==1 且没有任何 action rows 时允许 materialize，一旦已有配置（version>1 或存在任意 action rows，含 RETIRED）只能保留当前 DB relations。
  - `PagePermissionService::removalImpact` 的 affected user 统计未限定 `state=ACTIVE`、`revoked_at IS NULL` 与有效业务日期窗口，和 permission/page impact 及 materializer 的有效用户口径不一致。
  - `V27PagePermissionApiTest` 新增 `collect()` 调用触发 PHPStan 泛型推断失败，需要显式数组形状或 typed loop。
- 为什么需要调整：预览与写入的授权/校验不一致会让只读接口泄露 ROLE/USER grant 明细或承诺可写，orphan cleanup 的无版本变更会让并发保存恢复已撤销权限，catalog republish 会违背管理员显式页面动作缩减，影响统计则会产生错误用户数。以上均为 Step 8 页面/权限关系、preview 与授权清理的直接安全边界。
- 新增/修改范围：
  - Modify `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php` — dynamic secondary Authorizer checks；ROLE/USER/PERMISSION preview parity、blockers 与 metadata diff；必要的只读 helper。
  - Modify `backend/app/Modules/IAM/Services/PagePermissionService.php` — effective affected users；same-transaction role locks/version/updated_at bump before orphan grant deletion/rebuild；必要的只读关系校验复用。
  - Modify `backend/app/Modules/IAM/Services/PermissionAdminService.php` — 复用不可变字段集合给 preview identity blockers（如需）。
  - Modify `backend/app/Modules/IAM/Services/PageAdminService.php`、`backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php` — configured page action relation preservation without missing-action rematerialization。
  - Modify 直接耦合 tests：`V27PagePermissionApiTest.php`、`V27PermissionAdminApiTest.php`、`V27PageAdminApiTest.php`、`V27CatalogSyncTest.php`、`V27CapabilityCatalogTest.php`（仅必要回归与 PHPStan typed fixture）。
  - 不改 OpenAPI intent；如需 response 新字段，沿用已有 object `additionalProperties`。若需上述清单之外文件，先停止并报告。
- 风险与验证：不改变 Step 9 role lifecycle 写事务、不改变 Step 10 user-role UI 或业务算法/薪资；preview 保持零业务写入；首次发布 materialization 与后续 DB relation preservation 明确分层。运行 Step 8 exact/coupled suite、contract suites、相关 page-admin/catalog-sync tests、`capability:audit`、`arch:test`、`pnpm actions:check`、OpenAPI lint/validate/check、targeted Pint/PHPStan（含上述 tests）与 `git diff --check`；完整 `gate:all`/Playwright 标记 NOT RUN。

### Adjustment 16b — Step 6 archived branch records (imported during branch consolidation)

- 状态：由 `v27-step6-auth` 分支既有提交记录导入；编号重排以避免与集成分支 Adjustment 16/16a 冲突，未改变任何实现。
- 原计划：Step 6 只修改 `RoleAdminService`、`RolePageService`，并更新 AdminProtection/Snapshot replay 两组测试。
- 新发现（存档）：`AuthorizationAdminController::roles()` 曾按已删除的 `roles.is_template` 排序并读取该字段；RoleAdmin/RolePage 现有 API 测试仍以旧 template 语义和未 seed 的预置角色为 fixture。修复方式为角色列表改读 `kind/status/protected` 并由 `roleRow()` 统一输出，不新增 Step 7+ 路由或 UI。
- 安全边界（存档）：legacy 路由仍可绕过 Step 6 服务层重建。修复覆盖用户角色撤销主键误用、legacy role store/copy/capability、user-role 分配、direct binding create/destroy 的 actor-aware guard，`assignRole` 改走 materializer，snapshot 不再复活空 `source_binding_key` 的 ROLE 行，禁用用户 rematerialize 删除后重建，RoleAuthorization 仅 replay 一次，BINDING 分配校验真实 anchor 与有效期。
- 直接耦合范围（存档）：`UserAdminController`、`RoleAdminController`、`AuthorizationAdminController`、`RoleAuthorizationController`、`Role` 模型、`V27LegacyIamBoundaryTest`、`V27AuthorizationMaterializerTest`、`V27AdminProtectionTest`、`AuthorizationSnapshotReplayTest`、`SodRiskAcknowledgementTest`、`RoleAuthorizationApiTest`、`UserRoleAssignmentApiTest`、`ConcurrencyTest`。
- 风险与验证（存档）：新增 audit/preview 与 legacy source-key repair；业务日有效性统一；BINDING 校验真实 anchor id 与 assignment window。当时记录运行 Step 6 required suite、coupled RoleAdmin/RolePage/UserRole/RoleAssignment/SOD tests、`arch:test`、Pint/PHPStan、`actions:check`；OpenAPI/frontend role response 与 MySQL 行锁并发实证标记 BLOCKED，交由 Step 9/12。
- 集成结论：上述实现已全部包含在当前集成分支中；本次合并仅补充历史记录，未重复应用补丁。

### Adjustment 16c — Step 9 direct-coupled role lifecycle, references and generated contracts

- 状态：用户已预先批准本 Step 的必要 Plan Adjustment，要求记录后继续。
- 原计划：Step 9 修改两个角色服务、三个角色控制器、`AuthorizationAdminController`、路由、OpenAPI 和四组角色测试。
- 新发现：
  - `roles.is_template` 已从 schema 删除，但角色列表响应仍输出兼容字段；Step 9 必须从响应和 OpenAPI 中移除，并同步直接耦合的 Step 8/角色列表 fixture。
  - 角色 delete 的 Workflow/Lifecycle/Engagement 引用当前没有可用的 module contract；不能由 IAM 直查他模块表。需要各 owning module 暴露只读 `RoleReferenceDirectory` contract。
  - 新增 disable/activate 写 operation 会改变 generated service actions、write-gap 计数、action disposition、negative-test matrix，并需要重新生成合同和 canonical OpenAPI TypeScript 类型。
  - 为保持既有页面动作合同不漂移，Step 9 保留现有 `/v1/roles/{id}...` 路径参数名和既有 `iam.role.manage` capability；`{id}` 值按 role code 解释。新 endpoint 仍使用受保护的 capability middleware。
- 新增/修改范围：
  - Add `RoleAuthorizationService`；Modify `RoleAdminService`/`RolePageService`、三个角色控制器和 `AuthorizationAdminController`，使授权保存只有一条事务写路径。
  - Add `WorkflowRoleReferences` / `LifecycleRoleReferences` / `EngagementRoleReferences` contracts and module-owned implementations; bind in each module provider for delete reference checks.
  - Modify `RoleAdminTest`、`RoleAdminWriteTest`、`RolePagesApiTest`、`RolePagesTest`、`RoleAuthorizationApiTest`、`RoleAuthorizationConcurrencyTest`、`V27PermissionAdminApiTest`、`V27LegacyIamBoundaryTest` and add `V27RoleAdminApiTest`.
  - Modify `docs/openapi/openapi.yaml`, `docs/openapi/iam.yaml`, negative-test matrix, action disposition/gap ledger, generated registered-resource/page-action artifacts and `frontend/src/generated/api.ts` (generated only; no handwritten frontend/UI, Step 7/8 page/permission implementation, or Step 10 user-role UI files).
- 风险与验证：保留旧路径/动作 capability 以兼容当前 UI，只退役旧拆分写行为；运行 Step 9 exact tests、coupled role/user/authorization/contract tests、`arch:test`、`capability:audit`、`pnpm actions:check`、OpenAPI lint/validate/check、targeted Pint/PHPStan 与 `git diff --check`。全量 `gate:all`/E2E 标记 NOT RUN；若 Step 6/10 文件仍残留 `is_template`，只记录 BLOCKED 给 owning Step。

## Plan Adjustment

- **Step 11 — 2026-11-30:** Added `frontend/src/mocks/adapter.ts` to the directly coupled scope. `AuthApi.permissions()` now returns the required unified V2.7 projection, so the mock adapter must construct the same canonical `catalog_version`, `accessible_pages`, `page_actions`, `grants`, `action_codes` and compatibility fields instead of the legacy shape. This remains a transport/projection fixture change only; it adds no authorization decision, page, route or backend behaviour.
## Plan Adjustment — Step 11 Review Follow-up

- **Step 11 follow-up — 2026-11-30:** Added `frontend/src/router/navigation.ts` and `frontend/tests/unit/navigation.spec.ts` to the directly coupled scope. Review requires the sidebar to consume the canonical mixed directory/page menu projection while hidden pages remain deep-linkable, plus a navigation-level mixed-node/order test. Legacy `visibleNavigation` fallback remains unchanged for callers without a canonical projection. No new authorization source or page registry was introduced.

### Adjustment 16d — Step 12 direct-coupled frontend, generator and page-count artifacts

- 状态：用户已预先批准 Step 12 的必要 Plan Adjustment，要求记录后继续。
- 原计划：Step 12 只新增/修改四个 Vue 组件、页面 barrel、registry、`PAGE_COMPONENTS` 与六个前端测试文件；registry 计数、生成器和 action source 假定不变。
- 新发现：
  - 页面/动作合同是生成的：`system-permissions` 和 `system.pages.configure-permissions` 必须进入 `docs/generated/action-input.json`，否则 registry 动作无法编译，`actions:check` 会因 source/generated 漂移失败。
  - 页面数 37→38 同时被 `scripts/v23-page-count.json`、`scripts/audit_page_components_lib.mjs` 与生成器/审计测试固定；不更新会得到“registry entries=38, expected 37”或 pinned 155/37 的假失败。
  - `system-permissions` 原被登记为 pending page gap/read-only workbench；页面落地后必须改为 writable 并补齐五个动作，否则动作缺口与页面合同互相矛盾。
  - 平台页组件 gate 仍保留历史 AccountSecurityView 共享白名单断言；实际 allowlist 已在 V2.6 折叠后为空，直接耦合测试需要与真实 gate 同步。
  - `gapMarkers.spec.ts` 与 `navigation.spec.ts` 对新增第 38 个菜单页、K11 cluster metadata 有固定断言。
- 为什么需要调整：这些是同一“38 页/页面管理/权限管理”合同的直接生成物与计数真值；手工绕过会让 route、action、registry 和测试产生第二套事实源。
- 新增/修改范围：
  - `docs/generated/action-input.json`、`docs/generated/page-actions.json`、`docs/generated/registered-resources.json`、`docs/implementation/v27/resource-contract.json`、`docs/implementation/v27/action-disposition.csv`、`docs/audit/2026-11-26-v2-action-gaps.json`。
  - `backend/app/Modules/IAM/Authorization/pageActions.generated.php`、`registeredResources.generated.php`、`frontend/src/generated/pageActions.ts`（仅由现有生成器重写，不手改）。
  - `scripts/generate_action_manifest.mjs`、`scripts/audit_action_manifest.mjs`、`scripts/audit_page_components_lib.mjs`、`scripts/generate_route_disposition.mjs`、`scripts/lib/clusterMembership.mjs`、`scripts/v23-page-count.json`。
  - `scripts/tests/audit_action_manifest.test.mjs`、`scripts/tests/audit_page_components.test.mjs`、`scripts/tests/generate_action_manifest.test.mjs`。
  - `frontend/tests/unit/gapMarkers.spec.ts`、`frontend/tests/unit/pageComponentUniqueness.spec.ts`、`frontend/tests/unit/platformPages.spec.ts`。
  - `docs/superpowers/plans/2026-11-30-v27-iam-permission-remediation-implementation-plan.md`（本记录）。
- 风险与验证：不修改后端 PHP 业务代码或 Step 13/14 角色/用户页面，只更新 registry 合同所需的生成物/计数/allowed metadata；后端仅由现有生成器写 `pageActions.generated.php` 与 `registeredResources.generated.php`。运行 Step 12 targeted suites、navigation/shell、`actions:check`、`page-model:check`、`page-components:check`、typecheck、lint、`VITE_API_MODE=http` build；全量 `gate:all` 与 Playwright 标记 **NOT RUN**。

### Adjustment 16e — Step 12 direct-coupled role page assignments and contract counts

- 状态：用户已明确要求按已批准计划推荐方案继续；本调整限于 Step 12 新增页面的直接消费者，不改角色授权业务写路径。
- 原批准范围：Adjustment 16 允许 Step 12 前端、生成器、页面统计、action/source 与直接耦合测试/生成合同更新；原文未列后端角色页面静态分配和 PHP count contract tests。
- 新发现：`system-permissions` 已按编译注册合同作为 governance 页面注册并绑定 `iam.permission.read`，但现有 `RolePageAssignmentCatalog` 对 `SYSTEM_ADMIN` 使用的显式页面 grant 不含该 page_code；该角色即使拥有读取 capability 仍没有页面访问授权。只授 capability 会违反 capability×page grant 双重门禁。Step 12 生成合同由 37→38 页、250→251 disposition 后，直接断言旧数字的 PHP resource/page-coverage contracts 也必然失败。组件审计中的 AccountSecurityView shared allowlist 是无真实共享关系的过期例外，必须保留真实空例外集。
- 为什么需要调整：页面新增与已有授权 preset、合同消费者必须一起维护；不能通过 capability-only 逻辑绕过 role_pages，也不能跳过旧断言测试。
- 新增/修改范围：Modify `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`，仅为现有 `SYSTEM_ADMIN` 页面 grant 列表补入 `system-permissions`，不改变 SUPER_ADMIN 保护/普通角色可编辑语义、角色写事务或 Step 13/14 UI；Modify `backend/tests/Contract/V27RegisteredResourceContractTest.php`、`backend/tests/Contract/PagePermissionCoverageTest.php` 等经同源 autoload 证实直接受 38 页/251 disposition 影响的 fixture；Modify `scripts/audit_page_components_lib.mjs` 保持无共享页面组件例外。
- 测试环境约束：当前 `backend/vendor` 是指向主工作目录的 symlink，可能导致测试进程加载错误 checkout 的 `App` 类。必须先确保隔离工作树 PHP autoload 指向本工作树，再将代码回归与 contract fixtures 失败归因；混合 checkout 测试输出只记 BLOCKED/不确定，不按它修改 unrelated semantics。
- 验证：使用本工作树同源 autoload 运行 38 页/251 disposition resource contracts、角色页面分配测试、Step 12 targeted Vitest/navigation/shell、`actions:check`、`page-model:check`、`page-components:check`、typecheck/lint/build；完整 `gate:all`、E2E 和视觉黄金基线标记 NOT RUN。
