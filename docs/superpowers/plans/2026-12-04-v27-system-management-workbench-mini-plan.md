# 系统管理工作台整改 Mini Plan

> 后续实施按步骤完成定向 RED → GREEN，再运行受影响门禁和真实闭环。本文件记录调查和实施方案，基线为 `8d51855b`。

**目标** 统一用户抽屉样式，修复重复关闭确认，用一棵树完成角色授权，将页面与权限治理整合到同一工作区，并同步菜单及动作权限投影。

**设计依据** V2.6 的 Element Plus 原语和对象选择器规则、V2.7 的编译白名单和单一授权投影、IAM UTC 绑定日期及目录发布锁。图 1–6 用于定位界面和用户操作。

## 当前实现

| 需求 | 当前调用、状态与消费方 | 底层影响 |
| --- | --- | --- |
| 1 用户与角色样式 | `SystemUsersPage` 持有选中账号和预览状态。`UserRoleDrawer` 读取绑定实例和历史，使用版本化 PUT 保存草稿。`UserPermissionPreview` 消费服务端投影，外层默认「保存」只会关闭。 | 同一角色可以有多条绑定，范围、UTC 有效期、历史和分配参数按实例存储。预览与 `/me/permissions` 共用投影。切换账号时，晚到的响应也涉及账号数据边界。 |
| 2.1 重复确认 | 授权抽屉监听 `FormDrawer.close-request` 又打开自己的确认框。角色基本资料使用 `FormDialog` 且固定 `dirty=true`。两种共享弹层还会在 Element Plus 关闭过渡中重入关闭检查。 | 涉及两个用户入口。共享原语服务其他页面，关闭状态、继续编辑、提交中保护和焦点恢复都需要回归。 |
| 2.2–2.4 角色授权树 | `RoleAuthorizationDrawer` 读取角色授权、页面/动作、能力、服务归属与组织选项。`RolePageTree` 用 `menu_group` 组织叶节点，搜索会裁切树。页面勾选只更新 `pageCodes`，`requestSave` 要求另有查看能力。 | 同时影响树勾选、角色草稿和全量替换请求。搜索漏掉的旧键可能随保存实际被撤销。角色写入随后重算成员权威绑定，影响预览、导航、页内动作和直接 API。 |
| 3.1 权限 CRUD 与归属 | `SystemPermissionsPage` 管理能力元数据/生命周期，`PagePermissionDrawer` 管理单个页面的动作发布关系。当前「关联页面」加载页面选项后打开后者，选项本身未证明支持该权限。 | `related_pages` 允许多页与服务关系。真正改归属可能改变具体 API 的发布状态，以及某个角色是否还拥有该动作的有效页面。两个独立 PUT 也会产生版本竞争和中间状态。 |
| 3.2 页面树与合并入口 | `GET /v1/system/pages` 同时返回分页 `items` 和按 `parent_id` 组织的 `tree`，页面主要显示平表。旧页面码和动作键进入编译目录、发布目录及 `/me/permissions`。 | 页面树筛选可能丢掉父目录。直接删除旧路由、停用旧发布页或复制动作归属都会影响存量角色、旧深链或具体 API 的可用性。 |

源文件见各任务。授权抽屉的双确认来源已静态确认。普通页面复选框在当前源码可交互，截图中的单次失败原因及共享弹层的重入表现留给浏览器复现。

## Impact Map

### 直接修改

- 用户管理三个组件、角色基本信息表单、授权抽屉及树组件、共享弹层的关闭生命周期。
- 页面及权限两个路由入口的共同工作区、页面树、权限详情与归属编辑。`PermissionProjection::buildMenus()` 负责合并标准菜单投影。
- IAM 页面目录读契约及页面权限写契约，相关控制器和 `PagePermissionService`。同步 `docs/openapi/iam.yaml`、`docs/openapi/openapi.yaml` 和 `frontend/src/generated/api.ts`。

### 关联检查

