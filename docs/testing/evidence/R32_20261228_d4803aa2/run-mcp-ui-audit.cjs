const fs = require('node:fs')
const path = require('node:path')
const { McpSession, composeEnv, base } = require('./tools/mcp-session.cjs')
const { select } = require('./tools/runtime-baseline.cjs')

const evidence = __dirname
const mcpDir = path.join(evidence, 'mcp')
const inventory = require('./inventory.json')

function firstId(sql) {
  const row = select(sql)[0]
  return row ? Number(Object.values(row)[0]) : null
}

function fixtures() {
  return {
    employment: firstId("SELECT id FROM employments WHERE archived_at IS NULL ORDER BY id LIMIT 1"),
    case: firstId('SELECT id FROM cases ORDER BY id LIMIT 1'),
    contract: firstId('SELECT id FROM employment_contracts WHERE deleted_at IS NULL ORDER BY id LIMIT 1'),
    payrollRun: firstId('SELECT id FROM payroll_runs ORDER BY id LIMIT 1'),
    performanceCycle: firstId('SELECT id FROM performance_cycles ORDER BY id LIMIT 1'),
    candidate: firstId('SELECT id FROM candidates ORDER BY id LIMIT 1'),
    workflowCase: firstId('SELECT id FROM cases ORDER BY id LIMIT 1'),
  }
}

function concretePath(page, ids) {
  const idByPage = {
    'employee-detail': ids.employment,
    'hr-movements-by-id': ids.case,
    'hr-contracts-by-id': ids.contract,
    'payroll-run-detail': ids.payrollRun,
    'performance-cycle-detail': ids.performanceCycle,
    'recruitment-candidates-by-id': ids.candidate,
    'workflow-case-detail': ids.workflowCase,
  }
  const value = idByPage[page.name]
  return page.path.includes(':id') && value ? page.path.replace(':id', String(value)) : page.path
}

async function auditPage(session, page, apiPath) {
  const url = new URL(apiPath, base).href
  return session.run(async (browserPage, args) => {
    const consoleErrors = []
    const pageErrors = []
    const apiFailures = []
    const onConsole = (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    }
    const onPageError = (error) => pageErrors.push(String(error?.message ?? error))
    const onResponse = (response) => {
      const request = response.request()
      const target = new URL(response.url())
      if (target.origin === args.origin && target.pathname.startsWith('/v1/') && response.status() >= 400) {
        apiFailures.push({ method: request.method(), path: target.pathname, status: response.status() })
      }
    }
    browserPage.on('console', onConsole)
    browserPage.on('pageerror', onPageError)
    browserPage.on('response', onResponse)
    let navigationStatus = null
    let navigationError = null
    try {
      const response = await browserPage.goto(args.url, { waitUntil: 'domcontentloaded', timeout: 25000 })
      navigationStatus = response ? response.status() : null
      await browserPage.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
      await browserPage.locator('#main-content').waitFor({ state: 'visible', timeout: 12000 }).catch(() => {})
      await browserPage.waitForTimeout(250)
    } catch (error) {
      navigationError = String(error?.message ?? error).split('\n')[0]
    }
    const result = {
      requestedPath: new URL(args.url).pathname,
      finalPath: new URL(browserPage.url()).pathname,
      navigationStatus,
      navigationError,
      title: await browserPage.title().catch(() => ''),
      heading: await browserPage.locator('h1').first().innerText().catch(() => ''),
      mainTextLength: (await browserPage.locator('#main-content').innerText().catch(() => '')).length,
      visibleLoadingMasks: await browserPage.locator('.el-loading-mask:visible').count().catch(() => 0),
      consoleErrors: consoleErrors.slice(0, 20),
      pageErrors: pageErrors.slice(0, 20),
      apiFailures: apiFailures.slice(0, 20),
    }
    browserPage.off('console', onConsole)
    browserPage.off('pageerror', onPageError)
    browserPage.off('response', onResponse)
    return result
  }, { url, origin: base })
}

