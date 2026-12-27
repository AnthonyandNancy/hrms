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
    process: { execPath: 'UNIT_FAKE_NODE', env: {} }, URL, performance, AbortSignal, DOMException, fetch: fetchImpl,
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

// Watchdogs settle fake bodies even on the old helper: RED is finite, not cancelled.
test('API body deadline remains bounded when a fake body ignores abort', async () => {
  let watchdog
  const { McpSession } = loadIsolated(async () => ({ status: 200,
    headers: { get: () => 'application/json' },
    json: () => new Promise(resolve => { watchdog = nativeTimeout(() => resolve({}), 80) }) }))
  const session = new McpSession('UNIT_ACTOR')
  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
  try {
    const result = await session.api('GET', '/v1/me', { timeoutMs: 15 })
    assert.equal(result.networkError, 'TimeoutError')
    assert.equal(result.http, 200)
  } finally { clearTimeout(watchdog) }
})
test('API normalized or non-v1 paths never dispatch', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  let calls = 0
  session.run = async () => { calls++; return {} }
  for (const apiPath of ['/login', '/v1/a/../b', '/v1/%2e%2e/me', '/v1/me#private',
    '//unit.invalid/v1/me', '/v1', '/v1/a/./b', '/v1/%2E./me']) {
    await assert.rejects(session.api('GET', apiPath), /API path/)
  }
  assert.equal(calls, 0)
})
test('API control characters and backslashes never dispatch or echo input', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  let calls = 0
  session.run = async () => { calls++; return {} }
  for (const suffix of ['\u0000', '\t', '\n', '\r', ' ', '\u007f', '\\']) {
    await assert.rejects(session.api('GET', '/v1/UNIT_PRIVATE_PATH' + suffix), error =>
      /API path/.test(error.message) && !error.message.includes('UNIT_PRIVATE_PATH'))
  }
  assert.equal(calls, 0)
})
test('API validates methods and timeout before dispatch', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  let calls = 0
  session.run = async () => { calls++; return {} }
  for (const method of ['TRACE', 'CONNECT', 'GET\n', '', null, 42]) {
    await assert.rejects(session.api(method, '/v1/me'), /API method/)
  }
  for (const timeoutMs of [0, -1, 30001, NaN, Infinity, '15']) {
    await assert.rejects(session.api('GET', '/v1/me', { timeoutMs }), /API timeout/)
  }
  assert.equal(calls, 0)
})
test('API preserves valid paths and normalizes allowed methods with timeout limits', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.run = async (_fn, args) => args
  for (const method of ['get', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const timeoutMs of [1, 30000, undefined]) {
      const result = await session.api(method, '/v1/me?name=UNIT_FAKE%20NAME', { timeoutMs })
      assert.equal(result.method, method.toUpperCase())
      assert.equal(result.path, '/v1/me?name=UNIT_FAKE%20NAME')
      assert.equal(result.timeoutMs, timeoutMs ?? 15000)
    }
  }
})
test('API uses the same signal and rejects redirects for csrf and request', async () => {
  const calls = []
  const { McpSession } = loadIsolated(async (url, options) => {
    calls.push({ url, options })
    return { status: 200, headers: { get: () => 'application/json' },
      json: async () => url.endsWith('/csrf') ? { data: { csrf_token: 'UNIT_FAKE_CSRF' } } : {} }
  })
  const session = new McpSession('UNIT_ACTOR')
  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
  await session.api('post', '/v1/probe', { body: {}, timeoutMs: 100 })
  assert.equal(calls.length, 2)
  assert.ok(calls[0].options.signal instanceof AbortSignal)
  assert.equal(calls[0].options.signal, calls[1].options.signal)
  for (const call of calls) {
    assert.equal(call.options.redirect, 'error')
    assert.equal(call.options.credentials, 'same-origin')
  }
  assert.equal(calls[1].options.headers['X-CSRF-Token'], 'UNIT_FAKE_CSRF')
})
test('API deadline includes csrf body and never starts the main request after timeout', async () => {
  let watchdog, calls = 0
  const { McpSession } = loadIsolated(async () => {
    calls++
    return { status: 200, headers: { get: () => 'application/json' },
      json: () => new Promise(resolve => { watchdog = nativeTimeout(() => resolve({}), 80) }) }
  })
  const session = new McpSession('UNIT_ACTOR')
  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
  try {
    const result = await session.api('POST', '/v1/probe', { timeoutMs: 15 })
    assert.equal(result.networkError, 'TimeoutError')
    await new Promise(resolve => nativeTimeout(resolve, 100))
    assert.equal(calls, 1)
  } finally { clearTimeout(watchdog) }
})
test('API binary body deadline remains bounded when abort is ignored', async () => {
  let watchdog
  const { McpSession } = loadIsolated(async () => ({ status: 200,
    headers: { get: () => 'application/octet-stream' },
    arrayBuffer: () => new Promise(resolve => { watchdog = nativeTimeout(() => resolve(new ArrayBuffer(0)), 80) }) }))
  const session = new McpSession('UNIT_ACTOR')
  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
  try { assert.equal((await session.api('GET', '/v1/download', { timeoutMs: 15 })).networkError, 'TimeoutError') }
  finally { clearTimeout(watchdog) }
})
test('API csrf failure returns a fixed network error without raw echo', async () => {
  const { McpSession } = loadIsolated(async () => { const error = new Error('UNIT_PRIVATE_ERROR'); error.name = 'UNIT_PRIVATE_ERROR'; throw error })
  const session = new McpSession('UNIT_ACTOR')
  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
  const result = await session.api('POST', '/v1/probe', { timeoutMs: 100 })
  assert.equal(result.networkError, 'NETWORK_ERROR')
  assert.equal(JSON.stringify(result).includes('UNIT_PRIVATE_ERROR'), false)
})
test('API distinguishes malformed JSON and preserves falsey summary values in RAM', async () => {
  let malformed = false
  const { McpSession } = loadIsolated(async () => ({ status: 200,
    headers: { get: () => 'application/json' }, json: async () => {
      if (malformed) throw new SyntaxError('UNIT_PRIVATE_PARSE')
      return { code: 0, message: '', request_id: '', data: false }
    } }))
  const session = new McpSession('UNIT_ACTOR')
  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
  const result = await session.api('GET', '/v1/me', { timeoutMs: 100 })
  assert.equal(result.code, 0)
  assert.equal(result.message, '')
  assert.equal(result.requestId, '')
  assert.equal(result.data, false)
  assert.equal(result.jsonParseError, false)
  malformed = true
  const failure = await session.api('GET', '/v1/me', { timeoutMs: 100 })
  assert.equal(failure.jsonParseError, true)
  assert.equal(JSON.stringify(failure).includes('UNIT_PRIVATE_PARSE'), false)
})
test('API accepts finite fractional timeout and returns only binary summary', async () => {
  const { McpSession } = loadIsolated(async () => ({ status: 200,
    headers: { get: () => 'application/octet-stream' },
    arrayBuffer: async () => new ArrayBuffer(0) }))
  const session = new McpSession('UNIT_ACTOR')
  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
  const result = await session.api('GET', '/v1/download', { timeoutMs: 100.5 })
  assert.equal(result.http, 200)
  assert.equal(result.bytes, 0)
  assert.equal(result.sha256, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  assert.equal(result.data, undefined)
  assert.equal(result.networkError, undefined)
})

test('RPC errors suppress untrusted message text', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  // Inject the reply directly into the real RPC callback; no connect or spawn.
  session.send = msg => session.active.get(msg.id)({ error: {
    code: 'UNIT_PRIVATE_CODE', message: 'UNIT_PRIVATE_MESSAGE' } })
  await assert.rejects(session.rpc('unit_method', {}), error => {
    assert.equal(error.message === 'MCP RPC error; raw detail suppressed', true)
    return true
  })
})
test('MCP tool errors suppress unavailable untrusted names before RPC', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  let dispatched = false
  session.rpc = async () => { dispatched = true }
  await assert.rejects(session.call('UNIT_PRIVATE_TOOL'), error => {
    assert.equal(error.message === 'MCP tool unavailable; raw name suppressed', true)
    return true
  })
  assert.equal(dispatched, false)
})
test('MCP tool errors suppress both server text and tool name', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.tools = ['UNIT_PRIVATE_TOOL']
  session.rpc = async () => ({ result: { isError: true, content: [
    { type: 'text', text: 'UNIT_PRIVATE_MESSAGE' },
    { type: 'text', text: 'UNIT_PRIVATE_DETAIL' } ] } })
  await assert.rejects(session.call('UNIT_PRIVATE_TOOL'), error => {
    assert.equal(error.message === 'MCP tool error; raw detail suppressed', true)
    return true
  })
})
test('malformed MCP JSON is reported without its raw fragment', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.call = async () => '### Result\nUNIT_PRIVATE_FRAGMENT\n### End'
  await assert.rejects(session.run(async () => null), error => {
    assert.equal(error.message === 'MCP result parse failed; raw fragment suppressed', true)
    return true
  })
})
test('RPC timeout suppresses untrusted method text within a fake deadline', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.send = () => {} // Fake transport deliberately supplies no reply.
  let watchdog, watchdogFired = false
  const deadline = new Promise((resolve, reject) => {
    watchdog = nativeTimeout(() => {
      watchdogFired = true
      reject(new Error('UNIT_WATCHDOG_EXPIRED'))
    }, 300)
  })
  try {
    await assert.rejects(Promise.race([session.rpc('UNIT_PRIVATE_METHOD', {}), deadline]), error => {
      assert.equal(watchdogFired, false)
      assert.equal(error.message === 'MCP RPC timeout; raw method suppressed', true)
      return true
    })
    assert.equal(session.active.size, 0)
  } finally { clearTimeout(watchdog) }
})

