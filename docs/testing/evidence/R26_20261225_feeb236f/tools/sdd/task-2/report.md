# R26-SHARED-2 implementation report

Status: DONE_WITH_CONCERNS — exact Task2 brief implemented; root independent review pending. No commits/staging/worktrees.

## Scope and implementation

Only `tools/mcp-session.cjs`, `tools/mcp-session.test.cjs`, this report and task-local UNIT logs were written, beneath `docs/testing/evidence/R26_20261225_feeb236f/`.

- RPC error replies now reject with `MCP RPC error; raw detail suppressed`.
- Missing tools reject with `MCP tool unavailable; raw name suppressed`.
- Tool isError replies reject with `MCP tool error; raw detail suppressed`.
- Malformed final JSON rejects with `MCP result parse failed; raw fragment suppressed`.
- Signatures and success paths remain unchanged. Task1 API block compares byte-for-byte equal to before snapshot.
- Added four actual-method tests; retained all 20 prior test IDs and test bodies. The shared VM loader now exposes an explicitly fake process with empty fake env instead of the real process object. Its fs returns only synthetic UNIT_FAKE content and its child_process.spawn always throws.

## TDD / commands and evidence

Commands run from repository root using installed Node v24.19.0. Each test command redirected stdout/stderr to the listed task-local log, captured `$?`, printed it, then returned that exit. No helper direct execution or connection occurred.

| Phase | Command | Counts / exit | Log |
| --- | --- | --- | --- |
| Required RED, before helper edit | `node --test --test-name-pattern='RPC errors|malformed MCP' docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs` | 0 PASS / 2 FAIL / 0 cancelled; exit 1 | `unit-red-rpc-json.log` |
| Expanded RED, before helper edit | `node --test --test-name-pattern='MCP tool errors|RPC errors|malformed MCP' docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs` | 0 PASS / 5 FAIL / 0 cancelled; exit 1 | `unit-red-errors.log` |
| Focused GREEN | same expanded selection | 5 PASS / 0 FAIL; exit 0 | `unit-green-errors.log` |
| Full GREEN after fake-process loader change | `node --test docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs` | 24 PASS / 0 FAIL / 0 cancelled; exit 0 | `unit-green-full.log` |
| Syntax | `node --check docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.cjs` | exit 0 | observed stdout/exit |
| Syntax | `node --check docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs` | exit 0 | observed stdout/exit |

RED reasons: real RPC callback concatenated untrusted error code/message; real call concatenated unavailable tool name and tool-error name/text; real run exposed native JSON.parse error rather than the required fixed message. The new assertions compare boolean exact-message predicates, so their failure output does not contain private response data. The retained old MCP test emits its existing synthetic UNIT_PRIVATE_MARKER in expanded RED; this is UNIT_FAKE-only and the raw historical log is retained, not copied here.

RPC test replaces send only and invokes the real active RPC callback with a fake reply synchronously. No stdio/connect/process spawning is used. Tool tests replace rpc with fake replies while executing real call; JSON test replaces call with a fake formatted reply while executing real run. Existing API tests execute real API callbacks with fake page.evaluate/fetch. Fake kill/end events are not real process cleanup evidence. Large helper timers are shortened by the existing fake timer wrapper, making RED bounded.

## Freeze and immutable baseline

Read-only SHA-256/byte comparisons were run with Node fs/crypto. `API_BYTES_UNCHANGED=true`; all old test source remains an unchanged prefix after normalizing the one loader process substitution. `diff -u before-mcp-session.cjs mcp-session.cjs` showed only the four requested replacements; its exit 1 signifies differences, not a test failure.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| Frozen helper | 12632 | `1d538fbcd3754bb768d2c90aba30c1974d5605575bf2139c6b5d91cfed825a3c` |
| Frozen tests | 16355 | `d9e4cbabf76af8ee86715e6ef7638f6bec135ac9bd6306f18d3dd379ce321f11` |
| Immutable before helper | 12534 | `117e5f00684aa6c5d11bf245ca71c366e391385331004a166702ed349cb1d9e6` |
| Immutable before tests | 14342 | `18c3343958e417d4398099c68757af1fe3a537d4ab4dfc77caf6ff9303e1501f` |
| Immutable task2 baseline.json | 541 | `d48c3b80b1ab644c6f5a3777568f92651363dea93ea63f7499025c02cdbc7404` |

