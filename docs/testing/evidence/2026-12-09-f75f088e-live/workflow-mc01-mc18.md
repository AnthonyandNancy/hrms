# MC-01–MC-18：跨模块断言矩阵

基线 `f75f088e43251a6ac4fbe4cf64c8c599081c5391`。**每条均 NOT RUN / BLOCKED（静态审计）**，包括正、负、数据、逆向及生产门禁。本文件沿用 `docs/testing/_inventory_workflows.md` 第 6 节编号，不采用主报告旧 16 编号或通过结论；不同语义的编号在 [缺漏表](workflow-gaps-and-archive.md) 交叉索引。应用与测试路径简写见 [W 表](workflow-w01-w12.md)；权限以编译页面/动作、路由及对象 policy 实际授权为准。“负”只列应验证的域规则或既有防御断言，不执行、不构造安全缺陷。

## MC-01 首装 → 普通经办入职 → 普通审批 → People 生效（W01）

- **前置/正向：** 仅在独立空库首装；安装基线一位管理员、零 employee，预设版本目录；另外使用已有、不同的普通入职经办和分派的 HR；经办从员工/异动页建立 onboarding，审批人在审批工作台决定。
- **负向/数据：** 未能解析受派人时 `WORKFLOW_ASSIGNEE_UNRESOLVED`（预期 409），不得误造 People/Payroll/IAM 事实；源码存在未绑定的可重试草稿，不断言所有表零行。有合法审批人时同一次合规重试仅一个 Case；先有模板快照/Decision，审批与 Effect 分开核对。生效后 exactly one Employment/Person/primary assignment/terms/DRAFT contract、清单，有 salary 才有补偿 DRAFT；IAM 用户数不增，任职名单/时间线的同一 ID 可追溯。
- **锚点/停点：** T `Install/InstallCommandTest.php:184`、`Lifecycle/OnboardingCaseCommandTest.php:190`，`docs/adr/0046-first-install-assigned-case-approval.md`，W01。R3，不能首装现有库、不能用安装管理员替代经办审批、不能清 People 历史。

## MC-02 入职 → 合同激活 → 首次工资准备（W01/02/07）

- **前置/正向：** 固定同一 synthetic employment；HR 管理合同现有 DRAFT，签署/期限满足后激活；Payroll Preparer 核对对应有效合同版本、terms、独立 active 执行薪酬、方案规则及 closed Time fact；锁定后比对 snapshot/run input hash 对应合同与补偿引用、整数分和业务日期。
- **负向/数据：** 不合签署/期限/重叠的激活不追加生效版；缺执行补偿/工资、有效参数或事实时应显示 blocker，不合成 0 金额或在锁薪过程中凭空造合同。入职本身可建 DRAFT 合同，这与工资加载缺配置不可捏造不同。保留两个失败分支与已锁快照不被后续更改的对照。
- **锚点/停点：** B `People/Services/OnboardingContractDraftService.php:33–78`、`Payroll/Services/SnapshotService.php`；`backend/tests/Integration/{UatOnboardingToFirstPayrollPreparationTest,Payroll/ContractCompensationChainTest}.php`。R3，DRAFT 不等于可发薪。

## MC-03 试用期确认 → 条款生效 → 下一工资期（W01/07）

- **前置/正向：** `PROBATION` 专用员工，HR 发起、分派角色决定在窗口内的确认；状态 ACTIVE；另发条款变更形成新版本，核对前一日/新生效日的条款引用。Payroll Preparer 在独立次期冻结，在对应 segments 中核对条款和执行补偿版本、整数分；不能假定改 terms 一定覆盖 active execution compensation。
- **负向/数据：** 非 PROBATION、越过 hire/probation window、重复或缺审批不造成重复状态或条款；旧版本内容和旧工资 input hash 不变，新期读正确版本而非 today 的随手联接。TC 资产 B `Lifecycle/EffectHandlers/{ProbationConfirm,TermsChange}EffectHandler.php`、T `Payroll/PayrollSnapshotTest.php`。R3。

## MC-04 调动/借调 → 显式业务日期 → Time/Payroll 历史（W01/06/07）

