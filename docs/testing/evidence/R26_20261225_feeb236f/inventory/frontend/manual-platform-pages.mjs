import { readFileSync, writeFileSync } from 'node:fs'
import { createReview, positive, negative, boundary, race } from './review-ledger.mjs'

const base = 'frontend/src/modules/platform/'
const out = 'docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/'
const review = createReview('PLATPAGES', 'platform-owner-pages')
const candidates = JSON.parse(readFileSync(out + 'semantic-slots.json', 'utf8')).slots
const maps = new Map()
const own = (path, start, end = start) => ({ path: path.startsWith('frontend/') ? path : base + path, start_line: start, end_line: end })
const refs = (path, ranges) => ranges.map(value => typeof value[0] === 'string' ? own(value[0], value[1], value[2] ?? value[1]) : own(path, value[0], value[1] ?? value[0]))
const sourceNotes = {
  'pages/SystemPageUiPermissionsView.vue': '349 lines read1-110/111-220/221-330/331-349 without truncation. CUSTOM normalization/new snapshot branch, exact permission/operation pairs, raw impact preview+hash, versioned whole-snapshot PUT, target post-GET verification, delete and every UI handler read. Not a dynamic permission sign-off.',
  'pages/SystemRolesPage.vue': '353 lines read1-110/111-220/221-330/331-353; pruned277-324 explicitly reread48 lines. Role lifecycle/copy/protected checks, local filters/paging, fields, slot-local cancel/confirm and parent authorization/member save/session-refresh callers read. Members child independently FULL read; actual child saved368/close378–379 and parent337/338 handlers have now been explicitly source-qualified.',
  'pages/SystemUsersPage.vue': '719 lines read1-440 in110-line segments;441-530/531-590/591-650/651-719 complete. ID fallback, server queries/draft filters/paging, separate explicit selected account, safe generation+ID echo preview, lifecycle reason/idempotency, exact user create/edit/reset/roles emitters and current-account expiry read.',
  'pages/SystemPagesPage.vue': '959 lines read1-770 in110-line segments;771-860/861-959 complete. list generation/versioned full tree, locator ancestry, registry candidates, metadata mutation, publish/disable/delete and compiled dry-run/apply sync, exact parent edit/child emits, every search/table/control and style read.',
  'pages/SystemPermissionsPage.vue': '1091 lines read1-770 in110-line segments;771-860/861-950/951-1030/1031-1091 complete. compiled permission candidates, related-page catalog-version equality, generation-protected list/bind options, metadata create/update, retire/activate/delete, separate PagePermissionDrawer relation owner, detail/role projections, all fields/events/style read.',
}
for (const [path, note] of Object.entries(sourceNotes)) review.full(base + path, note)

function unit(path, start, end, name, kind, rule, definitions, callers, bad, options = {}) {
  const definitionRefs = refs(path, definitions)
  const callerRefs = refs(path, callers)
  const cases = [positive(options.good ?? 'Explicit synthetic target and valid declared value; all independent authority dimensions remain server-owned.', rule), negative(bad, options.badExpected ?? 'Record the exact declared fallback/guard or owning HTTP rejection; do not infer success, fabricate data, substitute actor employment or call this unexecuted case PASS.')]
  if (options.boundary) cases.push(boundary(options.boundary, options.boundaryExpected ?? rule))
  if (options.race) cases.push(race(options.race, options.raceExpected ?? 'Preserve the intended target/draft/version; actual stale result and HTTP/DB outcome are NOT_TESTED.'))
  return review.add(base + path, start, end, name, kind, rule, cases, { source_refs: [own(path, start, end), ...definitionRefs, ...callerRefs], definition_refs: definitionRefs, caller_refs: callerRefs, precision_status: 'EXPLICIT_MINIMAL_SOURCE_AND_CALLER', caller_chain_status: options.pending ?? 'COMPLETE_FOR_THIS_CONTROL' })
}
function mapped(path, line, tag, name, binding, rule, definitions, callers, bad, options = {}) {
  const found = candidates.filter(slot => slot.source_path === base + path && slot.line === line && slot.tag === tag && (!options.anchor || slot.events.some(event => event.handler.includes(options.anchor)) || slot.models.some(model => model.expression === options.anchor)))
  if (found.length !== 1) throw new Error(`Manual anchor must resolve once: ${path}:${line}:${tag}:${name}; ${found.length}`)
  const slot = found[0]
  const localId = unit(path, line, slot.end_line, name, binding.startsWith('model:') ? 'field' : binding.startsWith('event:') ? 'event-control' : 'control', rule, definitions, callers, bad, options)
  const key = `${slot.source_path}|${slot.line}|${slot.column}|${slot.tag}`
  const current = maps.get(key) ?? { source_path: slot.source_path, line: slot.line, column: slot.column, tag: slot.tag, unit_local_ids: [], definition_refs: [], caller_refs: [], behavior: '', bindings_reviewed: [], reviewed_by: 'frontend-inventory', caller_chain_status: 'COMPLETE_FOR_THIS_CONTROL' }
  current.unit_local_ids.push(localId)
  current.definition_refs.push(...refs(path, definitions))
  current.caller_refs.push(...refs(path, callers))
  current.behavior += `${name}: ${rule}\n`
  current.bindings_reviewed.push({ binding, unit_local_id: localId })
  if (options.pending) current.caller_chain_status = options.pending
  maps.set(key, current)
  return localId
}
const model = (path, line, tag, name, expression, rule, definitions, callers, bad, options = {}) => mapped(path, line, tag, name, `model:${expression}`, rule, definitions, callers, bad, options)
const event = (path, line, tag, name, eventName, rule, definitions, callers, bad, options = {}) => mapped(path, line, tag, name, `event:${eventName}`, rule, definitions, callers, bad, options)
const display = (path, line, name, rule, definitions, callers, bad, options = {}) => unit(path, line, line, name, 'read-only-field', rule, definitions, callers, bad, options)

