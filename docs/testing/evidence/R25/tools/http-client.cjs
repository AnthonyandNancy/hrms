// Real HTTP client for R25 lifecycle tests. Session material stays in memory only.
const fs = require('node:fs')
const path = require('node:path')
const db = require('./db.cjs')

const root = path.resolve(__dirname, '../../../../..')
const base = 'http://localhost:5180'
const envText = fs.readFileSync(path.join(root, 'deploy/compose/.env'), 'utf8')
const env = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .filter(line => /^[A-Z0-9_]+=/.test(line))
    .map(line => {
      const i = line.indexOf('=')
      return [line.slice(0, i), line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')]
    }),
)

const demoPassword = env.DEMO_SEED_PASSWORD
const stamp = () => new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const newKey = (prefix = 'r25') => `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`

async function login(username, password = demoPassword) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(base + '/v1/auth/login', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
    const body = await r.json().catch(() => null)
    if (r.status === 429) {
      await new Promise(resolve => setTimeout(resolve, 62000))
      continue
    }
    if (r.status !== 200) return { status: r.status, body, session: null }
    const setCookie = r.headers.get('set-cookie') || ''
    const cookie = setCookie.split(';')[0]
    return {
      status: 200,
      body,
      session: { username, cookie, csrf: body?.data?.csrf_token || null, createdAt: new Date().toISOString() },
    }
  }
  return { status: 429, body: { code: 'RATE_LIMITED' }, session: null }
}

function client(session) {
  async function request(method, url, data, opts = {}) {
    const headers = {
      Accept: opts.accept || 'application/json',
      Cookie: session.cookie,
      ...(opts.headers || {}),
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && session.csrf) headers['X-CSRF-Token'] = session.csrf
    if (data !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json'
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey
    const r = await fetch(base + url, {
      method,
      headers,
      body:
        data === undefined
          ? undefined
          : headers['Content-Type'] === 'application/json'
            ? JSON.stringify(data)
            : data,
    })
    const text = await r.text()
    let json = null
    try {
      json = JSON.parse(text)
    } catch {}
    return {
      status: r.status,
      body: json,
      text,
      headers: r.headers,
      reqId: json?.request_id || r.headers.get('x-request-id'),
      replayed: r.headers.get('idempotency-replayed'),
    }
  }
  return {
    get: (url, opts) => request('GET', url, undefined, opts),
    getText: (url, opts) => request('GET', url, undefined, { ...opts, accept: 'text/csv, */*' }),
    post: (url, data, opts) => request('POST', url, data ?? {}, opts),
    put: (url, data, opts) => request('PUT', url, data, opts),
    patch: (url, data, opts) => request('PATCH', url, data, opts),
    del: (url, data, opts) => request('DELETE', url, data, opts),
    raw: request,
  }
}

const j = r => r?.body?.data ?? {}

function createRecorder(filePath, meta = {}) {
  const results = []
  function rec(...args) {
    let id, bug, name, ok, detail
    if (args.length === 4) {
      ;[id, name, ok, detail] = args
      bug = null
    } else {
      ;[id, bug, name, ok, detail] = args
    }
    const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }
    results.push(row)
    console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ` [${bug}]` : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1200))
    return row
  }
  function flush(extra = {}) {
    const out = {
      generatedAt: new Date().toISOString(),
      commit: 'a485129df7715afc997353bd9119905b1cb14f66',
      total: results.length,
      pass: results.filter(x => x.status === 'PASS').length,
      fail: results.filter(x => x.status === 'FAIL').length,
      results,
      ...meta,
      ...extra,
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, JSON.stringify(out, null, 2) + '\n')
    console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
    return out
  }
  return { results, rec, flush }
}

module.exports = { base, root, env, demoPassword, stamp, newKey, login, client, j, createRecorder, db }
