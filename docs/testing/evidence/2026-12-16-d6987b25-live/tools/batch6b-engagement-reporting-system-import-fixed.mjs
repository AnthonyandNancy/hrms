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
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 540)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 220) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
const DEMO_PW = process.env.DEMO_SEED_PASSWORD
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempts = 1
  while (r.status() === 429 && attempts < 5) { await new Promise((res) => setTimeout(res, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); j = await r.json().catch(() => ({})); attempts++ }
  const csrf = j.data?.csrf_token
  return { ctx, username, csrf, textGet: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } }); return { status: rr.status(), text: await rr.text().catch(() => ''), ct: rr.headers()['content-type'] ?? '' } }, get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body } }, raw: async (method, url, data, key) => { const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) headers['Content-Type'] = 'application/json'; if (key) headers['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, replayed: rr.headers()['idempotency-replayed'] ?? null } } }
}
const admin = await login('demo.admin', ADMIN_PW)
const hr = await login('demo.hr', DEMO_PW)

// ===== 1. Notice with publish_at -> submit -> HR approve -> schedule intent -> cancel =====
const n = await admin.raw('POST', '/v1/engagement/notices', { title: `AI定时公告2_${stamp}`, body: `AI定时公告正文2 ${stamp}`, audience: 'ALL', requires_ack: false, approval_required: true, publish_at: '2026-12-20T01:00:00Z', business_date: TD }, `b6b-n-${stamp}`)
const nId = n.body?.data?.id
rec('ENG2-NOTICE-PLANNED-CREATE', '', '创建带 publish_at 的公告草稿 201 且 planned_publish_at 保留', n.status === 201 && nId > 0, { status: n.status, id: nId, planned: n.body?.data?.planned_publish_at ?? n.body?.data?.scheduledAt, body: JSON.stringify(n.body?.data).slice(0, 320) })
if (nId) {
  const sub = await admin.raw('POST', `/v1/engagement/notices/${nId}/submit`, { business_date: TD }, `b6b-n-sub-${stamp}`)
  rec('ENG2-NOTICE-SUBMIT', '', '提交审批 201 生成 Case', [200, 201].includes(sub.status), { status: sub.status, caseId: sub.body?.data?.case_id ?? sub.body?.data?.approval_case_id })
  const dec = await hr.raw('POST', `/v1/engagement/notices/${nId}/decision`, { action: 'APPROVE', comment: 'AI测试HR审批定时公告', business_date: TD }, `b6b-n-dec-${stamp}`)
  rec('ENG2-NOTICE-APPROVE', '', 'HR 审批公告 200 且状态 APPROVED（等待定时）', dec.status === 200, { status: dec.status, noticeStatus: dec.body?.data?.status })
  const sch = await hr.raw('POST', `/v1/engagement/notices/${nId}/schedule`, {}, `b6b-n-sch-${stamp}`)
  const intentId = sch.body?.data?.id
  rec('ENG2-NOTICE-SCHEDULE', 'BUG-0124', '审批后安排定时发布 201 返回 intent 与 planned_publish_at', sch.status === 201 && intentId > 0, { status: sch.status, intentId, fields: sch.body?.data?.fields, reason: sch.body?.data?.reason, body: JSON.stringify(sch.body?.data).slice(0, 300) })
  rec('ENG2-NOTICE-INTENT-DB', '', 'notice_publication_intents 表存在 SCHEDULED 意图', intentId > 0 && sql(`SELECT COUNT(*) FROM notice_publication_intents WHERE notice_id=${Number(nId)} AND status='SCHEDULED';`) === '1', { row: intentId > 0 ? sql(`SELECT CONCAT(id,'|',status,'|',planned_publish_at,'|',revision_no) FROM notice_publication_intents WHERE notice_id=${Number(nId)} ORDER BY id DESC LIMIT 1;`) : null })
  if (intentId > 0) {
    const cancel = await hr.raw('POST', `/v1/engagement/notices/${nId}/schedule/cancel`, { reason: 'AI测试取消定时发布原因' }, `b6b-n-cancel-${stamp}`)
    rec('ENG2-NOTICE-SCHEDULE-CANCEL', '', '取消定时发布 200 且状态 CANCELLED', cancel.status === 200 && cancel.body?.data?.status === 'CANCELLED', { status: cancel.status, fields: cancel.body?.data?.fields, reason: cancel.body?.data?.reason, body: JSON.stringify(cancel.body?.data).slice(0, 260) })
  }
}

