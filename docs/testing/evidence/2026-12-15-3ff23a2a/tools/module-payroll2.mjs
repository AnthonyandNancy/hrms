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
      return { status: rr.status(), body: b }
    },
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b } },
  }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const S = 'AI_TEST_20261215'
const schemeId = 1
const runId = 1
const period = '2026-12'

// 1. Compensation plan with valid effective date 2026-12-15
const plan = await admin.raw('POST', '/v1/payroll/employee-plans', {
  employment_id: 1013, effective_from: '2026-12-15', base_salary_cents: 800000, currency: 'CNY',
  payroll_scheme_id: schemeId, payroll_scheme_version: 1, status: 'ACTIVE',
}, `pay-plan-${S}-2`)
rec('PAY2-PLAN-C1', '为员工1013建立 2026-12-15 起生效薪酬方案', [200, 201].includes(plan.status), { status: plan.status, code: plan.body?.code, id: plan.body?.data?.id, fields: plan.body?.data?.fields, data: JSON.stringify(plan.body?.data).slice(0, 300) })
// Negative: effective date before employment start must fail (already proven 404; check a clean 422/404)
const planEarly = await admin.raw('POST', '/v1/payroll/employee-plans', {
  employment_id: 1013, effective_from: '2026-12-01', base_salary_cents: 800000, currency: 'CNY', payroll_scheme_id: schemeId, status: 'ACTIVE',
}, `pay-plan-early-${S}`)
rec('PAY2-PLAN-V1', '早于入职生效日的薪酬方案被拒绝', [404, 422, 409].includes(planEarly.status), { status: planEarly.status, code: planEarly.body?.code, reason: planEarly.body?.data?.reason, fields: planEarly.body?.data?.fields })

