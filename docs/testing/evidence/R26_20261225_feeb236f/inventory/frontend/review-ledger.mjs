import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

export function createReview(prefix, module) {
  const file = resolve('docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/human-review.json')
  const ledger = JSON.parse(readFileSync(file, 'utf8'))
  for (const key of ['units', 'cases', 'risks']) ledger[key] = ledger[key].filter(item => !String(item.local_id ?? '').startsWith(`${prefix}-`))
  let unitNumber = 0
  let caseNumber = 0
  let riskNumber = 0
  return {
    full(path, notes) {
      const text = readFileSync(path, 'utf8')
      const lines = text.split('\n').length - Number(text.endsWith('\n'))
      ledger.files = ledger.files.filter(item => item.path !== path)
      ledger.files.push({ path, reading_status: 'FULL_SOURCE_READ', reviewed_by: 'frontend-inventory', read_line_ranges: [[1, lines]], notes: Array.isArray(notes) ? notes : [notes] })
    },
    add(path, start, end, name, kind, rule, scenarios, metadata = {}) {
      const local_id = `${prefix}-${String(++unitNumber).padStart(4, '0')}`
      ledger.units.push({ local_id, module, page_code: null, name, kind, source_refs: [{ path, start_line: start, end_line: end }], reading_basis: 'HUMAN_CONFIRMED_SOURCE', static_expectation: rule, applicable_roles: ['Synthetic fixture or projected management principal; real role/grant/record authority NOT_TESTED'], status: 'NOT_TESTED', ...metadata })
      for (const [scenario, setup, expected] of scenarios) ledger.cases.push({ local_id: `${prefix}-TC-${String(++caseNumber).padStart(4, '0')}`, unit_local_id: local_id, title: `${name} — ${scenario}`, scenario, preconditions: ['No personal data/credentials in fixtures or evidence.', 'New synthetic business data prefix: AI_TEST_20261226_R26_; retain original evidence runlabel.', setup], steps: [`Exercise ${name} in its declared fixture or real owning control.`, 'Record actual DOM/state and HTTP/request ID where applicable.', 'Compare each declared expected result; never treat this static case as executed.'], expected_results: [expected], execution_evidence: [], status: 'NOT_TESTED' })
      return local_id
    },
    risk(path, start, end, description, evidence, severity = 'MEDIUM') {
      ledger.risks.push({ local_id: `${prefix}-RISK-${String(++riskNumber).padStart(4, '0')}`, status: 'UNVERIFIED', classification: 'UNVERIFIED_SOURCE_RISK', severity, source_refs: [{ path, start_line: start, end_line: end }], description, required_dynamic_evidence: evidence })
    },
    save() {
      for (const risk of ledger.risks) if (risk.status === 'UNVERIFIED_SOURCE_RISK') { risk.status = 'UNVERIFIED'; risk.classification = 'UNVERIFIED_SOURCE_RISK' }
      writeFileSync(file, JSON.stringify(ledger, null, 2) + '\n', 'utf8')
      console.log(JSON.stringify({ prefix, files_full_read: ledger.files.length, prefix_units: unitNumber, prefix_cases: caseNumber, prefix_risks: riskNumber, total_units: ledger.units.length, total_cases: ledger.cases.length }, null, 2))
    },
  }
}

export const positive = (setup, expected) => ['POSITIVE', setup, expected]
export const negative = (setup, expected) => ['NEGATIVE', setup, expected]
export const boundary = (setup, expected) => ['BOUNDARY', setup, expected]
export const race = (setup, expected) => ['RACE_CACHE', setup, expected]
