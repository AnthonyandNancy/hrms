# V2.7 Frontend Business Permission Inventory

- Baseline: `ba52aaaf`
- Scanner date: 2026-12-05
- Registered routes: 24 (4 base + 34 business/platform/detail)
- Generated page actions: 206 across 31 page codes
- Scope: business-facing buttons, tabs, sections, import/export, approval/review, publish/archive/restore/assignment. Excluded: search, filter, pagination, refresh, reset, cancel, ordinary sort, layout and disclosure controls.

## Task 0 findings

- The existing frontend uses backend capabilities (`session.can()` / `CapabilityGate` / `ActionGate`) for most business visibility. It does not have an exact UI `permission_key + operation` catalog.
- The generated action manifest is a backend action contract, not a UI business catalog. Its page coverage is 31 page codes; several registered business pages have no generated action rows.
- The current role authorization service rejects a selected page without its read capability (`PAGE_READ_REQUIRED`) and an action capability without an owning page (`PAGE_REQUIRED_FOR_ACTION`). Task 3 must add UI-operation semantics without granting backend capabilities.
- `ui_business_permissions` and `role_ui_permissions` do not yet exist. No current table may be treated as either catalog.
- Current page access checks are in `frontend/src/router/index.ts` (`canPage` + capability); current content checks are ad hoc in page components. Directory/menu visibility remains display-only.
- No UI permission consumer is currently registered in the action manifest or page registry. Task 6 inventory rows below are therefore migration work items, not evidence that the new controls already exist.

## Registered pages and controls

