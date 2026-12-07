# FactoryHR 核心业务工作流与自动化测试覆盖静态盘点

> 审计日期：2026-12-07（Asia/Singapore）  
> 审计基线：`main@770d945cb8ba82ae6e72ca45af9ba09d20060177`（审计时工作树有一个未跟踪的部署证据目录）  
> 审计方式：只读静态审阅文档、实现代码、后端/前端测试与已有签核/日志；**本次审计未执行业务代码、未修改业务代码，也未把“存在测试文件”当作“测试已通过”。**
>
> 本文件把证据分成四层，后续表格统一使用：
>
> | 等级 | 含义 |
> |---|---|
> | E0 | 只有文档/计划声明，未找到对应自动化资产或执行记录 |
> | E1 | 找到源码级自动化测试资产；本次静态审计只确认“测试写了什么”，不确认它当前能通过 |
> | E2 | 找到近期可追溯的测试执行记录/签核（SQLite/内存库也算），但未必是当前 HEAD |
> | E3 | 找到真实浏览器或真实 MySQL/部署环境的执行证据；仍须区分历史提交、模拟环境与生产环境 |

## 0. 结论摘要

1. **流程口径：12 个模块级核心闭环（W01–W12）**，对应用户指定的入转调离、合同、请假、加班、差旅、考勤关闭、薪酬运行、招聘、培训、绩效、通知/公告、权限。模块内部的子流程不另拆成第 13、14 个“模块”，以免口径漂移。
2. **测试文件口径：631 个可识别测试规格文件**：后端 `460` 个 `*Test.php`，前端 `171` 个 `*.spec.ts`。目录内全部文件数分别为 `524`（另有 fixture/support）和 `174`（另有 setup/support）。
3. **源码级覆盖不弱，但不能据此宣称当前全绿**：后端的主要领域（Lifecycle、Time、Payroll、Talent、Engagement、IAM）都有大量单元/功能/集成/契约测试；前端单元测试覆盖面也较广。最新部署证据明确显示 **前端单元 142 文件/1103 测试 PASS**、页面业务权限 API 24 测试/205 断言 PASS，但**没有当前 HEAD 的后端全量通过记录**。
4. **执行证据明显弱于资产数量**：`frontend/tests/e2e/real` 有 27 个真实栈规格；其中 22 个在缺少 `HRMS_DEMO_PASSWORD`/`DEMO_SEED_PASSWORD` 时显式 skip，另外 5 个依赖 `V27_IAM_BROWSER_*` 或真实 fixture 环境、缺前置时会报错/阻塞。最近一次部署证据只覆盖登录、导航、仪表盘与页面业务权限创建/刷新，不足以证明各模块的完整 UI 闭环。
5. **当前最值得先补的未闭环点**：
   - 考勤月结的“普通重算”API 只返回 `202 accepted`，控制器未调用 `AttendanceCalculator`、未投递队列任务；OpenAPI 却声明“Queue recalculation”。这是静态可确认的**未完成闭环**。
   - 绩效申诉虽创建 Workflow Case，但模板使用 `workflow.noop`，没有效果处理器把申诉/复核从 `OPEN/APPEALED` 收口；目前只证明“能发起申诉”，未证明“申诉有业务结论”。
   - 离职流程代码读取假期余额并调用导出取消端口，但测试没有断言余额快照被附着到证据；导出取消当前是 `NullExportTaskCanceller`，属于明确的集成占位。
   - Overtime、Travel、Training、Recruitment、Payroll、Contract 等模块有较强后端闭环测试，但缺少当前可执行的真实浏览器“发起→审批→生效→下游断言”闭环；现有真实 E2E 多数是读取、草稿或界面校验。
   - 当前 HEAD 仍没有一次完整的 `pnpm gate:all`、后端全量 PHPUnit、完整真实 Playwright、完整 MySQL 并发矩阵或生产发布证据。
6. **生产状态**：最新发布清单仍是 **NO-GO/BLOCKED**；V2.7 的 scoped PASS 不等于生产发布通过。V2.5 的 GO 是历史提交 `2fe5963d` 上的历史结论，不可直接覆盖当前 HEAD。

---

## 1. 文档声明、测试资产与执行证据

### 1.1 指定文档声明

- [`docs/06-workflows.md`](../06-workflows.md) 规定通用 **Case → Decision → Effect**：申请状态与生效状态分离、Decision 只追加、Effect 幂等/可重试、模板版本快照、审批人解析失败即拒绝提交。
- [`docs/07-business-rules.md`](../07-business-rules.md) 规定工资计算顺序、金额整数分、工资批次状态、请假账本、任职/合同有效区间、离职检查清单、招聘/绩效/培训红线等。
- [`docs/09-test-acceptance.md`](../09-test-acceptance.md) 给出测试金字塔、命令、门禁、缺陷等级、历史计数和明确未完成项。注意：该文件的 `722 tests / 35,728 assertions` 等是 **V1.0 历史计数**，不是当前 HEAD 的测试结果。

### 1.2 当前测试文件盘点

| 范围 | 原始文件数 | 可识别测试规格 | 细分 |
|---|---:|---:|---|
| 后端 `backend/tests` | 524 | 460 `*Test.php` | Feature 338、Unit 78、Contract 17、Integration 17、Architecture 9、Support/MySQL 1 |
| 前端 `frontend/tests` | 174 | 171 `*.spec.ts` | Unit 142、真实 E2E 27、Mock E2E 2；另有 auth setup/support 3 个非 spec 文件 |
| **合计** | **698** | **631** | 后端 460 + 前端 171 |

说明：

- 后端 `phpunit.xml` 配置的五个 suite 是 Unit/Feature/Contract/Integration/Architecture；`Support/MySql84/MySql84ConnectionTest.php` 属于环境支撑测试，不在这些目录里。
- 前端真实 E2E 中包含一个以 `.temp.spec.ts` 命名的已跟踪规格（`v27-published-escape-matrix.temp.spec.ts`），因此“稳定命名”的真实规格为 26 个；原始统计仍按 27 个 spec 计。
- 所有数字均来自文件系统静态统计，不等同于测试用例数/断言数；测试用例数会随数据提供器、循环和 skip 条件变化，本文不重算。

### 1.3 最近可引用的执行证据（不是本次执行）

| 证据 | 结果 | 边界 |
|---|---|---|
| [`docs/implementation/v25/21-final-acceptance.md`](../implementation/v25/21-final-acceptance.md) | 1922 tests / 62,675 assertions、60/60 clean 与 60/60 upgrade 真实浏览器、`gate:all` 22/22 | 历史提交 `2fe5963d`；后续审计已发现新缺陷，不能代表 `770d945c` |
| [`docs/implementation/v27/acceptance-audit-remediation-signoff.md`](../implementation/v27/acceptance-audit-remediation-signoff.md) | 多项审计缺陷 PASS；后端聚焦 152 tests；真实浏览器 scoped 流程有证据 | 同时记录后端全量 `2290 passed / 102 failed / 28 errors`、前端全量曾 `920 passed / 16 failed`；生产发布/`gate:all`/MySQL 矩阵 NOT RUN |
| [`docs/implementation/v27/notice-lifecycle-signoff.md`](../implementation/v27/notice-lifecycle-signoff.md) | notice 专项修复与真实浏览器生命周期 3/3；后端 notice/IAM 167 tests / 17,001 assertions | 真实浏览器使用 SQLite-shaped local app；MySQL RR/锁、全量 `gate:all` NOT RUN |
| [`evidence/deploy-main-770d945c-20261207T041205Z/verification-summary.txt`](../../evidence/deploy-main-770d945c-20261207T041205Z/verification-summary.txt) | 前端单元 142 文件/1103 tests PASS；页面业务权限后端 24 tests/205 assertions PASS；真实浏览器登录、导航、页面权限 PASS | 这是本地 fresh-install + Compose 证据，不是生产；同时有 1 个 `demo:verify` FAIL、一次 dashboard 并发重建 MySQL 死锁重试 |
| [`evidence/deploy-main-770d945c-20261207T041205Z/browser-page-permission-verification.json`](../../evidence/deploy-main-770d945c-20261207T041205Z/browser-page-permission-verification.json) | `pass=true`；空权限创建不发 PUT、保存后与刷新后可见、清理成功 | 只覆盖页面业务权限 UI，不覆盖其它业务模块 |
| [`docs/superpowers/plans/2026-12-06-v27-role-scope-ownership-remediation-implementation-plan.md`](../superpowers/plans/2026-12-06-v27-role-scope-ownership-remediation-implementation-plan.md) | IAM 定向测试、类型检查、构建等 PASS | 后端全量 `2540 tests / 37 errors / 108 failures`；MySQL 8.4 集成 BLOCKED；真实浏览器几何 NOT RUN |
| [`docs/implementation/v27/release-checklist.md`](../implementation/v27/release-checklist.md) | scoped IAM 合成验收 PASS；发布清单 `NO-GO / BLOCKED` | R08、E01–E32、21 模块矩阵、全量 Playwright、`gate:all` 均 NOT RUN |

### 1.4 证据纪律

- **E1 不能升级为 PASS。** 一个文件里有断言，只说明覆盖意图；不说明当前环境真的执行过。
- **历史 PASS 不能自动外推。** V2.5 的 60/60、V2.5 final GO、V2.6/V2.7 scoped signoff 都绑定各自提交和环境。
- **SKIP 不是通过。** 真实 E2E 缺密码时 skip 是诚实的保护措施，但不能计入执行覆盖。
- **SQLite 通过不是 MySQL 并发证明。** 需要显式记录 MySQL 8.4、隔离库、锁等待/死锁重试证据。
- **UI 单测通过不是浏览器闭环。** 特别是导入、弹窗、审批、刷新回显、会话撤权等场景。

---

## 2. 通用审批引擎：Case–Decision–Effect

### 2.1 实际状态机

代码中的 Case 状态迁移见 [`WorkflowStateMachine.php`](../../backend/app/Modules/Workflow/Domain/WorkflowStateMachine.php)：

```text
DRAFT      -> SUBMITTED | WITHDRAWN | CANCELLED
SUBMITTED  -> IN_REVIEW | APPROVED | REJECTED | WITHDRAWN | CANCELLED
IN_REVIEW  -> APPROVED | REJECTED | WITHDRAWN | CANCELLED
APPROVED   -> CANCELLED
REJECTED / WITHDRAWN / CANCELLED -> 终态
```

Effect 实际状态：`SCHEDULED → APPLIED / FAILED / REVERSED`；Case 上的投影另有 `NONE/PENDING/PARTIAL`。`APPROVED` 不等于 `APPLIED`，这是代码和测试都坚持的双状态语义。

### 2.2 关键前置、权限与影响面

| 项目 | 实际约束 |
|---|---|
| 角色 | 申请人/审批人/抄送人；审批人可由 `USER`、`MANAGER_OF_SUBJECT`、`ORG_HEAD`、`ROLE`、`CASE_MEMBER` 解析 |
| 关联能力 | `workflow.case.read`、`workflow.case.create`、`workflow.case.decide`、`workflow.case.admin`、`workflow.template.manage` |
| 内置角色 | `HR_ADMIN`、`HR_SPECIALIST`、`LINE_MANAGER`、`RECRUITER`（仅部分审批权限）；`workflow.case.admin` 未见普通模板授权，主要由管理员/受控运维使用 |
| 写约束 | 所有写接口要求认证、CSRF（对应路由组）和 `Idempotency-Key`；决定不可变、Effect 唯一业务键、失败可重试、重试次数有上限 |
| 终端 | 审批通过后仍需 Effect；失败 Effect 保留 APPROVED application status，可重试；外部 Effect 走 outbox |
| 下游影响 | Lifecycle、People、Payroll、Time、Talent、Engagement、IAM 撤权/会话、审计与 outbox |

### 2.3 文档声明与实现证据的差异（重要）

