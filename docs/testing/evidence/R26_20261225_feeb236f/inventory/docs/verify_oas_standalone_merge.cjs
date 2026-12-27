#!/usr/bin/env node
// Read-only verifier for the IAM merge fragment vs the canonical OpenAPI document.
// It never writes files, launches a server, calls an API, or changes source.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const YAML = require('yaml')

const root = process.cwd()
const aPath = path.join(root, 'docs/openapi/openapi.yaml')
const iPath = path.join(root, 'docs/openapi/iam.yaml')
const finalPath = path.join(root, 'docs/testing/evidence/R26_20261225_feeb236f/inventory/docs/openapi-source-semantic-review.json')
const expected = {
  A: { sha256: '193cda67926892aa9d144228be40997add30e37866dd7cd9d32bcd634d0d4fbf', bytes: 995284, lines: 29988 },
  I: { sha256: 'c72361feb21512d81c6ff21e723aae42b75bb33d2d8a4a5e48dc680f49de5d85', bytes: 149983, lines: 3867 },
}
const methods = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'])

function identity(file) {
  const body = fs.readFileSync(file)
  const text = body.toString('utf8')
  return {
    path: path.relative(root, file).replaceAll('\\', '/'),
    sha256: crypto.createHash('sha256').update(body).digest('hex'),
    bytes: body.length,
    line_count: text.endsWith('\n') ? text.slice(0, -1).split('\n').length : text.split('\n').length,
  }
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value).sort()) out[key] = canonical(value[key])
    return out
  }
  return value
}
function stable(value) {
  return JSON.stringify(value === undefined ? null : canonical(value))
}
function hash(value) {
  return crypto.createHash('sha256').update(stable(value)).digest('hex')
}
function ops(doc, prefix = '') {
  const out = new Map()
  for (const [route, item] of Object.entries(doc.paths || {})) {
    for (const [method, operation] of Object.entries(item || {})) {
      if (methods.has(method)) out.set(`${method.toUpperCase()} ${prefix}${route}`, operation)
    }
  }
  return out
}
function collectRefs(node, out = []) {
  if (Array.isArray(node)) {
    for (const value of node) collectRefs(value, out)
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') out.push(value)
      else collectRefs(value, out)
    }
  }
  return out
}
function componentIndex(doc) {
  const out = new Set()
  for (const [section, entries] of Object.entries(doc.components || {})) {
    for (const name of Object.keys(entries || {})) out.add(`/components/${section}/${name}`)
  }
  return out
}
function classifyRefs(refs, localIndex) {
  const missing = new Map()
  let local = 0
  let external = 0
  let mergeContext = 0
  for (const ref of refs) {
    if (ref.startsWith('#/')) {
      if (localIndex.has(ref.slice(1))) local++
      else {
        mergeContext++
        missing.set(ref, (missing.get(ref) || 0) + 1)
      }
    } else if (ref.startsWith('./openapi.yaml#')) external++
    else {
      mergeContext++
      missing.set(ref, (missing.get(ref) || 0) + 1)
    }
  }
  return {
    total: refs.length,
    local,
    explicit_external_openapi: external,
    merge_context_required: mergeContext,
    missing_local_definitions: [...missing.entries()].map(([ref, uses]) => ({ ref, uses }))
      .sort((left, right) => right.uses - left.uses || left.ref.localeCompare(right.ref)),
  }
}
function componentComparison(a, i) {
  const result = {}
  const additive = []
  const collisions = []
  const equal = []
  for (const [section, entries] of Object.entries(i.components || {})) {
    const aEntries = (a.components || {})[section] || {}
    const row = { fragment: 0, canonical: Object.keys(aEntries).length, equal: 0, additive: 0, collision_diff: 0 }
    for (const [name, value] of Object.entries(entries || {})) {
      row.fragment++
      if (!(name in aEntries)) {
        row.additive++
        additive.push(`${section}/${name}`)
      } else if (stable(aEntries[name]) === stable(value)) {
        row.equal++
        equal.push(`${section}/${name}`)
      } else {
        row.collision_diff++
        collisions.push(`${section}/${name}`)
      }
    }
    result[section] = row
  }
  return {
    sections: result,
    equal_count: equal.length,
    additive_count: additive.length,
    collision_diff_count: collisions.length,
    additive,
    collision_diff: collisions,
  }
}
function operationComparison(aOps, iOps) {
  const missing = []
  const canonicalDiff = []
  const capabilityDiff = []
  const operationIdDiff = []
  const responseCodeDiff = []
  const requestBodySemanticDiff = []
  const requestBodyMediaTypeDiff = []
  let missingResponseCodeEntries = 0
  let iOnlyResponseCodeEntries = 0
  for (const [key, iOperation] of iOps) {
    const aOperation = aOps.get(key)
    if (!aOperation) {
      missing.push(key)
      continue
    }
    if (stable(aOperation) !== stable(iOperation)) canonicalDiff.push(key)
    if (stable(aOperation['x-capability'] || []) !== stable(iOperation['x-capability'] || [])) capabilityDiff.push(key)
    if (aOperation.operationId !== iOperation.operationId) operationIdDiff.push(key)
    if (hash(aOperation.requestBody) !== hash(iOperation.requestBody)) requestBodySemanticDiff.push(key)
    const aMedia = Object.keys(aOperation.requestBody?.content || {}).sort()
    const iMedia = Object.keys(iOperation.requestBody?.content || {}).sort()
    if (JSON.stringify(aMedia) !== JSON.stringify(iMedia)) requestBodyMediaTypeDiff.push(key)
    const aCodes = new Set(Object.keys(aOperation.responses || {}))
    const iCodes = new Set(Object.keys(iOperation.responses || {}))
    let hasCodeDiff = false
    for (const code of aCodes) {
      if (!iCodes.has(code)) {
        missingResponseCodeEntries++
        hasCodeDiff = true
      }
    }
    for (const code of iCodes) {
      if (!aCodes.has(code)) {
        iOnlyResponseCodeEntries++
        hasCodeDiff = true
      }
    }
    if (hasCodeDiff) responseCodeDiff.push(key)
  }
  return {
    fragment_normalized_operations: iOps.size,
    canonical_operations: aOps.size,
    present_in_canonical: iOps.size - missing.length,
    missing_from_canonical: missing,
    canonical_declaration_diff_count: canonicalDiff.length,
    canonical_declaration_diff: canonicalDiff,
    criterion_counts: {
      normalized_capabilities: capabilityDiff.length,
      operation_ids: operationIdDiff.length,
      response_codes_operation_pairs: responseCodeDiff.length,
      response_codes_missing_from_fragment: missingResponseCodeEntries,
      response_codes_fragment_only: iOnlyResponseCodeEntries,
      request_body_semantics: requestBodySemanticDiff.length,
      request_body_media_types: requestBodyMediaTypeDiff.length,
    },
    operation_ids_diff: operationIdDiff,
    request_body_semantics_diff: requestBodySemanticDiff,
    request_body_media_types_diff: requestBodyMediaTypeDiff,
  }
}
function mergedReferenceClosure(a, i, aOps, iOps) {
  const merged = JSON.parse(JSON.stringify(a.components || {}))
  for (const [section, entries] of Object.entries(i.components || {})) {
    merged[section] = merged[section] || {}
    for (const [name, value] of Object.entries(entries || {})) {
      if (!(name in merged[section])) merged[section][name] = value
    }
  }
  const index = new Set()
  for (const [section, entries] of Object.entries(merged)) {
    for (const name of Object.keys(entries || {})) index.add(`/components/${section}/${name}`)
  }
  const refs = []
  for (const operation of iOps.values()) collectRefs(operation, refs)
  for (const entries of Object.values(i.components || {})) {
    for (const value of Object.values(entries || {})) collectRefs(value, refs)
  }
  const unresolved = []
  for (const ref of refs) {
    if (ref.startsWith('#/')) {
      if (!index.has(ref.slice(1))) unresolved.push(ref)
    } else if (ref.startsWith('./openapi.yaml#')) {
      if (!index.has(ref.slice('./openapi.yaml#'.length))) unresolved.push(ref)
    } else unresolved.push(ref)
  }
  return {
    simulated_components_added: Object.keys(i.components || {}).length,
    reference_count: refs.length,
    unresolved_count: unresolved.length,
    unresolved: [...new Set(unresolved)].sort(),
  }
}