// Explicit real field tuples. No AST loop generates units or semantics.
const ui = 'pages/SystemPageUiPermissionsView.vue'
model(ui, 329, 'el-input', 'UI permission local name or responsibility filter', 'filter', 'Trim/case-fold local label+permission_key+responsibility search; typing performs no business HTTP write and does not grant a permission.', [[30], [41, 45]], [[328, 330]], 'Empty/whitespace/unmatched term or malformed row; do not make a CUSTOM key executable merely by its display label.')
const roles = 'pages/SystemRolesPage.vue'
for (const [line, tag, field, rule, bad] of [
  [277, 'el-input', 'keyword', 'Draft keyword; search matches loaded name/code/purpose case-insensitively, page1 on apply, no HTTP request on typing.', 'Whitespace/unmatched keyword; no implicit authorization or hidden role creation.'],
  [278, 'el-select', 'status', 'Draft exact ACTIVE/DISABLED/DRAFT status; apply combines with keyword/kind; reset clears all three.', 'Unknown status or empty after reset.'],
  [279, 'el-select', 'kind', 'Draft exact NORMAL/TEMPORARY/PROTECTED type; display grouping is not an authority selector.', 'Unknown kind/PROTECTED cannot authorize modifying SUPER_ADMIN.'],
]) model(roles, line, tag, `Role search ${field} field`, `query.${field}`, rule, [[44, 45], [64, 69], [95, 96]], [[276, 280]], bad)
model(roles, 315, 'FormDialog', 'Role create edit copy overlay model', 'formOpen', 'Open from explicit mode/form snapshot; closing does not submit, dirty/confirmLoading behavior comes from shared FormDialog; each submit entry uses submitForm guard.', [[33, 49], [97, 132], [210, 234]], [[315, 324], ['frontend/src/shared/ui/FormDialog.vue', 52, 61]], 'Dirty cancel/double confirm or changing selected role during save.', { race: 'Open/copy another synthetic role while the first save is in flight.' })
for (const [line, tag, field, rule, bad, validation] of [
  [318, 'el-input', 'code', 'Only create/copy, trimmed ASCII letter then1-63 alphanumeric/underscore, uppercase in POST; edit identity stays selected stable code.', 'Empty/1-character/numeric-first/dash/over64/duplicate code.', [206]],
  [319, 'el-input', 'name', 'Trim name length at least3, UI maxlength120; selected mode owns PATCH/create/copy target.', 'Trimmed name below3 or over120; no assumed successful write.', [204]],
  [320, 'el-input', 'purpose', 'Trim purpose at least8, textarea maxlength255; not a capability or page-access field.', 'Blank/7-character/over255 purpose.', [205]],
  [321, 'el-switch', 'temporary', 'Create/copy only bool; true sends kind TEMPORARY and explicit expires_at, false kind NORMAL/null expiry. Does not copy members.', 'Toggle while expiry missing or false with stale expiry; no actor SELF grant.', [207]],
  [321, 'el-date-picker', 'expires_at', 'Create/copy temporary only; must be nonempty and uses YYYY-MM-DD. UI UTC-toISOString disabled-day comparison is a static timezone candidate, server validates final business date.', 'Empty/malformed/past date or company-vs-browser midnight boundary.', [207]],
  [321, 'el-select', 'status', 'Create request exact ACTIVE/DRAFT; copy body omits status and edit lifecycle remains separate.', 'Unknown status/attempted edit status or assumption copying active memberships.', [214, 227]],
]) model(roles, line, tag, `Role form ${field} field`, `form.${field}`, rule, [[46, 49], validation, [203, 234]], [[317, 324]], bad)
model(roles, 326, 'FormDialog', 'Role lifecycle overlay model', 'lifecycleOpen', 'Disable first GET explicit selected role disable-preview; activate from DRAFT/DISABLED; cancel no mutation. Confirm target captured before await and loading guarded.', [[74, 80], [152, 201]], [[326, 334]], 'Protected role, wrong lifecycle state, preview failure or cancel while loading.')
model(roles, 331, 'el-input', 'Role disable reason field', 'lifecycleReason', 'Disable trimmed reason at least3 and UI maxlength255; activate sends empty object, never renews historic membership.', [[78], [178, 201]], [[326, 334]], 'Blank/2-character/over255 reason or last recovery-role conflict.')
model(roles, 336, 'FormDialog', 'Role delete overlay model', 'confirmDelete', 'Explicit selected delete target; cancel no DELETE. removeRole rechecks exact action, protection and deleting flag; server checks all references.', [[37, 41], [151], [235, 242]], [[336]], 'SUPER_ADMIN/protected role/references/already deleting or missing target.')
const users = 'pages/SystemUsersPage.vue'
model(users, 522, 'el-input', 'Account draft search field', 'search', 'Search draft trims into q only when loadUsers runs; typing itself no request, explicit apply first-page reload; paging currently reads live drafts.', [[50, 55], [174, 198], [445, 468]], [[510, 523]], 'Whitespace/unmatched term or typing then paging without querying.', { race: 'Two filter/page requests return out of order; loadUsers has no generation guard.' })
model(users, 525, 'el-select', 'Account draft status field', 'filters.status', 'Exact ACTIVE/LOCKED/DISABLED/all; apply first-page reload, no mutation of account lifecycle by search.', [[27], [52, 55], [174, 198], [453, 465]], [[524, 531]], 'Unknown status, reset or client search visibility mistaken for lifecycle authority.')
model(users, 533, 'el-select', 'Account explicit role filter field', 'filters.roleCode', 'Select loaded stable role.code and send role_code query only; role directory denied clears options and does not grant a role.', [[52, 59], [174, 235], [453, 465]], [[532, 537]], 'Role directory403, unknown code or role unavailable after revocation.')
model(users, 540, 'DataTable', 'Account server page field', 'page', 'Positive page is server query page; watch page/pageSize loads; explicit filters reset page1, no actor employment query.', [[48, 49], [174, 198], [448, 468]], [[540, 550]], 'Page0/unsafe/out-of-range and concurrent requests; returned rows/total not fabricated.')
model(users, 540, 'DataTable', 'Account server page-size field', 'pageSize', 'page_size separately queried and watched, default20; current setter does not automatically reset page on size change.', [[42, 49], [174, 198], [468]], [[540, 550]], 'Size0/unsafe or page2 size increase yields empty page; source behavior is not assumed reset.')
model(users, 653, 'UserCreateDialog', 'Explicit IAM create overlay model', 'createOpen', 'Open explicit IAM create dialog; employee business creation/import never calls this implicitly; created parent message+page1 real GET.', [[61], [238, 242], [304, 308]], [[653], ['components/UserCreateDialog.vue', 177, 181]], 'Cancel/create403/invalid selected employee; no employee-to-account default.')
model(users, 654, 'UserEditDialog', 'Selected-account profile overlay model', 'editOpen', 'selectedEditableUser derives id/name/email/immutableusername from selected account; updated parent real GET only after actual child PATCH.', [[62, 76], [244, 249], [310, 313]], [[654], ['components/UserEditDialog.vue', 29, 55]], 'Missing/borrowed account ID, user changed while saving or child403.')
model(users, 655, 'UserResetPasswordDialog', 'Selected-account reset secret overlay model', 'resetPasswordOpen', 'Explicit selected account reset operation, distinct from intrinsic actor security; reset success parent reload, no preset account used in tests.', [[63, 76], [251, 256], [315, 318]], [[655], ['components/UserResetPasswordDialog.vue', 29, 58]], 'Unconfirmed/mismatched secret, borrowed ID, forbidden target or cancel; redact all secrets.')
model(users, 657, 'UserRoleDrawer', 'Selected-account membership overlay model', 'roleDrawerOpen', 'Explicit selectedUser.id passed to child with real role-choice catalog; strict echoed user/version/limits, exact whole role-binding replacement and captured SOD retry. Saved self-target expires current session/navigates login; another target refreshes projected permissions.', [[65, 76], [258, 264], [320, 340], ['components/UserRoleDrawer.vue', 60, 67], ['components/UserRoleDrawer.vue', 150, 165], ['components/UserRoleDrawer.vue', 214, 274], ['components/UserRoleDrawer.vue', 366, 492]], [[657, 665], ['components/UserRoleDrawer.vue', 496, 628]], 'Unknown target/role catalog403/DTO mismatch, stale account/catalog version, scope-field-validity or SOD denial; no business employee auto-provisioning.')
model(users, 693, 'el-input', 'Account lifecycle or session-revoke reason field', 'statusReason', 'All disable/enable/revoke-sessions reasons trimmed at least3, UI maxlength255; captured selected user.id endpoint, independent of actor SELF.', [[88, 92], [342, 443]], [[679, 702]], 'Blank/2-character/over255 reason, recovery-admin conflict, missing target or duplicate click.')
const pages = 'pages/SystemPagesPage.vue'
for (const [line, tag, field, rule, bad] of [
  [643, 'el-input', 'name', 'Draft name sent to owner GET only on query/reset/page/sort; no new page created by search.', 'Empty/whitespace/unmatched or overlong text.'],
  [646, 'el-select', 'type', 'Exact DIRECTORY/PAGE/DETAIL/SYSTEM/all; locator ancestors may still appear and cannot mutate.', 'Unknown type or locator treated as a matched actionable result.'],
  [654, 'el-select', 'state', 'Exact ACTIVE/DRAFT/DISABLED/RETIRED/all; state filter is not lifecycle authority.', 'Unknown state/mixed-state directory descendants.'],
  [662, 'el-select', 'menu_visible', 'String true/false/all owner query only; menu display remains independent of page access/actions/scopes.', 'Boolean/string/empty edge or hidden-menu page deep link assumed forbidden.'],
  [668, 'el-select', 'parent', 'Choose stable directory.page_code from full version-consistent tree; not raw foreign-key text and not authorization by menu group.', 'Missing parent/cyclic catalog/version mismatch/unknown directory.'],
  [678, 'el-input', 'module', 'Technical-only draft module; owner GET query does not grant a module or substitute compiled route identity.', 'Unknown module/hidden technical UI or omitted read_code filter.'],
]) model(pages, line, tag, `Page catalog ${field} filter field`, `filters.${field} as string`, rule, [[94, 103], [281, 344], [538, 547]], [[631, 680]], bad)
model(pages, 796, 'el-checkbox', 'Page catalog technical-details display field', 'technicalOpen', 'Toggle code/description/module display only; no page/action/role mutation or authority change.', [[92]], [[677, 680], [713, 721], [795, 799]], 'Technical toggle treated as bypass or missing labels.')
model(pages, 802, 'PageEditDrawer', 'Page metadata edit/create overlay model', 'editOpen', 'Explicit create-directory/create-page/edit mode and selected page; child emits payload then owner PATCH selected page_code or POST draft. Registry candidate identity is separate.', [[105, 108], [376, 424]], [[802, 811], ['components/PageEditDrawer.vue', 129, 174]], 'Invalid compiled resource/parent, conflict or closing during save.')
model(pages, 841, 'FormDialog', 'Compiled catalog sync-preview overlay model', 'syncOpen', 'Preview dry_run=true performs no business catalog mutation; cancel no apply. Apply sends current catalogVersion, separate from displayed preview.catalog_version; stale preview candidate remains NOT_TESTED.', [[114, 139], [498, 536]], [[841, 867]], 'No preview/wrong action/catalog change while modal open; never infer sync from rendered diff.')
const permissions = 'pages/SystemPermissionsPage.vue'
for (const [line, tag, field, rule, bad] of [
  [661, 'el-input', 'name', 'Owner GET name filter after explicit query/reset; no permission metadata write.', 'Unmatched/blank name or query while previous request active.'],
  [664, 'el-input', 'code', 'Stable permission capability-code search only, no custom evaluator/route creation.', 'Unknown code or menu visibility interpreted as capability.'],
  [667, 'el-input', 'module', 'Display 身份与权限 maps to query IAM; other module string passed as filter, not authority.', 'Unknown module/empty reset or module text treated as grant.'],
  [670, 'el-input', 'action', 'Action-type query independent of capability key/role grant; reset clears it.', 'Unknown action, deprecated action or unmet exact action permission.'],
  [673, 'el-select', 'state', 'Exact ACTIVE/DRAFT/DISABLED/RETIRED/all owner filter, not publication command.', 'Unknown state or retired row considered executable.'],
  [681, 'el-select', 'risk', 'Exact low/medium/high/critical/all filter; source risk display is not high-risk acceptance.', 'Unknown risk or critical selection treated as confirmation.'],
]) model(permissions, line, tag, `Permission catalog ${field} filter field`, `filters.${field} as string`, rule, [[97, 105], [252, 299], [559, 569]], [[649, 688]], bad)
model(permissions, 823, 'el-checkbox', 'Permission technical-details display field', 'technicalOpen', 'Show code-only technical detail; does not expose an additional permission evaluator or permit writes.', [[109]], [[723, 728], [822, 826]], 'Missing display label/unknown code or technical toggle mistaken for authorization.')
model(permissions, 873, 'PermissionCreateDialog', 'Compiled permission-draft create overlay model', 'createOpen', 'Compiled PAGE_REGISTRY candidates only, related page restricts candidate capabilities; parent saveCreate rechecks exact option before owner POST.', [[63, 81], [120, 121], [379, 406]], [[873, 879], ['components/PermissionCreateDialog.vue', 69, 89]], 'Option revoked/unknown/public capability or create403; not a new API/ability declaration.')
model(permissions, 881, 'PermissionEditDialog', 'Permission metadata or relation edit overlay model', 'editOpen', 'Explicit permission target; metadata save requires canUpdate and immutable code path. Child canBindPage independently reads exact same-API published relations and previews/confirms move; no metadata authority inferred from relation permission.', [[110, 112], [333, 377], ['components/PermissionEditDialog.vue', 32, 53], ['components/PermissionEditDialog.vue', 88, 119], ['components/PermissionEditDialog.vue', 130, 238]], [[881, 889], ['components/PermissionEditDialog.vue', 242, 355]], 'CanBindPage-only must not save metadata; relation preview blockers/403/409 remain visible.')
model(permissions, 891, 'FormDialog', 'Select target page for relation editor overlay model', 'bindPageOpen', 'Opening loads permission detail page_options with generation invalidation on close; cancel does not change any page/permission relation.', [[122, 135], [479, 552]], [[891, 927]], 'Directory load error/close/reopen with another permission or stale options.')
model(permissions, 899, 'el-select', 'Explicit published target-page selector field', 'bindPageCode', 'Options exact server page_options intersect PAGE_REGISTRY, preserving existing unregistered related locator only; confirm requires selected option and opens separate relation drawer, no immediate write.', [[122, 135], [479, 552]], [[899, 925]], 'Missing page_options, unmatched/unknown selection or close invalidation race.')
model(permissions, 929, 'PagePermissionDrawer', 'Selected page relation drawer overlay model', 'permissionDrawerOpen', 'Explicit selected option derives page/name; canWrite=canBindPage, saved reload+session. Child owns compiled action snapshot/orphan confirmation and canonical operations-pair UI snapshot; backend independently guards impacts and versions.', [[117, 119], [545, 552], [301, 311], ['components/PagePermissionDrawer.vue', 90, 106], ['components/PagePermissionDrawer.vue', 180, 238], ['components/PagePermissionDrawer.vue', 281, 434]], [[929, 935], ['components/PagePermissionDrawer.vue', 441, 479]], 'No exact bind action/unknown selected page/403/409 or page A stale response after open B; no silent reduced role authority inferred.')
model(permissions, 967, 'FormDialog', 'Permission role-usage projection overlay model', 'roleOpen', 'Display selected permission role_count/user_count/role_codes from owner projection only; closing performs no role write or account creation.', [[115, 116], [554, 557]], [[967, 978]], 'Missing/unknown role projection or stale selected permission; zero is not proof no references.')

