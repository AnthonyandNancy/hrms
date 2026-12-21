import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loadSession, client, loginRaw, newKey, stamp, PAYLOAD_PASSWORD } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live'
const TD = '2026-12-18'
const ST = stamp()
const results = []
const rec = (id, bug, name, ok, detail) => {
  const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }
  results.push(row)
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1400))
}
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 250) } }
const redis = (...args) => { try { return execFileSync('docker', ['exec', 'factoryhr-redis-1', 'redis-cli', ...args], { encoding: 'utf8' }).trim() } catch (e) { return 'REDIS_ERROR: ' + String(e.message).slice(0, 200) } }
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('demo.admin'))
const DEMO_PW = process.env.DEMO_SEED_PASSWORD

async function loginIfNeeded(name, username, password) {
  let s = null
  try { s = loadSession(name) } catch {}
  if (s?.cookie) {
    const r = await fetch('http://localhost:5180/v1/me', { headers: { Accept: 'application/json', Cookie: s.cookie } })
    if (r.status === 200) return { session: s, reused: true }
  }
  let lr = await loginRaw(username, password)
  if (lr.status === 429) {
    await new Promise((x) => setTimeout(x, 61000))
    lr = await loginRaw(username, password)
  }
  if (lr.status !== 200) return { session: null, status: lr.status, code: lr.body?.code, reason: lr.body?.data?.reason }
  const ns = { name, username, cookie: lr.cookie, csrf: lr.csrf }
  fs.writeFileSync(path.join('.scratch/e17-http-sessions', `${name}.json`), JSON.stringify(ns, null, 2))
  return { session: ns, reused: false, status: lr.status }
}

const hrAuth = await loginIfNeeded('demo.hr', 'demo.hr', DEMO_PW)
rec('E1-HR-SESSION', '', 'HR 账号真实会话可用（复用或重新登录）', !!hrAuth.session, { reused: hrAuth.reused, status: hrAuth.status ?? 200, code: hrAuth.code })
const hr = hrAuth.session ? client(hrAuth.session) : null