- **前置/正向：** 两个受控组织/岗位与 synthetic employment、各自有效主管；有调动权限经办与普通审批人。批准未来调动追加新 assignment/切旧结束，借调分支则以有效期间的 parallel assignment 保留 primary。前一日/生效日/借调结束逐点查员工主派、主管、部门岗位、下一期 Time/Payroll 来源。
- **负向/数据：** 日期无效、缺 primary、借调重叠或超范围均不引入 assignment。原关闭月 Time fact ID/hash 及锁薪 input hash、历史 assignment 和工资金额不变；按单公司口径，不编“跨租户调动”。T `Lifecycle/{TransferFutureEffect,Secondment}Test.php`、`Time/TimeFactVersionTest.php`、`Payroll/PayrollSnapshotTest.php`。R3；员工归档另见 X01，不把旧同号视作本条历史通过。

## MC-05 离职清单 → 事务性结束/撤权 → 最后工资（W01/03/07/12）

- **前置/正向：** 离职经办明确 subject/last working date，权限区分清单维护与审批；required 按规则 DONE/WAIVED 后，Effect 终止 employment 与 assignment 有效区间、记录前后快照、逐 linked user 撤 session/更新身份代际及 delegation 证据、记录可付余额（整数分钟）与终止 outbox。最终工资与历史报表保留原 subject/source；没有导出取消成功的证据。
- **负向/数据：** 缺 required checklist、未附有效 waiver，或已终止时，不应出现部分终止/撤权；审计区分 request 状态与 failed effect。生效前后核对 employee/assignment、session/auth_version/delegation、余额快照来源和旧会话失效（只用隔离身份），重复效果不重做。T `Lifecycle/{OffboardingOffboard,OffboardingChecklist}Test.php`；B `Lifecycle/EffectHandlers/OffboardEffectHandler.php:62–156`、`Lifecycle/Providers/LifecycleServiceProvider.php:53`（默认 NullExportTaskCanceller，X06）。R3，不能用归档/恢复代替撤权。

## MC-06 合同续签/终止 → 版本证据 → 工资口径（W01/02/07）

- **前置/正向：** HR 选择有效（可由日期派生成 EXPIRING）合同、分别执行续签审批/后续终止授权。对照旧 `RENEWED`、新 `previous_contract_id`、合同/条款区间与 amendment ledger，旧快照读取旧合同，新期取对应有效版本；合同模板变更与历史无联动。
- **负向/数据：** 不得重叠两份 operational 合同，已终止合同不能再按可续签/修订路径推进；审核 date、状态、范围及重复提交的对照，确认旧版本的字节级摘要不变。软删/恢复测试仅对适用合规状态，保留旧证据，不能把恢复当合同终止逆操作。T `Lifecycle/ContractRenewalTest.php`、`People/{ContractLifecycle,ContractVersionAppend,ContractSoftDelete}Test.php`。R2 仅限可软删/恢复；续签和终止属 R3。

## MC-07 请假 → 挂账/消费 → 月结/冲销（W03/06/07）

- **前置/正向：** 人事额度 + 当前有效请假 policy + 同人 Time 开放期；本人按草稿预览，明选 employment/日期，提交一次 reservation。Workflow 分派经理/HR，Effect 成功后在 Ledger 与 closed fact 展示 `CONSUME`，Pay treatment 若为 partial/unpaid 则核业务列；ledger reconcile 与政策期累计净额一致。
- **负向/补偿：** 余额不足、未解读 policy、超 subject/范围/重叠、报未决项 close，应无多扣/无新 closed version； pending cancel/reject/withdraw 重放只产生一对 hold/release。已消费取消只在开放月、带 actor/原因、只追加 `REVERSE`，闭月 `PERIOD_CLOSED/LEAVE_PERIOD_FROZEN`；核 `reversal_of_id`、净分钟、period v1/v2，禁止编辑/删除既有 Ledger。T `Time/{LeaveWorkflowEffect,LeavePolicyAndOnBehalf,LeaveRevokeFreeze,TimeFactVersion,Console/LedgerReconcileCommand}Test.php`。R2 仅批准对象可冲销；闭月为 R3。

## MC-08 加班 → 审批 → 确认 → PAY 或 TIMEOFF（W04/06/07）

- **前置/正向：** 只选一条开月的 synthetic 请求；受派人批准，独立有权 actor 确认，随后只能选 snapshot 允许的一种结算。先查请求与记录各自 minutes/policy snapshot，再查唯一 settlement，PAY 的 Time closed fact → 新期 payroll input；TIMEOFF ledger credit → 假余额，不误加 PAY。重复相同命令结果不增加计数。
- **负向/补偿：** 未批准确认、policy false、两种互换或闭期结算，拒绝；检查错误的第二种方式不写另一条 settlement/credit，闭期 `PERIOD_CLOSED`。结算不可切换清理（R3）。T `Time/{OvertimeRequest,OvertimePolicyVersion,OvertimeSettlement,OvertimeFrozenPeriod,TimeFactVersion}Test.php`、`Payroll/PayrollOvertimeFactTest.php`。`OvertimeSettlementService` 对**两个**新结算方法都有 Time freeze guard，别继承“关闭 Time 后 TIMEOFF 仍可补偿”的旧假设。

