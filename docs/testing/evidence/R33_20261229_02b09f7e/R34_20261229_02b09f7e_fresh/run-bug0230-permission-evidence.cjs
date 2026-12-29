const fs = require('node:fs')
const path = require('node:path')
const { login, client, j } = require('./tools/http-client.cjs')
const { select } = require('./tools/runtime-baseline.cjs')

const bugDir = path.join(__dirname, 'BUG-0230')
const username = 'ai_r34_role_hr_specialist_20261229134628'
const pages = ['hr-positions', 'hr-movements', 'hr-contracts', 'hr-contracts-by-id']
const permissionKeys = ['people.position', 'people.movement', 'people.contract', 'people.contract.detail']

async function main() {
  fs.mkdirSync(bugDir, { recursive: true })
  const authenticated = await login(username)
  if (authenticated.status !== 200 || !authenticated.session) {
    throw new Error(`HR_SPECIALIST login failed: ${authenticated.status}`)
  }
  const actor = client(authenticated.session)
  const me = await actor.get('/v1/me')
  const permissions = await actor.get('/v1/me/permissions')
  const data = j(permissions)
  const rolePages = select(
    `SELECT role_code,page_code FROM role_pages WHERE role_code='HR_SPECIALIST' AND page_code IN ('${pages.join("','")}') ORDER BY page_code`,
  )
  const configuredReads = select(
    `SELECT role_code,permission_key,operation_key FROM role_ui_permissions WHERE role_code='HR_SPECIALIST' AND operation_key='read' AND permission_key IN ('${permissionKeys.join("','")}') ORDER BY permission_key`,
  )
  const compiledReads = select(
    `SELECT permission_key,operation_key,page_code,state FROM iam_ui_permissions WHERE page_code IN ('${pages.join("','")}') AND operation_key='read' ORDER BY page_code`,
  )
  const accessible = (data.accessible_pages || []).map(page => page.page_code || page.code || page)
  const uiPermissions = data.ui_business_permissions || []
  const relevantUi = uiPermissions
    .filter(entry => permissionKeys.includes(entry.permission_key))
    .map(entry => ({ permission_key: entry.permission_key, operations: entry.operations }))
  const pageActions = {}
  for (const pageCode of pages) {
    pageActions[pageCode] = data.page_actions?.[pageCode] || []
  }
  const browser = JSON.parse(fs.readFileSync(path.join(__dirname, 'all-role-browser-audit.json'), 'utf8'))
  const browserRows = browser.rows.filter(row => (
    row.roleCode === 'HR_SPECIALIST'
    && pages.includes(row.page)
  ))
  const output = {
    generatedAt: new Date().toISOString(),
    run: 'R34_20261229_02b09f7e_fresh',
    actor: {
      username,
      userId: j(me).id,
      roles: (data.roles || []).map(role => (typeof role === 'string' ? role : role.code)),
      meStatus: me.status,
      permissionsStatus: permissions.status,
      permissionsRequestId: permissions.reqId,
    },
    accessiblePages: pages.map(pageCode => ({
      pageCode,
      granted: accessible.includes(pageCode),
      pageActions: pageActions[pageCode],
    })),
    uiPermissions: {
      relevantGrantedPairs: relevantUi,
      requiredReadKeys: permissionKeys,
      missingReadKeys: permissionKeys.filter(key => !relevantUi.some(entry => (
        entry.permission_key === key && entry.operations.includes('read')
      ))),
    },
    database: {
      rolePages,
      configuredReads,
      compiledReads,
    },
    browser: browserRows.map(row => ({
      page: row.page,
      route: row.route,
      status: row.status,
      finalPath: row.finalPath,
      mainTextLength: row.mainTextLength,
      consoleErrors: row.consoleErrors,
      pageErrors: row.pageErrors,
      actionableTransport: row.actionableTransport,
    })),
  }
  fs.writeFileSync(path.join(bugDir, 'permission-gap.json'), `${JSON.stringify(output, null, 2)}\n`)
  fs.copyFileSync(
    path.join(__dirname, 'mcp-bug0230.json'),
    path.join(bugDir, 'runtime-mcp.json'),
  )
  fs.copyFileSync(
    path.join(__dirname, 'mcp', 'bug0230-hr-specialist-blank.png'),
    path.join(bugDir, 'screenshot.png'),
  )
  fs.copyFileSync(
    path.join(__dirname, 'mcp', 'bug0230-hr-specialist-blank.snapshot.txt'),
    path.join(bugDir, 'snapshot.txt'),
  )
  process.stdout.write(`${JSON.stringify({
    accessiblePages: output.accessiblePages,
    relevantGrantedPairs: relevantUi,
    missingReadKeys: output.uiPermissions.missingReadKeys,
    browser: output.browser,
  })}\n`)
  await actor.logout()
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
