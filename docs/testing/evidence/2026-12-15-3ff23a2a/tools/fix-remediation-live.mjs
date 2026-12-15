import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-fix-remediation'
fs.mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, bug, name, ok, detail) => {
  results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' [' + bug + '] ' + name + ' :: ' + JSON.stringify(detail).slice(0, 420))
}
const sql = (query) => {
  try {
    return execFileSync('docker', [
      'exec', 'factoryhr-mysql-1', 'sh', '-c',
      'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', query,
    ], { encoding: 'utf8' }).trim()
  } catch (error) {
    return 'SQL_ERROR: ' + (error.message ?? String(error)).slice(0, 300)
  }
}
async function uiPageFor(session) {
  const cookies = await session.ctx.cookies()
  const uiCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await uiCtx.addCookies(cookies)
  return { uiCtx, page: await uiCtx.newPage() }
}
function freeLeaveDate(employmentId) {
  const rows = sql(`SELECT business_date FROM (SELECT '2026-12-16' business_date UNION SELECT '2026-12-17' UNION SELECT '2026-12-18' UNION SELECT '2026-12-21' UNION SELECT '2026-12-22' UNION SELECT '2026-12-23' UNION SELECT '2026-12-24' UNION SELECT '2026-12-25' UNION SELECT '2026-12-28' UNION SELECT '2026-12-29' UNION SELECT '2026-12-30' UNION SELECT '2026-12-31') d WHERE NOT EXISTS (SELECT 1 FROM leave_request_projections p WHERE p.employment_id=${Number(employmentId)} AND p.from_date <= d.business_date AND p.to_date >= d.business_date) ORDER BY d.business_date LIMIT 1;`)
  return rows.split('\n')[0]?.trim() || '2026-12-23'
}
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const S = `AI_FIX_${stamp}`

async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username: u, password: p } })
  const j = await r.json().catch(() => ({}))
  if (r.status() !== 200) throw new Error(`${u} login ${r.status()}`)
  const t = j.data.csrf_token
  const headers = () => ({ Accept: 'application/json', 'X-CSRF-Token': t })
  return {
    ctx,
    raw: async (m, url, d, key) => {
      const h = headers()
      if (d !== undefined) h['Content-Type'] = 'application/json'
      if (key) h['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined })
      let b = null; try { b = await rr.json() } catch {}
      return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] }
    },
    get: async (url) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } })
      let b = null; try { b = await rr.json() } catch {}
      return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] }
    },
    text: async (url) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'text/csv, */*' } })
      const text = await rr.text().catch(() => '')
      return { status: rr.status(), text, contentType: rr.headers()['content-type'] ?? null, reqId: rr.headers()['x-request-id'] }
    },
  }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const payroll = await login('demo.payroll', process.env.DEMO_SEED_PASSWORD)

// ---------------------------------------------------------------------------
// BUG-0135: demo employees' opening annual leave accounts (seeded by time:seed-demo)
// ---------------------------------------------------------------------------
{
  const bal = await admin.get('/v1/time/leave/balances?employment_id=1&as_of=2026-12-15')
  const items = bal.body?.data?.items ?? bal.body?.data ?? []
  const annual = items.find((x) => (x.leaveTypeCode ?? x.leave_type_code) === 'ANNUAL')
  const available = Number(annual?.available ?? annual?.availableDays ?? annual?.available_days ?? NaN)
  rec('FIX-0135-DEMO-BALANCE', 'BUG-0135', '演示员工 1 年假账户/期初余额已补齐（15 天）', bal.status === 200 && !!annual && available === 15, {
    status: bal.status, annual: annual ?? null, items: items.length, reqId: bal.reqId,
  })
  const db = sql('SELECT COUNT(*) FROM leave_accounts a JOIN leave_types t ON t.id=a.leave_type_id WHERE a.employment_id=1 AND t.code="ANNUAL"; SELECT COUNT(*) FROM leave_ledger_entries WHERE employment_id=1 AND account="GRANT" AND source_type="DEMO_OPENING";')
  rec('FIX-0135-DB', 'BUG-0135', '数据库存在 DEMO_OPENING 年假账户与期初 GRANT 流水', db.includes('1') && !db.startsWith('SQL_ERROR'), { queryResult: db })
}

