import fs from 'node:fs'
import { loadSession, client, newKey } from '../../../../../.scratch/e17-session-helper.mjs'
const pay = client(loadSession('demo.payroll'))
const r = await pay.post('/v1/overtime/records/1/settlements', { method: 'PAY', reason: 'BUG-0166 最小复现加班结算测试' }, { idempotencyKey: newKey('bug166-repro') })
fs.writeFileSync('docs/testing/evidence/2026-12-18-e17f5a24-live/BUG-0166/payroll-response.json', JSON.stringify({ status: r.status, code: r.body?.code, body: r.body }, null, 2))
console.log(r.status, r.body?.code)
