"""Build/check the explicitly assigned R26 People source evidence, never business code."""
import collections
import datetime
import hashlib
import json
import pathlib
import sys

sys.stdout.reconfigure(encoding='utf-8')
ROOT = pathlib.Path.cwd()
BASE = ROOT / 'docs/testing/evidence/R26_20261225_feeb236f/inventory/backend'
OUT = BASE / 'people-semantic.json'
P = 'backend/app/Modules/People/'
REVIEWER = 'backend-inventory/payroll-talent-semantic'
manual = {}


def reviewed(path, expected_lines, note):
    assert path not in manual, path
    manual[path] = (expected_lines, note)


reviewed(P + 'Authorization/EloquentEmploymentManagerDirectory.php', 60, 'Complete 60 lines presented. Effective primary subject Assignment and effective manager Assignment are selected at the explicit business date; manager routing users come from effective IDENTITY or WORKFLOW_APPROVER links, distinct and sorted. Missing assignment/manager yields no user. This is routing evidence, not a separate grant or IAM writer.')
reviewed(P + 'Authorization/EloquentEmploymentScopeDirectory.php', 47, 'Complete 47 lines presented. Uses the single shared Authorizer. COMPANY allow deliberately returns null (unrestricted), no permits returns [], and constrained own Employment IDs are positive/unique. QueryException defaults to []; callers must preserve the null-versus-empty distinction.')
reviewed(P + 'Authorization/EloquentPersonEmploymentDirectory.php', 127, 'Complete 127 lines presented in 100-line chunks. IDENTITY-purpose user links and manager/org lookups are business-date filtered. findEmployment95-125 has no as-of argument and its selected Assignment/latest identity link have no date predicate; returns validity bounds for the Shared caller to evaluate. Do not infer a defect before the Shared contract/caller is examined. Own People reads only, no account creation.')
reviewed(P + 'Contracts/ApproverEmploymentDirectory.php', 18, 'Complete 18 lines. Declared Workflow eligibility port intentionally includes WORKFLOW_APPROVER employment evidence, distinct from identity-purpose links; explicit user/businessDate and identifier-only results. Declaration does not prove the adapter or Workflow execution.')
reviewed(P + 'Contracts/AssignmentDirectory.php', 20, 'Complete 20 lines. Read-only position-incumbent, secondment and persisted-assignment lookup seam; explicit position/date or assignment ID and People-owned occupant DTO. Optional dates require caller/adapter proof, not inferred current-date semantics.')
reviewed(P + 'Contracts/AssignmentOccupant.php', 25, 'Complete 25 lines. Readonly People-owned assignment projection carries explicit employment/org/position/type/primary and validity bounds; no cross-module model object, amount, mutation or identity creation.')
reviewed(P + 'Contracts/ContractAccess.php', 97, 'Complete 97 lines. Concrete contract delegates to employment visibility and denies with NotFoundOrForbidden. Positive employment guard, explicit/default company business date; first Employment query then effective-dated Assignment query constrained by the same Authorizer. Unsupported/query-error shapes fail closed; no capability-only success fallback. Legacy SELF/MANAGED support is inventoried, never restored.')
reviewed(P + 'Contracts/ContractFieldPolicy.php', 254, 'Complete 254 lines in 100-line chunks. People-owned P0/P1/P2 map, terms_summary and agreed_salary_cents P2. Production missing effective profile denies; P2 fallback is testing-only. Known higher-profile fields omitted (hidden terms replaced null), unknown keys retained; nested changes and snapshot before/after projected. Names-only sensitive audit. 205-252 manually computes covering binding scopes/max profile from PrincipalAuthorityReader and dated own employment facts; potential Law20/design precision needs parent compiled-IAM/caller counterproof, not an asserted runtime bypass.')
reviewed(P + 'Contracts/DepartmentMembershipPort.php', 25, 'Complete 25 lines. Organization asks People to append an effective-dated department move/remove; explicit target department, employment, date and actor, remove never destructive delete. Transaction and half-open implementation are parent People adapter evidence, not proven by the interface.')
reviewed(P + 'Contracts/DepartmentStaffingDirectory.php', 23, 'Complete 23 lines. Read-only distinct active headcount and effective assignment-members seam; Organization consumes own People facts through identifiers, not People tables.')
reviewed(P + 'Contracts/EmployeeChangeApprovalPort.php', 35, 'Complete 35 lines. Narrow People-to-Workflow open/find port with explicit authenticated actor, employee subject, change request, reason and business date. Frozen returned case facts; no Workflow model/table dependency or second approval writer is declared.')
reviewed(P + 'Contracts/EmployeeProfileVersionWriter.php', 31, 'Complete 31 lines. Approved-change writer exposes only revise and public approved-request projection, not draft/approval operations. Declares append-and-retire version semantics; actual lock/version/approval implementation belongs to parent People services.')
reviewed(P + 'Contracts/EmploymentArchiveDirectory.php', 36, 'Complete 36 lines. Declares append-only archived intervals, idempotent open, close false if none, and historical company-date observation. resetDerivedFacts is explicitly demo-reseed destructive derived-fact reset; it is not an authorized management test/cleanup operation and was not called.')
reviewed(P + 'Contracts/EmploymentAssignmentSnapshot.php', 20, 'Complete 20 lines. Readonly effective assignment snapshot with explicit employment/org/position/manager assignment/type/primary and validity bounds; no table write or implicit management subject.')
reviewed(P + 'Contracts/EmploymentContractView.php', 135, 'Complete 135 lines in 100-line chunks. Pure stored-row/date display projection, rounded integer days_to_expiry, no synthesis or writes. Actual public row41-64 includes terms_summary but no agreed_salary_cents/currency/source_terms_version. DRAFT/PENDING_EFFECTIVE/TERMINATED/RENEWED/ARCHIVED survive date display; unknown status maps UNKNOWN; only ACTIVE/EXPIRING can display expired. Contract expiry uses explicit date, configured window and strict end-before-asOf for isExpired.')
reviewed(P + 'Contracts/EmploymentHistoryLock.php', 15, 'Complete 15 lines. Transaction-scoped owning Employment anchor must precede contract/terms/history row locks and serialize even the first append; interface declaration only, no lock execution or database proof.')
reviewed(P + 'Contracts/EmploymentLifecycleDirectory.php', 54, 'Complete 54 lines. Lifecycle read seam declares half-open employment/assignment/terms dates, explicit overlap/employee-no/manager validation, version and as-of snapshots, linked user identifiers. Optional knownAt remains caller/adapter precision; no ownership breach in this declaration.')
reviewed(P + 'Contracts/EmploymentLifecycleSnapshot.php', 21, 'Complete 21 lines. Readonly lifecycle employment identity, type/status and effective/hire/termination/seniority dates; no IAM account object or monetary amount.')
reviewed(P + 'Contracts/EmploymentScopeDirectory.php', 21, 'Complete 21 lines. Explicit Principal/capability/businessDate read port with null company-wide versus [] deny-all semantics; other modules must not replace it with direct People-model constraints.')
reviewed(P + 'Contracts/EmploymentSnapshot.php', 28, 'Complete 28 lines. Readonly point-in-time employment identifiers and optional assignment/manager/name/type/validFrom/archive facts for IAM/Time/Payroll; no foreign model or mutation. Optional fields do not prove adapter freshness.')
reviewed(P + 'Contracts/EmploymentTermsDirectory.php', 14, 'Complete 14 lines. Narrow explicit employment/date Payroll-facing salary-terms read seam; frozen PeopleDirectory contract remains separate. No amount conversion or write in this interface.')
reviewed(P + 'Contracts/EmploymentTermsSnapshot.php', 34, 'Complete 34 lines. Immutable version/effective-range terms snapshot; baseSalaryMinor is nullable integer minor units with explicit currency (Payroll may name it cents), no money float. Carries schedule, notices/confidentiality/noncompete/signedAt; no foreign table access.')
reviewed(P + 'Contracts/NoticeAudienceDirectory.php', 30, 'Complete 30 lines. Engagement audience routing resolves employment/user/org identifiers at explicit date; no People model import by consumer or payload containing wages/identity numbers. Actual authorization and delivery are owning adapters.')
reviewed(P + 'Contracts/OnboardingContractDraftWriter.php', 27, 'Complete 27 lines. Explicit employee/case/no/type/hire date/frozen terms/actor port declares initial DRAFT contract and immutable CREATION version in the same employment-write transaction; no independent approval or account creation is exposed.')
reviewed(P + 'Contracts/OnboardingDraftStore.php', 52, 'Complete 52 lines. People-owned encrypted pending PII reservation/reuse keyed by employee/idempotency key; Workflow receives draft ID, not person payload. Case attachment, retained encrypted/idempotency history on release, already-authorized display names and approved-effect decryption/consume seams. Declaration is not adapter encryption or rollback runtime evidence.')
reviewed(P + 'Contracts/OrgAssignmentImpactDirectory.php', 18, 'Complete 18 lines. Organization preview consumes own People impact counts through an Organization contract DTO and explicit date; no cross-module table read/write.')
reviewed(P + 'Contracts/PeopleDirectory.php', 42, 'Complete 42 lines. Frozen identifier/as-of employment/managed/archive read seam. Employee import profile projection explicitly excludes identity numbers, includes decrypted owning-model mobile for the writer seam; handler must sanitize persisted previews. Some undated methods deliberately need caller precision; declaration is not SELF restoration.')
reviewed(P + 'Contracts/PeopleEmploymentWriter.php', 45, 'Complete 45 lines. Owning People lifecycle writes are declared inside the caller transaction only: person/employment/assignment/terms/document appends and effective ends. Explicit user-link method is separate from employee creation and does not provision an IAM account. Nullable actor does not prove a management caller defaults to employee.')
reviewed(P + 'Contracts/PeopleWorkspaceDirectory.php', 15, 'Complete 15 lines. Legacy authenticated-own-profile read seam is described as non-enumerating; trusted IAM caller derives its employment argument. No new endpoint, SELF business grant or portal is recommended.')
reviewed(P + 'Contracts/PeopleWorkspaceProfile.php', 33, 'Complete 33 lines. Readonly legacy workspace projection of name/no/job/org/manager/contact and effective terms identifiers/dates; absent wages, bank/identity numbers and writes. Existing code is inventoried, not restored as business SELF.')
reviewed(P + 'Contracts/PositionOccupancyDirectory.php', 18, 'Complete 18 lines. Read-only active incumbent counts for explicit position list/date, People facts behind an owning Contract; no cross-module model/table access in the interface.')
reviewed(P + 'Contracts/WorkforceIntegrityDirectory.php', 30, 'Complete 30 lines. Read-only overlapping primary assignments and assignment-beyond-terminated diagnostics keep SQL in People and expose identifiers only. Declares an architecture seam, not evidence that the Lifecycle command ran or every caller complies.')
reviewed(P + 'Contracts/WorkforceReportingDirectory.php', 24, 'Complete 24 lines. Declares one employment per requested date, primary-then-lowest valid assignment and visibility of valid non-ACTIVE statuses. Comment14-15 claims current archived exclusion rather than historical intervals, contrasting EmploymentArchiveDirectory; actual Reporting adapter is parent-owned and this comment mismatch is not a runtime finding.')
reviewed(P + 'Contracts/WorkforceReportingRow.php', 24, 'Complete 24 lines. Readonly reporting-safe identifiers/display labels/status/dates/org labels; identity/bank/compensation deliberately absent. No mutation, compensation conversion or own scheduler.')
reviewed(P + 'Imports/ContractImportHandler.php', 669, 'Complete 669 lines in unpruned 100-line chunks. Type contracts/v1, people.contract.import, stable contract_no; create validates fixed-term/end>start, re-resolves existing nonarchived employment and duplicates/periods at commit, writes through own EmploymentContractService open ACTIVE with server actor/job source. Inclusive contract-period overlap is distinct from assignment half-open dates. Update resolves stable contract ID, DRAFT-only including no-op recheck, end_date/terms_summary intents only, immutable template facts unchanged or rejected; owner amendDraft lock/validation maps stable row reasons. Preview zero business writes; update existingSummary exposes raw P2 terms and depends on generic job projection. Source-order commit and case-insensitive batch duplicates; immutable versions owned by parent service, no IAM, MigrationTarget/raw cross-module DB/shell/server-path writes.')
reviewed(P + 'Imports/EmployeeImportHandler.php', 559, 'Complete 559 lines in unpruned 100-line chunks. Type employees/v1, people.employee.import, stable employee_no; create explicit dated org/position lookup, positive integer salary/currency pair or both absent, duplicate employment/person email checks. Commit reserves encrypted People draft and submits canonical Lifecycle onboarding with authenticated actor, draft ID and frozen terms; returns onboarding_case, not an immediate employee or IAM account. Update only legal_name/email/mobile via PersonService, name cannot clear/email validates, contact preview has only presence/intent descriptors. Four identity create fields may repeat current values; work_location/salary_minor/currency are absent from currentCreateOnlyValues and any nonblank value rejects. Captured person_id lacks handler correspondence recheck at commit: parent model/owner invariants must be examined before a defect claim. Same job/no idempotency seam, update duplicate keys mark both rows, source-order commit. No business writes in normalize/classify, cross-module tables, shell or server paths.')

