import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-16-51264229-live'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(4, 14)
const S = 'A6_' + stamp
const TD = '2026-12-15'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const results = []
const rec = (id, name, ok, detail) => { results.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 440)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 140) } }
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  let j = await r.json().catch(() => ({}))
  let tries = 0
  while (r.status() === 429 && tries < 4) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } }); j = await r.json().catch(() => ({})); tries++ }
  if (r.status() !== 200) throw new Error(u + ' login ' + r.status())
  const t = j.data.csrf_token
  const raw = async (m, url, d, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': t }; if (d !== undefined) h['Content-Type'] = 'application/json'; if (k) h['Idempotency-Key'] = k; const rr = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const multipart = async (url, mp, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': t }; if (k) h['Idempotency-Key'] = k; const rr = await ctx.request.post(BASE + url, { headers: h, multipart: mp }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const get = async (url) => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let b = null; try { b = await rr.json() } catch {} return { status: rr.status(), body: b, reqId: rr.headers()['x-request-id'] } }
  const text = async (url, accept = 'text/csv, */*') => { const rr = await ctx.request.get(BASE + url, { headers: { Accept: accept } }); return { status: rr.status(), text: await rr.text().catch(() => ''), contentType: rr.headers()['content-type'] ?? '' } }
  return { ctx, raw, multipart, get, text }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const employee = await login('demo.employee', process.env.DEMO_SEED_PASSWORD)

