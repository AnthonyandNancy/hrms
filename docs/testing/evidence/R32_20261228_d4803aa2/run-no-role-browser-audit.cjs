const fs = require('node:fs')
const path = require('node:path')
const { NativeSession } = require('./tools/native-session.cjs')
const mcpSession = require('./tools/mcp-session.cjs')
const { base } = mcpSession
const inventory = require('./inventory.json')

class Session extends NativeSession {
  async loginWithRedirect(username, password) {
    this.expectedUsername = username
    this.loginAttempted = true
    await this.navigate(`${base}/login`)
    const result = await this.run(async (page, args) => {
      await page.locator('#login-username').fill(args.username)
      await page.locator('#login-password').fill(args.password)
      const pending = page.waitForResponse(response => response.url().endsWith('/v1/auth/login'))
      await page.locator('.login-form__submit').click()
      const response = await pending
      return { status: response.status() }
    }, { username, password })
    if (result.status === 200) {
      this.authenticated = true
      await this.run(page => page.waitForURL(url => url.pathname !== '/login', { timeout: 15000 }))
      this.session = await this.readSession()
    }
    return result
  }
}

function routePath(page) {
  const ids = {
    'employee-detail': 1,
    'hr-movements-by-id': 1,
    'hr-contracts-by-id': 1,
    'payroll-run-detail': 1,
    'performance-cycle-detail': 1,
    'recruitment-candidates-by-id': 1,
    'workflow-case-detail': 1,
  }
  return page.path.includes(':id') ? page.path.replace(':id', String(ids[page.name] || 1)) : page.path
}

async function main() {
  const session = new Session('R32-no-role-matrix')
  const rows = []
  try {
    await session.connect()
    const login = await session.loginWithRedirect('demo.employee', mcpSession.composeEnv().DEMO_SEED_PASSWORD)
    if (login.status !== 200) throw new Error(`login failed: ${login.status}`)
    const identity = await session.readSession()
    for (const page of inventory.pages) {
      const apiPath = routePath(page)
      const publicEntry = ['login', 'forbidden', 'not-found'].includes(page.name)
      let finalPath = null
      let title = null
      let mainTextLength = 0
      let loadingCount = 0
      let navigationError = null
      const consoleOffset = session.rawConsole.length
      const pageErrorOffset = session.rawPageErrors.length
      try {
        await session.navigate(apiPath)
        const observation = await session.run(async browserPage => {
          await browserPage.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
          const main = browserPage.locator('#main-content')
          return {
            finalPath: new URL(browserPage.url()).pathname,
            title: await browserPage.title(),
            mainTextLength: await main.count() ? (await main.innerText()).trim().length : 0,
            loadingCount: await main.count()
              ? await main.locator('.el-loading-mask:visible, [aria-busy="true"]:visible').count()
              : 0,
          }
        })
        finalPath = observation.finalPath
        title = observation.title
        mainTextLength = observation.mainTextLength
        loadingCount = observation.loadingCount
      } catch (error) {
        navigationError = error.message
      }
      const consoleErrors = session.rawConsole
        .slice(consoleOffset)
        .filter(entry => entry.type === 'error')
        .map(entry => entry.text)
      const pageErrors = session.rawPageErrors.slice(pageErrorOffset)
      const clean = !navigationError
        && loadingCount === 0
        && consoleErrors.length === 0
        && pageErrors.length === 0
      let status
      let reason
      if (page.name === 'login') {
        status = clean && ['/workspace', '/account', '/forbidden'].includes(finalPath) ? 'PASS' : 'FAIL'
        reason = status === 'PASS' ? 'No-role account reached its authorized landing page' : 'No-role landing redirect failed'
      } else if (['forbidden', 'not-found'].includes(page.name)) {
        status = clean && finalPath === apiPath ? 'PASS' : 'FAIL'
        reason = status === 'PASS' ? 'Terminal base page rendered cleanly' : 'Terminal base page failed'
      } else if (!publicEntry) {
        status = clean && finalPath === '/forbidden' ? 'PASS' : 'FAIL'
        reason = status === 'PASS' ? 'No-business-role account was denied at the explicit boundary' : 'Denied route did not reach /forbidden cleanly'
      } else {
        status = clean && mainTextLength > 0 ? 'PASS' : 'FAIL'
        reason = status === 'PASS' ? 'Base page rendered cleanly' : 'Base page failed'
      }
      rows.push({
        roleCode: 'NO_BUSINESS_ROLE',
        actor: 'demo.employee',
        page: page.name,
        route: apiPath,
        expectedAllowed: publicEntry,
        status,
        reason,
        finalPath,
        title,
        mainTextLength,
        loadingCount,
        consoleErrors,
        pageErrors,
        navigationError,
      })
    }
  } finally {
    await session.close().catch(() => {})
  }
  const counts = rows.reduce((accumulator, row) => {
    accumulator[row.status] = (accumulator[row.status] || 0) + 1
    return accumulator
  }, {})
  const output = {
    generatedAt: new Date().toISOString(),
    run: 'R32_20261228_d4803aa2',
    commit: inventory.source.runtimeCommit,
    routes: inventory.pages.length,
    identity: {
      username: 'demo.employee',
      roles: [],
      pages: 0,
      actions: 0,
    },
    cleanup: session.cleanup || null,
    counts,
    rows,
  }
  fs.writeFileSync(path.join(__dirname, 'no-role-browser-audit.json'), `${JSON.stringify(output, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify({ counts, cleanup: output.cleanup })}\n`)
  if ((counts.FAIL || 0) > 0) process.exitCode = 1
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
