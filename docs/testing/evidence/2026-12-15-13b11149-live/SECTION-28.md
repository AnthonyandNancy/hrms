
## 28. 2026-12-15 `13b11149`（工作树 `ab66767b`）部署独立全量测试与缺陷审计（当前基线）

> **口径声明**：本节记录对运行中部署 `http://localhost:5180` 的独立测试与缺陷审计结果。部署镜像 `/v1/meta` 返回 `commit=13b11149f346641d8af32e6c28c3342264592c99`、`build_time=2026-12-15T12:11:22Z`、`environment=local`；当前工作树 HEAD 为 `ab66767b2d6f1805df573b651beeb4e4288a8dd1`（父提交 `13b11149`），包含部署后未提交的 108 个修复文件。本轮测试只创建了 `docs/testing/evidence/2026-12-15-13b11149-live/`，未修改任何业务代码、数据库结构、权限逻辑或业务规则，也未使用 Mock 伪造结果。
>
> 旧报告 §1–§27 针对更早基线，不自动继承为本轮 PASS。本节缺陷编号从 BUG-0142 起（历史最大编号 BUG-0141，无冲突）。
>
> **结论先行**：**NOT ACCEPTED（不予验收）**。本轮确认新缺陷 5 个：**BUG-0142（P1）**、**BUG-0143（P1）**、**BUG-0144（P2）**、**BUG-0145（P2）**、**BUG-0146（P2）**；历史缺陷仍可复现：**BUG-0108**（唯一 HR_ADMIN 自提交审批死锁）、**BUG-0116**（effect 失败原因不可诊断）、**BUG-0138**（部署法定参数缺口）；另有若干旧缺陷本轮未完整回归（见 §28.8）。

### 28.1 环境、版本与部署一致性

| 项目 | 实测值 |
|---|---|
| 地址 | `http://localhost:5180`，`/v1/meta` 200，`environment=local` |
| 部署 commit / SPA SHA | `13b11149f346641d8af32e6c28c3342264592c99`，`build_time=2026-12-15T12:11:22Z` |
| 工作树 | HEAD `ab66767b2d6f1805df573b651beeb4e4288a8dd1`；`git diff 13b11149 ab66767b` 包含 108 个部署时未提交的修复文件，源码与运行镜像一致；工作区仅有 `docs/testing/` 下新增证据，没有改动业务文件 |
| Compose 服务 | `factoryhr-nginx-1`、`factoryhr-php-app-1`、`factoryhr-php-worker-1`、`factoryhr-php-scheduler-1`、`factoryhr-mysql-1`、`factoryhr-redis-1`、`factoryhr-minio-1` 全部 healthy |
| 配置（脱敏） | `APP_ENV=local`、`APP_DEBUG=false`、`DB_CONNECTION=mysql`、`DB_DATABASE=factoryhr`、`IAM_MFA_ENABLED=false`；使用 Redis cache/session/queue |
| 测试凭据 | 从 `deploy/compose/.env` 注入进程环境，未写入报告、证据或截图；测试数据均使用 `AI_*` 前缀 |
| 部署证据 | `evidence/deploy-13b11149-20261215T121120Z/`（含 `verification-summary.txt`、`seed-output.txt`、`demo-verify.txt`） |

**部署声明与实测差异（属于环境/部署记录，不是业务缺陷）**：`verification-summary.txt` 声称完成全量 demo 安装、法定薪资参数和功能开关启用；但新基线启动时实际数据库为 `statutory_parameters=0`、5 个 `feature_flags` 全为 0、`payroll_runs=0`、`cases=0`、`notices=0`、`employment_contracts=0`、`positions=0`。`seed-output.txt` 与审计记录显示实际走了生产参考安装（`payroll_parameters=SKIPPED`），随后才执行 `iam:seed-demo`、`people:seed-demo` 等；`demo:verify` 结果为 15 PASS / 1 FAIL（organizations count -1）。后续所有缺失前置均通过真实 API 补齐或按业务规则被正确拒绝，未直接修改数据库。

### 28.2 本轮资产分母与测试方法

| 资产 | 数量 | 来源 |
|---|---:|---|
| 业务域 | 11 类页面/领域（组织、IAM、员工、合同、考勤、请假、加班、差旅、薪资、绩效、招聘、培训、公告、福利、报表、导入、系统审计） | 源码路由、页面 registry、OpenAPI |
| `/v1` 路由 | 452 operations / 352 唯一路径 / 196 GET | 运行中 `route:list --json`，落盘 `routes.json` |
| IAM 页面节点 | 55（`iam_pages`）+ 38 个注册页面 | 数据库与 `registered-resources.json` |
| 角色 / 能力 | 14 个角色、206 个能力、7 个初始演示账号 | DB 查询和角色矩阵 |
| 页面动作 / UI 权限 | 210 个页面动作（31 页）、141 条 `iam_ui_permissions` | `docs/generated/page-actions.json`、DB |
| 证据断言 | 16 个含 results 的 JSON，共 376 条断言：**297 PASS / 79 FAIL** | `docs/testing/evidence/2026-12-15-13b11149-live/` |
| 页面巡检 | 32 个页面路由（Batch1）全部可加载、无 Console 错误/异常 HTTP；另 7 个详情路由浏览器巡检干净 | `batch1-pages.json`、`batch10` 结果 |
| 交互式浏览器验证 | Playwright MCP 实测管理员用户页搜索/重置/新增必填校验/权限预览、HR 无权访问 `/system/users` 跳转 `/forbidden`、HR 员工详情无写按钮、manager 员工列表显示 15 人并可见非下属 | 见 §28.7 与 MCP 记录 |

> FAIL 分为产品缺陷、历史缺陷复现、业务状态/权限边界正确拒绝、以及测试脚本自身路径/字段/幂等键问题；报告逐项区分，不能把 79 条脚本 FAIL 误算为 79 个产品缺陷。

### 28.3 真实执行的主链路通过与回归项

