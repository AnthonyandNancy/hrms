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
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1700))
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
const created = { stamp: ST, businessDate: TD }

// ===== Training lifecycle =====
{
  const plan = await admin.post('/v1/training/plans', { code: `AI_H_PLAN_${ST}`.toUpperCase(), title: 'AI-H 培训计划', year: 2026, budget_cents: 80000, currency: 'CNY' }, { idempotencyKey: newKey('h-plan') })
  const planId = Number(j(plan).plan_id)
  const planDup = await admin.post('/v1/training/plans', { code: `AI_H_PLAN_${ST}`.toUpperCase(), title: 'AI-H 重复培训计划', year: 2026, budget_cents: 1 }, { idempotencyKey: newKey('h-plandup') })
  rec('H1-TRAINING-PLAN', '创建培训计划 201 且 DB 落库；重复计划编码 409 TRAINING_PLAN_DUPLICATE', plan.status === 201 && planId > 0 && sql(`SELECT CONCAT(title,'|',year,'|',budget_cents,'|',currency) FROM training_plans WHERE id=${planId};`) === 'AI-H 培训计划|2026|80000|CNY' && planDup.status === 409 && planDup.body?.data?.reason === 'TRAINING_PLAN_DUPLICATE', { status: plan.status, planId, db: sql(`SELECT CONCAT(title,'|',year,'|',budget_cents,'|',currency) FROM training_plans WHERE id=${planId};`), dup: planDup.status, dupReason: planDup.body?.data?.reason })

  const course = await admin.post('/v1/training/courses', { plan_id: planId, code: `AI_H_COURSE_${ST}`.toUpperCase(), title: 'AI-H 培训课程', instructor: 'AI-H讲师', delivery_mode: 'ONSITE', duration_minutes: 120, cost_cents: 10000, currency: 'CNY', materials: 'AI-H 教材' }, { idempotencyKey: newKey('h-course') })
  const courseId = Number(j(course).course_id)
  const courseBad = await admin.post('/v1/training/courses', { plan_id: 999999, code: `AI_H_COURSEBAD_${ST}`.toUpperCase(), title: 'AI-H 无计划课程' }, { idempotencyKey: newKey('h-coursebad') })
  rec('H2-TRAINING-COURSE', '创建课程 201 且挂接到计划；不存在计划 422', course.status === 201 && courseId > 0 && sql(`SELECT CONCAT(plan_id,'|',instructor,'|',delivery_mode,'|',duration_minutes) FROM training_courses WHERE id=${courseId};`) === `${planId}|AI-H讲师|ONSITE|120` && courseBad.status === 422, { status: course.status, courseId, db: sql(`SELECT CONCAT(plan_id,'|',instructor,'|',delivery_mode,'|',duration_minutes) FROM training_courses WHERE id=${courseId};`), badPlan: courseBad.status, badFields: courseBad.body?.data?.fields })

  const program = await admin.post('/v1/training/programs', { code: `AI_H_PROGRAM_${ST}`.toUpperCase(), title: 'AI-H 培训项目', default_capacity: 20 }, { idempotencyKey: newKey('h-program') })
  const programId = Number(j(program).program_id)
  rec('H3-TRAINING-PROGRAM', '创建培训项目 201 且 DB 落库', program.status === 201 && programId > 0 && sql(`SELECT CONCAT(title,'|',default_capacity,'|',status) FROM training_programs WHERE id=${programId};`) === 'AI-H 培训项目|20|ACTIVE', { status: program.status, programId, db: sql(`SELECT CONCAT(title,'|',default_capacity,'|',status) FROM training_programs WHERE id=${programId};`) })

  const s1 = await admin.post('/v1/training/sessions', { program_id: programId, plan_id: planId, course_id: courseId, starts_on: '2026-12-20', ends_on: '2026-12-20', starts_at: '2026-12-20T01:00:00Z', ends_at: '2026-12-20T03:00:00Z', capacity: 1, location: 'AI-H 培训室' }, { idempotencyKey: newKey('h-s1') })
  const s1Id = Number(j(s1).session_id)
  const s1Bad = await admin.post('/v1/training/sessions', { program_id: programId, starts_on: '2026-12-21', ends_on: '2026-12-20', starts_at: '2026-12-20T05:00:00Z', ends_at: '2026-12-20T04:00:00Z', capacity: 5 }, { idempotencyKey: newKey('h-s1bad') })
  rec('H4-TRAINING-SESSION', '创建场次(容量1) 201 且时间保存为 UTC；结束早于开始/结束日期早于开始 422', s1.status === 201 && s1Id > 0 && sql(`SELECT CONCAT(capacity,'|',starts_at,'|',ends_at,'|',status) FROM training_sessions WHERE id=${s1Id};`) === '1|2026-12-20 01:00:00|2026-12-20 03:00:00|SCHEDULED' && s1Bad.status === 422, { status: s1.status, sessionId: s1Id, db: sql(`SELECT CONCAT(capacity,'|',starts_at,'|',ends_at,'|',status) FROM training_sessions WHERE id=${s1Id};`), bad: s1Bad.status, badFields: s1Bad.body?.data?.fields })
  created.training = { planId, courseId, programId, session1Id: s1Id }

  if (s1Id) {
    const e2 = await admin.post('/v1/training/enrollments', { session_id: s1Id, employment_id: 2 }, { idempotencyKey: newKey('h-enr2') })
    const e2Id = Number(j(e2).enrollment_id)
    const e1008 = await admin.post('/v1/training/enrollments', { session_id: s1Id, employment_id: 1008 }, { idempotencyKey: newKey('h-enr8') })
    const e2dup = await admin.post('/v1/training/enrollments', { session_id: s1Id, employment_id: 2 }, { idempotencyKey: newKey('h-enr2dup') })
    rec('H5-TRAINING-ENROLL-CAPACITY', '报名 201 ENROLLED 且 DB 落库；容量满后另一员工报名 409 TRAINING_CAPACITY_REACHED；同员工重复报名幂等 200 不再新增', e2.status === 201 && e2Id > 0 && e1008.status === 409 && e1008.body?.data?.reason === 'TRAINING_CAPACITY_REACHED' && e2dup.status === 200 && Number(sql(`SELECT COUNT(*) FROM training_enrollments WHERE session_id=${s1Id};`)) === 1, { enroll: e2.status, enrollmentId: e2Id, db: sql(`SELECT CONCAT(status,'|',employment_id) FROM training_enrollments WHERE id=${e2Id};`), full: e1008.status, fullReason: e1008.body?.data?.reason, duplicate: e2dup.status, rows: sql(`SELECT COUNT(*) FROM training_enrollments WHERE session_id=${s1Id};`) })
    created.training.enrollment1Id = e2Id
    if (e2Id) {
      const chkBad = await admin.post(`/v1/training/sessions/${s1Id}/checkins`, { employment_id: 2, checked_in_at: '2026-12-20T03:00:00Z', checked_out_at: '2026-12-20T01:00:00Z' }, { idempotencyKey: newKey('h-chkbad') })
      const chk = await admin.post(`/v1/training/sessions/${s1Id}/checkins`, { employment_id: 2, checked_in_at: '2026-12-20T01:00:00Z', checked_out_at: '2026-12-20T03:00:00Z' }, { idempotencyKey: newKey('h-chk') })
      const chkId = Number(j(chk).checkin_id)
      const chkDiff = await admin.post(`/v1/training/sessions/${s1Id}/checkins`, { employment_id: 2, checked_in_at: '2026-12-20T01:00:00Z', checked_out_at: '2026-12-20T03:30:00Z' }, { idempotencyKey: newKey('h-chkdiff') })
      const chkSame = await admin.post(`/v1/training/sessions/${s1Id}/checkins`, { employment_id: 2, checked_in_at: '2026-12-20T01:00:00Z', checked_out_at: '2026-12-20T03:00:00Z' }, { idempotencyKey: newKey('h-chksame') })
      rec('H6-TRAINING-CHECKIN', '签到 201 且 DB 时间/study 证据保存；倒序时间 422；不同签退重复被拒 409 TRAINING_CHECKOUT_CONFLICT；相同签退重复 200', chk.status === 201 && chkId > 0 && chkBad.status === 422 && chkDiff.status === 409 && chkDiff.body?.data?.reason === 'TRAINING_CHECKOUT_CONFLICT' && chkSame.status === 200 && Number(sql(`SELECT COUNT(*) FROM training_checkins WHERE enrollment_id=${e2Id} OR (session_id=${s1Id} AND employment_id=2);`)) === 1, { status: chk.status, checkinId: chkId, db: sql(`SELECT CONCAT(checked_in_at,'|',checked_out_at) FROM training_checkins WHERE id=${chkId};`), bad: chkBad.status, badReason: chkBad.body?.data?.reason, conflict: chkDiff.status, conflictReason: chkDiff.body?.data?.reason, same: chkSame.status, rows: sql(`SELECT COUNT(*) FROM training_checkins WHERE session_id=${s1Id} AND employment_id=2;`) })

      const fb = await admin.post('/v1/training/feedback', { enrollment_id: e2Id, rating: 5, comments: 'AI-H 培训反馈优秀', questionnaire: { content: 'good' } }, { idempotencyKey: newKey('h-tfb') })
      const fbId = Number(j(fb).training_feedback_id)
      const comp = await admin.post(`/v1/training/enrollments/${e2Id}/complete`, { attended: true, completion_result: 'PASS', score: 94, completed_on: '2026-12-20' }, { idempotencyKey: newKey('h-comp') })
      const cancelDone = await admin.post(`/v1/training/enrollments/${e2Id}/cancel`, { reason: 'AI-H 尝试取消已完成报名' }, { idempotencyKey: newKey('h-canceldone') })
      rec('H7-TRAINING-FEEDBACK-COMPLETE', '记录培训反馈 201；完成报名 200 且 DB COMPLETED/PASS/94/attended=1；已完成报名不可取消 409 TRAINING_ENROLLMENT_NOT_CANCELLABLE', fb.status === 201 && fbId > 0 && sql(`SELECT CONCAT(rating,'|',status) FROM training_feedback WHERE id=${fbId};`) === '5|RECORDED' && comp.status === 200 && sql(`SELECT CONCAT(status,'|',attended,'|',completion_result,'|',score,'|',DATE(completed_at)) FROM training_enrollments WHERE id=${e2Id};`) === 'COMPLETED|1|PASS|94|2026-12-20' && cancelDone.status === 409 && cancelDone.body?.data?.reason === 'TRAINING_ENROLLMENT_NOT_CANCELLABLE', { feedback: fb.status, fbId, fbDb: sql(`SELECT CONCAT(rating,'|',status) FROM training_feedback WHERE id=${fbId};`), complete: comp.status, enrollDb: sql(`SELECT CONCAT(status,'|',attended,'|',completion_result,'|',score,'|',DATE(completed_at)) FROM training_enrollments WHERE id=${e2Id};`), cancel: cancelDone.status, cancelReason: cancelDone.body?.data?.reason })
      created.training.feedbackId = fbId

      const recs = await admin.get('/v1/training/records?employment_id=2&page=1&page_size=20')
      const recItem = (j(recs).items ?? []).find((x) => Number(x.enrollment_id) === e2Id)
      const rep = await admin.get(`/v1/training/reports?plan_id=${planId}`)
      rec('H8-TRAINING-RECORDS-REPORT', '培训记录查询 200 反映已完成报名/签到/反馈；培训报表 200 可按计划读取', recs.status === 200 && !!recItem && Number(recItem.feedback_count) >= 1 && Number(recItem.checkin_count) === 1 && rep.status === 200, { records: recs.status, item: recItem ? { status: recItem.status, study_minutes: recItem.study_minutes, checkin_count: recItem.checkin_count, feedback_count: recItem.feedback_count } : null, reportStatus: rep.status, reportItems: (j(rep).items ?? []).slice(0, 2) })

      // Session 2: freed seat after cancel, exam requirement, attempt and completion
      const s2 = await admin.post('/v1/training/sessions', { program_id: programId, plan_id: planId, course_id: courseId, starts_on: '2026-12-22', ends_on: '2026-12-22', starts_at: '2026-12-22T01:00:00Z', ends_at: '2026-12-22T03:00:00Z', capacity: 2, location: 'AI-H 考场' }, { idempotencyKey: newKey('h-s2') })
      const s2Id = Number(j(s2).session_id)
      created.training.session2Id = s2Id
      const e2b = await admin.post('/v1/training/enrollments', { session_id: s2Id, employment_id: 2 }, { idempotencyKey: newKey('h-s2e2') })
      const e2bId = Number(j(e2b).enrollment_id)
      const cancel = await admin.post(`/v1/training/enrollments/${e2bId}/cancel`, { reason: 'AI-H 取消报名释放名额' }, { idempotencyKey: newKey('h-cancel') })
      const cancelAgain = await admin.post(`/v1/training/enrollments/${e2bId}/cancel`, { reason: 'AI-H 重复取消' }, { idempotencyKey: newKey('h-cancel2') })
      const completeCancelled = await admin.post(`/v1/training/enrollments/${e2bId}/complete`, { attended: true, completion_result: 'PASS' }, { idempotencyKey: newKey('h-compcancel') })
      const e8 = await admin.post('/v1/training/enrollments', { session_id: s2Id, employment_id: 1008 }, { idempotencyKey: newKey('h-s2e8') })
      const e8Id = Number(j(e8).enrollment_id)
      rec('H9-TRAINING-CANCEL-RELEASE', '取消报名 200 且 DB CANCELLED；重复取消 200 不重复写；已取消报名不可完成 409 TRAINING_ENROLLMENT_NOT_ACTIVE；取消后释放名额可再报名 201', e2b.status === 201 && cancel.status === 200 && sql(`SELECT status FROM training_enrollments WHERE id=${e2bId};`) === 'CANCELLED' && cancelAgain.status === 200 && completeCancelled.status === 409 && completeCancelled.body?.data?.reason === 'TRAINING_ENROLLMENT_NOT_ACTIVE' && e8.status === 201 && e8Id > 0 && Number(sql(`SELECT COUNT(*) FROM training_enrollments WHERE session_id=${s2Id};`)) === 2, { enroll: e2b.status, enrollmentId: e2bId, cancel: cancel.status, db: sql(`SELECT status FROM training_enrollments WHERE id=${e2bId};`), cancelAgain: cancelAgain.status, completeCancelled: completeCancelled.status, completeReason: completeCancelled.body?.data?.reason, enrollAfterRelease: e8.status, e8Id, rows: sql(`SELECT COUNT(*) FROM training_enrollments WHERE session_id=${s2Id};`) })
      created.training.enrollment8Id = e8Id

      if (s2Id && e8Id) {
        const exam = await admin.post('/v1/training/exams', { session_id: s2Id, code: `AI_H_EXAM_${ST}`.toUpperCase(), title: 'AI-H 结业考试', passing_score: 60, max_score: 100, publish: true }, { idempotencyKey: newKey('h-exam') })
        const examId = Number(j(exam).exam_id)
        const examPub = await admin.post(`/v1/training/exams/${examId}/publish`, {}, { idempotencyKey: newKey('h-exampub') })
        const compNoAttempt = await admin.post(`/v1/training/enrollments/${e8Id}/complete`, { attended: true, completion_result: 'PASS' }, { idempotencyKey: newKey('h-compnoatt') })
        const attempt = await admin.post(`/v1/training/exams/${examId}/attempts`, { enrollment_id: e8Id, score: 86, answers: { q1: 'A' } }, { idempotencyKey: newKey('h-attempt') })
        const attemptId = Number(j(attempt).attempt_id)
        const compAfter = await admin.post(`/v1/training/enrollments/${e8Id}/complete`, { attended: true, completion_result: 'PASS' }, { idempotencyKey: newKey('h-compafter') })
        rec('H10-TRAINING-EXAM-ATTEMPT', '创建并已发布考试 201 PUBLISHED；重复发布已发布考试 409；无考试记录完成被拒 409 TRAINING_EXAM_ATTEMPT_REQUIRED；提交 86 分考试 201，完成后报名 DB COMPLETED/PASS/score=86 与考试通过一致', exam.status === 201 && examId > 0 && sql(`SELECT status FROM training_exams WHERE id=${examId};`) === 'PUBLISHED' && examPub.status === 409 && compNoAttempt.status === 409 && compNoAttempt.body?.data?.reason === 'TRAINING_EXAM_ATTEMPT_REQUIRED' && attempt.status === 201 && attemptId > 0 && compAfter.status === 200 && sql(`SELECT CONCAT(status,'|',completion_result,'|',score) FROM training_enrollments WHERE id=${e8Id};`) === 'COMPLETED|PASS|86' && sql(`SELECT COUNT(*) FROM training_exam_attempts WHERE id=${attemptId} AND enrollment_id=${e8Id};`) === '1', { exam: exam.status, examId, examDb: sql(`SELECT CONCAT(status,'|',passing_score,'|',max_score,'|',version) FROM training_exams WHERE id=${examId};`), publishAgain: examPub.status, publishAgainReason: examPub.body?.data?.reason, noAttempt: compNoAttempt.status, noAttemptReason: compNoAttempt.body?.data?.reason, attempt: attempt.status, attemptId, attemptDb: sql(`SELECT CONCAT(score,'|',passed) FROM training_exam_attempts WHERE id=${attemptId};`), completeAfter: compAfter.status, enrollmentDb: sql(`SELECT CONCAT(status,'|',completion_result,'|',score) FROM training_enrollments WHERE id=${e8Id};`) })
      }
    }
  }
}

