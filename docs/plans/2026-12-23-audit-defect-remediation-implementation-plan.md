# Implementation Plan

> **For agentic workers:** 获批后使用 `/superpowers` 的 `executing-plans` 技能按 Step 顺序执行。本计划不授权并行代理、commit、push 或生产部署。每个 Step 的复选框分别记录 RED、最小实现、GREEN 和闭环证据。

**Feature:** FactoryHR R62 已复现缺陷修复与 P1 下游闭环。

**Status:** `PLAN REVIEW — SELF-REVIEWED (2nd PASS) — WAITING FOR APPROVAL`。Coding 尚未开始。

**Date:** 2026-12-23（Asia/Singapore），两轮自检修订。

**Goal:** 解决已确认的 14 项复现缺陷及 BUG-0184、BUG-0186 尚缺的闭环，修复最小真实根因，不扩大为全量 52 项重做。

**Architecture:** 保持模块化单体、单写者、Contracts、CommandRunner、ProjectionResponder 和单一授权链。在 owning service 补齐校验；只为既有重复/多条写入路径共享的小不变量复用现有能力或本域私有 helper。跨模块只依赖 Contracts，不引入第二套权限、IAM 或页面目录。

**Tech Stack:** PHP 8.4（运行时）/ `laravel/framework ^13.17`、PHPUnit 12、Vue 3.5、TypeScript 5.9、Pinia、Element Plus 2.14、现有 Laravel scheduler 与 Redis queue（`retry_after=180s`）。

**Sources:**
- 用户已确认的 Mini Plan 与本会话 Impact Map（最高需求依据）；
- `docs/testing/后台管理系统全量测试与缺陷审计报告.md` §B 索引、§37.16（BUG-0183）、§37.23（BUG-0188）、§37.24–37.26（BUG-0189–0191）、§37.29–37.33（BUG-0194/0195/0196/0199）、§37.51–37.55（BUG-0215）、§37.60–37.61（BUG-0170/0187）、§37.68（R62 部署证据）；
- `AGENTS.md`、`backend/AGENTS.md`、ADR-0003（四条时间线、半开有效区间）、ADR-0034（单公司时区）、`docs/FactoryHR_V2.4_需求与技术设计说明书.md` 与 M03 / M14 / M17 模块计划。

**Code baseline:** `9a00e139471dc53a190f1e2050d2050f581815f6`。部署缺陷基线为 `71d143388c44785fed26bb48f38e2fbfd7623382`；`9a00e139` 相对 `71d14338` 只提交审计报告与 evidence，业务源码一致。自检时 `git status --short` 仅有本计划未跟踪，无他人未提交改动。

## Global Constraints

- 未经用户批准本计划，不得修改业务代码、测试、迁移、OpenAPI、生成物或共享环境数据。
- Coding 顺序严格按 Step 1 → 12；单步内部先红测再最小实现。失败、未执行分别为 FAIL、NOT RUN，绝不推断 PASS。
- 只修改 Target 及第 4 节列出的范围；额外文件、接口变化、数据语义变化或原方案不可执行时先停，填第 6 节并等待确认。
- Coding 过程不为记录而频繁往返文档；每个 Step 完成后输出用户要求的简短 Step Completed 信息，Coding 全部结束后按 `git diff` / `git status` 一次回填第 4 节并写第 7 节日志。额外文件未获批准不得靠事后补记合法化。
- 每张表一个 owning module；跨模块通过 `Contracts` 或 Shared 端口，禁止跨域 Model / Service 引用和 raw DB 写入。新表必须同步 `ModuleBoundaryScanner::TABLE_OWNERS` 和 `docs/01-architecture.md` 所有权表。
- 新迁移不得包含 `tenant_id` / `legal_entity_id`（`SingleCompanyMigrationTest` 对所有表强制检查）。
- 每个 `/v1` 路由有 capability guard，并同步 OpenAPI `x-capability`、route disposition / action 登记、`endpoint_matrix.php` 和生成物；不手工改 generated 输出。
- 金额整数分，费率十进制字符串且不用 PHP 浮点；不修改工资公式、工资发布状态机或工作流状态机。
- UTC 存时间戳；业务日期经 `CompanyBusinessDate` / `Clock` 取得公司时区日期。ADR-0003 的有效区间统一为 `[from, to)`，不在 `AsOfQuery` 另造闭区间谓词。
- 测试只用合成名称/假标识；不改冻结审计报告历史正文或旧证据目录。新证据写独立目录并脱敏（无 Cookie、CSRF、密码、token）。
- 不执行 commit / push，不重置共享数据库、不删除历史异常交易/考试/退役/审计记录。

---

## 1. Goal

### 1.1 修改目标与根因对应

| 缺陷 | 已确认根因（非推测） | 最小修复归属 |
| --- | --- | --- |
| BUG-0184（P1 部分闭环） | 交易写入已按人×方案×月查重，BenefitPayrollInputService 已按方案选最新版本；但历史重复输入只做了输入服务断言，未跑完整工资计算/快照/工资条 | 优先补真实下游验证；若无失败不改算法 |
| BUG-0186（P1 部分闭环） | 选人用 IDENTITY + WORKFLOW_APPROVER 关联，资格服务用只含 IDENTITY 的 PersonEmploymentDirectory，纯审批人关联被当 management-only 放行 | 补审批资格专用关联目录；休假读取显式传业务日；不动 IAM identity 语义 |
| BUG-0196 | `normalizeRate` 正则允许 `1.x`，缺 `<= 1.000000` | BenefitService::normalizeRate 精确 Decimal 比较 |
| BUG-0199 | 手动参保未比较参保与方案区间，整段在方案前仍落库并出月费 | createEnrollment 校验参保与方案有效窗口；交易同样拒绝方案外月份 |
| BUG-0187 | 交易只查重复不查参保 `effective_from/effective_to` | createTransaction 校验月份与参保/方案有效区间相交，复用区间语义 |
| BUG-0189 | 考试 `session_id=null` 时不比对 `exam.course_id` 与报名场次 `course_id`；complete 取该 enrollment 最新任意 attempt | submit 强制场次/课程归属；complete 仅采用归属匹配的已发布考试尝试 |
| BUG-0190 | checkin 只查报名行存在，取消报名仍能新增签到并进入档案计数 | checkin 对新建签到要求 ENROLLED/ATTENDED，保留已有签到的原签退语义 |
| BUG-0191 | enroll 只锁场次/查容量，未拒绝 COMPLETED/CANCELLED 场次 | enroll 对新建报名要求 SCHEDULED；既有记录幂等 replay 保持原语义 |
| BUG-0194（报告 §B 与 R62 口径：直接任职） | AssignmentService 已查日期覆盖，漏查 org `status==ACTIVE` | People 的 `AssignmentService::open` 调用共享内部宿主校验器（含 ACTIVE） |
| BUG-0195（报告 §B 与 R62 口径：借调；§37.29 正文编号相反，以 §B/R62 为准） | SecondmentService + PeopleEmploymentWriterService 路径既不查宿主 ACTIVE，也不查宿主覆盖借调全区间 | People writer 调用同一内部宿主校验器，SecondmentService 写路径自动受约束（同事务回滚） |
| BUG-0177 | 详情 allowed_actions 传 stored status，不看过期事实；执行层已拒绝过期合同 | EmploymentContractController::show 按同一 asOf 的 isExpired 过滤 amend/terminate |
| BUG-0180 | publishTemplate 只锁目标 draft、只查 DRAFT，直接归档高版本 | 同 code 固定顺序加锁，比较曾发布最高版本，低版本拒绝在归档之前 |
| BUG-0170 | 实际路由走 Funnel candidates：全量 get，projection 伪装 page=1；非法分页未 422；前端固定页码与本地 length | Funnel Controller 验证 page/page_size，Service SQL count + forPage；页面保存服务端分页状态 |
| BUG-0215 | 借调、请假（self/all）、福利方案、培训场次、培训报名接收 as_of 但不过滤，各自断点不同 | 六条分支各自在 owning query 补谓词，count/分页前过滤；同步前端显式日期与消费调用方 |
| BUG-0183 | `effective_from` 可空且只写 audit metadata，立即设 superseded_at=now | 契约必填校验 + 独立退役生效业务日期字段，读时按公司日判断，保留版本时间线 |
| BUG-0188 | subscription 有 next_run_at 与 due 索引，但无 schedule 注册、due 消费者、执行记录和运行回写 | 注册 due command → 队列 job → 再授权与报表运行 → 通知/状态可观察闭环 |

### 1.2 不包含

- 不重新审计或宣称关闭全部 52 项；BUG-0185、BUG-0211 保持 NOT RUN；招聘申请 PENDING_APPROVAL→CLOSED 仍只作观察项。
- 不重做 BUG-0168、BUG-0209，只跑相关回归。
- 不修改工资算法、费率按天折算、已发布工资、审批状态机、旧异常历史数据。
- 不恢复 V2.5 已退役的员工自助业务门户、不新增 SELF 业务授权或第二套授权路径。
- 不做未确认的 `as_of` 端点全面扫描/统一重构，也不实现培训状态的双时态历史回放。
- 不做附件邮件/文件订阅、不绕过 `reporting.export`、不公开无授权下载。报表订阅交付采用标识通知 + 收件人实时受权查看（见 1.4）。
- 不改共享 DataTable、Element Plus 组件内部、全局导航或无关页面；除明确列出的消费适配外不改其他前端页面。

### 1.3 成功标准

- 14 项缺陷有能先失败的正向/负向回归；拒绝路径无对应业务行、审计发布或 outbox 写入。
- BUG-0184 的真实 lockInputs→calculate→payslip/employer cost 中，历史重复版本只计一次，不同方案与冲正仍符合现有契约。
- BUG-0186 真实 WORKFLOW_APPROVER 关联在批准休假覆盖案例业务日时不能决策（409 `ASSIGNEE_INELIGIBLE`，decisions 不增），休假结束后恢复，合法 admin override 与原审计保持；IAM `employmentIdsForUser` 仍只返回 IDENTITY。
- 福利超 100% 费率、方案外参保、方案/参保区间外月份均被服务端拒绝，合法区间与参考接口/导入一致。
- 跨课程考试、取消后新签到、终态场次新报名返回明确 409，且不写 attempt/checkin/enrollment；既有同键幂等与合法流程不变。
- 直接任职与借调均拒绝非 ACTIVE 或未覆盖整个区间的宿主；合同 API 的过期 allowed_actions 与真实执行一致；旧模板不能覆盖更高已发布版本。
- 候选人 API 的 page/page_size/total/items 与请求一致、非法分页 422；前端列表与看板不伪称当前页是全量。
- 六个 `as_of` 端点在同一数据集不同业务日返回符合各自业务区间语义的行集合与 total；休假审批资格不错误使用“今天”过滤掉案例日休假。
- 未来退役在生效日前仍可见、生效日起不可见；缺失 `effective_from` 为 422；既有已 superseded 历史不被猜测回填或恢复。
- 报表订阅在真实 scheduler / queue worker 闭环中产生唯一执行记录与 ReportRun，重复触发不重复生成；撤权/暂停/删除/失败可观察，无 provider 回执绝不标 SENT。
- 受影响测试与工程门禁按第 5 节如实记录。整体 52 项历史验收结论不由本批自动改为 ACCEPTED。

### 1.4 必须随本计划批准的明确语义选择

这些不是编码者可自行猜的默认值。批准本计划即批准以下规则；若不同意某条，应先改计划再批准，不在 Coding 中途自行换规则。

1. **组织编号口径：** 依报告 §B 索引与 R62 §E5（`12495`）：BUG-0194=直接任职 `/v1/employments/{id}/assignments`，BUG-0195=借调 `/v1/lifecycle/secondments`；不沿用 §37.29 正文小标题写反的编号。拒绝理由复用 `ORG_UNIT_NOT_ACTIVE`（422 `ValidationException` / 既有领域写法），不新造 409/422 混用。
2. **福利月份口径（半开区间相交，非整月完全包含）：** 月份区间是 `[当月1日, 下月1日)`。有效福利方案与参保采用 ADR-0003 / `BenefitReferenceController` 一致的半开区间 `[effective_from, effective_to)`（null 或 `9999-12-31` 为开放结束；注意 `BenefitImportHandler::planFor` 在 `effective_to` 用了 `>=`，本计划统一以参考端点的半开契约为准，不顺手改导入无关查询）。
   - 参保合法性：参保区间非空（`effective_to > effective_from`），且与所选方案有效区间**有非空交集**，即 `enrollmentFrom < planEnd` 且 `enrollmentEnd > planFrom`（不要求与方案同日或整段包含；这是报告 §37.33 明确的最小边界，避免拒绝方案中途开始但合法的参保）。所选 `plan_id` 是确定版本，按该行区间判断，不自动换成同 code 新版本。
   - 月交易合法性：`period` 月份与**参保区间**及**方案区间**分别都有非空交集。整月早于开始或整月不早于结束（含 effective_to 当月 1 日已结束的相邻月）拒绝。月中开始/结束的月份允许登记既有整月金额，本批不改金额算法；如需改为按日折算，另立批准计划。
   - 既有开放参保在新方案版本把旧方案截断后，不回写旧参保，但新交易仍会检查当前所选方案版本的有效区间，不会给旧方案版本过期后的月份继续记账。
3. **BUG-0215 日期语义：** 借调与福利方案保持半开区间（`to` 为 null 时开放）；请假 `from_date/to_date` 和培训 `starts_on/ends_on` 是日历起止日，`as_of` 当天包含结束日（谓词 `from<=asOf AND to>=asOf`，SQL 直接写，不在 `AsOfQuery` 增加违反 ADR-0003 的闭区间 helper）。培训报名按所属场次的业务日期覆盖过滤；这是“业务日排期快照”，不是“还原当时审批状态”。
4. **BUG-0183 模型：** 四张子档案表新增 `retirement_effective_on DATE NULL`，不动 `recorded_at/superseded_at` 事务版本线。当前列表要求 `superseded_at IS NULL AND (retirement_effective_on IS NULL OR retirement_effective_on > today)`；未来退役在到达生效日前可正常编辑/再修订，修订复制时保留该未来日期（若编辑后的行再次退役，用新请求日期替换，旧版本 supersede）。已退役的旧行（历史 superseded_at 非空）不恢复、不回填。现在不额外加 `retired_at` 列或定时任务。
5. **BUG-0188 执行与交付边界：**
   - 每次排期 occurrence 由 `(subscription_id, scheduled_for)` 唯一确定。执行时以存储的收件人 ID 构造 `ReportSubscriptionPrincipal(recipient, liveAuthVersion)` 调既有 `ReportService::run()`，不以 owner 身份代查，也不借用 export 权限。
   - 报表运行和通知交付是两种状态。通知经 Engagement 现有 NotificationService 发出（payload 仅 `execution_id`），是否 SENT 以 Platform `NotificationDeliveryLedger` 回执为准。无外部 provider 时：报表运行与站内通知已持久化即算“运行完成”，外部投递状态如实为 FAILED/PENDING，不写假 SENT。
   - 受权查看分两层：①执行上下文接口（`GET /v1/reporting/subscription-executions/{executionId}`）要求 `reporting.report.read` 且当前用户等于存储的收件人，并复核收件人实时 read 权限，返回运行参数和运行/投递状态，不返回报表行；②查看结果时收件人在现有 `/reports` 按该 definition/asOf/filters 重新运行（`POST /v1/reporting/run` 以收件人自己的会话和权限执行）。因此它不是历史冻结快照，页面明确标注“按当前权限重新计算”。
   - 收件人可能只有 `reporting.report.read` 而没有 `reporting.export`。已核实（`router/index.ts:134`、`PageCatalogRepository`、`RegisteredResourceCatalog`、`routes/api.php:1691`）：`reports` 页在 DB 与编译资源中的 `required_read_code` 均为 `reporting.report.read`；`pageAccessGuard` 在 `session.uiCanPage('reports')` 为 true 时直接放行；`POST /v1/reporting/run` 的 middleware capability 也是 `reporting.report.read`，且已在 reports 页 `requiredApis` 中。因此**不改 `router/index.ts`、不改 `registry.ts` 的 `capability`、不改 IAM 页面权限**，只在 `/reports` 页面内支持 `?subscription_execution=<id>` 深链（隐藏 `ExportPanel`，用收件人自己的会话调 `execute()` 重算）。

---

## 2. Current Understanding

### 2.1 代码调用链与已核实锚点

1. **候选人（BUG-0170）**
   - `backend/routes/api.php:1142-1157` 前缀 `recruitment` + `/candidates` 绑定 `RecruitmentFunnelController::candidates`（`1155`），不是 `RecruitmentController::candidates`。同名 `board` 路由在 `:1143` 与 `:1223` 有重复定义，但与本缺陷无关，不修。
   - `RecruitmentFunnelController::candidates():48-51` 把整个 `$request->query()` 传给 service。
   - `RecruitmentFunnelService::candidates():145-236` 只处理 `candidate_id`、`requisition_id`，忽略 `status` / `search` / `talent_pool`（前端 `recruiting/api.ts:595-610` 会发送这些参数，OpenAPI `:22027-22034` 也声明了 `status`、`search`）；`:163` 全量 `get()`，`:968-982` 的 `projection()` 把 `page=1`、`pageSize=max(1,min(MAX_PAGE_SIZE,count))`、`total=count` 写死。筛选忽略与分页同属“请求参数被忽略”的 Funnel 列表缺陷，若分页后不处理会在前端翻页时产生“筛选后仍混入未筛选结果”。
   - 前端 `CandidateWorkspacePage.vue:98-142` 调 `listCandidates` 后只存 items；`:366-379` DataTable 固定 `:total="candidateListRows.length"`、`:page="1"`、`:page-size="Math.max(1, rows.length)"`。默认 viewMode 是 `pipeline`，因此看板和列表都必须能看到真实分页信息/切换页。`listCandidates` 的另一调用方 `CandidateDetailPage.vue:123` 传 `candidate_id` 和 `(1,1)`，接口分页兼容它不破坏详情。`listEnvelope` 测试辅助函数默认 `page_size=100, total=items.length`，若页面默认 pageSize=20 也不会影响原测试断言（原测试 mock 忽略 params 返回全部假数据；`RecruitmentWorkspace.spec.ts` 原“renders six real stages”测试一次 mock 6 个候选人，用 `candidateTotal` 作总数不会截断渲染 `candidateListRows`——列表/看板渲染 items，total 仅驱动分页器）。

2. **福利（BUG-0187/0196/0199 与 0184）**
   - `BenefitService::createPlan():66-113` 调用 `normalizeRate`；`normalizeRate():690-712` 正则 `^(0|1)\.\d{6,18}$` 允许 `1.250000`。`Decimal::fromString` + `compare` 可精确比较（AGENTS 禁浮点）。
   - `createEnrollment():165-256` 检查非负基数、today 的 employment snapshot/权限、plan 存在、`effective_to >= effective_from`、同 employee+plan 的 `effective_from` 版本顺序和开放旧版截断；不检查与 plan 区间交集。`createEnrollment` 也允许 `effective_to == effective_from`（现有 `<` 判断），这是零长度空区间，参保侧应要求 `effective_to > effective_from`（`createPlan` 原 `<` 不顺手改，除非测试证明影响本缺陷）。
   - 导入 `BenefitImportHandler` 在 `:218` 也调用 `BenefitService::createEnrollment`（带 service 权限检查）：导入路径已经用 `planFor` 按 `effective_from` 选择有效方案，因此参保起点落在所选 plan 区间内的正常导入不会回归；但导入若显式传入超出方案 `effective_to` 的 `effective_to` 也会被新守卫拒绝——这正是一致性目标，需在测试中覆盖。
   - `reviseEnrollmentIfChanged():285-383` 只改 `effective_to` / base 并 append 新版本，若加区间守卫必须同样按 plan 区间检查，防止绕过创建入口。
   - `createTransaction():388-473` 事务外读 enrollment/plan 并算金额，事务内仅 `assertPayrollRunNotFrozen` 和跨 enrollment 版本的同 period `RECORD` 查重。需把区间校验放进事务内（基于已读不可变 period/plan/enrollment 版本快照重读校验），保留查重、冻结保护和 reversal 逻辑不变。
   - `BenefitPayrollInputService` 按 `plan:<plan_id>` 分组取最大 enrollment id，冲正净额逻辑已有；`BenefitPayrollInputTest.php:127-173` 已有 `historicalDuplicateVersions()` 夹具，可直接扩展跑完整 PayrollRunService→CalculationService 流程。

3. **培训（BUG-0189/0190/0191）**
   - `TrainingService::enroll():463-518` 在事务内**先锁 session**（`:467-470`），查 `(session_id, employment_id)` 已存在则返回 REPLAY，再算容量并创建。新守卫放在 `$existing !== null` replay 之后、容量之前。注意 `TrainingService::cancelEnrollment():529-546` 是先锁 enrollment 再锁 session（既有锁顺序），本批不重排取消锁，只在 checkin 中保持“先 session 后 enrollment”的现有顺序并锁住 enrollment。
   - `TrainingLifecycleService::checkin():151-217` 先锁 session，再查 enrollment（未锁 enrollment、未查状态），随后若已有 checkin 直接调 `checkout()`，否则插入。已确定的修复规则：
     - enrollment 查询加 `->lockForUpdate()`，保持先 session 后 enrollment 的锁顺序；
     - `$existing`（checkin 查询）加 `->lockForUpdate()` 并提前到状态判断前：仅当 `$existing === null`（新建签到）且 enrollment.status 不在 `['ENROLLED','ATTENDED']` 时抛 409 `TRAINING_ENROLLMENT_NOT_ACTIVE`；
     - 当 `$existing !== null` 时直接走原 `checkout()`（已取消/已完成记录的历史签到签退保持原语义，不改变已完成培训的签退规则）；唯一键冲突捕获分支保留。
   - `TrainingExamAttemptService::submit():31-114` 事务内先锁 exam 再锁 enrollment；校验 published、active enrollment、score、sessionMatches、checkin。已确定的来源规则（保留现有 `TRAINING_EXAM_SESSION_MISMATCH` reason，前端 `api.ts:1082` 已有中文映射；不新增 reason key）：
     1. `exam.session_id !== null`：必须等于 `enrollment.session_id`；若 `exam.course_id !== null`，还必须等于场次 `course_id`（场次 course_id 为 null 时只允许 `exam.course_id` 也为 null，保留现有 `TrainingExamAttemptSourceTest.php:103-114` 的 `session_id=场次, course_id=null` 夹具）；
     2. `exam.session_id === null`：必须有非空 `exam.course_id`，且场次 `course_id` 非空并等于 `exam.course_id`；**无场次且无课程的考试（两者均 null）不能对任何报名提交 attempt**（`TrainingExamService::createExam` 允许创建这类无归属考试不在本批修改，但提交 attempt 时必须归属有效，与审计 §37.24 “即使 exam.session_id 为空也要求 course_id 等于课程”一致；现有测试无对该类考试的 attempt 提交）。
   - `TrainingService::complete():582-660` 已有 active enrollment 守卫；`:608-622` 查找 publishedExam 的条件是 `session_id = session.id` OR (`session_id IS NULL` AND `course_id = session.course_id`)。而 `:623-626` `$latestAttempt` 仅按 `enrollment_id` 取最新一条。已确定的修复：用同模块 `TrainingExam` 子查询得到与 `:613-619` 相同的合法 exam IDs（`status='PUBLISHED'`、`whereNotNull('published_at')`、session 匹配或同课程无场次），再 `whereIn('exam_id', $validExamIds)` 取该 enrollment 最新合法 attempt；不使用 `whereHas`（模型无关联声明）。
     - 边界：如果 `$publishedExam !== null`（有本场次/本课程的已发布考试要求）但没有任何合法 attempt（例如只有历史错误来源 attempt），仍报 `TRAINING_EXAM_ATTEMPT_REQUIRED`，不回退到客户端 PASS/score。若 `$publishedExam === null` 但存在合法来源 attempt，使用该 attempt；无合法 attempt 且无 required exam 时沿用原 `$input` completion_result/score 分支。

4. **组织宿主（BUG-0194/0195）**
   - 编号：直接任职 = BUG-0194（`EmploymentController::storeAssignment` → `AssignmentService::open`）；借调 = BUG-0195（`SecondmentService::create` → `PeopleEmploymentWriterService::createAssignment`）。
   - `AssignmentService::open():52-64` 已检查 orgUnit 存在和 start/end-1 在 org DateRange 内，只缺 `$orgUnit->status !== 'ACTIVE'`。加在 `$orgUnit === null` 之后，422 `ValidationException(['org_unit_id' => ...], reason 'ORG_UNIT_NOT_ACTIVE')`，错误字段与现有日期提示一致。已有 `CrossLegalEntityTest` 断言过期组织在 start 不可用的旧英文 message，不改动其 message，新增 status 分支用独立清晰 message。
   - `SecondmentService::create` 在 `:55-59` 只查 host 是否存在；`createAssignment`（`PeopleEmploymentWriterService.php:108-176`）完全不查宿主。为保证两条写入路径一致且不只靠 Lifecycle 前端/入口：
     - 在 People 模块加一个内部校验类 `AssignmentHostValidator`（供 AssignmentService 与 PeopleEmploymentWriterService 构造注入），输入 `orgUnitId`、`DateRange $range`，统一要求：orgUnit 存在、`status === 'ACTIVE'`、`DateRange(org.validFrom, org.validTo)` 包含 `range.validFrom` 与 `range.validTo->subDay()`（半开结束日的前一天）。若违反，抛与现有风格一致的 422 `ValidationException`（reason `ORG_UNIT_NOT_ACTIVE`）。
     - 同时 SecondmentService 保持原有 `SECONDMENT_*` 对外契约不变（非法日期/不在雇佣期/重叠 reason 不变）；host 不合法时由 People writer/校验器拒绝 422 `ORG_UNIT_NOT_ACTIVE`，事务回滚整个 assignment 写入与审计/outbox。
   - 影响调用方（必须测试）：`CreateEmployeeService.php:69`、`OnboardingEffectHandler.php:102`、`TransferEffectHandler.php:94`、`SecondmentService.php:98` 都走 `createAssignment`。`SecondmentService::create():87` 还用 `$this->assignments->secondments($employmentId)` 做重叠检测——这处**必须保持返回全部未过期/跨期 SECONDMENT 历史以检查重叠，不能因给接口加 asOf 而改变为“只看当天借调”从而漏掉区间重叠**（见 Step 8 接口设计）。

5. **合同（BUG-0177/0180）**
   - `EmploymentContractController::show():272-320`：`$asOf = $this->businessDates->today()->value()`，`$detail` 里由 `EmploymentContractView` 产出 `display_status`（EFFECTIVE/EXPIRING/EXPIRED 等展示枚举），`allowed_actions` 使用 `$contract->status`（存储状态 ACTIVE 等）。`EmploymentContractView::isExpired(EmploymentContract $contract, string $asOf)`（`:126`）已按 `end_date < asOf` 判断（与执行层过期拒绝同源）。修法：当 `EmploymentContractView::isExpired($contract, $asOf)` 为 true 时，从 `$allowedActions` 结果中剔除 `people.contract.detail.amend` 与 `people.contract.detail.terminate`（或传给 resolver 前直接令 status 为非允许值但保留其它动作？**过滤这两个 code 更精确，不影响 view/detail 等其他 action**）。前端 `ContractDetailPage.vue:126-131` 已隐藏过期按钮，不需改前端。
   - `ContractLifecycleService::publishTemplate():725-766`：只按目标 id 锁一行。并发正确做法：事务开始后先无锁读取目标行拿 `code`（不存在仍 404），然后 `ContractTemplate::query()->where('code', $code)->orderBy('version')->orderBy('id')->lockForUpdate()->get()` 一次锁住同 code 全部版本；在其中找目标、重查 DRAFT，再算 `max(version)` where `published_at IS NOT NULL`（含 ARCHIVED 的曾发布版本，避免最新 published 恰好异常无 published_at 时漏判；同时也可直接以 `whereIn('status',['PUBLISHED','ARCHIVED'])->whereNotNull('published_at')` 过滤，仅统计真实发布过的版本）。若目标 version `<` 最高已发布 version，抛 409 `TEMPLATE_VERSION_REGRESSION`，不更新任何行。等于最高已发布 version 的 draft 不可能存在（createTemplate 每版 version 唯一递增），正常更高版本发布后归档当前 `PUBLISHED` 行并发布目标。

