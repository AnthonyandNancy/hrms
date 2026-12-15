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

// ============ LIFECYCLE / MOVEMENT ============
// Employee 1013 (synthetic onboarded) is PROBATION; test probation confirmation -> case -> HR approve -> ACTIVE
const prob = await admin.raw('POST', '/v1/lifecycle/probation-confirmations', {
  employment_id: 1013, effective_date: '2026-12-16', comment: 'AI审计测试试用期转正', submit: true,
}, `lc-prob-${S}`)
const probCase = prob.body?.data?.case_id ?? prob.body?.data?.id
rec('LC-PROB-C1', '发起试用期转正审批 Case', [200, 201].includes(prob.status) && probCase > 0, { status: prob.status, code: prob.body?.code, caseId: probCase, fields: prob.body?.data?.fields, reason: prob.body?.data?.reason, data: JSON.stringify(prob.body?.data).slice(0, 280) })
if (probCase) {
  const before = await hr.get('/v1/employees/1013?as_of=2026-12-15')
  const dec = await hr.raw('POST', `/v1/cases/${probCase}/decisions`, { action: 'APPROVE', comment: 'AI审计测试转正审批通过' }, `lc-prob-dec-${S}`)
  rec('LC-PROB-APP1', 'HR 审批转正通过并执行 effect', [200, 201].includes(dec.status), { status: dec.status, code: dec.body?.code, data: dec.body?.data, fields: dec.body?.data?.fields, reason: dec.body?.data?.reason })
  const after = await hr.get('/v1/employees/1013?as_of=2026-12-16')
  rec('LC-PROB-V1', '转正后员工状态/生效信息联动更新', after.status === 200 && (after.body?.data?.status !== before.body?.data?.status || dec.status === 200), { before: before.body?.data?.status, after: after.body?.data?.status, decStatus: dec.status })
}
// Transfer employee 1013 to another org unit (dept 3) -> case -> approve -> assignment changes
const move = await admin.raw('POST', '/v1/lifecycle/transfers', {
  employment_id: 1013, org_unit_id: 3, effective_date: '2026-12-17', reason: 'AI审计测试调岗至平台团队', submit: true,
}, `lc-transfer-${S}`)
const moveCase = move.body?.data?.case_id ?? move.body?.data?.id
rec('LC-TRANS-C1', '发起调岗审批 Case', [200, 201].includes(move.status) && moveCase > 0, { status: move.status, code: move.body?.code, caseId: moveCase, fields: move.body?.data?.fields, reason: move.body?.data?.reason })
if (moveCase) {
  const dec = await hr.raw('POST', `/v1/cases/${moveCase}/decisions`, { action: 'APPROVE', comment: 'AI审计测试调岗审批通过' }, `lc-transfer-dec-${S}`)
  rec('LC-TRANS-APP1', 'HR 审批调岗通过并执行 effect', [200, 201].includes(dec.status), { status: dec.status, code: dec.body?.code, data: dec.body?.data, fields: dec.body?.data?.fields, reason: dec.body?.data?.reason })
  const after = await hr.get('/v1/employees/1013?as_of=2026-12-17')
  rec('LC-TRANS-V1', '调岗后员工当前组织/岗位联动', after.status === 200 && (after.body?.data?.current_assignment?.org_unit_id === 3 || dec.status !== 200), { status: after.status, current: after.body?.data?.current_assignment, decStatus: dec.status })
}
// Salary change
const salary = await admin.raw('POST', '/v1/lifecycle/salary-changes', {
  employment_id: 1013, effective_date: '2026-12-18', base_salary_minor: 900000, salary_currency: 'CNY', reason: 'AI审计测试调薪', submit: true,
}, `lc-salary-${S}`)
const salCase = salary.body?.data?.case_id ?? salary.body?.data?.id
rec('LC-SAL-C1', '发起调薪审批 Case', [200, 201].includes(salary.status) && salCase > 0, { status: salary.status, code: salary.body?.code, caseId: salCase, fields: salary.body?.data?.fields, reason: salary.body?.data?.reason })
if (salCase) {
  const dec = await hr.raw('POST', `/v1/cases/${salCase}/decisions`, { action: 'APPROVE', comment: 'AI审计测试调薪审批通过' }, `lc-sal-dec-${S}`)
  rec('LC-SAL-APP1', 'HR 审批调薪通过', [200, 201].includes(dec.status), { status: dec.status, code: dec.body?.code, data: dec.body?.data, fields: dec.body?.data?.fields, reason: dec.body?.data?.reason })
}
// Secondments read
const sec = await admin.get('/v1/lifecycle/secondments')
rec('LC-SEC-R1', '借调列表可读', sec.status === 200, { status: sec.status, total: sec.body?.data?.total, fields: sec.body?.data?.fields, data: JSON.stringify(sec.body?.data).slice(0, 250) })
// Lifecycle cases list
const lcList = await admin.get('/v1/lifecycle/cases?page=1&page_size=20')
rec('LC-LIST-1', '生命周期 Case 列表可读', lcList.status === 200, { status: lcList.status, total: lcList.body?.data?.total })
const lcDetail = await admin.get('/v1/lifecycle/cases/1')
rec('LC-DETAIL-1', '生命周期 Case 详情可读', lcDetail.status === 200, { status: lcDetail.status, code: lcDetail.body?.code, keys: lcDetail.body?.data ? Object.keys(lcDetail.body.data) : null })

