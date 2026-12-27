# R26-SHARED-3 — Task3 implementation report (exact actor and reusable own-session revocation)

Status: **DONE_WITH_CONCERNS** (implementation + fake evidence complete; the concerns are scope/evidence notes, not failing behavior)
Writer: fresh Task3 implementer (`task3-session-writer`), started from the frozen baseline; prior stopped writer was not relied on.
Date: 2026-12-26 (local +08:00; UTC shown alongside).

## 1. Scope actually touched

Modified (only these two product-adjacent files):

- `docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.cjs`
- `docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs`

Added (Task3 evidence only, all under `docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/`):

- `report.md` (this file), `red-mcp-session.log`, `red-mcp-session-attempt1-fixture-gap.log`, `red-mcp-session-attempt2-fixture-gap.log`,
  `red-recheck-baseline-helper.log`, `red-recheck-baseline-helper-pre-plain-guard.log`, `red-recheck/mcp-session.cjs`, `red-recheck/mcp-session.test.cjs`,
  `green-focused-mcp-session.log`, `green-focused-mcp-session-pre-plain-guard.log`, `green-full-mcp-session.log`, `green-full-mcp-session-pre-plain-guard.log`,
  `syntax-check.log`, `after-api-method.txt`, `old25-prefix-check.txt`.

Not touched: business code, permissions, DB/migrations, algorithms/state machines, mappers, business asset generators, root `sdd-progress.md`, main report, any other tool/log/snapshot.
Frozen before snapshots (`before-mcp-session.cjs`, `before-mcp-session.test.cjs`, `before-api-method.txt`, `brief.md`, `baseline.json`) are byte-identical to baseline (SHA below).

Observed but not mine: `tools/sdd-progress.md` and `tools/tool-invocation-incidents.md` have mtime `2026-12-26 11:42:08.49 +08:00` (changed during my session by the root writer, not by this writer; `baseline.json` stayed at 11:26:10). No action taken.

## 2. Baseline → final artifacts

| Artifact | Baseline SHA-256 | Baseline bytes | Final SHA-256 | Final bytes | Final mtime |
|---|---|---|---|---|---|
| `tools/mcp-session.cjs` | `e10a876db8d2f9b3cccdee6da3d38559e6bdbef8703c504edacb1e31e610717f` | 12653 | `0345a4b38081c69e3ef4ee8232bb485e9ab2abfd6369ce6a9ebf32d48970f576` | 13314 | 2026-12-26T03:46:55.955Z (11:46:55.955 +08:00) |
| `tools/mcp-session.test.cjs` | `575b3f2cc6f545da8c7a270c9a0875d7170beb2cef79174180bbabab4c3fec1e` | 17174 | `b6a723eb15c81691f542a7f3a1fd5f045afe1acd5ef7ed27172f85262ed284ac` | 27104 | 2026-12-26T03:48:51.254Z (11:48:51.254 +08:00) |
| `sdd/task-3/before-api-method.txt` | `abd70be9a649a0c74171584e8b96f212c1e01d868b20b36ad5342422204cd42c` | 4326 | unchanged | 4326 | 11:26:10 |
| `sdd/task-3/after-api-method.txt` | — | — | `abd70be9a649a0c74171584e8b96f212c1e01d868b20b36ad5342422204cd42c` | 4326 | 11:48 |

Baseline SHA/bytes/mtime were re-verified before any write and matched `baseline.json` exactly.

## 3. API-byte comparison (unchanged)

Extraction: from `  async api(method, apiPath, options = {}) {` through its closing `  }` (same span as baseline lines 200–283; `sed -n '200,283p'` on the baseline equals the snapshot).

```
abd70be9a649a0c74171584e8b96f212c1e01d868b20b36ad5342422204cd42c *sdd/task-3/before-api-method.txt
abd70be9a649a0c74171584e8b96f212c1e01d868b20b36ad5342422204cd42c *sdd/task-3/after-api-method.txt
4326 bytes each, cmp exit 0  -> API_METHOD_BYTES_IDENTICAL
```