6. **`as_of` 六分支（BUG-0215）**
   - 契约共享参数 `AsOf`（`docs/openapi/openapi.yaml:61-68`）承诺 Business date，默认公司时区今日。
   - 借调：`SecondmentController::index` → `SecondmentService::project($employmentId, $asOf, $page, $pageSize):135-174` → `AssignmentDirectory::secondments(?int $employmentId)` → `AssignmentDirectoryService::secondments():33-45`（无日期过滤，查全量后在内存 `array_slice` 分页）。注意 `AssignmentDirectory` 有两个其他调用方依赖“全部区间用于重叠或状态计算”：`SecondmentService.php:87`（重叠检查，需要全部区间）和 `LifecycleCaseListService.php:412`（按 asOf 分类 ACTIVE/SCHEDULED/COMPLETED，需要历史与未来行）。
     - **因此不能把 `secondments()` 默认改成只返回某日生效行。** 给接口加**可选**参数 `secondments(?int $employmentId = null, ?string $asOf = null): array`，当 `$asOf !== null` 时才用 `AsOfQuery::whereValidOn($query, $asOf)` 过滤，默认 null 保持原行为（原两个非投影调用方无需改动）。`SecondmentService::project` 显式传 `$asOf`，过滤后再计算 total 和分页。这样影响面最小且不破坏调用方。
   - 请假：`LeaveController::requests():66-126` 解析 `$asOf`（string 日期）。`scope=all` 调 `scopedRequests(scopeEmploymentIds, filters, page, pageSize)`；self/指定 employment 调 `forEmployment($resolved, $asOf)` → `LeaveRequestReaderService::forEmployment`（接口签名 `LeaveRequestReader::forEmployment(int $employmentId, ?string $asOf = null)`）。
     - `LeaveRequestService::forEmployment(int $employmentId, ?string $asOf = null, ?string $toDate = null)` 增加 asOf 谓词：`from_date <= $asOf` 且 `to_date >= $asOf`；保留原可选 `$toDate`（`to_date >= $toDate`）逻辑。
     - **联动点 1（调用方审计）：** 除 `LeaveController` 与 `LeaveRequestReaderService` 外，`LeaveRequestReader` 的调用者还有 `EmploymentAssigneeEligibility`（Step 2 会传 `$businessDate`）。grep 已确认生产代码只有这三处走 `forEmployment`（Travel 那个是另一个接口 `TravelAttendanceLinkReader`）。
     - **联动点 2（scope=all 与显式 employment_id 空 scope）：** `scopedRequests` 增加可选 `?string $asOf = null` 参数（或 filters 里传 `'as_of' => $asOf`——选显式命名参数 `?string $asOf = null` 更清晰，避免混入列过滤 foreach），Controller 传 `$asOf`。内部用 `whereDate` 之外的字符串/日期比较 `from_date <= $asOf` AND `to_date >= $asOf`；管理 filters 的 `from`/`to` 条件原样叠加（自然求交集）。
     - **联动点 3（已核实的非审计直接消费者）：** 前端 `frontend/src/modules/time/leave/api.ts:539-540` 的 `getLeaveRequests(params = {})` 原样透传 params；唯一生产调用方是 `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue:201-208`，管理分支传 `{scope:'all', employment_id?, page_size:100}`，无主体分支调 `getLeaveRequests()`（注意对管理 actor 无 employment_id 时服务端 `selfEmployment` 按原 V2.5 规则处理，本批不改这条授权分支）。该页面目前没有任何日期筛选控件。
     - **确定的适配（写进 Step 8 Target，不留条件分支）：** 在 `LeaveWorkspacePage.vue` 给 `load()` 的请假查询显式传 `as_of: leaveRequestAsOf.value`（新增 ref，初始为 `todayBusinessDate()`），并在请假台账 Tab 顶部加一个 `BusinessDatePicker`（“业务日期”），change 时重新 `load()`。这样页面默认可查看当前业务日覆盖的请假，且用户能显式切换日期查看历史/未来请假，符合 BUG-0215 契约快照语义；`leave/api.ts` 本身无需修改。
     - 既有后端测试默认 `FrozenClock` 为 `2026-11-23T01:00:00Z`（UTC，Asia/Shanghai 为 `2026-11-23 09:00`，公司业务日 `2026-11-23`）。受影响旧测试已查明并列入 Step 8 Target：
       - `tests/Feature/Lifecycle/SecondmentTest.php:53`（未传 as_of，借调 `2026-12-01..2027-03-31` 在 2026-11-23 尚未生效）→ 在该请求补 `&as_of=2026-12-01`（显式测试原查询意图），不改其他重叠断言；
       - `tests/Feature/Talent/TalentLedgerReadTest.php:66`（场次 `2026-12-01`）→ 在该请求补 `as_of=2026-12-01`；
       - `BenefitTest.php:216`、`SettingsWorkspaceTest.php:131` 的 `plans` 日期均为 `2026-01-01` 开放，在 `2026-11-23` 有效，不受影响；
       - `LeaveRequestService::overlap()`（`:717`）内部私有重叠检查不调用 `forEmployment`，不受影响。

7. **退役（BUG-0183）**
   - OpenAPI 四个退役操作 `retireEmployeeEducation`（`:14277`）、`retireEmployeeCertificates`（`:13589`）、`retireEmployeeContacts`（`:14034`）、`retireEmployeeExperiences`（`:14524`）均要求 `reason` 与 `effective_from`；education 已核对 required 包含两者。Controller `retire():143-186` 却写 `'nullable', new BusinessDateRule`。
   - `EmployeeProfileService` 的 `list():51-66`、`revise():111-160`、`retire():169-237`、`payload():561-619` 都以 `superseded_at` 表示版本替代。`revise` 用 `$current->replicate()` 后覆盖 normalized 字段、`recorded_at`、`superseded_at=null`。`MUTABLE_FIELDS` 不含退役日期，因此把 `retirement_effective_on` 单独从 `$current` 复制保留（`$copy->forceFill(['retirement_effective_on' => $current->getAttribute('retirement_effective_on')])`），不会被 `normalize` 清掉。
   - `EmployeeProfileService` 已注入 `CompanyBusinessDate`（`:44`），直接用 `$this->businessDates->today()->value()` 比较日期，无需新增依赖。
   - `EmployeeProfileController` 通过 `$request->route('profileResource')` 支持四类资源，OpenAPI 四个 delete 路径都要把 `effective_from` 保持 required 并在 description 写明“公司业务日生效；晚于今天时到期前仍保留在当前档案”。
   - 前端 `EmployeeProfileSection.vue:409-440` 总是发送 `effective_from: todayBusinessDate()`（公司时区今日工具函数），提示“退役后将不再出现在当前档案中”。当服务端返回 `retirement_scheduled=false`（今天）时行为完全不变；前端只需在响应 `data.retirement_scheduled === true` 时提示“已安排于 X 退役，生效前仍保留在当前档案”（用 `resourceDelete` 返回值读取），不改交互表单、不加未来日期选择器。注意 `EmployeeProfileSection.vue` 的提示语不要改成“永远未来才生效”，默认仍是当日退役。

8. **报表订阅（BUG-0188）**
   - `ReportSubscriptionService` 创建时 `next_run_at = now + frequency`（`:72`），`update` 改 frequency 时重算 `next_run_at`（`:135`）；`authorizeForExecution($actorUserId, $subscriptionId)`（`:224-249`）检查 owner 匹配、active、recipient 可读，但无生产调用者。
   - `ReportService::run(Principal $principal, string $code, string $asOf, array $filters = [])`（`:46-89`）不检查 `hasMfa`，使用传入 Principal 做字段与 metric 查询，写一条 `report_runs`（`requested_by = $principal->userId()`）并做敏感字段审计，返回 rows/source_hash 等。`ReportSubscriptionPrincipal` 已实现非特权 Principal（`isPrivileged=false`、`hasMfa=false`），可直接复用。
   - `ModuleBoundaryScanner::TABLE_OWNERS` 的 Reporting 数组（`:53`）甚至还没列旧的 `report_runs`（只列了 `report_definitions, report_subscriptions, export_jobs, projections`），而 `docs/01-architecture.md:35` 同样未列 `report_runs`。新增 `report_subscription_executions` 表时，必须同步加入 `ModuleBoundaryScanner::TABLE_OWNERS['Reporting']` 和 `docs/01-architecture.md:35` 的 Reporting 行（否则 raw `DB::table` 查询会被判 unknown warning；模型访问虽不走 scanner 的 raw table 分支，表归属清单也必须保持文档一致）。补登 `report_runs` 也属于同一所有权清单修正，列入 Step 10。
   - `docs/01-architecture.md:44` 规定跨模块通知只能通过 Contracts/Ports：仿照 `PayslipPublicationNotifier`（Payroll 定义 Contract，Engagement `PayslipPublicationNotifierAdapter` 实现并在 `EngagementServiceProvider` 绑定，Payroll `ServiceProvider` 提供 Null fallback）的模式，由 **Reporting 定义 `Contracts\ReportSubscriptionNotifier` + Null fallback**，**Engagement 实现 Adapter** 并绑定。Reporting runner 只依赖自己模块的 Contract，绝不 import Engagement 类，也不调用 Reporting `authorizeForExecution` 以外的跨域写。
   - 通知送达与重试真相：`NotificationService::notify`（`:83-157`）创建 inbox Notification + ledger `PENDING` reservation，commit 后 `attempt` 发送并写 `NotificationReceipt`（成功才 SENT）。投递重试由 Platform 管理端 `NotificationAdminController::retry():284` 手动触发 `NotificationDeliveryRetry::retryDelivery`（无自动重试 scheduler）。本计划不谎称“后台会自动重试外部投递”；runner 交付状态从 ledger 实时读取，订阅执行器本身在通知创建失败（抛异常）时可重试同一 execution 的通知创建（幂等 eventKey 防重）。
   - `NotificationService::invalidReason`（`:314-346`）目前只特判 `NOTICE_*` 和 `PAYSLIP_PUBLISHED`，未知类型返回 `null`（有效）。新增 `REPORT_READY` 时：`assertPayloadShape` 限定 payload 只准正整数 `execution_id`；Reporting 定义 `Contracts\ReportSubscriptionAccessChecker::canOpen(int $executionId, int $userId): bool`（内部查 execution 的 recipient 是否等于 userId、订阅 active 且未删、实时拥有 `reporting.report.read`），由 `ReportSubscriptionService` 实现，供 `NotificationService::invalidReason` 与 `ReportSubscriptionController::execution` 共用。撤权后 inbox 中该通知 `valid=false` 且 `payload=[]`，与 V2.4 “撤权后旧链接不可访问”一致；Engagement 只依赖 Reporting 的 Contracts，已有 `PayslipNotificationDirectory` 先例。
   - `ReportSubscription` 模型注释（`:10-14`）已声明“report rows are rebuilt at execution time so a paused or revoked subscription can never serve a stale copy”，因此交付设计是存执行元数据（definition/asOf/filters/runId）+ 通知 `execution_id`，查看时用收件人自己的权限重新执行 `ReportService::run`，不存冻结行快照。
   - 页面权限已核实：`/reports` 在 `registry.ts:135` 的 `requiredRead` 是 `reporting.report.read`（`registeredResources.generated.php:1585` 同值）；`router/index.ts:134` 的 `pageAccessGuard` 在 `session.uiCanPage('reports')` 为 true 时直接放行（`capability: reporting.export` 只是 `projectedPage=false` 兜底）；`POST /v1/reporting/run` 的 route capability 为 `reporting.report.read` 且已在 reports `requiredApis`。`ReportsPage.vue` 的 `execute(payload)`（`:134-159`）是现有运行函数，`ExportPanel` 在 `:293-298` 已按 export UI 权限条件渲染。新 GET 通过加入 `reports` 的 `requiredApis` 归属 reports 页（`RegisteredResourceCatalog::ownershipFor:285-359`、`PageCatalogRepository::exactRouteState:377-427`）；不改 `router/index.ts`、`registry.ts` 的 `capability` 或 IAM。

### 2.2 复用与确认不改

- 复用：`AsOfQuery::whereValidOn`（半开，含非 null `9999-12-31`）、`EmploymentContractView::isExpired`、`Decimal::compare`、`OrganizationFacts::orgUnit`（返回 `OrgUnitInfo` 含 status/validFrom/validTo）、`DateRange`、`CommandRunner`、现有 `AuditRecorder`（签名 `record(?int $actorUserId, string $action, string $aggregateType, int|string $aggregateId, array $before = [], array $after = [], array $metadata = [])`）、`ReportSubscriptionPrincipal`、`NotificationService` + `NotificationDeliveryLedger`、`PayslipPublicationNotifier` 的跨模块 Contract+Adapter 模式。
- 确认不改：`RecruitmentController::candidates`、共享 `DataTable.vue`、IAM `PersonEmploymentDirectory::employmentIdsForUser` 的 identity 过滤、OrganizationFacts 读取逻辑、`BenefitReferenceController`、工资计算与舍入算法、工作流状态机、已合并 migration、冻结审计报告正文与历史 evidence、`NotificationAdminController`。

---

## 3. Implementation Steps

### 命令与记录约定

- 后端测试从 `backend/` 目录执行：
  `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never <测试文件路径>`
- 前端聚焦测试从仓库根目录执行（`scripts/frontend-workspace.mjs` 不转发参数，必须用 vitest 直接调用）：
  `pnpm --dir frontend exec vitest run <相对于 frontend/ 的路径>`
- 单步内部顺序：补测试 → 跑 RED（确认失败原因正是目标缺陷，非语法/环境错误）→ 最小实现 → 跑 GREEN。纯证据补全的 Step 1 若直接 PASS 也属有效结果，记录“补测即绿”。
- 不在 Coding 中频繁改本文档；每 Step 完成在对话输出简短 Step Completed；全部 Coding 完成后根据 `git status` / `git diff` 实际文件一次更新第 4、7 节。

### Step 1 — BUG-0184 工资下游真实计算闭环验证

#### Target

- Modify: `backend/tests/Feature/Payroll/BenefitPayrollInputTest.php`
- Read only: `BenefitPayrollInputService`、`PayrollRunService`、`CalculationService`、`PayrollInputSnapshot`、`PayrollRunEmployee`、`Payslip`、`PayslipLine`。

#### Current Behavior

`test_historical_duplicate_versions_only_contribute_the_latest_version` 只断言 `frozenForPeriod()` 返回 1 条，尚未证明下游计算、快照、工资条和单位成本只计一次。

#### Change

- [ ] 在 `BenefitPayrollInputTest` 新增 `test_historical_duplicate_versions_enter_payroll_once`，复用现有 `historicalDuplicateVersions()` 夹具（period `2027-03`，两个参保 base 分别 5,000,000 / 8,000,000，方案费率 employer 8% / employee 2%）。已核实两个必要前置：
  1. `PayrollTestCase::seedPayrollBase()` 写入的 TAX / SOCIAL_INSURANCE / HOUSING_FUND 参数 `effective_to` 都是 `2026-12-31`（半开不含 2026-12-31），而 `CalculationService` 按 `taxTable($on)` 解析 `period` 生效参数（`TaxParameterResolver` 缺参会抛 409 `No approved ... parameters`）。因此新测试必须在 `seedPayrollBase()` 后用 `app(TaxParameterResolver::class)->createVersion(...)` 补写一套与 2026 相同 brackets / SI / HF 数值、`version='DEMO-TAX-2027'`、`effective_from='2027-01-01'`、`effective_to='2027-12-31'`（`createVersion` 第五参 `isDemo=true`，第 6 参 evidence 字符串，签名参照 `PayrollTestCase:122-153`）覆盖 `2027-03` 的参数，不要改 `historicalDuplicateVersions()` 或既有测试的 2027-03 日期。
  2. 考勤用 `$this->closeTimeFact($employmentId, '2027-03', [['business_date' => '2027-03-01', 'scheduled_minutes' => 10560, 'worked_minutes' => 10560]])`（与现有 `:27-29` 同模式）。
- [ ] 断言（金额来自已核实公式 `BenefitPayrollInputService` 用 latest enrollment base 8,000,000 × rate）：
  - `runs->createRun(10, ['scheme_id' => ..., 'period' => '2027-03'])` → `lockInputs` → `PayrollInputSnapshot` 的 `payload_json['benefits']` 仅 1 项，`employee_amount_cents=160_000`、`employer_amount_cents=640_000`、`item_code='BENEFIT_SYNTHETIC'`；
  - `CalculationService::calculate($run, 10)` 成功返回；`PayrollRunEmployee` 存在；`PayslipLine` 中 `item_code='BENEFIT_SYNTHETIC'`（DEDUCTION）恰 1 条且金额 `160_000`，`item_code='BENEFIT_SYNTHETIC_EMPLOYER'`（EMPLOYER_COST）恰 1 条且金额 `640_000`。
- [ ] 新增 `test_reversed_latest_version_produces_no_benefit_in_payroll`：同样用上述 2027 参数 setup，执行 `historicalDuplicateVersions()` 后 `reverseTransaction` 冲正最新交易，跑 `createRun('2027-03')` → `lockInputs` 断言 `payload_json['benefits'] === []`（无需 calculate，也可 calculate 断言 `BENEFIT_SYNTHETIC` line 不存在）。
- [ ] 运行本测试文件；若直接 PASS 记录“下游补测即绿”，不改 `BenefitPayrollInputService` 或 CalculationService。若真实计算暴露重复计入，停止本 Step 后续 Step，按 Plan Adjustment 报告证据。

#### Reason

审计只完成了源码复核；用真实服务链补齐端到端证据，同时避免预设算法有bug而重写它。

#### Risk

2027-03 的法定参数有效期（已给出创建方法，不在测试中修改 `PayrollTestCase` 全局 seed 以免破坏其他 2026 用例）；补充的 `TaxParameterResolver::createVersion` 必须在测试本方法内创建（每个测试 `RefreshDatabase` 隔离）。

#### Verification

运行 `tests/Feature/Payroll/BenefitPayrollInputTest.php`，全部用例 PASS；记录断言数与实际金额。

### Step 2 — BUG-0186 审批资格关联来源与案例业务日期

#### Target

- Add: `backend/app/Modules/People/Contracts/ApproverEmploymentDirectory.php`（返回 `list<int>` 任职 ID，不返回权限）
- Add: `backend/app/Modules/People/Services/EloquentApproverEmploymentDirectory.php`
- Modify: `backend/app/Modules/People/Providers/PeopleServiceProvider.php`
- Modify: `backend/app/Modules/Workflow/Services/EmploymentAssigneeEligibility.php`
- Modify: `backend/app/Modules/Workflow/Providers/WorkflowServiceProvider.php`
- Modify: `backend/tests/Feature/Workflow/AssigneeEligibilityDecisionTest.php`
- Modify: `backend/tests/Unit/Workflow/EmploymentAssigneeEligibilityTest.php`（构造器签名变化后同步 fake 目录与验证日期透传）

#### Current Behavior

`EmploymentAssigneeEligibility` 用 `PersonEmploymentDirectory::employmentIdsForUser`（只查 IDENTITY），空结果直接视为 management-only 放行；`:91` 调 `leave()->forEmployment($employmentId)` 不传业务日。`WorkflowServiceProvider` 和单测直接 new 三参数构造器。审批选人（`EloquentEmploymentManagerDirectory`）支持 `IDENTITY` + `WORKFLOW_APPROVER` 关联。

#### Change

- [ ] 先写失败测试：
  1. user 10 仅有 `link_purpose=WORKFLOW_APPROVER` 关联到 employment A（无 IDENTITY 关联），employment A 在案例业务日有 APPROVED 请假 → API 决策返回 409 `ASSIGNEE_INELIGIBLE`、decisions=0、task 仍 PENDING；
  2. 只有 WORKFLOW_APPROVER 关联、未休假 → 正常可决策；
  3. 假期区间在未来业务日（不在“今天”）而案例业务日落在假期内 → 仍 409（验证传入的日期被使用，fake `LeaveRequestReader` 记录收到的 `$asOf` 参数并断言等于案例业务日）；
  4. 既有 IDENTITY 主管用例、管理员 override、reassignment 全部保持通过。
- [ ] 运行 Feature 测试确认 RED（只有审批关联的休假用户被错误放行）。
- [ ] 在 People Contracts 定义：
  ```php
  interface ApproverEmploymentDirectory
  {
      /** @return list<int> */
      public function employmentIdsForApprover(int $userId, string $businessDate): array;
  }
  ```
  实现类查询 `EmploymentUserLink`：`where('user_id', $userId)->whereIn('link_purpose', [PURPOSE_IDENTITY, PURPOSE_WORKFLOW_APPROVER])`，并 `->tap(fn ($q) => AsOfQuery::whereValidOn($q, $businessDate))`，`distinct` 返回 int ID 列表。在 `PeopleServiceProvider` 绑定。
- [ ] `EmploymentAssigneeEligibility` 构造函数增加 `ApproverEmploymentDirectory $approverEmployments` 参数（放第 2 位或第 4 位均可，保持所有调用点同步更新；推荐放第 2 位紧挨原 `$employments`，第 4 位放 Closure 以保持 `$employments` 参数位置不动：`__construct(AccessSubjectStateDirectory $subjects, PersonEmploymentDirectory $employments, ApproverEmploymentDirectory $approverEmployments, Closure $leave)`）。
- [ ] `:31` 改为 `$this->approverEmployments->employmentIdsForApprover($userId, $businessDate)`；`$employmentIds === []` 的 management-only 分支与 `findEmployment` / `phaseOn` 逻辑原样不动（缺失任职关联在 Approver 查询中不排除 employment 行本身，若关联指向不存在 employment，后续 `$employments->findEmployment` 为 null 会走 `$hasUnconfirmedTermination=true`，保持原有失败关闭方向）。
- [ ] `:91` 改为 `($this->leave)()->forEmployment($employmentId, $businessDate)`。保留 lazy Closure 防循环依赖，不改 `LeaveRequestReader` 接口签名。
- [ ] 更新 `WorkflowServiceProvider` 与 `EmploymentAssigneeEligibilityTest::eligibility()` 构造参数（单测中传一个返回 `$this->employments->employmentIdsForUser(...)` 的简单 stub，或匿名实现复用数组 `$this->employments->employmentByUser[$userId]` 以贴近测试意图），跑 Feature + Unit 两套测试 GREEN。
- [ ] 加一条断言：`PersonEmploymentDirectory::employmentIdsForUser` 对纯 WORKFLOW_APPROVER 用户仍返回 `[]`（证明 IAM 身份语义未被扩大）。

#### Reason

资格判断要覆盖真实审批人关联，且必须通过 People Contract 读取，不能修改 IAM 身份目录导致越权；休假过滤上线后必须显式传案例日。

#### Risk

容器构造参数漏改任一处导致启动失败；Approver 关联与 IDENTITY 重叠时需 `distinct` 去重；新增端口属于 People Contracts，需符合 arch scanner。

#### Verification

运行：
- `tests/Feature/Workflow/AssigneeEligibilityDecisionTest.php`
- `tests/Unit/Workflow/EmploymentAssigneeEligibilityTest.php`
- `tests/Feature/Workflow/ReassignTest.php`

全部 PASS；并跑 Step 8 后回归一次确认日期过滤联动不回归。

### Step 3 — BUG-0196 / BUG-0199 / BUG-0187 福利边界

#### Target

- Modify: `backend/app/Modules/Payroll/Services/BenefitService.php`（`normalizeRate`、`createEnrollment`、`reviseEnrollmentIfChanged`、`createTransaction`）
- Modify: `backend/tests/Feature/Platform/BenefitTest.php`
- Modify: `backend/tests/Feature/Payroll/BenefitPayrollInputTest.php`（新增交易月份区间用例）
- Run regression（只读，除非发现越界夹具）: `backend/tests/Feature/Imports/PayrollImportHandlersTest.php`（已核实真实路径在 `Feature/Imports` 而非 `Feature/Payroll`；其正常用例方案 `[2026-01-01, null)` 或 `[2026-01-01, 2026-12-31]`、参保起点 2026-02-01 或 `benefitRow` 默认起点均在方案内且非空相交）、`backend/tests/Feature/Payroll/BenefitFrozenPayrollTest.php`（`2026-01-01` 开放方案 + `2026-11` 月交易在区间内，不受影响）、`backend/tests/Feature/Payroll/BenefitSelfScopeTest.php` 和 `BenefitOrgUnitScopeTest.php`（直接写模型不受 service 守卫影响，跑回归确认无副作用）
- Modify: `docs/openapi/openapi.yaml`（方案 rate maximum 1 的字符串 pattern/description、参保区间与月份拒绝的 422/409 描述）

#### Current Behavior

费率允许 `1.250000`；参保可与方案区间完全不相交；月份交易可与参保或方案区间完全不相交。现有代码用 `<` 判断日期先后，`BenefitReferenceController` 用半开 `effective_from <= d AND (effective_to IS NULL OR effective_to > d)`。

#### Change

- [ ] 红测：
  - `employer_rate` / `employee_rate` 分别为 `0.000000`、`1.000000` 通过；`1.000001`、`1.250000`、`-0.100000`、`0.1` 拒绝（前两者之外沿用既有 422 `BENEFIT_RATE_SCALE` 格式错误；超上限返回 422 `BENEFIT_RATE_OUT_OF_RANGE`）。
  - 方案 A 区间 `[2028-07-01, 2028-12-31]`（注意现有 plan create 允许 `effective_to=2028-12-31` 且按半开理解不含 12-31 当天；为消除歧义，测试有界方案时用业务上期望的次日作为排他 end，例如希望覆盖到 12-31 就存 `2029-01-01`，与 ADR-0003 一致）：
    - 参保 `[2028-01-01, 2028-06-30]`（完全在方案前）→ 422 `BENEFIT_ENROLLMENT_OUTSIDE_PLAN`；
    - 参保 `[2028-06-01, 2028-07-15]`（部分相交）→ 201（符合报告“不重叠才拒绝”边界）；
    - 参保 `[2028-07-01, 2028-07-01]`（零长度）→ 422 `BENEFIT_EFFECTIVE_RANGE_INVALID`；
    - 开放参保在 `2028-06`（方案尚未开始）或 `2029-02`（方案已结束）登记 → 409 `BENEFIT_PERIOD_OUTSIDE_VALIDITY`；
    - 月中相交月（如参保从 `2028-07-15` 开始，登记 `2028-07`）→ 201（按 1.4 批准的半开非空相交规则）；
    - 参保自身有效但所选旧方案 `plan_id` 已因新版本被截断到 `2028-07-01`，对 `2028-08` 登记交易 → 409 `BENEFIT_PERIOD_OUTSIDE_VALIDITY`。
  - 对 `reviseEnrollmentIfChanged` 把 `effective_to` 改到方案起点之前（形成不相交区间）的绕过用例 → 422。
