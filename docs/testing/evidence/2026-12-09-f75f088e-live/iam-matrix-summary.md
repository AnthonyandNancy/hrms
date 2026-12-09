# IAM 权限矩阵｜f75f088e

基线：`f75f088e43251a6ac4fbe4cf64c8c599081c5391`。以下区分**发布与数据事实**、**源码推导的正常界面**、**实际未运行的验证**。MySQL 8.4.13 的目录与演示角色快照分别采于 2026-12-09 02:11:26Z、02:11:31Z；角色时效按 2026-12-09 UTC 判定，员工归属按公司业务日 2026-12-09（Asia/Shanghai）计算。

## 1. 三个账号的正常 UI 和数据范围预期

| 演示账号 | 正常页面、菜单与动作预期（源码 + 发布态，非截图） | 数据范围、字段与已验证的样本 |
|---|---|---|
| `demo.hr` | 首次落地预期仪表盘，员工列表、合同、异动、审批中心有入口。员工详情和 `/workspace` 可达但不进侧栏。员工列表的新增、导入、导出和行归档/恢复虽有后端能力候选，普通控件仍被缺少 UI 操作授权挡住。无用户/角色管理页面授权；本实例的附加角色使审计页可达；薪资和页面管理另有「有入口而缺读能力」的分离，见下。 | 种子是 `HR_ADMIN`；快照有效角色另有 `AUDITOR`、`ATTENDANCE_SPECIALIST`。员工读取有 `COMPANY/P2_SENSITIVE`，另有一条带组织锚点的 `ORG_UNIT/P1_INTERNAL`；后者不缩小公司授权。6 个限定样本均匹配。工作流读取为公司范围；CASE 审批动态声明及无具体锚点的候选不代表全公司审批权。 |
| `demo.manager` | 首次落地预期仪表盘，有员工档案和审批中心入口；员工详情可按授权对象直达，无独立菜单。可读员工档案，无员工新增、改档、归档、导入或导出能力；没有角色治理、薪资入口。审批决定逐件依赖待办、范围、状态及职责分离。 | 快照只有 `LINE_MANAGER`。员工读取为 `MANAGED/P1_INTERNAL`；按有效经理关系查**直属**下属，不等于同部门、子部门、公司或本人档案。在 6 个限定样本中 4 个直属、4 个匹配员工读取。 |
| `demo.employee` | 无业务菜单及业务页面。渲染端公开/终止页不受角色页授权限制；成功登录且无其他授权时，空导航落地回退 `/forbidden`。`/workspace`、`/account` 不是本实例此账号的有效授权页面；不能以旧文档里的 EMPLOYEE 模板代替当前发布。 | 快照 0 个有效角色行、0 个存储绑定候选，有 1 个有效雇佣链接但样本业务读取为 0。账号安全接口的 `iam.session.manage` 是有效认证主体的固有 `SELF` 能力，不是业务 SELF，也不凭自身链接授予 UI 页面。 |

以上 6/4/0 仅在源码明确的 6 条合成 `DEMO_SEED` 雇佣记录中计算：有效雇佣、至少一条有效任职、未处于归档区间；再与存储的 COMPANY/MANAGED 员工读取锚点相交。未读取任何业务内容，非全库员工数、API 分页总数或接口授权结果。

## 2. 五个独立判定

1. **Page access**：非目录页必须已发布、为 ACTIVE 且父发布链有效。旧式 `role_pages` 路径还需有效读取能力；同时，当前 `PermissionProjection.php:446–494,500–529,568–618` 会对活动 `role_ui_permissions` 拥有的页面及其明细/父页面闭包单独放行页面外壳，不授予后端能力。此分支是仅看 `role-publication-inventory.jsonl` 或 `docs/02-permissions.md` 容易遗漏的差异。
2. **`menu_visible`**：仅控制已可达页是否出现在导航，还要求父菜单链可见；例如 `employee-detail` 与 `workspace` 都实测数据库标志为 0。合并「页面与权限」入口也不改变深链访问。依据 `PermissionProjection.php:626–654,787–809` 及 `frontend/src/router/index.ts:102–147`。
3. **动作**：编译动作、公布动作关系和 API 能力各自检查；投影中的按钮候选还可能受 `UiPermissionGate`、对象行的 allowed-actions、状态、附加能力、MFA 或 SoD 限制。例：员工新增不仅需要员工管理、入职能力，也需 `people.employee:create` UI 操作；通用导入和领域导入是两项能力。候选不是按钮实见或执行成功。
4. **对象范围**：`COMPANY` 是公司范围、无锚点 ID；`MANAGED` 取业务日有效汇报对象；`ORG_UNIT/ORG_SUBTREE` 分别要求组织 ID/子树，`CASE/PAYROLL_RUN` 要求与具体对象和相应成员关系匹配。动态声明可以让功能出现，不能代替具体对象授权。`SELF` 对这里的账号安全是固有正当范围，而非雇佣业务权限。仅 `SUPER_ADMIN` 发布了 `*`；仍有对象规则与 SoD。
5. **字段 profile**：P0/P1/P2/P3 是从公开到限制的层级。应使用覆盖该行的绑定 profile，受代码定义的字段上限、序列化掩码及导出白名单限制；页面汇总的最高 profile 不等于每行/字段获准。`people.employee.read` 的代码上限是 P2；本批没有实际序列化观察。依据 `CapabilityCatalog.php:126`、`CapabilityAuthorizer.php:242–288`、`FieldSet.php:157–178`。

