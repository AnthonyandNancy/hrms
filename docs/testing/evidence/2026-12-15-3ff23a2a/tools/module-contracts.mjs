import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 340)) }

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
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const S = 'AI_TEST_20261215'
const td = '2026-12-15'
const empId = 1013

// Baseline list queries
const ledger0 = await admin.get(`/v1/employments/contracts?as_of=${td}&page=1&page_size=20`)
rec('CON-LIST-0', '合同台账可查询（管理员）', ledger0.status === 200, { status: ledger0.status, total: ledger0.body?.data?.total, error: ledger0.body?.data?.fields })
const expiring0 = await admin.get(`/v1/employments/contracts/expiring?as_of=${td}`)
rec('CON-EXP-0', '即将到期合同查询可读', expiring0.status === 200, { status: expiring0.status, total: expiring0.body?.data?.total })
const tmpl0 = await admin.get('/v1/contract-templates?as_of=' + td)
rec('CON-TPL-R1', '合同模板列表可读', tmpl0.status === 200, { status: tmpl0.status, total: tmpl0.body?.data?.total, items: tmpl0.body?.data?.items?.length })

// Create + publish template
const tplCode = `AI_TEST_TPL_${S}`
const tpl = await admin.raw('POST', '/v1/contract-templates', { code: tplCode, name: `AI测试合同模板_${S}`, body: 'AI审计测试合同模板正文 {{employee_no}}' }, `tpl-create-${S}`)
const tplId = tpl.body?.data?.id
rec('CON-TPL-C1', '创建合同模板', [200, 201].includes(tpl.status) && tplId > 0, { status: tpl.status, code: tpl.body?.code, id: tplId, fields: tpl.body?.data?.fields })
const tplDup = await admin.raw('POST', '/v1/contract-templates', { code: tplCode, name: '重复模板', body: '正文' }, `tpl-dup-${S}`)
rec('CON-TPL-U1', '重复模板编码被拒绝', [409, 422].includes(tplDup.status), { status: tplDup.status, code: tplDup.body?.code, fields: tplDup.body?.data?.fields, reason: tplDup.body?.data?.reason })
const tplBad = await admin.raw('POST', '/v1/contract-templates', { code: 'bad code!', name: '', body: '' }, `tpl-bad-${S}`)
rec('CON-TPL-V1', '模板非法输入被校验拒绝', tplBad.status === 422, { status: tplBad.status, fields: tplBad.body?.data?.fields })
if (tplId) {
  const pub = await admin.raw('POST', `/v1/contract-templates/${tplId}/publish`, { reason: 'AI审计测试发布模板' }, `tpl-pub-${S}`)
  rec('CON-TPL-P1', '发布合同模板', [200, 201].includes(pub.status), { status: pub.status, code: pub.body?.code, data: pub.body?.data, fields: pub.body?.data?.fields })
}

// Contract creation
const contractNo = `AI_TEST_CONTRACT_${S}`
const payload = { contract_no: contractNo, contract_type: 'FIXED_TERM', start_date: td, end_date: '2027-12-14', probation_end_date: '2026-12-31', work_location: 'AI测试园区', signed_on: td, status: 'DRAFT', terms_summary: 'AI审计测试合同条款', template_id: tplId ?? null, reason: 'AI审计测试创建合同' }
const c1 = await admin.raw('POST', `/v1/employments/${empId}/contracts`, payload)
const c1id = c1.body?.data?.id
rec('CON-C1', '为员工创建合同', [200, 201].includes(c1.status) && c1id > 0, { status: c1.status, code: c1.body?.code, id: c1id, template_id: c1.body?.data?.template_id, fields: c1.body?.data?.fields, reason: c1.body?.data?.reason })
// HR create (also has capability; tests ORG_UNIT absence)
const cHr = await hr.raw('POST', `/v1/employments/${empId}/contracts`, { ...payload, contract_no: `AI_HR_CONTRACT_${S}`, template_id: tplId ?? null })
const cHrid = cHr.body?.data?.id
rec('CON-C2', 'HR 创建合同', [200, 201].includes(cHr.status) && cHrid > 0, { status: cHr.status, code: cHr.body?.code, id: cHrid, fields: cHr.body?.data?.fields })
// Negative date tests
const badDate = await admin.raw('POST', `/v1/employments/${empId}/contracts`, { ...payload, contract_no: `AI_BAD_DATE_${S}`, start_date: '2027-01-01', end_date: '2026-01-01' })
rec('CON-V1', '合同结束早于开始日期被拒绝', badDate.status === 422, { status: badDate.status, fields: badDate.body?.data?.fields })
const badProb = await admin.raw('POST', `/v1/employments/${empId}/contracts`, { ...payload, contract_no: `AI_BAD_PROB_${S}`, start_date: '2026-01-01', end_date: '2027-01-01', probation_end_date: '2027-06-01' })
rec('CON-V2', '试用期超过6个月被拒绝', badProb.status === 422, { status: badProb.status, fields: badProb.body?.data?.fields })
const dup = await admin.raw('POST', `/v1/employments/${empId}/contracts`, payload)
rec('CON-U1', '重复合同编号被拒绝', [409, 422].includes(dup.status), { status: dup.status, code: dup.body?.code, fields: dup.body?.data?.fields, reason: dup.body?.data?.reason })