| Page code | Path | Kind | Component | Existing gate | Generated actions | Buttons | Tabs | session.can keys | UI business scope to classify |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `dashboard` | `/dashboard` | workspace | `frontend/src/modules/reporting/pages/DashboardPage.vue` | page capability:`reporting.dashboard.read`; 7 session.can | 0 | 1 | 0 | reporting.dashboard.read, recruitment.candidate.read, payroll.run.read, workflow.case.read, time.leave.read, people.contract.read, people.employee.read | page business actions/tabs/sections; see generated action rows |
| `reports` | `/reports` | workspace | `frontend/src/modules/reporting/pages/ReportsPage.vue` | page capability:`reporting.export`; requiredRead:`reporting.report.read`; 2 session.can; 4 component gates | 2 | 1 | 0 | reporting.report.read, reporting.export | page business actions/tabs/sections; see generated action rows |
| `hr-employees` | `/hr/employees` | workspace | `frontend/src/modules/people/pages/EmployeeListPage.vue` | page capability:`people.employee.read` | 4 | 0 | 0 | - | page business actions/tabs/sections; see generated action rows |
| `employee-detail` | `/hr/employees/:id` | detail | `frontend/src/modules/people/pages/EmployeeDetailPage.vue` | page capability:`people.employee.read` | 20 | 0 | 0 | - | page sections/actions; see generated action rows |
| `hr-departments` | `/hr/departments` | workspace | `frontend/src/modules/people/pages/DepartmentTreePage.vue` | page capability:`org.unit.read` | 4 | 0 | 0 | - | page business actions/tabs/sections; see generated action rows |
| `hr-positions` | `/hr/positions` | workspace | `frontend/src/modules/people/pages/PositionCatalogPage.vue` | page capability:`org.position.read` | 4 | 0 | 0 | - | page business actions/tabs/sections; see generated action rows |
| `hr-movements` | `/hr/movements` | workspace | `frontend/src/modules/people/pages/MovementListPage.vue` | page capability:`lifecycle.case.read` | 7 | 0 | 0 | - | page business actions/tabs/sections; see generated action rows |
| `hr-movements-by-id` | `/hr/movements/:id` | detail | `frontend/src/modules/people/pages/MovementDetailPage.vue` | page capability:`lifecycle.case.read` | 0 | 0 | 0 | - | page sections/actions; see generated action rows |
| `hr-contracts` | `/hr/contracts` | workspace | `frontend/src/modules/people/pages/ContractLedgerPage.vue` | page capability:`people.contract.read` | 3 | 0 | 0 | - | page business actions/tabs/sections; see generated action rows |
| `hr-contracts-by-id` | `/hr/contracts/:id` | detail | `frontend/src/modules/people/pages/ContractDetailPage.vue` | page capability:`people.contract.read` | 3 | 0 | 0 | - | page sections/actions; see generated action rows |
| `attendance` | `/attendance` | workspace | `frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue` | page capability:`time.attendance.read`; 10 session.can; 4 component gates | 9 | 3 | 0 | time.attendance.read, time.attendance.manage, time.attendance.correct.request, time.punch.read, time.attendance.export, time.attendance.rule.read, time.shift.read, time.shift.schedule.read, time.attendance.device.read | page business actions/tabs/sections; see generated action rows |
| `leave` | `/leave` | workspace | `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue` | page capability:`time.leave.read`; 10 session.can | 8 | 6 | 0 | time.leave.read, time.leave.request, time.leave.request.cancel, time.leave.ledger.read, time.leave.type.manage, time.leave.policy.manage, time.leave.policy.read, time.leave.request.on-behalf, time.leave.admin | page business actions/tabs/sections; see generated action rows |
| `travel` | `/travel` | workspace | `frontend/src/modules/time/travel/pages/TravelWorkspacePage.vue` | page capability:`time.travel.read`; 8 session.can | 6 | 1 | 0 | time.travel.read, time.travel.request, time.travel.approve, time.travel.policy.read, time.travel.policy.manage, time.travel.expense, time.travel.expense.manage | page business actions/tabs/sections; see generated action rows |
| `payroll` | `/payroll` | workspace | `frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue` | page capability:`payroll.run.read`; 3 session.can | 11 | 1 | 0 | payroll.run.read, payroll.payslip.read, payroll.report.read | page business actions/tabs/sections; see generated action rows |
| `payroll-run-detail` | `/payroll/runs/:id` | detail | `frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue` | page capability:`payroll.run.read`; 3 session.can | 12 | 12 | 0 | payroll.run.read, payroll.export, payroll.run.correct | page sections/actions; see generated action rows |
| `performance` | `/performance` | workspace | `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue` | page capability:`performance.cycle.read`; 3 session.can | 5 | 7 | 0 | performance.cycle.read, performance.cycle.manage, performance.result.publish | page business actions/tabs/sections; see generated action rows |
| `recruitment-requests` | `/recruitment/requests` | workspace | `frontend/src/modules/talent/recruiting/pages/RequisitionWorkspacePage.vue` | page capability:`recruitment.requisition.read`; 2 session.can | 4 | 7 | 0 | recruitment.requisition.read, recruitment.requisition.manage | page business actions/tabs/sections; see generated action rows |
| `recruitment-candidates` | `/recruitment/candidates` | workspace | `frontend/src/modules/talent/recruiting/pages/CandidateWorkspacePage.vue` | page capability:`recruitment.candidate.read`; 4 session.can | 7 | 6 | 0 | recruitment.candidate.read, recruitment.candidate.manage, recruitment.requisition.read, recruitment.candidate.import | page business actions/tabs/sections; see generated action rows |
| `recruitment-candidates-by-id` | `/recruitment/candidates/:id` | detail | `frontend/src/modules/talent/recruiting/pages/CandidateDetailPage.vue` | page capability:`recruitment.candidate.read`; 9 session.can | 3 | 1 | 1 | recruitment.candidate.read, recruitment.candidate.convert, recruitment.offer.manage, recruitment.evaluation.manage, recruitment.communication.manage, recruitment.talent-pool.manage, recruitment.candidate.manage, recruitment.interview.manage, recruitment.offer.accept | page sections/actions; see generated action rows |
| `notices` | `/notices` | workspace | `frontend/src/modules/reporting/pages/NoticesPage.vue` | page capability:`engagement.notice.read`; 5 session.can; 26 component gates | 15 | 20 | 0 | engagement.notice.read, engagement.notice.manage, engagement.notice.publish, engagement.notice.export, iam.role.read | page business actions/tabs/sections; see generated action rows |
| `account` | `/account` | governance | `frontend/src/modules/platform/pages/AccountSecurityPage.vue` | page capability:`iam.session.manage`; 5 session.can | 6 | 9 | 0 | iam.session.manage | page business actions/tabs/sections; see generated action rows |
| `system-users` | `/system/users` | governance | `frontend/src/modules/platform/pages/SystemUsersPage.vue` | page capability:`iam.user.read`; 1 session.can; 16 component gates | 7 | 11 | 0 | iam.user.read | page business actions/tabs/sections; see generated action rows |
| `workflow` | `/workflow` | governance | `frontend/src/modules/platform/pages/WorkflowCenterPage.vue` | page capability:`workflow.case.read`; 1 session.can | 4 | 3 | 0 | workflow.case.read | page business actions/tabs/sections; see generated action rows |
| `workflow-case-detail` | `/workflow/cases/:id` | detail | `frontend/src/modules/platform/workflow/pages/WorkflowCaseDetailPage.vue` | page capability:`workflow.case.read`; requiredRead:`platform.settings.read`; 3 session.can | 0 | 11 | 0 | workflow.case.read, workflow.case.decide, workflow.case.admin | page sections/actions; see generated action rows |

## Generated action contract by page

### `account` (6)

- `account.mfa.confirm` — 确认动态口令 — backend `iam.session.manage` — `POST /v1/auth/mfa/totp/confirm`
- `account.mfa.disable` — 停用双因素认证 — backend `iam.session.manage` — `POST /v1/auth/mfa/totp/disable`
- `account.mfa.enroll` — 绑定动态口令 — backend `iam.session.manage` — `POST /v1/auth/mfa/totp/enroll`
- `account.password.change` — 修改登录密码 — backend `iam.session.manage` — `POST /v1/auth/password`
- `account.sessions.revoke` — 撤销会话 — backend `iam.session.manage` — `DELETE /v1/auth/sessions/{id}`
- `account.sessions.revoke.all` — 退出全部会话 — backend `iam.session.manage` — `POST /v1/auth/logout-all`

### `attendance` (9)