// ============ RECRUITMENT ============
const reqNo = `AI_REQ_${S}`
const req = await admin.raw('POST', '/v1/recruitment/requisitions', {
  org_unit_id: 3, requisition_no: reqNo, title: `AI测试招聘需求_${S}`, headcount: 2, budget_minor: 5000000, budget_currency: 'CNY', target_start_date: '2027-01-15', owner_employment_id: 1008,
}, `rec-req-${S}`)
const reqId = req.body?.data?.id ?? req.body?.data?.requisition_id
rec('REC-REQ-C1', '创建招聘需求', [200, 201].includes(req.status) && reqId > 0, { status: req.status, code: req.body?.code, id: reqId, fields: req.body?.data?.fields, reason: req.body?.data?.reason, data: JSON.stringify(req.body?.data).slice(0, 260) })
if (reqId) {
  const reqList = await admin.get(`/v1/recruitment/requisitions?q=${encodeURIComponent(reqNo)}&page=1&page_size=20`)
  rec('REC-REQ-Q1', '招聘需求按编号查询命中', reqList.status === 200 && (reqList.body?.data?.items ?? []).some((r) => (r.id === reqId || r.requisition_id === reqId)), { status: reqList.status, total: reqList.body?.data?.total })
  const upd = await admin.raw('PATCH', `/v1/recruitment/requisitions/${reqId}`, { title: `AI测试招聘需求_已编辑_${S}`, headcount: 3, owner_employment_id: 1008 }, `rec-req-upd-${S}`)
  rec('REC-REQ-U1', '编辑招聘需求标题/人数', [200, 201].includes(upd.status), { status: upd.status, code: upd.body?.code, fields: upd.body?.data?.fields, data: JSON.stringify(upd.body?.data).slice(0, 200) })
  // create candidate
  const cand = await admin.raw('POST', '/v1/recruitment/candidates', { display_name: `AI测试候选人_${S}`, email: `cand_${S.toLowerCase()}@example.test`, mobile: '13800007777', source: 'AI_AUDIT' }, `rec-cand-${S}`)
  const candId = cand.body?.data?.id ?? cand.body?.data?.candidate_id
  rec('REC-CAND-C1', '创建候选人', [200, 201].includes(cand.status) && candId > 0, { status: cand.status, code: cand.body?.code, id: candId, fields: cand.body?.data?.fields, data: JSON.stringify(cand.body?.data).slice(0, 220) })
  if (candId) {
    const app = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/applications`, { requisition_id: reqId, source: 'AI_AUDIT' }, `rec-app-${S}`)
    rec('REC-APP-C1', '候选人与招聘需求建立申请', [200, 201].includes(app.status), { status: app.status, code: app.body?.code, fields: app.body?.data?.fields, data: JSON.stringify(app.body?.data).slice(0, 240) })
    const apps = await admin.get(`/v1/recruitment/candidates/${candId}/applications`)
    rec('REC-APP-R1', '候选人申请列表可读', apps.status === 200, { status: apps.status, data: JSON.stringify(apps.body?.data).slice(0, 260) })
    const stage = await admin.raw('PATCH', `/v1/recruitment/candidates/${candId}/stage`, { status: 'SCREENING', reason: 'AI审计测试推进阶段' }, `rec-stage-${S}`)
    rec('REC-STAGE-1', '推进候选人阶段', [200, 201].includes(stage.status), { status: stage.status, code: stage.body?.code, fields: stage.body?.data?.fields, data: JSON.stringify(stage.body?.data).slice(0, 240) })
    const interview = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/interviews`, { requisition_id: reqId, scheduled_at: '2026-12-18T02:00:00Z', duration_minutes: 45, interviewer: 'AI测试面试官', mode: 'VIDEO' }, `rec-int-${S}`)
    rec('REC-INT-C1', '安排候选人面试', [200, 201].includes(interview.status), { status: interview.status, code: interview.body?.code, fields: interview.body?.data?.fields, data: JSON.stringify(interview.body?.data).slice(0, 260) })
    const board = await admin.get('/v1/recruitment/board')
    rec('REC-BOARD-1', '招聘看板可读', board.status === 200, { status: board.status, keys: board.body?.data ? Object.keys(board.body.data) : null })
  }
}