- [ ] 运行确认 RED。
- [ ] `normalizeRate`：保留原正则；正则通过后加：
  ```php
  if (Decimal::fromString($rate)->compare(Decimal::fromString('1.000000')) > 0) {
      throw new ValidationException(
          [$field => ['Rates must be between 0 and 1.']],
          'The given data was invalid.',
          ['reason' => 'BENEFIT_RATE_OUT_OF_RANGE'],
      );
  }
  ```
  顶部 `use App\Shared\Money\Decimal;`。
- [ ] 本域私有方法 `assertEnrollmentWithinPlan(string $from, ?string $to, BenefitPlan $plan): void`（注意 `createEnrollment` 当前对 `effective_to < effective_from` 报 `BENEFIT_EFFECTIVE_RANGE_INVALID`；把零长 `==` 也并入该私有方法，但 `createEnrollment` 原有 `<` 检查与 `effective_from` 版本顺序 409 保留在私有方法之前执行，避免改变原 422/409 reason 的优先级）：
  - 若 `$to !== null && $to <= $from`：422 `BENEFIT_EFFECTIVE_RANGE_INVALID`；
  - 方案 end 取 `$plan->effective_to`（null 视为无界；若为 `'9999-12-31'` 亦按大日期比较自然成立）；
  - 相交条件：`$to !== null && $to <= (string)$plan->effective_from` 或 `(string)$plan->effective_to !== null && $plan->effective_to <= $from` → 422 `BENEFIT_ENROLLMENT_OUTSIDE_PLAN`。
  在 `createEnrollment` 事务内锁 plan 行后调用（将 `BenefitPlan` 查询移入事务或事务内 `lockForUpdate` 重读），在 `reviseEnrollmentIfChanged` 算出最终 `$effectiveTo` 后调用。
- [ ] `createTransaction`：在 DB 事务内先锁 enrollment 行（保持原查重锁语义），重读其 plan，计算月份半开区间 `[$periodStart, $nextMonthStart)`（`CarbonImmutable::createFromFormat('!Y-m', $period)` 或 `BusinessDate` 月份首日加一月，用 CarbonImmutable 避免时区/月溢出问题）；检查：
  - `periodStart < enrollmentEnd（或 null）` 且 `nextMonthStart > enrollmentFrom`；
  - `periodStart < planEnd（或 null）` 且 `nextMonthStart > planFrom`；
  任一不满足抛 `ConflictException` reason `BENEFIT_PERIOD_OUTSIDE_VALIDITY`（details 附带 `period`）。区间谓词放事务内 frozen run 检查与查重之前（保证过期月份即便已有记录也报明确的 OUTSIDE_VALIDITY，而 `BenefitFrozenPayrollTest` 的 `2026-11` 用例在有效区间内仍走 `BENEFIT_PAYROLL_RUN_FROZEN`）。`CarbonImmutable::createFromFormat('!Y-m-d', $period.'-01', new \DateTimeZone('UTC'))` 取 `$periodStart`，`->addMonthNoOverflow()` 取 `$nextMonthStart`；参保/方案结束 null 视为无界。
- [ ] 检查现有测试（`BenefitTest`、`BenefitPayrollInputTest`、`PayrollImportHandlersTest` 及 grep `createEnrollment` 的其他测试）是否有测试夹具的 plan 默认 `effective_from` 晚于 enrollment/period：例如 `BenefitTest` 计划 `2026-01-01` 起开放，`historicalDuplicateVersions` 计划 `2026-01-01`、参保 `2027-01-01`、月份 `2027-03` 均合法。运行相关测试并修正真正越界的夹具日期。

#### Reason

三项 P2 同属 BenefitService 的领域边界缺失，放在一起一次改完并一起验证下游交易守卫，避免同一函数反复改动。

#### Risk

参保起点 `effective_from` 严格晚于方案起点但早于新方案版本截断日时，历史参保区间可能超出所选旧 plan 的当前 `effective_to`；按 1.4 第 2 条，参保创建只检查与所选方案有非空交集，而**交易月份**严格受参保与所选方案双方约束——因此截断后的旧方案不会继续收后续月份的费用。

#### Verification

运行 `BenefitTest`、`BenefitPayrollInputTest`（含 Step 1 新增用例）、`PayrollImportHandlersTest` 全部 PASS；确认拒绝后 `benefit_enrollments` / `benefit_transactions` 行数不增。

### Step 4 — BUG-0189 / BUG-0190 / BUG-0191 培训约束

#### Target

- Modify: `backend/app/Modules/Talent/Services/TrainingService.php`（`enroll`、`complete`）
- Modify: `backend/app/Modules/Talent/Services/TrainingLifecycleService.php`（`checkin`）
- Modify: `backend/app/Modules/Talent/Services/TrainingExamAttemptService.php`（`submit`）
- Modify: `backend/tests/Feature/Talent/TrainingEnrollmentLifecycleTest.php`
- Modify: `backend/tests/Feature/Talent/TrainingExamAttemptSourceTest.php`
- Modify: `backend/tests/Feature/Talent/TrainingExamSessionTest.php`（仅按需补正向考试场次/课程匹配回归，不强制改）
- Run regression（已核实只用 `SCHEDULED` 场次或模型直插，不需改文件）: `backend/tests/Feature/Lifecycle/TrainingEnrollmentTest.php`、`backend/tests/Feature/Lifecycle/TrainingCapacityConcurrencyTest.php`、`backend/tests/Feature/Talent/TrainingLifecycleTest.php`、`backend/tests/Feature/Talent/TrainingWorkspaceTest.php`
- Modify: `docs/openapi/openapi.yaml`（上述端点 409 reason 描述）

#### Current Behavior

报名未查场次终态；签到未查取消状态；考试在 `session_id=null` 时不比对 `course_id`；complete 取任意来源最新 attempt。

#### Change

- [ ] 红测（按审计原场景，用正式 API 或已有 TalentTestCase helper）：
  1. 建课程 A、课程 B 两场次，学员报名 A 场次并签到；建课程 B 已发布考试（`session_id=null, course_id=B`）；对 A 场次报名提交考试 B → 409 `TRAINING_EXAM_SESSION_MISMATCH`（沿用前端已有 reason 映射），attempts 表行数不增；同课程跨场次课程考试（考试 `session_id=null, course_id=A`，用于另一场也属课程 A 且已签到的报名）→ 201 PASS；随后 complete 正常取该成绩。另加“历史存在错误来源 attempt”测试：直接模型种入一条他课程 attempt 后调 complete，要求不消费该错误 attempt（无合法考试则回退原规则/有已发布本课程考试则报 `TRAINING_EXAM_ATTEMPT_REQUIRED`，不得判 PASS 88）。
  2. 有效报名签到成功（201）→ 取消另一无签到报名 → 对已取消报名发新幂等键签到 → 409 `TRAINING_ENROLLMENT_NOT_ACTIVE`，checkin 行数与 `talent.training_checkin.recorded` 审计数不增；已存在合法签到的报名取消后调用签退（带 `checked_out_at`）→ 保持原 checkout 行为不报错（锁定边界）。
  3. 空场次 PATCH 为 COMPLETED 或 CANCELLED 后，新员工（无既有报名行）POST enroll → 409 `TRAINING_SESSION_NOT_ENROLLABLE`，不新增 enrollment；同 session+employment 已存在报名再 POST → 保持原 200 REPLAY（原测试语义不变）。
- [ ] 跑测试确认三个负例 RED。
- [ ] `enroll`：在 `$existing !== null` 返回之后、容量统计之前加：
  ```php
  if ((string) $session->status !== 'SCHEDULED') {
      throw new ConflictException('Only a scheduled training session can accept new enrollments.', [
          'reason' => 'TRAINING_SESSION_NOT_ENROLLABLE',
          'status' => (string) $session->status,
      ]);
  }
  ```
- [ ] `checkin`：enrollment 查询加 `->lockForUpdate()`；保持先锁 session 再锁 enrollment 的顺序。查询后 null 仍报原 `TRAINING_ENROLLMENT_REQUIRED`。把 `$existing`（checkin 查询）提前到状态判断前并加 `lockForUpdate`：当 `$existing === null` 且 enrollment status 不在 `['ENROLLED','ATTENDED']` 时抛 409 `TRAINING_ENROLLMENT_NOT_ACTIVE`；当 `$existing !== null` 时直接走原 `checkout()`（不限制已取消/已完成记录的原签到签退）。唯一键异常捕获分支保留原样（极端并发下已有签到也走 checkout）。
- [ ] `submit`：在 sessionMatches 检查后增加 course 匹配（保留原 `TRAINING_EXAM_SESSION_MISMATCH` reason，**不新增 reason**）：
  - 读取 `$session = TrainingSession::query()->whereKey((int) $enrollment->session_id)->first()`（若 null 抛 409 `TRAINING_EXAM_SESSION_MISMATCH`，因为报名所属场次缺失无法证明来源有效）；
  - 若 `$exam->session_id !== null`：`$sessionMatches` 保持原检查；`$courseMatches = $exam->course_id === null || ($session->course_id !== null && (int)$exam->course_id === (int)$session->course_id)`（允许 session-only 且 course_id=null 的旧夹具）；
  - 若 `$exam->session_id === null`：`$courseMatches = $exam->course_id !== null && $session->course_id !== null && (int)$exam->course_id === (int)$session->course_id`（拒绝 both-null 的无归属考试）；
  - 若 `!$sessionMatches || !$courseMatches` 抛 409 `TRAINING_EXAM_SESSION_MISMATCH`。
  - 在红测中补一条 `exam.session_id=null && exam.course_id=null` 提交 attempt → 409 且不落库，以及 `session_id=场次, course_id=null` 旧夹具继续 201。
- [ ] `complete`：构造合法已发布考试 ID 子查询，条件与 `:613-619` 完全一致（`status='PUBLISHED'`、`whereNotNull('published_at')`，且 `session_id = $session->id` 或（当 `$session->course_id !== null` 时）`session_id IS NULL AND course_id = $session->course_id`）；`$latestAttempt` 查询加 `->whereIn('exam_id', $validExamIds)`。其他 `$publishedExam !== null` 判必填、`completionResult`/`score` 派生逻辑不动。
- [ ] 跑全部 Target 测试 GREEN，再跑 `TrainingWorkspaceTest` 回归档案聚合（确认合法签到仍计入）。

#### Reason

在写入源头守住场次/报名/课程归属，并在结业消费端只读合法来源，兼顾已有同键幂等和已存在签到的签退，不改历史行。

#### Risk

锁顺序：`checkin` 统一先 session 后 enrollment 后与 `cancelEnrollment`（先 enrollment 后 session）理论上存在反向锁，但两者都不在事务内做长耗时外部调用；若死锁测试出现，记录并暂停评估，不悄悄全局改取消锁。

#### Verification

运行 Target 列出的 3 个修改测试文件 + 上述 4 个只读回归测试文件（共 7 个文件）全 PASS；负向用例断言 DB 与 audit 计数不变。

### Step 5 — BUG-0194 / BUG-0195 任职与借调宿主有效性

#### Target

- Add: `backend/app/Modules/People/Services/AssignmentHostValidator.php`（People 模块内部服务，非跨模块 Contract）
- Modify: `backend/app/Modules/People/Services/AssignmentService.php`（构造注入 validator 并调用；保留原日期越界英文 message 兼容 `CrossLegalEntityTest`）
- Modify: `backend/app/Modules/People/Services/PeopleEmploymentWriterService.php`（构造注入 validator，在 `createAssignment` 写入前调用）
- Add: `backend/tests/Feature/People/AssignmentHostValidityTest.php`
- Modify: `backend/tests/Feature/People/CrossLegalEntityTest.php`（新增显式 `status=INACTIVE` 用例，不篡改现有日期过期用例）
- Run regression（只读，不改文件，已核实对应类存在）: `backend/tests/Feature/Lifecycle/SecondmentTest.php`、`backend/tests/Feature/Lifecycle/MovementLedgerQueryTest.php`、`backend/tests/Feature/Lifecycle/OnboardingEffectTest.php`、`backend/tests/Feature/People/RequirementGapsTest.php`（含任职窗口检查）

#### Current Behavior

`AssignmentService` 不查 org status；`PeopleEmploymentWriterService::createAssignment` 对宿主存在、状态和日期覆盖均不校验；SecondmentService 只查宿主存在。

#### Change

- [ ] 红测：对同一个显式 `status='INACTIVE'` 且日期覆盖全窗的部门，分别调用：
  - `POST /v1/employments/{id}/assignments`（直接任职，MATRIX）→ 422 `ORG_UNIT_NOT_ACTIVE`；
  - `POST /v1/lifecycle/secondments`（借调）→ 422 `ORG_UNIT_NOT_ACTIVE`；
  对未来生效宿主（`valid_from` 晚于任职/借调 `effective_from`）和提前结束宿主（`valid_to` 不晚于 `effective_to - 1天`）分别测两条 API → 422；合法 ACTIVE 且覆盖全窗的借调与 MATRIX/PROJECT 直接任职 → 201；`PeopleEmploymentWriter::createAssignment` 直调无效宿主同样抛异常且不写 assignment/audit/outbox。
- [ ] 跑 RED。
- [ ] `AssignmentHostValidator` 构造注入 `OrganizationFacts`，方法 `assertHostValid(int $orgUnitId, DateRange $range): void`（已核实 `ValidationException` 签名为 `__construct(array $fields = [], string $message = ..., array $details = [])`）：
  - `$unit = $this->organization->orgUnit($orgUnitId)`；null → 422 `new ValidationException(['org_unit_id' => ['The organization unit does not exist.']], 'The given data was invalid.', ['reason' => 'ORG_UNIT_NOT_ACTIVE'])`；
  - `$unit->status !== 'ACTIVE'` → 422 `new ValidationException(['org_unit_id' => ['The organization unit is not active.']], 'The given data was invalid.', ['reason' => 'ORG_UNIT_NOT_ACTIVE', 'org_unit_id' => $orgUnitId])`；
  - 日期区间检查：`DateRange` 未覆盖 start → 422 message 为 `'The organization unit is not active on the assignment start date.'`；未覆盖 end-1 → 422 message 为 `'The organization unit must remain active for the assignment validity window.'`；两者 fields 均为 `['org_unit_id' => [$message]]` 且 reason 均为 `ORG_UNIT_NOT_ACTIVE`（`ValidationException` 的 `$details` 含 `'reason'` 时自动提升到 `data.reason`，见该类 `:22-27`）。这样 `CrossLegalEntityTest:30` 的旧英文 message 断言逐字不变即可通过。
- [ ] `AssignmentService`：构造注入 `AssignmentHostValidator`，用一次 `$this->hostValidator->assertHostValid((int)$input['org_unit_id'], $range)` 替换原 `:52-64` 的 orgUnit 存在/日期检查（`$range` 在 `:45` 已构造好，复用），保留 `:47-50` 的 employment validity 检查和 `:68` 之后的经理任职/重叠检查。
- [ ] `AssignmentHostValidator` 内部用 `$unitRange = new DateRange($unit->validFrom, $unit->validTo)` 判断 `$unitRange->contains($range->validFrom())` 与 `$unitRange->contains($range->validTo()->addDays(-1))`（`BusinessDate` 方法是 `addDays(int)`，已核实签名；`OrgUnitInfo->validTo` 默认是 `'9999-12-31'` 非 null 字符串，DateRange 构造安全）。
- [ ] `PeopleEmploymentWriterService`：在 `createAssignment` 开头（读取重叠 assignment 之前）构造 `new DateRange((string)$input['valid_from'], (string)($input['valid_to'] ?? BusinessDate::OPEN_END))` 并调用 `$this->hostValidator->assertHostValid((int)$input['org_unit_id'], $range)`。已核实外层事务边界：`SecondmentService` 有 `DB::transaction`、`CreateEmployeeService` 在 `CommandRunner` 内、`EffectExecutor.php:107` 对每个 `handler->apply` 包裹 `DB::transaction`（validator 在校验失败抛异常时，前面创建的 employment/person 也会随 EffectExecutor 事务回滚，不会留半成品）。
- [ ] 注意 `AssignmentService` 原来在 org 检查前做了 employment validity 检查（`:47-50`）。保留顺序：先 employment validity 再 host validator，使原有用例 reason/文案不变。
- [ ] 检查 `Scenario::orgUnit` 默认值是 ACTIVE（报告 §37.29 确认 `PeopleScenario::orgUnit():36-45` 默认 ACTIVE）。运行 Target 测试与现有 Lifecycle / People 任职相关测试 GREEN。

#### Reason

用一个 People 内部宿主校验类统一两条 People 写入路径的状态与覆盖规则，不在 Lifecycle 复制跨域校验，也不触碰无关任职字段逻辑。

#### Risk

`SecondmentService` 对不存在的 host 原返回 `NotFoundOrForbiddenException`（404）是在调 writer 之前（`:55-59`），writer 内 host 校验只处理存在性/ACTIVE/覆盖；保留 SecondmentService 原 404 语义不冲突。`EffectExecutor:107` 与 `CommandRunner` 均已提供事务回滚；只有直接调用 `PeopleEmploymentWriter::createAssignment`（不经外层事务）时单条 `Assignment::create` 在校验后执行，校验抛异常发生在 create 之前，本身不写任何行。

#### Verification

运行新测试、`CrossLegalEntityTest`、`AssignmentTimelineTest` 及 Target 中 4 个只读回归文件全 PASS；检查 422 响应 `data.reason` 为 `ORG_UNIT_NOT_ACTIVE`。

### Step 6 — BUG-0177 / BUG-0180 合同动作与模板发布

#### Target

- Modify: `backend/app/Modules/People/Http/Controllers/EmploymentContractController.php`（`show`）
- Modify: `backend/app/Modules/People/Services/ContractLifecycleService.php`（`publishTemplate`）
- Modify: `backend/tests/Feature/People/EmploymentContractApiTest.php`
- Modify: `backend/tests/Feature/People/ContractLifecycleTest.php`
- Modify: `docs/openapi/openapi.yaml`（模板发布 409 `TEMPLATE_VERSION_REGRESSION` 描述）

#### Current Behavior

详情把 stored status 交给 allowedActions；过期合同仍返回 amend/terminate。模板发布只检查目标 DRAFT 就归档所有 PUBLISHED 并发布自己。

#### Change

- [ ] 红测：
  - 创建存储状态 ACTIVE、end_date 早于公司时区 today（已核实执行层 `ContractLifecycleService.php:414,510` 也用 `end_date < now` 判断过期；`isExpired` 同为 `end_date < asOf`）的合同，GET 详情断言 `display_status === 'EXPIRED'` 且 `allowed_actions` 不含 `people.contract.detail.amend` / `people.contract.detail.terminate`；end_date 晚于或等于 today 且 ACTIVE 的有效合同仍含 amend/terminate；终止后的合同动作仍为空（`OPERATIONAL` 只含 `['ACTIVE','EXPIRING']` 与 `ObjectAllowedActionResolver` 的 `['ACTIVE','EXPIRING']` 一致，过滤这 2 个 code 即可）。
  - 同 code 建 v1、v2 draft；先发布 v2，再发布 v1 → 409 `TEMPLATE_VERSION_REGRESSION`，v1 仍 DRAFT，v2 仍 PUBLISHED；再建 v3 发布 → 200/201 成功，v2 变 ARCHIVED，v3 变 PUBLISHED；同幂等键重复发布 v3 → replay 不重复写审计。
- [ ] 跑 RED。
- [ ] `show` 中顶部已 `use App\Modules\People\Contracts\...`，补 `use App\Modules\People\Contracts\EmploymentContractView;`；`ObjectAllowedActionResolver::for()` 返回 `list<string>`（已核实其 `:93` `return $allowed`）。将 `return ApiResponse::ok([... 'allowed_actions' => ...])` 改为先 `$allowedActions = $this->allowedActions->for(...)`；若 `EmploymentContractView::isExpired($contract, $asOf)` 为 true，执行 `array_values(array_filter(...))` 剔除 `'people.contract.detail.amend'` 与 `'people.contract.detail.terminate'`，再放进响应数组 `'allowed_actions' => $allowedActions`，保持其他元素原顺序。
- [ ] `publishTemplate`（由 `ContractLifecycleController::publishTemplate` 经 CommandRunner 调用）：事务内先按 `$templateId` 查行拿 `code`（不存在抛 `NotFoundOrForbiddenException`）；再 `ContractTemplate::query()->where('code', $code)->orderBy('version')->orderBy('id')->lockForUpdate()->get()`，在集合中找到目标 model（找不到同抛 NotFoundOrForbidden），检查 `status === 'DRAFT'`（否则原 `TEMPLATE_NOT_DRAFT`）；`$maxPublishedVersion = ContractTemplate::query()->where('code', $code)->whereNotNull('published_at')->max('version')`（不加 status 限制，含已 ARCHIVED 的曾发布版本），若 `$maxPublishedVersion !== null && (int)$template->version < (int)$maxPublishedVersion` 抛 `new ConflictException('Template version must not precede the latest published version.', ['reason' => 'TEMPLATE_VERSION_REGRESSION'])`；之后沿用原“归档当前 PUBLISHED + 设置目标 PUBLISHED/published_at + audit”代码（`$template` 使用锁后集合中的 model）。
- [ ] GREEN 并回归 `ContractLifecycleTest` 原发布测试（原测试 v1 发布后再发布 v2，v2.version=2 > maxPublished=1，不受影响）。

#### Reason

投影与执行使用同一过期事实；发布串行锁 + 单调版本比较在最小代码量下防止回退和并发交错。

#### Risk

MySQL 对空集合的 `lockForUpdate` 间隙锁与 createTemplate 并发插入的相互作用：同 code 已存在至少一行（当前 draft），createTemplate 插入更高 version 使用普通 insert 不加 next-key 冲突，安全；测试两连接并发 v1/v2 均发布时最终 published 必须是 version 2。

#### Verification

运行两测试文件 PASS；条件允许时用隔离 MySQL 跑并发发布脚本/测试（不以 SQLite 代替锁验证）。

### Step 7 — BUG-0170 候选人分页与参数消费

#### Target

- Modify: `backend/app/Modules/Talent/Http/Controllers/RecruitmentFunnelController.php`（`candidates`）
- Modify: `backend/app/Modules/Talent/Services/RecruitmentFunnelService.php`（`candidates`）
- Modify: `backend/tests/Feature/Talent/RecruitmentFunnelTest.php`
- Read only（预计不改）: `backend/tests/Feature/Talent/CandidateApplicationTest.php`
- Modify: `frontend/src/modules/talent/recruiting/pages/CandidateWorkspacePage.vue`
- Modify: `frontend/tests/unit/RecruitmentWorkspace.spec.ts`
- Modify: `docs/openapi/openapi.yaml`（`recruitmentCandidatesIndex` 的 `status`/`search` 行为与分页说明、`talent_pool` 参数——仅补写真实支持且与实现一致的契约，不虚构）
- Read only（预计不改，除非 total/meta 读取有 bug）: `frontend/src/modules/talent/recruiting/api.ts`、共享 `DataTable.vue`

#### Current Behavior

Controller 把 query 全传给 service；service 只认 candidate_id / requisition_id，忽略 page/page_size/status/search/talent_pool；`listCandidates` 已发 `page`、`page_size`（默认 pageSize=100），页面丢弃分页 metadata 并把 DataTable 锁死第一页；看板也直接消费这最多 100 条。

#### Change

- [ ] 红测：
  - 后端：建 4 个候选人，`?page=1&page_size=2` 与 `?page=2&page_size=2` 各返回 2 条且 ID 不重叠，`total=4`、`page` 与 `page_size` 如实回显；`page=999&page_size=2` 返回空 items、`total=4`、`page=999`；`page=0`、`page=-5`、`page_size=0`、`page_size=101`、`page=abc`、`page_size=abc` 均 422；`status` 与 `search`（若补齐）过滤在分页前生效且 total 匹配。
  - 前端：在 `RecruitmentWorkspace.spec.ts` 新增独立 describe 块（自带按 `params.page` 切片的 `resource.get.mockImplementation`），返回 `listEnvelope(items, { total: 4, page: requestedPage, page_size: 2 })`：断言默认看板可翻到第 2 页（触发分页控件后 `resource.get` 收到 `page: 2, page_size: 20`）；切换视图到列表后 DataTable 收到 `total=4`（已核实页面有 `viewMode` 列表/看板切换控件；按实际按钮 testid 点击）；搜索 query 后请求 `page: 1`。不改动 `:405` 现有 `mockCandidateLoads` 行为（保持原有测试兼容）。
  - 注意：`RecruitmentFunnelTest` 继承 `TalentTestCase`，测试路由中间件用 `TestCapabilityMiddleware`（检查 `Capability` 拒绝数组），未显式传 `candidate_id` 的列表测试直接 `getJson('/v1/recruitment/candidates?page=1&page_size=2')` 即可。
- [ ] 跑 RED。
- [ ] Controller `candidates` 用 `$request->validate(['page' => ['sometimes','integer','min:1'], 'page_size' => ['sometimes','integer','min:1','max:100'], 'candidate_id' => ..., 'requisition_id' => ..., 'status' => ['sometimes','string','max:24'], 'search' => ['sometimes','string','max:120'], 'talent_pool' => ['sometimes','boolean']])`，算 `$page=(int)($data['page']??1)`、`$pageSize=(int)($data['page_size']??20)`，调 service 传 `$filters`（合并 `asOf`）、`$page`、`$pageSize`。
- [ ] Service 签名改为 `candidates(int $actorUserId, string $asOf, array $filters = [], int $page = 1, int $pageSize = 20): ProjectionResult`（保留默认参数兼容直接调用旧签名的代码）：
  - 保留 `candidate_id`、`requisition_id`；
  - 补 OpenAPI 已承诺的 `status`（`where('status', ...)`，注意与 `$filters['candidate_id']` 同名不冲突）和 `search`（`$term = trim((string)$filters['search'])` 非空时 `where('display_name', 'like', '%'.addcslashes($term, '%_\\').'%')`；`Candidate` 的 `display_name` 是非加密字符串列，绝不对 `email`/`mobile_ciphertext` 做 like）；
  - `talent_pool=true` 时（`filter_var($filters['talent_pool'], FILTER_VALIDATE_BOOLEAN)` 或 `$filters['talent_pool'] === true`）加 `whereIn('id', TalentPoolTag::query()->where('status', 'ACTIVE')->select('candidate_id'))`（已核实 `TalentPoolTag` 创建默认 status 为 `ACTIVE`，`use App\Modules\Talent\Models\TalentPoolTag;`）；
  - 先 `(clone $candidateQuery)->count()` 得 `$total`，再 `$candidates = $candidateQuery->orderBy('id')->forPage($page, $pageSize)->get()`（把原 `:147` 的 orderBy 保留也可）；关联查询仍只对 `$candidateIds`（当 `$candidateIds === []` 时短路或沿用 whereIn 空集）；
  - 不用私有 `projection()` 的伪分页，直接 `new \App\Shared\Projections\ProjectionResult(items: $items, page: $page, pageSize: $pageSize, total: $total, asOf: $asOf, freshness: ProjectionResult::FRESHNESS_LIVE, sourceHash: hash('sha256', json_encode($items, JSON_THROW_ON_ERROR)), partial: false, partialReason: null, drilldown: null)`（`FRESHNESS_LIVE` 与原 `projection()` 一致，检查文件顶部是否已 `use App\Shared\Projections\ProjectionResult;` 直接复用该类名）。
  - Controller 校验规则精确写为：`'candidate_id' => ['sometimes','integer','min:1'], 'requisition_id' => ['sometimes','integer','min:1'], 'talent_pool' => ['sometimes','boolean']`；传给 service 的 `$filters` 只用 `$data`（避免把 page 等放进 filters）。
