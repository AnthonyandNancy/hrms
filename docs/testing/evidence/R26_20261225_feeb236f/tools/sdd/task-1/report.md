# R26-SHARED-1 实施报告

状态：DONE_WITH_CONCERNS。仅完成 API path and request deadline；无 commits、stage、worktree 操作。

## 范围及实际交互计数

- 工作目录：`D:\code\ai\factoryHR`；需求仅来自 `tools/sdd/task-1/brief.md`，未读取完整多任务计划。
- 修改的共享文件：`tools/mcp-session.cjs`（仅 api 方法）、`tools/mcp-session.test.cjs`（仅末尾追加；旧测试字节和 ID 保留）。路径均相对 `docs/testing/evidence/R26_20261225_feeb236f/`。
- 其余新增文件仅为 `tools/sdd/task-1/report.md` 和本报告列出的日志。
- 既有 `before-mcp-session.cjs`、`before-mcp-session.test.cjs`、`baseline.json`、`brief.md` 未覆盖。
- real product interactions = 0；real browser launches/interactions = 0；real API requests = 0；real product/MCP processes launched = 0；DB operations = 0；实际 .env reads = 0；真实 credentials reads/uses = 0。
- 允许的 Node 单元测试/语法检查及 shell 命令确有执行，不将它们误称为“未执行任何进程”。VM 内 child spawn 被禁止；没有 connect 调用。fs/env/page/fetch 都使用既有隔离边界和 UNIT_FAKE。
- 产品 PASS = 0；产品 FAIL = 0。gate:all / PHP / 产品构建 / 产品闭环均 NOT RUN。
- 原始响应 data 仅留在测试 RAM 中；没有持久化响应、token、cookie、credential 或真实业务数据。RED 日志仅包含预先声明的 UNIT 假错误标记及断言，不是实际响应正文。

## 实施及根因

1. api 旧实现未经输入检查就调用 run；因此外域、非 /v1/、URL dot-segment 归一化和控制字符可越过审计调度边界。现在方法 allowlist、路径类型/前缀/控制字符/backslash/fragment、URL origin 与原 pathname 相等检查均在 run 前执行；错误为固定描述，不拼接原始输入。
2. 旧实现无 AbortSignal，CSRF 在 try 外，正文读取/摘要计算不在有界请求范围。现在一个 signal 覆盖 CSRF 与主请求，redirect:error 与 credentials:same-origin 均显式设置；一个 Promise.race 截止时间覆盖 CSRF、headers、JSON/binary body 和 SHA256；finally 清除显式 timer。所有网络异常只返回固定 allowlist 名称或 NETWORK_ERROR。
3. 对 brief 的必要修正：仅 Promise.race 不会取消忽略 abort 的后台 body continuation。阶段边界增加 checkDeadline（expired 标记和 signal.throwIfAborted），阻止已超时 CSRF body 后继续发起主请求；新增测试等待 watchdog 真正完成后验证主请求计数仍为 1。
4. finite 1..30000 允许小数，但 AbortSignal.timeout 需要整数；signal 使用 Math.ceil，显式 deadline 保留原 timeoutMs。小数及二进制摘要测试属于旧行为保护，实施前已 GREEN，未假称新增 RED。
5. 保留 JSON nullish 值及 RAM data；畸形 JSON 提供 jsonParseError，不回显解析异常。二进制仅返回 bytes/sha256 等摘要。

## TDD 与执行顺序

已在写 feature code 前加载 test-driven-development 和 systematic-debugging；亦加载 using-superpowers（subagent skip）、executing-plans、verification-before-completion。

下列主命令均从 repository root 执行。测试命令均以 `> <任务日志> 2>&1; result=$?; cat <任务日志>; echo EXIT_CODE=$result; exit "$result"` 包装保留实际输出/退出码，没有 `|| true`。具体正文输出在后续证据章节原样收录。

| 阶段 | 精确主体命令 | 日志 | 计数与 exit |
|---|---|---|---|
| 既有 RED（未重跑生命周期） | `node --test --test-name-pattern='MCP tool errors|API helper rejects|API fetch' docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs` | red-existing.log | tests3/pass0/fail3/cancelled0/exit1 |
| 追加后 API RED（api 仍旧） | `node --test --test-name-pattern='API' docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs` | red-api-extra.log | tests12/pass0/fail12/cancelled0/exit1 |
| 兼容性预检，非 RED | `node --test --test-name-pattern='API accepts finite' docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs` | red-api-fractional.log（历史命名，内容 GREEN） | tests1/pass1/fail0/exit0 |
| 最终 API GREEN | `node --test --test-name-pattern='API' docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs` | green-api.log | tests13/pass13/fail0/cancelled0/exit0 |
| 最终已知 Task2 RED | `node --test --test-name-pattern='MCP tool errors' docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs` | final-mcp-known-red.log | tests1/pass0/fail1/exit1 |
| 最终语法 | `node --check docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.cjs`；`node --check docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs` | final-check.log | 各 exit0；不是 test count |

