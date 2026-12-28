const fs = require('node:fs')
const path = require('node:path')
const { NativeSession } = require('./tools/native-session.cjs')
const { composeEnv, base } = require('./tools/mcp-session.cjs')

const root = path.resolve(__dirname, '../../../..')
const outDir = __dirname
const registryText = fs.readFileSync(
  path.join(root, 'frontend/src/router/registry.ts'),
  'utf8',
)
const routesByName = new Map()
for (const match of registryText.matchAll(
  /path:\s*'([^']+)'[^\n]*?name:\s*'([^']+)'/g,
)) {
  const routePath = match[1]
  const name = match[2]
  if (!routePath.includes(':')) routesByName.set(name, routePath)
}

const priorRoutes = require('../R26_20261225_feeb236f/real-audit/pages-ui-smoke.json')
  .rows.map(row => row.route)
const actors = [
  ['demo.admin', 'A'],
  ['demo.hr', 'H'],
  ['demo.manager', 'M'],
  ['demo.employee', 'E'],
  ['demo.payroll', 'P'],
  ['demo.payroll.approver', 'Q'],
  ['demo.payroll.publisher', 'R'],
]

function safePath(rawUrl) {
  try {
    return new URL(rawUrl).pathname
  } catch {
    return '[invalid-url]'
  }
}