- [ ] 前端 `CandidateWorkspacePage.vue`：
  - 新增 `candidateTotal = ref(0)`、`candidatePage = ref(1)`、`candidatePageSize = ref(20)`；
  - `load()` 调 `listCandidates({...}, candidatePage.value, candidatePageSize.value)`，把结果赋给 `const candidateResult = await listCandidates(...)`（修改 `Promise.allSettled` 解构名，避免与 `candidatePage` ref 重名），成功后 `candidates.value = candidateResult.items; candidateTotal.value = candidateResult.total;`；
  - `applyFilters` 与 `resetFilters` 首行置 `candidatePage.value = 1`（已核实页面中 talentPoolOnly 仅通过 `SearchPanel` 的 query/reset 触发 apply，无单独 checkbox watch）；
  - DataTable 改 `:total="candidateTotal"`、`:page="candidatePage"`、`:page-size="candidatePageSize"`，监听 `@update:page="changePage"`、`@update:page-size="changePageSize"`；
  - 看板视图（`viewMode === 'pipeline'`）下方加简洁分页条（Element Plus `el-pagination`，`layout="total, prev, pager, next"`，`:total="candidateTotal"`、`:current-page="candidatePage"`、`:page-size="candidatePageSize"`，`@current-change="changePage"`），保证默认看板模式可访问第 2 页及以后候选人；`isEmpty` 在 `candidateTotal === 0 && candidates.length === 0` 时为 true，最后一页为空时提示并允许回上一页。
  - 若拖动阶段/编辑后调 `load()` 保持当前页即可；移动候选人导致当前筛选下总数减少时按现有 `load` 结果收敛（不为此加复杂轮询）。
- [ ] `docs/openapi/openapi.yaml` 的 `recruitmentCandidatesIndex` 补 `talent_pool` boolean 参数（与前端已发送参数对齐），并写明 `status`/`search` 在分页前过滤。

#### Reason

修真正的请求入口，服务端过滤+分页与前端页码状态同步，否则只修一边会导致翻页串数据或页面永远只看到前 100 人。

#### Risk

看板从全量变为分页是当前 API 分页语义的必然结果，需保留明确分页导航；`talent_pool` 在 OpenAPI 原先未声明但前端已发送，补进契约属于让契约追认既有真实参数，需在 `openapi:check` 通过。

#### Verification

运行后端 candidates 测试文件 + 前端 `RecruitmentWorkspace.spec.ts` PASS；`listCandidates` 与 `CandidateDetail`（用 `candidate_id` 查询详情）都验证正常返回。

### Step 8 — BUG-0215 六条业务日期分支与消费端适配

#### Target

- Modify: `backend/app/Modules/People/Contracts/AssignmentDirectory.php`（`secondments` 加可选 `$asOf = null`）
- Modify: `backend/app/Modules/People/Services/AssignmentDirectoryService.php`（`secondments` 实现）
- Modify: `backend/app/Modules/Lifecycle/Services/SecondmentService.php`（仅 `project()` 传 `$asOf`；`:87` 重叠检查不传日期保持原样）
- Modify: `backend/app/Modules/Time/Http/Controllers/LeaveController.php`（`requests` 把 `$asOf` 传给 `scopedRequests`）
- Modify: `backend/app/Modules/Time/Services/LeaveRequestService.php`（`forEmployment` 使用 `$asOf`；`scopedRequests` 加可选 `?string $asOf = null` 并过滤）
- Modify: `backend/app/Modules/Payroll/Services/BenefitService.php`（`listPlans` 按 `effective_from/effective_to` 半开过滤）
- Modify: `backend/app/Modules/Talent/Http/Controllers/TrainingController.php`（`sessions` 传 `$this->asOf($request)`；`enrollments` 内联查询加场次日期条件）
- Modify: `backend/app/Modules/Talent/Services/TrainingService.php`（`sessions` 加 `?string $asOf = null` 并过滤）
- Add: `backend/tests/Feature/Lifecycle/SecondmentAsOfTest.php`
- Add: `backend/tests/Feature/Time/LeaveRequestAsOfTest.php`
- Add: `backend/tests/Feature/Talent/TrainingAsOfTest.php`
- Modify: `backend/tests/Feature/Platform/BenefitTest.php`（福利方案 as_of 用例）
- Modify: `frontend/src/modules/talent/training/api.ts`（`listEnrollments` 加可选第三参 `asOf`，发送 `as_of`）
- Modify: `frontend/src/modules/talent/training/pages/TrainingWorkspacePage.vue`（在 `</SearchPanel>` 后、`el-tabs` 前新增独立 `BusinessField label="场次业务日期"` + `BusinessDatePicker`，绑定 `viewAsOf` 默认 `businessDate()`；`load()` / `reloadSessions()` 的 `listSessions` 第三参用 `viewAsOf.value`；给 5 个 Panel 及 `SessionOperationDrawer` 传 `:as-of="viewAsOf"`）
- Modify（统一新增可选 `asOf?: string` prop，内部 `props.asOf ?? businessDate()` 调用 listSessions/listEnrollments，并把 `props.asOf` 并入各自现有 `watch` 触发 reload）：
  - `frontend/src/modules/talent/training/components/TrainingSessionsPanel.vue`（props 在 `:29`；`load():122` 第三参；`watch(() => props.programId, ...)` 改 `watch(() => [props.programId, props.asOf], ...)`）
  - `frontend/src/modules/talent/training/components/TrainingEnrollmentPanel.vue`（props 在 `:33`；`load():143-144`；`watch` 在 `:267` 追加 `watch(() => props.asOf, () => void load())`）
  - `frontend/src/modules/talent/training/components/TrainingCheckinPanel.vue`（props 在 `:18`；`load():89` 的 `listEnrollments(requestSessionId, undefined, props.asOf ?? businessDate())`；`watch` 在 `:201` 扩展监听 `props.asOf`；`:14` 已 import `businessDate`）
  - `frontend/src/modules/talent/training/components/TrainingExamPanel.vue`（props 在 `:27`；`loadAttemptEnrollments():155` 的 `listEnrollments` 第三参；`:216` watch 数组加入 `props.asOf`；`:14` 已 import `businessDate`）
  - `frontend/src/modules/talent/training/components/TrainingFeedbackPanel.vue`（props 在 `:23`；`:82` 的 `listEnrollments` 第三参；`:141` watch 改 `watch(() => [props.sessionId, props.asOf], ...)`；`:14` 已 import `businessDate`）
  - `frontend/src/modules/talent/training/components/SessionOperationDrawer.vue`（props 在 `:13` 加 `asOf?: string`；在 `:78-101` 的 4 个 Panel 上传 `:as-of="asOf ?? businessDate()"`，顶部补 `businessDate` import；`TrainingWorkspacePage:445` 挂载 Drawer 处加 `:as-of="viewAsOf"`）
- Modify: `frontend/src/modules/platform/api/settings.ts`（`listBenefitPlans(asOf?: string)` 在 query 加 `...(asOf ? { as_of: asOf } : {})`）
- Modify: `frontend/src/modules/platform/pages/BenefitsPage.vue`（在 `:874 <template v-if="currentTab === 'plans'">` 内顶部加“方案业务日期” `planListAsOf` 选择器，默认 `todayBusinessDate()`；`loadPlans()` 及 `loadTab('plans')` 的 `:426` 调 `listBenefitPlans(planListAsOf.value)`）
- Modify: `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue`（新增 `leaveRequestAsOf = ref<string | null>(null)`，不读浏览器 today；`load():201` 的 `scope:'all'` 调用与 `:207` 无主体调用都只在 `leaveRequestAsOf.value !== null` 时附加 `as_of: leaveRequestAsOf.value`；在 `:422` 的 `leave-workspace__meta` 内追加 `BusinessDatePicker`（label “请假业务日期”）并在 change 时写入 ref 后 `void load()`；`LeaveRequestList` 本身只按审批状态本地过滤）
- Modify: `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts`、`frontend/tests/unit/BenefitsWorkspace.spec.ts`、`frontend/tests/unit/LeaveWorkspace.spec.ts`、`frontend/tests/unit/leaveWorkspaceTabs.spec.ts`（分别验证新日期参数透传、方案日期切换重载、请假选择日期后 `getLeaveRequests` 带 `as_of`；保留原有 `objectContaining` 断言）
- Modify（旧测试查询补显式 as_of 以保持测试原意图，已精确核对）:
  - `backend/tests/Feature/Lifecycle/SecondmentTest.php:53`（改请求为 `'/v1/lifecycle/secondments?employment_id='.$employment->id.'&as_of=2026-12-01'`）
  - `backend/tests/Feature/Talent/TalentLedgerReadTest.php:66`（改请求为 `'/v1/training/sessions?program_id='.$program->id.'&as_of=2026-12-01'`）
- Read only（已核对不受影响）: `frontend/src/modules/time/leave/api.ts`（透传 params 无需改）、`backend/tests/Feature/Platform/SettingsWorkspaceTest.php`（方案 `2026-01-01` 起开放，默认业务日 2026-11-23 命中）
- Modify: `docs/openapi/openapi.yaml`（补 `/v1/time/leave/requests` 实际已支持的 `scope`、`from`、`to`、`page`、`page_size` 参数描述及日期交集语义）

**不在 `AsOfQuery` 添加闭区间或 nullable helper，不修改 ADR-0003 语义，不需要为此新增 ADR。** 各 owning query 用 2 行 Eloquent 条件即可表达清楚。

#### Current Behavior

六个分支的 as_of 都未参与查询。请假 `LeaveRequestReader` 被审批资格调用（Step 2 已改为传 `$businessDate`）。培训场次存 `starts_on/ends_on`（非空日期）以及 `starts_at/ends_at`；报名查询在 Controller 内联。`TrainingWorkspacePage` 与 `TrainingSessionsPanel` 固定用 `businessDate()`（今天）拉场次，`TrainingEnrollmentPanel` 调 `listSessions` 不传 asOf 且 `listEnrollments` 不支持 asOf。

#### Change

- [ ] 红测（全部先失败）：
  - 借调：建 `[2026-02-01, 2026-03-01)` 与 `[2026-12-01, 2027-03-31)` 两条 SECONDMENT（宿主 ACTIVE 覆盖），在 `as_of=2026-02-15` 只返回前者；`as_of=2027-01-15` 只返回后者；`as_of=2026-03-01`（终点当天）不包含前者；`total` 与 items 一致。同时验证创建第二条重叠借调仍被 `SECONDMENT_OVERLAP` 拒绝（证明 `secondments()` 默认行为没变）。另断言 `LifecycleCaseListService` 相关 cases 列表仍能查到历史/未来借调（跑现有 Lifecycle cases 测试回归）。
  - 请假 self（指定 employment 路径，用管理 actor 避免恢复员工自助）：请假 `[2027-01-05, 2027-01-05]`，`as_of=2027-01-05` 返回，`as_of=2027-01-06` 不返回；`scope=all` 对跨 2026–2028 的多条请假分别用 `as_of` 验证过滤与 `from`/`to` 交集；响应 total 同步。
  - 福利方案：plan1 `[2026-01-01, null)`、plan2 `[2028-01-01, 2028-07-01)`，`as_of=2027-06-01` 只返回 plan1，`as_of=2028-03-01` 返回两者，`as_of=2028-07-01` 只返回 plan1；`total` 正确。
  - 培训场次：`starts_on/ends_on` 为 `2028-04-10..2028-04-10` 与 `2028-06-01..2028-06-15` 的场次，在 `as_of=2028-04-10` 返回前者，`as_of=2028-06-05` 返回后者，`as_of=2028-04-11` 不返回前者。培训报名按所属场次区间用相同三个日期验证。
- [ ] 运行确认六个 RED。
- [ ] 后端各点最小实现：
  - `AssignmentDirectory::secondments(?int $employmentId = null, ?string $asOf = null)`；`AssignmentDirectoryService` 中若 `$asOf !== null` 则 `AsOfQuery::whereValidOn($query, $asOf)`；`SecondmentService::project` 调 `$this->assignments->secondments($employmentId, $asOf)`。其他两处调用方不改。
  - `LeaveRequestService::forEmployment`：当 `$asOf !== null && $asOf !== ''`（调用方都已传有效业务日）加 `->where('from_date', '<=', $asOf)->where('to_date', '>=', $asOf)`；若直接调用不传 `$asOf`（默认 null），按原签名默认今天 `$this->businessDates->today()->value()` 并过滤——注意原代码 `:543` 已有 `$asOf ??= today`，意味着默认也按今天过滤。核对除 Controller/Reader/Eligibility 外无其他直接调 `LeaveRequestService::forEmployment` 而不希望按日期过滤的调用者（grep 已确认只有 3 处生产调用）。
  - `scopedRequests` 增加参数 `?string $asOf = null`（放最后，避免命名参数调用受影响），非 null 时加 `from_date <= asOf`、`to_date >= asOf`；Controller `:100` 传 `asOf: $asOf`。
  - `BenefitService::listPlans`：在 `where code` 后加 `->where('effective_from', '<=', $asOf)->where(function ($q) use ($asOf) { $q->whereNull('effective_to')->orWhere('effective_to', '>', $asOf); })`，然后才 `count` 和 `forPage`（注意当前实现里 `$total` 在 `forPage` 前对 `$query` count，把日期条件放在 `$total = (clone $query)->count()` 之前即可）。`listPlans` 参数 `$asOf` 是必传 string，Controller 已传。
  - `TrainingService::sessions(?int $programId = null, ?string $status = null, ?string $asOf = null)`：若 `$asOf !== null` 加 `where('starts_on', '<=', $asOf)->where('ends_on', '>=', $asOf)`；`TrainingController::sessions` 先算 `$asOf = $this->asOf($request)` 并作为第三参传入，最后 projection 复用同一 `$asOf`。
  - `TrainingController::enrollments` 内联查询：已核实 `TrainingEnrollment` 模型没有 `session()` 关联声明，因此不用 `whereHas`，改用子查询：`->whereIn('session_id', TrainingSession::query()->select('id')->where('starts_on', '<=', $asOf)->where('ends_on', '>=', $asOf))`，其中 `$asOf = $this->asOf($request)`（在查询前算一次，最后 `$this->projection($items, $asOf)` 复用）。不修改 `TrainingEnrollment` 模型加关联。
- [ ] 前端消费适配按 Target 中列死的精确位置执行，统一模式如下（已核实各文件 import 与 `BusinessDatePicker` props）：
  - `listEnrollments(sessionId?: number | null, employmentId?: number | null, asOf?: string)`：query 对象增加 `...(asOf !== undefined && asOf !== '' ? { as_of: asOf } : {})`；所有 Panel 调用处传第三参 `props.asOf ?? businessDate()` 保证非空。`businessDate()` 内部用 `todayBusinessDate()`（`Intl.DateTimeFormat` 默认时区 `'Asia/Shanghai'`；从公司时区取更严谨处用 `todayBusinessDate(session.principal?.tenantTimezone ?? 'Asia/Shanghai')`，为最小改动各 Panel 沿用 `businessDate()` 即可，与页面原有场次列表一致）。
  - `TrainingWorkspacePage`：顶部补 `import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'` 和 `import BusinessField from '@/shared/ui/BusinessField.vue'`（已核实当前未 import 这两个）；在 `:405 </SearchPanel>` 后、`el-tabs` 前新增独立 `<div class="training-workspace__as-of">` 包 `<BusinessField label="场次业务日期">` + `<BusinessDatePicker :model-value="viewAsOf" data-testid="training-view-as-of" @change="onViewAsOfChange" />`（用 `@change` 避免 input 每敲一字就请求；`BusinessDatePicker` 已声明 `change` emit）。`viewAsOf = ref(businessDate())`，`onViewAsOfChange(value: string) { if (value !== '') { viewAsOf.value = value; void load(); } }`。`load()` 与 `reloadSessions()` 里 `listSessions` 第三参改为 `viewAsOf.value`（`:210`、`:239`）；模板给 5 个 Panel 和 `SessionOperationDrawer`（`:445`）都传 `:as-of="viewAsOf"`。因为该日期选择器不在 `TrainingSessionsPanel` 组件内部，不会触发 `TrainingWorkspaceTabs.spec.ts:583` 的 `panel.findAllComponents({ name: 'BusinessDatePicker' })` 数量为 2 断言（该断言只数 panel 内的 2 个新建表单 picker）。
  - `TrainingSessionsPanel`：现有 `:259` `watch(() => props.programId, () => void load())` 改为 `watch(() => [props.programId, props.asOf] as const, () => void load())`，不要额外再叠一条 watch 造成双请求。
  - `TrainingEnrollmentPanel`：在现有 `:266-267` watch 后加一条 `watch(() => props.asOf, () => void load())`；`load()` 内 `:143-144` 两个调用的日期参数都传 `props.asOf ?? businessDate()`（补 `businessDate` 到顶部 `../api` import）。
  - `TrainingCheckinPanel`：仅改 `:89` 的 `listEnrollments(requestSessionId, undefined, props.asOf ?? businessDate())`（`businessDate` 已在 `:14` import），并把 `:201` 的 `watch(() => props.sessionId, ...)` 改为 `watch(() => [props.sessionId, props.asOf] as const, ...)`（`:201` 原回调函数体保留原样）；不改 `listCheckins` 参数与 enrolledIds 过滤语义。
  - `TrainingExamPanel`：`loadAttemptEnrollments():155` 改 `listEnrollments(props.sessionId, undefined, props.asOf ?? businessDate())`；`:216` 的 `watch(() => [props.sessionId, props.courseId], ...)` 改 `watch(() => [props.sessionId, props.courseId, props.asOf], ...)`；`:14` 已 import `businessDate`。
  - `TrainingFeedbackPanel`：`:82` `listEnrollments(props.sessionId, undefined, props.asOf ?? businessDate())`；`:141` watch 改 `watch(() => [props.sessionId, props.asOf], () => void load(), { immediate: true })`；`:14` 已 import `businessDate`。
  - `SessionOperationDrawer`：props 加 `asOf?: string`，在 4 个 Panel（`:78`、`:87`、`:92`、`:101`）上传 `:as-of="asOf ?? businessDate()"`（顶部补 `businessDate` import，保证抽屉单独挂载不传 prop 的测试用例仍发出有效日期且行为与原来一致）。抽屉里选到的 `selectedSession` 本来就在 `viewAsOf` 有效，传 `asOf` 与场次过滤同一日期自洽。
  - `BenefitsPage`：`BusinessField` 与 `BusinessDatePicker` 均已 import。在 `:874 <template v-if="currentTab === 'plans'">` 之后、`:875` loading section 之前插入 `<div class="benefit-plan-as-of"><BusinessField label="方案业务日期"><BusinessDatePicker :model-value="planListAsOf" data-testid="benefit-plan-as-of" @change="onPlanListAsOfChange" /></BusinessField></div>`，`planListAsOf = ref(todayBusinessDate())`，`onPlanListAsOfChange(value) { if (value) { planListAsOf.value = value; void loadPlans(); } }`。`loadPlans`（`:360`）和 `loadTab('plans')` 的 `:426` `settle(listBenefitPlans(...))` 改为 `listBenefitPlans(planListAsOf.value)`。
  - `LeaveWorkspacePage`：页面 `:425` 声明“页面不读取浏览器今天”，因此默认日期**不用 `todayBusinessDate()`**，而用**响应的 as_of 或余额 asOf**：最小且符合该声明的做法是——初始不传 `as_of` 给 `getLeaveRequests`，由服务端按公司业务日返回快照；用户选择“请假业务日期”后才显式传 `as_of`。具体：新增 `leaveRequestAsOf = ref<string | null>(null)`，`load()` 的 `getLeaveRequests` 参数仅在 `leaveRequestAsOf.value !== null` 时附加 `...(leaveRequestAsOf.value !== null ? { as_of: leaveRequestAsOf.value } : {})`（保持默认请求原参数形状，`leaveWorkspaceTabs.spec.ts:348` 的 `objectContaining({scope:'all'})` 原样通过）；在 `:422` 的 `<section class="leave-workspace__meta" aria-label="请假数据业务日期">` 内追加 `<BusinessDatePicker :model-value="leaveRequestAsOf ?? ''" data-testid="leave-request-as-of" @change="onLeaveRequestAsOfChange" />`（顶部补 `import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'`），`onLeaveRequestAsOfChange(value: string)` 在 `value` 非空时写入 ref 并 `void load()`。这样既不读取浏览器今天、又默认请求形状不变，用户选日期后服务端严格按该 `as_of` 过滤。
  - `docs/openapi/openapi.yaml` 补请假列表参数（见下条）。
- [ ] 同步 `docs/openapi/openapi.yaml`：`/v1/time/leave/requests` 补列已有的 `scope`、`from`、`to`、`page`、`page_size` 参数，并说明默认按 `as_of` 过滤覆盖当天的请假区间。
- [ ] 运行所有新增/修改后端测试与前端测试 GREEN，并重跑 Step 2 的 `AssigneeEligibilityDecisionTest` 确认传 `$businessDate` 后审批资格在休假日期过滤下正常。

#### Reason

六处断点位置不同，必须逐点修复；同时守住 `secondments()` 重叠检查的默认语义、审批资格日期透传和前端未来日期可见性。

#### Risk

前端 6 个培训文件改动都是同一个 `asOf` 透传（含 `SessionOperationDrawer` 中间层，已确认报名/签到/考试/反馈主要挂载在抽屉内），模式一致；不要顺带改课程/计划列表的 as_of。休假页面修复前没有日期筛选控件，加显式业务日期选择器后既符合 `AsOf` 契约快照语义，也不会让历史/未来请假在 UI 上不可达。

#### Verification

后端运行 `SecondmentAsOfTest`、`LeaveRequestAsOfTest`、`TrainingAsOfTest`（新 3 个）+ `BenefitTest`、`SecondmentTest`、`TalentLedgerReadTest`、`AssigneeEligibilityDecisionTest`、`MovementLedgerQueryTest` + 2 个 Time 请假相关测试（`LeavePolicyAndOnBehalfTest`）全 PASS；前端运行 `TrainingWorkspaceTabs.spec.ts`、`BenefitsWorkspace.spec.ts`、`LeaveWorkspace.spec.ts`、`leaveWorkspaceTabs.spec.ts` 全 PASS（注意测试 `:580` 等断言 panel 内 `BusinessDatePicker` 数量为 2——工作区级的 `viewAsOf` 选择器放在 SearchPanel 之外、且不放在 `TrainingSessionsPanel` 内部，不会破坏该数量断言）。

### Step 9 — BUG-0183 教育及子档案退役未来生效

#### Target

- Add: `docs/adr/0050-profile-retirement-effective-date.md`（Status: Accepted，日期为批准实施当日；内容含 Context / Alternatives（直接用 superseded_at 的未来时间、定时任务、独立 DATE 字段）/ Consequences / Validation / Review triggers；遵循 AGENTS 规则 6 与 ADR-0003 时间线分离）
- Add: `backend/database/migrations/2026_12_23_230000_add_profile_retirement_effective_on.php`（已核实 `backend/database/migrations` 下不存在 `2026_12_23_*` 前缀文件，本文件名唯一可用；匿名类，前向迁移，不加 tenant_id）
- Modify: `backend/app/Modules/People/Models/EmployeeEducation.php`、`EmployeeExperience.php`、`EmployeeContact.php`、`EmployeeCertificate.php`（`$fillable` 加 `'retirement_effective_on'`；日期 cast 可选，因比较和输出按 `Y-m-d` 字符串处理，避免 Carbon 时区偏移）
- Modify: `backend/app/Modules/People/Services/EmployeeProfileService.php`（`list`、`revise`、`retire`、`payload`）
- Modify: `backend/app/Modules/People/Http/Controllers/EmployeeProfileController.php`（`retire` 的 `effective_from` 改 required）
- Modify: `backend/tests/Feature/People/EmployeeProfileRetireTest.php`
- Modify: `backend/tests/Feature/People/EmployeeChangeWorkflowAdapterTest.php`（增加未来退役安排经审批 revise 后保留的断言）
- Modify: `frontend/src/modules/people/employees/components/EmployeeProfileSection.vue`（仅处理响应 `retirement_scheduled` 提示，UI 请求体仍发送 todayBusinessDate()）
- Modify: `frontend/tests/unit/employeeProfileRetire.spec.ts`
- Modify: `docs/openapi/openapi.yaml`（四个退役 delete 操作的 `effective_from` 必填描述、响应字段 `retirement_effective_on` / `retirement_scheduled` 说明；四类 schema 如有显式 properties 则补字段）

#### Current Behavior

`effective_from` nullable 且只写 audit metadata；retire 立刻 `superseded_at=now`，列表即刻消失；`revise` replicate 当前行。Controller 和 Service 中 `retire` 第三参 `$effectiveFrom` 已存在（`?string`）。

#### Change

- [ ] ADR-0050 记录独立的有效退役日期与事务 `superseded_at` 分离（符合 ADR-0003 四时间线：业务生效日 vs UTC 版本替代时刻）。
- [ ] 红测（已核实 `PeopleTestCase:44` 注入的是 `App\Shared\Time\FrozenClock`（`backend/app/Shared/Time/FrozenClock.php`，有 `set(string|DateTimeInterface|CarbonImmutable $now): void`），`EmployeeProfileService` 与 `CompanyBusinessDate` 注入的是同一个 Clock 实例，直接调用 `$this->clock->set('2026-12-10T01:00:00Z')` 即可推进业务日，不改服务器系统时间）：
  1. 缺 `effective_from` → 422；`reason` 少于 3 字符仍 422；跨 employment 仍 404；无 capability / 缺 Idempotency-Key 原断言保留。
  2. `PeopleTestCase` 默认公司业务日为 `2026-11-23`（UTC `01:00` = Asia/Shanghai `09:00`），测试中以 `$today = '2026-11-23'` 与 `$future = '2026-12-10'` 为基准（不用原测试里写死的 `2026-11-27` 当“今天”，因为它是测试编写时的硬编码值，比 clock 晚 4 天；未来退役用例用 `$future`，当天退役用例改用 `effective_from: $today`）：提交 `effective_from=$future` → 200，返回 `retired=false`、`retirement_scheduled=true`、`retirement_effective_on='2026-12-10'`、原行 `superseded_at` 仍为 null；`GET` 列表仍能看到该行；审计 metadata `effective_from` 正确。
  3. 调 `$this->clock->set('2026-12-10T01:00:00Z')` 推进到 `2026-12-10` → `GET` 列表不再返回该行，DB 行仍存在且历史未删；旧审计与行历史保留。
  4. 未来退役安排未到期前执行 PATCH `revise`（修改 major）→ 新版本保留 `retirement_effective_on='2026-12-10'` 且在当前列表仍可见；审批通过的 revise（`EmployeeChangeWorkflowAdapterTest`）同样保留。
  5. 对已有未到期未来退役安排的行再次发新幂等键 retire → 409 `PROFILE_ALREADY_RETIRED`（沿用现有冲突口径，不提供未定义的改期 API）；同 Idempotency-Key 重放返回第一次保存的响应且 header `Idempotency-Replayed: true`。原测试 `:63` 断言两次 `superseded_at` 相等仍通过（因为今天退役两次缓存响应都是 `superseded_at: null`）。
  6. 当天退役（`effective_from: '2026-11-23'`）→ `retired=true`、`retirement_scheduled=false`、`retirement_effective_on='2026-11-23'`、立即从列表消失。旧测试 `:38` 的 `assertNotNull(superseded_at)` 改为 `assertNull($row->getAttribute('superseded_at'))` 并新增 `assertSame('2026-11-23', (string)$row->getAttribute('retirement_effective_on'))` 与 `$this->assertDatabaseHas('employee_educations', ['id' => $id])`（明确保留“未物理删除历史”的断言，同时正确对齐 ADR-0003 事务时间与业务生效日分离）。
