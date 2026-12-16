import pkg from './imports.cjs'
const { chromium } = pkg
const BASE = 'http://localhost:5180'
const browser = await chromium.launch({ headless: true })
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  const j = await r.json()
  const csrf = j.data?.csrf_token
  return { ctx, csrf, u }
}
const adm = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
for (const s of [adm, hr]) {
  const perms = await (await s.ctx.request.get(BASE + '/v1/me/permissions', { headers: { Accept: 'application/json' } })).json()
  const grants = (perms.data?.grants ?? []).filter((g) => String(g.capability).startsWith('people.contract') || g.capability === '*')
  console.log('=== GRANTS', s.u, JSON.stringify(grants).slice(0, 900))
  const r = await s.ctx.request.fetch(BASE + '/v1/employment-contracts/1/terminate', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf, 'Idempotency-Key': `term-${s.u}-${Date.now()}-${Math.random().toString(16).slice(2)}` },
    data: JSON.stringify({ effective_date: '2027-06-30', reason: 'AI测试合同终止探针' }),
  })
  const body = await r.text()
  console.log('=== TERMINATE', s.u, r.status(), body.slice(0, 400))
}
await browser.close()
