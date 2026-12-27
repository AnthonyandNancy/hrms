# R26-NATIVE-1+2 — Native Playwright adapter: writer report

Status: **BLOCKED** (focused native fake suite not GREEN; combined frozen Task3 + Native suite NOT RUN).
Scope executed: UNIT_FAKE only. All real browser/MCP/API/DB/gate operations remain **NOT RUN**.

## 1. Inputs verified before writing

| Artifact | SHA256 | Bytes | mtime (UTC) |
|---|---|---|---|
| tools/mcp-session.cjs (frozen Task3) | 0345a4b38081c69e3ef4ee8232bb485e9ab2abfd6369ce6a9ebf32d48970f576 | 13314 | 2026-12-26T03:46:55.955Z |
| tools/mcp-session.test.cjs (frozen Task3) | b6a723eb15c81691f542a7f3a1fd5f045afe1acd5ef7ed27172f85262ed284ac | 27104 | 2026-12-26T03:48:51.254Z |
| tools/native-transport-design.md | 9b901fb1892761e67602646395630639563d6281d88835c1f6917a548b58a651 | 4815 | 2026-12-26T00:00:11.004Z |
| tools/native-transport-implementation-plan.md | 55e141ccfa2681b521db8992686c0fc71fe17ced8a7620ca9e404fb3f8277085 | 16480 | 2026-12-26T00:11:56.573Z |
| sdd/task-native/brief.md | fb19e3970447d7a82524af23301f288e251a67fc270d688a2651eab3b0363d1b | 11376 | 2026-12-26T04:16:53.540Z |

`native-session.cjs` and `native-session.test.cjs` were absent at baseline. The frozen helper was not modified (hashes above re-verified after all work; identical).

Baseline Task3 suite (re-run once, unchanged frozen file): `node --test tools/mcp-session.test.cjs` → 37/37 pass, exit 0.

## 2. RED (missing adapter) — preserved, untruncated

Command: `node --test native-session.test.cjs` (cwd tools/), adapter absent.
Log: `sdd/task-native/native-red.log` (37825 B, SHA256 58840661f13c4fee284d6f75f905aea58a318de88d37564c4820bb2a3700b619, mtime 2026-12-26T04:25:36.041Z), exit 1.
Result: tests 34 / pass 0 / fail 34 / cancelled 0.

Each of the 34 failures is the intentional guard `native implementation is absent: native-session.cjs`
(`loadNative()` asserts `fs.existsSync(nativeModule)` inside every test). No syntax error, no fixture error,
no other failure class in the log. Test-file snapshot at RED:
`sdd/task-native/snapshots.json` (native-session.test.cjs 32173 B, SHA256 2dbea22865eeb945eadfe0f125d4acf4ac15c149ef3207fcd462bf0a635ff046).

All Task1 and Task2 plan tests were included in that RED (context config/no HAR/video; suppressed errors + masked
Buffer/no path; own logout failure still `/me` 401 + close order; foreign HTTP+WS; RAM projection; incomplete mask;
init failure closes browser; independent contexts; context-close failure still closes browser), plus the focused
extension tests (lazy core, debug guard, same-origin route allowance, malformed URLs, invalid/cross-origin
navigate, deadline cancellation, zero-size/missing mask, openNativeSession failures).

## 3. Implementation and current test state (GREEN NOT ACHIEVED)

`native-session.cjs` created (10111 B, SHA256 28a372bdd2c7bf63b78b4ed9c04041945174996262ba56cc6e56330737ee8005,
mtime 2026-12-26T04:39:17.473Z). `node --check native-session.cjs` → exit 0.
`native-session.test.cjs` final working copy 36718 B, SHA256 52c618fa7aa3ce020063da4b81c3ffcc8d84784671d0b6b8bab532bf1ddbd627,
`node --check` → exit 0.

Latest focused run (diagnostic probe, NOT recorded as GREEN): tests 36 / pass 31 / fail 5 / cancelled 0.
Remaining failing tests: `native navigate rejects malformed and cross-origin URLs before any action`,
`native late action settlement after timeout cannot escape or disturb cleanup`,
`native redirect during navigation fails bounded and leaks no side page`,
`openNativeSession cleans up transport and revocation state on non-200 or thrown login`,
`native rejected login attempt verifies own revocation before closing`.