- [ ] 迁移：四张表各加 `$table->date('retirement_effective_on')->nullable();`（不加 `after`、不加多余索引、不加 `tenant_id`；`down()` 用 `dropColumn('retirement_effective_on')`）。
- [ ] `EmployeeProfileService`：
  - `list`：非 `change_requests` 分支加：
    ```php
    $today = $this->businessDates->today()->value();
    $query->whereNull('superseded_at')->where(function ($q) use ($today) {
        $q->whereNull('retirement_effective_on')->orWhere('retirement_effective_on', '>', $today);
    });
    ```
  - `revise`：查询条件 `whereNull('superseded_at')` 保留，但增加未到期条件（与 list 相同），使未来到期后不能编辑旧版本；replicate 后显式 `forceFill(['retirement_effective_on' => $current->getAttribute('retirement_effective_on')])`。
  - `retire`：把 `?string $effectiveFrom` 改 `string $effectiveFrom`；`BusinessDate::tryFrom($effectiveFrom) === null` 时抛 `new ValidationException(['effective_from' => ['A valid effective_from date is required.']], 'The given data was invalid.', ['reason' => 'RETIRE_EFFECTIVE_DATE_REQUIRED'])`；`$row` 仍 `lockForUpdate`；若 `superseded_at !== null || $row->getAttribute('retirement_effective_on') !== null` → 409 `PROFILE_ALREADY_RETIRED`；只写 `retirement_effective_on => $effectiveFrom` 保存。计算 `$today = $this->businessDates->today()->value()`、`$scheduled = $effectiveFrom > $today`；审计 action 沿用 `'people.profile.retired'`（保持审计事件类型稳定，before/after 记录 `retirement_effective_on`、metadata 记录 `reason` / `effective_from`），返回：
    ```php
    return [
        'retired' => ! $scheduled,
        'retirement_scheduled' => $scheduled,
        'retirement_effective_on' => $effectiveFrom,
        'id' => (int) $row->getKey(),
        'employment_id' => $employmentId,
        'superseded_at' => null,
    ];
    ```
    注意 CommandRunner 会按请求 Idempotency-Key 缓存响应，重放返回完全相同的数组（即使时钟推进也不变），符合幂等契约。
  - `payload`：当 `$resource !== 'change_requests'` 时在返回数组附加 `'retirement_effective_on' => $row->getAttribute('retirement_effective_on') !== null ? (string)$row->getAttribute('retirement_effective_on') : null`（避免给无该列的 `change_requests` 响应加字段）。
- [ ] Controller `retire`：`'effective_from' => ['required', new BusinessDateRule]`；`:172` 直接 `(string) $data['effective_from']`；`:179` 传 `(string) $data['effective_from']`。同步更新 `EmployeeProfileController.php:140` 注释不再声称 superseded_at 关闭退役。
- [ ] 前端 `EmployeeProfileSection.vue`：已核实 `resourceDelete<T>`（`resourceClient.ts:115-128`）直接返回 `response.data.data`，因此写 `const result = await resourceDelete<{ retired?: boolean; retirement_scheduled?: boolean; retirement_effective_on?: string } | null>(...)`；若 `result?.retirement_scheduled === true` 则 `ElMessage.success(`${config.value.singular}已安排于 ${result.retirement_effective_on} 退役；生效前仍保留在当前档案。`)`，否则保持原 `${config.value.singular}已退役；历史版本仍保留。`。确认框文案改为“确认退役${config.value.singular} #${id}？记录不会被物理删除，历史版本仍保留；自退役生效日期起不再出现在当前档案中。请输入退役原因（至少 3 个字符）。”（原测试不断言该 prompt 全文，可在 `employeeProfileRetire.spec.ts` 补一条 mock delete 返回 `{retirement_scheduled:true, retirement_effective_on:...}` 时提示文案分支断言）。
- [ ] OpenAPI 四个退役路径（`:13587`、`:14032`、`:14275`、`:14522` 附近）同步 `effective_from` description 和响应说明，保证 OpenAPI lint/validate 通过。
- [ ] GREEN：跑 `EmployeeProfileRetireTest`、`EmployeeChangeWorkflowAdapterTest`、`EmployeeChangeRequestWorkflowTest` 与前端 `employeeProfileRetire.spec.ts`。

#### Reason

分离业务生效日与事务替代时间，满足契约必填及未来生效语义，不依赖定时任务也不篡改 append-only 版本线。

#### Risk

修改旧测试对 `superseded_at` 非空的断言属于语义对齐（该字段按 ADR-0003 是版本替代时间而非退役业务日期），必须保留“行未物理删除”断言；四个 OpenAPI operation 的 schema 若对 response `data` 有严格 required 校验需同步补字段。

#### Verification

上述 3 个后端测试文件 + 1 个前端测试 PASS；迁移在 `RefreshDatabase` 测试库上完整跑通，且 `SingleCompanyMigrationTest` 不失败。

### Step 10 — BUG-0188 报表订阅真实调度、执行与交付闭环

#### Target

**ADR / 架构清单 / 迁移 / 模型**
- Add: `docs/adr/0051-report-subscription-scheduled-execution.md`（Status: Accepted；记录 occurrence 唯一性、非特权收件人 Principal、实时重授权、运行与交付状态分离、不存报表行快照而按受权实时重建、失败由队列重试与租约恢复机制、时区与 next_run_at 推进）
- Add: `backend/database/migrations/2026_12_23_230100_create_report_subscription_executions.php`（匿名类，无 tenant_id / legal_entity_id）
- Add: `backend/app/Modules/Reporting/Models/ReportSubscriptionExecution.php`（Eloquent 模型，不使用 SoftDeletes）
- Modify: `backend/app/Shared/Architecture/ModuleBoundaryScanner.php`（`TABLE_OWNERS['Reporting']` 增加 `'report_runs'` 与 `'report_subscription_executions'`）
- Modify: `docs/01-architecture.md`（第 2 节 Reporting 行 `:35` 的 Owned tables 列表同步补 `report_runs`、`report_subscription_executions`）

**Contracts 与跨模块通知（严格 Contracts-only，仿照 PayslipPublicationNotifier 模式）**
- Add: `backend/app/Modules/Reporting/Contracts/ReportSubscriptionNotifier.php`（`notifyReady(int $recipientUserId, int $executionId): int` 返回 notificationId；实现返回 0 表示未投递）
- Add: `backend/app/Modules/Reporting/Services/NullReportSubscriptionNotifier.php`（fallback 返回 0）
- Add: `backend/app/Modules/Reporting/Contracts/ReportSubscriptionAccessChecker.php`（`canOpen(int $executionId, int $userId): bool`）
- Add: `backend/app/Modules/Engagement/Adapters/ReportSubscriptionNotifierAdapter.php`（实现 `ReportSubscriptionNotifier`）
- Modify: `backend/app/Modules/Engagement/Providers/EngagementServiceProvider.php`（`bind(ReportSubscriptionNotifier::class, ReportSubscriptionNotifierAdapter::class)`；`NotificationService` 闭包追加第 8 个位置参数 `$app->make(ReportSubscriptionAccessChecker::class)`）
- Modify: `backend/app/Modules/Reporting/Providers/ReportingServiceProvider.php`（`bindIf(ReportSubscriptionNotifier::class, NullReportSubscriptionNotifier::class)`；`bind(ReportSubscriptionAccessChecker::class, ReportSubscriptionService::class)`；`bind(ReportSubscriptionService::class, ...)` 已有绑定无需动，自动解析新依赖）
- Modify: `backend/bootstrap/app.php`（`withCommands` 数组添加 `App\Modules\Reporting\Console\RunDueSubscriptionsCommand::class`）
- Modify: `backend/app/Modules/Engagement/Services/NotificationService.php`（构造函数末尾加 `private readonly ?ReportSubscriptionAccessChecker $reportAccess = null`；`assertPayloadShape` 允许 `REPORT_READY` 且严格只有整数 `execution_id`；`invalidReason` 对 `REPORT_READY` 调 `canOpen`）

**调度 / Job / Runner / Controller / 路由 / 契约登记**
- Add: `backend/app/Modules/Reporting/Console/RunDueSubscriptionsCommand.php`（signature `reporting:subscriptions:run-due {--limit=100}`）
- Add: `backend/app/Modules/Reporting/Jobs/RunReportSubscriptionJob.php`（`ShouldQueue`、`use Queueable`，`$tries = 3`、`$timeout = 120` 与 `GenerateExportJob` 一致，小于 `retry_after=180`）
- Add: `backend/app/Modules/Reporting/Services/ReportSubscriptionRunner.php`（真正 claim、执行、写 ReportRun 关联、发通知、推进订阅排期）
- Modify: `backend/app/Modules/Reporting/Services/ReportSubscriptionService.php`（实现 `ReportSubscriptionAccessChecker`；新增 public `canOpen`、`executionContext`、`recipientAuthorizedForStoredSubscription`、`advanceNextRunAt(CarbonImmutable $scheduledFor, string $frequency, CarbonImmutable $now): CarbonImmutable`；`nextRunAt` 保持 private 但 MONTHLY/QUARTERLY 改用 `addMonthNoOverflow()` / `addMonthsNoOverflow(3)`；**保持 `listing`/`payload` 现有字段不变**）
- Modify: `backend/routes/console.php`（导入 `Illuminate\Support\Facades\Schedule`，注册 `Schedule::command('reporting:subscriptions:run-due')->everyMinute()->withoutOverlapping();`）
- Modify: `backend/app/Modules/Reporting/Http/Controllers/ReportSubscriptionController.php`（新增 `execution(Request $request, int $executionId): JsonResponse`）
- Modify: `backend/routes/api.php`（`Route::prefix('reporting')` 组内加 `Route::get('/subscription-executions/{executionId}', [ReportSubscriptionController::class, 'execution'])->middleware('capability:reporting.report.read')->name('reporting.subscription-executions.show');`）
- Modify: `backend/tests/Authorization/endpoint_matrix.php`（加 `'GET /v1/reporting/subscription-executions/{executionId}'`，capability `'reporting.report.read'`，anchor `'SELF'`（与既有 `GET /v1/reporting/subscriptions` 条目 anchor 写法核对后一致，若 subscriptions 用 SELF 此处同样用 SELF 或用数组默认 SELF），negative_tests 用 `['unauthenticated', 'no_capability', 'wrong_anchor', 'cross_anchor', 'field_or_export']`）
- Modify: `frontend/src/router/registry.ts`（**仅**给 `/reports` 条目的 `requiredApis` 数组末尾追加 `'GET /v1/reporting/subscription-executions/{executionId}'`；不改 `path`/`name`/`capability`/`requiredRead`）
  - **依据（已核实生成器源码）：** `buildServiceApis` 把不在任何页面 `requiredApis` 中的 API 归为 service_apis；若不把新 GET 放入 `requiredApis`，它会成为 `service_only` 绕过 `RequireCapability` 的页面 ACTIVE 检查（`PageCatalogRepository::exactRouteState:381`）；放入 `requiredApis` 后它归属 `reports` 页，`exactRouteState` 走 `:416` `page_codes` 检查，只要 `reports` 页面 ACTIVE 就允许访问。且 `generate_action_manifest.mjs` 只对 `WRITE_METHOD_NAMES = ['post','put','patch','delete']` 做 write-gap 检查，GET 不触发 `action-gaps.json` 写入缺口，也**不需要**改 `docs/generated/action-input.json`（该文件有 `expectedCounts: { pageActions: 210, ... }` 硬编码断言，加一行会直接使 `actions:check` FAIL）。

**前端最小消费**
- Modify: `frontend/src/modules/reporting/api.ts`（导出类型 `ReportSubscriptionExecution` 和函数 `getSubscriptionExecution(executionId: number): Promise<ReportSubscriptionExecution>`）
- Modify: `frontend/src/modules/reporting/pages/ReportsPage.vue`（处理 `route.query.subscription_execution`：调 `getSubscriptionExecution` → 设置 `selectedCode`/`asOf`/`filters` → 调已有的 `execute({ asOf: execution.asOf, filters: execution.filters })` 重算；顶部显示执行/投递状态与“按当前权限重新计算，非历史快照”提示；深链存在时 `ExportPanel` 加 `&& subscriptionExecutionId === null` 不渲染）
- Modify: `frontend/src/modules/platform/pages/NotificationsPage.vue`（`notificationSummary` 为 `REPORT_READY` 加分支文案；`notificationLink` 为 `REPORT_READY` 返回 ``/reports?subscription_execution=${executionId}``；模板 `:445` 已用 `<RouterLink v-else-if="item.link !== null" :to="item.link">` 自动渲染该链接）
- Modify: `frontend/src/modules/platform/labels.ts`（`:271` 附近加 `REPORT_READY: '报表订阅'`）

**测试与契约**
- Add: `backend/tests/Feature/Reporting/ReportSubscriptionExecutionTest.php`
- Modify: `backend/tests/Feature/Reporting/ReportSubscriptionTest.php`
- Modify: `frontend/tests/unit/ReportingWorkspace.spec.ts`（**不是** `reportWorkspace.spec.ts`——后者只 readFileSync 字符串断言不含 subroute；前者才 mount `ReportsPage` 并支持只有 `['reporting.report.read']` 无 export 的会话 mock）
- Modify: `frontend/tests/unit/NotificationFactsBoundary.spec.ts`（已核实其 `:77` mount `NotificationsPage`、mock resourceClient，是通知页面实际挂载测试）
- Modify: `docs/openapi/openapi.yaml`（新增 GET `/v1/reporting/subscription-executions/{executionId}`，`operationId: reportSubscriptionExecutionShow`，`x-capability: reporting.report.read`；schema 返回 execution 元数据与投递状态，不返回行数据）
- Read only（明确不改）: `docs/generated/action-input.json`、`docs/audit/2026-11-26-v2-action-gaps.json`、`router/index.ts`、`PageCatalog` 源码、`CapabilityCatalog.php`（不新增 capability，复用 `reporting.report.read`）。

#### Current Behavior

调度事件为空，无 command、job、runner、execution 表和运行回写；`authorizeForExecution` 无人调用；`ReportRun` 不存结果快照，只记元数据。

#### Change（全部细节已核实，按下面唯一方案编码）

- [ ] **表结构 `report_subscription_executions`（Reporting 唯一写，无 tenant_id）：**
  - `id`
  - `subscription_id`（unsignedBigInteger；普通索引）
  - `scheduled_for`（dateTime(6)，UTC）
  - `recipient_user_id`（unsignedBigInteger）
  - `definition_code`（string 80）
  - `as_of`（date；创建 occurrence 时取 `$this->businessDates->today()->value()`）
  - `filters_json`（json）
  - `status`（string 24：`QUEUED` / `RUNNING` / `COMPLETED` / `FAILED` / `CANCELLED`；Command 创建时为 `QUEUED`，runner 领取时改 `RUNNING`）
  - `report_run_id`（unsignedBigInteger nullable）
  - `attempts`（unsignedInteger default 0）
  - `worker_token`（string 64 nullable）
  - `lease_expires_at`（dateTime(6) nullable）
  - `notification_id`（unsignedBigInteger nullable）
  - `failure_reason`（string 255 nullable）
  - `started_at` / `completed_at`（dateTime(6) nullable）与 `timestamps()`
  - 唯一索引 `['subscription_id', 'scheduled_for']` 名 `'report_sub_exec_occurrence_unique'`；普通索引 `['status', 'lease_expires_at']` 名 `'report_sub_exec_lease_idx'`。
  - 模型 `protected $table = 'report_subscription_executions'`、`$fillable` 含以上业务字段、`casts`（`filters_json => 'array'`、时间戳字段 `datetime`、整数 ID `integer`）。不存报表 rows。
  - 注意：`$casts['scheduled_for'] => 'datetime'` 默认序列化为 ISO8601 带 Z，但查询比较 Eloquent 传 Carbon 即可；唯一索引在同一秒内的微秒精度下由 DB `dateTime(6)` 保证一致，`scheduled_for` 来自 `subscription.next_run_at`（读自模型 `immutable_datetime` cast 的同一 Carbon 实例），重复 firstOrCreate 时 where 条件用 `'scheduled_for' => $subscription->next_run_at` 即可命中相同值。

- [ ] **投递状态读取（不落库重复状态）：**
  - execution 的 `status` 只表示“报表运行”状态（`COMPLETED` 表示报表运行成功；`notification_id` 非空且 ledger SENT 才表示外部投递成功）。
  - 详情 API 的 `deliveryStatus` / `deliveryError` 通过注入 `App\Modules\Platform\Contracts\NotificationDeliveryLedger`（只读调用 `findForNotification($notificationId, $recipientUserId)`，这是跨模块 Contracts 接口，arch scanner 允许）实时查询；既有订阅 `listing`/`payload` 不新增字段（保持 `ReportSubscriptionTest` 现有断言与 M03 订阅元数据语义）：
    - `notification_id === null` 且 `status === 'COMPLETED'` → `'PENDING'`（尚未创建投递记录）；
    - 找到 record → `$record->status->value`（`SENT` / `FAILED` / `PENDING` 等实际枚举值）和 `$record->lastError`；
    - 未找到 record（如 Null notifier fallback 返回 0 时）→ `'UNAVAILABLE'`。

- [ ] **AccessChecker 与实时权限：**
  - `ReportSubscriptionService implements ReportSubscriptionAccessChecker`：
    - 新增 public `canOpen(int $executionId, int $userId): bool`：查 execution（无则 false）→ `(int)$execution->recipient_user_id !== $userId` 返回 false → 查对应 `ReportSubscription`（`ReportSubscription::query()->whereKey(...)->first()`，Eloquent SoftDeletes 自动排除 deleted_at，无则 false）→ `! (bool)$subscription->active` 返回 false → 调本类已有的私有 `recipientCanRead($userId)` 返回布尔值。同时确认 definition 在 catalog 中 active（`$this->reports->definition($execution->definition_code)` 在未知时抛异常，包 try/catch 返回 false，与 `recipientCanRead` 风格一致）。
    - 新增 public `executionContext(\App\Modules\IAM\Contracts\Principal $principal, int $executionId): array`：查 execution；不满足 `$execution !== null` 或 `(int)$execution->recipient_user_id !== $principal->userId()` 或 subscription 不 active / 已软删，抛 `NotFoundOrForbiddenException`（404 隐藏存在性，非收件人含 owner 均不可看）；再用 `$this->authorizer->permits($principal, 'reporting.report.read', $this->businessDates->today()->value())` 复核收件人当前会话权限（注意：服务层现有 authorizer 接口方法是 `permits` 还是 `allows`？`ReportSubscriptionService:300` 用的是 `$this->authorizer->permits(...)`，沿用 `permits`），false 则抛 `NotFoundOrForbiddenException`（或 `AuthorizationException`——为与测试“撤权后访问被拒”一致，这里抛 `NotFoundOrForbiddenException` 让状态 404，OpenAPI 和测试统一断言 404 或 403 之一：选 `NotFoundOrForbiddenException` 统一 404）。通过后调用上面 `deliveryStatus` 组装函数返回 camelCase 数组：`executionId, subscriptionId, definitionCode, asOf, filters, status, failureReason, reportRunId, deliveryStatus, deliveryError, notificationId, completedAt`（日期用 `toIso8601ZuluString()`）。
  - `NotificationService` 改动（3 处）：
    1. 构造函数末尾加 `private readonly ?ReportSubscriptionAccessChecker $reportAccess = null`（顶部 `use App\Modules\Reporting\Contracts\ReportSubscriptionAccessChecker;`）。
    2. `assertPayloadShape` 在 `PAYSLIP_PUBLISHED` 后加：`if ($type === 'REPORT_READY') { $allowed = ['execution_id']; ... 非空 execution_id 且为正整数 ... }`（与 NOTICE 分支同样写法，非法抛 `InvalidArgumentException`）。
    3. `invalidReason` 在 `PAYSLIP_PUBLISHED` 后、`return null` 前加：`if ($type === 'REPORT_READY') { $executionId = (int)($payload['execution_id'] ?? 0); $checker = $this->reportAccess ?? app(ReportSubscriptionAccessChecker::class); return $executionId > 0 && $checker->canOpen($executionId, (int)$principal->userId()) ? null : '订阅报表不可访问或您已不再拥有查看权限。'; }`。`invalidReason` 由 `listForUser` 与 `markRead`（`:272`）调用，保持两处正常（额外一次只读权限检查无副作用）。
  - `EngagementServiceProvider` 注入 Adapter 绑定和 `NotificationService` 第 8 参；`ReportSubscriptionNotifierAdapter` 实现：
    - 构造注入 `NotificationService $notifications`；
    - `notifyReady(int $recipientUserId, int $executionId): int` 调 `$this->notifications->notify([$recipientUserId], 'REPORT_READY', ['execution_id' => $executionId], 'report-subscription-execution:'.$executionId)`（该方法返回 `list<int>`，取 `$ids[0] ?? 0` 返回）。

- [ ] **Runner 唯一确定流程（`ReportSubscriptionRunner::run(int $executionId): void`）：**
  - 构造函数注入：`ReportSubscriptionService $subscriptions`（用于复用再授权/排期函数或新增 package-public 方法）、`ReportService $reports`、`AccessSubjectStateDirectory $subjects`、`ReportSubscriptionNotifier $notifier`、`Clock $clock`。
  - 步骤 A（短事务领取，返回执行参数快照或 null）：
    - `DB::transaction` 内 `ReportSubscriptionExecution::query()->whereKey($executionId)->lockForUpdate()->first()`；
    - 若 null 返回 null。
    - 若 `status === 'COMPLETED'`：如果 `notification_id !== null`（非 0）直接返回 null（已处理完，外部投递重试由现有 NotificationAdmin 或队列自身重试负责，不在此处循环）；若 `notification_id === null`（说明上次 report 成功但 notifier 抛异常后 job 被重试，或者上次在 commit 后写 notification_id 前崩溃）→ 释放锁后跳到步骤 D 仅补发通知（把 `$needNotifyOnly = true` 标记返回，并在步骤 D 写回 notification_id 时用 `whereNull('notification_id')` 条件更新防并发覆盖）。
    - 若 `status === 'CANCELLED'` 返回 null。
    - 若 `status === 'RUNNING'` 且 `lease_expires_at !== null && $lease_expires_at->isFuture()`（相对 clock now）返回 null（其他 worker 持有中）。若 `lease_expires_at` 已过（僵死）或 status 是 `FAILED`（队列自动重试同 job）允许领取。
    - 领取：生成 `Str::random(64)` token，写 `status='RUNNING', attempts=attempts+1, worker_token=$token, lease_expires_at=now+150s, failure_reason=null`（不改 started_at 若非 null，首次才设），保存。返回 `['token'=>$token, 'execution'=>$execution->fresh()]`。
  - 步骤 B（事务内复核订阅与收件人再授权 + 跑报表并标记完成，全部 DB 操作同事务原子提交）：
    - `DB::transaction(function () use ($executionId, $token) { ... })`：
      - 先锁 subscription：读 execution 拿 `subscription_id` → `ReportSubscription::query()->whereKey($subId)->lockForUpdate()->first()`（Eloquent 软删行查不到返回 null）；再重新锁 execution（固定顺序：sub 后 exec，Command 扫描也只锁 subscription 单行，无环）并校验 `worker_token === $token && status === 'RUNNING'`，不符直接返回（防租约已被别的 worker 接管）。
      - 若 subscription 为 null、`!active` 或 `(int)$subscription->recipient_user_id !== (int)$execution->recipient_user_id`：写 execution `status='CANCELLED', completed_at=now, worker_token=null, lease_expires_at=null`，提交返回（`last_run_at` 不动；`next_run_at` 已由步骤 C 在创建 occurrence 时推进，本分支不再改动排期、不调用外部发送）。
      - 收件人实时再授权：在 `ReportSubscriptionService` 新增 public 方法 `recipientAuthorizedForStoredSubscription(ReportSubscription $subscription): bool`（内部复用 `$this->recipientCanRead((int)$subscription->recipient_user_id)`；若 false 则按原 `authorizeForExecution` 的审计格式写一条 `action='reporting.subscription.execution_denied'`、`actorUserId = (int)$subscription->owner_user_id`（与原 `authorizeForExecution` 一致，保持审计 shape）、`aggregateType='report_subscription'`、`aggregateId=(int)$subscription->id`、`metadata=['reason'=>'RECIPIENT_NOT_AUTHORIZED']`）。返回 false 时把 execution 标 `FAILED`、`failure_reason='RECIPIENT_NOT_AUTHORIZED'`、`completed_at=now`、清锁，提交返回（不抛异常，避免队列对永久撤权重试）。
      - 通过后调用 `$this->reports->run(new ReportSubscriptionPrincipal((int)$subscription->recipient_user_id, $this->subjects->currentAuthVersion((int)$subscription->recipient_user_id)), (string)$subscription->definition_code, (string)$execution->as_of, (array)$execution->filters_json)`。`ReportService::run` 的返回 `$result` 里含 `runId`（与 `requested_by = recipientUserId` 一致）。这里直接传 `$subscription` 存储的 `definition_code` / `filters_json`（它与创建时的 occurrence 参数一致；若用户中途改了 frequency 但过滤改了，为保证本次 occurrence 是订阅当前配置，可以用 `$subscription->definition_code` 与 `$subscription->filters_json` 并以 `$execution->as_of` 作为业务日——选 `$subscription` 当前 `definition_code/filters_json` 作为“rebuilt at execution time”语义，写 execution 的 `definition_code`/`filters_json` 也同步更新为实际运行值）。
      - 成功：更新 `$subscription` 的 `last_run_at = $this->clock->now()`；更新 execution `status='COMPLETED', report_run_id = $result['runId'], definition_code/filters_json 为实际运行值, completed_at = now, worker_token=null, lease_expires_at=null` 并保存。
    - 捕获 `DB::transaction` 外的 `\Throwable`（非前述主动 return 的正常路径）：在 catch 内开一个独立小事务按 `$executionId + worker_token` 把仍持锁的 RUNNING execution 标 `FAILED`、`failure_reason = mb_substr($e->getMessage(), 0, 255)`、`completed_at = now`、清 `worker_token/lease_expires_at`；**然后不 rethrow（正常 handle 返回）**，让本次调度留下可见 FAILED 记录，不因临时性投影异常每分钟无限重试（下一期排期仍会按周期运行；管理员可在证据中排查 failure_reason）。
  - 步骤 C（`next_run_at` 由谁在何时推进——统一在 Command 创建 occurrence 时推进，不在 runner 推进，消除崩溃卡死与并发覆盖）：
    - 在 Command 的订阅短事务内：`lockForUpdate` 锁 `ReportSubscription`（条件 `active=true` 且 `next_run_at <= now`），用 `ReportSubscriptionExecution::query()->firstOrCreate(['subscription_id'=>$sub->id, 'scheduled_for'=>$sub->next_run_at], ['recipient_user_id'=>..., 'definition_code'=>..., 'filters_json'=>..., 'as_of'=>..., 'status'=>'QUEUED', 'attempts'=>0])` 创建/取得 occurrence：
      - 状态集合固定为 `QUEUED / RUNNING / COMPLETED / FAILED / CANCELLED`；runner 步骤 A 对 `status === 'QUEUED'`、`status === 'FAILED'`（队列自动重试同 job）或 `status === 'RUNNING' && lease_expires_at <= now` 可领取并改为 `RUNNING`；`RUNNING && lease_expires_at > now` 直接 return。
      - 同一订阅短事务内把 `next_run_at` 推进到未来：调用 `ReportSubscriptionService::advanceNextRunAt($subscription->next_run_at, $subscription->frequency, $now)`，其实现为 `$cursor = $scheduledFor; for ($i=0; $i<1000 && !$cursor->greaterThan($now); $i++) { $cursor = $this->nextRunAt($cursor, $frequency); } return $cursor;`；`nextRunAt` 内部 DAILY 用 `addDay()`、WEEKLY 用 `addWeek()`、MONTHLY 用 `addMonthNoOverflow()`、QUARTERLY 用 `addMonthsNoOverflow(3)`。推进到 `$cursor > $now` 后写回 `subscription.next_run_at` 保存。加一条 `2027-01-31` MONTHLY 下一期为 `2027-02-28` 的断言（修复月末 31 号 `addMonth` 溢到 3 月的 bug，同步用于 create/update 的 `nextRunAt`）。
      - 收集 `$executionIds[] = (int)$createdExecution->id`；事务结束后在循环外统一 `dispatch((new RunReportSubscriptionJob($id))->afterCommit())`（所有 occurrence 都已 commit，显式 afterCommit 双重保险）。
      - 同一 Command 额外扫描最多 `$limit` 条“租约已过期的僵死 RUNNING” execution（`status='RUNNING' AND lease_expires_at < now`，orderBy id）也 dispatch 一次 `RunReportSubscriptionJob`（仅当本次 `--limit` 剩余额度允许；Command 统计 total dispatched 不超 `--limit`）。
      - 测试证明：Command 连续运行两次（中间 runner 未跑或已跑），对同一 occurrence 只产生 1 行 execution、1 行 ReportRun；`subscription.next_run_at` 始终推进到未来。

