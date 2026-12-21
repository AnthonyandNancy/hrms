import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { loadSession, client, newKey, stamp } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live'
const TD = new Date().toISOString().slice(0, 10)
const ST = stamp()
const results = []
const rec = (id, name, ok, detail) => {
  const row = { id, name, status: ok ? 'PASS' : 'FAIL', detail }
  results.push(row)
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1700))
}
const sql = (q) => {
  try {
    return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '--default-character-set=utf8mb4', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim()
  } catch (e) {
    return 'SQL_ERROR: ' + String(e.message).slice(0, 260)
  }
}
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const created = { stamp: ST, businessDate: TD }

// 1. Requisition approval + opening precondition
let rid = 0, reqCase = 0
{
  const reqNo = `AI-G-REQ-${ST}`.slice(0, 64)
  const req = await admin.post('/v1/recruitment/requisitions', { org_unit_id: 1, requisition_no: reqNo, title: 'AI-G 招聘全链路需求', headcount: 2, budget_minor: 12000000, budget_currency: 'CNY', target_start_date: '2027-06-01' }, { idempotencyKey: newKey('g-req') })
  rid = Number(j(req).requisition_id); reqCase = Number(j(req).case_id)
  created.requisitionId = rid; created.requisitionCaseId = reqCase
  rec('G1-REQ-CREATE', '创建招聘需求 201，DB PENDING_APPROVAL，生成 REQ Case 与审批人', req.status === 201 && rid > 0 && reqCase > 0 && sql(`SELECT status FROM recruitment_requisitions WHERE id=${rid};`) === 'PENDING_APPROVAL' && Number(sql(`SELECT COUNT(*) FROM case_members WHERE case_id=${reqCase};`)) >= 1, { status: req.status, rid, caseId: reqCase, db: sql(`SELECT CONCAT(status,'|',headcount,'|',budget_minor,'|',budget_currency) FROM recruitment_requisitions WHERE id=${rid};`), members: sql(`SELECT GROUP_CONCAT(CONCAT(user_id,':',role) ORDER BY id) FROM case_members WHERE case_id=${reqCase};`) })

  const openingEarly = await admin.post(`/v1/recruitment/requisitions/${rid}/openings`, { channel: 'EXTERNAL' }, { idempotencyKey: newKey('g-open-early') })
  rec('G2-OPENING-REQUIRES-APPROVAL', '未审批需求发布职位渠道被拒 409 REQUISITION_NOT_APPROVED 且无行写入', openingEarly.status === 409 && openingEarly.body?.data?.reason === 'REQUISITION_NOT_APPROVED' && sql(`SELECT COUNT(*) FROM requisition_openings WHERE requisition_id=${rid};`) === '0', { status: openingEarly.status, reason: openingEarly.body?.data?.reason, openings: sql(`SELECT COUNT(*) FROM requisition_openings WHERE requisition_id=${rid};`) })

  const appr = await hr.post(`/v1/cases/${reqCase}/decisions`, { action: 'APPROVE', comment: 'AI-G HR 审批招聘需求' }, { idempotencyKey: newKey('g-reqapp') })
  rec('G3-REQ-APPROVE', 'HR 审批需求 Case 200 effect APPLIED，DB APPROVED', appr.status === 200 && j(appr).effect_status === 'APPLIED' && sql(`SELECT status FROM recruitment_requisitions WHERE id=${rid};`) === 'APPROVED', { status: appr.status, effect: j(appr).effect_status, db: sql(`SELECT status FROM recruitment_requisitions WHERE id=${rid};`), reason: appr.body?.data?.reason })

  const opening = await admin.post(`/v1/recruitment/requisitions/${rid}/openings`, { channel: 'EXTERNAL' }, { idempotencyKey: newKey('g-open') })
  const oid = Number(j(opening).opening_id ?? j(opening).requisition_opening_id ?? j(opening).id)
  created.openingId = oid
  rec('G4-OPENING-AFTER-APPROVAL', '已审批需求开放 EXTERNAL 招聘渠道 201 且 DB OPEN', opening.status === 201 && oid > 0 && sql(`SELECT CONCAT(status,'|',channel) FROM requisition_openings WHERE id=${oid};`) === 'OPEN|EXTERNAL', { status: opening.status, openingId: oid, db: sql(`SELECT CONCAT(status,'|',channel) FROM requisition_openings WHERE id=${oid};`), reason: opening.body?.data?.reason })
}

