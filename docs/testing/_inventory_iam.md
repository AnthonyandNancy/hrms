# FactoryHR IAM 角色权限与测试账号盘点

> 盘点时间：2026-12-07 12:36 +08:00（2026-12-07 04:36 UTC）
> 盘点对象：`D:\code\ai\factoryHR` 源码 + `factoryhr-mysql-1` 当前数据库
> 操作约束：只读。数据库仅执行 `SELECT` / `SHOW` / `SET @d`（会话变量），未执行
> `INSERT`、`UPDATE`、`DELETE`、DDL 或业务命令；未通过登录接口创建会话；未导出任何密码、
> session、token、Cookie 或 MFA 密钥。

## 0. 结论摘要

| 指标 | 当前值 | 口径 |
|---|---:|---|
| 用户数 | **7** | `users` 7 行，`status=ACTIVE` 7 行 |
| 角色数 | **14** | `roles` 14 个持久化角色，全部 `ACTIVE`；代码模板另有 1 个未落库的 `EMPLOYEE` |
| 页面数 | **55** | `iam_pages` 55 个发布节点：38 个可执行页面 + 17 个目录节点 |
| 能力数 | **204** | `capabilities` 204 个 `ACTIVE`，与编译目录 `CapabilityCatalog` 的 204 一致 |
| 可用账号 | **7 个活跃/口令已提供；6 个具备有效角色与页面** | `demo.employee` 的 `EMPLOYEE` 角色实体缺失，不能算有效授权账号 |
| 页面动作 | **207** | `iam_page_actions` 207 个唯一 action key，覆盖 31 个页面 |
| UI 业务权限 | **141** | 124 个业务 UI 操作 + 17 个目录内部 `nav.directory.entry.*` |
| 服务端角色能力行 | **430** | `role_capabilities` 430 行（含 1 行 `*` 通配） |
| 角色页面授权行 | **181** | 实时投影中按“角色×页面”计为 173 对；10 条 role_page 授权仍不可达，另有 2 个 UI 入口补足页面 |
| 用户角色行 | **9** | 7 条有效、1 条陈旧 auth_version、1 条指向不存在角色 |
| 授权绑定行 | **247** | 246 行 `source_binding_key` 为 NULL/空串，1 行与用户当前 auth_version 不一致 |

当前环境：容器 `factoryhr-mysql-1` 为 MySQL **8.4.13**；`factoryhr-php-app-1` 运行时
`APP_ENV=local`、`IAM_MFA_ENABLED=false`；MySQL 数据库名 `factoryhr`。compose 使用 MySQL 8.4、
Redis 作为 session 驱动。演示种子口令变量存在，但值未读取、未记录、未输出。

---

## 1. 角色及预置权限矩阵

### 1.1 口径与重要前提

1. 本表以当前数据库的实际行数为主，同时与代码目录交叉核对。14 个数据库角色中，
   `SYSTEM_ADMIN` 及以下普通角色的能力行数与 `RoleTemplateCatalog` 一致；`EMPLOYEE`
   在代码中存在，但 `iam:seed-role-presets` 明确跳过它，数据库没有该角色行。
2. 页面授权、菜单显示、UI 操作、后端能力和行数据范围是彼此独立的判定。表中的
   “页面授权”来自 `role_pages`；“可达页面”由实时 `PermissionProjection` 计算：
   `role_pages` 页面还要求页面 `ACTIVE` 且角色具备 `required_read_code`
   （`public` 和 intrinsic `iam.session.manage` 除外）；此外，精确
   `role_ui_permissions` 操作会按 UI-owned page 规则带入页面入口。因此可达页面可能少于
   页面授权（required-read 缺失），也可能多于页面授权（UI 入口）。UI 入口不等于后端读能力。
3. 数据范围采用 `role_capabilities.anchor_mode + anchor_id`：
   - `COMPANY`：单公司全范围，无需 anchor id；
   - `ORG_UNIT#1`：固定指向组织根节点 `FACTORYHR-HQ`（`org_units.id=1`, `type=COMPANY`）；
   - `CASE↻`：`DYNAMIC / assigned_case`，按当前审批事项成员关系解析；
   - `PAYROLL_RUN↻`：`DYNAMIC / assigned_run`，按当前薪资批次成员关系解析；
   - `MANAGED`：按业务日期解析直属下属；
   - `SELF`：账号/本人雇佣关系。
4. `SUPER_ADMIN` 的唯一能力行是通配 `*`，按编译能力目录展开为 204 个能力；这不是 204 条
   `role_capabilities` 行。其余角色均为显式能力。
5. “有效菜单”按当前可达页面实际覆盖的目录节点去重；“页面动作”为角色能力可命中
   `iam_page_actions` 的不同 action key 数；`SUPER_ADMIN` 为 207 个动作全量。

### 1.2 角色总表

