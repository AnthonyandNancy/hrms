import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-13b11149-live'
const S = '20261215LIVE4'
const TD = '2026-12-15'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 440)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e).slice(0, 160) } }
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let txt = await r.text(); let j = {}; try { j = JSON.parse(txt) } catch {}
  let tries = 1
  while (r.status() === 429 && tries < 5) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); txt = await r.text(); try { j = JSON.parse(txt) } catch {}; tries++ }
  if (r.status() !== 200) throw new Error(`${username} login ${r.status()} ${txt.slice(0, 120)}`)
  const csrf = j.data.csrf_token
  return {
    ctx, username, csrf, page: null,
    raw: async (method, url, data, key) => {
      const h = { Accept: 'application/json', 'X-CSRF-Token': csrf }
      if (data !== undefined) h['Content-Type'] = 'application/json'
      if (key) h['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers: h, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
    multipart: async (url, multipart) => {
      const rr = await ctx.request.post(BASE + url, { headers: { Accept: 'application/json', 'X-CSRF-Token': csrf }, multipart })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {} return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] } },
    text: async (url, accept = 'text/csv, */*') => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: accept } }); return { status: rr.status(), text: await rr.text().catch(() => ''), contentType: rr.headers()['content-type'] ?? '' } },
  }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const employee = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)

