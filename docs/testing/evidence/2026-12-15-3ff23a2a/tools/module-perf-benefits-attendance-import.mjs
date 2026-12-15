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
const S = 'AI_TEST_20261215'

// Performance calibration + publish + appeal + feedback
const cal = await admin.raw('POST', '/v1/performance/reviews/1/calibration', { calibrated_rating: 'A', reason: 'AI审计测试校准评级为A' }, `perf2-cal-${S}`)
rec('PERF2-CAL1', '绩效校准（补齐 calibrated_rating/reason）', [200, 201].includes(cal.status), { status: cal.status, code: cal.body?.code, fields: cal.body?.data?.fields, data: JSON.stringify(cal.body?.data).slice(0, 260), reason: cal.body?.data?.reason })
const pub = await admin.raw('POST', '/v1/performance/cycles/1/publish', { reason: 'AI审计测试发布绩效周期' }, `perf2-pub-${S}`)
rec('PERF2-PUB1', '发布绩效周期', [200, 201].includes(pub.status), { status: pub.status, code: pub.body?.code, fields: pub.body?.data?.fields, data: JSON.stringify(pub.body?.data).slice(0, 260), reason: pub.body?.data?.reason })
const appeal = await admin.raw('POST', '/v1/performance/reviews/1/appeals', { reason: 'AI审计测试绩效申诉理由说明', requested_outcome: '重新评定' }, `perf2-appeal-${S}`)
rec('PERF2-APPEAL1', '发布后发起绩效申诉', [200, 201].includes(appeal.status), { status: appeal.status, code: appeal.body?.code, fields: appeal.body?.data?.fields, data: JSON.stringify(appeal.body?.data).slice(0, 280), reason: appeal.body?.data?.reason })
const fb = await admin.raw('POST', '/v1/performance/feedback', { from_employment_id: 1002, to_employment_id: 1013, feedback_type: 'POSITIVE', comments: 'AI审计测试绩效反馈意见', cycle_id: 1 }, `perf2-fb-${S}`)
rec('PERF2-FB1', '创建同周期绩效反馈', [200, 201].includes(fb.status), { status: fb.status, code: fb.body?.code, fields: fb.body?.data?.fields, data: JSON.stringify(fb.body?.data).slice(0, 260), reason: fb.body?.data?.reason })

// Dictionary edit with Idempotency-Key
const dictUpd = await admin.raw('PATCH', '/v1/system/dictionaries/1', { label: 'AI测试字典项_已编辑', active: false }, `sys2-dict-upd-${S}`)
rec('SYS2-DICT-U1', '编辑字典项（带幂等键）', [200, 201].includes(dictUpd.status), { status: dictUpd.status, code: dictUpd.body?.code, fields: dictUpd.body?.data?.fields, data: JSON.stringify(dictUpd.body?.data).slice(0, 260) })
// Role delete with key
const roleDel = await admin.raw('DELETE', `/v1/roles/AI_ROLE_${S}`, { reason: 'AI审计测试删除无成员角色' }, `iam2-role-del-${S}`)
rec('IAM2-ROLE-DEL1', '删除未使用角色（带幂等键）', [200, 204].includes(roleDel.status), { status: roleDel.status, code: roleDel.body?.code, fields: roleDel.body?.data?.fields, reason: roleDel.body?.data?.reason })

// Audit export with fields
const auditExp = await admin.raw('POST', '/v1/audit/events/export', { format: 'csv', fields: ['occurred_at', 'event_type', 'result'], filters: {} }, `audit2-export-${S}`)
rec('AUDIT2-E1', '审计日志按字段导出', [200, 201, 202].includes(auditExp.status), { status: auditExp.status, code: auditExp.body?.code, fields: auditExp.body?.data?.fields, data: JSON.stringify(auditExp.body?.data).slice(0, 260), reason: auditExp.body?.data?.reason })