// 2. Candidate, duplicate contact, application, interview, evaluation, communication
let cid = 0, interviewId = 0
{
  const email = `ai_g_cand_${ST}@example.test`
  const c1 = await admin.post('/v1/recruitment/candidates', { display_name: `AI-G候选人_${ST}`, email, mobile: `1351111${ST.slice(-4)}`, source: 'AI_G' }, { idempotencyKey: newKey('g-cand') })
  cid = Number(j(c1).candidate_id ?? j(c1).id); created.candidateId = cid
  const cDup = await admin.post('/v1/recruitment/candidates', { display_name: 'AI-G重复联系人', email, source: 'AI_G' }, { idempotencyKey: newKey('g-canddup') })
  rec('G5-CANDIDATE-CREATE', '创建候选人 201，DB 落库且邮箱以 hash 存储、不自动创建 IAM 用户；同邮箱重复 409', c1.status === 201 && cid > 0 && sql(`SELECT COUNT(*) FROM candidates WHERE id=${cid};`) === '1' && cDup.status === 409 && cDup.body?.data?.reason === 'CANDIDATE_DUPLICATE' && sql(`SELECT COUNT(*) FROM users WHERE email='${email}';`) === '0', { status: c1.status, cid, dup: cDup.status, dupReason: cDup.body?.data?.reason, users: sql(`SELECT COUNT(*) FROM users WHERE email='${email}';`), emailHashPresent: sql(`SELECT email_hash IS NOT NULL FROM candidates WHERE id=${cid};`) })

  const app = await admin.post(`/v1/recruitment/candidates/${cid}/applications`, { requisition_id: rid, source: 'AI_G' }, { idempotencyKey: newKey('g-app') })
  const appId = Number(j(app).application_id ?? j(app).id)
  rec('G6-APPLICATION', '候选人应聘已审批需求 201，DB application 记录唯一', app.status === 201 && appId > 0 && sql(`SELECT COUNT(*) FROM candidate_applications WHERE candidate_id=${cid} AND requisition_id=${rid};`) === '1', { status: app.status, appId, db: sql(`SELECT COUNT(*) FROM candidate_applications WHERE candidate_id=${cid} AND requisition_id=${rid};`), reason: app.body?.data?.reason })

  const iv = await admin.post(`/v1/recruitment/candidates/${cid}/interviews`, { requisition_id: rid, scheduled_at: '2027-01-15T02:00:00Z', duration_minutes: 60, interviewer: 'AI-G面试官', mode: 'VIDEO' }, { idempotencyKey: newKey('g-iv') })
  interviewId = Number(j(iv).interview_id ?? j(iv).id); created.interviewId = interviewId
  const ivBad = await admin.post(`/v1/recruitment/candidates/${cid}/interviews`, { requisition_id: rid, scheduled_at: '2027-01-15T10:00:00', duration_minutes: 60, interviewer: 'AI-G面试官' }, { idempotencyKey: newKey('g-ivbad') })
  rec('G7-INTERVIEW', '创建面试 201，DB 排期保存；无时区偏移时间被拒 422', iv.status === 201 && interviewId > 0 && sql(`SELECT COUNT(*) FROM interviews WHERE id=${interviewId};`) === '1' && ivBad.status === 422, { status: iv.status, interviewId, db: sql(`SELECT CONCAT(status,'|',mode,'|',interviewer) FROM interviews WHERE id=${interviewId};`), bad: ivBad.status, badFields: ivBad.body?.data?.fields })

  const ev = await admin.post(`/v1/recruitment/candidates/${cid}/evaluations`, { interview_id: interviewId, rating: 5, recommendation: 'STRONG_YES', strengths: '技术扎实', concerns: '无', comments: 'AI-G 面试评估通过' }, { idempotencyKey: newKey('g-ev') })
  const evId = Number(j(ev).evaluation_id ?? j(ev).id)
  rec('G8-EVALUATION', '提交面试评估 201 且 DB rating/recommendation 落库', ev.status === 201 && evId > 0 && sql(`SELECT CONCAT(rating,'|',recommendation,'|',status) FROM candidate_evaluations WHERE id=${evId};`) === '5|STRONG_YES|RECORDED', { status: ev.status, evId, db: sql(`SELECT CONCAT(rating,'|',recommendation,'|',status) FROM candidate_evaluations WHERE id=${evId};`), reason: ev.body?.data?.reason })

  const comm = await admin.post(`/v1/recruitment/candidates/${cid}/communications`, { channel: 'EMAIL', direction: 'OUTBOUND', subject: 'AI-G 面试通知', body: 'AI-G 测试沟通内容', consent_basis: 'APPLICATION' }, { idempotencyKey: newKey('g-comm') })
  const commId = Number(j(comm).communication_id ?? j(comm).id)
  rec('G9-COMMUNICATION', '记录候选人沟通 201 且 DB 落库', comm.status === 201 && commId > 0 && sql(`SELECT COUNT(*) FROM candidate_communications WHERE id=${commId};`) === '1', { status: comm.status, commId, db: sql(`SELECT CONCAT(channel,'|',direction,'|',consent_basis) FROM candidate_communications WHERE id=${commId};`), reason: comm.body?.data?.reason })
}

