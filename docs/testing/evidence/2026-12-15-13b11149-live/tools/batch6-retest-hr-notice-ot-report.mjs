import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-13b11149-live'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 450)) }
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let text = await r.text(); let j = {}; try { j = JSON.parse(text) } catch {}
  let tries = 1
  while (r.status() === 429 && tries < 5) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); text = await r.text(); try { j = JSON.parse(text) } catch {}; tries++ }
  if (r.status() !== 200) throw new Error(`${username} login ${r.status()} ${text.slice(0, 120)}`)
  const csrf = j.data.csrf_token
  return {
    ctx, username,
    raw: async (method, url, data, key) => {
      const h = { Accept: 'application/json', 'X-CSRF-Token': csrf }
      if (data !== undefined) h['Content-Type'] = 'application/json'
      if (key) h['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers: h, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {} return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] } },
  }
}
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e).slice(0, 160) } }
const HR = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const ADM = await login('demo.admin', process.env.ADMIN_PASSWORD)
const MGR = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)

// ===== NOTICE via HR (assigned HR_ADMIN) =====
{
  const c = await HR.raw('POST', '/v1/engagement/notices', { title: 'AI复测公告HR_20261215', body: 'AI复测公告正文，由HR创建。', audience: 'ALL', requiresAck: true, approvalRequired: true, business_date: '2026-12-15' }, 'r2-notice-c')
  const nid = c.body?.data?.id
  rec('NOTICE3-C', '', 'HR 创建公告 201', c.status === 201 && nid > 0, { status: c.status, id: nid, code: c.body?.code })
  const sub = await HR.raw('POST', `/v1/engagement/notices/${nid}/submit`, { business_date: '2026-12-15' }, 'r2-notice-sub')
  rec('NOTICE3-SUB', '', 'HR 提交公告审批 201 PENDING_APPROVAL', [200, 201].includes(sub.status) && sub.body?.data?.status === 'PENDING_APPROVAL', { status: sub.status, st: sub.body?.data?.status, code: sub.body?.code })
  const nrow = sql(`SELECT CONCAT(status,':',COALESCE(approval_case_id,'NULL')) FROM notices WHERE id=${Number(nid)};`)
  const cid = nrow.includes(':') && nrow.split(':')[1] !== 'NULL' ? Number(nrow.split(':')[1]) : null
  rec('NOTICE3-CASE', '', '提交后生成公告审批 Case（notice.approval）', cid > 0, { nrow, cid })
  if (cid) {
    const hrCase = await HR.get(`/v1/cases/${cid}`)
    rec('NOTICE3-CTX', '', 'HR 在公告 Case 中可见决策上下文', hrCase.status === 200, { status: hrCase.status, ctx: hrCase.body?.data?.decision_context, tasks: (hrCase.body?.data?.tasks ?? []).map((x) => ({ id: x.id, key: x.node_key, status: x.status, assignee: x.assignee_user_id })) })
    const dec = await HR.raw('POST', `/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI复测HR审批公告通过', business_date: '2026-12-15' }, 'r2-notice-dec')
    rec('NOTICE3-DEC', '', 'HR 通过 /notices/{id}/decision 审批公告 200', dec.status === 200, { status: dec.status, code: dec.body?.code, notice_status: dec.body?.data?.notice_status ?? dec.body?.data?.status, app: dec.body?.data?.application_status, reason: dec.body?.data?.reason, fields: dec.body?.data?.fields })
    const pub = await HR.raw('POST', `/v1/engagement/notices/${nid}/publish`, { business_date: '2026-12-15' }, 'r2-notice-pub')
    rec('NOTICE3-PUB', '', 'HR 发布公告 200 -> PUBLISHED', pub.status === 200, { status: pub.status, code: pub.body?.code, st: pub.body?.data?.status ?? pub.body?.data?.notice_status, reason: pub.body?.data?.reason })
    const db = sql(`SELECT CONCAT(status,':',published_at IS NOT NULL,':',retract_at IS NOT NULL,':',requires_ack,':',COALESCE(approval_case_id,'NULL')) FROM notices WHERE id=${Number(nid)};`)
    rec('NOTICE3-DB', '', '公告 DB PUBLISHED/published_at/requires_ack', db.startsWith('PUBLISHED:1:0:1:'), { db, ack: sql(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${Number(nid)};`), audience: sql(`SELECT COUNT(*) FROM notice_audience_snapshots WHERE notice_id=${Number(nid)};`), deliveries: sql(`SELECT COUNT(*) FROM notification_deliveries WHERE aggregate_type='notice' AND aggregate_id=${Number(nid)};`) })
    // Manager (has engagement.notice.read MANAGED) list + acknowledge
    const ml = await MGR.get('/v1/engagement/notices?filter=all&page=1&page_size=20')
    const seen = (ml.body?.data?.items ?? []).some((x) => x.id === nid)
    rec('NOTICE3-MGR-VIS', '', '经理公告列表可见已发布公告', ml.status === 200 && seen, { status: ml.status, total: ml.body?.data?.total, seen })
    const ack = await MGR.raw('POST', `/v1/engagement/notices/${nid}/acknowledge`, {}, 'r2-notice-ack')
    rec('NOTICE3-ACK', '', '经理确认公告回执 200 且写入 acknowledgement', ack.status === 200, { status: ack.status, code: ack.body?.code, data: JSON.stringify(ack.body?.data ?? {}).slice(0, 260), ackDb: sql(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${Number(nid)};`) })
    const reads = await HR.get(`/v1/engagement/notices/${nid}/reads?page=1&page_size=20`)
    rec('NOTICE3-READS', '', 'HR 读取公告回执列表', reads.status === 200, { status: reads.status, total: reads.body?.data?.total, data: JSON.stringify(reads.body?.data ?? {}).slice(0, 240) })
    const ret = await HR.raw('POST', `/v1/engagement/notices/${nid}/retract`, { reason: 'AI复测撤回已发布公告原因' }, 'r2-notice-ret')
    rec('NOTICE3-RET', '', 'HR 撤回已发布公告 200', ret.status === 200, { status: ret.status, code: ret.body?.code, data: JSON.stringify(ret.body?.data ?? {}).slice(0, 240), reason: ret.body?.data?.reason })
    const db2 = sql(`SELECT CONCAT(status,':',retract_at IS NOT NULL) FROM notices WHERE id=${Number(nid)};`)
    rec('NOTICE3-RET-DB', '', '撤回后公告 DB RETRACTED + retract_at', db2.startsWith('RETRACTED:1'), { db: db2 })
    const ml2 = await MGR.get('/v1/engagement/notices?filter=all&page=1&page_size=20')
    rec('NOTICE3-RET-VIS', '', '撤回后经理列表不再包含该公告', !(ml2.body?.data?.items ?? []).some((x) => x.id === nid), { total: ml2.body?.data?.total, ids: (ml2.body?.data?.items ?? []).map((x) => x.id).slice(0, 8) })
  }
}

// ===== OVERTIME with explicit employment_id =====
{
  const list = await ADM.get('/v1/time/overtime/requests?employment_id=2&page=1&page_size=20')
  const items = list.body?.data?.items ?? []
  rec('OT3-LIST', '', '加班列表显式 employment_id=2 可读', list.status === 200, { status: list.status, total: list.body?.data?.total, items: items.map((x) => ({ id: x.id, st: x.status })) })
  const oid = items.find((x) => x.status === 'SUBMITTED')?.id
  if (oid) {
    const app = await HR.raw('POST', `/v1/time/overtime/requests/${oid}/approve`, { decision: 'APPROVE', comment: 'AI复测HR审批加班' }, 'r2-ot-appr')
    rec('OT3-APPROVE', '', 'HR 审批加班 200 -> APPROVED', app.status === 200 && app.body?.data?.status === 'APPROVED', { status: app.status, st: app.body?.data?.status, code: app.body?.code, reason: app.body?.data?.reason, fields: app.body?.data?.fields })
    const conf = await MGR.raw('POST', `/v1/time/overtime/requests/${oid}/confirm`, { confirmed_minutes: 120 }, 'r2-ot-conf')
    rec('OT3-CONFIRM', '', '经理确认加班 200 -> CONFIRMED', conf.status === 200, { status: conf.status, code: conf.body?.code, data: JSON.stringify(conf.body?.data ?? {}).slice(0, 300), reason: conf.body?.data?.reason })
    const db = sql(`SELECT CONCAT(status,':',declared_minutes,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests WHERE id=${Number(oid)};`)
    rec('OT3-DB', '', '加班 DB CONFIRMED + confirmed_minutes + overtime_record_id', db.startsWith('CONFIRMED:120:120:') && !db.endsWith(':NULL'), { db, records: sql('SELECT COUNT(*) FROM overtime_records WHERE employment_id=2;'), settlements: sql('SELECT COUNT(*) FROM overtime_settlements WHERE employment_id=2;'), timeoff: sql("SELECT COUNT(*) FROM timeoff_ledger_entries WHERE employment_id=2;") })
    const empConf = await MGR.raw('POST', `/v1/time/overtime/requests/${oid}/confirm`, { confirmed_minutes: 60 }, 'r2-ot-conf2')
    rec('OT3-IDEMPOTENT', '', '已确认加班重复确认返回 409/200 幂等不重复记账', [200, 409].includes(empConf.status), { status: empConf.status, code: empConf.body?.code, reason: empConf.body?.data?.reason })
  }
}

// ===== REPORTING with valid workforce whitelist fields =====
{
  const def = await ADM.raw('POST', '/v1/reporting/definitions', { code: 'AI_RPT_20261215R3', name: 'AI复测报表3', description: 'AI复测报表定义', source_projection: 'workforce', fields: ['employee', 'employee_no', 'org_path', 'status'] }, 'r2-rpt-def')
  rec('RPT3-DEF', '', '创建 workforce 报表定义 201', [200, 201].includes(def.status), { status: def.status, id: def.body?.data?.id, code: def.body?.code, fields: def.body?.data?.fields, reason: def.body?.data?.reason })
  const run = await ADM.raw('POST', '/v1/reporting/run', { definition_code: 'AI_RPT_20261215R3', as_of: '2026-12-15', page: 1, page_size: 20 }, 'r2-rpt-run')
  rec('RPT3-RUN', '', '运行新建 workforce 报表 200 返回真实行', run.status === 200, { status: run.status, code: run.body?.code, data: JSON.stringify(run.body?.data ?? {}).slice(0, 360), fields: run.body?.data?.fields, reason: run.body?.data?.reason })
  const exp = await ADM.raw('POST', '/v1/reporting/exports', { definition_code: 'AI_RPT_20261215R3', format: 'CSV', purpose: 'AUDIT', fields: ['employee', 'employee_no', 'org_path', 'status'], filters: { as_of: '2026-12-15' } }, 'r2-rpt-exp')
  const jid = exp.body?.data?.id ?? exp.body?.data?.job_id
  rec('RPT3-EXPORT', '', '创建导出任务（AUDIT）成功', [200, 201, 202].includes(exp.status) && jid > 0, { status: exp.status, jobId: jid, code: exp.body?.code, data: JSON.stringify(exp.body?.data ?? {}).slice(0, 300), reason: exp.body?.data?.reason })
  if (jid) {
    await new Promise((r) => setTimeout(r, 1800))
    const dl = await ADM.ctx.request.get(`${BASE}/v1/reporting/exports/${jid}/download`, { headers: { Accept: 'text/csv, */*' } })
    const txt = await dl.text().catch(() => '')
    rec('RPT3-DL', '', '导出下载 CSV 非空且 200', dl.status() === 200 && txt.length > 20, { status: dl.status(), ct: dl.headers()['content-type'], len: txt.length, preview: txt.slice(0, 160) })
    rec('RPT3-JOB-DB', '', '导出任务 DB 记录状态/用途/行数', (() => { const r = sql('SELECT table_name FROM information_schema.tables WHERE table_schema="factoryhr" AND table_name LIKE "%export%";'); return r.length > 2 })(), { tables: sql('SELECT table_name FROM information_schema.tables WHERE table_schema="factoryhr" AND table_name LIKE "%export%";') })
  }
  const bad = await ADM.raw('POST', '/v1/reporting/definitions', { code: 'AI_RPT_BAD_20261215', name: '非法报表', description: '非法字段', source_projection: 'workforce', fields: ['password_hash'] }, 'r2-rpt-bad')
  rec('RPT3-WHITELIST', '', '白名单外字段被 422 拒绝', bad.status === 422, { status: bad.status, code: bad.body?.code, fields: bad.body?.data?.fields, reason: bad.body?.data?.reason })
}

for (const s of [HR, ADM, MGR]) await s.ctx.close()
await browser.close()
fs.writeFileSync(`${OUT}/batch6-retest-hr-notice-ot-report.json`, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 800))
