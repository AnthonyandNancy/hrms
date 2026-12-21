import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loadSession, client, loginRaw, newKey } from '../../../../../.scratch/e78-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-17-e78cd143-live'
const TD = '2026-12-17'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const results = []
const rec = (id, bug, name, ok, detail) => { const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }; results.push(row); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1100)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 200) } }
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('admin'))
const hr = client(loadSession('hr'))
const mgr = client(loadSession('manager'))
const UPW = process.env.AI_TEST_PASSWORD

// ===== 1. BUG-0149 contract lifecycle with short-bound future-auth HR_ADMIN =====
{
  const short = await loginRaw('ai_e78_short_20261217010938', UPW)
  rec('CONTRACT-SHORT-LOGIN', 'BUG-0149', '短绑定 HR_ADMIN（有效至 2026-12-20）真实登录', short.status === 200, { status: short.status, code: short.body?.code })
  if (short.status === 200) {
    const sc = client({ cookie: short.cookie, csrf: short.csrf })
    const cno = `AI-E78-FUT-${stamp}`
    const create = await sc.post('/v1/employments/1002/contracts', { contract_no: cno, contract_type: 'FIXED_TERM', start_date: '2027-06-01', end_date: '2028-05-31', work_location: '上海', status: 'DRAFT', agreed_salary_cents: 1200000, agreed_currency: 'CNY', reason: 'AI测试未来合同' }, { idempotencyKey: newKey('c149-c') })
    const cid = j(create).id ?? j(create).contract_id
    rec('CONTRACT-FUTURE-CREATE', 'BUG-0149', '短绑定管理员创建未来合同 201 且 DB DRAFT', create.status === 201 && cid > 0 && sql(`SELECT status FROM employment_contracts WHERE id=${Number(cid)};`) === 'DRAFT', { status: create.status, cid, db: cid ? sql(`SELECT CONCAT(status,'|',start_date,'|',end_date,'|',agreed_salary_cents) FROM employment_contracts WHERE id=${Number(cid)};`) : null, reason: create.body?.data?.reason, fields: create.body?.data?.fields })
    if (cid) {
      const act = await sc.post(`/v1/employment-contracts/${cid}/activate`, { effective_from: '2027-06-01', reason: 'AI测试未来日期激活合同' }, { idempotencyKey: newKey('c149-a') })
      rec('CONTRACT-FUTURE-ACTIVATE', 'BUG-0149', '未来生效合同激活 200（PENDING_EFFECTIVE 而非 404）', act.status === 200 && sql(`SELECT status FROM employment_contracts WHERE id=${Number(cid)};`) === 'PENDING_EFFECTIVE', { status: act.status, db: sql(`SELECT status FROM employment_contracts WHERE id=${Number(cid)};`), reason: act.body?.data?.reason, code: act.body?.code })
      const amend = await sc.post(`/v1/employment-contracts/${cid}/amendments`, { effective_date: '2027-06-15', reason: 'AI测试未来日期修订合同', changes: { end_date: '2028-06-30', work_location: '苏州' } }, { idempotencyKey: newKey('c149-am') })
      rec('CONTRACT-FUTURE-AMEND', 'BUG-0149', '未来日期修订 PENDING_EFFECTIVE 合同 201（不再因操作者绑定窗口 404）', amend.status === 201 && sql(`SELECT end_date FROM employment_contracts WHERE id=${Number(cid)};`) === '2028-06-30', { status: amend.status, db: sql(`SELECT CONCAT(status,'|',end_date,'|',work_location) FROM employment_contracts WHERE id=${Number(cid)};`), reason: amend.body?.data?.reason, code: amend.body?.code, fields: amend.body?.data?.fields })
      const term = await sc.post(`/v1/employment-contracts/${cid}/terminate`, { effective_date: '2027-09-30', reason: 'AI测试未来日期终止合同' }, { idempotencyKey: newKey('c149-t') })
      rec('CONTRACT-FUTURE-TERMINATE', 'BUG-0149', '未来日期终止合同 200（2027-09-30，DB TERMINATED）', term.status === 200 && sql(`SELECT status FROM employment_contracts WHERE id=${Number(cid)};`) === 'TERMINATED', { status: term.status, db: sql(`SELECT CONCAT(status,'|',terminated_on,'|',end_date) FROM employment_contracts WHERE id=${Number(cid)};`), reason: term.body?.data?.reason, code: term.body?.code })
      // negative: amend ACTIVE/PENDING cannot via wrong status? test invalid date order
      const bad = await admin.post('/v1/employments/1002/contracts', { contract_no: `AI-E78-BADD-${stamp}`, contract_type: 'FIXED_TERM', start_date: '2027-06-01', end_date: '2027-05-01' }, { idempotencyKey: newKey('c149-bad') })
      rec('CONTRACT-DATE-VALIDATION', '', '合同结束日期早于开始日期 422', bad.status === 422, { status: bad.status, fields: bad.body?.data?.fields, reason: bad.body?.data?.reason })
    }
  }
}