// Field/normalizer contracts and independently rendered read-only data.
unit(ui, 56, 74, 'UI permission and operation projection normalizer', 'normalizer', 'CUSTOM/COMPILED origin preserved, operations use exact configured===true, raw publication state cast/default ACTIVE; role usage/sort numeric defaults. No new runtime consumer is inferred from CUSTOM publication.', [[56, 74]], [[103, 108], [333, 340]], 'Unknown/malformed operations/publication metadata; record actual fallback, not fabricated executable UI.')
unit(ui, 130, 182, 'Exact UI permission snapshot replacement builder', 'snapshot', 'Clone catalog baseline; unknown key builds CUSTOM RESOURCE with explicit supplied operations, existing key replaces selected set only, unrelated keys preserved.', [[130, 182]], [[232, 254]], 'Duplicate key/operation, unknown CUSTOM key, omission of existing operation or concurrent catalog revision.')
unit(ui, 184, 203, 'UI permission exact-pair reduction and request version contract', 'request-contract', 'Configured key\0operation pairs drive reduction; PUT includes expected_version/catalog_version and optional impact_hash, not role grants.', [[184, 203]], [[247, 254], [288, 294]], 'Remove one operation but keep key, missing hash or stale catalog versions.')
unit(ui, 206, 229, 'UI permission reduction preview result contract', 'preview', 'POST preview-change UI_PERMISSION with explicit page_code; current raw allowed!==false plus nonempty impact_hash controls save; blockers refusal/HTTP errors preserve dialog.', [[206, 229]], [[248, 254], [288, 294]], 'Missing allowed/nonboolean allowed/nonempty forged hash or403; server still validates every final write.')
unit(ui, 232, 282, 'UI permission save post-GET target echo contract', 'api-write', 'Whole-snapshot PUT must return actual success then GET; create or requested operations verifies target key and every configured operation; missing target keeps dialog/error. No automatic grant/application consumer.', [[232, 282]], [[343], ['components/PageUiPermissionItemDialog.vue', 127, 136]], 'PUT success but GET lacks target, GET403/network error, stale page prop or input changed while preview in flight.', { race: 'Switch pageCode while load/save/preview is pending; component has no request generation guard.' })
unit(users, 122, 131, 'Account explicit ID projection normalizer', 'normalizer', 'Direct id/user_id/user.id positive safe integer preferred. Current source then matches old username or borrows the sole old list id without username match; this is an explicit unverified wrong-subject candidate, not accepted management fallback.', [[122, 137]], [[186, 190], [244, 269], [402, 422]], 'Malformed/missing new row id with one differently named old account in users.', { badExpected: 'Record mapped ID and resulting intended target; require fail-closed on ambiguous identity. Borrowed distinct account ID must not be declared PASS without real canonical contract and negative evidence.' })
unit(users, 281, 302, 'Account preview request generation and target echo', 'cache', 'Generation+open+same selected id checks discard stale success/error/finally; payload.user.id must echo selected account before preview accepted.', [[272, 302]], [[266, 269], [667, 677]], 'Close/reopen for another account, wrong user.id echo or stale late403.', { race: 'PreviewA completes after previewB; only B may update.' })
unit(users, 320, 340, 'Membership save actor-versus-target session refresh', 'session', 'Only selected target===session.principal.userId expires own authenticated session and navigates login; other target refreshes list and current projected permissions, reporting refresh failure separately.', [[320, 340], ['components/UserRoleDrawer.vue', 437, 446]], [[657, 665], ['components/UserRoleDrawer.vue', 445, 446]], 'Other target mistaken for actor or saved current actor role without expiry.')
unit(pages, 233, 261, 'Page locator ancestry tree builder', 'tree', 'Match nodes plus full-catalog ancestors, detail_of before parent_code, visited ancestry avoids cycles; locator=true ancestors never expose mutation buttons.', [[218, 261]], [[320, 327], [694, 793]], 'Cycle/missing ancestor or locator counted/actionable as matched record.')
unit(pages, 291, 344, 'Page list generation and full-tree catalog-version consistency', 'cache', 'Ignore stale requests; filtered queries fetch full-tree only when version changes and require same version, retain true server total/page and catalogVersion; unmount invalidates.', [[281, 344], [577, 586]], [[631, 711]], 'Filtered version mismatch, late403/late success or component unmount.', { race: 'A slower query finishes after a newer filter or catalog reload.' })
unit(permissions, 63, 81, 'Compiled permission-draft candidate catalog', 'compiled-selection', 'Unique nonpublic capability/action.capability from PAGE_REGISTRY, related page restrictions; no direct business algorithm or route/permission evaluator creation.', [[63, 81]], [[383, 406], [873, 879]], 'Unknown/public/not-this-related-page capability or stale candidate selection.')
unit(permissions, 264, 299, 'Permission list generation and related-page catalog version', 'cache', 'Ignore stale list and require exact relatedPage.catalogVersion; mismatch clears rows/total and displays refresh requirement, unmount invalidates.', [[252, 299], [609, 619]], [[649, 719]], 'Catalog version mismatch/late old-page response/403.', { race: 'Change related page while the old request is pending.' })
unit(permissions, 515, 537, 'Page relation options generation and required array contract', 'cache', 'Selected permission detail include page_options; require actual array, generation checks and close invalidation prevent stale options, first explicit option selected.', [[122, 135], [479, 537]], [[539, 552], [891, 927]], 'Missing page_options/403/close-and-reopen different permission.', { race: 'Options from old target finish after new drawer target.' })
for (const [path, line, name, rule, definitions, callers, bad] of [
  [ui, 334, 'UI permission label field', 'Owner normalized label fallback 未命名权限; readonly display/kind never grants execution.', [[65, 72]], [[334]], 'Missing label/key or CUSTOM without runtime consumer.'],
  [ui, 334, 'UI permission kind field', 'Owner kind fallback RESOURCE, readonly type displayed separate from origin/key.', [[65, 72]], [[334]], 'Unknown/missing kind, not an authority default.'],
  [ui, 335, 'UI permission origin field', 'CUSTOM shows 自定义需前端代码消费, COMPILED shows 已登记; does not imply compiled consumer or API authorization.', [[68], [76, 85]], [[335]], 'Unknown/missing origin or source-present metadata contradiction.'],
  [ui, 336, 'UI permission responsibility field', 'Normalized responsibility fallback —, no raw capability execution derived from prose.', [[69], [41, 45]], [[336]], 'Missing/very long responsibility.'],
  [ui, 337, 'UI permission publication-state field', 'Any operation RETIRED reports 含已退役, otherwise 可用; malformed/unknown status behavior is a source candidate, not dynamic acceptance.', [[61], [76, 85]], [[337]], 'Unknown state, empty operations or all retired.'],
  [ui, 338, 'UI permission role-usage count field', 'Sum configured operation role_usage_count, not unique roles, and not proof no protected references.', [[62], [76, 85]], [[338]], 'Same role uses two operations/missing count.'],
  [users, 552, 'Account display-name field', 'display_name fallback username then —; selected management target remains explicit id.', [[112], [122, 131]], [[552]], 'Missing name/username or ambiguous id.'],
  [users, 557, 'Account lifecycle status field', 'Dictionary ACTIVE/LOCKED/DISABLED with unknown info tone; no status authority inferred.', [[106, 120]], [[555, 558]], 'Unknown/malformed status.'],
  [users, 562, 'Account role labels field', 'Only role objects with string role_code; role_name trim fallback code, empty shows 未分配; no UI grant inferred.', [[133, 143]], [[561, 563]], 'Missing role list/invalid entries/unusable protected role.'],
  [users, 566, 'Account employment binding field', 'Explicit employment_binding.employee_no/person_name only; missing shows 未绑定; account association does not create SELF business authority.', [[145, 153]], [[565, 567]], 'No binding/missing person or employee number.'],
  [users, 570, 'Account last login field', 'Empty/— shows 从未登录; nonempty formatDateTimeInTimezone, not local guessed date.', [[155, 158]], [[569, 571]], 'Malformed timestamp/business timezone day boundary.'],
  [roles, 284, 'Role name field', 'Owner role name fallback —, explicit protected indicator uses protected===true or SUPER_ADMIN code.', [[53, 70]], [[284]], 'Missing name/protected role cannot be edited.'],
  [roles, 285, 'Role stable code field', 'Readonly stable owner code; copy gets a new explicit code, cannot change selected edit identity.', [[53, 70]], [[285]], 'Missing/duplicate code or mixed row.'],
  [roles, 285, 'Role purpose field', 'Readonly purpose, unrelated to capability/page-access classification.', [[53, 70]], [[285]], 'Missing/long purpose.'],
  [roles, 286, 'Role status field', 'Known ACTIVE/DISABLED/DRAFT/RETIRED labels, otherwise 未知状态; active success tone only.', [[243, 244]], [[286]], 'Unknown state, not active by fallback.'],
  [roles, 287, 'Role kind field', 'NORMAL/TEMPORARY/PROTECTED labels, otherwise 未知类型; kind display is not protection source by itself.', [[70], [243, 244]], [[287]], 'Unknown type or PROTECTED text without actual protected flag.'],
  [roles, 288, 'Role member count field', 'Display owner member_count fallback0; does not prove no memberships/references.', [[53, 62], [81, 86]], [[288]], 'Missing/nonnumeric count or active references.'],
  [roles, 289, 'Role page count field', 'Display owner page_count fallback0; menu/page-access remain independent of action/scope.', [[53, 62]], [[289]], 'Missing count or disabled published page.'],
  [roles, 290, 'Role capability count field', 'Owner capability_count fallback counts.capabilities then0; no implicit permission grants.', [[53, 62]], [[290]], 'Missing nested counts/unknown capability.'],
  [roles, 291, 'Role updated timestamp field', 'formatDateTimeInTimezone owner updated_at; no local fabricated timestamp.', [[18], [53, 62]], [[291]], 'Malformed/missing UTC timestamp.'],
  [pages, 714, 'Page localized name field', 'Owner name_zh/label fallback 未命名页面; locator ancestors distinctly marked.', [[263, 279]], [[713, 721]], 'Missing localized name/locator-only ancestor.'],
  [pages, 725, 'Page node type field', 'Type label DIRECTORY/PAGE/DETAIL/SYSTEM otherwise raw; not a route/authority declaration.', [[205, 216], [263, 279]], [[724, 726]], 'Unknown/missing type or uncompiled page.'],
  [pages, 728, 'Page parent directory label field', 'Explicit parent_name/directoryNames fallback 未命名目录, no parent gives 根目录; directory is structural/display only.', [[78, 81], [263, 279]], [[727, 729]], 'Unknown/missing parent or cyclic catalog.'],
  [pages, 731, 'Page publication state field', 'Known labels, unknown raw state preserved; action visibility separately tests actual state/action rights.', [[211, 216], [263, 279]], [[730, 732]], 'Unknown/retired/missing state.'],
  [pages, 734, 'Page menu visibility field', 'menu_visible normalized exacttrue only; hidden menu does not itself deny deep link or grant action.', [[272]], [[733, 735]], 'Stringtrue/missing/false; test page access independently.'],
  [pages, 737, 'Page updated timestamp field', 'Current source trims/replaces raw timestamp without company-timezone conversion; record timezone discrepancy candidate, no display PASS.', [[275]], [[736, 738]], 'UTC day boundary versus company timezone.'],
  [pages, 740, 'Page configured action count field', 'Owner action_count numeric fallback0, not a count of effective capabilities/scoped grants.', [[274]], [[739, 741]], 'Missing/unknown count or disabled action.'],
  [permissions, 723, 'Permission localized name field', 'name_zh/name trimmed; blank or identical to code shows 未命名权限.', [[224, 246]], [[721, 729]], 'Missing name or raw code used as name.'],
  [permissions, 732, 'Permission module label field', 'IAM→身份与权限, unknown nonempty preserved, missing 未分类; display not authorization.', [[224, 246], [600, 603]], [[731, 733]], 'Unknown/missing module.'],
  [permissions, 735, 'Permission action labels field', 'String action array mapped via lowercase known action labels, unknown→未知动作, empty→—.', [[160, 221], [596, 598]], [[734, 736]], 'Unknown/nonstring actions or old operation labels.'],
  [permissions, 746, 'Permission related page labels field', 'First2 owner related pages with normalized label, plus additional_page_count; not a complete effective-page grant list.', [[224, 246], [605, 607]], [[737, 749]], 'More than2/unknown/missing related pages.'],
  [permissions, 752, 'Permission publication state field', 'Known ACTIVE/DRAFT/DISABLED/RETIRED otherwise raw; lifecycle action/server authority separate.', [[148, 159], [224, 246]], [[751, 753]], 'Unknown/missing state or protected recovery permission.'],
  [permissions, 755, 'Permission risk label field', 'Known low/medium/high/critical else raw/未标注; not high-risk acceptance or field ceiling.', [[154, 159], [224, 246]], [[754, 756]], 'Unknown risk or critical selection.'],
  [permissions, 758, 'Permission role count field', 'Owner role_count numeric fallback0; zero does not establish safe retirement/deletion.', [[236]], [[757, 759]], 'Missing/unsafe count/protected references.'],
]) display(path, line, name, rule, definitions, callers, bad)