## MC-09 差旅 → 提交/受批变更 → 费用 claim 和 Time（W05/06）

- **前置/正向：** 日期可表达有时区的 UTC/local 时点，employment 作为 subject；经办提交、真实被授权 assignee 决定，之后按提案建立 `PROPOSED` 变更、单独受批、对比 link。只对 approved trip/Case 创建 integer-minor expense claim；运行 close 后在对应月 Time fact 发现 approved link；原/变更前后/Case/expense 外键均在来源链。
- **负向/补偿：** 无 approved Case 的费用、同一旅行重叠、与 leave/overtime 冲突、多个 pending change 或变更月已关闭，不得多写 trip/link；拒绝的 change 保持原 link；取消不得物理删除报告/财务来源。T `Time/{TravelRequest,TravelChange,TravelAttendanceLink,TravelPolicyExpense,TravelReport,TimeFactVersion}Test.php`、`Payroll/PayrollTravelFactTest.php`。新日期如会影响 closed month 则 hard stop。取消/拒绝不是审核/付款；实际费用报销未被本链证明。

## MC-10 考勤 close v1 → reopen → repair → v2（W06/07）

- **前置/正向：** 先用既有真实事实只读预检；缺排班/未终态请求时关月预期 `TIME_FACT_PRECHECK_FAILED` + 零 closure rows/version；数据满足后 close，确认 rows/source hash/exception_count，重复相同月幂等返回原版本。相同专用月份原因满足后由独立 `time.attendance.reopen` actor reopen 保留 v1；开放期合法修正后 close 追加 v2，Payroll 读取最新 closed version，已锁 run hash 不变。
- **重算探针：** 若另行批准有 unit allow-list 的 isolation worker，预期只对该 unit 提交幂等结果，而不是做一个可手工“revert”的事实；job 有 `processed_units/source_hash`，重复/worker retry 不重复已完成 unit，不能误触历史全员重新计算。认证使用本次工单的新 trace，不沿用快照/旧 gate 通过。
- **负向/停点：** 已关闭月份普通修正 `PERIOD_CLOSED`，挡在写事实前；如果唯一需求是证明 UI 提示，则不可按重开执行/修复。v1/v2 close/reopen/history 均 R3，不删旧事实。T `Time/{TimeFactVersion,AttendanceClosing,AttendanceRecalculation}Test.php` 和 UI `attendanceRecalculationPanel.spec.ts`。

## MC-11 工资执行 → 四 actor 分离 → 发布/付款 → 关闭与更正（W07）

- **前置/正向：** 隔离 Payroll 管理者确认为当前 synthetic 同期 facts/规则/方案完备。Preparer 建/lock/calculates；不同 Reviewer、Approver 和 Publisher，真实 payroll approval Case/Decision/Effect；另付款登记 actor/reference，确认为隔离人工登记（不是银行动作）。按系统允许的先后顺序形成两笔确凿状态，最终 `PUBLISHED` + `REGISTERED`，`CLOSED` 和 receipt、payslip、不重复 YTD；收件范围仅发薪 employee。
- **快照/负例：** 每项对准 closed Time Fact ID/hash、active execution compensation、terms、statutory/scheme versions、opening YTD，double-check cents。缺事实/规则 blockers 禁止过复核；同一人试图 preparer/reviewer/approver/publisher 拦截，错误 close 缺属性时 409，不改源值/支付状态；Role 串位不能用 UI 隐藏代替后端 SoD。Close 后禁止重开/编辑原 run。Published 后修正只能新 delta run：同 employment population、原 baseline、非负重放、YTD adjustment/receipt 与 original linkage；paid/closed immutable，published correction 不可 void。
- **源码/测试：** T `Payroll/PayrollSnapshotTest.php`、`Payroll/WorkflowPayrollApprovalTest.php`、`Payroll/CorrectionRunTest.php`（多次/正负/YTD/只能 void 未付更正）；B `Payroll/Services/ApprovalService.php:54–100,107–274`、StateMachine。R3，任何发布/打款样例都不是“容易清理样例”。