sources = sorted(p for area in ('Authorization', 'Contracts', 'Imports') for p in (ROOT / P / area).glob('*.php'))
assert len(sources) == 36, len(sources)
assert {p.relative_to(ROOT).as_posix() for p in sources} == set(manual), 'Assigned scope or manual source register drifted'
files = []
for source in sources:
    path = source.relative_to(ROOT).as_posix()
    raw = source.read_bytes()
    count = len(raw.decode('utf-8').splitlines())
    expected, note = manual[path]
    assert count == expected, (path, count, expected)
    files.append({'path': path, 'sha256': hashlib.sha256(raw).hexdigest(), 'normalized_sha256': hashlib.sha256(raw.replace(b'\r\n', b'\n')).hexdigest(), 'line_count': count, 'read_mode': 'FULL_SEMANTIC', 'semantic_reviewer': REVIEWER, 'review_notes': note, 'covered_lines': [{'from': 1, 'to': count}], 'remaining_lines': [], 'review_basis': 'Explicit manual decision after complete unpruned source presentation in <=100-line chunks; hashes/line counts are metadata, not semantic inference.'})
file_map = {row['path']: row for row in files}
assert sum(row['line_count'] for row in files) == 2726
ops = json.loads((BASE / 'operations-global-ids.json').read_text(encoding='utf-8'))
op_map = {row['id']: row for row in ops}
assert len(op_map) == len(ops)


