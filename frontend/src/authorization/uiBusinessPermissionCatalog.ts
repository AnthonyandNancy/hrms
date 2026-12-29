export type UiBusinessPermissionKind = 'RESOURCE' | 'TAB' | 'SECTION'
export type UiBusinessOperationDefinition = { key: string; label: string }
export type UiBusinessPermissionDefinition = {
  key: string
  pageCode: string
  kind: UiBusinessPermissionKind
  label: string
  responsibility: string
  sortOrder: number
  operations: UiBusinessOperationDefinition[]
}

export const UI_BUSINESS_OPERATION_LABELS = {
  read: '查看',
  create: '新增',
  update: '编辑',
  delete: '删除',
  export: '导出',
  import: '导入',
  approve: '审批',
  publish: '发布',
  archive: '归档',
  restore: '恢复',
  assign: '分配',
  review: '复核',
  deactivate: '停用',
  activate: '启用',
  reset_password: '重置密码',
  revoke_sessions: '撤销会话',
  create_template: '新建模板',
  publish_template: '发布模板',
} as const

export type UiBusinessOperationKey = keyof typeof UI_BUSINESS_OPERATION_LABELS

export const UI_BUSINESS_PERMISSIONS: UiBusinessPermissionDefinition[] = [
  { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工档案', responsibility: '查看、新增和维护员工档案', sortOrder: 10, operations: [
    { key: 'read', label: '查看档案' }, { key: 'create', label: '新增员工' }, { key: 'update', label: '编辑员工' }, { key: 'delete', label: '归档员工' }, { key: 'restore', label: '恢复员工' }, { key: 'import', label: '导入员工' }, { key: 'export', label: '导出员工' },
  ] },
  { key: 'people.employee.detail', pageCode: 'employee-detail', kind: 'RESOURCE', label: '员工档案详情', responsibility: '维护员工教育、经历、联系人和证件信息', sortOrder: 20, operations: [
    { key: 'read', label: '查看详情' }, { key: 'create', label: '新增明细' }, { key: 'update', label: '编辑明细' }, { key: 'delete', label: '删除明细' },
  ] },
  { key: 'people.department', pageCode: 'hr-departments', kind: 'RESOURCE', label: '部门与组织', responsibility: '维护组织树和部门成员', sortOrder: 30, operations: [
    { key: 'read', label: '查看组织' }, { key: 'create', label: '新增部门' }, { key: 'update', label: '编辑部门' }, { key: 'delete', label: '移除成员' }, { key: 'export', label: '导出组织' },
  ] },
  { key: 'people.position', pageCode: 'hr-positions', kind: 'RESOURCE', label: '岗位目录', responsibility: '维护岗位、职级和任职要求', sortOrder: 40, operations: [
    { key: 'read', label: '查看岗位' }, { key: 'create', label: '新增岗位' }, { key: 'update', label: '编辑岗位' }, { key: 'export', label: '导出岗位' }, { key: 'import', label: '导入岗位' },
  ] },
  { key: 'people.movement', pageCode: 'hr-movements', kind: 'RESOURCE', label: '员工异动', responsibility: '发起、审核和跟踪员工异动', sortOrder: 50, operations: [
    { key: 'read', label: '查看异动' }, { key: 'create', label: '发起异动' }, { key: 'update', label: '编辑异动' }, { key: 'approve', label: '审批异动' },
  ] },
  { key: 'people.contract', pageCode: 'hr-contracts', kind: 'RESOURCE', label: '合同台账', responsibility: '维护合同台账和合同详情', sortOrder: 60, operations: [
    { key: 'read', label: '查看合同' }, { key: 'create', label: '新增合同' }, { key: 'update', label: '编辑合同' }, { key: 'archive', label: '归档合同' }, { key: 'create_template', label: '新建合同模板' }, { key: 'publish_template', label: '发布合同模板' },
  ] },
  { key: 'people.contract.detail', pageCode: 'hr-contracts-by-id', kind: 'RESOURCE', label: '合同详情', responsibility: '查看和续签合同', sortOrder: 70, operations: [
    { key: 'read', label: '查看合同详情' }, { key: 'update', label: '续签合同' },
  ] },
  { key: 'time.attendance', pageCode: 'attendance', kind: 'TAB', label: '考勤管理', responsibility: '维护考勤记录、班次和设备', sortOrder: 80, operations: [
    { key: 'read', label: '查看考勤' }, { key: 'create', label: '登记考勤' }, { key: 'update', label: '修正考勤' }, { key: 'delete', label: '删除记录' }, { key: 'export', label: '导出考勤' }, { key: 'import', label: '导入考勤' },
  ] },
  { key: 'time.leave', pageCode: 'leave', kind: 'TAB', label: '请假管理', responsibility: '管理请假申请和余额', sortOrder: 90, operations: [
    { key: 'read', label: '查看请假' }, { key: 'create', label: '代申请请假' }, { key: 'update', label: '调整请假' }, { key: 'delete', label: '撤回或销假' }, { key: 'approve', label: '审批请假' },
  ] },
  { key: 'time.overtime', pageCode: 'overtime', kind: 'TAB', label: '加班管理', responsibility: '管理加班审批和结算', sortOrder: 100, operations: [
    { key: 'read', label: '查看加班' }, { key: 'create', label: '登记加班' }, { key: 'update', label: '编辑加班' }, { key: 'approve', label: '审批加班' },
  ] },
  { key: 'time.travel', pageCode: 'travel', kind: 'RESOURCE', label: '出差管理', responsibility: '管理出差申请、政策和费用', sortOrder: 110, operations: [
    { key: 'read', label: '查看出差' }, { key: 'create', label: '申请出差' }, { key: 'update', label: '变更出差' }, { key: 'approve', label: '审批出差' }, { key: 'publish', label: '发布差旅政策' },
  ] },
  { key: 'talent.performance', pageCode: 'performance', kind: 'RESOURCE', label: '绩效管理', responsibility: '管理绩效周期和结果', sortOrder: 120, operations: [
    { key: 'read', label: '查看绩效' }, { key: 'create', label: '创建绩效' }, { key: 'update', label: '编辑绩效' }, { key: 'approve', label: '审核绩效' }, { key: 'publish', label: '发布绩效' },
  ] },
  { key: 'talent.recruitment', pageCode: 'recruitment-candidates', kind: 'RESOURCE', label: '招聘管理', responsibility: '管理招聘需求、候选人和录用', sortOrder: 130, operations: [
    { key: 'read', label: '查看招聘' }, { key: 'create', label: '新增候选人' }, { key: 'update', label: '推进候选人' }, { key: 'approve', label: '审批录用' },
  ] },
  { key: 'talent.training', pageCode: 'training', kind: 'RESOURCE', label: '培训管理', responsibility: '管理培训项目、课程和考试', sortOrder: 140, operations: [
    { key: 'read', label: '查看培训' }, { key: 'create', label: '创建培训' }, { key: 'update', label: '编辑培训' }, { key: 'delete', label: '取消报名' }, { key: 'publish', label: '发布考试' },
  ] },
  { key: 'payroll.run', pageCode: 'payroll', kind: 'RESOURCE', label: '薪资批次', responsibility: '管理薪资核算、发布和修正', sortOrder: 150, operations: [
    { key: 'read', label: '查看薪资' }, { key: 'create', label: '创建批次' }, { key: 'update', label: '编辑批次' }, { key: 'approve', label: '审批薪资' }, { key: 'publish', label: '发布薪资' },
  ] },
  { key: 'payroll.run.detail', pageCode: 'payroll-run-detail', kind: 'RESOURCE', label: '薪资批次详情', responsibility: '查看和修正薪资批次', sortOrder: 160, operations: [
    { key: 'read', label: '查看详情' }, { key: 'update', label: '修正批次' }, { key: 'publish', label: '发布批次' },
  ] },
  { key: 'benefits.plan', pageCode: 'benefits', kind: 'RESOURCE', label: '社保福利', responsibility: '管理福利方案和缴纳记录', sortOrder: 170, operations: [
    { key: 'read', label: '查看福利' }, { key: 'create', label: '新增方案' }, { key: 'update', label: '编辑福利' }, { key: 'delete', label: '冲销记录' },
  ] },
  { key: 'platform.notice', pageCode: 'notices', kind: 'RESOURCE', label: '公告管理', responsibility: '管理公告的发布和归档', sortOrder: 180, operations: [
    { key: 'read', label: '查看公告' }, { key: 'create', label: '新建公告' }, { key: 'update', label: '编辑公告' }, { key: 'delete', label: '移入回收站' }, { key: 'publish', label: '发布公告' }, { key: 'archive', label: '归档公告' },
  ] },
  { key: 'platform.workflow', pageCode: 'workflow', kind: 'RESOURCE', label: '审批流程', responsibility: '管理审批模板、事项和效果重试', sortOrder: 190, operations: [
    { key: 'read', label: '查看审批' }, { key: 'create', label: '创建模板' }, { key: 'update', label: '撤回事项' }, { key: 'approve', label: '处理审批' }, { key: 'review', label: '重试效果' },
  ] },
  { key: 'platform.system-pages', pageCode: 'system-pages', kind: 'TAB', label: '页面管理', responsibility: '维护页面目录和发布状态', sortOrder: 200, operations: [
    { key: 'read', label: '查看页面' }, { key: 'create', label: '新增页面' }, { key: 'update', label: '编辑页面' }, { key: 'publish', label: '发布页面' }, { key: 'deactivate', label: '停用页面' },
  ] },
  { key: 'platform.page-ui-permissions', pageCode: 'system-pages', kind: 'SECTION', label: '页面业务权限', responsibility: '维护页面注册的业务权限项和操作', sortOrder: 205, operations: [
    { key: 'read', label: '查看业务权限' }, { key: 'create', label: '新增业务权限' }, { key: 'update', label: '编辑业务权限' }, { key: 'delete', label: '删除业务权限' },
  ] },
  { key: 'platform.system-permissions', pageCode: 'system-permissions', kind: 'TAB', label: '权限管理', responsibility: '维护后端权限目录', sortOrder: 210, operations: [
    { key: 'read', label: '查看权限' }, { key: 'create', label: '新增权限' }, { key: 'update', label: '编辑权限' }, { key: 'delete', label: '删除权限草稿' }, { key: 'activate', label: '恢复权限' }, { key: 'deactivate', label: '停用权限' },
  ] },
  { key: 'platform.system-roles', pageCode: 'system-roles', kind: 'TAB', label: '角色管理', responsibility: '维护角色、成员和授权', sortOrder: 220, operations: [
    { key: 'read', label: '查看角色' }, { key: 'create', label: '新增角色' }, { key: 'update', label: '编辑角色' }, { key: 'assign', label: '分配成员' }, { key: 'delete', label: '删除角色' }, { key: 'activate', label: '启用角色' }, { key: 'deactivate', label: '停用角色' },
  ] },
  { key: 'platform.system-users', pageCode: 'system-users', kind: 'TAB', label: '用户管理', responsibility: '维护账号、账号状态和会话', sortOrder: 230, operations: [
    { key: 'read', label: '查看用户' }, { key: 'create', label: '新增用户' }, { key: 'update', label: '编辑用户' }, { key: 'assign', label: '分配角色' }, { key: 'activate', label: '启用用户' }, { key: 'deactivate', label: '停用用户' }, { key: 'reset_password', label: '重置密码' }, { key: 'revoke_sessions', label: '撤销会话' },
  ] },
  { key: 'platform.audit', pageCode: 'system-audit', kind: 'SECTION', label: '审计日志', responsibility: '查看和导出审计记录', sortOrder: 240, operations: [
    { key: 'read', label: '查看审计' }, { key: 'export', label: '导出审计' },
  ] },
  { key: 'platform.notification.delivery', pageCode: 'notifications', kind: 'SECTION', label: '通知投递', responsibility: '查看、派发和重试通知投递', sortOrder: 241, operations: [
    { key: 'read', label: '查看投递' }, { key: 'create', label: '派发通知' }, { key: 'update', label: '重试投递' },
  ] },
  { key: 'platform.notification.template', pageCode: 'notifications', kind: 'SECTION', label: '通知模板', responsibility: '查看和新建通知模板', sortOrder: 242, operations: [
    { key: 'read', label: '查看模板' }, { key: 'create', label: '新建模板' },
  ] },
  { key: 'reporting.report', pageCode: 'reports', kind: 'RESOURCE', label: '报表中心', responsibility: '运行和导出报表', sortOrder: 250, operations: [
    { key: 'read', label: '查看报表' }, { key: 'export', label: '导出报表' },
  ] },
]

