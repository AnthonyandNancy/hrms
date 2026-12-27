import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createReview, positive as p, negative as n, boundary as b, race as r } from './review-ledger.mjs'

const review = createReview('PLATUI', 'platform-ui')
const root = resolve('docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend')
const base = 'frontend/src/modules/platform/'
const candidates = JSON.parse(readFileSync(resolve(root, 'semantic-slots.json'), 'utf8')).slots
const mappings = new Map()
const full = {
  'components/AuditHealthPanel.vue': '112 lines fully read: strict server readiness/error503, manual refresh/retry, server checks; no fictional backup/health results.',
  'components/RoleActionMatrix.vue': '65 lines fully read: exact action/capability IDs and risk catalog; grep finds only type imports from RolePageTree/RoleAuthorization, no render caller. Isolated controls remain source-only, not an executable registered page.',
  'components/RoleFieldPolicyEditor.vue': '56 lines fully read: composite grant-key identity, exact P0-P3 enum, server ceiling warning, deep reset/baseline behavior, per-grant emit.',
  'components/RoleScopeEditor.vue': '133 lines fully read, including separately reread61-125: fixed organization/case/payroll picker fields, declared anchor/mode whitelist, dynamic resolver and add-range semantics.',
  'components/UserEditDialog.vue': '71 lines fully read: three independent editable fields, read-only username, PATCH owning IAM endpoint, reason guard, session/error/loading guards.',
  'components/UserResetPasswordDialog.vue': '75 lines fully read: new/confirm/reason fields, explicit selected IAM user, server reset endpoint, success secret clear and safe conflict.',
  'components/PermissionCreateDialog.vue': '171 lines fully read: four independent fields, compiled option metadata, DRAFT exact payload and caller save event. Ultimate SystemPermissions caller still pending at this snapshot.',
  'components/PageUiPermissionItemDialog.vue': '205 lines fully read: identity/editable labels/sort/operation rows, delete/save/preview events, independent footer buttons. Footer157 destructures shared FormDialog confirm as submit and cancel; these are valid slot-local callbacks, not undefined script identifiers.',
  'components/SettingsCompanyTab.vue': '217 lines fully read: four independent single-company fields, ISO validation, exact PATCH, refresh/retry/form Enter and native submit. Saving/manage guard absent from handler, not an asserted server bypass.',
  'components/SettingsDictionaryTab.vue': '176 lines fully read including105-162 reread: bounded first100 real dictionaries, existing-only label/sort/active fields, exact ID PATCH, modal cancel/save/form Enter.',
  'components/SettingsFileTab.vue': '111 lines fully read: positive safe explicitly selected employment, exact employee detail files tab link, no storage settings/file writes invented.',
  'components/UserCreateDialog.vue': '282 lines fully read in three ranges and validation/request rereads: explicit IAM provisioning, five independent fields, raw secret ephemeral only, optional selected employment not acting employee.',
  'components/PageEditDrawer.vue': '309 lines fully read1-100/101-210/211-309: three modes, compiled page identity, seven independent editable/reference fields, snapshot reset, exact save payload and distinct cancel/save.',
  'components/RolePageTree.vue': '244 lines fully read1-90/91-180/181-244: technical page/action checkboxes and search, directory tri-state display-only, exact parent callback and keyboard propagation.',
  'components/RoleUiPermissionTree.vue': '302 lines fully read1-100/101-200/201-302: compiled published-node cascade or static fallback, exact page+permission+operation, branch select/clear, independent three emitted updates.',
  'components/RoleAuthorizationDrawer.vue': '632 lines fully read; all tool-pruned gaps60-111/181-223/284-331/332-345 explicitly reread. Full load/catalog snapshot checks, exact grants and UI pairs, high-risk/removal/diff dialogs and single owner atomic PUT.',
  'pages/SystemPagePermissionWorkspace.vue': '64 lines fully read: page/capability/relations exact predicates, nested UI-permission route, two child callbacks and revocation clear. Child pages remain independently pending until their own full read.',
  'pages/SystemSettingsPage.vue': '112 lines fully read: five individual tabs and capability visibility, whitelist query/click and visible fallback; child calendar/parameter reviewed separately, not inferred full.',
  'workbench/MyTasks.vue': '196 lines fully read: server-own task props, own retry and exact workflow case link, due/SLA/error/empty branches, no client-generated task rows.'
}
for (const [path, notes] of Object.entries(full)) review.full(base + path, notes)
const own = (path, start, end) => ({ path: path.startsWith('frontend/') ? path : base + path, start_line: start, end_line: end })
const refs = (path, ranges) => ranges.map(range => typeof range[0] === 'string' ? own(range[0], range[1], range[2]) : own(path, range[0], range[1]))
const owner = [[501, 529]]
// Explicit callbacks below were read in full owners, not inferred from FULL/range overlap.
const completedOwners = {
  'components/PermissionCreateDialog.vue': { pending: 'OWNER_SYSTEM_PERMISSIONS_CALLBACK_REVIEW_PENDING', definitions: [['pages/SystemPermissionsPage.vue', 63, 81], ['pages/SystemPermissionsPage.vue', 383, 406]], callers: [['pages/SystemPermissionsPage.vue', 873, 879]] },
  'components/PageEditDrawer.vue': { pending: 'OWNER_SYSTEM_PAGES_CALLBACK_REVIEW_PENDING', definitions: [['pages/SystemPagesPage.vue', 394, 425]], callers: [['pages/SystemPagesPage.vue', 802, 811]] },
  'components/PageUiPermissionItemDialog.vue': { pending: 'OWNER_PAGE_UI_PERMISSION_CALLBACK_REVIEW_PENDING', definitions: [['pages/SystemPageUiPermissionsView.vue', 121, 182], ['pages/SystemPageUiPermissionsView.vue', 232, 303]], callers: [['pages/SystemPageUiPermissionsView.vue', 343, 343]] },
}
const workspaceOwners = {
  'event:show-related-permissions': { definitions: [['pages/SystemPagesPage.vue', 43, 47], ['pages/SystemPagesPage.vue', 323, 334]], callers: [['pages/SystemPagesPage.vue', 538, 558], ['pages/SystemPagePermissionWorkspace.vue', 49, 49]] },
  'event:open-ui-permissions': { definitions: [['pages/SystemPagesPage.vue', 43, 47]], callers: [['pages/SystemPagesPage.vue', 772, 783], ['pages/SystemPagePermissionWorkspace.vue', 26, 28], ['pages/SystemPagePermissionWorkspace.vue', 50, 50]] },
  'event:catalog-changed': null,
  'event:clear-related-page': { definitions: [['pages/SystemPermissionsPage.vue', 50, 53]], callers: [['pages/SystemPermissionsPage.vue', 624, 636], ['pages/SystemPagePermissionWorkspace.vue', 59, 59]] },
}
function mapped(path, line, tag, name, binding, expectation, definitions, callers, negative, options = {}) {
  const source = base + path
  const found = candidates.filter(slot => slot.source_path === source && slot.line === line && slot.tag === tag && (options.column === undefined || slot.column === options.column))
  if (found.length !== 1) throw new Error(`Expected one manually selected slot: ${source}:${line}:${tag}:${options.column ?? ''}; found ${found.length}`)
  const slot = found[0]
  let completion = completedOwners[path]?.pending === options.pending ? completedOwners[path] : null
  if (path === 'pages/SystemPagePermissionWorkspace.vue' && options.pending === 'INNER_PAGE_EVENT_EMITTER_REVIEW_PENDING') {
    completion = workspaceOwners[binding]
    if (binding === 'event:catalog-changed') completion = line === 44
      ? { definitions: [['pages/SystemPagesPage.vue', 43, 47], ['pages/SystemPagesPage.vue', 347, 360]], callers: [['pages/SystemPagePermissionWorkspace.vue', 51, 51]] }
      : { definitions: [['pages/SystemPermissionsPage.vue', 50, 53], ['pages/SystemPermissionsPage.vue', 301, 311]], callers: [['pages/SystemPagePermissionWorkspace.vue', 60, 60]] }
  }
  const pending = completion ? undefined : options.pending
  const d = refs(path, [...definitions, ...(completion?.definitions ?? [])])
  const c = refs(path, [...callers, ...(completion?.callers ?? [])])
  const cases = [p('Use an AI_TEST_20261226_R26_ synthetic actor/subject with exact page, UI/action capability and declared company business date; observe this one control only.', expectation), n(negative, 'Keep this individual failure/blocked/unknown state observable; no unauthorized business success, broad scope fallback, secret evidence or guessed row.')]
  if (options.boundary) cases.push(b(options.boundary, expectation))
  if (options.race) cases.push(r(options.race, 'Observe owning request, latest intentional state and stable idempotency/concurrency handling; do not infer a local success from late data.'))
  const unitId = review.add(source, line, slot.end_line, name, binding.startsWith('model:') ? 'field' : binding.startsWith('event:') ? 'event-control' : 'control', expectation, cases, {
    source_refs: [own(path, line, slot.end_line), ...d, ...c],
    exact_template_anchor: { path: source, line, column: slot.column, tag },
    independent_behavior_key: `${source}:${line}:${slot.column}:${binding}:${name}`,
    definition_refs: d,
    caller_refs: c,
    caller_chain_status: pending ?? 'LOCAL_DEFINITION_AND_EXACT_OWNING_REQUEST_REVIEWED',
    runtime_reachability: options.runtime ?? 'REGISTERED_CALLER_REVIEWED_OR_EXPLICIT_LOCAL_EMISSION',
    status: 'NOT_TESTED'
  })
  const key = `${source}|${line}|${slot.column}|${tag}`
  const existing = mappings.get(key) ?? { source_path: source, line, column: slot.column, tag, unit_local_ids: [], definition_refs: [], caller_refs: [], behavior: '', bindings_reviewed: [], reviewed_by: 'frontend-inventory', caller_chain_status: 'COMPLETE_FOR_THIS_CONTROL' }
  existing.unit_local_ids.push(unitId)
  existing.definition_refs.push(...d)
  existing.caller_refs.push(...c)
  existing.behavior += `${name}: ${expectation}\n`
  existing.bindings_reviewed.push({ binding, unit_local_id: unitId })
  if (pending) existing.caller_chain_status = pending
  if (options.runtime === 'TYPE_ONLY_IMPORT_NO_RUNTIME_RENDER_CALLER') existing.caller_chain_status = 'NO_RUNTIME_RENDER_CALLER'
  mappings.set(key, existing)
  return unitId
}
function display(path, start, end, name, expectation, definitions, callers, negative) {
  return review.add(base + path, start, end, name, 'read-only-field', expectation, [p('Use a real authorized server projection for this one field; no synthesized or real personal data.', expectation), n(negative, 'Show a safe readable missing/unknown/error state without assigning permissions or claiming business success.')], {
    source_refs: [own(path, start, end), ...refs(path, definitions), ...refs(path, callers)],
    semantic_slot_absent_reason: 'READ_ONLY_FIELD_OR_INTERPOLATION_IS_NOT_IN_VUE_AST_CONTROL_NODE_DENOMINATOR',
    caller_refinement_status: 'EXPLICIT_REFS_RECORDED_NOT_DYNAMICALLY_EXECUTED'
  })
}
function fields(path, rows, definitions, callers, options = {}) {
  for (const [line, tag, expression, name, expectation, negative] of rows) mapped(path, line, tag, name, `model:${expression}`, expectation, definitions, callers, negative, options)
}
function event(path, line, tag, name, eventName, expectation, definitions, callers, negative, options = {}) {
  return mapped(path, line, tag, name, `event:${eventName}`, expectation, definitions, callers, negative, options)
}
const edit = 'components/UserEditDialog.vue'
fields(edit, [
  [66, 'el-input', 'form.display_name', 'User display-name field', 'Trim nonempty display_name; PATCH selected user.id only, never change username/status/employee.', 'Empty or whitespace display name, selected user changed while modal remains open.'],
  [67, 'el-input', 'form.email', 'User optional email field', 'Trim optional email; blank becomesnull in selected user PATCH; backend email422 remains readable.', 'Invalid email/foreign user/empty email; no local success after422.'],
  [68, 'el-input', 'form.reason', 'User edit audit reason field', 'Trim reason and require at least3 characters before selected user PATCH.', 'Zero/two-character or whitespace-only reason.']
], [[15, 23], [29, 47]], [[43, 55]])
mapped(edit, 65, 'el-input', 'Read-only selected IAM username', 'control', 'Render props.user.username disabled; identity is not submitted as a mutable field.', [[9, 12]], [[43, 47]], 'Attempt username/status mutation; owning endpoint must reject dedicated status mutation.')
event(edit, 63, 'FormDialog', 'User edit close event', 'update:model-value', 'close() blocks while saving, otherwise emits false; reset derives props.user only when open watcher fires.', [[17, 27], [59, 59]], [[63, 63]], 'Close while saving or switch selected user without closing.')
event(edit, 63, 'FormDialog', 'User edit dialog confirm event', 'confirm', 'submit() guards selected user and saving, validates display/reason, invokes one PATCH and emits updated/close only after server response.', [[29, 57]], [[63, 63]], '403/422/DEDICATED_USER_STATUS_ENDPOINT; preserve visible error.', { race: 'Double confirmation or uncertain network retry on selected synthetic user.' })
event(edit, 64, 'BusinessForm', 'User edit Enter submit event', 'submit', 'BusinessForm Enter follows the same guarded submit(), not a separate status writer.', [[29, 57]], [[64, 64]], 'Enter with invalid display/reason or saving=true.')

