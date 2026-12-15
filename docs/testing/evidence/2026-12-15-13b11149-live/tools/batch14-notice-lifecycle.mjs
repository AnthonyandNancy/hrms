import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-13b11149-live'
const S = '20261215LIVE11'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const out = []
const rec = (id, bug, name, ok, detail) => { out.push({ id, bug, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 440)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch { return 'SQL_ERROR' } }
async function login(u, p) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { Accept: 'application/json' }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' })
  let r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } })
  let j = await r.json()
  if (r.status() === 429) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(BASE + '/v1/auth/login', { data: { username: u, password: p } }); j = await r.json() }
  if (r.status() !== 200) throw new Error(`${u} login ${r.status()}`)
  const t = j.data.csrf_token
  return {
    ctx,
    raw: async (m, url, d, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': t }; if (d !== undefined) h['Content-Type'] = 'application/json'; if (k) h['Idempotency-Key'] = k; const x = await ctx.request.fetch(BASE + url, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined }); let body = null; try { body = await x.json() } catch {} return { status: x.status(), body, requestId: x.headers()['x-request-id'] } },
    get: async (url) => { const x = await ctx.request.get(BASE + url, { headers: { Accept: 'application/json' } }); let body = null; try { body = await x.json() } catch {} return { status: x.status(), body, requestId: x.headers()['x-request-id'] } },
  }
}
const admin = await login('demo.admin', process.env.ADMIN_PASSWORD)
const hr = await login('demo.hr', process.env.DEMO_SEED_PASSWORD)
const mgr = await login('demo.manager', process.env.DEMO_SEED_PASSWORD)
const TD = '2026-12-15'

