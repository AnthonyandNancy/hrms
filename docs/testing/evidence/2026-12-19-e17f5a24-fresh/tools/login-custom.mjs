import fs from 'node:fs'
import { loginRaw, saveSession, DEMO_PW } from './fresh-helper.mjs'
const state = JSON.parse(fs.readFileSync('docs/testing/evidence/2026-12-19-e17f5a24-fresh/batchB-state.json', 'utf8')).state
const entries = Object.entries(state.createdUsers)
const out = {}
for (let i = 0; i < entries.length; i++) {
  const [tag, u] = entries[i]
  let r = await loginRaw(u.uname, DEMO_PW)
  if (r.status === 429) {
    console.log(tag, '429, waiting 62s')
    await new Promise((res) => setTimeout(res, 62000))
    r = await loginRaw(u.uname, DEMO_PW)
  }
  out[tag] = { status: r.status, code: r.body?.code, reason: r.body?.data?.reason || null }
  if (r.status === 200) saveSession(`custom_${tag}`, { username: u.uname, uid: u.uid, cookie: r.cookie, csrf: r.csrf })
  console.log(tag, u.uname, r.status, r.body?.code, r.body?.data?.reason || '')
  if (i < entries.length - 1) await new Promise((res) => setTimeout(res, 13200))
}
fs.writeFileSync('docs/testing/evidence/2026-12-19-e17f5a24-fresh/custom-logins.json', JSON.stringify(out, null, 2))
console.log('DONE', JSON.stringify(out))