- `attendance.correction.request` — 发起补卡 — backend `time.attendance.correct.request` — `POST /v1/time/attendance/corrections`
- `attendance.rule.publish` — 发布考勤规则版本 — backend `time.attendance.rule.manage` — `POST /v1/time/attendance/rules`
- `attendance.shift.create` — 创建班次 — backend `time.shift.manage` — `POST /v1/time/shifts`
- `attendance.shift.version` — 发布班次新版本 — backend `time.shift.manage` — `PATCH /v1/time/shifts/{id}`
- `attendance.shift.disable` — 停用班次 — backend `time.shift.manage` — `POST /v1/time/shifts/{id}/disable`
- `attendance.schedule.create` — 保存排班 — backend `time.shift.schedule.manage` — `POST /v1/time/shift-schedules`
- `attendance.close` — 考勤关账 — backend `time.attendance.manage` — `POST /v1/time/attendance/closings`
- `attendance.reopen` — 重开考勤月结 — backend `time.attendance.reopen` — `POST /v1/time/attendance/closings/{id}/reopen`
- `attendance.recalculate` — 重算考勤月 — backend `time.attendance.manage` — `POST /v1/time/attendance/recalculate`

### `benefits` (5)

- `benefit.plan.create` — 创建福利方案版本 — backend `benefit.manage` — `POST /v1/benefits/plans`
- `benefit.enrollment.create` — 新增参保登记 — backend `benefit.manage` — `POST /v1/benefits/enrollments`
- `benefit.transaction.record` — 登记福利发放 — backend `benefit.manage` — `POST /v1/benefits/transactions`
- `benefit.transaction.reverse` — 冲销福利缴款 — backend `benefit.manage` — `POST /v1/benefits/transactions/{id}/reverse`
- `payrollv1_payroll_statutory_parameters_post` — 新增法定参数版本 — backend `payroll.parameters.manage` — `POST /v1/payroll/statutory-parameters`

### `employee-detail` (20)

- `employee.detail.archive` — 归档员工 — backend `people.employee.archive` — `DELETE /v1/employees/{employment_id}`
- `employee.detail.assign` — 调整任职 — backend `people.assignment.manage` — `POST /v1/employments/{employment_id}/assignments`
- `employee.detail.restore` — 恢复员工 — backend `people.employee.restore` — `POST /v1/employees/{employment_id}/restore`
- `employee.change.submit` — 提交资料变更审批 — backend `people.employee.manage` — `POST /v1/employees/{employmentId}/change_requests/{id}/submit`
- `employee.profile.education.retire` — 退役子档案记录 — backend `people.employee.manage` — `DELETE /v1/employees/{employmentId}/education/{id}`
- `employee.profile.experiences.retire` — 退役子档案记录 — backend `people.employee.manage` — `DELETE /v1/employees/{employmentId}/experiences/{id}`
- `employee.profile.contacts.retire` — 退役子档案记录 — backend `people.employee.manage` — `DELETE /v1/employees/{employmentId}/contacts/{id}`
- `employee.profile.certificates.retire` — 退役子档案记录 — backend `people.employee.manage` — `DELETE /v1/employees/{employmentId}/certificates/{id}`
- `deleteDocument` — 删除员工附件 — backend `people.employee.manage` — `DELETE /v1/documents/{document_id}`
- `uploadEmploymentDocumentFile` — 上传员工附件 — backend `people.document.read` — `POST /v1/employments/{employment_id}/document-files`
- `updateEmployeeCertificates` — 更新员工证书 — backend `people.employee.manage` — `PATCH /v1/employees/{employmentId}/certificates/{id}`
- `updateEmployeeChangeRequests` — 更新资料变更申请 — backend `people.employee.manage` — `PATCH /v1/employees/{employmentId}/change_requests/{id}`
- `updateEmployeeContacts` — 更新员工联系人 — backend `people.employee.manage` — `PATCH /v1/employees/{employmentId}/contacts/{id}`
- `updateEmployeeEducation` — 更新教育经历 — backend `people.employee.manage` — `PATCH /v1/employees/{employmentId}/education/{id}`
- `updateEmployeeExperiences` — 更新工作经历 — backend `people.employee.manage` — `PATCH /v1/employees/{employmentId}/experiences/{id}`
- `createEmployeeCertificates` — 新增员工证书 — backend `people.employee.manage` — `POST /v1/employees/{employmentId}/certificates`
- `createEmployeeChangeRequests` — 新增资料变更申请 — backend `people.employee.manage` — `POST /v1/employees/{employmentId}/change_requests`
- `createEmployeeContacts` — 新增员工联系人 — backend `people.employee.manage` — `POST /v1/employees/{employmentId}/contacts`
- `createEmployeeEducation` — 新增教育经历 — backend `people.employee.manage` — `POST /v1/employees/{employmentId}/education`
- `createEmployeeExperiences` — 新增工作经历 — backend `people.employee.manage` — `POST /v1/employees/{employmentId}/experiences`

### `hr-contracts` (3)

- `people.contracts.create` — 签订劳动合同 — backend `people.contract.manage` — `POST /v1/employments/{employmentId}/contracts`
- `createContractTemplate` — 新增合同模板 — backend `people.contract.template.manage` — `POST /v1/contract-templates`
- `publishContractTemplate` — 发布合同模板 — backend `people.contract.template.manage` — `POST /v1/contract-templates/{id}/publish`

