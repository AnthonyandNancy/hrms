// UNIT_FAKE only: every browser/context/page/route/response here is an in-memory fake.
// No real playwright-core module, browser executable, MCP process, network, API or DB is used.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const nativeTimeout = setTimeout
const nativeSetImmediate = setImmediate
const base = 'http://localhost:5180'
const fixed = {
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
}
const nativeModule = path.join(__dirname, 'native-session.cjs')

// RED must fail on the absent implementation, never on a syntax or fixture error.
function loadNative() {
  assert.equal(fs.existsSync(nativeModule), true, `native implementation is absent: ${path.relative(__dirname, nativeModule)}`)
  delete require.cache[require.resolve(nativeModule)]
  return require(nativeModule)
}

function wait(ms) {
  return new Promise(resolve => nativeTimeout(resolve, ms))
}
function plain(value) {
  return JSON.parse(JSON.stringify(value))
}
function fixedError(expected, forbidden = []) {
  return error => {
    assert.equal(error.message, expected)
    for (const mark of forbidden) assert.equal(error.message.includes(mark), false)
    return true
  }
}
// The adapter keeps its real 60000ms default. Re-evaluate it in an isolated vm whose setTimeout is
// a fake two-turn clock so the deadline branch can be tested without waiting or real timers.
function fakeDeadline() {
  let fires = 0
  // Two steps: the action starts in the first, the dispatch is displaced into the second.
  const later = fn => nativeSetImmediate(() => nativeSetImmediate(fn))
  const context = { module: { exports: {} }, exports: null, __dirname,
    // Post-settlement: the deadline settles after the action microtask, like a displaced timer.
    process: { env: {} }, URL, Buffer, setTimeout: fn => {
      fires++
      later(() => fn())
      return { fake: true }
    },
    clearTimeout: () => {}, require: name => require(name) }
  context.exports = context.module.exports
  vm.runInNewContext(fs.readFileSync(nativeModule, 'utf8'), context, { filename: 'native-session.cjs' })
  const bound = Object.assign({}, context.module.exports)
  // Class static fields are set on the vm globals, not on the context object handed in.
  bound.NativeSession = vm.runInContext('NativeSession', context)
  bound.deadlineSchedules = () => fires
  return bound
}

function fakeBrowser({ stalledSelectors = [] } = {}) {
  const state = { events: [], config: null, launch: null, route: null, wsRoute: null,
    routePattern: null, wsPattern: null, screenshotOptions: null, actionTimeout: null, navigationTimeout: null }
  const handlers = {}
  const page = {
    on: (name, fn) => { handlers[name] = fn },
    goto: async (url, options) => {
      state.events.push({ type: 'GOTO', url, options })
      return { status: () => 200 }
    },
    locator: selector => ({
      count: async () => stalledSelectors.includes(selector) ? new Promise(() => {}) : 1,
      boundingBox: async () => stalledSelectors.includes(selector) ? new Promise(() => {})
        : { x: 0, y: 0, width: 100, height: 100 },
    }),
    screenshot: async opts => {
      state.screenshotOptions = opts
      return Buffer.from('UNIT_MASKED_PNG')
    },
  }
  const context = {
    listeners: {},
    route: async (pattern, fn) => { state.route = fn; state.routePattern = pattern },
    routeWebSocket: async (pattern, fn) => { state.wsRoute = fn; state.wsPattern = pattern },
    newPage: async () => page,
    setDefaultTimeout(ms) { state.actionTimeout = ms },
    setDefaultNavigationTimeout(ms) { state.navigationTimeout = ms },
    close: async () => { state.events.push('CONTEXT_CLOSE') },
  }
  const browser = {
    newContext: async opts => { state.config = opts; return context },
    close: async () => { state.events.push('BROWSER_CLOSE') },
  }
  const browserType = {
    launch: async opts => { state.launch = opts; return browser },
  }
  return { state, page, context, browser, browserType, handlers }
}