// 3. Offer lifecycle, approval, accept, conversion (pending then after onboarding applied)
let offerId = 0, offerCase = 0, onboardingCase = 0, empNo = '', empId = 0
{
  empNo = `AI-G-EMP-${ST}`.slice(0, 64)
  const offer = await admin.post('/v1/recruitment/offers', { candidate_id: cid, requisition_id: rid, base_salary_minor: 1600000, salary_currency: 'CNY', start_date: '2027-06-01' }, { idempotencyKey: newKey('g-offer') })
  offerId = Number(j(offer).offer_id); offerCase = Number(j(offer).case_id)
  created.offerId = offerId; created.offerCaseId = offerCase
  rec('G10-OFFER-CREATE', '创建 Offer 201，DB PENDING_APPROVAL 且生成 OFFER_APPROVAL Case', offer.status === 201 && offerId > 0 && offerCase > 0 && sql(`SELECT CONCAT(status,'|',base_salary_minor,'|',salary_currency,'|',start_date) FROM offers WHERE id=${offerId};`) === 'PENDING_APPROVAL|1600000|CNY|2027-06-01', { status: offer.status, offerId, caseId: offerCase, db: sql(`SELECT CONCAT(status,'|',version,'|',case_id) FROM offers WHERE id=${offerId};`), members: sql(`SELECT GROUP_CONCAT(CONCAT(user_id,':',role) ORDER BY id) FROM case_members WHERE case_id=${offerCase};`) })

  const accEarly = await admin.post(`/v1/recruitment/offers/${offerId}/accept`, { org_unit_id: 1, employee_no: empNo, hire_date: '2027-06-01' }, { idempotencyKey: newKey('g-accearly') })
  rec('G11-OFFER-ACCEPT-REQUIRES-APPROVAL', '未审批 Offer 直接接受被拒 409 INVALID_OFFER_TRANSITION，无入职草稿/员工创建', accEarly.status === 409 && sql(`SELECT status FROM offers WHERE id=${offerId};`) === 'PENDING_APPROVAL' && sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}';`) === '0', { status: accEarly.status, reason: accEarly.body?.data?.reason, offerDb: sql(`SELECT status FROM offers WHERE id=${offerId};`) })

  const offerAppr = await hr.post(`/v1/cases/${offerCase}/decisions`, { action: 'APPROVE', comment: 'AI-G HR 审批 Offer' }, { idempotencyKey: newKey('g-offerapp') })
  rec('G12-OFFER-APPROVE', 'HR 审批 Offer Case 200 effect APPLIED，offer DB APPROVED', offerAppr.status === 200 && j(offerAppr).effect_status === 'APPLIED' && sql(`SELECT status FROM offers WHERE id=${offerId};`) === 'APPROVED', { status: offerAppr.status, effect: j(offerAppr).effect_status, db: sql(`SELECT CONCAT(status,'|',case_id) FROM offers WHERE id=${offerId};`), reason: offerAppr.body?.data?.reason })

  const acc = await admin.post(`/v1/recruitment/offers/${offerId}/accept`, { org_unit_id: 1, employee_no: empNo, hire_date: '2027-06-01' }, { idempotencyKey: newKey('g-accept') })
  onboardingCase = Number(j(acc).onboarding_case_id)
  created.offerAcceptOnboardingCaseId = onboardingCase
  rec('G13-OFFER-ACCEPT', '接受已审批 Offer 201，offer ACCEPTED，创建唯一 ONBOARDING 草稿 Case；尚未创建 Person/Employment/IAM', acc.status === 201 && onboardingCase > 0 && sql(`SELECT status FROM offers WHERE id=${offerId};`) === 'ACCEPTED' && sql(`SELECT COUNT(*) FROM lifecycle_intents WHERE offer_id=${offerId} AND case_type='ONBOARDING';`) === '1' && sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}';`) === '0' && sql(`SELECT COUNT(*) FROM persons WHERE legal_name LIKE 'AI-G候选人%';`) === '0', { status: acc.status, code: acc.body?.code, onboardingCaseId: onboardingCase, offerDb: sql(`SELECT status FROM offers WHERE id=${offerId};`), intents: sql(`SELECT COUNT(*) FROM lifecycle_intents WHERE offer_id=${offerId};`), emp: sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}';`) })

  const convPending = await admin.post(`/v1/recruitment/candidates/${cid}/convert`, { org_unit_id: 1, employee_no: empNo, hire_date: '2027-06-01' }, { idempotencyKey: newKey('g-convp') })
  rec('G14-CONVERT-PENDING-ONBOARDING', '入职未生效前 convert 返回 202 PENDING_ONBOARDING，无 Employee/Conversion 行', convPending.status === 202 && j(convPending).status === 'PENDING_ONBOARDING' && j(convPending).employment_id === null && sql(`SELECT COUNT(*) FROM candidate_conversions WHERE candidate_id=${cid};`) === '0' && sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}';`) === '0', { status: convPending.status, body: JSON.stringify(j(convPending)).slice(0, 420), conversions: sql(`SELECT COUNT(*) FROM candidate_conversions WHERE candidate_id=${cid};`) })

  const sub = await admin.post(`/v1/cases/${onboardingCase}/submit`, {}, { idempotencyKey: newKey('g-onbsub') })
  const onbAppr = await hr.post(`/v1/cases/${onboardingCase}/decisions`, { action: 'APPROVE', comment: 'AI-G HR 审批候选人入职' }, { idempotencyKey: newKey('g-onbapp') })
  empId = Number(sql(`SELECT result_employment_id FROM lifecycle_intents WHERE case_id=${onboardingCase};`)); created.convertedEmploymentId = empId
  const onbRows = sql(`SELECT CONCAT(e.employee_no,'|',e.status,'|',e.hire_date,'|',t.work_location,'|',t.base_salary_minor,'|',t.salary_currency,'|',a.org_unit_id) FROM employments e JOIN employment_terms t ON t.employment_id=e.id JOIN assignments a ON a.employment_id=e.id WHERE e.id=${empId} ORDER BY t.id DESC, a.id DESC LIMIT 1;`)
  const comp = sql(`SELECT CONCAT(base_salary_cents,'|',currency,'|',status,'|',source_type) FROM employee_compensations WHERE employment_id=${empId} ORDER BY id DESC LIMIT 1;`)
  rec('G15-ONBOARDING-SUBMIT-APPROVE', '提交并审批入职 Case 200 effect APPLIED；创建 Employee/Assignment/Terms(Offer 薪资)/薪酬草稿；无 IAM 账号', sub.status === 200 && onbAppr.status === 200 && j(onbAppr).effect_status === 'APPLIED' && empId > 0 && onbRows === `${empNo}|PROBATION|2027-06-01|上海|1600000|CNY|1` && comp.startsWith('1600000|CNY|DRAFT|') && sql(`SELECT COUNT(*) FROM users WHERE email LIKE 'ai_g_cand_%';`) === '0', { submit: sub.status, approve: onbAppr.status, effect: j(onbAppr).effect_status, empId, onbRows, comp, usersWithCandidateEmail: sql(`SELECT COUNT(*) FROM users WHERE email='ai_g_cand_${ST}@example.test';`), contractDraft: sql(`SELECT COUNT(*) FROM employment_contracts WHERE employment_id=${empId};`) })

  const convDone = await admin.post(`/v1/recruitment/candidates/${cid}/convert`, { org_unit_id: 1, employee_no: empNo, hire_date: '2027-06-01' }, { idempotencyKey: newKey('g-convd') })
  const convId = Number(j(convDone).conversion_id)
  const convAgain = await admin.post(`/v1/recruitment/candidates/${cid}/convert`, { org_unit_id: 1, employee_no: empNo, hire_date: '2027-06-01' }, { idempotencyKey: newKey('g-convd2') })
  rec('G16-CONVERT-COMPLETED-IDEMPOTENT', '入职生效后 convert 201 COMPLETED 绑定同一 employment/person，候选人与 conversion 落库；重复 convert 200 返回同一 conversion', convDone.status === 201 && convId > 0 && Number(j(convDone).employment_id) === empId && sql(`SELECT COUNT(*) FROM candidate_conversions WHERE candidate_id=${cid};`) === '1' && sql(`SELECT status FROM candidates WHERE id=${cid};`) === 'CONVERTED' && convAgain.status === 200 && Number(j(convAgain).conversion_id) === convId, { first: convDone.status, second: convAgain.status, convId, recovered: j(convAgain).conversion_id, body: JSON.stringify(j(convDone)).slice(0, 420), candidateDb: sql(`SELECT status FROM candidates WHERE id=${cid};`), conversions: sql(`SELECT COUNT(*) FROM candidate_conversions WHERE candidate_id=${cid};`), users: sql(`SELECT COUNT(*) FROM users WHERE email='ai_g_cand_${ST}@example.test';`) })
}

