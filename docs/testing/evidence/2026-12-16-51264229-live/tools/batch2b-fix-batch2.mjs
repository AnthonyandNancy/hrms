import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-51264229-live'
const S = 'AI_2B_' + new Date().toISOString().replace(/[-:.TZ]/g, '').slice(5, 14)
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 420)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 120) } }
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  let j = await r.json().catch(() => ({}))
  if (r.status() === 429) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } }); j = await r.json().catch(() => ({})) }
  if (r.status() !== 200) throw new Error(u + ' login ' + r.status())
  const t = j.data.csrf_token
  const raw = async (m, url, d, k) => {
    const h = { Accept: 'application/json', 'X-CSRF-Token': t }
    if (d !== undefined) h['Content-Type'] = 'application/json'
    if (k) h['Idempotency-Key'] = k
    const rr = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined })
    let b = null; try { b = await rr.json() } catch {}
    return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] }
  }
  const get = async (url) => {
    const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } })
    let b = null; try { b = await rr.json() } catch {}
    return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] }
  }
  return { ctx, raw, get }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const employee = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)
const TD = '2026-12-15'

// Department
const deptC = await admin.raw('POST', '/v1/departments', { code: `AI_2B_D_${S}`, name: `AI二批部门_${S}`, parent_id: 1, type: 'DEPARTMENT', valid_from: TD }, `2b-dept-${S}`)
const deptId = deptC.body?.data?.id ?? deptC.body?.data?.org_unit?.id
rec('ORG-DEPT-C', '创建部门 201', deptC.status === 201 && deptId > 0, { status: deptC.status, id: deptId, fields: deptC.body?.data?.fields })
if (deptId) {
  const upd = await admin.raw('PATCH', `/v1/departments/${deptId}`, { name: `AI二批部门_已编辑_${S}` }, `2b-dept-upd-${S}`)
  rec('ORG-DEPT-U', '部门编辑带幂等键成功', upd.status === 200 && JSON.stringify(upd.body?.data ?? {}).includes('已编辑'), { status: upd.status, data: JSON.stringify(upd.body?.data).slice(0, 240) })
  const empty = await admin.raw('PATCH', `/v1/departments/${deptId}`, {}, `2b-dept-empty-${S}`)
  rec('ORG-DEPT-EMPTY', '部门空 PATCH 422', empty.status === 422, { status: empty.status, fields: empty.body?.data?.fields })
}
// Position
const posC = await admin.raw('POST', '/v1/positions', { org_unit_id: deptId ?? 1, code: `AI_2B_P_${S}`, title: `AI二批岗位_${S}`, headcount_limit: 2, valid_from: TD }, `2b-pos-${S}`)
const posId = posC.body?.data?.id
rec('ORG-POS-C', '创建岗位 201', posC.status === 201 && posId > 0, { status: posC.status, id: posId, fields: posC.body?.data?.fields })
if (posId) {
  const upd = await admin.raw('PATCH', `/v1/positions/${posId}`, { title: `AI二批岗位_已编辑_${S}`, status: 'DISABLED', headcount_limit: 3 }, `2b-pos-upd-${S}`)
  rec('ORG-POS-U', '岗位编辑/停用成功', upd.status === 200 && JSON.stringify(upd.body?.data ?? upd.body ?? {}).includes('已编辑'), { status: upd.status, data: JSON.stringify(upd.body?.data ?? upd.body).slice(0, 260) })
  const q = await admin.get(`/v1/positions?status=DISABLED&as_of=${TD}&page_size=100`)
  rec('ORG-POS-Q-DIS', '岗位 DISABLED 筛选命中', q.status === 200 && (q.body?.data?.items ?? []).some((x) => x.id === posId), { status: q.status, total: q.body?.data?.total, ids: (q.body?.data?.items ?? []).map((x) => x.id).slice(0, 12) })
  const re = await admin.raw('PATCH', `/v1/positions/${posId}`, { status: 'ACTIVE' }, `2b-pos-re-${S}`)
  rec('ORG-POS-RE', '岗位重新启用 ACTIVE', re.status === 200 && JSON.stringify(re.body?.data ?? re.body ?? {}).includes('ACTIVE'), { status: re.status, data: JSON.stringify(re.body?.data ?? re.body).slice(0, 220) })
  const imm = await admin.raw('PATCH', `/v1/positions/${posId}`, { code: 'AI_CHANGED' }, `2b-pos-imm-${S}`)
  rec('ORG-POS-IMM', '岗位编码不可修改 422', imm.status === 422, { status: imm.status, fields: imm.body?.data?.fields })
}
// Employee 1013 detail + education CRUD
const empDetail = await admin.get(`/v1/employees/1013?as_of=${TD}`)
rec('EMP-1013-DETAIL', '员工 1013 详情可读', empDetail.status === 200, { status: empDetail.status, employee_no: empDetail.body?.data?.employee_no, dbg: empDetail.body?.code })
const eduList = await admin.get('/v1/employees/1013/education')
rec('EMP-EDU-LIST', '教育经历列表可读', eduList.status === 200, { status: eduList.status, count: (eduList.body?.data ?? []).length ?? eduList.body?.data?.total })
const eduC = await admin.raw('POST', '/v1/employees/1013/education', { school: 'AI二批测试大学', degree: 'BACHELOR', major: '软件工程', start_date: '2018-09-01', end_date: '2022-06-30' }, `2b-edu-${S}`)
const eduId = eduC.body?.data?.id
rec('EMP-EDU-C', '新增教育经历', [200, 201].includes(eduC.status) && eduId > 0, { status: eduC.status, id: eduId, fields: eduC.body?.data?.fields })
if (eduId) {
  const ed = await admin.raw('DELETE', `/v1/employees/1013/education/${eduId}`, undefined, `2b-edu-del-${S}`)
  rec('EMP-EDU-DEL', '删除教育经历', ed.status === 200 || ed.status === 204, { status: ed.status, code: ed.body?.code })
}
// Contract list on 1013
const conList = await admin.get(`/v1/employments/1013/contracts?as_of=${TD}`)
const conRow = (conList.body?.data?.items ?? conList.body?.data ?? [])[0]
rec('CON-LIST-1013', '员工 1013 合同列表可读', conList.status === 200 && !!conRow, { status: conList.status, total: conList.body?.data?.total, row: JSON.stringify(conRow ?? {}).slice(0, 240) })
// Rehire employee 1014 visibility
const reh = await admin.get('/v1/employees?q=AI_REHIRE_20261215233621&as_of=2027-03-01&include_archived=1&page_size=20')
rec('LC-REHIRE-VISIBLE', '再入职生成员工 1014 在 2027-03-01 可查', reh.status === 200 && (reh.body?.data?.items ?? []).some((x) => x.employee_no === 'AI_REHIRE_20261215233621'), { status: reh.status, total: reh.body?.data?.total, items: (reh.body?.data?.items ?? []).map((x) => ({ id: x.employment_id ?? x.id, no: x.employee_no, status: x.status })) })
// HR template authorization verification
const hrRole = await hr.raw('POST', '/v1/roles', { code: `AI_HRROLE_${S}`, name: 'HR 越权角色', purpose: 'AI权限验证角色用途' }, `2b-hrrole-${S}`)
const hrUser = await hr.raw('POST', '/v1/users', { username: `ai_2b_hruser_${S}`.toLowerCase(), email: `ai_2b_${S}@example.com`, display_name: 'AI二批HR创建用户', password: 'REDACTED_TEST_PASSWORD' }, `2b-hruser-${S}`)
rec('PERM-HR-TEMPLATE', 'HR 创建用户 201 符合模板授予 iam.user.create；创建角色 403', hrUser.status === 201 && hrRole.status === 403, { user: hrUser.status, role: hrRole.status, userId: hrUser.body?.data?.id, roleCode: hrRole.body?.code })
// Manager scope
const mgr4 = await manager.get(`/v1/employees/4?as_of=${TD}`)
const mgr1013 = await manager.get('/v1/employees/1013?as_of=2026-12-16')
rec('PERM-MGR-SCOPE2', '经理可读下属员工 4，不可读非下属 1013', mgr4.status === 200 && [403, 404].includes(mgr1013.status), { emp4: mgr4.status, emp1013: mgr1013.status })
// Employee permission matrix
const empChecks = {}
for (const [k, u] of Object.entries({ employees: '/v1/employees?as_of=2026-12-16', users: '/v1/users', roles: '/v1/roles', contracts: '/v1/employments/contracts?as_of=2026-12-16', audit: '/v1/audit/events', me: '/v1/me', workspace: '/v1/me/workspace' })) {
  const r = await employee.get(u); empChecks[k] = r.status
}
rec('PERM-EMP-MATRIX', '无角色员工：业务接口 403，自身会话接口 200', empChecks.employees === 403 && empChecks.users === 403 && empChecks.roles === 403 && empChecks.contracts === 403 && empChecks.audit === 403 && empChecks.me === 200 && empChecks.workspace === 200, empChecks)
fs.writeFileSync(`${OUT}/batch2b-fix-batch2.json`, JSON.stringify({ generatedAt: new Date().toISOString(), stamp: S, results }, null, 2))
for (const s of [admin, hr, manager, employee]) await s.ctx.close()
await browser.close()
console.log('SUMMARY', results.length, 'PASS', results.filter((r) => r.status === 'PASS').length, 'FAIL', results.filter((r) => r.status === 'FAIL').length)
