// R25 page-level runtime sweep through @playwright/mcp, one isolated session per role.
// Read-only browser navigation. No screenshots with personal data and no raw responses.
const fs = require('node:fs')
const path = require('node:path')
const { openSession, base } = require('./mcp-session.cjs')

const dir = path.resolve(__dirname, '..')
const outFile = path.join(dir, 'page-sweep.jsonl')
const summaryFile = path.join(dir, 'page-sweep-summary.json')

const roles = {
  A: 'demo.admin',
  H: 'demo.hr',
  M: 'demo.manager',
  E: 'demo.employee',
  P: 'demo.payroll',
  Q: 'demo.payroll.approver',
  R: 'demo.payroll.publisher',
}

const routes = [
  ['dashboard', '/dashboard'],
  ['reports', '/reports'],
  ['hr-employees', '/hr/employees'],
  ['employee-detail', '/hr/employees/1'],
  ['hr-departments', '/hr/departments'],
  ['hr-positions', '/hr/positions'],
  ['hr-movements', '/hr/movements'],
  ['hr-movements-by-id', '/hr/movements/1'],
  ['hr-contracts', '/hr/contracts'],
  ['hr-contracts-by-id', '/hr/contracts/1'],
  ['attendance', '/attendance'],
  ['leave', '/leave'],
  ['overtime', '/overtime'],
  ['travel', '/travel'],
  ['payroll', '/payroll'],
  ['payroll-run-detail', '/payroll/runs/1'],
  ['performance', '/performance'],
  ['performance-cycle-detail', '/performance/cycles/1'],
  ['recruitment-requests', '/recruitment/requests'],
  ['recruitment-candidates', '/recruitment/candidates'],
  ['recruitment-candidates-by-id', '/recruitment/candidates/1'],
  ['training', '/training'],
  ['notices', '/notices'],
  ['account', '/account'],
  ['system-users', '/system/users'],
  ['system-roles', '/system/roles'],
  ['system-pages', '/system/pages'],
  ['system-page-ui-permissions', '/system/pages/dashboard/permissions'],
  ['system-permissions', '/system/permissions'],
  ['workflow', '/workflow'],
  ['workflow-case-detail', '/workflow/cases/1'],
  ['benefits', '/benefits'],
  ['system-settings', '/system/settings'],
  ['notifications', '/notifications'],
  ['system-audit', '/system/audit'],
  ['workspace', '/workspace'],
  ['forbidden', '/forbidden'],
  ['not-found', '/not-found'],
  ['home', '/'],
]

const onlyRole = process.argv[2]
const selected = onlyRole ? { [onlyRole]: roles[onlyRole] } : roles
if (!selected || Object.values(selected).some(v => !v)) {
  console.error('unknown role')
  process.exit(1)
}

function sanitize(s) {
  return String(s)
    .replace(/demo\.[\w.]+/gi, '[actor]')
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email]')
    .slice(0, 300)
}

