import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-51264229-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_LIVE_${stamp}`
const TD = '2026-12-15'
fs.mkdirSync(OUT, { recursive: true })

const results = []
const rec = (id, bug, name, ok, detail) => {
  results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 480))
}
const sql = (query) => {
  try {
    return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c',
      'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', query], { encoding: 'utf8' }).trim()
  } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 300) }
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })

async function login(username, password, withPage = false) {
  const ctx = await browser.newContext({
    locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 },
    extraHTTPHeaders: { Accept: 'application/json' },
  })
  const page = withPage ? await ctx.newPage() : null
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempts = 1
  while (r.status() === 429 && attempts < 4) {
    await new Promise((res) => setTimeout(res, 62000))
    r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
    j = await r.json().catch(() => ({}))
    attempts++
  }
  if (r.status() !== 200) throw new Error(`${username} login ${r.status()}`)
  const csrf = j.data?.csrf_token
  const api = {
    ctx, page, username, csrf, loginStatus: r.status(),
    raw: async (method, url, data, key, extra = {}) => {
      const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf, ...extra }
      if (data !== undefined) headers['Content-Type'] = 'application/json'
      if (key) headers['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
    get: async (url) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
    text: async (url) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } })
      return { status: rr.status(), text: await rr.text().catch(() => ''), contentType: rr.headers()['content-type'] ?? '', reqId: rr.headers()['x-request-id'] }
    },
  }
  return api
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const employee = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)

// =========================================================================
// A. Organization / department CRUD, uniqueness, search, move, cycle guard
// =========================================================================
const deptCode = `AI_LIVE_DEPT_${stamp}`
const dept1 = await admin.raw('POST', '/v1/departments', {
  code: deptCode, name: `AI测试部门_${stamp}`, parent_id: 1, type: 'DEPARTMENT', status: 'ACTIVE', valid_from: TD,
}, `dept-create-${stamp}`)
const deptId = dept1.body?.data?.id ?? dept1.body?.data?.org_unit?.id ?? dept1.body?.data?.unit?.id
rec('ORG-DEPT-C1', '', '创建合成部门（201 且字段回显）', dept1.status === 201 && deptId > 0, { status: dept1.status, code: dept1.body?.code, id: deptId, data: JSON.stringify(dept1.body?.data).slice(0, 340), fields: dept1.body?.data?.fields })
rec('ORG-DEPT-DB1', '', '数据库存在新建部门且 parent_id=1', !!deptId && sql(`SELECT CONCAT(id,':',code,':',parent_id,':',status) FROM org_units WHERE id=${Number(deptId)};`).startsWith(`${deptId}:${deptCode}:1:`), { row: deptId ? sql(`SELECT CONCAT(id,':',code,':',parent_id,':',status) FROM org_units WHERE id=${Number(deptId)};`) : null })
const deptDup = await admin.raw('POST', '/v1/departments', {
  code: deptCode, name: '重复编码部门', parent_id: 1, type: 'DEPARTMENT', valid_from: TD,
}, `dept-create-dup-${stamp}`)
rec('ORG-DEPT-U1', '', '重复部门编码被拒绝（409/422）', [409, 422].includes(deptDup.status), { status: deptDup.status, code: deptDup.body?.code, fields: deptDup.body?.data?.fields, reason: deptDup.body?.data?.reason })
const deptInvalid = await admin.raw('POST', '/v1/departments', { code: '', name: '', parent_id: 1, type: 'NOT_A_TYPE', valid_from: '2026-13-45' }, `dept-invalid-${stamp}`)
rec('ORG-DEPT-V1', '', '部门非法输入被 422 拒绝', deptInvalid.status === 422, { status: deptInvalid.status, code: deptInvalid.body?.code, fields: deptInvalid.body?.data?.fields })
if (deptId) {
  const deptSearch = await admin.get(`/v1/departments?q=${encodeURIComponent('AI测试部门_' + stamp)}`)
  rec('ORG-DEPT-Q1', '', '部门名称关键词查询命中新建部门', deptSearch.status === 200 && (deptSearch.body?.data?.items ?? []).some((x) => x.id === deptId), { status: deptSearch.status, total: deptSearch.body?.data?.total, count: deptSearch.body?.data?.items?.length })
  const deptNo = await admin.get(`/v1/departments?q=ZZ_NO_DEPT_${stamp}`)
  rec('ORG-DEPT-Q2', '', '部门无匹配查询返回空集 total=0', deptNo.status === 200 && (deptNo.body?.data?.total ?? -1) === 0, { status: deptNo.status, total: deptNo.body?.data?.total })
  const deptUpd = await admin.raw('PATCH', `/v1/departments/${deptId}`, { name: `AI测试部门_已编辑_${stamp}` })
  rec('ORG-DEPT-U2', '', '部门名称编辑成功并回显', deptUpd.status === 200 && JSON.stringify(deptUpd.body?.data ?? {}).includes(`AI测试部门_已编辑_${stamp}`), { status: deptUpd.status, code: deptUpd.body?.code, data: JSON.stringify(deptUpd.body?.data).slice(0, 300), fields: deptUpd.body?.data?.fields })
  const deptEmpty = await admin.raw('PATCH', `/v1/departments/${deptId}`, {})
  rec('ORG-DEPT-V2', '', '部门空 PATCH 被 422 拒绝', deptEmpty.status === 422, { status: deptEmpty.status, fields: deptEmpty.body?.data?.fields, reason: deptEmpty.body?.data?.reason })
  const impact = await admin.get(`/v1/org-units/${deptId}/impact?new_parent_id=1&as_of=${TD}`)
  rec('ORG-DEPT-IMP1', '', '组织迁移影响预览接口可读', impact.status === 200, { status: impact.status, data: JSON.stringify(impact.body?.data).slice(0, 260) })
  // Cycle guard: move dept root 1 under its child? Use deptId as new_parent for root 1 (must reject)
  const cycle = await admin.raw('POST', '/v1/org-units/1/move', { new_parent_id: deptId, effective_from: TD, reason: 'AI测试成环防护' }, `dept-cycle-${stamp}`)
  rec('ORG-DEPT-CYCLE', '', '组织移动成环被拒绝（422/409）', [409, 422].includes(cycle.status), { status: cycle.status, code: cycle.body?.code, reason: cycle.body?.data?.reason, fields: cycle.body?.data?.fields })
  // Anonymous / unauthorized: employee cannot create department
  const empDept = await employee.raw('POST', '/v1/departments', { code: `AI_EMP_DEPT_${stamp}`, name: '越权部门', parent_id: 1, type: 'DEPARTMENT', valid_from: TD }, `dept-emp-${stamp}`)
  rec('ORG-DEPT-PERM1', '', '无权限账号创建部门被 403 拒绝', empDept.status === 403, { status: empDept.status, code: empDept.body?.code })
}

// =========================================================================
// B. Position CRUD / filters / export / code immutability
// =========================================================================
const posCode = `AI_LIVE_POS_${stamp}`
const pos = await admin.raw('POST', '/v1/positions', { org_unit_id: deptId ?? 1, code: posCode, title: `AI测试岗位_${stamp}`, headcount_limit: 2, valid_from: TD }, `pos-create-${stamp}`)
const posId = pos.body?.data?.id
rec('ORG-POS-C1', '', '创建岗位 201 且编码/部门/编制回显', pos.status === 201 && posId > 0 && pos.body?.data?.code === posCode, { status: pos.status, code: pos.body?.code, id: posId, fields: pos.body?.data?.fields, data: JSON.stringify(pos.body?.data).slice(0, 300) })
const posDup = await admin.raw('POST', '/v1/positions', { org_unit_id: deptId ?? 1, code: posCode, title: '重复岗位', valid_from: TD }, `pos-dup-${stamp}`)
rec('ORG-POS-U1', '', '重复岗位编码被拒绝', [409, 422].includes(posDup.status), { status: posDup.status, code: posDup.body?.code, fields: posDup.body?.data?.fields })
const posInvalid = await admin.raw('POST', '/v1/positions', { code: '', title: '', headcount_limit: -1, valid_from: 'bad-date' }, `pos-invalid-${stamp}`)
rec('ORG-POS-V1', '', '岗位非法输入被 422 拒绝', posInvalid.status === 422, { status: posInvalid.status, fields: posInvalid.body?.data?.fields })
if (posId) {
  const posSearch = await admin.get(`/v1/positions?q=${encodeURIComponent(posCode)}&as_of=${TD}`)
  rec('ORG-POS-Q1', '', '岗位关键词查询命中新建岗位', posSearch.status === 200 && (posSearch.body?.data?.items ?? []).some((x) => x.id === posId), { status: posSearch.status, total: posSearch.body?.data?.total })
  const posOrg = await admin.get(`/v1/positions?org_unit_id=${deptId ?? 1}&as_of=${TD}`)
  rec('ORG-POS-Q2', '', '岗位按部门筛选命中', posOrg.status === 200 && posOrg.body?.data?.items?.some((x) => x.id === posId), { status: posOrg.status, total: posOrg.body?.data?.total })
  const posDetail = await admin.get(`/v1/positions/${posId}`)
  rec('ORG-POS-R1', '', '岗位详情可读', posDetail.status === 200 && posDetail.body?.data?.id === posId, { status: posDetail.status, code: posDetail.body?.code })
  const posCodeImm = await admin.raw('PATCH', `/v1/positions/${posId}`, { code: 'AI_CHANGED' })
  rec('ORG-POS-V2', '', '岗位编码修改被明确 422 拒绝', posCodeImm.status === 422 && JSON.stringify(posCodeImm.body?.data?.fields ?? {}).includes('code'), { status: posCodeImm.status, fields: posCodeImm.body?.data?.fields })
  const posUpd = await admin.raw('PATCH', `/v1/positions/${posId}`, { title: `AI测试岗位_已编辑_${stamp}`, status: 'DISABLED', headcount_limit: 3 })
  rec('ORG-POS-U2', '', '岗位标题/状态/编制上限编辑成功', posUpd.status === 200 && JSON.stringify(posUpd.body ?? {}).includes(`AI测试岗位_已编辑_${stamp}`), { status: posUpd.status, data: JSON.stringify(posUpd.body?.data ?? posUpd.body).slice(0, 260), fields: posUpd.body?.data?.fields })
  const posDis = await admin.get(`/v1/positions?status=DISABLED&as_of=${TD}&page_size=100`)
  rec('ORG-POS-Q3', '', '岗位状态筛选 DISABLED 命中', posDis.status === 200 && posDis.body?.data?.items?.some((x) => x.id === posId), { status: posDis.status, total: posDis.body?.data?.total })
  const posExp = await admin.text(`/v1/positions/export?as_of=${TD}`)
  rec('ORG-POS-E1', '', '岗位目录 CSV 导出可读', posExp.status === 200 && posExp.contentType.includes('text/csv'), { status: posExp.status, contentType: posExp.contentType, len: posExp.text.length })
  const posRestore = await admin.raw('PATCH', `/v1/positions/${posId}`, { status: 'ACTIVE' })
  rec('ORG-POS-U3', '', '岗位重新启用 ACTIVE', posRestore.status === 200 && JSON.stringify(posRestore.body ?? {}).includes('ACTIVE'), { status: posRestore.status, data: JSON.stringify(posRestore.body?.data).slice(0, 200) })
}

// =========================================================================
// C. IAM user + role lifecycle (create user -> bind -> login -> revoke -> disable)
// =========================================================================
const userName = `ai_live_user_${stamp.toLowerCase()}`
const userPass = `LiveTest!${stamp.slice(-6)}#A`
const userPass2 = `LiveTest!${stamp.slice(-6)}#B`
const usr = await admin.raw('POST', '/v1/users', { username: userName, display_name: `AI测试账号_${stamp}`, email: `${userName}@example.test`, password: userPass, employment_id: 1, reason: 'AI全量测试创建合成账号' }, `user-create-${stamp}`)
const uid = usr.body?.data?.id
rec('IAM-USER-C1', '', '创建合成用户并关联员工任职（201）', usr.status === 201 && uid > 0 && usr.body?.data?.employment_id === 1, { status: usr.status, code: usr.body?.code, id: uid, data: usr.body?.data, fields: usr.body?.data?.fields })
const usrDup = await admin.raw('POST', '/v1/users', { username: userName, display_name: '重复', email: `dup_${userName}@example.test`, password: userPass }, `user-dup-${stamp}`)
rec('IAM-USER-U1', '', '重复用户名被拒绝（422/409）', [409, 422].includes(usrDup.status), { status: usrDup.status, code: usrDup.body?.code, fields: usrDup.body?.data?.fields })
const usrInvalid = await admin.raw('POST', '/v1/users', { username: 'bad name!', email: 'not-an-email', password: 'short' }, `user-invalid-${stamp}`)
rec('IAM-USER-V1', '', '用户非法输入被 422 拒绝', usrInvalid.status === 422, { status: usrInvalid.status, fields: usrInvalid.body?.data?.fields })
if (uid) {
  rec('IAM-USER-DB1', '', 'users/employment_user_links 数据库记录一致', sql(`SELECT CONCAT(u.status,':',u.auth_version) FROM users u WHERE u.id=${uid};`) === 'ACTIVE:1' || sql(`SELECT CONCAT(u.status,':',u.auth_version) FROM users u WHERE u.id=${uid};`).includes('ACTIVE'), { userRow: sql(`SELECT CONCAT(id,':',username,':',status) FROM users WHERE id=${uid};`), links: sql(`SELECT CONCAT(user_id,':',employment_id,':',source_type) FROM employment_user_links WHERE user_id=${uid};`) })
  const uSearch = await admin.get(`/v1/users?q=${encodeURIComponent(userName)}`)
  rec('IAM-USER-Q1', '', '用户搜索命中新建账号', uSearch.status === 200 && (uSearch.body?.data?.items ?? []).some((x) => x.id === uid), { status: uSearch.status, total: uSearch.body?.data?.total })
  const uUpd = await admin.raw('PATCH', `/v1/users/${uid}`, { display_name: `AI测试账号_已编辑_${stamp}`, reason: 'AI合规测试资料更新' })
  rec('IAM-USER-U2', '', '带原因编辑用户显示名成功', uUpd.status === 200 && uUpd.body?.data?.display_name === `AI测试账号_已编辑_${stamp}`, { status: uUpd.status, data: uUpd.body?.data, fields: uUpd.body?.data?.fields })
  const rb = await admin.get(`/v1/users/${uid}/role-bindings`)
  rec('IAM-USER-RB1', '', '读取新用户角色绑定快照', rb.status === 200, { status: rb.status, keys: rb.body?.data ? Object.keys(rb.body.data) : null, catalogVersion: rb.body?.data?.catalog_version, expectedVersion: rb.body?.data?.expected_version })
  if (rb.status === 200) {
    const catV = rb.body?.data?.catalog_version ?? 2
    const expV = rb.body?.data?.expected_version ?? 1
    // Bind AUDITOR for 30 days within window
    const bind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, {
      expected_version: expV, catalog_version: catV,
      bindings: [{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2027-01-14' }],
      reason: 'AI全量测试绑定审计角色',
    }, `user-bind-${stamp}`)
    rec('IAM-USER-BIND1', '', '绑定 AUDITOR 角色成功', bind.status === 200, { status: bind.status, code: bind.body?.code, data: JSON.stringify(bind.body?.data).slice(0, 260), fields: bind.body?.data?.fields })
    // Login as new user -> should see AUDITOR pages (10)
    const nu = await login(userName, userPass)
    const nuPerms = await nu.get('/v1/me/permissions')
    const nuPages = (nuPerms.body?.data?.accessible_pages ?? []).map((p) => p.page_code)
    rec('IAM-USER-LOGIN1', '', '新用户绑定角色后登录获得授权页面投影', nu.loginStatus === 200 && nuPages.length > 0, { login: nu.loginStatus, pages: nuPages, pageCount: nuPages.length, roles: (await nu.get('/v1/me')).body?.data?.roles })
    // Revoke all bindings -> existing session must lose pages (auth_version bump)
    const rb2 = await admin.get(`/v1/users/${uid}/role-bindings`)
    const revoke = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, {
      expected_version: rb2.body?.data?.expected_version ?? 2, catalog_version: rb2.body?.data?.catalog_version ?? 2,
      bindings: [], reason: 'AI全量测试撤销角色绑定',
    }, `user-revoke-${stamp}`)
    const nuAfter = await nu.get('/v1/me/permissions')
    rec('IAM-USER-REVOKE1', '', '撤销角色后现有会话权限即时失效（401/页面归零）', revoke.status === 200 && (nuAfter.status === 401 || (nuAfter.body?.data?.accessible_pages ?? []).length === 0), { revoke: revoke.status, afterStatus: nuAfter.status, pagesAfter: (nuAfter.body?.data?.accessible_pages ?? []).map((p) => p.page_code) })
    await nu.ctx.close()
    // Reset password
    const rp = await admin.raw('POST', `/v1/users/${uid}/reset-password`, { new_password: userPass2, new_password_confirmation: userPass2, reason: 'AI全量测试重置密码' }, `user-reset-${stamp}`)
    rec('IAM-USER-RESET1', '', '管理员重置用户密码成功', rp.status === 200, { status: rp.status, code: rp.body?.code, fields: rp.body?.data?.fields })
    const oldLoginCtx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
    const oldLo = await oldLoginCtx.request.post(`${BASE}/v1/auth/login`, { data: { username: userName, password: userPass } })
    rec('IAM-USER-RESET2', '', '重置密码后旧密码登录被 401 拒绝', oldLo.status() === 401, { status: oldLo.status() })
    await oldLoginCtx.close()
    const newLoCtx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
    const newLo = await newLoCtx.request.post(`${BASE}/v1/auth/login`, { data: { username: userName, password: userPass2 } })
    rec('IAM-USER-RESET3', '', '重置密码后新密码登录成功（无角色无页面）', newLo.status() === 200, { status: newLo.status() })
    await newLoCtx.close()
    // Disable user -> login rejected
    const dis = await admin.raw('POST', `/v1/users/${uid}/disable`, { reason: 'AI全量测试停用用户' }, `user-disable-${stamp}`)
    const disLoginCtx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
    const disLo = await disLoginCtx.request.post(`${BASE}/v1/auth/login`, { data: { username: userName, password: userPass2 } })
    rec('IAM-USER-DISABLE1', '', '停用用户后登录被 401 拒绝', dis.status === 200 && disLo.status() === 401, { disable: dis.status, login: disLo.status(), db: sql(`SELECT status FROM users WHERE id=${uid};`) })
    await disLoginCtx.close()
    const en = await admin.raw('POST', `/v1/users/${uid}/enable`, { reason: 'AI全量测试重新启用用户' }, `user-enable-${stamp}`)
    rec('IAM-USER-ENABLE1', '', '重新启用用户成功', en.status === 200, { status: en.status, db: sql(`SELECT status FROM users WHERE id=${uid};`) })
  }
}

