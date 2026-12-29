const fs = require('node:fs')
const path = require('node:path')
const { NativeSession } = require('./tools/native-session.cjs')
const { composeEnv, base } = require('./tools/mcp-session.cjs')
const { login, client, newKey, j, db } = require('./tools/http-client.cjs')
const inventory = require('./inventory.json')

const outFile = path.join(__dirname, 'all-role-browser-audit.json')
const prefix = 'AI_TEST_20261228_R32_'
const suffix = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const roles = [
  'SUPER_ADMIN',
  'SYSTEM_ADMIN',
  'HR_ADMIN',
  'HR_SPECIALIST',
  'ATTENDANCE_SPECIALIST',
  'LINE_MANAGER',
  'PAYROLL_SPECIALIST',
  'PAYROLL_APPROVER',
  'RECRUITER',
  'TRAINING_ADMIN',
  'BENEFITS_ADMIN',
  'REPORT_VIEWER',
  'AUDITOR',
  'ONBOARDING_CLERK',
]
const existing = {
  SUPER_ADMIN: 'demo.admin',
  HR_ADMIN: 'demo.hr',
  LINE_MANAGER: 'demo.manager',
  PAYROLL_SPECIALIST: 'demo.payroll',
  PAYROLL_APPROVER: 'demo.payroll.approver',
}
const fixtures = {
  employment: 1,
  case: 1,
  contract: 1,
  payrollRun: 1,
  performanceCycle: 1,
  candidate: 1,
  workflowCase: 1,
}
const credential = composeEnv().DEMO_SEED_PASSWORD
const syntheticUsers = []
const results = []

function sleep(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

function routeId(page) {
  return {
    'employee-detail': fixtures.employment,
    'hr-movements-by-id': fixtures.case,
    'hr-contracts-by-id': fixtures.contract,
    'payroll-run-detail': fixtures.payrollRun,
    'performance-cycle-detail': fixtures.performanceCycle,
    'recruitment-candidates-by-id': fixtures.candidate,
    'workflow-case-detail': fixtures.workflowCase,
  }[page.name]
}

function concretePath(page) {
  return page.path.includes(':id') ? page.path.replace(':id', String(routeId(page))) : page.path
}

function writeProgress(complete) {
  const rows = results.flatMap(result => result.rows || [])
  const counts = rows.reduce((accumulator, row) => {
    accumulator[row.status] = (accumulator[row.status] || 0) + 1
    return accumulator
  }, {})
  fs.writeFileSync(outFile, `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    run: 'R32_20261228_d4803aa2',
    commit: inventory.source.runtimeCommit,
    complete,
    routesPerActor: inventory.pages.length,
    actors: results.map(({ rows: _rows, ...summary }) => summary),
    syntheticUsers: syntheticUsers.map(({ username, roleCode, userId, createdStatus, boundStatus }) => ({
      username,
      roleCode,
      userId,
      createdStatus,
      boundStatus,
    })),
    counts,
    rows,
  }, null, 2)}\n`)
}

class RedirectTolerantNativeSession extends NativeSession {
  async loginWithRedirectTolerance(username, password) {
    this.expectedUsername = username
    this.loginAttempted = true
    await this.navigate(`${base}/login`)
    const result = await this.run(async (page, args) => {
      const input = page.locator('#login-username')
      await input.waitFor({ state: 'visible', timeout: 12000 })
      await input.fill(args.username)
      await page.locator('#login-password').fill(args.password)
      const pending = page.waitForResponse(
        response => response.url().endsWith('/v1/auth/login'),
        { timeout: 20000 },
      )
      await page.locator('.login-form__submit').click()
      const response = await pending
      let code = null
      try {
        code = (await response.json())?.code
      } catch {}
      return { status: response.status(), code }
    }, { username, password })
    if (result.status !== 200) return result
    this.authenticated = true
    await this.run(async page => {
      await page.waitForURL(url => url.pathname !== '/login', { timeout: 15000 })
      await page.locator('#main-content').waitFor({ state: 'visible', timeout: 15000 })
      return true
    })
    this.session = await this.readSession()
    if (!this.session.usernameMatches) throw new Error('Actor verification failed')
    return result
  }
}

async function createRoleAccount(admin, roleCode) {
  const username = `ai_r32_role_${roleCode.toLowerCase()}_${suffix}`.slice(0, 60)
  const created = await admin.post('/v1/users', {
    username,
    email: `${username}@example.test`,
    display_name: `AI_TEST R32 ${roleCode}`,
    password: credential,
    reason: `${prefix}创建 ${roleCode} 真实浏览器权限矩阵账号`,
  }, {
    idempotencyKey: newKey(`r32-create-role-${roleCode.toLowerCase()}`),
    safety: { prefix },
  })
  const userId = Number(j(created).id || 0)
  if (created.status !== 201 || userId < 1) {
    throw new Error(`Create ${roleCode} user failed with HTTP ${created.status}`)
  }
  const record = {
    username,
    roleCode,
    userId,
    createdStatus: created.status,
    boundStatus: null,
    acknowledgeSodRisk: true,
  }
  syntheticUsers.push(record)
  const bindingState = j(await admin.get(`/v1/users/${userId}/role-bindings`))
  const bound = await admin.put(`/v1/users/${userId}/role-bindings`, {
    expected_version: bindingState.expected_version ?? 1,
    catalog_version: bindingState.catalog_version ?? 1,
    bindings: [{
      role_code: roleCode,
      valid_from: '2026-12-28',
      valid_to: '2027-01-26',
    }],
    acknowledge_sod_risk: true,
    reason: `${prefix}绑定 ${roleCode} 真实浏览器权限矩阵角色`,
  }, {
    idempotencyKey: newKey(`r32-bind-role-${roleCode.toLowerCase()}`),
    safety: { prefix },
  })
  if (bound.status !== 200) {
    throw new Error(`Bind ${roleCode} user failed with HTTP ${bound.status}`)
  }
  record.boundStatus = bound.status
  return record
}

async function openActor(username, alias) {
  let lastError = null
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const session = new RedirectTolerantNativeSession(`R32-role-${alias}`)
    try {
      await session.connect()
      const loginResult = await session.loginWithRedirectTolerance(username, credential)
      if (loginResult.status === 200) return session
      lastError = new Error(`login HTTP ${loginResult.status}`)
      await session.close().catch(() => {})
    } catch (error) {
      lastError = error
      await session.close().catch(() => {})
    }
    await sleep(65000)
  }
  throw lastError || new Error('Actor login failed')
}