// Independent event units, including every event on shared multi-event hosts.
for (const [name, eventName, rule] of [
  ['UI local search update event', 'update:model-value', 'Inline filter=String(value.q??empty), local search only; no owning PUT.'],
  ['UI local search query event', 'query', 'Inline filter=String(value.q??empty), visibleRows recomputed; query is not server write.'],
  ['UI local search reset event', 'reset', 'Inline filter empty; no permission delete or grant.'],
]) event(ui, 328, 'SearchPanel', name, eventName, rule, [[30], [41, 45]], [[328, 330]], 'Unknown object/extra fields, empty reset or query during load.')
for (const [line, tag, name, eventName, rule, definitions, callers, bad, options] of [
  [314, 'PageShell', 'UI page go-back event', 'go-back', 'Router named system-pages only, no mutation.', [[305, 307]], [[314, 321]], 'Unknown route/permission revoked.', {}],
  [314, 'PageShell', 'UI page retry event', 'retry', 'refresh→load explicit pageCode and UI read guard; failed HTTP remains failure.', [[88, 119], [308, 310]], [[314, 321]], '403/missing pageCode/network failure.', {}],
  [323, 'el-button', 'UI page back button', 'click', 'Router system-pages, no delete/save.', [[305, 307]], [[323]], 'Cancel active draft or forbidden destination.', {}],
  [324, 'el-button', 'UI page refresh button', 'click', 'Explicit GET reload; disabled loading, no successful mutation inferred.', [[88, 119], [308, 310]], [[324]], 'Late old page response or refresh403.', {}],
  [325, 'el-button', 'UI permission create-open button', 'click', 'Visible canCreate&&!readOnly; open create clears selected item/error/impact, no HTTP write yet.', [[18, 21], [121, 126]], [[325]], 'RETIRED/no exact create UI permission.', {}],
  [333, 'DataTable', 'UI permission table retry event', 'retry', 'refresh loads actual catalog, no table-local synthesized permission.', [[88, 119], [308, 310]], [[333]], '403/network and stale prop.', {}],
  [334, 'el-button', 'UI permission view-open button', 'click', 'Select exact row permission_key or null; view mode readonly and no business write.', [[121, 126]], [[334], ['components/PageUiPermissionItemDialog.vue', 127, 136]], 'Missing row key/stale item.', {}],
  [339, 'el-button', 'UI permission edit-open button', 'click', 'Visible canUpdate&&!readOnly, exact row key selected, no write until child save.', [[18, 21], [121, 126]], [[339]], 'No update/RETIRED/unknown target.', { anchor: "open('edit'" }],
  [339, 'el-button', 'UI permission delete-open button', 'click', 'Visible canDelete&&!readOnly, exact row key selected, reduction preview required on final delete.', [[18, 21], [121, 126], [284, 303]], [[339]], 'No delete/RETIRED/protected reduction.', { anchor: "open('delete'" }],
  [343, 'PageUiPermissionItemDialog', 'UI item overlay close event', 'update:model-value', 'Only false calls closeDialog; saving blocks close, no mutation.', [[127, 129]], [[343], ['components/PageUiPermissionItemDialog.vue', 154, 155]], 'True update or close during saving.', {}],
  [343, 'PageUiPermissionItemDialog', 'UI item save emitter owner event', 'save', 'save clones baseline, previews any exact pair reduction, versioned whole snapshot PUT and verifies requested key/ops on GET.', [[130, 282]], [[343], ['components/PageUiPermissionItemDialog.vue', 127, 136]], '403/stale version/protected reduction/target missing after GET.', {}],
  [343, 'PageUiPermissionItemDialog', 'UI item delete emitter owner event', 'delete', 'Delete captured selected key from snapshot after nonempty impact preview hash, PUT then reload; not deleting role/employee/account.', [[284, 303]], [[343], ['components/PageUiPermissionItemDialog.vue', 127, 136]], 'Missing selected item/preview denied/403 or version conflict.', {}],
]) event(ui, line, tag, name, eventName, rule, definitions, callers, bad, options)
for (const [name, eventName, rule, definitions] of [
  ['Role search model-update event', 'update:model-value', 'Object.assign draft query; no immediate server request.', [[44, 45]]],
  ['Role search query event', 'query', 'Apply three filter strings, reset page1 and filter loaded roles only.', [[64, 69], [95]]],
  ['Role search reset event', 'reset', 'Clear query then apply empty filters and page1; no role mutation.', [[96]]],
]) event(roles, 276, 'SearchPanel', name, eventName, rule, definitions, [[276, 280]], 'Unknown/missing filter fields or disabled query; not an authorization selector.')
for (const [name, eventName, rule] of [
  ['Role local page update event', 'update:page', 'Assign local page only; slice loaded filteredRoles, no server grant/list mutation.'],
  ['Role local page-size update event', 'update:page-size', 'Assign local pageSize only; source does not reset page when size changes.'],
  ['Role table retry event', 'retry', 'load exact GET /v1/roles and canRead guard; forbidden clears loaded rows.'],
]) event(roles, 283, 'DataTable', name, eventName, rule, [[50, 51], [64, 69], [88, 96]], [[283, 311]], 'Page0/size0/out-of-range or list403, no fabricated role.')
event(roles, 315, 'FormDialog', 'Role form overlay confirm event', 'confirm', 'submitForm validates exact mode then guarded PATCH/create/copy; separate lifecycle/membership owner not copied.', [[203, 234]], [[315, 324]], 'Invalid form/duplicate click/no action or selected role changed.')
event(roles, 317, 'BusinessForm', 'Role form explicit submit event', 'submit', 'Distinct submit entry to same submitForm guard; Enter must not double-submit with footer confirm.', [[203, 234]], [[317, 324]], 'Enter+footer quickly or formSaving true.')
event(roles, 323, 'el-button', 'Role form footer cancel button', 'click', 'Slot-local cancel shared FormDialog requestClose, confirmLoading/dirty checks; no write.', [['frontend/src/shared/ui/FormDialog.vue', 52, 61]], [[323]], 'Dirty cancel/Escape while loading.', { anchor: 'cancel' })
event(roles, 323, 'el-button', 'Role form footer confirm button', 'click', 'Slot-local confirm shared emit(confirm) then315 submitForm; exact mode action controls disabled state.', [[203, 234], ['frontend/src/shared/ui/FormDialog.vue', 138, 140]], [[315, 324]], 'Missing mode action/invalid form/double click.', { anchor: 'confirm' })
event(roles, 326, 'FormDialog', 'Role lifecycle confirm event', 'confirm', 'submitLifecycle captures explicit selected role, reason>=3 for disable, loading guard, exact POST kind; historical membership never restored by activate.', [[178, 201]], [[326, 334]], 'Wrong state/protected last admin/double confirm.')
for (const [line, tag, name, anchor, rule, definitions, bad] of [
  [261, 'el-button', 'Role directory refresh button', 'load', 'GET real role directory with read guard only.', [[88, 94]], 'Role read403.'],
  [262, 'el-button', 'Role create-open button', 'openCreate', 'ActionGate exact create before opening empty role form; no automatic member/grant.', [[104, 106]], 'Missing create action.'],
  [271, 'el-button', 'Role projected-session refresh retry button', 'refreshSessionPermissions', 'Retry only current session.loadPermissions, permission-save success and refresh error reported separately.', [[135, 145]], 'Session refresh403/network failure.'],
  [284, 'el-button', 'Role name view-open button', 'openAuthorization', 'Explicit selected row opens authOpen; protected/read-only details do not imply editable grants.', [[133], [337]], 'Protected role/no save action.'],
  [294, 'el-button', 'Role view action button', 'openAuthorization', 'Exact save-authorization ActionGate controls action-button visibility; readonly name link is separate.', [[24], [133], [337]], 'No save-authorization or protected role.'],
  [295, 'el-button', 'Role metadata edit-open button', 'openEdit', 'Recheck rename action/protection/actions.edit false before selected role metadata form.', [[107, 119]], 'Protected/row edit=false/no rename.'],
  [296, 'el-button', 'Role authorization-open action button', 'openAuthorization', 'Explicit row authOpen; parent editable separately checks exact action, row edit flag and protection.', [[133], [337]], 'Protected/no action/read-only owner.'],
  [300, 'el-dropdown-item', 'Role members-open command', 'openMembers', 'Exact members action/protection/assign_users false checked; selected role child owns membership.', [[146, 150], ['components/RoleMembersDrawer.vue', 360, 375]], 'Protected/no members action/row disallows.'],
  [301, 'el-dropdown-item', 'Role copy-open command', 'openCopy', 'Exact copy action, new blank code, no copied members; source role explicit.', [[120, 132]], 'No copy/invalid new code.'],
  [302, 'el-dropdown-item', 'Role disable-preview command', 'askDisable', 'Exact disable action, ACTIVE and unprotected; GET selected code disable-preview, not mutation yet.', [[152, 169]], 'Protected/not ACTIVE/preview403.'],
  [303, 'el-dropdown-item', 'Role activate-open command', 'askActivate', 'Exact activate action, DRAFT/DISABLED and unprotected; confirm later, no membership restoration.', [[170, 177]], 'Wrong state/protected/no action.'],
  [304, 'el-dropdown-item', 'Role delete-open command', 'openDelete', 'Exact delete action/protection/row delete false checked before selected target dialog.', [[151]], 'Protected/references/no action.'],
  [336, 'el-button', 'Role delete cancel button', 'confirmDelete = false', 'Only confirmDelete false; no DELETE.', [[37, 41]], 'Cancel while deleting.'],
  [336, 'el-button', 'Role delete confirm button', 'removeRole', 'removeRole rechecks target/action/protection/deleting, exact DELETE selected stable code and server references.', [[235, 242]], 'Protected/no action/references/duplicate click.'],
]) event(roles, line, tag, name, 'click', rule, definitions, [[line]], bad, { anchor })