| 角色 | 名称 | 类型/状态 | 当前成员 | 有效菜单组 | 页面授权 / 可达 | UI 操作授权 | 可执行页面动作 | 后端能力（库内行） | 数据范围（能力行） | 字段上限 |
|---|---|---|---:|---:|---:|---:|---:|---|---|---|
| `SUPER_ADMIN` | 超级管理员 | PROTECTED / ACTIVE | 1 | 17 | 38 / 38 | 124 | 207 | 1（`*` → 204 个有效能力） | `* / COMPANY×1` | P3_RESTRICTED |
| `SYSTEM_ADMIN` | 系统管理员 | NORMAL / ACTIVE | 1 | 1 | 8 / 8 | 9 | 46 | 43 | COMPANY×42; SELF×1 | P2_SENSITIVE |
| `HR_ADMIN` | 人力资源管理员 | NORMAL / ACTIVE | 1 | 17 | 28 / 30 | 20 | 139 | 137 | COMPANY×135; CASE↻×1; SELF×1 | P3_RESTRICTED |
| `HR_SPECIALIST` | 人事专员 | NORMAL / ACTIVE | 0 | 11 | 19 / 18 | 8 | 64 | 61 | ORG_UNIT#1×55; COMPANY×4; CASE↻×1; SELF×1 | P3_RESTRICTED |
| `RECRUITER` | 招聘专员 | NORMAL / ACTIVE | 0 | 5 | 11 / 10 | 3 | 29 | 29 | ORG_UNIT#1×27; CASE↻×1; SELF×1 | P3_RESTRICTED |
| `PAYROLL_SPECIALIST` | 薪资专员 | NORMAL / ACTIVE | 1 | 4 | 8 / 7 | 3 | 29 | 20 | COMPANY×13; PAYROLL_RUN↻×6; SELF×1 | P3_RESTRICTED |
| `PAYROLL_APPROVER` | 薪资审批人 | NORMAL / ACTIVE | 2 | 4 | 7 / 7 | 6 | 15 | 14 | COMPANY×7; PAYROLL_RUN↻×6; SELF×1 | P3_RESTRICTED |
| `ATTENDANCE_SPECIALIST` | 考勤专员 | NORMAL / ACTIVE | 0 | 7 | 11 / 10 | 5 | 34 | 38 | ORG_UNIT#1×32; COMPANY×5; SELF×1 | P2_SENSITIVE |
| `LINE_MANAGER` | 直属主管 | NORMAL / ACTIVE | 1 | 10 | 17 / 16 | 8 | 23 | 34 | MANAGED×33; SELF×1 | P2_SENSITIVE |
| `ONBOARDING_CLERK` | 入职经办人 | NORMAL / ACTIVE | 0 | 2 | 6 / 6 | 3 | 25 | 8 | COMPANY×7; SELF×1 | P2_SENSITIVE |
| `AUDITOR` | 审计员 | NORMAL / ACTIVE | 0 | 3 | 10 / 8 | 4 | 9 | 8 | COMPANY×7; SELF×1 | P2_SENSITIVE |
| `TRAINING_ADMIN` | 培训管理员 | NORMAL / ACTIVE | 0 | 3 | 7 / 5 | 2 | 23 | 18 | COMPANY×17; SELF×1 | P2_SENSITIVE |
| `BENEFITS_ADMIN` | 福利管理员 | NORMAL / ACTIVE | 0 | 2 | 6 / 5 | 2 | 17 | 10 | COMPANY×9; SELF×1 | P2_SENSITIVE |
| `REPORT_VIEWER` | 报表查看员 | NORMAL / ACTIVE | 0 | 3 | 5 / 5 | 1 | 9 | 9 | ORG_UNIT#1×8; SELF×1 | P2_SENSITIVE |

> 成员数按“当前用户 `auth_version` + 有效日期 + 有效角色实体”口径统计。`SUPER_ADMIN`
> 另有 1 条 `auth_version=1` 的陈旧 `user_roles` 行，不在当前成员数内；`demo.employee`
> 指向不存在的 `EMPLOYEE` 角色，不计入任何角色成员。

### 1.3 能力模块覆盖（显式能力，按模块去重）

| 角色 | 能力覆盖（模块/数量） |
|---|---|
| `SUPER_ADMIN` | 通配 `*`，有效覆盖全部 204 个能力 |
| `SYSTEM_ADMIN` | IAM 36；平台管理 3；系统设置 3；考勤休假 1 |
| `HR_ADMIN` | 考勤休假 29；员工档案 18；IAM 13；招聘 13；组织架构 12；绩效 11；人事异动 10；培训 8；报表 6；公告 4；审批 4；福利 3；通知 3；平台 2；系统设置 1 |
| `HR_SPECIALIST` | 考勤休假 19；员工档案 13；人事异动 10；组织架构 8；报表 4；审批 3；平台 2；IAM 1；通知 1 |
| `RECRUITER` | 招聘 15；人事异动 2；员工档案 2；审批 2；报表 2；组织架构 2；IAM 1；人才 1；平台 1；通知 1 |
| `PAYROLL_SPECIALIST` | 薪资 9；考勤休假 3；员工档案 2；报表 2；IAM 1；平台 1；福利 1；通知 1 |
| `PAYROLL_APPROVER` | 薪资 9；报表 2；IAM 1；员工档案 1；通知 1 |
| `ATTENDANCE_SPECIALIST` | 考勤休假 29；员工档案 2；平台 2；报表 2；IAM 1；组织架构 1；通知 1 |
| `LINE_MANAGER` | 考勤休假 13；绩效 5；人事异动 3；培训 2；审批 2；报表 2；组织架构 2；IAM 1；公告 1；员工档案 1；招聘 1；通知 1 |
| `ONBOARDING_CLERK` | 组织架构 3；员工档案 2；IAM 1；人事异动 1；审批 1 |
| `AUDITOR` | IAM 4；报表 2；组织架构 1；通知 1 |
| `TRAINING_ADMIN` | 培训 12；IAM 1；员工档案 1；报表 1；组织架构 1；绩效 1；通知 1 |
| `BENEFITS_ADMIN` | 福利 3；IAM 1；员工档案 1；平台 1；报表 1；组织架构 1；薪资 1；通知 1 |
| `REPORT_VIEWER` | 报表 5；IAM 1；员工档案 1；组织架构 1；通知 1 |

### 1.4 `EMPLOYEE` 特殊说明

- 代码模板存在：`RoleTemplateCatalog` 第 470 行为 `EMPLOYEE`，只含 intrinsic
  `iam.session.manage`，页面预置为 `account`、`workspace`（`RolePageAssignmentCatalog`
  第 371 行）。
- `iam:seed-role-presets` 的第 74 行显式 `continue` 跳过 `EMPLOYEE`，因此
  `roles` 中没有 `EMPLOYEE` 行，`role_pages`/`role_ui_permissions` 也没有该角色的授权行。
- `iam:seed-demo` 仍给 `demo.employee` 写入 `EMPLOYEE` 的 `user_roles`，形成悬挂绑定；
  运行时 `UserRole` 的 `whereHas('role')` 会过滤掉它，所以该用户当前有效角色、页面、能力均为 0。

---

## 2. 当前测试账号

### 2.1 账号总表

所有 7 个账号都是 `ACTIVE`，`is_privileged` 仅 `demo.admin=1`；当前 MFA 因子全部为 0，
因为运行时 `IAM_MFA_ENABLED=false`。表中“能力”为有效能力口径；对动态薪资角色，
包含运行时 resolver 生成的 null-anchor 能力声明。