async function auditActor(username, roleCode) {
  const session = await openActor(username, roleCode)
  const rows = []
  try {
    const identity = await session.readSession()
    const pageNames = new Set(identity.pages)
    const transport = []
    await session.run(async page => {
      page.on('response', (response) => {
        if (!response.url().startsWith(`${base}/v1/`)) return
        if (response.status() >= 400) {
          transport.push({
            kind: 'api',
            path: new URL(response.url()).pathname,
            status: response.status(),
          })
        }
      })
      page.on('requestfailed', (request) => {
        if (!request.url().startsWith(`${base}/`)) return
        transport.push({
          kind: 'request-failed',
          path: new URL(request.url()).pathname,
          failure: request.failure()?.errorText || null,
        })
      })
    })

    for (const page of inventory.pages) {
      const apiPath = concretePath(page)
      const isPublicEntry = ['login', 'forbidden', 'not-found'].includes(page.name)
      const expectedAllowed = isPublicEntry || pageNames.has(page.name)
      transport.length = 0
      const consoleOffset = session.rawConsole.length
      const pageErrorOffset = session.rawPageErrors.length
      let observation
      try {
        await session.navigate(apiPath)
        observation = await session.run(async browserPage => {
          await browserPage.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
          const finalUrl = new URL(browserPage.url())
          const main = browserPage.locator('#main-content')
          const mainCount = await main.count()
          return {
            finalPath: finalUrl.pathname,
            search: finalUrl.search,
            title: await browserPage.title(),
            heading: mainCount ? await main.locator('h1').first().textContent().catch(() => null) : null,
            mainTextLength: mainCount ? (await main.innerText()).trim().length : 0,
            loadingCount: mainCount
              ? await main.locator('.el-loading-mask:visible, [aria-busy="true"]:visible').count()
              : 0,
            errorAlertCount: mainCount
              ? await main.locator('.el-alert--error, [role="alert"][class*="error"]').count()
              : 0,
          }
        })
      } catch (error) {
        observation = {
          finalPath: null,
          search: '',
          title: null,
          heading: null,
          mainTextLength: 0,
          loadingCount: 0,
          errorAlertCount: 0,
          navigationError: error.message,
        }
      }
      const consoleErrors = session.rawConsole
        .slice(consoleOffset)
        .filter(entry => entry.type === 'error')
        .map(entry => entry.text)
      const pageErrors = session.rawPageErrors.slice(pageErrorOffset)
      const terminal = ['/login', '/forbidden', '/not-found'].includes(observation.finalPath)
      const actionableTransport = transport.filter(item => !(
        item.kind === 'api' && item.path === '/v1/me' && item.status === 401
      ))
      const renderHealthy = !observation.navigationError
        && observation.loadingCount === 0
        && observation.errorAlertCount === 0
        && pageErrors.length === 0
        && consoleErrors.length === 0
        && actionableTransport.length === 0

      let status
      let reason
      if (page.name === 'login') {
        const passed = renderHealthy
          && ['/dashboard', '/workspace', '/account'].includes(observation.finalPath)
        status = passed ? 'PASS' : 'FAIL'
        reason = passed ? 'Authenticated login route reached an authorized landing page' : 'Authenticated login route did not redirect cleanly'
      } else if (page.name === 'not-found') {
        const passed = renderHealthy && observation.finalPath === '/not-found'
        status = passed ? 'PASS' : 'FAIL'
        reason = passed ? 'Dedicated not-found boundary rendered' : 'Not-found boundary did not render cleanly'
      } else if (page.name === 'forbidden') {
        const passed = renderHealthy && observation.finalPath === '/forbidden'
        status = passed ? 'PASS' : 'FAIL'
        reason = passed ? 'Dedicated forbidden boundary rendered' : 'Forbidden boundary did not render cleanly'
      } else if (expectedAllowed) {
        const passed = renderHealthy
          && observation.mainTextLength > 0
          && observation.finalPath === apiPath
        status = passed ? 'PASS' : 'FAIL'
        reason = passed ? 'Allowed page rendered without runtime, API or console errors' : 'Allowed page did not render cleanly'
      } else {
        const passed = renderHealthy
          && terminal
          && observation.finalPath === '/forbidden'
        status = passed ? 'PASS' : 'FAIL'
        reason = passed ? 'Unauthorized direct URL reached the explicit forbidden boundary' : 'Unauthorized direct URL did not reach /forbidden cleanly'
      }
      rows.push({
        roleCode,
        actor: username,
        page: page.name,
        route: apiPath,
        expectedAllowed,
        status,
        reason,
        ...observation,
        consoleErrors,
        pageErrors,
        transport,
        actionableTransport,
      })
    }
    return {
      roleCode,
      actor: username,
      usernameMatches: identity.usernameMatches,
      roles: identity.roles,
      pageCount: identity.pages.length,
      actionCount: identity.actionCodes.length,
      rows,
      cleanup: session.cleanup,
    }
  } finally {
    await session.close().catch(() => {})
  }
}

