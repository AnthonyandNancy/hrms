import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 350)) }

async function login(username, password) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const resp = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  const json = await resp.json()
  if (resp.status() !== 200) throw new Error(`login ${username} ${resp.status()}`)
  const token = json.data.csrf_token
  return {
    ctx,
    raw: async (method, url, data, key, h = {}) => {
      const headers = { Accept: 'application/json', 'X-CSRF-Token': token, ...h }
      if (data !== undefined) headers['Content-Type'] = 'application/json'
      if (key) headers['Idempotency-Key'] = key
      const r = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null
      try { body = await r.json() } catch {}
      return { status: r.status(), body }
    },
    get: async (url) => {
      const r = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } })
      let body = null
      try { body = await r.json() } catch {}
      return { status: r.status(), body }
    },
  }
}

const S = 'AI_TEST_20261215'
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)

const empNo = `AI_EMP_${S}`
const td = '2026-12-15'
const onboardPayload = {
  person: { legal_name: `AI测试员工_${S}`, email: `ai_emp_${S.toLowerCase()}@example.test`, mobile: '13800009999', id_type: 'OTHER', id_number: `AI-ID-${S}` },
  employee_no: empNo,
  org_unit_id: 108,
  position_id: 1,
  hire_date: td,
  employment_type: 'FULL_TIME',
  terms: { work_location: '测试园区', work_schedule: 'STANDARD', base_salary_minor: 800000, salary_currency: 'CNY', effective_from: td },
  submit: true,
}
const onboard = await admin.raw('POST', '/v1/lifecycle/onboarding', onboardPayload, `onboard-${S}-1`)
const caseId = onboard.body?.data?.case_id ?? onboard.body?.data?.id
const caseNo = onboard.body?.data?.case_no
rec('LC-ONBOARD-1', '创建合成员工入职审批 Case', onboard.status === 201 && caseId > 0, { status: onboard.status, code: onboard.body?.code, caseId, caseNo, data: onboard.body?.data })
if (caseId) {
  const c1 = await admin.get(`/v1/cases/${caseId}`)
  rec('LC-ONBOARD-2', '入职 Case 创建后已提交并生成待办', c1.status === 200 && ['SUBMITTED', 'IN_REVIEW'].includes(c1.body?.data?.application_status), { status: c1.status, application_status: c1.body?.data?.application_status, tasks: c1.body?.data?.tasks?.length })
  const tasks = await hr.get('/v1/tasks/my')
  const hasTask = tasks.body?.data?.items?.some((t) => t.case_id === caseId || t.case?.id === caseId)
  rec('LC-ONBOARD-3', 'HR 待办列表包含入职审批任务', tasks.status === 200 && hasTask, { status: tasks.status, total: tasks.body?.data?.total, items: tasks.body?.data?.items?.map((t) => ({ id: t.id, case_id: t.case_id ?? t.case?.id, title: t.title })) })
  // HR decides approve
  const dec = await hr.raw('POST', `/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: 'AI审计测试入职审批通过' }, `onboard-decide-${S}-1`)
  const d = dec.body?.data
  rec('LC-ONBOARD-4', 'HR 审批通过入职 Case 且 effect 应用', [200, 201].includes(dec.status) && d?.application_status === 'APPROVED' && (d?.effects?.[0]?.status === 'APPLIED' || d?.effect_status === 'APPLIED'), { status: dec.status, code: dec.body?.code, application_status: d?.application_status, effect_status: d?.effect_status, effects: d?.effects, fields: dec.body?.data?.fields })
  // Verify employee created in list and detail according to role
  const list = await admin.get(`/v1/employees?q=${encodeURIComponent(empNo)}&as_of=${td}`)
  const row = list.body?.data?.items?.find((x) => x.employee_no === empNo)
  rec('LC-ONBOARD-5', '审批通过后员工出现在员工列表', list.status === 200 && !!row, { status: list.status, total: list.body?.data?.total, row: row ? { employment_id: row.employment_id, person_id: row.person_id, employee_no: row.employee_no, status: row.status, org_unit_id: row.current_assignment?.org_unit_id } : null })
  const detailHr = await hr.get(`/v1/employees/${row?.employment_id ?? 0}?as_of=${td}`)
  rec('LC-ONBOARD-6', 'HR 可读取新员工详情且关键字段一致', detailHr.status === 200 && detailHr.body?.data?.employee_no === empNo, { status: detailHr.status, employee_no: detailHr.body?.data?.employee_no, status2: detailHr.body?.data?.status, current_assignment: detailHr.body?.data?.current_assignment })
  // duplicate employee_no onboard
  const dup = await admin.raw('POST', '/v1/lifecycle/onboarding', onboardPayload, `onboard-dup-${S}`)
  rec('LC-ONBOARD-7', '重复员工编号入职被拒绝', [409, 422].includes(dup.status), { status: dup.status, code: dup.body?.code, reason: dup.body?.data?.reason, fields: dup.body?.data?.fields })
  // idempotent replay with same key
  const replay = await admin.raw('POST', '/v1/lifecycle/onboarding', onboardPayload, `onboard-${S}-1`)
  rec('LC-ONBOARD-8', '同幂等键重放不重复创建 Case', [200, 201, 202].includes(replay.status) && String(replay.body?.data?.case_id ?? replay.body?.data?.id) === String(caseId), { status: replay.status, caseId: replay.body?.data?.case_id ?? replay.body?.data?.id, replayed: replay.body?.data?.replayed })
  // invalid org onboarding
  const badOrg = await admin.raw('POST', '/v1/lifecycle/onboarding', { ...onboardPayload, employee_no: `AI_EMP_BAD_${S}`, org_unit_id: 999999 }, `onboard-badorg-${S}`)
  rec('LC-ONBOARD-9', '不存在组织入职被拒绝', [404, 422].includes(badOrg.status), { status: badOrg.status, code: badOrg.body?.code, fields: badOrg.body?.data?.fields })
  // illegal hire date
  const badDate = await admin.raw('POST', '/v1/lifecycle/onboarding', { ...onboardPayload, employee_no: `AI_EMP_DATE_${S}`, hire_date: '2026-13-45' }, `onboard-baddate-${S}`)
  rec('LC-ONBOARD-10', '非法入职日期被校验拒绝', badDate.status === 422, { status: badDate.status, fields: badDate.body?.data?.fields })
  // Employee list search filters on new record
  const q = await admin.get(`/v1/employees?q=${encodeURIComponent('AI测试员工')}&as_of=${td}`)
  rec('LC-EMP-Q1', '员工姓名关键词查询命中新员工', q.status === 200 && q.body?.data?.items?.some((x) => x.employee_no === empNo), { status: q.status, total: q.body?.data?.total })
  const org = await admin.get(`/v1/employees?org_unit_id=108&as_of=${td}`)
  rec('LC-EMP-Q2', '员工按部门筛选命中新员工', org.status === 200 && org.body?.data?.items?.some((x) => x.employee_no === empNo), { status: org.status, total: org.body?.data?.total })
  const no = await admin.get(`/v1/employees?q=NO_SUCH_${S}&as_of=${td}`)
  rec('LC-EMP-Q3', '员工无匹配查询返回空集', no.status === 200 && (no.body?.data?.total ?? -1) === 0, { status: no.status, total: no.body?.data?.total })
  // Pagination on employee list
  const p1 = await admin.get(`/v1/employees?as_of=${td}&page=1&page_size=10`)
  const p2 = await admin.get(`/v1/employees?as_of=${td}&page=2&page_size=10`)
  const ids1 = new Set((p1.body?.data?.items ?? []).map((x) => x.employment_id))
  const ids2 = (p2.body?.data?.items ?? []).map((x) => x.employment_id)
  rec('LC-EMP-P1', '员工分页页间不重叠、总数一致', p1.status === 200 && p2.status === 200 && p1.body?.data?.total === 19 && p1.body?.data?.items?.length === 10 && ids2.every((id) => !ids1.has(id)) && ids2.length === 9, { total: p1.body?.data?.total, p1: p1.body?.data?.items?.length, p2: p2.body?.data?.items?.length })
  // export uses same filters
  const rExp = await admin.ctx.request.get(`${BASE}/v1/employees/export?as_of=${td}&q=${encodeURIComponent(empNo)}`, { headers: { Accept: 'text/csv' } })
  const text = await rExp.text()
  rec('LC-EMP-E1', '员工导出按查询条件返回 CSV 且含新员工', rExp.status() === 200 && (rExp.headers()['content-type'] ?? '').includes('text/csv') && text.includes(empNo), { status: rExp.status(), contentType: rExp.headers()['content-type'], lines: text.trim().split('\n').length, hasEmp: text.includes(empNo) })
  // HR role UI action checks via endpoint permissions
  const hrCanArchive = await hr.raw('DELETE', `/v1/employees/${row?.employment_id ?? 0}`, { reason: 'AI审计测试HR越权归档' })
  rec('LC-EMP-PERM1', 'HR 缺少归档权限时归档被拒绝', hrCanArchive.status === 403, { status: hrCanArchive.status, code: hrCanArchive.body?.code })
  // Manager cannot see new synthetic employee (not managed)
  const mgr = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
  const mgrList = await mgr.get(`/v1/employees?as_of=${td}&page_size=100`)
  rec('LC-EMP-PERM2', '经理数据范围不包含非下属新员工', mgrList.status === 200 && !(mgrList.body?.data?.items ?? []).some((x) => x.employee_no === empNo), { status: mgrList.status, total: mgrList.body?.data?.total })
  const mgrDetail = await mgr.get(`/v1/employees/${row?.employment_id ?? 0}?as_of=${td}`)
  rec('LC-EMP-PERM3', '经理访问非下属员工详情被拒（404 不泄露）', mgrDetail.status === 404, { status: mgrDetail.status, code: mgrDetail.body?.code })
  await mgr.ctx.close()
  // Store employee id for next lifecycle tests
  fs.writeFileSync(`${OUT}/onboard-created.json`, JSON.stringify({ empNo, caseId, employmentId: row?.employment_id, personId: row?.person_id, userId: null, ts: new Date().toISOString() }, null, 2))
}
await admin.ctx.close(); await hr.ctx.close()
fs.writeFileSync(`${OUT}/module-onboarding.json`, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 600))
await browser.close()