const reset = 'components/UserResetPasswordDialog.vue'
fields(reset, [
  [70, 'el-input', 'form.new_password', 'Selected user new password field', 'At least12 characters; raw value only POST selected user/reset-password, never preset actor; success clears both secrets.', 'Short value or server maxlength/error; never put secret in evidence.'],
  [71, 'el-input', 'form.confirm_password', 'Selected user password confirmation field', 'Must equal new value; confirmation stays client-only and is cleared after successful reset.', 'Mismatch/empty confirmation; no POST.'],
  [72, 'el-input', 'form.reason', 'Selected user reset reason field', 'Trim >=3-character reason included with explicit selected user ID.', 'Two-character/whitespace-only reason.']
], [[14, 22], [28, 43]], [[46, 60]])
event(reset, 67, 'FormDialog', 'User reset close event', 'update:model-value', 'close() blocks while saving and emitsfalse otherwise; opening resets secrets/reason.', [[16, 26], [63, 63]], [[67, 67]], 'Close while saving; no secret persists to evidence.')
event(reset, 67, 'FormDialog', 'User reset dialog confirm event', 'confirm', 'One guarded selected user POST; conflict readable, success clears secret fields and emits reset/close.', [[28, 61]], [[67, 67]], 'Foreign user/403/conflict or duplicate submit.', { race: 'Same temporary selected user concurrently disabled/reset; do not touch preset credentials.' })
event(reset, 69, 'BusinessForm', 'User reset Enter submit event', 'submit', 'Enter reaches same guarded and validated reset endpoint, not own-account password change.', [[28, 61]], [[69, 69]], 'Invalid confirmation or saving=true Enter.')

