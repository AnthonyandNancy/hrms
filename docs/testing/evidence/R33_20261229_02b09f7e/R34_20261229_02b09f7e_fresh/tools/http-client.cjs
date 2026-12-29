// Real HTTP evidence helper for R34. Credentials/cookies stay in memory, never in records.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { redact, summarize, statuses, businessDate } = require('./audit-common.cjs')
const baseline = require('./runtime-baseline.cjs')
const { composeEnv } = require('./mcp-session.cjs')

const base = baseline.base
const root = baseline.root
const demoPassword = () => composeEnv().DEMO_SEED_PASSWORD
const newKey = (label = 'r27') => `${label}-${crypto.randomUUID()}`
const stamp = () => new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const personalSecrets = new Set()

async function verifyEnvironment() {
  const response = await fetch(base + '/v1/meta')
  const body = await response.json()
  if (response.status !== 200 || body?.data?.environment !== 'local'
    || body.data.commit !== baseline.expectedCommit || body.data.spa_build_sha !== baseline.expectedCommit) {
    throw new Error('Authorized local deployment identity changed; stop writes')
  }
}

async function login(username, credential = demoPassword()) {
  personalSecrets.add(credential)
  await verifyEnvironment()
  const response = await fetch(base + '/v1/auth/login', {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: credential }),
  })
  const body = await response.json().catch(() => null)
  const cookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [response.headers.get('set-cookie') || '']
  const cookie = cookies.map(c => c.split(';')[0]).filter(Boolean).join('; ')
  const csrf = body?.data?.csrf_token || null
  if (cookie) personalSecrets.add(cookie)
  if (csrf) personalSecrets.add(csrf)
  return { status: response.status, body: redact(body, [...personalSecrets]),
    session: response.status === 200 ? { username, cookie, csrf, createdAt: new Date().toISOString() } : null }
}

function client(session, evidenceFile) {
  if (!session?.cookie) throw new Error('An authenticated in-memory session is required')
  async function request(method, apiPath, data, options = {}) {
    if (!apiPath.startsWith('/v1/') || apiPath.startsWith('//')) throw new Error('Only this deployment /v1 paths are allowed')
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      await verifyEnvironment()
      if (!['/v1/auth/logout', '/v1/auth/csrf'].includes(apiPath)
        && (!options.safety || !/^AI_TEST_\d{8}_R34_/i.test(options.safety.prefix || ''))) {
        throw new Error('Mutation lacks this round synthetic-data safety declaration')
      }
      if (/\/roles\/SUPER_ADMIN(?:\/|$)/.test(apiPath) || /\/feature-flags(?:\/|$)/.test(apiPath)) {
        throw new Error('This audit does not mutate protected preset roles or global feature flags')
      }
    }
    const headers = { Accept: options.accept || 'application/json', Cookie: session.cookie, ...(options.headers || {}) }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && options.csrf !== false && session.csrf) headers['X-CSRF-Token'] = session.csrf
    if (data !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json'
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey
    const started = Date.now()
    const response = await fetch(base + apiPath, { method, headers,
      body: data === undefined ? undefined : headers['Content-Type'] === 'application/json' ? JSON.stringify(data) : data })
    const text = await response.text()
    let body = null
    try { body = JSON.parse(text) } catch {}
    const contentType = response.headers.get('content-type') || ''
    const result = { status: response.status, body, text, headers: response.headers,
      reqId: body?.request_id || response.headers.get('x-request-id'), replayed: response.headers.get('idempotency-replayed'),
      ms: Date.now() - started, sha256: crypto.createHash('sha256').update(text).digest('hex'), bytes: Buffer.byteLength(text) }
    if (evidenceFile) {
      fs.mkdirSync(path.dirname(evidenceFile), { recursive: true })
      fs.appendFileSync(evidenceFile, JSON.stringify(redact({ at: new Date().toISOString(), method, path: apiPath,
        caseId: options.caseId || null, request: data, status: result.status, response: body,
        contentType, bytes: result.bytes, sha256: result.sha256, requestId: result.reqId,
        replayed: result.replayed, ms: result.ms, safety: options.safety || null }, [...personalSecrets])) + '\n')
    }
    return result
  }
  return { get: (p, o) => request('GET', p, undefined, o),
    post: (p, d = {}, o) => request('POST', p, d, o), put: (p, d, o) => request('PUT', p, d, o),
    patch: (p, d, o) => request('PATCH', p, d, o), del: (p, d, o) => request('DELETE', p, d, o),
    raw: request, logout: () => request('POST', '/v1/auth/logout', {}) }
}

function createRecorder(file, metadata = {}) {
  const observations = []
  function record(row) {
    if (!row.id || !row.name || !statuses.includes(row.status)) throw new Error('Every case needs id/name and an exact six-state status')
    const assertions = row.assertions || []
    if (row.status === 'PASS' && (!assertions.length || assertions.some(a => a.pass !== true))) {
      throw new Error('PASS requires at least one explicit successful actual assertion')
    }
    if (row.status === 'FAIL' && !assertions.some(a => a.pass === false)) throw new Error('FAIL requires a concrete failed assertion')
    if (['BLOCKED', 'NOT_TESTED', 'UNVERIFIED'].includes(row.status) && !row.reason) throw new Error('Unexecuted/unverified cases require a reason')
    const observation = redact({ at: new Date().toISOString(), ...row }, [...personalSecrets])
    observations.push(observation)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.appendFileSync(file.replace(/\.json$/, '.observations.jsonl'), JSON.stringify(observation) + '\n')
    flush()
    return observation
  }
  function flush(extra = {}) {
    const latest = [...new Map(observations.map(r => [r.id, r])).values()]
    const result = { generatedAt: new Date().toISOString(), run: 'R34_20261229_02b09f7e_fresh',
      commit: baseline.expectedCommit, ...metadata, ...extra, ...summarize(latest), results: latest }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n')
    return result
  }
  return { record, flush, observations }
}

const assertion = (key, actual, expected, predicate = (a, e) => a === e) => ({ key, actual, expected, pass: predicate(actual, expected) })
const j = response => response?.body?.data ?? {}
const db = { rows: baseline.select, one: sql => baseline.select(sql)[0] || null,
  scalar: sql => { const row = baseline.select(sql)[0]; return row ? Object.values(row)[0] : null } }

module.exports = { base, root, login, client, newKey, stamp, businessDate, createRecorder, assertion, j, db, verifyEnvironment }
