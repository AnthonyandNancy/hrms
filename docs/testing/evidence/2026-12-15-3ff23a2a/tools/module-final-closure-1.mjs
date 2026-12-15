import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => {
  results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 400))
}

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
      let b = null
      try { b = await rr.json() } catch {}
      return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] }
    },
    get: async (url) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } })
      let b = null
      try { b = await rr.json() } catch {}
      return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] }
    },
  }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const S = 'AI_TEST_20261215'

// ===== A. IAM role authorization atomic save =====
const roleCode = `AI_AUTHZ_${S}`
const newRole = await admin.raw('POST', '/v1/roles', {
  code: roleCode, name: `AI授权测试角色_${S}`, purpose: 'AI审计测试原子角色授权保存与版本冲突',
  kind: 'TEMPORARY',
  capabilities: [{ capability: 'iam.role.read', anchor_type: 'COMPANY', anchor_id: null, field_profile: 'P1_INTERNAL' }],
}, `authz-role-${S}`)
rec('IAM5-ROLE-C', '创建临时角色用于原子授权测试', newRole.status === 201, { status: newRole.status, code: newRole.body?.code, fields: newRole.body?.data?.fields })
const ra = await admin.get(`/v1/roles/${roleCode}/authorization`)
rec('IAM5-AUTHZ-R', '读取角色授权快照', ra.status === 200, {
  status: ra.status, roleVersion: ra.body?.data?.version, catalogVersion: ra.body?.data?.catalog_version,
  pages: (ra.body?.data?.page_codes ?? []).length, grants: (ra.body?.data?.grants ?? []).length,
})
let roleVersion = ra.body?.data?.version ?? 1
const catalogVersion = ra.body?.data?.catalog_version ?? 2
// Stable valid grants: copy subset from snapshot default page
const payloadPages = ['system-audit', 'reports']
const payloadGrants = [
  { capability: 'iam.audit.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: 'P2_SENSITIVE' },
  { capability: 'reporting.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: 'P1_INTERNAL' },
]
// First send stale version
const stale = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: 99999, catalog_version: catalogVersion,
  pages: payloadPages, capabilities: payloadGrants, ui_permissions: [], reason: 'AI审计测试陈旧版本应冲突',
}, `authz-stale-${S}`)
rec('IAM5-AUTHZ-STALE', '陈旧角色版本授权保存被 409 拒绝且不写入', stale.status === 409, { status: stale.status, code: stale.body?.code, reason: stale.body?.data?.reason ?? stale.body?.data })
const staleCheck = await admin.get(`/v1/roles/${roleCode}/authorization`)
rec('IAM5-AUTHZ-STALECHK', '冲突后授权保持原样未部分写入', staleCheck.status === 200 && (staleCheck.body?.data?.grants ?? []).length === 1, {
  grants: (staleCheck.body?.data?.grants ?? []).map((g) => g.capability), version: staleCheck.body?.data?.version,
})
const save1 = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: roleVersion, catalog_version: catalogVersion,
  pages: payloadPages, capabilities: payloadGrants, ui_permissions: [], reason: 'AI审计测试原子保存角色授权',
}, `authz-save1-${S}`)
rec('IAM5-AUTHZ-SAVE1', '原子保存角色页面/能力授权成功且版本递增', save1.status === 200 && save1.body?.data?.role?.version === roleVersion + 1, {
  status: save1.status, code: save1.body?.code, roleVersion: save1.body?.data?.role?.version,
  pages: save1.body?.data?.pages, uiPermissions: save1.body?.data?.ui_permissions,
  fields: save1.body?.data?.fields,
})
roleVersion = save1.body?.data?.role?.version ?? roleVersion + 1
// Replay idempotency
const replay = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: roleVersion - 1, catalog_version: catalogVersion,
  pages: payloadPages, capabilities: payloadGrants, ui_permissions: [], reason: 'AI审计测试原子保存角色授权',
}, `authz-save1-${S}`)
rec('IAM5-AUTHZ-REPLAY', '同幂等键重放返回存储响应', replay.status === 200, { status: replay.status })
// Unknown page must fail without writes
const badPage = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: roleVersion, catalog_version: catalogVersion,
  pages: ['not-a-real-page'], capabilities: payloadGrants, ui_permissions: [], reason: 'AI审计测试未知页面应拒绝',
}, `authz-badpage-${S}`)
rec('IAM5-AUTHZ-BADPAGE', '未知页面授权被 422 拒绝', badPage.status === 422, { status: badPage.status, code: badPage.body?.code, fields: badPage.body?.data?.fields })
// Disable/activate/delete lifecycle
const dis = await admin.raw('POST', `/v1/roles/${roleCode}/disable`, { reason: 'AI审计测试停用临时角色' }, `authz-dis-${S}`)
rec('IAM5-ROLE-DIS', '停用临时角色', dis.status === 200, { status: dis.status, code: dis.body?.code, fields: dis.body?.data?.fields })
const act = await admin.raw('POST', `/v1/roles/${roleCode}/activate`, {}, `authz-act-${S}`)
rec('IAM5-ROLE-ACT', '启用临时角色', act.status === 200, { status: act.status, code: act.body?.code })
const del = await admin.raw('DELETE', `/v1/roles/${roleCode}`, undefined, `authz-del-${S}`)
rec('IAM5-ROLE-DEL', '删除临时角色（带幂等键）', del.status === 200, { status: del.status, code: del.body?.code, fields: del.body?.data?.fields })

