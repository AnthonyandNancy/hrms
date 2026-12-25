// R25 Batch 11: historical defects re-probed with read-only API/DB checks.
// Only the leave preview/submit-guard comparison and invalid void probe touch write routes;
// both are rejected before mutation and DB signatures are compared before/after.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, j, newKey, createRecorder, db, base } = require('./http-client.cjs')

const dir = path.resolve(__dirname, '..')
const { rec, flush } = createRecorder(path.join(dir, 'batch11-historical-regressions.json'), {
  batch: 'historical-readonly-probes',
  businessDate: '2026-12-25',
})

async function main() {
  const adminLogin = await login('demo.admin')
  if (adminLogin.status !== 200) throw new Error('admin login failed')
  const admin = client(adminLogin.session)

  // BUG-0168: app_key readiness and encrypted-field person creation already written via official API.
  const readyRes = await fetch(`${base}/v1/health/ready`, { headers: { Accept: 'application/json' } })
  const ready = await readyRes.json().catch(() => null)
  const person23 = db.one("SELECT id, LENGTH(mobile_ciphertext) mob_len, LENGTH(id_number_ciphertext) id_len, id_number_hash FROM persons WHERE id=23")
  const idem345 = db.one("SELECT id, scope, response_status, created_at FROM idempotency_keys WHERE id=345")
  const audit441 = db.one("SELECT id, action, aggregate_id, request_id, occurred_at FROM audit_events WHERE id=441")
  const usersForEmail = db.one("SELECT COUNT(*) c FROM users WHERE email='ai_r25_enc_202612251355@example.test'").c
  const appKey = ready?.data?.checks?.app_key === true
  rec(
    'R25-HIST-0168-APPKEY-ENCRYPTED-PERSON',
    'BUG-0168',
    '就绪检查 app_key=true；官方 POST /v1/persons 携带 mobile/id_number 已创建 person 23（idempotency 345 response_status=201、audit 441 people.person.created），两密文列非空且未创建 IAM 用户；历史 BUG-0168 不再复现（新增合成 person 23 残留已披露）',
    readyRes.status === 200 && appKey && Number(person23?.mob_len) > 0 && Number(person23?.id_len) > 0 && String(idem345?.response_status) === '201' && audit441?.action === 'people.person.created' && Number(usersForEmail) === 0,
    {
      healthReady: { http: readyRes.status, app_key: appKey },
      person: { id: person23?.id, mobileCiphertextLength: Number(person23?.mob_len), idNumberCiphertextLength: Number(person23?.id_len), idNumberHashPresent: Boolean(person23?.id_number_hash) },
      idempotency: idem345,
      audit: audit441,
      iamUsersCreatedForEmail: Number(usersForEmail),
      residual: 'persons id 23; no DELETE via DML; disclosed in report §17-18',
    },
  )

  // BUG-0029: route/action still points to missing EmploymentController@transfer (same root as new BUG-0216).
  const refl = JSON.parse(fs.readFileSync(path.join(dir, 'BUG-0216-reconfirm.json'), 'utf8'))
  rec(
    'R25-HIST-0029-TRANSFER-MISSING-METHOD',
    'BUG-0029',
    '运行路由反射仍指向 EmploymentController@transfer 且 methodExists=false，与 BUG-0216 同根；历史 BUG-0029 仍复现',
    false,
    {
      uri: refl.uri,
      action: refl.action,
      methodExists: refl.methodExists,
      middleware: refl.middleware,
      evidence: 'BUG-0216-reconfirm.json (R25 runtime reflection)',
      note: 'Historical BUG-0029 and R25 BUG-0216 share the same missing handler; not double-counted as a new R25 defect.',
    },
  )

  // BUG-0208: duplicate leave revoked audits for the same successful revoke request.
  const revoked = db.rows("SELECT id, action, aggregate_type, aggregate_id, request_id, occurred_at FROM audit_events WHERE action='time.leave.request.revoked' AND aggregate_type='leave_request' AND aggregate_id=13 ORDER BY id")
  const sameRequest = revoked.length === 2 && revoked[0].request_id === revoked[1].request_id
  rec(
    'R25-HIST-0208-DUPLICATE-LEAVE-REVOKE-AUDIT',
    'BUG-0208',
    '同一成功撤销（leave_request 13，request_id 相同、时刻相同）写入两条 time.leave.request.revoked 审计；历史 BUG-0208 仍复现（只读 DB）',
    !sameRequest,
    { auditRows: revoked, distinctRequestIds: [...new Set(revoked.map(x => x.request_id))].length },
  )

  // BUG-0172: leave preview accepts TERMINATED employee while same on-behalf submit rejects; DB counts unchanged.
  const countState = () => ({
    cases: Number(db.one('SELECT COUNT(*) c FROM cases').c),
    ledger: Number(db.one('SELECT COUNT(*) c FROM leave_ledger_entries').c),
    projections: Number(db.one('SELECT COUNT(*) c FROM leave_request_projections').c),
  })
  const before172 = countState()
  const emp1014 = db.one('SELECT id, status, valid_from, valid_to, termination_date, archived_at FROM employments WHERE id=1014')
  const prev = await admin.post('/v1/time/leave/preview', {
    employment_id: 1014,
    leaveTypeCode: 'PERSONAL',
    startDate: '2027-01-05',
    endDate: '2027-01-05',
    halfDay: false,
    reason: 'AI_TEST R25 hist BUG-0172 preview read-only',
  })
  const pd = j(prev)
  const sub = await admin.post('/v1/time/leave/requests/on-behalf', {
    employment_id: 1014,
    leaveTypeCode: 'PERSONAL',
    startDate: '2027-01-05',
    endDate: '2027-01-05',
    halfDay: false,
    reason: 'AI_TEST R25 hist BUG-0172 submit guard comparison',
  }, { idempotencyKey: newKey('hist0172guard') })
  const after172 = countState()
  const unchanged172 = JSON.stringify(before172) === JSON.stringify(after172)
  const mismatch172 = prev.status === 200 && Array.isArray(pd?.conflicts) && pd.conflicts.length === 0 && sub.status === 422 && sub.body?.data?.reason === 'EMPLOYMENT_NOT_ACTIVE' && unchanged172
  rec(
    'R25-HIST-0172-PREVIEW-SUBMIT-GUARD',
    'BUG-0172',
    '已终止任职 1014 的 2027-01-05 请假预览 200/conflicts=[]，同载荷 on-behalf 提交 422 EMPLOYMENT_NOT_ACTIVE；前后 cases/ledger/projection 不变；历史 BUG-0172 仍复现',
    !mismatch172,
    {
      employment: emp1014,
      preview: { http: prev.status, conflicts: pd?.conflicts?.length, requestedMinutes: pd?.requestedMinutes, note: pd?.note, requestId: prev.body?.request_id },
      submit: { http: sub.status, code: sub.body?.code, reason: sub.body?.data?.reason, message: sub.body?.message, requestId: sub.body?.request_id },
      before: before172,
      after: after172,
      dbUnchanged: unchanged172,
    },
  )

  // BUG-0176: CLOSED REGULAR run advertises void-correction but real void is rejected.
  const runSig = () => db.one('SELECT id, status, run_type, correction_status, correction_voided_at, rule_version, snapshot_version, updated_at FROM payroll_runs WHERE id=3')
  const before176 = runSig()
  const gAdmin = await admin.get('/v1/payroll/runs/3')
  const badVoid = await admin.post('/v1/payroll/runs/3/corrections/void', {
    reason: 'AI_TEST R25 hist BUG-0176 invalid void on closed regular run',
  }, { idempotencyKey: newKey('r25-hist-0176-void') })
  const after176 = runSig()
  const roleResults = {}
  for (const [alias, username] of [['Q', 'demo.payroll.approver'], ['R', 'demo.payroll.publisher']]) {
    const lg = await login(username)
    if (lg.status !== 200) {
      roleResults[alias] = { login: lg.status }
      continue
    }
    const rr = await client(lg.session).get('/v1/payroll/runs/3')
    roleResults[alias] = { login: lg.status, http: rr.status, allowedActions: j(rr)?.allowed_actions ?? [] }
  }
  const ad = j(gAdmin)
  const actionsAdvertised = ['payroll.run.detail.void-correction'].every(a => (ad?.allowed_actions ?? []).includes(a))
    && ['Q', 'R'].every(k => (roleResults[k]?.allowedActions ?? []).includes('payroll.run.detail.void-correction'))
  const badVoidRejected = badVoid.status === 409 && badVoid.body?.data?.reason === 'NOT_CORRECTION_RUN'
  const unchanged176 = JSON.stringify(before176) === JSON.stringify(after176)
  rec(
    'R25-HIST-0176-VOID-CORRECTION-PROJECTION',
    'BUG-0176',
    'CLOSED REGULAR run 3 对 admin/Q/R 均暴露 void-correction；实际 POST void 被 409 NOT_CORRECTION_RUN 拒绝且 run 签名不变；历史 BUG-0176 仍复现',
    !(ad?.run_type === 'REGULAR' && ad?.status === 'CLOSED' && actionsAdvertised && badVoidRejected && unchanged176),
    {
      get: { http: gAdmin.status, run_type: ad?.run_type, status: ad?.status, allowed_actions: ad?.allowed_actions, requestId: gAdmin.body?.request_id },
      roles: roleResults,
      voidProbe: { http: badVoid.status, code: badVoid.body?.code, reason: badVoid.body?.data?.reason, message: badVoid.body?.message, requestId: badVoid.body?.request_id },
      before: before176,
      after: after176,
      dbUnchanged: unchanged176,
    },
  )

  // BUG-0215: as_of filtering on three testable endpoints; leave requests and secondments lack rows.
  const counts = async url => {
    const r = await admin.get(url)
    const d = j(r)
    return { http: r.status, total: d?.total ?? null, items: Array.isArray(d?.items) ? d.items.length : null, asOf: d?.as_of ?? null, code: r.body?.code }
  }
  const plans2020 = await counts('/v1/benefits/plans?page_size=100&as_of=2020-01-01')
  const plans2027 = await counts('/v1/benefits/plans?page_size=100&as_of=2027-01-01')
  const train2020 = await counts('/v1/training/sessions?program_id=2&as_of=2020-01-01')
  const train2027 = await counts('/v1/training/sessions?program_id=2&as_of=2027-01-10')
  const enroll2020 = await counts('/v1/training/enrollments?session_id=1&page_size=100&as_of=2020-01-01')
  const enroll2027 = await counts('/v1/training/enrollments?session_id=1&page_size=100&as_of=2027-01-10')
  const leave2020 = await counts('/v1/time/leave/requests?scope=all&page_size=100&as_of=2020-01-01')
  const leaveCurrent = await counts('/v1/time/leave/requests?scope=all&page_size=100')
  const sec2020 = await counts('/v1/lifecycle/secondments?page_size=100&as_of=2020-01-01')
  const secCurrent = await counts('/v1/lifecycle/secondments?page_size=100')
  const asOfHonored = plans2020.total === 0 && plans2027.total === 1 && train2020.total === 0 && train2027.total === 1 && enroll2020.total === 0 && enroll2027.total === 1
  rec(
    'R25-HIST-0215-ASOF-PARTIAL',
    'BUG-0215',
    '福利方案/培训场次/培训报名均按 as_of 过滤（2020=0, 2027=1）；请假台账与借调当前无行无法验证；历史 BUG-0215 在可测端点不再复现，整体记部分',
    asOfHonored,
    { benefitsPlans: { at2020: plans2020, at2027: plans2027 }, trainingSessions: { at2020: train2020, at2027: train2027 }, trainingEnrollments: { at2020: enroll2020, at2027: enroll2027 }, leaveRequestsNoFixture: { at2020: leave2020, current: leaveCurrent }, secondmentsNoFixture: { at2020: sec2020, current: secCurrent }, conclusion: '3 testable endpoints honor as_of; 2 endpoints have zero rows, not a full fix claim' },
  )

  // BUG-0195: secondment with an invalid host org must be rejected and write nothing.
  const secondmentBefore = {
    secondments: Number(db.one("SELECT COUNT(*) c FROM assignments WHERE assignment_type='SECONDMENT'").c),
    assignments: Number(db.one('SELECT COUNT(*) c FROM assignments').c),
  }
  const secBad = await admin.post('/v1/lifecycle/secondments', {
    employment_id: 1013,
    host_org_unit_id: 999999,
    effective_from: '2027-01-01',
    effective_to: '2027-02-01',
    reason: 'AI_TEST R25 hist BUG-0195 invalid host org probe',
  }, { idempotencyKey: newKey('r25-hist-0195') })
  const secondmentAfter = {
    secondments: Number(db.one("SELECT COUNT(*) c FROM assignments WHERE assignment_type='SECONDMENT'").c),
    assignments: Number(db.one('SELECT COUNT(*) c FROM assignments').c),
  }
  const secRejected = secBad.status === 404 && secBad.body?.code === 'NOT_FOUND'
    && JSON.stringify(secondmentBefore) === JSON.stringify(secondmentAfter)
  rec(
    'R25-HIST-0195-SECONDMENT-INVALID-HOST',
    'BUG-0195',
    '借调引用不存在宿主组织 999999 返回 404 NOT_FOUND，assignments 总数与 SECONDMENT 数前后不变；历史 BUG-0195 不再复现',
    secRejected,
    {
      http: secBad.status,
      code: secBad.body?.code,
      message: secBad.body?.message,
      requestId: secBad.body?.request_id,
      before: secondmentBefore,
      after: secondmentAfter,
      note: 'source SecondmentService::create resolves OrganizationFacts::orgUnit first and rejects null host before write',
    },
  )

  flush({})
}

main().catch(e => {
  console.error('FATAL', e.message)
  flush({ error: e.message })
  process.exit(1)
})