// =========================================================================
// D. Onboarding -> HR approval -> employee appears -> archive/restore (BUG-0131)
// =========================================================================
const empNo = `AI_LIVE_EMP_${stamp}`
const personEmail = `ai_live_${stamp.toLowerCase()}@example.test`
const onboard = await admin.raw('POST', '/v1/lifecycle/onboarding', {
  person: { legal_name: `AI测试员工_${stamp}`, email: personEmail, mobile: '13800006666', id_type: 'OTHER', id_number: `AI-LIVE-ID-${stamp}` },
  employee_no: empNo, org_unit_id: deptId ?? 3, position_id: posId ?? null, hire_date: TD, employment_type: 'FULL_TIME',
  terms: { work_location: 'AI测试园区', work_schedule: 'STANDARD', base_salary_minor: 800000, salary_currency: 'CNY', effective_from: TD },
  submit: true,
}, `onboard-${stamp}`)
const onboardCase = onboard.body?.data?.case_id ?? onboard.body?.data?.id
rec('LC-ONBOARD-C1', '', '提交入职申请生成审批 Case（201）', onboard.status === 201 && onboardCase > 0, { status: onboard.status, code: onboard.body?.code, caseId: onboardCase, app: onboard.body?.data?.application_status, fields: onboard.body?.data?.fields, data: JSON.stringify(onboard.body?.data).slice(0, 280) })
if (onboardCase) {
  const caseDetail = await admin.get(`/v1/cases/${onboardCase}`)
  rec('LC-ONBOARD-R1', '', '入职 Case 详情为 SUBMITTED/IN_REVIEW 且待办已生成', caseDetail.status === 200 && ['SUBMITTED', 'IN_REVIEW'].includes(caseDetail.body?.data?.application_status), { status: caseDetail.status, app: caseDetail.body?.data?.application_status, tasks: caseDetail.body?.data?.tasks?.length, dbTasks: sql(`SELECT CONCAT(node_key,':',assignee_user_id,':',status) FROM workflow_tasks WHERE case_id=${onboardCase};`) })
  // HR approves
  const dec = await hr.raw('POST', `/v1/cases/${onboardCase}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批入职通过' }, `onboard-dec-${stamp}`)
  rec('LC-ONBOARD-APP1', '', 'HR 审批入职 Case 且 effect APPLIED', dec.status === 200 && dec.body?.data?.effect_status === 'APPLIED', { status: dec.status, code: dec.body?.code, app: dec.body?.data?.application_status, effect: dec.body?.data?.effect_status, effects: dec.body?.data?.effects, reason: dec.body?.data?.reason, fields: dec.body?.data?.fields })
  const list = await admin.get(`/v1/employees?q=${encodeURIComponent(empNo)}&as_of=${TD}&include_archived=1`)
  const row = (list.body?.data?.items ?? []).find((x) => x.employee_no === empNo)
  const empId = row?.employment_id ?? row?.id
  rec('LC-ONBOARD-EMP1', '', '审批通过后员工出现在列表（PROBATION）', list.status === 200 && !!row && row.status === 'PROBATION', { status: list.status, total: list.body?.data?.total, row })
  if (empId) {
    const dbEmp = sql(`SELECT CONCAT(e.id,':',e.employee_no,':',e.status,':',e.hire_date) FROM employments e WHERE e.id=${Number(empId)};`)
    rec('LC-ONBOARD-DB1', '', '数据库 employments/assignments/terms 一致落库', dbEmp.startsWith(`${empId}:${empNo}:PROBATION:${TD}`) && sql(`SELECT COUNT(*) FROM assignments WHERE employment_id=${Number(empId)} AND org_unit_id=${Number(deptId ?? 3)};`) !== '0', { dbEmp, assignments: sql(`SELECT CONCAT(org_unit_id,':',assignment_type,':',valid_from) FROM assignments WHERE employment_id=${Number(empId)};`), terms: sql(`SELECT COUNT(*) FROM employment_terms WHERE employment_id=${Number(empId)};`) })
    // Duplicate employee_no must be rejected
    const dupOnboard = await admin.raw('POST', '/v1/lifecycle/onboarding', {
      person: { legal_name: `AI重复员工_${stamp}`, email: `ai_dup_${stamp.toLowerCase()}@example.test`, mobile: '13800006667', id_type: 'OTHER', id_number: `AI-DUP-ID-${stamp}` },
      employee_no: empNo, org_unit_id: deptId ?? 3, hire_date: TD, employment_type: 'FULL_TIME',
      terms: { work_location: 'AI测试园区', work_schedule: 'STANDARD', base_salary_minor: 800000, salary_currency: 'CNY', effective_from: TD }, submit: true,
    }, `onboard-dup-${stamp}`)
    rec('LC-ONBOARD-U1', '', '重复员工编号入职被拒绝（409/422）', [409, 422].includes(dupOnboard.status), { status: dupOnboard.status, code: dupOnboard.body?.code, reason: dupOnboard.body?.data?.reason, fields: dupOnboard.body?.data?.fields })
    // Invalid org / date
    const badOrg = await admin.raw('POST', '/v1/lifecycle/onboarding', {
      person: { legal_name: '非法组织', email: `badorg_${stamp.toLowerCase()}@example.test`, id_type: 'OTHER', id_number: `BADORG-${stamp}` },
      employee_no: `AI_BADORG_${stamp}`, org_unit_id: 99999999, hire_date: TD, employment_type: 'FULL_TIME',
      terms: { work_location: 'X', work_schedule: 'STANDARD', effective_from: TD }, submit: true,
    }, `onboard-badorg-${stamp}`)
    const badDate = await admin.raw('POST', '/v1/lifecycle/onboarding', {
      person: { legal_name: '非法日期', email: `baddate_${stamp.toLowerCase()}@example.test`, id_type: 'OTHER', id_number: `BADDATE-${stamp}` },
      employee_no: `AI_BADDATE_${stamp}`, org_unit_id: deptId ?? 3, hire_date: '2026-02-30', employment_type: 'FULL_TIME',
      terms: { work_location: 'X', work_schedule: 'STANDARD', effective_from: TD }, submit: true,
    }, `onboard-baddate-${stamp}`)
    rec('LC-ONBOARD-V1', '', '入职非法组织/非法日期被拒绝', [404, 422].includes(badOrg.status) && badDate.status === 422, { badOrg: badOrg.status, badDate: badDate.status, orgCode: badOrg.body?.code, dateFields: badDate.body?.data?.fields })
    // BUG-0129 regression: admin detail + timeline + profile subresources 200; manager out-of-scope 404
    const detail = await admin.get(`/v1/employees/${empId}?as_of=${TD}`)
    const timeline = await admin.get(`/v1/employments/${empId}/timeline`)
    const eduList = await admin.get(`/v1/employees/${empId}/education`)
    rec('FIX-0129-DETAIL', 'BUG-0129', '多角色管理员员工详情/时间线/档案子资源 200（原 500）', detail.status === 200 && timeline.status === 200 && eduList.status === 200 && detail.body?.data?.employee_no === empNo, { detail: detail.status, timeline: timeline.status, profile: eduList.status, employeeNo: detail.body?.data?.employee_no, dbg: detail.body?.code })
    const empMgr = await manager.get(`/v1/employees/${empId}?as_of=${TD}`)
    rec('FIX-0129-MANAGER404', 'BUG-0129', '经理读取非下属新员工仍 404 不泄露', empMgr.status === 404, { status: empMgr.status, code: empMgr.body?.code })
    // HR detail works; HR can read only
    const hrDetail = await hr.get(`/v1/employees/${empId}?as_of=${TD}`)
    rec('LC-ONBOARD-HR1', '', 'HR 可读取新员工详情', hrDetail.status === 200 && hrDetail.body?.data?.employee_no === empNo, { status: hrDetail.status, employee_no: hrDetail.body?.data?.employee_no })
    // Profile subresources: education, experiences, contacts, certificates
    const edu = await admin.raw('POST', `/v1/employees/${empId}/education`, { school: 'AI测试大学', degree: 'BACHELOR', major: '计算机', start_date: '2018-09-01', end_date: '2022-06-30' }, `edu-${stamp}`)
    const eduId = edu.body?.data?.id
    rec('EMP-PROF-EDU-C', '', '新增教育经历（201）', [200, 201].includes(edu.status) && eduId > 0, { status: edu.status, id: eduId, fields: edu.body?.data?.fields, data: JSON.stringify(edu.body?.data).slice(0, 240) })
    if (eduId) {
      const eduUpd = await admin.raw('PATCH', `/v1/employees/${empId}/education/${eduId}`, { school: 'AI测试大学_已编辑' }, `edu-upd-${stamp}`)
      rec('EMP-PROF-EDU-U', '', '编辑教育经历成功', eduUpd.status === 200, { status: eduUpd.status, data: JSON.stringify(eduUpd.body?.data).slice(0, 200) })
      const eduDel = await admin.raw('DELETE', `/v1/employees/${empId}/education/${eduId}`, undefined, `edu-del-${stamp}`)
      rec('EMP-PROF-EDU-D', '', '删除教育经历成功（软删/退役）', [200, 204].includes(eduDel.status), { status: eduDel.status, db: sql(`SELECT COUNT(*) FROM employee_education WHERE employment_id=${Number(empId)};`) })
    }
    const exp = await admin.raw('POST', `/v1/employees/${empId}/experiences`, { company: 'AI测试公司', title: '工程师', start_date: '2022-07-01', end_date: '2025-12-31' }, `exp-${stamp}`)
    const expId = exp.body?.data?.id
    rec('EMP-PROF-EXP-C', '', '新增工作经历（201）', [200, 201].includes(exp.status) && expId > 0, { status: exp.status, id: expId, fields: exp.body?.data?.fields })
    if (expId) await admin.raw('DELETE', `/v1/employees/${empId}/experiences/${expId}`, undefined, `exp-del-${stamp}`)
    const contact = await admin.raw('POST', `/v1/employees/${empId}/contacts`, { name: 'AI测试联系人', relationship: '朋友', phone: '13900007777', is_emergency: true }, `contact-${stamp}`)
    const contactId = contact.body?.data?.id
    rec('EMP-PROF-CON-C', '', '新增紧急联系人（201）', [200, 201].includes(contact.status) && contactId > 0, { status: contact.status, id: contactId, fields: contact.body?.data?.fields, data: JSON.stringify(contact.body?.data).slice(0, 200) })
    const cert = await admin.raw('POST', `/v1/employees/${empId}/certificates`, { certificate_type: 'OTHER', certificate_no: `AI-CERT-${stamp}`, issuer: 'AI测试机构', issued_on: '2024-01-01' }, `cert-${stamp}`)
    const certId = cert.body?.data?.id
    rec('EMP-PROF-CERT-C', '', '新增员工证照（201）', [200, 201].includes(cert.status) && certId > 0, { status: cert.status, id: certId, fields: cert.body?.data?.fields })
    // BUG-0131: archive -> restore -> same-day archive -> restore -> archive
    const a1 = await admin.raw('DELETE', `/v1/employees/${empId}`, { reason: 'AI全量测试首次归档' }, `arch1-${stamp}`)
    const r1 = await admin.raw('POST', `/v1/employees/${empId}/restore`, { reason: 'AI全量测试恢复员工' }, `restore1-${stamp}`)
    const a2 = await admin.raw('DELETE', `/v1/employees/${empId}`, { reason: 'AI全量测试同日再次归档' }, `arch2-${stamp}`)
    const r2 = await admin.raw('POST', `/v1/employees/${empId}/restore`, { reason: 'AI全量测试二次恢复员工' }, `restore2-${stamp}`)
    rec('FIX-0131-SAMEDAY', 'BUG-0131', '员工同日归档→恢复→再归档→再恢复全部成功（无 1062/500）', a1.status === 200 && r1.status === 200 && a2.status === 200 && r2.status === 200, { a1: a1.status, r1: r1.status, a2: a2.status, r2: r2.status, dbPeriods: sql(`SELECT CONCAT(id,':',archived_from,':',COALESCE(archived_to,'NULL')) FROM employment_archive_periods WHERE employment_id=${Number(empId)} ORDER BY id;`) })
    // Final archive for lifecycle offboard test? keep employee active for contract tests
    // H2 UI detail write-button gate (BUG-0132) on real employee
    const hp = await hr.ctx.newPage()
    await hp.goto(`${BASE}/hr/employees/${empId}?as_of=${TD}`, { waitUntil: 'networkidle' }).catch(() => {})
    await hp.waitForTimeout(900)
    const hrUi = await hp.evaluate(() => {
      const buttons = [...document.querySelectorAll('button')].map((b) => (b.innerText || b.getAttribute('aria-label') || '').trim()).filter(Boolean)
      return {
        url: location.href, title: document.title,
        writeButtons: buttons.filter((t) => /编辑|发起异动|归档|恢复|删除/.test(t)),
        allButtons: buttons.slice(0, 40), alert: document.querySelector('[role="alert"]')?.innerText || null,
        heading: document.querySelector('h1')?.innerText ?? null, textLen: (document.querySelector('main')?.innerText || '').length,
      }
    })
    rec('FIX-0132-HR-UI', 'BUG-0132', 'HR_ADMIN 员工详情页不渲染编辑/发起异动/归档/恢复写按钮（UI×能力交集）', hrUi.writeButtons.length === 0 && !hrUi.alert, hrUi)
    await hp.screenshot({ path: path.join(OUT, 'FIX-0132-hr-detail-readonly.png'), fullPage: false })
    await hp.close()
    // Employee list filters/pagination/export
    const p1 = await admin.get(`/v1/employees?as_of=${TD}&page=1&page_size=10`)
    const p2 = await admin.get(`/v1/employees?as_of=${TD}&page=2&page_size=10`)
    const ids1 = new Set((p1.body?.data?.items ?? []).map((x) => x.employment_id ?? x.id))
    const ids2 = (p2.body?.data?.items ?? []).map((x) => x.employment_id ?? x.id)
    rec('EMP-LIST-PAGE', '', '员工列表分页总人数 19、页间不重叠', p1.status === 200 && p2.status === 200 && p1.body?.data?.total === 19 && ids2.every((id) => !ids1.has(id)), { total: p1.body?.data?.total, p1: p1.body?.data?.items?.length, p2: p2.body?.data?.items?.length, ids1: [...ids1].slice(0, 3), ids2: ids2.slice(0, 3) })
    const empExport = await admin.text(`/v1/employees/export?as_of=${TD}&q=${encodeURIComponent(empNo)}`)
    rec('EMP-EXPORT', '', '员工导出按条件返回 CSV 含新员工', empExport.status === 200 && empExport.contentType.includes('text/csv') && empExport.text.includes(empNo), { status: empExport.status, contentType: empExport.contentType, rows: empExport.text.trim().split('\n').length })
    // Store employee for contracts/lifecycle
    const created = { empId, empNo, personId: row?.person_id ?? null, onboardCase, deptId, posId, uid, userName }
    fs.writeFileSync(path.join(OUT, 'live-created-1.json'), JSON.stringify(created, null, 2))
    // ===== E. Contracts on this employee =====
    const tplCode = `AI_LIVE_TPL_${stamp}`
    const tpl = await admin.raw('POST', '/v1/contract-templates', { code: tplCode, name: `AI测试合同模板_${stamp}`, body: 'AI全量测试合同模板正文 {{employee_no}}' }, `tpl-c-${stamp}`)
    const tplId = tpl.body?.data?.id
    rec('CON-TPL-C1', '', '创建合同模板（201）', tpl.status === 201 && tplId > 0, { status: tpl.status, id: tplId, fields: tpl.body?.data?.fields, data: JSON.stringify(tpl.body?.data).slice(0, 260) })
    if (tplId) {
      const tplPub = await admin.raw('POST', `/v1/contract-templates/${tplId}/publish`, { reason: 'AI全量测试发布模板' }, `tpl-pub-${stamp}`)
      rec('CON-TPL-P1', '', '发布合同模板成功', tplPub.status === 200, { status: tplPub.status, code: tplPub.body?.code, data: JSON.stringify(tplPub.body?.data).slice(0, 200) })
    }
    const cNo = `AI_LIVE_CON_${stamp}`
    const contract = await admin.raw('POST', `/v1/employments/${empId}/contracts`, {
      contract_no: cNo, contract_type: 'FIXED_TERM', start_date: TD, end_date: '2027-12-14', probation_end_date: '2026-12-31',
      work_location: 'AI测试园区', signed_on: TD, status: 'DRAFT', terms_summary: 'AI全量测试合同条款', template_id: tplId ?? null, reason: 'AI全量测试创建合同',
    }, `con-c-${stamp}`)
    const contractId = contract.body?.data?.id
    rec('FIX-0130-CREATE', 'BUG-0130', '多角色管理员为员工创建合同 201 且返回 id（不再 404 却落库）', contract.status === 201 && contractId > 0, { status: contract.status, code: contract.body?.code, id: contractId, fields: contract.body?.data?.fields, data: JSON.stringify(contract.body?.data).slice(0, 300) })
    if (contractId) {
      const dbCon = sql(`SELECT CONCAT(contract_no,':',employment_id,':',status,':',version,':',COALESCE(template_id,'NULL')) FROM employment_contracts WHERE id=${Number(contractId)};`)
      rec('FIX-0130-DB1', 'BUG-0130', '合同 DB 单条落库且 template_id 实际保存', dbCon === `${cNo}:${empId}:DRAFT:1:${tplId ?? 'NULL'}`, { query: dbCon, count: sql(`SELECT COUNT(*) FROM employment_contracts WHERE contract_no='${cNo}';`) })
      const cList = await admin.get(`/v1/employments/contracts?as_of=${TD}&q=${encodeURIComponent(cNo)}`)
      rec('FIX-0130-LEDGER', 'BUG-0130', '管理员合同台账查询命中新建合同', cList.status === 200 && (cList.body?.data?.items ?? []).some((x) => x.id === contractId), { status: cList.status, total: cList.body?.data?.total, count: cList.body?.data?.items?.length })
      const cDetail = await admin.get(`/v1/employments/${empId}/contracts/${contractId}`)
      rec('FIX-0130-DETAIL', 'BUG-0130', '管理员合同详情 200 且合同编号一致', cDetail.status === 200 && cDetail.body?.data?.contract_no === cNo, { status: cDetail.status, contract_no: cDetail.body?.data?.contract_no, code: cDetail.body?.code })
      // negative dates
      const cBadDate = await admin.raw('POST', `/v1/employments/${empId}/contracts`, { contract_no: `AI_BAD_${stamp}`, contract_type: 'FIXED_TERM', start_date: '2027-01-01', end_date: '2026-01-01' }, `con-baddate-${stamp}`)
      const cBadProb = await admin.raw('POST', `/v1/employments/${empId}/contracts`, { contract_no: `AI_BADPROB_${stamp}`, contract_type: 'FIXED_TERM', start_date: '2026-01-01', end_date: '2027-01-01', probation_end_date: '2027-01-01' }, `con-badprob-${stamp}`)
      rec('CON-V1', '', '合同截止早于开始/试用期越界被 422 拒绝', cBadDate.status === 422 && cBadProb.status === 422, { badDate: cBadDate.status, badProb: cBadProb.status, fields: cBadDate.body?.data?.fields ?? cBadProb.body?.data?.fields })
      const cDup = await admin.raw('POST', `/v1/employments/${empId}/contracts`, { contract_no: cNo, contract_type: 'FIXED_TERM', start_date: TD }, `con-dup-${stamp}`)
      rec('CON-U1', '', '重复合同编号被拒绝（409/422）', [409, 422].includes(cDup.status), { status: cDup.status, code: cDup.body?.code, fields: cDup.body?.data?.fields })
      // amend, activate, terminate, restore/soft-delete
      const amend = await admin.raw('POST', `/v1/employment-contracts/${contractId}/amendments`, { effective_date: '2027-01-01', reason: 'AI全量测试合同修订', changes: { terms_summary: 'AI全量测试修订后条款', work_location: 'AI测试园区2期' } }, `con-amend-${stamp}`)
      rec('CON-A1', '', '合同修订追加修订记录', [200, 201].includes(amend.status), { status: amend.status, code: amend.body?.code, data: JSON.stringify(amend.body?.data).slice(0, 260), fields: amend.body?.data?.fields })
      const act = await admin.raw('POST', `/v1/employment-contracts/${contractId}/activate`, { effective_from: TD, reason: 'AI全量测试启用合同', agreed_salary_cents: 800000, agreed_currency: 'CNY' }, `con-act-${stamp}`)
      rec('CON-A2', '', '合同启用成功', [200, 201].includes(act.status), { status: act.status, code: act.body?.code, data: JSON.stringify(act.body?.data).slice(0, 260), db: sql(`SELECT status FROM employment_contracts WHERE id=${Number(contractId)};`) })
      const cExp = await admin.text(`/v1/employments/contracts/export?as_of=${TD}`)
      rec('FIX-0130-EXPORT', 'BUG-0130', '管理员合同导出 CSV 含员工与合同列', cExp.status === 200 && cExp.contentType.includes('text/csv') && cExp.text.includes(cNo) && cExp.text.includes(empNo), { status: cExp.status, contentType: cExp.contentType, len: cExp.text.length, preview: cExp.text.slice(0, 160) })
      const term = await admin.raw('POST', `/v1/employment-contracts/${contractId}/terminate`, { effective_date: '2027-01-02', reason: 'AI全量测试合同终止' }, `con-term-${stamp}`)
      rec('CON-A3', '', '合同终止成功', [200, 201].includes(term.status), { status: term.status, code: term.body?.code, db: sql(`SELECT CONCAT(status,':',COALESCE(terminated_on,'NULL')) FROM employment_contracts WHERE id=${Number(contractId)};`) })
      // HR contract read (BUG-0132 context) and manager denial
      const hrCon = await hr.get(`/v1/employments/${empId}/contracts/${contractId}`)
      const mgrCon = await manager.get(`/v1/employments/${empId}/contracts/${contractId}`)
      rec('CON-PERM', '', 'HR 可读合同详情、经理无合同权限 403', hrCon.status === 200 && mgrCon.status === 403, { hr: hrCon.status, mgr: mgrCon.status })
    }
    // ===== F. Lifecycle: renewal -> HR approve (BUG-0139), offboard -> HR approve, rehire -> HR approve =====
    const renew = await admin.raw('POST', '/v1/lifecycle/contract-renewals', { employment_id: empId, effective_date: '2027-01-01', effective_to: '2027-12-31', base_salary_minor: 850000, submit: true }, `renew-${stamp}`)
    const renewCase = renew.body?.data?.case_id
    rec('LC-RENEW-C1', '', '提交合同续签 Case（201）', renew.status === 201 && renewCase > 0, { status: renew.status, caseId: renewCase, app: renew.body?.data?.application_status, fields: renew.body?.data?.fields })
    if (renewCase) {
      const hrDec = await hr.raw('POST', `/v1/cases/${renewCase}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批合同续签' }, `renew-hr-${stamp}`)
      rec('FIX-0139-RENEW', 'BUG-0139', 'HR 审批合同续签 Case 不再 403（200 且 effect APPLIED）', hrDec.status === 200 && hrDec.body?.data?.effect_status === 'APPLIED', { status: hrDec.status, code: hrDec.body?.code, app: hrDec.body?.data?.application_status, effect: hrDec.body?.data?.effect_status, reason: hrDec.body?.data?.reason, fields: hrDec.body?.data?.fields })
    }
    const off = await admin.raw('POST', '/v1/lifecycle/offboardings', { employment_id: empId, last_working_date: '2027-02-28', termination_type: 'RESIGNATION', reason_code: 'PERSONAL', submit: true }, `off-${stamp}`)
    const offCase = off.body?.data?.case_id
    rec('LC-OFF-C1', '', '提交离职 Case（201）', off.status === 201 && offCase > 0, { status: off.status, caseId: offCase, fields: off.body?.data?.fields })
    if (offCase) {
      const offDec = await hr.raw('POST', `/v1/cases/${offCase}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批离职' }, `off-hr-${stamp}`)
      rec('LC-OFF-APP1', '', 'HR 审批离职 Case 且员工终止', offDec.status === 200 && offDec.body?.data?.effect_status === 'APPLIED', { status: offDec.status, effect: offDec.body?.data?.effect_status, db: sql(`SELECT CONCAT(status,':',COALESCE(termination_date,'NULL')) FROM employments WHERE id=${Number(empId)};`), effects: offDec.body?.data?.effects })
      const rehire = await admin.raw('POST', '/v1/lifecycle/rehires', {
        person_id: Number(row?.person_id ?? sql(`SELECT person_id FROM employments WHERE id=${Number(empId)};`)),
        previous_employment_id: empId, employee_no: `AI_REHIRE_${stamp}`, org_unit_id: 3, hire_date: '2027-03-01', employment_type: 'FULL_TIME', seniority_rule: 'PRESERVE_ORIGINAL',
        terms: { work_location: 'AI测试园区', work_schedule: 'STANDARD', base_salary_minor: 850000, salary_currency: 'CNY', effective_from: '2027-03-01' }, submit: true,
      }, `rehire-${stamp}`)
      const rehireCase = rehire.body?.data?.case_id
      rec('LC-REHIRE-C1', '', '提交再入职 Case（201）', rehire.status === 201 && rehireCase > 0, { status: rehire.status, caseId: rehireCase, fields: rehire.body?.data?.fields, reason: rehire.body?.data?.reason })
      if (rehireCase) {
        const reDec = await hr.raw('POST', `/v1/cases/${rehireCase}/decisions`, { action: 'APPROVE', comment: 'AI全量测试HR审批再入职' }, `rehire-hr-${stamp}`)
        rec('FIX-0139-REHIRE', 'BUG-0139', 'HR 审批再入职 Case 不再 403（200 且 effect APPLIED）', reDec.status === 200 && reDec.body?.data?.effect_status === 'APPLIED', { status: reDec.status, code: reDec.body?.code, effect: reDec.body?.data?.effect_status, reason: reDec.body?.data?.reason })
        const reList = await admin.get(`/v1/employees?q=${encodeURIComponent('AI_REHIRE_' + stamp)}&as_of=2027-03-01`)
        rec('LC-REHIRE-EMP', '', '再入职生成新员工记录', reList.status === 200 && (reList.body?.data?.total ?? 0) >= 1, { status: reList.status, total: reList.body?.data?.total, item: (reList.body?.data?.items ?? [])[0] })
      }
    }
    // Secondment
    const sec = await admin.raw('POST', '/v1/lifecycle/secondments', { employment_id: 4, host_org_unit_id: 4, effective_from: '2027-01-01', effective_to: '2027-02-28', reason: 'AI全量测试借调安排' }, `sec-${stamp}`)
    rec('LC-SECOND-C1', '', '创建借调并行指派（201）', sec.status === 201, { status: sec.status, code: sec.body?.code, id: sec.body?.data?.assignment_id, fields: sec.body?.data?.fields, data: JSON.stringify(sec.body?.data).slice(0, 240) })
    // secondment manager conflict: employee 4 has wrong manager -> use demo.manager managed employee? test negative only if 409
    const secList = await admin.get('/v1/lifecycle/secondments')
    rec('LC-SECOND-R1', '', '借调列表可读且含新记录', secList.status === 200 && (secList.body?.data?.items?.length ?? 0) >= 1, { status: secList.status, total: secList.body?.data?.total })
  }
}

// =========================================================================
// G. System settings / dictionaries / parameters / feature flags / audit
// =========================================================================
const prof = await admin.get('/v1/system/company-profile')
rec('SYS-PROFILE-R', '', '公司资料可读（数据库真实值）', prof.status === 200 && prof.body?.data?.timezone === 'Asia/Shanghai', { status: prof.status, name: prof.body?.data?.name, timezone: prof.body?.data?.timezone, currency: prof.body?.data?.currency_code })
const profSaveSame = await admin.raw('PATCH', '/v1/system/company-profile', { name: prof.body?.data?.name ?? 'Test', country_code: prof.body?.data?.country_code ?? 'CN', timezone: prof.body?.data?.timezone ?? 'Asia/Shanghai', currency_code: prof.body?.data?.currency_code ?? 'CNY' }, `prof-same-${stamp}`)
rec('SYS-PROFILE-SAVE', '', '公司资料原值保存成功（不改变现有配置）', profSaveSame.status === 200, { status: profSaveSame.status, code: profSaveSame.body?.code, data: JSON.stringify(profSaveSame.body?.data).slice(0, 240), fields: profSaveSame.body?.data?.fields })
const dict = await admin.raw('POST', '/v1/system/dictionaries', { type: `AI_LIVE_${stamp}`, code: 'ITEM_ONE', label: 'AI测试字典项', sort_order: 1, active: true }, `dict-c-${stamp}`)
const dictId = dict.body?.data?.id
rec('SYS-DICT-C1', '', '创建字典项（201）', dict.status === 201 && dictId > 0, { status: dict.status, id: dictId, fields: dict.body?.data?.fields, data: JSON.stringify(dict.body?.data).slice(0, 220) })
const dictDup = await admin.raw('POST', '/v1/system/dictionaries', { type: `AI_LIVE_${stamp}`, code: 'ITEM_ONE', label: '重复项', sort_order: 2, active: true }, `dict-dup-${stamp}`)
rec('SYS-DICT-U1', '', '重复字典项被拒绝（409/422）', [409, 422].includes(dictDup.status), { status: dictDup.status, code: dictDup.body?.code, reason: dictDup.body?.data?.reason })
if (dictId) {
  const dictUpd = await admin.raw('PATCH', `/v1/system/dictionaries/${dictId}`, { label: 'AI测试字典项_已编辑', active: false }, `dict-u-${stamp}`)
  rec('SYS-DICT-U2', '', '字典项编辑并停用成功', dictUpd.status === 200, { status: dictUpd.status, db: sql(`SELECT CONCAT(label,':',active) FROM system_dictionaries WHERE id=${Number(dictId)};`) })
  const dictList = await admin.get(`/v1/system/dictionaries?type=AI_LIVE_${stamp}`)
  rec('SYS-DICT-R1', '', '字典项按类型查询命中', dictList.status === 200 && (dictList.body?.data?.items ?? []).some((x) => x.id === dictId), { status: dictList.status, total: dictList.body?.data?.total })
}
// Parameters: non-sensitive + sensitive masked
const pKey = `ai.live.${stamp.toLowerCase()}.param`
const pSet = await admin.raw('PUT', '/v1/system/parameters', { key: pKey, scope: 'COMPANY', value: 'AI_LIVE_PARAM_VALUE', sensitive: false }, `param-s-${stamp}`)
rec('SYS-PARAM-S1', '', '写入非敏感系统参数成功', pSet.status === 200, { status: pSet.status, code: pSet.body?.code, data: JSON.stringify(pSet.body?.data).slice(0, 220), fields: pSet.body?.data?.fields })
const pSensKey = `ai.live.${stamp.toLowerCase()}.secret`
const pSens = await admin.raw('PUT', '/v1/system/parameters', { key: pSensKey, scope: 'COMPANY', value: 'AI_LIVE_SECRET_SHOULD_NOT_LEAK', sensitive: true }, `param-sec-${stamp}`)
const pSensText = JSON.stringify(pSens.body ?? {})
rec('SYS-PARAM-S2', '', '写入敏感系统参数响应脱敏', pSens.status === 200 && !pSensText.includes('AI_LIVE_SECRET_SHOULD_NOT_LEAK'), { status: pSens.status, leaked: pSensText.includes('AI_LIVE_SECRET_SHOULD_NOT_LEAK'), data: pSensText.slice(0, 260) })
const pList = await admin.get('/v1/system/parameters')
rec('SYS-PARAM-R1', '', '系统参数列表可读且敏感值不回显', pList.status === 200 && !JSON.stringify(pList.body ?? {}).includes('AI_LIVE_SECRET_SHOULD_NOT_LEAK'), { status: pList.status, count: (pList.body?.data?.items ?? []).length, leaked: JSON.stringify(pList.body ?? {}).includes('AI_LIVE_SECRET_SHOULD_NOT_LEAK') })
for (const [id, body] of [
  ['SYS-PARAM-V1', { key: 'ai.live.bad', values: { a: 1 }, scope: 'COMPANY' }],
  ['SYS-PARAM-V2', { key: 'ai.live.bad', value: 1, predicate: 'x=1', scope: 'COMPANY' }],
  ['SYS-PARAM-V3', { key: 'ai.live.bad', scope: 'NOT_A_SCOPE', value: 1 }],
]) {
  const r = await admin.raw('PUT', '/v1/system/parameters', body, `${id}-${stamp}`)
  rec(id, '', '非法系统参数形状被 422 拒绝', r.status === 422, { status: r.status, code: r.body?.code, fields: r.body?.data?.fields, reason: r.body?.data?.reason })
}
// Feature flags real toggle, audit actor + request id, restore
const ffGet = await admin.get('/v1/platform/features')
const beforeFlag = (ffGet.body?.data?.items ?? []).find((x) => x.flag === 'export_enabled')?.enabled ?? false
const ffOn = await admin.raw('PUT', '/v1/platform/features/export_enabled', { enabled: !beforeFlag, reason: 'AI全量测试功能开关切换验证' }, undefined)
const ffOff = await admin.raw('PUT', '/v1/platform/features/export_enabled', { enabled: beforeFlag, reason: 'AI全量测试功能开关恢复原值' }, undefined)
rec('FF-TOGGLE-RESTORE', '', '功能开关真实切换并恢复原值', ffOn.status === 200 && ffOn.body?.data?.enabled === !beforeFlag && ffOff.status === 200 && ffOff.body?.data?.enabled === beforeFlag, { beforeFlag, on: ffOn.status, off: ffOff.status, onReqId: ffOn.reqId, offReqId: ffOff.reqId })
const ffAuditRows = sql(`SELECT CONCAT(id,':',actor_user_id,':',actor_type,':',action,':',request_id) FROM audit_events WHERE request_id IN ('${String(ffOn.reqId).replace(/'/g, '')}','${String(ffOff.reqId).replace(/'/g, '')}') ORDER BY id;`)
rec('FIX-0137-FF-AUDIT', 'BUG-0137', '功能开关审计 actor_user_id=1/actor_type=USER/request_id 一致', ffAuditRows.includes(':1:USER:feature_flag.changed:') && (ffAuditRows.includes(ffOn.reqId) || ffAuditRows.includes(ffOff.reqId)), { rows: ffAuditRows.split('\n') })
// System parameter audit actor
const paramReqId = pSet.reqId
const paramAuditRows = sql(`SELECT CONCAT(id,':',actor_user_id,':',actor_type,':',action,':',request_id) FROM audit_events WHERE request_id='${String(paramReqId).replace(/'/g, '')}' ORDER BY id;`)
rec('FIX-0137-PARAM-AUDIT', 'BUG-0137', '系统参数审计 actor_user_id=1/actor_type=USER/request_id 一致', paramAuditRows.includes(':1:USER:'), { rows: paramAuditRows.split('\n'), reqId: paramReqId })
// Read actual audit events API vs auth_events
const auditApi = await admin.get('/v1/audit/events?page=1&page_size=10')
rec('AUDIT-R1', '', '/v1/audit/events 可读（返回 IAM 安全事件列表）', auditApi.status === 200, { status: auditApi.status, total: auditApi.body?.data?.total, sample: JSON.stringify((auditApi.body?.data?.items ?? [])[0] ?? null).slice(0, 260) })
const auditExp = await admin.raw('POST', '/v1/audit/events/export', { format: 'csv', fields: ['occurred_at', 'event_type', 'result'], filters: {} }, `audit-e-${stamp}`)
rec('AUDIT-E1', '', '审计导出接口带合法 fields 返回成功/文件任务', [200, 201, 202].includes(auditExp.status), { status: auditExp.status, code: auditExp.body?.code, data: JSON.stringify(auditExp.body?.data).slice(0, 260) })
// HTTP request log carries user_id
const logLine = (() => { try { return execFileSync('docker', ['exec', 'factoryhr-php-app-1', 'sh', '-c', `grep -F '${String(paramReqId).replace(/"/g, '')}' /var/www/html/backend/storage/logs/laravel.log | tail -1`], { encoding: 'utf8' }).trim() } catch { return '' } })()
rec('FIX-0137-HTTP-LOG', 'BUG-0137', '后端 http.request 日志包含 request_id 且 user_id=1', logLine.includes(paramReqId) && logLine.includes('"user_id":1'), { log: logLine.slice(0, 400) })

// =========================================================================
// H. Permission negative / data scope / role denial on freshly created entities
// =========================================================================
{
  const created = JSON.parse(fs.readFileSync(path.join(OUT, 'live-created-1.json'), 'utf8'))
  // employee role prohibited from employees/users/roles/audit
  const probes = {}
  for (const [k, u] of Object.entries({ employees: '/v1/employees?as_of=2026-12-15', empDetail: `/v1/employees/${created.empId}`, users: '/v1/users', roles: '/v1/roles', contracts: `/v1/employments/${created.empId}/contracts`, audit: '/v1/audit/events' })) {
    const r = await employee.get(u); probes[k] = r.status
  }
  rec('PERM-EMPLOYEE-DENY', '', '无角色账号访问员工/用户/角色/合同/审计均 403', Object.values(probes).every((s) => s === 403), probes)
  // manager list only contains managed employees; out-of-scope detail 404
  const mgrEmp = await manager.get('/v1/employees?as_of=2026-12-15&page_size=100')
  const mgrIds = (mgrEmp.body?.data?.items ?? []).map((x) => x.employment_id ?? x.id)
  rec('PERM-MANAGER-SCOPE', '', '经理员工列表仅包含下属范围（不包含新员工）', mgrEmp.status === 200 && !mgrIds.includes(created.empId), { status: mgrEmp.status, total: mgrEmp.body?.data?.total, ids: mgrIds })
  // HR cannot manage users/roles (403)
  const hrUsers = await hr.raw('POST', '/v1/users', { username: `hr_cannot_${stamp}`, password: userPass }, `hr-user-deny-${stamp}`)
  const hrRoles = await hr.raw('POST', '/v1/roles', { code: `HR_CANNOT_${stamp}`, name: '越权角色', purpose: 'AI全量测试越权角色用途' }, `hr-role-deny-${stamp}`)
  rec('PERM-HR-DENY', '', 'HR 管理员创建用户/角色被 403 拒绝', hrUsers.status === 403 && hrRoles.status === 403, { users: hrUsers.status, roles: hrRoles.status })
  // Stale version conflict on role auth save (fetch AUDITOR auth & modify with stale expected)
  const ra = await admin.get('/v1/roles/AUDITOR/authorization')
  if (ra.status === 200) {
    const d = ra.body.data
    const payload = {
      expected_version: 99999, catalog_version: d.catalog_version ?? 2,
      pages: d.page_codes ?? [], capabilities: d.grants ?? [], ui_permissions: d.ui_permissions ?? [], reason: 'AI全量测试陈旧版本冲突',
    }
    const stale = await admin.raw('PUT', '/v1/roles/AUDITOR/authorization', payload, `auth-stale-${stamp}`)
    rec('IAM-ROLE-AUTH-STALE', '', '角色授权陈旧版本被 409 拒绝', stale.status === 409, { status: stale.status, code: stale.body?.code, reason: stale.body?.data?.reason, fields: stale.body?.data?.fields })
  }
}

// Close sessions
for (const s of [admin, hr, manager, employee]) await s.ctx.close()
await browser.close()

const summary = {
  generatedAt: new Date().toISOString(), base: BASE, stamp, total: results.length,
  pass: results.filter((r) => r.status === 'PASS').length,
  fail: results.filter((r) => r.status === 'FAIL').length,
  results,
}
fs.writeFileSync(path.join(OUT, 'batch2-org-people-iam-contracts.json'), JSON.stringify(summary, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${summary.pass} fail=${summary.fail}`)
for (const f of fails) console.log('FAILED:', f.id, f.bug ?? '', f.name, JSON.stringify(f.detail).slice(0, 900))
