import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { loadSession, client, newKey, stamp } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live'
const TD = new Date().toISOString().slice(0, 10)
const ST = stamp()
const results = []
const rec = (id, name, ok, detail) => {
  const row = { id, name, status: ok ? 'PASS' : 'FAIL', detail }
  results.push(row)
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1800))
}
const sql = (q) => {
  try {
    return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '--default-character-set=utf8mb4', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim()
  } catch (e) {
    return 'SQL_ERROR: ' + String(e.message).slice(0, 260)
  }
}
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('demo.admin'))

// H4R / H6R: corrected format checks on existing batchH training facts
{
  const sess = sql(`SELECT CONCAT(capacity,'|',DATE_FORMAT(starts_at,'%Y-%m-%dT%H:%i:%sZ'),'|',DATE_FORMAT(ends_at,'%Y-%m-%dT%H:%i:%sZ'),'|',status) FROM training_sessions WHERE id=1;`)
  rec('H4R-SESSION-UTC-FORMAT', '场次已保存为 UTC（按 DB 实际 datetime(6) 格式化）：容量 1、starts 01:00Z、ends 03:00Z、SCHEDULED', sess === '1|2026-12-20T01:00:00Z|2026-12-20T03:00:00Z|SCHEDULED', { sessionId: 1, db: sess })
  const chk = sql(`SELECT CONCAT(checked_in_at,'|',checked_out_at) FROM training_checkins WHERE session_id=1 AND employment_id=2;`)
  const cnt = sql(`SELECT COUNT(*) FROM training_checkins WHERE session_id=1 AND employment_id=2;`)
  rec('H6R-CHECKIN-SINGLE-ROW', '场次1员工2仅一条签到证据且时间 01:00Z-03:00Z 落库（表无 enrollment_id 列，按 session_id+employment_id 查询）', cnt === '1' && chk === '2026-12-20 01:00:00|2026-12-20 03:00:00', { rows: cnt, db: chk })
}

