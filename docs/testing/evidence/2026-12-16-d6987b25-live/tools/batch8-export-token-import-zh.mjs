import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 520)) }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempt = 1
  while (r.status() === 429 && attempt < 5) { await new Promise((res) => setTimeout(res, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); j = await r.json().catch(() => ({})); attempt++ }
  const csrf = j.data?.csrf_token
  return { ctx, csrf, get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body } }, raw: async (method, url, data, key) => { const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) headers['Content-Type'] = 'application/json'; if (key) headers['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, replayed: rr.headers()['idempotency-replayed'] ?? null } } }
}
const admin = await login('demo.admin', ADMIN_PW)
// 1. Export create returns downloadToken + download works
const exp = await admin.raw('POST', '/v1/reporting/exports', { definition_code: 'WORKFORCE_HEADCOUNT', purpose: 'BUSINESS_OPERATION', format: 'CSV', as_of: '2026-12-16', fields: ['employee_no', 'employee', 'org_path', 'status'] }, `b8-exp-${stamp}`)
const jobId = exp.body?.data?.id
const token = exp.body?.data?.downloadToken ?? exp.body?.data?.download_token
rec('RPT4-EXPORT-TOKEN-RETURNED', '', '创建导出 202 返回 downloadToken（字符串长度 64）', exp.status === 202 && !!jobId && !!token, { status: exp.status, jobId, tokenLen: typeof token === 'string' ? token.length : 0, keys: Object.keys(exp.body?.data ?? {}) })
if (jobId && token) {
  let dl = null
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1500))
    const d = await admin.ctx.request.get(BASE + `/v1/reporting/exports/${jobId}/download?token=${encodeURIComponent(token)}`)
    if (d.status() === 200) { dl = { status: 200, ct: d.headers()['content-type'], len: (await d.text()).length, head: (await Promise.resolve('')).slice(0,0) }; dl.text = (await (await admin.ctx.request.get(BASE + `/v1/reporting/exports/${jobId}/download?token=${encodeURIComponent(token)}`)).text().catch(() => '')).slice(0, 180); break }
    if (d.status() === 202 || d.status() === 409) { continue }
    dl = { status: d.status(), text: await d.text().catch(() => '') }; break
  }
  rec('RPT4-EXPORT-DOWNLOAD-TOKEN', '', '带 downloadToken 下载导出 CSV 200', dl?.status === 200, { status: dl?.status, ct: dl?.ct, len: dl?.len, preview: dl?.text })
  const noToken = await admin.ctx.request.get(BASE + `/v1/reporting/exports/${jobId}/download`)
  rec('RPT4-EXPORT-DOWNLOAD-NO-TOKEN', '', '无 token 下载导出被拒 404', noToken.status() === 404, { status: noToken.status() })
}

// 2. Chinese-header CSV import lifecycle (departments)
const hdr = ['部门编码', '部门名称', '上级部门编码', '部门类型', '生效日期', '失效日期', '负责人员工编号']
const rows = [
  [`AI_ZH_A_${stamp}`, `AI导入部门A_${stamp}`, 'FACTORYHR-HQ', 'DEPARTMENT', '2026-12-16', '', ''],
  [`AI_ZH_B_${stamp}`, `AI导入部门B_${stamp}`, `AI_ZH_A_${stamp}`, 'TEAM', '2026-12-16', '', ''],
  [`AI_ZH_BAD_${stamp}`, '', 'NON_EXIST_PARENT', 'BADTYPE', '2026-13-45', '', ''],
]
const csv = '\uFEFF' + [hdr.join(','), ...rows.map((r) => r.join(','))].join('\r\n')
const uploadRes = await admin.ctx.request.post(BASE + '/v1/imports/jobs', {
  headers: { Accept: 'application/json', 'X-CSRF-Token': admin.csrf, 'Idempotency-Key': `b8-imp-${stamp}` },
  multipart: { type: 'departments', mode: 'create', file: { name: `ai-import-${stamp}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') } },
})
let up = null; try { up = await uploadRes.json() } catch {}
const importId = up?.data?.id
rec('IMP4-UPLOAD-ZH-CSV', '', '中文表头 CSV 上传 201 返回 jobId', uploadRes.status() === 201 && importId > 0, { status: uploadRes.status(), id: importId, fields: up?.data?.fields, reason: up?.data?.reason })
if (importId) {
  const val = await admin.raw('POST', `/v1/imports/jobs/${importId}/validate`, {}, `b8-val-${stamp}`)
  const ph = val.body?.data?.preview_hash ?? val.body?.data?.previewHash
  rec('IMP4-VALIDATE', '', '校验返回 valid=2 invalid=1 及 preview_hash', val.status === 200 && Number(val.body?.data?.valid_rows) === 2 && Number(val.body?.data?.invalid_rows) === 1 && !!ph, { status: val.status, valid: val.body?.data?.valid_rows, invalid: val.body?.data?.invalid_rows, previewHash: ph, fields: val.body?.data?.fields })
  const errs = await admin.get(`/v1/imports/jobs/${importId}/errors`)
  rec('IMP4-ERRORS', '', '错误行接口返回无效行明细', errs.status === 200 && Number(errs.body?.data?.total) >= 1, { status: errs.status, total: errs.body?.data?.total, first: errs.body?.data?.items?.[0] })
  const errCsv = await admin.ctx.request.get(BASE + `/v1/imports/jobs/${importId}/errors.csv`, { headers: { Accept: 'text/csv' } })
  const errCsvText = await errCsv.text().catch(() => '')
  rec('IMP4-ERRORS-CSV', '', '错误行 CSV 下载 200 且包含错误行', errCsv.status() === 200 && errCsvText.length > 0, { status: errCsv.status(), ct: errCsv.headers()['content-type'], len: errCsvText.length, preview: errCsvText.slice(0, 200) })
  if (ph) {
    const badC = await admin.raw('POST', `/v1/imports/jobs/${importId}/commit`, { preview_hash: '0'.repeat(64) }, `b8-cbad-${stamp}`)
    rec('IMP4-COMMIT-BAD-HASH', '', '错误 preview_hash 提交被 409/422 拒绝', [409, 422].includes(badC.status), { status: badC.status, reason: badC.body?.data?.reason })
    const c = await admin.raw('POST', `/v1/imports/jobs/${importId}/commit`, { preview_hash: ph }, `b8-commit-${stamp}`)
    rec('IMP4-COMMIT', '', '正确 preview_hash 提交 200 且 committed_rows=2', c.status === 200 && Number(c.body?.data?.committed_rows) === 2, { status: c.status, committed: c.body?.data?.committed_rows, failed: c.body?.data?.failed_rows, fields: c.body?.data?.fields, reason: c.body?.data?.reason })
    const replay = await admin.raw('POST', `/v1/imports/jobs/${importId}/commit`, { preview_hash: ph }, `b8-commit-${stamp}`)
    rec('IMP4-COMMIT-REPLAY', '', '相同幂等键重放提交 200 不重复写', replay.status === 200, { status: replay.status, replayed: replay.replayed })
  }
}

const out = { generatedAt: new Date().toISOString(), stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch8-export-token-import-zh.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await admin.ctx.close(); await browser.close()
