# V2.7 页面与权限修订实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal** 管理员可维护页面与目录的前端业务权限，在角色树精确勾选和撤销，并有可复算的菜单与业务权限种子。

**Architecture** 代码登记真实控件，现有 IAM 发布控件配置和菜单，角色通过同一个 PUT 保存显式页面和精确操作。侧栏、SPA 和授权面使用同一次 IAM 目录发布产生的数据，业务请求继续使用现有服务端校验。

**Tech Stack** Vue 3、TypeScript、Pinia、Element Plus、Laravel、PHP 8.4、OpenAPI 3.1、MySQL 8.4、Vitest、PHPUnit、Playwright。

**Spec** [缺陷报告与修订方案](../specs/2026-12-05-v27-page-permission-gap-report.md) · [菜单种子候选](../evidence/2026-12-05-v27-iam-menu-seed-candidate.json)

**状态** 待产品确认。2026-12-05。审计基线 `main@6bf2dd35`。下列任务在确认后执行，按 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 推进。

## 全局约束

- 遵循仓库规则 1–22、ADR-0041、ADR-0042、ADR-0045、ADR-0047 和 [UI 规范](../../05-ui-guidelines.md)。用 ADR-0048 记录本次确认的目录入口和发布规则。
- 共享原语使用 `FormDrawer`、`FormDialog`、`BusinessForm`、`BusinessField`、`DataTable` 和 `SearchPanel`。Vue 3、Element Plus 与项目 token 为唯一界面实现口径，SoybeanAdmin 仅作树表密度与排列参考。
- 可配置对象来自实际前端业务按钮、Tab、区块、行操作、批量操作、导入、导出、业务快捷入口。通用布局、分页、排序和折叠作为基础设施登记盘点结论。
- 沿用 IAM 一套目录、一个投影和一个角色授权写入接口。保留后端接口的能力、范围、字段、MFA 和职责分离规则，以及既有员工账户、薪资、审批和发布语义。
- 变更按前向匿名迁移、合成数据及 OpenAPI/注册路由/负测/页面动作/生成物同批次执行。使用 `CatalogPublicationLock` 的顺序为发布锁 → DB 事务和 guard 行 → 按稳定顺序锁定受影响角色或目录行 → 校验 → 写入、审计 → 提交。
- V2.7 验收使用受影响门禁与最小真实闭环。结果逐项记 PASS、FAIL 或 NOT RUN，合成浏览器及内存数据库的结果标明环境。

## 主要接口

| 路径或类型 | 修订合同 |
| --- | --- |
| `GET /v1/roles/{id}/authorization` | 保持 `role_code`、`version`、`pages`（详情数组）、`page_codes`（显式页面键）、`grants`。增加 `catalog_version` 和完整 `ui_permissions: [{ permission_key, operations: string[] }]`，无选择返回空数组。 |
| 同一路径 PUT | `expected_version` 是角色版本，`catalog_version` 是目录版本，`pages` 是显式页面键数组。业务树发送完整 `ui_permissions`，省略 `capabilities`。旧调用方省略 `ui_permissions` 保留原值，发送空数组主动清空，技术能力编辑走原接口。 |
| `GET /v1/pages/catalog` | 保留旧调用者字段，新增 `ui_nodes`。每项含 `page_code, node_type, parent_code, detail_of, name_zh, sort_order, menu_visible, ui_permissions, entry_permission`，操作采用带中文名的精确配对，`entry_permission` 为当前可授予的目录入口配对 `{permission_key, operation_key}`，其余节点返回 `null`。整份结果只有一个 `catalog_version`。 |
| `GET /v1/system/pages/{pageCode}/ui-permissions` | 返回 `page_code, node_type, node_state, catalog_version, permissions`。页面键同时是目录节点标识。每项返回 `permission_key, label, kind, responsibility, sort_order, configured` 及带 `operation_key, label, publication_state, role_usage_count` 的候选操作。已知草稿、已发布和已停用节点可编辑，已退休节点只读。 |
| 同一路径 PUT | `expected_version` 和 `catalog_version` 都使用读回的目录版本。新请求使用 `permissions: [{permission_key, label, responsibility, sort_order, operations: [{operation_key, label}]}]` 全量替换该节点配置，附 `reason` 和需要时的 `impact_hash`。空数组清除此节点配置。过渡期同一路径接受旧 `operations` 配对数组，两种载荷互斥，旧形式沿用已配置元数据。 |
| `POST /v1/system/authorization/preview-change` | 复用现有只读路由，新增 `change_type: UI_PERMISSION`，`target.page_code`，`proposed.permissions`，`catalog_version`。返回撤销的项目中文名、操作、受影响角色数、`impact_hash`。展示角色名称需通过既有角色读授权。后端继续检查 `iam.permission.read`，并校验 `iam.page.bind-permission`。 |
| `RoleTreeDraft` | `{ pages: string[]; ui_permissions: Array<{ permission_key: string; operations: string[] }> }`。入口是否由下级带入、半选和影响预览由完整 `ui_nodes` 计算。 |

