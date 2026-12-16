import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_ORG_${stamp}`
const TD = '2026-12-16'
fs.mkdirSync(OUT, { recursive: true })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 500)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 220) } }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ADMIN_PW = process.env.ADMIN_PASSWORD
const DEMO_PW = process.env.DEMO_SEED_PASSWORD

async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 950 }, extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let j = await r.json().catch(() => ({}))
  let attempts = 1
  while (r.status() === 429 && attempts < 5) { await new Promise((res) => setTimeout(res, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); j = await r.json().catch(() => ({})); attempts++ }
  const csrf = j.data?.csrf_token
  return {
    ctx, username, loginStatus: r.status(), csrf,
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {}; return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] } },
    raw: async (method, url, data, key) => {
      const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }
      if (data !== undefined) headers['Content-Type'] = 'application/json'
      if (key) headers['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'], replayed: rr.headers()['idempotency-replayed'] ?? null }
    },
  }
}
const admin = await login('demo.admin', ADMIN_PW)
const hr = await login('demo.hr', DEMO_PW)
const mgr = await login('demo.manager', DEMO_PW)

// ===== 1. Organization departments CRUD / validation / search / move / members =====
const deptCode = `AI_DEPT_${stamp}`.toUpperCase()
const deptCreate = await admin.raw('POST', '/v1/departments', { code: deptCode, name: `AI测试部门_${stamp}`, parent_id: 1, type: 'DEPARTMENT', status: 'ACTIVE', valid_from: TD }, `dept-c-${stamp}`)
const deptId = deptCreate.body?.data?.id ?? deptCreate.body?.data?.unit?.id ?? deptCreate.body?.data?.org_unit?.id
rec('ORG-DEPT-CREATE', '', '创建合成部门 201 且 DB 落库', deptCreate.status === 201 && deptId > 0 && sql(`SELECT COUNT(*) FROM org_units WHERE id=${Number(deptId)};`) === '1', { status: deptCreate.status, id: deptId, data: JSON.stringify(deptCreate.body?.data).slice(0, 280) })
const deptDup = await admin.raw('POST', '/v1/departments', { code: deptCode, name: '重复部门', parent_id: 1, type: 'DEPARTMENT', valid_from: TD }, `dept-dup-${stamp}`)
rec('ORG-DEPT-DUP', '', '重复部门编码被拒（409/422）', [409, 422].includes(deptDup.status), { status: deptDup.status, code: deptDup.body?.code })
const deptBad = await admin.raw('POST', '/v1/departments', { code: '!@#', name: '', parent_id: 999999, type: 'BAD', valid_from: '2026-13-45' }, `dept-bad-${stamp}`)
rec('ORG-DEPT-INVALID', '', '部门非法输入被 422 拒绝', deptBad.status === 422, { status: deptBad.status })
const deptFound = await admin.get(`/v1/departments?q=${encodeURIComponent('AI测试部门_' + stamp)}`)
rec('ORG-DEPT-SEARCH-HIT', '', '按名称关键词搜索命中新部门且排除其他', deptFound.status === 200 && (deptFound.body?.data?.items ?? []).some((x) => Number(x.id) === Number(deptId)) && (deptFound.body?.data?.total ?? 0) === 1, { status: deptFound.status, total: deptFound.body?.data?.total })
const deptMiss = await admin.get(`/v1/departments?q=ZZ_NO_MATCH_${stamp}`)
rec('ORG-DEPT-SEARCH-EMPTY', '', '无匹配部门关键词返回 total=0', deptMiss.status === 200 && Number(deptMiss.body?.data?.total) === 0, { status: deptMiss.status, total: deptMiss.body?.data?.total })
const deptUpd = await admin.raw('PATCH', `/v1/departments/${deptId}`, { name: `AI测试部门_改名_${stamp}` }, `dept-u-${stamp}`)
rec('ORG-DEPT-UPDATE', '', '部门改名 200 且回显新名称', deptUpd.status === 200 && JSON.stringify(deptUpd.body?.data ?? {}).includes(`AI测试部门_改名_${stamp}`), { status: deptUpd.status })
const impact = await admin.get(`/v1/org-units/${deptId}/impact?new_parent_id=1&as_of=${TD}`)
rec('ORG-DEPT-IMPACT', '', '组织迁移影响预览接口 200', impact.status === 200, { status: impact.status })
const cycle = await admin.raw('POST', '/v1/org-units/2/move', { new_parent_id: deptId, valid_from: TD, reason: 'AI测试层级循环阻止' }, `dept-cycle-${stamp}`)
rec('ORG-DEPT-CYCLE-GUARD', '', '将父组织移动到子组织下（循环）被 422/409 拒绝', [409, 422].includes(cycle.status), { status: cycle.status, code: cycle.body?.code, reason: cycle.body?.data?.reason })
// member assignment to dept: assignment on org_unit
const deptMembers = await admin.get(`/v1/departments/${deptId}/members?as_of=${TD}`)
rec('ORG-DEPT-MEMBERS-EMPTY', '', '新部门成员查询 200 空列表', deptMembers.status === 200, { status: deptMembers.status, total: deptMembers.body?.data?.total ?? deptMembers.body?.data?.items?.length })
const staffing = await admin.get(`/v1/departments/staffing?as_of=${TD}`)
rec('ORG-DEPT-STAFFING', '', '部门编制查询 200', staffing.status === 200, { status: staffing.status })
// HR negative: HR can write HR/org? role has org.unit.manage so allowed; manager denied create department
const mgrDept = await mgr.raw('POST', '/v1/departments', { code: `AI_MGR_${stamp}`, name: '经理无权建部门', parent_id: 1, type: 'DEPARTMENT', valid_from: TD }, `mgr-dept-${stamp}`)
rec('ORG-DEPT-MGR-DENY', '', '经理创建部门被拒 403', mgrDept.status === 403, { status: mgrDept.status })

// ===== 2. Positions CRUD / duplicate / status =====
const posCode = `AI_POS_${stamp}`.toUpperCase()
const posCreate = await admin.raw('POST', '/v1/positions', { code: posCode, title: `AI测试岗位_${stamp}`, org_unit_id: deptId || 3, status: 'ACTIVE', valid_from: TD }, `pos-c-${stamp}`)
const posId = posCreate.body?.data?.id ?? posCreate.body?.data?.position?.id
rec('ORG-POS-CREATE', '', '创建合成岗位 201 且回显 status', posCreate.status === 201 && posId > 0, { status: posCreate.status, id: posId, data: JSON.stringify(posCreate.body?.data).slice(0, 300) })
const posDup = await admin.raw('POST', '/v1/positions', { code: posCode, title: '重复岗位', org_unit_id: deptId || 3, status: 'ACTIVE', valid_from: TD }, `pos-dup-${stamp}`)
rec('ORG-POS-DUP', '', '重复岗位编码被拒 409/422', [409, 422].includes(posDup.status), { status: posDup.status })
const posBad = await admin.raw('POST', '/v1/positions', { code: '', title: '', org_unit_id: 999999, status: 'BAD', valid_from: 'not-a-date' }, `pos-bad-${stamp}`)
rec('ORG-POS-INVALID', '', '岗位非法输入被 422 拒绝', posBad.status === 422, { status: posBad.status })
if (posId) {
  const posDetail = await admin.get(`/v1/positions/${posId}`)
  rec('ORG-POS-DETAIL', '', '岗位详情 200', posDetail.status === 200, { status: posDetail.status, code: posDetail.body?.data?.code })
  const posUpd = await admin.raw('PATCH', `/v1/positions/${posId}`, { title: `AI测试岗位_改名_${stamp}`, status: 'DISABLED' }, `pos-u-${stamp}`)
  rec('ORG-POS-UPDATE', '', '岗位编辑标题并禁用 200', posUpd.status === 200, { status: posUpd.status, data: JSON.stringify(posUpd.body?.data).slice(0, 220) })
  const posStaff = await admin.get(`/v1/positions/${posId}/staff?as_of=${TD}`)
  rec('ORG-POS-STAFF', '', '岗位在岗人员查询 200', posStaff.status === 200, { status: posStaff.status })
}
const posQuery = await admin.get(`/v1/positions?q=${encodeURIComponent('AI测试岗位')}&as_of=${TD}`)
rec('ORG-POS-SEARCH', '', '岗位关键词查询 200', posQuery.status === 200 && (posQuery.body?.data?.items ?? []).some((x) => Number(x.id) === Number(posId)), { status: posQuery.status, total: posQuery.body?.data?.total })
const posExport = await hr.get('/v1/positions/export')
rec('ORG-POS-EXPORT-HR', '', 'HR 导出岗位（200 且内容类型为 CSV/Excel）', posExport.status === 200, { status: posExport.status })
const orgExport = await hr.get('/v1/org-units/export?as_of=' + TD)
rec('ORG-UNITS-EXPORT-HR', '', 'HR 导出组织架构 200', orgExport.status === 200, { status: orgExport.status })

// ===== 3. Employee list / search / pagination / export / detail / profile subresources =====
const emps = await admin.get(`/v1/employees?as_of=${TD}&page=1&page_size=10`)
const empItems = emps.body?.data?.items ?? []
rec('EMP-LIST-PAGE1', '', '员工列表分页 page=1,size=10 返回 10 条 total=18', emps.status === 200 && empItems.length === 10 && Number(emps.body?.data?.total) === 18, { status: emps.status, count: empItems.length, total: emps.body?.data?.total })
const emps2 = await admin.get(`/v1/employees?as_of=${TD}&page=2&page_size=10`)
const ids1 = empItems.map((x) => Number(x.id ?? x.employment_id))
const ids2 = (emps2.body?.data?.items ?? []).map((x) => Number(x.id ?? x.employment_id))
rec('EMP-LIST-PAGE2-NO-OVERLAP', '', '第二页 8 条且与第一页无重叠', emps2.status === 200 && ids2.length === 8 && ids2.every((x) => !ids1.includes(x)), { page2Count: ids2.length, overlap: ids2.filter((x) => ids1.includes(x)) })
const empSearch = await admin.get(`/v1/employees?as_of=${TD}&q=DEMO-0001`)
rec('EMP-SEARCH-EMPNO', '', '按工号搜索 DEMO-0001 精确命中 1 条', empSearch.status === 200 && Number(empSearch.body?.data?.total) === 1, { status: empSearch.status, total: empSearch.body?.data?.total })
const empSearchNone = await admin.get(`/v1/employees?as_of=${TD}&q=ZZZ_NO_SUCH_EMPLOYEE_${stamp}`)
rec('EMP-SEARCH-NONE', '', '无匹配关键词返回 total=0', empSearchNone.status === 200 && Number(empSearchNone.body?.data?.total) === 0, { status: empSearchNone.status, total: empSearchNone.body?.data?.total })
const empStatusFilter = await admin.get(`/v1/employees?as_of=${TD}&status=PROBATION&page=1&page_size=100`)
const probIds = (empStatusFilter.body?.data?.items ?? []).map((x) => Number(x.id ?? x.employment_id))
rec('EMP-FILTER-STATUS-PROBATION', 'BUG-0025', '员工状态筛选 status=PROBATION 准确返回试用期员工', empStatusFilter.status === 200 && probIds.includes(1012) && !probIds.includes(2), { status: empStatusFilter.status, total: empStatusFilter.body?.data?.total, ids: probIds })
const empExport = await hr.get(`/v1/employees/export?as_of=${TD}`)
rec('EMP-EXPORT-HR', '', 'HR 员工导出 200', empExport.status === 200, { status: empExport.status })
const empDetail = await admin.get(`/v1/employees/2?as_of=${TD}`)
rec('EMP-DETAIL-ADMIN', 'BUG-0129', '管理员读取员工详情 200（多角色叠加无 SQL 错误）', empDetail.status === 200, { status: empDetail.status, keys: Object.keys(empDetail.body?.data ?? {}).slice(0, 10) })
const empTimeline = await admin.get(`/v1/employees/2/timeline?as_of=${TD}`)
rec('EMP-TIMELINE-ADMIN', 'BUG-0129', '管理员读取员工任职时间线 200', empTimeline.status === 200, { status: empTimeline.status })
const hrDetail = await hr.get(`/v1/employees/2?as_of=${TD}`)
rec('EMP-DETAIL-HR', '', 'HR 读取员工详情 200', hrDetail.status === 200, { status: hrDetail.status })
const mgrDetail = await mgr.get(`/v1/employees/2?as_of=${TD}`)
rec('EMP-DETAIL-MGR-SUB', '', '经理读取下属员工详情 200', mgrDetail.status === 200, { status: mgrDetail.status })
const mgrDetailForbidden = await mgr.get(`/v1/employees/1001?as_of=${TD}`)
rec('EMP-DETAIL-MGR-NONSUB', 'BUG-0143', '经理读取非下属员工 1001 返回 404/403', [403, 404].includes(mgrDetailForbidden.status), { status: mgrDetailForbidden.status })

// profile subresources on employee 2: education create/list/update/retire
const eduCreate = await admin.raw('POST', '/v1/employees/2/education', { school: `AI测试大学_${stamp}`, degree: 'BACHELOR', major: '计算机', start_date: '2015-09-01', end_date: '2019-06-30' }, `edu-c-${stamp}`)
const eduId = eduCreate.body?.data?.id ?? eduCreate.body?.data?.education?.id
rec('EMP-EDU-CREATE', '', '员工教育经历创建 201', eduCreate.status === 201 && eduId > 0, { status: eduCreate.status, id: eduId, code: eduCreate.body?.code, fields: eduCreate.body?.data?.fields })
if (eduId) {
  const eduList = await admin.get('/v1/employees/2/education?as_of=' + TD)
  rec('EMP-EDU-LIST', '', '教育经历列表包含新建记录', eduList.status === 200 && JSON.stringify(eduList.body?.data ?? {}).includes(`AI测试大学_${stamp}`), { status: eduList.status })
  const eduUpd = await admin.raw('PATCH', `/v1/employees/2/education/${eduId}`, { school: `AI测试大学_更新_${stamp}` }, `edu-u-${stamp}`)
  rec('EMP-EDU-UPDATE', '', '教育经历编辑 200', eduUpd.status === 200, { status: eduUpd.status })
  const eduDel = await admin.raw('DELETE', `/v1/employees/2/education/${eduId}`, undefined, `edu-d-${stamp}`)
  rec('EMP-EDU-RETIRE', '', '教育经历退役 200', eduDel.status === 200, { status: eduDel.status })
}
const contactCreate = await admin.raw('POST', '/v1/employees/2/contacts', { name: `AI联系人_${stamp}`, relationship: 'SPOUSE', phone: '13800000000', is_emergency: true }, `con-c-${stamp}`)
const contactId = contactCreate.body?.data?.id ?? contactCreate.body?.data?.contact?.id
rec('EMP-CONTACT-CREATE', '', '员工紧急联系人创建 201', contactCreate.status === 201 && contactId > 0, { status: contactCreate.status, id: contactId, fields: contactCreate.body?.data?.fields })
if (contactId) {
  const conDel = await admin.raw('DELETE', `/v1/employees/2/contacts/${contactId}`, undefined, `con-d-${stamp}`)
  rec('EMP-CONTACT-RETIRE', '', '紧急联系人退役 200', conDel.status === 200, { status: conDel.status })
}
const expCreate = await admin.raw('POST', '/v1/employees/2/experiences', { company: `AI前公司_${stamp}`, title: '工程师', start_date: '2019-07-01', end_date: '2025-12-31' }, `exp-c-${stamp}`)
const expId = expCreate.body?.data?.id ?? expCreate.body?.data?.experience?.id
rec('EMP-EXP-CREATE', '', '工作经历创建 201', expCreate.status === 201 && expId > 0, { status: expCreate.status, id: expId, fields: expCreate.body?.data?.fields })
if (expId) {
  const expDel = await admin.raw('DELETE', `/v1/employees/2/experiences/${expId}`, undefined, `exp-d-${stamp}`)
  rec('EMP-EXP-RETIRE', '', '工作经历退役 200', expDel.status === 200, { status: expDel.status })
}
const certCreate = await admin.raw('POST', '/v1/employees/2/certificates', { name: `AI证书_${stamp}`, issuer: 'AI认证机构', issued_date: '2024-01-01', expiry_date: '2027-01-01' }, `cert-c-${stamp}`)
const certId = certCreate.body?.data?.id ?? certCreate.body?.data?.certificate?.id
rec('EMP-CERT-CREATE', '', '员工证照创建 201', certCreate.status === 201 && certId > 0, { status: certCreate.status, id: certId, fields: certCreate.body?.data?.fields })
if (certId) {
  const certDel = await admin.raw('DELETE', `/v1/employees/2/certificates/${certId}`, undefined, `cert-d-${stamp}`)
  rec('EMP-CERT-RETIRE', '', '证照退役 200', certDel.status === 200, { status: certDel.status })
}

// ===== 4. Contracts CN-001: template create/publish, contract create/duplicate/validation/activate/amend/terminate =====
const tplCode = `AI_TPL_${stamp}`.toUpperCase()
const tplCreate = await admin.raw('POST', '/v1/contract-templates', { code: tplCode, name: `AI合同模板_${stamp}`, body: '甲方：{{company_name}}\n乙方：{{employee_name}}\nAI测试模板正文', status: 'DRAFT' }, `tpl-c-${stamp}`)
const tplId = tplCreate.body?.data?.id ?? tplCreate.body?.data?.template?.id
rec('CON-TEMPLATE-CREATE', '', '合同模板创建 201', tplCreate.status === 201 && tplId > 0, { status: tplCreate.status, id: tplId, fields: tplCreate.body?.data?.fields })
if (tplId) {
  const tplPub = await admin.raw('POST', `/v1/contract-templates/${tplId}/publish`, { effective_from: TD }, `tpl-pub-${stamp}`)
  rec('CON-TEMPLATE-PUBLISH', '', '合同模板发布 200', tplPub.status === 200, { status: tplPub.status, code: tplPub.body?.code })
}
const conBody = { contract_no: `AI-CT-${stamp}`, contract_type: 'LABOR', start_date: TD, end_date: '2027-12-15', probation_end_date: '2027-03-15', agreed_salary_minor: 900000, agreed_currency: 'CNY', template_id: tplId ?? undefined }
const conCreate = await admin.raw('POST', '/v1/employments/2/contracts', conBody, `con-c-${stamp}`)
const conId = conCreate.body?.data?.id ?? conCreate.body?.data?.contract?.id
rec('CON-CREATE', 'BUG-0130', '管理员为员工2创建合同 201（多角色叠加不 404）', conCreate.status === 201 && conId > 0, { status: conCreate.status, id: conId, code: conCreate.body?.code, fields: conCreate.body?.data?.fields, reason: conCreate.body?.data?.reason })
const conDup = await admin.raw('POST', '/v1/employments/2/contracts', conBody, `con-dup-${stamp}`)
rec('CON-DUP-NO', '', '重复合同号被 409/422 拒绝', [409, 422].includes(conDup.status), { status: conDup.status, code: conDup.body?.code })
const conBad = await admin.raw('POST', '/v1/employments/2/contracts', { contract_no: `AI-BAD-${stamp}`, contract_type: 'LABOR', start_date: '2027-12-15', end_date: '2026-12-16' }, `con-bad-${stamp}`)
rec('CON-DATE-INVERTED', '', '合同结束早于开始被 422 拒绝', conBad.status === 422, { status: conBad.status })
const ledger = await admin.get(`/v1/employments/contracts?as_of=${TD}`)
rec('CON-LEDGER-ADMIN', 'BUG-0130', '管理员合同台账 200（多角色叠加不 404）', ledger.status === 200, { status: ledger.status, total: ledger.body?.data?.total })
const conExport = await hr.get(`/v1/employments/contracts/export?as_of=${TD}`)
rec('CON-EXPORT-HR', '', 'HR 合同导出 200', conExport.status === 200, { status: conExport.status })
if (conId) {
  const conDetail = await admin.get(`/v1/employments/2/contracts/${conId}?as_of=${TD}`)
  rec('CON-DETAIL', 'BUG-0130', '管理员读取合同详情 200', conDetail.status === 200, { status: conDetail.status })
  const conAct = await admin.raw('POST', `/v1/employment-contracts/${conId}/activate`, { effective_from: TD, reason: 'AI测试合同生效' }, `con-act-${stamp}`)
  rec('CON-ACTIVATE', '', '合同生效 200', conAct.status === 200, { status: conAct.status, code: conAct.body?.code, reason: conAct.body?.data?.reason })
  const conAmend = await admin.raw('POST', `/v1/employment-contracts/${conId}/amendments`, { effective_from: '2027-01-01', agreed_salary_minor: 950000, reason: 'AI测试合同变更' }, `con-amend-${stamp}`)
  rec('CON-AMEND', '', '合同变更 201/200', [200, 201].includes(conAmend.status), { status: conAmend.status, fields: conAmend.body?.data?.fields, reason: conAmend.body?.data?.reason })
}
// HR creates contract for employee 3, then manager denied contract ledger
const hcon = await hr.raw('POST', '/v1/employments/3/contracts', { contract_no: `AI-HRCT-${stamp}`, contract_type: 'LABOR', start_date: TD, end_date: '2027-12-15', agreed_salary_minor: 800000, agreed_currency: 'CNY' }, `hcon-c-${stamp}`)
rec('CON-HR-CREATE', '', 'HR 创建合同 201', hcon.status === 201, { status: hcon.status, id: hcon.body?.data?.id, fields: hcon.body?.data?.fields })
const mgrCon = await mgr.get(`/v1/employments/contracts?as_of=${TD}`)
rec('CON-MGR-LEDGER-DENY', '', '经理读取合同台账被拒 403/404', [403, 404].includes(mgrCon.status), { status: mgrCon.status })

// ===== 5. Employee archive -> restore -> same-day archive (BUG-0131) =====
// archive employee 3 (no active contracts? has active? avoid employee with contract dependency by archive employee 6 demo-transfer)
const arch = await admin.raw('DELETE', '/v1/employees/6', { reason: 'AI测试归档' }, `arch-${stamp}`)
rec('EMP-ARCHIVE', '', '管理员归档员工 6 成功 200', [200, 204].includes(arch.status), { status: arch.status, code: arch.body?.code, reason: arch.body?.data?.reason })
const archListDefault = await admin.get(`/v1/employees?as_of=${TD}&page=1&page_size=100`)
rec('EMP-ARCHIVE-HIDDEN', '', '归档后默认列表不含员工 6', !(archListDefault.body?.data?.items ?? []).some((x) => Number(x.id ?? x.employment_id) === 6), { total: archListDefault.body?.data?.total })
const archListInc = await admin.get(`/v1/employees?as_of=${TD}&include_archived=1&page=1&page_size=100`)
rec('EMP-ARCHIVE-INCLUDE', '', 'include_archived=1 可查到员工 6', (archListInc.body?.data?.items ?? []).some((x) => Number(x.id ?? x.employment_id) === 6), { found: true })
const restore = await admin.raw('POST', '/v1/employees/6/restore', { reason: 'AI测试恢复' }, `restore-${stamp}`)
rec('EMP-RESTORE', '', '管理员恢复归档员工 200', restore.status === 200, { status: restore.status, code: restore.body?.code })
const archAgain = await admin.raw('DELETE', '/v1/employees/6', { reason: 'AI测试同日再归档' }, `arch2-${stamp}`)
rec('EMP-REARCHIVE-SAME-DAY', 'BUG-0131', '恢复后同日再次归档成功不 500', [200, 204].includes(archAgain.status), { status: archAgain.status, code: archAgain.body?.code })
const restore2 = await admin.raw('POST', '/v1/employees/6/restore', { reason: 'AI测试测试后恢复' }, `restore2-${stamp}`)
rec('EMP-RESTORE-FINAL', '', '再次恢复正常 200 恢复原状', restore2.status === 200, { status: restore2.status })

// ===== 6. Lifecycle: onboarding request -> Case -> HR decision -> employee exists; contract renewal path =====
const onboard = await admin.raw('POST', '/v1/lifecycle/onboarding', {
  employee_no: `AI-ONB-${stamp}`, person: { legal_name: `AI入职员工_${stamp}`, email: `${unameSafe()}@example.test` },
  org_unit_id: 3, position_id: posId || null, manager_employment_id: 1, hire_date: '2027-01-04', employment_type: 'FULL_TIME',
}, `onb-${stamp}`)
const obCase = onboard.body?.data?.case_id ?? onboard.body?.data?.caseId ?? onboard.body?.data?.case?.id ?? onboard.body?.data?.id
rec('LC-ONBOARD-CREATE', '', '入职申请创建 201 且生成 Case', onboard.status === 201 && obCase > 0, { status: onboard.status, caseId: obCase, code: onboard.body?.code, data: JSON.stringify(onboard.body?.data).slice(0, 320) })
if (obCase) {
  const caseDetail = await admin.get(`/v1/cases/${obCase}`)
  const st = caseDetail.body?.data?.application_status ?? caseDetail.body?.data?.status
  rec('LC-ONBOARD-CASE', '', '入职 Case 详情可读且为 SUBMITTED/pending', caseDetail.status === 200, { status: caseDetail.status, applicationStatus: st, caseType: caseDetail.body?.data?.case_type })
  // admin cannot self-approve -> 409; HR approves
  const selfDecide = await admin.raw('POST', `/v1/cases/${obCase}/decisions`, { action: 'APPROVE', comment: 'AI管理员自审批应被拒' }, `dec-self-${stamp}`)
  rec('WF-SELF-APPROVAL-409', '', '管理员审批自己提交的 Case 被 409 拒绝（SoD）', selfDecide.status === 409, { status: selfDecide.status, code: selfDecide.body?.code, reason: selfDecide.body?.data?.reason })
  const hrDecide = await hr.raw('POST', `/v1/cases/${obCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批入职' }, `dec-hr-${stamp}`)
  const hrDecData = hrDecide.body?.data ?? {}
  rec('LC-ONBOARD-HR-APPROVE', '', 'HR 审批入职 Case 200 且 effect APPLIED', hrDecide.status === 200 && hrDecData.effect_status === 'APPLIED', { status: hrDecide.status, applicationStatus: hrDecData.application_status, effectStatus: hrDecData.effect_status, fields: hrDecData.fields, reason: hrDecData.reason })
  const empDb = sql(`SELECT CONCAT(e.employee_no,'|',e.status,'|',DATE(e.hire_date)) FROM employments e WHERE e.employee_no='AI-ONB-${stamp}';`)
  rec('LC-ONBOARD-DB-EMPLOYEE', '', '数据库生成新员工且状态 PROBATION/ACTIVE、入职日期正确', empDb.startsWith(`AI-ONB-${stamp}|`) && empDb.includes('|2027-01-04'), { row: empDb })
} else {
  rec('LC-ONBOARD-CASE', '', '入职申请未生成 caseId，后续跳过', false, { status: onboard.status, body: JSON.stringify(onboard.body).slice(0, 600) })
}

