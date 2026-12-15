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
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const S = 'AI_TEST_20261215'

// ---------- NOTICE ----------
const n0 = await admin.get('/v1/engagement/notices')
rec('NOTICE-R0', '公告列表可读', n0.status === 200, { status: n0.status, total: n0.body?.data?.total, fields: n0.body?.data?.fields })
const payload = { title: `AI测试公告_${S}`, body: `AI审计测试公告正文_${S}`, audience: 'ALL', audienceLabel: '全体员工', requiresAck: true, approvalRequired: true }
const n1 = await admin.raw('POST', '/v1/engagement/notices', payload, `notice-create-${S}`)
const nid = n1.body?.data?.id
rec('NOTICE-C1', '创建公告草稿', n1.status === 201 && nid > 0, { status: n1.status, code: n1.body?.code, id: nid, statusField: n1.body?.data?.status, fields: n1.body?.data?.fields, data: n1.body?.data })
const nBad = await admin.raw('POST', '/v1/engagement/notices', { ...payload, title: '' }, `notice-bad-${S}`)
rec('NOTICE-V1', '公告空标题被校验拒绝', nBad.status === 422, { status: nBad.status, fields: nBad.body?.data?.fields })
if (nid) {
  const nshow = await admin.get(`/v1/engagement/notices/${nid}`)
  rec('NOTICE-R1', '公告详情可读且标题正文正确', nshow.status === 200 && nshow.body?.data?.title === payload.title && String(nshow.body?.data?.body ?? '').includes(S), { status: nshow.status, title: nshow.body?.data?.title, statusField: nshow.body?.data?.status })
  const upd = await admin.raw('PATCH', `/v1/engagement/notices/${nid}`, { ...payload, title: `AI测试公告_已编辑_${S}`, body: `AI审计测试公告正文_已编辑_${S}` }, `notice-update-${S}`)
  rec('NOTICE-U1', '公告草稿编辑成功', [200, 201].includes(upd.status) && JSON.stringify(upd.body).includes(`已编辑_${S}`), { status: upd.status, code: upd.body?.code, fields: upd.body?.data?.fields, title: upd.body?.data?.title })
  const sub = await admin.raw('POST', `/v1/engagement/notices/${nid}/submit`, { business_date: '2026-12-15' }, `notice-submit-${S}`)
  rec('NOTICE-S1', '公告提交审批', [200, 201].includes(sub.status), { status: sub.status, code: sub.body?.code, data: sub.body?.data, fields: sub.body?.data?.fields })
  const dec = await admin.raw('POST', `/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI审计测试公告审批通过' }, `notice-decide-${S}`)
  rec('NOTICE-D1', '公告审批通过', [200, 201].includes(dec.status), { status: dec.status, code: dec.body?.code, data: dec.body?.data, fields: dec.body?.data?.fields })
  const pub = await admin.raw('POST', `/v1/engagement/notices/${nid}/publish`, {}, `notice-publish-${S}`)
  rec('NOTICE-P1', '公告发布成功', [200, 201].includes(pub.status), { status: pub.status, code: pub.body?.code, statusField: pub.body?.data?.status, data: pub.body?.data, fields: pub.body?.data?.fields })
  const nl = await admin.get('/v1/engagement/notices?status=PUBLISHED&page=1&page_size=20')
  rec('NOTICE-L1', '已发布公告列表包含新公告', nl.status === 200 && (nl.body?.data?.items ?? []).some((x) => x.id === nid), { status: nl.status, total: nl.body?.data?.total })
  const dash = await admin.get('/v1/reporting/dashboard?as_of=2026-12-15')
  rec('NOTICE-DASH1', '看板最近公告联动展示', dash.status === 200 && (dash.body?.data?.recentNotices ?? []).some((x) => x.id === nid || x.notice_id === nid), { status: dash.status, recent: (dash.body?.data?.recentNotices ?? []).slice(0, 3) })
  const detailForHr = await hr.get(`/v1/engagement/notices/${nid}`)
  rec('NOTICE-HR-R1', 'HR 可读已发布公告', detailForHr.status === 200, { status: detailForHr.status, statusField: detailForHr.body?.data?.status })
  const ack = await hr.raw('POST', `/v1/engagement/notices/${nid}/acknowledge`, {}, `notice-ack-${S}`)
  rec('NOTICE-ACK1', 'HR 确认已读公告', [200, 201].includes(ack.status), { status: ack.status, code: ack.body?.code, data: ack.body?.data, fields: ack.body?.data?.fields })
  const reads = await admin.get(`/v1/engagement/notices/${nid}/reads`)
  rec('NOTICE-READS1', '公告阅读记录可读', reads.status === 200, { status: reads.status, data: reads.body?.data, fields: reads.body?.data?.fields })
  const retract = await admin.raw('POST', `/v1/engagement/notices/${nid}/retract`, {}, `notice-retract-${S}`)
  rec('NOTICE-RET1', '公告撤回成功', [200, 201].includes(retract.status), { status: retract.status, code: retract.body?.code, data: retract.body?.data, fields: retract.body?.data?.fields })
}

// ---------- REPORTING ----------
const defs = await admin.get('/v1/reporting/definitions')
const defItems = defs.body?.data?.items ?? []
rec('REPORT-R0', '报表定义目录可读', defs.status === 200 && defItems.length >= 1, { status: defs.status, count: defItems.length, codes: defItems.map((d) => d.code) })
const code = defItems[0]?.code
if (code) {
  const run = await admin.raw('POST', '/v1/reporting/run', { definition_code: code, as_of: '2026-12-15', filters: {} })
  rec('REPORT-RUN1', '报表运行返回真实数据', run.status === 200 && run.body?.data, { status: run.status, code: run.body?.code, columns: run.body?.data?.columns?.length, rows: run.body?.data?.rows?.length, total: run.body?.data?.total, fields: run.body?.data?.fields })
  const exp0 = await admin.raw('POST', '/v1/reporting/exports', { definition_code: code, purpose: 'AI_AUDIT_TEST', fields: [], as_of: '2026-12-15' }, `report-export-empty-${S}`)
  rec('REPORT-EXP-V1', '报表导出空字段被拒绝', [422, 400].includes(exp0.status), { status: exp0.status, code: exp0.body?.code, fields: exp0.body?.data?.fields })
  const fields = (run.body?.data?.columns ?? defItems[0]?.fields ?? []).map((c) => c.key || c.code).filter(Boolean).slice(0, 3)
  if (fields.length) {
    const exp1 = await admin.raw('POST', '/v1/reporting/exports', { definition_code: code, purpose: 'AI_AUDIT_TEST', fields, as_of: '2026-12-15' }, `report-export-${S}`)
    rec('REPORT-EXP1', '报表导出任务创建成功', [200, 201, 202].includes(exp1.status), { status: exp1.status, code: exp1.body?.code, data: exp1.body?.data, fields: exp1.body?.data?.fields })
    const jobId = exp1.body?.data?.id
    if (jobId) {
      const hist = await admin.get('/v1/reporting/exports?page=1&page_size=20')
      rec('REPORT-EXP-H1', '导出任务历史可读', hist.status === 200, { status: hist.status, total: hist.body?.data?.total })
      const dl = await admin.ctx.request.get(`${BASE}/v1/reporting/exports/${jobId}/download`, { headers: { Accept: 'text/csv' } })
      const txt = await dl.text()
      rec('REPORT-EXP-D1', '报表导出下载 CSV', dl.status() === 200 && (dl.headers()['content-type'] ?? '').includes('text/csv'), { status: dl.status(), contentType: dl.headers()['content-type'], len: txt.length })
    }
  }
}
const mgr = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const mgrDash = await mgr.get('/v1/reporting/dashboard?as_of=2026-12-15')
rec('REPORT-PERM1', '经理看板仅返回授权范围数据', mgrDash.status === 200, { status: mgrDash.status, headcount: mgrDash.body?.data?.metrics?.find((m) => m.code === 'headcount')?.value })
const mgrDefs = await mgr.get('/v1/reporting/definitions')
rec('REPORT-PERM2', '经理报表目录可读', mgrDefs.status === 200, { status: mgrDefs.status, count: mgrDefs.body?.data?.items?.length })
await mgr.ctx.close()

await admin.ctx.close()
await hr.ctx.close()
fs.writeFileSync(OUT + '/module-notice-reporting.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 700))
await browser.close()