| 用户名 | 显示名 | 状态 | auth_version | 有效角色 | 角色有效期 | 可达页面 | 有效能力 | UI 操作 | MFA | 口令 | 备注 |
|---|---|---:|---:|---|---|---:|---:|---:|---|---|---|
| `demo.admin` | 系统管理员 | ACTIVE | 2 | `SUPER_ADMIN` + `SYSTEM_ADMIN` | SUPER_ADMIN 2026-12-07→2027-01-06；SYSTEM_ADMIN 2026-12-07→2027-12-07 | 38 | 204 | 124 | 无 | 已提供 | 唯一超级管理员；另有 1 条陈旧 v1 `SUPER_ADMIN` 绑定 |
| `demo.hr` | 人事管理员 | ACTIVE | 1 | `HR_ADMIN` | 2026-12-07→2027-12-07 | 30 | 137 | 20 | 无 | 已提供 | 管理与 IAM 能力过宽，见风险 R-05；2 个薪资页由 UI 操作入口带入 |
| `demo.manager` | 部门经理 | ACTIVE | 1 | `LINE_MANAGER` | 2026-12-07→2027-12-07 | 16 | 34 | 8 | 无 | 已提供 | 雇佣关系 1，直属下属 2 人；用于 MANAGED 范围测试 |
| `demo.employee` | 普通员工 | ACTIVE | 1 | `EMPLOYEE`（角色实体缺失，有效角色为空） | 2026-12-07→2027-12-07 | 0 | 0 | 0 | 无 | 已提供 | 悬挂角色绑定；当前只能验证 intrinsic session 能力 |
| `demo.payroll` | 薪资专员 | ACTIVE | 1 | `PAYROLL_SPECIALIST` | 2026-12-07→2027-12-07 | 7 | 20 | 3 | 无 | 已提供 | 14 条固定绑定 + 6 个动态薪资声明；当前无薪资批次对象 |
| `demo.payroll.approver` | 薪资审批人 | ACTIVE | 1 | `PAYROLL_APPROVER` | 2026-12-07→2027-12-07 | 7 | 14 | 6 | 无 | 已提供 | 8 条固定绑定 + 6 个动态薪资声明；当前无薪资批次对象 |
| `demo.payroll.publisher` | 薪资发布人 | ACTIVE | 1 | `PAYROLL_APPROVER` | 2026-12-07→2027-12-07 | 7 | 14 | 6 | 无 | 已提供 | 与 approver 同角色、同能力；不是独立“发布人”角色 |

补充事实：

- `demo.admin` 快照时有 6 条 session 记录，其中 5 条在快照时刻未过期且未撤销；仅记录计数，
  未查询或输出任何 session/token 值。
- `demo.admin` 的 `mfa_enrolled_at` 为空，其余账号也为空。
- 7 个账号的口令状态均为“已提供”；本文不记录口令来源变量值或口令派生信息。
- 账号的有效角色绑定均来自 `user_roles`；`demo.employee` 的 `role_code=EMPLOYEE`
  在 `roles` 表不存在，因此该行不可解析。

### 2.2 组织与雇佣关系

- 当前组织树有 8 个 `ACTIVE` 组织节点：
  - `FACTORYHR-HQ`（id=1，`COMPANY`，根）；
  - `ORG-ENG`（id=2）、`ORG-PLATFORM`（id=3）、`ORG-SALES`（id=4）、
    `ORG-HR`（id=102）、`ORG-FIN`（id=103）、`ORG-OPS`（id=106）、`ORG-TECH`（id=107）。
- `employment_user_links` 只有 4 条：
  - `demo.admin`、`demo.hr`、`demo.manager` 都指向 `employment_id=1`（`DEMO-0001`）；
  - `demo.employee` 指向 `employment_id=2`（`DEMO-0002`）；
  - 三个 payroll 账号均未绑定 employment。
- `employment_id=1` 是两名直属下属的上级 assignment：`employment_id=2`、`employment_id=3`。
  因此 `demo.manager` 的 `MANAGED` 范围当前有 2 个直属下属。
- 共 16 个 employment、18 条当前有效 assignment；当前有 0 个 payroll run、0 个 payroll run
  member、0 个 case、0 个 case member。

---

## 3. 可用于测试的账号建议

> 新建账号/角色仅作为测试建议，本次没有创建。所有新账号或角色都应通过正常 IAM 管理流程在
> 隔离测试库创建，不在本次盘点中写入。

| 测试目标 | 推荐账号 | 现状/所需配置 | 推荐角色与范围 | 口令 |
|---|---|---|---|---|
| 正向全量 smoke | `demo.admin` | 已存在 | `SUPER_ADMIN` + `SYSTEM_ADMIN`；COMPANY/P3；预期 38 页、204 能力 | 已提供 |
| 正向 HR 管理 | `demo.hr` | 已存在 | `HR_ADMIN`；COMPANY；预期 30 页、137 能力 | 已提供 |
| 正向薪资准备 | `demo.payroll` | 已存在；需创建至少 2 个 payroll run 及 capability-specific membership | `PAYROLL_SPECIALIST`；PAYROLL_RUN↻ + COMPANY | 已提供 |
| 正向薪资审批/发布 | `demo.payroll.approver`、`demo.payroll.publisher` | 已存在；需创建 payroll run 及 membership；二者角色相同 | `PAYROLL_APPROVER`；PAYROLL_RUN↻ + COMPANY；用不同 user 身份测试 SOD | 已提供 |
| 只读审计 | `test.auditor` | 需创建并绑定 `AUDITOR` | COMPANY；预期 8 个可达页面、8 个能力；无业务写能力 | 需创建 |
| 无权限（登录后 403） | `test.no_role` | 需创建，不分配任何角色 | 无角色；用于登录、`/me`、intrinsic session 与业务 403 的基线 | 需创建 |
| 多角色并集 | `test.hr_auditor` | 需创建，绑定 `HR_ADMIN` + `AUDITOR` | HR 页面与审计页面并集；审计能力补充 HR_ADMIN 未覆盖的读取能力 | 需创建 |
| 多角色 SOD | `test.payroll_both` | 需创建，绑定 `PAYROLL_SPECIALIST` + `PAYROLL_APPROVER`；分配时按规则确认 SOD 风险 | 同一测试用户同时准备和审批；验证同一 payroll run 的 object-level SOD 仍拒绝 | 需创建 |
| 数据范围：直属下属 | `demo.manager` | 已存在，employment 1 有 2 名直属下属 | `LINE_MANAGER`；MANAGED | 已提供 |
| 数据范围：部门隔离 A | `test.hr_eng` | 需创建；建议复制一个 HR 只读/经办角色并固定 `ORG_UNIT anchor_id=2` | `QA_ORG_ENG_SCOPE`（`ORG-ENG`，id=2） | 需创建 |
| 数据范围：部门隔离 B | `test.hr_sales` | 需创建；建议复制同一角色并固定 `ORG_UNIT anchor_id=4` | `QA_ORG_SALES_SCOPE`（`ORG-SALES`，id=4） | 需创建 |
| 数据范围：薪资批次隔离 | `demo.payroll` / `demo.payroll.approver` | 已存在；需构造 run A/run B 及不同 `payroll_run_members.member_role` | 验证 preparer 不能看到未授权 run，approve/publish 只对相应 membership 生效 | 已提供 |
| 数据范围：CASE 隔离 | `demo.hr` + 一个对照账号 | 已存在；需构造 2 个 case 及 `case_members`，或创建专用审批账号 | `HR_ADMIN` 的 `CASE↻ assigned_case`；当前无 case 对象 | 已提供 |

