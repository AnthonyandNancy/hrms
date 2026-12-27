/** Read-only R26 inventory builder. Writes only sibling evidence JSON. */
import fs from 'node:fs'
import path from 'node:path'
import cp from 'node:child_process'
import crypto from 'node:crypto'
import YAML from 'yaml'
import { fileURLToPath } from 'node:url'

export const root = process.cwd()
export const out = path.dirname(fileURLToPath(import.meta.url))
const allowed = path.resolve(root, 'docs/testing/evidence/R26_20261225_feeb236f/inventory/backend')
if (out !== allowed) throw new Error('Run from the repository root; unexpected output directory')
export const readJson = p => JSON.parse(fs.readFileSync(p, 'utf8'))
export const writeJson = (name, value) => {
  if (!/^[a-z0-9-]+[.]json$/.test(name)) throw new Error('Invalid evidence filename')
  fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2) + '\n')
}
export const sources = readJson(path.join(out, 'lexical-index.json'))
export const sourceMap = new Map(sources.map(r => [r.path, r]))
export const fileText = new Map(sources.map(r => [r.path, fs.readFileSync(r.path, 'utf8')]))
export const sha256 = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
export const moduleOf = p => p.match(/backend\/app\/Modules\/([^/]+)/)?.[1] ?? (p.includes('/Shared/') ? 'Shared' : p.split('/')[1])
export const classMap = new Map(sources.flatMap(r => r.classes.map(c => [c.name, r])))
export const methodMap = new Map(sources.flatMap(r => r.methods.map(m => [m.class + '@' + m.name, { ...m, path: r.path, module: moduleOf(r.path) }])))
export const methodText = m => (fileText.get(m.path) ?? '').split(/\r?\n/).slice(m.start_line - 1, m.end_line).join('\n')
export const ref = m => ({ path: m.path, class: m.class, method: m.name, start_line: m.start_line, end_line: m.end_line })
export const canonical = p => ('/' + p.replace(/^\//, '')).replace(/\{[^}]+\}/g, '{}').replace(/\$\{[^}]+\}/g, '{}')
const resolveType = (row, name) => {
  name = name.replace(/^\\/, '').replace(/^[?]/, '')
  if (name === 'self' || name === 'static') return row.classes[0]?.name
  if (name.startsWith('App\\')) return name
  const segments = name.split('\\')
  const imp = row.imports.find(i => i.alias === segments[0])
  return imp ? imp.class + (segments.length > 1 ? '\\' + segments.slice(1).join('\\') : '') : (row.namespace ? row.namespace + '\\' : '') + name
}
const implementations = new Map()
const bindings = new Map()
for (const r of sources) {
  const text = fileText.get(r.path)
  for (const match of text.matchAll(/\bimplements\s+([^\{]+)\{/g)) {
    for (const type of match[1].split(',').map(x => x.trim())) {
      const fq = resolveType(r, type)
      const list = implementations.get(fq) ?? []
      list.push(r.classes[0]?.name)
      implementations.set(fq, list.filter(Boolean))
    }
  }
  if (r.path.includes('/Providers/')) {
    for (const match of text.matchAll(/->(?:bind|singleton|bindIf)\(\s*([A-Za-z_\\]+)::class\s*,\s*([A-Za-z_\\]+)::class/g)) {
      bindings.set(resolveType(r, match[1]), resolveType(r, match[2]))
    }
  }
}
const classCandidates = fq => {
  if (!fq) return []
  const row = classMap.get(fq)
  if (row?.classes[0]?.kind !== 'T_INTERFACE') return [fq]
  const bound = bindings.get(fq)
  const candidates = implementations.get(fq) ?? []
  // Multiple dynamic implementations are not all an actual execution path.
  return [fq, ...(bound ? [bound] : candidates.length === 1 ? candidates : [])].filter(Boolean)
}
export const callsFor = m => {
  const row = sourceMap.get(m.path)
  const params = new Map([...m.signature.matchAll(/([A-Za-z_\\][A-Za-z0-9_\\]*)\s+\$([A-Za-z_][A-Za-z0-9_]*)/g)].map(x => [x[2], x[1]]))
  const calls = [...m.calls]
  for (const x of methodText(m).matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)->([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)) {
    if (params.has(x[1])) calls.push({ kind: 'parameter', receiver: x[1], method: x[2], line: m.start_line + methodText(m).slice(0, x.index).split('\n').length - 1 })
  }
  const edges = []
  for (const type of params.values()) {
    const fq = resolveType(row, type)
    if (!type.endsWith('Request') || !classMap.has(fq)) continue
    for (const action of ['rules', 'authorize', 'prepareForValidation', 'withValidator']) {
      const target = methodMap.get(fq + '@' + action)
      if (target) edges.push({ ...ref(target), resolution: 'LARAVEL_FORM_REQUEST_BOUNDARY', call_line: m.start_line })
    }
  }
  for (const call of calls) {
    let fq
    if (call.kind === 'self') fq = m.class
    else if (call.kind === 'property') fq = resolveType(row, row.properties[call.receiver] ?? '')
    else if (call.kind === 'parameter') fq = resolveType(row, params.get(call.receiver))
    else fq = resolveType(row, call.receiver)
    for (const candidate of classCandidates(fq)) {
      const target = methodMap.get(candidate + '@' + call.method)
      if (target && !target.path.includes('/Shared/Authorization/') && !target.path.includes('/Shared/Auth/')) edges.push({ ...ref(target), resolution: candidate === fq ? 'DIRECT_STATIC' : bindings.get(fq) === candidate ? 'REGISTERED_BINDING' : 'IMPLEMENTATION_CANDIDATE', call_line: call.line })
    }
  }
  return edges
}
export const trace = start => {
  const queue = [{ ...start, depth: 0 }], result = [], visited = new Set()
  while (queue.length) {
    const m = queue.shift(), key = m.class + '@' + m.name
    if (visited.has(key)) continue
    visited.add(key); result.push(m)
    if (m.depth >= 10) continue
    for (const edge of callsFor(m)) {
      const target = methodMap.get(edge.class + '@' + edge.method)
      if (target) queue.push({ ...target, depth: m.depth + 1, resolution: edge.resolution })
    }
    if (result.length > 250) throw new Error('Unexpected call graph expansion for ' + key)
  }
  return result
}
const specPath = 'docs/openapi/openapi.yaml'
const specText = fs.readFileSync(specPath, 'utf8')
const document = YAML.parseDocument(specText)
export const spec = document.toJSON()
const schemaResolve = x => x?.$ref ? x.$ref.split('/').slice(1).reduce((obj, key) => obj?.[key], spec) : x
const schemaFields = x => {
  x = schemaResolve(x) ?? {}
  const props = { ...(x.properties ?? {}) }
  const required = new Set(x.required ?? [])
  for (const child of x.allOf ?? []) {
    const c = schemaResolve(child) ?? {}
    Object.assign(props, c.properties ?? {})
    for (const k of c.required ?? []) required.add(k)
  }
  return Object.entries(props).map(([name, value]) => {
    const v = schemaResolve(value) ?? value
    return { name, required: required.has(name), type: v.type ?? null, format: v.format ?? null, enum: v.enum ?? null, minimum: v.minimum ?? null, maximum: v.maximum ?? null, minLength: v.minLength ?? null, maxLength: v.maxLength ?? null, reference: value.$ref ?? null }
  })
}
export const specOperations = Object.entries(spec.paths ?? {}).flatMap(([p, item]) => Object.entries(item).filter(([method]) => /^(get|head|post|put|patch|delete|options)$/.test(method)).map(([method, operation]) => ({ path: p, method: method.toUpperCase(), item, operation })))
const resources = readJson('docs/generated/registered-resources.json')
const pageActions = readJson('docs/generated/action-input.json').actions
const frontendPaths = cp.execFileSync('git', ['ls-files', 'frontend/src'], { encoding: 'utf8' }).trim().split('\n').filter(p => /[.](ts|vue)$/.test(p) && !p.includes('/generated/') && !/[.]test[.]|\/__tests__\//.test(p))
const frontendCalls = []
for (const p of frontendPaths) {
  const text = fs.readFileSync(p, 'utf8')
  for (const x of text.matchAll(/\b(resource(Get|Post|Patch|Put|Delete|BinaryGet)|api\.(get|post|put|patch|delete)|client\.(get|post|put|patch|delete))\s*(?:<[^;]*?>)?\s*\(\s*(['"`])([^'"`]+)\5/g)) {
    const verb = x[2] === 'BinaryGet' ? 'GET' : (x[2] ?? x[3] ?? x[4]).toUpperCase()
    const api = x[6].split('?')[0].replace(/\$\{[^}]+\}/g, '{}')
    if (api.startsWith('/')) frontendCalls.push({ method: verb, path: api.startsWith('/v1/') ? api : '/v1' + api, source: p, line: text.slice(0, x.index).split('\n').length, match: 'STATIC_LITERAL_OR_TEMPLATE' })
  }
}
const runtimeFile = 'docs/testing/evidence/R26_20261225_feeb236f/before-runtime-routes.json'
export const runtimeRoutes = readJson(runtimeFile)
const all = runtimeRoutes.flatMap(r => r.method.split('|').map(method => ({ ...r, method, path: '/' + r.uri.replace(/^\//, ''), key: method + ' /' + r.uri.replace(/^\//, '') }))).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
if (new Set(all.map(x => x.key)).size !== all.length) throw new Error('Duplicate method/path')
export const globalOperations = all.map((r, i) => ({ id: 'R26-API-' + String(i + 1).padStart(4, '0'), ...r }))
const apiSource = fileText.get('backend/routes/api.php')
const sourceRoutes = []
for (const x of apiSource.matchAll(/Route::(get|post|put|patch|delete|options)\s*\(([\s\S]*?);/g)) {
  const action = x[2].match(/\[\s*([A-Za-z_\\][A-Za-z0-9_\\]*)::class\s*,\s*['"]([^'"]+)['"]\s*\]/)
  const invokable = x[2].match(/,\s*([A-Za-z_\\][A-Za-z0-9_\\]*)::class/)
  const row = sourceMap.get('backend/routes/api.php')
  const controller = action ? resolveType(row, action[1]) : invokable ? resolveType(row, invokable[1]) : null
  sourceRoutes.push({ method: x[1].toUpperCase(), controller, action: action?.[2] ?? '__invoke', line: apiSource.slice(0, x.index).split('\n').length, end_line: apiSource.slice(0, x.index + x[0].length).split('\n').length, name: x[2].match(/->name\(['"]([^'"]+)['"]\)/)?.[1] ?? null, declaration: x[0].replace(/\s+/g, ' ').slice(0, 700) })
}
const modelInfo = new Map(sources.filter(r => r.path.includes('/Models/')).flatMap(r => r.classes.map(c => {
  const text = fileText.get(r.path), explicit = text.match(/\$table\s*=\s*['"]([^'"]+)['"]/)?.[1]
  return [c.name, { model: c.name, module: moduleOf(r.path), path: r.path, table: explicit ?? null, table_provenance: explicit ? 'EXPLICIT_MODEL_TABLE' : 'NOT_DECLARED_REQUIRES_SCHEMA_JOIN' }]
})))
const entitiesFor = chain => {
  const result = new Map()
  for (const m of chain) {
    const row = sourceMap.get(m.path), text = methodText(m)
    for (const imp of row.imports) {
      if (modelInfo.has(imp.class) && new RegExp('\\b' + imp.alias + '\\b').test(text)) result.set(imp.class, modelInfo.get(imp.class))
    }
    if (modelInfo.has(m.class)) result.set(m.class, modelInfo.get(m.class))
    for (const x of text.matchAll(/DB::table\(\s*['"]([^'"]+)['"]/g)) result.set('TABLE:' + x[1], { table: x[1], module: moduleOf(m.path), path: m.path, line: m.start_line + text.slice(0, x.index).split('\n').length - 1, table_provenance: 'RAW_TABLE_REFERENCE_NOT_OWNERSHIP_ASSERTION' })
  }
  return [...result.values()]
}
const ruleSections = { Payroll: 'Payroll', People: 'People / V2.5 management actor and employee subject', Organization: 'Effective-dated fact kernel and single-company architecture', Lifecycle: 'Workflow and effect separation', Workflow: 'Workflow and effect separation', Time: 'UTC storage / business calendar / payroll snapshots', Talent: 'Recruitment / performance / training thin-slice boundaries', Platform: 'Imports / platform envelope / idempotency', Engagement: 'Management-only notice workspace', Reporting: 'Projection freshness / field ceilings / export reauthorization' }
export const validationFor = m => {
  const text = methodText(m), result = m.validation_rules.map(v => ({ ...v, path: m.path, method: m.name }))
  for (const x of text.matchAll(/['"]([A-Za-z_][A-Za-z0-9_.*-]*)['"]\s*=>\s*\[([\s\S]{0,1600}?)\]/g)) {
    const rules = [...x[2].matchAll(/['"]([^'"\n]+)['"]/g)].map(y => y[1]).filter(y => /^(required|nullable|sometimes|integer|string|numeric|boolean|email|date|array|file|mimes|exists|in|regex|min|max|unique|present|prohibited|size|accepted|after|before|distinct|digits|url)(:|_|$)/.test(y))
    const custom = [...x[2].matchAll(/new\s+([A-Za-z_\\][A-Za-z0-9_\\]*)/g)].map(y => y[1])
    if (rules.length || custom.length) result.push({ field: x[1], rules, custom_rules: custom, line: m.start_line + text.slice(0, x.index).split('\n').length - 1, path: m.path, method: m.name, extraction: 'ARRAY_RULE_PARTIAL_TOKEN_TEXT_VERIFY_FULL_SOURCE_FOR_NESTED_ARRAYS' })
  }
  return result
}
export const operations = globalOperations.filter(r => !r.action.split('\\').includes('IAM')).map(r => {
  const [controller, action = '__invoke'] = r.action.split('@')
  const m = methodMap.get(controller + '@' + action)
  const module = controller.split('\\')[2] ?? 'Platform'
  const chain = m ? trace(m) : []
  const normalized = canonical(r.path)
  const contractMatches = specOperations.filter(s => s.method === (r.method === 'HEAD' ? 'GET' : r.method) && canonical(s.path) === normalized)
  const contract = contractMatches[0], op = contract?.operation
  const node = contract ? document.getIn(['paths', contract.path, contract.method.toLowerCase()], true) : null
  const sourceCandidates = sourceRoutes.filter(s => s.controller === controller && s.action === action && s.method === (r.method === 'HEAD' ? 'GET' : r.method))
  const registration = sourceCandidates.find(s => s.name === r.name) ?? sourceCandidates[0]
  const capabilities = r.middleware.filter(x => x.startsWith('capability:')).map(x => { const parts = x.slice(11).split(','); const [code, anchor = 'SELF', parameter = null] = parts; return { code, anchor, parameter, anchor_explicit: parts.length > 1, default_anchor_note: parts.length > 1 ? null : 'SELF syntax default without concrete selector is a permits gate, not proof of business SELF grant.', source: 'DEPLOYED_REGISTERED_MIDDLEWARE' } })
  const body = schemaResolve(op?.requestBody), bodySchema = body?.content?.['application/json']?.schema ?? body?.content?.['multipart/form-data']?.schema
  const pages = Object.values(resources.pages).filter(p => (p.required_apis ?? []).some(api => { const space = api.indexOf(' '); return api.slice(0, space) === r.method && canonical(api.slice(space + 1)) === normalized })).map(p => ({ page_code: p.page_code, path: p.path, component_key: p.component_key, kind: p.kind }))
  const actions = pageActions.filter(a => { const space = a.api.indexOf(' '); return a.api.slice(0, space) === r.method && canonical(a.api.slice(space + 1)) === normalized }).map(a => ({ page_code: a.pageCode, action_key: a.key, disposition: a.disposition ?? 'PAGE_ACTION', ui: a.ui, capability: a.capability }))
  const actualCalls = frontendCalls.filter(c => c.method === r.method && canonical(c.path) === normalized)
  const tx = chain.flatMap(x => x.transactions.map(t => ({ ...t, path: x.path, method: x.name })))
  const async = chain.flatMap(x => x.async.map(t => ({ ...t, path: x.path, method: x.name })))
  const validators = chain.flatMap(validationFor)
  const idem = r.middleware.some(x => x.endsWith('IdempotentCommand')) || chain.some(x => /IdempotencyService|CommandRunner|IdempotencyRunner/.test(x.class))
  return {
    id: r.id, method: r.method, route: r.path, key: r.key, module, transport_alias: r.method === 'HEAD', alias_of: r.method === 'HEAD' ? globalOperations.find(x => x.method === 'GET' && x.path === r.path)?.id : null,
    status: 'NOT_TESTED', runtime_evidence: { path: runtimeFile, sha256: sha256(runtimeFile), deployed_commit: 'feeb236fe23cd2d9601058e716d24a3aef5d48b2', proof: 'REGISTERED_ROUTE_ONLY_NOT_HTTP_EXECUTION' },
    route_source: registration ? { path: 'backend/routes/api.php', ...registration, alternatives: sourceCandidates.length } : { path: 'backend/routes/api.php', resolution: 'UNRESOLVED_STATIC_DECLARATION' },
    route_name: r.name, controller: m ? ref(m) : { class: controller, method: action, resolution: 'NOT_IN_SOURCE_INDEX' },
    service_chain: chain.filter(x => x.class !== controller && !x.path.includes('/Models/')).map(x => ({ ...ref(x), depth: x.depth, resolution: x.resolution ?? 'DIRECT_STATIC' })),
    chain_semantics: 'STATIC_REFERENCES_AND_REGISTERED_OR_CANDIDATE_BINDINGS; NOT_RUNTIME_CALL_TRACE',
    validation: { request_type: m?.signature.match(/([A-Za-z_][A-Za-z0-9_]*Request)\s+\$/)?.[1] ?? null, fields: validators, source_rules_require_array_and_custom_rule_review: true, contract_body_fields: schemaFields(bodySchema), content_types: Object.keys(body?.content ?? {}), parameters: [...(contract?.item.parameters ?? []), ...(op?.parameters ?? [])].map(schemaResolve).filter(Boolean).map(p => ({ name: p.name, in: p.in, required: p.required ?? false, schema: p.schema ?? null })) },
    capability: capabilities, middleware: r.middleware, anchor: { registered: capabilities.map(c => ({ type: c.anchor, parameter: c.parameter })), path_parameters: [...r.path.matchAll(/\{([^}]+)\}/g)].map(x => x[1]), compiled_anchor_types: op?.['x-anchor-types'] ?? null, policy_note: 'Middleware presence is not row/object/field authorization evidence; IAM agent owns evaluator audit.' },
    entities: entitiesFor(chain), transaction: { boundaries: tx, locks: chain.flatMap(x => x.locks.map(t => ({ ...t, path: x.path, method: x.name }))), atomicity: tx.length ? 'SOURCE_BOUNDARY_PRESENT_RUNTIME_ROLLBACK_NOT_TESTED' : 'NO_STATIC_BOUNDARY_FOUND_NOT_A_DEFECT_ASSERTION', idempotency: idem ? 'SOURCE_LEDGER_OR_COMMAND_RUNNER' : 'NO_GENERAL_LEDGER_DETECTED_CHECK_DOMAIN_IDEMPOTENCY' },
    asynchronous: { dispatches: async, detected: async.length > 0, note: 'Dispatch/sync fallback and actual queue worker configuration require runtime evidence.' },
    page_mapping: { declared_pages: pages, actions, actual_static_calls: actualCalls, service_api: (resources.service_apis ?? []).filter(s => canonical(typeof s === 'string' ? s.slice(s.indexOf(' ') + 1) : s.api?.slice(s.api.indexOf(' ') + 1) ?? '') === normalized), classification: pages.length || actions.length ? 'PAGE_MANIFEST' : actualCalls.length ? 'SOURCE_CALL_WITHOUT_PAGE_DECLARATION' : r.method === 'HEAD' ? 'IMPLICIT_HEAD_NO_PAGE_REQUIRED' : 'NO_PAGE_MAPPING_FOUND_REVIEW_SERVICE_OR_DIRECT_API' },
    business_rules: [{ path: 'docs/07-business-rules.md', subject: ruleSections[module] ?? 'Module-owned contracts' }, { path: 'AGENTS.md', rules: [2, 3, 7, 10, 11, 12, 15, 16, 21, 22] }],
    expected: { contract: op ? { path: specPath, line: node?.range ? specText.slice(0, node.range[0]).split('\n').length : null, method: contract.method, route: contract.path, operation_id: op.operationId ?? null, summary: op.summary ?? null, responses: Object.keys(op.responses ?? {}), response_media: Object.fromEntries(Object.entries(op.responses ?? {}).map(([status, response]) => [status, Object.keys(schemaResolve(response)?.content ?? {})])), capability: op['x-capability'] ?? null, implicit_get_contract_for_head: r.method === 'HEAD' } : null, success_statuses: Object.keys(op?.responses ?? {}).filter(x => /^2[0-9][0-9]$/.test(x)).map(Number), source_reason_candidates: [...new Set(chain.flatMap(x => x.reasons.map(t => t.reason)))], rejection_baseline: { unauthenticated: capabilities.length ? 401 : 'REVIEW_PUBLIC_ALLOWLIST', missing_capability: capabilities.length ? 403 : null, validation: 422, concealed_object: 404, invalid_transition: 409 }, no_success_claim: true },
    execution_preconditions: { real_actor: 'Use an approved authenticated management actor with server-issued session, current compiled capability, correct anchor/field ceiling and required MFA; never create or widen grants for a test.', subject: 'Bind identifiers from a successful authorized canonical list/detail/reference response; no invented employee, person, case, run or file identifiers.', writes: ['GET', 'HEAD', 'OPTIONS'].includes(r.method) ? 'READ_ONLY_ROUTE_MAY_AUDIT_OR_CONSUME_DOWNLOAD_COUNT_CHECK_SOURCE' : 'BLOCKED_UNTIL_ISOLATED_SYNTHETIC_DATASET_AND_EXPLICIT_WRITE_APPROVAL', side_effect_warning: chain.some(x => x.side_effects.length > 0) ? 'STATIC_SIDE_EFFECT_REFERENCES_PRESENT' : null },
  }
})
writeJson('operations-global-ids.json', globalOperations.map(r => ({ id: r.id, method: r.method, route: r.path, action: r.action, scope: r.action.split('\\').includes('IAM') ? 'DELEGATED_IAM' : 'BACKEND' })))
writeJson('operations.json', operations)
writeJson('operation-denominators.json', { scheme: 'All DEPLOYED routes split method then sort ASCII METHOD SPACE PATH; global IDs assigned before module exclusion.', deployed_routes: runtimeRoutes.length, deployed_method_paths: globalOperations.length, backend_explicit_routes: operations.filter(x => !x.transport_alias).length, backend_method_paths: operations.length, implicit_head: operations.filter(x => x.transport_alias).length, source_index: { files: sources.length, methods: sources.reduce((s, r) => s + r.methods.length, 0), newline_counted_lines: sources.reduce((s, r) => s + r.lines, 0), machine_read_not_semantic_claim: true }, by_module: Object.fromEntries([...new Set(operations.map(o => o.module))].sort().map(module => [module, { explicit_routes: operations.filter(o => o.module === module && !o.transport_alias).length, method_paths: operations.filter(o => o.module === module).length }])), openapi_operations: specOperations.length, missing_contract: operations.filter(o => !o.expected.contract).map(o => o.id), missing_controller: operations.filter(o => o.controller.resolution).map(o => o.id), missing_static_registration: operations.filter(o => o.route_source.resolution).map(o => o.id) })
console.log(JSON.stringify({ operations: operations.length, explicit: operations.filter(x => !x.transport_alias).length, head: operations.filter(x => x.transport_alias).length, missing_contract: operations.filter(x => !x.expected.contract).length, missing_controller: operations.filter(x => x.controller.resolution).length, missing_static_registration: operations.filter(x => x.route_source.resolution).length }))
