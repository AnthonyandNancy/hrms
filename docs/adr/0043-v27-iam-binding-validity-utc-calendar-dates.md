# ADR-0043: V2.7 IAM绑定有效期使用服务器UTC日历日

- **Status:** Accepted — 2026-12-01
- **Supersedes:** None
- **Amends:** ADR-0003 only for the IAM authorization current-date/as-of rule; ADR-0027/0028/0033/0036 and ADR-0042 only for IAM role expiry and user-role binding validity semantics. All non-IAM business-date/calendar rules remain unchanged.
- **Decision owner:** Product requirement confirmed in V2.7 IAM remediation conversation; Engineering records narrow scope.
- **Implementation plan:** `docs/superpowers/plans/2026-12-01-v27-remaining-iam-remediation-plan.md`
- **Design:** `docs/superpowers/specs/2026-12-01-v27-utc-iam-calendar-day-design.md`
- **Baseline:** integration branch `v27-iam-remediation`, HEAD `46dccb38318a237b8d810830d7fc874b69496f40` at discovery; do not infer dirty changes are committed.

## Context

General rule 10 in repository `AGENTS.md` uses the single company profile timezone/calendar for business dates. In the V2.7 IAM remediation, Product explicitly clarified that employment/contract timing is tied to the deployed server clock; no company-local timezone is required, and permission validity does not need intraday precision unless a specific business rule requires it. IAM authorization expiry is a security/authorization boundary, not a People or Organization business-date calculation. The system clock is NTP synchronized and application/DB timestamps are UTC.

The implementation currently mixes timestamp windows and calendar dates. `BindingValidity` treats any timestamp overlap with a UTC calendar day as active for that day, while list, role member, assignment, impact and CLI paths include raw comparisons against exact `$now`. New IAM date inputs are broadly validated as `date` and some are normalized to midnight; Step10 work also used company-business date in list/writable classification while runtime planner uses UTC date. Those consumers can disagree at day boundaries.

## Decision

1. **IAM authorization calendar** — current authorization date is `Clock::now()->utc()->toDateString()` using the deployed server's NTP-synchronized clock. Do not use company profile timezone or browser timezone for IAM binding or role expiry evaluation.
2. **User role bindings and role definitions** — `valid_from`, `valid_to`, and temporary role expiry are strict ISO dates `YYYY-MM-DD`. Their range is half-open `[valid_from, valid_to)`: start date is effective; `valid_to` is the first UTC date that is not effective. `valid_from = valid_to` is an empty/invalid range and is rejected. A NULL end means unbounded. Input containing time or offset is rejected rather than normalized.
3. **Storage model** — forward-only migration adds date-only authoritative columns: `user_roles.valid_from_date DATE` / `valid_to_date DATE NULL`; `authority_bindings.valid_from_date DATE` / `valid_to_date DATE NULL`; and `roles.expires_at_date DATE NULL`. Add shadow columns nullable, backfill/reconcile every row, then make `valid_from_date` non-null in the same approved cutover. If any source row lacks a reviewed mapping and no approved quarantine store exists, do not tighten or switch. Existing timestamp columns remain read-only migration/audit sources during a bounded cutover. Freeze IAM writers while preflighting/backfilling. After approved diff and deployment, use one DATE read/write evaluator; do not dual-write/read. Do not use TIMESTAMP's 2038 limit or `2038-01-19 03:14:06` as a new open-end sentinel. Exact column/key rollout must be validated against real MySQL 8.4 before implementation.
4. **Timestamp TTLs** — session idle/absolute, MFA challenge, login/step-up, token expiry and audit event instants remain precise UTC timestamp comparisons; this ADR does not change their semantics.
5. **Non-IAM business dates** — People, Organization, Payroll, Workflow and Engagement DATE columns/storage endpoints remain as designed. When a People employment/contract DATE decides whether an IAM account is currently employee-linked or eligible for an IAM role audience/assignee, the `as-of today` input is the server UTC calendar date. Explicit report `as_of` parameters retain their own documented contract; other unrelated business-date calculations are unchanged. True instant contract deadlines use the synchronized server UTC instant.
6. **Future assignments** — this decision does not add a scheduler or guarantee future assignment auto-materialization. Such a feature requires its own explicit operational design.

## Legacy data migration and safety