`rpc`, `call`, `run`, `connect`, `send`, `navigate`, `openSession`, exports, Task2 fixed error strings, and all API controls/CSRF/body deadline bytes are untouched (diff is limited to `login`, `readSession`, `close`, plus the new `revokeOwnSession`).

## 4. Old-25 test prefix comparison

- Expected prefix: 17174 bytes, SHA `575b3f2cc6f545da8c7a270c9a0875d7170beb2cef79174180bbabab4c3fec1e`.
- Final `head -c 17174 mcp-session.test.cjs` SHA: `575b3f2cc6f545da8c7a270c9a0875d7170beb2cef79174180bbabab4c3fec1e`; `cmp` against `before-mcp-session.test.cjs` exit 0.
- All 25 original test IDs and bodies are byte-identical; the new tests are strictly appended. Evidence: `old25-prefix-check.txt` (SHA `dcd3fadf4776a9a1818ada457caf7f54b9cc5cdc86ac6718d48801eecefa358b`).

## 5. RED → change → GREEN ordering (exact)

All runs are pure UNIT_FAKE: `node --test` on the VM harness in `mcp-session.test.cjs` (fake `fs`, fake `process`, `spawn` throws `UNIT_PROCESS_FORBIDDEN`, fake page/api boundaries). No real transport exists in any test.

### 5.1 RED before any behavior change (helper still baseline, SHA `e10a876d…`)

`red-mcp-session.log` — command:

```
node --test --test-reporter=tap docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs
```

Result: `tests 37 | pass 27 | fail 10 | cancelled 0 | skipped 0 | todo 0 | EXIT=1` (SHA `fc9d0a6378822d49201935cacfcca55e7d4a92f847db91e95e23933f36b81502`, 15301 B). Helper was confirmed `cmp`-equal to the frozen baseline at this point.

RED failures (all `ERR_ASSERTION`, zero TypeError/ReferenceError/syntax/fixture/transport/watchdog/cancellation):

| # | Test | RED reason on baseline |
|---|---|---|
| 26 | explicit actor is required before any login action | `Missing expected rejection.` (baseline `login('')` navigates and returns 400) |
| 27 | missing transport never implies verified revocation | `strictEqual`: expected `false`, actual `undefined` (baseline `close()` early-returns with no cleanup) |
| 28 | readSession requires the exact expected actor | `strictEqual`: expected `false`, actual `true` (baseline only checks nonempty username) |
| 29 | readSession derives roles and the bounded UI projection from the shared API | `deepStrictEqual`: expected `['GET /v1/me','GET /v1/me/permissions']`, actual `[]` (baseline uses page `fetch`, never `api`) |
| 31 | post-200 actor mismatch rejects with the fixed suppressed message and still cleans up | `Missing expected rejection.` (baseline never rejects after 200) |
| 32 | revokeOwnSession verifies independently after a logout transport failure | `strictEqual`: `typeof revokeOwnSession` expected `function`, actual `undefined` |
| 33 | revokeOwnSession reports unavailable verification without a 401 proof | same interface assertion |
| 34 | revokeOwnSession never acts when no login was attempted | same interface assertion |
| 35 | missing transport revokes nothing and reports unavailable verification | `deepStrictEqual`: expected cleanup object, actual `undefined` |
| 36 | rejected empty actor never marks login as attempted | `assert.rejects` got `UNIT_NAVIGATION_FORBIDDEN` instead of `/explicit actor required before login/` |

Two new tests pass on the baseline by design (regression guards, not RED): #30 `readSession never treats a missing actor identity as a match` (guards against a naive `data.username === expectedUsername` where both are `undefined`) and #37 `a second close cannot downgrade a verified revocation`.

### 5.2 RED iteration transparency (my own new tests only, before any helper edit)

