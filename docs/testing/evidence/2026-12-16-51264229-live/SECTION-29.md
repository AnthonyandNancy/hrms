
## 29. 2026-12-16 `51264229` 部署独立全量测试与缺陷审计（当前基线）

> **口径声明**：本节是对当前运行部署 `http://localhost:5180` 的独立测试与缺陷审计。部署镜像为 `main-51264229-20261215T230105Z-cn-deploy`，`/v1/meta` 返回 `commit=51264229744daeefdfc5e649ee6d408efdc8a797`、`spa_build_sha=51264229744daeefdfc5e649ee6d408efdc8a797`、`build_time=2026-12-15T23:01:06Z`、`environment=local`；当前工作树 HEAD 同为 `51264229744daeefdfc5e649ee6d408efdc8a797`，部署与源码同源。`/v1/health` 三项检查均为 true，7 个 Compose 服务全部 healthy；189 张表、206 项能力、14 个角色、38 注册页面、210 页面动作、452 个 `/v1` 操作（196 GET、256 写）、49 个服务动作。本轮未修改任何前端/后端业务代码、数据库结构、权限逻辑或业务规则；仅新增证据与报告。测试数据均带 `AI_*` / `AI_TEST_*` 标识。

> **结论先行**：**NOT ACCEPTED（不予验收，本轮独立结论）**。当前部署核心业务链路、权限边界与发布门禁大体健康，但仍确认 **1 个 P2 审计工具缺陷 BUG-0147（`ui-permissions:check` 对单文件跨页面权限键产生 3 条误报并漏检第二消费键）**；同时存在需要产品/运维确认的 `/up` 默认健康页外链 CDN 观察项（REVIEW-P3-001）。**另有大量未逐条执行的真实浏览器操作/异常注入/并发/外部 provider/生产环境项目，不能宣称全量通过。** 本节不自动改写 §1–§28 的历史结论；历史缺陷 BUG-0142–0146、BUG-0108、BUG-0116、BUG-0138 的修复范围在上一基线已复测，本节在当前基线重验了受影响主链路的正常行为。

### 29.1 环境、版本与部署一致性

| 项目 | 实测值 |
|---|---|
| 测试地址 | `http://localhost:5180`（`/login` 200、`/v1/health` 200、`/v1/health/ready` 200） |
| 部署 commit / SPA SHA | `51264229744daeefdfc5e649ee6d408efdc8a797`（`/v1/meta` 与工作树 HEAD 一致） |
| 构建时间 | `2026-12-15T23:01:06Z` |
| 环境性质 | `local`（Docker Compose 测试/开发环境） |
| 容器状态 | nginx、php-app、php-worker、php-scheduler、mysql、redis、minio 均 Up（healthy） |
| 数据库 | MySQL 8.4，database `factoryhr`，189 表，131 迁移；初始种子库 7 用户、18 员工、8 组织 |
| 测试工具 | Playwright MCP（隔离浏览器上下文）+ 本地 Playwright 1.62.1 真实 HTTP/DB 断言脚本 + 只读 MySQL 查询 + PHPUnit/PHPStan/Pint/Node 门禁 |
| 时间口径 | UTC 存储，页面业务日期 `Asia/Shanghai`；测试基准业务日 2026-12-15/16 |
| 凭据处理 | 仅从 `deploy/compose/.env` 注入进程环境，不写入报告、证据 JSON 或截图 |

### 29.2 本轮执行结果与分母

#### 29.2.1 后端与前端质量门禁（实际执行）