async function main() {
  for (const [alias, username] of Object.entries(selected)) {
    const session = await openSession(alias, username)
    try {
      const allowed = new Set(session.session.pages)
      for (let i = 0; i < routes.length; i += 6) {
        const batch = routes.slice(i, i + 6)
        const results = await session.run(
          async (page, args) => {
            const out = []
            for (const route of args.batch) {
              const [pageKey, routePath] = route
              const consoleErrors = []
              const pageErrors = []
              const failedRequests = []
              const badResponses = []
              const apiGets = []
              const onConsole = m => {
                if (m.type() !== 'error') return
                const text = m.text().split('\n')[0]
                if (/Failed to load resource/.test(text)) return
                consoleErrors.push(text.slice(0, 180))
              }
              const onPageError = e => pageErrors.push(String(e.name || e.message).slice(0, 180))
              const onResponse = r => {
                const u = new URL(r.url())
                if (!u.pathname.startsWith('/v1/')) return
                if (r.request().method() === 'GET') apiGets.push({ path: u.pathname, http: r.status() })
                if (r.status() >= 400) badResponses.push({ path: u.pathname, http: r.status(), method: r.request().method() })
              }
              const onFailed = r => {
                const u = new URL(r.url())
                if (u.pathname.startsWith('/v1/')) failedRequests.push({ path: u.pathname, error: r.failure()?.errorText || 'failed' })
              }
              page.on('console', onConsole)
              page.on('pageerror', onPageError)
              page.on('response', onResponse)
              page.on('requestfailed', onFailed)
              let navError = null
              try {
                await page.goto(args.base + routePath, { waitUntil: 'domcontentloaded', timeout: 18000 })
                await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {})
                await page.waitForFunction(
                  () =>
                    !document.querySelector('main .el-skeleton, main .el-loading-mask, main .route-loading, .route-loading'),
                  { timeout: 5000 },
                ).catch(() => {})
                await page.waitForTimeout(250)
              } catch (e) {
                navError = String(e.name || 'NAV_ERROR')
              }
              const observed = await page.evaluate(() => {
                const main = document.querySelector('main')
                const text = (main?.innerText || '').replace(/\s+/g, ' ').trim()
                const visible = el => {
                  const r = el.getBoundingClientRect()
                  const s = getComputedStyle(el)
                  return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
                }
                const count = sel => [...document.querySelectorAll(sel)].filter(visible).length
                const rows = [...document.querySelectorAll('main .el-table__body tbody tr')].filter(visible)
                const errTexts = [...document.querySelectorAll('main .el-message--error, main .error-boundary, main .el-alert--error')]
                  .filter(visible)
                  .map(e => (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 120))
                const bodyText = document.body.innerText || ''
                return {
                  path: location.pathname + location.search,
                  title: document.title,
                  hasMain: !!main,
                  mainTextLen: text.length,
                  headings: [...document.querySelectorAll('main h1, main h2')].filter(visible).map(h => (h.innerText || '').trim().slice(0, 80)).slice(0, 4),
                  buttons: count('main button'),
                  inputs: count('main input, main textarea'),
                  tables: count('main table'),
                  rows: rows.length,
                  loading: count('main .el-loading-mask, main .el-skeleton, .route-loading'),
                  boundaries: count('main .error-boundary'),
                  errorTexts: errTexts,
                  hasForbidden: /无权访问|无权限|403|禁止访问/.test(text),
                  hasLogin: !!document.querySelector('#login-username'),
                  overflowX: document.documentElement.scrollWidth > window.innerWidth + 2,
                  emptyText: /暂无|没有数据|没有记录|未找到|暂无数据/.test(bodyText),
                }
              })
              page.off('console', onConsole)
              page.off('pageerror', onPageError)
              page.off('response', onResponse)
              page.off('requestfailed', onFailed)
              out.push({
                pageKey,
                requestedPath: routePath,
                finalPath: observed.path,
                navError,
                observed,
                consoleErrors: consoleErrors.slice(0, 4),
                pageErrors: pageErrors.slice(0, 4),
                failedRequests: failedRequests.slice(0, 4),
                badResponses: badResponses.slice(0, 12),
                apiGetCount: apiGets.length,
                apiGetBad: apiGets.filter(x => x.http >= 400).length,
              })
            }
            return out
          },
          { base, batch },
        )
        for (const r of results) {
          const expectedAllowed = allowed.has(r.pageKey) || ['forbidden', 'not-found', 'home'].includes(r.pageKey)
          const deniedPath = ['/forbidden', '/login', '/not-found'].includes(r.finalPath.split('?')[0])
          const status =
            r.navError || r.observed.boundaries > 0 || r.pageErrors.length > 0
              ? 'UNVERIFIED'
              : !expectedAllowed && !deniedPath
                ? 'UNVERIFIED'
                : 'PASS'
          const row = {
            at: new Date().toISOString(),
            role: alias,
            pageKey: r.pageKey,
            requestedPath: r.requestedPath,
            expectedAllowed,
            finalPath: r.finalPath,
            status,
            ...r,
            consoleErrors: r.consoleErrors.map(sanitize),
            pageErrors: r.pageErrors.map(sanitize),
          }
          fs.appendFileSync(outFile, JSON.stringify(row) + '\n')
          if (status !== 'PASS' || !expectedAllowed || r.consoleErrors.length || r.pageErrors.length || r.observed.boundaries || r.observed.loading) {
            console.log(
              alias,
              r.pageKey,
              status,
              r.finalPath,
              'expectedAllowed=' + expectedAllowed,
              'rows=' + r.observed.rows,
              'bad=' + r.badResponses.length,
              'errors=' + r.consoleErrors.length + '/' + r.pageErrors.length,
              'boundary=' + r.observed.boundaries,
            )
          }
        }
      }
    } finally {
      await session.close()
    }
    console.log('done role', alias)
  }

  const all = fs
    .readFileSync(outFile, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(JSON.parse)
  const byRole = {}
  for (const x of all) {
    byRole[x.role] ??= { total: 0, pass: 0, unverified: 0, pages: {} }
    byRole[x.role].total++
    byRole[x.role][x.status === 'PASS' ? 'pass' : 'unverified']++
    byRole[x.role].pages[x.pageKey] = x.status
  }
  fs.writeFileSync(summaryFile, JSON.stringify({ at: new Date().toISOString(), roles: byRole, cases: all.length }, null, 2) + '\n')
}

main().catch(e => {
  console.error(e.message)
  process.exit(1)
})
