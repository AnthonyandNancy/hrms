# Implementation Plan

> **For agentic workers:** 用户已批准本计划，已按 /superpowers、executing-plans 和 verification-before-completion 执行。§2.4源码范围冻结；本文统一记录实际修改与验证。原设计及历史自检保留，当前状态以末尾 Execution Log / Final Verification Record 为准；范围外仅调查留证。

**Feature:** R34 门禁修复、冻结 52 项复核及关联消费者闭环。
**Status:** IMPLEMENTED / VERIFICATION EXECUTED / NOT_ACCEPTED；Steps1–10代码执行完成，BUG-0233候选修复门禁通过，历史整体验收未通过。
**Created:** 2026-12-29（用户本地日期；Asia/Singapore，UTC+08:00）。
**Self review:** 2026-12-29计划修订获批；2026-12-30最终证据/范围自检；无新增源码范围。
**Baseline HEAD:** 312856386d41e0ca608d5ee3ae073300760adf0d。
**Deployed product SHA:** 02b09f7eb093b8a26670f8ef460eec6dfe8e4482。
**Source:** 本会话已确认需求、Impact Map、10 步 Mini Plan；docs/testing/后台管理系统全量测试与缺陷审计报告.md 顶部 R34。
**Spec:** 本会话确认需求、R34权威报告、docs/FactoryHR_V2.4_需求与技术设计说明书.md及第2.5节映射的Accepted方案/ADR；执行者须同时阅读对应方案与本计划。
**Architecture:** 沿用唯一 IAM、模块唯一 writer、Contracts、现有 CommandRunner、append-only 历史和 Element Plus UI。合同导出事务归入现有 People service；福利有效期和并发修补归入 Payroll owner。
**Tech Stack:** PHP 8.4、Laravel 13、PHPUnit、Vue 3、TypeScript、Pinia、Element Plus、Vitest、Playwright、MySQL 8.4、Redis、Docker；执行前按已安装 composer/package 版本复核。

## 1. Goal

### 1.1 本次修改目标

1. 修复 BUG-0233 的六组根因：公告测试 authorizer、IAM 旧策略断言、Time 调用断言/任务 fixture、动作契约计数、合同导出职责及 PHP/TS 类型。
2. 补齐 BUG-0199 续版参保窗口免检，以及 BUG-0184 在 MySQL RR 外层事务下跨参保版本/月的并发防重。
3. 修复只读调查确认的请假日历 requests 响应性问题，独立记录为 BUG-0171 的关联消费者问题；补齐 BUG-0215 无 scope 列表忽略显式 employment_id 的管理读取缺口。余额与日期算法分别复核。
4. 对冻结 52 项逐编号执行原验收场景，验证 API、持久事实、浏览器和下游消费者；补培训取消空场次及六个详情页、过期公告等缺失夹具。
5. BUG-0230/0231 按当前部署复核关闭；BUG-0225 维持 CLOSED；BUG-0095/0102 保留当前部署不成立/不复现的原记录。

### 1.2 不包含的内容

- 不继承 docs/plans/2026-12-29-full-audit-defect-remediation-implementation-plan.md 的 R32 基线、230 编号范围或旧 Coding/部署/合并授权；该文件保持原样。
- 不新增 IAM evaluator、角色写入路径、业务 SELF grant、管理员快捷通道、通用导出平台、通用锁引擎或未来功能抽象。
- 不改工资计算算法、金额精度、Workflow 核心状态图、薪资 publication state machine、已发布快照、历史费率、历史账本或已合并迁移。
- 不修改不可达的 LeaveAdminController::balances，不新增其路由；不修改培训容量产品逻辑。
- 不直接修改 BUG-0230/0231 的产品实现，不覆盖运营定制授权，不读取或输出实际 APP_KEY/会话/凭据。
- 本次计划审批前不开始 Coding、测试、业务写入、提交、部署、合并或推送；本文件不授予部署、合并和推送权限。

### 1.3 成功标准

- 同一源码基线的 pnpm gate:all 22/22 EXIT=0；PHPUnit 无失败，PHPStan 0 error，typecheck/build 0 TS error。
- 公告 fixture 能进入真实 decision→publish→audience/notification 断言；原能力撤销、错误 actor、对象归属和任务拒绝保持有效。
- 福利完全无交集的首次/续版参保均 422、零参保和审计写入、前驱日期不变；合法部分交集和开放结束仍按现有契约接受。
- 真实 MySQL RR 并发时，同员工/plan/月只形成一笔 RECORD；另一请求 409，无 500/死锁；不同 plan 同月仍合法。工资个人扣款/单位成本各计一次，冲正净额为零，已发布快照不变。
- 合同全量 CSV 的固定日期、scope/field ceiling、完整准备、FILE_GENERATED 审计和失败回滚保持；传输阶段零查询、零新增审计。
- 请假日历随空→批准→撤销、重新加载及员工切换更新，不显示旧请求。
- 冻结 52 项各有当前正向、负向、持久事实、受影响页面的 Playwright MCP 人为操作和必要下游证据；自动 Playwright 回归另列。失败记 FAIL、未执行记 NOT RUN、环境/夹具阻塞记 BLOCKED，均不能关闭。
- 文档内 Changed Files Tracking 和 Execution Log 与实际修改及验证一致；范围变化必须经 Plan Adjustment 和用户确认。

### 1.4 Global Constraints

- 遵守根目录及 backend/AGENTS.md；已确认根目录和 backend 的 .ai/rules 不存在，执行前若出现则先读取匹配规则。
- TDD where practical：现有失败先复现；新增行为先写负例并看到正确 RED，再最小实现、GREEN。预设/类型修订使用既有失败和独立策略测试，不新增镜像测试。
- 后端测试使用 ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit（cwd backend）；不使用受 128 MB 限制的 artisan test。
- 所有非 public allowlist /v1 路由保持 capability guard；page、menu_visible、UI action、capability、scope、field ceiling 独立。
- 一个 writer/table；跨域使用 Contracts；金额为整数 minor units，费率为 decimal string（scale≥1e6）；UTC 存储，公司业务日期通过既有 clock/calendar。IAM 日期型角色/用户绑定使用 UTC 日期和半开 [valid_from, valid_to)，session/MFA/审计时间戳使用 UTC instant；本计划不调整这些 IAM 时间规则。
- 按 V2.4 需求书第 5.3 / 6.10 节，以 Playwright MCP 在真实前后端模拟人为操作验收受影响功能，记录角色、路径、前置事实、操作和快照；自动测试、API、日志和静态审查分别作为辅助证据。范围限本轮缺陷及关联页面，不重启全后台功能矩阵。
- 仅合成人员和假的标识；证据不得含密码、Cookie、CSRF、APP_KEY、storageState、.env、数据库文件或 vendor/node_modules。
- 按用户最新 Coding 规则优先完成代码和验证；Changed Files Tracking 在最终按实际 diff 统一更新，Execution Log 汇总实际完成步骤及验证。不逐文件切换文档。

## 2. Current Understanding

### 2.1 基线与证据

- 仓库 HEAD 与部署 SHA 在 backend、frontend、scripts、deploy、docs/openapi、package.json 和 pnpm-lock.yaml 没有产品差异；后续提交为文档/证据等。
- 上一阶段公开 GET /v1/meta 确认 deployed commit/spa_build_sha 为 02b09f7e；未执行业务写接口或软件测试。
- 权威来源为报告顶部 R34 EXECUTED / NOT ACCEPTED。完整 22 项 PHPUnit 名称见 docs/testing/evidence/R33_20261229_02b09f7e/phpunit-failures.txt。
- 历史统计是 3,807 tests、3,784 passed、1 skipped、22 failed。另 PHPStan、frontend typecheck/build 失败；其余 18 个门禁为独立补跑成功，不是一次 gate:all 完整通过。
- 工作区原有报告修改和未跟踪证据保留。此文件以新名称创建，不覆盖旧计划或证据。

### 2.2 调用链、数据与状态消费者

| 模块 | 当前调用 / 数据流 | 状态所有权和消费者 |
| --- | --- | --- |
| 公告/通知 | NoticeGovernanceController → CommandRunner → NoticeGovernanceService → NoticeApprovalWorkflowAdapter → CaseDecisionService | Workflow 提供 case/decision Contracts 与审批编排并维护 workflow_tasks；静态表归属中 cases/decisions/effects/lifecycle_tasks 属 Lifecycle。Engagement 维护 notice/受众快照；通知有效性和读取消费冻结受众与公告终态。本计划不迁移这些 writer。 |
| IAM/UI | 代码 whitelist → IAM role publication → PermissionProjection → /v1/me/permissions → session store/router/控件 | IAM owns role_pages、role_ui_permissions、capabilities、authority bindings；维度分别判断。 |
| Time/Workflow | 专用请求 → Workflow case/task → decide/decideMany → owning effect → Time projection/ledger/calendar | 统一 inbox、专用 queue、有效考勤和工资输入共同消费任务及有效事实。 |
| People/合同 | 请求校验 → scoped contract projection → 分页 CSV 全准备 → audit → stream | People service 已有同模块事务和合同读取；Lifecycle version ledger 经 Contract；传输消费已准备 bytes。 |
| Benefits/Payroll | plan/enrollment commands → RECORD/REVERSAL ledger → BenefitPayrollInputService → SnapshotService → CalculationService | Payroll owns plan/enrollment/transactions；个人扣款、单位成本、冲正和不可变工资快照消费净值。 |
| Talent/Reporting | 场次/报名/考试/签到 → 结业、档案、报表；订阅 schedule→occurrence→job→报告/通知 | Talent owns training facts；Reporting owns subscription/execution；执行时重新授权。 |
| 前端日历 | LeaveWorkspacePage load 清空/替换 requests → LeaveCalendarPanel | 当前 cells 是 setup 常量，渲染格子不会响应 props 更新；列表和 pendingCount 已响应。 |

### 2.3 已确认的根因及文档偏差

1. 13 项公告在 decision fixture 阶段 404；fake 的 permits 使用 SELF 推导 CASE 权限。并非已经确认“发布后详情读 404”。
2. 3 项 IAM 测试自行 seed 的预设已改变，旧“全部只读”断言陈旧；运行库 282 行不是直接因果。
3. Travel 已使用 decideMany；FakeWorkflowCasePort 的 pendingDecisionCaseIds 恒空。生产待办不能退回按 managed employment 推断。
4. notifications.delivery.dispatch 与 notifications.template.create 已转 PAGE_ACTION；当前 212/47/0，CSV 总行数 259；旧 210/49 断言陈旧。
5. People Controller 的 DB::transaction 命中两项全文架构规则；没有发现这段跨模块 raw table 写。arch:test 检查范围不同，其历史 PASS 不与 PHPUnit 失败矛盾。
6. PHPDoc 位于 attribute 后未绑定方法；TS 在缩窄 unknown 前访问 fields。frontend build 先 vue-tsc，故两门禁同根因。
7. BenefitService 的 previous 非空免检与 OpenAPI “完全无交集 422”冲突，旧 BenefitTest 的 201 正例也冲突。按确认需求/契约修复，保持 overlap 而非改为 containment。
8. CommandRunner/IdempotencyService 可提前建立 RR snapshot；plan 锁串行化之后普通参保 IDs 和 RECORD exists 仍是旧视图。需两个 current read，并统一导入在内的锁顺序。
9. 请假余额已有净 pending/effective_consumed；日历常量缓存是独立的可达消费者问题。不可达旧 balances 方法不纳入修复。
10. BUG-0185 原缺陷是“条款接口接受工资却静默丢弃”；当前 TermsService::assertNoSalaryWrite 已明确 422，保留历史兼容字段。V2.4 方案要求执行薪酬来自 Payroll compensation / Lifecycle 调薪，不允许为此恢复 employment_terms 第二工资事实。原计划“直接条款写入工资成功”的复核预期错误，改为显式拒绝 + 官方薪酬正向闭环，需求目标仍是消除静默丢失及计薪阻断。
11. BUG-0215 的 registry/2 是 scope=all，/3 是无 scope 显式 subject；原计划顺序颠倒。LeaveController::requests 的无 scope 分支未读取 query employment_id，调用 selfEmployment 会回退 actor，违反管理 actor/subject 规则及现 OpenAPI 的显式主体描述；需修该读取分支、现有日期测试和契约说明。scope=all、日期过滤和未分页返回保持。
12. 旧 230 项 registry 含 BUG-0200/2、0201/2、0202/2 三个 R32 追加 RR/跨月场景，不能自动继承为本轮已确认原验收或隐藏未执行状态；第 5.4 节明确本轮原验收 recipe 集合及这些关联风险。BUG-0230 handler 第四页目前查员工详情，原需求第四页为合同详情，需改验收路径和夹具。

### 2.4 允许修改的文件清单（PLANNED，不是已修改记录）

| File | Planned action | Step / Responsibility |
| --- | --- | --- |
| docs/plans/2026-12-29-r34-gate-and-historical-defect-closure-implementation-plan.md | Add | 正式计划、追踪、日志与当前草案自检修订 |
| backend/tests/Support/EngagementAuthorizer.php | Modify | 1：fixture feature/object 分离 |
| backend/tests/Feature/IAM/MePermissionsPageGrantTest.php | Modify | 2：attendance 显式期望 |
| backend/tests/Feature/IAM/Step42AuthorizationBoundaryTest.php | Modify | 2：批准角色/UI 白名单 |
| backend/tests/Feature/Time/TimeApprovalEffectTest.php | Modify | 3：travel batch 字面断言 |
| backend/tests/Feature/Time/TravelPolicyExpenseTest.php | Modify | 3：显式 managed case 任务 fixture |
| backend/tests/Support/Time/FakeWorkflowCasePort.php | Modify | 3：测试专用 pending ID 配置 |
| backend/tests/Contract/V27RegisteredResourceContractTest.php | Modify | 4：当前 212/47 计数及身份 |
| backend/app/Modules/People/Http/Controllers/ContractLifecycleController.php | Modify | 5：HTTP 投影/CSV callbacks |
| backend/app/Modules/People/Services/ContractLifecycleService.php | Modify | 5：完整 export 事务编排 |
| backend/tests/Feature/People/ContractLedgerFilterTest.php | Modify | 6：PHPDoc/attribute 顺序 |
| frontend/tests/e2e/real/full-audit-defect-closure.spec.ts | Modify | 6：data/fields narrowing；10：复用现有真实场景 |
| backend/app/Modules/Payroll/Services/BenefitService.php | Modify | 7/8：有效期和锁序/current read |
| backend/tests/Feature/Platform/BenefitTest.php | Modify | 7：合法续版正例和零写负例 |
| backend/app/Modules/Payroll/Imports/BenefitImportHandler.php | Modify | 8：import 同 owner 锁序 |
| backend/tests/Integration/Payroll/BenefitPeriodConcurrencyTest.php | Add | 8：自包含真实 RR 两连接测试 |
| frontend/src/modules/time/leave/components/LeaveCalendarPanel.vue | Modify | 9：computed cells |
| frontend/tests/unit/LeaveCalendarPanel.spec.ts | Add | 9：props 更新行为 |
| backend/app/Modules/Time/Http/Controllers/LeaveController.php | Modify | 9：无 scope 管理列表读取显式 subject，复用已有 subjectEmployment |
| backend/tests/Feature/Time/LeaveRequestAsOfTest.php | Modify | 9：真实管理意图的 subject/date/负向回归 |
| docs/openapi/openapi.yaml | Modify | 9：既有 GET 的无 scope 显式 subject / 未分页说明与参数约束 |
| frontend/src/generated/api.ts | Modify | 9：按现有 OpenAPI 生成流程同步既有 operation；仅记录实际生成diff，不新增 route/action |
| backend/tests/Feature/Talent/TrainingLifecycleTest.php | Modify | 10：真实空场次 COMPLETED/CANCELLED 和 replay |
| docs/testing/后台管理系统全量测试与缺陷审计报告.md | Modify | 10：仅当前新增处置和统计/因果更正 |
| docs/testing/evidence/audit-remediation-20261229/defect-disposition.json | Modify | 10：追加本次编号的当前 R34 结果/证据引用，保留冻结历史、旧 registry aggregate 与关联 NOT RUN |
| docs/testing/evidence/r34-implementation-20261229/ | Add generated artifacts | 10：下文限定的当前执行证据 |

新证据目录限定文件名：gate-all.log、gate-all.exit.txt、focused-tests.log、mysql-benefit-concurrency-red.log、mysql-benefit-concurrency-green.log、mysql-benefit-concurrency-red.junit.xml、mysql-benefit-concurrency-green.junit.xml、api-db-evidence.json、browser-evidence.json、mcp-acceptance.json、role-page-matrix.json、fixture-manifest.json、defect-disposition-current.json、cleanup.json。MCP 快照/截图仅存该目录的 mcp/ 子目录并由 mcp-acceptance.json 引用。已有 harness/runner、V27 36-case manifest、phpunit.mysql.xml、共享 UI 和其他源码均只读复用；OpenAPI/生成物只允许 Step9 列出的既有 GET 调整。需要增加文件或修改其他只读位置时按 Plan Adjustment 暂停。

### 2.5 需求 / 方案符合性与证据映射

执行者同时阅读下表中的需求/方案和对应 Step；旧 R32 执行授权、旧 PASS 和 registry 派生的额外验收均不替代本会话 R34 权威需求。根 AGENTS 的 V2.5/V2.7 管理后台规则优先于旧文档中的 SELF、自助或 SaaS 表述。V2.4 第 5.1.2 节（978–983）的实际 compensation/调薪执行源，具体替代 docs/07-business-rules.md 第50、219–220行仍写 terms salary snapshot/version 的旧来源表述；07 中其余整数金额、账本、快照和历史约束继续适用。本计划记录该已批准方案与旧文档的不一致，不修改需求或恢复第二工资 writer。

| 需求 / 方案依据 | 必须保持的约束 | 本计划落实 / 成功证据 |
| --- | --- | --- |
| 本会话需求；docs/testing/后台管理系统全量测试与缺陷审计报告.md 顶部 R34；phpunit-failures.txt 1–22 | BUG-0233 为当前明确待修；历史 52 按原触发器复核；0230/0231 先当前部署复核，0225 保持关闭 | Steps1–6 覆盖 13+3+2+2+2；Step10 按编号和实际状态处置，完整 gate:all 与原始结果分别记录 |
| docs/HRMS_V1.0_解决方案_第一性原理重构.md；docs/01-architecture.md；docs/03-data-model.md | 事实/决定/Effect/账本/投影分层，唯一 writer，跨模块 Contracts，actor 与 subject 分离 | Steps1/3/5/8/9 保持边界；Step10 验证 task→decision→effect→owner→用户投影→工资/审计，读取范围外零事实泄露 |
| docs/FactoryHR_V2.4_需求与技术设计说明书.md 第 5.1.2 节（978–983）；docs/07-business-rules.md | 工资唯一执行源、整数金额、decimal rates、版本/冻结/发布历史不可改写；terms 只保存非薪酬新条款及旧兼容字段 | Steps7/8 的合法窗口/唯一 RECORD/冲正时序；0185 显式拒绝直接工资字段，官方 compensation/调薪进入实际工资；冻结快照 hash 不变 |
| docs/02-permissions.md；Accepted ADR-0047/0048；docs/implementation/v27/requirements-breakdown.md | 一个 IAM/投影；page、menu、UI operation、capability、scope、field ceiling 独立；IAM 绑定 UTC 日期 | Steps1/2/4 固定批准预设、真实 route/action 身份；Step10 独立真实角色、对象与字段正负证据，保留自定义撤权 |
| docs/06-workflows.md；Accepted ADR-0005 | 合法 case/task、独立审批、Decision 与 Effect 分列、owner 幂等重试和补偿 | Step3 保留 batch 锁序及禁止 owner/month/effect 越界断言；Step10 验证 0165/0186/0200–0208/0214 的任务、因果收尾和下游 |
| 根 AGENTS 11/13；docs/openapi/openapi.yaml GET /v1/time/leave/requests | 管理读取选定 employee subject，不能回退 acting employment；保留既有管理入口和 capability guard | Step9 以 subjectEmployment 处理显式 ID；0215/2 scope=all 分页和 /3 无 scope 未分页分别验证，无新 SELF grant |
| docs/05-ui-guidelines.md；ADR-0041；V2.6 remediation plan | Vue/Element Plus、现有页面/表格/表单/picker 原语，菜单仅展示 | Step9 局部 computed 日历；Step10 复用原页面原语/深链接，不修改共享 UI、导航或全局 Element CSS |
| V2.4 需求书第 5.3 / 6.10 节（182–186、271–274） | 用户可见结果由 Playwright MCP 模拟人为操作验收；自动测试/API/日志不能替代 | Step10 与第 5.4 节分别维护自动回归、MCP 人为正负操作、快照/截图和 owner/下游证据；未执行明确 NOT RUN |
| 根 / backend AGENTS 的 TDD、Contracts、forward-only、证据和门禁规则 | 不伪造 RED/GREEN，不放宽授权、不修改合并迁移；契约和生成物同步；提交前实际运行 gate:all | 各 Step 有独立 RED/GREEN；第 5.3 节真 MySQL 证据；第 5.4 节源/环境/recipe 校验；本轮仅修计划，产品验证 NOT RUN |

## 3. Implementation Steps

每个 Step 的 Verification 在审批时均为 NOT RUN；用户已确认后执行。最终统一更新第4节，汇总GREEN步骤与实际Execution Log；环境命令调整见Adjustment2。

### Step 1

#### Target

- backend/tests/Support/EngagementAuthorizer.php，Engagement 测试 authorizer 的 permits。
- 验证复用 NoticeAudienceTest、NotificationDeliveryAndRevocationTest、V27RoleAudienceTest、NoticeGovernanceTest；这些测试文件本 Step 不改。

#### Current Behavior

permits 委托 allows(SELF)，而 workflow.case.decide 的 allows 要求 CASE + 非空 ID。合法 fixture 审批人也缺 feature 权限，13 项测试尚未执行到发布后断言。

#### Change

- [ ] 先运行原四套测试，记录正确 RED 和受阻位置。
- [ ] 只替换 permits 方法；constrain、allows、fields 保持原逻辑。

~~~php
public function permits(Principal $principal, string $capability, string $businessDate): bool
{
    if ($capability === 'workflow.case.decide') {
        return in_array(
            $principal->userId(),
            array_filter([$this->managerUserId, $this->caseApproverUserId]),
            true,
        );
    }

    return $this->allows($principal, $capability, AnchorRef::self(), $businessDate);
}
~~~

- [ ] 检查真实 CASE 授权和 task/notice 归属仍由生产 adapter/core 判断；fake 自身只检查 actor、CASE、非空 ID，不宣称能够识别任意错误 CASE ID。
- [ ] GREEN 后追踪实际 publish、冻结 audience、撤回/过期通知失效；后续新失败须按真实原因调查。

#### Reason

修复 fixture 与生产 Authorizer 接口的语义差异，使已有业务回归真正执行。

#### Risk

若放宽生产 core 或 fake 未配置 actor，会掩盖越权。能力撤销的 NoticeGovernanceTest 必须继续 404、decision=0、notice=PENDING。

#### Verification

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR\backend'
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'NoticeAudienceTest|NotificationDeliveryAndRevocationTest|V27RoleAudienceTest|NoticeGovernanceTest'
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
~~~