| 文档声明 | 代码/测试证据 | 静态判断 |
|---|---|---|
| `docs/06` 图示 `RETURN -> DRAFT` | [`DecisionService.php`](../../backend/app/Modules/Workflow/Services/DecisionService.php) 中 `RETURN` 实际把 Case 置为 `SUBMITTED`，并取消当前 Instance；`CaseService` 允许 returned case 重新提交 | **文档与实现不一致**；现有测试只断言 RETURN Decision 被追加，未断言 Case 最终状态 |
| `docs/06` 的 Effect 状态没有 `PARTIAL` | [`CaseEffectStatus.php`](../../backend/app/Modules/Workflow/Enums/CaseEffectStatus.php) 定义了 `PARTIAL` | 文档遗漏，非必然缺陷；但应在履约规则中明确 |
| `docs/06` 声称 Talent 已注册“Offer 接受、绩效申诉、培训报名”副作用 | [`TalentServiceProvider.php`](../../backend/app/Modules/Talent/Providers/TalentServiceProvider.php) 实际只注册 `talent.requisition.approve`、`talent.offer.approve`；绩效申诉模板使用 `workflow.noop`；未找到 training effect handler | **文档高估实现**；Offer 接受/培训报名目前是直接领域命令，不是 Workflow 副作用 |
| `docs/06` 写 `workflow.leave.reserve` 为真正账本操作 | Workflow 默认注册 `workflow.leave.reserve`（no-op 类）；Time 实际效果为 `time.leave.apply`、`time.leave.reverse`、`time.leave.pending.release` | 名称和真实副作用边界需要分清；真实账本测试在 Time effect tests 中 |
| `docs/07` 将工资运行描述为 `PUBLISHED -> PAID -> CLOSED` 单向 | [`PayrollStateMachine.php`](../../backend/app/Modules/Payroll/Services/PayrollStateMachine.php) 允许 `APPROVED -> PUBLISHED` 或 `APPROVED -> PAID`，发布与付款登记相互独立；`close` 要求 payslip 已发布且 disbursement 已登记 | 实现比文档更灵活；应按实际状态机和测试断言核对文档 |
| `docs/07` 工资状态列表未列 `CALCULATED_WITH_BLOCKERS` | [`PayrollRunStatus.php`](../../backend/app/Modules/Payroll/Enums/PayrollRunStatus.php) 含该状态，且状态机/计算服务支持 | 文档遗漏；需要补进状态表与负测矩阵 |
| `docs/07` 说请假的 brief POST aliases 与正式路由共享 controller | [`routes/api.php`](../../backend/routes/api.php) 的 `POST /v1/leave/requests`、`POST /v1/leave/requests/{caseId}/cancel` 已指向 retired alias，实际返回 `410 LEGACY_WRITE_RETIRED`；只有 GET alias 仍可用 | 文档过期；前端/契约必须以正式 `/v1/time/leave/...` 为唯一写路径 |

---

## 3. 模块级核心状态机与完整闭环

### W01 人员入转调离（Lifecycle）

**实际状态机**

- Case/Effect：遵循第 2 节的通用状态机。
- Lifecycle 领域意图：`DRAFT -> EFFECTIVE | FAILED`。
- 检查清单：`PENDING -> DONE | WAIVED`；`WAIVED` 必须有非空原因。
- 任职/异动事实：`PROBATION -> ACTIVE`；终止为 `TERMINATED`；任职、Assignment、Terms 均采用半开区间 `[valid_from, valid_to)`，历史追加而不是覆盖。
- 实际 effect 类型：`lifecycle.onboarding`、`lifecycle.probation_confirm`、`lifecycle.assignment_change`、`lifecycle.terms_change`、`lifecycle.offboard`、`lifecycle.contract_renew`、`lifecycle.rehire`。

**完整闭环**

1. **入职**：保存 DRAFT Case → submit/assign → 审批 → Effect APPLIED → 创建 Person、Employment、主 Assignment、Terms、DRAFT Contract、DRAFT Compensation；无薪酬时标记 `PENDING` 而不是造零薪；生成入职清单。
2. **转正**：当前任职必须为 `PROBATION`，有效日期在配置窗口内；审批后 `ACTIVE`。
3. **调动/借调**：审批后追加新 Assignment；未来生效日不改变今日 as-of 视图；借调为并行 Assignment，返回主岗有显式结束区间。
4. **薪酬/条款变更**：审批后追加新 `employment_terms` 版本；金额为整数 minor units；旧版本只读。
5. **离职**：所有 required 清单必须 `DONE/WAIVED`；Effect 同一事务终止任职/Assignment、撤销 IAM 会话、递增 `auth_version`、撤销 Workflow delegation、读取假期余额、调用导出取消端口、写 EFFECTIVE/outbox。
6. **返聘**：前任职必须已终止；创建新 Employment，旧 Employment 保留；资历规则仅允许 `PRESERVE_ORIGINAL`/`REHIRE_DATE`。
7. **合同续签**：通过 `lifecycle.contract_renew`/`lifecycle.contract.manage` 进入 Terms/Document 版本链，与 W02 共用。

**关键前置**

- 安装/运行环境必须存在可解析审批人；没有 assignee 时提交事务回滚，返回可重试的 `409 WORKFLOW_ASSIGNEE_UNRESOLVED`（V2.7 S2-1/S2-2 已修复）。
- 调动目标组织/岗位必须存在、处于有效日期且隶属关系一致；返聘/调动/条款/离职都要求 Idempotency-Key。
- 离职不得部分生效；清单不完整 `CHECKLIST_INCOMPLETE`，不改变任何任职行。
- 未来生效采用 as-of 查询，禁止把未来变更回填到今天。

**权限角色**

- `lifecycle.case.read`、`lifecycle.onboarding.manage`、`lifecycle.probation.manage`、`lifecycle.transfer.manage`、`lifecycle.terms.manage`、`lifecycle.offboard.manage`、`lifecycle.contract.manage`、`lifecycle.rehire.manage`、`lifecycle.checklist.manage`、`lifecycle.secondment.manage`。
- `HR_ADMIN`/`HR_SPECIALIST`：主要经办；`ONBOARDING_CLERK`：入职；`RECRUITER`：招聘转入职；`LINE_MANAGER`：试用转正/调动审批/直属下属；审批还必须持有 `workflow.case.decide` 的 CASE/MANAGED 锚点。
- 管理 actor 与员工 subject 分离：不能把当前登录人的任职默认为业务主体。

**影响模块**：Workflow、People、Payroll（compensation draft / terms）、IAM（会话和角色引用）、Time（leave balances）、Reporting、Audit/Outbox。

**自动化映射（源码级）**

- 后端：`backend/tests/Feature/Lifecycle/` 25 个测试类，`Feature/Install/InstallCommandTest.php`（首装普通经办人提交→HR 审批→转正），`Feature/People/EmployeeChangeRequestWorkflowTest.php`，`Integration/LifecycleToPeopleTest.php`、`LifecycleToIamTest.php`、`UatOnboardingToFirstPayrollPreparationTest.php`。
- 前端：`MovementWorkspace.spec.ts`、`movementDetail.spec.ts`、`EmployeeDetailPage.spec.ts`、`employeeChangeWorkflow.spec.ts`、`OnboardingCaseResponse.spec.ts`；真实 `movement-workspace.spec.ts`。

**缺口 / 待验证**

- 已提交的真实浏览器 `movement-workspace.spec.ts` 只覆盖“保存草稿/列表/时间线”；完整的审批→Effect→任职/薪酬下游闭环主要依赖后端 Feature 和 V2.7 的非当前 HEAD 浏览器证据。
- 离职测试断言了任职终止、Assignment 结束、会话撤销、delegation 撤销；**未断言 LeaveBalanceReader 返回的余额被写入离职证据**；导出取消明确是 no-op 集成 seam。
- `REHIRE_DATE` 只有单元规则测试，没有找到与领薪/任职 effect 的跨模块闭环测试。
- RETURN 后 Case 实际为 `SUBMITTED`，需要补断言；`docs/06` 的 `DRAFT` 说法必须修订或实现改回。
- 入职/转正/调动/条款/离职/返聘没有统一的真实浏览器子类型矩阵。

### W02 劳动合同

**实际状态机**

[`EmploymentContract.php`](../../backend/app/Modules/People/Models/EmploymentContract.php) 的状态集合：

```text
DRAFT / PENDING_EFFECTIVE / ACTIVE / EXPIRING / EXPIRED / RENEWED / TERMINATED / ARCHIVED
```

实际闭环以版本追加为核心：

- `DRAFT -> PENDING_EFFECTIVE/ACTIVE`（激活/生效日期）。
- `ACTIVE/EXPIRING -> RENEWED` 或 `TERMINATED`；`EXPIRED` 是业务日期派生的有效状态，可被 ledger 查询使用。
- 续签、修订、终止都追加 contract version；源合同保存 `renewed_by_id/previous_contract_id`，不覆盖旧字节。
- 软删除/恢复为 audited、可恢复的独立状态；默认 ledger 隐藏删除行。

**完整闭环**：Contract DRAFT → 激活/生效 → 到期/续签 → 修订/终止 → 版本历史；或 DRAFT → 软删除 → 恢复。入职创建的 DRAFT contract 与 Lifecycle contract renewal 共享版本账本。

**关键前置**

- Employment 与合同日期必须一致；同一 Employment 的有效合同期间不得重叠；续签源必须是 `ACTIVE/EXPIRING`，不能对已 `TERMINATED/RENEWED` 再操作。
- 合同号、日期、试用期、签署日需通过 422 字段校验；修订只允许 DRAFT 可改字段，active/expired 状态走专用 amend/terminate；所有写命令要求密钥。
- 到期/过期按公司业务日期而非浏览器时钟判定；合同模板有 `DRAFT/PUBLISHED/ARCHIVED` 版本。

**权限角色**

- `people.contract.read/manage/amend/terminate/delete/restore/export/template.manage`、`lifecycle.contract.manage`，以及读取员工/用工条款所需的 People 能力。
- `HR_ADMIN`、`HR_SPECIALIST` 主要经办；`PAYROLL_SPECIALIST`/`PAYROLL_APPROVER` 只读与工资相关的合同/条款。

**影响模块**：People、Lifecycle、Payroll（合同版本关联 compensation/scheme）、Reporting、Audit。

**自动化映射（源码级）**

- 后端：`ContractLifecycleTest`、`ContractVersionAppendTest`、`ContractAgreedTermsTest`、`ContractWorkspaceTest`、`ContractSoftDeleteTest`、`ContractLedgerFilterTest`、`Lifecycle/ContractRenewalTest`。
- 前端：`ContractWorkspace.spec.ts`、`contractLedgerFilter.spec.ts`；真实 `contract-workspace.spec.ts`。

**缺口 / 待验证**

- 真实浏览器只覆盖 ledger/日期校验/详情时间线/终止文案；没有当前可执行的“创建→激活→续签→终止”全链路浏览器证据。
- 到期后的自动业务动作（通知/终止/续签提醒）没有找到闭环测试；现有测试主要证明 ledger 派生与过滤。
- 合同模板发布和软删除恢复只有 Feature/Unit 证据，没有真实栈审批链或并发证据。

### W03 请假（Leave Ledger + Workflow）

**实际状态机**

- Workflow Case：通用 Case 状态机；申请提交时创建 `LEAVE_REQUEST` Case。
- 本地投影：`SUBMITTED -> APPROVED -> CANCELLED / REVOKED`；Ledger 追加 `RESERVE/CONSUME/RELEASE/REVERSE`。`CONSUMED` 被读取端兼容，但当前主要写入路径在批准时保留投影 `APPROVED`、账本追加 `CONSUME`。
- 余额恒等式：`GRANT +, RESERVE -, CONSUME -, RELEASE +, EXPIRE -, ADJUST ±, REVERSE ±`；`available` 必须由唯一 `LeaveEquation` 计算。
- 取消/撤销：pending 取消追加 RELEASE 并 withdraw Case；已批准/已消费撤销追加 REVERSE，且必须先通过 PayrollFreezeGuard。

**完整闭环**：发布假别/政策 → 预览（工作日本位、余额、冲突、扣减）→ 提交（RESERVE）→ 审批 → CONSUME → 关闭考勤月 → 生成工资事实；或 pending 取消 → RELEASE；或已批准撤销 → REVERSE + 重算/重开期间。

**关键前置**

- 必须存在已发布、有效日期覆盖申请的 leave policy；未发布/未解析失败关闭。
- 余额、负余额策略、重叠（同 employment/type、SUBMITTED/APPROVED）、工作日历和标准日均由服务端计算。
- 管理端必须显式选择 subject；`time.leave.request.on-behalf` 与 actor 分离；SELF/管理对象越界返回 404。
- 关闭月份冻结后不得批准/撤销/消费；`ledger:reconcile --as-of` 退出码 0/1/2 有明确含义。

