const fs = require('node:fs')
const path = require('node:path')
const { NativeSession } = require('./tools/native-session.cjs')
const mcpSession = require('./tools/mcp-session.cjs')
const { base } = mcpSession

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
  const route = process.argv[3] || '/hr/positions'
  if (!username) throw new Error('username argument required')
  const session = new Session('R32-spa-error-diagnostic')
  let result
  try {
    await session.connect()
    const login = await session.loginWithRedirect(username, mcpSession.composeEnv().DEMO_SEED_PASSWORD)
    if (login.status !== 200) throw new Error(`login failed: ${login.status}`)
    result = await session.run(async (page, args) => {
      const captured = await page.evaluate(() => {
        const app = document.querySelector('#app')?.__vue_app__
        window.__auditSpa = { errors: [], warnings: [], routerErrors: [] }
        app.config.errorHandler = (error, instance, info) => {
          window.__auditSpa.errors.push({
            name: error?.name || null,
            message: String(error?.message || error),
            stack: error?.stack || null,
            info,
            component: instance?.type?.name || instance?.type?.__name || null,
          })
        }
        app.config.warnHandler = (message, instance, trace) => {
          window.__auditSpa.warnings.push({
            message,
            trace,
            component: instance?.type?.name || instance?.type?.__name || null,
          })
        }
        const router = app.config.globalProperties.$router
        router.onError(error => {
          window.__auditSpa.routerErrors.push({
            name: error?.name || null,
            message: String(error?.message || error),
            stack: error?.stack || null,
          })
        })
        return { currentPath: router.currentRoute.value.path }
      })
      await page.evaluate(target => {
        const app = document.querySelector('#app').__vue_app__
        return app.config.globalProperties.$router.push(target)
      }, args.route)
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
      await page.waitForTimeout(10000)
      return {
        captured,
        finalPath: new URL(page.url()).pathname,
        title: await page.title(),
        mainHtml: await page.locator('#main-content').innerHTML(),
        mainText: await page.locator('#main-content').innerText(),
        bodyText: await page.locator('body').innerText(),
        audited: await page.evaluate(() => window.__auditSpa),
      }
    }, { route })
  } finally {
    await session.close().catch(() => {})
  }
  const output = {
    at: new Date().toISOString(),
    username,
    route,
    cleanup: session.cleanup || null,
    ...result,
  }
  fs.writeFileSync(path.join(__dirname, 'role-spa-error-diagnostic.json'), `${JSON.stringify(output, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify({
    finalPath: output.finalPath,
    mainLength: output.mainText.length,
    audited: output.audited,
    cleanup: output.cleanup,
  })}\n`)
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