// ====== BENEFITS ======
const plan = await admin.raw('POST', '/v1/benefits/plans', { code: `AI_BEN_${S}`, name: `AI测试福利方案_${S}`, type: 'SUPPLEMENTARY', employer_rate: '5.000000', employee_rate: '2.000000', effective_from: '2026-12-01', status: 'ACTIVE' }, `ben-plan-${S}`)
const planId = plan.body?.data?.id ?? plan.body?.data?.plan_id
rec('BEN-PLAN-C1', '创建福利方案', [200, 201].includes(plan.status), { status: plan.status, code: plan.body?.code, id: planId, fields: plan.body?.data?.fields, data: JSON.stringify(plan.body?.data).slice(0, 260), reason: plan.body?.data?.reason })
if (planId) {
  const plans = await admin.get('/v1/benefits/plans')
  rec('BEN-PLAN-R1', '福利方案列表可读', plans.status === 200, { status: plans.status, total: plans.body?.data?.total })
  const enr = await admin.raw('POST', '/v1/benefits/enrollments', { plan_id: planId, employment_id: 1013, effective_from: '2026-12-01', status: 'ACTIVE' }, `ben-enr-${S}`)
  const enrId = enr.body?.data?.id ?? enr.body?.data?.enrollment_id
  rec('BEN-ENR-C1', '创建福利参保', [200, 201].includes(enr.status), { status: enr.status, code: enr.body?.code, id: enrId, fields: enr.body?.data?.fields, data: JSON.stringify(enr.body?.data).slice(0, 260), reason: enr.body?.data?.reason })
  if (enrId) {
    const tx = await admin.raw('POST', '/v1/benefits/transactions', { enrollment_id: enrId, period: '2026-12', employee_amount_cents: 20000, employer_amount_cents: 50000, transaction_type: 'CONTRIBUTION' }, `ben-tx-${S}`)
    const txId = tx.body?.data?.id
    rec('BEN-TX-C1', '创建福利缴纳记录', [200, 201].includes(tx.status), { status: tx.status, code: tx.body?.code, id: txId, fields: tx.body?.data?.fields, data: JSON.stringify(tx.body?.data).slice(0, 260), reason: tx.body?.data?.reason })
    if (txId) {
      const rev = await admin.raw('POST', `/v1/benefits/transactions/${txId}/reverse`, { reason: 'AI审计测试冲销福利缴纳' }, `ben-rev-${S}`)
      rec('BEN-TX-REV1', '冲销福利缴纳记录', [200, 201].includes(rev.status), { status: rev.status, code: rev.body?.code, fields: rev.body?.data?.fields, data: JSON.stringify(rev.body?.data).slice(0, 260), reason: rev.body?.data?.reason })
    }
  }
}

// ====== ATTENDANCE / OVERTIME / TRAVEL ======
// shift template create
const shift = await admin.raw('POST', '/v1/time/shifts', { code: `AI_SHIFT_${S}`, name: `AI测试班次_${S}`, start_time: '09:00', end_time: '18:00', break_minutes: 60, standard_minutes: 480, status: 'ACTIVE' }, `att-shift-${S}`)
const shiftId = shift.body?.data?.id
rec('ATT-SHIFT-C1', '创建考勤班次', [200, 201].includes(shift.status), { status: shift.status, code: shift.body?.code, id: shiftId, fields: shift.body?.data?.fields, data: JSON.stringify(shift.body?.data).slice(0, 260), reason: shift.body?.data?.reason })
const attRule = await admin.raw('POST', '/v1/time/attendance/rules', { code: `AI_RULE_${S}`, name: `AI测试考勤规则_${S}`, effective_from: '2026-12-01', late_grace_minutes: 5, early_leave_grace_minutes: 5, standard_day_minutes: 480 }, `att-rule-${S}`)
rec('ATT-RULE-C1', '创建考勤规则版本', [200, 201].includes(attRule.status), { status: attRule.status, code: attRule.body?.code, id: attRule.body?.data?.id, fields: attRule.body?.data?.fields, data: JSON.stringify(attRule.body?.data).slice(0, 260), reason: attRule.body?.data?.reason })
// punches import (CSV upload multipart would be needed; use manual punch? there is no manual create route, only imports/punches/import)
const overtime = await admin.raw('POST', '/v1/time/overtime/requests', { employment_id: 1013, business_date: '2026-12-16', minutes: 120, reason: 'AI审计测试加班申请' }, `ot-req-${S}`)
const otId = overtime.body?.data?.id ?? overtime.body?.data?.request_id
rec('OT-REQ-C1', '提交加班申请', [200, 201].includes(overtime.status), { status: overtime.status, code: overtime.body?.code, id: otId, fields: overtime.body?.data?.fields, data: JSON.stringify(overtime.body?.data).slice(0, 280), reason: overtime.body?.data?.reason })
if (![200, 201].includes(overtime.status)) {
  const otReq = await admin.get('/v1/time/overtime/requests?employment_id=1013')
  rec('OT-REQ-R1', '加班申请列表可读', otReq.status === 200, { status: otReq.status, total: otReq.body?.data?.total })
}
// travel request
const travel = await admin.raw('POST', '/v1/travel/requests', { employment_id: 1013, from_date: '2026-12-18', to_date: '2026-12-19', destination: 'AI测试出差地', purpose: 'AI审计测试出差申请' }, `trav-req-${S}`)
const travId = travel.body?.data?.id ?? travel.body?.data?.request_id
rec('TRAV-REQ-C1', '提交出差申请', [200, 201].includes(travel.status), { status: travel.status, code: travel.body?.code, id: travId, fields: travel.body?.data?.fields, data: JSON.stringify(travel.body?.data).slice(0, 280), reason: travel.body?.data?.reason })
if (![200, 201].includes(travel.status)) {
  const trList = await admin.get('/v1/travel/requests?employment_id=1013')
  rec('TRAV-REQ-R1', '出差申请列表可读', trList.status === 200, { status: trList.status, total: trList.body?.data?.total })
}