**权限角色**

- `time.leave.read`、`time.leave.request`、`time.leave.request.cancel`、`time.leave.request.on-behalf`、`time.leave.ledger.read`、`time.leave.type.manage`、`time.leave.policy.read/manage`、`time.leave.admin`、`workflow.case.decide`。
- `HR_ADMIN`/`HR_SPECIALIST`/`ATTENDANCE_SPECIALIST`；`LINE_MANAGER` 可看/审直属下属；自服务业务授权必须遵守仓库“无员工自助门户”的边界。

**影响模块**：Workflow、Time 账本/余额、Attendance 月结、Payroll 工资事实、Reporting、Audit、通知（如果配置）。

**自动化映射（源码级）**

- 后端：`Feature/Time/LeaveLedgerBalanceTest.php`、`LeaveConcurrencyTest.php`、`LeavePolicyAndOnBehalfTest.php`、`LeaveRevokeFreezeTest.php`、`LeaveWorkflowEffectTest.php`、`ReversalTest.php`、`Http/TimeEndpointsTest.php`、`TimeWorkflowIntegrationTest.php`、`Unit/Time/LeaveEquationTest.php`、`Feature/Time/Console/LedgerReconcileCommandTest.php`。
- 前端：`LeaveWorkspace.spec.ts`、`leaveWorkspaceTabs.spec.ts`；真实 `time-managed-subjects.spec.ts` 只覆盖管理主体读取、on-behalf 新建与重放。

**缺口 / 待验证**

- 真实浏览器没有覆盖“提交→审批→CONSUME→取消/撤销→下游工资/月结”的完整闭环；只有 on-behalf 发起和重放。
- brief POST alias 已变成 410，文档与测试名（`test_brief_leave_alias_routes_are_company_scoped`）只验证 GET，容易让读者误以为写 alias 仍可用。
- 跨月/已关闭月份的撤销虽有时间事实测试，但真实 MySQL 行锁与并发审批仍需补 E3。

### W04 加班（Overtime）

**实际状态机**

```text
SUBMITTED -> APPROVED / REJECTED
APPROVED  -> CONFIRMED
CONFIRMED -> settlement = PAY | TIMEOFF（每种只能一次）
SUBMITTED -> CANCELLED
```

加班政策版本为 `DRAFT/PUBLISHED/RETIRED` 的 effective-dated 版本；申请记录“申报分钟”，确认记录“确认分钟”，二者分列存储。

**完整闭环**：有效政策 → 申请 Case → 经理审批 → `CONFIRMED` 生成加班记录/结算依据 → 选择 `PAY`（生成工资事实）或 `TIMEOFF`（写假期账户）→ 关闭月结 → 工资或假期余额变化；已冻结月份不得 PAY 结算。

**关键前置**

- 同 employment 同日仅一条申请；申请必须有有效 company policy；审批人必须有 workflow decide；确认必须在 APPROVED 后且只能一次。
- PAY/TIMEOFF 结算互斥、每种幂等；目标月份已关闭只允许转入调休（按业务规则）；所有写命令要求 Idempotency-Key。

**权限角色**

- `time.overtime.read/request/manage/confirm/settle`、`workflow.case.decide`。
- `LINE_MANAGER` 可请求/确认下属；`ATTENDANCE_SPECIALIST` 可管理/确认；`PAYROLL_SPECIALIST` 可结算；`HR_ADMIN/HR_SPECIALIST` 可管理。

**影响模块**：Workflow、Time（加班事实/月结）、Payroll（PAY 工资事实）、Leave（TIMEOFF 账本）、Audit、Reporting。

**自动化映射（源码级）**

- 后端：`OvertimeRequestTest`、`OvertimePolicyVersionTest`、`OvertimePolicyMigrationTest`、`OvertimeSettlementTest`、`OvertimeFrozenPeriodTest`、`Unit/Time/...`；`TimeFactVersionTest` 对 PAY/TIMEOFF 进入工资事实有覆盖。
- 前端：`OvertimeTravelWorkspace.spec.ts`、`OvertimeWorkspaceTabs.spec.ts`；真实 `time-managed-subjects.spec.ts` 只读。

**缺口 / 待验证**

- 没有真实浏览器“申请→审批→确认→PAY/TIMEOFF→下游断言”闭环。
- 申请/审批/确认/结算均有后端测试，但真实 MySQL 行锁、跨模块冻结读与 outbox/工资事实并发仍是 E2。
- `docs/07` 对时间冻结的表述较抽象，需把“关账后 PAY 拒绝、TIMEOFF 可转”的例外固化在验收矩阵。

### W05 差旅（Travel）

**实际状态机**

`BusinessTripRecord`：

```text
DRAFT / PENDING_APPROVAL / APPROVED / REJECTED / CANCELLED / COMPLETED
```

实际创建写为 `PENDING_APPROVAL`；变更请求：`PENDING -> APPROVED / REJECTED / CANCELLED`；费用：必须关联 `APPROVED` trip 与 `APPROVED` Workflow Case，费用是报销 claim，不执行银行付款。

**完整闭环**：创建出差申请 → Workflow 审批 → 生成 attendance link/日历事实 → 变更申请（一次 pending、审批后替换或拒绝）→ 费用 claim → 关闭月结时进入工资/考勤事实；取消/完成保留 provenance。

**关键前置**

- 必须有明确 subject、日期/城市/预计费用（整数分）、政策版本；重叠 trip/approved overtime/recorded attendance 冲突拒绝。
- 审批需要 `time.travel.approve` + MANAGED 锚点，且路由要求 MFA enrolled；修改需要请求能力；费用录入需要 expense manage；费用/政策写均有幂等。
- 直接改 status 不得替代 Workflow Case；测试 `TravelPolicyExpenseTest::test_approval_uses_the_workflow_case_and_a_direct_status_flip_is_not_enough`。

**权限角色**

- `time.travel.read/request/approve/expense/expense.manage`、`time.travel.policy.read/manage`、`workflow.case.decide`。
- `LINE_MANAGER`/`HR_SPECIALIST`/`ATTENDANCE_SPECIALIST` 审批/经办；`HR_ADMIN` 政策管理；员工通过管理端 subject 选择，不依赖自助门户。

**影响模块**：Workflow、Time（attendance link、月结）、Payroll（旅行/费用事实）、Reporting、Notification、Audit。

**自动化映射（源码级）**

- 后端：`TravelRequestTest`、`TravelRequestFilterTest`、`TravelChangeTest`、`TravelAttendanceLinkTest`、`TravelPolicyExpenseTest`、`TravelReportTest`、`TravelChangeAttendanceMigrationTest`；`TimeFactVersionTest` 覆盖 travel fact。
- 前端：`TravelWorkspace.spec.ts`、`OvertimeTravelWorkspace.spec.ts`、`travel` 相关 tab 测试；真实 `time-managed-subjects.spec.ts` 只读。

**缺口 / 待验证**

- 没有真实浏览器“创建→审批→变更→费用”闭环；前端单测覆盖 UI 和请求形状，不等于真实审批。
- 费用只作为 claim，报销支付/财务过账不在实现范围；不可把费用 claim 误认为已付款。
- capability audit 仍报告 `GET /v1/travel/reports/summary`、`POST /v1/travel/requests/{id}/change` 缺少 negative-test manifest 条目（测试代码虽有，但元数据未登记）。

### W06 考勤关闭（Attendance Closing / Time Fact Version）

**实际状态机**

- `AttendancePeriodClosure`：`OPEN`（没有记录/打开）→ `CLOSED` → `REOPENED`；重开后下一次关闭生成新的 fact version。
- `TimePayrollFactVersion`：`OPEN`/`CLOSING` → `CLOSED` → `REOPENED`；版本、source hash、precheck、exception count 不可改写。
- 关闭是 Time 操作事实到 Payroll 输入的边界；Payroll 只能读 `CLOSED` fact version。

**完整闭环**：采集/导入 punch → 计算 attendance_days → 修正/审批 → 月结预检（缺排班、未终态请假/加班、重叠、无政策等 blocker）→ close v1（锁月、生成 hash/rows）→ reopen（原因审计）→ 修正 → close v2 → Payroll 消费 closed fact。

**关键前置**

- 月结前必须处理所有 blocker；不得用 0 填充/猜测；同一 source/重叠事实被拒绝；同一员工同一业务日排班唯一。
- CLOSED 月对 punch、attendance、leave、overtime、travel 的所有事实写入 fail-closed；普通重算应 409。
- close/reopen 均要求 Idempotency-Key；reopen 需 `time.attendance.reopen` + 原因（5–500 字符）；重放必须返回相同 closure/fact version。

**权限角色**

- close/普通重算：`time.attendance.manage`；reopen：`time.attendance.reopen`；读列表：`time.attendance.read`；排班/规则/设备读取各自能力。
- `ATTENDANCE_SPECIALIST`、`HR_ADMIN`、`HR_SPECIALIST`；reopen 是更窄的高风险能力。

**影响模块**：Time、Payroll、Attendance、Leave/Overtime/Travel 事实、Reporting、Audit、Outbox/Period Lock。

**自动化映射（源码级）**

- 后端：`AttendanceClosingTest`、`AttendanceOperationsTest`、`TimeFactVersionTest`、`AttendanceCorrectionTest`、`AttendanceRecordFilterTest`、`Time/Http/...`、`Console/LedgerReconcileCommandTest`。
- 前端：`attendanceWorkspaceTabs.spec.ts` 只覆盖 closing tab 可见性/读取 mock；`AttendanceWorkspace.spec.ts` 覆盖更正、读状态，不覆盖 close/reopen 动作闭环。

**缺口 / 待验证（高优先级）**

- **静态发现：`POST /v1/time/attendance/recalculate` 不是实际重算。** [`AttendanceClosingController::recalculate()`](../../backend/app/Modules/Time/Http/Controllers/AttendanceClosingController.php) 只调用 `assertOpen()` 后返回 `202 accepted`；没有调用 `AttendanceCalculator::recalculate()`，也没有队列/命令分发。OpenAPI 却写 “Queue recalculation”。现有 `AttendanceClosingTest` 只验证关闭月返回 409，没有验证打开月真正重算。应补：调用后 attendance_days/source_hash/audit 变化、异步任务可观察、重复幂等。
- 前端 `AttendanceClosingPanel.vue` 有 close/reopen/recalculate 控件，但没有直接 Vitest 覆盖这些 POST；真实浏览器没有月结闭环。
- 月结后端强项集中在 SQLite Feature；真实 MySQL 锁、排他月锁、并发关闭/重开仍未见当前证据。
- OpenAPI 的 recalculate `month` pattern 写成 `^d{4}-d{2}$`（缺少反斜杠），与控制器 `^\d{4}-\d{2}$` 不一致；契约需修正。

### W07 薪酬运行（Payroll）

**实际状态机**

```text
DRAFT
  -> INPUT_LOCKED -> CALCULATED / CALCULATED_WITH_BLOCKERS
  -> REVIEWED -> APPROVED
  -> PUBLISHED | PAID（publish 与 disbursement 独立）
  -> CLOSED
DRAFT/INPUT_LOCKED/CALCULATED/CALCULATED_WITH_BLOCKERS/REVIEWED/APPROVED -> CANCELLED
CLOSED / CANCELLED -> 终态
```

另有两套正交状态：
- payslip publication：`UNPUBLISHED/... -> PUBLISHED`；
- disbursement：`NOT_REGISTERED -> REGISTERED`。
`CLOSED` 需要两者同时满足；`PAID` 不是银行清算指令，`mark-paid` 是登记状态。

**完整闭环**：创建批次 → 锁定输入（immutable snapshot/hash）→ 计算（整数分、法定参数版本、Time closed fact、People/Contract/Compensation）→ REVIEWED → APPROVED（Workflow `payroll.approval`）→ PUBLISHED → mark-paid → CLOSED → 导出/工资条通知；错误后 correction run（delta-only）或审批前 reopen。

**关键前置与 SoD**

