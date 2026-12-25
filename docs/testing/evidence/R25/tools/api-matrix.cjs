// R25 backend route guard matrix via real browser sessions (@playwright/mcp).
// Safe-by-design:
//  - anonymous probes only use unauthenticated requests (expect 401 on protected routes)
//  - authenticated roles probe GETs (except export/download side-effect routes)
//  - non-GET routes are probed only for roles that lack the route capability, so the
//    capability middleware must reject before any controller mutation
//  - authorized writes are deferred to dedicated lifecycle tests
const fs = require('node:fs')
const path = require('node:path')
const { McpSession, base } = require('./mcp-session.cjs')

const dir = path.resolve(__dirname, '..')
const allRoutes = JSON.parse(
  fs.readFileSync(path.join(dir, 'api/routes.json'), 'utf8'),
).filter(r => r.path.startsWith('/v1/'))

const unique = []
const seen = new Map()
for (const r of allRoutes) {
  const key = `${r.method} ${r.path}`
  if (seen.has(key)) {
    seen.get(key).duplicateDeclarations++
    continue
  }
  const copy = { ...r, duplicateDeclarations: 0 }
  seen.set(key, copy)
  unique.push(copy)
}

const roleAccounts = {
  A: 'demo.admin',
  H: 'demo.hr',
  M: 'demo.manager',
  E: 'demo.employee',
  P: 'demo.payroll',
  Q: 'demo.payroll.approver',
  R: 'demo.payroll.publisher',
}
const onlyRole = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null
const anonOnly = process.argv.includes('--anon-only')
if (onlyRole && !roleAccounts[onlyRole]) {
  console.error('unknown role')
  process.exit(1)
}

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
  }
  return template.replace(/\{([^}]+)\}/g, (_, name) => values[name] || '999999')
}

function isRiskyGet(route) {
  return route.method === 'GET' && riskyGet.some(rx => rx.test(route.path))
}

function summarize(json) {
  const data = json?.data
  let arrayLen = null
  let keys = null
  if (Array.isArray(data)) arrayLen = data.length
  else if (data && typeof data === 'object') {
    keys = Object.keys(data).slice(0, 15)
    for (const k of ['items', 'rows', 'records', 'data']) if (Array.isArray(data[k])) arrayLen = data[k].length
  }
  return { code: json?.code || null, arrayLen, keys, hasData: data !== undefined && data !== null }
}

async function probeBatch(session, probes, label) {
  const results = await session.run(
    async (page, args) => {
      return await page.evaluate(async args => {
        let csrf = null
        if (args.probes.some(p => !['GET', 'HEAD', 'OPTIONS'].includes(p.method))) {
          const c = await fetch('/v1/auth/csrf', {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
          })
          csrf = (await c.json().catch(() => null))?.data?.csrf_token || null
        }
        const out = []
        for (const p of args.probes) {
          const started = performance.now()
          const headers = { Accept: 'application/json' }
          if (csrf && !['GET', 'HEAD', 'OPTIONS'].includes(p.method)) headers['X-CSRF-Token'] = csrf
          if (!['GET', 'HEAD', 'OPTIONS'].includes(p.method)) headers['Content-Type'] = 'application/json'
          try {
            const r = await fetch(p.path, {
              method: p.method,
              headers,
              credentials: 'same-origin',
              body: ['GET', 'HEAD', 'OPTIONS'].includes(p.method) ? undefined : '{}',
              signal: AbortSignal.timeout(15000),
            })
            const ms = Math.round(performance.now() - started)
            const ct = r.headers.get('content-type') || ''
            if (ct.includes('json')) {
              const j = await r.json().catch(() => null)
              const d = j?.data
              let arrayLen = null
              let keys = null
              if (Array.isArray(d)) arrayLen = d.length
              else if (d && typeof d === 'object') {
                keys = Object.keys(d).slice(0, 15)
                for (const k of ['items', 'rows', 'records', 'data'])
                  if (Array.isArray(d[k])) arrayLen = d[k].length
              }
              out.push({
                ...p,
                http: r.status,
                code: j?.code || null,
                requestId: j?.request_id || null,
                ms,
                arrayLen,
                keys,
              })
            } else {
              const buf = await r.arrayBuffer()
              out.push({ ...p, http: r.status, code: null, ms, bytes: buf.byteLength, contentType: ct })
            }
          } catch (e) {
            out.push({ ...p, networkError: String(e?.name || 'NETWORK_ERROR'), ms: Math.round(performance.now() - started) })
          }
        }
        return out
      }, args)
    },
    { probes },
  )
  return results
}

