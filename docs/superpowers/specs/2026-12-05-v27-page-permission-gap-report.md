# V2.7 页面与权限缺陷报告与修订方案

日期 2026-12-05 · 审计基线 `main@6bf2dd35243d5fdcbf76cc517b2dac001fa88917` · **待产品确认修订方案**

对照 [原设计](2026-12-05-v27-frontend-business-permission-design.md)、[原实施计划](../plans/2026-12-05-v27-frontend-business-permission-implementation-plan.md) 和 [ADR-0047](../../adr/0047-v27-frontend-business-permission-boundary.md)。原实现已由 `80d2cf04` 合并到主分支。检查开始于 `badb3652`，主分支随后前进到 `6bf2dd35`。两点间的变更涉及组织演示、看板与交付记录，本文引用的 IAM、前端与种子源一致。已用 `git ls-remote origin refs/heads/main` 核对远端，工作区在该基线上多出菜单盘点文档提交。

## 用户提出的七项缺陷

| 编号 | 级别 | 主分支现状与原因 | 对原计划的结论 |
| --- | --- | --- | --- |
| D01 | 高 | 配置抽屉只勾选已登记的操作，并提交整页操作键集合。服务只把行改为 `ACTIVE/RETIRED`，没有为管理员提供新增权限项、编辑中文名/说明/顺序、逐项移除及影响预览。页面单次保存后目录版本也未前进，两次持同版本的编辑可能相互覆盖。 [抽屉](../../../frontend/src/modules/platform/components/PagePermissionDrawer.vue#L180) · [服务](../../../backend/app/Modules/IAM/Services/PageUiPermissionService.php#L40) | Task 7 部分完成。旧设计 §8 已要求支持排序和元数据更新。 |
| D02 | 高 | 配置抽屉打开时同时 GET 新业务权限和旧关系。它默认展开“兼容能力关系”，另有“保存权限关系”入口、能力码、依赖及孤儿提示。折叠后旧请求和保存路径仍在。 [加载](../../../frontend/src/modules/platform/components/PagePermissionDrawer.vue#L440) · [兼容区](../../../frontend/src/modules/platform/components/PagePermissionDrawer.vue#L530) · [页脚](../../../frontend/src/modules/platform/components/PagePermissionDrawer.vue#L653) | Task 7 偏离。旧关系仍被当作日常配置。 |
| D03 | 中 | 外层已复用 `FormDrawer`，业务区却只有标题、嵌套列表、零散复选框和区内保存。主要排版用于旧关系。抽屉的 `dirty` 仅跟踪旧关系，业务操作改动未接入统一的离开确认。 [抽屉结构](../../../frontend/src/modules/platform/components/PagePermissionDrawer.vue#L470) · [V2.6/V2.7 规范](../../05-ui-guidelines.md) | Task 7 交付缺少共享表单结构、稳定行布局和统一保存反馈。 |
| D04 | 中 | Element Plus 在名称槽位前插入缩进和展开图标。名称槽位根节点是块级 `div`，浏览器把图标和名称排到两行。Chromium 合成场景下，两者左坐标相同，标题在图标下方 25 px，1280 px 和 390 px 均复现。 [名称槽](../../../frontend/src/modules/platform/pages/SystemPagesPage.vue#L709) · [共享表格](../../../frontend/src/components/DataTable.vue#L131) | Task 7 的同线、长标题省略和响应式验收缺失。 |
| D05 | 高 | 目录行被 `row.type !== 'DIRECTORY'` 排除。编译器只承认路由名称，同步过滤 `DIRECTORY`，角色树也没有目录自身的授权消费点。现有数据库外键已能引用目录所在的 `iam_pages`，差距在代码登记、发布校验及前端消费。 [页面行](../../../frontend/src/modules/platform/pages/SystemPagesPage.vue#L749) · [注册器](../../../scripts/generate_ui_business_permission_manifest.mjs#L49) · [发布器](../../../backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php#L583) | 原规格把目录当作展示分组。新要求增加目录自身前端业务控件的配置，须修订 ADR。 |
| D06 | 高 | 角色树按登记清单拼出卡片。目录和权限项仅有文字。页面复选框显示有效入口，点击时只修改显式入口。有操作授权的页面随即重新勾选。反向转换整棵树还会滤掉其他已有操作的显式页。已下架的操作和零权限页面也不能靠这棵静态树正确回显。 [树](../../../frontend/src/modules/platform/components/RoleUiPermissionTree.vue#L33) · [入口合并](../../../frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue#L160) · [反向转换](../../../frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue#L324) | Task 8 实现了单操作，目录和权限项缺少交互。直接取消已派生菜单需要修订旧设计 §5.2。 |
| D07 | 高 | 已有目录源、生成件与发布命令。静态清单有 120 个操作对，现有审计只强制每个权限项至少被引用一次。8 个可分配页面为零登记，其中存在实际业务控件。薪资审批人预置缺少薪资工作台所需的 UI 授权。 [检查器](../../../scripts/audit_ui_business_permission_manifest.mjs#L13) · [角色预置](../../../backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php#L83) | Task 1、6、10 的生成链路已落地，全前端业务覆盖与增量发布验收不足。 |

## 伴随缺陷

- **D08 高｜角色原样读取和保存不闭合。** `GET /v1/roles/{id}/authorization` 使用 `RolePageService::authorization()`，它没有返回 `ui_permissions`。前端以空列表兜底并在 PUT 总是发送该字段。成功提交等同于替换该角色全量 UI 授权，可能撤掉管理员没有编辑的其他页面操作。已由读写路径确认。 [控制器](../../../backend/app/Modules/IAM/Http/Controllers/RoleAuthorizationController.php#L36) · [回读](../../../backend/app/Modules/IAM/Services/RolePageService.php#L87) · [默认值](../../../frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue#L262) · [写入](../../../backend/app/Modules/IAM/Services/RoleAuthorizationService.php#L214)
- **D09 高｜主动下架会被同步恢复。** `iam:sync-catalog` 对仍在编译清单的行写回 `ACTIVE` 和名称。角色投影只按 `ACTIVE` 过滤历史选择，目录同步可能让原角色重新拿到操作。一些页面治理命令只推进总目录版本，角色的操作校验又要求每条定义都等于该全局版本，导致选项可能突然校验失败。 [发布](../../../backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php#L604) · [有效操作](../../../backend/app/Modules/IAM/Authorization/PermissionProjection.php#L445) · [角色校验](../../../backend/app/Modules/IAM/Services/RoleAuthorizationService.php#L151) · [版本](../../../backend/app/Modules/IAM/Services/PageAdminService.php#L1435)
- **D10 高｜日常树提交与后台能力编辑耦合。** 只要角色有技术授权，日常树也会发送 `capabilities`。主动取消页可能触发旧合同的 `PAGE_REQUIRED_FOR_ACTION` 并整笔回滚。即便只有 UI 页或操作，显式页投影、SPA 路由和侧栏仍各有查看能力条件，树上选中与实际可进入/显示可能不同。 [提交](../../../frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue#L465) · [旧合同校验](../../../backend/app/Modules/IAM/Services/RoleAuthorizationService.php#L350) · [投影](../../../backend/app/Modules/IAM/Authorization/PermissionProjection.php#L552) · [路由](../../../frontend/src/router/index.ts#L101) · [侧栏](../../../frontend/src/router/navigation.ts#L411)

- **D11 中｜复制角色漏掉 UI 权限。** 复制流程读取能力与显式页面，创建草稿角色时没有复制 UI 操作。仅靠操作获得的页面入口也随之缺失，与现有“复制授权”的说明不一致。 [复制服务](../../../backend/app/Modules/IAM/Services/RoleAdminService.php#L111)

已具备的基础包括代码白名单、操作精确配对、单一角色 PUT、统一会话投影、目录管理、菜单隐藏与深链的独立字段、用户角色分配 Toast/SoD 的旧验收路径。原计划 Task 9 的用户角色流程作为此次回归用例。旧 Task 11–12 的证据以原试验场景为界，未覆盖 D01–D11 的新增验收矩阵。

## 菜单和页面盘点

静态清单有 **17 个目录、38 个注册页面，共 55 个节点**。其中 27 个页面配置侧栏菜单，`system-pages` 和 `system-permissions` 共用“页面与权限”入口，所以候选数据有 **26 个逻辑菜单**。此外有 7 个隐藏详情和 4 个基础页。角色树的可分配页面口径为 **33 个**，4 个基础页及登录与账号安全适用各自的入口规则。当前目录数据由页面注册表生成，再经 `iam:sync-catalog` 写入。候选中的详情归属来自注册表 `detailOf` 和目录同步逻辑，现有 `registered-resources.json` 页面记录未单独导出该字段。实际可见数取决于发布记录、角色和菜单状态。另一个种子风险来自以目录显示文案生成默认目录码，改名必须继续复用已有身份。 [可分配口径](../../../backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php#L26) · [菜单投影](../../../backend/app/Modules/IAM/Authorization/PermissionProjection.php#L581)

| 目录 | 菜单或页面 | 已登记操作数 |
| --- | --- | --- |
| 仪表盘 | 首页看板 | 0 |
| 报表中心 | 报表目录 | 2 |
| 员工档案 | 员工列表、异动列表 | 7、4 |
| 部门管理 | 组织架构树 | 5 |
| 岗位管理 | 岗位目录 | 5 |
| 劳动合同 | 合同台账 | 6 |
| 考勤打卡 | 员工考勤 | 6 |
| 请假管理 | 请假管理 | 5 |
| 加班管理 | 加班管理 | 4 |
| 出差管理 | 出差管理 | 5 |
| 薪资管理 | 薪资概览 | 5 |
| 绩效考核 | 绩效周期 | 5 |
| 系统管理 | 登录与账号安全、用户管理、角色管理、页面与权限（页面管理 / 权限管理）、审批流程中心、社保公积金与福利、公司设置、消息与通知中心、日志审计与运维 | 0、8、7、5/6、5、4、0、0、2 |
| 招聘需求 | 招聘需求列表 | 0 |
| 候选人 | 候选人列表 | 4 |
| 培训管理 | 培训计划 | 5 |
| 公告通知 | 公告列表 | 6 |

| 隐藏详情页 | 挂接页面 | 已登记操作数 |
| --- | --- | --- |
| 员工档案详情 | 员工列表 | 4 |
| 合同台账详情 | 合同台账 | 2 |
| 异动审批详情 | 异动列表 | 0 |
| 薪资批次详情 | 薪资概览 | 3 |
| 绩效周期详情 | 绩效周期 | 0 |
| 候选人详情 | 候选人列表 | 0 |
| 审批事项详情 | 审批流程中心 | 0 |

基础页是登录、工作台、无权访问和页面不存在。工作台实际出现的业务快捷动作逐个核对。登录与账号安全的密码、会话与 MFA 属于账号自身管理，侧栏入口按现有会话规则显示。旧前端回退清单有 16 个分组，和已发布目录在部门、岗位、福利及消息的归属上有差异，候选以发布目录为准。 [前端导航](../../../frontend/src/router/navigation.ts#L62)

[菜单种子候选 JSON](../evidence/2026-12-05-v27-iam-menu-seed-candidate.json) 列出每个目录、菜单、所属页、顺序、图标、详情父页及默认导航状态。候选沿用现有业务分组和稳定编码，显式表达两个页面身份合并成一个菜单的规则。它用于校核安装基线。现有编译器和 IAM 同步命令是后续生成、发布的入口，升级预览单列已有手工目录、位置、顺序和隐藏设置。

## 权限种子完整性

**生成件一致，全前端业务覆盖未达标。**

- **定义层。** 25 个权限项分布于 25 个可分配页，共 120 个操作对。33 个可分配页中 **8 个页面为零登记**，包括首页看板、公司设置、消息与通知中心、招聘需求列表，以及异动审批、绩效周期、候选人和审批事项详情。首页看板的独立业务控件以逐项盘点结果为准。登录与账号安全和 4 个基础页单列。
- **消费层。** 现有扫描器识别到 72 个静态操作对，48 个定义未找到同对的字面量用法。48 是复核清单，动态映射和共享组件需要追到实际调用点。即使先不统计动态候选，仍有可确定的遗漏：招聘需求的新增/编辑/关闭，公司设置的业务 Tab，消息页的标为已读，候选人详情的业务 Tab，以及绩效详情的发布和绩效业务 Tab。 [招聘](../../../frontend/src/modules/talent/recruiting/pages/RequisitionWorkspacePage.vue#L247) · [设置](../../../frontend/src/modules/platform/pages/SystemSettingsPage.vue#L49) · [消息](../../../frontend/src/modules/platform/pages/NotificationsPage.vue#L295) · [候选](../../../frontend/src/modules/talent/recruiting/pages/CandidateDetailPage.vue#L247) · [绩效](../../../frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue#L624)
- **发布层。** JSON、PHP 和 SQL 是同一目录的生成件。运行时 `hrms:install` 先由 `iam:sync-catalog` 读取生成 PHP，再执行 `iam:seed-role-presets`。普通角色的当前初始化只在没有任何 `role_ui_permissions` 行时加预置。以薪资审批人 `PAYROLL_APPROVER` 为例，种子声明了薪资页面和接口能力，但角色的 UI 操作预置没有条目，薪资工作台的主要面板都要求 `payroll.run/read`。应分别验证空库和升级，增量只按明确清单与预览批准的差异补种。 [生成器](../../../scripts/generate_ui_business_permission_manifest.mjs#L8) · [安装入口](../../../backend/app/Modules/IAM/Console/Commands/InstallCommand.php#L103) · [预置写入](../../../backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php#L135) · [薪资面板](../../../frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue#L132)
- **应有口径。** 以真实到达的业务按钮、行操作、批量操作、Tab、区块、导入、导出及自定义流程动作为起点，追到声明、种子、发布和运行显隐。分页、查询、排序、收起等通用交互及静态信息记为基础设施或无独立权限项。后端能力槽位数仅用于对照。

复算可在仓库根目录执行以下只读命令。

```powershell
@'
import { readFileSync } from 'node:fs'
import { collectUiBusinessPermissionConsumers } from './scripts/audit_ui_business_permission_manifest.mjs'
const read = p => JSON.parse(readFileSync(p, 'utf8'))
const registry = read('docs/generated/registered-resources.json')
const { rows } = read('docs/generated/ui-business-permissions.json')
const pages = Object.values(registry.pages)
const isAssignable = page => page.kind !== 'base' && page.page_code !== 'account'
const owners = new Set(rows.map(row => row.page_code))
const matches = [...collectUiBusinessPermissionConsumers(process.cwd()).values()].flat()
const exact = new Set(matches.filter(row => row.operation).map(row => row.permissionKey + '|' + row.operation))
const pending = rows.filter(row => !exact.has(row.permission_key + '|' + row.operation_key))
console.log({
  directories: Object.keys(registry.menus).length,
  pages: pages.length, menuPages: pages.filter(page => page.menu).length,
  keys: new Set(rows.map(row => row.permission_key)).size, operations: rows.length,
  assignablePages: pages.filter(isAssignable).length,
  businessPagesWithoutDefinitions: pages.filter(page => isAssignable(page) && !owners.has(page.page_code)).map(page => page.page_code),
  operationPairsToReview: pending.map(row => row.permission_key + '.' + row.operation_key),
})
'@ | node --input-type=module
```

## 本轮验证

| 检查 | 结果 |
| --- | --- |
| `pnpm ui-permissions:check`，生成器及检查器 Node 测试 | PASS，120 条定义，19 条测试通过。生成器测试在本工作区需设置 `PHP_BINARY` 指向仓库 PHP，默认相对路径的首次运行为 18/19。 |
| 角色选择、角色抽屉、页面与权限工作区 Vitest | PASS，22 条测试通过，模拟环境有 `window.scrollTo` 提示 |
| 页面 UI 权限、编译同步、会话投影、角色 UI 授权 PHPUnit | PASS，SQLite 内存，27 条测试与 169 项断言 |
| Chromium，实际 `SystemPagesPage` 组件和拦截的合成响应 | 复现 D01、D02、D04、D05。目录配置按钮数为 0。抽屉同时发出 `/permissions` 与 `/ui-permissions` GET。业务区只有“保存业务权限”和操作复选框。 |
| `pnpm actions:check`、`pnpm openapi:check` | PASS，生成的页面、动作和 API 类型与主分支一致。 |
| `php artisan capability:audit` | PASS（退出 0）。仍报告本次 UI 权限 GET/PUT 缺少负测清单条目，列入实施验收。 |
| `php artisan arch:test` | FAIL（退出 1）。主分支已有一处 Workflow 跨模块导入 Payroll 模型。合入前按 AGENTS.md 处理该门禁，详见计划。 |
| 本轮真实 HTTP + MySQL 8.4 + Playwright、上线数据目录差异 | NOT RUN，列入实施验收。 |


## 根因与选型

D01、D05、D07 源自发布模型只支持已有操作的启停。模型需要分开**代码中真实的显示控制点**与**管理员维护的权限配置**。D06、D08、D10 源自把**角色明确选择的入口和操作**、**根据它们推导出的父级**和**后端能力**混入同一张表单。D09 表明代码同步与管理员发布状态尚未分清写入责任。仅修树表样式，仍会遇到选项不能持久化、角色被误撤权和同步后授权回流。

| 方案 | 影响 |
| --- | --- |
| 调整复选框与页面样式 | 可以修复行布局，目录配置、授权回读和发布问题需要分别补救。 |
| 采用现有 IAM 的代码登记、配置发布和角色原子保存 | 推荐。开发登记真实控件，管理员维护权限，角色树只编辑选项。复用现有数据所有权、投影、发布与审计。 |
| 新建自由定义的权限目录和角色写入入口 | 可在后台输入任意权限，但无法证明标题对应真实控件，增加一套目录、评估及撤权路径，违反当前仓库治理规则。 |

角色树借用访问控制列表的精确赋权和文件夹树的逐级导航思路。单项选择记录到资源，祖先提供定位。UI 参考 SoybeanAdmin 的紧凑树形列表，配色、间距、表单、浮层和反馈采用 FactoryHR 现有设计。 [SoybeanAdmin](https://naive.soybeanjs.cn/home) · [FactoryHR UI 规范](../../05-ui-guidelines.md)

## 修订方案

### 1. 管理员维护页面与目录的业务权限

页面、菜单对应页、隐藏详情和目录行各有「配置权限」。同一路由身份只维护一份。管理员在抽屉中新增、查看、编辑、删除权限项，选择该项已登记的 CRUD（查、增、改、删）或业务操作（如审核、发布、导出），可改中文名、操作名、职责说明及排序。开发者在业务按钮、Tab、区块等真实消费点登记稳定键。新增时只展示当前节点的可用登记项，缺少候选时显示「暂无可配置的业务控件」。现有基础页与账号安全的自管理保持其既有会话规则，工作台和共享布局中的业务快捷入口也纳入盘点。

目录也有可配置的自身控件。「显示目录入口」由 AppShell 真实消费，所有目录（含手工目录）使用同一份代码登记模板，实例复用现有目录的稳定身份。侧栏显示该目录，子项按各自授权呈现。只有目录入口时可展开看到「暂无可访问菜单」，应用从已获准的页面中选择登录落地页。目录有后代菜单可见时，仍呈现为导航祖先。目录自身后续新增业务控件，开发先登记实际消费点。目录行与页面行共用编辑器，普通展开按钮不单独授权。

配置抽屉显示权限名称、业务说明、操作、状态和影响角色数。使用共享 `FormDrawer`、`DataTable`、`BusinessForm` 与确认组件，统一保存与关闭。删除已发布操作前展示中文权限、受影响角色数，以及管理员可读取的角色名称，确认后撤回对应的角色选择并写入审计。配置恢复后由管理员重新授权。页面列表的缩进、展开图标与名称同行，长名称省略并可读全名，移动端使用表格内横向滚动。在日常配置及角色授权界面删除「查看权限」、兼容关系、技术权限值、API、范围与字段。技术治理沿用已有受保护入口。

### 2. 角色树按目标选择和撤销

| 动作 | 角色直接保存 | 界面结果 |
| --- | --- | --- |
| 勾选目录 1 | 目录自身的「显示目录入口」 | 显示目录 1。目录内原有菜单和操作选择保持原值。 |
| 勾选菜单 1 | 菜单 1 对应的页面入口 | 目录 1 随之显示，菜单 2 及页面内操作保持原值。 |
| 勾选权限 1 的「新增」 | 权限 1 的「新增」操作 | 菜单 1 和目录 1 带入。权限 1 的其他操作和权限 2 保持原值。 |
| 勾选权限项行 | 该项列出的全部当前可授予操作，复选框旁显示数量 | 便于批量选本项。其他权限项、页面和菜单保持原值。 |
| 取消一个操作或权限项 | 撤销该操作或该项的操作选择 | 仍有直接入口或其他操作时，页面继续可进入。 |
| 取消菜单 1 | 经确认撤销菜单 1 的直接入口及归属于该页的所有 UI 操作 | 退出该菜单。独立详情、兄弟菜单及其他角色的选择保持原值。 |
| 取消目录 1 | 经确认撤销该目录分支的入口与 UI 选择，涵盖搜索隐藏的子节点 | 当前角色失去该分支的选择。其他目录及其他角色的选择保持原值。 |

直接授权显示勾选，随下级带入显示半选并标注来源。带入的目录或菜单仍可取消，影响明细算自完整树。需要让入口在清空下级操作后仍有效时，用「保留入口」明确增加直接选择。配置已下架的目录自身入口显示「入口权限未启用」，由下级带入的分支仍能撤销。角色树中详情页与菜单页独立授权。系统管理中的两个工作区身份分别授权，侧栏只显示一个「页面与权限」，优先采用可见的页面管理入口。

### 3. 发布、投影和长期维护

IAM 使用现有页面目录、`iam_ui_permissions`、`role_ui_permissions`、`PermissionProjection` 与角色原子 PUT。目录模板实例只允许已知目录、固定操作和 AppShell 消费点。目录勾选影响前端显示，路由、API 与对象的访问仍各自使用既有判断。实现开始前用 ADR-0048 明确修订 ADR-0047 的「目录选中永不持久化」条款，以及本轮涉及的角色选择与发布规则。

开发登记提供稳定身份、默认文案和顺序，管理员配置管理发布选择与文案覆盖，角色授权存显式页面及精确操作。代码反复同步应保留管理员修改和下架状态。发布变化与授权回读使用目录版本。冲突时保留草稿并要求刷新后复核。卸载已授予的操作时，在同一提交中撤销对应角色选择、记录审计并推进相关版本。代码新增、重命名标签、页面移动和管理员下架分别验收，防止选择因名次或父目录变化漂移。

业务页依据有效入口进入，应用侧栏与 SPA 路由消费同一份服务端投影。已授权且隐藏菜单的页面仍可通过有效深链访问。页面内的显示按实际 UI 操作及业务前置状态决定，数据和执行请求继续经过 `/v1` 的 capability、对象范围、字段、MFA 及职责分离检查。只有界面显示资格、数据未授权的用户看到可理解的页面状态和错误提示。账号安全、基础页和恢复管理员路径纳入回归。现有受保护的恢复入口及其最小 UI 操作保留为发布校验的一部分。

### 4. 二阶与三阶影响

| 变化 | 对业务和维护的影响 | 验收 |
| --- | --- | --- |
| 目录或菜单可撤销 | 容易理解的撤销也更容易误清整个分支。搜索结果不可被当作撤销范围。其他角色仍可能提供入口。 | 中文影响预览、可继续编辑、多角色结果、同级隔离。 |
| 前端显隐与页面 API 分离 | 只有一个 Tab 或按钮的用户可以进入页面，页面初始化仍可能请求无权数据，或默认选中隐藏 Tab。 | 无权限 Tab 不发自身请求，切换到首个已授权 Tab，空态、API 拒绝和 Toast 可理解。 |
| 管理员下架与代码更新并存 | 无差异同步、恢复功能与前端缓存容易让历史选择再次生效。 | 删除与撤权原子完成，重新同步和恢复配置仍需另行授予，重新进入或刷新后旧控件消失。 |
| 菜单种子与角色预置一起补齐 | 首装可直接使用。升级若重放默认授权，可能覆盖手工排序或已撤销选择。 | 首装和增量分别预览，普通既有角色的新增选择逐项审批，重复运行产生零差异。 |
| 开发新增业务控件 | 全量登记仅靠发布前手工搜索会持续退化。 | 每次变更同时给出控件位置、正反例和操作登记。通用交互使用有理由的排除项。 |

## 文档自审

已核对七项反馈与 D01–D11 的对应、两份文档的源码链接、菜单计数和证据等级。以代码登记约束目录配置，以精确读写和版本校验保护已有授权。目录自身显示、权限项批量选择和撤销范围待产品确认。 [修订实施计划](../plans/2026-12-05-v27-page-permission-remediation-implementation-plan.md)