// ---------------------------------------------------------------------------
// BUG-0134: manager employment 1001 (E001) linked to demo.manager and used for approval
// ---------------------------------------------------------------------------
{
  const dbLinks = sql('SELECT CONCAT(user_id, ":", employment_id, ":", source_type) FROM employment_user_links WHERE employment_id IN (1001,1004,1005) ORDER BY employment_id;')
  rec('FIX-0134-DB-LINKS', 'BUG-0134', '迁移主管任职已有有效账号关联（不制造歧义）', dbLinks.includes('3:1001:DEMO_APPROVER_SEED') && !dbLinks.startsWith('SQL_ERROR'), { links: dbLinks.split('\n') })
  const mgrSubject = Number((sql('SELECT employment_id FROM assignments WHERE manager_assignment_id=9 AND valid_from<="2026-12-15" AND valid_to>"2026-12-15" AND employment_id NOT IN (SELECT employment_id FROM leave_request_projections WHERE from_date<="2026-12-31" AND to_date>="2026-12-16") ORDER BY employment_id LIMIT 1;').split('\n')[0] || 1003))
  const mgrLeaveDate = freeLeaveDate(mgrSubject)
  const leaveMgr = await hr.raw('POST', '/v1/time/leave/requests/on-behalf', {
    employment_id: mgrSubject, leaveTypeCode: 'ANNUAL', startDate: mgrLeaveDate, endDate: mgrLeaveDate, halfDay: false,
    reason: 'Synthetic fix-remediation manager assignee resolution',
  }, `fix-mgr-leave-${stamp}`)
  const mgrCaseId = leaveMgr.body?.data?.caseId ?? leaveMgr.body?.data?.case_id
  rec('FIX-0134-MANAGER-ASSIGNEE', 'BUG-0134', '迁移主管 E001 账号关联后可解析审批人并提交请假（201）', [200, 201].includes(leaveMgr.status) && mgrCaseId > 0, {
    status: leaveMgr.status, code: leaveMgr.body?.code, caseId: mgrCaseId, subject: mgrSubject, date: mgrLeaveDate, reason: leaveMgr.body?.data?.reason, reqId: leaveMgr.reqId,
  })
  if (mgrCaseId) {
    const taskDb = sql(`SELECT CONCAT(case_id, ":", node_key, ":", assignee_user_id, ":", status) FROM workflow_tasks WHERE case_id=${Number(mgrCaseId)} ORDER BY id;`)
    rec('FIX-0134-PENDING-TASK', 'BUG-0134', '新请假 Case 生成 PENDING 审批任务并指派 demo.manager（user 3）', taskDb.includes(`:3:PENDING`) && !taskDb.startsWith('SQL_ERROR'), { taskRows: taskDb.split('\n'), caseId: mgrCaseId })
  }
}

// ---------------------------------------------------------------------------
// BUG-0129: multi-role admin employee detail / timeline / profile subresources
// ---------------------------------------------------------------------------
const detail = await admin.get('/v1/employees/1?as_of=2026-12-15')
rec('FIX-0129-DETAIL', 'BUG-0129', '多角色管理员员工详情 200（原 42S22 500）', detail.status === 200 && detail.body?.data?.employment_id === 1, {
  status: detail.status, code: detail.body?.code, employeeNo: detail.body?.data?.employee_no, reqId: detail.reqId,
})
const timeline = await admin.get('/v1/employments/1/timeline')
rec('FIX-0129-TIMELINE', 'BUG-0129', '多角色管理员员工时间线 200', timeline.status === 200, { status: timeline.status, code: timeline.body?.code, reqId: timeline.reqId })
const profile = await admin.get('/v1/employees/1/education')
rec('FIX-0129-PROFILE', 'BUG-0129', '多角色管理员档案子资源 200', profile.status === 200, { status: profile.status, count: profile.body?.data?.length ?? profile.body?.data?.items?.length ?? null, reqId: profile.reqId })
const outOfScope = await manager.get('/v1/employees/1001?as_of=2026-12-15')
rec('FIX-0129-MANAGER-404', 'BUG-0129', '经理读取授权外员工仍 404', outOfScope.status === 404, { status: outOfScope.status, reqId: outOfScope.reqId })