// Append-only native supplement. Every row below is a human-authored field/event/control;
// AST is used only to locate its expressly named declaration and exact existing host.
// Old 133 local units /273 cases retain their identity and order.
const parsedFiles = JSON.parse(readFileSync(out + 'ast-reference.json', 'utf8')).files
function functionRange(path, name) {
  const match = parsedFiles.find(file => file.path === base + path)?.functions.filter(fn => fn.name === name) ?? []
  if (match.length !== 1) throw new Error(`Explicit handler must have one declaration: ${path}:${name}`)
  return [match[0].line, match[0].end_line]
}
function native(path, line, tag, name, binding, rule, definitions, callers) {
  const found = candidates.filter(slot => slot.source_path === base + path && slot.line === line && slot.tag === tag)
  if (found.length !== 1) throw new Error(`Native host must resolve once: ${path}:${line}:${tag}`)
  const slot = found[0]
  const text = readFileSync(base + path, 'utf8')
  if (text.slice(slot.offset, slot.offset + tag.length + 1) !== '<' + tag) throw new Error(`Native offset mismatch ${path}:${line}`)
  let quote = ''; let end = slot.offset
  for (; end < text.length; end++) { const ch = text[end]; if (quote) { if (ch === quote) quote = '' } else if (ch === '"' || ch === "'") quote = ch; else if (ch === '>') break }
  let start = slot.offset; let finish = end + 1
  if (binding.startsWith('event:')) {
    const eventName = binding.slice(6)
    if (!slot.events.some(event => event.event === eventName)) throw new Error(`Not a raw event ${path}:${line}:${eventName}`)
    const escaped = eventName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const expression = new RegExp('@' + escaped + '(?:\\.[\\w-]+)*\\s*=\\s*([\"\x27])([\\s\\S]*?)\\1', 'g')
    const hits = [...text.slice(slot.offset, end + 1).matchAll(expression)]
    if (hits.length !== 1) throw new Error(`Literal event must resolve once ${path}:${line}:${eventName}`)
    start = slot.offset + hits[0].index; finish = start + hits[0][0].length
  } else if (slot.models.length || slot.events.length) throw new Error(`Not a raw pure control ${path}:${line}`)
  const startLine = text.slice(0, start).split('\n').length
  const endLine = text.slice(0, finish).split('\n').length
  const exact = [startLine, endLine]
  const localId = unit(path, startLine, endLine, name, binding.startsWith('event:') ? 'event-control' : 'control', rule,
    [exact, ...definitions], [exact, ...callers], `${name}: hidden/disabled UI, malformed declared value, duplicate click or owner error. Observe only the stated handler/guard and exact selected target; do not infer runtime reachability or a business PASS.`)
  const key = `${slot.source_path}|${slot.line}|${slot.column}|${slot.tag}`
  const current = maps.get(key) ?? { source_path: slot.source_path, line: slot.line, column: slot.column, tag: slot.tag, unit_local_ids: [], definition_refs: [], caller_refs: [], behavior: '', bindings_reviewed: [], reviewed_by: 'frontend-inventory', caller_chain_status: 'COMPLETE_FOR_THIS_CONTROL' }
  if (current.bindings_reviewed.some(row => row.binding === binding)) throw new Error(`Duplicate native binding ${key}:${binding}`)
  current.unit_local_ids.push(localId); current.definition_refs.push(...refs(path, [exact, ...definitions])); current.caller_refs.push(...refs(path, [exact, ...callers]))
  current.behavior += `${name}: ${rule}\n`; current.bindings_reviewed.push({ binding, unit_local_id: localId })
  // These exact child emitters and the corresponding owner handlers have now been read.
  current.caller_chain_status = 'COMPLETE_FOR_THIS_CONTROL'
  maps.set(key, current)
}
function namedNative(path, line, tag, eventName, handler, name, rule, extra = []) {
  const declaration = functionRange(path, handler)
  native(path, line, tag, name, 'event:' + eventName, rule, [declaration, ...extra], [declaration, ...extra])
}
const tableEmit = ['frontend/src/components/DataTable.vue', 44, 50]
const tablePage = ['frontend/src/components/DataTable.vue', 181, 190]
const searchEmit = ['frontend/src/shared/ui/SearchPanel.vue', 54, 64]
const closeDialog = ['frontend/src/shared/ui/FormDialog.vue', 52, 67]
const closeDrawer = ['frontend/src/shared/ui/FormDrawer.vue', 55, 70]