- `red-mcp-session-attempt1-fixture-gap.log`: test 31 failed with `page.evaluate is not a function` because my new fake page lacked the stub for the retired page-fetch path. Fixed the fixture; helper still untouched.
- `red-mcp-session-attempt2-fixture-gap.log`: test 31 then failed with `page.locator(...).evaluateAll is not a function`; added `evaluateAll`/`title`/`url` to the fake page. Helper still untouched.
- `red-mcp-session.log` (above): clean RED.
- After the helper change, 5 new tests first failed `deepStrictEqual` with "Values have same structure but are not reference-equal" — a VM-realm prototype artifact of the harness, not behavior. Fixed in the tests by comparing plain JSON data (`plain()`), no asserted value changed; the pre-fix GREEN logs are preserved as `*-pre-plain-guard.log`.
- `plain(undefined)` then made the baseline recheck of test 35 throw `SyntaxError`; hardened to `value == null ? value : JSON.parse(...)`.
- Test 31 was extended to cover three post-200 identities (mismatch, missing username, empty username) after self-review.

### 5.3 Authoritative RED recheck: exact final test bytes vs frozen baseline helper

To prove the final tests are genuinely red pre-change without touching live files, the frozen baseline helper and the final test file were copied byte-exactly into `sdd/task-3/red-recheck/` (`cmp` verified; copies: `mcp-session.cjs` SHA `e10a876d…`, `mcp-session.test.cjs` SHA `b6a723eb…`) and run there:

```
node --test --test-reporter=tap docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/red-recheck/mcp-session.test.cjs
```

`red-recheck-baseline-helper.log`: `tests 37 | pass 27 | fail 10 | cancelled 0 | EXIT=1` (SHA `de510f059d21624ed7d543ec795883d8d509c77ea4fe7cc73d7fe761613f04ce`, 15840 B). All 10 failures carry `code: 'ERR_ASSERTION'`; failures are #26, #27, #28, #29, #31, #32, #33, #34, #35, #36; passing new tests are #30 and #37. No TypeError/ReferenceError/SyntaxError/cancellation lines in the log.

### 5.4 Focused GREEN (12 new tests, final helper + final tests)

```
node --test --test-reporter=tap --test-name-pattern='explicit actor|missing transport|readSession|post-200|revokeOwnSession|rejected empty actor|second close' docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs
```

`green-focused-mcp-session.log`: `tests 12 | pass 12 | fail 0 | cancelled 0 | EXIT=0` (SHA `cfb7ca1635ea328e4ff422780d6887b642f8f5cee0fc9528036ab84a4c9d4726`, 2428 B).

### 5.5 Full fake suite, once, on the exact final code

```
node --test --test-reporter=tap docs/testing/evidence/R26_20261225_feeb236f/tools/mcp-session.test.cjs
```

`green-full-mcp-session.log`: `tests 37 | pass 37 | fail 0 | cancelled 0 | skipped 0 | todo 0 | EXIT=0` (SHA `278536d0365fa17e846ca6ca1cc0c1ea6865087369b37dab4953cf94eb16a6b1`, 7184 B). Old 25 + new 12 all pass; the suite was not looped or re-run after this point.

### 5.6 Syntax check on final bytes

`syntax-check.log` (SHA `37cffb1dbd73d76c320cf28fb11f952a4d7755e821ff6632667bd1f1badc7d52`):

```
node --check .../tools/mcp-session.cjs        -> helper_syntax_exit=0
node --check .../tools/mcp-session.test.cjs   -> test_syntax_exit=0
```

## 6. Implementation summary (minimum)

`mcp-session.cjs`:

