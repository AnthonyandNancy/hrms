import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

export const BASE = 'http://localhost:5180'
export const SESSION_DIR = '.scratch/fresh19-http-sessions'
export const EVIDENCE_DIR = 'docs/testing/evidence/2026-12-19-e17f5a24-fresh'
export const BUSINESS_DATE = '2026-12-19'

export function readEnv() {
  const raw = fs.readFileSync('deploy/compose/.env', 'utf8')
  const map = {}
  for (const line of raw.split(/\r?\n/)) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line)
    if (m) map[m[1]] = m[2]
  }
  return map
}

export const ENV = readEnv()
export const DEMO_PW = ENV.DEMO_SEED_PASSWORD
export const ADMIN_PW = ENV.ADMIN_PASSWORD

export const stamp = () => new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
export const newKey = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`

export function saveSession(name, data) {
  fs.mkdirSync(SESSION_DIR, { recursive: true })
  const out = { name, createdAt: new Date().toISOString(), ...data }
  fs.writeFileSync(path.join(SESSION_DIR, `${name}.json`), JSON.stringify(out, null, 2))
  return out
}

export function loadSession(name) {
  return JSON.parse(fs.readFileSync(path.join(SESSION_DIR, `${name}.json`), 'utf8'))
}

export async function loginRaw(username, password) {
  const r = await fetch(BASE + '/v1/auth/login', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  let body = null
  try { body = await r.json() } catch {}
  const setCookie = r.headers.get('set-cookie') || ''
  const cookie = setCookie.split(';')[0]
  return { status: r.status, body, cookie, csrf: body?.data?.csrf_token, setCookie }
}

export function client(session) {
  async function request(method, url, data, opts = {}) {
    const headers = { Accept: opts.accept || 'application/json', Cookie: session.cookie, ...(opts.headers || {}) }
    if (method !== 'GET' && session.csrf) headers['X-CSRF-Token'] = session.csrf
    if (data !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json'
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey
    const r = await fetch(BASE + url, {
      method,
      headers,
      body: data === undefined ? undefined : (headers['Content-Type'] === 'application/json' ? JSON.stringify(data) : data),
    })
    const text = await r.text()
    let json = null
    try { json = JSON.parse(text) } catch {}
    return { status: r.status, body: json, text, headers: r.headers, reqId: r.headers.get('x-request-id'), replayed: r.headers.get('idempotency-replayed') }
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

export function sql(q) {
  try {
    return execFileSync('docker', [
      'exec', '-e', `MYSQL_PWD=${ENV.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql',
      '--default-character-set=utf8mb4', '-uroot', 'factoryhr', '-N', '-B', '-e', q,
    ], { encoding: 'utf8' }).trim()
  } catch (e) {
    return 'SQL_ERROR: ' + String(e.message).slice(0, 300)
  }
}

export const j = (r) => r.body?.data ?? {}

export function createRecorder(filePath) {
  const results = []
  const rec = (...args) => {
    let id, bug, name, ok, detail
    if (args.length === 4) { [id, name, ok, detail] = args; bug = null } else { [id, bug, name, ok, detail] = args }
    const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }
    results.push(row)
    console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1500))
  }
  const flush = (extra = {}) => {
    const out = {
      generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: BUSINESS_DATE,
      total: results.length, pass: results.filter((x) => x.status === 'PASS').length,
      fail: results.filter((x) => x.status === 'FAIL').length, results, ...extra,
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, JSON.stringify(out, null, 2))
    console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
    return out
  }
  return { results, rec, flush }
}
