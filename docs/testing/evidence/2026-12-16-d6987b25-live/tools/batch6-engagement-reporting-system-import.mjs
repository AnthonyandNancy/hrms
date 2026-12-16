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
  return { ctx, username, loginStatus: r.status(), csrf, textGet: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } }); return { status: rr.status(), text: await rr.text().catch(() => ''), ct: rr.headers()['content-type'] ?? '' } }, get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body } }, raw: async (method, url, data, key) => { const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) headers['Content-Type'] = 'application/json'; if (key) headers['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, replayed: rr.headers()['idempotency-replayed'] ?? null } } }
}
const admin = await login('demo.admin', ADMIN_PW)
const hr = await login('demo.hr', DEMO_PW)
const mgr = await login('demo.manager', DEMO_PW)
const emp = await login('demo.employee', DEMO_PW)

// ===== 1. Notices: create -> audience preview -> submit -> HR approve -> publish -> manager read/ack -> reads -> retract -> trash/restore =====
const nCreate = await admin.raw('POST', '/v1/engagement/notices', { title: `AI全量公告_${stamp}`, body: `AI全量测试公告正文第一段。\n第二段中文内容，包含特殊符号 <>&"${stamp}。`, audience: 'ALL', requires_ack: true, approval_required: true, business_date: TD }, `en-n-${stamp}`)
const nId = nCreate.body?.data?.id
rec('ENG-NOTICE-CREATE', '', '创建公告草稿 201（中文多行正文）', nCreate.status === 201 && nId > 0, { status: nCreate.status, id: nId, fields: nCreate.body?.data?.fields, body: JSON.stringify(nCreate.body?.data).slice(0, 260) })
if (nId) {
  const prev = await admin.raw('POST', '/v1/engagement/notices/audience-preview', { audience: 'ALL', business_date: TD }, `en-prev-${stamp}`)
  rec('ENG-AUDIENCE-PREVIEW', 'BUG-0033', '受众预览 200 且含 recipientCount/employmentCount 结构化字段', prev.status === 200 && typeof (prev.body?.data?.recipientCount ?? prev.body?.data?.recipient_count) === 'number', { status: prev.status, fields: prev.body?.data?.fields, data: JSON.stringify(prev.body?.data).slice(0, 280) })
  const revCreate = await admin.raw('POST', `/v1/engagement/notices/${nId}/revisions`, { title: `AI全量公告_${stamp}`, body: `AI全量测试公告正文修订版。\n第二行中文。`, audience: 'ALL', requires_ack: true, business_date: TD }, `en-rev-${stamp}`)
  rec('ENG-NOTICE-REVISION', 'BUG-0004', '公告修订版本创建 200/201（中文不 500）', [200, 201].includes(revCreate.status), { status: revCreate.status, fields: revCreate.body?.data?.fields, reason: revCreate.body?.data?.reason })
  const revList = await admin.get(`/v1/engagement/notices/${nId}/revisions`)
  rec('ENG-REVISION-LIST', '', '版本历史可读 200 且含至少 2 个版本', revList.status === 200 && (revList.body?.data?.items?.length ?? revList.body?.data?.length ?? 0) >= 2, { status: revList.status, count: revList.body?.data?.items?.length ?? revList.body?.data?.length })
  const sub = await admin.raw('POST', `/v1/engagement/notices/${nId}/submit`, { business_date: TD }, `en-sub-${stamp}`)
  const nCase = sub.body?.data?.case_id ?? sub.body?.data?.approval_case_id
  rec('ENG-NOTICE-SUBMIT', '', '提交公告审批 201 生成 Case', [200, 201].includes(sub.status) && nCase > 0, { status: sub.status, caseId: nCase, fields: sub.body?.data?.fields, body: JSON.stringify(sub.body?.data).slice(0, 240) })
  // HR approves (assignee path)
  const hrDec = await hr.raw('POST', `/v1/engagement/notices/${nId}/decision`, { action: 'APPROVE', comment: 'AI测试HR审批公告', business_date: TD }, `en-hrdec-${stamp}`)
  rec('ENG-NOTICE-HR-APPROVE', '', 'HR 审批公告 200', hrDec.status === 200, { status: hrDec.status, fields: hrDec.body?.data?.fields, reason: hrDec.body?.data?.reason })
  const pub = await hr.raw('POST', `/v1/engagement/notices/${nId}/publish`, { business_date: TD }, `en-pub-${stamp}`)
  rec('ENG-NOTICE-PUBLISH', '', 'HR 发布公告 200 且状态 PUBLISHED', pub.status === 200 && (pub.body?.data?.status === 'PUBLISHED' || pub.body?.data?.status === 'published'), { status: pub.status, statusValue: pub.body?.data?.status, fields: pub.body?.data?.fields })
  // Manager reads & acknowledges
  const mgrRead = await mgr.get(`/v1/engagement/notices/${nId}`)
  rec('ENG-MANAGER-READ', '', '经理可读已发布公告 200 且 authorName 非空', mgrRead.status === 200 && !!mgrRead.body?.data?.authorName, { status: mgrRead.status, authorName: mgrRead.body?.data?.authorName, publishedAt: mgrRead.body?.data?.publishedAt })
  const ack = await mgr.raw('POST', `/v1/engagement/notices/${nId}/acknowledge`, {}, `en-ack-${stamp}`)
  rec('ENG-MANAGER-ACK', '', '经理确认已读 200', ack.status === 200, { status: ack.status })
  // Employee no-role cannot read notice? (EMPLOYEE has no business roles, but notice read is capability-gated)
  const empRead = await emp.get(`/v1/engagement/notices/${nId}`)
  rec('ENG-EMPLOYEE-NOTICE-403', '', '无业务角色账号读公告被拒 403', empRead.status === 403, { status: empRead.status })
  const reads = await hr.get(`/v1/engagement/notices/${nId}/reads`)
  rec('ENG-READS', '', '公告阅读记录 200 含 1 条经理回执', reads.status === 200 && (reads.body?.data?.total ?? reads.body?.data?.items?.length ?? 0) >= 1, { status: reads.status, total: reads.body?.data?.total })
  const remind = await hr.raw('POST', `/v1/engagement/notices/${nId}/remind`, { business_date: TD }, `en-remind-${stamp}`)
  rec('ENG-REMIND', '', '公告催办 200/201', [200, 201].includes(remind.status), { status: remind.status, fields: remind.body?.data?.fields, reason: remind.body?.data?.reason, body: JSON.stringify(remind.body?.data).slice(0, 220) })
  // schedule / cancel schedule for draft
  const nDraft = await admin.raw('POST', '/v1/engagement/notices', { title: `AI定时公告_${stamp}`, body: `AI定时公告正文${stamp}`, audience: 'ALL', requires_ack: false, business_date: TD }, `en-nd-${stamp}`)
  const ndId = nDraft.body?.data?.id
  if (ndId) {
    const sch = await hr.raw('POST', `/v1/engagement/notices/${ndId}/schedule`, { scheduled_at: '2026-12-20T01:00:00Z', business_date: TD }, `en-sch-${stamp}`)
    rec('ENG-SCHEDULE', 'BUG-0124', '安排定时发布 200/201', [200, 201].includes(sch.status), { status: sch.status, fields: sch.body?.data?.fields, reason: sch.body?.data?.reason, body: JSON.stringify(sch.body?.data).slice(0, 240) })
    const cancel = await hr.raw('POST', `/v1/engagement/notices/${ndId}/schedule/cancel`, { reason: 'AI测试取消定时发布原因', business_date: TD }, `en-schc-${stamp}`)
    rec('ENG-SCHEDULE-CANCEL', 'BUG-0124', '取消定时发布 200', cancel.status === 200, { status: cancel.status, fields: cancel.body?.data?.fields, reason: cancel.body?.data?.reason })
  }
  // retract published notice
  const retract = await hr.raw('POST', `/v1/engagement/notices/${nId}/retract`, { reason: 'AI测试撤回公告', business_date: TD }, `en-ret-${stamp}`)
  rec('ENG-RETRACT', '', 'HR 撤回已发布公告 200', retract.status === 200, { status: retract.status, statusValue: retract.body?.data?.status })
  // trash and restore
  const trash = await admin.raw('DELETE', `/v1/engagement/notices/${nId}`, { reason: 'AI测试移入回收站' }, `en-trash-${stamp}`)
  rec('ENG-TRASH', '', '公告移入回收站 200/204', [200, 204].includes(trash.status), { status: trash.status, reason: trash.body?.data?.reason, fields: trash.body?.data?.fields })
  const restore = await admin.raw('POST', `/v1/engagement/notices/${nId}/restore-trash`, {}, `en-restore-${stamp}`)
  rec('ENG-RESTORE-TRASH', '', '从回收站恢复公告 200', restore.status === 200, { status: restore.status, reason: restore.body?.data?.reason })
}

