const fs = require('node:fs')
const path = require('node:path')

const bugDir = path.join(__dirname, 'BUG-0230')
const permissionGap = JSON.parse(fs.readFileSync(path.join(bugDir, 'permission-gap.json'), 'utf8'))
const normalized = JSON.parse(fs.readFileSync(path.join(__dirname, 'all-role-browser-audit.json'), 'utf8'))
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'all-role-browser-audit.raw.json'), 'utf8'))
const blankPages = new Set(['hr-positions', 'hr-movements', 'hr-contracts', 'hr-contracts-by-id'])
permissionGap.browser = normalized.rows
  .filter(row => row.roleCode === 'HR_SPECIALIST' && blankPages.has(row.page))
  .map(row => ({
    page: row.page,
    route: row.route,
    status: row.status,
    finalPath: row.finalPath,
    mainTextLength: row.mainTextLength,
    consoleErrors: row.consoleErrors,
    pageErrors: row.pageErrors,
    actionableTransport: row.actionableTransport,
    rawStatus: raw.rows.find(candidate => (
      candidate.roleCode === row.roleCode && candidate.page === row.page
    ))?.status || null,
  }))
permissionGap.summary = {
  affectedPages: permissionGap.browser.length,
  allAffectedPagesBlank: permissionGap.browser.every(row => row.mainTextLength === 0),
  missingReadKeys: permissionGap.uiPermissions.missingReadKeys,
}
fs.writeFileSync(path.join(bugDir, 'permission-gap.json'), `${JSON.stringify(permissionGap, null, 2)}\n`)
process.stdout.write(`${JSON.stringify(permissionGap.summary)}\n`)