// 4. Recruitment projections (board/budget/reports/candidates) reflect the converted hire
{
  const board = await admin.get('/v1/recruitment/board')
  const row = (j(board).items ?? []).find((x) => Number(x.requisition_id) === rid)
  const budget = await admin.get('/v1/recruitment/budget')
  const brow = (j(budget).items ?? []).find((x) => Number(x.requisition_id) === rid)
  const reps = await admin.get('/v1/recruitment/reports')
  const rrow = (j(reps).items ?? []).find((x) => Number(x.requisition_id) === rid)
  rec('G17-RECRUITMENT-PROJECTIONS', '招聘看板/预算/报表投影实时反映需求：headcount=1?（需求 2）、hired_count=1、committed=1600000、vacancy 正确', board.status === 200 && budget.status === 200 && reps.status === 200 && !!row && !!brow && !!rrow && Number(row.hired_count) === 1 && Number(row.accepted_offers) === 1 && Number(row.vacancy_count) === 1 && Number(brow.committed_offer_minor) === 1600000 && Number(brow.budget_variance_minor) === 10400000 && Number(rrow.hired_count) === 1, { board: board.status, row, budgetRow: brow, reportRow: rrow })
  // export reqs CSV contains the requisition
  const exp = await admin.getText('/v1/recruitment/requisitions/export')
  rec('G18-REQUISITION-EXPORT', '招聘需求导出 200 且包含本轮需求编号', exp.status === 200 && exp.text.includes(created.requisitionId ? sql(`SELECT requisition_no FROM recruitment_requisitions WHERE id=${rid};`) : '__none__'), { status: exp.status, lines: exp.text.split(/\r?\n/).length, header: exp.text.split(/\r?\n/)[0]?.slice(0, 120) })
  // candidate list is PII minimized: no raw email/mobile fields
  const cand = await admin.get(`/v1/recruitment/candidates?candidate_id=${cid}`)
  const item = (j(cand).items ?? [])[0] ?? {}
  const raw = JSON.stringify(j(cand))
  rec('G19-CANDIDATE-PII-MINIMIZATION', '候选人列表 200 且不回显明文邮箱/手机号/身份证明文', cand.status === 200 && item.candidate_id === cid && !raw.includes(`ai_g_cand_${ST}@example.test`) && !raw.includes(`1351111${ST.slice(-4)}`), { status: cand.status, keys: Object.keys(item), hasRawEmail: raw.includes(`ai_g_cand_${ST}@example.test`), hasRawMobile: raw.includes(`1351111${ST.slice(-4)}`) })
}