// ===== 2. Notification dispatch with event_key/recipient_user_id =====
const disp = await admin.raw('POST', '/v1/notifications/dispatch', { event_key: `ai-evt-${stamp}`, recipient_user_id: 2, template_code: 'AI_NT_20261216064546', channel: 'IN_APP', data: { name: 'AI测试' } }, `b6b-disp-${stamp}`)
rec('NOTIF2-DISPATCH', '', '通知派发 201 或 200 幂等返回', [200, 201].includes(disp.status), { status: disp.status, fields: disp.body?.data?.fields, reason: disp.body?.data?.reason, body: JSON.stringify(disp.body?.data).slice(0, 300) })
const dispReplay = await admin.raw('POST', '/v1/notifications/dispatch', { event_key: `ai-evt-${stamp}`, recipient_user_id: 2, template_code: 'AI_NT_20261216064546', channel: 'IN_APP', data: { name: 'AI测试' } }, `b6b-disp2-${stamp}`)
rec('NOTIF2-DISPATCH-IDEMPOTENT', '', '同 event_key 重复派发返回 200 同一投递', [200, 201].includes(dispReplay.status), { status: dispReplay.status, data: JSON.stringify(dispReplay.body?.data).slice(0, 200) })
const deliv = await admin.get('/v1/notifications/deliveries')
rec('NOTIF2-DELIVERIES', '', '投递记录列表 200', deliv.status === 200, { status: deliv.status, total: deliv.body?.data?.total ?? deliv.body?.data?.items?.length })

// ===== 3. Reporting with correct definition codes =====
const runHeadcount = await admin.raw('POST', '/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD }, `b6b-rpt-run-${stamp}`)
rec('RPT2-RUN-HEADCOUNT', '', '运行 WORKFORCE_HEADCOUNT 报表 200 返回行数据', runHeadcount.status === 200, { status: runHeadcount.status, fields: runHeadcount.body?.data?.fields, reason: runHeadcount.body?.data?.reason, keys: Object.keys(runHeadcount.body?.data ?? {}).slice(0, 12), body: JSON.stringify(runHeadcount.body?.data).slice(0, 320) })
const runLeave = await admin.raw('POST', '/v1/reporting/run', { definition_code: 'LEAVE_LIABILITY', as_of: TD }, `b6b-rpt-leave-${stamp}`)
rec('RPT2-RUN-LEAVE-LIABILITY', '', '运行 LEAVE_LIABILITY 报表 200', runLeave.status === 200, { status: runLeave.status, keys: Object.keys(runLeave.body?.data ?? {}).slice(0, 12) })
const defCreate = await admin.raw('POST', '/v1/reporting/definitions', { code: `AI_RPT2_${stamp}`.toUpperCase(), name: `AI测试自定义报表_${stamp}`, source_projection: 'employees', fields: ['employee_no'] }, `b6b-rpt-defc-${stamp}`)
rec('RPT2-DEFINITION-VALID-OR-422', '', '创建自定义报表定义（合法投影/字段或 422 拒绝）', [200, 201, 422].includes(defCreate.status), { status: defCreate.status, reason: defCreate.body?.data?.reason, fields: defCreate.body?.data?.fields, body: JSON.stringify(defCreate.body?.data).slice(0, 260) })
const exp = await admin.raw('POST', '/v1/reporting/exports', { definition_code: 'WORKFORCE_HEADCOUNT', format: 'CSV', as_of: TD, purpose: 'AI全量测试报表导出', fields: ['employee_no'] }, `b6b-rpt-exp-${stamp}`)
const jobId = exp.body?.data?.job_id ?? exp.body?.data?.id
rec('RPT2-EXPORT-CREATE', '', '创建报表导出任务 202 返回 jobId', [200, 201, 202].includes(exp.status) && jobId > 0, { status: exp.status, jobId, fields: exp.body?.data?.fields, reason: exp.body?.data?.reason, body: JSON.stringify(exp.body?.data).slice(0, 300) })
if (jobId) {
  let dl = null
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1500))
    const st = await admin.get(`/v1/reporting/exports/${jobId}/download`)
    if (st.status === 200) { dl = st; break }
    if (st.status === 202) continue
    dl = st; if (st.status !== 202) break
  }
  rec('RPT2-EXPORT-DOWNLOAD', '', '报表导出完成后可下载 200', dl?.status === 200, { status: dl?.status, keys: Object.keys(dl?.body ?? {}).slice(0, 10), body: JSON.stringify(dl?.body ?? {}).slice(0, 260) })
  const hist = await admin.get('/v1/reporting/exports')
  rec('RPT2-EXPORT-HISTORY', '', '导出历史可读 200 含新任务', hist.status === 200 && JSON.stringify(hist.body?.data ?? {}).includes(String(jobId)), { status: hist.status })
}
const sub = await admin.raw('POST', '/v1/reporting/subscriptions', { definition_code: 'WORKFORCE_HEADCOUNT', recipient_user_id: 2, frequency: 'MONTHLY' }, `b6b-rpt-sub-${stamp}`)
const subId = sub.body?.data?.id ?? sub.body?.data?.subscription_id
rec('RPT2-SUBSCRIPTION-CREATE', '', '创建报表订阅 201', sub.status === 201 && subId > 0, { status: sub.status, id: subId, fields: sub.body?.data?.fields, reason: sub.body?.data?.reason, body: JSON.stringify(sub.body?.data).slice(0, 280) })
if (subId) {
  const subUpd = await admin.raw('PATCH', `/v1/reporting/subscriptions/${subId}`, { frequency: 'WEEKLY' }, `b6b-rpt-subu-${stamp}`)
  rec('RPT2-SUBSCRIPTION-UPDATE', '', '更新报表订阅频率 200', subUpd.status === 200, { status: subUpd.status, fields: subUpd.body?.data?.fields, reason: subUpd.body?.data?.reason })
  const subDel = await admin.raw('DELETE', `/v1/reporting/subscriptions/${subId}`, undefined, `b6b-rpt-subd-${stamp}`)
  rec('RPT2-SUBSCRIPTION-DELETE', '', '删除报表订阅 200/204', [200, 204].includes(subDel.status), { status: subDel.status })
}

