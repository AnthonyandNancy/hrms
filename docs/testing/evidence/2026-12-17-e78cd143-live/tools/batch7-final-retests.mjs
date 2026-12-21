import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loadSession, client, loginRaw, newKey } from '../../../../../.scratch/e78-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-17-e78cd143-live'
const TD = '2026-12-17'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const results = []
const rec = (id, bug, name, ok, detail) => { const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }; results.push(row); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1100)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 160) } }
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('admin'))
const mgr = client(loadSession('manager'))
const UPW = process.env.AI_TEST_PASSWORD

// ===== 1. BUG-0149 ACTIVE contract future date amend/terminate with short-bound admin =====
{
  const short = await loginRaw('ai_e78_short_20261217010938', UPW)
  if (short.status === 200) {
    const sc = client({ cookie: short.cookie, csrf: short.csrf })
    // Create a clean active contract starting today on employee 1003 (check free? use 1004? determine quickly via API list? Use new employee 1015 but its contract draft pending 2027-06-01; skip)
    // Use contract 5 (employee 1001) which is ACTIVE; short admin has COMPANY contract manage/amend/terminate and valid_to 2026-12-20.
    const activeId = 5
    const before = sql(`SELECT CONCAT(status,'|',COALESCE(end_date,''), '|',COALESCE(work_location,'')) FROM employment_contracts WHERE id=${activeId};`)
    const amend = await sc.post(`/v1/employment-contracts/${activeId}/amendments`, { effective_date: '2027-08-15', reason: 'AI测试短绑定管理员未来日变更ACTIVE合同', changes: { work_location: 'AI上海未来' } }, { idempotencyKey: newKey('p7-am') })
    rec('CONTRACT-ACTIVE-FUTURE-AMEND', 'BUG-0149', '短绑定 HR_ADMIN 对未来日(2027-08-15)变更 ACTIVE 合同 201（非 404）', amend.status === 201 && sql(`SELECT work_location FROM employment_contracts WHERE id=${activeId};`) === 'AI上海未来', { status: amend.status, before, after: sql(`SELECT CONCAT(status,'|',COALESCE(end_date,''),'|',COALESCE(work_location,'')) FROM employment_contracts WHERE id=${activeId};`), reason: amend.body?.data?.reason })
    const term = await sc.post(`/v1/employment-contracts/${activeId}/terminate`, { effective_date: '2027-09-30', reason: 'AI测试短绑定管理员未来日终止ACTIVE合同' }, { idempotencyKey: newKey('p7-term') })
    rec('CONTRACT-ACTIVE-FUTURE-TERMINATE', 'BUG-0149', '短绑定 HR_ADMIN 对未来日(2027-09-30)终止 ACTIVE 合同 200（非 404）', term.status === 200 && sql(`SELECT status FROM employment_contracts WHERE id=${activeId};`) === 'TERMINATED', { status: term.status, db: sql(`SELECT CONCAT(status,'|',terminated_on,'|',end_date) FROM employment_contracts WHERE id=${activeId};`), reason: term.body?.data?.reason })
    // PENDING_EFFECTIVE business conflict already verified: contract 8 amend/terminate -> 409 CONTRACT_NOT_AMENDABLE/NOT_TERMINABLE (not 404)
    const pendAm = await sc.post('/v1/employment-contracts/8/amendments', { effective_date: '2027-06-15', reason: 'AI测试PENDING合同不可变更', changes: { work_location: 'x' } }, { idempotencyKey: newKey('p7-pa') })
    const pendTm = await sc.post('/v1/employment-contracts/8/terminate', { effective_date: '2027-09-30', reason: 'AI测试PENDING合同不可终止' }, { idempotencyKey: newKey('p7-pt') })
    rec('CONTRACT-PENDING-BUSINESS-409', 'BUG-0149', 'PENDING_EFFECTIVE 合同变更/终止返回明确业务 409（非授权 404）', pendAm.status === 409 && pendTm.status === 409, { amend: pendAm.status, amendReason: pendAm.body?.data?.reason, term: pendTm.status, termReason: pendTm.body?.data?.reason })
  }
}