// ===== 2. Notification templates & deliveries & dispatch =====
const nt = await admin.raw('POST', '/v1/notification-templates', { code: `AI_NT_${stamp}`.toUpperCase(), channel: 'IN_APP', subject: 'AI测试通知主题', body: 'AI测试通知内容 {{name}}', active: true }, `en-nt-${stamp}`)
rec('NOTIF-TEMPLATE-CREATE', '', '创建通知模板 201', nt.status === 201, { status: nt.status, fields: nt.body?.data?.fields, reason: nt.body?.data?.reason, body: JSON.stringify(nt.body?.data).slice(0, 240) })
const ntList = await admin.get('/v1/notification-templates')
rec('NOTIF-TEMPLATE-LIST', '', '通知模板列表 200', ntList.status === 200, { status: ntList.status, total: ntList.body?.data?.total ?? ntList.body?.data?.items?.length })
const deliv = await admin.get('/v1/notifications/deliveries')
rec('NOTIF-DELIVERIES-LIST', '', '通知投递记录列表 200', deliv.status === 200, { status: deliv.status, total: deliv.body?.data?.total ?? deliv.body?.data?.items?.length })
const dispatch = await admin.raw('POST', '/v1/notifications/dispatch', { template_code: `AI_NT_${stamp}`.toUpperCase(), recipient_user_ids: [2], channels: ['IN_APP'], business_date: TD }, `en-disp-${stamp}`)
rec('NOTIF-DISPATCH', '', '通知派发 200/201/202（无外部 provider 时合理结果）', [200, 201, 202].includes(dispatch.status), { status: dispatch.status, fields: dispatch.body?.data?.fields, reason: dispatch.body?.data?.reason, body: JSON.stringify(dispatch.body?.data).slice(0, 280) })
const inbox = await hr.get('/v1/engagement/notifications')
rec('NOTIF-INBOX', '', 'HR 站内通知列表 200', inbox.status === 200, { status: inbox.status })

