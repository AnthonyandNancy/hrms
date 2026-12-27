# R26-SHARED-3 independent review verdicts

Root recorded the returned verdicts; both reviewers were newly created after the user's stop-all instruction. Neither edited files. Reviewer observations below are preserved as returned, with their stated limits.

## Frozen reviewed artifacts

- Brief: `docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/brief.md` (5304B, SHA256 `c7ba917fe256e6df790660c62779c12e18bde929e0af56e441e609a6e912ba67`).
- Report: `docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/report.md` (19138B, SHA256 `8abda621ca60245424e2c91a0fb045e1d45aac68850d2cc3dad2e2eae1202d38`).
- Review package: `docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/review-package.md` (20959B, SHA256 `a3a48043bb547eea9608083e2083297859b5d505c4a09b4eb46dec9b06b2111c`), full unpruned `-U12` diffs for helper/tests.
- Root inputs/seal: `docs/testing/evidence/R26_20261225_feeb236f/tools/sdd/task-3/root-review-inputs.json` (8568B, SHA256 `3a1d6e967def05a209f60952e0517dc516e48dc70a3bdee8051eec79bb4d30c5`).
- Frozen before helper/test: `e10a876db8d2f9b3cccdee6da3d38559e6bdbef8703c504edacb1e31e610717f`/12653B and `575b3f2cc6f545da8c7a270c9a0875d7170beb2cef79174180bbabab4c3fec1e`/17174B.
- Reviewed/final helper/test: `0345a4b38081c69e3ef4ee8232bb485e9ab2abfd6369ce6a9ebf32d48970f576`/13314B and `b6a723eb15c81691f542a7f3a1fd5f045afe1acd5ef7ed27172f85262ed284ac`/27104B, matching after snapshots and live tools.
- API method bytes unchanged: SHA256 `abd70be9a649a0c74171584e8b96f212c1e01d868b20b36ad5342422204cd42c`, 4326B, before == after == extracted current span.
- Old 25 tests preserved byte-identically as the 17174B prefix; 12 new tests appended.

## Spec-compliance verdict

Reviewer `task3-spec-reviewer`: **COMPLIANT**. Critical 0 / Important 0 / Minor 3.

It read the brief, report, root inputs, complete package, live Task3 helper/test, API/old-prefix snapshots and the original RED/GREEN logs. It independently observed RED `37/27/10` with ten `ERR_ASSERTION` failures, authoritative baseline recheck `37/27/10`, focused GREEN `12/12`, full GREEN `37/37`, and syntax exit 0. It accepted the writer's scope concerns as non-blocking and confirmed the API/old25/Task2 boundaries and no-real-effects limits.

Returned Minor findings (non-blocking, retained):

1. Report calls tests 26/27 "verbatim" though #26 adds an `actions===0` assertion and #27 sets `loginAttempted` rather than logging in. Wording accuracy only; assertions are stronger and RED line numbers reconcile with final bytes.
2. Tests #28/#30 still supply retired page-fetch stubs (`evaluate`/`locator.evaluateAll`); deliberate for baseline RED, dead weight on GREEN.
3. Theoretical re-entrancy in native paths: after `authenticated=true`, a UI projection `run()` failure enters `openSession` catch → `close()` → `revokeOwnSession()` → API `run()` while `api()` deadline bounds it. Not observed in tests, outside Task3 requirement; flagged for Native verification.

## Code-quality/safety verdict

Reviewer `task3-quality-reviewer`: **APPROVED**. Critical 0 / Important 0 / Minor 4 / Notes 5.

It reviewed the full unpruned diff, snapshots, logs and external API-shape assumptions. It confirmed fail-closed behavior, confinement to four hunks (`login` guard, post-200 verification, `readSession`, `close`/`revokeOwnSession`), untouched `rpc`/`call`/`run`/`connect`/`send`/`navigate`/`openSession`/exports/Task2 errors, no alternate cookie or retry/admin-wide path, and actual-method tests over fake boundaries only.

Returned Minor findings (non-blocking, retained):

1. `revokeOwnSession()` can double-revoke if called directly and then via `close()`: guard is `loginAttempted || authenticated` only; redundant second POST after failed verification, no escalation/crash. Fix direction: revocation latch or proc check if hardened later.
2. `readSession()` now needs live MCP browser/API round-trips, unlike prior in-page fetch; native Task1/2 must re-exercise post-login/after-close behavior.
3. Non-200/missing/malformed `/v1/me` and actor mismatch collapse to the same fail-closed verification failure; coarse diagnostics, `meHttp`/cleanup remains available for triage.
4. Existing permissive assumption that `p.roles`/`accessible_pages`/`grants` are arrays or nullish is retained; malformed non-array payload can throw before the intended fixed error, while `openSession` finally/close still revokes. Kept minimal as brief restricts scope.

Notes: stricter nonempty `usernameMatches` and missing-transport anti-downgrade guard are correct; placement and VM-realm `plain()` test helper are acceptable; three `run()` round-trips are design latency, no retry/fallback.

## Limits and root disposition

- Both reviewers returned no Critical/Important finding; Task3 may be frozen as complete and used only as the fake/unit foundation for Native Task1/2. No fix dispatch is required for the recorded minors; they must ride into Native tests and the final whole-component review.
- This remains UNIT_FAKE evidence only: `real_integration_run=false`, product `PASS=0`/`FAIL=0`, real MCP/native/browser/API/DB/source-gates are NOT RUN and NOT CLOSED.
- Reviewer hashing/cross-checks and any instruction-scope deviations are procedure notes, not product successes. Root's initial root-inputs count parser produced null due to shell/JS escaping; root corrected only the seal counts from the unchanged TAP logs before recording these verdicts.