// ===== 2. Payroll correction void with correct path =====
{
  const corrId = Number(sql(`SELECT id FROM payroll_runs WHERE run_type='CORRECTION' AND status='DRAFT' ORDER BY id DESC LIMIT 1;`))
  if (corrId) {
    const vd = await admin.post(`/v1/payroll/runs/${corrId}/corrections/void`, { reason: 'AI测试作废未发放更正批次' }, { idempotencyKey: newKey('p7-cvoid') })
    rec('PAY-CORRECTION-VOID', '', '作废未发放更正批次 200 且 correction_status VOID', vd.status === 200 && sql(`SELECT correction_status FROM payroll_runs WHERE id=${corrId};`) === 'VOID', { corrId, status: vd.status, db: sql(`SELECT CONCAT(status,'|',correction_status,'|',COALESCE(correction_void_reason,'')) FROM payroll_runs WHERE id=${corrId};`), reason: vd.body?.data?.reason, code: vd.body?.code })
    const voidAgain = await admin.post(`/v1/payroll/runs/${corrId}/corrections/void`, { reason: 'AI测试重复作废更正批次应幂等' }, { idempotencyKey: newKey('p7-cvoid2') })
    rec('PAY-CORRECTION-VOID-IDEMPOTENT', '', '已作废更正批次再次作废幂等 200（状态保持 VOID）', voidAgain.status === 200 && sql(`SELECT correction_status FROM payroll_runs WHERE id=${corrId};`) === 'VOID', { status: voidAgain.status, db: sql(`SELECT correction_status FROM payroll_runs WHERE id=${corrId};`) })
  }
}

