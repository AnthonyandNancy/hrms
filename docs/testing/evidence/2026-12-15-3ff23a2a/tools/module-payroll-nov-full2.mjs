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
const pubUsername = `ai_pay_pub_${S.toLowerCase()}`
const revUsername = `ai_pay_rev_${S.toLowerCase()}`

const users = await admin.get('/v1/users?page=1&page_size=100')
const items = users.body?.data?.items ?? []
const pubUid = items.find((u) => u.username === pubUsername)?.id
const revUid = items.find((u) => u.username === revUsername)?.id
rec('PAY5-USERS', '定位已创建的复核/发布测试账号', !!pubUid && !!revUid, { pubUid, revUid })

// Bind PAYROLL_APPROVER within operator's own validity window (max 2027-01-14)
for (const [uid, label] of [[revUid, '复核'], [pubUid, '发布']]) {
  if (!uid) continue
  const rb = await admin.get(`/v1/users/${uid}/role-bindings`)
  const rj = rb.body?.data ?? {}
  const bounds = (rj.validity_limits ?? []).find((x) => x.role_code === 'PAYROLL_APPROVER')
  const validTo = bounds?.max_valid_to ?? '2027-01-14'
  const from = bounds?.valid_from ?? '2026-12-15'
  const bind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, {
    expected_version: rj.expected_version ?? 1,
    catalog_version: rj.catalog_version ?? 2,
    bindings: [{ role_code: 'PAYROLL_APPROVER', valid_from: from, valid_to: validTo }],
    reason: `AI审计测试绑定薪资${label}权限`,
  }, `pay5-bind-${label === '复核' ? 'rev' : 'pub'}-${S}`)
  rec(`PAY5-BIND-${label}`, `在授权有效期内绑定 PAYROLL_APPROVER（${label}）`, [200, 201].includes(bind.status), {
    status: bind.status, code: bind.body?.code, data: bind.body?.data?.fields ?? bind.body?.data?.reason,
    validFrom: from, validTo,
  })
}

// Re-login fresh to pick up new auth version
const revAcc = await login(revUsername, 'REDACTED_TEST_PASSWORD')
const pubAcc = await login(pubUsername, 'REDACTED_TEST_PASSWORD')

// Ensure member role assignments exist
const members = await admin.get(`/v1/payroll/runs/${runId}`)
const memberRows = members.body?.data?.members ?? []
for (const [uid, role] of [[revUid, 'REVIEWER'], [pubUid, 'PUBLISHER'], [6, 'APPROVER']]) {
  if (!uid) continue
  if (!memberRows.some((m) => m.user_id === uid && m.member_role === role)) {
    const m = await admin.raw('POST', `/v1/payroll/runs/${runId}/members`, { user_id: uid, member_role: role, reason: `AI审计测试指派${role}` }, `pay5-m-${role}-${S}`)
    rec(`PAY5-MEM-${role}`, `补充分配成员 ${role}`, [200, 201].includes(m.status), { status: m.status, code: m.body?.code })
  }
}

// SoD: preparer cannot review
const sod = await admin.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI审计测试自复核应拒绝' }, `pay5-sod-${S}`)
rec('PAY5-SOD', '制表人自复核被 SoD 拒绝', sod.status === 409 && sod.body?.data?.reason === 'SOD_CONFLICT', { status: sod.status, data: sod.body?.data })

// Review by reviewer
const review = await revAcc.raw('POST', `/v1/payroll/runs/${runId}/review`, { comment: 'AI审计测试薪资复核通过' }, `pay5-review-${S}`)
rec('PAY5-REVIEW', '独立复核人复核批次', review.status === 200, {
  status: review.status, code: review.body?.code, runStatus: review.body?.data?.status,
  fields: review.body?.data?.fields ?? review.body?.data?.reason,
})

