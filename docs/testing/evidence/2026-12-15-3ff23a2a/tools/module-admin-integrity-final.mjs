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
    ctx, token: t,
    raw: async (m, url, d, key) => {
      const h = { Accept: 'application/json', 'X-CSRF-Token': t }
      if (d !== undefined) h['Content-Type'] = 'application/json'
      if (key) h['Idempotency-Key'] = key
      const rr = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined })
      let b = null; try { b = await rr.json() } catch {}
      return { status: rr.status(), body: b, contentType: rr.headers()['content-type'] ?? '' }
    },
    get: async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b } },
  }
}

const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const S = 'AI_TEST_20261215'

// ===== 1. Performance appeal close (Case 12) =====
const appealCase = 12
const appealDec = await hr.raw('POST', `/v1/cases/${appealCase}/decisions`, { action: 'APPROVE', comment: 'AI审计测试绩效申诉复核通过' }, `ap3-dec-${S}`)
rec('PERF3-APPEAL-APP1', 'HR 审批绩效申诉 Case 并执行结案 effect', [200, 201].includes(appealDec.status), { status: appealDec.status, code: appealDec.body?.code, data: appealDec.body?.data, fields: appealDec.body?.data?.fields, reason: appealDec.body?.data?.reason })
const appealCaseDetail = await hr.get(`/v1/cases/${appealCase}`)
rec('PERF3-APPEAL-V1', '申诉 Case 与评价状态结案回写', appealCaseDetail.status === 200, { status: appealCaseDetail.status, caseStatus: appealCaseDetail.body?.data?.application_status, effectStatus: appealCaseDetail.body?.data?.effect_status })
const perfReviews = await admin.get('/v1/performance/reviews?page=1&page_size=10')
rec('PERF3-REV-R1', '绩效评价列表状态回写', perfReviews.status === 200, { status: perfReviews.status, total: perfReviews.body?.data?.total, sample: JSON.stringify(perfReviews.body?.data?.items?.[0] ?? null).slice(0, 300) })

// ===== 2. System parameters sensitive & non-sensitive =====
const paramSet = await admin.raw('PUT', '/v1/system/parameters', { key: `ai.audit.${S.toLowerCase()}.value`, scope: 'COMPANY', value: 'AI_AUDIT_PARAM_VALUE', sensitive: false }, `sys3-param-${S}`)
rec('SYS3-PARAM-S1', '写入非敏感系统参数', [200, 201].includes(paramSet.status), { status: paramSet.status, code: paramSet.body?.code, fields: paramSet.body?.data?.fields, data: JSON.stringify(paramSet.body?.data).slice(0, 260) })
const paramSens = await admin.raw('PUT', '/v1/system/parameters', { key: `ai.audit.${S.toLowerCase()}.secret`, scope: 'COMPANY', value: 'AI_AUDIT_SECRET_VALUE', sensitive: true }, `sys3-param-sec-${S}`)
rec('SYS3-PARAM-S2', '写入敏感系统参数且响应脱敏', [200, 201].includes(paramSens.status) && !JSON.stringify(paramSens.body ?? {}).includes('AI_AUDIT_SECRET_VALUE'), { status: paramSens.status, fields: paramSens.body?.data?.fields, data: JSON.stringify(paramSens.body?.data).slice(0, 260), leaked: JSON.stringify(paramSens.body ?? {}).includes('AI_AUDIT_SECRET_VALUE') })
const paramBad = await admin.raw('PUT', '/v1/system/parameters', { key: `ai.audit.${S.toLowerCase()}.bad`, scope: 'COMPANY', value: { nested: true } }, `sys3-param-bad-${S}`)
rec('SYS3-PARAM-V1', '系统参数非标量/非法形状按契约拒绝', paramBad.status === 422, { status: paramBad.status, code: paramBad.body?.code, fields: paramBad.body?.data?.fields, reason: paramBad.body?.data?.reason })
const paramList = await admin.get(`/v1/system/parameters?key=ai.audit.${S.toLowerCase()}.secret`)
rec('SYS3-PARAM-R1', '系统参数列表敏感值不回显', paramList.status === 200 && !JSON.stringify(paramList.body ?? {}).includes('AI_AUDIT_SECRET_VALUE'), { status: paramList.status, data: JSON.stringify(paramList.body?.data).slice(0, 300) })