| 门禁 | 结果 | 关键输出/证据 |
|---|---|---|
| 后端 PHPUnit 全量 | **PASS** | 3177 tests / 79943 assertions / 1 skipped / exit 0；`gate-phpunit.log` |
| OpenAPI/路由契约（PHPUnit 内） | **PASS** | OpenApiSchemaContractTest：452 operations 0 success-schema/0 error-set/0 capability violations |
| PHPStan | **PASS** | `[OK] No errors`；`gate-phpstan.log` |
| Pint | **PASS** | 1757 files；`gate-pint.log` |
| capability:audit | **PASS** | Capability audit OK；`gate-capability.log` |
| arch:test | **PASS（带既有警告）** | 937 module PHP files，7 个动态表非阻断 warning；`gate-arch.log` |
| OpenAPI lint | **PASS** | 352 paths / 452 operations / 3.1.0；`gate-openapi-lint.log` |
| OpenAPI validate | **PASS（17 warnings）** | 17 条既有 Redocly warning；`gate-openapi-validate.log` |
| 动作清单 actions:check | **PASS** | 38 pages / 210 page actions / 49 service actions / 49 write gaps；`gate-actions.log` |
| 页面模型/页面组件/组件原语/文案/单公司/路由覆盖/前端模块 | **PASS** | 各脚本均 exit 0，failures 为空 |
| 前端 typecheck / lint | **PASS** | `vue-tsc -b` exit 0；eslint `--max-warnings=0` exit 0 |
| 前端单测 | **PASS** | 152 files / 1575 tests 全部通过；`gate-frontend-unit.log` |
| **ui-permissions:check** | **FAIL** | 退出 1，3 条 `PAGE_OWNERSHIP_MISMATCH people.employee ... page=employee-detail catalog=hr-employees`；已确认是审计脚本/清单缺陷 **BUG-0147**；`gate-ui-permissions-retest.log` |
| 审计脚本自身单测 | **PASS** | 6/6 通过；`gate-ui-permissions-tests.log` |

#### 29.2.2 真实 API/DB/浏览器批次统计

本轮共落盘 **18 个**含断言的证据 JSON，**432 条真实 API/DB/浏览器断言：382 PASS / 50 FAIL**。50 条 FAIL 经逐条源码与契约复核，**全部为测试脚本口径问题**（错误字段名、缺少幂等键、未使用响应 token/签名、错误状态前置、无角色账号预期 403、限流 429、脚本 SQL 列名假设错误等），**不构成产品缺陷**；唯一确认缺陷为门禁层面的 **BUG-0147**。以下按批次列示真实执行内容：