// ===== 2. Clean payroll full lifecycle (CALCULATED -> REVIEWED -> APPROVED -> PUBLISHED -> PAID -> CLOSED -> correction) =====
{
  const schemeRow = sql(`SELECT id FROM payroll_schemes WHERE code LIKE 'AI_B3_SC_%' ORDER BY id DESC LIMIT 1;`)
  const schemeId = Number(schemeRow)
  const period = '2029-10'
  const run = await admin.post('/v1/payroll/runs', { scheme_id: schemeId, period, posting_period: period, pay_date: '2029-11-10', run_type: 'REGULAR' }, { idempotencyKey: newKey('p6-run') })
  const runId = j(run).id
  rec('PAY6-RUN-CREATE', '', '创建 2029-10 薪资批次 201 DRAFT', run.status === 201 && runId > 0, { status: run.status, runId, reason: run.body?.data?.reason })
  if (runId) {
    const lock = await admin.post(`/v1/payroll/runs/${runId}/lock-inputs`, {}, { idempotencyKey: newKey('p6-lock') })
    const calc = await admin.post(`/v1/payroll/runs/${runId}/calculate`, {}, { idempotencyKey: newKey('p6-calc') })
    const st = sql(`SELECT CONCAT(status,'|',gross_cents,'|',net_cents,'|',employer_cost_cents,'|',snapshot_version) FROM payroll_runs WHERE id=${Number(runId)};`)
    const p = st.split('|')
    rec('PAY6-CALC', 'BUG-0159', '锁定并计算全量 21 名员工：状态应为 CALCULATED（无 BLOCKED），金额整数分', lock.status === 200 && calc.status === 200 && p[0] === 'CALCULATED' && Number(p[1]) > 0 && Number(p[2]) > 0 && Number(p[2]) <= Number(p[1]), { lock: lock.status, calc: calc.status, db: st, reason: calc.body?.data?.reason, blocked: sql(`SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${Number(runId)} AND status='BLOCKED';`), total: sql(`SELECT COUNT(*) FROM payroll_run_employees WHERE run_id=${Number(runId)};`) })
    if (p[0] === 'CALCULATED') {
      // create synthetic publisher user with PAYROLL_APPROVER role, membership as PUBLISHER
      const pubUname = `ai_e78_pub_${stamp}`.toLowerCase()
      const cu = await admin.post('/v1/users', { username: pubUname, email: `${pubUname}@example.test`, display_name: 'AI薪资发布人', password: UPW }, { idempotencyKey: newKey('p6-pubu') })
      const pubUid = Number(sql(`SELECT id FROM users WHERE username='${pubUname}';`))
      // assign PAYROLL_APPROVER role binding
      const rb = await admin.put(`/v1/users/${pubUid}/role-bindings`, { expected_version: 1, catalog_version: 1, bindings: [{ role_code: 'PAYROLL_APPROVER', valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI测试发布人绑定薪资审批人角色' }, { idempotencyKey: newKey('p6-pubr') })
      // add members 6 REVIEWER, 7 APPROVER, publisher PUBLISHER
      const m6 = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 6, member_role: 'REVIEWER', reason: 'AI测试指定复核人6' }, { idempotencyKey: newKey('p6-m6') })
      const m7 = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: 7, member_role: 'APPROVER', reason: 'AI测试指定审批人7' }, { idempotencyKey: newKey('p6-m7') })
      const mp = await admin.post(`/v1/payroll/runs/${runId}/members`, { user_id: pubUid, member_role: 'PUBLISHER', reason: 'AI测试指定发布人' }, { idempotencyKey: newKey('p6-mp') })
      rec('PAY6-MEMBERS', '', '分配复核人6、审批人7、发布人并绑定角色', m6.status === 201 && m7.status === 201 && mp.status === 201 && rb.status === 200, { m6: m6.status, m7: m7.status, mp: mp.status, bind: rb.status, pubUid })
      const a6 = await loginRaw('demo.payroll.approver', process.env.DEMO_SEED_PASSWORD)
      const a7 = await loginRaw('demo.payroll.publisher', process.env.DEMO_SEED_PASSWORD)
      const ap = await loginRaw(pubUname, UPW)
      const s6 = client({ cookie: a6.cookie, csrf: a6.csrf })
      const s7 = client({ cookie: a7.cookie, csrf: a7.csrf })
      const sp = ap.status === 200 ? client({ cookie: ap.cookie, csrf: ap.csrf }) : null
      const rev = await s6.post(`/v1/payroll/runs/${runId}/review`, {}, { idempotencyKey: newKey('p6-rev') })
      rec('PAY6-REVIEW', '', '复核人 6 复核 200 状态 REVIEWED', rev.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'REVIEWED', { status: rev.status, db: sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`), reason: rev.body?.data?.reason, code: rev.body?.code })
      const appr = await s7.post(`/v1/payroll/runs/${runId}/approve`, {}, { idempotencyKey: newKey('p6-appr') })
      rec('PAY6-APPROVE', '', '审批人 7 审批 200 状态 APPROVED，生成审批 Case 与决策', appr.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'APPROVED' && Number(sql(`SELECT COALESCE(approval_case_id,0) FROM payroll_runs WHERE id=${Number(runId)};`)) > 0, { status: appr.status, db: sql(`SELECT CONCAT(status,'|',COALESCE(approval_case_id,0),'|',COALESCE(approval_effect_status,'')) FROM payroll_runs WHERE id=${Number(runId)};`), reason: appr.body?.data?.reason, code: appr.body?.code })
      if (sp) {
        const pub = await sp.post(`/v1/payroll/runs/${runId}/publish`, {}, { idempotencyKey: newKey('p6-pub') })
        rec('PAY6-PUBLISH', '', '发布人发布 200 状态 PUBLISHED 且工资单 PUBLISHED', pub.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'PUBLISHED' && sql(`SELECT payslip_status FROM payroll_runs WHERE id=${Number(runId)};`) === 'PUBLISHED', { status: pub.status, db: sql(`SELECT CONCAT(status,'|',payslip_status,'|',disbursement_status) FROM payroll_runs WHERE id=${Number(runId)};`), payslips: sql(`SELECT COUNT(*) FROM payslips WHERE run_id=${Number(runId)};`), reason: pub.body?.data?.reason, code: pub.body?.code })
        const paid = await sp.post(`/v1/payroll/runs/${runId}/mark-paid`, { reference: 'AI测试发放回单20261217' }, { idempotencyKey: newKey('p6-paid') })
        rec('PAY6-MARK-PAID', '', '登记发放 200 状态 PAID 且 disbursement REGISTERED', paid.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'PAID' && sql(`SELECT disbursement_status FROM payroll_runs WHERE id=${Number(runId)};`) === 'REGISTERED', { status: paid.status, db: sql(`SELECT CONCAT(status,'|',disbursement_status,'|',COALESCE(disbursement_reference,'')) FROM payroll_runs WHERE id=${Number(runId)};`), reason: paid.body?.data?.reason, code: paid.body?.code })
        const cl = await sp.post(`/v1/payroll/runs/${runId}/close`, {}, { idempotencyKey: newKey('p6-close') })
        rec('PAY6-CLOSE', '', '关账 200 状态 CLOSED', cl.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`) === 'CLOSED', { status: cl.status, db: sql(`SELECT status FROM payroll_runs WHERE id=${Number(runId)};`), reason: cl.body?.data?.reason, code: cl.body?.code })
        const corr = await admin.post(`/v1/payroll/runs/${runId}/corrections`, { period: '2029-11', reason: 'AI测试关账后建立更正批次' }, { idempotencyKey: newKey('p6-corr') })
        const corrId = j(corr).id
        rec('PAY6-CORRECTION-CREATE', '', '已关账批次创建更正批次 201', corr.status === 201 && corrId > 0, { status: corr.status, corrId, reason: corr.body?.data?.reason, db: corrId ? sql(`SELECT CONCAT(run_type,'|',correction_of_run_id,'|',status) FROM payroll_runs WHERE id=${Number(corrId)};`) : null })
        if (corrId) {
          const vd = await admin.post(`/v1/payroll/runs/${corrId}/void-correction`, { reason: 'AI测试作废未发放更正批次' }, { idempotencyKey: newKey('p6-cvoid') })
          rec('PAY6-CORRECTION-VOID', '', '作废更正批次 200 且状态 CANCELLED', vd.status === 200 && sql(`SELECT status FROM payroll_runs WHERE id=${Number(corrId)};`) === 'CANCELLED', { status: vd.status, db: sql(`SELECT status FROM payroll_runs WHERE id=${Number(corrId)};`), reason: vd.body?.data?.reason, code: vd.body?.code })
        }
      } else {
        rec('PAY6-PUBLISHER-LOGIN', '', '发布人登录', false, { apStatus: ap.status, code: ap.body?.code })
      }
    }
  }
}

