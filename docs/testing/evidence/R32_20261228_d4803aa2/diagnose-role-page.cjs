const fs = require('node:fs')
const path = require('node:path')
const { NativeSession } = require('./tools/native-session.cjs')
const { composeEnv, base } = require('./tools/mcp-session.cjs')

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

async function main() {
  const username = process.argv[2]
  if (!username) throw new Error('username argument required')
  const routes = process.argv.slice(3).filter(Boolean)
  const targetRoutes = routes.length > 0
    ? routes
    : ['/hr/positions', '/hr/movements', '/hr/contracts']
  const session = new Session('R32-role-diagnostic')
  const rows = []
  try {
    await session.connect()
    const login = await session.loginWithRedirect(username, composeEnv().DEMO_SEED_PASSWORD)
    if (login.status !== 200) throw new Error(`login failed: ${login.status}`)
    const identity = await session.readSession()
    for (const apiPath of targetRoutes) {
      const transport = []
      const responseLog = []
      const responseBodies = []
      const consoleErrors = []
      const consoleOffset = session.rawConsole.length
      await session.run(async (page, args) => {
        page.on('response', (response) => {
          if (!response.url().startsWith(`${args.base}/v1/`)) return
          responseLog.push({ path: new URL(response.url()).pathname, status: response.status() })
          if (new URL(response.url()).pathname === '/v1/positions' || new URL(response.url()).pathname === '/v1/departments') {
            void response.json().then((body) => {
              responseBodies.push({
                path: new URL(response.url()).pathname,
                status: response.status(),
                keys: Object.keys(body?.data || {}),
                firstKeys: Array.isArray(body?.data?.items) && body.data.items[0]
                  ? Object.keys(body.data.items[0])
                  : [],
              })
            }).catch(() => {})
          }
          if (response.status() >= 400) {
            transport.push({ path: new URL(response.url()).pathname, status: response.status() })
          }
        })
      }, { base })
      await session.navigate(apiPath)
      const detail = await session.run(async page => {
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
        await page.waitForTimeout(10000)
        const main = page.locator('#main-content')
        return {
          finalPath: new URL(page.url()).pathname,
          title: await page.title(),
          bodyText: (await page.locator('body').innerText()).slice(0, 2500),
          mainCount: await main.count(),
          mainText: await main.innerText().catch(() => ''),
          mainHtml: (await main.innerHTML().catch(() => '')).slice(0, 3500),
          h1: await page.locator('h1').allTextContents(),
          errors: await page.locator('[role="alert"], .el-alert--error').allTextContents(),
          loading: await page.locator('.el-loading-mask:visible, [aria-busy="true"]:visible').count(),
          resources: await page.evaluate(() => performance.getEntriesByType('resource')
            .map(entry => new URL(entry.name).pathname)
            .filter(name => name.startsWith('/assets/'))),
          boundaryDebug: await page.evaluate(() => {
            const element = document.querySelector('.page-error-boundary')
            const instance = element?.__vueParentComponent
            if (!instance) return null
            const setupState = instance.setupState || {}
            return {
              typeName: instance.type?.name || instance.type?.__name || null,
              setupKeys: Object.keys(setupState),
              errorName: setupState.error?.name || null,
              errorMessage: setupState.error?.message || null,
              requestId: setupState.requestId || null,
              chunkLoadFailed: setupState.chunkLoadFailed || false,
              childTypeName: instance.subTree?.type?.name || instance.subTree?.type?.__name || null,
              childType: typeof instance.subTree?.type === 'string' ? instance.subTree.type : null,
            }
          }),
        }
      })
      const messages = session.rawConsole.slice(consoleOffset)
      rows.push({
        apiPath,
        identity: { pages: identity.pages, actions: identity.actionCodes.length },
        transport,
        responseLog,
        responseBodies,
        console: messages,
        ...detail,
      })
      process.stdout.write(`captured ${apiPath}\n`)
    }
  } finally {
    await session.close().catch(() => {})
  }
  const output = {
    at: new Date().toISOString(),
    username,
    cleanup: session.cleanup || null,
    rows,
  }
  fs.writeFileSync(path.join(__dirname, 'role-page-diagnostic.json'), `${JSON.stringify(output, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify({ rows: rows.map(row => ({ path: row.apiPath, finalPath: row.finalPath, mainLength: row.mainText.length, transport: row.transport })), cleanup: output.cleanup })}\n`)
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
