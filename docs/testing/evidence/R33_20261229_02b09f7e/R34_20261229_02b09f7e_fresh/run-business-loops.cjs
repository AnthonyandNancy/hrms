const fs = require('node:fs')
const path = require('node:path')
const {
  login,
  client,
  newKey,
  j,
  db,
  base,
  createRecorder,
  assertion,
} = require('./tools/http-client.cjs')
const { composeEnv } = require('./tools/mcp-session.cjs')

const outDir = __dirname
const prefix = 'AI_TEST_20261229_R34_'
const businessDate = '2026-12-29'
const suffix = Date.now().toString(36).toUpperCase()
const recorder = createRecorder(path.join(outDir, 'business-loops.json'), {
  round: 'R34_20261229_live',
  businessDate,
  prefix,
})
const sessions = []
const state = { importedEmploymentId: null }

function options(label) {
  return { idempotencyKey: newKey(`r27-${label}`), safety: { prefix } }
}

function record(id, name, passed, details, assertions, reason = 'One or more concrete assertions failed') {
  const status = passed ? 'PASS' : 'FAIL'
  recorder.record({
    id,
    name,
    status,
    details,
    assertions,
    reason: passed ? undefined : reason,
  })
  process.stdout.write(`${status} ${id}\n`)
}

function blocked(id, name, reason, details = {}) {
  recorder.record({
    id,
    name,
    status: 'BLOCKED',
    details,
    assertions: [],
    reason,
  })
  process.stdout.write(`BLOCKED ${id}\n`)
}

function sleep(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

async function loginActor(username) {
  let lastStatus = null
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await login(username)
    lastStatus = result.status
    if (result.status === 200 && result.session) {
      const actorClient = client(result.session)
      sessions.push({ username, actorClient })
      return {
        result,
        session: result.session,
        client: actorClient,
      }
    }
    await sleep(65000)
  }
  throw new Error(`${username} login failed with HTTP ${lastStatus}`)
}

function scalar(sql) {
  const row = db.one(sql)
  return row ? Object.values(row)[0] : null
}

function idFrom(response, ...keys) {
  const data = j(response)
  for (const key of keys) {
    if (Number.isFinite(Number(data?.[key])) && Number(data?.[key]) > 0) {
      return Number(data[key])
    }
  }
  return 0
}