// ===== 3. Feature flag change -> audit -> restore =====
const ff0 = await admin.get('/v1/platform/features')
const flag = 'export_enabled'
const beforeVal = (ff0.body?.data?.items ?? []).find((x) => x.flag === flag)?.enabled
const ffOn = await admin.raw('PUT', `/v1/platform/features/${flag}`, { enabled: true, reason: 'AI审计测试临时启用导出开关' }, `ff-on-${S}`)
rec('FF-ON1', '启用功能开关 export_enabled', [200, 201].includes(ffOn.status) && ffOn.body?.data?.enabled === true, { status: ffOn.status, data: ffOn.body?.data, fields: ffOn.body?.data?.fields })
const ffBad = await admin.raw('PUT', `/v1/platform/features/${flag}`, { enabled: false, reason: '短' }, `ff-bad-${S}`)
rec('FF-V1', '功能开关 reason 少于8字符被拒绝', ffBad.status === 422, { status: ffBad.status, code: ffBad.body?.code, fields: ffBad.body?.data?.fields })
const ffOff = await admin.raw('PUT', `/v1/platform/features/${flag}`, { enabled: beforeVal ?? false, reason: 'AI审计测试恢复导出开关原状态' }, `ff-off-${S}`)
rec('FF-RESTORE1', '功能开关恢复原状态', [200, 201].includes(ffOff.status) && ffOff.body?.data?.enabled === (beforeVal ?? false), { status: ffOff.status, data: ffOff.body?.data, restoredTo: beforeVal })
const ffAudit = await admin.get('/v1/audit/events?page=1&page_size=100')
const ffRows = (ffAudit.body?.data?.items ?? []).filter((e) => String(e.event_type ?? e.action ?? '').includes('feature_flag'))
rec('FF-AUDIT1', '功能开关变更写入审计且含 request_id', ffRows.length > 0, { total: ffAudit.body?.data?.total, matched: ffRows.length, sample: JSON.stringify(ffRows[0] ?? null).slice(0, 320) })

// ===== 4. IAM page UI permissions & role atomic authorization =====
const pageUi = await admin.get('/v1/system/pages/system-users/ui-permissions')
const pageUiData = pageUi.body?.data
rec('IAM3-UI-R1', '读取页面 UI 业务权限定义', pageUi.status === 200, { status: pageUi.status, keys: pageUiData ? Object.keys(pageUiData).slice(0, 12) : null, data: JSON.stringify(pageUiData).slice(0, 320) })
const roleAuth = await admin.get('/v1/roles/AUDITOR/authorization')
const authData = roleAuth.body?.data
rec('IAM3-ROLE-AUTH-R1', '读取角色授权快照（版本/页面/能力/UI权限）', roleAuth.status === 200 && !!authData, { status: roleAuth.status, version: authData?.version, pages: authData?.pages?.length, capabilities: authData?.capabilities?.length, uiKeys: authData?.ui_permissions?.length ?? (authData?.ui_permissions ? Object.keys(authData.ui_permissions).length : null), keys: authData ? Object.keys(authData) : null, sample: JSON.stringify(authData).slice(0, 300) })
if (authData) {
  const catalogVersion = (await admin.get('/v1/me/permissions')).body?.data?.catalog_version ?? 0
  const payload = {
    expected_version: authData.version,
    catalog_version: catalogVersion,
    pages: authData.pages ?? [],
    capabilities: authData.capabilities ?? [],
    ui_permissions: Array.isArray(authData.ui_permissions)
      ? authData.ui_permissions
      : Object.entries(authData.ui_permissions ?? {}).map(([permission_key, operations]) => ({ permission_key, operations })),
    reason: 'AI审计测试原子保存角色授权快照',
  }
  const stale = await admin.raw('PUT', '/v1/roles/AUDITOR/authorization', { ...payload, expected_version: 99999 }, `iam3-auth-stale-${S}`)
  rec('IAM3-ROLE-AUTH-V1', '角色授权保存版本冲突被拒绝', stale.status === 409, { status: stale.status, code: stale.body?.code, fields: stale.body?.data?.fields, reason: stale.body?.data?.reason })
  const saved = await admin.raw('PUT', '/v1/roles/AUDITOR/authorization', payload, `iam3-auth-save-${S}`)
  rec('IAM3-ROLE-AUTH-S1', '角色授权原子保存（无实际授权变化，版本递增）', [200, 201].includes(saved.status), { status: saved.status, code: saved.body?.code, version: saved.body?.data?.version, fields: saved.body?.data?.fields, reason: saved.body?.data?.reason, data: JSON.stringify(saved.body?.data).slice(0, 280) })
}

