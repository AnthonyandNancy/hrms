# V2.7 页面与权限修订实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal** 管理员从当前节点的权限列表维护前端业务权限，在角色树按父子联动授予和撤销，并随菜单和业务控件变更维护种子。

**Architecture** 代码登记真实控件，现有 IAM 发布控件配置和菜单。角色树把父节点动作展开为当前的明确页面和精确操作，由原子 PUT 保存。IAM 从有效选择计算祖先入口，侧栏与 SPA 共同使用会话投影，业务请求由现有服务端规则校验。

**Tech Stack** Vue 3、TypeScript、Pinia、Element Plus、Laravel、PHP 8.4、OpenAPI 3.1、MySQL 8.4、Vitest、PHPUnit、Playwright。

**Spec** [缺陷报告与修订方案](../specs/2026-12-05-v27-page-permission-gap-report.md) · [菜单种子候选](../evidence/2026-12-05-v27-iam-menu-seed-candidate.json)

**状态** 2026-12-05 按首次上线场景修订，待产品确认。审计基线 `main@6bf2dd35`。确认后按 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 执行。

## 全局约束

- 遵循仓库规则 1–22、ADR-0041、ADR-0042、ADR-0045、ADR-0047 和 [UI 规范](../../05-ui-guidelines.md)。用 ADR-0048 记录本次确认的目录入口和发布规则。
- 节点权限列表使用 `PageShell` 与 `DataTable`，增删改查使用 `FormDialog`、`BusinessForm`、`BusinessField` 和既有确认组件。角色授权沿用 `FormDrawer`。Vue 3、Element Plus 与项目 token 为实现口径，SoybeanAdmin 用于参考树表密度和排列。
- 可配置对象来自实际前端业务按钮、Tab、区块、行操作、批量操作、导入、导出、业务快捷入口。通用布局、分页、排序和折叠作为基础设施登记盘点结论。
- IAM 拥有目录、投影和角色授权写入。前端角色编辑保存具体页面和精确操作。`/v1` 执行现有能力、范围、字段、MFA 和职责分离校验。
- 首次上线用最终种子在空库初始化。应用、测试调用和 OpenAPI 同步采用最终合同。以新建角色、安装预置角色和合成用户验收。
- 变更按前向匿名迁移、合成数据及 OpenAPI/注册路由/负测/页面动作/生成物同批次执行。`CatalogPublicationLock` 取锁顺序为缓存发布锁 → DB 事务与守卫行 → 当前目录 revision → 涉及的目录、角色和用户行。按 ADR-0045 保持同类行获取顺序稳定，再校验、写入和审计。
- V2.7 验收使用受影响门禁与最小真实闭环。结果逐项记 PASS、FAIL 或 NOT RUN，合成浏览器及内存数据库的结果标明环境。

## 主要接口

| 路径或类型 | 修订合同 |
| --- | --- |
| `GET /v1/roles/{id}/authorization` | 返回 `role_code`、`version`、`catalog_version`、`pages`（详情数组）、`page_codes`（显式页面键）、`grants` 和完整 `ui_permissions: [{ permission_key, operations: string[] }]`，无选择返回空数组。 |
| 同一路径 PUT | 必填 `expected_version`、`catalog_version`、`pages` 和 `ui_permissions`。`pages` 是显式页面键数组，`ui_permissions` 是完整精确选择数组，空数组清除该类型的选择。业务授权发送这些字段，技术能力编辑使用当前完整选择加 `capabilities`。 |
| `GET /v1/pages/catalog` | 提供同一 `catalog_version` 下的 `ui_nodes`，与页面元数据一并返回。每项含 `page_code, node_type, parent_code, detail_of, logical_menu_code, name_zh, sort_order, menu_visible, effective_state, grantable_page, ui_permissions, entry_permission`。`ui_permissions` 返回权限项与操作的中文标签、精确配对和 `grantable`。`entry_permission` 指向该节点可授的目录入口配对 `{permission_key, operation_key}`，其余为 `null`。`logical_menu_code` 取登记的逻辑菜单身份或 `null`。 |
| `GET /v1/system/pages/{pageCode}/ui-permissions` | 返回 `page_code, name_zh, node_type, node_state, catalog_version, permissions`。目录由同一页面键标识。权限项含 `permission_key, label, kind, responsibility, sort_order, configured`，操作含 `operation_key, label, configured, publication_state, role_usage_count`。编辑依据 `configured` 保留草稿节点已配置的操作，角色树依据发布资格。已知草稿、已发布和已停用节点可编辑，已退休节点只读。 |
| 同一路径 PUT | `expected_version` 和 `catalog_version` 都使用读回的目录版本。使用 `permissions: [{permission_key, label, responsibility, sort_order, operations: [{operation_key, label}]}]` 全量替换该节点配置，附 `reason` 和需要时的 `impact_hash`。空数组清除此节点配置。 |
| `POST /v1/system/authorization/preview-change` | 复用现有只读路由，新增 `change_type: UI_PERMISSION`，`target.page_code`，`proposed.permissions`，`catalog_version`。返回撤销的项目中文名、操作、受影响角色数、`impact_hash`。角色名称按角色读取授权展示。服务端校验 `iam.permission.read` 与 `iam.page.bind-permission`。 |
| `RoleTreeDraft` | `{ pages: string[]; ui_permissions: Array<{ permission_key: string; operations: string[] }> }`。这是角色具体选择的快照。完整 `ui_nodes` 决定勾选和清空的范围，祖先状态由选择推导。 |
| 前端列表页 | `/system/pages/:pageCode/permissions`，命名路由 `system-page-ui-permissions`，继承父路由 `system-pages` 的页面身份和侧栏定位。树行与列表入口使用 `platform.page-ui-permissions/read`，三个写弹窗使用该项的 `create/update/delete`。 |

