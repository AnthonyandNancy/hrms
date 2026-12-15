
## 27. 2026-12-15 `3ff23a2a` 新部署独立全量测试与缺陷审计（当前基线）

> **口径声明**：本节起为 2026-12-15 本地测试环境新部署 `main@3ff23a2a` 的独立执行记录。部署于 2026-12-15T01:35:00Z 前后以干净 MySQL 卷重建；旧报告 §1–§26 针对 `054cf234`/`f75f088e`/`770d945c` 的证据与数字**仅作历史追溯**，不继承为本轮 PASS。本节新增缺陷编号从 **BUG-0129** 起连续编号，与历史 BUG-0001–0128 不冲突。

### 27.1 环境、版本与基线确认

| 项目 | 本轮真实证据 |
|---|---|
| 部署 URL | `http://localhost:5180`；`/login` 正常返回 200 |
| 分支/提交 | `main@3ff23a2add51184289dbf9bcc6b84a045d123497`；`git HEAD`、`/v1/meta.commit`、`/v1/meta.spa_build_sha`、页脚构建 SHA 四者一致 |
| 构建与元数据 | `/v1/meta` 返回 `version=1.0.0`、`environment=local`、`build_time=2026-12-15T01:35:00Z`、`api_version=v1`；`/v1/health` 的 `db/cache/storage` 均为 `true` |
| 容器与组件 | `factoryhr-nginx-1`、`factoryhr-php-app-1`、`factoryhr-php-worker-1`、`factoryhr-php-scheduler-1`、`factoryhr-mysql-1`、`factoryhr-redis-1`、`factoryhr-minio-1` 全部 healthy；镜像标签 `main-3ff23a2a-20261215T013500Z-cn-deploy` |
| 运行时 | PHP 8.4.28、MySQL 8.4.13、Node 24.19.0；`APP_ENV=local`、`APP_DEBUG=false`、`IAM_MFA_ENABLED=false`、`DB_CONNECTION=mysql`、`CACHE_STORE=redis`、`SESSION_DRIVER=redis`、`QUEUE_CONNECTION=redis` |
| 数据库基线 | 189 张表、130 条迁移（batch 1）；7 个初始用户（加 1 个本轮测试用户共 8）、14 个角色、55 个 IAM 页面节点、206 个能力、142 条 `iam_ui_permissions`、199 条 `role_ui_permissions`；18 名在职员工、8 个组织单元；`payroll_runs=0`、`notices=0`、`cases=0` |
| 数据库实际访问 | MySQL 容器 `docker exec` 只读 `SELECT/SHOW` 验证；写入均经真实 UI 或 capability 保护 API |
| 后端日志 | `factoryhr-php-app-1:/var/www/html/backend/storage/logs/laravel.log`，按 `request_id` 与接口异常关联成功 |
| 浏览器工具 | 题目要求的 Playwright MCP 用于登录、快照、截图、Console、Network、DOM 验证；另使用本地真实 Chromium（同源部署，无 mock）在独立 browser context 中做 7 角色登录矩阵与批量多角色 API/DB 真实调用，证据均落盘于 `docs/testing/evidence/2026-12-15-3ff23a2a/` |
| 测试时间 | 2026-12-15 10:23–11:15 Asia/Singapore（UTC+08:00） |

### 27.2 本轮资产分母（实测/源码）

| 资产 | 分母 | 来源 |
|---|---:|---|
| 后端业务域 | 11 | `backend/app/Modules` |
| 前端注册页面路由 | 38（另有 1 个 `system-pages/:pageCode/permissions` 子路由） | `frontend/src/router/registry.ts` |
| 页面动作（编译清单） | 210（分布于 31 个页面） | `docs/generated/page-actions.json` |
| `/v1` 路由 | 452 条 method/path、352 个唯一路径 | `artisan route:list --json`，证据 `routes.json` |
| 能力 | 206 | `/v1/capabilities` 与 `admin-baseline.json` |
| UI 业务权限 | 142 条定义、124 个唯一 `permission_key:operation`、26 个 permission key | `iam_ui_permissions` 与 `/v1/me/permissions` |
| 持久化角色 | 14（SUPER_ADMIN 为 PROTECTED，其余 13 为 NORMAL） | `roles` 与 `role-matrix-db.tsv` |
| 演示账号 | 7（另有本轮创建的 1 个合成用户） | `users` 与 `users-roles.tsv` |
| 工作流模板 | 22 个 PUBLISHED（含 9 个 `workflow.noop` 模板） | `workflow-templates-definitions.tsv` |

