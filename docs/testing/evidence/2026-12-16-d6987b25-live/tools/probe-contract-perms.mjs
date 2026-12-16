import pkg from './imports.cjs'
const { chromium } = pkg
const BASE = 'http://localhost:5180'
const browser = await chromium.launch({ headless: true })
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  const j = await r.json()
  return { ctx, csrf: j.data?.csrf_token, u }
}
const adm = await login('demo.admin', process.env.ADMIN_PASSWORD)
const perms = await (await adm.ctx.request.get(BASE + '/v1/me/permissions', { headers: { Accept: 'application/json' } })).json()
const terms = (perms.data?.grants ?? []).filter((g) => g.capability === 'people.contract.terminate')
console.log('ADMIN TERMINATE GRANTS', JSON.stringify(terms))
console.log('ADMIN ACTIONS includes terminate?', (perms.data?.actions ?? []).filter((a) => String(a).includes('contract')).slice(0, 20))
console.log('ADMIN PAGES includes hr-contracts?', (perms.data?.pages ?? []).map((p) => p.code ?? p.page_code).filter((p) => String(p).includes('contract')))
// check page_actions projections for contract detail
const paRaw = perms.data?.page_actions
const pa = Array.isArray(paRaw) ? paRaw.filter((a) => JSON.stringify(a).includes('contract')) : []
console.log('PAGE ACTIONS contract', JSON.stringify(pa).slice(0, 1200))
// Try DELETE soft-delete on contract 1 as admin (people.contract.delete) and GET amendments
for (const [label, method, url, data] of [
  ['GET amendments', 'GET', '/v1/employment-contracts/1/amendments', undefined],
  ['POST amend', 'POST', '/v1/employment-contracts/1/amendments', { effective_date: '2027-01-01', reason: 'AI测试权限探针', changes: { work_location: '上海' } }],
  ['DELETE contract', 'DELETE', '/v1/employment-contracts/1', { reason: 'AI测试软删权限探针' }],
]) {
  const headers = { Accept: 'application/json', 'X-CSRF-Token': adm.csrf, 'Idempotency-Key': `probe-${Date.now()}-${Math.random().toString(16).slice(2)}` }
  if (data !== undefined) headers['Content-Type'] = 'application/json'
  const r = await adm.ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
  console.log(label, r.status(), (await r.text()).slice(0, 260))
}
await browser.close()
