# W01–W12：基线源码流程与断言

基线 `f75f088e43251a6ac4fbe4cf64c8c599081c5391`。**全表运行态 NOT RUN / BLOCKED**；下列测试是本提交可读的断言资产，不是这轮通过证据。路径简写：B = `backend/app/Modules/`，T = `backend/tests/Feature/`，F = `frontend/src/modules/`，E = `frontend/tests/e2e/real/`。UI 路由均可在 `frontend/src/router/registry.ts` 核对，服务路径/权限以 `backend/routes/api.php` 和两份 OpenAPI 为准；前置和清理级别见 [边界](workflow-00-scope-and-cleanup.md)。

## 公共审批层（W01、W03–05、W07–08、W10–11）

- `/workflow` / `/workflow/cases/:id`；`/v1/cases`、`/{caseId}/decisions`、`/v1/effects`；分开核对页、`workflow.case.read/create/decide`、受派/对象范围、运维能力和域命令。管理 actor 是会话账号，subject 是明确选择或记录派生；普通受派审批人不等同于安装管理员。不存在以“看得到详情”替代执行授权的断言。
- Case `DRAFT → SUBMITTED / IN_REVIEW → APPROVED / REJECTED / WITHDRAWN / CANCELLED`；后续批准可能还有反向取消。`RETURN` 实际保留/恢复 `SUBMITTED`、取消当前 instance，申请人才能按返回语义重提交，不是旧图的 `DRAFT`；业务对象自己的状态不能拿 Case 状态代替。Effect 行的 `SCHEDULED/APPLIED/FAILED/REVERSED` 与 Case 投影的 `NONE/PENDING/PARTIAL` 等是不同状态。
- Before/after：固化 payload、template/version、node/assignee 和 subject；一次有效 Decision 追加不可变记录，Effect 关联业务键且只兑现一次；不合 受派/状态/能力 要求时业务行不动；失败 Effect 保留审批历史，重试观察业务行/Outbox 不重复。源码 B `Workflow/Domain/WorkflowStateMachine.php`、`Workflow/Services/DecisionService.php:396–405`、`Workflow/Enums/CaseEffectStatus.php`；T `Workflow/DecisionAssignmentNegativesTest.php`，E `workflow-center.spec.ts`。

## W01 人员入转调离（Lifecycle）

- **页面 / actor：** `/hr/movements`、员工档案异动与审批中心。经办按 `lifecycle.onboarding/probation/transfer/terms/offboard/contract/rehire.manage` 区分，既有受派审批人执行决定；清单另需 `lifecycle.checklist.manage`；借调用 `lifecycle.secondment.manage,COMPANY` 和路由的 MFA 门槛。员工档案归档不是离职，见 X01。
- **状态 / 正向数据：** DRAFT 异动到 Case/Decision，必须等 Effect 到 APPLIED / intent EFFECTIVE。入职只产生一个 Person/Employment/primary Assignment/Terms 和合同 DRAFT/version、任务清单；有基础工资才产生薪酬 DRAFT，不默认开户；若选择主管，关联 hire date 有效的 assignment。PROBATION 确认后 ACTIVE；调动以日期分割 assignment，借调是并存的 secondment 行，届满回到主派；条款追加版本；离职 last working date 的次日关闭有效期，人员/岗位历史、出勤工资事实仍在，合同撤权与面板投影分别查；返聘用同一 person 的新 employment，显式选工龄规则。
- **负向 / 停点：** 无审批人、重复工号、无效主管任职、非 PROBATION/日期越界、重叠借调、required 清单未 DONE 或有效 WAIVED，各自不得造事实；复核失败点在提交或 Effect，不笼统要求同一 HTTP 状态。离职可保留余额与撤权结果，但导出取消端口默认 no-op，不能签收“导出已撤”。批准生效无简单逆操作（R3）。
- **源码 / 测试：** F `people/lifecycle/pages/MovementWorkspacePage.vue`；B `Lifecycle/EffectHandlers/{Onboarding,ProbationConfirm,Transfer,TermsChange,Offboard}EffectHandler.php`、`Lifecycle/Services/SecondmentService.php`；T `Install/InstallCommandTest.php`、`Lifecycle/{OnboardingCaseCommand,OnboardingDedup,TransferFutureEffect,OffboardingOffboard,Rehire,Secondment}Test.php`；E `movement-workspace.spec.ts` 涵盖草稿/时间线，不等于效果全链。