async function loopOrganizationEmployee(admin) {
  const employeeNo = `${prefix}EMP_${suffix}`.slice(0, 40)
  const personName = `${prefix}PERSON_${suffix}`
  const email = `ai.r27.${suffix.toLowerCase()}@example.test`
  const person = await admin.post('/v1/persons', {
    legal_name: personName,
    email,
    gender: 'FEMALE',
    nationality: 'CN',
  }, options('person'))
  const personId = idFrom(person, 'id', 'person_id')
  const employment = personId ? await admin.post('/v1/employments', {
    person_id: personId,
    employee_no: employeeNo,
    employment_type: 'FULL_TIME',
    status: 'PROBATION',
    valid_from: businessDate,
    hire_date: businessDate,
    seniority_start_date: businessDate,
  }, options('employment')) : { status: 0, body: null }
  const employmentId = idFrom(employment, 'employment_id', 'id')
  const org = await admin.post('/v1/departments', {
    code: `${prefix}ORG_${suffix}`.slice(0, 60),
    name: `${prefix}部门_${suffix}`.slice(0, 80),
    parent_id: 1,
    type: 'DEPARTMENT',
    valid_from: businessDate,
  }, options('department'))
  const orgId = idFrom(org, 'id', 'org_unit_id')
  const position = orgId ? await admin.post('/v1/positions', {
    org_unit_id: orgId,
    code: `${prefix}POS_${suffix}`.slice(0, 60),
    title: `${prefix}岗位_${suffix}`.slice(0, 80),
    headcount_limit: 2,
    valid_from: businessDate,
  }, options('position')) : { status: 0, body: null }
  const positionId = idFrom(position, 'id', 'position_id')
  const assignment = employmentId && orgId
    ? await admin.post(`/v1/employments/${employmentId}/assignments`, {
      org_unit_id: orgId,
      position_id: positionId || null,
      assignment_type: 'PRIMARY',
      is_primary: true,
      valid_from: businessDate,
    }, options('assignment'))
    : { status: 0, body: null }
  const terms = employmentId
    ? await admin.post(`/v1/employments/${employmentId}/terms`, {
      effective_from: businessDate,
      work_location: 'AI_TEST_R34_LOCATION',
      work_schedule: 'STANDARD',
      probation_end_date: '2027-03-31',
      notice_period_days: 30,
      confidentiality: true,
      non_compete: false,
    }, options('terms'))
    : { status: 0, body: null }
  const detail = employmentId
    ? await admin.get(`/v1/employees/${employmentId}?as_of=${businessDate}`)
    : { status: 0, body: null }
  const search = employmentId
    ? await admin.get(`/v1/employees?q=${encodeURIComponent(employeeNo)}&as_of=${businessDate}&include_archived=false`)
    : { status: 0, body: null }
  const positionUpdate = positionId
    ? await admin.patch(`/v1/positions/${positionId}`, {
      title: `${prefix}岗位更新_${suffix}`.slice(0, 80),
      headcount_limit: 3,
    }, options('position-update'))
    : { status: 0, body: null }
  const archive = employmentId
    ? await admin.del(`/v1/employees/${employmentId}`, {
      reason: `${prefix}归档生命周期验证`,
    }, options('archive'))
    : { status: 0, body: null }
  const archivedAt = employmentId
    ? scalar(`SELECT archived_at FROM employments WHERE id=${employmentId}`)
    : null
  const restore = employmentId
    ? await admin.post(`/v1/employees/${employmentId}/restore`, {}, options('restore'))
    : { status: 0, body: null }
  const restoredAt = employmentId
    ? scalar(`SELECT archived_at FROM employments WHERE id=${employmentId}`)
    : 'missing'
  const checks = [
    assertion('personCreated', person.status, 201),
    assertion('employmentCreated', employment.status, 201),
    assertion('departmentCreated', org.status, 201),
    assertion('positionCreated', position.status, 201),
    assertion('assignmentCreated', assignment.status, 201),
    assertion('termsCreated', terms.status, 201),
    assertion('detailReadable', detail.status, 200),
    assertion('searchReadable', search.status, 200),
    assertion('searchHit', (j(search).items || []).some(row => row.employee_no === employeeNo), true),
    assertion('positionUpdated', positionUpdate.status, 200),
    assertion('positionTitlePersisted', scalar(`SELECT title FROM positions WHERE id=${positionId}`), `${prefix}岗位更新_${suffix}`.slice(0, 80)),
    assertion('archiveAccepted', archive.status, 200),
    assertion('archivePersisted', archivedAt !== null && archivedAt !== 'NULL', true),
    assertion('restoreAccepted', restore.status, 200),
    assertion('restorePersisted', restoredAt, null),
  ]
  record(
    'R34-EMP-ORG-LIFECYCLE',
    '部门/岗位/员工/任职/条款创建、查询、更新、归档与恢复闭环',
    checks.every(check => check.pass),
    {
      personStatus: person.status,
      employmentStatus: employment.status,
      employmentId,
      orgStatus: org.status,
      orgId,
      positionStatus: position.status,
      positionId,
      assignmentStatus: assignment.status,
      termsStatus: terms.status,
      detailStatus: detail.status,
      searchTotal: j(search).total ?? null,
      positionUpdateStatus: positionUpdate.status,
      archiveStatus: archive.status,
      archivedAt,
      restoreStatus: restore.status,
      restoredAt,
    },
    checks,
  )
}

