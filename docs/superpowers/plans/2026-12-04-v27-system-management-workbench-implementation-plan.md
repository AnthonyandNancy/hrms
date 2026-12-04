# Implementation Plan

> 基线 `8d51855b`。执行以已确认的 [系统管理工作台整改 Mini Plan](2026-12-04-v27-system-management-workbench-mini-plan.md) 为准。实际验证状态见 Execution Log。

## 1. Goal

- 让「用户与角色」的分配角色和权限预览符合现有 Element Plus 设计体系，保留按绑定实例管理角色、有效期、范围和历史的行为。
- 角色基本资料与授权抽屉的每次脏表单关闭只触发一次放弃确认。角色授权在一棵目录 → 页面 → 动作树中完成，勾选页面自动准备查看能力，勾选动作自动准备所属页和查看能力，祖先目录同步呈现勾选状态。范围与字段档位在对应节点内维护，顶部四个切换页签移除。
- 两个旧入口复用「页面与权限」工作区。侧栏最多出现一个可见入口。权限 CRUD 和合法的归属页面变更在工作区完成。合并前后按账号核对菜单、可进入页面、13 个动作的权限值、存量授权、旧深链和直接 API 的实际结果。
- 范围边界涵盖既有管理后台和 IAM 所有权、单一编译目录、现有角色写入口与发布锁。仓库规则约束员工自助、第二套 IAM、业务算法及业务数据变更。本次使用现有数据库结构、UI 原语和依赖。

## 2. Current Understanding

| 功能 | 当前触发者、数据和消费方 | 确认的影响 |
| --- | --- | --- |
| 用户绑定与预览 | `SystemUsersPage` 持有当前账号。分配抽屉装载绑定实例与历史，版本化 PUT 原子保存。预览读取 `PermissionPreviewController` 的服务端投影，默认确认按钮只关闭弹层。 | 账号切换与请求先后顺序影响预览隔离。角色多绑定、参数、UTC 半开有效期、会话失效和审计属于现有写入语义。 |
| 弹层关闭 | 角色授权抽屉和共享 `FormDrawer` 分别负责放弃确认。角色基本资料固定为脏状态。两种共享弹层在 Element Plus 的 `before-close` 与过渡 `close` 上均调用关闭检查。 | 共享原语的变更影响其他消费者的关闭、提交中保护和焦点恢复。 |
| 角色授权 | `RoleAuthorizationDrawer` 装载角色授权、页面目录、能力及归属和组织选项。`RolePageTree` 按 `menu_group` 排列，搜索裁切树。页面节点只更新页面码，保存时另行检查查看能力。 | 全量替换使用完整页面及能力集合。搜索期间遗漏旧键可能触发实际撤权。保存后 `RoleAuthorizationService::replace` 重算成员权威绑定，影响预览、会话及业务 API。 |
| 导航及动作 | 发布目录 → `PermissionProjection` → `MeController` → session store → 侧栏。`pageAccessGuard` 判断路由，`ActionGate` 消费页面动作投影，后端按已发布的具体 API 归属及 `RequireCapability` 校验。 | 菜单可见性、页面准入、动作执行、对象范围、字段档位分别判断。直接删除旧页面身份会影响存量角色、深链及动作的已发布归属。 |
| 页面与权限维护 | `GET /v1/system/pages` 提供分页 `items` 和目录 `tree`，前端主视图以平表显示。权限维护页操作能力元数据与生命周期，`PagePermissionDrawer` 另行管理单页动作发布关系。 | 筛选结果可能缺失祖先。`related_pages` 可含多页及服务关系。关联页面选项需要校验编译匹配，归属变更涉及两页版本、具体 API 发布状态和角色实际可用动作。 |

双确认的调用链已静态定位。当前普通页面的复选框可交互，截图中的单次失败原因及共享弹层过渡重入表现留给 Coding 时的浏览器复现。原 V2.7 计划和 UI 指南中的「两个入口」与「四页签」由本次已确认的交互接续。ADR-0042 的五项运行时判定和 ADR-0045 的发布锁继续适用。 [UI 指南](../../05-ui-guidelines.md) · [原 V2.7 计划](2026-11-30-v27-iam-permission-remediation-implementation-plan.md) · [ADR-0042](../../adr/0042-v27-iam-resource-catalog-and-role-governance.md) · [ADR-0045](../../adr/0045-iam-catalog-publication-transaction-lock.md)

## 3. Implementation Steps

步骤中的文件为计划范围。以每步的最小回归用例开始，观察失败原因后再改实现。步骤 3 与 5 的同一步内同步 OpenAPI 和类型生成，步骤 6 汇总真实证据。

### Step 1

#### Target

- `frontend/src/modules/platform/pages/SystemUsersPage.vue` 的账号选择、权限预览打开及绑定保存后刷新。
- `frontend/src/modules/platform/components/UserRoleDrawer.vue`、`frontend/src/modules/platform/components/UserPermissionPreview.vue` 的表单布局、预览和页脚。
- 测试 `frontend/tests/unit/systemUsersPage.spec.ts`、`frontend/tests/unit/userPermissionPreview.spec.ts`。

#### Current Behavior

角色抽屉已经按绑定记录写入。预览抽屉使用通用确认页脚，晚到的读取响应可能更新已切换账号的预览内容。

#### Change

1. 先覆盖关闭按钮、读取失败重试和并发打开 A/B 的响应倒序。每次打开记录账号 ID 和请求序号，成功、失败和加载状态都只更新当前打开的请求。关闭时失效旧序号，重试绑定当前账号。通过共享页脚插槽使用单一「关闭」动作。
2. 复用 `BusinessForm`、`BusinessField`、紧凑对象选择器和 V2.5 令牌。按当前绑定、添加、差异和历史组织抽屉。已有记录使用 `binding_id`，新增记录使用稳定渲染键。保留同角色多绑定、`FIXED` / `BINDING` 参数、当前待办和 UTC 半开区间。
3. 预览使用服务端页面和授权明细，同能力按范围、字段和来源分行，分别显示能力数和授权记录数。原子保存后复用列表刷新及账号重读。

#### Reason

分配与预览共享视觉和弹层规范，同时把用户级数据隔离落实到每次异步请求。

#### Risk

按角色码合并行会丢失绑定实例。丢弃已有 `binding_id` 或重算 UTC 日期会改变保存结果。旧响应可能造成账号内容串读。

#### Verification

运行本步两个前端用例和 `V27UserRoleBindingApiTest`。检查双绑定、相邻 UTC 边界、过期版本 409、历史和授权明细。真实浏览器验收桌面与窄屏，并对照绑定保存后的旧会话失效及新会话权限。

### Step 2

#### Target

- `frontend/src/shared/ui/FormDrawer.vue`、`frontend/src/shared/ui/FormDialog.vue` 的 `requestClose`、`handleCloseEvent`、`restoreFocus`。
- `frontend/src/modules/platform/pages/SystemRolesPage.vue` 的角色新增、编辑、复制表单，`frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue` 的放弃确认。
- 测试 `frontend/tests/unit/sharedUiPrimitives.spec.ts`、`frontend/tests/unit/systemRolesPage.spec.ts`、`frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts`。关联检查 `frontend/src/modules/reporting/pages/NoticesPage.vue` 和 `frontend/src/modules/reporting/components/NoticeComposer.vue`。

#### Current Behavior

共享弹层的关闭通知重走关闭检查，授权抽屉另有一层确认。角色资料每次打开即被视为有修改。

#### Change