def api(method, route):
    found = [row['id'] for row in ops if row['method'] == method and row['route'] == route]
    assert len(found) == 1, (method, route, found)
    return found[0]


def operation(ident):
    row = op_map[ident]
    source = 'backend/app/' + row['action'].split('@')[0].split(chr(92), 1)[1].replace(chr(92), '/') + '.php'
    return {'id': ident, 'method': row['method'], 'path': row['route'], 'action': row['action'], 'controller_source': source, 'controller_read_mode': 'NOT_IN_ASSIGNED_PEOPLE_EXTENSION_SCOPE_PARENT_OWNED', 'execution_status': 'NOT_TESTED', 'link_scope': 'Canonical registered link only; People core/Lifecycle/Platform controller semantics are parent-owned, not personal FULL coverage.'}


def ref(name, first, last):
    row = file_map[P + name]
    assert 1 <= first <= last <= row['line_count'], (name, first, last)
    return {'path': row['path'], 'from': first, 'to': last, 'source_sha256': row['sha256'], 'source_read_mode': row['read_mode'], 'line_range_semantically_covered': True, 'personally_semantically_reviewed_by_reporter': True, 'semantic_coverage_reviewer': REVIEWER}


import_ids = [row['id'] for row in ops if row['method'] != 'HEAD' and row['action'].split(chr(92))[-1].split('@')[0] == 'ImportController']
assert len(import_ids) == 10
contract_reads = [api('GET', route) for route in ('/v1/employment-contracts/{id}/amendments', '/v1/employments/contracts', '/v1/employments/contracts/expiring', '/v1/employments/{employmentId}/contract-versions', '/v1/employments/{employmentId}/contracts', '/v1/employments/{employmentId}/contracts/{id}')]
employee_reads = [api('GET', route) for route in ('/v1/employees', '/v1/employees/{employment_id}', '/v1/employments/{employment_id}/timeline')]
activation = api('POST', '/v1/employment-contracts/{id}/activate')
upload = api('POST', '/v1/imports/jobs')
validate = api('POST', '/v1/imports/jobs/{id}/validate')
commit = api('POST', '/v1/imports/jobs/{id}/commit')
retry = api('POST', '/v1/imports/jobs/{id}/retry-failed')
job_list = api('GET', '/v1/imports/jobs')
job_show = api('GET', '/v1/imports/jobs/{id}')
errors = api('GET', '/v1/imports/jobs/{id}/errors')
error_csv = api('GET', '/v1/imports/jobs/{id}/errors.csv')
types = api('GET', '/v1/imports/types')
template = api('GET', '/v1/imports/types/{type}/template')
create_plan = [types, template, upload, job_list, validate, job_show, commit, job_show]
validate_plan = [types, template, upload, job_list, validate, job_show, errors, error_csv]
flows = []


def flow(number, name, ids, refs, transitions, auth, invariants, transactions, downstream):
    ident = f'R26-PPLX-FLOW-{number:02}'
    row = {'id': ident, 'module': 'People', 'name': name, 'api_ids': ids, 'api_operations': [operation(ident) for ident in ids], 'source_refs': refs, 'execution_status': 'NOT_TESTED', 'semantic_coverage': 'Only the assigned Authorization/Contracts/two handlers are personally FULL; declarations do not establish adapter/runtime closure.', 'state_transitions': transitions, 'authorization': auth, 'immutability_rules': invariants, 'transaction_boundaries': transactions, 'linked_reads_and_downstream': downstream, 'async_and_side_effects': ['No own schedule, queue job, retry worker or transport is declared in this 36-file extension. Generic Import/Lifecycle/Workflow orchestration remains parent evidence.'], 'expected_http_and_reasons': ['Use canonical OpenAPI HTTP/envelope for selected APIs. Handler ImportRowException codes describe row errors, not an invented whole-job 201/422 or job status. No actual response is recorded.']}
    flows.append(row)
    return row


