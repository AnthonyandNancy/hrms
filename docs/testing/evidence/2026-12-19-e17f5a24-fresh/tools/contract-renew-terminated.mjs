import fs from 'node:fs'
import { loadSession, client, newKey, stamp, sql, j, EVIDENCE_DIR, BUSINESS_DATE } from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const ST = stamp()
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: BUSINESS_DATE, stamp: ST, steps: {} }

// Candidate: terminated employment contract renewal case created 201 (F31) then approve to see effect behavior
out.before = {
  case: sql(`SELECT CONCAT(id,'|',type,'|',status,'|',effect_status,'|',subject_id) FROM cases WHERE id=12;`),
  employment: sql(`SELECT CONCAT(id,'|',employee_no,'|',status,'|',termination_date,'|',valid_to) FROM employments WHERE id=1016;`),
  termsCount: sql(`SELECT COUNT(*) FROM employment_terms WHERE employment_id=1016;`),
  contractVersions: sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE employment_id=1016;`),
  contracts: sql(`SELECT COUNT(*) FROM employment_contracts WHERE employment_id=1016;`),
}
const appr = await hr.post('/v1/cases/12/decisions', { action: 'APPROVE', comment: 'AI候选验证：已离职员工合同续签审批' }, { idempotencyKey: newKey('cr-appr') })
out.approve = { status: appr.status, code: appr.body?.code, reqId: appr.reqId, data: j(appr), reason: appr.body?.data?.reason, fields: appr.body?.data?.fields }
out.after = {
  case: sql(`SELECT CONCAT(id,'|',type,'|',status,'|',effect_status,'|',subject_id) FROM cases WHERE id=12;`),
  employment: sql(`SELECT CONCAT(id,'|',employee_no,'|',status,'|',termination_date,'|',valid_to) FROM employments WHERE id=1016;`),
  termsCount: sql(`SELECT COUNT(*) FROM employment_terms WHERE employment_id=1016;`),
  latestTerms: sql(`SELECT CONCAT(id,'|',effective_from,'|',base_salary_minor,'|',source_type) FROM employment_terms WHERE employment_id=1016 ORDER BY id DESC LIMIT 1;`),
  contractVersions: sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE employment_id=1016;`),
  contracts: sql(`SELECT COUNT(*) FROM employment_contracts WHERE employment_id=1016;`),
  effects: sql(`SELECT CONCAT(id,'|',effect_type,'|',status,'|',attempts,'|',COALESCE(failure_reason,'')) FROM effects WHERE case_id=12 ORDER BY id;`),
}
out.verdict = {
  issue: 'Contract renewal lifecycle case for TERMINATED employment should be rejected at creation or fail-closed at effect with EMPLOYMENT_TERMINATED; actual creation 201 SUBMITTED and approve result needs verify',
  confirmed: appr.status === 200 && sql(`SELECT effect_status FROM cases WHERE id=12;`) === 'FAILED',
}
fs.writeFileSync(`${OUT}/contract-renew-terminated/proof.json`, JSON.stringify(out, null, 2))
console.log(JSON.stringify(out, null, 2))
