import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_PPL_${stamp}`
const TD = '2026-12-16'
fs.mkdirSync(OUT, { recursive: true })
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 520)) }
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

// 1. Employee timeline (correct endpoint /v1/employments/{id}/timeline)
for (const [label, url] of [['ADMIN', `/v1/employments/2/timeline?as_of=${TD}`], ['HR', `/v1/employments/2/timeline?as_of=${TD}`]]) {
  const s = label === 'ADMIN' ? admin : hr
  const r = await s.get(url)
  rec(`EMP-TIMELINE-${label}`, 'BUG-0129', `${label} 读取员工任职时间线 200`, r.status === 200, { status: r.status, items: r.body?.data?.items?.length ?? r.body?.data?.length })
}
const tlNoAsOf = await admin.get('/v1/employments/2/timeline')
rec('EMP-TIMELINE-DEFAULT-DATE', '', '时间线不带 as_of 使用业务日返回 200', tlNoAsOf.status === 200, { status: tlNoAsOf.status })

// 2. Profile subresources with correct payloads + retire requires body {reason, effective_from}
const eduCreate = await admin.raw('POST', '/v1/employees/2/education', { school: `AI测试大学_${stamp}`, degree: 'BACHELOR', major: '计算机', start_date: '2015-09-01', end_date: '2019-06-30' }, `p-edu-c-${stamp}`)
const eduId = eduCreate.body?.data?.id
rec('EMP2-EDU-CREATE', '', '教育经历创建 201', eduCreate.status === 201 && eduId > 0, { status: eduCreate.status, id: eduId })
if (eduId) {
  const eduUpd = await admin.raw('PATCH', `/v1/employees/2/education/${eduId}`, { school: `AI测试大学_更新_${stamp}` }, `p-edu-u-${stamp}`)
  rec('EMP2-EDU-UPDATE', '', '教育经历编辑 200', eduUpd.status === 200, { status: eduUpd.status })
  const eduRetire = await admin.raw('DELETE', `/v1/employees/2/education/${eduId}`, { reason: 'AI测试退役经历', effective_from: TD }, `p-edu-d-${stamp}`)
  rec('EMP2-EDU-RETIRE', '', '教育经历带 reason/effective_from 退役 200', eduRetire.status === 200, { status: eduRetire.status, code: eduRetire.body?.code, fields: eduRetire.body?.data?.fields })
  const eduList = await admin.get('/v1/employees/2/education?as_of=' + TD)
  rec('EMP2-EDU-RETIRED-HIDDEN', '', '退役后教育经历不再作为当前有效记录展示', eduList.status === 200 && !(eduList.body?.data?.items ?? []).some((x) => Number(x.id) === Number(eduId) && !x.superseded_at && !x.valid_to), { items: eduList.body?.data?.items?.length })
}
const contactCreate = await admin.raw('POST', '/v1/employees/2/contacts', { name: `AI联系人_${stamp}`, relationship: 'SPOUSE', phone: '13800000000', email: `c_${stamp}@example.test`, is_emergency: true }, `p-con-c-${stamp}`)
const contactId = contactCreate.body?.data?.id
rec('EMP2-CONTACT-CREATE', '', '紧急联系人创建 201', contactCreate.status === 201 && contactId > 0, { status: contactCreate.status, id: contactId, fields: contactCreate.body?.data?.fields })
if (contactId) {
  const conRetire = await admin.raw('DELETE', `/v1/employees/2/contacts/${contactId}`, { reason: 'AI测试退役联系人', effective_from: TD }, `p-con-d-${stamp}`)
  rec('EMP2-CONTACT-RETIRE', '', '紧急联系人带 reason 退役 200', conRetire.status === 200, { status: conRetire.status })
}
const expCreate = await admin.raw('POST', '/v1/employees/2/experiences', { company: `AI前公司_${stamp}`, title: '工程师', start_date: '2019-07-01', end_date: '2025-12-31' }, `p-exp-c-${stamp}`)
const expId = expCreate.body?.data?.id
rec('EMP2-EXP-CREATE', '', '工作经历创建 201', expCreate.status === 201 && expId > 0, { status: expCreate.status, id: expId })
if (expId) {
  const expRetire = await admin.raw('DELETE', `/v1/employees/2/experiences/${expId}`, { reason: 'AI测试退役经历', effective_from: TD }, `p-exp-d-${stamp}`)
  rec('EMP2-EXP-RETIRE', '', '工作经历带 reason 退役 200', expRetire.status === 200, { status: expRetire.status })
}
const certCreate = await admin.raw('POST', '/v1/employees/2/certificates', { certificate_type: `AI资格证_${stamp}`, certificate_no: `CERT-${stamp}`, issuer: 'AI认证机构', issued_on: '2024-01-01', expires_on: '2027-01-01' }, `p-cert-c-${stamp}`)
const certId = certCreate.body?.data?.id
rec('EMP2-CERT-CREATE', '', '员工证照创建 201', certCreate.status === 201 && certId > 0, { status: certCreate.status, id: certId, fields: certCreate.body?.data?.fields })
if (certId) {
  const certRetire = await admin.raw('DELETE', `/v1/employees/2/certificates/${certId}`, { reason: 'AI测试退役证照', effective_from: TD }, `p-cert-d-${stamp}`)
  rec('EMP2-CERT-RETIRE', '', '证照带 reason 退役 200', certRetire.status === 200, { status: certRetire.status })
}
// change request create + submit + manager/hr decision
const crCreate = await admin.raw('POST', '/v1/employees/2/change_requests', { reason: 'AI测试档案变更申请', diff: { resource: 'contacts', change_type: 'UPDATE', changes: { name: 'AI变更联系人' } } }, `p-cr-c-${stamp}`)
const crId = crCreate.body?.data?.id
rec('EMP2-CHANGE-REQUEST-CREATE', '', '员工档案变更申请创建 201', crCreate.status === 201 && crId > 0, { status: crCreate.status, id: crId, fields: crCreate.body?.data?.fields })
if (crId) {
  const crSubmit = await admin.raw('POST', `/v1/employees/2/change_requests/${crId}/submit`, {}, `p-cr-sub-${stamp}`)
  rec('EMP2-CHANGE-REQUEST-SUBMIT', '', '员工档案变更申请提交 200/201 并生成 Case', [200, 201].includes(crSubmit.status), { status: crSubmit.status, data: JSON.stringify(crSubmit.body?.data).slice(0, 280), fields: crSubmit.body?.data?.fields })
}

// 3. Contract lifecycle with valid contract_type FIXED_TERM and agreed_salary_cents
const conCreate = await admin.raw('POST', '/v1/employments/2/contracts', {
  contract_no: `AI-CT-${stamp}`, contract_type: 'FIXED_TERM', start_date: TD, end_date: '2027-12-15', probation_end_date: '2027-03-15', agreed_salary_cents: 900000, agreed_currency: 'CNY', work_location: '上海', terms_summary: 'AI测试合同',
}, `p-con-c-${stamp}`)
const conId = conCreate.body?.data?.id
rec('CON2-CREATE', 'BUG-0130', '管理员创建合同 201 且落库（多角色无 404）', conCreate.status === 201 && conId > 0, { status: conCreate.status, id: conId, code: conCreate.body?.code, fields: conCreate.body?.data?.fields, reason: conCreate.body?.data?.reason })
const conDup = await admin.raw('POST', '/v1/employments/2/contracts', { contract_no: `AI-CT-${stamp}`, contract_type: 'FIXED_TERM', start_date: TD, end_date: '2027-12-15' }, `p-con-dup-${stamp}`)
rec('CON2-DUP-NO', '', '重复合同号被 409 拒绝', conDup.status === 409, { status: conDup.status, code: conDup.body?.code })
const conBad = await admin.raw('POST', '/v1/employments/2/contracts', { contract_no: `AI-CTBAD-${stamp}`, contract_type: 'FIXED_TERM', start_date: '2027-12-15', end_date: '2026-12-16' }, `p-con-bad-${stamp}`)
rec('CON2-DATE-INVERTED', '', '合同起止倒置被 422 拒绝', conBad.status === 422, { status: conBad.status })
if (conId) {
  const dbCon = sql(`SELECT CONCAT(contract_no,'|',contract_type,'|',status,'|',DATE(start_date),'|',DATE(end_date)) FROM employment_contracts WHERE id=${Number(conId)};`)
  rec('CON2-DB', '', '合同 DB 行与请求一致', dbCon === `AI-CT-${stamp}|FIXED_TERM|DRAFT|${TD}|2027-12-15`, { row: dbCon })
  const detail = await admin.get(`/v1/employments/2/contracts/${conId}?as_of=${TD}`)
  rec('CON2-DETAIL', 'BUG-0130', '管理员读取合同详情 200', detail.status === 200, { status: detail.status, contractNo: detail.body?.data?.contract_no })
  const ledger = await admin.get(`/v1/employments/contracts?as_of=${TD}`)
  rec('CON2-LEDGER-HAS-CONTRACT', 'BUG-0130', '合同台账包含新建合同且不 404', ledger.status === 200 && JSON.stringify(ledger.body?.data ?? {}).includes(`AI-CT-${stamp}`), { status: ledger.status, total: ledger.body?.data?.total })
  const act = await admin.raw('POST', `/v1/employment-contracts/${conId}/activate`, { effective_from: TD, reason: 'AI测试合同激活' }, `p-con-act-${stamp}`)
  rec('CON2-ACTIVATE', '', '合同激活 200', act.status === 200, { status: act.status, code: act.body?.code, fields: act.body?.data?.fields, reason: act.body?.data?.reason })
  const amend = await admin.raw('POST', `/v1/employment-contracts/${conId}/amendments`, { effective_from: '2027-01-01', agreed_salary_cents: 950000, reason: 'AI测试合同变更' }, `p-con-amend-${stamp}`)
  rec('CON2-AMEND', '', '合同变更 201/200', [200, 201].includes(amend.status), { status: amend.status, fields: amend.body?.data?.fields, reason: amend.body?.data?.reason })
  const term = await admin.raw('POST', `/v1/employment-contracts/${conId}/terminate`, { effective_date: '2027-03-31', reason: 'AI测试合同终止' }, `p-con-term-${stamp}`)
  rec('CON2-TERMINATE', '', '合同终止 200', term.status === 200, { status: term.status, code: term.body?.code, fields: term.body?.data?.fields, reason: term.body?.data?.reason })
}
// contract renewal case for employee 2 (using lifecycle/contract-renewals or lifecycle.rehire) -> test BUG-0142
const renewal = await admin.raw('POST', '/v1/lifecycle/contract-renewals', { employment_id: 2, effective_date: '2027-01-01', effective_to: '2028-12-31', employment_type: 'FIXED_TERM', seniority_rule: 'PRESERVE_ORIGINAL', terms: { work_location: '上海', work_schedule: '标准工时', base_salary_minor: 950000, salary_currency: 'CNY' } }, `p-renew-${stamp}`)
const renewCase = renewal.body?.data?.case_id
rec('CON2-RENEWAL-CREATE', 'BUG-0142', '创建合同续签 Case 201', renewal.status === 201 && renewCase > 0, { status: renewal.status, caseId: renewCase, fields: renewal.body?.data?.fields, reason: renewal.body?.data?.reason })
if (renewCase) {
  const dec = await hr.raw('POST', `/v1/cases/${renewCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批续签' }, `p-renew-dec-${stamp}`)
  const dd = dec.body?.data ?? {}
  rec('CON2-RENEWAL-APPROVE-APPLIED', 'BUG-0142', 'HR 审批续签 Case 200 且 effect APPLIED（无版本唯一键冲突）', dec.status === 200 && dd.effect_status === 'APPLIED', { status: dec.status, applicationStatus: dd.application_status, effectStatus: dd.effect_status, reason: dd.reason, fields: dd.fields })
}

