# R26 frontend inventory — final static handoff

- Runlabel: `R26_20261225_feeb236f`.
- Source HEAD: `190ee518fa6a6a109241bcc2c8033b7f05e0a0c4`.
- Declared deployed commit: `feeb236fe23cd2d9601058e716d24a3aef5d48b2` (source inventory metadata only; no live deployment request).
- Overall status: **IN_PROGRESS**. Static inventory/checker execution does not constitute a product, business, API or browser PASS.
- Source/product changes: none. Browser, MCP, real HTTP and DB operations: **0**. Product gates: **NOT RUN**.

## Final actual denominator

| Scope | Actual result |
|---|---:|
| Source files | 307 |
| Genuine FULL_SOURCE_READ | 304 |
| Generated mapping only, excluded from FULL | 3 |
| Registered pages / nested internal route | 38 / 1 |
| Handwritten units / cases | 5938 / 15703 |
| Raw semantic hosts | 1906 |
| Human/independent source-qualified hosts | 1904 |
| Raw exceptions, exact legacy Matrix controls only | 2 |
| Unverified source-risk candidates | 190 |

Raw units: **5938 NOT_TESTED**. Raw cases: **15703 NOT_TESTED**. Effective cases: **15699 NOT_TESTED, 4 NOT_APPLICABLE, PASS 0, FAIL 0**.

The only two raw mapping validation exceptions retain `DECLARED_CALLER_CHAIN_NOT_CLOSED`:

- `RoleActionMatrix.vue|50|7|el-button`, local unit `PLATUI-0137`.
- `RoleActionMatrix.vue|52|188|el-checkbox`, local unit `PLATUI-0138`.

The source-only script was rerun after the final root build. It resolved local cases `PLATUI-TC-0286`–`0289` to fresh global cases `TC26-FE-1746`–`1749`; the same IDs/hash as the earlier snapshot are a consequence of restoring original order, not reuse without resolution. Six genuinely FULL proof files establish only this exact source-only scope. Raw AST/mapping/case statuses are unchanged.

All other parse, unresolved case references, duplicate local IDs, handwritten READ_PENDING, duplicate exact tuple and unmatched tuple checks are zero. Independent final audit checked **42592 logical source references across 291 paths** and found no issue; every unit has at least one case. These are mechanical/source checks only.

## Append-only human merge

Human ledger: **129 FULL / 2075 units / 4251 cases / 60 risks**.

Original complete local relative order is retained for **1862 units / 3825 cases / 60 risks**. The new tail is **213 units / 426 cases**, in pages → core/views/import → shared order:

- Pages: 89 required native primitives, all distinct owners; full pages prefix remains 222 units / 451 cases / 7 risks.
- Core/views/import: 51 hosts, 59 required native primitives plus 3 real property callbacks; 62 units / 124 cases.
- Shared native: 43 hosts, 55 required native primitives plus 7 real property callbacks; 62 units / 124 cases. Child 18 FULL registrations overlap existing human scope and do not inflate the 129 count.
- Total new required primary owners: **203**, all distinct; real property callback owners: **10**, all distinct and never invented as AST events/models/control.

255 original unit metadata/source expectations were precisely corrected: 242 CSS condition records, 9 workflow readonly references, 2 platform child definition/pending records, 2 mock source facts. Only old case `MOCKREF-TC-0617` changed its POSITIVE expected description from the wrong ATTENDANCE branch to the actual default HEADCOUNT_BY_ORG fixture branch; it remains NOT_TESTED. The other 3824 old case values and all 60 old risk values are preserved.

The initial new native map's incorrect top key `mappings` caused 51 rows to be silently skipped by the existing `slots`-only root loader. The evidence shape was corrected, a canonical-key assertion was added, original local order restored and the root rebuilt: missing explicit/independent hosts fell from 53 to the exact 2 legacy exceptions. The original loader/helper/AST extractor was not changed.

## Preserved root and child facts

- Root map: 40 hosts, 7 models + 35 events = 42 model/event primary owners; **5 additional genuine pure controls** give **47 required primitives / 47 distinct owners**. The 9 exact old nonpure control projections are not native owners. Total reviewed binding records are 56. Root units/cases/case owners: 69/69/69.
- People/payroll/reporting: 77 FULL, 1533 units, 3324 cases, 40 risks; 609 actual/reviewed hosts. New 450 native primary owners are all distinct. Its two exact old optional control projections and three existing external API context sources remain explicitly bounded, not counted as new required owners/FULL files.
- Time: 90 FULL, 2078 units, 7525 cases, 79 risks; old data/map/AST/checker/manual pins preserved. Shared child checker again verified 186 identical merged unit/case IDs, 1952 references and six old protected hashes.
- Platform Extra: 4 FULL, 183 units, 534 cases, 10 risks.
- PayrollDetail605 has an inherited GET-reader metadata descriptor; actual performAction POST+GET remains in its rule/refs and original action units. Metadata is not an executed owner request/authorization proof.

## Risk schema exception, not a confirmed risk

Raw risk statuses are **189 UNVERIFIED + 1 UNVERIFIED_SOURCE_RISK**. Raw classifications are **189 UNVERIFIED_SOURCE_RISK + 1 missing**. The sole legacy record is `LEAD-STATIC-001`: unchanged `lead-normalize.mjs:23` hardcodes the category as status and does not pass through classification. It is still an unverified static candidate, not a confirmed defect. `frontend-final-selfcheck.json` transparently preserves this raw schema and records effective semantics `UNVERIFIED / UNVERIFIED_SOURCE_RISK`. Do not claim that all 190 raw records have uniform fields; do not change the original helper to hide the exception.

## Reproduction and seals

Run from repository root, serially, after all ledger inputs are stable:

1. `node docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/inventory-build.mjs`.
2. `node docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/source-only-disposition.mjs`.
3. `node docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/frontend-final-selfcheck.mjs`.
4. The independent people final `.cjs` checker and shared embedded checker, as recorded in their final evidence.

The scripts' exit 0/`issues=[]` applies only to their stated mechanical/source checks; no product gate or dynamic case was executed.

| Final file | SHA256 |
|---|---|
| `summary.json` | `2163b2df0a015a3894410630596b1ff8447e765f49b23944559046737db70481` |
| `units.json` | `7fe84085c7c329c20cd95ca08ef7e22d250a67d4a6cee9c0e260c65b2e2d6c20` |
| `cases.json` | `06add77e06d8f3e5f02a53fa6cd086e611123ca4d278fe620734001f5b021b8d` |
| `semantic-slots.json` | `0447d9739139663da90a7c094a0f52dc4bc67c4a4d35ea379cc9d96e9854867e` |
| `source-only-disposition.json` | `bcae2e8003ace9f270fcdfe7af117f26397f3b42ecdf520d415656bf6e8e261c` |
| `human-review.json` | `fd06431b7833460b2862d8a4cb3b7696129cc93896243c3a906d3c7cc5d08668` |
| `frontend-final-selfcheck.json` | `0b8d568dc6cd48f717aed1fc2d160d8f31108539bdfeafb8b311632eb296b3ed` |

All child/source map seals, root map seal and expected raw exceptions are included in `frontend-final-selfcheck.json`. The parent alone edits the main report. This child wrote only within the frontend evidence directory.