## W02 劳动合同

- **页面 / actor：** `/hr/contracts` 和台账详情/员工合同；按 `people.contract.read/manage/amend/terminate/delete/restore/template.manage/export` 区分，续签走 `lifecycle.contract.manage` + 审批；时点、subject、导出范围单验。
- **状态 / 正向数据：** 创建/入职落 DRAFT 和初始版本；激活要求签署/有效区间等合同业务数据，由合同开始日生效，追加版本；`EXPIRING` 与日期相关而非“制造新合同”。在有效合同上修订追加版本；续签关旧周期（`RENEWED`）并以 `previous_contract_id` 连到新合同，终止保留理由及版本；合同模板发布不能重算历史；Payroll 锁批，以合同/条款及执行薪酬版本的对应日核对。
- **负向 / 清理：** 开始日错位、时间重叠 `CONTRACT_PERIOD_OVERLAP`、终止合同再续签、非法删除/恢复状态均不能覆盖旧行/版本。软删除与激活/终止两回事，只在允许状态验证恢复（R2），不要以删除历史收尾。
- **源码 / 测试：** F `people/contracts/pages/ContractWorkspacePage.vue`；B `People/Services/ContractLifecycleService.php:180–265,403–646`、`Lifecycle/Services/EmploymentContractVersionLedgerService.php` 和续签 Effect；T `People/{ContractLifecycle,ContractAgreedTerms,ContractSoftDelete,ContractVersionAppend,ContractLedgerFilter}Test.php`、`Lifecycle/ContractRenewalTest.php`；E `contract-workspace.spec.ts`。

## W03 请假与账本

- **页面 / actor：** `/leave`、审批中心；明选在范围的员工。正式写命令 `/v1/time/leave/requests`（另有 `/on-behalf`）、`/{caseId}/cancel`、`/{caseId}/revoke`；能力 `time.leave.read/request/request.on-behalf/request.cancel/admin/ledger.read`，审批另受 Workflow 约束。历史缩写 POST `/v1/leave/requests[/{caseId}/cancel]` 已退役（410），不要照旧 docs/07 发写命令。
- **状态 / 正向数据：** 预览不写域数据，固定日期、政策与整数分钟；提交一次 `RESERVE(-m)` → 决定通过、Effect 扣假会同时 `RELEASE(+m)` 解除旧 hold + `CONSUME(-m)`，净余额只扣一次。待办取消/拒绝/退回/撤回释放 outstanding hold 一次；已消费撤销按开放期间追加 `REVERSE`，重新生成后续闭合月事实，不改 v1。
- **负向 / 清理：** 不足余额、重叠待办或跨越允许期间、非有效 policy、超范围和冻结需挡住；前后比 Case/projection、ledger 来源键、账本汇总与 Time/Payroll fact，无重复记账；不能手工清 ledger，也不能在关闭期强撤。R2 为同一专用测试对象的授权业务冲销，仅恢复净余额。
- **源码 / 测试：** F `time/leave/pages/LeaveWorkspacePage.vue`；B `Time/Services/{LeaveRequest,LeaveLedger}Service.php`（账本第 20–21 行、consume 83 起），`Time/EffectHandlers/LeaveApprovalEffectHandler.php`；T `Time/{LeavePolicyAndOnBehalf,LeaveWorkflowEffect,LeaveLedgerBalance,LeaveConcurrency,LeaveRevokeFreeze}Test.php`、`Time/Console/LedgerReconcileCommandTest.php`；E `time-managed-subjects.spec.ts`。

## W04 加班

