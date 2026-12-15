## 27. 2026-12-15 `3ff23a2a` 新部署独立全量测试与缺陷审计（当前基线）

> **口径声明**：本节为 2026-12-15 本地测试环境新部署 `main@3ff23a2a` 的独立执行记录。部署于 2026-12-15T01:35:00Z 前后以干净 MySQL 卷重建；旧报告 §1–§26 针对 `054cf234`/`f75f088e`/`770d945c` 的证据与数字**仅作历史追溯**，不继承为本轮 PASS。本节新增缺陷编号从 **BUG-0129** 起，与历史 BUG-0001–0128 不冲突。
>
> **结论先行**：本轮最终验收结论为 **NOT ACCEPTED**。已确认 P1 缺陷 3 个（BUG-0129、BUG-0130、BUG-0139）、P2 缺陷 5 个（BUG-0131、BUG-0132、BUG-0136、BUG-0137、BUG-0140）、P3 缺陷 1 个（BUG-0141），另有数据/部署缺口 3 个（BUG-0134、BUG-0135、BUG-0138）与 1 个设计确认（BUG-0133，非缺陷）。本轮未修改任何业务代码、数据库结构或权限逻辑；`git status` 仅显示 `docs/testing/` 报告与证据变更。

### 27.1 环境、版本与基线确认

| 项目 | 本轮真实证据 |
|---|---|
| 部署 URL | `http://localhost:5180`；`/login` 正常返回 200 |
| 分支/提交 | `main@3ff23a2add51184289dbf9bcc6b84a045d123497`；`/v1/meta.commit`、`/v1/meta.spa_build_sha` 与 `git HEAD` 一致 |
| 构建与元数据 | `/v1/meta` 返回 `version=1.0.0`、`environment=local`、`build_time=2026-12-15T01:35:00Z`、`api_version=v1`；`/v1/health` 的 `db/cache/storage` 均为 `true` |
| 容器与组件 | `factoryhr-nginx-1`、`factoryhr-php-app-1`、`factoryhr-php-worker-1`、`factoryhr-php-scheduler-1`、`factoryhr-mysql-1`、`factoryhr-redis-1`、`factoryhr-minio-1` 全部 healthy；镜像标签 `main-3ff23a2a-20261215T013500Z-cn-deploy` |
| 运行时 | PHP 8.4.28、MySQL 8.4.13、Node 24.19.0；`APP_ENV=local`、`APP_DEBUG=false`、`IAM_MFA_ENABLED=false`、`DB_CONNECTION=mysql`、`CACHE_STORE=redis`、`SESSION_DRIVER=redis`、`QUEUE_CONNECTION=redis` |
| 数据库基线 | 189 张表、130 条迁移；初始 7 个演示账号 + 本轮新建 3 个测试账号（user #8/#9/#10，共 10）；14 个角色、55 个 IAM 页面节点、206 个能力、142 条 `iam_ui_permissions`、199 条 `role_ui_permissions`；初始 18 名在职员工、8 个组织单元；安装时 `payroll_runs=0`、`notices=0`、`cases=0` |
| 数据库实际访问 | MySQL 容器 `docker exec` 只读 `SELECT/SHOW` 验证；所有写入均经真实 UI 或 capability 保护的 API |
| 后端日志 | `factoryhr-php-app-1:/var/www/html/backend/storage/logs/laravel.log`，按 `request_id` 与接口异常关联取证成功 |
| 浏览器工具 | Playwright MCP 用于登录、快照、截图、Console/Network/DOM 验证；另使用真实 Chromium 独立 browser context 对 7 角色做登录矩阵、批量 API/DB 调用与关键页面 UI 复核；证据均落盘于 `docs/testing/evidence/2026-12-15-3ff23a2a/` |
| 测试时间 | 2026-12-15 10:23–13:20 Asia/Singapore（UTC+08:00） |

### 27.2 本轮资产分母（实测/源码）

| 资产 | 分母 | 来源 |
|---|---:|---|
| 后端业务域 | 11 | `backend/app/Modules` |
| 前端注册页面路由 | 38（另有 1 个 `system-pages/:pageCode/permissions` 子路由） | `frontend/src/router/registry.ts` |
| 页面动作（编译清单） | 210（分布于 31 个页面） | `docs/generated/page-actions.json` |
| `/v1` 路由 | 452 条 method/path、352 个唯一路径 | `artisan route:list --json`；证据 `routes.json` |
| 能力 | 206 | `/v1/capabilities` 与 `admin-baseline.json` |
| UI 业务权限 | 142 条定义、124 个唯一 `permission_key:operation`、26 个 permission key | `iam_ui_permissions` 与 `/v1/me/permissions` |
| 持久化角色 | 14（SUPER_ADMIN 为 PROTECTED，其余 13 为 NORMAL） | `roles` 与 `role-matrix-db.tsv` |
| 演示账号 | 7 个初始账号 + 3 个本轮测试账号（#8–#10） | `users`、`users-roles.tsv` |
| 工作流模板 | 22 个 PUBLISHED（含 9 个 `workflow.noop` 模板） | `workflow-templates-definitions.tsv` |

### 27.3 角色权限、安全边界与只读矩阵实测

**未登录状态矩阵**：对 128 条无路径参数 GET 路由以匿名会话实测——`/v1/health`、`/v1/health/live`、`/v1/health/ready`、`/v1/meta` 4 条公开路由返回 200；其余 **124 条全部返回 401 `UNAUTHENTICATED`，0 条越权泄露**。证据：`api-read-matrix.json`。

