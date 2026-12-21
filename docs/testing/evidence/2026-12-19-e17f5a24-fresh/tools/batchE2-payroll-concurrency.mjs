import fs from 'node:fs'
import { loadSession, client, newKey, stamp, sql, j, createRecorder, EVIDENCE_DIR, BUSINESS_DATE } from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const ST = stamp()
const { results, rec, flush } = createRecorder(`${OUT}/batchE2-payroll-concurrency-fresh.json`)
const admin = client(loadSession('demo.admin'))

const sc = await admin.post('/v1/payroll/schemes', { code: `AI_E2_SC_${ST}`.toUpperCase(), name: 'AI-E2 并发薪资方案', currency: 'CNY', base_salary_cents: 1000000, valid_from: '2026-01-01' }, { idempotencyKey: newKey('e2-sch') })
const schemeId = Number(j(sc).id)
rec('E2-1-SCHEME', '', '创建并发测试薪资方案 201', sc.status === 201 && schemeId > 0, { status: sc.status, schemeId })

const periods = []
for (let y = 2033; y <= 2035; y++) for (let m = 1; m <= 12; m++) periods.push(`${y}-${String(m).padStart(2, '0')}`)
const runOne = (period, tag) => admin.post('/v1/payroll/runs', { scheme_id: schemeId, period, posting_period: period, pay_date: `${period}-28`, run_type: 'REGULAR' }, { idempotencyKey: newKey(`e2-run-${tag}`) })
const rounds = []
for (let i = 0; i < 25; i++) {
  const period = periods[i]
  if (i < 20) {
    const [a, b] = await Promise.all([runOne(period, `2a-${i}`), runOne(period, `2b-${i}`)])
    rounds.push({ period, n: 2, statuses: [a.status, b.status], codes: [a.body?.code, b.body?.code], reasons: [a.body?.data?.reason, b.body?.data?.reason], reqIds: [a.reqId, b.reqId] })
  } else {
    const rs = await Promise.all(Array.from({ length: 6 }, (_, k) => runOne(period, `6-${i}-${k}`)))
    rounds.push({ period, n: 6, statuses: rs.map((r) => r.status), codes: rs.map((r) => r.body?.code), reasons: rs.map((r) => r.body?.data?.reason), reqIds: rs.map((r) => r.reqId) })
  }
}
const bad = rounds.filter((r) => {
  const st = r.statuses.slice().sort((a, b) => a - b)
  return r.n === 2 ? st.join(',') !== '201,409' : st.filter((x) => x === 201).length !== 1 || st.filter((x) => x === 409).length !== 5
})
const err500 = rounds.filter((r) => r.statuses.includes(500))
const activeDup = sql(`SELECT COUNT(*) FROM (SELECT period,run_type FROM payroll_runs WHERE status <> 'CANCELLED' AND period BETWEEN '2033-01' AND '2035-12' GROUP BY period,run_type HAVING COUNT(*)>1) t;`)
const reasons = [...new Set(rounds.flatMap((r) => r.reasons).filter(Boolean))]
rec('E2-2-BUG0161-CONCURRENCY', 'BUG-0161', 'MySQL 8.4 并发创建薪资批次 25 轮（20×2 + 5×6，共70请求）：每轮恰 1 个 201、其余 409 PAYROLL_RUN_ALREADY_EXISTS，0 个 500/死锁/重复活跃批次', bad.length === 0 && err500.length === 0 && activeDup === '0' && reasons.length === 1 && reasons[0] === 'PAYROLL_RUN_ALREADY_EXISTS', { rounds: rounds.length, badRounds: bad.length, err500: err500.length, activeDup, total201: rounds.reduce((n, r) => n + r.statuses.filter((s) => s === 201).length, 0), total409: rounds.reduce((n, r) => n + r.statuses.filter((s) => s === 409).length, 0), reasons, sample: rounds[20] })
flush({ stamp: ST, schemeId })