- DRAFT 才能锁输入；锁定后只能从 INPUT_LOCKED 计算；计算 blocker 可产生 `CALCULATED_WITH_BLOCKERS`，不能进入 review。
- REVIEWED 才能 approve；preparer/reviewer/approver/publish/mark-paid 需要职责分离；测试覆盖“同一人持 prepare+approve 仍不能自批”。
- 发布/付款登记均要求 MFA step-up；关账需要 payslip + disbursement 双条件。
- correction 只能引用 PUBLISHED/PAID/CLOSED 原批次，按原快照 + YTD 生成 delta；原 run/line/receipt 不可改写。
- statutory TAX/SI/HF 必须有效版本；缺失 fail-closed；种子参数是 DEMO，不可当真实法定值。
- 导出仅在批准后可用，CSV BOM/hash/审计/字段白名单；PDF/银行清算/税务申报不在范围。

**权限角色**

- `payroll.run.read/prepare/correct/export`、`payroll.run.review/approve/publish/close/reopen`、`payroll.payslip.read`、`payroll.parameters.*`、`payroll.salary-adjustment.manage`、`payroll.export`。
- `PAYROLL_SPECIALIST`：准备、修正、导出；`PAYROLL_APPROVER`：review/approve/publish/close；`SYSTEM_ADMIN`：高风险 reopen/参数管理/超级权限；`PAYROLL_APPROVER` 不自动拥有 reopen。

**影响模块**：Time（closed facts/timeoff/overtime/travel）、People/Contracts、Compensation、Benefits、Talent（绩效奖金）、Engagement（工资条通知）、Reporting、Workflow、Audit/Outbox。

**自动化映射（源码级）**

- 后端：`Feature/Payroll/` 31 个测试类（run lifecycle、snapshot、correction、reopen、export、fields、SoD、approval workflow、benefits/performance/travel facts、commands），`Integration/Payroll/` 3 个跨模块测试，`Unit/Modules/Payroll/Domain/` 22 个计算/舍入/整数测试，`Integration/UatOnboardingToFirstPayrollPreparationTest.php`。
- 前端：`PayrollWorkspace.spec.ts`、`PayrollWorkspaceTabs.spec.ts`、`payrollDetail`、`payrollAllowedActions`、`payrollItemVersion`、`payrollRuleEditor`、`managementPayslips`、`performanceBonusMapping`；真实 `payroll-workspace.spec.ts`、`payroll-benefits-management.spec.ts`。

**已有执行的强项**

- `PayrollRunLifecycleTest` 有完整 DRAFT→…→CLOSED、非法迁移 409、published lines 不可变、snapshot 只追加、自批拒绝。
- `PayrollHttpLifecycleTest` 有 create→lock→calculate→review→approve→publish HTTP 流程。
- correction/YTD/export/reopen/参数缺失等后端测试较强；`PayrollAcceptanceSampleTest` 有精确金额样例。

**缺口 / 待验证**

- 真实浏览器只覆盖列表/详情/字段脱敏/已发布只读/导出，**没有创建→锁输入→计算→复核→批准→发布→付款登记→关闭的当前浏览器闭环**。
- 最新证据 `payroll_runs=0`；要证明完整运行必须准备真实方案/薪资/闭月 Time facts，而不是 UI mock。
- ≥2 个完整真实工资平行周期、真实旧系统导出、银行/税务 adapter、PDF 工资条、真实法定参数与财务/UAT 签字仍未完成。
- `workflow.payroll.publish` 名称容易误解：实际 `PayrollApprovalEffectService` 执行的是 `REVIEWED -> APPROVED`，不是正式 `PUBLISHED`；应统一命名/契约描述并补一条“名称与实际 transition”断言。
- `arch:test` 当前仍报告 Workflow 直接 import Payroll model 的模块边界违规，需在发布前修复/获准例外。

### W08 招聘（Recruitment）

**实际状态机**

- Requisition：`DRAFT / PENDING_APPROVAL / APPROVED / REJECTED / CLOSED / ON_HOLD`；未 APPROVED 不得发布 opening、不得创建/接受 offer。
- Candidate Application：`NEW -> SCREENING -> INTERVIEW -> OFFER -> OFFER_ACCEPTED -> CONVERTED`，任意活跃阶段可 `REJECTED`；终态不可回退。
- Offer：`DRAFT -> PENDING_APPROVAL -> APPROVED -> ACCEPTED / DECLINED / SUPERSEDED / WITHDRAWN`；`REJECTED` 终态。
- Requisition/Offer 审批分别为 `talent.requisition.approve`、`talent.offer.approve`。

**完整闭环**：招聘需求 DRAFT → Workflow 审批 → opening → candidate/application → 面试/评估 → Offer 审批 → ACCEPTED → 自动创建且仅创建一个 DRAFT Onboarding Case → Onboarding 审批/Effect → Employee/Employment → Payroll DRAFT Compensation → 候选人 `CONVERTED`。

**关键前置**

- Requisition 必须 APPROVED；offer 只有 APPROVED 才能 ACCEPT；接受后同一候选人只保留一个 accepted offer，其它 open offers supersede。
- 转换要求 accepted candidate + 唯一 employee_no + 显式 org_unit；不允许手工填 foreign-key ID。
- Candidate PII 加密/HMAC/审计脱敏；重复 candidate/application 和同一 onboarding 转换均幂等。
- 招聘需求关闭后拒绝新建申请/offer 或接受。

**权限角色**

- `recruitment.requisition.read/manage/export`、`candidate.read/manage/import/convert`、`interview.manage`、`evaluation.manage`、`offer.manage/accept`、`communication.manage`、`talent-pool.manage`、`lifecycle.onboarding.manage`、`workflow.case.*`。
- `RECRUITER` + `HR_ADMIN`；`LINE_MANAGER` 可看评估/面试；`HR_SPECIALIST` 可转换/入职。

**影响模块**：Workflow、Talent、Lifecycle、People、Payroll（compensation DRAFT）、Engagement/Notification、Reporting、Audit。

**自动化映射（源码级）**

- 后端：`Feature/Talent/RecruitmentWorkspaceTest.php`、`RecruitmentFunnelTest.php`、`CandidateApplicationTest.php`、`OfferOnboardingSinglePathTest.php`、`RecruitmentApplicationStageGuardTest.php`、`RecruitmentClosureContractTest.php`、`Feature/Lifecycle/RecruitmentToHireTest.php`、`OfferIdempotencyTest.php`、`Imports/CandidateImportHandlerTest.php`、`CandidateUpdateImportTest.php`。
- 前端：`RecruitmentWorkspace.spec.ts`、`recruitmentApplications.spec.ts`、`recruitmentCandidateDetailTabs.spec.ts`；真实 `recruitment-workspace.spec.ts`（列表、草稿/审批状态、导入 preview、candidate detail、conversion contract）。

**缺口 / 待验证**

- 真实浏览器没有完成 requisition→offer 审批→accept→onboarding effect→employee→payroll compensation 的下游闭环；后端有 `OfferOnboardingSinglePathTest`/`RecruitmentToHireTest` 作为主证据。
- Candidate PII/字段与真实文件导入的安全负测较强，但真实浏览器 step-up、跨角色审批、offer 接受后的会话/通知仍无 E3。
- Requisition `ON_HOLD` 等状态在 model 中允许，但状态机测试覆盖弱于 DRAFT/PENDING/APPROVED/CLOSED 主路径。

### W09 培训（Training）

**实际状态机**

- Program：`ACTIVE/ARCHIVED`；archive 前不得有 scheduled sessions，容量不得低于当前活跃报名。
- Session：`SCHEDULED/COMPLETED/CANCELLED`；有活跃报名时不能完成；instructor 时间冲突拒绝。
- Enrollment：`ENROLLED -> COMPLETED / CANCELLED`；`ATTENDED` 作为兼容/读者状态存在，但静态代码未找到把 enrollment 置为 `ATTENDED` 的主写路径。
- Exam：`DRAFT -> PUBLISHED`（发布后版本冻结，下一次修改生成新版本）；Attempt 需 published exam + 有效报名 + check-in；Completion 在存在 published exam 时必须先有 attempt。
- Feedback：append-only，命令重放稳定。

**完整闭环**：Program/Course/Plan → Session（容量/时间冲突）→ 报名（session row lock + 唯一键）→ check-in → 考试 attempt / 成绩/通过 → completion/result → 员工培训记录、报表与导出；取消释放容量并保留历史。

**关键前置**

- 报名不能超过容量；已取消/已完成不可再次完成；completion 的结果可由最新 attempt-derived PASS/FAIL，不得由前端伪造。
- Exam 必须 PUBLISHED；attempt 必须属于同一 session/course/enrollment；check-in 必须存在。
- 课程/计划/场次管理使用有效能力、幂等 key 和校验；训练完成不等于自动改变薪酬。

**权限角色**

- `training.program.read/manage`、`session.manage`、`enrollment.manage`、`completion.manage`、`exam.manage`、`checkin.manage`、`feedback.manage`、`record.read`、`report.read`、`plan.manage`、`course.manage`。
- `TRAINING_ADMIN` 全流程；`HR_ADMIN` 可管理；`LINE_MANAGER` 可反馈/报表；员工管理主体通过明确 employment_id。

**影响模块**：Talent、People、Workflow（当前仅报名命令，不是 effect）、Reporting、Payroll（若绩效/培训结果映射为奖金）、Notification、Audit。

**自动化映射（源码级）**

- 后端：`TrainingLifecycleTest.php`、`TrainingLifecycleWritesTest.php`、`TrainingWorkspaceTest.php`、`TrainingEnrollmentLifecycleTest.php`、`TrainingExamSessionTest.php`、`TrainingExamAttemptSourceTest.php`、`Feature/Lifecycle/TrainingCapacityConcurrencyTest.php`、`TrainingEnrollmentTest.php`、`V25TalentManagedSubjectTest.php`。
- 前端：`TrainingWorkspaceTabs.spec.ts`、`EmployeeTrainingRecords.spec.ts`、`talentPages.spec.ts`；真实 `training-workspace.spec.ts`。

**缺口 / 待验证**

- 真实浏览器只覆盖 program/session/read/enrollment 展示；没有当前可执行的“报名→check-in→考试→完成→记录”闭环。
- 前端单测覆盖取消报名、exam attempt、只读/权限；完整闭环仍依赖后端 Feature（E1/E2）。
- `docs/06` 声称培训报名是 Workflow 副作用，但实际注册的 Talent effect 只有 requisition/offer；培训 enrollment 是直接领域命令。要么改文档，要么补 effect/审批，不能两者都声称。
- `ATTENDED` 状态是否有真实生产写入路径需确认；若没有，应在契约/前端字典中移除或补充 transition。

### W10 绩效（Performance）

**实际状态机**

- Cycle：创建即 `ACTIVE`；`ACTIVE -> PUBLISHED`，发布后只读；发布要求至少一条 review 且所有 review 已 `SUBMITTED`。
- Review：`DRAFT -> SUBMITTED -> APPEALED`；仅 DRAFT 可提交；发布后 review/score 只读；申诉要求 cycle `PUBLISHED` 且 review 为 `SUBMITTED/APPEALED`。
- Goal 状态接受 `DRAFT/CONFIRMED/IN_PROGRESS/COMPLETED` 输入，但当前没有独立 Goal state machine；Goal 分值权重需 1–100 且总权重 100。
- Performance Appeal：创建 Workflow Case + appeal row `OPEN`；review 置 `APPEALED`。**没有找到 appeal/review 在审批后的业务收口 handler**。
- Bonus mapping：`DRAFT -> APPROVED`；仅 APPROVED 且对应期间 snapshots 进入 Payroll。

**完整闭环（已实现的主路径）**：Cycle ACTIVE → manager review/goals/scores → submit → calibration（不改原始评分）→ publish（append-only snapshot、冻结 reviews）→ 结果读取；申诉另开 Case；bonus mapping approved → Payroll bonus。

**关键前置**

- Cycle 未发布才能写 review/goal/feedback/calibration；所有 review 必须 submitted 才能 publish；已发布 cycle 禁止再写。
- Manager subject 必须为 managed employment；self actor 不能改 manager 字段；calibration/管理权限与 subject scope 分离。
- Review 提交后不可改写；结果读取必须来自 snapshot，而不是实时 review 行；申诉必须基于 published snapshot；同一 review 只能有一个 open appeal。
- Goal 权重总和必须 100；指标 code 唯一、权重范围受控。

**权限角色**