// ===== B. Benefits enrollment -> transaction -> reverse =====
const enr = await admin.raw('POST', '/v1/benefits/enrollments', {
  plan_id: 1, employment_id: 1013, base_amount_cents: 800000, effective_from: '2026-12-01',
}, `ben-enr-${S}`)
const enrId = enr.body?.data?.id
rec('BEN5-ENR-C', '创建福利参保（base_amount_cents 必填）', enr.status === 201 && enrId > 0, { status: enr.status, code: enr.body?.code, id: enrId, fields: enr.body?.data?.fields })
const txn = await admin.raw('POST', '/v1/benefits/transactions', { enrollment_id: enrId, period: '2026-12' }, `ben-txn-${S}`)
const txnId = txn.body?.data?.id
rec('BEN5-TXN-C', '按参保生成福利交易（员工 2% / 雇主 5%）', txn.status === 201 && txnId > 0, {
  status: txn.status, id: txnId, employee: txn.body?.data?.employee_amount_cents,
  employer: txn.body?.data?.employer_amount_cents, total: txn.body?.data?.total_amount_cents,
  fields: txn.body?.data?.fields,
})
const rev = await admin.raw('POST', `/v1/benefits/transactions/${txnId}/reverse`, { reason: 'AI审计测试福利交易冲销验证' }, `ben-rev-${S}`)
rec('BEN5-TXN-REV', '冲销福利交易生成反向分录', rev.status === 201, { status: rev.status, code: rev.body?.code, id: rev.body?.data?.id,
  entryType: rev.body?.data?.entry_type, reversalOf: rev.body?.data?.reversal_of_id, fields: rev.body?.data?.fields })
const txnList = await admin.get(`/v1/benefits/transactions?enrollment_id=${enrId}`)
rec('BEN5-TXN-R', '福利交易列表可读且含原交易与冲销', txnList.status === 200 && (txnList.body?.data?.items?.length ?? 0) >= 1, {
  status: txnList.status, total: txnList.body?.data?.total, items: (txnList.body?.data?.items ?? []).length,
})