账号建议要点：

- **正向最小权限**优先使用 `demo.hr`、`demo.payroll`、`demo.payroll.approver`，不要用
  `demo.admin` 替代所有正向测试；`SUPER_ADMIN` 通配会掩盖页面/能力/范围的缺陷。
- **只读**建议用新建 `test.auditor`，不要用 `demo.hr`；`HR_ADMIN` 含多项 critical IAM 能力。
- **无权限**建议新建 `test.no_role`。现有 `demo.employee` 可临时验证“有账号但无有效角色”，
  但它是悬挂角色数据缺陷，不能当作稳定测试夹具。
- **多角色**不要用 `demo.admin` 的 `SUPER_ADMIN + SYSTEM_ADMIN` 作为代表：通配使并集测试失真；
  应使用 `HR_ADMIN + AUDITOR` 或 `PAYROLL_SPECIALIST + PAYROLL_APPROVER`。
- **数据范围**：现有 `ORG_UNIT#1` 是公司根节点，不能证明部门隔离；必须新建指向 id=2/id=4 的
  scoped role 或等价测试角色。当前也没有 payroll run/case 对象，动态范围测试必须先构造夹具。

---

## 4. 关键权限点和页面授权映射

### 4.1 页面目录与角色授权

口径：下表为 38 个非目录页面；所有页面 `state=ACTIVE`。`required_read` 是页面读取的
后端能力。页面可达有两个来源：① `role_pages` 页面授权且具备 required-read 能力；
② `role_ui_permissions` 精确 UI 操作带入的 page entry（ADR-0047/0048）。因此
“可达角色（含 UI 入口）”中的角色可能能进入页面，却没有 required-read 对应的读 API 能力；
页面可见不等于数据/API 可读。角色缩写在本节末定义。目录节点（17 个）本身不授予权限，
只提供菜单显示层级。

| 页面 / 路径 | 类型 | 菜单 | 菜单可见 | required-read | 动作数 | 可达角色（含 UI 入口） |
|---|---|---|---:|---|---:|---|
| `dashboard` / `/dashboard` | workspace | 仪表盘 | 是 | `reporting.dashboard.read` | 0 | ATT,AUD,HRA,HRS,LM,PA,PS,REC,RPV,SA |
| `reports` / `/reports` | workspace | 报表中心 | 是 | `reporting.report.read` | 2 | ATT,AUD,BEN,HRA,HRS,LM,PA,PS,REC,RPV,SA,TRN |
| `notices` / `/notices` | workspace | 公告通知 | 是 | `engagement.notice.read` | 15 | HRA,LM,SA |
| `notifications` / `/notifications` | governance | 系统管理 | 是 | `notification.read` | 2 | ATT,AUD,BEN,HRA,HRS,LM,PA,PS,REC,RPV,SA,TRN |
| `account` / `/account` | governance | 系统管理 | 是 | `iam.session.manage` | 6 | ALL(14) |
| `workspace` / `/workspace` | base | — | 否 | `iam.session.manage` | 0 | ALL(14) |
| `hr-employees` / `/hr/employees` | workspace | 员工档案 | 是 | `people.employee.read` | 4 | HRA,HRS,LM,ONB,SA |
| `employee-detail` / `/hr/employees/:id` | detail | 员工档案 | 否 | `people.employee.read` | 20 | HRA,HRS,LM,ONB,SA |
| `hr-movements` / `/hr/movements` | workspace | 员工档案 | 是 | `lifecycle.case.read` | 7 | HRA,HRS,SA |
| `hr-movements-by-id` / `/hr/movements/:id` | detail | 员工档案 | 否 | `lifecycle.case.read` | 0 | HRA,HRS,SA |
| `hr-departments` / `/hr/departments` | workspace | 部门管理 | 是 | `org.unit.read` | 4 | HRA,HRS,SA |
| `hr-positions` / `/hr/positions` | workspace | 岗位管理 | 是 | `org.position.read` | 4 | HRA,HRS,SA |
| `hr-contracts` / `/hr/contracts` | workspace | 劳动合同 | 是 | `people.contract.read` | 3 | HRA,HRS,SA |
| `hr-contracts-by-id` / `/hr/contracts/:id` | detail | 劳动合同 | 否 | `people.contract.read` | 3 | HRA,HRS,SA |
| `attendance` / `/attendance` | workspace | 考勤打卡 | 是 | `time.attendance.read` | 9 | ATT,HRA,HRS,LM,SA |
| `leave` / `/leave` | workspace | 请假管理 | 是 | `time.leave.read` | 8 | ATT,HRA,HRS,LM,SA |
| `overtime` / `/overtime` | workspace | 加班管理 | 是 | `time.overtime.read` | 6 | ATT,HRA,HRS,LM,SA |
| `travel` / `/travel` | workspace | 出差管理 | 是 | `time.travel.read` | 6 | ATT,HRA,HRS,LM,SA |
| `payroll` / `/payroll` | workspace | 薪资管理 | 是 | `payroll.run.read` | 11 | HRA,PA,PS,SA |
| `payroll-run-detail` / `/payroll/runs/:id` | detail | 薪资管理 | 否 | `payroll.run.read` | 12 | HRA,PA,PS,SA |
| `performance` / `/performance` | workspace | 绩效考核 | 是 | `performance.cycle.read` | 5 | HRA,LM,SA |
| `performance-cycle-detail` / `/performance/cycles/:id` | detail | 绩效考核 | 否 | `performance.cycle.read` | 3 | HRA,LM,SA |
| `recruitment-requests` / `/recruitment/requests` | workspace | 招聘需求 | 是 | `recruitment.requisition.read` | 4 | HRA,REC,SA |
| `recruitment-candidates` / `/recruitment/candidates` | workspace | 候选人 | 是 | `recruitment.candidate.read` | 7 | HRA,REC,SA |
| `recruitment-candidates-by-id` / `/recruitment/candidates/:id` | detail | 候选人 | 否 | `recruitment.candidate.read` | 3 | HRA,REC,SA |
| `training` / `/training` | workspace | 培训管理 | 是 | `training.program.read` | 15 | HRA,SA,TRN |
| `workflow` / `/workflow` | governance | 系统管理 | 是 | `workflow.case.read` | 4 | AUD,HRA,LM,ONB,REC,SA |
| `workflow-case-detail` / `/workflow/cases/:id` | detail | 系统管理 | 否 | `workflow.case.read` | 0 | HRA,LM,ONB,REC,SA |
| `benefits` / `/benefits` | governance | 系统管理 | 是 | `benefit.read` | 5 | BEN,HRA,SA |
| `system-audit` / `/system/audit` | governance | 系统管理 | 是 | `iam.audit.read` | 5 | AUD,SA,SYS |
| `system-pages` / `/system/pages` | governance | 系统管理 | 是 | `iam.page.read` | 8 | AUD,SA,SYS |
| `system-permissions` / `/system/permissions` | governance | 系统管理 | 是 | `iam.permission.read` | 6 | SA,SYS |
| `system-roles` / `/system/roles` | governance | 系统管理 | 是 | `iam.role.read` | 8 | SA,SYS |
| `system-settings` / `/system/settings` | governance | 系统管理 | 是 | `platform.settings.read` | 5 | ATT,HRA,HRS,SA,SYS |
| `system-users` / `/system/users` | governance | 系统管理 | 是 | `iam.user.read` | 7 | SA,SYS |
| `login` / `/login` | base | — | 否 | `public` | 0 | SA（公开壳路由，授权行不应作为业务判定） |
| `forbidden` / `/forbidden` | base | — | 否 | `public` | 0 | SA（公开壳路由，授权行不应作为业务判定） |
| `not-found` / `/not-found` | base | — | 否 | `public` | 0 | SA（公开壳路由，授权行不应作为业务判定） |