- `performance.cycle.read/manage`、`performance.review.manage/submit`、`performance.goal.manage`、`performance.feedback.manage`、`performance.calibration.manage`、`performance.appeal.manage`、`performance.result.publish`、`performance.report.read`、`workflow.case.create/read/decide`。
- `HR_ADMIN`：周期/指标/发布；`LINE_MANAGER`：managed review/goal/feedback/submit；`EMPLOYEE` 模板本身没有业务 SELF 授权；不要假设自助绩效门户。

**影响模块**：Talent、Workflow、Payroll（bonus mapping）、Reporting、Notification、Audit、People（manager directory）。

**自动化映射（源码级）**

- 后端：`Feature/Talent/PerformanceCycleTest.php`、`PerformanceResultSnapshotTest.php`、`PerformanceWorkspaceTest.php`、`Feature/Lifecycle/PerformanceCycleTest.php`、`PerformanceAppealTest.php`、`Unit/Lifecycle/PerformanceStateMachineTest.php`、`Feature/Payroll/PerformanceBonusPayrollTest.php`。
- 前端：`PerformanceWorkspace.spec.ts`、`PerformanceSnapshotWorkspace.spec.ts`、`performanceBonusMapping.spec.ts`；真实 `performance-workspace.spec.ts`（列表、review 打分/提交、published 只读）。

**缺口 / 待验证（高优先级）**

- **静态发现：绩效申诉只有“发起”，没有“结案”。** [`TalentServiceProvider.php`](../../backend/app/Modules/Talent/Providers/TalentServiceProvider.php) 未注册绩效 appeal effect；安装模板使用 `workflow.noop`；`PerformanceService` 只创建 `PerformanceAppeal(status=OPEN)` 并把 review 置 `APPEALED`，没有代码在 Case 批准/拒绝后更新 appeal/review。现有 `PerformanceAppealTest` 只证明“创建 Workflow Case + 重复申诉拒绝”，没有证明业务结论。必须以真实 Case 决策为前置补一个 effect handler（或明确把申诉定义为 no-op 记录并关闭状态）。
- 真实浏览器覆盖 manager 打分/提交与 published 只读，但没有 cycle publish→participant results→appeal→bonus mapping→payroll 的整链证据。
- Goal 状态允许四种值但无状态机/非法迁移测试；若这些状态不是业务闭环的一部分，应简化契约。
- `PerformanceAppealTest` 依赖 no-op 模板时，测试可能把“Case 已创建”误判为“申诉已处理”。

### W11 通知/公告（Notice Lifecycle + Notification Delivery）

**实际状态机**

- Notice：`DRAFT -> PENDING_APPROVAL -> APPROVED | REJECTED`；`APPROVED -> PUBLISHED`；`PUBLISHED -> RETRACTED | ARCHIVED`；`RETRACTED -> 新 DRAFT revision`；`DRAFT/RETRACTED -> TRASHED -> restore-trash`；archive restore 与 trash 分离。
- Notice `status` 是对外有效状态，`storedStatus` 是数据库缓存；Workflow 是审批权威，普通读不得直接暴露 `PENDING_APPROVAL`。
- Notification delivery：`PENDING -> SENT | FAILED`；无 provider receipt 时不得伪 SENT，失败可重试；Notification 链接在 notice retracted/expired/audience 变化后失效。
- Audience：`ALL/ORG/ROLE/...`，发布时冻结 recipient snapshot；之后 role/audience 变化不回写历史快照。

**完整闭环**：公告 DRAFT/修订 → submit Workflow → 普通审批人 decide → APPROVED → 有发布能力的人 publish → 冻结 audience snapshot/发 in-app notification → 目标用户读取/确认/提醒/导出 read stats → retract/revision/trash/restore/archive；工资发布触发同一 notification pipeline，但 payload 只含 ID，不泄露金额。

**关键前置**

- 发布/撤回/决定需 `engagement.notice.publish` + MFA step-up；管理 draft/submit/archive/trash 走 `engagement.notice.manage`；读/确认走 `engagement.notice.read`。
- 发布必须已有 `APPROVED` Workflow Case；旧 revision、已有发布证据的非 PUBLISHED 状态 fail-closed；重复发布同一当前 revision 返回同一 snapshot/notification 身份。
- 已发布 revision 不可原地编辑；下一步必须 `createRevision`；trash 仅限 DRAFT/RETRACTED；历史 acknowledgement 保留。
- Notification provider 必须返回 receipt 才能 `SENT`；channel mismatch/旧 audience/过期链接不再可读。

**权限角色**

- `engagement.notice.read/manage/publish/export`、`notification.read`、`notification.template.manage`、`notification.delivery.manage`、`workflow.case.*`。
- `HR_ADMIN` 可 manage+publish；`LINE_MANAGER`/多数管理角色有 read；`AUDITOR` 有审计读；普通 `EMPLOYEE` 模板没有 notice 业务读权限（无自助门户）。Audience 目标是业务员工，不等于目标自动获得 IAM 账号/收件箱。

**影响模块**：Workflow、Engagement、IAM（role audience/effective membership）、People/Org（audience）、Notification/Platform outbox、Payroll（payslip notification link）、Reporting、Audit。

**自动化映射（源码级）**

- 后端：`Feature/Engagement/` 15 个测试类（draft/revision/trash/approval projection/audience/role audience/authorization/lock/read/reminder/notification delivery/payslip notification），`Feature/Platform/NotificationAuditWorkspaceTest.php`、`NotificationDeliveryTest.php`。
- 前端：`NoticeLifecycle.spec.ts`、`NoticeDetailTabs.spec.ts`、`NoticesAudience.spec.ts`、`noticeFoldDeletion.spec.ts`、`NotificationAuditWorkspace.spec.ts`、`NotificationFactsBoundary.spec.ts`；真实 `notice-lifecycle.spec.ts`、`notification-audit.spec.ts`。

**已有执行的强项**

- V2.7 notice remediation 专门修复了 8 个 post-merge 缺陷，并有 66 tests/550 assertions、前端 29 tests、真实浏览器 3/3 的 scoped 记录；后端覆盖 audience/history/lock/retraction/reminder。
- 最新页面业务权限证据证明权限配置 UI 的创建/刷新，可当作“管理端配置刷新”证据，但不是 notice 业务证据。

**缺口 / 待验证**

- `NoticeReadsAndReminderTest.php` 文件头注释仍写 “written but NOT RUN”；后续 V2.7 记录把 `NoticeReadsAndReminder` 纳入 112 tests/1,004 assertions，但当前没有独立重跑日志，**注释与后续签核不一致**，应按当前 HEAD 重跑并在测试头/签核中统一。
- 真实外部渠道没有 provider，delivery 只能停在 FAILED/可重试；测试用 fake receipt，不等于短信/邮件真实送达。
- MySQL RR/受众快照并发、历史旧数据的 recipient provenance 仍未证明；notice signoff 明确 SQLite-shaped local app，不是 MySQL 并发证明。
- 公告审批→发布→通知→确认的真实浏览器链路有 scoped 证据；但完整 E01–E32 / 生产迁移仍 NOT RUN。

### W12 权限（IAM：账号、角色、权限、页面、绑定、会话）

**实际状态机/状态集**

1. **User**：`ACTIVE / LOCKED / DISABLED`；disable/enable、reset-password、revoke-sessions 都是独立命令；改角色后递增 `auth_version` 并撤销旧会话。
2. **Session**：有效 ↔ `revoked_at`；被撤销/旧 auth_version 的请求 fail-closed。
3. **Role**：`DRAFT / ACTIVE / DISABLED`；新建普通角色为 DRAFT（或显式规定），activate 可从 DRAFT/DISABLED，disable 会撤销成员并撤销其会话，重新激活不恢复成员；`SUPER_ADMIN`/PROTECTED 不可变。
4. **Capability**：`DRAFT / ACTIVE / DISABLED / RETIRED`；create 只接受 compiled code，activate/retire 有专用命令；RETIRED 不可作为新授权；被引用时不可随意删除。
5. **Page**：`DRAFT / ACTIVE / DISABLED / RETIRED`；publish/disable/delete 分开，RETIRED 终态，受保护页面/目录不可禁用/退役/改父；目录与页面分离。
6. **UI permission/action**：页面业务权限项、操作项 `ACTIVE/RETIRED`；完整快照替换、catalog version 冲突 409、删除/下架会预览并撤销受影响角色。
7. **Catalog revision**：`PUBLISHED -> SUPERSEDED`；发布使用共享 publication lock，dry-run 零写入，stale preview 失败。
8. **UserRole binding**：`ACTIVE -> REVOKED`，有效期 `[valid_from, valid_to)`；当前/history 分开；full replacement 保持绑定 identity，缺省即撤销；多角色取并集。
9. **Runtime authorization**：页面 grant、action capability、UI operation、对象 scope、字段 ceiling、`menu_visible` 是不同决策；菜单/页面可见不等于动作可执行。

**完整闭环（目标态）**：catalog dry-run/preview → publish version → role authorization（pages/actions/scopes/field）→ assign roles/bindings with validity + SoD ack → `/me/permissions` projection → menu/page/action/SELF-MANAGED-COMPANY scope checks → old session 401/403（session revoked）→ permissions preview/audit；权限缩减预览→撤销角色选择→audit。**页面业务权限创建/刷新**：进入节点权限 → 新增 CUSTOM 项（至少一个 operation）→ PUT 完整快照 → GET 回读 → 刷新仍可见；空 key/空 operation 不得发 PUT。

**关键前置**

- 所有 IAM 管理路由认证、CSRF、MFA enrolled；高危写要 `mfa.step-up`。
- 角色/页面/权限/绑定写需要 `expected_version`/`catalog_version` 或 idempotency key；stale preview 失败关闭。
- 权限不能超出 actor ceiling；不能授予未编译 capability/page action；不能绕过 page grant；必须保留 last super admin/recovery superadmin。
- SoD 风险需 `acknowledge_sod_risk: true` 并审计；角色/用户写后 session 撤销、投影刷新；自我角色变更要求重新认证。
- UI operation 不能隐式授予 sibling operation/目录或未选页面。

**权限角色**

- `SYSTEM_ADMIN`：全 IAM 管理、catalog、role authorize、user assign、高风险 reopen 等。
- `HR_ADMIN`：用户读/建/改/禁/重置/分配角色、scope/field/menu 管理、permission read；不具备完整 role catalog 授权写。
- `AUDITOR`：audit/user/permission/org/report/notification 只读；`EMPLOYEE`：无业务 SELF 授权，只保留内在 `iam.session.manage` 账号安全。
- 其它角色按职责获得业务能力，不等于 IAM 管理能力。

**影响模块**：所有模块的路由/菜单/动作/字段/数据范围；Workflow assignee；Lifecycle 离职撤权；Payroll 字段权限；Engagement audience；Reporting 导出；Audit/Outbox。

**自动化映射（源码级）**

- 后端：`Feature/IAM/` 46 个测试类、`Feature/Authorization/` 33 个测试类、`Feature/IAM/V27PageUiPermissionApiTest.php`、`V27PermissionAdminApiTest.php`、`V27PageAdminApiTest.php`、`V27RoleAdminApiTest.php`、`V27UserRoleBindingApiTest.php`、`MePermissionsTest.php`、`Feature/Authorization/RoleMatrixTest.php`、`SodRiskAcknowledgementTest.php`、`Integration/IAM/` 7 个 MySQL 测试、`Unit/Authorization/` 16 个测试、`Unit/IAM/` 4 个测试、契约测试 17 个。
- 前端：约 30 个 IAM/页面/角色/用户/权限/登录/会话 spec（`systemPagesPage`、`systemPermissionsPage`、`systemRolesPage`、`systemUsersPage`、`systemPageUiPermissionsView`、`v27RoleAuthorizationDrawer`、`v27RoleMembersDrawer`、`v27UserRoleBindings`、`roleScopeEditor`、`sessionPageGuard`、`canComponent`、`uiPermissionGate`、`routerPageGrant`、`AccountSecurityPage` 等）；真实 `role-matrix.spec.ts`、`v27-frontend-business-permission.spec.ts`、`v27-iam-localization.spec.ts`。

**已有执行的强项**

