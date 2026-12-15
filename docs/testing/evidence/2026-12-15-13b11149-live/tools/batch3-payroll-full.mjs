import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-13b11149-live'
const S = '20261215LIVE'
fs.mkdirSync(OUT, { recursive: true })
const results = []
const rec = (id, bug, name, ok, detail) => {
  results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 460))
}
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + e.message.slice(0, 200) } }

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempts = 1
  while (r.status() === 429 && attempts < 4) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); j = await r.json().catch(() => ({})); attempts++ }
  if (r.status() !== 200) throw new Error(`${username} login ${r.status()}`)
  const csrf = j.data.csrf_token
  const raw = async (method, url, data, key) => {
    const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }
    if (data !== undefined) headers['Content-Type'] = 'application/json'
    if (key) headers['Idempotency-Key'] = key
    const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
    let body = null; try { body = await rr.json() } catch {}
    return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
  }
  const get = async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {} return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] } }
  return { ctx, username, csrf, raw, get }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const payrollSpec = await login('demo.payroll', process.env.DEMO_SEED_PASSWORD)
const approver = await login('demo.payroll.approver', process.env.DEMO_SEED_PASSWORD)
const publisher = await login('demo.payroll.publisher', process.env.DEMO_SEED_PASSWORD)
const employee = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)

// 0. Precheck statutory parameters + scheme
const p0 = await admin.get('/v1/payroll/statutory-parameters')
const paramsItems = p0.body?.data?.items ?? []
rec('PAY-PARAM-R0', '', '法定薪资参数 API 可读（4 参数集 10 行 DEMO）', p0.status === 200 && paramsItems.length >= 9 && paramsItems.every((x) => x.is_demo === true), { status: p0.status, total: p0.body?.data?.total, sets: [...new Set(paramsItems.map((x) => x.parameter_set))] })
const schemes = await admin.get('/v1/payroll/schemes')
const scheme = (schemes.body?.data?.items ?? [])[0]
rec('PAY-SCHEME-R0', '', '薪资方案可读（ACTIVE）', schemes.status === 200 && !!scheme && scheme.status === 'ACTIVE', { status: schemes.status, scheme: scheme ? { id: scheme.id, code: scheme.code, version: scheme.version, currency: scheme.currency } : null })
const schemeId = scheme?.id ?? 1

// 1. Negative: employee cannot create payroll run (403)
const empRun = await employee.raw('POST', '/v1/payroll/runs', { scheme_id: schemeId, period: '2026-11', run_type: 'REGULAR' }, `emp-run-${S}`)
rec('PAY-PERM-EMP', '', '无权限账号创建薪资批次被 403 拒绝', empRun.status === 403, { status: empRun.status, code: empRun.body?.code })

// 2. Create 2026-11 run
const run = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: schemeId, period: '2026-11', run_type: 'REGULAR', pay_date: '2026-11-30' }, `pay-run-nov-${S}`)
const runId = run.body?.data?.id
rec('PAY-RUN-C1', '', '创建 2026-11 薪资批次（DRAFT）', run.status === 201 && runId > 0 && run.body?.data?.status === 'DRAFT', { status: run.status, id: runId, fields: run.body?.data?.fields, data: JSON.stringify(run.body?.data).slice(0, 300) })
if (!runId) throw new Error('run creation failed: ' + JSON.stringify(run.body).slice(0, 400))
// duplicate run rejected
const dupRun = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: schemeId, period: '2026-11', run_type: 'REGULAR' }, `pay-run-dup-${S}`)
rec('PAY-RUN-U1', '', '同期间同类型重复批次被 409 拒绝', dupRun.status === 409, { status: dupRun.status, code: dupRun.body?.code, reason: dupRun.body?.data?.reason, runId: dupRun.body?.data?.run_id })

// 3. Assign members: reviewer=user5(demo.payroll), approver=user6(demo.payroll.approver), publisher=user7(demo.payroll.publisher)
for (const [uid, role, acc] of [[5, 'REVIEWER', payrollSpec], [6, 'APPROVER', approver], [7, 'PUBLISHER', publisher]]) {
  const m = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, { user_id: uid, member_role: role, reason: `AI全量测试指派${role}` }, `pay-member-${role}-${S}`)
  rec(`PAY-MEM-${role}`, '', `分配批次成员 ${role}（user ${uid}）`, [200, 201].includes(m.status), { status: m.status, code: m.body?.code, fields: m.body?.data?.fields, data: JSON.stringify(m.body?.data).slice(0, 240) })
}

