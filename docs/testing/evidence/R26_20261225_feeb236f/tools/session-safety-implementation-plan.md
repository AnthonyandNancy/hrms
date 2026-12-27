# R26 Shared Session Safety Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development or executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 修复共享审计 helper 的路径、有界请求、错误回显、身份匹配和无法核验清理边界。

**Architecture:** 维持 McpSession 现有显式凭据、一次 UI 登录和 finally 清理编排。仅收紧审计传输，不修改产品鉴权；提取可由原生适配直接调用的 own-session 清理。

**Tech Stack:** 已安装 Node.js、node:test、VM 假进程/假 page/fetch。测试只执行真实 helper 方法，不启动 MCP、浏览器或业务服务。

## Global Constraints

- 文件根目录固定为 docs/testing/evidence/R26_20261225_feeb236f/tools；不改业务文件、数据库、权限、算法、状态机、mapper 或业务资产生成。
- 已批准设计：native-transport-design.md；已有生命周期6条 GREEN 不计作产品 PASS。
- 所有测试凭据及响应都是 UNIT_FAKE；不得读取实际 .env 或使用真实账户。
- 保留旧测试 ID/语义与 RED 记录，不删除测试来获得 GREEN。
- 本任务不运行 gate:all、PHPUnit 或业务 API；产品 PASS0、FAIL0。
- 不提交 Git，不新建工作树；审计工具留在已授权证据目录，保留既有工作树和唯一报告修改。

---

### Task 1: API path and request deadline

**Files:** Modify mcp-session.cjs:198–275；Test mcp-session.test.cjs:81–101。

**Interfaces:** consumes run(fn,args)；produces api(method,apiPath,options) -> RAM response summary/data or fixed networkError. options.timeoutMs defaults15000 and must be finite 1..30000.

- [ ] **Step 1: Run existing RED without re-running lifecycle tests**

Run from repository root:

```bash
node --test --test-name-pattern='MCP tool errors|API helper rejects|API fetch' docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs
```

Expected: three selected tests FAIL for raw error echo, missing pre-dispatch path guard and missing AbortSignal. No product interaction.

- [ ] **Step 2: Append and run both additional API RED tests before implementation**

```javascript
test('API body deadline remains bounded when a fake body ignores abort', async () => {
  const { McpSession } = loadIsolated(async () => ({ status: 200,
    headers: { get: () => 'application/json' }, json: () => new Promise(() => {}) }))
  const session = new McpSession('UNIT_ACTOR')
  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
  assert.equal((await session.api('GET', '/v1/me', { timeoutMs: 15 })).networkError, 'TimeoutError')
})
test('API normalized or non-v1 paths never dispatch', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  let calls = 0
  session.run = async () => { calls++; return {} }
  for (const path of ['/login', '/v1/a/../b', '/v1/%2e%2e/me', '/v1/me#private']) {
    await assert.rejects(session.api('GET', path), /API path/)
  }
  assert.equal(calls, 0)
})
```

Run pattern 'API' while api is still unchanged. Expected normalization FAIL and stalled-body test not returning before the node:test timeout; bound that test with `{ timeout: 300 }` so RED finishes. Missing signal is separately proved by the existing test. Do not restore an implementation in RAM or write feature code before these REDs.

- [ ] **Step 3: Replace api with the complete implementation**

```javascript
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
    const signal = AbortSignal.timeout(args.timeoutMs)
    let timer, response
    const deadline = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new DOMException('Audit deadline exceeded', 'TimeoutError')), args.timeoutMs)
    })
    const request = async () => {
      const headers = { Accept: 'application/json', ...args.headers }
      if (!['GET', 'HEAD', 'OPTIONS'].includes(args.method) && args.csrf) {
        const csrfResponse = await fetch('/v1/auth/csrf', {
          headers: { Accept: 'application/json' }, credentials: 'same-origin', signal, redirect: 'error',
        })
        const token = (await csrfResponse.json().catch(() => null))?.data?.csrf_token
        if (token) headers['X-CSRF-Token'] = token
      }
      if (args.body != null && !args.rawBody) headers['Content-Type'] = 'application/json'
      response = await fetch(args.path, {
        method: args.method, headers, credentials: 'same-origin', signal, redirect: 'error',
        body: args.body == null ? undefined : args.rawBody ? args.body : JSON.stringify(args.body),
      })
      const contentType = response.headers.get('content-type') || ''
      if (contentType.includes('json')) {
        let json, jsonParseError = false
        try { json = await response.json() } catch (error) {
          if (signal.aborted) throw error
          jsonParseError = true
        }
        return { method: args.method, path: args.path, http: response.status,
          code: json?.code ?? null, message: json?.message ?? null,
          requestId: json?.request_id ?? null, data: json?.data ?? null, jsonParseError }
      }
      const buf = new Uint8Array(await response.arrayBuffer())
      const digest = await crypto.subtle.digest('SHA-256', buf)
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
```

- [ ] **Step 4: Run selected API tests GREEN**, same command with pattern 'API'. Expected all selected tests pass; only tool evidence.

