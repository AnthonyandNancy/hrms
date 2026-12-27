# R26 Native Transport Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development or executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 提供无 MCP CLI 自动磁盘日志的原生 Playwright 审计适配，先完成纯假验证，不提前启动浏览器。

**Architecture:** NativeSession extends已修补的McpSession，复用一次真实UI登录、严格API和own-session清理，仅替换connect/run/navigate/close。每actor独立新上下文；原始观察在RAM，截图只返回已遮罩Buffer。

**Tech Stack:** 已安装 playwright-core；已观察 Chromium headless shell；node:test。禁止安装与第三方包修改。

## Global Constraints

- 唯一允许写入目录是 docs/testing/evidence/R26_20261225_feeb236f/tools；不提交Git、不改变当前业务工作树。
- 前置：session-safety-implementation-plan.md全部纯假GREEN。
- 源码、所有有效文档、独立原子资产、工具隐私静态门槛闭合前，不调用真实connect。
- 不经MCP CLI，不配置trace/HAR/video，不备份cookie，不接管旧浏览器或旧管理员两会话。
- acceptDownloads:false、serviceWorkers:block；外源HTTP及WebSocket拒绝；不点击外发/打印/复制凭据等有未批准副作用的操作。
- 不禁用或修改沙箱环境配置。只检测自身debug日志开关；存在风险时BLOCKED，不清除管理器的NODE_OPTIONS。
- JSON/Console/DOM/API原始内容仅RAM；白名单摘要由运行器构造，原生适配不写文件。
- 所有真实attempt必须finally own logout、/me401。缺核验保持BLOCKED，不seed重登。

---

### Task 1: Native adapter

**Files:** Create tools/native-session.cjs and tools/native-session.test.cjs（此处及后文tools均指Global目录）。

**Interfaces:** NativeSession(label,{browserType?}) supplies connect()/run(fn,args)/navigate(url)/safeScreenshot(selectors)/consoleProjection()/close(). browserType is the actual Playwright launch boundary, injected only as a fake for unit tests. Default module load is deferred until real connect. openNativeSession(label,actor,credential,options) owns initialization failure cleanup.

- [ ] **Step 1: Write all fake tests, including Task2 below, and observe missing-adapter RED**

```javascript
const test = require('node:test')
const assert = require('node:assert/strict')
function fakeBrowser() {
  const state = { events: [], config: null, screenshotOptions: null }
  const handlers = {}
  const page = { on: (name, fn) => { handlers[name] = fn },
    goto: async () => {}, locator: () => ({ count: async () => 1,
      boundingBox: async () => ({ x: 0, y: 0, width: 100, height: 100 }) }),
    screenshot: async opts => { state.screenshotOptions = opts; return Buffer.from('UNIT_MASKED_PNG') } }
  const context = { route: async (_pattern, fn) => { state.route = fn },
    routeWebSocket: async (_pattern, fn) => { state.wsRoute = fn },
    newPage: async () => page, setDefaultTimeout() {}, setDefaultNavigationTimeout() {},
    close: async () => { state.events.push('CONTEXT_CLOSE') } }
  const browser = { newContext: async opts => { state.config = opts; return context },
    close: async () => { state.events.push('BROWSER_CLOSE') } }
  const browserType = { launch: async () => browser }
  return { state, page, context, browserType, handlers }
}
test('native context disables automatic sensitive artifacts', async () => {
  const { NativeSession } = require('./native-session.cjs')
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
  const { NativeSession } = require('./native-session.cjs')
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
  const { NativeSession } = require('./native-session.cjs')
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  await s.connect()
  s.loginAttempted = true
  s.api = async (_method, path) => {
    f.state.events.push(path)
    if (path.endsWith('/logout')) throw new Error('UNIT_AMBIGUOUS')
    return { http: 401 }
  }
  await s.close()
  assert.equal(s.cleanup.revoked, true)
  assert.deepEqual(f.state.events, ['/v1/auth/logout', '/v1/me', 'CONTEXT_CLOSE', 'BROWSER_CLOSE'])
})
```

Run: node --test docs/testing/evidence/R26_20261225_feeb236f/tools/native-session.test.cjs. All tests are written before native-session.cjs exists and FAIL for that absent implementation; no real browser/package is loaded. Include the complete Task2 tests in this RED run, not after Step2.

- [ ] **Step 2: Create the complete adapter**

