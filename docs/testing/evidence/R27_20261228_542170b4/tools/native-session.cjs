// Native Playwright audit adapter. It replaces only the MCP transport (connect/run/navigate/close)
// of the frozen McpSession and reuses its explicit credential login, strict API and own logout.
// Raw Console/pageerror text and screenshot bytes stay in process memory; this module writes no file.
const { McpSession, base } = require('./mcp-session.cjs')

const chrome =
  'D:/Develop/playwright-browsers/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe'
const coreModule = 'D:/Develop/playwright-mcp/node_modules/playwright-core'
const defaultActionDeadlineMs = 60000
const defaultCleanupDeadlineMs = 5000
const rawConsoleLimit = 100
const rawPageErrorsLimit = 50

const messages = {
  debug: 'Native debug logging must be inactive before launch',
  init: 'Native initialization failed; raw detail suppressed',
  unavailable: 'Native page is unavailable',
  failed: 'Native action failed; raw detail suppressed',
  timeout: 'Native action deadline exceeded',
  invalidUrl: 'Native URL is invalid; raw detail suppressed',
  crossOrigin: 'Native navigation must remain same-origin',
  maskRequired: 'Screenshot mask is required',
  maskUnavailable: 'Screenshot mask target is unavailable',
  loginHttp: 'Native login did not return HTTP 200',
  loginFailed: 'Native login failed; raw detail suppressed',
  reconnect: 'Native session cannot connect twice or after close',
}
const safeOpenMessages = new Set([
  ...Object.values(messages),
  'explicit credential required before login',
  'explicit actor required before login',
  'Authenticated actor verification failed; raw identity suppressed',
])

function compareOrigin(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return 'malformed'
  }
  return parsed.origin === base ? 'same' : 'foreign'
}

function normalizedWebSocketOrigin(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return 'malformed'
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') return 'foreign'
  const scheme = parsed.protocol === 'wss:' ? 'https:' : 'http:'
  let target
  try {
    // Rebuild from raw values: URL.protocol mutation is not reliable for ws/wss schemes.
    target = new URL(`${scheme}//${parsed.host}`)
  } catch {
    return 'malformed'
  }
  return target.origin === base ? 'same' : 'foreign'
}

class ActionDeadlineError extends Error {
  constructor() {
    super(messages.timeout)
    this.name = 'ActionDeadlineError'
  }
}

class NativeSession extends McpSession {
  constructor(label, options = {}) {
    super(label)
    this.browserType = options.browserType
    this.browser = null
    this.context = null
    this.page = null
    this.rawConsole = []
    this.rawPageErrors = []
    this.actionDeadlineMs = defaultActionDeadlineMs
    this.cleanupDeadlineMs = defaultCleanupDeadlineMs
    this.contextCloseUnverified = false
    this.browserCloseUnverified = false
    this.closed = false
    this.cleanupInProgress = false
    this.revocationSettled = false
    this.shutdownPromise = null
    this.onConsole = null
    this.onPageError = null
  }

  resolveBrowserType() {
    // The installed package entry is loaded only here, inside a real connect without an injected fake.
    return this.browserType || require(coreModule).chromium
  }

  async connect() {
    if (process.env.DEBUG || process.env.PWDEBUG || process.env.NODE_DEBUG) {
      throw new Error(messages.debug)
    }
    if (this.closed || this.shutdownPromise || this.browser || this.context || this.page) {
      throw new Error(messages.reconnect)
    }
    try {
      const type = this.resolveBrowserType()
      this.browser = await type.launch({ executablePath: chrome, headless: true })
      this.context = await this.browser.newContext({
        baseURL: base,
        timezoneId: 'Asia/Singapore',
        viewport: { width: 1440, height: 960 },
        acceptDownloads: false,
        serviceWorkers: 'block',
      })
      this.context.setDefaultTimeout(5000)
      this.context.setDefaultNavigationTimeout(20000)
      await this.context.route('**/*', async route => {
        if (compareOrigin(route.request().url()) === 'same') await route.continue()
        else await route.abort('blockedbyclient')
      })
      await this.context.routeWebSocket('**', async webSocket => {
        if (normalizedWebSocketOrigin(webSocket.url()) === 'same') await webSocket.connectToServer()
        else await webSocket.close()
      })
      const page = await this.context.newPage()
      this.page = page
      this.onConsole = message => {
        if (this.closed || this.page !== page || this.rawConsole.length >= rawConsoleLimit) return
        let entry
        try {
          entry = { type: message.type(), text: message.text() }
        } catch {
          entry = { type: 'unknown', text: '' }
        }
        this.rawConsole.push(entry)
      }
      this.onPageError = error => {
        if (this.closed || this.page !== page || this.rawPageErrors.length >= rawPageErrorsLimit) return
        let text
        try {
          text = String(error?.message ?? error)
        } catch {
          text = ''
        }
        this.rawPageErrors.push(text)
      }
      page.on('console', this.onConsole)
      page.on('pageerror', this.onPageError)
      return this
    } catch {
      await this.close()
      throw new Error(messages.init)
    }
  }

