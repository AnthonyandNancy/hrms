import pkg from '../2026-12-16-51264229-live/tools/imports.cjs'
const { chromium } = pkg
const BASE = 'http://localhost:5180'
const browser = await chromium.launch({ headless: true })
const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 900 } })
const page = await ctx.newPage()
const responses = []
page.on('response', (r) => { if (r.url().includes('/v1/')) responses.push({ status: r.status(), method: r.request().method(), url: r.url().replace(BASE, '') }) })
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE_ERR', m.text().slice(0, 260)) })
await page.goto(BASE + '/login', { waitUntil: 'networkidle' })
await page.getByRole('textbox', { name: '账号' }).fill('demo.admin')
await page.getByRole('textbox', { name: '密码' }).fill(process.env.ADMIN_PASSWORD)
await page.getByRole('button', { name: '登录' }).click()
await page.waitForTimeout(1200)
await page.goto(BASE + '/hr/employees/1', { waitUntil: 'networkidle' })
await page.waitForTimeout(2500)
console.log('URL', page.url())
console.log('SUMMARY_COUNT', await page.locator('[data-testid="employee-summary"]').count())
console.log('MAIN_TEXT', JSON.stringify((await page.locator('main').innerText()).slice(0, 700)))
console.log('MAIN_BUTTONS', JSON.stringify(await page.locator('main button').allInnerTexts()))
console.log('MOVE_OPEN', await page.locator('[data-testid="employee-move-open"]').count())
console.log('RESPONSES', JSON.stringify(responses.filter((x) => /me\/permissions|employees\/1|employees\?/.test(x.url)), null, 1))
await browser.close()