---

## Task 0 · 确认 ADR、工作树与基线

**文件**

- 新建 `docs/adr/0048-v27-ui-resource-administration.md`，更新 `docs/05-ui-guidelines.md`。
- 阅读 `backend/AGENTS.md`、`docs/adr/0033-page-authorization-and-page-module-boundaries.md`、`docs/adr/0035-page-view-action-boundaries.md`、`docs/adr/0036-action-manifest-single-source.md`、`docs/adr/0045-iam-catalog-publication-transaction-lock.md` 和 `docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md`。
- 创建 `evidence/v27-page-permission-remediation/README.md` 记录后续执行与关闭证据。

- [ ] 用 Superpowers 工作树流程从含本计划的主分支基线创建隔离工作树。记录 HEAD，核对相对 `6bf2dd35` 的权限源文件变动。
- [ ] ADR-0048 记录列表路由的页面身份、父子入口投影、按当前发布树展开批量选择、精确保存、目录模板、详情入口、合并菜单和撤销恢复。注明对 ADR-0047 第 4–6 节的修订。用实际路由 `/v1/roles/{id}/authorization` 对齐 ADR 与合同。
- [ ] 运行下方受影响基线门禁，记录命令与退出码。核对 `arch:test` 的既有 Workflow→Payroll 依赖、全库 PHPStan 的 6 个基线问题和负测清单警告。逐项核对实施影响，并在合入前用已修复的 `arch:test` 基线重验。
- [ ] 更新 UI 规范的「页面与权限」及「角色授权」条目，写入列表与弹窗、父节点全选、子节点带入入口及半选清空。核对同一角色写路径，记录用户批准版本。提交 `docs(iam): record v27 page permission decisions`。

## Task 1 · 修复角色回读、保存及复制

**文件**

- 修改 `backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php`、`backend/app/Modules/IAM/Services/RoleAuthorizationService.php`、`backend/app/Modules/IAM/Services/RoleAdminService.php` 和 `backend/app/Modules/IAM/Services/RolePageService.php`。
- 修改 `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`、`docs/openapi/iam.yaml`、`docs/openapi/openapi.yaml`、`frontend/src/generated/api.ts`。
- 测试 `backend/tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php`、`backend/tests/Feature/IAM/RoleAuthorizationApiTest.php`、`backend/tests/Feature/IAM/RoleAuthorizationConcurrencyTest.php`、`backend/tests/Feature/IAM/V27RoleAdminApiTest.php`、`frontend/tests/unit/systemRolesPage.spec.ts` 与 `frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts`。

- [ ] 写 RED。新建合成角色，通过 PUT 保存 `people.employee/create`，再从 GET 读出、加入 `attendance` 页面入口并保存。断言原操作及独立的能力、成员绑定精确回读。检验缺少 `ui_permissions` 的 PUT 返回 422，并行读写保持版本与选择来自同一快照。
- [ ] 运行 `cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter 'RoleUiPermissionAuthorizationApiTest|RoleAuthorizationApiTest|RoleAuthorizationConcurrencyTest|V27RoleAdminApiTest'` 和 `pnpm --dir frontend exec vitest run tests/unit/v27RoleAuthorizationDrawer.spec.ts tests/unit/systemRolesPage.spec.ts`。预期 RED 为缺失回读、默认空值覆盖或合同校验。
- [ ] 用现有选择快照逻辑生成 GET/PUT 的 `ui_permissions`。在一致读中取角色版本、目录版本、显式页及全部 UI 选择。前端只用含 `page_codes`、`ui_permissions` 两个数组且目录版本相等的快照启用保存。业务提交体省略 `capabilities`，技术能力表单使用原接口的既有能力载荷。
- [ ] 复制角色时沿用已有草稿和授权校验，把当前可用精确 UI 操作复制到新草稿角色，无效选择与成员留在原角色。目录/角色并发遵循发布锁，记录授权复制审计。保护角色的复制限制沿用既有规则。
- [ ] 同步应用、测试与 MySQL 调用的必填字段。重跑两个测试命令，断言新角色空数组、已保存选择重开、明确清空、冲突零写入及复制草稿。执行 `pnpm openapi:generate` 和 `pnpm openapi:check`，提交 `fix(iam): preserve UI choices across role reads and edits`。

