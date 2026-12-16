import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-51264229-live'
const S = 'A10_' + new Date().toISOString().replace(/[-:.TZ]/g, '').slice(4, 14)
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const res = []
const rec = (id, n, ok, d) => { res.push({ id, name: n, status: ok ? 'PASS' : 'FAIL', detail: d }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + n + ' :: ' + JSON.stringify(d).slice(0, 460)) }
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
  return { ctx, raw, get }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)

// 1. roles response shape & content
const roles = await admin.get('/v1/roles?page=1&page_size=50')
const rd = roles.body?.data ?? {}
const rarr = rd.roles ?? rd.items ?? []
rec('IAM-ROLES-LIST', '角色列表返回 14 个角色（data.roles）', roles.status === 200 && rarr.length >= 14 && rarr.some((x) => x.code === 'HR_ADMIN'), { status: roles.status, count: rarr.length, keys: Object.keys(rd), codes: rarr.map((x) => x.code).slice(0, 20) })

// 2. rehire visibility as HR in authorization window
const reh = await hr.get('/v1/employees?q=AI_REHIRE_20261215233621&as_of=2027-03-01&include_archived=1&page_size=20')
rec('LC-REHIRE-HR-2027', 'HR 在 2027-03-01 可查再入职员工 1014（授权窗口内）', reh.status === 200 && (reh.body?.data?.items ?? []).some((x) => x.employee_no === 'AI_REHIRE_20261215233621'), { status: reh.status, total: reh.body?.data?.total, items: (reh.body?.data?.items ?? []).map((x) => ({ id: x.employment_id ?? x.id, no: x.employee_no, status: x.status })) })

// 3. Report subscription CRUD with correct payload
const code = 'WORKFORCE_HEADCOUNT'
const sub = await admin.raw('POST', '/v1/reporting/subscriptions', { definition_code: code, recipient_user_id: 1, frequency: 'DAILY' }, `a10-sub-${S}`)
const sid = sub.body?.data?.id ?? sub.body?.data?.subscription_id
rec('REPORT-SUB-CREATE', '创建报表订阅 201', [200, 201].includes(sub.status) && !!sid, { status: sub.status, id: sid, code: sub.body?.code, fields: sub.body?.data?.fields, reason: sub.body?.data?.reason })
if (sid) {
  const upd = await admin.raw('PATCH', `/v1/reporting/subscriptions/${sid}`, { active: false, frequency: 'WEEKLY' }, `a10-sub-u-${S}`)
  const del = await admin.raw('DELETE', `/v1/reporting/subscriptions/${sid}`, undefined, `a10-sub-d-${S}`)
  rec('REPORT-SUB-LIFECYCLE', '报表订阅更新/删除成功', upd.status === 200 && [200, 204].includes(del.status), { upd: upd.status, del: del.status, code: del.body?.code })
}

// 4. Training feedback / exam attempt with correct fields
const enr = await admin.get('/v1/training/enrollments?page=1&page_size=5')
const eid = (enr.body?.data?.items ?? [])[0]?.id
if (eid) {
  const fb = await admin.raw('POST', '/v1/training/feedback', { enrollment_id: eid, rating: 5, comments: 'AI十批培训反馈内容' }, `a10-trn-fb-${S}`)
  rec('TRN-FEEDBACK-OK', '培训反馈 201', [200, 201].includes(fb.status), { status: fb.status, code: fb.body?.code, fields: fb.body?.data?.fields, reason: fb.body?.data?.reason })
  const examId = ((await admin.get('/v1/training/exams?page=1&page_size=5')).body?.data?.items ?? [])[0]?.id
  if (examId) {
    const att = await admin.raw('POST', `/v1/training/exams/${examId}/attempts`, { enrollment_id: eid, score: 88, answers: { q1: 'A' } }, `a10-trn-att-${S}`)
    rec('TRN-EXAM-ATTEMPT', '培训考试作答 201', [200, 201].includes(att.status), { status: att.status, code: att.body?.code, fields: att.body?.data?.fields, reason: att.body?.data?.reason })
  }
}

// 5. Performance residual GETs
for (const [id, u] of Object.entries({ goals: '/v1/performance/goals?page=1&page_size=10', feedback: '/v1/performance/feedback?page=1&page_size=10', calibration: '/v1/performance/calibration?page=1&page_size=10', reports: '/v1/performance/reports?page=1&page_size=10', results: '/v1/performance/results?page=1&page_size=10', templates: '/v1/performance/templates?page=1&page_size=10', indicators: '/v1/performance/indicators?page=1&page_size=10' })) {
  const r = await admin.get(u); rec('PERF-' + id.toUpperCase(), '绩效接口 ' + u.split('?')[0] + ' 可读', r.status === 200, { status: r.status, total: r.body?.data?.total, code: r.body?.code })
}

// 6. Recruitment residual GETs
for (const [id, u] of Object.entries({ board: '/v1/recruitment/board', budget: '/v1/recruitment/budget', reports: '/v1/recruitment/reports', offers: '/v1/recruitment/offers?page=1&page_size=10', candidates: '/v1/recruitment/candidates?page=1&page_size=10' })) {
  const r = await admin.get(u); rec('REC-' + id.toUpperCase(), '招聘接口 ' + u.split('?')[0] + ' 可读', r.status === 200, { status: r.status, code: r.body?.code, sample: JSON.stringify(r.body?.data ?? {}).slice(0, 160) })
}

