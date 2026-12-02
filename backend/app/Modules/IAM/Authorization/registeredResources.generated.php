<?php

declare(strict_types=1);

// @generated. Do not edit by hand.

return [
    'registry_digest' => 'e17a88bead30024dd43589ab5c173bdc887c6512ff8aa21e194fd96b638ba133',
    'pages' => [
        'account' => [
            'page_code' => 'account',
            'path' => '/account',
            'route_key' => 'account',
            'component_key' => 'account',
            'kind' => 'governance',
            'required_read_code' => 'iam.session.manage',
            'menu_key' => 'menu-group-848b1b96e1e8429b',
            'menu' => [
                'key' => 'menu-group-848b1b96e1e8429b',
                'group' => '系统管理',
                'label' => '登录与账号安全',
                'order' => 101,
                'icon' => 'Lock',
            ],
            'required_apis' => [
                'GET /v1/me',
                'GET /v1/auth/mfa/status',
                'GET /v1/auth/sessions',
                'POST /v1/auth/password',
                'POST /v1/auth/logout-all',
                'DELETE /v1/auth/sessions/{id}',
                'POST /v1/auth/mfa/totp/enroll',
                'POST /v1/auth/mfa/totp/confirm',
                'POST /v1/auth/mfa/totp/disable',
            ],
            'actions' => [
                [
                    'action_key' => 'account.mfa.confirm',
                    'capability_code' => 'iam.session.manage',
                    'api' => 'POST /v1/auth/mfa/totp/confirm',
                    'label' => '确认动态口令',
                ],
                [
                    'action_key' => 'account.mfa.disable',
                    'capability_code' => 'iam.session.manage',
                    'api' => 'POST /v1/auth/mfa/totp/disable',
                    'label' => '停用双因素认证',
                ],
                [
                    'action_key' => 'account.mfa.enroll',
                    'capability_code' => 'iam.session.manage',
                    'api' => 'POST /v1/auth/mfa/totp/enroll',
                    'label' => '绑定动态口令',
                ],
                [
                    'action_key' => 'account.password.change',
                    'capability_code' => 'iam.session.manage',
                    'api' => 'POST /v1/auth/password',
                    'label' => '修改登录密码',
                ],
                [
                    'action_key' => 'account.sessions.revoke',
                    'capability_code' => 'iam.session.manage',
                    'api' => 'DELETE /v1/auth/sessions/{id}',
                    'label' => '撤销会话',
                ],
                [
                    'action_key' => 'account.sessions.revoke.all',
                    'capability_code' => 'iam.session.manage',
                    'api' => 'POST /v1/auth/logout-all',
                    'label' => '退出全部会话',
                ],
            ],
        ],
        'attendance' => [
            'page_code' => 'attendance',
            'path' => '/attendance',
            'route_key' => 'attendance',
            'component_key' => 'attendance/index',
            'kind' => 'workspace',
            'required_read_code' => 'time.attendance.read',
            'menu_key' => 'menu-group-f4ba5f5964570996',
            'menu' => [
                'key' => 'menu-group-f4ba5f5964570996',
                'group' => '考勤打卡',
                'label' => '员工考勤',
                'order' => 55,
                'icon' => 'Clock',
            ],
            'required_apis' => [
                'GET /v1/time/attendance',
                'GET /v1/time/attendance/records',
                'GET /v1/time/punches',
                'GET /v1/time/attendance/records/export',
                'POST /v1/time/shifts',
                'PATCH /v1/time/shifts/{id}',
                'POST /v1/time/shifts/{id}/disable',
                'POST /v1/time/attendance/rules',
                'POST /v1/time/shift-schedules',
                'POST /v1/time/attendance/closings',
                'POST /v1/time/attendance/closings/{id}/reopen',
                'POST /v1/time/attendance/recalculate',
                'POST /v1/time/attendance/corrections',
            ],
            'actions' => [
                [
                    'action_key' => 'attendance.close',
                    'capability_code' => 'time.attendance.manage',
                    'api' => 'POST /v1/time/attendance/closings',
                    'label' => '考勤关账',
                ],
                [
                    'action_key' => 'attendance.correction.request',
                    'capability_code' => 'time.attendance.correct.request',
                    'api' => 'POST /v1/time/attendance/corrections',
                    'label' => '发起补卡',
                ],
                [
                    'action_key' => 'attendance.recalculate',
                    'capability_code' => 'time.attendance.manage',
                    'api' => 'POST /v1/time/attendance/recalculate',
                    'label' => '重算考勤月',
                ],
                [
                    'action_key' => 'attendance.reopen',
                    'capability_code' => 'time.attendance.reopen',
                    'api' => 'POST /v1/time/attendance/closings/{id}/reopen',
                    'label' => '重开考勤月结',
                ],
                [
                    'action_key' => 'attendance.rule.publish',
                    'capability_code' => 'time.attendance.rule.manage',
                    'api' => 'POST /v1/time/attendance/rules',
                    'label' => '发布考勤规则版本',
                ],
                [
                    'action_key' => 'attendance.schedule.create',
                    'capability_code' => 'time.shift.schedule.manage',
                    'api' => 'POST /v1/time/shift-schedules',
                    'label' => '保存排班',
                ],
                [
                    'action_key' => 'attendance.shift.create',
                    'capability_code' => 'time.shift.manage',
                    'api' => 'POST /v1/time/shifts',
                    'label' => '创建班次',
                ],
                [
                    'action_key' => 'attendance.shift.disable',
                    'capability_code' => 'time.shift.manage',
                    'api' => 'POST /v1/time/shifts/{id}/disable',
                    'label' => '停用班次',
                ],
                [
                    'action_key' => 'attendance.shift.version',
                    'capability_code' => 'time.shift.manage',
                    'api' => 'PATCH /v1/time/shifts/{id}',
                    'label' => '发布班次新版本',
                ],
            ],
        ],
        'benefits' => [
            'page_code' => 'benefits',
            'path' => '/benefits',
            'route_key' => 'benefits',
            'component_key' => 'benefits',
            'kind' => 'governance',
            'required_read_code' => 'benefit.read',
            'menu_key' => 'menu-group-848b1b96e1e8429b',
            'menu' => [
                'key' => 'menu-group-848b1b96e1e8429b',
                'group' => '系统管理',
                'label' => '社保公积金与福利',
                'order' => 110,
                'icon' => 'Lock',
            ],
            'required_apis' => [
                'GET /v1/benefits/plans',
                'GET /v1/benefits/enrollments',
                'GET /v1/benefits/transactions',
                'POST /v1/benefits/plans',
                'POST /v1/benefits/enrollments',
                'POST /v1/benefits/transactions',
                'POST /v1/benefits/transactions/{id}/reverse',
                'GET /v1/benefits/references/plans',
                'GET /v1/benefits/references/enrollments/{id}',
            ],
            'actions' => [
                [
                    'action_key' => 'benefit.enrollment.create',
                    'capability_code' => 'benefit.manage',
                    'api' => 'POST /v1/benefits/enrollments',
                    'label' => '新增参保登记',
                ],
                [
                    'action_key' => 'benefit.plan.create',
                    'capability_code' => 'benefit.manage',
                    'api' => 'POST /v1/benefits/plans',
                    'label' => '创建福利方案版本',
                ],
                [
                    'action_key' => 'benefit.transaction.record',
                    'capability_code' => 'benefit.manage',
                    'api' => 'POST /v1/benefits/transactions',
                    'label' => '登记福利发放',
                ],
                [
                    'action_key' => 'benefit.transaction.reverse',
                    'capability_code' => 'benefit.manage',
                    'api' => 'POST /v1/benefits/transactions/{id}/reverse',
                    'label' => '冲销福利缴款',
                ],
            ],
        ],
        'dashboard' => [
            'page_code' => 'dashboard',
            'path' => '/dashboard',
            'route_key' => 'dashboard',
            'component_key' => 'dashboard/index',
            'kind' => 'workspace',
            'required_read_code' => 'reporting.dashboard.read',
            'menu_key' => 'menu-group-0853bf3c01440ea8',
            'menu' => [
                'key' => 'menu-group-0853bf3c01440ea8',
                'group' => '仪表盘',
                'label' => '首页看板',
                'order' => 1,
                'icon' => 'DataAnalysis',
            ],
            'required_apis' => [
                'GET /v1/reporting/dashboard',
            ],
            'actions' => [],
        ],
        'employee-detail' => [
            'page_code' => 'employee-detail',
            'path' => '/hr/employees/:id',
            'route_key' => 'employee-detail',
            'component_key' => 'hr/employees/by-id',
            'kind' => 'detail',
            'required_read_code' => 'people.employee.read',
            'menu_key' => null,
            'menu' => null,
            'required_apis' => [
                'GET /v1/employees',
                'POST /v1/employments/{employment_id}/assignments',
                'DELETE /v1/employees/{employment_id}',
                'POST /v1/employees/{employment_id}/restore',
                'GET /v1/employees/{employment_id}',
                'POST /v1/employees/{employmentId}/change_requests/{id}/submit',
                'DELETE /v1/employees/{employmentId}/education/{id}',
                'DELETE /v1/employees/{employmentId}/experiences/{id}',
                'DELETE /v1/employees/{employmentId}/contacts/{id}',
                'DELETE /v1/employees/{employmentId}/certificates/{id}',
            ],
            'actions' => [
                [
                    'action_key' => 'employee.change.submit',
                    'capability_code' => 'people.employee.manage',
                    'api' => 'POST /v1/employees/{employmentId}/change_requests/{id}/submit',
                    'label' => '提交资料变更审批',
                ],
                [
                    'action_key' => 'employee.detail.archive',
                    'capability_code' => 'people.employee.archive',
                    'api' => 'DELETE /v1/employees/{employment_id}',
                    'label' => '归档员工',
                ],
                [
                    'action_key' => 'employee.detail.assign',
                    'capability_code' => 'people.assignment.manage',
                    'api' => 'POST /v1/employments/{employment_id}/assignments',
                    'label' => '调整任职',
                ],
                [
                    'action_key' => 'employee.detail.restore',
                    'capability_code' => 'people.employee.restore',
                    'api' => 'POST /v1/employees/{employment_id}/restore',
                    'label' => '恢复员工',
                ],
                [
                    'action_key' => 'employee.profile.certificates.retire',
                    'capability_code' => 'people.employee.manage',
                    'api' => 'DELETE /v1/employees/{employmentId}/certificates/{id}',
                    'label' => '退役子档案记录',
                ],
                [
                    'action_key' => 'employee.profile.contacts.retire',
                    'capability_code' => 'people.employee.manage',
                    'api' => 'DELETE /v1/employees/{employmentId}/contacts/{id}',
                    'label' => '退役子档案记录',
                ],
                [
                    'action_key' => 'employee.profile.education.retire',
                    'capability_code' => 'people.employee.manage',
                    'api' => 'DELETE /v1/employees/{employmentId}/education/{id}',
                    'label' => '退役子档案记录',
                ],
                [
                    'action_key' => 'employee.profile.experiences.retire',
                    'capability_code' => 'people.employee.manage',
                    'api' => 'DELETE /v1/employees/{employmentId}/experiences/{id}',
                    'label' => '退役子档案记录',
                ],
            ],
        ],
        'forbidden' => [
            'page_code' => 'forbidden',
            'path' => '/forbidden',
            'route_key' => 'forbidden',
            'component_key' => 'base/ForbiddenView',
            'kind' => 'base',
            'required_read_code' => 'public',
            'menu_key' => null,
            'menu' => null,
            'required_apis' => [
                'GET /v1/me/permissions',
            ],
            'actions' => [],
        ],
        'hr-contracts' => [
            'page_code' => 'hr-contracts',
            'path' => '/hr/contracts',
            'route_key' => 'hr-contracts',
            'component_key' => 'hr/contracts/index',
            'kind' => 'workspace',
            'required_read_code' => 'people.contract.read',
            'menu_key' => 'menu-group-a88316fab089cc26',
            'menu' => [
                'key' => 'menu-group-a88316fab089cc26',
                'group' => '劳动合同',
                'label' => '合同台账',
                'order' => 48,
                'icon' => 'Files',
            ],
            'required_apis' => [
                'GET /v1/employments/contracts/expiring',
                'POST /v1/employments/{employmentId}/contracts',
                'GET /v1/employments/{employmentId}/contracts',
            ],
            'actions' => [
                [
                    'action_key' => 'people.contracts.create',
                    'capability_code' => 'people.contract.manage',
                    'api' => 'POST /v1/employments/{employmentId}/contracts',
                    'label' => '签订劳动合同',
                ],
            ],
        ],
        'hr-contracts-by-id' => [
            'page_code' => 'hr-contracts-by-id',
            'path' => '/hr/contracts/:id',
            'route_key' => 'hr-contracts-by-id',
            'component_key' => 'hr/contracts/by-id',
            'kind' => 'detail',
            'required_read_code' => 'people.contract.read',
            'menu_key' => null,
            'menu' => null,
            'required_apis' => [
                'GET /v1/employments/contracts/expiring',
                'GET /v1/employments/{employmentId}/contracts/{id}',
                'POST /v1/employment-contracts/{id}/amendments',
                'POST /v1/employment-contracts/{id}/terminate',
                'POST /v1/employment-contracts/{id}/activate',
            ],
            'actions' => [
                [
                    'action_key' => 'people.contract.detail.activate',
                    'capability_code' => 'people.contract.manage',
                    'api' => 'POST /v1/employment-contracts/{id}/activate',
                    'label' => '激活劳动合同',
                ],
                [
                    'action_key' => 'people.contract.detail.amend',
                    'capability_code' => 'people.contract.amend',
                    'api' => 'POST /v1/employment-contracts/{id}/amendments',
                    'label' => '新增合同变更',
                ],
                [
                    'action_key' => 'people.contract.detail.terminate',
                    'capability_code' => 'people.contract.terminate',
                    'api' => 'POST /v1/employment-contracts/{id}/terminate',
                    'label' => '终止劳动合同',
                ],
            ],
        ],
        'hr-departments' => [
            'page_code' => 'hr-departments',
            'path' => '/hr/departments',
            'route_key' => 'hr-departments',
            'component_key' => 'hr/departments/index',
            'kind' => 'workspace',
            'required_read_code' => 'org.unit.read',
            'menu_key' => 'menu-group-5635374f91ba9726',
            'menu' => [
                'key' => 'menu-group-5635374f91ba9726',
                'group' => '部门管理',
                'label' => '组织架构树',
                'order' => 27,
                'icon' => 'Share',
            ],
            'required_apis' => [
                'GET /v1/org-units/tree',
                'POST /v1/departments',
                'PATCH /v1/departments/{id}',
                'DELETE /v1/departments/{id}/members/{employmentId}',
            ],
            'actions' => [
                [
                    'action_key' => 'org.departments.create',
                    'capability_code' => 'org.unit.manage',
                    'api' => 'POST /v1/departments',
                    'label' => '新建部门',
                ],
                [
                    'action_key' => 'org.departments.move',
                    'capability_code' => 'org.unit.manage',
                    'api' => 'PATCH /v1/departments/{id}',
                    'label' => '调整部门层级',
                ],
                [
                    'action_key' => 'org.departments.remove.member',
                    'capability_code' => 'org.unit.manage',
                    'api' => 'DELETE /v1/departments/{id}/members/{employmentId}',
                    'label' => '移除部门成员',
                ],
            ],
        ],
        'hr-employees' => [
            'page_code' => 'hr-employees',
            'path' => '/hr/employees',
            'route_key' => 'hr-employees',
            'component_key' => 'hr/employees/index',
            'kind' => 'workspace',
            'required_read_code' => 'people.employee.read',
            'menu_key' => 'menu-group-f60282c6d68918d5',
            'menu' => [
                'key' => 'menu-group-f60282c6d68918d5',
                'group' => '员工档案',
                'label' => '员工列表',
                'order' => 16,
                'icon' => 'User',
            ],
            'required_apis' => [
                'GET /v1/employees',
                'POST /v1/employments',
                'POST /v1/employments/{employmentId}/contracts',
                'GET /v1/imports/jobs',
                'POST /v1/imports/jobs',
            ],
            'actions' => [
                [
                    'action_key' => 'hr.employees.contract.create',
                    'capability_code' => 'people.contract.manage',
                    'api' => 'POST /v1/employments/{employmentId}/contracts',
                    'label' => '签订劳动合同',
                ],
                [
                    'action_key' => 'hr.employees.create.employment',
                    'capability_code' => 'people.employee.manage',
                    'api' => 'POST /v1/employments',
                    'label' => '新建任职',
                ],
                [
                    'action_key' => 'people.employee.import.upload',
                    'capability_code' => 'platform.import.job.manage',
                    'api' => 'POST /v1/imports/jobs',
                    'label' => '导入员工主数据',
                ],
            ],
        ],
        'hr-movements' => [
            'page_code' => 'hr-movements',
            'path' => '/hr/movements',
            'route_key' => 'hr-movements',
            'component_key' => 'hr/movements/index',
            'kind' => 'workspace',
            'required_read_code' => 'lifecycle.case.read',
            'menu_key' => 'menu-group-f60282c6d68918d5',
            'menu' => [
                'key' => 'menu-group-f60282c6d68918d5',
                'group' => '员工档案',
                'label' => '异动列表',
                'order' => 39,
                'icon' => 'User',
            ],
            'required_apis' => [
                'GET /v1/cases',
                'PATCH /v1/onboarding-tasks/{id}',
                'POST /v1/lifecycle/onboarding',
                'POST /v1/lifecycle/probation-confirmations',
                'POST /v1/lifecycle/transfers',
                'POST /v1/lifecycle/salary-changes',
                'POST /v1/lifecycle/offboardings',
                'POST /v1/lifecycle/secondments',
            ],
            'actions' => [
                [
                    'action_key' => 'lifecycle.checklist.update',
                    'capability_code' => 'lifecycle.checklist.manage',
                    'api' => 'PATCH /v1/onboarding-tasks/{id}',
                    'label' => '更新入职任务',
                ],
                [
                    'action_key' => 'lifecycle.offboarding.create',
                    'capability_code' => 'lifecycle.offboard.manage',
                    'api' => 'POST /v1/lifecycle/offboardings',
                    'label' => '发起离职',
                ],
                [
                    'action_key' => 'lifecycle.onboarding.create',
                    'capability_code' => 'lifecycle.onboarding.manage',
                    'api' => 'POST /v1/lifecycle/onboarding',
                    'label' => '发起入职',
                ],
                [
                    'action_key' => 'lifecycle.probation.create',
                    'capability_code' => 'lifecycle.probation.manage',
                    'api' => 'POST /v1/lifecycle/probation-confirmations',
                    'label' => '发起转正',
                ],
                [
                    'action_key' => 'lifecycle.salary-change.create',
                    'capability_code' => 'lifecycle.terms.manage',
                    'api' => 'POST /v1/lifecycle/salary-changes',
                    'label' => '发起调薪',
                ],
                [
                    'action_key' => 'lifecycle.secondment.create',
                    'capability_code' => 'lifecycle.secondment.manage',
                    'api' => 'POST /v1/lifecycle/secondments',
                    'label' => '发起借调',
                ],
                [
                    'action_key' => 'lifecycle.transfer.create',
                    'capability_code' => 'lifecycle.transfer.manage',
                    'api' => 'POST /v1/lifecycle/transfers',
                    'label' => '发起调岗',
                ],
            ],
        ],
        'hr-movements-by-id' => [
            'page_code' => 'hr-movements-by-id',
            'path' => '/hr/movements/:id',
            'route_key' => 'hr-movements-by-id',
            'component_key' => 'hr/movements/by-id',
            'kind' => 'detail',
            'required_read_code' => 'lifecycle.case.read',
            'menu_key' => null,
            'menu' => null,
            'required_apis' => [
                'GET /v1/cases',
                'GET /v1/lifecycle/cases/{caseId}',
            ],
            'actions' => [],
        ],
        'hr-positions' => [
            'page_code' => 'hr-positions',
            'path' => '/hr/positions',
            'route_key' => 'hr-positions',
            'component_key' => 'hr/positions/index',
            'kind' => 'workspace',
            'required_read_code' => 'org.position.read',
            'menu_key' => 'menu-group-71fbda0312128420',
            'menu' => [
                'key' => 'menu-group-71fbda0312128420',
                'group' => '岗位管理',
                'label' => '岗位目录',
                'order' => 33,
                'icon' => 'Briefcase',
            ],
            'required_apis' => [
                'GET /v1/positions',
                'POST /v1/positions',
                'PATCH /v1/positions/{id}',
                'POST /v1/positions/grades',
                'POST /v1/positions/{id}/requirements',
            ],
            'actions' => [
                [
                    'action_key' => 'org.positions.create',
                    'capability_code' => 'org.position.manage',
                    'api' => 'POST /v1/positions',
                    'label' => '新增岗位',
                ],
                [
                    'action_key' => 'org.positions.edit',
                    'capability_code' => 'org.position.manage',
                    'api' => 'PATCH /v1/positions/{id}',
                    'label' => '编辑岗位',
                ],
                [
                    'action_key' => 'org.positions.grade.upsert',
                    'capability_code' => 'org.position.grade.manage',
                    'api' => 'POST /v1/positions/grades',
                    'label' => '维护岗位职级',
                ],
                [
                    'action_key' => 'org.positions.requirements.version',
                    'capability_code' => 'org.position.qualification.manage',
                    'api' => 'POST /v1/positions/{id}/requirements',
                    'label' => '追加任职资格版本',
                ],
            ],
        ],
        'leave' => [
            'page_code' => 'leave',
            'path' => '/leave',
            'route_key' => 'leave',
            'component_key' => 'leave/index',
            'kind' => 'workspace',
            'required_read_code' => 'time.leave.read',
            'menu_key' => 'menu-group-0fd48c54661913df',
            'menu' => [
                'key' => 'menu-group-0fd48c54661913df',
                'group' => '请假管理',
                'label' => '请假管理',
                'order' => 65,
                'icon' => 'Calendar',
            ],
            'required_apis' => [
                'GET /v1/time/leave/requests',
                'GET /v1/time/leave/balances',
                'GET /v1/time/leave/types',
                'POST /v1/time/leave/types',
                'PATCH /v1/time/leave/types/{id}',
                'GET /v1/time/leave/policies',
                'POST /v1/time/leave/policies',
                'POST /v1/time/leave/policies/{id}/retire',
                'POST /v1/time/leave/requests',
                'POST /v1/time/leave/requests/on-behalf',
                'POST /v1/time/leave/requests/{caseId}/cancel',
                'POST /v1/time/leave/requests/{caseId}/revoke',
                'GET /v1/time/leave/reports/summary',
            ],
            'actions' => [
                [
                    'action_key' => 'leave.policy.create',
                    'capability_code' => 'time.leave.policy.manage',
                    'api' => 'POST /v1/time/leave/policies',
                    'label' => '发布假期规则版本',
                ],
                [
                    'action_key' => 'leave.policy.retire',
                    'capability_code' => 'time.leave.policy.manage',
                    'api' => 'POST /v1/time/leave/policies/{id}/retire',
                    'label' => '停用假期规则版本',
                ],
                [
                    'action_key' => 'leave.request.cancel',
                    'capability_code' => 'time.leave.request.cancel',
                    'api' => 'POST /v1/time/leave/requests/{caseId}/cancel',
                    'label' => '撤回请假申请',
                ],
                [
                    'action_key' => 'leave.request.on-behalf',
                    'capability_code' => 'time.leave.request.on-behalf',
                    'api' => 'POST /v1/time/leave/requests/on-behalf',
                    'label' => '代员工申请请假',
                ],
                [
                    'action_key' => 'leave.request.revoke',
                    'capability_code' => 'time.leave.admin',
                    'api' => 'POST /v1/time/leave/requests/{caseId}/revoke',
                    'label' => '销假冲正',
                ],
                [
                    'action_key' => 'leave.request.self',
                    'capability_code' => 'time.leave.request',
                    'api' => 'POST /v1/time/leave/requests',
                    'label' => '提交本人请假',
                ],
                [
                    'action_key' => 'leave.type.create',
                    'capability_code' => 'time.leave.type.manage',
                    'api' => 'POST /v1/time/leave/types',
                    'label' => '新增假期类型',
                ],
                [
                    'action_key' => 'leave.type.update',
                    'capability_code' => 'time.leave.type.manage',
                    'api' => 'PATCH /v1/time/leave/types/{id}',
                    'label' => '编辑假期类型',
                ],
            ],
        ],
        'login' => [
            'page_code' => 'login',
            'path' => '/login',
            'route_key' => 'login',
            'component_key' => 'base/LoginView',
            'kind' => 'base',
            'required_read_code' => 'public',
            'menu_key' => null,
            'menu' => null,
            'required_apis' => [
                'POST /v1/auth/login',
            ],
            'actions' => [],
        ],
        'not-found' => [
            'page_code' => 'not-found',
            'path' => '/not-found',
            'route_key' => 'not-found',
            'component_key' => 'base/NotFoundView',
            'kind' => 'base',
            'required_read_code' => 'public',
            'menu_key' => null,
            'menu' => null,
            'required_apis' => [
                'GET /v1/me/permissions',
            ],
            'actions' => [],
        ],
        'notices' => [
            'page_code' => 'notices',
            'path' => '/notices',
            'route_key' => 'notices',
            'component_key' => 'notices/index',
            'kind' => 'workspace',
            'required_read_code' => 'engagement.notice.read',
            'menu_key' => 'menu-group-f6c1ea9591de8b37',
            'menu' => [
                'key' => 'menu-group-f6c1ea9591de8b37',
                'group' => '公告通知',
                'label' => '公告列表',
                'order' => 134,
                'icon' => 'Bell',
            ],
            'required_apis' => [
                'GET /v1/engagement/notices',
                'POST /v1/engagement/notices',
                'POST /v1/engagement/notices/{notice}/archive',
                'POST /v1/engagement/notices/{notice}/restore',
                'POST /v1/engagement/notices/audience-preview',
                'POST /v1/engagement/notices/{notice}/submit',
                'POST /v1/engagement/notices/{notice}/decision',
                'POST /v1/engagement/notices/{notice}/publish',
                'GET /v1/engagement/notices/{notice}/reads',
                'POST /v1/engagement/notice-templates',
                'POST /v1/engagement/notices/{notice}/remind',
            ],
            'actions' => [
                [
                    'action_key' => 'engagement.notice-templates.create',
                    'capability_code' => 'engagement.notice.manage',
                    'api' => 'POST /v1/engagement/notice-templates',
                    'label' => '发布公告模板版本',
                ],
                [
                    'action_key' => 'engagement.notices.archive',
                    'capability_code' => 'engagement.notice.manage',
                    'api' => 'POST /v1/engagement/notices/{notice}/archive',
                    'label' => '归档公告',
                ],
                [
                    'action_key' => 'engagement.notices.audience-preview',
                    'capability_code' => 'engagement.notice.manage',
                    'api' => 'POST /v1/engagement/notices/audience-preview',
                    'label' => '预览公告受众',
                ],
                [
                    'action_key' => 'engagement.notices.create',
                    'capability_code' => 'engagement.notice.manage',
                    'api' => 'POST /v1/engagement/notices',
                    'label' => '发布公告',
                ],
                [
                    'action_key' => 'engagement.notices.decide',
                    'capability_code' => 'engagement.notice.publish',
                    'api' => 'POST /v1/engagement/notices/{notice}/decision',
                    'label' => '公告审批决定',
                ],
                [
                    'action_key' => 'engagement.notices.publish-approved',
                    'capability_code' => 'engagement.notice.publish',
                    'api' => 'POST /v1/engagement/notices/{notice}/publish',
                    'label' => '发布已批准公告',
                ],
                [
                    'action_key' => 'engagement.notices.remind',
                    'capability_code' => 'engagement.notice.manage',
                    'api' => 'POST /v1/engagement/notices/{notice}/remind',
                    'label' => '催阅未读受众',
                ],
                [
                    'action_key' => 'engagement.notices.restore',
                    'capability_code' => 'engagement.notice.manage',
                    'api' => 'POST /v1/engagement/notices/{notice}/restore',
                    'label' => '恢复公告',
                ],
                [
                    'action_key' => 'engagement.notices.submit',
                    'capability_code' => 'engagement.notice.manage',
                    'api' => 'POST /v1/engagement/notices/{notice}/submit',
                    'label' => '提交公告审批',
                ],
            ],
        ],
        'notifications' => [
            'page_code' => 'notifications',
            'path' => '/notifications',
            'route_key' => 'notifications',
            'component_key' => 'notifications',
            'kind' => 'governance',
            'required_read_code' => 'notification.read',
            'menu_key' => 'menu-group-848b1b96e1e8429b',
            'menu' => [
                'key' => 'menu-group-848b1b96e1e8429b',
                'group' => '系统管理',
                'label' => '消息与通知中心',
                'order' => 113,
                'icon' => 'Lock',
            ],
            'required_apis' => [
                'GET /v1/me/permissions',
                'GET /v1/engagement/notifications',
                'POST /v1/notifications/deliveries/{id}/retry',
            ],
            'actions' => [
                [
                    'action_key' => 'notifications.delivery.retry',
                    'capability_code' => 'notification.delivery.manage',
                    'api' => 'POST /v1/notifications/deliveries/{id}/retry',
                    'label' => '重试消息投递',
                ],
            ],
        ],
        'overtime' => [
            'page_code' => 'overtime',
            'path' => '/overtime',
            'route_key' => 'overtime',
            'component_key' => 'overtime/index',
            'kind' => 'workspace',
            'required_read_code' => 'time.overtime.read',
            'menu_key' => 'menu-group-cf89a18a21ce0b27',
            'menu' => [
                'key' => 'menu-group-cf89a18a21ce0b27',
                'group' => '加班管理',
                'label' => '加班管理',
                'order' => 73,
                'icon' => 'Timer',
            ],
            'required_apis' => [
                'GET /v1/time/overtime/records',
                'GET /v1/time/overtime/policies',
                'POST /v1/time/overtime/policies',
                'POST /v1/time/overtime/policies/{id}/retire',
                'GET /v1/time/overtime/requests',
                'POST /v1/time/overtime/requests',
                'POST /v1/time/overtime/requests/{id}/confirm',
                'POST /v1/time/overtime/requests/{id}/approve',
                'GET /v1/time/overtime/timeoff-balances',
                'GET /v1/time/overtime/settlements',
                'POST /v1/overtime/records/{recordId}/settlements',
            ],
            'actions' => [
                [
                    'action_key' => 'overtime.policy.create',
                    'capability_code' => 'time.overtime.manage',
                    'api' => 'POST /v1/time/overtime/policies',
                    'label' => '新建加班规则版本',
                ],
                [
                    'action_key' => 'overtime.policy.retire',
                    'capability_code' => 'time.overtime.manage',
                    'api' => 'POST /v1/time/overtime/policies/{id}/retire',
                    'label' => '停用加班规则版本',
                ],
                [
                    'action_key' => 'overtime.request.approve',
                    'capability_code' => 'time.overtime.manage',
                    'api' => 'POST /v1/time/overtime/requests/{id}/approve',
                    'label' => '审批加班申请',
                ],
                [
                    'action_key' => 'overtime.request.confirm',
                    'capability_code' => 'time.overtime.confirm',
                    'api' => 'POST /v1/time/overtime/requests/{id}/confirm',
                    'label' => '确认加班时长',
                ],
                [
                    'action_key' => 'overtime.request.self',
                    'capability_code' => 'time.overtime.request',
                    'api' => 'POST /v1/time/overtime/requests',
                    'label' => '提交本人加班',
                ],
                [
                    'action_key' => 'overtime.settlement.create',
                    'capability_code' => 'time.overtime.settle',
                    'api' => 'POST /v1/overtime/records/{recordId}/settlements',
                    'label' => '结算加班',
                ],
            ],
        ],
        'payroll' => [
            'page_code' => 'payroll',
            'path' => '/payroll',
            'route_key' => 'payroll',
            'component_key' => 'payroll/workspace',
            'kind' => 'workspace',
            'required_read_code' => 'payroll.run.read',
            'menu_key' => 'menu-group-81a6855ccf0025ef',
            'menu' => [
                'key' => 'menu-group-81a6855ccf0025ef',
                'group' => '薪资管理',
                'label' => '薪资概览',
                'order' => 86,
                'icon' => 'Money',
            ],
            'required_apis' => [
                'GET /v1/payroll/runs',
                'GET /v1/payroll/runs/{id}',
                'GET /v1/payroll/runs/{id}/employees',
                'POST /v1/payroll/runs',
                'POST /v1/payroll/runs/{id}/review',
                'POST /v1/payroll/runs/{id}/publish',
                'GET /v1/payroll/runs/{id}/exports/bank',
                'POST /v1/payroll/items/{id}/versions',
                'POST /v1/payroll/items/{id}/retire',
                'GET /v1/payroll/reports/summary',
                'GET /v1/payroll/payslips',
                'GET /v1/payroll/management/payslips',
                'GET /v1/payroll/management/payslips/{id}',
                'GET /v1/payroll/management/payslips/export',
                'POST /v1/payroll/employee-plans',
                'POST /v1/payroll/items',
                'POST /v1/payroll/schemes',
                'GET /v1/payroll/rules',
                'POST /v1/payroll/scheme-items/{id}/rules',
                'POST /v1/payroll/rules/{id}/publish',
                'POST /v1/payroll/rules/{id}/retire',
            ],
            'actions' => [
                [
                    'action_key' => 'payroll.compensation.create',
                    'capability_code' => 'payroll.compensation.manage',
                    'api' => 'POST /v1/payroll/employee-plans',
                    'label' => '新增薪资档案版本',
                ],
                [
                    'action_key' => 'payroll.item.create',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/items',
                    'label' => '新增薪资项目',
                ],
                [
                    'action_key' => 'payroll.item.retire',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/items/{id}/retire',
                    'label' => '停用薪资项目',
                ],
                [
                    'action_key' => 'payroll.item.version',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/items/{id}/versions',
                    'label' => '复制薪资项目为新版本',
                ],
                [
                    'action_key' => 'payroll.rule-version.create',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/scheme-items/{id}/rules',
                    'label' => '创建薪酬规则版本',
                ],
                [
                    'action_key' => 'payroll.rule-version.publish',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/rules/{id}/publish',
                    'label' => '发布薪酬规则版本',
                ],
                [
                    'action_key' => 'payroll.rule-version.retire',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/rules/{id}/retire',
                    'label' => '退役薪酬规则版本',
                ],
                [
                    'action_key' => 'payroll.run.create',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/runs',
                    'label' => '创建工资批次',
                ],
                [
                    'action_key' => 'payroll.run.publish',
                    'capability_code' => 'payroll.run.publish',
                    'api' => 'POST /v1/payroll/runs/{id}/publish',
                    'label' => '发布工资批次',
                ],
                [
                    'action_key' => 'payroll.run.review',
                    'capability_code' => 'payroll.run.review',
                    'api' => 'POST /v1/payroll/runs/{id}/review',
                    'label' => '复核工资批次',
                ],
                [
                    'action_key' => 'payroll.scheme.create',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/schemes',
                    'label' => '新建薪酬方案',
                ],
            ],
        ],
        'payroll-run-detail' => [
            'page_code' => 'payroll-run-detail',
            'path' => '/payroll/runs/:id',
            'route_key' => 'payroll-run-detail',
            'component_key' => 'payroll/runs/by-id',
            'kind' => 'detail',
            'required_read_code' => 'payroll.run.read',
            'menu_key' => null,
            'menu' => null,
            'required_apis' => [
                'GET /v1/payroll/runs/{id}',
                'GET /v1/payroll/runs/{id}/employees',
                'GET /v1/payroll/runs/{id}/exports/bank',
                'GET /v1/payroll/runs/{id}/exports/tax',
                'POST /v1/payroll/runs/{id}/lock-inputs',
                'POST /v1/payroll/runs/{id}/calculate',
                'POST /v1/payroll/runs/{id}/review',
                'POST /v1/payroll/runs/{id}/approve',
                'POST /v1/payroll/runs/{id}/publish',
                'POST /v1/payroll/runs/{id}/cancel',
                'POST /v1/payroll/runs/{id}/reopen',
                'POST /v1/payroll/runs/{id}/corrections',
                'POST /v1/payroll/runs/{id}/corrections/void',
                'POST /v1/payroll/runs/{id}/mark-paid',
                'POST /v1/payroll/runs/{id}/close',
                'POST /v1/payroll/runs/{id}/members',
            ],
            'actions' => [
                [
                    'action_key' => 'payroll.run.detail.approve',
                    'capability_code' => 'payroll.run.approve',
                    'api' => 'POST /v1/payroll/runs/{id}/approve',
                    'label' => '审批工资批次',
                ],
                [
                    'action_key' => 'payroll.run.detail.assign-member',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/runs/{id}/members',
                    'label' => '预分配工资批次成员',
                ],
                [
                    'action_key' => 'payroll.run.detail.calculate',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/runs/{id}/calculate',
                    'label' => '试算工资批次',
                ],
                [
                    'action_key' => 'payroll.run.detail.cancel',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/runs/{id}/cancel',
                    'label' => '取消工资批次',
                ],
                [
                    'action_key' => 'payroll.run.detail.close',
                    'capability_code' => 'payroll.run.close',
                    'api' => 'POST /v1/payroll/runs/{id}/close',
                    'label' => '关闭工资批次',
                ],
                [
                    'action_key' => 'payroll.run.detail.correct',
                    'capability_code' => 'payroll.run.correct',
                    'api' => 'POST /v1/payroll/runs/{id}/corrections',
                    'label' => '创建冲正批次',
                ],
                [
                    'action_key' => 'payroll.run.detail.lock-inputs',
                    'capability_code' => 'payroll.run.prepare',
                    'api' => 'POST /v1/payroll/runs/{id}/lock-inputs',
                    'label' => '锁定计薪数据',
                ],
                [
                    'action_key' => 'payroll.run.detail.mark-paid',
                    'capability_code' => 'payroll.run.close',
                    'api' => 'POST /v1/payroll/runs/{id}/mark-paid',
                    'label' => '登记工资发放',
                ],
                [
                    'action_key' => 'payroll.run.detail.publish',
                    'capability_code' => 'payroll.run.publish',
                    'api' => 'POST /v1/payroll/runs/{id}/publish',
                    'label' => '发布工资批次',
                ],
                [
                    'action_key' => 'payroll.run.detail.reopen',
                    'capability_code' => 'payroll.run.reopen',
                    'api' => 'POST /v1/payroll/runs/{id}/reopen',
                    'label' => '重开工资批次',
                ],
                [
                    'action_key' => 'payroll.run.detail.review',
                    'capability_code' => 'payroll.run.review',
                    'api' => 'POST /v1/payroll/runs/{id}/review',
                    'label' => '复核工资批次',
                ],
                [
                    'action_key' => 'payroll.run.detail.void-correction',
                    'capability_code' => 'payroll.run.correct',
                    'api' => 'POST /v1/payroll/runs/{id}/corrections/void',
                    'label' => '作废未支付更正',
                ],
            ],
        ],
        'performance' => [
            'page_code' => 'performance',
            'path' => '/performance',
            'route_key' => 'performance',
            'component_key' => 'performance/index',
            'kind' => 'workspace',
            'required_read_code' => 'performance.cycle.read',
            'menu_key' => 'menu-group-c43daa1f17a2e7af',
            'menu' => [
                'key' => 'menu-group-c43daa1f17a2e7af',
                'group' => '绩效考核',
                'label' => '绩效周期',
                'order' => 98,
                'icon' => 'TrendCharts',
            ],
            'required_apis' => [
                'GET /v1/performance/cycles',
                'POST /v1/performance/cycles',
                'POST /v1/performance/cycles/{id}/publish',
                'POST /v1/performance/reviews/{id}/appeals',
                'GET /v1/performance/bonus-mappings',
                'POST /v1/performance/bonus-mappings',
                'POST /v1/performance/bonus-mappings/{id}/approve',
            ],
            'actions' => [
                [
                    'action_key' => 'performance.appeal.create',
                    'capability_code' => 'performance.appeal.manage',
                    'api' => 'POST /v1/performance/reviews/{id}/appeals',
                    'label' => '提交绩效申诉',
                ],
                [
                    'action_key' => 'performance.bonus-mapping.approve',
                    'capability_code' => 'performance.result.publish',
                    'api' => 'POST /v1/performance/bonus-mappings/{id}/approve',
                    'label' => '审批绩效奖金映射',
                ],
                [
                    'action_key' => 'performance.bonus-mapping.create',
                    'capability_code' => 'performance.result.publish',
                    'api' => 'POST /v1/performance/bonus-mappings',
                    'label' => '创建绩效奖金映射',
                ],
                [
                    'action_key' => 'performance.cycle.create',
                    'capability_code' => 'performance.cycle.manage',
                    'api' => 'POST /v1/performance/cycles',
                    'label' => '新建绩效周期',
                ],
                [
                    'action_key' => 'performance.cycle.publish',
                    'capability_code' => 'performance.result.publish',
                    'api' => 'POST /v1/performance/cycles/{id}/publish',
                    'label' => '发布绩效结果',
                ],
            ],
        ],
        'performance-cycle-detail' => [
            'page_code' => 'performance-cycle-detail',
            'path' => '/performance/cycles/:id',
            'route_key' => 'performance-cycle-detail',
            'component_key' => 'performance/cycles/by-id',
            'kind' => 'detail',
            'required_read_code' => 'performance.cycle.read',
            'menu_key' => null,
            'menu' => null,
            'required_apis' => [
                'GET /v1/performance/cycles',
            ],
            'actions' => [],
        ],
        'recruitment-candidates' => [
            'page_code' => 'recruitment-candidates',
            'path' => '/recruitment/candidates',
            'route_key' => 'recruitment-candidates',
            'component_key' => 'recruitment/candidates/index',
            'kind' => 'workspace',
            'required_read_code' => 'recruitment.candidate.read',
            'menu_key' => 'menu-group-ea62aaa5589f6e5d',
            'menu' => [
                'key' => 'menu-group-ea62aaa5589f6e5d',
                'group' => '候选人',
                'label' => '候选人列表',
                'order' => 115,
                'icon' => 'UserFilled',
            ],
            'required_apis' => [
                'GET /v1/recruitment/candidates',
                'PATCH /v1/recruitment/candidates/{id}/stage',
                'POST /v1/recruitment/candidates/imports',
                'POST /v1/recruitment/offers',
                'POST /v1/recruitment/offers/{id}/accept',
                'POST /v1/recruitment/candidates/{id}/convert',
                'POST /v1/recruitment/candidates/{id}/talent-pool',
                'POST /v1/recruitment/candidates/{id}/applications',
            ],
            'actions' => [
                [
                    'action_key' => 'recruitment.applications.create',
                    'capability_code' => 'recruitment.candidate.manage',
                    'api' => 'POST /v1/recruitment/candidates/{id}/applications',
                    'label' => '新增应聘申请',
                ],
                [
                    'action_key' => 'recruitment.candidates.convert',
                    'capability_code' => 'recruitment.candidate.convert',
                    'api' => 'POST /v1/recruitment/candidates/{id}/convert',
                    'label' => '录用转入职',
                ],
                [
                    'action_key' => 'recruitment.candidates.import',
                    'capability_code' => 'recruitment.candidate.import',
                    'api' => 'POST /v1/recruitment/candidates/imports',
                    'label' => '导入候选人',
                ],
                [
                    'action_key' => 'recruitment.candidates.move.stage',
                    'capability_code' => 'recruitment.candidate.manage',
                    'api' => 'PATCH /v1/recruitment/candidates/{id}/stage',
                    'label' => '推进候选人阶段',
                ],
                [
                    'action_key' => 'recruitment.candidates.talent-pool',
                    'capability_code' => 'recruitment.talent-pool.manage',
                    'api' => 'POST /v1/recruitment/candidates/{id}/talent-pool',
                    'label' => '加入人才库',
                ],
                [
                    'action_key' => 'recruitment.offers.accept',
                    'capability_code' => 'recruitment.offer.accept',
                    'api' => 'POST /v1/recruitment/offers/{id}/accept',
                    'label' => '接受录用通知',
                ],
                [
                    'action_key' => 'recruitment.offers.create',
                    'capability_code' => 'recruitment.offer.manage',
                    'api' => 'POST /v1/recruitment/offers',
                    'label' => '创建 Offer',
                ],
            ],
        ],
        'recruitment-candidates-by-id' => [
            'page_code' => 'recruitment-candidates-by-id',
            'path' => '/recruitment/candidates/:id',
            'route_key' => 'recruitment-candidates-by-id',
            'component_key' => 'recruitment/candidates/by-id',
            'kind' => 'detail',
            'required_read_code' => 'recruitment.candidate.read',
            'menu_key' => null,
            'menu' => null,
            'required_apis' => [
                'GET /v1/recruitment/candidates',
            ],
            'actions' => [],
        ],
        'recruitment-requests' => [
            'page_code' => 'recruitment-requests',
            'path' => '/recruitment/requests',
            'route_key' => 'recruitment-requests',
            'component_key' => 'recruitment/requests/index',
            'kind' => 'workspace',
            'required_read_code' => 'recruitment.requisition.read',
            'menu_key' => 'menu-group-e8e3a9f93f1f3cd8',
            'menu' => [
                'key' => 'menu-group-e8e3a9f93f1f3cd8',
                'group' => '招聘需求',
                'label' => '招聘需求列表',
                'order' => 108,
                'icon' => 'Search',
            ],
            'required_apis' => [
                'GET /v1/recruitment/requisitions',
                'POST /v1/recruitment/requisitions',
                'PATCH /v1/recruitment/requisitions/{id}',
                'POST /v1/recruitment/requisitions/{id}/close',
                'GET /v1/recruitment/board',
                'GET /v1/recruitment/budget',
                'GET /v1/recruitment/reports',
            ],
            'actions' => [
                [
                    'action_key' => 'recruitment.requisitions.close',
                    'capability_code' => 'recruitment.requisition.manage',
                    'api' => 'POST /v1/recruitment/requisitions/{id}/close',
                    'label' => '关闭招聘需求',
                ],
                [
                    'action_key' => 'recruitment.requisitions.create',
                    'capability_code' => 'recruitment.requisition.manage',
                    'api' => 'POST /v1/recruitment/requisitions',
                    'label' => '发起招聘需求',
                ],
                [
                    'action_key' => 'recruitment.requisitions.update',
                    'capability_code' => 'recruitment.requisition.manage',
                    'api' => 'PATCH /v1/recruitment/requisitions/{id}',
                    'label' => '修改招聘需求',
                ],
            ],
        ],
        'reports' => [
            'page_code' => 'reports',
            'path' => '/reports',
            'route_key' => 'reports',
            'component_key' => 'reports/index',
            'kind' => 'workspace',
            'required_read_code' => 'reporting.report.read',
            'menu_key' => 'menu-group-81921395adbe0a05',
            'menu' => [
                'key' => 'menu-group-81921395adbe0a05',
                'group' => '报表中心',
                'label' => '报表目录',
                'order' => 7,
                'icon' => 'Document',
            ],
            'required_apis' => [
                'GET /v1/reporting/definitions',
            ],
            'actions' => [],
        ],
        'system-audit' => [
            'page_code' => 'system-audit',
            'path' => '/system/audit',
            'route_key' => 'system-audit',
            'component_key' => 'system/system-audit',
            'kind' => 'governance',
            'required_read_code' => 'iam.audit.read',
            'menu_key' => 'menu-group-848b1b96e1e8429b',
            'menu' => [
                'key' => 'menu-group-848b1b96e1e8429b',
                'group' => '系统管理',
                'label' => '日志审计与运维',
                'order' => 114,
                'icon' => 'Lock',
            ],
            'required_apis' => [
                'GET /v1/audit/events',
                'POST /v1/audit/events/export',
                'GET /v1/health/ready',
                'GET /v1/imports/jobs',
                'POST /v1/imports/jobs',
                'POST /v1/imports/jobs/{id}/validate',
                'POST /v1/imports/jobs/{id}/commit',
                'POST /v1/imports/jobs/{id}/retry-failed',
            ],
            'actions' => [
                [
                    'action_key' => 'platform.imports.commit',
                    'capability_code' => 'platform.import.job.manage',
                    'api' => 'POST /v1/imports/jobs/{id}/commit',
                    'label' => '提交导入',
                ],
                [
                    'action_key' => 'platform.imports.retry',
                    'capability_code' => 'platform.import.job.manage',
                    'api' => 'POST /v1/imports/jobs/{id}/retry-failed',
                    'label' => '重试失败行',
                ],
                [
                    'action_key' => 'platform.imports.upload',
                    'capability_code' => 'platform.import.job.manage',
                    'api' => 'POST /v1/imports/jobs',
                    'label' => '上传导入文件',
                ],
                [
                    'action_key' => 'platform.imports.validate',
                    'capability_code' => 'platform.import.job.manage',
                    'api' => 'POST /v1/imports/jobs/{id}/validate',
                    'label' => '校验导入文件',
                ],
                [
                    'action_key' => 'system.audit.export',
                    'capability_code' => 'iam.audit.read',
                    'api' => 'POST /v1/audit/events/export',
                    'label' => '导出安全审计',
                ],
            ],
        ],
        'system-pages' => [
            'page_code' => 'system-pages',
            'path' => '/system/pages',
            'route_key' => 'system-pages',
            'component_key' => 'system/system-pages',
            'kind' => 'governance',
            'required_read_code' => 'iam.page.read',
            'menu_key' => 'menu-group-848b1b96e1e8429b',
            'menu' => [
                'key' => 'menu-group-848b1b96e1e8429b',
                'group' => '系统管理',
                'label' => '页面管理',
                'order' => 104,
                'icon' => 'Lock',
            ],
            'required_apis' => [
                'GET /v1/system/pages',
                'GET /v1/system/pages/{pageCode}',
                'GET /v1/system/registered-resources',
                'POST /v1/system/pages',
                'PATCH /v1/system/pages/{pageCode}',
                'POST /v1/system/pages/{pageCode}/publish',
                'POST /v1/system/pages/{pageCode}/disable',
                'DELETE /v1/system/pages/{pageCode}',
                'POST /v1/system/pages/sync',
                'GET /v1/system/pages/{pageCode}/permissions',
                'PUT /v1/system/pages/{pageCode}/permissions',
            ],
            'actions' => [
                [
                    'action_key' => 'system.pages.configure-permissions',
                    'capability_code' => 'iam.page.bind-permission',
                    'api' => 'PUT /v1/system/pages/{pageCode}/permissions',
                    'label' => '配置页面权限',
                ],
                [
                    'action_key' => 'system.pages.create',
                    'capability_code' => 'iam.page.create',
                    'api' => 'POST /v1/system/pages',
                    'label' => '新增页面节点',
                ],
                [
                    'action_key' => 'system.pages.delete',
                    'capability_code' => 'iam.page.delete',
                    'api' => 'DELETE /v1/system/pages/{pageCode}',
                    'label' => '删除或退役页面',
                ],
                [
                    'action_key' => 'system.pages.disable',
                    'capability_code' => 'iam.page.disable',
                    'api' => 'POST /v1/system/pages/{pageCode}/disable',
                    'label' => '停用页面',
                ],
                [
                    'action_key' => 'system.pages.publish',
                    'capability_code' => 'iam.page.publish',
                    'api' => 'POST /v1/system/pages/{pageCode}/publish',
                    'label' => '发布页面',
                ],
                [
                    'action_key' => 'system.pages.sync',
                    'capability_code' => 'iam.page.sync',
                    'api' => 'POST /v1/system/pages/sync',
                    'label' => '同步页面资源',
                ],
                [
                    'action_key' => 'system.pages.update',
                    'capability_code' => 'iam.page.update',
                    'api' => 'PATCH /v1/system/pages/{pageCode}',
                    'label' => '编辑页面元数据',
                ],
            ],
        ],
        'system-permissions' => [
            'page_code' => 'system-permissions',
            'path' => '/system/permissions',
            'route_key' => 'system-permissions',
            'component_key' => 'system/system-permissions',
            'kind' => 'governance',
            'required_read_code' => 'iam.permission.read',
            'menu_key' => 'menu-group-848b1b96e1e8429b',
            'menu' => [
                'key' => 'menu-group-848b1b96e1e8429b',
                'group' => '系统管理',
                'label' => '权限管理',
                'order' => 105,
                'icon' => 'Lock',
            ],
            'required_apis' => [
                'GET /v1/system/permissions',
                'POST /v1/system/permissions',
                'GET /v1/system/permissions/{code}',
                'PATCH /v1/system/permissions/{code}',
                'POST /v1/system/permissions/{code}/retire',
                'POST /v1/system/permissions/{code}/activate',
                'GET /v1/system/pages/{pageCode}/permissions',
                'PUT /v1/system/pages/{pageCode}/permissions',
            ],
            'actions' => [
                [
                    'action_key' => 'system.permissions.activate',
                    'capability_code' => 'iam.permission.activate',
                    'api' => 'POST /v1/system/permissions/{code}/activate',
                    'label' => '恢复权限资源',
                ],
                [
                    'action_key' => 'system.permissions.bind-page',
                    'capability_code' => 'iam.page.bind-permission',
                    'api' => 'PUT /v1/system/pages/{pageCode}/permissions',
                    'label' => '关联页面权限',
                ],
                [
                    'action_key' => 'system.permissions.create',
                    'capability_code' => 'iam.permission.create',
                    'api' => 'POST /v1/system/permissions',
                    'label' => '新增权限资源',
                ],
                [
                    'action_key' => 'system.permissions.retire',
                    'capability_code' => 'iam.permission.retire',
                    'api' => 'POST /v1/system/permissions/{code}/retire',
                    'label' => '停用权限资源',
                ],
                [
                    'action_key' => 'system.permissions.update',
                    'capability_code' => 'iam.permission.update',
                    'api' => 'PATCH /v1/system/permissions/{code}',
                    'label' => '编辑权限元数据',
                ],
            ],
        ],
        'system-roles' => [
            'page_code' => 'system-roles',
            'path' => '/system/roles',
            'route_key' => 'system-roles',
            'component_key' => 'system/system-roles',
            'kind' => 'governance',
            'required_read_code' => 'iam.role.manage',
            'menu_key' => 'menu-group-848b1b96e1e8429b',
            'menu' => [
                'key' => 'menu-group-848b1b96e1e8429b',
                'group' => '系统管理',
                'label' => '角色管理',
                'order' => 103,
                'icon' => 'Lock',
            ],
            'required_apis' => [
                'GET /v1/me/permissions',
                'GET /v1/roles',
                'GET /v1/roles/{id}',
                'GET /v1/roles/{id}/members',
                'POST /v1/roles/{id}/member-changes',
                'GET /v1/roles/{id}/disable-preview',
                'POST /v1/roles/{id}/disable',
                'POST /v1/roles/{id}/activate',
                'GET /v1/roles/{id}/pages',
                'GET /v1/capabilities',
                'POST /v1/roles',
                'POST /v1/roles/{id}/copy',
                'PUT /v1/roles/{id}/authorization',
                'PATCH /v1/roles/{id}',
                'DELETE /v1/roles/{id}',
            ],
            'actions' => [
                [
                    'action_key' => 'system.roles.activate',
                    'capability_code' => 'iam.role.manage',
                    'api' => 'POST /v1/roles/{id}/activate',
                    'label' => '启用角色',
                ],
                [
                    'action_key' => 'system.roles.copy',
                    'capability_code' => 'iam.role.manage',
                    'api' => 'POST /v1/roles/{id}/copy',
                    'label' => '复制角色',
                ],
                [
                    'action_key' => 'system.roles.create',
                    'capability_code' => 'iam.role.manage',
                    'api' => 'POST /v1/roles',
                    'label' => '新增角色',
                ],
                [
                    'action_key' => 'system.roles.delete',
                    'capability_code' => 'iam.role.manage',
                    'api' => 'DELETE /v1/roles/{id}',
                    'label' => '删除角色',
                ],
                [
                    'action_key' => 'system.roles.disable',
                    'capability_code' => 'iam.role.manage',
                    'api' => 'POST /v1/roles/{id}/disable',
                    'label' => '停用角色',
                ],
                [
                    'action_key' => 'system.roles.members',
                    'capability_code' => 'iam.user.assign-roles',
                    'api' => 'POST /v1/roles/{id}/member-changes',
                    'label' => '维护角色成员',
                ],
                [
                    'action_key' => 'system.roles.rename',
                    'capability_code' => 'iam.role.manage',
                    'api' => 'PATCH /v1/roles/{id}',
                    'label' => '重命名角色',
                ],
                [
                    'action_key' => 'system.roles.save-authorization',
                    'capability_code' => 'iam.role.manage',
                    'api' => 'PUT /v1/roles/{id}/authorization',
                    'label' => '保存角色授权',
                ],
            ],
        ],
        'system-settings' => [
            'page_code' => 'system-settings',
            'path' => '/system/settings',
            'route_key' => 'system-settings',
            'component_key' => 'system/system-settings',
            'kind' => 'governance',
            'required_read_code' => 'platform.settings.read',
            'menu_key' => 'menu-group-848b1b96e1e8429b',
            'menu' => [
                'key' => 'menu-group-848b1b96e1e8429b',
                'group' => '系统管理',
                'label' => '公司设置',
                'order' => 112,
                'icon' => 'Lock',
            ],
            'required_apis' => [
                'GET /v1/system/company-profile',
                'PATCH /v1/system/company-profile',
                'GET /v1/platform/features',
                'PUT /v1/platform/features/{flag}',
                'GET /v1/system/dictionaries',
                'PATCH /v1/system/dictionaries/{id}',
                'GET /v1/system/parameters',
                'PUT /v1/system/parameters',
                'GET /v1/time/calendars',
                'POST /v1/system/calendars/publish',
                'GET /v1/employments/{employment_id}/document-files',
            ],
            'actions' => [
                [
                    'action_key' => 'system.settings.calendar.publish',
                    'capability_code' => 'time.calendar.manage',
                    'api' => 'POST /v1/system/calendars/publish',
                    'label' => '发布工作日历',
                ],
                [
                    'action_key' => 'system.settings.company-profile.save',
                    'capability_code' => 'system.settings.manage',
                    'api' => 'PATCH /v1/system/company-profile',
                    'label' => '保存公司资料',
                ],
                [
                    'action_key' => 'system.settings.dictionary.update',
                    'capability_code' => 'system.dictionary.manage',
                    'api' => 'PATCH /v1/system/dictionaries/{id}',
                    'label' => '保存字典项',
                ],
                [
                    'action_key' => 'system.settings.feature.update',
                    'capability_code' => 'platform.feature.manage',
                    'api' => 'PUT /v1/platform/features/{flag}',
                    'label' => '变更功能开关',
                ],
                [
                    'action_key' => 'system.settings.parameter.update',
                    'capability_code' => 'system.parameter.manage',
                    'api' => 'PUT /v1/system/parameters',
                    'label' => '保存系统参数',
                ],
            ],
        ],
        'system-users' => [
            'page_code' => 'system-users',
            'path' => '/system/users',
            'route_key' => 'system-users',
            'component_key' => 'system/system-users',
            'kind' => 'governance',
            'required_read_code' => 'iam.user.read',
            'menu_key' => 'menu-group-848b1b96e1e8429b',
            'menu' => [
                'key' => 'menu-group-848b1b96e1e8429b',
                'group' => '系统管理',
                'label' => '用户管理',
                'order' => 102,
                'icon' => 'Lock',
            ],
            'required_apis' => [
                'GET /v1/me/permissions',
                'POST /v1/users',
                'PATCH /v1/users/{id}',
                'POST /v1/users/{id}/disable',
                'POST /v1/users/{id}/enable',
                'POST /v1/users/{id}/reset-password',
                'POST /v1/users/{id}/revoke-sessions',
                'GET /v1/users/{id}/role-bindings',
                'PUT /v1/users/{id}/role-bindings',
                'GET /v1/users/{id}/bindings',
                'GET /v1/users/{id}/permissions-preview',
                'GET /v1/users',
            ],
            'actions' => [
                [
                    'action_key' => 'system.users.assign.roles',
                    'capability_code' => 'iam.user.assign-roles',
                    'api' => 'PUT /v1/users/{id}/role-bindings',
                    'label' => '分配角色',
                ],
                [
                    'action_key' => 'system.users.create',
                    'capability_code' => 'iam.user.manage',
                    'api' => 'POST /v1/users',
                    'label' => '新增用户',
                ],
                [
                    'action_key' => 'system.users.disable',
                    'capability_code' => 'iam.user.disable',
                    'api' => 'POST /v1/users/{id}/disable',
                    'label' => '停用用户',
                ],
                [
                    'action_key' => 'system.users.edit',
                    'capability_code' => 'iam.user.manage',
                    'api' => 'PATCH /v1/users/{id}',
                    'label' => '编辑用户',
                ],
                [
                    'action_key' => 'system.users.enable',
                    'capability_code' => 'iam.user.update',
                    'api' => 'POST /v1/users/{id}/enable',
                    'label' => '启用用户',
                ],
                [
                    'action_key' => 'system.users.reset-password',
                    'capability_code' => 'iam.user.reset-password',
                    'api' => 'POST /v1/users/{id}/reset-password',
                    'label' => '重置密码',
                ],
                [
                    'action_key' => 'system.users.revoke-sessions',
                    'capability_code' => 'iam.user.revoke-session',
                    'api' => 'POST /v1/users/{id}/revoke-sessions',
                    'label' => '撤销全部会话',
                ],
            ],
        ],
        'training' => [
            'page_code' => 'training',
            'path' => '/training',
            'route_key' => 'training',
            'component_key' => 'training/index',
            'kind' => 'workspace',
            'required_read_code' => 'training.program.read',
            'menu_key' => 'menu-group-a9a72d3eb2261a6a',
            'menu' => [
                'key' => 'menu-group-a9a72d3eb2261a6a',
                'group' => '培训管理',
                'label' => '培训计划',
                'order' => 125,
                'icon' => 'Reading',
            ],
            'required_apis' => [
                'GET /v1/training/programs',
                'POST /v1/training/programs',
                'PATCH /v1/training/programs/{id}',
                'PATCH /v1/training/courses/{id}',
                'PATCH /v1/training/sessions/{id}',
                'POST /v1/training/enrollments/{id}/cancel',
                'POST /v1/training/exams/{id}/attempts',
            ],
            'actions' => [
                [
                    'action_key' => 'training.courses.update',
                    'capability_code' => 'training.course.manage',
                    'api' => 'PATCH /v1/training/courses/{id}',
                    'label' => '更新培训课程',
                ],
                [
                    'action_key' => 'training.enrollments.cancel',
                    'capability_code' => 'training.enrollment.manage',
                    'api' => 'POST /v1/training/enrollments/{id}/cancel',
                    'label' => '取消培训报名',
                ],
                [
                    'action_key' => 'training.exam.attempt',
                    'capability_code' => 'training.exam.manage',
                    'api' => 'POST /v1/training/exams/{id}/attempts',
                    'label' => '提交培训考试',
                ],
                [
                    'action_key' => 'training.program.create',
                    'capability_code' => 'training.program.manage',
                    'api' => 'POST /v1/training/programs',
                    'label' => '新建培训项目',
                ],
                [
                    'action_key' => 'training.programs.update',
                    'capability_code' => 'training.program.manage',
                    'api' => 'PATCH /v1/training/programs/{id}',
                    'label' => '更新培训项目',
                ],
                [
                    'action_key' => 'training.sessions.update',
                    'capability_code' => 'training.session.manage',
                    'api' => 'PATCH /v1/training/sessions/{id}',
                    'label' => '更新培训场次',
                ],
            ],
        ],
        'travel' => [
            'page_code' => 'travel',
            'path' => '/travel',
            'route_key' => 'travel',
            'component_key' => 'travel/index',
            'kind' => 'workspace',
            'required_read_code' => 'time.travel.read',
            'menu_key' => 'menu-group-0bda9371ce1a6ec6',
            'menu' => [
                'key' => 'menu-group-0bda9371ce1a6ec6',
                'group' => '出差管理',
                'label' => '出差管理',
                'order' => 79,
                'icon' => 'Van',
            ],
            'required_apis' => [
                'GET /v1/travel/requests',
                'GET /v1/travel/requests/{id}',
                'POST /v1/travel/requests',
                'POST /v1/travel/requests/{id}/change',
                'POST /v1/travel/requests/{id}/approve',
                'POST /v1/travel/requests/{id}/cancel',
                'GET /v1/travel/policies',
                'POST /v1/travel/policies',
                'GET /v1/travel/expenses',
                'POST /v1/travel/expenses',
                'GET /v1/travel/reports/summary',
            ],
            'actions' => [
                [
                    'action_key' => 'travel.expense.claim',
                    'capability_code' => 'time.travel.expense.manage',
                    'api' => 'POST /v1/travel/expenses',
                    'label' => '登记出差费用',
                ],
                [
                    'action_key' => 'travel.policy.publish',
                    'capability_code' => 'time.travel.policy.manage',
                    'api' => 'POST /v1/travel/policies',
                    'label' => '发布差旅政策',
                ],
                [
                    'action_key' => 'travel.request.approve',
                    'capability_code' => 'time.travel.approve',
                    'api' => 'POST /v1/travel/requests/{id}/approve',
                    'label' => '审批出差申请',
                ],
                [
                    'action_key' => 'travel.request.cancel',
                    'capability_code' => 'time.travel.request',
                    'api' => 'POST /v1/travel/requests/{id}/cancel',
                    'label' => '取消出差申请',
                ],
                [
                    'action_key' => 'travel.request.change',
                    'capability_code' => 'time.travel.request',
                    'api' => 'POST /v1/travel/requests/{id}/change',
                    'label' => '申请出差变更',
                ],
                [
                    'action_key' => 'travel.request.create',
                    'capability_code' => 'time.travel.request',
                    'api' => 'POST /v1/travel/requests',
                    'label' => '申请出差',
                ],
            ],
        ],
        'workflow' => [
            'page_code' => 'workflow',
            'path' => '/workflow',
            'route_key' => 'workflow',
            'component_key' => 'workflow',
            'kind' => 'governance',
            'required_read_code' => 'workflow.case.read',
            'menu_key' => 'menu-group-848b1b96e1e8429b',
            'menu' => [
                'key' => 'menu-group-848b1b96e1e8429b',
                'group' => '系统管理',
                'label' => '审批流程中心',
                'order' => 108,
                'icon' => 'Lock',
            ],
            'required_apis' => [
                'GET /v1/me/permissions',
                'GET /v1/cases',
                'GET /v1/tasks/my',
                'GET /v1/workflow/templates',
                'POST /v1/workflow/templates',
                'POST /v1/cases/{caseId}/decisions',
                'POST /v1/cases/{id}/withdraw',
                'POST /v1/effects/{id}/retry',
            ],
            'actions' => [
                [
                    'action_key' => 'workflow.case.decide',
                    'capability_code' => 'workflow.case.decide',
                    'api' => 'POST /v1/cases/{caseId}/decisions',
                    'label' => '处理审批决定',
                ],
                [
                    'action_key' => 'workflow.case.withdraw',
                    'capability_code' => 'workflow.case.create',
                    'api' => 'POST /v1/cases/{id}/withdraw',
                    'label' => '撤回审批事项',
                ],
                [
                    'action_key' => 'workflow.effect.retry',
                    'capability_code' => 'workflow.case.admin',
                    'api' => 'POST /v1/effects/{id}/retry',
                    'label' => '重试失效效果',
                ],
                [
                    'action_key' => 'workflow.template.version.create',
                    'capability_code' => 'workflow.case.admin',
                    'api' => 'POST /v1/workflow/templates',
                    'label' => '新建流程模板版本',
                ],
            ],
        ],
        'workflow-case-detail' => [
            'page_code' => 'workflow-case-detail',
            'path' => '/workflow/cases/:id',
            'route_key' => 'workflow-case-detail',
            'component_key' => 'workflow/cases/by-id',
            'kind' => 'detail',
            'required_read_code' => 'workflow.case.read',
            'menu_key' => null,
            'menu' => null,
            'required_apis' => [
                'GET /v1/cases/{id}',
                'GET /v1/cases/{id}/timeline',
            ],
            'actions' => [],
        ],
        'workspace' => [
            'page_code' => 'workspace',
            'path' => '/workspace',
            'route_key' => 'workspace',
            'component_key' => 'base/WorkspaceView',
            'kind' => 'base',
            'required_read_code' => 'iam.session.manage',
            'menu_key' => null,
            'menu' => null,
            'required_apis' => [
                'GET /v1/me/workspace',
            ],
            'actions' => [],
        ],
    ],
    'menus' => [
        'menu-group-0853bf3c01440ea8' => [
            'menu_key' => 'menu-group-0853bf3c01440ea8',
            'label' => '仪表盘',
            'order' => 1,
            'icon' => 'DataAnalysis',
        ],
        'menu-group-0bda9371ce1a6ec6' => [
            'menu_key' => 'menu-group-0bda9371ce1a6ec6',
            'label' => '出差管理',
            'order' => 79,
            'icon' => 'Van',
        ],
        'menu-group-0fd48c54661913df' => [
            'menu_key' => 'menu-group-0fd48c54661913df',
            'label' => '请假管理',
            'order' => 65,
            'icon' => 'Calendar',
        ],
        'menu-group-5635374f91ba9726' => [
            'menu_key' => 'menu-group-5635374f91ba9726',
            'label' => '部门管理',
            'order' => 27,
            'icon' => 'Share',
        ],
        'menu-group-71fbda0312128420' => [
            'menu_key' => 'menu-group-71fbda0312128420',
            'label' => '岗位管理',
            'order' => 33,
            'icon' => 'Briefcase',
        ],
        'menu-group-81921395adbe0a05' => [
            'menu_key' => 'menu-group-81921395adbe0a05',
            'label' => '报表中心',
            'order' => 7,
            'icon' => 'Document',
        ],
        'menu-group-81a6855ccf0025ef' => [
            'menu_key' => 'menu-group-81a6855ccf0025ef',
            'label' => '薪资管理',
            'order' => 86,
            'icon' => 'Money',
        ],
        'menu-group-848b1b96e1e8429b' => [
            'menu_key' => 'menu-group-848b1b96e1e8429b',
            'label' => '系统管理',
            'order' => 101,
            'icon' => 'Lock',
        ],
        'menu-group-a88316fab089cc26' => [
            'menu_key' => 'menu-group-a88316fab089cc26',
            'label' => '劳动合同',
            'order' => 48,
            'icon' => 'Files',
        ],
        'menu-group-a9a72d3eb2261a6a' => [
            'menu_key' => 'menu-group-a9a72d3eb2261a6a',
            'label' => '培训管理',
            'order' => 125,
            'icon' => 'Reading',
        ],
        'menu-group-c43daa1f17a2e7af' => [
            'menu_key' => 'menu-group-c43daa1f17a2e7af',
            'label' => '绩效考核',
            'order' => 98,
            'icon' => 'TrendCharts',
        ],
        'menu-group-cf89a18a21ce0b27' => [
            'menu_key' => 'menu-group-cf89a18a21ce0b27',
            'label' => '加班管理',
            'order' => 73,
            'icon' => 'Timer',
        ],
        'menu-group-e8e3a9f93f1f3cd8' => [
            'menu_key' => 'menu-group-e8e3a9f93f1f3cd8',
            'label' => '招聘需求',
            'order' => 108,
            'icon' => 'Search',
        ],
        'menu-group-ea62aaa5589f6e5d' => [
            'menu_key' => 'menu-group-ea62aaa5589f6e5d',
            'label' => '候选人',
            'order' => 115,
            'icon' => 'UserFilled',
        ],
        'menu-group-f4ba5f5964570996' => [
            'menu_key' => 'menu-group-f4ba5f5964570996',
            'label' => '考勤打卡',
            'order' => 55,
            'icon' => 'Clock',
        ],
        'menu-group-f60282c6d68918d5' => [
            'menu_key' => 'menu-group-f60282c6d68918d5',
            'label' => '员工档案',
            'order' => 16,
            'icon' => 'User',
        ],
        'menu-group-f6c1ea9591de8b37' => [
            'menu_key' => 'menu-group-f6c1ea9591de8b37',
            'label' => '公告通知',
            'order' => 134,
            'icon' => 'Bell',
        ],
    ],
    'api_capabilities' => [
        [
            'api' => 'DELETE /v1/auth/sessions/{id}',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/bindings/{id}',
            'capability_codes' => [
                'iam.binding.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/delegations/{id}',
            'capability_codes' => [
                'workflow.case.decide',
            ],
        ],
        [
            'api' => 'DELETE /v1/departments/{id}/members/{employmentId}',
            'capability_codes' => [
                'org.unit.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/documents/{document_id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/employees/{employment_id}',
            'capability_codes' => [
                'people.employee.archive',
            ],
        ],
        [
            'api' => 'DELETE /v1/employees/{employmentId}/certificates/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/employees/{employmentId}/contacts/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/employees/{employmentId}/education/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/employees/{employmentId}/experiences/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/employment-contracts/{id}',
            'capability_codes' => [
                'people.contract.delete',
            ],
        ],
        [
            'api' => 'DELETE /v1/reporting/subscriptions/{subscriptionId}',
            'capability_codes' => [
                'reporting.subscription.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/roles/{id}',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/system/menus/{page_code}',
            'capability_codes' => [
                'iam.menu.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/system/pages/{pageCode}',
            'capability_codes' => [
                'iam.page.delete',
            ],
        ],
        [
            'api' => 'DELETE /v1/system/permissions/{code}',
            'capability_codes' => [
                'iam.permission.retire',
            ],
        ],
        [
            'api' => 'DELETE /v1/users/{id}/roles/{roleCode}',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'GET /v1/access-review',
            'capability_codes' => [
                'iam.audit.read',
            ],
        ],
        [
            'api' => 'GET /v1/audit/events',
            'capability_codes' => [
                'iam.audit.read',
            ],
        ],
        [
            'api' => 'GET /v1/auth/csrf',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'GET /v1/auth/events',
            'capability_codes' => [
                'iam.audit.read',
            ],
        ],
        [
            'api' => 'GET /v1/auth/mfa/status',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'GET /v1/auth/sessions',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'GET /v1/benefits/enrollments',
            'capability_codes' => [
                'benefit.read',
            ],
        ],
        [
            'api' => 'GET /v1/benefits/plans',
            'capability_codes' => [
                'benefit.read',
            ],
        ],
        [
            'api' => 'GET /v1/benefits/references/enrollments/{id}',
            'capability_codes' => [
                'benefit.read',
            ],
        ],
        [
            'api' => 'GET /v1/benefits/references/plans',
            'capability_codes' => [
                'benefit.read',
            ],
        ],
        [
            'api' => 'GET /v1/benefits/transactions',
            'capability_codes' => [
                'benefit.read',
            ],
        ],
        [
            'api' => 'GET /v1/capabilities',
            'capability_codes' => [
                'iam.permission.read',
            ],
        ],
        [
            'api' => 'GET /v1/cases',
            'capability_codes' => [
                'workflow.case.read',
            ],
        ],
        [
            'api' => 'GET /v1/cases/{id}',
            'capability_codes' => [
                'workflow.case.read',
            ],
        ],
        [
            'api' => 'GET /v1/cases/{id}/timeline',
            'capability_codes' => [
                'workflow.case.read',
            ],
        ],
        [
            'api' => 'GET /v1/contract-templates',
            'capability_codes' => [
                'people.contract.read',
            ],
        ],
        [
            'api' => 'GET /v1/departments',
            'capability_codes' => [
                'org.unit.read',
            ],
        ],
        [
            'api' => 'GET /v1/departments/{id}/members',
            'capability_codes' => [
                'org.unit.read',
            ],
        ],
        [
            'api' => 'GET /v1/departments/staffing',
            'capability_codes' => [
                'org.unit.read',
            ],
        ],
        [
            'api' => 'GET /v1/documents/{document_id}/content',
            'capability_codes' => [
                'people.document.download',
            ],
        ],
        [
            'api' => 'GET /v1/documents/{document_id}/download',
            'capability_codes' => [
                'people.document.download',
            ],
        ],
        [
            'api' => 'GET /v1/documents/{document_id}/signed-download',
            'capability_codes' => [
                'people.document.download',
            ],
        ],
        [
            'api' => 'GET /v1/employee-imports',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'GET /v1/employees',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employment_id}',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employment_id}/onboarding-checklist',
            'capability_codes' => [
                'lifecycle.case.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employmentId}/certificates',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employmentId}/change_requests',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employmentId}/contacts',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employmentId}/education',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employmentId}/experiences',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/export',
            'capability_codes' => [
                'people.employee.export',
            ],
        ],
        [
            'api' => 'GET /v1/employment-contracts/{id}/amendments',
            'capability_codes' => [
                'people.contract.read',
            ],
        ],
        [
            'api' => 'GET /v1/employments/{employment_id}/document-files',
            'capability_codes' => [
                'people.document.read',
            ],
        ],
        [
            'api' => 'GET /v1/employments/{employment_id}/timeline',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employments/{employmentId}/contract-versions',
            'capability_codes' => [
                'people.contract.read',
            ],
        ],
        [
            'api' => 'GET /v1/employments/{employmentId}/contracts',
            'capability_codes' => [
                'people.contract.read',
            ],
        ],
        [
            'api' => 'GET /v1/employments/{employmentId}/contracts/{id}',
            'capability_codes' => [
                'people.contract.read',
            ],
        ],
        [
            'api' => 'GET /v1/employments/contracts',
            'capability_codes' => [
                'people.contract.read',
            ],
        ],
        [
            'api' => 'GET /v1/employments/contracts/expiring',
            'capability_codes' => [
                'people.contract.read',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notice-templates',
            'capability_codes' => [
                'engagement.notice.read',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notices',
            'capability_codes' => [
                'engagement.notice.read',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notices/{notice}',
            'capability_codes' => [
                'engagement.notice.read',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notices/{notice}/audience',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notices/{notice}/reads',
            'capability_codes' => [
                'engagement.notice.read',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notices/{notice}/reads/export',
            'capability_codes' => [
                'engagement.notice.export',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notices/archive',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notifications',
            'capability_codes' => [
                'notification.read',
            ],
        ],
        [
            'api' => 'GET /v1/imports/jobs',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'GET /v1/imports/jobs/{id}',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'GET /v1/imports/jobs/{id}/errors',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'GET /v1/imports/jobs/{id}/errors.csv',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'GET /v1/imports/types',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'GET /v1/imports/types/{type}/template',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'GET /v1/leave/balances/{employment_id}',
            'capability_codes' => [
                'time.leave.read',
            ],
        ],
        [
            'api' => 'GET /v1/leave/ledger/{employment_id}',
            'capability_codes' => [
                'time.leave.ledger.read',
            ],
        ],
        [
            'api' => 'GET /v1/lifecycle/cases',
            'capability_codes' => [
                'lifecycle.case.read',
            ],
        ],
        [
            'api' => 'GET /v1/lifecycle/cases/{caseId}',
            'capability_codes' => [
                'lifecycle.case.read',
            ],
        ],
        [
            'api' => 'GET /v1/lifecycle/secondments',
            'capability_codes' => [
                'lifecycle.secondment.manage',
            ],
        ],
        [
            'api' => 'GET /v1/me',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'GET /v1/me/capabilities',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'GET /v1/me/permissions',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'GET /v1/me/workspace',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'GET /v1/notification-templates',
            'capability_codes' => [
                'notification.template.manage',
            ],
        ],
        [
            'api' => 'GET /v1/notifications/deliveries',
            'capability_codes' => [
                'notification.delivery.manage',
            ],
        ],
        [
            'api' => 'GET /v1/org-units/{id}/impact',
            'capability_codes' => [
                'org.unit.manage',
            ],
        ],
        [
            'api' => 'GET /v1/org-units/tree',
            'capability_codes' => [
                'org.tree.read',
                'org.unit.read',
            ],
        ],
        [
            'api' => 'GET /v1/pages/catalog',
            'capability_codes' => [
                'iam.page.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/adjustments',
            'capability_codes' => [
                'payroll.compensation.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/employee-plans',
            'capability_codes' => [
                'payroll.compensation.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/items',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/management/payslips',
            'capability_codes' => [
                'payroll.payslip.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/management/payslips/{id}',
            'capability_codes' => [
                'payroll.payslip.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/management/payslips/export',
            'capability_codes' => [
                'payroll.export',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/payslips',
            'capability_codes' => [
                'payroll.payslip.read.self',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/payslips/{id}',
            'capability_codes' => [
                'payroll.payslip.read.self',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/reports/summary',
            'capability_codes' => [
                'payroll.report.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/rules',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/runs',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/runs/{id}',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/runs/{id}/employees',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/runs/{id}/exports/bank',
            'capability_codes' => [
                'payroll.export',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/runs/{id}/exports/tax',
            'capability_codes' => [
                'payroll.export',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/runs/{id}/inputs',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/runs/{id}/reconciliation',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/schemes',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/statutory-parameters',
            'capability_codes' => [
                'payroll.parameters.read',
            ],
        ],
        [
            'api' => 'GET /v1/performance/bonus-mappings',
            'capability_codes' => [
                'performance.report.read',
            ],
        ],
        [
            'api' => 'GET /v1/performance/calibration',
            'capability_codes' => [
                'performance.calibration.manage',
            ],
        ],
        [
            'api' => 'GET /v1/performance/cycles',
            'capability_codes' => [
                'performance.cycle.read',
            ],
        ],
        [
            'api' => 'GET /v1/performance/feedback',
            'capability_codes' => [
                'performance.feedback.manage',
            ],
        ],
        [
            'api' => 'GET /v1/performance/goals',
            'capability_codes' => [
                'performance.goal.manage',
            ],
        ],
        [
            'api' => 'GET /v1/performance/indicators',
            'capability_codes' => [
                'performance.indicator.manage',
            ],
        ],
        [
            'api' => 'GET /v1/performance/reports',
            'capability_codes' => [
                'performance.report.read',
            ],
        ],
        [
            'api' => 'GET /v1/performance/results',
            'capability_codes' => [
                'performance.result.publish',
            ],
        ],
        [
            'api' => 'GET /v1/performance/reviews',
            'capability_codes' => [
                'performance.review.manage',
            ],
        ],
        [
            'api' => 'GET /v1/performance/templates',
            'capability_codes' => [
                'performance.cycle.read',
            ],
        ],
        [
            'api' => 'GET /v1/platform/features',
            'capability_codes' => [
                'platform.feature.manage',
            ],
        ],
        [
            'api' => 'GET /v1/positions',
            'capability_codes' => [
                'org.position.read',
            ],
        ],
        [
            'api' => 'GET /v1/positions/{id}',
            'capability_codes' => [
                'org.position.read',
            ],
        ],
        [
            'api' => 'GET /v1/positions/{id}/requirements',
            'capability_codes' => [
                'org.position.qualification.manage',
            ],
        ],
        [
            'api' => 'GET /v1/positions/{id}/staff',
            'capability_codes' => [
                'org.position.staff.read',
            ],
        ],
        [
            'api' => 'GET /v1/positions/grades',
            'capability_codes' => [
                'org.position.grade.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/board',
            'capability_codes' => [
                'recruitment.requisition.read',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/budget',
            'capability_codes' => [
                'recruitment.requisition.read',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/candidates',
            'capability_codes' => [
                'recruitment.candidate.read',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/candidates/{id}/communications',
            'capability_codes' => [
                'recruitment.communication.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/candidates/{id}/evaluations',
            'capability_codes' => [
                'recruitment.evaluation.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/candidates/{id}/interviews',
            'capability_codes' => [
                'recruitment.interview.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/candidates/{id}/talent-pool',
            'capability_codes' => [
                'recruitment.talent-pool.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/offers',
            'capability_codes' => [
                'recruitment.offer.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/reports',
            'capability_codes' => [
                'recruitment.requisition.read',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/requisitions',
            'capability_codes' => [
                'recruitment.requisition.read',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/requisitions/{id}/openings',
            'capability_codes' => [
                'recruitment.requisition.read',
            ],
        ],
        [
            'api' => 'GET /v1/reporting/dashboard',
            'capability_codes' => [
                'reporting.dashboard.read',
            ],
        ],
        [
            'api' => 'GET /v1/reporting/dashboard/metrics/{metric}',
            'capability_codes' => [
                'reporting.dashboard.read',
            ],
        ],
        [
            'api' => 'GET /v1/reporting/definitions',
            'capability_codes' => [
                'reporting.report.read',
            ],
        ],
        [
            'api' => 'GET /v1/reporting/exports',
            'capability_codes' => [
                'reporting.export.read',
            ],
        ],
        [
            'api' => 'GET /v1/reporting/exports/{jobId}/download',
            'capability_codes' => [
                'reporting.export',
            ],
        ],
        [
            'api' => 'GET /v1/reporting/subscriptions',
            'capability_codes' => [
                'reporting.subscription.manage',
            ],
        ],
        [
            'api' => 'GET /v1/roles',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'GET /v1/roles/{id}',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'GET /v1/roles/{id}/authorization',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'GET /v1/roles/{id}/disable-preview',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'GET /v1/roles/{id}/members',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'GET /v1/roles/{id}/pages',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'GET /v1/system/company-profile',
            'capability_codes' => [
                'system.settings.manage',
            ],
        ],
        [
            'api' => 'GET /v1/system/data-scopes',
            'capability_codes' => [
                'iam.scope.manage',
            ],
        ],
        [
            'api' => 'GET /v1/system/dictionaries',
            'capability_codes' => [
                'system.dictionary.manage',
            ],
        ],
        [
            'api' => 'GET /v1/system/field-policies',
            'capability_codes' => [
                'iam.field.manage',
            ],
        ],
        [
            'api' => 'GET /v1/system/menus',
            'capability_codes' => [
                'iam.menu.manage',
            ],
        ],
        [
            'api' => 'GET /v1/system/pages',
            'capability_codes' => [
                'iam.page.read',
            ],
        ],
        [
            'api' => 'GET /v1/system/pages/{pageCode}',
            'capability_codes' => [
                'iam.page.read',
            ],
        ],
        [
            'api' => 'GET /v1/system/pages/{pageCode}/permissions',
            'capability_codes' => [
                'iam.permission.read',
            ],
        ],
        [
            'api' => 'GET /v1/system/parameters',
            'capability_codes' => [
                'system.parameter.manage',
            ],
        ],
        [
            'api' => 'GET /v1/system/permissions',
            'capability_codes' => [
                'iam.permission.read',
            ],
        ],
        [
            'api' => 'GET /v1/system/permissions/{code}',
            'capability_codes' => [
                'iam.permission.read',
            ],
        ],
        [
            'api' => 'GET /v1/system/registered-resources',
            'capability_codes' => [
                'iam.page.read',
            ],
        ],
        [
            'api' => 'GET /v1/tasks/my',
            'capability_codes' => [
                'workflow.case.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/attendance',
            'capability_codes' => [
                'time.attendance.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/attendance/{employment_id}',
            'capability_codes' => [
                'time.attendance.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/attendance/closings',
            'capability_codes' => [
                'time.attendance.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/attendance/devices',
            'capability_codes' => [
                'time.attendance.device.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/attendance/records',
            'capability_codes' => [
                'time.attendance.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/attendance/records/export',
            'capability_codes' => [
                'time.attendance.export',
            ],
        ],
        [
            'api' => 'GET /v1/time/attendance/rules',
            'capability_codes' => [
                'time.attendance.rule.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/calendars',
            'capability_codes' => [
                'time.calendar.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/leave/balances',
            'capability_codes' => [
                'time.leave.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/leave/ledger',
            'capability_codes' => [
                'time.leave.ledger.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/leave/policies',
            'capability_codes' => [
                'time.leave.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/leave/reports/summary',
            'capability_codes' => [
                'time.leave.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/leave/requests',
            'capability_codes' => [
                'time.leave.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/leave/types',
            'capability_codes' => [
                'time.leave.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/overtime/policies',
            'capability_codes' => [
                'time.overtime.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/overtime/records',
            'capability_codes' => [
                'time.overtime.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/overtime/requests',
            'capability_codes' => [
                'time.overtime.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/overtime/settlements',
            'capability_codes' => [
                'time.overtime.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/overtime/timeoff-balances',
            'capability_codes' => [
                'time.timeoff.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/punches',
            'capability_codes' => [
                'time.punch.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/shift-schedules',
            'capability_codes' => [
                'time.shift.schedule.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/shifts',
            'capability_codes' => [
                'time.shift.read',
            ],
        ],
        [
            'api' => 'GET /v1/training/checkins',
            'capability_codes' => [
                'training.checkin.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/courses',
            'capability_codes' => [
                'training.course.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/enrollments',
            'capability_codes' => [
                'training.enrollment.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/exams',
            'capability_codes' => [
                'training.exam.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/feedback',
            'capability_codes' => [
                'training.feedback.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/plans',
            'capability_codes' => [
                'training.plan.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/programs',
            'capability_codes' => [
                'training.program.read',
            ],
        ],
        [
            'api' => 'GET /v1/training/records',
            'capability_codes' => [
                'training.record.read',
            ],
        ],
        [
            'api' => 'GET /v1/training/records/export',
            'capability_codes' => [
                'training.record.read',
            ],
        ],
        [
            'api' => 'GET /v1/training/report',
            'capability_codes' => [
                'training.report.read',
            ],
        ],
        [
            'api' => 'GET /v1/training/reports',
            'capability_codes' => [
                'training.report.read',
            ],
        ],
        [
            'api' => 'GET /v1/training/sessions',
            'capability_codes' => [
                'training.session.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/sessions/{id}/checkins',
            'capability_codes' => [
                'training.checkin.manage',
            ],
        ],
        [
            'api' => 'GET /v1/travel/expenses',
            'capability_codes' => [
                'time.travel.expense',
            ],
        ],
        [
            'api' => 'GET /v1/travel/policies',
            'capability_codes' => [
                'time.travel.policy.read',
            ],
        ],
        [
            'api' => 'GET /v1/travel/reports/summary',
            'capability_codes' => [
                'time.travel.read',
            ],
        ],
        [
            'api' => 'GET /v1/travel/requests',
            'capability_codes' => [
                'time.travel.read',
            ],
        ],
        [
            'api' => 'GET /v1/travel/requests/{id}',
            'capability_codes' => [
                'time.travel.read',
            ],
        ],
        [
            'api' => 'GET /v1/users',
            'capability_codes' => [
                'iam.user.read',
            ],
        ],
        [
            'api' => 'GET /v1/users/{id}/bindings',
            'capability_codes' => [
                'iam.binding.manage',
            ],
        ],
        [
            'api' => 'GET /v1/users/{id}/permissions-preview',
            'capability_codes' => [
                'iam.user.read',
            ],
        ],
        [
            'api' => 'GET /v1/users/{id}/role-bindings',
            'capability_codes' => [
                'iam.user.read',
            ],
        ],
        [
            'api' => 'GET /v1/workflow/templates',
            'capability_codes' => [
                'workflow.case.read',
            ],
        ],
        [
            'api' => 'PATCH /v1/departments/{id}',
            'capability_codes' => [
                'org.unit.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/employees/{employmentId}/certificates/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/employees/{employmentId}/change_requests/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/employees/{employmentId}/contacts/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/employees/{employmentId}/education/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/employees/{employmentId}/experiences/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/onboarding-tasks/{id}',
            'capability_codes' => [
                'lifecycle.checklist.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/positions/{id}',
            'capability_codes' => [
                'org.position.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/recruitment/candidates/{id}/stage',
            'capability_codes' => [
                'recruitment.candidate.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/recruitment/requisitions/{id}',
            'capability_codes' => [
                'recruitment.requisition.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/reporting/subscriptions/{subscriptionId}',
            'capability_codes' => [
                'reporting.subscription.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/roles/{id}',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/system/company-profile',
            'capability_codes' => [
                'system.settings.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/system/dictionaries/{id}',
            'capability_codes' => [
                'system.dictionary.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/system/menus/{page_code}',
            'capability_codes' => [
                'iam.menu.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/system/pages/{pageCode}',
            'capability_codes' => [
                'iam.page.update',
            ],
        ],
        [
            'api' => 'PATCH /v1/system/permissions/{code}',
            'capability_codes' => [
                'iam.permission.update',
            ],
        ],
        [
            'api' => 'PATCH /v1/time/leave/types/{id}',
            'capability_codes' => [
                'time.leave.type.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/time/shifts/{id}',
            'capability_codes' => [
                'time.shift.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/training/courses/{id}',
            'capability_codes' => [
                'training.course.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/training/programs/{id}',
            'capability_codes' => [
                'training.program.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/training/sessions/{id}',
            'capability_codes' => [
                'training.session.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/users/{id}',
            'capability_codes' => [
                'iam.user.manage',
            ],
        ],
        [
            'api' => 'POST /v1/audit/events/export',
            'capability_codes' => [
                'iam.audit.read',
            ],
        ],
        [
            'api' => 'POST /v1/auth/break-glass',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/break-glass/{id}/revoke',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/logout',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/logout-all',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/mfa/step-up',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/mfa/totp/confirm',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/mfa/totp/disable',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/mfa/totp/enroll',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/password',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/webauthn/assert/options',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/webauthn/register/options',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/benefits/enrollments',
            'capability_codes' => [
                'benefit.manage',
            ],
        ],
        [
            'api' => 'POST /v1/benefits/plans',
            'capability_codes' => [
                'benefit.manage',
            ],
        ],
        [
            'api' => 'POST /v1/benefits/transactions',
            'capability_codes' => [
                'benefit.manage',
            ],
        ],
        [
            'api' => 'POST /v1/benefits/transactions/{id}/reverse',
            'capability_codes' => [
                'benefit.manage',
            ],
        ],
        [
            'api' => 'POST /v1/cases',
            'capability_codes' => [
                'workflow.case.create',
            ],
        ],
        [
            'api' => 'POST /v1/cases/{caseId}/decisions',
            'capability_codes' => [
                'workflow.case.decide',
            ],
        ],
        [
            'api' => 'POST /v1/cases/{id}/submit',
            'capability_codes' => [
                'workflow.case.create',
            ],
        ],
        [
            'api' => 'POST /v1/cases/{id}/withdraw',
            'capability_codes' => [
                'workflow.case.create',
            ],
        ],
        [
            'api' => 'POST /v1/contract-templates',
            'capability_codes' => [
                'people.contract.template.manage',
            ],
        ],
        [
            'api' => 'POST /v1/contract-templates/{id}/publish',
            'capability_codes' => [
                'people.contract.template.manage',
            ],
        ],
        [
            'api' => 'POST /v1/delegations',
            'capability_codes' => [
                'workflow.case.decide',
            ],
        ],
        [
            'api' => 'POST /v1/departments',
            'capability_codes' => [
                'org.unit.manage',
            ],
        ],
        [
            'api' => 'POST /v1/departments/{id}/members',
            'capability_codes' => [
                'org.unit.manage',
            ],
        ],
        [
            'api' => 'POST /v1/effects/{id}/retry',
            'capability_codes' => [
                'workflow.case.admin',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employment_id}/restore',
            'capability_codes' => [
                'people.employee.restore',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employmentId}/certificates',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employmentId}/change_requests',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employmentId}/change_requests/{id}/submit',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employmentId}/contacts',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employmentId}/education',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employmentId}/experiences',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/onboard',
            'capability_codes' => [
                'people.employee.manage',
                'lifecycle.onboarding.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employment-contracts/{id}/activate',
            'capability_codes' => [
                'people.contract.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employment-contracts/{id}/amendments',
            'capability_codes' => [
                'people.contract.amend',
            ],
        ],
        [
            'api' => 'POST /v1/employment-contracts/{id}/restore',
            'capability_codes' => [
                'people.contract.restore',
            ],
        ],
        [
            'api' => 'POST /v1/employment-contracts/{id}/terminate',
            'capability_codes' => [
                'people.contract.terminate',
            ],
        ],
        [
            'api' => 'POST /v1/employments',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employments/{employment_id}/assignments',
            'capability_codes' => [
                'people.assignment.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employments/{employment_id}/document-files',
            'capability_codes' => [
                'people.document.read',
            ],
        ],
        [
            'api' => 'POST /v1/employments/{employment_id}/documents',
            'capability_codes' => [
                'people.contract.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employments/{employment_id}/terms',
            'capability_codes' => [
                'people.contract.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employments/{employment_id}/transfer',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employments/{employmentId}/contracts',
            'capability_codes' => [
                'people.contract.manage',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notice-templates',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices/{notice}/acknowledge',
            'capability_codes' => [
                'engagement.notice.read',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices/{notice}/archive',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices/{notice}/decision',
            'capability_codes' => [
                'engagement.notice.publish',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices/{notice}/publish',
            'capability_codes' => [
                'engagement.notice.publish',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices/{notice}/remind',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices/{notice}/restore',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices/{notice}/retract',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices/{notice}/submit',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices/audience-preview',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notifications/{notification}/read',
            'capability_codes' => [
                'notification.read',
            ],
        ],
        [
            'api' => 'POST /v1/imports/jobs',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'POST /v1/imports/jobs/{id}/commit',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'POST /v1/imports/jobs/{id}/retry-failed',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'POST /v1/imports/jobs/{id}/validate',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'POST /v1/leave/requests',
            'capability_codes' => [
                'time.leave.request',
            ],
        ],
        [
            'api' => 'POST /v1/leave/requests/{caseId}/cancel',
            'capability_codes' => [
                'time.leave.request.cancel',
            ],
        ],
        [
            'api' => 'POST /v1/lifecycle/contract-renewals',
            'capability_codes' => [
                'lifecycle.contract.manage',
            ],
        ],
        [
            'api' => 'POST /v1/lifecycle/offboardings',
            'capability_codes' => [
                'lifecycle.offboard.manage',
            ],
        ],
        [
            'api' => 'POST /v1/lifecycle/onboarding',
            'capability_codes' => [
                'lifecycle.onboarding.manage',
            ],
        ],
        [
            'api' => 'POST /v1/lifecycle/probation-confirmations',
            'capability_codes' => [
                'lifecycle.probation.manage',
            ],
        ],
        [
            'api' => 'POST /v1/lifecycle/rehires',
            'capability_codes' => [
                'lifecycle.rehire.manage',
            ],
        ],
        [
            'api' => 'POST /v1/lifecycle/salary-changes',
            'capability_codes' => [
                'lifecycle.terms.manage',
            ],
        ],
        [
            'api' => 'POST /v1/lifecycle/secondments',
            'capability_codes' => [
                'lifecycle.secondment.manage',
            ],
        ],
        [
            'api' => 'POST /v1/lifecycle/transfers',
            'capability_codes' => [
                'lifecycle.transfer.manage',
            ],
        ],
        [
            'api' => 'POST /v1/notification-templates',
            'capability_codes' => [
                'notification.template.manage',
            ],
        ],
        [
            'api' => 'POST /v1/notifications/deliveries/{id}/retry',
            'capability_codes' => [
                'notification.delivery.manage',
            ],
        ],
        [
            'api' => 'POST /v1/notifications/dispatch',
            'capability_codes' => [
                'notification.delivery.manage',
            ],
        ],
        [
            'api' => 'POST /v1/org-units',
            'capability_codes' => [
                'org.unit.manage',
            ],
        ],
        [
            'api' => 'POST /v1/org-units/{id}/move',
            'capability_codes' => [
                'org.unit.manage',
            ],
        ],
        [
            'api' => 'POST /v1/overtime/records/{recordId}/settlements',
            'capability_codes' => [
                'time.overtime.settle',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/adjustments',
            'capability_codes' => [
                'payroll.salary-adjustment.manage',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/employee-plans',
            'capability_codes' => [
                'payroll.compensation.manage',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/items',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/items/{id}/retire',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/items/{id}/versions',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/rules/{id}/publish',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/rules/{id}/retire',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/approve',
            'capability_codes' => [
                'payroll.run.approve',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/calculate',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/cancel',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/close',
            'capability_codes' => [
                'payroll.run.close',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/corrections',
            'capability_codes' => [
                'payroll.run.correct',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/corrections/void',
            'capability_codes' => [
                'payroll.run.correct',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/lock-inputs',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/mark-paid',
            'capability_codes' => [
                'payroll.run.close',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/members',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/publish',
            'capability_codes' => [
                'payroll.run.publish',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/reopen',
            'capability_codes' => [
                'payroll.run.reopen',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/runs/{id}/review',
            'capability_codes' => [
                'payroll.run.review',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/scheme-items/{id}/rules',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/schemes',
            'capability_codes' => [
                'payroll.run.prepare',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/statutory-parameters',
            'capability_codes' => [
                'payroll.parameters.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/bonus-mappings',
            'capability_codes' => [
                'performance.result.publish',
            ],
        ],
        [
            'api' => 'POST /v1/performance/bonus-mappings/{id}/approve',
            'capability_codes' => [
                'performance.result.publish',
            ],
        ],
        [
            'api' => 'POST /v1/performance/cycles',
            'capability_codes' => [
                'performance.cycle.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/cycles/{id}/publish',
            'capability_codes' => [
                'performance.result.publish',
            ],
        ],
        [
            'api' => 'POST /v1/performance/feedback',
            'capability_codes' => [
                'performance.feedback.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/goals',
            'capability_codes' => [
                'performance.goal.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/indicators',
            'capability_codes' => [
                'performance.indicator.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/reviews',
            'capability_codes' => [
                'performance.review.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/reviews/{id}/appeals',
            'capability_codes' => [
                'performance.appeal.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/reviews/{id}/calibration',
            'capability_codes' => [
                'performance.calibration.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/reviews/{id}/submit',
            'capability_codes' => [
                'performance.review.submit',
            ],
        ],
        [
            'api' => 'POST /v1/performance/templates',
            'capability_codes' => [
                'performance.cycle.manage',
            ],
        ],
        [
            'api' => 'POST /v1/persons',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/positions',
            'capability_codes' => [
                'org.position.manage',
            ],
        ],
        [
            'api' => 'POST /v1/positions/{id}/requirements',
            'capability_codes' => [
                'org.position.qualification.manage',
            ],
        ],
        [
            'api' => 'POST /v1/positions/grades',
            'capability_codes' => [
                'org.position.grade.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates',
            'capability_codes' => [
                'recruitment.candidate.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates/{id}/applications',
            'capability_codes' => [
                'recruitment.candidate.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates/{id}/communications',
            'capability_codes' => [
                'recruitment.communication.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates/{id}/convert',
            'capability_codes' => [
                'recruitment.candidate.convert',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates/{id}/evaluations',
            'capability_codes' => [
                'recruitment.evaluation.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates/{id}/interviews',
            'capability_codes' => [
                'recruitment.interview.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates/{id}/talent-pool',
            'capability_codes' => [
                'recruitment.talent-pool.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates/imports',
            'capability_codes' => [
                'recruitment.candidate.import',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/offers',
            'capability_codes' => [
                'recruitment.offer.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/offers/{id}/accept',
            'capability_codes' => [
                'recruitment.offer.accept',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/requisitions',
            'capability_codes' => [
                'recruitment.requisition.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/requisitions/{id}/close',
            'capability_codes' => [
                'recruitment.requisition.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/requisitions/{id}/openings',
            'capability_codes' => [
                'recruitment.requisition.manage',
            ],
        ],
        [
            'api' => 'POST /v1/reporting/definitions',
            'capability_codes' => [
                'reporting.definition.manage',
            ],
        ],
        [
            'api' => 'POST /v1/reporting/exports',
            'capability_codes' => [
                'reporting.export',
            ],
        ],
        [
            'api' => 'POST /v1/reporting/run',
            'capability_codes' => [
                'reporting.report.read',
            ],
        ],
        [
            'api' => 'POST /v1/reporting/subscriptions',
            'capability_codes' => [
                'reporting.subscription.manage',
            ],
        ],
        [
            'api' => 'POST /v1/roles',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'POST /v1/roles/{id}/activate',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'POST /v1/roles/{id}/copy',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'POST /v1/roles/{id}/disable',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'POST /v1/roles/{id}/member-changes',
            'capability_codes' => [
                'iam.user.assign-roles',
            ],
        ],
        [
            'api' => 'POST /v1/system/authorization/preview-change',
            'capability_codes' => [
                'iam.permission.read',
            ],
        ],
        [
            'api' => 'POST /v1/system/calendars/publish',
            'capability_codes' => [
                'time.calendar.manage',
            ],
        ],
        [
            'api' => 'POST /v1/system/dictionaries',
            'capability_codes' => [
                'system.dictionary.manage',
            ],
        ],
        [
            'api' => 'POST /v1/system/menus',
            'capability_codes' => [
                'iam.menu.manage',
            ],
        ],
        [
            'api' => 'POST /v1/system/pages',
            'capability_codes' => [
                'iam.page.create',
            ],
        ],
        [
            'api' => 'POST /v1/system/pages/{pageCode}/disable',
            'capability_codes' => [
                'iam.page.disable',
            ],
        ],
        [
            'api' => 'POST /v1/system/pages/{pageCode}/publish',
            'capability_codes' => [
                'iam.page.publish',
            ],
        ],
        [
            'api' => 'POST /v1/system/pages/sync',
            'capability_codes' => [
                'iam.page.sync',
            ],
        ],
        [
            'api' => 'POST /v1/system/permissions',
            'capability_codes' => [
                'iam.permission.create',
            ],
        ],
        [
            'api' => 'POST /v1/system/permissions/{code}/activate',
            'capability_codes' => [
                'iam.permission.activate',
            ],
        ],
        [
            'api' => 'POST /v1/system/permissions/{code}/retire',
            'capability_codes' => [
                'iam.permission.retire',
            ],
        ],
        [
            'api' => 'POST /v1/time/attendance/closings',
            'capability_codes' => [
                'time.attendance.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/attendance/closings/{id}/reopen',
            'capability_codes' => [
                'time.attendance.reopen',
            ],
        ],
        [
            'api' => 'POST /v1/time/attendance/corrections',
            'capability_codes' => [
                'time.attendance.correct.request',
            ],
        ],
        [
            'api' => 'POST /v1/time/attendance/recalculate',
            'capability_codes' => [
                'time.attendance.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/attendance/rules',
            'capability_codes' => [
                'time.attendance.rule.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/leave/policies',
            'capability_codes' => [
                'time.leave.policy.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/leave/policies/{id}/retire',
            'capability_codes' => [
                'time.leave.policy.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/leave/preview',
            'capability_codes' => [
                'time.leave.read',
            ],
        ],
        [
            'api' => 'POST /v1/time/leave/requests',
            'capability_codes' => [
                'time.leave.request',
            ],
        ],
        [
            'api' => 'POST /v1/time/leave/requests/{caseId}/cancel',
            'capability_codes' => [
                'time.leave.request.cancel',
            ],
        ],
        [
            'api' => 'POST /v1/time/leave/requests/{caseId}/revoke',
            'capability_codes' => [
                'time.leave.admin',
            ],
        ],
        [
            'api' => 'POST /v1/time/leave/requests/on-behalf',
            'capability_codes' => [
                'time.leave.request.on-behalf',
            ],
        ],
        [
            'api' => 'POST /v1/time/leave/types',
            'capability_codes' => [
                'time.leave.type.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/overtime/policies',
            'capability_codes' => [
                'time.overtime.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/overtime/policies/{id}/retire',
            'capability_codes' => [
                'time.overtime.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/overtime/requests',
            'capability_codes' => [
                'time.overtime.request',
            ],
        ],
        [
            'api' => 'POST /v1/time/overtime/requests/{id}/approve',
            'capability_codes' => [
                'time.overtime.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/overtime/requests/{id}/confirm',
            'capability_codes' => [
                'time.overtime.confirm',
            ],
        ],
        [
            'api' => 'POST /v1/time/punches/import',
            'capability_codes' => [
                'time.punch.import',
            ],
        ],
        [
            'api' => 'POST /v1/time/shift-schedules',
            'capability_codes' => [
                'time.shift.schedule.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/shifts',
            'capability_codes' => [
                'time.shift.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/shifts/{id}/disable',
            'capability_codes' => [
                'time.shift.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/courses',
            'capability_codes' => [
                'training.course.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/enrollments',
            'capability_codes' => [
                'training.enrollment.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/enrollments/{id}/cancel',
            'capability_codes' => [
                'training.enrollment.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/enrollments/{id}/complete',
            'capability_codes' => [
                'training.completion.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/exams',
            'capability_codes' => [
                'training.exam.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/exams/{id}/attempts',
            'capability_codes' => [
                'training.exam.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/exams/{id}/publish',
            'capability_codes' => [
                'training.exam.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/feedback',
            'capability_codes' => [
                'training.feedback.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/plans',
            'capability_codes' => [
                'training.plan.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/programs',
            'capability_codes' => [
                'training.program.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/sessions',
            'capability_codes' => [
                'training.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/sessions/{id}/checkins',
            'capability_codes' => [
                'training.checkin.manage',
            ],
        ],
        [
            'api' => 'POST /v1/travel/expenses',
            'capability_codes' => [
                'time.travel.expense.manage',
            ],
        ],
        [
            'api' => 'POST /v1/travel/policies',
            'capability_codes' => [
                'time.travel.policy.manage',
            ],
        ],
        [
            'api' => 'POST /v1/travel/requests',
            'capability_codes' => [
                'time.travel.request',
            ],
        ],
        [
            'api' => 'POST /v1/travel/requests/{id}/approve',
            'capability_codes' => [
                'time.travel.approve',
            ],
        ],
        [
            'api' => 'POST /v1/travel/requests/{id}/cancel',
            'capability_codes' => [
                'time.travel.request',
            ],
        ],
        [
            'api' => 'POST /v1/travel/requests/{id}/change',
            'capability_codes' => [
                'time.travel.request',
            ],
        ],
        [
            'api' => 'POST /v1/users',
            'capability_codes' => [
                'iam.user.manage',
            ],
        ],
        [
            'api' => 'POST /v1/users/{id}/bindings',
            'capability_codes' => [
                'iam.binding.manage',
            ],
        ],
        [
            'api' => 'POST /v1/users/{id}/disable',
            'capability_codes' => [
                'iam.user.disable',
            ],
        ],
        [
            'api' => 'POST /v1/users/{id}/enable',
            'capability_codes' => [
                'iam.user.update',
            ],
        ],
        [
            'api' => 'POST /v1/users/{id}/reset-password',
            'capability_codes' => [
                'iam.user.reset-password',
            ],
        ],
        [
            'api' => 'POST /v1/users/{id}/revoke-sessions',
            'capability_codes' => [
                'iam.user.revoke-session',
            ],
        ],
        [
            'api' => 'POST /v1/users/{id}/roles',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'POST /v1/workflow/templates',
            'capability_codes' => [
                'workflow.case.admin',
            ],
        ],
        [
            'api' => 'PUT /v1/platform/features/{flag}',
            'capability_codes' => [
                'platform.feature.manage',
            ],
        ],
        [
            'api' => 'PUT /v1/roles/{id}/authorization',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'PUT /v1/roles/{id}/capabilities',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'PUT /v1/roles/{id}/pages',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'PUT /v1/system/data-scopes/{id}',
            'capability_codes' => [
                'iam.scope.manage',
            ],
        ],
        [
            'api' => 'PUT /v1/system/field-policies/{field_key}',
            'capability_codes' => [
                'iam.field.manage',
            ],
        ],
        [
            'api' => 'PUT /v1/system/pages/{pageCode}/permissions',
            'capability_codes' => [
                'iam.page.bind-permission',
            ],
        ],
        [
            'api' => 'PUT /v1/system/parameters',
            'capability_codes' => [
                'system.parameter.manage',
            ],
        ],
        [
            'api' => 'PUT /v1/users/{id}/role-bindings',
            'capability_codes' => [
                'iam.user.assign-roles',
            ],
        ],
    ],
    'service_apis' => [
        [
            'api' => 'DELETE /v1/bindings/{id}',
            'capability_codes' => [
                'iam.binding.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/delegations/{id}',
            'capability_codes' => [
                'workflow.case.decide',
            ],
        ],
        [
            'api' => 'DELETE /v1/documents/{document_id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/employment-contracts/{id}',
            'capability_codes' => [
                'people.contract.delete',
            ],
        ],
        [
            'api' => 'DELETE /v1/reporting/subscriptions/{subscriptionId}',
            'capability_codes' => [
                'reporting.subscription.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/system/menus/{page_code}',
            'capability_codes' => [
                'iam.menu.manage',
            ],
        ],
        [
            'api' => 'DELETE /v1/system/permissions/{code}',
            'capability_codes' => [
                'iam.permission.retire',
            ],
        ],
        [
            'api' => 'DELETE /v1/users/{id}/roles/{roleCode}',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'GET /v1/access-review',
            'capability_codes' => [
                'iam.audit.read',
            ],
        ],
        [
            'api' => 'GET /v1/auth/csrf',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'GET /v1/auth/events',
            'capability_codes' => [
                'iam.audit.read',
            ],
        ],
        [
            'api' => 'GET /v1/contract-templates',
            'capability_codes' => [
                'people.contract.read',
            ],
        ],
        [
            'api' => 'GET /v1/departments',
            'capability_codes' => [
                'org.unit.read',
            ],
        ],
        [
            'api' => 'GET /v1/departments/{id}/members',
            'capability_codes' => [
                'org.unit.read',
            ],
        ],
        [
            'api' => 'GET /v1/departments/staffing',
            'capability_codes' => [
                'org.unit.read',
            ],
        ],
        [
            'api' => 'GET /v1/documents/{document_id}/content',
            'capability_codes' => [
                'people.document.download',
            ],
        ],
        [
            'api' => 'GET /v1/documents/{document_id}/download',
            'capability_codes' => [
                'people.document.download',
            ],
        ],
        [
            'api' => 'GET /v1/documents/{document_id}/signed-download',
            'capability_codes' => [
                'people.document.download',
            ],
        ],
        [
            'api' => 'GET /v1/employee-imports',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employment_id}/onboarding-checklist',
            'capability_codes' => [
                'lifecycle.case.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employmentId}/certificates',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employmentId}/change_requests',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employmentId}/contacts',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employmentId}/education',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/{employmentId}/experiences',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employees/export',
            'capability_codes' => [
                'people.employee.export',
            ],
        ],
        [
            'api' => 'GET /v1/employment-contracts/{id}/amendments',
            'capability_codes' => [
                'people.contract.read',
            ],
        ],
        [
            'api' => 'GET /v1/employments/{employment_id}/timeline',
            'capability_codes' => [
                'people.employee.read',
            ],
        ],
        [
            'api' => 'GET /v1/employments/{employmentId}/contract-versions',
            'capability_codes' => [
                'people.contract.read',
            ],
        ],
        [
            'api' => 'GET /v1/employments/contracts',
            'capability_codes' => [
                'people.contract.read',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notice-templates',
            'capability_codes' => [
                'engagement.notice.read',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notices/{notice}',
            'capability_codes' => [
                'engagement.notice.read',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notices/{notice}/audience',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notices/{notice}/reads/export',
            'capability_codes' => [
                'engagement.notice.export',
            ],
        ],
        [
            'api' => 'GET /v1/engagement/notices/archive',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'GET /v1/imports/jobs/{id}',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'GET /v1/imports/jobs/{id}/errors',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'GET /v1/imports/jobs/{id}/errors.csv',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'GET /v1/imports/types',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'GET /v1/imports/types/{type}/template',
            'capability_codes' => [
                'platform.import.job.manage',
            ],
        ],
        [
            'api' => 'GET /v1/leave/balances/{employment_id}',
            'capability_codes' => [
                'time.leave.read',
            ],
        ],
        [
            'api' => 'GET /v1/leave/ledger/{employment_id}',
            'capability_codes' => [
                'time.leave.ledger.read',
            ],
        ],
        [
            'api' => 'GET /v1/lifecycle/cases',
            'capability_codes' => [
                'lifecycle.case.read',
            ],
        ],
        [
            'api' => 'GET /v1/lifecycle/secondments',
            'capability_codes' => [
                'lifecycle.secondment.manage',
            ],
        ],
        [
            'api' => 'GET /v1/me/capabilities',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'GET /v1/notification-templates',
            'capability_codes' => [
                'notification.template.manage',
            ],
        ],
        [
            'api' => 'GET /v1/notifications/deliveries',
            'capability_codes' => [
                'notification.delivery.manage',
            ],
        ],
        [
            'api' => 'GET /v1/org-units/{id}/impact',
            'capability_codes' => [
                'org.unit.manage',
            ],
        ],
        [
            'api' => 'GET /v1/pages/catalog',
            'capability_codes' => [
                'iam.page.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/adjustments',
            'capability_codes' => [
                'payroll.compensation.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/employee-plans',
            'capability_codes' => [
                'payroll.compensation.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/items',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/payslips/{id}',
            'capability_codes' => [
                'payroll.payslip.read.self',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/runs/{id}/inputs',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/runs/{id}/reconciliation',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/schemes',
            'capability_codes' => [
                'payroll.run.read',
            ],
        ],
        [
            'api' => 'GET /v1/payroll/statutory-parameters',
            'capability_codes' => [
                'payroll.parameters.read',
            ],
        ],
        [
            'api' => 'GET /v1/performance/calibration',
            'capability_codes' => [
                'performance.calibration.manage',
            ],
        ],
        [
            'api' => 'GET /v1/performance/feedback',
            'capability_codes' => [
                'performance.feedback.manage',
            ],
        ],
        [
            'api' => 'GET /v1/performance/goals',
            'capability_codes' => [
                'performance.goal.manage',
            ],
        ],
        [
            'api' => 'GET /v1/performance/indicators',
            'capability_codes' => [
                'performance.indicator.manage',
            ],
        ],
        [
            'api' => 'GET /v1/performance/reports',
            'capability_codes' => [
                'performance.report.read',
            ],
        ],
        [
            'api' => 'GET /v1/performance/results',
            'capability_codes' => [
                'performance.result.publish',
            ],
        ],
        [
            'api' => 'GET /v1/performance/reviews',
            'capability_codes' => [
                'performance.review.manage',
            ],
        ],
        [
            'api' => 'GET /v1/performance/templates',
            'capability_codes' => [
                'performance.cycle.read',
            ],
        ],
        [
            'api' => 'GET /v1/positions/{id}',
            'capability_codes' => [
                'org.position.read',
            ],
        ],
        [
            'api' => 'GET /v1/positions/{id}/requirements',
            'capability_codes' => [
                'org.position.qualification.manage',
            ],
        ],
        [
            'api' => 'GET /v1/positions/{id}/staff',
            'capability_codes' => [
                'org.position.staff.read',
            ],
        ],
        [
            'api' => 'GET /v1/positions/grades',
            'capability_codes' => [
                'org.position.grade.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/candidates/{id}/communications',
            'capability_codes' => [
                'recruitment.communication.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/candidates/{id}/evaluations',
            'capability_codes' => [
                'recruitment.evaluation.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/candidates/{id}/interviews',
            'capability_codes' => [
                'recruitment.interview.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/candidates/{id}/talent-pool',
            'capability_codes' => [
                'recruitment.talent-pool.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/offers',
            'capability_codes' => [
                'recruitment.offer.manage',
            ],
        ],
        [
            'api' => 'GET /v1/recruitment/requisitions/{id}/openings',
            'capability_codes' => [
                'recruitment.requisition.read',
            ],
        ],
        [
            'api' => 'GET /v1/reporting/dashboard/metrics/{metric}',
            'capability_codes' => [
                'reporting.dashboard.read',
            ],
        ],
        [
            'api' => 'GET /v1/reporting/exports',
            'capability_codes' => [
                'reporting.export.read',
            ],
        ],
        [
            'api' => 'GET /v1/reporting/exports/{jobId}/download',
            'capability_codes' => [
                'reporting.export',
            ],
        ],
        [
            'api' => 'GET /v1/reporting/subscriptions',
            'capability_codes' => [
                'reporting.subscription.manage',
            ],
        ],
        [
            'api' => 'GET /v1/roles/{id}/authorization',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'GET /v1/system/data-scopes',
            'capability_codes' => [
                'iam.scope.manage',
            ],
        ],
        [
            'api' => 'GET /v1/system/field-policies',
            'capability_codes' => [
                'iam.field.manage',
            ],
        ],
        [
            'api' => 'GET /v1/system/menus',
            'capability_codes' => [
                'iam.menu.manage',
            ],
        ],
        [
            'api' => 'GET /v1/time/attendance/{employment_id}',
            'capability_codes' => [
                'time.attendance.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/attendance/closings',
            'capability_codes' => [
                'time.attendance.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/attendance/devices',
            'capability_codes' => [
                'time.attendance.device.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/attendance/rules',
            'capability_codes' => [
                'time.attendance.rule.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/leave/ledger',
            'capability_codes' => [
                'time.leave.ledger.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/shift-schedules',
            'capability_codes' => [
                'time.shift.schedule.read',
            ],
        ],
        [
            'api' => 'GET /v1/time/shifts',
            'capability_codes' => [
                'time.shift.read',
            ],
        ],
        [
            'api' => 'GET /v1/training/checkins',
            'capability_codes' => [
                'training.checkin.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/courses',
            'capability_codes' => [
                'training.course.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/enrollments',
            'capability_codes' => [
                'training.enrollment.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/exams',
            'capability_codes' => [
                'training.exam.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/feedback',
            'capability_codes' => [
                'training.feedback.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/plans',
            'capability_codes' => [
                'training.plan.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/records',
            'capability_codes' => [
                'training.record.read',
            ],
        ],
        [
            'api' => 'GET /v1/training/records/export',
            'capability_codes' => [
                'training.record.read',
            ],
        ],
        [
            'api' => 'GET /v1/training/report',
            'capability_codes' => [
                'training.report.read',
            ],
        ],
        [
            'api' => 'GET /v1/training/reports',
            'capability_codes' => [
                'training.report.read',
            ],
        ],
        [
            'api' => 'GET /v1/training/sessions',
            'capability_codes' => [
                'training.session.manage',
            ],
        ],
        [
            'api' => 'GET /v1/training/sessions/{id}/checkins',
            'capability_codes' => [
                'training.checkin.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/employees/{employmentId}/certificates/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/employees/{employmentId}/change_requests/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/employees/{employmentId}/contacts/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/employees/{employmentId}/education/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/employees/{employmentId}/experiences/{id}',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/reporting/subscriptions/{subscriptionId}',
            'capability_codes' => [
                'reporting.subscription.manage',
            ],
        ],
        [
            'api' => 'PATCH /v1/system/menus/{page_code}',
            'capability_codes' => [
                'iam.menu.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/break-glass',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/break-glass/{id}/revoke',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/logout',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/mfa/step-up',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/webauthn/assert/options',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/auth/webauthn/register/options',
            'capability_codes' => [
                'iam.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/cases',
            'capability_codes' => [
                'workflow.case.create',
            ],
        ],
        [
            'api' => 'POST /v1/cases/{id}/submit',
            'capability_codes' => [
                'workflow.case.create',
            ],
        ],
        [
            'api' => 'POST /v1/contract-templates',
            'capability_codes' => [
                'people.contract.template.manage',
            ],
        ],
        [
            'api' => 'POST /v1/contract-templates/{id}/publish',
            'capability_codes' => [
                'people.contract.template.manage',
            ],
        ],
        [
            'api' => 'POST /v1/delegations',
            'capability_codes' => [
                'workflow.case.decide',
            ],
        ],
        [
            'api' => 'POST /v1/departments/{id}/members',
            'capability_codes' => [
                'org.unit.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employmentId}/certificates',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employmentId}/change_requests',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employmentId}/contacts',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employmentId}/education',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/{employmentId}/experiences',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employees/onboard',
            'capability_codes' => [
                'people.employee.manage',
                'lifecycle.onboarding.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employment-contracts/{id}/restore',
            'capability_codes' => [
                'people.contract.restore',
            ],
        ],
        [
            'api' => 'POST /v1/employments/{employment_id}/document-files',
            'capability_codes' => [
                'people.document.read',
            ],
        ],
        [
            'api' => 'POST /v1/employments/{employment_id}/documents',
            'capability_codes' => [
                'people.contract.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employments/{employment_id}/terms',
            'capability_codes' => [
                'people.contract.manage',
            ],
        ],
        [
            'api' => 'POST /v1/employments/{employment_id}/transfer',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices/{notice}/acknowledge',
            'capability_codes' => [
                'engagement.notice.read',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notices/{notice}/retract',
            'capability_codes' => [
                'engagement.notice.manage',
            ],
        ],
        [
            'api' => 'POST /v1/engagement/notifications/{notification}/read',
            'capability_codes' => [
                'notification.read',
            ],
        ],
        [
            'api' => 'POST /v1/leave/requests',
            'capability_codes' => [
                'time.leave.request',
            ],
        ],
        [
            'api' => 'POST /v1/leave/requests/{caseId}/cancel',
            'capability_codes' => [
                'time.leave.request.cancel',
            ],
        ],
        [
            'api' => 'POST /v1/lifecycle/contract-renewals',
            'capability_codes' => [
                'lifecycle.contract.manage',
            ],
        ],
        [
            'api' => 'POST /v1/lifecycle/rehires',
            'capability_codes' => [
                'lifecycle.rehire.manage',
            ],
        ],
        [
            'api' => 'POST /v1/notification-templates',
            'capability_codes' => [
                'notification.template.manage',
            ],
        ],
        [
            'api' => 'POST /v1/notifications/dispatch',
            'capability_codes' => [
                'notification.delivery.manage',
            ],
        ],
        [
            'api' => 'POST /v1/org-units',
            'capability_codes' => [
                'org.unit.manage',
            ],
        ],
        [
            'api' => 'POST /v1/org-units/{id}/move',
            'capability_codes' => [
                'org.unit.manage',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/adjustments',
            'capability_codes' => [
                'payroll.salary-adjustment.manage',
            ],
        ],
        [
            'api' => 'POST /v1/payroll/statutory-parameters',
            'capability_codes' => [
                'payroll.parameters.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/feedback',
            'capability_codes' => [
                'performance.feedback.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/goals',
            'capability_codes' => [
                'performance.goal.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/indicators',
            'capability_codes' => [
                'performance.indicator.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/reviews',
            'capability_codes' => [
                'performance.review.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/reviews/{id}/calibration',
            'capability_codes' => [
                'performance.calibration.manage',
            ],
        ],
        [
            'api' => 'POST /v1/performance/reviews/{id}/submit',
            'capability_codes' => [
                'performance.review.submit',
            ],
        ],
        [
            'api' => 'POST /v1/performance/templates',
            'capability_codes' => [
                'performance.cycle.manage',
            ],
        ],
        [
            'api' => 'POST /v1/persons',
            'capability_codes' => [
                'people.employee.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates',
            'capability_codes' => [
                'recruitment.candidate.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates/{id}/communications',
            'capability_codes' => [
                'recruitment.communication.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates/{id}/evaluations',
            'capability_codes' => [
                'recruitment.evaluation.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/candidates/{id}/interviews',
            'capability_codes' => [
                'recruitment.interview.manage',
            ],
        ],
        [
            'api' => 'POST /v1/recruitment/requisitions/{id}/openings',
            'capability_codes' => [
                'recruitment.requisition.manage',
            ],
        ],
        [
            'api' => 'POST /v1/reporting/definitions',
            'capability_codes' => [
                'reporting.definition.manage',
            ],
        ],
        [
            'api' => 'POST /v1/reporting/exports',
            'capability_codes' => [
                'reporting.export',
            ],
        ],
        [
            'api' => 'POST /v1/reporting/run',
            'capability_codes' => [
                'reporting.report.read',
            ],
        ],
        [
            'api' => 'POST /v1/reporting/subscriptions',
            'capability_codes' => [
                'reporting.subscription.manage',
            ],
        ],
        [
            'api' => 'POST /v1/system/authorization/preview-change',
            'capability_codes' => [
                'iam.permission.read',
            ],
        ],
        [
            'api' => 'POST /v1/system/dictionaries',
            'capability_codes' => [
                'system.dictionary.manage',
            ],
        ],
        [
            'api' => 'POST /v1/system/menus',
            'capability_codes' => [
                'iam.menu.manage',
            ],
        ],
        [
            'api' => 'POST /v1/time/leave/preview',
            'capability_codes' => [
                'time.leave.read',
            ],
        ],
        [
            'api' => 'POST /v1/time/punches/import',
            'capability_codes' => [
                'time.punch.import',
            ],
        ],
        [
            'api' => 'POST /v1/training/courses',
            'capability_codes' => [
                'training.course.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/enrollments',
            'capability_codes' => [
                'training.enrollment.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/enrollments/{id}/complete',
            'capability_codes' => [
                'training.completion.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/exams',
            'capability_codes' => [
                'training.exam.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/exams/{id}/publish',
            'capability_codes' => [
                'training.exam.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/feedback',
            'capability_codes' => [
                'training.feedback.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/plans',
            'capability_codes' => [
                'training.plan.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/sessions',
            'capability_codes' => [
                'training.session.manage',
            ],
        ],
        [
            'api' => 'POST /v1/training/sessions/{id}/checkins',
            'capability_codes' => [
                'training.checkin.manage',
            ],
        ],
        [
            'api' => 'POST /v1/users/{id}/bindings',
            'capability_codes' => [
                'iam.binding.manage',
            ],
        ],
        [
            'api' => 'POST /v1/users/{id}/roles',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'PUT /v1/roles/{id}/capabilities',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'PUT /v1/roles/{id}/pages',
            'capability_codes' => [
                'iam.role.manage',
            ],
        ],
        [
            'api' => 'PUT /v1/system/data-scopes/{id}',
            'capability_codes' => [
                'iam.scope.manage',
            ],
        ],
        [
            'api' => 'PUT /v1/system/field-policies/{field_key}',
            'capability_codes' => [
                'iam.field.manage',
            ],
        ],
    ],
    'service_actions' => [
        [
            'action_key' => 'activateBreakGlass',
            'capability_code' => 'iam.session.manage',
            'api' => 'POST /v1/auth/break-glass',
            'reason' => 'Internal authentication or delivery flow; POST /v1/auth/break-glass has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 2 Task 9.',
        ],
        [
            'action_key' => 'addDepartmentMember',
            'capability_code' => 'org.unit.manage',
            'api' => 'POST /v1/departments/{id}/members',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/departments/{id}/members has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 5.',
        ],
        [
            'action_key' => 'appendTerms',
            'capability_code' => 'people.contract.manage',
            'api' => 'POST /v1/employments/{employment_id}/terms',
            'reason' => 'No page action is exposed; POST /v1/employments/{employment_id}/terms has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'attachDocument',
            'capability_code' => 'people.contract.manage',
            'api' => 'POST /v1/employments/{employment_id}/documents',
            'reason' => 'No page action is exposed; POST /v1/employments/{employment_id}/documents has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'calibratePerformanceReview',
            'capability_code' => 'performance.calibration.manage',
            'api' => 'POST /v1/performance/reviews/{id}/calibration',
            'reason' => 'No page action is exposed; POST /v1/performance/reviews/{id}/calibration has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 13.',
        ],
        [
            'action_key' => 'createContractTemplate',
            'capability_code' => 'people.contract.template.manage',
            'api' => 'POST /v1/contract-templates',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/contract-templates has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 8.',
        ],
        [
            'action_key' => 'createDictionaryEntry',
            'capability_code' => 'system.dictionary.manage',
            'api' => 'POST /v1/system/dictionaries',
            'reason' => 'No page action is exposed; POST /v1/system/dictionaries has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 17.',
        ],
        [
            'action_key' => 'createEmployeeCertificates',
            'capability_code' => 'people.employee.manage',
            'api' => 'POST /v1/employees/{employmentId}/certificates',
            'reason' => 'No page action is exposed; POST /v1/employees/{employmentId}/certificates has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'createEmployeeChangeRequests',
            'capability_code' => 'people.employee.manage',
            'api' => 'POST /v1/employees/{employmentId}/change_requests',
            'reason' => 'No page action is exposed; POST /v1/employees/{employmentId}/change_requests has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'createEmployeeContacts',
            'capability_code' => 'people.employee.manage',
            'api' => 'POST /v1/employees/{employmentId}/contacts',
            'reason' => 'No page action is exposed; POST /v1/employees/{employmentId}/contacts has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'createEmployeeEducation',
            'capability_code' => 'people.employee.manage',
            'api' => 'POST /v1/employees/{employmentId}/education',
            'reason' => 'No page action is exposed; POST /v1/employees/{employmentId}/education has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'createEmployeeExperiences',
            'capability_code' => 'people.employee.manage',
            'api' => 'POST /v1/employees/{employmentId}/experiences',
            'reason' => 'No page action is exposed; POST /v1/employees/{employmentId}/experiences has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'createMenuOverride',
            'capability_code' => 'iam.menu.manage',
            'api' => 'POST /v1/system/menus',
            'reason' => 'Deprecated compatibility or alias endpoint; POST /v1/system/menus is retired with 410 LEGACY_WRITE_RETIRED; use POST /v1/system/pages.',
        ],
        [
            'action_key' => 'createNotificationTemplate',
            'capability_code' => 'notification.template.manage',
            'api' => 'POST /v1/notification-templates',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/notification-templates has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 16.',
        ],
        [
            'action_key' => 'createOrgUnit',
            'capability_code' => 'org.unit.manage',
            'api' => 'POST /v1/org-units',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/org-units has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 5.',
        ],
        [
            'action_key' => 'createPerformanceFeedback',
            'capability_code' => 'performance.feedback.manage',
            'api' => 'POST /v1/performance/feedback',
            'reason' => 'No page action is exposed; POST /v1/performance/feedback has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 13.',
        ],
        [
            'action_key' => 'createPerformanceGoal',
            'capability_code' => 'performance.goal.manage',
            'api' => 'POST /v1/performance/goals',
            'reason' => 'No page action is exposed; POST /v1/performance/goals has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 13.',
        ],
        [
            'action_key' => 'createPerformanceIndicator',
            'capability_code' => 'performance.indicator.manage',
            'api' => 'POST /v1/performance/indicators',
            'reason' => 'No page action is exposed; POST /v1/performance/indicators has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 13.',
        ],
        [
            'action_key' => 'createPerson',
            'capability_code' => 'people.employee.manage',
            'api' => 'POST /v1/persons',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/persons has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 1.',
        ],
        [
            'action_key' => 'deleteAdminPermissionDraft',
            'capability_code' => 'iam.permission.retire',
            'api' => 'DELETE /v1/system/permissions/{code}',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; Draft permission deletion from the management row action reuses the retire capability; it has no separate PAGE_ACTION key so the explicit service-only disposition remains.',
        ],
        [
            'action_key' => 'deleteDocument',
            'capability_code' => 'people.employee.manage',
            'api' => 'DELETE /v1/documents/{document_id}',
            'reason' => 'No page action is exposed; DELETE /v1/documents/{document_id} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'deleteMenuOverride',
            'capability_code' => 'iam.menu.manage',
            'api' => 'DELETE /v1/system/menus/{page_code}',
            'reason' => 'Deprecated compatibility or alias endpoint; DELETE /v1/system/menus/{page_code} is retired with 410 LEGACY_WRITE_RETIRED; page drafts use DELETE /v1/system/pages/{pageCode}.',
        ],
        [
            'action_key' => 'dispatchNotification',
            'capability_code' => 'notification.delivery.manage',
            'api' => 'POST /v1/notifications/dispatch',
            'reason' => 'Internal authentication or delivery flow; POST /v1/notifications/dispatch has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 16.',
        ],
        [
            'action_key' => 'engagementNoticesAcknowledge',
            'capability_code' => 'engagement.notice.read',
            'api' => 'POST /v1/engagement/notices/{notice}/acknowledge',
            'reason' => 'No page action is exposed; POST /v1/engagement/notices/{notice}/acknowledge has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 16.',
        ],
        [
            'action_key' => 'engagementNoticesRetract',
            'capability_code' => 'engagement.notice.manage',
            'api' => 'POST /v1/engagement/notices/{notice}/retract',
            'reason' => 'No page action is exposed; POST /v1/engagement/notices/{notice}/retract has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 16.',
        ],
        [
            'action_key' => 'engagementNotificationsRead',
            'capability_code' => 'notification.read',
            'api' => 'POST /v1/engagement/notifications/{notification}/read',
            'reason' => 'No page action is exposed; POST /v1/engagement/notifications/{notification}/read has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 16.',
        ],
        [
            'action_key' => 'leaveRequestsCancelAlias',
            'capability_code' => 'time.leave.request.cancel',
            'api' => 'POST /v1/leave/requests/{caseId}/cancel',
            'reason' => 'Deprecated compatibility or alias endpoint; POST /v1/leave/requests/{caseId}/cancel has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 10.',
        ],
        [
            'action_key' => 'leaveRequestsStoreAlias',
            'capability_code' => 'time.leave.request',
            'api' => 'POST /v1/leave/requests',
            'reason' => 'Deprecated compatibility or alias endpoint; POST /v1/leave/requests has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 10.',
        ],
        [
            'action_key' => 'lifecycleContractRenewalStore',
            'capability_code' => 'lifecycle.contract.manage',
            'api' => 'POST /v1/lifecycle/contract-renewals',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/lifecycle/contract-renewals has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 7.',
        ],
        [
            'action_key' => 'lifecycleRehireStore',
            'capability_code' => 'lifecycle.rehire.manage',
            'api' => 'POST /v1/lifecycle/rehires',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/lifecycle/rehires has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 7.',
        ],
        [
            'action_key' => 'logout',
            'capability_code' => 'iam.session.manage',
            'api' => 'POST /v1/auth/logout',
            'reason' => 'Internal authentication or delivery flow; POST /v1/auth/logout has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 2 Task 9.',
        ],
        [
            'action_key' => 'mfaStepUp',
            'capability_code' => 'iam.session.manage',
            'api' => 'POST /v1/auth/mfa/step-up',
            'reason' => 'Internal authentication or delivery flow; POST /v1/auth/mfa/step-up has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 2 Task 9.',
        ],
        [
            'action_key' => 'moveOrgUnit',
            'capability_code' => 'org.unit.manage',
            'api' => 'POST /v1/org-units/{id}/move',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/org-units/{id}/move has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 5.',
        ],
        [
            'action_key' => 'onboardEmployee',
            'capability_code' => 'people.employee.manage,lifecycle.onboarding.manage',
            'api' => 'POST /v1/employees/onboard',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; Onboarding command lands before the employee list workspace exposes the action button.',
        ],
        [
            'action_key' => 'payrollAdjustmentsStore',
            'capability_code' => 'payroll.salary-adjustment.manage',
            'api' => 'POST /v1/payroll/adjustments',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/payroll/adjustments has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 12.',
        ],
        [
            'action_key' => 'payrollv1_payroll_statutory_parameters_post',
            'capability_code' => 'payroll.parameters.manage',
            'api' => 'POST /v1/payroll/statutory-parameters',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/payroll/statutory-parameters has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 12.',
        ],
        [
            'action_key' => 'performanceReviewsStore',
            'capability_code' => 'performance.review.manage',
            'api' => 'POST /v1/performance/reviews',
            'reason' => 'No page action is exposed; POST /v1/performance/reviews has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 13.',
        ],
        [
            'action_key' => 'performanceReviewsSubmit',
            'capability_code' => 'performance.review.submit',
            'api' => 'POST /v1/performance/reviews/{id}/submit',
            'reason' => 'No page action is exposed; POST /v1/performance/reviews/{id}/submit has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 13.',
        ],
        [
            'action_key' => 'previewAuthorizationChange',
            'capability_code' => 'iam.permission.read',
            'api' => 'POST /v1/system/authorization/preview-change',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; Authorization impact preview is a read-only Step 8 service operation and is not a page action.',
        ],
        [
            'action_key' => 'publishContractTemplate',
            'capability_code' => 'people.contract.template.manage',
            'api' => 'POST /v1/contract-templates/{id}/publish',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/contract-templates/{id}/publish has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 8.',
        ],
        [
            'action_key' => 'publishPerformanceTemplate',
            'capability_code' => 'performance.cycle.manage',
            'api' => 'POST /v1/performance/templates',
            'reason' => 'No page action is exposed; POST /v1/performance/templates has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 13.',
        ],
        [
            'action_key' => 'publishRequisitionOpening',
            'capability_code' => 'recruitment.requisition.manage',
            'api' => 'POST /v1/recruitment/requisitions/{id}/openings',
            'reason' => 'No page action is exposed; POST /v1/recruitment/requisitions/{id}/openings has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 14.',
        ],
        [
            'action_key' => 'recruitmentCandidateCommunicationsStore',
            'capability_code' => 'recruitment.communication.manage',
            'api' => 'POST /v1/recruitment/candidates/{id}/communications',
            'reason' => 'No page action is exposed; POST /v1/recruitment/candidates/{id}/communications has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 14.',
        ],
        [
            'action_key' => 'recruitmentCandidateEvaluationsStore',
            'capability_code' => 'recruitment.evaluation.manage',
            'api' => 'POST /v1/recruitment/candidates/{id}/evaluations',
            'reason' => 'No page action is exposed; POST /v1/recruitment/candidates/{id}/evaluations has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 14.',
        ],
        [
            'action_key' => 'recruitmentCandidatesStore',
            'capability_code' => 'recruitment.candidate.manage',
            'api' => 'POST /v1/recruitment/candidates',
            'reason' => 'No page action is exposed; POST /v1/recruitment/candidates has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 14.',
        ],
        [
            'action_key' => 'recruitmentInterviewsStore',
            'capability_code' => 'recruitment.interview.manage',
            'api' => 'POST /v1/recruitment/candidates/{id}/interviews',
            'reason' => 'No page action is exposed; POST /v1/recruitment/candidates/{id}/interviews has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 14.',
        ],
        [
            'action_key' => 'replaceRoleCapabilities',
            'capability_code' => 'iam.role.manage',
            'api' => 'PUT /v1/roles/{id}/capabilities',
            'reason' => 'Deprecated compatibility or alias endpoint; 角色动作授权已折叠到原子授权端点；此兼容写端点不挂独立页面动作。',
        ],
        [
            'action_key' => 'replaceRolePages',
            'capability_code' => 'iam.role.manage',
            'api' => 'PUT /v1/roles/{id}/pages',
            'reason' => 'Deprecated compatibility or alias endpoint; 角色页面授权已折叠到原子授权端点；此兼容写端点不挂独立页面动作。',
        ],
        [
            'action_key' => 'reportingDefinitionsStore',
            'capability_code' => 'reporting.definition.manage',
            'api' => 'POST /v1/reporting/definitions',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/reporting/definitions has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 16.',
        ],
        [
            'action_key' => 'reportingExportsStore',
            'capability_code' => 'reporting.export',
            'api' => 'POST /v1/reporting/exports',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/reporting/exports has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 16.',
        ],
        [
            'action_key' => 'reportingRun',
            'capability_code' => 'reporting.report.read',
            'api' => 'POST /v1/reporting/run',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/reporting/run has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 16.',
        ],
        [
            'action_key' => 'reportingSubscriptionsDelete',
            'capability_code' => 'reporting.subscription.manage',
            'api' => 'DELETE /v1/reporting/subscriptions/{subscriptionId}',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; DELETE /v1/reporting/subscriptions/{subscriptionId} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 16.',
        ],
        [
            'action_key' => 'reportingSubscriptionsStore',
            'capability_code' => 'reporting.subscription.manage',
            'api' => 'POST /v1/reporting/subscriptions',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/reporting/subscriptions has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 16.',
        ],
        [
            'action_key' => 'reportingSubscriptionsUpdate',
            'capability_code' => 'reporting.subscription.manage',
            'api' => 'PATCH /v1/reporting/subscriptions/{subscriptionId}',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; PATCH /v1/reporting/subscriptions/{subscriptionId} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 16.',
        ],
        [
            'action_key' => 'restoreEmploymentContract',
            'capability_code' => 'people.contract.restore',
            'api' => 'POST /v1/employment-contracts/{id}/restore',
            'reason' => 'No page action is exposed; POST /v1/employment-contracts/{id}/restore has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 8.',
        ],
        [
            'action_key' => 'retireBindingDelete',
            'capability_code' => 'iam.binding.manage',
            'api' => 'DELETE /v1/bindings/{id}',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; DELETE /v1/bindings/{id} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 2 Task 6.',
        ],
        [
            'action_key' => 'retireUserBindingCreate',
            'capability_code' => 'iam.binding.manage',
            'api' => 'POST /v1/users/{id}/bindings',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/users/{id}/bindings has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 2 Task 6.',
        ],
        [
            'action_key' => 'retireUserRoleAssignmentWrite',
            'capability_code' => 'iam.role.manage',
            'api' => 'POST /v1/users/{id}/roles',
            'reason' => 'Deprecated compatibility or alias endpoint; Legacy direct role assignment is retired with 410 LEGACY_WRITE_RETIRED; use PUT /v1/users/{id}/role-bindings.',
        ],
        [
            'action_key' => 'retireUserRoleRevocationWrite',
            'capability_code' => 'iam.role.manage',
            'api' => 'DELETE /v1/users/{id}/roles/{roleCode}',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; DELETE /v1/users/{id}/roles/{roleCode} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 2 Task 7.',
        ],
        [
            'action_key' => 'revokeBreakGlass',
            'capability_code' => 'iam.session.manage',
            'api' => 'POST /v1/auth/break-glass/{id}/revoke',
            'reason' => 'Internal authentication or delivery flow; POST /v1/auth/break-glass/{id}/revoke has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 2 Task 9.',
        ],
        [
            'action_key' => 'softDeleteEmploymentContract',
            'capability_code' => 'people.contract.delete',
            'api' => 'DELETE /v1/employment-contracts/{id}',
            'reason' => 'No page action is exposed; DELETE /v1/employment-contracts/{id} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 8.',
        ],
        [
            'action_key' => 'timeLeavePreview',
            'capability_code' => 'time.leave.read',
            'api' => 'POST /v1/time/leave/preview',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/time/leave/preview has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 10.',
        ],
        [
            'action_key' => 'timePunchesImport',
            'capability_code' => 'time.punch.import',
            'api' => 'POST /v1/time/punches/import',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/time/punches/import has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 9.',
        ],
        [
            'action_key' => 'trainingCoursesStore',
            'capability_code' => 'training.course.manage',
            'api' => 'POST /v1/training/courses',
            'reason' => 'No page action is exposed; POST /v1/training/courses has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 15.',
        ],
        [
            'action_key' => 'trainingEnrollmentsComplete',
            'capability_code' => 'training.completion.manage',
            'api' => 'POST /v1/training/enrollments/{id}/complete',
            'reason' => 'No page action is exposed; POST /v1/training/enrollments/{id}/complete has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 15.',
        ],
        [
            'action_key' => 'trainingEnrollmentsStore',
            'capability_code' => 'training.enrollment.manage',
            'api' => 'POST /v1/training/enrollments',
            'reason' => 'No page action is exposed; POST /v1/training/enrollments has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 15.',
        ],
        [
            'action_key' => 'trainingExamsPublish',
            'capability_code' => 'training.exam.manage',
            'api' => 'POST /v1/training/exams/{id}/publish',
            'reason' => 'No page action is exposed; POST /v1/training/exams/{id}/publish has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 15.',
        ],
        [
            'action_key' => 'trainingExamsStore',
            'capability_code' => 'training.exam.manage',
            'api' => 'POST /v1/training/exams',
            'reason' => 'No page action is exposed; POST /v1/training/exams has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 15.',
        ],
        [
            'action_key' => 'trainingFeedbackStore',
            'capability_code' => 'training.feedback.manage',
            'api' => 'POST /v1/training/feedback',
            'reason' => 'No page action is exposed; POST /v1/training/feedback has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 15.',
        ],
        [
            'action_key' => 'trainingPlansStore',
            'capability_code' => 'training.plan.manage',
            'api' => 'POST /v1/training/plans',
            'reason' => 'No page action is exposed; POST /v1/training/plans has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 15.',
        ],
        [
            'action_key' => 'trainingSessionCheckinsStore',
            'capability_code' => 'training.checkin.manage',
            'api' => 'POST /v1/training/sessions/{id}/checkins',
            'reason' => 'No page action is exposed; POST /v1/training/sessions/{id}/checkins has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 15.',
        ],
        [
            'action_key' => 'trainingSessionsStore',
            'capability_code' => 'training.session.manage',
            'api' => 'POST /v1/training/sessions',
            'reason' => 'No page action is exposed; POST /v1/training/sessions has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 15.',
        ],
        [
            'action_key' => 'transferEmploymentLegalEntity',
            'capability_code' => 'people.employee.manage',
            'api' => 'POST /v1/employments/{employment_id}/transfer',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/employments/{employment_id}/transfer has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 7.',
        ],
        [
            'action_key' => 'updateDataScopePolicy',
            'capability_code' => 'iam.scope.manage',
            'api' => 'PUT /v1/system/data-scopes/{id}',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; 全局数据范围模板由角色工作台的“数据范围”页签承载，旧独立页面已删除。',
        ],
        [
            'action_key' => 'updateEmployeeCertificates',
            'capability_code' => 'people.employee.manage',
            'api' => 'PATCH /v1/employees/{employmentId}/certificates/{id}',
            'reason' => 'No page action is exposed; PATCH /v1/employees/{employmentId}/certificates/{id} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'updateEmployeeChangeRequests',
            'capability_code' => 'people.employee.manage',
            'api' => 'PATCH /v1/employees/{employmentId}/change_requests/{id}',
            'reason' => 'No page action is exposed; PATCH /v1/employees/{employmentId}/change_requests/{id} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'updateEmployeeContacts',
            'capability_code' => 'people.employee.manage',
            'api' => 'PATCH /v1/employees/{employmentId}/contacts/{id}',
            'reason' => 'No page action is exposed; PATCH /v1/employees/{employmentId}/contacts/{id} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'updateEmployeeEducation',
            'capability_code' => 'people.employee.manage',
            'api' => 'PATCH /v1/employees/{employmentId}/education/{id}',
            'reason' => 'No page action is exposed; PATCH /v1/employees/{employmentId}/education/{id} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'updateEmployeeExperiences',
            'capability_code' => 'people.employee.manage',
            'api' => 'PATCH /v1/employees/{employmentId}/experiences/{id}',
            'reason' => 'No page action is exposed; PATCH /v1/employees/{employmentId}/experiences/{id} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'updateFieldPolicy',
            'capability_code' => 'iam.field.manage',
            'api' => 'PUT /v1/system/field-policies/{field_key}',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; 全局字段上限由角色工作台的“字段权限”页签承载，旧独立页面已删除。',
        ],
        [
            'action_key' => 'updateMenuOverride',
            'capability_code' => 'iam.menu.manage',
            'api' => 'PATCH /v1/system/menus/{page_code}',
            'reason' => 'Deprecated compatibility or alias endpoint; PATCH /v1/system/menus/{page_code} is retired with 410 LEGACY_WRITE_RETIRED; use PATCH /v1/system/pages/{pageCode}.',
        ],
        [
            'action_key' => 'uploadEmploymentDocumentFile',
            'capability_code' => 'people.document.read',
            'api' => 'POST /v1/employments/{employment_id}/document-files',
            'reason' => 'No page action is exposed; POST /v1/employments/{employment_id}/document-files has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 4.',
        ],
        [
            'action_key' => 'webauthnAssertOptions',
            'capability_code' => 'iam.session.manage',
            'api' => 'POST /v1/auth/webauthn/assert/options',
            'reason' => 'Internal authentication or delivery flow; POST /v1/auth/webauthn/assert/options has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 2 Task 9.',
        ],
        [
            'action_key' => 'webauthnRegisterOptions',
            'capability_code' => 'iam.session.manage',
            'api' => 'POST /v1/auth/webauthn/register/options',
            'reason' => 'Internal authentication or delivery flow; POST /v1/auth/webauthn/register/options has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 2 Task 9.',
        ],
        [
            'action_key' => 'workflowCasesStore',
            'capability_code' => 'workflow.case.create',
            'api' => 'POST /v1/cases',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/cases has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 17.',
        ],
        [
            'action_key' => 'workflowCasesSubmit',
            'capability_code' => 'workflow.case.create',
            'api' => 'POST /v1/cases/{id}/submit',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/cases/{id}/submit has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 17.',
        ],
        [
            'action_key' => 'workflowDelegationsDestroy',
            'capability_code' => 'workflow.case.decide',
            'api' => 'DELETE /v1/delegations/{id}',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; DELETE /v1/delegations/{id} has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 17.',
        ],
        [
            'action_key' => 'workflowDelegationsStore',
            'capability_code' => 'workflow.case.decide',
            'api' => 'POST /v1/delegations',
            'reason' => 'Service-only operation used by an owning backend/UI workflow; POST /v1/delegations has no page mapping in PAGE_REGISTRY in Volume 1; tracked for Volume 3 Task 17.',
        ],
    ],
];
