// R25 Batch 10: targeted re-probes of easily testable historical defects.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, j, createRecorder, db } = require('./http-client.cjs')

const TD = '2026-12-25'
const dir = path.resolve(__dirname, '..')
const { rec, flush } = createRecorder(path.join(dir, 'batch10-historical-regressions.json'), {
  batch: 'historical-regressions-targeted',
  businessDate: TD,
})

async function main() {
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const admin = client(al.session)

  // BUG-0171: leave balance pending after approved-and-revoked request.
  const bal = await admin.get(`/v1/time/leave/balances?employment_id=2&as_of=${TD}`)
  const annual = (j(bal) ?? []).find(x => x.leaveTypeCode === 'ANNUAL') || (j(bal) ?? [])[0] || {}
  const case13 = db.one('SELECT id,status,effect_status FROM cases WHERE id=13')
  const proj13 = db.one('SELECT id,state,from_date,to_date,minutes,case_id FROM leave_request_projections WHERE case_id=13')
  const ledger = db.rows("SELECT id,account,quantity_minutes,effective_on,source_type,source_id FROM leave_ledger_entries WHERE employment_id=2 AND leave_type_id=1 ORDER BY id")
  const asOfLedger = ledger.filter(x => String(x.effective_on) <= TD)
  rec(
    'R25-HIST-0171-LEAVE-PENDING-PROJECTION',
    'BUG-0171',
    '已批准并正式撤销（Case effect REVERSED、projection REVOKED、净余额 7200/15 天）后当前业务日余额接口 pending 应为 0；实际仍为 2 天/reservedMinutes=960，复现历史 BUG-0171（净余额正确）',
    bal.status === 200 && case13?.effect_status === 'REVERSED' && proj13?.state === 'REVOKED' && Number(annual.availableMinutes) === 7200 && Number(annual.pending) === 0,
    { balances: { http: bal.status, annual, reservedMinutes: annual.reservedMinutes, pendingDays: annual.pending, balanceMinutes: annual.balanceMinutes, availableMinutes: annual.availableMinutes }, case13, projection: proj13, ledger, asOf: TD, asOfLedgerIds: asOfLedger.map(x => `${x.account}:${x.quantity_minutes}@${x.effective_on}`), rootCause: 'RELEASE(+960) 与 CONSUME(-960) 的 effective_on 为未来请假日期 2027-03-08；REVERSE(+960) 在撤销日 2026-12-25。按 as_of=2026-12-25 只计入 GRANT/RESERVE/REVERSE，reserved=960、released=0，LeaveEquation.pending=960，再按 480 分钟/天显示 2 天；API/UI 未按 REVERSE 冲减 pending。' },
  )

  // BUG-0170: recruitment candidate pagination and invalid parameter validation.
  const p1 = await admin.get('/v1/recruitment/candidates?page=1&page_size=1')
  const p2 = await admin.get('/v1/recruitment/candidates?page=2&page_size=1')
  const badSize = await admin.get('/v1/recruitment/candidates?page=1&page_size=999')
  const badPage = await admin.get('/v1/recruitment/candidates?page=0&page_size=1')
  const i1 = j(p1).items ?? []
  const i2 = j(p2).items ?? []
  const idOf = x => x.candidate_id ?? x.candidateId ?? x.id
  rec(
    'R25-HIST-0170-RECRUITMENT-PAGINATION',
    '',
    '候选人分页 page=1/page=2 且 page_size=1 时各返回 1 条、page 字段准确、total=2；page_size=999 与 page=0 均 422；历史 BUG-0170（分页参数无效恒返回 page1/size2）未复现',
    p1.status === 200 && p2.status === 200 && i1.length === 1 && i2.length === 1 && Number(j(p1).page) === 1 && Number(j(p2).page) === 2 && Number(j(p1).page_size) === 1 && Number(j(p1).total) === 2 && idOf(i1[0]) !== idOf(i2[0]) && badSize.status === 422 && badPage.status === 422,
    { page1: { http: p1.status, page: j(p1).page, page_size: j(p1).page_size, total: j(p1).total, items: i1.length, firstId: idOf(i1[0]) }, page2: { http: p2.status, page: j(p2).page, page_size: j(p2).page_size, total: j(p2).total, items: i2.length, firstId: idOf(i2[0]) }, badSize: { http: badSize.status, code: badSize.body?.code, reason: badSize.body?.data?.reason }, badPage: { http: badPage.status, code: badPage.body?.code, reason: badPage.body?.data?.reason } },
  )

  // BUG-0167: LINE_MANAGER dashboard and report run should not 500.
  const ml = await login('demo.manager')
  if (ml.status !== 200) throw new Error('manager login failed')
  const mgr = client(ml.session)
  const dash = await mgr.get(`/v1/reporting/dashboard?as_of=${TD}`)
  const run = await mgr.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD }, { idempotencyKey: newKey('r25-hist-0167') })
  const metrics = j(dash).metrics ?? []
  rec(
    'R25-HIST-0167-MANAGER-REPORTING',
    '',
    'LINE_MANAGER 仪表盘 200（指标均有状态）且报表运行 200，返回 4 条授权范围内数据；历史 BUG-0167（空列名 SQL 500）未复现',
    dash.status === 200 && metrics.length > 0 && metrics.every(m => typeof m.status === 'string') && run.status === 200 && Number(j(run).total) === 4 && (j(run).rows ?? []).length === 4,
    { dashboard: { http: dash.status, asOf: j(dash).asOf, freshnessState: j(dash).freshnessState, metricCount: metrics.length, headcount: metrics.find(m => m.code === 'headcount')?.value }, reportRun: { http: run.status, definition: 'WORKFORCE_HEADCOUNT', total: j(run).total, rows: (j(run).rows ?? []).length } },
  )

  flush({})
}

main().catch(e => {
  console.error('FATAL', e.message)
  flush({ error: e.message })
  process.exit(1)
})