| 批次 | 断言数 | PASS | FAIL（归因） | 覆盖内容 |
|---|---:|---:|---:|---|
| batch1 / batch1b | 33 | 29 | 4（匿名脚本把 `/`、`/up`、`/storage/*` 非 `/v1` 路由误计为泄露；修正版 196 GET / 254 写路由矩阵全 PASS） | 登录限流/CSRF/HttpOnly Cookie/退出 401；7 角色登录与页面/动作投影；32 页面浏览器巡检（1340 按钮、96 输入、0 console error、0 异常 HTTP） |
| batch2 / batch2b | 118 | 105 | 13（缺幂等键、登录 429、临时脚本无待审/错误表名、HR 创建用户被旧断言误判为越权——实际 HR_ADMIN 模板显式授予 `iam.user.create`，创建角色 403 正确） | 部门/岗位/员工/合同/生命周期 CRUD、入职→审批→PROBATION、员工 1013 详情/时间线/档案、合同创建/续签/离职/再入职、SoD、审计 actor、系统参数脱敏、功能开关 |
| batch3 | 42 | 33 | 9（缺 `leave_type` 参数、加班确认前未建政策 409 属正确前置、无角色员工公告/报表 403 属正确拒绝、白名单字段与导出 purpose 口径） | 请假预览/申请/经理审批/余额/账本/撤销、出差申请/审批/费用/详情/DB、公告创建/提交/HR 审批/发布/回执/撤回、福利方案/参保/交易/冲销、报表定义/运行/导出、培训课程/项目/场次/报名/完成/重复编码 |
| batch4 | 25 | 22 | 3（绩效模板缺 `sections`、周期 id 字段口径、转正超期 effect FAILED 是 `PROBATION_MAX_EXCEEDED` 正确业务规则且原因可诊断） | 招聘需求→开口→候选人→申请→面试→Offer→审批→接受、调岗/调薪审批 APPLIED、非法输入 422、权限 403 |
| batch5 / 5b / 5c | 39 | 32 | 7（薪资专员调用 review 被 403 是角色边界正确；错误日期窗口/自审批 SoD/动作响应取字段口径） | 2026-11 薪资从 0 搭建：5 个薪资项→方案→员工方案→批次→锁定→计算（18 人，应发 20220000 分/扣款 6506880/实发 13713120/雇主成本 29521200）→自复核 409→独立复核→独立审批→独立发布→18 张工资条/180 行→对账通过→银行/税务导出 200→支付登记→关账 CLOSED；关账后重新计算 409 |
| batch6 / 7 / 7b | 80 | 70 | 10（通知幂等用错表列/签名 URL 要求、禁用后登录 429 限流、错误系统参数形状、打卡字段口径、无待审加班单） | 导入全有效/无效 CSV 校验/提交/409/错误 CSV、员工附件上传/签名下载/内容一致/删除、通知模板/派发/失败重试、用户创建/角色绑定/新用户 AUDITOR 投影/撤销即时 401/重置密码新旧验证/停用登录 401/启用、字典 CRUD、参数脱敏、功能开关审计；加班政策→申请→经理审批→确认 90 分钟→结算→重复结算 409；考勤规则/班次/排班幂等/打卡导入/重算/导出/关账 409 前置；请假类型/政策版本/重叠冲突/账本 |
| batch8 / 8b | 50 | 47 | 3（导出下载未带 token/签名 URL、角色列表响应形状、培训反馈字段口径） | 公告经理可见/回执/撤回不可见；合法报表白名单定义/非法字段 422/SQL 422/运行 19 行/导出 202/签名 URL 与 downloadToken 下载 1595 字节 CSV/无 token 404/订阅 CRUD；培训计划/项目/课程/场次/报名/完成 PASS 95/签到 100 分钟/考试/反馈；绩效指标/模板（60+40）/周期/评价/提交/申诉 409 前置/周期发布 PUBLISHED |
| batch9 / 10 / 11 | 75 | 75 | 0 | HR/经理/无角色员工/薪资专员浏览器与接口权限：HR `/system/users` 被重定向 `/forbidden`；经理员工列表仅 4 名下属且无系统管理入口；无角色员工 0 页面、业务页与接口 403、/me 200；薪资专员薪资页可开；组织树/迁移影响/职级/编制/成员、员工档案子资源、系统页面权限/能力/菜单/数据范围/字段策略/会话、审计导出/认证事件、再入职 HR 在 2027-03-01 可查、薪资详情 `CLOSED/PUBLISHED/REGISTERED` 与 allowed_actions、带 reason 教育经历退役 200、停用账号后登录 401 |

#### 29.2.3 Playwright MCP 真实浏览器实测

- 管理员会话：`/login` → 登录成功进入 `/dashboard`（18 在职、8 组织、0 合同到期/公告、构建 SHA 可见）；打开 `/system/users` 显示 7 个种子账号（搜索 `demo.hr` 收窄为 1 条、重置恢复 7 条；空提交新增用户被 3 项必填/长度校验拦截；`demo.hr` 权限预览显示角色 HR_ADMIN、30 页、137 能力/138 授权、数据范围“指定案例、本公司、仅本人”）；打开 `/hr/employees` 显示 18 条记录及查看/归档操作。
- 独立 HR 上下文：登录成功；直接访问 `/system/users` 被重定向 `/forbidden?from=/system/users&reason=PAGE_NOT_GRANTED`；`/hr/employees` 显示 19 条（含新入职合成员工），侧栏不含用户/角色/页面权限/审计入口。
- 独立经理上下文：登录成功；直接访问 `/system/users` 被重定向 `/forbidden`；`/hr/employees` 只显示 **4 条**下属员工（2/3/4/5），验证 MANAGED 数据范围在 UI 侧生效。
- 独立无角色员工上下文：登录后无可访问业务页（被导向 `/forbidden`），`/hr/employees` 被拒，导航链接 0。
- 独立薪资专员上下文：登录成功，可打开 `/payroll` 薪资工作台。
- 登录/操作过程中的 Console 错误：登录页仅见未登录探测 `/v1/me` 的预期 401；批量角色/页面巡检 32 页 0 console error、0 非预期 4xx/5xx；经理 MCP 登录中出现的 429 来自登录 5 次/分钟限流，属预期安全反馈。