**部署/认证/安全边界**
- `/v1/meta`、健康检查、7 角色独立登录矩阵通过；登录失败 401/空体 422/无会话 401/缺 CSRF 419；会话 Cookie `HttpOnly/SameSite=Lax`；登出后旧会话 401。
- 匿名 GET 路由：128 个无参 GET 中 4 个公开允许 200、124 个 401；68 个参数化 GET 全部 401；匿名写路由抽样 80 条中 78 条 401、2 条路由约束 404，零 2xx 数据泄露。
- 角色投影：admin 38 页/210 动作/26 UI 权限键/wildcard；HR 30 页；LINE_MANAGER 16 页；demo.employee 0 页/0 动作且业务接口 403（无业务角色账号正确拒绝）。
- 登录限流 429 为正确防护；PATCH 缺 `Idempotency-Key` 422、重复业务键 409、SoD 409/403、自审批 409、跨授权窗口 403、经理访问薪资 403、管理账号的自助请假 403 均按契约正确拒绝，未误报为缺陷。
- 审计可写性：本轮新增 `people.document.attached/deleted` 等审计行可看到 `actor_type=USER`、`actor_user_id=1`、`request_id`（对 BUG-0137 所在旧基线为新样本，但本轮未对所有旧缺陷做完整回归）。

**组织/IAM/员工/合同（Batch1–3、Batch8–9）**
- 部门创建/编辑/重复编码 409/非法输入 422/模糊查询/空 PATCH 422/组织影响预览/成环移动 422/无权限 403 全部实测通过；岗位创建/重复 409/非法 422/查询/筛选/禁用/重新启用/编码不可改 422/导出通过。
- 用户创建/重复用户名 422/非法 422/编辑/绑定撤销角色/重置密码/停用启用/管理员权限预览通过；角色授权陈旧版本 409、临时角色创建/重复 409/停用/启用/删除、字段策略非法 422 等通过（Batch10/11）。
- 员工入职 Case #1 → HR 审批 → 员工 1013 落库、时间线/详情/档案子资源（教育/工作经历/联系人/证照）可读可写；归档→恢复→同日再归档→再恢复均 200，DB 归档区间仅 1 条打开态（**BUG-0131 回归通过**）；经理读取非下属员工文件 404（**BUG-0129 回归通过**）；HR 详情页不显示编辑/异动/归档/恢复写按钮（**BUG-0132 回归通过**，截图 `FIX-0132-hr-detail-readonly.png`）。
- HR 合同创建 201、DB 单条且 `template_id` 保存（**BUG-0130 回归通过**）、重复合同号 409、日期/试用期校验 422、模板创建/发布、管理员合同台账/详情/导出正常；DRAFT 合同修订 409 `CONTRACT_NOT_AMENDABLE` 为业务正确保护。
- 离职 Case 与再入职 Case 生成新员工 1014（PROBATION）；借调创建/查询通过；合法转正日期 2026-02-27 HR 审批 effect `APPLIED` 且员工 1012 变 ACTIVE；调岗 Case #18 HR 审批 `APPLIED`；员工 3 调薪 Case #21 HR 审批 `APPLIED` 且 `employment_terms` 新增 v2（`2027-02-01, 1200000`）。
- 合同续签正面/负面：员工 2（无合同版本）Case #5 `APPLIED`；员工 1014（仅 CREATION v1）Case #6 `APPLIED`；员工 1013 Case #2 `FAILED`（BUG-0142，见 §28.4）。

**招聘、绩效、培训、加班、差旅、报表、导入、文档、公告（Batch7–14）**
- **招聘全链路已在真实 API 闭环**：需求 #1 `AI_REQ_20261215LIVE3` 201 → Case #16 → HR 审批 200 `talent.requisition.approve APPLIED` → 需求 APPROVED → 开口 INTERNAL 201 → 候选人投递 201 → 面试 201 → Offer 201（生成 Case #23）→ HR 审批 Offer 200 `talent.offer.approve APPLIED` → 接受 Offer 201（生成入职 Case #24）。重复招聘需求编号返回 500 见 **BUG-0144**。
- **绩效**：指标/周期/评价（权重 60+40）/提交/周期发布/评价列表可读通过；非法权重 422、申诉不足 10 字 422、未发布周期申诉 409 `APPEAL_REQUIRES_PUBLISHED_RESULT` 为正确边界；无权限账号 403。
- **培训**：课程/培养项目/场次/报名/完成真实落库（`training_enrollments.status=COMPLETED`、`completion_result=PASS`、`score=95`）。
- **加班**：政策发布 201、经理确认 200 `CONFIRMED` 且 `confirmed_minutes=120/overtime_record_id=1`、结算 TIMEOFF 201（120 分钟）、同记录改 PAY 被 409 `ALREADY_SETTLED` 正确拒绝；通用 `POST /v1/cases/9/decisions` 经理 200 `APPROVED/APPLIED`，说明 `time.overtime.apply` effect 已生效；专用审批端点仍对所有角色不可用见 **BUG-0145**。
- **差旅**：创建 201、经理审批 200、费用登记 201、详情/汇总报表可读；**BUG-0141 回归通过**：无主体 422 `SUBJECT_REQUIRED`、`view=my` 422、`view=team` 200 返回 1 条；起止日期倒置 422 正确。
- **报表/导出**：合法 `source_projection`（workforce 等）定义创建 201、`POST /v1/reporting/run` 返回真实行（15 行）与列定义；导出任务 202 排队后真实完成（19 行 CSV，带 `downloadToken` 下载 200；无/错 token 404；白名单外字段 `person_name` 422）；管理员 workforce 报表 15 行。旧缺陷 BUG-0087 本轮未完整重复复测，列为未覆盖而非 PASS。
- **导入平台**：类型目录（departments/positions/employees/contracts/punches/leave_openings/compensations/benefits 等）可读；模板 CSV 下载 200；带幂等键上传岗位 CSV 201；全有效 CSV 校验 `READY` → commit `SUCCEEDED`、`committed_rows=1`、DB 岗位 `AI_IMP4_20261215LIVE7` 写入且 `org_unit_id=3`；含无效行校验 `INVALID`、commit 被 409 `IMPORT_JOB_STATE_CONFLICT` 拒绝；不支持文件格式 422；无权限 403。
- **员工文档**：`POST /v1/employments/1014/document-files` 上传文本附件 201 → 列表可见 → `signed-download` 200 返回带 `expires/signature` 的 URL → 已认证会话访问签名 URL 200 且内容与上传一致（`DOC-SIGNED-AUTH-VERIFY.json`）→ 无签名访问 403 → 无权限员工访问 403 → 删除 200，DB `documents=0`、文件对象清理；`/v1/employments/{id}/documents` 只登记既有 `file_object_id`（契约分工，不是缺陷）。
- **通知**：模板创建 201、派发 201（无 provider 时返回 `FAILED/NO_PROVIDER_CONFIGURED`，属默认设计）、同 event_key 幂等（outbox=1、delivery=1）、投递日志/收件人站内列表可读；非法模板 422。
- **考勤**：合法规则版本（键 `late_grace_source/count_break/overtime_after_scheduled/incomplete_threshold_minutes/rounding_minutes`）发布 201；班次创建 201、给员工排班 201、同日不同班次 409 `SCHEDULE_CONFLICT`；打卡 JSON 导入 200（2 条写入 `punch_records`）；2026-11 重算任务 202 并被 worker 置 `BLOCKED/LEAVE_PERIOD_FROZEN`（已锁期间正确）；2026-12 关账 409 `TIME_FACT_PRECHECK_FAILED`（17 条 `NO_ELIGIBLE_TIME_FACTS`，前置事实不足正确拦截）；同模板重复排班为幂等重放 `replayed:true`，非缺陷。
- **公告**：完整闭环实测——管理员创建公告 #5（201 DRAFT）→ 提交 201（Case #26，task 指派 user 2）→ HR `/decision` 200 `APPROVED` → HR `/publish` 200 `PUBLISHED` → 经理列表可见（total=1）→ 经理确认回执 200 且 `notice_acknowledgements` 写入 → HR `/retract` 200 `RETRACTED`。负向：管理员作为非指派人调 `/notices/5/decision` 因强制 reason 但契约无 reason 字段返 422（**BUG-0146**）；唯一 HR_ADMIN 自建公告 #6 提交返回 409 `WORKFLOW_ASSIGNEE_UNRESOLVED`（**BUG-0108 同类未修复**）。
- **权限边界**：无角色员工读公告 403 属预期（员工无业务角色）；管理员 `as_of` 超出授权窗口 403 属预期；`demo.payroll` 自复核 409、复核人审批 403（能力保护）、独立审批人/发布人通过（SoD 正确）。