scope_flow = flow(1, 'Contract object scope, field projection and dated read contracts', contract_reads, [ref('Contracts/ContractAccess.php', 15, 97), ref('Contracts/ContractFieldPolicy.php', 19, 254), ref('Contracts/EmploymentContractView.php', 25, 135), ref('Authorization/EloquentEmploymentScopeDirectory.php', 21, 47), ref('Authorization/EloquentPersonEmploymentDirectory.php', 21, 127)], ['Read projection never synthesizes an employee/contract/version.', 'Display status preserves terminal/draft states; operational expiry is based on explicit business date.'], ['Single Authorizer object constraints; null unrestricted differs from [] deny-all.', 'Known contract fields are profile projected and visible sensitive field names audited; production missing profile denies. Legacy SELF matching is not a grant to restore.', 'Parent must disposition manual binding/profile matcher under compiled IAM design before a Law20 finding.'], ['Stored contract/version history is unchanged by DTO projection.', 'Unknown projected keys are retained; actual public view does not include agreed salary and snapshot shape needs parent evidence.'], ['Readers may emit names-only sensitive audit; do not assert all GETs have zero audit writes.', 'Query-error/unsupported-shape handling must not broaden object visibility.'], ['Canonical contract list/detail/version/amendment GETs select existing R26 subject/contract IDs; foreign-scope IDs only come from an independent permitted COMPANY actor.'])
employee_flow = flow(2, 'Versioned employee import to encrypted onboarding case or profile-only update', import_ids + employee_reads, [ref('Imports/EmployeeImportHandler.php', 21, 192), ref('Imports/EmployeeImportHandler.php', 194, 299), ref('Imports/EmployeeImportHandler.php', 312, 559), ref('Contracts/OnboardingDraftStore.php', 7, 52), ref('Contracts/PeopleDirectory.php', 13, 42)], ['Create preview -> generic validated rows -> commit returns onboarding_case; only approved owning effect later creates employee.', 'Update changes Person name/email/mobile only; no employment/org/terms/compensation transition is an import target.'], ['Independent server-issued management actor, generic job capability AND current people.employee.import; own job or explicitly authorized foreign job, never a GET domain-gate bypass.', 'Explicit employee_no and dated Organization identifiers, not the actor employment. No IAM provisioning/session/SELF restoration.'], ['PII draft stays encrypted in People and Workflow receives only draft ID; contact previews contain no raw email/mobile.', 'Salary integer minor units plus three-letter currency are paired or both absent; no money float.', 'Employee identity/assignment/terms fields cannot be changed by update import; current-value repeat has the documented implementation limits.'], ['Handler itself declares no transaction. Platform per-row executor, People draft and Lifecycle transactions/rollback require parent evidence.', 'Do not assume all-job rollback: successful independent rows may persist if generic import defines partial commit.'], ['Rediscover uploaded job ID through permitted GET list before validate/commit; post-commit GET job yields row entity_type/id, then the execution owner selects canonical Lifecycle case read.', 'Before approval employees GET must not be treated as immediate creation; downstream effect is not auto-approved by this reviewer.'])
contract_flow = flow(3, 'Versioned contract import create and DRAFT-only amendment', import_ids + contract_reads + [activation], [ref('Imports/ContractImportHandler.php', 22, 235), ref('Imports/ContractImportHandler.php', 238, 434), ref('Imports/ContractImportHandler.php', 443, 669), ref('Contracts/EmploymentHistoryLock.php', 7, 15), ref('Contracts/OnboardingContractDraftWriter.php', 7, 27)], ['Create writes an ACTIVE contract through owning EmploymentContractService; update only an existing DRAFT through owning amendDraft.', 'Stable contract_no plus captured contract_id is re-resolved; DRAFT recheck covers no-op rows after preview.'], ['Generic job AND current people.contract.import, owning server actor and existing permitted R26 employment.', 'Update preview currently persists raw P2 terms_summary; generic job field-ceiling projection needs parent proof, linked to the same generic import concern rather than a separate asserted bypass.'], ['Every write goes through owning versioned service; no direct historical contract/version mutation by handler.', 'Only end_date/terms_summary change; employee/type/start and other immutable create-template facts unchanged or rejected.', 'Existing archived employment cannot receive a new operational contract. Contract overlap uses inclusive end boundaries, unlike assignment half-open ranges.'], ['Owning history anchor and amendDraft row lock are declared/used by seam; implementation and generic row transaction are parent scope.', 'Commit rechecks uniqueness/period/employment and maps owning Validation/Conflict reasons to row errors.'], ['GET contracts/versions/amendments before/after exposes history to authorized readers.', 'Optional activate request only if selected explicitly for a bounded synthetic DRAFT race; no locked/approved/published payroll fixture or immutable import target.'])
cases = []


def case(flow_row, suffix, category, title, preconditions, steps, expected, plan, refs=None, pure=False):
    ident = flow_row['id'].replace('FLOW', 'CASE') + f'-{suffix:02}'
    cases.append({'id': ident, 'flow_id': flow_row['id'], 'category': category, 'title': title, 'status': 'NOT_TESTED', 'common_policy_ref': 'scenario_policy', 'preconditions': preconditions, 'steps': steps, 'api_ids': list(plan), 'related_api_ids': list(flow_row['api_ids']), 'execution_api_ids': list(plan), 'executed_api_ids': [], 'execution_api_selection_status': 'PURE_SOURCE_SEAM_NOT_EXECUTED' if pure else 'EXPLICIT_PLANNED_NOT_EXECUTED', 'api_id_semantics': 'related_api_ids are links only; execution_api_ids are explicitly selected future actual requests/necessary fixtures, never observed execution; existing IDs still require permitted canonical GET discovery.', 'execution_api_plan': [dict(operation(op), purpose='Selected future request or necessary fixture; no request executed.') for op in plan], 'expected': expected, 'source_refs': refs or flow_row['source_refs'], 'observed_response': None, 'observed_database_effect': None, 'runtime_evidence': [], 'blocked_reason': None, 'safety_boundary': {'synthetic_prefix': 'R26_20261226', 'no_real_personnel_or_credentials': True, 'no_cross_module_direct_writes': True, 'no_business_self_grant': True, 'no_locked_approved_published_payroll_fixture_for_negative_case': True, 'no_immutable_history_import_target': True, 'no_iam_account_side_effect': True}})


