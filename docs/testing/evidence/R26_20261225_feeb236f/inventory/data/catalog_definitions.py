"""Static, executable-by-a-human business matrix, not a runtime test result.

All API references are resolved against the lead's real route-list metadata.
No HTTP, DB, shell, or business-write operation is implemented here.
"""
from __future__ import annotations

import collections
import re


def spec(key, name, owner, controllers, tables, pages, upstream=(), downstream=(), rules=()):
    return {"key": key, "name": name, "owner": owner, "controllers": controllers.split(), "table_patterns": tables.split(),
            "page_codes": pages.split(), "upstream_patterns": list(upstream), "downstream": list(downstream), "business_rules": list(rules)}


SPECS = [
    spec("iam.session", "登录、会话与账户自我安全", "IAM", "AuthController MfaController MeController WorkspaceController", "sessions auth_events users authority_bindings login_attempts mfa_factors recovery_codes", "account workspace login", rules=("Only iam.session.manage is intrinsic SELF; no employee business self-service", "No forced MFA, second IAM path or client capability flags")),
    spec("iam.account", "显式账户开通及账号停启", "IAM", "UserAdminController PermissionPreviewController", "users user_roles sessions authority_bindings", "system-users", upstream=("employments", "employment_user_links"), downstream=("all authenticated commands and worker reauthorization",), rules=("Provisioning is an explicit IAM action, never employee creation/import/conversion", "Historical actor IDs and employment history must survive account disable")),
    spec("iam.authorization", "角色、作用域、字段上限与岗位授权", "IAM", "RoleAdminController RoleAuthorizationController RolePageController AuthorizationAdminController AuthorizationPreviewController DataScopeAdminController FieldPolicyAdminController", "roles role_capabilities role_pages role_ui_permissions user_roles authority_bindings iam_data_scope_policies iam_field_policies", "system-roles", downstream=("all management actions, object scope, report data scope, queued work",), rules=("One role write path; compiled whitelist only; page/menu/action/scope/field ceiling independent", "Live auth_version and enabled state are checked again at delayed execution")),
    spec("iam.catalog", "页面、菜单、权限的编译目录与数据库发布", "IAM", "PageAdminController MenuAdminController PermissionAdminController RegisteredResourceController", "capabilities iam_pages iam_page_actions iam_catalog_revisions iam_catalog_publication_guard iam_ui_permissions", "system-pages system-permissions", upstream=("menu_overrides",), downstream=("navigation visibility and executable action authority remain independent",), rules=("Publication selects code-owned resource whitelist only", "No second evaluator/catalog/write path; menu group is display only")),
    spec("iam.audit", "授权审计、紧急访问与访问复核", "IAM", "AuditQueryController AccessReviewController BreakGlassController", "auth_events authority_bindings break_glass_grants", "system-audit", upstream=("audit_events", "users", "sessions"), downstream=("expiring emergency authority and immutable accountability",)),
    spec("organization.company", "单公司档案与业务时区", "Organization", "CompanyProfileController", "company_profile", "system-settings", downstream=("Time business day, People as-of, Payroll earning/posting/pay dates, reporting as_of",), rules=("Exactly one company; no tenant/legal-entity context", "UTC timestamps; shared Clock/calendar computes business date")),
    spec("organization.structure", "部门树、编制与组织成员", "Organization", "DepartmentController OrgUnitController", "org_units org_unit_closure org_unit_headcount_versions", "hr-departments", upstream=("assignments", "employments"), downstream=("staffing, requisitions, transfer, manager scopes, report headcount",), rules=("Effective-dated hierarchy and assignment; no overlapping primary assignment", "Headcount versions append rather than overwrite history")),
    spec("organization.position", "职位、任职要求及职级", "Organization", "PositionController PositionCatalogController", "positions position_qualifications position_grades", "hr-positions", upstream=("assignments", "employments"), downstream=("requisition opening, employment assignment, qualification checks",)),
    spec("people.employee", "人员、任职及员工档案主生命周期", "People", "EmployeeController EmploymentController PersonController", "persons employments assignments employment_terms employee_import_batches employment_user_links employment_archive_periods people_onboarding_drafts", "hr-employees employee-detail", upstream=("org_units", "positions", "company_profile"), downstream=("Lifecycle, Time, Payroll, Talent, IAM optional links, Reporting",), rules=("employee_no text preserves leading zeroes", "Archive is not account deletion and never erases payroll/employee history", "Subject is explicit or owning record derived; actor never supplies fallback subject")),
    spec("people.profile", "员工教育、经历、联系人、证书与变更申请", "People", "EmployeeProfileController", "employee_educations employee_experiences employee_contacts employee_certificates employee_change_requests", "employee-detail", upstream=("employments",), downstream=("current/as-of profile, qualification and audit; historical versions remain",), rules=("Retirement effective_on differs from superseded_at transaction time", "Same-employment validation on record-derived update/retirement")),
    spec("people.contract", "合同模板、签约、条款变更与归档恢复", "People", "ContractLifecycleController EmploymentContractController", "employment_contracts contract_templates", "hr-contracts hr-contracts-by-id", upstream=("employments", "employment_contract_versions", "cases", "effects"), downstream=("Lifecycle contract version ledger, Payroll execution compensation link, expiring contract reports",), rules=("People owns agreed contract; Lifecycle owns append-only contract version ledger via Contract", "Execution compensation may differ and is never overwritten by agreement")),
    spec("people.document", "员工文件与私有下载", "People", "EmployeeDocumentController", "documents", "employee-detail", upstream=("employments", "file_objects"), downstream=("document timeline, signed private files, retention and audit",), rules=("Object scope and field ceilings checked before download; no public paths",)),
    spec("lifecycle.movement", "入职、转正、调动、借调、离职、返聘及合同变更", "Lifecycle", "LifecycleController SecondmentController", "lifecycle_tasks lifecycle_intents onboarding_checklist_templates employment_contract_versions", "hr-movements hr-movements-by-id employee-detail", upstream=("cases", "decisions", "effects", "employments", "assignments", "employment_contracts", "employee_compensations", "candidates"), downstream=("People facts through owning commands, IAM offboarding revocation, Time final settlement, Talent conversion, Payroll amendments",), rules=("Approval decision and business effect are distinct; effect failure observable/retriable", "Never auto-create IAM account on onboarding or candidate conversion")),
    spec("workflow.approval", "工作流模板、申请、决定、委托与效果重试", "Workflow", "CaseController DecisionController DelegationController EffectController TaskController TemplateController", "cases decisions effects case_events case_members workflow_templates workflow_template_nodes workflow_definitions workflow_versions workflow_instances workflow_tasks workflow_delegations", "workflow workflow-case-detail", upstream=("users", "authority_bindings", "employments"), downstream=("Lifecycle, Time, Payroll, Talent owning effect ports; outbox and audit",), rules=("Actual models for cases/decisions/effects are Workflow; scanner Lifecycle registration is separately UNVERIFIED", "Management actor and subject separate; no cross-domain direct writes")),
    spec("time.calendar", "班次、排班、公司日历与设备", "Time", "TimeCatalogController CalendarAdminController ShiftAdminController", "legal_entity_calendars holidays shift_templates shift_assignments shift_schedules attendance_devices", "system-settings attendance", upstream=("company_profile", "employments", "assignments"), downstream=("workday/minutes, attendance, leave/overtime/travel and closed Time facts",), rules=("Historical legal_entity_calendars is a physical table name, not multi-company authority", "Disabled reference keeps historical schedules; new use obeys source effective rules")),
    spec("time.attendance", "原始打卡、考勤重算、纠错与关账事实", "Time", "AttendanceController AttendanceClosingController AttendanceOpsController AttendanceRecordController", "punch_records attendance_days attendance_corrections attendance_rule_versions attendance_period_closures attendance_recalculation_jobs time_period_locks time_payroll_fact_versions time_payroll_fact_rows", "attendance", upstream=("employments", "assignments", "shift_schedules", "shift_templates", "company_profile", "leave_ledger_entries", "overtime_records", "business_trip_records"), downstream=("Payroll locked snapshot, leave/overtime/travel linkage, freshness-aware reporting",), rules=("Current/future-month recalculation BLOCKED with explicit not_processed; no future ABSENT facts", "Time close produces immutable version/hash; reopen preserves old versions", "Worker reauthorizes actor and scope per date/employment transaction")),
    spec("time.leave", "假别政策、请假代理申请及余额账本", "Time", "LeaveController LeavePolicyController LeaveReportController LeaveOnBehalfController LeaveAdminController LeaveTypeController", "leave_types leave_policy_versions leave_request_projections leave_accounts leave_balances leave_ledger_entries", "leave", upstream=("employments", "shift_templates", "company_profile", "cases", "effects"), downstream=("attendance minutes, closed time-fact, Payroll deductions, leave reporting",), rules=("Reserve/debit/release/reversal append ledger; balance is projection", "On-behalf management requires explicit employment subject and scope")),
    spec("time.overtime", "加班政策、申请、确认及PAY/TIMEOFF结算", "Time", "OvertimeController OvertimeRequestController", "overtime_policy_versions overtime_requests overtime_records overtime_settlements timeoff_ledger_entries", "overtime", upstream=("employments", "company_profile", "shift_schedules", "payroll_runs", "cases", "effects"), downstream=("PAY payroll assignment or TIMEOFF ledger, attendance and immutable Time snapshot",), rules=("PAY and TIMEOFF are exclusive settlement paths; idempotent confirmation", "No double allocation or rewriting settlement consumed by published payroll")),
    spec("time.travel", "出差政策、申请审批、变更撤销及费用", "Time", "TravelController TravelPolicyController TravelReportController TravelExpenseController", "business_trip_records travel_policies travel_expenses travel_attendance_links travel_request_changes", "travel", upstream=("employments", "company_profile", "cases", "effects"), downstream=("attendance TRAVEL facts, Time close, expense ledger/report and Payroll input",), rules=("Approved changes/cancellation derive subject from travel record", "Expense integer minor units and same-employment relation")),
    spec("payroll.catalog", "工资项、方案规则与法定参数版本", "Payroll", "PayrollCatalogController PayrollStatutoryParameterController", "payroll_items payroll_item_versions payroll_schemes payroll_scheme_items payroll_rule_versions statutory_parameters tax_brackets", "payroll", downstream=("employee compensation segments and locked payroll snapshots; old published versions remain",), rules=("Published rule versions immutable; retire only affects permitted future use", "Money integer minor units; decimal-string rates >=1e6 scaling; no PHP floats")),
    spec("payroll.compensation", "执行薪资版本与人工调整", "Payroll", "CompensationController", "employee_compensations salary_adjustments payroll_adjustments", "payroll", upstream=("employments", "employment_contract_versions", "payroll_schemes", "payroll_rule_versions"), downstream=("effective payroll segments and corrections; no fallback to live employment_terms salary",), rules=("Same employment/contract range/currency checks and no ambiguous overlap", "Contract agreed salary and execution salary remain distinct")),
    spec("payroll.run", "工资批次、锁输入、计算、分离审批、发布与更正", "Payroll", "PayrollRunController", "payroll_runs payroll_run_employees payroll_run_members payroll_input_snapshots payroll_ytd payroll_ytd_ledger_entries payroll_adjustments payroll_export_artifacts payroll_receipts", "payroll payroll-run-detail", upstream=("employments", "assignments", "employment_contract_versions", "employee_compensations", "time_payroll_fact_versions", "time_payroll_fact_rows", "benefit_transactions", "performance_bonus_mappings", "payroll_rule_versions", "statutory_parameters", "tax_brackets", "cases", "effects"), downstream=("payslips/lines, signed YTD, management export, reporting and auditable payment recording",), rules=("Any employee blocker prevents review/approve/publish/pay", "Calculate only locked self-contained snapshot; no live Time/People/rule reinterpretation", "Publication/disbursement/close are orthogonal, not PUBLISHED→PAID→CLOSED only", "Correction deltas never overwrite original; YTD applies signed amounts once; void original delta only")),
    spec("payroll.payslip", "管理工资条、汇总与适配器导出", "Payroll", "PayrollPayslipController PayrollReportController", "payslips payslip_lines payroll_export_artifacts payroll_receipts", "payroll", upstream=("payroll_runs", "payroll_input_snapshots", "employments"), downstream=("authorized management reports/export hashes; never bank clearing or tax filing",), rules=("Management subject derives from payslip/run; old SELF aliases must not reopen self-service", "No national ID/mobile/bank account/address in adapter exports; bytes hash stable for sealed inputs")),
    spec("payroll.benefit", "福利计划、参保及交易冲正", "Payroll", "BenefitController BenefitReferenceController", "benefit_plans benefit_enrollments benefit_transactions", "benefits", upstream=("employments", "payroll_runs"), downstream=("effective Payroll benefit inputs, reversal/correction and benefit reports",), rules=("Append transactions and reversals; integer minor amounts; same employee enrollment",)),
    spec("talent.requisition", "招聘需求、编制预算与职位开放", "Talent", "RecruitmentOpeningController", "recruitment_requisitions requisition_openings", "recruitment-requests", upstream=("org_units", "org_unit_headcount_versions", "positions", "assignments"), downstream=("candidate applications, offers, onboarding headcount and recruitment report",)),
    spec("talent.candidate", "候选人、应聘、面试、Offer及员工转换", "Talent", "RecruitmentController RecruitmentFunnelController", "candidates candidate_applications candidate_evaluations candidate_communications talent_pool_tags candidate_imports candidate_conversions interviews offers", "recruitment-candidates recruitment-candidates-by-id", upstream=("recruitment_requisitions", "requisition_openings", "org_units", "positions"), downstream=("Lifecycle onboarding draft/case, People employment after approved effect, recruitment funnel",), rules=("Conversion is idempotent, uses Lifecycle/People Contracts and never creates IAM account", "Closed requisition prevents new recruitment work according to owning rule, preserving history")),
    spec("talent.training", "培训计划、课程、场次、报名、签到考试与结业", "Talent", "TrainingController", "training_programs training_sessions training_enrollments training_plans training_courses training_checkins training_exams training_exam_attempts training_feedback", "training", upstream=("employments", "company_profile"), downstream=("training completion/cost/qualification reports; historical enrollment remains without account",)),
    spec("talent.performance", "绩效模板、周期、目标、评审、校准、申诉与奖金映射", "Talent", "PerformanceController PerformanceCycleController PerformanceTemplateController", "performance_cycles performance_templates performance_reviews performance_result_snapshots performance_bonus_mappings performance_appeals performance_indicators performance_goals performance_feedback performance_calibrations", "performance", upstream=("employments", "assignments", "cases", "effects"), downstream=("approved bonus mapping→Payroll snapshot/correction; immutable performance result/report",), rules=("Mapping approval/revision cannot rewrite already published payroll",)),
    spec("engagement.notice", "公告模板、受众、审批发布、排期、阅读与归档恢复", "Engagement", "NoticeController NoticeGovernanceController", "notices notice_aggregates notice_audience_snapshots notice_publication_intents notice_templates notice_reminders notice_acknowledgements", "notices", upstream=("employments", "assignments", "org_units", "users", "cases", "effects"), downstream=("notification transport, delivery/read/ack evidence and engagement reporting",), rules=("Audience snapshot is server scoped; scheduled execution reauthorizes actor", "Retraction/archival/trash restore preserve revision and read evidence")),
    spec("engagement.notification", "管理通知收件箱与阅读确认", "Engagement", "NotificationController", "notifications notification_reads", "notifications", upstream=("users", "notification_deliveries", "notices"), downstream=("notification unread/read counts and reporting; other recipient authority isolated",)),
    spec("reporting.analytics", "数据看板、报表定义、运行与私有导出", "Reporting", "DashboardController ReportingController", "dashboard_snapshots report_definitions report_runs export_jobs reporting_projection_rows", "dashboard reports", upstream=("employments", "assignments", "attendance_days", "payroll_runs", "payslips", "leave_balances", "business_trip_records", "recruitment_requisitions", "performance_result_snapshots", "training_enrollments"), downstream=("authorized reproducible projections/export; no writeback to facts",), rules=("Expose source version/cutoff/as_of/freshness; old dashboard is not current payroll truth", "Data scope and field ceiling independently enforced at export/download")),
    spec("reporting.subscription", "报表订阅、排程执行、租约重试及通知", "Reporting", "ReportSubscriptionController", "report_subscriptions report_subscription_executions", "reports", upstream=("report_definitions", "report_runs", "users", "authority_bindings", "notifications"), downstream=("single execution per scheduled occurrence, durable report link, recipient notification",), rules=("Recheck live enabled actor/authority version/scope at execution", "Claim token/lease and occurrence uniqueness; observable failure/block instead of silent success")),
    spec("platform.import", "版本化导入上传、模板、零写预览、提交及行重试", "Platform", "ImportController", "import_jobs import_rows file_objects idempotency_keys", "system-audit hr-employees", upstream=("users", "authority_bindings"), downstream=("People/Organization/Time/Payroll/Talent owning handlers; never published history target",), rules=("Preview zero business writes; commit reauthorizes/revalidates current actor/scope", "Private upload/hash/idempotency/error file owned by Platform; domain owns each business row", "No raw cross-domain DB::table, shell, user server path or offline DatabaseMigrationTarget")),
    spec("platform.settings", "字典、参数与运行功能开关", "Platform", "DictionaryAdminController FeatureFlagController", "sys_dictionaries sys_parameters feature_flags menu_overrides platform_installation_states", "system-settings", downstream=("typed domain selectors, business rules/future use, no retroactive immutable history rewrite",), rules=("Dictionary values are not a second capability catalog or tenant context",)),
    spec("platform.notification", "通知模板、投递、发送与失败重试", "Platform", "NotificationAdminController", "notification_templates notification_deliveries notification_outbox", "system-settings", upstream=("notifications", "outbox_events", "users"), downstream=("Engagement inbox, report subscription and notice delivery; retries never duplicate logical message",)),
    spec("platform.observability", "审计、Outbox、命令幂等、投影检查点与健康元信息", "Platform", "HealthController LivenessController ReadinessController MetaController", "audit_events outbox_events idempotency_keys file_objects cache cache_locks jobs job_batches failed_jobs password_reset_tokens", "system-audit", downstream=("all domain accountability, effect retry, delivery and projection freshness",), rules=("Append audit/outbox/attempt evidence; no credentials or real PII", "Only /v1/health and /v1/meta are explicit public capability allowlist")),
    spec("platform.offline-migration", "离线迁移对账与暂存内核（非Web导入）", "Platform", "", "migration_runs migration_issues migration_shadow_rows migrations stg_*", "", downstream=("owning-domain migration contracts and reconciliation; no web import handler use",), rules=("CLI-only compatibility adapter; no invented management endpoint/page",)),
    spec("platform.retention", "留存、法律保留及演示数据治理（非业务Web闭环）", "Platform", "", "legal_holds retention_purge_runs demo_datasets", "", upstream=("file_objects", "audit_events", "employments"), downstream=("retain immutable payroll/employee/account historical facts; no destructive test cleanup",), rules=("No real PII, seed provenance explicit, no destructive cleanup during R26",)),
]