## 3. 可报告的差异（发布事实 + 静态调用链；无运行时复现）

| 优先级 | 差异与影响 | 证据与建议 |
|---|---|---|
| P2 | **HR 有员工管理能力，但标准员工列表缺管理控件。** `demo.hr` 员工新增、导入、导出、归档/恢复所需的存储能力候选存在，但三项有效角色的活动 `people.employee` UI 操作并集仅为 `read`。因此不能把后端管理能力或页面动作列表当作可见按钮。 | `iam-matrix-db-demo.json`、`iam-matrix-db-catalog.json`；`EmployeeListPage.vue:97–102,311–335,396–405`。按产品定案核对 UI 预设与后端动作的配对；不以自动扩大后端权限解决。 |
| P2 | **HR 的薪资页面入口与后台读取能力不匹配。** `HR_ADMIN` 发布了 `payroll.run:read` 与 `payroll.run.detail:read` UI 操作，但没有两个薪资页的传统角色页行；UI 所有权路径仍会放行。`demo.hr` 无存储薪资读取能力且无该动态声明，故预期可见薪资列表入口但不能读取薪资运行数据，详情为无独立菜单的同类页面。附加的 `AUDITOR` 也令 `system-pages` 出现类似外壳/后端读取分离。 | `RolePageAssignmentCatalog.php:100–120,327–334`、`PermissionProjection.php:568–618`、`backend/routes/api.php:1470–1484`。修订角色导航预设或呈现准确的无业务权限状态；**未证明任何数据泄露**。 |
| P2 | **仅组织范围的员工读授权与部分目录读取入口不一致。** `HR_SPECIALIST` 发布 `ORG_UNIT/P2_SENSITIVE` 员工读取和列表/详情 UI 授权，但员工列表/详情入口额外只接受 COMPANY 或 MANAGED；单独组织范围授予不能满足这条门禁。 | `EmployeeController.php:38–68,140–175,298–304`；`CapabilityAuthorizer.php:346–369` 另有组织范围查询处理。让目录入口判断与允许的范围保持一致，或修改发布预设使限制明示。没有用额外角色账号做 API 调用。 |
| P2 | **员工列表/详情的角色字段脱敏没有形成可核实的序列化闭环。** 已看到行范围先于分页或详情判断，但此读路径把共享固定投影直接返回，未见按匹配绑定对员工行应用 `fields()/FieldSet`。因此不能凭 HR 的 P2 与经理的 P1 标签宣称实际响应体已分层脱敏。 | `EmployeeController.php:50–68,159–201`；`AsOfEmployeeQuery.php:31–50,172–203,209–264`；`CapabilityAuthorizer.php:51–70,242–288`。按拥有模块的字段规范接入行级字段投影，并补齐合成数据的独立响应证据；本审计未取任何字段值。 |

另一个实例差异是 `demo.hr` 同时拥有三项有效角色，而非干净的 `HR_ADMIN` 单角色样本。该事实本身不证明角色分配错误。`EMPLOYEE` 虽仍有历史角色/页面定义，`SeedRolePresetsCommand.php:73–76,203` 明确不自动创建，`SeedDemoCommand.php:54–60` 不替 `demo.employee` 分配角色；14 个活动发布角色里有 `ONBOARDING_CLERK`、无 `EMPLOYEE`。