---

## Task 0 · 确认 ADR、工作树与基线

**文件**

- 新建 `docs/adr/0048-v27-ui-resource-administration.md`，更新 `docs/05-ui-guidelines.md`。
- 阅读 `backend/AGENTS.md`、`docs/adr/0033-page-authorization-and-page-module-boundaries.md`、`docs/adr/0035-page-view-action-boundaries.md`、`docs/adr/0036-action-manifest-single-source.md`、`docs/adr/0045-iam-catalog-publication-transaction-lock.md` 和 `docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md`。
- 创建 `evidence/v27-page-permission-remediation/README.md` 记录后续执行与关闭证据。

- [ ] 用 Superpowers 工作树流程从含本计划的主分支基线创建隔离工作树。记录 HEAD，核对相对 `6bf2dd35` 的权限源文件变动。
- [ ] ADR-0048 写入目录自身显示属于 UI 操作，目录分组仅用于导航。记录目录模板、身份、撤销范围、恢复规则，以及评估、影响、验证和复审触发。标注 ADR-0047 目录条款的修订关系。
- [ ] 运行下方受影响基线门禁，记录命令与退出码。核对主分支 arch:test 已有的 Workflow→Payroll 依赖问题和负测清单警告。合入前由架构问题所有者修复或以绿基线重验，IAM 计划保留门禁行为。
- [ ] 检查规范和 ADR 中只有一条角色写路径，记录用户批准版本。提交 `docs(iam): record v27 page permission decisions`。

## Task 1 · 修复角色回读、保存及复制

**文件**

- 修改 `backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php`、`backend/app/Modules/IAM/Services/RoleAuthorizationService.php`、`backend/app/Modules/IAM/Services/RoleAdminService.php` 和 `backend/app/Modules/IAM/Services/RolePageService.php`。
- 修改 `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`、`docs/openapi/iam.yaml`、`docs/openapi/openapi.yaml`、`frontend/src/generated/api.ts`。
- 测试 `backend/tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php`、`backend/tests/Feature/IAM/RoleAuthorizationConcurrencyTest.php`、`backend/tests/Feature/IAM/V27RoleAdminApiTest.php` 和 `frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts`。

- [ ] 写负测。给普通角色 A 存一个 `people.employee/create`，从 GET 读出后增加 `attendance` 的页面入口，再 PUT。断言操作仍精确存在。角色已有后端能力时，业务提交体省略 `capabilities`，数据库能力行和用户绑定原样保留。并行读写时版本与选择属于同一快照，缺字段和版本不合时保存按钮禁用。
- [ ] 运行 `cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter 'RoleUiPermissionAuthorizationApiTest|RoleAuthorizationConcurrencyTest|V27RoleAdminApiTest'` 和 `pnpm --dir frontend exec vitest run tests/unit/v27RoleAuthorizationDrawer.spec.ts`。RED 应定位缺失回读和默认空值覆盖。
- [ ] 用现有选择快照逻辑同时生成 GET/PUT 的 `ui_permissions`，保留 GET 的旧字段。服务端在一致读中取角色、显式页及角色 UI 选择，前端校验快照与目录版本，只有完整的数组才作为草稿。普通业务与已有技术授权入口使用各自表单，复用同一个 PUT。
- [ ] 复制角色时沿用已有草稿和授权校验，把当前可用精确 UI 操作复制到新草稿角色，无效选择与成员留在原角色。目录/角色并发遵循发布锁，记录授权复制审计。保护角色的复制限制沿用既有规则。
- [ ] 重跑两个测试命令，断言重开页面完全回显、清空列表语义、既有调用方省略字段、冲突零写入及复制草稿。执行 `pnpm openapi:generate` 和 `pnpm openapi:check`，提交 `fix(iam): preserve UI choices across role reads and edits`。