async function loopImport(admin, hr, adminSession) {
  const employeeNo = `${prefix}IMP_${suffix}`.slice(0, 40)
  const email = `ai.r27.imp.${suffix.toLowerCase()}@example.test`
  const header = ['员工编号', '姓名', '部门编码', '岗位编码', '入职日期', '雇佣类型', '工作地点', '基本工资(分)', '币种', '邮箱', '手机号']
  const csv = `\uFEFF${header.join(',')}\r\n${[
    employeeNo,
    `${prefix}导入员工_${suffix}`.slice(0, 80),
    'FACTORYHR-HQ',
    '',
    businessDate,
    'FULL_TIME',
    'AI_TEST_R34_LOCATION',
    '700000',
    'CNY',
    email,
    '',
  ].join(',')}\r\n`
  const form = new FormData()
  form.append('type', 'employees')
  form.append('mode', 'create')
  form.append('file', new Blob([csv], { type: 'text/csv' }), `ai-r27-import-${suffix}.csv`)
  const uploadResponse = await fetch(`${base}/v1/imports/jobs`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Cookie: adminSession.cookie,
      'X-CSRF-Token': adminSession.csrf,
      'Idempotency-Key': newKey('r27-import-upload'),
    },
    body: form,
  })
  const uploadText = await uploadResponse.text()
  let uploadBody = null
  try {
    uploadBody = JSON.parse(uploadText)
  } catch {}
  const jobId = Number(uploadBody?.data?.id ?? uploadBody?.data?.job_id ?? 0)
  const validate = jobId
    ? await admin.post(`/v1/imports/jobs/${jobId}/validate`, {}, options('import-validate'))
    : { status: 0, body: null }
  const preview = j(validate)
  const badHash = jobId
    ? await admin.post(`/v1/imports/jobs/${jobId}/commit`, {
      preview_hash: '0'.repeat(64),
    }, options('import-bad-hash'))
    : { status: 0 }
  const commit = jobId
    ? await admin.post(`/v1/imports/jobs/${jobId}/commit`, {
      preview_hash: preview.preview_hash,
    }, options('import-commit'))
    : { status: 0 }
  let detail = jobId ? await admin.get(`/v1/imports/jobs/${jobId}`) : { status: 0 }
  let caseId = 0
  for (let attempt = 0; attempt < 24 && jobId; attempt++) {
    const rows = (j(detail).rows || []).filter(row => Number(row.source_row) > 1)
    caseId = Number(rows.map(row => Number(row.entity_id || 0)).find(id => id > 0) || 0)
    if (caseId) break
    await sleep(500)
    detail = await admin.get(`/v1/imports/jobs/${jobId}`)
  }
  const approval = caseId
    ? await hr.post(`/v1/cases/${caseId}/decisions`, {
      action: 'APPROVE',
      comment: `${prefix}HR 审批导入员工入职`,
    }, options('import-approve'))
    : { status: 0 }
  await sleep(500)
  const employmentId = Number(scalar(`SELECT id FROM employments WHERE employee_no='${employeeNo}' ORDER BY id DESC LIMIT 1`) || 0)
  const effectState = caseId
    ? scalar(`SELECT effect_status FROM cases WHERE id=${caseId}`)
    : null
  const iamCount = Number(scalar(`SELECT COUNT(*) FROM users WHERE email='${email}' OR username='${employeeNo.toLowerCase()}'`) || 0)
  const salary = employmentId
    ? scalar(`SELECT base_salary_minor FROM employment_terms WHERE employment_id=${employmentId} ORDER BY id DESC LIMIT 1`)
    : null
  if (employmentId) state.importedEmploymentId = employmentId
  const checks = [
    assertion('uploadAccepted', uploadResponse.status, 201),
    assertion('jobCreated', jobId > 0, true),
    assertion('validateAccepted', validate.status, 200),
    assertion('validRows', Number(preview.valid_rows), 1),
    assertion('invalidRows', Number(preview.invalid_rows), 0),
    assertion('badHashRejected', [409, 422].includes(badHash.status), true),
    assertion('commitAccepted', commit.status, 200),
    assertion('caseCreated', caseId > 0, true),
    assertion('hrApprovalAccepted', approval.status, 200),
    assertion('effectApplied', effectState, 'APPLIED'),
    assertion('employmentPersisted', employmentId > 0, true),
    assertion('noIamCreated', iamCount, 0),
    assertion('salaryPersisted', Number(salary), 700000),
  ]
  record(
    'R34-IMPORT-EMPLOYEE',
    '员工 CSV 上传→校验→错误哈希拒绝→提交→HR 审批→入职→无 IAM',
    checks.every(check => check.pass),
    {
      upload: uploadResponse.status,
      jobId,
      validate: validate.status,
      validRows: preview.valid_rows ?? null,
      invalidRows: preview.invalid_rows ?? null,
      badHash: badHash.status,
      commit: commit.status,
      caseId,
      approval: approval.status,
      effectState,
      employmentId,
      salary,
      iamCount,
    },
    checks,
  )
}