- 绑定和角色变更影响 `AuthorizationMaterializer`、旧会话、用户预览、角色成员与当前操作者的权限刷新。验收以提交后的当前版本和实际 HTTP 结果为准。
- 菜单读取依次经过已发布目录、`PermissionProjection`、`MeController`、`session` 和导航树。旧链接的 `pageAccessGuard` 和工作区内 `ActionGate` 各有自己的判定。
- 动作可执行性依次经过编译归属、`iam_page_actions`、页面及目录发布状态、`RequireCapability` 和有效授权。核对授权页与资源关联页的角色/权限反查。

### 确认无需修改

- 沿用 `RoleAuthorizationService::replace`、`AdminProtectionGuard`、用户绑定事务及账号/任职区分。角色授权请求继续传页面码及能力记录。
- 沿用页面和能力的生命周期、发布锁、审计、UTC 日期及 payroll/workflow 规则。页面树需要的布局使用工作区内的 Element Plus 树表。其他页面沿用现有 `DataTable`。

### 风险 / 注意点

- V2.7 原方案要求页面管理和权限管理分入口，UI 指南要求角色授权固定四入口。本次确认的界面变更覆盖这两处操作说明。实施时同步 `docs/05-ui-guidelines.md`，并在原 V2.7 计划标记这两个 UI 决策由本计划接续。ADR-0042 的五项运行时判定继续适用。 [UI 指南](../../05-ui-guidelines.md) · [原 V2.7 计划](2026-11-30-v27-iam-permission-remediation-implementation-plan.md) · [ADR-0042](../../adr/0042-v27-iam-resource-catalog-and-role-governance.md)
- 「同时有目录权限」按目前的目录模型实现为祖先同步显示，运行时菜单由可进入且可显示的子页面派生。同一树内，页面和动作仍落成不同的显式写入值。若业务要求可单独持久化目录授权，需复审 ADR-0042。
- 「归属页面」指已注册的页面动作关系。多页共享保持可见，查看能力仍由页面注册决定，服务权限放在同一工作区的「服务或未关联」区域。归属变更仅匹配同一个已编译的 `method + path + capability`。

## Mini Plan

### 1. 统一用户管理抽屉并锁定账号状态

**文件** `frontend/src/modules/platform/pages/SystemUsersPage.vue`、`components/UserRoleDrawer.vue`、`components/UserPermissionPreview.vue`，复用 `BusinessForm`、`BusinessField` 与现有对象选择器。

- [ ] 在 `systemUsersPage.spec.ts`、`userPermissionPreview.spec.ts` 补现有测试覆盖不足的交互。权限预览只显示「关闭」。模拟先打开 A 后打开 B、A 后返回，B 的预览保持为 B。读取失败在当次抽屉内显示重试。
- [ ] 分配角色按绑定实例组织当前绑定、添加、差异和历史。绑定实例使用稳定的渲染键，现有 `binding_id` 保持到提交。保持同一角色多绑定、`FIXED`/`BINDING` 参数、按当前待办和 UTC 半开区间语义。样式只用 V2.5 令牌与 Element Plus。预览沿用服务端页面和授权明细，同一能力的范围、字段、来源保持分行，区分唯一能力数与授权记录数。
- [ ] 预览请求绑定用户 ID 与打开序号，忽略关闭后或切换账号后的旧响应。用只读页脚插槽接入共享取消路径。绑定成功后沿用列表刷新和目标账号重读，检查旧会话撤销及新会话的权限预览。 [用户管理](../../../frontend/src/modules/platform/pages/SystemUsersPage.vue) · [分配角色](../../../frontend/src/modules/platform/components/UserRoleDrawer.vue) · [用户预览控制器](../../../backend/app/Modules/IAM/Http/Controllers/PermissionPreviewController.php)

### 2. 收敛关闭确认

**文件** `frontend/src/shared/ui/FormDrawer.vue`、`FormDialog.vue`、`frontend/src/modules/platform/pages/SystemRolesPage.vue`、`components/RoleAuthorizationDrawer.vue`。