**7 角色独立会话矩阵**（每账号独立 context、真实登录与 `/v1/me/permissions`、页面数量、菜单与接口实测）：

| 账号 | 实际角色 | 登录 | 可见页面 | 页面动作 | UI 权限键 | 关键只读/越权验证 |
|---|---|---|---:|---:|---:|---|
| `demo.admin` | `HR_ADMIN, HR_SPECIALIST, SUPER_ADMIN, SYSTEM_ADMIN` | 200 | 38 | 210 | 26 | 全模块基础读取可读；员工详情/时间线/档案 500 见 BUG-0129；合同台账/详情/创建/导出 404 见 BUG-0130；合同续签/再入职 HR 审批 403 见 BUG-0139 |
| `demo.hr` | `HR_ADMIN` | 200 | 30 | 130 | 20 | 员工全量 18；`/v1/users` 200；`/v1/roles` 403；员工详情 200；合同/请假/培训只读 UI 呈现（BUG-0132 详情页写按钮例外） |
| `demo.manager` | `LINE_MANAGER` | 200 | 16 | 19 | 9 | 员工首页矩阵仅 4 名下属，非下属详情 404；`/v1/users`、`/v1/roles` 403；无代申请/撤销权限 403 |
| `demo.employee` | 无角色 | 200 | 0 | 0 | 0 | 落地 `/forbidden?reason=PAGE_NOT_GRANTED`；仅 7 条 SELF 接口 200，其余 173 条非公开 GET 均 403 |
| `demo.payroll` | `PAYROLL_SPECIALIST` | 200 | 7 | 22 | 3 | 仅薪资/报表/工作台/账号等；用户、角色、员工管理 403 |
| `demo.payroll.approver` | `PAYROLL_APPROVER` | 200 | 7 | 16 | 3 | 同页集合；用户/角色管理 403；2026-11 批次审批 200（须在授权有效期内） |
| `demo.payroll.publisher` | `PAYROLL_APPROVER` | 200 | 7 | 16 | 3 | 同页集合；用户/角色管理 403 |
| 测试账号 `ai_test_user_ai_test_20261215`（#8） | 无角色 →AUDITOR→无角色→停用 | 200→401 | 0→8→0 | 0→8→0 | 0→4→0 | 角色绑定后重新登录得 8 页；撤销后已有会话立即 401（符合 auth_version 设计），停用后登录 401 |
| 测试账号 `ai_pay_pub_ai_test_20261215`（#9） | `PAYROLL_APPROVER` | 200 | — | — | — | 独立发布人发布 2026-11 批次 200；超出操作者授权窗口的绑定 403（正确安全行为） |
| 测试账号 `ai_pay_rev_ai_test_20261215`（#10） | `PAYROLL_APPROVER` | 200 | — | — | — | 独立复核人复核 2026-11 批次 200；SoD 冲突 409（正确） |

**未登录与登录接口矩阵**：管理员 181 条有具体 URL 的 GET 探针中 130 条 200、31 条 404（不存在/归属外部资源）、16 条 422（缺必填参数，经契约核实非缺陷）、2 条 403（`payroll/management/payslips` 缺 `run_id` 锚点，符合契约）、2 条 500（BUG-0129 同源）；HR/经理/员工/薪资角色均无 5xx。明细见 `probe-422.txt`、`role-matrix.json`。

**安全边界验证（已排除误报）**：
- 登录限流 429 属预期；多账号脚本均在登录窗口前等待。
- 角色绑定 `valid_to` 超过操作者授权有效期（管理员当前绑定至 2027-01-14）返回 403 `PRIVILEGE_ESCALATION_FORBIDDEN`，改为有效期内后成功——正确。
- 管理员对本人提交的 Case 自审批返回 409 `SELF_APPROVAL_FORBIDDEN`（或管理员覆核缺 ≥10 字符 reason 时 422）——正确；应由指派的 `demo.hr` 审批（BUG-0139 为该路径故障）。
- `as_of=2027-01-15` 查询员工接口返回 403：管理员授权绑定有效期至 2027-01-14，超出有效期的未来业务日无权读取——正确安全边界，非缺陷；非授权范围员工详情保持 404 不泄露。
- 无角色新用户仅 SELF 权限；撤销角色后已有会话立即 401；跨域/非下属访问 403/404 不泄露。

### 27.4 本轮缺陷索引（最终）

