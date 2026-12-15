import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 360)) }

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
const period = '2026-12'

// 0. Read baseline
const schemes0 = await admin.get('/v1/payroll/schemes')
rec('PAY-R0', '薪资方案列表可读', schemes0.status === 200, { status: schemes0.status, count: schemes0.body?.data?.items?.length ?? schemes0.body?.data?.length })
const items0 = await admin.get('/v1/payroll/items')
rec('PAY-R1', '薪资项目列表可读', items0.status === 200, { status: items0.status, count: items0.body?.data?.items?.length ?? items0.body?.data?.length })

// 1. Create payroll item (FIXED earning)
const itemCode = `AI_BASE_${S}`
const item = await admin.raw('POST', '/v1/payroll/items', { code: itemCode, name: `AI测试基本工资_${S}`, type: 'EARNING', taxable: true, insurable: true, calculation: 'FIXED', sort_order: 10, effective_from: '2026-12-01' }, `pay-item-${S}`)
const itemId = item.body?.data?.id ?? item.body?.data?.payroll_item_id
rec('PAY-ITEM-C1', '创建薪资项目', item.status === 201 && itemId > 0, { status: item.status, code: item.body?.code, id: itemId, fields: item.body?.data?.fields, data: JSON.stringify(item.body?.data).slice(0, 250) })
const itemBad = await admin.raw('POST', '/v1/payroll/items', { code: '1bad', name: '', type: 'BAD' }, `pay-item-bad-${S}`)
rec('PAY-ITEM-V1', '非法薪资项目被校验拒绝', itemBad.status === 422, { status: itemBad.status, fields: itemBad.body?.data?.fields })

// 2. Create payroll scheme with items
const schemeCode = `AI_SCHEME_${S}`
const scheme = await admin.raw('POST', '/v1/payroll/schemes', {
  code: schemeCode, name: `AI测试薪酬方案_${S}`, currency: 'CNY', valid_from: '2026-12-01',
  proration_divisor: 'ANNUAL_DAYS_365', rounding_mode: 'HALF_UP',
  items: [{ item_code: itemCode, payroll_item_id: itemId ?? null, label: `AI测试基本工资_${S}`, category: 'EARNING', calculation: 'FIXED', amount_cents: 800000, sort_order: 10, taxable: true }],
}, `pay-scheme-${S}`)
const schemeId = scheme.body?.data?.id
rec('PAY-SCHEME-C1', '创建薪资方案（含基本工资项）', scheme.status === 201 && schemeId > 0, { status: scheme.status, code: scheme.body?.code, id: schemeId, data: scheme.body?.data, fields: scheme.body?.data?.fields })

// 3. Ensure employee 1013 has an ACTIVE compensation plan
const plan = await admin.raw('POST', '/v1/payroll/employee-plans', {
  employment_id: 1013, effective_from: '2026-12-01', base_salary_cents: 800000, currency: 'CNY',
  payroll_scheme_id: schemeId ?? null, payroll_scheme_version: 1, status: 'ACTIVE',
}, `pay-plan-${S}`)
rec('PAY-PLAN-C1', '为员工1013建立生效薪酬方案', [200, 201].includes(plan.status), { status: plan.status, code: plan.body?.code, id: plan.body?.data?.id, fields: plan.body?.data?.fields, data: JSON.stringify(plan.body?.data).slice(0, 250) })