// 26 actual native events on SystemPagesPage (the previous editOpen model is reused).
for (const [line, handler, name, rule] of [
  [594, 'refreshAfterMutation', 'Page refresh native click', 'Refresh list, resource catalog and session permissions after the action; no page mutation is performed by this click.'],
  [595, 'openCreateDirectory', 'Directory create opener native click', 'Require the declared create action, choose create-directory mode and empty edit target, and open the metadata drawer.'],
  [603, 'openCreatePage', 'Page create opener native click', 'Require the declared create action, choose create-page mode and an explicit compiled page candidate through the drawer, not a raw route/FK.'],
  [611, 'previewSync', 'Compiled page synchronization preview native click', 'Fetch the compiled catalog dry-run under canSync/loading checks; show its diff without claiming a business write or authorization widening.'],
  [683, 'load', 'Page error retry native click', 'Reload the owning page list and tree through its generation guard; retain only the current request result.'],
  [744, 'openEdit', 'Selected page edit opener native click', 'Open the exact row and edit mode, preserving its identifier and version; do not substitute another page.'],
  [753, 'openPermissions', 'Selected page permission route native click', 'Emit the selected page identifier/label to the owner navigation path; relation writes belong to the separate permission drawer.'],
  [762, 'publish', 'Selected page publish native click', 'Use the selected page and current version/catalog under canPublish/loading and confirmation; publication remains an owning HTTP action.'],
  [771, 'askDisable', 'Selected page disable preview native click', 'Select only the requested page for the disable dialog; opening this confirmation does not mutate the catalog.'],
  [781, 'askDelete', 'Selected page delete preview native click', 'Select only the requested page for the delete dialog; immutable/compiled deletion eligibility stays owner-validated.'],
  [823, 'confirmDisable', 'Page disable confirm footer native click', 'Send the selected disable target and versions under busy/action guards, then refresh; failure retains safe feedback rather than invented success.'],
  [837, 'confirmDelete', 'Page delete confirm footer native click', 'Delete only the explicit pending page through the owner request and current versions; clear/refresh only on its success path.'],
  [857, 'applySync', 'Compiled page synchronization apply native click', 'Submit the compiled synchronization using current catalogVersion, retain the explicit preview confirmation flow, and distinguish owner result from session refresh.'],
]) namedNative(pages, line, 'el-button', 'click', handler, name, rule)
native(pages, 631, 'SearchPanel', 'Page search draft update native event', 'event:update:model-value', 'Merge the child emitted values into filters only; this draft event does not itself submit an HTTP query.', [[94, 103], searchEmit], [searchEmit])
namedNative(pages, 631, 'SearchPanel', 'query', 'onSearch', 'Page search query native event', 'Apply supplied search values, reset to page one and load the owning list.', [searchEmit])
namedNative(pages, 631, 'SearchPanel', 'reset', 'onReset', 'Page search reset native event', 'Restore the stated reset values and issue the page-one search, not an unrelated catalog mutation.', [searchEmit])
for (const [eventName, handler, name, rule] of [
  ['update:page', 'changePage', 'Page table page native event', 'Set the declared page and load, preserving current filters.'],
  ['update:page-size', 'changePageSize', 'Page table page size native event', 'Set page size, return to page one and load, preserving the selected query.'],
  ['sort-change', 'onSort', 'Page table sort native event', 'Map only the declared sort property/direction, reset pagination and load.'],
  ['retry', 'load', 'Page table retry native event', 'Retry the current generation-protected owning list without a write.'],
]) namedNative(pages, 694, 'DataTable', eventName, handler, name, rule, [tableEmit, tablePage])
namedNative(pages, 802, 'PageEditDrawer', 'save', 'saveEdit', 'Page metadata save child native event', 'The child emits its mode-specific DTO after its saving guard; the owner chooses PATCH with expected_version/catalog_version or POST create, closes after success and refreshes. Conflict and refresh outcomes remain distinct.', [['components/PageEditDrawer.vue', 129, 174]])
for (const [line, target] of [[813, 'pendingDisable'], [827, 'pendingDelete']]) native(pages, line, 'FormDialog', `Page ${target} dialog visibility native event`, 'event:update:model-value', `Only a false close emission clears ${target}; a true value does not confirm or execute the mutation.`, [[111, 112], closeDialog], [closeDialog])
for (const [line, target] of [[822, 'pendingDisable'], [836, 'pendingDelete'], [856, 'syncOpen']]) native(pages, line, 'el-button', `Page ${target} cancel native click`, 'event:click', `Set ${target} to its stated null/false closed state only; do not issue the mutation or substitute a target.`, [[111, 116]], [[line]])

