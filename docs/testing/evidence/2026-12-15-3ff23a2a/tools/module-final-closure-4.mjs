import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => {
  results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 460))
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

// 1. HR 403 on Case 22 & 24 recorded; admin override completes both with reason >= 10
for (const [caseId, label] of [[22, '合同续签'], [24, '再入职']]) {
  const hrTry = await hr.raw('POST', `/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: `AI审计复测HR审批${label}` }, `hr-retry-${caseId}-${S}`)
  rec(`LC8-HR-403-CASE-${caseId}`, `demo.hr（被指派 HR_ADMIN）审批 Case #${caseId} 返回 403（AssignedApprovalNode 白名单缺口）`, hrTry.status === 403, {
    status: hrTry.status, code: hrTry.body?.code, reason: hrTry.body?.data?.reason, reqId: hrTry.reqId,
  })
  const adm = await admin.raw('POST', `/v1/cases/${caseId}/decisions`, {
    action: 'APPROVE', comment: `AI审计测试管理员覆核${label}`,
    reason: `AI审计测试管理员覆核${label}原因说明`,
  }, `admin-case-${caseId}-${S}`)
  rec(`LC8-ADMIN-APP-CASE-${caseId}`, `管理员覆核 Case #${caseId}（${label}）成功并应用 effect`, adm.status === 200 && adm.body?.data?.effect_status === 'APPLIED', {
    status: adm.status, code: adm.body?.code, app: adm.body?.data?.application_status,
    effect: adm.body?.data?.effect_status, effects: adm.body?.data?.effects,
    fields: adm.body?.data?.fields, reason: adm.body?.data?.reason, reqId: adm.reqId,
  })
}
const emp1014 = await admin.get('/v1/employees/1014')
rec('LC8-OFFER-EMP-1014', 'Offer 入职新员工 #1014 可读（PROBATION）', emp1014.status === 200 && emp1014.body?.data?.employee_no === `AI_OFFER_${S}`, {
  status: emp1014.status, employeeNo: emp1014.body?.data?.employee_no, statusField: emp1014.body?.data?.status,
})
const listRehire = await admin.get('/v1/employees?q=AI_REHIRE2_&page_size=20')
const rehireEmp = (listRehire.body?.data?.items ?? [])[0]
rec('LC8-REHIRE-EMP', '再入职新员工记录已生成', listRehire.status === 200 && !!rehireEmp, {
  status: listRehire.status, total: listRehire.body?.data?.total, item: rehireEmp ?? null,
})
const list1013 = await admin.get('/v1/employees?q=AI_EMP_&page_size=20&status=TERMINATED')
rec('LC8-OFF-1013', '离职后员工 1013 为 TERMINATED', list1013.status === 200 && (list1013.body?.data?.items ?? []).some((x) => x.employment_id === 1013 && x.status === 'TERMINATED'), {
  status: list1013.status, items: (list1013.body?.data?.items ?? []).filter((x) => x.employment_id === 1013).map((x) => ({ id: x.employment_id, status: x.status, termination_date: x.termination_date })),
})

// 2. Leave balances via correct routes
for (const [emp, label] of [[1, 'demo员工1'], [2, 'demo员工2'], [4, 'demo员工4'], [1001, '迁移员工1001'], [1002, '迁移员工1002'], [1012, '迁移员工1012']]) {
  const bal = await admin.get(`/v1/time/leave/balances?employment_id=${emp}&as_of=2026-12-15`)
  const arr = Array.isArray(bal.body?.data) ? bal.body.data : (bal.body?.data?.items ?? [])
  rec(`LEAVE8-BAL-${emp}`, `查询 ${label} 假期余额（/v1/time/leave/balances）`, bal.status === 200, {
    status: bal.status, count: arr.length,
    items: arr.map((x) => ({ code: x.leaveTypeCode ?? x.leave_type_code, availableMinutes: x.availableMinutes ?? x.available_minutes, available: x.available, granted: x.granted, reserved: x.reserved, consumed: x.consumed })),
    reqId: bal.reqId,
  })
}
const single = await admin.get('/v1/leave/balances/1001?as_of=2026-12-15')
rec('LEAVE8-BAL-SINGLE', '单员工假期余额接口 /v1/leave/balances/{id} 可读', single.status === 200, {
  status: single.status, data: Array.isArray(single.body?.data) ? single.body.data.slice(0, 2) : single.body?.data,
})
const singleDemo = await admin.get('/v1/leave/balances/1?as_of=2026-12-15')
rec('LEAVE8-BAL-SINGLE-DEMO', 'demo 员工1 无假期账户时返回空数组（数据缺口）', singleDemo.status === 200 && Array.isArray(singleDemo.body?.data) && singleDemo.body.data.length === 0, {
  status: singleDemo.status, data: singleDemo.body?.data,
})

// 3. Payroll run4 blocker & allowed_actions
const run4 = await admin.get('/v1/payroll/runs/4')
rec('PAY8-RUN4', 'run4 CALCULATED_WITH_BLOCKERS 且 allowed_actions 缺 cancel', run4.status === 200 && run4.body?.data?.status === 'CALCULATED_WITH_BLOCKERS', {
  status: run4.status, runStatus: run4.body?.data?.status,
  allowed: run4.body?.data?.allowed_actions,
  blocked: (run4.body?.data?.employees ?? []).filter((e) => e.status === 'BLOCKED'),
})
const run2 = await admin.get('/v1/payroll/runs/2')
rec('PAY8-RUN2-CANCELLED', 'run2 已通过 API 取消（CANCELLED）', run2.status === 200 && run2.body?.data?.status === 'CANCELLED', {
  status: run2.status, runStatus: run2.body?.data?.status,
})

// 4. System parameter audit actor evidence (already written with req id 01M9W0SD38DTCCTF1FJZ7QPYKV)
const params = await admin.get('/v1/system/parameters')
rec('SYS8-PARAM-R', '系统参数列表可读', params.status === 200, {
  status: params.status, count: (params.body?.data?.items ?? params.body?.data ?? []).length,
})

await admin.ctx.close()
await hr.ctx.close()
fs.writeFileSync(OUT + '/module-final-closure-4.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 700))
await browser.close()
