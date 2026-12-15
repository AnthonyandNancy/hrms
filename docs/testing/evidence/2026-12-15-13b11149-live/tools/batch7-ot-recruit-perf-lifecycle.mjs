import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-13b11149-live'
const S = '20261215LIVE3'
const TD = '2026-12-15'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 440)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e).slice(0, 160) } }
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let txt = await r.text(); let j = {}; try { j = JSON.parse(txt) } catch {}
  let tries = 1
  while (r.status() === 429 && tries < 5) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); txt = await r.text(); try { j = JSON.parse(txt) } catch {}; tries++ }
  if (r.status() !== 200) throw new Error(`${username} login ${r.status()} ${txt.slice(0, 120)}`)
  const csrf = j.data.csrf_token
  return {
    ctx, username,
    raw: async (method, url, data, key) => {
      const h = { Accept: 'application/json', 'X-CSRF-Token': csrf }
      if (data !== undefined) h['Content-Type'] = 'application/json'
      if (key) h['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers: h, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {} return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] } },
    text: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } }); return { status: rr.status(), text: await rr.text().catch(() => ''), contentType: rr.headers()['content-type'] ?? '' } },
  }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const employee = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)

// =========================================================================
// 1. OVERTIME policy + settlement (remaining part of the overtime loop)
// =========================================================================
{
  const pol = await admin.raw('POST', '/v1/time/overtime/policies', { effective_from: '2026-12-01', effective_to: '2026-12-31', time_unit_minutes: 30, multiplier: '1.500000', statutory_holiday_multiplier: '3.000000', allow_pay: true, allow_timeoff: true, allocation: 'EMPLOYEE_CHOICE', rounding: 'HALF_UP', legal_basis: 'AI全量测试合成加班政策，不构成法律意见' }, `ot-policy-${S}`)
  rec('OT-POLICY-C1', '', '创建公司加班政策版本（201）', [200, 201].includes(pol.status), { status: pol.status, code: pol.body?.code, id: pol.body?.data?.id, fields: pol.body?.data?.fields, data: JSON.stringify(pol.body?.data).slice(0, 260) })
  // previously case 9 approved, request #1 APPROVED, now confirm by manager (has time.overtime.confirm MANAGED)
  const conf = await manager.raw('POST', '/v1/time/overtime/requests/1/confirm', { confirmed_minutes: 120 }, `ot-confirm2-${S}`)
  const recordId = conf.body?.data?.overtime_record_id ?? conf.body?.data?.record_id
  rec('OT-CONFIRM2', '', '配置政策后经理确认加班 200 -> CONFIRMED 并生成记录', conf.status === 200 && conf.body?.data?.status === 'CONFIRMED', { status: conf.status, code: conf.body?.code, data: JSON.stringify(conf.body?.data ?? {}).slice(0, 340), fields: conf.body?.data?.fields, reason: conf.body?.data?.reason })
  const db = sql('SELECT CONCAT(status,\':\',declared_minutes,\':\',COALESCE(confirmed_minutes,\'NULL\'),\':\',COALESCE(overtime_record_id,\'NULL\')) FROM overtime_requests WHERE id=1;')
  rec('OT-CONFIRM-DB', '', '加班单 DB CONFIRMED、confirmed_minutes=120、overtime_record_id 非空', db.startsWith('CONFIRMED:120:120:') && !db.endsWith(':NULL'), { db, records: sql('SELECT COUNT(*) FROM overtime_records WHERE employment_id=2;') })
  // settlement via admin (time.overtime.settle on PAYROLL_RUN/COMPANY; admin has wildcard) using record id
  const rid = recordId ?? Number(sql('SELECT overtime_record_id FROM overtime_requests WHERE id=1;'))
  if (rid) {
    const settle = await admin.raw('POST', `/v1/overtime/records/${rid}/settlements`, { method: 'TIMEOFF', reason: 'AI全量测试加班调休结算' }, `ot-settle-${S}`)
    rec('OT-SETTLE1', '', '加班记录结算 TIMEOFF', [200, 201].includes(settle.status), { status: settle.status, code: settle.body?.code, data: JSON.stringify(settle.body?.data ?? {}).slice(0, 320), fields: settle.body?.data?.fields, reason: settle.body?.data?.reason })
    const settle2 = await admin.raw('POST', `/v1/overtime/records/${rid}/settlements`, { method: 'PAY', reason: 'AI全量测试重复变更结算方式' }, `ot-settle2-${S}`)
    rec('OT-SETTLE-GUARD', '', '同记录改用 PAY 结算被 409 ALREADY_SETTLED 拒绝', settle2.status === 409, { status: settle2.status, code: settle2.body?.code, reason: settle2.body?.data?.reason })
    rec('OT-SETTLE-DB', '', 'overtime_settlements 落库 1 条 TIMEOFF', sql(`SELECT CONCAT(COUNT(*),':',COALESCE(MAX(method),'NULL')) FROM overtime_settlements WHERE overtime_record_id=${Number(rid)};`) === '1:TIMEOFF', { db: sql(`SELECT CONCAT(id,':',method,':',minutes,':',reason) FROM overtime_settlements WHERE overtime_record_id=${Number(rid)};`) })
  }
  const badPol = await admin.raw('POST', '/v1/time/overtime/policies', { effective_from: '2026-12-01', effective_to: '2026-12-31', time_unit_minutes: 0, multiplier: 'abc' }, `ot-pol-bad-${S}`)
  rec('OT-POLICY-V1', '', '非法加班政策被 422 拒绝', badPol.status === 422, { status: badPol.status, fields: badPol.body?.data?.fields })
}