// ===== Performance lifecycle =====
{
  const tpl = await admin.post('/v1/performance/templates', { code: `AI_H_PT_${ST}`.toUpperCase(), name: 'AI-H 绩效模板', sections: [{ key: 'goals', weight: 70 }, { key: 'competency', weight: 30 }] }, { idempotencyKey: newKey('h-pt') })
  const tplId = Number(j(tpl).template_id)
  const tplBad = await admin.post('/v1/performance/templates', { code: `AI_H_PTBAD_${ST}`.toUpperCase(), name: 'AI-H 权重非法模板', sections: [{ key: 'goals', weight: 70 }, { key: 'competency', weight: 20 }] }, { idempotencyKey: newKey('h-ptbad') })
  rec('H11-PERF-TEMPLATE', '创建绩效模板 201 (权重和=100) 且 DB 版本=1；权重和≠100 被拒 422 INVALID_WEIGHT_TOTAL', tpl.status === 201 && tplId > 0 && sql(`SELECT CONCAT(JSON_LENGTH(sections_json),'|',version) FROM performance_templates WHERE id=${tplId};`) === '2|1' && tplBad.status === 422 && tplBad.body?.data?.reason === 'INVALID_WEIGHT_TOTAL', { status: tpl.status, tplId, db: sql(`SELECT CONCAT(JSON_LENGTH(sections_json),'|',version) FROM performance_templates WHERE id=${tplId};`), bad: tplBad.status, badReason: tplBad.body?.data?.reason })

  const ind = await admin.post('/v1/performance/indicators', { code: `AI_H_IND_${ST}`.toUpperCase(), name: 'AI-H 绩效指标', category: 'PERFORMANCE', data_source: 'MANUAL', description: 'AI-H 测试指标', active: true }, { idempotencyKey: newKey('h-ind') })
  const indId = Number(j(ind).indicator_id)
  const indDup = await admin.post('/v1/performance/indicators', { code: `AI_H_IND_${ST}`.toUpperCase(), name: 'AI-H 重复指标' }, { idempotencyKey: newKey('h-inddup') })
  rec('H12-PERF-INDICATOR', '创建绩效指标 201 且 DB 落库；重复编码 409 PERFORMANCE_INDICATOR_DUPLICATE', ind.status === 201 && indId > 0 && sql(`SELECT CONCAT(name,'|',category,'|',active) FROM performance_indicators WHERE id=${indId};`) === 'AI-H 绩效指标|PERFORMANCE|1' && indDup.status === 409 && indDup.body?.data?.reason === 'PERFORMANCE_INDICATOR_DUPLICATE', { status: ind.status, indId, db: sql(`SELECT CONCAT(name,'|',category,'|',active) FROM performance_indicators WHERE id=${indId};`), dup: indDup.status, dupReason: indDup.body?.data?.reason })

  const cyc = await admin.post('/v1/performance/cycles', { name: `AI-H 绩效周期 ${ST}`, period_from: '2026-01-01', period_to: '2026-12-31' }, { idempotencyKey: newKey('h-cyc') })
  const cycleId = Number(j(cyc).cycle_id)
  const cycBad = await admin.post('/v1/performance/cycles', { name: `AI-H 非法周期 ${ST}`, period_from: '2026-12-31', period_to: '2026-01-01' }, { idempotencyKey: newKey('h-cycbad') })
  rec('H13-PERF-CYCLE', '创建绩效周期 201 且 DB ACTIVE；结束早于开始 422', cyc.status === 201 && cycleId > 0 && sql(`SELECT CONCAT(status,'|',period_from,'|',period_to) FROM performance_cycles WHERE id=${cycleId};`) === 'ACTIVE|2026-01-01|2026-12-31' && cycBad.status === 422, { status: cyc.status, cycleId, db: sql(`SELECT CONCAT(status,'|',period_from,'|',period_to) FROM performance_cycles WHERE id=${cycleId};`), bad: cycBad.status, badFields: cycBad.body?.data?.fields })
  created.performance = { templateId: tplId, indicatorId: indId, cycleId }

  if (cycleId) {
    const goal = await admin.post('/v1/performance/goals', { cycle_id: cycleId, employment_id: 2, indicator_id: indId, title: 'AI-H 业绩目标', target_value: '100', weight: 60, due_on: '2026-12-31' }, { idempotencyKey: newKey('h-goal') })
    const goalId = Number(j(goal).goal_id)
    rec('H14-PERF-GOAL', '创建绩效目标 201 且 DB 落库(周期/员工/指标/权重)', goal.status === 201 && goalId > 0 && sql(`SELECT CONCAT(cycle_id,'|',employment_id,'|',indicator_id,'|',weight,'|',status) FROM performance_goals WHERE id=${goalId};`) === `${cycleId}|2|${indId}|60|DRAFT`, { status: goal.status, goalId, db: sql(`SELECT CONCAT(cycle_id,'|',employment_id,'|',indicator_id,'|',weight,'|',status) FROM performance_goals WHERE id=${goalId};`) })

    const rev = await admin.post('/v1/performance/reviews', { cycle_id: cycleId, employment_id: 2, self_assessment: 'AI-H 自评：目标达成', self_rating: 'B' }, { idempotencyKey: newKey('h-rev') })
    const revId = Number(j(rev).review_id)
    created.performance.reviewId = revId
    rec('H15-PERF-REVIEW-CREATE', '创建绩效评价草稿 201 且 DB DRAFT，自评写入', rev.status === 201 && revId > 0 && sql(`SELECT CONCAT(status,'|',self_rating,'|',self_assessment) FROM performance_reviews WHERE id=${revId};`) === 'DRAFT|B|AI-H 自评：目标达成', { status: rev.status, revId, db: sql(`SELECT CONCAT(status,'|',self_rating,'|',self_assessment) FROM performance_reviews WHERE id=${revId};`), reason: rev.body?.data?.reason })

    if (revId) {
      const sub = await admin.post(`/v1/performance/reviews/${revId}/submit`, { manager_assessment: 'AI-H 主管评价：表现优秀', manager_rating: 'A' }, { idempotencyKey: newKey('h-revsub') })
      const subAgain = await admin.post(`/v1/performance/reviews/${revId}/submit`, { manager_assessment: 'AI-H 重复提交', manager_rating: 'C' }, { idempotencyKey: newKey('h-revsub2') })
      rec('H16-PERF-REVIEW-SUBMIT', '提交绩效评价 200 且 DB SUBMITTED、manager_rating=A；已提交再次编辑 409 REVIEW_DECIDED 且原值不变', sub.status === 200 && sql(`SELECT CONCAT(status,'|',self_rating,'|',manager_rating,'|',manager_assessment) FROM performance_reviews WHERE id=${revId};`) === 'SUBMITTED|B|A|AI-H 主管评价：表现优秀' && subAgain.status === 409 && subAgain.body?.data?.reason === 'REVIEW_DECIDED' && sql(`SELECT manager_rating FROM performance_reviews WHERE id=${revId};`) === 'A', { submit: sub.status, db: sql(`SELECT CONCAT(status,'|',self_rating,'|',manager_rating) FROM performance_reviews WHERE id=${revId};`), again: subAgain.status, againReason: subAgain.body?.data?.reason })

      const cal = await admin.post(`/v1/performance/reviews/${revId}/calibration`, { calibrated_rating: 'A+', reason: 'AI-H 校准会调整为 A+' }, { idempotencyKey: newKey('h-cal') })
      const calId = Number(j(cal).calibration_id)
      const fb = await admin.post('/v1/performance/feedback', { cycle_id: cycleId, review_id: revId, from_employment_id: 3, to_employment_id: 2, feedback_type: 'MANAGER', rating: 'A', comments: 'AI-H 主管反馈', anonymous: false }, { idempotencyKey: newKey('h-pfb') })
      const fbId = Number(j(fb).feedback_id)
      rec('H17-PERF-CALIBRATE-FEEDBACK', '校准绩效评价 200 且 DB calibrated_rating=A+、校准记录 previous=A；写入绩效反馈 201 且 DB 落库', cal.status === 200 && calId > 0 && sql(`SELECT CONCAT(calibrated_rating,'|',self_rating,'|',manager_rating) FROM performance_reviews WHERE id=${revId};`) === 'A+|B|A' && sql(`SELECT CONCAT(previous_rating,'|',calibrated_rating) FROM performance_calibrations WHERE id=${calId};`) === 'A|A+' && fb.status === 201 && fbId > 0 && sql(`SELECT COUNT(*) FROM performance_feedback WHERE id=${fbId};`) === '1', { calibration: cal.status, calId, reviewDb: sql(`SELECT CONCAT(calibrated_rating,'|',self_rating,'|',manager_rating) FROM performance_reviews WHERE id=${revId};`), calDb: sql(`SELECT CONCAT(previous_rating,'|',calibrated_rating) FROM performance_calibrations WHERE id=${calId};`), feedback: fb.status, fbId, fbDb: sql(`SELECT CONCAT(feedback_type,'|',rating,'|',comments) FROM performance_feedback WHERE id=${fbId};`) })

      const pub = await admin.post(`/v1/performance/cycles/${cycleId}/publish`, {}, { idempotencyKey: newKey('h-pub') })
      const snaps = sql(`SELECT COUNT(*) FROM performance_result_snapshots WHERE cycle_id=${cycleId};`)
      const snapRow = sql(`SELECT CONCAT(final_rating,'|',calibrated_rating,'|',manager_rating,'|',self_rating) FROM performance_result_snapshots WHERE cycle_id=${cycleId} LIMIT 1;`)
      const pubAgain = await admin.post(`/v1/performance/cycles/${cycleId}/publish`, {}, { idempotencyKey: newKey('h-pub2') })
      rec('H18-PERF-PUBLISH', '发布绩效周期 200 且 DB PUBLISHED、写入不可变结果快照(final_rating=A+ 校准优先)；重复发布 409 CYCLE_PUBLISHED', pub.status === 200 && sql(`SELECT status FROM performance_cycles WHERE id=${cycleId};`) === 'PUBLISHED' && snaps === '1' && snapRow === 'A+|A+|A|B' && pubAgain.status === 409 && pubAgain.body?.data?.reason === 'CYCLE_PUBLISHED', { publish: pub.status, db: sql(`SELECT CONCAT(status,'|',published_by,'|',published_at IS NOT NULL) FROM performance_cycles WHERE id=${cycleId};`), snapshots: snaps, snapRow, again: pubAgain.status, againReason: pubAgain.body?.data?.reason })

      const afterCal = await admin.post(`/v1/performance/reviews/${revId}/calibration`, { calibrated_rating: 'B', reason: 'AI-H 发布后尝试校准' }, { idempotencyKey: newKey('h-cal2') })
      const afterGoal = await admin.post('/v1/performance/goals', { cycle_id: cycleId, employment_id: 2, title: 'AI-H 发布后目标', target_value: '1', weight: 10 }, { idempotencyKey: newKey('h-goal2') })
      const afterInvite = await admin.post('/v1/performance/reviews', { cycle_id: cycleId, employment_id: 3, self_assessment: 'AI-H 发布后新评价' }, { idempotencyKey: newKey('h-rev2') })
      rec('H19-PERF-PUBLISHED-FREEZE', '已发布周期冻结：校准/新建目标/新建评价均 409 CYCLE_PUBLISHED 且 DB 无新增', afterCal.status === 409 && afterCal.body?.data?.reason === 'CYCLE_PUBLISHED' && afterGoal.status === 409 && afterGoal.body?.data?.reason === 'CYCLE_PUBLISHED' && afterInvite.status === 409 && afterInvite.body?.data?.reason === 'CYCLE_PUBLISHED' && sql(`SELECT calibrated_rating FROM performance_reviews WHERE id=${revId};`) === 'A+' && sql(`SELECT COUNT(*) FROM performance_calibrations WHERE review_id=${revId};`) === '1', { calibrate: afterCal.status, calibrateReason: afterCal.body?.data?.reason, goal: afterGoal.status, goalReason: afterGoal.body?.data?.reason, review: afterInvite.status, reviewReason: afterInvite.body?.data?.reason, reviewDb: sql(`SELECT calibrated_rating FROM performance_reviews WHERE id=${revId};`), calRows: sql(`SELECT COUNT(*) FROM performance_calibrations WHERE review_id=${revId};`) })

      const results = await admin.get(`/v1/performance/results?cycle_id=${cycleId}`)
      const resultItem = (j(results).items ?? [])[0] ?? {}
      rec('H20-PERF-RESULTS-SNAPSHOT', '绩效结果读取 200 返回已发布快照(snapshot=true)且 final_rating=A+、review_id 匹配', results.status === 200 && j(results).snapshot === true && j(results).pending === false && Number(resultItem.review_id) === revId && resultItem.final_rating === 'A+', { status: results.status, snapshot: j(results).snapshot, pending: j(results).pending, item: resultItem, keys: Object.keys(j(results)).slice(0, 12) })
    }
  }
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: TD, stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results, created }
fs.writeFileSync(`${OUT}/batchH-training-performance.json`, JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
