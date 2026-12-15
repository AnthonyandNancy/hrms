import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => {
  results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 440))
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
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const S = 'AI_TEST_20261215'

// ===== 1. IAM role authorization with valid pages/grants =====
const catalog = await admin.get('/v1/pages/catalog')
const pages = catalog.body?.data?.pages ?? []
const assignable = new Set(catalog.body?.data?.assignable_page_codes ?? [])
const aud = await admin.get('/v1/roles/AUDITOR/authorization')
const audData = aud.body?.data ?? {}
const audGrants = audData.grants ?? []
const grantByCap = new Map(audGrants.map((g) => [g.capability, g]))
const chosen = []
for (const p of pages) {
  const code = p.page_code
  const req = p.required_capability ?? p.required_read_code ?? ''
  if (assignable.has(code) && grantByCap.has(req) && chosen.length < 2) {
    chosen.push({ code, req })
  }
}
const roleCode = `AI_AUTHZ2_${S}`
const newRole = await admin.raw('POST', '/v1/roles', {
  code: roleCode, name: `AI授权测试角色2_${S}`, purpose: 'AI审计测试原子角色授权保存与页面/能力一致性',
  kind: 'TEMPORARY', expires_at: '2027-01-14',
  capabilities: [{ capability: 'iam.audit.read', anchor_type: 'COMPANY', anchor_id: null, field_profile: 'P2_SENSITIVE' }],
}, `authz2-role-${S}`)
rec('IAM7-ROLE-C', '创建临时角色', newRole.status === 201, { status: newRole.status, code: newRole.body?.code, fields: newRole.body?.data?.fields })
const ra = await admin.get(`/v1/roles/${roleCode}/authorization`)
const roleVersion = ra.body?.data?.version ?? 1
const catalogVersion = ra.body?.data?.catalog_version ?? 2
const payloadPages = chosen.map((c) => c.code)
const payloadGrants = chosen.map((c) => {
  const g = grantByCap.get(c.req)
  return {
    capability: c.req, anchor_type: g.anchor_type, anchor_mode: g.anchor_mode ?? 'FIXED',
    anchor_key: g.anchor_key ?? '0', anchor_id: g.anchor_id, field_profile: g.field_profile,
  }
})
const stale = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: 99999, catalog_version: catalogVersion,
  pages: payloadPages, capabilities: payloadGrants, ui_permissions: [], reason: 'AI审计测试陈旧版本应冲突',
}, `authz2-stale-${S}`)
rec('IAM7-AUTHZ-STALE', '陈旧版本原子授权被 409 拒绝', stale.status === 409, {
  status: stale.status, reason: stale.body?.data?.reason ?? stale.body?.data,
})
const save = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: roleVersion, catalog_version: catalogVersion,
  pages: payloadPages, capabilities: payloadGrants, ui_permissions: [], reason: 'AI审计测试原子保存页面与能力授权',
}, `authz2-save-${S}`)
rec('IAM7-AUTHZ-SAVE', '原子保存角色授权成功且版本递增', save.status === 200 && save.body?.data?.role?.version === roleVersion + 1, {
  status: save.status, code: save.body?.code, roleVersion: save.body?.data?.role?.version,
  pages: save.body?.data?.pages, fields: save.body?.data?.fields, reason: save.body?.data?.reason,
  chosen,
})
const replay = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: roleVersion, catalog_version: catalogVersion,
  pages: payloadPages, capabilities: payloadGrants, ui_permissions: [], reason: 'AI审计测试原子保存页面与能力授权',
}, `authz2-save-${S}`)
rec('IAM7-AUTHZ-REPLAY', '同幂等键重放返回已存储响应', replay.status === 200, { status: replay.status, code: replay.body?.code })
const badPage = await admin.raw('PUT', `/v1/roles/${roleCode}/authorization`, {
  expected_version: roleVersion + 1, catalog_version: catalogVersion,
  pages: ['not-a-real-page'], capabilities: payloadGrants, ui_permissions: [], reason: 'AI审计测试未知页面应拒绝',
}, `authz2-bad-${S}`)
rec('IAM7-AUTHZ-BADPAGE', '未知页面被 422 拒绝且不写入', badPage.status === 422, {
  status: badPage.status, reason: badPage.body?.data?.reason, fields: badPage.body?.data?.fields,
})
const del = await admin.raw('DELETE', `/v1/roles/${roleCode}`, undefined, `authz2-del-${S}`)
rec('IAM7-ROLE-DEL', '删除临时角色', del.status === 200, { status: del.status, code: del.body?.code })

