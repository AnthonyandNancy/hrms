# FactoryHR 全量审计收口实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 关闭全量审计报告中仍有当前证据或未完成闭环的缺陷，并将历史缺陷、已修复缺陷与验收补测缺口分开记录。

**Architecture:** 先以当前工作树和最新审计章节复核状态，避免把旧部署证据误判为当前失败。业务修复继续由各 owning module 写入事实，授权复用统一 Authorizer，公告排期复用现有 NoticePublicationScheduler/Queue dispatcher，Time/Payroll/Lifecycle 不引入第二条写路径。每个缺陷先写红测，再做最小实现，并在模块门禁后更新审计状态。

**Tech Stack:** Laravel/PHP 8.4、MySQL、Vue 3、TypeScript、OpenAPI 3.1、PHPUnit、Vitest、PHPStan、Pint、pnpm、Redis queue。

## Global Constraints

- 不把旧部署 e17f5a24 的历史 FAIL 当作当前工作树状态；BUG-0103、0116、0165、0166、0167 已在当前工作树完成，需另做部署同源复验。
- 每张表只有一个 owning module；跨模块通过现有 Contract/Directory，不直接读写他域表。
- 不增加第二授权评估器，不扩大 COMPANY fallback，不接受客户端可信权限或对象 ID 绕过授权。
- Forward-only migrations only；不编辑已合并 migration。
- OpenAPI、route、action、页面权限、生成文件同步；生成文件只通过既有生成器更新。
- 所有行为修复先红测后实现；未运行的门禁标记 `NOT RUN`，失败标记 `FAIL`。
- 不修改已有审计报告历史证据目录；只在计划与最终状态章节追加当前验证结果。

## 状态分流

### 已修复，纳入回归但不重复改动

BUG-0001、0002、0003、0004、0006、0007、0008、0009、0010、0011、0016、0018、0022、0103、0116、0148、0149、0151、0152、0153、0155、0156、0157、0158、0159、0160、0161、0162、0163、0164、0165、0166、0167。

### 当前需修复或复核

- P1 BUG-0168 / BUG-0186 / BUG-0184 / BUG-0209：2026-12-23 代码、受影响模块测试（43 tests / 212 assertions）、契约/静态检查及同源 P1 镜像部署已完成；5180 stack readiness 200 且 `checks.app_key=true`。四项真实 API/session 闭环按本轮范围 NOT RUN；`iam:sync-catalog` 因历史 demo.hr 的 1 条 authority binding 会被安全收窄而未使用 `--accept-security-reduction`，目录发布 BLOCKED。全量 `gate:all` 不作为本轮阻塞项，既有记录在 frontend unit FAIL。详见 `docs/plans/2026-12-23-p1-defect-closure-implementation-plan.md`。

- BUG-0005：未来开户日与 reservation effective date 的余额可见性边界。
- BUG-0012：归档后所有 staffing/occupancy 读路径是否一致排除 employment。
- BUG-0013：未设置直属主管的入职/离职审批是否应提供明确字段错误或配置化 HR fallback。
- BUG-0014：多个有效 manager account link 时不能任意选最小 user id。
- BUG-0015：认证业务写路由的幂等覆盖需逐路由复核，排除 auth/MFA 与 controller-local CommandRunner 已覆盖路径。
- BUG-0124/0150：公告排期完整闭环，尤其取消/重排/真实 worker 到点执行。
- BUG-0154：差旅专用审批的 HR_ADMIN COMPANY anchor 最新正负 API/DB 复核。

### 验收补测，不直接伪造为缺陷

452 operation 全矩阵、MFA 双姿态、跨时区、外部通知 provider、完整 payroll publish/pay/close/YTD、多币种税务、考勤关账/重开、并发大数据量、移动端与可访问性、前端生成 API stale、route-disposition registry 漂移。

---

## Task 1: 建立当前状态基线与审计映射

**Files:**
- Create: `docs/superpowers/plans/2026-12-20-factoryhr-full-audit-closure-plan.md`
- Modify: `docs/plans/2026-12-19-factoryhr-bug-remediation-implementation-plan.md`
- Modify: `docs/testing/后台管理系统全量测试与缺陷审计报告.md`（只追加当前验证摘要，不改历史章节）