### 29.3 本轮缺陷清单

#### BUG-0147（P2，F22，测试工具/审计清单）：`ui-permissions:check` 将单文件多权限键按首键页面归属误判并漏检第二消费键

- **缺陷编号**：BUG-0147
- **所属模块**：IAM 业务 UI 权限目录/审计工具
- **所属页面**：无（静态审计脚本 `scripts/audit_ui_business_permission_manifest.mjs`、目录声明 `frontend/src/authorization/uiBusinessPermissionCatalog.ts`）
- **功能编号**：UI-PERMISSION-001
- **缺陷类别**：F22 其他（审计工具/门禁误报与覆盖缺口）
- **严重程度**：P2（阻断性质量门禁稳定失败；不影响线上授权执行，但会掩盖真实清单问题）
- **发现时间**：2026-12-16 07:30 +08:00
- **测试环境**：`51264229` local Docker 基线
- **测试角色**：不适用（静态工具）
- **复现情况**：稳定复现（2 次独立运行均退出 1）
- **当前状态**：待修复

**业务场景**：`ui-permissions:check` 是 V2.7 业务 UI 权限目录的编译产物与消费方一致性门禁。它应核对「每个编译权限键都有消费方」以及「每个消费文件实际使用的权限键/操作在目录中且页面归属一致」。当前实现把同一消费文件的全部权限键用首键目录行的 `page_code` 作为期望页面比对，导致本就跨页面合法消费的 `EmployeeDetailPage.vue` 被误报；同时其消费方声明只列 `people.employee.detail`，未列实际使用的 `people.employee`，产生审计覆盖缺口。

**前置条件**：仓库根目录运行 `node scripts/audit_ui_business_permission_manifest.mjs`。

**复现步骤**：
1. 在 `51264229` 工作树根目录执行 `node scripts/audit_ui_business_permission_manifest.mjs`。
2. 命令退出 1，输出 3 条 `PAGE_OWNERSHIP_MISMATCH people.employee consumer=frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue page=employee-detail catalog=hr-employees`。
3. 对照 `EmployeeDetailPage.vue`：`uiCan('people.employee.detail','update')`、`uiCan('people.employee','delete')`、`uiCan('people.employee','restore')`、`uiCan('people.employee','update')` 及 `<UiPermissionGate permission-key="people.employee.detail" operation="read">` 均实际存在。
4. 对照 `UI_BUSINESS_CONSUMERS` 第 119 行仅声明 `EmployeeDetailPage.vue: ['people.employee.detail']`；`people.employee` 目录归属 `hr-employees`，被审计器错误按首键 `employee-detail` 比对。

**预期结果**：门禁应逐权限键校验其自身声明的 `page_code`（或按文件+权限键映射），正确识别 `EmployeeDetailPage.vue` 同时合法消费 `people.employee.detail`（employee-detail）与 `people.employee`（hr-employees），返回 exit 0 或仅报告真实不一致。

**实际结果**：退出 1，3 条误报；审计脚本自身单测 6/6 通过但未覆盖“单文件多页面权限键”场景。

**前端/后端错误信息**：无运行时错误；静态门禁输出 3 条 `PAGE_OWNERSHIP_MISMATCH`。

**网络与数据库**：不适用（无网络/DB 写入）。

**后端错误信息**：不适用。

**数据库与数据变化**：无。