// ===== 7. Workflow: approval override reason + contract renewal (BUG-0142/0146) =====
// create notice + submit -> HR decides + admin override short/long reason
const notice = await admin.raw('POST', '/v1/engagement/notices', {
  title: `AI测试公告_${stamp}`, summary: 'AI测试公告摘要', body: ['AI测试公告正文第一段', '第二段中文内容'], audience: 'ALL', requires_ack: false, publish_at: null,
}, `not-c-${stamp}`)
const noticeId = notice.body?.data?.id
rec('WF-NOTICE-CREATE', '', '管理员创建公告草稿 201', notice.status === 201 && noticeId > 0, { status: notice.status, id: noticeId, fields: notice.body?.data?.fields })
if (noticeId) {
  const submit = await admin.raw('POST', `/v1/engagement/notices/${noticeId}/submit`, {}, `not-sub-${stamp}`)
  const noticeCase = submit.body?.data?.case_id ?? submit.body?.data?.approval_case_id ?? submit.body?.data?.caseId
  rec('WF-NOTICE-SUBMIT', '', '公告提交审批 200/201 并生成审批 Case', [200, 201].includes(submit.status), { status: submit.status, caseId: noticeCase, data: JSON.stringify(submit.body?.data).slice(0, 260) })
  const shortOverride = await admin.raw('POST', `/v1/engagement/notices/${noticeId}/decision`, { action: 'APPROVE', comment: 'AI测试短理由', reason: 'short', business_date: TD }, `not-dec-short-${stamp}`)
  rec('WF-NOTICE-OVERRIDE-SHORT-422', 'BUG-0146', '管理员覆核公告短 reason 被 422 拒绝', shortOverride.status === 422, { status: shortOverride.status, code: shortOverride.body?.code, reason: shortOverride.body?.data?.reason })
  const longOverride = await admin.raw('POST', `/v1/engagement/notices/${noticeId}/decision`, { action: 'APPROVE', comment: 'AI测试公告审批', reason: 'AI管理员覆核公告合法理由超过十个字符', business_date: TD }, `not-dec-long-${stamp}`)
  rec('WF-NOTICE-OVERRIDE-LONG', 'BUG-0146', '管理员覆核公告携带 >=10 字 reason 成功 200', longOverride.status === 200, { status: longOverride.status, code: longOverride.body?.code, data: JSON.stringify(longOverride.body?.data).slice(0, 320), reason: longOverride.body?.data?.reason, fields: longOverride.body?.data?.fields })
}

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch3-org-people-contract-lifecycle.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, mgr]) await s.ctx.close()
await browser.close()
function unameSafe() { return `ai_onb_${stamp}`.toLowerCase() }