## Task 2 · 实现页面与目录权限项 CRUD 和发布

**文件**

- 修改 `backend/app/Modules/IAM/Models/IamUiPermission.php`、`backend/app/Modules/IAM/Services/PageUiPermissionService.php`、`backend/app/Modules/IAM/Services/PageAdminService.php`、`backend/app/Modules/IAM/Services/RoleAuthorizationService.php`、`backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`。
- 修改 `backend/app/Modules/IAM/Http/Controllers/PermissionAdminController.php`、`backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php`、`backend/tests/Authorization/endpoint_matrix.php`、`docs/openapi/iam.yaml`、`docs/openapi/openapi.yaml`、`frontend/src/generated/api.ts`。
- 新建 `backend/database/migrations/2026_12_05_000200_keep_iam_ui_permission_publication_overrides.php`。测试 `backend/tests/Feature/IAM/V27PageUiPermissionApiTest.php`、`backend/tests/Feature/IAM/V27FrontendUiPermissionSchemaTest.php`、`backend/tests/Feature/IAM/V27FrontendUiPermissionCatalogSyncTest.php`、`backend/tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php`。

- [ ] 写 RED。分别针对菜单页、隐藏详情和目录，验证编辑与只读状态。使用登记了控件的页面验证读取候选、新建权限项、改名、调整排序、增删操作、移除和恢复。目录模板及实际授权在 Task 3 一并验证。对未知键、跨节点、重复配对、无现有能力、不满足公司级范围的调用、过期预览和并发编辑断言 403/409/422 与零写入。
- [ ] 运行 `cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter 'V27PageUiPermissionApiTest|V27FrontendUiPermissionSchemaTest|V27FrontendUiPermissionCatalogSyncTest|RoleUiPermissionAuthorizationApiTest'`。RED 预期是旧 PUT 无法保存权限项元数据或检查撤销影响，草稿目录读不到业务配置。
- [ ] 用前向匿名迁移为 `iam_ui_permissions` 增加 `configured` 与可空的中文文案、职责和排序覆盖字段。空库初始值由最终种子提供。配置项至少一个操作，删除项停用该项全部操作。使用 `permission_key + operation_key` 复合身份与 `page_code` 外键。
- [ ] 由只读预览从实际角色行计算当前减少的操作，返回影响与指纹。PUT 在发布锁及事务内基于最新目录和选择重算，确认不匹配返回 409。删除已授权操作时在事务内撤回匹配的角色选择、更新受影响角色版本并写审计。恢复操作保留为待授权，已有审计可追溯。保护现有恢复管理员所需的「页面管理」读取、权限配置入口与重新授权控件。受保护操作的删除和源退役预览分别返回明确阻断原因。
- [ ] 配置变更推进目录版本一次，无差异返回原版本。PUT 在事务内重算影响。新增选择使用当前目录校验。主动停用页面导致的暂停选择可按原值回传，服务端核对它确为本角色当前选择。按稳定身份、编译登记、发布状态与拥有者读当前配置，操作行的 `catalog_version` 记录来源。覆盖停用后编辑其他分支，以及无关页面发布后仍可授予原有效操作。
- [ ] `iam:sync-catalog --dry-run` 预览新增、退役与恢复。正式执行保留管理员配置与覆盖。源退役按同一撤销路径写审计和版本。恢复源码后的项目作为待配置候选。若管理员已移除一个权限项的全部配置，该项新操作也保持待配置。重跑测试、`pnpm ui-permissions:check` 和 `pnpm openapi:check`，提交 `feat(iam): administer UI permission items and publication`。

## Task 3 · 统一已发布树与祖先入口投影

**文件**

- 修改 `backend/app/Modules/IAM/Authorization/PermissionProjection.php`、`backend/app/Modules/IAM/Authorization/PageCatalogRepository.php`、`backend/app/Modules/IAM/Http/Controllers/PageAdminController.php`。更新同一 OpenAPI 定义与负测清单。
- 修改 `frontend/src/authorization/uiBusinessPermissionCatalog.ts`、`scripts/generate_ui_business_permission_manifest.mjs`、`scripts/tests/generate_ui_business_permission_manifest.test.mjs`，同步 TS/PHP/JSON/SQL。修改 `frontend/src/api/contracts.ts`、`frontend/src/stores/session.ts`、`frontend/src/router/navigation.ts`、`frontend/src/router/index.ts`、`frontend/src/layouts/AppShell.vue`。
- 测试 `backend/tests/Feature/IAM/V27FrontendUiPermissionProjectionTest.php`、`backend/tests/Feature/IAM/PageCatalogApiTest.php`、`backend/tests/Architecture/V27FrontendBusinessPermissionAdrTest.php`、`frontend/tests/unit/sessionPageGuard.spec.ts` 和 `frontend/tests/unit/navigation.spec.ts`。