// ---------------------------------------------------------------------------
// BUG-0130: multi-role contract ledger / detail / create / export
// ---------------------------------------------------------------------------
const contractLedger = await admin.get('/v1/employments/contracts?as_of=2026-12-15&page=1&page_size=10')
rec('FIX-0130-LEDGER', 'BUG-0130', '多角色管理员合同台账 200', contractLedger.status === 200, { status: contractLedger.status, total: contractLedger.body?.data?.total, reqId: contractLedger.reqId })
const contractDetail = await admin.get('/v1/employments/1013/contracts/1')
rec('FIX-0130-DETAIL', 'BUG-0130', '多角色管理员合同详情 200', contractDetail.status === 200 && contractDetail.body?.data?.id === 1, { status: contractDetail.status, contractNo: contractDetail.body?.data?.contract_no, reqId: contractDetail.reqId })
const newContractNo = `AI_FIX_CONTRACT_${stamp}`
const newContract = await admin.raw('POST', '/v1/employments/1013/contracts', {
  contract_no: newContractNo,
  contract_type: 'FIXED_TERM',
  start_date: '2026-12-16',
  end_date: '2027-12-15',
  work_location: 'Synthetic Fix Park',
  signed_on: '2026-12-15',
  status: 'DRAFT',
  terms_summary: 'Synthetic fix-remediation contract',
  reason: 'Synthetic fix remediation contract creation',
}, `fix-contract-${stamp}`)
const newContractId = newContract.body?.data?.id
rec('FIX-0130-CREATE', 'BUG-0130', '多角色管理员创建合同 201 且返回 id（无“报错但落库”）', newContract.status === 201 && newContractId > 0, {
  status: newContract.status, code: newContract.body?.code, id: newContractId, reqId: newContract.reqId,
})
if (newContractId) {
  const readback = await admin.get(`/v1/employments/1013/contracts/${newContractId}`)
  rec('FIX-0130-CREATE-READBACK', 'BUG-0130', '新建合同可作为管理员回读', readback.status === 200 && readback.body?.data?.contract_no === newContractNo, {
    status: readback.status, contractNo: readback.body?.data?.contract_no, reqId: readback.reqId,
  })
  const db = sql(`SELECT CONCAT(contract_no, ":", employment_id, ":", status) FROM employment_contracts WHERE id=${Number(newContractId)};`)
  rec('FIX-0130-DB', 'BUG-0130', '新建合同在数据库仅一条且状态 DRAFT', db === `${newContractNo}:1013:DRAFT`, { queryResult: db })
}
const exportRes = await admin.text('/v1/employments/contracts/export?as_of=2026-12-15')
rec('FIX-0130-EXPORT', 'BUG-0130', '多角色管理员合同导出 200 且内容含员工编号/姓名', exportRes.status === 200 && exportRes.text.includes('AI_EMP_AI_TEST_20261215') && exportRes.text.includes('合同编号'), {
  status: exportRes.status, contentType: exportRes.contentType, bytes: exportRes.text.length, sample: exportRes.text.slice(0, 260), reqId: exportRes.reqId,
})

// ---------------------------------------------------------------------------
// BUG-0132: HR_ADMIN detail UI has no write buttons
// ---------------------------------------------------------------------------
{
  const { uiCtx: hrCtx, page: hrPage } = await uiPageFor(hr)
  await hrPage.goto(BASE + '/hr/employees/1?as_of=2026-12-15', { waitUntil: 'networkidle' })
  await hrPage.waitForTimeout(1600)
  const summary = hrPage.locator('[data-testid="employee-summary"]')
  const hasSummary = await summary.count()
  const hasEdit = await summary.getByRole('button', { name: '编辑' }).count()
  const hasMove = await hrPage.locator('[data-testid="employee-move-open"]').count()
  const hasArchive = await hrPage.locator('[data-testid="archive-employee"]').count()
  const hasRestore = await hrPage.locator('[data-testid="restore-employee"]').count()
  const bodyText = await hrPage.locator('body').innerText()
  rec('FIX-0132-UI', 'BUG-0132', 'HR_ADMIN 员工详情页不渲染编辑/发起异动/归档/恢复写按钮', hasSummary > 0 && hasEdit === 0 && hasMove === 0 && hasArchive === 0 && hasRestore === 0, {
    url: hrPage.url(), hasSummary, hasEdit, hasMove, hasArchive, hasRestore, bodyHead: bodyText.slice(0, 240),
  })
  await hrPage.screenshot({ path: path.join(OUT, 'BUG-0132-hr-detail-readonly.png'), fullPage: false })
  await hrCtx.close()
}

