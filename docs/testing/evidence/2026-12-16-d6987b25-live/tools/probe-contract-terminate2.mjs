import pkg from './imports.cjs'
const { chromium } = pkg
const BASE = 'http://localhost:5180'
const browser = await chromium.launch({ headless: true })
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  const j = await r.json()
  return { ctx, csrf: j.data?.csrf_token, status: r.status() }
}
const adm = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
console.log('logins', adm.status, hr.status)
const stamp = Date.now()
async function raw(s, method, url, data) {
  const headers = { Accept: 'application/json', 'X-CSRF-Token': s.csrf, 'Idempotency-Key': `t-${stamp}-${Math.random().toString(16).slice(2)}` }
  if (data !== undefined) headers['Content-Type'] = 'application/json'
  const r = await s.ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
  let body = null; try { body = await r.json() } catch {}
  return { status: r.status(), body }
}
// Create two active contracts on employment 2 (no duplicate dates check? use distinct contract_no)
for (const [who, s, no] of [['admin', adm, `AI-TERM-ADM-${stamp}`], ['hr', hr, `AI-TERM-HR-${stamp}`]]) {
  const c = await raw(s, 'POST', '/v1/employments/2/contracts', { contract_no: no, contract_type: 'FIXED_TERM', start_date: '2026-12-16', end_date: '2027-12-15' })
  console.log('CREATE', who, c.status, JSON.stringify(c.body?.data?.id ?? c.body?.data?.fields ?? c.body?.data?.reason ?? c.body).slice(0, 260))
  const id = c.body?.data?.id
  if (id) {
    const term = await raw(s, 'POST', `/v1/employment-contracts/${id}/terminate`, { effective_date: '2027-06-30', reason: 'AI测试终止权限归属' })
    console.log('TERMINATE', who, 'contract', id, term.status, JSON.stringify(term.body?.data?.contract?.status ?? term.body?.data ?? term.body).slice(0, 300))
  }
}
await browser.close()