角色缩写：`SA=SUPER_ADMIN`、`SYS=SYSTEM_ADMIN`、`HRA=HR_ADMIN`、`HRS=HR_SPECIALIST`、
`REC=RECRUITER`、`PS=PAYROLL_SPECIALIST`、`PA=PAYROLL_APPROVER`、
`ATT=ATTENDANCE_SPECIALIST`、`LM=LINE_MANAGER`、`ONB=ONBOARDING_CLERK`、`AUD=AUDITOR`、
`TRN=TRAINING_ADMIN`、`BEN=BENEFITS_ADMIN`、`RPV=REPORT_VIEWER`。
`ALL(14)` 表示上述 14 个数据库角色全部有页面授权。

### 4.2 关键/高风险能力点

下表列出 35 个 `risk=critical` 能力；`页面动作映射` 为 `iam_page_actions` 中的页面，
`—` 表示当前没有页面按钮关系（可能是 API-only/技术操作，也可能缺少动作发布，不能据此推断
端点不存在）。`锚点`和字段上限均来自代码目录及库表同步结果。

| 能力 | 中文名 | 锚点 | 字段上限 | 页面动作映射 |
|---|---|---|---|---:|
| `benefit.manage` | 管理福利方案 | ORG_UNIT/ORG_SUBTREE/COMPANY | P2 | `benefits` |
| `iam.binding.manage` | 管理授权绑定 | COMPANY | P1 | — |
| `iam.field.manage` | 管理字段策略 | COMPANY | P2 | — |
| `iam.page.bind-permission` | 绑定页面权限 | COMPANY | P1 | `system-pages`, `system-permissions` |
| `iam.page.publish` | 发布页面 | COMPANY | P1 | `system-pages` |
| `iam.page.sync` | 同步页面目录 | COMPANY | P1 | `system-pages` |
| `iam.role.assign-users` | 分配角色用户 | COMPANY | P2 | — |
| `iam.role.authorize` | 角色授权 | COMPANY | P2 | `system-roles` |
| `iam.role.delete` | 退役角色 | COMPANY | P1 | `system-roles` |
| `iam.role.manage` | 管理角色 | COMPANY | P1 | — |
| `iam.scope.manage` | 管理数据范围 | COMPANY | P2 | — |
| `iam.user.assign-roles` | 分配用户角色 | COMPANY | P2 | `system-roles`, `system-users` |
| `iam.user.disable` | 停用用户 | COMPANY | P1 | `system-users` |
| `iam.user.manage` | 管理用户账号 | ORG_UNIT/ORG_SUBTREE/COMPANY | P1 | — |
| `iam.user.reset-password` | 重置用户密码 | COMPANY | P1 | `system-users` |
| `lifecycle.offboard.manage` | 办理离职 | ORG_UNIT/ORG_SUBTREE/COMPANY | P2 | `hr-movements` |
| `lifecycle.terms.manage` | 管理雇佣条款版本 | ORG_UNIT/ORG_SUBTREE/COMPANY | P3 | `hr-movements` |
| `payroll.compensation.import` | 导入员工薪酬 | COMPANY | P3 | — |
| `payroll.compensation.manage` | 管理员工薪酬 | COMPANY | P2 | `payroll` |
| `payroll.export` | 导出薪资批次 | PAYROLL_RUN/COMPANY | P3 | — |
| `payroll.parameters.manage` | 管理薪资参数 | COMPANY | P2 | `benefits` |
| `payroll.run.approve` | 审批薪资批次 | PAYROLL_RUN/COMPANY | P2 | `payroll-run-detail` |
| `payroll.run.close` | 关闭薪资批次 | PAYROLL_RUN/COMPANY | P2 | `payroll-run-detail` |
| `payroll.run.correct` | 更正薪资批次 | PAYROLL_RUN/COMPANY | P2 | `payroll-run-detail` |
| `payroll.run.prepare` | 准备薪资批次 | PAYROLL_RUN/COMPANY | P2 | `payroll`, `payroll-run-detail` |
| `payroll.run.publish` | 发布薪资批次 | PAYROLL_RUN/COMPANY | P2 | `payroll`, `payroll-run-detail` |
| `payroll.run.reopen` | 重开薪资批次 | PAYROLL_RUN/COMPANY | P2 | `payroll-run-detail` |
| `payroll.run.review` | 复核薪资批次 | PAYROLL_RUN/COMPANY | P2 | `payroll`, `payroll-run-detail` |
| `payroll.salary-adjustment.manage` | 管理调薪 | COMPANY | P2 | — |
| `people.contract.terminate` | 终止劳动合同 | ORG_UNIT/ORG_SUBTREE/COMPANY | P2 | `hr-contracts-by-id` |
| `recruitment.candidate.convert` | 办理候选人入职 | ORG_UNIT/ORG_SUBTREE/COMPANY | P2 | `recruitment-candidates` |
| `system.backup.manage` | 管理系统备份 | COMPANY | P2 | — |
| `system.settings.manage` | 管理系统设置 | COMPANY | P2 | `system-settings` |
| `time.overtime.settle` | 结算或冲销加班 | PAYROLL_RUN/COMPANY | P2 | `overtime` |
| `workflow.case.admin` | 管理审批事项及改派 | CASE/COMPANY | P2 | `workflow` |

