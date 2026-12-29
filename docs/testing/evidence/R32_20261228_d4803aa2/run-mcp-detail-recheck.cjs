const fs = require('node:fs')
const path = require('node:path')
const mcpSession = require('./tools/mcp-session.cjs')
const { McpSession, base } = mcpSession
const inventory = require('./inventory.json')

async function inspect(session, route) {
  return session.run(async (page, args) => {
    const consoleErrors = []
    const pageErrors = []
    const apiFailures = []
    const onConsole = message => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    }
    const onPageError = error => pageErrors.push(String(error?.message ?? error))
    const onResponse = response => {
      const target = new URL(response.url())
      if (target.origin === args.origin && target.pathname.startsWith('/v1/') && response.status() >= 400) {
        apiFailures.push({ method: response.request().method(), path: target.pathname, status: response.status() })
      }
    }
    page.on('console', onConsole)
    page.on('pageerror', onPageError)
    page.on('response', onResponse)
    let navigationStatus = null
    let navigationError = null
    try {
      const response = await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: 25000 })
      navigationStatus = response?.status() ?? null
      await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
      await page.locator('#main-content').waitFor({ state: 'visible', timeout: 15000 })
      await page.waitForTimeout(250)
    } catch (error) {
      navigationError = String(error?.message ?? error).split('\n')[0]
    }
    const result = {
      route: args.route,
      requestedPath: args.path,
      finalPath: new URL(page.url()).pathname,
      navigationStatus,
      navigationError,
      title: await page.title().catch(() => ''),
      heading: await page.locator('#main-content h1').first().innerText().catch(() => ''),
      mainTextLength: (await page.locator('#main-content').innerText().catch(() => '')).length,
      visibleLoadingMasks: await page.locator('.el-loading-mask:visible').count().catch(() => 0),
      consoleErrors,
      pageErrors,
      apiFailures,
    }
    page.off('console', onConsole)
    page.off('pageerror', onPageError)
    page.off('response', onResponse)
    return result
  }, { url: new URL(route.path, base).href, path: route.path, origin: base, route: route.name })
}

async function main() {
  const credential = process.env.ADMIN_PASSWORD || mcpSession['composeEnv']().DEMO_SEED_PASSWORD
  const routes = inventory.pages.filter(page => ['payroll-run-detail', 'performance-cycle-detail'].includes(page.name))
    .map(page => ({
      ...page,
      path: page.name === 'payroll-run-detail' ? '/payroll/runs/1' : '/performance/cycles/1',
    }))
  const session = new McpSession('R32-detail-recheck')
  const rows = []
  let cleanup = null
  try {
    await session.connect()
    const login = await session.login('demo.admin', credential)
    if (login.status !== 200) throw new Error(`MCP login failed with HTTP ${login.status}`)
    for (const route of routes) {
      const row = await inspect(session, route)
      const pass = row.navigationStatus === 200
        && row.finalPath === row.requestedPath
        && row.mainTextLength > 0
        && row.visibleLoadingMasks === 0
        && row.consoleErrors.length === 0
        && row.pageErrors.length === 0
        && row.apiFailures.filter(failure => failure.status >= 500).length === 0
      rows.push({
        ...row,
        expectedCapability: route.capability,
        status: pass ? 'PASS' : 'FAIL',
        reason: pass ? 'Positive fixture page rendered cleanly through Playwright MCP.' : 'Detail page assertions failed.',
      })
      process.stdout.write(`${pass ? 'PASS' : 'FAIL'} ${route.name} ${route.path}\n`)
    }
  } finally {
    await session.close().catch(() => {})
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
    mcpTools: session.tools.length,
    cleanup,
    counts,
    rows,
  }
  fs.writeFileSync(path.join(__dirname, 'mcp-detail-recheck.json'), `${JSON.stringify(result, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify({ counts, cleanup })}\n`)
  if ((counts.FAIL || 0) > 0) process.exitCode = 1
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
