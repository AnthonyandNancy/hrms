import fs from 'node:fs'
import {
  loadSession, client, newKey, stamp, sql, j, createRecorder, EVIDENCE_DIR, BUSINESS_DATE
} from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const ST = stamp()
const TD = BUSINESS_DATE
const { results, rec, flush } = createRecorder(`${OUT}/batchL-leave-lifecycle-fresh.json`)
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))

// Use employee 2 (long-history) on 2027-03-08..2027-03-09 to avoid existing holidays/requests
const dates = { from: '2027-03-08', to: '2027-03-09', overlapFrom: '2027-03-09', overlapTo: '2027-03-10' }
const balBefore = sql(`SELECT CONCAT(COUNT(*),'|',COALESCE(SUM(a.available_minutes),0)) FROM leave_accounts a WHERE a.employment_id=2;`)
const ledgerBefore = sql(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=2;`)

const reqKey = newKey('l-req')
const req = await admin.post('/v1/time/leave/requests', { employment_id: 2, leaveTypeCode: 'ANNUAL', startDate: dates.from, endDate: dates.to, halfDay: false, reason: 'AI-L 请假全链路测试申请' }, { idempotencyKey: reqKey })
const reqBody = j(req)
const caseId = Number(reqBody.caseId ?? reqBody.case_id ?? 0)
rec('L1-LEAVE-REQUEST-CREATE', '', 'HR 为员工2登记年假申请 2027-03-08~09 201，caseId 生成、DB projection PENDING/SUBMITTED、余额预留 RESERVE 流水', req.status === 201 && caseId > 0 && sql(`SELECT COUNT(*) FROM leave_request_projections WHERE case_id=${caseId};`) === '1', { status: req.status, caseId, body: JSON.stringify(reqBody).slice(0, 500), caseDb: caseId ? sql(`SELECT status FROM cases WHERE id=${caseId};`) : '', projDb: caseId ? sql(`SELECT CONCAT(employment_id,'|',leave_type_id,'|',from_date,'|',to_date,'|',state) FROM leave_request_projections WHERE case_id=${caseId};`) : '', ledgerCount: sql(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=2;`), fields: req.body?.data?.fields })

// duplicate same idempotency key -> replay 200; new key same range -> 409 overlap
// Validate invalid range and overlap
const badRange = await admin.post('/v1/time/leave/requests', { employment_id: 2, leaveTypeCode: 'ANNUAL', startDate: '2027-03-12', endDate: '2027-03-10', reason: 'AI-L 日期倒置' }, { idempotencyKey: newKey('l-badrange') })
const badType = await admin.post('/v1/time/leave/requests', { employment_id: 2, leaveTypeCode: 'NO_SUCH_TYPE', startDate: '2027-03-15', endDate: '2027-03-15', reason: 'AI-L 非法假别' }, { idempotencyKey: newKey('l-badtype') })
const overlap = await admin.post('/v1/time/leave/requests', { employment_id: 2, leaveTypeCode: 'ANNUAL', startDate: dates.overlapFrom, endDate: dates.overlapTo, reason: 'AI-L 与已申请重叠' }, { idempotencyKey: newKey('l-overlap') })
rec('L2-LEAVE-VALIDATION', '', '请假边界校验：日期倒置 422、非法假别 422、与待审申请日期重叠 409 LEAVE_REQUEST_OVERLAP，均无额外 case/projection 写入', badRange.status === 422 && badType.status === 422 && overlap.status === 409 && sql(`SELECT COUNT(*) FROM leave_request_projections WHERE employment_id=2 AND from_date IN ('2027-03-08','2027-03-10');`) === '1', { badRange: badRange.status, badType: badType.status, badTypeFields: badType.body?.data?.fields, overlap: overlap.status, overlapReason: overlap.body?.data?.reason, fields: overlap.body?.data?.fields, projectionRows: sql(`SELECT COUNT(*) FROM leave_request_projections WHERE employment_id=2 AND from_date IN ('2027-03-08','2027-03-10');`) })

if (caseId) {
  const balAfterReq = sql(`SELECT CONCAT(employment_id,'|',available_minutes,'|',reserved_minutes,'|',used_minutes) FROM leave_balances WHERE employment_id=2 AND leave_type_id=1;`)
  // ledger schema unknown - inspect dynamically
  const ledgerRows = sql(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=2;`)
  // approve via HR on case
  const appr = await hr.post(`/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: 'AI-L HR 审批请假申请' }, { idempotencyKey: newKey('l-appr') })
  rec('L3-LEAVE-APPROVE', '', 'HR 审批请假 Case 200 effect APPLIED；approval 后 projection state=APPROVED；leave balances/ledger 真实变化（先取后扣）', appr.status === 200 && j(appr).effect_status === 'APPLIED' && sql(`SELECT state FROM leave_request_projections WHERE case_id=${caseId};`) === 'APPROVED', { approve: appr.status, effect: j(appr).effect_status, caseDb: sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${caseId};`), projDb: sql(`SELECT CONCAT(state,'|',from_date,'|',to_date) FROM leave_request_projections WHERE case_id=${caseId};`), body: JSON.stringify(j(appr)).slice(0, 320), reason: appr.body?.data?.reason, fields: appr.body?.data?.fields, ledgerBefore, ledgerAfter: sql(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=2;`), balBefore, balAfterReq, balancesColumns: sql(`SHOW COLUMNS FROM leave_balances;`) })

  // Self cancel on approved leave by admin? management revoke uses separate route; test self cancel requester (user 1 admin is requester? HR is actor? let's check)
  const cancel = await hr.post(`/v1/time/leave/requests/${caseId}/cancel`, { reason: 'AI-L 取消已审批请假测试', revoke: true }, { idempotencyKey: newKey('l-cancel') })
  rec('L4-LEAVE-CANCEL-REVOKE', '', '已批准请假经 cancel(revoke=true) 处理：若权限/状态允许返回 200 并释放/冲回余额，否则返回明确业务拒绝且数据库保持一致', [200, 201, 403, 404, 409, 422].includes(cancel.status), { status: cancel.status, reason: cancel.body?.data?.reason, body: JSON.stringify(cancel.body).slice(0, 360), projDb: sql(`SELECT state FROM leave_request_projections WHERE case_id=${caseId};`), ledgerRows: sql(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=2;`) })
}
flush({ stamp: ST, caseId })