const create = 'components/UserCreateDialog.vue'
fields(create, [
  [194, 'el-input', 'form.username', 'Explicit IAM username field', 'Trim username, ASCII letters/digits/dot/underscore/hyphen, nonempty and <=80; exact username included in explicit IAM provisioning.', 'Whitespace/Chinese/invalid punctuation/81-character/duplicate username.'],
  [208, 'el-input', 'form.email', 'Explicit IAM optional email field', 'Trim optional regex-valid email; blanknull; never auto-create employee or infer subject.', 'Invalid nonempty email.'],
  [223, 'el-input', 'form.displayName', 'Explicit IAM display-name field', 'Trim required display_name <=120; readable field_errors use snake display_name.', 'Empty/121-character display name or server422.'],
  [237, 'el-input', 'form.password', 'Explicit IAM initial password field', '12..1024 raw characters, no trim, explicit IAM POST only; do not persist secret to evidence.', '11/1025-character value, server422 or close/reopen; secret must not leak.']
], [[27, 46], [100, 132]], [[134, 173]])
event(create, 258, 'EmployeePicker', 'Optional explicit employment link field', 'update:model-value', 'Choose optional employmentId from picker, array reducedfirst/null; only selected link included in POST, never acting employee by default.', [[20, 20], [32, 38]], [[147, 149], [153, 155]], 'Stale/foreign/nonexistent employment or no selection; explicit IAM link command only.')
event(create, 177, 'FormDialog', 'User create close event', 'update:model-value', 'close() blocks while submitting; reset on reopen clears fields and secrets.', [[48, 69]], [[177, 189]], 'Close during pending write or reopen after failed write.')
event(create, 177, 'FormDialog', 'User create dialog confirm event', 'confirm', 'submit guards duplicate, validates independently, POST /v1/users exact payload and new request key, success emits created/close; no implicit employee creation.', [[100, 173]], [[177, 189]], 'Duplicate username/403/422 or uncertain response.', { race: 'Double click/uncertain retry of same synthetic username; owning endpoint must preserve single intent.' })
event(create, 191, 'BusinessForm', 'User create Enter submit event', 'submit', 'BusinessForm Enter follows same validation and POST, not a second IAM path.', [[134, 173]], [[191, 191]], 'Invalid field or submitting=true Enter.')

const health = 'components/AuditHealthPanel.vue'
event(health, 41, 'el-button', 'Readiness refresh button', 'click', 'load() fetches server /health/ready; status/checks server-owned,503 remains visible error.', [[8, 29]], [['api/audit.ts', 148, 160], [41, 41]], '503/missing required status/version; no fake backup or product PASS.', { race: 'Two refresh responses in reverse order; no sequence guard in this component.' })
event(health, 52, 'el-button', 'Readiness error retry button', 'click', 'Same actual readiness fetch, clears prior error before request and keeps failure readable.', [[16, 29]], [['api/audit.ts', 148, 160], [52, 52]], 'Repeated503 or403/error response.')
display(health, 57, 59, 'Readiness server status field', 'Ready only status===ready; status is not test-suite or deployment acceptance.', [[13, 14]], [['api/audit.ts', 148, 160]], 'Unknown/missing status or503.')
display(health, 60, 60, 'Readiness server version field', 'Display declared server version only; do not substitute local gitSHA.', [[10, 14]], [['api/audit.ts', 148, 160]], 'Missing/nonstring version.')
display(health, 61, 61, 'Readiness server probe-time field', 'Format server readiness.time in explicit company timezone; no guessed timestamp or checked_at field.', [[4, 5]], [['api/audit.ts', 141, 160]], 'Missing/malformed readiness.time.')
display(health, 64, 67, 'Readiness individual checks fields', 'For each server check exacttrue shows success, unknown/missing not success; retain safe names.', [[14, 14]], [['api/audit.ts', 148, 160]], 'False/stringtrue/missing check; no fabricated success.')

const company = 'components/SettingsCompanyTab.vue'
fields(company, [
  [142, 'el-input', 'draft.name', 'Single-company name field', 'Trim nonempty company name in exact single-company PATCH.', 'Blank/whitespace name.'],
  [145, 'el-input', 'draft.countryCode', 'Single-company country-code field', 'Exactly two ISO letters, trim and upper-case in PATCH.', 'One/three/nonletter country code.'],
  [148, 'el-select', 'draft.timezone', 'Single-company timezone field', 'Select one declared timezone string and submit exact value; owning company clock authority not local date.', 'Unknown/stale timezone selection.'],
  [153, 'el-input', 'draft.currencyCode', 'Single-company currency-code field', 'Exactly three ISO letters, trim and upper-case; no monetary conversion or currency float.', 'Two/four/nonletter currency code.']
], [[67, 101]], [['api/settings.ts', 195, 209], [131, 159]])
event(company, 113, 'el-button', 'Company profile refresh button', 'click', 'Load actual company profile and sync draft, reset prior save messages; not a calendar/file cross-write.', [[51, 65]], [['api/settings.ts', 184, 186], [113, 113]], '403/malformed profile/failed load.', { race: 'Edit draft while two loads complete outoforder; no sequence protection.' })
event(company, 128, 'el-button', 'Company profile retry button', 'click', 'Retry real profile read and show safe forbidden/error branch.', [[51, 65]], [['api/settings.ts', 184, 186], [128, 128]], 'Repeated403/error, no synthesized profile.')
event(company, 131, 'BusinessForm', 'Company profile Enter submit event', 'submit', 'Validates four fields then exact PATCH; handler lacks saving/canManage guard, backend must still deny after revocation.', [[67, 101]], [['api/settings.ts', 195, 209], [131, 159]], 'Enter while saving or manage capability revoked; never treat as authorization bypass.', { race: 'Repeated Enter during pending PATCH; observe owner duplicate/idempotency handling.' })
mapped(company, 157, 'el-button', 'Company profile native save button', 'control', 'Native submit reaches BusinessForm save; disabled withoutcanManage and loading reflects saving; server result needed before success copy.', [[67, 101]], [[131, 159], ['api/settings.ts', 195, 209]], 'Missingmanage capability, invalid codes or failed PATCH.')

const dictionary = 'components/SettingsDictionaryTab.vue'
event(dictionary, 98, 'el-button', 'Dictionary refresh button', 'click', 'Read existing dictionaries first100; total doesnot make visible rows a complete catalog.', [[35, 49]], [['api/settings.ts', 296, 315], [98, 98]], 'Morethan100 rows,403 or malformed response.', { race: 'Two list refreshes complete outoforder.' })
event(dictionary, 114, 'el-button', 'Dictionary retry button', 'click', 'Retry actual list and preserve safe forbidden/error state.', [[35, 49]], [['api/settings.ts', 296, 315], [114, 114]], 'Repeated403/error.')
event(dictionary, 130, 'el-button', 'Existing dictionary edit button', 'click', 'openEdit requires canManage and copies selected existing ID/type/code/label/sort/active; no new code/type creation.', [[51, 58]], [[130, 143], [71, 75]], 'No manage capability or stale selected row.')
fields(dictionary, [
  [147, 'el-input', 'draft.label', 'Existing dictionary label field', 'Trim nonempty label; PATCH existing selected ID only.', 'Blank/whitespace label or unknown dictionary ID.'],
  [148, 'el-input-number', 'draft.sortOrder', 'Existing dictionary sort field', 'Use numeric sortOrder in existing-only PATCH; no type/code alteration.', 'Fractional/negative/extreme sort and backend422.']
], [[51, 75]], [['api/settings.ts', 323, 344], [143, 153]])
event(dictionary, 149, 'el-checkbox', 'Existing dictionary active field', 'change', 'Boolean($event) sets draftactive then exact existing ID PATCH; server true-only read projection remains distinct.', [[51, 58], [60, 86]], [['api/settings.ts', 323, 344], [149, 149]], 'Unexpected checkbox event or inactive row, no fake enum.')
event(dictionary, 136, 'FormDialog', 'Dictionary dialog close event', 'update:model-value', 'Closing event clears editing when false; identity remains selected existing ID while open.', [[51, 58]], [[136, 143]], 'Close while saving or selected dictionary changed.')
event(dictionary, 136, 'FormDialog', 'Dictionary dialog confirm event', 'confirm', 'save checks editing/nonemptylabel, PATCHexactID and reloads after response; handler lacks own saving/canManage guard.', [[60, 86]], [['api/settings.ts', 323, 344], [136, 143]], 'Double confirm, revokedmanage or422.', { race: 'Change editing selected row while PATCH in flight, result uses reactive editing afterawait.' })
event(dictionary, 145, 'BusinessForm', 'Dictionary Enter submit event', 'submit', 'Enter invokes same existing-only save path; no create/second writer.', [[60, 86]], [['api/settings.ts', 323, 344], [145, 153]], 'Saving/revokedmanage/blanklabel Enter.')
event(dictionary, 152, 'el-button', 'Dictionary cancel button', 'click', 'Footer151 slot-local cancel calls FormDialog requestClose, blocked by confirmLoading; updatefalse clears editing, no dictionary write.', [[151, 152], ['frontend/src/shared/ui/FormDialog.vue', 52, 61]], [[136, 143], ['frontend/src/shared/ui/FormDialog.vue', 138, 140]], 'Cancel during saving or dirty overlay; no false dictionary success.')
event(dictionary, 153, 'el-button', 'Dictionary save button', 'click', 'Invokes exact existing-only save and owner PATCH, not a generic dictionary-create endpoint.', [[60, 86]], [['api/settings.ts', 323, 344], [153, 153]], '403/422/uncertainwrite; no audit success inferred.')