- [ ] 写 RED。分别验证预置目录、手工目录的候选及 CRUD，加入一个由目录业务控件消费的自定义操作。分别单授「显示目录入口」与该自定义操作，断言只显示该目录和活跃祖先，其他操作与子菜单保持原授权。单授菜单 1 的「权限 1」时，页面和目录进入有效投影，权限 2 与菜单 2 缺席。单授隐藏详情的操作时，详情与所属列表页获得入口。合并菜单单边授权回显对应页。验证隐藏菜单深链、禁用节点、非法父链，以及只有 UI 授权时请求数据返回 403。
- [ ] 运行 `cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter 'V27FrontendUiPermissionProjectionTest|PageCatalogApiTest|V27FrontendBusinessPermissionAdrTest'` 和 `pnpm --dir frontend exec vitest run tests/unit/sessionPageGuard.spec.ts tests/unit/navigation.spec.ts`。RED 应定位目录配置和展示缺失、只获 UI 入口时被额外能力判断拦截。
- [ ] 将固定目录模板加入代码登记及生成校验。对每个已知 `DIRECTORY`，权限键为 `nav.directory.entry.` 加 `sha256(page_code)` 的小写十六进制，模板操作为 `read`，名称「显示目录入口」。IAM 用已有创建、发布、同步流程建立此模板候选，AppShell 消费入口操作。其他目录级业务控件用登记目录的稳定键绑定到具体消费者，走与页面操作相同的生成和发布校验，额外校验节点类型与所有者。首装时按最终种子初始化配置，草稿目录可先配置，发布后可授予。
- [ ] 用 `PageCatalogRepository` 生成 `ui_nodes`，采用实际 `parent_code`、登记的 `detail_of` 与逻辑菜单身份。当前发布版本及有效状态决定可授项，停用项以现有中文标签回显。「页面与权限」两页同目录时共用逻辑菜单节点，跨目录按实际父级。详情挂在所属页下，符合发布条件才参与联动。角色投影从直接页面和有效操作推导拥有者，再向上递推入口。目录显隐应用 `menu_visible` 与可见链。AppShell 对目录自身获授、子树无可见菜单的场景显示空态，登录落地选择获准的可路由页。
- [ ] 侧栏和路由从同一 `/v1/me/permissions` 读有效入口。基础页、登录、账号安全及恢复访问通过现有规则校验。页面数据按接口处理 401/403/404，隐藏区块跳过自身请求。页面缺少数据读取资格时呈现页面壳、已授权控件与受限状态。保存目录和角色后验证现有 `loadPermissions` 刷新路径及重新进入时的权限。
- [ ] 重跑后端和前端命令，复核同一角色多授权来源、目录禁用、详情直达、双工作区菜单、受保护账号路径和 API 拒绝。执行 `pnpm openapi:generate` 后提交 `feat(iam): align directory and page visibility projection`。


## Task 4 · 页面树表、节点权限列表和 CRUD 弹窗

**文件**

- 修改 `frontend/src/modules/platform/pages/SystemPagesPage.vue`、`frontend/src/modules/platform/pages/SystemPagePermissionWorkspace.vue` 和 `frontend/src/modules/platform/pages/SystemPermissionsPage.vue`。
- 修改 `frontend/src/router/index.ts` 与 `frontend/src/layouts/AppShell.vue`。用 `system-pages` 注册项挂载列表子路由。
- 新建 `frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue` 与 `frontend/src/modules/platform/components/PageUiPermissionItemDialog.vue`。旧 `frontend/src/modules/platform/components/PagePermissionDrawer.vue` 收敛为已有技术关系维护入口，对照 `PermissionEditDialog.vue` 的引用。
- 修改 `frontend/src/authorization/uiBusinessPermissionCatalog.ts` 并生成权限种子。测试 `frontend/tests/unit/routerRegistry.spec.ts`、`frontend/tests/unit/routerPageGrant.spec.ts`、`frontend/tests/unit/systemPagesPage.spec.ts`、`frontend/tests/unit/systemPagePermissionWorkspace.spec.ts`、`frontend/tests/unit/systemPermissionsPage.spec.ts`。同步更新 `frontend/tests/e2e/real/v27-iam-localization.spec.ts` 的页面行入口断言。

**接口**

- 工作区接收 `SystemPagesPage` 的 `open-ui-permissions` 事件，载荷为稳定 `page_code`。列表路由把 `pageCode: string` 传给组件，每次切换更新配置快照，标题来自 GET 的 `name_zh`。
- 权限项弹窗接收当前候选与配置快照，返回正在编辑的一项。列表负责从快照构造一次节点 PUT，始终带加载该快照时的版本。

