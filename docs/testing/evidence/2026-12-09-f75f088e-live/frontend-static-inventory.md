# 前端静态目录：f75f088e

> **仅静态证据；实机 NOT RUN。** 查阅的是 Git 提交 `f75f088e43251a6ac4fbe4cf64c8c599081c5391`（树 `41e36d6639aa3ade47d5da1d621c8ed185c84b4c`），不是并行修改的工作树或部署包。未启动浏览器、读业务数据、写业务记录或运行产品门禁。本文不证明实机可见性、交互结果或权限生效。

## 分母与对账

| 项目 | 锁定分母与口径 |
|---|---|
| 注册页（PAGE_REGISTRY） | **38**；base 4 / business 23 / platform 11；base 4 / detail 7 / governance 10 / workspace 17。源：`frontend/src/router/registry.ts` |
| 独立页级路由模板 | **39**：38 注册页 + 1 手写子页。`/system/pages/:pageCode/permissions` 复用 `system-pages` 的 pageCode，并另设业务权限 read。 |
| Vue Router 记录 | **42**：39 页级入口，外加 AppShell 父布局、home 与 catch-all；后二者是跳转入口。源：`frontend/src/router/index.ts` |
| 菜单元数据 | **27** 个非空 registry menu，17 个原始 group、16 个静态 GROUP_ORDER 目录位置；不是实机菜单数。 |
| 组件装配 | 38 个注册页解析为具体组件；ResourcePage fallback 0 页。不把 UI 权限子路由与父页两个面板一起计数。 |
| 编译 PageAction | **208** 唯一 key，31 个已关联注册页、203 种字面 METHOD+path；danger 45 / primary 88 / secondary 75。 |
| 编译业务权限 | **124** 行、26 个 permission key、25 个 page code；124 个唯一 (page, permission, operation) 组合。不是 PageAction 数。 |
| 源码全集 | **307** source tree blobs；其中 **219** 个 Vue SFC 均取得模板 AST，无解析错误。Vue 3.5.46 / TypeScript 5.9.3（只用解析器）。 |

## 控件、字段、过滤：以模板定义而非实机实例计数

| 统计集合 | SFC | 目录行 | 控件 | 触发动作 | 输入字段 | 明示过滤定义 | 明示过滤输入 | 未分类筛选候选输入 | 显示字段锚点 | 含循环目录行 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 全部锁定 SFC（唯一） | 219 | 3334 | 1851 | 799 | 624 | 88 | 89 | 4 | 314 | 214 |
| 页图普通连边并集（不含共享实现） | 174 | 3149 | 1725 | 730 | 595 | 88 | 89 | 3 | 301 | 194 |
| 仅沿字面异步连边接入（不含共享实现） | 1 | 3 | 3 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| 共享实现，含无宿主的源码（唯一，不分摊） | 37 | 108 | 74 | 44 | 16 | 0 | 0 | 1 | 10 | 15 |
| 全局壳/应用，只计非共享实现（唯一） | 2 | 20 | 15 | 13 | 0 | 0 | 0 | 0 | 0 | 1 |
| 未归入上述路径的本地 SFC（唯一） | 5 | 54 | 34 | 11 | 13 | 0 | 0 | 0 | 3 | 4 |
| 39 页普通连边逐页累加（允许跨页重复） | — | 3441 | 1883 | 788 | 669 | 100 | 101 | 4 | 325 | 210 |
| 39 页仅字面异步连边逐页累加（另列） | — | 3 | 3 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |

- **计数单位**：唯一 `file:line:column` 为一个符合规则的模板元素。控件是 action（按钮、链接、下拉项、明确 click/command 等）、input（输入、选择、日期、上传、对象选择器等）与 widget（分页、表格、树、表单、标签页等）的并集。同一开关可同时为输入和动作；不可把各列相加。属性、条件、点击/命令表达式、插槽、最近字段/表单宿主均保留。静态按钮可能依赖 submit、父下拉或 slot；有或没有事件都不能表明是否可用。通用库的隐式内部控件未展开。
- **字段**：输入字段不含 BusinessField/SearchField 宿主（这些有 field-host 标签）。显示字段为 el-table-column、el-descriptions-item、dt 和 th 锚点，含操作栏等结构列；不代表 API schema、全部页面文案、或字段实际披露。表格配置候选另见 descriptors；未将 TS 配置或动态显示字段强行并入模板字段分母。全库有 541 个字段宿主、212 个选项模板。
- **过滤**：明示定义取 SearchField 或带 filters/filter-method 绑定的 ElTableColumn；其中 1 个受循环控制。明示过滤输入为 SearchPanel/SearchField 后代输入定义，一项定义可承载多个分支。其他输入按绑定/标签中的搜索、筛选、filter、search 等信号列为候选，不计入明示定义；日期快捷项、行内搜索、排序、页签过滤须看对应事件和运行态，候选并非穷尽。DataTable 的搜索宿主、选项搜索、排序及调用过滤函数的触发器单独打标，不算成实际过滤输入实例。不要把过滤定义、过滤输入、筛选候选相加。
- **页图**：从路由组件入口，仅沿能匹配模板标签的本仓 .vue 默认导入及字面 defineAsyncComponent import，去重每页的源码文件。不推断 JS render 函数、分支在角色下能否同时挂载、组件输出数量或库内部 DOM；保留解析不到的标签/未接入 SFC。两条“页面与权限”入口的条件面板会跨页重复记账；唯一并集不会。独立子页只计自身组件，父壳不复制。shared/ui 与 components 的模板实现单列；调用点可在对应页面出现。
- **编译动作与模板并非 1:1**：49 个清单 key 在其普通静态页图中找到显式同页 page-code + action-key 守卫下的动作节点。其余不据此认定未实现；变量、配置或 capability/UI gate 等不计入该字面匹配。字面引用列只提供定位，不判定是否触发 API，也不判定权限。

## 逐页索引（普通静态页图；不含共享实现、字面异步专属）

| 页路由 | 标题 | 控件 | 触发动作 | 输入字段 | 明示过滤定义 | 显示字段锚点 | 编译动作 key |
|---|---|---:|---:|---:|---:|---:|---:|
| `/login` | 登录 | 10 | 4 | 3 | 0 | 0 | — |
| `/workspace` | 工作台 | 4 | 4 | 0 | 0 | 0 | — |
| `/forbidden` | 无权访问 | 2 | 2 | 0 | 0 | 0 | — |
| `/not-found` | 页面不存在 | 1 | 1 | 0 | 0 | 0 | — |
| `/dashboard` | 首页看板 | 13 | 10 | 1 | 1 | 0 | — |
| `/reports` | 报表目录 | 15 | 4 | 7 | 2 | 0 | 2 |
| `/hr/employees` | 员工列表 | 42 | 10 | 22 | 4 | 7 | 4 |
| `/hr/employees/:id` | 员工档案详情 | 81 | 27 | 43 | 0 | 5 | 20 |
| `/hr/departments` | 组织架构树 | 61 | 30 | 18 | 2 | 19 | 4 |
| `/hr/positions` | 岗位目录 | 58 | 29 | 18 | 5 | 24 | 4 |
| `/hr/movements` | 异动列表 | 50 | 12 | 34 | 6 | 8 | 7 |
| `/hr/movements/:id` | 异动审批详情 | 9 | 7 | 2 | 0 | 4 | — |
| `/hr/contracts` | 合同台账 | 44 | 16 | 19 | 3 | 5 | 3 |
| `/hr/contracts/:id` | 合同台账详情 | 35 | 12 | 17 | 0 | 20 | 3 |
| `/attendance` | 员工考勤 | 81 | 30 | 31 | 3 | 6 | 10 |
| `/leave` | 请假管理 | 84 | 35 | 30 | 2 | 52 | 8 |
| `/overtime` | 加班管理 | 54 | 17 | 22 | 1 | 7 | 6 |
| `/travel` | 出差管理 | 64 | 23 | 23 | 7 | 7 | 6 |
| `/payroll` | 薪资概览 | 106 | 37 | 39 | 8 | 8 | 11 |
| `/payroll/runs/:id` | 薪资批次详情 | 31 | 16 | 8 | 0 | 29 | 12 |
| `/performance` | 绩效周期 | 28 | 11 | 10 | 2 | 0 | 5 |
| `/performance/cycles/:id` | 绩效周期详情 | 57 | 26 | 14 | 0 | 15 | 3 |
| `/recruitment/requests` | 招聘需求列表 | 39 | 13 | 13 | 2 | 8 | 4 |
| `/recruitment/candidates` | 候选人列表 | 22 | 10 | 5 | 3 | 0 | 7 |
| `/recruitment/candidates/:id` | 候选人详情 | 81 | 30 | 32 | 0 | 8 | 3 |
| `/training` | 培训计划 | 133 | 46 | 45 | 3 | 0 | 15 |
| `/notices` | 公告列表 | 69 | 44 | 14 | 3 | 8 | 15 |
| `/account` | 登录与账号安全 | 25 | 17 | 6 | 0 | 5 | 6 |
| `/system/users` | 用户管理 | 55 | 16 | 20 | 3 | 4 | 7 |
| `/system/roles` | 角色管理 | 92 | 42 | 30 | 3 | 19 | 8 |
| `/system/pages` | 页面管理 | 108 | 53 | 33 | 12 | 19 | 8 |
| `/system/permissions` | 权限管理 | 108 | 53 | 33 | 12 | 19 | 6 |
| `/workflow` | 审批流程中心 | 22 | 9 | 9 | 3 | 0 | 4 |
| `/workflow/cases/:id` | 审批事项详情 | 21 | 12 | 4 | 0 | 11 | — |
| `/benefits` | 社保公积金与福利 | 68 | 20 | 32 | 1 | 0 | 5 |
| `/system/settings` | 公司设置 | 61 | 33 | 19 | 1 | 0 | 5 |
| `/notifications` | 消息与通知中心 | 10 | 7 | 2 | 2 | 0 | 2 |
| `/system/audit` | 日志审计与运维 | 18 | 10 | 4 | 5 | 8 | 5 |
| `/system/pages/:pageCode/permissions` | 页面业务权限 | 21 | 10 | 7 | 1 | 0 | — |