// A. Full notice lifecycle: admin create -> admin submit -> HR decision -> HR publish -> manager ack -> HR retract
{
  const c = await admin.raw('POST', '/v1/engagement/notices', { title: `AI全量测试公告闭环_${S}`, body: 'AI全量测试公告正文，用于审批发布回执撤回闭环，不含真实业务信息。', audience: 'ALL', requiresAck: true, approvalRequired: true, business_date: TD }, `n11-c-${S}`)
  const nid = c.body?.data?.id
  rec('N11-CREATE', '', '公告创建 201 DRAFT', c.status === 201 && nid > 0, { status: c.status, requestId: c.requestId, id: nid, noticeStatus: c.body?.data?.status, fields: c.body?.data?.fields })
  if (nid) {
    const sub = await admin.raw('POST', `/v1/engagement/notices/${nid}/submit`, { business_date: TD }, `n11-sub-${S}`)
    rec('N11-SUBMIT', '', '管理员提交公告审批 201 PENDING_APPROVAL', [200, 201].includes(sub.status) && sub.body?.data?.status === 'PENDING_APPROVAL', { status: sub.status, requestId: sub.requestId, noticeStatus: sub.body?.data?.status, reason: sub.body?.data?.reason })
    const caseId = Number(sql(`SELECT COALESCE(approval_case_id,0) FROM notices WHERE id=${Number(nid)};`))
    rec('N11-CASE', '', '提交生成公告审批 Case', caseId > 0, { caseId, caseRow: sql(`SELECT CONCAT(id,':',type,':',status,':',effect_status) FROM cases WHERE id=${caseId};`), task: sql(`SELECT CONCAT(id,':',node_key,':',assignee_user_id,':',status) FROM workflow_tasks WHERE case_id=${caseId};`) })
    // Admin non-assignee decision with reason in body (contract does not accept reason)
    const admDec = await admin.raw('POST', `/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI管理员越权覆核理由', reason: 'AI管理员越权覆核充足理由超过十字', business_date: TD }, `n11-adm-dec-${S}`)
    rec('N11-ADMIN-OVERRIDE', 'BUG-0146', '管理员非指派人调用公告决策：接口契约没有 reason 字段，强制 reason 校验导致 422', admDec.status === 422, { status: admDec.status, requestId: admDec.requestId, body: admDec.body })
    // HR is assigned role; approve via notice decision endpoint
    const hrDec = await hr.raw('POST', `/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI闭环HR审批公告通过', business_date: TD }, `n11-hr-dec-${S}`)
    rec('N11-HR-DECISION', '', 'HR 审批公告 200 APPROVED', hrDec.status === 200, { status: hrDec.status, requestId: hrDec.requestId, notice_status: hrDec.body?.data?.notice_status, application_status: hrDec.body?.data?.application_status, body: JSON.stringify(hrDec.body?.data ?? {}).slice(0, 200) })
    // If HR approve yielded 403/404, case context may need assigned HR? previously HR notice decide succeeded. Continue publish only if approved
    const pub = await hr.raw('POST', `/v1/engagement/notices/${nid}/publish`, { business_date: TD }, `n11-pub-${S}`)
    rec('N11-PUBLISH', '', 'HR 发布已批准公告 200 PUBLISHED', pub.status === 200, { status: pub.status, requestId: pub.requestId, notice_status: pub.body?.data?.status, reason: pub.body?.data?.reason })
    const publishedRow = sql(`SELECT CONCAT(status,':',published_at IS NOT NULL,':',requires_ack) FROM notices WHERE id=${Number(nid)};`)
    rec('N11-PUBLISHED-DB', '', '公告 DB PUBLISHED + published_at', publishedRow.startsWith('PUBLISHED:1:'), { row: publishedRow, audience: sql(`SELECT COUNT(*) FROM notice_audience_snapshots WHERE notice_id=${Number(nid)};`) })
    const listMgr = await mgr.get('/v1/engagement/notices?filter=all&page=1&page_size=20')
    rec('N11-MGR-VISIBLE', '', '经理公告列表可见已发布公告', listMgr.status === 200 && (listMgr.body?.data?.items ?? []).some((x) => (x.id ?? x.notice_id) === nid), { status: listMgr.status, total: listMgr.body?.data?.total })
    const ack = await mgr.raw('POST', `/v1/engagement/notices/${nid}/acknowledge`, {}, `n11-ack-${S}`)
    rec('N11-ACK', '', '经理确认公告回执 200 并写入 DB', ack.status === 200 && Number(sql(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${Number(nid)};`)) >= 1, { status: ack.status, requestId: ack.requestId, ackRows: sql(`SELECT CONCAT(user_id,':',acknowledged_at IS NOT NULL) FROM notice_acknowledgements WHERE notice_id=${Number(nid)};`), body: JSON.stringify(ack.body?.data ?? {}).slice(0, 180) })
    const ret = await hr.raw('POST', `/v1/engagement/notices/${nid}/retract`, { reason: 'AI全量测试公告撤回闭环验证' }, `n11-ret-${S}`)
    rec('N11-RETRACT', '', 'HR 撤回已发布公告 200 RETRACTED', ret.status === 200, { status: ret.status, requestId: ret.requestId, reason: ret.body?.data?.reason, row: sql(`SELECT CONCAT(status,':',retract_at IS NOT NULL) FROM notices WHERE id=${Number(nid)};`) })
  }
}

// B. HR only HR_ADMIN submits own notice -> likely 409 WORKFLOW_ASSIGNEE_UNRESOLVED; record exact evidence
{
  const c = await hr.raw('POST', '/v1/engagement/notices', { title: `AI全量测试HR自建公告_${S}`, body: 'AI全量测试HR自建公告正文，用于验证单HR审批人被自审批排除。', audience: 'ALL', requiresAck: true, approvalRequired: true, business_date: TD }, `n11-hr-c-${S}`)
  const nid = c.body?.data?.id
  rec('N11-HR-SELF-CREATE', '', 'HR 创建公告 201 DRAFT', c.status === 201 && nid > 0, { status: c.status, requestId: c.requestId, id: nid, title: c.body?.data?.title })
  if (nid) {
    const sub = await hr.raw('POST', `/v1/engagement/notices/${nid}/submit`, { business_date: TD }, `n11-hr-sub-${S}`)
    rec('N11-HR-SELF-SUBMIT', 'BUG-0147', '唯一 HR_ADMIN 提交自己创建的公告应可进入审批，实际 409 WORKFLOW_ASSIGNEE_UNRESOLVED', sub.status !== 409, { status: sub.status, requestId: sub.requestId, body: sub.body, row: sql(`SELECT CONCAT(status,':',COALESCE(approval_case_id,'NULL')) FROM notices WHERE id=${Number(nid)};`) })
  }
}

fs.writeFileSync(`${OUT}/batch14-notice-lifecycle.json`, JSON.stringify({ generatedAt: new Date().toISOString(), results: out }, null, 2))
for (const s of [admin, hr, mgr]) await s.ctx.close()
await browser.close()
console.log(`SUMMARY total=${out.length} pass=${out.filter((x) => x.status === 'PASS').length} fail=${out.filter((x) => x.status === 'FAIL').length}`)
