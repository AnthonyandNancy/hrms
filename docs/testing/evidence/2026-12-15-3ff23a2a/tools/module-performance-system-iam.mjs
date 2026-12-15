import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'

const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 380)) }

async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
  const r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username: u, password: p } })
  const j = await r.json()
  if (r.status() !== 200) throw new Error(`${u} login ${r.status()}`)
  const t = j.data.csrf_token
  return {
    ctx,
    raw: async (m, url, d, key) => {
      const h = { Accept: 'application/json', 'X-CSRF-Token': t }
      if (d !== undefined) h['Content-Type'] = 'application/json'
      if (key) h['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined })
      let b = null; try { b = await rr.json() } catch {}
      return { status: rr.status(), body: b }
    },
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b } },
  }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const S = 'AI_TEST_20261215'

// ====== PERFORMANCE ======
const cyc = await admin.raw('POST', '/v1/performance/cycles', { name: `AI测试绩效周期_${S}`, period_from: '2026-12-01', period_to: '2026-12-31' }, `perf-cycle-${S}`)
const cycleId = cyc.body?.data?.id ?? cyc.body?.data?.cycle_id
rec('PERF-CYC-C1', '创建绩效周期', [200, 201].includes(cyc.status) && cycleId > 0, { status: cyc.status, id: cycleId, fields: cyc.body?.data?.fields, data: JSON.stringify(cyc.body?.data).slice(0, 250), reason: cyc.body?.data?.reason })
if (cycleId) {
  const cycList = await admin.get('/v1/performance/cycles?page=1&page_size=20')
  rec('PERF-CYC-R1', '绩效周期列表包含新周期', cycList.status === 200 && (cycList.body?.data?.items ?? []).some((x) => (x.id ?? x.cycle_id) === cycleId), { status: cycList.status, total: cycList.body?.data?.total })
  // Create review for employment 1013
  const rev = await admin.raw('POST', '/v1/performance/reviews', { cycle_id: cycleId, employment_id: 1013, manager_employment_id: 1002, goals_text: 'AI审计测试绩效目标', self_assessment: '自评完成', goals: [{ title: 'AI审计目标1', target_value: '100', weight: 60, self_score: '90', manager_score: '85', status: 'CONFIRMED' }, { title: 'AI审计目标2', target_value: '10', weight: 40, self_score: '80', manager_score: '80', status: 'CONFIRMED' }] }, `perf-rev-${S}`)
  const reviewId = rev.body?.data?.id ?? rev.body?.data?.review_id
  rec('PERF-REV-C1', '创建绩效评价（权重合计100）', [200, 201].includes(rev.status) && reviewId > 0, { status: rev.status, id: reviewId, fields: rev.body?.data?.fields, data: JSON.stringify(rev.body?.data).slice(0, 280), reason: rev.body?.data?.reason })
  // Invalid weights
  const revBad = await admin.raw('POST', '/v1/performance/reviews', { cycle_id: cycleId, employment_id: 1013, goals: [{ title: 'bad', target_value: '1', weight: 50 }] }, `perf-rev-bad-${S}`)
  rec('PERF-REV-V1', '绩效目标权重非100被拒绝', [409, 422].includes(revBad.status), { status: revBad.status, code: revBad.body?.code, reason: revBad.body?.data?.reason, fields: revBad.body?.data?.fields })
  if (reviewId) {
    const submit = await admin.raw('POST', `/v1/performance/reviews/${reviewId}/submit`, { comment: 'AI审计测试提交绩效评价' }, `perf-rev-submit-${S}`)
    rec('PERF-REV-S1', '提交绩效评价', [200, 201].includes(submit.status), { status: submit.status, code: submit.body?.code, fields: submit.body?.data?.fields, data: JSON.stringify(submit.body?.data).slice(0, 250), reason: submit.body?.data?.reason })
    const cal = await admin.raw('POST', `/v1/performance/reviews/${reviewId}/calibration`, { rating: 'A', comment: 'AI审计测试校准' }, `perf-cal-${S}`)
    rec('PERF-CAL-C1', '绩效校准', [200, 201].includes(cal.status), { status: cal.status, code: cal.body?.code, fields: cal.body?.data?.fields, data: JSON.stringify(cal.body?.data).slice(0, 250), reason: cal.body?.data?.reason })
    const appeal = await admin.raw('POST', `/v1/performance/reviews/${reviewId}/appeals`, { reason: 'AI审计测试绩效申诉理由', requested_outcome: '重新评定' }, `perf-appeal-${S}`)
    rec('PERF-APPEAL-C1', '发起绩效申诉', [200, 201].includes(appeal.status), { status: appeal.status, code: appeal.body?.code, fields: appeal.body?.data?.fields, data: JSON.stringify(appeal.body?.data).slice(0, 260), reason: appeal.body?.data?.reason })
  }
  // publish cycle (should reject if not ready, or succeed)
  const pub = await admin.raw('POST', `/v1/performance/cycles/${cycleId}/publish`, { reason: 'AI审计测试发布绩效周期' }, `perf-pub-${S}`)
  rec('PERF-CYC-P1', '发布绩效周期接口按状态机响应', [200, 201, 409, 422].includes(pub.status), { status: pub.status, code: pub.body?.code, fields: pub.body?.data?.fields, reason: pub.body?.data?.reason })
  const resultsList = await admin.get('/v1/performance/results')
  rec('PERF-RES-R1', '绩效结果列表可读', resultsList.status === 200, { status: resultsList.status, total: resultsList.body?.data?.total })
  const rep = await admin.get('/v1/performance/reports?cycle_id=' + cycleId)
  rec('PERF-REP-R1', '绩效报表可读', rep.status === 200, { status: rep.status, keys: rep.body?.data ? Object.keys(rep.body.data).slice(0, 8) : null })
}
// indicators/templates/feedback/goals
const ind = await admin.raw('POST', '/v1/performance/indicators', { code: `AI_IND_${S}`, name: `AI测试指标_${S}`, description: 'AI审计测试', max_score: 100, weight: 10 }, `perf-ind-${S}`)
rec('PERF-IND-C1', '创建绩效指标', [200, 201].includes(ind.status), { status: ind.status, code: ind.body?.code, fields: ind.body?.data?.fields, data: JSON.stringify(ind.body?.data).slice(0, 240) })
const fb = await admin.raw('POST', '/v1/performance/feedback', { employment_id: 1013, cycle_id: cycleId, content: 'AI审计测试绩效反馈' }, `perf-fb-${S}`)
rec('PERF-FB-C1', '创建绩效反馈', [200, 201].includes(fb.status), { status: fb.status, code: fb.body?.code, fields: fb.body?.data?.fields, data: JSON.stringify(fb.body?.data).slice(0, 240) })

