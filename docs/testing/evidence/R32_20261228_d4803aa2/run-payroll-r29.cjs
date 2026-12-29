const path = require('node:path')
const crypto = require('node:crypto')
const {
  login,
  client,
  newKey,
  j,
  db,
  createRecorder,
  assertion,
} = require('./tools/http-client.cjs')

const prefix = 'AI_TEST_20261228_R32_'
const period = '2026-10'
const businessDate = '2026-12-28'
const recorder = createRecorder(path.join(__dirname, 'payroll-r32.json'), {
  round: 'R32_20261228_live',
  period,
})
const sessions = []

function options(label) {
  return { idempotencyKey: newKey(`r32-payroll-${label}`), safety: { prefix } }
}

function scalar(sql) {
  const row = db.one(sql)
  return row ? Object.values(row)[0] : null
}

function sleep(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

async function loginActor(username, credential) {
  let lastStatus = null
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await login(username, credential)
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

function record(id, name, passed, details, checks, reason) {
  recorder.record({
    id,
    name,
    status: passed ? 'PASS' : (reason ? 'BLOCKED' : 'FAIL'),
    details,
    assertions: checks,
    reason: passed ? undefined : (reason || 'One or more payroll assertions failed'),
  })
  process.stdout.write(`${passed ? 'PASS' : (reason ? 'BLOCKED' : 'FAIL')} ${id}\n`)
}

async function main() {
  const admin = await loginActor('demo.admin')
  const hr = await loginActor('demo.hr')
  const preparer = await loginActor('demo.payroll')
  const reviewer = await loginActor('demo.payroll.approver')
  const approver = await loginActor('demo.payroll.publisher')

  const closing = await hr.post('/v1/time/attendance/closings', { month: period }, options('attendance-close'))
  const closure = db.one(`SELECT * FROM attendance_period_closures WHERE month='${period}' ORDER BY id DESC LIMIT 1`)

  const existingRunId = Number(scalar(`SELECT id FROM payroll_runs WHERE period='${period}' ORDER BY id DESC LIMIT 1`) || 0)
  const created = existingRunId
    ? { status: 200, body: { data: { id: existingRunId, reused: true } } }
    : await admin.post('/v1/payroll/runs', {
      scheme_id: 1,
      period,
      posting_period: period,
      pay_date: '2026-11-10',
      run_type: 'REGULAR',
    }, options('run'))
  const runId = existingRunId || dataId(created, 'id', 'run_id')

  const lock = runId ? await admin.post(`/v1/payroll/runs/${runId}/lock-inputs`, {}, options('lock')) : { status: 0 }
  const calculate = runId ? await admin.post(`/v1/payroll/runs/${runId}/calculate`, {}, options('calculate')) : { status: 0 }
  const afterCalculate = runId
    ? db.one(`SELECT status,gross_cents,deductions_cents,net_cents,snapshot_version FROM payroll_runs WHERE id=${runId}`)
    : null
  const blocked = runId
    ? db.rows(`SELECT employment_id,status,failure_reason FROM payroll_run_employees WHERE run_id=${runId} AND status IN ('BLOCKED','FAILED') ORDER BY employment_id`)
    : []

  const baseChecks = [
    assertion('attendanceCloseAccepted', [200, 201, 409].includes(closing.status), true),
    assertion(
      'attendanceCloseIsConsistent',
      closing.status === 201 ? Boolean(closure) : closing.status === 409 ? closure === null : true,
      true,
    ),
    assertion('runPresent', runId > 0, true),
    assertion('inputsLocked', [200, 409].includes(lock.status), true),
    assertion('calculated', [200, 409].includes(calculate.status), true),
    assertion('noCalculationBlockers', blocked.length, 0),
    assertion('calculatedState', afterCalculate?.status, 'CALCULATED'),
  ]
  record(
    'R32-PAYROLL-PREPARE-CALCULATE',
    `考勤关闭 ${period} → 薪资批次 → 锁输入 → 计算`,
    baseChecks.every(check => check.pass),
    {
      closing: closing.status,
      closure,
      created: created.status,
      runId,
      lock: lock.status,
      calculate: calculate.status,
      afterCalculate,
      blocked,
      failureCodes: {
        close: closing.body?.data?.reason || closing.body?.code || null,
        create: created.body?.data?.reason || created.body?.code || null,
        lock: lock.body?.data?.reason || lock.body?.code || null,
        calculate: calculate.body?.data?.reason || calculate.body?.code || null,
      },
      closeBlockers: Array.isArray(closing.body?.data?.blockers)
        ? closing.body.data.blockers.slice(0, 10)
        : [],
    },
    baseChecks,
    blocked.length > 0 ? 'Payroll calculation left blocked employees that require a separate synthetic-data correction' : null,
  )
  if (!baseChecks.every(check => check.pass)) {
    recorder.flush({ runId })
    return
  }

  const memberReviewer = await preparer.post(`/v1/payroll/runs/${runId}/members`, {
    user_id: 6,
    member_role: 'REVIEWER',
    reason: `${prefix}加入复核人`,
  }, options('member-reviewer'))
  const memberApprover = await preparer.post(`/v1/payroll/runs/${runId}/members`, {
    user_id: 7,
    member_role: 'APPROVER',
    reason: `${prefix}加入审批人`,
  }, options('member-approver'))
  const review = await reviewer.post(`/v1/payroll/runs/${runId}/review`, {}, options('review'))
  const approve = await approver.post(`/v1/payroll/runs/${runId}/approve`, {}, options('approve'))
  const approverPublishAttempt = await approver.post(`/v1/payroll/runs/${runId}/publish`, {
    reason: `${prefix}验证审批与发布职责分离`,
  }, options('approver-publish-negative'))
  const afterApprove = db.one(`SELECT status,gross_cents,deductions_cents,net_cents,snapshot_version FROM payroll_runs WHERE id=${runId}`)
  const approvalChecks = [
    assertion('reviewerMemberAdded', [201, 409].includes(memberReviewer.status), true),
    assertion('approverMemberAdded', [201, 409].includes(memberApprover.status), true),
    assertion('reviewAccepted', review.status, 200),
    assertion('approveAccepted', approve.status, 200),
    assertion('approvedState', afterApprove?.status, 'APPROVED'),
    assertion('approverCannotPublish', [403, 409].includes(approverPublishAttempt.status), true),
  ]
  record(
    'R32-PAYROLL-REVIEW-APPROVE-SOD',
    '复核、审批及审批人发布职责分离负测',
    approvalChecks.every(check => check.pass),
    {
      memberReviewer: memberReviewer.status,
      memberApprover: memberApprover.status,
      review: review.status,
      approve: approve.status,
      approverPublishAttempt: approverPublishAttempt.status,
      afterApprove,
      failureCodes: {
        review: review.body?.data?.reason || review.body?.code || null,
        approve: approve.body?.data?.reason || approve.body?.code || null,
        approverPublish: approverPublishAttempt.body?.data?.reason || approverPublishAttempt.body?.code || null,
      },
    },
    approvalChecks,
  )
  if (!approvalChecks.every(check => check.pass)) {
    recorder.flush({ runId })
    return
  }

  const suffix = crypto.randomBytes(5).toString('hex')
  const username = `ai_r32_payroll_publisher_${suffix}`.slice(0, 60)
  const credential = `Ai29!${crypto.randomBytes(18).toString('base64url')}9`
  const publisherCreated = await admin.post('/v1/users', {
    username,
    email: `${username}@example.test`,
    display_name: `AI_TEST_20261228_R32_PUBLISHER_${suffix}`.slice(0, 120),
    password: credential,
    reason: `${prefix}创建独立薪资发布人审计账号`,
  }, options('create-publisher'))
  const publisherId = Number(j(publisherCreated).id || 0)
  const bindingsState = publisherId ? j(await admin.get(`/v1/users/${publisherId}/role-bindings`)) : {}
  const publisherBound = publisherId
    ? await admin.put(`/v1/users/${publisherId}/role-bindings`, {
      expected_version: bindingsState.expected_version ?? 1,
      catalog_version: bindingsState.catalog_version ?? 1,
      bindings: [{
        role_code: 'PAYROLL_APPROVER',
        valid_from: businessDate,
        valid_to: '2027-01-26',
      }],
      reason: `${prefix}绑定独立薪资发布人角色`,
    }, options('bind-publisher'))
    : { status: 0 }
  const publisherMembership = publisherId
    ? await preparer.post(`/v1/payroll/runs/${runId}/members`, {
      user_id: publisherId,
      member_role: 'PUBLISHER',
      reason: `${prefix}加入独立发布成员`,
    }, options('member-publisher'))
    : { status: 0 }

  let publisher = null
  let publishGrantFound = false
  let publish = { status: 0 }
  let markPaid = { status: 0 }
  let close = { status: 0 }
  try {
    publisher = await loginActor(username, credential)
    const permissions = j(await publisher.get('/v1/me/permissions'))
    publishGrantFound = (permissions.grants || []).some(grant => (
      String(grant.capability_code || grant.capability || grant.code || '') === 'payroll.run.publish'
      && String(grant.anchor_type || grant.anchorType || '') === 'PAYROLL_RUN'
      && Number(grant.anchor_id ?? grant.anchorId ?? 0) === runId
    ))
    publish = await publisher.post(`/v1/payroll/runs/${runId}/publish`, {
      reason: `${prefix}独立发布人发布已批准批次`,
    }, options('publish'))
    markPaid = await publisher.post(`/v1/payroll/runs/${runId}/mark-paid`, {
      reference: `${prefix}SYNTHETIC_RECEIPT_${suffix}`,
      manual_confirmation_reason: `${prefix}仅登记本地审计发放回执，不执行真实银行支付`,
    }, options('mark-paid'))
    close = await publisher.post(`/v1/payroll/runs/${runId}/close`, {}, options('close'))
  } catch {}

  const terminal = db.one(
    `SELECT status,gross_cents,deductions_cents,net_cents,snapshot_version,input_hash,reopen_count,payslip_status,disbursement_status,published_by,paid_by,published_at,paid_at,closed_at FROM payroll_runs WHERE id=${runId}`,
  )
  const payslipCount = Number(scalar(`SELECT COUNT(*) FROM payslips WHERE run_id=${runId}`) || 0)
  const employeeCount = Number(scalar(`SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${runId}`) || 0)
  const blockedCount = Number(scalar(`SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${runId} AND status IN ('BLOCKED','FAILED')`) || 0)
  const auditCount = Number(scalar(`SELECT COUNT(*) FROM audit_events WHERE aggregate_type='payroll_run' AND aggregate_id=${runId}`) || 0)
  const terminalChecks = [
    assertion('publisherCreated', publisherCreated.status, 201),
    assertion('publisherIdReturned', publisherId > 0, true),
    assertion('publisherRoleBound', publisherBound.status, 200),
    assertion('publisherMembershipCreated', [201, 409].includes(publisherMembership.status), true),
    assertion('publisherCapabilityAnchored', publishGrantFound, true),
    assertion('publishAccepted', publish.status, 200),
    assertion('markPaidAccepted', markPaid.status, 200),
    assertion('closeAccepted', close.status, 200),
    assertion('terminalClosed', terminal?.status, 'CLOSED'),
    assertion('payslipsPublished', terminal?.payslip_status, 'PUBLISHED'),
    assertion('disbursementRegistered', terminal?.disbursement_status, 'REGISTERED'),
    assertion('publisherDistinct', Number(terminal?.published_by), publisherId),
    assertion('blockersCleared', blockedCount, 0),
    assertion('payslipsCreated', payslipCount > 0, true),
    assertion('employeesPersisted', employeeCount > 0, true),
    assertion('integerMoney', Number.isInteger(Number(terminal?.gross_cents)) && Number.isInteger(Number(terminal?.net_cents)) && Number.isInteger(Number(terminal?.deductions_cents)), true),
    assertion('netNotAboveGross', Number(terminal?.net_cents) <= Number(terminal?.gross_cents), true),
    assertion('auditEventsPresent', auditCount > 0, true),
  ]
  record(
    'R32-PAYROLL-DISTINCT-PUBLISHER-CLOSED',
    '独立发布人通过动态锚点发布、登记发放回执并关账',
    terminalChecks.every(check => check.pass),
    {
      runId,
      publisherId,
      publisherCreated: publisherCreated.status,
      publisherBound: publisherBound.status,
      publisherMembership: publisherMembership.status,
      publishGrantFound,
      publish: publish.status,
      markPaid: markPaid.status,
      close: close.status,
      terminal,
      payslipCount,
      employeeCount,
      blockedCount,
      auditCount,
      failureCodes: {
        publish: publish.body?.data?.reason || publish.body?.code || null,
        markPaid: markPaid.body?.data?.reason || markPaid.body?.code || null,
        close: close.body?.data?.reason || close.body?.code || null,
      },
    },
    terminalChecks,
  )

  const disabled = publisherId
    ? await admin.post(`/v1/users/${publisherId}/disable`, {
      reason: `${prefix}关闭本轮合成薪资发布人账号`,
    }, options('disable-publisher'))
    : { status: 0 }
  const revokedMe = publisher ? await publisher.get('/v1/me') : { status: 0 }
  const cleanupChecks = [
    assertion('disableAccepted', disabled.status, 200),
    assertion('oldSessionRevoked', revokedMe.status, 401),
  ]
  record(
    'R32-PAYROLL-PUBLISHER-CLEANUP',
    '停用合成发布人后旧会话失效',
    cleanupChecks.every(check => check.pass),
    { publisherId, disabled: disabled.status, revokedMe: revokedMe.status },
    cleanupChecks,
  )

  for (const item of sessions) await item.actorClient.logout().catch(() => {})
  const summary = recorder.flush({ runId, publisherId, sessionsLoggedOut: sessions.length })
  process.stdout.write(`${JSON.stringify({ counts: summary.counts })}\n`)
  if (summary.counts.FAIL || summary.counts.BLOCKED) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
