#!/usr/bin/env node
/**
 * Provision the synthetic V2.5 release fixtures through real HTTP APIs.
 *
 * This is release-environment setup, not product code: it never writes tables
 * directly, never creates accounts, and never weakens authorization. It uses
 * the seeded demo identities and the documented idempotency key contract.
 */
const base = (process.env.HRMS_FRONTEND_URL ?? process.env.HRMS_BACKEND_URL ?? 'http://127.0.0.1:5181').replace(/\/$/, '')
const password = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''
if (!password) {
  console.error('BLOCKED: HRMS_DEMO_PASSWORD is required.')
  process.exit(2)
}

async function login(username) {
  const response = await fetch(`${base}/v1/auth/login`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await response.json().catch(() => null)
  if (response.status !== 200) throw new Error(`${username} login failed: ${response.status} ${JSON.stringify(body)}`)
  const cookie = response.headers.getSetCookie?.().map((value) => value.split(';')[0]).join('; ')
    ?? response.headers.get('set-cookie')?.split(';')[0]
  return { cookie: cookie ?? '', csrf: body?.data?.csrf_token ?? '', username }
}

async function call(session, method, path, body, key) {
  const headers = { Accept: 'application/json', Cookie: session.cookie }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (method !== 'GET') headers['X-CSRF-Token'] = session.csrf
  if (key !== undefined) headers['Idempotency-Key'] = key
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const payload = await response.json().catch(() => null)
  return { status: response.status, body: payload }
}

function fail(step, result) {
  throw new Error(`${step} failed: ${result.status} ${JSON.stringify(result.body)}`)
}

const admin = await login('demo.admin')
const hr = await login('demo.hr')
const payroll = await login('demo.payroll')

// A published cycle and a submitted review for the manager's direct report.
let cycles = await call(admin, 'GET', '/v1/performance/cycles?page=1&page_size=100')
if (cycles.status !== 200) fail('performance cycle list', cycles)
if (!(cycles.body?.data?.items ?? []).some((row) => row.name === 'Synthetic V2.5 published cycle')) {
  const created = await call(admin, 'POST', '/v1/performance/cycles', {
    name: 'Synthetic V2.5 published cycle',
    period_from: '2025-01-01',
    period_to: '2025-12-31',
  }, 'synthetic-cycle-published-2025')
  if (![200, 201].includes(created.status)) fail('performance cycle create', created)
}

cycles = await call(admin, 'GET', '/v1/performance/cycles?page=1&page_size=100')
const published = (cycles.body?.data?.items ?? []).find((row) => row.name === 'Synthetic V2.5 published cycle')
if (published === undefined) throw new Error('published cycle was not created')

let reviews = await call(admin, 'GET', `/v1/performance/reviews?cycle_id=${published.cycle_id}&page=1&page_size=100`)
if (reviews.status !== 200) fail('performance review list', reviews)
if ((reviews.body?.data?.items ?? []).length === 0) {
  const created = await call(admin, 'POST', '/v1/performance/reviews', {
    cycle_id: published.cycle_id,
    employment_id: 2,
    manager_employment_id: 1,
    goals_text: 'Synthetic published goal',
    goals: [{ title: 'Deliver', target_value: 'Scope', weight: 100, manager_score: '90' }],
  }, 'synthetic-review-published-2025')
  if (![200, 201].includes(created.status)) fail('performance review create', created)
  reviews = await call(admin, 'GET', `/v1/performance/reviews?cycle_id=${published.cycle_id}&page=1&page_size=100`)
}
for (const review of reviews.body?.data?.items ?? []) {
  if (review.status === 'DRAFT') {
    const submitted = await call(admin, 'POST', `/v1/performance/reviews/${review.review_id}/submit`, {}, `synthetic-submit-${review.review_id}`)
    if (![200, 201].includes(submitted.status)) fail('performance review submit', submitted)
  }
}
if (published.status !== 'PUBLISHED') {
  const result = await call(admin, 'POST', `/v1/performance/cycles/${published.cycle_id}/publish`, {}, `synthetic-publish-${published.cycle_id}`)
  if (![200, 201].includes(result.status)) fail('performance cycle publish', result)
}

// A published payroll run with real employee rows and real export endpoints.
let runs = await call(payroll, 'GET', '/v1/payroll/runs?page=1&page_size=100')
if (runs.status !== 200) fail('payroll run list', runs)
let publishedRun = (runs.body?.data?.items ?? []).find((row) => row.status === 'PUBLISHED')
if (publishedRun === undefined) {
  const schemes = await call(hr, 'GET', '/v1/payroll/schemes?page=1&page_size=100')
  if (schemes.status !== 200) fail('payroll scheme list', schemes)
  const scheme = (schemes.body?.data?.items ?? [])[0]
  if (scheme === undefined) throw new Error('no payroll scheme exists for the synthetic run')
  const created = await call(hr, 'POST', '/v1/payroll/runs', { scheme_id: scheme.id, period: '2026-12' }, 'synthetic-payroll-run-2026-12')
  if (![200, 201].includes(created.status)) fail('payroll run create', created)
  const runId = created.body?.data?.id
  for (const [path, key] of [['lock-inputs', 'lock'], ['calculate', 'calculate']]) {
    const result = await call(hr, 'POST', `/v1/payroll/runs/${runId}/${path}`, {}, `synthetic-payroll-${runId}-${key}`)
    if (![200, 201].includes(result.status)) fail(`payroll ${path}`, result)
  }
  // The synthetic approver/publisher identities are separately authenticated by
  // the caller when MFA is enabled; in MFA-disabled demo mode the same run
  // lifecycle is completed through their sessions here.
  const approver = await login(process.env.HRMS_DEMO_PAYROLL_APPROVER ?? 'demo.payroll.approver')
  const reviewed = await call(approver, 'POST', `/v1/payroll/runs/${runId}/review`, { comment: 'Synthetic review' }, `synthetic-payroll-${runId}-review`)
  if (![200, 201].includes(reviewed.status)) fail('payroll review', reviewed)
  const approved = await call(approver, 'POST', `/v1/payroll/runs/${runId}/approve`, { comment: 'Synthetic approval' }, `synthetic-payroll-${runId}-approve`)
  if (![200, 201].includes(approved.status)) fail('payroll approve', approved)
  const publisher = await login(process.env.HRMS_DEMO_PAYROLL_PUBLISHER ?? 'demo.payroll.publisher')
  const publishedResult = await call(publisher, 'POST', `/v1/payroll/runs/${runId}/publish`, { reason: 'Synthetic publish for release acceptance' }, `synthetic-payroll-${runId}-publish`)
  if (![200, 201].includes(publishedResult.status)) fail('payroll publish', publishedResult)
}

console.log('PASS: synthetic V2.5 release fixtures provisioned through real APIs.')