既有 RED 的期望原因：MCP 原始假错误回显是 Task2 的已知缺陷；API 外域调用缺少预调度拒绝；API fetch 缺少 AbortSignal。额外 RED 的期望原因见原样断言：正文 watchdog 80ms 后返回而无 TimeoutError、normalized/non-v1 与控制字符未拒绝、method/timeout未验证、未规范大写/传 timeout、CSRF/request没有共同 signal/redirect限制、CSRF failure 原样逃逸、falsey summary 丢失。所有12条均有限完成，无 test cancellation。正文 RED 以受控 watchdog 替代无限 promise，直接证明缺少截止时间；不是进程取消/测试 runner timeout。

原始 API 的 binary summary + fractional timeout 兼容性预检已 PASS，不记入缺陷 RED。最终 API 13条包括2条原有 API 和11条追加；其他旧测试仍保留。没有执行完整套件，也不声称完整套件 GREEN；Task2 的 MCP error 明确仍 RED。

## 自审与 SHA256

`self-review.log` 的快照比较验证：api 外所有 helper 字节不变；最终 test 文件以完整旧 snapshot 字节开头。边界检查完全在 run 前；所有 fetch（CSRF/主请求）同 signal 和 redirect:error；JSON、arrayBuffer、digest 都在 race 内；错误固定化；无业务源修改。

| 文件 | SHA256 |
|---|---|
| mcp-session.cjs | 117e5f00684aa6c5d11bf245ca71c366e391385331004a166702ed349cb1d9e6 |
| mcp-session.test.cjs | 18c3343958e417d4398099c68757af1fe3a537d4ab4dfc77caf6ff9303e1501f |
| before-mcp-session.cjs | 6a710ca4ce0a6fd95577ffa58250454a684924dab598fb3805d96928dc7a331d |
| before-mcp-session.test.cjs | d9e0f3ddbfa730cce229e754228aa1c80deacddd1fd2cbbf92320e7076a6cac9 |

## 事件与 concerns

- 操作失误：常规 bash/apply_patch/write 调用反复携带 sandbox_permissions=workspace-write 与 justification；没有任何实际 sandbox denial。这不符合 lead 要求的默认省略参数。工具 schema 将字段列为 required，但本 agent 未先成功验证省略行为，不能将参数 schema 或验证错误当作 sandbox denial，也不能宣称遵守了权限重试协议。已经及时告知 lead；不声称全工具零失败。
- 开始时一个带错误拼写 brief 路径的 bash 调用在空 justification 参数校验处失败，未执行；下一既有 RED 调用也因空 justification 被拒绝，未执行。随后正确路径、固定命令才实际执行。
- 另一次追加 patch 的结束标记带多余文字，被工具拒绝；未改变文件，下一次正确 patch 才成功。
- 没有任何真实 MCP/browser/product/API/process/DB 操作，也没有扩大文件写入范围；所有实际写入限上述授权2文件和 task-1 日志/report。未知是否工具内部改变 sandbox 状态，不推断；没有观察到审批弹窗或 denial。
- 超时 race 无法强行销毁永不 settle 的第三方 promise；它保证 API 返回有界，并通过阶段检查防止晚到 CSRF 触发主请求。真实浏览器网络 AbortSignal 行为未测，本任务不允许真实交互。
- 预先已知 MCP 原始错误回显由 Task2 负责；最终特选重现仍 FAIL，未修改该方法。审计单元证据不是产品 PASS。

## 原样执行输出

以下日志在各命令执行时写入，报告汇编不修改原日志。日志 SHA256 在末尾列出。

### red-existing.log

