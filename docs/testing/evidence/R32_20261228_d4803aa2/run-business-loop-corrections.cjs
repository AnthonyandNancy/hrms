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
const prefix = 'AI_TEST_20261228_R32_'
const businessDate = '2026-12-28'
const recorder = createRecorder(path.join(outDir, 'business-loops-corrected.json'), {
  round: 'R32_20261228_live',
  businessDate,
  testToolSelfCorrection: true,
})
const sessions = []

function options(label) {
  return { idempotencyKey: newKey(`r27-correction-${label}`), safety: { prefix } }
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

function record(id, name, passed, details, checks) {
  recorder.record({
    id,
    name,
    status: passed ? 'PASS' : 'FAIL',
    details,
    assertions: checks,
    reason: passed ? undefined : 'Correction attempt still did not satisfy the concrete assertions',
  })
  process.stdout.write(`${passed ? 'PASS' : 'FAIL'} ${id}\n`)
}

async function main() {
  const admin = await loginActor('demo.admin')
  const manager = await loginActor('demo.manager')
  const prior = require('./business-loops.json')
  const employeeCase = prior.results.find(row => row.id === 'R32-EMP-ORG-LIFECYCLE')
  const recruitmentCase = prior.results.find(row => row.id === 'R32-RECRUITMENT-FUNNEL')
  const benefitsCase = prior.results.find(row => row.id === 'R32-BENEFITS-TRANSACTION-REVERSE')
  const noticeCase = prior.results.find(row => row.id === 'R32-NOTICE-DRAFT-TRASH-RESTORE')

  const employmentId = Number(employeeCase?.details?.employmentId || 0)
  const employeeNo = employmentId
    ? scalar(`SELECT employee_no FROM employments WHERE id=${employmentId}`)
    : null
  const title = employmentId
    ? scalar(`SELECT title FROM positions WHERE id=${Number(employeeCase?.details?.positionId || 0)}`)
    : null
  const search = employeeNo
    ? await admin.get(`/v1/employees?q=${encodeURIComponent(employeeNo)}&as_of=${businessDate}`)
    : { status: 0 }
  const searchChecks = [
    assertion('employmentIdPresent', employmentId > 0, true),
    assertion('searchReadable', search.status, 200),
    assertion('searchHit', (j(search).items || []).some(row => row.employee_no === employeeNo), true),
    assertion('unicodeTitlePersisted', title, `${prefix}岗位更新_${employeeNo?.split('_').at(-1) || ''}`),
  ]
  record(
    'R32-CORRECTION-EMPLOYEE-SEARCH-UNICODE',
    '修正员工搜索布尔参数与数据库 UTF-8 读取后复验',
    searchChecks.every(check => check.pass),
    {
      employmentId,
      employeeNo,
      searchStatus: search.status,
      searchTotal: j(search).total ?? null,
      title,
      priorFailure: 'Audit sent include_archived=false as a string and read MySQL without utf8mb4 client charset.',
    },
    searchChecks,
  )

  const leaveCaseId = Number(scalar(
    "SELECT case_id FROM leave_request_projections WHERE employment_id=2 AND from_date='2027-12-20' ORDER BY id DESC LIMIT 1",
  ) || 0)
  const leaveTypeId = Number(scalar(
    "SELECT leave_type_id FROM leave_request_projections WHERE case_id=" + leaveCaseId + " LIMIT 1",
  ) || 0)
  const before = leaveTypeId
    ? db.one(`SELECT granted,reserved,consumed,released,reversed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=${leaveTypeId} ORDER BY id DESC LIMIT 1`)
    : null
  const approve = leaveCaseId
    ? await manager.post(`/v1/cases/${leaveCaseId}/decisions`, {
      action: 'APPROVE',
      comment: `${prefix}主管审批年假修正取证`,
    }, options('leave-approve'))
    : { status: 0 }
  await sleep(250)
  const approvedProjection = leaveCaseId
    ? db.one(`SELECT state,minutes,from_date,to_date FROM leave_request_projections WHERE case_id=${leaveCaseId}`)
    : null
  const consumed = leaveTypeId
    ? db.one(`SELECT granted,reserved,consumed,released,reversed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=${leaveTypeId} ORDER BY id DESC LIMIT 1`)
    : null
  const approveLedgerCount = leaveCaseId
    ? Number(scalar(`SELECT COUNT(*) FROM leave_ledger_entries WHERE case_id=${leaveCaseId}`) || 0)
    : 0
  const revoke = leaveCaseId
    ? await admin.post(`/v1/time/leave/requests/${leaveCaseId}/revoke`, {
      reason: `${prefix}撤销已批准年假并恢复余额`,
    }, options('leave-revoke'))
    : { status: 0 }
  await sleep(250)
  const finalProjection = leaveCaseId
    ? db.one(`SELECT state,minutes FROM leave_request_projections WHERE case_id=${leaveCaseId}`)
    : null
  const finalBalance = leaveTypeId
    ? db.one(`SELECT granted,reserved,consumed,released,reversed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=${leaveTypeId} ORDER BY id DESC LIMIT 1`)
    : null
  const leaveChecks = [
    assertion('caseIdFound', leaveCaseId > 0, true),
    assertion('managerApproved', approve.status, 200),
    assertion('projectionApproved', approvedProjection?.state, 'APPROVED'),
    assertion('balanceConsumed', Number(consumed?.consumed || 0) > Number(before?.consumed || 0), true),
    assertion('ledgerWritten', approveLedgerCount >= 2, true),
    assertion('revokeAccepted', revoke.status, 200),
    assertion('projectionFinal', ['REVOKED', 'CANCELLED'].includes(finalProjection?.state), true),
    assertion('balanceRestored', Number(finalBalance?.balance || 0), Number(before?.balance || 0)),
  ]
  record(
    'R32-CORRECTION-LEAVE-WORKFLOW',
    '使用实际 caseId 字段重新完成请假审批、账本与撤销闭环',
    leaveChecks.every(check => check.pass),
    {
      leaveCaseId,
      approveStatus: approve.status,
      approvedProjection,
      before,
      consumed,
      approveLedgerCount,
      revokeStatus: revoke.status,
      finalProjection,
      finalBalance,
      priorFailure: 'Audit read snake_case case_id while API returns caseId.',
    },
    leaveChecks,
  )

  const candidateId = Number(recruitmentCase?.details?.candidateId || 0)
  const requisitionId = Number(recruitmentCase?.details?.requisitionId || 0)
  const evaluation = candidateId
    ? await admin.post(`/v1/recruitment/candidates/${candidateId}/evaluations`, {
      rating: 4,
      recommendation: 'YES',
      strengths: `${prefix}沟通清晰`,
      concerns: `${prefix}待核对入职时间`,
      comments: `${prefix}面试评估修正载荷`,
    }, options('candidate-evaluation'))
    : { status: 0 }
  const communication = candidateId
    ? await admin.post(`/v1/recruitment/candidates/${candidateId}/communications`, {
      channel: 'EMAIL',
      direction: 'OUTBOUND',
      subject: `${prefix}面试通知`,
      body: `${prefix}仅登记审计沟通事实，不执行外部发送`,
      consent_basis: 'AI_TEST_SYNTHETIC_CONSENT',
    }, options('candidate-communication'))
    : { status: 0 }
  await sleep(200)
  const evaluationCount = candidateId
    ? Number(scalar(`SELECT COUNT(*) FROM candidate_evaluations WHERE candidate_id=${candidateId}`) || 0)
    : 0
  const communicationCount = candidateId
    ? Number(scalar(`SELECT COUNT(*) FROM candidate_communications WHERE candidate_id=${candidateId}`) || 0)
    : 0
  const recruitmentChecks = [
    assertion('candidateFound', candidateId > 0, true),
    assertion('requisitionFound', requisitionId > 0, true),
    assertion('evaluationCreated', evaluation.status, 201),
    assertion('communicationRecorded', communication.status, 201),
    assertion('evaluationPersisted', evaluationCount, 1),
    assertion('communicationPersisted', communicationCount, 1),
  ]
  record(
    'R32-CORRECTION-RECRUITMENT-EVALUATION-COMMUNICATION',
    '按当前字段契约补全候选人评估与沟通登记',
    recruitmentChecks.every(check => check.pass),
    {
      candidateId,
      requisitionId,
      evaluationStatus: evaluation.status,
      communicationStatus: communication.status,
      evaluationCount,
      communicationCount,
      priorFailure: 'Audit reused stale score/content fields instead of rating/body/consent_basis.',
    },
    recruitmentChecks,
  )

  const sessionId = Number(scalar(
    "SELECT s.id FROM training_sessions s JOIN training_plans p ON p.id=s.plan_id WHERE p.code LIKE 'AI_TEST_20261228_R32_TP_%' ORDER BY s.id DESC LIMIT 1",
  ) || 0)
  const enrollment = sessionId
    ? await admin.post('/v1/training/enrollments', {
      session_id: sessionId,
      employment_id: 2,
    }, options('training-enrollment-checkin-retry'))
    : { status: 0 }
  const enrollmentId = Number(j(enrollment).id ?? j(enrollment).enrollment_id ?? 0)
  const checkin = sessionId
    ? await admin.post(`/v1/training/sessions/${sessionId}/checkins`, {
      employment_id: 2,
      checked_in_at: '2026-12-28T01:05:00Z',
    }, options('training-checkin'))
    : { status: 0 }
  const complete = enrollmentId
    ? await admin.post(`/v1/training/enrollments/${enrollmentId}/complete`, {
      attended: true,
      completion_result: 'PASS',
      score: 90,
      completed_on: businessDate,
    }, options('training-complete'))
    : { status: 0 }
  const checkinCount = sessionId
    ? Number(scalar(`SELECT COUNT(*) FROM training_checkins WHERE session_id=${sessionId} AND employment_id=2`) || 0)
    : 0
  const trainingChecks = [
    assertion('sessionFound', sessionId > 0, true),
    assertion('newEnrollmentCreated', enrollment.status, 201),
    assertion('checkinCreated', checkin.status, 201),
    assertion('completionAccepted', complete.status, 200),
    assertion('checkinPersisted', checkinCount, 1),
  ]
  record(
    'R32-CORRECTION-TRAINING-CHECKIN',
    '按 employment_id 契约补全报名、签到与完成闭环',
    trainingChecks.every(check => check.pass),
    {
      sessionId,
      enrollmentStatus: enrollment.status,
      enrollmentId,
      checkinStatus: checkin.status,
      completeStatus: complete.status,
      checkinCount,
      priorFailure: 'Audit posted enrollment_id while API requires employment_id.',
    },
    trainingChecks,
  )

  const transactionId = Number(benefitsCase?.details?.transactionId || 0)
  const transactionRow = transactionId
    ? db.one(`SELECT id,status,period,reversal_of_id FROM benefit_transactions WHERE id=${transactionId}`)
    : null
  const reversal = transactionId
    ? db.one(`SELECT id,status,period,reversal_of_id FROM benefit_transactions WHERE reversal_of_id=${transactionId} ORDER BY id DESC LIMIT 1`)
    : null
  const benefitChecks = [
    assertion('originalPresent', Boolean(transactionRow), true),
    assertion('originalImmutableRecorded', transactionRow?.status, 'RECORDED'),
    assertion('reversalAppendOnlyRow', Number(reversal?.reversal_of_id), transactionId),
    assertion('reversalStatusRecorded', reversal?.status, 'RECORDED'),
  ]
  record(
    'R32-CORRECTION-BENEFITS-APPEND-ONLY-REVERSAL',
    '福利冲反击账按追加式 REVERSAL 行验证，不错误要求原行原地变更',
    benefitChecks.every(check => check.pass),
    {
      transactionId,
      original: transactionRow,
      reversal,
      priorFailure: 'Audit expected HTTP 200 and original.status=REVERSED; API correctly returns 201 and appends reversal_of_id.',
    },
    benefitChecks,
  )

  const noticeId = Number(noticeCase?.details?.noticeId || 0)
  const noticeUpdate = noticeId
    ? await admin.patch(`/v1/engagement/notices/${noticeId}`, {
      title: `${prefix}公告更新修正_${noticeId}`,
      body: `${prefix}公告正文更新修正_${noticeId}`,
      audience: 'ALL',
      requiresAck: false,
      business_date: businessDate,
    }, options('notice-update'))
    : { status: 0 }
  const managed = await admin.get('/v1/engagement/notices?filter=managed&page=1&page_size=100')
  const visible = (j(managed).items || []).find(item => Number(item.id) === noticeId)
  const dbNotice = noticeId
    ? db.one(`SELECT id,title,status,archived_at FROM notices WHERE id=${noticeId}`)
    : null
  const noticeChecks = [
    assertion('noticeFound', noticeId > 0, true),
    assertion('updateAccepted', noticeUpdate.status, 200),
    assertion('managedListReadable', managed.status, 200),
    assertion('noticeVisibleAsManaged', Boolean(visible), true),
    assertion('titleUpdatedInApi', visible?.title, `${prefix}公告更新修正_${noticeId}`),
    assertion('titleUpdatedInDb', dbNotice?.title, `${prefix}公告更新修正_${noticeId}`),
    assertion('notTrashedOrArchived', visible?.trashed === false && !dbNotice?.archived_at, true),
  ]
  record(
    'R32-CORRECTION-NOTICE-UPDATE-MANAGED-LIST',
    '补全 audience 必填字段并以 managed 列表验证草稿更新与恢复终态',
    noticeChecks.every(check => check.pass),
    {
      noticeId,
      updateStatus: noticeUpdate.status,
      managedStatus: managed.status,
      visible: visible
        ? { id: visible.id, title: visible.title, status: visible.status, trashed: visible.trashed }
        : null,
      dbNotice,
      priorFailure: 'Audit omitted required audience and queried the public all filter for a DRAFT notice.',
    },
    noticeChecks,
  )

  for (const { actorClient } of sessions) {
    await actorClient.logout().catch(() => {})
  }
  const summary = recorder.flush({ sessionsLoggedOut: sessions.length })
  process.stdout.write(`${JSON.stringify({ total: summary.total, counts: summary.counts })}\n`)
  if (summary.counts.FAIL) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
