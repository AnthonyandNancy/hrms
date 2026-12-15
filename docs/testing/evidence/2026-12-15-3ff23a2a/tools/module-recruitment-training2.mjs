import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 380)) }

async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username: u, password: p } })
  const j = await r.json()
  if (r.status() !== 200) throw new Error(`${u} login ${r.status()}`)
  const t = j.data.csrf_token
  return {
    ctx,
    raw: async (m, url, d, key) => {
      const h = { Accept: 'application/json', 'X-CSRF-Token': t }
      if (d !== undefined) h['Content-Type'] = 'application/json'
      if (key) h['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined })
      let b = null; try { b = await rr.json() } catch {}
      return { status: rr.status(), body: b }
    },
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b } },
  }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const S = 'AI_TEST_20261215'

// ===== RECRUITMENT =====
// Requisition #1 exists PENDING_APPROVAL with case_id; find case
const rl = await admin.get('/v1/recruitment/requisitions?q=AI_REQ_' + S)
const reqRow = (rl.body?.data?.items ?? [])[0]
const reqId = reqRow?.requisition_id ?? reqRow?.id ?? 1
const reqCase = reqRow?.case_id
rec('REC2-REQ-R1', '招聘需求可查询且带审批 Case', rl.status === 200 && !!reqRow, { status: rl.status, reqId, reqCase, statusField: reqRow?.status })
let approved = false
if (reqCase) {
  const dec = await hr.raw('POST', `/v1/cases/${reqCase}/decisions`, { action: 'APPROVE', comment: 'AI审计测试招聘需求审批通过' }, `rec-req-dec-${S}`)
  rec('REC2-REQ-APP1', 'HR 审批招聘需求 Case', [200, 201].includes(dec.status), { status: dec.status, code: dec.body?.code, data: dec.body?.data, fields: dec.body?.data?.fields, reason: dec.body?.data?.reason })
  approved = [200, 201].includes(dec.status)
  if (!approved) {
    // try admin override with reason
    const dec2 = await admin.raw('POST', `/v1/cases/${reqCase}/decisions`, { action: 'APPROVE', comment: 'AI审计测试管理员审批招聘需求', reason: 'AI审计测试管理员覆盖审批原因说明超过十字' }, `rec-req-dec2-${S}`)
    rec('REC2-REQ-APP2', '管理员按覆盖契约审批招聘需求', [200, 201].includes(dec2.status), { status: dec2.status, code: dec2.body?.code, data: dec2.body?.data, fields: dec2.body?.data?.fields, reason: dec2.body?.data?.reason })
    approved = [200, 201].includes(dec2.status)
  }
}
const rl2 = await admin.get('/v1/recruitment/requisitions?q=AI_REQ_' + S)
const reqAfter = (rl2.body?.data?.items ?? [])[0]
rec('REC2-REQ-V1', '审批后招聘需求状态为 APPROVED', reqAfter?.status === 'APPROVED', { statusField: reqAfter?.status, case_id: reqAfter?.case_id })
if (approved) {
  const candRow = (await admin.get('/v1/recruitment/candidates?q=AI测试候选人')).body?.data?.items?.[0]
  const candId = candRow?.candidate_id ?? candRow?.id ?? 1
  const app = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/applications`, { requisition_id: reqId, source: 'AI_AUDIT' }, `rec2-app-${S}`)
  rec('REC2-APP-C1', '已批准需求下建立候选人申请', [200, 201].includes(app.status), { status: app.status, code: app.body?.code, fields: app.body?.data?.fields, data: JSON.stringify(app.body?.data).slice(0, 260) })
  const apps = await admin.get(`/v1/recruitment/candidates/${candId}/applications`)
  const appId = (apps.body?.data?.items ?? [])[0]?.application_id ?? (apps.body?.data?.items ?? [])[0]?.id
  rec('REC2-APP-R1', '候选人申请列表回显', apps.status === 200 && (apps.body?.data?.items?.length ?? 0) >= 1, { status: apps.status, total: apps.body?.data?.total, items: apps.body?.data?.items?.slice(0, 2) })
  const stage = await admin.raw('PATCH', `/v1/recruitment/candidates/${candId}/stage`, { status: 'SCREENING', application_id: appId ?? null, requisition_id: reqId, reason: 'AI审计测试推进筛选' }, `rec2-stage-${S}`)
  rec('REC2-STAGE-1', '推进候选人阶段', [200, 201].includes(stage.status), { status: stage.status, code: stage.body?.code, fields: stage.body?.data?.fields, data: JSON.stringify(stage.body?.data).slice(0, 240) })
  const intr = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/interviews`, { requisition_id: reqId, scheduled_at: '2026-12-18T02:00:00Z', duration_minutes: 45, interviewer: 'AI测试面试官', mode: 'VIDEO' }, `rec2-int-${S}`)
  rec('REC2-INT-C1', '安排候选人面试', [200, 201].includes(intr.status), { status: intr.status, code: intr.body?.code, fields: intr.body?.data?.fields, data: JSON.stringify(intr.body?.data).slice(0, 260) })
  const intrList = await admin.get(`/v1/recruitment/candidates/${candId}/interviews`)
  rec('REC2-INT-R1', '面试列表回显', intrList.status === 200 && (intrList.body?.data?.items?.length ?? 0) >= 1, { status: intrList.status, total: intrList.body?.data?.total })
  // Offer
  const offer = await admin.raw('POST', '/v1/recruitment/offers', { candidate_id: candId, requisition_id: reqId, base_salary_minor: 900000, salary_currency: 'CNY', start_date: '2027-01-15' }, `rec2-offer-${S}`)
  rec('REC2-OFFER-C1', '创建 Offer 并生成审批 Case', [200, 201].includes(offer.status), { status: offer.status, code: offer.body?.code, offerId: offer.body?.data?.offer_id, caseId: offer.body?.data?.case_id, fields: offer.body?.data?.fields, data: JSON.stringify(offer.body?.data).slice(0, 260) })
  // Requisition openings + board + export
  const opening = await admin.raw('POST', `/v1/recruitment/requisitions/${reqId}/openings`, { title: `AI测试岗位发布_${S}`, openings: 1, status: 'OPEN' }, `rec2-open-${S}`)
  rec('REC2-OPEN-C1', '发布招聘职位开口', [200, 201].includes(opening.status), { status: opening.status, code: opening.body?.code, fields: opening.body?.data?.fields, data: JSON.stringify(opening.body?.data).slice(0, 220) })
  const board = await admin.get('/v1/recruitment/board')
  rec('REC2-BOARD-R1', '招聘看板可读', board.status === 200, { status: board.status, total: board.body?.data?.total })
  const exp = await admin.get('/v1/recruitment/requisitions/export')
  rec('REC2-EXP-R1', '招聘需求导出 CSV', exp.status === 200 && (exp.headers()['content-type'] ?? '').includes('text/csv'), { status: exp.status, contentType: exp.headers()['content-type'], len: (await exp.text()).length })
}