### `hr-contracts-by-id` (3)

- `people.contract.detail.amend` — 新增合同变更 — backend `people.contract.amend` — `POST /v1/employment-contracts/{id}/amendments`
- `people.contract.detail.terminate` — 终止劳动合同 — backend `people.contract.terminate` — `POST /v1/employment-contracts/{id}/terminate`
- `people.contract.detail.activate` — 激活劳动合同 — backend `people.contract.manage` — `POST /v1/employment-contracts/{id}/activate`

### `hr-departments` (4)

- `org.departments.create` — 新建部门 — backend `org.unit.manage` — `POST /v1/departments`
- `org.departments.move` — 调整部门层级 — backend `org.unit.manage` — `PATCH /v1/departments/{id}`
- `org.departments.remove.member` — 移除部门成员 — backend `org.unit.manage` — `DELETE /v1/departments/{id}/members/{employmentId}`
- `addDepartmentMember` — 添加部门成员 — backend `org.unit.manage` — `POST /v1/departments/{id}/members`

### `hr-employees` (4)

- `people.employee.import.upload` — 导入员工主数据 — backend `platform.import.job.manage` — `POST /v1/imports/jobs`
- `hr.employees.create.employment` — 新建任职 — backend `people.employee.manage` — `POST /v1/employments`
- `hr.employees.contract.create` — 签订劳动合同 — backend `people.contract.manage` — `POST /v1/employments/{employmentId}/contracts`
- `onboardEmployee` — 发起员工入职 — backend `people.employee.manage` — `POST /v1/employees/onboard`

### `hr-movements` (7)

- `lifecycle.onboarding.create` — 发起入职 — backend `lifecycle.onboarding.manage` — `POST /v1/lifecycle/onboarding`
- `lifecycle.probation.create` — 发起转正 — backend `lifecycle.probation.manage` — `POST /v1/lifecycle/probation-confirmations`
- `lifecycle.transfer.create` — 发起调岗 — backend `lifecycle.transfer.manage` — `POST /v1/lifecycle/transfers`
- `lifecycle.salary-change.create` — 发起调薪 — backend `lifecycle.terms.manage` — `POST /v1/lifecycle/salary-changes`
- `lifecycle.offboarding.create` — 发起离职 — backend `lifecycle.offboard.manage` — `POST /v1/lifecycle/offboardings`
- `lifecycle.secondment.create` — 发起借调 — backend `lifecycle.secondment.manage` — `POST /v1/lifecycle/secondments`
- `lifecycle.checklist.update` — 更新入职任务 — backend `lifecycle.checklist.manage` — `PATCH /v1/onboarding-tasks/{id}`

### `hr-positions` (4)

- `org.positions.create` — 新增岗位 — backend `org.position.manage` — `POST /v1/positions`
- `org.positions.edit` — 编辑岗位 — backend `org.position.manage` — `PATCH /v1/positions/{id}`
- `org.positions.requirements.version` — 追加任职资格版本 — backend `org.position.qualification.manage` — `POST /v1/positions/{id}/requirements`
- `org.positions.grade.upsert` — 维护岗位职级 — backend `org.position.grade.manage` — `POST /v1/positions/grades`

### `leave` (8)

- `leave.type.create` — 新增假期类型 — backend `time.leave.type.manage` — `POST /v1/time/leave/types`
- `leave.type.update` — 编辑假期类型 — backend `time.leave.type.manage` — `PATCH /v1/time/leave/types/{id}`
- `leave.policy.create` — 发布假期规则版本 — backend `time.leave.policy.manage` — `POST /v1/time/leave/policies`
- `leave.policy.retire` — 停用假期规则版本 — backend `time.leave.policy.manage` — `POST /v1/time/leave/policies/{id}/retire`
- `leave.request.on-behalf` — 代员工申请请假 — backend `time.leave.request.on-behalf` — `POST /v1/time/leave/requests/on-behalf`
- `leave.request.cancel` — 撤回请假申请 — backend `time.leave.request.cancel` — `POST /v1/time/leave/requests/{caseId}/cancel`
- `leave.request.revoke` — 销假冲正 — backend `time.leave.admin` — `POST /v1/time/leave/requests/{caseId}/revoke`
- `leave.request.self` — 提交本人请假 — backend `time.leave.request` — `POST /v1/time/leave/requests`

### `notices` (15)