  async run(fn, args = {}) {
    const page = this.page
    if (!page) throw new Error(messages.unavailable)
    let timer
    let action
    const deadlineMs = this.cleanupInProgress ? this.cleanupDeadlineMs : this.actionDeadlineMs
    const deadline = new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new ActionDeadlineError()), deadlineMs)
    })
    try {
      action = Promise.resolve().then(() => fn(page, args))
      return await Promise.race([action, deadline])
    } catch (error) {
      if (error instanceof ActionDeadlineError || error?.name === 'ActionDeadlineError') {
        if (!this.cleanupInProgress) {
          // The action may still be pending: revoke first, then cut context/browser under bounds.
          await this.terminateUndersupervised()
        }
        throw new Error(messages.timeout)
      }
      const masked = new Error(messages.failed)
      if (error?.message === messages.maskUnavailable) masked.maskUnavailable = true
      throw masked
    } finally {
      clearTimeout(timer)
      // Late settle/reject of an abandoned action is observed here and can never escape.
      if (action) action.catch(() => {})
    }
  }

  async terminateUndersupervised() {
    return this.shutdown('timeout')
  }

  async shutdown(mode) {
    if (this.shutdownPromise) return this.shutdownPromise
    this.closed = true
    this.proc = null
    this.shutdownPromise = (async () => {
      this.cleanupInProgress = true
      try {
        if (!this.revocationSettled) {
          this.revocationSettled = true
          try {
            await this.revokeOwnSession()
          } catch {
            if (!this.cleanup && (this.loginAttempted || this.authenticated)) {
              this.cleanup = { logoutHttp: null, meHttp: null, revoked: false,
                reason: 'Logout verification unavailable' }
            }
          }
        }
      } finally {
        this.cleanupInProgress = false
      }
      const evidence = await this.closeResources()
      if (mode === 'timeout') this.cleanupUndersupervised = evidence
      return evidence
    })()
    return this.shutdownPromise
  }

  async boundedClose(resource) {
    let timer
    const closing = Promise.resolve().then(() => resource.close())
    closing.catch(() => {})
    try {
      return await Promise.race([
        closing.then(() => true, () => false),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), this.cleanupDeadlineMs) }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  async closeResources() {
    const page = this.page
    if (page && typeof page.off === 'function') {
      try { if (this.onConsole) page.off('console', this.onConsole) } catch {}
      try { if (this.onPageError) page.off('pageerror', this.onPageError) } catch {}
    }
    this.onConsole = null
    this.onPageError = null
    const context = this.context
    const browser = this.browser
    this.page = null
    this.context = null
    this.browser = null
    const evidence = { contextClosed: true, browserClosed: true }
    if (context) {
      const closed = await this.boundedClose(context)
      if (!closed) {
        evidence.contextClosed = false
        this.contextCloseUnverified = true
      }
    }
    if (browser) {
      const closed = await this.boundedClose(browser)
      if (!closed) {
        evidence.browserClosed = false
        this.browserCloseUnverified = true
      }
    }
    this.rawConsole.length = 0
    this.rawPageErrors.length = 0
    return evidence
  }

  async navigate(url) {
    if (typeof url !== 'string') throw new Error(messages.invalidUrl)
    let target
    try {
      target = new URL(url, base)
    } catch {
      throw new Error(messages.invalidUrl)
    }
    if (target.origin !== base) throw new Error(messages.crossOrigin)
    return this.run(page => page.goto(target.href, { waitUntil: 'domcontentloaded' }))
  }

  async safeScreenshot(selectors) {
    if (!Array.isArray(selectors) || selectors.length === 0) throw new Error(messages.maskRequired)
    try {
      return await this.run(async page => {
        const mask = selectors.map(selector => page.locator(selector))
        const usable = []
        for (const locator of mask) {
          let count = 0
          let box = null
          try {
            count = await locator.count()
            box = count >= 1 ? await locator.boundingBox() : null
          } catch {
            count = 0
            box = null
          }
          if (!(count >= 1) || !box || !(box.width > 0) || !(box.height > 0)) {
            throw new Error(messages.maskUnavailable)
          }
          usable.push(locator)
        }
        return page.screenshot({ type: 'png', mask: usable, maskColor: '#101827' })
      })
    } catch (error) {
      if (error?.maskUnavailable) throw new Error(messages.maskUnavailable)
      throw error
    }
  }

  consoleProjection() {
    return {
      total: this.rawConsole.length,
      errors: this.rawConsole.filter(entry => entry.type === 'error').length,
      warnings: this.rawConsole.filter(entry => entry.type === 'warning').length,
      pageErrors: this.rawPageErrors.length,
    }
  }

  async close() {
    await this.shutdown('close')
  }
}

function cleanupSnapshot(cleanup) {
  if (!cleanup) return null
  const snapshot = {
    logoutHttp: cleanup.logoutHttp ?? null,
    meHttp: cleanup.meHttp ?? null,
    revoked: cleanup.revoked === true,
  }
  if (cleanup.reason === 'Logout verification unavailable') snapshot.reason = cleanup.reason
  return snapshot
}

async function openNativeSession(label, actor, credential, options = {}) {
  // Explicit only: reject before creating any transport so nothing is launched or revoked impersonally.
  if (typeof actor !== 'string' || actor.length === 0) throw new Error('explicit actor required before login')
  if (typeof credential !== 'string' || credential.length === 0) {
    throw new Error('explicit credential required before login')
  }
  const session = new NativeSession(label, options)
  try {
    await session.connect()
    const result = await session.login(actor, credential)
    if (!result || result.status !== 200) {
      throw new Error(messages.loginHttp)
    }
    return session
  } catch (error) {
    try { await session.close() } catch {}
    const out = error && typeof error.message === 'string' && safeOpenMessages.has(error.message)
      ? error : new Error(messages.loginFailed)
    out.cleanup = cleanupSnapshot(session.cleanup)
    throw out
  }
}

module.exports = { NativeSession, openNativeSession }