- **页面 / actor：** `/overtime`；`time.overtime.request/manage/confirm/settle/read` 分开，经办、受派审批人、确认/结算各自操作，按源记录和员工范围。
- **状态 / 正向数据：** `SUBMITTED → APPROVED 或 REJECTED → CONFIRMED`（只对 APPROVED）再以 record 结算。当日唯一请求/记录按源身份核对；确认分钟不覆盖申报分钟；使用确认政策快照。单 record 的 PAY 与 TIMEOFF 互斥；同方法重放返回原结算。TIMEOFF 一次台账 credit，余额从结算投影；PAY 进入 closed fact 的 pay 列，再由 Payroll 读取，而不是形成同一条假期 credit。
- **负向 / 清理：** 未批准不能确认、另一结算方式 `ALREADY_SETTLED`、快照不允许 `OVERTIME_METHOD_NOT_ALLOWED`；**Time 月关闭两种新结算都先受 freeze guard；仅工资期的额外冻结判断只针对 PAY**，不是“已关闭考勤仍可换 TIMEOFF”。不能为清理改变第二结算方式（R3，终态对象由环境生命周期回收）。
- **源码 / 测试：** F `time/overtime/pages/OvertimeWorkspacePage.vue`；B `Time/Services/{OvertimeRequest,OvertimeSettlement,TimeFactVersion}Service.php`（结算 49–141）；T `Time/{OvertimeRequest,OvertimePolicyVersion,OvertimeSettlement,OvertimeFrozenPeriod,TimeFactVersion}Test.php`。

## W05 差旅、变更、费用

- **页面 / actor：** `/travel`，`/v1/travel/requests` 及 approve/change/cancel、expenses。经办 `time.travel.request`，审批 `time.travel.approve,MANAGED` + MFA enrolled；费用记录另 `time.travel.expense.manage,COMPANY` + MFA enrolled。范围和受派均按本人角色/业务对象计算，不将管理者当出差主体。
- **状态 / 正向数据：** 申请 `PENDING_APPROVAL → APPROVED / REJECTED`，审批落真实 Case 决定与 approved attendance link；同时只有一个 pending change，拒绝变更保存原行/链接，批准才应用 proposed data。费用要求 approved trip **及** approved Workflow Case，金额非负整数分，生成 `CLAIMED`（不是费用付款或独立审批承诺）；进入月结的是出差链接/时间来源，不把报销分写成工资。取消保留 trip/case 和历史 link，冻结与已有费用状态仍限制。
- **负向 / 停点：** 与在途差旅、请假、已批准/确认加班或其它不兼容 Time facts 冲突、缺审批证据、重复 pending 未解决、超范围，禁止新增相应事实。只对专用开放期、无影响的可取消对象允许补偿（R2）；没有从 `COMPLETED` 撤回的承诺。
- **源码 / 测试：** F `time/travel/pages/TravelWorkspacePage.vue`；B `Time/Services/TravelService.php:155–248,251–476,482–575,794–855,859–1055` 与 `TimeFactVersionService.php`；T `Time/{TravelRequest,TravelChange,TravelAttendanceLink,TravelPolicyExpense,TravelReport,TimeFactVersion}Test.php`、`Payroll/PayrollTravelFactTest.php`。

## W06 考勤原始证据、计算、关闭