async function validationGeometry(session) {
  return session.run(async (page, args) => {
    await page.goto(`${args.base}/hr/employees`, { waitUntil: 'domcontentloaded', timeout: 25000 })
    await page.locator('#main-content').waitFor({ state: 'visible', timeout: 15000 })
    await page.getByTestId('employee-create').click()
    const dialog = page.getByRole('dialog', { name: '新建员工' })
    await dialog.waitFor({ state: 'visible', timeout: 12000 })
    const requests = []
    const listener = (request) => {
      if (request.method() !== 'GET' && new URL(request.url()).pathname.startsWith('/v1/')) {
        requests.push({ method: request.method(), path: new URL(request.url()).pathname })
      }
    }
    page.on('request', listener)
    await dialog.getByRole('button', { name: '保存' }).click()
    await page.waitForTimeout(500)
    page.off('request', listener)
    const errors = await dialog
      .locator('.el-form-item__error, .business-field__error')
      .evaluateAll(nodes => {
        const root = nodes[0]?.closest('[role="dialog"]')
        if (!root) return []
        const controls = [...root.querySelectorAll('input,textarea,.el-select__wrapper')]
        const items = [...root.querySelectorAll('.el-form-item')]
        return nodes.map((node) => {
          const rect = node.getBoundingClientRect()
          const owner = node.closest('.el-form-item, .business-field')
          const ownerRect = owner?.getBoundingClientRect()
          return {
            text: node.textContent?.trim() || '',
            ownerLabel: owner?.querySelector('.el-form-item__label, .business-field__label')?.textContent?.trim() || null,
            insideOwner: ownerRect
              ? rect.left >= ownerRect.left - 1 && rect.right <= ownerRect.right + 1
                && rect.top >= ownerRect.top - 1 && rect.bottom <= ownerRect.bottom + 1
              : false,
            collisions: controls.flatMap((control) => {
              if (owner?.contains(control)) return []
              const item = control.closest('.el-form-item')
              const controlRect = control.getBoundingClientRect()
              const horizontal = Math.min(rect.right, controlRect.right) - Math.max(rect.left, controlRect.left)
              const vertical = Math.min(rect.bottom, controlRect.bottom) - Math.max(rect.top, controlRect.top)
              return horizontal > 1 && vertical > 1
                ? [{
                    label: item?.querySelector('.el-form-item__label')?.textContent?.trim() || null,
                    overlapPx: { horizontal: Math.round(horizontal), vertical: Math.round(vertical) },
                  }]
                : []
            }),
          }
        })
      })
    const safeKeys = { '.el-form-item__error, .business-field__error': errors.length }
    safeKeys.errorNodes = errors.length
    safeKeys.insideOwner = errors.filter(error => error.insideOwner).length
    safeKeys.collisionPairs = errors.reduce((sum, error) => sum + error.collisions.length, 0)
    safeKeys.nonGetRequests = requests
    safeKeys.errors = errors
    await dialog.getByRole('button', { name: '取消' }).click().catch(() => {})
    return safeKeys
  }, { base })
}

async function historyBehavior(session) {
  return session.run(async (page, args) => {
    await page.goto(`${args.base}/hr/employees`, { waitUntil: 'domcontentloaded', timeout: 25000 })
    await page.locator('#main-content').waitFor({ state: 'visible', timeout: 15000 })
    await page.goto(`${args.base}/hr/departments`, { waitUntil: 'domcontentloaded', timeout: 25000 })
    await page.locator('#main-content').waitFor({ state: 'visible', timeout: 15000 })
    await page.goBack({ waitUntil: 'domcontentloaded', timeout: 15000 })
    const backPath = new URL(page.url()).pathname
    await page.goForward({ waitUntil: 'domcontentloaded', timeout: 15000 })
    const forwardPath = new URL(page.url()).pathname
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 })
    const reloadPath = new URL(page.url()).pathname
    return { backPath, forwardPath, reloadPath }
  }, { base })
}