- [ ] **Runner 步骤 D（通知，在步骤 B 事务提交后执行）：**
  - 步骤 B 成功提交后（用局部变量 `$completedToken` 记录成功路径）调用：
    ```php
    $notificationId = $this->notifier->notifyReady($recipientUserId, $executionId);
    if ($notificationId > 0) {
        ReportSubscriptionExecution::query()
            ->whereKey($executionId)
            ->whereNull('notification_id')
            ->update(['notification_id' => $notificationId, 'updated_at' => $this->clock->now()]);
    }
    ```
  - 步骤 A 若遇到 `status === 'COMPLETED' && empty(notification_id)` 也直接执行步骤 D 补发通知（然后 return）。
  - 若 notifier 抛异常：步骤 D 不吞异常，向外抛给 Job handle，让 Laravel 队列按 `$tries=3` 重试（重入 runner 时因 execution 已是 COMPLETED 且 notification_id 为空，只走补发分支，绝不会重复写 ReportRun）。

- [ ] **Runner 与 `ReportService::run` 在事务内的核验（已核实）：** `ProjectionBuilder::ensure`（`:47-79`）和 `rebuildFromWorkforce`（`:88-`）只做 Contracts 读取（`workforce->rows`、`payroll->available` 等只读端口）和 DB `ProjectionRow` 写；`metrics->query` 与 `ReportRun::create`、`auditSensitive` 均为 DB 操作，无外部网络/邮件副作用，因此步骤 B 把 `$this->reports->run` 放进 `DB::transaction` 安全且原子（不会残留孤儿 ReportRun）。

- [ ] **新增只读详情接口：**
  - `ReportSubscriptionController::execution`：直接 `return ApiResponse::ok($this->subscriptions->executionContext($this->principals->resolve(), $executionId));`（顶部补 `use App\Shared\ApiResponse;`）。
  - `ReportSubscriptionService::payload` 与 `listing` 保持现有字段不变（订阅列表仍是订阅元数据），只在 `executionContext` 返回执行与投递详情。

- [ ] **OpenAPI 新 GET 契约：**
  - `docs/openapi/openapi.yaml` 在 `/v1/reporting/subscriptions` 附近添加：
    - path `/v1/reporting/subscription-executions/{executionId}`，get，`operationId: reportSubscriptionExecutionShow`，tags `[Reporting]`，summary `'Read a subscription execution and its current delivery status'`，parameter `executionId` path integer min 1 required，responses `200`（Envelope + data object 含 executionId/subscriptionId/definitionCode/asOf/filters/status/deliveryStatus 等，schema 描述明确不含报表行）、`401/403/404` 引用现有 components responses；`x-capability: reporting.report.read`。加 `x-action-label: 查看订阅执行结果`（与现有 GET 风格一致，但不写入 `action-input.json`）。

- [ ] **测试（按顺序写红测→实现→绿）：**
  1. 先落迁移、模型、`TABLE_OWNERS` + `docs/01-architecture.md`、ADR-0051 空骨架文件（让 RefreshDatabase 能跑迁移）。
  2. 在 `ReportSubscriptionExecutionTest`（继承 `ReportingTestCase`，复用 `$this->seedSyntheticWorkforce()`、`$this->authenticate(...)`、`$this->grant(...)`）写用例：
     - `test_due_command_creates_unique_occurrence_and_advances_next_run_at`（`Queue::fake()`）：新建订阅后模型把 `next_run_at` 改为 `$clock->now()->subMinute()`，连跑两次 `$this->artisan('reporting:subscriptions:run-due')`，断言 `report_subscription_executions` 恰 1 行、状态 `QUEUED`、`next_run_at` 已 > now，`Queue::assertPushed(RunReportSubscriptionJob::class, 1)`（注意 `Queue::assertPushed` 计数含第一次运行，两次 command 共 push 1 次）。
     - `test_runner_executes_with_recipient_authority_once_and_records_real_delivery_status`：收件人为 `narrow_user`（有 ORG_UNIT `reporting.report.read`），删掉其 `reporting.export` 权限 binding 或新建只有 `reporting.report.read` 的 recipient（`seedSyntheticWorkforce` 的 narrow_user 若带 export 就删其 `reporting.export`/`reporting.export.read` AuthorityBinding 并 `Cache::flush()`），command 直接同步调用 runner（不用 Queue::fake）后：execution status `COMPLETED`、`report_runs` 恰 1 行且 `requested_by` = recipient ID、`notification_id` 非空；`report_subscription_executions` 只有 1 行；再手动 `runner->run($id)` 一次，ReportRun 数和 Notification 数不增；详情 `deliveryStatus` 在无 provider 配置时为 `FAILED`（`UnavailableExternalNotificationChannel` 失败回执），再 bind 一个返回 `NotificationReceipt` 成功的匿名 `ExternalNotificationChannel` 重跑新的订阅执行，`deliveryStatus` 为 `SENT`。
     - `test_revoked_or_paused_or_deleted_subscription_does_not_run_report`：分别对三个独立订阅测撤权（删除 AuthorityBinding + Cache flush，断言 execution `FAILED`、无 ReportRun、`reporting.subscription.execution_denied` 审计存在）、暂停（`active=false` 在 command 扫描阶段直接不建 execution；若入队后暂停则 runner 标 `CANCELLED`）、软删（同理 `CANCELLED`）。
     - `test_execution_context_is_only_readable_by_current_recipient_with_live_read_grant`：本人（用 `actingAs` / `Principal` session 走真实 `getJson`）GET 200 含 `executionId`/`deliveryStatus` 且不含 `rows`；owner（非 recipient）GET 404；另一用户 404；删除收件人 read 权限并 Cache flush 后本人 GET 404（同时 inbox `listForUser` 中该 `REPORT_READY` 通知 `valid=false`、`payload=[]`）。
     - `test_report_ready_payload_is_identifier_only`：直接调 `NotificationService::notify([$uid], 'REPORT_READY', ['execution_id'=>$id, 'rows'=>[]], ...)` 断言抛 `InvalidArgumentException`。
     - `test_month_end_monthly_schedule_does_not_overflow_to_next_next_month`：`2027-01-31T00:00:00Z` 的排期推进得到 `2027-02-28`（不溢到 3 月）。
  3. 实现剩余代码与 provider/route/console/endpoint_matrix（`endpoint_matrix` 条目精确为：`'anchor' => 'SELF'`、`'negative_tests' => ['unauthenticated', 'no_capability', 'wrong_anchor', 'field_or_export']`），跑后端 `ReportSubscriptionExecutionTest`、`ReportSubscriptionTest` GREEN。另外用 grep 在 `backend/tests/Feature` 找包含 `NotificationService` / `NotificationAdmin` 的测试文件并在 Step 完成记录中列出，选真实存在的运行（若没列在 Target，运行现有文件不算修改文件）。
  4. 前端实现（`api.ts` 的 `getSubscriptionExecution` 用 `resourceGet<unknown>(...)` 规范化返回对象，`definitionCode`/`asOf`/`filters` 等字段做安全默认）：
     - `ReportsPage.vue`：
       - 新增 `const subscriptionExecution = ref<ReportSubscriptionExecution | null>(null)`、`const subscriptionExecutionError = ref('')` 和 computed `subscriptionExecutionId`（从 `route?.query?.subscription_execution` 解析正整数，非正整数为 null）；
       - 在 `load()` 末尾（`finally` 之后或 `try` 成功 `resetFilters` 之后，确保 `definitions.value` 已填充）调 `void openSubscriptionExecution()`：检查 `subscriptionExecutionId !== null` 且 `canRead.value && canUiRead.value` → 调 `getSubscriptionExecution(subscriptionExecutionId)`；成功后先设 `subscriptionExecution.value = execution`，`selectedCode.value = execution.definitionCode`（若 catalog 有该 definition），再直接 `await execute({ asOf: execution.asOf, filters: { ...execution.filters } })`（已核实 `execute(payload)` 在 `:134-159` 会覆盖 `asOf.value` 和 `filters` 并调 `runReport`；注意若 `execution.status !== 'COMPLETED'` 则不调用 `execute`，只设 `runError` 提示对应中文原因如“订阅报表尚未成功完成”）。
       - 模板在 `result` 区块之前（例如 `ReportRunner` 后）加 `<el-alert v-if="subscriptionExecution" type="info" :closable="false" data-testid="subscription-execution-banner">`，显示 `运行状态 {{ subscriptionExecution.status }} · 投递状态 {{ subscriptionExecution.deliveryStatus }}；报表结果按你当前权限实时重新计算，非历史快照`。
       - `ExportPanel` 的 `v-if` 改为 `selectedDefinition && subscriptionExecutionId === null && session.uiCan('reporting.report', 'export') && canExport`。
     - `NotificationsPage.vue`：`notificationSummary` 加 `if (item.type === 'REPORT_READY') return '订阅报表已生成，点击查看看板重算结果。';`；`notificationLink` 在开头判断 `if (item.type === 'REPORT_READY') { const id = item.payload.execution_id; const numeric = typeof id === 'number' ? id : Number(id); return Number.isSafeInteger(numeric) && numeric > 0 ? `/reports?subscription_execution=${numeric}` : null; }`（`labels.ts` 补 `REPORT_READY: '报表订阅'`）。
     - 前端测试写在 `ReportingWorkspace.spec.ts` 与 `NotificationFactsBoundary.spec.ts`（Target 已列，不用 `reportWorkspace.spec.ts`）：
       - `ReportingWorkspace.spec.ts`：用 `router.push('/reports?subscription_execution=55')`（参考该 spec `mountWithSession` 如何传 query，看其 `router` 配置）mock `GET /v1/reporting/subscription-executions/55` 返回 `definitionCode/asOf/filters/status='COMPLETED'/deliveryStatus='FAILED'`、`resource.post` 返回 `reportResult()`，会话只给 `['reporting.report.read']` 与 UI `reporting.report:read`，断言 `resource.post` 被调 `/v1/reporting/run` 且 body `as_of` 为 execution 的 asOf、`export-panel` 不存在、banner 显示投递 FAILED 与重算提示。
       - `NotificationFactsBoundary.spec.ts`：mock inbox 返回一条 `type: 'REPORT_READY', payload: { execution_id: 55 }`（已核实 `InboxNotification.type` 是 `string`，`notifications.ts`/`api/index.ts` 无需改；`labels.ts:265-272` 的 `NOTIFICATION_TYPES` 加 `REPORT_READY: '报表订阅'` 即可），断言文案与 `href` 包含 `/reports?subscription_execution=55`。

#### Reason

严格按模块边界打通 scheduler → command → queue → runner → ReportRun → Engagement 通知 → 实时投递状态与受权重算页面，不把“写了 next_run_at”当作执行闭环，也不为交付而破坏导出权限或单写者原则。

#### Risk

- `ReportService::run()` 内部 `$this->projections->ensure($asOf)` 已核实为只读 Contracts（`WorkforceReportingDirectory::rows`、`PayrollCostDirectory::available` 等）+ `ProjectionRow` 的 DB 事务写入（`ProjectionBuilder.php:47-94`），无外部网络/邮件副作用，放进步骤 B 的 `DB::transaction` 安全；projection 重建在长事务中耗时受公司单体数据量约束，Job timeout 120s 与 `retry_after=180` 匹配。
- `withoutOverlapping()` 默认使用 cache lock；单机/文件/Redis cache 均可用，且数据库唯一索引 `(subscription_id, scheduled_for)` 已兜底去重。
- `RunReportSubscriptionJob` 在 testing 环境的默认 queue driver 若是 `sync`，Command 内 dispatch 会立即同步执行——测试断言队列时用 `Queue::fake()`，测试执行闭环时直接用同步/直接调用 runner，区分清楚。
- `NotificationService` 构造第 8 参数为可选 nullable，默认测试手工 new 不受影响；provider 显式传第 8 参。

#### Verification

- 后端：`ReportSubscriptionExecutionTest`、`ReportSubscriptionTest`、`RetentionTest`（确认 Reporting 表归属修改无副作用）、`NotificationAuditWorkspaceTest`（若实际文件名不同以 glob 为准）、`arch:test`、`capability:audit`、`phpstan`。
- 前端：`ReportingWorkspace.spec.ts`、`NotificationFactsBoundary.spec.ts`、typecheck。
- 真实闭环在 Step 12 于隔离/受控环境用真实 `schedule:work` 或 `schedule:run` + `queue:work redis`（或实际配置的 queue connection）验证，无真实外部 provider 时如实记录外部投递为 FAILED（无 provider）而非 SENT。

### Step 11 — 契约、生成物与受影响工程门禁

#### Target

- Modify: `docs/openapi/openapi.yaml`（前述 Step 累积变更；此处统一运行 lint/validate，不新增无关接口改动）
- Modify via generators only:
  - `frontend/src/generated/api.ts`（`pnpm openapi:generate`）
  - `frontend/src/generated/pageActions.ts`
  - `backend/app/Modules/IAM/Authorization/pageActions.generated.php`
  - `backend/app/Modules/IAM/Authorization/registeredResources.generated.php`
  - `docs/generated/page-actions.json`
  - `docs/generated/registered-resources.json`
  - `docs/implementation/v27/resource-contract.json`
  - `docs/implementation/v27/action-disposition.csv`
  - `docs/audit/2026-11-26-v2-route-disposition.md`（**仅当** `scripts/generate_route_disposition.mjs` 或 route coverage gate 要求重新生成时）
- Modify via Pint（仅限本次实际改动的 PHP 文件）: 只格式化 git diff 涉及的 PHP 文件，不运行全库 reformat。
- Modify: 本计划第 4、7 节（在 Coding 完成后一次性更新，见 Global Constraints）。
- Add: 新证据文件（仅记录非敏感验证输出到 `evidence/audit-defect-remediation-20261223/`）。

#### Current Behavior

OpenAPI、route capability、action manifest、registered resources、前端 generated API 和 endpoint_matrix 必须一致；`RequireCapability` 还会用 `PageCatalogRepository::exactRouteState` 查询 route/capability 页面激活状态。

#### Change

- [ ] 已核实的新路由映射：`/v1/reporting/subscription-executions/{executionId}` 通过 Step 10 在 `frontend/src/router/registry.ts` 的 `/reports.requiredApis` 中登记为页面读 API（`PageCatalogRepository::ownershipFor` 返回 `page_codes: ['reports']`，页面 ACTIVE 时 `exactRouteState` active；GET 不进 write-gap 清单）。**不要**修改 `docs/generated/action-input.json` 或 `docs/audit/2026-11-26-v2-action-gaps.json`。
- [ ] 运行生成器（仓库根目录，顺序固定）：
  - `pnpm openapi:generate`（重新生成 `frontend/src/generated/api.ts`）
  - `pnpm actions:generate`（重新生成 `pageActions`/`registeredResources`/`resource-contract`/`action-disposition` 等；由于新 GET 已进 `registry.requiredApis`，它出现在 `registeredResources.generated.php` 的 `required_apis` 与 `service_apis` 变化中，`pageActions` 数量 210 与 writeGaps 49 不变）
  - 检查 `git status` 与 `git diff --stat`：只保留与本计划语义相关的生成物差异；如果生成器因为当前基线其他漂移改动了无关大段，先停下核对（不 commit、不删除他人改动），在 Notes 说明基线已有生成物差异并询问是否只提交本批相关生成物。
- [ ] 按顺序执行门禁（全部真实记录退出码；任一失败先修复本批引起的问题，基线原有问题在复现前先验证或对比基线后如实写 FAIL/既有失败，不改 `|| true`）：

后端（工作目录 `backend/`，Pint 用仓库 `vendor/bin/pint`）：
```bash
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never <所有本批涉及测试文件列表>
../.tools/php/php.exe vendor/bin/pint --dirty
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
../.tools/php/php.exe artisan capability:audit
../.tools/php/php.exe artisan arch:test
```
（`pint --dirty` 会格式化未提交的全部 dirty PHP 文件——由于开工前工作区无其他 dirty PHP 文件，只有本批改动 PHP 会被格式化，安全；若执行中外部新增了无关 dirty PHP，改为对显式文件列表逐个运行 `vendor/bin/pint <files>`。）

契约与前端（工作目录：仓库根）：
```bash
pnpm openapi:lint
pnpm openapi:validate
pnpm actions:check
pnpm openapi:check
pnpm typecheck
pnpm lint
pnpm test:unit
pnpm --dir frontend run build
```
以及根目录静态脚本（V2.7/AGENTS 规则要求 arch/capability，route coverage 因动 registry/action 也需跑）：
```bash
node scripts/audit_route_coverage.mjs
node scripts/audit_page_model.mjs
node scripts/audit_action_manifest.mjs
```

- [ ] 全量 `pnpm gate:all` 视真实环境情况运行并如实记录结果；AGENTS 规则 22 说明 V2.7 不强制 full `gate:all`，若本批改动触发 `gate:all` 中与本批无关的历史 real-evidence gate 失败，记录具体失败 gate 名称和原始退出码，不伪报 PASS，也不为了过 gate 去改无关测试或真实证据文件。

#### Reason

保证 API 契约、路由能力、页面权限编译白名单、前端类型与实际代码同步，避免运行时 `RequireCapability` 或静态 gate 因元数据漂移拒绝正常请求。

#### Risk

`registeredResources` 重生成可能影响数据库目录版本（V2.7 catalog_version）：代码编译白名单变更后，若真实部署数据库 catalog_version 不一致会 fail closed。Step 12 在真实环境验证前必须按项目现有安全流程处理 catalog sync（不自动加 `--accept-security-reduction`，若提示会收窄既有 demo.hr 授权则停下报告，不强行发布目录）。

#### Verification

上述命令退出码均为 0（或明确标注经核实的基线既有失败及本批新增为 0）；所有生成文件出现在最终 Changed Files Tracking 中且与实际 git diff 一致。

### Step 12 — 最小真实闭环与最终报告

#### Target

- Add（仅在隔离或用户明确批准的受控环境产生；不写旧 evidence 目录）：
  - `evidence/audit-defect-remediation-20261223/verification-summary.txt`
  - `evidence/audit-defect-remediation-20261223/api-db-evidence.json`
  - `evidence/audit-defect-remediation-20261223/browser-verification.json`
  - `evidence/audit-defect-remediation-20261223/scheduler-worker-evidence.txt`
  - 必要截图（同目录，文件名清晰，不含真实个人数据）
- Modify: 本计划第 4、5、7 节（一次性填写真实修改清单、勾选实际完成的 checklist、写 Execution Log）
- Read only: `docs/testing/后台管理系统全量测试与缺陷审计报告.md`（不修改冻结正文）、既有 evidence 目录、部署配置。

#### Current Behavior

当前部署 `71d14338` 状态仍为 `NOT ACCEPTED`；工作树 HEAD 为 `9a00e139`。未重新部署的工作树代码与运行中容器不是同一版本，旧端口直接打到的还是旧代码。

#### Change

- [ ] **先确认运行环境边界（硬性停点）：**
  - 当前部署容器若仍跑 `71d14338` 镜像，本地工作树修改不会自动生效。部署同源环境（重新构建镜像/启动隔离栈）属于会影响本地运行容器与数据库的操作，**执行 Step 12 部署前先向用户确认目标环境（复用现有本地测试栈还是另起隔离栈）以及是否允许重新构建部署**。在获得确认前，不重启现有 stack、不清库、不执行 `--force` 生产迁移或破坏数据库的 `migrate:fresh`。
  - 数据库目录发布检查：确认代码 `catalog_version` 与 DB 发布版本关系；若需同步目录，先跑 dry-run/预检确认不减少任何现有有效授权；遇到需要 `--accept-security-reduction` 的情况立即停止并请用户裁决。
- [ ] **真实 API + 数据库 + 页面闭环（全部使用新前缀 `AI_TEST_FIX_20261223_*` 合成数据，避免复用 R62 已污染的异常样本当正向对照；所有未来/到期日期推进均使用容器绑定 `App\Shared\Time\FrozenClock`（已存在，测试/隔离环境通过 `Clock::class` 注入）或提前安排的真实日期，不改宿主机时钟、不手工写业务表伪造结果）：**
  1. **BUG-0184：** 新建合法福利方案与 v1/v2 参保（时间有效），正式 API 登记月份费用，跑真实工资批次 lock/calculate（在隔离环境使用合成任职），核对 `payroll_input_snapshots`、工资条扣款/单位成本与未锁定状态，随后正式冲正验证 netting。
  2. **BUG-0186：** 用正式接口/既有种子流程建立用户到 manager employment 的 `WORKFLOW_APPROVER` 关联（不建 IDENTITY），排该用户批准休假覆盖案例业务日，指派审批任务后用其会话审批 → 409 `ASSIGNEE_INELIGIBLE`，DB 无 decision；admin 带足长理由 override 成功；休假结束业务日后恢复可审批。测试结束后按正式流程恢复临时改动（如停用临时账号）。
  3. **福利三缺陷：** `employer_rate=1.250000` 422；方案区间前完全不相交的参保 422；已有合法参保对完全失效月份登记交易 409；合法月份 201 后正式冲正归零（净影响为 0）。
  4. **培训三缺陷：** 课程 A 报名签到后对课程 B 已发布考试提交成绩 409；取消报名后新签到 409；终态场次新报名 409；同课程考试正向 complete 成功且分数来源正确。
  5. **宿主两缺陷：** 同一 INACTIVE 宿主分别对借调和直接任职 POST → 422 且 DB 无 assignment 新增；合法宿主 201。
  6. **合同两缺陷：** 过期合同详情 `display_status=EXPIRED` 且 `allowed_actions` 不含 amend/terminate，原终止/amend 写入仍 409；同 code 发布 v2 后再发布 v1 → 409 且列表中 v2 保持 PUBLISHED。
  7. **候选人分页：** 新建 ≥4 个合成候选人（带合成邮箱避免哈希冲突），实测 `page=1/2&page_size=2` 切分与非法参数 422；Chromium 打开候选人工作区翻页和看板分页。
  8. **六端点 as_of：** 用新合成区间数据分别请求多个业务日，核对 ID 集合、total、回显 as_of；浏览器检查培训业务日期选择、福利方案业务日期选择。
  9. **BUG-0183：** 对合成教育记录提交未来日期（如明天）退役 → 200 `retirement_scheduled=true` 且当日列表仍可见；缺 `effective_from` → 422；另测当日退役正常消失。（未来日期自然跨天等待不作为测试阻塞；未来跨日自动消失的可控时钟证据已在 Step 9 PHPUnit 覆盖，实机若要立即验证跨日需可注入测试时钟的隔离环境，否则跨日部分如实标 NOT RUN，不以改服务器时钟伪造。）
  10. **BUG-0188：** 在隔离栈让运行中的 `php-scheduler`（`schedule:work`）与 `php-worker`（`queue:work redis`）真实运行；先用 `php artisan schedule:list` 确认 `reporting:subscriptions:run-due` 已注册。使用隔离环境容器绑定 `FrozenClock` 把业务时间推进到已创建订阅的 `next_run_at` 之后（或创建后等到其真实到期；不使用手工 SQL 改 `next_run_at` 冒充真实调度），观察到 `report_subscription_executions` 与 `report_runs` 各 1 行、通知 inbox 收到 `REPORT_READY`，点击通知进入 `/reports?subscription_execution=<id>` 按收件人权限重新计算展示结果；核对 `notification_deliveries` 在无外部 provider 时为 FAILED 且页面如实显示未送达而非已发送。验证完毕用正式 DELETE 删除该订阅。
- [ ] 证据脱敏：不保存 Cookie、CSRF token、Authorization header、真实手机号/身份证号；request_id 和业务对象 ID 可保留。
- [ ] 一次性更新本文档：
  - 用 `git status --porcelain` 和 `git diff --name-only` 列出所有真实修改/新增文件，填入第 4 节（File / Action / Change），把初始预填的计划文件行也改为实际结果，不保留未修改文件、不漏生成物；
  - 第 5 节按真实验证结果勾选或保持未勾（未执行写 NOT RUN）；
  - 第 7 节为每个完成的 Step 写 `### Step N Completed`（Modified / Changes / Reason / Verification），未完成或阻塞 Step 写明原因；
  - 若有 Plan Adjustment 已全部记录在第 6 节并获用户确认。
- [ ] 在对话输出用户要求的最终报告格式：`# Implementation Result` → `## Changed Files`（File / Change）→ `## Completed Plan Steps` → `## Verification` → `## Notes` → `## Final Summary`。

#### Reason

满足 V2.5/V2.7 “证据不能由 fast path 推断”及审计的 NOT ACCEPTED 基线纪律；同时把高风险部署动作显式置于用户确认之下。

#### Risk

本地 stack 重建、数据库迁移与 IAM catalog 版本同步是共享状态变更，未经确认不执行。无法完成的实机项必须写 NOT RUN，本批代码完成与全量验收通过必须明确区分。

#### Verification

证据文件落盘可读、内容脱敏且与本次实际运行输出一致；所有未执行项标记 NOT RUN；最终报告中的每条 PASS 都有对应命令或 API/DB/浏览器记录支撑。

---

## 4. Changed Files Tracking

> **记录规则：** 本节为 Coding 全部完成后的一次性最终记录，取自 `git status --porcelain` / `git diff --name-only` / `git ls-files --others --exclude-standard` 的真实输出（80 个 Modify + 21 个 Add = 101 个文件）。未修改文件不在表内。未产生的生成物（`pageActions.ts`、`pageActions.generated.php`、`docs/generated/page-actions.json`、`docs/implementation/v27/action-disposition.csv`、`docs/generated/action-input.json`、`docs/audit/2026-11-26-v2-action-gaps.json`）确认未变，故不列出。

### 4.1 后端产品代码（Modify，35）