// H10R: clean session + exam + negative attempt before checkin + checkin + attempt + completion
let retest = {}
{
  const programId = Number(sql(`SELECT id FROM training_programs WHERE code='AI_H_PROGRAM_${ST.slice(0, 0)}' ORDER BY id DESC LIMIT 1;`)) || Number(sql(`SELECT id FROM training_programs ORDER BY id DESC LIMIT 1;`))
  const planId = Number(sql(`SELECT id FROM training_plans ORDER BY id DESC LIMIT 1;`))
  const courseId = Number(sql(`SELECT id FROM training_courses ORDER BY id DESC LIMIT 1;`))
  const cap = 2
  const s = await admin.post('/v1/training/sessions', { program_id: programId, plan_id: planId, course_id: courseId, starts_on: '2026-12-23', ends_on: '2026-12-23', starts_at: '2026-12-23T01:00:00Z', ends_at: '2026-12-23T03:00:00Z', capacity: cap, location: 'AI-H2 考场' }, { idempotencyKey: newKey('h2-s') })
  const sid = Number(j(s).session_id)
  const enr = await admin.post('/v1/training/enrollments', { session_id: sid, employment_id: 2 }, { idempotencyKey: newKey('h2-enr') })
  const eid = Number(j(enr).enrollment_id)
  const ex = await admin.post('/v1/training/exams', { session_id: sid, code: `AI_H2_EXAM_${ST}`.toUpperCase(), title: 'AI-H2 结业考试', passing_score: 60, max_score: 100, publish: true }, { idempotencyKey: newKey('h2-ex') })
  const xid = Number(j(ex).exam_id)
  const noChk = await admin.post(`/v1/training/exams/${xid}/attempts`, { enrollment_id: eid, score: 86, answers: { q1: 'A' } }, { idempotencyKey: newKey('h2-att-nock') })
  const chk = await admin.post(`/v1/training/sessions/${sid}/checkins`, { employment_id: 2, checked_in_at: '2026-12-23T01:00:00Z', checked_out_at: '2026-12-23T03:00:00Z' }, { idempotencyKey: newKey('h2-chk') })
  const att = await admin.post(`/v1/training/exams/${xid}/attempts`, { enrollment_id: eid, score: 86, answers: { q1: 'A' } }, { idempotencyKey: newKey('h2-att') })
  const attId = Number(j(att).attempt_id)
  const comp = await admin.post(`/v1/training/enrollments/${eid}/complete`, { attended: true, completion_result: 'FAIL', score: 0 }, { idempotencyKey: newKey('h2-comp') })
  const afterComplete = await admin.post(`/v1/training/exams/${xid}/attempts`, { enrollment_id: eid, score: 99 }, { idempotencyKey: newKey('h2-att2') })
  retest = { programId, planId, courseId, sid, eid, xid, attId }
  rec('H10R-TRAINING-EXAM-ATTEMPT-CHAIN', '无签到提交考试 409 TRAINING_ATTEMPT_CHECKIN_REQUIRED；签到 201 后提交 86 分 201 passed=1 attempt_no=1；完成报名忽略客户端 FAIL/0 而采用考试结果 COMPLETED/PASS/86；完成后不可再考 409 TRAINING_ENROLLMENT_NOT_ACTIVE', s.status === 201 && enr.status === 201 && ex.status === 201 && noChk.status === 409 && noChk.body?.data?.reason === 'TRAINING_ATTEMPT_CHECKIN_REQUIRED' && chk.status === 201 && att.status === 201 && attId > 0 && Number(j(att).passed) === 1 && Number(j(att).attempt_no) === 1 && comp.status === 200 && sql(`SELECT CONCAT(status,'|',completion_result,'|',score) FROM training_enrollments WHERE id=${eid};`) === 'COMPLETED|PASS|86' && sql(`SELECT CONCAT(attempt_no,'|',score,'|',passed,'|',LENGTH(source_hash)) FROM training_exam_attempts WHERE id=${attId};`) === '1|86|1|64' && afterComplete.status === 409 && afterComplete.body?.data?.reason === 'TRAINING_ENROLLMENT_NOT_ACTIVE', { session: s.status, sid, enroll: enr.status, enrollmentId: eid, exam: ex.status, examId: xid, noCheckin: noChk.status, noCheckinReason: noChk.body?.data?.reason, checkin: chk.status, attempt: att.status, attemptId: attId, attemptBody: j(att), enrollDb: sql(`SELECT CONCAT(status,'|',completion_result,'|',score) FROM training_enrollments WHERE id=${eid};`), attemptDb: sql(`SELECT CONCAT(attempt_no,'|',score,'|',passed,'|',LENGTH(source_hash)) FROM training_exam_attempts WHERE id=${attId};`), afterComplete: afterComplete.status, afterCompleteReason: afterComplete.body?.data?.reason })
}

// H17R: corrected calibration/feedback verification
{
  const calId = Number(sql(`SELECT id FROM performance_calibrations ORDER BY id DESC LIMIT 1;`))
  const fbId = Number(sql(`SELECT id FROM performance_feedback ORDER BY id DESC LIMIT 1;`))
  const revId = Number(sql(`SELECT review_id FROM performance_calibrations WHERE id=${calId};`))
  const calPrev = sql(`SELECT IF(previous_rating IS NULL,'NULL',previous_rating) FROM performance_calibrations WHERE id=${calId};`)
  const calNew = sql(`SELECT calibrated_rating FROM performance_calibrations WHERE id=${calId};`)
  const revDb = sql(`SELECT CONCAT(self_rating,'|',manager_rating,'|',calibrated_rating) FROM performance_reviews WHERE id=${revId};`)
  const fbDb = sql(`SELECT CONCAT(feedback_type,'|',rating,'|',status) FROM performance_feedback WHERE id=${fbId};`)
  const calList = await admin.get('/v1/performance/calibration')
  const fbList = await admin.get('/v1/performance/feedback')
  rec('H17R-CALIBRATION-FEEDBACK-DB', '首次校准 previous_rating 为 NULL、calibrated_rating=A+；评价保留 self=B/manager=A 且校准=A+；绩效反馈 MANAGER/A/RECORDED；列表可读', calId > 0 && calPrev === 'NULL' && calNew === 'A+' && revDb === 'B|A|A+' && fbDb === 'MANAGER|A|RECORDED' && calList.status === 200 && fbList.status === 200, { calId, previous: calPrev, calibrated: calNew, reviewDb: revDb, fbId, fbDb, calList: calList.status, fbList: fbList.status, calCount: (j(calList).items ?? []).length, fbCount: (j(fbList).items ?? []).length })
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: TD, stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results, retest }
fs.writeFileSync(`${OUT}/batchH2-training-performance-retest.json`, JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