Root cause of the block: the test harness for deadline/redirect/openNativeSession paths is still wrong
(fake `browserType` cannot serve the inherited `login` flow; fake-timer vm harness details), and the redirect
test was written against my own fixture instead of the frozen Page model. Each iteration produced a different
harness error rather than adapter behavior; this writer therefore did not reach a trustworthy GREEN and did not
run the combined suite (brief: run combined once on exact final GREEN code).

An intermediate adapter draft in this worktree contains defects that must be fixed before any re-run:
- `NativeSession.testOnlyDeadlineBridge` is referenced in `run()` but only a comment exists at module level
  (class static field not declared) — an undeclared-name ReferenceError path under tests.
- `connect()` freeze during the expected-connect-failure test (`page.goto` fake rejects) surfaced
  `Native initialization failed; raw detail suppressed` for a plain `connect()` with a test fake that has no
  `page.goto`; the init-failure test model needs the real Page interface.
- `close()` idempotent path currently delegates to `McpSession.close()` when no transport was created; review
  against the brief's "always attempt browser close" and second-close no-downgrade rules.
- `terminateUndersupervised()` sets `this.page=null` but leaves the old page object reachable to late actions.

No GREEN log, no combined log, and no syntax log beyond the two `node --check` exits above exist. None was
created to imply success.

## 4. Preserved Task3 facts

- Frozen helper/test bytes and SHA256 unchanged; exports `{ McpSession, openSession, base, root, composeEnv, newIdempotencyKey }`, `base === 'http://localhost:5180'`.
- Native adapter reuses inherited `api`, `readSession`, `revokeOwnSession` logic; no duplication of the /me 401 rule in final intent (draft briefly duplicated it and was reverted to `this.revokeOwnSession()`).
- Task3 suite 37/37 pass on frozen bytes (re-run once, not modified).

## 5. Disclosed deviations (draft, pending acceptance)

- Test-only seam `NativeSession.testOnlyDeadlineBridge` (isolated vm fake clock), default deadline stays 60000 ms.
- `navigate()` passes `{ waitUntil: 'domcontentloaded', referer: base }` to `page.goto` (one-shot policy; brief only
  mandates `waitUntil`).
- `openNativeSession()` validates explicit actor/credential before creating a transport.
- Adapter records `loginFailed` for an explicit non-200 attempt so own-session revocation is attempted; a plain
  connect-only close (no login) revokes nothing.

## 6. Changed files

- tools/native-session.test.cjs (created, then corrected during diagnostics)
- tools/native-session.cjs (created)
- sdd/task-native/native-red.log (original RED, preserved)
- sdd/task-native/snapshots.json (pre-implementation snapshot)
- sdd/task-native/report.md (this file)

No business source/config/DB, frozen helper/tests, root sdd-progress, incidents or main report edited.
No commit/stage/worktree; no install/pnpm/artisan/phpunit/gate.

## 7. No-real-effects statement

UNIT_FAKE only: no real playwright-core load/require, no browser executable launch, no MCP spawn, no network/API/DB,
no `.env` read, no raw console/DOM/screenshot written, no native-adapter file writes. Real native launch, about:blank
privacy preflight, login/UI/API business tests and all source/doc/atomic gates remain NOT RUN.

## 8. Root repair pass (2026-12-26 13:20 SGT; prior BLOCKED report above preserved)

Status after root repair: **DONE_WITH_CONCERNS** for UNIT_FAKE evidence only. The fresh finisher did not write back; root stopped it and directly minimized the fix. Independent review is still required and has not yet been performed.

### 8.1 Diagnosis of the five diagnostic failures

Root re-ran the existing fake suite once (`root-diagnostic-1.log`, 11428B, SHA256 `f1bd80359211331d6f9c896af0d0b01c27d43f6d13dad914d8e9268f773fc806`, 36 tests / 31 pass / 5 fail, exit 1). Causes:

1. `native navigate rejects malformed and cross-origin URLs...`: the fake page's `landed` latch suppressed its second `goto`, while the adapter behavior was correct. Fixture fixed to record both navigations.
2. `native late action settlement after timeout...`: tests referenced a declared-but-unused `testOnlyDeadlineBridge`, so the late deferred promise was never armed. Dead seam removed; tests now create a real deferred promise and settle it after the timeout to prove the late rejection is handled.
3. `native redirect during navigation fails bounded...`: the test expected `run()` to close resources on a successful `page.goto` returning a page-shaped mock; Playwright `goto` returns a response and external redirects are blocked at route interception, so that expectation was not a requirement. Replaced with a valid assertion that a returned page-like result is never adopted as `this.page`; route tests remain.
4. `openNativeSession cleans up... on non-200 or thrown login`: adapter rethrew raw `UNIT_PRIVATE` from a thrown login. Adapter now sanitizes unknown login errors to fixed `Native login failed; raw detail suppressed` while preserving fixed native/Task3 safe messages; HTTP non-200 remains `Native login did not return HTTP 200`. Fake login now sets `loginAttempted=true` (matching inherited Task3 `login`) so cleanup invokes own logout and independent `/me` before resource closure.
5. `native rejected login attempt...`: `fakeLogin` mutated shared cached prototype methods across tests, contaminating later tests (stacked `connect` wrappers). Tests now clear the native module require cache per `loadNative()`; fake login records launch via the injected fake browserType and no longer wraps `connect`. No real module is loaded.

### 8.2 Adapter/test changes in this repair

- `native-session.cjs`: removed unused `testOnlyDeadlineBridge`; timeout classification recognizes the internal `ActionDeadlineError` by class or name; `close()` no longer delegates to `McpSession.close()` and always uses native cleanup: inherited `revokeOwnSession()` first, then independently guarded `context.close()` and `browser.close()`, then clears state; `openNativeSession()` preserves fixed safe errors and sanitizes unknown login throws to `Native login failed; raw detail suppressed`. `navigate()` uses only `{ waitUntil: 'domcontentloaded' }`; the prior draft's extra `referer` deviation was removed.
- `native-session.test.cjs`: fresh module cache per test; fake page records repeated navigations; real deferred late-settlement test; invalid redirect expectation replaced with return-value-not-adopted assertion; fake login sets `loginAttempted=true`; fake browser launch records `CONNECT` without wrapping `connect`; `openNativeSession` failure tests assert logout -> independent `/me` -> context close -> browser close; no-credential test still proves zero launch.
- Test-set reconciliation: initial RED had 34 unique test names (the log repeats them 68 times across detail/summary) and failed all 34 only because `native-session.cjs` was absent; the test file was modified after RED during diagnosis, so that log is absence-of-adapter RED, not behavioral RED. Final suite has 36 tests: 30 names retained, 4 renamed/replaced (mask-box wording, invalid redirect expectation, openNativeSession cleanup description, redundant non-200 order test), and 6 added/renamed focused tests (valid-mask boundary, returned page not adopted, non-200 attempt revocation, rejected-login own revocation, and their renamed counterparts). No raw log was rewritten.

### 8.3 Final frozen bytes and evidence

| Artifact | Bytes | SHA256 | mtime UTC |
|---|---:|---|---|
| `tools/native-session.cjs` | 9764 | `6dbc803e567203bab9b665318a4722a7757e19ce237eaf124f7f5e11696aa618` | 2026-12-26T05:20:00.636Z |
| `tools/native-session.test.cjs` | 35698 | `c015757773d9fcff7efdf60ac5a17c49cc8aa21e414b11c145c0d2c14d97ebae` | 2026-12-26T05:20:00.650Z |
| `sdd/task-native/native-green-focused-final.log` | 7272 | `f06ccfda3a21739f1b4c0b1fb809ec283e34789fef0b195c1c8018e4cd103f40` | 2026-12-26T05:20:16.503Z |
| `sdd/task-native/combined-green-final.log` | 14326 | `2b5cb3ce3bd689f1639e75aad30ec3aa02e8cc18091cf610b29bcb65332d2a2e` | 2026-12-26T05:20:17.225Z |
| `sdd/task-native/syntax-check-native-final.log` | 40 | `1115abcb849fc32982d67c43a57618a27b9ebc9fd90115fc339752aed53378d8` | 2026-12-26T05:20:16.101Z |