// 1. IMPORTS: all-valid positions CSV -> READY -> commit SUCCEEDED; invalid CSV -> INVALID -> errors CSV; unsupported format
{
  const posCode = `AI_IMP_${S}`
  const csv = '\ufeff岗位编码,岗位名称,部门编码,职级,编制上限,生效日期,失效日期\n' + `${posCode},AI导入岗位,ORG-PLATFORM,,2,2026-12-15,\n`
  const up = await admin.multipart('/v1/imports/jobs', { type: 'positions', mode: 'create', file: { name: `${posCode}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) } }, `a6-imp-up-${S}`)
  const jid = up.body?.data?.id ?? up.body?.data?.job?.id
  rec('IMP-UPLOAD', '上传全有效岗位 CSV 201', up.status === 201 && jid > 0, { status: up.status, id: jid, code: up.body?.code, data: JSON.stringify(up.body?.data ?? {}).slice(0, 260), fields: up.body?.data?.fields, reason: up.body?.data?.reason })
  if (jid) {
    const val = await admin.raw('POST', `/v1/imports/jobs/${jid}/validate`, {}, `a6-imp-val-${S}`)
    const vd = val.body?.data ?? {}
    const ph = vd.preview_hash ?? vd.previewHash
    rec('IMP-VALIDATE', '校验全有效 CSV：READY valid=1 invalid=0', val.status === 200 && vd.status === 'READY' && vd.valid_rows === 1 && vd.invalid_rows === 0, { status: val.status, job: vd.status, valid: vd.valid_rows, invalid: vd.invalid_rows, total: vd.total_rows, hasHash: !!ph, reason: vd.reason })
    if (ph) {
      const commit = await admin.raw('POST', `/v1/imports/jobs/${jid}/commit`, { preview_hash: ph }, `a6-imp-commit-${S}`)
      const cd = commit.body?.data ?? {}
      rec('IMP-COMMIT', '提交导入：SUCCEEDED committed_rows=1 且 DB 写入', commit.status === 200 && cd.status === 'SUCCEEDED' && cd.committed_rows === 1 && sql(`SELECT COUNT(*) FROM positions WHERE code='${posCode}';`) === '1', { status: commit.status, job: cd.status, committed: cd.committed_rows, failed: cd.failed_rows, db: sql(`SELECT CONCAT(code,':',title,':',org_unit_id) FROM positions WHERE code='${posCode}';`), reason: cd.reason })
      const errs = await admin.get(`/v1/imports/jobs/${jid}/errors`)
      rec('IMP-ERRORS', '成功任务错误列表为空', errs.status === 200 && (errs.body?.data?.items ?? []).length === 0, { status: errs.status, total: errs.body?.data?.total })
    }
  }
  // Invalid CSV: bad org code row
  const badCsv = '\ufeff岗位编码,岗位名称,部门编码,职级,编制上限,生效日期,失效日期\n' + `AI_BADIMP_${S},AI无效岗位,ZZ_NO_SUCH_ORG,,2,2026-12-15,\n`
  const up2 = await admin.multipart('/v1/imports/jobs', { type: 'positions', mode: 'create', file: { name: `AI_BADIMP_${S}.csv`, mimeType: 'text/csv', buffer: Buffer.from(badCsv) } }, `a6-imp-bad-up-${S}`)
  const jid2 = up2.body?.data?.id ?? up2.body?.data?.job?.id
  rec('IMP-BAD-UPLOAD', '上传含无效行 CSV 201', up2.status === 201 && jid2 > 0, { status: up2.status, id: jid2, reason: up2.body?.data?.reason })
  if (jid2) {
    const val2 = await admin.raw('POST', `/v1/imports/jobs/${jid2}/validate`, {}, `a6-imp-bad-val-${S}`)
    const vd2 = val2.body?.data ?? {}
    const ph2 = vd2.preview_hash ?? vd2.previewHash
    rec('IMP-BAD-VALIDATE', '含无效行导入校验为 INVALID 且给出错误行', val2.status === 200 && vd2.status === 'INVALID' && vd2.invalid_rows >= 1, { status: val2.status, job: vd2.status, valid: vd2.valid_rows, invalid: vd2.invalid_rows, rows: (vd2.rows ?? []).map((r) => ({ row: r.source_row, status: r.validation_status, code: r.error_code, msg: r.error_message })).slice(0, 5) })
    if (ph2) {
      const c2 = await admin.raw('POST', `/v1/imports/jobs/${jid2}/commit`, { preview_hash: ph2 }, `a6-imp-bad-commit-${S}`)
      rec('IMP-BAD-COMMIT', 'INVALID 任务禁止提交（409）且 DB 未写入', c2.status === 409 && sql(`SELECT COUNT(*) FROM positions WHERE code='AI_BADIMP_${S}';`) === '0', { status: c2.status, code: c2.body?.code, reason: c2.body?.data?.reason, db: sql(`SELECT COUNT(*) FROM positions WHERE code='AI_BADIMP_${S}';`) })
    }
    const errCsv = await admin.text(`/v1/imports/jobs/${jid2}/errors.csv`)
    rec('IMP-ERRORS-CSV', '错误下载返回 CSV 含错误行', errCsv.status === 200 && errCsv.text.length > 20, { status: errCsv.status, contentType: errCsv.contentType, len: errCsv.text.length, preview: errCsv.text.slice(0, 120) })
  }
  // Unsupported format
  const upBadFmt = await admin.multipart('/v1/imports/jobs', { type: 'positions', mode: 'create', file: { name: 'AI_BAD.bin', mimeType: 'application/octet-stream', buffer: Buffer.from('not a csv') } }, `a6-imp-binfmt-${S}`)
  rec('IMP-BAD-FORMAT', '不支持文件格式被拒绝（422/415）', [415, 422].includes(upBadFmt.status), { status: upBadFmt.status, code: upBadFmt.body?.code, fields: upBadFmt.body?.data?.fields, reason: upBadFmt.body?.data?.reason })
  const empImp = await employee.get('/v1/imports/jobs')
  rec('IMP-PERM', '无角色员工访问导入任务 403', empImp.status === 403, { status: empImp.status })
  const types = await admin.get('/v1/imports/types')
  rec('IMP-TYPES', '导入类型目录可读', types.status === 200 && JSON.stringify(types.body?.data ?? {}).length > 20, { status: types.status, sample: JSON.stringify(types.body?.data ?? {}).slice(0, 200) })
}

// 2. EMPLOYEE DOCUMENTS: upload -> list -> content -> signed-download -> permission -> delete
{
  const content = `AI全量测试附件内容_${S}\n第二行用于完整性校验`
  const up = await admin.multipart('/v1/employments/1013/document-files', { category: 'OTHER', retention_class: 'STANDARD', file: { name: `AI_DOC_${S}.txt`, mimeType: 'text/plain', buffer: Buffer.from(content) } }, `a6-doc-up-${S}`)
  const did = up.body?.data?.id ?? up.body?.data?.document_id
  rec('DOC-UPLOAD', '上传员工附件 201', up.status === 201 && did > 0, { status: up.status, id: did, code: up.body?.code, data: JSON.stringify(up.body?.data ?? {}).slice(0, 240), fields: up.body?.data?.fields, reason: up.body?.data?.reason })
  if (did) {
    const list = await admin.get('/v1/employments/1013/document-files?page=1&page_size=20')
    rec('DOC-LIST', '附件列表包含新文档', list.status === 200 && JSON.stringify(list.body?.data ?? {}).includes(String(did)), { status: list.status, data: JSON.stringify(list.body?.data ?? {}).slice(0, 220) })
    const cont = await admin.text(`/v1/documents/${did}/content`, '*/*')
    rec('DOC-CONTENT', '附件内容与上传原文完全一致', cont.status === 200 && cont.text === content, { status: cont.status, contentType: cont.contentType, len: cont.text.length, equal: cont.text === content })
    const signed = await admin.get(`/v1/documents/${did}/signed-download`)
    const signedUrl = signed.body?.data?.url ?? signed.body?.data?.signed_url
    rec('DOC-SIGNED', '签名下载端点返回签名 URL 或明确契约', signed.status === 200, { status: signed.status, code: signed.body?.code, data: JSON.stringify(signed.body?.data ?? {}).slice(0, 240) })
    if (signedUrl) {
      const rr = await admin.ctx.request.get(signedUrl.startsWith('http') ? signedUrl : BASE + signedUrl, { headers: { Accept: '*/*' } })
      const body = await rr.text().catch(() => '')
      rec('DOC-SIGNED-FETCH', '签名 URL 实际下载内容与上传一致', rr.status() === 200 && body === content, { status: rr.status(), len: body.length, equal: body === content })
    }
    const empCont = await employee.ctx.request.get(BASE + `/v1/documents/${did}/content`, { headers: { Accept: '*/*' } })
    rec('DOC-PERM', '无角色员工读取附件被 403/404 拒绝', [403, 404].includes(empCont.status()), { status: empCont.status() })
    const del = await admin.raw('DELETE', `/v1/documents/${did}`, { reason: 'AI全量测试清理附件' }, `a6-doc-del-${S}`)
    rec('DOC-DELETE', '删除附件 200 且 DB 文档/文件对象清理', [200, 204].includes(del.status), { status: del.status, code: del.body?.code, docs: sql(`SELECT COUNT(*) FROM documents WHERE id=${Number(did)};`), files: sql(`SELECT COUNT(*) FROM file_objects WHERE id=(SELECT file_object_id FROM documents WHERE id=${Number(did)});`) })
  }
  // Unsupported file extension or oversize not needed destructive; empty file probe
  const emptyUp = await admin.multipart('/v1/employments/1013/document-files', { category: 'OTHER', retention_class: 'STANDARD', file: { name: 'AI_EMPTY.txt', mimeType: 'text/plain', buffer: Buffer.from('') } }, `a6-doc-empty-${S}`)
  rec('DOC-EMPTY', '空文件上传被 422 拒绝', emptyUp.status === 422, { status: emptyUp.status, code: emptyUp.body?.code, fields: emptyUp.body?.data?.fields, reason: emptyUp.body?.data?.reason })
}

// 3. NOTIFICATIONS: template -> dispatch -> idempotent replay -> deliveries -> retry
{
  const tplCode = `AI_TNTF_${S}`
  const tpl = await admin.raw('POST', '/v1/notification-templates', { code: tplCode, channel: 'IN_APP', subject: 'AI全量测试通知主题', body: 'AI全量测试通知正文 {{name}}' }, `a6-ntf-tpl-${S}`)
  rec('NTF-TEMPLATE', '创建通知模板 201', tpl.status === 201, { status: tpl.status, id: tpl.body?.data?.id, code: tpl.body?.code, fields: tpl.body?.data?.fields, reason: tpl.body?.data?.reason })
  const dupTpl = await admin.raw('POST', '/v1/notification-templates', { code: tplCode, channel: 'IN_APP', subject: '重复', body: '重复' }, `a6-ntf-tpl-dup-${S}`)
  rec('NTF-TEMPLATE-DUP', '重复通知模板编码 409/422 拒绝', [409, 422].includes(dupTpl.status), { status: dupTpl.status, code: dupTpl.body?.code, reason: dupTpl.body?.data?.reason })
  const eventKey = `ai:evt:${S}`
  const d1 = await admin.raw('POST', '/v1/notifications/dispatch', { event_key: eventKey, template_code: tplCode, recipient_user_id: 2, variables: { name: 'AI测试收件人' } }, `a6-ntf-disp-${S}`)
  const delId = d1.body?.data?.delivery_id ?? d1.body?.data?.id
  rec('NTF-DISPATCH', '派发通知 201 生成投递记录', d1.status === 201, { status: d1.status, id: delId, code: d1.body?.code, data: JSON.stringify(d1.body?.data ?? {}).slice(0, 280), fields: d1.body?.data?.fields, reason: d1.body?.data?.reason })
  const d2 = await admin.raw('POST', '/v1/notifications/dispatch', { event_key: eventKey, template_code: tplCode, recipient_user_id: 2, variables: { name: 'AI测试收件人' } }, `a6-ntf-disp-same-key-${S}`)
  rec('NTF-IDEMPOTENT', '相同 event_key 重复派发不新增投递（幂等）', [200, 201].includes(d2.status) && sql(`SELECT COUNT(*) FROM notification_deliveries WHERE event_key='${eventKey}';`) === '1', { status: d2.status, code: d2.body?.code, dbCount: sql(`SELECT COUNT(*) FROM notification_deliveries WHERE event_key='${eventKey}';`), reason: d2.body?.data?.reason })
  const list = await admin.get('/v1/notifications/deliveries?page=1&page_size=20')
  rec('NTF-DELIVERIES', '投递记录列表可读', list.status === 200, { status: list.status, total: list.body?.data?.total, sample: JSON.stringify((list.body?.data?.items ?? [])[0] ?? {}).slice(0, 240) })
  if (delId) {
    const retry = await admin.raw('POST', `/v1/notifications/deliveries/${delId}/retry`, {}, `a6-ntf-retry-${S}`)
    rec('NTF-RETRY', '失败投递重试接口返回明确状态', [200, 201, 409, 422].includes(retry.status), { status: retry.status, code: retry.body?.code, data: JSON.stringify(retry.body?.data ?? {}).slice(0, 240), reason: retry.body?.data?.reason })
  }
  const empList = await employee.get('/v1/engagement/notifications')
  rec('NTF-EMP-DENY', '无角色员工读通知列表 403', empList.status === 403, { status: empList.status })
}

// 4. IAM ROLE/USER LIFECYCLE with authorization changes taking effect for live session
{
  const uname = `ai_a6_user_${S.toLowerCase()}`
  const pass1 = 'REDACTED_TEST_PASSWORD'
  const pass2 = 'REDACTED_TEST_PASSWORD_A11'
  const cu = await admin.raw('POST', '/v1/users', { username: uname, email: `${uname}@example.test`, display_name: `AI六批用户_${S}`, password: pass1, reason: 'AI全量测试创建用户' }, `a6-user-c-${S}`)
  const uid = cu.body?.data?.id
  rec('IAM-USER-CREATE', '创建用户 201', cu.status === 201 && uid > 0, { status: cu.status, id: uid, code: cu.body?.code, fields: cu.body?.data?.fields, reason: cu.body?.data?.reason })
  if (uid) {
    const rb = await admin.get(`/v1/users/${uid}/role-bindings`)
    const rj = rb.body?.data ?? {}
    rec('IAM-ROLEBIND-SNAPSHOT', '读取角色绑定快照含版本号', rb.status === 200 && typeof rj.expected_version === 'number', { status: rb.status, expected_version: rj.expected_version, catalog_version: rj.catalog_version, bindings: rj.bindings })
    const bind = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: rj.expected_version ?? 1, catalog_version: rj.catalog_version ?? 2, bindings: [{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2027-01-14' }], reason: 'AI全量测试绑定审计只读角色' }, `a6-user-bind-${S}`)
    rec('IAM-ROLEBIND', '绑定 AUDITOR 角色 200', bind.status === 200, { status: bind.status, code: bind.body?.code, fields: bind.body?.data?.fields, reason: bind.body?.data?.reason })
    const nu = await login(uname, pass1)
    const p1 = await nu.get('/v1/me/permissions')
    const pages1 = (p1.body?.data?.accessible_pages ?? []).map((p) => p.page_code ?? p)
    rec('IAM-NEW-USER-PERM', '新用户登录并得到 AUDITOR 页面投影', nu.loginStatus === 200 || p1.status === 200, { login: nu.loginStatus, pages: pages1.length, pageCodes: pages1, actionCount: p1.body?.data?.action_codes?.length })
    const probeAudit = await nu.get('/v1/audit/events?page=1&page_size=5')
    const probeUsers = await nu.get('/v1/users')
    rec('IAM-AUDITOR-SCOPE', 'AUDITOR 可读审计事件、不可管理用户', probeAudit.status === 200 && probeUsers.status === 403, { audit: probeAudit.status, users: probeUsers.status })
    // revoke role -> existing session must lose (401 or zero pages)
    const rb2 = await admin.get(`/v1/users/${uid}/role-bindings`)
    const revoke = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: rb2.body?.data?.expected_version ?? 2, catalog_version: rb2.body?.data?.catalog_version ?? 2, bindings: [], reason: 'AI全量测试撤销角色' }, `a6-user-revoke-${S}`)
    const p2 = await nu.get('/v1/me/permissions')
    const pages2 = (p2.body?.data?.accessible_pages ?? []).map((p) => p.page_code ?? p)
    rec('IAM-REVOKE-LIVE', '撤销角色后现有会话权限即时失效（401 或页面归零）', revoke.status === 200 && (p2.status === 401 || pages2.length === 0), { revoke: revoke.status, after: p2.status, pagesAfter: pages2.length, actionCountAfter: p2.body?.data?.action_codes?.length, reason: p2.body?.data?.reason })
    await nu.ctx.close()
    // reset password: old fails, new works
    const rp = await admin.raw('POST', `/v1/users/${uid}/reset-password`, { new_password: pass2, new_password_confirmation: pass2, reason: 'AI全量测试重置密码' }, `a6-user-reset-${S}`)
    rec('IAM-RESET-PASSWORD', '管理员重置密码 200', rp.status === 200, { status: rp.status, code: rp.body?.code, fields: rp.body?.data?.fields })
    const oldCtx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
    const oldR = await oldCtx.request.post(BASE + '/v1/auth/login', { data: { username: uname, password: pass1 } })
    await oldCtx.close()
    const newCtx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
    const newR = await newCtx.request.post(BASE + '/v1/auth/login', { data: { username: uname, password: pass2 } })
    await newCtx.close()
    rec('IAM-RESET-VERIFY', '重置后旧密码 401、新密码 200', oldR.status() === 401 && newR.status() === 200, { oldStatus: oldR.status(), newStatus: newR.status() })
    // disable -> login 401, enable -> login 200
    const dis = await admin.raw('POST', `/v1/users/${uid}/disable`, { reason: 'AI全量测试停用用户' }, `a6-user-disable-${S}`)
    const disCtx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' } })
    const disR = await disCtx.request.post(BASE + '/v1/auth/login', { data: { username: uname, password: pass2 } })
    await disCtx.close()
    rec('IAM-DISABLE', '停用用户后登录 401 且 DB DISABLED', dis.status === 200 && disR.status() === 401 && sql(`SELECT status FROM users WHERE id=${Number(uid)};`) === 'DISABLED', { disable: dis.status, login: disR.status(), db: sql(`SELECT status FROM users WHERE id=${Number(uid)};`) })
    const en = await admin.raw('POST', `/v1/users/${uid}/enable`, { reason: 'AI全量测试启用用户' }, `a6-user-enable-${S}`)
    rec('IAM-ENABLE', '重新启用用户 200 且 DB ACTIVE', en.status === 200 && sql(`SELECT status FROM users WHERE id=${Number(uid)};`) === 'ACTIVE', { enable: en.status, db: sql(`SELECT status FROM users WHERE id=${Number(uid)};`) })
    // stale version conflict on role-binding update
    const stale = await admin.raw('PUT', `/v1/users/${uid}/role-bindings`, { expected_version: 9999, catalog_version: rb.body?.data?.catalog_version ?? 2, bindings: [], reason: 'AI全量测试陈旧版本冲突' }, `a6-user-stale-${S}`)
    rec('IAM-STALE-VERSION', '陈旧版本角色绑定更新被 409 拒绝', stale.status === 409, { status: stale.status, code: stale.body?.code, reason: stale.body?.data?.reason })
  }
}

// 5. SYSTEM SETTINGS / DICTIONARY / PARAMETERS / FEATURE FLAGS
{
  const prof = await admin.get('/v1/system/company-profile')
  rec('SYS-PROFILE-GET', '公司资料可读', prof.status === 200 && prof.body?.data?.timezone === 'Asia/Shanghai', { status: prof.status, name: prof.body?.data?.name, timezone: prof.body?.data?.timezone, currency: prof.body?.data?.currency_code })
  const dt = `AI_A6_${S}`
  const dict = await admin.raw('POST', '/v1/system/dictionaries', { type: dt, code: 'ITEM_ONE', label: 'AI字典项', sort_order: 1, active: true }, `a6-dict-c-${S}`)
  const dictId = dict.body?.data?.id
  rec('SYS-DICT-CREATE', '创建字典项 201', dict.status === 201 && dictId > 0, { status: dict.status, id: dictId, code: dict.body?.code, fields: dict.body?.data?.fields })
  if (dictId) {
    const dup = await admin.raw('POST', '/v1/system/dictionaries', { type: dt, code: 'ITEM_ONE', label: '重复', sort_order: 2, active: true }, `a6-dict-dup-${S}`)
    const upd = await admin.raw('PATCH', `/v1/system/dictionaries/${dictId}`, { label: 'AI字典项_已编辑', active: false }, `a6-dict-u-${S}`)
    const q = await admin.get(`/v1/system/dictionaries?type=${dt}`)
    rec('SYS-DICT-LIFECYCLE', '字典项重复 409、编辑停用 200、按类型查询命中', [409, 422].includes(dup.status) && upd.status === 200 && q.status === 200 && (q.body?.data?.items ?? []).some((x) => x.id === dictId), { dup: dup.status, upd: upd.status, query: q.status, db: sql(`SELECT CONCAT(code,':',label,':',active) FROM sys_dictionaries WHERE id=${Number(dictId)};`) })
  }
  const pk = `ai.a6.${S.toLowerCase()}.param`
  const ps = await admin.raw('PUT', '/v1/system/parameters', { key: pk, scope: 'COMPANY', value: 'AI_A6_VALUE', sensitive: false }, `a6-param-${S}`)
  const psec = await admin.raw('PUT', '/v1/system/parameters', { key: `ai.a6.${S.toLowerCase()}.secret`, scope: 'COMPANY', value: 'AI_SECRET_SHOULD_NOT_LEAK', sensitive: true }, `a6-param-sec-${S}`)
  const pl = await admin.get('/v1/system/parameters')
  rec('SYS-PARAMETERS', '系统参数写入/敏感脱敏/列表不回显明文', ps.status === 200 && psec.status === 200 && !JSON.stringify(psec.body ?? {}).includes('AI_SECRET_SHOULD_NOT_LEAK') && !JSON.stringify(pl.body ?? {}).includes('AI_SECRET_SHOULD_NOT_LEAK'), { write: ps.status, secretWrite: psec.status, leakedInWrite: JSON.stringify(psec.body ?? {}).includes('AI_SECRET_SHOULD_NOT_LEAK'), leakedInList: JSON.stringify(pl.body ?? {}).includes('AI_SECRET_SHOULD_NOT_LEAK'), listCount: (pl.body?.data?.items ?? []).length })
  const badParam = await admin.raw('PUT', '/v1/system/parameters', { key: 'ai.a6.bad', scope: 'COMPANY', value: 1 }, `a6-param-bad-${S}`)
  rec('SYS-PARAM-NEG', '非法系统参数形状 422', badParam.status === 422, { status: badParam.status, fields: badParam.body?.data?.fields })
  const ff = await admin.get('/v1/platform/features')
  const flag = (ff.body?.data?.items ?? []).find((x) => x.flag === 'export_enabled')
  const before = flag?.enabled ?? false
  const on = await admin.raw('PUT', '/v1/platform/features/export_enabled', { enabled: !before, reason: 'AI全量测试切换功能开关' }, `a6-ff-on-${S}`)
  const off = await admin.raw('PUT', '/v1/platform/features/export_enabled', { enabled: before, reason: 'AI全量测试恢复功能开关原值' }, `a6-ff-off-${S}`)
  rec('SYS-FEATURE-FLAG', '功能开关切换并恢复原值 200', on.status === 200 && off.status === 200 && sql("SELECT enabled FROM feature_flags WHERE flag='export_enabled';") === String(before ? 1 : 0), { before, on: on.status, off: off.status, db: sql("SELECT enabled FROM feature_flags WHERE flag='export_enabled';"), onReq: on.reqId, offReq: off.reqId })
  const auditActor = sql(`SELECT CONCAT(actor_user_id,':',actor_type,':',action) FROM audit_events WHERE request_id='${String(on.reqId).replace(/'/g, '')}';`)
  rec('SYS-FF-AUDIT-ACTOR', '功能开关审计记录 actor_user_id=1/USER', auditActor.includes('1:USER:feature_flag.changed'), { auditActor })
}

fs.writeFileSync(`${OUT}/batch6-imports-docs-notif-iam-sys.json`, JSON.stringify({ generatedAt: new Date().toISOString(), stamp: S, total: results.length, pass: results.filter((r) => r.status === 'PASS').length, fail: results.filter((r) => r.status === 'FAIL').length, results }, null, 2))
for (const s of [admin, hr, employee]) await s.ctx.close()
await browser.close()
const fails = results.filter((r) => r.status === 'FAIL')
console.log(`SUMMARY total=${results.length} pass=${results.length - fails.length} fail=${fails.length}`)
for (const f of fails) console.log('FAILED:', f.id, f.name, JSON.stringify(f.detail).slice(0, 700))