预期：EXIT=0；原 13 条可进入后续受众/失效断言，原权限撤销负例保持。

### Step 2

#### Target

- backend/tests/Feature/IAM/MePermissionsPageGrantTest.php：attendance projection 预期。
- backend/tests/Feature/IAM/Step42AuthorizationBoundaryTest.php：HR 预设方法。
- 只读复用 RoleUiPermissionAuthorizationApiTest、RolePagesTest、RolePageAssignmentCatalog。

#### Current Behavior

HR_ADMIN 已有批准的管理 UI；ATTENDANCE_SPECIALIST attendance 仍 read/export；HR_SPECIALIST employee 已有 import/read。旧测试把当前预设压回只读。

#### Change

- [ ] 复现 3 项旧断言失败，确认失败来自本测试 seed 而非运行库行数。
- [ ] MePermissions 的 expected 根据角色明确选择，不从 production catalog 计算。

~~~php
$expected = $roleCode === 'HR_ADMIN'
    ? ['create', 'delete', 'export', 'import', 'read', 'update']
    : ['read', 'export'];
$this->assertEqualsCanonicalizing($expected, $attendanceUi[0]['operations'], $roleCode);
~~~

使用该方法现有 attendanceUi 提取结果，保留原 projection 和权限边界断言。

- [ ] Step42 方法改名为 test_shipped_hr_ui_presets_follow_approved_resource_whitelists；保留现有 hrRoles provider，使用下面固定 expected map。

~~~php
$expectedByRole = [
    'HR_ADMIN' => [
        'people.employee' => ['create', 'delete', 'export', 'import', 'read', 'restore', 'update'],
        'people.employee.detail' => ['create', 'delete', 'read', 'update'],
        'people.department' => ['create', 'delete', 'export', 'read', 'update'],
        'people.position' => ['create', 'export', 'import', 'read', 'update'],
        'people.movement' => ['approve', 'create', 'read', 'update'],
        'people.contract' => ['archive', 'create', 'create_template', 'publish_template', 'read', 'update'],
        'people.contract.detail' => ['read', 'update'],
        'time.attendance' => ['create', 'delete', 'export', 'import', 'read', 'update'],
        'time.leave' => ['approve', 'create', 'delete', 'read', 'update'],
        'time.overtime' => ['approve', 'create', 'read', 'update'],
        'time.travel' => ['approve', 'create', 'publish', 'read', 'update'],
        'talent.performance' => ['approve', 'create', 'publish', 'read', 'update'],
        'talent.recruitment' => ['approve', 'create', 'read', 'update'],
        'talent.training' => ['create', 'delete', 'publish', 'read', 'update'],
        'payroll.run' => ['read'],
        'payroll.run.detail' => ['read'],
        'benefits.plan' => ['create', 'delete', 'read', 'update'],
        'platform.notice' => ['archive', 'create', 'delete', 'publish', 'read', 'update'],
        'platform.workflow' => ['approve', 'create', 'read', 'review', 'update'],
        'reporting.report' => ['export', 'read'],
        'platform.notification.delivery' => ['create', 'read', 'update'],
        'platform.notification.template' => ['create', 'read'],
    ],
    'HR_SPECIALIST' => [
        'people.employee' => ['import', 'read'],
        'people.employee.detail' => ['read'],
        'people.department' => ['read'],
        'people.position' => ['read'],
        'people.movement' => ['read'],
        'people.contract' => ['read'],
        'people.contract.detail' => ['read'],
        'time.attendance' => ['read'],
        'time.leave' => ['read'],
        'time.overtime' => ['read'],
        'time.travel' => ['read'],
        'reporting.report' => ['read'],
    ],
];
$actual = [];
foreach ((new RolePageAssignmentCatalog)->uiPermissionsForRole($roleCode) as $permission) {
    $operations = $permission['operations'];
    sort($operations);
    $actual[$permission['permission_key']] = $operations;
}
$expected = $expectedByRole[$roleCode];
foreach ($expected as &$operations) {
    sort($operations);
}
unset($operations);
ksort($expected);
ksort($actual);
$this->assertSame($expected, $actual, $roleCode);
~~~

- [ ] 保留 Step42 page/UI/capability 独立负例；独立种子 API 测试继续核对 HR_ADMIN 91 对和 SYSTEM_ADMIN/AUDITOR export 分离。

#### Reason

测试必须表达获批策略，不能把生产合法管理操作删掉来满足历史只读命题。

#### Risk

避免从生产输出反算 expected，避免 capability 自动生成 UI grant；存量运营角色不由 seeder 强制覆盖。

#### Verification

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR\backend'
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'MePermissionsPageGrantTest|Step42AuthorizationBoundaryTest|RoleUiPermissionAuthorizationApiTest|RolePagesTest'
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
~~~

预期：EXIT=0；三个旧失败消失，固定预设、缺 UI/缺 capability 及 scope/field 配置不被 UI 写入扩大继续成立。这四套定向测试不证明真实对象越范围拒绝或字段裁剪；该证据由 Step10 真实角色/对象矩阵单独执行。

### Step 3

#### Target

- backend/tests/Feature/Time/TimeApprovalEffectTest.php：specialized approval 源码断言。
- backend/tests/Support/Time/FakeWorkflowCasePort.php：pendingDecisionCaseIds 及测试配置接口。
- backend/tests/Feature/Time/TravelPolicyExpenseTest.php：managed case fixture。

#### Current Behavior

Travel approve 通过预锁 case 后 decideMany；旧测试只匹配 decide。fake 恒空任务集合使 managed approvals total=0；不能把 SUBMITTED case 自动视为当前 actor 的任务。

#### Change

- [ ] 复现两项失败。
- [ ] TimeApprovalEffectTest 的 provider 若为 TravelService，断言 decideMany 和 case 预锁先于调用；其余 overtime 保留 decide。保留现有 558–561 行全部禁止 owner/月提前锁、forceFill、直接 effect 的断言。

~~~php
if ($service === TravelService::class) {
    $this->assertStringContainsString('$this->workflow->decideMany(', $source);
    $lockAt = strpos($source, '$this->workflow->lockCasesForCommand(');
    $decideAt = strpos($source, '$this->workflow->decideMany(');
    $this->assertNotFalse($lockAt);
    $this->assertNotFalse($decideAt);
    $this->assertLessThan($decideAt, $lockAt);
} else {
    $this->assertStringContainsString('$this->workflow->decide(', $source);
}
~~~

使用现有方法的 $service / $source 局部变量；只替换原 557 行对应判断。

- [ ] fake 增加私有显式集合和完整测试专用接口，不改生产 WorkflowCasePort。

~~~php
/** @var list<int> */
private array $pendingDecisionIds = [];

private bool $pendingDecisionIdsConfigured = false;

/** @param list<int> $caseIds */
public function setPendingDecisionCaseIds(array $caseIds): void
{
    $this->pendingDecisionIdsConfigured = true;
    $this->pendingDecisionIds = array_values(array_unique($caseIds));
    sort($this->pendingDecisionIds, SORT_NUMERIC);
}

public function pendingDecisionCaseIds(array $caseTypes): array
{
    return array_values(array_filter(
        $this->pendingDecisionIds,
        function (int $caseId) use ($caseTypes): bool {
            $case = $this->cases[$caseId] ?? null;

            return $case !== null
                && in_array($case->type, $caseTypes, true)
                && in_array($case->status, ['SUBMITTED', 'IN_REVIEW'], true);
        },
    ));
}
~~~

- [ ] 在 TravelPolicyExpenseTest 创建 managed case 后配置 $this->workflow->setPendingDecisionCaseIds([$caseId])。manager fixture补独立workflow.case.decide；unmanaged trip补合法TRAVEL_REQUEST case并保持非本人任务。fake的approvalContext仅在显式集合配置后按同集合判can_decide，未配置保持旧默认。保留 total=1、unmanaged 404、trip/case状态不变；决定后依赖状态过滤退出队列，失败回滚后集合仍有效。
- [ ] 真实任务、资格、双 case、冻结日期、effect 和 rollback 由既有 real template/queue suites 验证。

#### Reason

修订测试所建模型与真实批量审批/待任务接口的差异。

#### Risk

不能削弱禁锁/禁直写断言，不能把 fake 返回所有 case，也不能恢复旧按今日 managed employment 求交的生产队列。

#### Verification

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR\backend'
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'TimeApprovalEffectTest|TravelPolicyExpenseTest|TravelApprovalRealTemplateMatrixTest|TravelProjectionQueueTest'
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
~~~

预期：EXIT=0；两旧失败消失，真实 task、两 case、冻结日期、失败回滚和范围外负例保持。

### Step 4

#### Target

backend/tests/Contract/V27RegisteredResourceContractTest.php：live registry、disposition CSV 和 gaps 的计数/身份断言。

#### Current Behavior

两个通知动作已经合法转为 PAGE_ACTION；live generated artifacts 和 audit scripts 为 212/47/0。测试仍期待 210 page actions、49 service actions/gaps。

#### Change

- [ ] 运行原 Contract test 并记录 RED；先核对下表完整链，不生成或修改产品 manifest。

| Action | OpenAPI operation / API | Capability | UI operation |
| --- | --- | --- | --- |
| notifications.delivery.dispatch | dispatchNotification / POST /v1/notifications/dispatch | notification.delivery.manage | platform.notification.delivery/create |
| notifications.template.create | createNotificationTemplate / POST /v1/notification-templates | notification.template.manage | platform.notification.template/create |

来源：docs/generated/action-input.json、frontend/src/router/registry.ts、docs/openapi/openapi.yaml、backend/routes/api.php、frontend/src/authorization/uiBusinessPermissionCatalog.ts、NotificationsPage.vue、notifications.ts、generated TS/PHP/registered-resources、docs/implementation/v27/action-disposition.csv。

- [ ] 第 73/264 行 210→212；第 74/287 行 49→47；总 disposition 行数仍 259。
- [ ] 在既有 exact-identity 测试补明确包含上述两个 notifications page/action/API 组合，并确认 service_actions/gaps 中旧 dispatchNotification INTERNAL_ACTION、createNotificationTemplate SERVICE_ACTION 已移除。
- [ ] 保留所有 page/API/capability、digest/parity、无空列和无未处置 gap 的断言。
- [ ] 第 295–309 行注明日期的 2026-12-01 measurement snapshot 保持原值 49；live 和历史事实分别核对。

#### Reason

消除陈旧计数，同时把两项变化绑定到具体身份及实际消费者，避免数字凑齐掩盖遗漏。

#### Risk

不能只改两个 210 而遗漏 49；不能改 CSV 总数、历史快照或已同步的 generator expectedCounts。仓库没有名为 OperationCatalog 的类，不增加它。

#### Verification

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR\backend'
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Contract/V27RegisteredResourceContractTest.php
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
Set-Location -LiteralPath 'D:\code\ai\factoryHR'
pnpm actions:check
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
pnpm openapi:check
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
~~~

预期：各 EXIT=0，38 pages、212 PAGE_ACTION、47 service/gap、0 capability/page gap、259 rows 和精确身份一致。

### Step 5

#### Target

- backend/app/Modules/People/Http/Controllers/ContractLifecycleController.php：exportContracts、constructor/imports。
- backend/app/Modules/People/Services/ContractLifecycleService.php：新增特定 exportContracts 方法。
- 只读复用 ContractWorkspaceTest、ContractLedgerFilterTest、ArchitectureBoundaryTest、ModuleOwnershipTest。

#### Current Behavior

Controller 直接 DB::transaction，包含全量分页、CSV 行映射、计数一致检查和 audit。csvResponse 已完整准备临时 bytes，FILE_GENERATED 后才返回 stream；两项全文架构规则拒绝 controller 中 DB::。

#### Change

- [ ] 先复现架构 RED；同时记录既有导出行为测试的基线。
- [ ] 在现有 ContractLifecycleService 新增特定 owner 方法，导入 Closure、RuntimeException、StreamedResponse；复用它已有 DB 和 AuditRecorder。

~~~php
/**
 * @param Closure(?int, ?int, ?string): ProjectionResult $projectPage
 * @param Closure(string, list<string>, iterable<list<mixed>>, Closure(int): void): StreamedResponse $prepareCsvResponse
 */
public function exportContracts(
    Principal $principal,
    Closure $projectPage,
    Closure $prepareCsvResponse,
): StreamedResponse {
    return DB::transaction(function () use ($principal, $projectPage, $prepareCsvResponse): StreamedResponse {
        $first = $projectPage(null, null, null);
        $asOf = $first->asOf;
        $expectedRows = $first->total;
        $filename = 'employment-contracts-'.$asOf.'.csv';
        $rows = (static function () use ($projectPage, $asOf): \Generator {
            for ($page = 1; ; $page++) {
                $projection = $projectPage($page, 100, $asOf);
                foreach ($projection->items as $row) {
                    yield [
                        $row['contract_no'] ?? '',
                        $row['employee_no'] ?? '',
                        $row['employee_name'] ?? $row['person_name'] ?? '',
                        $row['contract_type'] ?? '',
                        $row['status'] ?? '',
                        $row['start_date'] ?? '',
                        $row['end_date'] ?? '',
                        $row['signed_on'] ?? '',
                    ];
                }
                if (count($projection->items) < 100) {
                    break;
                }
            }
        })();

        return $prepareCsvResponse(
            $filename,
            ['合同编号', '员工编号', '员工姓名', '合同类型', '状态', '起始日', '截止日', '签署日'],
            $rows,
            function (int $written) use ($principal, $asOf, $filename, $expectedRows): void {
                if ($written !== $expectedRows) {
                    throw new RuntimeException('Contract export row count does not match the projection.');
                }
                $this->audit->record(
                    actorUserId: $principal->userId(),
                    action: 'people.contract.exported',
                    aggregateType: 'employment_contract',
                    aggregateId: $asOf,
                    after: ['rows' => $written, 'as_of' => $asOf],
                    metadata: ['phase' => 'FILE_GENERATED', 'filename' => $filename],
                );
            },
        );
    });
}
~~~

上述完整方法沿用原有行映射、数量检查和审计参数；prepare callback 必须在事务内完全消费 rows 并调用 afterPrepared。

- [ ] 第一次 projectPage(null,null,null) 使用原始请求，保留 page=0、非整数 page、page_size>100 等 422。之后 projectPage($page,100,$asOf) 固定投影时间和分页。
- [ ] Controller 只 resolve principal 并提供两个 typed callbacks：第一个只覆盖非 null 的 page/page_size/as_of 后调用现有 contractProjection；第二个调用既有私有 csvResponse。

~~~php
function (?int $page, ?int $pageSize, ?string $asOf) use ($request, $principal): \App\Shared\Projections\ProjectionResult {
    $overrides = [];
    if ($page !== null) {
        $overrides['page'] = $page;
    }
    if ($pageSize !== null) {
        $overrides['page_size'] = $pageSize;
    }
    if ($asOf !== null) {
        $overrides['as_of'] = $asOf;
    }
    $pageRequest = $request->duplicate(query: array_replace($request->query->all(), $overrides));

    return $this->contractProjection($pageRequest, $principal, 'people.contract.export');
}
~~~

- [ ] 迁入完整行映射、数量不一致异常和 audit 参数；csvResponse 的资源关闭、BOM、fputcsv 和 transmission 保持原实现。
- [ ] 删除 controller 的 DB import/直接 transaction、仅导出使用的 AuditRecorder import/injection；RuntimeException 和 Throwable 仍由 csvResponse 使用。
- [ ] 不新增 transaction(callback) 通用接口；不改变 projection、field ceiling、Contract ledger writer 或 routes/OpenAPI。

#### Reason

将完整业务导出编排归入现有 owning service，保持 HTTP 校验/投影和 bytes 响应职责；修改仅涉及两个文件。

#### Risk

首投影不能被默认分页覆盖或移出事务；generator 必须在事务内完全消费。后页失败、total drift、audit 写后抛错必须回滚，返回后的 transmission 不允许查询或审计。迁移期间 scope 和每页字段 ceiling 不得降低。

#### Verification

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR\backend'
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'ContractWorkspaceTest|ContractLedgerFilterTest|ArchitectureBoundaryTest|ModuleOwnershipTest'
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
& ..\.tools\php\php.exe artisan arch:test
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
~~~

预期：EXIT=0；覆盖 20/100/100+ 行、page_size=1 仍全量导出、原非法过滤 422、跨日固定、范围/敏感字段拒绝、后页/总数/审计失败回滚、资源关闭和传输零 query/audit。既有 Reflection 调用 csvResponse 仍有效。

### Step 6

#### Target

- backend/tests/Feature/People/ContractLedgerFilterTest.php：第 261 行附近 PHPDoc 与 DataProvider。
- frontend/tests/e2e/real/full-audit-defect-closure.spec.ts：第 172 行 data/fields。

#### Current Behavior

PHPDoc 在 attribute 后未绑定 iterable value type；TS response.body.data 是 unknown，却直接读取 fields，触发 TS2339；build 先运行 vue-tsc，同一错误再次阻断。

#### Change

- [ ] 先运行 PHPStan/typecheck，确认原错误位置。
- [ ] PHP 将既有 @param array<string,string> 放到 DataProvider 前，保持 provider、方法参数和所有过滤断言。
- [ ] TS 对 data 和 fields 都做非空、非数组 record 缩窄；unknown 的属性只能在缩窄后读。

~~~ts
const data = response.body.data
const dataIsRecord = data !== null && typeof data === 'object' && !Array.isArray(data)
const fieldValue = dataIsRecord ? (data as Record<string, unknown>).fields : undefined
const fieldsAreRecord = fieldValue !== null && typeof fieldValue === 'object' && !Array.isArray(fieldValue)
const fields = fieldsAreRecord ? fieldValue as Record<string, unknown> : undefined
const expected = ['person.family_name', 'terms.salary_minor']
record.check(
  'server-field-associations',
  'negative_api',
  expected,
  Object.keys(fields ?? {}).sort(),
  dataIsRecord && fieldsAreRecord
    && expected.every(name => Object.hasOwn(fields ?? {}, name))
    && !Object.hasOwn(fields ?? {}, 'employment.employee_no'),
)
~~~

- [ ] 保留 422、VALIDATION_FAILED、字段 association、零 lifecycle_intent/employee/success audit；非法或畸形 envelope 必须 FAIL。
- [ ] 不增加 any、ignore、baseline、test exclusion；BUG-0225 的 CLOSED 处置不因类型修订改变。

#### Reason

修复类型声明/消费顺序，使既有负面验收能够编译并准确失败。

#### Risk

默认空对象若不参与真假判断可能把畸形响应判为成功；必须显式要求两个 record predicate。

#### Verification

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR\backend'
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/People/ContractLedgerFilterTest.php
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
Set-Location -LiteralPath 'D:\code\ai\factoryHR'
pnpm typecheck
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
pnpm lint
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
$r34PriorApiMode = [Environment]::GetEnvironmentVariable('VITE_API_MODE', 'Process')
try {
    $env:VITE_API_MODE = 'http'
    pnpm --dir frontend run build
    $r34BuildExit = $LASTEXITCODE
}
finally {
    [Environment]::SetEnvironmentVariable('VITE_API_MODE', $r34PriorApiMode, 'Process')
}
if ($r34BuildExit -ne 0) { throw "HTTP build failed: $r34BuildExit" }
~~~

预期：PHPStan 0 error，所有命令 EXIT=0；TS2339 消失。执行时保存/恢复 VITE_API_MODE 原值；不得持久改 .env。

### Step 7

#### Target

- backend/app/Modules/Payroll/Services/BenefitService.php：createEnrollment、assertEnrollmentWithinPlan。
- backend/tests/Feature/Platform/BenefitTest.php：原合法续版正例和新增窗口负例。

#### Current Behavior

helper 在 previous 非空时跳过 plan 相交校验；createEnrollment 在校验前截断前驱。原测试对已结束旧 plan 的 07-01 续版期待 201，与 OpenAPI 半开窗口完全无交集 422 的契约冲突。

#### Change

- [ ] 先补同旧 plan 的 07-01/更晚续版 422 负例，在当前实现观察正确 RED；断言前驱全行、参保总数、交易数、成功审计均无变化。
- [ ] 原 old plan [01-01,07-01) 的合法续版改为 05-01；保留 201、version=2、旧费率和整数个人/单位金额、前驱截止 05-01。
- [ ] 删除 helper 的 previous 参数及提前 return，createEnrollment 在前驱截断前调用三参数校验；其他既有调用保持三参数。

~~~php
$this->assertEnrollmentWithinPlan($effectiveFrom, $effectiveTo, $lockedPlan);
$version = $latest === null ? 1 : ((int) $latest->version) + 1;
if ($latest !== null && $latest->effective_to === null) {
    $latest->forceFill(['effective_to' => $effectiveFrom])->save();
}
~~~

- [ ] 保留 effectiveFrom<=latest.effective_from 的版本顺序 409；保留 to<=from 拒绝及半开相交条件：to==planFrom 或 from==planTo 都无交集，开放结束和合法部分交集允许。
- [ ] 覆盖前驱未截止/已截止两个分支；新 plan v2 从 07-01 起参保 201，旧 plan rates/versions/历史交易保持。
- [ ] 不回填已存在的历史参保；旧 plan 完全失效月份 RECORD 仍 409，不进入工资草稿。

#### Reason

每个新参保版本都是对所选具体 plan row 的新有效期声明；历史前驱不能授予已失效版本继续生效的资格。

#### Risk

不能将 overlap 擅改为全窗口 containment 或月度按日折算；先拒绝再修改前驱，确保零业务写入。历史错误数据处置如需 backfill，另经 Plan Adjustment 批准。

#### Verification

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR\backend'
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Platform/BenefitTest.php
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
~~~

预期：EXIT=0；旧 plan 无交集 422、正确 reason、零写；旧窗口内/新 plan 合法正例成功；费率、整数金额、版本和历史断言保持。

### Step 8

#### Target

- backend/app/Modules/Payroll/Services/BenefitService.php：createEnrollment、reviseEnrollmentIfChanged、createTransaction。
- backend/app/Modules/Payroll/Imports/BenefitImportHandler.php：commitUpdate。
- Add backend/tests/Integration/Payroll/BenefitPeriodConcurrencyTest.php，唯一新增并发测试文件，自包含 fixture/worker/屏障/清理。
- 只读复用 tests/Support/MySql84/{RoleLockBarrier,MySql84Environment,RealEntrypointClient}.php、PeopleScenario、compose/mysql84-test.compose.yml 和 phpunit.mysql.xml。

#### Current Behavior

CommandRunner/IdempotencyService 外层 RR 事务先读取 idempotency_keys，建立旧 read view。plan 行锁能串行进入，但锁后的普通参保 IDs 和 RECORD exists 仍读旧 snapshot；遗漏另一事务的新参保版本/RECORD。当前四条 owner 入口都采用 enrollment→plan。修补若只将登记改为 plan→enrollment/current reads、遗漏续版/修订/导入，会在新旧锁序间引入循环等待，因此四入口必须同步调整。

#### Change

- [ ] 先写专用真实 MySQL RR 测试，用第 5.3 节隔离命令复现 RED；SQLite 不能证明此类并发性质。
- [ ] 统一 plan→enrollment→ledger 顺序。非锁定 existing 只用来定位不可变 plan 指针；plan 锁后 current 重读 existing/latest，并重核 employee/plan/effective_from 身份，再校验/append。