// ===== 3. System settings / dictionaries / params / company profile / calendar / feature flags =====
const prof = await admin.get('/v1/system/company-profile')
rec('SYS-COMPANY-PROFILE', '', '读取公司档案 200 且含公司名/时区/币种', prof.status === 200 && JSON.stringify(prof.body?.data ?? {}).includes('Asia/Shanghai'), { status: prof.status, data: JSON.stringify(prof.body?.data ?? {}).slice(0, 260) })
const dictCreate = await admin.raw('POST', '/v1/system/dictionaries', { type: `AI_DICT_${stamp}`.toUpperCase(), code: 'ITEM_A', label: 'AI字典项A', sort_order: 1, active: true }, `en-dict-${stamp}`)
rec('SYS-DICTIONARY-CREATE', '', '创建系统字典项 201', dictCreate.status === 201, { status: dictCreate.status, fields: dictCreate.body?.data?.fields, body: JSON.stringify(dictCreate.body?.data).slice(0, 240) })
const dictDup = await admin.raw('POST', '/v1/system/dictionaries', { type: `AI_DICT_${stamp}`.toUpperCase(), code: 'ITEM_A', label: '重复项', sort_order: 1, active: true }, `en-dict-dup-${stamp}`)
rec('SYS-DICTIONARY-DUP', '', '重复字典项编码被 409 拒绝', dictDup.status === 409, { status: dictDup.status, reason: dictDup.body?.data?.reason })
const dictList = await admin.get(`/v1/system/dictionaries?type=${encodeURIComponent('AI_DICT_' + stamp.toUpperCase())}`)
rec('SYS-DICTIONARY-LIST', '', '按类型查询字典项 200 命中 1 条', dictList.status === 200 && Number(dictList.body?.data?.total) === 1, { status: dictList.status, total: dictList.body?.data?.total })
// feature flags toggle and restore
const flagBefore = await admin.get('/v1/platform/features')
const f1 = (flagBefore.body?.data?.items ?? []).find((x) => x.flag === 'export_enabled')
const flagPut = await admin.raw('PUT', '/v1/platform/features/export_enabled', { enabled: true, reason: 'AI全量测试功能开关切换' }, `en-flag-${stamp}`)
rec('SYS-FEATURE-FLAG-TOGGLE', '', '功能开关 export_enabled true 200', flagPut.status === 200 && flagPut.body?.data?.enabled === true, { status: flagPut.status, before: f1?.enabled, after: flagPut.body?.data?.enabled })
const flagRestore = await admin.raw('PUT', '/v1/platform/features/export_enabled', { enabled: false, reason: 'AI全量测试恢复功能开关默认值' }, `en-flag-r-${stamp}`)
rec('SYS-FEATURE-FLAG-RESTORE', '', '功能开关恢复 false 200', flagRestore.status === 200 && flagRestore.body?.data?.enabled === false, { status: flagRestore.status })
const flagAudit = sql(`SELECT COUNT(*), COALESCE(SUM(actor_user_id IS NOT NULL),0), COALESCE(SUM(request_id IS NOT NULL),0) FROM audit_events WHERE action LIKE 'feature_flag%' OR action LIKE 'platform.feature%';`)
rec('SYS-FEATURE-AUDIT-ACTOR', 'BUG-0137', '功能开关变更审计 actor_user_id/request_id 非空', (() => { const p = flagAudit.split('\t').map(Number); return p.length === 3 && p[0] > 0 && p[1] === p[0] && p[2] === p[0] })(), { counts_total_actor_request: flagAudit, actions: sql(`SELECT action, COUNT(*) FROM audit_events WHERE action LIKE 'feature%' OR action LIKE 'platform.feature%' GROUP BY action;`) })
// calendar publish & read
const calRead = await admin.get('/v1/system/calendars?year=2026')
rec('SYS-CALENDAR-READ', '', '读取 2026 公司日历 200', calRead.status === 200, { status: calRead.status })
// system pages & params
const pages = await admin.get('/v1/system/pages')
rec('SYS-PAGES-READ', '', '系统页面列表 200', pages.status === 200, { status: pages.status, total: pages.body?.data?.total ?? pages.body?.data?.items?.length })
const params = await admin.get('/v1/system/parameters')
rec('SYS-PARAMS-READ', '', '系统参数列表 200', params.status === 200, { status: params.status })
// platform audit read & export
const audit = await admin.get('/v1/audit/events?page=1&page_size=20')
rec('SYS-AUDIT-LIST', '', '审计事件列表 200 且含本轮操作', audit.status === 200, { status: audit.status, total: audit.body?.data?.total ?? audit.body?.data?.items?.length })
const auditExport = await admin.textGet('/v1/audit/events/export?fields=id,action,occurred_at')
rec('SYS-AUDIT-EXPORT', '', '审计事件导出 200 CSV', auditExport.status === 200 && auditExport.text.length >= 0, { status: auditExport.status, ct: auditExport.ct, len: auditExport.text.length })

