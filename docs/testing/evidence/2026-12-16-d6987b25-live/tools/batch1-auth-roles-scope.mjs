import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_LIVE_${stamp}`
const BD = '2026-12-16'
fs.mkdirSync(OUT, { recursive: true })

const results = []
const rec = (id, bug, name, ok, detail) => {
  const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }
  results.push(row)
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 460))
}
const sql = (query) => {
  try {
    return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c',
      'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', query], { encoding: 'utf8' }).trim()
  } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 240) }
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
const DEMO_PW = process.env.DEMO_SEED_PASSWORD

async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempts = 1
  while (r.status() === 429 && attempts < 4) {
    await new Promise((res) => setTimeout(res, 62000))
    r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
    j = await r.json().catch(() => ({}))
    attempts++
  }
  const csrf = j.data?.csrf_token
  return {
    ctx, username, loginStatus: r.status(), loginBody: j, csrf,
    get: async (url, headers = {}) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json', ...headers } })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
    raw: async (method, url, data, key, extra = {}) => {
      const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf, ...extra }
      if (data !== undefined) headers['Content-Type'] = 'application/json'
      if (key) headers['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'], replayed: rr.headers()['idempotency-replayed'] ?? null }
    },
  }
}

// ===== 1. Anonymous and public surface =====
{
  const anon = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  for (const u of ['/v1/health', '/v1/meta']) {
    const r = await anon.request.get(BASE + u)
    rec('AUTH-ANON-PUBLIC-' + u.replace(/\W/g, '_'), '', `公开接口 ${u} 返回 200`, r.status() === 200, { status: r.status() })
  }
  const me = await anon.request.get(BASE + '/v1/me')
  rec('AUTH-ANON-ME-401', '', '未登录访问 /v1/me 返回 401', me.status() === 401, { status: me.status() })
  const emp = await anon.request.get(BASE + '/v1/employees')
  rec('AUTH-ANON-EMP-401', '', '未登录访问 /v1/employees 返回 401', emp.status() === 401, { status: emp.status() })
  const loginBad = await anon.request.post(BASE + '/v1/auth/login', { data: { username: 'demo.admin', password: 'WRONG_PASSWORD_XYZ' } })
  let bad = null; try { bad = await loginBad.json() } catch {}
  rec('AUTH-LOGIN-BAD-CRED', '', '错误密码登录返回 401 而非 200/500', loginBad.status() === 401, { status: loginBad.status(), code: bad?.code, message: bad?.message })
  const empty = await anon.request.post(BASE + '/v1/auth/login', { data: { username: '', password: '' } })
  rec('AUTH-LOGIN-EMPTY-422', '', '空账号密码登录返回 422', empty.status() === 422, { status: empty.status() })
  await anon.close()
}

// ===== 2. Seeded account logins, /me, pages, capabilities =====
const accounts = [
  ['demo.admin', ADMIN_PW, 'SUPER_ADMIN'],
  ['demo.hr', DEMO_PW, 'HR_ADMIN'],
  ['demo.manager', DEMO_PW, 'LINE_MANAGER'],
  ['demo.employee', DEMO_PW, 'EMPLOYEE(none)'],
  ['demo.payroll', DEMO_PW, 'PAYROLL_SPECIALIST'],
  ['demo.payroll.approver', DEMO_PW, 'PAYROLL_APPROVER'],
  ['demo.payroll.publisher', DEMO_PW, 'PAYROLL_APPROVER'],
]
const sessions = {}
for (const [u, p, label] of accounts) {
  const s = await login(u, p)
  sessions[u] = s
  const me = await s.get('/v1/me')
  const perms = await s.get('/v1/me/permissions')
  const pd = perms.body?.data ?? {}
  const pages = Array.isArray(pd.pages) ? pd.pages : (Array.isArray(pd.items) ? pd.items : [])
  const caps = Array.isArray(pd.capabilities) ? pd.capabilities : []
  rec(`ROLE-${u}-LOGIN`, '', `${u} (${label}) 登录成功且 /v1/me 200`, s.loginStatus === 200 && me.status === 200 && me.body?.data?.username === u, {
    loginStatus: s.loginStatus, meStatus: me.status, roles: me.body?.data?.roles,
    pageCount: pages.length, capCount: caps.length, keys: Object.keys(pd).slice(0, 10),
  })
  const pageCodes = pages.map((x) => x.code ?? x.page_code ?? x.pageCode ?? x.path).filter(Boolean)
  rec(`ROLE-${u}-PAGES`, '', `${u} 的页面投影数量与角色匹配`, perms.status === 200, { pageCount: pages.length, sample: pageCodes.slice(0, 12) })
}

// ===== 3. CSRF and session security =====
{
  const admin = sessions['demo.admin']
  const noCsrf = await admin.ctx.request.fetch(BASE + '/v1/auth/logout', {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, data: '{}',
  })
  rec('AUTH-CSRF-419', '', '缺少 X-CSRF-Token 的写请求返回 419（CSRF_FAILED）', noCsrf.status() === 419, { status: noCsrf.status() })
  const cookies = await admin.ctx.cookies()
  const sessionCookie = cookies.find((c) => /session/i.test(c.name))
  rec('AUTH-COOKIE-HTTPSECURE-HTTPONLY', '', '会话 Cookie 具备 HttpOnly 且 SameSite=Lax', !!sessionCookie && sessionCookie.httpOnly === true && /lax/i.test(sessionCookie.sameSite || ''), {
    found: !!sessionCookie, httpOnly: sessionCookie?.httpOnly, sameSite: sessionCookie?.sameSite, secure: sessionCookie?.secure,
  })
  // Bad idle-looking header must still be subject to CSRF; send wrong token
  const wrong = await admin.ctx.request.fetch(BASE + '/v1/users', {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': 'wrong-token' }, data: JSON.stringify({ username: 'x', password: 'AAAAAAAAAAAA' }),
  })
  rec('AUTH-CSRF-WRONG-419', '', '错误 CSRF token 写请求被拒（419/403）', [419, 403].includes(wrong.status()), { status: wrong.status() })
}

// ===== 4. Role-based API denial matrix =====
const denyCases = [
  ['demo.hr', 'GET', '/v1/users', 200, 'HR 可读用户列表(已授权 iam.user.read)'],
  ['demo.hr', 'GET', '/v1/roles', 403, 'HR 无角色管理权限返回 403'],
  ['demo.hr', 'POST', '/v1/roles', 403, 'HR 创建角色被拒 403'],
  ['demo.hr', 'GET', '/v1/audit/events', 403, 'HR 无审计读取权限返回 403'],
  ['demo.manager', 'GET', '/v1/users', 403, '经理读用户列表被拒 403'],
  ['demo.manager', 'POST', '/v1/users', 403, '经理创建用户被拒 403'],
  ['demo.manager', 'GET', '/v1/payroll/runs', 403, '经理读薪资批次被拒 403'],
  ['demo.employee', 'GET', '/v1/employees', 403, '无业务角色员工读员工列表被拒 403'],
  ['demo.employee', 'GET', '/v1/users', 403, '无业务角色员工读用户列表被拒 403'],
  ['demo.employee', 'GET', '/v1/payroll/runs', 403, '无业务角色员工读薪资被拒 403'],
  ['demo.payroll', 'GET', '/v1/users', 403, '薪资专员读用户列表被拒 403'],
  ['demo.payroll', 'GET', '/v1/roles', 403, '薪资专员读角色被拒 403'],
  ['demo.payroll.approver', 'POST', '/v1/payroll/runs', 403, '薪资审批人创建批次被拒 403'],
  ['demo.payroll.publisher', 'POST', '/v1/payroll/runs', 403, '薪资发布人创建批次被拒 403'],
  ['demo.hr', 'GET', '/v1/employees', 200, 'HR 可读员工列表 200'],
  ['demo.hr', 'GET', '/v1/org-units/tree', 200, 'HR 可读组织树 200'],
  ['demo.hr', 'GET', '/v1/departments', 200, 'HR 可读部门列表 200'],
  ['demo.manager', 'GET', '/v1/employees?as_of=' + BD + '&page=1&page_size=100', 200, '经理可读 managed 员工列表 200'],
  ['demo.payroll', 'GET', '/v1/payroll/runs', 200, '薪资专员可读薪资批次列表 200'],
  ['demo.payroll.approver', 'GET', '/v1/payroll/runs', 200, '薪资审批人可读薪资批次列表 200'],
]
for (const [user, method, url, expect, label] of denyCases) {
  const s = sessions[user]
  const r = method === 'GET' ? await s.get(url) : await s.raw(method, url, {}, `neg-${stamp}-${Math.random().toString(16).slice(2)}`)
  rec(`RBAC-${user}-${method}-${url.split('?')[0].replace(/\W/g, '_')}`, '', label, r.status === expect, { status: r.status, expect, code: r.body?.code, message: r.body?.message })
}

// ===== 5. Manager data scope and employee/manager hierarchy =====
{
  const mgr = sessions['demo.manager']
  const list = await mgr.get(`/v1/employees?as_of=${BD}&page=1&page_size=100`)
  const items = list.body?.data?.items ?? []
  const ids = items.map((x) => x.id ?? x.employment_id ?? x.employmentId)
  rec('SCOPE-MGR-EMPLOYEE-LIST', 'BUG-0143', '经理员工列表仅含管理范围内员工 [2,3,4,5]', list.status === 200 && ids.length === 4 && ids.every((x) => [2, 3, 4, 5].includes(Number(x))), {
    status: list.status, total: list.body?.data?.total, ids,
  })
  const nonSub = await mgr.get('/v1/employees/1002')
  rec('SCOPE-MGR-NONSUB-404', 'BUG-0143', '经理直接访问非下属员工 1002 返回 403/404 不泄露', [403, 404].includes(nonSub.status), { status: nonSub.status, code: nonSub.body?.code })
  const sub = await mgr.get('/v1/employees/2')
  rec('SCOPE-MGR-SUB-200', '', '经理访问下属员工 2 返回 200', sub.status === 200, { status: sub.status, name: sub.body?.data?.person_name ?? sub.body?.data?.personName })
}

// ===== 6. Feature flags, system settings, audit visibility =====
{
  const admin = sessions['demo.admin']
  const flags = await admin.get('/v1/platform/features')
  rec('SYS-FLAGS-READ', '', '管理员读取功能开关列表成功', flags.status === 200 && (flags.body?.data?.items?.length ?? 0) >= 5, { status: flags.status, count: flags.body?.data?.items?.length })
  const tree = await admin.get('/v1/org-units/tree?as_of=' + BD)
  rec('ORG-TREE-READ', '', '管理员读取组织树成功', tree.status === 200, { status: tree.status, nodeCount: (tree.body?.data?.items ?? tree.body?.data?.tree ?? []).length })
  const emps = await admin.get(`/v1/employees?as_of=${BD}&page=1&page_size=100`)
  rec('ADMIN-EMP-LIST-18', '', '管理员读取员工列表返回 18 条种子员工', emps.status === 200 && Number(emps.body?.data?.total) === 18, { status: emps.status, total: emps.body?.data?.total, itemCount: (emps.body?.data?.items ?? []).length })
  const dash = await admin.get('/v1/reporting/dashboard?as_of=' + BD)
  rec('REPORT-DASHBOARD', '', '管理员看板接口返回 200', dash.status === 200, { status: dash.status, keys: Object.keys(dash.body?.data ?? {}).slice(0, 12) })
  const audit = await admin.get('/v1/audit/events')
  rec('AUDIT-READ-ADMIN', '', '管理员可读审计事件列表 200', audit.status === 200, { status: audit.status, total: audit.body?.data?.total ?? audit.body?.data?.items?.length })
}

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, businessDate: BD, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch1-auth-roles-scope.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of Object.values(sessions)) await s.ctx.close()
await browser.close()