| Entry | Exact minimal change |
| --- | --- |
| createEnrollment | 将现 221–225 plan 锁提前到 212 行 enrollment 锁前；Step7 校验仍在前驱截断前。 |
| reviseEnrollmentIfChanged | 原 305 行 ordinary lookup 得 planId，原 351–355 plan 锁提前；再锁 existing 和 latest、核对稳定身份；no-op/version/audit 不变。 |
| createTransaction | 原 450–454 plan 锁放到 445–448 enrollment 前；使用锁后身份读取当前完整参保 ID 集合和当前 RECORD。 |
| BenefitImportHandler::commitUpdate | enrollmentForUpdate ordinary 定位后先锁 plan，再原 427–434 latest 锁；重核身份；冲正守卫、intent/skipped/replay 和 owning service 调用保持。 |

- [ ] 用 ordered locking get 而不是普通 pluck，保证 ID 集合包括旧 read view 后新建的第三版；RECORD 同样使用 ordered locking first，而非普通 exists。

~~~php
$enrollmentIds = BenefitEnrollment::query()
    ->where('employment_id', (int) $lockedEnrollment->employment_id)
    ->where('plan_id', (int) $lockedPlan->id)
    ->orderBy('id')
    ->lockForUpdate()
    ->get(['id'])
    ->pluck('id');

$duplicate = BenefitTransaction::query()
    ->whereIn('enrollment_id', $enrollmentIds)
    ->where('period', $period)
    ->where('entry_type', 'RECORD')
    ->orderBy('id')
    ->lockForUpdate()
    ->first(['id']);

if ($duplicate !== null) {
    throw new ConflictException(
        'This enrollment period is already recorded.',
        ['reason' => 'BENEFIT_PERIOD_DUPLICATE', 'period' => $period],
    );
}
~~~

- [ ] 金额仍使用既有整数/Decimal 算法；不改 Payroll input 去重、createPlan、reverseTransaction 或全局隔离级别，不新增索引/迁移/通用锁抽象。
- [ ] 新测试继承 Tests\TestCase，不使用 RefreshDatabase/DatabaseTransactions。setUp 先以 Artisan::call('iam:sync-catalog', ['--reason' => 'Synthetic benefit concurrency fixture']) 同步 compiled/ACTIVE capability catalog 并断言 EXIT=0；然后创建合成 COMPANY benefit.manage binding。将 router 的 auth.session/capability alias 恢复为 AuthenticateSession/RequireCapability；forget 测试 Principal/AuthenticatedPrincipal 并清空 AuthenticationContext，走真实 login/MFA/CSRF。User factory 的 privileged 合成 TOTP 仅供该测试；stepUp 后核 AuthenticationContext::requirePrincipal()->userId() 为本 actor，不绑定 AllowAll/TestPrincipal。
- [ ] self-contained methods：fixture、actor、runRace、pauseAfterIdempotencyRead、observePlanLockWait、reapChild；直接复用 RoleLockBarrier 现有签名，不新建 helper/runner 文件。
- [ ] fork 前 transactionLevel=0、purge mysql；父子独立 reconnect、connection IDs 不同且各自有真实当前认证上下文。QueryExecuted 只匹配本 key、CMD:payroll.benefit.transaction.record、事务内首次 idempotency_keys 普通 SELECT；一次性屏障暂停 B，A commit 后释放。
- [ ] 预期拒绝的 B 请求必须调用 RealEntrypointClient::post(..., allowErrorResponse: true)，返回原 status/body 后断言 409 和 data.reason=BENEFIT_PERIOD_DUPLICATE；默认 helper 在 status≥400 抛错，不能用于此负例。A/B 各用新的独立 key，记录实际原 RECORD、审计/outbox 增量和 child exit。

| Scenario | Required exact evidence |
| --- | --- |
| 两个已有参保版本 | 单 plan [2026-01-01,2026-07-01)，v1 01-01 base=1,000,000，v2 05-15 base=1,200,000，月份05；A201，旧 view B409 BENEFIT_PERIOD_DUPLICATE；逻辑 employee/plan/month RECORD=1。 |
| 旧 view 后新增第三版 | B 针对 v2 建立 view；A 通过真实 API 从05-20建 v3 base=1,400,000 并登记05月；B 仍有合法05月窗口，却必须409而非第二笔201。 |
| owner 三入口与登记竞态 | DataProvider: createEnrollment、reviseEnrollmentIfChanged、importUpdate。A 实际登记获 plan X 后 QueryExecuted 暂停；B beforeExecuting 宣布将请求同 plan；observer 用 CONNECTION_ID→threads→data_lock_waits 核 PRIMARY/exact plan_id 等待，且 B 未持有 enrollment 的 RECORD X 锁；释放 A 后合法提交，ledger=1、版本正确、无500/死锁。B 等待不能用 SQL 完成后才触发的 QueryExecuted 宣布。 |
| 不同 plan | 同 employee/month、两连接实际并发，在不同具体 plan row 各登记201；独立金额/ledger/source 正确，不把合法两方案误当重复。 |

- [ ] revision/import 没有专用 revision HTTP route：用真实 stepUp 请求建立的 AuthenticationContext Principal 调用现有 owning 方法；竞争登记仍走真实 HTTP/CommandRunner。既有 BenefitUpdateImportTest 仅证明 preview 零业务写、append-version、replay 和冲正守卫，因继承 allow-all fixture / 直调 handler，不能证明 Platform 执行时重授权。
- [ ] Step10 在已允许 real spec 通过现有 Platform upload→preview→commit 路径补真实重授权反例：授权 actor 预览 READY，IAM owning API 撤销其 benefit.import、保留 platform.import.job.manage，重新读取权限并建立当前有效 session，commit 新 key→403；job 保持 READY、未进入 RUNNING，enrollment/ledger/platform.import.committed 成功审计增量0。ImportAuthorizationAdapter 实际检查 generic+handler.capability=benefit.import；仅撤 benefit.manage 会进入领域执行并可能返回 HTTP200+FAILED row，不能冒充本反例的 HTTP 授权拒绝。独立有效 actor 的 update commit 成功、preview 零业务写和历史版本/冲正守卫保持；不修改 import spine 或扩大授权。
- [ ] RED 必须由上表两条 stale-view 防重断言实际失败：原源码 B 得第二笔201、同逻辑键形成2个 RECORD，或明确遗漏 A 新 v3 的 RECORD。正向 case 在 RED 阶段原本通过可以保留。401/403/422/429、bootstrap、TypeError、timeout、child 崩溃或环境缺失均不构成正确 RED；GREEN 要求全部 case 通过且 failures/errors/skips/incomplete=0。
- [ ] timeout、child 非零、500、deadlock、专用 run skipped/incomplete 都 FAIL；finally 释放屏障、回滚未结束事务、回收 child、destroy 临时屏障。测试文件内不引入业务跨模块写。

#### Reason

逻辑防重键是 employee + 具体 plan + 月份，参保行 ID 是版本身份。串行进入必须同时读取当前事实；固定 owner 锁序解决读视图遗漏与循环等待两类问题。

#### Risk

plan 粒度锁会使同 plan 不同员工的 command 串行，属于已有 plan mutex 的影响；保持短事务并记录等待，不扩大为全表锁。仅更换 RECORD 查询会漏新版本，joined locking query 会恢复反向锁序。新测试在默认非 MySQL run 可 NOT RUN/skip，但专用 runner 必须拒绝 skip。

#### Verification

- [ ] 第 5.3 节独立 MySQL Compose RED→GREEN，明确文件选择，不调用 V27 36-case verifier；no skipped/incomplete。
- [ ] 以下既有定向回归全部 EXIT=0。

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR\backend'
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Platform/BenefitTest.php tests/Feature/Payroll/BenefitPayrollInputTest.php tests/Feature/Payroll/BenefitFrozenPayrollTest.php tests/Feature/Payroll/BenefitVersionHistoryTest.php tests/Feature/Imports/BenefitUpdateImportTest.php
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
~~~

- [ ] 真实 Payroll 锁输入→calculate：个人扣款/单位成本各消费获胜 RECORD 一次；v2 金额为96,000/192,000分，v3为112,000/224,000分（测试 rate 分别0.080000/0.160000），不固定无关 net 工资。snapshot 的 source_type=benefit_transaction、source_id=employment:{employmentId}|plan:{planId} 恰一份；获胜 RECORD id/source_hash 由 DB 与 manifest 关联，不为快照新增字段。
- [ ] 冲正时序分开验证：先锁输入再 reverse，live ledger 净0，已有冻结/发布/关账 snapshot byte/hash 和其 calculate 金额保留；另独立 run/period 先 reverse 再 lock，benefit inputs 为[]、个人/单位输入0，且不回退旧版本。既有 BenefitPayrollInputTest / BenefitFrozenPayrollTest 的 fake seam 定向结果不能代替 Step10 真 scheme/rules/compensation/tax 与 closed time facts 的 owner API 闭环。

### Step 9

#### Target

- frontend/src/modules/time/leave/components/LeaveCalendarPanel.vue：cells 构造。
- Add frontend/tests/unit/LeaveCalendarPanel.spec.ts；只读回归 LeaveWorkspace.spec.ts。
- backend/app/Modules/Time/Http/Controllers/LeaveController.php：requests 的无 scope 管理 subject 读取。
- backend/tests/Feature/Time/LeaveRequestAsOfTest.php：复用 TimeHttpTestCase / projection fixture 验证管理意图；真实会话证据在 Step10。
- docs/openapi/openapi.yaml、frontend/src/generated/api.ts：既有 GET 的说明与生成同步；只读复用 TimeRequestScope::subjectEmployment 和前端 api.ts。

#### Current Behavior

cells 在 setup 读取初始 props.requests 后固定。父页面保持日历 mounted，load 先清空、再替换 requests，销假重载和员工切换不会更新日期格 entries；pendingCount 和明细列表已响应。另 requests 无 scope 分支忽略 query employment_id 并调用 selfEmployment；管理人链接员工 B、选员工 A 时可能读取 B，未关联员工的管理人失败。scope=all 分支已正确读取显式 filter，forEmployment 的 as_of 过滤已经存在。

#### Change

- [ ] 先写 setProps 行为测试，固定 displayed month 的 fake clock；空→APPROVED 的格子数断言在原组件 RED。
- [ ] 保留 now/year/month/monthLabel/leading 等既有月份逻辑，只把 cells 的全部构造移入 computed<CalendarDay[]>；局部 result 数组包含 leading 空格和日期格，entries 仍读取 props.requests。