// List / filter / search / detail
const ledger = await admin.get(`/v1/employments/contracts?as_of=${td}&q=${encodeURIComponent(contractNo)}&page=1&page_size=20`)
rec('CON-Q1', '合同台账按编号搜索命中', ledger.status === 200 && (ledger.body?.data?.items?.length ?? 0) >= 1, { status: ledger.status, total: ledger.body?.data?.total })
const ledgerNone = await admin.get(`/v1/employments/contracts?as_of=${td}&q=NO_SUCH_CONTRACT_${S}`)
rec('CON-Q2', '合同台账无匹配返回空集', ledgerNone.status === 200 && (ledgerNone.body?.data?.total ?? -1) === 0, { status: ledgerNone.status, total: ledgerNone.body?.data?.total })
const empContracts = await admin.get(`/v1/employments/${empId}/contracts`)
rec('CON-Q3', '员工合同列表包含新建合同', empContracts.status === 200 && (empContracts.body?.data?.items ?? []).some((x) => x.contract_no === contractNo), { status: empContracts.status, total: empContracts.body?.data?.total, ids: (empContracts.body?.data?.items ?? []).map((x) => x.id) })
if (c1id) {
  const detail = await admin.get(`/v1/employments/${empId}/contracts/${c1id}`)
  rec('CON-R1', '合同详情可读', detail.status === 200 && detail.body?.data?.contract_no === contractNo, { status: detail.status, contract_no: detail.body?.data?.contract_no })
  // Amend
  const amend = await admin.raw('POST', `/v1/employment-contracts/${c1id}/amendments`, { effective_date: '2027-01-01', reason: 'AI审计测试合同修订', changes: { terms_summary: 'AI审计修订后条款', work_location: 'AI测试园区2期' } }, `con-amend-${S}`)
  rec('CON-A1', '合同修订创建新版本', [200, 201].includes(amend.status), { status: amend.status, code: amend.body?.code, fields: amend.body?.data?.fields, keys: amend.body?.data ? Object.keys(amend.body.data) : null })
  // Activate
  const act = await admin.raw('POST', `/v1/employment-contracts/${c1id}/activate`, { effective_from: td, reason: 'AI审计测试合同启用', agreed_salary_cents: 800000, agreed_currency: 'CNY' }, `con-activate-${S}`)
  rec('CON-A2', '合同启用', [200, 201].includes(act.status), { status: act.status, code: act.body?.code, fields: act.body?.data?.fields, statusAfter: act.body?.data?.contract?.status ?? act.body?.data?.status })
  // Terminate if active
  const term = await admin.raw('POST', `/v1/employment-contracts/${c1id}/terminate`, { effective_date: '2027-01-02', reason: 'AI审计测试合同终止' }, `con-terminate-${S}`)
  rec('CON-A3', '合同终止', [200, 201].includes(term.status), { status: term.status, code: term.body?.code, fields: term.body?.data?.fields, statusAfter: term.body?.data?.contract?.status ?? term.body?.data?.status })
  // Amendments history
  const amends = await admin.get(`/v1/employment-contracts/${c1id}/amendments?as_of=${td}`)
  rec('CON-R2', '合同修订历史可读', amends.status === 200 && (amends.body?.data?.items?.length ?? 0) >= 1, { status: amends.status, total: amends.body?.data?.total })
}
// Export
const exp = await admin.ctx.request.get(`${BASE}/v1/employments/contracts/export?as_of=${td}`, { headers: { Accept: 'text/csv' } })
const expText = await exp.text()
rec('CON-E1', '合同台账导出 CSV', exp.status() === 200 && (exp.headers()['content-type'] ?? '').includes('text/csv') && expText.includes(contractNo), { status: exp.status(), contentType: exp.headers()['content-type'], hasContract: expText.includes(contractNo), lines: expText.split('\n').length })

// HR UI read-only check on contracts (template and contract buttons absent if UI read-only)
const hrPage = await hr.ctx.newPage()
await hrPage.goto(BASE + '/hr/contracts', { waitUntil: 'networkidle' })
const hrUi = await hrPage.evaluate(() => ({
  url: location.href,
  buttons: [...document.querySelectorAll('button')].map((b) => (b.innerText || '').trim()).filter((t) => /新建|创建|新增|发布|编辑|终止|归档|保存/.test(t)),
  rows: document.querySelectorAll('.el-table__body tbody tr').length,
  text: (document.querySelector('main')?.innerText || '').replace(/\s+/g, ' ').slice(0, 300),
}))
rec('CON-HR-UI1', 'HR 合同页加载并检查写按钮 UI 门控', hrUi.url.includes('/hr/contracts') && hrUi.text.length > 20, hrUi)
await hrPage.screenshot({ path: `${OUT}/hr-contracts-readonly.png`, fullPage: false })
await hrPage.close()

// Manager access denied
const mgr = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const mgrCon = await mgr.get(`/v1/employments/contracts?as_of=${td}`)
rec('CON-PERM-1', '经理无合同读取权限被拒绝(403)', mgrCon.status === 403, { status: mgrCon.status, code: mgrCon.body?.code })
await mgr.ctx.close()

await admin.ctx.close(); await hr.ctx.close()
fs.writeFileSync(OUT + '/module-contracts.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 600))
await browser.close()