- `engagement.notices.archive` — 归档公告 — backend `engagement.notice.manage` — `POST /v1/engagement/notices/{notice}/archive`
- `engagement.notices.create` — 保存公告草稿 — backend `engagement.notice.manage` — `POST /v1/engagement/notices`
- `engagement.notices.trash` — 移入回收站 — backend `engagement.notice.manage` — `DELETE /v1/engagement/notices/{notice}`
- `engagement.notices.restore-trash` — 从回收站恢复公告 — backend `engagement.notice.manage` — `POST /v1/engagement/notices/{notice}/restore-trash`
- `engagement.notices.restore` — 恢复公告 — backend `engagement.notice.manage` — `POST /v1/engagement/notices/{notice}/restore`
- `engagement.notices.update` — 保存公告草稿 — backend `engagement.notice.manage` — `PATCH /v1/engagement/notices/{notice}`
- `engagement.notices.create-revision` — 创建下一版公告草稿 — backend `engagement.notice.manage` — `POST /v1/engagement/notices/{notice}/revisions`
- `engagement.notices.submit` — 提交公告审批 — backend `engagement.notice.manage` — `POST /v1/engagement/notices/{notice}/submit`
- `engagement.notices.decide` — 公告审批决定 — backend `engagement.notice.publish` — `POST /v1/engagement/notices/{notice}/decision`
- `engagement.notices.publish-approved` — 发布已批准公告 — backend `engagement.notice.publish` — `POST /v1/engagement/notices/{notice}/publish`
- `engagement.notices.retract` — 撤回公告 — backend `engagement.notice.publish` — `POST /v1/engagement/notices/{notice}/retract`
- `engagement.notices.remind` — 催阅未读受众 — backend `engagement.notice.manage` — `POST /v1/engagement/notices/{notice}/remind`
- `engagement.notice-templates.create` — 发布公告模板版本 — backend `engagement.notice.manage` — `POST /v1/engagement/notice-templates`
- `engagement.notices.audience-preview` — 预览公告受众 — backend `engagement.notice.manage` — `POST /v1/engagement/notices/audience-preview`
- `engagementNoticesAcknowledge` — 确认公告 — backend `engagement.notice.read` — `POST /v1/engagement/notices/{notice}/acknowledge`

### `notifications` (2)

- `notifications.delivery.retry` — 重试消息投递 — backend `notification.delivery.manage` — `POST /v1/notifications/deliveries/{id}/retry`
- `engagementNotificationsRead` — 标记通知已读 — backend `notification.read` — `POST /v1/engagement/notifications/{notification}/read`

### `overtime` (6)

- `overtime.policy.create` — 新建加班规则版本 — backend `time.overtime.manage` — `POST /v1/time/overtime/policies`
- `overtime.policy.retire` — 停用加班规则版本 — backend `time.overtime.manage` — `POST /v1/time/overtime/policies/{id}/retire`
- `overtime.request.confirm` — 确认加班时长 — backend `time.overtime.confirm` — `POST /v1/time/overtime/requests/{id}/confirm`
- `overtime.request.approve` — 审批加班申请 — backend `time.overtime.manage` — `POST /v1/time/overtime/requests/{id}/approve`
- `overtime.settlement.create` — 结算加班 — backend `time.overtime.settle` — `POST /v1/overtime/records/{recordId}/settlements`
- `overtime.request.self` — 提交本人加班 — backend `time.overtime.request` — `POST /v1/time/overtime/requests`

### `payroll` (11)

- `payroll.item.create` — 新增薪资项目 — backend `payroll.run.prepare` — `POST /v1/payroll/items`
- `payroll.item.version` — 复制薪资项目为新版本 — backend `payroll.run.prepare` — `POST /v1/payroll/items/{id}/versions`
- `payroll.item.retire` — 停用薪资项目 — backend `payroll.run.prepare` — `POST /v1/payroll/items/{id}/retire`
- `payroll.scheme.create` — 新建薪酬方案 — backend `payroll.run.prepare` — `POST /v1/payroll/schemes`
- `payroll.rule-version.create` — 创建薪酬规则版本 — backend `payroll.run.prepare` — `POST /v1/payroll/scheme-items/{id}/rules`
- `payroll.rule-version.publish` — 发布薪酬规则版本 — backend `payroll.run.prepare` — `POST /v1/payroll/rules/{id}/publish`
- `payroll.rule-version.retire` — 退役薪酬规则版本 — backend `payroll.run.prepare` — `POST /v1/payroll/rules/{id}/retire`
- `payroll.compensation.create` — 新增薪资档案版本 — backend `payroll.compensation.manage` — `POST /v1/payroll/employee-plans`
- `payroll.run.create` — 创建工资批次 — backend `payroll.run.prepare` — `POST /v1/payroll/runs`
- `payroll.run.publish` — 发布工资批次 — backend `payroll.run.publish` — `POST /v1/payroll/runs/{id}/publish`
- `payroll.run.review` — 复核工资批次 — backend `payroll.run.review` — `POST /v1/payroll/runs/{id}/review`

### `payroll-run-detail` (12)

