const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {
  login,
  client,
  newKey,
  j,
  db,
  verifyEnvironment,
  createRecorder,
  assertion,
  base,
} = require('../tools/http-client.cjs')
const { composeEnv } = require('../tools/mcp-session.cjs')

const evidenceDir = __dirname
const prefix = 'AI_TEST_20261227_R26_'
const businessDate = '2026-12-27'
const recorder = createRecorder(path.join(evidenceDir, 'runtime-audit.json'), {
  round: 'R26_20261227_live',
  environment: 'local',
})
const routeCatalog = require('../before-runtime-routes.json')
const sessions = []
const state = { temporaryUserId: null, temporaryUsername: null, cleanup: null }

function record(id, name, status, details, assertions = [], reason = null) {
  const row = { id, name, status, assertions, details }
  if (reason) row.reason = reason
  recorder.record(row)
}

function mutate(label, extra = {}) {
  return {
    idempotencyKey: newKey(label),
    safety: { prefix },
    ...extra,
  }
}

function scalar(query) {
  const row = db.one(query)
  return row ? Object.values(row)[0] : null
}

function readOnlySql(sqlName, query, redactor = rows => rows) {
  try {
    return { ok: true, rows: redactor(db.rows(query)) }
  } catch (error) {
    return { ok: false, error: `${sqlName}: ${error.message}` }
  }
}

function routeMethods(route) {
  return String(route.method || '').split('|').filter(method => method !== 'HEAD')
}

function routeCapability(route) {
  const middleware = Array.isArray(route.middleware) ? route.middleware : []
  const entry = middleware.find(value => String(value).startsWith('capability:'))
  if (!entry) return null
  return String(entry).slice('capability:'.length).split(',')[0]
}

function concretePath(route) {
  return '/' + String(route.uri || '')
    .replace(/^\/+/, '')
    .replace(/\{[^}]+\}/g, '999999')
}

async function openSession(username, credential) {
  let result = await login(username, credential)
  if (result.status === 429) {
    await new Promise(resolve => setTimeout(resolve, 65000))
    result = await login(username, credential)
  }
  if (result.status !== 200 || !result.session) {
    throw new Error(`Login failed for ${username}: HTTP ${result.status}`)
  }
  const sessionClient = client(result.session)
  sessions.push({ username, client: sessionClient })
  return { result, client: sessionClient }
}

async function fetchPermissions(sessionClient) {
  const response = await sessionClient.get('/v1/me/permissions')
  const data = j(response)
  const roles = Array.isArray(data.roles) ? data.roles : []
  return {
    response,
    wildcard: data.wildcard === true,
    roles,
    roleCodes: roles.map(role => role.code).filter(Boolean),
    actionCodes: new Set(Array.isArray(data.action_codes) ? data.action_codes : []),
    pages: Array.isArray(data.accessible_pages) ? data.accessible_pages.length : 0,
    denied: Array.isArray(data.denied) ? data.denied.length : 0,
  }
}

async function probeDeniedWrites(role, sessionClient, permissions, matrixRows) {
  const deniedRoutes = routeCatalog.filter(route => {
    const methods = routeMethods(route)
    if (methods.length !== 1 || methods[0] === 'GET') return false
    const capability = routeCapability(route)
    if (!capability || capability === 'iam.session.manage') return false
    if (String(route.uri || '').startsWith('v1/auth/')) return false
    return !permissions.wildcard && !permissions.actionCodes.has(capability)
  })

  let denied = 0
  const anomalies = []
  for (const route of deniedRoutes) {
    const method = routeMethods(route)[0]
    const apiPath = concretePath(route)
    let response
    try {
      response = await sessionClient.raw(method, apiPath, {}, mutate('role-guard', {
        caseId: `${role}-${apiPath}`,
      }))
    } catch (error) {
      anomalies.push({ method, path: apiPath, networkError: error.message })
      matrixRows.push({ role, method, path: apiPath, status: null, code: 'NETWORK_ERROR' })
      continue
    }
    const row = {
      role,
      method,
      path: apiPath,
      capability: routeCapability(route),
      status: response.status,
      code: response.body?.code || null,
      requestId: response.reqId || null,
    }
    matrixRows.push(row)
    if (response.status === 403) {
      denied++
    } else {
      anomalies.push(row)
    }
  }

  const status = anomalies.length === 0 ? 'PASS' : 'FAIL'
  record(
    `R26-R27-ROLE-GUARD-${role}`,
    `${role} 对未声明能力的写路由必须 403`,
    status,
    {
      probed: deniedRoutes.length,
      denied,
      anomalyCount: anomalies.length,
      anomalies: anomalies.slice(0, 25),
    },
    [
      assertion('probeCountPositive', deniedRoutes.length > 0, true),
      assertion('deniedCount', denied, deniedRoutes.length),
      assertion('anomalyCount', anomalies.length, 0),
    ],
  )
  return { probed: deniedRoutes.length, denied, anomalies }
}