### 28.4 本轮新确认缺陷（完整登记）

#### BUG-0142（P1，F11/F14，Lifecycle / Contract）：合同续签 effect 因版本唯一键冲突失败，且错误原因被泛化

- **业务场景**：员工已有多个 `employment_terms` / `employment_contract_versions` 历史（例如入职、激活、终止后再续签），发起合同续签审批应生成新的合同版本并推进。
- **前置条件**：员工 1013（`AI_LIVE_EMP_20261215125108`）已有 `terms version=1..4`、`employment_contract_versions` 存在 `(employment_id=1013, terms_version=2/3/4)` 行；`demo.admin` 作为请求人创建合同续签 Case #2。
- **复现步骤**：
  1. `POST /v1/lifecycle/contract-renewals`（employment 1013）创建 Case #2（201）。
  2. HR `demo.hr` `POST /v1/cases/2/decisions`（`action=APPROVE`）→ 200 `application_status=APPROVED`、`effect_status=FAILED`，请求 ID `01M9WW3VG8KR5ND2VVK99XA1M3`。
  3. 管理员以幂等键 `POST /v1/effects/2/retry` → 202，attempts 增至 2，仍 `FAILED`（请求 `01M9WW9N289P5YV7JDNZMXE34J`）。
- **预期结果**：续签 effect `APPLIED`，生成新的合同版本行（`terms_version`/`document_version` 递增），Case/业务状态一致。
- **实际结果**：`effects#2` `lifecycle.contract_renew` `FAILED`、`attempts=2`、`failure_reason="Effect execution failed."`；`lifecycle_intents` 保持 `DRAFT`；没有新的合同版本行写入。正向对照：员工 2（无合同版本）Case #5 `APPLIED`；员工 1014（仅 CREATION `terms_version=1`）Case #6 `APPLIED`，排除 effect 处理器整体不可用。
- **网络/后端证据**：请求 ID 如上；`backend/storage/logs/laravel.log` 记录 `v1/cases/2/decisions` 200、三次 `v1/effects/2/retry`（422/422/202）；审计 #61 `workflow.decision.recorded`（aggregate case 2）。
- **DB 变化**：`cases#2=APPROVED/FAILED`；`effects#2=FAILED/attempts 2`；`employment_terms` 1013 仅有 v1；`employment_contract_versions#1-4` 已有 `terms_version` 1/2/3/4，唯一索引 `contract_terms_version_unique(employment_id, terms_version)` 将阻塞新插入的 `terms_version=2`。
- **根因（源码确认）**：`TermsChangeEffectHandler.php:103-120` 在 `CONTRACT_RENEW` 分支先调用 `appendTerms()`（分配新 `version`），再创建 `employment_contract_versions` 时写 `'terms_version' => $terms->version`（line 110），命中 `2026_11_23_200100_create_lifecycle_tables.php:82` 唯一键 `contract_terms_version_unique(employment_id, terms_version)`；事务回滚，effect 失败。另 `EffectExecutor.php:155-157 recordFailure()` 仅写泛化消息，丢失具体异常原因（**BUG-0116 同类可诊断性问题**）。
- **影响**：对已有版本历史（正常真实员工）发起合同续签会失败，P1 核心人力流程阻塞；失败原因不可诊断放大排查成本。
- **证据**：`evidence/2026-12-15-13b11149-live/BUG-0142-renewal-effect-failure.json`、`BUG-0142-renewal-positive-control.json`、`BUG-0142-db-and-source.json`。
- **修复建议**：合同版本的 `terms_version` 应取续签所生成的新版本，或改为唯一映射到新 `terms` 版本/独立版本号；插入前按员工历史取 max 或允许新合同版本引用相同 terms；保留原始异常 reason/details。
- **验收条件**：存在 `terms_version=1..4` 历史的员工 1013 续签时审批 200 且 `effect_status=APPLIED`；生成新合同版本行且不改写旧行；重复重试幂等不产生重复行；失败场景 `failure_reason` 包含具体业务 reason（至少可定位 `terms_version` 冲突/`TERMS_EFFECTIVE_DATE_NOT_MONOTONIC` 等）。

