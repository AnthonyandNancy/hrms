import { createReview, positive as p, negative as n, boundary as b, race as r } from './review-ledger.mjs'

const review = createReview('PLATAPI', 'platform-api')
const base = 'frontend/src/modules/platform/'
const files = {
  'api/account.ts': 'Own authenticated profile/session/password/MFA/recovery boundaries; no employee business SELF. Secrets/recovery values must never be persisted to audit evidence.',
  'api/audit.ts': 'Real filtered audit events, fixed-field export and server readiness; all primitives and envelope/normalizer functions fully read.',
  'api/importHistory.ts': 'Read-only platform import jobs, not legacy domain import batches; counts/status/envelope fully read.',
  'api/index.ts': 'Compatibility platform boundaries fully read, including distinct workflow application/effect status, calendar, features, parameters, notifications and bounded legacy auth events.',
  'api/notifications.ts': 'Own inbox, valid/read projection and single-row mark-read; no invented ALL inbox or bulk preference contract.',
  'api/settings.ts': '818 lines fully read, including single company settings, benefits immutable versions/ledger/reversal, statutory versions and decimal-string conversion.',
  'platformRead.ts': 'Record/row/string/numeric/status/idempotency/error/partial helpers fully read; display helpers do not authorize or synthesize rows.',
  'roleTreeSelection.ts': 'All 372 lines read; compiled UI tree, exact page/permission/operation grant targets, paused choice removal, canonical draft and check states.',
  'workbench/api.ts': 'Own tasks server-derived actor; strict task identifiers/envelope and independent SLA/due time.',
  'pages/index.ts': 'All 16 lines: lazy registered component keys; system-permissions wrapper points to the same page/permission workspace, not a second catalog.',
  'pages/SystemPermissionWorkspaceEntry.vue': 'All seven lines wrapper import/template read; inner workspace remains its own source review.'
}
for (const [path, note] of Object.entries(files)) review.full(base + path, note)
function entries(path, rows) {
  for (const [start, end, name, kind, expectation, badInput] of rows) {
    review.add(base + path, start, end, name, kind, expectation, [
      p('Supply an exact synthetic response/input matching the declared owning API contract.', expectation),
      n(badInput, 'Observe the specified rejection/fallback without treating malformed, unauthorized or pending data as successful business completion.')
    ], { caller_refinement_status: 'PRECISE_HOST_AND_CALLER_REVIEW_PENDING', dynamic_status: 'NOT_TESTED' })
  }
}
entries('api/account.ts', [
  [15, 48, 'Account primitive/envelope normalization', 'normalizer', 'Reject nonrecord envelope; integer numeric must be safe, digit string conversion currently lacks safe-integer recheck; boolean exact true and missing lists are empty.', 'Malformed profile/session envelope or oversized digit-string ID.'],
  [50, 59, 'Own-account CSRF and request idempotency headers', 'request-contract', 'Generate per-request key and attach the nonempty CSRF token already held by the SPA to own-account writes; do not fetch a token here or derive actor from employment/form ID.', 'CSRF failure, missing session or uncertain retry must not be presumed a business success.'],
  [116, 136, 'Read own authenticated account profile', 'api-read', 'GET /v1/me reads management actor roles and optional employment link; missing link does not remove management workspace access.', 'Nonrecord or absent own actor data.'],
  [138, 151, 'Read own safe session device rows', 'api-read', 'GET /v1/auth/sessions; server current-session booleans, nonempty session IDs, safe device labels; no raw UA is put in evidence.', 'Malformed row, empty ID or unknown device string.'],
  [153, 167, 'Read own optional MFA status', 'api-read', 'GET /v1/auth/mfa/status requires boolean enabled; enrollment is optional, recovery count normalized; no forced MFA authority.', 'Missing or nonboolean enabled must throw contract error.'],
  [169, 184, 'Change own password request/result', 'api-write', 'POST /v1/auth/password current/new/confirmation, own session CSRF/idempotency; changed/reauth/session invalidation are exact server booleans.', 'Wrong current password or field422; use this-round temporary actor only.'],
  [186, 200, 'Enroll own TOTP secret/URI', 'api-write', 'POST /v1/auth/mfa/totp/enroll returns server factor and secret/URI for ephemeral display only; never persist sensitive enrollment material.', 'Malformed enrollment factor or secret/URI response.'],
  [202, 214, 'Confirm own TOTP and display recovery codes', 'api-write', 'POST factor confirmation with code; only string recovery codes returned, retained only in ephemeral UI.', 'Invalid code/expired factor; no codes or enabled success inferred.'],
  [216, 228, 'Disable own MFA with selected factor type', 'api-write', 'POST own disable with TOTP/RECOVERY_CODE and code; response must explicitly disabled=true.', 'Wrong factor/code or absent disabled boolean must not show disabled success.'],
  [230, 244, 'Revoke exact own session', 'api-write', 'DELETE /v1/auth/sessions/{encodedID}; current-session and already-revoked are server flags, not local guesses.', 'Nonexistent/foreign session ID or concurrent revocation must remain observable.'],
  [246, 251, 'Revoke all own sessions', 'api-write', 'POST /v1/auth/logout-all affects authenticated actor only; never target preset administrator sessions.', 'Own-session unauthorized/uncertain response, no broad management user revocation.']
])
entries('api/audit.ts', [
  [25, 59, 'Audit strict primitive contract', 'normalizer', 'Record required, safe integer numeric/digit-string, optional IDs/text nullable; missing required fields throw502.', 'Unsafe integer, malformed string ID or nonrecord.'],
  [61, 82, 'Audit event safe projection', 'normalizer', 'Required ID/event_type/result/occurred_at; optional actor/resource/request ID, metadata record else{}.', 'Missing event type/result/time or malformed metadata.'],
  [84, 108, 'Filtered audit pagination request', 'api-read', 'GET /v1/audit/events with page/page_size,event_type,result,user_id,from,to; rows are real items, total fallback visible; caller applies exact filters.', '403, malformed envelope or fractional/Infinity page metadata must not imply complete list.'],
  [110, 145, 'Fixed-field audit export request', 'api-write', 'POST /v1/audit/events/export exact applied filters and fixed five fields, no list pagination in export body; new request idempotency, response fields/rows must be inspected by caller.', 'Export403, changed search draft versus applied filters, unexpected response field widening.'],
  [148, 160, 'Server readiness probe', 'api-read', 'GET /v1/health/ready; status/version/time reflect server, checks only exact true; no backup or deployment acceptance invented.', '503 or missing status/version; not a product PASS.']
])
entries('api/importHistory.ts', [
  [22, 43, 'Import history known status labels', 'display', 'Known job statuses have readable Chinese labels; unknown code uses explicit unknown state.', 'Unknown future status, never translate as completed.'],
  [45, 63, 'Import history primitive parsing', 'normalizer', 'Strict record/string fields; integer numeric safe, digit-string number conversion lacks safe check; nullable text remains null.', 'Oversized string ID or missing required field.'],
  [65, 84, 'Import history job row projection', 'normalizer', 'Job identity/type/schema/mode/status/timestamps and integer counts come from platform job fields, not domain-import batch counts.', 'Missing count or malformed ID/time field.'],
  [86, 99, 'Read paged platform import jobs', 'api-read', 'GET /v1/imports/jobs page/page_size/type; preserve real items, normalized page values and total fallback only.', '403/empty/malformed list; never synthesize an import success.']
])
entries('api/notifications.ts', [
  [26, 64, 'Own notification payload validity and read status', 'normalizer', 'Record required; valid=row.valid!==false, invalid payload cleared{}; read exact true, ID integer, createdAt camel/snake support.', 'Absent valid with actionable payload or invalid row with sensitive payload requires fail-closed dynamic check.'],
  [66, 70, 'Read own inbox', 'api-read', 'GET /v1/engagement/notifications requires array; no bulk, ALL inbox, employee filter or preferences invented.', 'Nonarray response throws502 rather than empty-success.'],
  [72, 74, 'Mark one own notification read', 'api-write', 'POST exact /v1/engagement/notifications/{id}/read returns normalized server row.', 'Foreign/nonexistent notification or uncertain write; do not silently mark local success.']
])
entries('api/index.ts', [
  [22, 80, 'Compatibility platform primitives/pagination', 'normalizer', 'Record/text/integers strict; bare array and item envelope supported with positive page defaults and total fallback; invalid primitives are not authorized empty rows.', 'Fractional/Infinity page values, malformed items envelope or unsafe ID.'],
  [170, 219, 'Workflow application and effect projection', 'normalizer', 'Application status and effect type/status remain independent, actor/requester/subject IDs do not become current actor; unknown status casts are not enum validation.', 'Unknown state or missing subject metadata; no approval/effect success inferred.'],
  [241, 252, 'Compatibility list workflow cases', 'api-read', 'GET /v1/cases uses exact view/status/effect/type/business_date and pagination; current actor inferred only by server.', 'Caller tries employee-self/assignee override or unauthorized view.'],
  [254, 271, 'Compatibility own workflow tasks', 'api-read', 'GET /v1/tasks/my with no employee or assignee selector; task/case IDs and server titles/due/SLA retained.', 'Invalid task row/envelope cannot be used to create a permitted task link.'],
  [273, 275, 'Compatibility workflow detail read', 'api-read', 'GET exact /v1/cases/{id} returns normalized case; subject derived from owning case.', '403/foreign case or invalid identifier.'],
  [277, 312, 'Compatibility workflow timeline read', 'api-read', 'GET /v1/cases/{id}/timeline; actor nullable and payload safe record, unknown kind WORKFLOW_EVENT, no operation effect invented.', 'Malformed timeline or unknown event metadata.'],
  [314, 331, 'Compatibility workflow decision write', 'api-write', 'POST exact case/action/comment with caller key; decision response application/effect remain separate.', 'Duplicate/late decision or wrong permitted action.'],
  [336, 355, 'Compatibility calendar normalization', 'normalizer', 'Company timezone, workweek, standard minutes/version/holidays are server-owned, not host-clock business date.', 'Invalid workweek/holiday/envelope or partial server result.'],
  [357, 359, 'Compatibility calendar read', 'api-read', 'GET /v1/time/calendars year only, single company.', '403/unknown year; no fabricated calendar.'],
  [368, 380, 'Compatibility calendar publication', 'api-write', 'POST /v1/system/calendars/publish timezone/workweek/standard_day_minutes/holidays and caller idempotency key.', 'Invalid calendar/403/conflict; no local publication.'],
  [386, 393, 'Compatibility feature flags read', 'api-read', 'GET /v1/platform/features reads enabled/risky exact true and compiled flag name.', 'Missing flag or malformed bool.'],
  [395, 407, 'Compatibility feature toggle write', 'api-write', 'PUT encoded flag with enabled/reason; result currently sets risky=false, caller must retain/reload authoritative risk.', 'Unknown/high-risk flag or failed toggle must not downgrade risk confirmation.'],
  [416, 426, 'Compatibility parameter projection', 'normalizer', 'Parameter ID/key/scope/value and sensitive/masked flags come from server; masked value is not raw sensitive data.', 'Malformed parameter or masked value displayed as editable original.'],
  [428, 432, 'Compatibility first100 parameters read', 'api-read', 'GET /v1/system/parameters fixed page1/100; total may exceed visible items and must not be claimed complete.', 'More than100 rows or missing envelope.'],
  [441, 452, 'Compatibility typed parameter write', 'api-write', 'PUT /v1/system/parameters key/scope/value/sensitive exactly with caller key.', 'Invalid typed value/403/repeated uncertain request.'],
  [462, 474, 'Compatibility notification projection', 'normalizer', 'Same valid!==false/read===true own inbox semantics; actual registered caller must be traced, not a second authority evaluator.', 'Absent valid or invalid payload shape.'],
  [476, 480, 'Compatibility own inbox read', 'api-read', 'GET /v1/engagement/notifications strict array, only server-own inbox.', 'Malformed/403 response not empty success.'],
  [482, 484, 'Compatibility own inbox mark-read', 'api-write', 'POST one exact notification read, result normalized.', 'Foreign notification or uncertain response.'],
  [496, 513, 'Legacy bounded auth events read', 'api-read', 'GET /v1/auth/events first100 with no supported filters; new audit page must use filtered /audit/events instead.', 'Caller tries to advertise filters/pagination/export based on this bounded endpoint.'],
  [515, 521, 'Platform error/forbidden copy', 'error', 'Use safe shared ApiError copy; forbidden only exact FORBIDDEN or403, not arbitrary backend reason.', 'Unhandled nonApiError or protected payload in error text.']
])
entries('api/settings.ts', [
  [23, 72, 'Settings strict primitive/envelope contract', 'normalizer', 'Required record/text and safe signed integer conversion; optional/null remain distinct; exact-true bool and rows bare/items support.', 'Unsafe integer, malformed row or absent required rate.'],
  [74, 87, 'Settings pagination/asOf envelope', 'normalizer', 'Bare arrays or real item envelope; positive page defaults, total fallback and optional as_of preserved; no setting synthesized.', 'Fractional/Infinity metadata or total larger than first page.'],
  [111, 132, 'Settings company calendar projection', 'normalizer', 'Timezone/year/version/standard minutes, valid1..7 workweek and holidays from server; partial explicitly retained.', 'Invalid holidays/workweek or partial calendar.'],
  [134, 136, 'Settings company calendar read', 'api-read', 'GET /v1/time/calendars year only.', '403/nonexistent calendar, no host-date synthesis.'],
  [145, 159, 'Settings company calendar publish', 'api-write', 'POST /v1/system/calendars/publish exact typed calendar, caller key, owning system module only.', 'Wrong field/403/conflict or duplicate intent.'],
  [173, 182, 'Single-company profile projection', 'normalizer', 'Name,country_code,timezone,currency_code required; optional calendar policy record; one company not tenant selector.', 'Malformed required profile field.'],
  [184, 186, 'Single-company profile read', 'api-read', 'GET /v1/system/company-profile server row only.', '403/read failure or missing row.'],
  [195, 209, 'Single-company profile patch', 'api-write', 'PATCH /v1/system/company-profile exact name/country/timezone/currency and caller key; calendar_policy not cross-written.', 'Invalid ISO codes/unknown timezone/403/uncertain retry.'],
  [217, 224, 'Settings feature list', 'api-read', 'GET /v1/platform/features enabled/risky true only; real compiled flags.', 'Malformed flags or missing risky metadata.'],
  [226, 236, 'Settings feature change', 'api-write', 'PUT encoded feature flag with enabled/reason; returned risky=false is source candidate requiring caller retention/reload.', 'Unknown/high-risk flag or failed change.'],
  [247, 257, 'Settings parameter projection', 'normalizer', 'ID/key/scope/value/sensitive/masked from server; masked values must not be unmasked by rendering.', 'Malformed ID or masked placeholder reused as real value.'],
  [259, 263, 'Settings first100 parameter list', 'api-read', 'GET parameters page1/100 only; total beyond100 remains a visible incomplete-directory risk.', 'More than100 settings, no implicit complete claim.'],
  [272, 281, 'Settings typed parameter put', 'api-write', 'PUT parameters exact key/scope/value/sensitive caller key, no arbitrary setting/file endpoint.', 'Wrong type/403/idempotency conflict.'],
  [296, 315, 'Existing dictionary list', 'api-read', 'GET dictionaries page1/100 optional type; strict id/type/code/label/sort/active; no free-form code creation.', 'Malformed code or more than100 entries.'],
  [323, 344, 'Existing dictionary patch', 'api-write', 'PATCH exact dictionary ID with only defined label/sort_order/active and caller key.', 'Unknown dictionary ID or attempted type/code mutation.'],
  [361, 373, 'Benefit plan version projection', 'normalizer', 'Integer ID/version, decimal-string employer/employee rate, effective dates; no money float conversion.', 'Invalid decimal string or missing version.'],
  [386, 389, 'Benefit business-date authority', 'normalizer', 'Every benefit page result requires server as_of; missing date throws contract error.', 'Absent as_of must not silently use local date.'],
  [391, 398, 'Benefit plans first100/asOf read', 'api-read', 'GET plans page1/100 optional exact as_of; server business date required.', '403/missing as_of or total beyond100.'],
  [409, 433, 'Benefit plan reference options', 'api-read', 'GET benefits/references/plans optional explicitly selected positive employment and as_of, read-only grant-aware plan versions.', 'Unknown/nonpositive employment or unauthorized reference scope.'],
  [445, 458, 'Benefit enrollment reference options', 'api-read', 'GET enrollments page1/100 optional employment; real enrollment ID/plan/effective dates, plan# fallback display not fake plan authority.', 'Unauthorized/missing reference or more than100 active enrollments.'],
  [460, 476, 'Create benefit plan version', 'api-write', 'POST benefits/plans exact code/name/rates/effective dates with caller key; new immutable version, not update history.', 'Overlapping dates/invalid rates/duplicate code/version.'],
  [492, 507, 'Benefit enrollment financial projection', 'normalizer', 'All base/contribution cents safe integers optional; rates decimal strings; employment and plan explicit, version/date retained.', 'Float cents, missing required version or unsafe ID.'],
  [515, 525, 'Benefit enrollments paged read', 'api-read', 'GET enrollments explicit plan_id/page/page_size; server as_of required.', 'Foreign plan/403/missing as_of.'],
  [535, 550, 'Create benefit enrollment version', 'api-write', 'POST exact plan_id/employment_id/base_amount_cents/effective dates and caller key; management actor is not subject default.', 'Invalid selected employee/plan, float cents or overlapping historical version.'],
  [570, 589, 'Benefit transaction/reversal projection', 'normalizer', 'Safe integer cents, nullable payroll run and reversal links, source_hash/status; unknown nonREVERSAL entry_type currently mapsRECORD.', 'Unknown entry type or missing immutable transaction metadata.'],
  [591, 594, 'Benefit ledger first100 read', 'api-read', 'GET transactions page1/100; requires as_of and real immutable ledger rows.', 'Total beyond100/missing as_of/403.'],
  [602, 612, 'Reverse exact benefit ledger entry', 'api-write', 'POST /transactions/{id}/reverse reason and caller key creates owned reversal, never deletes/rewrites original transaction.', 'Already reversed, published payroll or unauthorized entry.'],
  [614, 627, 'Create benefit contribution ledger entry', 'api-write', 'POST enrollment_id/period/payroll_run_id and caller key; amounts calculated by server, not copied client floats.', 'Closed/published run or nonselected employee enrollment.'],
  [664, 670, 'Statutory parameter-set whitelist', 'normalizer', 'Only TAX/SOCIAL_INSURANCE/HOUSING_FUND/ROUNDING accepted; unknown contract fails.', 'Unknown parameter set.'],
  [672, 687, 'Statutory parameter version projection', 'normalizer', 'Decimal/int values independent, effective dates, version, approved_by/evidence_ref/is_demo server values.', 'Float int, missing evidence/version or unrecognized set.'],
  [689, 696, 'Statutory first100 parameter read', 'api-read', 'GET payroll statutory-parameters page1/100 optional whitelisted set; do not copy statutory rates into benefit plan.', 'More than100 rows or unavailable set.'],
  [722, 764, 'Create statutory immutable version', 'api-write', 'POST parameter_set/version/effective dates/evidence/demo plus only branch-specific TAX brackets/threshold, ROUNDING mode, or min/max base decimal rates; caller key and owned payroll endpoint.', 'Conflicting version, invalid bracket/rate/evidence or published-history mutation.'],
  [770, 774, 'Decimal rate grammar validation', 'validation', 'RATE_PATTERN accepts0or1 plus6..18decimal digits; may accept1.x greaterthan1 so caller must retain domain range validation.', 'Negative/short/exponent/greaterthan1 rate.'],
  [780, 790, 'Decimal rate percentage display', 'display', 'String concatenation/slicing only to render percentage; malformed rate returns dash, never Number(rate).', 'Exponent/short fraction or1.x out-of-range value.'],
  [796, 810, 'Percentage input to exact rate string', 'validation', 'Trim percent,1..3 whole digits and up to6 fractional; reject >100/100withnonzero fractional; two-place shift yields>=6decimal precision.', '100.000001,101,negative or>6fractional digits.'],
  [812, 818, 'Settings safe error/403 projection', 'error', 'Shared errorCopy and exact ApiError403/FORBIDDEN only.', 'Unexpected error type cannot expose raw server details.']
])
entries('platformRead.ts', [
  [6, 27, 'Platform record/list collection helpers', 'normalizer', 'Only real records and declared bare/items/roles/capabilities/pages/menus arrays; missing collection empty and invalid record null.', 'Unknown envelope cannot synthesize authorized catalog rows.'],
  [29, 50, 'Platform scalar/nested display text', 'display', 'Scalar Chinese boolean, arrays joined and objects preferred display/masked/name/label; dot-path lookup, no object JSON dump.', 'Raw PII object or missing dot-path.'],
  [52, 64, 'Platform numeric display/ID helpers', 'normalizer', 'Finite numeric values or decimal numeric-string Number conversion; string result currently lacks finite recheck; read-only helpers do not write monetary floats.', 'Oversized numeric string or Infinity.'],
  [66, 82, 'Platform nested summary display', 'display', 'Nested record arrays and scalar summaries; raw keys in old generic summary need readable UI review.', 'Unknown nested object/English technical key.'],
  [84, 93, 'Platform per-request idempotency key', 'request-contract', 'Crypto key or timestamp/random fallback, unique request; not an intent-stable uncertain-retry guarantee.', 'Retry identical uncertain write and compare owning endpoint idempotency.'],
  [95, 101, 'Platform safe action error metadata', 'error', 'Safe shared message, request ID and server reason; evidence must not include secrets/raw response.', 'NonApiError or protected backend detail.'],
  [103, 126, 'Platform known/unknown status copy', 'display', 'Known statuses Chinese; unknown returns original code, requiring readable copy check rather than success translation.', 'Unknown future state.'],
  [128, 130, 'Platform partial projection', 'normalizer', 'Partial true only when any source explicitly true; missing/false never infer completeness from permission-limited rows.', 'Stringtrue or absent server partial metadata.']
])
entries('roleTreeSelection.ts', [
  [86, 122, 'Role tree stable exact target identity/order', 'normalizer', 'Distinct directory/page, permission page+key, operation page+permission+operation identities; target pagecode or exact permission/operation, deterministic order.', 'Same labels under different pages or duplicated exact targets.'],
  [124, 137, 'Role tree published grantability', 'permission', 'ACTIVE publication and explicit page grantable; operation active/configured/grantable notfalse; menu grouping is not grant authority.', 'Paused/unconfigured/disabled publication retains old selection only for removal.'],
  [139, 169, 'Role tree node metadata construction', 'normalizer', 'Node retains compiled metadata/source and exact target rows, not a synthesized backend capability.', 'Malformed node data or unknown publication state.'],
  [171, 228, 'Role UI permission/operation tree build', 'tree', 'Build compiled permission/operation descendants with exact target and deduplication; no second evaluator.', 'Duplicate exact operation with inconsistent parent grantability needs backend catalog uniqueness check.'],
  [229, 291, 'Role page/directory/detail tree attachment', 'tree', 'Detail attached via detail_of beforeparent; directories display grouping, paused old choices disabled; orphans retained; no cycle guard source risk.', 'Cyclic/missing parent graph or hidden detail parent.'],
  [293, 320, 'Role canonical exact grant draft', 'normalizer', 'Deduplicate/sort selected pages and merge exact permission operation sets; grantability independent from menu visible.', 'Duplicated permission entries or stale paused target.'],
  [322, 346, 'Role tree select/clear branch change', 'control', 'Copy draft, select grantable only, clear exact target including old paused choices, return canonical sorted draft.', 'Initial duplicate permission entries overwrite before canonicalization; test caller canonical precondition.'],
  [348, 356, 'Role tree tri-state count', 'display', 'Only grantable targets count toward enabled checked/indeterminate; no targets givesdisabled.', 'Old selected disabled-only branch still needs usable clear UX.'],
  [358, 372, 'Role tree exported exact key wrappers', 'normalizer', 'Public helpers preserve exact target/node/permission/operation identities; no menu-label scope conversion.', 'Colliding labels or unusual encoded keys.']
])
entries('workbench/api.ts', [
  [24, 58, 'Workspace own-task strict row projection', 'normalizer', 'Positive safe integer task/case IDs, nullable title/no/due metadata and SLA fallback; malformed rows skipped but no actor/subject rewrite.', 'Unsafe task/case identifier or malformed task row.'],
  [60, 73, 'Workspace own-task owning request', 'api-read', 'GET /v1/tasks/my without assignee/employeeID; array or items array required otherwise throw, not empty-success.', '403/nonarray/malformed envelope.']
])
entries('pages/index.ts', [[1, 16, 'Platform lazy registered page manifest', 'navigation', 'Eleven real lazy component keys; workflow/reporting ownership remains separate; AccountSecurity consolidated; system-permissions wrapper shares workspace.', 'Missing/extra key or stale legacy MFA/session page key.']])
entries('pages/SystemPermissionWorkspaceEntry.vue', [[1, 7, 'Shared permission workspace entry wrapper', 'composition', 'Import and render same SystemPagePermissionWorkspace only; no independent second catalog/permission evaluator.', 'Treating wrapper as a second business page or assuming all inner controls read.']])
review.risk(base + 'api/notifications.ts', 52, 64, 'Inbox valid defaults true unless explicitlyfalse, so absent validity with actionable payload may become navigable.', 'Real own-notification fixtures with missing valid, foreign/nonexistent business object and server403/404; verify no unauthorized link/effect.')
review.risk(base + 'api/settings.ts', 226, 236, 'Feature update response forcibly risky=false despite list retaining server risky.', 'Verify registered caller retains/reloads risk before repeated toggle; high-risk/unknown feature must keep confirmation, no source-only assertion of bypass.')
review.risk(base + 'api/settings.ts', 259, 263, 'Parameters/dictionaries/plans/statutory/transactions are bounded first100 despite total; caller completeness must be observable.', 'Synthetic >100 distinct authorized entries; paging/partial indication or documented bound, never label full directory complete.')
review.risk(base + 'api/settings.ts', 570, 588, 'Unknown benefit entry_type becomes RECORD instead of unknown/error.', 'Server future/invalid entry_type response with reverse eligibility; verify backend rejects unsupported ledger operation.')
review.risk(base + 'api/settings.ts', 770, 774, 'rateIsValid grammar accepts1.x greaterthan1, while percentToRate enforces<=100%; raw-caller use must enforce range.', 'Use exact decimal1.000001 in affected plan/statutory host, observe validation and owning endpoint rejection; do not write published history.')
review.risk(base + 'platformRead.ts', 52, 64, 'Numeric-string Number conversion can becomeInfinity without postconversion finite guard.', 'Oversized display-only numeric string fixture; verify safe placeholder/no monetary write.')
review.risk(base + 'roleTreeSelection.ts', 229, 291, 'Recursive role tree attachment/sort/collect lacks cycle guard for inconsistent parent graphs.', 'Controlled compiled-catalog cycle fixture, server prevents invalid publication; observe no UI hang, not confirmed production defect.')
review.save()
