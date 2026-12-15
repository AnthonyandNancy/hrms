import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => {
  results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 340))
}

async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username: u, password: p } })
  const j = await r.json()
  if (r.status() !== 200) throw new Error(`${u} login ${r.status()}`)
  const t = j.data.csrf_token
  return {
    ctx,
    raw: async (m, url, d, key) => {
      const h = { Accept: 'application/json', 'X-CSRF-Token': t }
      if (d !== undefined) h['Content-Type'] = 'application/json'
      if (key) h['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined })
      let b = null
      try { b = await rr.json() } catch {}
      return { status: rr.status(), body: b }
    },
    get: async (url) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } })
      let b = null
      try { b = await rr.json() } catch {}
      return { status: rr.status(), body: b }
    },
  }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const S = 'AI_TEST_20261215'
const td = '2026-12-15'
const empId = 1013

// 1. Archive state and include_archived filter
const l1 = await admin.get(`/v1/employees?as_of=${td}&q=AI_EMP_${S}`)
rec('EMP-ARC-1', '归档后默认列表不返回该员工', l1.status === 200 && (l1.body?.data?.items ?? []).every((x) => x.employment_id !== empId), { status: l1.status, total: l1.body?.data?.total })
const l2 = await admin.get(`/v1/employees?as_of=${td}&include_archived=1&q=AI_EMP_${S}`)
const row2 = l2.body?.data?.items?.find((x) => x.employment_id === empId)
rec('EMP-ARC-2', 'include_archived=1 返回已归档员工', l2.status === 200 && !!row2, { status: l2.status, total: l2.body?.data?.total, archived_at: row2?.archived_at })

// 2. Restore as admin
const rest = await admin.raw('POST', `/v1/employees/${empId}/restore`, { reason: 'AI审计测试恢复员工' }, `restore-${S}-1`)
rec('EMP-ARC-3', '管理员恢复已归档员工', rest.status === 200, { status: rest.status, code: rest.body?.code, data: rest.body?.data, fields: rest.body?.data?.fields })
const l3 = await admin.get(`/v1/employees?as_of=${td}&q=AI_EMP_${S}`)
rec('EMP-ARC-4', '恢复后默认列表重新包含该员工', l3.status === 200 && (l3.body?.data?.items ?? []).some((x) => x.employment_id === empId), { status: l3.status, total: l3.body?.data?.total })

// 3. HR detail works
const hd = await hr.get(`/v1/employees/${empId}?as_of=${td}`)
rec('EMP-HR-D1', 'HR 可读取新员工详情', hd.status === 200 && hd.body?.data?.employee_no === `AI_EMP_${S}`, { status: hd.status, employee_no: hd.body?.data?.employee_no })

// 4. Duplicate archive handling
const a1 = await admin.raw('DELETE', `/v1/employees/${empId}`, { reason: 'AI审计测试归档-第1次' })
const a2 = await admin.raw('DELETE', `/v1/employees/${empId}`, { reason: 'AI审计测试归档-第2次' })
rec('EMP-ARC-5', '首次归档 200 且重复归档被拒绝', a1.status === 200 && [404, 409, 422].includes(a2.status), { a1: a1.status, a2: a2.status, a2code: a2.body?.code, a2reason: a2.body?.data?.reason })
await admin.raw('POST', `/v1/employees/${empId}/restore`, { reason: 'AI审计测试恢复员工-2' }, `restore-${S}-2`)

