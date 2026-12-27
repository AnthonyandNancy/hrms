"""Persist personally observed TARGETED late-plan disposition, never FULL review.

Reads source bytes only for manifest SHA/line-count checks. Does not boot the app,
run tests/gates, access DB/HTTP/browser, or execute any command from a plan.
The sole write outside data/ is the exact JSON exception approved by lead.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path


DATA = Path(__file__).resolve().parent
ROOT = DATA.parents[5]
EXPECTED_DATA = Path("D:/code/ai/factoryHR/docs/testing/evidence/R26_20261225_feeb236f/inventory/data").resolve()
OUT = DATA.parent / "docs/late-followup-disposition-data.json"
assert DATA == EXPECTED_DATA
assert OUT.resolve() == ROOT / "docs/testing/evidence/R26_20261225_feeb236f/inventory/docs/late-followup-disposition-data.json"
manifest = json.loads((DATA / "source-files.json").read_text(encoding="utf-8"))
sources = {row["path"]: row for row in manifest["files"]}

P1 = "docs/plans/2026-12-17-factoryhr-bug-0160-0164-implementation-plan.md"
P2 = "docs/plans/2026-12-18-factoryhr-bug-0165-0166-implementation-plan.md"
P3 = "docs/plans/2026-12-19-factoryhr-bug-remediation-implementation-plan.md"
P4 = "docs/plans/2026-12-23-audit-defect-remediation-implementation-plan.md"
P5 = "docs/plans/2026-12-23-p1-defect-closure-implementation-plan.md"
P6 = "docs/plans/2026-12-25-r25-17-defects-remediation-implementation-plan.md"
P7 = "docs/superpowers/plans/2026-11-28-t05a-single-onboarding-entry-mini-plan.md"
P8 = "docs/superpowers/plans/2026-12-03-notice-lifecycle-implementation-plan.md"
P9 = "docs/superpowers/plans/2026-12-04-brand-copy-jinghe-packaging-implementation-plan.md"
P10 = "docs/superpowers/plans/2026-12-04-notice-lifecycle-defect-remediation-implementation-plan.md"
P11 = "docs/superpowers/plans/2026-12-04-production-first-install-readiness-implementation-plan.md"
P12 = "docs/superpowers/plans/2026-12-05-qinghe-production-bootstrap-implementation-plan.md"
P13 = "docs/superpowers/plans/2026-12-07-admin-audit-24-defects-implementation-plan.md"
P14 = "docs/superpowers/plans/2026-12-07-global-multi-role-permission-consistency-implementation-plan.md"
P15 = "docs/superpowers/plans/2026-12-07-global-page-title-display-removal-implementation-plan.md"
P16 = "docs/superpowers/plans/2026-12-07-page-business-permission-create-refresh-implementation-plan.md"
P17 = "docs/superpowers/plans/2026-12-07-shell-navigation-white-screen-and-ui-remediation-implementation-plan.md"
P18 = "docs/superpowers/plans/2026-12-07-unified-breadcrumb-and-keepalive-tabs-implementation-plan.md"
P19 = "docs/superpowers/plans/2026-12-08-iam-role-assignment-ceiling-and-performance-implementation-plan.md"
P20 = "docs/superpowers/plans/2026-12-09-24-defect-closure-implementation-plan.md"
P21 = "docs/superpowers/plans/2026-12-09-user-role-sod-toast-implementation-plan.md"
P22 = "docs/superpowers/plans/2026-12-11-054cf234-audit-remediation-implementation-plan.md"
P23 = "docs/superpowers/plans/2026-12-15-bug-0142-0146-remediation.md"
P24 = "docs/superpowers/plans/2026-12-16-bug-0148-0159-audit-remediation-implementation-plan.md"
P25 = "docs/superpowers/plans/2026-12-20-factoryhr-full-audit-closure-plan.md"


def ref(path: str, ranges: list[list[int]], note: str) -> dict:
    source = sources[path]
    raw = (ROOT / path).read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    lines = len(raw.decode("utf-8-sig").splitlines())
    assert sha == source["sha256"], path
    assert lines == source["lines"], path
    assert all(1 <= start <= end <= lines for start, end in ranges), path
    return {"path": path, "sha256": sha, "line_count": lines,
            "selected_constraint_ranges": ranges, "note": note,
            "reference_mode": "TARGETED_CONSTRAINT_REFERENCE_NOT_A_FULL_REVIEW_PROMOTION"}


refs = {
    "CURRENT_RULES": ref("AGENTS.md", [[6, 12], [35, 35], [42, 58], [60, 76], [97, 113]],
        "One writer, guarded contracts, forward-only changes, preserved accounts/history, actor-subject separation, no automatic IAM, compiled authorization, integer money, and evidence honesty. Historical plan commands are not this R26 task's authorization."),
    "COMPANY34": ref("docs/adr/0034-single-company-remove-tenant-and-legal-entity.md", [[25, 37]],
        "Single company profile and organization tree; do not restore tenant/legal-entity control planes from old terminology or branding."),
    "PAYROLL39": ref("docs/adr/0039-payroll-execution-compensation-and-time-fact-versions.md", [[53, 71]],
        "Immutable original/corrections/YTD; APPROVED original cannot be edited/reopened in place. Publication, disbursement and workflow states are distinct; explicit object membership and live authority remain required."),
    "ACTOR40": ref("docs/adr/0040-v25-management-actor-subject-ui-and-import.md", [[33, 63]],
        "Server-session actor, explicit/owning-record employee subject, no employee-account dependency or automatic provisioning, preserved account/authority history, intrinsic account-only SELF."),
    "ADMIN24": ref("docs/adr/0024-superuser-full-authority-and-p3-audit.md", [[21, 32]],
        "Administrative SoD risk acceptance retains audit and a risk prompt, not universal hard409. This older rule is narrowly qualified by current protected-role governance and specific later owning-object guards; do not infer a username or CLI exception."),
    "ROLE42": ref("docs/adr/0042-v27-iam-resource-catalog-and-role-governance.md", [[93, 105]],
        "Only SUPER_ADMIN is protected and may hold wildcard. SYSTEM_ADMIN is ordinary/editable with explicit grants, no wildcard; wildcard never bypasses owning-object SoD checks."),
    "IAM43": ref("docs/adr/0043-v27-iam-binding-validity-utc-calendar-dates.md", [[3, 5], [19, 23], [28, 40], [43, 48]],
        "IAM uses strict YYYY-MM-DD server UTC calendar dates and half-open [from,to), NULL open end, rejects time/offset inputs. Session/MFA/TTL remain UTC instants; unrelated business dates remain company-calendar dates. Legacy conversion needs protected preflight, approved mappings and preserved timestamp evidence, never guessed sentinel conversion/dual readers."),
    "NOTICE44": ref("docs/adr/0044-announcement-revision-and-recoverable-trash.md", [[18, 28]],
        "Draft-first, exact immutable revision identity, Workflow approval authority, independent publish/step-up, revision-bound audience/history, recoverable aggregate trash distinct from archive; no second state machine/purge."),
    "WORKFLOW46": ref("docs/adr/0046-first-install-assigned-case-approval.md", [[3, 4], [12, 15], [31, 33]],
        "Current tasks/live grants intersect; candidate discovery is not object authority. Specific 2026-12-08 owning Workflow guard forbids actual actor or represented principal approving their own request, including administrator/delegate. This is a narrow qualification of older admin warning/continue, not a universal SoD response code."),
    "SCOPE49": ref("docs/adr/0049-role-scope-ownership.md", [[3, 6], [46, 61]],
        "Explicitly supersedes ADR48 section4b binding-level anchor authoring, not the entire ADR. Scope belongs to role FIXED/DYNAMIC declarations; assigned_case/assigned_run are code-owned resolvers. Empty dynamic declarations may satisfy feature gates but never concrete object checks; require actual membership, no fallback COMPANY."),
    "UI05": ref("docs/05-ui-guidelines.md", [[13, 20], [30, 31], [106, 107], [126, 127]],
        "Accessible h1 retained but visually hidden, shared form/search/lazy picker primitives, route/query identity and independent page/menu/action/object/field decisions. One UI library, no menu-derived authority."),
    "LATE3": ref(P3, [[7, 13], [17, 29], [58, 65]],
        "Specific approved adjustment implements BUG166 through concrete PAYROLL_RUN lineage, not COMPANY or guessed latest run; implementation claims do not become R26 runtime evidence."),
    "LATE5": ref(P5, [[21, 35]],
        "Four P1 boundaries: application-key readiness, real assignee eligibility, person-plan-month benefit uniqueness, protected independent audit export; no unrelated algorithm/state-machine/index/step-up expansion."),
    "LATE6": ref(P6, [[5, 13], [23, 31], [35, 58]],
        "Exact17 targeted remediation and historical focused verification only; legacy transfer410, terminal checklist immutability, owner scope, no new role capability/schema/history rewrite. Not R26 acceptance."),
    "LATE15": ref(P15, [[17, 27]],
        "Explicitly covers prior visible-title guidance only: visually hide h1 while preserving DOM/accessibility/explanations/actions/errors; current UI05 is the governing presentation contract."),
    "LATE25": ref(P25, [[13, 19], [25, 30]],
        "Specific implementation-status followups are separated from deployment-same-source/API acceptance gaps; old deployment FAIL, focused PASS and readiness observations are not R26 case results. Do not force security-reducing catalog publication."),
}


def qualification(ranges: list[list[int]], current: list[str], note: str) -> dict:
    return {"source_clause_ranges": ranges, "disposition": "NARROW_QUALIFICATION_NOT_WHOLE_PLAN_EXCLUSION",
            "current_source_ref_ids": current, "note": note}


# These ranges were actually displayed and read. No whole-file claim is inferred
# from loading bytes, a source manifest READ, an implementation label or checkbox.
notes = [
    (P1, [[1, 40]], "BUG160-164 notice scheduling/cancel, payroll run concurrency, travel approval, organization templates and attendance export",
     ["Scheduled/cancel authorization evidence uses the agreed five-field form; afterCommit uniqueness must outlive delay.",
      "Payroll reservation uses unique active_run_slot and at most three whole-transaction retries; preserve lifecycle and controlled conflicts.",
      "Travel override is restricted to the two capabilities, TRAVEL_REQUEST, adequate reason and existing snapshot/audit; no global case-admin shortcut.",
      "Four templates use ORG_SUBTREE; attendance-export GET has an exact owner whitelist, not a blanket read-route exemption.",
      "No algorithm/permission/schema expansion; historical focused/gate verification explicitly does not replace real MySQL/Redis/browser evidence."],
     [qualification([[10, 10]], ["ADMIN24", "ROLE42", "WORKFLOW46"], "Use the specific Workflow self-approval guard, including actual/represented administrator, and keep cumulative risk acknowledgement separate; do not generalize a single hard409 to all SoD."),
      qualification([[28, 39]], ["IAM43"], "General UTC timestamp/company-business-date wording does not convert IAM validity back to timestamps.")]),
    (P2, [[1, 30], [57, 65]], "BUG165 Lifecycle offboarding task/effect atomicity and BUG166 concrete payroll-run overtime settlement",
     ["Case/task tuple replay materializes once; materialization failure rolls back case/intent/task/audit together.",
      "Missing/empty required checklist, pending/unknown states or invalid waiver cannot apply employment/assignment/session/auth-version/delegation/effect changes.",
      "Required DONE or valid WAIVED permits idempotent apply; use production creation/patch/approval path, not direct test-only task construction.",
      "Settle authorizes the authoritative concrete PAYROLL_RUN; wrong run/nonmember/no lineage denied, one settlement and PAY/TIMEOFF mutual exclusion retained."],
     [qualification([[5, 20]], ["LATE3", "LATE25"], "The waiting-for-approval implementation position has a concrete later approved PAYROLL_RUN adjustment and implementation claim; retained constraints are not discarded, and no R26 execution or PASS is inferred.")]),
    (P3, [[1, 65]], "BUG165/166/167/103/116 owner-boundary remediation and approved concrete-run adjustment",
     ["Lifecycle required-task fail-closed guard and effects are atomic; reporting uses managed employment projection, not actor employment.",
      "Payroll create grants preparer/member through its specific path without extending other run operations to COMPANY.",
      "Stable domain effect reasons retained; raw exception/SQL/path/free-text sensitive detail is filtered.",
      "Concrete PAYROLL_RUN record lineage is mandatory; do not guess latest batch, employee or period; preserve settlement/freeze/idempotency and state machines."],
     [qualification([[7, 13]], ["CURRENT_RULES", "LATE25"], "Historical IMPLEMENTED/approved-adjustment claims are documentary context only, not R26 runtime status or permission to execute plan steps.")]),
    (P4, [[1, 65]], "R62 fourteen confirmed defects plus narrowly scoped BUG184/186 downstream closure",
     ["One owning writer, contracts, CommandRunner, single authorizer; schema changes are forward-only and contain no tenant/legal-entity fields.",
      "Host organization must be ACTIVE and cover full assignment/secondment interval; training attempts/course/session/enrollment ownership and replay preserved.",
      "Template publication fixed lock order and historical maximum check occur before archive; as_of predicates precede SQL count/pagination.",
      "Template retirement has explicit company-business date; due-report scheduler/queue reauthorizes execution and exposes durable status/notification.",
      "Do not claim all52 closed or mutate deferred BUG185/211/recruitment observations; tests/history/report boundaries remain separate."],
     [qualification([[34, 34]], ["IAM43"], "Company business-date rule is retained for non-IAM, while IAM binding dates follow the strict UTC-date ADR."),
      qualification([[46, 47]], ["LATE5", "LATE25"], "Four-P1 code/verification followups narrow the prior partial-closure position; real downstream/API acceptance remains separately unexecuted in R26.")]),
    (P5, [[1, 35]], "Four P1 BUG168 application-key readiness, BUG186 assignee eligibility, BUG184 benefit uniqueness, BUG209 audit export",
     ["Startup/readiness must surface missing application key without recording a credential value.",
      "Actual disabled/missing/no-active-employment/approved-leave assignee eligibility replaces an always-true guard.",
      "Benefit cost uniqueness is person-plan-month across versions, not summed duplicates or a new payroll formula.",
      "Audit export requires its own capability and idempotent command; read-only auditor cannot inherit export.",
      "No other48 defects, new unique index, forced step-up or workflow scheduler added by this narrow plan."],
     [qualification([[3, 5]], ["LATE25", "CURRENT_RULES"], "Later documentary implementation/deployment evidence can advance a historical in-progress label only in its exact scope; no current R26 mutation or runtime PASS.")]),
    (P6, [[1, 64]], "R25 exact17 targeted remediation, legacy transfer retirement, owner-scope and terminal-task protections",
     ["Eliminate cross-capability dynamic-anchor contamination without widening grants.",
      "Legacy employment transfer returns410 and points to canonical lifecycle transfers with zero writes, not restored legal-entity transfer.",
      "Organization/position references validated; direct terms reject salary payload without clearing existing compatible pay data.",
      "Terminal DONE/WAIVED checklist cannot be patched with a new key; original completion/waiver/audit preserved; same-key replay retained.",
      "Correction void actions reflect actual state/type guards; leave derived use/reservation/revoke audit remain consistent and append-only."],
     [qualification([[5, 13], [48, 58]], ["CURRENT_RULES"], "Historical targeted verification passed means neither R26 runtime PASS nor real MySQL/worker/browser acceptance. Its453 operation count does not expand or replace the current separate global650 denominator.")]),
    (P7, [[1, 28]], "T05a canonical onboarding authority and legacy compatibility facade",
     ["Legacy employee onboarding must not directly write Person/Employment/Assignment/Terms; canonical Lifecycle command and existing effect own the domain path.",
      "Pending case response and dedup preserve one onboarding authority; contract/compensation drafts explicitly deferred.",
      "Cross-module call uses a narrow Lifecycle contract, not concrete-service import or IAM provisioning."],
     [qualification([[3, 12]], ["ACTOR40", "CURRENT_RULES"], "COMPLETE labels do not prove current route/runtime behavior; employee creation never creates IAM and history survives without an account. No wholesale supersession proven.")]),
    (P8, [[1, 74]], "Notice draft/edit/submit/approval/publish/retract, immutable revision history, archive and recoverable trash",
     ["Draft-first creates no publication snapshot/notification; publish/retract are explicit capability and existing step-up commands.",
      "Exact notice revision ID remains evidence/deep-link identity; acknowledgements do not migrate to next revision.",
      "Workflow case is authoritative; no new DomainEffect or duplicate approval state machine; effective status is projected.",
      "Archive is revision-level; trash hides eligible whole aggregate, restore never republishes and no permanent purge is added."],
     [qualification([[31, 38]], ["NOTICE44"], "The source's own accepted adjustment52-62 explicitly replaces the old unmerged worktree/new DomainEffect/direct-publish open questions; preserve revision history and existing per-command MFA, not new global forced MFA.")]),
    (P9, [[1, 28]], "Pure frontend company branding/copy and synthetic mock-fixture correction",
     ["Presentation copy only; real company profile remains Organization-owned singleton through existing settings.",
      "No backend/OpenAPI/API/grant/field/profile/schema changes, branding service, multiple-company abstraction or global character replacement.",
      "Retain synthetic-person identifiers and frozen historical evidence; do not update production company by seed/migration/raw table write."],
     [qualification([[5, 7], [17, 25]], ["COMPANY34", "CURRENT_RULES"], "Legacy legal-entity wording and historical worktree/commit instructions are not authorization to restore entity isolation or mutate data. No entire branding plan supersession proven.")]),
    (P10, [[1, 28]], "Eight notice lifecycle defects: revision identity, effective approval, trash/action/object gates and server paging",
     ["Logical aggregate/current revision/trashed facts apply to every command; ordinary and governance reads share effective status.",
      "Repeat publish returns existing projection, never deletes/recreates audience snapshot/notification/ack/reminder payload.",
      "Workflow remains authoritative through NoticeApprovalPort; no state-machine mutation or schema expansion.",
      "Separate action capability/object scope; filter/page on server and preserve revision-bound history."],
     [qualification([[15, 23]], ["NOTICE44", "CURRENT_RULES"], "Retain exact notice constraints and update contracts with real shape changes, but this review runs none of the source commands; no full-source/runtime closure is claimed.")]),
    (P11, [[1, 45]], "Chinese first-install presets, explicit account provisioning and per-business readiness",
     ["Installer invokes module presets; catalog/page/action/capability ownership stays compiled and one authorization path.",
      "One installation administrator, independently provisioned ordinary operator/approver accounts, account and employee separated.",
      "Business enabledness/readiness is distinct from permission and infrastructure; preserve state machines, money, facts and existing history.",
      "Old SQLite FAIL/PASS and contract exit0 are scoped historical observations; Compose/image/browser closure was NOT RUN."],
     [qualification([[44, 44]], ["WORKFLOW46", "SCOPE49"], "The proposed new HR_APPROVER direction is narrowed by later explicit assigned-case authorization for existing qualified roles; do not add a role or recreate binding-anchor authoring from this old proposal."),
      qualification([[27, 27]], ["IAM43"], "IAM half-open validity is strict UTC date precision, not a generic timestamp interval.")]),
    (P12, [[1, 25]], "Single-company Docker production bootstrap, versioned reference SQL and separate controlled training installation",
     ["hrms installer orchestrates owning modules; normal db:seed remains no-op; current catalog/roles and explicit IAM provisioning only.",
      "Preserve management actor/employee separation, closed self-service, optional existing MFA and immutable payroll/rule/time history.",
      "Production legal/payroll parameters are approved inputs; real names and credentials are controlled onsite, not repository evidence.",
      "Reference SQL/version/image validation is a separate isolated operational task, not a web-import cross-writer allowance."],
     [qualification([[13, 13]], ["WORKFLOW46", "SCOPE49"], "The source explicitly contrasts earlier HR_APPROVER proposal with HR_ADMIN assigned tasks; current49 further makes qualifying dynamic CASE declarations role-owned, not HR-name-only."),
      qualification([[20, 20]], ["IAM43"], "UTC half-open IAM dates stay distinct from company business dates and precise UTC timestamp TTLs.")]),
    (P13, [[1, 40]], "Twenty-four admin audit defects across actor/scope/approval/time/export/async execution",
     ["Fix existing owner/consumer chains; new durable records limited to Time execution and Payroll closed-export artifacts, no generic evidence platform.",
      "Actor/session and explicit employee subject retained; no implicit IAM, employee portal, forced MFA or tenant plane.",
      "Current authorizer and compiled catalog; independently evaluate page/menu/UI/capability/object/field, preserve financial states/history.",
      "IAM validity uses UTC calendar dates/exclusive end; company date only for owning business policy.",
      "Prior Coding approval does not authorize current shared DB migration/account mutation/deploy/commit; historical tests cannot be reused as this candidate PASS."],
     [qualification([[28, 28]], ["ADMIN24", "ROLE42", "WORKFLOW46"], "No role-name shortcut; specific owning Workflow actual/represented self-approval guard remains, while cumulative SoD acknowledgement is not an all-user hard409.")]),
    (P14, [[1, 25]], "Many-to-many role grant union and one frontend permission projection refresh",
     ["Effective roles union into authority bindings and page/action/UI permissions; never last-role-wins or syncRoles replacement of security semantics.",
      "Single frontend projection/store, full-replacement expected_version role writes, auth_version and old-session revocation preserved.",
      "Permission-load failures visibly error/auth-expire instead of silently becoming no-permission; no new library/evaluator/migration."],
     [qualification([[17, 17]], ["CURRENT_RULES", "ACTOR40"], "Old preproduction data-rebuild latitude is not current permission to erase accounts, employment, audit or authority/payroll history; retain union/refresh requirements and reject blanket reset.")]),
    (P15, [[1, 28]], "Visually hide repeated business h1 while keeping accessible title and existing page furniture",
     ["Use existing visually-hidden class, retain h1 DOM/accessibility and descriptions/actions/back/error/empty/Forbidden semantics.",
      "No display:none/visibility:hidden, deletion of title data, change to login/error-page headings, routing/breadcrumb/tabs/document.title/API/permissions.",
      "Current UI guideline receives this narrow presentation change; historical plans/evidence are not rewritten."],
     [qualification([[27, 27]], ["UI05"], "Explicit visible-title supersession is presentation-only and does not remove accessible h1 or any business/authorization requirement.")]),
    (P16, [[1, 28]], "Page UI permission create-zero-action and authoritative refresh consistency",
     ["Create rejects zero/nonempty-operation intent in dialog and parent; GET node snapshot confirms persisted target before success/close.",
      "Existing full-snapshot PUT omission removes/retires; edit may intentionally remove last action using existing preview/retirement.",
      "No backend/OpenAPI/schema/evaluator/role-write change; published whitelist/independent grants and prior h1 change remain."],
     [qualification([[23, 26]], ["CURRENT_RULES", "UI05"], "A successful dialog is not backend capability authority; keep create versus edit semantics exact and no automatic sibling/parent grants.")]),
    (P17, [[1, 28]], "Stable shell error-boundary root, real breadcrumb ancestors and in-place keepalive tab UI repair",
     ["Single AppShell/tab store/route registry/permission guard, stable element root at page error boundary.",
      "Only real authorized parent links; tab/breadcrumb never grants page/action/object access.",
      "Retain query no-remount, detail-id cache identity, close/refresh and session/permission cleanup; no local authorization persistence.",
      "Element Plus/shared tokens only; no backend contracts/permissions/business-state change."],
     [qualification([[20, 20]], ["LATE15", "UI05"], "Retained h1 means DOM/accessibility, not a requirement for current visible duplicate title; do not delete h1 when hiding topbar brand.")]),
    (P18, [[1, 28]], "Controlled-route breadcrumbs and shell-owned cross-page keepalive tabs",
     ["One derived registry model/tab store/cache, key by route identity plus detail parameters; query changes do not duplicate/remount.",
      "Cached pages still pass pageAccessGuard; page/menu/UI/action/object/field independent, no SELF/tenant/forced-MFA scope.",
      "Session expiry/logout/permission refresh evict tabs/cache; page-internal business tabs remain same object/task/scope."],
     [qualification([[23, 23]], ["LATE15", "UI05"], "The old visible breadcrumb-title-description rationale is explicitly superseded for visual h1 by current05/late15; preserve one accessible heading and route authority.")]),
    (P19, [[1, 30]], "Exact unchanged historical role binding retention, ceiling coverage batching and HTTP query budget",
     ["Only exact unchanged bindings bypass a new-grant ceiling recheck; additions/changes must fit current caller ceiling.",
      "Request-local batched actor/binding/role-source/anchor facts retain same single-grant semantics, one role writer/evaluator/compiled whitelist.",
      "Strict UTC calendar dates/exclusive valid_to; do not shorten historical bindings, rewrite data or widen wildcard.",
      "Source explicitly leaves <=15 total HTTP budget versus13 middleware+4 list query conflict pending adjustment; real-stack benchmark/browser NOT RUN."],
     [qualification([[15, 15]], ["CURRENT_RULES"], "Historical gate PASS does not resolve the unapproved query-budget adjustment or prove current R26 performance; do not invent a relaxed threshold."),
      qualification([[21, 24]], ["ROLE42", "SCOPE49", "IAM43"], "Current role-scope and date contracts govern; no binding-level anchor side path or SYSTEM wildcard inferred.")]),
    (P20, [[1, 30]], "Append-only employee archive intervals and aligned historical staffing/read models",
     ["Archive opens a business-date interval, restore closes it; never erases old archive periods. Current archived flag remains a write/UI projection.",
      "One shared notArchivedOn predicate aligns employee list/export, staffing/occupancy/incumbents/reporting/snapshot at same company as_of.",
      "Forward-only migration only; no API/capability/page/UI projection expansion or unrelated refactor."],
     [qualification([[13, 14]], ["CURRENT_RULES", "ACTOR40"], "Old demo-rebuild/schema permission does not authorize current DB reset, migration or history deletion; no source command is run."),
      qualification([[18, 18]], ["IAM43"], "These People archive intervals remain company business dates; IAM UTC-date exception does not convert them to UTC business days.")]),
    (P21, [[1, 30]], "SoD pending-confirmation toast handling in user-role full-replacement drawer",
     ["Pending cumulative risk responds422 VALIDATION_FAILED/SOD_RISK_NOT_ACKNOWLEDGED with zero writes, existing confirmation not duplicate failure Toast.",
      "Cancel preserves draft/no resend; explicit confirmation changes only acknowledgement and retries once with same target/draft/version/idempotency key.",
      "Other errors remain visible; no automatic acknowledgement or global suppression, role-member screen/evaluator/backend/date/version/audit/session unchanged.",
      "Server session supplies actor; current effective permission set computes cumulative risks, not a client assertion about one added role."],
     [qualification([[12, 24]], ["ADMIN24", "ROLE42", "WORKFLOW46", "SCOPE49"], "Do not reinterpret acknowledgement as universal hard409 or bypass specific owning-object guards. Modern scope is role-owned/read-only on assignment; source's legacy drawer description does not restore binding-anchor editing.")]),
    (P22, [[1, 30]], "054cf audit Step1-32 core plus individually approved PA008 Q1-10 and separately blocked Q12",
     ["Owner/consumer boundaries, one IAM/evaluator/catalog, no COMPANY/SELF/wildcard shortcut or historical rewrite.",
      "Conditional policy/algorithm/data compensation has explicit plan adjustment; current actor is server session and employee subject explicit, import/checklist creates no IAM.",
      "Q1-10 focused SQLite/queue fake closure does not prove real MySQL/concurrency/Redis/worker; Q12 remains read-only preflight and absent fixture/authority/session/download inputs.",
      "No build/start/seed/migration/auth-write/download/business call was authorized by Q12; preserve current report/evidence/worktree and no stage/commit/deploy."],
     [qualification([[5, 17]], ["CURRENT_RULES"], "Keep exact approved nonreal policy targets versus blocked real environment separate; no blanket closure or R26 case PASS from focused historical results.")]),
    (P23, [[1, 30]], "BUG142-146 and historical108/116/138 identity-link purpose, source-aware ledger and safe effect reasons",
     ["People identity and Workflow approver links have explicit purposes; Lifecycle ledger append is nullable/source-aware without destroying compensation history.",
      "Safe effect failure normalizer and reason propagation use existing Case ports; one writer/forward migration/contracts move together.",
      "Payroll statutory demo data explicitly synthetic and production fails closed without approved legal parameters; no money algorithm/state-machine change."],
     [qualification([[17, 17]], ["WORKFLOW46", "ADMIN24", "ROLE42"], "Specific current owning Workflow guard forbids actual/represented self-approval including admin/delegate; do not infer that every cumulative SoD risk is hard409 or apply a username/CLI exception."),
      qualification([[19, 19]], ["IAM43"], "General company clock applies to business facts, not IAM binding/date eligibility precision.")]),
    (P24, [[1, 30]], "BUG148-159 plus124 scope/generation, owner references, durable concurrency and Payroll reopen",
     ["Capability/anchor employment range and current binding generation use the existing authorizer/TimeActor contracts; no second evaluator or actor-employment default.",
      "Database uniqueness+transaction+stable conflicts for concurrency, no deleted history or widened COMPANY/wildcard shortcut.",
      "Reopen reads IAM/SoD under lock, but current immutable approved/closed execution history and legitimate correction path remain.",
      "D1-D4 decisions were explicit pre-coding gates; source NOT STARTED is not a current runtime failure; real MySQL/worker/browser closure remains distinct."],
     [qualification([[7, 7], [27, 28]], ["PAYROLL39", "IAM43", "WORKFLOW46"], "APPROVED original never reopens in place; strict IAM UTC dates/live authority remain distinct from payroll/company periods and owning-object guards."),
      qualification([[15, 17]], ["LATE25"], "Later source explicitly lists these bug implementation claims; do not treat old planning status as exclusion or current PASS, and do not infer every decision/real-evidence prerequisite fulfilled.")]),
    (P25, [[1, 30]], "Full-audit status triage separating historical fail, code-fixed regression and live deployment/API acceptance gaps",
     ["Recheck current source and authoritative latest section, not old deployment; no repeated fixing of documentary already-fixed items.",
      "Owner contracts, existing notice scheduler/queue, one authorizer and no COMPANY fallback; explicit record IDs never bypass object checks.",
      "Current-four-P1 code/affected-gate/image/readiness claims remain distinct from real API/session NOT RUN and catalog publication BLOCKED for narrowing.",
      "Do not force security-reducing catalog publication, rewrite old evidence or convert frontend gate failure/focused tests into R26 results."],
     [qualification([[13, 30]], ["CURRENT_RULES", "LATE5", "LATE6"], "Filename date/checkbox/IMPLEMENTED/deployed/readiness labels are not blanket precedence or R26 runtime evidence; exact later17 scope and remaining live-loop requirements stay separate.")]),
]

assert len(notes) == 25 and len({item[0] for item in notes}) == 25


def observed_count(ranges: list[list[int]]) -> int:
    return len({line for start, end in ranges for line in range(start, end + 1)})


records = []
for path, ranges, scope, constraints, qualifiers in notes:
    checked = ref(path, ranges, "Personally displayed and read targeted ranges only")
    for qualifier in qualifiers:
        assert all(key in refs for key in qualifier["current_source_ref_ids"])
        assert all(any(a <= start <= end <= b for a, b in ranges)
                   for start, end in qualifier["source_clause_ranges"]), (path, qualifier)
    records.append({
        "path": path, "sha256": checked["sha256"], "line_count": checked["line_count"],
        "observed_line_ranges": ranges, "observed_unique_line_count": observed_count(ranges),
        "reviewer": "data-business-inventory", "review_mode": "TARGETED_SEMANTIC_DISPOSITION_ONLY",
        "source_scope": scope, "key_constraint_ranges": ranges,
        "current_constraints_retained": constraints,
        "supersession_and_qualification": qualifiers,
        "whole_plan_supersession": "NONE_PROVEN_DO_NOT_EXCLUDE_BY_DATE_STATUS_OR_CHECKBOX",
        "safe_execution_boundary": "R26_STATIC_REVIEW_ONLY_NO_PLAN_COMMANDS_APP_TESTS_GATES_DB_BROWSER_MIGRATION_AUTHORITY_CHANGE_DEPLOY_COMMIT",
        "disposition": "TARGETED_COMPLETE_BUT_NOT_FULL",
        "full_semantic_observed": False, "raw_full_observed": False,
        "unread_source_line_count_for_full_review": checked["line_count"] - observed_count(ranges),
        "runtime_test_status": "NOT_TESTED", "compliance_status": "UNVERIFIED",
        "runtime_results_inferred_from_source": False,
    })

artifact = {
    "run_id": manifest["run_id"], "baseline": manifest["runtime_meta_reported_by_lead"],
    "worktree_head": manifest["worktree_head"], "reviewer": "data-business-inventory",
    "generated_at_utc": datetime.now(timezone.utc).isoformat(),
    "status": "COMPLETE_TARGETED_DISPOSITION_ONLY_NOT_FULL_SOURCE_CLOSURE",
    "scope": "Exact25 late non-versioned followups; not the separate versioned V24-V27 plan set",
    "full_review_policy": "Bytes/SHA/line counts, file dates, checkboxes, old implementation labels or gate results never promote a file to FULL or a case to PASS",
    "precedence_policy": "Use exact approved amendments/current owning contracts for narrow clauses; keep unrelated constraints. Do not wholesale exclude a plan by its filename date or status.",
    "common_execution_boundary": "Only this evidence helper and exact lead-authorized new docs JSON. No historical source overwrite; no application/business/permission/migration/main-report modification; no app tests/gates/DB/HTTP/browser/plan commands/commit/deploy.",
    "current_source_refs": refs, "files": records,
    "summary": {"exact_source_count": 25, "targeted_disposition_complete_count": 25,
                "pending_targeted_disposition_count": 0,
                "targeted_observed_unique_lines": sum(r["observed_unique_line_count"] for r in records),
                "total_source_lines": sum(r["line_count"] for r in records),
                "full_semantic_sources_added": 0, "raw_full_sources_added": 0,
                "source_denominator_change": 0, "business_cases_added": 0,
                "runtime_cases_executed": 0, "PASS": 0, "FAIL": 0},
    "denominator_boundaries": {"existing_case_count_unchanged": 2037,
                               "global_backend_api_count_unchanged": 650,
                               "primary_business_api_count_unchanged": 453,
                               "separate_role_only_cases_do_not_expand_sources": True,
                               "root_engagement_two_question_outcomes_not_reclassified": True},
    "runtime_test_status": "NOT_TESTED", "compliance_status": "UNVERIFIED",
}
serialized = json.dumps(artifact, ensure_ascii=False, indent=2) + "\n"
assert "{{" not in serialized and "}}" not in serialized
assert "Bearer " not in serialized and "BEGIN PRIVATE KEY" not in serialized
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(serialized, encoding="utf-8")
print(json.dumps({"out": str(OUT.relative_to(ROOT)), "sha256": hashlib.sha256(OUT.read_bytes()).hexdigest(),
                  "summary": artifact["summary"]}, ensure_ascii=False))