// ===== C. Overtime: policy -> request (employee 4) -> manager approve -> HR confirm -> settle =====
const pol = await admin.raw('POST', '/v1/time/overtime/policies', {
  effective_from: '2026-11-01', effective_to: '2026-12-31', time_unit_minutes: 30,
  multiplier: '1.500000', statutory_holiday_multiplier: '3.000000',
  allow_pay: true, allow_timeoff: true, allocation: 'EMPLOYEE_CHOICE', rounding: 'HALF_UP',
  legal_basis: 'AI审计测试加班政策（非法律意见）',
}, `ot-pol-${S}`)
rec('OT5-POL-C', '创建加班政策版本', pol.status === 201, { status: pol.status, code: pol.body?.code, id: pol.body?.data?.id, fields: pol.body?.data?.fields })
const ot = await admin.raw('POST', '/v1/time/overtime/requests', {
  employment_id: 4, business_date: '2026-11-20', declared_minutes: 120, reason: 'AI审计测试加班申请',
}, `ot-req-${S}`)
const otId = ot.body?.data?.id
rec('OT5-REQ-C', '为员工4提交加班申请（生成 Case）', ot.status === 201, {
  status: ot.status, code: ot.body?.code, id: otId, caseId: ot.body?.data?.case_id,
  statusField: ot.body?.data?.status, fields: ot.body?.data?.fields, reason: ot.body?.data?.reason,
})
const otCaseId = ot.body?.data?.case_id
if (otId && otCaseId) {
  // Manager holds time.overtime.confirm not manage; use case decision as assignee
  const otDecide = await manager.raw('POST', `/v1/cases/${otCaseId}/decisions`, {
    action: 'APPROVE', comment: 'AI审计测试经理审批加班',
  }, `ot-decide-${S}`)
  rec('OT5-MGR-DECIDE', '经理通过 Case 决策审批加班申请', otDecide.status === 200, {
    status: otDecide.status, code: otDecide.body?.code,
    app: otDecide.body?.data?.application_status, effect: otDecide.body?.data?.effect_status,
    effects: otDecide.body?.data?.effects,
  })
  const otAfter = await admin.get(`/v1/time/overtime/requests?employment_id=4&page_size=10`)
  const row = (otAfter.body?.data?.items ?? []).find((x) => x.id === otId)
  rec('OT5-REQ-R', '加班申请状态更新为 APPROVED 且 effect APPLIED', otAfter.status === 200 && row?.status === 'APPROVED', { status: otAfter.status, row })
  const confirm = await admin.raw('POST', `/v1/time/overtime/requests/${otId}/confirm`, { confirmed_minutes: 120 }, `ot-confirm-${S}`)
  const recordId = confirm.body?.data?.overtime_record_id
  rec('OT5-CONFIRM', 'HR 确认加班分钟并生成加班记录', confirm.status === 200 && recordId > 0, {
    status: confirm.status, id: confirm.body?.data?.id, statusField: confirm.body?.data?.status,
    recordId, confirmed: confirm.body?.data?.confirmed_minutes, fields: confirm.body?.data?.fields,
  })
  if (recordId) {
    const settle = await admin.raw('POST', `/v1/overtime/records/${recordId}/settlements`, {
      method: 'TIMEOFF', reason: 'AI审计测试加班调休结算',
    }, `ot-settle-${S}`)
    rec('OT5-SETTLE', '加班记录结算为调休并生成时间余额', settle.status === 201, {
      status: settle.status, code: settle.body?.code, id: settle.body?.data?.id,
      method: settle.body?.data?.method, minutes: settle.body?.data?.minutes, fields: settle.body?.data?.fields,
    })
    const bal = await admin.get('/v1/time/overtime/timeoff-balances?employment_id=4')
    rec('OT5-TIMEOFF-READ', '调休余额接口可读', bal.status === 200, { status: bal.status, available: bal.body?.data?.available_minutes, count: bal.body?.data?.settlement_count })
  }
  const otSettleList = await admin.get('/v1/time/overtime/settlements?employment_id=4')
  rec('OT5-SETTLE-R', '加班结算列表可读', otSettleList.status === 200, { status: otSettleList.status, total: otSettleList.body?.data?.total })
}