P3_RESTRICTED 字段上限的能力共有 7 个：`lifecycle.terms.manage`、
`payroll.compensation.import`、`payroll.export`、`payroll.payslip.read`、
`payroll.payslip.read.self`、`recruitment.offer.manage`、`recruitment.offer.accept`。
其中 `payroll.payslip.read` 由 `PAYROLL_SPECIALIST`/`PAYROLL_APPROVER` 持有，
`recruitment.offer.*` 由 `HR_ADMIN`/`RECRUITER` 持有，`lifecycle.terms.manage` 由
`HR_ADMIN`/`HR_SPECIALIST` 持有；`payroll.export`、`payroll.compensation.import`
由 `PAYROLL_SPECIALIST` 持有；`SUPER_ADMIN` 通过通配覆盖全部。

### 4.3 页面授权与 required-read 能力不匹配

以下 12 条 `role_pages` 有页面授权，但角色没有该页面的 `required_read_code`。其中
`AUDITOR` 的 `system-pages`、`workflow` 两条还有对应 `role_ui_permissions` 的 `read`
操作，按 ADR-0047 的 UI-owned page 规则可以进入页面，但后端读 API 仍缺能力；其余 10 条
没有 UI 入口，页面实际不可达。不能按 `role_pages` 行数直接当作可达页面数。

| 角色 | 页面 | 缺失 required-read 能力 | 页面入口结果 |
|---|---|---|---|
| `ATTENDANCE_SPECIALIST` | `notices` | `engagement.notice.read` | 不可达 |
| `AUDITOR` | `notices` | `engagement.notice.read` | 不可达 |
| `AUDITOR` | `system-pages` | `iam.page.read` | UI 入口可达，读 API 能力缺失 |
| `AUDITOR` | `workflow` | `workflow.case.read` | UI 入口可达，读 API 能力缺失 |
| `AUDITOR` | `workflow-case-detail` | `workflow.case.read` | 不可达 |
| `BENEFITS_ADMIN` | `dashboard` | `reporting.dashboard.read` | 不可达 |
| `HR_SPECIALIST` | `notices` | `engagement.notice.read` | 不可达 |
| `LINE_MANAGER` | `training` | `training.program.read` | 不可达 |
| `PAYROLL_SPECIALIST` | `benefits` | `benefit.read` | 不可达 |
| `RECRUITER` | `notices` | `engagement.notice.read` | 不可达 |
| `TRAINING_ADMIN` | `dashboard` | `reporting.dashboard.read` | 不可达 |
| `TRAINING_ADMIN` | `notices` | `engagement.notice.read` | 不可达 |

> 另有一个反向现象：`HR_ADMIN` 的 `role_pages` 只有 28 行，但其 `role_ui_permissions`
> 包含 `payroll.run:read` 与 `payroll.run.detail:read`，按 UI-owned page 规则额外带入
> `payroll`、`payroll-run-detail` 两个页面，所以实时投影是 30 个可达页面。
> `AUDITOR` 的 `system-pages`、`workflow` 同理由 UI 操作带入，因此实时投影是 8 个可达页面。

### 4.4 页面、菜单、动作相互独立的证据

- `AUDITOR` 拥有 `iam.permission.read` 能力，但没有 `system-permissions` 页面授权；
  该能力仍可能授权对应 API，而页面入口不可见。
- `HR_ADMIN` 拥有 `iam.user.assign-roles`、`iam.user.disable`、`iam.user.reset-password`、
  `iam.scope.manage`、`iam.field.manage`、`system.settings.manage` 等 critical 能力，
  但页面授权只有 `system-settings`，没有 `system-users`/`system-roles` 页面；
  隐藏菜单不会撤销其 API 能力。
- `SYSTEM_ADMIN` 只有 8 个页面授权，却有 43 个显式能力；页面/动作授权不能按数量互相推导。
- 17 个目录节点全部 `menu_visible=1`，但目录从不作为授权对象；页面可达性由页面授权与
  required-read 能力，或由精确 UI 操作带入的 page entry 共同决定。`menu_visible=0` 的
  11 个节点是 4 个 base 页面和 7 个 detail 页面，隐藏详情页仍可通过有效深层链接访问
  （如果页面授权与能力满足）。

---

## 5. 权限生命周期风险

### R-01（Critical）`EMPLOYEE` 角色实体缺失，`demo.employee` 是不稳定/不可用账号

- 数据库 `roles` 没有 `EMPLOYEE`，但 `user_roles.user_id=4` 有
  `role_code=EMPLOYEE`、`state=ACTIVE`，形成悬挂绑定。
- 代码路径 `SeedRolePresetsCommand` 明确跳过 `EMPLOYEE`，而 `SeedDemoCommand` 仍分配它；
  这是播种逻辑不一致。
- 结果：`demo.employee` 有效角色 0、页面 0、能力 0；`AUDITOR` 也未自动创建账号。
- 影响：账号可登录但无法进入业务页面；不能用作正向权限夹具，也会污染用户角色统计和季度
  access review。建议通过显式 IAM 流程创建 `EMPLOYEE` 角色或修正播种流程，并处理悬挂绑定，
  但本次不改数据。

### R-02（Critical）唯一 `SUPER_ADMIN` 设有到期日，到期后没有恢复管理员

- 只有 `demo.admin` 持有当前有效 `SUPER_ADMIN`；其 `user_roles.valid_to` 为
  `2027-01-06 00:00:00`（UTC），窗口约 30 天。
- `SYSTEM_ADMIN` 是普通编辑角色，不含 wildcard；不能假设它自动接管恢复权。
- 到期前必须通过受审计的 `iam:bind-role`/正式 IAM 流程续期或补充第二个受保护角色持有人；
  到期后 `iam:verify-superadmin` 的恢复基线会失败。

### R-03（High）`source_binding_key` 溯源几乎全部缺失，并叠加陈旧/重复通配

- `authority_bindings` 247 行中 **246 行** `source_binding_key` 为 NULL 或空串；只有 1 行
  设为非空。
- 表定义是 `NOT NULL DEFAULT ''`，不是“非空字符串”约束，因此没有结构性阻止空值。
- `SeedDemoCommand` 写入授权绑定时不设置该字段；ADR-0042 要求每条角色派生/直接绑定都有
  稳定确定性 source key，且不得用 capability + anchor type 猜归属。
- 影响：未来角色撤销、重建、审计对账、动态 resolver 的 source 关联都可能无法确定来源；
  这属于治理/审计风险，当前 runtime 对空 key 仍按匿名绑定处理，因此不能说是即时拒绝缺陷。
