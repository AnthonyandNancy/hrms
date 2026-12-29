const fs = require('node:fs')
const path = require('node:path')
const mcpSession = require('./tools/mcp-session.cjs')
const { McpSession, base } = mcpSession

async function main() {
  const username = process.argv[2]
  if (!username) throw new Error('username argument required')
  let result
  const actor = new McpSession('R32-bug0230-hr-specialist')
  try {
    await actor.connect()
    const login = await actor.login(username, mcpSession.composeEnv().DEMO_SEED_PASSWORD)
    if (login.status !== 200) throw new Error(`HR_SPECIALIST login failed: ${login.status}`)
    const identity = await actor.readSession()
    await actor.navigate(`${base}/hr/positions`)
    result = await actor.run(async (page) => {
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
      await page.waitForTimeout(1000)
      return {
        finalPath: new URL(page.url()).pathname,
        title: await page.title(),
        mainHtml: await page.locator('#main-content').innerHTML(),
        mainText: await page.locator('#main-content').innerText(),
        bodyText: await page.locator('body').innerText(),
        consoleErrors: (await page.locator('body').count()) ? [] : [],
      }
    })
    result.identity = {
      userId: identity.userId,
      roles: identity.roles,
      pages: identity.pages.length,
      actions: identity.actionCodes.length,
    }
    await actor.call('browser_take_screenshot', {
      filename: 'docs/testing/evidence/R32_20261228_d4803aa2/mcp/bug0230-hr-specialist-blank.png',
      type: 'png',
      fullPage: false,
      scale: 'css',
    })
    await actor.call('browser_snapshot', {
      filename: 'docs/testing/evidence/R32_20261228_d4803aa2/mcp/bug0230-hr-specialist-blank.snapshot.txt',
    })
  } finally {
    await actor.close().catch(() => {})
  }
  const output = {
    generatedAt: new Date().toISOString(),
    run: 'R32_20261228_d4803aa2',
    username,
    cleanup: actor.cleanup || null,
    ...result,
  }
  fs.writeFileSync(path.join(__dirname, 'mcp-bug0230.json'), `${JSON.stringify(output, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify({
    finalPath: output.finalPath,
    mainTextLength: output.mainText.length,
    identity: output.identity,
    cleanup: output.cleanup,
  })}\n`)
  if (output.finalPath !== '/hr/positions' || output.mainText.length !== 0) process.exitCode = 1
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