const file = 'components/SettingsFileTab.vue'
fields(file, [[39, 'EmployeePicker', 'employmentId', 'Files explicitly selected employee reference', 'Select positive safe employment using compact picker and captured company businessdate; no default acting employee.', 'Foreign/nonexistent/unsafe/nonpositive employment ID.']], [[1, 33]], [[39, 52]])
mapped(file, 47, 'router-link', 'Open selected employee files tab link', 'control', 'Require employee detail exact page/UI read, employee.read and document.read; link exact id/tabfiles; no global file/storage write API.', [[1, 33]], [[47, 52]], 'No selectedemployee, revoked document/detail UI grant, foreignemployee.')

const scope = 'components/RoleScopeEditor.vue'
const scopeCallers = [['components/RoleAuthorizationDrawer.vue', 459, 484], ['components/RoleAuthorizationDrawer.vue', 501, 529], ['components/RoleAuthorizationDrawer.vue', 585, 585], ['components/RoleAuthorizationDrawer.vue', 598, 598]]
event(scope, 93, 'el-select', 'Per-grant declared anchor-type field', 'update:model-value', 'Options only declared ORDER; change preserves grant_key and resetsfixed/emptykey/nullID. Parent updates exact row and owner atomic PUT.', [[20, 30], [65, 70]], scopeCallers, 'Undeclared anchor or two samecapability independent grants; server must reject invalid anchor.')
event(scope, 97, 'el-select', 'Per-grant fixed/dynamic mode field', 'update:model-value', 'Dynamic onlyCASE/PAYROLL_RUN, code-owned assigned_case/assigned_run withnullID; fixed preserves explicit ID/key.', [[24, 33], [54, 64]], scopeCallers, 'Dynamic organization/unknownresolver or dynamic plusconcreteID.')
event(scope, 110, 'DepartmentPicker', 'Per-grant fixed organization reference field', 'update:model-value', 'Fixed selected organization ID becomes anchor_key+anchor_id; today captured once; unavailable is UI-disabled but handler doesnot recheck unavailable.', [[29, 49]], scopeCallers, 'Missing/foreignorganization, unavailable flag, stalebusinessdate.', { boundary: 'Two grants same capability and different departments must remain independent.', race: 'Companytimezone/day changes while fixed picker remains mounted.' })
event(scope, 111, 'CasePicker', 'Per-grant fixed case reference field', 'update:model-value', 'Fixed selected owning case ID becomes key/ID; management actor is not default subject.', [[50, 53]], scopeCallers, 'Foreign/closed/nonexistent case or dynamic mode event.')
event(scope, 112, 'PayrollRunPicker', 'Per-grant fixed payroll run reference field', 'update:model-value', 'Fixed selected payroll run ID becomes key/ID; no runmember or published history mutation in picker.', [[50, 53]], scopeCallers, 'Foreign/nonexistent run or dynamic mode event.')
event(scope, 119, 'el-button', 'Add independent grant range button', 'click', 'Requires nonempty existing grants and notdisabled; emit capability, parent chooses unrepresented declared anchor and confirmsrisk.', [[71, 81]], [['components/RoleAuthorizationDrawer.vue', 442, 450], ...scopeCallers], 'No declared remaining anchor or disabledstate; no duplicate broad scope.')

const policy = 'components/RoleFieldPolicyEditor.vue'
event(policy, 44, 'el-select', 'Per-grant exact field-profile field', 'update:model-value', 'Composite grantkey|cap identity, P0-P3enum; parent updates exactrow and owner atomic PUT. Aboveceiling UI warns, server rejects; no client grant widening assumed.', [[6, 32]], [['components/RoleAuthorizationDrawer.vue', 485, 489], ['components/RoleAuthorizationDrawer.vue', 501, 529], ['components/RoleAuthorizationDrawer.vue', 586, 586], ['components/RoleAuthorizationDrawer.vue', 599, 599]], 'Unknownprofile/aboveceiling/disabled or two samecapability rows.', { race: 'Deep props reset while unsaved profile draft exists; baseline/changed display must remain coherent.' })
display(policy, 40, 49, 'Per-grant field-profile ceiling field', 'Exact capability field_profile_max normalizesP0-P3 and warnings compare currentprofile against ceiling; no mask/unmask capability derived.', [[20, 25]], [['components/RoleAuthorizationDrawer.vue', 60, 65]], 'Missing/unknown ceiling or duplicate capability anchors.')
display(policy, 40, 49, 'Per-grant changed-profile count field', 'Changed count compares exact composite baseline; originalProfiles influence baseline but profileOf reads grantprofile, requiring consistent reset.', [[15, 19], [22, 32]], [['components/RoleAuthorizationDrawer.vue', 586, 599]], 'Deep update/originalprofile mismatch or uncommitted draft lost.')

const tree = 'components/RolePageTree.vue'
fields(tree, [[174, 'el-input', 'query', 'Technical page/action search field', 'Trim locale-lowercase search over labels/exactpage/path/menu display text/cap/API; retain ancestors and expanded branches, never menu-group authorization.', 'Unknown term or duplicate labels with exactdistinctpage/action.']], [[41, 45], [118, 139]], [[174, 182]])
mapped(tree, 175, 'el-tree', 'Technical exact page/action tree hierarchy', 'control', 'Build published parent/directory labels plus assignablepages/actions; directories onlytri-state display, exactpagecode/actioncapability identities.', [[45, 117], [122, 139]], [['components/RoleAuthorizationDrawer.vue', 562, 590]], 'Cyclic/missing parent, duplicate exactcode or orphaned page; no inferred menu authority.')
mapped(tree, 185, 'el-checkbox', 'Directory read-only tri-state field', 'control', 'Disabled directory checkbox reports child page/action selectedcounts, never grants a directory capability.', [[97, 117]], [[185, 193]], 'Empty directory or mixed page/action grants, no synthetic directory grant.')
event(tree, 197, 'el-checkbox', 'Technical exact page selection field', 'change', 'Restore native checkbox, add/remove exact selectedpagecode sorted; parent derives read grants and exclusive-action-removal confirmation.', [[145, 152]], [['components/RoleAuthorizationDrawer.vue', 328, 353], ['components/RoleAuthorizationDrawer.vue', 365, 390], ['components/RoleAuthorizationDrawer.vue', 501, 529]], 'Disabledupdate/pausedunassignablepage/sharedcapability or detaildependency.')
event(tree, 215, 'el-checkbox', 'Technical exact action selection field', 'change', 'Restore checkbox and emit exactaction,pagecode,checked; parent adds read+action exactgrants, confirmsrisk or shared/service removal.', [[154, 158]], [['components/RoleAuthorizationDrawer.vue', 417, 441], ['components/RoleAuthorizationDrawer.vue', 501, 529]], 'Missingcapability/disabled/unknownrisk/sharedservice action removal.')
for (const line of [195, 213]) {
  event(tree, line, 'div', `Technical tree click propagation stop at${line}`, 'click', 'click.stop keeps checkbox/control click from triggering parent tree expansion; no business operation added.', [[195, 228]], [[175, 230]], 'Click label/checkbox must not toggle unrelated branch.')
  event(tree, line, 'div', `Technical tree keyboard propagation at${line}`, 'keydown', 'Stop nonEscape propagation; Escape remains available to owning overlay; no custom action hotkey.', [[160, 162]], [[line, line]], 'KeyboardSpace/Enter/Escape while checkbox focused.')
}