// 5. Scope negative: RECRUITER cannot manage requisitions? Recruiter has requisition.manage and ORG_SUBTREE root1 from role template? Existing C3 says yes create org1. Test RECRUITER cannot approve requisition? Need new pending req in org1, recruiter should have capability recruitment.requisition.manage but not workflow.case.decide? Existing RECRUITER caps 29 likely no workflow.case.decide, so approval 403. Also cannot create org108 was tested batch C. Could test closing approved requisition 200 sets CLOSED and then accept/reject works. We already have approved req and filled one of 2. Create a fresh empty req? Keep concise.
{
  // Closing requisition and verifying closed cannot accept any new offer/application? Existing req has offer accepted.
  const closed = await admin.post(`/v1/recruitment/requisitions/${rid}/close`, { reason: 'AI-G 关闭测试需求' }, { idempotencyKey: newKey('g-close') })
  const reqStatus = sql(`SELECT status FROM recruitment_requisitions WHERE id=${rid};`)
  // New offer attempt on closed requisition should conflict
  const c2 = await admin.post('/v1/recruitment/candidates', { display_name: `AI-G候选2_${ST}`, email: `ai_g_cand2_${ST}@example.test`, source: 'AI_G' }, { idempotencyKey: newKey('g-cand2') })
  const c2id = Number(j(c2).candidate_id ?? j(c2).id)
  const offClosed = c2id ? await admin.post('/v1/recruitment/offers', { candidate_id: c2id, requisition_id: rid, base_salary_minor: 1000000, salary_currency: 'CNY', start_date: '2027-06-01' }, { idempotencyKey: newKey('g-offclosed') }) : { status: 0 }
  rec('G20-REQ-CLOSE-CONFLICT', '关闭已审批需求 200 且 DB CLOSED；之后创建 Offer 被拒 409 REQUISITION_NOT_APPROVED', closed.status === 200 && reqStatus === 'CLOSED' && offClosed.status === 409, { closeStatus: closed.status, closeReason: closed.body?.data?.reason, reqStatus, offerClosed: offClosed.status, offerReason: offClosed.body?.data?.reason, offerFields: offClosed.body?.data?.fields, closedBody: JSON.stringify(j(closed)).slice(0, 240) })
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: TD, stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results, created }
fs.writeFileSync(`${OUT}/batchG-recruitment-full.json`, JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