七个注册详情路径的参数由 router/index.ts 统一转为数字正则（见 pages.tsv 的 resolved_route_pattern 列）；手写 pageCode 子路径不套用该数字约束。路由模板数不是 URL 实例数。

## 动态、共享、无法锁定项

- [frontend-static-inventory-dynamic-shared.tsv](frontend-static-inventory-dynamic-shared.tsv) 记录循环/动态 outlet、共享宿主、字面异步接入、无静态路径与定点说明：async-literal 1 / config-expandable 1 / filter-legacy 3 / filter-trigger 1 / no-matched-page-or-shell-path 15 / render-slot/outlet 32 / route-conditional-share 1 / runtime-cardinality 7 / script-renderer 3 / shared-conditional 1 / shared-host 1384 / template-loop 245。循环和 slot 行是定义锚点，不能乘以运行时数据、条件、角色或状态。重点另列报表定义筛选、员工子档案、薪资批次状态动作、IAM 授权树、页面业务权限的动态行和共享导入向导。
- [frontend-static-inventory-descriptors.tsv](frontend-static-inventory-descriptors.tsv) 给出 817 个 SFC 脚本对象字面量候选（column 600 / field 58 / filter 14 / option 48 / tab 97）；按具备字面 key/name/value/prop/id/code 和 label、外层 columns/tabs/fields 等命名提取。是补充线索，可能未挂载或有重复；TS 内联模板表达式、跨文件配置、动态计算结果和没有字面 label 的情况不穷举。
- **需要实机另证**：部署版本/编译包、服务端菜单与角色投影、实体/记录导致的行按钮、选择器或导入结果的真实数量、动态过滤选项与过滤结果、字段遮罩、可用/禁用/空态/失败态、以及每个动作的实际 API、持久化与下游结果。全部 NOT RUN。

## 逐行证据与复核

- [frontend-static-inventory-pages.tsv](frontend-static-inventory-pages.tsv)：39 路由的入口、声明权限、菜单、注册 API、图规模、独立按页计数及明示过滤列表；子路由业务权限行是父注册编码的子集，勿二次汇总。
- [frontend-static-inventory-nodes.tsv](frontend-static-inventory-nodes.tsv)：按源码位置找控件/触发器/字段/过滤；按 roles 精确分组、按 static_pages/async_only_pages 找页、按 scope 分离共享和全局组件。
- [frontend-static-inventory-sources.tsv](frontend-static-inventory-sources.tsv)：219 个 SFC 的 commit blob、每源计数和图边；shared 的调用点与实现区分。
- [frontend-static-inventory-actions.tsv](frontend-static-inventory-actions.tsv) 和 [frontend-static-inventory-ui-permissions.tsv](frontend-static-inventory-ui-permissions.tsv)：两套生成清单全量行及源码定位，动作另附窄口径字面交叉引用。
- 从仓库根运行 `node docs/testing/evidence/2026-12-09-f75f088e-live/frontend-static-inventory.cjs --check`：只读，重新解析并逐字节核对输出；`--write` 仅重生成此目录同前缀证据。脚本以 git ls-tree 枚举、git cat-file 读已锁定 blob、git show 读取锁定路由和编译清单。TSV 各字段压缩空白保留单行；源码定位以锁定提交为准。
- [frontend-static-inventory-snapshot.json](frontend-static-inventory-snapshot.json)：精确 commit/tree、解析器版本、分母摘要及 frontend/src 全部 Git blob，可核对读取对象。
- 历史 `docs/testing/_inventory_frontend.md` 只作为线索；旧数字不带入。由于代码版本、动作和字段分类、字面异步与共享处理口径不同，不直接比较旧模板节点总数。