// 33 actual native events on SystemPermissionsPage; metadata models remain separate.
native(permissions, 628, 'el-button', 'Clear related page navigation native click', 'event:click', 'Emit clear-related-page to the page owner; clearing a relation filter is not a permission unlink/write.', [[50, 54]], [[628]])
for (const [line, handler, name, rule] of [
  [629, 'load', 'Permission refresh native click', 'Reload the permission list through its request generation; no permission mutation.'],
  [630, 'openCreatePermission', 'Permission create opener native click', 'Open only the compiled permission draft creation flow under canCreate.'],
  [691, 'load', 'Permission error retry native click', 'Retry the same owning list and its declared filters.'],
  [762, 'openDetail', 'Permission detail opener native click', 'Load detail for the exact selected permission, with its definition/actions/relations rather than a guessed identifier.'],
  [766, 'openEdit', 'Permission metadata edit opener native click', 'Select the exact row for its edit dialog; this opener does not mutate metadata or relations.'],
  [776, 'openBindPage', 'Permission page binding opener native click', 'Keep the explicit permission target and retrieve version-compatible compiled page options; do not grant access from menu grouping.'],
  [785, 'openRoles', 'Permission role projection opener native click', 'Show the selected permission role projection without writing roles or capabilities.'],
  [788, 'askRetire', 'Permission retire opener native click', 'Select the exact pending retire row without retiring it yet.'],
  [797, 'activate', 'Permission activate native click', 'Use the selected permission and versions under action/busy/confirmation guards; owner validates activation.'],
  [807, 'askDeleteDraft', 'Permission draft delete opener native click', 'Select only the explicit draft deletion candidate, leaving owner eligibility checks intact.'],
  [898, 'loadBindPageOptions', 'Permission page options retry native click', 'Retry the version-compatible page options for the selected permission with generation checks.'],
  [917, 'confirmBindPage', 'Permission page binding confirm native click', 'Require a selected allowed page and open the separate PagePermissionDrawer relation workflow; this handler is not itself the relation writer.'],
  [947, 'confirmRetire', 'Permission retire confirm native click', 'Retire only the explicit selected permission with expected/catalog versions, then refresh the owning projection.'],
  [962, 'confirmDeleteDraft', 'Permission draft delete confirm native click', 'Delete only the explicit permitted draft with version/conflict handling, not a compiled active permission.'],
]) namedNative(permissions, line, 'el-button', 'click', handler, name, rule)
native(permissions, 649, 'SearchPanel', 'Permission search draft native event', 'event:update:model-value', 'Merge emitted values into filters only; no implicit query or permission mutation.', [[97, 108], searchEmit], [searchEmit])
namedNative(permissions, 649, 'SearchPanel', 'query', 'onSearch', 'Permission search query native event', 'Apply search values and load page one.', [searchEmit])
namedNative(permissions, 649, 'SearchPanel', 'reset', 'onReset', 'Permission search reset native event', 'Restore reset filter values and load page one.', [searchEmit])
for (const [eventName, handler, name, rule] of [
  ['update:page', 'changePage', 'Permission table page native event', 'Set page and load with the stated filters.'],
  ['update:page-size', 'changePageSize', 'Permission table page size native event', 'Set page size, return to page one and load.'],
  ['sort-change', 'onSort', 'Permission table sort native event', 'Map the declared sort value/direction and reload the owning list.'],
  ['retry', 'load', 'Permission table retry native event', 'Retry the current generation-protected list only.'],
]) namedNative(permissions, 702, 'DataTable', eventName, handler, name, rule, [tableEmit, tablePage])
namedNative(permissions, 873, 'PermissionCreateDialog', 'save', 'saveCreate', 'Permission create child save native event', 'Child emits a compiled DRAFT DTO with catalog_version/reason only after required fields/busy checks; owner POSTs and refreshes after success.', [['components/PermissionCreateDialog.vue', 78, 90]])
namedNative(permissions, 881, 'PermissionEditDialog', 'save', 'saveEdit', 'Permission metadata child save native event', 'Child guarded metadata DTO carries expected/catalog versions; owner PATCHs metadata, then refreshes session/catalog/list separately from relation writes.', [['components/PermissionEditDialog.vue', 228, 240]])
namedNative(permissions, 881, 'PermissionEditDialog', 'relations-saved', 'refreshAfterMutation', 'Permission relation child saved native event', 'The child emits only after its relation operation succeeds; this parent event refreshes projections and is not another relation mutation.', [['components/PermissionEditDialog.vue', 191, 202]])
namedNative(permissions, 929, 'PagePermissionDrawer', 'saved', 'refreshAfterMutation', 'Permission page relation drawer saved native event', 'The separate relation owner emits its confirmed saved detail; parent refreshes session/catalog/list and does not replay the mutation.', [['components/PagePermissionDrawer.vue', 233], ['components/PagePermissionDrawer.vue', 390], ['components/PagePermissionDrawer.vue', 423]])
for (const [line, target, value] of [[834, 'detail', 'null'], [916, 'bindPageOpen', 'false'], [946, 'pendingRetire', 'null'], [960, 'pendingDelete', 'null'], [976, 'roleOpen', 'false']]) native(permissions, line, 'el-button', `Permission ${target} close native click`, 'event:click', `Assign ${target}=${value} only; no owner write or unrelated target replacement.`, [[110, 121]], [[line]])
for (const [line, target] of [[937, 'pendingRetire'], [951, 'pendingDelete']]) native(permissions, line, 'FormDialog', `Permission ${target} visibility native event`, 'event:update:model-value', `Only a false guarded child close clears ${target}; it does not invoke the confirm mutation.`, [[113, 114], closeDialog], [closeDialog])

// Roles: five literal @ events (not v-on objects), plus the two actual raw pure controls.
native(roles, 337, 'RoleAuthorizationDrawer', 'Role authorization open update native event', 'event:update:open', 'Assign only authOpen from the child visibility emission, preserving the selected role; this event does not save authorization.', [[133], ['components/RoleAuthorizationDrawer.vue', 19, 23]], [['components/RoleAuthorizationDrawer.vue', 542]])
namedNative(roles, 337, 'RoleAuthorizationDrawer', 'saved', 'markAuthorizationSaved', 'Role authorization child saved native event', 'Only the successful versioned child PUT emits saved; parent announces the saved result, clears conflict, reloads roles and separately refreshes session permissions. A refresh failure is not a failed save.', [['components/RoleAuthorizationDrawer.vue', 514, 520]])
namedNative(roles, 337, 'RoleAuthorizationDrawer', 'conflict', 'onAuthorizationConflict', 'Role authorization conflict native event', 'Preserve the child conflict text and input; do not treat conflict as saved or clear it through a success path.', [['components/RoleAuthorizationDrawer.vue', 521, 527]])
native(roles, 338, 'RoleMembersDrawer', 'Role members open update native event', 'event:update:open', 'Assign only membersOpen from the guarded child close emission; preserve the explicitly selected role and do not create a membership.', [[146, 150], ['components/RoleMembersDrawer.vue', 378, 380]], [['components/RoleMembersDrawer.vue', 378, 380]])
namedNative(roles, 338, 'RoleMembersDrawer', 'saved', 'markAuthorizationSaved', 'Role members child saved native event', 'Child atomic member-changes POST emits saved only after success; parent reload/session refresh does not replay member changes.', [['components/RoleMembersDrawer.vue', 360, 375]])
native(roles, 298, 'el-button', 'Role more dropdown native pure control', 'control:native', 'This actual raw button is the click trigger of parent el-dropdown297 and has no own model/event. It opens the action menu only; each menu action has its separate guarded owner unit. Focus/menu rendering are NOT_TESTED.', [[297, 305]], [[297, 298]])
native(roles, 330, 'BusinessForm', 'Role lifecycle reason form native pure control', 'control:native', 'This conditional BusinessForm supplies the disable-reason model/columns with no parent submit listener. The actual mutation is separate FormDialog326 confirm→submitLifecycle; the wrapper itself performs no owner write.', [[326, 332], ['frontend/src/shared/ui/BusinessForm.vue', 5, 38]], [[326, 332]])