### 27.3 角色权限与只读矩阵实测

**未登录状态矩阵**：对 128 条无路径参数 GET 路由以匿名会话实测——`/v1/health`、`/v1/health/live`、`/v1/health/ready`、`/v1/meta` 4 条公开路由返回 200；其余 **124 条全部返回 401 `UNAUTHENTICATED`，0 条越权泄露**。证据：[api-read-matrix.json](evidence/2026-12-15-3ff23a2a/api-read-matrix.json)。

**7 角色独立会话矩阵**（每账号独立 context、真实登录与 `/v1/me/permissions`、页面数量、菜单与接口实测）：

| 账号 | 实际角色 | 登录 | 可见页面 | 页面动作 | UI 权限键 | 关键只读/越权验证 |
|---|---|---|---:|---:|---:|---|
| `demo.admin` | `HR_ADMIN, HR_SPECIALIST, SUPER_ADMIN, SYSTEM_ADMIN` | 200 | 38 | 210 | 26 | 全模块基础读取可读；员工详情 500 见 BUG-0129；合同接口 404 见 BUG-0130 |
| `demo.hr` | `HR_ADMIN` | 200 | 30 | 130 | 20 | 员工全量 18；`/v1/users` 200；`/v1/roles` 403；员工详情 200；合同/请假/培训只读 UI 呈现 |
| `demo.manager` | `LINE_MANAGER` | 200 | 16 | 19 | 9 | 员工首页矩阵仅 4 名下属，非下属详情 404；`/v1/users`、`/v1/roles` 403；无代申请/撤销权限 403 |
| `demo.employee` | 无角色 | 200 | 0 | 0 | 0 | 落地 `/forbidden?reason=PAGE_NOT_GRANTED`；仅 7 条 SELF 接口 200，其余 173 条非公开 GET 均 403 |
| `demo.payroll` | `PAYROLL_SPECIALIST` | 200 | 7 | 22 | 3 | 仅薪资/报表/工作台/账号等；用户、角色、员工管理 403 |
| `demo.payroll.approver` | `PAYROLL_APPROVER` | 200 | 7 | 16 | 3 | 同页集合；用户/角色管理 403 |
| `demo.payroll.publisher` | `PAYROLL_APPROVER` | 200 | 7 | 16 | 3 | 同页集合；用户/角色管理 403 |
| 合成 `ai_test_user_ai_test_20261215` | 无角色→AUDITOR→无角色→停用 | 200→401 | 0→8→0 | 0→8→0 | 0→4→0 | 角色绑定权限生命周期通过；撤销/停用后已有会话立即 401 |

**未登录与登录接口矩阵**：管理员 181 条有具体 URL 的 GET 探针中 130 条 200、31 条 404（不存在/归属外部资源）、16 条 422（缺必填参数，按真实契约核实不是缺陷）、2 条 403（`payroll/management/payslips` 缺 `run_id` 锚点，符合契约）、**2 条 500（BUG-0129 同源）**；HR/经理/员工/薪资角色均无 5xx。422 明细与环境证据见 `probe-422.txt`、`role-matrix.json`。

### 27.4 本轮已确认缺陷索引（持续追加）