// ===== TRAINING =====
const course = await admin.raw('POST', '/v1/training/courses', { code: `AI_COURSE_${S}`, title: `AI测试课程_${S}`, instructor: 'AI测试讲师', delivery_mode: 'ONLINE', duration_minutes: 60, status: 'ACTIVE' }, `trn2-course-${S}`)
const courseId = course.body?.data?.id
rec('TRN2-COURSE-C1', '创建培训课程', [200, 201].includes(course.status), { status: course.status, code: course.body?.code, id: courseId, fields: course.body?.data?.fields, data: JSON.stringify(course.body?.data).slice(0, 260) })
const prog = await admin.raw('POST', '/v1/training/programs', { code: `AI_PROG_${S}`, title: `AI测试培养项目_${S}`, default_capacity: 20 }, `trn2-prog-${S}`)
const progId = prog.body?.data?.id ?? prog.body?.data?.program_id
rec('TRN2-PROG-C1', '创建培训项目', [200, 201].includes(prog.status), { status: prog.status, code: prog.body?.code, id: progId, fields: prog.body?.data?.fields, data: JSON.stringify(prog.body?.data).slice(0, 260) })
const plan = await admin.raw('POST', '/v1/training/plans', { code: `AI_PLAN_${S}`, title: `AI测试培训计划_${S}`, year: 2026, budget_cents: 1000000, currency: 'CNY', status: 'ACTIVE' }, `trn2-plan-${S}`)
rec('TRN2-PLAN-C1', '创建培训计划', [200, 201].includes(plan.status), { status: plan.status, code: plan.body?.code, id: plan.body?.data?.id, fields: plan.body?.data?.fields, data: JSON.stringify(plan.body?.data).slice(0, 260) })
if (progId && courseId) {
  const sess = await admin.raw('POST', '/v1/training/sessions', { program_id: progId, course_id: courseId, starts_on: '2026-12-20', ends_on: '2026-12-20', starts_at: '2026-12-20T01:00:00Z', ends_at: '2026-12-20T03:00:00Z', capacity: 20, location: 'AI测试教室' }, `trn2-sess-${S}`)
  const sessId = sess.body?.data?.id ?? sess.body?.data?.session_id
  rec('TRN2-SESS-C1', '创建培训场次', [200, 201].includes(sess.status), { status: sess.status, code: sess.body?.code, id: sessId, fields: sess.body?.data?.fields, data: JSON.stringify(sess.body?.data).slice(0, 260) })
  if (sessId) {
    const enr = await admin.raw('POST', '/v1/training/enrollments', { session_id: sessId, employment_id: 1013 }, `trn2-enr-${S}`)
    const enrId = enr.body?.data?.id ?? enr.body?.data?.enrollment_id
    rec('TRN2-ENR-C1', '为员工报名培训场次', [200, 201].includes(enr.status), { status: enr.status, code: enr.body?.code, id: enrId, fields: enr.body?.data?.fields, data: JSON.stringify(enr.body?.data).slice(0, 260) })
    if (enrId) {
      const chk = await admin.raw('POST', `/v1/training/sessions/${sessId}/checkins`, { enrollment_id: enrId, employment_id: 1013, checked_in_at: '2026-12-20T01:05:00Z', method: 'MANUAL' }, `trn2-chk-${S}`)
      rec('TRN2-CHK-C1', '培训签到', [200, 201].includes(chk.status), { status: chk.status, code: chk.body?.code, fields: chk.body?.data?.fields, data: JSON.stringify(chk.body?.data).slice(0, 260) })
      const exams = await admin.get('/v1/training/exams')
      rec('TRN2-EXAM-R1', '培训考试列表可读', exams.status === 200, { status: exams.status, total: exams.body?.data?.total })
      const rep = await admin.get('/v1/training/reports?from=2026-12-01&to=2026-12-31')
      rec('TRN2-REP-R1', '培训报表可读', rep.status === 200, { status: rep.status })
    }
  }
}

await admin.ctx.close(); await hr.ctx.close()
fs.writeFileSync(OUT + '/module-recruitment-training2.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 750))
await browser.close()