// 22 user native events and one actual raw pure form wrapper; old six models are reused.
for (const [line, handler, name, rule] of [
  [484, 'openCreate', 'Account create opener native click', 'Require the create action and open explicit IAM account creation; do not create an employee or infer an employment link.'],
  [576, 'openRoleDrawer', 'Selected account role opener native click', 'Keep the exact account target and current role versions; protected/action checks remain independent.'],
  [585, 'openPreview', 'Selected account permission preview opener native click', 'Keep the exact account and use generation/echo checked permission preview, not actor or stale row data.'],
  [595, 'openEdit', 'Selected account metadata edit opener native click', 'Select only the explicit account for profile edit; this does not change status or employee data.'],
  [605, 'askDisable', 'Selected account disable opener native click', 'Prepare the explicit account disable action/reason; no mutation until confirmation.'],
  [617, 'askEnable', 'Selected account enable opener native click', 'Prepare only the selected account enable action, retaining protected/current-account rules.'],
  [628, 'openResetPassword', 'Selected account credential reset opener native click', 'Open the dedicated credential-reset dialog for the exact account; no credential or account data is recorded in evidence.'],
  [639, 'askRevokeSessions', 'Selected account session revocation opener native click', 'Prepare only the selected account session revocation, not a business SELF command.'],
]) namedNative(users, line, 'el-button', 'click', handler, name, rule)
namedNative(users, 510, 'SearchPanel', 'query', 'applyUserFilters', 'Account search query native event', 'Apply supplied declared filter values, clear stale selection and reload page one.', [searchEmit])
namedNative(users, 510, 'SearchPanel', 'reset', 'resetUserFilters', 'Account search reset native event', 'Reset declared filters/selection and reload page one.', [searchEmit])
namedNative(users, 540, 'DataTable', 'retry', 'loadUsers', 'Account table retry native event', 'Retry only the current account list query; no lifecycle/role mutation.', [tableEmit])
namedNative(users, 653, 'UserCreateDialog', 'created', 'refreshAfterCreate', 'Account created child native event', 'Child emits only after explicit IAM account POST succeeds; parent closes create and reloads account list/roles. Employee creation is not implied.', [['components/UserCreateDialog.vue', 134, 157]])
namedNative(users, 654, 'UserEditDialog', 'updated', 'refreshAfterProfileSave', 'Account profile updated child native event', 'Child emits only after dedicated metadata PATCH succeeds; parent refreshes the list and does not replay the edit or alter account status.', [['components/UserEditDialog.vue', 29, 49]])
namedNative(users, 655, 'UserResetPasswordDialog', 'reset', 'refreshAfterPasswordReset', 'Account credential reset child native event', 'Child dedicated reset request validates lengths/confirmation/reason; parent refresh handles current-account expiry separately from another account reset. No secret values are persisted.', [['components/UserResetPasswordDialog.vue', 28, 53]])
namedNative(users, 657, 'UserRoleDrawer', 'saved', 'refreshAfterRoleSave', 'Account roles saved child native event', 'Child versioned whole-snapshot role-bindings PUT emits saved after success; parent current actor expiry/login or other-account list/session preview refresh remains distinct and preserves explicit userId.', [['components/UserRoleDrawer.vue', 437, 446]])
namedNative(users, 667, 'FormDrawer', 'update:model-value', 'closePreview', 'Account preview drawer close native event', 'Use the guarded child close path and owner closePreview to clear the preview state; no owner write.', [closeDrawer])
namedNative(users, 673, 'UserPermissionPreview', 'retry', 'loadPreview', 'Account permission preview retry native event', 'Retry only the selected account projection with request generation and returned account-ID verification.', [['components/UserPermissionPreview.vue', 21], ['components/UserPermissionPreview.vue', 218]])
native(users, 675, 'el-button', 'Account preview footer slot cancel native click', 'event:click', 'Invoke the FormDrawer footer slot cancel→requestClose; parent closePreview clears the selected preview. This native click has no direct HTTP write.', [closeDrawer], [[674, 675], closeDrawer])
native(users, 679, 'FormDialog', 'Account lifecycle confirmation visibility native event', 'event:update:model-value', 'Only a false guarded child close invokes closeConfirm; a true emission does not confirm the pending account action.', [functionRange(users, 'closeConfirm'), closeDialog], [closeDialog])
namedNative(users, 679, 'FormDialog', 'confirm', 'confirmPending', 'Account lifecycle dialog confirm native event', 'Confirm only the explicit pending account action with nonempty reason and busy guards, dedicated status/session endpoints and conflict handling; current actor expiry is not a business subject fallback.', [['frontend/src/shared/ui/FormDialog.vue', 138, 140]])
native(users, 699, 'el-button', 'Account lifecycle footer slot cancel native click', 'event:click', 'Invoke FormDialog slot cancel→requestClose under confirmBusy; cancellation does not confirm or replay the pending lifecycle command.', [closeDialog], [[698, 699], closeDialog])
native(users, 700, 'el-button', 'Account lifecycle footer slot confirm native click', 'event:click', 'Invoke the shared footer slot confirm→emit confirm→confirmPending; this alias is a separate native control, not a second owning lifecycle implementation.', [functionRange(users, 'confirmPending'), ['frontend/src/shared/ui/FormDialog.vue', 138, 140]], [[698, 700]])
native(users, 691, 'BusinessForm', 'Account lifecycle reason form native pure control', 'control:native', 'The raw wrapper supplies only statusReason model/columns and has no submit listener. Actual account mutation is separate FormDialog679 confirm→confirmPending; no implicit employee/account creation.', [[691, 695], ['frontend/src/shared/ui/BusinessForm.vue', 5, 38]], [[679, 700]])

// FULL reading and a generated inventory do not imply DOM/HTTP/DB execution or PASS.
review.risk(base + users, 122, 131, 'Account normalizer can borrow the sole previous list account id when a new row lacks a valid id and its username does not match. Canonical contract reachability and actual wrong-target mutation are unverified.', 'Use two newly created synthetic accounts, strict malformed-response fixture and real owning negative API/DB checks; never preset users. Capture intended username+id, chosen request path and safe no-write.')
review.risk(base + users, 174, 198, 'Account list load has no request generation guard; slower old filter/page response can replace newer rows/total and clear loading. Paging also reads live drafts despite applied-values comment.', 'Real synthetic server pagination/filter delayed responses and query→type draft→page case; assert stable intended query/selection and no substituted account target.')
review.risk(base + roles, 321, 321, 'Role temporary expiry disabled-date compares date.toISOString UTC date with todayBusinessDate; browser/company timezones may disable or allow a different day.', 'Use synthetic temporary role only, frozen business clock and browser/company timezone boundary; compare displayed day and actual server expiry validation.')
review.risk(base + pages, 498, 536, 'Sync apply sends current catalogVersion, not displayed syncPreview.catalog_version; a catalog refresh while preview remains open may apply a different diff than the confirmation showed.', 'Synthetic compiled catalog only, two concurrent temporary authorized actors; capture preview version/diff, subsequent catalog revision, apply payload and real owner conflict/sync outcome. Do not claim bypass.')
review.risk(base + pages, 736, 738, 'Page updated timestamp is raw replace/slice display without explicit company timezone formatter, unlike neighboring IAM tables; business-day discrepancy remains unverified.', 'Known synthetic UTC timestamp across company timezone midnight; real row display and company timezone profile, no inferred local date PASS.')
review.risk(base + ui, 88, 119, 'Page UI catalog load is watched by pageCode but has no generation/target-echo guard; old page load can replace current permissions/catalogVersion, and save later reads mutable pageCode.', 'Two synthetic pages with disjoint keys; delay old GET/preview while changing route/prop, capture header/key/version/PUT target and owner rejection, no preset privilege edits.')
review.risk(base + ui, 206, 229, 'Reduction preview uses raw allowed!==false rather than requiring declared true, then requires nonempty impact_hash; malformed success with missing/nonboolean allowed may progress to PUT, whose server must still validate.', 'Malformed preview response fixture plus real permission reduction denial; capture no accepted protected change and final owner hash/version validation. This is not a confirmed authorization bypass.')
review.save()
writeFileSync(out + 'reviewed-slot-mappings-platform-pages.json', JSON.stringify({ schema_version: 2, review_mode: 'EXPLICIT_MANUAL_FIELD_OR_EVENT_TUPLES', status: 'NOT_TESTED', warning: 'Only authored exact tuples and independent bindings have semantic evidence; other controls/readonly fields remain pending. No FULL/range intersection or AST candidate loop promotes semantics.', slots: [...maps.values()] }, null, 2) + '\n')
console.log(JSON.stringify({ owner_pages_full_read: Object.keys(sourceNotes).length, mapped_nodes: maps.size, pending_nodes: [...maps.values()].filter(value => value.caller_chain_status !== 'COMPLETE_FOR_THIS_CONTROL').length }, null, 2))