## Task 2 · 实现页面与目录权限项 CRUD 和发布

**文件**

- 修改 `backend/app/Modules/IAM/Models/IamUiPermission.php`、`backend/app/Modules/IAM/Services/PageUiPermissionService.php`、`backend/app/Modules/IAM/Services/PageAdminService.php`、`backend/app/Modules/IAM/Services/RoleAuthorizationService.php`、`backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`。
- 修改 `backend/app/Modules/IAM/Http/Controllers/PermissionAdminController.php`、`backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php`、`backend/tests/Authorization/endpoint_matrix.php`、`docs/openapi/iam.yaml`、`docs/openapi/openapi.yaml`、`frontend/src/generated/api.ts`。
- 新建 `backend/database/migrations/2026_12_05_000200_keep_iam_ui_permission_publication_overrides.php`。测试 `backend/tests/Feature/IAM/V27PageUiPermissionApiTest.php`、`backend/tests/Feature/IAM/V27FrontendUiPermissionSchemaTest.php`、`backend/tests/Feature/IAM/V27FrontendUiPermissionCatalogSyncTest.php`、`backend/tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php`。

- [ ] 写 RED。分别针对菜单页、隐藏详情和目录，验证编辑与只读状态。使用登记了控件的页面验证读取候选、新建权限项、改名、调整排序、增删操作、移除和恢复。目录模板及实际授权在 Task 3 一并验证。对未知键、跨节点、重复配对、无现有能力、不满足公司级范围的调用、过期预览和并发编辑断言 403/409/422 与零写入。
- [ ] 运行 `cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter 'V27PageUiPermissionApiTest|V27FrontendUiPermissionSchemaTest|V27FrontendUiPermissionCatalogSyncTest|RoleUiPermissionAuthorizationApiTest'`。RED 预期是旧 PUT 无法保存权限项元数据或检查撤销影响，草稿目录读不到业务配置。
- [ ] 给 `iam_ui_permissions` 同表新增 `configured` 和可空的中文文案/职责/排序覆盖字段。用当前已发布状态初始化现有配置，记录无法从旧状态推断的历史差异。配置项的操作至少一个，删除项相当于停用该项全部操作。保留稳定的 `permission_key + operation_key` 复合身份和 `page_code` 外键。
- [ ] 由只读预览从实际角色行计算当前减少的操作，返回影响与指纹。PUT 在发布锁及事务内基于最新目录和选择重算，确认不匹配返回 409。删除已授权操作时在事务内撤回匹配的角色选择、更新受影响角色版本并写审计。恢复操作保留为待授权，已有审计可追溯。保护现有恢复管理员所需的「页面管理」读取、权限配置入口与重新授权控件。受保护操作的删除和源退役预览分别返回明确阻断原因。
- [ ] 在目录修订中记录配置变化，目录版本推进一次，无差异返回既有版本。PUT 在同一事务校验目录版本和撤销影响。角色保存允许原样保留数据库已有的失效选择，也可明确清除。角色编辑器将失效选择标为历史。新增必须通过当前目录校验。读取当前配置按稳定身份、当前编译登记、发布状态和拥有者判断，操作行的 `catalog_version` 作为来源记录。验证不相关页面发布后，仍能授予未变化的有效操作。旧配对载荷用同一校验和影响门。
- [ ] `iam:sync-catalog --dry-run` 预览代码新增及退役差异。正式执行保留管理员配置与覆盖。源退役按同一撤销路径写审计和版本，恢复源码保留退役配置及无角色授予的状态。重跑测试、`pnpm ui-permissions:check` 和 `pnpm openapi:check`，提交 `feat(iam): administer UI permission items and publication`。