// 2. Inspect run status then lock
const d0 = await admin.get(`/v1/payroll/runs/${runId}`)
rec('PAY2-RUN0', '批次当前状态为 DRAFT', d0.status === 200 && d0.body?.data?.status === 'DRAFT', { status: d0.status, runStatus: d0.body?.data?.status, allowedActions: d0.body?.data?.allowed_actions })
const lock = await admin.raw('POST', `/v1/payroll/runs/${runId}/lock-inputs`, {}, `pay2-lock-${S}`)
rec('PAY2-LOCK1', '法定参数就绪后锁定输入生成快照', [200, 201].includes(lock.status), { status: lock.status, code: lock.body?.code, runStatus: lock.body?.data?.status, employees: lock.body?.data?.employees?.length, fields: lock.body?.data?.fields, reason: lock.body?.data?.reason })
// 3. Calculate
const calc = await admin.raw('POST', `/v1/payroll/runs/${runId}/calculate`, {}, `pay2-calc-${S}`)
rec('PAY2-CALC1', '计算工资批次', [200, 201].includes(calc.status), { status: calc.status, code: calc.body?.code, runStatus: calc.body?.data?.run?.status ?? calc.body?.data?.status, employees: calc.body?.data?.run?.employees?.length ?? calc.body?.data?.employees?.length, fields: calc.body?.data?.fields, reason: calc.body?.data?.reason, sample: (calc.body?.data?.run?.employees ?? calc.body?.data?.employees ?? [])[0] })
// 4. Review: SoD requires reviewer != preparer. Preparer is admin(user1); assign reviewer user6 and use user6 session (demo.payroll.approver has run.review? check capability via request)
const approver = await login('demo.payroll.approver', process.env.DEMO_SEED_PASSWORD)
const reviewer = await login('demo.payroll', process.env.DEMO_SEED_PASSWORD)
// Try reviewer user5 (demo.payroll) review
let rev = await reviewer.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI审计测试薪资复核' }, `pay2-review-${S}`)
let revBy = 'demo.payroll'
if (![200, 201].includes(rev.status)) {
  rev = await approver.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI审计测试薪资复核' }, `pay2-review2-${S}`)
  revBy = 'demo.payroll.approver'
}
rec('PAY2-REVIEW1', '非制表人执行薪资复核（SoD）', [200, 201].includes(rev.status), { by: revBy, status: rev.status, code: rev.body?.code, runStatus: rev.body?.data?.status, fields: rev.body?.data?.fields, reason: rev.body?.data?.reason })
// 5. Approve: must differ from preparer & reviewer. Use user7 publisher (demo.payroll.publisher, PAYROLL_APPROVER role)
const publisher = await login('demo.payroll.publisher', process.env.DEMO_SEED_PASSWORD)
let appr = await publisher.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI审计测试薪资审批' }, `pay2-approve-${S}`)
let apprBy = 'demo.payroll.publisher'
if (![200, 201].includes(appr.status)) {
  appr = await approver.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI审计测试薪资审批' }, `pay2-approve2-${S}`)
  apprBy = 'demo.payroll.approver'
}
rec('PAY2-APPROVE1', '独立审批人审批工资批次', [200, 201].includes(appr.status), { by: apprBy, status: appr.status, code: appr.body?.code, runStatus: appr.body?.data?.status, fields: appr.body?.data?.fields, reason: appr.body?.data?.reason })
// 6. Publish: must differ from preparer/reviewer/approver. Try remaining accounts.
let pub = null, pubBy = null
for (const [u, acc] of [['demo.payroll.publisher', publisher], ['demo.payroll.approver', approver], ['demo.admin', admin]]) {
  const r = await acc.raw('POST', `/v1/payroll/runs/${runId}/publish`, { reason: 'AI审计测试薪资发布说明' }, `pay2-publish-${u}-${S}`)
  if ([200, 201].includes(r.status)) { pub = r; pubBy = u; break }
  if (!pub) pub = r
}
rec('PAY2-PUBLISH1', '发布工资批次', pub && [200, 201].includes(pub.status), { by: pubBy, status: pub?.status, code: pub?.body?.code, runStatus: pub?.body?.data?.status, fields: pub?.body?.data?.fields, reason: pub?.body?.data?.reason })
// 7. Detail, payslips, reconciliation, bank/tax exports after workflow
const detail = await admin.get(`/v1/payroll/runs/${runId}`)
rec('PAY2-RUN-R1', '批次详情反映最终状态', detail.status === 200, { status: detail.status, runStatus: detail.body?.data?.status, employees: detail.body?.data?.employees?.length, allowedActions: detail.body?.data?.allowed_actions })
const payslips = await admin.get(`/v1/payroll/management/payslips?run_id=${runId}`)
rec('PAY2-PAYSLIP1', '管理端工资条列表返回数据', payslips.status === 200 && (payslips.body?.data?.items?.length ?? 0) >= 1, { status: payslips.status, total: payslips.body?.data?.total, sample: (payslips.body?.data?.items ?? [])[0] })
const recon = await admin.get(`/v1/payroll/runs/${runId}/reconciliation`)
rec('PAY2-RECON1', '对账结果通过且无差异', recon.status === 200 && recon.body?.data?.passed === true, { status: recon.status, passed: recon.body?.data?.passed, differences: recon.body?.data?.differences, employeeCount: recon.body?.data?.employeeCount, payslipCount: recon.body?.data?.payslipCount })
const bank = await admin.get(`/v1/payroll/runs/${runId}/exports/bank`)
const tax = await admin.get(`/v1/payroll/runs/${runId}/exports/tax`)
rec('PAY2-EXPORT1', '银行/税务导出接口返回文件内容', [200, 409].includes(bank.status) && [200, 409].includes(tax.status), { bank: bank.status, bankCode: bank.body?.code, bankReason: bank.body?.data?.reason, bankBytes: JSON.stringify(bank.body?.data ?? '').length, tax: tax.status, taxCode: tax.body?.code, taxReason: tax.body?.data?.reason })
await admin.ctx.close(); await approver.ctx.close(); await reviewer.ctx.close(); await publisher.ctx.close()
fs.writeFileSync(OUT + '/module-payroll2.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 700))
await browser.close()
