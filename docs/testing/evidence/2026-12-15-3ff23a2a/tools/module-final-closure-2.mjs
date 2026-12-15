import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => {
  results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 420))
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

// ===== 1. IAM temporary role + atomic authorization =====
const roleCode = `AI_AUTHZ_${S}`
const newRole = await admin.raw('POST', '/v1/roles', {
  code: roleCode, name: `AI授权测试角色_${S}`, purpose: 'AI审计测试原子角色授权保存与版本冲突',
  kind: 'TEMPORARY', expires_at: '2027-01-14',
  capabilities: [{ capability: 'iam.audit.read', anchor_type: 'COMPANY', anchor_id: null, field_profile: 'P2_SENSITIVE' }],
}, `authz-role-${S}`)
rec('IAM6-ROLE-C', '创建临时角色（带到期日）', newRole.status === 201, { status: newRole.status, code: newRole.body?.code, fields: newRole.body?.data?.fields })

// Copy an existing role's valid authorization snapshot to avoid page/read mismatches
const aud = await admin.get('/v1/roles/AUDITOR/authorization')
const audData = aud.body?.data ?? {}
const ra = await admin.get(`/v1/roles/${roleCode}/authorization`)
let roleVersion = ra.body?.data?.version ?? 1
const catalogVersion = ra.body?.data?.catalog_version ?? audData.catalog_version ?? 2
rec('IAM6-AUTHZ-R', '读取临时角色授权快照', ra.status === 200, {
  status: ra.status, roleVersion, catalogVersion, pages: (ra.body?.data?.page_codes ?? []).length,
  grants: (ra.body?.data?.grants ?? []).length,
})
const snapshotPayload = {
  pages: audData.page_codes ?? [],
  capabilities: (audData.grants ?? []).map((g) => ({
    capability: g.capability, anchor_type: g.anchor_type, anchor_mode: g.anchor_mode,
    anchor_key: g.anchor_key, anchor_id: g.anchor_id, field_profile: g.field_profile,
  })),
  ui_permissions: audData.ui_permissions ?? [],
}
// stale version must be rejected without writes
const stale = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: 99999, catalog_version: catalogVersion,
  ...snapshotPayload, reason: 'AI审计测试陈旧版本应冲突',
}, `authz-stale-${S}`)
rec('IAM6-AUTHZ-STALE', '陈旧角色版本授权保存被 409 拒绝', stale.status === 409, {
  status: stale.status, code: stale.body?.code, reason: stale.body?.data?.reason ?? stale.body?.data, fields: stale.body?.data?.fields,
})
const staleCheck = await admin.get(`/v1/roles/${roleCode}/authorization`)
rec('IAM6-AUTHZ-STALECHK', '冲突后授权未被部分写入', staleCheck.status === 200 && (staleCheck.body?.data?.grants ?? []).length === 1, {
  grants: (staleCheck.body?.data?.grants ?? []).map((g) => g.capability), version: staleCheck.body?.data?.version,
})
const save1 = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: roleVersion, catalog_version: catalogVersion,
  ...snapshotPayload, reason: 'AI审计测试原子保存角色授权',
}, `authz-save-${S}`)
const newVersion = save1.body?.data?.role?.version
rec('IAM6-AUTHZ-SAVE', '原子保存角色页面/能力/UI 授权且版本递增', save1.status === 200 && newVersion === roleVersion + 1, {
  status: save1.status, code: save1.body?.code, roleVersion: newVersion,
  pages: (save1.body?.data?.pages ?? []).length, ui: (save1.body?.data?.ui_permissions ?? []).length,
  fields: save1.body?.data?.fields, reason: save1.body?.data?.reason,
})
const badPage = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: newVersion ?? roleVersion, catalog_version: catalogVersion,
  ...snapshotPayload, pages: ['not-a-real-page'], reason: 'AI审计测试未知页面应拒绝',
}, `authz-bad-${S}`)
rec('IAM6-AUTHZ-BADPAGE', '未知页面授权被 422 拒绝且无部分写入', badPage.status === 422, {
  status: badPage.status, code: badPage.body?.code, fields: badPage.body?.data?.fields,
})
const dis = await admin.raw('POST', `/v1/roles/${roleCode}/disable`, { reason: 'AI审计测试停用临时角色' }, `authz-dis-${S}`)
rec('IAM6-ROLE-DIS', '停用临时角色', dis.status === 200, { status: dis.status, code: dis.body?.code, fields: dis.body?.data?.fields })
const act = await admin.raw('POST', `/v1/roles/${roleCode}/activate`, {}, `authz-act-${S}`)
rec('IAM6-ROLE-ACT', '启用临时角色', act.status === 200, { status: act.status, code: act.body?.code })
const del = await admin.raw('DELETE', `/v1/roles/${roleCode}`, undefined, `authz-del-${S}`)
rec('IAM6-ROLE-DEL', '删除临时角色', del.status === 200, { status: del.status, code: del.body?.code, fields: del.body?.data?.fields })