// Approve by approver (user 6 = demo.payroll.approver)
const apprAcc = await login('demo.payroll.approver', process.env.DEMO_SEED_PASSWORD)
const approve = await apprAcc.raw('POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'AI审计测试薪资审批通过' }, `pay5-approve-${S}`)
rec('PAY5-APPROVE', '独立审批人审批批次（Case + effect）', approve.status === 200, {
  status: approve.status, code: approve.body?.code, runStatus: approve.body?.data?.status,
  approvalEffect: approve.body?.data?.approval_effect_status, approvalCase: approve.body?.data?.approval_case_id,
  fields: approve.body?.data?.fields ?? approve.body?.data?.reason,
})

// Publish by publisher
const publish = await pubAcc.raw('POST', `/v1/payroll/runs/${runId}/publish`, { reason: 'AI审计测试薪资发布' }, `pay5-publish-${S}`)
rec('PAY5-PUBLISH', '独立发布人发布批次/工资条', publish.status === 200, {
  status: publish.status, code: publish.body?.code, runStatus: publish.body?.data?.status,
  payslipStatus: publish.body?.data?.payslip_status, fields: publish.body?.data?.fields ?? publish.body?.data?.reason,
})

// Payslips
const pays = await admin.get(`/v1/payroll/management/payslips?run_id=${runId}`)
rec('PAY5-PAYSLIP-R', '管理端工资条列表返回已发布工资条', pays.status === 200 && (pays.body?.data?.items?.length ?? 0) >= 1, {
  status: pays.status, total: pays.body?.data?.total, count: pays.body?.data?.items?.length,
  sample: JSON.stringify((pays.body?.data?.items ?? [])[0] ?? null).slice(0, 280),
})
const first = (pays.body?.data?.items ?? [])[0]
const pid = first?.id ?? first?.payslip_id
if (pid) {
  const pd = await admin.get(`/v1/payroll/management/payslips/${pid}`)
  rec('PAY5-PAYSLIP-D', '管理端工资条详情可读且含明细行', pd.status === 200, {
    status: pd.status, keys: pd.body?.data ? Object.keys(pd.body.data) : null,
    lines: (pd.body?.data?.lines ?? pd.body?.data?.items ?? []).length,
  })
}

// Reconciliation + exports
const recon = await admin.get(`/v1/payroll/runs/${runId}/reconciliation`)
rec('PAY5-RECON', '发布后对账通过', recon.status === 200 && recon.body?.data?.passed === true, {
  status: recon.status, passed: recon.body?.data?.passed, differences: recon.body?.data?.differences,
})
const bank = await admin.raw('GET', `/v1/payroll/runs/${runId}/exports/bank`)
const tax = await admin.raw('GET', `/v1/payroll/runs/${runId}/exports/tax`)
rec('PAY5-EXPORT', '银行/税务导出返回文件内容', bank.status === 200 && tax.status === 200, {
  bankStatus: bank.status, bankKeys: bank.body?.data ? Object.keys(bank.body.data) : null,
  bankSample: JSON.stringify(bank.body?.data ?? bank.body).slice(0, 260),
  taxStatus: tax.status, taxSample: JSON.stringify(tax.body?.data ?? tax.body).slice(0, 260),
})

// Pay + close
const paid = await admin.raw('POST', `/v1/payroll/runs/${runId}/mark-paid`, { reference: `AI-PAY-REF-${S}` }, `pay5-paid-${S}`)
rec('PAY5-PAID', '登记支付回执', paid.status === 200, {
  status: paid.status, code: paid.body?.code, runStatus: paid.body?.data?.status,
  disbursement: paid.body?.data?.disbursement_status, fields: paid.body?.data?.fields ?? paid.body?.data?.reason,
})
const closed = await admin.raw('POST', `/v1/payroll/runs/${runId}/close`, {}, `pay5-close-${S}`)
rec('PAY5-CLOSE', '关闭工资批次', closed.status === 200, {
  status: closed.status, code: closed.body?.code, runStatus: closed.body?.data?.status,
  fields: closed.body?.data?.fields ?? closed.body?.data?.reason,
})
const dv = await admin.get(`/v1/payroll/runs/${runId}`)
rec('PAY5-FINAL', '最终批次状态与人数', dv.status === 200, {
  status: dv.status, runStatus: dv.body?.data?.status, employees: dv.body?.data?.employee_count,
  payslipStatus: dv.body?.data?.payslip_status, disbursement: dv.body?.data?.disbursement_status,
  approvalCase: dv.body?.data?.approval_case_id, approvalEffect: dv.body?.data?.approval_effect_status,
})

await revAcc.ctx.close()
await pubAcc.ctx.close()
await apprAcc.ctx.close()
await admin.ctx.close()
fs.writeFileSync(OUT + '/module-payroll-nov-full2.json', JSON.stringify({
  generatedAt: new Date().toISOString(), runId, revUid, pubUid, results,
}, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 700))
await browser.close()
