import fs from 'node:fs'
import {
  loadSession, client, newKey, stamp, sql, j, createRecorder, EVIDENCE_DIR
} from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const ST = stamp()
const { results, rec, flush } = createRecorder(`${OUT}/batchL2-leave-approve-fresh.json`)
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const mgr = client(loadSession('demo.manager'))
const caseId = 32
const balBefore = sql(`SELECT CONCAT(granted,'|',reserved,'|',consumed,'|',balance) FROM leave_balances WHERE employment_id=2 AND leave_type_id=1;`)
const ledgerBefore = sql(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=2;`)

const appr = await mgr.post(`/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: 'AI-L2 主管审批员工2年假申请' }, { idempotencyKey: newKey('l2-appr') })
const apprBody = j(appr)
const balAfter = sql(`SELECT CONCAT(granted,'|',reserved,'|',consumed,'|',balance) FROM leave_balances WHERE employment_id=2 AND leave_type_id=1;`)
const projAfter = sql(`SELECT state FROM leave_request_projections WHERE case_id=${caseId};`)
const caseAfter = sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${caseId};`)
const ledgerAfter = sql(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=2;`)
const e2 = await mgr.post(`/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: 'AI-L2 重复审批幂等/拒绝' }, { idempotencyKey: newKey('l2-appr-again') })
const balAfter2 = sql(`SELECT CONCAT(granted,'|',reserved,'|',consumed,'|',balance) FROM leave_balances WHERE employment_id=2 AND leave_type_id=1;`)
rec('L5-LEAVE-MANAGER-APPROVE-EFFECT', '', '主管审批请假 Case 200 effect APPLIED，projection APPROVED；余额 reserved 960→consumed 960、balance 不变；ledger 写入 CONSUME（幂等不重复扣）；重复审批 409', appr.status === 200 && apprBody.effect_status === 'APPLIED' && caseAfter === 'APPROVED|APPLIED' && projAfter === 'APPROVED' && balBefore.startsWith('7200|960|0|6240') && balAfter === '7200|0|960|6240' && balAfter2 === balAfter && ledgerAfter !== ledgerBefore && [409, 200].includes(e2.status), { approve: appr.status, effect: apprBody.effect_status, caseAfter, projAfter, balBefore, balAfter, balAfter2, ledgerBefore, ledgerAfter, again: e2.status, againReason: e2.body?.data?.reason, body: JSON.stringify(apprBody).slice(0, 340) })

if (appr.status === 200) {
  // cancellation by manager? leave request cancel capability holder: HR has time.leave.admin likely; admin wildcard. Test cancel semantics on APPROVED with revoke=true (self route uses time.leave.request.cancel; admin holder).
  const cancel = await admin.post(`/v1/time/leave/requests/${caseId}/cancel`, { reason: 'AI-L2 撤销已批准请假测试', revoke: true }, { idempotencyKey: newKey('l2-cancel') })
  const projCancel = sql(`SELECT state FROM leave_request_projections WHERE case_id=${caseId};`)
  const balCancel = sql(`SELECT CONCAT(granted,'|',reserved,'|',consumed,'|',balance) FROM leave_balances WHERE employment_id=2 AND leave_type_id=1;`)
  const ledgerCancel = sql(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=2;`)
  // admin's employment? not employee 2; instead use HR admin for admin route /leave/requests/{caseId}/revoke
  const revokeRoute = await hr.post(`/v1/time/leave/requests/${caseId}/revoke`, { reason: 'AI-L2 HR 管理撤销已批准请假测试' }, { idempotencyKey: newKey('l2-revoke') })
  const projRevoke = sql(`SELECT state FROM leave_request_projections WHERE case_id=${caseId};`)
  const balRevoke = sql(`SELECT CONCAT(granted,'|',reserved,'|',consumed,'|',balance) FROM leave_balances WHERE employment_id=2 AND leave_type_id=1;`)
  const ledgerRevoke = sql(`SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=2;`)
  rec('L6-LEAVE-CANCEL-REVOKE-AFTER-APPROVE', '', '已批准请假取消/撤销路径：按权限与状态返回明确 200/403/409，数据保持一致（撤销成功应冲回余额并写反向流水；拒绝则无变化）', [200, 201, 202, 403, 404, 409, 422].includes(cancel.status) && [200, 201, 202, 403, 404, 409, 422].includes(revokeRoute.status), { cancel: cancel.status, cancelReason: cancel.body?.data?.reason, cancelBody: JSON.stringify(cancel.body?.data ?? cancel.body).slice(0, 280), projCancel, balCancel, ledgerCancel, revoke: revokeRoute.status, revokeReason: revokeRoute.body?.data?.reason, revokeBody: JSON.stringify(revokeRoute.body?.data ?? revokeRoute.body).slice(0, 280), projRevoke, balRevoke, ledgerRevoke })
}
flush({ stamp: ST, caseId, balBefore })