- `payroll.run.detail.lock-inputs` — 锁定计薪数据 — backend `payroll.run.prepare` — `POST /v1/payroll/runs/{id}/lock-inputs`
- `payroll.run.detail.calculate` — 试算工资批次 — backend `payroll.run.prepare` — `POST /v1/payroll/runs/{id}/calculate`
- `payroll.run.detail.review` — 复核工资批次 — backend `payroll.run.review` — `POST /v1/payroll/runs/{id}/review`
- `payroll.run.detail.approve` — 审批工资批次 — backend `payroll.run.approve` — `POST /v1/payroll/runs/{id}/approve`
- `payroll.run.detail.publish` — 发布工资批次 — backend `payroll.run.publish` — `POST /v1/payroll/runs/{id}/publish`
- `payroll.run.detail.cancel` — 取消工资批次 — backend `payroll.run.prepare` — `POST /v1/payroll/runs/{id}/cancel`
- `payroll.run.detail.reopen` — 重开工资批次 — backend `payroll.run.reopen` — `POST /v1/payroll/runs/{id}/reopen`
- `payroll.run.detail.correct` — 创建冲正批次 — backend `payroll.run.correct` — `POST /v1/payroll/runs/{id}/corrections`
- `payroll.run.detail.void-correction` — 作废未支付更正 — backend `payroll.run.correct` — `POST /v1/payroll/runs/{id}/corrections/void`
- `payroll.run.detail.mark-paid` — 登记工资发放 — backend `payroll.run.close` — `POST /v1/payroll/runs/{id}/mark-paid`
- `payroll.run.detail.close` — 关闭工资批次 — backend `payroll.run.close` — `POST /v1/payroll/runs/{id}/close`
- `payroll.run.detail.assign-member` — 预分配工资批次成员 — backend `payroll.run.prepare` — `POST /v1/payroll/runs/{id}/members`

### `performance` (5)

- `performance.cycle.publish` — 发布绩效结果 — backend `performance.result.publish` — `POST /v1/performance/cycles/{id}/publish`
- `performance.bonus-mapping.create` — 创建绩效奖金映射 — backend `performance.result.publish` — `POST /v1/performance/bonus-mappings`
- `performance.bonus-mapping.approve` — 审批绩效奖金映射 — backend `performance.result.publish` — `POST /v1/performance/bonus-mappings/{id}/approve`
- `performance.cycle.create` — 新建绩效周期 — backend `performance.cycle.manage` — `POST /v1/performance/cycles`
- `performance.appeal.create` — 提交绩效申诉 — backend `performance.appeal.manage` — `POST /v1/performance/reviews/{id}/appeals`

### `performance-cycle-detail` (3)

- `performanceReviewsStore` — 新增绩效评估 — backend `performance.review.manage` — `POST /v1/performance/reviews`
- `calibratePerformanceReview` — 校准绩效评估 — backend `performance.calibration.manage` — `POST /v1/performance/reviews/{id}/calibration`
- `performanceReviewsSubmit` — 提交绩效评估 — backend `performance.review.submit` — `POST /v1/performance/reviews/{id}/submit`

### `recruitment-candidates` (7)

- `recruitment.candidates.move.stage` — 推进候选人阶段 — backend `recruitment.candidate.manage` — `PATCH /v1/recruitment/candidates/{id}/stage`
- `recruitment.applications.create` — 新增应聘申请 — backend `recruitment.candidate.manage` — `POST /v1/recruitment/candidates/{id}/applications`
- `recruitment.offers.accept` — 接受录用通知 — backend `recruitment.offer.accept` — `POST /v1/recruitment/offers/{id}/accept`
- `recruitment.candidates.convert` — 录用转入职 — backend `recruitment.candidate.convert` — `POST /v1/recruitment/candidates/{id}/convert`
- `recruitment.candidates.import` — 导入候选人 — backend `recruitment.candidate.import` — `POST /v1/recruitment/candidates/imports`
- `recruitment.candidates.talent-pool` — 加入人才库 — backend `recruitment.talent-pool.manage` — `POST /v1/recruitment/candidates/{id}/talent-pool`
- `recruitment.offers.create` — 创建 Offer — backend `recruitment.offer.manage` — `POST /v1/recruitment/offers`

### `recruitment-candidates-by-id` (3)

- `recruitmentCandidateCommunicationsStore` — 记录候选人沟通 — backend `recruitment.communication.manage` — `POST /v1/recruitment/candidates/{id}/communications`
- `recruitmentCandidateEvaluationsStore` — 记录候选人评估 — backend `recruitment.evaluation.manage` — `POST /v1/recruitment/candidates/{id}/evaluations`
- `recruitmentInterviewsStore` — 安排候选人面试 — backend `recruitment.interview.manage` — `POST /v1/recruitment/candidates/{id}/interviews`

### `recruitment-requests` (4)

- `recruitment.requisitions.close` — 关闭招聘需求 — backend `recruitment.requisition.manage` — `POST /v1/recruitment/requisitions/{id}/close`
- `recruitment.requisitions.create` — 发起招聘需求 — backend `recruitment.requisition.manage` — `POST /v1/recruitment/requisitions`
- `recruitment.requisitions.update` — 修改招聘需求 — backend `recruitment.requisition.manage` — `PATCH /v1/recruitment/requisitions/{id}`
- `publishRequisitionOpening` — 发布招聘职位 — backend `recruitment.requisition.manage` — `POST /v1/recruitment/requisitions/{id}/openings`

### `reports` (2)

- `reportingExportsStore` — 创建报表导出 — backend `reporting.export` — `POST /v1/reporting/exports`
- `reportingRun` — 运行报表 — backend `reporting.report.read` — `POST /v1/reporting/run`

### `system-audit` (5)

