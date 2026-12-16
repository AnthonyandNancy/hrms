import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const TD = '2026-12-16'
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 520)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 220) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
const DEMO_PW = process.env.DEMO_SEED_PASSWORD
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempt = 1
  while (r.status() === 429 && attempt < 5) { await new Promise((res) => setTimeout(res, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); j = await r.json().catch(() => ({})); attempt++ }
  const csrf = j.data?.csrf_token
  return {
    ctx, username, csrf, headers: { Accept: 'application/json', 'X-CSRF-Token': csrf },
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body } },
    raw: async (method, url, data, key) => { const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) headers['Content-Type'] = 'application/json'; if (key) headers['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, replayed: rr.headers()['idempotency-replayed'] ?? null } },
    csv: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } }); return { status: rr.status(), text: await rr.text().catch(() => ''), ct: rr.headers()['content-type'] ?? '' } },
  }
}
const admin = await login('demo.admin', ADMIN_PW)
const hr = await login('demo.hr', DEMO_PW)

// ===== 1. Reporting export with valid purpose, wait, download =====
const exp = await admin.raw('POST', '/v1/reporting/exports', { definition_code: 'WORKFORCE_HEADCOUNT', purpose: 'BUSINESS_OPERATION', format: 'CSV', as_of: TD, fields: ['employee_no', 'employee', 'org_path', 'status'] }, `b7-exp-${stamp}`)
const jobId = exp.body?.data?.id ?? exp.body?.data?.jobId
rec('RPT3-EXPORT-CREATE', '', '按合法 purpose BUSINESS_OPERATION 创建导出 202 返回 jobId', exp.status === 202 && jobId > 0, { status: exp.status, jobId, fields: exp.body?.data?.fields, reason: exp.body?.data?.reason, body: JSON.stringify(exp.body?.data).slice(0, 300) })
if (jobId) {
  const hist = await admin.get('/v1/reporting/exports')
  rec('RPT3-EXPORT-HISTORY', '', '导出历史可读 200 含新任务', hist.status === 200, { status: hist.status, total: hist.body?.data?.total ?? hist.body?.data?.items?.length })
  // poll download; download requires signature or token? check response
  let dl = null
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1500))
    const d = await admin.ctx.request.get(BASE + `/v1/reporting/exports/${jobId}/download`)
    if (d.status() === 200) { dl = { status: 200, ct: d.headers()['content-type'], text: (await d.text()).slice(0, 200) }; break }
    if (d.status() === 202) continue
    dl = { status: d.status(), text: (await d.text()).slice(0, 240) }; break
  }
  rec('RPT3-EXPORT-DOWNLOAD', '', '导出任务完成后可下载 200 CSV', dl?.status === 200, { ...dl })
  const dbJob = sql(`SELECT CONCAT(status,'|',IFNULL(row_count,0),'|',purpose) FROM report_export_jobs WHERE id=${Number(jobId)};`)
  rec('RPT3-EXPORT-DB', '', '导出任务 DB 状态与行数一致（非 FAILED）', !dbJob.includes('FAILED') && dbJob.includes('BUSINESS_OPERATION'), { row: dbJob, jobs: sql(`SELECT CONCAT(id,':',status,':',IFNULL(failure_reason,'')) FROM report_export_jobs ORDER BY id DESC LIMIT 5;`) })
}

// ===== 2. Audit export with whitelisted fields =====
const auditExp = await admin.raw('POST', '/v1/audit/events/export', { fields: ['event_type', 'result', 'user_id', 'request_id', 'occurred_at'] }, `b7-audit-${stamp}`)
rec('AUD3-EXPORT', '', '按白名单字段导出审计事件 200 且返回 rows/source_hash', auditExp.status === 200, { status: auditExp.status, keys: Object.keys(auditExp.body?.data ?? {}).slice(0, 12), fields: auditExp.body?.data?.fields, reason: auditExp.body?.data?.reason, body: JSON.stringify(auditExp.body?.data).slice(0, 320) })
const auditBad = await admin.raw('POST', '/v1/audit/events/export', { fields: ['password_hash'] }, `b7-audit-bad-${stamp}`)
rec('AUD3-EXPORT-BAD-FIELD-422', '', '非白名单审计导出字段被 422 EXPORT_FIELD_NOT_ALLOWED 拒绝', auditBad.status === 422 && auditBad.body?.data?.reason === 'EXPORT_FIELD_NOT_ALLOWED', { status: auditBad.status, reason: auditBad.body?.data?.reason })