**根因分析**：`scripts/audit_ui_business_permission_manifest.mjs:72` 构造 `consumerPages` 时对每个文件只取 `keys[0]` 对应目录行的 `page_code`，而 `auditUiBusinessPermissions()` 第 30 行对同文件所有权限键都使用该单一值比对；`UI_BUSINESS_CONSUMERS` 又未声明 `people.employee`，说明清单与扫描器对“同一组件跨两个页面权限域”的建模不一致。根因确认程度：已确认（源码行与实际输出对应）。

**影响范围**：所有尝试以同一组件消费多个 `page_code` 权限键的场景均会被误报；漏声明键不会被 `DECLARED_CONSUMER_NOT_SCANNED` 捕获。不影响页面运行时授权（`UiPermissionGate/uiCan` 真实按 key 工作，HR 详情页写按钮隐藏已实测）。

**测试证据**：`gate-ui-permissions-retest.log`、`gate-ui-permissions.log`、`gate-ui-permissions-tests.log`；源码 `scripts/audit_ui_business_permission_manifest.mjs:13-42,72`、`scripts/generate_ui_business_permission_manifest.mjs:136-172`、`frontend/src/authorization/uiBusinessPermissionCatalog.ts:117-124`、`frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue:99-108,358`。

**建议修复方向**：将 `consumerPages` 改为按（文件，权限键）逐键映射到该权限键自身的 `page_code`（而不是每文件仅取首键）；补充目录消费者声明 `people.employee` 或明确跨页键的合法模型；新增“单文件多权限键同页/跨页”回归单测。

**修复验收条件**：`node scripts/audit_ui_business_permission_manifest.mjs` exit 0；新增单测覆盖跨页面多键合法通过、单键页面错配仍失败、未声明消费键可被发现；`pnpm ui-permissions:check` 与相关 UI 权限回归全部通过；HR 详情页只读/管理员可写行为不回归。

#### REVIEW-P3-001（观察项，未计入产品缺陷）：公开 `/up` 返回默认健康页且引用外部 CDN

`GET /up` 200 返回 Laravel 默认健康 HTML，页面引用 `cdn.jsdelivr.net` 与 `fonts.bunny.net`。ADR-0011 声明公开面仅 `GET /v1/health` 与 `GET /v1/meta`，Compose nginx 健康检查依赖 `/up`；当前未发现数据泄露或越权，但该页在本地/内网环境会向外部 CDN 发起请求，且默认 HTML 未遵循 V2.6“无 CDN/远程字体依赖”约束。建议由运维/架构确认 `/up` 是否保留为内部健康探针并按需改为无外链纯文本/最小响应，或仅在内部网络暴露。本轮未修改配置。

### 29.4 历史缺陷在本基线的主链路复核

| 历史缺陷 | 本轮复核 | 证据 |
|---|---|---|
| BUG-0142 合同续签 effect 版本唯一键冲突 | 主链路通过（合同创建/续签审批→APPLIED） | batch2/batch2b 合同创建 201、续签 Case 审批 200 APPLIED；当前 run 续签测试数据已落库 |
| BUG-0143 经理 MANAGED 数据范围越界 | **PASS**（接口 + 浏览器双验证） | `/v1/employees` 经理列表仅 [2,3,4,5]；MCP 经理页面仅 4 条下属；非下属详情 404/403 |
| BUG-0144 重复招聘需求编号 500 | **PASS** | 重复编号 409 `REQUISITION_DUPLICATE`；招聘全链（需求→审批→开口→候选人→面试→Offer→审批→接受）通过 |
| BUG-0145 加班专用审批端点不可用 | **PASS**（专用端点 + 经理角色） | 新增加班申请→经理专用端点 `approve` 200→`confirm` 200 CONFIRMED→结算 201→重复结算 409 |
| BUG-0146 公告管理员 override 缺 reason | 主链路/公告审批发布通过 | 公告创建/提交/HR 审批/发布/经理回执/撤回全链通过（本轮未重放管理员非指派人 override 分支） |
| BUG-0108 单 HR 自提交审批死锁 | 主链路通过（公告/需求/Offer HR 审批 200） | 本轮 HR 对公告/招聘需求/Offer 审批均 200；单 HR 自建公告极端分支未单列复测 |
| BUG-0116 effect 失败原因不可诊断 | **PASS（诊断语义）** | 超期转正 effect FAILED 时 `failure_reason=PROBATION_MAX_EXCEEDED` 可诊断；未泄露 SQL/绑定 |
| BUG-0138 部署法定参数缺口 | **PASS（本地 DEMO）** | 9 条 DEMO-2026-V1 法定参数存在；2026-11 薪资计算 18 人成功并冻结快照 |