1. 用真实 Element Plus 组件使用户关闭、继续编辑、接受放弃、父级保存后关闭与重新打开用例先失败。
2. `before-close` 处理 X、Esc、遮罩，页脚取消调用同一个 `requestClose`。`close` 只处理过渡通知，`closed` 恢复焦点。复用共享放弃框及正在提交时的受控关闭，保留 `close-request` 事件约定。
3. 用打开时的表单快照计算角色资料的真实 `dirty`。移除授权抽屉自己的放弃框，把关闭与放弃交给共享原语。

#### Reason

关闭请求只有一次状态决策，Element Plus 的过渡事件和焦点恢复各自遵守生命周期。

#### Risk

关闭事件的消费者可能依靠当前事件时机。确认框退场、保存完成和快速重新打开可能交错。

#### Verification

分别在角色资料弹窗和授权抽屉验证 X、Esc、遮罩、取消、继续编辑、确认放弃、干净关闭、保存后关闭、保存中保护和焦点恢复。回归两个通知消费者现有的关闭路径。 [共享抽屉](../../../frontend/src/shared/ui/FormDrawer.vue) · [共享弹窗](../../../frontend/src/shared/ui/FormDialog.vue)

### Step 3

#### Target

- `backend/app/Modules/IAM/Http/Controllers/PageAdminController.php` 的 `catalog()`，复用 `PageCatalogRepository::publishedPages()`、`PermissionResourceCatalog::assignablePageCodes()`。
- `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`、`frontend/src/modules/platform/components/RolePageTree.vue` 和 `frontend/src/modules/platform/components/RoleActionMatrix.vue` 中在用的动作交互。复用 `RoleScopeEditor.vue`、`RoleFieldPolicyEditor.vue`。
- `docs/openapi/iam.yaml`、`docs/openapi/openapi.yaml`、`frontend/src/generated/api.ts` 中页面目录的现有操作与响应。
- 测试 `backend/tests/Feature/IAM/PageCatalogApiTest.php`、`backend/tests/Feature/IAM/RoleAuthorizationApiTest.php`、`frontend/tests/unit/systemRolesPage.spec.ts`、`frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts`。

#### Current Behavior

`GET /v1/pages/catalog` 提供页面、动作和目录版本。授权树把 `menu_group` 当分组，勾选页面后还需另选查看能力。动作、范围和字段位于独立页签。

#### Change

1. 为现有目录响应增加 `directories` 和 `assignable_page_codes`，保持 `pages`、`action_definitions` 及版本语义。目录从真实已发布目录读取 `page_code`、`parent_code`、`name_zh`、`sort_order`。可授权页面码继续由编译白名单给出。在改动所在步骤运行 `pnpm openapi:generate`。
2. 使用稳定键构建目录、页面、动作树。按 `parent_code` 组装，未挂目录的页面放根部，`detail_of` 用于关联提示。选中页面表示该页和必需查看能力。选中动作再带上该动作、所属页和查看能力。目录根据后代派生全选或半选状态，目录节点仅用于展开、定位和呈现状态。现有同页低风险全选若在树中保留，沿用该页和风险过滤。搜索保留命中祖先，节点事件只编辑完整草稿中的受影响项。
3. 点击形成候选差异，复用已匹配 grant。新增项以合法最小范围和字段值作为待审阅草稿。需要锚点 ID 或绑定参数时显示既有对象选择。继续复用风险提示、范围及字段编辑、保护角色和有效期校验。取消任何确认保留原草稿。将范围和字段嵌入相关动作或服务能力区域，移除四个顶部页签。
4. 撤销页面前核对其他已选页面、查看能力及服务归属。按服务端规则处理复合服务能力码。共享能力的动作叶子反映同一 grant，显式撤销时列出受影响页面和锚点。归属读取不完整时保留已有记录并交给服务端判定。保存预览显示具体增、撤、锚点或档位变化，覆盖总数相同的差异。
5. 复用一次 `PUT /v1/roles/{code}/authorization`，含 `expected_version`、`catalog_version`、完整页面和能力集合及幂等键。冲突保留草稿待复核。提交成功而刷新失败时显示已提交及刷新失败的分别结果，再走刷新路径。

#### Reason

授权树按资源实际归属帮助操作者完成授权，写入仍由现有角色服务和保护规则统一校验。

#### Risk

筛选后的局部树会导致误撤权。把目录持久化为 grant 会改变目录模型。额外授予共享能力或选择过宽默认锚点会扩大有效权限。

#### Verification

覆盖真实多级目录、详情页、隐藏菜单页、未发布节点、非可授权基础页、空草稿选页面、选高风险动作以及取消确认。验证搜索保存保留隐藏选中项、共享和服务能力、受保护角色、锚点与档位越权拒绝。真实闭环核对单次 PUT、审计、成员有效授权、旧新会话、预览及相关业务 API。 [页面目录](../../../backend/app/Modules/IAM/Http/Controllers/PageAdminController.php) · [角色服务](../../../backend/app/Modules/IAM/Services/RoleAuthorizationService.php)

### Step 4

#### Target

- `backend/app/Modules/IAM/Authorization/PermissionProjection.php` 的 `buildMenus()`。
- `frontend/src/modules/platform/pages/SystemPagesPage.vue`、`frontend/src/modules/platform/pages/SystemPermissionsPage.vue`、`frontend/src/modules/platform/pages/index.ts` 的工作区、权限区域和路由组件映射。
- `frontend/src/router/navigation.ts` 的 `visibleNavigationFromProjection()` 缺少服务端菜单时的兼容路径。比对 `frontend/src/router/registry.ts` 和已编译动作清单。
- 测试 `backend/tests/Feature/IAM/V27PermissionProjectionTest.php`、`backend/tests/Feature/IAM/V27PageAdminApiTest.php`、`backend/tests/Feature/IAM/V27CatalogSyncTest.php`、`frontend/tests/unit/navigation.spec.ts`、`frontend/tests/unit/systemPagesPage.spec.ts`、`frontend/tests/unit/systemPermissionsPage.spec.ts`。

#### Current Behavior

两个页面分别发布和显示，各有页面、菜单、动作身份。页面管理主要消费平表，权限页在单独页面提供元数据、关联和反查。

#### Change

1. 先用旧基线固定四类账号与 13 项动作映射。两个页面各自通过现有页面授权和目录菜单可见检查后，在组装目录树前选择唯一目标。两者可见选 `system-pages`，仅一项可见选其原路径，两者均隐藏时侧栏无该入口。授权过的隐藏页面可由原深链进入。默认显示「页面与权限」，当前可见目标配置的自定义名称优先。目录 `children`、`pages` 和首路径使用同一选择结果。前端仅在 `menus` 缺失时应用相同优先规则，存在的空菜单照常消费。
2. 两个路由共享工作区，入口上下文仍使用原页面码。页面区仅按原页面准入和 `iam.page.read` 加载。`system-pages` 下「配置权限」由 `iam.permission.read` 和 `system.pages.configure-permissions` 控制，即使账号没有 `system-permissions` 页面 grant。能力元数据和生命周期沿用 `system-permissions` 页面及各动作门禁，授权满足时在工作区展示。权限专用入口按权限目录和 `related_pages` 提供可访问内容。
3. 复用 `GET /v1/system/pages` 的 `tree` 和 Element Plus 树表，显示真实目录、父子页面和排序。用同目录版本的完整树补齐筛选遗漏的祖先，仅标记为定位行。显示服务端匹配总数，并在分页中维持层级。页面展开时按 `related_page` 加载权限，保留共享关系和角色反查。响应需与当前筛选、版本和展开节点相符。
4. 同步工作区里的全部按钮与 `page_actions` / `allowed_actions`。将下面每项原页面和动作键传给原门禁。配置权限的同一 PUT 具有两个编译归属，保留其各自前置条件。直接 API 继续校验具体路由能力、动作发布状态及有效授权。
5. 在隔离 MySQL 做新装与存量升级的目录同步预览。对照编译目录、`iam_pages`、`iam_page_actions`、发布 revision、`role_pages`、`role_capabilities` 及权威绑定授权元组。预期两个页面与动作记录继续存在，侧栏变化由投影实现。既有页面的普通同步可能保留缺失的动作关系，实际发布记录与 HTTP 响应都要取证。真实写入后按既有版本刷新工作区和 `/me/permissions`。若发现需要调整编译归属或存量授权，按 Plan Adjustment 提交新增范围。获批后将 registry、OpenAPI、`docs/generated/action-input.json` 和 `pnpm actions:generate` 产物同批更新并复核发布结果。

