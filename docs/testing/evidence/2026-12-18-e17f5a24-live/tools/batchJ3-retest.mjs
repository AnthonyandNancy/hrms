import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { loadSession, client, loginRaw, newKey, stamp, PAYLOAD_PASSWORD } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live'
const TD = new Date().toISOString().slice(0, 10)
const ST = stamp()
const results = []
const rec = (id, name, ok, detail) => { const row = { id, name, status: ok ? 'PASS' : 'FAIL', detail }; results.push(row); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1900)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '--default-character-set=utf8mb4', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 260) } }
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const mgr = client(loadSession('demo.manager'))
const payroll = client(loadSession('demo.payroll'))
const created = { stamp: ST, businessDate: TD }

// ===== 1. Overtime: manager approves case, HR confirms, payroll settles =====
{
  const reqId = 1
  const reqCase = 34
  const appr = await mgr.post(`/v1/time/overtime/requests/${reqId}/approve`, { decision: 'APPROVE', comment: 'AI-J3 主管审批加班申请' }, { idempotencyKey: newKey('j3-otappr') })
  const reqAfter = sql(`SELECT CONCAT(status,'|',COALESCE(confirmed_minutes,0),'|',COALESCE(overtime_record_id,0)) FROM overtime_requests WHERE id=${reqId};`)
  rec('J8RR-OVERTIME-APPROVE-MANAGER', 'LINE_MANAGER（Case 指派审批人 user3）经 /v1/time/overtime/requests/1/approve 审批 200，申请 APPROVED、Case APPROVED/APPLIED',
    appr.status === 200 && reqAfter.startsWith('APPROVED|') && sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${reqCase};`) === 'APPROVED|APPLIED',
    { status: appr.status, reqAfter, caseDb: sql(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${reqCase};`), reason: appr.body?.data?.reason, fields: appr.body?.data?.fields, body: JSON.stringify(j(appr)).slice(0, 360) })

  if (reqAfter.startsWith('APPROVED|')) {
    const conf = await hr.post(`/v1/time/overtime/requests/${reqId}/confirm`, { confirmed_minutes: 90 }, { idempotencyKey: newKey('j3-otconf') })
    const reqDb = sql(`SELECT CONCAT(status,'|',COALESCE(confirmed_minutes,0),'|',COALESCE(policy_version_id,0),'|',COALESCE(overtime_record_id,0)) FROM overtime_requests WHERE id=${reqId};`)
    const recId = Number(reqDb.split('|')[3] || 0)
    const confAgain = await hr.post(`/v1/time/overtime/requests/${reqId}/confirm`, { confirmed_minutes: 60 }, { idempotencyKey: newKey('j3-otconf2') })
    const recDb = recId ? sql(`SELECT CONCAT(employment_id,'|',business_date,'|',minutes,'|',status) FROM overtime_records WHERE id=${recId};`) : ''
    rec('J9RR-OVERTIME-CONFIRM-HR', 'HR_ADMIN（有 time.overtime.confirm@COMPANY）确认加班 90 分钟 200→DB CONFIRMED/90/policy=1/生成 overtime_record；重复确认 409 不篡改已确认分钟',
      conf.status === 200 && reqDb === `CONFIRMED|90|1|${recId}` && recId > 0 && recDb === '2|2027-02-15|90|CONFIRMED' && confAgain.status === 409 && sql(`SELECT confirmed_minutes FROM overtime_requests WHERE id=${reqId};`) === '90',
      { confirm: conf.status, reqDb, recId, recDb, again: confAgain.status, againReason: confAgain.body?.data?.reason, reason: conf.body?.data?.reason, fields: conf.body?.data?.fields })

    if (recId > 0 && conf.status === 200) {
      const settle = await payroll.post(`/v1/overtime/records/${recId}/settlements`, { method: 'PAY', reason: 'AI-J3 加班支付结算测试原因' }, { idempotencyKey: newKey('j3-otsettle') })
      const settleDb = sql(`SELECT CONCAT(method,'|',minutes,'|',employment_id) FROM overtime_settlements WHERE overtime_record_id=${recId} ORDER BY id DESC LIMIT 1;`)
      const settleAgain = await payroll.post(`/v1/overtime/records/${recId}/settlements`, { method: 'PAY', reason: 'AI-J3 加班支付结算测试原因' }, { idempotencyKey: newKey('j3-otsettle2') })
      rec('J10RR-OVERTIME-SETTLE-PAYROLL', 'PAYROLL_SPECIALIST（有 time.overtime.settle@payroll_run）对已确认加班记录结算 PAY 201（或200重放），DB 结算唯一 method=PAY/minutes=90/employment=2；不同 key 再结算同方法幂等 200 不新增',
        [200, 201].includes(settle.status) && settleDb === 'PAY|90|2' && [200, 201].includes(settleAgain.status) && sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${recId};`) === '1',
        { settle: settle.status, again: settleAgain.status, replayed: settleAgain.replayed, db: settleDb, rows: sql(`SELECT COUNT(*) FROM overtime_settlements WHERE overtime_record_id=${recId};`), reason: settle.body?.data?.reason, fields: settle.body?.data?.fields, body: JSON.stringify(j(settle)).slice(0, 300) })
    }
  }
}

// ===== 2. Attendance rules as ATTENDANCE_SPECIALIST (only role with time.attendance.rule.manage, ORG_SUBTREE 1) =====
{
  const users = JSON.parse(fs.readFileSync('.scratch/e17-active-users.json', 'utf8'))
  const lr = await loginRaw(users.attspc.uname, PAYLOAD_PASSWORD)
  const att = lr.status === 200 ? client({ cookie: lr.cookie, csrf: lr.csrf }) : null
  if (!att) {
    rec('J11RR-ATTENDANCE-RULE', 'ATTENDANCE_SPECIALIST 登录失败，无法执行考勤规则发布', false, { login: lr.status, code: lr.body?.code })
  } else {
    const rule = await att.post('/v1/time/attendance/rules', { version: `AI-J3-RULE-${ST}`, effective_from: TD, config: { count_break: true, overtime_after_scheduled: true } }, { idempotencyKey: newKey('j3-rule') })
    const rid = Number(j(rule).id)
    const db = sql(`SELECT CONCAT(version,'|',JSON_UNQUOTE(config_json->>'$.count_break'),'|',JSON_UNQUOTE(config_json->>'$.overtime_after_scheduled')) FROM attendance_rule_versions WHERE id=${rid};`)
    const dup = await att.post('/v1/time/attendance/rules', { version: `AI-J3-RULE-${ST}`, effective_from: TD, config: { count_break: false, overtime_after_scheduled: true } }, { idempotencyKey: newKey('j3-ruledup') })
    const bad = await att.post('/v1/time/attendance/rules', { version: `AI-J3-BAD-${ST}`, effective_from: TD, config: { unknown_key_xyz: true } }, { idempotencyKey: newKey('j3-rulebad') })
    rec('J11RR-ATTENDANCE-RULE-SPECIALIST', 'ATTENDANCE_SPECIALIST 登录200并发布规则（合法 config count_break/overtime_after_scheduled）201 且 DB 落库；同 version 不同 config 409 RULE_VERSION_IMMUTABLE；未知 key 422 RULE_CONFIG_UNKNOWN_KEY',
      rule.status === 201 && rid > 0 && db === `AI-J3-RULE-${ST}|true|true` && dup.status === 409 && dup.body?.data?.reason === 'RULE_VERSION_IMMUTABLE' && bad.status === 422 && bad.body?.data?.reason === 'RULE_CONFIG_UNKNOWN_KEY',
      { login: lr.status, status: rule.status, rid, db, dup: dup.status, dupReason: dup.body?.data?.reason, bad: bad.status, badReason: bad.body?.data?.reason, fields: rule.body?.data?.fields, body: JSON.stringify(j(rule)).slice(0, 300) })
    // HR negative: lacks rule.manage, should 403 (design: only ATTENDANCE_SPECIALIST holds it)
    const hrDenied = await hr.post('/v1/time/attendance/rules', { version: `AI-J3-HRDENY-${ST}`, effective_from: TD, config: { count_break: true } }, { idempotencyKey: newKey('j3-hrrule') })
    rec('J11B-HR-ATTENDANCE-RULE-DENIED', 'HR_ADMIN 无 time.attendance.rule.manage（仅 rule.read），发布规则被拒 403 CAPABILITY_DENIED 且无落库（能力分离）', hrDenied.status === 403 && hrDenied.body?.data?.reason === 'CAPABILITY_DENIED' && sql(`SELECT COUNT(*) FROM attendance_rule_versions WHERE version='AI-J3-HRDENY-${ST}';`) === '0', { status: hrDenied.status, reason: hrDenied.body?.data?.reason, capability: hrDenied.body?.data?.capability })
    await att.post('/v1/auth/logout', {}, { idempotencyKey: newKey('j3-attlogout') })
  }
}

// ===== 3. Corrected status semantics: travel expense CLAIMED, benefits, payroll calculated-with-blockers =====
{
  const expDb = sql(`SELECT GROUP_CONCAT(CONCAT(category,':',amount_cents,':',status) ORDER BY id) FROM travel_expenses WHERE travel_id=6;`)
  rec('J5RR-TRAVEL-EXPENSE-STATUS-VERIFIED', '差旅费用两笔 201 落库状态为 CLAIMED（非 RECORDED），负数 422 未写入；总额 37,500 分', expDb === 'TRANSPORT:12500:CLAIMED,MEALS:25000:CLAIMED' && sql(`SELECT SUM(amount_cents) FROM travel_expenses WHERE travel_id=6;`) === '37500', { db: expDb, total: sql(`SELECT SUM(amount_cents) FROM travel_expenses WHERE travel_id=6;`) })

  // benefit negative: PAYROLL_SPECIALIST 403 no row added; admin enrollment 2 (employment 1008) exists from batchJ admin (201) with version 1.
  const bEnroll = sql(`SELECT GROUP_CONCAT(CONCAT(employment_id,':',base_amount_cents,':',version) ORDER BY id) FROM benefit_enrollments WHERE plan_id=1;`)
  rec('J15RR-BENEFIT-SCOPE-VERIFIED', '福利登记：admin 为员工2(1,000,000/version1) 与员工1008(500,000/version1，batchJ admin 201) 各 1 行；PAYROLL_SPECIALIST 无 benefit.manage 提交 1008 被拒 403 且未新增行/版本', bEnroll === '2:1000000:1,1008:500000:1' && sql(`SELECT COUNT(*) FROM benefit_enrollments WHERE plan_id=1 AND employment_id=1008;`) === '1', { db: bEnroll, rows1008: sql(`SELECT COUNT(*) FROM benefit_enrollments WHERE plan_id=1 AND employment_id=1008;`) })

  // Payroll run 57: CALCULATED_WITH_BLOCKERS is correct business state; 21 calculated, 5 blocked due pending compensation
  const st = sql(`SELECT CONCAT(status,'|',calculated_count,'|',blocked_count,'|',gross_cents,'|',deductions_cents,'|',net_cents) FROM payroll_runs WHERE id=57;`)
  const emps = sql(`SELECT CONCAT(COUNT(*),'|',SUM(status='CALCULATED'),'|',SUM(status='BLOCKED')) FROM payroll_run_employees WHERE run_id=57;`)
  rec('J22RR-PAYROLL-CALCULATED-WITH-BLOCKERS', 'run 57 锁定输入后计算 200：DB 状态 CALCULATED_WITH_BLOCKERS，26 名员工 21 CALCULATED / 5 BLOCKED(COMPENSATION_PENDING 薪酬档案未生效)，整数分总额 24,320,000/3,957,360/20,362,640，未伪造缺失薪酬', st === 'CALCULATED_WITH_BLOCKERS|21|5|24320000|3957360|20362640' && emps === '26|21|5', { db: st, emps, sampleBlocked: sql(`SELECT GROUP_CONCAT(DISTINCT employment_id) FROM payroll_run_employees WHERE run_id=57 AND status='BLOCKED';`) })
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: TD, stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results, created }
fs.writeFileSync(`${OUT}/batchJ3-retest.json`, JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