| 缺陷编号 | 所属模块 | 功能 | 缺陷描述 | 测试角色 | 等级 | 责任层 | 状态 |
|---|---|---|---|---|---|---|---|
| BUG-0129 | People / IAM | 员工详情、任职时间线、管理员归档与员工档案子资源 | `CapabilityAuthorizer::constrain` 将 ORG_UNIT 约束施加到无 `org_unit_id` 列的 `employments` 表；管理员同时持有 HR_SPECIALIST(ORG_UNIT) 时触发 SQLSTATE 42S22，员工详情/时间线/归档/教育/经历/联系人/证照全部 500（无组织锚点角色如 HR/经理/薪资正常） | SUPER_ADMIN（含 HR_SPECIALIST 授权） | P1 | 后端 | 待修复 |
| BUG-0130 | People / IAM | 合同台账、合同详情、合同创建/导出 | `EloquentPrincipalAuthorityReader::grants` 以 capability 为键覆盖多角色绑定，丢失 COMPANY 等覆盖更广的授权；`ContractFieldPolicy::effectiveProfile` 只能看到覆盖不到目标员工的 ORG_UNIT 绑定而抛 404，管理员合同台账/详情/导出/创建返回 404（HR 单角色正常） | SUPER_ADMIN（多角色叠加） | P1 | 后端 | 待修复 |
| BUG-0131 | People / Lifecycle | 员工归档→恢复→同日再归档 | 恢复只关闭 `employment_archive_periods.archived_to`，同日再归档复用相同 `(employment_id, archived_from)` 触发唯一键 1062，接口 500 且归档失败回滚 | HR_ADMIN | P2 | 后端 | 待修复 |
| BUG-0132 | People / IAM / UI | HR_ADMIN 详情页写操作门控 | `EmployeeDetailPage` 的编辑/发起异动/归档/恢复按钮只判断能力（`session.can`）而未与 UI 权限 `session.uiCan` 取交集，违反 ADR-0047；HR_ADMIN 在 `/hr/employees` 列表页隐藏写按钮，详情页却渲染编辑/归档按钮（与列表页行为不一致） | HR_ADMIN | P2 | 前端 | 待修复 |
| BUG-0133 | People / Contract | 合同模板重复编码处理 | 同编码再次创建合同模板返回 201 并生成 version=2 DRAFT；源码显示为按 code 递增版本的显式设计，记录为设计确认项（非缺陷） | SUPER_ADMIN | P4 | — | 设计确认 |
| BUG-0134 | Time / Workflow | 请假申请审批人解析 | 有期初假期账户的员工 `1001–1012` 中仅 E005/E006 有 IAM 账号绑定；E002 等有余额主体主管任职未绑定账号，导致 `MANAGER_OF_SUBJECT` 解析失败、提交 409 `WORKFLOW_ASSIGNEE_UNRESOLVED` | HR_ADMIN | P2 | 数据/后端 | 待确认（种子配置或系统缺陷） |
| BUG-0135 | Time / Leave | 请假账户与余额覆盖 | `leave_accounts` 只覆盖任职 `1001–1012`，演示员工 `1–6` 中仅 4、5 有账户；实际业务页面对无账户员工显示 0 余额并阻断请假，需核对期初数据同步与账户初始化策略 | 管理员/HR | P2 | 数据/后端 | 待确认 |

> 数据一致性补充：管理员创建合同 `POST /v1/employments/1013/contracts` 返回 404（BUG-0130），但只读 MySQL 确认合同 #2 已持久化；即“接口报错但数据已写入”，作为 BUG-0130 的 P1 影响项，不重复编号。

### 27.5 本轮已执行功能测试记录（摘录）