```javascript
const { McpSession, base } = require('./mcp-session.cjs')
const chrome = 'D:/Develop/playwright-browsers/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe'
const core = 'D:/Develop/playwright-mcp/node_modules/playwright-core'
class NativeSession extends McpSession {
  constructor(label, options = {}) {
    super(label)
    this.browserType = options.browserType
    this.browser = null; this.context = null; this.page = null
    this.rawConsole = []; this.rawPageErrors = []
  }
  async connect() {
    if (process.env.DEBUG || process.env.PWDEBUG || process.env.NODE_DEBUG) {
      throw new Error('Native debug logging must be inactive before launch')
    }
    try {
      const type = this.browserType || require(core).chromium
      this.browser = await type.launch({ executablePath: chrome, headless: true })
      this.context = await this.browser.newContext({ baseURL: base, timezoneId: 'Asia/Singapore',
        viewport: { width: 1440, height: 960 }, acceptDownloads: false, serviceWorkers: 'block' })
      this.context.setDefaultTimeout(5000)
      this.context.setDefaultNavigationTimeout(20000)
      await this.context.route('**/*', async route => {
        const url = new URL(route.request().url())
        if (url.origin === base) await route.continue()
        else await route.abort('blockedbyclient')
      })
      await this.context.routeWebSocket('**', ws => {
        const url = new URL(ws.url())
        url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
        if (url.origin === base) ws.connectToServer()
        else ws.close()
      })
      this.page = await this.context.newPage()
      this.page.on('console', msg => {
        if (this.rawConsole.length < 100) this.rawConsole.push({ type: msg.type(), text: msg.text() })
      })
      this.page.on('pageerror', error => {
        if (this.rawPageErrors.length < 50) this.rawPageErrors.push(String(error))
      })
      return this
    } catch {
      await this.close()
      throw new Error('Native initialization failed; raw detail suppressed')
    }
  }
  async run(fn, args = {}) {
    if (!this.page) throw new Error('Native page is unavailable')
    let timer
    try {
      return await Promise.race([Promise.resolve().then(() => fn(this.page, args)),
        new Promise((resolve, reject) => {
          timer = setTimeout(() => reject(new Error('Native action deadline exceeded')), 60000)
        })])
    } catch {
      throw new Error('Native action failed; raw detail suppressed')
    } finally { clearTimeout(timer) }
  }
  async navigate(url) {
    let target
    try { target = new URL(url, base) } catch {
      throw new Error('Native URL is invalid; raw detail suppressed')
    }
    if (target.origin !== base) throw new Error('Native navigation must remain same-origin')
    return this.run(page => page.goto(target.href, { waitUntil: 'domcontentloaded' }))
  }
  async safeScreenshot(selectors) {
    if (!Array.isArray(selectors) || !selectors.length) throw new Error('Screenshot mask is required')
    return this.run(async page => {
      const mask = selectors.map(selector => page.locator(selector))
      const counts = await Promise.all(mask.map(locator => locator.count()))
      const boxes = await Promise.all(mask.map(locator => locator.boundingBox()))
      if (counts.some(count => count < 1) || boxes.some(box => !box || box.width <= 0 || box.height <= 0)) {
        throw new Error('Screenshot mask target is unavailable')
      }
      return page.screenshot({ type: 'png', mask, maskColor: '#101827' })
    })
  }
  consoleProjection() {
    return { total: this.rawConsole.length, errors: this.rawConsole.filter(x => x.type === 'error').length,
      warnings: this.rawConsole.filter(x => x.type === 'warning').length, pageErrors: this.rawPageErrors.length }
  }
  async close() {
    try { await this.revokeOwnSession() } finally {
      try { if (this.context) await this.context.close() } catch { this.contextCloseUnverified = true }
      try { if (this.browser) await this.browser.close() } catch { this.browserCloseUnverified = true }
      this.page = null; this.context = null; this.browser = null
      this.rawConsole.length = 0; this.rawPageErrors.length = 0
    }
  }
}
async function openNativeSession(label, actor, credential, options = {}) {
  const session = new NativeSession(label, options)
  try {
    await session.connect()
    const result = await session.login(actor, credential)
    if (result.status !== 200) throw new Error('Native login did not return HTTP 200')
    return session
  } catch (error) { await session.close(); throw error }
}
module.exports = { NativeSession, openNativeSession }
```