- [ ] 用真实 Element Plus 组件在 `sharedUiPrimitives.spec.ts` 写 RED。覆盖用户触发关闭、接受放弃、父级保存成功后关闭及重新打开。单测区分 `before-close` 请求与过渡的 `close` 通知。
- [ ] 从角色授权抽屉移除自己的放弃框。基本资料按打开时的表单快照计算 `dirty`，覆盖新增、编辑和复制现有入口。共享弹层把 X、Esc、遮罩和 Cancel 交给一次关闭检查，由 `closed` 执行焦点恢复。保留 `close-request` 事件，检查 `NoticesPage` 和 `NoticeComposer` 的现有调用。
- [ ] 浏览器分别复现基本资料弹窗和授权抽屉。继续编辑保留草稿，接受放弃只关闭一次，干净表单和保存成功直接关闭，保存中关闭入口保持受控。 [V2.6 弹层契约](../../adr/0041-v26-design-system-and-employee-navigation.md) · [共享抽屉](../../../frontend/src/shared/ui/FormDrawer.vue) · [共享弹窗](../../../frontend/src/shared/ui/FormDialog.vue)

### 3. 重建角色授权树及差异规则

**文件** `backend/app/Modules/IAM/Http/Controllers/PageAdminController.php`，`frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`、`RolePageTree.vue`，以及原 `RoleActionMatrix.vue` 的在用交互。范围和字段分别复用 `RoleScopeEditor.vue`、`RoleFieldPolicyEditor.vue`。

- [ ] `PageCatalogApiTest` 加真实多级目录、详情页、隐藏菜单页、未发布节点及非可授权基础页。扩展现有 `GET /v1/pages/catalog` 响应，新增 `directories` 和 `assignable_page_codes`。目录取 `PageCatalogRepository::publishedPages()` 中的真实目录节点，包含 `page_code`、`parent_code`、`name_zh`、`sort_order`。可授权码使用 `PermissionResourceCatalog::assignablePageCodes()`，动作沿用 `action_definitions`。现有 `pages` 和版本含义可继续供旧消费者使用。
- [ ] 用稳定键渲染目录、页面和动作。用 `parent_code` 组织目录，未挂目录的页面放在根部，`detail_of` 只作关联提示。目录随子树已选状态显示选中/半选。选中页面只选该页及必需查看能力，选中动作则同时准备该动作、该页和必需查看能力。目录无向下批授语义。原有同页低风险全选若保留，只作用于显式选择的页面并沿用风险过滤。搜索保留命中祖先，通过受控勾选或节点事件更新完整草稿。
- [ ] 对一项点击形成候选差异。先复用风险确认及范围、字段编辑，任何取消均保留此前草稿。复用已有匹配 grant。新增 grant 使用合法最小值作为可审阅草稿，需要具体 ID 或绑定参数时由操作者选择，沿用 `AdminProtectionGuard` 的实际锚点、档位和有效期校验。移除四个顶部页签，在动作下展示范围和档位，现有服务能力可在同一抽屉继续查看与编辑其已有 grant。
- [ ] 撤销页面时沿用影响确认，校对其他已选页、查看能力及服务归属，按服务端规则拆分复合服务能力码。共享能力的多个树叶反映同一 grant 状态。显式撤销共享能力前展示影响页面及锚点，目录或服务归属读取不全时保留旧记录并让服务端最终校验。保存预览展示具体新增、撤销、锚点或字段变更，包括总数不变的修改。
- [ ] 继续一次 `PUT /v1/roles/{code}/authorization`，发送 `expected_version`、`catalog_version`、完整 `pages`、完整 `capabilities` 和幂等键。冲突保留草稿并提示复核。提交成功后的刷新失败应明确显示「已提交，刷新失败」，避免误重写。测试结果联到同一成员的当前授权绑定、旧/新会话、权限预览以及业务 API。 [角色授权抽屉](../../../frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue) · [页面目录](../../../backend/app/Modules/IAM/Http/Controllers/PageAdminController.php) · [角色原子写](../../../backend/app/Modules/IAM/Services/RoleAuthorizationService.php)

### 4. 合并工作区并同步菜单、页面授权和动作权限

**文件** `frontend/src/modules/platform/pages/SystemPagesPage.vue`、`SystemPermissionsPage.vue`、`pages/index.ts`、`frontend/src/router/navigation.ts`，以及 `backend/app/Modules/IAM/Authorization/PermissionProjection.php`。现有两个 router registry 项提供原页面码和能力门禁。

