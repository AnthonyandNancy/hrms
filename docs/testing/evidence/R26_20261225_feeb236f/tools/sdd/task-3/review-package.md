# R26-SHARED-3 independent task review package

No commit range: user forbids commits/worktrees. Base is the immutable Task2 after snapshot; head is the frozen Task3 after snapshot. Current Git HEAD 190ee518fa6a6a109241bcc2c8033b7f05e0a0c4.

Brief: docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/brief.md
Report: docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/report.md
Root seals: docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/root-review-inputs.json

Base helper e10a876db8d2f9b3cccdee6da3d38559e6bdbef8703c504edacb1e31e610717f; tests 575b3f2cc6f545da8c7a270c9a0875d7170beb2cef79174180bbabab4c3fec1e.
Head helper 0345a4b38081c69e3ef4ee8232bb485e9ab2abfd6369ce6a9ebf32d48970f576; tests b6a723eb15c81691f542a7f3a1fd5f045afe1acd5ef7ed27172f85262ed284ac.
API bytes unchanged=true; old25 test prefix byte-identical=true.
Old 25 test IDs/bodies are unchanged; 12 focused tests are appended. The full diff is included below without pruning.
The RED recheck uses byte-exact copies of the frozen baseline helper and final test under sdd/task-3/red-recheck/.
Writer status: DONE_WITH_CONCERNS. Concerns are documented in the report and are for independent adjudication.

## Complete stats
...efore-mcp-session.cjs => after-mcp-session.cjs} | 85 +++++++++++++---------
 1 file changed, 50 insertions(+), 35 deletions(-)
...session.test.cjs => after-mcp-session.test.cjs} | 195 +++++++++++++++++++++
 1 file changed, 195 insertions(+)

