import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 370)) }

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
      const ct = rr.headers()['content-type'] ?? ''
      return { status: rr.status(), body: b, contentType: ct }
    },
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b } },
  }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const S = 'AI_TEST_20261215'

// Recruitment opening with channel
const opening = await admin.raw('POST', '/v1/recruitment/requisitions/1/openings', { channel: 'INTERNAL' }, `rec3-open-${S}`)
rec('REC3-OPEN-C1', '发布招聘职位开口（channel=INTERNAL）', [200, 201].includes(opening.status), { status: opening.status, code: opening.body?.code, fields: opening.body?.data?.fields, data: JSON.stringify(opening.body?.data).slice(0, 240) })
const openList = await admin.get('/v1/recruitment/requisitions/1/openings')
rec('REC3-OPEN-R1', '招聘开口列表可读', openList.status === 200, { status: openList.status, total: openList.body?.data?.total, data: JSON.stringify(openList.body?.data).slice(0, 240) })
const exp = await admin.ctx.request.get(`${BASE}/v1/recruitment/requisitions/export`, { headers: { Accept: 'text/csv' } })
const expTxt = await exp.text()
rec('REC3-EXP-R1', '招聘需求导出 CSV', exp.status() === 200 && (exp.headers()['content-type'] ?? '').includes('text/csv'), { status: exp.status(), contentType: exp.headers()['content-type'], len: expTxt.length, preview: expTxt.slice(0, 120) })
// Offer approval case 10
const offerCase = 10
const decOffer = await admin.raw('POST', `/v1/cases/${offerCase}/decisions`, { action: 'APPROVE', comment: 'AI审计测试Offer审批' }, `rec3-offer-dec-${S}`)
rec('REC3-OFFER-APP1', '审批 Offer 生成 Case', [200, 201].includes(decOffer.status), { status: decOffer.status, code: decOffer.body?.code, data: decOffer.body?.data, fields: decOffer.body?.data?.fields, reason: decOffer.body?.data?.reason })
const offers = await admin.get('/v1/recruitment/offers')
rec('REC3-OFFER-R1', 'Offer 列表可读', offers.status === 200, { status: offers.status, total: offers.body?.data?.total })