1. `login(username, credential)`: after the existing explicit credential guard, added `if (typeof username !== 'string' || !username.length) throw new Error('explicit actor required before login')` before `expectedUsername`/`loginAttempted` are set and before any navigation. No normalization, no fallback credential.
2. `login` post-200: after `this.authenticated = true`, the account navigation and `this.session = await this.readSession()`, added `if (!this.session.usernameMatches) throw new Error('Authenticated actor verification failed; raw identity suppressed')`. Error text is fixed and carries no server identity; `authenticated`/`loginAttempted` stay set so `close()` still revokes on this path.
3. `readSession()`: replaced the direct page-fetch projection with `this.api('GET', '/v1/me')` + `this.api('GET', '/v1/me/permissions')` plus one bounded UI projection run (`nav`, `title`, `path`). Returns `meHttp, permsHttp, userId, roles, privileged, usernameMatches, pages, nav, actionCodes, capabilities, title, path` — every previous field retained, `userId` added per brief. Roles come from `p.roles` (`string` or `object.code`). `usernameMatches` now requires a nonempty string `expectedUsername`, a nonempty string `data.username`, and exact equality.
4. New instance method `revokeOwnSession()`: no-op unless `loginAttempted || authenticated`; `POST /v1/auth/logout` (body `{}`) and an independent `GET /v1/me` each in their own `try/catch`; sets `this.cleanup = { logoutHttp, meHttp, revoked }` with nullable HTTP fields, `revoked` true only when the independent `/v1/me` is 401, otherwise adds the fixed `reason: 'Logout verification unavailable'`; returns `this.cleanup`. No alternate cookie material, no login retry, no admin-wide revocation.
5. `close()`: when no `proc` exists and a login was attempted/authenticated, records `{ logoutHttp: null, meHttp: null, revoked: false, reason: 'Logout verification unavailable' }` and returns — missing transport never implies verified revocation, and no API call is made. When `proc` exists it delegates revocation to `await this.revokeOwnSession()` and keeps the separate guarded `browser_close`, `stdin.end()` and `kill()`.

`mcp-session.test.cjs`: 12 appended tests (3 approved verbatim + 9 focused), old 25 untouched.

| # | Appended test | Role |
|---|---|---|
| 26 | explicit actor is required before any login action | approved RED (verbatim) |
| 27 | missing transport never implies verified revocation | approved RED (verbatim) |
| 28 | readSession requires the exact expected actor | approved RED (verbatim) |
| 29 | readSession derives roles and the bounded UI projection from the shared API | focused: `p.roles` string/object.code, pages, capabilities dedupe, full 12-field projection, API call order |
| 30 | readSession never treats a missing actor identity as a match | focused: undefined/empty on either side never matches |
| 31 | post-200 actor mismatch rejects with the fixed suppressed message and still cleans up | focused: exact message, no raw identity, cleanup still attempted, `revoked=false` when `/me` stays 200; loops mismatch/missing/empty |
| 32 | revokeOwnSession verifies independently after a logout transport failure | focused: independent `/me` despite logout throw, `revoked=true` only on 401, nullable `logoutHttp` |
| 33 | revokeOwnSession reports unavailable verification without a 401 proof | focused: nullable HTTP, `revoked=false`, exact reason, no login retry |
| 34 | revokeOwnSession never acts when no login was attempted | focused: no-op, no API calls, no cleanup |
| 35 | missing transport revokes nothing and reports unavailable verification | focused: zero API calls, exact cleanup, `proc` null |
| 36 | rejected empty actor never marks login as attempted | focused: no `loginAttempted`/`expectedUsername` side effect |
| 37 | a second close cannot downgrade a verified revocation | focused: verified cleanup is not overwritten by a later close |

## 7. Interface / parameter deviations disclosed