const uiTree = 'components/RoleUiPermissionTree.vue'
fields(uiTree, [[234, 'el-input', 'query', 'Exact UI permission tree search field', 'Trim search labels/pagecodes/key/detail/operation, preserve branchancestors; directory grouping is display-only.', 'Unknownterm or exactpermissionsameoperationonotherpage.']], [[33, 69], [162, 186]], [[234, 268]])
mapped(uiTree, 236, 'el-tree', 'Published exact UI permission cascade tree', 'control', 'Published nodesfilteredassignablepages plus directory ancestors; build exactpairs, suppress syntheticdirectoryentry; zero nodes fallsstaticACTIVEcompatibility path requiring server publication review.', [[38, 63], [110, 161], [169, 186]], [['roleTreeSelection.ts', 171, 291], ['components/RoleAuthorizationDrawer.vue', 205, 221], ['components/RoleAuthorizationDrawer.vue', 555, 555]], 'Empty/malformedui_nodes or pausedpublication; do not classifysourcefallbackasconfirmedbypass.')
event(uiTree, 247, 'el-checkbox', 'Exact published branch cascade field', 'change', 'Check/mixedstate toggles exactbranchtargets via applyRoleTreeChange and emits three separate exactdraft/page/UI updates.', [[188, 219]], [['roleTreeSelection.ts', 293, 356], ['components/RoleAuthorizationDrawer.vue', 354, 369], ['components/RoleAuthorizationDrawer.vue', 501, 529]], 'Disabledselect, pausedbranch or grantabilityfirstwins duplicateexacttarget.')
event(uiTree, 256, 'el-button', 'Clear exact UI branch button', 'click', 'Clear branch exacttargets including existingpaused selections; disabled parent blocks; no unrelatedpermissionoperation removed.', [[209, 225]], [['roleTreeSelection.ts', 322, 346], ['components/RoleAuthorizationDrawer.vue', 354, 369], ['components/RoleAuthorizationDrawer.vue', 501, 529]], 'Disabledstate/paused-onlybranch; preserve unrelatedtarget.')
event(uiTree, 274, 'el-checkbox', 'Compatibility explicit page entry field', 'change', 'togglePage onlyexplicit pageentry sortedunique; operationderiveddisplay separate; doesnot grant allsamepageoperations.', [[88, 98]], [['components/RoleAuthorizationDrawer.vue', 365, 369], ['components/RoleAuthorizationDrawer.vue', 501, 529]], 'Emptyuicatalog/pausedpage/disabled; backend whitelist remains authority.')
event(uiTree, 280, 'el-checkbox', 'Compatibility exact permission-operation field', 'change', 'Add/remove exactpermission_key/operation only, deleteemptyselection and emit sortedops; parent derives displaypage butnot otherops.', [[34, 37], [99, 108]], [['components/RoleAuthorizationDrawer.vue', 354, 369], ['components/RoleAuthorizationDrawer.vue', 501, 529]], 'Unsupportedoperation/duplicatepermission/stalepublishedcatalog/disabled.')

const authorization = 'components/RoleAuthorizationDrawer.vue'
event(authorization, 542, 'FormDrawer', 'Role authorization drawer close event', 'update:model-value', 'Emit exactopen false/true; watcher incrementsgeneration onclose and clears loaded/pendingdialogs; shared dirty close guard remains independent.', [[18, 23], [530, 538]], [[542, 542]], 'Close while saving/dirty or older load returns afterclose.')
event(authorization, 546, 'el-button', 'Role authorization catalog retry button', 'click', 'load reads same roleauthorization/pagecatalog/caps/roledetail, version-complete snapshotguard; stale generation/open response ignored.', [[189, 312]], [[546, 546]], 'Partial/mismatchedcatalog/grants invalid/403; loadedfalse prevents atomicwrite.', { race: 'Switch rolecode or close while four requests/registeredowner/orgread pending.' })
event(authorization, 555, 'RoleUiPermissionTree', 'Role exact UI selections update event', 'update:model-value', 'setUiPermissions blocks editablefalse, updates exactdraft and operationderiveddisplaypage; no secondwriter.', [[163, 179], [354, 358]], owner, 'Disabledparent/unsupportedexactpair; serverwhitelistvalidation remains.')
event(authorization, 555, 'RoleUiPermissionTree', 'Role explicit pagecodes update event', 'update:page-codes', 'onUiPageCodes removes operationderivedpages from explicitpagecodes; display usesunion; exactownerpayload pages remains explicit only.', [[163, 179], [365, 369]], owner, 'Removingderivedpage mustnot drop explicit unrelatedpage.')
event(authorization, 555, 'RoleUiPermissionTree', 'Role atomic exact tree draft update event', 'update:draft', 'setRoleTreeDraft copies exactUI operations/pages and derivesdisplay; editablefalse blocks.', [[359, 364]], owner, 'Duplicate/emptyoperations, stale tree or editablefalse.')
fields(authorization, [[558, 'el-collapse', 'technicalOpen', 'Compatibility technical authorization expansion field', 'Only expands collapsed administrator technical grant view; doesnot grant page/action/scope.', 'Unknowncollapsevalue; no capability automaticallywritten.']], [[27, 27]], [[558, 594]])
event(authorization, 562, 'RolePageTree', 'Role technical page-update event', 'update:model-value', 'onPages protects shared/service capabilities, requests exactpage removal confirmation onlywhenownershipcomplete/exclusive; no blanketcap deletion.', [[314, 353], [370, 390]], owner, 'Incompleteaction/serviceownership or sharedreadcapability.')
event(authorization, 562, 'RolePageTree', 'Role technical action-update event', 'toggle-action', 'actionToggle adds exactaction+read grant and riskconfirmation; removingrequiredreadcap blocks, shared/service actionprompts.', [[397, 441]], owner, 'Unknown/highrisk action, sharedcapability or serviceownership unavailable.')
event(authorization, 575, 'el-button', 'Per-node grant scope/profile expansion button', 'click', 'Toggle editingNode exactnodeID, displaythat capability grantrows only; no grantchange from expansion.', [[53, 53], [71, 79]], [[575, 586]], 'Samecapmultipleanchors or stale node, no unrelatedgrants shown.')
for (const line of [585, 598]) {
  event(authorization, line, 'RoleScopeEditor', `Role exact anchor-update event at${line}`, 'update-anchor', 'updateGrant matches stablegrantkey, resets fixed/dynamic shape and correctobject family, keepsdifferentanchors independent, incrementsdraftrevision.', [[459, 484]], owner, 'Unknownresolver/nonpositiveID/duplicatecapanchors/foreignscope; owningserverreject.')
  event(authorization, line, 'RoleScopeEditor', `Role add-anchor event at${line}`, 'add-anchor', 'Add one unrepresented declaredanchortype, high/unknownrisk confirmation beforedraft; no new broadSELF businessgrant inferred.', [[442, 450]], owner, 'Noremainingdeclaredtype or duplicatedanchor; dynamiceligibility enforcedbeforewrite.')
}
for (const line of [586, 599]) event(authorization, line, 'RoleFieldPolicyEditor', `Role exact field-profile update event at${line}`, 'update-field-profile', 'Update exactgrantkey or sole matchingcaprow only; incrementrevision, serverfieldceiling retainsauthority.', [[485, 489]], owner, 'Unknown/aboveceilingprofile or multiple samecaprows withoutkey.')
fields(authorization, [[602, 'FormDialog', 'pageRemovalPrompt', 'Role exclusive page-removal prompt visibility field', 'Prompt onlywithpending exclusivecapabilities, independent visibility; canceldoesnotapplyremoval.', 'Close/cancelwithpendingorconcurrentrolechange.']], [[28, 29], [328, 353]], [[383, 390], [602, 602]])
event(authorization, 602, 'el-button', 'Keep pages and actions button', 'click', 'Set pageRemovalPromptfalse and pendingRemovalnull, no grant/pagewrite.', [[28, 29]], [[602, 602]], 'Cancelpendingremoval whiledraftchanged.', { column: 224 })
event(authorization, 602, 'el-button', 'Confirm exclusive page/action removal button', 'click', 'Remove pendingexclusivecapabilities only then applyexacttechnicalpages; shared/serviceunknowncapabilities neverblanketremoved.', [[383, 390]], owner, 'Stalependingremoval/sharedcapability; observeexactdiff.', { column: 309 })
fields(authorization, [[603, 'FormDialog', 'highRiskDialogOpen', 'Role high-risk confirmation visibility field', 'ComputedopenfromhighRiskPending; closingclears pending, doesnotapplygrant.', 'Close/cancel withoutconfirmedgrant.']], [[50, 52], [397, 415]], [[603, 606]])
event(authorization, 605, 'el-button', 'Cancel high-risk grant button', 'click', 'Set computedopenfalse and clearpending; no grantapplication.', [[50, 52]], [[605, 605]], 'Cancelunknown/highriskdraft.', { column: 29 })
event(authorization, 605, 'el-button', 'Confirm selected high-risk grant button', 'click', 'Record fingerprint cap|mode|anchortype thenpending.apply; object/key/profile notinfingerprint, scope-change confirmation granularity sourcecandidate.', [[115, 121], [451, 457]], owner, 'Changefixedobject/fieldprofileaftersamefingerprintconfirmed; no assumedserverbypass.', { column: 128 })
fields(authorization, [[607, 'FormDialog', 'actionRemovalOpen', 'Role shared/service action removal visibility field', 'ComputedopenfromactionRemoval; closingclearspending, no capabilityremoved.', 'Closewithoutconfirmationorownershipunavailable.']], [[54, 55], [417, 441]], [[607, 613]])
event(authorization, 612, 'el-button', 'Keep shared/service action grants button', 'click', 'ClearactionRemovalcomputedopen, retainallgrants.', [[54, 55]], [[612, 612]], 'Cancelwithshared/servicecapability.', { column: 29 })
event(authorization, 612, 'el-button', 'Confirm exact shared/service capability removal button', 'click', 'Ifpendingexists remove exactlyitscapability acrossanchors andconfirmedriskkeys, preserveothers.', [[436, 441]], owner, 'Missingpending/stalerole/foreigncapability.', { column: 91 })
fields(authorization, [[614, 'FormDialog', 'diffOpen', 'Role authorization atomic-diff preview visibility field', 'Onlyvalidatedchangeddraftandriskconfirmationopensdiff; close retainsdraft; role/catalogversions visible.', 'Nochanges/invaliddynamic/fixedanchor or canceledrisk.']], [[30, 30], [491, 500]], [[614, 618]])
event(authorization, 617, 'el-button', 'Continue editing role authorization button', 'click', 'diffOpenfalse withoutsaving; retain exactdraft forreview.', [[30, 30]], [[617, 617]], 'Cancelpreviewduringpendingwrite isdisabled.', { column: 29 })
event(authorization, 617, 'el-button', 'Confirm one owner atomic role authorization button', 'click', 'Guard saving/loaded/snapshot/open/rolecode/editable; PUT exactversions/pages/UI and onlychangedcapabilities, revision/generationignorelatesuccess; conflictpreservesdraft.', [[501, 529]], [[617, 617]], '403/409/partialcatalog/duplicateconfirm; no broadwritefromincompletecatalog.', { column: 101, race: 'Edit other enableddraft controls while atomicPUT pending; stale revision doesnot baseline/emit success, expectedversionmustrefresh.' })
event(authorization, 621, 'el-button', 'Close role authorization footer button', 'click', 'Sharedslotcancelinvokesowningdirty-closeflow; disabledwhilesaving.', [[542, 542]], [[621, 621]], 'Dirtyclosecancel or pendingwrite.', { column: 69 })
event(authorization, 621, 'el-button', 'Request role authorization save button', 'click', 'Onlyeditable and loaded/snapshotvalid; requestSave validates exactdynamicresolver/nullID/fixedID, confirmsunconfirmedrisk thenopensdiff.', [[491, 500]], [[621, 621], [501, 529]], 'Invalidanchor/shapebusinessSELF/nochanges/unknownrisk.', { column: 129 })

