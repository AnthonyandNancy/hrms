const fs = require('node:fs')
const path = require('node:path')
const {
  login,
  client,
  newKey,
  j,
  db,
  createRecorder,
  assertion,
} = require('./tools/http-client.cjs')

const outDir = __dirname
const prefix = 'AI_TEST_20261228_R27_'
const businessDate = '2026-12-28'
const period = '2026-12'
const suffix = Date.now().toString(36).toUpperCase()
const recorder = createRecorder(path.join(outDir, 'payroll-loop.json'), {
  round: 'R27_20261228_live',
  businessDate,
  period,
  prefix,
})
const sessions = []

function options(label) {
  return { idempotencyKey: newKey(`r27-payroll-${label}`), safety: { prefix } }
}

function scalar(sql) {
  const row = db.one(sql)
  return row ? Object.values(row)[0] : null
}

function sleep(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

async function loginActor(username) {
  let lastStatus = null
  for (let attempt = 0; attempt < 4; attempt++) {
    const result = await login(username)
    lastStatus = result.status
    if (result.status === 200 && result.session) {
      const actorClient = client(result.session)
      sessions.push({ username, actorClient })
      return actorClient
    }
    await sleep(65000)
  }
  throw new Error(`${username} login failed with HTTP ${lastStatus}`)
}

function dataId(response, ...keys) {
  const data = j(response)
  for (const key of keys) {
    if (Number(data?.[key]) > 0) return Number(data[key])
  }
  return 0
}

async function main() {
  const admin = await loginActor('demo.admin')
  const hr = await loginActor('demo.hr')
  const reviewer = await loginActor('demo.payroll.approver')
  const approver = await loginActor('demo.payroll.publisher')

  const attendanceClosing = await hr.post('/v1/time/attendance/closings', {
    month: period,
  }, options('attendance-close'))

  const item = await admin.post('/v1/payroll/items', {
    code: `${prefix}BASE_${suffix}`.slice(0, 60).toUpperCase(),
    name: `${prefix}基本工资项_${suffix}`.slice(0, 120),
    type: 'EARNING',
    taxable: true,
    insurable: true,
    calculation: 'FIXED',
    sort_order: 10,
    effective_from: '2026-01-01',
  }, options('item'))
  const itemId = dataId(item, 'id', 'payroll_item_id')
  const itemCode = `${prefix}BASE_${suffix}`.slice(0, 60).toUpperCase()
  const scheme = itemId
    ? await admin.post('/v1/payroll/schemes', {
      code: `${prefix}SCHEME_${suffix}`.slice(0, 60).toUpperCase(),
      name: `${prefix}薪资方案_${suffix}`.slice(0, 120),
      currency: 'CNY',
      valid_from: '2026-01-01',
      proration_divisor: 'ANNUAL_DAYS_365',
      rounding_mode: 'HALF_UP',
      overtime_multiplier: '1.500000',
      allow_negative_net: false,
      base_salary_cents: 800000,
      items: [{
        item_code: itemCode,
        payroll_item_id: itemId,
        label: `${prefix}基本工资`,
        category: 'EARNING',
        calculation: 'FIXED',
        amount_cents: 800000,
        sort_order: 10,
        taxable: true,
      }],
    }, options('scheme'))
    : { status: 0 }
  const schemeId = dataId(scheme, 'id', 'scheme_id')
  const schemeItemId = schemeId
    ? Number(scalar(`SELECT id FROM payroll_scheme_items WHERE scheme_id=${schemeId} ORDER BY id DESC LIMIT 1`) || 0)
    : 0
  const rule = schemeItemId
    ? await admin.post(`/v1/payroll/scheme-items/${schemeItemId}/rules`, {
      ast: { type: 'const', value: '800000' },
      stage: 'EARNING',
      dependencies: [],
      rounding_mode: 'HALF_UP',
    }, options('rule'))
    : { status: 0 }
  const ruleId = dataId(rule, 'id')
  const publishRule = ruleId
    ? await admin.post(`/v1/payroll/rules/${ruleId}/publish`, {}, options('rule-publish'))
    : { status: 0 }
  const compensation = schemeId
    ? await admin.post('/v1/payroll/employee-plans', {
      employment_id: 2,
      effective_from: '2026-01-01',
      base_salary_cents: 800000,
      currency: 'CNY',
      payroll_scheme_id: schemeId,
    }, options('compensation'))
    : { status: 0 }
  const run = schemeId
    ? await admin.post('/v1/payroll/runs', {
      scheme_id: schemeId,
      period,
      posting_period: period,
      pay_date: '2027-01-10',
      run_type: 'REGULAR',
    }, options('run'))
    : { status: 0 }
  const runId = dataId(run, 'id', 'run_id')
  const lock = runId
    ? await admin.post(`/v1/payroll/runs/${runId}/lock-inputs`, {}, options('lock'))
    : { status: 0 }
  const calculate = runId
    ? await admin.post(`/v1/payroll/runs/${runId}/calculate`, {}, options('calculate'))
    : { status: 0 }
  const addReviewer = runId
    ? await admin.post(`/v1/payroll/runs/${runId}/members`, {
      user_id: 6,
      member_role: 'REVIEWER',
      reason: `${prefix}加入复核人`,
    }, options('member-reviewer'))
    : { status: 0 }
  const addApprover = runId
    ? await admin.post(`/v1/payroll/runs/${runId}/members`, {
      user_id: 7,
      member_role: 'APPROVER',
      reason: `${prefix}加入审批人`,
    }, options('member-approver'))
    : { status: 0 }
  const review = runId
    ? await reviewer.post(`/v1/payroll/runs/${runId}/review`, {}, options('review'))
    : { status: 0 }
  const approve = runId
    ? await approver.post(`/v1/payroll/runs/${runId}/approve`, {}, options('approve'))
    : { status: 0 }
  const publish = runId
    ? await approver.post(`/v1/payroll/runs/${runId}/publish`, {}, options('publish'))
    : { status: 0 }
  const markPaid = runId
    ? await approver.post(`/v1/payroll/runs/${runId}/mark-paid`, {}, options('mark-paid'))
    : { status: 0 }
  const close = runId
    ? await approver.post(`/v1/payroll/runs/${runId}/close`, {}, options('close'))
    : { status: 0 }

  const runRow = runId
    ? db.one(`SELECT status,gross_cents,net_cents,deductions_cents,snapshot_version,input_hash FROM payroll_runs WHERE id=${runId}`)
    : null
  const payslipCount = runId
    ? Number(scalar(`SELECT COUNT(*) FROM payslips WHERE payroll_run_id=${runId}`) || 0)
    : 0
  const employeeCount = runId
    ? Number(scalar(`SELECT COUNT(*) FROM payroll_run_employees WHERE payroll_run_id=${runId}`) || 0)
    : 0
  const auditCount = runId
    ? Number(scalar(`SELECT COUNT(*) FROM audit_events WHERE aggregate_type='payroll_run' AND aggregate_id=${runId}`) || 0)
    : 0
  const checks = [
    assertion('attendancePeriodClosed', [200, 201, 409].includes(attendanceClosing.status), true),
    assertion('itemCreated', item.status, 201),
    assertion('schemeCreated', scheme.status, 201),
    assertion('schemeItemPersisted', schemeItemId > 0, true),
    assertion('ruleDraftCreated', rule.status, 201),
    assertion('rulePublished', publishRule.status, 200),
    assertion('compensationCreated', compensation.status, 201),
    assertion('runCreated', run.status, 201),
    assertion('inputsLocked', lock.status, 200),
    assertion('calculated', calculate.status, 200),
    assertion('reviewerAdded', addReviewer.status, 201),
    assertion('approverAdded', addApprover.status, 201),
    assertion('reviewed', review.status, 200),
    assertion('approved', approve.status, 200),
    assertion('published', publish.status, 200),
    assertion('markedPaid', markPaid.status, 200),
    assertion('closed', close.status, 200),
    assertion('terminalClosed', runRow?.status, 'CLOSED'),
    assertion('grossNonNegativeInteger', Number.isInteger(Number(runRow?.gross_cents)) && Number(runRow?.gross_cents) >= 0, true),
    assertion('netNotAboveGross', Number(runRow?.net_cents) <= Number(runRow?.gross_cents), true),
    assertion('payslipsCreated', payslipCount > 0, true),
    assertion('runEmployeesPersisted', employeeCount > 0, true),
    assertion('auditEventsPresent', auditCount > 0, true),
  ]
  const passed = checks.every(check => check.pass)
  recorder.record({
    id: 'R27-PAYROLL-FULL-LIFECYCLE',
    name: '薪资配置→员工薪酬→批次创建→锁输入→计算→复核→审批→发布→发放→关账',
    status: passed ? 'PASS' : 'FAIL',
    details: {
      attendanceClosing: attendanceClosing.status,
      item: item.status,
      scheme: scheme.status,
      schemeId,
      schemeItemId,
      rule: rule.status,
      publishRule: publishRule.status,
      compensation: compensation.status,
      run: run.status,
      runId,
      lock: lock.status,
      calculate: calculate.status,
      addReviewer: addReviewer.status,
      addApprover: addApprover.status,
      review: review.status,
      approve: approve.status,
      publish: publish.status,
      markPaid: markPaid.status,
      close: close.status,
      runRow,
      payslipCount,
      employeeCount,
      auditCount,
      failureCodes: {
        attendanceClosing: attendanceClosing.body?.data?.reason || attendanceClosing.body?.code || null,
        scheme: scheme.body?.data?.reason || scheme.body?.code || null,
        rule: rule.body?.data?.reason || rule.body?.code || null,
        publishRule: publishRule.body?.data?.reason || publishRule.body?.code || null,
        compensation: compensation.body?.data?.reason || compensation.body?.code || null,
        run: run.body?.data?.reason || run.body?.code || null,
        calculate: calculate.body?.data?.reason || calculate.body?.code || null,
        review: review.body?.data?.reason || review.body?.code || null,
        approve: approve.body?.data?.reason || approve.body?.code || null,
        publish: publish.body?.data?.reason || publish.body?.code || null,
        markPaid: markPaid.body?.data?.reason || markPaid.body?.code || null,
        close: close.body?.data?.reason || close.body?.code || null,
      },
    },
    assertions: checks,
    reason: passed ? undefined : 'Payroll lifecycle did not reach a healthy CLOSED terminal state',
  })

  for (const { actorClient } of sessions) {
    await actorClient.logout().catch(() => {})
  }
  const summary = recorder.flush({
    schemeId,
    schemeItemId,
    runId,
    sessionsLoggedOut: sessions.length,
  })
  process.stdout.write(`${JSON.stringify({ total: summary.total, counts: summary.counts })}\n`)
  if (!passed) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
