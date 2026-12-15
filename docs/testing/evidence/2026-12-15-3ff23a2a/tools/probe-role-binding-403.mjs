import pkg from './imports.cjs'
const { chromium } = pkg
const BASE = 'http://localhost:5180'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
const lr = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username: 'demo.admin', password: process.env.ADMIN_PASSWORD } })
const lj = await lr.json()
if (lr.status() !== 200) { console.log('LOGIN', lr.status(), JSON.stringify(lj)); process.exit(1) }
const t = lj.data.csrf_token
console.log('LOGIN', lr.status(), 'csrf present', !!t, 'mfa_required', lj.data?.mfa_required, 'mfa_verified', lj.data?.mfa_verified, 'cookie count', (lr.headers()['set-cookie'] ?? '').split('\n').length)
const raw = async (m, u, d, k) => {
  const h = { Accept: 'application/json', 'X-CSRF-Token': t }
  if (d !== undefined) h['Content-Type'] = 'application/json'
  if (k) h['Idempotency-Key'] = k
  const r = await ctx.request.fetch(BASE + u, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined })
  let b = null; try { b = await r.json() } catch {}
  return { status: r.status(), body: b, reqId: r.headers()['x-request-id'], contentType: r.headers()['content-type'], setCookie: r.headers()['set-cookie'] }
}
const get = async (u) => { const r = await ctx.request.get(BASE + u, { headers: { Accept: 'application/json' } }); let b = null; try { b = await r.json() } catch {}; return { status: r.status(), body: b } }
const me = await get('/v1/me')
console.log('ME', me.status, JSON.stringify(me.body?.data).slice(0, 500))
const perms = await get('/v1/me/permissions')
const caps = await get('/v1/me/capabilities')
const capList = caps.body?.data?.items ?? caps.body?.data?.capabilities ?? caps.body?.data ?? []
const capCodes = Array.isArray(capList) ? capList.map((x) => typeof x === 'string' ? x : (x.capability ?? x.code)) : []
console.log('CAPS has assign-roles', capCodes.includes('iam.user.assign-roles'), 'role.authorize', capCodes.includes('iam.role.authorize'), 'total', capCodes.length)
const rb = await get('/v1/users/9/role-bindings')
console.log('RB9', rb.status, JSON.stringify(rb.body?.data ?? rb.body).slice(0, 900))
const exp = rb.body?.data?.expected_version ?? 1
const cat = rb.body?.data?.catalog_version ?? 2
const put = await raw('PUT', '/v1/users/9/role-bindings', {
  expected_version: exp, catalog_version: cat,
  bindings: [{ role_code: 'PAYROLL_APPROVER', valid_from: '2026-11-01', valid_to: '2027-12-31' }],
  reason: 'AI审计测试绑定薪资发布权限',
}, `probe-rb-${Date.now()}`)
console.log('PUT', put.status, 'reqId', put.reqId, JSON.stringify(put.body))
// Try GET bindings for self to see admin's roles
const self = await get('/v1/users/1/role-bindings')
console.log('RB1 status', self.status, 'current roles', JSON.stringify((self.body?.data?.current ?? []).map((x) => x.role_code)))
await browser.close()