async function loopLeave(admin, manager) {
  const leaveTypeId = Number(scalar(
    "SELECT id FROM leave_types WHERE code='ANNUAL' ORDER BY id LIMIT 1",
  ) || 0)
  const before = leaveTypeId
    ? db.one(`SELECT granted,reserved,consumed,released,reversed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=${leaveTypeId} ORDER BY id DESC LIMIT 1`)
    : null
  const create = await admin.post('/v1/time/leave/requests', {
    employment_id: 2,
    leaveTypeCode: 'ANNUAL',
    startDate: '2027-12-20',
    endDate: '2027-12-20',
    reason: `${prefix}年假工作流闭环`,
  }, options('leave-create'))
  const caseId = idFrom(create, 'case_id')
  const approve = caseId
    ? await manager.post(`/v1/cases/${caseId}/decisions`, {
      action: 'APPROVE',
      comment: `${prefix}主管审批年假`,
    }, options('leave-approve'))
    : { status: 0 }
  await sleep(250)
  const after = leaveTypeId
    ? db.one(`SELECT granted,reserved,consumed,released,reversed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=${leaveTypeId} ORDER BY id DESC LIMIT 1`)
    : null
  const projection = caseId
    ? db.one(`SELECT state,minutes,from_date,to_date FROM leave_request_projections WHERE case_id=${caseId}`)
    : null
  const revoke = caseId
    ? await admin.post(`/v1/time/leave/requests/${caseId}/revoke`, {
      reason: `${prefix}撤销已批准年假并恢复账本`,
    }, options('leave-revoke'))
    : { status: 0 }
  await sleep(250)
  const finalBalance = leaveTypeId
    ? db.one(`SELECT granted,reserved,consumed,released,reversed,balance FROM leave_balances WHERE employment_id=2 AND leave_type_id=${leaveTypeId} ORDER BY id DESC LIMIT 1`)
    : null
  const ledgerRows = caseId
    ? Number(scalar(`SELECT COUNT(*) FROM leave_ledger_entries WHERE case_id=${caseId}`) || 0)
    : 0
  const checks = [
    assertion('leaveTypePresent', leaveTypeId > 0, true),
    assertion('requestCreated', create.status, 201),
    assertion('caseCreated', caseId > 0, true),
    assertion('managerApproved', approve.status, 200),
    assertion('projectionApproved', projection?.state, 'APPROVED'),
    assertion('balanceConsumed', Number(after?.consumed || 0) > Number(before?.consumed || 0), true),
    assertion('ledgerWritten', ledgerRows >= 2, true),
    assertion('revokeAccepted', revoke.status, 200),
    assertion('balanceRestored', Number(finalBalance?.balance || 0), Number(before?.balance || 0)),
  ]
  record(
    'R34-LEAVE-WORKFLOW-LEDGER',
    '请假申请→主管审批→余额/账本→管理撤销→余额恢复',
    checks.every(check => check.pass),
    {
      leaveTypeId,
      create: create.status,
      caseId,
      approve: approve.status,
      before,
      after,
      projection,
      ledgerRows,
      revoke: revoke.status,
      finalBalance,
    },
    checks,
  )
}

async function loopTravel(admin, hr, manager) {
  const policy = await hr.post('/v1/travel/policies', {
    city_tier: 'T1',
    hotel_cap_cents: 60000,
    transport_cap_cents: 30000,
    effective_from: '2026-01-01',
  }, options('travel-policy'))
  const request = await admin.post('/v1/travel/requests', {
    employment_id: 2,
    from_date: '2027-11-10',
    to_date: '2027-11-12',
    destination: `${prefix}目的地`,
    purpose: `${prefix}差旅工作流闭环`,
  }, options('travel-request'))
  const travelId = idFrom(request, 'id', 'travel_id', 'request_id')
  const approve = travelId
    ? await manager.post(`/v1/travel/requests/${travelId}/approve`, {
      decision: 'APPROVE',
      comment: `${prefix}主管审批差旅`,
    }, options('travel-approve'))
    : { status: 0 }
  const expense = travelId
    ? await hr.post('/v1/travel/expenses', {
      travel_id: travelId,
      amount_cents: 25000,
      category: 'TRANSPORT',
      note: `${prefix}交通费`,
    }, options('travel-expense'))
    : { status: 0 }
  const expenseId = idFrom(expense, 'id', 'expense_id')
  const report = await admin.get(`/v1/travel/reports/summary?from=2027-11-01&to=2027-11-30&employment_id=2`)
  const row = travelId
    ? db.one(`SELECT status,case_id,from_date,to_date FROM business_trip_records WHERE id=${travelId}`)
    : null
  const expenseRow = expenseId
    ? db.one(`SELECT status,amount_cents,travel_id FROM travel_expenses WHERE id=${expenseId}`)
    : null
  const checks = [
    assertion('policyAccepted', [201, 409].includes(policy.status), true),
    assertion('requestCreated', request.status, 201),
    assertion('travelIdReturned', travelId > 0, true),
    assertion('managerApproved', approve.status, 200),
    assertion('travelApproved', row?.status, 'APPROVED'),
    assertion('expenseCreated', expense.status, 201),
    assertion('expensePersisted', Number(expenseRow?.amount_cents), 25000),
    assertion('reportReadable', report.status, 200),
  ]
  record(
    'R34-TRAVEL-WORKFLOW-EXPENSE-REPORT',
    '差旅政策→申请→主管审批→费用登记→统计读取',
    checks.every(check => check.pass),
    {
      policyStatus: policy.status,
      requestStatus: request.status,
      travelId,
      approveStatus: approve.status,
      row,
      expenseStatus: expense.status,
      expenseId,
      expenseRow,
      reportStatus: report.status,
      reportRows: Array.isArray(j(report).rows) ? j(report).rows.length : null,
    },
    checks,
  )
}