## MC-12 招聘 → Offer → Onboarding → 新任职（W01/08）

- **前置/正向：** 一名明确 synthetic candidate 在已批准 open requisition 上只有同一 application；recruiter/受派审批人/Offer accept 分 actor，对照 approved Case → accepted offer → 其它 open offer superseded → 唯一 onboarding draft ID；只有普通入职审批 Effect 再创建 employment/assignment/contract/payroll draft，并以该 ID 做仪表/Payroll 准备。
- **负向/数据：** 未批准/已关闭需求或 duplicate application / 候选人已转换，应无再一 application、offer、employment、IAM user；拒绝申请不伪造成 employee。映射 candidate ID→application ID→Offer→Case/Onboarding→Employment，报表 funnel 每阶段不能跳数。T `Talent/Recruitment{ClosureContract,ApplicationStageGuard,OnboardingSinglePath}Test.php`、`Lifecycle/{RecruitmentToHire,OfferIdempotency}Test.php`。Offer accept + onboarding 非逆向（R3），不可拿现有候选人演示后删除。

## MC-13 培训容量竞态 → 报名/签到/考试 → 人事记录（W09）

- **前置/正向：** 专用 published program/course/session、capacity N 和 N+1 dummy employed identities（无可用数据则 NOT RUN）；记录 capacity/no rows 前态；不同 actor 按每个受训 subject 报名、签到、published exam attempts 后完成。检查成功报名 ≤N、exactly 1 overflow `TRAINING_CAPACITY_REACHED`，完全相同 enrollment 唯一；checkin 行与报名状态分开；attempt source hash/score result 对应 session，Employee training record/report 与完成名单一致。
- **负向/清理：** 無签到、exam 未发、取消的报名完成拒绝且 attempt/记录不写。取消报名只能释放专用 capacity、保留报名及取消审计，再由另一个 subject 确认可入；检查容量归还给不同 subject，不以原 cancelled 行“恢复”。前端本地时间选 `datetime-local` → 用 IANA timezone 解析正确 instant；拒绝 `new Date(local).toISOString()` 带入本地 offset 双移，与 API instant 互相往返稳定，不以机器默认时区作基准（X05）。T `Lifecycle/TrainingCapacityConcurrencyTest.php`、`Talent/{TrainingExamAttemptSource,TrainingEnrollmentLifecycle,TrainingLifecycleWrites}Test.php`。R3 完成后不可清除。

## MC-14 绩效 → 评价/校准/申诉/Bonus → Payroll（W10/07）

- **前置/正向：** 独立周期包含明确 review population；经理仅对 managed subject 打分/目标，保存原值与 snapshot；校准只在授权 period；完成所有提交后发布 frozen snapshot，按 cycle/review 唯一 ID 检查报表。只有已发布结果 + approved 同期 bonus mapping 才对照 Payroll fact/薪资行，人数与 cents 明确。
- **负向/数据：** 员工/未授权 manager 不能以 SELF 造业务分，缺提交禁止 cycle publish；发布后 score/目标不可修改；unpublished/appealed/pending bonus 不进入工资。`workflow.noop` 申诉只能核对 Case 状态/模板/界面操作，不承诺审批后变为 RESOLVED。T `Talent/{PerformanceCycle,PerformanceWorkspace,PerformanceResultSnapshot,V25TalentManagedSubject}Test.php`、`Lifecycle/PerformanceAppealTest.php`、`Payroll/PerformanceBonusPayrollTest.php`。发布和薪资链属 R3。

## MC-15 草稿公告 → 受批/发布 → 收件/已读/新修订（W11）

- **安全正例：** 若只验可清理 UI 流程，限定 [R1](workflow-00-scope-and-cleanup.md) 已预置专用 DRAFT；记录 ID/修订、内容哈希、outbox/受众/通知/确认计数；回收 → 恢复后对比当前修订和普通列表，审计保留且所有下游计数零增量。
- **发布链只作静态计划：** 正常发公告须经办人、受派审批人、实际授权的发布 actor/step-up；核 approved Case、发布修订与 frozen audience，下游通知、重试/重放同一 recipient 不重复投递。员工 `read_at` 与公告 acknowledge 各查来源字段；撤回则查旧链接访问控制/新修订，并保留历史确认。
- **负例/停点：** DRAFT 已回收不得发布，非 current revision 不得移入回收站，未审批/未授权不增加受众/发布业务行。不要临时提权、扫描既有通知，清投递或审计。T `Engagement/Notice{DraftLifecycle,ApprovalProjection,TrashLifecycle,ReadsAndReminder,RevisionIntegrity}Test.php`、`NotificationDeliveryAndRevocationTest.php`。仅 R1 是常规可逆动作，其余发布/派送 R3。

