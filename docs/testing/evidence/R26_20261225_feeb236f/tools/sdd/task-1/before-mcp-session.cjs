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
        reject(new Error(`timeout:${method}`))
      }, 120000)
      this.active.set(id, msg => {
        clearTimeout(timer)
        if (msg.error) reject(new Error(`MCP ${msg.error.code}: ${msg.error.message}`))
        else resolve(msg)
      })
      this.send({ id, method, params })
    })
  }

  async call(name, args = {}) {
    if (!this.tools.includes(name)) throw new Error(`MCP tool unavailable: ${name}`)
    const msg = await this.rpc('tools/call', { name, arguments: args })
    const result = msg.result
    const text = (result.content || [])
      .filter(c => c.type === 'text')
      .map(c => c.text)
      .join('\n')
    if (result.isError) throw new Error(`MCP ${name} error: ${text.slice(0, 400)}`)
    return text
  }

  async run(fn, args = {}) {
    const code = `async page => { const f = (${fn.toString()}); return await f(page, ${JSON.stringify(args)}); }`
    const text = await this.call('browser_run_code_unsafe', { code })
    const body = text.split('### Result\n')[1]?.split('\n###')[0]?.trim()
    if (!body) throw new Error('MCP result parse failed; raw tool code suppressed to protect credentials')
    return JSON.parse(body)
  }

  async navigate(url) {
    return this.call('browser_navigate', { url })
  }

  async login(username, credential) {
    if (typeof credential !== 'string' || !credential.length) {
      throw new Error('explicit credential required before login')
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
    }
    return result
  }

  async readSession() {
    return this.run(async page => {
      const { me, perms } = await page.evaluate(async () => {
        const call = async path => {
          const r = await fetch(path, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
          const j = await r.json().catch(() => null)
          return { http: r.status, j }
        }
        return { me: await call('/v1/me'), perms: await call('/v1/me/permissions') }
      })
      const data = me.j?.data || {}
      const p = perms.j?.data || {}
      return {
        meHttp: me.http,
        permsHttp: perms.http,
        roles: (p.roles || []).map(r => (typeof r === 'string' ? r : r.code)),
        privileged: !!data.is_privileged,
        usernameMatches: typeof data.username === 'string' && data.username.length > 0,
        pages: (p.accessible_pages || []).map(x => x.page_code || x.code || x),
        nav: await page.locator('a.nav-link').evaluateAll(a => a.map(x => x.getAttribute('href'))),
        actionCodes: p.action_codes || [],
        capabilities: [...new Set((p.grants || []).map(g => g.capability_code || g.capability || g.code).filter(Boolean))],
        title: await page.title(),
        path: new URL(page.url()).pathname,
      }
    })
  }

  async api(method, apiPath, options = {}) {
    return this.run(
      async (page, args) => {
        return await page.evaluate(async args => {
          const method = args.method.toUpperCase()
          let csrf = null
          if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && args.csrf !== false) {
            const c = await fetch('/v1/auth/csrf', {
              headers: { Accept: 'application/json' },
              credentials: 'same-origin',
            })
            csrf = (await c.json().catch(() => null))?.data?.csrf_token || null
          }
          const headers = { Accept: 'application/json', ...(args.headers || {}) }
          if (csrf) headers['X-CSRF-Token'] = csrf
          if (args.body !== undefined && args.body !== null && !args.rawBody) {
            headers['Content-Type'] = 'application/json'
          }
          const started = performance.now()
          let response
          try {
            response = await fetch(args.path, {
              method,
              headers,
              credentials: 'same-origin',
              body:
                args.body === undefined || args.body === null
                  ? undefined
                  : args.rawBody
                    ? args.body
                    : JSON.stringify(args.body),
            })
          } catch (error) {
            return {
              method,
              path: args.path,
              networkError: String(error?.name || 'NETWORK_ERROR'),
              ms: Math.round(performance.now() - started),
            }
          }
          const elapsed = Math.round(performance.now() - started)
          const contentType = response.headers.get('content-type') || ''
          if (contentType.includes('json')) {
            const json = await response.json().catch(() => null)
            return {
              method,
              path: args.path,
              http: response.status,
              code: json?.code || null,
              message: json?.message || null,
              requestId: json?.request_id || null,
              data: json?.data ?? null,
              ms: elapsed,
            }
          }
          const buf = new Uint8Array(await response.arrayBuffer())
          const digest = await crypto.subtle.digest('SHA-256', buf)
          const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
          return {
            method,
            path: args.path,
            http: response.status,
            contentType,
            bytes: buf.byteLength,
            sha256: hex,
            ms: elapsed,
          }
        }, args)
      },
      {
        method,
        path: apiPath,
        body: options.body,
        headers: options.headers || {},
        csrf: options.csrf !== false,
        rawBody: !!options.rawBody,
      },
    )
  }

  async close() {
    if (!this.proc) return
    // Closing Chromium is not server-side logout. Revoke only this isolated session.
    if (this.loginAttempted || this.authenticated) {
      let logout, me
      try { logout = await this.api('POST', '/v1/auth/logout', { body: {} }) } catch {}
      // Always verify, even when logout failed or the login result was ambiguous.
      try { me = await this.api('GET', '/v1/me') } catch {}
      this.cleanup = { logoutHttp: logout?.http ?? null, meHttp: me?.http ?? null,
        revoked: me?.http === 401 }
      if (!this.cleanup.revoked) this.cleanup.reason = 'Logout verification unavailable'
    }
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