async function main() {
  fs.mkdirSync(mcpDir, { recursive: true })
  const credential = process.env.ADMIN_PASSWORD || composeEnv().DEMO_SEED_PASSWORD
  const ids = fixtures()
  const session = new McpSession('R32-ui-audit')
  const rows = []
  let cleanup = null
  let sessionState = null
  let geometry = null
  let history = null
  try {
    await session.connect()
    const login = await session.login('demo.admin', credential)
    if (login.status !== 200) throw new Error(`MCP login failed with HTTP ${login.status}`)
    sessionState = await session.readSession()
    for (const page of inventory.pages) {
      const apiPath = concretePath(page, ids)
      const result = await auditPage(session, page, apiPath)
      const detailFixtureMissing = page.path.includes(':id')
        && ids[{
          'employee-detail': 'employment',
          'hr-movements-by-id': 'case',
          'hr-contracts-by-id': 'contract',
          'payroll-run-detail': 'payrollRun',
          'performance-cycle-detail': 'performanceCycle',
          'recruitment-candidates-by-id': 'candidate',
          'workflow-case-detail': 'workflowCase',
        }[page.name]] === null
      const redirectAllowed = page.name === 'login'
        && ['/dashboard', '/workspace', '/account'].includes(result.finalPath)
      const dedicatedNotFound = page.name === 'not-found' && result.heading === '页面不存在'
      const pass = result.navigationStatus === 200
        && result.pageErrors.length === 0
        && result.visibleLoadingMasks === 0
        && (result.mainTextLength > 0 || dedicatedNotFound)
        && (result.finalPath === result.requestedPath || redirectAllowed || detailFixtureMissing)
        && result.apiFailures.every(failure => failure.status < 500)
      rows.push({
        page: page.name,
        requestedPath: apiPath,
        expectedCapability: page.capability,
        status: pass ? 'PASS' : (detailFixtureMissing ? 'BLOCKED' : 'FAIL'),
        reason: pass ? null : (detailFixtureMissing ? 'No positive database fixture exists for this detail page.' : 'Page load assertions failed.'),
        ...result,
      })
      process.stdout.write(`${pass ? 'PASS' : (detailFixtureMissing ? 'BLOCKED' : 'FAIL')} ${page.name} ${apiPath}\n`)
    }
    await session.navigate(`${base}/hr/employees`)
    geometry = await validationGeometry(session)
    await session.call('browser_take_screenshot', {
      filename: 'docs/testing/evidence/R32_20261228_d4803aa2/mcp/bug0225-r32.png',
      type: 'png',
      fullPage: false,
      scale: 'css',
    })
    history = await historyBehavior(session)
    await session.call('browser_console_messages', {
      level: 'error',
      all: true,
      filename: 'docs/testing/evidence/R32_20261228_d4803aa2/mcp/console-all.txt',
    })
    await session.call('browser_network_requests', {
      static: false,
      all: true,
      filename: 'docs/testing/evidence/R32_20261228_d4803aa2/mcp/network-all.txt',
    })
  } finally {
    try {
      await session.close()
    } catch {}
    cleanup = session.cleanup || null
  }

  const counts = rows.reduce((accumulator, row) => {
    accumulator[row.status] = (accumulator[row.status] || 0) + 1
    return accumulator
  }, {})
  const result = {
    generatedAt: new Date().toISOString(),
    run: 'R32_20261228_d4803aa2',
    commit: inventory.source.runtimeCommit,
    base,
    fixtures: ids,
    mcpTools: session.tools.length,
    session: sessionState,
    cleanup,
    history,
    validationGeometry: geometry,
    counts,
    rows,
  }
  fs.writeFileSync(path.join(evidence, 'mcp-ui-audit.json'), `${JSON.stringify(result, null, 2)}\n`)
  fs.writeFileSync(path.join(mcpDir, 'session-baseline.json'), `${JSON.stringify({
    generatedAt: result.generatedAt,
    commit: result.commit,
    mcpTools: session.tools.length,
    session: sessionState,
    cleanup,
  }, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify({ counts, mcpTools: session.tools.length, cleanup, geometry: {
    errorNodes: geometry?.errorNodes,
    insideOwner: geometry?.insideOwner,
    collisionPairs: geometry?.collisionPairs,
    nonGetRequests: geometry?.nonGetRequests,
  }, history })}\n`)
  if ((counts.FAIL || 0) > 0 || geometry?.insideOwner !== geometry?.errorNodes || (geometry?.collisionPairs || 0) > 0) {
    process.exitCode = 1
  }
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