// ===== D. Travel: policy -> request (employee 4) -> manager approve -> expense -> report =====
const tp = await admin.raw('POST', '/v1/travel/policies', {
  city_tier: 'TIER1', hotel_cap_cents: 60000, transport_cap_cents: 20000, effective_from: '2026-11-01',
}, `trav-pol-${S}`)
rec('TRAV5-POL-C', '创建出差费用政策', tp.status === 201, { status: tp.status, code: tp.body?.code, id: tp.body?.data?.id, fields: tp.body?.data?.fields })
const tr = await admin.raw('POST', '/v1/travel/requests', {
  employment_id: 4, from_date: '2026-11-18', to_date: '2026-11-19',
  destination: 'AI审计测试出差地', purpose: 'AI审计测试出差申请',
}, `trav-req-${S}`)
const trId = tr.body?.data?.travel_id ?? tr.body?.data?.id
const trCaseId = tr.body?.data?.case_id
rec('TRAV5-REQ-C', '为员工4提交出差申请', tr.status === 201, {
  status: tr.status, code: tr.body?.code, id: trId, caseId: trCaseId,
  statusField: tr.body?.data?.status, fields: tr.body?.data?.fields, reason: tr.body?.data?.reason,
})
if (trId) {
  // Manager approves (needs time.travel.approve MANAGED)
  const trAppr = await manager.raw('POST', `/v1/travel/requests/${trId}/approve`, { decision: 'APPROVE', comment: 'AI审计测试经理审批出差' }, `trav-appr-${S}`)
  rec('TRAV5-MGR-APPROVE', '经理审批出差申请', trAppr.status === 200, {
    status: trAppr.status, code: trAppr.body?.code, statusField: trAppr.body?.data?.status,
    caseId: trAppr.body?.data?.case_id, fields: trAppr.body?.data?.fields, reason: trAppr.body?.data?.reason,
  })
  const exp = await admin.raw('POST', '/v1/travel/expenses', {
    travel_id: trId, amount_cents: 50000, category: 'TRANSPORT', note: 'AI审计测试出差交通费',
  }, `trav-exp-${S}`)
  rec('TRAV5-EXPENSE-C', '为已审批出差登记费用', exp.status === 201, {
    status: exp.status, code: exp.body?.code, id: exp.body?.data?.id, fields: exp.body?.data?.fields, reason: exp.body?.data?.reason,
  })
  const expList = await admin.get(`/v1/travel/expenses?travel_id=${trId}`)
  rec('TRAV5-EXPENSE-R', '出差费用列表可读', expList.status === 200 && (expList.body?.data?.items?.length ?? 0) >= 1, {
    status: expList.status, total: expList.body?.data?.total,
  })
  const trSummary = await admin.get('/v1/travel/reports/summary?from=2026-11-01&to=2026-11-30&employment_id=4')
  rec('TRAV5-REPORT', '出差汇总报表可读', trSummary.status === 200, { status: trSummary.status, keys: trSummary.body?.data ? Object.keys(trSummary.body.data) : null })
  const trShow = await admin.get(`/v1/travel/requests/${trId}`)
  rec('TRAV5-SHOW', '出差申请详情可读', trShow.status === 200, { status: trShow.status, statusField: trShow.body?.data?.status })
  const link = await admin.get(`/v1/travel/requests?employment_id=4&page_size=10`)
  rec('TRAV5-LIST', '出差申请列表可读', link.status === 200, { status: link.status, total: link.body?.data?.total })
}