##### 动作权限矩阵

| 原页面码 | 动作键 | API | 能力 |
| --- | --- | --- | --- |
| `system-pages` | `system.pages.create` | `POST /v1/system/pages` | `iam.page.create` |
| `system-pages` | `system.pages.update` | `PATCH /v1/system/pages/{pageCode}` | `iam.page.update` |
| `system-pages` | `system.pages.publish` | `POST /v1/system/pages/{pageCode}/publish` | `iam.page.publish` |
| `system-pages` | `system.pages.disable` | `POST /v1/system/pages/{pageCode}/disable` | `iam.page.disable` |
| `system-pages` | `system.pages.delete` | `DELETE /v1/system/pages/{pageCode}` | `iam.page.delete` |
| `system-pages` | `system.pages.sync` | `POST /v1/system/pages/sync` | `iam.page.sync` |
| `system-pages` | `system.pages.configure-permissions` | `PUT /v1/system/pages/{pageCode}/permissions` | `iam.page.bind-permission` |
| `system-permissions` | `system.permissions.create` | `POST /v1/system/permissions` | `iam.permission.create` |
| `system-permissions` | `system.permissions.update` | `PATCH /v1/system/permissions/{code}` | `iam.permission.update` |
| `system-permissions` | `system.permissions.retire` | `POST /v1/system/permissions/{code}/retire` | `iam.permission.retire` |
| `system-permissions` | `system.permissions.activate` | `POST /v1/system/permissions/{code}/activate` | `iam.permission.activate` |
| `system-permissions` | `system.permissions.bind-page` | `PUT /v1/system/pages/{pageCode}/permissions` | `iam.page.bind-permission` |
| `system-permissions` | `deleteAdminPermissionDraft` | `DELETE /v1/system/permissions/{code}` | `iam.permission.retire` |

页面入口分别要求 `iam.page.read` 或 `iam.permission.read` 及各自的页面授权。 [动作清单](../../generated/action-input.json) · [路由注册表](../../../frontend/src/router/registry.ts) · [菜单投影](../../../backend/app/Modules/IAM/Authorization/PermissionProjection.php)

#### Reason

单入口由既有授权投影产生，页面树和权限关系可以同屏操作。两种页面身份仍提供明确的权限审计和兼容路径。

#### Risk

合并若发生在原授权检查之前，可能隐藏唯一可进入的路径。沿用当前路由码判断所有按钮会漏掉原权限或误开放跨入口操作。两个页面在不同目录时，去重可能留下空目录或无效首路径。

#### Verification

对仅页面、仅权限、两者都有、两者皆无四类账号，逐一比较 `menus`、`accessible_pages`、`page_actions`、有效授权元组、两个深链、按钮及具体 API。另测隐藏组合、分属不同目录、自定义名称、空目录、首路径、仅读取、动作退役、页面停用和会话失效。保留拒绝状态及原因。用真实树数据验证筛选祖先、隐藏/停用分支、详情页、分页和排序。

### Step 5

#### Target

- `frontend/src/modules/platform/components/PermissionEditDialog.vue`、`frontend/src/modules/platform/components/PagePermissionDrawer.vue`，以及步骤 4 的工作区保存后刷新路径。
- `backend/app/Modules/IAM/Http/Controllers/PermissionAdminController.php` 的 `show()` 与 `replacePagePermissions()`，`backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php` 的 `previewPage()` 与二级权限检查。
- `backend/app/Modules/IAM/Services/PermissionAdminService.php` 的 `pageOptions()`，`backend/app/Modules/IAM/Services/PagePermissionService.php` 的 `previewRelationChange()`、`replace()` 和现有影响计算。
- `docs/openapi/iam.yaml`、`docs/openapi/openapi.yaml`、`frontend/src/generated/api.ts` 的权限详情、变更预览和页面权限操作。
- 测试 `backend/tests/Feature/IAM/V27PermissionAdminApiTest.php`、`backend/tests/Feature/IAM/V27PagePermissionApiTest.php` 与步骤 4 的两个前端工作区测试。

#### Current Behavior

权限详情的 `include=page_options` 返回页面选项，当前关联操作转入单页配置。页面权限 PUT 校验目标页及目录版本，沿现有发布锁更新一页。变更预览计算单页关系的影响。

#### Change

1. 打开编辑时按需读 `GET /v1/system/permissions/{code}?include=page_options`。使用编译动作关系给紧凑选择器提供页面和动作，归属候选匹配相同的 `method + path + capability`。查看能力由页面注册确定，展示为只读。多页共享保留，服务权限或未关联项在工作区的对应区域维护。
2. 能力中文元数据沿用现有 PATCH，新增和启用沿用生命周期接口。页面下可创建合法白名单草稿或关联已有能力。草稿可按规则启用后绑定，界面区分草稿已创建和关系已发布。解除页面关系走现有页面权限 PUT，已发布能力按现有规则退役，允许硬删的草稿继续使用原 DELETE。
3. 明确改归属时，在既有 `PUT /v1/system/pages/{pageCode}/permissions` 上增加可选 `move_from`，含来源 `page_code`、`action_key`、`expected_version` 及 `target_action_key`。URL 指定目标页，原请求的页版本与目录版本继续指定目标上下文，`actions` 仍为目标页关系集合。让现有 `POST /v1/system/authorization/preview-change` 接受同一移动参数及两页影响，沿用二级绑定能力校验。确认时显示来源、目标、发布变化和受影响角色，写入时重新核对。
4. 在 `CatalogPublicationLock` 内按稳定顺序锁页与动作关系，校验两页和目录版本、各自发布链、源关系、候选白名单、能力启用状态和操作者权限。来源关系置为 `RETIRED`，目标按现有发布规则生效。按变更后的目录重算具体 API 归属。如果纯页面动作的现有持有角色失去其最后一个有效拥有页，则返回影响并回滚，由管理员先通过原角色流程处理。其他页或服务承接的授权及审计历史保留。一次事务提交两页版本、一条目录 revision 与记录两页的审计。
5. 更新现有操作的选项、请求、影响、409 和阻止原因，运行 `pnpm openapi:generate`。成功后刷新来源、目标、未关联区域、角色反查及当前 `/me/permissions`。冲突保留用户选择和版本提示，由用户复核后重新提交。

#### Reason

归属选择维护实际发布关系，同一事务处理来源和目标，避免中间状态和隐式撤销角色权限。

#### Risk

能力码相同但 API 不同可能造成错误发布。预览与实际写入使用不同校验会产生过时确认。两页锁顺序不一致会引入竞争，单页错误处理也可能留下部分写入。

#### Verification