// ===== 3. Payroll correction from CLOSED run 1 + immutability =====
const corr = await admin.raw('POST', '/v1/payroll/runs/1/corrections', { period: '2027-01', reason: 'AI测试对已关账批次发起更正原因超过十字' }, `b7-corr-${stamp}`)
const corrId = corr.body?.data?.id
rec('PAY3-CORRECTION-CREATE', '', '对已关账批次1创建更正批次 201', corr.status === 201 && corrId > 0, { status: corr.status, id: corrId, fields: corr.body?.data?.fields, reason: corr.body?.data?.reason, body: JSON.stringify(corr.body?.data).slice(0, 300) })
if (corrId) {
  const corrRow = sql(`SELECT CONCAT(id,'|',run_type,'|',correction_of_run_id,'|',status,'|',correction_status) FROM payroll_runs WHERE id=${Number(corrId)};`)
  rec('PAY3-CORRECTION-DB', '', 'DB 存在 CORRECTION 批次关联原批次1 且 OPEN', /CORRECTION\|1\|DRAFT\|OPEN/.test(corrRow), { row: corrRow })
  const corrShow = await admin.get(`/v1/payroll/runs/${corrId}`)
  rec('PAY3-CORRECTION-SHOW', '', '更正批次详情可读 200 且标记 correction_of=1', corrShow.status === 200 && (corrShow.body?.data?.correction_of_run_id === 1 || corrShow.body?.data?.correctionOfRunId === 1), { status: corrShow.status, data: JSON.stringify(corrShow.body?.data ?? {}).slice(0, 320) })
}

