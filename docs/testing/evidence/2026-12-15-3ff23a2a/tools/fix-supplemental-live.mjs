import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-fix-remediation'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, bug, name, ok, detail) => {
  results.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' [' + bug + '] ' + name + ' :: ' + JSON.stringify(detail).slice(0, 480))
}
const sql = (query) => execFileSync('docker', [
  'exec', 'factoryhr-mysql-1', 'sh', '-c',
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', query,
], { encoding: 'utf8' }).trim()
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)

async function login(username, password) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  const j = await r.json()
  if (r.status() !== 200) throw new Error(`${username} login ${r.status()}`)
  const csrf = j.data.csrf_token
  return {
    ctx,
    raw: async (method, url, data, key) => {
      const headers = { Accept: 'application/json', 'X-CSRF-Token': csrf }
      if (data !== undefined) headers['Content-Type'] = 'application/json'
      if (key) headers['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method, headers, data: data !== undefined ? JSON.stringify(data) : undefined })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
    get: async (url) => {
      const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } })
      let body = null; try { body = await rr.json() } catch {}
      return { status: rr.status(), body, reqId: rr.headers()['x-request-id'] }
    },
  }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)

// ---------------------------------------------------------------------------
// BUG-0134 negative: an employment with no manager still fails closed 409 and
// writes no leave projection/case.
// ---------------------------------------------------------------------------
{
  const empNo = `AI_NOMGR_${stamp}`
  const onboard = await hr.raw('POST', '/v1/lifecycle/onboarding', {
    person: { legal_name: `Synthetic No Manager ${stamp}`, email: `ai_nomgr_${stamp.toLowerCase()}@example.test`, mobile: '13800007777', id_type: 'OTHER', id_number: `AI-NOMGR-${stamp}` },
    employee_no: empNo,
    org_unit_id: 108,
    position_id: 1,
    hire_date: '2026-12-15',
    employment_type: 'FULL_TIME',
    terms: { work_location: 'Synthetic No Manager Park', work_schedule: 'STANDARD', base_salary_minor: 800000, salary_currency: 'CNY', effective_from: '2026-12-15' },
    submit: true,
  }, `fix-nomgr-onboard-${stamp}`)
  const caseId = onboard.body?.data?.case_id ?? onboard.body?.data?.id
  const approve = caseId
    ? await admin.raw('POST', `/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: 'Synthetic no-manager onboarding approval' }, `fix-nomgr-approve-${stamp}`)
    : { status: 0, body: null }
  const found = await admin.get(`/v1/employees?q=${encodeURIComponent(empNo)}&as_of=2026-12-15&include_archived=1`)
  const emp = found.body?.data?.items?.find((x) => x.employee_no === empNo)
  const empId = Number(emp?.employment_id ?? 0)
  const managerDb = empId > 0 ? sql(`SELECT COALESCE(manager_assignment_id, 'NULL') FROM assignments WHERE employment_id=${empId} ORDER BY id LIMIT 1;`) : ''
  rec('FIX-0134-NOMGR-SETUP', 'BUG-0134', '创建无主管合成员工（审批通过、manager_assignment_id=NULL）', [200, 201].includes(onboard.status) && [200, 201].includes(approve.status) && empId > 0 && managerDb === 'NULL', {
    onboard: onboard.status, approve: approve.status, empId, managerDb, effect: approve.body?.data?.effect_status, reqId: approve.reqId,
  })

  if (empId > 0) {
    const beforeCase = Number(sql('SELECT COUNT(*) FROM cases;'))
    const beforeProj = Number(sql(`SELECT COUNT(*) FROM leave_request_projections WHERE employment_id=${empId};`))
    const leave = await hr.raw('POST', '/v1/time/leave/requests/on-behalf', {
      employment_id: empId, leaveTypeCode: 'ANNUAL', startDate: '2026-12-17', endDate: '2026-12-17', halfDay: false,
      reason: 'Synthetic unresolved manager fail-closed check',
    }, `fix-nomgr-leave-${stamp}`)
    const afterCase = Number(sql('SELECT COUNT(*) FROM cases;'))
    const afterProj = Number(sql(`SELECT COUNT(*) FROM leave_request_projections WHERE employment_id=${empId};`))
    rec('FIX-0134-NOMGR-409', 'BUG-0134', '无有效主管账号关联时提交请假仍 409 WORKFLOW_ASSIGNEE_UNRESOLVED 且零写入', leave.status === 409 && leave.body?.data?.reason === 'WORKFLOW_ASSIGNEE_UNRESOLVED' && afterCase === beforeCase && afterProj === beforeProj, {
      status: leave.status, code: leave.body?.code, reason: leave.body?.data?.reason, beforeCase, afterCase, beforeProj, afterProj, reqId: leave.reqId,
    })
  }
}

// ---------------------------------------------------------------------------
// BUG-0137: system parameter write records actor + request_id; http.request log
// carries user_id. Anonymous/system rows remain SYSTEM.
// ---------------------------------------------------------------------------
{
  const paramKey = `ai.fix.${stamp.toLowerCase()}.param`
  const param = await admin.raw('PUT', '/v1/system/parameters', {
    key: paramKey,
    scope: 'COMPANY',
    value: 'synthetic-fix-value',
    sensitive: false,
  }, `fix-param-${stamp}`)
  rec('FIX-0137-PARAM-WRITE', 'BUG-0137', '已认证写入系统参数成功并返回 request_id', [200, 201].includes(param.status) && !!param.reqId, {
    status: param.status, code: param.body?.code, reqId: param.reqId,
  })
  const rows = sql(`SELECT CONCAT(id, ":", actor_user_id, ":", actor_type, ":", action, ":", request_id) FROM audit_events WHERE request_id='${String(param.reqId).replace(/'/g, '')}' ORDER BY id;`)
  const matched = rows.split('\n').find((line) => line.includes(':1:USER:system.parameter.updated:'))
  rec('FIX-0137-PARAM-AUDIT', 'BUG-0137', 'audit_events 系统参数审计 actor_user_id=1、actor_type=USER、request_id 一致', !!matched, {
    rows: rows.split('\n'), reqId: param.reqId,
  })
  let logLine = ''
  try {
    logLine = execFileSync('docker', [
      'exec', 'factoryhr-php-app-1', 'sh', '-c',
      `grep -F "${String(param.reqId).replace(/"/g, '')}" /var/www/html/backend/storage/logs/laravel.log | grep -F "http.request" | tail -1`,
    ], { encoding: 'utf8' }).trim()
  } catch { /* log may not flush instantly */ }
  rec('FIX-0137-HTTP-LOG', 'BUG-0137', 'http.request 结构化日志包含 request_id 且 user_id=1', logLine.includes('http.request') && logLine.includes('"user_id":1'), {
    logLine: logLine.slice(0, 500),
  })
  const systemRow = sql("SELECT CONCAT(COALESCE(actor_user_id, 'NULL'), ':', actor_type) FROM audit_events WHERE actor_user_id IS NULL ORDER BY id DESC LIMIT 1;")
  rec('FIX-0137-SYSTEM-STAYS-SYSTEM', 'BUG-0137', '无操作者/系统审计行仍保持 actor_type=SYSTEM', systemRow === 'NULL:SYSTEM', { queryResult: systemRow })
}

await admin.ctx.close()
await hr.ctx.close()
await browser.close()

const supplementalPath = path.join(OUT, 'supplemental-live.json')
fs.writeFileSync(supplementalPath, JSON.stringify({ generatedAt: new Date().toISOString(), base: BASE, stamp, results }, null, 2))

const evidencePath = path.join(OUT, 'evidence.json')
if (fs.existsSync(evidencePath)) {
  const evidence = JSON.parse(fs.readFileSync(evidencePath, 'utf8'))
  const ids = new Set(results.map((r) => r.id))
  evidence.results = [...evidence.results.filter((r) => !ids.has(r.id)), ...results]
  evidence.supplementalFiles = [...new Set([...(evidence.supplementalFiles ?? []), 'supplemental-live.json', 'bug-0136-positive-control.json'])]
  fs.writeFileSync(evidencePath, JSON.stringify(evidence, null, 2))
}

const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.bug, JSON.stringify(f.detail).slice(0, 700))
process.exit(fails.length === 0 ? 0 : 1)