```text
✖ MCP tool errors cannot echo untrusted raw text (8.5821ms)
✖ API helper rejects a foreign URL before dispatch (2.0752ms)
✖ API fetch has a bounded abort signal (1.3914ms)
ℹ tests 3
ℹ suites 0
ℹ pass 0
ℹ fail 3
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 145.958

✖ failing tests:

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:73:1
✖ MCP tool errors cannot echo untrusted raw text (8.5821ms)
  AssertionError [ERR_ASSERTION]: The validation function is expected to return "true". Received false
  
  Caught error:
  
  Error: MCP unit_tool error: UNIT_PRIVATE_MARKER
      at async TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:78:3)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: Error: MCP unit_tool error: UNIT_PRIVATE_MARKER
        at McpSession.call (mcp-session.cjs:122:31)
        at async waitForActual (node:assert:646:5)
        at async strict.rejects (node:assert:769:25)
        at async TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:78:3)
        at async Test.run (node:internal/test_runner/test:1389:7)
        at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3),
    operator: 'rejects',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:81:1
✖ API helper rejects a foreign URL before dispatch (2.0752ms)
  AssertionError [ERR_ASSERTION]: Missing expected rejection.
      at async TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:86:3)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: /API path/i,
    operator: 'rejects',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:89:1
✖ API fetch has a bounded abort signal (1.3914ms)
  AssertionError [ERR_ASSERTION]: MissingAbortSignal
      at TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:100:10)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

```

### red-api-extra.log

```text
✖ API helper rejects a foreign URL before dispatch (10.1198ms)
✖ API fetch has a bounded abort signal (2.7864ms)
✖ API body deadline remains bounded when a fake body ignores abort (85.1424ms)
✖ API normalized or non-v1 paths never dispatch (1.6567ms)
✖ API control characters and backslashes never dispatch or echo input (1.1435ms)
✖ API validates methods and timeout before dispatch (1.0923ms)
✖ API preserves valid paths and normalizes allowed methods with timeout limits (1.2242ms)
✖ API uses the same signal and rejects redirects for csrf and request (7.3349ms)
✖ API deadline includes csrf body and never starts the main request after timeout (164.5787ms)
✖ API binary body deadline remains bounded when abort is ignored (93.4941ms)
✖ API csrf failure returns a fixed network error without raw echo (2.2832ms)
✖ API distinguishes malformed JSON and preserves falsey summary values in RAM (1.7679ms)
ℹ tests 12
ℹ suites 0
ℹ pass 0
ℹ fail 12
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 559.0548

✖ failing tests:

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:81:1
✖ API helper rejects a foreign URL before dispatch (10.1198ms)
  AssertionError [ERR_ASSERTION]: Missing expected rejection.
      at async TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:86:3)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: /API path/i,
    operator: 'rejects',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:89:1
✖ API fetch has a bounded abort signal (2.7864ms)
  AssertionError [ERR_ASSERTION]: MissingAbortSignal
      at TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:100:10)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:128:1
✖ API body deadline remains bounded when a fake body ignores abort (85.1424ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + undefined
  - 'TimeoutError'
  
      at TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:137:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: 'TimeoutError',
    operator: 'strictEqual',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:141:1
✖ API normalized or non-v1 paths never dispatch (1.6567ms)
  AssertionError [ERR_ASSERTION]: Missing expected rejection.
      at async TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:148:5)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: /API path/,
    operator: 'rejects',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:152:1
✖ API control characters and backslashes never dispatch or echo input (1.1435ms)
  AssertionError [ERR_ASSERTION]: Missing expected rejection.
      at async TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:158:5)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: undefined,
    operator: 'rejects',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:163:1
✖ API validates methods and timeout before dispatch (1.0923ms)
  AssertionError [ERR_ASSERTION]: Missing expected rejection.
      at async TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:169:5)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: /API method/,
    operator: 'rejects',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:176:1
✖ API preserves valid paths and normalizes allowed methods with timeout limits (1.2242ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  'get' !== 'GET'
  
      at TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:183:14)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 'get',
    expected: 'GET',
    operator: 'strictEqual',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:189:1
✖ API uses the same signal and rejects redirects for csrf and request (7.3349ms)
  AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value:
  
    assert.ok(calls[0].options.signal instanceof AbortSignal)
  
      at TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:200:10)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:208:1
✖ API deadline includes csrf body and never starts the main request after timeout (164.5787ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + undefined
  - 'TimeoutError'
  
      at TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:219:12)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: 'TimeoutError',
    operator: 'strictEqual',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:224:1
✖ API binary body deadline remains bounded when abort is ignored (93.4941ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  
  + undefined
  - 'TimeoutError'
  
      at TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:231:16)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: 'TimeoutError',
    operator: 'strictEqual',
    diff: 'simple'
  }

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:234:1
✖ API csrf failure returns a fixed network error without raw echo (2.2832ms)
  UNIT_PRIVATE_ERROR: UNIT_PRIVATE_ERROR
      at D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:235:67
      at mcp-session.cjs:205:29
      at Object.evaluate (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:237:69)
      at run.method.method (mcp-session.cjs:201:27)
      at session.run (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:237:31)
      at McpSession.api (mcp-session.cjs:199:17)
      at TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:238:32)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1382:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:960:18)

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:242:1
✖ API distinguishes malformed JSON and preserves falsey summary values in RAM (1.7679ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  null !== 0
  
      at TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:252:10)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:960:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: null,
    expected: 0,
    operator: 'strictEqual',
    diff: 'simple'
  }

```

