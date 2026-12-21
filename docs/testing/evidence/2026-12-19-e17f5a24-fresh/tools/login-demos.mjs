import { loginRaw, saveSession, DEMO_PW, SESSION_DIR } from './fresh-helper.mjs'
const accounts = ['demo.admin', 'demo.hr', 'demo.manager', 'demo.employee', 'demo.payroll', 'demo.payroll.approver', 'demo.payroll.publisher']
const out = {}
for (let i = 0; i < accounts.length; i++) {
  const username = accounts[i]
  const r = await loginRaw(username, DEMO_PW)
  out[username] = { status: r.status, code: r.body?.code, reason: r.body?.data?.reason, hasCsrf: !!r.csrf, hasCookie: !!r.cookie }
  if (r.status === 200) saveSession(username, { username, cookie: r.cookie, csrf: r.csrf })
  console.log(username, r.status, r.body?.code, r.body?.data?.reason || '')
  if (i < accounts.length - 1) await new Promise((res) => setTimeout(res, 12500))
}
console.log(JSON.stringify(out))