### Task 2: Suppress transport errors

**Files:** Modify mcp-session.cjs:107,115,122,131；Test mcp-session.test.cjs.

**Interfaces:** rpc/call/run retain existing signatures; only fixed error text crosses the error boundary.

- [ ] **Step 1: Add actual-method RED tests**

```javascript
test('RPC errors suppress untrusted message text', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.send = msg => session.active.get(msg.id)({ error: { code: -1, message: 'UNIT_PRIVATE_MARKER' } })
  await assert.rejects(session.rpc('unit_method', {}), error => !error.message.includes('UNIT_PRIVATE'))
})
test('malformed MCP JSON is reported without its raw fragment', async () => {
  const { McpSession } = loadIsolated()
  const session = new McpSession('UNIT_ACTOR')
  session.call = async () => '### Result\nUNIT_PRIVATE'
  await assert.rejects(session.run(async () => null), /suppressed/)
})
```

Run pattern 'RPC errors|malformed MCP' before editing. Expected both FAIL for untrusted error echo.

- [ ] **Step 2: Make the exact replacements**

```javascript
// rpc callback
if (msg.error) reject(new Error('MCP RPC error; raw detail suppressed'))
// call unavailable and isError boundaries
if (!this.tools.includes(name)) throw new Error('MCP tool unavailable; raw name suppressed')
if (result.isError) throw new Error('MCP tool error; raw detail suppressed')
// run final parse
try { return JSON.parse(body) } catch {
  throw new Error('MCP result parse failed; raw fragment suppressed')
}
```

- [ ] **Step 3: Run pattern 'MCP tool errors|RPC errors|malformed MCP' GREEN**, no raw marker in errors.

### Task 3: Exact actor and reusable own-session revocation

**Files:** Modify mcp-session.cjs:138–196,278–299；Test mcp-session.test.cjs.

**Interfaces:** readSession() returns meHttp/permsHttp/userId/roles/privileged/usernameMatches/pages/nav/actionCodes/capabilities/title/path. revokeOwnSession() returns cleanup metadata only. close() retains independent transport termination.

- [ ] **Step 1: Add RED tests**

```javascript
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
```

- [ ] **Step 2: Replace readSession and extract revocation**

```javascript
async readSession() {
  const me = await this.api('GET', '/v1/me')
  const perms = await this.api('GET', '/v1/me/permissions')
  const data = me.data || {}, p = perms.data || {}
  const ui = await this.run(async page => ({
    nav: await page.locator('a.nav-link').evaluateAll(a => a.map(x => x.getAttribute('href'))),
    title: await page.title(), path: new URL(page.url()).pathname,
  }))
  return { meHttp: me.http, permsHttp: perms.http, userId: data.id ?? null,
    roles: (p.roles || []).map(r => typeof r === 'string' ? r : r.code),
    privileged: !!data.is_privileged,
    usernameMatches: typeof this.expectedUsername === 'string' && data.username === this.expectedUsername,
    pages: (p.accessible_pages || []).map(x => x.page_code || x.code || x),
    actionCodes: p.action_codes || [],
    capabilities: [...new Set((p.grants || []).map(g => g.capability_code || g.capability || g.code).filter(Boolean))],
    ...ui }
}
async revokeOwnSession() {
  if (!this.loginAttempted && !this.authenticated) return
  let logout, me
  try { logout = await this.api('POST', '/v1/auth/logout', { body: {} }) } catch {}
  try { me = await this.api('GET', '/v1/me') } catch {}
  this.cleanup = { logoutHttp: logout?.http ?? null, meHttp: me?.http ?? null, revoked: me?.http === 401 }
  if (!this.cleanup.revoked) this.cleanup.reason = 'Logout verification unavailable'
  return this.cleanup
}
```

Before login sets expectedUsername, add the actor guard; at start of close replace the old early return and inline revocation with:

```javascript
// login, after explicit credential guard and before any navigation
if (typeof username !== 'string' || !username.length) throw new Error('explicit actor required before login')
// close
if (!this.proc) {
  if (this.loginAttempted || this.authenticated) this.cleanup = {
    logoutHttp: null, meHttp: null, revoked: false, reason: 'Logout verification unavailable',
  }
  return
}
await this.revokeOwnSession()
```

Transport close/end/kill remains separately guarded. After login's readSession, reject a nonmatching actor with fixed 'Authenticated actor verification failed; raw identity suppressed'.

- [ ] **Step 3: Run the entire helper suite GREEN**

```bash
node --check docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.cjs
node --test docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs
```

Expected all helper tests pass and no real process/network. Preserve fresh logs, code/test SHA and counts. Review diff restricted to tools, then continue the separate native plan. No Git commit.

## Self-review

Design coverage: explicit credential and one-shot UI lifecycle retained; API/CSRF/body deadline covered; foreign/noncanonical path rejected; raw RPC/tool/JSON errors suppressed; exact actor and unverifiable cleanup covered; native adapter consumes revokeOwnSession. No business behavior, source gate or runtime status is changed.