- **页面 / actor：** `/attendance` 排班、考勤、更正、月结。`time.attendance.read/manage/reopen/correct.request`、排班和打卡的独立权限；更正由 Workflow 落结果，不覆盖原 punch。关/重算是同领域不同命令，重开是另一 capability 且原因必填。
- **状态 / 正向数据：** 开放月重算 202 返回 job ID（不是“已完成”）。当前源码持久化 `QUEUED → RUNNING → COMPLETED`，还有 `BLOCKED/FAILED` 与条件重试；实际 worker 按 unit 写 projection + cursor 同事务，重投递不重复已完成事实。检查 shift/overnight 的 UTC punch 与公司业务日、rule_version、processed_units、source_hash。关闭创建 `CLOSED` + version/rows/hash/exception_count；重开 `REOPENED` 保留 v1，修正后再关闭追加 v2；历史已锁工资不重取。
- **负向 / 硬停点：** 缺排班/更正未决/未终态请假或加班/重叠事实，关闭失败不得提交半成品。月份关闭普通重算 409 `PERIOD_CLOSED`；worker 冻结/权限变化按处理点返回 BLOCKED，若已处理部分则已提交前缀保留，不能要求全程零变。不要把重开当作擦除 v1（R3）。
- **源码 / 测试：** F `time/attendance/components/AttendanceClosingPanel.vue`；B `Time/Http/Controllers/AttendanceClosingController.php:84–132`、`Time/Services/{AttendanceRecalculation,AttendanceClosing,TimeFactVersion}Service.php`；T `Time/{AttendanceClosing,AttendanceRecalculation,TimeFactVersion}Test.php`、`Authorization/AttendanceRecalculationRouteProtectionTest.php`，前端 `attendanceRecalculationPanel.spec.ts`；旧“只 202 空操作”已被源码推翻，真实 worker/Redis 未验。

## W07 工资运行、工资条与更正

- **页面 / actor：** `/payroll` 和 run detail，各动作核对 `payroll.run.prepare/review/approve/publish/close/reopen/correct`、run scope/membership、字段权限、MFA step-up（复核及后续敏感命令）。准备、复核、批准、发布四个 actor 分开；付款登记与关闭检查专属权限并只在隔离栈考虑。UI 用 server `allowed_actions` + action authority，而非只按主状态。
- **状态 / 正向数据：** `DRAFT → INPUT_LOCKED → CALCULATED 或 CALCULATED_WITH_BLOCKERS → REVIEWED → APPROVED`（真实 Case/Effect）。发布与付款登记可互换先后，须同时 `payslip_status=PUBLISHED`、`disbursement_status=REGISTERED` 才能 CLOSED；`run.status=PAID` 不代表已发布。登记需 reference 或合规原因，不执行清算。冻结 input hash、Time fact version、有效 terms/active compensation/规则/参数，原始/更正链与发布 YTD 对账一次；核对职员/条目/汇总整数分和导出字节哈希，报告/通知另验。
- **负向 / 清理：** 未准备完成、缺参数/薪资/closed fact、同人越过 SoD、无运行成员权限或超字段权限、只完成发布或登记就关闭，应拒绝或挡在 blockers；不写回原单。发布/发放前 cancel 保留记录，允许范围内双人重开须新快照/哈希；已发布靠 delta correction（不是反向删除），未发布且未付的 correction 才可考虑 void（R3）。
- **源码 / 测试：** F `payroll/pages/PayrollRunDetailPage.vue`、`payroll/components/PayrollActionBar.vue`；B `Payroll/Services/{PayrollStateMachine,ApprovalService,SnapshotService,CorrectionService,ExportService}.php`、`IAM/Authorization/ObjectAllowedActionResolver.php:189–206`；T `Payroll/{PayrollRunLifecycle,PayrollSnapshot,PayrollApprovalWorkflowAdapter,PayrollExport,ClosedExportReceipt,PayrollReopen,CorrectionRun}Test.php`；E `payroll-workspace.spec.ts` 的读/导出场景不代表四 actor 全链。

## W08 招聘、Offer、转入职