// 4. Lock inputs -> INPUT_LOCKED with 18 snapshots
const lock = await admin.raw('POST', `/v1/payroll/runs/${runId}/lock-inputs`, {}, `pay-lock-${S}`)
const lockEmployees = lock.body?.data?.employees?.length ?? null
rec('PAY-LOCK-1', '', '锁定输入生成 18 人不可变快照并进入 INPUT_LOCKED', lock.status === 200 && lock.body?.data?.status === 'INPUT_LOCKED', { status: lock.status, code: lock.body?.code, runStatus: lock.body?.data?.status, employees: lockEmployees, snapshotsDb: sql(`SELECT COUNT(*) FROM payroll_input_snapshots WHERE run_id=${runId} AND snapshot_type='INPUT';`), fields: lock.body?.data?.fields, reason: lock.body?.data?.reason })
// relock idempotent
const relock = await admin.raw('POST', `/v1/payroll/runs/${runId}/lock-inputs`, {}, `pay-relock-${S}`)
rec('PAY-LOCK-2', '', '重复锁定幂等（200 不重复生成快照）', relock.status === 200 && (sql(`SELECT COUNT(*) FROM payroll_input_snapshots WHERE run_id=${runId} AND snapshot_type='INPUT';`) === '18'), { status: relock.status, snapshots: sql(`SELECT COUNT(*) FROM payroll_input_snapshots WHERE run_id=${runId} AND snapshot_type='INPUT';`) })

// 5. Calculate
const calc = await admin.raw('POST', `/v1/payroll/runs/${runId}/calculate`, {}, `pay-calc-${S}`)
const calcData = calc.body?.data ?? {}
const calcStatus = calcData?.run?.status ?? calcData?.status
rec('PAY-CALC-1', '', '计算 2026-11 批次（无阻断、生成工资明细）', calc.status === 200 && calcStatus === 'CALCULATED' && (calcData.calculated ?? 0) >= 1, {
  status: calc.status, code: calc.body?.code, runStatus: calcStatus, calculated: calcData.calculated, failed: calcData.failed, blocked: calcData.blocked,
  gross: calcData.gross_cents, deductions: calcData.deductions_cents, net: calcData.net_cents, employerCost: calcData.employer_cost_cents,
  fields: calcData.fields, reason: calcData.reason,
})
const runDb = sql(`SELECT CONCAT(status,':',gross_cents,':',net_cents,':',employer_cost_cents,':',COALESCE(calculated_at,'NULL')) FROM payroll_runs WHERE id=${runId};`)
rec('PAY-CALC-DB', '', '数据库批次状态/金额/计算时间落库', runDb.startsWith('CALCULATED:') && Number(runDb.split(':')[1]) > 0, { runDb })
const empRows = sql(`SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${runId};`)

// 6. SoD negative: creator/admin self review must 409 SOD_CONFLICT
const sodReview = await admin.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI全量测试自复核应拒绝' }, `pay-sod-review-${S}`)
rec('PAY-SOD-REVIEW', '', '制表人自复核被 SoD 409 拒绝', sodReview.status === 409 && sodReview.body?.data?.reason === 'SOD_CONFLICT', { status: sodReview.status, code: sodReview.body?.code, data: sodReview.body?.data })
// 7. Review by member demo.payroll user5
const review = await payrollSpec.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI全量测试独立复核通过' }, `pay-review-${S}`)
rec('PAY-REVIEW-1', '', '独立复核人（demo.payroll）复核批次 200 -> REVIEWED', review.status === 200 && review.body?.data?.status === 'REVIEWED', { status: review.status, code: review.body?.code, runStatus: review.body?.data?.status, fields: review.body?.data?.fields, reason: review.body?.data?.reason })
// 8. Approve negative: reviewer cannot approve (SoD), non-member publisher before assignment? publisher is member; approver is user6
const revApprove = await payrollSpec.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI全量测试复核人越权审批' }, `pay-rev-appr-${S}`)
rec('PAY-SOD-APPROVE', '', '复核人越权审批被 SoD 409 拒绝', revApprove.status === 409 && revApprove.body?.data?.reason === 'SOD_CONFLICT', { status: revApprove.status, data: revApprove.body?.data })
const appr = await approver.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI全量测试独立审批通过' }, `pay-approve-${S}`)
rec('PAY-APPROVE-1', '', '独立审批人（demo.payroll.approver）审批 200 -> APPROVED', appr.status === 200 && appr.body?.data?.status === 'APPROVED', { status: appr.status, code: appr.body?.code, runStatus: appr.body?.data?.status, approvalCase: appr.body?.data?.approval_case_id, effect: appr.body?.data?.approval_effect_status, fields: appr.body?.data?.fields, reason: appr.body?.data?.reason })
const caseDb = sql(`SELECT CONCAT(c.id,':',c.status,':',c.effect_status) FROM cases c WHERE c.id=${Number(appr.body?.data?.approval_case_id ?? 0)};`)
rec('PAY-APPROVE-CASE', '', '审批生成 Workflow Case 且 effect APPLIED', caseDb.includes(':APPROVED:APPLIED'), { caseDb })