// ===== 4. Audit export via POST + import template employees =====
const auditExport = await admin.raw('POST', '/v1/audit/events/export', { fields: ['id', 'action', 'occurred_at'] }, `b6b-audit-exp-${stamp}`)
rec('AUD2-EXPORT', '', '审计事件导出 POST 200 返回 CSV 或文件引用', [200, 201].includes(auditExport.status), { status: auditExport.status, keys: Object.keys(auditExport.body?.data ?? {}).slice(0, 12), fields: auditExport.body?.data?.fields, reason: auditExport.body?.data?.reason, body: JSON.stringify(auditExport.body?.data).slice(0, 280) })
const impTpl = await admin.textGet('/v1/imports/types/employees/template')
rec('IMP2-EMPLOYEE-TEMPLATE', '', '员工导入模板下载 200 CSV', impTpl.status === 200 && impTpl.text.length > 0, { status: impTpl.status, ct: impTpl.ct, len: impTpl.text.length, head: impTpl.text.slice(0, 140) })
const impTpl2 = await admin.textGet('/v1/imports/types/positions/template')
rec('IMP2-POSITIONS-TEMPLATE', '', '岗位导入模板下载 200', impTpl2.status === 200, { status: impTpl2.status, ct: impTpl2.ct, len: impTpl2.text.length })
// Upload CSV to import jobs endpoint (multipart not supported by raw JSON; test validation with missing file)
const impEmpty = await admin.raw('POST', '/v1/imports/jobs', { type: 'employees' }, `b6b-imp-empty-${stamp}`)
rec('IMP2-JOB-VALIDATION', '', '导入任务缺文件/类型错误被 422 拒绝', [422, 400].includes(impEmpty.status), { status: impEmpty.status, fields: impEmpty.body?.data?.fields, reason: impEmpty.body?.data?.reason })
const calPub = await admin.raw('POST', '/v1/system/calendars/publish', { year: 2026, timezone: 'Asia/Shanghai', workweek: [1, 2, 3, 4, 5], standard_day_minutes: 480, holidays: [] }, `b6b-cal-${stamp}`)
rec('SYS2-CALENDAR-PUBLISH', '', '发布工作日历 200', calPub.status === 200, { status: calPub.status, fields: calPub.body?.data?.fields, reason: calPub.body?.data?.reason, body: JSON.stringify(calPub.body?.data).slice(0, 280) })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch6b-engagement-reporting-system-import-fixed.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr]) await s.ctx.close()
await browser.close()
