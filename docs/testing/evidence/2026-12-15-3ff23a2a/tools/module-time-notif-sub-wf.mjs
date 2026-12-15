import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 380)) }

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
const mgr = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const S = 'AI_TEST_20261215'

// BENEFITS: rate as decimal strings between 0 and 1 with 6 decimals (0.050000 = 5%)
const plan = await admin.raw('POST', '/v1/benefits/plans', { code: `AI_BEN_${S}`, name: `AI测试福利方案_${S}`, employer_rate: '0.050000', employee_rate: '0.020000', effective_from: '2026-12-01' }, `ben2-plan-${S}`)
const planId = plan.body?.data?.id ?? plan.body?.data?.plan_id
rec('BEN2-PLAN-C1', '创建福利方案（费率0.05/0.02）', [200, 201].includes(plan.status), { status: plan.status, code: plan.body?.code, id: planId, fields: plan.body?.data?.fields, data: JSON.stringify(plan.body?.data).slice(0, 260) })
if (planId) {
  const enr = await admin.raw('POST', '/v1/benefits/enrollments', { plan_id: planId, employment_id: 1013, effective_from: '2026-12-01' }, `ben2-enr-${S}`)
  const enrId = enr.body?.data?.id ?? enr.body?.data?.enrollment_id
  rec('BEN2-ENR-C1', '创建福利参保记录', [200, 201].includes(enr.status), { status: enr.status, code: enr.body?.code, id: enrId, fields: enr.body?.data?.fields, data: JSON.stringify(enr.body?.data).slice(0, 260) })
  if (enrId) {
    const tx = await admin.raw('POST', '/v1/benefits/transactions', { enrollment_id: enrId, period: '2026-12', employee_amount_cents: 20000, employer_amount_cents: 50000 }, `ben2-tx-${S}`)
    const txId = tx.body?.data?.id
    rec('BEN2-TX-C1', '创建福利缴纳交易', [200, 201].includes(tx.status), { status: tx.status, code: tx.body?.code, id: txId, fields: tx.body?.data?.fields, data: JSON.stringify(tx.body?.data).slice(0, 280) })
    if (txId) {
      const rev = await admin.raw('POST', `/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI审计测试冲销福利交易' }, `ben2-rev-${S}`)
      rec('BEN2-REV-C1', '福利交易冲销', [200, 201].includes(rev.status), { status: rev.status, code: rev.body?.code, fields: rev.body?.data?.fields, data: JSON.stringify(rev.body?.data).slice(0, 260) })
    }
  }
}

// SHIFT / ATTENDANCE RULE
const shift = await admin.raw('POST', '/v1/time/shifts', { code: `AI_SHIFT_${S}`, name: `AI测试班次_${S}`, start_local_time: '09:00', end_local_time: '18:00', break_minutes: 60, standard_minutes: 480, valid_from: '2026-12-01' }, `att2-shift-${S}`)
const shiftId = shift.body?.data?.id ?? shift.body?.data?.shift_id
rec('ATT2-SHIFT-C1', '创建考勤班次', [200, 201].includes(shift.status), { status: shift.status, code: shift.body?.code, id: shiftId, fields: shift.body?.data?.fields, data: JSON.stringify(shift.body?.data).slice(0, 280) })
const rule = await admin.raw('POST', '/v1/time/attendance/rules', { version: `AI_RULE_V1_${S}`, effective_from: '2026-12-01', config: { late_grace_minutes: 5, early_leave_grace_minutes: 5, standard_day_minutes: 480 } }, `att2-rule-${S}`)
rec('ATT2-RULE-C1', '发布考勤规则版本', [200, 201].includes(rule.status), { status: rule.status, code: rule.body?.code, id: rule.body?.data?.id, fields: rule.body?.data?.fields, data: JSON.stringify(rule.body?.data).slice(0, 280) })
// schedule requires shift + employment + dates
if (shiftId) {
  const sched = await admin.raw('POST', '/v1/time/shift-schedules', { shift_template_id: shiftId, employment_id: 1013, from_date: '2026-12-16', to_date: '2026-12-16' }, `att2-sched-${S}`)
  rec('ATT2-SCHED-C1', '为员工排班', [200, 201].includes(sched.status), { status: sched.status, code: sched.body?.code, fields: sched.body?.data?.fields, data: JSON.stringify(sched.body?.data).slice(0, 280) })
}
// Overtime request: must provide declared_minutes + business_date; subject explicit (use demo.manager with own employment or admin override)
const ot = await admin.raw('POST', '/v1/time/overtime/requests', { employment_id: 1013, business_date: '2026-12-16', declared_minutes: 120, reason: 'AI审计测试加班申请' }, `ot2-req-${S}`)
const otId = ot.body?.data?.id ?? ot.body?.data?.request_id
rec('OT2-REQ-C1', '提交加班申请（declared_minutes=120）', [200, 201].includes(ot.status), { status: ot.status, code: ot.body?.code, id: otId, fields: ot.body?.data?.fields, data: JSON.stringify(ot.body?.data).slice(0, 280) })
if (otId) {
  const approve = await admin.raw('POST', `/v1/time/overtime/requests/${otId}/approve`, { decision: 'APPROVE', comment: 'AI审计测试加班审批' }, `ot2-appr-${S}`)
  rec('OT2-APP1', '审批加班申请', [200, 201].includes(approve.status), { status: approve.status, code: approve.body?.code, fields: approve.body?.data?.fields, data: JSON.stringify(approve.body?.data).slice(0, 260) })
  const confirm = await admin.raw('POST', `/v1/time/overtime/requests/${otId}/confirm`, { actual_minutes: 120 }, `ot2-conf-${S}`)
  rec('OT2-CONF1', '确认加班实际时长', [200, 201].includes(confirm.status), { status: confirm.status, code: confirm.body?.code, fields: confirm.body?.data?.fields, data: JSON.stringify(confirm.body?.data).slice(0, 260) })
}
// Travel request: use manager to self-request (user3 employment 1) or HR for employment 4 (manager account exists) - HR has request capability? HR_ADMIN has time.travel.request granted? check with request
const travel = await admin.raw('POST', '/v1/travel/requests', { employment_id: 1013, from_date: '2026-12-18', to_date: '2026-12-19', destination: 'AI测试出差地', purpose: 'AI审计测试出差申请' }, `trav2-req-${S}`)
const travId = travel.body?.data?.id ?? travel.body?.data?.request_id
rec('TRAV2-REQ-C1', '提交出差申请', [200, 201].includes(travel.status), { status: travel.status, code: travel.body?.code, id: travId, fields: travel.body?.data?.fields, data: JSON.stringify(travel.body?.data).slice(0, 280), reason: travel.body?.data?.reason })
if (travId) {
  const appr = await mgr.raw('POST', `/v1/travel/requests/${travId}/approve`, { decision: 'APPROVE', comment: 'AI审计测试经理出差审批' }, `trav2-appr-${S}`)
  rec('TRAV2-APP1', '经理审批出差申请', [200, 201].includes(appr.status), { status: appr.status, code: appr.body?.code, fields: appr.body?.data?.fields, data: JSON.stringify(appr.body?.data).slice(0, 260), reason: appr.body?.data?.reason })
}

// NOTIFICATION TEMPLATE + DISPATCH
const ntCode = `AI_NT_${S}`
const nt = await admin.raw('POST', '/v1/notification-templates', { code: ntCode, channel: 'IN_APP', subject: `AI测试通知_${S}`, body: 'AI审计测试通知正文' }, `nt-tpl-${S}`)
const ntId = nt.body?.data?.id
rec('NOTIF-TPL-C1', '创建通知模板', [200, 201].includes(nt.status), { status: nt.status, code: nt.body?.code, id: ntId, fields: nt.body?.data?.fields, data: JSON.stringify(nt.body?.data).slice(0, 260) })
if (ntId) {
  const tplList = await admin.get('/v1/notification-templates')
  rec('NOTIF-TPL-R1', '通知模板列表可读', tplList.status === 200, { status: tplList.status, total: tplList.body?.data?.total })
  const disp = await admin.raw('POST', '/v1/notifications/dispatch', { event_key: `ai.audit.${S}`, template_code: ntCode, recipient_user_id: 2, variables: { name: 'demo.hr' } }, `nt-disp-${S}`)
  rec('NOTIF-DISP-C1', '投递站内通知', [200, 201].includes(disp.status), { status: disp.status, code: disp.body?.code, fields: disp.body?.data?.fields, data: JSON.stringify(disp.body?.data).slice(0, 280), reason: disp.body?.data?.reason })
  const deliv = await admin.get('/v1/notifications/deliveries')
  rec('NOTIF-DELIV-R1', '通知投递记录可读', deliv.status === 200, { status: deliv.status, total: deliv.body?.data?.total })
}

// REPORT SUBSCRIPTION CRUD
const sub = await admin.raw('POST', '/v1/reporting/subscriptions', { definition_code: 'CONTRACT_EXPIRY', recipient_user_id: 2, frequency: 'DAILY', filters: {} }, `sub-create-${S}`)
const subId = sub.body?.data?.id
rec('SUB-C1', '创建报表订阅', [200, 201].includes(sub.status), { status: sub.status, code: sub.body?.code, id: subId, fields: sub.body?.data?.fields, data: JSON.stringify(sub.body?.data).slice(0, 260) })
if (subId) {
  const subupd = await admin.raw('PATCH', `/v1/reporting/subscriptions/${subId}`, { frequency: 'WEEKLY', active: false }, `sub-upd-${S}`)
  rec('SUB-U1', '编辑报表订阅频率/状态', [200, 201].includes(subupd.status), { status: subupd.status, code: subupd.body?.code, fields: subupd.body?.data?.fields, data: JSON.stringify(subupd.body?.data).slice(0, 240) })
  const subList = await admin.get('/v1/reporting/subscriptions')
  rec('SUB-R1', '报表订阅列表可读', subList.status === 200, { status: subList.status, total: subList.body?.data?.total })
  const subdel = await admin.raw('DELETE', `/v1/reporting/subscriptions/${subId}`, undefined, `sub-del-${S}`)
  rec('SUB-D1', '删除报表订阅', [200, 204].includes(subdel.status), { status: subdel.status, code: subdel.body?.code, fields: subdel.body?.data?.fields, data: JSON.stringify(subdel.body?.data).slice(0, 220) })
}

// WORKFLOW TEMPLATE CREATE (valid definition with start/approval/end)
const wfCode = `ai.audit.template.${S.toLowerCase()}`
const wf = await admin.raw('POST', '/v1/workflow/templates', { code: wfCode, name: `AI测试审批模板_${S}`, version: 1, status: 'DRAFT', definition: { nodes: [{ key: 'start', name: '开始', type: 'START', sequence: 1 }, { key: 'approval', name: '审批', type: 'APPROVAL', sequence: 2, assignee_rule: { type: 'ROLE', role_code: 'HR_ADMIN' }, required_count: 1 }, { key: 'end', name: '结束', type: 'END', sequence: 3 }], effects: [] } }, `wf-tpl-${S}`)
rec('WF-TPL-C1', '创建自定义审批模板', [200, 201].includes(wf.status), { status: wf.status, code: wf.body?.code, fields: wf.body?.data?.fields, data: JSON.stringify(wf.body?.data).slice(0, 300), reason: wf.body?.data?.reason })
const wfBad = await admin.raw('POST', '/v1/workflow/templates', { code: wfCode, name: 'x', version: 2, definition: { nodes: [] } }, `wf-tpl-bad-${S}`)
rec('WF-TPL-V1', '空节点审批模板被校验拒绝', wfBad.status === 422, { status: wfBad.status, fields: wfBad.body?.data?.fields, reason: wfBad.body?.data?.reason })

await admin.ctx.close(); await mgr.ctx.close()
fs.writeFileSync(OUT + '/module-time-notif-sub-wf.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 750))
await browser.close()