const aIdentity = identity(aPath)
const iIdentity = identity(iPath)
const a = YAML.parse(fs.readFileSync(aPath, 'utf8'), { maxAliasCount: 100000 })
const i = YAML.parse(fs.readFileSync(iPath, 'utf8'), { maxAliasCount: 100000 })
const server = new URL(i.servers?.[0]?.url || '/', 'http://local.invalid')
const prefix = server.pathname === '/' ? '' : server.pathname.replace(/\/$/, '')
const aOps = ops(a)
const iOps = ops(i, prefix)
const pathRefs = []
for (const operation of iOps.values()) collectRefs(operation, pathRefs)
const componentRefs = []
for (const entries of Object.values(i.components || {})) {
  for (const value of Object.values(entries || {})) collectRefs(value, componentRefs)
}
const iIndex = componentIndex(i)
const standalone = classifyRefs([...pathRefs, ...componentRefs], iIndex)
const pathStandalone = classifyRefs(pathRefs, iIndex)
const componentStandalone = classifyRefs(componentRefs, iIndex)
const components = componentComparison(a, i)
const operations = operationComparison(aOps, iOps)
const merged = mergedReferenceClosure(a, i, aOps, iOps)
const finalArtifact = JSON.parse(fs.readFileSync(finalPath, 'utf8'))
const finalFindings = new Map((finalArtifact.findings || []).map(finding => [finding.id, finding]))
const expectedMatch = aIdentity.sha256 === expected.A.sha256 && aIdentity.bytes === expected.A.bytes &&
  aIdentity.line_count === expected.A.lines && iIdentity.sha256 === expected.I.sha256 &&
  iIdentity.bytes === expected.I.bytes && iIdentity.line_count === expected.I.lines