- 同时存在陈旧/重复通配：
  - `demo.admin` 还有 1 条 `auth_version=1` 的 `SUPER_ADMIN` `user_roles` 行和 1 条同版本
    wildcard `authority_binding`；用户当前是 auth_version=2，所以运行时过滤，但这两行仍是
    `ACTIVE`/未撤销，容易让盘点、access review 或后续迁移误判；
  - `demo.admin` 的 auth_version=2 下有一条 `CLI_SUPER_ADMIN` 和一条 `ROLE` 来源的 wildcard，
    通配能力效果相同但来源不同；应按唯一恢复基线做去重/历史化，而不是长期并列。

### R-04（High）页面预置、UI 操作与能力预置漂移

- `role_pages` 共 181 行；12 行缺少 required-read 能力。其中 2 行可通过对应 UI 操作带入
  页面入口，但后端读能力仍缺失；其余 10 行页面实际不可达。
- 实时 `PermissionProjection` 按角色去重后的可达页面为 173 对：181 条 role_page 中 171 条
  有效，另有 `HR_ADMIN` 的 2 个 UI-owned 页面（`payroll`、`payroll-run-detail`）不在其
  `role_pages` 中。
- 导致部分角色页面计数虚高：`AUDITOR` 10 个 role_page 只有 8 个投影可达
  （`system-pages`/`workflow` 靠 UI 入口而非读能力）；`TRAINING_ADMIN` 7→5、
  `HR_SPECIALIST` 19→18、`LINE_MANAGER` 17→16、`PAYROLL_SPECIALIST` 8→7。
- 根因是 `RolePageAssignmentCatalog`、`RoleTemplateCatalog` 与 UI 操作预置由不同集合维护，
  没有“页面 required-read 必须被角色具备”和“UI 操作不得成为唯一读入口”的一致性断言。
- 需要补充种子/发布门禁：页面授权必须与 required capability 对齐，UI-owned page 入口应显式
  标记；否则 fail closed 并报告影响角色，而不是静默生成入口或暗授权。

### R-05（High）`HR_ADMIN` 的隐藏 IAM 权限面过宽

`HR_ADMIN` 的 137 个能力含 13 个 IAM 能力，包括：

- `iam.user.create`、`iam.user.update`、`iam.user.disable`、`iam.user.reset-password`、
  `iam.user.assign-roles`、`iam.user.revoke-session`；
- `iam.scope.manage`、`iam.field.manage`、`iam.menu.manage`、`iam.permission.read`；
- `system.settings.manage`（critical）。

但其页面预置不含 `system-users`、`system-roles`、`system-pages` 或 `system-permissions`。
页面隐藏只会影响导航和 UI，不会撤销 API capability；因此必须用 API 负向/正向测试确认
该角色是否真的应具备这些能力。若不需要，应拆分角色或收回能力；若需要，应补齐页面并重新
评审 least privilege。不能把“看不到菜单”当作安全边界。

### R-06（High）所谓 ORG_UNIT 范围指向公司根节点，既不能证明部门隔离也不能覆盖全公司

- `HR_SPECIALIST`、`RECRUITER`、`ATTENDANCE_SPECIALIST`、`REPORT_VIEWER` 的
  `ORG_UNIT` 固定 anchor 都是 `org_units.id=1`，而 id=1 的类型是 `COMPANY`
  （`FACTORYHR-HQ`）。
- `ORG_UNIT` 在 `CapabilityAuthorizer` 中是精确匹配 `row.orgUnitId === grant.anchorId`，
  不是子树匹配；`ORG_SUBTREE` 才展开后代。因此 id=1 的这几个角色既不覆盖
  `ORG-ENG/ORG-SALES` 等下级部门，也不是“全公司”范围。当前数据库中直接属于
  `org_unit_id=1` 的 assignment 只有 1 条，所以这些角色的组织范围实际非常窄。
- 当前没有任何账号持有指向 id=2（研发部）或 id=4（销售部）的测试角色；因此无法从现有
  账号完成真正的横向部门隔离测试。
- 建议创建两个仅用于测试的 scoped role，并分别绑定 `ORG_UNIT#2`、`ORG_UNIT#4`
  （若需要覆盖下级部门，应使用 `ORG_SUBTREE` 并明确 anchor 语义）。

### R-07（Medium）动态对象范围没有业务对象，无法完成真实行级验证

- 快照时 `payroll_runs=0`、`payroll_run_members=0`、`cases=0`、`case_members=0`。
- 动态 `PAYROLL_RUN↻`/`CASE↻` 可以产生 null-anchor 的能力声明，使功能入口出现；但
  `allows()`/`constrain()` 永远不能匹配具体对象，因此不能用当前账号证明“看得到自己的批次，
  看不到别人的批次”。
- 需要构造至少两个 payroll run/两个 CASE 及 capability-specific membership，再验证：
  preparer 不等于 approver、未分配 run 的 403/404、跨 case 的 403/404、撤销 membership 后
  下一次请求立即拒绝。

### R-08（Medium）雇佣关系绑定异常，SELF/MANAGED 测试容易串号

- `demo.admin`、`demo.hr`、`demo.manager` 共享 `employment_id=1`；这让三个管理账号拥有
  同一雇佣身份。
- payroll 三个账号没有 employment link。
- `demo.manager` 通过 employment 1 管理两名直属下属，MANAGED 测试可行，但无法用
  “admin/hr 是否能看到同一个 self”作为干净的身份隔离断言。
- 需要在测试准备阶段修正/重建合成人员的账号-雇佣关系，保持一个账号对应一个预期 employment；
  不得删除已有历史身份和审计。

### R-09（Medium）日期影子列全部为空，仍依赖旧 TIMESTAMP 窗口

- `user_roles` 9/9 的 `valid_from_date`、`valid_to_date` 为 NULL；
- `authority_bindings` 247/247 的 `valid_from_date`、`valid_to_date` 为 NULL。
- 当前运行时 `PermissionProjection` 和 `UserRole` 校验仍使用 `valid_from`/`valid_to`，
  因此当前没有即时失效；但任何切换到新 date 字段的迁移、导出、对账或数据修复都必须同时
  处理这 256 行，避免“日期影子列为空 → 绑定突然失效”。

### R-10（Medium）测试账号覆盖不足

当前没有账号持有：`AUDITOR`、`REPORT_VIEWER`、`HR_SPECIALIST`、`RECRUITER`、
`ATTENDANCE_SPECIALIST`、`TRAINING_ADMIN`、`BENEFITS_ADMIN`、`ONBOARDING_CLERK`；
也没有无角色账号和可控多角色账号。测试矩阵因此无法覆盖：

