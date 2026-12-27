import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

const directory = 'docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/'
const read = name => JSON.parse(readFileSync(directory + name, 'utf8'))
const save = (name, value) => writeFileSync(directory + name, JSON.stringify(value, null, 2) + '\n', 'utf8')
const digest = value => createHash('sha256').update(value).digest('hex')
const source = 'frontend/src/modules/platform/components/RoleActionMatrix.vue'
const slots = read('semantic-slots.json').slots
const manual = read('reviewed-slot-mappings.json').slots
const units = read('units.json').units
const cases = read('cases.json').cases
const sourceFiles = read('source-files.json').files
const summary = read('summary.json')
const textByFile = new Map()
function walk(path) {
  for (const child of readdirSync(path, { withFileTypes: true })) {
    const nested = `${path}/${child.name}`
    if (child.isDirectory()) walk(nested)
    else if (child.isFile() && /\.(?:vue|tsx?|jsx?)$/.test(child.name)) textByFile.set(nested, readFileSync(nested, 'utf8'))
  }
}
walk('frontend/src')
function occurrences(expression) {
  const result = []
  for (const [path, text] of textByFile) for (const match of text.matchAll(expression)) result.push({ path, line: text.slice(0, match.index).split('\n').length, matched: match[0] })
  return result
}
const references = occurrences(/RoleActionMatrix/g)
const typeImports = references.map(ref => {
  const body = textByFile.get(ref.path)
  const position = body.indexOf('RoleActionMatrix', body.split('\n').slice(0, ref.line - 1).join('\n').length)
  const matched = [...body.matchAll(/import\s+type\s+(?:\{[^}]*\}|[a-zA-Z_$][\w$]*)\s+from\s+['"]\.\/RoleActionMatrix\.vue['"]/g)].find(item => item.index <= position && item.index + item[0].length > position)
  if (!matched) throw new Error(`Matrix value/tag/unknown reference requires investigation: ${ref.path}:${ref.line}`)
  return { path: ref.path, start_line: body.slice(0, matched.index).split('\n').length, end_line: body.slice(0, matched.index + matched[0].length).split('\n').length, import_kind: 'TYPE_ONLY_ERASED_NOT_A_RUNTIME_CALLER', statement: matched[0] }
})
const globs = occurrences(/import\.meta\.glob/g)
const registrations = occurrences(/\.component\s*\(/g)
const nonliteralImports = occurrences(/import\s*\(\s*(?:`|[a-zA-Z_$])/g)
const resolutions = occurrences(/resolveComponent\s*\(\s*['"][^'"]+['"]/g)
if (globs.length || registrations.length || nonliteralImports.length || resolutions.some(ref => !/['"]el-(?:button|icon)['"]$/.test(ref.matched))) throw new Error('A dynamic/global runtime-loading path needs human disposition before source-only certification')
if (references.length !== 2 || typeImports.length !== 2) throw new Error(`Expected exactly the two established type-only matrix import references, got ${references.length}/${typeImports.length}`)
const proofFiles = [
  { path: 'frontend/src/main.ts', start_line: 1, end_line: 37, explanation: 'Full source entrypoint explicitly installs Pinia,router and ElementPlus; no project Matrix registration.' },
  { path: 'frontend/src/router/pageComponents.ts', start_line: 1, end_line: 97, explanation: 'Full explicit page component mapping and empty DOMAIN_LOADERS; no directory glob or Matrix key.' },
  { path: 'frontend/src/modules/platform/pages/index.ts', start_line: 1, end_line: 16, explanation: 'Full actual platform page barrel lists eleven explicit lazy page imports; no RoleActionMatrix import or render.' },
  { path: source, start_line: 1, end_line: 65, explanation: 'Full source including styles; button50 and controlled checkbox52 are legacy source controls with no application render caller.' },
  ...typeImports,
].map(ref => {
  const file = sourceFiles.find(item => item.path === ref.path)
  if (!file || file.reading_status !== 'FULL_SOURCE_READ' || ref.end_line > file.lines) throw new Error(`Source-only proof ref is not fully read/bounded: ${ref.path}`)
  return { ...ref, source_line_count: file.lines, sha256: digest(readFileSync(ref.path)), reading_status: file.reading_status }
})
const expected = [{ line: 50, column: 7, tag: 'el-button', local_id: 'PLATUI-0137' }, { line: 52, column: 188, tag: 'el-checkbox', local_id: 'PLATUI-0138' }]
const dispositions = expected.map(tuple => {
  const slot = slots.find(item => item.source_path === source && item.line === tuple.line && item.column === tuple.column && item.tag === tuple.tag)
  const mapping = manual.find(item => item.source_path === source && item.line === tuple.line && item.column === tuple.column && item.tag === tuple.tag)
  const unit = units.find(item => item.local_id === tuple.local_id)
  if (!slot || !mapping || !unit || mapping.caller_chain_status !== 'NO_RUNTIME_RENDER_CALLER' || mapping.unit_local_ids.length !== 1 || mapping.unit_local_ids[0] !== tuple.local_id) throw new Error(`Established source-only tuple/unit no longer matches: ${tuple.line}`)
  const linked = cases.filter(item => item.unit_local_id === tuple.local_id)
  if (!linked.length || linked.some(item => item.unit_id !== unit.id || item.status !== 'NOT_TESTED')) throw new Error(`Source-only original generated cases are unresolved/non-NT: ${tuple.local_id}`)
  return { tuple: { source_path: source, line: tuple.line, column: tuple.column, tag: tuple.tag }, slot_id: slot.id, unit_local_id: tuple.local_id, unit_id: unit.id, source_classification: 'SOURCE_ONLY_NOT_RUNTIME_REACHABLE', original_semantic_review_status: slot.semantic_review_status, original_caller_chain_status: mapping.caller_chain_status, status: 'NOT_APPLICABLE', case_local_ids: linked.map(item => item.local_id), case_ids: linked.map(item => item.id), reason: 'No value import,render tag,dynamic module loader or project-global registration reaches this component in the management application. Only these two controls and their resolved related cases are excluded from real-browser execution; no role API,type definition,other role control or AST row is excluded.' }
})
const disposedCaseIds = dispositions.flatMap(item => item.case_ids)
if (new Set(disposedCaseIds).size !== disposedCaseIds.length || dispositions.some(item => slots.find(slot => slot.id === item.slot_id).models.length !== 0)) throw new Error('Source-only scope must remain two distinct non-model controls and their unique cases')
if (slots.length !== 1906) throw new Error(`Locked AST host denominator changed from1906 to${slots.length}; investigate before disposition`)
const output = { schema_version: 1, audit: 'R26', runlabel: 'R26_20261225_feeb236f', source_head: summary.source_head, deployed_commit: summary.deployed_commit, phase: 'STATIC_SOURCE_DISPOSITION_NOT_EXECUTED', read_only: true, source_classification: 'SOURCE_ONLY_NOT_RUNTIME_REACHABLE', raw_artifact_policy: { retain_all_1906_ast_hosts: true, retain_two_original_needs_or_pending_semantic_labels: true, retain_every_generated_case_status_NOT_TESTED: true, no_mapper_or_helper_behavior_change: true }, source_proof: { source_refs: proofFiles, scan_scope: 'frontend/src tracked application source .vue/.ts/.tsx/.js/.jsx; automated registration/import scan is supplemental,not a substitute for the individually recorded full source reads.', matrix_name_references: references, type_only_imports: typeImports, import_meta_glob_count: globs.length, project_global_component_registration_count: registrations.length, nonliteral_dynamic_import_count: nonliteralImports.length, dynamic_component_resolutions: resolutions, dynamic_resolution_rule: 'Only ElementPlus el-button/el-icon are resolved; no Matrix name or arbitrary project component is resolved.' }, denominator: { raw_ast_hosts: slots.length, source_only_control_hosts: dispositions.length, effective_runtime_hosts: slots.length - dispositions.length, source_only_model_fields: 0, actual_related_cases: disposedCaseIds.length }, control_dispositions: dispositions, effective_case_dispositions: disposedCaseIds.map(id => ({ case_id: id, status: 'NOT_APPLICABLE', raw_generated_status: 'NOT_TESTED', execution_evidence: [], applicability_basis: 'The exact control has no production application runtime render caller; not a test PASS or inferred execution.' })), guardrails: ['Do not extend this disposition to RoleActionMatrix type exports,RoleAuthorizationDrawer,RolePageTree,roles pages or role/permission APIs.', 'Resolve current global IDs through stable local IDs after each root rebuild; no guessed or invented case IDs.', 'Source-only control disposal is separate from all other source-field/event review and dynamic verification.'] }
save('source-only-disposition.json', output)
summary.denominator.source_only_control_hosts = dispositions.length
summary.denominator.effective_runtime_ast_hosts = slots.length - dispositions.length
summary.source_only_disposition = { path: directory + 'source-only-disposition.json', sha256: digest(readFileSync(directory + 'source-only-disposition.json')), scope: 'EXACT_TWO_LEGACY_CONTROLS_ONLY', actual_related_cases: disposedCaseIds.length, case_ids: disposedCaseIds, raw_case_status: 'NOT_TESTED', effective_case_status: 'NOT_APPLICABLE', raw_ast_and_mapping_statuses_unchanged: true, dynamic_executed: 0 }
summary.effective_execution_case_status_counts = { NOT_TESTED: cases.length - disposedCaseIds.length, NOT_APPLICABLE: disposedCaseIds.length, PASS: 0, FAIL: 0 }
save('summary.json', summary)
console.log(JSON.stringify({ raw_ast_hosts: slots.length, source_only_control_hosts: dispositions.length, effective_runtime_hosts: slots.length - dispositions.length, source_only_case_count: disposedCaseIds.length, source_only_case_ids: disposedCaseIds, raw_generated_all_NOT_TESTED: cases.every(item => item.status === 'NOT_TESTED'), source_proof_files: proofFiles.length, dynamic_executed: 0 }, null, 2))