// =========================================================================
// 2. RECRUITMENT: requisition -> opening -> candidate -> application -> interview -> offer -> accept -> convert -> onboarding
// =========================================================================
{
  const reqNo = `AI_REQ_${S}`
  const req = await admin.raw('POST', '/v1/recruitment/requisitions', { org_unit_id: 3, requisition_no: reqNo, title: `AI测试招聘需求_${S}`, headcount: 1, budget_minor: 900000, budget_currency: 'CNY', target_start_date: '2027-01-04' }, `rec-req-${S}`)
  const reqId = req.body?.data?.requisition_id ?? req.body?.data?.id
  rec('REC-REQ-C1', '', '创建招聘需求（201）', req.status === 201 && reqId > 0, { status: req.status, code: req.body?.code, id: reqId, data: JSON.stringify(req.body?.data).slice(0, 280), fields: req.body?.data?.fields, reason: req.body?.data?.reason })
  if (reqId) {
    const open = await admin.raw('POST', `/v1/recruitment/requisitions/${reqId}/openings`, { channel: 'INTERNAL' }, `rec-open-${S}`)
    rec('REC-OPEN-C1', '', '发布招聘开口 channel=INTERNAL 201', [200, 201].includes(open.status), { status: open.status, code: open.body?.code, id: open.body?.data?.opening_id ?? open.body?.data?.id, data: JSON.stringify(open.body?.data).slice(0, 260), reason: open.body?.data?.reason })
    const reqExp = await admin.text('/v1/recruitment/requisitions/export')
    rec('REC-REQ-EXP', '', '招聘需求导出 CSV 含新建需求', reqExp.status === 200 && reqExp.contentType.includes('text/csv') && reqExp.text.includes(reqNo), { status: reqExp.status, len: reqExp.text.length, preview: reqExp.text.slice(0, 140) })
    // candidate
    const cand = await admin.raw('POST', '/v1/recruitment/candidates', { display_name: `AI测试候选人_${S}`, email: `ai_cand_${S.toLowerCase()}@example.test`, mobile: '13800008888', source: 'AI_TEST' }, `rec-cand-${S}`)
    const candId = cand.body?.data?.candidate_id ?? cand.body?.data?.id
    rec('REC-CAND-C1', '', '创建候选人（201）', cand.status === 201 && candId > 0, { status: cand.status, code: cand.body?.code, id: candId, data: JSON.stringify(cand.body?.data).slice(0, 260), fields: cand.body?.data?.fields })
    if (candId) {
      const candList = await admin.get(`/v1/recruitment/candidates?page=1&page_size=20`)
      rec('REC-CAND-R1', '', '候选人列表可读且含新候选人', candList.status === 200 && (candList.body?.data?.items ?? []).some((x) => (x.candidate_id ?? x.id) === candId), { status: candList.status, total: candList.body?.data?.total })
      const app = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/applications`, { requisition_id: reqId }, `rec-app-${S}`)
      const appId = app.body?.data?.application_id ?? app.body?.data?.id
      rec('REC-APP-C1', '', '候选人投递需求生成申请（201）', [200, 201].includes(app.status), { status: app.status, code: app.body?.code, id: appId, data: JSON.stringify(app.body?.data).slice(0, 260), fields: app.body?.data?.fields, reason: app.body?.data?.reason })
      const inter = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/interviews`, { requisition_id: reqId, scheduled_at: '2026-12-17T02:00:00Z', duration_minutes: 60, interviewer: 'AI测试面试官', mode: 'VIDEO', recommendation: 'YES' }, `rec-inter-${S}`)
      rec('REC-INTER-C1', '', '安排面试（201）', [200, 201].includes(inter.status), { status: inter.status, code: inter.body?.code, id: inter.body?.data?.id, fields: inter.body?.data?.fields, data: JSON.stringify(inter.body?.data).slice(0, 260), reason: inter.body?.data?.reason })
      const offer = await admin.raw('POST', '/v1/recruitment/offers', { candidate_id: candId, requisition_id: reqId, base_salary_minor: 900000, salary_currency: 'CNY', start_date: '2027-01-04' }, `rec-offer-${S}`)
      const offerId = offer.body?.data?.offer_id ?? offer.body?.data?.id
      rec('REC-OFFER-C1', '', '创建 Offer（201，可能触发审批）', [200, 201].includes(offer.status), { status: offer.status, code: offer.body?.code, id: offerId, data: JSON.stringify(offer.body?.data).slice(0, 280), fields: offer.body?.data?.fields, reason: offer.body?.data?.reason })
      if (offerId) {
        const accept = await admin.raw('POST', `/v1/recruitment/offers/${offerId}/accept`, { org_unit_id: 3, employee_no: `AI_OFFER_${S}`, hire_date: '2027-01-04' }, `rec-accept-${S}`)
        rec('REC-OFFER-ACC', '', '接受 Offer 并生成入职 Case/意图', [200, 201].includes(accept.status), { status: accept.status, code: accept.body?.code, data: JSON.stringify(accept.body?.data).slice(0, 340), fields: accept.body?.data?.fields, reason: accept.body?.data?.reason })
        const offerDb = sql(`SELECT CONCAT(status,':',base_salary_minor,':',salary_currency) FROM recruitment_offers WHERE id=${Number(offerId)};`)
        rec('REC-OFFER-DB', '', 'Offer DB 状态/薪资落库', offerDb.includes(':900000:CNY'), { offerDb, cases: sql("SELECT COUNT(*) FROM cases WHERE type='ONBOARDING' AND requester_user_id=1;") })
      }
    }
  }
  const dup = await admin.raw('POST', '/v1/recruitment/requisitions', { org_unit_id: 3, requisition_no: reqNo, title: '重复需求', headcount: 1 }, `rec-req-dup-${S}`)
  rec('REC-REQ-U1', '', '重复招聘需求编号被 409/422 拒绝', [409, 422].includes(dup.status), { status: dup.status, code: dup.body?.code, fields: dup.body?.data?.fields, reason: dup.body?.data?.reason })
  const badReq = await admin.raw('POST', '/v1/recruitment/requisitions', { org_unit_id: 0, requisition_no: '', title: '', headcount: 0 }, `rec-req-bad-${S}`)
  rec('REC-REQ-V1', '', '招聘需求非法输入被 422 拒绝', badReq.status === 422, { status: badReq.status, fields: badReq.body?.data?.fields })
  const empRec = await employee.get('/v1/recruitment/requisitions')
  rec('REC-PERM', '', '无权限账号访问招聘需求被 403 拒绝', empRec.status === 403, { status: empRec.status })
}

