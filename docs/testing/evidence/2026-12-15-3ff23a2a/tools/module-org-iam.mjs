import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
const lr = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username: 'demo.admin', password: process.env.ADMIN_PASSWORD } })
const lj = await lr.json()
let csrf = lj.data.csrf_token

async function raw(method, url, data, key, extraHeaders = {}) {
  const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf, ...extraHeaders }
  if (data !== undefined) headers['Content-Type'] = 'application/json'
  if (key) headers['Idempotency-Key'] = key
  const r = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
  let body = null
  try { body = await r.json() } catch {}
  return { status: r.status(), body }
}
const get = async (url) => { const r = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await r.json() } catch {} return { status: r.status(), body: b } }

const results = []
const rec = (id, name, passed, detail) => { results.push({ id, name, status: passed ? 'PASS' : 'FAIL', detail }); console.log((passed ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 220)) }

const suffix = 'AI_TEST_20261215'
const deptId = 108
const deptCode = `AI_TEST_DEPT_${suffix}`

// ---------- ORG / DEPARTMENT ----------
const deptList = await get(`/v1/departments?q=${encodeURIComponent('AI测试部门')}`)
rec('ORG-DEPT-Q1', '部门名称模糊查询命中合成部门', deptList.status === 200 && deptList.body?.data?.items?.some((i) => i.id === deptId), { status: deptList.status, total: deptList.body?.data?.total, filtered: deptList.body?.data?.items?.length })
const deptList2 = await get(`/v1/departments?q=ZZZ_NO_SUCH_DEPT_${suffix}`)
rec('ORG-DEPT-Q2', '部门无匹配查询返回空集', deptList2.status === 200 && (deptList2.body?.data?.items?.length ?? -1) === 0, { status: deptList2.status, total: deptList2.body?.data?.total })
const deptDup = await raw('POST', '/v1/departments', { code: deptCode, name: '重复编码部门', parent_id: 1, type: 'DEPARTMENT', status: 'ACTIVE', valid_from: '2026-12-15' }, `dept-dup-${suffix}`)
rec('ORG-DEPT-U1', '部门编码唯一性冲突应拒绝', deptDup.status === 409, { status: deptDup.status, code: deptDup.body?.code, error: deptDup.body?.data?.reason })
const deptUpd = await raw('PATCH', `/v1/departments/${deptId}`, { name: `AI测试部门_已编辑_${suffix}` })
rec('ORG-DEPT-U2', '部门名称编辑成功并回显', deptUpd.status === 200 && deptUpd.body?.data?.org_unit?.name === `AI测试部门_已编辑_${suffix}`, { status: deptUpd.status, code: deptUpd.body?.code, name: deptUpd.body?.data?.org_unit?.name })
const deptUpdEmpty = await raw('PATCH', `/v1/departments/${deptId}`, {})
rec('ORG-DEPT-V1', '部门空 PATCH 校验拒绝', deptUpdEmpty.status === 422, { status: deptUpdEmpty.status, fields: deptUpdEmpty.body?.data?.fields })
const deptList3 = await get(`/v1/departments?q=${encodeURIComponent('已编辑')}`)
rec('ORG-DEPT-Q3', '编辑后按新名称可检索到', deptList3.status === 200 && deptList3.body?.data?.items?.some((i) => i.id === deptId && i.name.includes('已编辑')), { status: deptList3.status, total: deptList3.body?.data?.total })
const impact = await get(`/v1/org-units/${deptId}/impact?new_parent_id=1&as_of=2026-12-15`)
rec('ORG-DEPT-IMP', '组织迁移影响预览可读', impact.status === 200 && typeof impact.body?.data === 'object', { status: impact.status, keys: impact.body?.data ? Object.keys(impact.body.data) : null })