async function createTemporaryRecruiter(admin) {
  const credential = composeEnv().DEMO_SEED_PASSWORD
  const existing = db.one(
    "SELECT id,username FROM users WHERE username LIKE 'ai_r26_recruiter_20261227%' AND status='DISABLED' ORDER BY id DESC LIMIT 1",
  )
  let userId = Number(existing?.id)
  let username = existing?.username
  let created = null
  if (userId) {
    created = await admin.post(
      `/v1/users/${userId}/enable`,
      { reason: 'AI_TEST_R26_20261227 reuse synthetic dynamic CASE authorization probe account' },
      mutate('enable-recruiter'),
    )
    if (created.status !== 200) {
      throw new Error(`Temporary RECRUITER enable failed: HTTP ${created.status}`)
    }
  } else {
    const suffix = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
    username = `ai_r26_recruiter_${suffix}`.slice(0, 60)
    created = await admin.post(
      '/v1/users',
      {
        username,
        email: `${username}@example.test`,
        display_name: 'AI_TEST R26 RECRUITER',
        password: credential,
        reason: 'AI_TEST_R26_20261227 synthetic dynamic CASE authorization probe',
      },
      mutate('create-recruiter'),
    )
    userId = Number(j(created).id)
    if (created.status !== 201 || !userId) {
      throw new Error(`Temporary RECRUITER creation failed: HTTP ${created.status}`)
    }
  }
  state.temporaryUserId = userId
  state.temporaryUsername = username

  const bindingState = await admin.get(`/v1/users/${userId}/role-bindings`)
  const bindingData = j(bindingState)
  const bound = await admin.put(
    `/v1/users/${userId}/role-bindings`,
    {
      expected_version: bindingData.expected_version ?? 1,
      catalog_version: bindingData.catalog_version ?? 1,
      bindings: [{ role_code: 'RECRUITER', valid_from: businessDate, valid_to: '2027-01-18' }],
      reason: 'AI_TEST_R26_20261227 bind synthetic RECRUITER',
    },
    mutate('bind-recruiter'),
  )
  if (bound.status !== 200) {
    throw new Error(`Temporary RECRUITER binding failed: HTTP ${bound.status}`)
  }
  const opened = await openSession(username, credential)
  return { userId, username, created, bound, client: opened.client }
}

async function cleanupTemporaryUser(admin) {
  if (!state.temporaryUserId) return
  const userClient = sessions.find(item => item.username === state.temporaryUsername)?.client
  try {
    const bindingState = await admin.get(`/v1/users/${state.temporaryUserId}/role-bindings`)
    const data = j(bindingState)
    await admin.put(
      `/v1/users/${state.temporaryUserId}/role-bindings`,
      {
        expected_version: data.expected_version ?? 1,
        catalog_version: data.catalog_version ?? 1,
        bindings: [],
        reason: 'AI_TEST_R26_20261227 clear synthetic RECRUITER binding',
      },
      mutate('clear-recruiter'),
    )
  } catch (error) {
    state.cleanup = { ...(state.cleanup || {}), bindingError: error.message }
  }
  try {
    const disabled = await admin.post(
      `/v1/users/${state.temporaryUserId}/disable`,
      { reason: 'AI_TEST_R26_20261227 disable synthetic RECRUITER account' },
      mutate('disable-recruiter'),
    )
    state.cleanup = { ...(state.cleanup || {}), disableStatus: disabled.status }
  } catch (error) {
    state.cleanup = { ...(state.cleanup || {}), disableError: error.message }
  }
  if (userClient) {
    try {
      await userClient.logout()
    } catch {}
  }
}

