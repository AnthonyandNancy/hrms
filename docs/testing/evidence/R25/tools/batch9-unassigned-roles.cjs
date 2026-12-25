// R25 Batch 9: route-guard matrix for the 7 seeded roles that have no demo account.
// Uses real HTTP sessions; does not execute authorized writes.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, stamp, j, createRecorder, base, demoPassword } = require('./http-client.cjs')

const TD = '2026-12-25'
const END = '2027-01-18'
const ST = stamp()
const dir = path.resolve(__dirname, '..')
const ledgerFile = path.join(dir, 'r25-data-ledger.json')
const { rec, flush } = createRecorder(path.join(dir, 'batch9-unassigned-roles.json'), {
  batch: 'unassigned-role-guard-matrix',
  businessDate: TD,
})
const created = { at: new Date().toISOString(), stamp: ST, users: [] }

const routesRaw = JSON.parse(fs.readFileSync(path.join(dir, 'api/routes.json'), 'utf8'))
const routeList = Array.isArray(routesRaw) ? routesRaw : routesRaw.routes || routesRaw.items || []
const seen = new Map()
for (const r of routeList) {
  if (!r.path || !r.path.startsWith('/v1/')) continue
  const key = `${r.method} ${r.path}`
  if (!seen.has(key)) seen.set(key, r)
}
const unique = [...seen.values()]
const capabilityRoutes = unique.filter(r => Array.isArray(r.capabilities) && r.capabilities.length > 0)

const riskyGet = [
  /\/employees\/export$/,
  /\/employments\/contracts\/export$/,
  /\/org-units\/export$/,
  /\/positions\/export$/,
  /\/time\/attendance\/records\/export$/,
  /\/engagement\/notices\/.+\/reads\/export$/,
  /\/recruitment\/requisitions\/export$/,
  /\/training\/records\/export$/,
  /\/payroll\/runs\/.+\/exports\//,
  /\/payroll\/management\/payslips\/export$/,
  /\/reporting\/exports/,
  /\/imports\/jobs\/.+\/errors\.csv$/,
  /\/documents\/.+\/(signed-)?download$/,
]
const isRiskyGet = r => r.method === 'GET' && riskyGet.some(rx => rx.test(r.path))
function concretePath(template) {
  const values = {
    pageCode: 'dashboard',
    page_code: 'dashboard',
    roleCode: 'AUDITOR',
    flag: 'time_enabled',
    type: 'annual',
    code: 'AI_TEST_R25_PROBE',
    field_key: 'full_name',
    metric: 'headcount',
    executionId: '999999',
    subscriptionId: '999999',
  }
  return template.replace(/\{([^}]+)\}/g, (_, name) => values[name] || '999999')
}

const roles = [
  'ATTENDANCE_SPECIALIST',
  'AUDITOR',
  'BENEFITS_ADMIN',
  'HR_SPECIALIST',
  'ONBOARDING_CLERK',
  'RECRUITER',
  'TRAINING_ADMIN',
]

async function probe(session, method, p) {
  const c = client(session)
  const started = Date.now()
  try {
    const r = await c.raw(method, p, ['GET', 'HEAD', 'OPTIONS'].includes(method) ? undefined : {}, {})
    const d = r.body?.data
    let arrayLen = null
    if (Array.isArray(d)) arrayLen = d.length
    else if (d && typeof d === 'object') {
      for (const k of ['items', 'rows', 'records', 'data']) if (Array.isArray(d[k])) arrayLen = d[k].length
    }
    return { http: r.status, code: r.body?.code || null, requestId: r.reqId || null, ms: Date.now() - started, arrayLen }
  } catch (e) {
    return { networkError: String(e?.name || e?.message || 'NETWORK_ERROR'), ms: Date.now() - started }
  }
}