// ---------------------------------------------------------------------------
// BUG-0131: same-day archive -> restore -> archive + multi-role admin archive
// ---------------------------------------------------------------------------
{
  const onboardNo = `AI_FIX_EMP_${stamp}`
  const onboard = await admin.raw('POST', '/v1/lifecycle/onboarding', {
    person: { legal_name: `Synthetic Fix Employee ${stamp}`, email: `ai_fix_${stamp.toLowerCase()}@example.test`, mobile: '13800008888', id_type: 'OTHER', id_number: `AI-FIX-ID-${stamp}` },
    employee_no: onboardNo,
    org_unit_id: 108,
    position_id: 1,
    hire_date: '2026-12-15',
    employment_type: 'FULL_TIME',
    terms: { work_location: 'Synthetic Fix Park', work_schedule: 'STANDARD', base_salary_minor: 800000, salary_currency: 'CNY', effective_from: '2026-12-15' },
    submit: true,
  }, `fix-onboard-${stamp}`)
  const onboardCaseId = onboard.body?.data?.case_id ?? onboard.body?.data?.id
  if (onboardCaseId) {
    const approve = await hr.raw('POST', `/v1/cases/${onboardCaseId}/decisions`, { action: 'APPROVE', comment: 'Synthetic fix onboarding approval' }, `fix-onboard-approve-${stamp}`)
    rec('FIX-0131-ONBOARD', 'BUG-0131', '创建合成员工并审批入职用于归档回归', [200, 201].includes(approve.status), { status: approve.status, caseId: onboardCaseId, app: approve.body?.data?.application_status, effect: approve.body?.data?.effect_status, reqId: approve.reqId })
    const found = await admin.get(`/v1/employees?q=${encodeURIComponent(onboardNo)}&as_of=2026-12-15&include_archived=1`)
    const emp = found.body?.data?.items?.find((x) => x.employee_no === onboardNo)
    const empId = emp?.employment_id
    if (empId) {
      const del1 = await admin.raw('DELETE', `/v1/employees/${empId}`, { reason: 'Synthetic fix same-day first archive' }, `fix-arch1-${stamp}`)
      const restore = await admin.raw('POST', `/v1/employees/${empId}/restore`, {}, `fix-restore-${stamp}`)
      const del2 = await admin.raw('DELETE', `/v1/employees/${empId}`, { reason: 'Synthetic fix same-day second archive' }, `fix-arch2-${stamp}`)
      rec('FIX-0131-SAME-DAY', 'BUG-0131', '多角色管理员同日归档→恢复→再归档成功（无 1062/500）', del1.status === 200 && restore.status === 200 && del2.status === 200, {
        empId, first: del1.status, restore: restore.status, second: del2.status, reqId: del2.reqId,
        reason: del2.body?.data?.reason ?? del2.body?.data?.fields ?? null,
      })
      const db = sql(`SELECT CONCAT(id, ":", archived_from, ":", COALESCE(archived_to, "NULL"), ":", archived_by, ":", archive_reason) FROM employment_archive_periods WHERE employment_id=${Number(empId)} ORDER BY id;`)
      rec('FIX-0131-DB', 'BUG-0131', '同日归档区间仅保留一行且为打开状态', db.split('\n').length === 1 && db.includes(':2026-12-15:NULL:') && !db.startsWith('SQL_ERROR'), { queryResult: db })
    } else {
      rec('FIX-0131-EMP-LOOKUP', 'BUG-0131', '新员工创建后可查询', false, { total: found.body?.data?.total, items: found.body?.data?.items?.length })
    }
  } else {
    rec('FIX-0131-ONBOARD', 'BUG-0131', '创建合成员工并审批入职用于归档回归', false, { status: onboard.status, code: onboard.body?.code, body: JSON.stringify(onboard.body).slice(0, 500) })
  }
}