// --- Task3 appended tests: exact actor and reusable own-session revocation ---
// The three approved Task3 RED tests first, then focused coverage. All boundaries stay UNIT_FAKE.
// VM-realm results are compared as plain data: prototype identity across realms is not behavior.
const plain = value => value == null ? value : JSON.parse(JSON.stringify(value))
test('explicit actor is required before any login action', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  let actions = 0
  session.navigate = async () => { actions++ }
  session.run = async () => ({ status: 400 })
  await assert.rejects(session.login('', 'UNIT_FAKE_CREDENTIAL'), /explicit actor/)
  assert.equal(actions, 0)
})
test('missing transport never implies verified revocation', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.loginAttempted = true
  await session.close()
  assert.equal(session.cleanup?.revoked, false)
})
test('readSession requires the exact expected actor', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.expectedUsername = 'UNIT_EXPECTED'
  session.api = async (_method, path) => ({ http: 200, data: path === '/v1/me'
    ? { id: 1, username: 'UNIT_OTHER', roles: [] } : {} })
  session.run = (fn, args) => fn({ evaluate: async () => ({ me: { http: 200,
    j: { data: { id: 1, username: 'UNIT_OTHER' } } }, perms: { http: 200, j: { data: {} } } }),
    locator: () => ({ evaluateAll: async () => [] }), title: async () => 'UNIT',
    url: () => 'http://localhost:5180/account' }, args)
  assert.equal((await session.readSession()).usernameMatches, false)
})
test('readSession derives roles and the bounded UI projection from the shared API', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.expectedUsername = 'UNIT_EXPECTED'
  const calls = []
  session.api = async (method, apiPath) => {
    calls.push(`${method} ${apiPath}`)
    if (apiPath === '/v1/me') {
      return { http: 200, data: { id: 7, username: 'UNIT_EXPECTED', is_privileged: true } }
    }
    return { http: 200, data: {
      roles: ['UNIT_ROLE_STRING', { code: 'UNIT_ROLE_OBJECT' }],
      accessible_pages: [{ page_code: 'UNIT_PAGE_A' }, { code: 'UNIT_PAGE_B' }, 'UNIT_PAGE_C'],
      action_codes: ['UNIT_ACTION'],
      grants: [{ capability_code: 'UNIT_CAP_A' }, { capability: 'UNIT_CAP_A' }, { code: 'UNIT_CAP_B' }, {}],
    } }
  }
  // The evaluate stub only feeds the retired page-fetch path so RED fails on an assertion, not a fixture.
  session.run = (fn, args) => fn({
    evaluate: async () => ({ me: { http: 200, j: { data: { id: 7, username: 'UNIT_EXPECTED' } } },
      perms: { http: 200, j: { data: {} } } }),
    locator: () => ({ evaluateAll: async () => ['/account', '/employees'] }),
    title: async () => 'UNIT_TITLE', url: () => 'http://localhost:5180/account' }, args)
  const result = await session.readSession()
  assert.deepEqual(calls, ['GET /v1/me', 'GET /v1/me/permissions'])
  assert.deepEqual(plain(result), {
    meHttp: 200, permsHttp: 200, userId: 7,
    roles: ['UNIT_ROLE_STRING', 'UNIT_ROLE_OBJECT'], privileged: true, usernameMatches: true,
    pages: ['UNIT_PAGE_A', 'UNIT_PAGE_B', 'UNIT_PAGE_C'], nav: ['/account', '/employees'],
    actionCodes: ['UNIT_ACTION'], capabilities: ['UNIT_CAP_A', 'UNIT_CAP_B'],
    title: 'UNIT_TITLE', path: '/account',
  })
})
test('readSession never treats a missing actor identity as a match', async () => {
  const { McpSession } = loadIsolated()
  const cases = [
    { expected: undefined, me: { id: 1 } },
    { expected: undefined, me: { id: 1, username: undefined } },
    { expected: '', me: { id: 1, username: '' } },
    { expected: 'UNIT_EXPECTED', me: { id: 1 } },
    { expected: 'UNIT_EXPECTED', me: { id: 1, username: '' } },
  ]
  for (const item of cases) {
    const session = new McpSession('UNIT_ACTOR')
    if (item.expected !== undefined) session.expectedUsername = item.expected
    session.api = async () => ({ http: 200, data: item.me })
    session.run = (fn, args) => fn({
      evaluate: async () => ({ me: { http: 200, j: { data: item.me } }, perms: { http: 200, j: { data: {} } } }),
      locator: () => ({ evaluateAll: async () => [] }), title: async () => 'UNIT',
      url: () => 'http://localhost:5180/account' }, args)
    assert.equal((await session.readSession()).usernameMatches, false, JSON.stringify(item))
  }
})
test('post-200 actor mismatch rejects with the fixed suppressed message and still cleans up', async () => {
  const { McpSession } = loadIsolated()
  for (const meData of [{ id: 1, username: 'UNIT_OTHER' }, { id: 1 }, { id: 1, username: '' }]) {
    const { session, events } = disposable(McpSession)
    // evaluate/evaluateAll/title/url only feed the retired page-fetch path so RED fails on an assertion.
    const page = { evaluate: async () => ({ me: { http: 200, j: { data: meData } },
      perms: { http: 200, j: { data: {} } } }),
      locator: () => ({ waitFor: async () => {}, fill: async () => {}, click: async () => {},
        evaluateAll: async () => [] }),
      title: async () => 'UNIT', url: () => 'http://localhost:5180/account',
      waitForResponse: async () => ({ status: () => 200, json: async () => ({ code: 'OK' }) }),
      waitForURL: async () => {} }
    session.navigate = async () => {}
    session.run = (fn, args) => fn(page, args)
    session.api = async (method, apiPath) => {
      events.push(`${method} ${apiPath}`)
      if (apiPath === '/v1/me') return { http: 200, data: meData }
      if (apiPath === '/v1/me/permissions') return { http: 200, data: { roles: [] } }
      return { http: 204 }
    }
    await assert.rejects(session.login('UNIT_EXPECTED', 'UNIT_FAKE_CREDENTIAL'), error => {
      assert.equal(error.message, 'Authenticated actor verification failed; raw identity suppressed')
      assert.equal(error.message.includes('UNIT_OTHER'), false)
      assert.equal(error.message.includes('UNIT_EXPECTED'), false)
      return true
    })
    assert.equal(session.authenticated, true)
    await session.close()
    assert.deepEqual(events, ['GET /v1/me', 'GET /v1/me/permissions',
      'POST /v1/auth/logout', 'GET /v1/me', 'KILL'])
    assert.deepEqual(plain(session.cleanup), { logoutHttp: 204, meHttp: 200, revoked: false,
      reason: 'Logout verification unavailable' })
  }
})
test('revokeOwnSession verifies independently after a logout transport failure', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  assert.equal(typeof session.revokeOwnSession, 'function')
  session.authenticated = true
  const events = []
  session.api = async (method, apiPath) => {
    events.push(`${method} ${apiPath}`)
    if (apiPath === '/v1/auth/logout') throw new Error('UNIT_LOGOUT_AMBIGUOUS')
    return { http: 401 }
  }
  const cleanup = await session.revokeOwnSession()
  assert.deepEqual(events, ['POST /v1/auth/logout', 'GET /v1/me'])
  assert.deepEqual(plain(cleanup), { logoutHttp: null, meHttp: 401, revoked: true })
  assert.equal(session.cleanup, cleanup)
})
test('revokeOwnSession reports unavailable verification without a 401 proof', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  assert.equal(typeof session.revokeOwnSession, 'function')
  session.loginAttempted = true
  const events = []
  session.api = async (method, apiPath) => {
    events.push(`${method} ${apiPath}`)
    if (apiPath === '/v1/auth/logout') return { http: 500 }
    return { http: null, networkError: 'NETWORK_ERROR' }
  }
  const cleanup = await session.revokeOwnSession()
  assert.deepEqual(events, ['POST /v1/auth/logout', 'GET /v1/me'])
  assert.deepEqual(plain(cleanup), { logoutHttp: 500, meHttp: null, revoked: false,
    reason: 'Logout verification unavailable' })
  assert.equal(events.some(item => item.includes('/v1/auth/login')), false)
})
test('revokeOwnSession never acts when no login was attempted', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  assert.equal(typeof session.revokeOwnSession, 'function')
  let calls = 0
  session.api = async () => { calls++; return { http: 401 } }
  assert.equal(await session.revokeOwnSession(), undefined)
  assert.equal(calls, 0)
  assert.equal(session.cleanup, undefined)
})
test('missing transport revokes nothing and reports unavailable verification', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.authenticated = true
  let calls = 0
  session.api = async () => { calls++; return { http: 401 } }
  await session.close()
  assert.equal(calls, 0)
  assert.deepEqual(plain(session.cleanup), { logoutHttp: null, meHttp: null, revoked: false,
    reason: 'Logout verification unavailable' })
  assert.equal(session.proc, null)
})
test('rejected empty actor never marks login as attempted', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.navigate = async () => { throw new Error('UNIT_NAVIGATION_FORBIDDEN') }
  session.run = async () => { throw new Error('UNIT_ACTION_FORBIDDEN') }
  await assert.rejects(session.login('', 'UNIT_FAKE_CREDENTIAL'), /explicit actor required before login/)
  assert.equal(session.loginAttempted, undefined)
  assert.equal(session.expectedUsername, undefined)
})
test('a second close cannot downgrade a verified revocation', async () => {
  const { McpSession } = loadIsolated()
  const { session } = disposable(McpSession)
  session.authenticated = true
  await session.close()
  assert.equal(session.cleanup?.revoked, true)
  const verified = session.cleanup
  await session.close()
  assert.equal(session.cleanup, verified)
  assert.equal(session.cleanup?.revoked, true)
})
