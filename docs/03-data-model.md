# 03 — Organization, People and Employment Data Model

Status: Task 3 reference implementation
Sources: solution §5–§6, plan §4.3, decision register D-02/D-03/D-06; single-company override by ADR-0034.

## V2.5 actor, subject and import ownership

This section refines the ownership rules for V2.5; it does not change the V2.4 table ownership
above.

### Actor and subject

- `users` and session/authority records are IAM data. They identify the authenticated management
  **actor**.
- `persons`, `employments` and `assignments` are People data. An employment is the managed
  **subject** for employee-centric operations.
- `employment_user_links` optionally links an account to an employment for account/self-security
  purposes. The link does **not** make that employment the implicit subject of a management
  request.
- A domain record (leave case, travel request, payslip, payroll run, contract) may carry its own
  subject. Commands that mutate an existing record derive the subject from that record and ignore a
  contradictory client-supplied subject.
- Employee creation, employee import and candidate conversion write People-owned data. They do not
  write IAM users, password hashes, role bindings or sessions.

### Import ownership

- Platform owns `import_jobs`, `import_rows`, uploaded private files, preview hashes, idempotency
  and import audit evidence. These tables describe the orchestration and never duplicate a domain
  business record.
- Each owning domain validates and executes its own rows through its own command/service:
  - People: employee, contract and related master data;
  - Organization: department, position and grade data;
  - Time: punch, schedule, attendance, leave opening and historical leave;
  - Payroll: execution compensation and benefit inputs, never a published payslip or payroll
    snapshot;
  - Talent: candidate rows through the recruitment service.
- A domain handler may read a Platform import row projection, but it may not write Platform job
  tables as a second owner. Platform may record the row result returned by the domain command.
- Web import must not call `Platform/Migration/Adapters/DatabaseMigrationTarget`, raw cross-domain
  `DB::table` writes, shell commands or arbitrary server paths. The offline migration adapter
  remains a CLI-only compatibility tool.
- `employee_import_batches` remains a historical/read projection for the earlier employee-import
  surface. It is not a second generic import model and must not be written by new web handlers.
- Preview produces no business rows. Commit executes each row under the current actor, capability,
  scope and business date; a repeated commit/retry is idempotent per row.
- Import never rewrites a published payroll, a closed time-fact version, an immutable contract/
  compensation version or audit history. Corrections go through the owning domain's reversal or
  amendment command.

### Reference integrity

- Employee references use `employment_id`; employee number is a display/search business key and is
  never treated as an internal relation ID.
- `employee_no` is text so leading zeros (for example `0007`) survive.
- A client-supplied reference is validated server-side for existence, effective date, target scope,
  same-employment relationship and applicable action capability.
- Contract and compensation import must resolve the same employment and effective-date context;
  a cross-employee relationship is rejected.

## Time attendance recalculation jobs

Time owns `attendance_recalculation_jobs`, which is a durable orchestration record rather than an attendance fact. It stores the requested month/range, the bounded processable range, optional `employment_id`, the requesting management actor and authorization version, status, cursor and counters, failure reason, and explicit `not_processed` ranges. It never stores a session token or a copied capability grant.

The allowed states are `QUEUED`, `RUNNING`, `COMPLETED`, `FAILED`, and `BLOCKED`. `COMPLETED` means the persisted processable range finished. The company timezone and shared Clock determine the business date: historical months can run; current and future months remain `BLOCKED` with null processable boundaries and explicit `not_processed` ranges because no current-day settlement boundary exists. Future dates never become synthetic `ABSENT` facts.

A worker claims bounded batches with a compare-and-set token and expiring lease. Each employment/date transaction rechecks the original actor’s live enabled state, authorization version, capability and object scope, then commits the existing calculator’s facts and the date/employment cursor together under the Time freeze guard. Interruption or dispatch failure remains observable and requires an explicit authorized retry; committed units are retained. A changed authorization version cannot be refreshed through retry. `failed_units` counts failed processing attempts across explicit retries, rather than distinct employment/date units. A QUEUED job not confirmed within 300 seconds becomes observably FAILED on status/retry inspection; recovery still requires explicit retry. Recalculation never closes or reopens a period. `time_period_locks` is created or locked during execution, not during HTTP acceptance preflight.