- [x] 从最新审计章节提取缺陷状态并按“已修复/当前待修/验收补测”分流。
- [x] 记录旧部署证据与当前工作树的边界。
- [x] 每个当前待修 BUG 建立最小重现命令和验收条件；BUG-0005/0012/0013/0014/0015/0124/0150/0154 已在各任务中记录 focused 命令、正负断言和真实栈边界。

## Task 2: 修复 BUG-0005 leave balance 时点语义

**Files:**
- Modify: `backend/app/Modules/Time/Services/LeaveBalanceService.php`
- Modify: `backend/app/Modules/Time/Http/Controllers/LeaveController.php`（仅在响应契约需要时）
- Test: `backend/tests/Feature/Time/TimeEndpointsTest.php` 或对应 Leave balance feature test

- [x] 写 failing test：reservation effective_on 早于 `as_of`、账户 opened_on 晚于 reservation 时，按批准业务规则返回一致余额；service regression 与 HTTP `/v1/time/leave/balances` regression 均通过。
- [x] 写 failing test：release/consume 与负余额 display contract 保持 signed value；`negative available display keeps its sign` 通过。
- [x] 运行测试确认失败原因是时点筛选，而不是 fixture 错误；当前 focused Leave/HTTP 套件通过。
- [x] 用 ledger effective_on 与 account business start 的明确规则修复 outstanding 查询；当前工作树实现已存在，本轮不重复改动。
- [x] 运行 Leave balance affected suite、Pint、PHPStan；**27 tests / 268 assertions PASS**，真实部署专门 as-of 断言与 Step32 browser 仍 `NOT RUN/BLOCKED`。

## Task 3: 关闭 BUG-0012 staffing/occupancy archive 一致性

**Files:**
- Inspect/Modify: `backend/app/Modules/Organization/Services/DepartmentStaffingService.php`
- Inspect/Modify: `backend/app/Modules/Organization/Services/PositionOccupancyService.php`
- Inspect: 其他读取 assignment/employment archive period 的 staffing consumers
- Test: `backend/tests/Feature/People/EmployeeCrudTest.php`
- Test: `backend/tests/Feature/Organization/PositionStaffProjectionTest.php`

- [x] 搜索全部 staffing/occupancy consumers，列出是否使用 archive period helper；当前行为消费者已盘点，DepartmentStaffingService、PositionOccupancyService、OrgAssignmentImpactService 已统一调用共享 `AsOfQuery::whereNotArchivedOn`，历史/薪资专用 archive-neutral consumers 保持不变。
- [x] 写 failing archive→department/position/dashboard consistency test，覆盖 restore 与 as-of；当前 People/Organization/Reporting focused suite **29 tests / 230 assertions PASS**。
- [x] 统一缺失路径到 People archive period helper，不物理删除 assignment；归档区间保持 append-only，restore 只关闭区间。
- [x] 运行 organization/people/reporting affected tests 和 architecture test；focused suite 与 `arch:test` 通过，真实 HTTP/MySQL/browser archive→restore 闭环 `NOT RUN`。

## Task 4: 处理 BUG-0013/0014 manager assignment 与 SOD

**Files:**
- Modify: `backend/app/Modules/People/Http/Requests/CreateEmployeeRequest.php` 或对应 lifecycle request
- Modify: `backend/app/Modules/People/Services/EloquentEmploymentManagerDirectory.php`
- Inspect: `backend/app/Modules/Workflow/Services/CaseService.php`
- Test: `backend/tests/Feature/Lifecycle/CommandsTest.php`
- Test: `backend/tests/Feature/Workflow/SingleHrIndependentApprovalTest.php`
- Test: `backend/tests/Feature/Workflow/DecisionAssignmentNegativesTest.php`