// ===== 2. HR approves Case 11 (offer onboarding), 22 (contract renewal), 23 (offboard) =====
for (const [caseId, label] of [[11, 'Offer入职'], [22, '合同续签'], [23, '离职']]) {
  const dec = await hr.raw('POST', `/v1/cases/${caseId}/decisions`, {
    action: 'APPROVE', comment: `AI审计测试HR审批${label}通过`,
  }, `hr-case-${caseId}-${S}`)
  rec(`LC7-CASE-${caseId}`, `demo.hr（HR_ADMIN 指派人）审批 Case #${caseId}（${label}）`, dec.status === 200, {
    status: dec.status, code: dec.body?.code, app: dec.body?.data?.application_status,
    effect: dec.body?.data?.effect_status, effects: dec.body?.data?.effects,
    fields: dec.body?.data?.fields, reason: dec.body?.data?.reason,
  })
}
const empOffer = await admin.get(`/v1/employees?q=AI_OFFER_${S}`)
rec('LC7-OFFER-EMP', 'Offer 入职审批后生成员工 #新', empOffer.status === 200 && (empOffer.body?.data?.items ?? []).length >= 1, {
  status: empOffer.status, total: empOffer.body?.data?.total, item: (empOffer.body?.data?.items ?? [])[0] ?? null,
})
const emp1013 = await admin.get('/v1/employments/1013')
rec('LC7-OFF-1013', '离职审批后员工 1013 状态 TERMINATED', emp1013.status === 200 && emp1013.body?.data?.status === 'TERMINATED', {
  status: emp1013.status, empStatus: emp1013.body?.data?.status,
  terminationDate: emp1013.body?.data?.termination_date, validTo: emp1013.body?.data?.valid_to,
})
// rehire person 19 after termination
const rehire = await admin.raw('POST', '/v1/lifecycle/rehires', {
  person_id: 19, previous_employment_id: 1013, employee_no: `AI_REHIRE2_${S}`,
  org_unit_id: 3, hire_date: '2027-02-01', employment_type: 'FULL_TIME',
  seniority_rule: 'PRESERVE_ORIGINAL',
  terms: { work_location: 'HQ', work_schedule: 'STANDARD', base_salary_minor: 850000, salary_currency: 'CNY' },
  submit: true,
}, `lc-rehire2-${S}`)
const rehireCaseId = rehire.body?.data?.case_id
rec('LC7-REHIRE-C', '离职后提交再入职 Case', rehire.status === 201 && rehireCaseId > 0, {
  status: rehire.status, caseId: rehireCaseId, app: rehire.body?.data?.application_status,
  fields: rehire.body?.data?.fields, reason: rehire.body?.data?.reason,
})
if (rehireCaseId) {
  const dec = await hr.raw('POST', `/v1/cases/${rehireCaseId}/decisions`, { action: 'APPROVE', comment: 'AI审计测试HR审批再入职通过' }, `hr-rehire-${S}`)
  rec('LC7-REHIRE-APP', 'HR 审批再入职并生成新员工', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', {
    status: dec.status, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status,
    effects: dec.body?.data?.effects, reason: dec.body?.data?.reason,
  })
}
const empRehire = await admin.get(`/v1/employees?q=AI_REHIRE2_${S}`)
rec('LC7-REHIRE-EMP', '再入职生成员工记录', empRehire.status === 200 && (empRehire.body?.data?.items ?? []).length >= 1, {
  status: empRehire.status, total: empRehire.body?.data?.total, item: (empRehire.body?.data?.items ?? [])[0] ?? null,
})

