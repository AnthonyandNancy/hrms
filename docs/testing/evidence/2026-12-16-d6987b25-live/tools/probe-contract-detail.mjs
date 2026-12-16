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
async function raw(s, method, url, data) {
  const headers = { Accept: 'application/json', 'X-CSRF-Token': s.csrf, 'Idempotency-Key': `probe-${Date.now()}-${Math.random().toString(16).slice(2)}` }
  if (data !== undefined) headers['Content-Type'] = 'application/json'
  const r = await s.ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
  let body = null; try { body = await r.json() } catch {}
  return { status: r.status(), body }
}
for (const [name, s] of [['admin', adm], ['hr', hr]]) {
  for (const [label, method, url, data] of [
    ['GET contract detail', 'GET', '/v1/employments/2/contracts/3?as_of=2026-12-16', undefined],
    ['GET amendments', 'GET', '/v1/employment-contracts/3/amendments', undefined],
    ['GET ledger', 'GET', '/v1/employments/contracts?as_of=2026-12-16&employment_id=2', undefined],
    ['POST terminate', 'POST', '/v1/employment-contracts/3/terminate', { effective_date: '2027-06-30', reason: 'AI测试终止探测' }],
  ]) {
    const r = await raw(s, method, url, data)
    console.log(name, label, r.status, JSON.stringify(r.body?.code ?? r.body?.data?.reason ?? r.body?.data?.contract?.status ?? r.body?.message).slice(0, 200))
  }
}
// inspect v1/me for admin employment_id / roles
for (const [name, s] of [['admin', adm], ['hr', hr]]) {
  const me = await (await s.ctx.request.get(BASE + '/v1/me', { headers: { Accept: 'application/json' } })).json()
  console.log('ME', name, JSON.stringify({ id: me.data?.id, employment_id: me.data?.employment_id, roles: me.data?.roles, auth_version: me.data?.auth_version }))
}
await browser.close()