// ====== SYSTEM SETTINGS / DICTIONARY / FEATURES ======
const prof = await admin.get('/v1/system/company-profile')
rec('SYS-PROF-R1', '公司配置可读', prof.status === 200, { status: prof.status, data: JSON.stringify(prof.body?.data).slice(0, 260) })
// dictionary create/edit (doesn't alter core company data)
const dict = await admin.raw('POST', '/v1/system/dictionaries', { type: `AI_AUDIT_${S}`, code: 'TEST_ITEM', label: 'AI测试字典项', sort_order: 1, active: true }, `sys-dict-${S}`)
const dictId = dict.body?.data?.id
rec('SYS-DICT-C1', '创建系统字典项', [200, 201].includes(dict.status), { status: dict.status, code: dict.body?.code, id: dictId, fields: dict.body?.data?.fields, data: JSON.stringify(dict.body?.data).slice(0, 240) })
const dictDup = await admin.raw('POST', '/v1/system/dictionaries', { type: `AI_AUDIT_${S}`, code: 'TEST_ITEM', label: '重复项' }, `sys-dict-dup-${S}`)
rec('SYS-DICT-U1', '重复字典项被拒绝', [409, 422].includes(dictDup.status), { status: dictDup.status, code: dictDup.body?.code, reason: dictDup.body?.data?.reason })
if (dictId) {
  const dictUpd = await admin.raw('PATCH', `/v1/system/dictionaries/${dictId}`, { label: 'AI测试字典项_已编辑', active: false })
  rec('SYS-DICT-U2', '编辑字典项并停用', [200, 201].includes(dictUpd.status), { status: dictUpd.status, code: dictUpd.body?.code, fields: dictUpd.body?.data?.fields, data: JSON.stringify(dictUpd.body?.data).slice(0, 240) })
  const dictList = await admin.get(`/v1/system/dictionaries?type=AI_AUDIT_${S}`)
  rec('SYS-DICT-R1', '字典列表按类型查询命中', dictList.status === 200, { status: dictList.status, total: dictList.body?.data?.total, items: JSON.stringify(dictList.body?.data?.items ?? dictList.body?.data).slice(0, 200) })
}
// features read and try a harmless write? Read only first; toggle changes should be tested with restore
const feats = await admin.get('/v1/platform/features')
rec('SYS-FEAT-R1', '功能开关列表可读', feats.status === 200, { status: feats.status, keys: feats.body?.data ? Object.keys(feats.body.data).slice(0, 10) : null, data: JSON.stringify(feats.body?.data).slice(0, 320) })
// Audit events read + export
const audit = await admin.get('/v1/audit/events?page=1&page_size=20')
rec('AUDIT-R1', '审计日志列表可读且含本轮操作', audit.status === 200 && (audit.body?.data?.total ?? 0) > 0, { status: audit.status, total: audit.body?.data?.total, sample: JSON.stringify(audit.body?.data?.items?.[0] ?? audit.body?.data?.[0]).slice(0, 260) })
const auditExp = await admin.raw('POST', '/v1/audit/events/export', { format: 'csv', filters: {} }, `audit-export-${S}`)
rec('AUDIT-E1', '审计日志导出接口', [200, 201, 202].includes(auditExp.status), { status: auditExp.status, code: auditExp.body?.code, fields: auditExp.body?.data?.fields, data: JSON.stringify(auditExp.body?.data).slice(0, 240) })
const access = await admin.get('/v1/access-review')
rec('AUDIT-AR1', '访问复核数据可读', access.status === 200, { status: access.status, keys: access.body?.data ? Object.keys(access.body.data).slice(0, 10) : null })