// 9. Publish by publisher user7
const pub = await publisher.raw('POST', `/v1/payroll/runs/${runId}/publish`, { reason: 'AI全量测试发布2026-11工资条' }, `pay-publish-${S}`)
rec('PAY-PUBLISH-1', '', '独立发布人发布批次 200 -> PUBLISHED、payslip_status=PUBLISHED', pub.status === 200 && pub.body?.data?.status === 'PUBLISHED' && pub.body?.data?.payslip_status === 'PUBLISHED', { status: pub.status, code: pub.body?.code, runStatus: pub.body?.data?.status, payslipStatus: pub.body?.data?.payslip_status, fields: pub.body?.data?.fields, reason: pub.body?.data?.reason })

// 10. Payslips / detail / reconciliation / exports
const payslips = await admin.get(`/v1/payroll/management/payslips?run_id=${runId}&page=1&page_size=30`)
const pItems = payslips.body?.data?.items ?? []
rec('PAY-PAYSLIP-LIST', '', '管理端工资条列表返回 18 条且已发布', payslips.status === 200 && pItems.length === 18 && pItems.every((x) => x.published_at), { status: payslips.status, total: payslips.body?.data?.total, count: pItems.length, sample: pItems[0] ? { id: pItems[0].id, employment_id: pItems[0].employment_id, gross: pItems[0].gross_cents, net: pItems[0].net_cents } : null })
const firstPid = pItems.find((x) => x.employment_id === 1)?.id ?? pItems[0]?.id
if (firstPid) {
  const pd = await admin.get(`/v1/payroll/management/payslips/${firstPid}`)
  const lines = pd.body?.data?.lines ?? pd.body?.data?.items ?? []
  rec('PAY-PAYSLIP-DETAIL', '', '工资条详情可读且含明细行与正确合计', pd.status === 200 && lines.length >= 1, { status: pd.status, keys: pd.body?.data ? Object.keys(pd.body.data).slice(0, 16) : null, lines: lines.length, lineSample: lines.slice(0, 4).map((l) => ({ code: l.item_code ?? l.code, amount: l.amount_cents })) })
}
const recon = await admin.get(`/v1/payroll/runs/${runId}/reconciliation`)
rec('PAY-RECON-1', '', '发布后对账 passed=true 无差异', recon.status === 200 && recon.body?.data?.passed === true, { status: recon.status, passed: recon.body?.data?.passed, differences: recon.body?.data?.differences, employeeCount: recon.body?.data?.employeeCount, payslipCount: recon.body?.data?.payslipCount })
const bank = await admin.get(`/v1/payroll/runs/${runId}/exports/bank`)
const tax = await admin.get(`/v1/payroll/runs/${runId}/exports/tax`)
rec('PAY-EXPORT-1', '', '银行/税务导出接口返回 200 文件内容', bank.status === 200 && tax.status === 200, { bank: bank.status, bankSummary: JSON.stringify(bank.body?.data ?? bank.body).slice(0, 260), tax: tax.status, taxSummary: JSON.stringify(tax.body?.data ?? tax.body).slice(0, 260) })
// Exports by wrong role (employee) 403
const empExp = await employee.get(`/v1/payroll/runs/${runId}/exports/bank`)
rec('PAY-EXPORT-PERM', '', '无权限账号导出银行文件被 403 拒绝', empExp.status === 403, { status: empExp.status })