// A fake page whose goto returns a distinct page-like result; the adapter must never adopt it.
function openingBrowser() {
  const f = fakeBrowser()
  const opened = () => {
    const base = f.page
    return Object.assign({}, base, {
      goto: async url => {
        f.state.events.push({ type: 'GOTO', url })
        // A fresh document: a new page object that runs only when a session actually adopts it.
        return Object.assign({}, base, { url: () => url })
      },
    })
  }
  Object.assign(f.context, { newPage: async () => opened() })
  return f
}
// Fake resource plumbing for openNativeSession: no real transport, no real API.
// The real connect() creates the fake context/page and the real close() closes them; only
// login/really-network-facing seams are replaced so a missing cleanup would leak a faked resource.
function recording() {
  return { events: [] }
}
function resourceBrowser(record) {
  const page = { on: () => {}, goto: async () => ({}), url: () => `${base}/account` }
  const context = {
    route: async () => {}, routeWebSocket: async () => {}, newPage: async () => page,
    setDefaultTimeout() {}, setDefaultNavigationTimeout() {},
    close: async () => { record.events.push('CONTEXT_CLOSE') },
  }
  return {
    newContext: async () => context,
    close: async () => { record.events.push('BROWSER_CLOSE') },
  }
}
function resourceBrowserType(record) {
  return {
    launch: async () => {
      record.events.push('CONNECT')
      return resourceBrowser(record)
    },
  }
}
function fakeLogin(module, record, result) {
  module.NativeSession.prototype.login = async function (username, credential) {
    record.events.push(`LOGIN ${username} ${credential}`)
    this.loginAttempted = true
    if (result instanceof Error) throw result
    return result
  }
  module.NativeSession.prototype.api = async (method, apiPath) => {
    record.events.push(`API ${method} ${apiPath}`)
    return apiPath.endsWith('/logout') ? { http: 204 } : { http: 401 }
  }
  return module
}

// ---------------------------------------------------------------- plan Task1 tests
test('native context disables automatic sensitive artifacts', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    assert.equal(f.state.config.acceptDownloads, false)
    assert.equal(f.state.config.serviceWorkers, 'block')
    assert.equal(f.state.config.timezoneId, 'Asia/Singapore')
    assert.equal(Object.hasOwn(f.state.config, 'recordHar'), false)
    assert.equal(Object.hasOwn(f.state.config, 'recordVideo'), false)
  } finally { await s.close() }
})
test('native errors and screenshot output retain no raw detail', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    await assert.rejects(s.run(async () => { throw new Error('UNIT_PRIVATE') }), error => !error.message.includes('UNIT_PRIVATE'))
    await assert.rejects(s.safeScreenshot([]), /mask/i)
    assert.equal((await s.safeScreenshot(['.secret'])).toString(), 'UNIT_MASKED_PNG')
    assert.equal(f.state.screenshotOptions.path, undefined)
    assert.equal(f.state.screenshotOptions.mask.length, 1)
  } finally { await s.close() }
})
test('native own logout failure still checks me and closes both resources', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  await s.connect()
  s.loginAttempted = true
  s.api = async (_method, apiPath) => {
    f.state.events.push(apiPath)
    if (apiPath.endsWith('/logout')) throw new Error('UNIT_AMBIGUOUS')
    return { http: 401 }
  }
  await s.close()
  assert.equal(s.cleanup.revoked, true)
  assert.deepEqual(f.state.events, ['/v1/auth/logout', '/v1/me', 'CONTEXT_CLOSE', 'BROWSER_CLOSE'])
})