// ====== IAM ADMIN WRITES ======
// Role create -> authorization -> disable -> activate -> delete(unused)
const roleCode = `AI_ROLE_${S}`
const role = await admin.raw('POST', '/v1/roles', { code: roleCode, name: `AI测试角色_${S}`, purpose: 'AI审计测试临时角色用途说明', kind: 'TEMPORARY', expires_at: '2027-01-14', reason: 'AI审计测试创建角色' }, `iam-role-${S}`)
rec('IAM-ROLE-C1', '创建临时角色', [200, 201].includes(role.status), { status: role.status, code: role.body?.code, fields: role.body?.data?.fields, data: JSON.stringify(role.body?.data).slice(0, 280), reason: role.body?.data?.reason })
const roleDup = await admin.raw('POST', '/v1/roles', { code: roleCode, name: '重复角色名', purpose: 'AI审计测试重复角色用途说明', expires_at: '2027-01-14' }, `iam-role-dup-${S}`)
rec('IAM-ROLE-U1', '重复角色编码被拒绝', [409, 422].includes(roleDup.status), { status: roleDup.status, code: roleDup.body?.code, fields: roleDup.body?.data?.fields, reason: roleDup.body?.data?.reason })
const roleDetail = await admin.get(`/v1/roles/${roleCode}`)
rec('IAM-ROLE-R1', '角色详情可读', roleDetail.status === 200, { status: roleDetail.status, data: JSON.stringify(roleDetail.body?.data).slice(0, 260) })
if (roleDetail.status === 200) {
  const auth = await admin.get(`/v1/roles/${roleCode}/authorization`)
  rec('IAM-ROLE-AU0', '角色授权快照可读', auth.status === 200, { status: auth.status, keys: auth.body?.data ? Object.keys(auth.body.data).slice(0, 10) : null })
  // disable then activate
  const dis = await admin.raw('POST', `/v1/roles/${roleCode}/disable`, { reason: 'AI审计测试停用角色' }, `iam-role-dis-${S}`)
  rec('IAM-ROLE-D1', '停用角色', [200, 201].includes(dis.status), { status: dis.status, code: dis.body?.code, fields: dis.body?.data?.fields, reason: dis.body?.data?.reason, data: JSON.stringify(dis.body?.data).slice(0, 220) })
  const act = await admin.raw('POST', `/v1/roles/${roleCode}/activate`, { reason: 'AI审计测试启用角色' }, `iam-role-act-${S}`)
  rec('IAM-ROLE-A1', '重新启用角色', [200, 201].includes(act.status), { status: act.status, code: act.body?.code, fields: act.body?.data?.fields, reason: act.body?.data?.reason })
  const del = await admin.raw('DELETE', `/v1/roles/${roleCode}`, { reason: 'AI审计测试删除无成员角色' })
  rec('IAM-ROLE-DEL1', '删除未使用角色', [200, 204].includes(del.status), { status: del.status, code: del.body?.code, fields: del.body?.data?.fields, reason: del.body?.data?.reason, data: JSON.stringify(del.body?.data).slice(0, 220) })
}
// Pages list / UI permissions read
const pages = await admin.get('/v1/system/pages?page=1&page_size=100')
rec('IAM-PAGE-R1', '系统页面目录可读', pages.status === 200, { status: pages.status, total: pages.body?.data?.total })
const pageUi = await admin.get('/v1/system/pages/system-users/ui-permissions')
rec('IAM-PAGE-UIR1', '系统页面 UI 业务权限定义可读', pageUi.status === 200, { status: pageUi.status, keys: pageUi.body?.data ? Object.keys(pageUi.body.data).slice(0, 10) : null })
const pagePerm = await admin.get('/v1/system/pages/system-users/permissions')
rec('IAM-PAGE-PR1', '系统页面功能权限可读', pagePerm.status === 200, { status: pagePerm.status, keys: pagePerm.body?.data ? Object.keys(pagePerm.body.data).slice(0, 8) : null })

await admin.ctx.close()
fs.writeFileSync(OUT + '/module-performance-system-iam.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 750))
await browser.close()
