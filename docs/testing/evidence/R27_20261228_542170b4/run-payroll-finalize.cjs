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

const prefix = 'AI_TEST_20261228_R27_'
const recorder = createRecorder(path.join(__dirname, 'payroll-loop-final.json'), {
  round: 'R27_20261228_live',
  testToolContinuation: true,
})
const sessions = []

function options(label) {
  return { idempotencyKey: newKey(`r27-payroll-final-${label}`), safety: { prefix } }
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
  for (let attempt = 0; attempt < 4; attempt++) {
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

async function main() {
  const runId = Number(scalar('SELECT id FROM payroll_runs ORDER BY id DESC LIMIT 1') || 0)
  const admin = await loginActor('demo.admin')
  const suffix = crypto.randomBytes(5).toString('hex')
  const username = `ai_r27_payroll_publisher_${suffix}`.slice(0, 60)
  const email = `${username}@example.test`
  const credential = `Ai27!${crypto.randomBytes(18).toString('base64url')}9`
  const created = await admin.post('/v1/users', {
    username,
    email,
    display_name: `AI_TEST_20261228_R27_PUBLISHER_${suffix}`.slice(0, 120),
    password: credential,
    reason: `${prefix}创建独立薪资发布人审计账号`,
  }, options('create-publisher'))
  const publisherId = Number(j(created).id || 0)
  let bound = { status: 0 }
  if (publisherId) {
    const currentBindings = await admin.get(`/v1/users/${publisherId}/role-bindings`)
    const bindingState = j(currentBindings)
    bound = await admin.put(`/v1/users/${publisherId}/role-bindings`, {
      expected_version: bindingState.expected_version ?? 1,
      catalog_version: bindingState.catalog_version ?? 1,
      bindings: [{
        role_code: 'PAYROLL_APPROVER',
        valid_from: '2026-12-27',
        valid_to: '2027-01-18',
      }],
      reason: `${prefix}绑定独立薪资发布人角色`,
    }, options('bind-publisher'))
  }
  const member = publisherId
    ? await admin.post(`/v1/payroll/runs/${runId}/members`, {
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
    const publishGrant = (permissions.grants || []).find(grant => (
      String(grant.capability_code || grant.capability || grant.code || '') === 'payroll.run.publish'
      && String(grant.anchor_type || grant.anchorType || '') === 'PAYROLL_RUN'
      && Number(grant.anchor_id ?? grant.anchorId ?? 0) === runId
    ))
    publishGrantFound = Boolean(publishGrant)
    publish = await publisher.post(`/v1/payroll/runs/${runId}/publish`, {
      reason: `${prefix}独立发布人发布已批准批次`,
    }, options('publish'))
    markPaid = await publisher.post(`/v1/payroll/runs/${runId}/mark-paid`, {
      reference: `${prefix}SYNTHETIC_RECEIPT_${suffix}`,
      manual_confirmation_reason: `${prefix}仅登记本地审计发放回执，不执行真实银行支付`,
    }, options('mark-paid'))
    close = await publisher.post(`/v1/payroll/runs/${runId}/close`, {}, options('close'))
  } catch (error) {
    recorder.record({
      id: 'R27-PAYROLL-PUBLISH-IDENTITY-ERROR',
      name: '独立发布人建号、授权、登录与批次动作',
      status: 'BLOCKED',
      details: {
        publisherId,
        error: error.message,
        publish: publish.status,
        markPaid: markPaid.status,
        close: close.status,
      },
      assertions: [],
      reason: 'Temporary publisher identity could not complete login or action sequence',
    })
  }

  const runRow = db.one(
    `SELECT status,gross_cents,deductions_cents,net_cents,snapshot_version,input_hash,reopen_count,payslip_status,disbursement_status,
      published_by,paid_by,published_at,paid_at,closed_at
      FROM payroll_runs WHERE id=${runId}`,
  )
  const payslipCount = Number(scalar(`SELECT COUNT(*) FROM payslips WHERE run_id=${runId}`) || 0)
  const blockedCount = Number(scalar(`SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${runId} AND status='BLOCKED'`) || 0)
  const auditCount = Number(scalar(`SELECT COUNT(*) FROM audit_events WHERE aggregate_type='payroll_run' AND aggregate_id=${runId}`) || 0)
  const checks = [
    assertion('publisherCreated', created.status, 201),
    assertion('publisherIdReturned', publisherId > 0, true),
    assertion('publisherRoleBound', bound.status, 200),
    assertion('publisherMembershipCreated', member.status, 201),
    assertion('publisherCapabilityAnchored', publishGrantFound, true),
    assertion('publishAccepted', publish.status, 200),
    assertion('markPaidAccepted', markPaid.status, 200),
    assertion('closeAccepted', close.status, 200),
    assertion('terminalClosed', runRow?.status, 'CLOSED'),
    assertion('payslipsPublished', runRow?.payslip_status, 'PUBLISHED'),
    assertion('disbursementRegistered', runRow?.disbursement_status, 'REGISTERED'),
    assertion('publisherDistinct', Number(runRow?.published_by), publisherId),
    assertion('blockersCleared', blockedCount, 0),
    assertion('payslipsCreated', payslipCount > 0, true),
    assertion('integerMoney', Number.isInteger(Number(runRow?.gross_cents)) && Number.isInteger(Number(runRow?.net_cents)), true),
    assertion('netNotAboveGross', Number(runRow?.net_cents) <= Number(runRow?.gross_cents), true),
    assertion('auditEventsPresent', auditCount > 0, true),
  ]
  const passed = checks.every(check => check.pass)
  recorder.record({
    id: 'R27-PAYROLL-DISTINCT-PUBLISHER-CLOSED',
    name: '独立合成发布人通过动态锚点发布、登记发放回执并关账',
    status: passed ? 'PASS' : 'FAIL',
    details: {
      runId,
      publisherId,
      created: created.status,
      bound: bound.status,
      member: member.status,
      publishGrantFound,
      publish: publish.status,
      markPaid: markPaid.status,
      close: close.status,
      runRow,
      payslipCount,
      blockedCount,
      auditCount,
      failureCodes: {
        publish: publish.body?.data?.reason || publish.body?.code || null,
        markPaid: markPaid.body?.data?.reason || markPaid.body?.code || null,
        close: close.body?.data?.reason || close.body?.code || null,
      },
    },
    assertions: checks,
    reason: passed ? undefined : 'Distinct publisher continuation did not reach a healthy CLOSED state',
  })

  let disable = { status: 0 }
  let revokedMe = { status: 0 }
  if (publisherId) {
    disable = await admin.post(`/v1/users/${publisherId}/disable`, {
      reason: `${prefix}关闭本轮合成薪资发布人账号`,
    }, options('disable-publisher'))
    if (publisher) revokedMe = await publisher.get('/v1/me')
  }
  recorder.record({
    id: 'R27-PAYROLL-PUBLISHER-CLEANUP',
    name: '停用合成发布人后旧会话应失效',
    status: disable.status === 200 && revokedMe.status === 401 ? 'PASS' : 'FAIL',
    details: {
      publisherId,
      disableStatus: disable.status,
      oldSessionMeStatus: revokedMe.status,
    },
    assertions: [
      assertion('disableAccepted', disable.status, 200),
      assertion('oldSessionRevoked', revokedMe.status, 401),
    ],
    reason: disable.status === 200 && revokedMe.status === 401 ? undefined : 'Synthetic publisher cleanup did not revoke the old session',
  })

  for (const { actorClient } of sessions) {
    await actorClient.logout().catch(() => {})
  }
  const summary = recorder.flush({ runId, publisherId, sessionsLoggedOut: sessions.length })
  process.stdout.write(`${JSON.stringify({ total: summary.total, counts: summary.counts })}\n`)
  if (summary.counts.FAIL || summary.counts.BLOCKED) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