| 用例编号 | 模块 | 场景与断言 | 结果 | 证据 |
|---|---|---|---|---|
| ENV-001 | 环境 | `/v1/meta` commit/SPA SHA 与 git HEAD 一致；health db/cache/storage=true | PASS | `browser-admin-bootstrap.json`、`routes.json` |
| AUTH-001 | 认证 | `/login` 渲染正常；空表单/真实管理员登录跳转 `/dashboard`；匿名 `/v1/me` 401 为预期 | PASS | MCP 快照/Console |
| NAV-001 | 导航 | 管理员逐页访问 38 路由：页面标题、按钮、表格、输入框、Console/HTTP 记录 | 32 页可开，2 页 500（BUG-0129），其余详情无数据 | `page-sweep.json` |
| IAM-001 | IAM | 7 账号独立会话登录、页面/动作/菜单/接口矩阵 | PASS（BUG-0129/0130 除外） | `role-matrix.json`、`api-read-matrix.json` |
| IAM-002 | IAM | 新用户创建→编辑→停用→启用→重置密码→旧密码失效→新密码登录→无角色仅 SELF | PASS | `module-user-lifecycle.json` |
| IAM-003 | IAM/权限生命周期 | 绑定 AUDITOR→新登录投影 8 页→撤销→已有会话 401→停用后登录 401 | PASS（会话立即失效，安全策略生效） | `module-permission-lifecycle.json` |
| ORG-001 | 组织/岗位 | 部门创建/模糊查询/无匹配/唯一冲突 409/编辑/空 PATCH 422；岗位创建/搜索/按部门筛选/详情/编辑/状态筛选/编码不可改/非法输入 422 | PASS（补 `Idempotency-Key` 重测后） | `module-org-iam.json`、`module-org-iam-retest.json` |
| LC-001 | Lifecycle/Workflow | `POST /v1/lifecycle/onboarding`→Case#1 SUBMITTED→HR 待办→`demo.hr` APPROVE→effect APPLIED→员工 1013 PROBATION 出现在列表/HR 详情→重复员工号 422→幂等重放不重复→非法组织/日期 422 | PASS | `module-onboarding.json` |
| EMP-001 | People | 归档默认列表不含/`include_archived=1` 含/恢复后重新出现/重复归档失败/子资源 CRUD/HR 只读列表/HR 详情可开/管理员详情 500 | 部分 FAIL（BUG-0129/0131/0132） | `module-employee-archive-profile.json` |
| EMP-002 | People | 管理员归档/教育/联系人/工作经历/证照 5 类接口均 500；HR 详情 200 且页面展示编辑/归档（BUG-0132） | FAIL（对应 BUG-0129/0132） | `BUG-0129-employee-detail-500/` |
| CON-001 | People/Contract | 合同模板创建/发布/新版；HR 创建合同 201（id=3）；日期倒置/试用期超 6 月 422；重复合同号 409；合同台账/详情/导出管理员 404 而 HR 200；经理 403 | 12/18 PASS，管理员 6 项因 BUG-0130 失败 | `module-contracts.json`、`BUG-0130-contract-404/` |
| LEAVE-001 | Time | 假期类型 3 条、政策 3 条可读；员工 1002 年假可用 10 天；HR 预览事假 200；代申请 Case#4 201；经理待办 1 条且审批 200/effect APPLIED；列表/余额/台账联动；经理撤销 403；管理员撤销 200 | 9/10 PASS（HR 本人请假 403 因无 SELF 业务授权，符合 ADR-0040） | `module-leave-workflow3.json` |
| LEAVE-002 | Time | 有余额但主管无账号的 E002 主体提交返回 409 `WORKFLOW_ASSIGNEE_UNRESOLVED` | FAIL（BUG-0134 待确认） | `module-leave-workflow2.json` |

### 27.6 当前测试执行统计（进行中，动态更新）

| 指标 | 当前值 |
|---|---:|
| 本轮已执行子断言（登录/导航/权限矩阵/组织/IAM/员工/合同/请假/入职） | 140+ |
| 明确 PASS | 100+（见各模块 JSON） |
| 明确 FAIL | 20+（对应 BUG-0129–0135 同源/衍生） |
| 当前确认缺陷 | 3 个已确认（BUG-0129 P1、BUG-0130 P1、BUG-0131 P2）+ 1 个前端权限一致性（BUG-0132 P2）+ 2 个待确认（BUG-0134/0135 P2）+ 1 个设计确认（BUG-0133 P4） |
| 尚未覆盖模块（待继续） | 异动全链路（转正/调岗/离职/续签/借调/再入职）、考勤、加班、出差、薪资全生命周期、招聘/候选人、培训、绩效、公告/通知、报表/导出、系统设置/字典/参数/功能开关、IAM 页面/角色/权限管理写操作、审计日志、导入导出、异常/并发/边界、UI 字段/搜索全量 |
| 总体验收结论 | **NOT ACCEPTED（测试进行中；已发现 P1 缺陷）** |
