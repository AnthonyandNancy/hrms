/** Merge real semantic records only; hashes/lexical extraction cannot become a human FULL review. */
import fs from 'node:fs'
import path from 'node:path'
import { out, sourceMap, sources, operations, globalOperations, canonical } from './build-inventory.mjs'
const candidateDocuments = [
  'semantic-review.json', 'time-semantic.json', 'payroll-talent-semantic.json', 'platform-semantic.json', 'shared-semantic.json', 'organization-semantic.json', 'people-semantic.json', 'reporting-semantic.json', 'workflow-verification-cases.json',
  '../lead-engagement-semantic.json', '../lead-reporting-semantic.json', '../lead-organization-semantic.json', '../iam/source-files.json', '../data/source-files.json',
]
export const semanticDocuments = candidateDocuments.filter(name => fs.existsSync(path.resolve(out, name))).map(name => ({ name, data: JSON.parse(fs.readFileSync(path.resolve(out, name), 'utf8')) }))
const array = value => Array.isArray(value) ? value : value && typeof value === 'object' ? Object.entries(value).map(([key, v]) => typeof v === 'object' && v !== null ? { id: key, ...v } : { id: key, description: v }) : []
const hasActualNote = value => typeof value === 'string' ? value.trim().length > 0 && !value.startsWith('Peer human FULL_OBSERVED record;') : Array.isArray(value) ? value.some(hasActualNote) : value && typeof value === 'object' ? Object.values(value).some(hasActualNote) : false
const actualNote = raw => [raw.review_notes, raw.notes, raw.semantic_summary, raw.manual_semantic_review_note, raw.semantic_review_note, raw.human_semantic_note, raw.semantic_review?.review_notes, raw.semantic_review?.notes, raw.semantic_review?.human_semantic_note, raw.semantic_review?.semantic_review_note, raw.semantic_review?.note, raw.semantic_review?.summary].find(hasActualNote)
const normalizeRanges = value => array(value).map(r => Array.isArray(r) ? [Number(r[0]), Number(r[1])] : [Number(r.from ?? r.start ?? r.start_line), Number(r.to ?? r.end ?? r.end_line)]).filter(r => Number.isInteger(r[0]) && Number.isInteger(r[1]) && r[0] > 0 && r[1] >= r[0])
const union = ranges => ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]).reduce((acc, r) => { const tail = acc.at(-1); if (tail && r[0] <= tail[1] + 1) tail[1] = Math.max(tail[1], r[1]); else acc.push([...r]); return acc }, [])
const complement = (ranges, lines) => { const result = []; let next = 1; for (const [a, b] of ranges) { if (a > next) result.push([next, a - 1]); next = Math.max(next, b + 1) } if (next <= lines) result.push([next, lines]); return result }
export const reviewed = new Map()
export const semanticMergeWarnings = []
for (const document of semanticDocuments) {
  const records = [...(document.data.reviewed_files ?? document.data.files ?? document.data.source_files ?? []), ...array(document.data.supporting_sources ?? document.data.supplementary_sources)]
  for (const raw of records) {
    if (document.name === '../data/source-files.json' && raw.semantic_status === 'FULL_SEMANTIC_COMPLETE_BY_PEER') continue
    const source = sourceMap.get(raw.path)
    if (!source) continue
    const mode = raw.read_mode ?? raw.review_mode ?? raw.review_status ?? raw.mode ?? raw.reading_method ?? raw.human_review ?? raw.semantic_status ?? ''
    const explicitFull = /^FULL_SEMANTIC(?:_SUPPORTING)?$/.test(mode) || mode === 'FULL_OBSERVED' || mode === 'FULL_SEMANTIC_COMPLETE' || /^FULL_SEMANTIC_COMPLETE(?:_BY_PEER)?$/.test(raw.semantic_status ?? '')
    const explicitPartial = /PARTIAL_SEMANTIC|PARTIAL_OBSERVED/.test(mode) || /PARTIAL_SEMANTIC/.test(raw.semantic_status ?? '')
    if (!explicitFull && !explicitPartial) continue
    const ranges = union(normalizeRanges(raw.covered_lines ?? raw.read_ranges ?? raw.manual_semantic_ranges ?? raw.observed_line_ranges ?? raw.observed_ranges ?? []))
    if (!ranges.length) { semanticMergeWarnings.push({ path: raw.path, document: document.name, reason: 'SEMANTIC_LABEL_HAS_NO_OBSERVED_RANGE; not counted' }); continue }
    if (raw.sha256 !== source.sha256) throw new Error('Semantic hash mismatch: ' + document.name + ':' + raw.path)
    if (ranges.some(([a, b]) => a > source.lines || b > source.lines)) throw new Error('Semantic range beyond source: ' + document.name + ':' + raw.path)
    const note = actualNote(raw)
    if (!hasActualNote(note)) { semanticMergeWarnings.push({ path: raw.path, document: document.name, raw_mode: mode, sha256: source.sha256, reason: 'SEMANTIC_LABEL_WITHOUT_ACTUAL_OWNER_NOTE; excluded provenance, not counted', covered_lines: ranges, disposition: 'EXCLUDED_SOURCE_PROVENANCE_NOT_A_BUSINESS_DEFECT' }); continue }
    const previous = reviewed.get(raw.path)
    const combined = union([...(previous?.covered_lines ?? []), ...ranges])
    const remaining = complement(combined, source.lines)
    const full = remaining.length === 0
    if (explicitFull && !full) semanticMergeWarnings.push({ path: raw.path, document: document.name, reason: 'FULL_LABEL_WITH_UNREAD_RANGES; downgraded to partial', remaining_lines: remaining })
    const provenance = { document: document.name, reviewer: raw.reviewer ?? raw.semantic_reviewer ?? document.data.reviewer ?? document.data.owner_agent ?? 'peer', raw_mode: mode, covered_lines: ranges, review_notes: note }
    reviewed.set(raw.path, { path: raw.path, sha256: source.sha256, read_mode: full ? 'FULL_SEMANTIC' : 'PARTIAL_SEMANTIC', semantic_status: full ? 'FULL_SEMANTIC_COMPLETE' : 'PARTIAL_NOT_COMPLETE', line_count: source.lines, covered_lines: combined, remaining_lines: remaining, reviewer: previous?.reviewer ?? provenance.reviewer, review_notes: previous ? [...array(previous.review_notes), note] : [note], provenance: [...(previous?.provenance ?? []), provenance], runtime_status: 'NOT_TESTED' })
  }
}
export const resolveApiStrings = strings => {
  const resolved = [], unresolved = []
  for (const text of strings) {
    if (typeof text !== 'string') continue
    const match = text.match(/^([A-Z]+(?:\/[A-Z]+)*)\s+(\/v1\/[A-Za-z0-9_{}./:-]+)$/)
    if (!match) continue
    for (const method of match[1].split('/')) {
      const o = operations.find(o => !o.transport_alias && o.method === method && canonical(o.route) === canonical(match[2]))
      const delegated = !o && globalOperations.find(x => x.method === method && canonical(x.path) === canonical(match[2]))
      if (o) resolved.push({ id: o.id, interface: o.key, scope: 'BACKEND' })
      else if (delegated) resolved.push({ id: delegated.id, interface: delegated.key, scope: 'DELEGATED_IAM_PREREQUISITE' })
      else unresolved.push(method + ' ' + match[2])
    }
  }
  return { resolved: [...new Map(resolved.map(x => [x.id, x])).values()], unresolved: [...new Set(unresolved)] }
}
const collectApiStrings = value => typeof value === 'string' ? [...value.matchAll(/\b((?:GET|POST|PUT|PATCH|DELETE|HEAD)(?:\/[A-Z]+)*)\s+(\/v1\/[A-Za-z0-9_{}./:-]+)/g)].map(m => m[1] + ' ' + m[2]) : Array.isArray(value) ? value.flatMap(collectApiStrings) : value && typeof value === 'object' ? [...(/^(GET|POST|PUT|PATCH|DELETE|HEAD)$/i.test(value.method ?? '') && /^\/v1\//.test(value.route ?? value.path ?? '') ? [String(value.method).toUpperCase() + ' ' + (value.route ?? value.path)] : []), ...Object.values(value).flatMap(collectApiStrings)] : []
const collectApiIds = value => typeof value === 'string' ? (/^R26-API-[0-9]{4}$/.test(value) ? [value] : []) : Array.isArray(value) ? value.flatMap(collectApiIds) : value && typeof value === 'object' ? Object.values(value).flatMap(collectApiIds) : []
const resolveApiReferences = value => {
  const result = resolveApiStrings(collectApiStrings(value))
  for (const id of new Set(collectApiIds(value))) {
    const own = operations.find(o => o.id === id), global = globalOperations.find(o => o.id === id)
    if (own) result.resolved.push({ id, interface: own.key, scope: 'BACKEND' })
    else if (global) result.resolved.push({ id, interface: global.key, scope: 'DELEGATED_IAM_PREREQUISITE' })
    else result.unresolved.push('UNKNOWN_CANONICAL_API_ID:' + id)
  }
  return { resolved: [...new Map(result.resolved.map(x => [x.id, x])).values()], unresolved: [...new Set(result.unresolved)] }
}
export const semanticFlows = semanticDocuments.flatMap(document => array(document.data.flows).map(flow => ({ ...flow, provenance_document: document.name, status: 'NOT_TESTED', runtime_evidence: 'NONE_BY_THIS_AGENT', api_resolution: resolveApiReferences(flow) })))
export const semanticRisks = semanticDocuments.flatMap(document => array(document.data.unverified_risks ?? document.data.risks ?? document.data.static_risks).map(risk => ({ ...risk, provenance_document: document.name, status: 'UNVERIFIED', confirmed_defect: false, runtime_evidence: 'NONE_BY_THIS_AGENT', api_resolution: resolveApiReferences(risk) })))
export const semanticCaseRecommendations = semanticDocuments.flatMap(document => array(document.data.case_recommendations ?? document.data.cases ?? []).map(c => ({ ...c, source_case_id: c.id ?? null, provenance_document: document.name, status: 'NOT_TESTED', execution_readiness: 'NOT_STARTED', runnable: typeof c.seam === 'string' && c.seam.startsWith('ISOLATED_') ? 'ISOLATED_TEST_SEAM_TO_DISCOVER' : 'PREREQUISITES_TO_DISCOVER', api_resolution: resolveApiReferences(c) })))
export const semanticJobs = semanticDocuments.flatMap(document => array(document.data.jobs).map(job => ({ ...job, provenance_document: document.name, status: 'NOT_TESTED', runtime_evidence: 'NONE_BY_THIS_AGENT' })))
export const semanticAdditionalUnits = semanticDocuments.flatMap(document => array(document.data.additional_units).map(u => ({ ...u, provenance_document: document.name, status: 'NOT_TESTED', api_resolution: resolveApiReferences(u) })))
export const semanticCoverage = {
  full_semantic_files: [...reviewed.values()].filter(f => f.read_mode === 'FULL_SEMANTIC').length,
  partial_semantic_files: [...reviewed.values()].filter(f => f.read_mode === 'PARTIAL_SEMANTIC').length,
  recorded_files: reviewed.size,
  pending_or_pattern_only_files: sources.length - [...reviewed.values()].filter(f => f.read_mode === 'FULL_SEMANTIC').length,
  actual_semantic_lines: [...reviewed.values()].reduce((n, f) => n + f.covered_lines.reduce((m, [a, b]) => m + b - a + 1, 0), 0),
  denominator_non_iam_files: sources.length,
  complete: sources.every(f => reviewed.get(f.path)?.read_mode === 'FULL_SEMANTIC'),
  distinction: 'Full byte reads, lexical indexes, model-field extraction and hash metadata do not count as FULL_SEMANTIC. Every included semantic range has explicit reviewer provenance and current-source hash verification. Runtime NOT_TESTED is independent of semantic coverage.',
  records: semanticDocuments.map(d => d.name), warnings: semanticMergeWarnings,
}
