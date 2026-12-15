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
const nid = 1

// Existing notice #1 is PENDING_APPROVAL created by admin (user1). HR (user2) has engagement.notice.publish? Check: if HR lacks publish, admin override with >=10 char reason.
const detail0 = await admin.get(`/v1/engagement/notices/${nid}`)
rec('NOTICE2-R1', '待审批公告详情可读', detail0.status === 200 && detail0.body?.data?.status === 'PENDING_APPROVAL', { status: detail0.status, statusField: detail0.body?.data?.status })
// Try HR decision first (if HR has publish capability; from role grants HR_ADMIN does have engagement.notice.publish)
const decHr = await hr.raw('POST', `/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI审计测试HR审批通过' }, `notice-hr-decide-${S}`)
let decided = decHr.status
rec('NOTICE2-D1', 'HR 审批他人公告不触发自审批', [200, 201].includes(decHr.status), { status: decHr.status, code: decHr.body?.code, data: decHr.body?.data, fields: decHr.body?.data?.fields, reason: decHr.body?.data?.reason })
if (![200, 201].includes(decHr.status)) {
  // Admin override path: requires reason >=10 chars (DecisionController accepts reason)
  const decAdmin = await admin.raw('POST', `/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI审计测试管理员覆盖审批', reason: 'AI审计测试管理员覆盖审批原因说明超过十字' }, `notice-admin-decide-${S}`)
  decided = decAdmin.status
  rec('NOTICE2-D2', '管理员按覆盖契约（reason≥10字）审批公告', [200, 201].includes(decAdmin.status), { status: decAdmin.status, code: decAdmin.body?.code, data: decAdmin.body?.data, fields: decAdmin.body?.data?.fields, reason: decAdmin.body?.data?.reason })
}
const afterDec = await admin.get(`/v1/engagement/notices/${nid}`)
rec('NOTICE2-R2', '审批后公告状态为已批准/待发布', afterDec.status === 200 && ['APPROVED', 'PENDING_PUBLISH', 'PUBLISHED'].includes(afterDec.body?.data?.status), { status: afterDec.status, statusField: afterDec.body?.data?.status })
// Publish
const pub = await admin.raw('POST', `/v1/engagement/notices/${nid}/publish`, { business_date: '2026-12-15' }, `notice-publish2-${S}`)
rec('NOTICE2-P1', '公告发布成功', [200, 201].includes(pub.status), { status: pub.status, code: pub.body?.code, statusField: pub.body?.data?.status, data: pub.body?.data, fields: pub.body?.data?.fields })
if ([200, 201].includes(pub.status)) {
  const nl = await admin.get('/v1/engagement/notices?status=PUBLISHED&page=1&page_size=20')
  rec('NOTICE2-L1', '已发布公告列表包含该公告', nl.status === 200 && (nl.body?.data?.items ?? []).some((x) => x.id === nid), { status: nl.status, total: nl.body?.data?.total })
  const dash = await admin.get('/v1/reporting/dashboard?as_of=2026-12-15')
  rec('NOTICE2-DASH1', '看板最近公告联动展示该公告', dash.status === 200 && (dash.body?.data?.recentNotices ?? []).some((x) => x.id === nid || x.notice_id === nid), { status: dash.status, recent: (dash.body?.data?.recentNotices ?? []).slice(0, 2) })
  // HR acknowledge as reader
  const ack = await hr.raw('POST', `/v1/engagement/notices/${nid}/acknowledge`, {}, `notice-ack2-${S}`)
  rec('NOTICE2-ACK1', 'HR 确认阅读已发布公告', [200, 201].includes(ack.status), { status: ack.status, code: ack.body?.code, data: ack.body?.data, fields: ack.body?.data?.fields })
  const reads = await admin.get(`/v1/engagement/notices/${nid}/reads`)
  rec('NOTICE2-READS1', '阅读记录含 HR 确认', reads.status === 200 && ((reads.body?.data?.read_user_ids ?? []).includes(2) || (reads.body?.data?.items ?? []).some((x) => x.user_id === 2 || x.userId === 2)), { status: reads.status, read_user_ids: reads.body?.data?.read_user_ids, total: reads.body?.data?.total })
  // Manager read of published notice (MANAGED anchor)
  const mgr = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
  const mgrList = await mgr.get('/v1/engagement/notices?page=1&page_size=20')
  rec('NOTICE2-PERM1', '经理可读已发布公告列表', mgrList.status === 200, { status: mgrList.status, total: mgrList.body?.data?.total })
  await mgr.ctx.close()
  // Retract
  const retract = await admin.raw('POST', `/v1/engagement/notices/${nid}/retract`, {}, `notice-retract2-${S}`)
  rec('NOTICE2-RET1', '公告撤回成功', [200, 201].includes(retract.status), { status: retract.status, code: retract.body?.code, data: retract.body?.data, fields: retract.body?.data?.fields })
  const afterRet = await admin.get(`/v1/engagement/notices/${nid}`)
  rec('NOTICE2-R3', '撤回后状态为 RETRACTED/对应状态', afterRet.status === 200 && !['PUBLISHED', 'DRAFT'].includes(afterRet.body?.data?.status), { status: afterRet.status, statusField: afterRet.body?.data?.status })
}

// ---------- REPORTING (correct purpose enum) ----------
const defs = await admin.get('/v1/reporting/definitions')
const defItems = defs.body?.data?.items ?? []
const code = defItems[0]?.code
if (code) {
  const run = await admin.raw('POST', '/v1/reporting/run', { definition_code: code, as_of: '2026-12-15', filters: {} })
  const fields = (run.body?.data?.columns ?? defItems[0]?.fields ?? []).map((c) => c.key || c.code).filter(Boolean).slice(0, 3)
  rec('REPORT2-RUN1', '报表运行返回列定义', run.status === 200 && fields.length > 0, { status: run.status, code, columns: run.body?.data?.columns, rows: run.body?.data?.rows?.length, total: run.body?.data?.total })
  const exp1 = await admin.raw('POST', '/v1/reporting/exports', { definition_code: code, purpose: 'BUSINESS_OPERATION', fields, as_of: '2026-12-15' }, `report-export3-${S}`)
  rec('REPORT2-EXP1', '报表导出任务创建成功', [200, 201, 202].includes(exp1.status), { status: exp1.status, code: exp1.body?.code, data: exp1.body?.data, fields: exp1.body?.data?.fields })
  const jobId = exp1.body?.data?.id
  if (jobId) {
    const hist = await admin.get('/v1/reporting/exports?page=1&page_size=20')
    rec('REPORT2-H1', '导出任务历史可读', hist.status === 200, { status: hist.status, total: hist.body?.data?.total })
    const dl = await admin.ctx.request.get(`${BASE}/v1/reporting/exports/${jobId}/download`, { headers: { Accept: 'text/csv' } })
    const txt = await dl.text()
    rec('REPORT2-D1', '报表导出下载 CSV 内容', dl.status() === 200 && (dl.headers()['content-type'] ?? '').includes('text/csv') && txt.length > 0, { status: dl.status(), contentType: dl.headers()['content-type'], len: txt.length, preview: txt.slice(0, 120) })
  }
}

await admin.ctx.close(); await hr.ctx.close()
fs.writeFileSync(OUT + '/module-notice-reporting2.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 700))
await browser.close()