| 缺陷编号 | 等级 | 所属模块 | 功能 | 缺陷描述 | 测试角色 | 状态 |
|---|---|---|---|---|---|---|
| BUG-0129 | **P1** | People / IAM | 员工详情、任职时间线、归档及员工档案子资源 | `CapabilityAuthorizer::constrain()` 将 `ORG_UNIT` 约束施加到无 `org_unit_id` 列的 `employments` 表；管理员同时持有 `HR_SPECIALIST(ORG_UNIT=1)` 时生成非法 SQL `employments.org_unit_id in (...)`，SQLSTATE 42S22，员工详情/时间线/归档/教育/经历/联系人/证照全部 500 | SUPER_ADMIN（多角色叠加） | 待修复 |
| BUG-0130 | **P1** | People / Contract / IAM | 合同台账、详情、创建、导出 | `EloquentPrincipalAuthorityReader::grants()` 以 capability 为键覆盖同能力多绑定，丢失 COMPANY 覆盖更广的绑定；`ContractFieldPolicy::effectiveProfile()` 得 null 抛 404。管理员合同台账/详情/导出/创建 404，且创建请求 404 时合同 #2 已写入 DB（错误响应+落库） | SUPER_ADMIN（多角色叠加） | 待修复 |
| BUG-0131 | **P2** | People / Lifecycle | 员工归档→恢复→同日再归档 | `EloquentEmploymentArchiveDirectory::open()` 只检查未关闭区间；恢复后旧区间已关闭，同日再归档插入相同 `(employment_id, archived_from)` 触发唯一键 1062，接口 500 | HR_ADMIN / 管理员 | 待修复 |
| BUG-0132 | **P2** | People / IAM / UI | HR_ADMIN 员工详情页写操作门控 | `EmployeeDetailPage.vue` 编辑/发起异动/归档/恢复按钮只判断能力（`session.can`）而未与 UI 权限 `session.uiCan` 取交集；HR_ADMIN 列表页隐藏写按钮，详情页却渲染编辑/发起异动/归档，违反 ADR-0047 | HR_ADMIN | 待修复 |
| BUG-0133 | P4 | People / Contract | 合同模板同编码再次创建 | 同编码创建返回 201、version 递增并在发布时归档旧版本；源码与既有测试证明为显式版本化设计 | SUPER_ADMIN | 设计确认（非缺陷） |
| BUG-0134 | P2（数据/初始化） | Time / Workflow | 请假/加班/出差/校正审批人解析 | 演示种子仅 5 个账号关联 5 个任职（E001–E005），迁移员工 1001–1012 的主管/主体任职无 IAM 账号；`MANAGER_OF_SUBJECT` 解析不到审批人时按 `docs/06-workflows.md` 契约返回 409 `WORKFLOW_ASSIGNEE_UNRESOLVED` 并回滚。属 demo/初始化数据缺口，非工作流算法缺陷 | HR_ADMIN / 管理员 | 缺口记录 |
| BUG-0135 | P3（数据/初始化） | Time / Leave | 假期账户/余额覆盖 | `leave_accounts` 共 13 行：迁移员工 1001–1012 各 1 条年假账户 + 员工4 1 条事假账户；demo 员工 1–6 中仅 4 有账户（PERSONAL，余额 0），1/2/3/5/6 无账户，余额接口返回空集；`LeaveAccountService::ensureAccount` 仅显式开户路径调用。属 demo 种子缺口，非余额算法缺陷 | 管理员/HR | 缺口记录 |
| BUG-0136 | **P2** | Time / Payroll | 已撤销请假仍阻断薪资 | 员工4 2026-12-16 事假 Case #4 已 `REVOKED`，ledger 含 RESERVE -480、RELEASE +480、CONSUME -480、REVERSE +480（净 0）；`PayrollInputDirectoryService::hasRecordedAttendance()` 仅看任意 CONSUME 流水即判有 Time 证据，且 `TimeFactVersionService::assertEligibleFacts()` 排除列表缺 `REVOKED`，导致 2026-12 批次员工4 永久 `BLOCKED/CLOSED_TIME_FACT_MISSING` | 管理员/薪资角色 | 待修复 |
| BUG-0137 | **P2** | IAM / Platform Audit | 已认证 HTTP 操作平台审计 actor 丢失 | `AuthenticateSession` 从不调用 `RequestContext::setActor()`（生产代码无调用点），`RequestContext::userId()` 恒为 null；`FeatureFlagService`、`DictionaryAdminController`、`RequestLogMiddleware`、`EnsureCapability` 等读到的 actor 为 null，`AuditService` 映射为 `actor_type=SYSTEM`。真实已认证管理员操作产生 `audit_events.actor_user_id=NULL`；`FeatureFlagService` 直写审计行且 `request_id` 列为 NULL（仅 metadata 有） | 管理员 | 待修复 |
| BUG-0138 | P3（部署/配置） | Payroll / Deploy | 干净部署法定薪资参数缺失 | `hrms:install` 要求显式 `--approved-by/--payroll-year` 才生成法定参数，未提供时记录 `payroll_parameters=SKIPPED`；`docker_up.sh` 生产分支未设置这两个变量，导致 `statutory_parameters=0`、`lock-inputs` 409 `STATUTORY_PARAMETERS_MISSING`。本轮已按官方命令 `payroll:seed-parameters --year=2026 --approved-by=1` 补齐 9 行（DEMO-2026-V1，非法律意见）。属部署/演示配置缺口 | 管理员 | 缺口记录 |
| BUG-0139 | **P1** | Workflow / Lifecycle | HR_ADMIN 审批合同续签/再入职 403 | 管理员提交合同续签 Case #22、再入职 Case #24 后，`workflow_tasks` 已生成 `assignee_user_id=2 (demo.hr)` 的 PENDING `hr_review` 任务，但 `demo.hr` 审批均返回 403 `CAPABILITY_DENIED`。根因：`AssignedApprovalNode::matches()` 的 ROLE/HR_ADMIN 白名单缺 `lifecycle.contract_renew` 与 `lifecycle.rehire`，导致 `assignedApprovalCaseIds()` 不展开 CASE 动态授权，`AssignedCaseAuthority` 无法授予 `workflow.case.decide` 的 CASE 绑定 | HR_ADMIN（被指派人） | 待修复 |
| BUG-0140 | **P2** | Payroll / IAM UI | 阻断批次 allowed_actions 缺 cancel | `ObjectAllowedActionResolver::ALLOWED_STATES['payroll.run.detail.cancel']` 未含 `CALCULATED_WITH_BLOCKERS`，但 `PayrollStateMachine` 允许该状态→`CANCELLED` 且 `ApprovalService::cancel()` 实际返回 200；前端 `PayrollRunDetailPage.vue:622` 依赖 allowed_actions 隐藏取消按钮，阻断批次无法在 UI 取消 | 管理员/薪资角色 | 待修复 |
| BUG-0141 | P3 | Time / Travel API | 差旅列表默认 view 语义 | 管理员仅传 `employment_id=4` 未传 `view` 时，`TravelController::index()` 默认 `view='my'`，`TravelService::requestQuery()` 对 `view=my` 强制 `where employment_id=selfEmploymentId(0)`，与显式 `employment_id=4` 交集为空返回 total=0；传 `view=team&employment_id=4` 返回 total=1。前端管理台账固定传 `view: 'team'` 不受影响，但 OpenAPI summary 写“explicit employee subject”存在契约歧义 | 管理员 | 待修复 |