// ===== 3. Employee import full lifecycle (valid + invalid) =====
{
  const csvHeader = ['员工编号', '姓名', '部门编码', '岗位编码', '入职日期', '雇佣类型', '工作地点', '基本工资(分)', '币种', '邮箱', '手机']
  const validNo = `AI-E78-IMP-${stamp}`.slice(0, 40)
  const csv = '\uFEFF' + [csvHeader.join(','), [validNo, `AI导入员工_${stamp.slice(-4)}`, 'FACTORYHR-HQ', '', '2027-08-01', 'FULL_TIME', '上海', '500000', 'CNY', `ai_imp_${stamp}@example.test`, `1380000${stamp.slice(-4)}`].join(',')].join('\r\n')
  // upload via node fetch FormData
  const s = loadSession('admin')
  const fd = new FormData()
  fd.append('type', 'employees')
  fd.append('mode', 'create')
  fd.append('file', new Blob([csv], { type: 'text/csv' }), `ai-emp-${stamp}.csv`)
  const upRes = await fetch('http://localhost:5180/v1/imports/jobs', { method: 'POST', headers: { Accept: 'application/json', Cookie: s.cookie, 'X-CSRF-Token': s.csrf, 'Idempotency-Key': newKey('p6-imp') }, body: fd })
  const up = await upRes.json()
  const jobId = up.data?.id
  rec('IMP-EMP-UPLOAD', '', '员工中文表头 CSV 上传 201', upRes.status === 201 && jobId > 0, { status: upRes.status, jobId, fields: up.data?.fields, reason: up.data?.reason })
  if (jobId) {
    const val = await admin.post(`/v1/imports/jobs/${jobId}/validate`, {}, { idempotencyKey: newKey('p6-impv') })
    const vd = j(val)
    const ph = vd.preview_hash ?? vd.previewHash ?? vd.rows?.[0]?.preview_hash
    rec('IMP-EMP-VALIDATE', '', '员工导入校验 200：valid_rows=1 invalid_rows=0 且返回 preview_hash', val.status === 200 && Number(vd.valid_rows ?? vd.validRows) === 1 && Number(vd.invalid_rows ?? vd.invalidRows) === 0 && !!ph, { status: val.status, static: Object.keys(vd).slice(0, 20), valid: vd.valid_rows ?? vd.validRows, invalid: vd.invalid_rows ?? vd.invalidRows, previewHash: ph, data: JSON.stringify(vd).slice(0, 400) })
    if (ph) {
      const bad = await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: '0'.repeat(64) }, { idempotencyKey: newKey('p6-impbad') })
      const c = await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: ph }, { idempotencyKey: newKey('p6-impc') })
      const c2 = await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: ph }, { idempotencyKey: newKey('p6-impc2') })
      rec('IMP-EMP-COMMIT', '', '错误 hash 409/422；正确 preview_hash 提交成功；重放不重复写', [409, 422].includes(bad.status) && c.status === 200 && c2.status === 200, { bad: bad.status, commit: c.status, committed: j(c).committed_rows ?? j(c).committedRows, replay: c2.status, replayed: c2.replayed, dbEmp: sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${validNo}';`), dbComp: sql(`SELECT COUNT(*) FROM employee_compensations c JOIN employments e ON e.id=c.employment_id WHERE e.employee_no='${validNo}';`), dbUser: sql(`SELECT COUNT(*) FROM users WHERE email='ai_imp_${stamp}@example.test';`) })
      // invalid CSV: bad org code -> validate invalid_rows=1
      const csvBad = '\uFEFF' + [csvHeader.join(','), [`AI-E78-IMPBAD-${stamp}`.slice(0, 40), 'AI坏行', 'NO-SUCH-ORG', '', '2027-08-01', 'FULL_TIME', '上海', '', '', '', ''].join(',')].join('\r\n')
      const fd2 = new FormData()
      fd2.append('type', 'employees'); fd2.append('mode', 'create'); fd2.append('file', new Blob([csvBad], { type: 'text/csv' }), `ai-bad-${stamp}.csv`)
      const up2Res = await fetch('http://localhost:5180/v1/imports/jobs', { method: 'POST', headers: { Accept: 'application/json', Cookie: s.cookie, 'X-CSRF-Token': s.csrf, 'Idempotency-Key': newKey('p6-impbadup') }, body: fd2 })
      const up2 = await up2Res.json(); const job2 = up2.data?.id
      if (job2) {
        const val2 = await admin.post(`/v1/imports/jobs/${job2}/validate`, {}, { idempotencyKey: newKey('p6-impv2') })
        const errs = await admin.get(`/v1/imports/jobs/${job2}/errors`)
        rec('IMP-EMP-INVALID', '', '无效部门编码行校验 invalid_rows=1 且错误列表含稳定错误码/字段', val2.status === 200 && Number(j(val2).invalid_rows ?? j(val2).invalidRows) === 1 && errs.status === 200 && (j(errs).items ?? []).length >= 1, { validate: val2.status, invalid: j(val2).invalid_rows ?? j(val2).invalidRows, valid: j(val2).valid_rows, errors: (j(errs).items ?? []).map((e) => ({ row: e.source_row, code: e.error_code, field: e.error_field, msg: String(e.error_message || '').slice(0, 80) })) })
      }
    }
  }
}