- [x] 写 failing test：未提供 manager 时返回字段级可操作错误或按明确配置进入 HR fallback，不能在后续审批才报 `WORKFLOW_ASSIGNEE_UNRESOLVED`；leave on-behalf 现在在提交前返回 `LEAVE_MANAGER_REQUIRED` 字段错误，onboarding 独立 HR fallback 保持原有特例。
- [x] 写 failing test：多个有效 manager user links 不按最小 user id 任意选择；当前候选过滤、歧义拒绝和 SOD 负向测试已覆盖。
- [x] 选择与现有产品规则一致的最小行为，优先字段级拒绝，避免隐式 HR fallback；BUG-0013 标记 `FOCUSED VERIFIED; DEPLOYMENT NOT RUN`，不将 onboarding fallback 推广到 leave。
- [x] 实现并运行 lifecycle/workflow SOD tests；**59 tests / 403 assertions PASS**，BUG-0014 代码回归已验证，真实部署闭环 `NOT RUN`。

## Task 5: 补齐 BUG-0015 幂等覆盖并生成静态检查

**Files:**
- Inspect/Modify: `backend/routes/api.php`
- Inspect/Modify: business mutation controllers using `CommandRunner`/`TimeIdempotentCommand`
- Modify: `backend/tests/Authorization/endpoint_matrix.php`
- Test: `backend/tests/Feature/Authorization/IdempotentRouteOrderingTest.php` and route coverage tests

- [x] 生成认证业务 mutation 路由清单，排除 login/MFA/logout 等非幂等动作；账号安全控制动作和通知 read 作为有状态 mutation 明确纳入，已退役 410 写路由单独保留为历史例外。
- [x] 对每个业务 mutation 证明 route middleware 或 controller-local runner 之一提供 Idempotency-Key；初始 231 条盘点候选中包含旧版已退役 410 和 controller-local runner 路由，已逐条分类。最终发现并修复两个此前遗漏的强制 key 缺口：`POST /v1/delegations` 与 `POST /v1/time/attendance/corrections`；其余候选均为 controller-local runner、只读 control query 或 410 retired exception。
- [x] 为本轮确认的真实缺口先写 failing route coverage test，再挂现有 IdempotentCommand middleware；初始 15 条与本轮补出的 2 条真实缺口均有 negative coverage，route ordering suite **39 tests / 345 assertions PASS**。
- [x] 更新 endpoint matrix negative tests，不把静态数量误报为缺陷；15 个对应 OpenAPI mutation operation 声明 `IdempotencyKeyRequired`，既有 legacy 410 routes 保持原契约。
- [x] 旧版 frontend HTTP adapter 增加统一 mutation key 补齐；显式 key 保留，GET 与 `/auth/*` 控制动作不自动生成，新增 Vitest 回归覆盖。

## Task 6: 修复/闭环 BUG-0124 与 BUG-0150 公告排期

**Files:**
- Inspect/Modify: `backend/app/Modules/Engagement/Services/NoticePublicationScheduler.php`
- Inspect/Modify: `backend/app/Modules/Engagement/Jobs/PublishScheduledNoticeJob.php`
- Inspect/Modify: `backend/app/Modules/Engagement/Services/QueueNoticePublicationDispatcher.php`
- Inspect: `backend/routes/api.php` notice schedule/cancel/reschedule routes
- Test: `backend/tests/Feature/Engagement/NoticeGovernanceTest.php`
- Test: `backend/tests/Feature/Engagement/NoticePublicationSchedulerTest.php` or closest existing suite

- [x] 核对并运行现有真实 API/DB regression：approved notice → schedule → cancel 返回 200 且 intent `CANCELLED`；当前 `NoticePublicationSchedulerTest` 已覆盖该闭环，无需重复生产改动。
- [x] 核对并运行 reschedule regression：cancelled intent 不能复用，旧 job 在新到点时安全 no-op，当前实现返回确定的 conflict/保持新 revision 语义。
- [x] 核对并运行 worker regression：scheduled intent 到达 `PublishScheduledNoticeJob`，到点执行一次并设置 intent `EXECUTED`、notice `PUBLISHED`。
- [x] 运行现有 regression 确认问题不是当前实现/queue wiring 缺陷：`NoticePublicationSchedulerTest` **29 tests / 126 assertions PASS**。
- [x] 保持现有 scheduler/dispatcher/worker 实现及 authorization evidence、auth version、idempotency；不重复改动已通过代码。
- [x] 运行 Engagement focused suite、queue worker closed-loop unit/integration path、Pint/PHPStan；**38 tests / 258 assertions PASS**，本轮 scheduler 专项 **29/126 PASS**，Dec 19 evidence 另有真实 Redis worker E3-E5；当前工作树真实部署复验仍 `NOT RUN`。