async function loopRecruitment(admin, hr) {
  const requisitionNo = `${prefix}REQ_${suffix}`.slice(0, 60)
  const requisition = await admin.post('/v1/recruitment/requisitions', {
    org_unit_id: 1,
    requisition_no: requisitionNo,
    title: `${prefix}招聘需求_${suffix}`.slice(0, 120),
    headcount: 2,
    budget_minor: 800000,
    budget_currency: 'CNY',
    target_start_date: '2027-06-01',
  }, options('requisition'))
  const requisitionId = idFrom(requisition, 'id', 'requisition_id')
  const requisitionCase = idFrom(requisition, 'case_id')
  const approve = requisitionCase
    ? await hr.post(`/v1/cases/${requisitionCase}/decisions`, {
      action: 'APPROVE',
      comment: `${prefix}HR 审批招聘需求`,
    }, options('requisition-approve'))
    : { status: 0 }
  const opening = requisitionId
    ? await admin.post(`/v1/recruitment/requisitions/${requisitionId}/openings`, {
      channel: 'EXTERNAL',
    }, options('requisition-opening'))
    : { status: 0 }
  const candidate = await admin.post('/v1/recruitment/candidates', {
    display_name: `${prefix}CANDIDATE_${suffix}`.slice(0, 120),
    email: `ai.r27.candidate.${suffix.toLowerCase()}@example.test`,
    source: 'AI_TEST',
  }, options('candidate'))
  const candidateId = idFrom(candidate, 'id', 'candidate_id')
  const application = candidateId && requisitionId
    ? await admin.post(`/v1/recruitment/candidates/${candidateId}/applications`, {
      requisition_id: requisitionId,
      source: 'AI_TEST',
    }, options('candidate-application'))
    : { status: 0 }
  const interview = candidateId && requisitionId
    ? await admin.post(`/v1/recruitment/candidates/${candidateId}/interviews`, {
      requisition_id: requisitionId,
      scheduled_at: '2027-01-15T02:00:00Z',
      duration_minutes: 60,
      interviewer: `${prefix}面试官`,
      mode: 'VIDEO',
    }, options('candidate-interview'))
    : { status: 0 }
  const evaluation = candidateId && requisitionId
    ? await admin.post(`/v1/recruitment/candidates/${candidateId}/evaluations`, {
      requisition_id: requisitionId,
      score: 88,
      recommendation: 'YES',
      comments: `${prefix}面试评估`,
    }, options('candidate-evaluation'))
    : { status: 0 }
  const communication = candidateId
    ? await admin.post(`/v1/recruitment/candidates/${candidateId}/communications`, {
      channel: 'EMAIL',
      direction: 'OUTBOUND',
      subject: `${prefix}面试通知`,
      content: `${prefix}仅登记，不执行真实外部发送`,
    }, options('candidate-communication'))
    : { status: 0 }
  const offer = candidateId && requisitionId
    ? await admin.post('/v1/recruitment/offers', {
      candidate_id: candidateId,
      requisition_id: requisitionId,
      base_salary_minor: 1500000,
      salary_currency: 'CNY',
      start_date: '2027-06-01',
    }, options('offer'))
    : { status: 0 }
  const offerId = idFrom(offer, 'id', 'offer_id')
  const list = await admin.get('/v1/recruitment/requisitions?page=1&page_size=50')
  const checks = [
    assertion('requisitionCreated', requisition.status, 201),
    assertion('requisitionIdentifiers', requisitionId > 0 && requisitionCase > 0, true),
    assertion('requisitionApproved', approve.status, 200),
    assertion('openingCreated', opening.status, 201),
    assertion('candidateCreated', candidate.status, 201),
    assertion('applicationCreated', application.status, 201),
    assertion('interviewCreated', interview.status, 201),
    assertion('evaluationCreated', evaluation.status, 201),
    assertion('communicationRecorded', communication.status, 201),
    assertion('offerCreated', offer.status, 201),
    assertion('offerIdReturned', offerId > 0, true),
    assertion('requisitionListReadable', list.status, 200),
  ]
  record(
    'R34-RECRUITMENT-FUNNEL',
    '招聘需求审批→发布职位→候选人→申请/面试/评估/沟通→录用意向',
    checks.every(check => check.pass),
    {
      requisitionStatus: requisition.status,
      requisitionId,
      requisitionCase,
      approveStatus: approve.status,
      openingStatus: opening.status,
      candidateStatus: candidate.status,
      candidateId,
      applicationStatus: application.status,
      interviewStatus: interview.status,
      evaluationStatus: evaluation.status,
      communicationStatus: communication.status,
      offerStatus: offer.status,
      offerId,
      listStatus: list.status,
    },
    checks,
  )
}