case(scope_flow, 1, 'normal', 'Read an explicit synthetic contract with permitted scoped profile', ['Existing permitted GET-derived R26 employment/contract/version; independent company or compiled organizational management actor.'], ['Read explicit contract/detail/versions at the supported canonical business date.', 'Compare actual public DTO fields, allowed P2 terms and names-only sensitive audit; never default subject to actor.'], 'Canonical successful read, unchanged stored history and only permitted fields; missing salary key is not zero salary.', [api('GET', '/v1/employments/{employmentId}/contracts'), api('GET', '/v1/employments/{employmentId}/contracts/{id}'), api('GET', '/v1/employments/{employmentId}/contract-versions')])
case(scope_flow, 2, 'negative', 'Deny foreign object and omit higher-profile contract fields', ['Lawful limited organizational/P1 actor; cross-scope R26 IDs obtained separately by an authorized COMPANY actor. No new SELF grant.'], ['GET explicit foreign contract and permitted local contract with lower field ceiling.', 'Verify no successful foreign row; hidden known P2 terms omitted/null and no raw salary/version payload escape. Snapshot shape must first be confirmed by parent.'], 'Object boundary fails closed and known restricted values do not appear; unknown-key retention alone is not a proven disclosure.', [api('GET', '/v1/employments/{employmentId}/contracts/{id}'), api('GET', '/v1/employments/{employmentId}/contract-versions')])
case(scope_flow, 3, 'invalid', 'Reject nonpositive employment and render unknown stored status safely', ['Isolated synthetic in-memory seams, no application CLI/database/personnel fixture.'], ['Propose a pure ContractAccess guard check with nonpositive input, not an invented existing ID.', 'Propose EmploymentContractView displayStatus for synthetic unknown status and label fallback.'], 'Nonpositive employment is denied before a query; unknown status yields UNKNOWN/unknown label, no synthesized valid contract.', [], [ref('Contracts/ContractAccess.php', 46, 97), ref('Contracts/EmploymentContractView.php', 67, 124)], True)
case(scope_flow, 4, 'state', 'Keep stored draft and terminal state independent from expiry display', ['Synthetic pure DTO/status table and explicit business date from the owning clock contract.'], ['Propose DRAFT/PENDING_EFFECTIVE/TERMINATED/RENEWED/ARCHIVED with past end dates.', 'Compare ACTIVE/EXPIRING on expiry/window boundaries and repeated same-date isExpired.'], 'Only operational states derive expiry; fixed stored states remain fixed and no stored status/version is rewritten.', [], [ref('Contracts/EmploymentContractView.php', 67, 135)], True)
case(scope_flow, 5, 'idempotency', 'Repeat dated contract GET without creating new business history', ['Same permitted R26 contract and same explicit business date; audit may append by design.'], ['Repeat canonical detail GET and compare projection and version IDs.', 'Separate permitted names-only access audit from forbidden business history synthesis.'], 'Stable stored contract/version identifiers and deterministic date display; no new employee/account/contract version caused by read.', [api('GET', '/v1/employments/{employmentId}/contracts/{id}')])
case(scope_flow, 6, 'rollback', 'Preserve deny-all on unsupported query and null-empty boundary', ['Isolated Authorizer/query-error seam; no production monkeypatch, application CLI or database execution.'], ['Propose constrained Employment-shape failure then Assignment-shape failure.', 'Propose ScopeDirectory returning null, [] and a bounded ID list, retaining distinct consumer meanings.'], 'Query error cannot fall back to capability-only visibility; no successful access or business mutation; null remains unrestricted only for an actually permitted COMPANY decision.', [], [ref('Contracts/ContractAccess.php', 46, 97), ref('Authorization/EloquentEmploymentScopeDirectory.php', 21, 47), ref('Contracts/EmploymentScopeDirectory.php', 7, 21)], True)
case(employee_flow, 1, 'normal', 'Import a synthetic employee to an onboarding case and profile-only update', ['Canonical templates/schema and R26-only rows; permitted current generic/domain management actor; explicit active org/position codes from canonical GET.'], ['Upload/rediscover/validate/commit employees create with synthetic name/no and optional absent salary/currency pair.', 'GET job row onboarding_case; employee absence before approval is expected, not failure. Use a separate existing GET-derived R26 employee for profile-only update when selected.'], 'Handler new entity is onboarding_case; no immediate employee/account/session. Contact update preview has presence/intent only and owning Person writer changes only allowlisted fields.', create_plan + employee_reads)
case(employee_flow, 2, 'negative', 'Require current generic/domain authority and sanitized employee preview', ['Own R26 job plus independent lawful missing-domain/missing-generic actor; authorized job-owner/domain actor for reference.'], ['GET own job with one permission missing, then validate with current authority revoked/missing.', 'With permitted actor inspect update preview for absence of raw contact values. Any foreign job additionally needs authorized read-any and current domain management, never assumed owner bypass.'], 'Missing current authority cannot read/execute the job; permitted preview contains only contact presence/intents. No account side effect.', [job_show, validate])
case(employee_flow, 3, 'invalid', 'Reject salary-pair and malformed update email during preview', ['Synthetic create row from canonical schema, or existing R26 employee_no from GET for update. No commit needed.'], ['Validate create salary_minor=1000 with currency blank; separately validate malformed update email.', 'Collect row error through canonical job/errors/error-file GET without inventing whole-job HTTP status.'], 'COMPENSATION_PAIR_REQUIRED or INVALID_EMAIL row reason; preview performs zero employee/person/onboarding business writes.', validate_plan, [ref('Imports/EmployeeImportHandler.php', 94, 145), ref('Imports/EmployeeImportHandler.php', 312, 368)])
case(employee_flow, 4, 'state', 'Observe pending-case boundary and immutable employee fields', ['Existing GET-derived R26 create job result and R26 employee for update; no automatic approval.'], ['Read job result and employee list before owning approval; do not confuse onboarding_case ID with employee ID.', 'Validate a real changed org/hire/type or nonblank salary/work-location/currency field in update mode.'], 'No immediate employee before approval; IMPORT_FIELD_NOT_UPDATABLE prevents employment/terms changes. Current-value repeat support is only what the handler actually implements.', [job_show, employee_reads[0]] + validate_plan)
case(employee_flow, 5, 'idempotency', 'Replay same employee job-key seam and diagnose duplicate business keys', ['Same synthetic job/employee_no, or synthetic duplicate rows; job IDs rediscovered through GET.'], ['Select same-job commit replay under canonical generic semantics; compare encrypted draft/case/business identifiers.', 'For update duplicate employee_no rows verify both rows carry IMPORT_DUPLICATE_KEY; a new job/key is not the same replay.'], 'No duplicate pending case/employee/account from same idempotency seam; duplicates are row errors. Generic replay HTTP is owner/OpenAPI evidence, not assumed here.', create_plan + [errors])
case(employee_flow, 6, 'rollback', 'Check per-row draft and onboarding rollback without forcing a server failure', ['R26-only job with an owner-observable natural validation/conflict failure; generic row transaction/authorization established by parent. Never add a fault endpoint or direct database patch.'], ['Compare permitted owning draft/case and job projections before/after failed commit.', 'Retry only an explicitly selected R26 failed row; verify current domain reauthorization and no orphan/duplicate encrypted draft/case. Do not demand all-job rollback if partial row commit is contracted.'], 'Failed row has no half-created employee/account or orphan domain write; already successful independent row remains per canonical partial-commit semantics. Actual rollback not executed.', create_plan + [errors, error_csv, retry])
case(contract_flow, 1, 'normal', 'Create a nonoverlapping synthetic contract and amend a separate DRAFT', ['Existing GET-derived nonarchived R26 employee; new R26 contract_no and owner-valid nonoverlapping dates. Separate permitted R26 DRAFT for update; no immutable history target.'], ['Upload/rediscover/validate/commit contracts create; compare owning contract/history GET.', 'In a separate selected update job change only end_date/terms_summary of the DRAFT, then compare versions/amendments.'], 'New contract goes through owning open with ACTIVE request; DRAFT update appends via owner, preserving predecessor/history. No employee/account provisioning.', create_plan + contract_reads)
case(contract_flow, 2, 'negative', 'Require job/domain scope and check lower-ceiling raw terms preview', ['Lawful own-job/current domain actor and permitted lower-ceiling actor only if server issuance/compiled ceiling is proven. Existing synthetic DRAFT P2 terms sentinel, never real personnel.'], ['GET job missing generic/domain capability must fail even for owner.', 'Where lower-profile contract-import definition is legally issuable, compare update old terms preview against ContractFieldPolicy P2 expectation; link any evidence to the generic import field-ceiling concern, not a duplicate asserted defect.'], 'Current generic/domain authorization remains mandatory; P2 terms should not escape a lawful lower ceiling. Legal issuance and generic projection remain UNVERIFIED until parent/runtime proof.', [job_show, validate], [ref('Imports/ContractImportHandler.php', 130, 175), ref('Imports/ContractImportHandler.php', 530, 575), ref('Contracts/ContractFieldPolicy.php', 19, 128)])
case(contract_flow, 3, 'invalid', 'Reject fixed-term missing end and non-forward contract range', ['Synthetic canonical contracts template and permitted existing R26 employee_no; preview only.'], ['Validate FIXED_TERM with no end_date, then end_date<=start_date.', 'Read job/error JSON/CSV, preserving field and stable row reason without a fabricated job status.'], 'CONTRACT_END_REQUIRED or CONTRACT_DATE_RANGE; no business contract/version creation in preview.', validate_plan, [ref('Imports/ContractImportHandler.php', 83, 121)])
case(contract_flow, 4, 'state', 'Recheck DRAFT after preview including a no-op row', ['R26-only permitted DRAFT and prepared validated update; explicit owning activation capability for optional bounded race, no payroll cohort/state fixtures.'], ['Select own canonical activate only for the same synthetic DRAFT after preview and before commit if needed to create the race; rediscover state through permitted contract GET.', 'Commit changed and no-op update intentions after the target has left DRAFT; GET the job and owning contract afterward.'], 'CONTRACT_NOT_DRAFT, no historical rewrite; owner lock recheck guards actual write and handler early check guards no-op. If such fixture is not available, remain NOT_TESTED, not automatically BLOCKED.', [types, template, upload, job_list, validate, job_show, activation, api('GET', '/v1/employments/{employmentId}/contracts/{id}'), commit, job_show, api('GET', '/v1/employments/{employmentId}/contracts/{id}')], [ref('Imports/ContractImportHandler.php', 130, 147), ref('Imports/ContractImportHandler.php', 338, 410)])
case(contract_flow, 5, 'idempotency', 'Diagnose duplicate contract keys and preserve no-op history', ['Same GET-derived R26 DRAFT/job; duplicate case-varied contract_no rows and blank/unchanged allowed update cells.'], ['Validate duplicate update keys and inspect errors for both source rows.', 'Commit a separate valid no-op DRAFT update and repeat according to generic job semantics; immutable create columns may only repeat an actual current value.'], 'IMPORT_DUPLICATE_KEY marks both update rows; no-op action skipped and no new contract version. Existing contract_no is never reused even with trashed history.', create_plan + [errors], [ref('Imports/ContractImportHandler.php', 238, 285), ref('Imports/ContractImportHandler.php', 338, 377), ref('Imports/ContractImportHandler.php', 443, 525)])
case(contract_flow, 6, 'rollback', 'Recheck cross-row overlap and retry only the failed synthetic row', ['R26-only employee/job, two distinct new contract keys whose periods overlap; parent confirms per-row partial commit. No existing immutable contract is mutated.'], ['Preview both rows then commit in source order; later overlap must be rechecked against the earlier successful row.', 'Inspect row error and owning history; optional retry failed row must not recommit the successful row or create a second version.'], 'CONTRACT_PERIOD_OVERLAP on failing row and no partial history for that row; first independently committed row may persist. Never assert whole-job all-or-nothing or run a global payroll mutation.', create_plan + [errors, error_csv, retry] + [api('GET', '/v1/employments/{employmentId}/contracts')], [ref('Imports/ContractImportHandler.php', 178, 235), ref('Imports/ContractImportHandler.php', 238, 285), ref('Imports/ContractImportHandler.php', 631, 651)])