// ---------------------------------------------------------------- plan Task2 tests
test('native foreign HTTP and WebSocket routes never connect', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    let continued = false, aborted = false, wsConnected = false, wsClosed = false
    await f.state.route({ request: () => ({ url: () => 'http://unit.invalid/private' }),
      continue: async () => { continued = true }, abort: async () => { aborted = true } })
    f.state.wsRoute({ url: () => 'ws://unit.invalid/private',
      connectToServer: () => { wsConnected = true }, close: () => { wsClosed = true } })
    assert.deepEqual([continued, aborted, wsConnected, wsClosed], [false, true, false, true])
  } finally { await s.close() }
})
test('native console projection contains counts but no private raw text', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    f.handlers.console({ type: () => 'error', text: () => 'UNIT_PRIVATE' })
    assert.equal(s.rawConsole[0].text, 'UNIT_PRIVATE')
    assert.equal(JSON.stringify(s.consoleProjection()).includes('UNIT_PRIVATE'), false)
  } finally { await s.close() }
})
test('native incomplete mask never takes a screenshot', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    f.page.locator = () => ({ count: async () => 0, boundingBox: async () => null })
    await assert.rejects(s.safeScreenshot(['.missing']))
    assert.equal(f.state.screenshotOptions, null)
  } finally { await s.close() }
})
test('native initialization failure closes an already-created browser', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  const browser = await f.browserType.launch()
  browser.newContext = async () => { throw new Error('UNIT_PRIVATE') }
  await assert.rejects(s.connect(), /suppressed/)
  assert.deepEqual(f.state.events, ['BROWSER_CLOSE'])
})
test('native actor contexts are independent', async () => {
  const { NativeSession } = loadNative()
  const a = fakeBrowser(), b = fakeBrowser()
  const sa = new NativeSession('UNIT_A', { browserType: a.browserType })
  const sb = new NativeSession('UNIT_B', { browserType: b.browserType })
  try {
    await sa.connect(); await sb.connect()
    assert.notEqual(sa.context, sb.context)
    assert.notEqual(sa.page, sb.page)
  } finally { await sa.close(); await sb.close() }
})
test('native context-close failure cannot suppress browser close', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  await s.connect()
  f.context.close = async () => { throw new Error('UNIT_PRIVATE') }
  await s.close()
  assert.equal(s.contextCloseUnverified, true)
  assert.deepEqual(f.state.events, ['BROWSER_CLOSE'])
})

