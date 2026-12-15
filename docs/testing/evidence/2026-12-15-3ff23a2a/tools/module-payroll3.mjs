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
const period = '2026-12'
const schemeId = 1

// 1. Close attendance 2026-12 (requires time.attendance.manage; admin has it)
const close = await hr.raw('POST', '/v1/time/attendance/closings', { month: period }, `att-close-${S}`)
rec('PAY3-CLOSE1', '关闭 2026-12 考勤期间生成冻结时间事实', [200, 201].includes(close.status), { status: close.status, code: close.body?.code, data: close.body?.data, fields: close.body?.data?.fields, reason: close.body?.data?.reason })
// 2. Cancel blocked run #1
const cancel = await admin.raw('POST', '/v1/payroll/runs/1/cancel', { reason: 'AI审计测试取消阻断批次以重建' }, `pay-cancel-${S}`)
rec('PAY3-CANCEL1', '取消带阻断的工资批次 #1', [200, 201].includes(cancel.status), { status: cancel.status, code: cancel.body?.code, runStatus: cancel.body?.data?.status, fields: cancel.body?.data?.fields, reason: cancel.body?.data?.reason })
// 3. Create new run for 2026-12 (since previous cancelled)
const run = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: schemeId, period, run_type: 'REGULAR', pay_date: '2026-12-31' }, `pay-run3-${S}`)
const runId = run.body?.data?.id
rec('PAY3-RUN-C1', '重建 2026-12 工资批次', run.status === 201 && runId > 0, { status: run.status, runId, runStatus: run.body?.data?.status, fields: run.body?.data?.fields })
if (runId) {
  // 4. Assign three distinct users: reviewer=user5 (payroll specialist), approver=user6, publisher=user7
  const m1 = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, { user_id: 5, member_role: 'REVIEWER', reason: 'AI审计测试指派复核人u5' }, `pay3-m1-${S}`)
  const m2 = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'APPROVER', reason: 'AI审计测试指派审批人u6' }, `pay3-m2-${S}`)
  const m3 = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, { user_id: 7, member_role: 'PUBLISHER', reason: 'AI审计测试指派发布人u7' }, `pay3-m3-${S}`)
  rec('PAY3-MEM1', '分配三个不同成员角色', [200, 201].includes(m1.status) && [200, 201].includes(m2.status) && [200, 201].includes(m3.status), { m1: m1.status, m2: m2.status, m3: m3.status })
  // 5. Lock & calculate
  const lock = await admin.raw('POST', `/v1/payroll/runs/${runId}/lock-inputs`, {}, `pay3-lock-${S}`)
  rec('PAY3-LOCK1', '锁定输入', [200, 201].includes(lock.status), { status: lock.status, runStatus: lock.body?.data?.status, fields: lock.body?.data?.fields, reason: lock.body?.data?.reason })
  const calc = await admin.raw('POST', `/v1/payroll/runs/${runId}/calculate`, {}, `pay3-calc-${S}`)
  rec('PAY3-CALC1', '计算批次（应无阻断）', [200, 201].includes(calc.status), { status: calc.status, runStatus: calc.body?.data?.run?.status ?? calc.body?.data?.status, blocked: calc.body?.data?.blocked, failed: calc.body?.data?.failed, calculated: calc.body?.data?.calculated, fields: calc.body?.data?.fields, reason: calc.body?.data?.reason })
  // 6. Review via user5 (demo.payroll), but user5 may lack payroll.run.review capability; fallback user6
  const revAcc = await login('demo.payroll', process.env.DEMO_SEED_PASSWORD)
  const apprAcc = await login('demo.payroll.approver', process.env.DEMO_SEED_PASSWORD)
  const pubAcc = await login('demo.payroll.publisher', process.env.DEMO_SEED_PASSWORD)
  let rev = await revAcc.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI审计测试薪资复核' }, `pay3-rev-${S}`)
  let revBy = 'demo.payroll'
  if (![200, 201].includes(rev.status)) { rev = await apprAcc.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI审计测试薪资复核' }, `pay3-rev2-${S}`); revBy = 'demo.payroll.approver' }
  rec('PAY3-REV1', '薪资复核成功', [200, 201].includes(rev.status), { by: revBy, status: rev.status, runStatus: rev.body?.data?.status, code: rev.body?.code, fields: rev.body?.data?.fields, reason: rev.body?.data?.reason })
  // 7. Approve via user7 (publisher account = PAYROLL_APPROVER role, distinct from reviewer & preparer)
  let appr = await pubAcc.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI审计测试薪资审批' }, `pay3-appr-${S}`)
  let apprBy = 'demo.payroll.publisher'
  if (![200, 201].includes(appr.status)) { appr = await apprAcc.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI审计测试薪资审批' }, `pay3-appr2-${S}`); apprBy = 'demo.payroll.approver' }
  rec('PAY3-APPR1', '薪资审批成功', [200, 201].includes(appr.status), { by: apprBy, status: appr.status, runStatus: appr.body?.data?.status, code: appr.body?.code, fields: appr.body?.data?.fields, reason: appr.body?.data?.reason })
  // 8. Publish via remaining distinct member: if approver=user7, publisher member is user7 (same), so try user6 or admin override; SoD requires four distinct roles preparer=1, reviewer=5/6, approver=7, publisher=6?
  let pubs = []
  for (const [u, acc] of [['demo.payroll.approver', apprAcc], ['demo.payroll.publisher', pubAcc], ['demo.payroll', revAcc]]) {
    const r = await acc.raw('POST', `/v1/payroll/runs/${runId}/publish`, { reason: 'AI审计测试薪资发布说明' }, `pay3-pub-${u}-${S}`)
    pubs.push({ u, status: r.status, code: r.body?.code, runStatus: r.body?.data?.status, reason: r.body?.data?.reason })
    if ([200, 201].includes(r.status)) break
  }
  rec('PAY3-PUB1', '薪资发布成功', pubs.some((p) => [200, 201].includes(p.status)), { attempts: pubs })
  // 9. Final detail, payslips, recon, exports
  const detail = await admin.get(`/v1/payroll/runs/${runId}`)
  rec('PAY3-RUN-R1', '批次详情最终状态', detail.status === 200, { status: detail.status, runStatus: detail.body?.data?.status, employees: detail.body?.data?.employees?.length, totals: { gross: detail.body?.data?.gross_cents, net: detail.body?.data?.net_cents } })
  const payslips = await admin.get(`/v1/payroll/management/payslips?run_id=${runId}`)
  rec('PAY3-PAYSLIP1', '管理端工资条列表可读', payslips.status === 200 && (payslips.body?.data?.items?.length ?? 0) >= 1, { status: payslips.status, total: payslips.body?.data?.total, fields: payslips.body?.data?.fields, sample: (payslips.body?.data?.items ?? [])[0] })
  const recon = await admin.get(`/v1/payroll/runs/${runId}/reconciliation`)
  rec('PAY3-RECON1', '对账结果通过', recon.status === 200 && recon.body?.data?.passed === true, { status: recon.status, passed: recon.body?.data?.passed, differences: recon.body?.data?.differences, employeeCount: recon.body?.data?.employeeCount, payslipCount: recon.body?.data?.payslipCount })
  const bank = await admin.get(`/v1/payroll/runs/${runId}/exports/bank`)
  const tax = await admin.get(`/v1/payroll/runs/${runId}/exports/tax`)
  rec('PAY3-EXPORT1', '银行/税务导出成功', bank.status === 200 && tax.status === 200, { bank: bank.status, bankBytes: JSON.stringify(bank.body?.data ?? '').length, bankReason: bank.body?.data?.reason, tax: tax.status, taxBytes: JSON.stringify(tax.body?.data ?? '').length, taxReason: tax.body?.data?.reason })
  fs.writeFileSync(`${OUT}/payroll-created2.json`, JSON.stringify({ schemeId, runId, period }, null, 2))
  await revAcc.ctx.close(); await apprAcc.ctx.close(); await pubAcc.ctx.close()
}
await admin.ctx.close(); await hr.ctx.close()
fs.writeFileSync(OUT + '/module-payroll3.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 700))
await browser.close()
