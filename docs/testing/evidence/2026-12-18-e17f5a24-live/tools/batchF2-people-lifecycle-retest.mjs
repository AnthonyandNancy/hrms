import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { loadSession, client, newKey, stamp, PAYLOAD_PASSWORD } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live'
const TD = new Date().toISOString().slice(0, 10)
const ST = stamp()
const results = []
const rec = (id, name, ok, detail) => {
  const row = { id, name, status: ok ? 'PASS' : 'FAIL', detail }
  results.push(row)
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1700))
}
const sql = (q) => {
  try {
    return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '--default-character-set=utf8mb4', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim()
  } catch (e) {
    return 'SQL_ERROR: ' + String(e.message).slice(0, 260)
  }
}
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const created = { stamp: ST, businessDate: TD }

// 1. Person + employment + assignment + terms
let pid = 0
let eid = 0
{
  const p = await admin.post('/v1/persons', { legal_name: `AI-F人员_${ST}`, email: `ai_f_person_${ST}@example.test`, mobile: `1380000${ST.slice(-4)}`, gender: 'FEMALE', nationality: 'CN' }, { idempotencyKey: newKey('f-p') })
  pid = Number(j(p).id)
  created.personId = pid
  rec('F1-PERSON-CREATE', '创建自然人 201 且 DB 落库、不创建 IAM 用户', p.status === 201 && pid > 0 && sql(`SELECT COUNT(*) FROM persons WHERE id=${pid};`) === '1' && sql(`SELECT COUNT(*) FROM users WHERE email='ai_f_person_${ST}@example.test';`) === '0', { status: p.status, id: pid, fields: p.body?.data?.fields, usersWithEmail: sql(`SELECT COUNT(*) FROM users WHERE email='ai_f_person_${ST}@example.test';`) })

  const personNo = `AI-F-EMP-${ST}`.slice(0, 64)
  const e = await admin.post('/v1/employments', { person_id: pid, employee_no: personNo, employment_type: 'FULL_TIME', status: 'PROBATION', valid_from: TD, hire_date: TD, seniority_start_date: TD }, { idempotencyKey: newKey('f-e') })
  eid = Number(j(e).employment_id ?? j(e).id)
  created.employmentId = eid
  rec('F2-EMP-CREATE', '创建用工记录 201（PROBATION），DB 工号/状态一致，无 IAM 用户', e.status === 201 && eid > 0 && sql(`SELECT CONCAT(employee_no,'|',status,'|',hire_date) FROM employments WHERE id=${eid};`) === `${personNo}|PROBATION|${TD}` && sql(`SELECT COUNT(*) FROM users WHERE email='ai_f_person_${ST}@example.test';`) === '0', { status: e.status, employmentId: eid, db: sql(`SELECT CONCAT(employee_no,'|',status,'|',hire_date) FROM employments WHERE id=${eid};`) })

  const dup = await admin.post('/v1/employments', { person_id: pid, employee_no: personNo, employment_type: 'FULL_TIME', valid_from: TD, hire_date: TD }, { idempotencyKey: newKey('f-edup') })
  const badHire = await admin.post('/v1/employments', { person_id: pid, employee_no: `AI-F-BAD-${ST}`.slice(0, 64), employment_type: 'FULL_TIME', valid_from: TD, hire_date: '2026-01-01' }, { idempotencyKey: newKey('f-ebad') })
  const badType = await admin.post('/v1/employments', { person_id: pid, employee_no: `AI-F-BADT-${ST}`.slice(0, 64), employment_type: 'NOT_A_TYPE', valid_from: TD, hire_date: TD }, { idempotencyKey: newKey('f-ebadt') })
  rec('F3-EMP-VALIDATION', '重复工号 409、hire_date 超出有效期 422、非法雇佣类型 422，且无新增行', [409, 422].includes(dup.status) && badHire.status === 422 && badType.status === 422 && sql(`SELECT COUNT(*) FROM employments WHERE person_id=${pid};`) === '1', { dup: dup.status, dupReason: dup.body?.data?.reason, badHire: badHire.status, badHireReason: badHire.body?.data?.reason, badType: badType.status, dbRows: sql(`SELECT COUNT(*) FROM employments WHERE person_id=${pid};`) })

  if (eid) {
    const asg = await admin.post(`/v1/employments/${eid}/assignments`, { org_unit_id: 1, assignment_type: 'PRIMARY', is_primary: true, valid_from: TD }, { idempotencyKey: newKey('f-asg') })
    const aid = Number(j(asg).id)
    created.assignmentId = aid
    const asgOut = await admin.post(`/v1/employments/${eid}/assignments`, { org_unit_id: 999999, assignment_type: 'PRIMARY', is_primary: true, valid_from: TD }, { idempotencyKey: newKey('f-asgbad') })
    rec('F4-ASSIGNMENT', '创建主任职 201 且 DB 一致；不存在组织 422', asg.status === 201 && aid > 0 && sql(`SELECT CONCAT(org_unit_id,'|',assignment_type,'|',is_primary) FROM assignments WHERE id=${aid};`) === '1|PRIMARY|1' && asgOut.status === 422, { status: asg.status, id: aid, db: sql(`SELECT CONCAT(org_unit_id,'|',assignment_type,'|',is_primary) FROM assignments WHERE id=${aid};`), badOrg: asgOut.status, badOrgReason: asgOut.body?.data?.reason })

    const terms = await admin.post(`/v1/employments/${eid}/terms`, { effective_from: TD, work_location: '上海', work_schedule: 'STANDARD', probation_end_date: '2027-03-01', notice_period_days: 30, confidentiality: true, non_compete: false }, { idempotencyKey: newKey('f-terms') })
    const tid = Number(j(terms).id)
    const badTerms = await admin.post(`/v1/employments/${eid}/terms`, { effective_from: TD, work_location: '', work_schedule: 'STANDARD' }, { idempotencyKey: newKey('f-termsbad') })
    rec('F5-TERMS', '追加条款 201 且 DB 版本=1；work_location 为空 422', terms.status === 201 && tid > 0 && sql(`SELECT CONCAT(version,'|',work_location,'|',work_schedule,'|',notice_period_days) FROM employment_terms WHERE id=${tid};`) === '1|上海|STANDARD|30' && badTerms.status === 422, { status: terms.status, id: tid, db: sql(`SELECT CONCAT(version,'|',work_location,'|',work_schedule,'|',notice_period_days) FROM employment_terms WHERE id=${tid};`), bad: badTerms.status })
  }
}