- [ ] **Step 3: Run initial tests GREEN**, and node --check tools/native-session.cjs. These are only fake transport checks.

### Task 2: Additional fake safety boundaries included before Task1 implementation

**Files:** Append tools/native-session.test.cjs；native-session.cjs only if a RED exposes missing boundary.

**Interfaces:** fakeBrowser() above supplies captured route/ws handlers, initialization and termination events. Tests must use the actual NativeSession methods, not stub those methods.

- [ ] **Step 1: Add route and RAM tests as part of Task1 RED, before creating the adapter**

```javascript
test('native foreign HTTP and WebSocket routes never connect', async () => {
  const { NativeSession } = require('./native-session.cjs')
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
  const { NativeSession } = require('./native-session.cjs')
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    f.handlers.console({ type: () => 'error', text: () => 'UNIT_PRIVATE' })
    assert.equal(s.rawConsole[0].text, 'UNIT_PRIVATE')
    assert.equal(JSON.stringify(s.consoleProjection()).includes('UNIT_PRIVATE'), false)
  } finally { await s.close() }
})
```

Add the following required tests before creating the adapter; no deliberate implementation removal or RAM restore is used.

```javascript
test('native incomplete mask never takes a screenshot', async () => {
  const { NativeSession } = require('./native-session.cjs')
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  try {
    await s.connect()
    f.page.locator = () => ({ count: async () => 0, boundingBox: async () => null })
    await assert.rejects(s.safeScreenshot(['.missing']))
    assert.equal(f.state.screenshotOptions, null)
  } finally { await s.close() }
})
test('native initialization failure closes an already-created browser', async () => {
  const { NativeSession } = require('./native-session.cjs')
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  const browser = await f.browserType.launch()
  browser.newContext = async () => { throw new Error('UNIT_PRIVATE') }
  await assert.rejects(s.connect(), /suppressed/)
  assert.deepEqual(f.state.events, ['BROWSER_CLOSE'])
})
test('native actor contexts are independent', async () => {
  const { NativeSession } = require('./native-session.cjs')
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
  const { NativeSession } = require('./native-session.cjs')
  const f = fakeBrowser(), s = new NativeSession('UNIT', { browserType: f.browserType })
  await s.connect()
  f.context.close = async () => { throw new Error('UNIT_PRIVATE') }
  await s.close()
  assert.equal(s.contextCloseUnverified, true)
  assert.deepEqual(f.state.events, ['BROWSER_CLOSE'])
})
```

Record exactly which adapter version produced each RED/GREEN. Caller must separately confirm that the located masks cover every sensitive area; fake mask tests do not prove real pixel privacy.

- [ ] **Step 2: Run combined tool tests**

```bash
node --test docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs docs/testing/evidence/R26_20261225_feeb236f/tools/native-session.test.cjs
```

Expected all fake tests GREEN; source/test digests and counts recorded. Review all added functions; no MCP child, real browser or HTTP occurred.

### Task 3: Gate and real-operation handoff

**Files:** Evidence-only gate record and sole final report, after all readers finish. No product code.

- [ ] Independently validate fresh source/document/asset seals, exact parity scope1217shared/1old-only/2new-only, Data mapping closure and all historical222 definitions.
- [ ] Read and review native module import behavior and installed core defaults; confirm no automatic console file/HAR/video/tracing, download denial, debug flags and raw-RAM sinks.
- [ ] Only after the total gate closes, obtain fresh company/UTC clock and run synthetic about:blank masking/privacy preflight. Inspect only the already-masked PNG; do not create original screenshots or thumbnails.
- [ ] Then one correct administrator UI login using the explicitly supplied credential; finally own logout and /me401. Start atomic owned-role/field/button/API/flow tests only with verified actor.
- [ ] Browser download remains individually BLOCKED under privacy policy; API export-byte assertions are separate, never relabeled as download PASS.
- [ ] Record cleanup and immutable owned residue through normal APIs. Old administrator two sessions, seed roles/accounts and historical rows remain untouched.

## Self-review

The approved design's native import, per-actor context, same-origin boundary, RAM console, safe screenshot, download denial, bounded action/API and independent finally cleanup are assigned above. Source and runtime gates remain separate. No second report, installation, fakeproc compatibility facade, fs monkeypatch, cookie backup or product authorization evaluator is introduced.