- V2.7 scoped signoff 记录 role assignment、page/permission、UI action、MFA/SoD、权限投影的大量正负测试。
- 2026-12-07 目标测试：`V27UserRoleBindingApiTest|MePermissionsTest` 42 tests/346 assertions PASS；前端 `canComponent` 6 tests PASS。
- 2026-12-07 部署证据：页面业务权限 API 24 tests/205 assertions PASS；真实浏览器创建/刷新/清理 JSON pass。
- V2.7 页面 UI 权限专项有隔离 MySQL 8.4 / 真实 Chromium 的 scoped 证据（见最新 release checklist 的 synthetic IAM），但 E01–E32/21 模块/生产迁移 NOT RUN。

**缺口 / 待验证**

- **全角色真实浏览器闭环没有当前证据**：`v27-frontend-business-permission.spec.ts` 在 2026-12-07 的 role-display plan 中明确 NOT RUN；`role-matrix.spec.ts` 也依赖密码，最近未执行。
- 最新角色范围整改记录：后端全量 `2540 tests / 37 errors / 108 failures`；MySQL 8.4 集成 BLOCKED；真实 MySQL 端到端/浏览器几何 NOT RUN。
- 多角色计划 Step 8 只写“见 Final Report”，但文件没有最终报告正文；需补一份当前 HEAD 的最终验证/签核，否则只能算 E2 部分。
- `SodRiskAcknowledgementTest` 的 6 例仍请求已退役的 `/v1/users/{id}/bindings` 或 `/users/{id}/roles` 路径，HEAD 即 410；测试资产未随 BINDING 退场彻底清理。
- 页面/角色/权限 UI 的计划残留：page business permission 的创建刷新已由部署证据验证；标题/面包屑/导航/角色授权显示等计划仍有真实浏览器 NOT RUN，属于同一前端治理栈的残余验证，不应混入业务权限 PASS。

---

## 4. 自动化覆盖映射总表（按流程）

> 说明：E1/E2/E3 是第 0 节的证据等级；“最新”指仓库中 `2026-12-07` 部署证据或 `2026-12-06/07` 计划执行记录，不代表本次审计重跑。历史 V2.5 的 60/60 真实浏览器只作为历史 E3 备注。

| ID | 文档声明（摘要） | 主要自动化资产（源码级） | 最近执行/签核证据 | 判断与主要缺口 |
|---|---|---|---|---|
| W01 Lifecycle | 所有入转调离经 Case→Decision→Effect；Effect 是 People 事实唯一写入口；离职清单/all-or-nothing | `Feature/Lifecycle/*`（25 类）、`InstallCommandTest`、`EmployeeChangeRequestWorkflowTest`、`Integration/LifecycleToPeople/Iam`、`UatOnboardingToFirstPayrollPreparation`；前端 `MovementWorkspace`/`movementDetail`/`EmployeeDetailPage` + `movement-workspace.spec.ts` | V2.7 S2-1/S2-2 scoped PASS；真实浏览器入职审批有记录；提交的真实 movement E2E 只覆盖草稿/时间线 | **E1 强、E2 中、E3 部分**。缺口：全子类型浏览器闭环、离职余额快照断言、REHIRE_DATE effect、RETURN 状态、导出取消 no-op |
| W02 合同 | 版本追加、续签/修订/终止不覆盖历史；effective-dated/到期派生 | 6 个 `People/Contract*Test.php`、`Lifecycle/ContractRenewalTest`；`ContractWorkspace`/`contractLedgerFilter` + 真实 `contract-workspace.spec.ts` | 历史 V2.5 真实浏览器 60/60；当前部署未重跑合同 | **E1 强、E2 中、E3 弱**。缺口：创建→激活→续签→终止全 UI 闭环、到期自动动作、模板/软删除真实栈 |
| W03 请假 | reserve-at-submit、审批 consume、cancel release、revoke reverse、账本可对账 | 12 个 `Feature/Time/Leave*`/`TimeEndpoints`/`TimeWorkflowIntegration`/`LedgerReconcile`；前端 `LeaveWorkspace`/tabs；真实 time 只 on-behalf 发起/重放 | V2.5 历史真实浏览器；最新 `time-managed-subjects` 源码只读/发起，无审批/消费 | **E1 强、E2 中、E3 弱**。缺口：完整 UI 审批/取消/撤销、MySQL 并发、brief POST alias 文档/契约 |
| W04 加班 | SUBMITTED→APPROVED→CONFIRMED→PAY/TIMEOFF；一次结算 | `OvertimeRequest/PolicyVersion/Settlement/FrozenPeriod`、`TimeFactVersionTest`；前端 `OvertimeTravel`/tabs；真实 time 只读 | 无当前独立真实浏览器写入证据 | **E1 强、E2 中、E3 弱**。缺口：完整 UI 闭环、关闭月 PAY/TIMEOFF 下游、MySQL 行锁 |
| W05 差旅 | 申请/审批/变更/费用均需 Workflow，不能直接翻 status；attendance link/payroll fact | `TravelRequest/Filter/Change/AttendanceLink/PolicyExpense/Report`、`TimeFactVersionTest`；前端 `TravelWorkspace`/`OvertimeTravel`；真实 time 只读 | 无当前独立真实浏览器写入证据；历史 V2.5 | **E1 强、E2 中、E3 弱**。缺口：完整 UI 闭环、费用真实审批/过账（明确不做付款）、negative manifest 缺失 |
| W06 考勤关闭 | 预检 fail-closed、CLOSED/REOPENED、fact version 不可变、Payroll 只读 closed facts | `AttendanceClosing/Operations/Correction`、`TimeFactVersionTest`、`LedgerReconcile`；前端仅有 closing tab 读取/可见性 | 无当前真实浏览器月结；最新 evidence 没有考勤闭环 | **E1 强、E2 中、E3 无**。高风险静态缺口：recalculate 只 202 空操作；UI close/reopen 未测；MySQL 锁未测 |
| W07 薪酬运行 | 输入锁定→计算→复核→批准→发布/付款→关闭；SoD、不可变、correction delta/YTD、导出 | 31 个 `Feature/Payroll/*`、3 个 Integration/Payroll、22 个 Payroll Domain Unit、`PayrollApprovalWorkflow`；前端 10 个 spec + 2 个真实 payroll spec | V2.5 历史真实浏览器；最新 payroll E2E 未运行；最新部署 `payroll_runs=0` | **E1 很强、E2 强（SQLite）、E3 弱**。缺口：全 actor 浏览器闭环、≥2 周期真实 parallel、真实 params/bank/tax/PDF、架构边界 |
| W08 招聘 | requisition approval、offer approval/accept、candidate conversion、onboarding exactly one | 7 个 `Feature/Talent/Recruitment*`/Candidate/Offer、`Lifecycle/RecruitmentToHire`、`OfferOnboardingSinglePath`；前端 3 个 recruitment spec + 真实 recruitment | 历史 V2.5 真实浏览器；最新未重跑 | **E1 强、E2 中、E3 弱**。缺口：requisition→offer accept→onboarding→employee→payroll 全 UI 闭环、跨角色真实审批 |
| W09 培训 | enrollment capacity/checkin/exam/completion；append-only feedback | 7 个 `Feature/Talent/Training*`、`Lifecycle/TrainingCapacity*`；前端 `TrainingWorkspaceTabs`/`EmployeeTrainingRecords` + 真实 training | 历史 V2.5；最新只有读展示 | **E1 强、E2 中、E3 弱**。缺口：培训全写闭环、ATTENDED 状态 producer 确认；docs 的 training effect 声明未实现 |
| W10 绩效 | Review submit→calibration→publish snapshot→appeal→bonus→payroll | 4 个 `Feature/Talent/Performance*`、2 个 `Lifecycle/Performance*`、Unit state machine、`PerformanceBonusPayroll`；前端 `PerformanceWorkspace`/snapshot/bonus + 真实 performance | 真实 manager 打分/提交与 published 只读；无发布/申诉闭环 | **E1 强、E2 中、E3 中（仅打分）**。高风险静态缺口：appeal no-op/未结案；cycle publish UI/整链未做 |
| W11 通知/公告 | DRAFT→approval→PUBLISHED→audience snapshot→notify→ack/remind→retract/revision；失败可重试 | 15 个 Engagement 测试类 + 2 个 Platform notification 测试；前端 6 个 notice/notification spec + 2 个真实 spec | V2.7 notice 66/550、前端 29、真实浏览器 3/3 scoped；最新部署未重跑 | **E1 很强、E2 强（SQLite）、E3 中（scoped，非 MySQL）**。缺口：外部 provider、MySQL RR/历史 provenance、stale “NOT RUN” 注释 |
| W12 权限 | catalog→role→binding→projection→menu/action/scope/field；SoD/版本/会话撤销 | IAM Feature 46 + Authorization 33 + IAM MySQL 7 + IAM/Authorization Unit 20 + 契约/页面测试；前端约 30 个 IAM spec + 3 个真实 spec | 最新页面权限 API 24/205 + 浏览器创建刷新 PASS；多角色定向 42/346 PASS；全量后端仍 FAIL；role display 真实浏览器 NOT RUN | **E1 很强、E2 中强、E3 局部**。缺口：完整多角色/用户浏览器闭环、MySQL RR、全量 gate、旧测试清理 |

**总判断**：12 个模块的“后端源码级覆盖”总体充足，真正短缺的是：

1. **当前 HEAD 的执行证明**（不是文件）；
2. **跨模块下游断言**；
3. **真实浏览器写闭环**；
4. **MySQL 并发/锁/事务**；
5. **业务收口缺口**（考勤重算、绩效申诉、离职余额快照等）。

---

## 5. 已知缺陷、整改与仍待验证事项

### 5.1 已由 scoped 证据关闭/部分关闭的事项

| ID | 事项 | 状态/证据 | 仍需注意 |
|---|---|---|---|
| R-01 | 首装 0 员工/无 approver 导致首位入职必然失败 | V2.7 S2-1/S2-2 PASS：未配置 409 `WORKFLOW_ASSIGNEE_UNRESOLVED`，配置后原键重试 202；员工/人员/任职/合同 DRAFT/薪酬 DRAFT/清单均创建 | 需要当前 HEAD 的普通 HR 与普通审批人真实浏览器闭环，而非仅 scoped 证据 |
| R-02 | 异动表单字段 prop/model 不一致、草稿丢姓名、英文错误 | V2.7 S2-3/S2-7/S2-8 PASS，前端 `MovementWorkspace`/`movementDetail` 有回归 | 当前真实浏览器 movement 只到草稿；全子类型审批仍需补 |
| R-03 | 角色分配完全不可用、`binding_id` current/history 相同、UI 无法验证 | V2.7 S2-6 PASS；后续 BINDING 退场后的 `V27UserRoleBindingApiTest` 有 35+ 测试；前端 `v27UserRoleBindings`/`systemUsersPage` | `SodRiskAcknowledgementTest` 仍引用已退役路由，测试资产需清理；真实浏览器用户角色闭环 NOT RUN |
| R-04 | 公告 8 个 post-merge 缺陷（旧 revision 发布、PENDING 投影、trash、脏表单、publish-only scope、history count、server filter、旧 E2E 假设） | notice-lifecycle-signoff 专节列出修复 + 66/550 backend、29 frontend、真实浏览器 3/3 | 真实浏览器使用 SQLite-shaped app；MySQL 并发/旧历史数据仍 E2；`NoticeReadsAndReminderTest` 头注释仍 stale |
| R-05 | 页面业务权限新增后刷新不可见 | 2026-12-07 部署 `browser-page-permission-verification.json`：`pass=true`，invalidCreate PUT=0、保存后可见、刷新后可见、清理成功；API 24/205 PASS | 只覆盖该 UI；完整角色授权树+角色候选+用户投影真实浏览器仍未在当前证据中体现 |
| R-06 | 多角色权限快照不一致（`/me/capabilities` 与页面投影不同源） | 2026-12-07 plan：`sessionPageGuard` 8 tests、`LoginView` 15 tests、`canComponent` 6 tests，后端 `V27UserRoleBindingApiTest`/`MePermissionsTest` 42/346 PASS；部署前前端全量 142/1103 PASS | 计划末段引用 Final Report 但文件没有实际 Final Report；真实浏览器多角色闭环仍缺 |
| R-07 | 壳层白屏/transition root、面包屑、keepalive、标题/导航显示 | shell-navigation plan：浏览器 RED 复现后修 root，6 个连续页面无空 outlet；focused Vitest 63/63、typecheck/build/audit PASS | 真实 Playwright navigation suite **BLOCKED by local tenant page grants**；page title/breadcrumb 的真实浏览器检查为 NOT RUN |