// ===== TRAINING =====
const course = await admin.raw('POST', '/v1/training/courses', { code: `AI_COURSE_${S}`, title: `AI测试课程_${S}`, instructor: 'AI测试讲师', delivery_mode: 'ONLINE', duration_minutes: 60, status: 'ACTIVE' }, `trn3-course-${S}`)
const courseId = course.body?.data?.id ?? course.body?.data?.course_id
rec('TRN3-COURSE-C1', '创建培训课程', [200, 201].includes(course.status), { status: course.status, code: course.body?.code, id: courseId, fields: course.body?.data?.fields, data: JSON.stringify(course.body?.data).slice(0, 260) })
const prog = await admin.raw('POST', '/v1/training/programs', { code: `AI_PROG_${S}`, title: `AI测试培养项目_${S}`, default_capacity: 20 }, `trn3-prog-${S}`)
const progId = prog.body?.data?.id ?? prog.body?.data?.program_id
rec('TRN3-PROG-C1', '创建培训项目', [200, 201].includes(prog.status), { status: prog.status, code: prog.body?.code, id: progId, fields: prog.body?.data?.fields, data: JSON.stringify(prog.body?.data).slice(0, 260) })
const plan = await admin.raw('POST', '/v1/training/plans', { code: `AI_PLAN_${S}`, title: `AI测试培训计划_${S}`, year: 2026, budget_cents: 1000000, currency: 'CNY', status: 'ACTIVE' }, `trn3-plan-${S}`)
const planId = plan.body?.data?.id ?? plan.body?.data?.plan_id
rec('TRN3-PLAN-C1', '创建培训计划', [200, 201].includes(plan.status), { status: plan.status, code: plan.body?.code, id: planId, fields: plan.body?.data?.fields, data: JSON.stringify(plan.body?.data).slice(0, 260) })
if (progId && courseId) {
  const sess = await admin.raw('POST', '/v1/training/sessions', { program_id: progId, plan_id: planId ?? null, course_id: courseId, starts_on: '2026-12-20', ends_on: '2026-12-20', starts_at: '2026-12-20T01:00:00Z', ends_at: '2026-12-20T03:00:00Z', capacity: 20, location: 'AI测试教室' }, `trn3-sess-${S}`)
  const sessId = sess.body?.data?.id ?? sess.body?.data?.session_id
  rec('TRN3-SESS-C1', '创建培训场次', [200, 201].includes(sess.status), { status: sess.status, code: sess.body?.code, id: sessId, fields: sess.body?.data?.fields, data: JSON.stringify(sess.body?.data).slice(0, 260) })
  if (sessId) {
    const enr = await admin.raw('POST', '/v1/training/enrollments', { session_id: sessId, employment_id: 1013 }, `trn3-enr-${S}`)
    const enrId = enr.body?.data?.id ?? enr.body?.data?.enrollment_id
    rec('TRN3-ENR-C1', '为员工报名培训场次', [200, 201].includes(enr.status), { status: enr.status, code: enr.body?.code, id: enrId, fields: enr.body?.data?.fields, data: JSON.stringify(enr.body?.data).slice(0, 260) })
    if (enrId) {
      const chk = await admin.raw('POST', `/v1/training/sessions/${sessId}/checkins`, { employment_id: 1013, checked_in_at: '2026-12-20T01:05:00Z' }, `trn3-chk-${S}`)
      rec('TRN3-CHK-C1', '培训签到', [200, 201].includes(chk.status), { status: chk.status, code: chk.body?.code, fields: chk.body?.data?.fields, data: JSON.stringify(chk.body?.data).slice(0, 260) })
      const exam = await admin.raw('POST', '/v1/training/exams', { course_id: courseId, session_id: sessId, code: `AI_EXAM_${S}`, title: `AI测试考试_${S}`, passing_score: 60, max_score: 100, publish: true }, `trn3-exam-${S}`)
      const examId = exam.body?.data?.id ?? exam.body?.data?.exam_id
      rec('TRN3-EXAM-C1', '创建并发布培训考试', [200, 201].includes(exam.status), { status: exam.status, code: exam.body?.code, id: examId, fields: exam.body?.data?.fields, data: JSON.stringify(exam.body?.data).slice(0, 260) })
      if (examId) {
        const att = await admin.raw('POST', `/v1/training/exams/${examId}/attempts`, { enrollment_id: enrId, score: 85, answers: [] }, `trn3-att-${S}`)
        rec('TRN3-ATT-C1', '提交考试作答并判定通过', [200, 201].includes(att.status), { status: att.status, code: att.body?.code, fields: att.body?.data?.fields, data: JSON.stringify(att.body?.data).slice(0, 260) })
      }
      const comp = await admin.raw('POST', `/v1/training/enrollments/${enrId}/complete`, { attended: true, completion_result: 'PASS', score: 85, completed_on: '2026-12-20' }, `trn3-comp-${S}`)
      rec('TRN3-COMP-C1', '完成培训报名', [200, 201].includes(comp.status), { status: comp.status, code: comp.body?.code, fields: comp.body?.data?.fields, data: JSON.stringify(comp.body?.data).slice(0, 260) })
      const enrList = await admin.get('/v1/training/enrollments')
      rec('TRN3-ENR-R1', '培训报名列表可读', enrList.status === 200, { status: enrList.status, total: enrList.body?.data?.total })
      const rep = await admin.get('/v1/training/reports?from=2026-12-01&to=2026-12-31')
      rec('TRN3-REP-R1', '培训报表可读', rep.status === 200, { status: rep.status })
    }
  }
}
await admin.ctx.close()
fs.writeFileSync(OUT + '/module-recruitment-training3.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 750))
await browser.close()
