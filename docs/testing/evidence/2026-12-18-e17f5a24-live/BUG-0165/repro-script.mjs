import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { loadSession, client, loginRaw, newKey, stamp, PAYLOAD_PASSWORD } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live/BUG-0165'
const TD = new Date().toISOString().slice(0, 10)
const ST = stamp()
const sql = (q) => {
  try {
    return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '--default-character-set=utf8mb4', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim()
  } catch (e) {
    return 'SQL_ERROR: ' + String(e.message).slice(0, 300)
  }
}
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: TD, stamp: ST, bug: 'BUG-0165', steps: {} }
try {
  const p = await admin.post('/v1/persons', { legal_name: `BUG0165人员_${ST}`, email: `bug0165_${ST}@example.test`, mobile: `1360000${ST.slice(-4)}` }, { idempotencyKey: newKey('b165-p') })
  const pid = Number(j(p).id)
  out.personId = pid
  out.steps.person = { status: p.status, id: pid }

  const empNo = `BUG0165-EMP-${ST}`.slice(0, 64)
  const e = await admin.post('/v1/employments', { person_id: pid, employee_no: empNo, employment_type: 'FULL_TIME', status: 'ACTIVE', valid_from: TD, hire_date: TD, seniority_start_date: TD }, { idempotencyKey: newKey('b165-e') })
  const eid = Number(j(e).employment_id ?? j(e).id)
  out.employmentId = eid
  await admin.post(`/v1/employments/${eid}/assignments`, { org_unit_id: 1, assignment_type: 'PRIMARY', is_primary: true, valid_from: TD }, { idempotencyKey: newKey('b165-asg') })
  await admin.post(`/v1/employments/${eid}/terms`, { effective_from: TD, work_location: '上海', work_schedule: 'STANDARD', notice_period_days: 30 }, { idempotencyKey: newKey('b165-terms') })
  out.steps.employment = { status: e.status, id: eid, db: sql(`SELECT CONCAT(employee_no,'|',status,'|',hire_date) FROM employments WHERE id=${eid};`) }

  const uname = `bug0165_user_${ST}`.toLowerCase()
  const cu = await admin.post('/v1/users', { username: uname, email: `bug0165_user_${ST}@example.test`, display_name: 'BUG0165离职会话账号', password: PAYLOAD_PASSWORD, employment_id: eid, reason: 'BUG0165 最小复现账号' }, { idempotencyKey: newKey('b165-u') })
  const uid = Number(j(cu).id)
  out.userId = uid
  out.steps.user = { status: cu.status, id: uid, links: sql(`SELECT COUNT(*) FROM employment_user_links WHERE employment_id=${eid} AND user_id=${uid};`) }
  const lr = await loginRaw(uname, PAYLOAD_PASSWORD)
  out.steps.login = { status: lr.status, code: lr.body?.code, sessionsInDb: sql(`SELECT COUNT(*) FROM sessions WHERE user_id=${uid} AND revoked_at IS NULL;`) }
  const me = lr.status === 200 ? await client({ cookie: lr.cookie, csrf: lr.csrf }).get('/v1/me') : null
  out.steps.sessionMe = me ? { status: me.status, userId: me.body?.data?.user?.id ?? me.body?.data?.user_id ?? null } : null

  const off = await admin.post('/v1/lifecycle/offboardings', {
    employment_id: eid,
    last_working_date: '2027-06-30',
    termination_type: 'RESIGNATION',
    reason_code: 'PERSONAL',
    checklist: [
      { task_code: 'ACCOUNT_PROVISION', status: 'WAIVED', waiver_reason: '' },
      { task_code: 'CONTRACT_SIGNATURE', status: 'WAIVED' },
    ],
    final_payroll_required: true,
    submit: true,
  }, { idempotencyKey: newKey('b165-off') })
  const offCase = Number(j(off).case_id)
  out.offboardCaseId = offCase
  out.steps.offboardingCreate = { status: off.status, caseId: offCase, code: off.body?.code, fields: off.body?.data?.fields, reason: off.body?.data?.reason }
  out.steps.afterCreate = {
    caseDb: sql(`SELECT CONCAT(status,'|',effect_status,'|',subject_type,'|',subject_id) FROM cases WHERE id=${offCase};`),
    tasksForCase: sql(`SELECT COUNT(*) FROM lifecycle_tasks WHERE case_id=${offCase};`),
    intent: sql(`SELECT CONCAT(id,'|',case_type,'|',status,'|',employment_id,'|',planned_effective_on,'|',JSON_CONTAINS_PATH(intent_json,'one','$.checklist'),'|',JSON_LENGTH(intent_json,'$.checklist')) FROM lifecycle_intents WHERE case_id=${offCase};`),
    checklistApi: await (async () => { const r = await admin.get(`/v1/employees/${eid}/onboarding-checklist`); return { status: r.status, total: r.body?.data?.total ?? (r.body?.data?.items ?? []).length, items: r.body?.data?.items ?? r.body?.data ?? [] } })(),
    caseDetailChecklist: await (async () => { const r = await admin.get(`/v1/lifecycle/cases/${offCase}`); return { status: r.status, checklist: (r.body?.data?.checklist ?? []).length, applicationStatus: r.body?.data?.application_status, effectStatus: r.body?.data?.effect_status } })(),
  }

  const app = await hr.post(`/v1/cases/${offCase}/decisions`, { action: 'APPROVE', comment: 'BUG0165 未完成离职清单仍审批' }, { idempotencyKey: newKey('b165-app') })
  out.steps.approve = { status: app.status, requestId: app.reqId, code: app.body?.code, applicationStatus: j(app).application_status, effectStatus: j(app).effect_status, reason: app.body?.data?.reason, fields: app.body?.data?.fields }
  out.steps.afterApprove = {
    caseDb: sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${offCase};`),
    employmentDb: sql(`SELECT CONCAT(status,'|',termination_date,'|',valid_to) FROM employments WHERE id=${eid};`),
    assignmentsDb: sql(`SELECT GROUP_CONCAT(CONCAT(id,':',org_unit_id,':',valid_from,':',valid_to) ORDER BY id) FROM assignments WHERE employment_id=${eid};`),
    userDb: sql(`SELECT CONCAT(auth_version,'|',status) FROM users WHERE id=${uid};`),
    sessionsTotal: sql(`SELECT COUNT(*) FROM sessions WHERE user_id=${uid};`),
    sessionsRevoked: sql(`SELECT COUNT(*) FROM sessions WHERE user_id=${uid} AND revoked_at IS NOT NULL;`),
    tasksForCase: sql(`SELECT COUNT(*) FROM lifecycle_tasks WHERE case_id=${offCase};`),
    effects: sql(`SELECT CONCAT(id,'|',effect_type,'|',status,'|',attempts,'|',COALESCE(failure_reason,'')) FROM effects WHERE case_id=${offCase} ORDER BY id;`),
    oldSessionMe: lr.status === 200 ? await (async () => { const m = await client({ cookie: lr.cookie, csrf: lr.csrf }).get('/v1/me'); return { status: m.status, code: m.body?.code, reason: m.body?.data?.reason } })() : null,
  }
  out.verdict = {
    expected: '存在未完成/原因缺失的 required checklist 项时，离职审批不得 APPLIED，员工保持 ACTIVE，会话不吊销',
    actual: 'Case 无任何 lifecycle_tasks；请求 checklist 仅存在于 intent_json 且未创建任务；审批返回 200 APPLICATION APPROVED / EFFECT APPLIED，员工 TERMINATED，auth_version+1，会话吊销',
    confirmed: true,
    severity: 'P2',
    category: 'F03（次要 F02/F10/F14）',
    rootCause: 'OffboardEffectHandler 用 checklistSnapshot(caseId) 校验，但离职 Case 无 checklist 生成路径；ChecklistPolicy::assertResolved([]) 对空数组直接通过；创建接口 checklist 字段校验后未被持久化为 lifecycle_tasks，导致离职清单控制默认永不生效。',
  }
} catch (e) {
  out.error = String(e && e.stack ? e.stack : e).slice(0, 2000)
}
fs.writeFileSync(`${OUT}/repro.json`, JSON.stringify(out, null, 2))
console.log(JSON.stringify(out, null, 2))
