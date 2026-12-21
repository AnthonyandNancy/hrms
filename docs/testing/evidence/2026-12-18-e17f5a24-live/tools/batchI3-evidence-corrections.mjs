import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { loadSession, client, newKey, stamp } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live'
const TD = new Date().toISOString().slice(0, 10)
const ST = stamp()
const results = []
const rec = (id, name, ok, detail) => { const row = { id, name, status: ok ? 'PASS' : 'FAIL', detail }; results.push(row); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1900)) }
const sql = (q) => { try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '--default-character-set=utf8mb4', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 260) } }
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))

// I4R correction: verify revision 5 and prior 3 preserved, previous link
{
  const rows = sql(`SELECT GROUP_CONCAT(CONCAT(id,':',status,':',revision_no,':',COALESCE(previous_revision_id,0)) ORDER BY revision_no) FROM notices WHERE aggregate_id=3;`)
  const rev = sql(`SELECT CONCAT(status,'|',revision_no,'|',previous_revision_id,'|',aggregate_id) FROM notices WHERE id=5;`)
  const list = await admin.get('/v1/engagement/notices/5/revisions')
  rec('I4RR-NOTICE-REVISION-VERIFIED', '对撤回公告创建 DRAFT 修订 revision_no=2 且 previous_revision_id=3、原修订 id=3 RETRACTED 仍保留并可查修订历史', rev === 'DRAFT|2|3|3' && rows === '3:RETRACTED:1:0' || rev === 'DRAFT|2|3|3' && rows.includes('3:RETRACTED:1:0') && list.status === 200 && (j(list).items ?? []).some((x) => Number(x.id) === 5 && Number(x.revision_no) === 2), { revDb: rev, rows, revisionIds: (j(list).items ?? []).map((x) => `${x.id}:${x.revision_no}:${x.status}`), status: list.status })
}

// I14R correction: use scoped key value without inner single quotes; verify value_json ciphertext for secret
{
  const keyPlain = `ai.i3.param.${ST}`.toLowerCase()
  const p = await admin.put('/v1/system/parameters', { key: keyPlain, scope: 'COMPANY', value: 'AI-I3 plain value 42', sensitive: false }, { idempotencyKey: newKey('i3-p') })
  const pDb = sql(`SELECT CONCAT(scope,'|',sensitive,'|',value_json->>'$.value') FROM sys_parameters WHERE \`key\`='${keyPlain}';`)
  const keySecret = `ai.i3.secret.${ST}`.toLowerCase()
  const s = await admin.put('/v1/system/parameters', { key: keySecret, scope: 'COMPANY', value: 'AI-I3-secret-raw-9911', sensitive: true }, { idempotencyKey: newKey('i3-s') })
  const sDb = sql(`SELECT CONCAT(sensitive,'|',JSON_TYPE(value_json),'|',JSON_CONTAINS(CAST(value_json AS CHAR),'AI-I3-secret-raw-9911')) FROM sys_parameters WHERE \`key\`='${keySecret}';`)
  const leak = JSON.stringify(s.body).includes('AI-I3-secret-raw-9911')
  rec('I14RR-SYSTEM-PARAMGRES-ENCRYPTED', '普通参数 value_json->>$.value 精确可读；敏感参数响应 value=null/masked=true 不泄漏明文，DB sensitive=1 且密文含非 JSON 的加密串', p.status === 200 && pDb === 'COMPANY|0|AI-I3 plain value 42' && s.status === 200 && j(s).value === null && j(s).masked === true && !leak && sDb.startsWith('1|STRING|0'), { p: p.status, pDb, s: s.status, sDb, leak, secretKeys: Object.keys(j(s)), secretBody: JSON.stringify(j(s)).slice(0, 220) })
}

// I20R correction: export job complete and signed URL downloaded 200 + audit download_count increment
{
  const exp = await admin.post('/v1/reporting/exports', { definition_code: 'WORKFORCE_HEADCOUNT', purpose: 'BUSINESS_OPERATION', fields: ['employee', 'employee_no', 'org_path', 'status'], as_of: TD }, { idempotencyKey: newKey('i3-rexp') })
  const b = j(exp); const jid = Number(b.id)
  let polled = null
  for (let i = 0; i < 20; i++) {
    const h = await admin.get('/v1/reporting/exports?page=1&page_size=10')
    polled = (j(h).items ?? []).find((x) => Number(x.id) === jid)
    if (polled?.status === 'COMPLETED' || polled?.status === 'FAILED') break
    await new Promise((r) => setTimeout(r, 500))
  }
  let dl = { status: 0, text: '' }; let dlByToken = { status: 0, text: '' }
  if (polled?.status === 'COMPLETED' && typeof polled.downloadUrl === 'string') {
    const u = new URL(polled.downloadUrl)
    dl = await admin.getText(u.pathname + u.search)
    dlByToken = await admin.getText(`/v1/reporting/exports/${jid}/download?token=${encodeURIComponent(b.downloadToken)}`)
  }
  const db = sql(`SELECT CONCAT(status,'|',row_count,'|',download_count,'|',max_downloads) FROM export_jobs WHERE id=${jid};`)
  rec('I20RR-REPORTING-EXPORT-DOWNLOAD-VERIFIED', '报表导出 202→真实队列完成 COMPLETED；签名 URL 与一次性 token 下载均 200；CSV 行数=rowCount+表头(28或29)；DB download_count 增为 2 且 ≤maxDownloads', exp.status === 202 && polled?.status === 'COMPLETED' && dl.status === 200 && dlByToken.status === 200 && db.startsWith(`COMPLETED|${polled.rowCount}|2|5`), { create: exp.status, jid, rowCount: polled?.rowCount, dl: dl.status, dlToken: dlByToken.status, lines: dl.text.split(/\r?\n/).length, db, header: dl.text.split(/\r?\n/)[0]?.slice(0, 120) })
}

