import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
import path from 'node:path'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-d6987b25-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const TD = '2026-12-16'
const results = []
const rec = (id, bug, name, ok, detail) => { results.push({ id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 620)) }
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
const lr = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: 'demo.admin', password: process.env.ADMIN_PASSWORD } })
const lj = await lr.json(); const csrf = lj.data?.csrf_token
const call = async (method, url, data, key) => { const h = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (data !== undefined) h['Content-Type'] = 'application/json'; if (key) h['Idempotency-Key'] = key; const rr = await ctx.request.fetch(BASE + url, { method, headers: h, data: data !== undefined ? JSON.stringify(data) : undefined }); let b = null; try { b = await rr.json() } catch {}; return { status: rr.status(), body: b } }
const get = async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {}; return { status: rr.status(), body: b } }

// 1. Concurrent duplicate creates: Performance indicator, Performance template, Training plan
const indCode = `AI_CONC_IND_${stamp}`.toUpperCase()
const [i1, i2] = await Promise.all([
  call('POST', '/v1/performance/indicators', { code: indCode, name: 'AI并发指标A', description: '并发测试' }, `b18-ind-a-${stamp}`),
  call('POST', '/v1/performance/indicators', { code: indCode, name: 'AI并发指标B', description: '并发测试' }, `b18-ind-b-${stamp}`),
])
const statuses = [i1.status, i2.status].sort()
rec('CONC-INDICATOR-DUP', 'BUG-0156?', '并发创建同 code 绩效指标：期望 201+409，若出现 500 则为未捕获唯一冲突', statuses.includes(500) ? false : true, { statuses, bodies: [i1.body?.code ?? i1.body?.data?.reason ?? 'ok', i2.body?.code ?? i2.body?.data?.reason ?? 'ok'], values: [i1.status, i2.status] })
const planCode = `AI_CONC_PLAN_${stamp}`.toUpperCase()
const [p1, p2] = await Promise.all([
  call('POST', '/v1/training/plans', { code: planCode, title: 'AI并发培训计划A', year: 2026, budget_cents: 10000 }, `b18-plan-a-${stamp}`),
  call('POST', '/v1/training/plans', { code: planCode, title: 'AI并发培训计划B', year: 2026, budget_cents: 10000 }, `b18-plan-b-${stamp}`),
])
rec('CONC-TRAINING-PLAN', '', '并发创建同 code 培训计划：期望一成一 409/422，不出现 500', ![p1.status, p2.status].includes(500), { statuses: [p1.status, p2.status], reasons: [p1.body?.data?.reason ?? p1.body?.code, p2.body?.data?.reason ?? p2.body?.code] })
// template concurrent
const tCode = `AI_CONC_TPL_${stamp}`.toUpperCase()
const tplBody = { code: tCode, name: 'AI并发绩效模板', sections: [{ key: 's1', label: '评分', weight: 100 }] }
const [t1, t2] = await Promise.all([
  call('POST', '/v1/performance/templates', tplBody, `b18-tpl-a-${stamp}`),
  call('POST', '/v1/performance/templates', tplBody, `b18-tpl-b-${stamp}`),
])
rec('CONC-PERF-TEMPLATE', '', '并发创建同 code 绩效模板：不出现 500（期望 201+409/422）', ![t1.status, t2.status].includes(500), { statuses: [t1.status, t2.status], reasons: [t1.body?.data?.reason ?? t1.body?.code, t2.body?.data?.reason ?? t2.body?.code], bodies: [t1.body?.data?.fields, t2.body?.data?.fields] })

// 2. Feature flags disabled: time/recruitment/payroll/export endpoints still accessible (BUG-0097 residual)
const flags = await get('/v1/platform/features')
const items = flags.body?.data?.items ?? []
const flagMap = Object.fromEntries(items.map((x) => [x.flag, x.enabled]))
const attList = await get('/v1/time/attendance/records?from=2026-10-01&to=2026-10-31')
const recList = await get('/v1/recruitment/requisitions?page=1&page_size=5')
const payList = await get('/v1/payroll/runs?page=1&page_size=5')
const expList = await get('/v1/reporting/exports?page=1&page_size=5')
rec('FLAG-0097-TIME', 'BUG-0097', 'time_enabled=false 时 /v1/time/attendance/records 仍 200（历史缺陷残留）', flagMap.time_enabled === false && attList.status === 200, { enabled: flagMap.time_enabled, status: attList.status, total: attList.body?.data?.total })
rec('FLAG-0097-RECRUITMENT', 'BUG-0097', 'recruitment_enabled=false 时 /v1/recruitment/requisitions 仍 200（历史缺陷残留）', flagMap.recruitment_enabled === false && recList.status === 200, { enabled: flagMap.recruitment_enabled, status: recList.status, total: recList.body?.data?.total })
rec('FLAG-0097-PAYROLL', 'BUG-0097', 'payroll_enabled=false 时 /v1/payroll/runs 仍 200（历史缺陷残留）', flagMap.payroll_enabled === false && payList.status === 200, { enabled: flagMap.payroll_enabled, status: payList.status, total: payList.body?.data?.total })
rec('FLAG-0097-EXPORT', 'BUG-0097', 'export_enabled=false 时 /v1/reporting/exports 仍 200（历史缺陷残留）', flagMap.export_enabled === false && expList.status === 200, { enabled: flagMap.export_enabled, status: expList.status, total: expList.body?.data?.total })

const out = { generatedAt: new Date().toISOString(), commit: 'd6987b25', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch18-concurrency-featureflags.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
await ctx.close(); await browser.close()
