// R25 Batch 5: Recruitment lifecycle (requisition → candidate → interview →
// offer → onboarding conversion → projections → close) with read-only DB checks.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, stamp, j, createRecorder, db } = require('./http-client.cjs')

const TD = '2026-12-25'
const ST = stamp()
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch5-recruitment.json'), {
  batch: 'recruitment',
  businessDate: TD,
})
const created = { businessDate: TD, at: new Date().toISOString(), stamp: ST }
const one = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}
const row = q => db.one(q)
const rows = q => db.rows(q)

async function main() {
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const admin = client(al.session)
  const hl = await login('demo.hr')
  if (hl.status !== 200) throw new Error('hr login failed')
  const hr = client(hl.session)

  // 1. Requisition
  const reqNo = `AI_R25_REQ_${ST}`.slice(0, 64)
  const req = await admin.post(
    '/v1/recruitment/requisitions',
    { org_unit_id: 1, requisition_no: reqNo, title: `AI_TEST R25 招聘需求 ${ST}`, headcount: 2, budget_minor: 12000000, budget_currency: 'CNY', target_start_date: '2027-06-01' },
    { idempotencyKey: newKey('r25-req') },
  )
  const rid = Number(j(req).requisition_id)
  const reqCase = Number(j(req).case_id)
  created.requisitionId = rid
  created.requisitionCaseId = reqCase
  rec(
    'R25-R1-REQUISITION-CREATE',
    '',
    '创建招聘需求 201，DB PENDING_APPROVAL，生成审批 Case 与成员',
    req.status === 201 &&
      rid > 0 &&
      reqCase > 0 &&
      one(`SELECT status FROM recruitment_requisitions WHERE id=${rid}`) === 'PENDING_APPROVAL' &&
      rows(`SELECT user_id,role FROM case_members WHERE case_id=${reqCase}`).length >= 1,
    { status: req.status, rid, caseId: reqCase, db: row(`SELECT id,requisition_no,status,headcount,budget_minor,budget_currency FROM recruitment_requisitions WHERE id=${rid}`), members: rows(`SELECT user_id,role FROM case_members WHERE case_id=${reqCase}`), fields: req.body?.data?.fields },
  )
  const earlyOpen = await admin.post(`/v1/recruitment/requisitions/${rid}/openings`, { channel: 'EXTERNAL' }, { idempotencyKey: newKey('r25-reqopenearly') })
  rec(
    'R25-R2-REQUISITION-OPEN-REQUIRES-APPROVAL',
    '',
    '未审批需求开放招聘渠道被拒 409 REQUISITION_NOT_APPROVED，且无 opening 行',
    earlyOpen.status === 409 && earlyOpen.body?.data?.reason === 'REQUISITION_NOT_APPROVED' && one(`SELECT COUNT(*) FROM requisition_openings WHERE requisition_id=${rid}`) === '0',
    { status: earlyOpen.status, reason: earlyOpen.body?.data?.reason, openings: one(`SELECT COUNT(*) FROM requisition_openings WHERE requisition_id=${rid}`) },
  )
  const reqAppr = await hr.post(`/v1/cases/${reqCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 HR 审批招聘需求' }, { idempotencyKey: newKey('r25-reqapp') })
  rec(
    'R25-R3-REQUISITION-APPROVE',
    '',
    'HR 审批招聘需求 200 effect APPLIED，DB 状态 APPROVED',
    reqAppr.status === 200 && one(`SELECT effect_status FROM cases WHERE id=${reqCase}`) === 'APPLIED' && one(`SELECT status FROM recruitment_requisitions WHERE id=${rid}`) === 'APPROVED',
    { status: reqAppr.status, effect: one(`SELECT effect_status FROM cases WHERE id=${reqCase}`), db: one(`SELECT status FROM recruitment_requisitions WHERE id=${rid}`), reason: reqAppr.body?.data?.reason, fields: reqAppr.body?.data?.fields },
  )
  const opening = await admin.post(`/v1/recruitment/requisitions/${rid}/openings`, { channel: 'EXTERNAL' }, { idempotencyKey: newKey('r25-reqopen') })
  const openingId = Number(j(opening).opening_id ?? j(opening).requisition_opening_id ?? j(opening).id)
  created.openingId = openingId
  rec(
    'R25-R4-REQUISITION-OPEN',
    '',
    '已审批需求开放 EXTERNAL 渠道 201，DB OPEN',
    opening.status === 201 && openingId > 0 && one(`SELECT CONCAT(status,'|',channel) FROM requisition_openings WHERE id=${openingId}`) === 'OPEN|EXTERNAL',
    { status: opening.status, id: openingId, db: row(`SELECT id,status,channel FROM requisition_openings WHERE id=${openingId}`), reason: opening.body?.data?.reason },
  )

  // 2. Candidate + application + interview + evaluation + communication
  const email = `ai_r25_cand_${ST}@example.test`
  const cand = await admin.post(
    '/v1/recruitment/candidates',
    { display_name: `AI_TEST R25 候选人 ${ST}`, email, mobile: '13800001234', source: 'AI_R25' },
    { idempotencyKey: newKey('r25-cand') },
  )
  const cid = Number(j(cand).candidate_id ?? j(cand).id)
  created.candidateId = cid
  const candDup = await admin.post(
    '/v1/recruitment/candidates',
    { display_name: 'AI_TEST R25 重复候选人', email, source: 'AI_R25' },
    { idempotencyKey: newKey('r25-canddup') },
  )
  rec(
    'R25-R5-CANDIDATE-CREATE',
    '',
    '创建候选人 201，DB 落库且不创建 IAM 用户；同邮箱重复 409 CANDIDATE_DUPLICATE',
    cand.status === 201 &&
      cid > 0 &&
      one(`SELECT COUNT(*) FROM candidates WHERE id=${cid}`) === '1' &&
      one(`SELECT COUNT(*) FROM users WHERE email='${email}'`) === '0' &&
      candDup.status === 409 &&
      candDup.body?.data?.reason === 'CANDIDATE_DUPLICATE',
    { status: cand.status, id: cid, dup: candDup.status, dupReason: candDup.body?.data?.reason, users: one(`SELECT COUNT(*) FROM users WHERE email='${email}'`), db: row(`SELECT id,display_name,email_hash IS NOT NULL AS has_email_hash,status FROM candidates WHERE id=${cid}`), fields: cand.body?.data?.fields },
  )
  const app = await admin.post(`/v1/recruitment/candidates/${cid}/applications`, { requisition_id: rid, source: 'AI_R25' }, { idempotencyKey: newKey('r25-application') })
  const appId = Number(j(app).application_id ?? j(app).id)
  rec(
    'R25-R6-APPLICATION',
    '',
    '候选人应聘已审批需求 201，DB 唯一 application',
    app.status === 201 && appId > 0 && one(`SELECT COUNT(*) FROM candidate_applications WHERE candidate_id=${cid} AND requisition_id=${rid}`) === '1',
    { status: app.status, id: appId, db: row(`SELECT id,candidate_id,requisition_id,stage,status FROM candidate_applications WHERE id=${appId}`), reason: app.body?.data?.reason },
  )
  const iv = await admin.post(
    `/v1/recruitment/candidates/${cid}/interviews`,
    { requisition_id: rid, scheduled_at: '2027-01-20T02:00:00Z', duration_minutes: 60, interviewer: 'AI_TEST R25 面试官', mode: 'VIDEO' },
    { idempotencyKey: newKey('r25-interview') },
  )
  const ivId = Number(j(iv).interview_id ?? j(iv).id)
  const ivBad = await admin.post(
    `/v1/recruitment/candidates/${cid}/interviews`,
    { requisition_id: rid, scheduled_at: '2027-01-20T10:00:00', duration_minutes: 60, interviewer: 'AI_TEST R25 面试官' },
    { idempotencyKey: newKey('r25-interviewbad') },
  )
  rec(
    'R25-R7-INTERVIEW',
    '',
    '创建面试 201 且 DB 保存；无时区偏移 scheduled_at 被 422 拒绝',
    iv.status === 201 && ivId > 0 && one(`SELECT COUNT(*) FROM interviews WHERE id=${ivId}`) === '1' && ivBad.status === 422,
    { status: iv.status, id: ivId, db: row(`SELECT id,requisition_id,scheduled_at,duration_minutes,interviewer,mode,status FROM interviews WHERE id=${ivId}`), bad: ivBad.status, badFields: ivBad.body?.data?.fields },
  )
  const ev = await admin.post(
    `/v1/recruitment/candidates/${cid}/evaluations`,
    { interview_id: ivId, rating: 5, recommendation: 'STRONG_YES', strengths: 'AI_TEST 技术扎实', concerns: '无', comments: 'AI_TEST R25 面试评估' },
    { idempotencyKey: newKey('r25-eval') },
  )
  const evId = Number(j(ev).evaluation_id ?? j(ev).id)
  const comm = await admin.post(
    `/v1/recruitment/candidates/${cid}/communications`,
    { channel: 'EMAIL', direction: 'OUTBOUND', subject: 'AI_TEST R25 面试通知', body: 'AI_TEST R25 沟通内容', consent_basis: 'APPLICATION' },
    { idempotencyKey: newKey('r25-comm') },
  )
  const commId = Number(j(comm).communication_id ?? j(comm).id)
  rec(
    'R25-R8-EVALUATION-COMMUNICATION',
    '',
    '面试评估 201（rating=5/STRONG_YES/RECORDED）与候选人沟通 201 均落库',
    ev.status === 201 && evId > 0 && one(`SELECT CONCAT(rating,'|',recommendation,'|',status) FROM candidate_evaluations WHERE id=${evId}`) === '5|STRONG_YES|RECORDED' && comm.status === 201 && commId > 0 && one(`SELECT COUNT(*) FROM candidate_communications WHERE id=${commId}`) === '1',
    { evalStatus: ev.status, evalId: evId, evalDb: one(`SELECT CONCAT(rating,'|',recommendation,'|',status) FROM candidate_evaluations WHERE id=${evId}`), commStatus: comm.status, commId, commDb: row(`SELECT id,channel,direction,consent_basis FROM candidate_communications WHERE id=${commId}`) },
  )

  // 3. Offer + accept + onboarding
  const empNo = `AI_R25_HIRE_${ST}`.slice(0, 64)
  const offer = await admin.post(
    '/v1/recruitment/offers',
    { candidate_id: cid, requisition_id: rid, base_salary_minor: 1600000, salary_currency: 'CNY', start_date: '2027-06-01' },
    { idempotencyKey: newKey('r25-offer') },
  )
  const offerId = Number(j(offer).offer_id)
  const offerCase = Number(j(offer).case_id)
  created.offerId = offerId
  created.offerCaseId = offerCase
  rec(
    'R25-R9-OFFER-CREATE',
    '',
    '创建 Offer 201，DB PENDING_APPROVAL 并生成审批 Case',
    offer.status === 201 && offerId > 0 && offerCase > 0 && one(`SELECT CONCAT(status,'|',base_salary_minor,'|',salary_currency,'|',start_date) FROM offers WHERE id=${offerId}`) === 'PENDING_APPROVAL|1600000|CNY|2027-06-01',
    { status: offer.status, offerId, caseId: offerCase, db: row(`SELECT id,status,base_salary_minor,salary_currency,start_date,case_id FROM offers WHERE id=${offerId}`), members: rows(`SELECT user_id,role FROM case_members WHERE case_id=${offerCase}`) },
  )
  const accEarly = await admin.post(`/v1/recruitment/offers/${offerId}/accept`, { org_unit_id: 1, employee_no: empNo, hire_date: '2027-06-01' }, { idempotencyKey: newKey('r25-offerearly') })
  rec(
    'R25-R10-OFFER-ACCEPT-REQUIRES-APPROVAL',
    '',
    '未审批 Offer 直接接受被拒 409 且不创建员工',
    accEarly.status === 409 && one(`SELECT status FROM offers WHERE id=${offerId}`) === 'PENDING_APPROVAL' && one(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}'`) === '0',
    { status: accEarly.status, reason: accEarly.body?.data?.reason, offerStatus: one(`SELECT status FROM offers WHERE id=${offerId}`) },
  )
  const offerAppr = await hr.post(`/v1/cases/${offerCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 HR 审批 Offer' }, { idempotencyKey: newKey('r25-offerapp') })
  rec(
    'R25-R11-OFFER-APPROVE',
    '',
    'HR 审批 Offer 200 effect APPLIED，Offer DB APPROVED',
    offerAppr.status === 200 && one(`SELECT effect_status FROM cases WHERE id=${offerCase}`) === 'APPLIED' && one(`SELECT status FROM offers WHERE id=${offerId}`) === 'APPROVED',
    { status: offerAppr.status, effect: one(`SELECT effect_status FROM cases WHERE id=${offerCase}`), offerStatus: one(`SELECT status FROM offers WHERE id=${offerId}`), reason: offerAppr.body?.data?.reason },
  )
  const accept = await admin.post(`/v1/recruitment/offers/${offerId}/accept`, { org_unit_id: 1, employee_no: empNo, hire_date: '2027-06-01' }, { idempotencyKey: newKey('r25-accept') })
  const onboardingCase = Number(j(accept).onboarding_case_id)
  created.onboardingCaseId = onboardingCase
  rec(
    'R25-R12-OFFER-ACCEPT',
    '',
    '接受已审批 Offer 201，Offer ACCEPTED 且生成唯一入职草稿 Case，未提前创建员工/IAM',
    accept.status === 201 &&
      onboardingCase > 0 &&
      one(`SELECT status FROM offers WHERE id=${offerId}`) === 'ACCEPTED' &&
      one(`SELECT COUNT(*) FROM lifecycle_intents WHERE offer_id=${offerId}`) === '1' &&
      one(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}'`) === '0',
    { status: accept.status, onboardingCase, offerStatus: one(`SELECT status FROM offers WHERE id=${offerId}`), intents: one(`SELECT COUNT(*) FROM lifecycle_intents WHERE offer_id=${offerId}`), preEmployment: one(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}'`), fields: accept.body?.data?.fields },
  )
  const convPending = await admin.post(`/v1/recruitment/candidates/${cid}/convert`, { org_unit_id: 1, employee_no: empNo, hire_date: '2027-06-01' }, { idempotencyKey: newKey('r25-convp') })
  rec(
    'R25-R13-CONVERT-PENDING',
    '',
    '入职生效前 convert 返回 202 PENDING_ONBOARDING，无 Employee/Conversion',
    convPending.status === 202 && j(convPending).status === 'PENDING_ONBOARDING' && one(`SELECT COUNT(*) FROM candidate_conversions WHERE candidate_id=${cid}`) === '0' && one(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}'`) === '0',
    { status: convPending.status, data: j(convPending), conversions: one(`SELECT COUNT(*) FROM candidate_conversions WHERE candidate_id=${cid}`) },
  )
  if (onboardingCase) {
    const sub = await admin.post(`/v1/cases/${onboardingCase}/submit`, {}, { idempotencyKey: newKey('r25-onbsub') })
    const onbAppr = await hr.post(`/v1/cases/${onboardingCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 HR 审批入职' }, { idempotencyKey: newKey('r25-onbapp2') })
    const empId = Number(one(`SELECT result_employment_id FROM lifecycle_intents WHERE case_id=${onboardingCase}`))
    created.hiredEmploymentId = empId
    const hireRow = empId ? row(`SELECT e.id,e.employee_no,e.status,e.hire_date,p.email,t.base_salary_minor,t.salary_currency,a.org_unit_id FROM employments e JOIN persons p ON p.id=e.person_id JOIN employment_terms t ON t.employment_id=e.id JOIN assignments a ON a.employment_id=e.id WHERE e.id=${empId} ORDER BY t.id DESC,a.id DESC LIMIT 1`) : null
    rec(
      'R25-R14-ONBOARDING-APPROVE',
      '',
      '提交审批入职 200 APPLIED，创建员工/任职/条款(Offer 薪资 1,600,000 CNY)与合同草稿；不创建 IAM 用户',
      sub.status === 200 &&
        onbAppr.status === 200 &&
        one(`SELECT effect_status FROM cases WHERE id=${onboardingCase}`) === 'APPLIED' &&
        empId > 0 &&
        hireRow?.employee_no === empNo &&
        Number(hireRow?.base_salary_minor) === 1600000 &&
        hireRow?.salary_currency === 'CNY' &&
        Number(hireRow?.org_unit_id) === 1 &&
        one(`SELECT COUNT(*) FROM users WHERE email='${hireRow?.email}'`) === '0',
      { submit: sub.status, approve: onbAppr.status, effect: one(`SELECT effect_status FROM cases WHERE id=${onboardingCase}`), empId, hireRow, usersWithEmail: hireRow?.email ? one(`SELECT COUNT(*) FROM users WHERE email='${hireRow.email}'`) : null, contracts: empId ? one(`SELECT COUNT(*) FROM employment_contracts WHERE employment_id=${empId}`) : 0, reason: onbAppr.body?.data?.reason, fields: onbAppr.body?.data?.fields },
    )
    const convDone = await admin.post(`/v1/recruitment/candidates/${cid}/convert`, { org_unit_id: 1, employee_no: empNo, hire_date: '2027-06-01' }, { idempotencyKey: newKey('r25-convd') })
    const convId = Number(j(convDone).conversion_id)
    const convAgain = await admin.post(`/v1/recruitment/candidates/${cid}/convert`, { org_unit_id: 1, employee_no: empNo, hire_date: '2027-06-01' }, { idempotencyKey: newKey('r25-convd2') })
    rec(
      'R25-R15-CONVERT-COMPLETED',
      '',
      '入职生效后 convert 201 COMPLETED 绑定同一 employment，候选人 CONVERTED；重复 convert 200 同一 conversion',
      convDone.status === 201 &&
        convId > 0 &&
        Number(j(convDone).employment_id) === empId &&
        one(`SELECT COUNT(*) FROM candidate_conversions WHERE candidate_id=${cid}`) === '1' &&
        one(`SELECT status FROM candidates WHERE id=${cid}`) === 'CONVERTED' &&
        convAgain.status === 200 &&
        Number(j(convAgain).conversion_id) === convId,
      { first: convDone.status, again: convAgain.status, convId, empId, candidateStatus: one(`SELECT status FROM candidates WHERE id=${cid}`), conversions: one(`SELECT COUNT(*) FROM candidate_conversions WHERE candidate_id=${cid}`), fields: convDone.body?.data?.fields },
    )
  }

  // 4. Projections / exports / PII minimization
  const board = await admin.get('/v1/recruitment/board')
  const boardRow = (j(board).items ?? []).find(x => Number(x.requisition_id) === rid)
  const budget = await admin.get('/v1/recruitment/budget')
  const budgetRow = (j(budget).items ?? []).find(x => Number(x.requisition_id) === rid)
  const reps = await admin.get('/v1/recruitment/reports')
  const repRow = (j(reps).items ?? []).find(x => Number(x.requisition_id) === rid)
  rec(
    'R25-R16-RECRUITMENT-PROJECTIONS',
    '',
    '招聘看板/预算/报表实时反映需求：hired_count=1、accepted_offers=1、vacancy_count=1、committed=1,600,000、budget_variance=10,400,000',
    board.status === 200 &&
      budget.status === 200 &&
      reps.status === 200 &&
      !!boardRow &&
      !!budgetRow &&
      !!repRow &&
      Number(boardRow.hired_count) === 1 &&
      Number(boardRow.accepted_offers) === 1 &&
      Number(boardRow.vacancy_count) === 1 &&
      Number(budgetRow.committed_offer_minor) === 1600000 &&
      Number(budgetRow.budget_variance_minor) === 10400000 &&
      Number(repRow.hired_count) === 1,
    { boardStatus: board.status, boardRow, budgetStatus: budget.status, budgetRow, reportStatus: reps.status, reportRow: repRow },
  )
  const exp = await admin.getText('/v1/recruitment/requisitions/export')
  rec(
    'R25-R17-REQUISITION-EXPORT',
    '',
    '招聘需求导出 200 且包含本轮需求编号',
    exp.status === 200 && exp.text.includes(reqNo),
    { status: exp.status, bytes: exp.text.length, containsReqNo: exp.text.includes(reqNo), contentType: exp.headers.get('content-type') },
  )
  const candList = await admin.get(`/v1/recruitment/candidates?candidate_id=${cid}`)
  const raw = JSON.stringify(j(candList))
  rec(
    'R25-R18-CANDIDATE-PII-MINIMIZATION',
    '',
    '候选人列表 200 且不回显明文邮箱/手机号',
    candList.status === 200 && !raw.includes(email) && !raw.includes('13800001234'),
    { status: candList.status, keys: Object.keys((j(candList).items ?? [])[0] ?? {}), hasRawEmail: raw.includes(email), hasRawMobile: raw.includes('13800001234') },
  )

  // 5. Close requisition and conflict on new offer
  const closed = await admin.post(`/v1/recruitment/requisitions/${rid}/close`, { reason: 'AI_TEST R25 关闭招聘需求' }, { idempotencyKey: newKey('r25-reqclose') })
  const reqStatus = one(`SELECT status FROM recruitment_requisitions WHERE id=${rid}`)
  const c2 = await admin.post('/v1/recruitment/candidates', { display_name: `AI_TEST R25 候选2 ${ST}`, email: `ai_r25_cand2_${ST}@example.test`, source: 'AI_R25' }, { idempotencyKey: newKey('r25-cand2') })
  const c2id = Number(j(c2).candidate_id ?? j(c2).id)
  const offClosed = c2id
    ? await admin.post('/v1/recruitment/offers', { candidate_id: c2id, requisition_id: rid, base_salary_minor: 1000000, salary_currency: 'CNY', start_date: '2027-06-01' }, { idempotencyKey: newKey('r25-offclosed') })
    : { status: 0 }
  rec(
    'R25-R19-REQUISITION-CLOSE-CONFLICT',
    '',
    '关闭已审批需求 200 且 DB CLOSED；之后新 Offer 被 409 拒绝',
    closed.status === 200 && reqStatus === 'CLOSED' && offClosed.status === 409,
    { closeStatus: closed.status, reqStatus, closeReason: closed.body?.data?.reason, offerClosed: offClosed.status, offerReason: offClosed.body?.data?.reason, offerFields: offClosed.body?.data?.fields },
  )

  let ledger = { batches: {} }
  try {
    ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
  } catch {}
  ledger.batches['batch5-recruitment'] = created
  ledger.generatedAt = new Date().toISOString()
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({ created })
}

main().catch(e => {
  console.error('FATAL', e.message)
  flush({ error: e.message, created })
  process.exit(1)
})