- Do not edit merged migrations or overwrite legacy timestamp columns.
- A read-only, protected MySQL snapshot preflight is mandatory. Record each connection's `@@session.time_zone`; use UTC for reading source TIMESTAMP instants. Inventory all timestamp source columns, NULLs, midnight/non-midnight rows, 2038 sentinel values, auth_version/state/revocation, role status/expiry, source keys, anchors and normalized unique-key collisions under target MySQL collation.
- For finite legacy `[f,t)` ranges proven to use `BindingValidity` day-overlap semantics, map to `[UTC_DATE(f), ceil_UTC_day(t))`. For new requests `valid_from = valid_to` is an empty interval and is rejected; a legacy equal-timestamp row might nevertheless have been considered active by the old day-overlap query for that UTC day, so preflight must preserve that observed day set or classify the row `REVIEW_REQUIRED`. Verify before/after active UTC-day sets per principal/capability/anchor/profile. Separately report differences from raw exact-instant readers and source API/writer semantics; preserving the old day set does not imply instant-reader parity. Unknown provenance stays `REVIEW_REQUIRED` and blocks DATE NOT NULL enforcement/runtime cutover because this ADR does not define a quarantine table or a second evaluator.
- A legacy open-end sentinel is not sufficient evidence that a user binding was actually unbounded. Only independently verified migration/backup/source-lineage evidence may map it to `NULL`. Unknown sentinel, unknown source, conversion gap, permission-day expansion beyond the approved baseline, projection drift, or normalized unique-key collision is `REVIEW_REQUIRED` and stops cutover. Do not guess, silently merge, widen field profile, delete history or enable the new write API.
- Role expiry timestamps are converted to the half-open UTC date boundary selected for the new role contract. The conversion may change which UTC date is authorized relative to an exact instant or prior clamp. Preflight must report old-vs-new per-role and per-principal permission-day differences; affected rows require explicit approved mapping. If source data is unavailable, role-date migration stays BLOCKED.
- Freeze IAM writers during migration, add/backfill DATE shadow columns from a restorable source copy, run per-row/day-set/unique-key reconciliation, obtain data-owner/security approval and backup restore rehearsal, then deploy one DATE runtime reader/writer. Keep old TIMESTAMP values read-only for bounded audit/restore; do not dual-read/write. Any relevant unclassified row keeps the operation BLOCKED.

## Consequences

- Date API semantics, list/writable-set classification, planner, snapshot replay, materialization, runtime checks, super-admin guard, SoD, audience/assignee lookup, CLI and projections must all use one date predicate.
- Open-end `NULL` must flow through authority materialization, model casts, repository cache values, signatures, snapshots and consumers. Remove the finite 2038 runtime planner sentinel as part of the approved nullable/date shadow migration; do not infer historical unboundedness from the sentinel alone.
- Normalized date unique keys may collide where prior timestamp `valid_from` values differed. Migration preflight must detect these before DDL/cutover; it must not silently collapse rows.
- OpenAPI/client/UI must switch together to `format: date`, strict validation and display of date-only values; time-zone offsets are invalid.
- MySQL RR/locking and historical snapshot facts are separate validation domains and cannot be passed by SQLite-only evidence.

## Alternatives considered

1. **Keep timestamp API and accept offsets/intraday times.** Rejected: conflicts with Product's no-intraday permission requirement and existing UTC-day runtime model; continues parity defects.
2. **Continue using company profile timezone for IAM dates.** Rejected for V2.7 IAM validity because Product explicitly named deployed server clock; this ADR does not revise general People/Organization business-date policy.
3. **Replace legacy timestamps in place or use a 2038/open-end sentinel.** Rejected: destroys source evidence, continues MySQL TIMESTAMP range coupling, and cannot distinguish a real expiry from a rollback/open-end sentinel.
4. **Use date columns and shadow/preflight rollout.** Accepted: matches the product-level day precision and preserves the original timestamp values while migration differences are reviewed.

## Validation and review triggers

Before route exposure or production rollout, demonstrate:

- strict request/response `YYYY-MM-DD` and UTC day boundary tests (start day included, `valid_to` day excluded, equal endpoints rejected, leap day and year-end);
- parity across list/writable set/SoD/last-admin/planner/replay/materializer/runtime/access review/audience/assignee/CLI;
- `null` open end and 2038 edge behavior through caches and authority rows;
- before/after data report with no unexplained effective-day or normalized-key changes;
- real MySQL 8.4 migrations and two-connection concurrency tests for IAM writer/reader protocols;
- OpenAPI 3.1, routes, action manifest, generated TS and UI updated in one serialized integration;
- independent implementation review, backup/restore rehearsal and domain/security sign-off.

Revisit this ADR if Product requires company-local IAM permission dates, intraday grant precision, automatic future-binding activation, an alternate server-time authority, or a role-expiry boundary different from the half-open UTC date interval.