## Self-review and concerns

- Exact brief messages and changes verified; no API/business/config/DB/permissions/generator/native/Task3 changes. No old tests deleted or loosened. No assertions deepEqual private result data. Successful raw result handling remains in RAM only; nothing serializes it to evidence.
- RPC timeout still uses `timeout:${method}` outside the four brief replacements. Reported to lead before implementation and again after verification; awaiting scope decision. Therefore this report does **not** claim all transport/protocol errors are solved.
- No actual network, browser, MCP service, helper connect, child spawn, real credentials/.env, installs, PHP or gates executed. Product PASS 0 / FAIL 0. Real integration/protocol behavior NOT RUN, not PASS.
- Tool-call discipline deviation: early tool argument validation rejected empty justifications, which was not sandbox denial. Several later normal calls incorrectly included `sandbox_permissions: workspace-write` despite no denial; no permission approval prompt or actual forbidden wider access was observed. This was disclosed to lead. No danger-full-access was used. This procedural deviation is not represented as successful sandbox protocol compliance.
- Root independent spec/quality review remains required before next writer. Helper/tests frozen at hashes above; no commits created.

## Approved timeout fix — final freeze supersedes initial checkpoint

Lead explicitly approved RPC timeout as the same Task2 fixed raw-method boundary. The initial 24/24 result, four-replacement SHAs and concerns above are retained as historical checkpoint evidence, not the current freeze. The timeout scope concern is now resolved by implementation and UNIT evidence; other constraints and procedural concerns remain.

### Additional TDD evidence

- Added `RPC timeout suppresses untrusted method text within a fake deadline` before the timeout helper edit.
- RED command: `node --test --test-name-pattern='RPC timeout' docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs`, saved in `unit-red-timeout.log`: 0 PASS / 1 FAIL / 0 cancelled, exit 1. It failed on the boolean fixed-message predicate, not a runner cancellation or watchdog. The preceding watchdog predicate succeeded (`watchdogFired=false`).
- Mechanism: real rpc runs with fake send that supplies no reply; the existing VM wrapper maps its 120000 ms timer to 0 ms. A separate native 300 ms watchdog rejects if the helper does not settle. It is cleared in finally. No real connection, stdio, child process, service or network exists. GREEN additionally checks active.size=0, retaining cleanup behavior.
- Minimum implementation: replace only `timeout:${method}` with `MCP RPC timeout; raw method suppressed`. No deadline duration/control-flow/API changes.
- Focused GREEN command: `node --test --test-name-pattern='MCP tool errors|RPC errors|malformed MCP|RPC timeout' docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs`, saved in `unit-green-fix-errors.log`: 6 PASS / 0 FAIL / 0 cancelled, exit 0.
- Full GREEN command: `node --test docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs`, saved in `unit-green-fix-full.log`: 25 PASS / 0 FAIL / 0 cancelled, exit 0.
- Final syntax commands: `node --check docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.cjs` and `node --check docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs`: both exit 0.

### Final hashes and self-review

| Current frozen file | Bytes | SHA-256 |
| --- | ---: | --- |
| helper | 12653 | `e10a876db8d2f9b3cccdee6da3d38559e6bdbef8703c504edacb1e31e610717f` |
| tests | 17174 | `575b3f2cc6f545da8c7a270c9a0875d7170beb2cef79174180bbabab4c3fec1e` |

Final Node fs/crypto comparison exit 0: API_BYTES_UNCHANGED=true, OLD_TESTS_PREFIX_UNCHANGED=true (same loader normalization described above); immutable before and baseline hashes remain identical to the initial table. All 20 old test IDs and test bodies preserved. All requested error boundaries now have successful fake-method evidence; this is not actual MCP integration/protocol proof. Product PASS 0 / FAIL 0; real integration NOT RUN.

Status remains DONE_WITH_CONCERNS: independent root review pending, real transport untested by constraint, and the sandbox_permissions procedural deviation remains honestly disclosed (normal calls continued to include workspace-write without denial; no danger-full-access or actual forbidden effects observed). No Git commit/stage/worktree or prohibited writes/actions. Helper/tests finally frozen at the current hashes above.
