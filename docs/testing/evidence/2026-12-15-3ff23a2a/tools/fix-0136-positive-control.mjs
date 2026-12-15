import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-fix-remediation'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, bug, name, ok, detail) => {
  results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' [' + bug + '] ' + name + ' :: ' + JSON.stringify(detail).slice(0, 480))
}
const sql = (query) => execFileSync('docker', [
  'exec', 'factoryhr-mysql-1', 'sh', '-c',
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', query,
], { encoding: 'utf8' }).trim()
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)

async function login(username, password) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  const j = await r.json()
  if (r.status() !== 200) throw new Error(`${username} login ${r.status()}`)
  const csrf = j.data.csrf_token
  return {
    ctx,
    raw: async (method, url, data, key) => {
      const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }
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
  }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const manager = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)

// 1. Approve the pending valid leave (case 29) through its assigned manager.
const taskRow = sql('SELECT CONCAT(case_id, ":", assignee_user_id, ":", status) FROM workflow_tasks WHERE case_id=29 ORDER BY id LIMIT 1;')
rec('FIX-0136-MANAGER-TASK', 'BUG-0136', '有效请假 Case #29 的审批任务指派 demo.manager（user 3）', taskRow === '29:3:PENDING', { taskRow })
const approve = await manager.raw('POST', '/v1/cases/29/decisions', { action: 'APPROVE', comment: 'Synthetic manager approval of valid leave' }, `fix-approve29-${stamp}`)
rec('FIX-0136-VALID-LEAVE-APPROVE', 'BUG-0136', 'DEMO-0002 有效年假由指派主管审批通过（200，不触发管理员覆核原因校验）', approve.status === 200 && approve.body?.data?.application_status === 'APPROVED', {
  status: approve.status, code: approve.body?.code, app: approve.body?.data?.application_status, effect: approve.body?.data?.effect_status, reason: approve.body?.data?.reason, reqId: approve.reqId,
})
const proj = sql('SELECT CONCAT(id, ":", employment_id, ":", state, ":", from_date, ":", to_date) FROM leave_request_projections WHERE case_id=29;')
const ledger = sql('SELECT CONCAT(account, ":", quantity_minutes, ":", effective_on) FROM leave_ledger_entries WHERE case_id=29 ORDER BY id;')
rec('FIX-0136-VALID-LEAVE-EFFECT', 'BUG-0136', '审批后请假投影 APPROVED 且产生净消费 CONSUME 流水', proj.includes(':2:APPROVED:') && ledger.includes('CONSUME:-480:'), { projection: proj, ledger: ledger.split('\n') })

// 2. Cancel the earlier calculated run #6, then create a fresh 2026-12 run
// whose lock/calculate happens AFTER the valid leave approval.
const cancel6 = await admin.raw('POST', '/v1/payroll/runs/6/cancel', { reason: 'Synthetic fix-remediation cancel run 6 for clean valid-leave run' }, `fix-cancel6-${stamp}`)
rec('FIX-0136-CANCEL-RUN6', 'BUG-0136', '取消已计算的批次 #6 以创建干净的对照批次', cancel6.status === 200 && cancel6.body?.data?.status === 'CANCELLED', {
  status: cancel6.status, runStatus: cancel6.body?.data?.status, reqId: cancel6.reqId,
})
const runC = await admin.raw('POST', '/v1/payroll/runs', { scheme_id: 1, period: '2026-12', run_type: 'REGULAR', pay_date: '2026-12-31' }, `fix-runC-${stamp}`)
const runCId = Number(runC.body?.data?.id ?? 0)
rec('FIX-0136-RUN-C', 'BUG-0136', '创建对照批次 C（2026-12）', runC.status === 201 && runCId > 0, { status: runC.status, runId: runCId, reqId: runC.reqId })
if (runCId > 0) {
  const lock = await admin.raw('POST', `/v1/payroll/runs/${runCId}/lock-inputs`, {}, `fix-lockC-${stamp}`)
  const calc = await admin.raw('POST', `/v1/payroll/runs/${runCId}/calculate`, {}, `fix-calcC-${stamp}`)
  const detail = await admin.get(`/v1/payroll/runs/${runCId}`)
  const employees = detail.body?.data?.employees ?? []
  const emp2 = employees.find((e) => Number(e.employment_id) === 2)
  const emp4 = employees.find((e) => Number(e.employment_id) === 4)
  const emp2BlockedByValidLeave = String(emp2?.failure_reason ?? '').includes('CLOSED_TIME_FACT_MISSING')
  const emp4BlockedByRevokedLeave = String(emp4?.failure_reason ?? '').includes('CLOSED_TIME_FACT_MISSING')
  rec('FIX-0136-VALID-LEAVE-BLOCKER', 'BUG-0136', '批次 C 中有效请假员工 2 仍被 CLOSED_TIME_FACT_MISSING 要求 closed fact', [200, 201].includes(lock.status) && [200, 201].includes(calc.status) && emp2BlockedByValidLeave, {
    lock: lock.status, calculate: calc.status, runId: runCId,
    runStatus: detail.body?.data?.status, employee2: emp2 ?? null, reqId: calc.reqId,
  })
  rec('FIX-0136-NO-REVOKED-BLOCKER', 'BUG-0136', '批次 C 中撤销请假员工 4 不再被 CLOSED_TIME_FACT_MISSING 阻断（且已正常计算）', emp4 !== undefined && !emp4BlockedByRevokedLeave && emp4?.status === 'CALCULATED', {
    runId: runCId, employee4: emp4 ?? null, allBlocked: employees.filter((e) => e.status === 'BLOCKED').map((e) => ({ employment_id: e.employment_id, failure_reason: e.failure_reason })),
  })
  const db = sql(`SELECT CONCAT(employment_id, ":", status, ":", LEFT(COALESCE(failure_reason, ""), 80)) FROM payroll_run_employees WHERE run_id=${runCId} AND employment_id IN (2,4) ORDER BY employment_id;`)
  rec('FIX-0136-DB-PROOF', 'BUG-0136', '数据库 payroll_run_employees 中员工 2 因有效请假被阻断、员工 4 未被撤销请假阻断', db.includes('2:BLOCKED:CLOSED_TIME_FACT_MISSING') && db.includes('4:CALCULATED:') && !db.split('\n').find((l) => l.startsWith('4:'))?.includes('CLOSED_TIME_FACT_MISSING'), {
    rows: db.split('\n'),
  })
}

await admin.ctx.close()
await manager.ctx.close()
await hr.ctx.close()
await browser.close()

const supplementPath = path.join(OUT, 'bug-0136-positive-control.json')
fs.writeFileSync(supplementPath, JSON.stringify({ generatedAt: new Date().toISOString(), base: BASE, stamp, results }, null, 2))

// Merge the corrected BUG-0136 results into evidence.json.
const evidencePath = path.join(OUT, 'evidence.json')
if (fs.existsSync(evidencePath)) {
  const evidence = JSON.parse(fs.readFileSync(evidencePath, 'utf8'))
  const replaceIds = new Set(results.map((r) => r.id))
  evidence.results = evidence.results.map((r) => replaceIds.has(r.id) ? results.find((s) => s.id === r.id) : r)
  // The previous vacuous NO-REVOKED-BLOCKER record was replaced above;
  // keep the supplemental run linked.
  evidence.supplemental = { file: 'bug-0136-positive-control.json', generatedAt: new Date().toISOString() }
  fs.writeFileSync(evidencePath, JSON.stringify(evidence, null, 2))
}

const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.bug, JSON.stringify(f.detail).slice(0, 700))
process.exit(fails.length === 0 ? 0 : 1)