# Each step is (API, actor role/persona, state/result assertion). All are resolved
# against the running route catalog, then bound to controller and service source.
FLOW_DEFS = [
    ("organization.company", "单公司档案→业务时区→日历/考勤/报表一致", [
        ("GET /v1/system/company-profile", "SYSTEM_ADMIN", "Exactly one company profile returned; baseline timezone recorded"),
        ("PATCH /v1/system/company-profile", "SYSTEM_ADMIN", "Permitted profile change writes the same singleton only; no tenant or legal entity created"),
        ("GET /v1/time/calendars", "ATTENDANCE_SPECIALIST", "Calendar resolves company timezone through shared business date"),
        ("GET /v1/reporting/dashboard", "REPORT_VIEWER", "as_of/cutoff/freshness reflect company business day; no fact writeback")]),
    ("organization.structure", "部门创建→版本编制→调树→人员与招聘影响", [
        ("POST /v1/departments", "HR_ADMIN", "New org unit code and effective range are unique and valid"),
        ("PATCH /v1/departments/{id}", "HR_ADMIN", "Headcount/effective change appends approved version instead of overwriting prior fact"),
        ("GET /v1/org-units/{id}/impact", "HR_ADMIN", "Impact accurately identifies descendants/current member and staffing effects"),
        ("POST /v1/org-units/{id}/move", "HR_ADMIN", "Hierarchy remains acyclic with effective closure paths"),
        ("GET /v1/departments/{id}/members", "HR_ADMIN", "Members retain correct People assignment employment relation"),
        ("GET /v1/recruitment/budget", "RECRUITER", "Recruitment staffing/budget uses new effective headcount while historical as-of stays unchanged")]),
    ("organization.position", "职位→要求/职级→员工任职→职位人员回读", [
        ("POST /v1/positions", "HR_ADMIN", "Position has unique code and valid org reference/effective interval"),
        ("PATCH /v1/positions/{id}", "HR_ADMIN", "Permitted version change preserves effective historical position"),
        ("POST /v1/positions/grades", "HR_ADMIN", "Grade code unique; grade belongs to position catalog only"),
        ("POST /v1/positions/{id}/requirements", "HR_ADMIN", "Qualifications reference the selected position and preserve typed data"),
        ("POST /v1/employments/{employment_id}/assignments", "HR_ADMIN", "Explicit subject A obtains valid position assignment, not actor employment"),
        ("GET /v1/positions/{id}/staff", "HR_ADMIN", "Staff read reflects A and correct current/as-of org context")]),
    ("people.employee", "人员→任职/条款→查询→归档→恢复且不自动开账户", [
        ("POST /v1/persons", "HR_ADMIN", "Synthetic person created with encrypted sensitive fields; no IAM user created"),
        ("POST /v1/employments", "HR_ADMIN", "Employee number '0007' preserved as text; subject employment references person and valid business range"),
        ("POST /v1/employments/{employment_id}/assignments", "HR_ADMIN", "Exactly one valid PRIMARY assignment at as_of; actor/subject remain distinct"),
        ("POST /v1/employments/{employment_id}/terms", "HR_ADMIN", "People terms are agreement/history only; Payroll execution not silently provisioned"),
        ("GET /v1/employees/{employment_id}", "HR_ADMIN", "Read returns subject with effective org/position, no account required"),
        ("DELETE /v1/employees/{employment_id}", "HR_ADMIN", "Logical archive preserves employee, assignments and published payroll history; does not delete IAM actor"),
        ("POST /v1/employees/{employment_id}/restore", "HR_ADMIN", "Restore re-exposes preserved business object without creating IAM account"),
        ("GET /v1/employments/{employment_id}/timeline", "HR_ADMIN", "Timeline retains pre-archive facts and audit actor provenance")]),
    ("people.profile", "教育履历创建→修订→指定业务日退役→历史回读", [
        ("POST /v1/employees/{employmentId}/education", "HR_ADMIN", "Append subject A education version with effective date"),
        ("PATCH /v1/employees/{employmentId}/education/{id}", "HR_ADMIN", "Record-derived employment enforced; prior version preserved/superseded by revise only"),
        ("DELETE /v1/employees/{employmentId}/education/{id}", "HR_ADMIN", "Retirement effective_on set separately from superseded_at; row never deleted"),
        ("GET /v1/employees/{employmentId}/education", "HR_ADMIN", "Current/future/past business-date filtering respects retirement date and preserves historical values")]),
    ("people.profile", "经历/联系人/证书全生命周期与对象隔离", [
        ("POST /v1/employees/{employmentId}/contacts", "HR_ADMIN", "Contact owned by explicit subject A; only synthetic values used"),
        ("PATCH /v1/employees/{employmentId}/contacts/{id}", "HR_ADMIN", "Revision maintains subject and prior version"),
        ("DELETE /v1/employees/{employmentId}/contacts/{id}", "HR_ADMIN", "Retirement is effective dated, not hard delete"),
        ("POST /v1/employees/{employmentId}/experiences", "HR_ADMIN", "Experience effective interval and record ownership valid"),
        ("POST /v1/employees/{employmentId}/certificates", "HR_ADMIN", "Certificate expiry and same-employment context valid"),
        ("GET /v1/employees/{employmentId}/certificates", "HR_ADMIN", "Read reflects allowed current/as-of certificates without another employee leak")]),
    ("people.profile", "员工资料变更申请→提交→审批效果→档案", [
        ("POST /v1/employees/{employmentId}/change_requests", "HR_ADMIN", "Management draft belongs to explicit subject; actor not implicit self subject"),
        ("PATCH /v1/employees/{employmentId}/change_requests/{id}", "HR_ADMIN", "Only writable draft fields change; subject cannot be swapped"),
        ("POST /v1/employees/{employmentId}/change_requests/{id}/submit", "HR_ADMIN", "Submission yields durable workflow linkage and pending status"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN_DISTINCT_APPROVER", "Approval and owning People effect preserve case/decision/effect and profile version"),
        ("GET /v1/employees/{employment_id}", "HR_ADMIN", "Approved change reflected; rejected/unapplied change is not current profile")]),
    ("people.document", "私有文件上传→签名下载→退役→无权限下载拒绝", [
        ("POST /v1/employments/{employment_id}/document-files", "HR_ADMIN", "Private file object/hash and People document reference created under explicit subject"),
        ("GET /v1/employments/{employment_id}/document-files", "HR_ADMIN", "Subject file list only, no arbitrary server path or hidden PII"),
        ("GET /v1/documents/{document_id}/signed-download", "HR_ADMIN", "Scope/field authorization precedes short-lived signed private URL"),
        ("GET /v1/documents/{document_id}/content", "HR_ADMIN", "Bytes hash matches uploaded synthetic file with safe content metadata"),
        ("DELETE /v1/documents/{document_id}", "HR_ADMIN", "Domain retirement preserves audit and private-object retention policy")]),
    ("people.contract", "合同模板发布→签约激活→条款更改→终止/归档恢复", [
        ("POST /v1/contract-templates", "HR_ADMIN", "Template draft created without changing signed contracts"),
        ("POST /v1/contract-templates/{id}/publish", "HR_ADMIN", "Published version referenced explicitly, existing agreement evidence unchanged"),
        ("POST /v1/employments/{employmentId}/contracts", "HR_ADMIN", "Contract references subject A and valid agreed terms"),
        ("POST /v1/employment-contracts/{id}/activate", "HR_ADMIN", "Activation enforces effective dates and publishes version ledger through Lifecycle Contract"),
        ("POST /v1/employment-contracts/{id}/amendments", "HR_ADMIN", "Amendment appends agreement/version, preserving original and execution compensation distinction"),
        ("GET /v1/employments/{employmentId}/contract-versions", "HR_ADMIN", "Append-only versions retain agreed amounts/ranges and source links"),
        ("POST /v1/employment-contracts/{id}/terminate", "HR_ADMIN", "Termination effective date bounds future use; original payroll unchanged"),
        ("DELETE /v1/employment-contracts/{id}", "HR_ADMIN", "Archive is logical and preserves version references"),
        ("POST /v1/employment-contracts/{id}/restore", "HR_ADMIN", "Permitted restore does not mutate contract version history")]),
    ("lifecycle.movement", "入职申请→审批/效果→检查单→员工（无账户）", [
        ("POST /v1/lifecycle/onboarding", "ONBOARDING_CLERK", "Onboarding case/draft created; no employee/account final fact before permitted effect"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN", "Distinct authorized approver records decision and effect exactly once"),
        ("GET /v1/employees/{employment_id}/onboarding-checklist", "ONBOARDING_CLERK", "Checklist tied to new employment and case, not acting clerk employment"),
        ("PATCH /v1/onboarding-tasks/{id}", "ONBOARDING_CLERK", "Task update checks owning employment scope and permitted task state"),
        ("GET /v1/employees/{employment_id}", "HR_ADMIN", "People employment visible after applied effect; users/user_roles/sessions baseline unchanged")]),
    ("lifecycle.movement", "转正/调动/借调→分离审批→时态任职与组织下游", [
        ("POST /v1/lifecycle/probation-confirmations", "HR_ADMIN", "Explicit probation subject accepted only in permitted status"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN_DISTINCT_APPROVER", "Approval applies owning employment status while preserving prior history"),
        ("POST /v1/lifecycle/transfers", "HR_ADMIN", "Transfer target org/position effective and scoped; reason/business date validated"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN_DISTINCT_APPROVER", "Old PRIMARY closed and new PRIMARY appended atomically without overlap"),
        ("POST /v1/lifecycle/secondments", "HR_ADMIN", "Concurrent secondary assignment does not replace primary identity/scope history"),
        ("GET /v1/lifecycle/secondments", "HR_ADMIN", "Secondment read resolves correct subject and effective range"),
        ("GET /v1/departments/staffing", "HR_ADMIN", "Current and historical headcount reflect effect date, not transaction timestamp")]),
    ("lifecycle.movement", "离职→审批/清单→任职闭合与账户独立→返聘", [
        ("POST /v1/lifecycle/offboardings", "HR_ADMIN", "Existing employment subject A and final business date selected explicitly"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN_DISTINCT_APPROVER", "Applied effect closes People facts and invokes Time/IAM owning Contracts as registered; no history deletion"),
        ("GET /v1/lifecycle/cases/{caseId}", "HR_ADMIN", "Case exposes applied/failed checklist effects and immutable decision evidence"),
        ("GET /v1/employments/{employment_id}/timeline", "HR_ADMIN", "Termination and optional linked-account revocation remain auditable without payroll loss"),
        ("POST /v1/lifecycle/rehires", "HR_ADMIN", "Rehire preserves prior person/employment history and does not auto provision account"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN_DISTINCT_APPROVER", "New allowed employment/assignment effect does not rewrite former employment/payslip")]),
    ("lifecycle.movement", "合同续签/调薪→审批→合同账本和Payroll执行版本", [
        ("POST /v1/lifecycle/contract-renewals", "HR_ADMIN", "Renewal selects existing subject/contract and validates nonoverlap/business date"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN_DISTINCT_APPROVER", "Approved contract version appended by Lifecycle ledger via People command"),
        ("POST /v1/lifecycle/salary-changes", "HR_ADMIN", "Salary-change intent records requested execution terms without live fallback"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN_DISTINCT_APPROVER", "Payroll owning amendment creates effective compensation version and preserves prior snapshots"),
        ("GET /v1/payroll/employee-plans", "PAYROLL_SPECIALIST", "Execution amount, selected contract version and scheme/rule linkage explicit")]),
    ("workflow.approval", "模板→管理申请→提交→决定→效果→时间线闭环", [
        ("GET /v1/workflow/templates", "HR_ADMIN", "Allowed templates and typed source capability visible"),
        ("POST /v1/cases", "HR_ADMIN", "Case type/subject_type/subject_id/template/business_date are explicit; actor from session"),
        ("POST /v1/cases/{id}/submit", "HR_ADMIN", "Durable tasks and instance generated for correct assignees and scope"),
        ("GET /v1/tasks/my", "HR_ADMIN_DISTINCT_APPROVER", "Only assigned/delegated approver sees task; subject is not own employee by default"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN_DISTINCT_APPROVER", "Exactly one permitted decision produces observable owning effect"),
        ("GET /v1/cases/{id}/timeline", "HR_ADMIN", "Draft/submission/decision/effect actor, status and causal IDs all retained")]),
    ("workflow.approval", "审批委托→代理决定→撤销与失败效果重试", [
        ("POST /v1/delegations", "HR_ADMIN", "Delegation window, capability and delegated scope bounded to original authority"),
        ("GET /v1/tasks/my", "HR_ADMIN_DELEGATE", "Delegate sees only eligible task in effective delegation window"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN_DELEGATE", "Decision records actual delegate and original authority without subject swap"),
        ("DELETE /v1/delegations/{id}", "HR_ADMIN", "Future delegated decisions denied; past decision evidence preserved"),
        ("POST /v1/effects/{id}/retry", "HR_ADMIN", "Only retriable failed effect reexecutes once under live authority; failure stays observable"),
        ("GET /v1/cases/{id}/timeline", "HR_ADMIN", "Attempt ledger and resulting effect status linked without duplicate business facts")]),
    ("time.calendar", "公司日历发布→班次/排班→停用保留历史", [
        ("POST /v1/system/calendars/publish", "SYSTEM_ADMIN", "Single-company calendar business dates/workday settings published, UTC storage unchanged"),
        ("POST /v1/time/shifts", "ATTENDANCE_SPECIALIST", "Shift code/minutes/overnight boundaries typed and unique"),
        ("PATCH /v1/time/shifts/{id}", "ATTENDANCE_SPECIALIST", "Permitted revision does not silently mutate closed Time facts"),
        ("POST /v1/time/shift-schedules", "ATTENDANCE_SPECIALIST", "Explicit employment A and date reference enabled/effective shift"),
        ("GET /v1/time/shift-schedules", "ATTENDANCE_SPECIALIST", "Current schedule and effective context readable"),
        ("POST /v1/time/shifts/{id}/disable", "ATTENDANCE_SPECIALIST", "Future reference guards apply; historical schedule/closed fact remains")]),
    ("time.attendance", "打卡导入→历史月重算任务→考勤→关账→Payroll版本", [
        ("POST /v1/time/punches/import", "ATTENDANCE_SPECIALIST", "Owning Time punch command deduplicates synthetic device/time entries without cross-employee writes"),
        ("POST /v1/time/attendance/recalculate", "ATTENDANCE_SPECIALIST", "Historical month yields durable QUEUED job and bounded processable date range"),
        ("GET /v1/time/attendance/recalculations/{id}", "ATTENDANCE_SPECIALIST", "Worker reaches COMPLETED only after persisted cursor/counters match range; failures/not_processed explicit"),
        ("GET /v1/time/attendance/records", "ATTENDANCE_SPECIALIST", "Calculated minutes/status/source per subject/day reflect actual approved facts"),
        ("POST /v1/time/attendance/closings", "ATTENDANCE_SPECIALIST", "Closed monthly Time version/hash stable and exception count explicit"),
        ("GET /v1/time/attendance/closings", "ATTENDANCE_SPECIALIST", "Closure exposes immutable version/hash; Payroll consumes that version, not live attendance")]),
    ("time.attendance", "考勤纠错审批→重算→重开/再关账保留旧版本", [
        ("POST /v1/time/attendance/corrections", "ATTENDANCE_SPECIALIST", "Correction selects subject/day; closed or frozen period guards applied"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN", "Approved correction applies Time owning command; rejected correction has no fact write"),
        ("POST /v1/time/attendance/closings/{id}/reopen", "ATTENDANCE_SPECIALIST", "Authorized reopen retains immutable previous version and publication links"),
        ("POST /v1/time/attendance/recalculate", "ATTENDANCE_SPECIALIST", "Historical processable range rebuilt with new source only"),
        ("POST /v1/time/attendance/closings", "ATTENDANCE_SPECIALIST", "New fact version/hash created; old Payroll lock bytes unchanged"),
        ("GET /v1/payroll/runs/{id}/inputs", "PAYROLL_SPECIALIST", "Already locked run still references original time version/hash")]),
    ("time.leave", "假别政策→代理预览/申请→审批扣账→撤销冲正", [
        ("POST /v1/time/leave/types", "HR_ADMIN", "Leave type code/rule configuration typed and unique"),
        ("POST /v1/time/leave/policies", "HR_ADMIN", "Effective-dated policy for matching leave type has valid range/rule version"),
        ("POST /v1/time/leave/preview", "HR_ADMIN", "Duration/calendar/balance preview writes zero leave ledger/case/attendance rows"),
        ("POST /v1/time/leave/requests/on-behalf", "HR_ADMIN", "Explicit managed subject A, permitted business interval and bounded balance reservation"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN_DISTINCT_APPROVER", "Approval appends debit/effect; reserved balance reconciles exactly once"),
        ("GET /v1/time/leave/ledger", "HR_ADMIN", "Reserve/debit entries trace case and source employment; no mutable posted entry"),
        ("POST /v1/time/leave/requests/{caseId}/revoke", "HR_ADMIN", "Permitted revocation appends reversal/release and corrects downstream Time without deleting ledger"),
        ("GET /v1/time/leave/balances", "HR_ADMIN", "Balance projection equals signed ledger aggregate for subject/type/date")]),
    ("time.overtime", "加班申请→审批确认→PAY结算→工资输入", [
        ("POST /v1/time/overtime/policies", "HR_ADMIN", "Effective policy exact rate/minute rules published, no money float"),
        ("POST /v1/time/overtime/requests", "HR_ADMIN", "Explicit subject/date range valid and no disallowed overlap"),
        ("POST /v1/time/overtime/requests/{id}/approve", "HR_ADMIN_DISTINCT_APPROVER", "Approve only valid current status and owning employment scope"),
        ("POST /v1/time/overtime/requests/{id}/confirm", "HR_ADMIN", "Actual minute confirmation generates one owning overtime record"),
        ("POST /v1/overtime/records/{recordId}/settlements", "HR_ADMIN", "PAY allocation creates exclusive settlement and precise integer minor amount"),
        ("GET /v1/time/overtime/settlements", "PAYROLL_SPECIALIST", "Settlement and payroll assignment trace record; TIMEOFF entry absent for same portion")]),
    ("time.overtime", "加班TIMEOFF结算→调休账本→政策退役不改历史", [
        ("POST /v1/overtime/records/{recordId}/settlements", "HR_ADMIN", "TIMEOFF branch posts one minute ledger entry and no PAY allocation for same minutes"),
        ("GET /v1/time/overtime/timeoff-balances", "HR_ADMIN", "Balance equals signed minute ledger with subject and source settlement"),
        ("POST /v1/time/overtime/policies/{id}/retire", "HR_ADMIN", "New use follows effective retirement; posted settlement retained"),
        ("GET /v1/time/overtime/records", "HR_ADMIN", "Historical confirmed minutes/rates/provenance unchanged")]),
    ("time.travel", "出差申请→审批→考勤链接→费用→变更/撤销", [
        ("POST /v1/travel/policies", "HR_ADMIN", "Effective policy and typed expense ceilings belong to Time"),
        ("POST /v1/travel/requests", "HR_ADMIN", "Managed subject A/date/destination accepted only in scoped active context"),
        ("POST /v1/travel/requests/{id}/approve", "HR_ADMIN_DISTINCT_APPROVER", "Approved travel creates correct attendance link exactly once"),
        ("POST /v1/travel/expenses", "HR_ADMIN", "Expense links same travel/employment; integer minor amount and policy ceiling enforced"),
        ("POST /v1/travel/requests/{id}/change", "HR_ADMIN", "Subject derives from record; amendment preserves prior travel/expense evidence"),
        ("POST /v1/travel/requests/{id}/cancel", "HR_ADMIN", "Permitted cancellation removes only current allowed attendance effect, never closed/published history"),
        ("GET /v1/travel/reports/summary", "HR_ADMIN", "Report counts and expense totals reconcile with permitted effective source changes")]),
    ("payroll.catalog", "工资项/规则版本发布→有效执行版本→退役保留旧快照", [
        ("POST /v1/payroll/items", "PAYROLL_SPECIALIST", "Unique typed earning/deduction item with integer minor/exact string configuration"),
        ("POST /v1/payroll/schemes", "PAYROLL_SPECIALIST", "Scheme items resolve typed references and deterministic ordering"),
        ("POST /v1/payroll/scheme-items/{id}/rules", "PAYROLL_SPECIALIST", "Typed whitelist-only rule creates new version, no executable user formula"),
        ("POST /v1/payroll/rules/{id}/publish", "PAYROLL_APPROVER", "Published rule version self-contained and immutable"),
        ("POST /v1/payroll/items/{id}/versions", "PAYROLL_SPECIALIST", "Item change appends version without overwriting prior published rule"),
        ("POST /v1/payroll/rules/{id}/retire", "PAYROLL_APPROVER", "Retirement future-use rule applies but locked/published inputs unchanged")]),
    ("payroll.catalog", "法定参数有效日期/精度→锁定快照→新版本不改旧工资", [
        ("POST /v1/payroll/statutory-parameters", "PAYROLL_SPECIALIST", "TAX/SI/HF version range, complete brackets and exact decimal-string rates valid"),
        ("GET /v1/payroll/statutory-parameters", "PAYROLL_SPECIALIST", "Selected as-of parameter version unambiguous and traceable"),
        ("POST /v1/payroll/runs/{id}/lock-inputs", "PAYROLL_SPECIALIST", "Snapshot stores exact applicable statutory versions and rates"),
        ("POST /v1/payroll/statutory-parameters", "PAYROLL_SPECIALIST", "Subsequent effective version preserves old input hash and immutable version bytes"),
        ("GET /v1/payroll/runs/{id}/inputs", "PAYROLL_SPECIALIST", "Old snapshot statutory values unchanged; future run can select newer eligible version")]),
    ("payroll.compensation", "合同版本→执行薪资有效分段→人工调整→锁输入", [
        ("GET /v1/employments/{employmentId}/contract-versions", "HR_ADMIN", "Agreement amount/version/range belongs to explicit subject A"),
        ("POST /v1/payroll/employee-plans", "PAYROLL_SPECIALIST", "Execution version references same employment, contract version and published scheme/rule; integer minor units"),
        ("POST /v1/payroll/adjustments", "PAYROLL_SPECIALIST", "Adjustment is typed signed minor integer with source/effective date and no unrelated subject"),
        ("POST /v1/payroll/runs/{id}/lock-inputs", "PAYROLL_SPECIALIST", "Each effective employee segment resolves exact execution version; missing/overlap produces blocker not salary fallback"),
        ("GET /v1/payroll/runs/{id}/inputs", "PAYROLL_SPECIALIST", "Both agreement linkage and execution amounts preserved independently in self-contained snapshot")]),
    ("payroll.benefit", "福利计划→参保→交易→冲正→工资/汇总", [
        ("POST /v1/benefits/plans", "BENEFITS_ADMIN", "Typed plan and exact integer minor/rate fields valid"),
        ("POST /v1/benefits/enrollments", "BENEFITS_ADMIN", "Enrollment selects subject A and effective plan; actor not implicit employee"),
        ("POST /v1/benefits/transactions", "BENEFITS_ADMIN", "Signed transaction references same enrollment/employment and period"),
        ("GET /v1/benefits/transactions", "BENEFITS_ADMIN", "Totals equal ledger transaction aggregate and field ceiling enforced"),
        ("POST /v1/benefits/transactions/{id}/reverse", "BENEFITS_ADMIN", "One reversal appends exact opposite amount without changing original row"),
        ("GET /v1/payroll/reports/summary", "PAYROLL_SPECIALIST", "New/correction payroll uses eligible benefit movement; old published payroll unchanged")]),
    ("payroll.run", "完整工资闭环：建批→成员→锁输入→计算→三人分离→发布→结算/关账", [
        ("POST /v1/payroll/runs", "PAYROLL_SPECIALIST_PREPARER_A", "DRAFT unique live period/type, earning/posting/pay date explicit, creator PREPARER membership"),
        ("POST /v1/payroll/runs/{id}/members", "PAYROLL_SPECIALIST_PREPARER_A", "Reviewer B and approver C explicitly assigned with nonoverlap active membership"),
        ("POST /v1/payroll/runs/{id}/lock-inputs", "PAYROLL_SPECIALIST_PREPARER_A", "INPUT_LOCKED snapshot captures immutable Time/compensation/rule/statutory/benefit/performance hashes; blockers explicit"),
        ("POST /v1/payroll/runs/{id}/calculate", "PAYROLL_SPECIALIST_PREPARER_A", "CALCULATED only if complete; precise per-employee payslip lines/net reconcile; no live-source fallback"),
        ("POST /v1/payroll/runs/{id}/review", "PAYROLL_SPECIALIST_REVIEWER_B", "REVIEWED only for B != preparer A and zero blockers"),
        ("POST /v1/payroll/runs/{id}/approve", "PAYROLL_APPROVER_C", "APPROVED with C distinct from A/B and durable workflow decision/effect"),
        ("POST /v1/payroll/runs/{id}/publish", "PAYROLL_APPROVER_C", "Publication updates only orthogonal publication evidence/YTD once; financial snapshot now sealed"),
        ("POST /v1/payroll/runs/{id}/mark-paid", "PAYROLL_APPROVER_C", "Disbursement records external payment evidence once, not bank clearing"),
        ("POST /v1/payroll/runs/{id}/close", "PAYROLL_APPROVER_C", "Close independent of payment ordering per ADR39; published financial/history hashes unchanged"),
        ("GET /v1/payroll/runs/{id}/reconciliation", "PAYROLL_SPECIALIST", "gross/deductions/net, payslips/lines, signed YTD and source versions reconcile exactly")]),
    ("payroll.run", "工资独立状态支路：批准→先支付/先关账→发布且保留不变量", [
        ("GET /v1/payroll/runs/{id}", "PAYROLL_APPROVER_C", "Fixture APPROVED with explicit publication/disbursement/close statuses and allowed_actions"),
        ("POST /v1/payroll/runs/{id}/mark-paid", "PAYROLL_APPROVER_C", "Allowed approved payment recording is independent of publication; repeat idempotent"),
        ("POST /v1/payroll/runs/{id}/publish", "PAYROLL_APPROVER_C", "Permitted publication after recorded payment changes publication axis only"),
        ("POST /v1/payroll/runs/{id}/close", "PAYROLL_APPROVER_C", "Valid close does not require changing financial payload or fabricate bank receipt"),
        ("GET /v1/payroll/runs/{id}", "PAYROLL_APPROVER_C", "Orthogonal states and server allowed_actions reflect actual independent result")]),
    ("payroll.run", "更正工资→原始人群/原始基线→符号YTD→更正作废", [
        ("POST /v1/payroll/runs/{id}/corrections", "PAYROLL_SPECIALIST_PREPARER_A", "Correction references sealed original and original population only, not newly joined employees"),
        ("POST /v1/payroll/runs/{id}/lock-inputs", "PAYROLL_SPECIALIST_PREPARER_A", "Correction baseline is original payslip, prior corrections not recursively folded"),
        ("POST /v1/payroll/runs/{id}/calculate", "PAYROLL_SPECIALIST_PREPARER_A", "Delta signed integer minor amount; original plus published corrections equals expected chain total"),
        ("POST /v1/payroll/runs/{id}/review", "PAYROLL_SPECIALIST_REVIEWER_B", "Separate reviewer and zero-blocker requirements unchanged"),
        ("POST /v1/payroll/runs/{id}/approve", "PAYROLL_APPROVER_C", "Correction approval uses same SOD and immutable evidence requirements"),
        ("POST /v1/payroll/runs/{id}/publish", "PAYROLL_APPROVER_C", "Signed delta applies to posting year YTD once, including negative corrections"),
        ("POST /v1/payroll/runs/{id}/corrections/void", "PAYROLL_APPROVER_C", "Void appends exact reverse of original correction delta once; later corrections unaffected"),
        ("GET /v1/payroll/runs/{id}/reconciliation", "PAYROLL_SPECIALIST", "Original and all correction/void chain hashes/amounts/actor references intact")]),
    ("payroll.run", "未批准批次双人重开→新输入版本；APPROVED及封存原批不原地重开", [
        ("GET /v1/payroll/runs/{id}/inputs", "PAYROLL_SPECIALIST", "Baseline input hash and snapshot_version captured for an eligible not-yet-APPROVED fixture"),
        ("POST /v1/payroll/runs/{id}/reopen", "PAYROLL_APPROVER_WITH_DISTINCT_DUAL_APPROVAL", "Two distinct approvers/reason/current authority required; changed source only creates a new eligible preapproval snapshot version; never reopen an APPROVED run in place"),
        ("GET /v1/payroll/runs/{id}/inputs", "PAYROLL_SPECIALIST", "New version/hash visible; prior history retained; unchanged-source reopen conflicts"),
        ("GET /v1/payroll/runs/{id}", "PAYROLL_SPECIALIST", "APPROVED/published/paid/closed fixture has no in-place reopen action; corrections/new runs preserve approved execution history")]),
    ("payroll.payslip", "管理工资条→受限导出/适配器→哈希与历史一致", [
        ("GET /v1/payroll/management/payslips", "PAYROLL_SPECIALIST", "Management employment/run subject explicit; no SELF fallback or unauthorized employee leak"),
        ("GET /v1/payroll/management/payslips/{id}", "PAYROLL_SPECIALIST", "Subject derives from owned payslip/run; amounts match sealed snapshot exactly"),
        ("GET /v1/payroll/runs/{id}/exports/bank", "PAYROLL_SPECIALIST", "Approved/sealed adapter bytes include only whitelisted nonPII columns and exact SHA256"),
        ("GET /v1/payroll/runs/{id}/exports/tax", "PAYROLL_SPECIALIST", "Synthetic export is adapter only, not filing; integer minor totals reconcile"),
        ("GET /v1/payroll/management/payslips/export", "PAYROLL_SPECIALIST", "Private export scope/field ceiling and audit correct; published bytes remain unchanged after upstream updates")]),
    ("talent.requisition", "部门编制→招聘需求→开放职位→关闭保留候选历史", [
        ("POST /v1/recruitment/requisitions", "RECRUITER", "Request references valid org/position and available approved headcount/budget"),
        ("PATCH /v1/recruitment/requisitions/{id}", "RECRUITER", "Only permitted draft/open change; code and effective staffing bounds valid"),
        ("POST /v1/recruitment/requisitions/{id}/openings", "RECRUITER", "Opening count/type belongs to requisition and cannot exceed allowed budget"),
        ("GET /v1/recruitment/requisitions/{id}/openings", "RECRUITER", "Openings reconcile requested counts and org/position context"),
        ("POST /v1/recruitment/requisitions/{id}/close", "RECRUITER", "Closure stops prohibited new use but retains applications/interviews/offers/conversions"),
        ("GET /v1/recruitment/reports", "RECRUITER", "Funnel and staffing reports distinguish closed history vs active openings")]),
    ("talent.candidate", "候选人→应聘/面试评估→Offer接受→入职转换", [
        ("POST /v1/recruitment/candidates", "RECRUITER", "Synthetic candidate created, no employee or IAM account implicitly created"),
        ("POST /v1/recruitment/candidates/{id}/applications", "RECRUITER", "Application belongs to candidate and permitted open requisition"),
        ("POST /v1/recruitment/candidates/{id}/interviews", "RECRUITER", "Interview date/status/assignee scoped to same candidate/application"),
        ("POST /v1/recruitment/candidates/{id}/evaluations", "RECRUITER", "Evaluation source and bounded typed score recorded without cross-candidate relation"),
        ("POST /v1/recruitment/offers", "RECRUITER", "Offer references eligible candidate/requisition, agreed minor units and business dates"),
        ("POST /v1/recruitment/offers/{id}/accept", "RECRUITER", "Accept is permitted/idempotent, not direct employee/account creation"),
        ("POST /v1/recruitment/candidates/{id}/convert", "RECRUITER", "Exactly one conversion→Lifecycle draft/case; People final fact waits owning effect; IAM baseline unchanged"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN", "Approved onboarding effect creates People fact once and retains candidate/offer/conversion provenance"),
        ("GET /v1/employees/{employment_id}", "HR_ADMIN", "New employee has correct org/position/contract provenance and no automatically created account")]),
    ("talent.candidate", "候选阶段/沟通/人才库→导入平台一致性", [
        ("PATCH /v1/recruitment/candidates/{id}/stage", "RECRUITER", "Stage transition matches allowed candidate lifecycle, no conversion bypass"),
        ("POST /v1/recruitment/candidates/{id}/communications", "RECRUITER", "Communication timeline belongs to same candidate with authenticated actor"),
        ("POST /v1/recruitment/candidates/{id}/talent-pool", "RECRUITER", "Tag references compiled/typed candidate pool and stays scoped"),
        ("GET /v1/recruitment/candidates/{id}/communications", "RECRUITER", "Read chronology actor/source and scoped history correct"),
        ("GET /v1/imports/types", "RECRUITER", "Versioned candidate import type/owning Talent handler discoverable; deprecated direct import cannot bypass platform")]),
    ("talent.training", "培训计划/课程/场次→报名→签到考试→结业反馈", [
        ("POST /v1/training/programs", "TRAINING_ADMIN", "Program configuration typed, no employee account requirement"),
        ("POST /v1/training/courses", "TRAINING_ADMIN", "Course cost/minor units and lifecycle references valid"),
        ("POST /v1/training/sessions", "TRAINING_ADMIN", "Session capacity and company-business dates valid"),
        ("POST /v1/training/enrollments", "TRAINING_ADMIN", "Explicit employee A active/effective for session; duplicate/capacity guards hold"),
        ("POST /v1/training/sessions/{id}/checkins", "TRAINING_ADMIN", "Check-in explicit employment A validated against session/enrollment, timestamp UTC and no other employee mutation"),
        ("POST /v1/training/exams", "TRAINING_ADMIN", "Exam passing_score/max_score and selected course/session valid"),
        ("POST /v1/training/exams/{id}/publish", "TRAINING_ADMIN", "Only eligible exam published with durable version/actor evidence"),
        ("POST /v1/training/exams/{id}/attempts", "TRAINING_ADMIN", "Exam attempt bounded score and permitted enrollment; no implicit actor employment"),
        ("POST /v1/training/enrollments/{id}/complete", "TRAINING_ADMIN", "Completion only if configured attendance/exam prerequisites met; history retained"),
        ("GET /v1/training/reports", "TRAINING_ADMIN", "Completion/cost/attendance aggregate equals synthetic source facts")]),
    ("talent.training", "培训变更/报名取消/场次关闭→保留结业与成本历史", [
        ("PATCH /v1/training/courses/{id}", "TRAINING_ADMIN", "Permitted configuration change respects existing session/enrollment effects"),
        ("POST /v1/training/enrollments/{id}/cancel", "TRAINING_ADMIN", "Cancel frees eligible capacity once and preserves attempt/completion history"),
        ("PATCH /v1/training/sessions/{id}", "TRAINING_ADMIN", "Status COMPLETED/CANCELLED only after active enrollment guard satisfied; terminal session retains history"),
        ("GET /v1/training/enrollments", "TRAINING_ADMIN", "Statuses/remaining capacity and historical report context consistent")]),
    ("talent.performance", "绩效模板→周期目标→评审/校准→结果→奖金映射→Payroll", [
        ("POST /v1/performance/templates", "HR_ADMIN", "Typed weights/indicators template version valid and deterministic"),
        ("POST /v1/performance/cycles", "HR_ADMIN", "Cycle dates/template/status valid for explicit managed population"),
        ("POST /v1/performance/cycles/{id}/publish", "HR_ADMIN", "Published cycle freezes permitted template/population context"),
        ("POST /v1/performance/goals", "HR_ADMIN", "Goal links same employment/cycle with bounded weight"),
        ("POST /v1/performance/reviews", "HR_ADMIN", "Review subject A and cycle explicit, actor never implicit subject"),
        ("POST /v1/performance/reviews/{id}/submit", "LINE_MANAGER", "Submission follows permitted state/score/weights and scoped reviewer"),
        ("POST /v1/performance/reviews/{id}/calibration", "HR_ADMIN", "Calibration preserves review evidence and result snapshot provenance"),
        ("POST /v1/performance/bonus-mappings", "HR_ADMIN", "Exact minor bonus mapping references approved same employee result"),
        ("POST /v1/performance/bonus-mappings/{id}/approve", "HR_ADMIN_DISTINCT_APPROVER", "Approved mapping enters new eligible payroll snapshot once, not old published snapshot"),
        ("GET /v1/performance/results", "HR_ADMIN", "Result snapshot/hash, review/calibration/bonus linkage reconcile")]),
    ("talent.performance", "绩效申诉→决定/新结果→新工资更正不改已发布工资", [
        ("POST /v1/performance/reviews/{id}/appeals", "HR_ADMIN", "Managed subject derives from review; appeal reason and eligibility checked"),
        ("POST /v1/cases/{caseId}/decisions", "HR_ADMIN_DISTINCT_APPROVER", "Appeal outcome/effect appends evidence, no overwrite of published result lineage"),
        ("GET /v1/performance/results", "HR_ADMIN", "New result version, prior snapshot and causal appeal remain linked"),
        ("GET /v1/payroll/runs/{id}/inputs", "PAYROLL_SPECIALIST", "Already locked/published performance input bytes unchanged; separate correction required")]),
    ("engagement.notice", "公告受众预览→草稿/审批→发布→阅读确认→撤回归档恢复", [
        ("POST /v1/engagement/notices/audience-preview", "HR_ADMIN", "Audience preview is scoped and zero notice/delivery/notification business writes"),
        ("POST /v1/engagement/notices", "HR_ADMIN", "Draft stores authorized audience selector/content version, no published recipients yet"),
        ("POST /v1/engagement/notices/{notice}/submit", "HR_ADMIN", "Submission creates pending approval evidence only"),
        ("POST /v1/engagement/notices/{notice}/decision", "HR_ADMIN_DISTINCT_APPROVER", "Only scoped distinct approver decides permitted state"),
        ("POST /v1/engagement/notices/{notice}/publish", "HR_ADMIN", "Publish snapshots authorized audience and one delivery per intended recipient"),
        ("POST /v1/engagement/notices/{notice}/acknowledge", "AUTHORIZED_NOTICE_RECIPIENT_ACTOR", "Read/ack records actual account and immutable notice version, not arbitrary employment"),
        ("POST /v1/engagement/notices/{notice}/retract", "HR_ADMIN", "Retract stops current delivery/access per policy while preserving reads/revisions"),
        ("POST /v1/engagement/notices/{notice}/archive", "HR_ADMIN", "Archive retains audience/reads/approval history"),
        ("POST /v1/engagement/notices/{notice}/restore", "HR_ADMIN", "Restore preserves original recipient/revision evidence without duplicate notifications")]),
    ("engagement.notice", "公告修订/定时发布→撤排期→提醒→阅读导出", [
        ("POST /v1/engagement/notices/{notice}/revisions", "HR_ADMIN", "Revision appends prior content/version, existing read evidence stable"),
        ("POST /v1/engagement/notices/{notice}/schedule", "HR_ADMIN", "UTC due time and company business window valid; durable schedule with live actor provenance"),
        ("POST /v1/engagement/notices/{notice}/schedule/cancel", "HR_ADMIN", "Permitted cancellation prevents scheduler publish once, no hidden success"),
        ("POST /v1/engagement/notices/{notice}/remind", "HR_ADMIN", "Reminder selects eligible unread audience and idempotent message identity"),
        ("GET /v1/engagement/notices/{notice}/reads/export", "HR_ADMIN", "Authorized private export reconciles read/ack counts, field ceiling and hash")]),
    ("engagement.notification", "管理通知查询→阅读→未读状态与对象隔离", [
        ("GET /v1/engagement/notifications", "AUTHORIZED_NOTIFICATION_RECIPIENT_ACTOR", "Only authorized recipient account notifications visible with stable message provenance"),
        ("POST /v1/engagement/notifications/{notification}/read", "AUTHORIZED_NOTIFICATION_RECIPIENT_ACTOR", "Read is idempotent and affects owning notification only"),
        ("GET /v1/engagement/notifications", "AUTHORIZED_NOTIFICATION_RECIPIENT_ACTOR", "Unread count/read state reconcile; no another recipient mutation")]),
    ("reporting.analytics", "报表定义→运行→投影新鲜度→异步导出下载", [
        ("GET /v1/reporting/definitions", "REPORT_VIEWER", "Only permitted compiled definition/configuration catalog visible"),
        ("POST /v1/reporting/definitions", "HR_ADMIN", "Allowed definition selects typed projection whitelist, not user SQL or fact writer"),
        ("POST /v1/reporting/run", "REPORT_VIEWER", "Run uses explicit as_of/filter and actor scope; source version/cutoff/freshness supplied"),
        ("POST /v1/reporting/exports", "REPORT_VIEWER", "Durable export job keeps filters/scope/field ceiling and private object identity"),
        ("GET /v1/reporting/exports", "REPORT_VIEWER", "Execution status/counters and output hash observable"),
        ("GET /v1/reporting/exports/{jobId}/download", "REPORT_VIEWER", "Fresh authorization checked at download; bytes/row counts match report run and no unauthorized PII")]),
    ("reporting.analytics", "源数据变更→旧投影标陈旧→重跑/看板一致", [
        ("GET /v1/reporting/dashboard", "REPORT_VIEWER", "Capture baseline as_of, generated_at/cutoff/source version and stale/fresh metadata"),
        ("PATCH /v1/departments/{id}", "HR_ADMIN", "Approved effective source version changes current staffing but preserves past as-of"),
        ("GET /v1/reporting/dashboard/metrics/{metric}", "REPORT_VIEWER", "Old projection cannot masquerade as current truth; freshness/partial state explicit"),
        ("POST /v1/reporting/run", "REPORT_VIEWER", "New run reads permitted updated projection and records new source/cutoff"),
        ("GET /v1/reporting/dashboard", "REPORT_VIEWER", "Totals reconcile new effective source; historical report/source hashes remain")]),
    ("reporting.subscription", "订阅创建→到期执行→报表/通知→更新/停订", [
        ("POST /v1/reporting/subscriptions", "REPORT_VIEWER", "Typed report/filter/recipient/schedule authorized; next due time persisted in UTC"),
        ("GET /v1/reporting/subscriptions", "REPORT_VIEWER", "Subscription owner, filters, due occurrence and enabled status readable without PII"),
        ("GET /v1/reporting/subscription-executions/{executionId}", "REPORT_VIEWER", "After approved existing scheduler runs: unique occurrence lease/attempts→terminal state and linked report/notification observable"),
        ("PATCH /v1/reporting/subscriptions/{subscriptionId}", "REPORT_VIEWER", "Change validates live authority and computes next occurrence without rewriting past execution"),
        ("DELETE /v1/reporting/subscriptions/{subscriptionId}", "REPORT_VIEWER", "Disable/retire prevents future scheduled work; prior report and notification evidence retained")]),
    ("platform.import", "通用版本化导入：模板→上传→零写校验→提交→行重试/错误文件", [
        ("GET /v1/imports/types", "OWNING_DOMAIN_IMPORT_OPERATOR", "Only currently authorized handler/type/version catalog visible"),
        ("GET /v1/imports/types/{type}/template", "OWNING_DOMAIN_IMPORT_OPERATOR", "Domain schema/version and download bytes stable, no business write"),
        ("POST /v1/imports/jobs", "OWNING_DOMAIN_IMPORT_OPERATOR", "Private upload/hash and Platform job/rows recorded, owning business tables unchanged"),
        ("POST /v1/imports/jobs/{id}/validate", "OWNING_DOMAIN_IMPORT_OPERATOR", "Preview validates same-employee/effective references; zero People/Org/Time/Payroll/Talent business writes"),
        ("POST /v1/imports/jobs/{id}/commit", "OWNING_DOMAIN_IMPORT_OPERATOR", "Fresh actor/capability/scope/reference validation; each owning domain command executes once per accepted row"),
        ("GET /v1/imports/jobs/{id}", "OWNING_DOMAIN_IMPORT_OPERATOR", "Row/job counts/status/hash/result/audit reconcile with exact owning table delta"),
        ("POST /v1/imports/jobs/{id}/retry-failed", "OWNING_DOMAIN_IMPORT_OPERATOR", "Only failed eligible rows retry; successful rows and immutable history unaffected"),
        ("GET /v1/imports/jobs/{id}/errors.csv", "OWNING_DOMAIN_IMPORT_OPERATOR", "Private scoped error file has row-level reason and synthetic data only")]),
    ("iam.session", "登录→自我会话查询/安全→撤销→旧会话拒绝", [
        ("POST /v1/auth/login", "SYNTHETIC_MANAGEMENT_ACCOUNT", "Valid server-side session produced; no employee business SELF grant"),
        ("GET /v1/me", "SYNTHETIC_MANAGEMENT_ACCOUNT", "Actor authority, account link and menu/action/scope are separate decisions"),
        ("GET /v1/auth/sessions", "SYNTHETIC_MANAGEMENT_ACCOUNT", "Only own session metadata visible; tokens never stored in evidence"),
        ("DELETE /v1/auth/sessions/{id}", "SYNTHETIC_MANAGEMENT_ACCOUNT", "Own selected session revoked once without deleting historical actor/account/employee"),
        ("POST /v1/auth/logout-all", "SYNTHETIC_MANAGEMENT_ACCOUNT", "All appropriate own sessions invalidated; subsequent protected request denied")]),
    ("iam.account", "显式账号开通→关联/角色绑定→停用撤会话→启用不改员工", [
        ("POST /v1/users", "SYSTEM_ADMIN", "Explicit IAM action creates synthetic account only; linked employment optional and existing business history unchanged"),
        ("PUT /v1/users/{id}/role-bindings", "SYSTEM_ADMIN", "Only canonical role-binding path accepts live role/scope/date/field ceiling whitelist"),
        ("GET /v1/users/{id}/permissions-preview", "SYSTEM_ADMIN", "Preview reflects authoritative compiled capability, object scope, page/action and field ceiling"),
        ("POST /v1/users/{id}/disable", "SYSTEM_ADMIN", "User disabled and auth version/session authority invalidated; employee/payroll/actor history preserved"),
        ("POST /v1/users/{id}/revoke-sessions", "SYSTEM_ADMIN", "Revocation idempotent and no unrelated account affected"),
        ("POST /v1/users/{id}/enable", "SYSTEM_ADMIN", "Account reenabled only via canonical IAM action; no auto new session or altered employee subject")]),
    ("iam.authorization", "角色→完整权限包/页面→预览→绑定→退役/恢复", [
        ("POST /v1/roles", "SYSTEM_ADMIN", "Role code unique and current compiled whitelist only"),
        ("PUT /v1/roles/{code}/authorization", "SYSTEM_ADMIN", "Atomic capability/scope/field/page bundle uses one writer; no client-derived authority"),
        ("PUT /v1/roles/{code}/pages", "SYSTEM_ADMIN", "Page permission and menu_visible remain independent from action execution grants"),
        ("POST /v1/system/authorization/preview-change", "SYSTEM_ADMIN", "Preview distinguishes read/page/menu/action/object scope/field ceiling correctly"),
        ("GET /v1/roles/{code}", "SYSTEM_ADMIN", "Persisted canonical bundle round-trips exact whitelist and effective dates"),
        ("POST /v1/roles/{id}/disable", "SYSTEM_ADMIN", "Future action/queued work reauthorization denied; historical binding/audit preserved"),
        ("POST /v1/roles/{id}/activate", "SYSTEM_ADMIN", "Explicit allowed activation respects compiled catalog and avoids resurrecting expired authority")]),
    ("iam.catalog", "目录资源→页面/权限草稿→发布→退役→菜单独立", [
        ("GET /v1/system/registered-resources", "SYSTEM_ADMIN", "Code-owned routes/components/APIs/actions/capabilities/scopes/field ceilings immutable whitelist"),
        ("POST /v1/system/pages", "SYSTEM_ADMIN", "DB draft selects known compiled resource, cannot invent executable route/component"),
        ("POST /v1/system/pages/{code}/publish", "SYSTEM_ADMIN", "Publication guards revision/token/atomic metadata, not a second evaluator"),
        ("GET /v1/system/pages/{code}", "SYSTEM_ADMIN", "Published page resource/digest/actions read reflect compiled catalog"),
        ("POST /v1/system/pages/{pageCode}/disable", "SYSTEM_ADMIN", "Disable/menu changes do not grant actions or switch object scope"),
        ("GET /v1/me/workspace", "SYNTHETIC_MANAGEMENT_ACCOUNT", "Workspace navigation grouping display-only; hiding menu is distinct from permitted direct access")]),
    ("iam.audit", "受限审计读取/导出→访问复核→短时紧急授权过期", [
        ("GET /v1/audit/events", "AUDITOR", "Read-only actor/action/aggregate evidence scoped with field ceiling and no credentials"),
        ("POST /v1/audit/events/export", "AUDITOR", "Private export only whitelisted fields and own authorization; source audit immutable"),
        ("GET /v1/access-review", "AUDITOR", "Review projects current effective authority and expired/revoked bindings accurately"),
        ("POST /v1/auth/break-glass", "AUTHORIZED_BREAK_GLASS_OPERATOR", "Explicit reason/duration/live authority required, no hidden permanent superuser"),
        ("POST /v1/auth/break-glass/{id}/revoke", "AUTHORIZED_BREAK_GLASS_OPERATOR", "Explicit revoke expires emergency authority and retains accountability history")]),
    ("platform.settings", "字典/参数创建修订→禁用引用→下游历史不变", [
        ("GET /v1/system/dictionaries", "SYSTEM_ADMIN", "Typed dictionary catalog visible, distinct from executable IAM capabilities"),
        ("POST /v1/system/dictionaries", "SYSTEM_ADMIN", "Unique type/code and allowed value shape created"),
        ("PATCH /v1/system/dictionaries/{id}", "SYSTEM_ADMIN", "Revision/disable follows owning rules; no published domain version overwrite"),
        ("PUT /v1/system/parameters", "SYSTEM_ADMIN", "Only compiled/typed parameters accepted; single-company scope unchanged"),
        ("GET /v1/system/parameters", "SYSTEM_ADMIN", "Settings round-trip with valid exact type and no credential exposure")]),
    ("platform.notification", "通知模板→投递→失败重试→收件箱一次可读", [
        ("POST /v1/notification-templates", "SYSTEM_ADMIN", "Typed template/channel whitelist; no arbitrary remote shell or credential values"),
        ("POST /v1/notifications/dispatch", "SYSTEM_ADMIN", "Authorized durable logical delivery identity and synthetic recipient only"),
        ("GET /v1/notifications/deliveries", "SYSTEM_ADMIN", "Delivery states/attempts/error reason observable with no secrets"),
        ("POST /v1/notifications/deliveries/{id}/retry", "SYSTEM_ADMIN", "Only failed retriable delivery repeats transport, not logical notification/business effect"),
        ("GET /v1/engagement/notifications", "AUTHORIZED_NOTIFICATION_RECIPIENT_ACTOR", "Single intended logical notification visible; duplicate/retry counts reconcile")]),
    ("platform.observability", "运行版本/健康元信息→非公开探针授权→无业务写", [
        ("GET /v1/meta", "PUBLIC", "Reported build revision recorded exactly; parity evidence separate from gate/test result"),
        ("GET /v1/health", "PUBLIC", "Contract public health envelope and request correlation valid"),
        ("GET /v1/health/ready", "AUTHORIZED_OPERATIONAL_ACTOR", "Dependency readiness guarded per actual route metadata, no secrets or business writes"),
        ("GET /v1/health/live", "AUTHORIZED_OPERATIONAL_ACTOR", "Liveness response follows actual contract; no inferred migration/runtime data success")]),
]


SPECIAL_SCENARIOS = [
    ("people.employee", "UPSTREAM_ARCHIVE", "员工归档/恢复不创建账户且不改工资历史", "P0", "Create/import/convert employee A without IAM link; capture users/user_roles/sessions and sealed payroll/input/payslip hashes; archive then restore A", ["users/user_roles/sessions counts unchanged throughout business flow", "employee and payroll historical rows/hash remain identical", "A can be read by authorized manager with no employee account"]),
    ("people.employee", "ACTOR_SUBJECT", "管理actor B与员工subject A完全分离", "P0", "Use account B optionally linked to employment B; invoke employee/profile/leave/travel/training/payroll management commands for A; include contradictory body subject on A-owned records", ["Authenticated actor B recorded in audit only", "A is subject; never falls back to B employment", "Cross-employee owned-record reference is rejected or ignored exactly as controller contract; no B business delta"]),
    ("people.profile", "TEMPORAL_DATE", "退役业务日与superseded_at区分：过去/今天/未来", "P1", "Use company Clock dates D-1/D/D+1 for education/contact/experience/certificate retirement and current/as-of reads", ["Retirement sets retirement_effective_on only; row never physically deleted", "superseded_at changes only revise, not retirement", "Future retirement remains current before D+1; historical as_of values preserved"]),
    ("people.contract", "REFERENCE_INTEGRITY", "跨员工合同/执行薪资引用拒绝", "P0", "Submit contract version for A with employment/compensation/request path for B; nonoverlap and currency-invalid variants", ["No contract/compensation row or version for B created", "No ambiguous overlap or fallback to first/latest contract", "Typed contract-versus-execution amount distinction preserved"]),
    ("organization.structure", "UPSTREAM_DISABLE", "部门调树/禁用/编制变更的二三阶影响", "P1", "Change effective org hierarchy/headcount/status for A's department; inspect requisition budget, transfer picker, manager scope, current/historical staffing", ["Hierarchy acyclic and effective closure range valid", "Future new references obey domain enabled/effective rule", "Historical assignment/attendance/locked Payroll hashes unchanged", "New staffing/requisition/current report values use new approved effective version"]),
    ("organization.position", "UPSTREAM_DISABLE", "职位/职级变更对任职与招聘且旧快照稳定", "P1", "Revise/disable position through permitted catalog API; attempt new assignment/opening and read historical position staff", ["Owning reference guard prevents prohibited new use", "Existing effective assignment/history is not deleted", "Payroll snapshot and published recruitment provenance retain old version"]),
    ("time.attendance", "BUSINESS_DATE", "当前/未来月份重算BLOCKED而非生成未来缺勤", "P0", "Submit historical/current/future month recalculations around company-local midnight with UTC timestamp crossing day", ["Only historical processable range settled", "Current/future job BLOCKED with null processable boundaries and explicit not_processed", "No future ABSENT attendance or fabricated closed Time fact", "Range/cursor and company day use shared Clock, not browser/server-local date"]),
    ("time.attendance", "WORKER_REAUTH", "重算排队后账号停用/授权版本变更/范围缩小", "P0", "Queue historical job, then disable actor or change auth_version/scope using authorized IAM; allow existing worker to attempt batch", ["Every date/employment rechecks actor enabled/live version/capability/scope", "Blocked/failed state and cursor visible; no silent completed claim", "Unauthorized subject rows unchanged; allowed earlier atomic chunks remain auditable", "No copied session token/capability stored in job"]),
    ("time.attendance", "WORKER_LEASE_IDEMPOTENCY", "任务双worker/租约过期/中断重试", "P1", "Approved test harness uses existing worker command, two claims and expired lease; retry failed job explicitly", ["Compare-and-set token prevents double claim", "Per-date employment fact and cursor commit together", "Retry skips completed date/subject and duplicate facts", "Attempts/lease/failure counters observable"]),
    ("time.attendance", "IMMUTABLE_HISTORY", "关账/重开/再关账及旧Payroll输入不可变", "P0", "Capture closed Time version/hash and payroll lock; attempt normal reopen/correction/recalculate/reclose subject to owning freeze policy", ["Old Time version/fact rows byte-identical", "An allowed new closed version gets new hash and source reference; forbidden freeze changes reject atomically", "Old payroll snapshot/payslip/YTD unchanged", "New or authorized not-yet-APPROVED reopened run selects eligible new version only"]),
    ("time.leave", "LEDGER_INVARIANT", "假勤账本reserve/debit/release/reverse与余额精确一致", "P0", "Approved/rejected/withdrawn/cancelled/revoked requests incl duplicate decision and overlapping dates", ["Signed ledger aggregate equals balance at same business date/type/employment", "Posted entries never updated/deleted", "Duplicate effect/revoke no second debit/reversal", "Closed Time/published Payroll guards prevent unauthorized retroactive mutation"]),
    ("time.overtime", "SETTLEMENT_EXCLUSIVITY", "PAY/TIMEOFF不可重复分配及分钟/金额精度", "P0", "Confirm overtime, settle PAY then attempt TIMEOFF same minutes; inverse branch; partial/duplicate allocations", ["Same eligible minutes allocated once and only one path", "TIMEOFF minute aggregate exact; PAY signed minor amount deterministic", "Payroll consumed settlement/history cannot be overwritten", "Unique logical source and retry identity prevent double pay/timeoff"]),
    ("time.travel", "REFERENCE_INTEGRITY", "出差费用跨员工/越上限/已冻结撤销", "P1", "Use travel A with expense/enrollment/body employment B, exact ceiling +1 minor unit and closed-period cancellation", ["Same-employment/record-derived subject enforced", "Over-ceiling and incompatible date/currency rejected without partial expense", "Immutable Time/payroll history remains unchanged", "Permitted travel amendments retain prior version/change/audit linkage"]),
    ("payroll.catalog", "MONEY_PRECISION", "minor整数/率decimal字符串/舍入与边界", "P0", "Use 0/1/negative adjustment/high bounds, reject fractional amount '100.05'/0.1; exact scaled rates and split segment rounding golden fixtures", ["No PHP money floats or rounding drift", "Minor-unit results exact integer with deterministic half/scale policy", "gross-deduction=net per employee and run sum exact", "Reject overflow/unsupported currency/invalid typed rule before financial writes"]),
    ("payroll.catalog", "UPSTREAM_RETIRE", "工资项/规则/法定参数退役不重解释历史", "P0", "Publish run then new/retired item/rule/statutory version; new eligible vs old locked run read/calculate attempt", ["Published rule/item/parameter bytes remain immutable", "Old input/payslip/YTD hashes unchanged", "New run explicit effective version or blocker; no live fallback", "Required missing parameter never silently zero"]),
    ("payroll.compensation", "COMPENSATION_SEGMENTS", "多员工/跨月中途多执行版本精确分段", "P0", "A and B use different schemes; A mid-period compensation/contract effective changes; unresolved/overlap/missing version variants", ["Scheme/rule/version selected per employee/effective segment, not batch scheme override", "Same-employment and full range/currency coverage", "Missing/overlap unresolved blocks rather than employment_terms or zero/full attendance fallback", "Agreement and execution amount linkage both visible"]),
    ("payroll.run", "BLOCKER_GATE", "任一员工blocker禁止review/approve/publish/pay", "P0", "Synthetic run with one incomplete closed-Time/compensation/statutory/benefit required input; calculate and attempt all financial approval actions", ["CALCULATED_WITH_BLOCKERS or explicit failure with employee blocker detail", "No review/approval/publication/disbursement on blocker run", "No payslip/YTD/receipt partial publication", "allowed_actions reflects blocker and actual actor authority"]),
    ("payroll.run", "SOD_NEGATIVE", "制单/复核/审批三人分离及旧会话重放", "P0", "A prepares; A attempts review/approve; B reviews then attempts approve; C has grant revoked while session retained", ["Distinct actor comparisons and run membership enforced server-side", "No client capability/member spoof grants authority", "Denied transition leaves financial/status/decision/effect state unchanged apart from allowed denial audit", "Live actor enabled/auth_version and allowed_actions consistent"]),
    ("payroll.run", "ORTHOGONAL_STATE", "APPROVED→pay-first/publish-first/close-unpaid组合与重复", "P0", "Approved fixtures run permitted publication/disbursement/close order combinations and duplicate actions", ["Independent publication/disbursement/close axes follow ADR39 and live state machine", "Close does not force PAID or fabricate bank clearing", "Publish/YTD and payment recording happen once", "Sealed financial payload hash unchanged on status/evidence actions"]),
    ("payroll.run", "IMMUTABLE_HISTORY", "发布后所有上游变更及导入不改原工资", "P0", "After publish modify/archive employee/org, revise compensation/contract, reopen Time, amend benefit/performance/rule; preview/import allowed current inputs", ["Original payroll/input/payslip/lines/export hashes byte-identical", "Original actor references/YTD posting evidence retained", "Published payslip/snapshot/closed Time version not import targets", "Correction command is only permitted financial history adjustment path"]),
    ("payroll.run", "CORRECTION_CHAIN", "连续更正/负delta/跨年posting/void后的有符号YTD", "P0", "Original gross100000 fixture → negative correction1 → later correction2 → void1; posting year differs earning year; repeat publish/void", ["Baseline original only and original employment population", "Chain totals and exact minor deltas reconcile without cumulative doublecount", "Signed YTD in posting year, no nonnegative clamp", "Void reverses correction1 once and does not rebase correction2/original"]),
    ("payroll.run", "REOPEN_GATE", "双人重开理由/hash变化与APPROVED/已封存原批拒绝", "P0", "Try same approver twice, missing short reason, unchanged inputs, expired authority and APPROVED/sealed run; valid eligible not-yet-approved changed-input control", ["Distinct approval/valid reason/current grant required", "Unchanged source, APPROVED and sealed run denied for in-place reopen under ADR39", "Valid eligible preapproval reopen increments snapshot version and preserves prior evidence", "No rewrite of approved or published financial execution fields"]),
    ("payroll.payslip", "EXPORT_FIELD_CEILING", "导出无PII/额外列/跨对象及哈希重现", "P0", "Approved synthetic bank/tax/payslip export under allowed/restricted role; try another run/employee, requested hidden field and old download authority", ["No national ID/mobile/bank account/address/token/credential in evidence or export", "Fields within server whitelist+ceiling, object scope checked", "Exact bytes hash and totals stable on repeated sealed export", "Adapters only, not actual bank/tax external write"]),
    ("payroll.benefit", "LEDGER_REVERSAL", "福利交易重复冲正与Payroll发布后冲正", "P0", "Reverse signed transaction twice; reverse transaction already consumed by sealed payroll; new correction fixture", ["Original transaction immutable and opposite amount posted once", "Duplicate reverse idempotent/conflict without second financial movement", "Published payroll unchanged; new/correction snapshot consumes eligible reversal", "Enrollment employment/currency/effective date integrity"]),
    ("talent.candidate", "CONVERSION_IDEMPOTENCY", "候选双提交转换/Offer关闭与不自动账号", "P0", "Two conversion requests same accepted candidate; closed/rejected offer/candidate stage variants", ["One conversion record and one Lifecycle onboarding lineage", "No direct raw People/IAM cross-domain writes", "Only approved owning effect creates employee; no IAM account by default", "Old candidate/interview/offer history retained and scope-correct"]),
    ("talent.requisition", "UPSTREAM_CLOSE", "需求关闭/岗位禁用/编制缩减对招聘下游", "P1", "Close requisition or revise org/position/headcount effective range before new application/offer/convert", ["New prohibited reference rejected per owning service, existing history retained", "Opening/application/offer counts reconcile and no partial onboarding", "Existing employee/published payroll unaffected", "Current vs historical staffing reports distinguish effective date"]),
    ("talent.training", "TRAINING_LIFECYCLE", "超容量/重复报名/签到跨对象/考试不足/取消后结业", "P1", "Use capacity boundary, duplicate enrollment, A session/checkin with B enrollment, failing score and cancelled enrollment", ["Capacity and uniqueness constraints hold concurrently", "Subject from enrollment, not actor employment or contradictory body", "Configured prerequisites enforced before completion", "Cancel/close keep completed/cost history and correct report counts"]),
    ("talent.performance", "PERFORMANCE_DOWNSTREAM", "权重/分数边界、申诉/校准及奖金重复审批", "P0", "Invalid sum/score, duplicate bonus approval, appeal changes result after payroll published", ["Typed bounded scoring and consistent weighting", "Result snapshot/appeal/calibration causal evidence preserved", "Bonus applies new eligible snapshot once", "Original sealed payroll/performance input hash unchanged"]),
    ("engagement.notice", "NOTICE_AUDIENCE_PREVIEW", "受众预览零写及受众变化后发布范围重验", "P1", "Preview notice audience, then employee archive/org transfer/role revoke before publish/scheduled execution", ["Preview creates no notice audience/read/notification/delivery row", "Publish/scheduler reauthorize and snapshot only permitted audience", "No foreign employee/recipient leak", "Old notice revision/reads remain immutable"]),
    ("engagement.notice", "NOTICE_SCHEDULER", "排期取消/过期actor/双worker/提醒去重", "P1", "Schedule and cancel; disable scheduling actor; duplicate due worker/remind/retry for same notice/version", ["No publish after valid cancellation or invalid live authority", "Lease/due identity avoids duplicate audience/message", "Failure/block status visible rather than claimed publish", "Read/ack/notification counts and revisions reconcile"]),
    ("reporting.analytics", "REPORT_FRESHNESS", "新鲜度/历史as_of/源版本/无事实写回", "P1", "Capture report source/cutoff/hash then source effective mutation; read stale dashboard and explicit new report, historical run/control", ["Old report not labelled fresh/current without source/version/cutoff evidence", "New report totals reflect effective approved change under current scope", "Historical as_of/hash unchanged", "Reporting writes only own projection/run/export tables, not People/Time/Payroll facts"]),
    ("reporting.analytics", "REPORT_SCOPE_FIELD", "报表运行/导出/下载三个时点scope与字段上限", "P0", "Run allowed scoped report; shrink grant before export/download; request hidden field/custom SQL/foreign employee", ["Live scope and field ceiling reapplied at execution/download", "Compiled definition/filter whitelist only, no arbitrary SQL", "No exported foreign rows/PII and private file authorization intact", "Denied job/result failure observable with fact tables unchanged"]),
    ("reporting.subscription", "SUBSCRIPTION_SCHEDULE", "订阅唯一occurrence/租约中断/停用与权限变更", "P1", "Due subscription double scheduler/expired worker lease; actor disable/scope shrink; retire subscription during queued execution", ["One subscription_id+scheduled_for logical execution", "Reauthorize original requesting/recipient authority per implementation", "Observable BLOCKED/FAILED/retry counters and no unauthorized report/notification", "Past report/notification retained; permitted retry not duplicate occurrence"]),
    ("platform.import", "IMPORT_PREVIEW_ZERO_WRITE", "所有注册域导入预览零业务写：有效/无效/混合行", "P0", "For each discovered import type upload synthetic valid/invalid/mixed rows and validate only; before/after hashes/counts across all domain tables", ["Only Platform import job/row/file/audit/idempotency may change", "Zero People/Org/Time/Payroll/Talent/Workflow/Lifecycle/Engagement business delta", "No employee account creation or immutable-history target", "Error rows type/version/source reason deterministic"]),
    ("platform.import", "IMPORT_COMMIT_REAUTH", "预览后上游变更/禁用/归档/权限撤销再提交", "P0", "After valid preview change referenced employment/contract/shift/scheme/policy, disable actor or alter scope/auth_version, then commit/retry", ["Execution uses fresh live authorization and reference/effective validation", "Stale preview hash or invalid reference rejected/row-failed without unauthorized partial row", "Successful earlier rows preserved/idempotent; failed row no partial owning-domain transaction", "No trusted preview flags or copied capability/session token"]),
    ("platform.import", "IMPORT_IDEMPOTENCY_ROLLBACK", "提交/重试并发、同key异payload与失败行回滚", "P0", "Submit same job/key concurrently; retry failed rows twice; same idempotency key with changed payload; owning validation failure control", ["Per-row success executes once and one logical result", "Same key different payload conflicts; no duplicate employee/compensation/ledger", "Failed row owns atomic rollback, not whole-job false all-or-nothing claim", "Job counters/results/hash/audit reconcile exact domain table delta"]),
    ("platform.import", "IMPORT_PATH_IMMUTABLE", "导入任意路径/shell/raw跨域/已发布历史目标拒绝", "P0", "Attempt user server path/unsupported type/version and published payroll/Time snapshot import; legacy candidate/employee imports control", ["Private upload only, no shell or user server path executed", "No DatabaseMigrationTarget web adapter or raw cross-domain writer", "Unsupported/immutable target denied and business hashes unchanged", "Employee/candidate input goes owning command and never automatic IAM account"]),
    ("iam.account", "ACCOUNT_EMPLOYMENT_SEPARATION", "账号停用/历史链接与员工归档相互独立", "P0", "Employee with no account and linked employee with disabled account; archive/restore employee and enable/disable account separately", ["Historical link and audit actor retained", "No implicit new account from employee path", "No employee/payroll history deletion to satisfy IAM change", "Management subject never derives from actor link by default"]),
    ("iam.authorization", "AUTHORITY_AXES", "页面访问/menu/action/object scope/field ceiling独立", "P0", "Compiled role bundles with visible-menu no action, hidden-menu allowed page, action allowed but foreign object/field denied; expired binding/role retire", ["No menu group/visibility acting as capability selector", "Direct page permission independent from action capability", "Object scope and field ceiling still deny foreign object/sensitive field", "Revoked/expired authority cannot reenter via old session/queued job"]),
    ("iam.catalog", "CATALOG_WHITELIST_RACE", "未知目录资源/发布并发/digest与旧路径退役", "P0", "Try DB-created unknown route/component/capability/scope; concurrent catalog publish revisions; legacy role/user role-write paths", ["Compiled whitelist enforced, no second evaluator/catalog", "Publication revision/guard atomic and source digest exact", "Retired compatibility write APIs cannot bypass canonical role bindings", "No hidden admin shortcut or permanent superuser invented"]),
    ("platform.observability", "AUDIT_OUTBOX_ATOMICITY", "命令失败/重复效果与audit/outbox/receipt完整性", "P1", "Existing approved test harness triggers precommit command failure and retriable postcommit effect failure; repeat command identity", ["Synchronous business+outbox/audit atomicity per owning transaction", "Postcommit failed effect stays observable and does not imply whole case rollback", "Retry/receipt correlation unique and no duplicated downstream business movement", "Immutable audit/effect attempt history retained, no credential/PII evidence"]),
    ("platform.settings", "SINGLE_COMPANY_NO_TENANT", "参数/请求租户字段不形成第二公司/授权边界", "P0", "Send unsupported tenant/legal_entity values on ordinary management requests/settings; inspect schema and company singleton", ["No tenant/legal-entity column or switching context created", "Unknown values cannot widen scope/grant authority", "One company timezone used for business day", "Historical physical table name legal_entity_calendars is not tenant control plane"]),
]


PRIORITY_CHAINS = [
    {"priority": "P0", "chain": ["Organization org/position/headcount", "Talent requisition→offer→candidate conversion", "Lifecycle onboarding approval/effect", "People employment/contract version", "Payroll execution compensation", "Time closed monthly fact", "Payroll lock/calculate/SOD/publish", "YTD/correction/export", "Reporting freshness"], "invariants": ["no automatic IAM account", "actor≠subject", "single company", "integer minor units", "published history immutable"]},
    {"priority": "P0", "chain": ["People contract agreement amend", "Lifecycle append-only contract version", "Payroll effective execution compensation segment", "locked snapshot", "signed correction/void YTD"], "invariants": ["no employment_terms live salary fallback", "same employment/valid range/currency", "original baseline and original population"]},
    {"priority": "P0", "chain": ["Time calendar/shift/punch", "leave/overtime PAY or TIMEOFF/travel approval", "attendance recalc job", "Time close/reopen/new version", "Payroll original lock vs correction"], "invariants": ["no current/future synthetic ABSENT", "posted ledgers immutable", "old Time/payroll hashes stable"]},
    {"priority": "P0", "chain": ["Platform import upload/template", "preview zero business write", "IAM revoke/subject archive/reference change", "commit live revalidation", "owning domain command", "failed-row retry/idempotency", "Payroll/Time immutable target guard"], "invariants": ["no raw cross-domain writes", "no web offline adapter", "no employee account provisioning"]},
    {"priority": "P0", "chain": ["IAM role/user disable or scope/auth_version change", "queued Time/import/report/notice work", "live worker reauthorization", "observable blocked/failed state", "no unauthorized subject/report/notification delta"], "invariants": ["no copied token/capability", "cursor+fact atomic chunks", "no stale-authority replay"]},
    {"priority": "P1", "chain": ["Talent performance result/appeal→bonus approval", "Payroll locked input/correction", "Reporting source hash/freshness/export"], "invariants": ["old published payroll unchanged", "bonus once", "scope/field ceiling at run/export/download"]},
    {"priority": "P1", "chain": ["Lifecycle offboard/rehire", "People effective history", "IAM optional linked-account revocation", "Time final facts", "Payroll historical/next run", "Reporting as_of"], "invariants": ["history and actor links retained", "no automatic account on rehire", "no destructive cleanup"]},
]


def match_patterns(names, patterns):
    result = []
    for name in names:
        if any(re.fullmatch(re.escape(p).replace(r"\*", ".*"), name) for p in patterns):
            result.append(name)
    return sorted(result)


def normal_api(key):
    return re.sub(r"\{[^}]+\}", "{}", key).rstrip("/")


def build_business_inventory(root, out, tables, routes, classes, pages, action_catalog, sources):
    table_names = {t["name"] for t in tables}
    table_owner = {t["name"]: t["owner_module"] for t in tables}
    page_map = {p["page_code"]: p for p in pages}
    route_map = {r["id"]: r for r in routes}
    norm_map = collections.defaultdict(list)
    for r in routes:
        norm_map[normal_api(r["id"])].append(r)
    modules = []
    modules_by_key = {}
    questions = []
    for index, s in enumerate(SPECS, 1):
        m = {"id": "R26-DOM-" + s["key"].upper().replace(".", "-"), "name": s["name"], "backend_owner_module": s["owner"],
             "subdomain_key": s["key"], "table_selection_patterns": s["table_patterns"], "tables": match_patterns(table_names, s["table_patterns"]),
             "upstream_tables": match_patterns(table_names, s["upstream_patterns"]), "downstream_impact": s["downstream"], "business_rules": s["business_rules"],
             "pages": [p for p in s["page_codes"] if p in page_map], "page_evidence_status": "COMPILED_STATIC_NOT_BROWSER_TESTED",
             "api_operation_ids": [], "services": [], "contracts": [], "flow_ids": [], "case_ids": [], "runtime_status": "NOT_TESTED"}
        m["owning_tables"] = [t for t in m["tables"] if table_owner[t] == s["owner"]]
        m["foreign_owned_reference_tables"] = [t for t in m["tables"] if table_owner[t] != s["owner"]]
        m["writer_contract_boundary"] = "Only backend_owner_module owning commands may mutate owning tables; foreign-owned reference tables are accessed through Contracts/projections, never direct writes."
        absent = [p for p in s["page_codes"] if p not in page_map]
        if absent:
            m["unresolved_page_hints"] = absent
        modules.append(m)
        modules_by_key[s["key"]] = m

    controller_spec = {ctrl: s["key"] for s in SPECS for ctrl in s["controllers"]}
    for r in routes:
        ctrl = r.get("controller", "") or ""
        ctrl_name = ctrl.split("\\")[-1]
        key = controller_spec.get(ctrl_name)
        # RecruitmentController contains both requisition and candidate commands.
        if r["path"].startswith("/v1/recruitment/requisitions") or r["path"] in ("/v1/recruitment/budget",):
            key = "talent.requisition"
        if ctrl_name == "TimeCatalogController" and any(x in r["path"] for x in ("/punches", "/attendance")):
            key = "time.attendance"
        if ctrl_name == "TimeCatalogController" and "/leave" in r["path"]:
            key = "time.leave"
        if key is None:
            owner = r.get("owner_module") or "Platform"
            key = next(s["key"] for s in SPECS if s["owner"] == owner)
            questions.append({"status": "UNVERIFIED", "kind": "unclassified_controller_fallback", "route": r["id"], "controller": ctrl, "assigned_subdomain": key})
        r["business_subdomain"] = modules_by_key[key]["id"]
        modules_by_key[key]["api_operation_ids"].append(r["id"])
        for service in r.get("service_sources", []):
            if service not in modules_by_key[key]["services"]:
                modules_by_key[key]["services"].append(service)

    # In addition to HTTP imports, link owning domain models and Contracts.
    for m in modules:
        model_paths = [model["path"] for t in tables if t["name"] in m["tables"] for model in t.get("models", [])]
        m["model_sources"] = sorted(set(model_paths))
        m["migration_sources"] = sorted({x["path"] for t in tables if t["name"] in m["tables"] for x in t.get("migrations", [])})
        m["contracts"] = sorted({dep for service in m["services"] for dep in classes.get(service["class"], {}).get("contracts_cross_module", [])})
        m["operations"] = [
            {"api": r["id"], "operation_id": (r.get("openapi") or {}).get("operation_id"), "controller": r.get("controller"), "controller_method": r.get("action"),
             "capabilities_and_scopes": r.get("capabilities", []), "services": r.get("service_sources", []), "table_candidates": r.get("data_tables_static_candidate", []),
             "source": r.get("source"), "mapping_status": "STATIC_AND_RUNTIME_ROUTE_METADATA_NOT_REQUEST_TESTED"}
            for r in routes if r.get("business_subdomain") == m["id"]]
        if not m["api_operation_ids"]:
            m["surface_limit"] = "No registered Web API/page; CLI/protocol infrastructure only. Do not invent a browser CRUD loop."

    flows = []
    for index, (key, title, definitions) in enumerate(FLOW_DEFS, 1):
        m = modules_by_key[key]
        fid = f"R26-FLOW-{index:03d}"
        steps = []
        missing = []
        for n, (api, actor, assertion) in enumerate(definitions, 1):
            r = route_map.get(api)
            if r is None and len(norm_map[normal_api(api)]) == 1:
                r = norm_map[normal_api(api)][0]
            if not r:
                missing.append(api)
            real_api = r["id"] if r else api
            business_tables = sorted(set((r or {}).get("data_tables_static_candidate", []) + m["tables"]))
            business_tables = [t for t in business_tables if t in table_names]
            method = real_api.split(" ", 1)[0]
            steps.append({"step": n, "api": real_api, "actor_role_or_persona": actor,
                          "actual_capability_scope_metadata": (r or {}).get("capabilities", []), "eligible_role_codes_metadata": (r or {}).get("runtime_eligible_role_codes_metadata", []),
                          "subject": "Explicit synthetic employment A or employment derived from owning domain record; never actor's linked employment fallback" if key not in ("iam.session", "iam.catalog", "platform.observability") else "Authenticated account or code-owned resource; no implicit employee business subject",
                          "state_transition_or_result": assertion, "tables_to_assert": business_tables,
                          "assertions": [assertion, "HTTP response follows registered OpenAPI envelope/status and expected object identity", "Capture before/after permitted owning-table delta, immutable reference/version hashes and audit actor/causal IDs; no other subject write" if method not in ("GET", "HEAD") else "Read/export is scope/field-ceiling correct; allowed observability/artifact writes are separated from zero domain-fact writeback"],
                          "api_request_schema_reference": (r or {}).get("openapi", {}).get("request_body") if (r or {}).get("openapi") else None,
                          "controller_source": (r or {}).get("controller_source"), "controller_method_line": (r or {}).get("controller_action_line"),
                          "service_sources": (r or {}).get("service_sources", []), "route_source": (r or {}).get("source"),
                          "registration_evidence": "LEAD_RUNTIME_ROUTE_METADATA" if r else "UNVERIFIED_ROUTE_HINT", "status": "NOT_TESTED"})
        flow = {"id": fid, "module_id": m["id"], "subdomain": key, "title": title, "type": "NORMAL_CLOSED_LOOP_PLAN", "status": "NOT_TESTED",
                "preconditions": ["Approved synthetic nonproduction fixture and authorized write scope supplied by lead", "Live route, company timezone, field ceiling and distinct actor grants confirmed", "Subject A exists independently of optional account; other subject B control fixture", "Before/after MySQL table/row counts and immutable hashes captured without credentials/PII"],
                "steps": steps, "first_order_owning_tables": m["tables"], "second_order_influence": m["downstream_impact"],
                "third_order_influence": ["downstream immutable snapshots/ledgers remain stable or use explicit new/correction version", "effective-dated scope and historical reports remain accurate", "outbox/notification/export/retry/freshness traceable under live actor authority"],
                "terminal_invariants": m["business_rules"] + ["No unexpected owning-table or other employee delta", "All unexecuted assertions remain NOT_TESTED, not PASS"],
                "source_registration_status": "ALL_STEPS_RESOLVED" if not missing else "UNVERIFIED_MISSING_STEP_ROUTE", "missing_api_hints": missing}
        if key.startswith("payroll"):
            flow["normative_sources"] = [{"path": "docs/adr/0039-payroll-execution-compensation-and-time-fact-versions.md", "lines": [25, 40, 44, 50, 63, 74, 85]}, {"path": "AGENTS.md", "rule": "V2.4 immutable, money minor integers, management actor/subject"}]
        elif key == "people.profile":
            flow["normative_sources"] = [{"path": "docs/adr/0050-profile-retirement-effective-date.md", "lines": [34, 40, 41]}]
        elif key == "reporting.subscription":
            flow["normative_sources"] = [{"path": "docs/adr/0051-report-subscription-scheduled-execution.md", "line": 3}]
        else:
            flow["normative_sources"] = [{"path": "docs/03-data-model.md", "lines": [13, 20, 23, 45, 53]}, {"path": "docs/01-architecture.md", "lines": [14, 17, 20, 26]}]
        flows.append(flow)
        m["flow_ids"].append(fid)
        if missing:
            questions.append({"status": "UNVERIFIED", "kind": "curated_flow_missing_route", "flow_id": fid, "api_hints": missing})

    # Cases deliberately remain plans. A route-existence assertion cannot PASS.
    cases = []
    first_flow = {m["id"]: next((f["id"] for f in flows if f["module_id"] == m["id"]), None) for m in modules}
    module_ids = {m["id"]: m for m in modules}
    table_index = {t["name"]: index for index, t in enumerate(tables)}

    def schema_refs(value):
        found = set()
        if isinstance(value, dict):
            if isinstance(value.get("$ref"), str):
                found.add(value["$ref"])
            for nested in value.values():
                found.update(schema_refs(nested))
        elif isinstance(value, list):
            for nested in value:
                found.update(schema_refs(nested))
        return sorted(found)

    def api_contract_link(api):
        r = route_map[api]
        contract = r.get("openapi") or {}
        contract_api = r.get("openapi_path_template") or api
        method, url = contract_api.split(" ", 1)
        pointer = "/paths/" + url.replace("~", "~0").replace("/", "~1") + "/" + method.lower()
        return {"api": api, "operation_id": contract.get("operation_id"),
                "source": {"path": "docs/openapi/openapi.yaml", "sha256": sources["docs/openapi/openapi.yaml"]["sha256"], "json_pointer": pointer},
                "request_body_json_pointer": pointer + "/requestBody" if contract.get("request_body") is not None else None,
                "request_schema_references": schema_refs(contract.get("request_body")),
                "parameter_contracts": [{"name": p.get("name"), "in": p.get("in"), "required": p.get("required", None if p.get("$ref") else False), "source_reference": p.get("$ref"), "schema_references": schema_refs(p), "resolution_status": "REFERENCED_PARAMETER_NOT_RESOLVED_HERE" if p.get("$ref") else "INLINE_PARSED_CONTRACT"} for p in contract.get("parameters", [])],
                "response_codes": contract.get("response_codes", []), "response_contract_json_pointer": pointer + "/responses", "route_source": r.get("source"),
                "entity_index_candidate_links": [{"table": name, "path": "docs/testing/evidence/R26_20261225_feeb236f/inventory/data/tables.json", "json_pointer": f"/tables/{table_index[name]}", "mapping_status": "STATIC_TABLE_CANDIDATE_NOT_PROVEN_WRITE_SET"} for name in sorted(set(r.get("data_tables_static_candidate", []))) if name in table_index],
                "mapping_status": "REGISTERED_API_PARSED_CONTRACT_NOT_REQUEST_TESTED"}

    def source_ref(path, start, end, note):
        assert path in sources and 1 <= start <= end <= sources[path]["lines"], (path, start, end)
        return {"path": path, "sha256": sources[path]["sha256"], "observed_lines": [start, end], "note": note, "evidence_type": "SOURCE_ONLY_NOT_RUNTIME_PROOF"}

    def add_case(mid, fid, title, category, priority, apis, setup, assertions, steps=None, expected_codes=None, evidence=None):
        cid = f"TC26-FLOW-{len(cases) + 1:04d}"
        c = {"id": cid, "flow_id": fid, "module_id": mid, "title": title, "category": category, "priority": priority, "status": "NOT_TESTED",
             "apis": apis, "setup": setup, "steps": steps or [{"action": "Execute only after approved synthetic fixture and live authorization setup", "apis": apis}],
              "assertions": assertions, "expected_http_codes": expected_codes or "PER_REGISTERED_OPENAPI_AND_OWNING_STATE", "required_evidence": evidence or ["API request/response redacted", "MySQL before/after owning-table counts/selected synthetic rows and immutable hashes", "audit/outbox/effect causal IDs", "browser action/negative scope evidence when applicable"],
              "execution_conditions": ["No real PII or credentials; fixture IDs substituted by lead", "No business code, schema, permission configuration bypass or authorization changes to make a test pass", "Record NOT_TESTED/BLOCKED for unavailable dependency; no inferred PASS"]}
        c["source_contract_links"] = [api_contract_link(api) for api in apis]
        cases.append(c)
        module_ids[mid]["case_ids"].append(cid)
        return c

    for f in flows:
        add_case(f["module_id"], f["id"], f["title"], "NORMAL_CLOSED_LOOP", "P0" if f["subdomain"].startswith(("payroll", "platform.import", "time.attendance")) else "P1",
                 [s["api"] for s in f["steps"]], f["preconditions"], f["terminal_invariants"] + ["Every step assertion satisfied with real API/DB/downstream evidence"], f["steps"])

    for r in routes:
        mid = r["business_subdomain"]
        fid = first_flow[mid]
        method, path = r["method"], r["path"]
        action = r.get("action") or ""
        legacy = bool(re.search(r"retired|deprecated|legacy", action, re.I))
        transition = method in ("POST", "PUT", "PATCH", "DELETE")
        lifecycle = "READ" if method == "GET" else "RETIRE_REVOKE_OR_ARCHIVE" if method == "DELETE" else "UPDATE_OR_VERSION" if method in ("PUT", "PATCH") else "CREATE" if action.startswith(("store", "create", "onboard")) else "STATE_TRANSITION_OR_COMMAND"
        priority = "P0" if mid.startswith(("R26-DOM-PAYROLL", "R26-DOM-IAM", "R26-DOM-PLATFORM-IMPORT")) else "P1"
        positive_asserts = ["Actual registered API and OpenAPI envelope/object ID/response fields match", "Only live authorized actor/capability/scope/field-ceiling can use the operation", "Actor and employee subject remain independent", "Relevant owning-table delta/status/version/read result and downstream module references reconcile"]
        if legacy:
            positive_asserts = ["Retired compatibility route returns documented retirement error, never writes via second path", "No employee self-service or legacy role-write bypass restored", "Owning business/account/history tables unchanged apart from allowed denial audit"]
        if method == "GET":
            positive_asserts += ["No domain-fact writeback; separate authorized audit/export/artifact side effects from pure read"]
        if mid.startswith("R26-DOM-PAYROLL"):
            positive_asserts += ["Integer minor/decimal-string exactness; no live-source reinterpretation or sealed history mutation"]
        add_case(mid, fid, r["id"] + " 全生命周期操作回读", "API_LIFECYCLE_" + lifecycle, priority, [r["id"]],
                 ["Use actual eligible synthetic actor and required current object status", "Use valid schema/reference/version/effective date from OpenAPI and owning service", "Capture baseline owning tables/hash and other-subject control"], positive_asserts,
                 steps=[{"api": r["id"], "controller": r.get("controller"), "method": action, "source": r.get("source"), "service_sources": r.get("service_sources", []), "table_candidates": r.get("data_tables_static_candidate", []), "lifecycle_operation": lifecycle}],
                 expected_codes=[410] if legacy else [int(c) for c in (r.get("openapi") or {}).get("response_codes", []) if str(c).isdigit() and 200 <= int(c) < 300] or "OWNING_CONTRACT")
        if r.get("capabilities"):
            add_case(mid, fid, r["id"] + " 未认证/无能力不可执行", "AUTHENTICATION_CAPABILITY_NEGATIVE", priority, [r["id"]],
                     ["Absent/expired session control and live session lacking only required capability; do not weaken role grants"],
                     ["Authentication/capability denial follows documented error code/status", "No domain business state change, no unauthorized object payload/PII", "Allowed denial audit is separated from business delta"], expected_codes=[401, 403])
            add_case(mid, fid, r["id"] + " 对象范围/字段上限负向", "SCOPE_FIELD_CEILING_NEGATIVE", priority, [r["id"]],
                     ["Valid actor has operation capability but foreign employment/org/run/case/recipient scope or lower field ceiling", "Use owned-record path A with contradictory body B where applicable"],
                     ["Foreign object denied/not disclosed or filtered by actual contract", "Fields never exceed server ceiling; requested client field/capability flag cannot grant access", "No other subject mutation or implicit actor-subject fallback"], expected_codes="403/404_OR_SCOPE_FILTERED_PER_CONTRACT")
        if transition and not legacy:
            add_case(mid, fid, r["id"] + " 非法状态/类型/引用/日期全量拒绝", "INVALID_STATE_REFERENCE_PAYLOAD", priority, [r["id"]],
                     ["Missing required fields / malformed type / nonexistent or cross-employment reference / invalid effective date / forbidden current status variants"],
                     ["Owning validation and state guards reject all prohibited variants with documented reason", "Synchronous command has no partial owning-domain transaction or immutable history change", "Async case/job failures remain explicit, not assumed global rollback"], expected_codes="4XX_PER_OWNING_CONTRACT")
        if r.get("idempotency_middleware") or (transition and any(s in action.lower() for s in ("approve", "publish", "confirm", "reverse", "retry", "cancel", "void", "decision"))):
            add_case(mid, fid, r["id"] + " 重复/并发/同key异payload幂等", "IDEMPOTENCY_CONCURRENCY", priority, [r["id"]],
                     ["Repeat same request+Idempotency-Key sequentially and concurrently; changed payload with same key control; valid state fixture"],
                     ["One logical command/result/decision/effect/ledger/publication", "Same-key different payload rejected if middleware applies; otherwise owning state/unique guard prevents duplicate effect", "Successful earlier row/history not reexecuted; counters and audit causal IDs reconcile"])
        if transition and any(classes.get(s["class"], {}).get("transaction_sites") for s in r.get("service_sources", [])):
            add_case(mid, fid, r["id"] + " 同步失败原子回滚/异步失败可观测", "ROLLBACK_FAILURE_OBSERVABILITY", priority, [r["id"]],
                     ["Use existing approved isolated test harness or validation fixture for precommit failure, not production code edits", "For async effect use supported failure/retry fixture and compare transaction boundary"],
                     ["Precommit owning business changes roll back as one transaction", "Other-module writes occur only via Contracts/owning commands", "Postcommit case/job/effect failure recorded with attempt/retry, never falsely counted as complete rollback", "No duplicate posted ledger/payslip or lost immutable evidence"])

    for key, category, title, priority, setup, assertions in SPECIAL_SCENARIOS:
        m = modules_by_key[key]
        fid = first_flow[m["id"]]
        apis = [r["id"] for r in routes if r["business_subdomain"] == m["id"]]
        add_case(m["id"], fid, title, category, priority, apis, [setup], assertions)

    # Append source-grounded plans without renumbering existing cases or running them.
    workflow = modules_by_key["workflow.approval"]
    workflow_apis = ["POST /v1/workflow/templates", "POST /v1/cases", "POST /v1/cases/{id}/submit", "GET /v1/tasks/my", "POST /v1/cases/{caseId}/decisions", "GET /v1/cases/{id}/timeline"]
    c = add_case(workflow["id"], "R26-FLOW-014", "模板原数组乱序/条件false与审批sequence后续推进一致", "SNAPSHOT_ADVANCE_CONSISTENCY", "P1", workflow_apis,
                 ["Only after approved synthetic fixture: use the registered template API to create a PUBLISHED template with valid unique keys/sequences and START/APPROVAL/END; preserve a deliberately permuted raw array", "Use the supported condition DSL to make one approval node false for explicit subject A; eligible existing synthetic assignees and authorized template/case actors only", "Compare sorted control template with permuted/conditional variant through normal create/submit/decision APIs; never edit template snapshots or tasks directly"],
                 ["Initial and all later approval tasks obey the same applicable condition/sequence contract", "A false condition creates no actionable task; raw array order cannot skip required remaining approvals or approve early", "Timeline, instance current_node_key, tasks and decision/effect outcomes reconcile for both control and variant", "No duplicate effects, other-subject writes or state-machine/permission changes are introduced"],
                 expected_codes="REGISTERED_SUCCESS_OR_DOCUMENTED_TEMPLATE_VALIDATION; NO_INFERRED_RUNTIME_FAILURE")
    c["static_question_status"] = "UNVERIFIED"
    c["static_question_ids"] = ["R26-DATA-Q009"]
    c["source_references"] = [source_ref("backend/app/Modules/Workflow/Services/TemplateService.php", 179, 179, "Validated original node array is persisted"), source_ref("backend/app/Modules/Workflow/Services/CaseService.php", 265, 276, "Submission filters conditions and sorts sequence"), source_ref("backend/app/Modules/Workflow/Services/DecisionService.php", 509, 562, "Later advancement enumerates raw snapshot APPROVAL keys")]
    questions.append({"id": "R26-DATA-Q009", "status": "UNVERIFIED", "kind": "workflow_snapshot_condition_sequence_consistency", "case_id": c["id"], "source_references": c["source_references"], "note": "Different local source algorithms are observed; a normal published-template API fixture must establish actual behavior. Not a proven defect or permission to change workflow algorithms."})

    c = add_case(workflow["id"], "R26-FLOW-014", "多审批人首个APPROVE后另一个RETURN的状态/原子性", "RETURN_AFTER_PARTIAL_APPROVAL", "P1", workflow_apis,
                 ["Approved synthetic published template uses a supported active ROLE assignee rule with at least two already eligible distinct reviewers and required_count=2; subject A differs from actor-derived employment", "Create/submit normally; reviewer B APPROVEs once, then reviewer C RETURNs with a valid reason and distinct command identity", "Capture task/instance/case/decision/event/effect state after B, before C, and after C; no raw row setup, hidden admin or compiled grant modification"],
                 ["Owning documented RETURN transition and HTTP result are consistent after partial approval", "If a documented conflict rejects RETURN, its transaction leaves prior successful approval and pending task/instance state unchanged apart from allowed denial audit", "If RETURN succeeds, returned/submitted case, cancelled instance/tasks and timeline agree; approval does not imply EFFECTIVE", "No generic 500, partial decision/effect or erased successful approval history"], expected_codes="DOCUMENTED_RETURN_RESULT_OR_409_WITH_ATOMIC_REJECTION")
    c["static_question_status"] = "UNVERIFIED"
    c["static_question_ids"] = ["R26-DATA-Q010"]
    c["source_references"] = [source_ref("backend/app/Modules/Workflow/Services/DecisionService.php", 391, 393, "First approval moves SUBMITTED to IN_REVIEW"), source_ref("backend/app/Modules/Workflow/Services/DecisionService.php", 415, 427, "RETURN requests transition back to SUBMITTED"), source_ref("backend/app/Modules/Workflow/Domain/WorkflowStateMachine.php", 20, 27, "IN_REVIEW has no SUBMITTED transition")]
    questions.append({"id": "R26-DATA-Q010", "status": "UNVERIFIED", "kind": "workflow_return_after_partial_approval_transition", "case_id": c["id"], "source_references": c["source_references"], "note": "Source path may conflict after an earlier approval; actual normal-API result and rollback must be verified. Do not alter the state machine under V2.7 audit scope."})

    c = add_case(workflow["id"], "R26-FLOW-014", "case_no双并发不同key与UTC前缀/公司业务日边界", "CASE_NUMBER_CONCURRENCY_BOUNDARY", "P1", ["POST /v1/cases", "GET /v1/cases", "GET /v1/cases/{id}/timeline"],
                 ["Two authorized synthetic actors create distinct valid cases for explicit subjects using different idempotency keys concurrently in the approved test environment", "Repeat around a shared-clock UTC/company-midnight boundary using existing approved clock fixture only; retain company business_date separately from the technical case_no prefix", "Read the installed cases_case_no_unique evidence and capture committed case/audit/outbox state; do not drop the unique constraint or use same-key replay as the only concurrency test"],
                 ["Committed cases have distinct case_no and one logical creation each; a documented collision/retry preserves the earlier committed case and permits safe normal retry", "No unhandled 500, partial case/member/event/outbox state or overwritten earlier case", "Company business dates use the shared clock/calendar contract; a UTC technical identifier prefix alone is not reported as a date defect", "Existing case_no unique remains installed and unchanged"], expected_codes="REGISTERED_CREATE_SUCCESS_OR_DOCUMENTED_CONTROLLED_CONFLICT")
    c["static_question_status"] = "UNVERIFIED"
    c["static_question_ids"] = ["R26-DATA-Q011"]
    c["source_references"] = [source_ref("backend/app/Modules/Workflow/Services/CaseService.php", 434, 439, "UTC-date prefix plus COUNT+1 candidate number"), source_ref("backend/database/migrations/2026_11_23_000100_create_workflow_tables.php", 48, 65, "Original case number and composite unique definition"), source_ref("backend/database/migrations/2026_11_26_000320_drop_tenant_and_legal_entity_columns.php", 53, 63, "Single-company replacement unique keys")]
    case_table = next(t for t in tables if t["name"] == "cases")
    c["installed_unique_evidence"] = [constraint for constraint in case_table["constraints"] if constraint.get("kind") == "unique" and constraint.get("columns") == ["case_no"]]
    assert c["installed_unique_evidence"], "Existing case_no uniqueness must not be misreported as missing"
    questions.append({"id": "R26-DATA-Q011", "status": "UNVERIFIED", "kind": "workflow_case_number_concurrency_handling", "case_id": c["id"], "source_references": c["source_references"], "installed_unique_evidence": c["installed_unique_evidence"], "note": "COUNT+1 allocation requires true different-key concurrency evidence. Existing installed uniqueness is confirmed by parent metadata; no missing-unique or runtime-500 claim. UTC technical prefix applicability differs from a business DATE."})

    time = modules_by_key["time.attendance"]
    c = add_case(time["id"], "R26-FLOW-018", "Time重开/变更对不同Payroll状态及成员的冻结契约", "PAYROLL_FREEZE_REOPEN_MEMBERSHIP", "P0", ["POST /v1/time/attendance/closings/{id}/reopen", "POST /v1/time/attendance/recalculate", "POST /v1/time/attendance/closings", "GET /v1/payroll/runs/{id}/inputs"],
                 ["Resolve latest approved Time reopen/freeze policy before selecting HTTP expectations; use separate historical-period synthetic fixtures with INPUT_LOCKED/APPROVED/PUBLISHED/PAID/CLOSED runs", "Employee A participates in each relevant run; authorized B nonmember control distinguishes period from membership; build all states through supported APIs/SOD actors", "Capture old closed Time version/hash and every locked Payroll input hash, then normal reopen/recalculate/reclose where allowed; no mutation of consumed fact/snapshot rows"],
                 ["Freeze and reopening results follow the approved owning policy, with member/nonmember and independent run-state evidence", "Every already-consumed Time version and locked/approved/published Payroll snapshot remains byte-identical regardless of allowed new upstream versions", "An allowed reopen retains the old Time version and a later close creates a new version; no in-place reinterpretation of approved payroll", "Missing/failing Payroll lock reader fails closed and no V2.7 business algorithm/state change is made"], expected_codes="PER_LATEST_APPROVED_FREEZE_REOPEN_CONTRACT; APPLICABILITY_MUST_BE_RESOLVED")
    c["static_question_status"] = "UNVERIFIED"
    c["static_question_ids"] = ["R26-DATA-Q012"]
    c["source_references"] = [source_ref("backend/app/Modules/Payroll/Services/PayrollPeriodLockReaderService.php", 19, 29, "Reader predicate includes PUBLISHED/PAID/CLOSED plus membership"), source_ref("backend/app/Modules/Time/Services/PayrollFreezeGuard.php", 141, 169, "Owning Time closure and read-port freeze checks"), source_ref("docs/adr/0039-payroll-execution-compensation-and-time-fact-versions.md", 34, 46, "Locked inputs and closed Time versions are immutable"), source_ref("docs/adr/0039-payroll-execution-compensation-and-time-fact-versions.md", 59, 64, "Approved-run immutability and orthogonal axes")]
    questions.append({"id": "R26-DATA-Q012", "status": "UNVERIFIED", "kind": "time_payroll_freeze_reopen_membership_policy", "case_id": c["id"], "source_references": c["source_references"], "note": "INPUT_LOCKED/APPROVED are absent from the read-port predicate, but another owning guard may apply and upstream new versions need not mutate a locked snapshot. Establish approved policy/caller closure and normal runtime evidence before defect classification."})

    payroll = modules_by_key["payroll.run"]
    c = add_case(payroll["id"], "R26-FLOW-027", "必需Time输入无记录/无closed fact与full_month分支", "REQUIRED_TIME_INPUT_COMPLETENESS", "P0", ["POST /v1/payroll/runs", "POST /v1/payroll/runs/{id}/lock-inputs", "GET /v1/payroll/runs/{id}/inputs", "POST /v1/payroll/runs/{id}/calculate", "POST /v1/payroll/runs/{id}/review"],
                 ["First resolve approved rule/compensation attendance-input applicability and any explicit no-Time exception from ADR39/current V2.4 design/plans; do not invent a requires_time flag", "Use an approved synthetic scheme/rule whose actual compiled contract requires attendance/closed-Time input; vary no recorded attendance/no closed version versus recorded evidence/no closed version and a valid closed-version control", "Create/lock/calculate/review through normal APIs with explicit subject and per-employee compensation; preserve snapshot/blocker/source_type evidence, never fabricate full attendance or edit financial bytes"],
                 ["A required missing Time input produces an explicit employee/run blocker, never an implicit zero/full-attendance success", "Blocked run cannot review/approve/publish/disburse; source_type/version/hash and blockers remain explainable", "Any approved nonattendance full-month control is distinguished by the actual normative contract, not inferred solely from no recorded rows", "Calculation consumes only the locked evidence; no current People/attendance fallback or V2.7 algorithm change"], expected_codes="PER_APPROVED_REQUIRED_INPUT_CONTRACT; NO_SOURCE_ONLY_OVERPAYMENT_CLAIM")
    c["static_question_status"] = "UNVERIFIED"
    c["static_question_ids"] = ["R26-DATA-Q013"]
    c["source_references"] = [source_ref("backend/app/Modules/Payroll/Services/SnapshotService.php", 373, 402, "Missing closed fact distinguishes hasRecordedAttendance and full_month branches"), source_ref("docs/adr/0039-payroll-execution-compensation-and-time-fact-versions.md", 34, 46, "Required input blockers and immutable closed Time contract")]
    questions.append({"id": "R26-DATA-Q013", "status": "UNVERIFIED", "kind": "payroll_no_time_full_month_required_input_applicability", "case_id": c["id"], "source_references": c["source_references"], "note": "A no-evidence full_month source branch exists. Attendance-required applicability/current plan precedence and normal API blocker behavior must be established; no demonstrated overpayment, scheme-independent defect or business-code fix is asserted."})

    # Lifecycle CRUD coverage is defined from actual routes, not invented DELETEs.
    for m in modules:
        m["crud_lifecycle_coverage"] = dict(collections.Counter(c["category"] for c in cases if c["module_id"] == m["id"]))
        m["lifecycle_limit"] = "No hard-delete endpoint is invented. Archive/retire/revoke/reverse/cancel/version is used where the owning service exposes it; immutable records have no update/delete lifecycle."
    for t in tables:
        if t.get("owner_registry") and t.get("owner_model_evidence") and set(t["owner_registry"]) != set(t["owner_model_evidence"]):
            questions.append({"status": "UNVERIFIED", "kind": "ownership_registry_model_mismatch", "table": t["name"], "registry_owners": t["owner_registry"], "model_owners": t["owner_model_evidence"], "source": {"path": "backend/app/Shared/Architecture/ModuleBoundaryScanner.php", "line": 47}, "model_sources": [m["path"] for m in t.get("models", [])], "required_check": "Review actual owning writer and Contracts delegation; no authorization/schema/ownership code change allowed in this audit"})
    questions += [
        {"status": "UNVERIFIED", "kind": "older_business_rules_superseded", "source": {"path": "docs/07-business-rules.md", "lines": [194, 218, 249]}, "normative_precedence": [{"path": "docs/adr/0034-single-company-remove-tenant-and-legal-entity.md", "lines": [6, 40, 48, 87, 143]}, {"path": "docs/adr/0039-payroll-execution-compensation-and-time-fact-versions.md", "lines": [3, 5, 31, 37, 39, 54, 61, 63]}, {"path": "docs/adr/0040-v25-management-actor-subject-ui-and-import.md", "lines": [3, 5, 33, 42, 52, 89, 98]}], "note": "Compare the older local linear-state/live-terms/tenant wording with the Accepted more-specific single-company, immutable execution-compensation/Time-snapshot, orthogonal-state and management actor/subject decisions. Source wording alone is not a business defect or R26 PASS; current main-doc/plan closure and live APIs remain separate prerequisites."},
        {"status": "UNVERIFIED", "kind": "mysql_checks_triggers_missing_from_parent_metadata", "note": "Parent schema includes tables/columns/indexes/FKs/migrations but not CHECK/TRIGGER or ON DELETE/UPDATE policies; static DDL is not proof the installed guard exists"},
        {"status": "UNVERIFIED", "kind": "logical_reference_not_fk", "note": "Only 14 physical FK-column rows provided; other *_id references must be proven by owning service negative cases, not by name/ORM convention"},
        {"status": "UNVERIFIED", "kind": "compiled_vs_published_page_catalog", "note": "Compiled page registry/catalog and IAM published page metadata have different surfaces; a page count does not prove reachable action or real browser behavior"},
        {"status": "UNVERIFIED", "kind": "flow_actor_personas_not_grant_test", "note": "Named recommended roles/personas in plans are not asserted executable grants. Runtime eligible role metadata is supplied; synthetic account/run membership must be checked before execution."},
    ]
    return modules, flows, cases, questions, PRIORITY_CHAINS