## Task 3 · 对齐目录、菜单、页面和 SPA

**文件**

- 修改 `backend/app/Modules/IAM/Authorization/PermissionProjection.php`、`backend/app/Modules/IAM/Authorization/PageCatalogRepository.php`、`backend/app/Modules/IAM/Http/Controllers/PageAdminController.php`。更新同一 OpenAPI 定义与负测清单。
- 修改 `frontend/src/authorization/uiBusinessPermissionCatalog.ts`、`scripts/generate_ui_business_permission_manifest.mjs`、`scripts/tests/generate_ui_business_permission_manifest.test.mjs`，同步 TS/PHP/JSON/SQL。修改 `frontend/src/api/contracts.ts`、`frontend/src/stores/session.ts`、`frontend/src/router/navigation.ts`、`frontend/src/router/index.ts`、`frontend/src/layouts/AppShell.vue`。
- 测试 `backend/tests/Feature/IAM/V27FrontendUiPermissionProjectionTest.php`、`backend/tests/Feature/IAM/PageCatalogApiTest.php`、`backend/tests/Architecture/V27FrontendBusinessPermissionAdrTest.php`、`frontend/tests/unit/sessionPageGuard.spec.ts` 和 `frontend/tests/unit/navigation.spec.ts`。

- [ ] 写 RED。在已发布目录及手工新建目录完整验证候选、配置 CRUD、授予与撤销。直接目录选择显示该目录及活跃祖先，目录下两个未授予菜单均不显示。仅菜单 1 授权、仅菜单 1 一个操作、仅隐藏详情授予三种结果分别核对。隐藏 `menu_visible` 时菜单消失且有效深链可达，禁用节点与非法父链挡住运行时入口。页面只有一个 UI 操作且无读取能力时，只有页面壳和已授权控件，原 API 继续拒绝。
- [ ] 运行 `cd backend; ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter 'V27FrontendUiPermissionProjectionTest|PageCatalogApiTest|V27FrontendBusinessPermissionAdrTest'` 和 `pnpm --dir frontend exec vitest run tests/unit/sessionPageGuard.spec.ts tests/unit/navigation.spec.ts`。RED 应定位目录配置和展示缺失、只获 UI 入口时被额外能力判断拦截。
- [ ] 将固定目录模板加入代码登记及生成校验。对每个已知 `DIRECTORY`，权限键为 `nav.directory.entry.` 加 `sha256(page_code)` 的小写十六进制，固定操作为 `read`，名称「显示目录入口」。IAM 用已有创建、发布、同步流程建立此模板候选。为已发布目录初始化模板配置，角色显式勾选后生效。草稿目录可先编辑配置，发布后可授予。AppShell 在同一任务消费该操作。有效权限计算使用既有目录身份、节点类型和模板允许的固定操作。
- [ ] 服务端投影校验编译身份及有效目录链。可分配业务页从显式 `role_pages` 或归属 UI 操作推导进入资格。目录展示从自身精确操作或后代可见节点推导，`menu_visible` 负责导航，`detail_of` 用于详情归属展示。目录自身有授权但无子项时由 AppShell 呈现空态，入口无路由且跳过落地路径选择。
- [ ] 侧栏和路由使用同一 `/v1/me/permissions` 结果。有正式快照时去除额外的前端菜单和路由上的重复 capability 拦截。基础页、登录、账号安全及恢复访问走现有路径。页面数据仍按现有接口处理 401/403/404，未获准展示的区块跳过各自请求。页面缺少读取能力时保留页面壳与已授权控件，展示数据不可用状态。保存页面治理后复用 `loadPermissions`，已打开页面重新进入时用更新后的授权投影。
- [ ] 重跑后端和前端命令，复核同一角色多授权来源、目录禁用、详情直达、双工作区菜单、受保护账号路径和 API 拒绝。执行 `pnpm openapi:generate` 后提交 `feat(iam): align directory and page visibility projection`。