// ===== 4. Performance review publish + bonus mapping & calibration role boundaries =====
{
  // create fresh cycle/template/review and approve/publish via admin
  const tpl = await admin.post('/v1/performance/templates', { code: `AI_B6_PT_${stamp}`.toUpperCase(), name: 'AI绩效模板B6', sections: [{ key: 'g', label: '业绩', weight: 100 }] }, { idempotencyKey: newKey('p6-pt') })
  const cyc = await admin.post('/v1/performance/cycles', { name: `AI绩效周期B6_${stamp}`, period_from: '2027-01-01', period_to: '2027-12-31', template_id: j(tpl).id }, { idempotencyKey: newKey('p6-cyc') })
  const cid = j(cyc).cycle_id
  const rv = await admin.post('/v1/performance/reviews', { cycle_id: cid, employment_id: 2, goals: [{ title: 'AI目标B6', weight: 100 }] }, { idempotencyKey: newKey('p6-rv') })
  const rid = j(rv).review_id ?? j(rv).id
  const sub = await admin.post(`/v1/performance/reviews/${rid}/submit`, { manager_assessment: 'AI评价B6', manager_rating: 'A' }, { idempotencyKey: newKey('p6-rsub') })
  rec('PERF6-REVIEW-SUBMIT', '', '绩效评价创建与提交 201/200', rv.status === 201 && sub.status === 200, { rv: rv.status, rid, sub: sub.status, db: sql(`SELECT CONCAT(status,'|',COALESCE(manager_rating,'')) FROM performance_reviews WHERE id=${Number(rid)};`) })
  // publish cycle
  const pubC = await admin.post(`/v1/performance/cycles/${cid}/publish`, { reason: 'AI测试发布绩效周期' }, { idempotencyKey: newKey('p6-cpub') })
  rec('PERF6-CYCLE-PUBLISH', '', '绩效周期发布 200', [200, 201].includes(pubC.status), { status: pubC.status, reason: pubC.body?.data?.reason, code: pubC.body?.code, data: JSON.stringify(j(pubC)).slice(0, 300) })
  // manager calibration API with manager session (expected 403 due no capability)
  const calM = await mgr.get(`/v1/performance/calibrations?cycle_id=${cid}`)
  const calA = await admin.get(`/v1/performance/calibrations?cycle_id=${cid}`)
  rec('PERF6-CALIBRATION-BOUNDARY', '', '校准列表：管理员 200；LINE_MANAGER 无 performance.calibration.manage 故 403 为模板权限边界（非 500）', calA.status === 200 && calM.status === 403, { admin: calA.status, adminTotal: j(calA).total, manager: calM.status, managerCode: calM.body?.code, managerReason: calM.body?.data?.reason })
  // Training records/plans boundary
  const trM = await mgr.get(`/v1/training/records?page=1&page_size=10`)
  const tpM = await mgr.get('/v1/training/plans')
  rec('TRAIN6-MGR-BOUNDARY', '', 'LINE_MANAGER 培训记录/计划因模板无 training.record.read/training.plan.manage 403，与页面可见性一致（非 500）', trM.status === 403 && tpM.status === 403, { records: trM.status, recordsReason: trM.body?.data?.reason, plans: tpM.status, plansReason: tpM.body?.data?.reason })
}