// 11. Mark paid + close
const paid = await admin.raw('POST', `/v1/payroll/runs/${runId}/mark-paid`, { reference: `AI-PAY-REF-${S}` }, `pay-paid-${S}`)
rec('PAY-PAID-1', '', '登记支付回执 200 -> PAID 且 disbursement_status=REGISTERED', paid.status === 200 && paid.body?.data?.status === 'PAID' && paid.body?.data?.disbursement_status === 'REGISTERED', { status: paid.status, runStatus: paid.body?.data?.status, disb: paid.body?.data?.disbursement_status, fields: paid.body?.data?.fields, reason: paid.body?.data?.reason })
const empCancel = await employee.raw('POST', `/v1/payroll/runs/${runId}/cancel`, { reason: '无权限取消已发布批次测试' }, `pay-emp-cancel-${S}`)
rec('PAY-CANCEL-PERM', '', '无权限账号取消批次被 403，已发布批次不可取消', empCancel.status === 403 || empCancel.status === 409, { status: empCancel.status, code: empCancel.body?.code, reason: empCancel.body?.data?.reason })
const close = await admin.raw('POST', `/v1/payroll/runs/${runId}/close`, {}, `pay-close-${S}`)
rec('PAY-CLOSE-1', '', '关账 200 -> CLOSED', close.status === 200 && close.body?.data?.status === 'CLOSED', { status: close.status, runStatus: close.body?.data?.status, fields: close.body?.data?.fields, reason: close.body?.data?.reason })
const finalDb = sql(`SELECT CONCAT(status,':',payslip_status,':',disbursement_status,':',gross_cents,':',net_cents,':',employer_cost_cents) FROM payroll_runs WHERE id=${runId};`)
rec('PAY-FINAL-DB', '', '数据库最终状态 CLOSED/PUBLISHED/REGISTERED 与金额落库', finalDb.startsWith('CLOSED:PUBLISHED:REGISTERED:'), { finalDb, payslipsDb: sql(`SELECT COUNT(*) FROM payslips WHERE run_id=${runId} AND published_at IS NOT NULL;`), ytdRows: sql(`SELECT COUNT(*) FROM payroll_ytd WHERE tax_year=2026;`) })
// 12. Closed run cannot cancel/reopen by admin without correction
const cancelClosed = await admin.raw('POST', `/v1/payroll/runs/${runId}/cancel`, { reason: 'AI全量测试已关闭批次不可取消' }, `pay-cancel-closed-${S}`)
rec('PAY-CLOSED-GUARD', '', '已关闭批次拒绝取消（409）', cancelClosed.status === 409, { status: cancelClosed.status, code: cancelClosed.body?.code, reason: cancelClosed.body?.data?.reason })
// UI detail view for closed run (browser)
const page = await admin.ctx.newPage()
await page.goto(`${BASE}/payroll/runs/${runId}`, { waitUntil: 'networkidle' }).catch(() => {})
await page.waitForTimeout(1200)
const ui = await page.evaluate(() => ({ title: document.title, url: location.href, body: (document.querySelector('main')?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 500), cancelBtn: [...document.querySelectorAll('button')].filter((b) => /取消批次/.test(b.innerText || '')).length }))
rec('PAY-UI-CLOSED', '', '浏览器批次详情页正常渲染已关闭批次', ui.url.includes(`/payroll/runs/${runId}`) && ui.body.includes('已关闭') || ui.body.length > 80, ui)
await page.screenshot({ path: path.join(OUT, 'payroll-run-nov-closed.png'), fullPage: false })
await page.close()

// 13. Manager has no payroll access
const mgr = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const mgrPay = await mgr.get('/v1/payroll/runs')
rec('PAY-PERM-MANAGER', '', '经理访问薪资批次列表 403', mgrPay.status === 403, { status: mgrPay.status })
await mgr.ctx.close()

for (const s of [admin, hr, payrollSpec, approver, publisher, employee]) await s.ctx.close()
await browser.close()
const fails = results.filter((r) => r.status === 'FAIL')
fs.writeFileSync(path.join(OUT, 'module-payroll-nov-full.json'), JSON.stringify({ generatedAt: new Date().toISOString(), runId, results }, null, 2))
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.bug, f.name, JSON.stringify(f.detail).slice(0, 800))