additional = [{'id': f'R26-PPLX-UNIT-{index:03}', 'path': row['path'], 'read_mode': row['read_mode'], 'source_refs': [ref(row['path'][len(P):], 1, row['line_count'])], 'semantic_summary': row['review_notes'], 'execution_status': 'NOT_TESTED', 'coverage_limit': 'Complete declaration/own-directory source read, not an execution claim for foreign consumers or parent adapters.'} for index, row in enumerate((row for row in files if '/Imports/' not in row['path']), 1)]
report = {'schema_version': 'R26_SEMANTIC_REVIEW_V1', 'reviewer': REVIEWER, 'scope': [P + 'Authorization/*.php', P + 'Contracts/*.php', P + 'Imports/ContractImportHandler.php', P + 'Imports/EmployeeImportHandler.php'], 'baseline_main_commit': '190ee518fa6a6a109241bcc2c8033b7f05e0a0c4', 'deployment_commit': 'feeb236fe23cd2d9601058e716d24a3aef5d48b2', 'deployment_equivalence': 'Parent already verified normalized PHP equivalence; not independently rerun.', 'review_status': 'FULL_ASSIGNED_SOURCE_SEMANTIC_REVIEW', 'execution_status': 'NOT_TESTED', 'business_commands_executed': [], 'limits': ['Only explicitly assigned 36 People Authorization/Contracts/two Imports; parent People controllers/services/Lifecycle are not personally FULL here.', 'Read-only source/evidence audit: no production/code/schema/permission edits, credentials/.env/SQLite/personnel reads, database/business CLI/tests/artisan/browser/cua or subagents.', 'Metadata checks do not execute PHP, constitute a business gate or prove runtime API/DB/browser success.'], 'fixture_policy': {'prefix': 'R26_20261226', 'actor': 'Independent server-issued management actor, never employee-defaulted/client-supplied.', 'id_discovery': 'Existing IDs only from permitted canonical GET; POST identifiers must be rediscovered through GET before subsequent requests.', 'writes': 'Future execution owner may select ordinary synthetic owning API fixtures; this reviewer performs none.', 'case_status': 'All NOT_TESTED; absence of execution/fixtures/read is not by itself BLOCKED.'}, 'scenario_policy': {'prefix': 'R26_20261226', 'status': 'NOT_TESTED', 'subjects_and_ids': 'Explicit subject or owning-record subject only; no invented existing IDs/cross-module table writes/SELF grants/account provisioning by employee side effect.', 'business_dates': 'Owning Shared company clock/calendar business date, not reviewer machine date.', 'runtime_evidence_needed': 'Canonical HTTP/reason/request-ID plus permitted before/after owner projections and authoritative evidence from authorized execution owner; no real PII in artifacts.', 'blocked_policy': 'Only a concrete observed unavailable prerequisite/safety limit is BLOCKED.', 'gates': 'No application CLI, tests, API/browser/DB execution and no business PASS.'}, 'files': files, 'flows': flows, 'additional_units': additional, 'case_recommendations': cases, 'unverified_risks': [], 'jobs': [], 'supporting_sources': [], 'actual_scheduler_inventory': {'scope': 'Assigned 36 extension source files only', 'own_scheduler_or_queue_files': [], 'execution_status': 'NOT_TESTED', 'note': 'No scheduler or job definition in this scope; do not infer modulewide/external host scheduler absence.'}, 'linked_contract_gaps': ['Parent owns People main controllers/services, Lifecycle/Workflow effects and generic Platform Import job/row transaction, HTTP serialization, audit/retry transport; API links do not relabel those sources FULL here.', 'Shared PersonEmploymentDirectory caller must evaluate findEmployment validity/date semantics before treating undated own lookup as an authority defect.', 'ContractFieldPolicy manual binding/profile matcher, unknown snapshot keys and agreed_salary_cents P2 classification need parent compiled-IAM/actual snapshot counterproof; actual current EmploymentContractView lacks that salary key.', 'WorkforceReportingDirectory archive comment differs from historical archive interval contract; actual Reporting adapter determines behavior, so no runtime defect is asserted.', 'Shared ValidatesImportRows/ResolvesImportUpdates behavior is delegated, not personally FULL; input conversion/overflow/clear marker promises require its owning evidence.', 'EmployeeImport captured person-id correspondence/current-value limits require parent immutable identity/PersonService proof before any defect disposition.', 'Contract update preview raw P2 terms is an additional surface of the generic import field-ceiling concern; current job owner and domain-manager gates remain mandatory.'], 'coverage_summary': {'total_files': len(files), 'modules': {'People': len(files)}, 'areas': dict(collections.Counter(row['path'].split('/')[4] for row in files)), 'read_modes': dict(collections.Counter(row['read_mode'] for row in files)), 'total_lines': sum(row['line_count'] for row in files), 'covered_lines': sum(row['line_count'] for row in files), 'remaining_lines': 0}, 'own_coverage_summary': {'full_files': len(files), 'covered_lines': sum(row['line_count'] for row in files), 'peer_files': 0}, 'merged_coverage_summary': {'full_files': len(files), 'own_full_files': len(files), 'peer_full_files': 0, 'covered_lines': sum(row['line_count'] for row in files)}, 'reviewed_at': datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat()}