- [ ] 写 RED。分别从目录和菜单页点击「更改权限」进入列表，验证路径、标题、刷新、返回和筛选复原。点击权限名称打开详情，其它三种操作打开独立弹窗。检查无重复页面行操作、旧 `/permissions` 请求、兼容关系、范围字段与技术码。测试只有读取资格、节点不存在、读错、无候选和有草稿的版本冲突。
- [ ] 运行 `pnpm --dir frontend exec vitest run tests/unit/routerRegistry.spec.ts tests/unit/routerPageGrant.spec.ts tests/unit/systemPagesPage.spec.ts tests/unit/systemPagePermissionWorkspace.spec.ts tests/unit/systemPermissionsPage.spec.ts`。预期 RED 为目录入口缺失、无列表路由或旧抽屉请求。
- [ ] 将名称槽位改为局部行内布局，保留 Element Plus 的缩进与展开按钮。在名称列设置最小宽度、单行省略、完整标题可读及聚焦横向滚动。技术详情在明确的技术入口呈现，展开/收起前后都测试行内坐标。
- [ ] 在 `registryRoute` 构造 `system-pages` 时挂载子路由，设 `path: ':pageCode/permissions'`、`name: 'system-page-ui-permissions'`、`props: true`。从工作区 `RouterView` 渲染列表，继承父级 `pageCode`、`navKey` 与种子身份。在 AppShell 使用 `currentRoute.meta.pageCode ?? currentRoute.name ?? currentRoute.path` 作为页面边界键。树表在已访问后保持挂载以恢复检索、展开和分页，返回时交还焦点。路由离开、切换节点与关闭弹窗共用草稿检查。快速切换只应用最新一次请求的返回。

  ```ts
  function openUiPermissions(pageCode: string) {
    return router.push({
      name: 'system-page-ui-permissions',
      params: { pageCode },
    })
  }
  ```

- [ ] 登记 `platform.page-ui-permissions` 的 `read/create/update/delete`，消费于行入口、列表和对应业务操作。行导航与深链使用同一前端资格。技术关系维护从 `SystemPermissionsPage` 原有的明确操作进入，保留各自后端能力与路由检查。
- [ ] 用 `DataTable` 显示权限中文名、说明、已配置操作、状态和角色使用数。确认弹窗写入前，把 `configured` 为真的现有项与操作组成快照，再对目标项执行新增、替换或删除。减少操作时先请求影响预览，带其 `impact_hash` 提交同一个节点 PUT。版本冲突保存单项表单，读取最新快照并待复核，成功则立即更新列表。权限不足及提交错误用中文 Toast，字段错误由 `BusinessField` 展示。
- [ ] 重跑 Vitest、`pnpm page-model:check`、`pnpm ui-primitives:check`、`pnpm ui-permissions:generate` 和 `pnpm ui-permissions:check`，复核路由继承与目录计数。记录 1440×900 和 390×844 下的同行布局、长标题、键盘焦点和弹窗关闭。提交 `feat(iam-ui): add node permission lists and CRUD dialogs`。


## Task 5 · 角色授权树的父子联动

**文件**

- 修改 `frontend/src/modules/platform/components/RoleUiPermissionTree.vue`、`frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`、`frontend/src/modules/platform/pages/SystemRolesPage.vue`。
- 新建 `frontend/src/modules/platform/roleTreeSelection.ts`。测试 `frontend/tests/unit/roleUiPermissionSelection.spec.ts`、`frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts` 和 `frontend/tests/unit/rolePermissionMatrix.spec.ts`。

**接口**

```ts
type UiOperationRef = { permission_key: string; operation_key: string }
type GrantTarget =
  | { kind: 'page'; page_code: string }
  | ({ kind: 'operation' } & UiOperationRef)
type RoleTreeDraft = { pages: string[]; ui_permissions: { permission_key: string; operations: string[] }[] }
type RoleTreeChange = { nodeKey: string; action: 'select' | 'clear' }
type RoleTreeIndex = ReadonlyMap<string, readonly GrantTarget[]>
```

- `buildRoleTree(uiNodes)` 从完整目录构造显示树和 `RoleTreeIndex`。以稳定资源身份为键，索引值为该节点自身与全部后代的可授予项目。目录入口配对在整个分支索引仅出现一次。
- `applyRoleTreeChange(draft: RoleTreeDraft, change: RoleTreeChange, index: RoleTreeIndex): RoleTreeDraft` 用同一索引做并集或删除，输出按键排序、按权限项聚合的精确选择。`getRoleTreeCheckState(draft: RoleTreeDraft, targets: readonly GrantTarget[]): 'checked' | 'mixed' | 'unchecked' | 'disabled'` 从已选比例计算状态。显示树根据直接选中和后代有效目标标明入口来源。