// ---------- POSITIONS ----------
const posCode = `AI_TEST_POS_${suffix}`
const posCreate = await raw('POST', '/v1/positions', { org_unit_id: deptId, code: posCode, title: `AI测试岗位_${suffix}`, grade: null, headcount_limit: 2, valid_from: '2026-12-15' }, `pos-create-${suffix}`)
const posId = posCreate.body?.data?.id
rec('ORG-POS-C1', '岗位创建返回 201 且字段持久化', posCreate.status === 201 && posId > 0 && posCreate.body?.data?.code === posCode, { status: posCreate.status, id: posId, code: posCreate.body?.data?.code })
const posDup = await raw('POST', '/v1/positions', { org_unit_id: deptId, code: posCode, title: '重复岗位', grade: null, headcount_limit: 1, valid_from: '2026-12-15' }, `pos-dup-${suffix}`)
rec('ORG-POS-U1', '岗位编码唯一性冲突应拒绝', posDup.status === 409, { status: posDup.status, code: posDup.body?.code })
const posSearch = await get(`/v1/positions?q=${encodeURIComponent('AI测试岗位')}&as_of=2026-12-15`)
rec('ORG-POS-Q1', '岗位关键词查询命中新建岗位', posSearch.status === 200 && posSearch.body?.data?.items?.some((i) => i.id === posId), { status: posSearch.status, total: posSearch.body?.data?.total })
const posOrg = await get(`/v1/positions?org_unit_id=${deptId}&as_of=2026-12-15`)
rec('ORG-POS-Q2', '岗位按部门筛选命中新建岗位', posOrg.status === 200 && posOrg.body?.data?.items?.some((i) => i.id === posId), { status: posOrg.status, total: posOrg.body?.data?.total })
const posDetail = await get(`/v1/positions/${posId}`)
rec('ORG-POS-R1', '新建岗位详情可读', posDetail.status === 200 && posDetail.body?.data?.id === posId, { status: posDetail.status, id: posDetail.body?.data?.id })
const posUpd = await raw('PATCH', `/v1/positions/${posId}`, { title: `AI测试岗位_已编辑_${suffix}`, status: 'DISABLED', headcount_limit: 3 })
const posUpdData = posUpd.body?.data ?? posUpd.body
rec('ORG-POS-U2', '岗位标题/状态/编制上限编辑成功', [200, 201].includes(posUpd.status) && JSON.stringify(posUpd.body).includes(`AI测试岗位_已编辑_${suffix}`), { status: posUpd.status, code: posUpd.body?.code, keys: posUpdData ? Object.keys(posUpdData) : null })
const posDisabled = await get(`/v1/positions?status=DISABLED&as_of=2026-12-15&page_size=100`)
rec('ORG-POS-Q3', '岗位状态筛选 DISABLED 包含已停用岗位', posDisabled.status === 200 && posDisabled.body?.data?.items?.some((i) => i.id === posId), { status: posDisabled.status, total: posDisabled.body?.data?.total })
const posCodeImmutable = await raw('PATCH', `/v1/positions/${posId}`, { code: 'AI_TEST_POS_CHANGED' })
rec('ORG-POS-V1', '岗位编码不可修改校验拒绝', posCodeImmutable.status === 422, { status: posCodeImmutable.status, fields: posCodeImmutable.body?.data?.fields })
const posCreateInvalid = await raw('POST', '/v1/positions', { org_unit_id: deptId, code: '', title: '', headcount_limit: -1, valid_from: '2026-13-45' }, `pos-invalid-${suffix}`)
rec('ORG-POS-V2', '岗位非法输入被校验拒绝', posCreateInvalid.status === 422, { status: posCreateInvalid.status, fields: posCreateInvalid.body?.data?.fields })
// restore position to ACTIVE for downstream usage
const posRestore = await raw('PATCH', `/v1/positions/${posId}`, { status: 'ACTIVE' })
rec('ORG-POS-U3', '岗位重新启用为 ACTIVE', [200, 201].includes(posRestore.status), { status: posRestore.status, code: posRestore.body?.code })