- [ ] 先用 `V27PermissionProjectionTest` 固定升级前四类账号及全部动作映射。合并后在 `PermissionProjection::buildMenus()` 计算两个页面是否通过现有页面和目录菜单可见校验，再选唯一可见目标。两者都可见时用 `system-pages`。只有一个可见时用其原路径。均隐藏时无入口，已授权的隐藏页面仍能走原深链。合并发生在构建目录之前，使 `children`、`pages` 和目录首路径一致。前端兼容缺失 `menus` 的旧响应时复用相同优先规则，标准响应直接消费服务端投影。
- [ ] `/system/pages` 和 `/system/permissions` 使用同一工作区及权限组件。主路由显示页面树。页面侧已有的「配置权限」继续按 `iam.permission.read` 和 `system.pages.configure-permissions` 开放，无需另有 `system-permissions` 页面 grant。能力元数据和生命周期操作沿用原 `system-permissions` 页面访问和各动作门禁。权限专用入口只请求权限目录及其 `related_pages` 可用数据，页面目录请求仍经 `iam.page.read` 门禁。保留 `system-pages`、`system-permissions` 两个可审计页面身份。统一入口用工作区的默认名称「页面与权限」，已有自定义名称沿用当前可见目标的发布值。合成测试覆盖自定义名称、两个入口分属不同目录、合并后的空目录和首个可访问路径。
- [ ] 使用 `/system/pages` 已有 `tree` 渲染目录与页面。服务器筛选只返回命中节点时，用同目录版本的完整树补齐祖先，祖先仅作定位。保留服务端实际匹配数，分页或局部结果保持父子层级。页面展开按需加载该页权限，使用已有 `related_page` 筛选，保留权限列表查询、反查角色与共享状态。请求按当前筛选和展开节点归属，旧响应不能覆盖新结果。
- [ ] 每个按钮沿用动作矩阵中的页面码和动作键，从相应 `page_actions`/`allowed_actions` 读取。切换成同一个 Vue 工作区后，动作按钮仍按原作用上下文门禁，后端按具体路由能力和发布状态判定。配置权限的同一个 PUT 有两个既有动作归属，保留两边的语义。 [作用域投影](../../../backend/app/Modules/IAM/Authorization/PermissionProjection.php) · [路由注册表](../../../frontend/src/router/registry.ts) · [动作清单](../../generated/action-input.json)
- [ ] 在隔离 MySQL 上用既有发布命令预览新装及存量升级。由于入口合并在投影层完成，预期目录同步报告两个已有页面及动作关系保留，`role_pages`、`role_capabilities` 和权威绑定的授权元组无意外差异。运行权限写操作后按现有版本刷新工作区和 `/me/permissions`。若 `iam:sync-catalog --dry-run` 出现页面/动作退役、重挂或角色授权变化，先核对编译输入与 `iam_pages`、`iam_page_actions`、当前发布 revision。当前方案的映射保持原编译归属，因 OpenAPI 新增字段而更新生成 API 类型。如执行中变动注册元数据或动作归属，同一变更修正 registry、OpenAPI、`docs/generated/action-input.json`、运行 `pnpm actions:generate` 并核对发布后的动作记录与 API。普通同步对已经配置的页面可能不会自动补发缺失动作，验收必须读取实际发布记录。 [目录同步](../../../backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php) · [API 发布状态](../../../backend/app/Modules/IAM/Authorization/PageCatalogRepository.php)

#### 动作权限矩阵

下列路径均以 `/v1` 开头。页面入口分别还需要 `iam.page.read`、`iam.permission.read` 及对应页面授权。