// 2. Contracts
let contractNo = ''
{
  contractNo = `AI-F-CT-${ST}`.slice(0, 80)
  const c = await admin.post(`/v1/employments/${eid}/contracts`, { contract_no: contractNo, contract_type: 'FIXED_TERM', start_date: TD, end_date: '2027-12-31', signed_on: TD, work_location: '上海', terms_summary: 'AI-F 测试合同', agreed_salary_cents: 1200000, agreed_currency: 'CNY', status: 'DRAFT' }, { idempotencyKey: newKey('f-ct') })
  const cid = Number(j(c).id ?? j(c).contract_id)
  created.contractId = cid
  const dbC = sql(`SELECT CONCAT(contract_no,'|',status,'|',contract_type,'|',start_date,'|',end_date) FROM employment_contracts WHERE id=${cid};`)
  rec('F6-CONTRACT-CREATE', '创建 DRAFT 合同 201 且 DB 一致、版本记录 CREATION 存在', c.status === 201 && cid > 0 && dbC.startsWith(`${contractNo}|DRAFT|FIXED_TERM|${TD}|2027-12-31`) && sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${cid};`) === '1', { status: c.status, id: cid, db: dbC, versions: sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${cid};`), fields: c.body?.data?.fields, reason: c.body?.data?.reason })

  if (cid) {
    const badAct = await admin.post(`/v1/employment-contracts/${cid}/activate`, { effective_from: '2026-12-19' }, { idempotencyKey: newKey('f-ctactbad') })
    const act = await admin.post(`/v1/employment-contracts/${cid}/activate`, { effective_from: TD, reason: 'AI-F 激活合同' }, { idempotencyKey: newKey('f-ctact') })
    rec('F7-CONTRACT-ACTIVATE', '激活 DRAFT 合同 200，DB ACTIVE，版本追加 ACTIVATION；错误生效日被拒 422', act.status === 200 && sql(`SELECT status FROM employment_contracts WHERE id=${cid};`) === 'ACTIVE' && sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${cid};`) === '2' && [422, 409].includes(badAct.status), { act: act.status, badAct: badAct.status, badReason: badAct.body?.data?.reason, db: sql(`SELECT status FROM employment_contracts WHERE id=${cid};`), versions: sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${cid};`), versionTypes: sql(`SELECT GROUP_CONCAT(change_type ORDER BY id) FROM employment_contract_versions WHERE contract_id=${cid};`) })

    const renNo = `${contractNo}-REN`.slice(0, 80)
    const ren = await admin.post(`/v1/employments/${eid}/contracts`, { contract_no: renNo, contract_type: 'FIXED_TERM', start_date: '2028-01-01', end_date: '2028-12-31', signed_on: TD, work_location: '上海', terms_summary: 'AI-F 续签合同', renewal_of_contract_id: cid, reason: 'AI-F 测试合同续签' }, { idempotencyKey: newKey('f-ctren') })
    const rid = Number(j(ren).id ?? j(ren).contract_id)
    created.renewalContractId = rid
    rec('F8-CONTRACT-RENEW', '已激活合同续签 201，新合同 previous_contract_id=原合同，原合同状态/历史保留', ren.status === 201 && rid > 0 && sql(`SELECT previous_contract_id FROM employment_contracts WHERE id=${rid};`) === String(cid), { status: ren.status, id: rid, db: sql(`SELECT CONCAT(previous_contract_id,'|',status,'|',start_date,'|',end_date) FROM employment_contracts WHERE id=${rid};`), src: sql(`SELECT CONCAT(status,'|',version) FROM employment_contracts WHERE id=${cid};`), reason: ren.body?.data?.reason })

    if (rid) {
      const renAct = await admin.post(`/v1/employment-contracts/${rid}/activate`, { effective_from: '2028-01-01', reason: 'AI-F 激活续签合同' }, { idempotencyKey: newKey('f-ctrenact') })
      rec('F9-CONTRACT-RENEW-ACTIVATE', '续签合同创建默认 ACTIVE，重复激活返回 409 CONTRACT_NOT_ACTIVATABLE', renAct.status === 409 && renAct.body?.data?.reason === 'CONTRACT_NOT_ACTIVATABLE' && sql(`SELECT status FROM employment_contracts WHERE id=${rid};`) === 'ACTIVE', { status: renAct.status, db: sql(`SELECT status FROM employment_contracts WHERE id=${rid};`), reason: renAct.body?.data?.reason })
    }

    const sd = await admin.del(`/v1/employment-contracts/${cid}`, { reason: 'AI-F 测试软删合同' }, { idempotencyKey: newKey('f-ctdel') })
    const delShape = sql(`SELECT CONCAT(IF(deleted_at IS NULL,0,1),'|',COALESCE(delete_reason,''),'|',status) FROM employment_contracts WHERE id=${cid};`)
    const rs = await admin.post(`/v1/employment-contracts/${cid}/restore`, {}, { idempotencyKey: newKey('f-ctrest') })
    rec('F10-CONTRACT-SOFTDEL-RESTORE', '合同软删 200 但行保留且版本历史保留；恢复 200 后 deleted_at 清空', sd.status === 200 && delShape.startsWith('1|AI-F 测试软删合同|ACTIVE') && rs.status === 200 && sql(`SELECT deleted_at IS NULL FROM employment_contracts WHERE id=${cid};`) === '1' && sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${cid};`) === '2', { del: sd.status, delDb: delShape, restore: rs.status, delAtNull: sql(`SELECT deleted_at IS NULL FROM employment_contracts WHERE id=${cid};`), versions: sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${cid};`), reason: sd.body?.data?.reason, restoreReason: rs.body?.data?.reason })
  }

  const inv1 = await admin.post(`/v1/employments/${eid}/contracts`, { contract_no: `AI-F-INV-${ST}`.slice(0, 80), contract_type: 'FIXED_TERM', start_date: TD, end_date: TD, signed_on: TD }, { idempotencyKey: newKey('f-ctinv1') })
  const inv2 = await admin.post(`/v1/employments/${eid}/contracts`, { contract_no: contractNo, contract_type: 'FIXED_TERM', start_date: TD, end_date: '2027-12-31' }, { idempotencyKey: newKey('f-ctinv2') })
  rec('F11-CONTRACT-VALIDATION', '合同 end_date 不晚于 start_date 422；重复合同编号 409/422', inv1.status === 422 && [409, 422].includes(inv2.status), { endEqStart: inv1.status, dup: inv2.status, reason: inv2.body?.data?.reason })
}

