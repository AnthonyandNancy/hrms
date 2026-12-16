import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
import path from 'node:path'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live/ui'
fs.mkdirSync(OUT, { recursive: true })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 480)) }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
const DEMO_PW = process.env.DEMO_SEED_PASSWORD

async function browserLogin(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const consoleErrors = []; const badResponses = []
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push({ text: m.text().slice(0, 240), url: page.url() }) })
  page.on('response', (r) => { if (r.url().includes('/v1/') && r.status() >= 400) badResponses.push({ status: r.status(), method: r.request().method(), url: r.url().replace(BASE, '') }) })
  await page.goto(BASE + '/login', { waitUntil: 'networkidle' }).catch(() => {})
  await page.getByRole('textbox', { name: '账号' }).fill(username)
  await page.getByRole('textbox', { name: '密码' }).fill(password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForTimeout(1800)
  return { ctx, page, consoleErrors, badResponses, loginUrl: page.url() }
}
const routes = [
  ['/dashboard', '首页看板'], ['/reports', '报表'], ['/hr/employees', '员工列表'], ['/hr/employees/2', '员工详情'], ['/hr/departments', '部门'], ['/hr/positions', '岗位'], ['/hr/movements', '异动'], ['/hr/contracts', '合同台账'], ['/hr/contracts/1', '合同详情'], ['/attendance', '考勤'], ['/leave', '请假'], ['/overtime', '加班'], ['/travel', '出差'], ['/payroll', '薪资'], ['/payroll/runs/1', '薪资批次'], ['/performance', '绩效'], ['/performance/cycles/2', '绩效周期'], ['/recruitment/requests', '招聘需求'], ['/recruitment/candidates', '候选人'], ['/training', '培训'], ['/notices', '公告'], ['/system/users', '用户管理'], ['/system/roles', '角色管理'], ['/system/pages', '页面管理'], ['/system/permissions', '权限管理'], ['/workflow', '流程中心'], ['/benefits', '福利'], ['/system/settings', '系统设置'], ['/notifications', '通知'], ['/system/audit', '审计'], ['/account', '账户安全'],
]
const accounts = [
  ['demo.admin', ADMIN_PW, 'SUPER_ADMIN', ['/dashboard', '/hr/employees', '/system/users', '/system/roles', '/payroll', '/system/audit']],
  ['demo.hr', DEMO_PW, 'HR_ADMIN', ['/dashboard', '/hr/employees', '/hr/contracts', '/leave', '/notices', '/training']],
  ['demo.manager', DEMO_PW, 'LINE_MANAGER', ['/dashboard', '/hr/employees', '/leave', '/overtime', '/attendance', '/workflow']],
  ['demo.employee', DEMO_PW, 'EMPLOYEE(none)', []],
  ['demo.payroll', DEMO_PW, 'PAYROLL_SPECIALIST', ['/dashboard', '/payroll', '/benefits']],
  ['demo.payroll.approver', DEMO_PW, 'PAYROLL_APPROVER', ['/dashboard', '/payroll']],
]
for (const [user, pw, role, checkRoutes] of accounts) {
  const s = await browserLogin(user, pw)
  const menu = await s.page.evaluate(() => [...document.querySelectorAll('nav[aria-label="主导航"] a')].map((a) => ({ text: (a.innerText || '').trim(), href: a.getAttribute('href') }))).catch(() => [])
  rec(`UI-${user}-LOGIN`, '', `${user} 浏览器登录成功（${role}）`, !s.loginUrl.includes('/login'), { loginUrl: s.loginUrl, menuCount: menu.length, consoleErrors: s.consoleErrors.length })
  rec(`UI-${user}-MENU`, '', `${user} 菜单数量与角色匹配且无未授权系统菜单`, user === 'demo.admin' ? menu.length > 10 : !menu.some((m) => m.href === '/system/users' || m.href === '/system/roles'), { menu: menu.map((m) => m.href) })
  for (const r of checkRoutes) {
    await s.page.goto(BASE + r, { waitUntil: 'networkidle' }).catch(() => {})
    await s.page.waitForTimeout(900)
    const txt = await s.page.locator('main').innerText().catch(() => '')
    const onForbidden = s.page.url().includes('/forbidden')
    const title = await s.page.title()
    rec(`UI-${user}-PAGE-${r.replace(/\W/g, '_')}`, '', `${user} 打开 ${r} 页面正常渲染非空白/非禁用`, !onForbidden && txt.trim().length > 20, { url: s.page.url().replace(BASE, ''), title: title.slice(0, 40), textLen: txt.trim().length, badResponses: s.badResponses.slice(-3) })
  }
  // negative protected route for non-admin
  if (user !== 'demo.admin') {
    await s.page.goto(BASE + '/system/users', { waitUntil: 'networkidle' }).catch(() => {})
    await s.page.waitForTimeout(900)
    const url = s.page.url()
    const forbidden = url.includes('/forbidden')
    const body = await s.page.locator('body').innerText().catch(() => '')
    rec(`UI-${user}-DENY-USERS`, '', `${user} 直接访问 /system/users 被拒绝（/forbidden 或无权限）`, forbidden || body.includes('无权') || body.includes('403') || body.includes('禁止'), { url: url.replace(BASE, ''), text: body.slice(0, 140) })
  }
  await s.page.screenshot({ path: path.join(OUT, `${user.replace(/\./g, '_')}-last.png`), fullPage: false }).catch(() => {})
  rec(`UI-${user}-CONSOLE`, '', `${user} 巡检期间无未解释 Console Error / 5xx`, s.consoleErrors.filter((e) => !e.text.includes('401')).length === 0 && !s.badResponses.some((b) => b.status >= 500), { consoleErrors: s.consoleErrors.slice(0, 5), badResponses: s.badResponses.slice(0, 8) })
  await s.ctx.close()
}