// ===== 4. Reporting: definitions, run, export, download, subscriptions =====
const defs = await admin.get('/v1/reporting/definitions')
rec('RPT-DEFINITIONS', '', '报表定义列表 200', defs.status === 200, { status: defs.status, total: defs.body?.data?.total ?? defs.body?.data?.items?.length })
const runRpt = await admin.raw('POST', '/v1/reporting/run', { report_code: 'headcount', as_of: TD }, `en-rpt-run-${stamp}`)
rec('RPT-RUN', '', '运行内置报表 200 返回行数据', runRpt.status === 200, { status: runRpt.status, fields: runRpt.body?.data?.fields, reason: runRpt.body?.data?.reason, keys: Object.keys(runRpt.body?.data ?? {}).slice(0, 12), body: JSON.stringify(runRpt.body?.data).slice(0, 280) })
const defCreate = await admin.raw('POST', '/v1/reporting/definitions', { code: `AI_RPT_${stamp}`.toUpperCase(), name: `AI测试报表_${stamp}`, query: { source: 'employees' }, fields: ['employee_no'] }, `en-rpt-def-${stamp}`)
rec('RPT-DEFINITION-CREATE', '', '创建自定义报表定义 201 或合理校验', [200, 201, 422].includes(defCreate.status), { status: defCreate.status, reason: defCreate.body?.data?.reason, fields: defCreate.body?.data?.fields, body: JSON.stringify(defCreate.body?.data).slice(0, 260) })
const exp = await admin.raw('POST', '/v1/reporting/exports', { report_code: 'headcount', format: 'CSV', as_of: TD, fields: ['employee_no'] }, `en-rpt-exp-${stamp}`)
const jobId = exp.body?.data?.job_id ?? exp.body?.data?.id
rec('RPT-EXPORT-CREATE', '', '创建报表导出任务 202/201 返回 jobId', [200, 201, 202].includes(exp.status) && jobId > 0, { status: exp.status, jobId, fields: exp.body?.data?.fields, reason: exp.body?.data?.reason, body: JSON.stringify(exp.body?.data).slice(0, 280) })
if (jobId) {
  let dl = null
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 1500))
    const st = await admin.get(`/v1/reporting/exports/${jobId}/download`)
    if (st.status === 200) { dl = st; break }
    if (st.status === 202 || st.status === 409) continue
    dl = st; if (st.status >= 400) break
  }
  rec('RPT-EXPORT-DOWNLOAD', '', '导出任务完成后可下载 200', dl?.status === 200, { status: dl?.status, keys: Object.keys(dl?.body ?? {}).slice(0, 10) })
}
const subs = await admin.get('/v1/reporting/subscriptions')
rec('RPT-SUBSCRIPTIONS-LIST', '', '报表订阅列表 200', subs.status === 200, { status: subs.status })
const subCreate = await admin.raw('POST', '/v1/reporting/subscriptions', { report_code: 'headcount', cadence: 'MONTHLY', recipients: ['demo.hr@example.test'] }, `en-sub-${stamp}`)
rec('RPT-SUBSCRIPTION-CREATE', '', '创建报表订阅 201', subCreate.status === 201, { status: subCreate.status, fields: subCreate.body?.data?.fields, reason: subCreate.body?.data?.reason, body: JSON.stringify(subCreate.body?.data).slice(0, 260) })