The job row is the mutable orchestration projection, not the immutable history. Time appends the following evidence to Platform `audit_events` through the shared `AuditRecorder`: `time.attendance.recalculation.requested` when a job is accepted, `time.attendance.recalculation.retried` when an explicit authorized retry is accepted, and exactly one terminal `time.attendance.recalculation.completed`, `.failed`, or `.blocked` event at the corresponding durable boundary. Each audit event uses aggregate type `attendance_recalculation_job`, the job ID, the original requester and authorization version in metadata, and a bounded snapshot containing the requested/processable ranges, status, cursor, counters, fixed failure reason and `not_processed` ranges. Audit writes share the state-transition transaction; an audit failure must roll back that transition. Status polling, queue redelivery, internal bounded-batch continuation and per-unit cursor progress do not append lifecycle events. Machine-driven terminal events use `SYSTEM` actor classification while metadata retains the original requester.

## Payroll export artifacts

Payroll owns `payroll_export_artifacts`, an append-only record of actual CSV bytes produced for a payroll run. Each row identifies the run, `BANK` or `TAX` export type, SHA-256 of the returned CSV bytes, generating actor, UTC generation timestamp, CSV format version and currency. The unique identity is `(run_id, type, csv_sha256)`: replaying identical bytes selects the existing evidence, while distinct generated bytes remain separate artifacts. CLOSED exports write only this table and leave the immutable run and payslip rows unchanged; non-CLOSED exports retain their legacy run hash and generation timestamp writes.

Artifacts default `legal_hold` to false. Payroll's model prevents artifact updates, while the Platform retention process may delete expired, unheld artifacts after checking active legal holds. The `payroll_export_artifacts` retention class uses `generated_at` with a 360 month minimum period.

## Ownership

| Table | Sole writer | Read via |
|---|---|---|
| `company_profile`, `org_units`, `org_unit_closure`, `positions` | Organization | `App\Modules\Organization\Contracts\OrganizationDirectory`、`CompanyProfileReader` |
| `persons`, `employments`, `assignments`, `employment_terms`, `documents`, `employment_user_links` | People | `App\Modules\People\Contracts\PeopleDirectory` |
| `audit_events`, `outbox_events`, `idempotency_keys`, `file_objects` | Platform | Platform services only |

Other modules must reference `employment_id` (and optionally `assignment_id`). They never read
People or Organization models directly.

## Text ERD

```text
company_profile 1 ── 1 instance                       (single company; no tenant/legal entity)
org_units      N ── N org_unit_closure                (effective-dated ancestor paths)
org_units      1 ── N positions                       (position catalog)
persons        1 ── N employments                     (natural person is long-lived)
employments    1 ── N assignments                     (org, position, manager, validity)
employments    1 ── N employment_terms                (immutable versioned clauses)
employments    1 ── N documents                       (metadata + evidence hash)
users (IAM)    1 ── N employment_user_links           (access subject ↔ employment, no FK)
```

There is deliberately **no** `employees` table and **no** `current_department_id` or
`current_position_id` on `employments`. The current organization is a projection over
`assignments` for a requested business date.

## Effective-dated tables and columns

`org_units`, `org_unit_closure`, `positions`, `employments`, `assignments` carry:

- `valid_from DATE`, `valid_to DATE`, half-open `[valid_from, valid_to)`.
- Open end is exactly `9999-12-31`.
- `recorded_at DATETIME(6) UTC`, `superseded_at DATETIME(6) nullable`.
- `source_type`, `source_id nullable`.

`employment_terms` uses `effective_from`/`effective_to` with the same half-open rule.
`CHECK valid_from < valid_to` is enforced by SQLite triggers in tests and MySQL `CHECK`
constraints in production. Application code validates the same invariant before write.

## Key constraints and indexes

| Table | Constraint / index |
|---|---|
| `company_profile` | singleton row; `name`, `timezone`, `currency_code` |
| `org_units` | UNIQUE `(code)`; as-of `(valid_from, valid_to)` |
| `org_unit_closure` | PK `(ancestor_id, descendant_id, valid_from)`; descendant and ancestor as-of indexes |
| `positions` | UNIQUE `(code)` |
| `persons` | UNIQUE `(id_type, id_number_hash)` when identity present |
| `employments` | UNIQUE `(employee_no)`; as-of index |
| `assignments` | employment/org/manager as-of indexes; PRIMARY overlap enforced transactionally |
| `employment_terms` | UNIQUE `(employment_id, version)`; history is append-only |
| `documents` | UNIQUE `(owner_type, owner_id, category, version)` |
| `employment_user_links` | UNIQUE `(user_id, employment_id, valid_from)`; as-of index |