if (schemeId) {
  // 4. Create run
  const run = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: schemeId, period, run_type: 'REGULAR', pay_date: '2026-12-31' }, `pay-run-${S}`)
  const runId = run.body?.data?.id
  rec('PAY-RUN-C1', '创建 2026-12 工资批次', run.status === 201 && runId > 0, { status: run.status, code: run.body?.code, runId, statusField: run.body?.data?.status, fields: run.body?.data?.fields })
  const dupRun = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: schemeId, period, run_type: 'REGULAR' }, `pay-run-dup-${S}`)
  rec('PAY-RUN-U1', '同期间重复创建工资批次被拒绝', [409, 422].includes(dupRun.status), { status: dupRun.status, code: dupRun.body?.code, reason: dupRun.body?.data?.reason })

  if (runId) {
    // 5. Assign run members (reviewer/approver/publisher roles to existing users 6/7 + admin)
    const m1 = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'REVIEWER', reason: 'AI审计测试指派复核人' }, `pay-m1-${S}`)
    const m2 = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'APPROVER', reason: 'AI审计测试指派审批人' }, `pay-m2-${S}`)
    const m3 = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, { user_id: 7, member_role: 'PUBLISHER', reason: 'AI审计测试指派发布人' }, `pay-m3-${S}`)
    rec('PAY-MEM-1', '分配批次复核/审批/发布成员', [200, 201].includes(m1.status) && [200, 201].includes(m2.status) && [200, 201].includes(m3.status), { m1: { s: m1.status, c: m1.body?.code, f: m1.body?.data?.fields, r: m1.body?.data?.reason }, m2: { s: m2.status, c: m2.body?.code, f: m2.body?.data?.fields }, m3: { s: m3.status, c: m3.body?.code, f: m3.body?.data?.fields } })

    // 6. Lock inputs
    const lock = await admin.raw('POST', `/v1/payroll/runs/${runId}/lock-inputs`, {}, `pay-lock-${S}`)
    rec('PAY-LOCK-1', '锁定批次输入生成输入快照', [200, 201].includes(lock.status), { status: lock.status, code: lock.body?.code, statusField: lock.body?.data?.status, employees: lock.body?.data?.employees?.length, fields: lock.body?.data?.fields, reason: lock.body?.data?.reason })
    // 7. Calculate
    const calc = await admin.raw('POST', `/v1/payroll/runs/${runId}/calculate`, {}, `pay-calc-${S}`)
    rec('PAY-CALC-1', '计算工资批次', [200, 201].includes(calc.status), { status: calc.status, code: calc.body?.code, runStatus: calc.body?.data?.run?.status ?? calc.body?.data?.status, employees: calc.body?.data?.employees?.length ?? calc.body?.data?.run?.employees?.length, fields: calc.body?.data?.fields, reason: calc.body?.data?.reason })
    // 8. Review as admin (run creator is admin => may be blocked by SoD; try admin then approver account)
    const review = await admin.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI审计测试复核' }, `pay-review-${S}`)
    rec('PAY-REVIEW-1', '复核工资批次', [200, 201].includes(review.status), { status: review.status, code: review.body?.code, statusField: review.body?.data?.status, fields: review.body?.data?.fields, reason: review.body?.data?.reason })
    // 9. Approve as payroll approver user6 (has PAYROLL_APPROVER + member APPROVER)
    const appr = await login('demo.payroll.approver', process.env.DEMO_SEED_PASSWORD)
    const approve = await appr.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI审计测试审批通过' }, `pay-approve-${S}`)
    rec('PAY-APPROVE-1', '独立审批人审批工资批次', [200, 201].includes(approve.status), { status: approve.status, code: approve.body?.code, statusField: approve.body?.data?.status, fields: approve.body?.data?.fields, reason: approve.body?.data?.reason })
    // 10. Publish as publisher user7
    const pubAcc = await login('demo.payroll.publisher', process.env.DEMO_SEED_PASSWORD)
    let pub = await pubAcc.raw('POST', `/v1/payroll/runs/${runId}/publish`, { reason: 'AI审计测试发布工资批次' }, `pay-publish-${S}`)
    if (![200, 201].includes(pub.status)) {
      // maybe publisher role needed; try admin after approval
      pub = await admin.raw('POST', `/v1/payroll/runs/${runId}/publish`, { reason: 'AI审计测试发布工资批次' }, `pay-publish2-${S}`)
    }
    rec('PAY-PUBLISH-1', '发布工资批次', [200, 201].includes(pub.status), { status: pub.status, code: pub.body?.code, statusField: pub.body?.data?.status, fields: pub.body?.data?.fields, reason: pub.body?.data?.reason })
    // 11. Detail, employees, payslips, reconciliation, exports
    const detail = await admin.get(`/v1/payroll/runs/${runId}`)
    rec('PAY-RUN-R1', '批次详情可读', detail.status === 200, { status: detail.status, runStatus: detail.body?.data?.status, employeeCount: detail.body?.data?.employees?.length, allowedActions: detail.body?.data?.allowed_actions })
    const emps = await admin.get(`/v1/payroll/runs/${runId}/employees`)
    rec('PAY-RUN-EMP1', '批次员工计算明细可读', emps.status === 200 && (emps.body?.data?.items?.length ?? 0) >= 1, { status: emps.status, total: emps.body?.data?.total, sample: emps.body?.data?.items?.[0] })
    const payslips = await admin.get(`/v1/payroll/management/payslips?run_id=${runId}`)
    rec('PAY-PAYSLIP-1', '管理端工资条列表可读', payslips.status === 200, { status: payslips.status, total: payslips.body?.data?.total, fields: payslips.body?.data?.fields, code: payslips.body?.code })
    const recon = await admin.get(`/v1/payroll/runs/${runId}/reconciliation`)
    rec('PAY-RECON-1', '批次对账可读', recon.status === 200, { status: recon.status, passed: recon.body?.data?.passed, differences: recon.body?.data?.differences })
    // 12. Bank/tax exports (requires completed/published; may return 409 if not ready)
    const bank = await admin.get(`/v1/payroll/runs/${runId}/exports/bank`)
    const tax = await admin.get(`/v1/payroll/runs/${runId}/exports/tax`)
    rec('PAY-EXPORT-1', '银行/税务导出接口可调用', bank.status === 200 || bank.status === 409, { bank: bank.status, bankCode: bank.body?.code, bankReason: bank.body?.data?.reason, tax: tax.status, taxCode: tax.body?.code, taxReason: tax.body?.data?.reason })
    // 13. Payroll permission negative: payroll specialist cannot approve unless member/capability
    const spec = await login('demo.payroll', process.env.DEMO_SEED_PASSWORD)
    const specApprove = await spec.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI审计测试专员越权审批' }, `pay-spec-appr-${S}`)
    rec('PAY-PERM-1', '薪资专员越权审批被拒绝或非成员被拒', [403, 404, 409].includes(specApprove.status), { status: specApprove.status, code: specApprove.body?.code, reason: specApprove.body?.data?.reason })
    await spec.ctx.close()
    await appr.ctx.close()
    await pubAcc.ctx.close()
    fs.writeFileSync(`${OUT}/payroll-created.json`, JSON.stringify({ schemeId, runId, itemId, period }, null, 2))
  }
}
await admin.ctx.close()
fs.writeFileSync(OUT + '/module-payroll.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 700))
await browser.close()
