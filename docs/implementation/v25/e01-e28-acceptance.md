# FactoryHR V2.5 — E01–E28 Acceptance Evidence

- **Date:** 2026-11-30 (Asia/Singapore)
- **Branch:** `v25-e04-e06`
- **Authority:** `docs/implementation/v25/00-baseline/v25-authority/05_AI分模块执行计划与生产验收.md` (SHA-256 `b4056977f8486d18ceb2ab8af5a29a6e22fe79c4be39fc0d46f527d9b2b64380`)
- **Clean real browser:** PASS 60/60, 0 failed, 0 skipped
- **Upgrade real browser:** PASS 60/60, 0 failed, 0 skipped
- **Full gate matrix:** PASS 22/22
- **Result:** 28/28 PASS

| ID | 场景 | 结论 | 证据 |
|---|---|---|---|
| E01 | 空库部署 | PASS | `backend/tests/Feature/Install/InstallCommandTest.php`（空库仅 1 超管、幂等不改密码）；`InstallAndDemoGuardTest`；`docs/evidence/v25/step13/gate-all.log`；真实栈 `/v1/health`。无外网 CDN：`audit_user_copy`/构建产物无远程字体。 |
| E02 | 无任职超管登录 | PASS | `NoActiveEmploymentTest`；`frontend/tests/e2e/real/self-service.spec.ts`（管理 actor 无业务自助面）；`platform-workspaces.spec.ts`。 |
| E03 | 角色管理 | PASS | `UserRoleAssignmentApiTest`（撤权即删 bundle+replay+revoke sessions）；`SessionRevocationTest`；`role-matrix.spec.ts` 五角色真实浏览器。 |
| E04 | 批量初始化部门/岗位 | PASS | `OrganizationImportHandlersTest`（缺父/环/零写入）；`PositionGradeValidationTest`（未知/停用职级拒绝，HTTP+导入+commit 重校验）；`import-update.spec.ts` 真实岗位导入拒绝未知职级。 |
| E05 | 员工模板导入 | PASS | `ImportPlatformTest`（工号 0007、同名、预检零业务写、提交后 IAM 账号不增加）。 |
| E06 | 重复/更新导入 | PASS | 九域 `*UpdateImportTest`；`ImportUpdateSafetyTest`（重复键 IMPORT_DUPLICATE_KEY）；清空确认 `import-clear-confirm`；`import-update.spec.ts` 真实更新+空白保留+确认清空+重放。 |
| E07 | 员工对象选择 | PASS | `frontend/tests/unit/objectPickers.spec.ts`（工号检索、跨页多选、无手输回退、403/空/网络态）；服务端越权 ID 拒绝见 `EmployeeUpdateImportTest`/`TimeHttpAuthorizationTest`。 |
| E08 | 主数据时态 | PASS | `AsOfQueryTest`、`AssignmentTimelineTest`（未来调岗今日不生效、历史 as-of）；`AttendanceOperationsTest`（终止/归档不能新排班）。 |
| E09 | 合同及薪资 | PASS | `ContractImportHandlerTest`、`ContractUpdateImportTest`（同任职/跨员工拒绝、草稿版本）；`CompensationImportHandler` 关联员工详情。 |
| E10 | 导入打卡及排班 | PASS | `TimeImportHandlersTest`（打卡去重键、UTC）；`AttendanceOperationsTest`/`AttendanceClosingTest`（日结果→异常→更正→月结、锁定月不可改）；`PunchUpdateImportTest`（更新只建更正申请，原始打卡字节不变）。 |
| E11 | HR登记员工请假 | PASS | `LeavePolicyAndOnBehalfTest`；`time-managed-subjects.spec.ts`（HR 无任职选员工、预览/提交/重放）；`LeaveWorkspace` 单测（切换员工清空旧余额）。 |
| E12 | HR登记自己也是员工 | PASS | `LeavePolicyAndOnBehalfTest::test_management_registration_accepts_the_actor_as_an_explicit_subject`；`test_self_actor_cannot_switch_subject_but_management_can_select_the_actor_explicitly`。 |
| E13 | 加班与调休 | PASS | `OvertimeSettlementTest`（PAY/TIMEOFF 互斥、幂等、单条账本）；`OvertimeFrozenPeriodTest`；`ReversalTest`（撤销补偿）。 |
| E14 | 出差 | PASS | `TravelRequestTest`/`TravelChangeTest`（服务端从记录解析 subject）；`TravelAttendanceLinkTest`（未批准不计勤）；`TravelPolicyExpenseTest`。 |
| E15 | 薪资快照 | PASS | `PayrollSnapshotTest`（三方版本、假期/加班/福利/绩效输入冻结）；`PayrollCompensationPendingTest`（缺输入阻断而非 0）。 |
| E16 | 月中调薪 | PASS | `PayrollSnapshotTest::test_mid_month_compensation_segments_weight_base_salary_by_working_days`；`PayrollSchemeRuleExecutionTest`（精确整数分）。 |
| E17 | 关账后更正 | PASS | `PayrollRunLifecycleTest::test_published_payslip_and_lines_are_immutable`；`CorrectionRunTest`（delta、YTD、可冲正重试）；`PayrollReopenTest`。 |
| E18 | 工资条权限 | PASS | `ManagementPayslipTest`（run 成员、P3、非成员 404、P2 隐藏金额、导出 HIDDEN、self 未放宽）；`payroll-benefits-management.spec.ts` 真实浏览器。 |
| E19 | 社保福利 | PASS | `BenefitTest`（版本/基数 append-only、非法费率与小数分拒绝）；`BenefitVersionHistoryTest`；`BenefitPayrollInputTest`（冲销净额、重复冲销拒绝）；`PayrollImportHandlersTest`。 |
| E20 | 招聘转入职 | PASS | `CandidateImportHandlerTest`（模板导入、重复联系人拒绝）；`RecruitmentToHireTest`（off 录用重复转换幂等、无账号生成）。 |
| E21 | 绩效与培训 | PASS | `PerformanceResultSnapshotTest`（参与/评分/发布/申诉、发布后冻结）；`PerformanceBonusPayrollTest`（映射开关消费）；`TrainingEnrollmentTest`（报名/完成，不产生工资）。 |
| E22 | 审批效果 | PASS | `ApprovedNotEffectiveTest`（审批通过但 effect 失败显示待处理）；`EffectIdempotencyTest`（重试仅一次）；`WorkflowCenterTest` + 真实浏览器决定拒绝。 |
| E23 | 公告通知 | PASS | `NoticeAudienceTest`/`NoticeReadsAndReminderTest`（受众、撤回、无伪造已读）；`notification-audit.spec.ts` 真实通知收件箱。 |
| E24 | 看板与报表 | PASS | `DashboardConsistencyTest`（人数/下钻同日同范围）；`V25ManagementScopeTest`、`V25ReportAuthorizationTest`、`ExportScopeTest`（无权聚合不泄露）。 |
| E25 | 导入安全 | PASS | `ImportPlatformSecurityTest`（模板版本、超限、宏/公式/外链、错误文件授权与转义、预检后撤权 403、重试仅失败行）；`ImportPlatformTest` 历史域隔离。 |
| E26 | 全局视觉 | PASS | `release-browser-matrix.spec.ts`：37 路由 × 1440/1920/1280/1024 截图、200% 缩放、键盘、reduced-motion、真实 FormDrawer/FormDialog 焦点与 Escape；`evidence/v25/release-browser-final-{clean,upgrade}/` 153 张截图。 |
| E27 | 断网与异常 | PASS | `registry-audit.spec.ts`（真实栈无 5xx/伪造空数据）；`importWizard.spec.ts`（网络失败显示重试、不造假）；分页 `PaginationScopeTest`、`EmployeeListPage.spec.ts`；上传/提交幂等键防重复写。 |
| E28 | 安装升级与恢复 | PASS | 升级栈 `factoryhr_v25_upgrade` 前向迁移保留 12 任职/2 合同/1 原始工资批次/46 审计；`MigrationRehearsalTest`/`MigrationReconciliationTest`/`MigrationCommandsTest`；双环境 60/60 真实浏览器；备份源 `upgrade-source-v24-synthetic.sql.gz`（gzip 校验通过）+ 恢复计数对账。 |

## Notes

- E26 screenshot inventory is the regenerated 60-test run; the two new E04/E06 tests add real browser proof.
- E06 covers all nine import domains (employee, department, position, contract, punch, leave opening, compensation, benefit, candidate).
- Punch update creates a real attendance correction Case; `punch_records` stays immutable evidence, matching E10.
- Every row above cites an executed test or a committed evidence artifact; no row is PASS by static inspection alone.