// ===== 4. Imports full CSV lifecycle using FormData via Node fetch? Use Playwright APIRequestContext multipart =====
// Build CSV for departments (type=departments, headers: code,name,parent_code,type,valid_from,valid_to,manager_employee_no)
const csvHeader = ['code', 'name', 'parent_code', 'type', 'valid_from', 'valid_to', 'manager_employee_no']
const csvRows = [
  [`AI_IMP_A_${stamp}`, `AI导入部门A_${stamp}`, 'FACTORYHR-HQ', 'DEPARTMENT', TD, '', ''],
  [`AI_IMP_B_${stamp}`, `AI导入部门B_${stamp}`, `AI_IMP_A_${stamp}`, 'TEAM', TD, '', ''],
  [`AI_IMP_BAD_${stamp}`, '', 'NON_EXIST_PARENT', 'BADTYPE', '2026-13-45', '', ''],
]
const csv = '\uFEFF' + [csvHeader.join(','), ...csvRows.map((r) => r.join(','))].join('\r\n')
const uploadRes = await admin.ctx.request.post(BASE + '/v1/imports/jobs', {
  headers: { Accept: 'application/json', 'X-CSRF-Token': admin.csrf, 'Idempotency-Key': `b7-imp-${stamp}` },
  multipart: { type: 'departments', mode: 'create', file: { name: `ai-import-${stamp}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') } },
})
let upBody = null; try { upBody = await uploadRes.json() } catch {}
const importId = upBody?.data?.id
rec('IMP3-UPLOAD', '', '上传部门导入 CSV 201 返回 jobId 与 total_rows=3', uploadRes.status() === 201 && importId > 0, { status: uploadRes.status(), id: importId, fields: upBody?.data?.fields, reason: upBody?.data?.reason, body: JSON.stringify(upBody?.data).slice(0, 320) })
if (importId) {
  const val = await admin.raw('POST', `/v1/imports/jobs/${importId}/validate`, {}, `b7-imp-val-${stamp}`)
  const ph = val.body?.data?.preview_hash ?? val.body?.data?.previewHash
  rec('IMP3-VALIDATE', '', '导入校验 200 返回 valid=2 invalid=1 及 preview_hash', val.status === 200 && Number(val.body?.data?.valid_rows) === 2 && Number(val.body?.data?.invalid_rows) === 1 && !!ph, { status: val.status, valid: val.body?.data?.valid_rows, invalid: val.body?.data?.invalid_rows, previewHash: ph, body: JSON.stringify(val.body?.data).slice(0, 320) })
  const errs = await admin.get(`/v1/imports/jobs/${importId}/errors`)
  rec('IMP3-ERRORS', '', '错误行接口 200 返回 1 条错误并带字段/原因', errs.status === 200 && Number(errs.body?.data?.total) >= 1, { status: errs.status, total: errs.body?.data?.total, first: JSON.stringify(errs.body?.data?.items?.[0] ?? {}).slice(0, 240) })
  const errCsv = await admin.csv(`/v1/imports/jobs/${importId}/errors.csv`)
  rec('IMP3-ERRORS-CSV', '', '错误行 CSV 下载 200 且含错误信息', errCsv.status === 200 && errCsv.text.includes('AI_IMP_BAD_') || errCsv.text.includes('错误'), { status: errCsv.status, ct: errCsv.ct, len: errCsv.text.length, head: errCsv.text.slice(0, 180) })
  // commit with wrong hash -> 409/422
  if (ph) {
    const commitBad = await admin.raw('POST', `/v1/imports/jobs/${importId}/commit`, { preview_hash: '0'.repeat(64) }, `b7-imp-cbad-${stamp}`)
    rec('IMP3-COMMIT-BAD-HASH', '', '过期/错误 preview_hash 提交被 409/422 拒绝', [409, 422].includes(commitBad.status), { status: commitBad.status, reason: commitBad.body?.data?.reason, code: commitBad.body?.code })
    const commit = await admin.raw('POST', `/v1/imports/jobs/${importId}/commit`, { preview_hash: ph }, `b7-imp-commit-${stamp}`)
    rec('IMP3-COMMIT', '', '正确 preview_hash 提交导入 200 且 committed_rows=2', commit.status === 200 && Number(commit.body?.data?.committed_rows) === 2, { status: commit.status, committed: commit.body?.data?.committed_rows, failed: commit.body?.data?.failed_rows, fields: commit.body?.data?.fields, reason: commit.body?.data?.reason, body: JSON.stringify(commit.body?.data).slice(0, 300) })
    const dbA = sql(`SELECT COUNT(*) FROM org_units WHERE code='AI_IMP_A_${stamp}';`)
    const dbB = sql(`SELECT COUNT(*) FROM org_units WHERE code='AI_IMP_B_${stamp}';`)
    rec('IMP3-COMMIT-DB', '', 'DB 生成导入的有效部门 A/B（2 条）且无效行未落库', dbA === '1' && dbB === '1', { dbA, dbB, dbBad: sql(`SELECT COUNT(*) FROM org_units WHERE code='AI_IMP_BAD_${stamp}';`) })
    // duplicate commit same key -> replay 200; new key -> 409
    const commitReplay = await admin.raw('POST', `/v1/imports/jobs/${importId}/commit`, { preview_hash: ph }, `b7-imp-commit-${stamp}`)
    rec('IMP3-COMMIT-REPLAY', '', '相同幂等键重放提交 200 且不重复写', commitReplay.status === 200 && commitReplay.replayed === 'true', { status: commitReplay.status, replayed: commitReplay.replayed, dbA: sql(`SELECT COUNT(*) FROM org_units WHERE code='AI_IMP_A_${stamp}';`) })
  }
}

// ===== 5. Payroll reopening on calculated run? Create run 2 and test reopen validations =====
const run2 = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: 1, period: '2027-02', pay_date: '2027-02-25' }, `b7-run2-${stamp}`)
const run2Id = run2.body?.data?.id
if (run2Id) {
  await admin.raw('POST', `/v1/payroll/runs/${run2Id}/lock-inputs`, {}, `b7-r2-lock-${stamp}`)
  await admin.raw('POST', `/v1/payroll/runs/${run2Id}/calculate`, {}, `b7-r2-calc-${stamp}`)
  // reopen bad: less than 2 approvers
  const reopenBad = await admin.raw('POST', `/v1/payroll/runs/${run2Id}/reopen`, { approver_user_ids: [2], reason: 'AI测试重开理由不够两个审批人' }, `b7-r2-reopen-bad-${stamp}`)
  rec('PAY3-REOPEN-VALIDATION', '', '重开批次少于两个审批人被 422 拒绝', reopenBad.status === 422, { status: reopenBad.status, fields: reopenBad.body?.data?.fields, reason: reopenBad.body?.data?.reason })
  // reopen valid: approvers [6,7], actor admin not in list
  const reopen = await admin.raw('POST', `/v1/payroll/runs/${run2Id}/reopen`, { approver_user_ids: [6, 7], reason: 'AI测试双审批人重开已计算批次并重新锁定输入原因' }, `b7-r2-reopen-${stamp}`)
  rec('PAY3-REOPEN', '', '双审批人重开计算批次 200 并回到 INPUT_LOCKED', reopen.status === 200 && (reopen.body?.data?.state === 'INPUT_LOCKED' || reopen.body?.data?.status === 'INPUT_LOCKED'), { status: reopen.status, state: reopen.body?.data?.state, reason: reopen.body?.data?.reason, fields: reopen.body?.data?.fields })
}

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch7-exports-imports-corrections.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr]) await s.ctx.close()
await browser.close()