function sleep(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

class FlexibleNativeSession extends NativeSession {
  async loginWithRedirectTolerance(username, credential) {
    this.expectedUsername = username
    this.loginAttempted = true
    await this.navigate(`${base}/login?redirect=%2Faccount`)
    const result = await this.run(async (page, args) => {
      const input = page.locator('#login-username')
      await input.waitFor({ state: 'visible', timeout: 12000 })
      await input.fill(args.username)
      await page.locator('#login-password').fill(args.credential)
      const pending = page.waitForResponse(
        response => response.url().endsWith('/v1/auth/login'),
        { timeout: 20000 },
      )
      await page.locator('.login-form__submit').click()
      const response = await pending
      let code = null
      try {
        code = (await response.json())?.code
      } catch {}
      return { status: response.status(), code }
    }, { username, credential })
    if (result.status !== 200) return result
    this.authenticated = true
    await this.run(async page => {
      await page.waitForURL(url => url.pathname !== '/login', { timeout: 15000 })
      await page.locator('#main-content').waitFor({ state: 'visible', timeout: 15000 })
      return true
    })
    this.session = await this.readSession()
    if (!this.session.usernameMatches) {
      throw new Error('Authenticated actor verification failed')
    }
    return result
  }
}

async function openWithRateLimitRetry(actor, credential, alias) {
  let lastError
  for (let attempt = 0; attempt < 3; attempt++) {
    const session = new FlexibleNativeSession(`R29-${alias}`)
    try {
      await session.connect()
      const result = await session.loginWithRedirectTolerance(actor, credential)
      if (result.status === 200) return session
      await session.close().catch(() => {})
      lastError = new Error(`Login returned HTTP ${result.status}`)
    } catch (error) {
      await session.close().catch(() => {})
      lastError = error
    }
    await sleep(65000)
  }
  throw lastError
}

async function auditActor(actor, alias, credential) {
  const session = await openWithRateLimitRetry(actor, credential, alias)
  const rows = []
  try {
    const identity = await session.readSession()
    const pageNames = new Set(identity.pages)
    const transport = []
    await session.run(async page => {
      page.on('response', response => {
        if (!response.url().startsWith('http://localhost:5180/v1/')) return
        if (response.status() >= 400) {
          transport.push({
            kind: 'api',
            path: safePath(response.url()),
            status: response.status(),
          })
        }
      })
      page.on('requestfailed', request => {
        if (!request.url().startsWith('http://localhost:5180/')) return
        transport.push({
          kind: 'request-failed',
          path: safePath(request.url()),
          failure: request.failure()?.errorText || null,
        })
      })
    })

    for (const routePath of priorRoutes) {
      const routeName = [...routesByName.entries()]
        .find(([, candidatePath]) => candidatePath === routePath)?.[0] || null
      const expectedAllowed = alias === 'A' || (routeName && pageNames.has(routeName))
      transport.length = 0
      const consoleOffset = session.rawConsole.length
      const pageErrorOffset = session.rawPageErrors.length
      let observation
      try {
        await session.navigate(routePath)
        observation = await session.run(async page => {
          await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
          const finalUrl = new URL(page.url())
          const main = page.locator('#main-content')
          const mainCount = await main.count()
          return {
            finalPath: finalUrl.pathname,
            search: finalUrl.search,
            title: await page.title(),
            h1: mainCount ? await main.locator('h1').first().textContent().catch(() => null) : null,
            mainTextLength: mainCount ? (await main.innerText()).trim().length : 0,
            alertCount: mainCount ? await main.locator('[role="alert"]').count() : 0,
            alerts: mainCount ? await main.locator('[role="alert"]').allTextContents() : [],
            errorAlertCount: mainCount
              ? await main.locator('.el-alert--error, [role="alert"][class*="error"]').count()
              : 0,
            loadingCount: mainCount
              ? await main.locator('.el-loading-mask:visible, [aria-busy="true"]:visible').count()
              : 0,
          }
        })
      } catch (error) {
        observation = {
          finalPath: null,
          search: '',
          title: null,
          h1: null,
          mainTextLength: 0,
          alertCount: 0,
          alerts: [],
          errorAlertCount: 0,
          loadingCount: 0,
          navigationError: error.message,
        }
      }
      const consoleErrors = session.rawConsole
        .slice(consoleOffset)
        .filter(entry => entry.type === 'error')
        .map(entry => entry.text)
      const pageErrors = session.rawPageErrors.slice(pageErrorOffset)
      const terminal = ['/login', '/forbidden', '/not-found'].includes(observation.finalPath)
      const actionableTransport = transport.filter(item => !(
        item.kind === 'api'
        && item.path === '/v1/me'
        && item.status === 401
      ))
      const errorStateText = observation.alerts.some(text => /暂时无法加载|加载失败|页面异常/.test(text))
      const renderHealthy = !observation.navigationError
        && observation.mainTextLength > 0
        && observation.loadingCount === 0
        && observation.errorAlertCount === 0
        && !errorStateText
        && pageErrors.length === 0
      let status
      let reason
      if (expectedAllowed) {
        const passed = renderHealthy
          && observation.finalPath === routePath
          && consoleErrors.length === 0
          && actionableTransport.length === 0
        status = passed ? 'PASS' : 'FAIL'
        reason = passed ? 'Allowed page rendered without runtime, alert or API error' : 'Allowed page did not render cleanly'
      } else {
        const passed = renderHealthy
          && terminal
          && observation.finalPath !== '/login'
          && observation.finalPath !== '/not-found'
          && pageErrors.length === 0
        status = passed ? 'PASS' : 'FAIL'
        reason = passed ? 'Authenticated direct URL reached the explicit denial boundary' : 'Unauthorized direct URL did not reach a clean denial boundary'
      }
      rows.push({
        actor: alias,
        route: routePath,
        routeName,
        expectedAllowed,
        status,
        reason,
        ...observation,
        consoleErrors,
        pageErrors,
        transport,
        actionableTransport,
      })
    }
    return {
      actor: alias,
      usernameMatches: identity.usernameMatches,
      roles: identity.roles,
      pageCount: identity.pages.length,
      actionCount: identity.actionCodes.length,
      rows,
      cleanup: session.cleanup,
    }
  } finally {
    await session.close()
  }
}

async function main() {
  const credential = composeEnv().DEMO_SEED_PASSWORD
  const actorsResult = []
  for (const [actor, alias] of actors) {
    process.stdout.write(`auditing ${alias} ${actor}\n`)
    actorsResult.push(await auditActor(actor, alias, credential))
    const partialRows = actorsResult.flatMap(result => result.rows)
    fs.writeFileSync(path.join(outDir, 'browser-audit.json'), JSON.stringify({
      generatedAt: new Date().toISOString(),
      commit: '542170b496500ffc80a85992715f59e7c257cb69',
      complete: false,
      routesPerActor: priorRoutes.length,
      actors: actorsResult.map(({ rows: _rows, ...summary }) => summary),
      counts: partialRows.reduce((acc, row) => {
        acc[row.status] = (acc[row.status] || 0) + 1
        return acc
      }, {}),
      rows: partialRows,
    }, null, 2) + '\n')
  }
  const rows = actorsResult.flatMap(result => result.rows)
  const counts = rows.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1
    return acc
  }, {})
  const result = {
    generatedAt: new Date().toISOString(),
    commit: '542170b496500ffc80a85992715f59e7c257cb69',
    complete: true,
    routesPerActor: priorRoutes.length,
    actors: actorsResult.map(({ rows: _rows, ...summary }) => summary),
    counts,
    rows,
  }
  fs.writeFileSync(path.join(outDir, 'browser-audit.json'), JSON.stringify(result, null, 2) + '\n')
  process.stdout.write(`${JSON.stringify({ routesPerActor: priorRoutes.length, actors: actorsResult.length, counts })}\n`)
  if (counts.FAIL) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
