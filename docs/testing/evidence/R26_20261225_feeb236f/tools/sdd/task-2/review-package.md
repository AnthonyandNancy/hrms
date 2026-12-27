# R26-SHARED-2 independent task review package

No commit range: user forbids commits/worktrees. Base is the immutable Task1 after snapshot; head is the frozen Task2 after snapshot. Current Git HEAD 190ee518fa6a6a109241bcc2c8033b7f05e0a0c4.

Brief: docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-2/brief.md
Report: docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-2/report.md
Root seals: docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-2/root-review-inputs.json

Approved addition: RPC timeout uses a fixed message under the same raw-method suppression requirement. Initial four-replacement checkpoint remains in report.

Base helper 117e5f00684aa6c5d11bf245ca71c366e391385331004a166702ed349cb1d9e6; tests 18c3343958e417d4398099c68757af1fe3a537d4ab4dfc77caf6ff9303e1501f.
Head helper e10a876db8d2f9b3cccdee6da3d38559e6bdbef8703c504edacb1e31e610717f; tests 575b3f2cc6f545da8c7a270c9a0875d7170beb2cef79174180bbabab4c3fec1e.
API bytes unchanged=true; old20 tests unchanged except VM process now explicitly fake=true.

## Complete stats and -U12 diff
 .../task-2/{before-mcp-session.cjs => after-mcp-session.cjs} | 12 +++++++-----
 1 file changed, 7 insertions(+), 5 deletions(-)
 ...session.test.cjs => after-mcp-session.test.cjs} | 66 +++++++++++++++++++++-
 1 file changed, 65 insertions(+), 1 deletion(-)
diff --git a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-2/before-mcp-session.cjs b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-2/after-mcp-session.cjs
index e436f795..c4727ad1 100644
--- a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-2/before-mcp-session.cjs
+++ b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-2/after-mcp-session.cjs
@@ -91,53 +91,55 @@ class McpSession {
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
-        reject(new Error(`timeout:${method}`))
+        reject(new Error('MCP RPC timeout; raw method suppressed'))
       }, 120000)
       this.active.set(id, msg => {
         clearTimeout(timer)
-        if (msg.error) reject(new Error(`MCP ${msg.error.code}: ${msg.error.message}`))
+        if (msg.error) reject(new Error('MCP RPC error; raw detail suppressed'))
         else resolve(msg)
       })
       this.send({ id, method, params })
     })
   }
 
   async call(name, args = {}) {
-    if (!this.tools.includes(name)) throw new Error(`MCP tool unavailable: ${name}`)
+    if (!this.tools.includes(name)) throw new Error('MCP tool unavailable; raw name suppressed')
     const msg = await this.rpc('tools/call', { name, arguments: args })
     const result = msg.result
     const text = (result.content || [])
       .filter(c => c.type === 'text')
       .map(c => c.text)
       .join('\n')
-    if (result.isError) throw new Error(`MCP ${name} error: ${text.slice(0, 400)}`)
+    if (result.isError) throw new Error('MCP tool error; raw detail suppressed')
     return text
   }
 
   async run(fn, args = {}) {
     const code = `async page => { const f = (${fn.toString()}); return await f(page, ${JSON.stringify(args)}); }`
     const text = await this.call('browser_run_code_unsafe', { code })
     const body = text.split('### Result\n')[1]?.split('\n###')[0]?.trim()
     if (!body) throw new Error('MCP result parse failed; raw tool code suppressed to protect credentials')
-    return JSON.parse(body)
+    try { return JSON.parse(body) } catch {
+      throw new Error('MCP result parse failed; raw fragment suppressed')
+    }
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
diff --git a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-2/before-mcp-session.test.cjs b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-2/after-mcp-session.test.cjs
index 272449c4..3e248800 100644
--- a/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-2/before-mcp-session.test.cjs
+++ b/docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-2/after-mcp-session.test.cjs
@@ -1,25 +1,25 @@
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
-    process, URL, performance, AbortSignal, DOMException, fetch: fetchImpl,
+    process: { execPath: 'UNIT_FAKE_NODE', env: {} }, URL, performance, AbortSignal, DOMException, fetch: fetchImpl,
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
@@ -263,12 +263,76 @@ test('API accepts finite fractional timeout and returns only binary summary', as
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
+
+test('RPC errors suppress untrusted message text', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  // Inject the reply directly into the real RPC callback; no connect or spawn.
+  session.send = msg => session.active.get(msg.id)({ error: {
+    code: 'UNIT_PRIVATE_CODE', message: 'UNIT_PRIVATE_MESSAGE' } })
+  await assert.rejects(session.rpc('unit_method', {}), error => {
+    assert.equal(error.message === 'MCP RPC error; raw detail suppressed', true)
+    return true
+  })
+})
+test('MCP tool errors suppress unavailable untrusted names before RPC', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  let dispatched = false
+  session.rpc = async () => { dispatched = true }
+  await assert.rejects(session.call('UNIT_PRIVATE_TOOL'), error => {
+    assert.equal(error.message === 'MCP tool unavailable; raw name suppressed', true)
+    return true
+  })
+  assert.equal(dispatched, false)
+})
+test('MCP tool errors suppress both server text and tool name', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  session.tools = ['UNIT_PRIVATE_TOOL']
+  session.rpc = async () => ({ result: { isError: true, content: [
+    { type: 'text', text: 'UNIT_PRIVATE_MESSAGE' },
+    { type: 'text', text: 'UNIT_PRIVATE_DETAIL' } ] } })
+  await assert.rejects(session.call('UNIT_PRIVATE_TOOL'), error => {
+    assert.equal(error.message === 'MCP tool error; raw detail suppressed', true)
+    return true
+  })
+})
+test('malformed MCP JSON is reported without its raw fragment', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  session.call = async () => '### Result\nUNIT_PRIVATE_FRAGMENT\n### End'
+  await assert.rejects(session.run(async () => null), error => {
+    assert.equal(error.message === 'MCP result parse failed; raw fragment suppressed', true)
+    return true
+  })
+})
+test('RPC timeout suppresses untrusted method text within a fake deadline', async () => {
+  const { McpSession } = loadIsolated()
+  const session = new McpSession('UNIT_ACTOR')
+  session.send = () => {} // Fake transport deliberately supplies no reply.
+  let watchdog, watchdogFired = false
+  const deadline = new Promise((resolve, reject) => {
+    watchdog = nativeTimeout(() => {
+      watchdogFired = true
+      reject(new Error('UNIT_WATCHDOG_EXPIRED'))
+    }, 300)
+  })
+  try {
+    await assert.rejects(Promise.race([session.rpc('UNIT_PRIVATE_METHOD', {}), deadline]), error => {
+      assert.equal(watchdogFired, false)
+      assert.equal(error.message === 'MCP RPC timeout; raw method suppressed', true)
+      return true
+    })
+    assert.equal(session.active.size, 0)
+  } finally { clearTimeout(watchdog) }
+})