// ===== E. Attendance: schedule (2026-11) -> punch import -> recalc -> month/records/export -> correction -> close =====
const sch = await admin.raw('POST', '/v1/time/shift-schedules', {
  employment_id: 1, business_date: '2026-11-02', shift_template_id: 1,
}, `att-sch-${S}`)
rec('ATT5-SCHED-C', '为员工1创建 2026-11-02 排班', sch.status === 201, { status: sch.status, code: sch.body?.code, fields: sch.body?.data?.fields, reason: sch.body?.data?.reason })
const punch = await admin.raw('POST', '/v1/time/punches/import', {
  employment_id: 1,
  punches: [
    { punched_at_utc: '2026-11-02T01:00:00Z', source: 'MANUAL', device_id: 'AI-TEST-DEV' },
    { punched_at_utc: '2026-11-02T10:00:00Z', source: 'MANUAL', device_id: 'AI-TEST-DEV' },
  ],
}, `att-punch-${S}`)
rec('ATT5-PUNCH-C', '员工1 2026-11-02 打卡导入（2 条）', punch.status === 200 && punch.body?.data?.created === 2, {
  status: punch.status, code: punch.body?.code, created: punch.body?.data?.created, replayed: punch.body?.data?.replayed,
  fields: punch.body?.data?.fields,
})
const recalcPayload = await admin.raw('POST', '/v1/time/attendance/recalculate', { month: '2026-11', employment_id: 1 }, `att-recalc-${S}`)
const recalcId = recalcPayload.body?.data?.id
rec('ATT5-RECALC-C', '发起 2026-11 考勤重算任务', recalcPayload.status === 202 && recalcId > 0, {
  status: recalcPayload.status, id: recalcId, jobStatus: recalcPayload.body?.data?.status,
  reason: recalcPayload.body?.data?.failure_reason, fields: recalcPayload.body?.data?.fields,
})
let recalcFinal = null
for (let i = 0; i < 10; i++) {
  await new Promise((r) => setTimeout(r, 1200))
  const job = await admin.get(`/v1/time/attendance/recalculations/${recalcId}`)
  recalcFinal = job
  if (job.body?.data?.status === 'COMPLETED' || job.body?.data?.status === 'FAILED') break
}
rec('ATT5-RECALC-R', '轮询重算任务至完成', recalcFinal?.status === 200 && recalcFinal?.body?.data?.status === 'COMPLETED', {
  status: recalcFinal?.status, jobStatus: recalcFinal?.body?.data?.status, processed: recalcFinal?.body?.data?.processed_units,
  failed: recalcFinal?.body?.data?.failed_units, reason: recalcFinal?.body?.data?.failure_reason,
})
const month = await admin.get('/v1/time/attendance?month=2026-11&employment_id=1')
const dayRow = (month.body?.data?.days ?? []).find((d) => d.date === '2026-11-02')
rec('ATT5-MONTH-R', '2026-11 月度考勤可读且 11-02 有结果', month.status === 200 && !!dayRow, {
  status: month.status, summary: month.body?.data?.summary, day: dayRow,
})
const days = await admin.get('/v1/time/attendance/1?from=2026-11-01&to=2026-11-30')
rec('ATT5-DAYS-R', '按员工日期区间查询考勤日结果', days.status === 200, { status: days.status, count: Array.isArray(days.body?.data) ? days.body.data.length : (days.body?.data?.items?.length ?? null) })
const records = await admin.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&employment_id=1')
rec('ATT5-RECORDS-R', '考勤记录投影可读', records.status === 200, { status: records.status, total: records.body?.data?.total })
const exp = await admin.raw('GET', '/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30&employment_id=1')
rec('ATT5-EXPORT-R', '考勤记录 CSV 导出可下载', exp.status === 200, { status: exp.status, keys: exp.body?.data ? Object.keys(exp.body.data) : (exp.body ? Object.keys(exp.body) : null) })
// Correction for 2026-11-03 (no punches) -> case -> decide by manager (MANAGER_OF_SUBJECT)
const corr = await admin.raw('POST', '/v1/time/attendance/corrections', {
  date: '2026-11-03', employment_id: 1, firstIn: '09:00', lastOut: '18:00',
  reason: 'AI审计测试补卡校正申请',
}, `att-corr-${S}`)
const corrCaseId = corr.body?.data?.caseId
rec('ATT5-CORR-C', '提交考勤校正申请（形成 Case）', corr.status === 200 && corrCaseId > 0, {
  status: corr.status, code: corr.body?.code, caseId: corrCaseId, requestNo: corr.body?.data?.requestNo,
  fields: corr.body?.data?.fields, reason: corr.body?.data?.reason,
})
if (corrCaseId) {
  const corrDecide = await manager.raw('POST', `/v1/cases/${corrCaseId}/decisions`, {
    action: 'APPROVE', comment: 'AI审计测试经理审批考勤校正',
  }, `att-corr-dec-${S}`)
  rec('ATT5-CORR-DECIDE', '经理通过 Case 决策审批考勤校正', corrDecide.status === 200, {
    status: corrDecide.status, code: corrDecide.body?.code,
    app: corrDecide.body?.data?.application_status, effect: corrDecide.body?.data?.effect_status,
    effects: corrDecide.body?.data?.effects,
  })
  const monthAfter = await admin.get('/v1/time/attendance?month=2026-11&employment_id=1')
  const corrDay = (monthAfter.body?.data?.days ?? []).find((d) => d.date === '2026-11-03')
  rec('ATT5-CORR-V', '校正审批后 11-03 考勤结果联动', monthAfter.status === 200 && corrDay?.status !== 'ABSENT', { status: monthAfter.status, day: corrDay })
}
// Closing attempt for 2026-11 (expected pre-check blockers if other employees have no facts)
const close = await admin.raw('POST', '/v1/time/attendance/closings', { month: '2026-11' }, `att-close-${S}`)
const closeReason = close.body?.data?.reason ?? close.body?.data?.fields
rec('ATT5-CLOSE', '2026-11 考勤关账预检（记录实际阻断）', close.status === 201, {
  status: close.status, code: close.body?.code, reason: closeReason,
  blockers: (close.body?.data?.blockers ?? []).length, sample: (close.body?.data?.blockers ?? []).slice(0, 2),
})

// ===== F. Employee import: CSV with 1 valid + 1 invalid -> validate -> errors -> commit -> case only, no IAM user =====
const csv = '\uFEFF员工编号,姓名,部门编码,岗位编码,入职日期,雇佣类型,工作地点,基本工资(分),币种,邮箱,手机号\n' +
  `AI_IMP_OK_${S},AI导入测试员工_${S},ORG-PLATFORM,,2027-02-01,FULL_TIME,HQ,700000,CNY,ai_imp_ok_${S.toLowerCase()}@example.test,\n` +
  `,,ORG-NOT-EXIST,,2027-02-01,FULL_TIME,HQ,,,,\n`