async function loopTraining(admin) {
  const trainingEmploymentId = state.importedEmploymentId || 2
  const plan = await admin.post('/v1/training/plans', {
    code: `${prefix}TP_${suffix}`.slice(0, 60).toUpperCase(),
    title: `${prefix}培训计划_${suffix}`.slice(0, 120),
    year: 2026,
    budget_cents: 100000,
  }, options('training-plan'))
  const planId = idFrom(plan, 'id', 'plan_id')
  const course = planId
    ? await admin.post('/v1/training/courses', {
      plan_id: planId,
      code: `${prefix}TC_${suffix}`.slice(0, 60).toUpperCase(),
      title: `${prefix}培训课程_${suffix}`.slice(0, 120),
      duration_minutes: 120,
      cost_cents: 10000,
      delivery_mode: 'ONSITE',
    }, options('training-course'))
    : { status: 0 }
  const courseId = idFrom(course, 'id', 'course_id')
  const program = await admin.post('/v1/training/programs', {
    code: `${prefix}TPG_${suffix}`.slice(0, 60).toUpperCase(),
    title: `${prefix}培训项目_${suffix}`.slice(0, 120),
    default_capacity: 20,
  }, options('training-program'))
  const programId = idFrom(program, 'id', 'program_id')
  const session = planId && courseId && programId
    ? await admin.post('/v1/training/sessions', {
      program_id: programId,
      plan_id: planId,
      course_id: courseId,
      starts_on: businessDate,
      ends_on: businessDate,
      starts_at: '2026-12-29T01:00:00Z',
      ends_at: '2026-12-29T03:00:00Z',
      capacity: 10,
      location: 'AI_TEST_R34_ROOM',
    }, options('training-session'))
    : { status: 0 }
  const sessionId = idFrom(session, 'id', 'session_id')
  const enrollment = sessionId
    ? await admin.post('/v1/training/enrollments', {
      session_id: sessionId,
      employment_id: trainingEmploymentId,
    }, options('training-enrollment'))
    : { status: 0 }
  const enrollmentId = idFrom(enrollment, 'id', 'enrollment_id')
  const checkin = sessionId && enrollmentId
    ? await admin.post(`/v1/training/sessions/${sessionId}/checkins`, {
      enrollment_id: enrollmentId,
      checked_in_at: '2026-12-29T01:05:00Z',
    }, options('training-checkin'))
    : { status: 0 }
  const complete = enrollmentId
    ? await admin.post(`/v1/training/enrollments/${enrollmentId}/complete`, {
      attended: true,
      completion_result: 'PASS',
      score: 92,
      completed_on: businessDate,
    }, options('training-complete'))
    : { status: 0 }
  const feedback = enrollmentId
    ? await admin.post('/v1/training/feedback', {
      enrollment_id: enrollmentId,
      rating: 5,
      comments: `${prefix}培训反馈`,
    }, options('training-feedback'))
    : { status: 0 }
  const report = await admin.get(`/v1/training/reports?as_of=${businessDate}&plan_id=${planId}`)
  const enrollmentRow = enrollmentId
    ? db.one(`SELECT status,score,employment_id FROM training_enrollments WHERE id=${enrollmentId}`)
    : null
  const checks = [
    assertion('planCreated', plan.status, 201),
    assertion('courseCreated', course.status, 201),
    assertion('programCreated', program.status, 201),
    assertion('sessionCreated', session.status, 201),
    assertion('enrollmentCreated', enrollment.status, 201),
    assertion('checkinCreated', checkin.status, 201),
    assertion('completionAccepted', complete.status, 200),
    assertion('feedbackCreated', feedback.status, 201),
    assertion('completionPersisted', enrollmentRow?.status, 'COMPLETED'),
    assertion('scorePersisted', Number(enrollmentRow?.score), 92),
    assertion('reportReadable', report.status, 200),
  ]
  record(
    'R34-TRAINING-LIFECYCLE',
    '培训计划/课程/项目/场次→报名→签到→完成→反馈→报表',
    checks.every(check => check.pass),
    {
      planStatus: plan.status,
      planId,
      courseStatus: course.status,
      programStatus: program.status,
      sessionStatus: session.status,
      sessionId,
      enrollmentStatus: enrollment.status,
      enrollmentId,
      checkinStatus: checkin.status,
      completeStatus: complete.status,
      feedbackStatus: feedback.status,
      enrollmentRow,
      reportStatus: report.status,
    },
    checks,
  )
}