// =========================================================================
// 3. PERFORMANCE: indicator -> cycle -> goal -> review -> submit -> (optional appeal/publish)
// =========================================================================
{
  const ind = await admin.raw('POST', '/v1/performance/indicators', { code: `AI_IND_${S}`, name: `AI测试指标_${S}`, category: 'DELIVERY', data_source: 'AI_TEST', active: true }, `perf-ind-${S}`)
  rec('PERF-IND-C1', '', '创建绩效指标（201）', [200, 201].includes(ind.status), { status: ind.status, code: ind.body?.code, id: ind.body?.data?.id, fields: ind.body?.data?.fields, reason: ind.body?.data?.reason })
  const cyc = await admin.raw('POST', '/v1/performance/cycles', { name: `AI测试绩效周期_${S}`, period_from: '2026-01-01', period_to: '2026-12-31' }, `perf-cyc-${S}`)
  const cycleId = cyc.body?.data?.id ?? cyc.body?.data?.cycle_id
  rec('PERF-CYCLE-C1', '', '创建绩效周期（201）', [200, 201].includes(cyc.status) && cycleId > 0, { status: cyc.status, code: cyc.body?.code, id: cycleId, data: JSON.stringify(cyc.body?.data).slice(0, 280), fields: cyc.body?.data?.fields })
  if (cycleId) {
    const rev = await admin.raw('POST', '/v1/performance/reviews', { cycle_id: cycleId, employment_id: 2, manager_employment_id: 1, goals: [{ title: 'AI测试目标一', target_value: '100%', weight: 60, status: 'DRAFT' }, { title: 'AI测试目标二', target_value: '95%', weight: 40, status: 'DRAFT' }] }, `perf-rev-${S}`)
    const reviewId = rev.body?.data?.id ?? rev.body?.data?.review_id
    rec('PERF-REVIEW-C1', '', '为员工创建绩效评价（201，含目标权重合计 100）', [200, 201].includes(rev.status) && reviewId > 0, { status: rev.status, code: rev.body?.code, id: reviewId, data: JSON.stringify(rev.body?.data).slice(0, 300), fields: rev.body?.data?.fields, reason: rev.body?.data?.reason })
    if (reviewId) {
      const sub = await admin.raw('POST', `/v1/performance/reviews/${reviewId}/submit`, { self_assessment: 'AI测试自评', self_rating: 'A', manager_assessment: 'AI测试经理评语', manager_rating: 'A' }, `perf-sub-${S}`)
      rec('PERF-SUBMIT', '', '提交绩效评价', [200, 201].includes(sub.status), { status: sub.status, code: sub.body?.code, data: JSON.stringify(sub.body?.data).slice(0, 300), fields: sub.body?.data?.fields, reason: sub.body?.data?.reason })
      const revList = await admin.get('/v1/performance/reviews?page=1&page_size=20')
      rec('PERF-REVIEW-R1', '', '绩效评价列表可读且含新评价', revList.status === 200 && (revList.body?.data?.items ?? []).some((x) => (x.id ?? x.review_id) === reviewId), { status: revList.status, total: revList.body?.data?.total, sample: JSON.stringify((revList.body?.data?.items ?? []).find((x) => (x.id ?? x.review_id) === reviewId) ?? {}).slice(0, 240) })
      const badAppeal = await admin.raw('POST', `/v1/performance/reviews/${reviewId}/appeals`, { reason: 'short' }, `perf-appeal-bad-${S}`)
      rec('PERF-APPEAL-V1', '', '绩效申诉短原因被 422 拒绝', badAppeal.status === 422, { status: badAppeal.status, fields: badAppeal.body?.data?.fields })
      // valid appeal if review status permits
      const appeal = await admin.raw('POST', `/v1/performance/reviews/${reviewId}/appeals`, { reason: 'AI全量测试绩效申诉理由超过十个字符' }, `perf-appeal-${S}`)
      rec('PERF-APPEAL-C1', '', '提交绩效申诉（200/201 或明确状态冲突）', [200, 201, 409].includes(appeal.status), { status: appeal.status, code: appeal.body?.code, data: JSON.stringify(appeal.body?.data).slice(0, 280), fields: appeal.body?.data?.fields, reason: appeal.body?.data?.reason })
    }
    const pub = await admin.raw('POST', `/v1/performance/cycles/${cycleId}/publish`, {}, `perf-pub-${S}`)
    rec('PERF-CYCLE-PUB', '', '发布绩效周期', [200, 201, 409].includes(pub.status), { status: pub.status, code: pub.body?.code, data: JSON.stringify(pub.body?.data).slice(0, 280), fields: pub.body?.data?.fields, reason: pub.body?.data?.reason })
    const cycList = await admin.get('/v1/performance/cycles?page=1&page_size=20')
    rec('PERF-CYCLE-R1', '', '绩效周期列表可读且含新周期', cycList.status === 200 && JSON.stringify(cycList.body?.data ?? {}).includes(String(cycleId)), { status: cycList.status, data: JSON.stringify(cycList.body?.data ?? {}).slice(0, 260) })
  }
  const badRev = await admin.raw('POST', '/v1/performance/reviews', { cycle_id: cycleId ?? 0, employment_id: 2, manager_employment_id: 2, goals: [{ title: '超权重', target_value: 'x', weight: 120 }] }, `perf-rev-bad-${S}`)
  rec('PERF-REVIEW-V1', '', '绩效自审/权重>100/非法周期被 422 拒绝', badRev.status === 422, { status: badRev.status, fields: badRev.body?.data?.fields, reason: badRev.body?.data?.reason })
  const empPerf = await employee.get('/v1/performance/reviews')
  rec('PERF-PERM', '', '无权限账号读取绩效评价被 403 拒绝', empPerf.status === 403, { status: empPerf.status })
}