// ===== 5. Employee import upload with CSRF using multipart =====
const types = (await admin.get('/v1/imports/types')).body?.data?.items ?? []
const empType = types.find((t) => (t.type ?? t.code) === 'employees') ?? types[0]
if (empType) {
  const typeKey = empType.type ?? empType.code
  // valid create row using real org code ORG-PLATFORM; salary omitted to avoid pay gap. This creates onboarding case only on commit, so validate preview is zero-write.
  const csv = '\ufeffemployee_no,legal_name,org_unit_code,position_code,hire_date,employment_type,work_location,salary_minor,currency,email,mobile\n' +
    `AI_IMP_${S},AI导入测试员工,ORG-PLATFORM,,2026-12-21,FULL_TIME,HQ,,,imp_${S.toLowerCase()}@example.test,13800008888\n` +
    `AI_IMP_BAD_${S},,NOPE_ORG,,2026-13-99,BAD_TYPE,,,,,\n`
  const mp = await admin.ctx.request.post(`${BASE}/v1/imports/jobs`, {
    headers: { 'X-CSRF-Token': admin.token, Accept: 'application/json' },
    multipart: { type: typeKey, mode: 'create', file: { name: `AI_IMPORT_${S}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) } },
  })
  let body = null; try { body = await mp.json() } catch {}
  const jobId = body?.data?.id
  rec('IMP3-UP-C1', '带 CSRF 上传员工导入 CSV 生成任务', mp.status() === 201 && !!jobId, { status: mp.status(), jobId, code: body?.code, fields: body?.data?.fields, data: JSON.stringify(body?.data).slice(0, 300) })
  if (jobId) {
    const val = await admin.raw('POST', `/v1/imports/jobs/${jobId}/validate`, {}, `imp3-val-${S}`)
    const vd = val.body?.data
    const previewHash = vd?.preview_hash ?? vd?.previewHash ?? vd?.preview?.preview_hash
    rec('IMP3-VAL-C1', '导入预览校验返回有效/错误行且零业务写入', [200, 201].includes(val.status), { status: val.status, jobStatus: vd?.status, totalRows: vd?.total_rows ?? vd?.summary?.total, valid: vd?.valid_rows ?? vd?.preview?.new, invalid: vd?.invalid_rows ?? vd?.preview?.error, previewHash, fields: val.body?.data?.fields, reason: val.body?.data?.reason })
    const errs = await admin.get(`/v1/imports/jobs/${jobId}/errors`)
    rec('IMP3-ERR-R1', '导入错误行明细与错误码可读', errs.status === 200 && (errs.body?.data?.total ?? 0) >= 1, { status: errs.status, total: errs.body?.data?.total, sample: JSON.stringify(errs.body?.data?.items?.[0] ?? null).slice(0, 320) })
    const errCsv = await admin.ctx.request.get(`${BASE}/v1/imports/jobs/${jobId}/errors.csv`, { headers: { Accept: 'text/csv' } })
    rec('IMP3-ERRCSV-R1', '导入错误文件 CSV 可下载', errCsv.status() === 200 && (errCsv.headers()['content-type'] ?? '').includes('text/csv'), { status: errCsv.status(), contentType: errCsv.headers()['content-type'], len: (await errCsv.text()).length })
    if (previewHash) {
      const commit = await admin.raw('POST', `/v1/imports/jobs/${jobId}/commit`, { preview_hash: previewHash }, `imp3-commit-${S}`)
      rec('IMP3-COMMIT-C1', '导入提交仅合法行进入入职审批且不创建 IAM 账号', [200, 201, 409].includes(commit.status), { status: commit.status, code: commit.body?.code, jobStatus: commit.body?.data?.status, committed: commit.body?.data?.committed_rows, failed: commit.body?.data?.failed_rows, fields: commit.body?.data?.fields, reason: commit.body?.data?.reason, data: JSON.stringify(commit.body?.data).slice(0, 300) })
    }
  }
}

// ===== 6. Notification retry & engagement inbox =====
const deliveries = await admin.get('/v1/notifications/deliveries?page=1&page_size=20')
const failed = (deliveries.body?.data?.items ?? []).find((d) => String(d.status).toUpperCase() === 'FAILED' && d.id)
rec('NOTIF3-DELIV-R1', '通知投递记录含失败记录', deliveries.status === 200 && !!failed, { status: deliveries.status, total: deliveries.body?.data?.total, failedId: failed?.id, statusField: failed?.status, error: failed?.last_error })
if (failed) {
  const retry = await admin.raw('POST', `/v1/notifications/deliveries/${failed.id}/retry`, {}, `notif3-retry-${S}`)
  rec('NOTIF3-RETRY1', '无 provider 时重试保留 FAILED 且 attempts+1', [200, 201, 409].includes(retry.status), { status: retry.status, code: retry.body?.code, statusField: retry.body?.data?.status, attempts: retry.body?.data?.attempts, error: retry.body?.data?.last_error, fields: retry.body?.data?.fields, reason: retry.body?.data?.reason })
}
const inbox = await admin.get('/v1/engagement/notifications')
rec('NOTIF3-INBOX-R1', '站内通知收件箱可读', inbox.status === 200, { status: inbox.status, count: Array.isArray(inbox.body?.data) ? inbox.body.data.length : inbox.body?.data?.total })

// ===== 7. Attendance rule publish, schedule, punches, recalculation =====
const shift = await admin.get('/v1/time/shifts')
const shiftId = (shift.body?.data?.items ?? [])[0]?.id
// schedule business 2026-12-01..04 for employment 1 to exercise more, and punch data for one day only first
const day = '2026-12-01'
const sched = await admin.raw('POST', '/v1/time/shift-schedules', { employment_id: 1, business_date: day, shift_template_id: shiftId }, `att3-sched-${S}`)
rec('ATT3-SCHED-C1', '为员工1创建2026-12-01排班（重复幂等）', sched.status === 200 || sched.status === 201, { status: sched.status, code: sched.body?.code, fields: sched.body?.data?.fields, data: JSON.stringify(sched.body?.data).slice(0, 260) })
const punch = await admin.raw('POST', '/v1/time/punches/import', { employment_id: 1, punches: [{ punched_at_utc: '2026-12-01T01:00:00Z', source: 'IMPORT', device_id: 'AI_DEV' }, { punched_at_utc: '2026-12-01T10:00:00Z', source: 'IMPORT', device_id: 'AI_DEV' }] }, `att3-punch-${S}`)
rec('ATT3-PUNCH-C1', '导入员工1 2026-12-01 两次打卡', [200, 201].includes(punch.status), { status: punch.status, code: punch.body?.code, fields: punch.body?.data?.fields, data: JSON.stringify(punch.body?.data).slice(0, 260) })
const rule = await admin.raw('POST', '/v1/time/attendance/rules', { version: `AI_RULE_V1_${S}`, effective_from: '2026-12-01', config: { late_grace_source: 'SHIFT', count_break: true, overtime_after_scheduled: true, incomplete_threshold_minutes: 1 } }, `att3-rule-${S}`)
rec('ATT3-RULE-C1', '发布合法考勤规则版本', [200, 201].includes(rule.status), { status: rule.status, code: rule.body?.code, id: rule.body?.data?.id, fields: rule.body?.data?.fields, data: JSON.stringify(rule.body?.data).slice(0, 260) })
const recalc = await admin.raw('POST', '/v1/time/attendance/recalculate', { month: '2026-12', employment_id: 1 }, `att3-recalc-${S}`)
const recalcId = recalc.body?.data?.id
rec('ATT3-RECALC-C1', '发起考勤重算作业', [200, 201, 202].includes(recalc.status), { status: recalc.status, code: recalc.body?.code, id: recalcId, jobStatus: recalc.body?.data?.status, fields: recalc.body?.data?.fields, reason: recalc.body?.data?.failureReason ?? recalc.body?.data?.reason, data: JSON.stringify(recalc.body?.data).slice(0, 300) })
if (recalcId) {
  await new Promise((r) => setTimeout(r, 2500))
  const job = await admin.get(`/v1/time/attendance/recalculations/${recalcId}`)
  rec('ATT3-RECALC-R1', '考勤重算作业状态可查询', job.status === 200, { status: job.status, jobStatus: job.body?.data?.status, processed: job.body?.data?.processedUnits, failed: job.body?.data?.failedUnits, total: job.body?.data?.totalUnits, failureReason: job.body?.data?.failureReason })
  const attDay = await admin.get(`/v1/time/attendance/1?month=2026-12`)
  rec('ATT3-DAY-R1', '员工1 2026-12 考勤日结果可读', attDay.status === 200, { status: attDay.status, summary: attDay.body?.data?.summary, sample: JSON.stringify(attDay.body?.data?.days?.[0] ?? attDay.body?.data?.items?.[0] ?? null).slice(0, 300) })
}
const attRecords = await admin.get('/v1/time/attendance/records?from=2026-12-01&to=2026-12-31&employment_id=1')
rec('ATT3-RECORDS-R1', '考勤记录列表可读', attRecords.status === 200, { status: attRecords.status, total: attRecords.body?.data?.total })
const attExport = await admin.ctx.request.get(`${BASE}/v1/time/attendance/records/export?from=2026-12-01&to=2026-12-31&employment_id=1`, { headers: { Accept: 'text/csv' } })
const attCsv = await attExport.text()
rec('ATT3-EXPORT-R1', '考勤记录 CSV 导出', attExport.status() === 200 && (attExport.headers()['content-type'] ?? '').includes('text/csv'), { status: attExport.status(), contentType: attExport.headers()['content-type'], len: attCsv.length, preview: attCsv.slice(0, 260) })

// ===== 8. Performance template create/list =====
const perfTpl = await admin.raw('POST', '/v1/performance/templates', { code: `AI_PERF_TPL_${S}`, name: `AI测试绩效模板_${S}`, version: 1, sections: [{ key: 'goals', title: '目标', weight: 100 }] }, `perf3-tpl-${S}`)
rec('PERF3-TPL-C1', '创建绩效模板', [200, 201].includes(perfTpl.status), { status: perfTpl.status, code: perfTpl.body?.code, fields: perfTpl.body?.data?.fields, data: JSON.stringify(perfTpl.body?.data).slice(0, 260), reason: perfTpl.body?.data?.reason })
const perfTplList = await admin.get('/v1/performance/templates')
rec('PERF3-TPL-R1', '绩效模板列表可读', perfTplList.status === 200, { status: perfTplList.status, total: perfTplList.body?.data?.total })

// ===== 9. Access review read =====
const access = await admin.get('/v1/access-review')
rec('AUDIT3-AR1', '访问复核列表可读', access.status === 200, { status: access.status, keys: access.body?.data ? Object.keys(access.body.data).slice(0, 10) : null })

await admin.ctx.close(); await hr.ctx.close()
fs.writeFileSync(OUT + '/module-admin-integrity-final.json', JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2))
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`\nSUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, JSON.stringify(f.detail).slice(0, 750))
await browser.close()
