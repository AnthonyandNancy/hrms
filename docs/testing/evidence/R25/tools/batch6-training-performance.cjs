// R25 Batch 6: Training lifecycle (incl. capacity, cancelled-enrollment
// checkin, terminal-session enrollment, cross-course exam) and Performance.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, stamp, j, createRecorder, db } = require('./http-client.cjs')

const TD = '2026-12-25'
const ST = stamp()
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch6-training-performance.json'), {
  batch: 'training-performance',
  businessDate: TD,
})
const created = { businessDate: TD, at: new Date().toISOString(), stamp: ST, training: {}, performance: {} }
const one = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}
const row = q => db.one(q)
const rows = q => db.rows(q)

async function main() {
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const admin = client(al.session)

  // ===== Training =====
  const planCode = `AI_R25_TPLAN_${ST}`.toUpperCase().slice(0, 64)
  const plan = await admin.post(
    '/v1/training/plans',
    { code: planCode, title: `AI_TEST R25 培训计划 ${ST}`, year: 2026, budget_cents: 80000, currency: 'CNY' },
    { idempotencyKey: newKey('r25-tplan') },
  )
  const planId = Number(j(plan).plan_id)
  created.training.planId = planId
  const planDup = await admin.post(
    '/v1/training/plans',
    { code: planCode, title: 'AI_TEST R25 重复计划', year: 2026, budget_cents: 1 },
    { idempotencyKey: newKey('r25-tplandup') },
  )
  rec(
    'R25-TR1-TRAINING-PLAN',
    '',
    '创建培训计划 201 且 DB 落库；重复编码 409 TRAINING_PLAN_DUPLICATE',
    plan.status === 201 && planId > 0 && one(`SELECT CONCAT(title,'|',year,'|',budget_cents,'|',currency) FROM training_plans WHERE id=${planId}`) === `AI_TEST R25 培训计划 ${ST}|2026|80000|CNY` && planDup.status === 409 && planDup.body?.data?.reason === 'TRAINING_PLAN_DUPLICATE',
    { status: plan.status, id: planId, db: row(`SELECT id,code,title,year,budget_cents,currency FROM training_plans WHERE id=${planId}`), dup: planDup.status, dupReason: planDup.body?.data?.reason, fields: plan.body?.data?.fields },
  )
  const courseCode = `AI_R25_TCOURSE_${ST}`.toUpperCase().slice(0, 64)
  const course = await admin.post(
    '/v1/training/courses',
    { plan_id: planId, code: courseCode, title: `AI_TEST R25 课程 ${ST}`, instructor: 'AI_TEST 讲师', delivery_mode: 'ONSITE', duration_minutes: 120, cost_cents: 10000, currency: 'CNY', materials: 'AI_TEST 教材' },
    { idempotencyKey: newKey('r25-tcourse') },
  )
  const courseId = Number(j(course).course_id)
  created.training.courseId = courseId
  const courseBad = await admin.post(
    '/v1/training/courses',
    { plan_id: 999999, code: `${courseCode}_BAD`, title: 'AI_TEST 无计划课程' },
    { idempotencyKey: newKey('r25-tcoursebad') },
  )
  rec(
    'R25-TR2-TRAINING-COURSE',
    '',
    '创建课程 201 且挂接计划；不存在计划 422',
    course.status === 201 && courseId > 0 && Number(one(`SELECT plan_id FROM training_courses WHERE id=${courseId}`)) === planId && courseBad.status === 422,
    { status: course.status, id: courseId, db: row(`SELECT id,plan_id,code,title,instructor,delivery_mode,duration_minutes FROM training_courses WHERE id=${courseId}`), badPlan: courseBad.status, badFields: courseBad.body?.data?.fields },
  )
  const program = await admin.post(
    '/v1/training/programs',
    { code: `AI_R25_TPROG_${ST}`.toUpperCase().slice(0, 64), title: `AI_TEST R25 培训项目 ${ST}`, default_capacity: 20 },
    { idempotencyKey: newKey('r25-tprogram') },
  )
  const programId = Number(j(program).program_id)
  created.training.programId = programId
  rec(
    'R25-TR3-TRAINING-PROGRAM',
    '',
    '创建培训项目 201 且 DB 落库（ACTIVE/容量 20）',
    program.status === 201 && programId > 0 && one(`SELECT CONCAT(status,'|',default_capacity) FROM training_programs WHERE id=${programId}`) === 'ACTIVE|20',
    { status: program.status, id: programId, db: row(`SELECT id,code,title,default_capacity,status FROM training_programs WHERE id=${programId}`) },
  )
  const s1 = await admin.post(
    '/v1/training/sessions',
    { program_id: programId, plan_id: planId, course_id: courseId, starts_on: '2027-01-10', ends_on: '2027-01-10', starts_at: '2027-01-10T01:00:00Z', ends_at: '2027-01-10T03:00:00Z', capacity: 1, location: 'AI_TEST 培训室' },
    { idempotencyKey: newKey('r25-ts1') },
  )
  const s1Id = Number(j(s1).session_id)
  created.training.session1Id = s1Id
  const s1Bad = await admin.post(
    '/v1/training/sessions',
    { program_id: programId, starts_on: '2027-01-11', ends_on: '2027-01-10', starts_at: '2027-01-10T05:00:00Z', ends_at: '2027-01-10T04:00:00Z', capacity: 5 },
    { idempotencyKey: newKey('r25-ts1bad') },
  )
  rec(
    'R25-TR4-TRAINING-SESSION',
    '',
    '创建容量 1 场次 201，UTC 时间保存；结束早于开始/日期倒置 422',
    s1.status === 201 && s1Id > 0 && one(`SELECT CONCAT(capacity,'|',status) FROM training_sessions WHERE id=${s1Id}`) === '1|SCHEDULED' && s1Bad.status === 422,
    { status: s1.status, id: s1Id, db: row(`SELECT id,program_id,course_id,starts_on,ends_on,starts_at,ends_at,capacity,status FROM training_sessions WHERE id=${s1Id}`), bad: s1Bad.status, badFields: s1Bad.body?.data?.fields },
  )
  let e1Id = 0
  if (s1Id) {
    const e2 = await admin.post('/v1/training/enrollments', { session_id: s1Id, employment_id: 2 }, { idempotencyKey: newKey('r25-tenr2') })
    e1Id = Number(j(e2).enrollment_id)
    created.training.enrollment1Id = e1Id
    const e1008 = await admin.post('/v1/training/enrollments', { session_id: s1Id, employment_id: 1008 }, { idempotencyKey: newKey('r25-tenr8') })
    const e2dup = await admin.post('/v1/training/enrollments', { session_id: s1Id, employment_id: 2 }, { idempotencyKey: newKey('r25-tenr2dup') })
    rec(
      'R25-TR5-ENROLL-CAPACITY',
      '',
      '报名 201 ENROLLED；容量满后另一员工 409 TRAINING_CAPACITY_REACHED；同员工重复报名 200 不新增',
      e2.status === 201 && e1Id > 0 && one(`SELECT CONCAT(status,'|',employment_id) FROM training_enrollments WHERE id=${e1Id}`) === 'ENROLLED|2' && e1008.status === 409 && e1008.body?.data?.reason === 'TRAINING_CAPACITY_REACHED' && e2dup.status === 200 && one(`SELECT COUNT(*) FROM training_enrollments WHERE session_id=${s1Id}`) === '1',
      { status: e2.status, id: e1Id, db: row(`SELECT id,session_id,employment_id,status FROM training_enrollments WHERE id=${e1Id}`), full: e1008.status, fullReason: e1008.body?.data?.reason, replay: e2dup.status, rows: one(`SELECT COUNT(*) FROM training_enrollments WHERE session_id=${s1Id}`) },
    )
    if (e1Id) {
      const chkBad = await admin.post(`/v1/training/sessions/${s1Id}/checkins`, { employment_id: 2, checked_in_at: '2027-01-10T03:00:00Z', checked_out_at: '2027-01-10T01:00:00Z' }, { idempotencyKey: newKey('r25-chkbad') })
      const chk = await admin.post(`/v1/training/sessions/${s1Id}/checkins`, { employment_id: 2, checked_in_at: '2027-01-10T01:00:00Z', checked_out_at: '2027-01-10T03:00:00Z' }, { idempotencyKey: newKey('r25-chk') })
      const chkId = Number(j(chk).checkin_id)
      const chkDiff = await admin.post(`/v1/training/sessions/${s1Id}/checkins`, { employment_id: 2, checked_in_at: '2027-01-10T01:00:00Z', checked_out_at: '2027-01-10T03:30:00Z' }, { idempotencyKey: newKey('r25-chkdiff') })
      const chkSame = await admin.post(`/v1/training/sessions/${s1Id}/checkins`, { employment_id: 2, checked_in_at: '2027-01-10T01:00:00Z', checked_out_at: '2027-01-10T03:00:00Z' }, { idempotencyKey: newKey('r25-chksame') })
      rec(
        'R25-TR6-CHECKIN',
        '',
        '签到 201 且时间保存；倒序时间 422；不同签退 409 TRAINING_CHECKOUT_CONFLICT；相同签退 200 不新增',
        chk.status === 201 && chkId > 0 && chkBad.status === 422 && chkDiff.status === 409 && chkDiff.body?.data?.reason === 'TRAINING_CHECKOUT_CONFLICT' && chkSame.status === 200 && one(`SELECT COUNT(*) FROM training_checkins WHERE session_id=${s1Id} AND employment_id=2`) === '1',
        { status: chk.status, id: chkId, db: row(`SELECT id,session_id,employment_id,checked_in_at,checked_out_at FROM training_checkins WHERE id=${chkId}`), bad: chkBad.status, conflict: chkDiff.status, conflictReason: chkDiff.body?.data?.reason, same: chkSame.status },
      )
      const fb = await admin.post('/v1/training/feedback', { enrollment_id: e1Id, rating: 5, comments: 'AI_TEST R25 培训反馈', questionnaire: { content: 'good' } }, { idempotencyKey: newKey('r25-tfb') })
      const comp = await admin.post(`/v1/training/enrollments/${e1Id}/complete`, { attended: true, completion_result: 'PASS', score: 94, completed_on: '2027-01-10' }, { idempotencyKey: newKey('r25-tcomp') })
      const cancelDone = await admin.post(`/v1/training/enrollments/${e1Id}/cancel`, { reason: 'AI_TEST R25 已完成报名取消' }, { idempotencyKey: newKey('r25-tcanceldone') })
      rec(
        'R25-TR7-FEEDBACK-COMPLETE',
        '',
        '反馈 201；完成报名 200 DB COMPLETED/PASS/94/attended=1；已完成报名取消被 409 拒绝',
        fb.status === 201 && comp.status === 200 && one(`SELECT CONCAT(status,'|',attended,'|',completion_result,'|',score) FROM training_enrollments WHERE id=${e1Id}`) === 'COMPLETED|1|PASS|94' && cancelDone.status === 409,
        { feedback: fb.status, complete: comp.status, enroll: row(`SELECT id,status,attended,completion_result,score,completed_at FROM training_enrollments WHERE id=${e1Id}`), cancel: cancelDone.status, cancelReason: cancelDone.body?.data?.reason },
      )
      const recs = await admin.get('/v1/training/records?employment_id=2&page=1&page_size=20')
      const recItem = (j(recs).items ?? []).find(x => Number(x.enrollment_id) === e1Id)
      const rep = await admin.get(`/v1/training/reports?plan_id=${planId}`)
      rec(
        'R25-TR8-RECORDS-REPORT',
        '',
        '培训记录查询 200 反映完成报名/签到/反馈；培训报表按计划 200',
        recs.status === 200 && !!recItem && Number(recItem.checkin_count) === 1 && Number(recItem.feedback_count) >= 1 && rep.status === 200,
        { status: recs.status, item: recItem ? { enrollment_id: recItem.enrollment_id, status: recItem.status, study_minutes: recItem.study_minutes, checkin_count: recItem.checkin_count, feedback_count: recItem.feedback_count } : null, reportStatus: rep.status },
      )
    }
  }

  // Session 2 (capacity 2): cancel / checkin-cancelled probe / terminal enrollment probe / exam
  const s2 = await admin.post(
    '/v1/training/sessions',
    { program_id: programId, plan_id: planId, course_id: courseId, starts_on: '2027-01-12', ends_on: '2027-01-12', starts_at: '2027-01-12T01:00:00Z', ends_at: '2027-01-12T03:00:00Z', capacity: 2, location: 'AI_TEST 考场' },
    { idempotencyKey: newKey('r25-ts2') },
  )
  const s2Id = Number(j(s2).session_id)
  created.training.session2Id = s2Id
  if (s2Id) {
    const e2b = await admin.post('/v1/training/enrollments', { session_id: s2Id, employment_id: 2 }, { idempotencyKey: newKey('r25-ts2e2') })
    const e2bId = Number(j(e2b).enrollment_id)
    const cancel = await admin.post(`/v1/training/enrollments/${e2bId}/cancel`, { reason: 'AI_TEST R25 取消报名释放名额' }, { idempotencyKey: newKey('r25-ts2cancel') })
    const cancelAgain = await admin.post(`/v1/training/enrollments/${e2bId}/cancel`, { reason: 'AI_TEST R25 重复取消' }, { idempotencyKey: newKey('r25-ts2cancel2') })
    const compCanceled = await admin.post(`/v1/training/enrollments/${e2bId}/complete`, { attended: true, completion_result: 'PASS' }, { idempotencyKey: newKey('r25-ts2compc') })
    const chkCanceled = await admin.post(`/v1/training/sessions/${s2Id}/checkins`, { employment_id: 2, checked_in_at: '2027-01-12T01:00:00Z' }, { idempotencyKey: newKey('r25-ts2chkc') })
    const e8 = await admin.post('/v1/training/enrollments', { session_id: s2Id, employment_id: 1008 }, { idempotencyKey: newKey('r25-ts2e8') })
    const e8Id = Number(j(e8).enrollment_id)
    created.training.enrollment8Id = e8Id
    rec(
      'R25-TR9-CANCEL-RELEASE',
      '',
      '取消报名 200 且 DB CANCELLED；重复取消 200；已取消不可完成 409；取消后释放名额可再报名 201',
      cancel.status === 200 &&
        one(`SELECT status FROM training_enrollments WHERE id=${e2bId}`) === 'CANCELLED' &&
        cancelAgain.status === 200 &&
        compCanceled.status === 409 &&
        one(`SELECT COUNT(*) FROM training_enrollments WHERE session_id=${s2Id}`) === '2' &&
        e8.status === 201 &&
        e8Id > 0,
      { enroll: e2b.status, id: e2bId, cancel: cancel.status, cancelAgain: cancelAgain.status, compCanceled: compCanceled.status, compReason: compCanceled.body?.data?.reason, chkCanceledStatus: chkCanceled.status, chkCanceledReason: chkCanceled.body?.data?.reason, enrollAfterRelease: e8.status, e8Id, rows: rows(`SELECT id,employment_id,status FROM training_enrollments WHERE session_id=${s2Id} ORDER BY id`) },
    )
    if (chkCanceled.status === 201) {
      rec(
        'R25-TR9B-CANCELLED-CHECKIN-BUG',
        'BUG-0190',
        '已取消报名仍可签到 201（复现 BUG-0190）',
        false,
        { status: chkCanceled.status, id: j(chkCanceled).checkin_id, enrollmentStatus: one(`SELECT status FROM training_enrollments WHERE id=${e2bId}`), session: s2Id, employmentId: 2 },
      )
    } else {
      rec('R25-TR9B-CANCELLED-CHECKIN-GUARD', '', '已取消报名签到被正确拒绝（4xx）', chkCanceled.status >= 400 && chkCanceled.status < 500, { status: chkCanceled.status, code: chkCanceled.body?.code, reason: chkCanceled.body?.data?.reason })
    }

    if (e8Id) {
      const exam = await admin.post('/v1/training/exams', { session_id: s2Id, code: `AI_R25_EXAM_${ST}`.toUpperCase(), title: 'AI_TEST R25 结业考试', passing_score: 60, max_score: 100, publish: true }, { idempotencyKey: newKey('r25-exam') })
      const examId = Number(j(exam).exam_id)
      created.training.examId = examId
      const examPub = await admin.post(`/v1/training/exams/${examId}/publish`, {}, { idempotencyKey: newKey('r25-exampub') })
      const compNoAttempt = await admin.post(`/v1/training/enrollments/${e8Id}/complete`, { attended: true, completion_result: 'PASS' }, { idempotencyKey: newKey('r25-compnoatt') })
      const attempt = await admin.post(`/v1/training/exams/${examId}/attempts`, { enrollment_id: e8Id, score: 86, answers: { q1: 'A' } }, { idempotencyKey: newKey('r25-attempt') })
      const compAfter = await admin.post(`/v1/training/enrollments/${e8Id}/complete`, { attended: true, completion_result: 'PASS' }, { idempotencyKey: newKey('r25-compafter') })
      rec(
        'R25-TR10-EXAM-ATTEMPT',
        '',
        '考试发布 201 PUBLISHED；重复发布 409；无考试记录完成 409；86 分考试 201；完成后报名 COMPLETED/PASS/86',
        exam.status === 201 && examId > 0 && examPub.status === 409 && compNoAttempt.status === 409 && compNoAttempt.body?.data?.reason === 'TRAINING_EXAM_ATTEMPT_REQUIRED' && attempt.status === 201 && compAfter.status === 200 && one(`SELECT CONCAT(status,'|',completion_result,'|',score) FROM training_enrollments WHERE id=${e8Id}`) === 'COMPLETED|PASS|86',
        { exam: exam.status, examId, publishAgain: examPub.status, noAttempt: compNoAttempt.status, noAttemptReason: compNoAttempt.body?.data?.reason, attempt: attempt.status, attemptId: j(attempt).attempt_id, completeAfter: compAfter.status, enrollment: row(`SELECT id,status,completion_result,score FROM training_enrollments WHERE id=${e8Id}`), reason: compAfter.body?.data?.reason },
      )
    }

    // Terminal-session enrollment probe (BUG-0191)
    const term = await admin.patch(`/v1/training/sessions/${s2Id}`, { status: 'COMPLETED' }, { idempotencyKey: newKey('r25-s2complete') })
    const enrollTerminal = await admin.post('/v1/training/enrollments', { session_id: s2Id, employment_id: 1009 }, { idempotencyKey: newKey('r25-enrterm') })
    if (enrollTerminal.status === 201) {
      const termEnrId = Number(j(enrollTerminal).enrollment_id)
      await admin.post(`/v1/training/enrollments/${termEnrId}/cancel`, { reason: 'AI_TEST R25 清理终态场次误报名' }, { idempotencyKey: newKey('r25-enrtermcancel') })
      rec(
        'R25-TR11-TERMINAL-SESSION-ENROLL',
        'BUG-0191',
        '已 COMPLETED 场次仍接受新报名并 201 ENROLLED（复现 BUG-0191，随后已取消）',
        false,
        { sessionPatch: term.status, enrollStatus: enrollTerminal.status, enrollmentId: termEnrId, sessionDb: row(`SELECT id,status FROM training_sessions WHERE id=${s2Id}`), enrollmentDb: row(`SELECT id,status FROM training_enrollments WHERE id=${termEnrId}`) },
      )
    } else {
      rec('R25-TR11-TERMINAL-SESSION-ENROLL', '', '已 COMPLETED 场次拒绝新报名（4xx）', term.status === 200 && enrollTerminal.status >= 400 && enrollTerminal.status < 500, { sessionPatch: term.status, enrollStatus: enrollTerminal.status, reason: enrollTerminal.body?.data?.reason })
    }

    // Cross-course exam probe (BUG-0189): exam tied to course B, enrollment in course A
    const courseB = await admin.post('/v1/training/courses', { plan_id: planId, code: `AI_R25_CRS_B_${ST}`.toUpperCase().slice(0, 64), title: 'AI_TEST R25 课程 B', instructor: 'AI_TEST 讲师B', delivery_mode: 'ONLINE', duration_minutes: 60, cost_cents: 1000, currency: 'CNY' }, { idempotencyKey: newKey('r25-tcrsb') })
    const courseBId = Number(j(courseB).course_id)
    const s3 = await admin.post('/v1/training/sessions', { program_id: programId, plan_id: planId, course_id: courseId, starts_on: '2027-01-14', ends_on: '2027-01-14', starts_at: '2027-01-14T01:00:00Z', ends_at: '2027-01-14T03:00:00Z', capacity: 5, location: 'AI_TEST 课程A场次' }, { idempotencyKey: newKey('r25-ts3') })
    const s3Id = Number(j(s3).session_id)
    const sb = await admin.post('/v1/training/sessions', { program_id: programId, plan_id: planId, course_id: courseBId, starts_on: '2027-01-15', ends_on: '2027-01-15', starts_at: '2027-01-15T01:00:00Z', ends_at: '2027-01-15T03:00:00Z', capacity: 5, location: 'AI_TEST 课程B场次' }, { idempotencyKey: newKey('r25-tsb') })
    const sbId = Number(j(sb).session_id)
    const examB = await admin.post('/v1/training/exams', { session_id: sbId, code: `AI_R25_EXAMB_${ST}`.toUpperCase().slice(0, 64), title: 'AI_TEST R25 课程 B 考试', passing_score: 60, max_score: 100, publish: true }, { idempotencyKey: newKey('r25-examb') })
    const examBId = Number(j(examB).exam_id)
    const e3 = await admin.post('/v1/training/enrollments', { session_id: s3Id, employment_id: 1009 }, { idempotencyKey: newKey('r25-enr3') })
    const e3Id = Number(j(e3).enrollment_id)
    const crossAttempt = await admin.post(`/v1/training/exams/${examBId}/attempts`, { enrollment_id: e3Id, score: 88, answers: { q1: 'B' } }, { idempotencyKey: newKey('r25-crossattempt') })
    if (crossAttempt.status === 201) {
      rec('R25-TR12-CROSS-COURSE-EXAM', 'BUG-0189', '课程 A 报名/学员可提交课程 B 考试并 201 通过（复现 BUG-0189）', false, { status: crossAttempt.status, attemptId: j(crossAttempt).attempt_id, passed: j(crossAttempt).passed, examCourseId: courseBId, enrollmentId: e3Id, enrollmentSessionCourseId: courseId })
    } else {
      rec('R25-TR12-CROSS-COURSE-EXAM', '', '跨课程考试提交被正确拒绝（4xx）', [409, 422].includes(crossAttempt.status), { status: crossAttempt.status, code: crossAttempt.body?.code, reason: crossAttempt.body?.data?.reason, fields: crossAttempt.body?.data?.fields })
    }
  }

  // ===== Performance =====
  const tplCode = `AI_R25_PTPL_${ST}`.toUpperCase().slice(0, 64)
  const tpl = await admin.post('/v1/performance/templates', { code: tplCode, name: 'AI_TEST R25 绩效模板', sections: [{ key: 'goals', weight: 70 }, { key: 'competency', weight: 30 }] }, { idempotencyKey: newKey('r25-ptpl') })
  const tplId = Number(j(tpl).template_id)
  created.performance.templateId = tplId
  const tplBad = await admin.post('/v1/performance/templates', { code: `${tplCode}_BAD`, name: 'AI_TEST R25 非法权重模板', sections: [{ key: 'goals', weight: 70 }, { key: 'competency', weight: 20 }] }, { idempotencyKey: newKey('r25-ptplbad') })
  rec(
    'R25-PF1-TEMPLATE',
    '',
    '创建绩效模板 201（权重和 100）；权重和≠100 被 422 INVALID_WEIGHT_TOTAL',
    tpl.status === 201 && tplId > 0 && Number(one(`SELECT JSON_LENGTH(sections_json) FROM performance_templates WHERE id=${tplId}`)) === 2 && tplBad.status === 422 && tplBad.body?.data?.reason === 'INVALID_WEIGHT_TOTAL',
    { status: tpl.status, id: tplId, db: row(`SELECT id,code,name,version FROM performance_templates WHERE id=${tplId}`), bad: tplBad.status, badReason: tplBad.body?.data?.reason },
  )
  const indCode = `AI_R25_PIND_${ST}`.toUpperCase().slice(0, 64)
  const ind = await admin.post('/v1/performance/indicators', { code: indCode, name: 'AI_TEST R25 指标', category: 'PERFORMANCE', data_source: 'MANUAL', description: 'AI_TEST 指标', active: true }, { idempotencyKey: newKey('r25-pind') })
  const indId = Number(j(ind).indicator_id)
  created.performance.indicatorId = indId
  const indDup = await admin.post('/v1/performance/indicators', { code: indCode, name: 'AI_TEST R25 重复指标' }, { idempotencyKey: newKey('r25-pinddup') })
  rec(
    'R25-PF2-INDICATOR',
    '',
    '创建绩效指标 201 且 DB 落库；重复编码 409 PERFORMANCE_INDICATOR_DUPLICATE',
    ind.status === 201 && indId > 0 && one(`SELECT CONCAT(category,'|',active) FROM performance_indicators WHERE id=${indId}`) === 'PERFORMANCE|1' && indDup.status === 409 && indDup.body?.data?.reason === 'PERFORMANCE_INDICATOR_DUPLICATE',
    { status: ind.status, id: indId, db: row(`SELECT id,code,name,category,data_source,active FROM performance_indicators WHERE id=${indId}`), dup: indDup.status, dupReason: indDup.body?.data?.reason },
  )
  const cyc = await admin.post('/v1/performance/cycles', { name: `AI_TEST R25 绩效周期 ${ST}`, period_from: '2026-01-01', period_to: '2026-12-31' }, { idempotencyKey: newKey('r25-pcyc') })
  const cycleId = Number(j(cyc).cycle_id)
  created.performance.cycleId = cycleId
  const cycBad = await admin.post('/v1/performance/cycles', { name: `AI_TEST R25 非法周期 ${ST}`, period_from: '2026-12-31', period_to: '2026-01-01' }, { idempotencyKey: newKey('r25-pcycbad') })
  rec(
    'R25-PF3-CYCLE',
    '',
    '创建绩效周期 201，DB ACTIVE；结束早于开始 422',
    cyc.status === 201 && cycleId > 0 && one(`SELECT CONCAT(status,'|',period_from,'|',period_to) FROM performance_cycles WHERE id=${cycleId}`) === 'ACTIVE|2026-01-01|2026-12-31' && cycBad.status === 422,
    { status: cyc.status, id: cycleId, db: row(`SELECT id,name,status,period_from,period_to FROM performance_cycles WHERE id=${cycleId}`), bad: cycBad.status, badFields: cycBad.body?.data?.fields },
  )
  if (cycleId) {
    const goal = await admin.post('/v1/performance/goals', { cycle_id: cycleId, employment_id: 2, indicator_id: indId, title: 'AI_TEST R25 业绩目标', target_value: '100', weight: 60, due_on: '2026-12-31' }, { idempotencyKey: newKey('r25-pgoal') })
    const goalId = Number(j(goal).goal_id)
    rec(
      'R25-PF4-GOAL',
      '',
      '创建绩效目标 201 且 DB 落库（DRAFT/权重 60）',
      goal.status === 201 && goalId > 0 && one(`SELECT CONCAT(cycle_id,'|',employment_id,'|',indicator_id,'|',weight,'|',status) FROM performance_goals WHERE id=${goalId}`) === `${cycleId}|2|${indId}|60|DRAFT`,
      { status: goal.status, id: goalId, db: row(`SELECT id,cycle_id,employment_id,indicator_id,title,target_value,weight,status FROM performance_goals WHERE id=${goalId}`) },
    )
    const rev = await admin.post('/v1/performance/reviews', { cycle_id: cycleId, employment_id: 2, self_assessment: 'AI_TEST R25 自评：目标达成', self_rating: 'B' }, { idempotencyKey: newKey('r25-prev') })
    const revId = Number(j(rev).review_id)
    created.performance.reviewId = revId
    rec(
      'R25-PF5-REVIEW-CREATE',
      '',
      '创建绩效评价草稿 201 且 DB DRAFT，自评写入',
      rev.status === 201 && revId > 0 && one(`SELECT CONCAT(status,'|',self_rating,'|',self_assessment) FROM performance_reviews WHERE id=${revId}`) === 'DRAFT|B|AI_TEST R25 自评：目标达成',
      { status: rev.status, id: revId, db: row(`SELECT id,cycle_id,employment_id,status,self_rating,self_assessment FROM performance_reviews WHERE id=${revId}`) },
    )
    if (revId) {
      const sub = await admin.post(`/v1/performance/reviews/${revId}/submit`, { manager_assessment: 'AI_TEST R25 主管评价：优秀', manager_rating: 'A' }, { idempotencyKey: newKey('r25-prevsub') })
      const subAgain = await admin.post(`/v1/performance/reviews/${revId}/submit`, { manager_assessment: 'AI_TEST R25 重复提交', manager_rating: 'C' }, { idempotencyKey: newKey('r25-prevsub2') })
      rec(
        'R25-PF6-REVIEW-SUBMIT',
        '',
        '提交评价 200 DB SUBMITTED/manager_rating=A；再次提交 409 REVIEW_DECIDED 且原值不变',
        sub.status === 200 && one(`SELECT CONCAT(status,'|',self_rating,'|',manager_rating) FROM performance_reviews WHERE id=${revId}`) === 'SUBMITTED|B|A' && subAgain.status === 409 && subAgain.body?.data?.reason === 'REVIEW_DECIDED' && one(`SELECT manager_rating FROM performance_reviews WHERE id=${revId}`) === 'A',
        { submit: sub.status, again: subAgain.status, againReason: subAgain.body?.data?.reason, db: row(`SELECT status,self_rating,manager_rating,manager_assessment FROM performance_reviews WHERE id=${revId}`) },
      )
      const cal = await admin.post(`/v1/performance/reviews/${revId}/calibration`, { calibrated_rating: 'A+', reason: 'AI_TEST R25 校准会调整为 A+' }, { idempotencyKey: newKey('r25-pcal') })
      const calId = Number(j(cal).calibration_id)
      const fb = await admin.post('/v1/performance/feedback', { cycle_id: cycleId, review_id: revId, from_employment_id: 3, to_employment_id: 2, feedback_type: 'MANAGER', rating: 'A', comments: 'AI_TEST R25 主管反馈', anonymous: false }, { idempotencyKey: newKey('r25-pfb') })
      const fbId = Number(j(fb).feedback_id)
      rec(
        'R25-PF7-CALIBRATION-FEEDBACK',
        '',
        '校准评价 200 且 DB calibrated_rating=A+、校准记录 previous=A；反馈 201 且 DB 落库',
        cal.status === 200 && calId > 0 && one(`SELECT CONCAT(calibrated_rating,'|',self_rating,'|',manager_rating) FROM performance_reviews WHERE id=${revId}`) === 'A+|B|A' && one(`SELECT CONCAT(previous_rating,'|',calibrated_rating) FROM performance_calibrations WHERE id=${calId}`) === 'A|A+' && fb.status === 201 && fbId > 0,
        { calibration: cal.status, calId, reviewDb: row(`SELECT calibrated_rating,self_rating,manager_rating FROM performance_reviews WHERE id=${revId}`), calDb: row(`SELECT previous_rating,calibrated_rating FROM performance_calibrations WHERE id=${calId}`), feedback: fb.status, fbId },
      )
      const pub = await admin.post(`/v1/performance/cycles/${cycleId}/publish`, {}, { idempotencyKey: newKey('r25-ppub') })
      const pubAgain = await admin.post(`/v1/performance/cycles/${cycleId}/publish`, {}, { idempotencyKey: newKey('r25-ppub2') })
      const snap = rows(`SELECT final_rating,calibrated_rating,manager_rating,self_rating FROM performance_result_snapshots WHERE cycle_id=${cycleId}`)
      rec(
        'R25-PF8-PUBLISH',
        '',
        '发布周期 200 PUBLISHED，写入结果快照（final_rating=A+）；重复发布 409 CYCLE_PUBLISHED',
        pub.status === 200 && one(`SELECT status FROM performance_cycles WHERE id=${cycleId}`) === 'PUBLISHED' && snap.length === 1 && snap[0].final_rating === 'A+' && pubAgain.status === 409 && pubAgain.body?.data?.reason === 'CYCLE_PUBLISHED',
        { publish: pub.status, cycle: row(`SELECT id,status,published_by,published_at FROM performance_cycles WHERE id=${cycleId}`), snapshots: snap, again: pubAgain.status, againReason: pubAgain.body?.data?.reason },
      )
      const afterCal = await admin.post(`/v1/performance/reviews/${revId}/calibration`, { calibrated_rating: 'B', reason: 'AI_TEST R25 发布后尝试校准' }, { idempotencyKey: newKey('r25-pcal2') })
      const afterGoal = await admin.post('/v1/performance/goals', { cycle_id: cycleId, employment_id: 2, title: 'AI_TEST R25 发布后目标', target_value: '1', weight: 10 }, { idempotencyKey: newKey('r25-pgoal2') })
      const afterInvite = await admin.post('/v1/performance/reviews', { cycle_id: cycleId, employment_id: 3, self_assessment: 'AI_TEST R25 发布后新评价' }, { idempotencyKey: newKey('r25-prev2') })
      rec(
        'R25-PF9-PUBLISHED-FREEZE',
        '',
        '已发布周期冻结：校准/新建目标/新建评价均 409 CYCLE_PUBLISHED，原值不变',
        afterCal.status === 409 && afterCal.body?.data?.reason === 'CYCLE_PUBLISHED' && afterGoal.status === 409 && afterGoal.body?.data?.reason === 'CYCLE_PUBLISHED' && afterInvite.status === 409 && afterInvite.body?.data?.reason === 'CYCLE_PUBLISHED' && one(`SELECT calibrated_rating FROM performance_reviews WHERE id=${revId}`) === 'A+',
        { calibrate: afterCal.status, calibrateReason: afterCal.body?.data?.reason, goal: afterGoal.status, goalReason: afterGoal.body?.data?.reason, review: afterInvite.status, reviewReason: afterInvite.body?.data?.reason, reviewDb: one(`SELECT calibrated_rating FROM performance_reviews WHERE id=${revId}`) },
      )
      const results = await admin.get(`/v1/performance/results?cycle_id=${cycleId}`)
      const item = (j(results).items ?? [])[0] ?? {}
      rec(
        'R25-PF10-RESULTS',
        '',
        '绩效结果读取 200 返回已发布快照（snapshot=true），final_rating=A+',
        results.status === 200 && j(results).snapshot === true && Number(item.review_id) === revId && item.final_rating === 'A+',
        { status: results.status, snapshot: j(results).snapshot, pending: j(results).pending, item, keys: Object.keys(j(results)).slice(0, 12) },
      )
    }
  }

  let ledger = { batches: {} }
  try {
    ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
  } catch {}
  ledger.batches['batch6-training-performance'] = created
  ledger.generatedAt = new Date().toISOString()
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({ created })
}

main().catch(e => {
  console.error('FATAL', e.message)
  flush({ error: e.message, created })
  process.exit(1)
})