#### BUG-0143（P1，F12，IAM / People）：`demo.manager` 的 MANAGED 数据范围越界，可读取非下属员工

- **业务场景**：`LINE_MANAGER` 角色应按 MANAGED 数据范围只读自己管理链条下的员工；`demo.manager`（user 3，LINE_MANAGER）应只看到其管理范围内的员工。
- **前置条件**：种子为 `demo.manager` 创建了 3 条 `DEMO_APPROVER_SEED` 的 `employment_user_links`（employment 1001/1004/1005），用于审批人解析；`employment_user_links` 现有 user 3 → employment 1、1001、1004、1005。
- **复现步骤**：
  1. 登录 `demo.manager`，调用 `GET /v1/employees?as_of=2026-12-15&page=1&page_size=100`（请求 `01M9WYP5HB4Z7T4GNDC0J0HXEX`）。
  2. 调用 `GET /v1/employees/1002`（`01M9WYP5M24YQ3AH541AVRV87E`）和 `GET /v1/employees/1012`（`01M9WYP5PARWBEHHRT73AK8SEA`）。
  3. 浏览器打开 `/hr/employees?as_of=2026-12-15`，查看列表行数及详情链接。
- **预期结果**：只返回/允许打开 MANAGED 范围内的员工；非下属应被过滤或返回 404，不泄露姓名/部门/状态等。
- **实际结果**：列表 `total=15`，返回 ID `[2,3,4,5,1002,1003,1004,1005,1006,1007,1008,1009,1010,1011,1012]`，其中 1002–1012 共 11 人不是 user 3 的直属下属；`GET /v1/employees/1002` 与 `/1012` 均 200 返回员工编号与姓名；浏览器列表显示“共 15 条”且可见指向 `/hr/employees/1002..1012` 的详情链接。
- **DB/运行时证据**：`employment_user_links` user 3 = `[1, 1001, 1004, 1005]`（`DEMO_SEED` + 3 条 `DEMO_APPROVER_SEED`）；`EloquentPersonEmploymentDirectory::managerEmploymentIds(3, 2026-12-15)` 返回 `[2,3,4,5,1002,1003,1004,1005,1006,1007,1008,1009,1010,1011,1012]`；员工 1002 的 manager assignment 指向 1001 的 assignment id 9，1005→1006/1007/1012 形成级联。`employment_user_links` 是“账号-员工关联”而非主管链权威关系，却被用来推导 MANAGED 范围。
- **根因（源码确认）**：`EloquentPersonEmploymentDirectory::managerEmploymentIds()`（第 35–62 行）先取 `employmentIdsForUser()` 的全部关联任职（含审批人种子链接），再展开这些任职的 `manager_assignment_id` 下属，把所有链接任职的树合并为 MANAGED 集合；`CapabilityAuthorizer::constrainForGrant()`（第 542 行起）把该集合作为 `people.employee.read` 的行级范围。`SeedDemoApproversCommand.php:127` 为 demo.manager 插入 3 条 `DEMO_APPROVER_SEED` 链接放大问题。
- **影响**：经理可读非下属员工档案（PII/组织信息泄露），属数据隔离/越权读取，影响员工列表、详情，以及依赖同一 MANAGED 集合的绩效/考勤/差旅/公告等模块；P1。
- **证据**：`evidence/2026-12-15-13b11149-live/BUG-0143-manager-scope.json`、`BUG-manager-scope-runtime.txt`；浏览器交互记录。
- **修复建议**：将“审批人解析链接”与 MANAGED 主管范围解耦；`managerEmploymentIds` 只沿 `assignments.manager_assignment_id` 的“本账号对应任职”推导，不应把 `DEMO_APPROVER_SEED` 链接视为管理树根；审批人解析使用单独的服务/角色，不改变数据范围；验证跨模块所有 MANAGED 约束。
- **验收条件**：`demo.manager` 员工列表仅含直属管理范围内员工（不含 1002–1012）；直接访问非下属 `/v1/employees/{id}` 返回 404/403；经理的请假/考勤/绩效/差旅/公告等 MANAGED 列表不泄露非下属；管理员/HR 范围不受影响；浏览器列表与 API 结果一致。

#### BUG-0144（P2，F09/F11，Talent / Recruitment）：重复招聘需求编号未捕获唯一键冲突，返回 500

- **业务场景**：招聘需求编号公司内唯一，重复创建应返回业务冲突 409/422。
- **复现步骤**：以 `demo.admin` POST `/v1/recruitment/requisitions`，body `org_unit_id=3, requisition_no=AI_DUP_RETEST_20261215, title=AI重复编号证据复现, headcount=1`。
- **预期**：409/422（重复 `requisition_no`），不产生新行。
- **实际**：HTTP 500 `INTERNAL`，响应 `An unexpected error occurred.`，请求 ID `01M9WYEBA75TENHYXF1M547BEW`；数据库无重复行（原有需求 #3 不变）；`requisition_no` 唯一索引 `recruitment_requisitions_requisition_no_unique` 报 SQLSTATE 23000/1062。
- **根因（源码确认）**：`RecruitmentService::createRequisition()`（`backend/app/Modules/Talent/Services/RecruitmentService.php:47-72`）直接 `Requisition::query()->create()`，未捕获 `UniqueConstraintViolationException` 并转成 `ConflictException`；OpenAPI 已为 POST `/v1/recruitment/requisitions` 列出 409 业务响应。
- **影响**：客户端收到 500 而非可处理冲突；前端无法给出“编号已存在”的明确提示，且异常污染运行日志；P2。
- **证据**：`evidence/2026-12-15-13b11149-live/BUG-0144-duplicate-requisition-500.json`、`batch7`/`batch8` 记录（真实请求 ID `01M9WXASBV2GYVHJZZTQXM08V`、`01M9WXBNC8K98K8N4QGTXAFSVN`）。
- **修复建议**：在 `createRequisition()` 捕获唯一键异常并抛出 `ConflictException`，带 `reason=REQUISITION_NO_DUPLICATE` 与字段错误；或事务前做存在性检查并保留数据库唯一约束兜底并发。
- **验收条件**：重复编号返回 409/422 且响应含明确字段/原因，数据库仍 1 行；并发提交不产生 500；合法创建与非重复校验保持通过。

