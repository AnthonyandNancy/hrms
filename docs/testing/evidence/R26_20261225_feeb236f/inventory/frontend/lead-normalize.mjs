import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export function normalizeLeadReview(root) {
  const evidencePath = 'docs/testing/evidence/R26_20261225_feeb236f/inventory/lead-semantic-review.json'
  const absolute = resolve(root, evidencePath)
  if (!existsSync(absolute)) return { files: [], units: [], cases: [], risks: [] }
  const document = JSON.parse(readFileSync(absolute, 'utf8'))
  const normalized = { files: [], units: [], cases: [], risks: [] }
  for (const source of document.sources ?? []) {
    const range = source.full_range_observed
    if (!Array.isArray(range) || range[0] !== 1) throw new Error(`Lead review lacks complete observed range: ${source.path}`)
    const text = readFileSync(resolve(root, source.path), 'utf8')
    const lines = text.split('\n').length - Number(text.endsWith('\n'))
    if (range[1] !== lines) throw new Error(`Lead observed range changed: ${source.path}`)
    normalized.files.push({ path: source.path, reading_status: 'FULL_SOURCE_READ', reviewed_by: 'lead', read_line_ranges: [range], source_review_path: evidencePath, notes: ['Lead explicitly reported full unpruned source read; this join does not imply every smallest control has precise definition/caller mapping.', source.definition_and_callers ?? 'Per-control caller refinement remains pending.'] })
    for (const unit of source.units ?? []) {
      const local_id = unit.id
      normalized.units.push({ local_id, module: 'lead-shared-account', page_code: null, name: unit.name, kind: unit.kind, source_refs: [{ path: source.path, start_line: range[0], end_line: range[1] }], source_review_path: evidencePath, source_review_unit_id: unit.id, reading_basis: 'HUMAN_CONFIRMED_SOURCE_BY_LEAD', static_expectation: unit.expect, selectors: unit.selectors ?? [], api_calls: unit.api ?? [], precision_status: 'PER_CONTROL_DEFINITION_AND_CALLER_REFINEMENT_PENDING', status: 'NOT_TESTED' })
      normalized.cases.push({ local_id: `LEAD-TC-${String(normalized.cases.length + 1).padStart(4, '0')}`, unit_local_id: local_id, title: `${unit.name} — source expectation`, scenario: 'POSITIVE', preconditions: ['AI_TEST_20261226_R26_ synthetic fixtures only; do not alter preset credentials or account/session authority.', 'Full source expectation supplied by lead; this case remains unexecuted.'], steps: ['Exercise the exact reported control after all static inventory prerequisites are satisfied.', 'Observe actual DOM/HTTP outcome and owning-domain effect; never treat tools freshness as business evidence.'], expected_results: [unit.expect], execution_evidence: [], status: 'NOT_TESTED' })
    }
    for (const risk of source.static_candidates ?? []) {
      normalized.risks.push({ local_id: risk.id, status: 'UNVERIFIED_SOURCE_RISK', severity: 'MEDIUM', source_review_path: evidencePath, source_refs: [{ path: source.path, start_line: risk.source_lines[0], end_line: risk.source_lines[1] }], description: risk.finding, required_dynamic_evidence: risk.safe_probe })
    }
  }
  return normalized
}