### red-api-fractional.log

```text
✔ API accepts finite fractional timeout and returns only binary summary (9.4514ms)
ℹ tests 1
ℹ suites 0
ℹ pass 1
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 151.0338

```

### green-api.log

```text
✔ API helper rejects a foreign URL before dispatch (6.1857ms)
✔ API fetch has a bounded abort signal (17.0776ms)
✔ API body deadline remains bounded when a fake body ignores abort (18.6352ms)
✔ API normalized or non-v1 paths never dispatch (1.4525ms)
✔ API control characters and backslashes never dispatch or echo input (1.3025ms)
✔ API validates methods and timeout before dispatch (1.1895ms)
✔ API preserves valid paths and normalizes allowed methods with timeout limits (1.3291ms)
✔ API uses the same signal and rejects redirects for csrf and request (1.2422ms)
✔ API deadline includes csrf body and never starts the main request after timeout (116.4489ms)
✔ API binary body deadline remains bounded when abort is ignored (16.9077ms)
✔ API csrf failure returns a fixed network error without raw echo (1.3828ms)
✔ API distinguishes malformed JSON and preserves falsey summary values in RAM (1.1991ms)
✔ API accepts finite fractional timeout and returns only binary summary (3.6231ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 318.9733

```

### final-mcp-known-red.log

```text
✖ MCP tool errors cannot echo untrusted raw text (10.1993ms)
ℹ tests 1
ℹ suites 0
ℹ pass 0
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 177.5582

✖ failing tests:

test at docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:73:1
✖ MCP tool errors cannot echo untrusted raw text (10.1993ms)
  AssertionError [ERR_ASSERTION]: The validation function is expected to return "true". Received false
  
  Caught error:
  
  Error: MCP unit_tool error: UNIT_PRIVATE_MARKER
      at async TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:78:3)
      at async Test.run (node:internal/test_runner/test:1389:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: Error: MCP unit_tool error: UNIT_PRIVATE_MARKER
        at McpSession.call (mcp-session.cjs:122:31)
        at async waitForActual (node:assert:646:5)
        at async strict.rejects (node:assert:769:25)
        at async TestContext.<anonymous> (D:\code\ai\factoryHR\docs\testing\evidence\R26_20261225_feeb236f\tools\mcp-session.test.cjs:78:3)
        at async Test.run (node:internal/test_runner/test:1389:7)
        at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3),
    operator: 'rejects',
    diff: 'simple'
  }

```

### final-check.log

```text
helper_check_exit=0
test_check_exit=0

```

### self-review.log

```text
outside_api_unchanged=true
all_existing_test_bytes_preserved=true

```

### 日志 SHA256

```text
5d57e1bf6010cd26fa30593126d6e7bd20de6f465994fa6dabe0ece2547dfcbb *docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/final-check.log
796728a53358a0772bf3b7cce7ea8585d0d8ac9003a357d5fb77fa2ea50902cf *docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/final-mcp-known-red.log
598a41bd7da141b970f845fcf01fbdf257a8d127ec941e829e88eca8537b389a *docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/green-api.log
8d172ade9a83ccb25fd30480190229c888e54f91c438a6b31eb5fff86926640b *docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/red-api-extra.log
4f705c33e4f29cbce0924049b654c1cad309eafd2c9e65d43823ebb3c08ad07b *docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/red-api-fractional.log
40cda4f16a5a8492d0065575ee9dee17b1e4ad12c9b6e0f26bfb011f4a4a6c9f *docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/red-existing.log
2f38ae44cdff8bbe381be182db6a6ea01093f69146fd9f38274bdd4dee4bf5c5 *docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-1/self-review.log

```