## MC-16 IAM 目录 → 角色授权 → 用户绑定 → runtime（W12）

- **前置/正向：** 仅隔离 schema 中 dry-run compiled resources → expected catalog publish → role page/op/scope/field grant → 同一 target synthetic user 合法绑定日期/对象版本 → 重建 effective permission projection → 打开业务页与有权 benign read。管理 actor 与 target account 分离；记录目录、role、user 绑定 ID/版本及期前期后 /me capability、UI allow/deny 和后端 action 决策。
- **负例/数据：** stale expected/catalog/resource/binding version、超字段/范围外/无 capability、SoD 风险不获显式确认；拒绝不得错误改目标业务数据/目录/绑定。窄 grant 变动后，旧 session/授权投影应失效（隔离会话返回 401 或重新取 current scope）；历史 binding、actor 审计保留。解绑不会恢复原 session；不能靠页面菜单消失作结论。T `IAM/{V27PageAdminApi,V27PageUiPermissionApi,RoleAuthorizationApi,RoleAuthorizationConcurrency,V27UserRoleBindingApi,V27PermissionProjection,MePermissions}Test.php`、`Authorization/BindingValidityHttpTest.php`；E `role-matrix.spec.ts`、`v27-frontend-business-permission.spec.ts`。写入与撤权均 R3。

## MC-17 Import preview → confirm commit → 各域更新和行结果（W01–10）

- **前置/正向：** 独立权限 `platform.import.job.manage` + enrolled MFA/step-up；在隔离 storage 用 handler 声明的合成模板与 CSV，保存 hash/schema/template version/actor；upload/validate 后对照错误/行数/preview hash 与所有所属域业务表前后态，preview 是 **域数据零写**。只有另一次明确获准 commit 才提交；执行时应 reauthorize + revalidate，核审计、逐行 source ID、结果、errors artifact，并从各拥有域 UI/API 读回 downstream projection，做失败行 retry 幂等检查。
- **负例/停点：** unknown template、格式/必填/范围/重复 key、policy 授权过期、过期 preview hash 不得继续；invalid row 不能串写其它行。Payroll/published facts 不作 import target；Employee import 不创建 IAM/账号。每类型必须有 owning handler；静态发现不足以许诺 Candidate/People/Contract/Time/Payroll 全模跨域“一次导入”闭环。禁止 client path、raw cross-domain SQL、shell 或凭证。
- **锚点：** `backend/routes/api.php:118–155`、`Platform/Imports/Services/ImportJobService.php:162,231–340` 和 `AGENTS.md` §15；`backend/tests/Feature/Imports/*`。preview 适合以独立 job 验，但 upload/storage/MFA/commit 不是零痕迹；本轮全部 NOT RUN。

## MC-18 CI / MySQL 部署 / 隔离栈和生产证据（全部 W）

- **前置/正向：** 发布负责人经审批确认部署包与源码 commit/image digest 一致，在本基线独立实例执行本次 CI、MySQL 8.4 schema/专用合成夹具/真实 Chromium UI、Redis/worker、private storage、API/DB 投影、迁移前后分布、runbook health/backup/restore 和发布 smoke；保留 command/结果/trace/对象摘要、实例/schema/image、时钟与公司 zone。真实 MySQL/HTTP/Chromium 是不同证据，不互为代替。
- **失败/停点：** 目标 image 不同、migration/backup/restore/smoke 或关键 capability negative 检查失败，应停止升版/生产切换；保留差异，照审批 rollback/runbook 处置；不能清业务数据、旧审计或生产凭据。每项门禁状态 `PASS / FAIL / NOT RUN` 必须逐条带本次新输出，NOT RUN 不当 PASS，focused/test/mocks/history 不代替完整流程。
- **锚点：** `AGENTS.md:9`（gate:all）、`docs/09-test-acceptance.md`、`docs/runbooks/{cutover,rollback}.md`、`docs/superpowers/plans/2026-12-04-production-first-install-readiness-implementation-plan.md`。当前分工只做静态审计，全部部署与 matrix 执行仍 NOT RUN。

[W01–W12](workflow-w01-w12.md) · [静态差异与归档历史](workflow-gaps-and-archive.md) · [执行边界](workflow-00-scope-and-cleanup.md)