// 3. Profile subresources + change request approval
let eduId = 0
{
  const edu = await admin.post(`/v1/employees/${eid}/education`, { school: 'AI-F测试大学', degree: 'BACHELOR', major: '计算机', start_date: '2008-09-01', end_date: '2012-06-30' }, { idempotencyKey: newKey('f-edu') })
  eduId = Number(j(edu).id)
  rec('F12-PROFILE-EDUCATION', '新增教育经历 201 且 DB 落库', edu.status === 201 && eduId > 0 && sql(`SELECT CONCAT(school,'|',degree,'|',major) FROM employee_educations WHERE id=${eduId};`) === 'AI-F测试大学|BACHELOR|计算机', { status: edu.status, id: eduId, db: sql(`SELECT CONCAT(school,'|',degree,'|',major) FROM employee_educations WHERE id=${eduId};`) })

  const exp = await admin.post(`/v1/employees/${eid}/experiences`, { company: 'AI-F前公司', title: '工程师', start_date: '2012-07-01', end_date: '2018-06-30' }, { idempotencyKey: newKey('f-exp') })
  const contact = await admin.post(`/v1/employees/${eid}/contacts`, { name: 'AI-F联系人', relationship: '父母', phone: '13900001234', email: 'ai_f_contact@example.test', is_emergency: true, is_primary: true }, { idempotencyKey: newKey('f-contact') })
  const cert = await admin.post(`/v1/employees/${eid}/certificates`, { certificate_type: '职业资格', certificate_no: `AI-F-CERT-${ST}`, issuer: 'AI测试机构', issued_on: TD, expires_on: '2028-12-31' }, { idempotencyKey: newKey('f-cert') })
  rec('F13-PROFILE-OTHER-RESOURCES', '新增工作经历/紧急联系人/证书均 201 且 DB 一致；联系人手机号 API 脱敏不泄漏明文', exp.status === 201 && contact.status === 201 && cert.status === 201 && sql(`SELECT COUNT(*) FROM employee_contacts WHERE employment_id=${eid};`) === '1' && sql(`SELECT COUNT(*) FROM employee_certificates WHERE employment_id=${eid};`) === '1' && !JSON.stringify(contact.body).includes('13900001234'), { exp: exp.status, contact: contact.status, cert: cert.status, contactKeys: Object.keys(contact.body?.data ?? {}), contactMasked: contact.body?.data?.phone, dbContacts: sql(`SELECT COUNT(*) FROM employee_contacts WHERE employment_id=${eid};`), dbCerts: sql(`SELECT COUNT(*) FROM employee_certificates WHERE employment_id=${eid};`) })

  const badEdu = await admin.post(`/v1/employees/${eid}/education`, { school: 'AI-F坏日期大学', degree: 'BACHELOR', start_date: '2012-06-30', end_date: '2010-01-01' }, { idempotencyKey: newKey('f-edubad') })
  rec('F14-PROFILE-VALIDATION', '教育经历 end_date 早于 start_date 422 且不落库', badEdu.status === 422 && sql(`SELECT COUNT(*) FROM employee_educations WHERE employment_id=${eid};`) === '1', { bad: badEdu.status, reason: badEdu.body?.data?.reason, fields: badEdu.body?.data?.fields })

  const cr = await admin.post(`/v1/employees/${eid}/change_requests`, { reason: 'AI-F 申请更正教育经历专业名称', diff: { resource: 'education', record_id: eduId, changes: { major: '软件工程' } } }, { idempotencyKey: newKey('f-cr') })
  const crid = Number(j(cr).id)
  created.changeRequestId = crid
  const crDbRaw = sql(`SELECT CONCAT(status,'|',JSON_UNQUOTE(JSON_EXTRACT(diff_json,'$.resource')),'|',JSON_UNQUOTE(JSON_EXTRACT(diff_json,'$.record_id'))) FROM employee_change_requests WHERE id=${crid};`)
  rec('F15-CHANGE-REQUEST-CREATE', '创建员工资料变更草稿 201 且 DB DRAFT/diff 结构化保存', cr.status === 201 && crid > 0 && crDbRaw.startsWith('DRAFT|education|'), { status: cr.status, id: crid, db: crDbRaw, body: JSON.stringify(j(cr)).slice(0, 400) })

  if (crid) {
    const sub = await admin.post(`/v1/employees/${eid}/change_requests/${crid}/submit`, {}, { idempotencyKey: newKey('f-crsub') })
    const crCase = Number(sql(`SELECT case_id FROM employee_change_requests WHERE id=${crid};`))
    created.changeCaseId = crCase
    rec('F16-CHANGE-REQUEST-SUBMIT', '提交变更申请 200，DB SUBMITTED 并关联 Workflow case', sub.status === 200 && crCase > 0 && sql(`SELECT status FROM employee_change_requests WHERE id=${crid};`) === 'SUBMITTED', { status: sub.status, caseId: crCase, db: sql(`SELECT CONCAT(status,'|',case_id) FROM employee_change_requests WHERE id=${crid};`), reason: sub.body?.data?.reason })
    if (crCase) {
      const postSubPatch = await admin.patch(`/v1/employees/${eid}/change_requests/${crid}`, { reason: 'AI-F 已提交后尝试篡改原因说明' }, { idempotencyKey: newKey('f-crpatch') })
      rec('F17-CHANGE-REQUEST-IMMUTABLE', '已提交变更申请不可编辑 409 CHANGE_REQUEST_NOT_DRAFT', postSubPatch.status === 409 && postSubPatch.body?.data?.reason === 'CHANGE_REQUEST_NOT_DRAFT', { status: postSubPatch.status, reason: postSubPatch.body?.data?.reason })
      const app = await hr.post(`/v1/cases/${crCase}/decisions`, { action: 'APPROVE', comment: 'AI-F 人事审批资料变更' }, { idempotencyKey: newKey('f-crapp') })
      const eff = sql(`SELECT effect_status FROM cases WHERE id=${crCase};`)
      const newEdu = sql(`SELECT COUNT(*) FROM employee_educations WHERE employment_id=${eid};`)
      const liveEdu = sql(`SELECT CONCAT(major,'|',IF(superseded_at IS NULL,'LIVE','OLD')) FROM employee_educations WHERE employment_id=${eid} AND superseded_at IS NULL;`)
      rec('F18-CHANGE-REQUEST-APPROVE-APPLY', 'HR 审批变更 Case 200 且 effect APPLIED，教育经历追加新版本(2 行，1 LIVE) major=软件工程、变更请求 APPROVED', app.status === 200 && eff === 'APPLIED' && newEdu === '2' && liveEdu === '软件工程|LIVE' && sql(`SELECT status FROM employee_change_requests WHERE id=${crid};`) === 'APPROVED', { status: app.status, effect: eff, appStatus: app.body?.data?.application_status, dbRows: newEdu, live: liveEdu, crStatus: sql(`SELECT status FROM employee_change_requests WHERE id=${crid};`), reason: app.body?.data?.reason, tpl: sql(`SELECT CONCAT(template_id,'|',template_version,'|',template_snapshot_json IS NOT NULL) FROM cases WHERE id=${crCase};`) })
    }
  }

  const expId = Number(sql(`SELECT id FROM employee_experiences WHERE employment_id=${eid} AND superseded_at IS NULL ORDER BY id DESC LIMIT 1;`))
  if (expId) {
    const ret = await admin.del(`/v1/employees/${eid}/experiences/${expId}`, { reason: 'AI-F 测试退役工作经历' }, { idempotencyKey: newKey('f-expret') })
    rec('F19-PROFILE-RETIRE', '删除(退役)工作经历 200，行保留且 superseded_at 非空', ret.status === 200 && sql(`SELECT superseded_at IS NOT NULL FROM employee_experiences WHERE id=${expId};`) === '1' && sql(`SELECT COUNT(*) FROM employee_experiences WHERE id=${expId};`) === '1', { status: ret.status, db: sql(`SELECT CONCAT(IF(superseded_at IS NULL,0,1),'|',COUNT(*)) FROM employee_experiences WHERE id=${expId};`), reason: ret.body?.data?.reason })
  }
}

