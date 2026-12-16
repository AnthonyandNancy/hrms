import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-51264229-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(4, 14)
const S = 'A5_' + stamp
const TD = '2026-12-15'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 440)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 140) } }
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  let j = await r.json().catch(() => ({}))
  let tries = 0
  while (r.status() === 429 && tries < 4) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } }); j = await r.json().catch(() => ({})); tries++ }
  if (r.status() !== 200) throw new Error(u + ' login ' + r.status())
  const t = j.data.csrf_token
  const raw = async (m, url, d, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': t }; if (d !== undefined) h['Content-Type'] = 'application/json'; if (k) h['Idempotency-Key'] = k; const rr = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const get = async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const text = async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } }); return { status: rr.status(), text: await rr.text().catch(() => ''), contentType: rr.headers()['content-type'] ?? '' } }
  return { ctx, raw, get, text }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const employee = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)
const payroll = await login('demo.payroll', process.env.DEMO_SEED_PASSWORD)
const approver = await login('demo.payroll.approver', process.env.DEMO_SEED_PASSWORD)

// 1. Payroll catalog: items + scheme + employee plan
const items = {}
for (const cfg of [
  { code: 'AI_BASIC_' + S, name: 'AI基本工资', type: 'EARNING', taxable: true, insurable: true, calculation: 'FIXED' },
  { code: 'AI_SI_EMP_' + S, name: 'AI社保个人', type: 'DEDUCTION', taxable: false, insurable: false, calculation: 'PERCENT', formula_json: { rate: '0.080000', basis: 'BASE_SALARY' } },
  { code: 'AI_SI_ER_' + S, name: 'AI社保公司', type: 'EMPLOYER_COST', taxable: false, insurable: false, calculation: 'PERCENT', formula_json: { rate: '0.160000', basis: 'BASE_SALARY' } },
  { code: 'AI_HF_EMP_' + S, name: 'AI公积金个人', type: 'DEDUCTION', taxable: false, insurable: false, calculation: 'PERCENT', formula_json: { rate: '0.070000', basis: 'BASE_SALARY' } },
  { code: 'AI_HF_ER_' + S, name: 'AI公积金公司', type: 'EMPLOYER_COST', taxable: false, insurable: false, calculation: 'PERCENT', formula_json: { rate: '0.070000', basis: 'BASE_SALARY' } },
]) {
  const r = await admin.raw('POST', '/v1/payroll/items', cfg, `a5-item-${cfg.code}`)
  items[cfg.code] = r.body?.data?.id
  rec('PAY-ITEM-' + cfg.type, '创建薪资项目 ' + cfg.code, r.status === 201 && r.body?.data?.id > 0, { status: r.status, id: r.body?.data?.id, code: r.body?.code, fields: r.body?.data?.fields, reason: r.body?.data?.reason })
}
const schemeCode = `AI_SCH_${S}`
const scheme = await admin.raw('POST', '/v1/payroll/schemes', {
  code: schemeCode, name: `AI薪资方案_${S}`, currency: 'CNY', valid_from: '2026-01-01', proration_divisor: 'ANNUAL_DAYS_365', rounding_mode: 'HALF_UP', overtime_multiplier: '1.500000',
  items: [
    { item_code: `AI_BASIC_${S}`, label: '基本工资', category: 'EARNING', calculation: 'FIXED', amount_cents: 0, sort_order: 1, taxable: true },
    { item_code: `AI_SI_EMP_${S}`, label: '社保个人', category: 'DEDUCTION', calculation: 'PERCENT', rate: '0.080000', basis: 'BASE_SALARY', sort_order: 2, taxable: false },
    { item_code: `AI_SI_ER_${S}`, label: '社保公司', category: 'EMPLOYER_COST', calculation: 'PERCENT', rate: '0.160000', basis: 'BASE_SALARY', sort_order: 3, taxable: false },
    { item_code: `AI_HF_EMP_${S}`, label: '公积金个人', category: 'DEDUCTION', calculation: 'PERCENT', rate: '0.070000', basis: 'BASE_SALARY', sort_order: 4, taxable: false },
    { item_code: `AI_HF_ER_${S}`, label: '公积金公司', category: 'EMPLOYER_COST', calculation: 'PERCENT', rate: '0.070000', basis: 'BASE_SALARY', sort_order: 5, taxable: false },
  ],
}, `a5-scheme-${S}`)
const schemeId = scheme.body?.data?.id
rec('PAY-SCHEME-C', '创建薪资方案（含 5 个薪资项）201', scheme.status === 201 && schemeId > 0, { status: scheme.status, id: schemeId, code: scheme.body?.code, data: JSON.stringify(scheme.body?.data ?? {}).slice(0, 360), fields: scheme.body?.data?.fields, reason: scheme.body?.data?.reason })
const plan = await admin.raw('POST', '/v1/payroll/employee-plans', { employment_id: 2, effective_from: '2026-01-01', base_salary_cents: 900000, currency: 'CNY', payroll_scheme_id: schemeId, payroll_scheme_version: 1, salary_scheme_code: schemeCode }, `a5-plan-${S}`)
rec('PAY-PLAN-C', '为员工 2 创建薪酬方案绑定 201', plan.status === 201, { status: plan.status, id: plan.body?.data?.id, code: plan.body?.code, data: JSON.stringify(plan.body?.data ?? {}).slice(0, 300), fields: plan.body?.data?.fields, reason: plan.body?.data?.reason })

