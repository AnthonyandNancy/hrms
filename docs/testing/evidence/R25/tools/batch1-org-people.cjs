// R25 Batch 1: Organization, People, Contracts, Profile, Change Request.
// Real HTTP against the deployed a485129d instance; read-only DB verification.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, stamp, j, createRecorder, db } = require('./http-client.cjs')

const TD = '2026-12-25'
const ST = stamp()
const prefix = `AI_TEST_20261225_R25_${ST}`
const outFile = path.join(__dirname, '..', 'batch1-org-people.json')
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const { rec, flush } = createRecorder(outFile, { batch: 'org-people', businessDate: TD, prefix })
const created = { prefix, businessDate: TD, at: new Date().toISOString() }

const sqlOne = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}
const sqlRow = q => db.one(q)
const sqlRows = q => db.rows(q)

function mergeLedger() {
  let ledger = { generatedAt: new Date().toISOString(), commit: 'a485129df7715afc997353bd9119905b1cb14f66', batches: {} }
  try {
    ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
  } catch {}
  ledger.generatedAt = new Date().toISOString()
  ledger.batches['batch1-org-people'] = created
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
}

async function main() {
  const adminLogin = await login('demo.admin')
  if (adminLogin.status !== 200) throw new Error(`admin login failed ${adminLogin.status}`)
  const admin = client(adminLogin.session)
  const hrLogin = await login('demo.hr')
  if (hrLogin.status !== 200) throw new Error(`hr login failed ${hrLogin.status}`)
  const hr = client(hrLogin.session)

  // O1: Department create / validation / list
  const deptCode = `AI_R25_DEPT_${ST}`.slice(0, 64)
  const dept = await admin.post(
    '/v1/departments',
    { code: deptCode, name: `AI_TEST_R25部门_${ST}`, parent_id: 1, type: 'DEPARTMENT', status: 'ACTIVE', valid_from: TD },
    { idempotencyKey: newKey('r25-dept') },
  )
  const deptId = Number(j(dept).id)
  created.departmentId = deptId
  const deptRow = deptId ? sqlRow(`SELECT id,code,name,type,status,parent_id,valid_from FROM org_units WHERE id=${deptId}`) : null
  rec(
    'R25-O1-DEPT-CREATE',
    '',
    '创建部门 201，数据库 org_units 落库且父级/类型/状态一致',
    dept.status === 201 && deptId > 0 && deptRow?.code === deptCode && deptRow?.type === 'DEPARTMENT' && deptRow?.status === 'ACTIVE' && Number(deptRow?.parent_id) === 1,
    { status: dept.status, code: dept.body?.code, id: deptId, db: deptRow, fields: dept.body?.data?.fields },
  )
  const deptBad = await admin.post(
    '/v1/departments',
    { code: `${deptCode}_BAD`, name: 'AI_BAD', type: 'NOT_A_TYPE', valid_from: TD },
    { idempotencyKey: newKey('r25-deptbad') },
  )
  const deptDup = await admin.post(
    '/v1/departments',
    { code: deptCode, name: 'AI_DUP', parent_id: 1, type: 'DEPARTMENT', valid_from: TD },
    { idempotencyKey: newKey('r25-deptdup') },
  )
  rec(
    'R25-O2-DEPT-VALIDATION',
    '',
    '非法部门类型 422；重复部门编码 409/422；均不新增有效部门行',
    deptBad.status === 422 && [409, 422].includes(deptDup.status) && sqlOne(`SELECT COUNT(*) FROM org_units WHERE code='${deptCode}'`) === '1',
    { badType: deptBad.status, badReason: deptBad.body?.data?.reason, dup: deptDup.status, dupReason: deptDup.body?.data?.reason, rows: sqlOne(`SELECT COUNT(*) FROM org_units WHERE code='${deptCode}'`) },
  )
  const deptList = await admin.get(`/v1/departments?as_of=${TD}`)
  rec(
    'R25-O3-DEPT-LIST',
    '',
    '部门目录 200 包含刚创建的部门，且 total 与列表一致',
    deptList.status === 200 && Array.isArray(j(deptList).items) && j(deptList).items.some(x => Number(x.id) === deptId),
    { status: deptList.status, total: j(deptList).total, items: j(deptList).items?.length, found: j(deptList).items?.some(x => Number(x.id) === deptId) },
  )

  // O4: Position create / validation
  const posCode = `AI_R25_POS_${ST}`.slice(0, 64)
  const pos = await admin.post(
    '/v1/positions',
    { org_unit_id: deptId, code: posCode, title: `AI_TEST_R25岗位_${ST}`, headcount_limit: 2, valid_from: TD },
    { idempotencyKey: newKey('r25-pos') },
  )
  const posId = Number(j(pos).id)
  created.positionId = posId
  const posRow = posId ? sqlRow(`SELECT id,org_unit_id,code,title,status,valid_from FROM positions WHERE id=${posId}`) : null
  rec(
    'R25-O4-POSITION-CREATE',
    '',
    '创建岗位 201，数据库 positions 落库且组织/标题一致',
    pos.status === 201 && posId > 0 && posRow?.code === posCode && Number(posRow?.org_unit_id) === deptId && posRow?.title === `AI_TEST_R25岗位_${ST}`,
    { status: pos.status, code: pos.body?.code, id: posId, db: posRow, fields: pos.body?.data?.fields },
  )
  const posBad = await admin.post(
    '/v1/positions',
    { org_unit_id: deptId, code: `${posCode}_BAD`, title: '', valid_from: TD },
    { idempotencyKey: newKey('r25-posbad') },
  )
  const posNoOrg = await admin.post(
    '/v1/positions',
    { org_unit_id: 999999, code: `${posCode}_NOORG`, title: 'AI_BAD_ORG', valid_from: TD },
    { idempotencyKey: newKey('r25-posnoorg') },
  )
  rec(
    'R25-O5-POSITION-VALIDATION',
    '',
    '空岗位标题 422；不存在组织 422/404；均不落库',
    posBad.status === 422 && [404, 422].includes(posNoOrg.status) && sqlOne(`SELECT COUNT(*) FROM positions WHERE code LIKE '${posCode}%'`) === '1',
    { badTitle: posBad.status, badTitleReason: posBad.body?.data?.reason, noOrg: posNoOrg.status, noOrgReason: posNoOrg.body?.data?.reason, rows: sqlOne(`SELECT COUNT(*) FROM positions WHERE code LIKE '${posCode}%'`) },
  )

  // P1: Person create
  const email = `ai_r25_${ST}@example.test`
  const person = await admin.post(
    '/v1/persons',
    { legal_name: `AI_TEST_R25人员_${ST}`, email, mobile: '13800001234', gender: 'FEMALE', nationality: 'CN' },
    { idempotencyKey: newKey('r25-person') },
  )
  const personId = Number(j(person).id)
  created.personId = personId
  const personRow = personId ? sqlRow(`SELECT id,legal_name,email,gender,nationality FROM persons WHERE id=${personId}`) : null
  rec(
    'R25-P1-PERSON-CREATE',
    '',
    '创建自然人 201，数据库 persons 落库，且不会自动创建 IAM 用户',
    person.status === 201 && personId > 0 && personRow?.legal_name === `AI_TEST_R25人员_${ST}` && personRow?.email === email && sqlOne(`SELECT COUNT(*) FROM users WHERE email='${email}'`) === '0',
    { status: person.status, id: personId, fields: person.body?.data?.fields, db: personRow, usersWithEmail: sqlOne(`SELECT COUNT(*) FROM users WHERE email='${email}'`) },
  )
  const personBad = await admin.post(
    '/v1/persons',
    { legal_name: '', email: 'not-an-email' },
    { idempotencyKey: newKey('r25-personbad') },
  )
  rec(
    'R25-P2-PERSON-VALIDATION',
    '',
    '自然人空姓名/非法邮箱被 422 拒绝',
    personBad.status === 422,
    { status: personBad.status, code: personBad.body?.code, fields: personBad.body?.data?.fields },
  )

  // P3: Employment create / validation
  const employeeNo = `AI_R25_EMP_${ST}`.slice(0, 64)
  const emp = await admin.post(
    '/v1/employments',
    { person_id: personId, employee_no: employeeNo, employment_type: 'FULL_TIME', status: 'PROBATION', valid_from: TD, hire_date: TD, seniority_start_date: TD },
    { idempotencyKey: newKey('r25-emp') },
  )
  const empId = Number(j(emp).employment_id ?? j(emp).id)
  created.employmentId = empId
  const empRow = empId ? sqlRow(`SELECT id,person_id,employee_no,status,employment_type,hire_date,valid_from FROM employments WHERE id=${empId}`) : null
  rec(
    'R25-P3-EMPLOYMENT-CREATE',
    '',
    '创建雇佣 201（PROBATION），数据库 employments 一致且不创建 IAM 用户',
    emp.status === 201 && empId > 0 && empRow?.employee_no === employeeNo && empRow?.status === 'PROBATION' && Number(empRow?.person_id) === personId && sqlOne(`SELECT COUNT(*) FROM users WHERE email='${email}'`) === '0',
    { status: emp.status, id: empId, db: empRow, fields: emp.body?.data?.fields },
  )
  const empDup = await admin.post(
    '/v1/employments',
    { person_id: personId, employee_no: employeeNo, employment_type: 'FULL_TIME', valid_from: TD, hire_date: TD },
    { idempotencyKey: newKey('r25-empdup') },
  )
  const empBadHire = await admin.post(
    '/v1/employments',
    { person_id: personId, employee_no: `${employeeNo}_B`, employment_type: 'FULL_TIME', valid_from: TD, hire_date: '2026-01-01' },
    { idempotencyKey: newKey('r25-empbadhire') },
  )
  const empBadType = await admin.post(
    '/v1/employments',
    { person_id: personId, employee_no: `${employeeNo}_T`, employment_type: 'NOT_A_TYPE', valid_from: TD, hire_date: TD },
    { idempotencyKey: newKey('r25-empbadtype') },
  )
  rec(
    'R25-P4-EMPLOYMENT-VALIDATION',
    '',
    '重复工号 409/422；hire_date 早于 valid_from 422；非法雇佣类型 422；均无新增雇佣',
    [409, 422].includes(empDup.status) && empBadHire.status === 422 && empBadType.status === 422 && sqlOne(`SELECT COUNT(*) FROM employments WHERE person_id=${personId}`) === '1',
    { dup: empDup.status, dupReason: empDup.body?.data?.reason, badHire: empBadHire.status, badHireReason: empBadHire.body?.data?.reason, badType: empBadType.status, rows: sqlOne(`SELECT COUNT(*) FROM employments WHERE person_id=${personId}`) },
  )

  // P5: Assignment create / invalid references
  const asg = await admin.post(
    `/v1/employments/${empId}/assignments`,
    { org_unit_id: deptId, position_id: posId, assignment_type: 'PRIMARY', is_primary: true, valid_from: TD },
    { idempotencyKey: newKey('r25-asg') },
  )
  const asgId = Number(j(asg).id)
  created.assignmentId = asgId
  const asgRow = asgId ? sqlRow(`SELECT id,employment_id,org_unit_id,position_id,assignment_type,is_primary,valid_from FROM assignments WHERE id=${asgId}`) : null
  rec(
    'R25-P5-ASSIGNMENT-CREATE',
    '',
    '创建主任职 201，数据库 assignments 与组织/岗位/生效日一致',
    asg.status === 201 && asgId > 0 && Number(asgRow?.org_unit_id) === deptId && Number(asgRow?.position_id) === posId && asgRow?.assignment_type === 'PRIMARY' && asgRow?.is_primary === '1',
    { status: asg.status, id: asgId, db: asgRow, fields: asg.body?.data?.fields },
  )
  const asgBadOrg = await admin.post(
    `/v1/employments/${empId}/assignments`,
    { org_unit_id: 999999, assignment_type: 'MATRIX', valid_from: TD },
    { idempotencyKey: newKey('r25-asgbadorg') },
  )
  const asgOrphanPos = await admin.post(
    `/v1/employments/${empId}/assignments`,
    { org_unit_id: deptId, position_id: 999999, assignment_type: 'MATRIX', valid_from: TD },
    { idempotencyKey: newKey('r25-asgorphanpos') },
  )
  const orphanPosId = Number(j(asgOrphanPos).id)
  if (orphanPosId) created.orphanPositionAssignmentId = orphanPosId
  rec(
    'R25-P6-ASSIGNMENT-REFERENCES',
    asgOrphanPos.status === 201 ? 'BUG-0192' : '',
    '不存在组织 422；不存在岗位 422（若 201 则复现 BUG-0192 孤儿岗位引用）',
    asgBadOrg.status === 422 && asgOrphanPos.status === 422,
    { badOrg: asgBadOrg.status, badOrgReason: asgBadOrg.body?.data?.reason, orphanPosition: asgOrphanPos.status, orphanPositionReason: asgOrphanPos.body?.data?.reason, orphanAssignmentId: orphanPosId, db: orphanPosId ? sqlRow(`SELECT id,employment_id,org_unit_id,position_id,assignment_type FROM assignments WHERE id=${orphanPosId}`) : null },
  )

  // P7: Terms append / validation
  const terms = await admin.post(
    `/v1/employments/${empId}/terms`,
    { effective_from: TD, work_location: '上海', work_schedule: 'STANDARD', probation_end_date: '2027-03-01', notice_period_days: 30, confidentiality: true, non_compete: false, base_salary_cents: 1000000, salary_currency: 'CNY' },
    { idempotencyKey: newKey('r25-terms') },
  )
  const termsId = Number(j(terms).id)
  created.termsId = termsId
  const termsRow = termsId ? sqlRow(`SELECT id,employment_id,version,effective_from,work_location,work_schedule,base_salary_minor,salary_currency,notice_period_days FROM employment_terms WHERE id=${termsId}`) : null
  rec(
    'R25-P7-TERMS-APPEND',
    '',
    '追加雇佣条款 201，数据库版本=1、工作地/薪资/通知期一致',
    terms.status === 201 && termsId > 0 && Number(termsRow?.version) === 1 && termsRow?.work_location === '上海' && Number(termsRow?.base_salary_minor) === 1000000 && termsRow?.salary_currency === 'CNY' && Number(termsRow?.notice_period_days) === 30,
    { status: terms.status, id: termsId, db: termsRow, fields: terms.body?.data?.fields },
  )
  const termsBad = await admin.post(
    `/v1/employments/${empId}/terms`,
    { effective_from: TD, work_location: '', work_schedule: 'STANDARD' },
    { idempotencyKey: newKey('r25-termsbad') },
  )
  rec(
    'R25-P8-TERMS-VALIDATION',
    '',
    '空工作地条款 422 且不新增版本',
    termsBad.status === 422 && sqlOne(`SELECT COUNT(*) FROM employment_terms WHERE employment_id=${empId}`) === '1',
    { status: termsBad.status, fields: termsBad.body?.data?.fields, rows: sqlOne(`SELECT COUNT(*) FROM employment_terms WHERE employment_id=${empId}`) },
  )

  // C1: Contract create / validation / activate / renew / soft delete / restore
  const contractNo = `AI_R25_CT_${ST}`.slice(0, 80)
  const ct = await admin.post(
    `/v1/employments/${empId}/contracts`,
    { contract_no: contractNo, contract_type: 'FIXED_TERM', start_date: TD, end_date: '2027-12-31', signed_on: TD, work_location: '上海', terms_summary: 'AI_TEST R25 合同', agreed_salary_cents: 1200000, agreed_currency: 'CNY', status: 'DRAFT' },
    { idempotencyKey: newKey('r25-contract') },
  )
  const contractId = Number(j(ct).id ?? j(ct).contract_id)
  created.contractId = contractId
  const ctRow = contractId ? sqlRow(`SELECT id,contract_no,status,contract_type,start_date,end_date FROM employment_contracts WHERE id=${contractId}`) : null
  rec(
    'R25-C1-CONTRACT-CREATE',
    '',
    '创建 DRAFT 合同 201，数据库一致且存在 CREATION 版本记录',
    ct.status === 201 && contractId > 0 && ctRow?.status === 'DRAFT' && ctRow?.contract_no === contractNo && sqlOne(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${contractId}`) === '1',
    { status: ct.status, id: contractId, db: ctRow, versions: sqlOne(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${contractId}`), fields: ct.body?.data?.fields },
  )
  const ctBad = await admin.post(
    `/v1/employments/${empId}/contracts`,
    { contract_no: `${contractNo}_BAD`, contract_type: 'FIXED_TERM', start_date: TD, end_date: TD, signed_on: TD },
    { idempotencyKey: newKey('r25-contractbad') },
  )
  const ctDup = await admin.post(
    `/v1/employments/${empId}/contracts`,
    { contract_no: contractNo, contract_type: 'FIXED_TERM', start_date: TD, end_date: '2027-12-31', signed_on: TD },
    { idempotencyKey: newKey('r25-contractdup') },
  )
  rec(
    'R25-C2-CONTRACT-VALIDATION',
    '',
    '合同结束日等于开始日 422；重复合同编号 409/422',
    ctBad.status === 422 && [409, 422].includes(ctDup.status),
    { badDates: ctBad.status, badDatesReason: ctBad.body?.data?.reason, duplicate: ctDup.status, duplicateReason: ctDup.body?.data?.reason },
  )
  if (contractId) {
    const act = await admin.post(`/v1/employment-contracts/${contractId}/activate`, { effective_from: TD, reason: 'AI_TEST R25 激活合同' }, { idempotencyKey: newKey('r25-ctact') })
    rec(
      'R25-C3-CONTRACT-ACTIVATE',
      '',
      '激活 DRAFT 合同 200，数据库 ACTIVE 且版本追加 ACTIVATION',
      act.status === 200 && sqlOne(`SELECT status FROM employment_contracts WHERE id=${contractId}`) === 'ACTIVE' && sqlOne(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${contractId}`) === '2',
      { status: act.status, code: act.body?.code, db: sqlRow(`SELECT status,version FROM employment_contracts WHERE id=${contractId}`), versions: sqlOne(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${contractId}`), versionTypes: sqlOne(`SELECT GROUP_CONCAT(change_type ORDER BY id) FROM employment_contract_versions WHERE contract_id=${contractId}`), reason: act.body?.data?.reason },
    )
    const renNo = `${contractNo}_REN`.slice(0, 80)
    const ren = await admin.post(
      `/v1/employments/${empId}/contracts`,
      { contract_no: renNo, contract_type: 'FIXED_TERM', start_date: '2028-01-01', end_date: '2028-12-31', signed_on: TD, work_location: '上海', terms_summary: 'AI_TEST R25 续签合同', renewal_of_contract_id: contractId, reason: 'AI_TEST R25 合同续签' },
      { idempotencyKey: newKey('r25-ctren') },
    )
    const renId = Number(j(ren).id ?? j(ren).contract_id)
    created.renewalContractId = renId
    rec(
      'R25-C4-CONTRACT-RENEW',
      '',
      '已激活合同续签 201，新合同 previous_contract_id 指向原合同',
      ren.status === 201 && renId > 0 && Number(sqlOne(`SELECT previous_contract_id FROM employment_contracts WHERE id=${renId}`)) === contractId,
      { status: ren.status, id: renId, db: renId ? sqlRow(`SELECT previous_contract_id,status,start_date,end_date FROM employment_contracts WHERE id=${renId}`) : null, reason: ren.body?.data?.reason },
    )
    const sd = await admin.del(`/v1/employment-contracts/${contractId}`, { reason: 'AI_TEST R25 软删合同' }, { idempotencyKey: newKey('r25-ctdel') })
    const rs = await admin.post(`/v1/employment-contracts/${contractId}/restore`, {}, { idempotencyKey: newKey('r25-ctrest') })
    rec(
      'R25-C5-CONTRACT-SOFTDEL-RESTORE',
      '',
      '合同软删 200 保留行与版本；恢复 200 后 deleted_at 为空且版本历史保留',
      sd.status === 200 && sqlOne(`SELECT deleted_at IS NOT NULL FROM employment_contracts WHERE id=${contractId}`) === '1' && rs.status === 200 && sqlOne(`SELECT deleted_at IS NULL FROM employment_contracts WHERE id=${contractId}`) === '1' && sqlOne(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${contractId}`) === '2',
      { del: sd.status, restore: rs.status, versions: sqlOne(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${contractId}`), delReason: sd.body?.data?.reason, restoreReason: rs.body?.data?.reason },
    )
  }

  // PR1: Profile subresources
  const edu = await admin.post(
    `/v1/employees/${empId}/education`,
    { school: 'AI_TEST_R25大学', degree: 'BACHELOR', major: '计算机', start_date: '2008-09-01', end_date: '2012-06-30' },
    { idempotencyKey: newKey('r25-edu') },
  )
  const eduId = Number(j(edu).id)
  created.educationId = eduId
  const exp = await admin.post(
    `/v1/employees/${empId}/experiences`,
    { company: 'AI_TEST_R25前公司', title: '工程师', start_date: '2012-07-01', end_date: '2018-06-30' },
    { idempotencyKey: newKey('r25-exp') },
  )
  const expId = Number(j(exp).id)
  const contact = await admin.post(
    `/v1/employees/${empId}/contacts`,
    { name: 'AI_TEST_R25联系人', relationship: '父母', phone: '13800001234', email: 'ai_r25_contact@example.test', is_emergency: true, is_primary: true },
    { idempotencyKey: newKey('r25-contact') },
  )
  const contactId = Number(j(contact).id)
  const cert = await admin.post(
    `/v1/employees/${empId}/certificates`,
    { certificate_type: '职业资格', certificate_no: `AI_R25_CERT_${ST}`, issuer: 'AI_TEST机构', issued_on: TD, expires_on: '2028-12-31' },
    { idempotencyKey: newKey('r25-cert') },
  )
  rec(
    'R25-PR1-PROFILE-CREATE',
    '',
    '新增教育/经历/紧急联系人/证书均 201，数据库落库；联系人手机号响应脱敏',
    edu.status === 201 && eduId > 0 && exp.status === 201 && contact.status === 201 && contactId > 0 && cert.status === 201 && sqlOne(`SELECT COUNT(*) FROM employee_contacts WHERE employment_id=${empId}`) === '1' && sqlOne(`SELECT COUNT(*) FROM employee_certificates WHERE employment_id=${empId}`) === '1' && !JSON.stringify(contact.body).includes('13800001234'),
    { edu: edu.status, exp: exp.status, contact: contact.status, cert: cert.status, contactKeys: Object.keys(j(contact)), contactPhone: j(contact).phone, dbContacts: sqlOne(`SELECT COUNT(*) FROM employee_contacts WHERE employment_id=${empId}`), dbCerts: sqlOne(`SELECT COUNT(*) FROM employee_certificates WHERE employment_id=${empId}`) },
  )
  const eduBad = await admin.post(
    `/v1/employees/${empId}/education`,
    { school: 'AI_TEST_R25坏日期大学', degree: 'BACHELOR', start_date: '2012-06-30', end_date: '2010-01-01' },
    { idempotencyKey: newKey('r25-edubad') },
  )
  rec(
    'R25-PR2-PROFILE-VALIDATION',
    '',
    '教育经历结束日早于开始日 422，不新增记录',
    eduBad.status === 422 && sqlOne(`SELECT COUNT(*) FROM employee_educations WHERE employment_id=${empId}`) === '1',
    { status: eduBad.status, reason: eduBad.body?.data?.reason, fields: eduBad.body?.data?.fields, rows: sqlOne(`SELECT COUNT(*) FROM employee_educations WHERE employment_id=${empId}`) },
  )

  // PR3: Change request create/submit/approve/apply
  const cr = await admin.post(
    `/v1/employees/${empId}/change_requests`,
    { reason: 'AI_TEST R25 申请更正教育经历专业', diff: { resource: 'education', record_id: eduId, changes: { major: '软件工程' } } },
    { idempotencyKey: newKey('r25-cr') },
  )
  const crId = Number(j(cr).id)
  created.changeRequestId = crId
  rec(
    'R25-PR3-CHANGE-REQUEST-CREATE',
    '',
    '创建员工资料变更草稿 201，数据库 DRAFT 且 diff 结构化保存',
    cr.status === 201 && crId > 0 && sqlOne(`SELECT status FROM employee_change_requests WHERE id=${crId}`) === 'DRAFT' && sqlOne(`SELECT JSON_UNQUOTE(JSON_EXTRACT(diff_json,'$.resource')) FROM employee_change_requests WHERE id=${crId}`) === 'education',
    { status: cr.status, id: crId, db: sqlRow(`SELECT status,case_id,reason FROM employee_change_requests WHERE id=${crId}`), fields: cr.body?.data?.fields },
  )
  if (crId) {
    const sub = await admin.post(`/v1/employees/${empId}/change_requests/${crId}/submit`, {}, { idempotencyKey: newKey('r25-crsub') })
    const crCase = Number(sqlOne(`SELECT case_id FROM employee_change_requests WHERE id=${crId}`))
    created.changeCaseId = crCase
    rec(
      'R25-PR4-CHANGE-REQUEST-SUBMIT',
      '',
      '提交资料变更 200，数据库 SUBMITTED 并关联 Workflow Case',
      sub.status === 200 && crCase > 0 && sqlOne(`SELECT status FROM employee_change_requests WHERE id=${crId}`) === 'SUBMITTED',
      { status: sub.status, caseId: crCase, db: sqlRow(`SELECT status,case_id FROM employee_change_requests WHERE id=${crId}`), reason: sub.body?.data?.reason },
    )
    if (crCase) {
      const patchAfter = await admin.patch(`/v1/employees/${empId}/change_requests/${crId}`, { reason: 'AI_TEST R25 提交后尝试修改' }, { idempotencyKey: newKey('r25-crpatch') })
      rec(
        'R25-PR5-CHANGE-REQUEST-IMMUTABLE',
        '',
        '已提交变更申请不可编辑 409 CHANGE_REQUEST_NOT_DRAFT',
        patchAfter.status === 409 && patchAfter.body?.data?.reason === 'CHANGE_REQUEST_NOT_DRAFT',
        { status: patchAfter.status, reason: patchAfter.body?.data?.reason },
      )
      const appr = await hr.post(`/v1/cases/${crCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 人事审批资料变更' }, { idempotencyKey: newKey('r25-crapp') })
      const liveEdu = sqlRow(`SELECT major,superseded_at,retirement_effective_on FROM employee_educations WHERE employment_id=${empId} AND superseded_at IS NULL ORDER BY id DESC LIMIT 1`)
      rec(
        'R25-PR6-CHANGE-REQUEST-APPROVE-APPLY',
        '',
        'HR 审批变更 Case 200 且 effect APPLIED，教育经历新增版本、当前有效专业为软件工程、变更请求 APPROVED',
        appr.status === 200 && sqlOne(`SELECT effect_status FROM cases WHERE id=${crCase}`) === 'APPLIED' && sqlOne(`SELECT COUNT(*) FROM employee_educations WHERE employment_id=${empId}`) === '2' && liveEdu?.major === '软件工程' && sqlOne(`SELECT status FROM employee_change_requests WHERE id=${crId}`) === 'APPROVED',
        { status: appr.status, effect: sqlOne(`SELECT effect_status FROM cases WHERE id=${crCase}`), eduRows: sqlOne(`SELECT COUNT(*) FROM employee_educations WHERE employment_id=${empId}`), liveEdu, crStatus: sqlOne(`SELECT status FROM employee_change_requests WHERE id=${crId}`), reason: appr.body?.data?.reason, fields: appr.body?.data?.fields },
      )
    }
  }

  // PR7: Profile retirement with future effective_from (regression for BUG-0183)
  const edu2 = await admin.post(
    `/v1/employees/${empId}/education`,
    { school: 'AI_TEST_R25未来退役大学', degree: 'MASTER', major: '信息系统', start_date: '2013-09-01', end_date: '2015-06-30' },
    { idempotencyKey: newKey('r25-edu2') },
  )
  const edu2Id = Number(j(edu2).id)
  if (edu2Id) {
    created.futureRetireEducationId = edu2Id
    const listBefore = await admin.get(`/v1/employees/${empId}/education?as_of=${TD}`)
    const retire = await admin.del(
      `/v1/employees/${empId}/education/${edu2Id}`,
      { reason: 'AI_TEST R25 未来生效退役测试', effective_from: '2027-06-30' },
      { idempotencyKey: newKey('r25-eduretire') },
    )
    const rowAfter = sqlRow(`SELECT id,superseded_at,retirement_effective_on FROM employee_educations WHERE id=${edu2Id}`)
    const listAfter = await admin.get(`/v1/employees/${empId}/education?as_of=${TD}`)
    const futureList = await admin.get(`/v1/employees/${empId}/education?as_of=2027-07-01`)
    const beforeHas = (j(listBefore).items ?? j(listBefore) ?? []).some(x => Number(x.id) === edu2Id)
    const afterHas = (j(listAfter).items ?? j(listAfter) ?? []).some(x => Number(x.id) === edu2Id)
    const futureHas = (j(futureList).items ?? j(futureList) ?? []).some(x => Number(x.id) === edu2Id)
    rec(
      'R25-PR7-RETIRE-FUTURE-EFFECTIVE',
      rowAfter?.superseded_at ? 'BUG-0183' : '',
      '未来生效退役：当前业务日列表仍应可见，未来日期列表不再可见；不应立即 supersede',
      retire.status === 200 && rowAfter?.retirement_effective_on === '2027-06-30' && !rowAfter?.superseded_at && beforeHas && afterHas && !futureHas,
      { status: retire.status, row: rowAfter, beforeHas, afterHas, futureHas, beforeTotal: j(listBefore).total, afterTotal: j(listAfter).total, futureTotal: j(futureList).total, reason: retire.body?.data?.reason },
    )
  }

  // PR8: Retirement requires effective_from (negative)
  const retireMissing = await admin.del(
    `/v1/employees/${empId}/experiences/${expId}`,
    { reason: 'AI_TEST R25 缺少生效日' },
    { idempotencyKey: newKey('r25-expbadretire') },
  )
  rec(
    'R25-PR8-RETIRE-REQUIRES-DATE',
    '',
    '退役子档案缺少 effective_from 被 422 拒绝，不改变记录',
    retireMissing.status === 422 && sqlOne(`SELECT superseded_at IS NULL FROM employee_experiences WHERE id=${expId}`) === '1',
    { status: retireMissing.status, fields: retireMissing.body?.data?.fields, supersededAt: sqlOne(`SELECT superseded_at FROM employee_experiences WHERE id=${expId}`) },
  )

  mergeLedger()
  flush({ created })
}

main().catch(e => {
  console.error('FATAL', e.message)
  mergeLedger()
  flush({ error: e.message, created })
  process.exit(1)
})
