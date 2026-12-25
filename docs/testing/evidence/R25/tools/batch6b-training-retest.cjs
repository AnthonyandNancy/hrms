// Corrected training exam/session retest with check-in precondition and
// terminal-session enrollment probe.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, j, createRecorder, db } = require('./http-client.cjs')

const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
const t = ledger.batches['batch6-training-performance'].training
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch6b-training-retest.json'), {
  batch: 'training-retest',
})
const one = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}
const row = q => db.one(q)

async function main() {
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const admin = client(al.session)
  const session2 = t.session2Id
  const exam1 = t.examId
  const e8 = t.enrollment8Id

  // Check in the active enrollment, then submit the exam attempt.
  const chk = await admin.post(
    `/v1/training/sessions/${session2}/checkins`,
    { employment_id: 1008, checked_in_at: '2027-01-12T01:00:00Z', checked_out_at: '2027-01-12T03:00:00Z' },
    { idempotencyKey: newKey('r25-e8chk') },
  )
  const attempt = await admin.post(
    `/v1/training/exams/${exam1}/attempts`,
    { enrollment_id: e8, score: 86, answers: { q1: 'A' } },
    { idempotencyKey: newKey('r25-e8attempt') },
  )
  const comp = await admin.post(
    `/v1/training/enrollments/${e8}/complete`,
    { attended: true, completion_result: 'PASS', completed_on: '2027-01-12' },
    { idempotencyKey: newKey('r25-e8complete') },
  )
  rec(
    'R25-TR10B-EXAM-ATTEMPT-WITH-CHECKIN',
    '',
    '已签到后提交考试 86 分 201（passed=true），完成报名 200 COMPLETED/PASS/86',
    chk.status === 201 &&
      attempt.status === 201 &&
      j(attempt).passed === true &&
      comp.status === 200 &&
      one(`SELECT CONCAT(status,'|',completion_result,'|',score) FROM training_enrollments WHERE id=${e8}`) === 'COMPLETED|PASS|86',
    {
      checkin: chk.status,
      attempt: attempt.status,
      attemptId: j(attempt).attempt_id,
      attemptPassed: j(attempt).passed,
      complete: comp.status,
      enrollment: row(`SELECT id,status,completion_result,score FROM training_enrollments WHERE id=${e8}`),
      completeReason: comp.body?.data?.reason,
    },
  )

  // Complete the session now that no active enrollments remain.
  const term = await admin.patch(`/v1/training/sessions/${session2}`, { status: 'COMPLETED' }, { idempotencyKey: newKey('r25-s2complete2') })
  const termAgain = await admin.patch(`/v1/training/sessions/${session2}`, { status: 'COMPLETED' }, { idempotencyKey: newKey('r25-s2complete3') })
  const editTerm = await admin.patch(`/v1/training/sessions/${session2}`, { capacity: 3 }, { idempotencyKey: newKey('r25-s2edit') })
  rec(
    'R25-TR11B-SESSION-COMPLETE',
    '',
    '无活跃报名后场次可置 COMPLETED 200；同状态重放 200；终态修改容量被 409 TRAINING_SESSION_NOT_EDITABLE',
    term.status === 200 &&
      one(`SELECT status FROM training_sessions WHERE id=${session2}`) === 'COMPLETED' &&
      termAgain.status === 200 &&
      editTerm.status === 409 &&
      editTerm.body?.data?.reason === 'TRAINING_SESSION_NOT_EDITABLE',
    { patch: term.status, again: termAgain.status, edit: editTerm.status, editReason: editTerm.body?.data?.reason, session: row(`SELECT id,status,capacity FROM training_sessions WHERE id=${session2}`) },
  )

  // Terminal-session enrollment probe
  const enrollTerm = await admin.post(
    '/v1/training/enrollments',
    { session_id: session2, employment_id: 1009 },
    { idempotencyKey: newKey('r25-term-enroll') },
  )
  if (enrollTerm.status === 201) {
    const enrId = Number(j(enrollTerm).enrollment_id)
    await admin.post(`/v1/training/enrollments/${enrId}/cancel`, { reason: 'AI_TEST R25 清理终态场次报名' }, { idempotencyKey: newKey('r25-term-cancel') })
    rec(
      'R25-TR11C-TERMINAL-SESSION-ENROLL',
      'BUG-0191',
      '已 COMPLETED 场次仍接受新报名 201 ENROLLED（复现 BUG-0191，已立即取消）',
      false,
      { status: enrollTerm.status, enrollmentId: enrId, session: row(`SELECT id,status FROM training_sessions WHERE id=${session2}`), enrollment: row(`SELECT id,status FROM training_enrollments WHERE id=${enrId}`) },
    )
  } else {
    rec(
      'R25-TR11C-TERMINAL-SESSION-ENROLL',
      '',
      '已 COMPLETED 场次拒绝新报名（4xx）',
      [409, 422].includes(enrollTerm.status),
      { status: enrollTerm.status, code: enrollTerm.body?.code, reason: enrollTerm.body?.data?.reason, fields: enrollTerm.body?.data?.fields },
    )
  }

  flush({})
}

main().catch(e => {
  console.error(e.message)
  flush({ error: e.message })
  process.exit(1)
})