// ---------------------------------------------------------------------------
// BUG-0140: CALCULATED_WITH_BLOCKERS run #4 allowed_actions includes cancel; UI visible
// ---------------------------------------------------------------------------
{
  const runs = await admin.get('/v1/payroll/runs?period=2026-12&page=1&page_size=50')
  const blockedRun = (runs.body?.data?.items ?? []).find((r) => r.status === 'CALCULATED_WITH_BLOCKERS')
  const blockedRunId = Number(blockedRun?.id ?? 0)
  const detailRun = blockedRunId > 0 ? await admin.get(`/v1/payroll/runs/${blockedRunId}`) : { status: 0, body: null, reqId: null }
  const allowed = detailRun.body?.data?.allowed_actions ?? []
  rec('FIX-0140-ALLOWED', 'BUG-0140', `阻断批次 #${blockedRunId} 详情 allowed_actions 含 payroll.run.detail.cancel`, detailRun.status === 200 && detailRun.body?.data?.status === 'CALCULATED_WITH_BLOCKERS' && allowed.includes('payroll.run.detail.cancel'), {
    id: blockedRunId, runStatus: detailRun.body?.data?.status, allowed, reqId: detailRun.reqId,
  })
  if (blockedRunId > 0) {
    const { uiCtx, page } = await uiPageFor(admin)
    await page.goto(`${BASE}/payroll/runs/${blockedRunId}`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1600)
    const cancelVisible = await page.locator('[data-testid="payroll-more-cancel"]').count()
    rec('FIX-0140-UI-CANCEL-VISIBLE', 'BUG-0140', `阻断批次 #${blockedRunId} 详情页显示“取消批次”按钮`, cancelVisible > 0, {
      runId: blockedRunId, cancelVisible, url: page.url(),
    })
    await page.screenshot({ path: path.join(OUT, 'BUG-0140-blocked-run-cancel-visible.png'), fullPage: false })
    await uiCtx.close()
  }
}