覆盖只读查看能力、共享多页、服务权限无候选、同能力不同 API 的拒绝、未授权或未经确认、来源/目标/目录版本过期、重复提交和两个发布通道竞争。对每种失败核对两页、关系、revision、有效授权和审计。成功样例验证旧关系退役、新关系发布及仍由其他页或服务承接的权限。

### Step 6

#### Target

- `frontend/tests/e2e/real/v27-iam-localization.spec.ts` 的真实工作区、抽屉、角色授权和权限变更场景。合成账号及页面选项需要补齐时，范围包括现有 `backend/tests/Support/MySql84/iam_browser_fixture.php`。
- `backend/tests/Integration/IAM/MySql84CatalogPublicationRaceTest.php` 的既有多连接和测试用例，可在保留用例身份的前提下补充本次竞争断言。复用 `scripts/v27_mysql84_evidence.sh`、`backend/phpunit.mysql.xml` 和 `frontend/playwright.real.config.ts`。
- `docs/05-ui-guidelines.md` 的角色授权交互和系统管理入口说明，`docs/superpowers/plans/2026-11-30-v27-iam-permission-remediation-implementation-plan.md` 的相应 UI 决策接续引用。本计划维护证据路径和执行记录。

#### Current Behavior

真实浏览器验收分别访问旧页面/权限入口，并使用四种浏览器尺寸。现有 MySQL 8.4 runner 以固定用例身份核验结果。项目文档仍描述两个入口和四个固定授权入口。

#### Change

1. 更新受影响的浏览器选择器并补齐实际写入和相关拒绝断言。用已发布目录与合成账号执行角色授权闭环、权限改归属闭环、四类账号访问矩阵，采集实际 HTTP、版本、数据库关系和审计。
2. 使用真实隔离 MySQL 验证重复提交、两页与版本一致性，并复用已有多连接用例观察发布锁等待、回滚接手及 409。新装与存量升级各保留 `iam:sync-catalog --dry-run` 及有效投影的对照。runner、fixture 和其证据以专用测试运行隔离，证据只记录合成数据及清理状态。
3. 同步以上两处文档中受变更影响的 UI 决策，保留原发布、权限边界和 ADR 引用。执行第 5 节列出的门禁，在本计划的 Execution Log 记录实际命令、源码版本、退出码和证据位置。

#### Reason

单测、真实服务和已发布目录分别验证不同层面。发布锁的竞争、旧会话、新会话和深链必须以运行结果确认。

#### Risk

浏览器截图无法证明具体动作的 API 权限。历史成功结果无法证明本次版本。新增 MySQL 证据用例身份会牵涉 runner 的校验范围，出现此类需要时走 Plan Adjustment。

#### Verification

执行第 5 节的验收项。真实角色授权、改归属和访问矩阵要有正反 HTTP 结果及提交后效果。并发需观察实际等待和退出结果。执行记录明确标注 `PASS`、`FAIL` 或 `NOT RUN`。

## 4. Changed Files Tracking

本表根据最终工作区差异填写。`Action` 使用 `Add`、`Modify` 或 `Delete`。