- [ ] 写 RED fixtures。目录 1 包含菜单 1、菜单 2，菜单 1 下有权限 1 的新增和编辑、权限 2 的另一个操作及详情页。目录 2 放另一个已选项。用新角色验证选目录、选菜单、选权限项、选单操作、全选后的局部撤回、半选清空、过滤和保存后重开。加入同一菜单的两页、无可授项的目录、隐藏详情及停用分支。
- [ ] 运行 `pnpm --dir frontend exec vitest run tests/unit/roleUiPermissionSelection.spec.ts tests/unit/v27RoleAuthorizationDrawer.spec.ts tests/unit/rolePermissionMatrix.spec.ts`。预期旧行为在全分支授予、派生节点撤销或筛选后保存断言失败。
- [ ] 由 `ui_nodes` 构造完整树并按稳定身份索引。页面贡献 `role_pages` 目标，目录自身操作与业务操作贡献精确配对，合并菜单与权限项聚合后代目标。详情挂在 `detail_of` 所属页面下。停用分支的暂停选择只读呈现，分支全选和清空使用当前可授予的项目。
- [ ] 在 Element Plus Tree 的节点槽位用受控复选框，以完整索引计算 `checked` 和 `indeterminate`。半选点击补齐分支，半选行的「清空分支」和全选父节点取消均计算同一范围，先展示影响再改草稿。搜索使用树过滤定位，折叠只控制呈现。键盘操作通过同一个状态更新入口。
- [ ] 草稿调用 `PUT /v1/roles/{id}/authorization`，包含 `pages`、`ui_permissions` 与两个版本。祖先带入状态显示「入口由下级带入」。校对会话里的祖先入口与其他角色授权的合并结果。重跑 Vitest，提交 `feat(iam-ui): cascade role grants across the published tree`。

用以下向量核对范围。示例中权限 1 归菜单 1，菜单 1 下另有隐藏详情、权限 2，菜单 2 为同级。

| 操作 | 直接保存断言 | 页面与状态断言 |
| --- | --- | --- |
| 空角色点权限 1 的「新增」 | `pages=[]`，精确配对仅有该新增 | 菜单 1、目录 1 带入且半选，权限 2 和菜单 2 未选 |
| 空角色点权限 1 | 仅该项的新增、编辑配对 | 菜单 1、目录 1 带入，权限 2 和菜单 2 未选 |
| 空角色点菜单 1 | 显式页含菜单 1 对应页及其详情，配对含权限 1、权限 2 和详情当前操作 | 菜单 1 全选，目录 1 带入，菜单 2 未选 |
| 空角色点目录 1 自身的一个业务操作 | `pages=[]`，只有该目录操作配对 | 目录 1 有入口，子菜单及其他操作未选 |
| 空角色点目录 1 | 目录自身可授操作及菜单 1、菜单 2 各层的全部当前目标 | 目录 1 全选，目录 2 保留原状态 |
| 菜单 1 全选后撤回一个操作 | 移除指定配对，菜单和详情的显式入口保留 | 菜单 1 半选，所移除控件隐藏 |
| 在搜索「新增」时清空半选的菜单 1 | 移除菜单 1 完整分支已选项，菜单 2 与目录 2 的已选项保留 | 重开后与保存前的预览一致 |

在 `roleUiPermissionSelection.spec.ts` 中用同一精确配对校验单选与父节点状态。

```ts
it('selects one operation and leaves its menu partially checked', () => {
  const add = { kind: 'operation', permission_key: 'demo.menu1', operation_key: 'create' } as const
  const edit = { kind: 'operation', permission_key: 'demo.menu1', operation_key: 'update' } as const
  const page = { kind: 'page', page_code: 'demo-menu1' } as const
  const index: RoleTreeIndex = new Map<string, readonly GrantTarget[]>([
    ['add', [add]],
    ['menu-1', [page, add, edit]],
  ])
  const draft = applyRoleTreeChange({ pages: [], ui_permissions: [] }, { nodeKey: 'add', action: 'select' }, index)
  expect(draft).toEqual({ pages: [], ui_permissions: [{ permission_key: 'demo.menu1', operations: ['create'] }] })
  expect(getRoleTreeCheckState(draft, [page, add, edit])).toBe('mixed')
  expect(getRoleTreeCheckState(draft, [edit])).toBe('unchecked')
})
```

## Task 6 · 首装种子和全前端业务覆盖

**文件**

- 修改 `frontend/src/router/registry.ts`、`scripts/generate_action_manifest.mjs`、`docs/generated/registered-resources.json`、`backend/app/Modules/IAM/Authorization/registeredResources.generated.php`、`backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`。
- 修改 `frontend/src/authorization/uiBusinessPermissionCatalog.ts`、`scripts/audit_ui_business_permission_manifest.mjs`、`scripts/tests/audit_ui_business_permission_manifest.test.mjs` 及生成的 UI 权限 TS/PHP/JSON/SQL。组件定位使用缺陷报告中招聘、设置、消息、候选和绩效的链接，余项按覆盖表定位。
- 修改 `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`、`backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php`。测试 `backend/tests/Feature/IAM/V27FrontendUiPermissionCatalogSyncTest.php`、`backend/tests/Feature/Install/InstallCommandTest.php`。
- 新建 `docs/superpowers/evidence/2026-12-05-v27-ui-control-coverage.csv`，把菜单候选更新为经复核的安装基线，记录菜单与权限种子的生成和发布检查。