// ---------------------------------------------------------------- focused extension tests
test('native module defers the real core and never loads or launches it with a fake browserType', async () => {
  const module = loadNative()
  assert.deepEqual(Object.keys(module).sort(), ['NativeSession', 'openNativeSession'])
  assert.equal(require.cache[require.resolve(nativeModule)].children.some(child => child.id !== undefined &&
    child.id.includes('playwright-core')), false)
  const f = fakeBrowser(), s = new module.NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    assert.equal(require.cache[require.resolve(nativeModule)].children.some(child =>
      child.id.includes('playwright-core')), false)
    assert.deepEqual(plain(f.state.launch), {
      executablePath: 'D:/Develop/playwright-browsers/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe',
      headless: true,
    })
    assert.deepEqual(plain(f.state.config), { baseURL: base, timezoneId: 'Asia/Singapore',
      viewport: { width: 1440, height: 960 }, acceptDownloads: false, serviceWorkers: 'block' })
    assert.equal(f.state.actionTimeout, 5000)
    assert.equal(f.state.navigationTimeout, 20000)
    assert.equal(s.browserType, f.browserType)
    assert.equal(s.browser !== null && s.context !== null && s.page !== null, true)
  } finally { await s.close() }
})
test('native debug flags block before any launch and are never modified', async () => {
  const { NativeSession } = loadNative()
  for (const name of ['DEBUG', 'PWDEBUG', 'NODE_DEBUG']) {
    const before = Object.getOwnPropertyDescriptor(process.env, name)
    process.env[name] = 'UNIT_FAKE_DEBUG'
    try {
      const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
      await assert.rejects(s.connect(), fixedError(fixed.debug))
      assert.equal(f.state.launch, null)
      assert.deepEqual(f.state.events, [])
      assert.equal(process.env[name], 'UNIT_FAKE_DEBUG')
    } finally {
      if (before) Object.defineProperty(process.env, name, before)
      else delete process.env[name]
    }
  }
})
test('native same-origin HTTP and WebSocket routes are allowed', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    const calls = []
    const route = origin => ({
      request: () => ({ url: () => `${origin}/v1/me` }),
      continue: async () => { calls.push(`CONTINUE ${origin}`) },
      abort: async reason => { calls.push(`ABORT ${origin} ${reason}`) },
    })
    await f.state.route(route(base))
    await f.state.route(route(base))
    const ws = url => {
      const socket = { url: () => url,
        connectToServer: () => { calls.push(`WS_CONNECT ${url}`) },
        close: () => { calls.push(`WS_CLOSE ${url}`) } }
      f.state.wsRoute(socket)
      return socket
    }
    ws(`ws://localhost:5180/v1/ws`)
    // wss normalizes to https, which is foreign to the http base and must never connect.
    ws(`wss://localhost:5180/v1/ws`)
    ws('ws://unit.invalid/v1/ws')
    ws('not a url UNIT_PRIVATE')
    assert.deepEqual(calls, ['CONTINUE http://localhost:5180', 'CONTINUE http://localhost:5180',
      'WS_CONNECT ws://localhost:5180/v1/ws', 'WS_CLOSE wss://localhost:5180/v1/ws',
      'WS_CLOSE ws://unit.invalid/v1/ws', 'WS_CLOSE not a url UNIT_PRIVATE'])
  } finally { await s.close() }
})
test('native malformed and cross-origin HTTP routes abort without continuing', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    const calls = []
    for (const url of ['UNIT_PRIVATE', 'http://localhost:5181/v1/me', 'https://localhost:5180/v1/me',
      'http://127.0.0.1:5180/v1/me', 'data:text/html,UNIT_PRIVATE']) {
      const route = { request: () => ({ url: () => url }),
        continue: async () => { calls.push('CONTINUE') },
        abort: async reason => { calls.push(`ABORT ${reason}`) } }
      await f.state.route(route)
      assert.equal(route.error, undefined)
      assert.deepEqual(calls.splice(0), ['ABORT blockedbyclient'])
    }
  } finally { await s.close() }
})
test('native navigate rejects malformed and cross-origin URLs before any action', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    const cases = [
      ['http://[UNIT_PRIVATE', fixed.invalidUrl],
      ['http://unit.invalid/x', fixed.crossOrigin],
      ['http://localhost:5181/x', fixed.crossOrigin],
      ['https://localhost:5180/x', fixed.crossOrigin],
      ['//unit.invalid/x', fixed.crossOrigin],
    ]
    for (const [url, message] of cases) {
      await assert.rejects(s.navigate(url), fixedError(message, ['UNIT_PRIVATE', 'unit.invalid', '5181']))
    }
    assert.equal(f.state.events.some(event => event.type === 'GOTO'), false)
    // One-shot fresh-document navigations choose distinct pages; reloads stay on the same document.
    const fresh = ['/account', 'login?redirect=%2Faccount']
    await s.navigate(fresh[0])
    // The second navigation opens its own document at the requested URL.
    // Navigation outcomes are returned by this.run and never adopted by the adapter as a page.
    assert.equal(s.page, f.page)
    await s.navigate(fresh[1])
    const gotos = f.state.events.filter(event => event.type === 'GOTO')
    assert.deepEqual(gotos.map(event => event.url), [`${base}/account`, `${base}/login?redirect=%2Faccount`])
    for (const event of gotos) {
      assert.deepEqual(plain(event.options), { waitUntil: 'domcontentloaded' })
    }
  } finally { await s.close() }
})
test('native run requires an available page', async () => {
  const { NativeSession } = loadNative()
  const s = new NativeSession('UNIT')
  let called = false
  await assert.rejects(s.run(async () => { called = true }), fixedError(fixed.unavailable))
  await assert.rejects(s.navigate('/account'), fixedError(fixed.unavailable))
  assert.equal(called, false)
})
test('native ordinary action failure is converted to a fixed message', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    const page = await s.run(async page => page, {})
    assert.equal(page, f.page)
    assert.deepEqual(await s.run(async (_page, args) => ({ args }), { n: 1 }), { args: { n: 1 } })
    const selectorError = new Error('UNIT_PRIVATE locator #secret at http://localhost:5180/UNIT_PRIVATE')
    await assert.rejects(s.run(async () => { throw selectorError }),
      fixedError(fixed.failed, ['UNIT_PRIVATE', 'secret', '5180']))
    await assert.rejects(s.run(() => { throw new Error('UNIT_PRIVATE') }),
      fixedError(fixed.failed, ['UNIT_PRIVATE']))
  } finally { await s.close() }
})
test('native action deadline is distinct, default 60000ms and cancellable', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    assert.equal(s.actionDeadlineMs, 60000)
    let closeAttempts = 0
    f.context.close = async () => { closeAttempts++; f.state.events.push('CONTEXT_CLOSE') }
    const { NativeSession: FakeTimed } = fakeDeadline()
    const t = new FakeTimed('UNIT', { browserType: f.browserType })
    await t.connect()
    t.context.close = f.context.close
    let settled = 0
    await assert.rejects(t.run(() => new Promise(() => {
      settled++
    })), fixedError(fixed.timeout, ['UNIT_LATE_RESULT']))
    assert.equal(settled, 1)
    assert.equal(closeAttempts, 1)
    assert.deepEqual(plain(t.cleanupUndersupervised), { contextClosed: true, browserClosed: true })
    assert.equal(t.page, null)
    assert.equal(t.context, null)
    assert.equal(t.browser, null)
    assert.equal(f.state.events.filter(event => event === 'BROWSER_CLOSE').length, 1)
    await assert.rejects(t.run(async () => 1), fixedError(fixed.unavailable))
    await wait(10)
    await t.close()
    assert.equal(t.cleanup, undefined)
  } finally {
    await s.close()
  }
})
test('native late action settlement after timeout cannot escape or disturb cleanup', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  await s.connect()
  const unhandled = []
  const onUnhandled = reason => unhandled.push(reason)
  process.on('unhandledRejection', onUnhandled)
  try {
    const { NativeSession: FakeTimed } = fakeDeadline()
    const t = new FakeTimed('UNIT', { browserType: f.browserType })
    await t.connect()
    t.context.close = s.context.close
    let rejectLate
    let lateSettled = 0
    const late = new Promise((_resolve, reject) => {
      rejectLate = () => {
        lateSettled++
        reject(new Error('UNIT_PRIVATE_LATE'))
      }
    })
    await assert.rejects(t.run(() => late), fixedError(fixed.timeout, ['UNIT_PRIVATE_LATE']))
    rejectLate()
    await wait(20)
    // The abandoned action's late rejection was handled by the attached catch.
    assert.equal(lateSettled, 1)
    assert.deepEqual(unhandled, [])
    assert.deepEqual(plain(t.cleanupUndersupervised), { contextClosed: true, browserClosed: true })
    assert.equal(t.page, null)
    await s.close()
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
})
test('native screenshot masks every selector in memory with no path', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    const buffer = await s.safeScreenshot(['#login-password', '.salary'])
    assert.equal(Buffer.isBuffer(buffer), true)
    assert.equal(buffer.toString(), 'UNIT_MASKED_PNG')
    assert.deepEqual(Object.keys(f.state.screenshotOptions).sort(), ['mask', 'maskColor', 'type'])
    assert.equal(f.state.screenshotOptions.type, 'png')
    assert.equal(f.state.screenshotOptions.maskColor, '#101827')
    assert.equal(f.state.screenshotOptions.path, undefined)
    assert.deepEqual(f.state.screenshotOptions.mask.map(locator => locator.count.constructor.name), ['AsyncFunction', 'AsyncFunction'])
    for (const value of [undefined, null, 'UNIT_PRIVATE', [], {}]) {
      await assert.rejects(s.safeScreenshot(value), fixedError(fixed.maskRequired, ['UNIT_PRIVATE']))
    }
  } finally { await s.close() }
})
test('native zero-size and missing mask boxes never take a screenshot', async () => {
  const { NativeSession } = loadNative()
  const cases = [
    { count: 0, box: null },
    { count: 1, box: null },
    { count: 1, box: { x: 0, y: 0, width: 0, height: 100 } },
    { count: 1, box: { x: 0, y: 0, width: 100, height: 0 } },
    { count: 0, box: { x: 0, y: 0, width: 10, height: 10 } },
  ]
  for (const item of cases) {
    const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
    await s.connect()
    // A zero-height zero-count element is a missing target, not an ambiguous one.
    f.page.locator = () => ({ count: async () => item.count, boundingBox: async () => item.box })
    // The adapter masks raw action errors: the mask failure surfaces as the generic fixed action error.
    await assert.rejects(s.safeScreenshot(['.UNIT_PRIVATE_MASK']), fixedError(fixed.failed, ['UNIT_PRIVATE_MASK']))
    assert.equal(f.state.screenshotOptions, null)
    await s.close()
  }
})
test('native boundary accepts the validated mask of a waiting element', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    // Count is not zero; a non-zero box on an attached element passes the boundary check.
    f.page.locator = () => ({ count: async () => 1, boundingBox: async () => ({ x: 5, y: 5, width: 1, height: 1 }) })
    const buffer = await s.safeScreenshot(['.UNIT_PRIVATE_MASK'])
    assert.equal(buffer.toString(), 'UNIT_MASKED_PNG')
    assert.equal(f.state.screenshotOptions.mask.length, 1)
  } finally { await s.close() }
})
test('native stalled mask resolution cannot outlive the bounded deadline', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser({ stalledSelectors: ['.UNIT_PRIVATE_STALL'] }), s = new NativeSession('UNIT', { browserType: f.browserType })
  await s.connect()
  const { NativeSession: FakeTimed } = fakeDeadline()
  const t = new FakeTimed('UNIT', { browserType: f.browserType })
  await t.connect()
  t.context.close = s.context.close
  let entered = 0
  t.page.locator = selector => ({
    count: async () => { entered++; return new Promise(() => {}) },
    boundingBox: async () => null,
  })
  await assert.rejects(t.safeScreenshot(['.UNIT_PRIVATE_STALL']),
    fixedError(fixed.timeout, ['UNIT_PRIVATE_STALL']))
  assert.equal(entered, 1)
  assert.equal(f.state.screenshotOptions, null)
  assert.deepEqual(plain(t.cleanupUndersupervised), { contextClosed: true, browserClosed: true })
  assert.equal(t.page, null)
  await s.close()
})
test('native navigation result is data and never adopted as the supervised page', async () => {
  const { NativeSession } = loadNative()
  const f = openingBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    const supervised = s.page
    const result = await s.navigate(`${base}/account`)
    assert.equal(typeof result, 'object')
    assert.notEqual(result, supervised)
    assert.equal(s.page, supervised)
    assert.deepEqual(f.state.events, [{ type: 'GOTO', url: 'http://localhost:5180/account' }])
  } finally {
    await s.close()
  }
  assert.deepEqual(f.state.events, [{ type: 'GOTO', url: 'http://localhost:5180/account' },
    'CONTEXT_CLOSE', 'BROWSER_CLOSE'])
  assert.equal(s.page, null)
})
test('native console and page error RAM buffers are bounded and cleared on close', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  await s.connect()
  for (let i = 0; i < 130; i++) {
    f.handlers.console({ type: () => (i % 10 === 0 ? 'error' : i % 10 === 1 ? 'warning' : 'log'),
      text: () => `UNIT_PRIVATE_${i}` })
  }
  for (let i = 0; i < 60; i++) f.handlers.pageerror(new Error(`UNIT_PRIVATE_ERROR_${i}`))
  assert.equal(s.rawConsole.length, 100)
  assert.equal(s.rawPageErrors.length, 50)
  const projection = s.consoleProjection()
  assert.deepEqual(plain(projection), { total: 100, errors: 10, warnings: 10, pageErrors: 50 })
  assert.equal(JSON.stringify(projection).includes('UNIT_PRIVATE'), false)
  assert.equal(s.rawConsole.length, 100)
  await s.close()
  assert.equal(s.rawConsole.length, 0)
  assert.equal(s.rawPageErrors.length, 0)
})
test('native connect records fixed failures and closes what it created', async () => {
  const { NativeSession } = loadNative()
  const stages = {
    context: f => { f.context.newPage = async () => { throw new Error('UNIT_PRIVATE') } },
    page: f => { f.context.newPage = async () => { throw new Error('UNIT_PRIVATE') } },
    route: f => { f.context.route = async () => { throw new Error('UNIT_PRIVATE') } },
    websocket: f => { f.context.routeWebSocket = async () => { throw new Error('UNIT_PRIVATE') } },
    timeout: f => { f.context.setDefaultTimeout = () => { throw new Error('UNIT_PRIVATE') } },
    navigationTimeout: f => { f.context.setDefaultNavigationTimeout = () => { throw new Error('UNIT_PRIVATE') } },
  }
  for (const [name, fail] of Object.entries(stages)) {
    const f = fakeBrowser()
    fail(f)
    const s = new NativeSession(`UNIT_${name}`, { browserType: f.browserType })
    await assert.rejects(s.connect(), fixedError(fixed.init, ['UNIT_PRIVATE']))
    assert.deepEqual(f.state.events, ['CONTEXT_CLOSE', 'BROWSER_CLOSE'], name)
    assert.equal(s.context, null, name)
    assert.equal(s.browser, null, name)
    assert.equal(s.page, null, name)
  }
  const f = fakeBrowser()
  f.browserType.launch = async () => { throw new Error('UNIT_PRIVATE') }
  const s = new NativeSession('UNIT_LAUNCH', { browserType: f.browserType })
  await assert.rejects(s.connect(), fixedError(fixed.init, ['UNIT_PRIVATE']))
  assert.deepEqual(f.state.events, [])
})
test('native close closes browser even when the own logout verification throws', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  await s.connect()
  s.loginAttempted = true
  s.api = async () => { throw new Error('UNIT_PRIVATE') }
  await s.close()
  assert.deepEqual(f.state.events, ['CONTEXT_CLOSE', 'BROWSER_CLOSE'])
  assert.deepEqual(plain(s.cleanup), { logoutHttp: null, meHttp: null, revoked: false,
    reason: 'Logout verification unavailable' })
})
test('native cleanup never invents revocation for initialization-only sessions', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  await s.connect()
  let calls = 0
  s.api = async () => { calls++; return { http: 401 } }
  await s.close()
  assert.equal(calls, 0)
  assert.equal(s.cleanup, undefined)
  assert.deepEqual(f.state.events, ['CONTEXT_CLOSE', 'BROWSER_CLOSE'])
})
test('native close is idempotent and never downgrades verified revocation', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  await s.connect()
  s.loginAttempted = true
  s.api = async (_method, apiPath) => ({ http: apiPath.endsWith('/logout') ? 204 : 401 })
  await s.close()
  const verified = s.cleanup
  assert.equal(verified.revoked, true)
  await s.close()
  assert.equal(s.cleanup, verified)
  assert.deepEqual(f.state.events, ['CONTEXT_CLOSE', 'BROWSER_CLOSE'])
})
test('native close never uses MCP process controls', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  const touched = []
  s.proc = { stdin: { end() { touched.push('STDIN_END') } }, kill() { touched.push('KILL') } }
  const call = s.call
  s.call = async name => { touched.push(`CALL ${name}`); return call.call(s, name) }
  await s.connect()
  await s.close()
  assert.deepEqual(touched, [])
  assert.equal(s.proc, null)
  assert.deepEqual(f.state.events, ['CONTEXT_CLOSE', 'BROWSER_CLOSE'])
})