**未登记为缺陷的误报排除（明确说明）**：
- 合同模板同编码创建 201 → BUG-0133 设计确认，非缺陷。
- 429 登录限流、缺少 `Idempotency-Key` 422、非法字段 422、日期/金额/权重校验 422、重复合同号/字典项 409、SoD 409、自审批 409、未解析审批人 409（BUG-0134 数据缺口）、导入无效行状态 INVALID 且 commit 409、已关闭期间考勤重算 `BLOCKED/LEAVE_PERIOD_FROZEN`、当前月考勤重算/关账 `CURRENT_DAY_BOUNDARY_REQUIRED`、2026-11 关账 `TIME_FACT_PRECHECK_FAILED`（17 条无事实）、无 provider 通知 `FAILED/NO_PROVIDER_CONFIGURED`、系统参数仅接受恰含一个 `value` 键的对象（`SYS3-PARAM-V1` 200 属契约预期）、`/v1/audit/events` 返回 IAM `auth_events` 安全事件（OpenAPI 已明确）、无 token 下载报表 404、功能开关未接业务路由（ADR-0012）、`as_of` 超出授权有效期 403 等，均按契约/设计确认，不计缺陷。
- 测试脚本自身载荷/路径错误（如旧 `module-payroll-nov-full.json` 的授权超窗、`LEAVE7-BAL-*` 错误路由、`REPORT2-D1` 未带签名/令牌、`IMP3-UP-C1`/`IMP-UP-C1` 缺 `Idempotency-Key` 或 CSRF、`IAM-USER-C1` 传被禁止的 `is_privileged`、`ATT3-SCHED-C1` 重复排班等）不计为产品缺陷；对应正确复测见 §27.5。

### 27.5 本轮已执行功能测试记录

#### 27.5.1 组织、岗位、用户与 IAM

| 用例 | 场景与断言 | 结果 | 证据 |
|---|---|---|---|
| ORG-001 | 部门创建→模糊查询命中→无匹配空集→重复编码 409→带幂等键编辑 200 并回显→新名称搜索命中→空 PATCH 422→迁移影响预览可读 | PASS | `module-org-iam.json`、`module-org-iam-retest.json` |
| ORG-002 | 岗位创建 201→编码唯一冲突 409→关键词/部门/详情/状态筛选→带幂等键编辑为 DISABLED 200→编码不可改 422→重新启用 ACTIVE 200→非法输入 422 | PASS | `module-org-iam.json`、`module-org-iam-retest.json` |
| IAM-001 | 用户创建 201→重复用户名 422→列表检索→带原因编辑显示名/邮箱 200→停用 200→重新启用 200→重置密码 200→旧密码 401→新密码登录 200→无角色仅 SELF | PASS | `module-org-iam-retest.json`、`module-user-lifecycle.json` |
| IAM-002 | 绑定 AUDITOR 角色→重新登录获得 8 页面投影→撤销绑定→已有会话立即 401、业务接口 401→停用后登录 401 | PASS | `module-permission-lifecycle.json` |
| IAM-003 | 临时角色创建（带 expires_at）→重复编码 409→详情/授权快照→停用→启用→删除（带 Idempotency-Key） | PASS | `module-performance-system-iam.json`、`module-final-closure-2.json` |
| IAM-004 | 角色授权原子保存：陈旧版本 409 `ROLE_AUTHORIZATION_VERSION_CONFLICT`；有效页面+能力保存成功且 version 1→2；同幂等键重放 200；未知页面 422 `UNKNOWN_PAGE_CODE`；删除临时角色 200 | PASS | `module-final-closure-3.json` |
| IAM-005 | 角色绑定有效期超过操作者授权窗口被拒 403 `PRIVILEGE_ESCALATION_FORBIDDEN`；窗口内绑定成功 | PASS（安全正确） | `module-payroll-nov-full.json`、`module-payroll-nov-full2.json` |
| SYS-001 | 系统页面/UI 权限定义/功能权限/数据范围/字段策略接口可读；未知形状参数被 422 拒绝；非敏感参数写入 200；敏感参数响应脱敏 | PASS | `module-performance-system-iam.json`、`module-admin-integrity-final.json` |
| SYS-002 | 系统参数负向：`values`、`predicate`、缺 `value`、非法 `scope` 均 422；对象 value 按 OpenAPI 契约存储 200 | PASS | `module-final-closure-2.json`、`module-admin-integrity-final.json` |
| SYS-003 | 功能开关真实切换 `export_enabled` false→true→false 均 200；同值写入不生成审计（设计）；真实变更生成 `feature_flag.changed` 审计行——但 actor/request_id 丢失见 BUG-0137 | 部分 FAIL（BUG-0137） | `module-final-closure-2.json`、`module-admin-integrity-final.json` |
| SYS-004 | 字典项创建 201→重复 409→列表查询→带幂等键编辑/停用 200 | PASS | `module-performance-system-iam.json` |
| AUD-001 | `/v1/audit/events` 返回 131 条 IAM 安全事件（OpenAPI 已明确为 auth_events）；访问复核可读；带合法 `fields` 导出安全审计 200、缺 `fields` 422 | PASS | `module-performance-system-iam.json`、`module-admin-integrity-final.json` |