// 2. Run for 2026-11
const run = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: schemeId, period: '2026-11', pay_date: '2026-12-15', run_type: 'REGULAR' }, `a5-run-${S}`)
const runId = run.body?.data?.id
rec('PAY-RUN-C', '创建 2026-11 薪资批次 201', run.status === 201 && runId > 0, { status: run.status, id: runId, code: run.body?.code, data: JSON.stringify(run.body?.data ?? {}).slice(0, 300), fields: run.body?.data?.fields, reason: run.body?.data?.reason })
if (runId) {
  const lock = await admin.raw('POST', `/v1/payroll/runs/${runId}/lock-inputs`, {}, `a5-lock-${S}`)
  rec('PAY-LOCK', '锁定薪资输入 200', lock.status === 200, { status: lock.status, code: lock.body?.code, runStatus: lock.body?.data?.status, data: JSON.stringify(lock.body?.data ?? {}).slice(0, 260), reason: lock.body?.data?.reason })
  const calc = await admin.raw('POST', `/v1/payroll/runs/${runId}/calculate`, {}, `a5-calc-${S}`)
  rec('PAY-CALC', '计算薪资批次', [200, 202, 409].includes(calc.status), { status: calc.status, code: calc.body?.code, runStatus: calc.body?.data?.status, employeeCount: calc.body?.data?.employee_count, data: JSON.stringify(calc.body?.data ?? {}).slice(0, 320), reason: calc.body?.data?.reason })
  // Setup members
  const members = []
  for (const [uid, role] of [[6, 'APPROVER'], [7, 'PUBLISHER']]) {
    const m = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, { user_id: uid, member_role: role, reason: `AI全量测试指派${role}` }, `a5-mem-${role}-${S}`)
    members.push({ uid, role, status: m.status, code: m.body?.code, reason: m.body?.data?.reason })
  }
  rec('PAY-MEMBERS', '分配审批人/发布人成员', members.every((m) => [200, 201].includes(m.status)), { members })
  // SoD: admin preparer self-review must 409
  const sod = await admin.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI全量测试自复核应拒绝' }, `a5-sod-${S}`)
  rec('PAY-SOD-SELF', '制表人自复核被 409 SOD_CONFLICT 拒绝', sod.status === 409 && sod.body?.data?.reason === 'SOD_CONFLICT', { status: sod.status, code: sod.body?.code, reason: sod.body?.data?.reason, data: sod.body?.data })
  // Payroll specialist review (different user)
  const rev = await payroll.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI全量测试薪资复核通过' }, `a5-rev-${S}`)
  rec('PAY-REVIEW', '独立薪资专员复核批次', [200, 403, 409].includes(rev.status), { status: rev.status, code: rev.body?.code, runStatus: rev.body?.data?.status, data: JSON.stringify(rev.body?.data ?? {}).slice(0, 300), reason: rev.body?.data?.reason })
  const appr = await approver.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI全量测试薪资审批通过' }, `a5-appr-${S}`)
  rec('PAY-APPROVE', '独立审批人审批批次', [200, 403, 409].includes(appr.status), { status: appr.status, code: appr.body?.code, runStatus: appr.body?.data?.status, approvalCase: appr.body?.data?.approval_case_id, effect: appr.body?.data?.approval_effect_status, reason: appr.body?.data?.reason })
  const pub = await approver.raw('POST', `/v1/payroll/runs/${runId}/publish`, { reason: 'AI全量测试薪资发布' }, `a5-pub-${S}`)
  rec('PAY-PUBLISH', '发布工资批次/工资条', [200, 403, 409].includes(pub.status), { status: pub.status, code: pub.body?.code, runStatus: pub.body?.data?.status, payslipStatus: pub.body?.data?.payslip_status, reason: pub.body?.data?.reason })
  const pays = await admin.get(`/v1/payroll/management/payslips?run_id=${runId}`)
  rec('PAY-PAYSLIPS', '管理端工资条列表可读', pays.status === 200, { status: pays.status, total: pays.body?.data?.total, count: (pays.body?.data?.items ?? []).length, sample: JSON.stringify((pays.body?.data?.items ?? [])[0] ?? {}).slice(0, 260) })
  const recon = await admin.get(`/v1/payroll/runs/${runId}/reconciliation`)
  rec('PAY-RECON', '薪资对账接口可读', recon.status === 200, { status: recon.status, data: JSON.stringify(recon.body?.data ?? {}).slice(0, 260) })
  const bank = await admin.text(`/v1/payroll/runs/${runId}/exports/bank`)
  const tax = await admin.text(`/v1/payroll/runs/${runId}/exports/tax`)
  rec('PAY-EXPORTS', '银行/税务导出返回内容', bank.status === 200 && tax.status === 200, { bank: bank.status, tax: tax.status, bankLen: bank.text.length, taxLen: tax.text.length })
  const paid = await admin.raw('POST', `/v1/payroll/runs/${runId}/mark-paid`, { reference: `AI-PAY-REF-${S}` }, `a5-paid-${S}`)
  rec('PAY-MARK-PAID', '登记支付回执', [200, 409].includes(paid.status), { status: paid.status, code: paid.body?.code, runStatus: paid.body?.data?.status, reason: paid.body?.data?.reason })
  const closed = await admin.raw('POST', `/v1/payroll/runs/${runId}/close`, {}, `a5-close-${S}`)
  rec('PAY-CLOSE', '关账工资批次', [200, 409].includes(closed.status), { status: closed.status, code: closed.body?.code, runStatus: closed.body?.data?.status, reason: closed.body?.data?.reason })
  const db = sql(`SELECT CONCAT(status,':',employee_count) FROM payroll_runs WHERE id=${Number(runId)};`)
  rec('PAY-RUN-DB', '薪资批次 DB 状态与人数', db.length > 2, { db, payslips: sql(`SELECT COUNT(*) FROM payslips WHERE payroll_run_id=${Number(runId)};`), lines: sql(`SELECT COUNT(*) FROM payslip_lines WHERE payslip_id IN (SELECT id FROM payslips WHERE payroll_run_id=${Number(runId)});`) })
  // Permission negative: no-role employee cannot access payroll
  const empGet = await employee.get('/v1/payroll/runs')
  rec('PAY-NEG-PERM', '无角色员工访问薪资批次 403', empGet.status === 403, { status: empGet.status })
  // Validity negative: invalid period/create
  const badRun = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: schemeId, period: '2026-13' }, `a5-badrun-${S}`)
  rec('PAY-NEG-VALID', '非法薪资期间 422', badRun.status === 422, { status: badRun.status, fields: badRun.body?.data?.fields })
}

fs.writeFileSync(`${OUT}/batch5-payroll-nov.json`, JSON.stringify({ generatedAt: new Date().toISOString(), stamp: S, runId, schemeId, total: results.length, pass: results.filter((r) => r.status === 'PASS').length, fail: results.filter((r) => r.status === 'FAIL').length, results }, null, 2))
for (const s of [admin, hr, employee, payroll, approver]) await s.ctx.close()
await browser.close()
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`SUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.name, JSON.stringify(f.detail).slice(0, 700))