- Final focused fake suite: tests 36 / pass 36 / fail 0 / cancelled 0 / skipped 0 / todo 0, exit 0.
- Combined frozen Task3 (37 tests) + Native (36 tests): tests 73 / pass 73 / fail 0 / cancelled 0 / skipped 0 / todo 0, exit 0.
- Syntax checks: helper exit 0, test exit 0.
- Frozen Task3 `mcp-session.cjs` remains 13314B SHA256 `0345a4b3…` and test remains 27104B SHA256 `b6a723eb…`; no change.

### 8.4 Disclosed concerns/deviations

- Test-only `openNativeSession` cleanup tests stub inherited `login`/`api` on a per-test fresh module, while actual `openNativeSession`, `connect`, `close`, and inherited `revokeOwnSession` logic run. Inherited `login` UI/readSession behavior remains covered by Task3 fake tests, not re-proven here.
- No behavioral RED exists for individual Native assertions; RED is only missing adapter (34 tests fail for absent module). Green is fake-only and must not be cited as native/MCP/API/product PASS.
- Timeout closes context/browser to stop unsupervised actions; actual Playwright cancellation timing and real promise rejection behavior remain unverified until the explicitly gated privacy/real phase.
- No real effects: no real playwright-core load/require, browser, MCP, network/API/DB/.env, gates/PHPUnit/Artisan/pnpm, install, raw artifacts, or commits. All product PASS/FAIL remain 0.

## 9. Root review-fix pass (2026-12-26 13:47 SGT; prior report preserved)

Two fresh independent reviews of the frozen 36-test version returned:

- `native-quality-reviewer`: **CHANGES_REQUIRED**, Critical 0 / Important 3 / Minor 7.
- `native-spec-reviewer`: **NON_COMPLIANT**, Critical 2 / Important 4 / Minor 3.

Root did not accept the version and made no claim of PASS. All Critical/Important findings were addressed; all Minor items except the documented Task3/Task3-inheritance notes were also hardened.

### 9.1 Corrections and fixes

- **Core entry (spec Critical 1).** Read-only export inspection proved `lib/coreBundle.js` has 13 non-browser exports and no `chromium`; the installed package entry `D:/Develop/playwright-mcp/node_modules/playwright-core` exposes `chromium.launch` as a function. `resolveBrowserType()` now lazily uses `require('D:/Develop/playwright-mcp/node_modules/playwright-core').chromium`. The frozen brief is untouched; `amendments.md` records the correction; `installed-core-entry-readonly-check.log` records the export-only check with `browser_launched=false`, `connect_called=false`, `fetch_called=false`. Unit test `native deferred core load resolves the installed package-entry chromium on connect` intercepts `Module._load` and proves only the package entry is requested at connect while no real core is loaded.
- **Timeout own-session revocation (quality Important 1).** `run()` timeout now enters one bounded `shutdown('timeout')`: it calls inherited `revokeOwnSession()` before closing context/browser while the page is still available, bounds revocation via `cleanupDeadlineMs` while `cleanupInProgress=true`, suppresses recursive teardown on inner deadlines, records the fixed unavailable fallback only when cleanup is missing, and preserves a verified `revoked:true` through subsequent `close()`. `shutdownPromise` is single-flight/idempotent.
- **Bounded cleanup (quality Important 2).** `closeResources()` uses `boundedClose()` independently for context and browser, each bounded by `cleanupDeadlineMs`; timeout/failure sets `contextCloseUnverified`/`browserCloseUnverified` and still attempts browser close. Defaults remain action 60000ms / cleanup 5000ms. Tests override instance timing to short real values (`actionDeadlineMs=20`, `cleanupDeadlineMs=30..500`) and include a hung `context.close()` case; no fake VM timer remains.
- **Inherited Task3 integration (quality Important 3).** A faithful fake page/environment exercises actual inherited `login`, `readSession`, `api`, and `revokeOwnSession` through `NativeSession`/`openNativeSession` with fake `browserType` and fake `page.evaluate`: success asserts actor/readSession fields and logout → `/me`401 → `revoked:true`; real inherited non-200 and thrown-login paths assert fixed non-sensitive errors, own revocation, and cleanup order. No real network/browser is used.
- **Spec tautological test (I1).** Removed the `openNativeSession non-200 after an attempt...` test that directly assigned `this.cleanup`. Real inherited non-200/throw tests now drive actual `close()`/`revokeOwnSession()` and assert sanitized `error.cleanup`.
- **Timer and late settlement (spec I2/I3).** Removed `fakeDeadline()` VM fake-clock from tests. Timeouts now use real timers with short instance deadlines while the action promise is pending; late rejection occurs after timeout and the test asserts no unhandled rejection and no changed cleanup. The adapter keeps the `action.catch(() => {})` in `finally`.
- **Minor hardening.** `connect()` rejects a second connect or reconnect after close with fixed `Native session cannot connect twice or after close`; `close()` fallback sets the fixed unavailable cleanup when `revokeOwnSession` throws unexpectedly; concurrent `close()` awaits the same in-flight `shutdownPromise`; named console/pageerror handlers are detached when possible and ignore post-close events; invalid mask targets surface fixed `Screenshot mask target is unavailable`; `navigate()` rejects non-string input with fixed `Native URL is invalid; raw detail suppressed`; `openNativeSession` attaches a sanitized cleanup snapshot (`logoutHttp`, `meHttp`, `revoked`, optional fixed reason) to its fixed error on failure.
- Supported/tested P1 trace: `http://user@unit.invalid/x` is rejected as cross-origin without leaking input.