- `platform.imports.upload` — 上传导入文件 — backend `platform.import.job.manage` — `POST /v1/imports/jobs`
- `platform.imports.validate` — 校验导入文件 — backend `platform.import.job.manage` — `POST /v1/imports/jobs/{id}/validate`
- `platform.imports.commit` — 提交导入 — backend `platform.import.job.manage` — `POST /v1/imports/jobs/{id}/commit`
- `platform.imports.retry` — 重试失败行 — backend `platform.import.job.manage` — `POST /v1/imports/jobs/{id}/retry-failed`
- `system.audit.export` — 导出安全审计 — backend `iam.audit.read` — `POST /v1/audit/events/export`

### `system-pages` (7)

- `system.pages.create` — 新增页面节点 — backend `iam.page.create` — `POST /v1/system/pages`
- `system.pages.update` — 编辑页面元数据 — backend `iam.page.update` — `PATCH /v1/system/pages/{pageCode}`
- `system.pages.publish` — 发布页面 — backend `iam.page.publish` — `POST /v1/system/pages/{pageCode}/publish`
- `system.pages.disable` — 停用页面 — backend `iam.page.disable` — `POST /v1/system/pages/{pageCode}/disable`
- `system.pages.delete` — 删除或退役页面 — backend `iam.page.delete` — `DELETE /v1/system/pages/{pageCode}`
- `system.pages.sync` — 同步页面资源 — backend `iam.page.sync` — `POST /v1/system/pages/sync`
- `system.pages.configure-permissions` — 配置页面权限 — backend `iam.page.bind-permission` — `PUT /v1/system/pages/{pageCode}/permissions`

### `system-permissions` (6)

- `system.permissions.create` — 新增权限资源 — backend `iam.permission.create` — `POST /v1/system/permissions`
- `system.permissions.update` — 编辑权限元数据 — backend `iam.permission.update` — `PATCH /v1/system/permissions/{code}`
- `system.permissions.retire` — 停用权限资源 — backend `iam.permission.retire` — `POST /v1/system/permissions/{code}/retire`
- `system.permissions.activate` — 恢复权限资源 — backend `iam.permission.activate` — `POST /v1/system/permissions/{code}/activate`
- `system.permissions.bind-page` — 关联页面权限 — backend `iam.page.bind-permission` — `PUT /v1/system/pages/{pageCode}/permissions`
- `deleteAdminPermissionDraft` — 删除权限草稿 — backend `iam.permission.retire` — `DELETE /v1/system/permissions/{code}`

### `system-roles` (8)

- `system.roles.copy` — 复制角色 — backend `iam.role.copy` — `POST /v1/roles/{id}/copy`
- `system.roles.create` — 新增角色 — backend `iam.role.create` — `POST /v1/roles`
- `system.roles.delete` — 删除角色 — backend `iam.role.delete` — `DELETE /v1/roles/{id}`
- `system.roles.rename` — 重命名角色 — backend `iam.role.update` — `PATCH /v1/roles/{id}`
- `system.roles.activate` — 启用角色 — backend `iam.role.update` — `POST /v1/roles/{id}/activate`
- `system.roles.disable` — 停用角色 — backend `iam.role.update` — `POST /v1/roles/{id}/disable`
- `system.roles.members` — 维护角色成员 — backend `iam.user.assign-roles` — `POST /v1/roles/{id}/member-changes`
- `system.roles.save-authorization` — 保存角色授权 — backend `iam.role.authorize` — `PUT /v1/roles/{id}/authorization`

### `system-settings` (5)

- `system.settings.calendar.publish` — 发布工作日历 — backend `time.calendar.manage` — `POST /v1/system/calendars/publish`
- `system.settings.company-profile.save` — 保存公司资料 — backend `system.settings.manage` — `PATCH /v1/system/company-profile`
- `system.settings.dictionary.update` — 保存字典项 — backend `system.dictionary.manage` — `PATCH /v1/system/dictionaries/{id}`
- `system.settings.feature.update` — 变更功能开关 — backend `platform.feature.manage` — `PUT /v1/platform/features/{flag}`
- `system.settings.parameter.update` — 保存系统参数 — backend `system.parameter.manage` — `PUT /v1/system/parameters`

### `system-users` (7)

- `system.users.assign.roles` — 分配角色 — backend `iam.user.assign-roles` — `PUT /v1/users/{id}/role-bindings`
- `system.users.create` — 新增用户 — backend `iam.user.create` — `POST /v1/users`
- `system.users.edit` — 编辑用户 — backend `iam.user.update` — `PATCH /v1/users/{id}`
- `system.users.disable` — 停用用户 — backend `iam.user.disable` — `POST /v1/users/{id}/disable`
- `system.users.enable` — 启用用户 — backend `iam.user.update` — `POST /v1/users/{id}/enable`
- `system.users.reset-password` — 重置密码 — backend `iam.user.reset-password` — `POST /v1/users/{id}/reset-password`
- `system.users.revoke-sessions` — 撤销全部会话 — backend `iam.user.revoke-session` — `POST /v1/users/{id}/revoke-sessions`

### `training` (15)