async function run() {
  const routes = unique.filter(r => r.capabilities.length > 0 || !r.publicAllowlist)
  const capabilityRoutes = unique.filter(r => r.capabilities.length > 0)

  // 1. Anonymous probe: every route except login/MFA challenge (throttle-sensitive).
  if (!onlyRole) {
    const anon = new McpSession('anonymous')
    await anon.connect()
    await anon.navigate(`${base}/login`)
    const probes = unique
      .filter(r => !['/v1/auth/login', '/v1/auth/mfa/challenge'].includes(r.path))
      .map(r => ({
        api: r.api,
        method: r.method,
        path: concretePath(r.path),
        template: r.path,
        publicAllowlist: r.publicAllowlist,
        capabilities: r.capabilities,
      }))
    const rows = []
    for (let i = 0; i < probes.length; i += 90) {
      rows.push(...(await probeBatch(anon, probes.slice(i, i + 90), 'anon')))
    }
    await anon.close()
    fs.writeFileSync(
      path.join(dir, 'api-matrix-anon.jsonl'),
      rows.map(r => JSON.stringify({ at: new Date().toISOString(), role: 'anon', ...r })).join('\n') + '\n',
    )
    console.log(
      'anonymous',
      rows.length,
      rows.reduce((m, x) => ((m[x.http || x.networkError || 'ERR'] = (m[x.http || x.networkError || 'ERR'] || 0) + 1), m), {}),
    )
  }
  if (anonOnly) return

  // 2. Authenticated capability matrix.
  const selected = onlyRole ? { [onlyRole]: roleAccounts[onlyRole] } : roleAccounts
  const outFile = path.join(dir, 'api-matrix-roles.jsonl')
  for (const [alias, username] of Object.entries(selected)) {
    const s = new McpSession(alias)
    await s.connect()
    const login = await s.login(username)
    if (login.status !== 200) throw new Error(`login failed ${alias}: ${login.status}`)
    const caps = new Set([...(s.session.capabilities || []), 'iam.session.manage'])
    const probes = []
    for (const r of capabilityRoutes) {
      const allowedByCapability = r.capabilities.some(c => c === '*' || caps.has(c))
      const method = r.method
      if (method === 'GET' || method === 'HEAD') {
        if (isRiskyGet(r) && allowedByCapability) {
          probes.push({
            api: r.api,
            method,
            path: concretePath(r.path),
            template: r.path,
            capabilities: r.capabilities,
            allowedByCapability,
            action: 'skip_side_effect_get',
          })
        } else {
          probes.push({
            api: r.api,
            method,
            path: concretePath(r.path),
            template: r.path,
            capabilities: r.capabilities,
            allowedByCapability,
            action: 'probe_get',
          })
        }
      } else if (!allowedByCapability) {
        probes.push({
          api: r.api,
          method,
          path: concretePath(r.path),
          template: r.path,
          capabilities: r.capabilities,
          allowedByCapability,
          action: 'probe_denied_write',
        })
      } else {
        probes.push({
          api: r.api,
          method,
          path: concretePath(r.path),
          template: r.path,
          capabilities: r.capabilities,
          allowedByCapability,
          action: 'skip_authorized_write',
        })
      }
    }
    const toCall = probes.filter(p => p.action !== 'skip_side_effect_get' && p.action !== 'skip_authorized_write')
    const called = []
    for (let i = 0; i < toCall.length; i += 80) {
      called.push(...(await probeBatch(s, toCall.slice(i, i + 80), alias)))
    }
    const calledByApi = new Map(called.map(x => [x.api, x]))
    for (const p of probes) {
      const c = calledByApi.get(p.api)
      let verdict = 'SKIPPED'
      if (c) {
        if (p.action === 'probe_denied_write') {
          verdict = c.http === 403 || c.http === 401 ? 'PASS' : c.networkError ? 'UNVERIFIED' : 'FAIL'
        } else {
          if (!p.allowedByCapability) {
            verdict = c.http === 403 || c.http === 401 ? 'PASS' : c.networkError ? 'UNVERIFIED' : 'FAIL'
          } else {
            // Capability exists: 200/404/409/422 are scope/state outcomes, not guard bypass.
            verdict = c.networkError ? 'UNVERIFIED' : c.http >= 500 ? 'FAIL' : 'PASS'
          }
        }
      }
      fs.appendFileSync(
        outFile,
        JSON.stringify({
          at: new Date().toISOString(),
          role: alias,
          ...p,
          observed: c || null,
          verdict,
        }) + '\n',
      )
    }
    const counts = {}
    for (const x of fs.readFileSync(outFile, 'utf8').trim().split('\n').map(JSON.parse).filter(x => x.role === alias)) {
      counts[x.verdict] = (counts[x.verdict] || 0) + 1
    }
    console.log(alias, 'capabilities', caps.size, 'probes', probes.length, 'called', called.length, counts)
    await s.close()
  }
}

run().catch(e => {
  console.error(e.message)
  process.exit(1)
})