// 5. Profile subresources (discover validation via 422 fields)
const edu = await admin.raw('POST', `/v1/employees/${empId}/education`, { school_name: 'AI测试大学', degree: 'BACHELOR', major: '计算机', start_date: '2018-09-01', end_date: '2022-06-30' }, `edu-${S}-1`)
const eduId = edu.body?.data?.id
rec('EMP-PROF-C1', '员工教育经历新增', [200, 201].includes(edu.status), { status: edu.status, code: edu.body?.code, id: eduId, fields: edu.body?.data?.fields, data: edu.body?.data })
const eduList = await admin.get(`/v1/employees/${empId}/education`)
rec('EMP-PROF-R1', '教育经历列表回显新增记录', eduList.status === 200 && (eduList.body?.data?.items ?? []).length >= 1, { status: eduList.status, total: eduList.body?.data?.total })
const contact = await admin.raw('POST', `/v1/employees/${empId}/contacts`, { contact_type: 'EMERGENCY', name: 'AI测试联系人', phone: '13900008888', relationship: '朋友' }, `contact-${S}-1`)
const contactId = contact.body?.data?.id
rec('EMP-PROF-C2', '员工紧急联系人新增', [200, 201].includes(contact.status), { status: contact.status, code: contact.body?.code, id: contactId, fields: contact.body?.data?.fields })
const contactList = await admin.get(`/v1/employees/${empId}/contacts`)
rec('EMP-PROF-R2', '联系人列表回显新增记录', contactList.status === 200 && (contactList.body?.data?.items ?? []).length >= 1, { status: contactList.status, total: contactList.body?.data?.total })
const exp = await admin.raw('POST', `/v1/employees/${empId}/experiences`, { company_name: 'AI测试公司', position_title: '工程师', start_date: '2022-07-01', end_date: '2025-12-31', description: 'AI审计测试' }, `exp-${S}-1`)
const expId = exp.body?.data?.id
rec('EMP-PROF-C3', '员工工作经历新增', [200, 201].includes(exp.status), { status: exp.status, code: exp.body?.code, id: expId, fields: exp.body?.data?.fields })
const cert = await admin.raw('POST', `/v1/employees/${empId}/certificates`, { name: 'AI测试证书', certificate_no: `CERT-${S}`, issued_at: '2024-01-01', expires_at: '2027-01-01', issuer: 'AI测试机构' }, `cert-${S}-1`)
const certId = cert.body?.data?.id
rec('EMP-PROF-C4', '员工证照新增', [200, 201].includes(cert.status), { status: cert.status, code: cert.body?.code, id: certId, fields: cert.body?.data?.fields })

// Cleanup created profile subresources
for (const [res, id] of [['education', eduId], ['contacts', contactId], ['experiences', expId], ['certificates', certId]]) {
  if (id) {
    const del = await admin.raw('DELETE', `/v1/employees/${empId}/${res}/${id}`, undefined, `del-${res}-${S}`)
    rec('EMP-PROF-D-' + res, '员工档案子资源删除 ' + res, [200, 201, 204].includes(del.status), { status: del.status, code: del.body?.code, fields: del.body?.data?.fields })
  }
}

// 6. HR UI read-only check
const hrPage = await hr.ctx.newPage()
await hrPage.goto(BASE + '/hr/employees', { waitUntil: 'networkidle' })
const hrUi = await hrPage.evaluate(() => {
  const btns = [...document.querySelectorAll('button')].map((b) => (b.innerText || b.getAttribute('aria-label') || '').trim()).filter(Boolean)
  return { url: location.href, buttons: btns.filter((t) => /新增|导入|导出|归档|恢复/.test(t)), rows: document.querySelectorAll('.el-table__body tbody tr').length, alert: (document.querySelector('[role="alert"]')?.innerText || '').slice(0, 120) }
})
rec('EMP-HR-UI1', 'HR 员工列表页面不显示新增/导入/导出/归档按钮（UI 只读）', hrUi.url.includes('/hr/employees') && hrUi.rows > 0 && hrUi.buttons.length === 0, hrUi)
await hrPage.screenshot({ path: `${OUT}/hr-employee-list-readonly.png`, fullPage: false })
await hrPage.goto(BASE + `/hr/employees/${empId}`, { waitUntil: 'networkidle' })
const hrDetail = await hrPage.evaluate(() => ({ url: location.href, text: (document.querySelector('main')?.innerText || '').replace(/\s+/g, ' ').slice(0, 500), alert: document.querySelector('[role="alert"]')?.innerText || null, buttons: [...document.querySelectorAll('button')].map((b) => (b.innerText || '').trim()).filter((t) => /归档|恢复|编辑|新增/.test(t)) }))
rec('EMP-HR-UI2', 'HR 员工详情页可正常显示真实数据', hrDetail.url.includes(`/hr/employees/${empId}`) && hrDetail.text.includes(`AI_EMP_${S}`) && !hrDetail.alert, hrDetail)
await hrPage.close()

// 7. Admin detail page (BUG-0129)
const adminPage = await admin.ctx.newPage()
await adminPage.goto(BASE + `/hr/employees/${empId}`, { waitUntil: 'networkidle' })
const adminDetail = await adminPage.evaluate(() => ({ url: location.href, alert: document.querySelector('[role="alert"]')?.innerText || null, text: (document.querySelector('main')?.innerText || '').replace(/\s+/g, ' ').slice(0, 300) }))
rec('EMP-ADMIN-UI1', '管理员打开新员工详情页', !adminDetail.alert && adminDetail.text.includes(`AI_EMP_${S}`), adminDetail)
await adminPage.screenshot({ path: `${OUT}/BUG-0129-admin-employee-detail.png`, fullPage: false })
await adminPage.close()

await admin.ctx.close()
await hr.ctx.close()
fs.writeFileSync(OUT + '/module-employee-archive-profile.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 600))
await browser.close()
