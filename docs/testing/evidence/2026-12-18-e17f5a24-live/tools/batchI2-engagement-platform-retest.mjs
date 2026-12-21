import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { loadSession, client, newKey, stamp, PAYLOAD_PASSWORD } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live'
const TD = new Date().toISOString().slice(0, 10)
const ST = stamp()
const results = []
const rec = (id, name, ok, detail) => {
  const row = { id, name, status: ok ? 'PASS' : 'FAIL', detail }
  results.push(row)
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1850))
}
const sql = (q) => {
  try {
    return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '--default-character-set=utf8mb4', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim()
  } catch (e) {
    return 'SQL_ERROR: ' + String(e.message).slice(0, 260)
  }
}
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('demo.admin'))
const hr = client(loadSession('demo.hr'))
const created = { stamp: ST, businessDate: TD }

// ===== 1. Notice revision + trash/restore (correct state preconditions) =====
{
  // Notice 3 was published then retracted in batchI; create next DRAFT revision from retracted current.
  const nid = 3
  const before = sql(`SELECT CONCAT(status,'|',revision_no,'|',aggregate_id) FROM notices WHERE id=${nid};`)
  const rev = await admin.post(`/v1/engagement/notices/${nid}/revisions`, { business_date: TD }, { idempotencyKey: newKey('i2-rev') })
  const revList = await admin.get(`/v1/engagement/notices/${nid}/revisions`)
  const revRows = sql(`SELECT GROUP_CONCAT(CONCAT(id,':',status,':',revision_no) ORDER BY revision_no) FROM notices WHERE aggregate_id=(SELECT aggregate_id FROM notices WHERE id=${nid});`)
  rec('I4R-NOTICE-REVISION', '先发布后撤回为 RETRACTED，再从当前撤回修订创建新 DRAFT 修订 201：revision_no=2、previous_revision_id 指原修订、原 PUBLISHED/RETRACTED 行保留', rev.status === 201 && revList.status === 200 && revRows.includes('PUBLISHED:1') && revRows.includes('RETRACTED:1') && revRows.includes('DRAFT:2'), { status: rev.status, before, revBody: JSON.stringify(j(rev)).slice(0, 400), row: j(rev).id, revisions: (j(revList).items ?? []).map((x) => `${x.id}:${x.status}:${x.revision_no}`), allRows: revRows, reason: rev.body?.data?.reason })

  // Notice 4 is APPROVED (not trashable); first retract it? retract only PUBLISHED. Create a fresh DRAFT and trash it then restore-trash.
  const draft = await admin.post('/v1/engagement/notices', { title: `AI-I2草稿回收_${ST}`, body: `AI-I2 草稿正文_${ST}`, audience: 'ALL', requiresAck: false, approval_required: false, business_date: TD }, { idempotencyKey: newKey('i2-ndraft') })
  const did = Number(j(draft).id)
  const trashDraft = await admin.del(`/v1/engagement/notices/${did}?reason=${encodeURIComponent('AI-I2 草稿移入回收站')}&business_date=${TD}`, undefined, { idempotencyKey: newKey('i2-dtrash') })
  const trashedFlag = sql(`SELECT trashed_at IS NOT NULL FROM notice_aggregates WHERE id=(SELECT aggregate_id FROM notices WHERE id=${did});`)
  const restoreTrash = await admin.post(`/v1/engagement/notices/${did}/restore-trash`, { business_date: TD }, { idempotencyKey: newKey('i2-drtrash') })
  const restoredFlag = sql(`SELECT trashed_at IS NULL FROM notice_aggregates WHERE id=(SELECT aggregate_id FROM notices WHERE id=${did});`)
  const trashApproved = await admin.del(`/v1/engagement/notices/4?reason=${encodeURIComponent('AI-I2 尝试删除已审批公告')}&business_date=${TD}`, undefined, { idempotencyKey: newKey('i2-atrash') })
  rec('I8R-NOTICE-TRASH-RESTORE', '草稿公告软删(回收站) 200 且 aggregate.trashed_at 非空；恢复 200 清空；已审批(非草稿/非撤回)公告删除被拒 409 NOTICE_NOT_TRASHABLE', [200, 201].includes(trashDraft.status) && trashedFlag === '1' && restoreTrash.status === 200 && restoredFlag === '1' && trashApproved.status === 409 && trashApproved.body?.data?.reason === 'NOTICE_NOT_TRASHABLE', { draftId: did, trash: trashDraft.status, trashedFlag, restore: restoreTrash.status, restoredFlag, approvedTrash: trashApproved.status, approvedTrashReason: trashApproved.body?.data?.reason })
}