| 原页面码 | 动作键 | API | 能力 |
| --- | --- | --- | --- |
| `system-pages` | `system.pages.create` | `POST /system/pages` | `iam.page.create` |
| `system-pages` | `system.pages.update` | `PATCH /system/pages/{pageCode}` | `iam.page.update` |
| `system-pages` | `system.pages.publish` | `POST /system/pages/{pageCode}/publish` | `iam.page.publish` |
| `system-pages` | `system.pages.disable` | `POST /system/pages/{pageCode}/disable` | `iam.page.disable` |
| `system-pages` | `system.pages.delete` | `DELETE /system/pages/{pageCode}` | `iam.page.delete` |
| `system-pages` | `system.pages.sync` | `POST /system/pages/sync` | `iam.page.sync` |
| `system-pages` | `system.pages.configure-permissions` | `PUT /system/pages/{pageCode}/permissions` | `iam.page.bind-permission` |
| `system-permissions` | `system.permissions.create` | `POST /system/permissions` | `iam.permission.create` |
| `system-permissions` | `system.permissions.update` | `PATCH /system/permissions/{code}` | `iam.permission.update` |
| `system-permissions` | `system.permissions.retire` | `POST /system/permissions/{code}/retire` | `iam.permission.retire` |
| `system-permissions` | `system.permissions.activate` | `POST /system/permissions/{code}/activate` | `iam.permission.activate` |
| `system-permissions` | `system.permissions.bind-page` | `PUT /system/pages/{pageCode}/permissions` | `iam.page.bind-permission` |
| `system-permissions` | `deleteAdminPermissionDraft` | `DELETE /system/permissions/{code}` | `iam.permission.retire` |

### 5. 在权限编辑里选择并维护归属页面

**文件** `frontend/src/modules/platform/components/PermissionEditDialog.vue`、`PagePermissionDrawer.vue`，`backend/app/Modules/IAM/Http/Controllers/PermissionAdminController.php`、`Services/PermissionAdminService.php`、`PagePermissionService.php`。关联预览复用现有 `AuthorizationPreviewController` 与页面权限影响计算。

- [ ] 在 `V27PermissionAdminApiTest` 和 `V27PagePermissionApiTest` 写 RED。覆盖查看能力只读、共享能力多页、服务权限无合法候选、同能力但不同 API 的页面不可承接、来源或目标版本过期零写入，以及合格改归属对其他有效页和角色 grant 的影响。
- [ ] 权限编辑中的紧凑选择器在首次打开加载 `GET /v1/system/permissions/{code}?include=page_options`，返回足以展示已有关联与可选编译动作的信息。选中动作关系时将来源与目标按页和动作键标识。中文元数据继续走既有 PATCH。页面下创建或关联已有白名单能力，未发布草稿先走现有新增/启用流程，再允许绑定。显示「已创建草稿」「已关联」等各自提交结果。已发布能力沿用退役，只有现有规则允许的草稿可硬删。
- [ ] 单页关联和解除写入继续走 `PUT /v1/system/pages/{pageCode}/permissions`。明确将已有关系改归属时，在该请求增设可选 `move_from`，包含 `page_code`、`action_key`、`expected_version`、`target_action_key`。路径指定目标页，外层版本指定目标页与目录，`actions` 继续是目标页的关系集合。变更应通过一次确认显示来源、目标和受影响角色，复用既有授权变更预览路径，为该请求补充相同的来源参数和现有二级绑定能力检查。写入时重新计算影响。
- [ ] 在 `CatalogPublicationLock` 内校验当前目录和两页版本，按稳定顺序锁页与关系，校验来源和目标的发布链、编译 API/能力、活动状态及权限。只处理选中的动作关系，来源转为 `RETIRED`，目标按合法动作键发布，其他关系和历史保留。按变更后的目录重新计算具体 API 归属，并检查纯页面动作持有角色是否仍有有效拥有页。该条件受破坏时回传影响并保留原关系，由管理员通过现有角色授权流程先处理。已由其他页或服务承接的共享能力保留。复用现有角色影响和审计逻辑，一次提交两页版本、一条目录 revision 和含两页的审计。409、异常、重复提交及并发目录发布都验证无部分写入。
- [ ] 更新 OpenAPI 请求、选项、影响返回、版本冲突和阻止原因，运行 `pnpm openapi:generate`。前端保存后刷新来源、目标、未关联分组、角色反查和当前 `/me/permissions`。保留有冲突的选择供复核，禁止把旧版本静默替换后再次提交。 [权限控制器](../../../backend/app/Modules/IAM/Http/Controllers/PermissionAdminController.php) · [关系写入](../../../backend/app/Modules/IAM/Services/PagePermissionService.php) · [事务锁](../../adr/0045-iam-catalog-publication-transaction-lock.md)

