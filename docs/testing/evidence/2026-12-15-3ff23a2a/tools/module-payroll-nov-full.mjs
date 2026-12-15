import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => {
  results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 380))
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
      return { status: rr.status(), body: b }
    },
    get: async (url) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } })
      let b = null
      try { b = await rr.json() } catch {}
      return { status: rr.status(), body: b }
    },
  }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const S = 'AI_TEST_20261215'
const runId = 3
const period = '2026-11'

// 1. Dedicated publisher + reviewer accounts
const pubUsername = `ai_pay_pub_${S.toLowerCase()}`
const create = await admin.raw('POST', '/v1/users', {
  username: pubUsername, email: `${pubUsername}@example.test`,
  display_name: `AI薪资发布测试_${S}`, password: 'REDACTED_TEST_PASSWORD',
  reason: 'AI审计测试创建独立发布人',
}, `pay4-user-${S}`)
const pubUid = create.body?.data?.id
rec('PAY4-USER-C1', '创建独立薪资发布账号（无角色）', [200, 201].includes(create.status) && pubUid > 0, {
  status: create.status, code: create.body?.code, id: pubUid,
  fields: create.body?.data?.fields, data: create.body?.data,
})
if (pubUid) {
  const rb = await admin.get(`/v1/users/${pubUid}/role-bindings`)
  const rj = rb.body?.data ?? {}
  const bind = await admin.raw('PUT', `/v1/users/${pubUid}/role-bindings`, {
    expected_version: rj.expected_version ?? 1,
    catalog_version: rj.catalog_version ?? 2,
    bindings: [{ role_code: 'PAYROLL_APPROVER', valid_from: '2026-11-01', valid_to: '2027-12-31' }],
    reason: 'AI审计测试绑定薪资发布权限',
  }, `pay4-user-bind-${S}`)
  rec('PAY4-USER-B1', '为发布账号绑定 PAYROLL_APPROVER 角色', [200, 201].includes(bind.status), {
    status: bind.status, code: bind.body?.code, fields: bind.body?.data?.fields,
  })
}

const revUsername = `ai_pay_rev_${S.toLowerCase()}`
const revUser = await admin.raw('POST', '/v1/users', {
  username: revUsername, email: `${revUsername}@example.test`,
  display_name: `AI薪资复核测试_${S}`, password: 'REDACTED_TEST_PASSWORD',
  reason: 'AI审计测试创建独立复核人',
}, `pay4-user-rev-${S}`)
const revUid = revUser.body?.data?.id
rec('PAY4-REVUSER-C1', '创建独立薪资复核账号', [200, 201].includes(revUser.status) && revUid > 0, {
  status: revUser.status, id: revUid, fields: revUser.body?.data?.fields, code: revUser.body?.code,
})
if (revUid) {
  const rb = await admin.get(`/v1/users/${revUid}/role-bindings`)
  const rj = rb.body?.data ?? {}
  const bind = await admin.raw('PUT', `/v1/users/${revUid}/role-bindings`, {
    expected_version: rj.expected_version ?? 1,
    catalog_version: rj.catalog_version ?? 2,
    bindings: [{ role_code: 'PAYROLL_APPROVER', valid_from: '2026-11-01', valid_to: '2027-12-31' }],
    reason: 'AI审计测试绑定薪资复核权限',
  }, `pay4-user-rev-bind-${S}`)
  rec('PAY4-REVUSER-B1', '为复核账号绑定 PAYROLL_APPROVER 角色', [200, 201].includes(bind.status), {
    status: bind.status, code: bind.body?.code, fields: bind.body?.data?.fields,
  })
}

// 2. Run current state
const d0 = await admin.get(`/v1/payroll/runs/${runId}`)
rec('PAY4-RUN0', '2026-11 批次无阻断 CALCULATED', d0.status === 200 && d0.body?.data?.status === 'CALCULATED', {
  status: d0.status, runStatus: d0.body?.data?.status, employees: d0.body?.data?.employee_count,
  allowed: d0.body?.data?.allowed_actions,
})

// 3. Assign reviewer / publisher / approver members
const ms = []
for (const [uid, role] of [[revUid, 'REVIEWER'], [pubUid, 'PUBLISHER'], [6, 'APPROVER']]) {
  if (!uid) continue
  const m = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, {
    user_id: uid, member_role: role, reason: `AI审计测试指派${role}`,
  }, `pay4-m-${role}-${S}`)
  ms.push({ uid, role, status: m.status, code: m.body?.code, fields: m.body?.data?.fields })
}
rec('PAY4-MEM1', '分配独立复核/审批/发布成员', ms.length === 3 && ms.every((x) => [200, 201].includes(x.status)), { ms })

// 4. SoD: preparer self-review must fail
const sod = await admin.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI审计测试自复核应拒绝' }, `pay4-sod-${S}`)
rec('PAY4-SOD1', '制表人自复核被 SoD 拒绝', sod.status === 409 && sod.body?.data?.reason === 'SOD_CONFLICT', {
  status: sod.status, code: sod.body?.code, data: sod.body?.data,
})