async function cleanupSynthetic(admin) {
  const cleanup = []
  for (const user of syntheticUsers) {
    let bindingClear = null
    try {
      const bindingState = j(await admin.get(`/v1/users/${user.userId}/role-bindings`))
      const response = await admin.put(`/v1/users/${user.userId}/role-bindings`, {
        expected_version: bindingState.expected_version ?? 1,
        catalog_version: bindingState.catalog_version ?? 1,
        bindings: [],
        reason: `${prefix}清理 ${user.roleCode} 浏览器矩阵角色`,
      }, {
        idempotencyKey: newKey(`r32-clear-role-${user.roleCode.toLowerCase()}`),
        safety: { prefix },
      })
      bindingClear = response.status
    } catch (error) {
      bindingClear = `ERROR:${error.message}`
    }
    let disable = null
    try {
      const response = await admin.post(`/v1/users/${user.userId}/disable`, {
        reason: `${prefix}停用 ${user.roleCode} 浏览器矩阵账号`,
      }, {
        idempotencyKey: newKey(`r32-disable-role-${user.roleCode.toLowerCase()}`),
        safety: { prefix },
      })
      disable = response.status
    } catch (error) {
      disable = `ERROR:${error.message}`
    }
    cleanup.push({ ...user, bindingClear, disable })
  }
  const ids = syntheticUsers.map(user => user.userId).filter(id => id > 0)
  const activeUsers = ids.length
    ? db.rows(`SELECT id,username,status FROM users WHERE id IN (${ids.join(',')}) AND status='ACTIVE'`)
    : []
  const activeSessions = ids.length
    ? Number(db.scalar(
      `SELECT COUNT(*) FROM sessions WHERE user_id IN (${ids.join(',')}) AND revoked_at IS NULL AND absolute_expires_at > UTC_TIMESTAMP()`,
    ) || 0)
    : 0
  return { accounts: cleanup, activeUsers, activeSessions }
}

async function main() {
  const loginResult = await login('demo.admin')
  if (loginResult.status !== 200 || !loginResult.session) {
    throw new Error(`Admin login failed with HTTP ${loginResult.status}`)
  }
  const admin = client(loginResult.session)
  try {
    writeProgress(false)
    for (const roleCode of roles) {
      if (existing[roleCode]) {
        results.push(await auditActor(existing[roleCode], roleCode))
      } else {
        const created = await createRoleAccount(admin, roleCode)
        results.push(await auditActor(created.username, roleCode))
      }
      writeProgress(false)
      process.stdout.write(`${roleCode} complete\n`)
    }
    writeProgress(true)
  } finally {
    const cleanup = await cleanupSynthetic(admin)
    const final = JSON.parse(fs.readFileSync(outFile, 'utf8'))
    final.complete = true
    final.cleanup = cleanup
    fs.writeFileSync(outFile, `${JSON.stringify(final, null, 2)}\n`)
    await admin.logout().catch(() => {})
  }
  const final = JSON.parse(fs.readFileSync(outFile, 'utf8'))
  process.stdout.write(`${JSON.stringify({ counts: final.counts, cleanup: final.cleanup })}\n`)
  if ((final.counts.FAIL || 0) > 0 || final.cleanup.activeUsers.length > 0 || final.cleanup.activeSessions > 0) {
    process.exitCode = 1
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