// ---------------------------------------------------------------- openNativeSession tests
test('openNativeSession logs in with the explicit actor and credential only', async () => {
  const record = recording()
  const module = fakeLogin(loadNative(), record, { status: 200, code: 'OK' })
  const browserType = resourceBrowserType(record)
  const session = await module.openNativeSession('UNIT', 'UNIT_ACTOR', 'UNIT_FAKE_CREDENTIAL', { browserType })
  assert.equal(session instanceof module.NativeSession, true)
  assert.equal(session.label, 'UNIT')
  assert.deepEqual(record.events, ['CONNECT', 'LOGIN UNIT_ACTOR UNIT_FAKE_CREDENTIAL'])
  assert.equal(record.events.some(event => event.startsWith('API')), false)
  await session.close()
})
test('openNativeSession never invents or retries credentials', async () => {
  const record = recording()
  const module = fakeLogin(loadNative(), record, { status: 200, code: 'OK' })
  const browserType = resourceBrowserType(record)
  for (const [actor, credential] of [['', 'UNIT_FAKE_CREDENTIAL'], ['UNIT_ACTOR', ''],
    [undefined, 'UNIT_FAKE_CREDENTIAL'], ['UNIT_ACTOR', undefined]]) {
    await assert.rejects(module.openNativeSession('UNIT', actor, credential, { browserType }))
  }
  assert.deepEqual(record.events, [])
})
test('openNativeSession missing transport fails cleanly without revocation proof', async () => {
  const record = recording()
  const module = fakeLogin(loadNative(), record, { status: 200, code: 'OK' })
  const browserType = { launch: async () => {
    record.events.push('CONNECT')
    return { newContext: async () => { throw new Error('UNIT_PRIVATE') },
      close: async () => { record.events.push('BROWSER_CLOSE') } }
  } }
  await assert.rejects(module.openNativeSession('UNIT', 'UNIT_ACTOR', 'UNIT_FAKE_CREDENTIAL', { browserType }),
    fixedError(fixed.init, ['UNIT_PRIVATE']))
  assert.deepEqual(record.events, ['CONNECT', 'BROWSER_CLOSE'])
})
test('openNativeSession closes transport and revokes the attempted session on non-200 or thrown login', async () => {
  for (const [mode, result, expected] of [
    ['non200', { status: 403, code: 'UNIT_PRIVATE' }, fixed.loginHttp],
    ['throw', new Error('UNIT_PRIVATE'), fixed.loginFailed],
  ]) {
    const record = recording()
    const module = fakeLogin(loadNative(), record, result)
    const browserType = resourceBrowserType(record)
    await assert.rejects(module.openNativeSession('UNIT', 'UNIT_ACTOR', 'UNIT_FAKE_CREDENTIAL', { browserType }),
      fixedError(expected, ['UNIT_PRIVATE']))
    // A login was attempted: own logout and independent /me run before the resources close.
    assert.deepEqual(record.events, ['CONNECT', 'LOGIN UNIT_ACTOR UNIT_FAKE_CREDENTIAL',
      'API POST /v1/auth/logout', 'API GET /v1/me', 'CONTEXT_CLOSE', 'BROWSER_CLOSE'], mode)
  }
})
test('openNativeSession non-200 after an attempt revokes the own session before closing', async () => {
  const record = recording()
  const module = fakeLogin(loadNative(), record, { status: 403, code: 'UNIT_PRIVATE' })
  module.NativeSession.prototype.login = async function (username, credential) {
    record.events.push(`LOGIN ${username} ${credential}`)
    // A real login runs through the fake page; its own attempt ends in an explicit non-200.
    this.loginAttempted = true
    this.cleanup = { logoutHttp: 204, meHttp: 401, revoked: true }
    return { status: 403, code: 'UNIT_PRIVATE' }
  }
  const browserType = resourceBrowserType(record)
  await assert.rejects(module.openNativeSession('UNIT', 'UNIT_ACTOR', 'UNIT_FAKE_CREDENTIAL', { browserType }),
    fixedError(fixed.loginHttp, ['UNIT_PRIVATE']))
  assert.deepEqual(record.events, ['CONNECT', 'LOGIN UNIT_ACTOR UNIT_FAKE_CREDENTIAL',
    'API POST /v1/auth/logout', 'API GET /v1/me', 'CONTEXT_CLOSE', 'BROWSER_CLOSE'])
})
test('openNativeSession closes resources even when connect itself throws', async () => {
  const record = recording()
  const module = loadNative()
  const browserType = { launch: async () => {
    record.events.push('CONNECT')
    return { newContext: async () => { throw new Error('UNIT_PRIVATE') },
      close: async () => { record.events.push('BROWSER_CLOSE') } }
  } }
  await assert.rejects(module.openNativeSession('UNIT', 'UNIT_ACTOR', 'UNIT_FAKE_CREDENTIAL', { browserType }),
    fixedError(fixed.init, ['UNIT_PRIVATE']))
  assert.deepEqual(record.events, ['CONNECT', 'BROWSER_CLOSE'])
})
test('native rejected login attempt verifies own revocation before closing', async () => {
  const { NativeSession } = loadNative()
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  await s.connect()
  // A rejected login attempt ends with its own verified logout; /me 200 is not a revocation proof.
  s.loginAttempted = true
  const calls = []
  s.api = async (method, apiPath) => {
    calls.push(`${method} ${apiPath}`)
    return { http: apiPath.endsWith('/logout') ? 204 : 200 }
  }
  await s.close()
  assert.deepEqual(calls, ['POST /v1/auth/logout', 'GET /v1/me'])
  assert.deepEqual(plain(s.cleanup), { logoutHttp: 204, meHttp: 200, revoked: false,
    reason: 'Logout verification unavailable' })
  assert.deepEqual(f.state.events, ['CONTEXT_CLOSE', 'BROWSER_CLOSE'])
})