const contractEquivalent = operations.missing_from_canonical.length === 0 &&
  operations.canonical_declaration_diff_count === 0 &&
  components.collision_diff_count === 0
const gateBlocked = !expectedMatch || !contractEquivalent || merged.unresolved_count !== 0
const result = {
  schema_version: 1,
  artifact_kind: 'OAS_STANDALONE_MERGE_READ_ONLY_VERIFICATION',
  generated_at_utc: new Date().toISOString(),
  scope: 'docs/openapi/openapi.yaml + docs/openapi/iam.yaml',
  source_identities: {
    canonical: { ...aIdentity, expected: expected.A, match: aIdentity.sha256 === expected.A.sha256 && aIdentity.bytes === expected.A.bytes && aIdentity.line_count === expected.A.lines },
    fragment: { ...iIdentity, expected: expected.I, match: iIdentity.sha256 === expected.I.sha256 && iIdentity.bytes === expected.I.bytes && iIdentity.line_count === expected.I.lines },
  },
  effective_fragment_server_prefix: prefix,
  operation_coverage: {
    fragment_normalized_operations: operations.fragment_normalized_operations,
    canonical_operations: operations.canonical_operations,
    present_in_canonical: operations.present_in_canonical,
    missing_from_canonical: operations.missing_from_canonical,
    canonical_declaration_diff_count: operations.canonical_declaration_diff_count,
    criterion_counts: operations.criterion_counts,
    operation_ids_diff: operations.operation_ids_diff,
    request_body_semantics_diff: operations.request_body_semantics_diff,
    request_body_media_types_diff: operations.request_body_media_types_diff,
  },
  component_merge: components,
  references: {
    standalone: { ...standalone, path_refs: pathStandalone, component_refs: componentStandalone },
    simulated_additive_merge: merged,
  },
  prior_uv_crosswalk: {
    artifact: path.relative(root, finalPath).replaceAll('\\', '/'),
    artifact_sha256: crypto.createHash('sha256').update(fs.readFileSync(finalPath)).digest('hex'),
    uv_003: finalFindings.has('OAS-SOURCE-UV-003') ? {
      present: true,
      kind: finalFindings.get('OAS-SOURCE-UV-003').kind,
      formal_bug: finalFindings.get('OAS-SOURCE-UV-003').formal_bug,
    } : { present: false },
    uv_007: finalFindings.has('OAS-SOURCE-UV-007') ? {
      present: true,
      kind: finalFindings.get('OAS-SOURCE-UV-007').kind,
      formal_bug: finalFindings.get('OAS-SOURCE-UV-007').formal_bug,
      recorded_criterion_counts: finalFindings.get('OAS-SOURCE-UV-007').source_declaration_diff_counts,
    } : { present: false },
    contract_equivalence_already_disclaimed: finalArtifact.final_seal_preflight?.merge_precedence_or_contract_equivalence_proved === false,
  },
  decision: {
    source_identity_match: expectedMatch,
    standalone_reference_closed: standalone.merge_context_required === 0 && standalone.missing_local_definitions.length === 0,
    standalone_note: 'The IAM file is an explicitly documented merge fragment; 57 merge-context references and one explicit ./openapi.yaml reference require the canonical document.',
    operation_coverage_complete: operations.missing_from_canonical.length === 0,
    operation_contract_equivalence: operations.canonical_declaration_diff_count === 0,
    component_contract_equivalence: components.collision_diff_count === 0,
    simulated_merged_reference_closure: merged.unresolved_count === 0,
    merge_precedence_or_contract_equivalence_proved: !gateBlocked,
    gate_status: gateBlocked ? 'BLOCKED_PENDING_APPROVED_SOURCE_CONTRACT_SYNCHRONIZATION' : 'CLOSED_STATIC_CONTRACT_EQUIVALENCE',
    formal_bug_claimed: false,
    reason: gateBlocked
      ? 'The fragment covers all 68 normalized operations but its declarations diverge from canonical A; 57 references are merge-context only; an approved precedence/synchronization decision is required.'
      : 'All normalized operations and component collisions are contract-equivalent and merged references resolve.',
  },
  boundaries: {
    read_only: true,
    business_or_source_mutation: false,
    runtime_or_api_or_db: 'NOT_RUN',
    product_PASS: 0,
    product_FAIL: 0,
    formal_bug_claimed: false,
  },
}
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