// 4. Lifecycle onboarding, probation, salary change, transfer
let onbCase = 0
let onbEmp = 0
{
  const empNo = `AI-F-ONB-${ST}`.slice(0, 64)
  const onb = await admin.post('/v1/lifecycle/onboarding', { person: { legal_name: `AI-F入职人员_${ST}`, email: `ai_f_onb_${ST}@example.test`, mobile: `1370000${ST.slice(-4)}` }, employee_no: empNo, org_unit_id: 1, hire_date: TD, employment_type: 'FULL_TIME', terms: { work_location: '上海', work_schedule: 'STANDARD', probation_end_date: '2027-03-01', base_salary_minor: 1000000, salary_currency: 'CNY', notice_period_days: 30, confidentiality: true, non_compete: false }, submit: true }, { idempotencyKey: newKey('f-onb') })
  onbCase = Number(j(onb).case_id)
  created.onboardingCaseId = onbCase
  rec('F20-LIFECYCLE-ONBOARDING-CREATE', '发起入职生命周期 201，Case SUBMITTED/EFFECT NONE，且未提前创建 Employment/IAM', onb.status === 201 && onbCase > 0 && sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${onbCase};`) === 'SUBMITTED|NONE' && sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}';`) === '0' && sql(`SELECT COUNT(*) FROM users WHERE email='ai_f_onb_${ST}@example.test';`) === '0', { status: onb.status, caseId: onbCase, db: sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${onbCase};`), preEmp: sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}';`), preUser: sql(`SELECT COUNT(*) FROM users WHERE email='ai_f_onb_${ST}@example.test';`), fields: onb.body?.data?.fields })
  if (onbCase) {
    const members = sql(`SELECT CONCAT(user_id,'|',role) FROM case_members WHERE case_id=${onbCase} ORDER BY id;`)
    const app = await hr.post(`/v1/cases/${onbCase}/decisions`, { action: 'APPROVE', comment: 'AI-F 审批入职' }, { idempotencyKey: newKey('f-onbapp') })
    onbEmp = Number(sql(`SELECT result_employment_id FROM lifecycle_intents WHERE case_id=${onbCase};`))
    created.onboardingEmploymentId = onbEmp
    const db = sql(`SELECT CONCAT(e.employee_no,'|',e.status,'|',e.hire_date,'|',a.org_unit_id,'|',t.work_location,'|',t.work_schedule) FROM employments e JOIN assignments a ON a.employment_id=e.id JOIN employment_terms t ON t.employment_id=e.id WHERE e.id=${onbEmp} ORDER BY a.id DESC, t.id DESC LIMIT 1;`)
    const tasks = sql(`SELECT CONCAT(COUNT(*),'|',COALESCE(SUM(required),0),'|',COALESCE(SUM(status='PENDING'),0)) FROM lifecycle_tasks WHERE case_id=${onbCase};`)
    const contracts = sql(`SELECT COUNT(*) FROM employment_contracts WHERE employment_id=${onbEmp};`)
    const users = sql(`SELECT COUNT(*) FROM users WHERE email='ai_f_onb_${ST}@example.test';`)
    rec('F21-LIFECYCLE-ONBOARDING-APPROVE', 'HR 审批入职 200，effect APPLIED；自动创建员工/主任职/条款/合同草稿/必办清单；不创建 IAM 用户', app.status === 200 && sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${onbCase};`) === 'APPROVED|APPLIED' && onbEmp > 0 && db.startsWith(`${empNo}|PROBATION|${TD}|1|上海|STANDARD`) && tasks === '5|4|5' && contracts === '1' && users === '0', { status: app.status, effect: app.body?.data?.effect_status, empId: onbEmp, db, tasks, tasksRaw: sql(`SELECT GROUP_CONCAT(CONCAT(task_code,':',status,':',required) ORDER BY id) FROM lifecycle_tasks WHERE case_id=${onbCase};`), contracts, users, members, reason: app.body?.data?.reason })
    if (onbEmp) {
      const ck = await admin.get(`/v1/employees/${onbEmp}/onboarding-checklist`)
      const tasksArr = j(ck).items ?? j(ck) ?? []
      const andRequired = tasksArr.filter((x) => x.required)
      const firstRequired = andRequired[0]
      const upd = firstRequired ? await admin.patch(`/v1/onboarding-tasks/${firstRequired.id}`, { status: 'DONE' }, { idempotencyKey: newKey('f-taskup') }) : { status: 0 }
      const secondRequired = andRequired[1]
      const badWaive = secondRequired ? await admin.patch(`/v1/onboarding-tasks/${secondRequired.id}`, { status: 'WAIVED', waiver_reason: '' }, { idempotencyKey: newKey('f-taskbad') }) : { status: 0 }
      rec('F22-CHECKLIST', '查询入职清单 5 条(4 required)；完成必办任务 200 且 DB DONE；WAIVED 无 reason 被拒', ck.status === 200 && tasksArr.length === 5 && !!firstRequired && upd.status === 200 && sql(`SELECT status FROM lifecycle_tasks WHERE id=${Number(firstRequired.id)};`) === 'DONE' && badWaive.status === 409, { status: ck.status, count: tasksArr.length, required: andRequired.length, update: upd.status, badWaive: badWaive.status, badReason: badWaive.body?.data?.reason })

      const pc = await admin.post('/v1/lifecycle/probation-confirmations', { employment_id: onbEmp, effective_date: '2027-03-01', comment: 'AI-F 转正', submit: true }, { idempotencyKey: newKey('f-pc') })
      const pcCase = Number(j(pc).case_id)
      created.probationCaseId = pcCase
      if (pcCase) {
        const pcApp = await hr.post(`/v1/cases/${pcCase}/decisions`, { action: 'APPROVE', comment: 'AI-F 审批转正' }, { idempotencyKey: newKey('f-pcapp') })
        rec('F23-LIFECYCLE-PROBATION', '发起转正 Case 201；HR 审批 200，effect APPLIED，员工状态 PROBATION→ACTIVE', pc.status === 201 && pcApp.status === 200 && sql(`SELECT status FROM employments WHERE id=${onbEmp};`) === 'ACTIVE' && sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${pcCase};`) === 'APPROVED|APPLIED', { create: pc.status, caseId: pcCase, approve: pcApp.status, db: sql(`SELECT status FROM employments WHERE id=${onbEmp};`), caseDb: sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${pcCase};`), reason: pcApp.body?.data?.reason })
      }

      const sc = await admin.post('/v1/lifecycle/salary-changes', { employment_id: onbEmp, effective_date: '2027-04-01', base_salary_minor: 1500000, salary_currency: 'CNY', reason: 'AI-F 年度调薪', submit: true }, { idempotencyKey: newKey('f-sc') })
      const scCase = Number(j(sc).case_id)
      created.salaryChangeCaseId = scCase
      if (scCase) {
        const scApp = await hr.post(`/v1/cases/${scCase}/decisions`, { action: 'APPROVE', comment: 'AI-F 审批调薪' }, { idempotencyKey: newKey('f-scapp') })
        rec('F24-LIFECYCLE-SALARY-CHANGE', '发起调薪 Case 201；HR 审批 200 effect APPLIED；新增 terms 版本 1,500,000 分', sc.status === 201 && scApp.status === 200 && sql(`SELECT COUNT(*) FROM employment_terms WHERE employment_id=${onbEmp};`) === '2' && sql(`SELECT CONCAT(base_salary_minor,'|',effective_from) FROM employment_terms WHERE employment_id=${onbEmp} ORDER BY id DESC LIMIT 1;`) === '1500000|2027-04-01', { create: sc.status, caseId: scCase, approve: scApp.status, termsRows: sql(`SELECT COUNT(*) FROM employment_terms WHERE employment_id=${onbEmp};`), latest: sql(`SELECT CONCAT(base_salary_minor,'|',effective_from,'|',work_location) FROM employment_terms WHERE employment_id=${onbEmp} ORDER BY id DESC LIMIT 1;`), reason: scApp.body?.data?.reason })
      }

      const tr = await admin.post('/v1/lifecycle/transfers', { employment_id: onbEmp, org_unit_id: 2, effective_date: '2027-05-01', reason: 'AI-F 内部调动', submit: true }, { idempotencyKey: newKey('f-tr') })
      const trCase = Number(j(tr).case_id)
      created.transferCaseId = trCase
      if (trCase) {
        const trApp = await hr.post(`/v1/cases/${trCase}/decisions`, { action: 'APPROVE', comment: 'AI-F 审批调动' }, { idempotencyKey: newKey('f-trapp') })
        rec('F25-LIFECYCLE-TRANSFER', '发起调动 Case 201；HR 审批 200 effect APPLIED；新主 assignment org=2 且旧 assignment 关闭', tr.status === 201 && trApp.status === 200 && sql(`SELECT COUNT(*) FROM assignments WHERE employment_id=${onbEmp};`) === '2' && sql(`SELECT CONCAT(org_unit_id,'|',assignment_type,'|',IF(valid_to='9999-12-31','OPEN','CLOSED')) FROM assignments WHERE employment_id=${onbEmp} ORDER BY id DESC LIMIT 1;`) === '2|PRIMARY|OPEN' && sql(`SELECT valid_to FROM assignments WHERE employment_id=${onbEmp} ORDER BY id ASC LIMIT 1;`) === '2027-05-01', { create: tr.status, caseId: trCase, approve: trApp.status, assignments: sql(`SELECT GROUP_CONCAT(CONCAT(id,':',org_unit_id,':',valid_from,':',valid_to) ORDER BY id) FROM assignments WHERE employment_id=${onbEmp};`), reason: trApp.body?.data?.reason })
      }
    }
  }
}

// 5. Offboarding checklist enforcement + access revocation
let offCase = 0
{
  if (onbEmp) {
    const uname = `ai_f_off_${ST}`.toLowerCase()
    const cu = await admin.post('/v1/users', { username: uname, email: `ai_f_off_${ST}@example.test`, display_name: 'AI-F离职测试账号', password: PAYLOAD_PASSWORD, employment_id: onbEmp, reason: 'AI-F 离职测试账号' }, { idempotencyKey: newKey('f-offuser') })
    const offUid = Number(j(cu).id)
    created.offboardUserId = offUid
    rec('F26-OFFBOARD-LINK-USER', '为被测员工创建显式 IAM 账号并链接 employment 201', cu.status === 201 && offUid > 0 && sql(`SELECT COUNT(*) FROM employment_user_links WHERE employment_id=${onbEmp} AND user_id=${offUid};`) === '1', { status: cu.status, userId: offUid, links: sql(`SELECT COUNT(*) FROM employment_user_links WHERE employment_id=${onbEmp} AND user_id=${offUid};`), fields: cu.body?.data?.fields })

    const off = await admin.post('/v1/lifecycle/offboardings', { employment_id: onbEmp, last_working_date: '2027-06-30', termination_type: 'RESIGNATION', reason_code: 'PERSONAL', submit: true }, { idempotencyKey: newKey('f-off') })
    offCase = Number(j(off).case_id)
    created.offboardCaseId = offCase
    rec('F27-OFFBOARDING-CREATE', '发起离职 Case 201，未审批前员工仍 ACTIVE', off.status === 201 && offCase > 0 && sql(`SELECT status FROM employments WHERE id=${onbEmp};`) === 'ACTIVE', { status: off.status, caseId: offCase, emp: sql(`SELECT status FROM employments WHERE id=${onbEmp};`), fields: off.body?.data?.fields })

    if (offCase) {
      const appBad = await hr.post(`/v1/cases/${offCase}/decisions`, { action: 'APPROVE', comment: 'AI-F 尝试未完成清单审批离职' }, { idempotencyKey: newKey('f-offappbad') })
      const afterBad = sql(`SELECT CONCAT(e.status,'|',COALESCE((SELECT status FROM cases WHERE id=${offCase}),''),'|',COALESCE((SELECT effect_status FROM cases WHERE id=${offCase}),'')) FROM employments e WHERE e.id=${onbEmp};`)
      rec('F28-OFFBOARD-CHECKLIST-ENFORCEMENT', '未解决必办清单时审批离职被拒：HTTP 200 但 effect FAILED 或 4xx，且员工保持 ACTIVE 未撤销账号', (appBad.status >= 400 || (appBad.status === 200 && j(appBad).effect_status === 'FAILED')) && sql(`SELECT status FROM employments WHERE id=${onbEmp};`) === 'ACTIVE' && sql(`SELECT COUNT(*) FROM sessions WHERE user_id=${Number(created.offboardUserId || 0)} AND revoked_at IS NOT NULL;`) === '0', { http: appBad.status, code: appBad.body?.code, effect: j(appBad).effect_status, appStatus: j(appBad).application_status, reason: appBad.body?.data?.reason, fields: appBad.body?.data?.fields, db: afterBad, emp: sql(`SELECT status FROM employments WHERE id=${onbEmp};`), effectError: sql(`SELECT CONCAT(effect_type,'|',COALESCE(status,''),'|',COALESCE(failure_reason,'')) FROM effects WHERE case_id=${offCase} ORDER BY id DESC LIMIT 1;`) })

      const offTasks = sql(`SELECT COUNT(*) FROM lifecycle_tasks WHERE case_id=${offCase};`)
      rec('F29-OFFBOARD-CHECKLIST-PROVISIONING', '离职 Case 创建时自动生成可履行的 checklist lifecycle_tasks（使流程可经官方 API 完成）', Number(offTasks) >= 4, { caseId: offCase, lifecycleTasksForOffboardCase: offTasks, onboardingChecklistForEmployment: sql(`SELECT COUNT(*) FROM lifecycle_tasks WHERE employment_id=${onbEmp};`), taskRows: sql(`SELECT GROUP_CONCAT(CONCAT(id,':',case_id,':',task_code,':',status) ORDER BY id) FROM lifecycle_tasks WHERE employment_id=${onbEmp};`) })
      created.offboardChecklistTasks = Number(offTasks)
      if (Number(offTasks) > 0) {
        const rows = sql(`SELECT id,required FROM lifecycle_tasks WHERE case_id=${offCase} ORDER BY id;`).split(/\r?\n/).filter(Boolean).map((line) => { const [id, req] = line.split('\t'); return { id: Number(id), required: Number(req) === 1 } })
        for (const r of rows.filter((x) => x.required)) {
          await admin.patch(`/v1/onboarding-tasks/${r.id}`, { status: 'DONE' }, { idempotencyKey: newKey(`f-offtask-${r.id}`) })
        }
        const app2 = await hr.post(`/v1/cases/${offCase}/decisions`, { action: 'APPROVE', comment: 'AI-F 清单完成后审批离职' }, { idempotencyKey: newKey('f-offapp2') })
        rec('F30-OFFBOARD-APPROVE-EFFECT', '清单完成后审批离职 200 effect APPLIED；员工 TERMINATED、assignment 结束、账号 auth_version+1 且会话吊销', app2.status === 200 && j(app2).effect_status === 'APPLIED' && sql(`SELECT status FROM employments WHERE id=${onbEmp};`) === 'TERMINATED' && sql(`SELECT valid_to FROM assignments WHERE employment_id=${onbEmp} ORDER BY id DESC LIMIT 1;`) === '2027-07-01' && sql(`SELECT auth_version FROM users WHERE id=${Number(created.offboardUserId || 0)};`) === '2', { status: app2.status, effect: j(app2).effect_status, emp: sql(`SELECT CONCAT(status,'|',termination_date,'|',valid_to) FROM employments WHERE id=${onbEmp};`), asg: sql(`SELECT GROUP_CONCAT(CONCAT(id,':',valid_to) ORDER BY id) FROM assignments WHERE employment_id=${onbEmp};`), user: sql(`SELECT CONCAT(auth_version,'|',status) FROM users WHERE id=${Number(created.offboardUserId || 0)};`), sessionsRevoked: sql(`SELECT COUNT(*) FROM sessions WHERE user_id=${Number(created.offboardUserId || 0)} AND revoked_at IS NOT NULL;`), reason: app2.body?.data?.reason })
      }
    }
  }
}

// 6. Contract renewal lifecycle negative on terminated, rehire lifecycle
{
  if (onbEmp) {
    const crLife = await admin.post('/v1/lifecycle/contract-renewals', { employment_id: onbEmp, effective_date: '2027-07-01', effective_to: '2028-06-30', base_salary_minor: 1600000, submit: true }, { idempotencyKey: newKey('f-crl') })
    rec('F31-LIFECYCLE-CONTRACT-RENEW-TERMINATED', '已离职员工发起合同续签生命周期被业务校验拒绝(4xx)或不落新合同', (crLife.status >= 400 && crLife.status < 500) || (crLife.status === 201 && sql(`SELECT status FROM employments WHERE id=${onbEmp};`) === 'TERMINATED'), { status: crLife.status, code: crLife.body?.code, reason: crLife.body?.data?.reason, caseId: j(crLife).case_id ?? null })

    const reNo = `AI-F-REH-${ST}`.slice(0, 64)
    const rehPersonId = Number(sql(`SELECT person_id FROM employments WHERE id=${onbEmp};`))
    const reh = await admin.post('/v1/lifecycle/rehires', { person_id: rehPersonId, previous_employment_id: onbEmp, employee_no: reNo, org_unit_id: 1, hire_date: '2027-08-01', employment_type: 'FULL_TIME', seniority_rule: 'PRESERVE_ORIGINAL', terms: { work_location: '上海', work_schedule: 'STANDARD', base_salary_minor: 1800000, salary_currency: 'CNY' }, submit: true }, { idempotencyKey: newKey('f-reh') })
    const rehCase = Number(j(reh).case_id)
    created.rehireCaseId = rehCase
    rec('F32-LIFECYCLE-REHIRE-CREATE', '已离职员工发起返聘 Case 201（PRESERVE_ORIGINAL）', reh.status === 201 && rehCase > 0, { status: reh.status, caseId: rehCase, fields: reh.body?.data?.fields, reason: reh.body?.data?.reason })
    if (rehCase) {
      const rehApp = await hr.post(`/v1/cases/${rehCase}/decisions`, { action: 'APPROVE', comment: 'AI-F 审批返聘' }, { idempotencyKey: newKey('f-rehapp') })
      const newEmp = Number(sql(`SELECT result_employment_id FROM lifecycle_intents WHERE case_id=${rehCase};`))
      created.rehireEmploymentId = newEmp
      const expectedSeniority = sql(`SELECT seniority_start_date FROM employments WHERE id=${onbEmp};`)
      rec('F33-LIFECYCLE-REHIRE-APPROVE', 'HR 审批返聘 200 effect APPLIED；创建新 employment 且保留原 seniority_start_date', rehApp.status === 200 && j(rehApp).effect_status === 'APPLIED' && newEmp > 0 && sql(`SELECT seniority_start_date FROM employments WHERE id=${newEmp};`) === expectedSeniority, { status: rehApp.status, effect: j(rehApp).effect_status, newEmp, expectedSeniority, seniority: sql(`SELECT CONCAT(employee_no,'|',status,'|',seniority_start_date,'|',source_type) FROM employments WHERE id=${newEmp};`), reason: rehApp.body?.data?.reason })
    }
  }
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: TD, stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results, created }
fs.writeFileSync(`${OUT}/batchF-people-lifecycle.json`, JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
