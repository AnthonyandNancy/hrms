# R26-SHARED-1 snapshot review package

No commits; Git HEAD unchanged. Base = task-1 before snapshots, Head = verified after snapshots.
Product runtime/API/browser/DB = 0. Only api and appended unit tests are under review.

## Snapshot stat
{"path":"docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.cjs","bytes":12534,"sha256":"117e5f00684aa6c5d11bf245ca71c366e391385331004a166702ed349cb1d9e6","diff_exit":1}
{"path":"docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs","bytes":14342,"sha256":"18c3343958e417d4398099c68757af1fe3a537d4ab4dfc77caf6ff9303e1501f","diff_exit":1}

## Full unified snapshot diff
diff --git a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/before-mcp-session.cjs b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/after-mcp-session.cjs
index 8acf0e1b..e436f795 100644
--- a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/before-mcp-session.cjs
+++ b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/after-mcp-session.cjs
@@ -187,101 +187,106 @@ class McpSession {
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
-    return this.run(
-      async (page, args) => {
-        return await page.evaluate(async args => {
-          const method = args.method.toUpperCase()
-          let csrf = null
-          if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && args.csrf !== false) {
-            const c = await fetch('/v1/auth/csrf', {
-              headers: { Accept: 'application/json' },
-              credentials: 'same-origin',
-            })
-            csrf = (await c.json().catch(() => null))?.data?.csrf_token || null
-          }
-          const headers = { Accept: 'application/json', ...(args.headers || {}) }
-          if (csrf) headers['X-CSRF-Token'] = csrf
-          if (args.body !== undefined && args.body !== null && !args.rawBody) {
-            headers['Content-Type'] = 'application/json'
-          }
-          const started = performance.now()
-          let response
-          try {
-            response = await fetch(args.path, {
-              method,
-              headers,
-              credentials: 'same-origin',
-              body:
-                args.body === undefined || args.body === null
-                  ? undefined
-                  : args.rawBody
-                    ? args.body
-                    : JSON.stringify(args.body),
-            })
-          } catch (error) {
-            return {
-              method,
-              path: args.path,
-              networkError: String(error?.name || 'NETWORK_ERROR'),
-              ms: Math.round(performance.now() - started),
-            }
-          }
-          const elapsed = Math.round(performance.now() - started)
-          const contentType = response.headers.get('content-type') || ''
-          if (contentType.includes('json')) {
-            const json = await response.json().catch(() => null)
-            return {
-              method,
-              path: args.path,
-              http: response.status,
-              code: json?.code || null,
-              message: json?.message || null,
-              requestId: json?.request_id || null,
-              data: json?.data ?? null,
-              ms: elapsed,
-            }
-          }
-          const buf = new Uint8Array(await response.arrayBuffer())
-          const digest = await crypto.subtle.digest('SHA-256', buf)
-          const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
-          return {
-            method,
-            path: args.path,
-            http: response.status,
-            contentType,
-            bytes: buf.byteLength,
-            sha256: hex,
-            ms: elapsed,
+    const verbs = ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']
+    if (typeof method !== 'string' || !verbs.includes(method.toUpperCase())) {
+      throw new Error('API method is outside the audit allowlist')
+    }
+    if (typeof apiPath !== 'string' || !apiPath.startsWith('/v1/') ||
+        /[\u0000-\u0020\u007f\\#]/.test(apiPath)) {
+      throw new Error('API path must stay on the /v1/ same-origin surface')
+    }
+    let target
+    try { target = new URL(apiPath, base) } catch {
+      throw new Error('API path is invalid; raw input suppressed')
+    }
+    if (target.origin !== base || !target.pathname.startsWith('/v1/') ||
+        target.pathname !== apiPath.split('?')[0]) {
+      throw new Error('API path normalization is not allowed')
+    }
+    const timeoutMs = options.timeoutMs ?? 15000
+    if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
+      throw new Error('API timeout must be between 1 and 30000 ms')
+    }
+    return this.run(async (page, args) => page.evaluate(async args => {
+      const started = performance.now()
+      // AbortSignal.timeout requires integers; the contract permits finite fractions.
+      const signal = AbortSignal.timeout(Math.ceil(args.timeoutMs))
+      let timer, response, expired = false
+      const checkDeadline = () => {
+        if (expired) throw new DOMException('Audit deadline exceeded', 'TimeoutError')
+        signal.throwIfAborted()
+      }
+      const deadline = new Promise((resolve, reject) => {
+        timer = setTimeout(() => {
+          expired = true
+          reject(new DOMException('Audit deadline exceeded', 'TimeoutError'))
+        }, args.timeoutMs)
+      })
+      const request = async () => {
+        const headers = { Accept: 'application/json', ...args.headers }
+        if (!['GET', 'HEAD', 'OPTIONS'].includes(args.method) && args.csrf) {
+          const csrfResponse = await fetch('/v1/auth/csrf', {
+            headers: { Accept: 'application/json' }, credentials: 'same-origin', signal, redirect: 'error',
+          })
+          checkDeadline()
+          const token = (await csrfResponse.json().catch(() => null))?.data?.csrf_token
+          checkDeadline()
+          if (token) headers['X-CSRF-Token'] = token
+        }
+        if (args.body != null && !args.rawBody) headers['Content-Type'] = 'application/json'
+        checkDeadline()
+        response = await fetch(args.path, {
+          method: args.method, headers, credentials: 'same-origin', signal, redirect: 'error',
+          body: args.body == null ? undefined : args.rawBody ? args.body : JSON.stringify(args.body),
+        })
+        checkDeadline()
+        const contentType = response.headers.get('content-type') || ''
+        if (contentType.includes('json')) {
+          let json, jsonParseError = false
+          try { json = await response.json() } catch (error) {
+            checkDeadline()
+            jsonParseError = true
           }
-        }, args)
-      },
-      {
-        method,
-        path: apiPath,
-        body: options.body,
-        headers: options.headers || {},
-        csrf: options.csrf !== false,
-        rawBody: !!options.rawBody,
-      },
-    )
+          checkDeadline()
+          return { method: args.method, path: args.path, http: response.status,
+            code: json?.code ?? null, message: json?.message ?? null,
+            requestId: json?.request_id ?? null, data: json?.data ?? null, jsonParseError }
+        }
+        const buf = new Uint8Array(await response.arrayBuffer())
+        checkDeadline()
+        const digest = await crypto.subtle.digest('SHA-256', buf)
+        checkDeadline()
+        return { method: args.method, path: args.path, http: response.status, contentType,
+          bytes: buf.byteLength, sha256: [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('') }
+      }
+      try {
+        return { ...(await Promise.race([request(), deadline])), ms: Math.round(performance.now() - started) }
+      } catch (error) {
+        const kind = ['AbortError', 'TimeoutError', 'TypeError'].includes(error?.name) ? error.name : 'NETWORK_ERROR'
+        return { method: args.method, path: args.path, http: response?.status ?? null,
+          networkError: kind, ms: Math.round(performance.now() - started) }
+      } finally { clearTimeout(timer) }
+    }, args), { method: method.toUpperCase(), path: apiPath, body: options.body,
+      headers: options.headers || {}, csrf: options.csrf !== false,
+      rawBody: !!options.rawBody, timeoutMs })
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

diff --git a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/before-mcp-session.test.cjs b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/after-mcp-session.test.cjs
index 728b0e28..272449c4 100644
--- a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/before-mcp-session.test.cjs
+++ b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/after-mcp-session.test.cjs
@@ -114,12 +114,161 @@ test('logout transport error never suppresses the final me check', async () => {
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
+
+// Watchdogs settle fake bodies even on the old helper: RED is finite, not cancelled.
+test('API body deadline remains bounded when a fake body ignores abort', async () => {
+  let watchdog
+  const { McpSession } = loadIsolated(async () => ({ status: 200,
+    headers: { get: () => 'application/json' },
+    json: () => new Promise(resolve => { watchdog = nativeTimeout(() => resolve({}), 80) }) }))
+  const session = new McpSession('UNIT_ACTOR')
+  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
+  try {
+    const result = await session.api('GET', '/v1/me', { timeoutMs: 15 })
+    assert.equal(result.networkError, 'TimeoutError')
+    assert.equal(result.http, 200)
+  } finally { clearTimeout(watchdog) }
+})
+test('API normalized or non-v1 paths never dispatch', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  let calls = 0
+  session.run = async () => { calls++; return {} }
+  for (const apiPath of ['/login', '/v1/a/../b', '/v1/%2e%2e/me', '/v1/me#private',
+    '//unit.invalid/v1/me', '/v1', '/v1/a/./b', '/v1/%2E./me']) {
+    await assert.rejects(session.api('GET', apiPath), /API path/)
+  }
+  assert.equal(calls, 0)
+})
+test('API control characters and backslashes never dispatch or echo input', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  let calls = 0
+  session.run = async () => { calls++; return {} }
+  for (const suffix of ['\u0000', '\t', '\n', '\r', ' ', '\u007f', '\\']) {
+    await assert.rejects(session.api('GET', '/v1/UNIT_PRIVATE_PATH' + suffix), error =>
+      /API path/.test(error.message) && !error.message.includes('UNIT_PRIVATE_PATH'))
+  }
+  assert.equal(calls, 0)
+})
+test('API validates methods and timeout before dispatch', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  let calls = 0
+  session.run = async () => { calls++; return {} }
+  for (const method of ['TRACE', 'CONNECT', 'GET\n', '', null, 42]) {
+    await assert.rejects(session.api(method, '/v1/me'), /API method/)
+  }
+  for (const timeoutMs of [0, -1, 30001, NaN, Infinity, '15']) {
+    await assert.rejects(session.api('GET', '/v1/me', { timeoutMs }), /API timeout/)
+  }
+  assert.equal(calls, 0)
+})
+test('API preserves valid paths and normalizes allowed methods with timeout limits', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  session.run = async (_fn, args) => args
+  for (const method of ['get', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']) {
+    for (const timeoutMs of [1, 30000, undefined]) {
+      const result = await session.api(method, '/v1/me?name=UNIT_FAKE%20NAME', { timeoutMs })
+      assert.equal(result.method, method.toUpperCase())
+      assert.equal(result.path, '/v1/me?name=UNIT_FAKE%20NAME')
+      assert.equal(result.timeoutMs, timeoutMs ?? 15000)
+    }
+  }
+})
+test('API uses the same signal and rejects redirects for csrf and request', async () => {
+  const calls = []
+  const { McpSession } = loadIsolated(async (url, options) => {
+    calls.push({ url, options })
+    return { status: 200, headers: { get: () => 'application/json' },
+      json: async () => url.endsWith('/csrf') ? { data: { csrf_token: 'UNIT_FAKE_CSRF' } } : {} }
+  })
+  const session = new McpSession('UNIT_ACTOR')
+  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
+  await session.api('post', '/v1/probe', { body: {}, timeoutMs: 100 })
+  assert.equal(calls.length, 2)
+  assert.ok(calls[0].options.signal instanceof AbortSignal)
+  assert.equal(calls[0].options.signal, calls[1].options.signal)
+  for (const call of calls) {
+    assert.equal(call.options.redirect, 'error')
+    assert.equal(call.options.credentials, 'same-origin')
+  }
+  assert.equal(calls[1].options.headers['X-CSRF-Token'], 'UNIT_FAKE_CSRF')
+})
+test('API deadline includes csrf body and never starts the main request after timeout', async () => {
+  let watchdog, calls = 0
+  const { McpSession } = loadIsolated(async () => {
+    calls++
+    return { status: 200, headers: { get: () => 'application/json' },
+      json: () => new Promise(resolve => { watchdog = nativeTimeout(() => resolve({}), 80) }) }
+  })
+  const session = new McpSession('UNIT_ACTOR')
+  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
+  try {
+    const result = await session.api('POST', '/v1/probe', { timeoutMs: 15 })
+    assert.equal(result.networkError, 'TimeoutError')
+    await new Promise(resolve => nativeTimeout(resolve, 100))
+    assert.equal(calls, 1)
+  } finally { clearTimeout(watchdog) }
+})
+test('API binary body deadline remains bounded when abort is ignored', async () => {
+  let watchdog
+  const { McpSession } = loadIsolated(async () => ({ status: 200,
+    headers: { get: () => 'application/octet-stream' },
+    arrayBuffer: () => new Promise(resolve => { watchdog = nativeTimeout(() => resolve(new ArrayBuffer(0)), 80) }) }))
+  const session = new McpSession('UNIT_ACTOR')
+  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
+  try { assert.equal((await session.api('GET', '/v1/download', { timeoutMs: 15 })).networkError, 'TimeoutError') }
+  finally { clearTimeout(watchdog) }
+})
+test('API csrf failure returns a fixed network error without raw echo', async () => {
+  const { McpSession } = loadIsolated(async () => { const error = new Error('UNIT_PRIVATE_ERROR'); error.name = 'UNIT_PRIVATE_ERROR'; throw error })
+  const session = new McpSession('UNIT_ACTOR')
+  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
+  const result = await session.api('POST', '/v1/probe', { timeoutMs: 100 })
+  assert.equal(result.networkError, 'NETWORK_ERROR')
+  assert.equal(JSON.stringify(result).includes('UNIT_PRIVATE_ERROR'), false)
+})
+test('API distinguishes malformed JSON and preserves falsey summary values in RAM', async () => {
+  let malformed = false
+  const { McpSession } = loadIsolated(async () => ({ status: 200,
+    headers: { get: () => 'application/json' }, json: async () => {
+      if (malformed) throw new SyntaxError('UNIT_PRIVATE_PARSE')
+      return { code: 0, message: '', request_id: '', data: false }
+    } }))
+  const session = new McpSession('UNIT_ACTOR')
+  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
+  const result = await session.api('GET', '/v1/me', { timeoutMs: 100 })
+  assert.equal(result.code, 0)
+  assert.equal(result.message, '')
+  assert.equal(result.requestId, '')
+  assert.equal(result.data, false)
+  assert.equal(result.jsonParseError, false)
+  malformed = true
+  const failure = await session.api('GET', '/v1/me', { timeoutMs: 100 })
+  assert.equal(failure.jsonParseError, true)
+  assert.equal(JSON.stringify(failure).includes('UNIT_PRIVATE_PARSE'), false)
+})
+test('API accepts finite fractional timeout and returns only binary summary', async () => {
+  const { McpSession } = loadIsolated(async () => ({ status: 200,
+    headers: { get: () => 'application/octet-stream' },
+    arrayBuffer: async () => new ArrayBuffer(0) }))
+  const session = new McpSession('UNIT_ACTOR')
+  session.run = (fn, args) => fn({ evaluate: (callback, payload) => callback(payload) }, args)
+  const result = await session.api('GET', '/v1/download', { timeoutMs: 100.5 })
+  assert.equal(result.http, 200)
+  assert.equal(result.bytes, 0)
+  assert.equal(result.sha256, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
+  assert.equal(result.data, undefined)
+  assert.equal(result.networkError, undefined)
+})