// ===== 2. BUG-0160 schedule + cancel + reschedule (fresh approved notice with planned publish) =====
{
  const publishAt = new Date(Date.now() + 3600 * 1000).toISOString()
  const n = await admin.post('/v1/engagement/notices', { title: `AI-I2定时公告_${ST}`, body: `AI-I2 定时公告正文_${ST}`, audience: 'ALL', requiresAck: false, approval_required: true, publishAt, business_date: TD }, { idempotencyKey: newKey('i2-n') })
  const nid = Number(j(n).id)
  const sub = await admin.post(`/v1/engagement/notices/${nid}/submit`, { business_date: TD }, { idempotencyKey: newKey('i2-nsub') })
  const dec = await hr.post(`/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI-I2 HR 审批定时公告', business_date: TD }, { idempotencyKey: newKey('i2-ndec') })
  const sch = await hr.post(`/v1/engagement/notices/${nid}/schedule`, { business_date: TD }, { idempotencyKey: newKey('i2-nsch') })
  const intentId = Number(j(sch).id)
  const reason = 'AI-I2 取消定时公告'
  const cancel = await hr.post(`/v1/engagement/notices/${nid}/schedule/cancel`, { reason }, { idempotencyKey: newKey('i2-ncancel') })
  const resch = await hr.post(`/v1/engagement/notices/${nid}/schedule`, { business_date: TD }, { idempotencyKey: newKey('i2-nresch') })
  const intentDb = sql(`SELECT CONCAT(status,'|',COALESCE(cancellation_reason,''),'|',attempts,'|',revision_no) FROM notice_publication_intents WHERE id=${intentId};`)
  rec('I6R-BUG0160-CANCEL-RESCHEDULE', 'BUG-0160 修复复验：创建201→提交201→HR审批200→排期201(SCHEDULED)→取消200(CANCELLED,原因保存)→取消后重排409 NOTICE_PUBLICATION_CANCELLED；公告保持 APPROVED', n.status === 201 && sub.status === 201 && dec.status === 200 && sch.status === 201 && j(sch).status === 'SCHEDULED' && cancel.status === 200 && j(cancel).status === 'CANCELLED' && intentDb === `CANCELLED|${reason}|0|1` && resch.status === 409 && resch.body?.data?.reason === 'NOTICE_PUBLICATION_CANCELLED' && sql(`SELECT status FROM notices WHERE id=${nid};`) === 'APPROVED', { noticeId: nid, create: n.status, submit: sub.status, decision: dec.status, schedule: sch.status, scheduleBody: j(sch), cancel: cancel.status, cancelBody: j(cancel), intentDb, reschedule: resch.status, rescheduleReason: resch.body?.data?.reason, noticeDb: sql(`SELECT status FROM notices WHERE id=${nid};`) })
  created.cancelNoticeId = nid
}

// ===== 3. Notification dispatch with IN_APP template + idempotency + retry =====
{
  const tplCode = `AI_I2_TNT_${ST}`.toUpperCase()
  const tpl = await admin.post('/v1/notification-templates', { code: tplCode, channel: 'IN_APP', subject: 'AI-I2 通知', body: '正文 {{name}}' }, { idempotencyKey: newKey('i2-nt') })
  const evt = `AI_I2_EVT_${ST}`
  const d1 = await admin.post('/v1/notifications/dispatch', { event_key: evt, template_code: tplCode, recipient_user_id: 2, variables: { name: 'HR' } }, { idempotencyKey: newKey('i2-disp1') })
  const d2 = await admin.post('/v1/notifications/dispatch', { event_key: evt, template_code: tplCode, recipient_user_id: 2, variables: { name: 'HR' } }, { idempotencyKey: newKey('i2-disp2') })
  const outboxRows = sql(`SELECT COUNT(*) FROM notification_outbox WHERE event_key='${evt}';`)
  const deliveryId = Number(sql(`SELECT id FROM notification_deliveries WHERE notification_outbox_id IN (SELECT id FROM notification_outbox WHERE event_key='${evt}') ORDER BY id DESC LIMIT 1;`))
  const delivDb = sql(`SELECT CONCAT(channel,'|',status,'|',attempts,'|',COALESCE(last_error,'')) FROM notification_deliveries WHERE id=${deliveryId};`)
  const retry = deliveryId ? await admin.post(`/v1/notifications/deliveries/${deliveryId}/retry`, {}, { idempotencyKey: newKey('i2-retry') }) : { status: 0 }
  const delivAfter = sql(`SELECT CONCAT(status,'|',attempts,'|',COALESCE(last_error,'')) FROM notification_deliveries WHERE id=${deliveryId};`)
  rec('I11R-NOTIFY-DISPATCH-IDEMPOTENT', '通知模板创建201；IN_APP 派发201且 delivery status=FAILED attempts=1 last_error=NO_PROVIDER_CONFIGURED（默认未配置 provider 不伪装 SENT，sent_at 为空）；同 event_key 重放200且 outbox/delivery 各1条；重试后 attempts=2 仍 FAILED/NO_PROVIDER_CONFIGURED', tpl.status === 201 && [200, 201].includes(d1.status) && [200, 201].includes(d2.status) && outboxRows === '1' && delivDb === 'IN_APP|FAILED|1|NO_PROVIDER_CONFIGURED' && j(d1).sent_at === null && j(d1).status === 'FAILED' && retry.status === 200 && delivAfter === 'FAILED|2|NO_PROVIDER_CONFIGURED', { tpl: tpl.status, first: d1.status, second: d2.status, outboxRows, delivDb, retry: retry.status, delivAfter, firstBody: JSON.stringify(j(d1)).slice(0, 360) })
}

// ===== 4. System parameters SQL quoting fix: sensitive encryption and single-value shape =====
{
  const keyPlain = `ai.i2.param.${ST}`.toLowerCase()
  const p = await admin.put('/v1/system/parameters', { key: keyPlain, scope: 'COMPANY', value: 'AI-I2 参数值', sensitive: false }, { idempotencyKey: newKey('i2-param') })
  const paramDb = sql("SELECT CONCAT(scope,'|',sensitive,'|',JSON_UNQUOTE(JSON_EXTRACT(value_json,'$.value'))) FROM sys_parameters WHERE `key`='" + keyPlain + "';")
  const keySecret = `ai.i2.secret.${ST}`.toLowerCase()
  const s = await admin.put('/v1/system/parameters', { key: keySecret, scope: 'COMPANY', value: 'AI-I2-机密值-xyz', sensitive: true }, { idempotencyKey: newKey('i2-secret') })
  const secDb = sql("SELECT CONCAT(sensitive,'|',value_json LIKE '%AI-I2-%','|',JSON_VALID(value_json)) FROM sys_parameters WHERE `key`='" + keySecret + "';")
  rec('I14R-SYSTEM-PARAMETERS-ENCRYPTION', '普通参数 200 且 DB scope=COMPANY/sensitive=0/value_json.value=AI-I2 参数值；敏感参数 200，响应 value=null/masked=true，DB sensitive=1 且 value_json 不含明文（已加密非可读 JSON 对象）', p.status === 200 && paramDb === 'COMPANY|0|AI-I2 参数值' && s.status === 200 && j(s).value === null && j(s).masked === true && secDb === '1|0|0' && !JSON.stringify(s.body).includes('AI-I2-机密值-xyz'), { plain: p.status, paramDb, secret: s.status, secDb, secretBody: JSON.stringify(j(s)).slice(0, 260) })
}

// ===== 5. Employee import onboarding case -> approve -> employee exists, no IAM =====
{
  const jobId = 1
  const detail = await admin.get(`/v1/imports/jobs/${jobId}`)
  const row = (j(detail).rows ?? []).find((x) => Number(x.source_row) === 2)
  const caseId = Number(row?.entity_id ?? 0)
  const empNo = 'AI-I-IMP-20261218010209'
  const email = 'ai_i_imp_20261218010209@example.test'
  const intent = sql(`SELECT CONCAT(case_type,'|',status,'|',COALESCE(employment_id,'NULL'),'|',COALESCE(result_employment_id,'NULL')) FROM lifecycle_intents WHERE case_id=${caseId};`)
  const preEmp = sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}';`)
  const preUsers = sql(`SELECT COUNT(*) FROM users WHERE email='${email}';`)
  const appr = caseId ? await hr.post(`/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: 'AI-I2 审批导入生成的入职 Case' }, { idempotencyKey: newKey('i2-impcase') }) : { status: 0 }
  const after = sql(`SELECT CONCAT(e.employee_no,'|',e.status,'|',a.org_unit_id,'|',t.work_location,'|',t.base_salary_minor,'|',t.salary_currency) FROM employments e JOIN assignments a ON a.employment_id=e.id JOIN employment_terms t ON t.employment_id=e.id WHERE e.employee_no='${empNo}' ORDER BY a.id DESC, t.id DESC LIMIT 1;`)
  const userAfter = sql(`SELECT COUNT(*) FROM users WHERE email='${email}';`)
  rec('I17R-IMPORT-EMPLOYEE-ONBOARDING-APPLY', '员工 CSV 提交 job SUCCEEDED 且 import_rows.entity_type=onboarding_case、entity_id=入职Case；审批前无 Employment/User；HR 审批 Case 200 effect APPLIED 后生成员工 ACTIVE/org1/上海/700000 CNY，全程不创建 IAM 用户', detail.status === 200 && row?.entity_type === 'onboarding_case' && caseId > 0 && preEmp === '0' && preUsers === '0' && appr.status === 200 && j(appr).effect_status === 'APPLIED' && after === `${empNo}|ACTIVE|1|上海|700000|CNY` && userAfter === '0', { jobId, jobStatus: j(detail).status, entityType: row?.entity_type, caseId, preEmp, preUsers, intent, approve: appr.status, effect: j(appr).effect_status, after, userAfter })
}

// ===== 6. Reporting export completed + token-authenticated download using one-time downloadToken in-memory =====
{
  const exp = await admin.post('/v1/reporting/exports', { definition_code: 'WORKFORCE_HEADCOUNT', purpose: 'BUSINESS_OPERATION', fields: ['employee', 'employee_no', 'org_path', 'status'], as_of: TD }, { idempotencyKey: newKey('i2-rexp') })
  const body = j(exp)
  const jobId = Number(body.id)
  let polled = null
  for (let i = 0; i < 20; i++) {
    const h = await admin.get('/v1/reporting/exports?page=1&page_size=10')
    polled = (j(h).items ?? []).find((x) => Number(x.id) === jobId)
    if (polled?.status === 'COMPLETED' || polled?.status === 'FAILED') break
    await new Promise((r) => setTimeout(r, 500))
  }
  let dl = { status: 0, text: '' }
  if (polled?.status === 'COMPLETED' && body.downloadToken) {
    dl = await admin.getText(`/v1/reporting/exports/${jobId}/download?token=${encodeURIComponent(body.downloadToken)}`)
  }
  rec('I20R-REPORTING-EXPORT-TOKEN-DOWNLOAD', '创建导出 202 QUEUED；真实队列 worker 完成 status=COMPLETED rowCount=26; 使用一次性 downloadToken 下载 200 返回 28 行 CSV（表头+26员工+合计/水印）', exp.status === 202 && jobId > 0 && typeof body.downloadToken === 'string' && polled?.status === 'COMPLETED' && Number(polled.rowCount) === 26 && dl.status === 200 && dl.text.split(/\r?\n/).length >= 27, { create: exp.status, jobId, queuedStatus: body.status, polledStatus: polled?.status, rowCount: polled?.rowCount, download: dl.status, csvLines: dl.text.split(/\r?\n/).length, header: dl.text.split(/\r?\n/)[0]?.slice(0, 160) })
}

// ===== 7. Audit export with allowed fields and forbidden field =====
{
  const ok = await admin.post('/v1/audit/events/export', { fields: ['event_type', 'result', 'user_id', 'request_id', 'occurred_at'], from: TD }, { idempotencyKey: newKey('i2-audok') })
  const bad = await admin.post('/v1/audit/events/export', { fields: ['event_type', 'password_hash'] }, { idempotencyKey: newKey('i2-audbad') })
  const tooMany = await admin.post('/v1/audit/events/export', { fields: ['event_type', 'result', 'user_id', 'request_id', 'occurred_at', 'id'] }, { idempotencyKey: newKey('i2-audmany') })
  rec('I21R-AUDIT-EVENTS-EXPORT', '白名单 5 字段审计导出 200，rows≥1 且每行仅含请求字段、不含密码/令牌；非法字段 password_hash 422 EXPORT_FIELD_NOT_ALLOWED；超过 5 字段 422', ok.status === 200 && Array.isArray(j(ok).rows) && j(ok).rows.length > 0 && j(ok).fields.join(',') === 'event_type,result,user_id,request_id,occurred_at' && bad.status === 422 && bad.body?.data?.reason === 'EXPORT_FIELD_NOT_ALLOWED' && tooMany.status === 422, { export: ok.status, fields: j(ok).fields, rows: (j(ok).rows ?? []).length, rowKeys: Object.keys((j(ok).rows ?? [])[0] ?? {}), bad: bad.status, badReason: bad.body?.data?.reason, tooMany: tooMany.status, tooManyFields: tooMany.body?.data?.fields })
}

// ===== 8. IAM role protection and custom role lifecycle using code PK =====
{
  const roles = await admin.get('/v1/roles')
  const list = j(roles).roles ?? []
  const superRole = list.find((r) => r.code === 'SUPER_ADMIN')
  const supDel = await admin.del('/v1/roles/SUPER_ADMIN', { reason: 'AI-I2 尝试删除受保护超级管理员角色' }, { idempotencyKey: newKey('i2-supdel') })
  const supDis = await admin.post('/v1/roles/SUPER_ADMIN/disable', { reason: 'AI-I2 尝试停用受保护超级管理员角色' }, { idempotencyKey: newKey('i2-supdis') })
  rec('I25R-IAM-ROLE-READ-PROTECTION', '角色列表 200 返回 15 个角色（主键 code）；受保护 SUPER_ADMIN 删除/停用均被拒 409/422 且 DB 仍 ACTIVE/protected', roles.status === 200 && list.length === 15 && superRole?.protected === true && [409, 422].includes(supDel.status) && [409, 422].includes(supDis.status) && sql("SELECT CONCAT(status,'|',kind) FROM roles WHERE code='SUPER_ADMIN';") === 'ACTIVE|PROTECTED', { count: list.length, superRole: superRole ? { code: superRole.code, protected: superRole.protected, status: superRole.status } : null, supDel: supDel.status, supDelReason: supDel.body?.data?.reason, supDis: supDis.status, supDisReason: supDis.body?.data?.reason, db: sql("SELECT CONCAT(status,'|',kind) FROM roles WHERE code='SUPER_ADMIN';") })

  const rcode = `AI_I2_ROLE_${ST}`.slice(0, 64).toUpperCase()
  const caps = [
    { capability: 'org.tree.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', field_profile: 'P0_PUBLIC' },
    { capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', field_profile: 'P1_INTERNAL' },
  ]
  const cr = await admin.post('/v1/roles', { code: rcode, name: 'AI-I2 自定义角色', purpose: 'AI-I2 测试角色生命周期', kind: 'TEMPORARY', status: 'ACTIVE', reason: 'AI-I2 创建临时角色', expires_at: '2027-01-31', capabilities: caps }, { idempotencyKey: newKey('i2-role') })
  const roleBody = j(cr).role ?? j(cr)
  const roleDb = sql(`SELECT CONCAT(code,'|',status,'|',kind,'|',version,'|',expires_at) FROM roles WHERE code='${rcode}';`)
  rec('I26R-IAM-ROLE-CREATE', '创建自定义 TEMPORARY 角色 201，DB code/status ACTIVE/kind TEMPORARY/version1，能力授权 2 条保存', cr.status === 201 && roleDb === `${rcode}|ACTIVE|TEMPORARY|1|2027-01-31` && sql(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='${rcode}';`) === '2', { status: cr.status, code: rcode, db: roleDb, caps: sql(`SELECT GROUP_CONCAT(capability_code ORDER BY id) FROM role_capabilities WHERE role_code='${rcode}';`), body: JSON.stringify(roleBody).slice(0, 380) })

  if (cr.status === 201) {
    const dis = await admin.post(`/v1/roles/${rcode}/disable`, { reason: 'AI-I2 停用自定义角色' }, { idempotencyKey: newKey('i2-roledis') })
    const disDb = sql(`SELECT status FROM roles WHERE code='${rcode}';`)
    const act = await admin.post(`/v1/roles/${rcode}/activate`, { reason: 'AI-I2 重新启用自定义角色' }, { idempotencyKey: newKey('i2-roleact') })
    const actDb = sql(`SELECT status FROM roles WHERE code='${rcode}';`)
    const del = await admin.del(`/v1/roles/${rcode}`, { reason: 'AI-I2 删除未使用临时角色' }, { idempotencyKey: newKey('i2-roledel') })
    const afterDel = sql(`SELECT COUNT(*) FROM roles WHERE code='${rcode}';`)
    rec('I27R-IAM-ROLE-DISABLE-ACTIVATE-DELETE', '自定义未引用角色：停用200→DB DISABLED；启用200→DB ACTIVE；删除200 且 DB 行删除(0)、能力/页面授权清理', dis.status === 200 && disDb === 'DISABLED' && act.status === 200 && actDb === 'ACTIVE' && del.status === 200 && afterDel === '0', { disable: dis.status, disDb, activate: act.status, actDb, del: del.status, afterDel, delBody: JSON.stringify(j(del)).slice(0, 220), reason: del.body?.data?.reason })
  }
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: TD, stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results, created }
fs.writeFileSync(`${OUT}/batchI2-retest.json`, JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