| File | Action | Change |
| ---- | ------ | ------ |
| `backend/app/Modules/Payroll/Services/BenefitService.php` | Modify | 费率上限 1.000000 拒绝（`BENEFIT_RATE_OUT_OF_RANGE`）；`listPlans` 按 as_of 半开过滤；参保与方案窗口相交校验（`BENEFIT_ENROLLMENT_OUTSIDE_PLAN`）；月份对参保/方案窗口相交校验（`BENEFIT_PERIOD_OUTSIDE_VALIDITY`）；createEnrollment/reviseEnrollmentIfChanged/createTransaction 内锁定 plan |
| `backend/app/Modules/People/Contracts/AssignmentDirectory.php` | Modify | `secondments($employmentId = null, $asOf = null)` 增加可选 as_of，默认语义不变 |
| `backend/app/Modules/People/Services/AssignmentDirectoryService.php` | Modify | 仅当 as_of 非空时叠加 `AsOfQuery::whereValidOn` |
| `backend/app/Modules/People/Services/AssignmentService.php` | Modify | 构造改为注入 `AssignmentHostValidator`，任职写入前校验宿主组织有效 |
| `backend/app/Modules/People/Services/PeopleEmploymentWriterService.php` | Modify | `createAssignment` 写入前调用 `AssignmentHostValidator::assertHostValid` |
| `backend/app/Modules/People/Services/ContractLifecycleService.php` | Modify | `publishTemplate` 按 template code 锁定全部版本，旧草稿反超已发布版本返回 409 `TEMPLATE_VERSION_REGRESSION` |
| `backend/app/Modules/People/Services/EmployeeProfileService.php` | Modify | 四类子档案按 `retirement_effective_on` 过滤当前档案；`revise` 复制未到期退役日期；`retire` 写业务生效日并接受未来日期，二次退役 409 |
| `backend/app/Modules/People/Http/Controllers/EmployeeProfileController.php` | Modify | `retire` 的 `effective_from` 改为必填 `BusinessDateRule`，payload 透传生效日 |
| `backend/app/Modules/People/Http/Controllers/EmploymentContractController.php` | Modify | 过期合同详情从 `allowed_actions` 移除 amend/terminate |
| `backend/app/Modules/People/Models/EmployeeEducation.php` | Modify | `retirement_effective_on` 加入 fillable |
| `backend/app/Modules/People/Models/EmployeeExperience.php` | Modify | `retirement_effective_on` 加入 fillable |
| `backend/app/Modules/People/Models/EmployeeContact.php` | Modify | `retirement_effective_on` 加入 fillable |
| `backend/app/Modules/People/Models/EmployeeCertificate.php` | Modify | `retirement_effective_on` 加入 fillable |
| `backend/app/Modules/People/Providers/PeopleServiceProvider.php` | Modify | 绑定 `ApproverEmploymentDirectory` → `EloquentApproverEmploymentDirectory` |
| `backend/app/Modules/Workflow/Services/EmploymentAssigneeEligibility.php` | Modify | 审批人任职证据改经 `ApproverEmploymentDirectory`；休假读取传案例业务日 |
| `backend/app/Modules/Workflow/Providers/WorkflowServiceProvider.php` | Modify | 构造注入 `ApproverEmploymentDirectory` |
| `backend/app/Modules/Talent/Services/TrainingService.php` | Modify | `enroll` 对非 SCHEDULED 场次新报名 409 `TRAINING_SESSION_NOT_ENROLLABLE`（已存在报名仍 REPLAY）；`complete` 只统计已发布且归属匹配的 attempt；`sessions` 支持 as_of |
| `backend/app/Modules/Talent/Services/TrainingLifecycleService.php` | Modify | `checkin` 锁报名行，新建签到要求 ENROLLED/ATTENDED（`TRAINING_ENROLLMENT_NOT_ACTIVE`），已有签到的首次签退保持可用 |
| `backend/app/Modules/Talent/Services/TrainingExamAttemptService.php` | Modify | 考试与报名场次/课程归属校验，不匹配 409 `TRAINING_EXAM_SESSION_MISMATCH` |
| `backend/app/Modules/Talent/Services/RecruitmentFunnelService.php` | Modify | 候选人列表 SQL 侧 status/search/talent_pool 过滤 + `forPage` 分页 + total |
| `backend/app/Modules/Talent/Http/Controllers/RecruitmentFunnelController.php` | Modify | 候选人分页参数校验（page/page_size 1..100、talent_pool 布尔严格校验） |
| `backend/app/Modules/Talent/Http/Controllers/TrainingController.php` | Modify | 场次列表按 as_of 过滤；报名列表按 as_of 限定所在场次区间 |
| `backend/app/Modules/Time/Services/LeaveRequestService.php` | Modify | `forEmployment` 与 `scopedRequests` 支持 as_of 日期过滤 |
| `backend/app/Modules/Time/Http/Controllers/LeaveController.php` | Modify | `requests` 透传 as_of |
| `backend/app/Modules/Lifecycle/Services/SecondmentService.php` | Modify | 投影按 as_of 取借调（重叠检测保持默认全量语义） |
| `backend/app/Modules/Reporting/Services/ReportSubscriptionService.php` | Modify | 实现 `ReportSubscriptionAccessChecker`；新增 `canOpen` / `executionContext` / `advanceNextRunAt`；投递状态实时读 `NotificationDeliveryLedger` |
| `backend/app/Modules/Reporting/Http/Controllers/ReportSubscriptionController.php` | Modify | 新增 `execution` 详情动作 |
| `backend/app/Modules/Reporting/Providers/ReportingServiceProvider.php` | Modify | 注册 checker/notifier/runner，并向订阅服务注入 `NotificationDeliveryLedger` |
| `backend/app/Modules/Engagement/Services/NotificationService.php` | Modify | `REPORT_READY` 载荷只允许 `execution_id`；失效判定改走 `canOpen`（撤权后通知不可打开） |
| `backend/app/Modules/Engagement/Providers/EngagementServiceProvider.php` | Modify | 通知服务注入存取检查器；绑定 `ReportSubscriptionNotifier` → `ReportSubscriptionNotifierAdapter` |
| `backend/app/Shared/Architecture/ModuleBoundaryScanner.php` | Modify | Reporting 表归属加入 `report_subscription_executions` |
| `backend/bootstrap/app.php` | Modify | 注册 `RunDueSubscriptionsCommand` |
| `backend/routes/api.php` | Modify | 新增 `GET /v1/reporting/subscription-executions/{executionId}`（`capability:reporting.report.read`） |
| `backend/routes/console.php` | Modify | `Schedule::command('reporting:subscriptions:run-due')->everyMinute()->withoutOverlapping()` |
| `backend/app/Modules/IAM/Authorization/registeredResources.generated.php` | Modify | 生成物：reports 页 `required_apis` 增加新 GET |

### 4.2 后端测试（Modify，15）

| File | Action | Change |
| ---- | ------ | ------ |
| `backend/tests/Unit/Workflow/EmploymentAssigneeEligibilityTest.php` | Modify | 改用 `FakeApproverEmploymentDirectory`；新增"案例业务日传给休假读取器"与"WORKFLOW_APPROVER 关联也算任职证据"两例 |
| `backend/tests/Feature/Workflow/AssigneeEligibilityDecisionTest.php` | Modify | setUp 绑定真实 `ApproverEmploymentDirectory`；managerCase 支持 IDENTITY / WORKFLOW_APPROVER 两种关联；新增纯审批关联不可审批与无休假可审批两例 |
| `backend/tests/Feature/Payroll/BenefitPayrollInputTest.php` | Modify | 新增历史重复版本只计一次、冲正后不入工资两例；补齐 2027 法定参数播种 |
| `backend/tests/Feature/Platform/BenefitTest.php` | Modify | 新增费率上限与参保/月份越界拒绝、方案列表按 as_of 过滤两例 |
| `backend/tests/Feature/Talent/TrainingLifecycleTest.php` | Modify | 新增取消报名不得新签到、终态场次拒绝新报名且保留 replay 两例；旧夹具改为先激活报名 |
| `backend/tests/Feature/Talent/TrainingExamAttemptSourceTest.php` | Modify | 新增跨课程考试拒绝、无场次同课程考试通过、无归属考试拒绝、结业忽略历史跨课程 attempt 四例 |
| `backend/tests/Feature/Talent/RecruitmentFunnelTest.php` | Modify | 新增 SQL 分页与非法分页 422、talent_pool 过滤两例 |
| `backend/tests/Feature/Talent/TalentLedgerReadTest.php` | Modify | 查询补显式 `as_of`，配合默认业务日过滤 |
| `backend/tests/Feature/People/CrossLegalEntityTest.php` | Modify | 新增 INACTIVE 宿主与未覆盖窗口宿主两例（直接任职） |
| `backend/tests/Feature/People/EmploymentContractApiTest.php` | Modify | 新增过期合同详情不提供 amend/terminate 一例 |
| `backend/tests/Feature/People/ContractLifecycleTest.php` | Modify | 新增旧草稿不能覆盖新已发布版本一例 |
| `backend/tests/Feature/People/EmployeeProfileRetireTest.php` | Modify | 重写为 8 例：当日退役、未来退役、修订保留、replay、二次退役、非法日期、跨员工 404、权限 |
| `backend/tests/Feature/People/EmployeeChangeWorkflowAdapterTest.php` | Modify | 新增已批准修正确保留计划退役日期一例 |
| `backend/tests/Feature/Lifecycle/SecondmentTest.php` | Modify | 新增 INACTIVE 宿主与未覆盖窗口宿主两例；查询补 `as_of` |
| `backend/tests/Authorization/endpoint_matrix.php` | Modify | 登记新 GET 的 capability/anchor/否定用例 |

### 4.3 契约与文档（Modify，5）

| File | Action | Change |
| ---- | ------ | ------ |
| `docs/openapi/openapi.yaml` | Modify | 新增订阅执行详情路径；补福利费率/参保/缴款、合同模板发布、培训报名/签到/考试、候选人分页的 reason 与参数说明；请假列表补 scope/from/to/page/page_size |
| `docs/01-architecture.md` | Modify | Reporting 表归属同步 `report_subscription_executions` |
| `docs/generated/registered-resources.json` | Modify | 生成物：新 GET 进入 reports 页 required/service APIs |
| `docs/implementation/v27/resource-contract.json` | Modify | 生成物：资源契约随 registeredResources 同步 |
| `frontend/src/generated/api.ts` | Modify | 生成物：`pnpm openapi:generate` 重写 |

### 4.4 前端源码（Modify，18）

| File | Action | Change |
| ---- | ------ | ------ |
| `frontend/src/router/registry.ts` | Modify | reports 页 `requiredApis` 加入新 GET，使页面拥有该读路由 |
| `frontend/src/modules/reporting/api.ts` | Modify | 新增 `ReportSubscriptionExecution` 类型与 `getSubscriptionExecution` |
| `frontend/src/modules/reporting/pages/ReportsPage.vue` | Modify | 支持 `?subscription_execution=` 深链：按收件人权限重算、非 COMPLETED 不伪造结果、深链时隐藏导出面板 |
| `frontend/src/modules/platform/labels.ts` | Modify | `NOTIFICATION_TYPES` 补 `REPORT_READY` |
| `frontend/src/modules/platform/pages/NotificationsPage.vue` | Modify | `REPORT_READY` 摘要与跳转 `/reports?subscription_execution=<id>` |
| `frontend/src/modules/platform/api/settings.ts` | Modify | `listBenefitPlans(asOf)` 发送 `as_of` |
| `frontend/src/modules/platform/pages/BenefitsPage.vue` | Modify | 方案页新增业务日期选择器并驱动列表重载 |
| `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue` | Modify | 请假列表新增业务日期过滤（scope=self/all） |
| `frontend/src/modules/talent/recruiting/pages/CandidateWorkspacePage.vue` | Modify | 候选人列表接入服务端分页与 total，筛选/重置回到第 1 页 |
| `frontend/src/modules/talent/training/api.ts` | Modify | `listEnrollments` 支持 as_of |
| `frontend/src/modules/talent/training/pages/TrainingWorkspacePage.vue` | Modify | 培训工作区新增业务日期选择器并透传给各面板 |
| `frontend/src/modules/talent/training/components/TrainingSessionsPanel.vue` | Modify | 接收 asOf 并按其重载场次 |
| `frontend/src/modules/talent/training/components/TrainingEnrollmentPanel.vue` | Modify | 接收 asOf 并按其重载场次与报名 |
| `frontend/src/modules/talent/training/components/TrainingCheckinPanel.vue` | Modify | 接收 asOf 并按其重载报名 |
| `frontend/src/modules/talent/training/components/TrainingExamPanel.vue` | Modify | 接收 asOf 并按其重载报名 |
| `frontend/src/modules/talent/training/components/TrainingFeedbackPanel.vue` | Modify | 接收 asOf 并按其重载报名 |
| `frontend/src/modules/talent/training/components/SessionOperationDrawer.vue` | Modify | 接收 asOf 并透传给 4 个面板 |
| `frontend/src/modules/people/employees/components/EmployeeProfileSection.vue` | Modify | 退役提示区分"已安排于某日退役"与"已退役" |

### 4.5 前端测试（Modify，7）

| File | Action | Change |
| ---- | ------ | ------ |
| `frontend/tests/unit/RecruitmentWorkspace.spec.ts` | Modify | 新增候选人分页两例（翻页/筛选回第 1 页）；旧断言 page_size 100 → 20 |
| `frontend/tests/unit/ReportingWorkspace.spec.ts` | Modify | 新增订阅执行深链两例（重算并隐藏导出、未完成不伪造结果） |
| `frontend/tests/unit/NotificationFactsBoundary.spec.ts` | Modify | 新增 REPORT_READY 通知跳转一例 |
| `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts` | Modify | 新增按业务日期重载场次与报名一例 |
| `frontend/tests/unit/BenefitsWorkspace.spec.ts` | Modify | 新增方案列表业务日期一例 |
| `frontend/tests/unit/leaveWorkspaceTabs.spec.ts` | Modify | 新增请假业务日期过滤一例 |
| `frontend/tests/unit/employeeProfileRetire.spec.ts` | Modify | 新增"报告计划退役日期而非谎称已消失"一例 |

### 4.6 新增文件（Add，21）

| File | Action | Change |
| ---- | ------ | ------ |
| `backend/app/Modules/People/Contracts/ApproverEmploymentDirectory.php` | Add | 审批人任职证据 Contract：`employmentIdsForApprover(userId, businessDate): list<int>` |
| `backend/app/Modules/People/Services/EloquentApproverEmploymentDirectory.php` | Add | 基于 `employment_user_links`（IDENTITY + WORKFLOW_APPROVER）与 `AsOfQuery::whereValidOn` 的实现 |
| `backend/app/Modules/People/Services/AssignmentHostValidator.php` | Add | 宿主组织存在/ACTIVE/覆盖任职窗口的统一校验（`ORG_UNIT_NOT_ACTIVE` 等 reason） |
| `backend/app/Modules/Reporting/Models/ReportSubscriptionExecution.php` | Add | 订阅到期 occurrence 模型：状态机、租约、通知与失败原因字段 |
| `backend/app/Modules/Reporting/Contracts/ReportSubscriptionNotifier.php` | Add | 跨模块通知 Contract：`notifyReady(recipientUserId, executionId): int` |
| `backend/app/Modules/Reporting/Contracts/ReportSubscriptionAccessChecker.php` | Add | 存取检查 Contract：`canOpen` / `recipientAuthorizedForStoredSubscription` |
| `backend/app/Modules/Reporting/Services/NullReportSubscriptionNotifier.php` | Add | 未配置 Engagement 时的空实现，保证不误报已投递 |
| `backend/app/Modules/Engagement/Adapters/ReportSubscriptionNotifierAdapter.php` | Add | Reporting Contract → Engagement `NotificationService` 适配器（`REPORT_READY`） |
| `backend/app/Modules/Reporting/Services/ReportSubscriptionRunner.php` | Add | 租约认领 + 收件人权限重算 + 事务内落 ReportRun + 提交后通知 |
| `backend/app/Modules/Reporting/Jobs/RunReportSubscriptionJob.php` | Add | 队列任务（tries 3 / timeout 120）驱动 Runner |
| `backend/app/Modules/Reporting/Console/RunDueSubscriptionsCommand.php` | Add | `reporting:subscriptions:run-due`：到期订阅生成唯一 occurrence、推进 next_run_at、重派过期租约 |
| `backend/database/migrations/2026_12_23_230000_add_profile_retirement_effective_on.php` | Add | 四张子档案表增加 `retirement_effective_on` DATE |
| `backend/database/migrations/2026_12_23_230100_create_report_subscription_executions.php` | Add | 新表 + `(subscription_id, scheduled_for)` 唯一键 + `(status, lease_expires_at)` 索引 |
| `backend/tests/Fakes/FakeApproverEmploymentDirectory.php` | Add | 单测 fake，委托 `FakePersonEmploymentDirectory` |
| `backend/tests/Feature/Lifecycle/SecondmentAsOfTest.php` | Add | 借调投影 as_of 过滤（含边界与开放结束） |
| `backend/tests/Feature/Time/LeaveRequestAsOfTest.php` | Add | 请假 Reader 与 scope=all 的 as_of 过滤 |
| `backend/tests/Feature/Talent/TrainingAsOfTest.php` | Add | 培训场次/报名 as_of 过滤 |
| `backend/tests/Feature/Reporting/ReportSubscriptionExecutionTest.php` | Add | 订阅调度/执行/投递闭环 8 例（唯一 occurrence、幂等、撤权拒绝、暂停取消、收件人限定、payload 形状、月末推进） |
| `docs/adr/0050-profile-retirement-effective-date.md` | Add | 子档案退役使用业务生效日而非事务时间的 ADR |
| `docs/adr/0051-report-subscription-scheduled-execution.md` | Add | 订阅按 occurrence 在收件人权限下执行的 ADR |
| `docs/plans/2026-12-23-audit-defect-remediation-implementation-plan.md` | Add | 本计划文档（含本次一次性结果记录） |

## 5. Verification Checklist

> 勾选（`[x]`）仅代表本会话真实执行过对应命令/测试并看到通过结果；未执行项写 `NOT RUN` 并说明原因，不以 fast path 推断为 PASS（AGENTS 规则 22）。命令与断言数见第 7 节。

### 主流程验证

- [x] Step 1：历史重复福利版本在真实计算/快照/工资条/单位成本中只计一次；冲正后快照 `benefits` 为空。证据：`BenefitPayrollInputTest` 新增两例（`BENEFIT_SYNTHETIC` 160000 扣款、`BENEFIT_SYNTHETIC_EMPLOYER` 640000 单位成本）。
- [x] Step 2：纯 WORKFLOW_APPROVER 关联审批人在案例业务日休假时不可审批且无 decision；无休假时可审批；休假读取器收到案例业务日；IAM identity 关联查询未被扩大。证据：`EmploymentAssigneeEligibilityTest`（20 tests）、`AssigneeEligibilityDecisionTest`。
- [x] Step 3：0/1.000000 费率通过、1.250000 拒绝；参保与方案完全不相交拒绝；月份越出参保/方案窗口拒绝、合法月份通过；冲正与冻结 run 保护不变。证据：`BenefitTest` 新增两例 + `PayrollImportHandlersTest` 回归。
- [x] Step 4：课程 B 考试不能用于课程 A 报名；无归属考试拒绝；跨课程历史 attempt 不驱动结业；取消报名新签到拒绝、已有签到首次签退保持；终态场次新报名拒绝且已存在报名仍 replay。证据：`TrainingLifecycleTest`、`TrainingExamAttemptSourceTest`。
- [x] Step 5：直接任职与借调均拒绝 INACTIVE 与未覆盖全窗宿主；合法宿主通过；直接入口与 People writer 校验一致。证据：`CrossLegalEntityTest`、`SecondmentTest` 各两例。
- [x] Step 6：过期合同详情 `allowed_actions` 不含 amend/terminate，有效合同保留；旧模板反向发布 409 且高版本保持 PUBLISHED。证据：`EmploymentContractApiTest`、`ContractLifecycleTest`。
- [x] Step 7：候选人 page/page_size 切分与 total 正确，非法参数 422，status/search/talent_pool 过滤生效；前端列表与看板可翻页、筛选重置回第 1 页。证据：`RecruitmentFunnelTest` 两例、`RecruitmentWorkspace.spec.ts` 两例。
- [x] Step 8：借调、请假（指定员工与 scope=all）、福利方案、培训场次、培训报名六条读路径按 as_of 过滤且边界日正确；前端可切换历史/未来业务日期。证据：`SecondmentAsOfTest`、`LeaveRequestAsOfTest`、`TrainingAsOfTest`、`BenefitTest`、4 个前端 spec。
- [x] Step 9：四类子档案退役 `effective_from` 必填；未来退役在到期日前可见且修订保留日期、到期日起消失；当日退役、幂等 replay、二次退役 409、跨员工 404、权限保护正常。证据：`EmployeeProfileRetireTest`（8 例）、`EmployeeChangeWorkflowAdapterTest`。
- [x] Step 10（自动化部分）：到期订阅生成唯一 occurrence、执行一次 ReportRun、投递状态与运行状态分离、详情不含报表行、撤权收件人 FAILED 且无 ReportRun、暂停/删除 CANCELLED、详情仅收件人可读、月末推进 2027-01-31 → 2027-02-28。证据：`ReportSubscriptionExecutionTest`（8 tests / 67 assertions）。
- [ ] Step 10（实机部分）：真实 `schedule:work` + `queue:work` 驱动产生 execution/ReportRun/`REPORT_READY` 通知 —— **NOT RUN**（需部署同源环境，见 Step 12）。

### 关联流程验证

- [x] 福利导入正常路径不回归：`PayrollImportHandlersTest` 在受影响批次中通过。
- [x] `secondments()` 默认（不传 asOf）语义不变：重叠检测与 `LifecycleCaseListService` 状态分类仍按全量读取，`SecondmentTest` 通过。
- [x] 请假 `forEmployment` 日期过滤后，审批资格传案例业务日无回归；差旅/考勤 Reader 未改动（`git diff` 未含其文件）。
- [x] `PeopleEmploymentWriter::createAssignment` 新守卫下，员工创建/入职/调动 Effect 合法路径正常（People 与 Lifecycle 套件通过）。
- [x] 审批资格在真实 `EloquentApproverEmploymentDirectory` 下通过测试，容器无循环依赖（`AssigneeEligibilityDecisionTest` 使用真实绑定）。
- [x] 新表已登记 `ModuleBoundaryScanner::TABLE_OWNERS` 与 `docs/01-architecture.md`，迁移无 `tenant_id` / `legal_entity_id`（`arch:test` OK，迁移文件已核对）。
- [x] `REPORT_READY` 通知 payload 仅 ID（多余键被拒），非收件人详情 API 拒绝，无 provider 时不标 SENT（`deliveryStatus` 非 SENT）。
- [ ] 管理员在投递重试成功后详情 `deliveryStatus` 反映最新状态 —— **NOT RUN**（未配置外部 provider，无重试路径实测）。
- [x] 合同列表、岗位目录日期过滤与 `BenefitReferenceController` 参考接口未改（`git diff` 不含这些文件）。

### 边界情况验证

- [x] 半开区间终点排除（福利 `effective_to` 当天不含）与闭日历区间终点包含（请假 `to_date` 当天含、场次 `ends_on` 当天含）分别测试通过。
- [x] 开放结束（`null` 与 `9999-12-31`）在任职资格用例中分别覆盖。
- [ ] 闰日与单日区间 —— **NOT RUN**（本批未新增该夹具）。
- [x] 同键幂等与重复调度唯一键：`(subscription_id, scheduled_for)` 唯一约束 + replay 断言通过。
- [ ] 容量并发、租约过期重派、租约 token 防旧 worker 覆盖 —— **NOT RUN**（未做多进程并发实测）。
- [x] 模板同 code 多版本锁顺序不回退（反超发布 409）。
- [ ] 不同 code 模板互不干扰、空候选人页（page=999）、空 as_of total=0、sourceHash 稳定性 —— **NOT RUN**。
- [x] 公司时区跨 UTC 午夜：请假 as_of 与业务日期解析沿用既有 `CompanyBusinessDate` 测试基线，未回归。

### Test / Build / Lint / Typecheck

- [x] 受影响 PHPUnit 文件全部通过（21 个文件，165 tests / 1429 assertions，含新增的 `GapCompletionCapabilityMatrixTest`，见第 7 节）。
- [x] 受影响 Vitest 文件全部通过（7 个文件 183 用例；另全量 `pnpm test:unit` 152 文件 / 1596 用例通过）。
- [x] Pint 对本批改动 PHP 执行完成（`--dirty`，含末次 `endpoint_matrix.php`）。
- [x] PHPStan 通过（0 error；曾出现的测试 fake「只写不读」告警已改为闭包记录后消除）。
- [x] `php artisan capability:audit` 通过（新 GET 显示 GUARDED）。
- [x] `php artisan arch:test` 通过（7 条既有非阻断警告）。
- [x] `node deploy/scripts/openapi-lint.mjs` 与 `pnpm openapi:validate` 通过（353 paths / 453 operations / 3.1.0；18 warnings 与基线一致）。
- [x] `pnpm actions:check`、`pnpm openapi:check`、`node scripts/audit_action_manifest.mjs` 通过（38 页 / 210 page actions / 49 service actions / 49 write gaps / 0 capability gaps）。
- [x] `node scripts/audit_route_coverage.mjs`、`node scripts/audit_page_model.mjs` 通过（exit 0，failures 空）。
- [x] `pnpm typecheck` 通过。
- [x] `pnpm lint` 通过（`--max-warnings=0`）。
- [x] `pnpm test:unit` 通过（152 文件 / 1596 用例）。
- [x] 前端 production build（`VITE_API_MODE=http pnpm --dir frontend run build`）通过。
- [ ] 最小真实闭环（Step 12，隔离/受控同源环境）—— **NOT RUN**：需用户确认是否重建本地栈/同源部署并迁移数据库；本会话未重启 stack、未跑生产迁移。
- [x] 新 GET `/v1/reporting/subscription-executions/{executionId}` 已加入 `reports.requiredApis` 并重生成 `registeredResources`；未改 `action-input.json` / `action-gaps.json`。
- [ ] 全量 `pnpm gate:all` —— **NOT RUN**：用户明确表示不需要全量后端测试，仅以定向测试与前端单测为证据（AGENTS 规则 22 不强制 `gate:all`）。
- [ ] 后端全量 PHPUnit —— **NOT RUN**：按用户指示中止，替代证据为 20 个受影响文件的定向运行。

## 6. Plan Adjustment

> 本节记录执行中与本计划不一致的落地差异。格式固定为：原计划 / 新发现 / 为什么需要调整 / 新增修改范围 / 用户确认状态。Coding 期间未触发暂停确认的动作，在此如实补记，不做事后补记式合规。

### 6.1 新增测试 fake：`backend/tests/Fakes/FakeApproverEmploymentDirectory.php`

- **原计划：** Step 2 只写「同步 fake 目录」，未列出新增文件名。
- **新发现：** `EmploymentAssigneeEligibility` 构造签名新增 `ApproverEmploymentDirectory` 参数，单测需要该 Contract 的测试实现；既有 `FakePersonEmploymentDirectory` 只实现 `PersonEmploymentDirectory`，语义不同不宜混用。
- **为什么需要调整：** 不新增 fake 则单测无法构造，且复用人员目录 fake 会掩盖「审批人任职证据」与「人员任职证据」是两条来源的事实。
- **新增修改范围：** 仅测试支持文件，委托 `FakePersonEmploymentDirectory::employmentByUser`，无生产代码。
- **用户确认：** 未在 Coding 中暂停（自动测试支持文件、零生产影响），收尾补记，等待追认。

