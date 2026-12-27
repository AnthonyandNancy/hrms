const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const nativeTimeout = setTimeout

// Execute the real helper. Block process creation and replace only the private env boundary.
function loadIsolated(fetchImpl) {
  const module = { exports: {} }
  const fakeFs = { readFileSync: () => 'DEMO_SEED_PASSWORD=UNIT_FAKE_FALLBACK' }
  const context = { module, exports: module.exports, __dirname,
    process, URL, performance, AbortSignal, DOMException, fetch: fetchImpl,
    setTimeout: (fn, ms, ...args) => nativeTimeout(fn, ms > 1000 ? 0 : ms, ...args), clearTimeout,
    require: name => name === 'node:fs' ? fakeFs : name === 'node:child_process'
      ? { spawn: () => { throw new Error('UNIT_PROCESS_FORBIDDEN') } } : require(name) }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'mcp-session.cjs'), 'utf8'), context,
    { filename: 'mcp-session.cjs' })
  return module.exports
}
function disposable(Session) {
  const session = new Session('UNIT_ACTOR')
  const events = []
  session.proc = { stdin: { end() {} }, kill() { events.push('KILL') } }
  session.call = async () => 'UNIT_BROWSER_CLOSED'
  session.api = async (method, url) => { events.push(`${method} ${url}`); return { http: url.endsWith('/logout') ? 204 : 401 } }
  return { session, events }
}
function fakeLoginPage() {
  const locator = { waitFor: async () => {}, fill: async () => {}, click: async () => {} }
  return { locator: () => locator,
    waitForResponse: async () => ({ status: () => 200, json: async () => ({ code: 'OK', message: 'OK', request_id: 'UNIT-REQ', data: {} }) }),
    waitForURL: async () => { throw new Error('UNIT_NAV_TIMEOUT') }, waitForLoadState: async () => {} }
}

test('explicit credentials are required before any login action', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.navigate = async () => {}
  session.run = async () => ({ status: 400, code: 'UNIT_FAKE' })
  await assert.rejects(session.login('UNIT_USER'), /explicit credential/i)
})
test('HTTP 200 followed by navigation failure still revokes the own session', async () => {
  const { McpSession } = loadIsolated()
  const { session, events } = disposable(McpSession)
  session.navigate = async () => {}
  session.run = (fn, args) => fn(fakeLoginPage(), args)
  await assert.rejects(session.login('UNIT_USER', 'UNIT_FAKE_CREDENTIAL'), /UNIT_NAV_TIMEOUT/)
  await session.close()
  assert.equal(session.cleanup?.revoked, true)
  assert.deepEqual(events, ['POST /v1/auth/logout', 'GET /v1/me', 'KILL'])
})
test('ambiguous login transport failure still attempts logout and me verification', async () => {
  const { McpSession } = loadIsolated()
  const { session, events } = disposable(McpSession)
  session.navigate = async () => {}
  session.run = async () => { throw new Error('UNIT_AMBIGUOUS_LOGIN') }
  await assert.rejects(session.login('UNIT_USER', 'UNIT_FAKE_CREDENTIAL'), /UNIT_AMBIGUOUS_LOGIN/)
  await session.close()
  assert.equal(session.cleanup?.revoked, true)
  assert.deepEqual(events, ['POST /v1/auth/logout', 'GET /v1/me', 'KILL'])
})
test('rate-limited login is returned without automatic retries', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  let attempts = 0
  session.navigate = async () => {}
  session.run = async () => { attempts++; return { status: 429, code: 'RATE_LIMITED' } }
  const result = await session.login('UNIT_USER', 'UNIT_FAKE_CREDENTIAL')
  assert.equal(result.status, 429)
  assert.equal(attempts, 1)
})
test('MCP tool errors cannot echo untrusted raw text', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.tools = ['unit_tool']
  session.rpc = async () => ({ result: { isError: true, content: [{ type: 'text', text: 'UNIT_PRIVATE_MARKER' }] } })
  await assert.rejects(McpSession.prototype.call.call(session, 'unit_tool'), error =>
    error.message.includes('MCP') && !error.message.includes('UNIT_PRIVATE_MARKER'))
})
test('API helper rejects a foreign URL before dispatch', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  let dispatched = false
  session.run = async () => { dispatched = true; return { http: 200 } }
  await assert.rejects(session.api('POST', 'http://unit.invalid/v1/probe'), /API path/i)
  assert.equal(dispatched, false)
})
test('API fetch has a bounded abort signal', async () => {
  const { McpSession } = loadIsolated(async (_url, options) => {
    if (!options.signal) { const error = new Error('unit missing signal'); error.name = 'MissingAbortSignal'; throw error }
    return new Promise((resolve, reject) => {
      const hold = nativeTimeout(() => reject(new Error('UNIT_TIMEOUT_NOT_BOUNDED')), 200)
      options.signal.addEventListener('abort', () => { clearTimeout(hold); reject(options.signal.reason) }, { once: true })
    })
  })
  const session = new McpSession('UNIT_ACTOR')
  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
  const result = await session.api('GET', '/v1/me', { csrf: false, timeoutMs: 15 })
  assert.ok(['AbortError', 'TimeoutError'].includes(result.networkError), result.networkError)
})
test('logout transport error never suppresses the final me check', async () => {
  const { McpSession } = loadIsolated()
  const { session, events } = disposable(McpSession)
  session.authenticated = true
  session.api = async (method, url) => {
    events.push(`${method} ${url}`)
    if (url.endsWith('/logout')) throw new Error('UNIT_LOGOUT_AMBIGUOUS')
    return { http: 401 }
  }
  await session.close()
  assert.equal(session.cleanup?.meHttp, 401)
  assert.equal(session.cleanup?.revoked, true)
  assert.deepEqual(events, ['POST /v1/auth/logout', 'GET /v1/me', 'KILL'])
})
test('openSession closes the isolated process when login throws', async () => {
  const { McpSession, openSession } = loadIsolated()
  const events = []
  McpSession.prototype.connect = async function () { this.proc = { stdin: { end() {} }, kill() { events.push('KILL') } }; return this }
  McpSession.prototype.login = async function () { this.loginAttempted = true; throw new Error('UNIT_OPEN_FAILURE') }
  McpSession.prototype.call = async () => 'UNIT_BROWSER_CLOSED'
  McpSession.prototype.api = async (_method, url) => ({ http: url.endsWith('/logout') ? 204 : 401 })
  await assert.rejects(openSession('UNIT_ACTOR', 'UNIT_USER', 'UNIT_FAKE_CREDENTIAL'), /UNIT_OPEN_FAILURE/)
  assert.deepEqual(events, ['KILL'])
})