const permission = 'components/PermissionCreateDialog.vue'
const pendingPermission = { pending: 'OWNER_SYSTEM_PERMISSIONS_CALLBACK_REVIEW_PENDING' }
fields(permission, [
  [106, 'el-select', 'form.code', 'Compiled permission code field', 'Choosecodefromcompiledresources; labels/modules auto-fillonlyblank, callerDRAFTpayload includescodeandcatalogversion; submitdoesnotexplicitlycheckmembershipagain.', 'Unknown/stalecodeorchangedcompiledselection.'],
  [127, 'el-input', 'form.name', 'Permission Chinese-name field', 'Trim requiredname_zh, preserveuserenterednamewhencodeselectionchanges.', 'Blanknameornamefromoldselectedcode.'],
  [137, 'el-input', 'form.module', 'Permission module-code field', 'Trim requiredmodule_code; defaultonlyblank, no moduleauthorityfrommenu.', 'Blank/unknownmoduleoroldselectionmodule.'],
  [146, 'el-input', 'form.reason', 'Permission creation reason field', 'Trim nonemptyreason inDRAFTsaveemit, owningparentmustvalidate/audit.', 'Blankreason/403/409parentwrite.']
], [[32, 71]], [[78, 90]], pendingPermission)
event(permission, 94, 'FormDialog', 'Permission create overlay close-update event', 'update:model-value', 'Emit exactmodelvalue; explicitcloseguardsaving butdirectoverlayupdateforwards; shareddirtyguardisindependent.', [[27, 30], [49, 62], [73, 76]], [[94, 104]], 'Dirty/pendingclosewithoutsafeparenthandling.', pendingPermission)
mapped(permission, 104, 'BusinessForm', 'Permission create form coordination control', 'control', 'Fourfieldmodel/disabledsaving, no@submit; onlyexplicitfooter save emitsDRAFT.', [[32, 47], [78, 90]], [[104, 156]], 'Enter mustnotinventalternatewrite; nohandlerpresent.', pendingPermission)
event(permission, 159, 'el-button', 'Permission create cancel button', 'click', 'closeguardsavingthenemitsfalse; noDRAFTsave.', [[73, 76]], [[159, 159]], 'Cancelwhilesavingorunsavedfields.', pendingPermission)
event(permission, 160, 'el-button', 'Permission create save button', 'click', 'submitguardsavingandfourrequiredfields; emitcode/name/module/DRAFT/catalogversion/reason tooneparentowner.', [[78, 90]], [[160, 160]], 'Unknowncode/blankfield/403/409parent.', pendingPermission)