## Complete -U12 diff: helper
diff --git a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/before-mcp-session.cjs b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/after-mcp-session.cjs
index c4727ad1..c0a44066 100644
--- a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/before-mcp-session.cjs
+++ b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/after-mcp-session.cjs
@@ -132,78 +132,84 @@ class McpSession {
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
+    if (typeof username !== 'string' || !username.length) {
+      throw new Error('explicit actor required before login')
+    }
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
+      if (!this.session.usernameMatches) {
+        throw new Error('Authenticated actor verification failed; raw identity suppressed')
+      }
     }
     return result
   }
 
   async readSession() {
-    return this.run(async page => {
-      const { me, perms } = await page.evaluate(async () => {
-        const call = async path => {
-          const r = await fetch(path, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
-          const j = await r.json().catch(() => null)
-          return { http: r.status, j }
-        }
-        return { me: await call('/v1/me'), perms: await call('/v1/me/permissions') }
-      })
-      const data = me.j?.data || {}
-      const p = perms.j?.data || {}
-      return {
-        meHttp: me.http,
-        permsHttp: perms.http,
-        roles: (p.roles || []).map(r => (typeof r === 'string' ? r : r.code)),
-        privileged: !!data.is_privileged,
-        usernameMatches: typeof data.username === 'string' && data.username.length > 0,
-        pages: (p.accessible_pages || []).map(x => x.page_code || x.code || x),
-        nav: await page.locator('a.nav-link').evaluateAll(a => a.map(x => x.getAttribute('href'))),
-        actionCodes: p.action_codes || [],
-        capabilities: [...new Set((p.grants || []).map(g => g.capability_code || g.capability || g.code).filter(Boolean))],
-        title: await page.title(),
-        path: new URL(page.url()).pathname,
-      }
-    })
+    const me = await this.api('GET', '/v1/me')
+    const perms = await this.api('GET', '/v1/me/permissions')
+    const data = me.data || {}, p = perms.data || {}
+    const ui = await this.run(async page => ({
+      nav: await page.locator('a.nav-link').evaluateAll(a => a.map(x => x.getAttribute('href'))),
+      title: await page.title(),
+      path: new URL(page.url()).pathname,
+    }))
+    // A missing or empty identity on either side must never satisfy the equality check.
+    const actor = typeof this.expectedUsername === 'string' && this.expectedUsername.length > 0
+    return {
+      meHttp: me.http,
+      permsHttp: perms.http,
+      userId: data.id ?? null,
+      roles: (p.roles || []).map(r => (typeof r === 'string' ? r : r.code)),
+      privileged: !!data.is_privileged,
+      usernameMatches: actor && typeof data.username === 'string' && data.username.length > 0 &&
+        data.username === this.expectedUsername,
+      pages: (p.accessible_pages || []).map(x => x.page_code || x.code || x),
+      nav: ui.nav,
+      actionCodes: p.action_codes || [],
+      capabilities: [...new Set((p.grants || []).map(g => g.capability_code || g.capability || g.code).filter(Boolean))],
+      title: ui.title,
+      path: ui.path,
+    }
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
@@ -274,46 +280,55 @@ class McpSession {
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
-    if (!this.proc) return
-    // Closing Chromium is not server-side logout. Revoke only this isolated session.
-    if (this.loginAttempted || this.authenticated) {
-      let logout, me
-      try { logout = await this.api('POST', '/v1/auth/logout', { body: {} }) } catch {}
-      // Always verify, even when logout failed or the login result was ambiguous.
-      try { me = await this.api('GET', '/v1/me') } catch {}
-      this.cleanup = { logoutHttp: logout?.http ?? null, meHttp: me?.http ?? null,
-        revoked: me?.http === 401 }
-      if (!this.cleanup.revoked) this.cleanup.reason = 'Logout verification unavailable'
+    if (!this.proc) {
+      // No transport means no revocation proof; never downgrade a cleanup that already verified.
+      if (!this.cleanup && (this.loginAttempted || this.authenticated)) this.cleanup = {
+        logoutHttp: null, meHttp: null, revoked: false, reason: 'Logout verification unavailable',
+      }
+      return
     }
+    // Closing Chromium is not server-side logout. Revoke only this isolated session.
+    await this.revokeOwnSession()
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
+
+  async revokeOwnSession() {
+    if (!this.loginAttempted && !this.authenticated) return
+    let logout, me
+    try { logout = await this.api('POST', '/v1/auth/logout', { body: {} }) } catch {}
+    // Always verify, even when logout failed or the login result was ambiguous.
+    try { me = await this.api('GET', '/v1/me') } catch {}
+    this.cleanup = { logoutHttp: logout?.http ?? null, meHttp: me?.http ?? null, revoked: me?.http === 401 }
+    if (!this.cleanup.revoked) this.cleanup.reason = 'Logout verification unavailable'
+    return this.cleanup
+  }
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

## Complete -U12 diff: tests
diff --git a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/before-mcp-session.test.cjs b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/after-mcp-session.test.cjs
index 3e248800..ad959133 100644
--- a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/before-mcp-session.test.cjs
+++ b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/after-mcp-session.test.cjs
@@ -327,12 +327,207 @@ test('RPC timeout suppresses untrusted method text within a fake deadline', asyn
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
+
+// --- Task3 appended tests: exact actor and reusable own-session revocation ---
+// The three approved Task3 RED tests first, then focused coverage. All boundaries stay UNIT_FAKE.
+// VM-realm results are compared as plain data: prototype identity across realms is not behavior.
+const plain = value => value == null ? value : JSON.parse(JSON.stringify(value))
+test('explicit actor is required before any login action', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  let actions = 0
+  session.navigate = async () => { actions++ }
+  session.run = async () => ({ status: 400 })
+  await assert.rejects(session.login('', 'UNIT_FAKE_CREDENTIAL'), /explicit actor/)
+  assert.equal(actions, 0)
+})
+test('missing transport never implies verified revocation', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  session.loginAttempted = true
+  await session.close()
+  assert.equal(session.cleanup?.revoked, false)
+})
+test('readSession requires the exact expected actor', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  session.expectedUsername = 'UNIT_EXPECTED'
+  session.api = async (_method, path) => ({ http: 200, data: path === '/v1/me'
+    ? { id: 1, username: 'UNIT_OTHER', roles: [] } : {} })
+  session.run = (fn, args) => fn({ evaluate: async () => ({ me: { http: 200,
+    j: { data: { id: 1, username: 'UNIT_OTHER' } } }, perms: { http: 200, j: { data: {} } } }),
+    locator: () => ({ evaluateAll: async () => [] }), title: async () => 'UNIT',
+    url: () => 'http://localhost:5180/account' }, args)
+  assert.equal((await session.readSession()).usernameMatches, false)
+})
+test('readSession derives roles and the bounded UI projection from the shared API', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  session.expectedUsername = 'UNIT_EXPECTED'
+  const calls = []
+  session.api = async (method, apiPath) => {
+    calls.push(`${method} ${apiPath}`)
+    if (apiPath === '/v1/me') {
+      return { http: 200, data: { id: 7, username: 'UNIT_EXPECTED', is_privileged: true } }
+    }
+    return { http: 200, data: {
+      roles: ['UNIT_ROLE_STRING', { code: 'UNIT_ROLE_OBJECT' }],
+      accessible_pages: [{ page_code: 'UNIT_PAGE_A' }, { code: 'UNIT_PAGE_B' }, 'UNIT_PAGE_C'],
+      action_codes: ['UNIT_ACTION'],
+      grants: [{ capability_code: 'UNIT_CAP_A' }, { capability: 'UNIT_CAP_A' }, { code: 'UNIT_CAP_B' }, {}],
+    } }
+  }
+  // The evaluate stub only feeds the retired page-fetch path so RED fails on an assertion, not a fixture.
+  session.run = (fn, args) => fn({
+    evaluate: async () => ({ me: { http: 200, j: { data: { id: 7, username: 'UNIT_EXPECTED' } } },
+      perms: { http: 200, j: { data: {} } } }),
+    locator: () => ({ evaluateAll: async () => ['/account', '/employees'] }),
+    title: async () => 'UNIT_TITLE', url: () => 'http://localhost:5180/account' }, args)
+  const result = await session.readSession()
+  assert.deepEqual(calls, ['GET /v1/me', 'GET /v1/me/permissions'])
+  assert.deepEqual(plain(result), {
+    meHttp: 200, permsHttp: 200, userId: 7,
+    roles: ['UNIT_ROLE_STRING', 'UNIT_ROLE_OBJECT'], privileged: true, usernameMatches: true,
+    pages: ['UNIT_PAGE_A', 'UNIT_PAGE_B', 'UNIT_PAGE_C'], nav: ['/account', '/employees'],
+    actionCodes: ['UNIT_ACTION'], capabilities: ['UNIT_CAP_A', 'UNIT_CAP_B'],
+    title: 'UNIT_TITLE', path: '/account',
+  })
+})
+test('readSession never treats a missing actor identity as a match', async () => {
+  const { McpSession } = loadIsolated()
+  const cases = [
+    { expected: undefined, me: { id: 1 } },
+    { expected: undefined, me: { id: 1, username: undefined } },
+    { expected: '', me: { id: 1, username: '' } },
+    { expected: 'UNIT_EXPECTED', me: { id: 1 } },
+    { expected: 'UNIT_EXPECTED', me: { id: 1, username: '' } },
+  ]
+  for (const item of cases) {
+    const session = new McpSession('UNIT_ACTOR')
+    if (item.expected !== undefined) session.expectedUsername = item.expected
+    session.api = async () => ({ http: 200, data: item.me })
+    session.run = (fn, args) => fn({
+      evaluate: async () => ({ me: { http: 200, j: { data: item.me } }, perms: { http: 200, j: { data: {} } } }),
+      locator: () => ({ evaluateAll: async () => [] }), title: async () => 'UNIT',
+      url: () => 'http://localhost:5180/account' }, args)
+    assert.equal((await session.readSession()).usernameMatches, false, JSON.stringify(item))
+  }
+})
+test('post-200 actor mismatch rejects with the fixed suppressed message and still cleans up', async () => {
+  const { McpSession } = loadIsolated()
+  for (const meData of [{ id: 1, username: 'UNIT_OTHER' }, { id: 1 }, { id: 1, username: '' }]) {
+    const { session, events } = disposable(McpSession)
+    // evaluate/evaluateAll/title/url only feed the retired page-fetch path so RED fails on an assertion.
+    const page = { evaluate: async () => ({ me: { http: 200, j: { data: meData } },
+      perms: { http: 200, j: { data: {} } } }),
+      locator: () => ({ waitFor: async () => {}, fill: async () => {}, click: async () => {},
+        evaluateAll: async () => [] }),
+      title: async () => 'UNIT', url: () => 'http://localhost:5180/account',
+      waitForResponse: async () => ({ status: () => 200, json: async () => ({ code: 'OK' }) }),
+      waitForURL: async () => {} }
+    session.navigate = async () => {}
+    session.run = (fn, args) => fn(page, args)
+    session.api = async (method, apiPath) => {
+      events.push(`${method} ${apiPath}`)
+      if (apiPath === '/v1/me') return { http: 200, data: meData }
+      if (apiPath === '/v1/me/permissions') return { http: 200, data: { roles: [] } }
+      return { http: 204 }
+    }
+    await assert.rejects(session.login('UNIT_EXPECTED', 'UNIT_FAKE_CREDENTIAL'), error => {
+      assert.equal(error.message, 'Authenticated actor verification failed; raw identity suppressed')
+      assert.equal(error.message.includes('UNIT_OTHER'), false)
+      assert.equal(error.message.includes('UNIT_EXPECTED'), false)
+      return true
+    })
+    assert.equal(session.authenticated, true)
+    await session.close()
+    assert.deepEqual(events, ['GET /v1/me', 'GET /v1/me/permissions',
+      'POST /v1/auth/logout', 'GET /v1/me', 'KILL'])
+    assert.deepEqual(plain(session.cleanup), { logoutHttp: 204, meHttp: 200, revoked: false,
+      reason: 'Logout verification unavailable' })
+  }
+})
+test('revokeOwnSession verifies independently after a logout transport failure', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  assert.equal(typeof session.revokeOwnSession, 'function')
+  session.authenticated = true
+  const events = []
+  session.api = async (method, apiPath) => {
+    events.push(`${method} ${apiPath}`)
+    if (apiPath === '/v1/auth/logout') throw new Error('UNIT_LOGOUT_AMBIGUOUS')
+    return { http: 401 }
+  }
+  const cleanup = await session.revokeOwnSession()
+  assert.deepEqual(events, ['POST /v1/auth/logout', 'GET /v1/me'])
+  assert.deepEqual(plain(cleanup), { logoutHttp: null, meHttp: 401, revoked: true })
+  assert.equal(session.cleanup, cleanup)
+})
+test('revokeOwnSession reports unavailable verification without a 401 proof', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  assert.equal(typeof session.revokeOwnSession, 'function')
+  session.loginAttempted = true
+  const events = []
+  session.api = async (method, apiPath) => {
+    events.push(`${method} ${apiPath}`)
+    if (apiPath === '/v1/auth/logout') return { http: 500 }
+    return { http: null, networkError: 'NETWORK_ERROR' }
+  }
+  const cleanup = await session.revokeOwnSession()
+  assert.deepEqual(events, ['POST /v1/auth/logout', 'GET /v1/me'])
+  assert.deepEqual(plain(cleanup), { logoutHttp: 500, meHttp: null, revoked: false,
+    reason: 'Logout verification unavailable' })
+  assert.equal(events.some(item => item.includes('/v1/auth/login')), false)
+})
+test('revokeOwnSession never acts when no login was attempted', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  assert.equal(typeof session.revokeOwnSession, 'function')
+  let calls = 0
+  session.api = async () => { calls++; return { http: 401 } }
+  assert.equal(await session.revokeOwnSession(), undefined)
+  assert.equal(calls, 0)
+  assert.equal(session.cleanup, undefined)
+})
+test('missing transport revokes nothing and reports unavailable verification', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  session.authenticated = true
+  let calls = 0
+  session.api = async () => { calls++; return { http: 401 } }
+  await session.close()
+  assert.equal(calls, 0)
+  assert.deepEqual(plain(session.cleanup), { logoutHttp: null, meHttp: null, revoked: false,
+    reason: 'Logout verification unavailable' })
+  assert.equal(session.proc, null)
+})
+test('rejected empty actor never marks login as attempted', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  session.navigate = async () => { throw new Error('UNIT_NAVIGATION_FORBIDDEN') }
+  session.run = async () => { throw new Error('UNIT_ACTION_FORBIDDEN') }
+  await assert.rejects(session.login('', 'UNIT_FAKE_CREDENTIAL'), /explicit actor required before login/)
+  assert.equal(session.loginAttempted, undefined)
+  assert.equal(session.expectedUsername, undefined)
+})
+test('a second close cannot downgrade a verified revocation', async () => {
+  const { McpSession } = loadIsolated()
+  const { session } = disposable(McpSession)
+  session.authenticated = true
+  await session.close()
+  assert.equal(session.cleanup?.revoked, true)
+  const verified = session.cleanup
+  await session.close()
+  assert.equal(session.cleanup, verified)
+  assert.equal(session.cleanup?.revoked, true)
+})
