const fs = require('node:fs')
const path = require('node:path')
const mcpSession = require('./tools/mcp-session.cjs')
const { McpSession, base } = mcpSession
const { select } = require('./tools/runtime-baseline.cjs')

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'laptop-1440', width: 1440, height: 960 },
  { name: 'narrow-640', width: 640, height: 900 },
]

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

function employeeCounts() {
  const persons = select('SELECT COUNT(*) AS n FROM persons')[0]
  const employments = select('SELECT COUNT(*) AS n FROM employments')[0]
  return {
    persons: persons ? Number(Object.values(persons)[0]) : null,
    employments: employments ? Number(Object.values(employments)[0]) : null,
  }
}

async function main() {
  const credential = process.env.ADMIN_PASSWORD || readComposeEnv().DEMO_SEED_PASSWORD
  const bugDir = path.join(__dirname, 'BUG-0231')
  fs.mkdirSync(bugDir, { recursive: true })
  const countsBefore = employeeCounts()
  const session = new McpSession('R34-bug0231-multiviewport')
  const results = []
  try {
    await session.connect()
    const login = await session.login('demo.admin', credential)
    if (login.status !== 200) throw new Error(`Admin login failed: ${login.status}`)
    for (const viewport of viewports) {
      const result = await session.run(async (page, args) => {
        const consoleErrors = []
        const pageErrors = []
        const requests = []
        const responses = []
        const onConsole = message => {
          if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 300))
        }
        const onPageError = error => pageErrors.push(String(error?.message ?? error).slice(0, 300))
        const onRequest = request => {
          try {
            const target = new URL(request.url())
            if (target.origin === args.origin && target.pathname.startsWith('/v1/')) {
              requests.push({ method: request.method(), path: target.pathname })
            }
          } catch {}
        }
        const onResponse = response => {
          try {
            const target = new URL(response.url())
            if (target.origin === args.origin && target.pathname.startsWith('/v1/')) {
              responses.push({
                method: response.request().method(),
                path: target.pathname,
                status: response.status(),
              })
            }
          } catch {}
        }
        page.on('console', onConsole)
        page.on('pageerror', onPageError)
        page.on('request', onRequest)
        page.on('response', onResponse)
        try {
          await page.setViewportSize({ width: args.width, height: args.height })
          await page.goto(`${args.base}/hr/employees`, {
            waitUntil: 'domcontentloaded',
            timeout: 25000,
          })
          await page.locator('#main-content').waitFor({ state: 'visible', timeout: 15000 })
          await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
          await page.getByTestId('employee-create').click()
          const dialog = page.getByRole('dialog', { name: '新建员工' })
          await dialog.waitFor({ state: 'visible', timeout: 12000 })
          const nonGetBeforeSave = requests.filter(item => item.method !== 'GET').length
          await dialog.getByRole('button', { name: '保存' }).click()
          await page.waitForTimeout(600)
          const geometry = await dialog.evaluate(root => {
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
            const formGrid = root.querySelector('.business-form__grid')
            const groups = [...root.querySelectorAll('fieldset.employee-drawer__group')].map((fieldset, groupIndex) => {
              const legend = (fieldset.querySelector('legend')?.textContent || '').trim()
              const fieldsetStyle = getComputedStyle(fieldset)
              const fieldNodes = [...fieldset.querySelectorAll(':scope > .business-field')]
              const items = []
              const fields = fieldNodes.map((field, index) => {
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
              return {
                index: groupIndex,
                legend,
                rect: rectOf(fieldset),
                gridTemplateColumns: fieldsetStyle.gridTemplateColumns,
                columnGap: fieldsetStyle.columnGap,
                rowGap: fieldsetStyle.rowGap,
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
                    field.className.includes('business-field--span-2')
                    && (field.gridColumn === 'span 1' || field.gridColumnStart === 'span 1'),
                  ).length,
                },
              }
            })
            return {
              dialogOpen: true,
              form: form ? {
                rect: rectOf(form),
                width: round(form.getBoundingClientRect().width),
                containerType: getComputedStyle(form).containerType,
              } : null,
              formGrid: formGrid ? {
                gridTemplateColumns: getComputedStyle(formGrid).gridTemplateColumns,
              } : null,
              groups,
              summary: {
                fields: groups.reduce((sum, group) => sum + group.summary.fields, 0),
                items: groups.reduce((sum, group) => sum + group.summary.items, 0),
                collisions: groups.reduce((sum, group) => sum + group.summary.collisions, 0),
                overflowingItems: groups.reduce((sum, group) => sum + group.summary.overflowingItems, 0),
                spanTwoCount: groups.reduce((sum, group) => sum + group.summary.spanTwoCount, 0),
                spanTwoRenderedAsOneColumn: groups.reduce((sum, group) => sum + group.summary.spanTwoRenderedAsOneColumn, 0),
              },
            }
          })
          return {
            viewport: { name: args.name, width: args.width, height: args.height },
            dialogOpen: await dialog.isVisible(),
            buildSha: await page.getByTestId('build-sha').innerText().catch(() => ''),
            nonGetBeforeSave,
            nonGetRequests: requests.filter(item => item.method !== 'GET'),
            apiFailures: responses.filter(item => item.status >= 400),
            consoleErrors,
            pageErrors,
            ...geometry,
          }
        } finally {
          page.off('console', onConsole)
          page.off('pageerror', onPageError)
          page.off('request', onRequest)
          page.off('response', onResponse)
        }
      }, { ...viewport, base, origin: base })
      results.push(result)
      await session.call('browser_take_screenshot', {
        filename: `docs/testing/evidence/R34_20261229_02b09f7e_fresh/BUG-0231/screenshot-${viewport.name}.png`,
        type: 'png',
        fullPage: false,
        scale: 'css',
      })
      if (viewport.name === 'laptop-1440') {
        await session.call('browser_snapshot', {
          filename: 'docs/testing/evidence/R34_20261229_02b09f7e_fresh/BUG-0231/snapshot-1440.txt',
        })
      }
    }
  } finally {
    await session.close().catch(() => {})
  }
  const countsAfter = employeeCounts()
  const summary = {
    viewportsTested: results.length,
    viewportsWithCollision: results.filter(result => result.summary.collisions > 0).length,
    viewportsWithOverflow: results.filter(result => result.summary.overflowingItems > 0).length,
    maxCollisionPairs: Math.max(0, ...results.map(result => result.summary.collisions)),
    maxOverflowingItems: Math.max(0, ...results.map(result => result.summary.overflowingItems)),
    maxOverlapArea: Math.max(0, ...results.flatMap(result => result.groups.flatMap(group => group.collisions.map(item => item.overlapArea)))),
    nonGetRequests: results.reduce((sum, result) => sum + result.nonGetRequests.length, 0),
    consoleErrors: results.reduce((sum, result) => sum + result.consoleErrors.length, 0),
    pageErrors: results.reduce((sum, result) => sum + result.pageErrors.length, 0),
    countsBefore,
    countsAfter,
    countsUnchanged: JSON.stringify(countsBefore) === JSON.stringify(countsAfter),
  }
  const output = {
    generatedAt: new Date().toISOString(),
    run: 'R34_20261229_02b09f7e_fresh',
    base,
    commit: '02b09f7eb093b8a26670f8ef460eec6dfe8e4482',
    cleanup: session.cleanup || null,
    summary,
    viewports: results,
  }
  fs.writeFileSync(path.join(bugDir, 'multi-viewport-geometry.json'), `${JSON.stringify(output, null, 2)}\n`)
  process.stdout.write(`${JSON.stringify({ summary, cleanup: output.cleanup })}\n`)
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