### 6.2 Step 4 测试落点：改 `TrainingLifecycleTest.php`，未改 `TrainingEnrollmentLifecycleTest.php` / `TrainingExamSessionTest.php`

- **原计划：** Modify `TrainingLifecycleTest`… 实际计划写的是 `TrainingEnrollmentLifecycleTest.php`，并要求「按需」补 `TrainingExamSessionTest.php`。
- **新发现：** 本批 BUG-0189/0190/0191 的报名/签到/签退既有用例实际位于 `backend/tests/Feature/Talent/TrainingLifecycleTest.php`；`TrainingEnrollmentLifecycleTest.php` 不含这些渲染/生命周期断言，`TrainingExamSessionTest.php` 无需改动即保持通过。
- **为什么需要调整：** 把新用例放到已承载同组语义的文件里，避免同一行为分散在两个文件维护；`TrainingExamSessionTest.php` 无必要改动（计划本身标注「不强制改」）。
- **新增修改范围：** `backend/tests/Feature/Talent/TrainingLifecycleTest.php`（+ 已声明的 `TrainingExamAttemptSourceTest.php`）。
- **用户确认：** 未在 Coding 中暂停（同模块测试归位、无范围扩大），收尾补记，等待追认。

### 6.3 Step 5 宿主校验用例落点：未新建 `AssignmentHostValidityTest.php`

- **原计划：** Add `backend/tests/Feature/People/AssignmentHostValidityTest.php`，并 Modify `CrossLegalEntityTest.php`。
- **新发现：** `CrossLegalEntityTest` 已集中覆盖「直接任职 + 组织有效性 + 日期窗口」组合，`SecondmentTest` 已集中覆盖借调宿主；新建独立文件会重复其夹具与鉴权 setup。
- **为什么需要调整：** 复用既有夹具更贴近最小改动原则；两个入口（直接任职 / 借调）各自有专属文件，断言位置更清晰。
- **新增修改范围：** `backend/tests/Feature/People/CrossLegalEntityTest.php`、`backend/tests/Feature/Lifecycle/SecondmentTest.php` 各加两例。
- **用户确认：** 未在 Coding 中暂停（测试落点变化、断言不减），收尾补记，等待追认。

### 6.4 行尾规范化（非功能改动）

- **原计划：** 未涉及。
- **新发现：** 多个被编辑文件（openapi、若干 .vue/.ts、training 面板）在 Windows 下被写成 CRLF，导致 `git diff` 相对仓库 LF 基线膨胀到 40937 行、真实改动仅 2639 行。
- **为什么需要调整：** 保持仓库行尾一致，避免审阅与后续合并噪声。
- **新增修改范围：** 仅还原这 18 个文件的行尾为 LF，无内容变化。
- **用户确认：** 无需确认（无内容变化），补记备查。

### 6.5 未执行的计划动作

- Step 12 实机闭环、证据文件 `evidence/audit-defect-remediation-20261223/*`、全量 `pnpm gate:all`、后端全量 PHPUnit：**NOT RUN**（前者需用户批准部署/迁移共享环境；后者用户明确表示不需要）。因此本次未创建任何证据文件，也未把未执行项写成 PASS。

## 7. Execution Log

### Phase 1 — Implementation Plan Created & Self-Reviewed (2nd Pass)

**Modified:**

- `docs/plans/2026-12-23-audit-defect-remediation-implementation-plan.md`（Add 后经两轮自检修订；本阶段只改计划文档，未改任何业务代码/测试/迁移）。

**Changes:**

- 将 Mini Plan 转为 12 个顺序执行 Step，含 Target / Current Behavior / Change / Reason / Risk / Verification。
- 按用户自检要求对照需求方案（V2.4 设计说明书、M03/M14/M17 计划、ADR-0003、AGENTS.md）、审计原文与源码完成自检并直接修订文档（详见下方自检记录）。
- 明确 Coding 前等待批准、Coding 后一次性更新 Changed Files Tracking 与 Execution Log、部署等共享环境动作单独确认的规则。

**Verification（本次自检实际执行的只读核对，非代码测试）:**

- 核对 git 状态：HEAD `9a00e139` 未变，`git status --short` 仅有本计划文件未跟踪，无其他工作区改动。
- 对照 ADR-0003 与 `AsOfQuery.php`：修正初稿在 `AsOfQuery` 增加闭区间/nullable helper 的提议，改为各 owning query 直接写谓词，不违反 ADR 半开区间单一 helper 原则。
- 对照 `TrainingService`、`TrainingLifecycleService`、`TrainingExamAttemptService`、`TrainingExamAttemptSourceTest`：收紧考试 course 匹配真值表（保留 `course_id=null` 的既有场次考试夹具和通用考试），签到只对新建签到要求 ENROLLED/ATTENDED（保留已有签到 checkout），沿用既有 `TRAINING_EXAM_SESSION_MISMATCH` 错误码。
- 对照 `AssignmentDirectory` 全部调用方：发现 `secondments()` 被 `SecondmentService:87` 重叠检查和 `LifecycleCaseListService:412` 复用，改为可选 `$asOf = null` 参数避免破坏重叠与状态分类。
- 对照 `BenefitReferenceController` 与 `BenefitImportHandler`：统一方案/参保/月份半开有效区间比较，参保采用报告 §37.33 的“非空相交”最小边界，不扩大到“必须整段被方案包含”。
- 对照 `EmploymentAssigneeEligibilityTest` 与 `EmploymentController`：补全单测构造器同步修改项；修正 BUG-0194/0195 编号映射为报告 §B / R62 权威口径（直接=0194、借调=0195）。
- 对照 `ModuleBoundaryScanner::TABLE_OWNERS`、`docs/01-architecture.md`、`SingleCompanyMigrationTest` 和 `PayslipPublicationNotifier` 模式：补入新表归属登记与文档同步、迁移禁带 tenant_id、跨模块通知使用 Reporting Contract + Engagement Adapter（及 Null fallback），投递状态实时读 Platform `NotificationDeliveryLedger`。
- 对照 `NotificationService::invalidReason` 与前端路由守卫：补入 `REPORT_READY` 的实时撤权失效与受权重算入口，确认复用 `/reports` 已具有的 `reporting.report.read` read 权限逻辑（正常 `uiCanPage('reports')` 可进入），不改全局路由守卫或扩大 export 权限。
- 核对 action 生成器真实输出目录为 `backend/app/Modules/IAM/Authorization/`（而非初稿写错的 `Shared/Authorization`），修正 `frontend-workspace.mjs` 不转发参数、聚焦 Vitest 需直接调 `pnpm --dir frontend exec vitest run`。
- 修正 `BenefitTest` / `ContractLifecycle` / `BenefitPayrollInputTest` 等复用锚点，补充审计 §37.8（候选非法分页 422 是原验收要求）和 §37.60 中的 `status` / `search` 参数处理。

### Phase 1 Second Self-Review — Cross-Checked Against Source & Requirement Docs

**Modified:** 仅 `docs/plans/2026-12-23-audit-defect-remediation-implementation-plan.md`（直接修订正文，不写任何业务代码）。

**Corrections applied in this pass:**

- **BUG-0184 Step 1 计算可行性：** `seedPayrollBase()` 法定参数只覆盖 2026 年，新增 `TaxParameterResolver::createVersion` 2027 参数步骤，明确 `closeTimeFact('2027-03')`、精确断言 `BENEFIT_SYNTHETIC` 160,000 / 雇主 640,000、冲正后 benefits 为空；避免测试直接因缺 2027 参数报错。
- **Step 3 路径修正：** `PayrollImportHandlersTest` 真实位于 `backend/tests/Feature/Imports/PayrollImportHandlersTest.php`（原稿错写 `Feature/Payroll`）；补充 `BenefitFrozenPayrollTest` 等回归清单，修正 `CarbonImmutable::createFromFormat('!Y-m-d', ...)` / `addMonthNoOverflow` 及零长区间、修订路径锁 plan 说明。
- **Step 4 规则收敛：** 明确 `exam.session_id=null` 必须 `exam.course_id` 非空且等于场次 course（拒绝 both-null 无归属考试，保留 `session_id=场次, course_id=null` 旧夹具）；`complete` 只用合法来源 attempt；清理初稿“或新增 reason”等不确定表述。
- **Step 5 事务与签名：** `EffectExecutor:107` 已核实包裹 DB 事务；`ValidationException` 构造签名、`BusinessDate::addDays`、`DateRange` 均已核实；回归清单改为已存在测试文件，去掉不存在的 `EmploymentWriteTest`。
- **Step 6 精确锚点：** `EmploymentContractController` 需补 `use EmploymentContractView`；`ObjectAllowedActionResolver::for` 返回字符串数组；执行层 `ContractLifecycleService:414/510` 过期判断与 `isExpired` 同为 `end_date < asOf`；`publishTemplate` 由 `ContractLifecycleController` 调用。
- **Step 7 前端测试/筛选：** 后端测试放 `RecruitmentFunnelTest.php`；前端分页测试写入 `RecruitmentWorkspace.spec.ts` 新 describe；补 `status/search/talent_pool` 精确 Eloquent 过滤；确认 `CandidateDetailPage.vue:123` 另一调用方兼容。
- **Step 8 消费适配与旧测试：** 新发现 `LeaveWorkspacePage.vue:201-208` 未传 `as_of` 且无日期控件，计划新增 `leaveRequestAsOf`（初始 null 不读浏览器 today，沿用页面 `:425` 声明）和业务日期选择器；新发现 `SecondmentTest.php:53`、`TalentLedgerReadTest.php:66` 的旧查询在默认 today 过滤下会空，明确补显式 `as_of=2026-12-01`；新增 `SessionOperationDrawer.vue` 透传 `asOf` 给 4 个 Panel；明确 5 个 Panel 的精确 watch 与 import；福利方案日期选择器放在 `BenefitsPage.vue:874` `currentTab === 'plans'` 内。
- **Step 9 Clock 与测试基准：** `PeopleTestCase` 冻结时钟为 `2026-11-23`，改用 `$this->clock->set(...)`（`App\Shared\Time\FrozenClock` 已核实有 `set` 方法）；修正测试日期基准（不是硬编码 2026-11-27）；迁移文件名已核实无 `2026_12_23_*` 冲突；`resourceDelete<T>` 直接解包 `data`。
- **Step 10 报表订阅重大修正：**
  1. **不改 `docs/generated/action-input.json` / `action-gaps.json`**（生成器 `WRITE_METHOD_NAMES` 只含 post/put/patch/delete，且硬编码 `pageActions: 210`）；改为把新 GET 加入 `frontend/src/router/registry.ts` `/reports.requiredApis` 并经 `pnpm actions:generate` 重生成资源；
  2. 状态集合补 `QUEUED`；Command 创建 occurrence 时推进 `next_run_at`（含 `advanceNextRunAt` 与 `addMonthNoOverflow` 月末修复），Runner 不再重复推进避免并发覆盖；
  3. Runner 异常/通知补发/租约 token 收敛为唯一确定流程（事务内报告运行与 execution 标记原子提交，commit 后通知；通知异常让队列重试且重入只补发不重跑报表；DB 临时异常标 FAILED 返回，不 rethrow）；
  4. 确认 `ProjectionBuilder::ensure`/`rebuildFromWorkforce` 纯 DB 操作，报告运行可放事务内；既有 `listing`/`payload` 不改字段，投递状态只在新 `executionContext` 实时读取 `NotificationDeliveryLedger`；
  5. 前端测试改为真实 mount 的 `ReportingWorkspace.spec.ts` / `NotificationFactsBoundary.spec.ts`；确认 `InboxNotification.type` 是 `string`，通知 API 文件无需改，`labels.ts:265-272` 补 `NOTIFICATION_TYPES`；`ReportsPage.vue` 复用现有 `execute(payload)`；
  6. `endpoint_matrix` 新条目 anchor 已核实为 `SELF`；`ReportSubscriptionService` 不改既有 payload。
- **Step 11/12：** 路由映射依据、生成器命令顺序、`FrozenClock` 容器注入验证方式已写实；检查新增 GET 资源登记项加入 checklist。
- 核对 git 状态：HEAD `9a00e139` 未变，`git status --short` 仅计划文件未跟踪；未运行产品测试/构建，未改业务代码。

**Approval:** `WAITING FOR USER APPROVAL`。Step 1–12 均未开始，无业务代码修改。

---

### Step 1 Completed — BUG-0184 工资下游真实计算闭环

**Modified:** `backend/tests/Feature/Payroll/BenefitPayrollInputTest.php`

**Changes:** 补 2027 法定参数播种（TAX `DEMO-TAX-2027` + 税率档、社保、公积金，版本 `2027-01-01..2027-12-31`，approvedBy 99，isDemo），并把冻结时钟设为 `2027-03-31T01:00:00Z`；新增历史重复版本只计一次、冲正后不入工资两例。

**Reason:** 复审结论是修复本身已在生产代码，缺的是「真实计算路径」证据；补齐后证明历史重复版本不会重复进入工资。

**Verification:** `BenefitPayrollInputTest` 8 tests / 48 assertions OK。快照 `benefits` 只 1 条、`BENEFIT_SYNTHETIC` 员工 160000 / 雇主 640000，工资条 DEDUCTION 与 EMPLOYER_COST 对应；冲正后 `benefits == []`。

### Step 2 Completed — BUG-0186 审批资格关联来源与案例业务日

**Add:** `backend/app/Modules/People/Contracts/ApproverEmploymentDirectory.php`、`backend/app/Modules/People/Services/EloquentApproverEmploymentDirectory.php`、`backend/tests/Fakes/FakeApproverEmploymentDirectory.php`

**Modified:** `PeopleServiceProvider.php`、`WorkflowServiceProvider.php`、`Workflow/Services/EmploymentAssigneeEligibility.php`、`tests/Unit/Workflow/EmploymentAssigneeEligibilityTest.php`、`tests/Feature/Workflow/AssigneeEligibilityDecisionTest.php`

**Changes:** 新增审批人任职证据 Contract，实现按 `user_id` 取 IDENTITY 与 WORKFLOW_APPROVER 两种 `link_purpose` 的任职并叠加 `AsOfQuery::whereValidOn`；资格判定改经该 Contract，休假读取传入案例业务日。测试侧绑定真实目录并补两例。

**Reason:** 原实现只认 IDENTITY 关联且休假按「今天」读取，纯审批人关联与历史案例都会误判。

**Verification:** `EmploymentAssigneeEligibilityTest` 20 tests / 23 assertions OK；`tests/Feature/Workflow` 145 tests / 1115 assertions OK。

### Step 3 Completed — BUG-0196 / BUG-0199 / BUG-0187 福利边界

**Modified:** `backend/app/Modules/Payroll/Services/BenefitService.php`、`backend/tests/Feature/Platform/BenefitTest.php`、`backend/tests/Feature/Payroll/BenefitPayrollInputTest.php`

**Changes:** `normalizeRate` 增加上限 1.000000 拒绝（`BENEFIT_RATE_OUT_OF_RANGE`）；`listPlans` 按 as_of 半开过滤；`createEnrollment` 先锁最近版本与方案、截断前驱 `effective_to` 再校验窗口相交（`BENEFIT_ENROLLMENT_OUTSIDE_PLAN`）；`createTransaction` 锁参保与方案并按月窗口校验（`BENEFIT_PERIOD_OUTSIDE_VALIDITY`）。

**Reason:** 费率可超 1、参保可落在方案有效期外、缴款月份可越出参保/方案窗口，三者都会产出无依据的金额。

**Verification:** `BenefitTest` + `BenefitPayrollInputTest` + `BenefitFrozenPayrollTest` 16 tests / 137 assertions OK；`tests/Feature/Payroll` + `PayrollImportHandlersTest` 253 tests / 1893 assertions OK。

### Step 4 Completed — BUG-0189 / BUG-0190 / BUG-0191 培训约束

**Modified:** `Talent/Services/TrainingService.php`、`Talent/Services/TrainingLifecycleService.php`、`Talent/Services/TrainingExamAttemptService.php`、`tests/Feature/Talent/TrainingLifecycleTest.php`、`tests/Feature/Talent/TrainingExamAttemptSourceTest.php`

**Changes:** 新报名要求场次仍为 SCHEDULED（`TRAINING_SESSION_NOT_ENROLLABLE`，已存在报名仍 REPLAY）；结业只统计已发布且场次/课程归属匹配的 attempt；签到锁定报名行并要求 ENROLLED/ATTENDED（`TRAINING_ENROLLMENT_NOT_ACTIVE`），已有签到的首次签退不受影响；考试提交做场次与课程归属校验（`TRAINING_EXAM_SESSION_MISMATCH`）。

**Reason:** 跨课程考试可提交、取消报名可再签到、终态场次可继续报名，都会污染培训与结业事实。

**Verification:** `TrainingLifecycleTest` 18 tests / 241 assertions；`TrainingExamAttemptSourceTest` 7 tests / 34 assertions；`tests/Feature/Talent` + `tests/Feature/Lifecycle` 269 tests / 2683 assertions OK。

### Step 5 Completed — BUG-0194 / BUG-0195 任职与借调宿主有效性

**Add:** `backend/app/Modules/People/Services/AssignmentHostValidator.php`

**Modified:** `People/Services/AssignmentService.php`、`People/Services/PeopleEmploymentWriterService.php`、`tests/Feature/People/CrossLegalEntityTest.php`、`tests/Feature/Lifecycle/SecondmentTest.php`

**Changes:** 统一校验宿主组织存在、`status === 'ACTIVE'`、且覆盖任职整个窗口（含 `validTo - 1` 末日），直接任职与 People writer 共用同一校验器。

**Reason:** 原校验只看日期覆盖，INACTIVE 组织也能承接任职与借调。

**Verification:** `CrossLegalEntityTest` 5 tests / 19 assertions；`SecondmentTest` 7 tests / 49 assertions；People + Lifecycle + Organization 438 tests / 4749 assertions OK。

### Step 6 Completed — BUG-0177 / BUG-0180 合同动作与模板发布

**Modified:** `People/Http/Controllers/EmploymentContractController.php`、`People/Services/ContractLifecycleService.php`、`tests/Feature/People/EmploymentContractApiTest.php`、`tests/Feature/People/ContractLifecycleTest.php`

**Changes:** 过期合同详情过滤 amend/terminate 动作；`publishTemplate` 按 template code 锁定全部版本并阻止旧草稿反超已发布高版本（`TEMPLATE_VERSION_REGRESSION`）。

**Reason:** 过期合同仍展示可写动作、旧草稿可覆盖新版本，都会直接改变合同事实。

**Verification:** `ContractLifecycleTest` + `EmploymentContractApiTest` 21 tests / 250 assertions；People + Lifecycle 328 tests / 2699 assertions OK。

### Step 7 Completed — BUG-0170 候选人分页与参数消费

**Modified:** `Talent/Http/Controllers/RecruitmentFunnelController.php`、`Talent/Services/RecruitmentFunnelService.php`、`frontend/src/modules/talent/recruiting/pages/CandidateWorkspacePage.vue`、`tests/Feature/Talent/RecruitmentFunnelTest.php`、`frontend/tests/unit/RecruitmentWorkspace.spec.ts`

**Changes:** 后端校验 `candidate_id/requisition_id/status/search/talent_pool/page/page_size(1..100)`，`talent_pool` 用 `FILTER_NULL_ON_FAILURE` 严格判布尔；查询在 SQL 侧过滤并用 `forPage` 分页、返回真实 total，search 转义 `%_`。前端接入服务端分页、看板分页组件，筛选与重置回到第 1 页。

**Reason:** 原实现忽略分页参数并全量返回，前端也无翻页入口。

**Verification:** `RecruitmentFunnelTest` 12 tests / 132 assertions OK；`RecruitmentWorkspace.spec.ts` 22 tests passed。

### Step 8 Completed — BUG-0215 六条业务日期分支与消费端适配

**Modified（后端）:** `People/Contracts/AssignmentDirectory.php`、`People/Services/AssignmentDirectoryService.php`、`Lifecycle/Services/SecondmentService.php`、`Time/Services/LeaveRequestService.php`、`Time/Http/Controllers/LeaveController.php`、`Talent/Services/TrainingService.php`、`Talent/Http/Controllers/TrainingController.php`、`Payroll/Services/BenefitService.php`（方案列表 as_of）

**Add:** `tests/Feature/Lifecycle/SecondmentAsOfTest.php`、`tests/Feature/Time/LeaveRequestAsOfTest.php`、`tests/Feature/Talent/TrainingAsOfTest.php`

**Modified（前端）:** `talent/training/api.ts`、`TrainingWorkspacePage.vue` 与 6 个面板/抽屉、`platform/api/settings.ts`、`platform/pages/BenefitsPage.vue`、`time/leave/pages/LeaveWorkspacePage.vue`，以及 4 个前端 spec

**Changes:** 六条读路径（借调、请假、福利方案、培训场次、培训报名、福利缴款月窗口）按 as_of 半开过滤；`secondments()` 增加可选 as_of 且默认语义不变，避免破坏重叠检测与状态分类；前端为培训、福利方案、请假补业务日期选择器并驱动重载。

**Reason:** 这些端点忽略 as_of，历史/未来业务日查询会返回今日口径的数据。

**Verification:** 后端 43 tests / 398 assertions OK（含 `SecondmentAsOfTest`、`LeaveRequestAsOfTest`、`TrainingAsOfTest`、`BenefitTest`、`SecondmentTest`、`TalentLedgerReadTest`、`AssigneeEligibilityDecisionTest`、`LeavePolicyAndOnBehalfTest`）；前端 4 个 spec 135–138 tests passed。

### Step 9 Completed — BUG-0183 子档案退役未来生效

**Add:** `backend/database/migrations/2026_12_23_230000_add_profile_retirement_effective_on.php`、`docs/adr/0050-profile-retirement-effective-date.md`

**Modified:** 四个子档案 Model、`People/Services/EmployeeProfileService.php`、`People/Http/Controllers/EmployeeProfileController.php`、`tests/Feature/People/EmployeeProfileRetireTest.php`、`tests/Feature/People/EmployeeChangeWorkflowAdapterTest.php`、`frontend/src/modules/people/employees/components/EmployeeProfileSection.vue`、`frontend/tests/unit/employeeProfileRetire.spec.ts`

**Changes:** 四表新增 `retirement_effective_on`（DATE，可空）；当前档案按存储日期过滤，退役不再写 `superseded_at`；`effective_from` 必填并校验为真实日历日；未来退役在到期日前仍可见、修订会复制未到期日期、二次退役 409；前端提示区分「已安排于某日退役」与「已退役」。

**Reason:** 退役复用了事务时间线，未来日期实际立即消失。

**Verification:** People 248 tests / 2005 assertions OK；`employeeProfileRetire.spec.ts` 8 tests passed；`openapi-lint` OK。

### Step 10 Completed — BUG-0188 报表订阅真实调度、执行与交付闭环

**Add:** `Reporting/Models/ReportSubscriptionExecution.php`、`Reporting/Contracts/ReportSubscriptionNotifier.php`、`Reporting/Contracts/ReportSubscriptionAccessChecker.php`、`Reporting/Services/NullReportSubscriptionNotifier.php`、`Reporting/Services/ReportSubscriptionRunner.php`、`Reporting/Jobs/RunReportSubscriptionJob.php`、`Reporting/Console/RunDueSubscriptionsCommand.php`、`Engagement/Adapters/ReportSubscriptionNotifierAdapter.php`、`database/migrations/2026_12_23_230100_create_report_subscription_executions.php`、`docs/adr/0051-report-subscription-scheduled-execution.md`、`tests/Feature/Reporting/ReportSubscriptionExecutionTest.php`

**Modified:** `ReportSubscriptionService.php`、`ReportSubscriptionController.php`、`ReportingServiceProvider.php`、`Engagement/Providers/EngagementServiceProvider.php`、`Engagement/Services/NotificationService.php`、`Shared/Architecture/ModuleBoundaryScanner.php`、`bootstrap/app.php`、`routes/api.php`、`routes/console.php`、`frontend/src/router/registry.ts`、`reporting/api.ts`、`ReportsPage.vue`、`platform/labels.ts`、`NotificationsPage.vue`、`tests/Authorization/endpoint_matrix.php`，以及生成物

**Changes:** 每分钟调度命令为到期订阅生成唯一 occurrence（`(subscription_id, scheduled_for)` 唯一键）并推进 `next_run_at`（`addMonthNoOverflow`）；队列任务以租约认领，在收件人 Principal 下重算报表，事务内落 ReportRun，提交后通知；撤权收件人 FAILED 且审计、暂停/删除 CANCELLED；投递状态实时读 `NotificationDeliveryLedger` 并与运行状态分离；新增 `GET /v1/reporting/subscription-executions/{executionId}`、页面深链与通知跳转；新表登记表归属与架构文档。

**Reason:** 订阅此前只有 `next_run_at` 字段，无任何调度、occurrence、执行或投递闭环。

**Verification:** `ReportSubscriptionExecutionTest` 8 tests / 67 assertions；`ReportSubscriptionTest` 4 tests / 78 assertions；`tests/Feature/Reporting` + `tests/Feature/Engagement` + `tests/Unit` 717 tests / 40055 assertions OK；`ReportingWorkspace.spec.ts` 41 tests、`NotificationFactsBoundary.spec.ts` 3 tests passed。

### Step 11 Completed — 契约、生成物与工程门禁

**Modified（生成物）:** `frontend/src/generated/api.ts`、`backend/app/Modules/IAM/Authorization/registeredResources.generated.php`、`docs/generated/registered-resources.json`、`docs/implementation/v27/resource-contract.json`

**Changes:** 重跑 `pnpm openapi:generate` 与 `pnpm actions:generate`；补齐 Step 3/4/6/7 声明的 OpenAPI reason 与参数说明；修正编辑过程中误插到 9 个无关端点的退役文案；把 18 个文件的行尾还原为 LF（diff 由 40937 行回到 2696 行）；修正 `EmploymentAssigneeEligibilityTest` 的 fake 使其记录被真实读取（PHPStan 0 error）。

**Verification（本会话真实退出码）:** Pint `--dirty` fixed；PHPStan `[OK] No errors`；`capability:audit` OK（新 GET 显示 GUARDED）；`arch:test` Module boundaries OK（7 条既有非阻断警告）；`openapi-lint` OK（353 paths / 453 operations / 3.1.0）；`openapi:validate` valid（18 warnings，与基线一致）；`actions:check` 与 `audit_action_manifest.mjs` OK（38 页 / 210 page actions / 49 service actions / 49 write gaps / 0 capability gaps / 1 public write exception）；`audit_route_coverage.mjs`、`audit_page_model.mjs`、`audit_ui_primitives.mjs`、`audit_user_copy.mjs`、`audit_page_components.mjs`、`audit_frontend_modules.mjs`、`audit_single_company.mjs` 全部 exit 0；`pnpm typecheck`、`pnpm lint` 通过；`pnpm test:unit` 152 files / 1596 tests passed；`VITE_API_MODE=http pnpm --dir frontend run build` 成功；受影响 PHPUnit 21 文件 165 tests / 1429 assertions OK；受影响 Vitest 7 文件 183 tests passed。

### Step 12 — 未执行（NOT RUN）

**Changed:** 无。

**Summary:** 最小真实闭环需要重建/部署同源环境并迁移数据库（共享状态变更），本会话未获批准，因此未重启 stack、未跑生产迁移、未创建 `evidence/audit-defect-remediation-20261223/` 证据文件。用户另行指示不需要后端全量测试，后端全量 PHPUnit 与 `pnpm gate:all` 亦未执行。

**Verification:** NOT RUN。未执行项已在第 5 节逐条标注，未以 fast path 推断为 PASS。