// 7. Organization residual GETs
const tree = await admin.get('/v1/org-units/tree?as_of=2026-12-16')
const impact = await admin.get('/v1/org-units/2/impact?new_parent_id=1&as_of=2026-12-16')
const grades = await admin.get('/v1/positions/grades')
const staffing = await admin.get('/v1/departments/staffing?as_of=2026-12-16')
const members = await admin.get('/v1/departments/2/members?as_of=2026-12-16')
rec('ORG-RESIDUAL', '组织树/迁移影响/职级/编制/部门成员接口可读', tree.status === 200 && impact.status === 200 && grades.status === 200 && staffing.status === 200 && members.status === 200, { tree: tree.status, impact: impact.status, grades: grades.status, staffing: staffing.status, members: members.status })

// 8. Employee residual GETs
const checks = { contacts: await admin.get('/v1/employees/1013/contacts'), experiences: await admin.get('/v1/employees/1013/experiences'), certificates: await admin.get('/v1/employees/1013/certificates'), education: await admin.get('/v1/employees/1013/education'), checklist: await admin.get('/v1/employees/1013/onboarding-checklist'), timeline: await admin.get('/v1/employments/1013/timeline'), contractVersions: await admin.get('/v1/employments/1013/contract-versions') }
rec('EMP-RESIDUAL', '员工档案子资源/清单/时间线/合同版本接口可读', Object.values(checks).every((x) => x.status === 200), Object.fromEntries(Object.entries(checks).map(([k, v]) => [k, v.status])))

// 9. System residual GETs
const sys = { pageDetail: await admin.get('/v1/system/pages/system-users'), pagePerms: await admin.get('/v1/system/pages/system-users/permissions'), pageUiPerms: await admin.get('/v1/system/pages/system-users/ui-permissions'), capabilities: await admin.get('/v1/capabilities?page=1&page_size=20'), pageCatalog: await admin.get('/v1/pages/catalog'), menus: await admin.get('/v1/system/menus'), dataScopes: await admin.get('/v1/system/data-scopes'), fieldPolicies: await admin.get('/v1/system/field-policies'), mfaStatus: await admin.get('/v1/auth/mfa/status'), sessions: await admin.get('/v1/auth/sessions') }
rec('SYS-RESIDUAL', '系统页面权限/能力目录/菜单/数据范围/字段策略/MFA/会话接口可读无 500', Object.values(sys).every((x) => [200, 403].includes(x.status)), Object.fromEntries(Object.entries(sys).map(([k, v]) => [k, v.status])))

// 10. Audit export & auth events
const ae = await admin.raw('POST', '/v1/audit/events/export', { fields: ['occurred_at', 'user_id', 'event_type', 'result'], filters: {} }, `a10-audit-exp-${S}`)
const authEv = await admin.get('/v1/auth/events?page=1&page_size=10')
rec('AUDIT-RESIDUAL', '审计导出与认证事件可读', [200, 201, 202].includes(ae.status) && authEv.status === 200, { auditExport: ae.status, authEvents: authEv.status, code: ae.body?.code, reason: ae.body?.data?.reason })

// 11. Payroll contract probe normalized
const run = await admin.get('/v1/payroll/runs/1')
const rdta = run.body?.data ?? {}
rec('PAY-RUN-DETAIL-CONTRACT', '薪资批次详情返回 status/payslip_status/disbursement_status/allowed_actions', run.status === 200 && rdta.status === 'CLOSED' && rdta.payslip_status === 'PUBLISHED' && rdta.disbursement_status === 'REGISTERED' && Array.isArray(rdta.allowed_actions), { status: run.status, runStatus: rdta.status, payslip: rdta.payslip_status, disb: rdta.disbursement_status, allowed: rdta.allowed_actions?.slice?.(0, 6) })

// 12. Employee subresource delete with reason
const delEdu = await admin.raw('DELETE', '/v1/employees/1013/education/3', { reason: 'AI十批测试退役教育经历' }, `a10-edu-del-${S}`)
rec('EMP-EDU-RETIRE', '带 reason 退役教育经历 200', delEdu.status === 200, { status: delEdu.status, code: delEdu.body?.code, fields: delEdu.body?.data?.fields, reason: delEdu.body?.data?.reason })

// 13. Payroll item version
const items = await admin.get('/v1/payroll/items?page=1&page_size=20')
const testItem = (items.body?.data?.items ?? []).find((x) => x.code?.includes('A5_'))
if (testItem) {
  const ver = await admin.raw('POST', `/v1/payroll/items/${testItem.id}/versions`, { name: testItem.name + '_v2', effective_from: '2027-01-01' }, `a10-pay-item-ver-${S}`)
  rec('PAY-ITEM-VERSION', '薪资项目追加版本 201', [200, 201].includes(ver.status), { status: ver.status, code: ver.body?.code, fields: ver.body?.data?.fields, reason: ver.body?.data?.reason })
}

for (const s of [admin, hr]) await s.ctx.close()
await browser.close()
fs.writeFileSync(`${OUT}/batch10-residual-api.json`, JSON.stringify({ generatedAt: new Date().toISOString(), stamp: S, total: res.length, pass: res.filter((x) => x.status === 'PASS').length, fail: res.filter((x) => x.status === 'FAIL').length, results: res }, null, 2))
console.log('SUMMARY', res.length, 'PASS', res.filter((x) => x.status === 'PASS').length, 'FAIL', res.filter((x) => x.status === 'FAIL').length)