const pageEdit = 'components/PageEditDrawer.vue'
const pendingPage = { pending: 'OWNER_SYSTEM_PAGES_CALLBACK_REVIEW_PENDING' }
fields(pageEdit, [
  [191, 'el-select', 'form.resource', 'Create-page compiled registered resource field', 'Create-pageonlyexactregisteredpagecode; identityroute/component/readcode copiedcompiledentry, notfree-formpermission.', 'Unknownresource/stalecatalog/directorymode.'],
  [217, 'el-input', 'form.name', 'Page/directory Chinese-name field', 'Trimname_zh; footerrequirednonempty, create/editpayload preservesmodeandversions.', 'Blanknameoroversized160characters.'],
  [227, 'el-select', 'form.parentId', 'Page/directory explicit parent reference field', 'Select existingdirectoryIDorrootnull; menuparentisdisplaystructure, nota scopegrant.', 'Cycle/self/nonexistentparentorNumberinvalidoption.'],
  [245, 'el-input-number', 'form.sortOrder', 'Page/directory sort-order field', 'Numeric0..100000UIrange, exactsort_orderpayload.', 'Negative/fractional/oversizedsort_order.'],
  [255, 'el-input', 'form.icon', 'Page/directory icon-key field', 'Trim optionalicon_key, blanknull; defaultDocumentonlynewcompiledpageblank.', 'Unknowniconorover64characters.'],
  [264, 'el-switch', 'form.menuVisible', 'Page/directory menu-visible field', 'Exactmenu_visibleboolean onlydisplaymenu; hidingdoesnotdisablelegitimatedeep link.', 'Hiddenmenuwithvaliddeep link; mustnotbeusedasauthorizationgate.'],
  [269, 'el-input', 'form.description', 'Page optional description field', 'Trim optionaldescription, blanknull; pageedit/createpageonly, directorycreateomitsdescription.', 'Whitespace/over2000charactersorwrongmode.']
], [[42, 69], [76, 122]], [[129, 174]], pendingPage)
event(pageEdit, 178, 'FormDrawer', 'Page edit drawer close-update event', 'update:model-value', 'Forwardexactmodelvalue; shareddirtycloseandexplicitcancelguardsavingremainindependent.', [[37, 40], [60, 69]], [[178, 189]], 'Dirtyclose/pendingwrite.', pendingPage)
mapped(pageEdit, 189, 'BusinessForm', 'Page edit form coordination control', 'control', 'Oneformmodel with disabledsaving, no@submit; explicitfooterinvokeonly.', [[42, 50], [129, 174]], [[189, 278]], 'Enter cannotinventarbitraryresourcewrite.', pendingPage)
event(pageEdit, 281, 'el-button', 'Page edit cancel button', 'click', 'closeguardsavingthenemitsfalse; nopage/menuwrite.', [[124, 127]], [[281, 281]], 'Cancelwhilesaving/dirty.', pendingPage)
event(pageEdit, 282, 'el-button', 'Page edit mode-specific save button', 'click', 'Editexpectedversion/catalog+mutablemetadata; directorycreationexactDIRECTORY; pagecreationcopiescompiledimmutableidentity. Singleparentsaveemit.', [[129, 174]], [[282, 290]], 'Stalecatalog/unknownresource/cycleparent/403/409.', pendingPage)
for (const [line, name, field] of [[209, 'Compiled page route path field', 'path'], [210, 'Compiled page component-key field', 'component_key'], [211, 'Compiled page required-read-code field', 'required_read_code']]) display(pageEdit, line, line, name, `Displayselectedregisteredresource.${field}readonly; cannoteditpageidentityorgrantreadfrommenu.`, [[52, 54]], [[158, 173]], 'Unknownregisteredresourceorlegacycustomidentity.')

const item = 'components/PageUiPermissionItemDialog.vue'
const pendingItem = { pending: 'OWNER_PAGE_UI_PERMISSION_CALLBACK_REVIEW_PENDING' }
fields(item, [
  [171, 'el-input', 'form.permission_key', 'Page UI permission immutable identity field', 'Trimpermission_key; editableonlycreate, requiredcreate; declaredcandidate/currentitemselection. Parentcompiledwhiteliststillpending.', 'Unknownkey/duplicatekey/editattemptimmutableidentity.'],
  [174, 'el-input', 'form.label', 'Page UI permission label field', 'Trim label, blankorunchangednullsoowningserverdefaultretained.', 'Whitespace/unchangedlabel/unknowncustommetadata.'],
  [177, 'el-input', 'form.responsibility', 'Page UI permission responsibility field', 'Trim responsibility, blankorunchangednull; noauthorityderivedfromdescription.', 'Whitespace/unchangedresponsibility.'],
  [180, 'el-input-number', 'form.sort_order', 'Page UI permission sort-order field', 'Number(sort_order)||0, servermustenforceintegerrange.', 'Fractional/negative/NaNsort.'],
  [185, 'el-input', 'operation.operation_key', 'Page UI exact operation-key field', 'Eachoperationrowtrimexactkey, emptyfiltered; createatleastoneoperation, noexplicitduplicatecheck.', 'Empty/duplicate/unsupportedoperationkey.'],
  [186, 'el-input', 'operation.label', 'Page UI operation-label field', 'Trimoperationlabel, blanknull; exactrowkeyseparatefromdisplaylabel.', 'Whitespace/duplicateoperationdifferentlabel.']
], [[60, 68], [74, 124]], [[127, 136]], pendingItem)
event(item, 144, 'FormDialog', 'Page UI permission overlay close-update event', 'update:model-value', 'Forwardmodelvalue; independentview/delete/create/editmodeguardanddirtyoverlay.', [[37, 58], [74, 88]], [[144, 156]], 'Closependingwriteorview/deletewithstaleitem.', pendingItem)
event(item, 144, 'FormDialog', 'Page UI permission dialog confirm event', 'confirm', 'Viewconfirmcloses; othermodeconfirm emitsdelete orvalidatedcreatesave/exactinput; noownpendingguardinconfirm.', [[100, 140]], [[144, 156]], 'Doubleconfirm/unknownmode/invalidcreateorparent403.', pendingItem)
mapped(item, 169, 'BusinessForm', 'Page UI permission form coordination control', 'control', 'Exactform/readOnly/saving state, no@submit; doesnotinventparentpermissionwrite.', [[60, 88]], [[169, 194]], 'Enterwithoutdeclaredsubmitorreadonlyedit.', pendingItem)
event(item, 187, 'el-button', 'Remove one exact UI operation row button', 'click', 'Removeonlyselectedindexandclearoperationerror; noatomicserverdeleteuntilparentconfirmswholeinput.', [[95, 98]], [[100, 113], [187, 187]], 'Staleindex/readOnly/pendingwriteorlastrowremoval.', pendingItem)
event(item, 189, 'el-button', 'Add one UI operation draft row button', 'click', 'Appendemptykey/labelfordraftonly; createvalidationrequiresnonemptykey, servercompiledwhitelistremains.', [[90, 93]], [[100, 124], [189, 189]], 'Duplicateoperation/readonly/pendingwrite.', pendingItem)
event(item, 158, 'el-button', 'Page UI permission footer cancel button', 'click', 'Footer157 slot-local cancel calls FormDialog requestClose; confirmLoading/dirty block safely, updatefalse forwarded, no permission delete/write.', [[157, 158], ['frontend/src/shared/ui/FormDialog.vue', 52, 61]], [[154, 154], ['frontend/src/shared/ui/FormDialog.vue', 138, 140]], 'Cancelwithdirty/savingitem; no successful deletion inferred.', pendingItem)
event(item, 159, 'el-button', 'Page UI permission footer save button', 'click', 'Footer157 aliases FormDialog slot confirm as submit; emits confirm to155 then viewclose/confirm()validated save/delete. Valid lexical callback, not an undefined script handler.', [[127, 136], [155, 159], ['frontend/src/shared/ui/FormDialog.vue', 138, 140]], [[155, 155]], 'Doubleclick/loading/invalidcreateorparent403; server result required.', pendingItem)

const matrix = 'components/RoleActionMatrix.vue'
const sourceOnly = { runtime: 'TYPE_ONLY_IMPORT_NO_RUNTIME_RENDER_CALLER', pending: 'NO_RUNTIME_RENDER_CALLER' }
event(matrix, 50, 'el-button', 'Source-only select all safe page actions button', 'click', 'Onlynormalrisk andcurrentlyzero grantcount selected; unknown/highriskexcluded. Componentonlytypeimported, noMCPpageinvented.', [[16, 41]], [[50, 54]], 'Unknown/highrisk/disabledaction or noactualruntimecaller.', sourceOnly)
event(matrix, 52, 'el-checkbox', 'Source-only exact action checkbox field', 'change', 'Emitexactaction,checked,pagecodewhenenabled; catalogrisknotlabelauthority. Actualruntimecallerunresolved.', [[25, 40]], [[52, 54]], 'Disabled/emptyexactkey/capabilityorunknownrisk.', sourceOnly)
display(matrix, 53, 53, 'Source-only action risk label field', 'Riskreadfromcapabilitycatalogexactcode, unknownrequiresindividualconfirmation, notfromactionlabel.', [[28, 39]], [[53, 53]], 'Missing/unknownriskcode.')
display(matrix, 54, 54, 'Source-only action grant-row count field', 'Countindependentgrantswithsamecapability, notjustpagecheckbox.', [[29, 29]], [[54, 54]], 'Twosamecapabilitydifferentanchorsorzero.')