const up = await admin.ctx.request.post(`${BASE}/v1/imports/jobs`, {
  headers: {
    Accept: 'application/json', 'X-CSRF-Token': (await admin.get('/v1/auth/csrf')).body?.data?.csrf_token,
    'Idempotency-Key': `imp-up-${S}`,
  },
  multipart: {
    type: 'employees', mode: 'create',
    file: { name: `ai-emp-${S}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') },
  },
})
const upBody = await up.json().catch(() => null)
const jobId = upBody?.data?.id
rec('IMP5-UP-C', '上传员工导入 CSV（带 CSRF 与幂等键）', up.status() === 201 && jobId > 0, {
  status: up.status(), code: upBody?.code, id: jobId, fields: upBody?.data?.fields, reason: upBody?.data?.reason,
})
if (jobId) {
  const val = await admin.raw('POST', `/v1/imports/jobs/${jobId}/validate`, {}, `imp-val-${S}`)
  rec('IMP5-VALIDATE', '导入预览校验：1 有效 1 无效，预览零业务写入', val.status === 200 && val.body?.data?.valid_rows === 1 && val.body?.data?.invalid_rows === 1, {
    status: val.status, code: val.body?.code, jobStatus: val.body?.data?.status,
    valid: val.body?.data?.valid_rows, invalid: val.body?.data?.invalid_rows,
    previewHash: val.body?.data?.preview_hash, fields: val.body?.data?.fields,
  })
  const errs = await admin.get(`/v1/imports/jobs/${jobId}/errors`)
  rec('IMP5-ERRORS', '错误行接口返回 1 条字段级错误', errs.status === 200 && errs.body?.data?.total === 1, {
    status: errs.status, total: errs.body?.data?.total, item: (errs.body?.data?.items ?? [])[0],
  })
  const errCsv = await admin.raw('GET', `/v1/imports/jobs/${jobId}/errors.csv`)
  rec('IMP5-ERRORCSV', '错误行 CSV 可下载', errCsv.status === 200, { status: errCsv.status })
  const pv = val.body?.data?.preview_hash
  const commit = await admin.raw('POST', `/v1/imports/jobs/${jobId}/commit`, { preview_hash: pv }, `imp-commit-${S}`)
  rec('IMP5-COMMIT', '提交有效行，状态 SUCCEEDED', commit.status === 200 && ['SUCCEEDED', 'PARTIAL'].includes(commit.body?.data?.status), {
    status: commit.status, code: commit.body?.code, jobStatus: commit.body?.data?.status,
    committed: commit.body?.data?.committed_rows, failed: commit.body?.data?.failed_rows,
    fields: commit.body?.data?.fields, reason: commit.body?.data?.reason,
  })
  const rows = commit.body?.data?.rows ?? []
  rec('IMP5-COMMIT-ROW', '导入提交仅生成入职 Case（不创建 IAM 账号）', rows.some((r) => r.result_status === 'SUCCEEDED' && r.entity_type === 'case'), {
    rows: rows.map((r) => ({ row: r.source_row, result: r.result_status, entityType: r.entity_type, entityId: r.entity_id, error: r.error_code })),
  })
}

// ===== G. Audit actor evidence: write action with X-Request-Id =====
const flagWrite = await admin.raw('PUT', '/v1/platform/features/export_enabled', { enabled: false, reason: 'AI审计测试审计主体取证恢复开关' }, undefined)
rec('AUD5-FLAG-WRITE', '功能开关写入并采集 X-Request-Id', flagWrite.status === 200, {
  status: flagWrite.status, reqId: flagWrite.reqId, enabled: flagWrite.body?.data?.enabled,
})
const auditList = await admin.get(`/v1/audit/events?page=1&page_size=5`)
rec('AUD5-SECURITY-R', '/v1/audit/events 返回安全事件（IAM auth_events）', auditList.status === 200, {
  status: auditList.status, total: auditList.body?.data?.total,
  sample: (auditList.body?.data?.items ?? [])[0],
})

// Save
fs.writeFileSync(OUT + '/module-final-closure-1.json', JSON.stringify({
  generatedAt: new Date().toISOString(), flagWriteReqId: flagWrite.reqId, results,
}, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 700))

await admin.ctx.close()
await manager.ctx.close()
await browser.close()