#### BUG-0145（P2，F11/F12，Time / Overtime）：加班专用审批端点对所有内置角色不可用，无法从该入口完成审批

- **业务场景**：加班申请专用审批入口 `POST /v1/time/overtime/requests/{id}/approve` 是前端 `OvertimeWorkspacePage.vue` 调用的端点，应允许被指派经理或获授权角色对 SUBMITTED 申请审批。
- **前置条件**：`demo.admin` 创建新加班申请 #2（employment 2，2026-12-21，90 分钟，201），生成 Case #25 和待审批任务；`overtime_requests#2` 为 `SUBMITTED`；`time.overtime.manage` 仅有 HR_ADMIN/HR_SPECIALIST/ATTENDANCE_SPECIALIST 持有，其中 HR_ADMIN 为 COMPANY 锚点，LINE_MANAGER 无该能力。
- **复现步骤与结果**：
  1. `demo.hr`（HR_ADMIN，COMPANY `time.overtime.manage`）POST `/v1/time/overtime/requests/2/approve`（`decision=APPROVE`）→ **404 `NOT_FOUND`**（请求 `01M9WYGQ8JP4KF1FAJG3FCG2R1`）。
  2. `demo.manager`（Case #25 指派审批人，仅有 `time.overtime.confirm` MANAGED）POST 同端点 → **403 `CAPABILITY_DENIED`**、`capability=time.overtime.manage`、`anchor_type=SELF`（请求 `01M9WYGQBNG6B7TQ89MTDKZVD1`）。
  3. `demo.admin`（通配符/管理员）POST 同端点（含 `reason`）→ **422** `An admin override requires a reason of at least 10 characters.`（请求 `01M9WYGQD6YRK1N6X67MSP21PQ`）；接口请求体只校验 `decision`、`comment`，无法传 `reason`。
  4. DB：`overtime_requests#2` 仍 `SUBMITTED`、`confirmed_minutes=NULL`、`overtime_record_id=NULL`；Case #25 仍 `SUBMITTED/NONE`，无任何写入。
- **预期结果**：被指派经理或具备相应锚点的授权角色可完成审批，驱动 Case / 业务状态一致推进；管理员覆核入口应有可传入 reason 的契约字段。
- **实际结果**：三个角色分别 404/403/422，前端专用按钮无法完成审批；只有通用 `POST /v1/cases/25/decisions`（经理作为 task assignee）可 200 `APPROVED/APPLIED`，但它不是 `OvertimeWorkspacePage` 调用的端点。
- **根因（源码确认）**：
  - `routes/api.php:835-838` 路由只写 `capability:time.overtime.manage`，`RequireCapability` 默认 `anchorType=SELF`，因此 HR 的 COMPANY 授权和 manager 的 MANAGED 授权均在锚点层不匹配；
  - `OvertimeRequestController.php:163-190 approve()` 内 `CommandDefinition` 使用 `anchor: AnchorType::MANAGED` + `capability: 'time.overtime.manage'`，与路由 SELF 声明不一致，且任务实际指派人 manager 没有该 capability；
  - `DecisionService.php:280-288` 强制 admin override 时 `reason` ≥10 字符，但 `approve()` validate 只收 `decision/comment`，OpenAPI `timeOvertimeRequestsApprove.requestBody` 也不含 reason。
- **影响**：加班审批专用入口实际不可用；前端加班页“审批”按钮点击只会得到 404/403/422，审批只能绕行通用 Case 页面；P2（功能入口/契约与权限不一致）。
- **证据**：`evidence/2026-12-15-13b11149-live/BUG-0145-overtime-approve-unreachable.json`、`batch4`/`batch6`/`batch7` 记录、源码行号与 OpenAPI 契约。
- **修复建议**：统一路由与控制器 capability/anchor（建议 `time.overtime.confirm` + MANAGED，由任务指派人或被授权 HR 行使，或新增明确审批能力）；在控制器/命令层支持 admin override 的 `reason` 并在 OpenAPI 补字段；确保 manager/HR/admin 路径均有唯一明确语义并通过测试。
- **验收条件**：Case #25 待审批时，被指派经理调用专用 `/approve` 200 并触发 `time.overtime.apply`（或明确业务状态推进）；HR/管理员按授权/覆核规则可操作但不越权；不存在 id 404、非指派人 404、已决申请 409；请求/响应与 OpenAPI 一致。

#### BUG-0146（P2，F09/F11，Engagement / Notice）：管理员非指派人无法在公告决策接口提供 override reason，导致审批无法覆核

- **业务场景**：公告需 HR_ADMIN 审批；当管理员（非指派审批人）需要履行管理员覆核职责时，`POST /v1/engagement/notices/{notice}/decision` 应能携带并校验必要 reason。
- **复现步骤**：
  1. 管理员创建公告 #5 并 `/submit` 201 → `PENDING_APPROVAL`，生成 Case #26，`workflow_tasks` 指派 HR_ADMIN user 2。
  2. 管理员（非指派审批人）调用 `POST /v1/engagement/notices/5/decision`，body 含 `{action:"APPROVE", comment:"...", reason:"AI管理员越权覆核充足理由超过十字", business_date:"2026-12-15"}` → **422** `An admin override requires a reason of at least 10 characters.`（请求 `01M9WYRC7GXD2PYFVS9NGB0EFM`）。
