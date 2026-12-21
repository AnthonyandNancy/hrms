import fs from 'node:fs'
import {
  loadSession, client, newKey, stamp, sql, j, createRecorder, EVIDENCE_DIR, BUSINESS_DATE
} from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const ST = stamp()
const { results, rec, flush } = createRecorder(`${OUT}/batchD2-attendance-worker-fresh.json`)
const admin = client(loadSession('demo.admin'))
const attspc = client(loadSession('custom_attspc'))
const attexp = client(loadSession('custom_attexp'))
const state = JSON.parse(fs.readFileSync(`${OUT}/batchB-state.json`, 'utf8')).state
const insideEmpId = state.insideEmpId
const outsideEmpId = state.outsideEmpId

// 1. Shift idempotent same payload vs real conflict (different time, same code)
{
  const code = `AID2${ST.slice(-6)}`
  const sh1 = await admin.post('/v1/time/shifts', { code, name: 'AI-D2 班次A', start_local_time: '09:00', end_local_time: '18:00', break_minutes: 60, late_grace_minutes: 5, early_grace_minutes: 5, valid_from: '2026-01-01', valid_to: '2026-12-31' }, { idempotencyKey: newKey('d2-sh1') })
  const id1 = Number(j(sh1).id)
  const shReplay = await admin.post('/v1/time/shifts', { code, name: 'AI-D2 班次A', start_local_time: '09:00', end_local_time: '18:00', break_minutes: 60, late_grace_minutes: 5, early_grace_minutes: 5, valid_from: '2026-01-01', valid_to: '2026-12-31' }, { idempotencyKey: newKey('d2-sh1-replay') })
  const shConflict = await admin.post('/v1/time/shifts', { code, name: 'AI-D2 班次A改', start_local_time: '10:00', end_local_time: '19:00', break_minutes: 60, valid_from: '2026-01-01', valid_to: '2026-12-31' }, { idempotencyKey: newKey('d2-sh1-conflict') })
  rec('D9-SHIFT-IDEMPOTENT-VS-CONFLICT', '', '同班次编码同起止时间再次创建幂等返回同一行(200/201 id 相同不增版本)；同编码不同时间被拒 409 SHIFT_CODE_ACTIVE', [200, 201].includes(sh1.status) && [200, 201].includes(shReplay.status) && Number(j(shReplay).id) === id1 && shConflict.status === 409 && shConflict.body?.data?.reason === 'SHIFT_CODE_ACTIVE' && sql(`SELECT COUNT(*) FROM shift_templates WHERE code='${code}';`) === '1', { first: sh1.status, id1, replay: shReplay.status, replayId: j(shReplay).id, conflict: shConflict.status, conflictReason: shConflict.body?.data?.reason, rows: sql(`SELECT COUNT(*) FROM shift_templates WHERE code='${code}';`) })
  var shiftId = id1
}

// 2. Seed schedule + punches for employee 2 (employed since 2026-01-01) on 2026-11-17
{
  const sched = await admin.post('/v1/time/shift-schedules', { employment_id: 2, business_date: '2026-11-17', shift_template_id: shiftId }, { idempotencyKey: newKey('d2-sched') })
  const punch = await admin.post('/v1/time/punches/import', { employment_id: 2, punches: [{ punched_at_utc: '2026-11-17T01:00:00Z', source: 'IMPORT' }, { punched_at_utc: '2026-11-17T10:00:00Z', source: 'IMPORT' }] }, { idempotencyKey: newKey('d2-punch') })
  rec('D10-EMP2-NOV-SEED', '', '为 2026-01 即在职员工 2 排 2026-11-17 班次 201 并导入打卡 200', [200, 201].includes(sched.status) && punch.status === 200, { schedule: sched.status, scheduleBody: JSON.stringify(j(sched)).slice(0, 220), punch: punch.status, created: j(punch).created, replayed: j(punch).replayed })

  // Also schedule Dec 17 for INSIDE employee 1020 (active 2026-12-19? no, hired 2026-12-19, past date denied) - record valid boundary 404
  const pastSched = await admin.post('/v1/time/shift-schedules', { employment_id: insideEmpId, business_date: '2026-11-17', shift_template_id: shiftId }, { idempotencyKey: newKey('d2-pastsched') })
  rec('D11-SCHEDULE-BEFORE-HIRE-DENY', '', '为 2026-12-19 入职的员工 1020 排 2026-11-17 班次被拒 404（无有效任职，正确业务边界）', pastSched.status === 404 && sql(`SELECT COUNT(*) FROM shift_schedules WHERE employment_id=${insideEmpId};`) === '0', { status: pastSched.status, code: pastSched.body?.code, dbRows: sql(`SELECT COUNT(*) FROM shift_schedules WHERE employment_id=${insideEmpId};`) })
}