- `training.programs.update` — 更新培训项目 — backend `training.program.manage` — `PATCH /v1/training/programs/{id}`
- `training.courses.update` — 更新培训课程 — backend `training.course.manage` — `PATCH /v1/training/courses/{id}`
- `training.sessions.update` — 更新培训场次 — backend `training.session.manage` — `PATCH /v1/training/sessions/{id}`
- `training.enrollments.cancel` — 取消培训报名 — backend `training.enrollment.manage` — `POST /v1/training/enrollments/{id}/cancel`
- `training.exam.attempt` — 提交培训考试 — backend `training.exam.manage` — `POST /v1/training/exams/{id}/attempts`
- `training.program.create` — 新建培训项目 — backend `training.program.manage` — `POST /v1/training/programs`
- `trainingPlansStore` — 新增培训计划 — backend `training.plan.manage` — `POST /v1/training/plans`
- `trainingCoursesStore` — 新增培训课程 — backend `training.course.manage` — `POST /v1/training/courses`
- `trainingSessionsStore` — 新增培训场次 — backend `training.session.manage` — `POST /v1/training/sessions`
- `trainingEnrollmentsStore` — 新增培训报名 — backend `training.enrollment.manage` — `POST /v1/training/enrollments`
- `trainingEnrollmentsComplete` — 完成培训报名 — backend `training.completion.manage` — `POST /v1/training/enrollments/{id}/complete`
- `trainingSessionCheckinsStore` — 培训签到 — backend `training.checkin.manage` — `POST /v1/training/sessions/{id}/checkins`
- `trainingExamsStore` — 新增培训考试 — backend `training.exam.manage` — `POST /v1/training/exams`
- `trainingExamsPublish` — 发布培训考试 — backend `training.exam.manage` — `POST /v1/training/exams/{id}/publish`
- `trainingFeedbackStore` — 提交培训反馈 — backend `training.feedback.manage` — `POST /v1/training/feedback`

### `travel` (6)

- `travel.request.create` — 申请出差 — backend `time.travel.request` — `POST /v1/travel/requests`
- `travel.request.change` — 申请出差变更 — backend `time.travel.request` — `POST /v1/travel/requests/{id}/change`
- `travel.request.cancel` — 取消出差申请 — backend `time.travel.request` — `POST /v1/travel/requests/{id}/cancel`
- `travel.request.approve` — 审批出差申请 — backend `time.travel.approve` — `POST /v1/travel/requests/{id}/approve`
- `travel.policy.publish` — 发布差旅政策 — backend `time.travel.policy.manage` — `POST /v1/travel/policies`
- `travel.expense.claim` — 登记出差费用 — backend `time.travel.expense.manage` — `POST /v1/travel/expenses`

### `workflow` (4)

- `workflow.template.version.create` — 新建流程模板版本 — backend `workflow.template.manage` — `POST /v1/workflow/templates`
- `workflow.case.decide` — 处理审批决定 — backend `workflow.case.decide` — `POST /v1/cases/{caseId}/decisions`
- `workflow.case.withdraw` — 撤回审批事项 — backend `workflow.case.create` — `POST /v1/cases/{id}/withdraw`
- `workflow.effect.retry` — 重试失效效果 — backend `workflow.case.admin` — `POST /v1/effects/{id}/retry`

## Per-module counts

- payroll: 10 Vue files, 10 with business buttons
- people: 37 Vue files, 24 with business buttons
- time: 38 Vue files, 33 with business buttons
- talent: 39 Vue files, 32 with business buttons
- platform: 39 Vue files, 30 with business buttons
- reporting: 10 Vue files, 8 with business buttons

## Unresolved findings

1. The generated action manifest has no rows for `training`, `performance-cycle-detail`, `recruitment-candidates-by-id` and several detail routes; Task 6 must either map their visible controls to cataloged operations or explicitly classify them as page-level only.
2. UI operations may need to derive a page entry even when the role has no backend read capability. This is intentionally distinct from `can()` and must not be implemented by silently granting capabilities.
3. Existing page components still contain direct `session.can()` checks. Task 6 must replace only business-control visibility and retain loading/disabled/backend rejection behavior.
4. The default ordinary role workspace currently exposes permission technical values and scope/field editors; Task 7/8 must hide those by default while retaining a separately authorized audit surface.
5. No real MySQL/Playwright evidence exists in this Task 0 snapshot; it is NOT RUN until Task 11/12.



## Implementation mapping correction (2026-12-05)

Thin registry entry files are re-exports; business gates must be scanned on the
real workspace components named below, not on the compatibility shell.

| Registry entry | Real component consumed |
| --- | --- |
| people/pages/EmployeeListPage.vue | people/employees/pages/EmployeeListPage.vue |
| people/pages/EmployeeDetailPage.vue | people/employees/pages/EmployeeDetailPage.vue |
| people/pages/DepartmentTreePage.vue | people/departments/pages/DepartmentWorkspacePage.vue |
| people/pages/PositionCatalogPage.vue | people/positions/pages/PositionWorkspacePage.vue |
| people/pages/MovementListPage.vue | people/lifecycle/pages/MovementWorkspacePage.vue |
| people/pages/ContractLedgerPage.vue | people/contracts/pages/ContractWorkspacePage.vue |
| people/pages/ContractDetailPage.vue | people/contracts/pages/ContractDetailPage.vue |
| talent/pages/CandidateListPage.vue | talent/recruiting/pages/CandidateWorkspacePage.vue |
| platform/pages/SystemPagesPage.vue | platform/pages/SystemPagePermissionWorkspace.vue |