- **预期结果**：管理员覆核时接口接受 `reason`（OpenAPI/控制器包含该字段）并通过 200 完成决策，或明确返回事先声明的非覆核语义。
- **实际结果**：`NoticeGovernanceController::decision()` 仅验证 `action/comment/business_date`，请求体中的 `reason` 被丢弃；下层 `DecisionService.php:280-288` 在管理员非指派人路径检查 `$reason` 长度 ≥10，永远无法通过；管理员无法用该接口完成覆核，只能依赖被指派的 HR 审批。
- **根因（源码确认）**：控制器未接收/透传 `reason`；`NoticeApprovalWorkflowAdapter::decide()` 也未保存/传递 reason；OpenAPI `engagementNoticesDecision.requestBody` 只有 `action/comment/business_date`，与下层管理员覆核 reason 要求不一致。
- **影响**：管理员对公告审批的覆核能力不可用，职责分离/应急审批设计缺口；P2。
- **证据**：`evidence/2026-12-15-13b11149-live/batch14-notice-lifecycle.json`（`N11-ADMIN-OVERRIDE`）、`NoticeGovernanceController.php:78-108`、`DecisionService.php:280-288`、`NoticeApprovalWorkflowAdapter.php:82-110`、OpenAPI 契约。
- **修复建议**：在公告决策控制器 validate、适配器、OpenAPI 中增加可选 `reason` 并透传到 `DecisionService::decide()`；非管理员/指派路径保持忽略；补充 admin override 正向与缺 reason 422 测试。
- **验收条件**：管理员非指派人带 ≥10 字 `reason` 决策返回 200 且 Case/公告状态正确、审计含 override 依据；缺 reason 返回 422；被指派 HR 正常路径不受影响。

### 28.5 历史缺陷在本基线的复现/未闭环记录（不新开编号）

| 历史编号 | 等级/模块 | 本轮复现与状态 |
|---|---|---|
| **BUG-0108**（P2，Workflow） | 唯一 HR_ADMIN 自审批死锁 | **仍复现（未修复）**：`demo.hr`（唯一 HR_ADMIN）创建公告 #6 后 `POST /v1/engagement/notices/6/submit` → **409 `WORKFLOW_ASSIGNEE_UNRESOLVED`**（请求 `01M9WYREFJ1T6JQHPZVE8C7HQB`），公告保持 `DRAFT`、无审批 Case；管理员创建公告则可提交并由 HR 审批。同一根因：`hr_review` 节点 `ROLE=HR_ADMIN` 指派给唯一 HR 本人，而自审批被排除且无兜底/改派。影响面限单 HR 环境。 |
| **BUG-0116**（P3，Workflow/Effect 可诊断性） | effect 失败原因不可诊断 | **仍复现**：本轮 `effects#2`（BUG-0142）与 `effects#14`（调薪日期冲突，见 batch7）`failure_reason` 均为泛化 `Effect execution failed.`，调用方无法从记录区分唯一键冲突、`TERMS_EFFECTIVE_DATE_NOT_MONOTONIC`、`PROBATION_MAX_EXCEEDED` 等具体原因。 |
| **BUG-0138**（P3，部署/配置） | 干净部署法定薪资参数缺失 | **仍存在**：新基线初始 `statutory_parameters=0`；本轮通过真实 API 写入 2026 年合成 10 行演示参数后薪资 2026-11 全链路才可锁定/计算/发布/发放/关账（详见 §28.3）。属部署/环境前置缺口。 |
| **BUG-0111 关联** | 加班审批业务状态不推进 | **部分修复**：`SeedWorkflowTemplatesCommand` 已给 `overtime.request` 配置真实 `time.overtime.apply`，经理通用 Case 审批可推进 `overtime_requests#1 → CONFIRMED/记录/结算`；但专用审批入口仍不可用（新 BUG-0145）。历史 BUG-0111 不重复编号。 |
| **BUG-0136 / BUG-0140** | 已撤销请假阻断薪资 / 阻断批次 allowed_actions 缺 cancel | **本轮未完成回归**：本轮 2026-12 薪资未重跑阻断场景，2026-12 关账仅验证 409 `TIME_FACT_PRECHECK_FAILED`（17 条无事实，正确前置拦截）；不把历史状态写成 PASS，列为未覆盖/待复验（见 §28.8）。 |
| **BUG-0129/0130/0131/0132/0139/0141** | 上一轮 §27 修复项 | 本轮实测：0129 详情/时间线/归档 200、0130 合同创建/台账/详情/导出 200 且不假 404、0131 同日再归档通过、0132 HR 详情无写按钮、0139 HR 续签审批不再 403（但效果失败归于 BUG-0142）、0141 差旅默认视图语义 422/200 正确；详细见 §28.3。 |

### 28.6 细粒度测试结果与 FAIL 归因（汇总）

**断言统计（本轮 16 个含 results 的 JSON）**：376 条断言，**297 PASS / 79 FAIL**；另有 32 页面巡检、7 详情页巡检与 Playwright MCP 交互式浏览器证据不计入断言 PASS/FAIL。

| 证据文件 | 断言数 | PASS | FAIL | 归因摘要 |
|---|---:|---:|---:|---|
| `batch1-results.json` / `batch1-roles.json` | 17 / 16 | 17 / 16 | 0 / 0 | 认证/匿名/会话/角色矩阵/安全边界通过 |
| `module-payroll-nov-full.json` | 30 | 26 | 4 | 2026-11 薪资全链路通过；4 FAIL 为测试断言字段（publish/mark-paid 响应缺可选字段、Case 查询口径、SoD 403 预期），非业务阻断 |
| `batch2-org-people-iam-contracts.json` | 101 | 89 | 12 | 多数为脚本缺幂等键/旧表名/429 登录限流/旧缺陷复现；关键 0129/0130/0131/0132 回归通过 |
| `batch3-retest.json` | 7 | 3 | 4 | 岗位/合同状态机业务保护（带编制岗位编辑 409、DRAFT 修订 409）；非缺陷 |
| `batch4-time-notice-benefits-report-training.json` | 49 | 34 | 15 | 请假/差旅/培训/报表/福利/公告主路径通过；FAIL 含旧表名、公告管理员 override（BUG-0146）、单 HR 提交（BUG-0108）、报表白名单校验（正确拒绝）、无角色员工公告 403（预期） |
| `batch5-retest-extra.json` | 19 | 9 | 10 | 多为脚本用了过时字段/权限/查询参数；正常公告/报表/差旅与 BUG-0141 回归通过 |
| `batch6-retest-hr-notice-ot-report.json` | 14 | 8 | 6 | 公告 HR 自提交 409（BUG-0108）、加班专用审批 404（BUG-0145）、报表下载无 token 404；其余通过 |
| `batch7-ot-recruit-perf-lifecycle.json` | 36 | 29 | 7 | 政策/确认/结算/绩效/调岗通过；招聘未审批时 409/422 为正确状态机；重复编号 500（BUG-0144）；转正/调薪日期非法导致 effect FAILED（业务规则/可诊断性） |
| `batch8-retest-recruit-prob-salary.json` | 11 | 4 | 7 | 合法转正/调薪与员工 3 调薪 APPLIED 通过；招聘 Case 14 为不存在（正确 404/后续 Case 16 通过）；重复编号 500（BUG-0144） |
| `batch9-recruit-flow.json` | 7 | 7 | 0 | 招聘需求→开口→投递→面试→Offer→审批→接受闭环通过 |
| `batch10-imports-docs-notif-attendance-iam-ui.json` | 31 | 25 | 6 | 导入缺幂等键 422、文档缺失路由、考勤规则键名错误、打卡旧表名、排班同模板幂等 201 误判；核心功能复测通过，7 详情页巡检通过 |
| `batch11-final-retests.json` | 11 | 8 | 3 | 导入 org 编码写错/含无效行 commit 409（正确）、文档端点契约（登记已有文件，正确 422）；考勤规则/班次/排班冲突/打卡/字段策略/关账预检通过 |
| `batch12-final-fix.json` | 4 | 2 | 2 | 导入含无效行 INVALID + commit 409 正确、文档 `/documents` 需 `file_object_id` 契约正确；有效导入与附件用 batch13 通过 |
| `batch13-valid-import-doc.json` | 11 | 10 | 1 | 全有效导入 SUCCEEDED、附件上传/列表/签名/下载/权限/删除通过；未认证签名 URL 401 属于正确保护，另作 `DOC-SIGNED-AUTH-VERIFY` 通过 |
| `batch14-notice-lifecycle.json` | 12 | 10 | 2 | 公告完整闭环通过；公告 DB 列名用错（`published_at` 应为 `publish_at`，已由 `notices` 查询确认 PUBLISHED/RETRACTED）与 HR 自提交 409（BUG-0108），管理员 override 422（BUG-0146）单列 |