report['owner_counterproofs'] = [
    {
        'id': 'R26-PPLX-OWNER-CP-01',
        'topic': 'Captured employee-import person_id versus legitimate employment writer invariance',
        'source_owner': 'backend-inventory',
        'source_evidence_basis': 'Direct parent original FULL-source counterproof; not personally reread here.',
        'owner_quoted_locations': ['backend/app/Modules/People/Services/EmploymentService.php (open/archive/restore only; no revise)', 'backend/app/Modules/People/Services/PeopleEmploymentWriterService.php:68,300-367', 'backend/app/Modules/People/Services/EmployeeProfileService.php:36-40'],
        'source_statement': 'Known owning writer assigns person_id only in createEmployment68. endEmployment/status do not replace it, and the profile mutable subresources do not include employment/person identity. No known lawful writer changes the captured employment-to-person relation.',
        'review_conclusion': 'Close the equality-gap hypothesis by owner source counterproof; missing an extra equal assertion alone is not a demonstrated bug. No new risk.',
        'personal_semantic_review': False,
        'counts_toward_personal_scope': False,
        'execution_status': 'NOT_TESTED',
        'runtime_evidence': [],
    },
    {
        'id': 'R26-PPLX-OWNER-CP-02',
        'topic': 'Actual agreed contract salary keys and conditional history/alias projection candidate',
        'source_owner': 'backend-inventory',
        'source_evidence_basis': 'Direct parent original FULL services/controller counterproof plus independently FULL Policy within the personal36 scope; parent sources not personally reread here.',
        'owner_quoted_locations': ['backend/app/Modules/People/Services/OnboardingContractDraftService.php:72-73', 'backend/app/Modules/People/Services/ContractLifecycleService.php:285-295', 'backend/app/Modules/People/Http/Controllers/ContractLifecycleController.php:119-142,392-394,405-410', 'backend/app/Modules/People/Http/Controllers/EmploymentContractController.php:285-296,340-376'],
        'personal_policy_source_refs': [ref('Contracts/ContractFieldPolicy.php', 33, 59), ref('Contracts/ContractFieldPolicy.php', 150, 202)],
        'related_api_ids': [api('GET', '/v1/employment-contracts/{id}/amendments'), api('GET', '/v1/employments/{employmentId}/contract-versions'), api('GET', '/v1/employments/{employmentId}/contracts/{id}')],
        'execution_api_ids': [],
        'executed_api_ids': [],
        'api_link_basis': 'Canonical owner-linked GETs only; parent owns any separate risk/test plan. No request selected or executed by this extension.',
        'source_statement': 'Actual onboarding contract snapshot uses nullable agreed_salary_cents/agreed_currency, while parent original Ledger DTO has top-level agreed_salary_minor/agreed_currency. Personally FULL Policy FIELDS33-59 declares cents56 P2 and currency57 P1, with no minor alias anywhere in254 lines. projectSnapshot150-175 handles before/after and whole snapshot; projectRowByProfile186-199 omits only known higher-profile keys, recurses changes and retains unknown keys. Parent FULL lifecycle controller history projection applies Policy only to item.snapshot, not each top-level item; mutate applies it to whole version. Parent FULL EmploymentContractController.show285-296 maps latest agreed_salary_minor292 to agreed_salary_cents before Policy.project, closing the owner source alias-to-P2 mapping. In versions340-376 the specific employmentVisible345-347 check is present, but Ledger items364-366 are returned376 without FieldPolicy, including known nested cents. Versions is therefore a more direct conditional known-P2 projection candidate, not merely unknown-retention or generic IAM missing-key permission.',
        'review_conclusion': 'Retain conditional source candidate, not formal BUG/new extension risk/runtime leak: legal server-issued COMPANY P1 covering contract-read authority and any upper response second-mask remain owner counterproof requirements. Owner source alias-to-P2 is now established; no Accepted design document is claimed personally read here. Parent will own its independent risk/test plan. Never borrow Compensation salary P3 or equate internal raw Ledger alone with HTTP leakage.',
        'personal_semantic_review': False,
        'counts_toward_personal_scope': False,
        'execution_status': 'NOT_TESTED',
        'runtime_evidence': [],
    },
    {
        'id': 'R26-PPLX-OWNER-CP-03',
        'topic': 'Undated employment lookup countered by its concrete dated Workflow caller',
        'source_owner': 'backend-inventory',
        'source_evidence_basis': 'Direct parent original FULL-source counterproof; not personally reread here.',
        'owner_quoted_locations': ['backend/app/Modules/People/Services/EmploymentLifecycleDirectoryService.php:29-40', 'Parent quoted ContractService.open:87-96; exact class path not independently attributed here', 'backend/app/Modules/Workflow/Services/EmploymentAssigneeEligibility.php:44,74-88', 'backend/app/Modules/People/Services/EloquentApproverEmploymentDirectory.php:26'],
        'source_statement': 'Parent grep of backend/app reports only the Shared contract, the personally FULL People findEmployment implementation95 and Workflow EmploymentAssigneeEligibility44. Parent original FULL108-line caller phaseOn74-88 independently checks validFrom>businessDate as UPCOMING and validTo<=businessDate as ENDED, uses dates rather than undated ref org/link; dated approver directory separately filters IDENTITY/WORKFLOW_APPROVER links. Lifecycle lookup/open-window facts are additional owner checks, not substitute proof for that concrete caller.',
        'review_conclusion': 'Close the hypothesized dated eligibility flaw by the concrete owner caller counterproof. Bare undated findEmployment is not a demonstrated dated eligibility/authorization defect. No new risk or BLOCKED/runtime conclusion and no broader caller coverage borrowed.',
        'personal_semantic_review': False,
        'counts_toward_personal_scope': False,
        'execution_status': 'NOT_TESTED',
        'runtime_evidence': [],
    },
    {
        'id': 'R26-PPLX-OWNER-CP-04',
        'topic': 'Historical workforce-reporting archive contract versus actual adapter',
        'source_owner': 'backend-inventory',
        'source_evidence_basis': 'Direct parent original FULL-source counterproof; not personally reread here.',
        'owner_quoted_locations': ['backend/app/Modules/People/Services/EloquentWorkforceReportingDirectory.php:25-29'],
        'source_statement': 'Actual owning adapter uses whereValidOn(on) plus whereNotArchivedOn(on), consistent with dated append-only archive intervals rather than only a present archived_at flag.',
        'review_conclusion': 'Close the stale-contract-comment archive-leak hypothesis by the actual adapter counterproof; do not report an archive leak from a comment alone. No new risk.',
        'personal_semantic_review': False,
        'counts_toward_personal_scope': False,
        'execution_status': 'NOT_TESTED',
        'runtime_evidence': [],
    },
]


