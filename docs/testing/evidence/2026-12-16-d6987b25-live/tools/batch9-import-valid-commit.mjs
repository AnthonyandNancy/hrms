import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
import path from 'node:path'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 500)) }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
const r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username: 'demo.admin', password: process.env.ADMIN_PASSWORD } })
const j = await r.json(); const csrf = j.data.csrf_token
const raw = async (method, url, data, key) => { const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) headers['Content-Type'] = 'application/json'; if (key) headers['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, replayed: rr.headers()['idempotency-replayed'] ?? null } }
const hdr = ['部门编码', '部门名称', '上级部门编码', '部门类型', '生效日期', '失效日期', '负责人员工编号']
const rows = [
  [`AI_V_A_${stamp}`, `AI有效导入部门A_${stamp}`, 'FACTORYHR-HQ', 'DEPARTMENT', '2026-12-16', '', ''],
  [`AI_V_B_${stamp}`, `AI有效导入部门B_${stamp}`, 'FACTORYHR-HQ', 'DEPARTMENT', '2026-12-16', '', ''],
]
const csv = '\uFEFF' + [hdr.join(','), ...rows.map((x) => x.join(','))].join('\r\n')
const upRes = await ctx.request.post(BASE + '/v1/imports/jobs', { headers: { Accept: 'application/json', 'X-CSRF-Token': csrf, 'Idempotency-Key': `b9-imp-${stamp}` }, multipart: { type: 'departments', mode: 'create', file: { name: `valid-${stamp}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') } } })
const up = await upRes.json()
const id = up?.data?.id
rec('IMP5-UPLOAD-VALID', '', '上传全有效部门 CSV 201', upRes.status() === 201 && id > 0, { status: upRes.status(), id })
if (id) {
  const val = await raw('POST', `/v1/imports/jobs/${id}/validate`, {}, `b9-val-${stamp}`)
  const ph = val.body?.data?.preview_hash ?? val.body?.data?.previewHash
  rec('IMP5-VALIDATE-READY', '', '校验全有效返回 valid=2 invalid=0 及 preview_hash', val.status === 200 && Number(val.body?.data?.valid_rows) === 2 && Number(val.body?.data?.invalid_rows) === 0 && !!ph, { status: val.status, valid: val.body?.data?.valid_rows, invalid: val.body?.data?.invalid_rows, previewHash: ph })
  if (ph) {
    const c = await raw('POST', `/v1/imports/jobs/${id}/commit`, { preview_hash: ph }, `b9-commit-${stamp}`)
    rec('IMP5-COMMIT-SUCCESS', '', '正确 preview_hash 提交导入 200 且 committed_rows=2', c.status === 200 && Number(c.body?.data?.committed_rows) === 2, { status: c.status, committed: c.body?.data?.committed_rows, failed: c.body?.data?.failed_rows, fields: c.body?.data?.fields, reason: c.body?.data?.reason, body: JSON.stringify(c.body?.data).slice(0, 300) })
    const replay = await raw('POST', `/v1/imports/jobs/${id}/commit`, { preview_hash: ph }, `b9-commit-${stamp}`)
    rec('IMP5-COMMIT-REPLAY', '', '同幂等键重放提交返回 200 且不重复写', replay.status === 200 && replay.replayed === 'true', { status: replay.status, replayed: replay.replayed })
    const list = await raw('GET', `/v1/imports/jobs/${id}`)
    rec('IMP5-JOB-SHOW', '', '导入任务详情 200 状态 SUCCEEDED', list.status === 200 && list.body?.data?.status === 'SUCCEEDED', { status: list.status, jobStatus: list.body?.data?.status })
  }
}
const out = { generatedAt: new Date().toISOString(), stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch9-import-valid-commit.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await ctx.close(); await browser.close()