// 4. Onboarding full: create with terms + Idempotency-Key -> case -> HR approve -> DB employee; then transfer case; offboard case
const empNo = `AI-ONB2-${stamp}`
const onboardBody = { employee_no: empNo, person: { legal_name: `AI入职测试_${stamp}`, email: `ai_onb2_${stamp}@example.test` }, org_unit_id: 3, manager_employment_id: 1, hire_date: '2027-01-04', employment_type: 'FULL_TIME', terms: { work_location: '上海', work_schedule: '标准工时', base_salary_minor: 800000, salary_currency: 'CNY' }, submit: true }
const onboard = await admin.raw('POST', '/v1/lifecycle/onboarding', onboardBody, `p-onb-${stamp}`)
const onboardIdem = await admin.raw('POST', '/v1/lifecycle/onboarding', onboardBody, `p-onb-${stamp}`)
const obCase = onboard.body?.data?.case_id
rec('LC2-ONBOARD-CREATE', '', '入职申请带 terms 创建 201 且生成 Case', onboard.status === 201 && obCase > 0, { status: onboard.status, caseId: obCase, code: onboard.body?.code, fields: onboard.body?.data?.fields, reason: onboard.body?.data?.reason })
rec('LC2-ONBOARD-IDEMPOTENT-REPLAY', '', '同 Idempotency-Key 重放返回 200 且 case_id 相同、不重复建 Case', onboardIdem.status === 200 && onboardIdem.body?.data?.case_id === obCase, { replayStatus: onboardIdem.status, replayedHeader: onboardIdem.replayed, caseId: onboardIdem.body?.data?.case_id })
if (obCase) {
  const adminSelf = await admin.raw('POST', `/v1/cases/${obCase}/decisions`, { action: 'APPROVE', comment: 'AI管理员自审批应被拒' }, `p-onb-self-${stamp}`)
  rec('LC2-SELF-APPROVAL-409', '', '管理员审批本人提交 Case 被 409 拒绝', adminSelf.status === 409, { status: adminSelf.status, code: adminSelf.body?.code, reason: adminSelf.body?.data?.reason })
  const hrDec = await hr.raw('POST', `/v1/cases/${obCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批入职' }, `p-onb-hr-${stamp}`)
  const hd = hrDec.body?.data ?? {}
  rec('LC2-ONBOARD-APPROVE', '', 'HR 审批入职 200 且 effect APPLIED', hrDec.status === 200 && hd.effect_status === 'APPLIED', { status: hrDec.status, applicationStatus: hd.application_status, effectStatus: hd.effect_status, reason: hd.reason, fields: hd.fields })
  const newEmpRow = sql(`SELECT CONCAT(id,'|',employee_no,'|',status,'|',DATE(hire_date)) FROM employments WHERE employee_no='${empNo}';`)
  const newEmpId = newEmpRow.split('|')[0]
  rec('LC2-ONBOARD-DB-EMPLOYEE', '', '数据库生成新员工 PROBATION 且入职日 2027-01-04', newEmpRow.includes(`|${empNo}|PROBATION|2027-01-04`), { row: newEmpRow })
  if (newEmpId) {
    // transfer case
    const tr = await admin.raw('POST', '/v1/lifecycle/transfers', { employment_id: Number(newEmpId), org_unit_id: 4, effective_date: '2027-02-01', reason: 'AI测试调岗' }, `p-tr-${stamp}`)
    const trCase = tr.body?.data?.case_id
    rec('LC2-TRANSFER-CREATE', '', '调岗异动申请创建 201 生成 Case', tr.status === 201 && trCase > 0, { status: tr.status, caseId: trCase, fields: tr.body?.data?.fields })
    if (trCase) {
      const trDec = await hr.raw('POST', `/v1/cases/${trCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批调岗' }, `p-tr-dec-${stamp}`)
      rec('LC2-TRANSFER-APPROVE', '', 'HR 审批调岗 200 且 effect APPLIED', trDec.status === 200 && (trDec.body?.data?.effect_status === 'APPLIED'), { status: trDec.status, effectStatus: trDec.body?.data?.effect_status, reason: trDec.body?.data?.reason })
    }
    // offboard case on newly created employee (effective 2027-03-01)
    const off = await admin.raw('POST', '/v1/lifecycle/offboardings', { employment_id: Number(newEmpId), last_working_date: '2027-03-01', termination_type: 'RESIGNATION', reason_code: 'AI_TEST_RESIGN', final_payroll_required: false, submit: true }, `p-off-${stamp}`)
    const offCase = off.body?.data?.case_id
    rec('LC2-OFFBOARD-CREATE', '', '离职异动创建 201 生成 Case', off.status === 201 && offCase > 0, { status: off.status, caseId: offCase, fields: off.body?.data?.fields })
    if (offCase) {
      const offDec = await hr.raw('POST', `/v1/cases/${offCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批离职' }, `p-off-dec-${stamp}`)
      rec('LC2-OFFBOARD-APPROVE', '', 'HR 审批离职 200 且 effect APPLIED', offDec.status === 200 && (offDec.body?.data?.effect_status === 'APPLIED'), { status: offDec.status, effectStatus: offDec.body?.data?.effect_status, reason: offDec.body?.data?.reason })
      const offRow = sql(`SELECT CONCAT(status,'|',DATE(termination_date),'|',DATE(valid_to)) FROM employments WHERE id=${Number(newEmpId)};`)
      rec('LC2-OFFBOARD-DB', '', '离职生效后 DB 状态 TERMINATED 且终止日期正确', offRow.startsWith('TERMINATED|2027-03-01|'), { row: offRow })
    }
  }
}

// 5. Notice create/submit/HR approve/publish/manager read/Retract
const noticeBody = `AI测试公告正文第一段。\n第二段中文内容。${stamp}`
const notice = await admin.raw('POST', '/v1/engagement/notices', { title: `AI测试公告_${stamp}`, body: noticeBody, audience: 'ALL', requires_ack: true, business_date: TD }, `p-not-c-${stamp}`)
const noticeId = notice.body?.data?.id
rec('NOTICE2-CREATE', '', '公告草稿创建 201', notice.status === 201 && noticeId > 0, { status: notice.status, id: noticeId, fields: notice.body?.data?.fields })
if (noticeId) {
  const rev = await admin.get(`/v1/engagement/notices/${noticeId}/revisions`)
  rec('NOTICE2-REVISIONS', 'BUG-0004', '公告版本历史可读 200（中文正文不 500）', rev.status === 200, { status: rev.status, count: rev.body?.data?.items?.length ?? rev.body?.data?.length })
  const submit = await admin.raw('POST', `/v1/engagement/notices/${noticeId}/submit`, {}, `p-not-sub-${stamp}`)
  const noticeCase = submit.body?.data?.case_id ?? submit.body?.data?.approval_case_id
  rec('NOTICE2-SUBMIT', '', '公告提交审批 200/201 并生成审批 Case', [200, 201].includes(submit.status), { status: submit.status, caseId: noticeCase, fields: submit.body?.data?.fields })
  // HR decides (assignee path) or admin override with reason
  const hrDec = await hr.raw('POST', `/v1/engagement/notices/${noticeId}/decision`, { action: 'APPROVE', comment: 'AI测试HR审批公告', business_date: TD }, `p-not-hrdec-${stamp}`)
  rec('NOTICE2-HR-DECISION', '', 'HR 审批公告 200', hrDec.status === 200, { status: hrDec.status, code: hrDec.body?.code, fields: hrDec.body?.data?.fields, reason: hrDec.body?.data?.reason })
  const pub = await hr.raw('POST', `/v1/engagement/notices/${noticeId}/publish`, { business_date: TD, reason: 'AI测试发布公告' }, `p-not-pub-${stamp}`)
  rec('NOTICE2-PUBLISH', '', 'HR 发布公告 200', pub.status === 200, { status: pub.status, code: pub.body?.code, statusValue: pub.body?.data?.status, fields: pub.body?.data?.fields, reason: pub.body?.data?.reason })
  const mgrRead = await mgr.get(`/v1/engagement/notices/${noticeId}`)
  rec('NOTICE2-MANAGER-READ', '', '经理可读已发布公告 200', mgrRead.status === 200, { status: mgrRead.status, title: mgrRead.body?.data?.title })
  const ack = await mgr.raw('POST', `/v1/engagement/notices/${noticeId}/acknowledge`, {}, `p-not-ack-${stamp}`)
  rec('NOTICE2-MANAGER-ACK', '', '经理确认已读 200', ack.status === 200, { status: ack.status, code: ack.body?.code })
  const reads = await hr.get(`/v1/engagement/notices/${noticeId}/reads`)
  rec('NOTICE2-READS', '', '公告阅读记录可读 200', reads.status === 200, { status: reads.status, total: reads.body?.data?.total ?? reads.body?.data?.items?.length })
  const retract = await hr.raw('POST', `/v1/engagement/notices/${noticeId}/retract`, { reason: 'AI测试撤回公告', business_date: TD }, `p-not-ret-${stamp}`)
  rec('NOTICE2-RETRACT', '', 'HR 撤回公告 200', retract.status === 200, { status: retract.status, code: retract.body?.code, statusValue: retract.body?.data?.status, fields: retract.body?.data?.fields })
  const mgrAfterRetract = await mgr.get(`/v1/engagement/notices/${noticeId}`)
  rec('NOTICE2-RETRACTED-HIDDEN-MGR', '', '撤回后经理不可再读该公告（404/403）', [403, 404].includes(mgrAfterRetract.status), { status: mgrAfterRetract.status })
}

// 6. Admin override notice: create+submit, then admin (non-assignee) decision short/long reason
const n2 = await admin.raw('POST', '/v1/engagement/notices', { title: `AI覆核公告_${stamp}`, body: `AI覆核公告正文${stamp}`, audience: 'ALL', requires_ack: false, business_date: TD }, `p-not2-c-${stamp}`)
const n2Id = n2.body?.data?.id
if (n2Id) {
  await admin.raw('POST', `/v1/engagement/notices/${n2Id}/submit`, {}, `p-not2-sub-${stamp}`)
  const shortOv = await admin.raw('POST', `/v1/engagement/notices/${n2Id}/decision`, { action: 'APPROVE', comment: 'AI覆核短理由', reason: 'short', business_date: TD }, `p-not2-short-${stamp}`)
  rec('NOTICE2-OVERRIDE-SHORT-422', 'BUG-0146', '管理员非指派人覆核缺足够 reason 被 422 拒绝', shortOv.status === 422, { status: shortOv.status, code: shortOv.body?.code, reason: shortOv.body?.data?.reason, fields: shortOv.body?.data?.fields })
  const longOv = await admin.raw('POST', `/v1/engagement/notices/${n2Id}/decision`, { action: 'APPROVE', comment: 'AI覆核', reason: 'AI管理员覆核公告合法理由超过十个字符', business_date: TD }, `p-not2-long-${stamp}`)
  rec('NOTICE2-OVERRIDE-LONG-200', 'BUG-0146', '管理员非指派人覆核携带合法 reason 成功 200', longOv.status === 200, { status: longOv.status, code: longOv.body?.code, fields: longOv.body?.data?.fields, reason: longOv.body?.data?.reason })
}

// 7. Workflow approve with admin override reason on generic case? Check case decisions contract & timeline
const cases = await admin.get(`/v1/cases?page=1&page_size=20`)
rec('WF-CASES-LIST', '', 'Case 列表分页可读 200', cases.status === 200, { status: cases.status, total: cases.body?.data?.total, count: cases.body?.data?.items?.length })
const tasks = await hr.get('/v1/tasks/my')
rec('WF-TASKS-MY-HR', '', 'HR 我的待办接口 200', tasks.status === 200, { status: tasks.status, total: tasks.body?.data?.total ?? tasks.body?.data?.items?.length })
const wfTpls = await admin.get('/v1/workflow/templates')
rec('WF-TEMPLATES-LIST', '', '流程模板列表 200', wfTpls.status === 200, { status: wfTpls.status, total: wfTpls.body?.data?.total ?? wfTpls.body?.data?.items?.length })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch3b-people-contract-lifecycle-fixed.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr, mgr]) await s.ctx.close()
await browser.close()