> 注：断言层 79 FAIL 中，已确认直接指向本轮新缺陷的主要是 BUG-0142、BUG-0143、BUG-0144、BUG-0145、BUG-0146；其余为历史缺陷复现、业务正确拒绝或测试脚本问题，不重复计缺陷。避免把 `FAIL` 数当作缺陷数。

### 28.7 Playwright MCP 与页面巡检实测记录

**Batch1 自动页面巡检**：32 个注册页面路由（`batch1-pages.json`）均加载成功，Console 无 error、无异常 HTTP；6/7 个详情路由因测试数据后补，`batch10` 对 7 个详情路由（合同/薪资批次/候选人/Workflow Case/绩效周期/员工详情/异动）真实浏览器加载均无 Console/HTTP 错误（`DETAIL-PAGES-UI` PASS）。

**Playwright MCP 交互式实测（真实浏览器，独立于 Node 脚本）**：
1. 管理员（`demo.admin`）会话：
   - `/system/users` 初始加载 7 个账号；在搜索框输入 `demo.hr` 点“查询”，列表变为“共 1 个账号”且仅显示 demo.hr 行；点“重置”恢复 9 个账号（含本轮测试账号）。
   - 点“新增用户”打开弹窗；未填任何字段点“保存”，三个必填项均标 `invalid` 并显示“请输入用户名”“请输入显示名称”“初始密码至少 12 位”，未发起写请求。
   - 取消弹窗；点 demo.hr 行“权限预览”打开对话框：显示角色 `HR_ADMIN`、有效期 2026-12-15 至 2027-12-15、有效页面 30、有效能力 137 项/140 条授权、数据范围“指定案例、本公司、仅本人”；并显示 system-users 等页面“角色未授予该页面”。
   - 账户菜单→退出登录弹出二次确认“确定要退出当前登录吗？未保存的输入将丢失。”→点“退出”返回 `/login`。
2. `demo.hr` 会话：
   - 登录成功落在 `/dashboard`；直接导航 `/system/users` 被前端页面守卫重定向 `/forbidden?from=/system/users&reason=PAGE_NOT_GRANTED`，页面标题“无权访问 · HRMS”，菜单中不显示用户管理/角色管理/页面权限/日志审计入口；Console 0 error、Network 无 4xx/5xx。
   - 访问 `/hr/employees/1013?as_of=2026-12-15`：完成加载（无 Console/HTTP 错误），页面显示员工摘要但**没有任何“编辑/发起异动/归档/恢复”按钮**（BUG-0132 回归通过）。
3. `demo.manager` 会话：
   - 登录后访问 `/hr/employees?as_of=2026-12-15`：列表显示“共 15 条”，包含 DEMO-0002/3/5/6、E002–E012，并能看到 `/hr/employees/1002` 等非下属详情链接（**BUG-0143 UI 侧实证**）。
   - 备注：更早的 MCP 会话因浏览器会话过期返回 `/v1/me` 401 和页面提示“登录状态已失效，请重新登录后继续。”，随后重新登录复测；该 401 是正确会话过期行为，不计缺陷。
4. 权限/UI 一致性：管理员完整菜单和行为符合 SUPER_ADMIN；HR 的只读页面与能力投影只读限制一致；无角色 demo.employee 无业务页面且请求 403。

### 28.8 未覆盖/未闭环与残余风险（诚实声明）

- **未回归验证**：BUG-0136（2026-12 薪资对已撤销请假仍阻断）未重跑；BUG-0140（阻断批次 `allowed_actions` 缺 cancel）未重跑；历史 BUG-0124（公告定时发布调度）、BUG-0087（报表 `rows/subtitle` 契约字段）等本轮未完整复测，不写 PASS。
- **前置数据阻塞**：2026-12 薪资因本轮未创建完整 12 月考勤/事实且 2026-12 已被时间锁，关账仅能验证 409 预检（17 条 `NO_ELIGIBLE_TIME_FACTS`）；不能据此宣称 12 月薪资闭环通过。
- **未逐项覆盖**：452 个路由/210 个页面动作未逐条在浏览器点击；210 页面动作仅对关键路径进行 API/浏览器验证，未对每个列筛选、排序、空态和所有按钮做穷尽交互；未执行并发/大数据量/移动端/可访问性/外部真实 IdP、银行、税务、邮件通道测试（按要求不伪造外部集成）。
- **测试数据残留**：本轮创建的数据均使用 `AI_`/`AI_LIVE_`/`AI_IMP` 等前缀且未清理，详见 §28.9；未用 SQL 删除或改库。审计/审批/effect 历史全部保留用于追溯。
- **报告结论**：基于真实证据，当前版本仍 **NOT ACCEPTED**；需修复 BUG-0142、BUG-0143（P1）及 BUG-0144、BUG-0145、BUG-0146、历史 BUG-0108/BUG-0116/BUG-0138 等后再复测。