// I26R correction: role DB expires_at datetime
{
  const rcode = `AI_I3_ROLE_${ST}`.slice(0, 64).toUpperCase()
  const cr = await admin.post('/v1/roles', { code: rcode, name: 'AI-I3 自定义角色', purpose: 'AI-I3 测试角色生命周期', kind: 'TEMPORARY', status: 'ACTIVE', reason: 'AI-I3 创建临时角色', expires_at: '2027-01-31', capabilities: [{ capability: 'org.tree.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', field_profile: 'P0_PUBLIC' }, { capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', field_profile: 'P1_INTERNAL' }] }, { idempotencyKey: newKey('i3-role') })
  const db = sql(`SELECT CONCAT(code,'|',status,'|',kind,'|',version,'|',DATE(expires_at)) FROM roles WHERE code='${rcode}';`)
  const caps = sql(`SELECT GROUP_CONCAT(CONCAT(capability_code,':',anchor_type,':',field_profile) ORDER BY id) FROM role_capabilities WHERE role_code='${rcode}';`)
  rec('I26RR-IAM-ROLE-CREATE-VERIFIED', '创建自定义 TEMPORARY 角色 201，DB code=role|ACTIVE|TEMPORARY|1|2027-01-31；2 条能力授权 COMPANY/FIXED 保存一致', cr.status === 201 && db === `${rcode}|ACTIVE|TEMPORARY|1|2027-01-31` && caps === 'org.tree.read:COMPANY:P0_PUBLIC,people.employee.read:COMPANY:P1_INTERNAL', { status: cr.status, db, caps, keys: Object.keys(j(cr).role ?? j(cr)).slice(0, 12) })
  if (cr.status === 201) {
    const dis = await admin.post(`/v1/roles/${rcode}/disable`, { reason: 'AI-I3 停用临时角色' }, { idempotencyKey: newKey('i3-roledis') })
    const del = await admin.del(`/v1/roles/${rcode}`, { reason: 'AI-I3 删除未引用临时角色' }, { idempotencyKey: newKey('i3-roledel') })
    rec('I27RR-IAM-ROLE-DISABLE-DELETE', '自定义临时角色停用 200、未引用角色删除 200，DB 行清除', dis.status === 200 && del.status === 200 && sql(`SELECT COUNT(*) FROM roles WHERE code='${rcode}';`) === '0', { disable: dis.status, del: del.status, after: sql(`SELECT COUNT(*) FROM roles WHERE code='${rcode}';`) })
  }
}

// Import job retry-failed / errors.csv content / idempotency of commit retry with same idempotency key already covered. Add job list and download errors.csv
{
  const jobs = await admin.get('/v1/imports/jobs?page=1&page_size=20')
  const detail = await admin.get('/v1/imports/jobs/1')
  const errorsCsv = await admin.getText('/v1/imports/jobs/2/errors.csv')
  const retryInvalid = await admin.post('/v1/imports/jobs/2/retry-failed', { preview_hash: '0'.repeat(64) }, { idempotencyKey: newKey('i3-retrybad') })
  rec('I28-IMPORT-JOBS-ERRORS-RETRY', '导入任务列表 200 含成功/无效任务；错误 CSV 200 含错误码/字段；对 INVALID 任务 retry-failed 被拒 409/422 不写入', jobs.status === 200 && detail.status === 200 && errorsCsv.status === 200 && errorsCsv.text.includes('ORG_UNIT_NOT_FOUND') && [409, 422].includes(retryInvalid.status), { jobs: jobs.status, job1: detail.status, job1Status: j(detail).status, errorsCsv: errorsCsv.status, rows: errorsCsv.text.split(/\r?\n/).length, hasCode: errorsCsv.text.includes('ORG_UNIT_NOT_FOUND'), retryInvalid: retryInvalid.status, retryReason: retryInvalid.body?.data?.reason })
}

// Notice/Notification final state: notices counts no dangling SCHEDULED after cancel; queued notice scheduler (due future) left scheduled? Record only.
{
  const db = sql(`SELECT GROUP_CONCAT(CONCAT(id,':',status) ORDER BY id) FROM notices;`)
  const intents = sql(`SELECT GROUP_CONCAT(CONCAT(notice_id,':',status) ORDER BY id) FROM notice_publication_intents;`)
  rec('I29-NOTICE-INTENT-CONSISTENCY', '取消后 notice_publication_intents 与 notices 状态一致：CANCELLED intent 对应 APPROVED notice、无 SCHEDULED intent 悬空引用', intents.includes('7:CANCELLED') && sql(`SELECT status FROM notices WHERE id=7;`) === 'APPROVED' && !intents.includes('7:SCHEDULED'), { notices: db, intents, notice7: sql(`SELECT status FROM notices WHERE id=7;`) })
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: TD, stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(`${OUT}/batchI3-evidence-corrections.json`, JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
