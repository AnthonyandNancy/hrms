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

