const fs = require('node:fs')
const path = require('node:path')

const file = path.join(__dirname, 'mcp-ui-audit.json')
const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
const rows = raw.rows.map((row) => {
  if (row.page === 'login'
    && row.navigationStatus === 200
    && ['/dashboard', '/workspace', '/account'].includes(row.finalPath)
    && row.mainTextLength > 0
    && row.consoleErrors.length === 0
    && row.pageErrors.length === 0) {
    return {
      ...row,
      status: 'PASS',
      reason: 'Authenticated visit to the public login route redirected to an authorized landing page as designed.',
      classificationCorrection: 'LOGIN_REDIRECT_EXPECTED',
    }
  }
  if (row.page === 'not-found'
    && row.navigationStatus === 200
    && row.finalPath === '/not-found'
    && row.heading === '页面不存在'
    && row.consoleErrors.length === 0
    && row.pageErrors.length === 0) {
    return {
      ...row,
      status: 'PASS',
      reason: 'The explicit not-found route rendered its dedicated shell heading without runtime or API errors.',
      classificationCorrection: 'DEDICATED_NOT_FOUND_SHELL',
    }
  }
  return row
})
const counts = rows.reduce((accumulator, row) => {
  accumulator[row.status] = (accumulator[row.status] || 0) + 1
  return accumulator
}, {})
const normalized = {
  ...raw,
  normalizedAt: new Date().toISOString(),
  classificationRules: [
    'An authenticated visit to /login may redirect to /dashboard, /workspace or /account.',
    'The dedicated /not-found route renders its title and h1 outside #main-content, so mainTextLength is not a valid failure signal there.',
  ],
  counts,
  rows,
}
fs.copyFileSync(file, path.join(__dirname, 'mcp-ui-audit.raw.json'))
fs.writeFileSync(file, `${JSON.stringify(normalized, null, 2)}\n`)
process.stdout.write(`${JSON.stringify({ counts })}\n`)
if ((counts.FAIL || 0) > 0) process.exitCode = 1