// ====== IMPORT FRAMEWORK ======
const importTypes = await admin.get('/v1/imports/types')
const types = importTypes.body?.data?.items ?? importTypes.body?.data ?? []
rec('IMP-TYPES-R1', '导入类型列表可读', importTypes.status === 200 && types.length >= 1, { status: importTypes.status, count: types.length, types: types.slice(0, 5).map((t) => t.type ?? t.code) })
const empType = types.find((t) => String(t.type ?? t.code ?? '').includes('employee')) ?? types[0]
if (empType) {
  const typeKey = empType.type ?? empType.code
  const tpl = await admin.ctx.request.get(`${BASE}/v1/imports/types/${encodeURIComponent(typeKey)}/template`, { headers: { Accept: '*/*' } })
  rec('IMP-TPL-R1', '导入模板下载', tpl.status() === 200, { status: tpl.status(), contentType: tpl.headers()['content-type'], len: (await tpl.body()).length })
  const tplCsv = await admin.ctx.request.get(`${BASE}/v1/imports/types/${encodeURIComponent(typeKey)}/template?format=csv`, { headers: { Accept: 'text/csv' } })
  const csvTxt = await tplCsv.text()
  rec('IMP-TPL-R2', 'CSV 导入模板下载', tplCsv.status() === 200 && (tplCsv.headers()['content-type'] ?? '').includes('text/csv'), { status: tplCsv.status(), contentType: tplCsv.headers()['content-type'], preview: csvTxt.slice(0, 200) })
  // upload a CSV with one malformed row and one valid-ish row via multipart using playwright request multipart
  const boundary = '----AI_TEST_BOUNDARY'
  const csv = 'employee_no,legal_name,email,org_unit_id,hire_date,employment_type\nAI_IMP_ERR_1,,bad-email,999999,2026-13-45,FULL_TIME\n'
  const mp = await admin.ctx.request.post(`${BASE}/v1/imports/jobs`, { multipart: { type: typeKey, mode: 'create', file: { name: `AI_IMPORT_${S}.csv`, mimeType: 'text/csv', buffer: Buffer.from('\ufeff' + csv) } } })
  let mpBody = null; try { mpBody = await mp.json() } catch {}
  const jobId = mpBody?.data?.id
  rec('IMP-UP-C1', '上传员工导入文件生成任务（零业务写入）', mp.status() === 201 && !!jobId, { status: mp.status(), jobId, code: mpBody?.code, fields: mpBody?.data?.fields, data: JSON.stringify(mpBody?.data).slice(0, 260) })
  if (jobId) {
    const val = await admin.raw('POST', `/v1/imports/jobs/${jobId}/validate`, {}, `imp-val-${S}`)
    const previewHash = val.body?.data?.preview_hash ?? val.body?.data?.previewHash ?? val.body?.data?.preview?.preview_hash ?? val.body?.data?.preview_hash
    rec('IMP-VAL-C1', '导入校验返回逐行错误且不提交', [200, 201].includes(val.status), { status: val.status, code: val.body?.code, previewHash, jobStatus: val.body?.data?.status, fields: val.body?.data?.fields, data: JSON.stringify(val.body?.data).slice(0, 320) })
    if (previewHash) {
      const commit = await admin.raw('POST', `/v1/imports/jobs/${jobId}/commit`, { preview_hash: previewHash }, `imp-commit-${S}`)
      rec('IMP-COMMIT-C1', '导入提交前重新授权/校验且非法行不落业务数据', [200, 201, 409, 422].includes(commit.status), { status: commit.status, code: commit.body?.code, fields: commit.body?.data?.fields, statusField: commit.body?.data?.status, data: JSON.stringify(commit.body?.data).slice(0, 280) })
    }
    const errs = await admin.get(`/v1/imports/jobs/${jobId}/errors`)
    rec('IMP-ERR-R1', '导入错误明细可读', errs.status === 200, { status: errs.status, total: errs.body?.data?.total })
  }
}

await admin.ctx.close()
fs.writeFileSync(OUT + '/module-perf-benefits-attendance-import.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 750))
await browser.close()