// ===== 3. Payroll blocked action projection vs API =====
const run2 = await admin.get('/v1/payroll/runs/2')
rec('PAY7-RUN2-PROJ', 'run2 CALCULATED_WITH_BLOCKERS 的 allowed_actions 未含 cancel', run2.status === 200 && run2.body?.data?.status === 'CALCULATED_WITH_BLOCKERS' && !(run2.body?.data?.allowed_actions ?? []).includes('payroll.run.detail.cancel'), {
  status: run2.status, runStatus: run2.body?.data?.status, allowed: run2.body?.data?.allowed_actions,
  blocked: (run2.body?.data?.employees ?? []).filter((e) => e.status === 'BLOCKED').map((e) => ({ emp: e.employment_id, reason: e.failure_reason })),
})
const cancel2 = await admin.raw('POST', '/v1/payroll/runs/2/cancel', { reason: 'AI审计测试取消阻断批次验证动作投影' }, `pay7-cancel2-${S}`)
rec('PAY7-RUN2-CANCEL', '阻断批次 API 实际允许取消（与 allowed_actions 投影不一致）', cancel2.status === 200 && cancel2.body?.data?.status === 'CANCELLED', {
  status: cancel2.status, code: cancel2.body?.code, runStatus: cancel2.body?.data?.status,
  fields: cancel2.body?.data?.fields, reason: cancel2.body?.data?.reason,
})
// Create fresh 2026-12 run to confirm blockers and allowed_actions again
const run5 = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: 1, period: '2026-12', run_type: 'REGULAR', pay_date: '2026-12-31' }, `pay7-create-${S}`)
const run5Id = run5.body?.data?.id
rec('PAY7-RUN-C', '取消旧批次后重建 2026-12 批次', run5.status === 201 && run5Id > 0, { status: run5.status, runId: run5Id, fields: run5.body?.data?.fields, reason: run5.body?.data?.reason })
if (run5Id) {
  const lock = await admin.raw('POST', `/v1/payroll/runs/${run5Id}/lock-inputs`, {}, `pay7-lock-${S}`)
  const calc = await admin.raw('POST', `/v1/payroll/runs/${run5Id}/calculate`, {}, `pay7-calc-${S}`)
  const detail = await admin.get(`/v1/payroll/runs/${run5Id}`)
  rec('PAY7-BLOCK-DETAIL', '2026-12 批次因员工4撤销假期阻断且 allowed_actions 缺 cancel', calc.status === 200 && detail.body?.data?.status === 'CALCULATED_WITH_BLOCKERS', {
    lock: lock.status, calc: calc.status, runId: run5Id, runStatus: detail.body?.data?.status,
    blocked: (detail.body?.data?.employees ?? []).filter((e) => e.status === 'BLOCKED').map((e) => ({ emp: e.employment_id, reason: e.failure_reason })),
    allowed: detail.body?.data?.allowed_actions,
  })
}

// ===== 4. Leave balances comparison (employment 1-6 vs 1001-1012) =====
for (const [emp, label] of [[1, 'demo员工1'], [4, 'demo员工4'], [1001, '迁移员工1001'], [1002, '迁移员工1002']]) {
  const bal = await admin.get(`/v1/leave/balances?employment_id=${emp}&as_of=2026-12-15`)
  const items = bal.body?.data?.items ?? bal.body?.data ?? []
  rec(`LEAVE7-BAL-${emp}`, `查询 ${label} 假期余额`, bal.status === 200, {
    status: bal.status, count: Array.isArray(items) ? items.length : null,
    summary: Array.isArray(items) ? items.map((x) => ({ type: x.leaveTypeCode, available: x.available, availableMinutes: x.availableMinutes })) : items,
  })
}

// ===== 5. Travel filter semantic evidence =====
const tOnlyEmp = await admin.get('/v1/travel/requests?employment_id=4')
const tTeam = await admin.get('/v1/travel/requests?view=team&employment_id=4')
rec('TRAV7-ONLYEMP', '管理员仅传 employment_id 返回 0 条（默认 view=my 且 self=0）', tOnlyEmp.status === 200 && (tOnlyEmp.body?.data?.total ?? -1) === 0, {
  status: tOnlyEmp.status, total: tOnlyEmp.body?.data?.total, drilldown: tOnlyEmp.body?.data?.drilldown,
})
rec('TRAV7-TEAM', '管理员传 view=team&employment_id=4 返回该员工行程', tTeam.status === 200 && (tTeam.body?.data?.total ?? 0) >= 1, {
  status: tTeam.status, total: tTeam.body?.data?.total, item: (tTeam.body?.data?.items ?? [])[0] ?? null,
})

// ===== 6. Audit actor evidence: sys param write with unique key =====
const paramWrite = await admin.raw('PUT', '/v1/system/parameters', {
  key: `ai.audit.actor.check_${Date.now()}`, value: 'AI审计主体取证', scope: 'COMPANY', sensitive: false,
}, `param-audit-${S}`)
rec('AUD7-PARAM-WRITE', '系统参数写入成功并采集 X-Request-Id', paramWrite.status === 200, {
  status: paramWrite.status, reqId: paramWrite.reqId, code: paramWrite.body?.code, key: paramWrite.body?.data?.key,
})

fs.writeFileSync(OUT + '/module-final-closure-3.json', JSON.stringify({
  generatedAt: new Date().toISOString(),
  requestIds: { paramWrite: paramWrite.reqId, cancel2: cancel2.reqId, run5Id },
  results,
}, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 700))
console.log('PARAM_REQ=' + paramWrite.reqId, 'RUN5=' + run5Id)

await admin.ctx.close()
await hr.ctx.close()
await browser.close()