async function loopBenefits(admin) {
  const benefitEmploymentId = state.importedEmploymentId || 2
  const plan = await admin.post('/v1/benefits/plans', {
    code: `${prefix}BP_${suffix}`.slice(0, 60).toUpperCase(),
    name: `${prefix}福利方案_${suffix}`.slice(0, 120),
    employer_rate: '0.050000',
    employee_rate: '0.020000',
    effective_from: '2026-01-01',
    effective_to: '2027-12-31',
  }, options('benefit-plan'))
  const planId = idFrom(plan, 'id', 'plan_id')
  const enrollment = planId
    ? await admin.post('/v1/benefits/enrollments', {
      plan_id: planId,
      employment_id: benefitEmploymentId,
      base_amount_cents: 600000,
      effective_from: businessDate,
    }, options('benefit-enrollment'))
    : { status: 0 }
  const enrollmentId = idFrom(enrollment, 'id', 'enrollment_id')
  const transaction = enrollmentId
    ? await admin.post('/v1/benefits/transactions', {
      enrollment_id: enrollmentId,
      period: '2027-04',
    }, options('benefit-transaction'))
    : { status: 0 }
  const transactionId = idFrom(transaction, 'id', 'transaction_id')
  const reverse = transactionId
    ? await admin.post(`/v1/benefits/transactions/${transactionId}/reverse`, {
      reason: `${prefix}福利费用冲正闭环`,
    }, options('benefit-reverse'))
    : { status: 0 }
  const transactionRow = transactionId
    ? db.one(`SELECT status,period,employment_id FROM benefit_transactions WHERE id=${transactionId}`)
    : null
  const checks = [
    assertion('planCreated', plan.status, 201),
    assertion('planIdReturned', planId > 0, true),
    assertion('enrollmentCreated', enrollment.status, 201),
    assertion('enrollmentIdReturned', enrollmentId > 0, true),
    assertion('transactionCreated', transaction.status, 201),
    assertion('transactionIdReturned', transactionId > 0, true),
    assertion('reverseAccepted', reverse.status, 200),
    assertion('transactionReversed', transactionRow?.status, 'REVERSED'),
  ]
  record(
    'R34-BENEFITS-TRANSACTION-REVERSE',
    '福利方案→参保→同月缴费→正式冲正→数据库终态',
    checks.every(check => check.pass),
    {
      planStatus: plan.status,
      planId,
      enrollmentStatus: enrollment.status,
      enrollmentId,
      transactionStatus: transaction.status,
      transactionId,
      reverseStatus: reverse.status,
      transactionRow,
      employmentId: benefitEmploymentId,
    },
    checks,
  )
}

async function loopReporting(admin) {
  const run = await admin.post('/v1/reporting/run', {
    definition_code: 'WORKFORCE_HEADCOUNT',
    as_of: businessDate,
  }, options('report-run'))
  const exportResponse = await admin.post('/v1/reporting/exports', {
    definition_code: 'WORKFORCE_HEADCOUNT',
    purpose: 'BUSINESS_OPERATION',
    fields: ['employee', 'employee_no', 'org_path', 'status'],
    as_of: businessDate,
  }, options('report-export'))
  const exportId = idFrom(exportResponse, 'id', 'job_id')
  let exportRow = null
  for (let attempt = 0; attempt < 40 && exportId; attempt++) {
    const list = await admin.get('/v1/reporting/exports?page=1&page_size=20')
    exportRow = (j(list).items || []).find(row => Number(row.id) === exportId) || null
    if (exportRow?.status === 'COMPLETED' || exportRow?.status === 'FAILED') break
    await sleep(500)
  }
  let download = { status: 0, text: '' }
  if (exportRow?.status === 'COMPLETED' && typeof exportRow.downloadUrl === 'string') {
    const target = new URL(exportRow.downloadUrl)
    download = await admin.get(target.pathname + target.search)
  }
  const subscription = await admin.post('/v1/reporting/subscriptions', {
    definition_code: 'WORKFORCE_HEADCOUNT',
    recipient_user_id: 2,
    frequency: 'MONTHLY',
    filters: {},
  }, options('report-subscription'))
  const subscriptionId = idFrom(subscription, 'id', 'subscription_id')
  const subscriptionDelete = subscriptionId
    ? await admin.del(`/v1/reporting/subscriptions/${subscriptionId}`, {
      reason: `${prefix}删除测试订阅`,
    }, options('report-subscription-delete'))
    : { status: 0 }
  const lines = download.text ? download.text.split(/\r?\n/).filter(Boolean).length : 0
  const checks = [
    assertion('reportRunReadable', run.status, 200),
    assertion('reportRunRows', Number(j(run).total) > 0, true),
    assertion('exportRequested', exportResponse.status, 202),
    assertion('exportCompleted', exportRow?.status, 'COMPLETED'),
    assertion('downloadReadable', download.status, 200),
    assertion('downloadHasHeaderAndRows', lines >= 2, true),
    assertion('subscriptionCreated', subscription.status, 201),
    assertion('subscriptionDeleted', [200, 204].includes(subscriptionDelete.status), true),
  ]
  record(
    'R34-REPORT-RUN-EXPORT-SUBSCRIPTION',
    '报表运行→异步导出→完成→真实下载→订阅创建与删除',
    checks.every(check => check.pass),
    {
      runStatus: run.status,
      runTotal: j(run).total ?? null,
      exportStatus: exportResponse.status,
      exportId,
      exportState: exportRow?.status ?? null,
      exportFailure: exportRow?.failureReason ?? null,
      downloadStatus: download.status,
      downloadLines: lines,
      subscriptionStatus: subscription.status,
      subscriptionId,
      subscriptionDeleteStatus: subscriptionDelete.status,
    },
    checks,
  )
}

