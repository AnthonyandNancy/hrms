const fs = require('node:fs')
const path = require('node:path')
const mcpSession = require('./tools/mcp-session.cjs')
const { McpSession, base } = mcpSession

function readComposeEnv() {
  const rootDir = path.resolve(__dirname, '../../../..')
  const text = fs.readFileSync(path.join(rootDir, 'deploy/compose/.env'), 'utf8')
  return Object.fromEntries(
    text
      .split(/\r?\n/)
      .filter(line => /^[A-Z0-9_]+=/.test(line))
      .map(line => {
        const index = line.indexOf('=')
        return [line.slice(0, index), line.slice(index + 1).trim().replace(/^['"]|['"]$/g, '')]
      }),
  )
}

async function main() {
  const credential = process.env.ADMIN_PASSWORD || readComposeEnv().DEMO_SEED_PASSWORD
  const session = new McpSession('R32-employee-layout-recheck')
  const bugDir = path.join(__dirname, 'BUG-0231')
  fs.mkdirSync(bugDir, { recursive: true })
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
      await page.waitForTimeout(600)
      return dialog.evaluate(root => {
        const round = value => Math.round(value * 10) / 10
        const rectOf = element => {
          const rect = element.getBoundingClientRect()
          return {
            top: round(rect.top),
            right: round(rect.right),
            bottom: round(rect.bottom),
            left: round(rect.left),
            width: round(rect.width),
            height: round(rect.height),
          }
        }
        const isVisible = element => {
          const style = getComputedStyle(element)
          const rect = element.getBoundingClientRect()
          return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
        }
        const describe = element => ({
          tag: element.tagName.toLowerCase(),
          className: typeof element.className === 'string' ? element.className : '',
          text: (element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120),
        })
        const form = root.querySelector('.business-form')
        const terms = [...root.querySelectorAll('fieldset.employee-drawer__group')]
          .find(fieldset => (fieldset.querySelector('legend')?.textContent || '').trim() === '雇佣条款')
        if (!form || !terms) return { error: 'employee form or terms fieldset not found' }

        const items = []
        const fields = [...terms.querySelectorAll(':scope > .business-field')].map((field, index) => {
          const style = getComputedStyle(field)
          const fieldRect = field.getBoundingClientRect()
          const label = field.querySelector('.el-form-item__label')
          const content = field.querySelector('.el-form-item__content')
          const addItem = (kind, element) => {
            if (!element || !isVisible(element)) return
            const rect = element.getBoundingClientRect()
            items.push({
              owner: index,
              ownerLabel: (label?.textContent || '').trim(),
              kind,
              ...describe(element),
              rect: rectOf(element),
              insideOwner: rect.left >= fieldRect.left - 1 && rect.right <= fieldRect.right + 1
                && rect.top >= fieldRect.top - 1 && rect.bottom <= fieldRect.bottom + 1,
            })
          }
          addItem('label', label)
          addItem('help', field.querySelector('.business-field__help'))
          addItem('error', field.querySelector('.el-form-item__error'))
          if (content) {
            for (const child of [...content.children]) {
              if (child.classList.contains('business-field__help') || child.classList.contains('el-form-item__error')) continue
              addItem('control', child)
            }
          }
          return {
            index,
            label: (label?.textContent || '').trim(),
            className: typeof field.className === 'string' ? field.className : '',
            rect: rectOf(field),
            gridColumnStart: style.gridColumnStart,
            gridColumnEnd: style.gridColumnEnd,
            gridColumn: style.gridColumn,
            rowStart: style.gridRowStart,
            rowEnd: style.gridRowEnd,
          }
        })

        const collisions = []
        for (let leftIndex = 0; leftIndex < items.length; leftIndex += 1) {
          for (let rightIndex = leftIndex + 1; rightIndex < items.length; rightIndex += 1) {
            const left = items[leftIndex]
            const right = items[rightIndex]
            if (left.owner === right.owner) continue
            const horizontal = Math.min(left.rect.right, right.rect.right) - Math.max(left.rect.left, right.rect.left)
            const vertical = Math.min(left.rect.bottom, right.rect.bottom) - Math.max(left.rect.top, right.rect.top)
            if (horizontal > 1 && vertical > 1 && horizontal * vertical > 4) {
              collisions.push({
                ownerLabels: [left.ownerLabel, right.ownerLabel],
                kinds: [left.kind, right.kind],
                texts: [left.text, right.text],
                overlapWidth: round(horizontal),
                overlapHeight: round(vertical),
                overlapArea: round(horizontal * vertical),
              })
            }
          }
        }
        const overflowing = items.filter(item => !item.insideOwner)
        const fieldsetStyle = getComputedStyle(terms)
        return {
          containerWidth: round(form.getBoundingClientRect().width),
          containerType: getComputedStyle(form).containerType,
          termsFieldset: {
            rect: rectOf(terms),
            gridTemplateColumns: fieldsetStyle.gridTemplateColumns,
            columnGap: fieldsetStyle.columnGap,
            rowGap: fieldsetStyle.rowGap,
          },
          fields,
          items,
          overflowing,
          collisions,
          summary: {
            fields: fields.length,
            items: items.length,
            collisions: collisions.length,
            overflowingItems: overflowing.length,
            spanTwoCount: fields.filter(field => field.className.includes('business-field--span-2')).length,
            spanTwoRenderedAsOneColumn: fields.filter(field =>
              field.className.includes('business-field--span-2') && field.gridColumnEnd === 'span 1',
            ).length,
          },
        }
      })
    })
    await session.call('browser_take_screenshot', {
      filename: 'docs/testing/evidence/R32_20261228_d4803aa2/BUG-0231/screenshot.png',
      type: 'png',
      fullPage: false,
      scale: 'css',
    })
    await session.call('browser_snapshot', {
      filename: 'docs/testing/evidence/R32_20261228_d4803aa2/BUG-0231/snapshot.txt',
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
  fs.writeFileSync(path.join(bugDir, 'layout-geometry.json'), `${JSON.stringify(output, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify({ summary: output.summary, cleanup: output.cleanup })}\n`)
  if (!output.summary) process.exitCode = 1
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