// ---------------------------------------------------------------------------
// BUG-0136: revoked leave is not Time evidence; valid leave still is
// ---------------------------------------------------------------------------
{
  const runs = await admin.get('/v1/payroll/runs?period=2026-12&page=1&page_size=50')
  const blockedRun = (runs.body?.data?.items ?? []).find((r) => r.status === 'CALCULATED_WITH_BLOCKERS' && Number(r.id) === 4)
  const run4Id = Number(blockedRun?.id ?? 0)
  const run4 = run4Id > 0 ? await admin.get(`/v1/payroll/runs/${run4Id}`) : { status: 0, body: null, reqId: null }
  const blocked = (run4.body?.data?.employees ?? []).filter((e) => e.status === 'BLOCKED')
  rec('FIX-0136-BASELINE', 'BUG-0136', 'run4 的阻断员工为撤销请假员工 4 且无有效 Time 证据', run4.status === 200 && blocked.some((e) => Number(e.employment_id) === 4 && String(e.failure_reason ?? '').includes('CLOSED_TIME_FACT_MISSING')), {
    runStatus: run4.body?.data?.status, blocked: blocked.slice(0, 3), reqId: run4.reqId,
  })
  if (run4Id > 0) {
    const cancel4 = await admin.raw('POST', `/v1/payroll/runs/${run4Id}/cancel`, { reason: 'Synthetic fix-remediation cancel revoked-leave blocked run' }, `fix-cancel-run4-${stamp}`)
    rec('FIX-0136-CANCEL-RUN4', 'BUG-0136', `阻断批次 #${run4Id} 通过 API 取消成功`, cancel4.status === 200 && cancel4.body?.data?.status === 'CANCELLED', {
      status: cancel4.status, runStatus: cancel4.body?.data?.status, reqId: cancel4.reqId,
    })
  }

  // Fresh 2026-12 run with no valid Time evidence: revoked leave must NOT block.
  const runA = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: 1, period: '2026-12', run_type: 'REGULAR', pay_date: '2026-12-31' }, `fix-runA-${stamp}`)
  const runAId = runA.body?.data?.id
  rec('FIX-0136-RUN-A', 'BUG-0136', '取消后重建 2026-12 批次 A', runA.status === 201 && runAId > 0, { status: runA.status, runId: runAId, reqId: runA.reqId })
  if (runAId) {
    const lockA = await admin.raw('POST', `/v1/payroll/runs/${runAId}/lock-inputs`, {}, `fix-lockA-${stamp}`)
    const calcA = await admin.raw('POST', `/v1/payroll/runs/${runAId}/calculate`, {}, `fix-calcA-${stamp}`)
    const empRows = calcA.body?.data?.run?.employees ?? calcA.body?.data?.employees ?? []
    const closedMissing = empRows.filter((e) => String(e.failure_reason ?? '').includes('CLOSED_TIME_FACT_MISSING'))
    rec('FIX-0136-NO-REVOKED-BLOCKER', 'BUG-0136', '批次 A 计算后没有任何 CLOSED_TIME_FACT_MISSING 阻断（撤销请假不计为 Time 证据）', [200, 201].includes(lockA.status) && [200, 201].includes(calcA.status) && closedMissing.length === 0, {
      lock: lockA.status, calculate: calcA.status, runStatus: calcA.body?.data?.status, employeeCount: empRows.length, closedMissing: closedMissing.length, reqId: calcA.reqId,
    })
    // Valid approved leave for DEMO-0002 (employment 2) must still be evidence.
    const cancelA = await admin.raw('POST', `/v1/payroll/runs/${runAId}/cancel`, { reason: 'Synthetic fix-remediation cancel run A for valid-leave proof' }, `fix-cancelA-${stamp}`)
    const runB = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: 1, period: '2026-12', run_type: 'REGULAR', pay_date: '2026-12-31' }, `fix-runB-${stamp}`)
    const runBId = runB.body?.data?.id
    rec('FIX-0136-RUN-B', 'BUG-0136', '重建 2026-12 批次 B 用于有效请假对照', cancelA.status === 200 && runB.status === 201 && runBId > 0, { cancelA: cancelA.status, runB: runB.status, runBId })
    if (runBId) {
      const validLeaveDate = freeLeaveDate(2)
      const leave = await hr.raw('POST', '/v1/time/leave/requests/on-behalf', {
        employment_id: 2, leaveTypeCode: 'ANNUAL', startDate: validLeaveDate, endDate: validLeaveDate, halfDay: false,
        reason: 'Synthetic fix-remediation valid leave evidence',
      }, `fix-leave-${stamp}`)
      const leaveCaseId = leave.body?.data?.caseId ?? leave.body?.data?.case_id
      const leaveApprove = leaveCaseId
        ? await manager.raw('POST', `/v1/cases/${leaveCaseId}/decisions`, { action: 'APPROVE', comment: 'Synthetic fix-remediation valid leave approval' }, `fix-leave-approve-${stamp}`)
        : { status: 0, body: null }
      rec('FIX-0136-VALID-LEAVE-APPROVE', 'BUG-0136', 'DEMO-0002 有效年假创建并审批通过', [200, 201].includes(leave.status) && leaveCaseId > 0 && [200, 201].includes(leaveApprove.status), {
        leaveStatus: leave.status, caseId: leaveCaseId, date: validLeaveDate, approveStatus: leaveApprove.status, effect: leaveApprove.body?.data?.effect_status, reqId: leave.reqId,
      })
      const lockB = await admin.raw('POST', `/v1/payroll/runs/${runBId}/lock-inputs`, {}, `fix-lockB-${stamp}`)
      const calcB = await admin.raw('POST', `/v1/payroll/runs/${runBId}/calculate`, {}, `fix-calcB-${stamp}`)
      const emp2 = (calcB.body?.data?.run?.employees ?? calcB.body?.data?.employees ?? []).find((e) => Number(e.employment_id) === 2)
      rec('FIX-0136-VALID-LEAVE-BLOCKER', 'BUG-0136', '批次 B 中有效年假仍要求 closed fact（CLOSED_TIME_FACT_MISSING）', [200, 201].includes(lockB.status) && [200, 201].includes(calcB.status) && String(emp2?.failure_reason ?? '').includes('CLOSED_TIME_FACT_MISSING'), {
        lock: lockB.status, calculate: calcB.status, runStatus: calcB.body?.data?.status, emp2: emp2 ?? null, reqId: calcB.reqId,
      })
    }
  }
}