async function loopNotice(admin) {
  const create = await admin.post('/v1/engagement/notices', {
    title: `${prefix}公告_${suffix}`.slice(0, 120),
    body: `${prefix}公告正文_${suffix}`.slice(0, 1000),
    audience: 'ALL',
    requiresAck: false,
    approval_required: false,
    business_date: businessDate,
  }, options('notice-create'))
  const noticeId = idFrom(create, 'id', 'notice_id')
  const update = noticeId
    ? await admin.patch(`/v1/engagement/notices/${noticeId}`, {
      title: `${prefix}公告更新_${suffix}`.slice(0, 120),
      body: `${prefix}公告正文更新_${suffix}`.slice(0, 1000),
      business_date: businessDate,
    }, options('notice-update'))
    : { status: 0 }
  const trash = noticeId
    ? await admin.del(
      `/v1/engagement/notices/${noticeId}?reason=${encodeURIComponent(`${prefix}移入回收站`)}&business_date=${businessDate}`,
      undefined,
      options('notice-trash'),
    )
    : { status: 0 }
  const restore = noticeId
    ? await admin.post(`/v1/engagement/notices/${noticeId}/restore-trash`, {
      business_date: businessDate,
    }, options('notice-restore'))
    : { status: 0 }
  const detail = noticeId
    ? await admin.get(`/v1/engagement/notices?filter=all&page=1&page_size=100`)
    : { status: 0 }
  const visible = (j(detail).items || []).find(item => Number(item.id) === noticeId)
  const checks = [
    assertion('noticeCreated', create.status, 201),
    assertion('noticeIdReturned', noticeId > 0, true),
    assertion('noticeUpdated', update.status, 200),
    assertion('noticeTrashed', [200, 204].includes(trash.status), true),
    assertion('noticeRestored', restore.status, 200),
    assertion('noticeReadable', detail.status, 200),
    assertion('restoredTitlePersisted', visible?.title, `${prefix}公告更新_${suffix}`.slice(0, 120)),
    assertion('notDeletedFromTrashState', visible?.trashed, false),
  ]
  record(
    'R34-NOTICE-DRAFT-TRASH-RESTORE',
    '公告草稿创建→编辑→回收站→恢复→读取终态',
    checks.every(check => check.pass),
    {
      createStatus: create.status,
      noticeId,
      updateStatus: update.status,
      trashStatus: trash.status,
      restoreStatus: restore.status,
      detailStatus: detail.status,
      visible: visible
        ? { id: visible.id, status: visible.status, trashed: visible.trashed, titleMatches: visible.title === `${prefix}公告更新_${suffix}`.slice(0, 120) }
        : null,
    },
    checks,
  )
}

async function main() {
  if (composeEnv().DEMO_SEED_PASSWORD.length < 8) {
    throw new Error('Demo credential is unavailable')
  }
  const adminLogin = await loginActor('demo.admin')
  const hrLogin = await loginActor('demo.hr')
  const managerLogin = await loginActor('demo.manager')
  await loopOrganizationEmployee(adminLogin.client)
  await loopImport(adminLogin.client, hrLogin.client, adminLogin.session)
  await loopLeave(adminLogin.client, managerLogin.client)
  await loopTravel(adminLogin.client, hrLogin.client, managerLogin.client)
  await loopRecruitment(adminLogin.client, hrLogin.client)
  await loopTraining(adminLogin.client)
  await loopBenefits(adminLogin.client)
  await loopReporting(adminLogin.client)
  await loopNotice(adminLogin.client)
  for (const { actorClient } of sessions) {
    await actorClient.logout().catch(() => {})
  }
  const summary = recorder.flush({
    importedEmploymentId: state.importedEmploymentId,
    sessionsLoggedOut: sessions.length,
  })
  process.stdout.write(`${JSON.stringify({
    total: summary.total,
    counts: summary.counts,
    executionCoverage: summary.executionCoverage,
  })}\n`)
  if (summary.counts.FAIL || summary.counts.BLOCKED) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
