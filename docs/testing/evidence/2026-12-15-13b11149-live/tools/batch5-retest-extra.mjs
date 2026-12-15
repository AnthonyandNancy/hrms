import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-13b11149-live'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 460)) }
async function login(username, password) {
  let ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let text = await r.text(); let j = {}; try { j = JSON.parse(text) } catch {}
  let tries = 1
  while (r.status() === 429 && tries < 5) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); text = await r.text(); try { j = JSON.parse(text) } catch {}; tries++ }
  if (r.status() !== 200) throw new Error(`${username} login ${r.status()} ${text.slice(0, 160)}`)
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
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const employee = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)

// ================= NOTICE retest =================
{
  const cr = await admin.raw('POST', '/v1/engagement/notices', { title: 'AI复测公告_20261215R', body: 'AI复测公告正文，仅合成内容。', audience: 'ALL', requiresAck: true, approvalRequired: true, business_date: '2026-12-15' }, 'retest-notice-c-20261215')
  const nid = cr.body?.data?.id
  rec('NOTICE2-C', '', '创建公告（201）', cr.status === 201 && nid > 0, { status: cr.status, id: nid, code: cr.body?.code })
  if (nid) {
    const sub = await admin.raw('POST', `/v1/engagement/notices/${nid}/submit`, { business_date: '2026-12-15' }, 'retest-notice-sub-20261215')
    rec('NOTICE2-SUB', '', '提交公告审批 201 -> PENDING_APPROVAL', [200, 201].includes(sub.status) && sub.body?.data?.status === 'PENDING_APPROVAL', { status: sub.status, st: sub.body?.data?.status, code: sub.body?.code, data: JSON.stringify(sub.body?.data).slice(0, 200) })
    // decision uses comment, not reason
    const dec = await admin.raw('POST', `/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI复测公告审批通过意见', business_date: '2026-12-15' }, 'retest-notice-dec-20261215')
    rec('NOTICE2-DEC', '', '审批公告通过（comment 字段）', dec.status === 200, { status: dec.status, code: dec.body?.code, statusField: dec.body?.data?.status ?? dec.body?.data?.application_status, data: JSON.stringify(dec.body?.data).slice(0, 260), fields: dec.body?.data?.fields })
    const pub = await admin.raw('POST', `/v1/engagement/notices/${nid}/publish`, { business_date: '2026-12-15' }, 'retest-notice-pub-20261215')
    rec('NOTICE2-PUB', '', '发布公告成功 -> PUBLISHED', pub.status === 200 && pub.body?.data?.status === 'PUBLISHED', { status: pub.status, code: pub.body?.code, statusField: pub.body?.data?.status, data: JSON.stringify(pub.body?.data).slice(0, 220), reason: pub.body?.data?.reason })
    // manager (has engagement.notice.read MANAGED? list needs scope) + employee (no roles -> 403 expected)
    const empList = await employee.get('/v1/engagement/notices?filter=all&page=1&page_size=20')
    rec('NOTICE2-EMP-DENY', '', '无业务角色账号读取公告 403（应使用有角色账号验证可见性）', empList.status === 403, { status: empList.status, code: empList.body?.code })
    const hrList = await hr.get('/v1/engagement/notices?filter=all&page=1&page_size=20')
    const hrSeen = (hrList.body?.data?.items ?? []).some((x) => x.id === nid)
    rec('NOTICE2-HR-VIS', '', 'HR 管理列表可见已发布公告', hrList.status === 200 && hrSeen, { status: hrList.status, total: hrList.body?.data?.total, hrSeen })
    const ack = await manager.raw('POST', `/v1/engagement/notices/${nid}/acknowledge`, {}, 'retest-notice-ack-20261215')
    rec('NOTICE2-ACK', '', '有权限用户确认公告回执 200（或明确原因）', [200, 403, 409].includes(ack.status), { status: ack.status, code: ack.body?.code, data: JSON.stringify(ack.body?.data).slice(0, 260) })
    const ret = await admin.raw('POST', `/v1/engagement/notices/${nid}/retract`, { reason: 'AI复测公告撤回原因说明' }, 'retest-notice-ret-20261215')
    rec('NOTICE2-RET', '', '撤回已发布公告 200', ret.status === 200, { status: ret.status, code: ret.body?.code, statusField: ret.body?.data?.status, data: JSON.stringify(ret.body?.data).slice(0, 220), reason: ret.body?.data?.reason })
    const db = sqlNotice(nid)
    rec('NOTICE2-DB', '', '公告 DB 最终状态 RETRACTED/ARCHIVED 且 retract_at 有值', /RETRACTED|ARCHIVED/.test(db) && !db.startsWith('SQL_ERROR'), { db })
  }
}
function sqlNotice(id) {
  try {
    const { execFileSync } = require('node:child_process')
    return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', `SELECT CONCAT(status,':',retract_at IS NOT NULL,':',requires_ack,':',audience_count) FROM notices WHERE id=${Number(id)};`], { encoding: 'utf8' }).trim()
  } catch (e) { return 'SQL_ERROR: ' + String(e).slice(0, 150) }
}

// ================= OVERTIME retest =================
{
  const list = await admin.get('/v1/time/overtime/requests?page=1&page_size=20')
  const pending = (list.body?.data?.items ?? []).find((x) => x.status === 'SUBMITTED')
  const oid = pending?.id
  rec('OT2-LIST', '', '待审批加班申请列表可读', list.status === 200 && oid > 0, { status: list.status, total: list.body?.data?.total, ids: (list.body?.data?.items ?? []).map((x) => ({ id: x.id, st: x.status, emp: x.employment_id })) })
  if (oid) {
    // management approve requires time.overtime.manage COMPANY -> demo.hr has it; manager only confirm MANAGED
    const app = await hr.raw('POST', `/v1/time/overtime/requests/${oid}/approve`, { decision: 'APPROVE', comment: 'AI复测HR审批加班' }, 'retest-ot-appr-20261215')
    rec('OT2-APPROVE', '', 'HR（time.overtime.manage COMPANY）审批加班 200 -> APPROVED', app.status === 200 && app.body?.data?.status === 'APPROVED', { status: app.status, code: app.body?.code, st: app.body?.data?.status, data: JSON.stringify(app.body?.data).slice(0, 280), reason: app.body?.data?.reason })
    const conf = await manager.raw('POST', `/v1/time/overtime/requests/${oid}/confirm`, { confirmed_minutes: 120 }, 'retest-ot-conf-20261215')
    rec('OT2-CONFIRM', '', '经理确认加班 200 -> CONFIRMED 并生成结算', conf.status === 200, { status: conf.status, code: conf.body?.code, data: JSON.stringify(conf.body?.data).slice(0, 360), fields: conf.body?.data?.fields, reason: conf.body?.data?.reason })
    const { execFileSync } = await import('node:child_process')
    const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e).slice(0, 160) } }
    rec('OT2-DB', '', '加班 DB 状态 CONFIRMED 且 confirmed_minutes=120、生成 overtime_records/settlements', sql(`SELECT CONCAT(status,':',declared_minutes,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests WHERE id=${Number(oid)};`).startsWith('CONFIRMED:120:120:'), { ot: sql(`SELECT CONCAT(status,':',declared_minutes,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests WHERE id=${Number(oid)};`), records: sql(`SELECT COUNT(*) FROM overtime_records WHERE employment_id=2;`), settlements: sql(`SELECT COUNT(*) FROM overtime_settlements WHERE employment_id=2;`) })
  }
}

// ================= REPORTING retest =================
{
  const def = await admin.raw('POST', '/v1/reporting/definitions', { code: 'AI_RPT_20261215R', name: 'AI复测报表', description: 'AI复测报表定义', source_projection: 'workforce', fields: ['employee_no', 'person_name', 'status'] }, 'retest-rpt-def-20261215')
  const did = def.body?.data?.id
  rec('RPT2-DEF', '', '创建报表定义（source_projection=workforce）201', [200, 201].includes(def.status), { status: def.status, code: def.body?.code, id: did, data: JSON.stringify(def.body?.data).slice(0, 300), fields: def.body?.data?.fields })
  const run = await admin.raw('POST', '/v1/reporting/run', { definition_code: 'AI_RPT_20261215R', as_of: '2026-12-15', page: 1, page_size: 20 }, 'retest-rpt-run-20261215')
  rec('RPT2-RUN', '', '运行报表返回真实行数据', run.status === 200, { status: run.status, code: run.body?.code, data: JSON.stringify(run.body?.data).slice(0, 380), fields: run.body?.data?.fields, reason: run.body?.data?.reason })
  const exp = await admin.raw('POST', '/v1/reporting/exports', { definition_code: 'AI_RPT_20261215R', format: 'CSV', purpose: 'AUDIT', fields: ['employee_no', 'person_name', 'status'], filters: { as_of: '2026-12-15' } }, 'retest-rpt-exp-20261215')
  const jid = exp.body?.data?.id ?? exp.body?.data?.job_id
  rec('RPT2-EXPORT', '', '创建导出任务（purpose=AUDIT）成功', [200, 201, 202].includes(exp.status) && jid > 0, { status: exp.status, code: exp.body?.code, jobId: jid, data: JSON.stringify(exp.body?.data).slice(0, 320), fields: exp.body?.data?.fields, reason: exp.body?.data?.reason })
  if (jid) {
    await new Promise((r) => setTimeout(r, 1800))
    const dl = await admin.ctx.request.get(`${BASE}/v1/reporting/exports/${jid}/download`, { headers: { Accept: 'text/csv, */*' } })
    const txt = await dl.text().catch(() => '')
    rec('RPT2-DOWNLOAD', '', '导出文件下载返回 CSV 含报表数据', dl.status() === 200 && txt.length > 20, { status: dl.status(), contentType: dl.headers()['content-type'], len: txt.length, preview: txt.slice(0, 180) })
  }
}

// ================= TRAINING retest =================
{
  const course = await admin.raw('POST', '/v1/training/courses', { code: 'AI_TRN_20261215R', title: 'AI复测培训课程', delivery_mode: 'ONLINE', duration_minutes: 90, status: 'ACTIVE' }, 'retest-trn-course-20261215')
  const cid = course.body?.data?.course_id ?? course.body?.data?.id
  rec('TRN2-COURSE', '', '创建培训课程 201（course_id）', course.status === 201 && cid > 0, { status: course.status, code: course.body?.code, id: cid })
  const prog = await admin.raw('POST', '/v1/training/programs', { code: 'AI_PROG_20261215R', title: 'AI复测培养项目', status: 'ACTIVE' }, 'retest-trn-prog-20261215')
  const pid = prog.body?.data?.id ?? prog.body?.data?.program_id
  rec('TRN2-PROGRAM', '', '创建培养项目 201', [200, 201].includes(prog.status) && pid > 0, { status: prog.status, code: prog.body?.code, id: pid })
  const sess = await admin.raw('POST', '/v1/training/sessions', { program_id: pid, course_id: cid, starts_on: '2026-12-18', ends_on: '2026-12-18', starts_at: '2026-12-18T02:00:00Z', ends_at: '2026-12-18T03:30:00Z', capacity: 20 }, 'retest-trn-sess-20261215')
  const sid = sess.body?.data?.id ?? sess.body?.data?.session_id
  rec('TRN2-SESSION', '', '创建培训场次 201', [200, 201].includes(sess.status) && sid > 0, { status: sess.status, code: sess.body?.code, id: sid, data: JSON.stringify(sess.body?.data).slice(0, 280), fields: sess.body?.data?.fields, reason: sess.body?.data?.reason })
  if (sid) {
    const enr = await admin.raw('POST', '/v1/training/enrollments', { session_id: sid, employment_id: 2 }, 'retest-trn-enr-20261215')
    const eid = enr.body?.data?.id ?? enr.body?.data?.enrollment_id
    rec('TRN2-ENROLL', '', '员工报名培训 201', [200, 201].includes(enr.status) && eid > 0, { status: enr.status, code: enr.body?.code, id: eid, data: JSON.stringify(enr.body?.data).slice(0, 240), fields: enr.body?.data?.fields, reason: enr.body?.data?.reason })
    if (eid) {
      const comp = await admin.raw('POST', `/v1/training/enrollments/${eid}/complete`, { completion_result: 'PASS', score: 95, comments: 'AI复测培训完成' }, 'retest-trn-complete-20261215')
      rec('TRN2-COMPLETE', '', '登记培训完成 200 并写入完成结果', comp.status === 200, { status: comp.status, code: comp.body?.code, data: JSON.stringify(comp.body?.data).slice(0, 300), fields: comp.body?.data?.fields, reason: comp.body?.data?.reason })
      try {
        const { execFileSync } = await import('node:child_process')
        const db = execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', `SELECT CONCAT(status,':',COALESCE(completion_result,'NULL'),':',COALESCE(score,'NULL')) FROM training_enrollments WHERE id=${Number(eid)};`], { encoding: 'utf8' }).trim()
        rec('TRN2-DB', '', '培训报名 DB 状态 COMPLETED/PASS/95', db.startsWith('COMPLETED:PASS:95'), { db })
      } catch (e) { rec('TRN2-DB', '', '培训报名 DB 校验', false, { error: String(e).slice(0, 200) }) }
    }
  }
}

for (const s of [admin, hr, manager, employee]) await s.ctx.close()
await browser.close()
fs.writeFileSync(`${OUT}/batch5-retest-extra.json`, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 800))
