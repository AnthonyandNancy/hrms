import fs from 'node:fs'
import { loadSession, client, newKey, sql, j, EVIDENCE_DIR } from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const payroll = client(loadSession('demo.payroll'))

// BUG-0166: payroll specialist settles confirmed overtime record created in batchJ (id 1); admin control same request
const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', bug: 'BUG-0166', steps: {} }
const plan = await admin.get('/v1/me/permissions')
const payPerm = await payroll.get('/v1/me/permissions')
out.steps.payrollPermissions = {
  status: payPerm.status,
  hasSettle: (j(payPerm).action_codes ?? []).includes('time.overtime.settle'),
  settleRelated: (j(payPerm).action_codes ?? []).filter((x) => x.startsWith('time.overtime')),
}
out.steps.recordBefore = sql(`SELECT CONCAT(id,'|',employment_id,'|',business_date,'|',minutes,'|',status) FROM overtime_records WHERE id=1;`)
out.steps.requestBefore = sql(`SELECT CONCAT(id,'|',status,'|',confirmed_minutes,'|',policy_version_id,'|',overtime_record_id) FROM overtime_requests WHERE id=1;`)
out.steps.settlementsBefore = sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=1;`)

const payAttempt = await payroll.post('/v1/overtime/records/1/settlements', { method: 'PAY', reason: 'AI-B166 薪资专员支付结算复现' }, { idempotencyKey: newKey('b166-pay') })
out.steps.payrollSettle = { status: payAttempt.status, reqId: payAttempt.reqId, code: payAttempt.body?.code, reason: payAttempt.body?.data?.reason, body: payAttempt.body }
out.steps.settlementsAfterPayroll = sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=1;`)

const adminAttempt = await admin.post('/v1/overtime/records/1/settlements', { method: 'PAY', reason: 'AI-B166 管理员支付结算对照' }, { idempotencyKey: newKey('b166-admin') })
out.steps.adminSettle = { status: adminAttempt.status, reqId: adminAttempt.reqId, code: adminAttempt.body?.code, reason: adminAttempt.body?.data?.reason, body: adminAttempt.body }
out.steps.settlementDbAfter = sql(`SELECT CONCAT(id,'|',overtime_record_id,'|',employment_id,'|',method,'|',minutes,'|',status) FROM overtime_settlements WHERE overtime_record_id=1 ORDER BY id DESC LIMIT 1;`)
out.steps.settlementsAfterAdmin = sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=1;`)
out.steps.authorityBindings = sql(`SELECT COALESCE(GROUP_CONCAT(CONCAT(anchor_type,':',COALESCE(anchor_id,'NULL'),':',COALESCE(anchor_mode,''))),'') FROM authority_bindings WHERE principal_user_id=5 AND capability_code='time.overtime.settle';`)
out.steps.roleCaps = sql(`SELECT GROUP_CONCAT(CONCAT(capability_code,'@',anchor_type,':',anchor_mode) ORDER BY capability_code) FROM role_capabilities WHERE role_code='PAYROLL_SPECIALIST' AND capability_code LIKE 'time.overtime%';`)
out.verdict = {
  expected: '持有 time.overtime.settle 的合法 PAYROLL_SPECIALIST 应在授权范围内结算已确认加班记录（201 或幂等 200，落一条 settlement）',
  actual: 'PAYROLL_SPECIALIST 调用返回 404 NOT_FOUND 空 data（与不存在资源同形），settlements 不增；SUPER_ADMIN 同端点 201 落一条 PAY/90/employment2',
  confirmed: payAttempt.status === 404 && adminAttempt.status === 201,
  severity: 'P2', category: 'F11',
  rootCause: '路由 capability:time.overtime.settle 声明允许 PAYROLL_RUN/COMPANY；PAYROLL_SPECIALIST 持有 time.overtime.settle@PAYROLL_RUN，中间件 permits 通过；OvertimeController::settle 随后以 time.overtime.manage 调 TimeRequestScope::employment 做员工范围解析，而该角色没有 time.overtime.manage，TIME scopeFor 返回 []，导致抛 NotFoundOrForbiddenException 渲染为 404；控制器还在 CommandDefinition/Settle 内把 anchor 写为 COMPANY，与 PAYROLL_RUN 语义不一致。',
}
fs.writeFileSync(`${OUT}/BUG-0166/proof.json`, JSON.stringify(out, null, 2))
console.log(JSON.stringify(out, null, 2))
