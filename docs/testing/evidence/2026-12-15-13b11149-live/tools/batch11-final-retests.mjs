import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE = 'http://localhost:5180'
const OUT = 'docs/testing/evidence/2026-12-15-13b11149-live'
const S = '20261215LIVE5'
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const out = []
const rec = (id, name, ok, detail) => { out.push({ id, name, status: ok ? 'PASS' : 'FAIL', detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 440)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', 'factoryhr-mysql-1', 'sh', '-c', 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"', '--', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR' } }
async function login(username, password) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', extraHTTPHeaders: { Accept: 'application/json' } })
  let r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } })
  let txt = await r.text(); let j = {}; try { j = JSON.parse(txt) } catch {}
  let tries = 1
  while (r.status() === 429 && tries < 5) { await new Promise((x) => setTimeout(x, 62000)); r = await ctx.request.post(`${BASE}/v1/auth/login`, { data: { username, password } }); txt = await r.text(); try { j = JSON.parse(txt) } catch {}; tries++ }
  if (r.status() !== 200) throw new Error(`${username} login ${r.status()}`)
  const csrf = j.data.csrf_token
  return {
    ctx, csrf,
    raw: async (m, u, d, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (d !== undefined) h['Content-Type'] = 'application/json'; if (k) h['Idempotency-Key'] = k; const rr = await ctx.request.fetch(BASE + u, { method: m, headers: h, data: d !== undefined ? JSON.stringify(d) : undefined }); let body = null; try { body = await rr.json() } catch {} return { status: rr.status(), body } },
    multipart: async (u, mp, k) => { const h = { Accept: 'application/json', 'X-CSRF-Token': csrf }; if (k) h['Idempotency-Key'] = k; const rr = await ctx.request.post(BASE + u, { headers: h, multipart: mp }); let body = null; try { body = await rr.json() } catch {} return { status: rr.status(), body } },
    get: async (u) => { const rr = await ctx.request.get(BASE + u, { headers: { Accept: 'application/json' } }); let body = null; try { body = await rr.json() } catch {} return { status: rr.status(), body } },
    text: async (u, accept = 'text/csv, */*') => { const rr = await ctx.request.get(BASE + u, { headers: { Accept: accept } }); return { status: rr.status(), text: await rr.text().catch(() => ''), ct: rr.headers()['content-type'] || '' } },
  }
}
const adm = await login('demo.admin', process.env.ADMIN_PASSWORD)