No public signature, export, return-shape or error-string of `rpc`, `call`, `run`, `api`, `connect`, `navigate`, `openSession` changed. `readSession()` keeps all documented fields and adds `userId` as required by the brief. Deviations from the literal plan snippet (both toward the brief's stated requirements):

1. `usernameMatches` is stricter than the plan snippet: the snippet compared `typeof this.expectedUsername === 'string' && data.username === this.expectedUsername`, which would treat `undefined === undefined` and `'' === ''` as a match. The brief requires a nonempty actor and that a missing identity cannot pass accidentally, so both sides must now be nonempty strings. Covered by tests 28 and 30.
2. `close()`'s missing-transport branch only assigns the unavailable cleanup when no earlier `this.cleanup` exists (`if (!this.cleanup && (this.loginAttempted || this.authenticated))`). The plan snippet assigns unconditionally, which would let a redundant second `close()` (e.g. `openSession` catch then caller `finally`) downgrade an already verified `revoked: true` / `meHttp: 401` result to `revoked: false`. First close with missing transport still yields the required `revoked: false` + `Logout verification unavailable`. Covered by tests 27, 35 and 37.
3. `revokeOwnSession()` is declared after `close()` inside the class (placement only).

## 8. No-real-effects statement

Only `node --check` and `node --test` were executed. In every test the helper is loaded into a VM with fake `fs` (no `.env` or repo file read; `composeEnv` is never called), fake `process.env`, and a `node:child_process` stub whose `spawn` throws `UNIT_PROCESS_FORBIDDEN`. No MCP server was connected or spawned, no native browser loaded, no service/network/API/DB connection or launch, no real account or credential used (all values `UNIT_FAKE*`), no gate/PHPUnit/Artisan/pnpm/install run, no git commit, staging or worktree. The only filesystem writes were the two allowed tool files and the Task3 evidence files listed in §1. Product `PASS0/FAIL0`; real source/docs/atomic/privacy gates remain NOT CLOSED; native transport tasks were not started.

## 9. Self-review

- Diff reviewed against `before-mcp-session.cjs`: changes are confined to `login`, `readSession`, `close` and the new `revokeOwnSession`; `api()` byte-identical; no formatter or unrelated edits.
- Requirements walked one by one: explicit nonempty actor before actions (26, 36); `readSession` via safe shared API + bounded UI projection with all fields and `userId` (28, 29); roles from `p.roles` string/object.code (29); nonempty exact actor, missing identity cannot pass (28, 30); post-200 mismatch/missing rejects with the exact fixed string and no raw identity, cleanup still attempted (31); reusable instance method `revokeOwnSession()` (32–34); independent `/me` even when logout throws (32); `revoked=true` only on independent 401 (31, 32, 33); nullable HTTP fields (32, 33, 35); fixed `Logout verification unavailable` (31, 33, 35); no alternate cookie/retry login/admin revocation (33 asserts no `/v1/auth/login` call; implementation has none); missing transport never implies verified revoked (27, 35); transport close/end/kill still separately guarded (old tests 2, 3, 8, 9 plus new 31, 37); old 25 IDs/bodies byte-identical; prior logs/snapshots untouched.
- Weakness found and fixed during self-review: post-200 rejection was only asserted for a mismatched identity; test 31 now loops mismatch, missing and empty identities.

## 10. Concerns / notes for the reviewer

1. `readSession()` now performs three `run()` round-trips (two `api()` calls plus one UI projection) instead of one. This is the plan's design (reuse of the already-safe API) and is a performance/latency change only for native consumers; no retry, no fallback to the retired page-fetch path.
2. `p.roles` / `p.accessible_pages` / `p.grants` are assumed to be arrays when present (same as the plan and the previous code); a malformed non-array permissions payload would throw. Not hardened in this task to keep the change minimal.
3. `revokeOwnSession()` sets `this.cleanup` on every call by design (fresh verification); only the missing-transport branch preserves an earlier cleanup. A native caller that invokes `revokeOwnSession()` twice after transport loss will get the second verification result (or the preserved first cleanup if the transport is already gone).
4. `sdd/task-3/red-recheck/` intentionally keeps byte-identical copies of the frozen baseline helper and the final test so the baseline recheck is reproducible; they are evidence copies only and are not loaded by the live suite.
5. `tools/sdd-progress.md` and `tools/tool-invocation-incidents.md` changed at 11:42:08 +08:00 during this session. This writer did not touch them; root is their owner.
6. No real integration or product evidence was produced (UNIT_FAKE only, as required). Nothing here should be cited as product PASS.
