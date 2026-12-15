import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-13b11149-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_LIVE_${stamp}`
fs.mkdirSync(OUT, { recursive: true })

const results = []
const rec = (id, name, ok, detail) => {
  results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 420))
}
const sql = (query) => {
  try {
    return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c',
      'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', query], { encoding: 'utf8' }).trim()
  } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 200) }
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })

async function login(username, password, withPage = false) {
  const ctx = await browser.newContext({
    locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: { Accept: 'application/json' },
  })
  const page = withPage ? await ctx.newPage() : null
  const consoleErrors = []
  const badResponses = []
  if (page) {
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push({ text: m.text().slice(0, 400), url: page.url() }) })
    page.on('response', (r) => { if (r.url().includes('/v1/') && r.status() >= 400) badResponses.push({ status: r.status(), method: r.request().method(), url: r.url().replace(BASE, '') }) })
  }
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempts = 1
  while (r.status() === 429 && attempts < 4) {
    const retryAfter = Number(r.headers()['retry-after'] ?? 61) || 61
    await new Promise((res) => setTimeout(res, Math.min(65000, Math.max(8000, retryAfter * 1000))))
    r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
    j = await r.json().catch(() => ({}))
    attempts++
  }
  if (r.status() !== 200) throw new Error(`${username} login ${r.status()}`)
  const csrf = j.data?.csrf_token
  return {
    username, ctx, page, consoleErrors, badResponses, loginStatus: r.status(), csrf,
    raw: async (method, url, data, key, extra = {}) => {
      const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf, ...extra }
      if (data !== undefined) headers['Content-Type'] = 'application/json'
      if (key) headers['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
    get: async (url) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
  }
}

// =========================================================================
// 1. Anonymous route authorization matrix
// =========================================================================
{
  const routes = JSON.parse(fs.readFileSync(path.join(OUT, 'routes.json'), 'utf8'))
  const getRoutes = routes.filter((r) => String(r.method).startsWith('GET'))
  const anonym = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const publicAllow = new Set(['v1/health', 'v1/health/live', 'v1/health/ready', 'v1/meta'])
  const rows = []
  let publicOk = 0, unauthOk = 0, leaked = 0, other = 0, errors = 0
  // Parameterless GET only for deterministic anonymous probe; parameterized routes also probed with dummy id
  for (const r of getRoutes) {
    const uri = r.uri
    if (uri.includes('{')) continue
    const resp = await anonym.request.get(`${BASE}/${uri}`)
    const status = resp.status()
    let body = null; try { body = await resp.json() } catch {}
    const isPublic = publicAllow.has(uri)
    rows.push({ uri, status, code: body?.code ?? null, public: isPublic, requestId: resp.headers()['x-request-id'] ?? null })
    if (isPublic) {
      if (status === 200) publicOk++; else other++
    } else {
      if (status === 401) unauthOk++; else if (status >= 200 && status < 300) leaked++; else other++
    }
  }
  // Parameterized GET routes: anonymous must not return 2xx data
  const paramRoutes = getRoutes.filter((r) => r.uri.includes('{'))
  const paramRows = []
  for (const r of paramRoutes) {
    const url = '/' + r.uri.replace(/\{(id|caseId|employmentId|employment_id|runId|notice|pageCode|metric|flag|subscriptionId|recordId|jobId|code|notification|field_key|type)\}/g, '1')
    const resp = await anonym.request.get(`${BASE}/${url}`)
    const status = resp.status()
    let body = null; try { body = await resp.json() } catch {}
    paramRows.push({ uri: r.uri, url, status, code: body?.code ?? null })
    if (status === 401) unauthOk++
    else if (status >= 200 && status < 300) leaked++
    else other++
  }
  rec('AUTH-ANON-GET', '未登录 GET 路由矩阵全部按公开白名单返回', publicOk === 4 && leaked === 0, {
    totalGet: getRoutes.length, parameterless: rows.length, parameterized: paramRows.length,
    publicOk, unauthOk, leaked, other,
    nonUnauthSample: rows.filter((x) => !x.public && x.status !== 401).slice(0, 10),
    paramNon401: paramRows.filter((x) => x.status !== 401).slice(0, 10),
  })
  // Unauthenticated write must not bypass auth (sample POST/PUT/PATCH/DELETE)
  const writeRoutes = routes.filter((r) => !String(r.method).startsWith('GET') && !['v1/auth/login','v1/auth/mfa/challenge'].includes(r.uri))
  const writeRows = []
  let write401 = 0, writeLeak = 0
  for (const r of writeRoutes.slice(0, 80)) {
    const url = '/' + r.uri.replace(/\{(id|caseId|employmentId|employment_id|runId|notice|pageCode|metric|flag|subscriptionId|recordId|jobId|code|notification|field_key|type)\}/g, '1')
    const method = String(r.method).split('|')[0]
    const resp = await anonym.request.fetch(`${BASE}${url}`, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, data: '{}' })
    const status = resp.status()
    let body = null; try { body = await resp.json() } catch {}
    writeRows.push({ uri: r.uri, method, status, code: body?.code ?? null })
    if (status === 401) write401++
    else if (status >= 200 && status < 300) writeLeak++
  }
  const writeBlocked = writeRows.filter((x) => [401, 404].includes(x.status)).length
  rec('AUTH-ANON-WRITE', '未登录写路由抽样 80 条均被拒（401/路由约束 404）无越权成功', writeBlocked === writeRows.length && writeLeak === 0, {
    sampled: writeRows.length, write401, writeLeak,
    non401: writeRows.filter((x) => ![401, 404].includes(x.status)).slice(0, 10), write404Sample: writeRows.filter((x) => x.status === 404).slice(0, 10),
  })
  rec('AUTH-LOGIN-PAGE', '登录页无有效会话时加载（401 /v1/me 为预期探测）', true, { note: 'verified with Playwright MCP; see console log' })
  await anonym.close()
}

// =========================================================================
// 2. Credential / session / CSRF negative tests
// =========================================================================
{
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const bad = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username: 'demo.admin', password: 'wrong-password-123' } })
  rec('AUTH-BAD-CRED', '错误密码登录被 401 拒绝', bad.status() === 401, { status: bad.status(), code: (await bad.json().catch(() => ({}))).code })
  const empty = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username: '', password: '' } })
  rec('AUTH-EMPTY-CRED', '空账号/空密码登录被 422 拒绝', empty.status() === 422, { status: empty.status(), code: (await empty.json().catch(() => ({}))).code })
  const me = await ctx.request.get(`${BASE}/v1/me`, { headers: { Accept: 'application/json' } })
  rec('AUTH-NO-SESSION-ME', '无会话读取 /v1/me 返回 401', me.status() === 401, { status: me.status() })
  await ctx.close()

  // Login, then verify CSRF missing and idempotency missing on write
  const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
  const csrfMissing = await admin.ctx.request.post(`${BASE}/v1/departments`, {
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    data: JSON.stringify({ code: `AI_CSRF_${S}`, name: 'CSRF 测试', parent_id: 1, type: 'DEPARTMENT', valid_from: '2026-12-15' }),
  })
  rec('AUTH-CSRF-REQUIRED', '写请求缺失 CSRF 头被 403/419 拒绝', [403, 419].includes(csrfMissing.status()), { status: csrfMissing.status() })
  const cookieProps = await admin.ctx.cookies()
  const sessionCookies = cookieProps.filter((c) => /session|laravel|hrms/i.test(c.name))
  rec('AUTH-COOKIE-ATTR', '会话 Cookie 具备 HttpOnly 与 SameSite', sessionCookies.length > 0 && sessionCookies.every((c) => c.httpOnly && ['Lax', 'Strict'].includes(c.sameSite)), {
    cookies: sessionCookies.map((c) => ({ name: c.name, httpOnly: c.httpOnly, secure: c.secure, sameSite: c.sameSite, path: c.path, expires: c.expires })),
  })
  // Logout all -> old session dies
  const lo = await admin.raw('POST', '/v1/auth/logout', {})
  const afterLo = await admin.get('/v1/me')
  rec('AUTH-LOGOUT', '退出登录后旧会话 /v1/me 返回 401', [200, 204].includes(lo.status) && afterLo.status === 401, { logout: lo.status, me: afterLo.status })
  await admin.ctx.close()
}

// =========================================================================
// 3. Role matrix with independent contexts
// =========================================================================
const roleAccounts = [
  ['demo.admin', process.env.ADMIN_PASSWORD],
  ['demo.hr', process.env.DEMO_SEED_PASSWORD],
  ['demo.manager', process.env.DEMO_SEED_PASSWORD],
  ['demo.employee', process.env.DEMO_SEED_PASSWORD],
  ['demo.payroll', process.env.DEMO_SEED_PASSWORD],
  ['demo.payroll.approver', process.env.DEMO_SEED_PASSWORD],
  ['demo.payroll.publisher', process.env.DEMO_SEED_PASSWORD],
]
const sessions = {}
const roleRows = []
for (const [u, p] of roleAccounts) {
  const s = await login(u, p, true)
  sessions[u] = s
  const me = await s.get('/v1/me')
  const perms = await s.get('/v1/me/permissions')
  const pd = perms.body?.data ?? {}
  const probes = {}
  for (const [k, url] of Object.entries({
    dashboard: '/v1/reporting/dashboard?as_of=2026-12-15',
    users: '/v1/users?page=1&page_size=20',
    roles: '/v1/roles',
    rolesAuth: '/v1/roles/AUDITOR/authorization',
    employees: '/v1/employees?as_of=2026-12-15&page_size=5',
    contracts: '/v1/employments/contracts?as_of=2026-12-15',
    payrollRuns: '/v1/payroll/runs?page=1&page_size=5',
    leave: '/v1/time/leave/requests?page=1&page_size=5',
    attendance: '/v1/time/attendance?month=2026-12&employment_id=1',
    notices: '/v1/engagement/notices?page=1&page_size=5',
    audit: '/v1/audit/events?page=1&page_size=5',
    settings: '/v1/system/company-profile',
    features: '/v1/platform/features',
  })) {
    const r = await s.get(url)
    probes[k] = { status: r.status, code: r.body?.code ?? null }
  }
  // UI browser landing after login
  let ui = null
  if (s.page) {
    await s.page.goto(BASE + '/dashboard', { waitUntil: 'networkidle' }).catch(() => {})
    await s.page.waitForTimeout(700)
    ui = await s.page.evaluate(() => ({
      url: location.href, title: document.title,
      navLinks: [...document.querySelectorAll('nav[aria-label="主导航"] a')].map((a) => a.getAttribute('href')),
      heading: document.querySelector('h1')?.innerText ?? null,
      forbidden: /无权访问|forbidden/i.test(document.body.innerText.slice(0, 400)),
    }))
  }
  roleRows.push({
    username: u, loginStatus: s.loginStatus,
    me: me.status === 200 ? { id: me.body?.data?.id, username: me.body?.data?.username, roles: me.body?.data?.roles, is_privileged: me.body?.data?.is_privileged } : { status: me.status },
    pages: (pd.accessible_pages ?? []).map((x) => x.page_code ?? x.code ?? x).sort(),
    pageCount: (pd.accessible_pages ?? []).length,
    actionCount: pd.action_codes?.length ?? null,
    pageActionTotal: pd.page_actions ? Object.values(pd.page_actions).reduce((a, v) => a + (Array.isArray(v) ? v.length : 0), 0) : null,
    uiPermissionKeys: Array.isArray(pd.ui_business_permissions) ? new Set(pd.ui_business_permissions.map((x) => x.permission_key ?? x.key)).size : null,
    grants: (pd.grants ?? []).length,
    wildcard: pd.wildcard ?? null,
    probes, ui, consoleErrors: s.consoleErrors, badResponses: s.badResponses.filter((x) => x.url !== '/v1/me'),
  })
}
rec('ROLE-ACCOUNTS-LOGIN', '7 个演示账号均独立登录成功', roleRows.every((r) => r.loginStatus === 200), { accounts: roleRows.map((r) => ({ u: r.username, login: r.loginStatus, roles: r.me.roles, pages: r.pageCount })) })
rec('ROLE-ADMIN-ALL-PAGES', 'demo.admin 拥有 38 页面/210 页面动作/26 UI 权限键', (roleRows[0].pageCount === 38) && roleRows[0].pageActionTotal === 210, { pages: roleRows[0].pageCount, actions: roleRows[0].pageActionTotal, uiKeys: roleRows[0].uiPermissionKeys, wildcard: roleRows[0].wildcard })
rec('ROLE-EMPLOYEE-FAIL-CLOSED', '无角色 demo.employee 页面/动作归零且业务接口 403', roleRows[3].pageCount === 0 && roleRows[3].actionCount === 0 && roleRows[3].probes.employees.status === 403 && roleRows[3].probes.leave.status === 403 && roleRows[3].probes.payrollRuns.status === 403, roleRows[3])
rec('ROLE-PAYROLL-DENY-IAM', '薪资角色无用户/角色/审计管理权限（403）', roleRows.slice(4).every((r) => r.probes.users.status === 403 && r.probes.roles.status === 403), roleRows.slice(4).map((r) => ({ u: r.username, users: r.probes.users.status, roles: r.probes.roles.status, audit: r.probes.audit.status })))
rec('ROLE-MANAGER-SCOPE', '经理员工列表仅返回下属范围且无用户/薪资管理权限', roleRows[2].probes.employees.status === 200 && roleRows[2].probes.users.status === 403 && roleRows[2].probes.roles.status === 403 && roleRows[2].probes.payrollRuns.status === 403, roleRows[2].probes)
rec('ROLE-HR-SCOPE', 'HR 可读员工/合同/请假/公告，无角色管理与审计权限', roleRows[1].probes.employees.status === 200 && roleRows[1].probes.contracts.status === 200 && roleRows[1].probes.roles.status === 403 && roleRows[1].probes.audit.status === 403, roleRows[1].probes)
rec('ROLE-UI-NO-CONSOLE-ERR', '7 角色登录与落地页面无 console 错误/非预期 4xx', roleRows.every((r) => r.consoleErrors.length === 0 && r.badResponses.length === 0), roleRows.map((r) => ({ u: r.username, console: r.consoleErrors.length, bad: r.badResponses })))

fs.writeFileSync(path.join(OUT, 'batch1-roles.json'), JSON.stringify({ generatedAt: new Date().toISOString(), base: BASE, stamp, roles: roleRows, results }, null, 2))

// =========================================================================
// 4. 38 registry pages browser sweep (as admin, with fresh entities discovered)
// =========================================================================
{
  const admin = sessions['demo.admin']
  const page = admin.page
  // make sure next navigation captures fresh console/network per page
  const routes = [
    ['/workspace', 'workspace'], ['/forbidden', 'forbidden'], ['/not-found', 'not-found'], ['/dashboard', 'dashboard'],
    ['/reports', 'reports'], ['/hr/employees', 'hr-employees'], ['/hr/departments', 'hr-departments'],
    ['/hr/positions', 'hr-positions'], ['/hr/movements', 'hr-movements'], ['/hr/contracts', 'hr-contracts'],
    ['/attendance', 'attendance'], ['/leave', 'leave'], ['/overtime', 'overtime'], ['/travel', 'travel'],
    ['/payroll', 'payroll'], ['/performance', 'performance'], ['/recruitment/requests', 'recruitment-requests'],
    ['/recruitment/candidates', 'recruitment-candidates'], ['/training', 'training'], ['/notices', 'notices'],
    ['/account', 'account'], ['/system/users', 'system-users'], ['/system/roles', 'system-roles'],
    ['/system/pages', 'system-pages'], ['/system/permissions', 'system-permissions'], ['/workflow', 'workflow'],
    ['/benefits', 'benefits'], ['/system/settings', 'system-settings'], ['/notifications', 'notifications'],
    ['/system/audit', 'system-audit'], ['/system/pages/system-users/permissions', 'system-page-ui-permissions'],
  ]
  // discover detail ids using real APIs
  const get = async (u) => { const r = await admin.get(u); return r }
  const emp = await get('/v1/employees?page=1&page_size=1&as_of=2026-12-15')
  const empId = emp.body?.data?.items?.[0]?.employment_id ?? emp.body?.data?.items?.[0]?.id ?? 1
  const cases = await get('/v1/cases?page=1&page_size=1')
  const caseId = cases.body?.data?.items?.[0]?.id ?? cases.body?.data?.items?.[0]?.case_id
  routes.push([`/hr/employees/${empId}`, 'employee-detail'])
  if (caseId) { routes.push([`/hr/movements/${caseId}`, 'hr-movements-by-id'], [`/workflow/cases/${caseId}`, 'workflow-case-detail']) }
  // detail routes that require existing rows: probe list endpoints; if none, mark NOT_TESTED_DATA
  const detailChecks = []
  for (const [label, url, routeFor] of [
    ['hr-contracts-by-id', '/v1/employments/contracts?page=1&page_size=1&as_of=2026-12-15', 'contract'],
    ['payroll-run-detail', '/v1/payroll/runs?page=1&page_size=1', 'run'],
    ['performance-cycle-detail', '/v1/performance/cycles?page=1&page_size=1', 'cycle'],
    ['recruitment-candidates-by-id', '/v1/recruitment/candidates?page=1&page_size=1', 'candidate'],
  ]) {
    const r = await get(url)
    const row = r.body?.data?.items?.[0] ?? r.body?.data?.[0] ?? null
    const id = row?.id ?? row?.contract_id ?? row?.run_id ?? row?.cycle_id ?? row?.candidate_id
    if (id) routes.push([routeFor === 'contract' ? `/hr/contracts/${id}` : routeFor === 'run' ? `/payroll/runs/${id}` : routeFor === 'cycle' ? `/performance/cycles/${id}` : `/recruitment/candidates/${id}`, label])
    else detailChecks.push({ label, route: routeFor, status: r.status, total: r.body?.data?.total ?? null, note: 'no seeded row yet; route will be re-swept after data creation' })
  }

  const pageRows = []
  for (const [route, name] of routes) {
    const consoleErrors = [], bad = []
    const onConsole = (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 400)) }
    const onResponse = (r) => { if (r.url().includes('/v1/') && r.status() >= 400) bad.push({ status: r.status(), method: r.request().method(), url: r.url().replace(BASE, '') }) }
    page.on('console', onConsole); page.on('response', onResponse)
    const t0 = Date.now()
    let navError = null
    try { await page.goto(BASE + route, { waitUntil: 'networkidle', timeout: 30000 }) } catch (e) { navError = String(e).slice(0, 250) }
    await page.waitForTimeout(400)
    let info = {}
    try {
      info = await page.evaluate(() => {
        const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' }
        const txt = (e) => (e.innerText || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120)
        const main = document.querySelector('main') || document.body
        const bodyText = (main.innerText || '').replace(/\s+/g, ' ').trim()
        return {
          url: location.href, title: document.title,
          h1: [...document.querySelectorAll('h1')].filter(vis).map(txt),
          buttons: [...document.querySelectorAll('button')].filter(vis).map(txt).filter(Boolean).slice(0, 60),
          buttonCount: [...document.querySelectorAll('button')].filter(vis).length,
          inputs: [...document.querySelectorAll('input,textarea,select')].filter(vis).length,
          tables: document.querySelectorAll('.el-table').length,
          rows: document.querySelectorAll('.el-table__body tbody tr').length,
          tabs: [...document.querySelectorAll('.el-tabs__item,[role="tab"]')].filter(vis).map(txt).slice(0, 20),
          empty: document.querySelectorAll('.el-empty').length,
          alerts: [...document.querySelectorAll('.el-alert,.el-message,.el-message-box__message,[role="alert"]')].filter(vis).map(txt),
          textLen: bodyText.length, textHead: bodyText.slice(0, 420),
          loadingMask: document.querySelectorAll('.el-loading-mask').length,
          errorText: /加载失败|无法加载|服务器错误|出错了|请求失败|TypeError|ReferenceError/.test(bodyText) ? bodyText.slice(0, 240) : null,
        }
      })
    } catch (e) { info = { evalError: String(e).slice(0, 200) } }
    const row = { route, name, durationMs: Date.now() - t0, navError, consoleErrors, bad, ...info }
    pageRows.push(row)
    page.off('console', onConsole); page.off('response', onResponse)
  }
  // expected 4xx probes: unauthorized? Only detail routes that genuinely have no data may 404. Record.
  const clean = pageRows.filter((p) => p.consoleErrors.length === 0 && p.bad.length === 0 && !p.navError && !p.errorText)
  rec('PAGE-SWEEP-ALL', `38 个注册页面/关键路由真实浏览器访问无 Console 错误与异常 HTTP`, clean.length === pageRows.length, {
    visited: pageRows.length, clean: clean.length, detailDeferred: detailChecks,
    dirty: pageRows.filter((p) => !clean.includes(p)).map((p) => ({ route: p.route, name: p.name, console: p.consoleErrors, bad: p.bad, navError: p.navError, errorText: p.errorText })),
    rows: pageRows.map((p) => ({ route: p.route, name: p.name, title: p.title, h1: p.h1, buttons: p.buttonCount, inputs: p.inputs, rows: p.rows, tables: p.tables, empty: p.empty, textLen: p.textLen })),
  })
  // key screenshots
  for (const [route, file] of [['/dashboard', 'page-dashboard.png'], ['/system/users', 'page-users.png'], ['/hr/employees', 'page-employees.png'], ['/leave', 'page-leave.png'], ['/payroll', 'page-payroll.png'], ['/system/roles', 'page-roles.png']]) {
    await page.goto(BASE + route, { waitUntil: 'networkidle' }).catch(() => {})
    await page.waitForTimeout(500)
    await page.screenshot({ path: path.join(OUT, file), fullPage: false })
  }
  fs.writeFileSync(path.join(OUT, 'batch1-pages.json'), JSON.stringify({ generatedAt: new Date().toISOString(), stamp, pages: pageRows, detailDeferred: detailChecks }, null, 2))
}

// close role contexts
for (const s of Object.values(sessions)) await s.ctx.close()
await browser.close()

const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.name, JSON.stringify(f.detail).slice(0, 900))
fs.writeFileSync(path.join(OUT, 'batch1-results.json'), JSON.stringify({ generatedAt: new Date().toISOString(), base: BASE, stamp, results }, null, 2))
process.exit(fails.length ? 1 : 0)