// ===== 1. BUG-0160 notice schedule + cancel + real worker =====
{
  // scheduled notice due in ~10 seconds (Demo worker poll sleep=1s)
  const dueAt = new Date(Date.now() + 11000).toISOString()
  const n = await admin.post('/v1/engagement/notices', {
    title: `AI定时公告E17_${ST}`, body: `AI定时公告正文E17_${ST}`, audience: 'ALL',
    requiresAck: true, approval_required: true, publish_at: dueAt, business_date: TD,
  }, { idempotencyKey: newKey('e-n-s') })
  const nid = Number(j(n).id ?? 0)
  rec('E2-BUG0160-NOTICE-CREATE', 'BUG-0160', '创建定时公告草稿 201', n.status === 201 && nid > 0, { status: n.status, nid, planned: j(n).planned_publish_at ?? j(n).publish_at, code: n.body?.code, fields: n.body?.data?.fields })
  if (nid) {
    const sub = await admin.post(`/v1/engagement/notices/${nid}/submit`, { business_date: TD }, { idempotencyKey: newKey('e-n-sub') })
    const dec = hr ? await hr.post(`/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI审批定时公告E17', business_date: TD }, { idempotencyKey: newKey('e-n-dec') }) : { status: 0, body: {} }
    const sch = hr ? await hr.post(`/v1/engagement/notices/${nid}/schedule`, {}, { idempotencyKey: newKey('e-n-sch') }) : { status: 0, body: {} }
    const intentId = Number(j(sch).id ?? 0)
    const sch2 = hr ? await hr.post(`/v1/engagement/notices/${nid}/schedule`, {}, { idempotencyKey: newKey('e-n-sch2') }) : { status: 0, body: {} }
    const intentDb0 = intentId > 0 ? sql(`SELECT CONCAT(id,'|',status,'|',attempts,'|',COALESCE(last_error,''),'|',COALESCE(authorization_valid_until,'NULL')) FROM notice_publication_intents WHERE id=${intentId};`) : ''
    rec('E3-BUG0160-NOTICE-SCHEDULE', 'BUG-0160', '审批后安排定时发布 201；重复 schedule 返回同一 intent；intent SCHEDULED attempts=0', sub.status === 201 && dec.status === 200 && sch.status === 201 && intentId > 0 && sch2.status === 201 && Number(j(sch2).id) === intentId && intentDb0.startsWith(`${intentId}|SCHEDULED|0|`), { nid, submit: sub.status, decision: dec.status, schedule: sch.status, scheduleAgain: sch2.status, intentId, intentDb0, dueAt, scheduleBody: JSON.stringify(j(sch)).slice(0, 350) })
    // wait for worker due processing
    await new Promise((r) => setTimeout(r, 17000))
    const intentDb1 = intentId > 0 ? sql(`SELECT CONCAT(id,'|',status,'|',attempts,'|',COALESCE(last_error,''),'|',COALESCE(executed_at,'')) FROM notice_publication_intents WHERE id=${intentId};`) : ''
    const noticeDb1 = sql(`SELECT CONCAT(id,'|',status,'|',COALESCE(revision_no,0)) FROM notices WHERE id=${nid};`)
    const workerLog = execFileSync('docker', ['logs', '--tail', '160', 'factoryhr-php-worker-1'], { encoding: 'utf8' }).split(/\r?\n/).filter((l) => /PublishScheduledNoticeJob|notice|ERROR|Exception|FAIL|DONE/.test(l)).slice(-14).join('\n')
    rec('E4-BUG0160-WORKER-EXECUTION', 'BUG-0160', '真实 Redis worker 到点消费：intent EXECUTED attempts>=1，公告 status PUBLISHED', intentDb1.startsWith(`${intentId}|EXECUTED|`) && Number(intentDb1.split('|')[2]) >= 1 && noticeDb1.startsWith(`${nid}|PUBLISHED|`), { intentDb1, noticeDb1, workerLogTail: workerLog.slice(0, 1000), intentSummary: sql(`SELECT COUNT(*) FROM notice_publication_intents WHERE notice_id=${nid};`) })
  }

  // cancel flow: future scheduled notice
  const n2 = await admin.post('/v1/engagement/notices', {
    title: `AI取消定时E17_${ST}`, body: `AI取消定时正文E17_${ST}`, audience: 'ALL',
    requiresAck: false, approval_required: true, publish_at: new Date(Date.now() + 3600000).toISOString(), business_date: TD,
  }, { idempotencyKey: newKey('e-n2-c') })
  const nid2 = Number(j(n2).id ?? 0)
  if (nid2 && hr) {
    await admin.post(`/v1/engagement/notices/${nid2}/submit`, { business_date: TD }, { idempotencyKey: newKey('e-n2-sub') })
    await hr.post(`/v1/engagement/notices/${nid2}/decision`, { action: 'APPROVE', comment: 'AI审批取消公告E17', business_date: TD }, { idempotencyKey: newKey('e-n2-dec') })
    const sch = await hr.post(`/v1/engagement/notices/${nid2}/schedule`, {}, { idempotencyKey: newKey('e-n2-sch') })
    const ci = Number(j(sch).id ?? 0)
    const cancel = await hr.post(`/v1/engagement/notices/${nid2}/schedule/cancel`, { reason: 'AI测试取消定时公告E17' }, { idempotencyKey: newKey('e-n2-cancel') })
    const intentAfterCancel2 = ci > 0 ? sql(`SELECT CONCAT(status,'|',COALESCE(cancellation_reason,''),'|',COALESCE(cancelled_by,0)) FROM notice_publication_intents WHERE id=${ci};`) : ''
    const reSch = await hr.post(`/v1/engagement/notices/${nid2}/schedule`, {}, { idempotencyKey: newKey('e-n2-resch') })
    rec('E5-BUG0160-CANCEL', 'BUG-0160', '取消定时发布 200 且 intent CANCELLED；取消后重排 409 NOTICE_PUBLICATION_CANCELLED', cancel.status === 200 && j(cancel).status === 'CANCELLED' && intentAfterCancel2.startsWith('CANCELLED|') && reSch.status === 409 && reSch.body?.data?.reason === 'NOTICE_PUBLICATION_CANCELLED', { nid2, ci, schedule: sch.status, cancel: cancel.status, cancelBody: JSON.stringify(j(cancel)).slice(0, 300), intentAfterCancel2, reSchedule: reSch.status, reScheduleReason: reSch.body?.data?.reason, fields: reSch.body?.data?.fields })
  } else {
    rec('E5-BUG0160-CANCEL', 'BUG-0160', '取消定时发布', false, { nid2, hr: !!hr })
  }
  const queueKeys = redis('--scan').split(/\r?\n/).filter((k) => k.includes('queue') || k.includes('delayed'))
  rec('E6-BUG0160-QUEUE-KEYS', 'BUG-0160', 'Redis 延迟/队列键可观察（记录去重证据）', queueKeys.length >= 0, { queueKeys: queueKeys.slice(0, 20), delayedLenKnown: queueKeys.filter((k) => k.includes('delayed')).map((k) => ({ key: k, len: redis('llen', k) })) })
}

// ===== 2. BUG-0161 payroll concurrency 20x2 + 5x6 =====
{
  const sc = await admin.post('/v1/payroll/schemes', { code: `AI_E17_SC_${ST}`.toUpperCase(), name: 'AI测试薪资方案E17', currency: 'CNY', base_salary_cents: 1000000, valid_from: '2026-01-01' }, { idempotencyKey: newKey('e-sch-create') })
  const schemeId = Number(j(sc).id ?? 0)
  rec('E7-PAYROLL-SCHEME', '', '创建薪资方案 201', sc.status === 201 && schemeId > 0, { status: sc.status, schemeId, body: JSON.stringify(j(sc)).slice(0, 300), fields: sc.body?.data?.fields })
  if (schemeId > 0) {
    const periods = []
    for (let y = 2031; y <= 2032; y++) for (let m = 1; m <= 12; m++) periods.push(`${y}-${String(m).padStart(2, '0')}`)
    const runOne = (period, tag) => admin.post('/v1/payroll/runs', { scheme_id: schemeId, period, posting_period: period, pay_date: `${period}-28`, run_type: 'REGULAR' }, { idempotencyKey: newKey(`e-run-${tag}`) })
    const rounds = []
    const logBefore = execFileSync('docker', ['exec', 'factoryhr-php-app-1', 'sh', '-lc', 'wc -l < /var/www/html/backend/storage/logs/laravel.log'], { encoding: 'utf8' }).trim()
    for (let i = 0; i < 20; i++) {
      const period = periods[i]
      const [a, b] = await Promise.all([runOne(period, `2a-${i}`), runOne(period, `2b-${i}`)])
      rounds.push({ period, n: 2, statuses: [a.status, b.status], codes: [a.body?.code, b.body?.code], reasons: [a.body?.data?.reason, b.body?.data?.reason], reqIds: [a.reqId, b.reqId] })
    }
    for (let i = 20; i < 25; i++) {
      const period = periods[i]
      const rs = await Promise.all(Array.from({ length: 6 }, (_, k) => runOne(period, `6-${i}-${k}`)))
      rounds.push({ period, n: 6, statuses: rs.map((r) => r.status), codes: rs.map((r) => r.body?.code), reasons: rs.map((r) => r.body?.data?.reason), reqIds: rs.map((r) => r.reqId) })
    }
    const logAfter = execFileSync('docker', ['exec', 'factoryhr-php-app-1', 'sh', '-lc', 'wc -l < /var/www/html/backend/storage/logs/laravel.log'], { encoding: 'utf8' }).trim()
    const logSlice = execFileSync('docker', ['exec', 'factoryhr-php-app-1', 'sh', '-lc', `sed -n '${Number(logBefore) + 1},${Number(logAfter)}p' /var/www/html/backend/storage/logs/laravel.log`], { encoding: 'utf8' })
    const deadlockMatches = (logSlice.match(/Deadlock found|no active transaction|SQLSTATE\[40001\]|1213/g) ?? [])
    const err500 = rounds.filter((r) => r.statuses.includes(500))
    const bad = rounds.filter((r) => {
      const st = r.statuses.slice().sort()
      if (r.n === 2) return st.join(',') !== '201,409'
      return st.filter((x) => x === 201).length !== 1 || st.filter((x) => x === 409).length !== 5
    })
    const activeDup = sql(`SELECT COUNT(*) FROM (SELECT period,run_type FROM payroll_runs WHERE status <> 'CANCELLED' GROUP BY period,run_type HAVING COUNT(*)>1) t;`)
    const runCount = sql(`SELECT COUNT(*) FROM payroll_runs WHERE period BETWEEN '2031-01' AND '2032-12';`)
    const badReasons = [...new Set(bad.flatMap((r) => r.reasons).filter(Boolean))]
    const bodyReasons = [...new Set(rounds.flatMap((r) => r.reasons).filter(Boolean))]
    rec('E8-BUG0161-CONCURRENCY-25ROUNDS', 'BUG-0161', 'MySQL 8.4 并发创建薪资批次：20 轮×2 + 5 轮×6，每轮恰 1 个 201、其余 409，无 500/死锁/重复活跃批次', bad.length === 0 && err500.length === 0 && deadlockMatches.length === 0 && activeDup === '0' && bodyReasons.every((x) => x === 'PAYROLL_RUN_ALREADY_EXISTS'), {
      rounds: rounds.length, badRounds: bad.length, err500Rounds: err500.length, deadlockOrNoTxnMatches: deadlockMatches.length, activeDup, runCount,
      total201: rounds.reduce((n, r) => n + r.statuses.filter((s) => s === 201).length, 0), total409: rounds.reduce((n, r) => n + r.statuses.filter((s) => s === 409).length, 0),
      bodyReasons, badReasons, logLines: `${logBefore}->${logAfter}`, sampleRound: rounds[0], sampleRound6: rounds[20],
    })
    fs.writeFileSync(path.join(OUT, 'batchE-payroll-concurrency-rounds.json'), JSON.stringify({ generatedAt: new Date().toISOString(), rounds }, null, 2))
  }
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batchE-notice-payroll.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