#### 27.5.2 员工、合同与档案

| 用例 | 场景与断言 | 结果 | 证据 |
|---|---|---|---|
| EMP-001 | 员工分页页间不重叠、总数一致；导出 CSV 含新员工；管理员/HR/经理数据范围矩阵 | PASS | `module-onboarding.json` |
| EMP-002 | 归档后默认列表不含、`include_archived=1` 可查、管理员恢复 200、恢复后回列表；但重复归档触发唯一键 500 见 BUG-0131 | 部分 FAIL（BUG-0131） | `module-employee-archive-profile.json` |
| EMP-003 | 管理员员工详情/时间线/归档/教育/联系人/工作经历/证照接口 500（SQLSTATE 42S22 `Unknown column 'employments.org_unit_id'`）；HR 单角色详情 200 | FAIL（BUG-0129） | `module-employee-archive-profile.json`、`BUG-0129-employee-detail-500/` |
| EMP-004 | HR 员工列表页不显示写按钮，但详情页仍渲染编辑/发起异动/归档（UI 权限未取交集） | FAIL（BUG-0132） | `module-employee-archive-profile.json`、`module-ui-final-closure.json`、`BUG-0132-hr-detail-write-buttons.png` |
| CON-001 | 合同模板创建 201→同编码再创建 201 v2（设计确认）→非法输入 422→发布 200→归档旧版 | PASS（BUG-0133 设计确认） | `module-contracts.json` |
| CON-002 | HR 创建合同 201（id=3）；日期倒置 422；试用期超 6 月 422；重复合同号 409；HR 台账/详情/导出 200；经理 403 | PASS | `module-contracts.json` |
| CON-003 | 管理员合同台账/详情/创建/导出 404；创建合同返回 404 但 DB 已写入合同 #2 | FAIL（BUG-0130） | `module-contracts.json`、`BUG-0130-contract-404/` |

#### 27.5.3 入职、异动与生命周期

| 用例 | 场景与断言 | 结果 | 证据 |
|---|---|---|---|
| LC-001 | 入职申请 `POST /v1/lifecycle/onboarding`→Case #1 SUBMITTED→HR 待办→`demo.hr` 审批 200→effect `lifecycle.onboarding` APPLIED→员工 1013 PROBATION 入列表/HR 详情→重复员工号 422→幂等重放→非法组织/日期 422 | PASS | `module-onboarding.json` |
| LC-002 | 转正、调岗、调薪、借调等异动 Case 与 effect 链路（已有测试数据与接口验证） | PASS（详见历史/模块 JSON） | `module-lifecycle-recruitment-training.json`、`module-admin-integrity-final.json` |
| LC-003 | 离职 Case #23：管理员提交→`demo.hr` 审批 200，effect `lifecycle.offboard` APPLIED；DB 员工 1013 `TERMINATED`、termination_date 2027-01-31、valid_to 2027-02-01 | PASS | `module-final-closure-3.json` |
| LC-004 | Offer 入职 Case #11：`demo.hr` 审批 200，effect APPLIED，DB 生成员工 #1014 `AI_OFFER_AI_TEST_20261215`（person #20，PROBATION，hire_date 2027-01-15，合同 #4 DRAFT，薪酬 #2 DRAFT）；`as_of=2026-12-15` 不可见属预期，`as_of=2027-01-15` 超出管理员授权窗口 403 属安全正确；直接按 ID 查询受 BUG-0129 影响不能作为失败 | PASS（效果）/ BLOCKED（管理员详情） | `module-final-closure-3.json`、`module-final-closure-4.json` |
| LC-005 | 合同续签 Case #22 与再入职 Case #24：`demo.hr` 作为已指派 HR_ADMIN 审批均 403 `CAPABILITY_DENIED`（模板白名单缺失） | FAIL（BUG-0139） | `module-final-closure-3.json`、`module-final-closure-4.json`、`BUG-0139-contract-renew-rehire-403/` |

#### 27.5.4 招聘、Offer 与培训

| 用例 | 场景与断言 | 结果 | 证据 |
|---|---|---|---|
| REC-001 | 招聘需求创建→编辑→审批→发布开口→候选人→申请→面试安排→Offer 创建 | PASS | `module-lifecycle-recruitment-training.json`、`module-recruitment-training3.json` |
| REC-002 | HR 审批 Offer Case #10 200→offer effect APPLIED→候选人接受 Offer→转 Case #11 入职→`demo.hr` 审批生成员工 #1014 | PASS | `module-training-offer-fix.json`、`module-final-closure-3.json` |
| TRN-001 | 创建培训课程/项目/计划（归属计划）→创建场次→报名→签到→创建并发布考试→提交作答（85 分通过）→完成培训报名 | PASS | `module-training-offer-fix.json`、`module-recruitment-training3.json` |
| TRN-002 | 培训记录/报表/导出接口可读；跨计划课程场次被 422 拒绝（校验正确） | PASS | `module-recruitment-training3.json` |