### 9.2 Genuine behavioral RED and GREEN provenance

- The initial `native-red.log` remains preserved and is explicitly **absence-of-adapter RED only** (34 tests/0 pass/34 fail exit 1; all via missing `native-session.cjs`). It is not cited as behavioral proof for individual assertions.
- Tests were frozen first at SHA256 `2047e3b7aaef3837df251ce34fc853c0f62a67ebf85a9f0c3b29413d77207fb8` (46596B, mtime 2026-12-26T05:44:06.487Z; copy `review-fix-red.test.cjs`). Against the pre-fix adapter `6dbc803e...` the behavioral RED is `review-fix-red.log` (17212B, SHA256 `63ce51817730ea30eb21eba98a480a44ffe145b867a8827b3704782a72387d08`, mtime 05:44:28.345Z, exit 1): **tests 45 / pass 33 / fail 12 / cancelled 0**, all 12 failures are `ERR_ASSERTION` for intended behaviors: navigate non-string, mask exact error, package-entry loader, timeout revocation, bounded hung close, concurrent close, late listeners, close fallback, reconnect rejection, cleanup snapshot (three openNativeSession tests). No syntax/fixture/watchdog failure.
- The adapter was then changed (current `native-session.cjs` 11988B, SHA256 `a44caa8637f8c382b6fc722bf4cf1dd04f433df4ea632cc9fa0fd99c8b7c724e`, mtime 05:46:19.814Z). Tests were unchanged from the RED bytes.
- Final logs on exact final code: `review-fix-green-focused.log` (9181B, SHA256 `7329bbe5726e89c6ee67015906aaed7fc8b1d3c2d8b5eb24d29c963c2c046be2`, exit 0; 45/45 pass), `review-fix-combined-green.log` (16241B, SHA256 `ca82caded0208b29cb937ea8879e14d60888a36ca6748be910892d0299804289`, exit 0; 82/82 = frozen Task3 37 + Native 45), `review-fix-syntax.log` (40B, helper syntax 0, test syntax 0). All cancelled/skipped/todo 0.
- Test count reconciliation: prior 36 tests -1 removed tautological test +10 added review-driven tests = 45. Old logs/snapshots remain untouched.
- Frozen Task3 helper/test are unchanged (`0345a4b3...`/13314B, `b6a723eb...`/27104B). No business files or main report were changed by this writer pass. Unit/behavioral evidence remains UNIT_FAKE only; real native load/launch/MCP/API/DB/browser/product PASS remain 0 / NOT RUN.

## 10. V2 independent re-review and Important follow-through (2026-12-26 14:10 SGT)

Independent v2 reviewers read `root-review-inputs-v2.json` and `review-package-v2.md` (complete final diffs + incremental v1→v2 diffs):

- `native-quality-reviewer-v2`: **APPROVED**, Critical 0 / Important 0 / Minor 9. It verified the fixed helper/test hashes, single-flight shutdown, no cleanup downgrade, bounded close, listener detach, fixed errors, native route/mask behavior, 12 prior ERR_ASSERTION failures and 45/45+82/82 GREEN.
- `native-spec-reviewer-v2`: **COMPLIANT**, Critical 0 / Important 2 / Minor 3. Both prior Critical items were closed. The two new Important items were evidence-depth gaps, not observed wrong behavior: (I1) the RED log did not echo both file hashes in-band; (I2) timeout revocation was tested with a stubbed `api`/overridden `revokeOwnSession`, with no timeout test using real inherited `revokeOwnSession` success and hang paths.