- 只读审计的正向/负向；
- 真正的组织单元/部门隔离；
- 角色并集；
- 无权用户；
- 独立审批人/发布人身份。

建议按第 3 节新建测试账号；新账号口令状态均为“需创建”。

### R-11（High，环境风险）当前本地环境不适合当作生产安全基线

- `factoryhr-php-app-1` 的运行时 `APP_ENV=local`，`IAM_MFA_ENABLED=false`；
- 7 个活跃账号、0 个 MFA factor；
- `demo.admin` 为 privileged，快照时有 5 条未过期 session；
- 所有演示账号共用种子口令来源（值未记录）；
- `SYSTEM_ADMIN` 可显式管理大量 IAM 能力，但没有 wildcard；`SUPER_ADMIN` 才是唯一通配角色。

在演示/测试环境可以接受密码登录，但不能把该快照直接当作生产部署证据。生产必须使用受控
管理员口令、关闭不必要的测试账号、保留 MFA/会话策略并轮换演示凭据。

### R-12（Medium）文档与代码模板数量漂移

- `docs/02-permissions.md` 写“十四（14）个角色模板”，并把 `EMPLOYEE` 列入其中；
- 代码 `RoleTemplateCatalog::templates()` 实际返回 **15** 个模板，多出
  `ONBOARDING_CLERK`；
- 数据库当前只有 14 个 `roles` 行，`EMPLOYEE` 未落库。
- 结果：任何按文档人工核对“角色数/模板数”的测试都会得到不同答案。应在文档中区分
  “代码模板 15 / 数据库持久化角色 14 / 当前有效成员角色 14”，并修正 `EMPLOYEE`
  的自动创建策略。

---

## 6. 证据与复核口径

### 6.1 源码和文档

- `docs/02-permissions.md`：能力/页面/动作/范围独立、14 角色模板、命令和负向测试矩阵。
- `docs/adr/0042-v27-iam-resource-catalog-and-role-governance.md`：代码白名单、数据库发布元数据、
  单一投影、`source_binding_key` 要求。
- `docs/adr/0047-v27-frontend-business-permission-boundary.md`：页面、菜单、UI 操作、后端动作
  四层独立。
- `docs/adr/0048-v27-ui-resource-administration.md`：页面节点、精确操作、发布/退役生命周期。
- `docs/adr/0049-role-scope-ownership.md`：角色拥有 scope、`FIXED`/`DYNAMIC`、移除
  assignment-level BINDING。
- `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php`：204 个代码能力（读取编译产物
  得到 204，风险分布 35 critical / 95 high / 53 medium / 21 low）。
- `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`：15 个代码角色模板；
  `EMPLOYEE` 在第 470 行。
- `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`：页面预置矩阵；
  `EMPLOYEE` 页面在 371 行。
- `backend/app/Modules/IAM/Authorization/PermissionProjection.php`：页面 required-read 判定、
  role validity/auth_version 过滤。
- `backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php`：第 74 行跳过
  `EMPLOYEE`。
- `backend/app/Modules/IAM/Console/Commands/SeedDemoCommand.php`：演示用户与角色列表；
  写入 `authority_bindings` 时未设置 `source_binding_key`。
- `deploy/compose/docker-compose.yml`：MySQL 8.4、Redis session、`IAM_MFA_ENABLED` 默认 false；
  `.env` 只核对键存在性，未记录任何敏感值。

### 6.2 编译目录与数据库核对

| 项目 | 编译目录 | 当前数据库 | 结论 |
|---|---:|---:|---|
| 能力 | 204 | 204 ACTIVE | 一致 |
| 页面 | 38（`registeredResources.pages`） | 55（38 页面 + 17 目录） | 口径差异已解释 |
| 页面动作 | 207 | 207 | 一致 |
| 业务 UI 操作 | 124 | 124 | 一致 |
| 目录内部 UI 操作 | 17（`nav.directory.entry.*`） | 17 | 一致 |
| 角色模板 | 15 | 14 | `EMPLOYEE` 未落库 |
| Catalog revision | digest `aaa1d6cd…` | v1 PUBLISHED，digest 相同 | 一致 |

数据库汇总：`authority_bindings=247`、`role_capabilities=430`、`role_pages=181`、
`role_ui_permissions=198`、`user_roles=9`、`iam_page_actions=207`、`iam_ui_permissions=141`。
所有目录/页面/能力/动作当前均为 `ACTIVE`；`role_pages` 无孤儿页面，`role_ui_permissions`
无未知定义，`iam_page_actions` 无未知能力；`role_capabilities` 唯一“未知”代码是预期的
`SUPER_ADMIN` 通配行 `*`。

以同一个只读 `PermissionProjection::forUser()` 分支对 7 个用户做投影复核，结果：

| 用户 | 有效角色 | 可达页面 | 菜单 | 有效能力 | UI 操作 |
|---|---|---:|---:|---:|---:|
| `demo.admin` | SUPER_ADMIN, SYSTEM_ADMIN | 38 | 17 | 204 | 124 |
| `demo.hr` | HR_ADMIN | 30 | 17 | 137 | 20 |
| `demo.manager` | LINE_MANAGER | 16 | 10 | 34 | 8 |
| `demo.employee` | — | 0 | 0 | 0 | 0 |
| `demo.payroll` | PAYROLL_SPECIALIST | 7 | 4 | 20 | 3 |
| `demo.payroll.approver` | PAYROLL_APPROVER | 7 | 4 | 14 | 6 |
| `demo.payroll.publisher` | PAYROLL_APPROVER | 7 | 4 | 14 | 6 |

该复核只读取数据库与代码，不建立 session、不写业务表；结果与 `demo.admin` 的现有
`/me/permissions` 证据一致（38 个可达页面、204 个 action codes、17 个菜单、catalog v1）。

### 6.3 只读查询范围

通过 `docker exec factoryhr-mysql-1` 读取了：`users`、`roles`、`user_roles`、
`authority_bindings`、`role_capabilities`、`role_pages`、`role_ui_permissions`、
`iam_pages`、`iam_page_actions`、`iam_ui_permissions`、`capabilities`、`org_units`、
`employment_user_links`、`employments`、`assignments`、`payroll_runs`、`payroll_run_members`、
`cases`、`case_members`、`sessions`（仅计数）、`mfa_factors`（仅计数）和
`iam_catalog_revisions`。未读取 `password_hash`、session token/hash、CSRF token/hash、
MFA secret 或 recovery code。所有查询均为只读；没有修改任何业务数据或代码。
