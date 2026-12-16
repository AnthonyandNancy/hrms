import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_FIX_${stamp}`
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

// ===== 1. Re-test OFFBOARD effect with final_payroll_waiver_reason supplied =====
// Employee 1013 remained PROBATION (effect FAILED on case 4), so re-request offboarding with waiver reason.
{
  const empSt = sql(`SELECT CONCAT(id,'|',status) FROM employments WHERE id=1013;`)
  rec('OFFBOARD-PRE-STATE', '', '前置：员工 1013 仍为试用期/在职（上一轮 effect FAILED 未改状态）', empSt === '1013|PROBATION', { empSt })
  // retry the failed effect first via /v1/effects/4/retry with correct payload? Retry has no payload; it will fail again with same payload.
  const retry = await admin.raw('POST', '/v1/effects/4/retry', {}, `fx-retry-${stamp}`)
  rec('OFFBOARD-RETRY-FAILED-EFFECT', 'BUG-0116', '重试失败 effect：仍为泛化 failure_reason 不可诊断（对比业务应提示 waiver reason）', retry.status === 202 || retry.status === 200, { status: retry.status, body: JSON.stringify(retry.body?.data).slice(0, 300), effectRow: sql(`SELECT CONCAT(status,'|',attempts,'|',failure_reason) FROM effects WHERE id=4;`) })
  // Create a fresh offboarding case with waiver reason provided
  const off = await admin.raw('POST', '/v1/lifecycle/offboardings', {
    employment_id: 1013, last_working_date: '2027-03-01', termination_type: 'RESIGNATION', reason_code: 'AI_TEST_RESIGN',
    final_payroll_required: false, final_payroll_waiver_reason: 'AI测试豁免最终薪资结算', checklist: [], submit: true,
  }, `fx-off-${stamp}`)
  const offCase = off.body?.data?.case_id
  rec('OFFBOARD-NEW-CASE', '', '带 final_payroll_waiver_reason 重新创建离职 Case 201', off.status === 201 && offCase > 0, { status: off.status, caseId: offCase, fields: off.body?.data?.fields })
  if (offCase) {
    const hrDec = await hr.raw('POST', `/v1/cases/${offCase}/decisions`, { action: 'APPROVE', comment: 'AI测试HR审批离职（含豁免理由）' }, `fx-off-dec-${stamp}`)
    const dd = hrDec.body?.data ?? {}
    rec('OFFBOARD-APPROVE-APPLIED', '', 'HR 审批离职 200 且 effect APPLIED', hrDec.status === 200 && dd.effect_status === 'APPLIED', { status: hrDec.status, effectStatus: dd.effect_status, applicationStatus: dd.application_status, reason: dd.reason, fields: dd.fields })
    const row = sql(`SELECT CONCAT(e.status,'|',DATE(e.termination_date),'|',DATE(e.valid_to)) FROM employments e WHERE e.id=1013;`)
    rec('OFFBOARD-DB-TERMINATED', '', '离职生效后 DB 状态 TERMINATED、终止日 2027-03-01', row.startsWith('TERMINATED|2027-03-01|'), { row })
    const assignmentState = sql(`SELECT CONCAT(id,'|',DATE(valid_to)) FROM assignments WHERE employment_id=1013 ORDER BY id DESC LIMIT 1;`)
    rec('OFFBOARD-DB-ASSIGNMENT-ENDED', '', '离职后任职记录 valid_to 变为 2027-03-02', assignmentState.endsWith('|2027-03-02'), { row: assignmentState })
  }
}

// ===== 2. Contract amend/terminate with correct payload shape (effective_date + changes) =====
{
  // existing contract id 1 for employment 2 is ACTIVE (created directly active)
  const ledger = await admin.get(`/v1/employments/contracts?as_of=${TD}&employment_id=2`)
  const contractId = (ledger.body?.data?.items ?? []).find((x) => Number(x.employment_id) === 2)?.id ?? 1
  rec('CONTRACT-PRE-LEDGER', '', '员工 2 合同台账可读并定位合同 ID', ledger.status === 200 && contractId > 0, { status: ledger.status, contractId, total: ledger.body?.data?.total })
  const amend = await admin.raw('POST', `/v1/employment-contracts/${contractId}/amendments`, {
    effective_date: '2027-01-01', reason: 'AI测试合同条款变更', changes: { work_location: '苏州', end_date: '2028-12-15', terms_summary: 'AI测试修订条款' },
  }, `fx-amend-${stamp}`)
  rec('CONTRACT-AMEND-VALID', '', '按契约提交合同变更（effective_date+changes）201/200', [200, 201].includes(amend.status), { status: amend.status, code: amend.body?.code, fields: amend.body?.data?.fields, reason: amend.body?.data?.reason, data: JSON.stringify(amend.body?.data).slice(0, 260) })
  const amendList = await admin.get(`/v1/employment-contracts/${contractId}/amendments`)
  rec('CONTRACT-AMEND-HISTORY', '', '合同变更历史可读且包含新变更', amendList.status === 200 && JSON.stringify(amendList.body?.data ?? {}).includes('苏州'), { status: amendList.status, count: amendList.body?.data?.items?.length })
  const term = await admin.raw('POST', `/v1/employment-contracts/${contractId}/terminate`, { effective_date: '2027-06-30', reason: 'AI测试合同提前终止' }, `fx-term-${stamp}`)
  rec('CONTRACT-TERMINATE-VALID', '', '合同终止（effective_date+reason）200', term.status === 200, { status: term.status, code: term.body?.code, fields: term.body?.data?.fields, reason: term.body?.data?.reason })
  const dbTerm = sql(`SELECT CONCAT(status,'|',IFNULL(DATE(terminated_on),'NULL')) FROM employment_contracts WHERE id=${Number(contractId)};`)
  rec('CONTRACT-TERMINATE-DB', '', '合同 DB 状态/终止日与操作一致', dbTerm === 'TERMINATED|2027-06-30', { row: dbTerm })
  // soft delete then restore (with idempotency key; reason)
  const softDel = await admin.raw('DELETE', `/v1/employment-contracts/${contractId}`, { reason: 'AI测试软删除合同' }, `fx-del-${stamp}`)
  const restore = await admin.raw('POST', `/v1/employment-contracts/${contractId}/restore`, {}, `fx-restore-${stamp}`)
  rec('CONTRACT-SOFTDELETE-RESTORE', '', '合同软删除 200 后可恢复 200', softDel.status === 200 && restore.status === 200, { delStatus: softDel.status, restoreStatus: restore.status, delCode: softDel.body?.code, restoreCode: restore.body?.code })
}

// ===== 3. Notice admin override with a non-requester admin/alternate approver =====
// The admin who creates+submits the notice is the requester, so admin override is blocked by self-approval SoD (correct).
// Verify: (a) admin non-requester override path using HR-created+submitted notice; (b) HR creator + HR approver should yield WORKFLOW_ASSIGNEE_UNRESOLVED (BUG-0108) or succeed.
{
  const hrNotice = await hr.raw('POST', '/v1/engagement/notices', { title: `AI_HR公告_${stamp}`, body: `AI HR 创建公告正文 ${stamp}`, audience: 'ALL', requires_ack: false, business_date: TD }, `fx-hn-c-${stamp}`)
  const hnId = hrNotice.body?.data?.id
  rec('NOTICE-HR-CREATE', '', 'HR 创建公告草稿 201', hrNotice.status === 201 && hnId > 0, { status: hrNotice.status, id: hnId })
  if (hnId) {
    const sub = await hr.raw('POST', `/v1/engagement/notices/${hnId}/submit`, {}, `fx-hn-sub-${stamp}`)
    rec('NOTICE-HR-SUBMIT-SELF', '', 'HR 提交自己创建的公告（单 HR 场景）201 或 409 指派失败', [201, 200, 409].includes(sub.status), { status: sub.status, code: sub.body?.code, reason: sub.body?.data?.reason, caseId: sub.body?.data?.case_id })
    // Admin (non-requester) override approve with long reason
    const ovShort = await admin.raw('POST', `/v1/engagement/notices/${hnId}/decision`, { action: 'APPROVE', comment: 'AI覆核', reason: 'short', business_date: TD }, `fx-hn-ovs-${stamp}`)
    rec('NOTICE-ADMIN-OVERRIDE-SHORT-422', 'BUG-0146', '管理员（非请求人）覆核短 reason 被 422 拒绝', ovShort.status === 422, { status: ovShort.status, fields: ovShort.body?.data?.fields, reason: ovShort.body?.data?.reason })
    const ovLong = await admin.raw('POST', `/v1/engagement/notices/${hnId}/decision`, { action: 'APPROVE', comment: 'AI管理员覆核公告', reason: 'AI管理员非请求人覆核公告的合法理由超过十字', business_date: TD }, `fx-hn-ovl-${stamp}`)
    rec('NOTICE-ADMIN-OVERRIDE-LONG-200', 'BUG-0146', '管理员（非请求人）覆核带合法 reason 成功 200', ovLong.status === 200, { status: ovLong.status, code: ovLong.body?.code, fields: ovLong.body?.data?.fields, reason: ovLong.body?.data?.reason, data: JSON.stringify(ovLong.body?.data).slice(0, 260) })
  }
}

// ===== 4. Workflow self-approval SoD on a fresh onboarding case by HR? Use admin onboarding then admin decide =====
{
  const obNo = `AI-SOD-${stamp}`.toUpperCase()
  const ob = await admin.raw('POST', '/v1/lifecycle/onboarding', { employee_no: obNo, person: { legal_name: `AI自审批测试_${stamp}` }, org_unit_id: 3, hire_date: '2027-02-01', employment_type: 'FULL_TIME', terms: { work_location: '上海', work_schedule: '标准工时' }, submit: true }, `fx-sod-onb-${stamp}`)
  const cid = ob.body?.data?.case_id
  rec('SOD-ONBOARD-CREATE', '', '管理员提交入职 Case 201', ob.status === 201 && cid > 0, { status: ob.status, caseId: cid })
  if (cid) {
    const dec = await admin.raw('POST', `/v1/cases/${cid}/decisions`, { action: 'APPROVE', comment: 'AI测试管理员自审批', reason: 'AI测试自审批理由超过十个字符' }, `fx-sod-dec-${stamp}`)
    rec('SOD-ADMIN-SELF-APPROVAL-409', '', '管理员审批本人提交 Case 被 409 SELF_APPROVAL_FORBIDDEN 拒绝', dec.status === 409, { status: dec.status, code: dec.body?.code, reason: dec.body?.data?.reason, fields: dec.body?.data?.fields })
  }
}

// ===== 5. Full employee search/filter combinations on seeded data =====
{
  const qComb = await admin.get(`/v1/employees?as_of=${TD}&q=DEMO-000&status=ACTIVE&page=1&page_size=100`)
  const ids = (qComb.body?.data?.items ?? []).map((x) => Number(x.id ?? x.employment_id))
  rec('EMP-COMBINED-QUERY', '', '员工组合查询 q=DEMO-000 status=ACTIVE 仅返回在职种子员工', qComb.status === 200 && ids.length > 0 && ids.every((x) => x >= 1 && x <= 6), { status: qComb.status, total: qComb.body?.data?.total, ids })
  const special = await admin.get(`/v1/employees?as_of=${TD}&q=${encodeURIComponent('%_SPECIAL\\')}`)
  rec('EMP-SPECIAL-QUERY-SAFE', '', '员工搜索含特殊字符 %/_ 不含 SQL 错误或 500', special.status === 200, { status: special.status, total: special.body?.data?.total })
  const qSpace = await admin.get(`/v1/employees?as_of=${TD}&q=${encodeURIComponent('   ')}`)
  rec('EMP-SPACE-QUERY', '', '员工搜索纯空格按未筛选处理返回 18 条', qSpace.status === 200 && Number(qSpace.body?.data?.total) === 18, { status: qSpace.status, total: qSpace.body?.data?.total })
  const pageSizeBad = await admin.get(`/v1/employees?as_of=${TD}&page_size=1000`)
  const pageBad = await admin.get(`/v1/employees?as_of=${TD}&page=0`)
  rec('EMP-PAGINATION-INVALID', '', '员工分页越界参数被 422 拒绝', pageSizeBad.status === 422 && pageBad.status === 422, { pageSizeBad: pageSizeBad.status, pageBad: pageBad.status })
}

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp: S, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch3c-people-lifecycle-notice-retests.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
for (const s of [admin, hr]) await s.ctx.close()
await browser.close()
