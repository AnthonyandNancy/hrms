const fs = require('node:fs')
const path = require('node:path')
const mcpSession = require('./tools/mcp-session.cjs')
const { McpSession, base } = mcpSession

async function main() {
  const credential = process.env.ADMIN_PASSWORD || mcpSession.composeEnv().DEMO_SEED_PASSWORD
  const session = new McpSession('R32-bug0225-screenshot')
  let result
  try {
    await session.connect()
    const login = await session.login('demo.admin', credential)
    if (login.status !== 200) throw new Error(`Admin login failed: ${login.status}`)
    await session.navigate(`${base}/hr/employees`)
    result = await session.run(async (page) => {
      await page.locator('#main-content').waitFor({ state: 'visible', timeout: 15000 })
      await page.getByTestId('employee-create').click()
      const dialog = page.getByRole('dialog', { name: '新建员工' })
      await dialog.waitFor({ state: 'visible', timeout: 12000 })
      await dialog.getByRole('button', { name: '保存' }).click()
      await page.waitForTimeout(500)
      const errors = await dialog.locator('.el-form-item__error, .business-field__error')
        .evaluateAll(nodes => {
          const root = nodes[0]?.closest('[role="dialog"]')
          if (!root) return []
          const controls = [...root.querySelectorAll('input,textarea,.el-select__wrapper')]
          const labeled = [...root.querySelectorAll(
            'label,.el-form-item__label,.business-field__help,.el-checkbox__label,.el-button',
          )]
          return nodes.map(node => {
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
              collisions: controls.flatMap(control => {
                if (owner?.contains(control)) return []
                const controlRect = control.getBoundingClientRect()
                const horizontal = Math.min(rect.right, controlRect.right) - Math.max(rect.left, controlRect.left)
                const vertical = Math.min(rect.bottom, controlRect.bottom) - Math.max(rect.top, controlRect.top)
                return horizontal > 1 && vertical > 1 ? ['collision'] : []
              }),
              overlapDetails: [...controls, ...labeled].flatMap(element => {
                if (element === node || owner?.contains(element) === false || element.contains(node)) return []
                const other = element.getBoundingClientRect()
                const horizontal = Math.min(rect.right, other.right) - Math.max(rect.left, other.left)
                const vertical = Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top)
                return horizontal > 1 && vertical > 1
                  ? [{
                      class: typeof element.className === 'string' ? element.className : '',
                      text: element.textContent?.trim().slice(0, 80) || '',
                      overlapPx: { horizontal: Math.round(horizontal), vertical: Math.round(vertical) },
                    }]
                  : []
              }),
            }
          })
        })
      return {
        dialogOpen: await dialog.isVisible(),
        errorNodes: errors.length,
        insideOwner: errors.filter(error => error.insideOwner).length,
        collisionPairs: errors.reduce((sum, error) => sum + error.collisions.length, 0),
        labelledOverlaps: errors.reduce((sum, error) => sum + error.overlapDetails.length, 0),
        errors,
      }
    })
    await session.call('browser_take_screenshot', {
      filename: 'docs/testing/evidence/R32_20261228_d4803aa2/mcp/bug0225-r32.png',
      type: 'png',
      fullPage: false,
      scale: 'css',
    })
    await session.call('browser_snapshot', {
      filename: 'docs/testing/evidence/R32_20261228_d4803aa2/mcp/bug0225-r32.snapshot.txt',
    })
  } finally {
    await session.close().catch(() => {})
  }
  const output = {
    generatedAt: new Date().toISOString(),
    run: 'R32_20261228_d4803aa2',
    cleanup: session.cleanup || null,
    ...result,
  }
  fs.writeFileSync(path.join(__dirname, 'mcp-bug0225-recheck.json'), `${JSON.stringify(output, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify(output)}\n`)
  if (!result.dialogOpen || result.errorNodes !== 5 || result.insideOwner !== 5 || result.collisionPairs !== 0) {
    process.exitCode = 1
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