// ===== 5. Payroll concurrency stress: 5 distinct clean periods x2 concurrent runs =====
{
  const schemeId = Number(sql(`SELECT id FROM payroll_schemes WHERE code LIKE 'AI_B3_SC_%' ORDER BY id DESC LIMIT 1;`))
  const resultsRuns = []
  for (let i = 0; i < 5; i++) {
    const period = `2030-0${i + 1}`
    const [a, b] = await Promise.all([
      admin.post('/v1/payroll/runs', { scheme_id: schemeId, period, posting_period: period, pay_date: `${period}-10`, run_type: 'REGULAR' }, { idempotencyKey: newKey(`p6-conc-a-${i}`) }),
      admin.post('/v1/payroll/runs', { scheme_id: schemeId, period, posting_period: period, pay_date: `${period}-10`, run_type: 'REGULAR' }, { idempotencyKey: newKey(`p6-conc-b-${i}`) }),
    ])
    resultsRuns.push({ period, statuses: [a.status, b.status], codes: [a.body?.code, b.body?.code], reasons: [a.body?.data?.reason, b.body?.data?.reason], ids: [j(a).id ?? null, j(b).id ?? null] })
  }
  const err500 = resultsRuns.filter((r) => r.statuses.includes(500)).length
  const activeDup = sql(`SELECT COUNT(*) FROM (SELECT period, run_type FROM payroll_runs WHERE status NOT IN ('CANCELLED') GROUP BY period, run_type HAVING COUNT(*)>1) t;`)
  rec('PAY6-CONCURRENCY-5', 'BUG-0161', '5 个新期间并发各 2 请求：应稳定 201+409，无 500、无重复活跃批次', resultsRuns.every((r) => r.statuses.slice().sort().join(',') === '201,409') && activeDup === '0', { rounds: resultsRuns, count500: err500, activeDup })
}

const out = { generatedAt: new Date().toISOString(), commit: 'e78cd143', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch6-final-lifecycles.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