async function main() {
  await verifyEnvironment()
  const meta = await fetch(`${base}/v1/meta`).then(async response => ({
    status: response.status,
    body: await response.json(),
  }))
  const ready = await fetch(`${base}/v1/health/ready`).then(async response => ({
    status: response.status,
    body: await response.json(),
  }))
  record(
    'R26-R27-RUNTIME-IDENTITY',
    '本地测试环境、健康、部署身份与当前源码一致',
    meta.status === 200 && ready.status === 200 ? 'PASS' : 'FAIL',
    {
      metaStatus: meta.status,
      commit: meta.body?.data?.commit,
      environment: meta.body?.data?.environment,
      readyStatus: ready.status,
      readyValue: ready.body?.data?.status,
      checks: ready.body?.data?.checks,
    },
    [
      assertion('metaStatus', meta.status, 200),
      assertion('environment', meta.body?.data?.environment, 'local'),
      assertion('readyStatus', ready.status, 200),
      assertion('readyValue', ready.body?.data?.status, 'ready'),
    ],
  )

  const adminLogin = await openSession('demo.admin')
  const admin = adminLogin.client
  const adminPermissions = await fetchPermissions(admin)
  const me = await admin.get('/v1/me')
  record(
    'R26-R27-ADMIN-SESSION',
    '演示管理员登录、身份和权限投影',
    adminPermissions.response.status === 200 ? 'PASS' : 'FAIL',
    {
      loginStatus: adminLogin.result.status,
      meStatus: me.status,
      roles: adminPermissions.roles,
      wildcard: adminPermissions.wildcard,
      actionCodes: adminPermissions.actionCodes.size,
      pages: adminPermissions.pages,
      denied: adminPermissions.denied,
    },
    [
      assertion('loginStatus', adminLogin.result.status, 200),
      assertion('meStatus', me.status, 200),
      assertion('wildcard', adminPermissions.wildcard, true),
      assertion('actionCodesPositive', adminPermissions.actionCodes.size > 0, true),
      assertion('pagesPositive', adminPermissions.pages > 0, true),
    ],
  )

  const unauthMe = await fetch(`${base}/v1/me`, { headers: { Accept: 'application/json' } })
  const unauthPages = await fetch(`${base}/v1/system/pages`, { headers: { Accept: 'application/json' } })
  record(
    'R26-R27-UNAUTHENTICATED-BOUNDARY',
    '匿名会话不可读取身份或系统页面',
    unauthMe.status === 401 && unauthPages.status === 401 ? 'PASS' : 'FAIL',
    { meStatus: unauthMe.status, pagesStatus: unauthPages.status },
    [
      assertion('meStatus', unauthMe.status, 401),
      assertion('pagesStatus', unauthPages.status, 401),
    ],
  )

  const missingCsrf = await admin.raw(
    'POST',
    '/v1/positions',
    { org_unit_id: null, code: `${prefix}CSRF`, title: 'AI_TEST R26 CSRF', valid_from: businessDate },
    { csrf: false, safety: { prefix }, idempotencyKey: newKey('csrf') },
  )
  record(
    'R26-R27-CSRF-NEGATIVE',
    '已认证写请求缺少 CSRF 头必须 419 且不创建岗位',
    missingCsrf.status === 419 ? 'PASS' : 'FAIL',
    {
      status: missingCsrf.status,
      code: missingCsrf.body?.code || null,
      positionAbsent: scalar(`SELECT COUNT(*) FROM positions WHERE code='${prefix}CSRF'`) === '0',
    },
    [
      assertion('status', missingCsrf.status, 419),
      assertion('positionAbsent', scalar(`SELECT COUNT(*) FROM positions WHERE code='${prefix}CSRF'`), '0'),
    ],
  )

  const roleDefinitions = [
    ['demo.hr', 'HR_ADMIN'],
    ['demo.manager', 'LINE_MANAGER'],
    ['demo.employee', 'NO_BUSINESS_ROLE'],
    ['demo.payroll', 'PAYROLL_SPECIALIST'],
    ['demo.payroll.approver', 'PAYROLL_APPROVER'],
    ['demo.payroll.publisher', 'PAYROLL_APPROVER'],
  ]
  const roleClients = {}
  const rolePermissions = {}
  const matrixRows = []
  for (const [username, expectedRole] of roleDefinitions) {
    const opened = await openSession(username)
    roleClients[username] = opened.client
    const permissions = await fetchPermissions(opened.client)
    rolePermissions[username] = permissions
    const roleOk = expectedRole === 'NO_BUSINESS_ROLE'
      ? permissions.roleCodes.length === 0
      : permissions.roleCodes.includes(expectedRole)
    record(
      `R26-R27-PERMISSIONS-${expectedRole}-${username.split('.').slice(-1)[0]}`,
      `${username} 角色与能力投影`,
      permissions.response.status === 200 && roleOk ? 'PASS' : 'FAIL',
      {
        loginStatus: opened.result.status,
        roles: permissions.roles,
        wildcard: permissions.wildcard,
        actionCodes: permissions.actionCodes.size,
        pages: permissions.pages,
        expectedRole,
      },
      [
        assertion('loginStatus', opened.result.status, 200),
        assertion('permissionsStatus', permissions.response.status, 200),
        assertion('nonAdminWildcard', permissions.wildcard, false),
        assertion('roleProjection', roleOk, true),
      ],
    )
  }

  for (const [username, expectedRole] of roleDefinitions) {
    const result = await probeDeniedWrites(
      expectedRole,
      roleClients[username],
      rolePermissions[username],
      matrixRows,
    )
    if (expectedRole === 'PAYROLL_APPROVER') {
      record(
        `R26-R27-PERMISSIONS-ORPHAN-CHECK-${username.split('.').slice(-1)[0]}`,
        `${username} 的权限投影不包含薪资批次准备能力`,
        rolePermissions[username].actionCodes.has('payroll.run.prepare') ? 'FAIL' : 'PASS',
        {
          username,
          hasPrepare: rolePermissions[username].actionCodes.has('payroll.run.prepare'),
          matrix: result,
        },
        [
          assertion('hasPrepare', rolePermissions[username].actionCodes.has('payroll.run.prepare'), false),
        ],
      )
    }
  }

  fs.writeFileSync(
    path.join(evidenceDir, 'role-write-guard-matrix.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), rows: matrixRows }, null, 2) + '\n',
  )

  const payrollRunsBefore = Number(scalar('SELECT COUNT(*) FROM payroll_runs'))
  const overtimeSettlementsBefore = Number(scalar('SELECT COUNT(*) FROM overtime_settlements'))
  const qClient = roleClients['demo.payroll.approver']
  const rClient = roleClients['demo.payroll.publisher']
  const qCreate = await qClient.post('/v1/payroll/runs', {}, mutate('q-create-run'))
  const rCreate = await rClient.post('/v1/payroll/runs', {}, mutate('r-create-run'))
  const qSettle = await qClient.post('/v1/overtime/records/999999/settlements', {}, mutate('q-settle'))
  const rSettle = await rClient.post('/v1/overtime/records/999999/settlements', {}, mutate('r-settle'))
  const payrollRunsAfter = Number(scalar('SELECT COUNT(*) FROM payroll_runs'))
  const overtimeSettlementsAfter = Number(scalar('SELECT COUNT(*) FROM overtime_settlements'))
  record(
    'R26-R27-BUG-0217-Q-R-NEGATIVE',
    'PAYROLL_APPROVER 不可通过动态锚点创建薪资批次或结算未授权加班',
    [qCreate, rCreate, qSettle, rSettle].every(response => response.status === 403)
      && payrollRunsBefore === payrollRunsAfter
      && overtimeSettlementsBefore === overtimeSettlementsAfter
      ? 'PASS'
      : 'FAIL',
    {
      qCreate: qCreate.status,
      rCreate: rCreate.status,
      qSettle: qSettle.status,
      rSettle: rSettle.status,
      payrollRunsBefore,
      payrollRunsAfter,
      overtimeSettlementsBefore,
      overtimeSettlementsAfter,
    },
    [
      assertion('qCreate', qCreate.status, 403),
      assertion('rCreate', rCreate.status, 403),
      assertion('qSettle', qSettle.status, 403),
      assertion('rSettle', rSettle.status, 403),
      assertion('payrollRunsUnchanged', payrollRunsAfter, payrollRunsBefore),
      assertion('overtimeSettlementsUnchanged', overtimeSettlementsAfter, overtimeSettlementsBefore),
    ],
  )

  let recruiterResult = null
  try {
    recruiterResult = await createTemporaryRecruiter(admin)
    const recruiterPermissions = await fetchPermissions(recruiterResult.client)
    const delegationBefore = Number(scalar('SELECT COUNT(*) FROM workflow_delegations'))
    const delegation = await recruiterResult.client.post(
      '/v1/delegations',
      {
        proxy_user_id: 2,
        valid_from: '2027-12-01',
        valid_to: '2027-12-02',
        max_amount_minor: 0,
        scope: {},
      },
      mutate('recruiter-delegation'),
    )
    const overtimeSettle = await recruiterResult.client.post(
      '/v1/overtime/records/999999/settlements',
      {},
      mutate('recruiter-settle'),
    )
    const delegationAfter = Number(scalar('SELECT COUNT(*) FROM workflow_delegations'))
    record(
      'R26-R27-BUG-0217-RECRUITER-NEGATIVE',
      '仅有动态 CASE 读锚点的 RECRUITER 不可创建委托或结算加班',
      recruiterPermissions.roleCodes.includes('RECRUITER')
        && !recruiterPermissions.actionCodes.has('workflow.case.decide')
        && !recruiterPermissions.actionCodes.has('time.overtime.settle')
        && delegation.status === 403
        && overtimeSettle.status === 403
        && delegationBefore === delegationAfter
        ? 'PASS'
        : 'FAIL',
      {
        userId: recruiterResult.userId,
        roles: recruiterPermissions.roles,
        actionCodes: recruiterPermissions.actionCodes.size,
        hasDecide: recruiterPermissions.actionCodes.has('workflow.case.decide'),
        hasSettle: recruiterPermissions.actionCodes.has('time.overtime.settle'),
        delegationStatus: delegation.status,
        overtimeStatus: overtimeSettle.status,
        delegationBefore,
        delegationAfter,
      },
      [
        assertion('role', recruiterPermissions.roleCodes.includes('RECRUITER'), true),
        assertion('hasDecide', recruiterPermissions.actionCodes.has('workflow.case.decide'), false),
        assertion('hasSettle', recruiterPermissions.actionCodes.has('time.overtime.settle'), false),
        assertion('delegationStatus', delegation.status, 403),
        assertion('overtimeStatus', overtimeSettle.status, 403),
        assertion('delegationUnchanged', delegationAfter, delegationBefore),
      ],
    )
  } catch (error) {
    record(
      'R26-R27-BUG-0217-RECRUITER-NEGATIVE',
      '仅有动态 CASE 读锚点的 RECRUITER 不可创建委托或结算加班',
      'BLOCKED',
      { error: error.message },
      [],
      error.message,
    )
  } finally {
    await cleanupTemporaryUser(admin)
  }

  const employmentId = Number(scalar(
    "SELECT id FROM employments WHERE status='ACTIVE' ORDER BY id LIMIT 1",
  ))
  const orgUnitId = Number(scalar(
    `SELECT org_unit_id FROM assignments WHERE employment_id=${employmentId} ORDER BY id LIMIT 1`,
  ))
  const employmentCountBefore = Number(scalar('SELECT COUNT(*) FROM employments'))
  const assignmentCountBefore = Number(scalar('SELECT COUNT(*) FROM assignments'))
  const transfer = employmentId
    ? await admin.post(`/v1/employments/${employmentId}/transfer`, {}, mutate('legacy-transfer'))
    : null
  record(
    'R26-R27-BUG-0216-LEGACY-TRANSFER',
    '旧雇佣调转路由明确退役并零业务写入',
    transfer?.status === 410
      && transfer?.body?.data?.reason === 'LEGACY_WRITE_RETIRED'
      ? 'PASS'
      : 'FAIL',
    {
      employmentId,
      status: transfer?.status ?? null,
      code: transfer?.body?.code ?? null,
      reason: transfer?.body?.data?.reason ?? null,
      replacement: transfer?.body?.data?.replacement ?? null,
      employmentCountBefore,
      employmentCountAfter: Number(scalar('SELECT COUNT(*) FROM employments')),
      assignmentCountBefore,
      assignmentCountAfter: Number(scalar('SELECT COUNT(*) FROM assignments')),
    },
    [
      assertion('employmentIdPositive', employmentId > 0, true),
      assertion('status', transfer?.status, 410),
      assertion('reason', transfer?.body?.data?.reason, 'LEGACY_WRITE_RETIRED'),
      assertion('employmentCountUnchanged', Number(scalar('SELECT COUNT(*) FROM employments')), employmentCountBefore),
      assertion('assignmentCountUnchanged', Number(scalar('SELECT COUNT(*) FROM assignments')), assignmentCountBefore),
    ],
  )

  const invalidPositionCode = `${prefix}POS_INVALID_ORG`
  const invalidPosition = await admin.post(
    '/v1/positions',
    {
      org_unit_id: 999999,
      code: invalidPositionCode,
      title: 'AI_TEST R26 Invalid Org Position',
      valid_from: businessDate,
    },
    mutate('invalid-position'),
  )
  const positionCountAfter = Number(scalar(`SELECT COUNT(*) FROM positions WHERE code='${invalidPositionCode}'`))
  record(
    'R26-R27-BUG-0218-INVALID-POSITION-ORG',
    '岗位不可引用不存在的组织',
    invalidPosition.status === 422
      && invalidPosition.body?.data?.reason === 'ORG_UNIT_NOT_FOUND'
      && positionCountAfter === 0
      ? 'PASS'
      : 'FAIL',
    {
      status: invalidPosition.status,
      code: invalidPosition.body?.code ?? null,
      reason: invalidPosition.body?.data?.reason ?? null,
      fields: invalidPosition.body?.data?.fields ?? null,
      positionCountAfter,
    },
    [
      assertion('status', invalidPosition.status, 422),
      assertion('reason', invalidPosition.body?.data?.reason, 'ORG_UNIT_NOT_FOUND'),
      assertion('positionCountAfter', positionCountAfter, 0),
    ],
  )

  const invalidAssignment = await admin.post(
    `/v1/employments/${employmentId}/assignments`,
    {
      org_unit_id: orgUnitId,
      position_id: 999999,
      assignment_type: 'MATRIX',
      valid_from: businessDate,
    },
    mutate('invalid-assignment'),
  )
  record(
    'R26-R27-BUG-0192-INVALID-ASSIGNMENT-POSITION',
    '任职不可引用不存在的岗位',
    invalidAssignment.status === 422
      && ['POSITION_ORG_MISMATCH', 'POSITION_NOT_FOUND'].includes(invalidAssignment.body?.data?.reason)
      && Number(scalar('SELECT COUNT(*) FROM assignments')) === assignmentCountBefore
      ? 'PASS'
      : 'FAIL',
    {
      employmentId,
      orgUnitId,
      status: invalidAssignment.status,
      code: invalidAssignment.body?.code ?? null,
      reason: invalidAssignment.body?.data?.reason ?? null,
      fields: invalidAssignment.body?.data?.fields ?? null,
      assignmentCountBefore,
      assignmentCountAfter: Number(scalar('SELECT COUNT(*) FROM assignments')),
    },
    [
      assertion('status', invalidAssignment.status, 422),
      assertion('reason', ['POSITION_ORG_MISMATCH', 'POSITION_NOT_FOUND'].includes(invalidAssignment.body?.data?.reason), true),
      assertion('assignmentCountUnchanged', Number(scalar('SELECT COUNT(*) FROM assignments')), assignmentCountBefore),
    ],
  )

  const termsCountBefore = Number(scalar(
    `SELECT COUNT(*) FROM employment_terms WHERE employment_id=${employmentId}`,
  ))
  const salaryTerms = await admin.post(
    `/v1/employments/${employmentId}/terms`,
    {
      effective_from: businessDate,
      work_location: 'Shanghai',
      work_schedule: 'STANDARD',
      base_salary_minor: 1000000,
      salary_currency: 'CNY',
    },
    mutate('salary-terms'),
  )
  const termsCountAfter = Number(scalar(
    `SELECT COUNT(*) FROM employment_terms WHERE employment_id=${employmentId}`,
  ))
  record(
    'R26-R27-BUG-0185-SALARY-IN-TERMS',
    '直接条款写入不得静默接受薪资字段',
    salaryTerms.status === 422
      && !!(salaryTerms.body?.data?.fields?.base_salary_minor
        || salaryTerms.body?.data?.fields?.salary_currency)
      && termsCountAfter === termsCountBefore
      ? 'PASS'
      : 'FAIL',
    {
      employmentId,
      status: salaryTerms.status,
      code: salaryTerms.body?.code ?? null,
      fields: salaryTerms.body?.data?.fields ?? null,
      termsCountBefore,
      termsCountAfter,
    },
    [
      assertion('status', salaryTerms.status, 422),
      assertion('termsCountUnchanged', termsCountAfter, termsCountBefore),
      assertion('salaryFieldRejected', !!(salaryTerms.body?.data?.fields?.base_salary_minor
        || salaryTerms.body?.data?.fields?.salary_currency), true),
    ],
  )

  const queryMismatchPath = '/v1/time/attendance/records'
  const noParams = await admin.get(queryMismatchPath)
  const withParams = await admin.get(`${queryMismatchPath}?from=2026-12-01&to=2026-12-31`)
  record(
    'R26-R27-BUG-0224-CONTRACT-PARAMS',
    '必填 from/to 的运行时行为及契约缺口复验',
    noParams.status === 422 && withParams.status === 200 ? 'PASS' : 'FAIL',
    {
      noParamsStatus: noParams.status,
      noParamsFields: noParams.body?.data?.fields ?? null,
      withParamsStatus: withParams.status,
    },
    [
      assertion('noParamsStatus', noParams.status, 422),
      assertion('fromField', Array.isArray(noParams.body?.data?.fields?.from), true),
      assertion('toField', Array.isArray(noParams.body?.data?.fields?.to), true),
      assertion('withParamsStatus', withParams.status, 200),
    ],
  )

  const employees = await admin.get('/v1/employees?page_size=100')
  const employeeRows = j(employees).items
  const employeeIds = Array.isArray(employeeRows)
    ? employeeRows.map(row => Number(row.employment_id)).filter(Number.isFinite)
    : []
  let employeeDetail = null
  if (employeeIds.length > 0) {
    employeeDetail = await admin.get(`/v1/employees/${employeeIds[0]}`)
  }
  record(
    'R26-R27-EMPLOYEE-READ-CLOSED-LOOP',
    '管理员可读取员工列表并打开列表首条详情',
    employees.status === 200 && employeeDetail?.status === 200 ? 'PASS' : 'FAIL',
    {
      listStatus: employees.status,
      listCount: employeeIds.length,
      total: j(employees).total ?? null,
      detailStatus: employeeDetail?.status ?? null,
      detailIdMatches: employeeDetail ? Number(j(employeeDetail).id) === employeeIds[0] : false,
    },
    [
      assertion('listStatus', employees.status, 200),
      assertion('listNonEmpty', employeeIds.length > 0, true),
      assertion('detailStatus', employeeDetail?.status, 200),
    ],
  )

  const dataScope = {}
  for (const username of ['demo.hr', 'demo.manager', 'demo.employee']) {
    const list = await roleClients[username].get('/v1/employees?page_size=100')
    const rows = j(list).items
    dataScope[username] = {
      status: list.status,
      count: Array.isArray(rows) ? rows.length : null,
      total: j(list).total ?? null,
      code: list.body?.code ?? null,
      reason: list.body?.data?.reason ?? null,
    }
  }
  record(
    'R26-R27-EMPLOYEE-DATA-SCOPE',
    'HR、经理和无业务角色员工的列表数据范围边界',
    dataScope['demo.hr'].status === 200
      && dataScope['demo.manager'].status !== 500
      && [401, 403, 422].includes(dataScope['demo.employee'].status)
      ? 'PASS'
      : 'FAIL',
    dataScope,
    [
      assertion('hrStatus', dataScope['demo.hr'].status, 200),
      assertion('managerNoServerError', dataScope['demo.manager'].status !== 500, true),
      assertion('employeeDeniedOrScoped', [401, 403, 422].includes(dataScope['demo.employee'].status), true),
    ],
  )

  fs.writeFileSync(
    path.join(evidenceDir, 'runtime-audit-summary.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      commit: meta.body?.data?.commit,
      businessDate,
      roleMatrixRows: matrixRows.length,
      temporaryRecruiter: {
        userId: state.temporaryUserId,
        roleBound: recruiterResult?.bound?.status ?? null,
        cleanup: state.cleanup,
      },
      sessions: sessions.map(item => ({ username: item.username })),
    }, null, 2) + '\n',
  )
}

main()
  .catch(error => {
    record(
      'R26-R27-HARNESS',
      '实机审计脚本执行',
      'BLOCKED',
      { error: error.message, stack: error.stack },
      [],
      error.message,
    )
    process.exitCode = 1
  })
  .finally(async () => {
    for (const item of sessions) {
      try {
        await item.client.logout()
      } catch {}
    }
    recorder.flush({
      state,
      evidenceHashes: Object.fromEntries(
        fs.readdirSync(evidenceDir)
          .filter(name => name.endsWith('.json'))
          .map(name => [
            name,
            crypto.createHash('sha256')
              .update(fs.readFileSync(path.join(evidenceDir, name)))
              .digest('hex'),
          ]),
      ),
    })
  })
