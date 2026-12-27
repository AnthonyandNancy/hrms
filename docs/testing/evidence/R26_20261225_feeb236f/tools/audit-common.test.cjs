const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const file = require('node:path').join(__dirname, 'audit-common.cjs')
const common = fs.existsSync(file) ? require(file) : {}
const required = name => { assert.equal(typeof common[name], 'function', `Missing audit function: ${name}`); return common[name] }

for (const denied of ['/login', '/forbidden', '/not-found']) {
  test(`allowed page redirected to ${denied} is FAIL, never PASS`, () => {
    const classify = required('classifyPage')
    assert.equal(classify({ expectedAllowed: true, requestedPath: '/hr/employees', finalPath: denied, hasMain: true }).status, 'FAIL')
  })
}
test('ungranted page rendered at target is FAIL', () => {
  assert.equal(required('classifyPage')({ expectedAllowed: false, requestedPath: '/payroll', finalPath: '/payroll', hasMain: true }).status, 'FAIL')
})
test('expected denial rendered by terminal page is only page-boundary PASS', () => {
  assert.equal(required('classifyPage')({ expectedAllowed: false, requestedPath: '/payroll', finalPath: '/forbidden', hasMain: true }).status, 'PASS')
})
for (const wrongBoundary of ['/login', '/not-found']) {
  test(`authenticated permission denial cannot use ${wrongBoundary} as PASS`, () => {
    assert.equal(required('classifyPage')({ authenticated: true, expectedAllowed: false,
      requestedPath: '/payroll', finalPath: wrongBoundary, hasMain: true }).status, 'FAIL')
  })
}
test('allowed successful page has page-render PASS only', () => {
  assert.equal(required('classifyPage')({ expectedAllowed: true, requestedPath: '/hr/employees', finalPath: '/hr/employees', hasMain: true }).status, 'PASS')
})
for (const condition of [{ loading: 1 }, { boundaries: 1 }, { pageErrors: ['TypeError'] }, { unexpectedApiErrors: [{ http: 500 }] }, { hasMain: false }]) {
  test(`allowed page rejects bad runtime condition ${JSON.stringify(condition)}`, () => {
    assert.equal(required('classifyPage')({ expectedAllowed: true, requestedPath: '/leave', finalPath: '/leave', hasMain: true, ...condition }).status, 'FAIL')
  })
}
test('unavailable detail prerequisite is BLOCKED, not product FAIL or PASS', () => {
  assert.equal(required('classifyPage')({ prerequisite: 'missing_test_record', expectedAllowed: true }).status, 'BLOCKED')
})
test('navigation timeout without decisive runtime evidence is UNVERIFIED', () => {
  assert.equal(required('classifyPage')({ navError: 'TimeoutError', expectedAllowed: true }).status, 'UNVERIFIED')
})
test('secrets and personal fields are removed while request IDs and synthetic markers survive', () => {
  const result = required('redact')({ csrf_token: 'opaqueA', Cookie: 'opaqueB', username: 'demo.hr',
    full_name: '测试人员', email: 'test@example.invalid', mobile: '13800138000',
    request_id: 'R26-request-1', name: 'AI_TEST_20261226_R26_001', nested: ['knownSensitive'] }, ['knownSensitive'])
  assert.deepEqual(result, { csrf_token: '[REDACTED]', Cookie: '[REDACTED]', username: '[ACTOR]',
    full_name: '[PERSONAL]', email: '[REDACTED]', mobile: '[REDACTED]',
    request_id: 'R26-request-1', name: 'AI_TEST_20261226_R26_001', nested: ['[REDACTED]'] })
})
test('legal/display/camelcase names and old-person financial fields are never exposed', () => {
  const result = required('redact')({ legal_name: '非合成人员', displayName: '非合成账号',
    bankAccount: 'opaque-bank', salary_minor: 987654, net_pay_minor: 876543,
    person: { name: '非合成人员', id: 24 }, request_id: 'R26-req-2',
    synthetic: { full_name: 'AI_TEST_20261226_R26_PERSON', salary_minor: 100000 } })
  assert.deepEqual(result, { legal_name: '[PERSONAL]', displayName: '[PERSONAL]',
    bankAccount: '[REDACTED]', salary_minor: '[FINANCIAL]', net_pay_minor: '[FINANCIAL]',
    person: { name: '[PERSONAL]', id: 24 }, request_id: 'R26-req-2',
    synthetic: { full_name: 'AI_TEST_20261226_R26_PERSON', salary_minor: '[FINANCIAL]' } })
})
test('generic monetary keys are protected across owner response shapes', () => {
  const input = { amount: 110, amountMinor: 120, basePay: 130, balance_minor: 140,
    wage_cents: 150, total_cost_cents: 160, old_base_salary_cents: 170 }
  assert.deepEqual(required('redact')(input), Object.fromEntries(Object.keys(input).map(k => [k, '[FINANCIAL]'])))
})
test('author and creator aliases do not disclose non-synthetic people', () => {
  assert.deepEqual(required('redact')({ authorName: '虚构作者', creatorName: '虚构创建人',
    reviewer_name: '虚构复核人', request_id: 'UNIT-PRIVATE-1' }),
  { authorName: '[PERSONAL]', creatorName: '[PERSONAL]', reviewer_name: '[PERSONAL]', request_id: 'UNIT-PRIVATE-1' })
})
test('a synthetic-looking label alone cannot authorize raw financial evidence', () => {
  assert.deepEqual(required('redact')({ name: 'AI_TEST_UNIT_LABEL', salary_minor: 180, amount: 190 }),
    { name: 'AI_TEST_UNIT_LABEL', salary_minor: '[FINANCIAL]', amount: '[FINANCIAL]' })
})
test('unknown and duplicate case statuses are rejected rather than silently counted', () => {
  const summarize = required('summarize')
  assert.throws(() => summarize([{ id: '1', status: 'NOT RUN' }]), /status/)
  assert.throws(() => summarize([{ id: '1', status: 'PASS' }, { id: '1', status: 'PASS' }]), /Duplicate/)
})
test('coverage counts only actual PASS and FAIL, excludes N/A with explicit denominator', () => {
  const result = required('summarize')(['PASS', 'FAIL', 'BLOCKED', 'NOT_TESTED', 'UNVERIFIED', 'NOT_APPLICABLE'].map((status, i) => ({ id: String(i), status })))
  assert.equal(result.total, 6)
  assert.equal(result.applicable, 5)
  assert.equal(result.executed, 2)
  assert.equal(result.executionCoverage, 40)
  assert.equal(result.passCoverage, 20)
})
test('partial unit cannot become PASS', () => {
  assert.equal(required('unitStatus')(['PASS', 'NOT_TESTED']), 'UNVERIFIED')
  assert.equal(common.unitStatus([]), 'NOT_TESTED')
  assert.equal(common.unitStatus(['PASS', 'PASS']), 'PASS')
  assert.equal(common.unitStatus(['PASS', 'FAIL', 'NOT_TESTED']), 'FAIL')
  assert.equal(common.unitStatus(['NOT_APPLICABLE']), 'NOT_APPLICABLE')
})
test('business date is computed explicitly in company timezone across UTC date boundary', () => {
  assert.equal(required('businessDate')('2026-12-25T16:01:00Z', 'Asia/Shanghai'), '2026-12-26')
})