### 5.2 当前仍待验证/未闭环（按风险）

| ID | 事项 | 证据 | 为什么仍不能算完成 | 建议验证 |
|---|---|---|---|---|
| K-01 | 考勤月结“普通重算” | `AttendanceClosingController::recalculate()` 只 `assertOpen` 并 202；OpenAPI 说 Queue recalculation | 没有调用 calculator/queue/job；现有测试只测 closed 409 | 打开月调用后断言 attendance_days/source_hash/audit 变化；重复幂等；异步任务可见；关闭月仍 409 |
| K-02 | 绩效申诉业务收口 | `PerformanceAppeal` only OPEN；template `workflow.noop`；`PerformanceAppealTest` 只测创建/重复拒绝 | Case 批准/拒绝后没有 handler 改变 appeal/review；无法回答申诉是否成立 | 增加 `talent.performance_appeal` effect 或明确 no-op 并写清结案语义；断言 appeal 状态、review 状态、审计、通知、权限 |
| K-03 | 离职余额/导出取消 | Offboard handler 调 `LeaveBalanceReader`、`NullExportTaskCanceller`；测试没有余额/取消断言 | 代码在，但下游证据缺失；导出取消是明确 no-op seam | 绑定 fake/real LeaveBalanceReader，断言余额快照字段；导出取消改真实 contract/fake并断言调用；真实 MySQL 事务回滚 |
| K-04 | 全量后端测试 | V2.7 signoff：2290 pass/102 fail/28 errors；2026-12-06 plan：2540 tests/37 errors/108 failures；最新部署只有 24/61 targeted | 当前 HEAD 没有一次后端全量 PASS；在 CI/gate 前仍可能回归 | `phpunit` 全量，逐条分类新增失败 vs 已知基线；修或明确 quarantine（不能静默 skip） |
| K-05 | 静态门禁 | 2026-12-06/07 计划记录 `arch:test` 1 个 Workflow→Payroll 违规；PHPStan 5–6 个 Talent/Time 诊断；Pint/全仓 lint 历史 failure | 不代表业务状态机错误，但阻断发布 gate | 先修/批准例外，再跑 `pint --test`、PHPStan、arch；记录当前 HEAD |
| K-06 | 真实浏览器全量 | 27 个 real spec：22 个缺 demo password 时 skip，5 个依赖 `V27_IAM_BROWSER_*`/fixture 环境；2026-12-07 部署仅自定义 page-permission/browser smoke | 文件存在 ≠ 执行；很多计划明确 NOT RUN/BLOCKED；非 skip 规格缺环境会直接报错 | 在当前 HEAD + 真实 MySQL/Redis/MinIO 起栈，绑定密码与 storage state，跑完整 real spec 或以证据矩阵说明每项 |
| K-07 | 生产首装全流程 | `2026-12-04-production-first-install-readiness-implementation-plan.md` 的正式 Compose 首装、普通经办→HR审批→转正→四 actor payroll 均为 NOT RUN | local fresh install ≠ production first-install acceptance | 执行 Task 8 的 first-install Playwright：普通账号创建、HR 审批、转正、锁定/计算/复核/批准/发布、四个不同 actor |
| K-08 | 工资真实平行/法定数据 | docs/09 明确只完成机制，≥2 周期真实平行/旧系统导出是 GATE；DEMO 参数不可用于真实工资 | 现有金额测试多为合成/DEMO | 旧系统导出≥2周期、100%人头、净额±0.01、差异=0；财务/法务审批真实参数版本 |
| K-09 | 外部通知渠道 | tests 用 fake provider/receipt；默认 transport 无 provider 时保持 FAILED | `NotificationDeliveryAndRevocationTest` 证明失败可重试，不证明真实送达 | 配置沙箱邮件/短信 provider，跑成功/失败/重试/channel mismatch；保留 receipt/hash/audit |
| K-10 | MySQL 并发与锁 | V2.7 release checklist：MySQL RR/锁矩阵/生产对账 R08/E01–E32/21 模块 NOT RUN；2026-12-06 role plan MySQL BLOCKED | SQLite 事务/Feature 不能证明行锁、死锁重试、租约、跨连接快照 | 在隔离 MySQL 8.4 RR 下重跑 IAM/Time/Payroll/Workflow/Notice 的并发套件；记录 lock wait/rollback/retry 与清理 |
| K-11 | Payroll/Attendance/Permission 的完整 UI 闭环 | 当前 real payroll 只读/导出；attendance closing 无 UI 写测试；role full browser NOT RUN | 单测 mock 不能证明 API+CSRF+MFA+idempotency+刷新 | 用真实浏览器、多角色执行第 6 节 MC 清单 |
| K-12 | 文档/契约与实现漂移 | `RETURN -> DRAFT` vs `SUBMITTED`；Payroll 状态遗漏；brief leave POST 410；Talent effect 声明；OpenAPI recalculate pattern/队列语义 | 会造成验收口径错误或测试写错目标 | 更新文档/OpenAPI/生成物；加契约测试锁死实际状态；对每个差异定 owner |
| K-13 | 历史签核不可复用 | V2.5 M01–M21 签核都是同一模板、同一 `2fe5963d`、60/60+gate 22/22；V2.7 当前 scoped 签核；最新 release 仍 NO-GO | 历史提交不能证明当前 HEAD；同一模板签核缺少逐模块证据 | 为当前 HEAD 生成逐模块 signoff，附真实 command ID、测试计数、browser/mysql 证据 |
| K-14 | 证据卫生 | 多个测试头写 intentionally NOT RUN / written but NOT RUN；真实 specs 条件 skip；`v27-published-escape-matrix.temp.spec.ts` 仍被跟踪 | 审计者可能把 E1/E2 误读为 E3；临时文件可能被误当生产回归 | 清理/标注 stale 注释；把 skip 条件记入 CI 汇总；临时 spec 改名/删除或提升为正式回归 |
| K-15 | 最新部署的残余环境 FAIL | `demo:verify` 的 organizations reconciler `{"count":-1}`；首次 dashboard 并发重建出现 MySQL 40001 deadlock（重试后 200） | 非业务功能全失败，但说明迁移对账/并发投影仍有已知问题 | 修复 reconciler 计数或文档说明；为 dashboard projection 加死锁重试/事务测试并纳入 gate |
| K-16 | 其它 docs/09 显式 GATE | 真实 IdP/SSO（历史；现 ADR 为密码登录）、迁移彩排 3 次、混沌≥12、性能 300 并发、SAST/渗透、UAT-01–13、S-01–S-08 | 这些不全是流程状态机测试，但影响业务验收 | 在生产放行前逐项补证据或明确不在本次范围；不得以 scoped PASS 替代 |

### 5.3 最近计划/签核的逐项状态（便于追责）

| 计划/签核 | 最近状态 | 与流程审计的关系 |
|---|---|---|
| `2026-12-07-page-business-permission-create-refresh-implementation-plan.md` | 文档顶部“Execution completed”；正文未写 Final Report，但后续部署证据已给出 API+浏览器创建/刷新 PASS | **R-05 可用部署证据关闭**；计划文档本身应补最终结果，避免“无报告却完成” |
| `2026-12-07-global-multi-role-permission-consistency-implementation-plan.md` | 各 Step Completed；Step 8 只引用“Final Report”，文件无 Final Report；targeted 42/346 backend、6 frontend PASS；最新部署 full frontend 1103 PASS | **部分 E1/E2**；真实浏览器全链路/最终签核缺 |
| `2026-12-07-shell-navigation-white-screen-and-ui-remediation-implementation-plan.md` | focused 63/63、typecheck/build/audit、6-page browser probe PASS；真实 Playwright navigation BLOCKED | 前端壳层风险部分关闭；真实 suite 仍 NOT RUN |
| `2026-12-07-v27-role-authorization-display-remediation-implementation-plan.md` | 89/89 focused、backend selected 56/1917、OpenAPI/capability PASS；arch FAIL；真实浏览器 NOT RUN | W12 UI 仍需真实浏览器闭环 |
| `2026-12-07-global-page-title-display-removal-implementation-plan.md` | mock browser PASS；真实详情/布局检查 NOT RUN；ESLint 既有 warning | 页面显示类，不改变业务状态机；但真实导航证据缺失 |
| `2026-12-07-unified-breadcrumb-and-keepalive-tabs-implementation-plan.md` | focused/affected PASS；full unit 1 file/2 pre-existing failures；real Playwright NOT RUN；mock E2E 8 failures | 不是核心业务，但影响管理端可操作性证据 |
| `2026-12-06-v27-role-scope-ownership-remediation-implementation-plan.md` | targeted IAM 452/7560, front 65 PASS; full backend 2540/37err/108fail; MySQL/browser NOT RUN | W12 高风险；全量/gate 仍不绿 |
| `2026-12-05-v27-page-permission-remediation-implementation-plan.md` | Task 7 real MySQL/browser 仍有 unchecked；根文档自审说“实施任务和真实环境验收 NOT RUN” | 后续 latest deploy/role scope 部分补了证据，但该计划的完整 Task 7 不能算完成 |
| `2026-12-05-v27-frontend-business-permission-implementation-plan.md` | Task 11/12 browser NOT RUN；全量 PHPUnit/lint/build NOT RUN；MySQL scoped 36/629 PASS | 只可算 scoped MySQL/HTTP；不可外推完整 UI |
| `2026-12-04-production-first-install-readiness-implementation-plan.md` | Task 7/8 真实首装/升级/浏览器/备份恢复均 unchecked，明确 NOT RUN | **关键跨模块闭环未执行**；见 K-07 |
| V2.5 M01–M21 sign-offs | 全部同一模板：clean/upgrade 58/58、gate 22/22、历史 `2fe5963d`；E01–E28 源不可解析 BLOCKED | 历史记录，不代表当前 HEAD；不能把 21 个模板 PASS 当 21 模块当前证据 |
| V2.7 acceptance audit remediation signoff | 审计 S2/S3/S4 全部 PASS（scoped），但 full backend/frontend/Playwright/生产 gate 有 FAIL/NOT RUN | scoped 缺陷关闭 ≠ 当前全绿 |

---

## 6. 建议必测的跨模块闭环清单（编号）

> 这些是发布前应逐条有 **actor、subject、页面/弹层、命令、状态输出、上游输入、下游断言、正负样例、截图/trace/日志** 的闭环。编号可直接作为后续测试计划/验收矩阵 ID。每条都要求真实 MySQL 8.4 + Redis + storage，并至少一次真实 Chromium；如果当前环境不具备，必须记 `NOT RUN`，不得用单元测试替代。

### MC-01 首装 → 普通经办入职 → 普通审批 → People 生效
- 空库 `hrms:install` 只产生 1 个管理员、0 员工、预置目录/角色/模板。
- 普通 ONBOARDING_CLERK 提交；无审批人时 409 `WORKFLOW_ASSIGNEE_UNRESOLVED`；配置普通 HR 审批人后原 idempotency key 重试 202。
- 普通 HR（不是安装超管）审批 → Case `APPROVED/APPLIED`；Person/Employment/Assignment/Terms/DRAFT contract/DRAFT compensation/checklist 全部存在；IAM user 数不增加。
- 断言列表/详情/时间线/字段权限/下游工资准备输入。

### MC-02 入职 → 合同激活 → 首次薪酬准备
- 审批入职后，HR 从 DRAFT contract 激活，补齐签署/期限/薪资条款。
- Payroll 读取合同版本、员工 terms、compensation DRAFT/active、时间事实。
- 断言没有合同时不造合同、无薪资时不造 0 薪；薪酬方案/参数缺失时 fail-closed。

### MC-03 试用期转正 → 薪资/条款变更 → 下一工资周期
- PROBATION 员工在允许窗口内转正 → ACTIVE；越界/重复/非 PROBATION 拒绝。
- Terms change 追加新版本；未来生效日 as-of 视图正确；下一期 payroll 使用正确 as-of 版本，旧版本不可改写。

### MC-04 调动/借调 + 考勤/工资隔离
- 同公司跨部门调动（或借调）审批后新增 Assignment；未来日期不改变 today。
- 月结/工资快照锁定后，调动不得改写已锁定事实；新周期使用新 Assignment/Manager；旧 Assignment 可追溯。