- [ ] 对照候选复核旧基线 17 目录、26 逻辑菜单、38 注册页、55 节点。逐项核对账号安全、四个基础页、七个详情和双工作区。先写显示名变更却衍生新目录身份的 RED 测试，再固定复用已有目录码，按注册表生成父级、详情关系、顺序与默认导航状态。
- [ ] 覆盖表用 `page_code, control_id, control_label, source_path, control_type, disposition, permission_key, operation_key, evidence`。判定值为 `REGISTERED`、`INFRASTRUCTURE`、`INTRINSIC`，后二者注明理由。覆盖 38 页和共享布局，逐项核对 8 个零登记页和 48 个无字面消费配对。
- [ ] 写门禁 RED fixtures，覆盖有两个登记操作却只消费一个、真实业务按钮缺登记、共享组件动态映射跨页面。静态控件使用确切的调用位置，动态映射使用确定配对、源码定位与渲染测试。新增页面同时校验菜单/页面生成件和该页业务权限，新增业务动作同时校验清单、消费与权限种子。
- [ ] 为缺口补精确登记和消费，从招聘新增、公司设置 Tab、消息已读、候选详情 Tab 和绩效发布开始。每项在对应消费者断言有权渲染、无权隐藏。隐藏 Tab 和区块跳过自身请求，URL 指向隐藏 Tab 时回退到获准项或空态。
- [ ] 用 `hrms:install` 验证新库发布和明确职责的角色预置。薪资审批人拥有职责所需的已登记面板和审批 UI 操作。恢复管理员可用页面管理、权限列表维护及角色重新授权。预置通过明确页面与操作表达。记录双工作区与详情的初始关系。
- [ ] 为新页面与新操作写种子 RED。合成注册表加一个带侧栏入口的页面和一个业务操作，验证生成件包含两项且发布预览显示对应新增。使用最终种子在空库安装，检查菜单、目录关系、已发布权限及新建角色树的选中和保存。对干净安装重复同步，断言目录版本和配置无差异。
- [ ] 将新增节点同步种子的要求写入 `docs/05-ui-guidelines.md` 的 V2.7 改造纪律。运行 `pnpm actions:generate`、`pnpm ui-permissions:generate`、`pnpm openapi:generate` 与对应检查、Node 测试、Vitest 和安装 PHPUnit。提交 `feat(iam): complete menu and business-control seed coverage`。

## Task 7 · 验收真实 HTTP、MySQL 8.4 和浏览器

**文件**

- 修改 `backend/tests/Integration/IAM/MySql84FrontendBusinessPermissionTest.php`、`backend/tests/Support/MySql84/iam_browser_fixture.php`、`backend/tests/Support/MySql84/v27-iam-expected-tests.json`、`frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts`。
- 修改 `frontend/src/modules/platform/components/UserRoleDrawer.vue`，测试 `frontend/tests/unit/v27UserRoleBindings.spec.ts`。
- 更新 `evidence/v27-page-permission-remediation/README.md`，附脱敏测试日志、运行标识与关键截图。

- [ ] 用 `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration` 在隔离 MySQL 8.4 完成空库首装、撤销事务、版本冲突、原子审计和重复同步。若新增 JUnit 用例，同一提交更新精确身份清单。
- [ ] 真实浏览器连接单次运行的合成 MySQL 8.4 和实际 Laravel，用 `backend/tests/Support/MySql84/iam_browser_fixture.php` 预置用户及角色。预置脚本要求空的 `v27_iam_browser_<run-id>` 库、MySQL 8.4 和 UTC 会话。MySQL 集成 runner 默认会清理库，浏览器使用独立短生命周期库与服务。设置 `HRMS_BACKEND_URL` 及 `V27_IAM_BROWSER_ADMIN_PASSWORD`、`V27_IAM_BROWSER_READER_PASSWORD`、`V27_IAM_BROWSER_TOTP`（值只在进程环境），核对 `/v1/health` 和库身份后运行下方 Playwright 命令。
- [ ] 从目录和菜单行进入权限列表，验证直接刷新、返回后树状态、详情弹窗与新增/编辑/删除回显。检查真实 API 的校验、版本冲突、减少操作的预览、下架撤权和恢复。桌面与窄屏比较展开图标和标题的垂直位置，记录失焦及错误 Toast。
- [ ] 新建合成普通角色，完成授予、重开、用户绑定与会话刷新。先只选目录 1 的菜单 1 的权限 1，看到对应控件和祖先入口。权限 2、菜单 2 保持未选，受保护 API 以缺能力返回 403。再主动勾菜单、目录分别验证整个分支，检查隐藏详情和合并工作区。用筛选后的半选节点清空分支，数据库与会话的其他分支保持原选择。
- [ ] 用含新增页面和业务操作的最终种子安装。比较生成目录、数据库发布项和新建角色的完整授权树，选中新操作并验证该显示点和同级隐藏。重复同步检查数据库差异。
- [ ] 为「分配角色」写 RED，触发无效有效期或未填变更原因后的保存，断言可见中文 Toast、草稿保留、未发出 PUT。运行 `pnpm --dir frontend exec vitest run tests/unit/v27UserRoleBindings.spec.ts`。将保存拦截和请求失败接入 `ElMessage.error`，字段旁保留定位信息并重跑测试。
- [ ] 完整非风险表单提交 200、保存绑定并即时回显。SoD 弹窗确认后用相同草稿和幂等键提交 `acknowledge_sod_risk: true`，断言成功绑定和一次风险确认审计。触发服务端 422/403/409 的负例，检查中文 Toast、输入留存及数据库绑定保持原值。记录 `request_id` 时脱敏。
- [ ] 运行受影响门禁。真实结果包含命令、版本、提交、合成环境、正负断言与相关下游状态。代码和证据复核后提交 `test(iam): verify v27 page permission remediation`。