- **页面 / actor：** `/recruitment/requests` 与候选人工作台；需求/岗位/候选人/面试/Offer 管理按 `recruitment.requisition/candidate/interview/offer.*`，受派 Workflow 决定不同于 Offer 接受 `recruitment.offer.accept`，显式选择转换上下文；P2/P3 字段与列表范围独立。
- **状态 / 正向数据：** requisition 批准后才开 opening/推进；候选人与 application 区分，不误同名并人；面试与评估是历史。Offer 受派批准 → `ACCEPTED`，其它 open offers 被 `SUPERSEDED`，正向创建唯一 onboarding DRAFT 并固定关联；重复接受/转换以原 ID 收口。只有入职 Effect 后才新增人员/任职，application 最终 `CONVERTED`，IAM 账号数不增。
- **负向 / 停点：** 未批准 Offer、已经关闭需求、重复 application、重复工号或超范围时，无多余 Offer/入职/Employee。需求可以 Close 但不恢复聘用结果；Offer 接受/入职均非可清理试水动作（R3）。
- **源码 / 测试：** F `talent/recruiting/pages/{RequisitionWorkspacePage,CandidateWorkspacePage}.vue`；B `Talent/Services/{RecruitmentService,CandidateApplicationService,RecruitmentOnboardingStateService}.php`、`Talent/EffectHandlers/{RequisitionApproval,OfferApproval}EffectHandler.php`；T `Talent/{RecruitmentClosureContract,OfferOnboardingSinglePath,CandidateApplication}Test.php`、`Lifecycle/RecruitmentToHireTest.php`；E `recruitment-workspace.spec.ts`。

## W09 培训

- **页面 / actor：** `/training`（计划、课程、场次、报名、签到、考试、记录/报表）及员工档案培训记录；分别核对 `training.plan/course/session/enrollment/checkin/exam/completion.manage`、`training.record/report.read`。日期/UTC 瞬时与选人范围见 X05。
- **状态 / 正向数据：** 场次容量在 session 锁内计算，报名 `ENROLLED`，重复同一条；签到记录与报名 status 分开（当前 checkin 不把它强写成 `ATTENDED`）。存在 published exam 时，尝试必须有签到且匹配场次/课程，再以 attempt 的键/来源 hash、score/result 完成；无适用 published exam 的人工完成是另一分支。完成 `COMPLETED`，员工记录/报表/导出核对同一 ID/result/date；取消 `CANCELLED` 保留行、释放名额给别的受试员工，原两键再次报名不是 reactivation。
- **负向 / 清理：** 满员 `TRAINING_CAPACITY_REACHED`、未签到 attempt、考试未发布、没 attempt 就完成、已取消再完成/已完成再取消，分别检查报名/尝试/历史无额外写。取消只在允许的 active enrollment（R2）；场次、考试、签到、完成不能用取消报名擦除（R3）。
- **源码 / 测试：** F `talent/training/components/TrainingSessionsPanel.vue`、`talent/training/pages/TrainingWorkspacePage.vue`；B `Talent/Services/{TrainingService,TrainingLifecycleService,TrainingExamAttemptService}.php`；T `Talent/{TrainingEnrollmentLifecycle,TrainingExamAttemptSource,TrainingExamSession,TrainingWorkspace}Test.php` 和 `Lifecycle/TrainingCapacityConcurrencyTest.php`；E `training-workspace.spec.ts`。

## W10 绩效

- **页面 / actor：** `/performance` 与周期明细；周期/指标/目标/反馈/经理评价的能力与 `performance.calibration.manage/result.publish/appeal.manage/report.read` 分开，经理选 managed subject，工资岗位只取冻结输入。
- **状态 / 正向数据：** active cycle 下 review DRAFT → SUBMITTED，校准保存另外的事实；发布要求全部提交，为每个 review 建不可变 snapshot，重放不复制，发布后评分/校准/目标等被冻结。申诉基于已发布 snapshot 建 Case + `OPEN/APPEALED`，当前模板 `workflow.noop`，不能推断审批后申诉会结案（X03）；已发布 snapshot 和已批准 bonus mapping 的匹配 period 才能成为工资输入。
- **负向 / 清理：** 未齐提交 `REVIEWS_NOT_SUBMITTED`、非发布快照/重复申诉、未授权对象、已发布还试图改分、未批准/不同 period bonus 不得入工资；记录校准前后原评分、snapshot ID/hash、申诉引用与员工财务数。不可撤回发布来清测试（R3）。
- **源码 / 测试：** F `talent/performance/pages/PerformanceWorkspacePage.vue`；B `Talent/Services/{PerformanceCycleService,PerformanceService,PerformanceBonusDirectoryService}.php`，T `Talent/{PerformanceCycle,PerformanceResultSnapshot,PerformanceWorkspace,V25TalentManagedSubject}Test.php`、`Lifecycle/PerformanceAppealTest.php`、`Payroll/PerformanceBonusPayrollTest.php`；E `performance-workspace.spec.ts`。

