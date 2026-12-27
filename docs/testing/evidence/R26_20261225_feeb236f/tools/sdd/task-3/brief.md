# R26-SHARED-3 — Exact actor and reusable own-session revocation

## Approved basis and handoff

- Execute Task3 of the approved shared session-safety implementation plan (original179–277); native implementation follows only after independent review.
- SHARED1 Spec compliant/Quality Approved; SHARED2 fresh Spec✅/Quality Approved, zero findings. Task2 verdict and root-review-inputs are immutable reference evidence.
- Base helper SHA `e10a876db8d2f9b3cccdee6da3d38559e6bdbef8703c504edacb1e31e610717f` (12653B), test SHA `575b3f2cc6f545da8c7a270c9a0875d7170beb2cef79174180bbabab4c3fec1e` (17174B). Before snapshots/baseline are made by root before this writer starts.

## Global constraints

- Only modify current `tools/mcp-session.cjs`, `tools/mcp-session.test.cjs` and Task3 evidence under this R26 tools root. No business files, permissions, database, algorithms/state machines, mappers or business asset generators.
- All credentials/responses are UNIT_FAKE. Never read actual .env, connect/spawn MCP, load native browser, launch services/network/API/DB or use real accounts. VM loader retains fake fs/process/spawn/fetch boundaries.
- Preserve old25 test IDs/bodies and every prior RED/GREEN/snapshot/report. Do not remove tests, rewrite logs, infer prior PASS or replace actual methods with desired mock results.
- No gate:all, PHPUnit, Artisan, installation, commits/staging/worktrees. User forbids commits; keep the existing checkout and unrelated changes.
- Product PASS0/FAIL0; fake tooling/unit results are separate from real product evidence. Real source/docs/atomic/privacy gates remain NOT CLOSED.
- Ordinary tools omit permission fields; only an actual sandbox denial allows an exact narrow retry. Disclose interface/parameter deviations; argument validation/SHA guard failure is not denial or permission.

## Required behavior and unchanged interfaces

1. `login(username, credential)` requires an explicit nonempty actor before any login action, alongside existing explicit credential guard; keep one-shot UI lifecycle and signatures. Do not normalize/replace actual identities or add fallback credentials.
2. Replace readSession's direct page-fetch actor projection with the already-safe shared API (`GET /v1/me`, `GET /v1/me/permissions`) and a bounded UI projection. Return existing fields meHttp/permsHttp/userId/roles/privileged/usernameMatches/pages/nav/actionCodes/capabilities/title/path. Roles come from `p.roles` (string or object.code), not the user object. Actor must be nonempty and exactly expectedUsername; missing actor identity cannot pass an equality check accidentally.
3. After HTTP200 is marked authenticated and readSession completes, a nonmatching/missing actor is rejected with fixed `Authenticated actor verification failed; raw identity suppressed`. No raw server identity in an error. Keep finally cleanup safety on this path.
4. Extract reusable `revokeOwnSession()` instance method for NativeSession inheritance. When a login was attempted or authenticated, POST own `/v1/auth/logout` and independently GET `/v1/me` even if logout throws. Cleanup has nullable logoutHttp/meHttp; only meHttp401 means revoked=true; unavailable/failed verification remains false with fixed `Logout verification unavailable`. No alternate cookie material, retry login or admin-wide revocation.
5. Missing transport never implies verified revocation. If a login was attempted/authenticated but no proc exists, cleanup is revoked=false with unavailable verification. Independent transport close/end/kill remains guarded; no actual process in tests.
6. API method bytes and strict controls/CSRF/body deadline remain unchanged. rpc/call/run error boundary fixed strings, signatures and successful flow from Task2 remain unchanged. No generic refactor, formatter or unrelated protocol expansion.

## TDD and evidence

- Read the full approved Task3, current helper/tests and frozen baseline first; do not read whole business tree.
- Append the three approved failing tests: actor empty before actions; absent transport after login attempt not revoked; actual readSession exact expected actor. Add focused coverage for p.roles and missing actor identity, post200 mismatching actor rejection, and independent /me despite logout failure if existing tests do not prove these requirements.
- Run new fake tests RED before behavior change and confirm correct assertion failure (not syntax/import/fixture transport error, watchdog or cancellation). Keep the RED log. Use actual login/readSession/close/revoke methods and only fake external transport/page/API boundaries.
- Implement minimum behavior. Run the necessary focused GREEN and the full fake suite once after exact final code; syntax-check helper/test. Do not loop unchanged suites or treat integration NOT RUN as GREEN.
- Preserve immutable before snapshots. Report exact logs/counts/exits, RED→change→GREEN ordering, API-byte and old25-prefix comparison, helper/test SHA/bytes, no real effects and remaining concerns. Self-review before handing back; freeze writer afterward for fresh spec+quality review.

## Report path

`tools/sdd/task-3/report.md` plus red/green/syntax evidence. Do not update the root sdd-progress or unique main report; root is their writer. Do not start native Task1/2 or a reviewer yourself.