export const UI_BUSINESS_CONSUMERS: Record<string, string[]> = {
  'frontend/src/modules/people/employees/pages/EmployeeListPage.vue': ['people.employee'],
  'frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue': ['people.employee.detail', 'people.employee'],
  'frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue': ['people.department'],
  'frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue': ['people.position'],
  'frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue': ['people.movement'],
  'frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue': ['people.movement'],
  'frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue': ['people.contract'],
  'frontend/src/modules/people/contracts/pages/ContractDetailPage.vue': ['people.contract.detail'],
  'frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue': ['time.attendance'],
  'frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue': ['time.leave'],
  'frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue': ['time.overtime'],
  'frontend/src/modules/time/travel/pages/TravelWorkspacePage.vue': ['time.travel'],
  'frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue': ['talent.performance'],
  'frontend/src/modules/talent/recruiting/pages/CandidateWorkspacePage.vue': ['talent.recruitment'],
  'frontend/src/modules/talent/training/pages/TrainingWorkspacePage.vue': ['talent.training'],
  'frontend/src/modules/talent/training/components/TrainingCheckinPanel.vue': ['talent.training'],
  'frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue': ['payroll.run'],
  'frontend/src/modules/payroll/components/PayrollBatchesPanel.vue': ['payroll.run'],
  'frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue': ['payroll.run'],
  'frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue': ['payroll.run.detail'],
  'frontend/src/modules/platform/pages/BenefitsPage.vue': ['benefits.plan'],
  'frontend/src/modules/platform/components/SettingsFileTab.vue': ['people.employee.detail'],
  'frontend/src/modules/reporting/pages/NoticesPage.vue': ['platform.notice'],
  'frontend/src/modules/platform/pages/WorkflowCenterPage.vue': ['platform.workflow'],
  'frontend/src/modules/platform/pages/SystemPagePermissionWorkspace.vue': ['platform.system-pages'],
  'frontend/src/modules/platform/pages/SystemPagesPage.vue': ['platform.page-ui-permissions'],
  'frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue': ['platform.page-ui-permissions'],
  'frontend/src/modules/platform/pages/SystemPermissionsPage.vue': ['platform.system-permissions'],
  'frontend/src/modules/platform/pages/SystemRolesPage.vue': ['platform.system-roles'],
  'frontend/src/modules/platform/pages/SystemUsersPage.vue': ['platform.system-users'],
  'frontend/src/modules/platform/pages/SystemAuditPage.vue': ['platform.audit'],
  'frontend/src/modules/platform/pages/NotificationsPage.vue': ['platform.notification.delivery', 'platform.notification.template'],
  'frontend/src/modules/reporting/pages/ReportsPage.vue': ['reporting.report'],
}

/**
 * Page → UI business permission mapping used by ActionGate.
 *
 * `page_actions` is derived from capabilities alone; a UI business grant is an
 * independent decision (AGENTS.md rule 20). When a page has a UI permission
 * definition, an action must satisfy both dimensions or a read-only operator
 * still sees write controls the backend will reject.
 */
export const UI_PERMISSION_KEYS_BY_PAGE: Record<string, string[]> = (() => {
  const map: Record<string, string[]> = {}
  for (const permission of UI_BUSINESS_PERMISSIONS) {
    const keys = map[permission.pageCode] ?? []
    if (!keys.includes(permission.key)) keys.push(permission.key)
    map[permission.pageCode] = keys
  }
  return map
})()
