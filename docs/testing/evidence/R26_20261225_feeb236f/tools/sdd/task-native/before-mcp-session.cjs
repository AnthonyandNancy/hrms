// Real-browser helper backed by @playwright/mcp over stdio.
// It keeps one isolated browser context per actor and never writes credentials,
// cookies, bearer tokens, CSRF tokens or raw response bodies to evidence.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const readline = require('node:readline')

const root = path.resolve(__dirname, '../../../../..')
const base = 'http://localhost:5180'
const cli = 'D:/Develop/playwright-mcp/node_modules/@playwright/mcp/cli.js'
const chrome =
  'D:/Develop/playwright-browsers/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe'

function composeEnv() {
  const text = fs.readFileSync(path.join(root, 'deploy/compose/.env'), 'utf8')
  return Object.fromEntries(
    text
      .split(/\r?\n/)
      .filter(line => /^[A-Z0-9_]+=/.test(line))
      .map(line => {
        const i = line.indexOf('=')
        return [line.slice(0, i), line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')]
      }),
  )
}

function newIdempotencyKey(prefix = 'r26') {
  return `${prefix}-${crypto.randomUUID()}`
}

class McpSession {
  constructor(label) {
    this.label = label
    this.proc = null
    this.active = new Map()
    this.nextId = 0
    this.tools = []
    this.session = null
  }

  async connect() {
    this.proc = spawn(
      process.execPath,
      [
        cli,
        '--isolated',
        '--headless',
        '--no-webmcp',
        '--codegen',
        'none',
        '--snapshot-mode',
        'none',
        '--caps',
        'devtools',
        '--executable-path',
        chrome,
        '--viewport-size',
        '1440x960',
        '--allowed-origins',
        base,
        '--timeout-action',
        '5000',
        '--timeout-navigation',
        '20000',
      ],
      { cwd: root, stdio: ['pipe', 'pipe', 'ignore'] },
    )
    readline.createInterface({ input: this.proc.stdout }).on('line', line => {
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        return
      }
      const resolve = this.active.get(msg.id)
      if (resolve) {
        this.active.delete(msg.id)
        resolve(msg)
      }
    })
    await this.rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'R26-audit', version: '1.0' },
    })
    this.send({ method: 'notifications/initialized' })
    const listed = await this.rpc('tools/list', {})
    this.toolDefinitions = listed.result.tools; this.tools = this.toolDefinitions.map(t => t.name)
    return this
  }

  send(msg) {
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
  }

  rpc(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId
      const timer = setTimeout(() => {
        this.active.delete(id)
        reject(new Error('MCP RPC timeout; raw method suppressed'))
      }, 120000)
      this.active.set(id, msg => {
        clearTimeout(timer)
        if (msg.error) reject(new Error('MCP RPC error; raw detail suppressed'))
        else resolve(msg)
      })
      this.send({ id, method, params })
    })
  }

  async call(name, args = {}) {
    if (!this.tools.includes(name)) throw new Error('MCP tool unavailable; raw name suppressed')
    const msg = await this.rpc('tools/call', { name, arguments: args })
    const result = msg.result
    const text = (result.content || [])
      .filter(c => c.type === 'text')
      .map(c => c.text)
      .join('\n')
    if (result.isError) throw new Error('MCP tool error; raw detail suppressed')
    return text
  }

  async run(fn, args = {}) {
    const code = `async page => { const f = (${fn.toString()}); return await f(page, ${JSON.stringify(args)}); }`
    const text = await this.call('browser_run_code_unsafe', { code })
    const body = text.split('### Result\n')[1]?.split('\n###')[0]?.trim()
    if (!body) throw new Error('MCP result parse failed; raw tool code suppressed to protect credentials')
    try { return JSON.parse(body) } catch {
      throw new Error('MCP result parse failed; raw fragment suppressed')
    }
  }

  async navigate(url) {
    return this.call('browser_navigate', { url })
  }

  async login(username, credential) {
    if (typeof credential !== 'string' || !credential.length) {
      throw new Error('explicit credential required before login')
    }
    if (typeof username !== 'string' || !username.length) {
      throw new Error('explicit actor required before login')
    }
    this.expectedUsername = username
    this.loginAttempted = true
    await this.navigate(`${base}/login?redirect=%2Faccount`)
    const result = await this.run(async (page, args) => {
      const input = page.locator('#login-username')
      await input.waitFor({ state: 'visible', timeout: 12000 })
      await input.fill(args.username)
      await page.locator('#login-password').fill(args.credential)
      const pending = page.waitForResponse(r => r.url().endsWith('/v1/auth/login'), { timeout: 20000 })
      await page.locator('.login-form__submit').click()
      const response = await pending
      let code = null
      try { code = (await response.json())?.code } catch {}
      return { status: response.status(), code }
    }, { username, credential })
    if (result.status === 200) {
      // Record success before navigation; any ambiguous attempt must also be revoked.
      this.authenticated = true
      await this.run(async page => {
        await page.waitForURL(url => url.pathname === '/account', { timeout: 15000 })
        await page.locator('#main-content').waitFor({ state: 'visible', timeout: 15000 })
        return true
      })
      this.session = await this.readSession()
      if (!this.session.usernameMatches) {
        throw new Error('Authenticated actor verification failed; raw identity suppressed')
      }
    }
    return result
  }

  async readSession() {
    const me = await this.api('GET', '/v1/me')
    const perms = await this.api('GET', '/v1/me/permissions')
    const data = me.data || {}, p = perms.data || {}
    const ui = await this.run(async page => ({
      nav: await page.locator('a.nav-link').evaluateAll(a => a.map(x => x.getAttribute('href'))),
      title: await page.title(),
      path: new URL(page.url()).pathname,
    }))
    // A missing or empty identity on either side must never satisfy the equality check.
    const actor = typeof this.expectedUsername === 'string' && this.expectedUsername.length > 0
    return {
      meHttp: me.http,
      permsHttp: perms.http,
      userId: data.id ?? null,
      roles: (p.roles || []).map(r => (typeof r === 'string' ? r : r.code)),
      privileged: !!data.is_privileged,
      usernameMatches: actor && typeof data.username === 'string' && data.username.length > 0 &&
        data.username === this.expectedUsername,
      pages: (p.accessible_pages || []).map(x => x.page_code || x.code || x),
      nav: ui.nav,
      actionCodes: p.action_codes || [],
      capabilities: [...new Set((p.grants || []).map(g => g.capability_code || g.capability || g.code).filter(Boolean))],
      title: ui.title,
      path: ui.path,
    }
  }

  async api(method, apiPath, options = {}) {
    const verbs = ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']
    if (typeof method !== 'string' || !verbs.includes(method.toUpperCase())) {
      throw new Error('API method is outside the audit allowlist')
    }
    if (typeof apiPath !== 'string' || !apiPath.startsWith('/v1/') ||
        /[\u0000-\u0020\u007f\\#]/.test(apiPath)) {
      throw new Error('API path must stay on the /v1/ same-origin surface')
    }
    let target
    try { target = new URL(apiPath, base) } catch {
      throw new Error('API path is invalid; raw input suppressed')
    }
    if (target.origin !== base || !target.pathname.startsWith('/v1/') ||
        target.pathname !== apiPath.split('?')[0]) {
      throw new Error('API path normalization is not allowed')
    }
    const timeoutMs = options.timeoutMs ?? 15000
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
      throw new Error('API timeout must be between 1 and 30000 ms')
    }
    return this.run(async (page, args) => page.evaluate(async args => {
      const started = performance.now()
      // AbortSignal.timeout requires integers; the contract permits finite fractions.
      const signal = AbortSignal.timeout(Math.ceil(args.timeoutMs))
      let timer, response, expired = false
      const checkDeadline = () => {
        if (expired) throw new DOMException('Audit deadline exceeded', 'TimeoutError')
        signal.throwIfAborted()
      }
      const deadline = new Promise((resolve, reject) => {
        timer = setTimeout(() => {
          expired = true
          reject(new DOMException('Audit deadline exceeded', 'TimeoutError'))
        }, args.timeoutMs)
      })
      const request = async () => {
        const headers = { Accept: 'application/json', ...args.headers }
        if (!['GET', 'HEAD', 'OPTIONS'].includes(args.method) && args.csrf) {
          const csrfResponse = await fetch('/v1/auth/csrf', {
            headers: { Accept: 'application/json' }, credentials: 'same-origin', signal, redirect: 'error',
          })
          checkDeadline()
          const token = (await csrfResponse.json().catch(() => null))?.data?.csrf_token
          checkDeadline()
          if (token) headers['X-CSRF-Token'] = token
        }
        if (args.body != null && !args.rawBody) headers['Content-Type'] = 'application/json'
        checkDeadline()
        response = await fetch(args.path, {
          method: args.method, headers, credentials: 'same-origin', signal, redirect: 'error',
          body: args.body == null ? undefined : args.rawBody ? args.body : JSON.stringify(args.body),
        })
        checkDeadline()
        const contentType = response.headers.get('content-type') || ''
        if (contentType.includes('json')) {
          let json, jsonParseError = false
          try { json = await response.json() } catch (error) {
            checkDeadline()
            jsonParseError = true
          }
          checkDeadline()
          return { method: args.method, path: args.path, http: response.status,
            code: json?.code ?? null, message: json?.message ?? null,
            requestId: json?.request_id ?? null, data: json?.data ?? null, jsonParseError }
        }
        const buf = new Uint8Array(await response.arrayBuffer())
        checkDeadline()
        const digest = await crypto.subtle.digest('SHA-256', buf)
        checkDeadline()
        return { method: args.method, path: args.path, http: response.status, contentType,
          bytes: buf.byteLength, sha256: [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('') }
      }
      try {
        return { ...(await Promise.race([request(), deadline])), ms: Math.round(performance.now() - started) }
      } catch (error) {
        const kind = ['AbortError', 'TimeoutError', 'TypeError'].includes(error?.name) ? error.name : 'NETWORK_ERROR'
        return { method: args.method, path: args.path, http: response?.status ?? null,
          networkError: kind, ms: Math.round(performance.now() - started) }
      } finally { clearTimeout(timer) }
    }, args), { method: method.toUpperCase(), path: apiPath, body: options.body,
      headers: options.headers || {}, csrf: options.csrf !== false,
      rawBody: !!options.rawBody, timeoutMs })
  }

  async close() {
    if (!this.proc) {
      // No transport means no revocation proof; never downgrade a cleanup that already verified.
      if (!this.cleanup && (this.loginAttempted || this.authenticated)) this.cleanup = {
        logoutHttp: null, meHttp: null, revoked: false, reason: 'Logout verification unavailable',
      }
      return
    }
    // Closing Chromium is not server-side logout. Revoke only this isolated session.
    await this.revokeOwnSession()
    try {
      await this.call('browser_close', {})
    } catch {}
    try {
      this.proc.stdin.end()
    } catch {}
    try {
      this.proc.kill()
    } catch {}
    this.proc = null
  }

  async revokeOwnSession() {
    if (!this.loginAttempted && !this.authenticated) return
    let logout, me
    try { logout = await this.api('POST', '/v1/auth/logout', { body: {} }) } catch {}
    // Always verify, even when logout failed or the login result was ambiguous.
    try { me = await this.api('GET', '/v1/me') } catch {}
    this.cleanup = { logoutHttp: logout?.http ?? null, meHttp: me?.http ?? null, revoked: me?.http === 401 }
    if (!this.cleanup.revoked) this.cleanup.reason = 'Logout verification unavailable'
    return this.cleanup
  }
}

async function openSession(label, loginAs, credential) {
  const session = new McpSession(label)
  try {
    await session.connect()
    if (loginAs) {
      const login = await session.login(loginAs, credential)
      if (login.status !== 200) {
        throw new Error(`login failed for ${label}: HTTP ${login.status} ${login.code || ''}`)
      }
    }
    return session
  } catch (error) {
    await session.close()
    throw error
  }
}

module.exports = { McpSession, openSession, base, root, composeEnv, newIdempotencyKey }