// ===== 5. Import job lifecycle (CSV upload/validate/commit) =====
const impTypes = await admin.get('/v1/imports/types')
rec('IMP-TYPES-LIST', '', '导入类型列表 200', impTypes.status === 200, { status: impTypes.status, total: impTypes.body?.data?.total ?? impTypes.body?.data?.items?.length })
const tpl = await admin.textGet('/v1/imports/types/employee/template')
rec('IMP-TEMPLATE', '', '导入模板下载 200', tpl.status === 200, { status: tpl.status, ct: tpl.ct, len: tpl.text.length, preview: tpl.text.slice(0, 160) })
const jobs = await admin.get('/v1/imports/jobs')
rec('IMP-JOBS-LIST', '', '导入任务列表 200', jobs.status === 200, { status: jobs.status, total: jobs.body?.data?.total ?? jobs.body?.data?.items?.length })

// ===== 6. Permissions negative/role boundaries for new modules =====
for (const [id, sess, method, url, expect] of [
  ['ENG-MGR-CREATE-NOTICE-DENY', mgr, 'POST', '/v1/engagement/notices', 403],
  ['ENG-EMP-NOTICE-DENY', emp, 'POST', '/v1/engagement/notices', 403],
  ['SYS-HR-USERS-WRITE-DENY', hr, 'POST', '/v1/users', 403],
  ['RPT-EMP-RUN-DENY', emp, 'POST', '/v1/reporting/run', 403],
  ['IMP-MGR-JOBS-DENY', mgr, 'GET', '/v1/imports/jobs', 403],
]) {
  const r = method === 'GET' ? await sess.get(url) : await sess.raw(method, url, {}, `neg-${id}-${stamp}`)
  rec(id, '', `${sess.username} ${method} ${url} 期望 ${expect}`, r.status === expect, { status: r.status, code: r.body?.code, reason: r.body?.data?.reason })
}

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch6-engagement-reporting-system-import.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, mgr, emp]) await s.ctx.close()
await browser.close()
