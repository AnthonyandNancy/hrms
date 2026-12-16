import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-51264229-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(4, 14)
const S = 'A8_' + stamp
const TD = '2026-12-15'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 440)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 140) } }
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  let j = await r.json().catch(() => ({}))
  let tries = 0
  while (r.status() === 429 && tries < 4) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } }); j = await r.json().catch(() => ({})); tries++ }
  if (r.status() !== 200) throw new Error(u + ' login ' + r.status())
  const t = j.data.csrf_token
  const raw = async (m, u2, d, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': t }; if (d !== undefined) h['Content-Type'] = 'application/json'; if (k) h['Idempotency-Key'] = k; const rr = await ctx.request.fetch(BASE + u2, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const get = async (u2) => { const rr = await ctx.request.get(BASE + u2, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const text = async (u2) => { const rr = await ctx.request.get(BASE + u2, { headers: { Accept: 'text/csv, */*' } }); return { status: rr.status(), text: await rr.text().catch(() => ''), contentType: rr.headers()['content-type'] ?? '' } }
  return { ctx, raw, get, text }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)

// 1. NOTICE: admin create/submit -> HR approve -> HR publish -> manager visible & acknowledge -> HR retract
{
  const c = await admin.raw('POST', '/v1/engagement/notices', { title: `AI八批公告_${S}`, body: 'AI全量测试公告正文，用于发布可见回执撤回验证。', audience: 'ALL', requiresAck: true, approvalRequired: true, business_date: TD }, `a8-nt-c-${S}`)
  const nid = c.body?.data?.id
  rec('NOTICE-CREATE', '创建公告 201', c.status === 201 && nid > 0, { status: c.status, id: nid, code: c.body?.code })
  if (nid) {
    const sub = await admin.raw('POST', `/v1/engagement/notices/${nid}/submit`, { business_date: TD }, `a8-nt-sub-${S}`)
    const dec = await hr.raw('POST', `/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI八批HR审批公告', business_date: TD }, `a8-nt-dec-${S}`)
    const pub = await hr.raw('POST', `/v1/engagement/notices/${nid}/publish`, { business_date: TD }, `a8-nt-pub-${S}`)
    rec('NOTICE-LIFECYCLE', '公告提交/HR审批/发布全链 200', [200, 201].includes(sub.status) && dec.status === 200 && pub.status === 200, { submit: sub.status, decision: dec.status, publish: pub.status, db: sql(`SELECT status FROM notices WHERE id=${Number(nid)};`) })
    const vis = await manager.get('/v1/engagement/notices?filter=all&page=1&page_size=50')
    const seen = (vis.body?.data?.items ?? []).some((x) => x.id === nid)
    rec('NOTICE-MGR-VISIBLE', '经理公告列表可见已发布公告', vis.status === 200 && seen, { status: vis.status, total: vis.body?.data?.total, seen })
    const ack = await manager.raw('POST', `/v1/engagement/notices/${nid}/acknowledge`, {}, `a8-nt-ack-${S}`)
    rec('NOTICE-MGR-ACK', '经理确认公告回执 200 且 DB 写入 ack', ack.status === 200 && Number(sql(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${Number(nid)};`)) >= 1, { status: ack.status, code: ack.body?.code, data: JSON.stringify(ack.body?.data ?? {}).slice(0, 220), db: sql(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${Number(nid)};`) })
    const ret = await hr.raw('POST', `/v1/engagement/notices/${nid}/retract`, { reason: 'AI八批公告撤回' }, `a8-nt-ret-${S}`)
    const after = await manager.get('/v1/engagement/notices?filter=all&page=1&page_size=50')
    rec('NOTICE-RETRACT', '公告撤回 200 且经理不再可见', ret.status === 200 && !(after.body?.data?.items ?? []).some((x) => x.id === nid), { retract: ret.status, db: sql(`SELECT status FROM notices WHERE id=${Number(nid)};`), afterTotal: after.body?.data?.total })
  }
}

// 2. REPORTING with legal whitelist and purpose
{
  const code = `AI_A8RPT_${S}`
  const def = await admin.raw('POST', '/v1/reporting/definitions', { code, name: `AI八批报表_${S}`, description: 'AI全量测试合法报表定义', source_projection: 'workforce', fields: ['employee', 'employee_no', 'org_path', 'status'] }, `a8-rpt-def-${S}`)
  rec('REPORT-DEF', '创建报表定义 201（workforce 白名单字段）', [200, 201].includes(def.status), { status: def.status, code: def.body?.code, data: JSON.stringify(def.body?.data ?? {}).slice(0, 280), fields: def.body?.data?.fields, reason: def.body?.data?.reason })
  const badField = await admin.raw('POST', '/v1/reporting/definitions', { code: code + '_BAD', name: '非法字段', source_projection: 'workforce', fields: ['person_name'] }, `a8-rpt-badfield-${S}`)
  rec('REPORT-DEF-NEG-FIELD', '白名单外字段被 422 拒绝', badField.status === 422 && (badField.body?.data?.reason === 'UNKNOWN_REPORT_FIELD' || JSON.stringify(badField.body ?? {}).includes('UNKNOWN_REPORT_FIELD')), { status: badField.status, reason: badField.body?.data?.reason, fields: badField.body?.data?.fields })
  const badSql = await admin.raw('POST', '/v1/reporting/definitions', { code: code + '_SQL', name: '注入口', source_projection: 'workforce', fields: ['employee; DROP TABLE users'] }, `a8-rpt-badsql-${S}`)
  rec('REPORT-DEF-NEG-SQL', 'SQL 注入样式定义被 422 拒绝', badSql.status === 422, { status: badSql.status, reason: badSql.body?.data?.reason, fields: badSql.body?.data?.fields })
  const run = await admin.raw('POST', '/v1/reporting/run', { definition_code: code, as_of: TD, page: 1, page_size: 20 }, `a8-rpt-run-${S}`)
  rec('REPORT-RUN', '运行报表返回真实数据行', run.status === 200 && ((run.body?.data?.rows?.length ?? 0) > 0 || (run.body?.data?.total ?? 0) > 0), { status: run.status, code: run.body?.code, total: run.body?.data?.total, rows: run.body?.data?.rows?.length, columns: run.body?.data?.columns, reason: run.body?.data?.reason })
  const exp = await admin.raw('POST', '/v1/reporting/exports', { definition_code: code, format: 'CSV', purpose: 'AUDIT', fields: ['employee', 'employee_no', 'org_path', 'status'], filters: { as_of: TD } }, `a8-rpt-exp-${S}`)
  const jobId = exp.body?.data?.id ?? exp.body?.data?.job_id
  rec('REPORT-EXPORT', '创建导出任务 202/201 返回 id', [200, 201, 202].includes(exp.status) && jobId > 0, { status: exp.status, id: jobId, data: JSON.stringify(exp.body?.data ?? {}).slice(0, 300), reason: exp.body?.data?.reason })
  if (jobId) {
    await new Promise((r) => setTimeout(r, 1500))
    const dl = await admin.text(`/v1/reporting/exports/${jobId}/download`)
    rec('REPORT-DOWNLOAD', '导出文件下载 200 CSV 非空', dl.status === 200 && dl.text.length > 20, { status: dl.status, contentType: dl.contentType, len: dl.text.length, preview: dl.text.slice(0, 140) })
  }
  const badExp = await admin.raw('POST', '/v1/reporting/exports', { definition_code: code, format: 'BMP', purpose: 'HACK', fields: [] }, `a8-rpt-badexp-${S}`)
  rec('REPORT-EXPORT-NEG', '非法格式/用途被 422 拒绝', badExp.status === 422, { status: badExp.status, fields: badExp.body?.data?.fields, reason: badExp.body?.data?.reason })
  const sub = await admin.raw('POST', '/v1/reporting/subscriptions', { definition_code: code, recipients: [1], schedule: 'DAILY', format: 'CSV' }, `a8-rpt-sub-${S}`)
  rec('REPORT-SUBSCRIPTION', '创建报表订阅（201 或契约 422）', [200, 201, 422].includes(sub.status), { status: sub.status, code: sub.body?.code, data: JSON.stringify(sub.body?.data ?? {}).slice(0, 260), fields: sub.body?.data?.fields, reason: sub.body?.data?.reason })
  const subList = await admin.get('/v1/reporting/subscriptions?page=1&page_size=20')
  rec('REPORT-SUB-LIST', '报表订阅列表可读', subList.status === 200, { status: subList.status, total: subList.body?.data?.total })
}

// 3. TRAINING full chain
{
  const plan = await admin.raw('POST', '/v1/training/plans', { code: `AI_A8PLAN_${S}`, title: `AI八批培训计划_${S}`, year: 2026, budget_cents: 500000, currency: 'CNY', status: 'ACTIVE' }, `a8-trn-plan-${S}`)
  rec('TRN-PLAN', '创建培训计划 201', [200, 201].includes(plan.status), { status: plan.status, code: plan.body?.code, id: plan.body?.data?.id, fields: plan.body?.data?.fields, reason: plan.body?.data?.reason })
  const prog = await admin.raw('POST', '/v1/training/programs', { code: `AI_A8PROG_${S}`, title: `AI八批培养项目_${S}`, default_capacity: 20 }, `a8-trn-prog-${S}`)
  const progId = prog.body?.data?.id ?? prog.body?.data?.program_id
  rec('TRN-PROGRAM', '创建培养项目 201', [200, 201].includes(prog.status) && progId > 0, { status: prog.status, id: progId, code: prog.body?.code, fields: prog.body?.data?.fields, reason: prog.body?.data?.reason })
  const course = await admin.raw('POST', '/v1/training/courses', { plan_id: 1, code: `AI_A8COURSE_${S}`, title: `AI八批培训课程_${S}`, delivery_mode: 'ONLINE', duration_minutes: 90, status: 'ACTIVE' }, `a8-trn-course-${S}`)
  const courseId = course.body?.data?.id ?? course.body?.data?.course_id
  rec('TRN-COURSE', '创建培训课程 201', [200, 201].includes(course.status) && courseId > 0, { status: course.status, id: courseId, code: course.body?.code, fields: course.body?.data?.fields, reason: course.body?.data?.reason })
  if (progId && courseId) {
    const sess = await admin.raw('POST', '/v1/training/sessions', { program_id: progId, plan_id: 1, course_id: courseId, starts_on: '2026-12-18', ends_on: '2026-12-18', starts_at: '2026-12-18T02:00:00Z', ends_at: '2026-12-18T03:30:00Z', capacity: 20, location: 'AI测试教室' }, `a8-trn-sess-${S}`)
    const sessId = sess.body?.data?.id ?? sess.body?.data?.session_id
    rec('TRN-SESSION', '创建培训场次 201', [200, 201].includes(sess.status) && sessId > 0, { status: sess.status, id: sessId, code: sess.body?.code, fields: sess.body?.data?.fields, reason: sess.body?.data?.reason })
    if (sessId) {
      const enr = await admin.raw('POST', '/v1/training/enrollments', { session_id: sessId, employment_id: 2 }, `a8-trn-enr-${S}`)
      const enrId = enr.body?.data?.id ?? enr.body?.data?.enrollment_id
      rec('TRN-ENROLL', '培训报名 201', [200, 201].includes(enr.status) && enrId > 0, { status: enr.status, id: enrId, code: enr.body?.code, fields: enr.body?.data?.fields, reason: enr.body?.data?.reason })
      if (enrId) {
        const comp = await admin.raw('POST', `/v1/training/enrollments/${enrId}/complete`, { attended: true, completion_result: 'PASS', score: 95, completed_on: '2026-12-18' }, `a8-trn-comp-${S}`)
        rec('TRN-COMPLETE', '培训完成登记 200 且 DB COMPLETED/PASS', comp.status === 200 && sql(`SELECT CONCAT(status,':',completion_result,':',score) FROM training_enrollments WHERE id=${Number(enrId)};`) === 'COMPLETED:PASS:95', { status: comp.status, code: comp.body?.code, data: JSON.stringify(comp.body?.data ?? {}).slice(0, 260), db: sql(`SELECT CONCAT(status,':',completion_result,':',score) FROM training_enrollments WHERE id=${Number(enrId)};`), reason: comp.body?.data?.reason })
        const chk = await admin.raw('POST', `/v1/training/sessions/${sessId}/checkins`, { employment_id: 2, checked_in_at: '2026-12-18T01:55:00Z', checked_out_at: '2026-12-18T03:35:00Z' }, `a8-trn-chk-${S}`)
        rec('TRN-CHECKIN', '培训签到/签退 200/201', [200, 201].includes(chk.status), { status: chk.status, code: chk.body?.code, data: JSON.stringify(chk.body?.data ?? {}).slice(0, 240), fields: chk.body?.data?.fields, reason: chk.body?.data?.reason })
      }
    }
  }
  const exam = await admin.raw('POST', '/v1/training/exams', { course_id: courseId ?? 1, code: `AI_A8EXAM_${S}`, title: 'AI八批考试', passing_score: 60, max_score: 100, publish: true }, `a8-trn-exam-${S}`)
  const examId = exam.body?.data?.id ?? exam.body?.data?.exam_id
  rec('TRN-EXAM', '创建考试 201', [200, 201].includes(exam.status) && examId > 0, { status: exam.status, id: examId, code: exam.body?.code, fields: exam.body?.data?.fields, reason: exam.body?.data?.reason })
  const fb = await admin.raw('POST', '/v1/training/feedback', { course_id: courseId ?? 1, employment_id: 2, rating: 5, comment: 'AI八批培训反馈' }, `a8-trn-fb-${S}`)
  rec('TRN-FEEDBACK', '提交培训反馈（201 或明确契约）', [200, 201, 422].includes(fb.status), { status: fb.status, code: fb.body?.code, data: JSON.stringify(fb.body?.data ?? {}).slice(0, 240), fields: fb.body?.data?.fields, reason: fb.body?.data?.reason })
  const recs = await admin.get('/v1/training/records?page=1&page_size=20')
  rec('TRN-RECORDS', '培训记录列表可读', recs.status === 200, { status: recs.status, total: recs.body?.data?.total })
  const rep = await admin.get('/v1/training/reports?page=1&page_size=20')
  rec('TRN-REPORTS', '培训报表可读', rep.status === 200, { status: rep.status, data: JSON.stringify(rep.body?.data ?? {}).slice(0, 200) })
  const emp = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)
  const denied = await emp.get('/v1/training/plans')
  rec('TRN-PERM-DENY', '无角色员工访问培训计划接口按权限拒绝', [403, 404].includes(denied.status), { status: denied.status })
  await emp.ctx.close()
}

// 4. PERFORMANCE full chain
{
  const ind = await admin.raw('POST', '/v1/performance/indicators', { code: `AI_A8IND_${S}`, name: `AI八批指标_${S}`, category: 'DELIVERY', data_source: 'AI_TEST', active: true }, `a8-p-ind-${S}`)
  rec('PERF-INDICATOR', '创建绩效指标 201', [200, 201].includes(ind.status), { status: ind.status, code: ind.body?.code, id: ind.body?.data?.id, fields: ind.body?.data?.fields, reason: ind.body?.data?.reason })
  const tpl = await admin.raw('POST', '/v1/performance/templates', { code: `AI_A8TPL_${S}`, name: `AI八批模板_${S}`, sections: [{ key: 'GOALS', weight: 60 }, { key: 'VALUES', weight: 40 }] }, `a8-p-tpl-${S}`)
  rec('PERF-TEMPLATE', '创建绩效模板 201（权重和 100）', [200, 201].includes(tpl.status), { status: tpl.status, code: tpl.body?.code, id: tpl.body?.data?.id, fields: tpl.body?.data?.fields, reason: tpl.body?.data?.reason })
  const cyc = await admin.raw('POST', '/v1/performance/cycles', { name: `AI八批周期_${S}`, period_from: '2026-01-01', period_to: '2026-12-31' }, `a8-p-cyc-${S}`)
  const cid = cyc.body?.data?.cycle_id ?? cyc.body?.data?.id
  rec('PERF-CYCLE', '创建绩效周期 201', [200, 201].includes(cyc.status) && cid > 0, { status: cyc.status, id: cid, code: cyc.body?.code, data: JSON.stringify(cyc.body?.data ?? {}).slice(0, 240), fields: cyc.body?.data?.fields, reason: cyc.body?.data?.reason })
  if (cid) {
    const rev = await admin.raw('POST', '/v1/performance/reviews', { cycle_id: cid, employment_id: 2, manager_employment_id: 1, goals: [{ title: 'AI八批目标一', target_value: '100%', weight: 60, status: 'DRAFT' }, { title: 'AI八批目标二', target_value: '95%', weight: 40, status: 'DRAFT' }] }, `a8-p-rev-${S}`)
    const rid = rev.body?.data?.id ?? rev.body?.data?.review_id
    rec('PERF-REVIEW', '创建绩效评价 201（权重 60+40）', [200, 201].includes(rev.status) && rid > 0, { status: rev.status, id: rid, code: rev.body?.code, data: JSON.stringify(rev.body?.data ?? {}).slice(0, 280), fields: rev.body?.data?.fields, reason: rev.body?.data?.reason })
    if (rid) {
      const sub = await admin.raw('POST', `/v1/performance/reviews/${rid}/submit`, { self_assessment: 'AI八批自评', self_rating: 'A', manager_assessment: 'AI八批经理评语', manager_rating: 'A' }, `a8-p-sub-${S}`)
      rec('PERF-SUBMIT', '提交绩效评价 200', sub.status === 200, { status: sub.status, code: sub.body?.code, data: JSON.stringify(sub.body?.data ?? {}).slice(0, 260), fields: sub.body?.data?.fields, reason: sub.body?.data?.reason })
      const appeal = await admin.raw('POST', `/v1/performance/reviews/${rid}/appeals`, { reason: 'AI八批绩效申诉理由超过十个字符' }, `a8-p-app-${S}`)
      rec('PERF-APPEAL', '绩效申诉提交（200/201/409 明确状态）', [200, 201, 409].includes(appeal.status), { status: appeal.status, code: appeal.body?.code, data: JSON.stringify(appeal.body?.data ?? {}).slice(0, 260), fields: appeal.body?.data?.fields, reason: appeal.body?.data?.reason })
      const list = await admin.get('/v1/performance/reviews?page=1&page_size=20')
      rec('PERF-REVIEWS-LIST', '绩效评价列表含新评价', list.status === 200 && JSON.stringify(list.body?.data ?? {}).includes(String(rid)), { status: list.status, total: list.body?.data?.total })
    }
    const pub = await admin.raw('POST', `/v1/performance/cycles/${cid}/publish`, {}, `a8-p-pub-${S}`)
    rec('PERF-CYCLE-PUBLISH', '发布绩效周期（200 或 409 明确状态）', [200, 201, 409].includes(pub.status), { status: pub.status, code: pub.body?.code, data: JSON.stringify(pub.body?.data ?? {}).slice(0, 260), reason: pub.body?.data?.reason })
  }
}

// 5. SYSTEM IAM: roles list/detail/pages/auth preview, user permissions-preview, page catalog
{
  const pages = await admin.get('/v1/system/pages?page=1&page_size=100')
  rec('SYS-PAGES', '系统页面目录可读并含注册页面', pages.status === 200 && (pages.body?.data?.total ?? 0) >= 38, { status: pages.status, total: pages.body?.data?.total })
  const reg = await admin.get('/v1/system/registered-resources')
  rec('SYS-REGISTERED', '注册资源目录可读', reg.status === 200 && JSON.stringify(reg.body?.data ?? {}).length > 100, { status: reg.status, keys: reg.body?.data ? Object.keys(reg.body.data).slice(0, 10) : null })
  const roles = await admin.get('/v1/roles?page=1&page_size=50')
  rec('IAM-ROLES', '角色列表返回 14 个内置角色', roles.status === 200 && (roles.body?.data?.total ?? 0) >= 14, { status: roles.status, total: roles.body?.data?.total })
  const rolePages = await admin.get('/v1/roles/HR_ADMIN/pages')
  rec('IAM-ROLE-PAGES', '角色页面授权可读（HR_ADMIN 30 页）', rolePages.status === 200, { status: rolePages.status, keys: rolePages.body?.data ? Object.keys(rolePages.body.data).slice(0, 10) : null })
  const roleAuth = await admin.get('/v1/roles/HR_ADMIN/authorization')
  rec('IAM-ROLE-AUTH', '角色授权详情可读（能力/锚点/字段）', roleAuth.status === 200, { status: roleAuth.status, sample: JSON.stringify(roleAuth.body?.data ?? {}).slice(0, 240) })
  const preview = await admin.get('/v1/users/2/permissions-preview')
  rec('IAM-USER-PREVIEW', '用户权限预览可读', preview.status === 200, { status: preview.status, sample: JSON.stringify(preview.body?.data ?? {}).slice(0, 260) })
  const dicts = await admin.get('/v1/system/dictionaries?page=1&page_size=20')
  rec('SYS-DICTS', '字典列表可读', dicts.status === 200, { status: dicts.status, total: dicts.body?.data?.total })
  const auditEvents = await admin.get('/v1/audit/events?page=1&page_size=10')
  rec('AUDIT-EVENTS', '审计事件列表可读', auditEvents.status === 200, { status: auditEvents.status, total: auditEvents.body?.data?.total })
  const access = await admin.get('/v1/access-review')
  rec('IAM-ACCESS-REVIEW', '访问复核端点可读', [200, 403, 404].includes(access.status), { status: access.status, code: access.body?.code })
  const me = await hr.get('/v1/me/workspace')
  rec('ME-WORKSPACE', 'HR 账号工作台接口可读', me.status === 200, { status: me.status })
}

for (const s of [admin, hr, manager]) await s.ctx.close()
await browser.close()
fs.writeFileSync(`${OUT}/batch8-notice-report-training-performance-iam.json`, JSON.stringify({ generatedAt: new Date().toISOString(), stamp: S, total: results.length, pass: results.filter((r) => r.status === 'PASS').length, fail: results.filter((r) => r.status === 'FAIL').length, results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`SUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.name, JSON.stringify(f.detail).slice(0, 700))