## W11 公告与通知

- **页面 / actor：** `/notices` 与 `/notifications`；notice read/manage/publish/export、notification read/模板和投递治理能力独立；公告 decision/publish/retract 路由需 MFA enrolled + step-up；收件人与编辑/批准人可不同。
- **状态 / 正向数据：** `DRAFT → PENDING_APPROVAL → APPROVED/REJECTED → PUBLISHED → RETRACTED`，发布用真实 approved Case、冻结 audience 一次，按 revision 写通知；收件人 mark-read 与公告 acknowledge 是不同事实，read/remind 不扩大受众；retract 令旧链接不能继续访问，历史确认保留，next revision 为新 DRAFT。ARCHIVED 文件化历史与 recoverable trash aggregate 不混用。
- **负向 / 清理：** 非当前修订、已回收、无批准/无 publish 权限、未授权受众、重复发布/读取/确认，不得错误推进或复制数据。预置 DRAFT 回收/恢复是 R1，已发布或外部投递不可作为同一闭环；站内成功也不证明外部送达。工资发布两个顺序的通知分别验（X04）。
- **源码 / 测试：** F `reporting/pages/NoticesPage.vue`、`platform/pages/NotificationsPage.vue`；B `Engagement/Services/{NoticeService,NoticeGovernanceService,NoticeAccessPolicy,PayslipNotificationService}.php`；T `Engagement/{NoticeDraftLifecycle,NoticeApprovalProjection,NoticeTrashLifecycle,NoticeReadsAndReminder,NoticeRevisionIntegrity,NotificationDeliveryAndRevocation}Test.php`；E `notice-lifecycle.spec.ts`、`notification-audit.spec.ts`。

## W12 IAM、权限投影与会话

- **页面 / actor：** `/system/{pages,permissions,roles,users}`、账号安全页；不同 governance 权限和 MFA，与业务页面/component/op/后端 capability 四层独立。开 IAM 账号不是员工入职，账号 SELF 范围限会话等明确能力；不得以角色名字或前端按钮判定实际授权。
- **状态 / 正向数据：** 编译资源 → 目录 dry-run / 版本发布 → 角色授权（页/操作、角色范围和字段上限）→ `PUT /v1/users/{id}/role-bindings` 统一绑定写入 → `/me/permissions`、`/me/capabilities` 与页面/动作并集。绑定有效期使用 IAM UTC 日期语义；当前/计划/历史分别查，保留未变 binding identity；采用新权限后校验旧会话被撤销，并保留旧历史、审计和目录版本。菜单隐藏与禁/退役/无页面授予不同。
- **负向 / 硬停点：** stale 目录/对象版本、无明确确认的角色权限缩减或 SoD 风险、范围外对象、超字段上限，按源码预期拒绝、业务/授权快照不变；不构造绕过、不使用现网管理员/现网 IAM 写入。历史 role/control routes 不应作为第二写路径。配置切回不等于撤销审计或恢复旧会话（R3）。
- **源码 / 测试：** F `platform/components/{RoleAuthorizationDrawer,UserRoleDrawer}.vue`、系统 page UI permission 页；B `IAM/Services/{PageAdminService,RoleAuthorizationService,UserRoleBindingService,PageUiPermissionService}.php`、`IAM/Authorization/PermissionProjection.php`；T `IAM/{V27PageAdminApi,V27PageUiPermissionApi,RoleAuthorizationApi,RoleAuthorizationConcurrency,V27UserRoleBindingApi,V27PermissionProjection,MePermissions}Test.php`、`Authorization/BindingValidityHttpTest.php`；E `v27-frontend-business-permission.spec.ts`（读冻结版本源，非工作树）。

[跨模块矩阵](workflow-mc01-mc18.md) · [归档历史与缺漏](workflow-gaps-and-archive.md)
