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
  const session = new Session('R32-runtime-error-diagnostic')
  const transport = []
  let result
  try {
    await session.connect()
    const login = await session.loginWithRedirect(username, mcpSession.composeEnv().DEMO_SEED_PASSWORD)
    if (login.status !== 200) throw new Error(`login failed: ${login.status}`)
    await session.run(async page => {
      await page.addInitScript(() => {
        window.__auditRuntime = { errors: [], rejections: [], console: [] }
        window.addEventListener('error', event => {
          window.__auditRuntime.errors.push({
            message: event.message,
            filename: event.filename,
            lineno: event.lineno,
            colno: event.colno,
            stack: event.error?.stack || null,
          })
        })
        window.addEventListener('unhandledrejection', event => {
          window.__auditRuntime.rejections.push({
            name: event.reason?.name || null,
            message: String(event.reason?.message || event.reason),
            stack: event.reason?.stack || null,
          })
        })
        const originalError = console.error.bind(console)
        console.error = (...args) => {
          window.__auditRuntime.console.push(args.map(value => {
            if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack }
            try {
              return typeof value === 'string' ? value : JSON.parse(JSON.stringify(value))
            } catch {
              return String(value)
            }
          }))
          originalError(...args)
        }
      })
      page.on('response', response => {
        if (!response.url().startsWith(`${base}/v1/`)) return
        transport.push({ path: new URL(response.url()).pathname, status: response.status() })
      })
    })
    await session.navigate(route)
    result = await session.run(async page => {
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
      await page.waitForTimeout(10000)
      const runtime = await page.evaluate(() => window.__auditRuntime || null)
      return {
        finalPath: new URL(page.url()).pathname,
        title: await page.title(),
        mainHtml: await page.locator('#main-content').innerHTML(),
        mainText: await page.locator('#main-content').innerText(),
        bodyText: await page.locator('body').innerText(),
        runtime,
        routerDebug: await page.evaluate(() => {
          const app = document.querySelector('#app')?.__vue_app__
          const router = app?.config?.globalProperties?.$router
          const current = router?.currentRoute?.value
          return current
            ? {
                name: current.name,
                path: current.path,
                matched: current.matched.map(record => ({
                  name: record.name,
                  path: record.path,
                  componentKeys: Object.keys(record.components || {}),
                  defaultType: typeof record.components?.default,
                  defaultName: record.components?.default?.name || record.components?.default?.__name || null,
                })),
              }
            : null
        }),
        componentDebug: await page.evaluate(() => {
          const appElement = document.querySelector('#app')
          const boundaryElement = document.querySelector('.page-error-boundary')
          const rootInstance = appElement?.__vue_app__?._instance
          const describe = vnode => vnode
            ? {
                typeName: vnode.type?.name || vnode.type?.__name || null,
                typeKind: typeof vnode.type,
                componentName: vnode.component?.type?.name || vnode.component?.type?.__name || null,
                children: Array.isArray(vnode.children) ? vnode.children.length : null,
                hasComponent: Boolean(vnode.component),
              }
            : null
          return {
            appElementKeys: appElement ? Object.getOwnPropertyNames(appElement).filter(key => key.includes('vue')) : [],
            boundaryElementKeys: boundaryElement
              ? Object.getOwnPropertyNames(boundaryElement).filter(key => key.includes('vue'))
              : [],
            root: describe(rootInstance?.subTree),
            shell: [...(appElement?.__vue_app__?._instance?.subTree?.children || [])]
              .filter(child => child && typeof child === 'object')
              .map(describe),
          }
        }),
      }
    })
  } finally {
    await session.close().catch(() => {})
  }
  const output = {
    at: new Date().toISOString(),
    username,
    route,
    transport,
    cleanup: session.cleanup || null,
    ...result,
  }
  fs.writeFileSync(path.join(__dirname, 'role-runtime-error-diagnostic.json'), `${JSON.stringify(output, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify({
    finalPath: output.finalPath,
    mainLength: output.mainText.length,
    transport,
    runtime: output.runtime,
    cleanup: output.cleanup,
  })}\n`)
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