### 29.5 覆盖率与未覆盖边界（诚实声明）

- **已覆盖**：11 个源码模块全部盘点；38 注册页面均被清单/路由扫描覆盖，32 个关键页面经真实浏览器巡检；7 个种子角色 + 新建独立复核/发布/KYC 合成账号经真实登录与权限矩阵验证；452 个 `/v1` 路由中 196 GET/254 写全部经未登录匿名拒绝矩阵；核心业务模块（组织、岗位、员工、合同、入职/离职/再入职、招聘、培训、绩效、考勤、请假、加班、出差、福利、薪资、公告、通知、导入、文档、报表、IAM、系统参数/字典/开关、审计）均有真实 API+DB 证据。
- **未逐条执行**：210 个页面动作未逐个经原生 UI 点击（约 25 个关键页面/动作经 MCP 或脚本真实点击/提交，其余通过 API+DB 验证）；未测试 452 路由的每个正向参数组合/所有错误分支；未测试并发双写、网络中断/超时注入、移动端、完整可访问性矩阵、大数据量分页、外部 IdP/银行/税务/邮件 provider、生产环境、E01–E32 全矩阵。由于 `ui-permissions:check` FAIL，前端审计门禁未全绿；因未执行全部 UI 点击与异常注入，不能宣称系统全量验收通过。
- **测试数据**：本轮创建合成用户（含 AI 前缀独立复核/发布账号）、部门/岗位、员工 1013/1014、合同/续签/离职/再入职、招聘、培训、绩效、考勤/加班/请假/出差、公告、福利、报表定义/导出、薪资方案/批次/工资条、导入/文档/字典/参数/功能开关切换（已恢复原值 false）等；保留于测试库供复验，未清理。所有数据均为合成测试标识，无真实个人信息。

### 29.6 最终评估与结论

- 功能完整性：核心业务主链路齐全且实测可闭环，局部页面动作未逐一点击；无新发现功能缺失。
- 业务逻辑正确性：状态机、审批、SoD、日期窗口、唯一约束、限额与回滚均按源码设计工作；薪资/审批/考勤/公告等关键闭环通过。
- 权限与数据隔离：7+ 合成账号、菜单/页面/API 能力/锚点/字段/数据范围多层校验通过；未发现越权（HR/经理/无角色/薪资角色边界均符合模板）。
- 数据一致性：API 响应与 MySQL 状态一致；薪资 18 工资条/180 明细行、金额与对账一致；导入失败 409 不落库；审计 actor 与 request_id 完整。
- 前端稳定性：构建/typecheck/lint/1575 单测通过；32 页浏览器巡检 0 console error、0 异常 HTTP。
- 质量门禁：除 `ui-permissions:check`（BUG-0147）外全部通过；BUG-0147 为 P2 工具缺陷，不构成运行时授权绕过，但需修复后方可宣称质量门禁全绿。
- **最终结论：本轮独立测试任务完成，但系统当前不予验收（NOT ACCEPTED）**。理由：1 个 P2 确认缺陷 BUG-0147 未修复；`/up` 外链观察项待确认；且未完成全量 UI 动作/异常/并发/生产矩阵。修复 BUG-0147 并对受影响门禁与关键页面回归后，方可重新提交验收；本结论不覆盖 §28.11 的受影响范围通过记录，也不代表历史遗留的所有未复测项均已关闭。