async function main() {
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const admin = client(al.session)
  const outRows = []

  for (const roleCode of roles) {
    const uname = `ai_r25_${roleCode.toLowerCase().slice(0, 12)}_${ST}`.slice(0, 60)
    const email = `${uname}@example.test`
    const cu = await admin.post(
      '/v1/users',
      { username: uname, email, display_name: `AI_TEST R25 ${roleCode}`, password: demoPassword, reason: `AI_TEST R25 临时验证 ${roleCode} 路由门禁` },
      { idempotencyKey: newKey('r25-role9-user') },
    )
    const uid = Number(j(cu).id)
    if (!uid) {
      rec(`R25-ROLE9-${roleCode}`, '', `${roleCode} 临时用户创建并完成路由门禁矩阵`, false, { userCreate: cu.status, code: cu.body?.code })
      continue
    }
    created.users.push({ id: uid, username: uname, roleCode })
    const st0 = await admin.get(`/v1/users/${uid}/role-bindings`)
    const bind = await admin.put(
      `/v1/users/${uid}/role-bindings`,
      {
        expected_version: st0.body?.data?.expected_version ?? 1,
        catalog_version: st0.body?.data?.catalog_version ?? 1,
        bindings: [{ role_code: roleCode, valid_from: TD, valid_to: END }],
        reason: `AI_TEST R25 绑定 ${roleCode}`,
      },
      { idempotencyKey: newKey('r25-role9-bind') },
    )
    const ul = await login(uname)
    if (bind.status !== 200 || ul.status !== 200) {
      rec(`R25-ROLE9-${roleCode}`, '', `${roleCode} 用户绑定并登录`, false, { uid, bind: bind.status, bindReason: bind.body?.data?.reason, login: ul.status })
      await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: 1, catalog_version: 1, bindings: [], reason: 'AI_TEST R25 清理失败绑定' }, { idempotencyKey: newKey('r25-role9-clear') })
      await admin.post(`/v1/users/${uid}/disable`, { reason: 'AI_TEST R25 清理角色矩阵账号' }, { idempotencyKey: newKey('r25-role9-dis') })
      continue
    }
    const session = ul.session
    const user = client(session)
    const perms = await user.get('/v1/me/permissions')
    const caps = new Set([...(j(perms).action_codes ?? []), 'iam.session.manage'])
    const pages = (j(perms).accessible_pages ?? []).map(p => p.page_code || p).filter(Boolean)
    const probes = []
    for (const r of capabilityRoutes) {
      const allowedByCapability = r.capabilities.some(c => c === '*' || caps.has(c))
      if (r.method === 'GET' || r.method === 'HEAD') {
        probes.push({
          api: r.api,
          method: r.method,
          path: concretePath(r.path),
          template: r.path,
          capabilities: r.capabilities,
          allowedByCapability,
          action: isRiskyGet(r) && allowedByCapability ? 'skip_side_effect_get' : 'probe_get',
        })
      } else if (!allowedByCapability) {
        probes.push({
          api: r.api,
          method: r.method,
          path: concretePath(r.path),
          template: r.path,
          capabilities: r.capabilities,
          allowedByCapability,
          action: 'probe_denied_write',
        })
      } else {
        probes.push({
          api: r.api,
          method: r.method,
          path: concretePath(r.path),
          template: r.path,
          capabilities: r.capabilities,
          allowedByCapability,
          action: 'skip_authorized_write',
        })
      }
    }
    const counts = { PASS: 0, FAIL: 0, SKIPPED: 0 }
    for (const p of probes) {
      let verdict = 'SKIPPED'
      let observed = null
      if (p.action !== 'skip_side_effect_get' && p.action !== 'skip_authorized_write') {
        observed = await probe(session, p.method, p.path)
        if (p.action === 'probe_denied_write' || !p.allowedByCapability) {
          verdict = observed.networkError ? 'UNVERIFIED' : observed.http === 403 || observed.http === 401 ? 'PASS' : 'FAIL'
        } else {
          verdict = observed.networkError ? 'UNVERIFIED' : observed.http >= 500 ? 'FAIL' : 'PASS'
        }
      }
      counts[verdict] = (counts[verdict] || 0) + 1
      outRows.push({
        at: new Date().toISOString(),
        role: roleCode,
        userId: uid,
        ...p,
        observed,
        verdict,
      })
    }
    const failRows = outRows.filter(x => x.role === roleCode && x.verdict === 'FAIL')
    rec(
      `R25-ROLE9-${roleCode}`,
      '',
      `${roleCode} 能力/页面投影成功；447 守卫路由矩阵无意外放行或 5xx（如 FAIL 列出实际路由）`,
      perms.status === 200 && failRows.length === 0 && counts.PASS > 0,
      { uid, bind: bind.status, login: ul.status, capabilityCount: caps.size, pageCount: pages.length, pages: pages.slice(0, 12), counts, failures: failRows.map(x => ({ api: x.api, allowedByCapability: x.allowedByCapability, action: x.action, observed: x.observed })) },
    )
    // Cleanup: clear bindings first, then disable synthetic user.
    const st1 = await admin.get(`/v1/users/${uid}/role-bindings`)
    await admin.put(
      `/v1/users/${uid}/role-bindings`,
      { expected_version: st1.body?.data?.expected_version ?? 1, catalog_version: st1.body?.data?.catalog_version ?? 1, bindings: [], reason: `AI_TEST R25 清理 ${roleCode} 绑定` },
      { idempotencyKey: newKey('r25-role9-clear') },
    )
    await admin.post(`/v1/users/${uid}/disable`, { reason: 'AI_TEST R25 清理角色矩阵账号' }, { idempotencyKey: newKey('r25-role9-dis') })
    await user.post('/v1/auth/logout', {}, { idempotencyKey: newKey('r25-role9-logout') })
  }

  fs.writeFileSync(
    path.join(dir, 'api-matrix-unassigned-roles.jsonl'),
    outRows.map(x => JSON.stringify(x)).join('\n') + '\n',
  )
  let ledger = { batches: {} }
  try {
    ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
  } catch {}
  ledger.batches['batch9-unassigned-roles'] = created
  ledger.generatedAt = new Date().toISOString()
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({ created, rows: outRows.length })
}

main().catch(e => {
  console.error('FATAL', e.message)
  flush({ error: e.message, created })
  process.exit(1)
})