// Admin full page sweep (read-only) with per-page console/network tracking
{
  const s = await browserLogin('demo.admin', ADMIN_PW)
  const pageErrors = []
  for (const [r, label] of routes) {
    const consoleErr = []; const badResp = []
    const onC = (m) => { if (m.type() === 'error') consoleErr.push(m.text().slice(0, 200)) }
    const onR = (resp) => { if (resp.url().includes('/v1/') && resp.status() >= 400) badResp.push({ s: resp.status(), u: resp.url().replace(BASE, '') }) }
    s.page.on('console', onC); s.page.on('response', onR)
    await s.page.goto(BASE + r, { waitUntil: 'networkidle' }).catch(() => {})
    await s.page.waitForTimeout(700)
    s.page.off('console', onC); s.page.off('response', onR)
    const txt = await s.page.locator('main').innerText().catch(() => '')
    const isForbidden = s.page.url().includes('/forbidden')
    pageErrors.push({ route: r, label, url: s.page.url().replace(BASE, ''), textLen: txt.trim().length, forbidden: isForbidden, consoleErrors: consoleErr.filter((x) => !x.includes('401')), badResponses: badResp, title: await s.page.title() })
  }
  const blank = pageErrors.filter((p) => p.textLen < 20)
  const forbidden = pageErrors.filter((p) => p.forbidden)
  const with500 = pageErrors.filter((p) => p.badResponses.some((b) => b.s >= 500))
  const withConsoleErr = pageErrors.filter((p) => p.consoleErrors.length > 0)
  rec('UI-ADMIN-SWEEP-ROUTES', '', '管理员逐页巡检 31 条路由，无白屏/无 5xx', blank.length === 0 && with500.length === 0, { total: pageErrors.length, blank: blank.map((x) => x.route), forbidden: forbidden.map((x) => x.route), with500: with500.map((x) => ({ route: x.route, resp: x.badResponses })), withConsoleErr: withConsoleErr.map((x) => x.route) })
  rec('UI-ADMIN-SWEEP-CONSOLE', '', '管理员逐页巡检无 Console Error（401 登录页除外）', withConsoleErr.length === 0, { withConsoleErr: withConsoleErr.map((x) => ({ route: x.route, err: x.consoleErrors.slice(0, 2) })) })
  fs.writeFileSync(path.join(OUT, 'admin-route-sweep.json'), JSON.stringify(pageErrors, null, 2))
  // Take key screenshots
  for (const [r, name] of [['/dashboard', 'dashboard'], ['/hr/employees', 'employees'], ['/leave', 'leave'], ['/payroll', 'payroll'], ['/notices', 'notices'], ['/system/users', 'users'], ['/system/roles', 'roles']]) {
    await s.page.goto(BASE + r, { waitUntil: 'networkidle' }).catch(() => {}); await s.page.waitForTimeout(900)
    await s.page.screenshot({ path: path.join(OUT, `admin-${name}.png`), fullPage: false }).catch(() => {})
  }
  await s.ctx.close()
}

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch-ui-role-sweep.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await browser.close()