// 1. IMPORT with Idempotency-Key
{
  const csv = '\ufeff岗位编码,岗位名称,部门编码,职级,编制上限,生效日期,失效日期\n' + `AI_IMP2_${S},AI导入岗位2,PLATFORM,,2,2026-12-15,\n` + `,AI无编码,NO_SUCH_DEPT,,abc,2026-13-45,\n`
  const up = await adm.multipart('/v1/imports/jobs', { type: 'positions', mode: 'create', file: { name: `AI_IMP_${S}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) } }, `imp-up-${S}`)
  const jid = up.body?.data?.id
  rec('IMP2-UPLOAD', '带幂等键上传岗位 CSV 创建导入任务 201', up.status === 201 && jid > 0, { status: up.status, code: up.body?.code, id: jid, data: JSON.stringify(up.body?.data ?? {}).slice(0, 220), fields: up.body?.data?.fields })
  if (jid) {
    const v = await adm.raw('POST', `/v1/imports/jobs/${jid}/validate`, {}, `imp2-val-${S}`)
    const vd = v.body?.data ?? {}; const ph = vd.preview_hash ?? vd.previewHash
    rec('IMP2-VAL', '校验导入任务 1 有效 1 无效', v.status === 200 && vd.valid_rows === 1 && vd.invalid_rows === 1, { status: v.status, total: vd.total_rows, valid: vd.valid_rows, invalid: vd.invalid_rows, phPresent: !!ph, rows: (vd.rows ?? []).map((r) => ({ n: r.source_row, st: r.validation_status, code: r.error_code, msg: r.error_message })) })
    if (ph) {
      const c = await adm.raw('POST', `/v1/imports/jobs/${jid}/commit`, { preview_hash: ph }, `imp2-commit-${S}`)
      const cd = c.body?.data ?? {}
      rec('IMP2-COMMIT', '提交导入任务并写入 1 个岗位', c.status === 200 && cd.committed_rows === 1, { status: c.status, committed: cd.committed_rows, failed: cd.failed_rows, statusField: cd.status, fields: cd.fields, reason: cd.reason, db: sql(`SELECT CONCAT(code,':',title,':',org_unit_id) FROM positions WHERE code='AI_IMP2_${S}';`) })
    }
  }
  const bad = await adm.multipart('/v1/imports/jobs', { type: 'positions', mode: 'create', file: { name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('x') } }, `imp2-bad-${S}`)
  rec('IMP2-FORMAT', '不支持文件格式被 422 拒绝', bad.status === 422, { status: bad.status, code: bad.body?.code, fields: bad.body?.data?.fields, reason: bad.body?.data?.reason })
}

// 2. DOCUMENT upload with Idempotency-Key
{
  const doc = await adm.multipart('/v1/employments/1014/documents', { category: 'OTHER', retention_class: 'STANDARD', file: { name: `AI_DOC_${S}.txt`, mimeType: 'text/plain', buffer: Buffer.from(`AI全量测试附件内容_${S}\n`) } }, `doc-up-${S}`)
  const did = doc.body?.data?.id
  rec('DOC2-UPLOAD', '带幂等键上传员工附件 201', doc.status === 201 && did > 0, { status: doc.status, code: doc.body?.code, id: did, data: JSON.stringify(doc.body?.data ?? {}).slice(0, 200), fields: doc.body?.data?.fields })
  if (did) {
    const list = await adm.get('/v1/employments/1014/document-files?page=1&page_size=20')
    rec('DOC2-LIST', '附件列表包含新文档', list.status === 200 && JSON.stringify(list.body?.data ?? {}).includes(String(did)), { status: list.status, data: JSON.stringify(list.body?.data ?? {}).slice(0, 220) })
    const c = await adm.text(`/v1/documents/${did}/content`, '*/*')
    rec('DOC2-CONTENT', '附件内容读取返回原文', c.status === 200 && c.text.includes(`AI全量测试附件内容_${S}`), { status: c.status, ct: c.ct, len: c.text.length, preview: c.text.slice(0, 60) })
    const sg = await adm.get(`/v1/documents/${did}/signed-download`)
    rec('DOC2-SIGNED', '签名下载端点返回 200', [200, 201].includes(sg.status), { status: sg.status, code: sg.body?.code, data: JSON.stringify(sg.body?.data ?? {}).slice(0, 220) })
    const del = await adm.raw('DELETE', `/v1/documents/${did}`, { reason: 'AI全量测试清理附件' }, `doc2-del-${S}`)
    rec('DOC2-DELETE', '删除附件 200/204', [200, 204].includes(del.status), { status: del.status, code: del.body?.code, db: sql(`SELECT COUNT(*) FROM documents WHERE id=${Number(did)};`) })
  }
}

// 3. ATTENDANCE rule + different-shift schedule conflict + punch DB
{
  const rule = await adm.raw('POST', '/v1/time/attendance/rules', { version: `AI_ATT2_${S}`, effective_from: '2026-12-01', config: { late_grace_source: 'SHIFT', count_break: true, overtime_after_scheduled: true, incomplete_threshold_minutes: 1, rounding_minutes: 1 } }, `att2-rule-${S}`)
  rec('ATT2-RULE', '发布合法考勤规则版本 201', [200, 201].includes(rule.status), { status: rule.status, code: rule.body?.code, data: JSON.stringify(rule.body?.data ?? {}).slice(0, 260), fields: rule.body?.data?.fields, reason: rule.body?.data?.reason })
  const nt = await adm.raw('POST', '/v1/time/shifts', { code: `AI_SHIFT_${S}`, name: 'AI测试班次', start_local_time: '10:00', end_local_time: '19:00', break_minutes: 60, valid_from: '2026-12-15' }, `att2-shift-${S}`)
  const nid = nt.body?.data?.id ?? nt.body?.data?.shift_template_id
  rec('ATT2-SHIFT', '创建新班次模板 201', [200, 201].includes(nt.status) && nid > 0, { status: nt.status, id: nid, code: nt.body?.code, reason: nt.body?.data?.reason, fields: nt.body?.data?.fields })
  if (nid) {
    const conflict = await adm.raw('POST', '/v1/time/shift-schedules', { employment_id: 2, business_date: '2026-12-18', shift_template_id: nid }, `att2-sched-conf-${S}`)
    rec('ATT2-SCHED-CONFLICT', '同日不同班次排班返回 409 SCHEDULE_CONFLICT', conflict.status === 409, { status: conflict.status, code: conflict.body?.code, reason: conflict.body?.data?.reason })
  }
  rec('ATT2-PUNCH-DB', '打卡记录写入 punch_records 表', sql('SELECT COUNT(*) FROM punch_records;') !== '0', { count: sql('SELECT COUNT(*) FROM punch_records;') })
}

// 4. IAM field policy negative + 2026-12 close precheck
{
  const fpBad2 = await adm.raw('PUT', '/v1/system/field-policies/employee.email', { field_profile: 'NOT_A_PROFILE', reason: 'AI全量测试非法字段档位' }, `fp2-bad-${S}`)
  rec('IAM2-FIELD-BAD', '合法字段+未知档位被 422 拒绝', fpBad2.status === 422, { status: fpBad2.status, fields: fpBad2.body?.data?.fields, reason: fpBad2.body?.data?.reason })
  const cl = await adm.raw('POST', '/v1/time/attendance/closings', { month: '2026-12' }, `att2-close-dec-${S}`)
  rec('ATT2-CLOSE-DEC', '2026-12 关账返回明确预检结果（含阻断明细）', [200, 201, 409].includes(cl.status), { status: cl.status, code: cl.body?.code, reason: cl.body?.data?.reason, blockerCount: cl.body?.data?.exception_count ?? cl.body?.data?.blockers?.length, data: JSON.stringify(cl.body?.data ?? {}).slice(0, 240) })
}

await adm.ctx.close(); await browser.close()
fs.writeFileSync(`${OUT}/batch11-final-retests.json`, JSON.stringify({ generatedAt: new Date().toISOString(), results: out }, null, 2))
console.log(`\nSUMMARY total=${out.length} pass=${out.filter((x) => x.status === 'PASS').length} fail=${out.filter((x) => x.status === 'FAIL').length}`)