#### 27.5.5 绩效、福利、考勤、加班与出差

| 用例 | 场景与断言 | 结果 | 证据 |
|---|---|---|---|
| PERF-001 | 绩效周期创建→评价创建（权重 60+40=100）→权重非 100 被 422→提交评价→校准（补齐 calibrated_rating/reason）200→发布周期 200→发布后发起申诉 201→HR 审批申诉 Case #12 200，effect `talent.performance_appeal.close` APPLIED | PASS | `module-performance-system-iam.json`、`module-perf-benefits-attendance-import.json`、`module-admin-integrity-final.json` |
| PERF-002 | 绩效模板创建/列表、指标创建、反馈（合法枚举 PEER 等）创建成功、非法 `feedback_type` 422、反馈列表/绩效报表可读；未发布周期创建反馈成功 | PASS | `module-final-closure-2.json`、`module-perf-benefits-attendance-import.json` |
| BEN-001 | 福利计划创建（费率 6 位十进制）→参保（base_amount_cents）→交易（员工 2%=16000 分、雇主 5%=40000 分、合计 56000）→冲销 `REVERSAL`（reversal_of_id=1）→列表含 2 条 | PASS | `module-final-closure-1.json`、`module-perf-benefits-attendance-import.json` |
| ATT-001 | 2026-10 排班→打卡导入 2 条→重算任务 #3 `COMPLETED`→月度 2026-10-05 `PRESENT`、worked_minutes=480；员工4 校正 Case #20 审批 APPLIED→2026-10-06 `PRESENT`、540 分钟 | PASS | `module-final-closure-2.json` |
| ATT-002 | 2026-11 排班/打卡/重算（因 2026-11 薪资已关闭而 `BLOCKED/LEAVE_PERIOD_FROZEN`，正确）；2026-12 重算 `BLOCKED/CURRENT_DAY_BOUNDARY_REQUIRED`（正确）；月度考勤可读 | PASS（边界正确） | `module-final-closure-1.json`、`module-perf-benefits-attendance-import.json` |
| ATT-003 | 2026-11 考勤关账 409 `TIME_FACT_PRECHECK_FAILED`（17 条 `NO_ELIGIBLE_TIME_FACTS`，数据前置不足）；2026-12 无 closed fact | BLOCKED（数据前置/月结规则） | `module-payroll3.json` |
| OT-001 | 加班政策创建→员工4申请 120 分钟 Case #17→经理 APPROVE applied→HR 确认生成加班记录 #1→结算 `TIMEOFF` 120 分钟→调休余额 120 | PASS | `module-final-closure-1.json` |
| TRAV-001 | 差旅政策创建→员工4申请 2026-11-18~19 Case #18→经理批准→报销 50000 分→费用列表/报表/详情可读→日期范围列表可读→`view=team&employment_id=4` 返回 1 条含 active 关联 | PASS | `module-final-closure-1.json`、`module-final-closure-3.json` |
| TRAV-002 | 管理员仅传 `employment_id=4` 未传 `view` 返回 0 条（默认 view=my 交集 self=0） | FAIL（BUG-0141） | `module-final-closure-2.json`、`module-final-closure-3.json` |

#### 27.5.6 薪资、导入、公告通知、报表导出与 UI

| 用例 | 场景与断言 | 结果 | 证据 |
|---|---|---|---|
| PAY-001 | 2026-11 批次 run #3 全链路：创建→lock-inputs→calculate（18 人）→制表人自复核被 SoD 409→独立复核人 user10 复核 REVIEWED→独立审批人 demo.payroll.approver 审批 APPROVED→发布人 user9 发布 PUBLISHED→工资条 18 条/详情含 7 行明细→对账 passed=true→银行/税务导出 200→mark-paid PAID→close CLOSED（payslip_status=PUBLISHED、disbursement_status=REGISTERED） | **PASS（14/14）** | `module-payroll-nov-full2.json` |
| PAY-002 | 2026-12 批次 run #1/#2/#4：计算后 `CALCULATED_WITH_BLOCKERS`，员工4 被 `CLOSED_TIME_FACT_MISSING` 阻断（已撤销请假仍计为 Time 证据） | FAIL（BUG-0136） | `module-payroll3.json`、`module-final-closure-3.json`、`module-final-closure-4.json` |
| PAY-003 | 阻断批次 run #2/#4 `allowed_actions` 缺 cancel；实际 `POST /v1/payroll/runs/2/cancel` 200 → CANCELLED；浏览器详情页因投影隐藏取消按钮 | FAIL（BUG-0140） | `module-final-closure-3.json`、`module-final-closure-4.json`、`module-ui-final-closure.json` |
| PAY-004 | `lock-inputs` 在参数补齐前 409 `STATUTORY_PARAMETERS_MISSING`；按官方命令补齐 9 条后正常锁定/计算 | 配置缺口（BUG-0138） | `module-payroll.json`、`module-payroll2.json` |
| IMP-001 | 上传 CSV（带 CSRF+Idempotency-Key）→校验 1 有效 1 无效→job INVALID、零业务写入→错误列表/errors.csv 可读 | PASS | `module-final-closure-1.json` |
| IMP-002 | 全有效 CSV→READY→commit SUCCEEDED，生成 onboarding_case entityId=21；用户数 0（不创建 IAM 账号，符合 ADR-0012） | PASS | `module-final-closure-2.json` |
| NOTICE-001 | 公告创建→HR 审批（非自审批）→发布→列表/看板/已读确认/阅读记录→撤回 RETRACTED | PASS | `module-notice-reporting2.json` |
| RPT-001 | 报表运行返回列定义→创建导出任务 202→历史可读→短效签名 URL 下载 CSV 200（带签名）；无 token/签名 404；二次签名下载可用并记录次数 | PASS | `module-report-export-download.json`、`module-notice-reporting2.json` |
| NOTIF-001 | 通知模板创建/投递列表（含 FAILED `NO_PROVIDER_CONFIGURED`，无 provider 属默认设计）/重试后仍 FAILED 且 attempts+1/站内收件箱可读 | PASS | `module-admin-integrity-final.json` |
| UI-001 | 管理员逐页访问 32 个顶页/关键路由：标题、按钮、表格、Console/HTTP 记录；无控制台错误与错误 HTTP 的页面 32/32（员工详情按 BUG-0129 单独探针记录 500） | PASS（含 BUG-0129 探针） | `page-sweep.json` |
| UI-002 | 真实浏览器复核：阻断批次详情隐藏取消按钮（BUG-0140）；已关闭批次 #3 正常渲染；HR 列表无写按钮而详情有（BUG-0132） | 部分 FAIL（BUG-0132/0140） | `module-ui-final-closure.json` 及截图 |

