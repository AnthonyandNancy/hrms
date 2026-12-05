# V2.7 页面与权限缺陷报告与修订方案

日期 2026-12-05 · 审计基线 `main@6bf2dd35243d5fdcbf76cc517b2dac001fa88917` · **按首次上线场景修订，待产品确认后实施**

对照 [原设计](2026-12-05-v27-frontend-business-permission-design.md)、[原实施计划](../plans/2026-12-05-v27-frontend-business-permission-implementation-plan.md) 和 [ADR-0047](../../adr/0047-v27-frontend-business-permission-boundary.md)。原实现已由 `80d2cf04` 合并到主分支。检查开始于 `badb3652`，主分支随后前进到 `6bf2dd35`。两点间的变更涉及组织演示、看板与交付记录，本文引用的 IAM、前端与种子源一致。已用 `git ls-remote origin refs/heads/main` 核对远端，工作区在该基线上多出菜单盘点文档提交。

系统尚未上线。实施从最终页面目录与权限种子在空库安装开始，用新建的合成角色验证完整业务流程。接口、前端调用和生成件统一使用本方案的合同。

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

用户管理的服务端提交失败已有中文 Toast。角色绑定草稿的原因、范围和有效期校验失败时，目前仅在抽屉内提示。计划将保存拦截统一为 Toast，并用真实请求复验完整表单的绑定和回显。 [角色分配提交](../../../frontend/src/modules/platform/components/UserRoleDrawer.vue#L341-L385)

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

菜单种子候选列出每个目录、菜单、所属页、顺序、图标、详情父页及默认导航状态。该数据用于校核空库安装，明确「页面管理」和「权限管理」合并成一个侧栏入口。编译器和 IAM 同步命令负责生成与发布。 [菜单种子候选 JSON](../evidence/2026-12-05-v27-iam-menu-seed-candidate.json)

## 权限种子完整性

**生成件一致，全前端业务覆盖未达标。**

- **定义层。** 25 个权限项分布于 25 个可分配页，共 120 个操作对。33 个可分配页中 **8 个页面为零登记**，包括首页看板、公司设置、消息与通知中心、招聘需求列表，以及异动审批、绩效周期、候选人和审批事项详情。首页看板的独立业务控件以逐项盘点结果为准。登录与账号安全和 4 个基础页单列。
- **消费层。** 现有扫描器识别到 72 个静态操作对，48 个定义未找到同对的字面量用法。48 是复核清单，动态映射和共享组件需要追到实际调用点。即使先不统计动态候选，仍有可确定的遗漏：招聘需求的新增/编辑/关闭，公司设置的业务 Tab，消息页的标为已读，候选人详情的业务 Tab，以及绩效详情的发布和绩效业务 Tab。 [招聘](../../../frontend/src/modules/talent/recruiting/pages/RequisitionWorkspacePage.vue#L247) · [设置](../../../frontend/src/modules/platform/pages/SystemSettingsPage.vue#L49) · [消息](../../../frontend/src/modules/platform/pages/NotificationsPage.vue#L295) · [候选](../../../frontend/src/modules/talent/recruiting/pages/CandidateDetailPage.vue#L247) · [绩效](../../../frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue#L624)
- **发布层。** JSON、PHP 和 SQL 是同一目录的生成件。运行时 `hrms:install` 先由 `iam:sync-catalog` 读取生成 PHP，再执行 `iam:seed-role-presets`。当前薪资审批人 `PAYROLL_APPROVER` 的种子声明了薪资页面和接口能力，UI 操作预置为空。薪资工作台的主要面板需要 `payroll.run/read`。首装用最终预置验证该角色能看到职责所需的面板与操作。 [生成器](../../../scripts/generate_ui_business_permission_manifest.mjs#L8) · [安装入口](../../../backend/app/Modules/IAM/Console/Commands/InstallCommand.php#L103) · [预置写入](../../../backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php#L135) · [薪资面板](../../../frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue#L132)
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

## 主分支审计验证

| 检查 | 结果 |
| --- | --- |
| `pnpm ui-permissions:check`，生成器及检查器 Node 测试 | PASS，120 条定义，19 条测试通过。生成器测试在本工作区需设置 `PHP_BINARY` 指向仓库 PHP，默认相对路径的首次运行为 18/19。 |
| 角色选择、角色抽屉、页面与权限工作区 Vitest | PASS，22 条测试通过，模拟环境有 `window.scrollTo` 提示 |
| 页面 UI 权限、编译同步、会话投影、角色 UI 授权 PHPUnit | PASS，SQLite 内存，27 条测试与 169 项断言 |
| 修订计划的 IAM PHPUnit 基线过滤集 | PASS，156 条测试与 1,397 项断言。 |
| Chromium，实际 `SystemPagesPage` 组件和拦截的合成响应 | 复现 D01、D02、D04、D05。目录配置按钮数为 0。抽屉同时发出 `/permissions` 与 `/ui-permissions` GET。业务区只有“保存业务权限”和操作复选框。 |
| `pnpm actions:check`、`pnpm openapi:check` | PASS，生成的页面、动作和 API 类型与主分支一致。 |
| `php artisan capability:audit` | PASS（退出 0）。仍报告本次 UI 权限 GET/PUT 缺少负测清单条目，列入实施验收。 |
| `vendor/bin/pint --test` | PASS（退出 0）。 |
| `vendor/bin/phpstan analyse --no-progress` | FAIL（退出 1）。当前基线报告 `DemoSeeder` 的 1 项未用方法、招聘漏斗读模型的 2 项未声明属性和 `TravelService` 的 3 项数组元素类型问题。 |
| `php artisan arch:test` | FAIL（退出 1）。主分支已有一处 Workflow 跨模块导入 Payroll 模型。合入前按 AGENTS.md 处理该门禁，详见计划。 |
| 修订方案的 MySQL 8.4 空库首装、真实 HTTP + Playwright | NOT RUN，列入实施验收。 |


## 根因与选型

D01、D05、D07 的根因是把代码登记与权限配置当成同一件事。代码登记给真实控件一个稳定身份。管理员选择发布哪些权限项和操作，并维护业务文案。D06、D08、D10 则把角色的直接选择、由下级带入的入口和能力表单放进同一次编辑。角色保存具体选择，入口按选中的目标投影，才能正确回显和撤销。D09 还要求目录同步识别管理员的下架状态。

| 做法 | 取舍 |
| --- | --- |
| 在现有 IAM 中保存勾选当时的具体页面和操作 | 推荐。角色重开可精确回显，同一分支可按同样范围授予和撤销。默认职责也能通过具体项目审阅。 |
| 将父节点保存为持续继承的整分支规则 | 发布新权限、移动页面或调整目录可以自动扩展角色的有效授权，授权结果随目录演变。 |
| 只修树表布局和勾选组件 | 可以交付同线布局。角色回读、权限项维护和种子发布仍需补齐。 |

### 若依的实现与 FactoryHR 的取舍

1. **从父对象进入子对象列表。** RuoYi-Vue3 的字典类型表格有「列表」行操作，携带字典 ID 进入独立的字典数据列表路由，侧栏高亮字典管理。字典数据页用表格和分页承载列表，新增、编辑在弹窗处理。FactoryHR 采用这条「树表 → 当前节点列表 → 单项弹窗」路径，行操作统一为「更改权限」。 [字典类型列表](https://github.com/yangzongzhuan/RuoYi-Vue3/blob/3c2b70c30ff933721a8b54430142bba236c1821e/src/views/system/dict/index.vue#L124-L129) · [字典数据路由](https://github.com/yangzongzhuan/RuoYi-Vue3/blob/3c2b70c30ff933721a8b54430142bba236c1821e/src/router/index.js#L125-L138) · [字典数据列表和编辑弹窗](https://github.com/yangzongzhuan/RuoYi-Vue3/blob/3c2b70c30ff933721a8b54430142bba236c1821e/src/views/system/dict/data.vue#L88-L174)
2. **一棵树表达路径和按钮。** RuoYi-Vue3 的菜单表区分目录、菜单和按钮，角色树默认开启父子联动。点击父节点可选分支，点一个按钮会在祖先呈现勾选状态。FactoryHR 固定采用这个交互规则，用目录、菜单、页面和业务权限名称表达层级，半选时同时提供「清空分支」。 [菜单树表](https://github.com/yangzongzhuan/RuoYi-Vue3/blob/3c2b70c30ff933721a8b54430142bba236c1821e/src/views/system/menu/index.vue#L58-L121) · [角色联动配置](https://github.com/yangzongzhuan/RuoYi-Vue3/blob/3c2b70c30ff933721a8b54430142bba236c1821e/src/views/system/role/index.vue#L169-L188)
3. **保存与回显用具体授权。** 若依前端把全选与半选的菜单 ID 合入 `menuIds`。后端在事务内替换角色与菜单关联，回读联动树时过滤已由子节点表达的父节点，再逐项恢复勾选。FactoryHR 复用一次完整提交的做法，用具体页面键与操作配对作为保存值。祖先入口由 IAM 投影计算，回读时可从明确的选择重算全选与半选。 [提交逻辑](https://github.com/yangzongzhuan/RuoYi-Vue3/blob/3c2b70c30ff933721a8b54430142bba236c1821e/src/views/system/role/index.vue#L499-L525) · [后端事务](https://github.com/yangzongzhuan/RuoYi-Vue/blob/2425b100574f22cdea5713cdcdccbafba89b1268/ruoyi-system/src/main/java/com/ruoyi/system/service/impl/SysRoleServiceImpl.java#L247-L255) · [角色菜单查询](https://github.com/yangzongzhuan/RuoYi-Vue/blob/2425b100574f22cdea5713cdcdccbafba89b1268/ruoyi-system/src/main/resources/mapper/system/SysMenuMapper.xml#L88-L97) · [前端回显](https://github.com/yangzongzhuan/RuoYi-Vue3/blob/3c2b70c30ff933721a8b54430142bba236c1821e/src/views/system/role/index.vue#L428-L446)
4. **把授权绑定到真实控件。** 若依字典的新增按钮用 `v-hasPermi` 控制显示，新增接口也检查 `system:dict:add`。FactoryHR 为按钮、Tab 和业务区块登记各自的前端显示操作，管理员在所属节点的列表中维护配置，再通过角色树授予。HTTP 请求由既有后端规则校验。 [新增按钮](https://github.com/yangzongzhuan/RuoYi-Vue3/blob/3c2b70c30ff933721a8b54430142bba236c1821e/src/views/system/dict/data.vue#L40-L49) · [新增接口](https://github.com/yangzongzhuan/RuoYi-Vue/blob/2425b100574f22cdea5713cdcdccbafba89b1268/ruoyi-admin/src/main/java/com/ruoyi/web/controller/system/SysDictDataController.java#L85-L95)

### 树表样式与组件

- **SoybeanAdmin Naive 示例。** 菜单管理用紧凑树表、稳定行键和同行操作，菜单弹窗维护按钮条目。角色示例分别用树展示菜单、按钮分配，提交函数是演示占位。FactoryHR 参考树表密度和行内操作，并在同一棵树表达页面与业务动作的关系。 [菜单表](https://github.com/soybeanjs/soybean-admin/blob/bb58386b3b994f1b92bd0ac34ec539341e2c0d0a/src/views/manage/menu/index.vue#L244-L259) · [菜单弹窗](https://github.com/soybeanjs/soybean-admin/blob/bb58386b3b994f1b92bd0ac34ec539341e2c0d0a/src/views/manage/menu/modules/menu-operate-modal.vue#L427-L452) · [菜单分配示例](https://github.com/soybeanjs/soybean-admin/blob/bb58386b3b994f1b92bd0ac34ec539341e2c0d0a/src/views/manage/role/modules/menu-auth-modal.vue#L70-L116) · [按钮分配示例](https://github.com/soybeanjs/soybean-admin/blob/bb58386b3b994f1b92bd0ac34ec539341e2c0d0a/src/views/manage/role/modules/button-auth-modal.vue#L50-L87)
- **Element Plus Tree。** 项目锁定 2.14.8。组件提供半选与级联交互。FactoryHR 用受控复选框呈现由完整授权树计算的状态，搜索结果只负责定位。界面采用项目的表格、表单、浮层和设计 token。 [Tree 2.14.8 文档](https://github.com/element-plus/element-plus/blob/2.14.8/docs/en-US/component/tree.md#L143-L208) · [FactoryHR UI 规范](../../05-ui-guidelines.md)

## 修订方案

### 1. 进入节点权限列表，在弹窗维护权限项

1. 「页面与权限 → 页面管理」各可操作的目录、菜单对应页和隐藏详情行将「业务权限」改为「更改权限」。点击进入节点权限列表页 `/system/pages/:pageCode/permissions`。该路由作为 `system-pages` 的子路由，侧栏继续高亮「页面与权限」。列表标题使用服务端返回的中文节点名。支持直达、刷新和后退，点「返回页面管理」恢复检索、展开、当前页及焦点。合并菜单中的两个页面各自维护权限。
2. 权限列表使用共享表格，列出权限名称、业务说明、已配置操作、状态、角色使用数和行操作。点权限名称打开只读详情弹窗。「新增权限」「编辑」「删除」分别打开对应弹窗，使用 `FormDialog`、`BusinessForm` 和 `BusinessField`。目录与页面共用一套交互。加载失败提供重试，空列表有明确的新增入口或「暂无可配置的业务控件」。已退休节点可查看。
3. 新增从当前节点已登记的真实控件中选择权限项，再选择该项可用的查、增、改、删或自定义业务操作，如审核、发布和导出。可编辑中文名称、操作名称、业务说明与顺序。每个弹窗一次保存该项，列表立即回显。删除确认显示减少的中文操作及受影响角色数，角色名称按既有查看授权显示。成功后撤回相关角色选择并审计，恢复配置后由管理员重新授予。
4. 关闭有更改的弹窗或离开列表时沿用离开确认，提交中锁定操作。写入失败用中文 Toast 提示，字段错误留在字段旁。版本冲突保留该项草稿，重新读取最新列表和影响，管理员复核后再提交。行「更改权限」接管原「查看权限」和业务权限入口，普通权限列表及角色授权界面只呈现业务中文、选择状态和影响。技术权限目录由已有「权限管理」页面身份承载。

所有已知目录（含手工目录）用稳定目录键实例化「显示目录入口」，由 AppShell 消费。目录上的其他真实业务控件也可按目录键登记权限项和自定义操作，管理员在同一列表中增删改查。单选目录级操作只授予该操作，并带出所在目录及祖先入口。入口下没有可见菜单时显示「暂无可访问菜单」。普通展开、搜索、分页等是公共控件。业务权限列表自身的查看、新增、编辑、删除也登记到真实前端控制点，并纳入恢复管理员的最小可用路径验收。

页面名称列的缩进、展开图标与标题处于同一行。长标题省略并提供完整读值，窄屏用表格内横向滚动。键盘焦点沿用 Element Plus 的操作顺序。

### 2. 角色树的父子勾选规则

目录、菜单、页面和权限项都可充当父节点。点击父节点选中它自身可授予的项目及整个分支，范围取当前发布版本下完整的可授树。点子节点只在其选择范围内新增直接授权，祖先自动获得入口。祖先自己的其他业务操作、同级操作与兄弟菜单保持原选择。

| 管理员操作 | 保存与回显结果 |
| --- | --- |
| 勾目录 1 | 保存该目录自身可授的操作、下面全部可分配页面入口，以及各层全部已发布可授操作。目录 1 显示全选。 |
| 勾目录 1 下的菜单 1 | 保存菜单 1 分支内的页面入口和业务操作，含挂接详情。目录 1 带入入口，菜单 2 保持原选择。 |
| 勾菜单 1 下的权限 1 | 权限 1 是末级操作时只授该操作，是权限项时授该项的全部可授操作。菜单 1、目录 1 获得入口。以空角色为例，权限 2 和菜单 2 为未选。 |
| 勾权限 1 下的「新增」 | 只保存该操作的精确配对。权限 1 的其余操作保持原选择，页面与目录获得入口。 |
| 取消一个末级操作 | 撤销所选配对。该枝的最后一项被取消时，随下级带入的入口消失。原来直接保存的页面入口及其他已选项保留。 |
| 取消全选父节点，或对半选节点点「清空分支」 | 经确认撤销同一完整子树里的直接选择，含搜索结果之外的项。上级入口依剩余选择计算，其他分支和其他角色各自保留。 |

全选表示分支中的全部可授项目均已直接选择，半选表示其中一部分已选，未选表示没有选择。无可授项的节点显示状态并禁用勾选。半选节点点复选框补齐该分支。「入口由下级带入」标明祖先的有效入口，在展开首层给出简短说明。角色保存提交一次，重开从直接选择还原勾选状态，其他角色提供的入口按会话有效授权合并。

**树的实际范围。** 目录采用已发布的父级。注册的隐藏详情放在 `detail_of` 对应的页面下，具有自己的页面和操作身份。单选详情会带入已发布的所属页面入口，全选或清空所属页面同时处理这些详情。隐藏状态由 `menu_visible` 负责，具备入口的隐藏页面可用深链。处于同一目录的 `system-pages` 与 `system-permissions` 归入「页面与权限」父节点，勾父节点批量处理两个页面，单选一个子页保持另一个子页原选择。跨目录放置时各按实际父级列出。侧栏按已有合并规则选择一个获准的入口。当前可授的页面、目录控件与操作参与级联。实际停用造成的暂停选择以只读状态回显。搜索和折叠保持草稿完整。

### 3. 持久化、发布和有效访问

IAM 以发布目录构造授权树，目录和合并菜单可聚合一次编辑操作。角色原子 PUT 存储具体 `role_pages` 和精确 `ui_permissions`。父节点勾选是对当前发布版本的批量操作。目录自身的已配置控件使用精确配对，祖先入口从有效页面及操作沿已发布关系计算。保存时校验角色版本 `expected_version`、目录版本 `catalog_version` 与所选目标，冲突保留草稿并要求刷新复核。实现前用 ADR-0048 记录父子入口投影、批选范围、目录自身控件和发布语义，以及对 ADR-0047 的修订范围。

侧栏与 SPA 路由消费同一份会话投影。页面内按精确 UI 操作与业务前置状态显示。`/v1` 请求继续校验 capability、对象范围、字段、MFA 和职责分离。只得到入口或 UI 显示资格的用户看到对应页面壳、可用控件和可理解的受限数据状态。已隐藏的 Tab 或区块跳过自己的请求，深链回退到首个获准 Tab 或空态。账号安全、基础页、恢复管理员与原用户角色分配流程纳入回归。

开发登记提供稳定身份、默认文案和顺序，管理员配置维护发布状态和文案覆盖。配置变化推进目录版本。移除已授权操作在同一事务撤回对应选择、写审计并推进受影响角色版本。重复同步保留管理员配置及下架状态。恢复代码或配置时，影响记录可追溯，角色授权由管理员重新勾选。

### 4. 新增页面或业务逻辑时更新种子

| 变更 | 同一次提交的交付 |
| --- | --- |
| 新增目录、菜单、注册页或隐藏详情 | 更新注册表及稳定身份、父级、详情关系、默认顺序和导航状态。重新生成页面与菜单产物，核对菜单候选基线和实际侧栏。 |
| 新增或移除业务按钮、Tab、区块、行/批量操作或自定义流程动作 | 同步更新对应登记、真实显隐消费、覆盖盘点及 TS/PHP/JSON/SQL 权限种子产物。补有权和无权的渲染证据。新增页面时同步盘点该页全部业务控件。 |
| 修改显示文案、移动目录或更换控件形态 | 沿用原稳定键，预览菜单所处位置、关联角色和入口投影变化。验证相应生成件即使零差异也通过检查。 |

首次上线用最终种子一次发布目录、菜单、页面、权限和职责预置。新增页面或业务动作时，提交同步维护代码登记、生成件和涉及的职责预置。使用 `iam:sync-catalog --dry-run` 核对发布差异。用包含新增内容的种子在空库安装，验证对应页面与操作出现在新建角色的授权树中，并能通过实际勾选控制显示。预置角色获授明确的页面与操作。

### 5. 二阶与三阶影响

| 变化 | 影响 | 验收 |
| --- | --- | --- |
| 全选或清空完整分支 | 权限编辑更快，误点覆盖面也更大。使用筛选时容易漏看分支内其他项。 | 清空确认显示完整影响和中文名称，保存前可继续调整。覆盖折叠、搜索、兄弟节点和多角色合并。 |
| 详情带入所属页面 | 用户可从列表走到获授详情，列表本身需要处理受限数据。 | 用只勾详情的新角色核对详情深链、祖先入口、同级控件隐藏和实际 API 拒绝。 |
| 页面入口与操作独立 | 只有一个 Tab 或按钮的用户仍可能进入页面，应用需要可理解的初始化状态。 | 无权限区块跳过自身请求，直接访问隐藏 Tab 回退到可用项，API 错误弹中文 Toast。 |
| 管理员下架与源码发布并存 | 重复同步、恢复与会话缓存可能导致已撤授权回流。 | 删除、角色更新和审计原子完成。重开或刷新后控件消失，恢复后重新授权。 |
| 新页面与动作随种子维护 | 开发交付同时涵盖登记和消费，预置职责在首装即可验收。 | 加入目录下的新页面和一个业务操作，验证空库安装、新角色授权和重复同步。 |

## 文档自审

已按 Superpowers 检查缺陷与修订的对应关系、独立列表页与弹窗的范围、父子勾选语义、空库安装及相关引用。主分支审计证据按原口径记录。待确认的设计细节包括列表子路由、半选补齐与清空、详情带入所属页面。 [修订实施计划](../plans/2026-12-05-v27-page-permission-remediation-implementation-plan.md)
