import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs'
import { resolve, dirname, extname } from 'node:path'
import { createRequire } from 'node:module'
import { parseRegistryPages } from '../../../../../../scripts/generate_action_manifest.mjs'
import { discoverPageComponentManifest } from '../../../../../../scripts/audit_page_components_lib.mjs'
import { normalizeLeadReview } from './lead-normalize.mjs'

const root = process.cwd()
const out = resolve(root, 'docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend')
const read = p => readFileSync(resolve(root, p), 'utf8')
const json = p => JSON.parse(read(p))
const write = (name, value) => writeFileSync(resolve(out, name), JSON.stringify(value, null, 2) + '\n', 'utf8')
const sha = text => createHash('sha256').update(text).digest('hex')
const walk = p => readdirSync(resolve(root, p), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(`${p}/${e.name}`) : [`${p}/${e.name}`]).sort()
const files = walk('frontend/src')
const registry = parseRegistryPages(read('frontend/src/router/registry.ts'))
const components = discoverPageComponentManifest({ root })
const actions = json('docs/generated/page-actions.json')
const resources = json('docs/generated/registered-resources.json')
const ui = json('docs/generated/ui-business-permissions.json')
const pnpmPackage = name => {
  const folder = readdirSync(resolve(root, 'node_modules/.pnpm')).find(p => p.startsWith(name.replace('/', '+') + '@'))
  if (!folder) throw new Error(`Existing parser package not found: ${name}`)
  return resolve(root, 'node_modules/.pnpm', folder, 'node_modules', name)
}
const vueRequire = createRequire(resolve(pnpmPackage('@vue/compiler-sfc'), 'package.json'))
const { parse: parseSfc } = vueRequire(pnpmPackage('@vue/compiler-sfc'))
const { baseParse } = vueRequire(pnpmPackage('@vue/compiler-dom'))
const tsRequire = createRequire(resolve(root, 'frontend/package.json'))
const ts = tsRequire('typescript')
const registryModelMeta = new Map()
const registryTree = ts.createSourceFile('registry.ts', read('frontend/src/router/registry.ts'), ts.ScriptTarget.Latest, true)
const collectRegistryMeta = node => {
  if (ts.isObjectLiteralExpression(node)) {
    const literals = Object.fromEntries(node.properties.filter(ts.isPropertyAssignment).filter(p => ts.isStringLiteral(p.initializer)).map(p => [p.name.getText(registryTree).replace(/^['"]|['"]$/g, ''), p.initializer.text]))
    if (literals.name && literals.actorMode && literals.subjectMode) registryModelMeta.set(literals.name, literals)
  }
  ts.forEachChild(node, collectRegistryMeta)
}
collectRegistryMeta(registryTree)
const reviewsPath = resolve(out, 'human-review.json')
const reviews = existsSync(reviewsPath) ? JSON.parse(readFileSync(reviewsPath, 'utf8')) : { files: [], units: [], cases: [], risks: [] }
const childInputs = [
  ['child-people-payroll.json', 'frontend-inventory/people-payroll-read'],
  ['child-time.json', 'frontend-inventory/time-read'],
  ['child-platform-extra-people.json', 'frontend-inventory/people-payroll-read'],
].filter(([p]) => existsSync(resolve(out, p)))
const children = childInputs.map(([p]) => JSON.parse(readFileSync(resolve(out, p), 'utf8')))
const childReviewers = childInputs.map(([, reviewer]) => reviewer)
children.push(normalizeLeadReview(root))
childReviewers.push('lead')
const humanFiles = new Map()
for (const [reviewer, document] of [['frontend-inventory', reviews], ...children.map((c, i) => [childReviewers[i], c])]) {
  for (const file of document.files ?? []) {
    if (humanFiles.get(file.path)?.reading_status === 'FULL_SOURCE_READ' && file.reading_status !== 'FULL_SOURCE_READ') continue
    humanFiles.set(file.path, { ...file, reviewed_by: file.reviewed_by ?? reviewer })
  }
}
const ast = []
const imports = new Map()
const sourceFiles = []

function resolveImport(path, spec) {
  if (!spec.startsWith('@/') && !spec.startsWith('.')) return null
  const abs = spec.startsWith('@/') ? resolve(root, 'frontend/src', spec.slice(2)) : resolve(root, dirname(path), spec)
  const candidates = [abs, `${abs}.ts`, `${abs}.vue`, `${abs}.css`, resolve(abs, 'index.ts')]
  const found = candidates.find(p => existsSync(p) && files.includes(p.slice(root.length + 1).replaceAll('\\', '/')))
  return found ? found.slice(root.length + 1).replaceAll('\\', '/') : null
}

function scan(path, text) {
  const data = { path, parse_errors: [], imports: [], fields: [], controls: [], events: [], directives: [], functions: [], api_calls: [], watch_calls: [], storage_calls: [] }
  let scripts = [{ content: text, offset: 0 }]
  if (extname(path) === '.vue') {
    const parsed = parseSfc(text, { filename: path })
    data.parse_errors.push(...parsed.errors.map(e => String(e)))
    scripts = [parsed.descriptor.script, parsed.descriptor.scriptSetup].filter(Boolean).map(s => ({ content: s.content, offset: s.loc.start.offset }))
    if (parsed.descriptor.template) {
      const tpl = parsed.descriptor.template
      try {
        const tree = baseParse(tpl.content)
        const visit = node => {
          if (node.type === 1) {
            const line = text.slice(0, tpl.loc.start.offset + node.loc.start.offset).split('\n').length
            const props = Object.fromEntries((node.props ?? []).map(p => [p.type === 6 ? p.name : `${p.name}:${p.arg?.content ?? ''}`, p.type === 6 ? p.value?.content ?? true : p.exp?.content ?? true]))
            const offset = tpl.loc.start.offset + node.loc.start.offset
            const column = node.loc.start.column
            const endLine = text.slice(0, tpl.loc.start.offset + node.loc.end.offset).split('\n').length
            const entry = { tag: node.tag, line, end_line: endLine, column, offset, props, text: (node.children ?? []).filter(c => c.type === 2).map(c => c.content.trim()).filter(Boolean).join(' ') }
            if (node.props.some(p => p.type === 7 && p.name === 'model')) data.fields.push(entry)
            if (/button|link|tab-pane|checkbox|radio|switch|select|input|picker|upload|form|tree/i.test(node.tag)) data.controls.push(entry)
            for (const p of node.props ?? []) {
              if (p.type === 7 && p.name === 'on') data.events.push({ line, end_line: endLine, column, offset, tag: node.tag, event: p.arg?.content ?? '', handler: p.exp?.content ?? '' })
              if (p.type === 7 && ['if', 'else-if', 'show'].includes(p.name)) data.directives.push({ line, tag: node.tag, directive: p.name, expression: p.exp?.content ?? '' })
            }
          }
          for (const child of node.children ?? []) visit(child)
        }
        visit(tree)
      } catch (error) { data.parse_errors.push(String(error)) }
    }
  }
  if (!['.vue', '.ts'].includes(extname(path))) return data
  for (const script of scripts) {
    const tree = ts.createSourceFile(path, script.content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const line = node => text.slice(0, script.offset + node.getStart(tree)).split('\n').length
    const visit = node => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const spec = node.moduleSpecifier.text
        data.imports.push({ specifier: spec, resolved: resolveImport(path, spec), line: line(node), type_only: Boolean(node.importClause?.isTypeOnly) })
      }
      if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) data.functions.push({ name: node.name?.getText(tree) ?? '<anonymous>', line: line(node), end_line: text.slice(0, script.offset + node.end).split('\n').length })
      if (ts.isCallExpression(node)) {
        const target = node.expression.getText(tree)
        const args = node.arguments.map(a => a.getText(tree))
        if (/^(watch|watchEffect|onMounted|onUnmounted|onBeforeUnmount|onActivated|onDeactivated)$/.test(target)) data.watch_calls.push({ target, line: line(node), arguments: args })
        if (/(sessionStorage|localStorage|\.cache|cache\.)/.test(target)) data.storage_calls.push({ target, line: line(node), arguments: args })
        if (/(resourceClient|http|client|api|request|adapter).*(\.|$)|^(get|post|put|patch|del|download|platformRead|peopleRead)$/.test(target)) data.api_calls.push({ target, line: line(node), arguments: args })
        if (target === 'import' && ts.isStringLiteral(node.arguments[0])) data.imports.push({ specifier: node.arguments[0].text, resolved: resolveImport(path, node.arguments[0].text), line: line(node), dynamic: true })
      }
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }
  return data
}

for (const path of files) {
  const bytes = readFileSync(resolve(root, path))
  const text = bytes.toString('utf8')
  const generated = path.startsWith('frontend/src/generated/')
  const documentation = extname(path) === '.md'
  const mock = path.startsWith('frontend/src/mocks/')
  const style = extname(path) === '.css'
  const classification = generated ? 'GENERATED_MAPPING_REFERENCE' : documentation ? 'SOURCE_DOCUMENTATION' : mock ? 'MOCK_ONLY_REFERENCE' : style ? 'HANDWRITTEN_STYLE' : 'HANDWRITTEN_RUNTIME_OR_TYPES'
  const review = humanFiles.get(path)
  sourceFiles.push({ path, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, lines: text.split('\n').length - (text.endsWith('\n') ? 1 : 0), classification, included_in_real_http_runtime: !generated && !documentation && !mock, independent_handwritten_function_denominator: !generated && !documentation && !mock, reading_status: generated ? 'MAPPING_ONLY_GENERATED_EXCLUDED' : review?.reading_status ?? 'READ_PENDING', reviewed_by: review?.reviewed_by ?? null, read_line_ranges: review?.read_line_ranges ?? [], notes: review?.notes ?? [], exclusion_reason: generated ? '代码生成产物只核对映射与类型，不作为独立手写功能' : mock ? '本轮real HTTP模式不运行mock适配器；保留差异清单' : documentation ? '源码目录文档不是运行功能；用于规则与页面映射' : null })
  if (!generated) { const data = scan(path, text); ast.push(data); imports.set(path, data.imports.filter(i => i.resolved).map(i => i.resolved)) }
}

function closure(start) {
  const seen = new Set()
  const visit = p => { if (!p || seen.has(p)) return; seen.add(p); for (const child of imports.get(p) ?? []) visit(child) }
  visit(start)
  return [...seen].sort()
}
const pages = registry.map(page => {
  const source = components.manifest[page.componentKey]
  const model = registryModelMeta.get(page.name)
  if (!model) throw new Error(`Missing exact actor/subject registry metadata: ${page.name}`)
  const dependencies = closure(source)
  return { page_code: page.name, route_name: page.name, path: page.path, title: page.title, kind: page.kind, component_key: page.componentKey, source_file: source ?? null, components_and_dependencies: dependencies, dependency_basis: 'Declared static and dynamic imports including type/generated/mock reference edges; not all edges run under production HTTP.', real_http_handwritten_dependencies: dependencies.filter(p => !p.startsWith('frontend/src/generated/') && !p.startsWith('frontend/src/mocks/') && !p.endsWith('.md')), reference_only_dependencies: dependencies.filter(p => p.startsWith('frontend/src/generated/') || p.startsWith('frontend/src/mocks/') || p.endsWith('.md')), capability: page.capability, required_read_capability: page.requiredRead ?? page.capability, required_apis: page.requiredApis, detail_of: page.detailOf ?? null, menu: page.menu, hidden_detail: page.kind === 'detail', actor_mode: model.actorMode, subject_mode: model.subjectMode, actor_subject_metadata_source: 'frontend/src/router/registry.ts exact string literals', actions: actions.pages[page.name] ?? [], ui_permissions: ui.rows.filter(r => r.page_code === page.name), page_permissions: { grant: page.capability === 'public' ? 'PUBLIC_OR_TERMINAL' : 'PUBLISHED_EFFECTIVE_PAGE_REQUIRED', page_access_independent_from_menu_visible: true, ui_business_pair_independent_from_backend_capability: true, runtime_publication_and_grants: 'NOT_TESTED' }, applicable_roles: page.capability === 'public' ? ['UNAUTHENTICATED', 'AUTHENTICATED'] : ['ACTIVE_MANAGEMENT_ACCOUNT_WITH_EFFECTIVE_PAGE; actual role presets and grant snapshot require IAM inventory'], status: 'NOT_TESTED' }
})
const parentPage = pages.find(p => p.page_code === 'system-pages')
pages.push({ page_code: 'system-pages', route_name: 'system-page-ui-permissions', path: '/system/pages/:pageCode/permissions', title: '页面业务权限', kind: 'nested_internal', component_key: null, source_file: 'frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue', components_and_dependencies: closure('frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue'), capability: parentPage.capability, required_read_capability: parentPage.required_read_capability, required_apis: parentPage.required_apis.filter(api => /\/ui-permissions$/.test(api)), detail_of: 'system-pages', menu: null, hidden_detail: true, actor_mode: parentPage.actor_mode, subject_mode: parentPage.subject_mode, ui_permission_entry: { permission_key: 'platform.page-ui-permissions', operation_key: 'read' }, page_permissions: { inherited_page_code: 'system-pages', separate_exact_ui_pair_required: true, runtime_publication_and_grants: 'NOT_TESTED' }, applicable_roles: ['ACTIVE_MANAGEMENT_ACCOUNT_WITH_SYSTEM_PAGES_AND_EXACT_READ_UI_PAIR'], status: 'NOT_TESTED' })

write('source-files.json', { schema_version: 1, audit: 'R26', source_head: '190ee518fa6a6a109241bcc2c8033b7f05e0a0c4', deployed_commit: 'feeb236fe23cd2d9601058e716d24a3aef5d48b2', read_only: true, files: sourceFiles, count: sourceFiles.length })
write('pages.json', { schema_version: 1, audit: 'R26', phase: 'STATIC_INVENTORY_NOT_EXECUTED', registry_count: registry.length, nested_internal_route_count: 1, non_page_routing_records: [{ name: 'home', path: '/', purpose: 'redirect to permitted landingPath; not independent page' }, { name: 'app-shell', path: '/', purpose: 'shell outlet; not independent page' }, { name: 'not-found-catchall', path: '/:pathMatch(.*)*', purpose: 'redirect /not-found; not independent page' }], parser_errors: components.errors, pages })
write('ast-reference.json', { schema_version: 1, warning: 'AST提取只是完整性辅助，不等于人工读懂、不等于实测PASS；任何未读文件保持READ_PENDING。', files: ast })

const proposedUnits = [...reviews.units, ...children.flatMap(c => c.units ?? [])]
const excludedAstUnits = proposedUnits.filter(u => /AST_(CANDIDATE|INVENTORIED|REFERENCE)/.test(`${u.reading_basis ?? ''} ${u.kind ?? ''} ${u.status ?? ''}`) || u.ast_only === true)
const rawUnits = proposedUnits.filter(u => !excludedAstUnits.includes(u))
const idMap = new Map()
const units = rawUnits.map((u, index) => { const id = `R26-FE-${String(index + 1).padStart(4, '0')}`; idMap.set(u.local_id, id); return { ...u, name: u.name ?? u.functionality ?? u.entity, source_refs: u.source_refs ?? u.source ?? [], page_code: u.page_code ?? pages.find(p => p.path === u.route)?.page_code ?? null, reading_basis: u.reading_basis ?? 'CHILD_HUMAN_SEMANTIC_REVIEW; see source reading status and child ledger', id, status: 'NOT_TESTED' } })
const cases = [...reviews.cases, ...children.flatMap(c => c.cases ?? [])].map((c, index) => ({ ...c, id: `TC26-FE-${String(index + 1).padStart(4, '0')}`, unit_id: idMap.get(c.unit_local_id) ?? null, status: 'NOT_TESTED' }))
write('units.json', { schema_version: 1, audit: 'R26', phase: 'IN_PROGRESS_STATIC_NOT_EXECUTED', ast_candidates_excluded: excludedAstUnits.length, units, count: units.length })
write('cases.json', { schema_version: 1, audit: 'R26', phase: 'IN_PROGRESS_STATIC_NOT_EXECUTED', cases, count: cases.length })
const slotMap = new Map()
for (const file of ast) {
  for (const [kind, entries] of [['MODEL_FIELD', file.fields], ['CONTROL', file.controls], ['EVENT', file.events]]) {
    for (const entry of entries) {
      const key = `${file.path}:${entry.offset}:${entry.tag}`
      const slot = slotMap.get(key) ?? { source_path: file.path, line: entry.line, end_line: entry.end_line, column: entry.column, tag: entry.tag, offset: entry.offset, candidate_kinds: [], props: {}, text: '', models: [], events: [] }
      if (!slot.candidate_kinds.includes(kind)) slot.candidate_kinds.push(kind)
      if (entry.props) {
        slot.props = entry.props
        slot.text = entry.text
        slot.models = Object.entries(entry.props).filter(([key]) => key.startsWith('model:')).map(([directive, expression]) => ({ directive, expression }))
      }
      if (kind === 'EVENT') slot.events.push({ event: entry.event, handler: entry.handler })
      slotMap.set(key, slot)
    }
  }
}
const slotReviews = readdirSync(out).filter(name => /^reviewed-slot-mappings(?:-[\w-]+)?\.json$/.test(name)).flatMap(name => (JSON.parse(readFileSync(resolve(out, name), 'utf8')).slots ?? []).map(slot => ({ ...slot, mapping_evidence_path: `docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/${name}` })))
const slotReviewKey = value => `${value.source_path}|${value.line}|${value.column}|${value.tag}`
const sourceByPath = new Map(sourceFiles.map(file => [file.path, file]))
const duplicateSlotReviewKeys = [...new Set(slotReviews.filter((value, index) => slotReviews.findIndex(other => slotReviewKey(other) === slotReviewKey(value)) !== index).map(slotReviewKey))]
const validSourceRef = ref => {
  const source = sourceByPath.get(ref?.path ?? ref?.file)
  return source && Number.isSafeInteger(ref.start_line) && Number.isSafeInteger(ref.end_line) && ref.start_line >= 1 && ref.end_line >= ref.start_line && ref.end_line <= source.lines
}
const mappingValidation = []
const semanticSlots = [...slotMap.values()].sort((a, b) => a.source_path.localeCompare(b.source_path) || a.offset - b.offset).map((slot, index) => {
  const id = `R26-FE-SLOT-${String(index + 1).padStart(4, '0')}`
  const manual = slotReviews.find(v => v.source_path === slot.source_path && v.line === slot.line && v.column === slot.column && v.tag === slot.tag)
  const linkedIds = (manual?.unit_local_ids ?? []).map(localId => idMap.get(localId)).filter(Boolean)
  const validationErrors = []
  if (manual) {
    if (duplicateSlotReviewKeys.includes(slotReviewKey(manual))) validationErrors.push('DUPLICATE_EXACT_MAPPING_TUPLE')
    if (!Array.isArray(manual.unit_local_ids) || linkedIds.length === 0 || linkedIds.length !== manual.unit_local_ids.length) validationErrors.push('EMPTY_OR_UNRESOLVED_LOCAL_UNIT_IDS')
    if (!manual.definition_refs?.length || !manual.caller_refs?.length) validationErrors.push('MISSING_EXPLICIT_DEFINITION_OR_CALLER_REFS')
    const invalidRefs = [...(manual.definition_refs ?? []), ...(manual.caller_refs ?? [])].filter(ref => !validSourceRef(ref))
    if (invalidRefs.length) validationErrors.push('INVALID_SOURCE_REF_PATH_OR_LINE_BOUNDS')
    if (sourceByPath.get(slot.source_path)?.reading_status !== 'FULL_SOURCE_READ') validationErrors.push('HOST_FILE_NOT_FULL_SOURCE_READ')
    if ([...(manual.definition_refs ?? []), ...(manual.caller_refs ?? [])].some(ref => sourceByPath.get(ref.path ?? ref.file)?.reading_status !== 'FULL_SOURCE_READ')) validationErrors.push('REFERENCED_DEFINITION_OR_CALLER_NOT_FULL_SOURCE_READ')
    if (typeof manual.behavior !== 'string' || manual.behavior.trim() === '') validationErrors.push('EMPTY_HUMAN_BEHAVIOR')
    if (/PENDING|UNRESOLVED|NO_RUNTIME|LOCAL_ONLY|NOT_REVIEWED/.test(manual.caller_chain_status ?? '')) validationErrors.push('DECLARED_CALLER_CHAIN_NOT_CLOSED')
    mappingValidation.push({ slot_id: id, tuple: slotReviewKey(manual), evidence_path: manual.mapping_evidence_path, errors: validationErrors, invalid_refs: invalidRefs })
  }
  const completeMapping = Boolean(manual && validationErrors.length === 0)
  const bindingRows = manual?.bindings_reviewed ?? []
  const expectedBindings = [...slot.models.map(model => `model:${model.expression}`), ...slot.events.map(event => `event:${event.event}`)]
  const validBinding = row => typeof row?.binding === 'string' && manual?.unit_local_ids?.includes(row.unit_local_id) && idMap.has(row.unit_local_id)
  const checkedBindings = bindingRows.filter(validBinding)
  const missingBindings = expectedBindings.filter(binding => !checkedBindings.some(row => row.binding === binding))
  const unexpectedBindings = checkedBindings.filter(row => !expectedBindings.includes(row.binding) && !row.binding.startsWith('control')).map(row => row.binding)
  const bindingIndependent = expectedBindings.every(binding => checkedBindings.some(row => row.binding === binding && !checkedBindings.some(other => other.unit_local_id === row.unit_local_id && other.binding !== binding && !other.binding.startsWith('control'))))
  const bindingComplete = completeMapping && missingBindings.length === 0 && unexpectedBindings.length === 0 && bindingIndependent && (expectedBindings.length > 0 || checkedBindings.some(row => row.binding.startsWith('control')))
  return { ...slot, id, reading_basis: completeMapping ? 'EXPLICIT_HUMAN_FIELD_DEFINITION_AND_CALLER_REVIEW' : 'AST_CANDIDATE_ONLY_NOT_SEMANTIC_COMPLETION', semantic_review_status: completeMapping ? 'HUMAN_SEMANTICALLY_REVIEWED' : 'NEEDS_SEMANTIC_REVIEW', independent_binding_review_status: bindingComplete ? 'EVERY_MODEL_AND_EVENT_HAS_INDEPENDENT_UNIT' : 'PER_BINDING_VALIDATION_PENDING', missing_explicit_binding_units: missingBindings, unexpected_reviewed_bindings: unexpectedBindings, mapping_validation_errors: validationErrors, source_file_reading_status: sourceByPath.get(slot.source_path)?.reading_status ?? 'READ_PENDING', page_codes: pages.filter(p => p.components_and_dependencies?.includes(slot.source_path)).map(p => p.page_code), candidate_manual_unit_ids: units.filter(u => u.source_refs.some(ref => (ref.path ?? ref.file) === slot.source_path)).map(u => u.id), reviewed_unit_ids: linkedIds, label_candidate: slot.props.label ?? slot.props.placeholder ?? slot.props['bind:label'] ?? slot.text ?? null, selector_candidate: slot.props['data-testid'] ?? slot.props['bind:data-testid'] ?? null, manual_semantics: manual ?? null, status: 'NOT_TESTED' }
})
write('semantic-slots.json', { schema_version: 2, audit: 'R26', warning: '每真实模板字段/控件/事件宿主节点一个唯一槽；显式node mapping和每model/event独立unit校验是两个指标。全文/共享unit/range相交不得提升状态；pending/缺handler/未读caller/无效refs保持未闭合。只读插值/表格字段不在此AST节点分母，另需人工单位。动态v-for实例/字典/编译内容仍须实HTTP补全。', count: semanticSlots.length, slots: semanticSlots })
const unmatchedMappingTuples = slotReviews.filter(value => !semanticSlots.some(slot => slotReviewKey(value) === slotReviewKey(slot))).map(value => ({ tuple: slotReviewKey(value), evidence_path: value.mapping_evidence_path }))
write('slot-mapping-validation.json', { schema_version: 1, status: 'IN_PROGRESS_NOT_TESTED', duplicate_exact_tuples: duplicateSlotReviewKeys, unmatched_tuples: unmatchedMappingTuples, mappings: mappingValidation })
const countBy = (values, key) => values.reduce((r, v) => { const k = v[key] ?? 'UNSPECIFIED'; r[k] = (r[k] ?? 0) + 1; return r }, {})
write('summary.json', { schema_version: 1, audit: 'R26', read_only: true, source_head: '190ee518fa6a6a109241bcc2c8033b7f05e0a0c4', deployed_commit: 'feeb236fe23cd2d9601058e716d24a3aef5d48b2', phase: 'IN_PROGRESS_NOT_EXECUTED', denominator: { source_files: files.length, source_files_by_classification: countBy(sourceFiles, 'classification'), reading_status: countBy(sourceFiles, 'reading_status'), source_lines: sourceFiles.reduce((a, f) => a + f.lines, 0), registered_pages: registry.length, nested_internal_routes: 1, compiled_page_actions: Object.values(actions.pages).reduce((a, v) => a + v.length, 0), compiled_ui_permission_pairs: ui.rows.length, ast_counts: { template_fields: ast.reduce((a, v) => a + v.fields.length, 0), controls: ast.reduce((a, v) => a + v.controls.length, 0), events: ast.reduce((a, v) => a + v.events.length, 0), functions: ast.reduce((a, v) => a + v.functions.length, 0) }, handwritten_test_units: units.length, test_units_by_kind: countBy(units, 'kind'), test_units_by_module: countBy(units, 'module'), cases: cases.length, cases_by_scenario: countBy(cases, 'scenario') }, unverified_source_risks: [...reviews.risks, ...children.flatMap(c => c.risks ?? [])], possible_omissions: ['人工逐文件阅读仍进行中，READ_PENDING不得当作已读。', '动态v-for选项、对象字段、服务端字典和已发布角色/菜单/UI配对需实HTTP补全。', ...children.flatMap(c => c.summary?.possible_omissions ?? [])], dynamic_completion: ['真实页面可达、DOM控件实际显隐、二次确认/焦点/键盘/响应式/错误反馈。', '真实角色/页面状态/menu_visible/capability/object scope/field ceiling独立负向矩阵。', '写动作必须由主代理在合成数据上执行并核对拥有模块数据及下游业务效果。', '部署HTTP模式mock功能差异需逐项处分，不能以mock PASS替代。', ...children.flatMap(c => c.summary?.dynamic_completion ?? [])], integrity: { unresolved_case_unit_references: cases.filter(c => !c.unit_id).map(c => c.id), duplicate_local_unit_ids: rawUnits.filter((u, i) => rawUnits.findIndex(v => v.local_id === u.local_id) !== i).map(u => u.local_id), handwritten_read_pending: sourceFiles.filter(f => f.classification !== 'GENERATED_MAPPING_REFERENCE' && f.reading_status !== 'FULL_SOURCE_READ').map(f => f.path), ast_parse_errors: ast.filter(f => f.parse_errors.length).map(f => ({ path: f.path, errors: f.parse_errors })) } })
const summary = JSON.parse(readFileSync(resolve(out, 'summary.json'), 'utf8'))
summary.denominator.semantic_slots = semanticSlots.length
summary.denominator.semantic_slot_review_status = countBy(semanticSlots, 'semantic_review_status')
summary.denominator.independent_binding_review_status = countBy(semanticSlots, 'independent_binding_review_status')
summary.integrity.semantic_slots_without_explicit_review = semanticSlots.filter(s => s.semantic_review_status !== 'HUMAN_SEMANTICALLY_REVIEWED').length
summary.integrity.semantic_slots_without_independent_binding_units = semanticSlots.filter(s => s.independent_binding_review_status !== 'EVERY_MODEL_AND_EVENT_HAS_INDEPENDENT_UNIT').length
summary.integrity.duplicate_exact_slot_mapping_tuples = duplicateSlotReviewKeys
summary.integrity.unmatched_slot_mapping_tuples = unmatchedMappingTuples
summary.integrity.slot_mapping_validation_errors = mappingValidation.filter(value => value.errors.length)
summary.possible_omissions.unshift('最小模板字段/查询/按钮/事件统一保留在semantic-slots.json；NEEDS_SEMANTIC_REVIEW不是已确认功能分母。')
write('summary.json', summary)
console.log(JSON.stringify({ files: files.length, pages: pages.length, units: units.length, cases: cases.length, semantic_slots: semanticSlots.length, parser_errors: components.errors, ast_parse_errors: ast.filter(f => f.parse_errors.length).map(f => f.path) }, null, 2))
