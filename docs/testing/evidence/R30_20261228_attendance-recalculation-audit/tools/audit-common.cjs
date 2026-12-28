// Test-evidence utilities, not product code. A page-render PASS is never a feature PASS.
const statuses = ['PASS', 'FAIL', 'BLOCKED', 'NOT_TESTED', 'UNVERIFIED', 'NOT_APPLICABLE']

function classifyPage(row) {
  if (row.prerequisite) return { status: 'BLOCKED', reason: row.prerequisite }
  if (row.navError) return { status: 'UNVERIFIED', reason: row.navError }
  const target = (row.requestedPath || '').split('?')[0]
  const actual = (row.finalPath || '').split('?')[0]
  const terminal = ['/login', '/forbidden', '/not-found'].includes(actual)
  const broken = row.hasMain === false || (row.loading || 0) > 0 || (row.boundaries || 0) > 0
    || (row.pageErrors || []).length > 0 || (row.unexpectedApiErrors || []).length > 0
  if (broken) return { status: 'FAIL', reason: 'Runtime render/loading/error/API assertion failed' }
  if (row.expectedAllowed) {
    if (terminal && actual !== target) return { status: 'FAIL', reason: 'Expected allowed page was denied/redirected' }
    if (actual !== target) return { status: 'FAIL', reason: 'Unexpected navigation target' }
    return { status: 'PASS', reason: 'Page-render assertions only; fields/actions/API permission need separate cases' }
  }
  if (row.authenticated === true && actual !== '/forbidden') {
    return { status: 'FAIL', reason: 'Authenticated permission denial must not hide session loss or missing route' }
  }
  if (!terminal) return { status: 'FAIL', reason: 'Unassigned page rendered rather than denied' }
  return { status: 'PASS', reason: 'Page-boundary denial only; API/data authorization need separate cases' }
}

function redact(value, knownSecrets = [], context = '') {
  if (Array.isArray(value)) return value.map(v => redact(v, knownSecrets, context))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => {
      const normalized = key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()
      if (/password|secret|token|cookie|authorization|csrf|phone|mobile|email|bank_account|national_id|id_number|id_card|passport|address|birth_date|session_id|^iban$|^account_no$/.test(normalized)) return [key, '[REDACTED]']
      if (normalized === 'username') return [key, String(v).startsWith('AI_TEST_') ? v : '[ACTOR]']
      if (/^(full_name|legal_name|display_name|person_name|employee_name|candidate_name|author_name|creator_name|reviewer_name)$/.test(normalized)
        || (normalized === 'name' && /person|employee|candidate|applicant|user|account|contact|family/i.test(context))) {
        return [key, String(v).startsWith('AI_TEST_') ? v : '[PERSONAL]']
      }
      // A label prefix is not proof of data ownership. Keep financial assertions in RAM.
      if (/(?:^|_)(?:salary|pay|amount|balance|wage|income|compensation|remuneration|bonus|allowance|deduction|tax|cost|contribution)(?:_|$)/.test(normalized)) return [key, '[FINANCIAL]']
      return [key, redact(v, knownSecrets, `${context}.${key}`)]
    }))
  }
  if (typeof value === 'string') {
    let text = value
    for (const secret of knownSecrets.filter(s => typeof s === 'string' && s.length > 0)) text = text.split(secret).join('[REDACTED]')
    return text.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[EMAIL]')
      .replace(/\b(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[TOKEN]')
  }
  return value
}

function summarize(rows) {
  const seen = new Set()
  const counts = Object.fromEntries(statuses.map(s => [s, 0]))
  for (const row of rows) {
    if (!statuses.includes(row.status)) throw new Error(`Unknown status ${row.status}`)
    if (seen.has(row.id)) throw new Error(`Duplicate case ${row.id}`)
    seen.add(row.id)
    counts[row.status]++
  }
  const applicable = rows.length - counts.NOT_APPLICABLE
  const executed = counts.PASS + counts.FAIL
  return { total: rows.length, applicable, executed, counts,
    executionCoverage: applicable ? executed / applicable * 100 : null,
    passCoverage: applicable ? counts.PASS / applicable * 100 : null }
}

function unitStatus(children) {
  if (!children.length) return 'NOT_TESTED'
  if (children.some(s => !statuses.includes(s))) throw new Error('Unknown child status')
  const applicable = children.filter(s => s !== 'NOT_APPLICABLE')
  if (!applicable.length) return 'NOT_APPLICABLE'
  if (applicable.includes('FAIL')) return 'FAIL'
  if (applicable.every(s => s === 'PASS')) return 'PASS'
  if (applicable.every(s => s === 'NOT_TESTED')) return 'NOT_TESTED'
  if (applicable.includes('BLOCKED')) return 'BLOCKED'
  return 'UNVERIFIED'
}

function businessDate(time = new Date().toISOString(), timeZone = 'Asia/Shanghai') {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(time))
  const values = Object.fromEntries(parts.map(p => [p.type, p.value]))
  return `${values.year}-${values.month}-${values.day}`
}

module.exports = { statuses, classifyPage, redact, summarize, unitStatus, businessDate }