const settings = 'pages/SystemSettingsPage.vue'
event(settings, 85, 'el-tabs', 'Settings whitelist tab-change event', 'tab-change', 'selectTabwhitelistsname, replacequerytab; currentTabvisiblefallbackenforcescapabilitytabs; fileinsideoverallcanOpenonly.', [[14, 20], [26, 68]], [[85, 103]], 'Unknownquerytab/arraytab/revokedcapability; nohiddenchildopened.')
const settingsChildReviews = {
  calendar: { definitions: [['components/SettingsCalendarTab.vue', 25, 27], ['components/SettingsCalendarTab.vue', 115, 129], ['components/SettingsCalendarTab.vue', 181, 220], ['api/settings.ts', 134, 158]], callers: [[100, 100], ['components/SettingsCalendarTab.vue', 226, 232], ['components/SettingsCalendarTab.vue', 489, 507]] },
  parameter: { definitions: [['components/SettingsParameterTab.vue', 22, 24], ['components/SettingsParameterTab.vue', 101, 132], ['components/SettingsParameterTab.vue', 134, 221], ['api/settings.ts', 217, 281]], callers: [[102, 102], ['components/SettingsParameterTab.vue', 223, 227], ['components/SettingsParameterTab.vue', 337, 421]] },
}
for (const [name, expectation] of [
  ['company', 'Onlysystem.settings.managevisible; renderonecompanyprofiletab.'],
  ['calendar', 'Onlytime.calendar.readvisible; renderownercalendarcomponent, actualpublishindependent.'],
  ['dictionary', 'Onlysystem.dictionary.managevisible; renderexisting-onlydictionarytab.'],
  ['parameter', 'system.parameter.manageORplatform.feature.managevisible; eachowningwriteindependent.'],
  ['file', 'FiletabvisibleonlyinsideoverallcanOpen; thenemployee/detail/documentexactgatelink, nofilewrites.']
]) mapped(settings, 91, 'el-tab-pane', `Settings ${name} individual tab declaration`, `control:${name}`, expectation, [[14, 20], [54, 68], ...(settingsChildReviews[name]?.definitions ?? [])], [[91, 103], ...(settingsChildReviews[name]?.callers ?? [])], 'Tabnotvisible/invalidqueryorowningchild403; noauthorityfromtablabel.')

const workspace = 'pages/SystemPagePermissionWorkspace.vue'
const pendingWorkspace = { pending: 'INNER_PAGE_EVENT_EMITTER_REVIEW_PENDING' }
event(workspace, 44, 'SystemPagesPage', 'Page workspace select exact related-page event', 'show-related-permissions', 'relatedPagecopyexactchildselection; relationsrequirepermissionreadpluscatalogorpageconfigureaction; capabilityrevocationclear.', [[13, 32]], [[44, 52]], 'Noiam.permission.read/revokedrelatedrights orstalechildselection.', pendingWorkspace)
event(workspace, 44, 'SystemPagesPage', 'Page workspace open exact nested UI-permission event', 'open-ui-permissions', 'openUiPermissions routesnamednestedchildwithpageCode only; parentroutecap/UIguardsremainindependent.', [[24, 28]], [[44, 52]], 'Nonexistent/pausedpageorunconfiguredUIchild; nofallbackallcatalog.', pendingWorkspace)
event(workspace, 44, 'SystemPagesPage', 'Page workspace permission-refresh event', 'catalog-changed', 'IncrementpermissionsRefreshonlyafterrealchildemission; nopagewriteinvented.', [[22, 23]], [[44, 52]], 'Childwritefailedorlateemission.', pendingWorkspace)
event(workspace, 54, 'SystemPermissionsPage', 'Permission workspace clear exact relation event', 'clear-related-page', 'SetrelatedPagenull; doesnotdeletepage/permissionorgrant.', [[20, 23]], [[54, 62]], 'Clearafterpermissionrevoked; noserverdelete.', pendingWorkspace)
event(workspace, 54, 'SystemPermissionsPage', 'Permission workspace pages-refresh event', 'catalog-changed', 'IncrementpagesRefreshonlyonchildemission; notanindependentpagepublisher.', [[22, 23]], [[54, 62]], 'Late/failedchildwrite.', pendingWorkspace)

const tasks = 'workbench/MyTasks.vue'
event(tasks, 74, 'el-button', 'Own tasks error retry button', 'click', 'Emitretryonly; Workspaceparentown-tasksAPIreload, noassigneeorbusinessSELFselector.', [[1, 45]], [['workbench/api.ts', 60, 73], [74, 74]], 'Noown-taskcapability/error; nofakeempty/success.')
mapped(tasks, 90, 'RouterLink', 'Own task exact case detail link', 'control', 'casePath=/workflow/cases/{servercaseID}; tasklinknotnewauthority, routeguard/serverowncaseAPIauthorize.', [[1, 45]], [['workbench/api.ts', 24, 73], [90, 112]], 'Foreign/nonexistent/closedcaseorrevokedroutepage; notclient-guessedtaskrows.')

review.risk(base + 'components/SettingsCompanyTab.vue', 67, 101, 'save() lacks saving/canManage guard; BusinessForm Enter can reach it independently of disabled native footer button.', 'Revokemanageafterload and repeatedEnter while pending syntheticcompanyPATCH; server403/idempotency required, not assertedauthorizationbypass.')
review.risk(base + 'components/SettingsDictionaryTab.vue', 60, 86, 'save() lacks saving/canManage guard and rereads reactive editing afterawait; changed selectedrow/close may corruptsuccesscopy or race.', 'Repeatedsave/revokedcapability/switchdictionarywhilepending; exactselectedIDandlateststate/nofalseauditcopy.')
review.risk(base + 'components/RoleUiPermissionTree.vue', 38, 154, 'Empty published ui_nodes selects static fallback markedACTIVE/configured/grantable; RoleAuthorization loaded snapshot doesnot require nonemptyvalidui_nodes.', 'Controlledvalidsnapshotwithemptyuinodes/pausedpublication; observe exacttree/runtime and serverwhitelist rejection; notconfirmedsecondIAMorbypass.')
review.risk(base + 'components/RoleAuthorizationDrawer.vue', 68, 116, 'Highrisk confirmation fingerprint ignores anchor_id/key/profile and addedHighRisk compares stablegrant_key; existinghighrisk scopechangedretainsoldkey and maynot requestnewconfirmation.', 'Syntheticexistinghighrisk grantfixedscopeA→B andprofilechange; verify required businessconfirmation and backendauthorization, noassumedprivilegeescalation.')
review.risk(base + 'components/RoleAuthorizationDrawer.vue', 501, 558, 'Other enabled draft controls can change draftRevision during atomicPUT; late success isignoredwithoutreload/baseline, oldexpectedversionmay remain.', 'EditexactUI/scopewhilepending atomicPUT, inspect server persisted snapshot, latestdraft/conflict/refetch; do not callsource-local suppression a successful rollback.')
review.risk(base + 'components/RoleFieldPolicyEditor.vue', 15, 32, 'Deep prop watcher resets drafts and baseline while profileOf reads grantprofile; originalProfiles may create changed-count mismatch/lost draft.', 'Twoindependentgrantanchors, parentdeepupdate/originalprofilechangewhileediting; verify latestprofile/count/preservedinput.')
review.risk(base + 'components/RoleScopeEditor.vue', 29, 49, 'Fixed organization picker captures company today once; handler doesnotrecheck orgUnitsUnavailable though UI disables it.', 'Companytimezone/date rollover and orgreference403 fixture; exactowner fixedscope write mustrejectunauthorized/stale reference.')
review.save()
const output = { schema_version: 1, audit: 'R26', status: 'IN_PROGRESS', dynamic_status: 'NOT_TESTED', note: 'Explicit human controls only; pending owning callbacks/unresolved handlers never become completed through file FULL or range overlap. One node may link multiple independent units; read-only fields are separate units outside AST node denominator.', slots: [...mappings.values()] }
writeFileSync(resolve(root, 'reviewed-slot-mappings.json'), JSON.stringify(output, null, 2) + '\n')
console.log(JSON.stringify({ manual_slot_tuples: output.slots.length, owner_or_handler_pending: output.slots.filter(slot => slot.caller_chain_status !== 'COMPLETE_FOR_THIS_CONTROL').length }, null, 2))