## Invariants

1. **One PRIMARY assignment per employment per business day.** The write service locks the
   employment and its assignment rows, then `AssignmentTimeline::assertNoPrimaryOverlap`
   rejects intersecting half-open ranges with `409 CONFLICT` / reason
   `PRIMARY_ASSIGNMENT_OVERLAP`. Concurrent SECONDMENT/MATRIX/PROJECT assignments are allowed.
2. **Single-company boundary.** All org units and employments belong to the one
   `company_profile`; there is no legal-entity or tenant boundary. An assignment must
   reference an org unit in the same company (always true by construction).
3. **Transfer** keeps one employment and appends a new assignment; it never creates a
   second employment for a different company/org scope.
4. **Employee number** is unique across the company (`employee_no`); it is never reused
   after archive.
5. **Person dedupe** uses HMAC-SHA256 over normalized id type/value; reuse with a different ID
   type is legal. Plaintext identity and mobile are encrypted with Laravel Crypt and never
   serialized in API, audit, or outbox payloads.
6. **Terms are versioned.** Appending a version ends the previous open row at the new
   `effective_from`; historical rows are never edited. Version increments monotonically.
7. **Org moves version closure.** Existing ancestor/descendant paths are ended at
   `effective_from`; new paths are appended. `org_units.id` is the stable identity; the
   historical parent is derived from closure depth 1 rows, so as-of tree queries are exact.
   A later move must start strictly after the latest closure version.
8. **Company scope.** Every directory and HTTP read is scoped by organization/self/managed
   predicates; there is no tenant or legal-entity filter. Detail outside the binding returns
   404 to prevent enumeration.

## As-of query rules

```sql
valid_from <= :as_of
AND :as_of < valid_to
AND recorded_at <= :known_at
AND (superseded_at IS NULL OR :known_at < superseded_at)
```

- `App\Shared\Time\BusinessDate` validates real calendar dates (`2026-02-30` is rejected) and
  computes today from `company_profile.timezone` through the injected `Clock`.
- `App\Shared\Time\DateRange` models the half-open interval and `App\Shared\Time\AsOfQuery`
  applies the validity and known-at predicates. Business code is forbidden from `whereDate`
  (architecture test).
- `as_of` defaults to today in the company timezone. List, detail, org tree, timeline and
  directory snapshots all use the same business date.
- A future-dated assignment does not change today's projection; it automatically becomes
  current when the business date reaches `valid_from`.
- Terminated employees are absent from the list/detail after `valid_to`; future hires are
  absent before `valid_from`.

## Privacy and documents

- P0: names, employee number, org, position, dates — visible.
- P1: mobile/email — mobile masked in employee projections.
- P2: identity number, birth date, nationality — identity never serialized; restricted fields
  are omitted or masked by the shared `FieldSet` seam.
- P3: payroll/health — out of Task 3 scope.
- Document download returns only a descriptor requiring a signed URL, never a storage key or
  raw hash, and requires both `people.contract.read` and `people.document.download`.

## Known limitations

- `positions` and `org_unit_closure` are modeled and queried, but this task exposes only the
  tree/move/impact APIs; a dedicated position CRUD API is deferred.
- `documents` stores metadata and a `file_object_id`; signed download URL issuance is modeled
  as a descriptor and belongs to the Platform file-storage task.
- Payroll cost-center impact is always `0` until Payroll (Task 7) exists.
- HTTP capability enforcement requires the IAM capability middleware. Every route carries
  `capability:<code>` metadata and the shared Authorizer is fail-closed.

## Migration and seeding

- Forward-only anonymous migration classes.
- SQLite: compatibility triggers enforce date-range ordering; MySQL: `CHECK` constraints.
- `php artisan people:seed-demo` is idempotent and seeds the single synthetic company with
  persons, a manager/report chain, a concurrent secondment, and a future primary transfer.
- `php artisan org:rebuild-closure` appends missing closure paths for the single company.
- `php artisan people:as-of-check --date=YYYY-MM-DD` exits non-zero on overlapping PRIMARY
  assignments or orphan assignments.

## Integration seams

- `PeopleServiceProvider` binds `PeopleDirectory`, `OrganizationDirectory`, `Clock`, and a
  fail-closed `Authorizer`.
- CAPABILITY / `capability:<code>` metadata is present on every new `/v1` route.
- IAM owns the Authorizer/Principal/middleware bindings; directory signatures in this module
  follow the frozen interface exactly.