## Task 4 · 重做页面列表和业务权限抽屉

**文件**

- 修改 `frontend/src/modules/platform/pages/SystemPagesPage.vue`、`frontend/src/modules/platform/pages/SystemPagePermissionWorkspace.vue`、`frontend/src/modules/platform/components/PagePermissionDrawer.vue`。技术配置沿用 `frontend/src/modules/platform/pages/SystemPermissionsPage.vue` 的能力与动作校验。
- 测试 `frontend/tests/unit/systemPagesPage.spec.ts`、`frontend/tests/unit/systemPagePermissionWorkspace.spec.ts`、`frontend/tests/unit/systemPermissionsPage.spec.ts`。

- [ ] 写 RED。点击目录和普通行的「配置权限」时分别读取节点 UI 配置，可新增、编辑、删除。断言抽屉未请求旧 `/permissions`，DOM 无「查看权限」「兼容关系」「范围与字段」及裸权限码。权限不足、读错、提交冲突、无候选都有独立状态。
- [ ] 运行 `pnpm --dir frontend exec vitest run tests/unit/systemPagesPage.spec.ts tests/unit/systemPagePermissionWorkspace.spec.ts tests/unit/systemPermissionsPage.spec.ts`。RED 预期是目录缺入口和旧请求仍存在。
- [ ] 名称列用局部行内布局承接原有展开图标和缩进。固定同一行，焦点与键盘行为由 Element Plus 保持。长名称提供完整读值，用共享表格的聚焦横向滚动处理窄屏。
- [ ] 用共享表格列出权限项、说明、操作、状态、角色使用和行操作，使用 `BusinessForm/BusinessField` 区分新增和编辑。统一确认删除、保存、取消和关闭。失败用中文 Toast，字段问题贴字段，版本冲突保留草稿。调用配置预览时显示影响范围，保存采用新合同。
- [ ] 重跑 Vitest、`pnpm ui-primitives:check`，在 1440×900 和 390×844 检查图标与标题同一基线、长标题、键盘和焦点。提交 `feat(iam-ui): rebuild page permission editor and table`。

## Task 5 · 实现可逆的角色授权树

**文件**

- 修改 `frontend/src/modules/platform/components/RoleUiPermissionTree.vue`、`frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`、`frontend/src/modules/platform/pages/SystemRolesPage.vue`。
- 新建 `frontend/src/modules/platform/roleTreeSelection.ts`。测试 `frontend/tests/unit/roleUiPermissionSelection.spec.ts`、`frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts` 和 `frontend/tests/unit/rolePermissionMatrix.spec.ts`。

- [ ] 写 RED fixtures。目录 X 含菜单 1、菜单 2、详情页 D。菜单 1 两个权限项，权限项 A 有新增和编辑。目录 Y 含另一个原有选择。只勾 A 新增，保存操作集合只有该一项，页面和目录标为带入。只勾菜单 1 时 SQL 只有显式页，其他授权原样保持。再分别验证项内批选、保留入口、取消带入菜单、取消目录 X、搜索过滤、清空与回读。
- [ ] 运行 `pnpm --dir frontend exec vitest run tests/unit/roleUiPermissionSelection.spec.ts tests/unit/v27RoleAuthorizationDrawer.spec.ts tests/unit/rolePermissionMatrix.spec.ts`，确认派生勾选不能撤销、过滤后误提交等旧行为触发新断言。
- [ ] 用受控 Element Plus Tree 和稳定匹配键实现。纯函数 `applyRoleTreeChange(draft, change, uiNodes): RoleTreeDraft` 对完整目录作精确变更。目录和页面勾选新增入口，派生勾选的撤销先按完整树计算影响，确认才修改草稿。权限项批量只取当前项已发布操作，操作行只改指定配对。
- [ ] 草稿状态展示直接勾选、由下级带入、未选。目录和菜单的取消确认列出受影响中文名称，其他角色的选择独立。详情页保持独立节点，两个工作区页面身份分别授予。保留历史选项的失效提示，并支持清理，取消原有筛选不重建草稿。
- [ ] 一个保存动作调用既有角色 PUT。日常抽屉只请求角色授权与页面目录等必要信息。旧能力编辑从既有角色技术治理交互独立进入，继续执行原有校验。测试保存、重开、历史选择、只读、键盘及直接/带入标签。重跑命令后提交 `feat(iam-ui): edit reversible role authorization tree`。