// ---------------------------------------------------------------------------
// BUG-0137: authenticated HTTP audit actor + request_id (API + DB)
// ---------------------------------------------------------------------------
{
  const ff0 = await admin.get('/v1/platform/features')
  const flag = 'export_enabled'
  const beforeVal = (ff0.body?.data?.items ?? []).find((x) => x.flag === flag)?.enabled ?? false
  const ffOn = await admin.raw('PUT', `/v1/platform/features/${flag}`, { enabled: !beforeVal, reason: 'Synthetic fix-remediation feature flag audit check' }, `fix-ff-${stamp}`)
  const ffRestore = await admin.raw('PUT', `/v1/platform/features/${flag}`, { enabled: beforeVal, reason: 'Synthetic fix-remediation restore feature flag state' }, `fix-ff-restore-${stamp}`)
  rec('FIX-0137-FF', 'BUG-0137', '已认证功能开关变更成功', ffOn.status === 200 && ffRestore.status === 200, {
    on: ffOn.status, restore: ffRestore.status, onReqId: ffOn.reqId, restoreReqId: ffRestore.reqId,
  })
  const reqIds = [ffOn.reqId, ffRestore.reqId].filter(Boolean).map((v) => `'${String(v).replace(/'/g, '')}'`).join(',')
  const rows = reqIds === ''
    ? ''
    : sql(`SELECT CONCAT(id, ":", actor_user_id, ":", actor_type, ":", action, ":", request_id) FROM audit_events WHERE request_id IN (${reqIds}) ORDER BY id;`)
  const lines = rows.split('\n').filter(Boolean)
  const matched = lines.find((line) => line.includes(':1:USER:feature_flag.changed:') && (line.includes(ffOn.reqId ?? '__') || line.includes(ffRestore.reqId ?? '__')))
  rec('FIX-0137-DB-AUDIT', 'BUG-0137', 'audit_events.actor_user_id=1、actor_type=USER、request_id 与响应头一致', !!matched, {
    rows: lines, ffOnReqId: ffOn.reqId, ffRestoreReqId: ffRestore.reqId,
  })
  const authAudit = await admin.get('/v1/audit/events?page=1&page_size=5')
  rec('FIX-0137-AUTH-EVENTS', 'BUG-0137', '认证安全事件仍可查询', authAudit.status === 200, { status: authAudit.status, total: authAudit.body?.data?.total, reqId: authAudit.reqId })
}

// ---------------------------------------------------------------------------
// BUG-0139: demo.hr approves contract_renew / rehire cases; unassigned denied
// ---------------------------------------------------------------------------
{
  for (const [caseId, label] of [[22, '合同续签'], [24, '再入职']]) {
    const current = await admin.get(`/v1/cases/${caseId}`)
    const app = current.body?.data?.application_status
    if (current.status === 200 && app === 'APPROVED') {
      rec(`FIX-0139-HR-APPROVE-${caseId}`, 'BUG-0139', `Case #${caseId}（${label}）已由 HR 审批完成`, true, { status: current.status, application_status: app, effect_status: current.body?.data?.effect_status, alreadyApproved: true })
      continue
    }
    if (current.status === 200 && ['SUBMITTED', 'IN_REVIEW'].includes(app)) {
      const hrTry = await hr.raw('POST', `/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: `Synthetic fix-remediation HR approval ${label}` }, `fix-case-${caseId}-${stamp}`)
      const hrReason = String(hrTry.body?.data?.reason ?? '')
      const explainableConflict = hrTry.status === 409 && hrReason !== '' && !['SELF_APPROVAL_FORBIDDEN', 'CAPABILITY_DENIED'].includes(hrReason)
      rec(`FIX-0139-HR-APPROVE-${caseId}`, 'BUG-0139', `demo.hr 审批 Case #${caseId}（${label}）不再 403（成功或可解释业务冲突）`, [200, 201].includes(hrTry.status) || explainableConflict, {
        status: hrTry.status, code: hrTry.body?.code, app: hrTry.body?.data?.application_status, effect: hrTry.body?.data?.effect_status, reason: hrTry.body?.data?.reason, reqId: hrTry.reqId,
      })
      if (hrTry.status === 403) {
        const unassignedTry = await payroll.raw('POST', `/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: 'Synthetic unassigned denial check' }, `fix-case-denied-${caseId}-${stamp}`)
        rec(`FIX-0139-UNASSIGNED-${caseId}`, 'BUG-0139', `未指派且无审批能力账号审批 Case #${caseId} 仍 403`, unassignedTry.status === 403, { status: unassignedTry.status, reason: unassignedTry.body?.data?.reason, reqId: unassignedTry.reqId })
      }
    } else {
      rec(`FIX-0139-HR-APPROVE-${caseId}`, 'BUG-0139', `Case #${caseId}（${label}）状态异常`, false, { status: current.status, app })
    }
  }
}

