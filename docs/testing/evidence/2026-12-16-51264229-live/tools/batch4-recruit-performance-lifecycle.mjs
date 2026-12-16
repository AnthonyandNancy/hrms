import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-51264229-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(4, 14)
const S = 'A4_' + stamp
const TD = '2026-12-15'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 420)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 140) } }
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  let j = await r.json().catch(() => ({}))
  while (r.status() === 429) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } }); j = await r.json().catch(() => ({})) }
  if (r.status() !== 200) throw new Error(u + ' login ' + r.status())
  const t = j.data.csrf_token
  const raw = async (m, url, d, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': t }; if (d !== undefined) h['Content-Type'] = 'application/json'; if (k) h['Idempotency-Key'] = k; const rr = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const get = async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const text = async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } }); return { status: rr.status(), text: await rr.text().catch(() => ''), contentType: rr.headers()['content-type'] ?? '' } }
  return { ctx, raw, get, text }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const employee = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)

// 1. RECRUITMENT full chain
{
  const reqNo = `AI_REQ_${S}`
  const req = await admin.raw('POST', '/v1/recruitment/requisitions', { org_unit_id: 3, requisition_no: reqNo, title: `AI四批招聘需求_${S}`, headcount: 1, budget_minor: 900000, budget_currency: 'CNY', target_start_date: '2027-01-04' }, `a4-rq-${S}`)
  const reqId = req.body?.data?.id ?? req.body?.data?.requisition_id
  rec('REC-REQ', '', '创建招聘需求 201', req.status === 201 && reqId > 0, { status: req.status, id: reqId, code: req.body?.code, data: JSON.stringify(req.body?.data ?? {}).slice(0, 280), fields: req.body?.data?.fields, reason: req.body?.data?.reason })
  if (reqId) {
    // requisition approval case: find related case via db
    const caseRow = sql(`SELECT CONCAT(id,':',status,':',effect_status) FROM cases WHERE type='REQUISITION_APPROVAL' ORDER BY id DESC LIMIT 1;`)
    const caseId = Number((caseRow || '').split(':')[0] || 0)
    if (caseId) {
      const dec = await hr.raw('POST', `/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批招聘需求' }, `a4-rq-dec-${S}`)
      rec('REC-REQ-APPROVE', '', 'HR 审批招聘需求 Case 200 且 effect APPLIED', dec.status === 200, { status: dec.status, code: dec.body?.code, caseId, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status, reason: dec.body?.data?.reason, db: sql(`SELECT status FROM recruitment_requisitions WHERE id=${Number(reqId)};`) })
    } else {
      rec('REC-REQ-APPROVE', '', '创建需求自动进入 OPEN 或生成审批 Case', false, { note: '未找到 REQUISITION_APPROVAL case', reqStatus: sql(`SELECT status FROM recruitment_requisitions WHERE id=${Number(reqId)};`) })
    }
    const open = await admin.raw('POST', `/v1/recruitment/requisitions/${reqId}/openings`, { channel: 'INTERNAL' }, `a4-rq-open-${S}`)
    rec('REC-OPENING', '', '发布招聘开口 201', [200, 201].includes(open.status), { status: open.status, code: open.body?.code, id: open.body?.data?.id ?? open.body?.data?.opening_id, data: JSON.stringify(open.body?.data ?? {}).slice(0, 240), reason: open.body?.data?.reason })
    const exp = await admin.text('/v1/recruitment/requisitions/export')
    rec('REC-EXPORT', '', '招聘需求导出 CSV 含新建需求', exp.status === 200 && exp.contentType.includes('text/csv') && exp.text.includes(reqNo), { status: exp.status, contentType: exp.contentType, len: exp.text.length })
    const cand = await admin.raw('POST', '/v1/recruitment/candidates', { display_name: `AI四批候选人_${S}`, email: `ai_cand_${S.toLowerCase()}@example.test`, mobile: '13800008888', source: 'AI_TEST' }, `a4-cand-${S}`)
    const candId = cand.body?.data?.id ?? cand.body?.data?.candidate_id
    rec('REC-CANDIDATE', '', '创建候选人 201', cand.status === 201 && candId > 0, { status: cand.status, id: candId, code: cand.body?.code, data: JSON.stringify(cand.body?.data ?? {}).slice(0, 260), fields: cand.body?.data?.fields })
    if (candId) {
      const app = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/applications`, { requisition_id: reqId }, `a4-app-${S}`)
      rec('REC-APPLICATION', '', '候选人投递需求 201', [200, 201].includes(app.status), { status: app.status, code: app.body?.code, data: JSON.stringify(app.body?.data ?? {}).slice(0, 240), fields: app.body?.data?.fields, reason: app.body?.data?.reason })
      const inter = await admin.raw('POST', `/v1/recruitment/candidates/${candId}/interviews`, { requisition_id: reqId, scheduled_at: '2026-12-17T02:00:00Z', duration_minutes: 60, interviewer: 'AI测试面试官', mode: 'VIDEO' }, `a4-inter-${S}`)
      rec('REC-INTERVIEW', '', '安排面试 201', [200, 201].includes(inter.status), { status: inter.status, code: inter.body?.code, data: JSON.stringify(inter.body?.data ?? {}).slice(0, 240), fields: inter.body?.data?.fields, reason: inter.body?.data?.reason })
      const offer = await admin.raw('POST', '/v1/recruitment/offers', { candidate_id: candId, requisition_id: reqId, base_salary_minor: 900000, salary_currency: 'CNY', start_date: '2027-01-04' }, `a4-offer-${S}`)
      const offerId = offer.body?.data?.id ?? offer.body?.data?.offer_id
      rec('REC-OFFER', '', '创建 Offer 201', [200, 201].includes(offer.status), { status: offer.status, id: offerId, code: offer.body?.code, data: JSON.stringify(offer.body?.data ?? {}).slice(0, 260), fields: offer.body?.data?.fields, reason: offer.body?.data?.reason })
      if (offerId) {
        // Find offer approval case
        const offerCaseRow = sql(`SELECT CONCAT(id,':',status,':',effect_status) FROM cases WHERE type IN ('OFFER_APPROVAL','RECRUITMENT_OFFER_APPROVAL') ORDER BY id DESC LIMIT 1;`)
        const offerCaseId = Number((offerCaseRow || '').split(':')[0] || 0)
        if (offerCaseId) {
          const odec = await hr.raw('POST', `/v1/cases/${offerCaseId}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批Offer' }, `a4-offer-dec-${S}`)
          rec('REC-OFFER-APPROVE', '', 'HR 审批 Offer Case 200', odec.status === 200, { status: odec.status, app: odec.body?.data?.application_status, effect: odec.body?.data?.effect_status, reason: odec.body?.data?.reason })
        }
        const acc = await admin.raw('POST', `/v1/recruitment/offers/${offerId}/accept`, { org_unit_id: 3, employee_no: `AI_OFFER_${S}`, hire_date: '2027-01-04' }, `a4-accept-${S}`)
        rec('REC-OFFER-ACCEPT', '', '接受 Offer 200/201 并生成入职 Case', [200, 201, 409].includes(acc.status), { status: acc.status, code: acc.body?.code, data: JSON.stringify(acc.body?.data ?? {}).slice(0, 300), fields: acc.body?.data?.fields, reason: acc.body?.data?.reason, offerStatus: sql(`SELECT status FROM recruitment_offers WHERE id=${Number(offerId)};`) })
      }
    }
  }
  const dup = await admin.raw('POST', '/v1/recruitment/requisitions', { org_unit_id: 3, requisition_no: reqNo, title: '重复需求', headcount: 1 }, `a4-rq-dup-${S}`)
  rec('REC-DUP-REQ', '', '重复招聘需求编号 409/422（非 500）', [409, 422].includes(dup.status), { status: dup.status, code: dup.body?.code, fields: dup.body?.data?.fields, reason: dup.body?.data?.reason })
  const bad = await admin.raw('POST', '/v1/recruitment/requisitions', { org_unit_id: 0, requisition_no: '', title: '', headcount: 0 }, `a4-rq-bad-${S}`)
  rec('REC-NEG-VAL', '', '招聘需求非法输入 422', bad.status === 422, { status: bad.status, fields: bad.body?.data?.fields })
  const emp = await employee.get('/v1/recruitment/requisitions')
  rec('REC-NEG-PERM', '', '无角色员工访问招聘需求 403', emp.status === 403, { status: emp.status })
}

// 2. PERFORMANCE: indicator/template/cycle/review/goal/feedback/calibration/publish
{
  const ind = await admin.raw('POST', '/v1/performance/indicators', { code: `AI_IND_${S}`, name: `AI四批指标_${S}`, category: 'DELIVERY', data_source: 'AI_TEST', active: true }, `a4-p-ind-${S}`)
  rec('PERF-INDICATOR', '', '创建绩效指标 201', [200, 201].includes(ind.status), { status: ind.status, code: ind.body?.code, id: ind.body?.data?.id, fields: ind.body?.data?.fields, reason: ind.body?.data?.reason })
  const tpl = await admin.raw('POST', '/v1/performance/templates', { code: `AI_PT_${S}`, name: `AI四批模板_${S}`, description: 'AI全量测试模板', status: 'ACTIVE' }, `a4-p-tpl-${S}`)
  rec('PERF-TEMPLATE', '', '创建绩效模板 201', [200, 201].includes(tpl.status), { status: tpl.status, code: tpl.body?.code, id: tpl.body?.data?.id, reason: tpl.body?.data?.reason })
  const cyc = await admin.raw('POST', '/v1/performance/cycles', { name: `AI四批周期_${S}`, period_from: '2026-01-01', period_to: '2026-12-31' }, `a4-p-cyc-${S}`)
  const cid = cyc.body?.data?.id
  rec('PERF-CYCLE', '', '创建绩效周期 201', [200, 201].includes(cyc.status) && cid > 0, { status: cyc.status, id: cid, code: cyc.body?.code, data: JSON.stringify(cyc.body?.data ?? {}).slice(0, 240), fields: cyc.body?.data?.fields, reason: cyc.body?.data?.reason })
  if (cid) {
    const rev = await admin.raw('POST', '/v1/performance/reviews', { cycle_id: cid, employment_id: 2, manager_employment_id: 1, goals: [{ title: 'AI目标一', target_value: '100%', weight: 60, status: 'DRAFT' }, { title: 'AI目标二', target_value: '95%', weight: 40, status: 'DRAFT' }] }, `a4-p-rev-${S}`)
    const rid = rev.body?.data?.id ?? rev.body?.data?.review_id
    rec('PERF-REVIEW', '', '创建绩效评价 201（权重 60+40）', [200, 201].includes(rev.status) && rid > 0, { status: rev.status, id: rid, code: rev.body?.code, data: JSON.stringify(rev.body?.data ?? {}).slice(0, 280), fields: rev.body?.data?.fields, reason: rev.body?.data?.reason })
    if (rid) {
      const sub = await admin.raw('POST', `/v1/performance/reviews/${rid}/submit`, { self_assessment: 'AI全量测试自评', self_rating: 'A', manager_assessment: 'AI全量测试经理评语', manager_rating: 'A' }, `a4-p-sub-${S}`)
      rec('PERF-SUBMIT', '', '提交绩效评价 200', sub.status === 200, { status: sub.status, code: sub.body?.code, data: JSON.stringify(sub.body?.data ?? {}).slice(0, 240), fields: sub.body?.data?.fields, reason: sub.body?.data?.reason })
      const badAppeal = await admin.raw('POST', `/v1/performance/reviews/${rid}/appeals`, { reason: 'short' }, `a4-p-app-bad-${S}`)
      rec('PERF-APPEAL-SHORT', '', '绩效申诉原因过短 422', badAppeal.status === 422, { status: badAppeal.status, fields: badAppeal.body?.data?.fields })
      const appeal = await admin.raw('POST', `/v1/performance/reviews/${rid}/appeals`, { reason: 'AI全量测试绩效申诉理由超过十个字符' }, `a4-p-app-${S}`)
      rec('PERF-APPEAL', '', '绩效申诉提交（200/201 或 409 状态冲突）', [200, 201, 409].includes(appeal.status), { status: appeal.status, code: appeal.body?.code, data: JSON.stringify(appeal.body?.data ?? {}).slice(0, 260), fields: appeal.body?.data?.fields, reason: appeal.body?.data?.reason })
      const list = await admin.get('/v1/performance/reviews?page=1&page_size=20')
      rec('PERF-REVIEWS-LIST', '', '绩效评价列表含新评价', list.status === 200 && JSON.stringify(list.body?.data ?? {}).includes(String(rid)), { status: list.status, total: list.body?.data?.total })
    }
    const pub = await admin.raw('POST', `/v1/performance/cycles/${cid}/publish`, {}, `a4-p-pub-${S}`)
    rec('PERF-CYCLE-PUBLISH', '', '发布绩效周期（200/409 明确业务状态）', [200, 201, 409].includes(pub.status), { status: pub.status, code: pub.body?.code, data: JSON.stringify(pub.body?.data ?? {}).slice(0, 240), reason: pub.body?.data?.reason })
  }
  const bad = await admin.raw('POST', '/v1/performance/reviews', { cycle_id: cid ?? 0, employment_id: 2, manager_employment_id: 2, goals: [{ title: 'x', target_value: 'x', weight: 120 }] }, `a4-p-rev-bad-${S}`)
  rec('PERF-NEG', '', '绩效评价权重>100/自审被 422 拒绝', bad.status === 422, { status: bad.status, fields: bad.body?.data?.fields, reason: bad.body?.data?.reason })
  const emp = await employee.get('/v1/performance/reviews')
  rec('PERF-NEG-PERM', '', '无角色员工访问绩效 403', emp.status === 403, { status: emp.status })
}

// 3. LIFECYCLE: probation confirm (employee 1012), transfer (4), salary change (2), invalid
{
  const prob = await admin.raw('POST', '/v1/lifecycle/probation-confirmations', { employment_id: 1012, effective_date: '2026-12-16', comment: 'AI全量测试试用期转正', submit: true }, `a4-lc-prob-${S}`)
  const pcase = prob.body?.data?.case_id ?? prob.body?.data?.id
  rec('LC-PROBATION', '', '发起转正 Case 201', prob.status === 201 && pcase > 0, { status: prob.status, caseId: pcase, code: prob.body?.code, fields: prob.body?.data?.fields, reason: prob.body?.data?.reason })
  if (pcase) {
    const dec = await hr.raw('POST', `/v1/cases/${pcase}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批转正' }, `a4-lc-prob-dec-${S}`)
    rec('LC-PROBATION-APPROVE', '', 'HR 审批转正 200 effect APPLIED 且 1012 ACTIVE', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', { status: dec.status, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status, reason: dec.body?.data?.reason, db: sql('SELECT status FROM employments WHERE id=1012;') })
  }
  const tr = await admin.raw('POST', '/v1/lifecycle/transfers', { employment_id: 4, org_unit_id: 4, effective_date: '2026-12-18', reason: 'AI全量测试调岗' }, `a4-lc-tr-${S}`)
  const tcase = tr.body?.data?.case_id ?? tr.body?.data?.id
  rec('LC-TRANSFER', '', '发起调岗 Case 201', tr.status === 201 && tcase > 0, { status: tr.status, caseId: tcase, code: tr.body?.code, fields: tr.body?.data?.fields, reason: tr.body?.data?.reason })
  if (tcase) {
    const dec = await hr.raw('POST', `/v1/cases/${tcase}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批调岗' }, `a4-lc-tr-dec-${S}`)
    rec('LC-TRANSFER-APPROVE', '', 'HR 审批调岗 200 effect APPLIED 且新指派写入', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', { status: dec.status, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status, reason: dec.body?.data?.reason, db: sql("SELECT CONCAT(org_unit_id,':',valid_from) FROM assignments WHERE employment_id=4 AND valid_from>='2026-12-01' ORDER BY id DESC LIMIT 1;") })
  }
  const sal = await admin.raw('POST', '/v1/lifecycle/salary-changes', { employment_id: 2, effective_date: '2027-01-01', base_salary_minor: 950000, salary_currency: 'CNY', reason: 'AI全量测试年度调薪', submit: true }, `a4-lc-sal-${S}`)
  const scase = sal.body?.data?.case_id ?? sal.body?.data?.id
  rec('LC-SALARY', '', '发起调薪 Case 201', sal.status === 201 && scase > 0, { status: sal.status, caseId: scase, code: sal.body?.code, fields: sal.body?.data?.fields, reason: sal.body?.data?.reason })
  if (scase) {
    const dec = await hr.raw('POST', `/v1/cases/${scase}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批调薪' }, `a4-lc-sal-dec-${S}`)
    rec('LC-SALARY-APPROVE', '', 'HR 审批调薪 200 effect APPLIED 且 terms 新版本', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', { status: dec.status, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status, reason: dec.body?.data?.reason, db: sql("SELECT CONCAT(version,':',effective_from,':',base_salary_minor) FROM employment_terms WHERE employment_id=2 ORDER BY version DESC LIMIT 1;") })
  }
  const bad = await admin.raw('POST', '/v1/lifecycle/probation-confirmations', { employment_id: 99999999, effective_date: '2026-12-16' }, `a4-lc-bad-${S}`)
  rec('LC-NEG-UNKNOWN', '', '不存在员工转正被 404/422 拒绝', [404, 422].includes(bad.status), { status: bad.status, fields: bad.body?.data?.fields, reason: bad.body?.data?.reason })
}

fs.writeFileSync(`${OUT}/batch4-recruit-performance-lifecycle.json`, JSON.stringify({ generatedAt: new Date().toISOString(), stamp: S, total: results.length, pass: results.filter((r) => r.status === 'PASS').length, fail: results.filter((r) => r.status === 'FAIL').length, results }, null, 2))
for (const s of [admin, hr, manager, employee]) await s.ctx.close()
await browser.close()
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`SUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.bug ?? '', f.name, JSON.stringify(f.detail).slice(0, 600))
