import { readFileSync, writeFileSync } from 'node:fs'
import { createReview, positive, negative } from './review-ledger.mjs'

const out = 'docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/'
const review = createReview('NATIVE', 'core-views-import-native-completion')
const slots = JSON.parse(readFileSync(out + 'semantic-slots.json', 'utf8')).slots
const ast = JSON.parse(readFileSync(out + 'ast-reference.json', 'utf8')).files
const maps = new Map()
const properties = []
const ref = (path, start, end = start) => ({ path, start_line: start, end_line: end })
const rr = ranges => ranges.map(([path, start, end]) => ref(path, start, end ?? start))
const component = name => 'frontend/src/components/' + name + '.vue'
const view = name => 'frontend/src/views/' + name + 'View.vue'
function fn(path, name) {
  const matches = ast.find(file => file.path === path)?.functions.filter(item => item.name === name) ?? []
  if (matches.length !== 1) throw new Error(`Human named declaration must resolve once: ${path}:${name}`)
  return [path, matches[0].line, matches[0].end_line]
}
function opening(path, line, tag) {
  const matches = slots.filter(slot => slot.source_path === path && slot.line === line && slot.tag === tag)
  if (matches.length !== 1) throw new Error(`Human native tuple must resolve once: ${path}:${line}:${tag}`)
  const slot = matches[0]; const text = readFileSync(path, 'utf8')
  if (text.slice(slot.offset, slot.offset + tag.length + 1) !== '<' + tag) throw new Error(`Literal opening mismatch ${path}:${line}`)
  let quote = ''; let end = slot.offset
  for (; end < text.length; end++) { const ch = text[end]; if (quote) { if (ch === quote) quote = '' } else if (ch === '"' || ch === "'") quote = ch; else if (ch === '>') break }
  return { slot, text, start: slot.offset, end: end + 1 }
}
function literal(open, binding) {
  if (binding === 'control:native') return [open.start, open.end]
  let pattern
  if (binding.startsWith('event:')) {
    const name = binding.slice(6)
    if (!open.slot.events.some(event => event.event === name)) throw new Error(`Not a raw event: ${binding}`)
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    pattern = new RegExp('@' + escaped + '(?:\\.[\\w-]+)*(?:\\s*=\\s*([\"\x27])([\\s\\S]*?)\\1)?(?=\\s|>|/)', 'g')
  } else if (binding.startsWith('model:')) {
    if (!open.slot.models.some(model => model.expression === binding.slice(6))) throw new Error(`Not a raw model: ${binding}`)
    pattern = /v-model(?::[\w:-]+)?(?:\.[\w-]+)*\s*=\s*(["'])([\s\S]*?)\1/g
  } else {
    const escaped = binding.slice(9).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    pattern = new RegExp(':' + escaped + '\\s*=\\s*([\"\x27])([\\s\\S]*?)\\1', 'g')
  }
  const matches = [...open.text.slice(open.start, open.end).matchAll(pattern)]
  const filtered = binding.startsWith('model:') ? matches.filter(match => match[2] === binding.slice(6)) : matches
  if (filtered.length !== 1) throw new Error(`Literal binding must resolve once: ${binding}`)
  return [open.start + filtered[0].index, open.start + filtered[0].index + filtered[0][0].length]
}
function add(path, line, tag, binding, name, rule, definitions, callers, bad) {
  const open = opening(path, line, tag)
  if (binding === 'control:native' && (open.slot.models.length || open.slot.events.length)) throw new Error(`Not a pure native control ${path}:${line}`)
  const [start, end] = literal(open, binding)
  const exact = [path, open.text.slice(0, start).split('\n').length, open.text.slice(0, end).split('\n').length]
  const definitionRefs = rr([exact, ...definitions]); const callerRefs = rr([exact, ...callers])
  const property = binding.startsWith('property:')
  const unitId = review.add(path, exact[1], exact[2], name, property ? 'native-property-callback' : binding.startsWith('model:') ? 'field' : binding.startsWith('event:') ? 'event-control' : 'control', rule,
    [positive('Use only a new synthetic target/declared allowed value and the literal native binding; no real credential, employee or financial value is retained.', rule), negative(bad ?? `${name}: hidden/disabled UI, invalid declared value, duplicate activation or owning request error.`, 'Observe the stated local guard/fallback, exact selected target and owning HTTP result where relevant. Do not infer normal runtime reachability, owner authorization, business writes or a PASS from this static case.')],
    { source_refs: [...definitionRefs, ...callerRefs], definition_refs: definitionRefs, caller_refs: callerRefs, precision_status: 'HUMAN_NAMED_MINIMAL_NATIVE_BINDING', caller_chain_status: 'COMPLETE_LITERAL_BINDING_TO_DECLARED_HANDLER', native_binding_identity: { source_path: path, line, column: open.slot.column, tag, binding }, literal_native_attribute: open.text.slice(start, end), dynamic_status: 'NOT_TESTED' })
  const key = `${path}|${line}|${open.slot.column}|${tag}`
  const row = maps.get(key) ?? { source_path: path, line, column: open.slot.column, tag, unit_local_ids: [], definition_refs: [], caller_refs: [], behavior: '', bindings_reviewed: [], reviewed_by: 'frontend-inventory', caller_chain_status: 'COMPLETE_LITERAL_BINDING_TO_DECLARED_HANDLER' }
  if (property) {
    properties.push({ source_path: path, line: exact[1], property: binding.slice(9), tag, unit_local_id: unitId, native_host: { line, column: open.slot.column, tag }, definition_refs: definitionRefs, caller_refs: callerRefs, status: 'NOT_TESTED', note: 'Actual :property callback; not an AST @ event/model/control binding.' })
    row.supplemental_unit_local_ids = [...(row.supplemental_unit_local_ids ?? []), unitId]
  } else {
    if (row.bindings_reviewed.some(item => item.binding === binding)) throw new Error(`Duplicate primary binding ${key}:${binding}`)
    row.unit_local_ids.push(unitId); row.bindings_reviewed.push({ binding, unit_local_id: unitId })
  }
  row.definition_refs.push(...definitionRefs); row.caller_refs.push(...callerRefs); row.behavior += `${name}: ${rule}\n`; maps.set(key, row)
  return unitId
}
function named(path, line, tag, event, handler, name, rule, extra = [], bad) {
  add(path, line, tag, 'event:' + event, name, rule, [fn(path, handler), ...extra], [fn(path, handler), ...extra], bad)
}

// 19 required native primitives on 17 actual App/core hosts, plus one property callback.
named('frontend/src/App.vue', 67, 'el-button', 'click', 'reload', 'Application boundary refresh native click', 'Only call window.location.reload from the visible captured-error boundary; this does not verify a business mutation or claim that a retry restored state.')
add(component('AsOfDatePicker'), 42, 'el-date-picker', 'model:model', 'As-of date native model', 'Setter writes pickerValue and emits update:modelValue/change with the declared YYYY-MM-DD calendar string. It initializes from props once; parent reset synchronization and browser/company clock boundaries remain NOT_TESTED.', [[component('AsOfDatePicker'), 22, 30]], [[component('AsOfDatePicker'), 17, 20]])
add(component('AsOfDatePicker'), 42, 'el-date-picker', 'property:disabled-date', 'As-of future date native property callback', 'Element datepicker calls the explicitly declared disabledDate: allowFuture returns false, otherwise compare with browser-local end-of-day. This is not proof of a company-business-clock validation.', [[component('AsOfDatePicker'), 32, 37]], [[component('AsOfDatePicker'), 49]], 'allowFuture toggled and immediately before/at/after browser/company midnight, with unsupported/malformed input; no real datepicker execution occurred.')
add(component('DateRangePicker'), 29, 'el-date-picker', 'model:model', 'Date range native model', 'Read props.modelValue directly; setter emits the two calendar strings or null. The polite summary formats each date without a business-date shift.', [[component('DateRangePicker'), 16, 24]], [[component('DateRangePicker'), 12, 14]])
add(component('DataTable'), 115, 'el-input', 'model:searchModel', 'Data table search native model', 'Setter updates localSearch and emits only update:searchValue; it does not itself issue a list request, derive a raw FK or mutate a business object.', [[component('DataTable'), 52, 60]], [[component('DataTable'), 44, 50]])
add(component('DataTable'), 131, 'el-button', 'event:click', 'Data table retry native click', 'Emit retry only from the table error control; the owning list caller chooses the request and error handling. This qualification closes only the primitive native click→declared emit, not an unobserved parent request.', [[component('DataTable'), 49]], [[component('DataTable'), 131]])
add(component('DataTable'), 138, 'el-table', 'event:sort-change', 'Data table sort native event', 'Forward the declared prop/order payload through sort-change without a query or business write. Parent sort mapping remains distinct.', [[component('DataTable'), 48]], [['frontend/src/modules/platform/pages/SystemPagesPage.vue', 709], fn('frontend/src/modules/platform/pages/SystemPagesPage.vue', 'onSort')])
for (const [event, emitLine, name, rule] of [
  ['current-change', 45, 'Data table pagination native event', 'Forward the chosen page through update:page; only the owning handler validates/loads.'],
  ['size-change', 46, 'Data table page-size native event', 'Forward the chosen page size through update:pageSize; parent reset/reload is not performed inside the primitive.'],
]) add(component('DataTable'), 181, 'el-pagination', 'event:' + event, name, rule, [[component('DataTable'), emitLine]], [[component('ResourcePage'), 174, 185]])
add(component('EmptyState'), 23, 'el-button', 'event:click', 'Empty-state action native click', 'Emit action only when the declared action control is present; no retry/create/write is invented by this generic state component.', [[component('EmptyState'), 11, 13]], [[component('EmptyState'), 23]])
add(component('ErrorState'), 32, 'el-button', 'event:click', 'Error-state retry native click', 'Emit retry only; request ID/displayed error and owning handler remain unchanged until the owner retry runs.', [[component('ErrorState'), 13, 15]], [[component('ResourcePage'), 231, 237]])
named(component('MaskedField'), 56, 'el-button', 'click', 'requestReveal', 'Masked field reveal native click', 'Visible control requires masked && canReveal. Handler independently returns when not masked, synchronously forwards the original masked envelope and never synthesizes cleartext. A field-authorized owner endpoint and audit remain NOT_TESTED.', [], 'canReveal=false hides the native UI; unmasked envelope returns without reveal emission. Direct function invocation is not evidence of a normally reachable authorization bypass.')
named(component('NoActiveEmploymentState'), 39, 'el-button', 'click', 'go', 'No employment safe-link native click', 'Navigate only to the explicit supplied nonempty link.path. The supplied safe-link owning projection is not a universal URL validator, actor employment is not substituted as business subject.', [[component('NoActiveEmploymentState'), 22]])
named(component('PageErrorBoundary'), 51, 'el-button', 'click', 'reload', 'Page chunk-boundary reload native click', 'The chunk failure control invokes browser reload only; it does not assert that the business request succeeded.')
named(component('PageErrorBoundary'), 53, 'ErrorState', 'retry', 'retry', 'Page error-boundary retry native event', 'Chunk failure calls reload; a normal captured error resets error/requestId/chunk flags. ErrorState emits only retry, and the child recovery is not a business mutation.', [[component('PageErrorBoundary'), 17, 25], [component('ErrorState'), 13, 15]])
named(component('ResourcePage'), 206, 'el-button', 'click', 'load', 'Resource page refresh native click', 'Clear prior error/partial state, respect projected read operation, GET only the explicit resource endpoint and query, and accept only the current request generation. No business SELF default or write.')
named(component('ResourcePage'), 229, 'el-button', 'click', 'goBack', 'Resource page return native click', 'Go back only when history length>1, otherwise router.push home. Neither branch mutates a resource.')
named(component('ResourcePage'), 231, 'ErrorState', 'retry', 'load', 'Resource page error retry native event', 'Generic ErrorState retry enters the same read-operation and request-generation guarded load; it does not skip capability/field ownership.', [[component('ErrorState'), 13, 15]])
named(component('ResourcePage'), 259, 'DataTable', 'update:page', 'changePage', 'Resource page pagination native event', 'Require integer next>=1 and changed page, then load the current resource query. Invalid/same value returns without a request.', [[component('DataTable'), 45], [component('DataTable'), 189]])
named(component('ResourcePage'), 259, 'DataTable', 'update:page-size', 'changePageSize', 'Resource page page-size native event', 'Require integer next>=1 and changed size, reset page one and reload. Invalid/same value returns without a request.', [[component('DataTable'), 46], [component('DataTable'), 190]])

// 24 required native primitives on 19 view hosts. Credentials are never executed/copied.
add(view('Forbidden'), 32, 'el-button', 'event:click', 'Forbidden home return native click', 'Call router.push home only; this does not widen permissions or replay the forbidden operation.', [[view('Forbidden'), 5, 6]], [[view('Forbidden'), 32]])
add(view('Forbidden'), 33, 'el-button', 'event:click', 'Forbidden history return native click', 'Call router.back only; eventual protected navigation still requires the router/owning endpoint gates.', [[view('Forbidden'), 5, 6]], [[view('Forbidden'), 33]])
add(view('NotFound'), 13, 'el-button', 'event:click', 'Not-found home return native click', 'Navigate home only; do not fabricate a record or alter route/record permission.', [[view('NotFound'), 2, 4]], [[view('NotFound'), 13]])
named(view('Workspace'), 166, 'PageShell', 'retry', 'load', 'Workspace page-shell retry native event', 'GET /v1/me/workspace for the authenticated management actor and then capability-guarded tasks. Actor account/employment are not a selected employee command subject.', [['frontend/src/shared/ui/PageShell.vue', 98]])
named(view('Workspace'), 175, 'el-button', 'click', 'load', 'Workspace refresh native click', 'Disabled while loading; reload the actor management projection and tasks with the stated clear/error/finally behavior. No employee self-service or write.')
named(view('Workspace'), 178, 'ErrorState', 'retry', 'load', 'Workspace error retry native event', 'Retry the workspace projection through the same owner load; preserve error/requestId feedback until the owner state changes.', [[component('ErrorState'), 13, 15]])
named(view('Workspace'), 234, 'el-button', 'click', 'go', 'Workspace shortcut native click', 'Navigate to the explicit server-projected shortcut.path, normalized only for nonempty key/label/path/capability. Menu display is not permission or a universal URL validator.', [[view('Workspace'), 63, 71]])
named(view('Workspace'), 248, 'MyTasks', 'retry', 'loadTasks', 'Workspace task-list retry native event', 'If workflow read capability is absent clear tasks without request; otherwise call loadMyTasks and expose its own error/request ID, not actor-employee personal data.', [['frontend/src/modules/platform/workbench/MyTasks.vue', 18, 20], ['frontend/src/modules/platform/workbench/MyTasks.vue', 74]])
const login = view('Login')
const sessionLogin = ['frontend/src/stores/session.ts', 197, 217]
const loginValidation = ['frontend/src/utils/validation.ts', 3, 13]
named(login, 190, 'form', 'submit', 'submitLogin', 'Login native form submit event', 'Prevent native navigation; busy-guard loginSchema validation, then session.login. Authenticated adopts owner session/permissions and router target; MFA_REQUIRED keeps an explicit challenge and routes to the MFA step. No credential is retained in evidence.', [sessionLogin, loginValidation])
add(login, 192, 'el-input', 'model:form.username', 'Login account native model', 'Bind only form.username. Submit schema trims, requires nonempty and max80; actual account-name authority belongs to the backend, not email-format guessing.', [[login, 16, 19], loginValidation], [[login, 76, 101]], 'Empty/whitespace or 81-character synthetic account name; never use a preset real account.')
named(login, 192, 'el-input', 'keyup', 'submitLogin', 'Login account Enter native event', 'The literal @keyup.enter delegates to the same busy-guarded login handler. Combined browser form submit/key dispatch and single-flight behavior remain NOT_TESTED.', [sessionLogin, loginValidation])
add(login, 209, 'el-input', 'model:form.password', 'Login credential native model', 'Bind only the human-typed credential field; type switches with passwordVisible, autocomplete is current credential, and loginSchema requires min8. No credential value is captured or executed.', [[login, 16, 19], [login, 24], loginValidation], [[login, 76, 101]], 'Short human-typed synthetic credential and visibility toggle/focus path; secret values never enter evidence.')
named(login, 209, 'el-input', 'keyup', 'submitLogin', 'Login credential Enter native event', 'Literal @keyup.enter delegates to the same submitLogin; no second authentication implementation or synthetic valid credential is added.', [sessionLogin, loginValidation])
add(login, 222, 'el-button', 'event:mousedown', 'Login visibility-toggle native mousedown event', 'The literal bare @mousedown.prevent has no handler expression. Prevent the mouse default to retain field focus; do not submit, authenticate or claim an unobserved focus result.', [[login, 222, 232]], [[login, 228]])
named(login, 222, 'el-button', 'click', 'togglePasswordVisibility', 'Login visibility-toggle native click', 'Only flip passwordVisible, then nextTick restore the previous HTMLElement focus. No submit, credential logging or account mutation.')
named(login, 222, 'el-button', 'keydown', 'handlePasswordToggleKeydown', 'Login visibility-toggle native keydown event', 'Enter prevents default/stops propagation and toggles once in this handler; Space prevents/stops without toggling until keyup; other keys do nothing. Actual browser key-to-click behavior is NOT_TESTED.')
named(login, 222, 'el-button', 'keyup', 'handlePasswordToggleKeyup', 'Login visibility-toggle native keyup event', 'Enter prevents/stops but does not toggle again; Space prevents/stops and toggles; other keys return. It does not authenticate or reveal through an owner endpoint.')
add(login, 239, 'el-button', 'control:native', 'Login submit native pure button', 'This actual raw pure Element button has native-type submit and loading=submitting, without @ event/model. Browser form submission delegates to separate form190 submitLogin; native disabled/loading/focus behavior is NOT_TESTED.', [[login, 239, 245], [login, 190]], [[login, 190], fn(login, 'submitLogin')])
named(login, 269, 'form', 'submit', 'submitTotp', 'MFA native form submit event', 'Prevent native navigation; busy-guard exact six-digit totpSchema validation, verify the explicit stored challenge through session.verifyTotp, and route after adopted session/permissions. No OTP value is retained.', [sessionLogin, loginValidation])
add(login, 271, 'el-input', 'model:totpCode', 'MFA code native model', 'Bind totpCode only with numeric input mode/max length6; submit schema requires exactly six decimal digits, and store rejects a missing challenge. No OTP or secret fixture is executed.', [[login, 20], loginValidation, ['frontend/src/stores/session.ts', 210, 217]], [[login, 103, 120]], 'Empty/non-digit/five/seven-character synthetic code and missing/expired challenge; never persist a real authenticator code.')
add(login, 286, 'el-button', 'control:native', 'MFA submit native pure button', 'This actual raw pure button has native-type submit and loading=totpSubmitting. Browser form submission delegates to separate form269 submitTotp; it is not an invented @click implementation.', [[login, 286, 292], [login, 269]], [[login, 269], fn(login, 'submitTotp')])
named(login, 295, 'el-button', 'click', 'backToPassword', 'MFA return-to-account native click', 'Clear explicit challenge/masked destination via handoffMfaChallenge, clear local code/error and hand off MFA state to anonymous. This does not bypass MFA or force a new factor.', [['frontend/src/stores/session.ts', 242, 246]])
add(login, 306, 'el-dialog', 'model:expiredVisible', 'Expired-session notice native model', 'Bind only the local expired notice, initialized from query.expired===1; the notice visibility does not authenticate, replace a principal or grant permissions.', [[login, 26], [login, 129, 133]], [[login, 306, 310]])
add(login, 316, 'el-button', 'event:click', 'Expired-session notice close native click', 'Set expiredVisible=false only. Despite the displayed label this is not an automatic login or restoration of unsaved business inputs.', [[login, 26]], [[login, 316]])

// 16 required import primitives on15 actual hosts; two actual :on-* property callbacks.
const imp = 'frontend/src/shared/ui/ImportWizard.vue'
const api = 'frontend/src/modules/platform/imports/api.ts'
const sharedClose = ['frontend/src/shared/ui/FormDrawer.vue', 55, 70]
const sharedConfirm = ['frontend/src/shared/ui/FormDrawer.vue', 150, 152]
named(imp, 458, 'FormDrawer', 'update:model-value', 'close', 'Import drawer close native event', 'The shared UI owns its dirty/busy close decision. The local close method itself unconditionally increments recovery sequence, clears recoveryLoading/submitting/templateLoading and emits update:modelValue false; it does not clear selectedFile/job or itself commit. Sequence invalidation does not prove cancellation of an already sent owner request.', [sharedClose])
add(imp, 458, 'FormDrawer', 'event:confirm', 'Import drawer confirm native event', 'Dispatch preview→commit; result && canRetry→retryFailed; otherwise close. confirmDisabled/submitting and each named handler guards remain independent, and shared footer emit is not a second import writer.', [fn(imp, 'commit'), fn(imp, 'retryFailed'), fn(imp, 'close'), [imp, 122, 140]], [sharedConfirm])
for (const [line, expression, name, rule, declaration, extras] of [
  [489, 'selectedType', 'Import type native model', 'Choose the explicit server-projected import type; selectedDefinition matches its type, and no raw server path/domain FK is accepted.', 59, [[imp, 78], fn(imp, 'loadTypes')]],
  [495, 'mode', 'Import mode native model', 'Choose create/update only. Update blank cells mean unchanged and explicit __CLEAR__ represents nullable clear intent; owning domain validation is not inferred from the selector.', 60, [fn(imp, 'uploadAndValidate')]],
  [505, 'format', 'Import template format native model', 'Choose xlsx/csv only for explicit type/mode template download; this field does not upload or commit a job.', 61, [fn(imp, 'downloadTemplate')]],
  [588, 'clearConfirmed', 'Import clear-intent acknowledgement native model', 'Explicit checkbox acknowledgement is needed only when preview requires clear confirmation; canCommit also requires READY/hash/zero invalid rows. This does not itself clear any business field.', 72, [[imp, 81, 82], [imp, 122, 128]]],
]) add(imp, line, line === 588 ? 'ElCheckbox' : 'ElSelect', 'model:' + expression, name, rule, [[imp, declaration], ...extras], [[imp, line], ...extras])
named(imp, 511, 'ElButton', 'click', 'downloadTemplate', 'Import template download native click', 'Require selected type and not templateLoading, preserve recovery generation, request explicit type/format/mode template and expose current error only. No employee/account or business write.', [fn(api, 'downloadImportTemplate')])
add(imp, 527, 'ElButton', 'event:click', 'Import upload-step forward native click', 'Set step=upload only after the template/type UI branch is available. This click does not upload, validate or mutate a business record.', [[imp, 55]], [[imp, 527]])
add(imp, 533, 'ElUpload', 'control:native', 'Import upload native pure control', 'Actual ElUpload has drag/auto-upload=false/limit1/accept xlsx,csv and no raw @ event/model. Its two explicit callback props are separately owned below. UI file acceptance and stated 10MB/row/column/macro constraints require real server evidence.', [[imp, 533, 541]], [fn(imp, 'onFileChange'), fn(imp, 'onFileRemove')])
add(imp, 533, 'ElUpload', 'property:on-change', 'Import selected-file native property callback', 'Element invokes onFileChange: retain file.raw or null, clear local file/submit errors and reset intent keys; no upload or business write is started.', [fn(imp, 'onFileChange')], [[imp, 538]])
add(imp, 533, 'ElUpload', 'property:on-remove', 'Import file-removal native property callback', 'Element invokes onFileRemove: selectedFile=null only. This does not delete a server job or mutate a domain record.', [fn(imp, 'onFileRemove')], [[imp, 539]])
add(imp, 549, 'ElButton', 'event:click', 'Import template-step back native click', 'Disabled while submitting; set step=template only, preserving separate file/job state. No rollback or owner deletion is invented.', [[imp, 55], [imp, 64]], [[imp, 549]])
named(imp, 550, 'ElButton', 'click', 'uploadAndValidate', 'Import upload-validation native click', 'Require type/file/not submitting; pin type/mode/file identity and recovery sequence, upload with stable intent key then validate the returned explicit job id. Accept only current results; preview performs zero business writes by contract, not proven by this source.', [fn(api, 'uploadImportFile'), fn(api, 'validateImportJob')])
named(imp, 620, 'ElButton', 'click', 'startOver', 'Import preview restart native click', 'The native preview button is disabled while submitting. The method itself unconditionally increments sequence, clears recovery/busy/template flags, job/file/errors/clear confirmation and intent keys, resets mode=create and step=template, and loads types only when empty; selectedType is not reset here. No historical deletion or cancellation of an already sent owner request is proven.')
named(imp, 621, 'ElButton', 'click', 'commit', 'Import explicit commit native click', 'Require canCommit/job/hash/not submitting, pin explicit job/hash/sequence and stable idempotency intent, call owner commit and accept only current result. Set result step and emit completed with the returned normalized job without an extra terminal-status predicate; that emission is not proof of completed business effects. Execution reauthorization/domain immutability and no IAM account side effects remain NOT_TESTED.', [fn(api, 'commitImportJob'), [imp, 122, 128]])
named(imp, 653, 'ElButton', 'click', 'downloadErrors', 'Import failed-row download native click', 'Require an explicit job, use the declared importErrorsUrl in noopener new window. This does not expose a synthetic cleartext file or prove authenticated download/expiry behavior.', [fn(api, 'importErrorsUrl')])
named(imp, 654, 'ElButton', 'click', 'retryFailed', 'Import failed-row retry native click', 'UI visibility/confirm dispatch requires canRetry. The method itself guards only job/hash/not submitting, pins job/hash/sequence and intent key, calls dedicated owner retry and emits the returned job without an extra terminal predicate. Real owner retry eligibility remains NOT_TESTED; absent method canRetry does not alone prove normally reachable bypass or immutable-row/account changes.', [fn(api, 'retryFailedImportRows'), [imp, 130, 134]])
named(imp, 655, 'ElButton', 'click', 'startOver', 'Import result continuation native click', 'This result continuation button has no disabled attribute; it calls the same unconditional sequence-invalidation/reset method. It does not replay a previous commit or delete history; any previously sent owner request and real result/reset race remain NOT_TESTED.')

const primary = [...maps.values()].flatMap(row => row.bindings_reviewed)
if (maps.size !== 51 || primary.length !== 59 || properties.length !== 3 || new Set(primary.map(row => row.unit_local_id)).size !== 59) throw new Error('Native human scope cardinality/ownership changed')
review.save()
writeFileSync(out + 'reviewed-slot-mappings-native-completion.json', JSON.stringify({ reviewed_by: 'frontend-inventory', status: 'IN_PROGRESS', dynamic_status: 'NOT_TESTED', note: '51 human named hosts/59 required model-event-pure primitives;3 actual property callbacks independently owned, never invented as @events. No AST loop generates semantic units.', slots: [...maps.values()], source_property_bindings: properties }, null, 2) + '\n')
console.log(JSON.stringify({ hosts: maps.size, primary_primitives: primary.length, independent_primary_units: new Set(primary.map(row => row.unit_local_id)).size, source_property_callbacks: properties.length, dynamic_runs: 0 }))