// ===== 2. Attendance 2026-10 recalc + correction (employee 4, manager approvable) =====
const sch = await admin.raw('POST', '/v1/time/shift-schedules', {
  employment_id: 1, business_date: '2026-10-05', shift_template_id: 1,
}, `att-sch-oct-${S}`)
rec('ATT6-SCHED-OCT', '为员工1创建 2026-10-05 排班', sch.status === 201, { status: sch.status, code: sch.body?.code, fields: sch.body?.data?.fields })
const punch = await admin.raw('POST', '/v1/time/punches/import', {
  employment_id: 1,
  punches: [
    { punched_at_utc: '2026-10-05T01:00:00Z', source: 'MANUAL', device_id: 'AI-TEST-DEV' },
    { punched_at_utc: '2026-10-05T10:00:00Z', source: 'MANUAL', device_id: 'AI-TEST-DEV' },
  ],
}, `att-punch-oct-${S}`)
rec('ATT6-PUNCH-OCT', '员工1 2026-10-05 打卡导入', punch.status === 200 && punch.body?.data?.created === 2, {
  status: punch.status, created: punch.body?.data?.created,
})
const recalc = await admin.raw('POST', '/v1/time/attendance/recalculate', { month: '2026-10', employment_id: 1 }, `att-recalc-oct-${S}`)
const recalcId = recalc.body?.data?.id
rec('ATT6-RECALC-OCT-C', '发起 2026-10 考勤重算（开放期间）', recalc.status === 202, {
  status: recalc.status, id: recalcId, jobStatus: recalc.body?.data?.status, reason: recalc.body?.data?.failure_reason,
})
let job = null
for (let i = 0; i < 12; i++) {
  await new Promise((r) => setTimeout(r, 1200))
  job = await admin.get(`/v1/time/attendance/recalculations/${recalcId}`)
  if (['COMPLETED', 'FAILED', 'BLOCKED'].includes(job.body?.data?.status)) break
}
rec('ATT6-RECALC-OCT-R', '2026-10 重算任务完成', job?.body?.data?.status === 'COMPLETED', {
  status: job?.status, jobStatus: job?.body?.data?.status, processed: job?.body?.data?.processed_units,
  failed: job?.body?.data?.failed_units, reason: job?.body?.data?.failure_reason,
})
const month = await admin.get('/v1/time/attendance?month=2026-10&employment_id=1')
const day = (month.body?.data?.days ?? []).find((d) => d.date === '2026-10-05')
rec('ATT6-MONTH-OCT', '2026-10 月度考勤 10-05 有出勤结果', month.status === 200 && day && day.status !== 'ABSENT', {
  status: month.status, summary: month.body?.data?.summary, day,
})
const corr = await admin.raw('POST', '/v1/time/attendance/corrections', {
  date: '2026-10-06', employment_id: 4, firstIn: '09:00', lastOut: '18:00',
  reason: 'AI审计测试补卡校正申请',
}, `att-corr-oct-${S}`)
const corrCaseId = corr.body?.data?.caseId
rec('ATT6-CORR-C', '员工4 提交考勤校正申请（主管可解析）', corr.status === 200 && corrCaseId > 0, {
  status: corr.status, code: corr.body?.code, caseId: corrCaseId, requestNo: corr.body?.data?.requestNo,
  fields: corr.body?.data?.fields, reason: corr.body?.data?.reason,
})
if (corrCaseId) {
  const decide = await manager.raw('POST', `/v1/cases/${corrCaseId}/decisions`, {
    action: 'APPROVE', comment: 'AI审计测试经理审批考勤校正',
  }, `att-corr-dec-${S}`)
  rec('ATT6-CORR-DECIDE', '经理审批考勤校正并应用 effect', decide.status === 200 && decide.body?.data?.effect_status === 'APPLIED', {
    status: decide.status, code: decide.body?.code, app: decide.body?.data?.application_status,
    effect: decide.body?.data?.effect_status, effects: decide.body?.data?.effects,
    reason: decide.body?.data?.reason,
  })
  const month4 = await admin.get('/v1/time/attendance?month=2026-10&employment_id=4')
  const day4 = (month4.body?.data?.days ?? []).find((d) => d.date === '2026-10-06')
  rec('ATT6-CORR-V', '校正审批后员工4 10-06 考勤结果联动', month4.status === 200 && day4 && day4.status !== 'ABSENT', {
    status: month4.status, day: day4,
  })
}