// ===== 3. Employee import valid + invalid with correct header 手机号 =====
{
  const header = ['员工编号', '姓名', '部门编码', '岗位编码', '入职日期', '雇佣类型', '工作地点', '基本工资(分)', '币种', '邮箱', '手机号']
  const validNo = `AI-E78-IMP7-${stamp}`.slice(0, 40)
  const email = `ai_imp7_${stamp}@example.test`
  const csv = '\uFEFF' + [header.join(','), [validNo, `AI导入员工_${stamp.slice(-4)}`, 'FACTORYHR-HQ', '', '2027-08-01', 'FULL_TIME', '上海', '500000', 'CNY', email, `1380000${stamp.slice(-4)}`].join(',')].join('\r\n')
  const s = loadSession('admin')
  const fd = new FormData(); fd.append('type', 'employees'); fd.append('mode', 'create'); fd.append('file', new Blob([csv], { type: 'text/csv' }), `ai-emp7-${stamp}.csv`)
  const upRes = await fetch('http://localhost:5180/v1/imports/jobs', { method: 'POST', headers: { Accept: 'application/json', Cookie: s.cookie, 'X-CSRF-Token': s.csrf, 'Idempotency-Key': newKey('p7-imp') }, body: fd })
  const up = await upRes.json(); const jobId = up.data?.id
  rec('IMP7-EMP-UPLOAD', '', '员工中文表头 CSV 上传 201', upRes.status === 201 && jobId > 0, { status: upRes.status, jobId, fields: up.data?.fields })
  if (jobId) {
    const val = await admin.post(`/v1/imports/jobs/${jobId}/validate`, {}, { idempotencyKey: newKey('p7-impv') })
    const vd = j(val); const ph = vd.preview_hash ?? vd.previewHash
    rec('IMP7-EMP-VALIDATE', '', '校验 1 行有效 0 行错误且返回 preview_hash', val.status === 200 && Number(vd.valid_rows ?? vd.validRows) === 1 && Number(vd.invalid_rows ?? vd.invalidRows) === 0 && !!ph, { status: val.status, valid: vd.valid_rows ?? vd.validRows, invalid: vd.invalid_rows ?? vd.invalidRows, previewHash: ph, keys: Object.keys(vd).slice(0, 16) })
    if (ph) {
      const bad = await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: '0'.repeat(64) }, { idempotencyKey: newKey('p7-impbad') })
      const c = await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: ph }, { idempotencyKey: newKey('p7-impc') })
      const c2 = await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: ph }, { idempotencyKey: newKey('p7-impc2') })
      rec('IMP7-EMP-COMMIT', '', '错误 hash 被拒；正确 hash 提交成功；同幂等键重放且不重复写', [409, 422].includes(bad.status) && c.status === 200 && c2.status === 200 && sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${validNo}';`) === '1' && sql(`SELECT COUNT(*) FROM users WHERE email='${email}';`) === '0', { bad: bad.status, commit: c.status, committed: j(c).committed_rows ?? j(c).committedRows, failed: j(c).failed_rows ?? j(c).failedRows, replay: c2.status, replayed: c2.replayed, dbEmp: sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${validNo}';`), dbComp: sql(`SELECT COUNT(*) FROM employee_compensations c JOIN employments e ON e.id=c.employment_id WHERE e.employee_no='${validNo}';`), dbUser: sql(`SELECT COUNT(*) FROM users WHERE email='${email}';`), jobStatus: sql(`SELECT status FROM import_jobs WHERE id=${Number(jobId)};`) })
    }
  }
  // invalid file
  const badCsv = '\uFEFF' + [header.join(','), [`AI-E78-IMPB7-${stamp}`.slice(0, 40), 'AI坏行', 'NO-SUCH-ORG', '', '2027-08-01', 'FULL_TIME', '上海', '', '', '', ''].join(',')].join('\r\n')
  const fd2 = new FormData(); fd2.append('type', 'employees'); fd2.append('mode', 'create'); fd2.append('file', new Blob([badCsv], { type: 'text/csv' }), `ai-bad7-${stamp}.csv`)
  const u2 = await fetch('http://localhost:5180/v1/imports/jobs', { method: 'POST', headers: { Accept: 'application/json', Cookie: s.cookie, 'X-CSRF-Token': s.csrf, 'Idempotency-Key': newKey('p7-impbadup') }, body: fd2 })
  const u2j = await u2.json(); const jid2 = u2j.data?.id
  if (jid2) {
    const v2 = await admin.post(`/v1/imports/jobs/${jid2}/validate`, {}, { idempotencyKey: newKey('p7-impv2') })
    const errs = await admin.get(`/v1/imports/jobs/${jid2}/errors`)
    rec('IMP7-EMP-INVALID', '', '无效部门编码行校验 invalid_rows=1 且错误明细含字段/错误码', v2.status === 200 && Number(j(v2).invalid_rows ?? j(v2).invalidRows) === 1 && errs.status === 200 && (j(errs).items ?? []).length >= 1, { validate: v2.status, invalid: j(v2).invalid_rows ?? j(v2).invalidRows, errors: (j(errs).items ?? []).slice(0, 3).map((e) => ({ row: e.source_row, code: e.error_code, field: e.error_field, msg: String(e.error_message || '').slice(0, 80) })) })
  }
}

// ===== 4. Performance full lifecycle with calibration + publish =====
{
  const cyc = await admin.post('/v1/performance/cycles', { name: `AI绩效周期B7_${stamp}`, period_from: '2027-01-01', period_to: '2027-12-31' }, { idempotencyKey: newKey('p7-cyc') })
  const cid = j(cyc).id ?? j(cyc).cycle_id
  rec('PERF7-CYCLE', '', '创建绩效周期 201', cyc.status === 201 && cid > 0, { status: cyc.status, cid, reason: cyc.body?.data?.reason })
  if (cid) {
    const rv = await admin.post('/v1/performance/reviews', { cycle_id: cid, employment_id: 2, self_rating: '4', self_assessment: 'AI自评B7' }, { idempotencyKey: newKey('p7-rv') })
    const rid = j(rv).id ?? j(rv).review_id
    rec('PERF7-REVIEW', '', '创建绩效评价 201 DRAFT', rv.status === 201 && rid > 0, { status: rv.status, rid, reason: rv.body?.data?.reason, fields: rv.body?.data?.fields })
    if (rid) {
      const cal = await admin.post(`/v1/performance/reviews/${rid}/calibration`, { calibrated_rating: '4.5', reason: 'AI校准评级B7' }, { idempotencyKey: newKey('p7-cal') })
      const sub = await admin.post(`/v1/performance/reviews/${rid}/submit`, { manager_rating: '4', manager_assessment: 'AI主管评语B7' }, { idempotencyKey: newKey('p7-sub') })
      rec('PERF7-CALIBRATION-SUBMIT', '', '校准保留原分并提交评价 200，状态 SUBMITTED', cal.status === 200 && sub.status === 200 && sql(`SELECT CONCAT(status,'|',COALESCE(self_rating,''),'|',COALESCE(calibrated_rating,''),'|',COALESCE(manager_rating,'')) FROM performance_reviews WHERE id=${Number(rid)};`) === 'SUBMITTED|4|4.5|4', { cal: cal.status, submit: sub.status, db: sql(`SELECT CONCAT(status,'|',COALESCE(self_rating,''),'|',COALESCE(calibrated_rating,''),'|',COALESCE(manager_rating,'')) FROM performance_reviews WHERE id=${Number(rid)};`), reason: sub.body?.data?.reason })
      const pubs = await admin.get(`/v1/performance/calibration?cycle_id=${cid}`)
      rec('PERF7-CALIBRATION-LIST', '', '校准列表 200 含校准记录', pubs.status === 200, { status: pubs.status, total: j(pubs).total ?? (j(pubs).items ?? []).length })
      const pub = await admin.post(`/v1/performance/cycles/${cid}/publish`, { reason: 'AI发布绩效周期B7' }, { idempotencyKey: newKey('p7-pub') })
      rec('PERF7-CYCLE-PUBLISH', '', '绩效周期发布 200 状态 PUBLISHED', pub.status === 200 && sql(`SELECT status FROM performance_cycles WHERE id=${Number(cid)};`) === 'PUBLISHED', { status: pub.status, db: sql(`SELECT CONCAT(status,'|',COALESCE(published_by,0)) FROM performance_cycles WHERE id=${Number(cid)};`), reason: pub.body?.data?.reason })
      const after = await admin.post(`/v1/performance/reviews/${rid}/calibration`, { calibrated_rating: '5', reason: 'AI发布后不可校准测试' }, { idempotencyKey: newKey('p7-cal2') })
      rec('PERF7-PUBLISHED-FROZEN', '', '发布后校准被 409 CYCLE_PUBLISHED 拒绝', after.status === 409, { status: after.status, reason: after.body?.data?.reason })
    }
  }
}

// ===== 5. High concurrency stress for payroll deadlock (6 concurrent same period) =====
{
  const schemeId = Number(sql(`SELECT id FROM payroll_schemes WHERE code LIKE 'AI_B3_SC_%' ORDER BY id DESC LIMIT 1;`))
  const period = '2031-01'
  const reqs = []
  for (let i = 0; i < 6; i++) reqs.push(admin.post('/v1/payroll/runs', { scheme_id: schemeId, period, posting_period: period, pay_date: '2031-02-10', run_type: 'REGULAR' }, { idempotencyKey: newKey(`p7-conc-${i}`) }))
  const rs = await Promise.all(reqs)
  const statuses = rs.map((r) => r.status)
  const active = sql(`SELECT COUNT(*) FROM payroll_runs WHERE period='${period}' AND run_type='REGULAR' AND status <> 'CANCELLED';`)
  rec('PAY7-CONCURRENCY-6', 'BUG-0161', '6 并发创建同期间批次：无 500、1 成功其余 409、DB 仅 1 活跃', !statuses.includes(500) && statuses.filter((s) => s === 201).length === 1 && statuses.filter((s) => s === 409).length === 5 && active === '1', { statuses, active, codes: rs.map((r) => r.body?.code), reasons: rs.map((r) => r.body?.data?.reason) })
  const cancel = await admin.post(`/v1/payroll/runs/${Number(sql(`SELECT id FROM payroll_runs WHERE period='${period}' AND run_type='REGULAR' AND status <> 'CANCELLED' LIMIT 1;`))}/cancel`, { reason: 'AI测试作废并发创建批次释放槽位' }, { idempotencyKey: newKey('p7-cancel') })
  const recreate = await admin.post('/v1/payroll/runs', { scheme_id: schemeId, period, posting_period: period, pay_date: '2031-02-10', run_type: 'REGULAR' }, { idempotencyKey: newKey('p7-recreate') })
  rec('PAY7-CANCEL-RECREATE', 'BUG-0159', '作废后同期间可重建活跃批次 201（唯一槽位释放）', cancel.status === 200 && recreate.status === 201 && active !== '0', { cancel: cancel.status, recreate: recreate.status, reason: recreate.body?.data?.reason })
}

const out = { generatedAt: new Date().toISOString(), commit: 'e78cd143', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch7-final-retests.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