### 27.6 本轮测试覆盖统计与未覆盖边界

**断言统计（本轮全部证据 JSON，不含旧 §1–§26）**：

| 类别 | 数量 | 说明 |
|---|---:|---|
| 证据 JSON 文件 | 42（其中 31 个含 results 断言数组） | `docs/testing/evidence/2026-12-15-3ff23a2a/*.json` |
| 已执行断言用例总数 | 553 | 31 个模块/定向 JSON 的 results 并集；另有 32 个 UI 页面巡检结果记录于 `page-sweep.json` |
| 明确 PASS | 380 | 上述 553 中 `status=PASS` |
| 明确 FAIL | 141 | 上述 553 中 `status=FAIL`；逐项归因为确认缺陷、同缺陷衍生、测试载荷/路径问题、数据前置或契约边界，已在上文分类，不直接等同于 141 个独立缺陷 |
| 页面巡检记录 | 32 | 32/32 路由可打开、无 console 错误/异常 HTTP；`page-sweep.json` 为页面结构记录，未计入 PASS/FAIL 断言 |
| 本轮确认/登记缺陷 | 9 个功能缺陷：P1×3（BUG-0129/0130/0139）、P2×5（BUG-0131/0132/0136/0137/0140）、P3×1（BUG-0141）；另 3 个数据/部署缺口（BUG-0134/0135/0138）、1 个设计确认（BUG-0133） | §27.4 |
| 最终验收结论 | **NOT ACCEPTED** | 存在 P1 级缺陷与未闭环路径，不得宣称验收通过 |

**覆盖分母落地与未覆盖边界（诚实声明）**：
- **资产分母**：11 业务域、38 个前端注册路由（+1 子路由）、210 个页面动作、452 条 `/v1` 路由（352 唯一路径）、206 能力、14 角色、7 初始账号 + 3 测试账号（#8–#10）。本轮通过 API/DB 真实调用覆盖了全部业务域的读写主路径、权限/数据范围/SoD/审批闭环与关键边界；但 **210 个页面动作未逐项在浏览器中操作**（仅对约 30 个顶页/关键详情与核心闭环页面做真实浏览器复核），因此不得声称“UI 全量 PASS”。
- **受缺陷/前置条件阻塞而未闭环**：
  1. 2026-12 薪资因 BUG-0136（员工4 已撤销请假被计为 Time 证据、无 closed time fact）无法完成审批/发布/关账；2026-11 考勤关账因 17 条无 Time 事实（数据前置不足）返回 409。
  2. 合同续签 Case #22 与再入职 Case #24 的 HR_ADMIN 审批被 BUG-0139 阻断，流程停在 SUBMITTED；管理员为申请人且受自审批禁止，未通过管理员自批绕过。
  3. 管理员员工详情/档案子资源（BUG-0129）与合同台账/创建/导出（BUG-0130）不可用；HR UI 详情写按钮不一致（BUG-0132）。
  4. 差旅列表 `employment_id` 默认视图契约歧义（BUG-0141）仅影响直接 API 调用，UI 管理台账固定 `view=team` 正常。
- **未全面覆盖的延伸面**：并发/幂等竞争、极端分页/大数据量、全部 210 页面动作的逐项浏览器交互、移动端/可访问性、长时间运行任务与失败补偿、真实外部 IdP/银行/税务/邮件通道（按要求不伪造外部集成）、旧 §1–§26 历史缺陷的逐条回归（本轮仅确认本轮可复现项，不继承历史 PASS）。

### 27.7 测试数据遗留与清理说明