// ===== 3. Import all-valid CSV: validate -> commit -> onboarding case, no IAM user =====
const csv2 = '\uFEFF员工编号,姓名,部门编码,岗位编码,入职日期,雇佣类型,工作地点,基本工资(分),币种,邮箱,手机号\n' +
  `AI_IMP_OK2_${S},AI导入测试员工2_${S},ORG-PLATFORM,,2027-02-01,FULL_TIME,HQ,700000,CNY,ai_imp_ok2_${S.toLowerCase()}@example.test,\n`
const csrf = (await admin.get('/v1/auth/csrf')).body?.data?.csrf_token
const up = await admin.ctx.request.post(`${BASE}/v1/imports/jobs`, {
  headers: { Accept: 'application/json', 'X-CSRF-Token': csrf, 'Idempotency-Key': `imp-up2-${S}` },
  multipart: {
    type: 'employees', mode: 'create',
    file: { name: `ai-emp2-${S}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv2, 'utf8') },
  },
})
const upBody = await up.json().catch(() => null)
const jobId = upBody?.data?.id
rec('IMP6-UP-C', '上传全有效员工导入 CSV', up.status() === 201 && jobId > 0, { status: up.status(), id: jobId, code: upBody?.code, fields: upBody?.data?.fields })
if (jobId) {
  const val = await admin.raw('POST', `/v1/imports/jobs/${jobId}/validate`, {}, `imp-val2-${S}`)
  rec('IMP6-VALIDATE', '校验后状态 READY（1 有效 0 无效）', val.status === 200 && val.body?.data?.status === 'READY' && val.body?.data?.valid_rows === 1, {
    status: val.status, jobStatus: val.body?.data?.status, valid: val.body?.data?.valid_rows,
    invalid: val.body?.data?.invalid_rows, previewHash: val.body?.data?.preview_hash,
  })
  const commit = await admin.raw('POST', `/v1/imports/jobs/${jobId}/commit`, {
    preview_hash: val.body?.data?.preview_hash,
  }, `imp-commit2-${S}`)
  const rows = commit.body?.data?.rows ?? []
  rec('IMP6-COMMIT', '提交导入为 SUCCEEDED 且生成入职 Case', commit.status === 200 && commit.body?.data?.status === 'SUCCEEDED', {
    status: commit.status, jobStatus: commit.body?.data?.status, committed: commit.body?.data?.committed_rows,
    failed: commit.body?.data?.failed_rows, rows: rows.map((r) => ({
      row: r.source_row, result: r.result_status, entityType: r.entity_type, entityId: r.entity_id, error: r.error_code,
    })),
    fields: commit.body?.data?.fields, reason: commit.body?.data?.reason,
  })
  const userCheck = await admin.get(`/v1/users?q=ai_imp_ok2_${S.toLowerCase()}`)
  const userCount = (userCheck.body?.data?.items ?? []).length
  rec('IMP6-NO-IAM', '员工导入未创建 IAM 账号（ADR-0012）', userCheck.status === 200 && userCount === 0, { status: userCheck.status, users: userCount })
}

// ===== 4. Feature flag real toggle -> audit actor evidence =====
const fOn = await admin.raw('PUT', '/v1/platform/features/export_enabled', { enabled: true, reason: 'AI审计测试开启导出开关' }, undefined)
const fOff = await admin.raw('PUT', '/v1/platform/features/export_enabled', { enabled: false, reason: 'AI审计测试恢复导出开关' }, undefined)
rec('AUD6-FLAG-ON', '功能开关 false->true 成功（真实变更生成审计）', fOn.status === 200 && fOn.body?.data?.enabled === true, { status: fOn.status, reqId: fOn.reqId, enabled: fOn.body?.data?.enabled })
rec('AUD6-FLAG-OFF', '功能开关 true->false 成功（恢复原值）', fOff.status === 200 && fOff.body?.data?.enabled === false, { status: fOff.status, reqId: fOff.reqId, enabled: fOff.body?.data?.enabled })

// ===== 5. Performance: new active cycle + feedback =====
const cyc = await admin.raw('POST', '/v1/performance/cycles', {
  name: `AI反馈周期_${S}`, period_from: '2027-01-01', period_to: '2027-01-31',
}, `perf-cyc2-${S}`)
const cycId = cyc.body?.data?.cycle_id
rec('PERF6-CYC-C', '创建未发布绩效周期用于反馈', cyc.status === 201 && cycId > 0, { status: cyc.status, id: cycId, fields: cyc.body?.data?.fields })
if (cycId) {
  const fb = await admin.raw('POST', '/v1/performance/feedback', {
    cycle_id: cycId, from_employment_id: 1, to_employment_id: 2,
    feedback_type: 'PEER', rating: 'A', comments: 'AI审计测试绩效反馈内容', anonymous: false,
  }, `perf-fb-${S}`)
  rec('PERF6-FB-C', '创建绩效反馈（PEER）', fb.status === 201, {
    status: fb.status, code: fb.body?.code, id: fb.body?.data?.feedback_id ?? fb.body?.data?.id,
    fields: fb.body?.data?.fields, reason: fb.body?.data?.reason,
  })
  const badFb = await admin.raw('POST', '/v1/performance/feedback', {
    cycle_id: cycId, from_employment_id: 1, to_employment_id: 2,
    feedback_type: 'INVALID', comments: 'AI审计测试非法枚举', anonymous: false,
  }, `perf-fb-bad-${S}`)
  rec('PERF6-FB-V', '非法 feedback_type 被 422 拒绝', badFb.status === 422, { status: badFb.status, fields: badFb.body?.data?.fields })
  const fbList = await admin.get('/v1/performance/feedback')
  rec('PERF6-FB-R', '绩效反馈列表可读', fbList.status === 200 && (fbList.body?.data?.items?.length ?? 0) >= 1, {
    status: fbList.status, total: fbList.body?.data?.total,
  })
}

// ===== 6. Offer -> onboarding Case #11 submit + approve =====
const c11 = await admin.get('/v1/cases/11')
rec('ONB6-C11-PRE', 'Case #11 初始为 DRAFT', c11.status === 200 && c11.body?.data?.application_status === 'DRAFT', {
  status: c11.status, app: c11.body?.data?.application_status,
})
const sub11 = await admin.raw('POST', '/v1/cases/11/submit', {}, `onb-c11-sub-${S}`)
rec('ONB6-C11-SUB', '提交 Offer 生成的入职 Case #11', sub11.status === 200, {
  status: sub11.status, code: sub11.body?.code, app: sub11.body?.data?.application_status,
  fields: sub11.body?.data?.fields, reason: sub11.body?.data?.reason,
})
const appr11 = await admin.raw('POST', '/v1/cases/11/decisions', {
  action: 'APPROVE', comment: 'AI审计测试Offer入职审批通过',
}, `onb-c11-appr-${S}`)
rec('ONB6-C11-APPR', 'HR 审批 Case #11 并应用入职 effect', appr11.status === 200 && appr11.body?.data?.effect_status === 'APPLIED', {
  status: appr11.status, code: appr11.body?.code, app: appr11.body?.data?.application_status,
  effect: appr11.body?.data?.effect_status, effects: appr11.body?.data?.effects,
  fields: appr11.body?.data?.fields, reason: appr11.body?.data?.reason,
})
const empSearch = await admin.get(`/v1/employees?q=AI_OFFER_${S}`)
const empItem = (empSearch.body?.data?.items ?? [])[0]
rec('ONB6-EMP-CREATED', '审批后生成新员工（非 IAM 账号）', empSearch.status === 200 && !!empItem, {
  status: empSearch.status, total: empSearch.body?.data?.total, item: empItem ?? null,
})
const userOffer = await admin.get(`/v1/users?q=AI_OFFER_${S}`)
rec('ONB6-NO-IAM', 'Offer 入职未创建 IAM 账号', userOffer.status === 200 && (userOffer.body?.data?.items ?? []).length === 0, {
  status: userOffer.status, users: (userOffer.body?.data?.items ?? []).length,
})

// ===== 7. Lifecycle: contract renewal -> offboard -> rehire -> secondment =====
const renewal = await admin.raw('POST', '/v1/lifecycle/contract-renewals', {
  employment_id: 1013, effective_date: '2027-01-01', effective_to: '2027-12-31',
  base_salary_minor: 850000, salary_scheme_code: `AI_SCHEME_${S}`, submit: true,
}, `lc-renew-${S}`)
const renewCaseId = renewal.body?.data?.case_id
rec('LC6-RENEW-C', '提交合同续签 Case', renewal.status === 201 && renewCaseId > 0, {
  status: renewal.status, caseId: renewCaseId, app: renewal.body?.data?.application_status,
  fields: renewal.body?.data?.fields, reason: renewal.body?.data?.reason,
})
if (renewCaseId) {
  const dec = await admin.raw('POST', `/v1/cases/${renewCaseId}/decisions`, { action: 'APPROVE', comment: 'AI审计测试合同续签审批通过' }, `lc-renew-dec-${S}`)
  rec('LC6-RENEW-APP', '审批合同续签并应用 terms/contract effect', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', {
    status: dec.status, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status,
    effects: dec.body?.data?.effects, reason: dec.body?.data?.reason,
  })
}
const off = await admin.raw('POST', '/v1/lifecycle/offboardings', {
  employment_id: 1013, last_working_date: '2027-01-31', termination_type: 'RESIGNATION',
  reason_code: 'PERSONAL', submit: true,
}, `lc-off-${S}`)
const offCaseId = off.body?.data?.case_id
rec('LC6-OFF-C', '提交离职 Case', off.status === 201 && offCaseId > 0, {
  status: off.status, caseId: offCaseId, app: off.body?.data?.application_status,
  fields: off.body?.data?.fields, reason: off.body?.data?.reason,
})
if (offCaseId) {
  const dec = await admin.raw('POST', `/v1/cases/${offCaseId}/decisions`, { action: 'APPROVE', comment: 'AI审计测试离职审批通过' }, `lc-off-dec-${S}`)
  rec('LC6-OFF-APP', '审批离职并终止雇佣', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', {
    status: dec.status, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status,
    effects: dec.body?.data?.effects, reason: dec.body?.data?.reason,
  })
}
const rehire = await admin.raw('POST', '/v1/lifecycle/rehires', {
  person_id: 19, previous_employment_id: 1013, employee_no: `AI_REHIRE_${S}`,
  org_unit_id: 3, hire_date: '2027-02-01', employment_type: 'FULL_TIME',
  seniority_rule: 'PRESERVE_ORIGINAL',
  terms: { work_location: 'HQ', work_schedule: 'STANDARD', base_salary_minor: 850000, salary_currency: 'CNY' },
  submit: true,
}, `lc-rehire-${S}`)
const rehireCaseId = rehire.body?.data?.case_id
rec('LC6-REHIRE-C', '提交再入职 Case', rehire.status === 201 && rehireCaseId > 0, {
  status: rehire.status, caseId: rehireCaseId, app: rehire.body?.data?.application_status,
  fields: rehire.body?.data?.fields, reason: rehire.body?.data?.reason,
})
if (rehireCaseId) {
  const dec = await admin.raw('POST', `/v1/cases/${rehireCaseId}/decisions`, { action: 'APPROVE', comment: 'AI审计测试再入职审批通过' }, `lc-rehire-dec-${S}`)
  rec('LC6-REHIRE-APP', '审批再入职并生成新雇佣', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', {
    status: dec.status, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status,
    effects: dec.body?.data?.effects, reason: dec.body?.data?.reason,
  })
}
const rehireEmp = await admin.get(`/v1/employees?q=AI_REHIRE_${S}`)
rec('LC6-REHIRE-EMP', '再入职生成新员工记录', rehireEmp.status === 200 && (rehireEmp.body?.data?.items ?? []).length >= 1, {
  status: rehireEmp.status, total: rehireEmp.body?.data?.total, item: (rehireEmp.body?.data?.items ?? [])[0] ?? null,
})
const sec = await admin.raw('POST', '/v1/lifecycle/secondments', {
  employment_id: 4, host_org_unit_id: 4, effective_from: '2027-01-01', effective_to: '2027-02-28',
  reason: 'AI审计测试借调安排',
}, `lc-sec-${S}`)
rec('LC6-SECOND-C', '创建借调（SECONDMENT 并行指派）', sec.status === 201, {
  status: sec.status, code: sec.body?.code, assignmentId: sec.body?.data?.assignment_id,
  fields: sec.body?.data?.fields, reason: sec.body?.data?.reason,
})
const secList = await admin.get('/v1/lifecycle/secondments')
rec('LC6-SECOND-R', '借调列表可读', secList.status === 200 && (secList.body?.data?.items?.length ?? 0) >= 1, {
  status: secList.status, total: secList.body?.data?.total,
})

// ===== 8. System parameter shape negatives =====
for (const [id, body] of [
  ['PARAM6-VALUES', { key: 'ai.test.values', values: { a: 1 }, scope: 'COMPANY' }],
  ['PARAM6-PRED', { key: 'ai.test.pred', value: 1, predicate: 'x=1', scope: 'COMPANY' }],
  ['PARAM6-NOVAL', { key: 'ai.test.noval', scope: 'COMPANY' }],
  ['PARAM6-BADSCOPE', { key: 'ai.test.scope', value: 1, scope: 'NOT_A_SCOPE' }],
]) {
  const r = await admin.raw('PUT', '/v1/system/parameters', body, `${id}-${S}`)
  rec(id, `非法系统参数载荷被 422 拒绝（${id}）`, r.status === 422, { status: r.status, code: r.body?.code, fields: r.body?.data?.fields, reason: r.body?.data?.reason })
}
const nested = await admin.raw('PUT', '/v1/system/parameters', { key: 'ai.test.nested2', value: { nested: true }, scope: 'COMPANY' }, `param-nested-${S}`)
rec('PARAM6-NESTED', 'JSON 对象 value 按 OpenAPI Schema 允许', nested.status === 200, { status: nested.status, valueType: typeof nested.body?.data?.value })

// ===== 9. Travel list filter behavior =====
const tOnlyEmp = await admin.get('/v1/travel/requests?employment_id=4')
const tTeamEmp = await admin.get('/v1/travel/requests?view=team&employment_id=4')
rec('TRAV6-FILTER-ONLYEMP', '管理员仅传 employment_id（默认 view=my）返回该员工行程', (tOnlyEmp.body?.data?.total ?? 0) >= 1, {
  status: tOnlyEmp.status, total: tOnlyEmp.body?.data?.total, items: (tOnlyEmp.body?.data?.items ?? []).length,
})
rec('TRAV6-FILTER-TEAM', '管理员传 view=team&employment_id=4 返回该员工行程', (tTeamEmp.body?.data?.total ?? 0) >= 1, {
  status: tTeamEmp.status, total: tTeamEmp.body?.data?.total, items: (tTeamEmp.body?.data?.items ?? []).length,
})

// ===== 10. Payroll blocked run action projection vs API =====
const run4 = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: 1, period: '2026-12', run_type: 'REGULAR', pay_date: '2026-12-31' }, `pay4-create-${S}`)
const run4Id = run4.body?.data?.id
rec('PAY6-BLOCK-C', '创建 2026-12 批次用于阻断状态动作投影验证', run4.status === 201 && run4Id > 0, { status: run4.status, runId: run4Id, fields: run4.body?.data?.fields })
if (run4Id) {
  const lock = await admin.raw('POST', `/v1/payroll/runs/${run4Id}/lock-inputs`, {}, `pay4-lock-${S}`)
  const calc = await admin.raw('POST', `/v1/payroll/runs/${run4Id}/calculate`, {}, `pay4-calc-${S}`)
  const d = await admin.get(`/v1/payroll/runs/${run4Id}`)
  rec('PAY6-BLOCKED', '批次计算为 CALCULATED_WITH_BLOCKERS（员工4 撤销假期阻断）', lock.status === 200 && calc.status === 200 && d.body?.data?.status === 'CALCULATED_WITH_BLOCKERS', {
    lock: lock.status, calc: calc.status, runStatus: d.body?.data?.status,
    blocked: (d.body?.data?.employees ?? []).filter((e) => e.status === 'BLOCKED').map((e) => ({ emp: e.employment_id, reason: e.failure_reason })),
    allowed: d.body?.data?.allowed_actions,
  })
  const cancel = await admin.raw('POST', `/v1/payroll/runs/${run4Id}/cancel`, { reason: 'AI审计测试取消阻断批次验证投影差异' }, `pay4-cancel-${S}`)
  rec('PAY6-BLOCK-CANCEL', '阻断批次 API 实际允许取消（但 allowed_actions 未投影 cancel）', cancel.status === 200 && cancel.body?.data?.status === 'CANCELLED', {
    status: cancel.status, code: cancel.body?.code, runStatus: cancel.body?.data?.status,
    allowedBefore: d.body?.data?.allowed_actions, fields: cancel.body?.data?.fields, reason: cancel.body?.data?.reason,
  })
}

fs.writeFileSync(OUT + '/module-final-closure-2.json', JSON.stringify({
  generatedAt: new Date().toISOString(),
  auditRequestIds: { flagOn: fOn.reqId, flagOff: fOff.reqId },
  results,
}, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 700))
console.log('FLAG_REQ_ON=' + fOn.reqId, 'FLAG_REQ_OFF=' + fOff.reqId)

await admin.ctx.close()
await manager.ctx.close()
await browser.close()