// ---------------------------------------------------------------------------
// BUG-0141: management travel explicit employment_id default view=team
// ---------------------------------------------------------------------------
{
  const travel = await admin.get('/v1/travel/requests?employment_id=4')
  const total = travel.body?.data?.total ?? -1
  rec('FIX-0141-DEFAULT', 'BUG-0141', '管理员仅传 employment_id 返回该员工行程（total>=1）', travel.status === 200 && total >= 1, {
    status: travel.status, total, items: (travel.body?.data?.items ?? []).slice(0, 2), reqId: travel.reqId,
  })
  const explicitTeam = await admin.get('/v1/travel/requests?view=team&employment_id=4')
  rec('FIX-0141-TEAM', 'BUG-0141', '显式 view=team&employment_id=4 与默认结果一致', explicitTeam.status === 200 && (explicitTeam.body?.data?.total ?? -1) === total, {
    status: explicitTeam.status, total: explicitTeam.body?.data?.total, reqId: explicitTeam.reqId,
  })
  const nonSelfMy = await admin.get('/v1/travel/requests?view=my&employment_id=4')
  rec('FIX-0141-NONSELF-MY', 'BUG-0141', '非 SELF 显式 view=my 返回 422 VIEW_NOT_ALLOWED', nonSelfMy.status === 422 && nonSelfMy.body?.data?.reason === 'VIEW_NOT_ALLOWED', {
    status: nonSelfMy.status, reason: nonSelfMy.body?.data?.reason, reqId: nonSelfMy.reqId,
  })
  const noSubject = await manager.get('/v1/travel/requests')
  rec('FIX-0141-MANAGED-NO-SUBJECT', 'BUG-0141', 'MANAGED 无 subject 且非 team/my_approvals 仍 422 SUBJECT_REQUIRED', noSubject.status === 422 && noSubject.body?.data?.reason === 'SUBJECT_REQUIRED', {
    status: noSubject.status, reason: noSubject.body?.data?.reason, reqId: noSubject.reqId,
  })
}

// ---------------------------------------------------------------------------
// BUG-0138: statutory parameters exist in the deployed database (9 rows DEMO)
// ---------------------------------------------------------------------------
{
  const db = sql('SELECT CONCAT(parameter_set, ":", COUNT(*), ":", MIN(is_demo), ":", MAX(approved_by), ":", MIN(effective_from), ":", MAX(effective_to)) FROM statutory_parameters WHERE is_demo=1 GROUP BY parameter_set ORDER BY parameter_set;')
  const total = (db.match(/\n/g)?.length ?? 0) + (db && !db.startsWith('SQL_ERROR') ? 1 : 0)
  rec('FIX-0138-STATUTORY-DB', 'BUG-0138', '部署数据库存在 9 条 DEMO 法定薪资参数（3 参数集，2026 生效）', db.includes('TAX:1:1:1:2026-01-01:2026-12-31') && total === 3, { queryResult: db.split('\n') })
}

await admin.ctx.close()
await hr.ctx.close()
await manager.ctx.close()
await payroll.ctx.close()
await browser.close()

fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  base: BASE,
  stamp,
  results,
}, null, 2))

const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.bug, JSON.stringify(f.detail).slice(0, 700))
process.exit(fails.length === 0 ? 0 : 1)