~~~ts
const cells = computed<CalendarDay[]>(() => {
  const result: CalendarDay[] = []
  for (let index = 0; index < leading; index += 1) {
    result.push({ date: '', day: 0, inMonth: false, entries: [] })
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${year}-${pad(month)}-${pad(day)}`
    result.push({
      date,
      day,
      inMonth: true,
      entries: props.requests.filter(
        request => request.fromDate <= date && request.toDate >= date
          && ['APPROVED', 'CONSUMED', 'COMPLETED'].includes(request.applicationStatus),
      ),
    })
  }
  return result
})
~~~

保留 pad、typeName/statusTone、pendingCount、template、样式和 Element Plus；实现沿用现有格式。

- [ ] 新测试使用完整 LeaveRequestItem/LeaveTypeOption 合成对象及既有 Vue Test Utils/Element Plus 配置；setProps 空→批准→撤销→另一员工，断言日期格和列表/待办数一致，不显示旧 case。只固定 Date 的 displayed month，afterEach 恢复系统时钟，不把假时钟证据当真实业务日期。
- [ ] 覆盖跨日请求、SUBMITTED 仅 pending 不入格、换 types 后名称正确；不新增业务日期/月翻页算法或共享 UI 改动。
- [ ] 在原 LeaveRequestAsOfTest 增加管理 actor B / subject A 和 B 干扰 projection，首/末/下一日精确 IDs 与未分页 total。原 SELF fixture 日期回归保留；company actor 有/无 employment link 省 subject 都422 SUBJECT_REQUIRED，畸形ID422、范围外404；补ORG_UNIT singleton管理scope=[actor]的省subject422和显式subject正向，旧SELF保持。先在原控制器看到错误读 B / 未拒绝的 RED，再修读取。

~~~php
$data = $request->validate([
    'employment_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
]);
$requestedEmployment = $employmentId
    ?? (isset($data['employment_id']) ? (int) $data['employment_id'] : null);
if ($requestedEmployment === null && ! $actor->isSelfOnly('time.leave.read')) {
    throw new ValidationException([
        'employment_id' => ['An explicit employee subject is required for management operations.'],
    ], 'An explicit employee subject is required for management operations.', [
        'reason' => 'SUBJECT_REQUIRED',
    ]);
}
$resolved = $this->scope->subjectEmployment(
    $actor,
    $asOf,
    $requestedEmployment,
    'time.leave.read',
)->employmentId;
$items = $this->enrichRows($this->requests->forEmployment($resolved, $asOf));
~~~

仅替换原无 scope 的 resolved/items 部分；其后 items/total/page=1/page_size=max(1,count) 原样保留。scope=all 的 filters/from/to/pagination/authorization 原样保留；合法既有 SELF 测试继续由已有 helper 判断，本计划不增加任何 business SELF grant。

- [ ] 更新现 OpenAPI operation timeLeaveRequestsIndex：scope=self 是旧枚举名，表示显式 subject 的未分页视图；管理 actor 在 scope≠all 时必传 employment_id，scope=all 可不指定 subject 但受授权 ledger scope。说明 from/to/page/page_size 适用于 scope=all，as_of 两分支均有效；响应结构、route、capability 和 operationId 不变。
- [ ] root pnpm openapi:generate 同步当前生成文件；若 generator 因仅描述变更无实际 diff，不将其计为已修改。不生成 action/page 变更，不手改生成物。

#### Reason

日期格是 props 的派生状态，应在其事实变化时重算。列表必须从同一个显式 subject 读取日期事实，才能使管理人选择、列表、日历和余额对应同一员工；复用现有管理 subject resolver 保持权限与日期算法一致。

#### Risk

日历结果不能作为余额、考勤或工资已正确的证明。读取修补仅改变无 scope 管理 subject 的来源与缺失/畸形输入拒绝，既有 SELF 兼容由 helper 处理；不改 scope=all、业务日期或分页算法。后续发现其他调用方依赖 management actor 回退时按 Plan Adjustment 调查，不能恢复隐式主体。

#### Verification

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR\backend'
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Time/LeaveRequestAsOfTest.php
if ($LASTEXITCODE -ne 0) { throw 'LeaveRequestAsOfTest failed' }
Set-Location -LiteralPath 'D:\code\ai\factoryHR'
pnpm openapi:generate
if ($LASTEXITCODE -ne 0) { throw 'OpenAPI generation failed' }
pnpm openapi:check
if ($LASTEXITCODE -ne 0) { throw 'OpenAPI generated check failed' }
pnpm --dir frontend exec vitest run tests/unit/LeaveCalendarPanel.spec.ts tests/unit/LeaveWorkspace.spec.ts
if ($LASTEXITCODE -ne 0) { throw 'Leave calendar/workspace tests failed' }
~~~

预期：EXIT=0；日历与显式 subject 两种 RED 分别转 GREEN。真实浏览器/MCP：在现有 displayed month 内选合法请假日 D，页面显式 as_of=D，确认请求/返回对应员工与 case；申请/批准→格子出现→同一 D 销假/重载→格子消失→换员工无旧条目。父页面默认公司今日不会返回不覆盖今日的未来请假，不能直接据此判断 computed 失败。scope=all / no-scope 的 date/ID/total 独立比较；超出 displayed month 或公司/浏览器跨月差异单列边界，不新增月翻页算法。独立检查净 used/pending、有效请假/考勤和工资缺勤输入，不凭 UI 单独关闭 BUG-0171。

### Step 10

#### Target

- backend/tests/Feature/Talent/TrainingLifecycleTest.php：终态空场次/历史 replay 验收。
- frontend/tests/e2e/real/full-audit-defect-closure.spec.ts：复用当前 harness，在本文件内按 recipe_id 补本轮原验收 API executor/native handler/fixture/当前证据输出；不改通用 harness/registry。
- docs/testing/后台管理系统全量测试与缺陷审计报告.md、docs/testing/evidence/audit-remediation-20261229/defect-disposition.json：只更新本轮目标编号的当前处置与证据引用，冻结历史保留。
- docs/testing/evidence/r34-implementation-20261229/：第 2.4 节限定的脱敏执行证据。

#### Current Behavior

TrainingLifecycleTest 的 terminal test 只设 COMPLETED，seedTrainingSession 自动带一条报名，无法证明 CANCELLED/空场次。历史 52 项、6 个空库详情页和过期公告夹具缺当前完整闭环；代码路径/旧 PASS/静态 gate 不能替代真实证据。R34 的旧 BUG-0230/0231 已不复现，但历史章节仍标待修复。

#### Change

- [ ] 原培训 test 保留已存在报名场景；增加 COMPLETED/CANCELLED provider。通过现有 POST /v1/training/programs、POST /v1/training/sessions 建真正空场次，先 assert enrollment=0，PATCH 终态后用新 key POST enrollment，409 TRAINING_SESSION_NOT_ENROLLABLE；零新 enrollment/checkin/enrolled audit，终态不变。
- [ ] 非空历史报名使用同一员工的新 key POST，200、同 ID、completed fields/audit 不变。0189 无场次课程和0190取消报名签到继续复用既有考试/报名测试；不改培训容量产品能力。
- [ ] 在同一现有 real spec 内，原 register 加 branch=1 参数并以 BUG-xxxx/n 为 key；测试按 record.value.recipe_id 分发，移除仅 branch===0 调 native 的限制。原 register 调用继续默认 /1，不影响未选择的历史编号。

~~~ts
type RecipeExecutor = (context: ProbeContext, record: RecipeRecord) => Promise<void>
const nativeHandlers = new Map<string, RecipeExecutor>()

function register(ids: string[], handler: RecipeExecutor, branch = 1): void {
  for (const id of ids) nativeHandlers.set(id + '/' + branch, handler)
}

// 位于现有 numbered test 的 try 内，代替原 bug_id + branch===0 分支。
const native = nativeHandlers.get(record.value.recipe_id)
if (native) await native(context, record)
else await harness.runRecipe(context, record)
~~~

- [ ] 缺失 API 原验收在本文件定义本地 recipeExecutors（键同 recipe_id），传给 ProbeContext 现有 options.recipeExecutors。已有 API handler 先执行，再记 browser 断言；record.started 后 runRecipe 会直接返回，不能反序调用。新增 handler 必须完成第3.1节原触发器、独立 positive/negative/owner/downstream required assertions；没有 UI 的原 API 分支按真实 API 证据处置并记录 UI 不适用，不能伪造 browser PASS。
- [ ] 本轮冻结原验收为52 IDs /57 recipes：每ID /1，BUG-0215另有/2–6。旧registry实际为52/60，多出的 BUG-0200/2、0201/2、0202/2 是R32追加外部RR/反向月份场景，当前原Mini Plan未提供Time MySQL驱动；单列关联NOT RUN与风险，不继承旧授权、不静默跳过后声称旧aggregate PASS。若决定把这三分支也作为本轮成功标准，先按Plan Adjustment明确独立Time MySQL test文件/屏障/命令并等待确认。BUG-0184原验收内的福利RR由Step8必须执行。
- [ ] 57个原recipe的expected assertion names / fixture IDs / evidence layers写入fixture-manifest；第5.4节current disposition按已批准原验收集合校验。不能靠一个被require的browser check、文件存在、旧PASS或删pending完成验收；每个已清除criterion都链接本次实际断言。
- [ ] 先建立fixture-manifest：run ID、HEAD、实际已改源文件/生成物/build hashes、runtime image ID、业务timezone/date、合成tag、actor/subject、scope、对象/审批/账本IDs、每原recipe所需assertion names和清理策略。正向/负向使用独立actor/subject与独立key，保持真实IAM/CSRF/任务/资格守卫。将已验证businessDate/companyTimezone/sourceProvenance传给ProbeContext，避免无dashboard权限的actor被today()默认探测阻断。
- [ ] 六个已 BLOCKED 页面按实际 page_code 补 owning fixture 并验证有效/范围外两面：hr-movements-by-id、hr-contracts-by-id、payroll-run-detail、performance-cycle-detail、recruitment-candidates-by-id、workflow-case-detail。复用 router registry 路径和服务器返回 IDs，不猜固定 ID；只复核受影响角色与授权组合，不扩展为 7,356 单元全量矩阵。
- [ ] BUG-0193经owning API创建短期expiresAt的已发布合成公告/冻结受众。自然过期前合法催阅/重放一次；分段观察真实now≥expiresAt后催阅拒绝，DB expires_at与当前UTC一致、reminder/有效notification/outbox/success audit增量0；原收件人链接无效安全、未读/total不收占位。不能回写原公告日期或仅构造过期JSON。
- [ ] BUG-0188在同源码隔离MySQL/Redis应用创建真实DAILY subscription/recipient/filters。仅一次性原 reporting:subscriptions:run-due CLI进程绑定现有FrozenClock为API返回nextRunAt−1s / nextRunAt，HTTP/worker保持SystemClock；核0/1唯一occurrence、真实Redis job、report_run metadata、recipient notification/执行记录。MCP由收件人读执行再新建同scope报告，准确区分scheduled run metadata与当前重建rows；pause/delete/grant-loss/重复调度均零执行。记录DETERMINISTIC_CLOCK_REAL_MYSQL_REDIS_HTTP，不冒充自然到期实测。
- [ ] BUG-0185直接terms的三工资字段422零写，合法非薪酬版本201；真实Payroll compensation或独立Lifecycle调薪创建整数执行薪酬，按业务日锁输入/calculate，合同约定和旧terms/snapshot hash保持。Benefit Payroll下游同时准备有效scheme/rule/compensation/tax版本、closed Time facts，经owning API落事实，不能使用fake Integration名称推断真实闭环。
- [ ] BUG-0215六分支使用第5.4节输入/分页规格；/5–6用实际公司timezone的canonical starts_at/ends_at，至少一日和跨日两类场次，完整IDs/total/as_of/source_hash。/3真实管理actor≠subject的正负证据在Step9修补后执行。
- [ ] BUG-0186 优先用真实 WORKFLOW_APPROVER/IDENTITY link、待任务、冻结 case 日期和休假事实验证资格，覆盖不存在/失效/休假/委托/有效管理账号；disabled-session 401 本身不算资格证据。
- [ ] 按以下52项表逐编号执行原触发器、API/DB/自动浏览器及必要下游；另通过Playwright MCP逐项执行受影响页面的真实人为正负操作，保存mcp-acceptance.json的actor/路径/fixture/操作/实际结果/快照引用。API/自动spec/MCP分别记录，不将脚本结果当MCP。对已有实现只复核；新增产品失败、额外源码/脚本按Plan Adjustment等待确认。
- [ ] BUG-0230复核原四面：hr-positions /hr/positions、hr-movements /hr/movements、hr-contracts /hr/contracts、hr-contracts-by-id /hr/contracts/{contractId}?employment_id={employmentId}。第四面从People owning API的合成合同取得contractId，读取/v1/employments/{employmentId}/contracts/{contractId}并见contract-detail；员工详情可保留关联回归，不能替代合同详情。当前部署先只读核entry/UI grant/capability与原权限缺口不复现；缺合同数据则功能正向仍BLOCKED，在本轮候选源码的隔离合成fixture补功能验证，注明该未修改链与部署基线一致及候选来源；不能倒推原部署的详情完整PASS，也不把missingReadKeys=[]当详情完整验收。
- [ ] BUG-0230真实UI read撤销验证根fallback无内容泄露，并分别核capability/scope/field拒绝。旧handler的“仅撤UI read就零backend read请求”不是ADR-0047/0048的已确认授权要求；原pending保留为关联NOT RUN/独立处置，不能默删或暗改产品权限来结案。需要新增零请求UX要求时另按Plan Adjustment。
- [ ] BUG-0231不需创建员工：真实有权会话打开新建drawer，在原1920/1440/640视口操作与测量薪酬状态、基本工资及错误几何，记录零提交/人员增量0；375的原整drawer限制独立记录，不能混入原验收。
- [ ] BUG-0225 保留 CLOSED；与 Step6 类型修订关联的既有多字段 server422 可作为回归，不能扩展为该编号的新产品修复。0095/0102 保留当前部署不成立/不复现说明。
- [ ] 定向 backend/frontend/合同/产品检查和最小真实闭环均完成后，运行 root pnpm gate:all；22/22 EXIT=0 才解除 BUG-0233 门禁阻断。
- [ ] 更新当前报告：公告 13 项受阻在发布前 decision；IAM 因本测试 seed/陈旧断言；独立通过门禁为18而非16；完整 gate 曾停在 PHPUnit。新结果与原统计分开记录。旧 defect-disposition.json 只追加本轮原57 recipes/52 IDs和独立回归的结果/引用；保留其历史字段、旧 registry 全recipe真实aggregate及三项Time关联NOT RUN，不将原范围PASS覆盖成旧60或全230集合PASS，不删历史失败。
- [ ] 成功处置必须链接当前原始断言、持久事实及下游证据；失败 FAIL、未执行 NOT RUN、夹具/环境 BLOCKED。执行官方撤销/冲正/取消/撤会话清理，仅保留合成 append-only 历史；不 raw delete 审计/工资/员工历史。

#### Reason

使“修复代码→真实状态→用户看到的行为→下游不可变事实”的链闭合，区分当前缺陷、历史不复现、验收阻塞和关联消费者问题。

#### Risk

当前部署仍是旧产品 SHA，新增行为的证据必须来自本轮修改源码的隔离合成应用；当前部署只读复核不能替代新版闭环。没有部署、凭据或夹具时不能自行标 READY 或 PASS。局部门禁、API-only 和 Playwright 收集不等于真实执行；不得覆盖旧 R34 raw evidence。

#### Verification

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR\backend'
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Talent/TrainingLifecycleTest.php tests/Feature/Talent/TrainingExamAttemptSourceTest.php tests/Feature/Talent/TrainingEnrollmentLifecycleTest.php
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
Set-Location -LiteralPath 'D:\code\ai\factoryHR'
pnpm --dir frontend exec vitest run tests/unit/NotificationAuditWorkspace.spec.ts tests/unit/ContractWorkspace.spec.ts tests/unit/RecruitmentWorkspace.spec.ts tests/unit/employeeOnboardingManager.spec.ts tests/unit/employeeChangeWorkflow.spec.ts
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
~~~

预期：EXIT=0；培训两终态空场次与历史 replay 通过。其余定向/真实执行命令见第 5 节。最后 52 项逐项处置和关联页面状态明确；尚未达到证据标准的项目继续未关闭。

### 3.1 冻结 52 项覆盖表

当前执行状态全部 **NOT RUN**。下面是已调查的实现/复用范围和验收，不是 PASS 结论。表中模块路径相对于 backend/app/Modules/，frontend 路径另列；测试名使用仓库现有文件。

| ID / Priority | Current implementation / smallest action | Required original and downstream verification |
| --- | --- | --- |
| BUG-0013 / P2 | People EmployeeController、LifecycleValidator/OnboardingEffectHandler、EmployeeCreateDrawer 已显式主管 picker/冻结引用；只复核。 | 可选主管→case/effect→实际manager任职→该员工请假落真实主管任务；null主管建档仍合法，随后需要主管的请假明确失败；非法引用零写、IAM账户增量0，不擅自改为主管必填。 |
| BUG-0029 / P2 | People EmploymentController 旧入口410；Lifecycle transfers owning effect；只复核。 | 授权旧入口410 LEGACY_WRITE_RETIRED且零写，replacement官方调动成功；未来生效/旧任职及工资历史保持。 |
| BUG-0165 / P2 | LifecycleService 创建OFFBOARD即物化清单；ChecklistPolicy/OffboardEffectHandler查必需code和终态；只复核。 | 真实创建不传/伪造清单仍产生必需tasks；未解决task阻断effect，完成/有理由豁免后retry仅一次终止/撤权。“缺必需持久行”反事实用现owner Feature夹具验证，不为浏览器验收raw delete。 |
| BUG-0166 / P2 | Time OvertimeController 依据服务器 payroll_run_id 做 settle PAYROLL_RUN scope；只复核。 | PAYROLL_SPECIALIST所属run成功，unassigned/其他run404；同方式重放一致、不同方式冲突，PAY/TIMEOFF唯一结算和工资/补休输入正确，冻结守卫保持。 |
| BUG-0167 / P2 | Reporting DashboardService、Payroll/Recruitment directories 已有 typed scope适配；只复核。 | 实际LINE_MANAGER dashboard/report 200，范围内精确值与owner一致，范围外不可见，零500/读写入。 |
| BUG-0168 / P1 | deploy/compose/docker-compose.yml 强制 APP_KEY，People加密字段既有；只复核配置与真实创建。 | 不输出实际key；合成手机号/证件号创建成功，DB非明文，敏感字段读/export ceiling和账户独立性保持。缺key则BLOCKED并调整，不重生成既有key。 |
| BUG-0169 / P2 | PayrollRunController/service/membership 的管理创建路径已存在；只复核。 | 合法specialist创建REGULAR批次、服务器主体/run scope正确；无能力拒绝、无账户/重复批次；随后锁输入/试算可达。 |
| BUG-0170 / P2 | Talent RecruitmentController::candidates 在total/page前校验filters/forPage；只复核。 | 至少3条合成候选，page1/2 exact IDs/total/size、搜索交集与非法参数422；不改变候选conversion。 |
| BUG-0171 / P2 | Time LeaveEquation/BalanceService/RequestService 已净pending/consumed；余额只复核；关联calendar由Step9修补。 | 批准未来leave→今日销假后今日/请假日used/pending=0、available恢复，DAY/HOUR一致；ledger append、日历/有效考勤/工资缺勤均无旧消耗。 |
| BUG-0172 / P2 | Time activeSubjectEmployment/TimeRequestScope 已统一preview/submit；只复核。 | archived/terminated在两入口一致拒绝，scope先判404、零reserve/case/task；有效employee正向成功。 |
| BUG-0174 / P2 | Payroll ApprovalService/状态机已有复核阶段限制；只复核。 | APPROVED不能退REVIEWED，不新建第二有效审批链；合法CALCULATED复核/REVIEWED批准成功，published snapshots不变。 |
| BUG-0175 / P2 | PayrollActionBar/detail的状态规则与service重开守卫；只复核。 | INPUT_LOCKED不可用重开动作与服务拒绝一致；真正可重开状态正向、旧inputs/history保持。 |
| BUG-0176 / P3 | 已关账REGULAR的allowed_actions/详情控件已有终态约束；只复核。 | CLOSED无作废入口，强制调用409零写；允许状态正向及published/paid历史不变。 |
| BUG-0177 / P2 | People ContractLifecycleService/View与ContractWorkspace按有效业务状态投影actions；只复核。 | 过期合同无变更/终止入口，强制命令409；有效合同正常，历史检索/导出仍可读。 |
| BUG-0178 / P3 | EmploymentContractView/合同详情已识别PENDING_EFFECTIVE和激活动作；只复核。 | 列表/详情状态一致、合法激活可达，未到日不得续签/终止；主体scope/field ceiling保持。 |
| BUG-0179 / P3 | ContractLifecycleService::activate与version ledger已幂等；只复核。 | 生效前同/新key重复激活不得增加第二ACTIVATION，effective dates/audit稳定；到日激活正向。 |
| BUG-0180 / P2 | ContractLifecycleService模板发布有版本顺序守卫；只复核。 | 低DRAFT不能覆盖高PUBLISHED，模板/状态审计零变；高版本正常发布。 |
| BUG-0181 / P3 | 模板换版已有旧PUBLISHED归档审计；只复核。 | 发布新版本，旧归档/新发布各有对应状态审计和actor；失败全回滚、重放不追加。 |
| BUG-0182 / P2 | 全量合同导出既有100分页/计数/audit；Step5只迁移职责。 | 20/100/100+全部CSV与审计rows一致，固定as_of、scope/field/失败回滚/传输零query/audit。 |
| BUG-0183 / P3 | People EmployeeProfileService::retire用retirement_effective_on和日期校验；只复核。 | 缺日期422零写，未来退役前仍有效、到日退出，原行不删、reason/actor/audit保持。 |
| BUG-0184 / P1 | BenefitService+BenefitImportHandler；Step8修RR旧视图及锁序。 | 两/三版本同plan月唯一RECORD；真实并发409无死锁，不同plan合法；Payroll个人/单位只计一次、reverse净0、不回退旧版、冻结snapshot不变。 |
| BUG-0185 / P3 | EmploymentController::appendTerms / TermsService 明确禁止直接工资字段；Payroll compensation / Lifecycle salary-change 是合法执行源；只复核。 | 三个工资字段422、零terms/审计/outbox；合法非薪资terms201、旧兼容工资继承且历史不覆写；独立审批调薪/compensation 的整数薪资按业务日进入锁输入/计算，旧contract/terms/snapshot hash不变。 |
| BUG-0186 / P1 | Workflow绑定EmploymentAssigneeEligibility，People approver directory/core decision重验；只复核，优先真实任务。 | 有效登录/范围/任务先证实可达资格守卫；不存在/失效/休假拒绝零decision/effect；ordinary无task拒绝与合法admin override分开；有效独立管理actor（含无employment账户）成功，delegate/reassign/冻结业务日期正确。 |
| BUG-0187 / P2 | BenefitService::assertPeriodWithinValidity已有月相交校验；只复核。 | plan/enrollment完全无交集月409零ledger/工资草稿，首/末有效部分月合法整数整月，停止/冲正/冻结规则保持。 |
| BUG-0188 / P2 | Reporting subscription schedule、RunReportSubscriptionJob/Runner/通知adapter已存在；只复核。 | due→唯一occurrence/job→实际报告/通知→last_run_at/audit；停用/撤权/重复调度不执行/不重复，不只断言订阅落库。 |
| BUG-0189 / P2 | Talent TrainingExamAttemptService已有课程/场次报名约束；只复核。 | 无场次课程B提交拒绝且零attempt/completion；实际有效课程报名/考试正向驱动正确结业。 |
| BUG-0190 / P2 | TrainingEnrollmentLifecycle/签到active守卫已有；只复核。 | CANCELLED报名签到409零checkin/在场/结业变化；有效报名正向。 |
| BUG-0191 / P2 | Training终态报名守卫已存在；Step10补真正空COMPLETED/CANCELLED fixture和历史replay。 | 终态空场次新报名409零写；历史报名新key replay200同ID，完成字段/audit保持。 |
| BUG-0192 / P2 | People AssignmentHostValidator校验岗位存在/组织/ACTIVE/开始日；只复核。 | 无效/跨组织/过期岗位422零assignment/outbox，合法成功；不擅改为岗位覆盖完整任职窗口。 |
| BUG-0193 / P2 | Engagement NoticeGovernanceService::remind过期拒绝，notification有效性；Step10补夹具。 | 合成expired notice催阅拒绝、零新有效notification，未读列表/total不收占位；未过期受众正向。 |
| BUG-0194 / P2 | AssignmentHostValidator验证组织ACTIVE和完整半开任职窗口；只复核。 | 直接任职无效/未来/覆盖不足org拒绝，有效成功；历史scope/占编/主管正确。 |
| BUG-0195 / P2 | Lifecycle Secondment→People writer复用同宿主validator；只复核。 | 借调无效org/跨org岗位/区间冲突拒绝，合法成功；PRIMARY/SECONDMENT与业务日人数正确。编号不沿用历史对调标题。 |
| BUG-0196 / P2 | BenefitService::normalizeRate Decimal已限[0,1]；只复核。 | 1.250000拒绝、1.000000合法、scale≥1e6；零非法plan/参保/工资事实，无float。 |
| BUG-0197 / P2 | Lifecycle ChecklistService锁行终态409；只复核。 | DONE/WAIVED新key反复改判均拒绝，completed_at/actor/reason/audit不变；同key重放稳定，PENDING真实转换一次。 |
| BUG-0198 / P2 | Time OvertimeRequestService申请前有效政策检查，confirm重验；只复核。 | 无/未来/retired政策零request/case/task；PUBLISHED政策首/末有效日合法；申请后policy变动confirm拒绝不落确认/结算，未确认前不提前生成immutable工资事实。 |
| BUG-0199 / P2 | BenefitService旧previous免检；Step7修补。 | old plan end/after续版422、前驱/ledger/audit零写；旧窗口部分相交/开放末日合法，新plan续版201；工资不收完全失效月。 |
| BUG-0200 / P2 | TravelService proposal/apply复用TimePeriodConflictGuard；只复核。 | 已批OT、有效leave、worked attendance、其他active travel分别与create/change/apply冲突拒绝；提案后晚到冲突effectFAILED原trip/link保持，解除后retry一次；排除自身trip，有效考勤/工资无重复。旧R32外部RR附加recipe单列NOT RUN。 |
| BUG-0201 / P2 | Travel pending queue由真实Workflow tasks，core资格重验；只复核。 | 未来主管今日team=0、真实task queue=1且专用批准成功；OT专用与core审批资格也独立核对；无task/失效资格拒绝，有效delegate及统一inbox/专用queue一致；旧R32外部RR附加recipe单列NOT RUN。 |
| BUG-0202 / P2 | TravelController保留reason/comment，DecisionService精确task/双override capability；只复核。 | 通配无task短理由422、长理由真实override；直接任务正确识别；reason入两facade/幂等payload/audit，不绕自批/独立审批。旧R32相反月份双批次recipe单列NOT RUN。 |
| BUG-0203 / P2 | Workflow withdraw取消tasks并物化outcome effect，Travel清理；只复核。 | root WITHDRAWN→trip CANCELLED、child/统一/专用待办清空、ACTIVE links退休；retry幂等，APPLIED表示撤回清理成功。 |
| BUG-0204 / P2 | Travel cancel预锁依赖case/月并取消pendingchange/links；只复核。 | 已批root+待批change取消后不得approve/错误APPLIED；旧兼容childeffect应FAILED，依赖漂移全回滚；考勤/费用正确。 |
| BUG-0205 / P2 | Time双向travel/OT guard和month mutex；只复核。 | travel→OT apply/effect/confirm、OT→travel create/change；晚到冲突可留decision但effectFAILED，零confirmed record/重复工资分钟。 |
| BUG-0206 / P2 | Leave preview/submit/effect查active travel，Travel反查leave；只复核。 | 原PAID事假及其他相关leave的SUBMITTED/APPROVED/CONSUMED分别核双向Travel冲突；preview/submit拒绝零CONSUME；晚到effectFAILED，release/reverse可执行，工资缺勤事实一致。 |
| BUG-0207 / P2 | LeaveRequestService显式false→409 LEAVE_REVOCATION_REQUIRED；只复核。 | approved/consumed false零变；pending flag组合、same/new key终态重放；省略/true真实reverse，释放分钟等于账本净差；failed reverse保留原批准，rollback/冻结/retry保持。 |
| BUG-0208 / P3 | LeaveRequestService唯一业务revoke audit；只复核。 | 一次time.leave.request.revoked和独立workflow.effect.reversed，正确actor/subject；pending组合及同/新key终态重放不新增；失败reverse不写虚假成功，历史审计不删除。 |
| BUG-0209 / P1 | /v1/audit/events/export有iam.audit.export COMPANY、mfa和IdempotentCommand middleware；只复核。 | AUDITOR read无export拒绝零敏感/导出审计；无key422、合法key成功、同key重放无新增、变payload409；真实scope/fields正确。 |
| BUG-0210 / P2 | IAM EloquentSecurityAuditReader按公司日期转UTC边界；只复核。 | 公司首刻/末刻/下一日、不同timezone/optional bounds、list/export精确ID一致，UTC存储不改。 |
| BUG-0211 / P3 | Engagement NotificationService有效性参与未读筛选；只复核。 | 无效占位不计items/total/未读，合法未读可读取一次，expired/revoked受众失效一致。 |
| BUG-0212 / P3 | People EmployeeDocumentController/DocumentService下载做真实employee scope；只复核。 | 功能permission有而subject范围外404零bytes/敏感audit，范围内合法下载；元数据/旧下载/篡改reference一致拒绝。 |
| BUG-0213 / P3 | 员工详情岗位空值/field policy遮蔽有分别呈现路径；只复核。 | P2权限可见真实未分配展示“未分配”，缺字段权限展示遮蔽语义；真实岗位正常，DOM/API无泄漏。 |
| BUG-0214 / P3 | EmployeeProfileService/Applier重验目标，ChangeRequestProjection/sync分列approval/effect；只复核。 | 已退役draft/submit拒绝零workflow；提交后退役→APPROVED/FAILED，读投影/sync收敛、retry/escalation/actor/date正确；scheduler/migration真实存在。 |
| BUG-0215 / P3 | 六现有as_of读取已过滤日期；Step9补无scope管理subject，其他只复核。 | registry/1 secondment、/2 leave scope=all、/3 leave no-scope explicit subject、/4 benefit plans、/5 training sessions、/6 training enrollments；start前/首日/末日/后日 exact IDs/total/filters。任职/福利半开，leave/training含末日；/2与/4分页，/3、/5、/6未分页，不发明page2；/1原接口无对应native UI，不伪造页面过滤。 |

### 3.2 二阶 / 三阶影响与复用边界

- 福利逻辑身份与版本身份分开：月度唯一事实稳定后，工资个人扣款、单位成本和reverse净值才一致；再往后影响不可变快照与审计对账。复用会计 append-only ledger 和数据库 current-read/mutex 原则，不增加新账本或历史修复算法。
- 审批资格、真实task、命令/effect、用户投影分别核对：决定成功不保证effect成功，effect APPLIED也可能表示撤回清理。正确终态使统一inbox、专用queue和日历一致，再影响考勤和工资事实。复用现有 Workflow ports/owner effects，保留明确状态维度。
- 导出类似文件准备/提交边界：数据准备、总数校验和audit在事务内，传输只读已准备bytes，避免客户端中断触发新的查询/审计。沿用现有csvResponse，不建立通用导出平台。
- 日历是派生视图：computed减少第二份长期缓存，让员工切换/重载自然传播；日历显示正确仍须独立核对余额、有效事实和工资快照。
- IAM/UI策略测试使用固定批准白名单；界面可见、操作授权、对象范围和字段上限独立。规范化证据/编号处置可降低以后把旧PASS、数值计数或空库404当作产品结论的维护成本，不新增第二套权限或页面目录。

## 4. Changed Files Tracking

根据最终实际差异统一登记；20 Modify＋2 Add源码/测试/契约/生成物，3项计划/报告/旧登记和113当前证据，合计138文件。原工作区其他64文件不归为本轮修改。4个日志遵循仓库ignore留在本地证据，不force-add或提交。Action仅Add/Modify/Delete。

| File | Action | Change |
| ---- | ------ | ------ |
| backend/tests/Support/EngagementAuthorizer.php | Modify | Step1：fixture feature/CASE对象授权分离 |
| backend/tests/Feature/IAM/MePermissionsPageGrantTest.php | Modify | Step2：attendance批准UI预设期望 |
| backend/tests/Feature/IAM/Step42AuthorizationBoundaryTest.php | Modify | Step2：固定HR UI白名单及授权边界 |
| backend/tests/Feature/Time/TimeApprovalEffectTest.php | Modify | Step3：Travel decideMany和预锁断言 |
| backend/tests/Feature/Time/TravelPolicyExpenseTest.php | Modify | Step3：合法case和pending task前置 |
| backend/tests/Support/Time/FakeWorkflowCasePort.php | Modify | Step3：pending驱动queue/context及非本人拒绝 |
| backend/tests/Contract/V27RegisteredResourceContractTest.php | Modify | Step4：212/47/259计数与两通知动作身份 |
| backend/app/Modules/People/Http/Controllers/ContractLifecycleController.php | Modify | Step5：移出DB事务和全量准备，保留HTTP/CSV投影 |
| backend/app/Modules/People/Services/ContractLifecycleService.php | Modify | Step5：People owner导出分页、计数、审计与回滚 |
| backend/tests/Feature/People/ContractLedgerFilterTest.php | Modify | Step6：iterable PHPDoc/DataProvider顺序 |
| frontend/tests/e2e/real/full-audit-defect-closure.spec.ts | Modify | Step6/10：data/fields缩窄、57原recipe及3回归真实执行和来源 |
| backend/app/Modules/Payroll/Services/BenefitService.php | Modify | Step7/8：续版plan窗口、统一锁序和current read防重 |
| backend/tests/Feature/Platform/BenefitTest.php | Modify | Step7：续版无交集零写与合法交集回归 |
| backend/app/Modules/Payroll/Imports/BenefitImportHandler.php | Modify | Step8：import同owner锁序及锁后身份重核 |
| backend/tests/Integration/Payroll/BenefitPeriodConcurrencyTest.php | Add | Step8：真MySQL RR stale view/三入口/不同plan六case |
| frontend/src/modules/time/leave/components/LeaveCalendarPanel.vue | Modify | Step9：computed随requests和employee变化重算 |
| frontend/tests/unit/LeaveCalendarPanel.spec.ts | Add | Step9：日历批准/撤销/换员工响应性回归 |
| backend/app/Modules/Time/Http/Controllers/LeaveController.php | Modify | Step9：无scope管理GET显式subject，复用resolver |
| backend/tests/Feature/Time/LeaveRequestAsOfTest.php | Modify | Step9：管理subject、日期和单对象scope负例 |
| docs/openapi/openapi.yaml | Modify | Step9：既有GET显式subject与未分页约束同步 |
| frontend/src/generated/api.ts | Modify | Step9：现有OpenAPI生成类型同步 |
| backend/tests/Feature/Talent/TrainingLifecycleTest.php | Modify | Step10：真正空COMPLETED/CANCELLED场次拒绝及replay |
| docs/plans/2026-12-29-r34-gate-and-historical-defect-closure-implementation-plan.md | Add | 获批计划、138文件追踪、10步执行日志与最终限制 |
| docs/testing/后台管理系统全量测试与缺陷审计报告.md | Modify | 顶部追加候选实施证据，完整保留旧R34及历史 |
| docs/testing/evidence/audit-remediation-20261229/defect-disposition.json | Modify | 仅追加current层、55ID及独立0233，保全230原登记 |
| docs/testing/evidence/r34-implementation-20261229/api-db-evidence.json | Add | 所选recipe真实API/DB与来源 |
| docs/testing/evidence/r34-implementation-20261229/browser-evidence.json | Add | 自动native原失败/阻塞/未执行 |
| docs/testing/evidence/r34-implementation-20261229/cleanup.json | Add | 官方业务/身份/会话/owned infra零残留及prior history |
| docs/testing/evidence/r34-implementation-20261229/defect-disposition-current.json | Add | 52/57及3回归分层处置、0233与剩余发现 |
| docs/testing/evidence/r34-implementation-20261229/fixture-manifest.json | Add | 隔离runtime合成对象及来源；签名值脱敏并记录原证据SHA256 |
| docs/testing/evidence/r34-implementation-20261229/focused-tests.log | Add | 实际focused验证、各次尝试及来源日志；签名值脱敏并记录原证据SHA256 |
| docs/testing/evidence/r34-implementation-20261229/gate-all.exit.txt | Add | 最终门禁exit0 |
| docs/testing/evidence/r34-implementation-20261229/gate-all.log | Add | 最终22/22门禁原始日志，保留7 skipped |
| docs/testing/evidence/r34-implementation-20261229/mcp-acceptance.json | Add | 37人为事件/16组DOM/逐recipe缺失标准 |
| docs/testing/evidence/r34-implementation-20261229/mcp/audit-92-business-day-query.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/audit-92-no-export-control.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/candidate-1-positive.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/change-2-failed-escalated.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/change-3-applied.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/change-3-current-education.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/checklist-11-terminal.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/contract-3-expired.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/contract-5-activation-dialog.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/contract-5-pending.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/contract-7-after-repeat-activation.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/document-1-revoked-74-scope-negative.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/document-2-current-75-visible.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/employee-17-privacy.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/employee-32-contacts.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/employee-32-credentials.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/employee-32-education.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/employee-32-experience.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/employee-9-leave-balance.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/employee-9-manager-timeline.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/field-103-contract-131-masked.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1440-pending-false-after.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1440-pending-false-after.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1440-pending-false-before.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1440-pending-false-before.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1440-pending-true-after.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1440-pending-true-after.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1440-pending-true-before.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1440-pending-true-before.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1920-pending-false-after.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1920-pending-false-after.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1920-pending-false-before.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1920-pending-false-before.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1920-pending-true-after.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1920-pending-true-after.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1920-pending-true-before.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-1920-pending-true-before.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-375-pending-false-after.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-375-pending-false-after.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-375-pending-false-before.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-375-pending-false-before.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-375-pending-true-after.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-375-pending-true-after.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-375-pending-true-before.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-375-pending-true-before.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-640-pending-false-after.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-640-pending-false-after.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-640-pending-false-before.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-640-pending-false-before.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-640-pending-true-after.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-640-pending-true-after.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-640-pending-true-before.dom.json | Add | 实际MCP矩形、字段归属与错误流 |
| docs/testing/evidence/r34-implementation-20261229/mcp/form-640-pending-true-before.png | Add | 实际MCP视口/状态/阶段截图 |
| docs/testing/evidence/r34-implementation-20261229/mcp/inbox-95-all-after-failed-bulk.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/inbox-95-all-before.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/inbox-95-bulk-read-idempotency-error.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/inbox-95-unread-2-no-invalid.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/login-readiness.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/movement-4-positive.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/nocap-108-candidate-1-page-denied.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/nocap-108-contract-131.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/nocap-108-contracts.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/nocap-108-movement-4-page-denied.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/nocap-108-movements.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/nocap-108-payroll-1-page-denied.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/nocap-108-performance-1-page-denied.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/nocap-108-positions.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/nocap-108-workflow-6-page-denied.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/notice-1-expired-link-hidden.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/notice-1-natural-expiry-placeholders.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/noui-104-positions-root-fallback.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/noui-105-movements-root-fallback.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/noui-106-contracts-root-fallback.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/noui-107-contract-131-root-fallback.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/offboard-6-before-optional.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/offboard-6-optional-waived.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/payroll-1-draft-positive.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/payroll-1-nonmember-negative.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/payroll-25-no-create-entry.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/performance-1-positive.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/scope-102-contract-131-positive.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/scope-102-contract-132-negative.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/specialist-101-contract-131.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/specialist-101-contracts.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/specialist-101-movements.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/specialist-101-positions.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/template-1-rejected.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/templates-0180-0181-before.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/templates-after-rejected-publish.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/training-1-completed-score-80.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/training-1-null-session-exam-not-listed.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/training-3-canceled-checkin.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/training-3-canceled-enrollment.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/training-5-empty-completed.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/training-7-empty-canceled.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/training-9-active-checkin-no-entry.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/training-9-active-enrollment.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/workflow-6-after-retry.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mcp/workflow-6-before-retry.snapshot.txt | Add | 实际MCP角色/对象/页面操作快照 |
| docs/testing/evidence/r34-implementation-20261229/mysql-benefit-concurrency-green.junit.xml | Add | MySQL RR原始RED/GREEN及清理 |
| docs/testing/evidence/r34-implementation-20261229/mysql-benefit-concurrency-green.log | Add | MySQL RR原始RED/GREEN及清理 |
| docs/testing/evidence/r34-implementation-20261229/mysql-benefit-concurrency-red.junit.xml | Add | MySQL RR原始RED/GREEN及清理 |
| docs/testing/evidence/r34-implementation-20261229/mysql-benefit-concurrency-red.log | Add | MySQL RR原始RED/GREEN及清理 |
| docs/testing/evidence/r34-implementation-20261229/role-page-matrix.json | Add | exact code及独立授权维度矩阵 |

## 5. Verification Checklist

以下为获批时原验证清单；实际状态见末尾 Final Verification Record。缺完整证据的原项目保留未勾选，不能由局部GREEN或gate PASS推断完成；FAIL不能通过删测试、放宽权限、改历史或跳过转为PASS。

### 5.1 主流程、关联流程、边界

- [ ] R34 13项公告通过真实decision/publish/受众/通知断言，撤权和对象/任务拒绝保持。
- [ ] IAM两HR角色、attendance specialist的固定UI预设和page/UI/capability/scope/field独立矩阵。
- [ ] Travel batch与OT single决定、显式fake任务、真实资格、冻结日期、双case、失败回滚；统一与专用待办一致。
- [ ] 212/47/0/259与两动作完整身份、实际路由/能力/消费者同步，历史日期快照不变。
- [ ] 合同全量导出、固定日期、scope/敏感字段、原请求422、total drift/后页/audit失败回滚、传输零query/audit。
- [ ] 福利初次/续版合法部分相交及开放窗口；完全无交集422，前驱/ledger/audit零写，rates/整数金额不变。
- [ ] 真MySQL RR 两版本/第三版/owner三入口/不同plan并发；RECORD唯一、409无500/死锁；专用运行无skip/incomplete。
- [ ] 工资输入个人/单位一次；先冻结后冲正保留原snapshot/计算、live ledger净0；独立run/period先冲正再冻结inputs空、不回退旧版。真实Platform import预览零业务写、撤domain grant后commit拒绝及合法commit正向。
- [ ] 日历空→APPROVED→REVOKED→换员工响应，pending/status/types/跨日正确；余额/考勤/工资独立闭环。
- [ ] 培训COMPLETED/CANCELLED真正空场次拒绝新报名，历史replay稳定；课程/取消报名签到负例保持。
- [ ] 第3.1节52编号/57原recipes逐项API/持久/自动native/MCP/必要下游证据；0215/2 scopeall分页、/3显式管理主体未分页及六日期分支单独处置；旧三项Time RR关联NOT RUN不混入原验收PASS。
- [ ] 六个详情页有效fixture/范围外负例；过期公告及通知有效性夹具。
- [ ] 0230/0231原部署复核关闭、0225维持CLOSED、0095/0102保留不成立/不复现。
- [ ] 合成session/对象官方清理和append-only保留策略明确，无真实个人数据/凭据提交。

### 5.2 Test / Build / Lint / Typecheck / Contracts

以下为最后的受影响检查清单；Step中已完成且源码未再变化的定向测试不无意义重复。新失败/新修改才复跑相关项。

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR\backend'
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'NoticeAudienceTest|NotificationDeliveryAndRevocationTest|V27RoleAudienceTest|NoticeGovernanceTest|MePermissionsPageGrantTest|Step42AuthorizationBoundaryTest|RoleUiPermissionAuthorizationApiTest|RolePagesTest|TimeApprovalEffectTest|TravelPolicyExpenseTest|TravelApprovalRealTemplateMatrixTest|TravelProjectionQueueTest|V27RegisteredResourceContractTest|ContractWorkspaceTest|ContractLedgerFilterTest|ArchitectureBoundaryTest|ModuleOwnershipTest'
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
& ..\.tools\php\php.exe vendor/bin/pint --test
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
& ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
& ..\.tools\php\php.exe artisan capability:audit
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
& ..\.tools\php\php.exe artisan arch:test
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
Set-Location -LiteralPath 'D:\code\ai\factoryHR'
node deploy/scripts/openapi-lint.mjs
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
pnpm openapi:validate
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
pnpm actions:check
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
pnpm openapi:check
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
pnpm ui-permissions:check
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
pnpm typecheck
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
pnpm lint
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
pnpm test:unit
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
$r34PriorApiMode = [Environment]::GetEnvironmentVariable('VITE_API_MODE', 'Process')
try {
    $env:VITE_API_MODE = 'http'
    pnpm --dir frontend run build
    $r34BuildExit = $LASTEXITCODE
}
finally {
    [Environment]::SetEnvironmentVariable('VITE_API_MODE', $r34PriorApiMode, 'Process')
}
if ($r34BuildExit -ne 0) { throw "HTTP build failed: $r34BuildExit" }
node scripts/audit_page_model.mjs
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
node scripts/audit_ui_primitives.mjs
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
node scripts/audit_user_copy.mjs
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
node scripts/audit_page_components.mjs
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
node scripts/audit_route_coverage.mjs
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
node scripts/audit_frontend_modules.mjs
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
node scripts/audit_single_company.mjs
$r34CheckExit = $LASTEXITCODE
if ($r34CheckExit -ne 0) { throw "Verification command failed: $r34CheckExit" }
~~~

- [ ] backend focused Test — NOT RUN。
- [ ] 现有benefit/import/training相关Feature回归 — NOT RUN。
- [ ] MySQL RR Integration — NOT RUN（第5.3节）。
- [ ] Pint/Lint — NOT RUN；仅针对本计划已改PHP文件按现有格式修正，不运行全库format改无关文件。
- [ ] PHPStan/Typecheck — NOT RUN。
- [ ] frontend Vitest/HTTP Build — NOT RUN。
- [ ] Capability/Architecture/OpenAPI/actions/UI/product checks — NOT RUN。
- [ ] 真实API/DB/自动native闭环 — NOT RUN（第5.4节）；独立选中断言/层/来源检查必需。
- [ ] Playwright MCP人为产品正负/重复/边界验收 — NOT RUN（第5.4.4节）；不由脚本或API代替。
- [ ] root pnpm gate:all 22/22 — NOT RUN（第5.5节）。

### 5.3 MySQL8.4专用并发运行规格

审批后执行；仅复用现有 Compose/php-test image/guard，不改已有 runner 或挂载业务 volume。V27_* 是现有隔离配置的变量名；project/network/volume/image 为 audit-benefit 新 GUID。RED 只跑两个防重负例，GREEN 跑整个新文件；每次新建专用 DB，分别保留原始 exit、log、JUnit，禁止覆盖另一 phase 的证据。

新测试固定两个方法名：test_two_existing_versions_reject_same_plan_month_with_stale_read_view、test_new_third_version_is_visible_after_stale_read_view。先收集 A/B status 与逻辑 RECORD 数，再用断言消息 REPRO_BENEFIT_PERIOD_DUPLICATE a=201 b=201 records=2 标明旧源码实际重复；该消息只能来自真实收集结果。GREEN 至少包含这两例、三条 owner provider 和不同 plan 正例，共6项；专用 runner 拒绝 skipped/incomplete/risky/warning。

以下脚本直接放在获批后的独立 PowerShell 工具调用中，先 phase=red；代码最小修改后 phase=green 再执行。只改该枚举值，不修改 source/测试判据。

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR'
$ErrorActionPreference = 'Stop'
$benefitPhase = 'red'
if ($benefitPhase -notin @('red', 'green')) { throw 'Invalid benefit phase' }
$benefitEnvNames = @('COMPOSE_DISABLE_ENV_FILE','COMPOSE_ENV_FILES','V27_MYSQL84_RUN_ID','V27_MYSQL84_PROJECT','V27_MYSQL84_DATABASE',
    'V27_MYSQL84_USER','V27_MYSQL84_PASSWORD','V27_MYSQL84_ROOT_PASSWORD',
    'V27_MYSQL84_APP_KEY','V27_MYSQL84_NETWORK','V27_MYSQL84_VOLUME','V27_MYSQL84_IMAGE')
$benefitPriorEnv = @{}
foreach ($benefitName in $benefitEnvNames) {
    $benefitPriorEnv[$benefitName] = [Environment]::GetEnvironmentVariable($benefitName, 'Process')
}
$benefitNativePreference = Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue
$benefitHadNativePreference = $null -ne $benefitNativePreference
$benefitPriorNativePreference = if ($benefitHadNativePreference) { $benefitNativePreference.Value } else { $null }
function Invoke-BenefitDocker {
    param([Parameter(Mandatory)][string[]]$DockerArgs)
    & docker @DockerArgs
    if ($LASTEXITCODE -ne 0) { throw "Benefit Docker command failed: $LASTEXITCODE" }
}
function Assert-BenefitOwned {
    param([string]$Kind, [string]$Name)
    $benefitInfo = @(Invoke-BenefitDocker -DockerArgs @('inspect','--type',$Kind,$Name) | ConvertFrom-Json)[0]
    $benefitLabels = if ($Kind -in @('container','image')) { $benefitInfo.Config.Labels } else { $benefitInfo.Labels }
    if ($benefitLabels.'com.factoryhr.v27.run-id' -ne $env:V27_MYSQL84_RUN_ID -or
        $benefitLabels.'com.factoryhr.v27.project' -ne $env:V27_MYSQL84_PROJECT) {
        throw "Refusing cleanup of unowned $Kind"
    }
}
$benefitWorkspaceRoot = [IO.Path]::GetFullPath((Get-Location).Path)
$benefitEvidenceRoot = [IO.Path]::GetFullPath((Join-Path $benefitWorkspaceRoot 'docs/testing/evidence/r34-implementation-20261229'))
if (-not $benefitEvidenceRoot.StartsWith($benefitWorkspaceRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Evidence path is outside the workspace'
}
New-Item -ItemType Directory -Path $benefitEvidenceRoot -Force | Out-Null
$benefitLog = Join-Path $benefitEvidenceRoot ('mysql-benefit-concurrency-' + $benefitPhase + '.log')
$benefitXml = [IO.Path]::GetFullPath((Join-Path $benefitEvidenceRoot ('mysql-benefit-concurrency-' + $benefitPhase + '.junit.xml')))
if (-not $benefitXml.StartsWith($benefitEvidenceRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'JUnit path is outside the owned evidence directory'
}
if (Test-Path -LiteralPath $benefitXml -PathType Leaf) { Remove-Item -LiteralPath $benefitXml -Force }
$benefitRunId = [Guid]::NewGuid().ToString('N').Substring(0,24)
$benefitStarted = [DateTime]::UtcNow.ToString('o')
$benefitSource = @('backend/app/Modules/Payroll/Services/BenefitService.php',
    'backend/app/Modules/Payroll/Imports/BenefitImportHandler.php',
    'backend/tests/Integration/Payroll/BenefitPeriodConcurrencyTest.php') | ForEach-Object {
        [pscustomobject]@{ file=$_; sha256=(Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash }
    }
$benefitPrimaryExit = $null
$benefitPrimaryError = $null
$benefitPhaseAccepted = $false
$benefitCleanupErrors = [Collections.Generic.List[string]]::new()
$benefitResidual = @()
try {
    $PSNativeCommandUseErrorActionPreference = $false
    $env:COMPOSE_DISABLE_ENV_FILE = '1'
    [Environment]::SetEnvironmentVariable('COMPOSE_ENV_FILES',$null,'Process')
    $env:V27_MYSQL84_RUN_ID = $benefitRunId
    $env:V27_MYSQL84_PROJECT = "audit-benefit-$benefitRunId"
    $env:V27_MYSQL84_DATABASE = "v27_iam_mysql84_test_$benefitRunId"
    $env:V27_MYSQL84_USER = "b184_$benefitRunId"
    $env:V27_MYSQL84_PASSWORD = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
    $env:V27_MYSQL84_ROOT_PASSWORD = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
    $env:V27_MYSQL84_APP_KEY = 'base64:' + [Convert]::ToBase64String([byte[]]([Guid]::NewGuid().ToByteArray() + [Guid]::NewGuid().ToByteArray()))
    $env:V27_MYSQL84_NETWORK = "audit-benefit-$benefitRunId-net"
    $env:V27_MYSQL84_VOLUME = "audit-benefit-$benefitRunId-data"
    $env:V27_MYSQL84_IMAGE = "factoryhr/audit-benefit:$benefitRunId"
    $benefitCompose = @('compose','-f','deploy/compose/mysql84-test.compose.yml','-p',$env:V27_MYSQL84_PROJECT)
    $benefitQueries = @(
        @('ps','-aq','--filter',"label=com.docker.compose.project=$env:V27_MYSQL84_PROJECT"),
        @('network','ls','-q','--filter',"name=$env:V27_MYSQL84_NETWORK"),
        @('volume','ls','-q','--filter',"name=$env:V27_MYSQL84_VOLUME"),
        @('image','ls','-q',$env:V27_MYSQL84_IMAGE)
    )
    foreach ($benefitQuery in $benefitQueries) {
        if (@(Invoke-BenefitDocker -DockerArgs $benefitQuery).Count -ne 0) { throw 'Refusing existing benefit resources' }
    }
    $benefitHead = & git rev-parse HEAD
    $benefitHeadExit = $LASTEXITCODE
    if ($benefitHeadExit -ne 0) { throw 'Benefit source HEAD unavailable' }
    $benefitObserverSql = @"
GRANT SELECT ON performance_schema.data_lock_waits TO '$env:V27_MYSQL84_USER'@'%';
GRANT SELECT ON performance_schema.data_locks TO '$env:V27_MYSQL84_USER'@'%';
GRANT SELECT ON performance_schema.threads TO '$env:V27_MYSQL84_USER'@'%';
"@
    $benefitRunner = @'
set -euo pipefail
test -w /evidence
php -r 'exit(extension_loaded("pcntl") ? 0 : 2);'
php -d memory_limit=1G tests/Support/MySql84/bootstrap.php
php -d memory_limit=1G artisan migrate --force
if [ "$HRMS_BENEFIT_PHASE" = red ]; then
  php -d memory_limit=1G vendor/bin/phpunit -c phpunit.mysql.xml tests/Integration/Payroll/BenefitPeriodConcurrencyTest.php --filter 'test_two_existing_versions_reject_same_plan_month_with_stale_read_view|test_new_third_version_is_visible_after_stale_read_view' --do-not-cache-result --fail-on-empty-test-suite --fail-on-skipped --fail-on-incomplete --fail-on-risky --fail-on-warning --log-events-text php://stdout --log-junit /evidence/mysql-benefit-concurrency-red.junit.xml
else
  php -d memory_limit=1G vendor/bin/phpunit -c phpunit.mysql.xml tests/Integration/Payroll/BenefitPeriodConcurrencyTest.php --do-not-cache-result --fail-on-empty-test-suite --fail-on-skipped --fail-on-incomplete --fail-on-risky --fail-on-warning --log-events-text php://stdout --log-junit /evidence/mysql-benefit-concurrency-green.junit.xml
fi
'@
    $benefitRunArgs = $benefitCompose + @('run','--rm','--no-deps','-T','--volume',
        ($benefitEvidenceRoot + ':/evidence'),'-e',("HRMS_BENEFIT_PHASE=$benefitPhase"),
        'integration-test','bash','-lc',$benefitRunner)
    [pscustomobject]@{ phase=$benefitPhase; run_id=$benefitRunId; head=$benefitHead;
        source=$benefitSource; started_at_utc=$benefitStarted; command_argv=@('docker') + $benefitRunArgs } |
        ConvertTo-Json -Depth 5 -Compress | Tee-Object -FilePath $benefitLog -Append
    $benefitPhaseOutput = [Collections.Generic.List[string]]::new()
    try {
        Invoke-BenefitDocker -DockerArgs ($benefitCompose + @('build','integration-test'))
        Invoke-BenefitDocker -DockerArgs ($benefitCompose + @('up','-d','--wait','mysql'))
        Invoke-BenefitDocker -DockerArgs ($benefitCompose + @('exec','-T','-e',"MYSQL_PWD=$env:V27_MYSQL84_ROOT_PASSWORD",'mysql','mysql','--protocol=TCP','-h','127.0.0.1','-uroot','--execute',$benefitObserverSql))
        try {
            & docker @benefitRunArgs 2>&1 |
                ForEach-Object { $benefitPhaseOutput.Add($_.ToString()); $_ } |
                Tee-Object -FilePath $benefitLog -Append
        } finally { $benefitPrimaryExit = $LASTEXITCODE }
        if (-not (Test-Path -LiteralPath $benefitXml -PathType Leaf)) { throw 'Fresh JUnit missing' }
        [xml]$benefitJUnit = Get-Content -LiteralPath $benefitXml -Raw
        $benefitCases = @($benefitJUnit.SelectNodes('//testcase'))
        $benefitFailures = @($benefitJUnit.SelectNodes('//testcase/failure'))
        $benefitErrors = @($benefitJUnit.SelectNodes('//testcase/error'))
        $benefitSkipped = @($benefitJUnit.SelectNodes('//testcase/skipped'))
        $benefitCurrentOutput = [string]::Join([string]([char]10), $benefitPhaseOutput.ToArray())
        $benefitEventStreamComplete = $benefitCurrentOutput -match '(?m)^[ \t]*Test Runner Started\s*$' -and
            $benefitCurrentOutput -match '(?m)^[ \t]*Test Suite Started \(' -and
            $benefitCurrentOutput -match '(?m)^[ \t]*Test Suite Finished \(' -and
            $benefitCurrentOutput -match '(?m)^[ \t]*Test Runner Finished\s*$'
        $benefitForbiddenIssues = $benefitCurrentOutput -match '(?m)^[ \t]*(?:Test Considered Risky|Test(?: Runner)? Triggered(?: PHP| PHPUnit)? Warning)\b'
        $benefitCaseNames = @($benefitCases | ForEach-Object { [string]$_.name })
        $benefitDistinctCases = $benefitCaseNames.Count -eq @($benefitCaseNames | Select-Object -Unique).Count
        if ($benefitPhase -eq 'red') {
            $benefitRedNames = @('test_two_existing_versions_reject_same_plan_month_with_stale_read_view','test_new_third_version_is_visible_after_stale_read_view')
            $benefitPhaseAccepted = $benefitPrimaryExit -eq 1 -and $benefitCases.Count -eq 2 -and
                $benefitFailures.Count -eq 2 -and $benefitErrors.Count -eq 0 -and $benefitSkipped.Count -eq 0 -and
                $benefitEventStreamComplete -and -not $benefitForbiddenIssues -and $benefitDistinctCases -and
                @(Compare-Object $benefitRedNames $benefitCaseNames).Count -eq 0
            foreach ($benefitFailure in $benefitFailures) {
                if ($benefitFailure.ParentNode.name -notin $benefitRedNames -or
                    $benefitFailure.InnerText -notmatch 'REPRO_BENEFIT_PERIOD_DUPLICATE a=201 b=201 records=2') {
                    $benefitPhaseAccepted = $false
                }
            }
        } else {
            $benefitPhaseAccepted = $benefitPrimaryExit -eq 0 -and $benefitCases.Count -ge 6 -and
                $benefitFailures.Count -eq 0 -and $benefitErrors.Count -eq 0 -and $benefitSkipped.Count -eq 0 -and
                $benefitEventStreamComplete -and -not $benefitForbiddenIssues -and $benefitDistinctCases -and
                'test_two_existing_versions_reject_same_plan_month_with_stale_read_view' -in $benefitCaseNames -and
                'test_new_third_version_is_visible_after_stale_read_view' -in $benefitCaseNames
        }
    } catch {
        $benefitPrimaryError = $_.Exception.GetType().Name + ': benefit execution/evidence validation failed'
    } finally {
        try {
            $benefitContainers = @(Invoke-BenefitDocker -DockerArgs $benefitQueries[0])
            foreach ($benefitContainer in $benefitContainers) { Assert-BenefitOwned -Kind container -Name $benefitContainer }
            if (@(Invoke-BenefitDocker -DockerArgs $benefitQueries[1]).Count -ne 0) { Assert-BenefitOwned -Kind network -Name $env:V27_MYSQL84_NETWORK }
            if (@(Invoke-BenefitDocker -DockerArgs $benefitQueries[2]).Count -ne 0) { Assert-BenefitOwned -Kind volume -Name $env:V27_MYSQL84_VOLUME }
            Invoke-BenefitDocker -DockerArgs ($benefitCompose + @('down','--volumes','--remove-orphans'))
        } catch { $benefitCleanupErrors.Add('owned-compose-cleanup-failed') }
        try {
            if (@(Invoke-BenefitDocker -DockerArgs $benefitQueries[3]).Count -ne 0) {
                Assert-BenefitOwned -Kind image -Name $env:V27_MYSQL84_IMAGE
                Invoke-BenefitDocker -DockerArgs @('image','rm',$env:V27_MYSQL84_IMAGE)
            }
        } catch { $benefitCleanupErrors.Add('owned-image-cleanup-failed') }
        foreach ($benefitQuery in $benefitQueries) {
            try { $benefitResidual += @(Invoke-BenefitDocker -DockerArgs $benefitQuery) }
            catch { $benefitCleanupErrors.Add('resource-verification-failed') }
        }
        [pscustomobject]@{ phase=$benefitPhase; run_id=$benefitRunId; ended_at_utc=[DateTime]::UtcNow.ToString('o');
            primary_exit=$benefitPrimaryExit; primary_error=$benefitPrimaryError; phase_accepted=$benefitPhaseAccepted;
            cleanup_errors=@($benefitCleanupErrors); residual_count=$benefitResidual.Count } |
            ConvertTo-Json -Depth 4 -Compress | Tee-Object -FilePath $benefitLog -Append
        try {
            $benefitCleanupPath = Join-Path $benefitEvidenceRoot 'cleanup.json'
            $benefitPriorCleanup = if (Test-Path -LiteralPath $benefitCleanupPath) { Get-Content -LiteralPath $benefitCleanupPath -Raw | ConvertFrom-Json } else { $null }
            $benefitPriorRuns = @()
            if ($null -ne $benefitPriorCleanup) {
                if ($benefitPriorCleanup.schema -ne 'factoryhr.r34.cleanup.v1' -or $benefitPriorCleanup.runs -isnot [array]) { throw 'Existing cleanup schema invalid' }
                $benefitPriorRuns = @($benefitPriorCleanup.runs)
            }
            $benefitCleanupRecord = [pscustomobject]@{ domain='benefit-rr'; phase=$benefitPhase; run_id=$benefitRunId;
                primary_exit=$benefitPrimaryExit; primary_error=$benefitPrimaryError; phase_accepted=$benefitPhaseAccepted;
                cleanup_errors=@($benefitCleanupErrors); residual_count=$benefitResidual.Count }
            [pscustomobject]@{ schema='factoryhr.r34.cleanup.v1'; runs=@($benefitPriorRuns + @($benefitCleanupRecord)) } |
                ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $benefitCleanupPath -Encoding utf8
        } catch { $benefitCleanupErrors.Add('cleanup-evidence-write-failed') }
    }
} finally {
    foreach ($benefitName in $benefitEnvNames) { [Environment]::SetEnvironmentVariable($benefitName,$benefitPriorEnv[$benefitName],'Process') }
    if ($benefitHadNativePreference) { $PSNativeCommandUseErrorActionPreference = $benefitPriorNativePreference }
    else { Remove-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue }
}
if ($benefitPrimaryError -or -not $benefitPhaseAccepted) { throw "Benefit $benefitPhase did not produce the required original evidence; raw exit=$benefitPrimaryExit" }
if ($benefitCleanupErrors.Count -gt 0 -or $benefitResidual.Count -gt 0) { throw 'Benefit cleanup incomplete; see cleanup.json' }
~~~

24位GUID使MySQL用户名29字符。只记录非敏感元数据，新test异常证据也须脱敏。XML会从本phase的新执行产生；本次 stdout 的 PHPUnit12 EventLogger 必须有 runner/suite 开始和结束事件，并且无 risky、test/PHP/PHPUnit/runner warning；JUnit不序列化这些issue，因此不能只凭exit+XML接受RED。仅检查本次内存捕获输出，不扫描Append日志的旧attempt；精确safe argv和原始exit另记录，native error策略显式保存/恢复。RED raw exit=1 是原缺陷已复现，不能记任何产品gate PASS。GREEN必须全部case正确通过，专用MySQL8.4、UTC、session/global RR、独立connection IDs及真实锁等待证据齐全。bootstrap/认证/权限/pcntl/夹具不可用为BLOCKED；500/deadlock/错误断言FAIL。cleanup失败独立记录并保留主失败，ownership校验失败时绝不删除未核资源；只处理自建project，不调用业务compose或V27全套runner。

### 5.4 真实API / DB / 自动浏览器 / MCP人为验收

本节是执行规格，当前全部NOT RUN。准备真实运行环境、原验收集合、自动证据和MCP证据四部分分别验证；不由HRMS_RUNTIME_READY、HEAD、文件存在或旧PASS推断完成。

#### 5.4.1 隔离runtime与来源前置

所有Compose调用先保存COMPOSE_DISABLE_ENV_FILE/COMPOSE_ENV_FILES及本run变量，设COMPOSE_DISABLE_ENV_FILE=1、清空COMPOSE_ENV_FILES，在finally恢复；不传--env-file。使用现有 deploy/compose/docker-compose.yml 的完整MySQL/Redis/对象存储/HTTP应用栈，以全新 audit-r34-{GUID} project、release tag、DB及资源启动。现有volume/network使用Compose project前缀；先确认不存在同名资源。只使用本轮源码重新build的image，不用旧 temporal-isolation.compose.yml 的硬编码dirty image，不触碰当前部署或业务project。所有配置和临时凭据通过当前进程环境/内存提供；关键DB/Redis/S3/APP_URL/APP_KEY/CORS配置显式指向本隔离栈，不生成.env或storageState文件。对bootstrap/php-app/php-worker/php-scheduler用stdin内存override设置env_file: !reset []；所有config/build/up/run/exec/down均使用同一base+override及owned project。先加--profile first-install的config --no-env-resolution --format json在内存核四服务env_file为空、全部插值变量为显式合成值，然后正常config仅在内存校验相同约束。输出只含布尔断言，禁止输出配置或原始stderr；不新增Compose文件，不读取现有.env内容。

| 顺序 | 精确复用入口 / 前置 | 必须留存的实际结果 |
| --- | --- | --- |
| A | root 内存override经stdin送入docker compose -f deploy/compose/docker-compose.yml -f - -p $r34RuntimeProject build；环境RELEASE_TAG取本run唯一值，GIT_SHA取当前HEAD、BUILD_TIME取UTC；全新APP_KEY/数据库参数仅用于该新volume | build exit、app/frontend image IDs；已改源码/生成文件在容器中的SHA256与workspace一致；实际HTTP bundle hash与frontend image一致。未提交修改由内容hash证明，不能只用HEAD |
| B | 同Compose先up -d --wait mysql redis minio，再一次性run --rm --no-deps -T minio-init；bootstrap php backend/artisan migrate --force | DB为本run专用、MySQL8.4/RR/UTC、迁移完成、对象存储bucket/health就绪；不可用BLOCKED |
| C | 仅一次性 seed CLI 用同Compose的 run --rm --no-deps -T -e APP_ENV=testing bootstrap php backend/artisan 加既有命令 iam:seed-demo、people:seed-demo、talent:seed-demo、time:seed-demo、people:seed-demo-approvers；必要时先 iam:sync-catalog --reason='Synthetic R34 fixture'、lifecycle:seed-templates。不要把 testing 写入整个栈的进程环境 | 明确合成seed来源和实际role/user IDs；真实/me与/permissions验证所需actor，追加缺失角色/subject/grants经IAM/owner API；员工建档/import不隐式建IAM。seed凭据长度≥12并只在内存，不使用永久admin捷径 |
| D | 同Compose up -d --wait php-app nginx php-worker php-scheduler；明确 APP_ENV=production、APP_DEBUG=false；HTTP_PORT选尚未使用的本机端口，APP_URL/CORS与该HTTP origin一致。各 PHP service 通过 exec -T SERVICE php backend/artisan env 核真实配置非 testing | /v1/meta、health、真实非testing环境，HTTP模式、app/worker/scheduler同image来源；company profile timezone/businessDate经现有owner读取；记录真实network请求，不复用来源未核的dev server。People/Contracts/ContractFieldPolicy.php:85–86、159–160 的 testing P2 fallback不得进入本层 |
| E | 仅本隔离MySQL创建专用SELECT账户；通过现harness pdoSelect在php-app容器内发只读事务 | HRMS_PROBE_DB_CONTAINER取本run app容器、HOST=mysql、PORT=3306、NAME取专用DB、USER取该SELECT账号；认证信息仅内存。不能拿SQLite、business DB或null adapter替代；先SELECT常量/owner count确认可读 |

每个命令立即核exit；失败停止依赖步骤，准备阶段的环境/夹具失败记录BLOCKED。长任务使用工具的异步session并在60秒内更新进展，不在工具调用中阻塞等待自然到期。上述runtime本身在所有自动/MCP验证后按owned project/container/image IDs清理；外层 try/finally 必须覆盖准备、自动命令、selected validator及MCP阶段，即使 validator throw 也记录 primary failure 并尝试已核自建资源清理；Docker项目label必须匹配，保留primary失败和cleanup失败。DB/业务事实仅在隔离栈由owning API/command写入。

当前部署02b09f7e只读复核BUG-0230/0231和原权限维度。其合同事实为空时仍记录原部署详情正向BLOCKED；本轮候选（HEAD+实际修改hash）隔离栈可以补合成功能夹具，单独记候选功能结论及该未修改链与基线一致的静态证明，不倒推为原02b09f7e完整PASS。无需新增第二个原部署基线栈，两个来源分别记录。修补后的福利/日历/显式subject证据必须来自本轮修改源码，不能用旧部署冒充新版验证。

#### 5.4.2 原验收recipe集合与本地executor

冻结52 IDs的旧registry有60 recipes。本轮原验收选57：每ID /1，加0215/2–6；旧R32追加0200/2、0201/2、0202/2保留关联NOT RUN。另0230/1、0231/1、0225/1回归共60 selected recipes /55 IDs。完整旧registry仍230 IDs，所有选外状态保留；本轮结论写current disposition，不能把旧registry全局aggregate或52/60旧聚合写成PASS。

| 特殊recipe / 已知夹具输入 | 本文件内executor / 独立证据 |
| --- | --- |
| 0184/1 | Step8两个真实RR原始结果与本source fingerprint关联；native/owner API另验证顺序防重、不同plan、合法工资输入/计算和两种冲正时序，不能只检查JUnit存在 |
| 0188/1 | 原schedule命令的一次性FrozenClock due−1s/due调用、真实Redis worker/occurrence/report/recipient；HTTP与worker仍用SystemClock；不改server系统时间或subscription日期 |
| 0193/1、0211/1 | expiredNotice={synthetic:true,id}必须从owning publish且自然过期得到；mixedNotifications={synthetic:true,ids:[...]}包括有效未读/有效已读/过期或撤回占位，经真实通知生成。零reminder/outbox/audit、未读items/total/read-all/历史分别断言 |
| 0210/1 | 当前公司日D→UTC [start,nextStart)的官方认证事件、exactIDs/total/page；精确微秒和DST23/25h边界复用现owning Feature夹具，真实浏览器核公司日筛选。没有对应当前精确边界证据则NOT RUN，不把当前日普通记录当边界PASS |
| 0200/1 | 同subject不同日期的active leave、approved/confirmed OT、worked attendance、另一active travel；create/change/effect分别拒绝，原trip/link不变，晚到冲突effectFAILED后合法retry一次 |
| 0201/1、0186/1 | 当前合法登录actor、未来有效经理/实际任务/有效delegate、outside case；ordinary无task拒绝与合法admin override分开。0186不存在/失效/休假负例先证明scope和有效session可到资格守卫，disabled-session401不算资格证据 |
| 0202/1 | actual assignee和HR_ADMIN override独立，短/缺reason422、长reason200、self403；两facade、payload hash/audit的原reason与root/child任务一致 |
| 0215/1 | PRIMARY前提下两段合法secondment/宿主org/position；半开[start,end)的exact IDs/total与既有分页。原接口无对应nativeUI，记录API-only及当前movement页面未消费事实，不新增UI或造browser PASS |
| 0215/2 | scope=all，已知A/B过去/当前/未来leave；as_of/from/to/state/employee交集、size1/2 orderedIDs/total/page、真实scope负例 |
| 0215/3 | no-scope explicit subject A、actor可链接B或无员工link，A/B干扰事实；as_of含首/末日，未分页page1/count；缺subject422、malformed422、outscope404。没有from/to/page2验收要求 |
| 0215/4 | plan v1=[D,D+10)、v2=[D+10,open)，D−1/D/D+9/D+10/D+11；code交集、page_size1/page2空结果时total正确，version/window exact |
| 0215/5–6 | 一日+跨日场次、真实报名，以公司timezone构造canonical starts_at/ends_at；before/start/end/after exactIDs/total/as_of/source_hash；两接口未分页，无page2；本地executor覆盖旧helper缺一日和metadata断言 |
| 0230/1 | specialistSubject={synthetic:true,employmentId,contractId}通过People owningAPI；四原page_code、正确合同deep link与contract-detail、独立UI/capability/scope/field；员工详情仅关联，旧“仅撤UIread零请求”关联criterion另列NOT RUN |
| 六个详情页 | owner返回的movement/contract/payroll-run/performance-cycle/candidate/case IDs，原routerregistry路径/所需query；各范围内内容、范围外404/fallback、真实API字段与page_code一致 |

其余原recipe的独立触发器、owner表/消费者、正负及下游断言按第3.1节执行，不从production返回推导expectedIDs。新增本地executor在现real spec内创建合成fixture并将清单传ProbeContext；原CLI无法注入这些options。自动证据主执行改为同一spec的真实context，afterAll用当前harness.evidenceOf(context)写api-db-evidence.json和browser-evidence.json分层事实，不重复执行全套API或merge旧文件。两文件共享当前execution_run_id/sourceProvenance/native_spec_sha256；MCP另执行并另存。

现CLI --only只筛执行、不筛最终registry，EXIT=2可能由选外NOT RUN造成；可诊断，但既不是成功标准，也不能直接当所选FAIL。harness对record.started会短路，API/executor必须先于browser断言。每个selected recipe注册明确require names和层，manifest的expected assertions为批准验收表，独立于实际跑到的断言；Record只有一项browser check的PASS不能闭合原验收。

#### 5.4.3 自动执行与fail-closed选中校验

执行前由Step10准备fixture-manifest.json：schema=factoryhr.r34.fixture-manifest.v1、run_id、execution_run_id、source_files/source_fingerprint、runtime.app_env=production、runtime.source_parity_verified及image/bundle核对事实、company_timezone/business_date、api_native_recipe_ids，以及acceptance[recipe_id]的required_names/required_layers/required_native/required_mcp/applicability_basis。required数组由批准的第3.1节验收独立定义；每recipe明确native/MCP是否适用。已确认BUG-0215/1无对应native UI，两标记为false并记API-only依据，不填native/MCP PASS；其他原页面仍按实际入口和原验收要求。source_files为非空、规范相对路径+SHA256数组，覆盖全部本轮源码/生成物/测试及只读harness/OpenAPI；source_fingerprint固定为按路径Ordinal排序后“file:sha256小写”以LF连接、无末尾LF的UTF8 SHA256。source_parity_verified只在实际容器文件与HTTP来源比较后填true，harness原source_parity_verified_here=false保持，另引用manifest中的独立证明。spec建立context后记录其实际run_id，禁止沿用旧attempt的execution_run_id。

下面为root批准后可执行命令（当前host PowerShell7.7；JSON统一使用-DateKind String保留ISO日期/UTC瞬时，不经本地日期字符串转换）；凭据/DB参数已在本进程由上节隔离准备供给，不读取或输出真实凭据。启动前校验现源hash/同源URL和DB参数齐全，spec只定义HRMS_R34_RECIPE_IDS内的测试；--grep同时防止选入R32附加分支，未选择的registry行仍NOT RUN。

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR'
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion -lt [version]'7.5') { throw 'PowerShell 7.5+ required for ISO date strings' }
$auditTargetIds = @(
 'BUG-0013','BUG-0029','BUG-0165','BUG-0166','BUG-0167','BUG-0168','BUG-0169',
 'BUG-0170','BUG-0171','BUG-0172','BUG-0174','BUG-0175','BUG-0176','BUG-0177','BUG-0178','BUG-0179',
 'BUG-0180','BUG-0181','BUG-0182','BUG-0183','BUG-0184','BUG-0185','BUG-0186','BUG-0187','BUG-0188','BUG-0189',
 'BUG-0190','BUG-0191','BUG-0192','BUG-0193','BUG-0194','BUG-0195','BUG-0196','BUG-0197','BUG-0198','BUG-0199',
 'BUG-0200','BUG-0201','BUG-0202','BUG-0203','BUG-0204','BUG-0205','BUG-0206','BUG-0207','BUG-0208','BUG-0209',
 'BUG-0210','BUG-0211','BUG-0212','BUG-0213','BUG-0214','BUG-0215'
)
if ($auditTargetIds.Count -ne 52 -or @($auditTargetIds | Select-Object -Unique).Count -ne 52) { throw 'Frozen IDs must be52 distinct' }
$auditOriginalRecipes = @($auditTargetIds | ForEach-Object { $_ + '/1' }) + @(2..6 | ForEach-Object { 'BUG-0215/' + $_ })
$auditNativeRecipes = $auditOriginalRecipes + @('BUG-0230/1','BUG-0231/1','BUG-0225/1')
if ($auditOriginalRecipes.Count -ne 57 -or @($auditNativeRecipes | Select-Object -Unique).Count -ne 60) { throw 'Recipe mapping mismatch' }
$auditEvidenceRoot = [IO.Path]::GetFullPath((Join-Path (Get-Location).Path 'docs/testing/evidence/r34-implementation-20261229'))
$auditManifestPath = Join-Path $auditEvidenceRoot 'fixture-manifest.json'
function Assert-R34StringArray {
    param([AllowNull()]$Value, [string]$Label, [string[]]$AllowedValues = @())
    if ($null -eq $Value -or $Value -isnot [array] -or $Value.Count -eq 0) { throw "Nonempty array required: $Label" }
    $auditSeenStrings = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    foreach ($auditItem in $Value) {
        if ($auditItem -isnot [string] -or [string]::IsNullOrWhiteSpace($auditItem) -or -not $auditSeenStrings.Add($auditItem)) {
            throw "Invalid/duplicate array item: $Label"
        }
        if ($AllowedValues.Count -gt 0 -and $auditItem -cnotin $AllowedValues) { throw "Unsupported array item: $Label" }
    }
    return $Value
}
function Get-R34Origin {
    param([AllowNull()]$Value)
    if ($Value -isnot [string] -or [string]::IsNullOrWhiteSpace($Value)) { throw 'HTTP origin missing' }
    $auditOriginUri = [uri]$Value
    if (-not $auditOriginUri.IsAbsoluteUri -or $auditOriginUri.Scheme -notin @('http','https') -or
        $auditOriginUri.AbsolutePath -ne '/' -or $auditOriginUri.UserInfo -ne '' -or
        $auditOriginUri.Query -ne '' -or $auditOriginUri.Fragment -ne '') { throw 'Root same-origin HTTP transport required' }
    return $auditOriginUri.GetLeftPart('Authority')
}
$auditWorkspaceRoot = [IO.Path]::GetFullPath((Get-Location).Path)
$auditManifest = Get-Content -LiteralPath $auditManifestPath -Raw | ConvertFrom-Json -DateKind String
if ($auditManifest.schema -cne 'factoryhr.r34.fixture-manifest.v1' -or -not $auditManifest.run_id -or
    $auditManifest.runtime.app_env -cne 'production' -or $auditManifest.runtime.source_parity_verified -ne $true -or
    $auditManifest.source_fingerprint -notmatch '^[a-fA-F0-9]{64}$' -or -not $auditManifest.company_timezone -or
    $auditManifest.business_date -notmatch '^\d{4}-\d{2}-\d{2}$') { throw 'Real runtime/source/date preflight incomplete' }
if ($null -eq $auditManifest.source_files -or $auditManifest.source_files -isnot [array] -or
    $auditManifest.source_files.Count -eq 0) { throw 'Nonempty source manifest required' }
$auditSourceByName = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($auditSource in $auditManifest.source_files) {
    if ($auditSource.file -isnot [string] -or [string]::IsNullOrWhiteSpace($auditSource.file) -or
        [IO.Path]::IsPathRooted($auditSource.file) -or $auditSource.file -cne $auditSource.file.Replace('\','/') -or
        $auditSource.file -match '(?:^|/)\.\.(/|$)' -or $auditSource.sha256 -notmatch '^[a-fA-F0-9]{64}$' -or
        $auditSourceByName.ContainsKey($auditSource.file)) { throw 'Invalid/duplicate source path or SHA256' }
    $auditSourceAbsolute = [IO.Path]::GetFullPath((Join-Path $auditWorkspaceRoot $auditSource.file))
    if (-not $auditSourceAbsolute.StartsWith($auditWorkspaceRoot + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) {
        throw 'Source path is outside workspace'
    }
    if ((Get-FileHash -LiteralPath $auditSourceAbsolute -Algorithm SHA256).Hash -ne $auditSource.sha256) { throw 'Current source hash mismatch' }
    $auditSourceByName.Add($auditSource.file, $auditSource)
}
foreach ($auditRequiredSource in @('frontend/tests/e2e/real/full-audit-defect-closure.spec.ts',
    'docs/testing/evidence/audit-remediation-20261229/run-api-db-probes.cjs','docs/openapi/openapi.yaml')) {
    if (-not $auditSourceByName.ContainsKey($auditRequiredSource)) { throw 'Required source provenance missing' }
}
$auditSourceNames = [string[]]@($auditSourceByName.Keys)
[Array]::Sort($auditSourceNames,[StringComparer]::Ordinal)
$auditSourceLines = @($auditSourceNames | ForEach-Object { $_ + ':' + ([string]$auditSourceByName[$_].sha256).ToLowerInvariant() })
$auditCanonicalSource = [string]::Join([string]([char]10),$auditSourceLines)
$auditSha = [Security.Cryptography.SHA256]::Create()
try { $auditSourceHash = ([BitConverter]::ToString($auditSha.ComputeHash([Text.Encoding]::UTF8.GetBytes($auditCanonicalSource)))).Replace('-','').ToLowerInvariant() }
finally { $auditSha.Dispose() }
if ($auditSourceHash -cne ([string]$auditManifest.source_fingerprint).ToLowerInvariant()) { throw 'Source fingerprint mismatch' }
$auditManifestRecipes = @(Assert-R34StringArray -Value $auditManifest.api_native_recipe_ids -Label 'api_native_recipe_ids')
if (@(Compare-Object $auditNativeRecipes $auditManifestRecipes -CaseSensitive).Count -ne 0) { throw 'Expected recipe manifest mismatch' }
$auditFrontOrigin = Get-R34Origin -Value $auditManifest.frontend_url
$auditBackOrigin = Get-R34Origin -Value $auditManifest.backend_url
if ($auditFrontOrigin -cne $auditBackOrigin) { throw 'Verified frontend/backend same origin required' }
foreach ($auditDbEnv in @('HRMS_PROBE_DB_CONTAINER','HRMS_PROBE_DB_HOST','HRMS_PROBE_DB_NAME','HRMS_PROBE_DB_USER','HRMS_PROBE_DB_PASSWORD')) {
    if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($auditDbEnv,'Process'))) { throw 'Isolated read-only DB configuration missing' }
}
$auditPriorExecutionRunId = $auditManifest.execution_run_id
$auditExecutionStartedUtc = [DateTimeOffset]::UtcNow
$auditEnvNames = @('HRMS_BACKEND_URL','HRMS_FRONTEND_URL','HRMS_RUNTIME_READY','HRMS_R34_RECIPE_IDS',
    'HRMS_R34_FIXTURE_MANIFEST','HRMS_STEP18_BROWSER_EVIDENCE','HRMS_R34_API_EVIDENCE','VITE_API_MODE')
$auditPriorEnv = @{}
foreach ($auditName in $auditEnvNames) { $auditPriorEnv[$auditName] = [Environment]::GetEnvironmentVariable($auditName,'Process') }
try {
    $env:HRMS_BACKEND_URL = $auditBackOrigin
    $env:HRMS_FRONTEND_URL = $auditFrontOrigin
    $env:VITE_API_MODE = 'http'
    $env:HRMS_RUNTIME_READY = '1'
    $env:HRMS_R34_RECIPE_IDS = ConvertTo-Json -InputObject $auditNativeRecipes -Compress
    $env:HRMS_R34_FIXTURE_MANIFEST = $auditManifestPath
    $env:HRMS_STEP18_BROWSER_EVIDENCE = Join-Path $auditEvidenceRoot 'browser-evidence.json'
    $env:HRMS_R34_API_EVIDENCE = Join-Path $auditEvidenceRoot 'api-db-evidence.json'
    $auditGrep = '@real (?:' + (($auditNativeRecipes | ForEach-Object {
        $auditParts = $_.Split('/'); [regex]::Escape($auditParts[0]) + ' branch' + $auditParts[1] + '\s'
    }) -join '|') + ')'
    pnpm --dir frontend exec playwright test --config playwright.real.config.ts tests/e2e/real/full-audit-defect-closure.spec.ts --project real-chromium --no-deps --reporter=list --grep $auditGrep 2>&1 |
        Tee-Object -FilePath (Join-Path $auditEvidenceRoot 'focused-tests.log') -Append
    $auditNativeExit = $LASTEXITCODE
} finally {
    foreach ($auditName in $auditEnvNames) { [Environment]::SetEnvironmentVariable($auditName,$auditPriorEnv[$auditName],'Process') }
}
if ($auditNativeExit -ne 0) { throw "Real native execution failed: $auditNativeExit" }
$auditManifest = Get-Content -LiteralPath $auditManifestPath -Raw | ConvertFrom-Json -DateKind String
if (-not $auditManifest.execution_run_id -or $auditManifest.execution_run_id -ceq $auditPriorExecutionRunId -or
    ([string]$auditManifest.source_fingerprint).ToLowerInvariant() -cne $auditSourceHash) { throw 'Fresh context run/source manifest required' }
$auditNativeSpecHash = (Get-FileHash -LiteralPath 'frontend/tests/e2e/real/full-audit-defect-closure.spec.ts' -Algorithm SHA256).Hash.ToLowerInvariant()
$auditAllowedLayers = @('positive_api','negative_api','owner_db','downstream','browser','static_design')
function Assert-R34SelectedEvidence {
    param([Parameter(Mandatory)][string]$EvidencePath)
    $auditProof = Get-Content -LiteralPath $EvidencePath -Raw | ConvertFrom-Json -DateKind String
    if ($auditProof.schema -cne 'factoryhr.step18.independent-real-evidence.v1' -or
        $auditProof.run_id -cne $auditManifest.execution_run_id -or
        (Get-R34Origin -Value $auditProof.origin) -cne $auditFrontOrigin -or
        $auditProof.provenance.current_source.source_fingerprint -cne $auditManifest.source_fingerprint -or
        $auditProof.provenance.native_spec_sha256 -cne $auditNativeSpecHash -or
        -not $auditProof.recorded_at_utc -or [DateTimeOffset]::Parse($auditProof.recorded_at_utc) -lt $auditExecutionStartedUtc) {
        throw 'Fresh execution/source/spec/origin provenance mismatch'
    }
    if ($null -eq $auditProof.ids -or $auditProof.ids -isnot [array] -or $auditProof.ids.Count -eq 0 -or
        $null -eq $auditManifest.acceptance) { throw 'Recipe evidence/acceptance map missing' }
    $auditAllRecipes = @($auditProof.ids | ForEach-Object { $_.recipes })
    foreach ($auditRecipeId in $auditNativeRecipes) {
        $auditMatches = @($auditAllRecipes | Where-Object { $_.recipe_id -ceq $auditRecipeId })
        if ($auditMatches.Count -ne 1) { throw "Missing/duplicate selected recipe: $auditRecipeId" }
        $auditRecord = $auditMatches[0]
        $auditExpected = $auditManifest.acceptance.PSObject.Properties[$auditRecipeId].Value
        if ($null -eq $auditExpected -or $auditExpected.required_native -isnot [bool] -or
            $auditExpected.required_mcp -isnot [bool] -or $auditExpected.applicability_basis -isnot [string] -or
            [string]::IsNullOrWhiteSpace($auditExpected.applicability_basis)) { throw "Independent applicability missing: $auditRecipeId" }
        $auditRequiredNames = @(Assert-R34StringArray -Value $auditExpected.required_names -Label ($auditRecipeId + '/required_names'))
        $auditRequiredLayers = @(Assert-R34StringArray -Value $auditExpected.required_layers -Label ($auditRecipeId + '/required_layers') -AllowedValues $auditAllowedLayers)
        if (($auditExpected.required_native -and 'browser' -cnotin $auditRequiredLayers) -or
            (-not $auditExpected.required_native -and 'browser' -cin $auditRequiredLayers) -or
            ($auditRecipeId -ceq 'BUG-0215/1' -and ($auditExpected.required_native -or $auditExpected.required_mcp))) {
            throw "Native/API-only applicability inconsistent: $auditRecipeId"
        }
        if ($auditRecord.result -cne 'PASS' -or $auditRecord.execution_state -cne 'COMPLETE' -or
            $auditRecord.execution_run_id -cne $auditManifest.execution_run_id -or
            $null -eq $auditRecord.remaining_criteria -or $auditRecord.remaining_criteria -isnot [array] -or
            $auditRecord.remaining_criteria.Count -ne 0 -or $null -eq $auditRecord.assertions -or
            $auditRecord.assertions -isnot [array] -or $auditRecord.assertions.Count -eq 0) {
            throw "Selected recipe incomplete/failed: $auditRecipeId"
        }
        $auditAssertionNames = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($auditAssertion in $auditRecord.assertions) {
            if ($auditAssertion.name -isnot [string] -or [string]::IsNullOrWhiteSpace($auditAssertion.name) -or
                -not $auditAssertionNames.Add($auditAssertion.name) -or $auditAssertion.layer -cnotin $auditAllowedLayers -or
                $auditAssertion.result -cne 'PASS') { throw "Invalid/duplicate/failed assertion: $auditRecipeId" }
        }
        foreach ($auditRequired in $auditRequiredNames) {
            if (-not $auditAssertionNames.Contains($auditRequired)) { throw "Required assertion not executed: $auditRecipeId / $auditRequired" }
        }
        foreach ($auditLayer in $auditRequiredLayers) {
            if (@($auditRecord.assertions | Where-Object { $_.layer -ceq $auditLayer -and $_.result -ceq 'PASS' }).Count -eq 0) {
                throw "Required evidence layer missing: $auditRecipeId / $auditLayer"
            }
        }
    }
    return $auditProof
}
$auditApiProof = Assert-R34SelectedEvidence -EvidencePath (Join-Path $auditEvidenceRoot 'api-db-evidence.json')
$auditBrowserProof = Assert-R34SelectedEvidence -EvidencePath (Join-Path $auditEvidenceRoot 'browser-evidence.json')
$auditApiSelected = @($auditApiProof.ids | ForEach-Object { $_.recipes } | Where-Object { $_.recipe_id -cin $auditNativeRecipes } | Sort-Object recipe_id)
$auditBrowserSelected = @($auditBrowserProof.ids | ForEach-Object { $_.recipes } | Where-Object { $_.recipe_id -cin $auditNativeRecipes } | Sort-Object recipe_id)
if ((ConvertTo-Json -InputObject $auditApiSelected -Depth 40 -Compress) -cne
    (ConvertTo-Json -InputObject $auditBrowserSelected -Depth 40 -Compress)) { throw 'Two current full-ledger views disagree' }
~~~

--no-deps跳过会写storageState的auth-setup，原spec的空storageState/trace/screenshot关闭策略保留；--reporter=list避免HTML报告。real config的reuseExistingServer=true仅在已核真实same-origin与image/bundle来源后可用。spec读取manifest的非敏感配置并在context创建后写实际execution_run_id，每个本次record标同run；afterAll直接写fresh evidence而不merge，旧runner_sha、原NOT RUN和选外记录保留。

两份 JSON 都保存同一 fresh context 的完整 assertion ledger，并按层展示各自API/DB/native事实；上面的同一函数实际读取/校验两文件，再交叉比较selected ledger、run/source/origin。fixture-manifest里的expected names/layers不能取自实际assertions数组。两个视图不是重复执行两遍API，required_native=false的API-only维度明确不适用、原browser层保持NOT RUN并另注明依据，不伪造UI PASS；在本spec仅将已明确不适用的浏览器占位单列关联处置，不能移出真实required失败。自动层合格之后，required_mcp=true的原验收仍需本次MCP及必要下游才能关闭；MCP未执行记NOT RUN。

#### 5.4.4 Playwright MCP人为产品验收与处置

- [ ] 使用已提供的Playwright MCP navigate/snapshot/click/fill/resize等工具，真实角色登录该已核HTTP前后端；每受影响原功能依第3.1节的正向/负向路径操作，不使用API evaluate来代替按钮/表单/审批/刷新。API-only原接口的合同证据单列，相关管理页面按实际可操作功能验收；不为未存在的控件新增UI。
- [ ] mcp-acceptance.json记录run/source fingerprint、recipe/role/page_code、合成前置IDs、准确路径和query、操作步骤、实际结果、正负/重复/边界、MCP快照/截图引用和状态。事实记录来自本次MCP工具，不复制自动spec截图；原0193自然过期、0171同D重载、0230四页和0231三原视口分别留证。
- [ ] 所有受影响页面执行范围内正向和真实范围外/无UI/无capability/字段遮蔽差异；欠缺某维证据保留NOT RUN/BLOCKED。page/menu/action/capability/scope/field独立，零隐藏read请求不是授权等价条件。
- [ ] 原57 recipes的current disposition分别列API/DB/native/MCP/必要下游及关联风险，52 IDs按本轮批准原验收聚合；任何required结果FAIL/NOT RUN/BLOCKED不能关闭。旧0200/2、0201/2、0202/2、0230零请求criterion保留关联NOT RUN，旧registry aggregate仍按其全recipe真实状态；不得覆盖成全PASS或删除历史。
- [ ] 0230/0231 current部署只读结果与隔离合成功能证据分列，原权限缺口不复现仅支持该层关闭，缺事实详情不假定通过；0225保持CLOSED，0095/0102保留不成立/不复现，不加产品修改。
- [ ] 最后按fixture-manifest的ownedIDs经官方撤回/取消/冲正清理，保留合成append-only历史/冻结快照。自动spec关本次新建session/context；借用session只关本次context，不撤销账户其他session。MCP独立fixture在MCP完成前保留，完成后清理；cleanup.json追加runtime/MCP/benefit各run的primary与cleanup结果，验证自建Docker资源零剩余。ProbeContext.close不覆盖业务与infra清理，必须另核官方撤销/退出及自建资源清理。

### 5.5 最终全矩阵

~~~powershell
Set-Location -LiteralPath 'D:\code\ai\factoryHR'
$ErrorActionPreference = 'Stop'
$r34GateWorkspace = [IO.Path]::GetFullPath((Get-Location).Path)
$r34GateEvidenceRoot = [IO.Path]::GetFullPath((Join-Path $r34GateWorkspace 'docs/testing/evidence/r34-implementation-20261229'))
New-Item -ItemType Directory -Path $r34GateEvidenceRoot -Force | Out-Null
$r34GateLog = Join-Path $r34GateEvidenceRoot 'gate-all.log'
$r34GateExitFile = Join-Path $r34GateEvidenceRoot 'gate-all.exit.txt'
$r34GateHead = & git rev-parse HEAD
$r34GateHeadExit = $LASTEXITCODE
if ($r34GateHeadExit -ne 0) { throw 'Gate source HEAD unavailable' }
$r34GateInputs = @('backend/app','backend/bootstrap','backend/config','backend/routes','backend/database','backend/tests',
    'backend/phpunit.xml','backend/phpunit.mysql.xml','backend/phpstan.neon','backend/composer.json','backend/composer.lock',
    'frontend/src','frontend/tests','frontend/playwright.real.config.ts','frontend/vite.config.ts','frontend/tsconfig.json',
    'frontend/package.json','docs/openapi','deploy/scripts','scripts','package.json','pnpm-lock.yaml','pnpm-workspace.yaml')
$r34GateFiles = [string[]]@(& git ls-files --cached --others --exclude-standard -- @r34GateInputs)
$r34GateFilesExit = $LASTEXITCODE
if ($r34GateFilesExit -ne 0 -or $r34GateFiles.Count -eq 0) { throw 'Gate source inputs unavailable' }
$r34GateFiles = [string[]]@($r34GateFiles | Select-Object -Unique)
[Array]::Sort($r34GateFiles,[StringComparer]::Ordinal)
$r34GateSourceLines = @($r34GateFiles | ForEach-Object {
    $_ + ':' + (Get-FileHash -LiteralPath (Join-Path $r34GateWorkspace $_) -Algorithm SHA256).Hash.ToLowerInvariant()
})
$r34GateSha = [Security.Cryptography.SHA256]::Create()
try {
    $r34GateSourceFingerprint = ([BitConverter]::ToString($r34GateSha.ComputeHash([Text.Encoding]::UTF8.GetBytes(
        [string]::Join([string]([char]10),$r34GateSourceLines))))).Replace('-','').ToLowerInvariant()
} finally { $r34GateSha.Dispose() }
$r34GateRunId = [Guid]::NewGuid().ToString('N')
$r34GateStarted = [DateTime]::UtcNow.ToString('o')
[pscustomobject]@{ schema='factoryhr.r34.gate.v1'; run_id=$r34GateRunId; command_argv=@('pnpm','gate:all');
    head=$r34GateHead; source_fingerprint=$r34GateSourceFingerprint; source_file_count=$r34GateFiles.Count;
    source_inputs=$r34GateInputs; started_at_utc=$r34GateStarted } |
    ConvertTo-Json -Depth 5 -Compress | Set-Content -LiteralPath $r34GateLog -Encoding utf8
$r34GatePreference = Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue
$r34GateHadPreference = $null -ne $r34GatePreference
$r34GatePriorPreference = if ($r34GateHadPreference) { $r34GatePreference.Value } else { $null }
$r34GatePrimaryError = $null
try {
    $PSNativeCommandUseErrorActionPreference = $false
    pnpm gate:all 2>&1 | Tee-Object -FilePath $r34GateLog -Append
} catch { $r34GatePrimaryError = 'Gate invocation/evidence pipeline failed' }
finally {
    $r34GateExit = $LASTEXITCODE
    try {
        Set-Content -LiteralPath $r34GateExitFile -Value $r34GateExit -Encoding utf8
        [pscustomobject]@{ run_id=$r34GateRunId; raw_exit=$r34GateExit; primary_error=$r34GatePrimaryError;
            source_fingerprint=$r34GateSourceFingerprint; ended_at_utc=[DateTime]::UtcNow.ToString('o') } |
            ConvertTo-Json -Depth 4 -Compress | Add-Content -LiteralPath $r34GateLog -Encoding utf8
    } finally {
        if ($r34GateHadPreference) { $PSNativeCommandUseErrorActionPreference = $r34GatePriorPreference }
        else { Remove-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue }
    }
}
if ($r34GatePrimaryError -or $null -eq $r34GateExit -or $r34GateExit -ne 0) { throw "gate:all failed: $r34GateExit" }
~~~

- [ ] 记录源码SHA、命令、UTC开始/结束、每门禁exit、22/22与测试统计；上面的 gate 输入 fingerprint 与 runtime manifest 是不同范围，各自记录、共享源码hash一致，完整原始stdout/exit来自本run；当前NOT RUN。
- [ ] gate-all.log和gate-all.exit.txt来自实际本轮调用，不复制旧日志。
- [ ] fail-fast任一非零即FAIL；如需要补查后续门禁，结果独立记录，不能写gate:all PASS。
- [ ] package最后e2e:real-evidence只验证已有文件，不运行新浏览器；第5.4节真实执行仍是单独必要条件。
- [ ] 所有必要证据齐全才关闭对应编号；剩余NOT RUN/BLOCKED/FAIL逐项保留。

### 5.6 完成与交付

Coding执行后输出用户指定的Implementation Result：Changed Files表、Completed Steps、Verification Result、Remaining Risks、Final Summary。只报告实际改动/实际命令与结果，明确未执行和未关闭项目；确认是否符合原Mini Plan及获批Plan Adjustment。未获得部署/合并/推送授权时不做这些动作。

## Plan Adjustment

### Self Review Adjustment 1 — APPROVED; ORIGINAL DESIGN PRESERVED

Original Plan:
- 原10步以BUG-0215六列表为已有实现仅复核；Step9只改日历。原Step10/5.4以--only/--grep泛指所有分支，只有自动Playwright；MySQL两phase共用XML，命令用cwd注释，缺方案映射。

New Finding:
- LeaveController无scope分支忽略query employment_id并回退actor，与管理主体规则/现契约不一致；旧原验收顺序/0185工资入口预期也不符现代码与方案。
- 旧registry52 IDs对应60 recipes，三项是R32附加Time RR；现native只执行branch0，CLI无法注入fixture/executor、全局EXIT=2无法判断所选，merge可能继承旧source。
- V2.4方案明确需要Playwright MCP人为验收；0230原第四页应是带employment_id的合同deep link。BenefitUpdateImportTest/fake Integration不足以证明真实重授权/工资闭环；RED/GREEN和冲正时序需精确。
- 真实Platform授权检查benefit.import，不能用benefit.manage撤权替代HTTP拒绝；PHPUnit12 JUnit不记录warning/risky，正确RED与issue的exit都可能为1。testing环境存在ContractFieldPolicy的P2测试分支，候选image也不能当原部署功能证据。
- 双proof原来只校验browser文件；空/缺失数组可绕过要求，默认JSON日期转换还可能将UTC瞬时误作本地时间。旧business-rules仍有terms工资来源文字，应明确V2.4的具体替代关系。

Reason:
- 原稿会遗漏合法管理读取、以错误入口验证原缺陷、误用脚本/旧PASS或不同phase证据，不能直接作为可审查执行依据。

Added / Changed Scope:
- Step9新增最小待执行修改：backend/app/Modules/Time/Http/Controllers/LeaveController.php、backend/tests/Feature/Time/LeaveRequestAsOfTest.php、docs/openapi/openapi.yaml、frontend/src/generated/api.ts（仅实际生成diff）；复用subjectEmployment，保持scopeall/日期/返回结构和route/算法。
- 其余产品修补仍为原Steps1–8/9日历；在已允许real spec补原recipe dispatch/fixture/本次证据。证据目录细分red/green logs/XML，增加mcp-acceptance.json与mcp/快照。三项旧Time RR附加范围独立NOT RUN，不加入新产品修复或新Time test；需要纳入时另行调整。
- 新增方案/ADR约束映射、真实非testing候选runtime/source/DB前置、选中57+3recipes断言和层校验、MCP与清理步骤；仅本地文档校验函数读取两个fresh完整ledger，显式API-only适用性、UTC字符串与源hash校验。MySQL新增本run事件/原始exit核对，全矩阵记录当前源fingerprint；原历史和只读harness不改。

Verification Delta:
- 显式subject的正确RED→GREEN、缺ID422/范围外404、生成/契约检查；福利两个真实重复RED/全文件GREEN、导入撤权、两种freeze/reverse与真实Payroll；MCP原页面/视口、当前来源/完整selected证据和独立cleanup。全部产品执行NOT RUN。

Approval:
- 用户最新“自检…研究后，自行修正计划文档”明确授权本轮文档修订，已直接落实；未授权Coding。本修订整体（含新增Step9文件）仍等待用户明确批准，旧计划APPROVED无效。

发现影响扩大、原逻辑不准确或额外文件时：停止依赖该变化的Coding，先更新本节和第2.4节，再等待用户确认。不能仅登记后继续。

~~~markdown
### Adjustment N — WAITING FOR APPROVAL
Original Plan:
- Step N 的原文件/逻辑/验证。
New Finding:
- 可复现新事实及代码/失败证据。
Reason:
- 原范围无法完成已确认需求的具体原因。
Added / Changed Scope:
- 确切文件、函数、行为、复用和风险；不增加未确认需求。
Verification Delta:
- 新增正向/负向/下游验证，初始NOT RUN。
Approval:
- 待用户明确确认；确认前不执行调整。
~~~

### Adjustment 2 — APPROVED; ISOLATED COMPOSE ENVIRONMENT

Original Plan:
- §5.3/5.4直接复用现Compose，假设合成进程变量即可保证隔离。

New Finding:
- backend/.env及deploy/compose/.env均存在；共享env_file由四个PHP服务继承，required:false不禁止加载；MySQL runner也会默认查找.env。仅检测存在，未读取内容或启动旧业务栈。

Reason:
- 禁止继承已有凭据/运行开关，使原始运行与本次合成证据来源明确。

Added / Changed Scope:
- 仅调整本文§5.3/5.4执行包装：禁用默认env文件、清空并恢复COMPOSE_ENV_FILES；真实runtime四服务通过stdin !reset []清空env_file，全部插值值显式合成。所有生命周期命令复用该包装，依旧不新增/修改产品或Compose文件。

Verification Delta:
- 先无env解析的JSON合并检查，再普通JSON配置布尔检查，均内存处理、无secret输出；只有约束通过才build/up，finally恢复环境及按owned project清理。Compose5.6.1支持所需参数和!reset；实际合并检查初始NOT RUN。

Approval:
- 用户回复“确认，我只要结果，不用一直问我”，已批准本调整并要求继续执行。无需重复请求本项授权。

### Execution Detail — approved test/subject scope refinements

- Step3原queue断言提前失败，修正后才暴露manager fixture缺workflow.case.decide、unmanaged case缺失及fake把非本人task判可决定。仍只在原三个测试/fake文件内补前置和显式task语义；禁止断言、404和生产任务规则不变。观察到精确第二次RED（404 expected vs200 observed）后转GREEN。
- Step9复用helper的isSelfScope仅比较scoped IDs，窄ORG_UNIT/ORG_SUBTREE管理scope恰好只含actor时仍会省subject回退。显式管理subject目标已批准；在原controller的无scope分支增加基于isSelfOnly的前置422，同原AsOfTest增边界，仍使用helper判显式subject/scope，不修改共享helper、算法、文件范围或架构。
- 环境合并实跑PASS：动态21变量；config启用first-install profile才能包括bootstrap，四服务env_file为空；普通/no-env-resolution均PASS，未启动资源。
- 以上为原已批准文件/目标内实现细化；不新增功能、产品文件或授权路径，用户要求直接执行的授权继续适用。

## Execution Log

**Coding status: IMPLEMENTED；Steps1–10记录见本节追加。最终gate22/22 PASS；原52-ID及MCP整体验收NOT_ACCEPTED。**

### Plan Created — 2026-12-29

Modified:
- docs/plans/2026-12-29-r34-gate-and-historical-defect-closure-implementation-plan.md（Add）。

Changes:
- 正式化已确认10步Mini Plan，记录源码/部署基线、最小文件范围、52项复核、验证命令和审批/调整流程。

Reason:
- 用户要求先使用/superpowers创建Implementation Plan，创建后暂停等待确认。

Verification:
- 本阶段只进行文档结构、路径/调用/命令及范围的静态审校；产品Test/Build/Lint/Typecheck/API/DB/browser/门禁均NOT RUN。
- 未修改产品源码，未启动业务写入、测试、迁移、提交、部署或合并。

### Plan Self Review — 2026-12-29

Modified:
- docs/plans/2026-12-29-r34-gate-and-historical-defect-closure-implementation-plan.md（本会话新增计划草案内修订，Changed Files Tracking仍为Add）。

Changes:
- 与R34原失败、冻结52原触发器、V2.4方案/架构/权限/Workflow ADR及实际caller/消费者逐项对照；修正表归属、0185合法薪酬入口和0215显式subject/分支顺序。
- 将MCP人为验收、精准合同deep link、真实导入/工资/自然过期/时钟夹具、recipe dispatch与原57/旧附加3的状态边界、RED/GREEN原始证据/cleanup和可执行cwd/exit补入计划。
- 明确V2.4替代旧terms工资来源、benefit.import撤权403/READY、seed-only testing与真实production运行、原部署/候选来源分列；补两个fresh ledger的同函数实际校验、严格数组/layer/applicability、DateKind String、当前源fingerprint和原始gate exit，拒绝并发RED伴随warning/risky。

Reason:
- 执行用户当前自检并自行修正文档的指令，使计划覆盖确认需求、符合方案且有可验证的执行路径。

Verification:
- 本轮只读源码/方案/旧原始失败及三路独立审查已完成；新增并发runner与双proof段再次只读复核，无已发现的必然执行阻塞。这是静态结论，不是产品运行结果。
- 文档结构检查通过：10个编号Step，每个均有Target/Current Behavior/Change/Reason/Risk/Verification；全部必需顶层栏目存在；29对代码块开闭匹配，0个提前完成的复选框，Coding仍NOT STARTED。
- 覆盖矩阵检查通过：52个编号全部唯一且与确认清单一致，P1=4/P2=36/P3=12；原57 recipes和额外3回归=60选择正确，旧三Time附加分支独立NOT RUN。
- 路径检查通过：第2.4节22个Modify文件均存在；3个待Add文件（含本计划）及1个证据目录明确列出，未创建未来源码/证据。
- PowerShell Parser对14个文档代码块静态解析，0个语法错误；0个尾部空白、遗留cwd注释、意外placeholder或控制字符。仅解析文本，未执行代码块。
- 工作区保全检查通过：HEAD仍312856386d41e0ca608d5ee3ae073300760adf0d，66条原status集合不变；原66文件SHA256比较只有本计划改变，其他65文件不变，backend/frontend/deploy/scripts等产品diff为空。
- 产品Test/Build/Lint/Typecheck/API/DB/native/MCP/门禁全部NOT RUN；本文中任何静态“通过”不构成BUG修复或验收PASS。
- 本轮只修改本计划；保留原工作区报告/证据修改，不进行产品Coding、迁移、业务写入或部署/提交/合并。

后续每个Step完成后在本节追加，格式如下；不得提前填PASS。

~~~markdown
### Step N Completed
Modified:
- 实际文件路径及Action。
Changes:
- 实际改动内容。
Reason:
- 与本Step和确认需求的关系。
Verification:
- 实际命令、环境/source SHA、结果/exit、证据路径。
- 未执行明确NOT RUN；失败FAIL；阻塞BLOCKED。
~~~


## Final Execution Record — 2026-12-30

用户已批准原计划及Adjustment2，并要求继续执行。20 Modify＋2 Add源码均在§2.4；以下为Steps1–10真实日志。最终gate/MCP/清理是§5.4.4–5.6，不新增Step11/12。

### Step 1 Completed — IMPLEMENTATION GREEN

Modified:

- backend/tests/Support/EngagementAuthorizer.php

Changes:

- 测试authorizer分离feature grant与CASE对象授权，真实NoticeApprovalWorkflowAdapter可进入CaseDecisionService、发布及受众/通知路径；生产任务及资格守卫保留。

Reason:

- 13项404来自测试授权上下文，不能放松生产权限迎合。

Verification:

- 会话focused53 tests / 521 assertions / exit0；Steps1–6原输出未写入focused-tests.log，不补造行号。最终完整gate PHPunit再次覆盖发布正向、撤权与对象/任务负例，exit0。

### Step 2 Completed — IMPLEMENTATION GREEN

Modified:

- backend/tests/Feature/IAM/MePermissionsPageGrantTest.php
- backend/tests/Feature/IAM/Step42AuthorizationBoundaryTest.php

Changes:

- 两个IAM测试使用独立批准的HR及attendance固定UI白名单；保留page/UI/capability/scope/field独立判断。

Reason:

- 旧策略断言与当前批准预设不同步；生产角色不应为测试扩大权限。

Verification:

- 会话focused44 tests / 433 assertions / exit0；最终PHPUnit、capability及contracts PASS。真实对象/字段MCP维度另列，不由固定白名单推断。

### Step 3 Completed — IMPLEMENTATION GREEN

Modified:

- backend/tests/Feature/Time/TimeApprovalEffectTest.php
- backend/tests/Feature/Time/TravelPolicyExpenseTest.php
- backend/tests/Support/Time/FakeWorkflowCasePort.php

Changes:

- Travel调用同步decideMany及预锁；显式pending task集合驱动queue/context，补合法managed/unmanaged case和非本人task，未配置fake保持原行为。

Reason:

- 旧fake把存在case、待办可见与可决定混淆，导致错误调用/404期望。

Verification:

- 再次看到404 expected / 200 observed的正确RED后GREEN；四组78 tests / exit0，不补未知assertion数。最终PHPUnit/arch/capability PASS；0201真实future/delegate闭环仍未完成。

### Step 4 Completed — IMPLEMENTATION GREEN

Modified:

- backend/tests/Contract/V27RegisteredResourceContractTest.php

Changes:

- 当前计数212 PAGE_ACTION / 47 service/gap / 259 identities，并精确检查两通知动作；历史2026-12-01快照49保持。

Reason:

- compiled契约和旧210动作计数不同步，复用实际注册目录。

Verification:

- 最终actions-check、action-manifest、OpenAPI及完整PHPUnit PASS；没有修改生产manifest降低要求。

### Step 5 Completed — IMPLEMENTATION GREEN

Modified:

- backend/app/Modules/People/Http/Controllers/ContractLifecycleController.php
- backend/app/Modules/People/Services/ContractLifecycleService.php

Changes:

- 合同全量准备、分页total一致性、FILE_GENERATED审计和事务回滚归现有People service；controller保留typed投影/CSV callbacks，移除DB::。

Reason:

- 所属表与导出一致性由People owner保证，消除controller架构违规。

Verification:

- 最终PHPUnit/arch/capability/contracts PASS；复用已保存审计失败回滚1 test / 6 assertions同源记录。0182 API导出通过，但原native分页文案/download criterion仍FAIL，未关闭。

### Step 6 Completed — IMPLEMENTATION GREEN

Modified:

- backend/tests/Feature/People/ContractLedgerFilterTest.php
- frontend/tests/e2e/real/full-audit-defect-closure.spec.ts

Changes:

- iterable PHPDoc置于DataProvider之前；real spec data/fields做非空、非数组record缩窄，保持422字段关联及零写标准。

Reason:

- 修复PHPStan值类型及TS2339，无需改变业务数据或运行时算法。

Verification:

- 最终PHPStan errors0、typecheck/lint/build PASS。0225 native PASS；独立多字段服务端422 MCP仍NOT RUN。

### Step 7 Completed — IMPLEMENTATION GREEN

Modified:

- backend/app/Modules/Payroll/Services/BenefitService.php
- backend/tests/Feature/Platform/BenefitTest.php

Changes:

- previous参保不再免检所选具体plan半开窗口；先验证交集再截前驱，合法部分相交、开放窗口和历史费率保持。

Reason:

- 存在前驱不能证明新plan版本/参保日期合法，免检会错误改写前驱及落账。

Verification:

- focused-tests.log:1–2正确RED13 tests / 135 assertions / 4 failures（应422却201）exit1；GREEN13/13 / 175 assertions exit0。最终gate PASS；0199原native picker超时仍FAIL。

### Step 8 Completed — IMPLEMENTATION GREEN

Modified:

- backend/app/Modules/Payroll/Services/BenefitService.php
- backend/app/Modules/Payroll/Imports/BenefitImportHandler.php
- backend/tests/Integration/Payroll/BenefitPeriodConcurrencyTest.php

Changes:

- 四入口统一plan→enrollment→ledger锁序；锁后重核identity。参保IDs/RECORD使用ordered locking current read，覆盖RR外层旧视图遗漏新第三版本，保留不同plan独立。

Reason:

- 普通RR consistent read继续看旧快照，仅锁旧版或扩大普通查询不能可靠防同plan/月重复RECORD。

Verification:

- 接受RED c5820daebc8640a6b94fecc0：2 cases / 25 assertions / failures2 / exit1，A/B201且RECORD2。最终GREEN86de2c1ea567472a9c6b4fd2：6 cases / 210 assertions / failures0/errors0/skips0 / exit0，cleanup residual0；XML/log保存。既有33 tests / 320 assertions及最终Pint/PHPStan PASS。实际Platform执行撤权与Payroll freeze/reverse两时序NOT RUN，不能关闭整个0184。

### Step 9 Completed — IMPLEMENTATION GREEN

Modified:

- frontend/src/modules/time/leave/components/LeaveCalendarPanel.vue
- frontend/tests/unit/LeaveCalendarPanel.spec.ts
- backend/app/Modules/Time/Http/Controllers/LeaveController.php
- backend/tests/Feature/Time/LeaveRequestAsOfTest.php
- docs/openapi/openapi.yaml
- frontend/src/generated/api.ts

Changes:

- computed cells响应requests和员工变化；无scope管理GET要求显式subject，复用resolver/isSelfOnly。保留scope=all、原日期算法/分页，同步既有OpenAPI和生成物。

Reason:

- 一次性cells会保留旧投影；管理命令不应回落到actor自身员工。

Verification:

- 最终Calendar3/3、LeaveWorkspace30/30，contracts/typecheck/lint/build PASS。原0215/2–3manager前置BLOCKED，余额/考勤/工资原闭环未完成；局部GREEN不等同原0171余额验收。

### Step 10 Completed — EXECUTION COMPLETE / ACCEPTANCE NOT_ACCEPTED

Modified:

- backend/tests/Feature/Talent/TrainingLifecycleTest.php
- frontend/tests/e2e/real/full-audit-defect-closure.spec.ts
- docs/testing/后台管理系统全量测试与缺陷审计报告.md
- docs/testing/evidence/audit-remediation-20261229/defect-disposition.json
- docs/testing/evidence/r34-implementation-20261229/

Changes:

- 真正空COMPLETED/CANCELLED场次owner测试验证新报名409、零新报名/签到/成功审计及历史replay；真实spec运行57原recipe＋3回归。保存API/DB/native、37MCP事件、16DOM/截图、角色/详情、处置和清理；历史仅追加当前层。

Reason:

- 旧非空fixture不证明终态空场次；route/门禁或mock不代替实际产品证据。

Verification:

- Training21/21 / 289 assertions、Pint/PHPStan exit0（focused:76–81）。最终native attempt e90059ad-3407-4be3-be03-77248c80f244 exit1，60=20P/22F/17B/1NR，provenance valid/errors0/drift0但accepted=false；原52IDs=14P/22F/15B/1NR。MCP60=9P/2F/4B/45NR，六详情正例有、完整独立维度仅合同；Coding/证据记录完成，全体验收NOT_ACCEPTED。

## Final Verification Record

### Source and final gates

- Branch codex/r34-implementation，HEAD 312856386d41e0ca608d5ee3ae073300760adf0d；旧部署仍02b09f7eb093b8a26670f8ef460eec6dfe8e4482。无commit/push/merge/deploy。
- 2441 source fingerprint：533bb9e7e942c29b32c103580710f82700745ee1a2b5cb1e81d240c20617ada2；spec SHA256：ce509089bfb988cd6de671a7d3ab8ab73ee7401a49426beb5611aef09b19cfe4。gate/native共用acceptance group r34-23f8fa09-fa39-475b-9df9-f3c803b15100；source drift=[]。
- pnpm gate:all run0c4f21be9fca48498da58cb873f5a3de，2026-12-29T23:58:16Z至2026-12-30T00:22:25Z，exit0，22/22 PASS，accepted=true。gate-all.log SHA256 54b62907072cb70f0f604ce1b7c6687843d4b46b2c2fa5bb438b0d00fa6e38d8。
- PHPUnit3827 total / 3820 passed / 7 skipped / 0 failures / 87147 assertions；Vitest154 files / 1673 tests；PHPStan errors0；typecheck/lint/build/contracts/arch/capability及产品门禁全部PASS。7 skipped保留，Step8专用MySQL六case另有真实skips0证据。源码冻结后仅同步文档，不重复运行24分钟门禁。

### Verification checklist final status

| 检查 | 当前结果 | 实际证据 / 边界 |
| --- | --- | --- |
| BUG0233及六组修复 | PASS / FIXED_CANDIDATE | 同源22/22；旧部署未更新 |
| 公告发布、IAM固定预设、Time fake、契约与合同架构 | PASS | 完整PHPUnit/arch/contracts；真实权限缺失另列 |
| 福利窗口 | PASS | 正确RED后13/13 GREEN，前驱/审计零写边界 |
| 真实RR防重、三入口锁等待及不同plan | PASS | 6/6 / 210 assertions / skips0 / errors0 / failures0 |
| 实际Platform预览/commit及执行撤权 | NOT RUN | owner测试不替代真实平台执行 |
| 工资个人/单位一次及freeze→reverse/reverse→freeze | NOT RUN | 原0184前置失败，不关闭整个编号 |
| 日历响应性和管理显式subject | PASS | Calendar3/3，Workspace30/30，既有GET契约同步 |
| 原余额/考勤/工资及0215分支 | BLOCKED / NOT RUN | 原真实manager/leave/travel前置欠缺 |
| 培训真正空终态owner回归 | PASS | Training21/21；产品源码未改 |
| 培训原考试/签到/报名MCP | BLOCKED | actor74只有UI read，active对照也无入口 |
| 原57recipes/52IDs自动验收 | NOT_ACCEPTED | 57=17P/22F/17B/1NR；52=14P/22F/15B/1NR，非关闭数 |
| 60recipes MCP | NOT_ACCEPTED | 37事件；9P/2F/4B/45NR，不以局部操作关闭 |
| 六关联详情矩阵 | PARTIAL | 六正例；合同scope/UI/cap/field齐，工资真实非成员403；其他维度缺失 |
| 0230四原页及关联维度 | PARTIAL | 101四页、104–107各noUI、108四页noCap；seed9MCP/旧零HTTP NOT RUN |
| 0231布局 | PASS | 4视口×2pending×前后=16DOM/截图，两类相交全false |
| 0225附加服务端422 / 1920额外focus-scroll | NOT RUN | 三其他视口实做focus-scroll、错误contained且static；CLOSED保留 |
| 过期公告 / 再次催阅 | PASS / NOT RUN | 自然过期安全占位、未读0、链接不可见；催阅MCP未做 |
| 消息未读筛选 / 全部标读 | PASS / FAIL | 2valid正确；漏key真实422、未读仍2，范围外helper未修改 |
| 官方业务/100身份/会话/owned infra清理 | PASS | active用户/绑定/case/trip/link/leave/delegation/DRAFT run、sessions及3类Docker资源均0 |
| 原230登记保全 | PASS | 原JSON投影hash57c62df25d449030cea32fa5449234ed63a89e4fdecbfb2ea2a5c346c9fc3307一致，只追加current |
| 最终source/hash/JSON/ref/工作区保全 | PASS | 2441 source/spec/gate日志无漂移；23JSON/531引用/138Tracking齐；64原文件保全、签名脱敏 |

### Root findings and remaining risks

- 门禁本质原因是测试feature/object授权、真实pending任务、批准UI和compiled契约期望不同步，以及controller事务职责与类型识别错误；未增加授权旁路。福利深层原因是RR旧快照和版本链锁范围不一致，现有owner锁序与locking current read处理该竞态，没有通用锁框架。
- BUG0013的owner主管事实、批准请假和余额成功，但实际MCP重新打开任职页无主管标签，FAIL保留。原22 FAIL含夹具/执行失败、未就绪locator、字段/类型/sourceHash/分页文案差异，不能视为22个确认产品缺陷。0213父assignment字段及0215 sourceHash差异未闭合，不能用合同P1/P2对照代替。
- 真实通知偏差：NotificationsPage单条/bulk→platform/api/notifications.ts resourcePost(path,{})未传key；独立resourceClient没有另一http.ts实例的自动拦截器。受守卫route由Platform/Http/Middleware/IdempotentCommand先422，owner未调用。最小后续范围为frontend/src/modules/platform/api/notifications.ts与frontend/tests/unit/NotificationFactsBoundary.spec.ts，本轮§2.4外，修复/复测NOT RUN，不修改共享client或middleware。
- BUG0212实际MCP范围内附件2下载51B，SHA2566c542c7e6bd4291d4f0608e6db20b663b83926cc2304a5beac685f1ffed3e7cf；范围外employee74真实404且无filename/入口。原未过期签名API负例独立保留，本次MCP时旧签名过期不替代其证明。
- 0230/0231旧部署不复现与candidate分层；旧部署第四页缺夹具限制保留。0225保持CLOSED；0095/0102原不成立/不复现记录不动。没有声明52全部修复或已部署。
- 二阶影响：五种授权维度独立影响控件可达性，business capability不填补UI前置；decision/effect/展示/历史分开，重试成功不删除FAILED。三阶维护：复用owner/Contracts/resolver；契约与测试一起移动，保留历史与失败证据，不增加架构层或改工资算法。

### Cleanup and delivered state

- exact project audit-r34-54b420245997：先manifest和真实requester核归属。case16是原executor创建第二trip后早return的derived owned链，不是原manifest显式条目。leave3 revoke200、run1 cancel200、case16 withdraw200、trip1 cancel200；委托principal81先403后既有合法case-admin1 DELETE200。trip2 cancel409因为withdraw已使其CANCELLED，无active残留。
- manifest owned users9–108共100个fresh版本读后clear/disable均200；最初12次漏reason422零写完整保留为resolved。种子1–8 ACTIVE，seed5空bindings及IDENTITY employment2链接保持。未知账号不处理。
- 15个既有context先失效/GETme401，最后installer logout200并GETme401；server active sessions0，16个MCP tab关闭。保留case30/effect12 FAILED、attempts5/escalation1及过去失败、决策、审计、账本/快照，记录后按获批协议释放专用合成DB卷。
- 先核7容器/4卷/1网络exact project labels，Compose down --volumes --remove-orphans exit0，复核containers/volumes/networks均[]。cleanup PASS不覆盖native exit1 / accepted=false；旧23:30清理为prior history。
- 当前交付138文件追踪、10步日志、22/22 gate及分层MCP/角色/处置/cleanup；历史整体验收NOT_ACCEPTED，欠缺条件明确保留。
- 自动审批拒绝补充contention诊断，理由“flagged for possible cybersecurity risk”；该诊断NOT RUN，未换名绕过重试。接受RED和六case GREEN保持有效。

## Final Integrity and Self Review — COMPLETED

- 源码范围自检：实际20 Modify＋2 Add均在批准§2.4；Notification helper/共享client/middleware未改。没有新架构/迁移/工资算法，也没有提交、合并、推送或部署。
- 来源自检：2441源文件SHA256全部一致、spec与最终gate日志hash一致，HEAD/branch不变；原66文件只有允许的计划/报告更新，其余64原hash保全。
- 文件自检：23个当前证据JSON及旧230登记解析成功；531个唯一证据引用存在；138Tracking全部文件存在、无遗漏；4个.log由既有gitignore保持本地，不强制提交。10个数字Step日志完整，原模板N不计步骤。
- 脱敏自检：122文本文件扫描无凭据/签名值、无扫描错误；两处0212原签名（manifest及focused）改为REDACTED并保留原文件/URL hash，原未过期/同URL/zeroAudit布尔与下载SHA不改；gate-all.log及源码不变。
- 历史自检：230旧字段投影hash一致；报告新增区之后旧R34/全部历史文本逐字保留。旧报告行号继续代表原历史快照，不误当当前新行号。
- 独立审校：IAM/gate与Payroll/benefits/training两路只读复核未发现剩余明确错误；已纠正工资工作台page_code=payroll、已实测FAIL与修复后复测NOT RUN的重复文案。
- 原成功标准自检：计划范围内实现和最终gate通过；真实工资/导入、部分MCP/原52验收未完成，原目标不被改写。BUG0233仅FIXED_CANDIDATE；历史整体NOT_ACCEPTED，未声称满足全部原成功标准。
- 最终证据：docs/testing/evidence/r34-implementation-20261229/defect-disposition-current.json.final_integrity；当前run、MCP、role matrix与cleanup各自独立留证。