本任务用以下回归向量核对直接选择。派生状态和分支影响从完整目录另行计算。

```ts
const oneOperation = {
  pages: [],
  ui_permissions: [{ permission_key: 'people.employee', operations: ['create'] }],
}
const alsoKeepPageEntry = { ...oneOperation, pages: ['hr-employees'] }
const onlyPageEntry = { ...alsoKeepPageEntry, ui_permissions: [] }
// 取消唯一操作，从 oneOperation 得到空草稿，从 alsoKeepPageEntry 得到 onlyPageEntry。
```

## Task 6 · 完成全前端业务权限盘点和种子

**文件**

- 修改 `frontend/src/router/registry.ts`、`scripts/generate_action_manifest.mjs`、`docs/generated/registered-resources.json`、`backend/app/Modules/IAM/Authorization/registeredResources.generated.php`、`backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`。
- 修改 `frontend/src/authorization/uiBusinessPermissionCatalog.ts`、`scripts/audit_ui_business_permission_manifest.mjs`、`scripts/tests/audit_ui_business_permission_manifest.test.mjs`、生成的 UI 权限 TS/PHP/JSON/SQL。组件首批定位在缺陷报告的招聘、设置、消息、候选和绩效链接，后续按 CSV 各页定位实施。
- 修改 `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`、`backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php`。测试 `backend/tests/Feature/IAM/V27FrontendUiPermissionCatalogSyncTest.php`、`backend/tests/Feature/Install/InstallCommandTest.php`。
- 新建 `docs/superpowers/evidence/2026-12-05-v27-ui-control-coverage.csv`，更新菜单候选为已复核安装基线，记录各项差异及发布证据。

- [ ] 对照候选数据验证 17 目录、26 逻辑菜单、38 注册页、55 节点，以及账号安全、四个基础页、七个详情和双工作区。加生成器测试，显示名称变化不得生成新目录身份。发布数据使用已存在的目录码、父级、顺序、默认显隐和详情归属，首次安装与增量共用当前目录编译器。
- [ ] CSV 每行记录 `page_code, control_id, control_label, source_path, control_type, disposition, permission_key, operation_key, evidence`。判定值为 `REGISTERED`、`INFRASTRUCTURE`、`INTRINSIC`，后二者注明理由。覆盖 38 页和共享布局，逐项排查 8 个零登记页与 48 个无字面消费配对。页面/动作数量以最终实盘为准。
- [ ] 写 RED 门禁 fixtures。一个已登记权限有两个操作却只消费一个，一个真实按钮缺登记，一个共享组件动态映射跨页面。读取实际源定位与 CSV 确认映射。静态规则覆盖显式控件，动态映射用确定配对、源码定位和实际渲染测试验收。
- [ ] 为缺口补精确 UI 声明和消费。先用招聘新增按钮、公司设置 Tab、候选详情 Tab 和绩效发布做样例。断言隐藏 Tab/区块不发自己的请求，直接访问 URL/query 不选中隐藏 Tab，授权的同级控件正常。后端数据读取、业务状态、API 响应和已有表单依赖按原合同处理。
- [ ] 首装显式补全普通角色预置，如薪资审批人获得预置职责要求的已发布面板与审批 UI 操作。对普通既有角色，增量以差异审批为唯一授予依据。已隐藏、改名、移动、管理员下架以及撤销过的选择在重复同步后保持。验证 `hrms:install`、`iam:sync-catalog --dry-run`、`iam:seed-role-presets` 的首装、升级保留状态及幂等路径。
- [ ] 运行 `pnpm actions:generate`、`pnpm ui-permissions:generate`、`pnpm openapi:generate` 与对应检查和 Node 测试，按盘点增量跑 Vitest 与安装 PHPUnit。通过后提交 `feat(iam): complete menu and business-control seed coverage`。

