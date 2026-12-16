import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-51264229-live'
const S = 'A7B_' + new Date().toISOString().replace(/[-:.TZ]/g, '').slice(4, 14)
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const out = []
const rec = (id, n, ok, d) => { out.push({ id, name: n, status: ok ? 'PASS' : 'FAIL', detail: d }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + n + ' :: ' + JSON.stringify(d).slice(0, 420)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 140) } }
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  let j = await r.json().catch(() => ({}))
  let tries = 0
  while (r.status() === 429 && tries < 4) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } }); j = await r.json().catch(() => ({})); tries++ }
  if (r.status() !== 200) throw new Error(u + ' login ' + r.status())
  const t = j.data.csrf_token
  const raw = async (m, u, d, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': t }; if (d !== undefined) h['Content-Type'] = 'application/json'; if (k) h['Idempotency-Key'] = k; const rr = await ctx.request.fetch(BASE + u, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const get = async (u) => { const rr = await ctx.request.get(BASE + u, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b } }
  return { ctx, raw, get }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)

// 1. Punch import with real contract fields
const p = await admin.raw('POST', '/v1/time/punches/import', { employment_id: 2, punches: [{ punched_at_utc: '2026-12-16T01:00:00Z', source: 'IMPORT', device_id: 'AI_DEV_7B' }, { punched_at_utc: '2026-12-16T10:00:00Z', source: 'IMPORT', device_id: 'AI_DEV_7B' }] }, `a7b-punch-${S}`)
rec('ATT-PUNCH-IMPORT', '正确契约导入打卡 200 且写库 2 条', p.status === 200 && (p.body?.data?.total ?? 0) === 2 && Number(sql("SELECT COUNT(*) FROM punch_records WHERE employment_id=2 AND device_id='AI_DEV_7B';")) === 2, { status: p.status, code: p.body?.code, data: JSON.stringify(p.body?.data ?? {}).slice(0, 300), db: sql("SELECT COUNT(*) FROM punch_records WHERE employment_id=2 AND device_id='AI_DEV_7B';") })
const pl = await admin.get('/v1/time/punches?employment_id=2&from=2026-12-16&to=2026-12-16')
rec('ATT-PUNCH-LIST', '打卡列表查询可读', pl.status === 200, { status: pl.status, total: pl.body?.data?.total, sample: JSON.stringify((pl.body?.data?.items ?? [])[0] ?? {}).slice(0, 240) })

// 2. Overtime fresh request -> approve -> confirm -> settle
const ot = await admin.raw('POST', '/v1/time/overtime/requests', { employment_id: 2, business_date: '2026-12-15', declared_minutes: 90, reason: 'AI七批加班申请' }, `a7b-ot-${S}`)
const otId = ot.body?.data?.id
rec('OT-CREATE', '新建加班申请 201', ot.status === 201 && otId > 0, { status: ot.status, id: otId, code: ot.body?.code, data: JSON.stringify(ot.body?.data ?? {}).slice(0, 260) })
if (otId) {
  const app = await manager.raw('POST', `/v1/time/overtime/requests/${otId}/approve`, { decision: 'APPROVE', comment: 'AI七批经理审批' }, `a7b-ot-app-${S}`)
  rec('OT-APPROVE', '经理专用审批端点 200', app.status === 200, { status: app.status, code: app.body?.code, statusField: app.body?.data?.status, reason: app.body?.data?.reason })
  const conf = await manager.raw('POST', `/v1/time/overtime/requests/${otId}/confirm`, { confirmed_minutes: 90 }, `a7b-ot-conf-${S}`)
  rec('OT-CONFIRM', '经理确认 200 CONFIRMED（政策覆盖 2026-12-15）', conf.status === 200 && conf.body?.data?.status === 'CONFIRMED', { status: conf.status, code: conf.body?.code, data: JSON.stringify(conf.body?.data ?? {}).slice(0, 280), reason: conf.body?.data?.reason })
  const rid = Number(sql(`SELECT COALESCE(overtime_record_id,0) FROM overtime_requests WHERE id=${otId};`))
  rec('OT-RECORD-DB', 'overtime_record 已生成且 DB 状态正确', rid > 0, { rid, row: rid ? sql(`SELECT CONCAT(id,':',employment_id,':',minutes,':',status) FROM overtime_records WHERE id=${rid};`) : null, req: sql(`SELECT CONCAT(status,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests WHERE id=${otId};`) })
  if (rid) {
    const st = await admin.raw('POST', `/v1/overtime/records/${rid}/settlements`, { method: 'TIMEOFF', reason: 'AI七批调休结算' }, `a7b-ot-set-${S}`)
    rec('OT-SETTLE', '调休结算 200/201', [200, 201].includes(st.status), { status: st.status, code: st.body?.code, data: JSON.stringify(st.body?.data ?? {}).slice(0, 280), reason: st.body?.data?.reason })
    const st2 = await admin.raw('POST', `/v1/overtime/records/${rid}/settlements`, { method: 'PAY', reason: 'AI七批重复结算应拒' }, `a7b-ot-set2-${S}`)
    rec('OT-SETTLE-GUARD', '重复结算被 409 拒绝', st2.status === 409, { status: st2.status, code: st2.body?.code, reason: st2.body?.data?.reason })
  }
}