def verify(payload):
    errors_found = []
    def require(condition, message):
        if not condition:
            errors_found.append(message)
    require(payload.get('execution_status') == 'NOT_TESTED', 'Report execution status')
    require(payload.get('business_commands_executed') == [], 'Business command evidence must be empty')
    counterproofs = payload.get('owner_counterproofs', [])
    require(len(counterproofs) == 4 and len({row['id'] for row in counterproofs}) == 4, 'Four distinct owner counterproof notes')
    for row in counterproofs:
        require(row.get('source_owner') == 'backend-inventory' and row.get('personal_semantic_review') is False and row.get('counts_toward_personal_scope') is False, 'Do not borrow owner FULL coverage ' + row['id'])
        require(row.get('execution_status') == 'NOT_TESTED' and row.get('runtime_evidence') == [], 'No invented owner runtime ' + row['id'])
    require(len(payload.get('files', [])) == 36, 'Assigned file denominator')
    for row in payload.get('files', []):
        expected = file_map.get(row['path'])
        require(expected is not None, 'Unknown assigned file ' + row['path'])
        if expected:
            for key in ('sha256', 'normalized_sha256', 'line_count', 'read_mode', 'covered_lines', 'remaining_lines'):
                require(row.get(key) == expected[key], 'File metadata/partition ' + row['path'] + ' ' + key)
    require(len({row['path'] for row in payload.get('files', [])}) == 36, 'Unique assigned paths')
    required_categories = {'normal', 'negative', 'invalid', 'state', 'idempotency', 'rollback'}
    cases_by_flow = collections.defaultdict(set)
    ids = set()
    references = []
    linked_ids = set()
    def walk(node):
        if isinstance(node, dict):
            if 'path' in node and 'from' in node and 'to' in node:
                references.append(node)
                source = file_map.get(node['path'])
                require(source is not None, 'Source ref outside assigned personal scope ' + node['path'])
                if source:
                    require(1 <= node['from'] <= node['to'] <= source['line_count'], 'Source bounds ' + node['path'])
                    require(node.get('source_sha256') == source['sha256'], 'Source ref SHA ' + node['path'])
            if 'id' in node and 'method' in node and 'action' in node and 'path' in node:
                actual = op_map.get(node['id'])
                require(actual is not None and node['method'] == actual['method'] and node['path'] == actual['route'] and node['action'] == actual['action'], 'Canonical operation ' + str(node['id']))
                linked_ids.add(node['id'])
            for key, value in node.items():
                if key in ('api_ids', 'related_api_ids', 'execution_api_ids', 'executed_api_ids'):
                    for ident in value:
                        require(ident in op_map, 'Canonical ID ' + str(ident))
                        linked_ids.add(ident)
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)
    for row in payload.get('case_recommendations', []):
        require(row['id'] not in ids, 'Duplicate case ' + row['id'])
        ids.add(row['id'])
        require(row['status'] == 'NOT_TESTED', 'Case status ' + row['id'])
        require(row.get('executed_api_ids') == [] and row.get('runtime_evidence') == [] and row.get('observed_response') is None and row.get('observed_database_effect') is None, 'No invented runtime ' + row['id'])
        require(row.get('blocked_reason') is None, 'Unobserved blocker ' + row['id'])
        require(row.get('api_ids') == row.get('execution_api_ids'), 'Case planned ID semantics ' + row['id'])
        require([x['id'] for x in row.get('execution_api_plan', [])] == row.get('execution_api_ids'), 'Plan matches selected requests ' + row['id'])
        cases_by_flow[row['flow_id']].add(row['category'])
    for row in payload.get('flows', []):
        require(cases_by_flow[row['id']] >= required_categories, 'Six category coverage ' + row['id'])
        require(row.get('execution_status') == 'NOT_TESTED', 'Flow execution ' + row['id'])
    walk(payload)
    return {'status': 'VALIDATED_METADATA_ONLY' if not errors_found else 'INVALID_METADATA', 'verified_at': datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat(), 'errors': errors_found, 'scope_file_count': len(payload.get('files', [])), 'total_lines': sum(row['line_count'] for row in payload.get('files', [])), 'flow_count': len(payload.get('flows', [])), 'case_count': len(payload.get('case_recommendations', [])), 'risk_count': len(payload.get('unverified_risks', [])), 'additional_unit_count': len(payload.get('additional_units', [])), 'source_reference_count': len(references), 'unique_canonical_api_id_count': len(linked_ids), 'runtime_checks_executed': 0, 'business_gate_pass_claimed': False}


if '--check-only' in sys.argv:
    report = json.loads(OUT.read_text(encoding='utf-8'))
    validation = verify(report)
else:
    validation = verify(report)
    report['metadata_validation'] = validation
    if not validation['errors']:
        OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(validation, ensure_ascii=False, indent=2))
if validation['errors']:
    raise SystemExit(1)