### 受影响门禁命令

从仓库根目录运行。每个命令单独记录退出码。基线运行取当时已经存在的用例。

```powershell
Push-Location backend
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'V27PageUiPermissionApiTest|V27FrontendUiPermissionCatalogSyncTest|V27FrontendUiPermissionSchemaTest|V27FrontendUiPermissionProjectionTest|V27PermissionProjectionTest|RoleUiPermissionAuthorizationApiTest|RoleAuthorizationApiTest|RoleAuthorizationConcurrencyTest|V27RoleAdminApiTest|PageCatalogApiTest|InstallCommandTest|V27UserRoleBindingApiTest|V27FrontendBusinessPermissionAdrTest'
& ../.tools/php/php.exe vendor/bin/pint --test
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
& ../.tools/php/php.exe artisan capability:audit
& ../.tools/php/php.exe artisan arch:test
Pop-Location
```

```powershell
pnpm openapi:lint
pnpm openapi:validate
pnpm openapi:check
pnpm actions:check
pnpm ui-permissions:check
$env:PHP_BINARY = (Resolve-Path '.tools/php/php.exe').Path
node --test scripts/tests/generate_ui_business_permission_manifest.test.mjs scripts/tests/audit_ui_business_permission_manifest.test.mjs
pnpm page-components:check
pnpm page-model:check
pnpm ui-primitives:check
node scripts/audit_route_coverage.mjs --require-mature
pnpm typecheck
pnpm lint
pnpm test:unit
$env:VITE_API_MODE = 'http'
pnpm --dir frontend run build
bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration
pnpm --dir frontend exec playwright test --config=playwright.real.config.ts --project=real-chromium --no-deps tests/e2e/real/v27-frontend-business-permission.spec.ts
git diff --check
```


## 需求与验收对应

| 需求 | 缺陷 | 任务与最终验收 |
| --- | --- | --- |
| 「更改权限」进入当前目录或菜单的列表，CRUD 通过弹窗 | D01、D03、D05、D09 | 2、3、4、7 · 直接打开、返回、详情、单项提交、删除影响、恢复 |
| 普通配置只呈现业务权限 | D02、D10 | 1、4、5、7 · 检查请求、重复入口、兼容关系、技术码和范围字段 |
| 树图标与名称同一行 | D04 | 4、7 · 两种视口下缩进、图标与标题坐标 |
| 父节点全选，子节点带入入口 | D06、D08、D10、D11 | 1、3、5、7 · 目录、菜单、权限项、详情和合并工作区，保存、复制与回显 |
| 半选清空、搜索和撤销 | D06、D08 | 3、5、7 · 完整分支撤销，同级、多角色及保有的显式入口 |
| 新节点与真实业务控件同步种子 | D07、D09 | 2、3、6、7 · 覆盖表、空库首装、职责预置、新建角色和幂等 |
| 完整表单分配用户角色并提示错误 | 回归 | 7 · 真实绑定、SoD、422/403/409 Toast |

## Superpowers 文档自审

- 规格覆盖逐项映射到 D01–D11、任务与测试。列表深链、弹窗写入、父节点批选、子节点带入、半选清空和空库首装均有验收。
- 接口与类型核对了列表路由的 `pageCode`、`name_zh`、`configured`、`ui_nodes`、`detail_of`、`logical_menu_code`、`grantable_page`、两种版本和角色具体选择。空库安装、直接授权和回显使用最终合同。
- 检查文件路径、命令、占位、执行顺序与证据口径。主分支审计结果沿用原基线。实施任务和真实环境验收为 `NOT RUN`。
- 评审范围涵盖列表子路由、详情带入所属页、同目录合并和半选清空。产品确认后从 Task 0 开始。