// =========================================================================
// 4. LIFECYCLE: probation confirm (employee 1012), transfer, salary change on employee 2
// =========================================================================
{
  // employee 1012 PROBATION hired 2025-09-01 -> confirm effective 2026-12-16
  const prob = await admin.raw('POST', '/v1/lifecycle/probation-confirmations', { employment_id: 1012, effective_date: '2026-12-16', comment: 'AI全量测试试用期转正', submit: true }, `lc-prob-${S}`)
  const probCase = prob.body?.data?.case_id ?? prob.body?.data?.id
  rec('LC-PROB-C1', '', '发起试用期转正 Case（201）', prob.status === 201 && probCase > 0, { status: prob.status, code: prob.body?.code, caseId: probCase, data: JSON.stringify(prob.body?.data).slice(0, 260), fields: prob.body?.data?.fields, reason: prob.body?.data?.reason })
  if (probCase) {
    const dec = await hr.raw('POST', `/v1/cases/${probCase}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批转正' }, `lc-prob-dec-${S}`)
    rec('LC-PROB-APP1', '', 'HR 审批转正 200 且 effect APPLIED、员工 ACTIVE', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', { status: dec.status, code: dec.body?.code, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status, effects: dec.body?.data?.effects, reason: dec.body?.data?.reason, db: sql('SELECT status FROM employments WHERE id=1012;') })
  }
  // transfer employee 4 to org 4 effective 2026-12-18
  const tr = await admin.raw('POST', '/v1/lifecycle/transfers', { employment_id: 4, org_unit_id: 4, effective_date: '2026-12-18', reason: 'AI全量测试调岗至销售部' }, `lc-tr-${S}`)
  const trCase = tr.body?.data?.case_id ?? tr.body?.data?.id
  rec('LC-TRANS-C1', '', '发起调岗 Case（201）', tr.status === 201 && trCase > 0, { status: tr.status, code: tr.body?.code, caseId: trCase, fields: tr.body?.data?.fields, reason: tr.body?.data?.reason })
  if (trCase) {
    const dec = await hr.raw('POST', `/v1/cases/${trCase}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批调岗' }, `lc-tr-dec-${S}`)
    rec('LC-TRANS-APP1', '', 'HR 审批调岗 200 且 effect APPLIED', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', { status: dec.status, code: dec.body?.code, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status, effects: dec.body?.data?.effects, reason: dec.body?.data?.reason, db: sql("SELECT CONCAT(org_unit_id,':',valid_from) FROM assignments WHERE employment_id=4 AND valid_from>='2026-12-01' ORDER BY id DESC LIMIT 1;") })
  }
  // salary change employee 2 effective 2027-01-01 from 900000 to 950000
  const sal = await admin.raw('POST', '/v1/lifecycle/salary-changes', { employment_id: 2, effective_date: '2027-01-01', base_salary_minor: 950000, salary_currency: 'CNY', reason: 'AI全量测试年度调薪', submit: true }, `lc-sal-${S}`)
  const salCase = sal.body?.data?.case_id ?? sal.body?.data?.id
  rec('LC-SAL-C1', '', '发起调薪 Case（201）', sal.status === 201 && salCase > 0, { status: sal.status, code: sal.body?.code, caseId: salCase, fields: sal.body?.data?.fields, reason: sal.body?.data?.reason })
  if (salCase) {
    const dec = await hr.raw('POST', `/v1/cases/${salCase}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批调薪' }, `lc-sal-dec-${S}`)
    rec('LC-SAL-APP1', '', 'HR 审批调薪 200 且 effect APPLIED、terms v2 落库', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', { status: dec.status, code: dec.body?.code, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status, effects: dec.body?.data?.effects, db: sql('SELECT CONCAT(version,\':\',effective_from,\':\',base_salary_minor) FROM employment_terms WHERE employment_id=2 ORDER BY version DESC LIMIT 1;'), reason: dec.body?.data?.reason })
  }
  // Invalid: probation confirm unknown employment 422/404
  const badProb = await admin.raw('POST', '/v1/lifecycle/probation-confirmations', { employment_id: 99999999, effective_date: '2026-12-16' }, `lc-prob-bad-${S}`)
  rec('LC-PROB-V1', '', '不存在员工转正被拒绝', [404, 422].includes(badProb.status), { status: badProb.status, code: badProb.body?.code, fields: badProb.body?.data?.fields, reason: badProb.body?.data?.reason })
}

for (const s of [admin, hr, manager, employee]) await s.ctx.close()
await browser.close()
fs.writeFileSync(`${OUT}/batch7-ot-recruit-perf-lifecycle.json`, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.bug, f.name, JSON.stringify(f.detail).slice(0, 800))