### MC-05 离职清单 → 全事务撤权 → 最后工资/假期处理
- 缺 required checklist 时 `CHECKLIST_INCOMPLETE`，任职/Assignment/session/delegation 均不变。
- 补齐 DONE/WAIVED 后审批：Employment `TERMINATED`、Assignment 结束、IAM session revoked、`auth_version` +1、delegation revoked、假期余额快照证据、导出取消调用、EFFECTIVE/outbox。
- 断言旧账号请求 401；重复 effect 不重复终止/撤销；离职后的工资/报表行保留历史。

### MC-06 合同续签/终止 + 版本链 + 工资口径
- 对 ACTIVE/EXPIRING 合同续签；原合同 `RENEWED`，新版本 `previous_contract_id` 正确，旧版本不可改。
- 终止后不可再续签/修订；工资只读旧/新合同对应期间；同一 Employment 有效合同无重叠。
- 断言软删除/恢复不删除历史，模板 publish 不影响历史。

### MC-07 请假：预览 → RESERVE → 审批 CONSUME → 月结 → 撤销/重开
- 预览显示余额、工作日、扣减、重叠；提交后账本恰好一条 RESERVE。
- 审批后恰好一条 CONSUME；重复决定/effect 不重复；取消/拒绝/退回/撤回各只 RELEASE 一次。
- 已批准撤销恰好 REVERSE；关闭月拒绝，重开后允许并生成新 fact version；`ledger:reconcile` 0 差异。
- 负例：余额不足、负余额策略关闭、重叠、越界 subject、未发布 policy、关闭月。

### MC-08 加班：申请 → 审批 → CONFIRMED → PAY/TIMEOFF → 工资/余额
- 未审批不可确认；同一天唯一；确认分钟与申报分钟分开；政策版本快照正确。
- PAY 结算只一次并进入 closed Time fact / payroll earning；TIMEOFF 只写一条 ledger credit；两种互斥。
- 关闭月 PAY 拒绝；TIME-OFF 按规则允许/拒绝；重复结算返回原结果。

### MC-09 差旅：申请 → 审批 → 变更 → 费用 → closed fact
- 创建 PENDING_APPROVAL，不能直接改 status；审批必须真实 Workflow；生成 attendance link。
- 一次只允许一个 pending change；拒绝变更保留原 trip/link；approved change 更新 link。
- 费用必须有 APPROVED trip + APPROVED Workflow case；金额整数分；时间事实进入 closed month；取消/完成保留 provenance。
- 负例：重叠 trip/overtime/attendance、越界 subject、MFA/CSRF/幂等。

### MC-10 考勤关闭：预检 blocker → CLOSED v1 → REOPENED → 修正 → CLOSED v2
- 先构造缺排班/未终态请假加班/重叠事实，close 409 且零写入。
- 修复后 close v1：fact version/rows/hash/exception_count 正确，Payroll 可读，重复 close 幂等。
- reopen 需窄能力和原因，保留 v1；修正 punch/leave/travel 后重算，close v2 追加而非覆盖。
- **普通重算 endpoint 必须产生实际计算任务/行变化，而不只是 202 ack**；关闭月普通重算 409。
- 并发两请求 close/reopen：唯一开放/关闭结果，无孤儿 fact rows，锁等待/重试证据保留。

### MC-11 薪酬运行：四 actor SoD → 发布/付款 → 关闭 → correction/YTD
- Preparer 创建 → lock → calculate；Reviewer/Approver 不同人；同人双能力不能自批；review→approve 有 Workflow Case + Effect。
- publish 与 mark-paid 两种顺序都可完成，但 close 要求 payslip=`PUBLISHED` 且 disbursement=`REGISTERED`。
- published/paid/closed 后 line/run 不可改；correction 只 delta，原+全部 correction 精确等于 revised；YTD 只折一次。
- 导入/快照变化不改变已锁批次；参数缺失/Time closed fact 缺失/薪水缺失均 blocker；导出仅在批准后可用且有 hash/审计/无隐藏 PII。
- 负例：DRAFT approve 409、非法 transition 409、发布后修改、跨 run 字段/金额读取。

### MC-12 招聘：需求审批 → 候选人 → Offer 审批/接受 → Onboarding → Payroll
- 未 APPROVED requisition 不得 opening/offer/accept。
- Offer 未 APPROVED 不能 ACCEPT；accept 后其它 open offers `SUPERSEDED`，重复 accept 幂等。
- 恰好创建一个 Onboarding DRAFT；重复 convert/offer accept 不产生第二人。
- Onboarding 审批/effect 后才创建 Employee；员工无 IAM account；Payroll 产生 DRAFT compensation；application `CONVERTED`。
- 负例：closed requisition、same candidate/requisition duplicate、employee_no duplicate、PII 字段越权、跨 org scope。

### MC-13 培训：容量并发 → 报名 → check-in → exam → completion → record/report
- 满员报名 409 `TRAINING_CAPACITY_REACHED`；重复报名幂等；取消释放容量且历史保留。
- 无 check-in 不能 attempt；未 published exam 不能 attempt；有 exam 未 attempt 不能 completion；cancelled enrollment 不能完成。
- completion 记录 attended/result/score/date；exam 结果来源 hash；员工记录/导出/报表下游正确。
- 并发抢最后一个座位只成功一个；审计一次。

### MC-14 绩效：Cycle → Review → Calibration → Publish → Appeal → Bonus → Payroll
- Cycle ACTIVE，review DRAFT；未全部 submitted publish 409；publish 写出每 review 的 append-only snapshot 并冻结。
- Calibration 不覆盖原始 self/manager score；published 后所有写拒绝。
- Appeal 只能基于 published snapshot；**Case approve/reject 后必须收口 appeal 与 review 状态**（当前待补）。
- Bonus mapping DRAFT→APPROVED 仅对匹配 period 的已发布快照进入 payroll；未发布/未批准/无匹配不进入。

### MC-15 公告/通知：Draft → Approval → Publish → Audience → Read/Remind → Retract/Revision
- Draft 可保存/编辑，不产生 snapshot/notification；submit 后普通审批人可决定；manage-only 不能 publish。
- publish 必须有 approved case + MFA step-up；只对冻结 audience snapshot 创建一次通知；重复 publish 不复制。
- 目标用户读/确认幂等；remind 只通知未读；export 只白名单字段且审计。
- retract 后旧 notification link 失效但确认历史保留；新 revision 从 RETRACTED 创建；trash/restore 与 archive 不得混淆。
- 工资发布触发 notification，payload 只含 ID；工资条撤权/self 条件复核。

### MC-16 权限：Catalog sync → Role authorization → Binding → Projection → Runtime 403/404
- dry-run 零写入；publish 版本冲突 409；security reduction 需明确确认；目录不授予子页面。
- Role 选择 pages/actions/scopes/field ceiling；一个 UI operation 只派生其 owning page，不带 sibling；空 role 可创建但没有权限。
- 给用户分配多个角色：`/me/permissions`、`/me/capabilities` 和 action list 取并集；旧 session 401；refresh 不保留已撤权能力。
- 自改角色 → 当前 session 过期；给他人改角色 → 重新加载权限；SoD 未确认 422，确认后 200 且审计。
- 隐藏菜单仍可深链（若页面 grant），disabled/retired/无 page grant 的深链 403/页面拒绝；API 无 capability 403、对象越界 404/403；字段 P3 不因 P2 泄露。

### MC-17 导入/更新闭环（跨 People/Contract/Time/Payroll/Candidate）
- 模板/版本/列/行/公式/文件大小负测；preview 零业务写入；commit 重授权/重校验；失败行重试不重跑成功行。
- 员工/候选人导入不创建 IAM user；员工号/同名不合并；published payroll 不可作为 import target；错误文件私有、鉴权下载、CSV 公式转义。
- 至少覆盖 employee、department、position、contract、punch、leave opening、compensation、benefit、candidate 九个域，其中关键域做一次真实 MySQL 端到端。

### MC-18 门禁/生产证据闭环
- 当前 HEAD 执行并按 suite 记录：backend full PHPUnit、Pint、PHPStan、capability audit、arch、OpenAPI lint/validate/generate/check、actions check、frontend typecheck/lint/unit/build、product audits、real browser。
- 记录真实 MySQL 8.4 + Redis + storage、镜像 digest、commit、seed、row counts、request IDs、screenshot/trace、清理证据；失败/未执行记 FAIL/NOT RUN。
- 至少两个完整工资平行周期 + 1 次备份恢复/迁移演练；否则不得写生产 GO。

---

## 7. 建议的测试文件与证据补充位置

> 不改变业务代码；下列为后续实现/测试建议路径。

| 优先级 | 建议文件/动作 | 目的 |
|---|---|---|
| P0 | `backend/tests/Feature/Time/AttendanceRecalculationTest.php` | 锁死“队列/实际重算”语义；打开月有行变化、关闭月 409、重复幂等 |
| P0 | `backend/tests/Feature/Talent/PerformanceAppealEffectTest.php` + 对应 effect handler | 证明申诉 Case 批准/拒绝后的 appeal/review 收口 |
| P0 | `backend/tests/Feature/Lifecycle/OffboardingEvidenceTest.php` | 断言 leave balance snapshot、export cancel、delegation/session/auth_version 同事务 |
| P0 | `frontend/tests/e2e/real/first-install-workflow-chain.spec.ts` | MC-01/MC-02 普通经办→HR→转正→payroll；不依赖管理员超级权限 |
| P1 | `frontend/tests/e2e/real/time-write-chains.spec.ts` | MC-07/08/09/10：请假/加班/差旅/月结的真实写闭环 |
| P1 | `frontend/tests/e2e/real/payroll-lifecycle.spec.ts` | MC-11：四 actor、发布/付款/关闭/correction/export |
| P1 | `frontend/tests/e2e/real/talent-write-chains.spec.ts` | MC-12/13/14：招聘/培训/绩效全写闭环 |
| P1 | `backend/tests/Feature/Workflow/ReturnTransitionTest.php` | 明确 `RETURN` 的 Case/Instance 状态和 resubmit 行为，修订/实现 `docs/06` |
| P1 | `backend/tests/Feature/Time/LeaveAliasRetirementTest.php` | 锁死 POST brief alias 410、GET alias 仍可用，修正 docs/07 |
| P2 | `backend/tests/Feature/Payroll/PayrollStateNarrativeTest.php` | 锁死 publish/disbursement 独立性、`CALCULATED_WITH_BLOCKERS`、effect 命名 |
| P2 | `backend/tests/Feature/Engagement/NoticeExternalProviderTest.php`（沙箱） | 真实 provider receipt/重试/渠道不匹配/不可达 |
| P2 | `backend/tests/Integration/RealCrossModuleChainTest.php`（MySQL） | People→Contract→Time→Payroll→Engagement→IAM 的最终链 |

### 7.1 证据模板（每条 MC 必须包含）

```text
Flow ID: MC-xx
Commit / image digest:
Environment: MySQL 8.4 / Redis / storage / Chromium / timezone
Actor: user_id, role, auth_version, capabilities, managed subject
Subject: employment_id / person_id / case_id / run_id
Page / overlay:
Selector / API:
Command + idempotency key:
Preconditions / upstream facts:
Observed application status:
Observed effect / downstream status:
Database assertions (tables / hashes / money / ledger equation):
Negative cases executed:
NOT RUN / FAIL / BLOCKED (if any):
Evidence: screenshot/trace/log path + request_id
```

---

## 8. 本次审计的边界

- 本文件为**静态盘点**，没有运行任何 `php artisan test`、`pnpm test:unit`、Playwright 或 MySQL 并发套件；因此本文件中的 E2/E3 结论均来自已有签核/日志，而不是本次新增执行。
- 本次未修改任何业务代码、迁移、OpenAPI 或前端生产文件；只新增本盘点文档。
- 现有测试、签核和计划中的 `PASS`、`FAIL`、`BLOCKED`、`NOT RUN` 被原样区分；本文件没有把任何 `NOT RUN` 转写为通过。
- 若需要把本盘点作为发布门禁输入，应在一个绑定当前 commit/image digest 的隔离环境重新执行第 6 节 MC-01–MC-18，并把真实结果回填为本文件的 E2/E3 证据。