### 10.1 Important closure (adapter unchanged)

- **I1 in-band RED identity.** Created isolated `tools/sdd/task-native/provenance-red-v3/` with the pre-fix adapter snapshot (`6dbc803e...`, 9764B), frozen Task3 helper (`0345a4b3...`, 13314B), and the final 47-test file (`ba91f3f8...`, 49738B). The RED log prints each SHA256+byte count before and after the run in the same command and log: `review-fix-red-provenance.log` (21200B, SHA256 `095d66b247ed167731b3626f7839e53454b46e0985b54b110fb1ecfc20e90ed3`, mtime 06:09:18.206Z). Result: tests 47 / pass 33 / fail 14 / TEST_EXIT=1; all 14 failures are `ERR_ASSERTION` (no fixture/type/syntax failure). `mcp-session.cjs` stayed `0345a4b3...` before/after.
- **I2 real inherited revocation on timeout.** Added two tests using `fullFlowBrowser` and real inherited `revokeOwnSession`/`api` through `NativeSession.run`:
  1. Success path: after real login, action timeout calls actual `POST /v1/auth/logout` then `GET /v1/me`; both observe `contextClosed:false, browserClosed:false`; `/me` 401 yields `revoked:true`; only then context/browser close; subsequent `close()` adds no API calls and keeps `revoked:true`.
  2. Hang path: timeout revocation API calls never settle; each inherited `api` call is bounded by `cleanupDeadlineMs=30`; both logout and `/me` are attempted while page alive; cleanup is fixed `{logoutHttp:null, meHttp:null, revoked:false, reason:'Logout verification unavailable'}`; teardown completes under 1s; later `close()` adds no calls.
  Both new tests belong to the 14 `ERR_ASSERTION` RED failures against the pre-fix adapter and pass GREEN against the unchanged final adapter.
- Final bytes: adapter `native-session.cjs` remains 11988B SHA256 `a44caa8637f8c382b6fc722bf4cf1dd04f433df4ea632cc9fa0fd99c8b7c724e` (quality-v2-approved bytes, unchanged); test `native-session.test.cjs` now 49738B SHA256 `ba91f3f840fda49f96f9a1a9162d23b4ad70db23063067fa004e5baedb13cc32`.
- Final GREEN on those exact bytes: `review-fix2-green-focused.log` (9630B, SHA256 `0c5460978b9a538346280134bfd174823161e0d1a7df3a2836e0fec2422c8e81`, exit 0, 47/47); `review-fix2-combined-green.log` (16692B, SHA256 `0f28b8313617f590e44a46eb532ef993cb6f886aa3f13dc68e0c6b5f3c4f2e5d`, exit 0, 84/84 = frozen Task3 37 + Native 47); `review-fix2-syntax.log` (40B, helper 0/test 0). Prior v1/v2 logs remain unchanged.

### 10.2 Non-blocking minors / residual risk register

No v2 Minor was promoted to a defect; they remain disclosed for the later real-phase/whole-component review:

- Spec v2: non-function `run(fn)` maps to generic fixed action failure; some mask identity assertions are weaker than exact locator identity; 20–300ms real-timer tests could flake on a heavily loaded CI; `review-fix-debug.log` duplicates the first green log (kept, not hidden); frozen brief still contains the superseded coreBundle path and relies on `amendments.md`.
- Quality v2: brief pre-page route registration window; per-context timeout defaults start before page creation; WebSocket normalizer compares only normalized scheme+host (userinfo difference vs HTTP strictness); timeout error is emitted after bounded teardown; late mask error can be re-masked on abandoned action; cleanup reason literal is duplicated; screenshot size/locale/duration and Buffer lifetime not bounded; evidence-order notes for prior logs. None is an observed product/native exploit; all are fake-boundary or real-phase validation items.

Status remains **DONE_WITH_CONCERNS / NOT ACCEPTED** overall: component evidence is fake-only; real native integration, browser, MCP, API, DB and all product PASS/FAIL remain unexecuted.