### 28.9 本轮测试数据与清理边界

- 本轮所有测试数据使用合成前缀 `AI_` / `AI_LIVE_` / `AI_IMP` / `AI_RPT_` / `AI_TRN_` / `AI_REQ_` / `AI_NTF_` 等，不含真实个人信息；测试凭据仅从环境注入，未写入报告或证据。
- 主要新建/变更对象：
  - **IAM/组织**：测试用户 id 8 `ai_live_user_20261215125108`、id 9 `hr_cannot_20261215125108`（均曾撤销角色/停用复启）；部门 108 `AI_LIVE_DEPT_20261215125108`；岗位 1 `AI_LIVE_POS_20261215125108`、岗位 2 `AI_IMP4_20261215LIVE7`（导入）。
  - **员工/合同**：员工 1013 `AI_LIVE_EMP_20261215125108`（TERMINATED）、1014 `AI_REHIRE_20261215125108`（PROBATION）；合同 #1/#2/#3 草稿/终止；模板 #1。
  - **薪资**：10 行合成法定参数（2026 年，`LIVE-2026-V1`）、薪资项目/方案各 1、2026-11 批次 #1（CLOSED/PUBLISHED/REGISTERED），18 条工资条。
  - **Case/Time**：Case #1 ONBOARDING、#2 CONTRACT_RENEW FAILED（BUG-0142）、#3 OFFBOARD、#4 REHIRE、#5/#6 CONTRACT_RENEW、#7/#8/#9/#10/#11/#12/#15、#16 REQUISITION_APPROVAL、#17/#19/#20/#21/#22/#23/#24/#25/#26；加班申请 #1（CONFIRMED/TIMEOFF 结算）、#2（SUBMITTED，BUG-0145 样本）；出差 #1 及费用 1 条；公告 #1–#6（#4/#5 RETRACTED、#6 DRAFT 单 HR 样本）。
  - **招聘/培训/绩效/福利/报表/导入/文档**：招聘需求 #1/#3、开口 #1、候选人 #1、申请 #1、面试 #1、Offer #1（ACCEPTED，Case #23/24）；培训课程/项目/场次/报名（COMPLETED/PASS/95）；绩效周期/指标/评价/发布；福利方案/参保/交易；报表定义 `AI_RPT_20261215R3`、导出任务 #1/#2；导入任务 #1–#3（INVALID/INVALID/SUCCEEDED）；文档测试对象均上传后已通过 API 删除（DB `documents=0`）。
  - **通知/考勤/审计**：通知模板 `AI_NTF_*` 与派发记录；班次模板 #2、排班、打卡记录 `punch_records` 2 条、考勤规则版本 1、重算任务 #1（BLOCKED/LEAVE_PERIOD_FROZEN）；本轮审计/安全事件 262+ 条。
- **清理状态**：未清理。清理需按 `AI_*` 前缀逐对象确认无下游依赖后通过受保护 API/受控流程执行；不得用直接 SQL 删除历史/审计/权限快照。初始 18 名演示员工与 7 个演示账号基线未受影响。

### 28.10 最终反向审计与结论

**反向审计（逐层对照）**：
- **环境**：`/v1/meta` 返回 `13b11149...`，7 容器 healthy；工作区无业务代码修改（`git status --short` 仅 `docs/testing/evidence/2026-12-15-13b11149-live/`）；所有写入均经真实 API 或 UI。
- **认证/授权边界**：匿名路由 401 全覆盖、无泄露；7 角色登录与权限投影实测；CSRF/幂等/限流/SoD/自审批/窗口边界正确拒绝；但 **BUG-0143** 证明 MANAGED 数据隔离被种子链接放大，经理可读非下属员工（P1）；**BUG-0145** 证明加班专用审批端点对 HR/manager/admin 分别 404/403/422，前端真实调用该端点不可用；**BUG-0146** 证明管理员公告 override 因无 reason 入参而 422；**BUG-0108** 单 HR 自提交仍 409。
- **业务闭环**：2026-11 薪资全链路 14/14（26/30 断言中 4 条为脚本可选字段/口径问题）通过；招聘完整闭环 7/7；公告完整闭环（创建→提交→HR 审批→发布→经理确认→撤回）通过；文档上传/签名下载/权限/删除通过；导入有效/无效/错误下载通过；考勤规则/班次/排班冲突/打卡/重算/关账预检通过；绩效/培训/福利/差旅/加班通用审批通过。
- **缺陷真实性**：BUG-0142（合同续签唯一键冲突 + 原因丢失，P1）、BUG-0143（MANAGED 越权，P1）、BUG-0144（重复需求 500，P2）、BUG-0145（加班专用审批不可达，P2）、BUG-0146（公告管理员 override 无 reason，P2）均有请求 ID、HTTP 状态、DB 行与源码位置；历史 BUG-0108/0116/0138 复现均有新证据。
- **统计自洽**：本轮 376 断言 = 297 PASS + 79 FAIL（脚本/业务/历史缺陷归一归类见 §28.6）；未把 HTTP 200 当业务通过，未把脚本错误计为产品缺陷；未执行项明确列为未覆盖或 BLOCKED。

**最终结论：NOT ACCEPTED（不予验收）**。

当前基线 `13b11149+ab66767b` 上未通过验收：存在 **2 个 P1（BUG-0142 合同续签 effect 版本唯一键冲突失败、BUG-0143 经理 MANAGED 数据范围越权）** 和 **3 个新 P2（BUG-0144 重复招聘需求 500、BUG-0145 加班专用审批端点不可用、BUG-0146 公告管理员 override 缺 reason）**，以及仍复现的历史缺陷（BUG-0108 单 HR 自提交死锁、BUG-0116 effect 失败原因不可诊断、BUG-0138 部署法定参数缺口）。修复 P1/P2 并复测对应主链路后方可重新提交验收。