| File | Action | Change |
| --- | --- | --- |
| `backend/app/Modules/IAM/Authorization/PermissionProjection.php` | Modify | 只在可见菜单投影中合并两个工作区入口，保留路由准入和动作键。 |
| `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php` | Modify | 为页面动作改归属接入现有只读预览和绑定授权检查。 |
| `backend/app/Modules/IAM/Http/Controllers/PageAdminController.php` | Modify | 目录响应补充目录层级及可授权页面码。 |
| `backend/app/Modules/IAM/Http/Controllers/PermissionAdminController.php` | Modify | 校验两页移动请求的版本、动作键及确认标志。 |
| `backend/app/Modules/IAM/Services/PagePermissionService.php` | Modify | 按发布锁原子变更关系、维护版本与审计，并检查孤立授权。 |
| `backend/app/Modules/IAM/Services/PermissionAdminService.php` | Modify | 按编译 API 和能力关系返回可选归属页面和动作。 |
| `backend/tests/Architecture/V27IamGovernanceTest.php` | Modify | 同步工作区承载方式的架构断言。 |
| `backend/tests/Contract/PagePermissionCoverageTest.php` | Modify | 用完整角色键集合核对预设覆盖契约。 |
| `backend/tests/Feature/IAM/PageCatalogApiTest.php` | Modify | 验证目录层级和可授权候选。 |
| `backend/tests/Feature/IAM/V27CatalogSyncTest.php` | Modify | 对齐基线中的 14 个预设角色。 |
| `backend/tests/Feature/IAM/V27PagePermissionApiTest.php` | Modify | 验证改归属、预览、拒绝、零部分写入和幂等。 |
| `backend/tests/Feature/IAM/V27PermissionAdminApiTest.php` | Modify | 验证合法目标及页面关联权限读取。 |
| `backend/tests/Feature/IAM/V27PermissionProjectionTest.php` | Modify | 验证菜单显隐、四类页面准入与完整动作映射。 |
| `backend/tests/Integration/IAM/MySql84CatalogPublicationRaceTest.php` | Modify | 在原并发用例中验证真实改归属竞争、回滚和目录预览。 |
| `backend/tests/Support/MySql84/iam_browser_fixture.php` | Modify | 补齐真实浏览器的合成角色、分侧运营账号及目录状态。 |
| `docs/05-ui-guidelines.md` | Modify | 记录工作区与单树授权的操作规范。 |
| `docs/openapi/iam.yaml` | Modify | 同步 IAM 维护契约中的目录、关系预览和移动字段。 |
| `docs/openapi/openapi.yaml` | Modify | 同步主 OpenAPI 契约中的目录、关系预览和移动字段。 |
| `docs/superpowers/plans/2026-11-30-v27-iam-permission-remediation-implementation-plan.md` | Modify | 接续 V2.7 原计划中的系统入口及授权页签决策。 |
| `frontend/src/generated/api.ts` | Modify | 重新生成 IAM 目录和关系变更类型。 |
| `frontend/src/modules/platform/components/PermissionEditDialog.vue` | Modify | 在权限编辑中选择来源与新归属，预览并确认版本化发布。 |
| `frontend/src/modules/platform/components/RoleActionMatrix.vue` | Modify | 复用动作的风险识别和授权定义。 |
| `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue` | Modify | 维护单树授权草稿、内联范围与字段、风险确认及保存差异。 |
| `frontend/src/modules/platform/components/RolePageTree.vue` | Modify | 构建目录、页面和动作树并呈现祖先勾选状态。 |
| `frontend/src/modules/platform/components/UserPermissionPreview.vue` | Modify | 改用关闭页脚，展示服务端提供的授权明细及重试。 |
| `frontend/src/modules/platform/components/UserRoleDrawer.vue` | Modify | 按绑定实例整理表单、有效期、差异和历史。 |
| `frontend/src/modules/platform/pages/SystemPagesPage.vue` | Modify | 显示页面树、筛选祖先和页面关联权限操作。 |
| `frontend/src/modules/platform/pages/SystemPermissionsPage.vue` | Modify | 复用权限 CRUD 并按当前页面限定查询及创建候选。 |
| `frontend/src/modules/platform/pages/SystemRolesPage.vue` | Modify | 用表单快照识别角色资料脏状态。 |
| `frontend/src/modules/platform/pages/SystemUsersPage.vue` | Modify | 隔离切换账号与重试中的预览响应。 |
| `frontend/src/modules/platform/pages/index.ts` | Modify | 让两个既有注册页使用共同工作区。 |
| `frontend/src/router/navigation.ts` | Modify | 对缺少菜单字段的投影兼容侧栏入口合并。 |
| `frontend/src/shared/ui/FormDialog.vue` | Modify | 通过共享关闭请求控制放弃确认和焦点。 |
| `frontend/src/shared/ui/FormDrawer.vue` | Modify | 移除退场重新请求关闭的路径，保护关闭及焦点状态。 |
| `frontend/src/stores/session.ts` | Modify | 同步落地路径、服务端菜单及兼容投影。 |
| `frontend/tests/e2e/real/v27-iam-localization.spec.ts` | Modify | 以真实 Chromium 验证访问矩阵、角色授权与归属移动。 |
| `frontend/tests/unit/LoginView.spec.ts` | Modify | 使用缺失菜单字段的旧载荷验证登录落地。 |
| `frontend/tests/unit/navigation.spec.ts` | Modify | 验证合并入口的显隐和兼容落地。 |
| `frontend/tests/unit/rolePermissionMatrix.spec.ts` | Modify | 验证单树内动作和相关交互。 |
| `frontend/tests/unit/routeRegistry.spec.ts` | Modify | 验证两个旧路由使用相应入口组件。 |
| `frontend/tests/unit/sessionPageGuard.spec.ts` | Modify | 验证隐藏深链和权威空菜单的独立判定。 |
| `frontend/tests/unit/sharedUiPrimitives.spec.ts` | Modify | 验证关闭、继续编辑、放弃及提交期间行为。 |
| `frontend/tests/unit/systemPagesPage.spec.ts` | Modify | 验证目录树与保留筛选祖先。 |
| `frontend/tests/unit/systemPermissionsPage.spec.ts` | Modify | 验证页面候选、关系预览、确认及权限门禁。 |
| `frontend/tests/unit/systemRolesPage.spec.ts` | Modify | 验证角色基本资料与授权的入口和状态。 |
| `frontend/tests/unit/systemUsersPage.spec.ts` | Modify | 验证预览重试与并发账号隔离。 |
| `frontend/tests/unit/userPermissionPreview.spec.ts` | Modify | 适配预览关闭与加载状态。 |
| `frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts` | Modify | 验证单树页面和动作、共享权限、放弃与高风险确认。 |
| `frontend/tests/unit/v27UserRoleBindings.spec.ts` | Modify | 验证共享日期控件、绑定请求及抽屉标题。 |
| `docs/superpowers/plans/2026-12-04-v27-system-management-workbench-implementation-plan.md` | Add | 记录实施步骤、实际文件、计划调整和验收结果。 |
| `frontend/src/modules/platform/pages/SystemPagePermissionWorkspace.vue` | Add | 将页面树和权限维护组合为共用工作区。 |
| `frontend/src/modules/platform/pages/SystemPermissionWorkspaceEntry.vue` | Add | 为权限旧深链提供独立的注册组件。 |
| `frontend/tests/unit/systemPagePermissionWorkspace.spec.ts` | Add | 验证访问边界、单页关联权限及共用内容。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/catalog-dry-run/manual-cleanup.txt` | Add | 记录诊断库的资源清理。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/catalog-dry-run/seeded-fixture.json` | Add | 记录合成目录和账号的造数摘要。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/catalog-dry-run/source-hashes.txt` | Add | 记录验收时相关源码摘要。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/factoryhr-denied.txt` | Add | 记录目录预览前的 MySQL 诊断运行的持久库访问被拒的预检。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/git-provenance.txt` | Add | 记录目录预览前的 MySQL 诊断运行的Git 基线和工作区摘要。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/mysql-preflight.txt` | Add | 记录目录预览前的 MySQL 诊断运行的MySQL 版本、时区与事务隔离预检。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/observer-preflight.txt` | Add | 记录目录预览前的 MySQL 诊断运行的锁等待观测预检。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/preflight-resources.txt` | Add | 记录目录预览前的 MySQL 诊断运行的隔离资源的初始状态。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/resource-labels.txt` | Add | 记录目录预览前的 MySQL 诊断运行的Docker 资源标签。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/source-hashes.txt` | Add | 记录目录预览前的 MySQL 诊断运行的验收源码摘要。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/summary.txt` | Add | 记录目录预览前的 MySQL 诊断运行的退出状态与资源清理。 |
| `evidence/v27-iam-mysql84/416259dd7349c78bee040c48/test-results.txt` | Add | 记录目录预览前的 MySQL 诊断运行的用例统计或失败原因。 |
| `evidence/v27-iam-mysql84/473585f1f066495b00072e0b/factoryhr-denied.txt` | Add | 记录运行账号被拒绝访问持久库。 |
| `evidence/v27-iam-mysql84/473585f1f066495b00072e0b/git-provenance.txt` | Add | 记录门禁运行的代码基线。 |
| `evidence/v27-iam-mysql84/473585f1f066495b00072e0b/mysql-preflight.txt` | Add | 记录隔离库版本、会话时区及事务隔离。 |
| `evidence/v27-iam-mysql84/473585f1f066495b00072e0b/observer-preflight.txt` | Add | 记录锁等待观测账号的预检。 |
| `evidence/v27-iam-mysql84/473585f1f066495b00072e0b/preflight-resources.txt` | Add | 记录 runner 资源隔离预检。 |
| `evidence/v27-iam-mysql84/473585f1f066495b00072e0b/resource-labels.txt` | Add | 记录运行域的 Docker 资源标签。 |
| `evidence/v27-iam-mysql84/473585f1f066495b00072e0b/source-hashes.txt` | Add | 记录验收时相关源码摘要。 |
| `evidence/v27-iam-mysql84/473585f1f066495b00072e0b/summary.txt` | Add | 记录本次 MySQL 集成验收和资源清理结果。 |
| `evidence/v27-iam-mysql84/473585f1f066495b00072e0b/test-results.txt` | Add | 记录真实集成用例及断言统计。 |
| `evidence/v27-iam-mysql84/475afe0f43c6bcf81288a228/factoryhr-denied.txt` | Add | 记录早期失败的 MySQL 运行的持久库访问被拒的预检。 |
| `evidence/v27-iam-mysql84/475afe0f43c6bcf81288a228/git-provenance.txt` | Add | 记录早期失败的 MySQL 运行的Git 基线和工作区摘要。 |
| `evidence/v27-iam-mysql84/475afe0f43c6bcf81288a228/mysql-preflight.txt` | Add | 记录早期失败的 MySQL 运行的MySQL 版本、时区与事务隔离预检。 |
| `evidence/v27-iam-mysql84/475afe0f43c6bcf81288a228/observer-preflight.txt` | Add | 记录早期失败的 MySQL 运行的锁等待观测预检。 |
| `evidence/v27-iam-mysql84/475afe0f43c6bcf81288a228/preflight-resources.txt` | Add | 记录早期失败的 MySQL 运行的隔离资源的初始状态。 |
| `evidence/v27-iam-mysql84/475afe0f43c6bcf81288a228/resource-labels.txt` | Add | 记录早期失败的 MySQL 运行的Docker 资源标签。 |
| `evidence/v27-iam-mysql84/475afe0f43c6bcf81288a228/source-hashes.txt` | Add | 记录早期失败的 MySQL 运行的验收源码摘要。 |
| `evidence/v27-iam-mysql84/475afe0f43c6bcf81288a228/summary.txt` | Add | 记录早期失败的 MySQL 运行的退出状态与资源清理。 |
| `evidence/v27-iam-mysql84/475afe0f43c6bcf81288a228/test-results.txt` | Add | 记录早期失败的 MySQL 运行的用例统计或失败原因。 |
| `evidence/v27-iam-mysql84/b8e4597f41a34794bbfb6e71/source-hashes.txt` | Add | 记录验收时相关源码摘要。 |
| `evidence/v27-iam-mysql84/b8e4597f41a34794bbfb6e71/summary.txt` | Add | 记录并发验收结果及资源清理。 |
| `evidence/v27-iam-mysql84/c5d528bcbeb5cafe296271d8/factoryhr-denied.txt` | Add | 记录首轮 MySQL 对照运行的持久库访问被拒的预检。 |
| `evidence/v27-iam-mysql84/c5d528bcbeb5cafe296271d8/git-provenance.txt` | Add | 记录首轮 MySQL 对照运行的Git 基线和工作区摘要。 |
| `evidence/v27-iam-mysql84/c5d528bcbeb5cafe296271d8/mysql-preflight.txt` | Add | 记录首轮 MySQL 对照运行的MySQL 版本、时区与事务隔离预检。 |
| `evidence/v27-iam-mysql84/c5d528bcbeb5cafe296271d8/observer-preflight.txt` | Add | 记录首轮 MySQL 对照运行的锁等待观测预检。 |
| `evidence/v27-iam-mysql84/c5d528bcbeb5cafe296271d8/preflight-resources.txt` | Add | 记录首轮 MySQL 对照运行的隔离资源的初始状态。 |
| `evidence/v27-iam-mysql84/c5d528bcbeb5cafe296271d8/resource-labels.txt` | Add | 记录首轮 MySQL 对照运行的Docker 资源标签。 |
| `evidence/v27-iam-mysql84/c5d528bcbeb5cafe296271d8/source-hashes.txt` | Add | 记录首轮 MySQL 对照运行的验收源码摘要。 |
| `evidence/v27-iam-mysql84/c5d528bcbeb5cafe296271d8/summary.txt` | Add | 记录首轮 MySQL 对照运行的退出状态与资源清理。 |
| `evidence/v27-iam-mysql84/c5d528bcbeb5cafe296271d8/test-results.txt` | Add | 记录首轮 MySQL 对照运行的用例统计或失败原因。 |
| `evidence/v27-iam-mysql84/d603aebfc375e70303f127c6/factoryhr-denied.txt` | Add | 记录运行账号被拒绝访问持久库。 |
| `evidence/v27-iam-mysql84/d603aebfc375e70303f127c6/git-provenance.txt` | Add | 记录门禁运行的代码基线。 |
| `evidence/v27-iam-mysql84/d603aebfc375e70303f127c6/mysql-preflight.txt` | Add | 记录隔离库版本、会话时区及事务隔离。 |
| `evidence/v27-iam-mysql84/d603aebfc375e70303f127c6/observer-preflight.txt` | Add | 记录锁等待观测账号的预检。 |
| `evidence/v27-iam-mysql84/d603aebfc375e70303f127c6/preflight-resources.txt` | Add | 记录 runner 资源隔离预检。 |
| `evidence/v27-iam-mysql84/d603aebfc375e70303f127c6/resource-labels.txt` | Add | 记录运行域的 Docker 资源标签。 |
| `evidence/v27-iam-mysql84/d603aebfc375e70303f127c6/source-hashes.txt` | Add | 记录验收时相关源码摘要。 |
| `evidence/v27-iam-mysql84/d603aebfc375e70303f127c6/summary.txt` | Add | 记录并发验收结果及资源清理。 |
| `evidence/v27-iam-mysql84/d603aebfc375e70303f127c6/test-results.txt` | Add | 记录真实集成用例和断言统计。 |
| `evidence/v27-iam-mysql84/f3b60556e6f40b66a9d9ae56/factoryhr-denied.txt` | Add | 记录竞争复现的失败运行的持久库访问被拒的预检。 |
| `evidence/v27-iam-mysql84/f3b60556e6f40b66a9d9ae56/git-provenance.txt` | Add | 记录竞争复现的失败运行的Git 基线和工作区摘要。 |
| `evidence/v27-iam-mysql84/f3b60556e6f40b66a9d9ae56/mysql-preflight.txt` | Add | 记录竞争复现的失败运行的MySQL 版本、时区与事务隔离预检。 |
| `evidence/v27-iam-mysql84/f3b60556e6f40b66a9d9ae56/observer-preflight.txt` | Add | 记录竞争复现的失败运行的锁等待观测预检。 |
| `evidence/v27-iam-mysql84/f3b60556e6f40b66a9d9ae56/preflight-resources.txt` | Add | 记录竞争复现的失败运行的隔离资源的初始状态。 |
| `evidence/v27-iam-mysql84/f3b60556e6f40b66a9d9ae56/resource-labels.txt` | Add | 记录竞争复现的失败运行的Docker 资源标签。 |
| `evidence/v27-iam-mysql84/f3b60556e6f40b66a9d9ae56/source-hashes.txt` | Add | 记录竞争复现的失败运行的验收源码摘要。 |
| `evidence/v27-iam-mysql84/f3b60556e6f40b66a9d9ae56/summary.txt` | Add | 记录竞争复现的失败运行的退出状态与资源清理。 |
| `evidence/v27-iam-mysql84/f3b60556e6f40b66a9d9ae56/test-results.txt` | Add | 记录竞争复现的失败运行的用例统计或失败原因。 |

## 5. Verification Checklist

各项实际结果和未覆盖场景见 Execution Log。

### 主流程

- [x] 角色分配抽屉按绑定实例呈现。定向测试验证保存载荷与账号切换的异步隔离。真实浏览器查看绑定及权限预览并关闭。
- [x] 定向测试覆盖角色资料和授权弹层的放弃确认。真实浏览器验证角色资料点击取消后只出现一次确认，继续编辑保留草稿，放弃后直接关闭。
- [x] 真实浏览器验证角色授权树直接选页面或动作并联动祖先，范围和字段就地呈现。单次 PUT 后重读实际持久化结果。
- [x] 真实浏览器验证「页面与权限」入口、页面树筛选、合法关联和归属发布。定向测试覆盖权限 CRUD、解绑和受限操作。

### 关联流程与边界

- [x] 定向测试覆盖绑定实例、UTC 有效期、版本冲突与绑定历史。真实库记录角色授权及归属关系的审计与前后差异。
- [x] 定向测试覆盖共享弹层的各关闭入口与过渡、保存中保护和重新打开。真实浏览器覆盖角色资料的取消、继续编辑和放弃。
- [x] 定向测试覆盖过滤、共享及服务授权、保护角色、页面归属、锚点和字段档位。真实浏览器覆盖筛选后直接勾选和高风险确认取消。
- [x] 实测四类账号的两个旧深链、工作区入口和代表性 API。测试核对两个注册页全部 13 个动作键、菜单显隐、自定义目录和名称。保存角色页面、能力、权威绑定和发布关系的数据库对照。
- [x] 定向测试覆盖页面停用、筛选保留祖先、动作退役、失败零部分写入。隔离 MySQL 验证并发发布与阻断孤立授权，真实浏览器验证重复提交及过期版本。
- [x] 使用合成数据完成 Chromium 与 MySQL 最小闭环。版本、HTTP、审计、门禁退出码及清理状态见 Execution Log。
- [ ] `NOT RUN`，实浏览器保存员工角色绑定后逐个验证目标账号的旧会话和新会话。浏览器逐一通过 X、Esc 和遮罩关闭两类角色表单，以及用逐条 HTTP 调用实测全部 13 个动作，也未执行。

### Test、Build、Lint、Typecheck

从仓库根目录运行前端、契约和静态门禁。单步 RED/GREEN 可用 `pnpm --dir frontend exec vitest run tests/unit/<文件名>.spec.ts` 指定文件。使用单独的 PowerShell 运行 HTTP 模式构建，避免影响当前会话的环境变量。

```powershell
pnpm test:unit
pnpm typecheck
pnpm lint
pwsh -NoProfile -Command '$env:VITE_API_MODE = "http"; pnpm --dir frontend build; exit $LASTEXITCODE'
pnpm ui-primitives:check
pnpm page-model:check
pnpm page-components:check
pnpm actions:check
pnpm openapi:lint
pnpm openapi:validate
pnpm openapi:check
git diff --check
```

从 `backend` 运行后端门禁，定向测试可在开发过程中选取单文件运行。

```powershell
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/PageCatalogApiTest.php tests/Feature/IAM/RoleAuthorizationApiTest.php tests/Feature/IAM/V27PageAdminApiTest.php tests/Feature/IAM/V27PagePermissionApiTest.php tests/Feature/IAM/V27PermissionAdminApiTest.php tests/Feature/IAM/V27PermissionProjectionTest.php tests/Feature/IAM/V27UserRoleBindingApiTest.php tests/Feature/IAM/V27CatalogSyncTest.php tests/Contract tests/Architecture/V27IamGovernanceTest.php
../.tools/php/php.exe vendor/bin/pint --test
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
../.tools/php/php.exe artisan capability:audit
../.tools/php/php.exe artisan arch:test
```

真实 MySQL 门禁从仓库根执行。对新装和存量数据的 `php artisan iam:sync-catalog --dry-run` 只在对应的隔离 runner 或专用浏览器测试实例内执行。使用既有浏览器 fixture 启动真实后端和前端，从 `frontend` 执行以下 Chromium 命令。 [真实浏览器 fixture 和运行配置](2026-12-04-v27-iam-authorization-ceiling-r07-evidence-localization-implementation-plan.md)

```bash
bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration
```

```powershell
pnpm exec playwright test -c playwright.real.config.ts --project=real-chromium --no-deps tests/e2e/real/v27-iam-localization.spec.ts
```

## Plan Adjustment

发现偏差时记录有证据支持的最小调整，再继续执行。

### Adjustment 1

- 原计划：Step 4 在标准投影助手中兼容缺失菜单。Step 5 沿用已有二级绑定能力检查。
- 新发现：缺失菜单时 session 走 `visibleNavigation`，兼容页面数据已丢失菜单显隐。普通 PAGE 预览要求 `iam.page.read`，与原绑定入口的能力组合有差异。
- 为什么需要调整：侧栏与落地路由须共享可见目标。改归属预览须支持原权限入口的合法绑定人群，并保持普通预览门禁。
- 新增修改范围：Step 4 增列 `frontend/src/stores/session.ts` 和 `frontend/tests/unit/sessionPageGuard.spec.ts`。Step 5 在现有预览控制器内，对 `move_from` 明确要求 `iam.permission.read` 与 `iam.page.bind-permission`，限定返回关系影响，保留原写入门禁和 MFA 检查。
- 确认状态：已确认。后续实现差异记录后继续。

### Adjustment 2

- 原计划在原页面组件及路由映射中实现共用工作区。
- 页面专用账号的回归测试发现共用容器会直接挂载完整权限目录，且原文件清单漏列该容器。
- 完整权限目录沿用 `system-permissions` 页面准入。页面专用账号可针对明确选择的页面查看及配置关联权限，配置继续使用原动作键。
- Step 4 增列 `frontend/src/modules/platform/pages/SystemPagePermissionWorkspace.vue` 和 `frontend/tests/unit/systemPagePermissionWorkspace.spec.ts`。用户已授权按实际阻力修订后继续执行。

### Adjustment 3 · 预设角色回归

Step 4 既有目录同步测试在基线已失败。提交 18dc2dfb 增加入职经办人后，预设角色由 13 增至 14，仅更新计划已列出的 `V27CatalogSyncTest.php` 预期值并显式断言新增预设。种子逻辑沿用当前实现。

### Adjustment 4 · 组件门禁与投影兼容

- 原计划由两个注册页面直接映射同一工作区，绑定表单使用共享表单规范。
- 页面组件审计要求原路由各有独立的注册组件。UI 原语审计要求有效期使用 `BusinessDatePicker`。全量 Vitest 复现无 `menus` 的旧投影和旧页面状态丢失导航。
- 增加 `SystemPermissionWorkspaceEntry.vue` 作为原权限路由的薄入口。绑定截止日期在空字符串和 DTO 的 `null` 间转换。对缺少 `menus` 的投影沿用已授权注册页并尊重 `menu_visible`。对明确返回的空 `menus` 使用空侧栏。更新登录用例以构造实际缺失字段的旧响应。
- 关联回归覆盖角色绑定、工作区路由、登录落地与侧栏。架构断言同步复用的工作区所在位置，角色契约测试同步基线预设键。

### Adjustment 5 · 页面内新增权限

- 原计划复用权限草稿 POST，入口可以在权限目录和页面下使用。
- 页面相关权限区域最初也枚举了整个编译目录。用例复现进入员工页仍能选择班次能力。
- 选定页面时将候选限定为该页面的读取和动作能力，提交前再按当前上下文检查候选。草稿启用和关系统一沿用既有操作，界面分别反馈创建与发布。新增断言位于 `systemPermissionsPage.spec.ts`。

### Adjustment 6 · 发布并发、重放与退役关系

- 原方案对归属写入使用现有幂等入口和发布锁，并兼容普通单页替换。
- 代码复核发现 MySQL 幂等读取可能早于发布锁建立快照。另有两个边界涉及重放时的权限检查，以及普通配置界面允许删除已退役的编译关系。
- 改归属在发布锁内使用当前读取检查受影响角色及其页面授权。控制器在读取幂等缓存前重验 `iam.permission.read` 和绑定资格，首次写入仍有锁内校验。归属写入保留来源退役行和审计。普通配置以后若明确移除该条仍在编译目录中的关系，预览与保存均按既有删除规则处理，审计保留历史。
- 修改限于 Step 5 至 Step 6 已列的权限控制器、关系服务及功能和并发用例。

### Adjustment 7 · 真实浏览器交互

- 权限编辑的归属选择器在共享表单网格内实测宽度为零。在 `PermissionEditDialog.vue` 中让选择器沿网格单元拉伸，保留共享表单的布局规则。
- 角色授权写入返回 HTTP 200 后，保存预览仍停留在页面上。真实 Chromium 报 `DataCloneError`。解除外层数组的代理后，授权记录仍是 Vue 代理。`RoleAuthorizationDrawer.vue` 按条复制字段均为标量的授权记录，再更新已保存快照。
- 以上组件及 `v27RoleAuthorizationDrawer.spec.ts` 均在原实施范围内。角色保存测试先复现关闭失败，再断言重读正确授权。浏览器复跑同时验证归属选择、角色保存和刷新。 [Chromium 复现](../../../output/playwright/v27-step6-c649944bb01e4fe4/role-clone-chromium-reproduction.json)

## Execution Log

### Step 1 Completed

**Modified** `SystemUsersPage.vue`、`UserRoleDrawer.vue`、`UserPermissionPreview.vue` 及对应单测。

**Changes** 按绑定实例呈现当前、编辑、差异与历史。使用 UTC 日期控件，预览支持重试并隔离晚到响应。

**Reason** 统一管理界面的视觉和关闭规则，并保持同角色多绑定与时间边界。

**Verification** 受影响 Vitest 和 PHPUnit 套件通过。验证多绑定、UTC 相邻边界、重试及跨账号请求倒序。

### Step 2 Completed

**Modified** `FormDrawer.vue`、`FormDialog.vue`、`SystemRolesPage.vue`、`RoleAuthorizationDrawer.vue` 及对应单测。

**Changes** 共享弹层负责一次关闭决策，角色资料按打开快照识别脏状态。

**Reason** Element Plus 的关闭请求与退场通知分别遵循各自的生命周期。

**Verification** 受影响 Vitest 套件覆盖干净和脏表单、继续编辑、放弃、外部关闭与提交中保护。

### Step 3 Completed

**Modified** `PageAdminController.php`、角色授权抽屉及树、OpenAPI 和相应用例。

**Changes** 页面目录补充真实目录层级与可授权页。权限树将查看、动作、范围和字段合在一个操作流，保存前逐项展示授权差异。

**Reason** 勾选页面和动作时完成所需的查看权限草稿，目录选中状态从已选后代派生。

**Verification** 受影响 Vitest、PHPUnit 和 OpenAPI 门禁通过。覆盖搜索草稿、共享与复合服务能力、高风险撤回和版本校验。

### Step 4 Completed

**Modified** `PermissionProjection.php`、工作区及两个路由组件、`navigation.ts`、`session.ts` 和相关用例。

**Changes** 合并可见导航项。两个路由继续使用各自的页面准入和动作键。页面关联权限读取以选中页面为范围。

**Reason** 让只有一侧权限的账号保留自己的入口，并将合并的影响限制在投影和工作区。

**Verification** 受影响 Vitest、PHPUnit 和页面门禁通过。覆盖菜单显隐、单侧准入、旧深链、动作投影与缺失菜单的兼容。

### Step 5 Completed

**Modified** 权限编辑、权限列表、IAM 权限控制器与服务、OpenAPI 和相关用例。

**Changes** 页内草稿候选按编译关系限定。归属选择复用现有预览和发布操作，在发布锁中检查授权、目录和两页版本，处理来源退役、目标关联和两端审计。

**Reason** 将页面关联的维护收进工作区，并在已有发布事务内校验角色影响和 API 归属。

**Verification** 定向单元、功能及契约测试通过，覆盖只读预览、确认提交、幂等重放、过期和孤立角色授权拦截。真实 MySQL 和浏览器结果在 Step 6 汇总。

### Step 6 Completed

**Modified** `v27-iam-localization.spec.ts`、`iam_browser_fixture.php`、`MySql84CatalogPublicationRaceTest.php`、UI 指南和原 V2.7 计划。

**Changes** 浏览器访问矩阵与发布场景使用隔离环境中的合成账号。既有并发套件验证两页归属写入与目录发布竞争。文档同步授权树和工作区入口。

**Reason** 实测浏览器页面、授权 API 和持久关系的下游结果。

| 验证 | 结果 |
| --- | --- |
| 受影响 Vitest | PASS，17 个文件，241 项用例。 |
| 全量 Vitest | FAIL，957/970。剩余 13 项失败均在独立 `8d51855b` 基线按测试名复现，涉及 action manifest、覆盖分组、合同模板、报表错误处理和模块审计。基线另有一项登录用例失败，本次已通过。 |
| 受影响 PHPUnit | PASS，271 项及 19,573 条断言。445 个 OpenAPI 操作的成功响应结构、错误集合和能力映射均无违规。 |
| 前端 Typecheck、Lint、HTTP Build | PASS，最终改动后重新运行，均退出 0。HTTP 构建有单个大块提示。 |
| UI 原语、页面模型、页面组件、动作映射、OpenAPI Lint / Validate / 生成物检查 | PASS。动作审计覆盖 38 个注册页面和 206 个页面动作。Redocly 报 16 条警告，退出 0。 |
| 前端模块审计 | FAIL，基线 `ActionGate.vue` 与 `Can.vue` 的页面身份属性规则。 |
| `capability:audit`、`arch:test`、变更 PHP 的 Pint 与 PHPStan | PASS。 |
| 全量 Pint、PHPStan | FAIL。Pint 报既有安装和权限目录测试的两个格式问题。PHPStan 报未修改的组织、演示、招聘和出差文件中的七项问题。 |
| 隔离 MySQL 8.4.13 | PASS，35 项及 617 条断言，退出 0。确认等待期间新授予的角色权限能阻止孤立归属，并验证竞争发布冲突、一次 revision、两页版本与审计、幂等和历史授权保留。运行资源已清理。 [MySQL 摘要](../../../evidence/v27-iam-mysql84/d603aebfc375e70303f127c6/summary.txt) |
| 新装与存量目录 `iam:sync-catalog --dry-run` | PASS。新装迁移后版本 0，存量 fixture 版本 1。已采集记录在两轮预览前后摘要一致，存量覆盖 55 个页面节点、206 条动作关系、183 条角色页面关系、436 条角色能力和 8 条权威绑定。 [新装证据](../../../evidence/v27-iam-mysql84/416259dd7349c78bee040c48/catalog-dry-run/fresh-install-catalog-dry-run.log) · [存量证据](../../../evidence/v27-iam-mysql84/416259dd7349c78bee040c48/catalog-dry-run/post-fixture-catalog-dry-run.log) |
| 真实 Chromium / MySQL 工作区闭环 | PASS，Chromium `151.0.7922.34`，1/1，退出 0，四种视口共 24 个布局测量。四类账号分别命中预期菜单和原深链准入，越权读取返回 403。角色授权 GET、单次 PUT、提交后 GET 均返回 200，重读获得两个页面和两个授权。归属选择器实测 608 px，发布后两页版本均从 1 升至 2，目录只生成一个新版本，幂等重放 200，过期请求 409。隔离库前后记录含两条页面权限审计及一条角色授权审计，发布后目录 dry-run 对照相同。 [Chromium 退出结果](../../../output/playwright/v27-step6-c649944bb01e4fe4/chromium-final-fixed.txt) · [保存请求](../../../output/playwright/v27-step6-c649944bb01e4fe4/role-save-final-network.json) · [数据库写入前](../../../output/playwright/v27-step6-c649944bb01e4fe4/database-final-fixed-before.txt) · [数据库写入后](../../../output/playwright/v27-step6-c649944bb01e4fe4/database-final-fixed-after.txt) · [写入后 dry-run](../../../output/playwright/v27-step6-c649944bb01e4fe4/database-final-fixed-dry-run-no-change.txt) |
| 补充真实浏览器覆盖 | NOT RUN。员工角色绑定写入和目标账号旧会话失效、新会话投影的完整链路，逐手势验证 X、Esc、遮罩，以及逐个实调 13 个动作均未执行。绑定保存与日期规则经定向测试验证，动作级映射和 API 契约经门禁验证。 |

源码基线为 `8d51855b` 加当前工作区差异。Chromium 使用真实 HTTP 前端和隔离的 MySQL 8.4.13 合成库。浏览器隔离运行的容器、网络、卷、监听进程和临时合成环境文件清理通过。基线对照的临时 Git 工作树在执行环境中未清理。 [浏览器前端源码摘要](../../../output/playwright/v27-step6-c649944bb01e4fe4/browser-final-source-hashes.json) · [后端运行源码摘要](../../../output/playwright/v27-step6-c649944bb01e4fe4/backend-final-runtime-hashes.json) · [浏览器环境清理](../../../output/playwright/v27-step6-c649944bb01e4fe4/resource-cleanup.txt)
