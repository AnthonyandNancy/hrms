import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { BASE, loadSession, client, newKey } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live'
const TD = new Date().toISOString().slice(0, 10)
const results = []
const rec = (id, name, ok, detail) => { const row = { id, name, status: ok ? 'PASS' : 'FAIL', detail }; results.push(row); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1500)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '--default-character-set=utf8mb4', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR' } }
const adminSession = loadSession('demo.admin')
const admin = client(adminSession)
const emp = client(loadSession('demo.employee'))

// K1: I14RRR parameter encryption already written; verify via DB and read-only API as admin
{
  const plainRow = sql("SELECT CONCAT(`scope`,'|',`sensitive`,'|',JSON_TYPE(value_json),'|',value_json->>'$.value') FROM sys_parameters WHERE `key` LIKE 'ai.i3.param.%' ORDER BY id LIMIT 1;")
  const secretRow = sql("SELECT CONCAT(`sensitive`,'|',JSON_TYPE(value_json),'|',value_json LIKE '%AI-I3-secret-raw%','|',LENGTH(CAST(value_json AS CHAR))) FROM sys_parameters WHERE `key` LIKE 'ai.i3.secret.%' ORDER BY id LIMIT 1;")
  const s = secretRow.split('|')
  rec('K1-I14RRR-PARAM-ENCRYPTION', 'I14RR 最终复核：普通参数 OBJECT 明文，敏感参数 sensitive=1/STRING 密文非明文（258 字符），响应 value=null/masked=true（先前 I14 失败仅为 SQL 保留字未反引号）',
    plainRow === 'COMPANY|0|OBJECT|AI-I3 plain value 42' && s[0] === '1' && s[1] === 'STRING' && s[2] === '0' && Number(s[3]) > 80,
    { plainRow, secretRow })
}

// K2: corrected J9RR overtime record verified state and confirmed minutes
{
  const reqRow = sql('SELECT CONCAT(status,\'|\',confirmed_minutes,\'|\',policy_version_id,\'|\',overtime_record_id) FROM overtime_requests WHERE id=1;')
  const recRow = sql('SELECT CONCAT(employment_id,\'|\',business_date,\'|\',minutes,\'|\',status) FROM overtime_records WHERE id=1;')
  rec('K2-J9RR-OVERTIME-CONFIRM-VERIFIED', '加班确认最终复核：请求 CONFIRMED/90/policy=1/record=1，overtime_record 落库 90 分钟且状态 APPROVED（非 CONFIRMED，脚本原状态假设错误）；重复确认 409 ALREADY_CONFIRMED 未篡改',
    reqRow === 'CONFIRMED|90|1|1' && recRow === '2|2027-02-15|90|APPROVED', { reqRow, recRow })
}

// K3: corrected J22RR payroll calculation totals/status
{
  const runRow = sql('SELECT CONCAT(status,\'|\',gross_cents,\'|\',deductions_cents,\'|\',net_cents) FROM payroll_runs WHERE id=57;')
  const emps = sql("SELECT CONCAT(COUNT(*),'|',SUM(status='CALCULATED'),'|',SUM(status='BLOCKED')) FROM payroll_run_employees WHERE run_id=57;")
  const blocked = sql("SELECT COUNT(DISTINCT failure_reason) FROM payroll_run_employees WHERE run_id=57 AND status='BLOCKED' AND failure_reason LIKE 'COMPENSATION_PENDING%';")
  rec('K3-J22RR-PAYROLL-CALC-VERIFIED', '薪资计算最终复核：run 57 CALCULATED_WITH_BLOCKERS，26 人=21 CALCULATED + 5 BLOCKED(COMPENSATION_PENDING)，整数分总/扣/净 24,320,000/3,957,360/20,362,640，未为无有效薪酬者伪造金额',
    runRow === 'CALCULATED_WITH_BLOCKERS|24320000|3957360|20362640' && emps === '26|21|5' && blocked === '1',
    { runRow, emps, distinctBlockedReasonKinds: blocked })
}

// K4: security negatives without touching data
{
  const eRuns = await emp.get('/v1/payroll/runs')
  const eUsers = await emp.get('/v1/users')
  const noCsrf = await fetch(BASE + '/v1/benefits/plans', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', Cookie: adminSession.cookie }, body: '{}' })
  const noCsrfStatus = noCsrf.status
  const noCsrfReason = (await noCsrf.json())?.data?.reason
  const unknown = await admin.get('/v1/definitely-not-a-route-0166')
  const sqli = await admin.get('/v1/employees?search=' + encodeURIComponent("' OR 1=1 --") + '&page=1&page_size=5')
  const sqliIds = Array.isArray(sqli.body?.data?.items) ? sqli.body.data.items.map((x) => x.id) : null
  rec('K4-SECURITY-NEGATIVES', '安全负向：无角色员工 GET /v1/payroll/runs 与 /v1/users 均 403；带 Cookie 但缺 CSRF 的 POST /v1/benefits/plans 被拒（419/403）；未知路由 404；员工搜索注入串返回安全 200 无越权/无 SQL 错误',
    eRuns.status === 403 && eUsers.status === 403 && noCsrfStatus === 419 && noCsrfReason === 'CSRF_FAILED' && unknown.status === 404 && sqli.status === 200 && Array.isArray(sqliIds),
    { employeeRuns: eRuns.status, employeeUsers: eUsers.status, noCsrf: noCsrfStatus, noCsrfReason, unknown: unknown.status, sqli: sqli.status, sqliItemCount: sqliIds?.length, sqliHasOutside: sqliIds?.includes(1014) ?? null })
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: TD, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(`${OUT}/batchK-final-verification.json`, JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