// 3. Recalculate 2026-11 for employee 2 via real queue worker
{
  const job = await admin.post('/v1/time/attendance/recalculate', { month: '2026-11', employment_id: 2 }, { idempotencyKey: newKey('d2-recalc') })
  const jobId = Number(j(job).id)
  let polled = null
  for (let i = 0; i < 40; i++) {
    const s = jobId ? await admin.get(`/v1/time/attendance/recalculations/${jobId}`) : { status: 0 }
    polled = j(s)
    if (['COMPLETED', 'FAILED', 'BLOCKED'].includes(polled.status)) break
    await new Promise((r) => setTimeout(r, 500))
  }
  const jobDb = jobId ? sql(`SELECT CONCAT(status,'|',COALESCE(processed_units,0),'|',COALESCE(total_units,0),'|',COALESCE(failure_reason,'')) FROM attendance_recalculation_jobs WHERE id=${jobId};`) : ''
  const dayRow = sql(`SELECT CONCAT(employment_id,'|',business_date,'|',status,'|',worked_minutes) FROM attendance_days WHERE employment_id=2 AND business_date='2026-11-17';`)
  const logTail = (() => { try { return require('node:child_process').execFileSync('docker', ['logs', '--tail', '120', 'factoryhr-php-worker-1'], { encoding: 'utf8' }).split(/\r?\n/).filter((l) => /Attendance|recalcul|DONE|FAIL|ERROR/.test(l)).slice(-6).join('\n') } catch (e) { return 'LOG_ERR' } })()
  rec('D12-ATTENDANCE-RECALC-WORKER-COMPLETED', '', '2026-11 已结束月份重算 202 入队→真实 Redis worker 完成 COMPLETED(processed=total) 且 DB attendance_days 生成员工2 2026-11-17 事实', [200, 202].includes(job.status) && jobId > 0 && polled?.status === 'COMPLETED' && Number(polled.processed_units) >= 1 && Number(polled.processed_units) === Number(polled.total_units) && dayRow.length > 0 && dayRow.startsWith('2|2026-11-17|'), { enqueue: job.status, jobId, polledStatus: polled?.status, processed: polled?.processed_units, total: polled?.total_units, jobDb, dayRow, workerLogTail: logTail.slice(0, 800), body: JSON.stringify(j(job)).slice(0, 300) })

  // Export for Nov now includes employee 2; custom ORG_UNIT(3) role sees only org3 (employee 2) and not 1008 (org4) or outside
  const expAtt = await attspc.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
  const expOrg3 = await attexp.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
  const listAtt = await attspc.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=100')
  rec('D13-ATTENDANCE-EXPORT-WORKER-DATA', '', 'ATTENDANCE_SPECIALIST 导出包含已重算员工 2 的 2026-11-17 事实、不含独立组织；ORG_UNIT(3) 角色导出也可见组织3员工2，不含组织4/外部员工', listAtt.status === 200 && expAtt.status === 200 && expOrg3.status === 200 && expAtt.text.includes('DEMO-0002') && !expAtt.text.includes('AI-E17-OUT') && expOrg3.text.includes('DEMO-0002') && !expOrg3.text.includes('E008') && !expOrg3.text.includes('AI-E17-OUT'), { list: listAtt.status, total: j(listAtt).total, empIds: [...new Set((j(listAtt).items ?? []).map((x) => Number(x.employment_id)))], attExport: expAtt.status, attLines: expAtt.text.split(/\r?\n/).length, attHasDemo2: expAtt.text.includes('DEMO-0002'), attHasOut: expAtt.text.includes('AI-E17-OUT'), org3Export: expOrg3.status, org3Lines: expOrg3.text.split(/\r?\n/).length, org3HasDemo2: expOrg3.text.includes('DEMO-0002'), org3HasE008: expOrg3.text.includes('E008'), org3HasOut: expOrg3.text.includes('AI-E17-OUT'), header: expOrg3.text.split(/\r?\n/)[0]?.slice(0, 120) })
}

flush({ stamp: ST, state })