## Task 7 · 验收真实 HTTP、MySQL 8.4 和浏览器

**文件**

- 修改 `backend/tests/Integration/IAM/MySql84FrontendBusinessPermissionTest.php`、`backend/tests/Support/MySql84/iam_browser_fixture.php`、`backend/tests/Support/MySql84/v27-iam-expected-tests.json`、`frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts`。
- 更新 `evidence/v27-page-permission-remediation/README.md`，附脱敏测试日志、运行标识与关键截图。

- [ ] 用 `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration` 在隔离 MySQL 8.4 完成首装、增量升级、撤销事务、版本冲突、原子审计和重复同步。若新增 JUnit 用例，同一提交更新精确身份清单。
- [ ] 真实浏览器连接单次运行的合成 MySQL 8.4 和实际 Laravel，用 `backend/tests/Support/MySql84/iam_browser_fixture.php` 预置用户及角色。预置脚本要求空的 `v27_iam_browser_<run-id>` 库、MySQL 8.4 和 UTC 会话。MySQL 集成 runner 默认会清理库，浏览器使用独立短生命周期库与服务。设置 `HRMS_BACKEND_URL` 及 `V27_IAM_BROWSER_ADMIN_PASSWORD`、`V27_IAM_BROWSER_READER_PASSWORD`、`V27_IAM_BROWSER_TOTP`（值只在进程环境），核对 `/v1/health` 和库身份后运行下方 Playwright 命令。
- [ ] 验证一条真实闭环。管理员在目录和页面 CRUD 权限 → 角色授予单个操作、保存并重开 → 绑定合成普通用户 → 用户得到该侧栏和控件，兄弟入口和操作隐藏，受保护 API 仍拒绝 → 管理员取消带入菜单及目录 → 使用该角色的用户更新投影后选择消失。覆盖后台有旧能力的角色撤销、目录入口单选、隐藏详情深链、权限下架和恢复。
- [ ] 验证原「分配角色」问题。完整非风险表单提交 200、保存绑定并即时回显。SoD 先确认，再用相同草稿及幂等键提交。触发服务端 422/403/409 的负例检查中文 Toast 可见，输入留存，无意外授权。记录 request_id 时脱敏。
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
| 1 · 权限项 CRUD | D01、D09 | 2、4、7 · 从新增到下架和恢复，角色生效状态原子变化 |
| 2 · 移除查看权限和兼容关系 | D02、D10 | 1、4、5、7 · 普通抽屉请求与 DOM |
| 3 · 抽屉样式采用系统设计 | D03 | 4、7 · 表格原语、草稿和 Toast，桌面与窄屏 |
| 4 · 树图标和名称同行 | D04 | 4、7 · 两种视口的图标与标题位置 |
| 5 · 目录也能维护权限项 | D05 | 2、3、4、7 · 系统与手工目录、真实侧栏消费 |
| 6 · 自由选择与取消 | D06、D08、D10、D11 | 1、3、5、7 · 直接/带入、分支撤销、旧能力保留、复制与再次打开 |
| 7 · 目录、菜单、页面、权限种子 | D07、D09 | 2、3、6、7 · 全业务控件 CSV、干净首装、增量、幂等 |
| 先前反馈 · 用户有效角色分配及 Toast | 回归 | 7 · 真实绑定、SoD、422/403/409 可见 |

## Superpowers 文档自审

- 规格覆盖已逐项映射到 D01–D11、RED 用例和真实验收。目录模板的消费者与路径、菜单和详情撤销范围、全局版本与角色版本的含义已在合同和任务中对齐。
- 占位检查覆盖执行命令、文件路径、验收状态。执行日志、迁移、ADR 和覆盖 CSV 属于确认后任务。
- 复核后补齐单操作授权、无角色选择快照阻断保存、删除再恢复、代码同步保留覆盖、真实接口继续拒绝和主分支架构门禁现状。
- 产品确认点为目录自身显示、权限项批量选择及菜单/目录撤销范围。用户确认方案与计划后启动 Task 0，再按 Superpowers 的隔离工作树、TDD 和复核流程执行。