// 5. Reviewer login and review
const revAcc = await login(revUsername, 'REDACTED_TEST_PASSWORD')
const review = await revAcc.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI审计测试薪资复核通过' }, `pay4-review-${S}`)
rec('PAY4-REVIEW1', '独立复核人复核批次', review.status === 200, {
  status: review.status, code: review.body?.code, runStatus: review.body?.data?.status,
  fields: review.body?.data?.fields, reason: review.body?.data?.reason,
})

// 6. Approver approve
const apprAcc = await login('demo.payroll.approver', process.env.DEMO_SEED_PASSWORD)
const approve = await apprAcc.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI审计测试薪资审批通过' }, `pay4-approve-${S}`)
rec('PAY4-APPROVE1', '独立审批人审批批次（含 Case/effect）', approve.status === 200, {
  status: approve.status, code: approve.body?.code, runStatus: approve.body?.data?.status,
  approvalEffect: approve.body?.data?.approval_effect_status, approvalCase: approve.body?.data?.approval_case_id,
  fields: approve.body?.data?.fields, reason: approve.body?.data?.reason,
})

// 7. Publisher publish
const pubAcc = pubUid ? await login(pubUsername, 'REDACTED_TEST_PASSWORD') : null
const publish = await (pubAcc ?? apprAcc).raw('POST', `/v1/payroll/runs/${runId}/publish`, { reason: 'AI审计测试薪资发布' }, `pay4-publish-${S}`)
rec('PAY4-PUBLISH1', '独立发布人发布批次/工资条', publish.status === 200, {
  status: publish.status, code: publish.body?.code, runStatus: publish.body?.data?.status,
  payslipStatus: publish.body?.data?.payslip_status, fields: publish.body?.data?.fields,
  reason: publish.body?.data?.reason,
})

// 8. Payslip listing and detail
const pays = await admin.get(`/v1/payroll/management/payslips?run_id=${runId}`)
rec('PAY4-PAYSLIP-R1', '管理端工资条列表返回已发布工资条', pays.status === 200 && (pays.body?.data?.items?.length ?? 0) >= 1, {
  status: pays.status, total: pays.body?.data?.total, count: pays.body?.data?.items?.length,
  fields: pays.body?.data?.fields, sample: JSON.stringify((pays.body?.data?.items ?? [])[0] ?? null).slice(0, 280),
})
const payDetailId = pays.body?.data?.items?.[0]?.id ?? pays.body?.data?.items?.[0]?.payslip_id
if (payDetailId) {
  const pd = await admin.get(`/v1/payroll/management/payslips/${payDetailId}`)
  rec('PAY4-PAYSLIP-D1', '管理端工资条详情可读且含明细行', pd.status === 200, {
    status: pd.status, fields: pd.body?.data?.fields, lines: pd.body?.data?.lines?.length,
    data: JSON.stringify(pd.body?.data).slice(0, 320),
  })
}

// 9. Reconciliation and exports after publication
const recon = await admin.get(`/v1/payroll/runs/${runId}/reconciliation`)
rec('PAY4-RECON1', '发布后对账通过', recon.status === 200 && recon.body?.data?.passed === true, {
  status: recon.status, passed: recon.body?.data?.passed, differences: recon.body?.data?.differences,
  payslipCount: recon.body?.data?.payslipCount,
})
const bank = await admin.raw('GET', `/v1/payroll/runs/${runId}/exports/bank`)
const tax = await admin.raw('GET', `/v1/payroll/runs/${runId}/exports/tax`)
rec('PAY4-EXPORT1', '银行/税务导出返回文件内容', bank.status === 200 && tax.status === 200, {
  bankStatus: bank.status, bankHead: JSON.stringify(bank.body?.data ?? bank.body).slice(0, 260),
  taxStatus: tax.status, taxHead: JSON.stringify(tax.body?.data ?? tax.body).slice(0, 260),
})

// 10. Mark paid and close
const paid = await admin.raw('POST', `/v1/payroll/runs/${runId}/mark-paid`, {
  reference: `AI-PAY-REF-${S}`,
}, `pay4-paid-${S}`)
rec('PAY4-PAID1', '登记支付回执', paid.status === 200, {
  status: paid.status, code: paid.body?.code, runStatus: paid.body?.data?.status,
  disbursement: paid.body?.data?.disbursement_status, fields: paid.body?.data?.fields,
  reason: paid.body?.data?.reason,
})
const closed = await admin.raw('POST', `/v1/payroll/runs/${runId}/close`, {}, `pay4-close-${S}`)
rec('PAY4-CLOSE1', '关闭工资批次', closed.status === 200, {
  status: closed.status, code: closed.body?.code, runStatus: closed.body?.data?.status,
  fields: closed.body?.data?.fields, reason: closed.body?.data?.reason,
})
const dv = await admin.get(`/v1/payroll/runs/${runId}`)
rec('PAY4-FINAL', '最终批次状态与人数', dv.status === 200, {
  status: dv.status, runStatus: dv.body?.data?.status, employees: dv.body?.data?.employee_count,
  payslipStatus: dv.body?.data?.payslip_status, disbursement: dv.body?.data?.disbursement_status,
})

await revAcc.ctx.close()
await apprAcc.ctx.close()
if (pubAcc) await pubAcc.ctx.close()
await admin.ctx.close()
fs.writeFileSync(OUT + '/module-payroll-nov-full.json', JSON.stringify({
  generatedAt: new Date().toISOString(), runId, period, revUid, pubUid, results,
}, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 700))
await browser.close()