## 验证方案

| 检查 | 需保留的证据 |
| --- | --- |
| 用户分配与预览 | 同一角色两个绑定、相邻 UTC 边界、版本 409、旧请求不串账号、旧会话失效与新权限。桌面和窄屏的抽屉截图。 |
| 角色两种弹层 | X、Esc、遮罩和取消各一次确认。继续编辑、接受放弃、成功保存、保存中和恢复焦点。 |
| 角色授权树 | 空草稿直接选页面/高风险动作、取消风险确认、搜索前后无误撤权、受保护角色、共享/服务能力、旧数据、锚点 ID 与档位越权拒绝。一次 PUT、角色版本、审计与成员有效权限均可核对。 |
| 入口和权限同步 | 对仅页面、仅权限、两者都有、两者皆无逐一比较升级前后 `menus`、`accessible_pages`、`page_actions`、有效权限元组、旧深链、按钮和对应具体 API。再覆盖双方菜单的显隐组合、仅具读取、某动作退役、页面停用、刷新后会话失效。基线本身的拒绝理由保留原始证据。 |
| 页面权限及目录写 | 真实页面/目录树搜索和排序，含被筛掉的祖先、详情页、隐藏/停用分支。一组权限生成或关联、编辑、改归属、解除或退役。故障及并发下两页和 revision 一致，非法/未经确认的写入无副作用。 |

前端测试从仓库根运行。按动作所在的新交互位置更新 `systemRolesPage.spec.ts`、`v27RoleAuthorizationDrawer.spec.ts`、`systemPagesPage.spec.ts`、`systemPermissionsPage.spec.ts`、`systemUsersPage.spec.ts`、`sharedUiPrimitives.spec.ts`、`userPermissionPreview.spec.ts` 和 `navigation.spec.ts` 中对应行为断言。

```powershell
pnpm test:unit
pnpm typecheck
pnpm lint
$env:VITE_API_MODE = "http"
pnpm --dir frontend build
pnpm ui-primitives:check
pnpm page-model:check
pnpm page-components:check
pnpm actions:check
pnpm openapi:lint
pnpm openapi:validate
pnpm openapi:check
git diff --check
```

从 `backend` 运行定向功能、契约及静态门禁。

```powershell
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/PageCatalogApiTest.php tests/Feature/IAM/RoleAuthorizationApiTest.php tests/Feature/IAM/V27PageAdminApiTest.php tests/Feature/IAM/V27PagePermissionApiTest.php tests/Feature/IAM/V27PermissionAdminApiTest.php tests/Feature/IAM/V27PermissionProjectionTest.php tests/Feature/IAM/V27UserRoleBindingApiTest.php tests/Feature/IAM/V27CatalogSyncTest.php tests/Contract tests/Architecture/V27IamGovernanceTest.php
../.tools/php/php.exe vendor/bin/pint --test
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
../.tools/php/php.exe artisan capability:audit
../.tools/php/php.exe artisan arch:test
```

真实证据复用现有隔离 MySQL 8.4 和 Playwright fixture。至少执行一条完整角色授权闭环、一条页面权限改归属闭环，以及四类账号访问矩阵。同一套合成数据记录 HTTP 状态、作用中的版本、DB 权限/关系和审计。并发复用 `MySql84CatalogPublicationRaceTest` 的多连接同步方式，观察其中一方实际等待、回滚后接手和 409。浏览器从 `frontend` 运行 `pnpm exec playwright test -c playwright.real.config.ts --project=real-chromium --no-deps tests/e2e/real/v27-iam-localization.spec.ts`，更新该 spec 的入口和选择器以验证合并后的真实行为。记录源码版本和退出码，失败记 `FAIL`，未执行记 `NOT RUN`。

**本阶段状态** 静态调查及方案已写入。代码、契约生成、浏览器复现、MySQL 闭环与实现验证门禁均为 `NOT RUN`。