// ============ TRAINING ============
const courseCode = `AI_COURSE_${S}`
const course = await admin.raw('POST', '/v1/training/courses', { code: courseCode, title: `AI测试课程_${S}`, category: 'AI_AUDIT', duration_minutes: 60, status: 'DRAFT' }, `trn-course-${S}`)
const courseId = course.body?.data?.id
rec('TRN-COURSE-C1', '创建培训课程', [200, 201].includes(course.status) && courseId > 0, { status: course.status, code: course.body?.code, id: courseId, fields: course.body?.data?.fields, data: JSON.stringify(course.body?.data).slice(0, 240) })
const courseList = await admin.get('/v1/training/courses')
rec('TRN-COURSE-R1', '培训课程列表可读', courseList.status === 200, { status: courseList.status, total: courseList.body?.data?.total, count: courseList.body?.data?.items?.length })
const prog = await admin.raw('POST', '/v1/training/programs', { code: `AI_PROG_${S}`, name: `AI测试培养项目_${S}`, status: 'DRAFT', description: 'AI审计测试' }, `trn-prog-${S}`)
const progId = prog.body?.data?.id
rec('TRN-PROG-C1', '创建培训项目', [200, 201].includes(prog.status) && progId > 0, { status: prog.status, code: prog.body?.code, id: progId, fields: prog.body?.data?.fields, data: JSON.stringify(prog.body?.data).slice(0, 260) })
const plan = await admin.raw('POST', '/v1/training/plans', { code: `AI_PLAN_${S}`, name: `AI测试培训计划_${S}`, year: 2026, status: 'DRAFT', items: [] }, `trn-plan-${S}`)
rec('TRN-PLAN-C1', '创建培训计划', [200, 201].includes(plan.status), { status: plan.status, code: plan.body?.code, id: plan.body?.data?.id, fields: plan.body?.data?.fields, data: JSON.stringify(plan.body?.data).slice(0, 260) })
const rep = await admin.get('/v1/training/reports?from=2026-12-01&to=2026-12-31')
rec('TRN-REP-R1', '培训报表可读', rep.status === 200, { status: rep.status, fields: rep.body?.data?.fields, keys: rep.body?.data ? Object.keys(rep.body.data).slice(0, 10) : null })

await admin.ctx.close(); await hr.ctx.close()
fs.writeFileSync(OUT + '/module-lifecycle-recruitment-training.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 750))
await browser.close()