本轮所有测试数据统一带 `AI_TEST_20261215` / `AI_` 前缀，未清理，保留用于追溯；未执行任何直接 SQL 改业务数据或改结构操作，未清理/删除审计行或权限历史。主要遗留对象：
- **账号/角色**：测试用户 #8 `ai_test_user_ai_test_20261215`（DISABLED，曾绑定 AUDITOR 后撤销）、#9 `ai_pay_pub_ai_test_20261215`（ACTIVE，PAYROLL_APPROVER）、#10 `ai_pay_rev_ai_test_20261215`（ACTIVE，PAYROLL_APPROVER）；临时角色 `AI_ROLE_AI_TEST_20261215`、`AI_PERF_TPL_*`、`AI_AUTHZ_*`（如有残留）；临时权限绑定/授权测试记录。
- **组织/员工**：部门 #108、岗位 #1；员工 #1013（TERMINATED，原入职测试）、#1014（PROBATION，Offer 入职测试）；员工 #2 归档→恢复记录；`employment_archive_periods` id1/id4。
- **合同/薪资**：合同 #1/#2/#3/#4（DRAFT）；薪酬方案 1、薪酬项 1；薪酬方案/补偿记录 #1（员工1013）、#2（员工1014）；薪资批次 run #1/#2 CANCELLED、run #3 2026-11 CLOSED、run #4 2026-12 CALCULATED_WITH_BLOCKERS；18 条已发布工资条；法定参数 9 行（DEMO-2026-V1，测试用）。
- **Time/Workflow**：请假 Case #4（REVOKED）及账本 4 行、Case #17 加班及结算、Case #18 出差/报销/关联、Case #20 校正、Case #21 导入入职 Case（SUBMITTED）、Case #22 续签（SUBMITTED，BUG-0139）、Case #23 离职、Case #24 再入职（SUBMITTED，BUG-0139）、Case #11 Offer 入职、Case #12 绩效申诉；考勤排班/打卡/重算作业 #1–#3 与考勤日；班次/考勤规则/假期类型政策测试数据。
- **招聘/培训/绩效/福利**：招聘需求 #1、开口 #1、候选人 #1、申请 #1、面试 #1、Offer #1；培训计划/课程/项目/场次/报名/签到/考试/作答；绩效周期 #1（PUBLISHED）/ #2（ACTIVE）、模板 #2、指标、评价、反馈、申诉；福利计划 #1、参保 #1、交易 #1/#2（含冲销）。
- **公告/通知/系统/导入/审计**：公告 #1（已撤回）；通知模板/投递记录 #8（FAILED）；导入 job #1（INVALID）、#2（SUCCEEDED）、#3（INVALID）；系统参数新增/测试键与 `ai.audit.*`、字典 #1、功能开关恢复为 false、工作流模板 #23（DRAFT）、审计事件/安全事件（含 BUG-0137 NULL actor 行）、报表导出 #1/#2、订阅/导出文件、`employee_compensations` 等。
- 报告与证据文件内**不含任何登录密码、Cookie、Token、CSRF 值或真实个人敏感数据**；脚本中测试密码已改为占位符 `REDACTED_TEST_PASSWORD`，下载签名/令牌已脱敏。

### 27.8 最终反向审计与结论

**反向审计（逐层对照，不伪造 PASS）**：
- 4 个公开路由与未登录 124 条非公开 GET：实测 401 全拒绝，0 泄露（PASS）。
- 7 角色页面/菜单/能力/UI 权限与数据范围：真实登录矩阵 + API/DB 验证完成；员工详情/合同因 BUG-0129/0130 仅部分可用；详情 UI 写门控 BUG-0132；合同续签/再入职审批 BUG-0139（FAIL/BLOCKED）。
- 11 业务域：主路径均有真实 API/DB 证据落盘（组织/岗位/用户/IAM、员工/档案、合同、入职/异动/离职、招聘/Offer、培训、绩效/申诉、福利、考勤/加班/出差、薪资、公告/通知/报表/导出/系统/导入/审计）；2026-11 薪资全链路 14/14 PASS；2026-12 薪资受 BUG-0136/0140 阻断。
- 210 页面动作/38 路由：30+ 顶页/关键详情真实浏览器复核 + 32 路由巡检；未逐项覆盖 210 个动作，明确标注为未完全覆盖，不宣称 UI 全量 PASS。
- 安全/审计：权限边界、SoD、自审批、幂等、CSRF、限流、跨范围 404 等正向/负向均有实测；平台审计 actor 丢失为确认缺陷 BUG-0137。
- 代码与数据约束：`git diff --check` 无输出；`git status --short` 仅 `docs/testing/` 报告与证据目录（及既有部署/备份证据文件），业务代码零改动；数据库仅经 API 写入测试数据、只读查询验证；证据无凭据/令牌/真实个人信息。

**最终结论：NOT ACCEPTED（不予验收）**。

本轮在 `main@3ff23a2a` 新部署上完成了独立全量测试与缺陷审计，2026-11 薪资完整闭环（14/14）及多数业务域主流程验证通过，但确认存在 **3 个 P1 阻塞缺陷（BUG-0129 员工详情/档案 500、BUG-0130 合同 404 且创建报错却落库、BUG-0139 合同续签/再入职 HR 审批 403）**、**5 个 P2 缺陷（BUG-0131 同日再归档 500、BUG-0132 HR 详情 UI 写权限越界、BUG-0136 已撤销请假仍阻断薪资、BUG-0137 平台审计 actor 丢失、BUG-0140 阻断批次 allowed_actions 缺 cancel）**、**1 个 P3 缺陷（BUG-0141 差旅默认视图语义）**，以及 3 个数据/部署缺口（BUG-0134/0135/0138）和 1 个设计确认（BUG-0133）。部分链路（2026-12 薪资、合同续签/再入职审批、管理员详情/合同操作）被上述缺陷或前置数据阻塞。依据准入标准，当前版本**不得验收通过**；修复 P1/P2 缺陷并复测对应闭环后，方可重新提交验收。