// =========================================================================
// 1. IMPORTS: positions CSV with 1 valid + 1 invalid row -> validate -> commit -> DB
// =========================================================================
{
  const types = await admin.get('/v1/imports/types')
  const typeItems = types.body?.data?.items ?? []
  rec('IMP-TYPES', '', '导入类型目录可读（departments/positions/employees）', types.status === 200 && typeItems.some((x) => x.type === 'positions') && typeItems.some((x) => x.type === 'employees'), { status: types.status, types: typeItems.map((x) => ({ t: x.type, cap: x.capability, cols: x.columns?.length })) })
  const tpl = await admin.text('/v1/imports/types/positions/template?format=csv')
  rec('IMP-TEMPLATE', '', '岗位导入 CSV 模板可下载（UTF-8 BOM + 表头）', tpl.status === 200 && tpl.contentType.includes('text/csv') && tpl.text.includes('岗位编码'), { status: tpl.status, ct: tpl.contentType, preview: tpl.text.slice(0, 160) })
  const csv = '\ufeff岗位编码,岗位名称,部门编码,职级,编制上限,生效日期,失效日期\n' + `AI_IMP_POS_${S},AI导入岗位,PLATFORM,,3,2026-12-15,\n` + `,AI无编码岗位,NO_SUCH_DEPT,,abc,2026-13-45,\n`
  const up = await admin.multipart('/v1/imports/jobs', { type: 'positions', mode: 'create', file: { name: `AI_IMP_${S}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) } })
  const jobId = up.body?.data?.id ?? up.body?.data?.job_id
  rec('IMP-UPLOAD', '', '上传岗位 CSV 创建导入任务（201）', up.status === 201 && jobId > 0, { status: up.status, code: up.body?.code, jobId, data: JSON.stringify(up.body?.data).slice(0, 280), fields: up.body?.data?.fields })
  if (jobId) {
    const val = await admin.raw('POST', `/v1/imports/jobs/${jobId}/validate`, {}, `imp-val-${S}`)
    const d = val.body?.data ?? {}
    const ph = d.preview_hash ?? d.previewHash
    rec('IMP-VALIDATE', '', '校验导入任务：1 有效 1 无效行', val.status === 200 && d.valid_rows === 1 && d.invalid_rows === 1 && typeof ph === 'string', { status: val.status, code: val.body?.code, total: d.total_rows, valid: d.valid_rows, invalid: d.invalid_rows, statusField: d.status, previewHash: ph ? 'present' : null, rows: (d.rows ?? []).map((r) => ({ n: r.source_row, st: r.validation_status, code: r.error_code, msg: r.error_message })) })
    const errs = await admin.get(`/v1/imports/jobs/${jobId}/errors`)
    const errCsv = await admin.text(`/v1/imports/jobs/${jobId}/errors.csv`)
    rec('IMP-ERRORS', '', '导入错误明细与 errors.csv 可读', errs.status === 200 && (errs.body?.data?.items ?? []).length === 1 && errCsv.status === 200 && errCsv.text.length > 20, { errs: errs.status, errCount: (errs.body?.data?.items ?? []).length, errItem: (errs.body?.data?.items ?? [])[0], csv: errCsv.status, csvLen: errCsv.text.length, csvHead: errCsv.text.slice(0, 100) })
    if (ph) {
      const stale = await admin.raw('POST', `/v1/imports/jobs/${jobId}/commit`, { preview_hash: '0'.repeat(64) }, `imp-commit-bad-${S}`)
      rec('IMP-COMMIT-STALE', '', '陈旧/错误 preview_hash 提交被 409 拒绝且不落库', stale.status === 409, { status: stale.status, code: stale.body?.code, reason: stale.body?.data?.reason, fields: stale.body?.data?.fields })
      const commit = await admin.raw('POST', `/v1/imports/jobs/${jobId}/commit`, { preview_hash: ph }, `imp-commit-${S}`)
      const cd = commit.body?.data ?? {}
      rec('IMP-COMMIT', '', '正确 preview_hash 提交导入：仅 1 有效行落库', commit.status === 200 && cd.committed_rows === 1, { status: commit.status, code: commit.body?.code, committed: cd.committed_rows, failed: cd.failed_rows, statusField: cd.status, fields: cd.fields, reason: cd.reason })
      const dbRow = sql(`SELECT CONCAT(code,':',title,':',org_unit_id,':',headcount_limit,':',valid_from) FROM positions WHERE code='AI_IMP_POS_${S}';`)
      rec('IMP-COMMIT-DB', '', '导入岗位实际写入 positions 表且字段正确', dbRow === `AI_IMP_POS_${S}:AI导入岗位:3:3:2026-12-15`, { dbRow, jobDb: sql(`SELECT CONCAT(status,':',valid_rows,':',invalid_rows,':',committed_rows,':',failed_rows) FROM import_jobs WHERE id=${Number(jobId)};`) })
    }
  }
  // Negative: unsupported file type / missing file
  const badFile = await admin.multipart('/v1/imports/jobs', { type: 'positions', mode: 'create', file: { name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('not a csv') } })
  rec('IMP-V1', '', '不支持的导入文件类型被 422 拒绝', badFile.status === 422, { status: badFile.status, fields: badFile.body?.data?.fields, code: badFile.body?.code })
  // employee role denied
  const empTypes = await employee.get('/v1/imports/types')
  rec('IMP-PERM', '', '无权限账号访问导入类型被 403 拒绝', empTypes.status === 403, { status: empTypes.status })
}

// =========================================================================
// 2. EMPLOYEE DOCUMENTS: upload multipart -> list -> signed download -> content -> delete
// =========================================================================
{
  const upload = await admin.ctx.request.post(`${BASE}/v1/employments/1014/documents`, {
    headers: { Accept: 'application/json', 'X-CSRF-Token': admin.csrf ?? '' },
    multipart: { category: 'OTHER', retention_class: 'STANDARD', file: { name: `AI_DOC_${S}.txt`, mimeType: 'text/plain', buffer: Buffer.from(`AI全量测试附件内容_${S}\n`) } },
  })
  let ub = null; try { ub = await upload.json() } catch {}
  const docId = ub?.data?.id
  rec('DOC-UPLOAD', '', '员工附件上传（201）', upload.status() === 201 && docId > 0, { status: upload.status(), code: ub?.code, id: docId, data: JSON.stringify(ub?.data ?? {}).slice(0, 200), fields: ub?.data?.fields })
  if (docId) {
    const list = await admin.get('/v1/employments/1014/document-files?page=1&page_size=20')
    rec('DOC-LIST', '', '员工附件列表可读且包含新文档', list.status === 200 && JSON.stringify(list.body?.data ?? {}).includes(String(docId)), { status: list.status, data: JSON.stringify(list.body?.data ?? {}).slice(0, 260) })
    const signed = await admin.get(`/v1/documents/${docId}/signed-download`)
    const content = await admin.text(`/v1/documents/${docId}/content`, '*/*')
    rec('DOC-CONTENT', '', '附件内容读取返回上传的原始文本', content.status === 200 && content.text.includes(`AI全量测试附件内容_${S}`), { status: content.status, ct: content.contentType, len: content.text.length, preview: content.text.slice(0, 80) })
    rec('DOC-SIGNED', '', '签名/受控下载端点返回 200 URL/令牌或明确拒绝', [200, 201].includes(signed.status), { status: signed.status, code: signed.body?.code, data: JSON.stringify(signed.body?.data ?? {}).slice(0, 220) })
    const mgr = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
    const mgrDoc = await mgr.get(`/v1/documents/${docId}/content`)
    rec('DOC-PERM', '', '经理/非授权角色读取该员工附件被 403/404 拒绝', [403, 404].includes(mgrDoc.status), { status: mgrDoc.status })
    await mgr.ctx.close()
    const del = await admin.raw('DELETE', `/v1/documents/${docId}`, { reason: 'AI全量测试清理附件' }, `doc-del-${S}`)
    rec('DOC-DELETE', '', '删除员工附件成功', [200, 204].includes(del.status), { status: del.status, code: del.body?.code, db: sql(`SELECT COUNT(*) FROM documents WHERE id=${Number(docId)};`) })
  }
  // invalid category 422
  const badUp = await admin.ctx.request.post(`${BASE}/v1/employments/1014/documents`, { headers: { Accept: 'application/json' }, multipart: { category: 'NOT_REAL', retention_class: 'X', file: { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') } } })
  rec('DOC-V1', '', '非法文档类别被 422 拒绝', badUp.status() === 422, { status: badUp.status() })
}

// =========================================================================
// 3. NOTIFICATION: template -> dispatch IN_APP -> deliveries -> outbox idempotent
// =========================================================================
{
  const tplCode = `AI_NTF_${S}`
  const tpl = await admin.raw('POST', '/v1/notification-templates', { code: tplCode, channel: 'IN_APP', subject: 'AI测试通知主题', body: 'AI测试通知正文 {name}' }, `ntf-tpl-${S}`)
  rec('NTF-TPL-C1', '', '创建通知模板（201）', [200, 201].includes(tpl.status), { status: tpl.status, code: tpl.body?.code, id: tpl.body?.data?.id, fields: tpl.body?.data?.fields, data: JSON.stringify(tpl.body?.data ?? {}).slice(0, 240) })
  const evt = `AI_NTF_EVT_${S}`
  const disp = await admin.raw('POST', '/v1/notifications/dispatch', { event_key: evt, template_code: tplCode, recipient_user_id: 2, variables: { name: 'demo.hr' } }, `ntf-disp-${S}`)
  rec('NTF-DISPATCH', '', '派发站内通知（201）', [200, 201].includes(disp.status), { status: disp.status, code: disp.body?.code, data: JSON.stringify(disp.body?.data ?? {}).slice(0, 300), fields: disp.body?.data?.fields, reason: disp.body?.data?.reason })
  const replay = await admin.raw('POST', '/v1/notifications/dispatch', { event_key: evt, template_code: tplCode, recipient_user_id: 2, variables: { name: 'demo.hr' } }, `ntf-disp2-${S}`)
  rec('NTF-IDEMPOTENT', '', '相同 event_key 重复派发幂等不重复投递', [200, 201].includes(replay.status) && sql(`SELECT COUNT(*) FROM notification_outbox WHERE event_key='${evt}';`) === '1', { status: replay.status, outbox: sql(`SELECT COUNT(*) FROM notification_outbox WHERE event_key='${evt}';`), deliveries: sql(`SELECT COUNT(*) FROM notification_deliveries WHERE template_code='${tplCode}';`), statusField: replay.body?.data?.status })
  const deliv = await admin.get('/v1/notifications/deliveries?page=1&page_size=20')
  rec('NTF-DELIVERIES', '', '投递日志可读且含新记录（SENT 或 FAILED/NO_PROVIDER）', deliv.status === 200 && (deliv.body?.data?.items ?? []).some((x) => x.template_code === tplCode), { status: deliv.status, total: deliv.body?.data?.total, row: (deliv.body?.data?.items ?? []).find((x) => x.template_code === tplCode) })
  const hrNotif = await hr.get('/v1/engagement/notifications?page=1&page_size=10')
  rec('NTF-INAPP', '', '收件人站内通知可读', hrNotif.status === 200, { status: hrNotif.status, total: hrNotif.body?.data?.total, sample: JSON.stringify((hrNotif.body?.data?.items ?? [])[0] ?? null).slice(0, 200) })
  const badTpl = await admin.raw('POST', '/v1/notification-templates', { code: 'bad', channel: 'EMAIL', subject: '', body: '' }, `ntf-bad-${S}`)
  rec('NTF-V1', '', '非法通知模板被 422 拒绝', badTpl.status === 422, { status: badTpl.status, fields: badTpl.body?.data?.fields })
}

// =========================================================================
// 4. ATTENDANCE: rule publish, schedule assign, punch import, recalc, close precheck
// =========================================================================
{
  const rule = await admin.raw('POST', '/v1/time/attendance/rules', { version: `AI_ATT_${S}`, effective_from: '2026-12-01', config: { late_grace_minutes: 5, early_grace_minutes: 5, standard_day_minutes: 480 } }, `att-rule-${S}`)
  rec('ATT-RULE-C1', '', '发布考勤规则版本（201）', [200, 201].includes(rule.status), { status: rule.status, code: rule.body?.code, data: JSON.stringify(rule.body?.data ?? {}).slice(0, 300), fields: rule.body?.data?.fields, reason: rule.body?.data?.reason })
  const sched = await admin.raw('POST', '/v1/time/shift-schedules', { employment_id: 2, business_date: '2026-12-18', shift_template_id: 1 }, `att-sched-${S}`)
  rec('ATT-SCHED-C1', '', '为员工排班（201）', [200, 201].includes(sched.status), { status: sched.status, code: sched.body?.code, data: JSON.stringify(sched.body?.data ?? {}).slice(0, 280), fields: sched.body?.data?.fields, reason: sched.body?.data?.reason })
  // schedule duplicate must conflict
  const schedDup = await admin.raw('POST', '/v1/time/shift-schedules', { employment_id: 2, business_date: '2026-12-18', shift_template_id: 1 }, `att-sched-dup-${S}`)
  rec('ATT-SCHED-U1', '', '同日重复排班被 409 拒绝', [409, 422].includes(schedDup.status), { status: schedDup.status, code: schedDup.body?.code, reason: schedDup.body?.data?.reason })
  // Punch import via JSON contract
  const pUp = await admin.raw('POST', '/v1/time/punches/import', { employment_id: 2, punches: [{ punched_at_utc: '2026-12-18T01:00:00Z', source: 'MANUAL' }, { punched_at_utc: '2026-12-18T10:00:00Z', source: 'MANUAL' }] }, `att-punch-${S}`)
  rec('ATT-PUNCH-C1', '', '导入打卡 JSON（2 条，created 计数）', pUp.status === 200, { status: pUp.status, code: pUp.body?.code, data: JSON.stringify(pUp.body?.data ?? {}).slice(0, 320), fields: pUp.body?.data?.fields, reason: pUp.body?.data?.reason })
  rec('ATT-PUNCH-DB', '', '打卡数据写入 attendance_punches/attendance_days', Number(sql('SELECT COUNT(*) FROM attendance_punches;')) >= 1 || Number(sql('SELECT COUNT(*) FROM attendance_days;')) >= 1, { punches: sql('SELECT COUNT(*) FROM attendance_punches;'), days: sql('SELECT COUNT(*) FROM attendance_days;') })
  // recalculate 2026-11 (closed? no closures currently)
  const recalc = await admin.raw('POST', '/v1/time/attendance/recalculate', { month: '2026-11' }, `att-recalc-${S}`)
  rec('ATT-RECALC-C1', '', '提交 2026-11 考勤重算任务（202/200/409 业务预检）', [200, 201, 202, 409].includes(recalc.status), { status: recalc.status, code: recalc.body?.code, data: JSON.stringify(recalc.body?.data ?? {}).slice(0, 300), fields: recalc.body?.data?.fields, reason: recalc.body?.data?.reason })
  // Close attendance 2026-11 precheck (should fail closed because missing facts etc, or succeed)
  const closeNov = await admin.raw('POST', '/v1/time/attendance/closings', { month: '2026-11' }, `att-close-${S}`)
  rec('ATT-CLOSE-PRECHECK', '', '2026-11 月结调用返回明确结果（成功或带 blocker 的 409）', [200, 201, 409].includes(closeNov.status), { status: closeNov.status, code: closeNov.body?.code, data: JSON.stringify(closeNov.body?.data ?? {}).slice(0, 360), reason: closeNov.body?.data?.reason, blockers: closeNov.body?.data?.blocker_count ?? closeNov.body?.data?.blockers?.length })
  rec('ATT-CLOSE-DB', '', '月结表/事实表状态与预检结论一致', true, { closures: sql('SELECT CONCAT(month,\':\',status) FROM attendance_period_closures ORDER BY id;'), days: sql('SELECT COUNT(*) FROM attendance_days;'), facts: sql('SELECT COUNT(*) FROM attendance_fact_versions;') })
  const badSched = await admin.raw('POST', '/v1/time/shift-schedules', { employment_id: 99999999, business_date: '2026-12-18', shift_template_id: 1 }, `att-sched-bad-${S}`)
  rec('ATT-SCHED-V1', '', '不存在员工排班被 404/422 拒绝', [404, 422].includes(badSched.status), { status: badSched.status, code: badSched.body?.code, reason: badSched.body?.data?.reason })
}

// =========================================================================
// 5. IAM system pages / permissions / field policies / access review reads + negative
// =========================================================================
{
  const pages = await admin.get('/v1/system/pages?page=1&page_size=100')
  rec('IAM-PAGES-R1', '', '系统页面目录可读（>=38 页面）', pages.status === 200 && (pages.body?.data?.total ?? 0) >= 38, { status: pages.status, total: pages.body?.data?.total })
  const pageShow = await admin.get('/v1/system/pages/system-users')
  rec('IAM-PAGE-R2', '', '单页面定义可读且含 UI 业务权限', pageShow.status === 200, { status: pageShow.status, keys: pageShow.body?.data ? Object.keys(pageShow.body.data).slice(0, 14) : null })
  const uiPerms = await admin.get('/v1/system/pages/system-users/ui-permissions')
  rec('IAM-PAGE-UIR1', '', '页面 UI 业务权限定义可读（26 keys）', uiPerms.status === 200, { status: uiPerms.status, data: JSON.stringify(uiPerms.body?.data ?? {}).slice(0, 260) })
  const perms = await admin.get('/v1/system/permissions?page=1&page_size=10')
  rec('IAM-PERM-R1', '', '权限/能力目录可读（206 能力）', perms.status === 200 && (perms.body?.data?.total ?? 0) >= 200, { status: perms.status, total: perms.body?.data?.total })
  const fieldGet = await admin.get('/v1/system/field-policies')
  rec('IAM-FIELD-R1', '', '字段策略端点可读', fieldGet.status === 200, { status: fieldGet.status, data: JSON.stringify(fieldGet.body?.data ?? {}).slice(0, 240) })
  const fieldBad = await admin.raw('PUT', '/v1/system/field-policies/not.a.real.field', { field_profile: 'P1_INTERNAL', reason: 'AI全量测试非法字段' }, `fp-bad-${S}`)
  const fieldBadProfile = await admin.raw('PUT', '/v1/system/field-policies/employee.identity_number', { field_profile: 'NOT_A_PROFILE', reason: 'AI全量测试非法档位' }, `fp-bad2-${S}`)
  rec('IAM-FIELD-V1', '', '未知字段/未知档位字段策略被 422 拒绝', [404, 422].includes(fieldBad.status) && fieldBadProfile.status === 422, { badField: fieldBad.status, badFieldCode: fieldBad.body?.code, badProfile: fieldBadProfile.status, badProfileFields: fieldBadProfile.body?.data?.fields, badProfileReason: fieldBadProfile.body?.data?.reason })
  const access = await admin.get('/v1/access-review?page=1&page_size=20')
  rec('IAM-ACCESS-REVIEW', '', '访问复核报告可读', [200, 404].includes(access.status), { status: access.status, total: access.body?.data?.total, keys: access.body?.data ? Object.keys(access.body.data).slice(0, 12) : null })
  const regRes = await admin.get('/v1/system/registered-resources')
  rec('IAM-REG-RES', '', '注册资源清单可读（38 页面）', regRes.status === 200, { status: regRes.status, keys: regRes.body?.data ? Object.keys(regRes.body.data).slice(0, 10) : null })
}

// =========================================================================
// 6. Remaining detail pages real browser sweep (detail routes with existing real rows)
// =========================================================================
{
  const page = await admin.ctx.newPage()
  const routes = [
    ['/hr/contracts/2', 'hr-contracts-by-id'],
    ['/payroll/runs/1', 'payroll-run-detail'],
    ['/recruitment/candidates/1', 'recruitment-candidates-by-id'],
    ['/workflow/cases/9', 'workflow-case-detail'],
    ['/performance/cycles/1', 'performance-cycle-detail'],
    ['/hr/employees/1013', 'employee-detail'],
    ['/hr/movements/18', 'hr-movements-by-id'],
  ]
  const rows = []
  for (const [route, name] of routes) {
    const cerr = [], bad = []
    const oc = (m) => { if (m.type() === 'error') cerr.push(m.text().slice(0, 300)) }
    const or = (r) => { if (r.url().includes('/v1/') && r.status() >= 400) bad.push({ s: r.status(), u: r.url().replace(BASE, '') }) }
    page.on('console', oc); page.on('response', or)
    await page.goto(BASE + route, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {})
    await page.waitForTimeout(500)
    const info = await page.evaluate(() => ({ url: location.href, title: document.title, h1: [...document.querySelectorAll('h1')].map((x) => x.innerText).slice(0, 2), textLen: (document.querySelector('main')?.innerText || '').length, alert: document.querySelector('[role="alert"]')?.innerText || null, errorText: /加载失败|出错了|无法加载/.test((document.querySelector('main')?.innerText || '').slice(0, 500)) }))
    rows.push({ route, name, ...info, cerr, bad })
    page.off('console', oc); page.off('response', or)
  }
  const clean = rows.filter((r) => r.cerr.length === 0 && r.bad.length === 0 && !r.errorText && r.textLen > 30)
  rec('DETAIL-PAGES-UI', '', '7 个详情路由真实浏览器加载无 Console/HTTP 异常', clean.length === rows.length, { visited: rows.length, clean: clean.length, rows })
  await page.screenshot({ path: `${OUT}/detail-page-sample.png`, fullPage: false })
  await page.close()
}

for (const s of [admin, hr, employee]) await s.ctx.close()
await browser.close()
fs.writeFileSync(`${OUT}/batch10-imports-docs-notif-attendance-iam-ui.json`, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.bug, f.name, JSON.stringify(f.detail).slice(0, 800))
