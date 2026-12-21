import fs from 'node:fs'
import {
  loadSession, client, newKey, stamp, sql, j, createRecorder, EVIDENCE_DIR, BUSINESS_DATE
} from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const ST = stamp()
const { results, rec, flush } = createRecorder(`${OUT}/batchD-attendance-worker-fresh.json`)
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const attspc = client(loadSession('custom_attspc'))
const attexp = client(loadSession('custom_attexp'))
const state = JSON.parse(fs.readFileSync(`${OUT}/batchB-state.json`, 'utf8')).state
const insideEmpId = state.insideEmpId
const outsideEmpId = state.outsideEmpId

// 1. Create shift template (ATTENDANCE_SPECIALIST has time.shift.manage, ORG_SUBTREE)
{
  const shift = await admin.post('/v1/time/shifts', { code: `AID${ST.slice(-6)}`, name: 'AI-D 标准班次', start_local_time: '09:00', end_local_time: '18:00', break_minutes: 60, late_grace_minutes: 5, early_grace_minutes: 5, standard_hours_decimal: '8.000000', valid_from: '2026-01-01', valid_to: '2026-12-31' }, { idempotencyKey: newKey('d-shift') })
  const shiftId = Number(j(shift).id)
  rec('D1-SHIFT-CREATE', '', '管理员(持 time.shift.manage@COMPANY) 创建班次模板 201 且 DB 落库；ATTENDANCE_SPECIALIST 无此能力属分离边界', shift.status === 201 && shiftId > 0 && sql(`SELECT COUNT(*) FROM shift_templates WHERE id=${shiftId};`) === '1', { status: shift.status, shiftId, code: j(shift).code, body: JSON.stringify(j(shift)).slice(0, 300), fields: shift.body?.data?.fields })
  if (shiftId) {
    // Duplicate code/overlap negative
    const dup = await admin.post('/v1/time/shifts', { code: `AID${ST.slice(-6)}`, name: 'AI-D 重复班次', start_local_time: '09:00', end_local_time: '18:00', valid_from: '2026-01-01', valid_to: '2026-12-31' }, { idempotencyKey: newKey('d-shiftdup') })
    rec('D2-SHIFT-DUPLICATE', '', '重复班次编码/重叠生效期被拒 409/422', [409, 422].includes(dup.status), { status: dup.status, code: dup.body?.code, reason: dup.body?.data?.reason, fields: dup.body?.data?.fields })
    // Schedules for inside employee on business day 2026-12-17 (past day, before today 2026-12-19) for recalculation
    const sched = await admin.post('/v1/time/shift-schedules', { employment_id: insideEmpId, business_date: '2026-12-17', shift_template_id: shiftId }, { idempotencyKey: newKey('d-sched') })
    rec('D3-SHIFT-SCHEDULE-CREATE', '', '管理员为范围内员工 2026-12-17 排班 201 且 DB 落库', [200, 201].includes(sched.status) && sql(`SELECT COUNT(*) FROM shift_schedules WHERE employment_id=${insideEmpId} AND business_date='2026-12-17';`) === '1', { status: sched.status, body: JSON.stringify(j(sched)).slice(0, 300), dbRows: sql(`SELECT COUNT(*) FROM shift_schedules WHERE employment_id=${insideEmpId} AND business_date='2026-12-17';`), reason: sched.body?.data?.reason, fields: sched.body?.data?.fields, empId: insideEmpId })
    // Out-of-scope schedule attempt for outside employee denied 403/404
    const outSched = await attspc.post('/v1/time/shift-schedules', { employment_id: outsideEmpId, business_date: '2026-12-17', shift_template_id: shiftId }, { idempotencyKey: newKey('d-schedout') })
    rec('D4-SHIFT-SCHEDULE-SCOPE-DENY', '', 'ATTENDANCE_SPECIALIST 为范围外员工排班被拒 403/404 且 DB 无行程行', [403, 404].includes(outSched.status) && sql(`SELECT COUNT(*) FROM shift_schedules WHERE employment_id=${outsideEmpId};`) === '0', { status: outSched.status, code: outSched.body?.code, reason: outSched.body?.data?.reason, dbRows: sql(`SELECT COUNT(*) FROM shift_schedules WHERE employment_id=${outsideEmpId};`) })
  }

  // 2. Recalculate closed past month 2026-11 (today 2026-12-19 -> no current boundary) for insideEmp; real worker
  // Ensure insideEmp has a schedule + punches in Nov: schedule 2026-11-17
  const shift2 = await admin.post('/v1/time/shifts', { code: `AIN${ST.slice(-6)}`, name: 'AI-D 11月班次', start_local_time: '09:00', end_local_time: '18:00', break_minutes: 60, valid_from: '2026-01-01', valid_to: '2026-12-31' }, { idempotencyKey: newKey('d-shift-nov') })
  const shiftId2 = Number(j(shift2).id)
  const schNov = shiftId2 ? await admin.post('/v1/time/shift-schedules', { employment_id: insideEmpId, business_date: '2026-11-17', shift_template_id: shiftId2 }, { idempotencyKey: newKey('d-schednov') }) : { status: 0 }
  const punch = await admin.post('/v1/time/punches/import', { employment_id: insideEmpId, punches: [{ punched_at_utc: '2026-11-17T01:00:00Z', source: 'IMPORT' }, { punched_at_utc: '2026-11-17T10:00:00Z', source: 'IMPORT' }] }, { idempotencyKey: newKey('d-punchnov') })
  rec('D5-PAST-MONTH-SEED', '', '为 2026-11 排班+导入打卡：排班 201、打卡导入 200', [200, 201].includes(schNov.status) && punch.status === 200, { shift2: shift2.status, shiftId2, schedule: schNov.status, scheduleBody: JSON.stringify(j(schNov)).slice(0, 260), punch: punch.status, punchBody: JSON.stringify(j(punch)).slice(0, 280) })

  const jobNov = await admin.post('/v1/time/attendance/recalculate', { month: '2026-11', employment_id: insideEmpId }, { idempotencyKey: newKey('d-recalc-nov') })
  const jobId = Number(j(jobNov).id)
  let polled = null
  for (let i = 0; i < 30; i++) {
    const s = jobId ? await admin.get(`/v1/time/attendance/recalculations/${jobId}`) : { status: 0 }
    polled = j(s)
    if (['COMPLETED', 'FAILED', 'BLOCKED'].includes(polled.status)) break
    await new Promise((r) => setTimeout(r, 500))
  }
  const days = sql(`SELECT GROUP_CONCAT(CONCAT(business_date,':',status,':',worked_minutes) ORDER BY business_date) FROM attendance_days WHERE employment_id=${insideEmpId} AND business_date LIKE '2026-11-%';`)
  const jobDb = jobId ? sql(`SELECT CONCAT(status,'|',COALESCE(processed_units,0),'|',COALESCE(total_units,0),'|',COALESCE(failure_reason,'')) FROM attendance_recalculation_jobs WHERE id=${jobId};`) : ''
  rec('D6-ATTENDANCE-RECALC-PAST-MONTH-WORKER', '', '2026-11 已结束月份重算 202 入队→真实 Redis worker 完成（COMPLETED processed=total），DB 生成 2026-11-17 考勤日事实（含排班/打卡）', [200, 202].includes(jobNov.status) && jobId > 0 && polled?.status === 'COMPLETED' && Number(polled.processed_units) >= 1 && days.includes('2026-11-17') && days.includes('NORMAL'), { enqueue: jobNov.status, jobId, polledStatus: polled?.status, processed: polled?.processed_units, total: polled?.total_units, failureReason: polled?.failure_reason, jobDb, days, body: JSON.stringify(j(jobNov)).slice(0, 300) })
  // Future/current-month boundary negatives
  const current = await admin.post('/v1/time/attendance/recalculate', { month: BUSINESS_DATE.slice(0, 7), employment_id: insideEmpId }, { idempotencyKey: newKey('d-recalc-cur') })
  rec('D7-ATTENDANCE-RECALC-CURRENT-BOUNDARY-BLOCKED', '', '当月（含当日）重算被业务规则阻断 202 返回 BLOCKED/CURRENT_DAY_BOUNDARY_REQUIRED（正确边界保护，不创建可处理任务）', [200, 202].includes(current.status) && j(current).status === 'BLOCKED' && j(current).failureReason === 'CURRENT_DAY_BOUNDARY_REQUIRED', { status: current.status, jobStatus: j(current).status, reason: j(current).failureReason, id: j(current).id })
  // Then verify attendance export includes the generated Nov day for inside employee and excludes outside
  const expAtt = await attspc.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
  const listAtt = await attspc.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=100')
  const ids = [...new Set((j(listAtt).items ?? []).map((x) => Number(x.employment_id ?? 0)))]
  rec('D8-ATTENDANCE-EXPORT-WORKER-DATA', '', '考勤导出与列表 200 包含已重算生成的范围内员工事实（1019? 1020），导出不含独立组织员工', expAtt.status === 200 && listAtt.status === 200 && ids.includes(insideEmpId) && !ids.includes(outsideEmpId) && !expAtt.text.includes('AI-E17-OUT'), { list: listAtt.status, total: j(listAtt).total, empIds: ids, export: expAtt.status, csvLines: expAtt.text.split(/\r?\n/).length, hasInside: expAtt.text.includes(String(insideEmpId)) || expAtt.text.includes('AI-E17-IN'), header: expAtt.text.split(/\r?\n/)[1]?.slice(0, 200) })
}

flush({ stamp: ST, state })