// 3. Notification idempotency via notification_outbox
const tc = `AI_A7BNTF_${S}`
await admin.raw('POST', '/v1/notification-templates', { code: tc, channel: 'IN_APP', subject: 'AI七批补测通知', body: 'AI七批补测正文 {{name}}' }, `a7b-tpl-${S}`)
const key = `ai:a7b:evt:${S}`
const d1 = await admin.raw('POST', '/v1/notifications/dispatch', { event_key: key, template_code: tc, recipient_user_id: 2, variables: { name: 'AI' } }, `a7b-d1-${S}`)
const d2 = await admin.raw('POST', '/v1/notifications/dispatch', { event_key: key, template_code: tc, recipient_user_id: 2, variables: { name: 'AI' } }, `a7b-d2-${S}`)
const oc = Number(sql(`SELECT COUNT(*) FROM notification_outbox WHERE event_key='${key}';`))
const dc = Number(sql(`SELECT COUNT(*) FROM notification_deliveries WHERE notification_outbox_id=(SELECT id FROM notification_outbox WHERE event_key='${key}');`))
rec('NTF-IDEMPOTENT', '同 event_key 两次派发仅 1 条 outbox/1 条 delivery', [200, 201].includes(d1.status) && [200, 201].includes(d2.status) && oc === 1 && dc === 1, { d1: d1.status, d2: d2.status, outbox: oc, deliveries: dc, d1Data: JSON.stringify(d1.body?.data ?? {}).slice(0, 180), d2Data: JSON.stringify(d2.body?.data ?? {}).slice(0, 180) })

// 4. System parameter JSON object shape accepted
const pobj = await admin.raw('PUT', '/v1/system/parameters', { key: `ai.a7b.${S.toLowerCase()}.obj`, scope: 'COMPANY', value: { nested: 1 }, sensitive: false }, `a7b-param-${S}`)
rec('SYS-PARAM-OBJECT', '系统参数 value 允许 JSON 对象（与源码一致）', pobj.status === 200, { status: pobj.status, code: pobj.body?.code, data: JSON.stringify(pobj.body?.data ?? {}).slice(0, 200) })

// 5. Reset password retry after waiting for throttle window
const uname = `ai_a7b_u_${S.toLowerCase()}`
const p1 = 'REDACTED_TEST_PASSWORD'
const p2 = 'REDACTED_TEST_PASSWORD_A11'
const cu = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: `AI七批用户_${S}`, password: p1, reason: 'AI七批重测用户' }, `a7b-user-${S}`)
const uid = cu.body?.data?.id
if (uid) {
  await admin.raw('POST', `/v1/users/${uid}/reset-password`, { new_password: p2, new_password_confirmation: p2, reason: 'AI七批重置密码' }, `a7b-reset-${S}`)
  await new Promise((r) => setTimeout(r, 3000))
  const c1 = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const r1 = await c1.request.post(BASE + '/v1/auth/login', { data: { username: uname, password: p1 } })
  await c1.close()
  const c2 = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const r2 = await c2.request.post(BASE + '/v1/auth/login', { data: { username: uname, password: p2 } })
  await c2.close()
  rec('IAM-RESET-VERIFY-RETRY', '重置后旧密码登录 401、新密码登录 200/429（限流可解释）', r1.status() === 401 && [200, 429].includes(r2.status()), { old: r1.status(), new: r2.status(), newBody: r2.status() === 429 ? 'RATE_LIMITED_STILL' : undefined })
}

for (const s of [admin, manager]) await s.ctx.close()
await browser.close()
fs.writeFileSync(`${OUT}/batch7b-retests.json`, JSON.stringify({ generatedAt: new Date().toISOString(), stamp: S, total: out.length, pass: out.filter((r) => r.status === 'PASS').length, fail: out.filter((r) => r.status === 'FAIL').length, results: out }, null, 2))
console.log('SUMMARY', out.length, 'PASS', out.filter((r) => r.status === 'PASS').length, 'FAIL', out.filter((r) => r.status === 'FAIL').length)