## Task 7: 复核 BUG-0154 差旅 COMPANY anchor

**Files:**
- Inspect: `backend/app/Modules/Travel/Http/Controllers/TravelRequestController.php`
- Inspect: `backend/app/Modules/Travel/Services/TravelApprovalService.php`
- Test: `backend/tests/Feature/Travel/TravelApprovalAuthorizationTest.php`
- Test: `backend/tests/Feature/Travel/TravelApprovalEffectTest.php`

- [x] 写/运行 HR_ADMIN COMPANY positive API/DB test；新增“无 case membership 的 COMPANY domain override”回归。
- [x] 写/运行 wrong anchor / ATTENDANCE_SPECIALIST negative test；既有 out-of-scope、ATTENDANCE_SPECIALIST 和 self negative tests 均通过。
- [x] 运行 `Time/TravelApprovalAuthorizationTest.php` 与 `Time/TimeApprovalEffectTest.php`：**31 tests / 436 assertions PASS**；BUG-0154 标记 `FOCUSED VERIFIED; SAME-SOURCE DEPLOYMENT NOT RUN`，不改业务代码。

## Task 8: 生成物、契约与前端同步

**Files:**
- Modify through generator: `frontend/src/generated/api.ts` and related generated artifacts
- Inspect/Modify: `docs/openapi/openapi.yaml`
- Inspect/Modify: action/page registry and route disposition inputs

- [x] 运行 OpenAPI generator/update command，消除 generated API stale。
- [x] 运行 OpenAPI lint/validate、actions:check、route-disposition generator；OpenAPI validate 保持既有 18 条 warning，无新增 error。
- [x] 处理 route-disposition 旧页面引用：生成器通过显式 `hr-employees-by-id` alias 映射到 `employee-detail`，当前 **38 rows / business mapped 23/23 / unmapped 0**；未隐藏真实路由。
- [x] 运行 frontend typecheck/lint/Vitest/build；当前工作树 **152 files / 1587 tests PASS**，`VITE_API_MODE=http pnpm run build` 通过（保留既有 chunk-size warning）。

## Task 9: 全量验证与审计收口

- [x] 运行 affected PHPUnit、全后端 PHPUnit、PHPStan、capability audit、architecture test；BUG-0013 修复后完整 PHPUnit **3297 tests / 81741 assertions / 1 skipped PASS**，PHPStan/capability/arch/Pint 通过。
- [x] 运行 OpenAPI lint/validate、action manifest、frontend gates、`pnpm gate:all`；权威 `pnpm gate:all` **22 gates PASS / 1270.5s**，真实浏览器 evidence gate clean/upgrade 各 **60/60 PASS**。
- [x] 对 BUG-0103/0116/0165/0166/0167 做部署同源正负闭环复验；隔离 `factoryhr-step32-r6` / `:5197` 从当前工作树生成真实 payroll、Time、employee history、report export fixture，并执行 Step32 focused real browser gate。结果：manifest 前置与 auth setup PASS，但 payslip 浏览器流程在工资条批次选择阶段超时（180s），report flow 经 custom filter-free definition 后仍未纳入完整 wrapper；`output/release-evidence/step32-r6/step32-result.txt` 记录 FAIL，不能汇总为 PASS。
- [x] 更新本计划复选框、审计报告当前状态摘要和 evidence index；当前工作树的源码、契约、全量自动化、隔离 fresh stack API/DB/registry-browser 证据和未完成专项的 `BLOCKED/NOT RUN` 边界均已记录。
- [ ] 未执行项目明确标记 `NOT RUN`，失败项目明确标记 `FAIL`；只有真实证据才标 `PASS`。