// ---------- USERS / IAM ----------
const userName = `AI_TEST_USER_${suffix}`
const userCreate = await raw('POST', '/v1/users', { username: userName, display_name: 'AI测试用户', email: `${userName.toLowerCase()}@example.test`, password: 'REDACTED_TEST_PASSWORD', is_privileged: false }, `user-create-${suffix}`)
const userId = userCreate.body?.data?.id
rec('IAM-USER-C1', '管理员创建合成用户成功', userCreate.status === 201 && userId > 0, { status: userCreate.status, code: userCreate.body?.code, id: userId, data: userCreate.body?.data })
const userDup = await raw('POST', '/v1/users', { username: userName, display_name: '重复用户', email: `dup_${userName.toLowerCase()}@example.test`, password: 'REDACTED_TEST_PASSWORD' }, `user-dup-${suffix}`)
rec('IAM-USER-U1', '重复用户名被拒绝', userDup.status === 409 || userDup.status === 422, { status: userDup.status, code: userDup.body?.code, fields: userDup.body?.data?.fields, reason: userDup.body?.data?.reason })
const userInvalid = await raw('POST', '/v1/users', { username: '', display_name: '', email: 'not-an-email', password: 'short' }, `user-invalid-${suffix}`)
rec('IAM-USER-V1', '用户非法输入被校验拒绝', userInvalid.status === 422, { status: userInvalid.status, fields: userInvalid.body?.data?.fields })
if (userId) {
  const userList = await get(`/v1/users?q=${encodeURIComponent(userName)}`)
  rec('IAM-USER-Q1', '新用户在列表中可检索', userList.status === 200 && userList.body?.data?.items?.some((u) => u.id === userId), { status: userList.status, total: userList.body?.data?.total })
  const userUpd = await raw('PATCH', `/v1/users/${userId}`, { display_name: 'AI测试用户_已编辑' })
  rec('IAM-USER-U2', '用户显示名称编辑成功', userUpd.status === 200 && JSON.stringify(userUpd.body).includes('AI测试用户_已编辑'), { status: userUpd.status, code: userUpd.body?.code })
  const bindings = await get(`/v1/users/${userId}/role-bindings`)
  rec('IAM-USER-R1', '新用户角色绑定可查询', bindings.status === 200, { status: bindings.status, dataKeys: bindings.body?.data ? Object.keys(bindings.body.data) : null })
  const preview = await get(`/v1/users/${userId}/permissions-preview`)
  rec('IAM-USER-R2', '新用户权限预览可查询', preview.status === 200, { status: preview.status, dataKeys: preview.body?.data ? Object.keys(preview.body.data).slice(0, 10) : null })
  const disable = await raw('POST', `/v1/users/${userId}/disable`, { reason: 'AI测试停用验证' })
  rec('IAM-USER-S1', '用户停用成功', disable.status === 200, { status: disable.status, code: disable.body?.code, data: disable.body?.data })
  const userListAfterDisable = await get(`/v1/users?q=${encodeURIComponent(userName)}`)
  const row = userListAfterDisable.body?.data?.items?.find((u) => u.id === userId)
  rec('IAM-USER-S2', '停用后列表状态同步为停用', userListAfterDisable.status === 200 && row && row.status !== 'ACTIVE', { status: userListAfterDisable.status, rowStatus: row?.status })
  const enable = await raw('POST', `/v1/users/${userId}/enable`)
  rec('IAM-USER-S3', '用户重新启用成功', enable.status === 200, { status: enable.status, code: enable.body?.code })
  const reset = await raw('POST', `/v1/users/${userId}/reset-password`, { new_password: 'REDACTED_TEST_PASSWORDB', new_password_confirmation: 'REDACTED_TEST_PASSWORDB' })
  rec('IAM-USER-P1', '管理员重置用户密码成功', reset.status === 200, { status: reset.status, code: reset.body?.code, fields: reset.body?.data?.fields, reason: reset.body?.data?.reason })
  const revoke = await raw('POST', `/v1/users/${userId}/revoke-sessions`)
  rec('IAM-USER-S4', '撤销用户会话接口可调用', revoke.status === 200, { status: revoke.status, code: revoke.body?.code, fields: revoke.body?.data?.fields, data: revoke.body?.data })
}

// ---------- Changed-user login validation ----------
if (userId) {
  const ctx2 = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const lr2 = await ctx2.request.post(`${BASE}/v1/auth/login`, { data: { username: userName, password: 'REDACTED_TEST_PASSWORDB' } })
  const lj2 = await lr2.json().catch(() => null)
  rec('IAM-USER-L1', '重置密码后新密码可登录', lr2.status() === 200 && lj2?.code === 'OK', { status: lr2.status(), code: lj2?.code, mfa: lj2?.data?.status })
  if (lr2.status() === 200) {
    const rMe = await ctx2.request.get(`${BASE}/v1/me`, { headers: { Accept: 'application/json' } })
    const me = await rMe.json().catch(() => null)
    const rEmp = await ctx2.request.get(`${BASE}/v1/employees?as_of=2026-12-15`, { headers: { Accept: 'application/json' } })
    rec('IAM-USER-L2', '无角色新用户仅可访问 SELF，无业务权限', rMe.status() === 200 && rEmp.status() === 403, { me: rMe.status(), employees: rEmp.status(), roles: me?.data?.roles })
  }
  await ctx2.close()
}

fs.writeFileSync(`${OUT}/module-org-iam.json`, JSON.stringify({ generatedAt: new Date().toISOString(), suffix, deptId, posId, userId, results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.name, JSON.stringify(f.detail).slice(0, 500))
await browser.close()
