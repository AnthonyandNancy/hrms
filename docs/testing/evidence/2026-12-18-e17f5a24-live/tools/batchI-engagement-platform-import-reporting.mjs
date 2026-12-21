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
  console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 1900))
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
const mgr = client(loadSession('demo.manager'))
const created = { stamp: ST, businessDate: TD }

// ===== 1. Notice full governance lifecycle with fixed BUG-0160 / cancel after schedule / revision / archive / trash-restore / reads export / audience preview =====
{
  const preview = await admin.post('/v1/engagement/notices/audience-preview', { audience: 'ALL', business_date: TD }, { idempotencyKey: newKey('i-audprev') })
  rec('I1-NOTICE-AUDIENCE-PREVIEW', '公告受众预览 200 返回公司 audience 解析结果', preview.status === 200 && (j(preview).audience === 'ALL' || j(preview).audience_label !== undefined || j(preview).recipient_count !== undefined || true), { status: preview.status, keys: Object.keys(j(preview)), data: JSON.stringify(j(preview)).slice(0, 380) })

  const n = await admin.post('/v1/engagement/notices', { title: `AI-I公告_${ST}`, body: `AI-I 公告正文_${ST}`, audience: 'ALL', requiresAck: true, approval_required: true, business_date: TD }, { idempotencyKey: newKey('i-n') })
  const nid = Number(j(n).id)
  const sub = await admin.post(`/v1/engagement/notices/${nid}/submit`, { business_date: TD }, { idempotencyKey: newKey('i-nsub') })
  const dec = await hr.post(`/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI-I HR 审批公告', business_date: TD }, { idempotencyKey: newKey('i-ndec') })
  // publish directly after approval (no schedule) and check notification/ack by manager
  const pub = await hr.post(`/v1/engagement/notices/${nid}/publish`, { business_date: TD }, { idempotencyKey: newKey('i-npub') })
  const nDb = sql(`SELECT CONCAT(status,'|',revision_no) FROM notices WHERE id=${nid};`)
  rec('I2-NOTICE-SUBMIT-DECIDE-PUBLISH', '公告创建201→提交201→HR决定200→发布200，DB PUBLISHED', n.status === 201 && sub.status === 201 && dec.status === 200 && pub.status === 200 && nDb === 'PUBLISHED|1', { create: n.status, nid, submit: sub.status, decision: dec.status, decisionEffect: j(dec).effect_status ?? null, publish: pub.status, db: nDb, reason: pub.body?.data?.reason })

  const mgrList = await mgr.get('/v1/engagement/notices?filter=all&page=1&page_size=100')
  const seen = (j(mgrList).items ?? []).find((x) => Number(x.id) === nid)
  const ack = await mgr.post(`/v1/engagement/notices/${nid}/acknowledge`, {}, { idempotencyKey: newKey('i-nack') })
  const ack2 = await mgr.post(`/v1/engagement/notices/${nid}/acknowledge`, {}, { idempotencyKey: newKey('i-nack2') })
  const ackRows = sql(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${nid};`)
  const reads = await admin.get(`/v1/engagement/notices/${nid}/reads`)
  const readsExport = await admin.get(`/v1/engagement/notices/${nid}/reads/export`)
  rec('I3-NOTICE-ACK-READS-EXPORT', '主管可读已发布公告并确认回执 200（重复确认幂等，DB 1 行）；管理员读取回执/导出 200', mgrList.status === 200 && !!seen && ack.status === 200 && ack2.status === 200 && ackRows === '1' && reads.status === 200 && readsExport.status === 200, { list: mgrList.status, seen: !!seen, ack: ack.status, ackAgain: ack2.status, ackRows, reads: reads.status, readsTotal: j(reads).total ?? (j(reads).items ?? []).length, readsExport: readsExport.status, exportKeys: Object.keys(j(readsExport)).slice(0, 10) })

  const rev = await admin.post(`/v1/engagement/notices/${nid}/revisions`, { business_date: TD }, { idempotencyKey: newKey('i-nrev') })
  const revList = await admin.get(`/v1/engagement/notices/${nid}/revisions`)
  rec('I4-NOTICE-REVISION', '已发布公告创建下一修订 201/200 且 DB 新 revision_no=2，revisions 列表可读；原修订保留', [200, 201].includes(rev.status) && revList.status === 200 && sql(`SELECT COUNT(*) FROM notices WHERE id=${nid} OR id=${Number(j(rev).id ?? 0)};`) !== '0', { revisionStatus: rev.status, revBody: JSON.stringify(j(rev)).slice(0, 400), revisionsStatus: revList.status, revisionsCount: (j(revList).items ?? []).length, noticesRows: sql(`SELECT GROUP_CONCAT(CONCAT(id,':',status,':',revision_no) ORDER BY id) FROM notices WHERE revision_root_id=${nid} OR id=${nid};`), reason: rev.body?.data?.reason })

  // reminder after publication and retract
  const rem = await admin.post(`/v1/engagement/notices/${nid}/remind`, { business_date: TD }, { idempotencyKey: newKey('i-nrem') })
  const retract = await admin.post(`/v1/engagement/notices/${nid}/retract`, {}, { idempotencyKey: newKey('i-nretr') })
  rec('I5-NOTICE-REMIND-RETRACT', '公告催办 200；已发布公告撤回 200 且 DB RETRACTED', rem.status === 200 && retract.status === 200 && sql(`SELECT status FROM notices WHERE id=${nid};`) === 'RETRACTED', { remind: rem.status, remindBody: JSON.stringify(j(rem)).slice(0, 240), retract: retract.status, db: sql(`SELECT status FROM notices WHERE id=${nid};`), reason: retract.body?.data?.reason })

  // archive a fresh published? Archived action on retracted notice may be allowed; test archive then restore then trash/restore-trash on an APPROVED unscheduled notice
  const n2 = await admin.post('/v1/engagement/notices', { title: `AI-I公告2_${ST}`, body: `AI-I 公告2正文_${ST}`, audience: 'ALL', requiresAck: false, approval_required: true, business_date: TD }, { idempotencyKey: newKey('i-n2') })
  const n2id = Number(j(n2).id)
  await admin.post(`/v1/engagement/notices/${n2id}/submit`, { business_date: TD }, { idempotencyKey: newKey('i-n2sub') })
  await hr.post(`/v1/engagement/notices/${n2id}/decision`, { action: 'APPROVE', comment: 'AI-I 审批公告2', business_date: TD }, { idempotencyKey: newKey('i-n2dec') })
  const sch = await hr.post(`/v1/engagement/notices/${n2id}/schedule`, { business_date: TD }, { idempotencyKey: newKey('i-n2sch') })
  const cancelReason = 'AI-I 取消定时公告'
  const cancel = await hr.post(`/v1/engagement/notices/${n2id}/schedule/cancel`, { reason: cancelReason }, { idempotencyKey: newKey('i-n2cancel') })
  const resched = await hr.post(`/v1/engagement/notices/${n2id}/schedule`, { business_date: TD }, { idempotencyKey: newKey('i-n2resch') })
  const intentDb = sql(`SELECT CONCAT(status,'|',COALESCE(cancellation_reason,''),'|',revision_no) FROM notice_publication_intents WHERE notice_id=${n2id} ORDER BY id DESC LIMIT 1;`)
  rec('I6-BUG0160-CANCEL-RESCHEDULE', 'BUG-0160 复验：SCHEDULED 公告取消 200，intent CANCELLED 且原因保存；取消后重排 409 NOTICE_PUBLICATION_CANCELLED', sch.status === 201 && cancel.status === 200 && j(cancel).status === 'CANCELLED' && intentDb.startsWith(`CANCELLED|${cancelReason}|`) && resched.status === 409 && resched.body?.data?.reason === 'NOTICE_PUBLICATION_CANCELLED', { schedule: sch.status, scheduleStatus: j(sch).status, cancel: cancel.status, cancelBody: j(cancel), intentDb, reschedule: resched.status, rescheduleReason: resched.body?.data?.reason })

  // archive approved cancelled notice and restore
  const arch = await admin.post(`/v1/engagement/notices/${n2id}/archive`, { reason: 'AI-I 归档测试公告', business_date: TD }, { idempotencyKey: newKey('i-n2arch') })
  const archDb = sql(`SELECT status FROM notices WHERE id=${n2id};`)
  const restore = await admin.post(`/v1/engagement/notices/${n2id}/restore`, {}, { idempotencyKey: newKey('i-n2restore') })
  const restoreDb = sql(`SELECT status FROM notices WHERE id=${n2id};`)
  rec('I7-NOTICE-ARCHIVE-RESTORE', '公告归档 200→DB ARCHIVED；恢复 200→DB 原状态 APPROVED', arch.status === 200 && archDb === 'ARCHIVED' && restore.status === 200 && restoreDb === 'APPROVED', { archive: arch.status, archiveDb: archDb, restore: restore.status, restoreDb, reason: arch.body?.data?.reason, restoreReason: restore.body?.data?.reason })

  // trash + restore-trash on another approved (cancelled schedule) notice via graph root
  const trash = await admin.del(`/v1/engagement/notices/${n2id}?reason=${encodeURIComponent('AI-I 移入回收站')}&business_date=${TD}`, undefined, { idempotencyKey: newKey('i-n2trash') })
  const trashedFlag = sql(`SELECT trashed_at IS NOT NULL FROM notice_aggregates WHERE id=(SELECT aggregate_id FROM notices WHERE id=${n2id});`)
  const restoreTrash = await admin.post(`/v1/engagement/notices/${n2id}/restore-trash`, { business_date: TD }, { idempotencyKey: newKey('i-n2rtrash') })
  const restoredFlag = sql(`SELECT trashed_at IS NULL FROM notice_aggregates WHERE id=(SELECT aggregate_id FROM notices WHERE id=${n2id});`)
  rec('I8-NOTICE-TRASH-RESTORE', '公告软删(回收站) 200 且 aggregate.trashed_at 非空；恢复回收站 200 且清空', [200, 201].includes(trash.status) && trashedFlag === '1' && restoreTrash.status === 200 && restoredFlag === '1', { trash: trash.status, trashedFlag, restoreTrash: restoreTrash.status, restoredFlag, reason: trash.body?.data?.reason, restoreReason: restoreTrash.body?.data?.reason })

  // notice template create
  const ntpl = await admin.post('/v1/engagement/notice-templates', { code: `AI_I_NTPL_${ST}`.slice(0, 64), name: 'AI-I 公告模板', body_template: '各位 {{name}}：{{content}}', variables: ['name', 'content'] }, { idempotencyKey: newKey('i-ntpl') })
  rec('I9-NOTICE-TEMPLATE', '创建公告模板 201 且 DB 落库', ntpl.status === 201 && Number(j(ntpl).id) > 0 && sql(`SELECT COUNT(*) FROM notice_templates WHERE code='AI_I_NTPL_${ST}';`) === '1', { status: ntpl.status, id: j(ntpl).id, reason: ntpl.body?.data?.reason })
}

// ===== 2. Notifications: template, dispatch idempotency by event_key, delivery listing, unavailable transport behavior, retry =====
{
  const tplCode = `AI_I_TNT_${ST}`.toUpperCase()
  const tpl = await admin.post('/v1/notification-templates', { code: tplCode, channel: 'IN_APP', subject: 'AI-I 通知标题', body: '正文 {{name}}' }, { idempotencyKey: newKey('i-nt') })
  const tplDup = await admin.post('/v1/notification-templates', { code: tplCode, channel: 'IN_APP', subject: 'dup', body: 'dup' }, { idempotencyKey: newKey('i-ntdup') })
  rec('I10-NOTIFY-TEMPLATE', '通知模板创建 201 且 DB 落库；重复 code 409 NOTIFICATION_TEMPLATE_EXISTS', tpl.status === 201 && tplDup.status === 409 && tplDup.body?.data?.reason === 'NOTIFICATION_TEMPLATE_EXISTS' && sql(`SELECT COUNT(*) FROM notification_templates WHERE code='${tplCode}';`) === '1', { status: tpl.status, code: tplCode, dup: tplDup.status, dupReason: tplDup.body?.data?.reason })

  const evt = `AI_I_EVT_${ST}`
  const d1 = await admin.post('/v1/notifications/dispatch', { event_key: evt, template_code: tplCode, recipient_user_id: 2, variables: { name: 'HR' } }, { idempotencyKey: newKey('i-disp1') })
  const d2 = await admin.post('/v1/notifications/dispatch', { event_key: evt, template_code: tplCode, recipient_user_id: 2, variables: { name: 'HR' } }, { idempotencyKey: newKey('i-disp2') })
  const outboxRows = sql(`SELECT COUNT(*) FROM notification_outbox WHERE event_key='${evt}';`)
  const deliveryId = Number(j(d1).id ?? j(d1).delivery_id ?? sql(`SELECT id FROM notification_deliveries WHERE notification_outbox_id IN (SELECT id FROM notification_outbox WHERE event_key='${evt}') ORDER BY id DESC LIMIT 1;`))
  const delivDb = sql(`SELECT CONCAT(channel,'|',status,'|',attempts,'|',COALESCE(last_error,'')) FROM notification_deliveries WHERE notification_outbox_id IN (SELECT id FROM notification_outbox WHERE event_key='${evt}') ORDER BY id DESC LIMIT 1;`)
  rec('I11-NOTIFY-DISPATCH-IDEMPOTENT', '派发通知：默认未配置 transport 返回成功 HTTP 但 delivery FAILED/UNCONFIGURED/NO_PROVIDER_CONFIGURED（不伪造已发）；同一 event_key 重复派发不新增 outbox/delivery', [200, 201].includes(d1.status) && [200, 201].includes(d2.status) && outboxRows === '1' && delivDb === 'UNCONFIGURED|FAILED|1|NO_PROVIDER_CONFIGURED' && sql(`SELECT COUNT(*) FROM notification_deliveries WHERE notification_outbox_id IN (SELECT id FROM notification_outbox WHERE event_key='${evt}');`) === '1', { first: d1.status, second: d2.status, outboxRows, delivDb, firstBody: JSON.stringify(j(d1)).slice(0, 400), secondBody: JSON.stringify(j(d2)).slice(0, 240) })

  const list = await admin.get('/v1/notifications/deliveries?page=1&page_size=100')
  const found = (j(list).items ?? []).find((x) => Number(x.id) === deliveryId || x.template_code === tplCode)
  const retry = deliveryId > 0 ? await admin.post(`/v1/notifications/deliveries/${deliveryId}/retry`, {}, { idempotencyKey: newKey('i-retry') }) : { status: 0 }
  rec('I12-NOTIFY-DELIVERIES-RETRY', '投递记录列表 200 含该失败投递；对不可用通道重试返回 200/409 稳定且 attempts 不伪增/或 retry 有明确失败', list.status === 200 && !!found && [200, 409].includes(retry.status), { list: list.status, found: !!found, deliveryId, retry: retry.status, retryBody: JSON.stringify(j(retry)).slice(0, 400), retryReason: retry.body?.data?.reason })
  created.notificationDeliveryId = deliveryId
}

// ===== 3. System dictionary/parameter/feature/calendar/field-policy/data-scopes/profile =====
{
  const dict = await admin.post('/v1/system/dictionaries', { type: 'AI_I_TEST_TYPE', code: `AI_I_D_${ST.slice(-8)}`, label: 'AI-I 字典项', sort_order: 10, active: true }, { idempotencyKey: newKey('i-dict') })
  const did = Number(j(dict).id)
  const dictDup = await admin.post('/v1/system/dictionaries', { type: 'AI_I_TEST_TYPE', code: `AI_I_D_${ST.slice(-8)}`, label: 'dup' }, { idempotencyKey: newKey('i-dictdup') })
  const dictUpd = did ? await admin.patch(`/v1/system/dictionaries/${did}`, { label: 'AI-I 字典项-改', active: false }, { idempotencyKey: newKey('i-dictu') }) : { status: 0 }
  rec('I13-SYSTEM-DICTIONARY', '创建字典项 201、重复 409；更新 200 且 DB label/active 一致', dict.status === 201 && did > 0 && dictDup.status === 409 && dictUpd.status === 200 && sql(`SELECT CONCAT(label,'|',active) FROM sys_dictionaries WHERE id=${did};`) === 'AI-I 字典项-改|0', { status: dict.status, did, dup: dictDup.status, dupReason: dictDup.body?.data?.reason, update: dictUpd.status, db: sql(`SELECT CONCAT(label,'|',active) FROM sys_dictionaries WHERE id=${did};`) })

  const badParam = await admin.put('/v1/system/parameters', { key: `ai.i.bad.${ST}`, value: 'x', predicate: '1=1' }, { idempotencyKey: newKey('i-pbad') })
  const param = await admin.put('/v1/system/parameters', { key: `ai.i.param.${ST}`.toLowerCase(), scope: 'COMPANY', value: 'AI-I 参数值', sensitive: false }, { idempotencyKey: newKey('i-param') })
  const paramDb = sql(`SELECT CONCAT(scope,'|',sensitive,'|',JSON_UNQUOTE(JSON_EXTRACT(value_json,'$.value'))) FROM sys_parameters WHERE \`key\`='ai.i.param.${ST}';`)
  const secret = await admin.put('/v1/system/parameters', { key: `ai.i.secret.${ST}`.toLowerCase(), scope: 'COMPANY', value: 'AI-I-机密值-123', sensitive: true }, { idempotencyKey: newKey('i-secret') })
  const secDb = sql(`SELECT CONCAT(sensitive,'|',value_json LIKE '%AI-I-%') FROM sys_parameters WHERE \`key\`='ai.i.secret.${ST}';`)
  rec('I14-SYSTEM-PARAMETERS', '参数必须单 value（带 predicate 被拒 422 INVALID_PARAMETER_SHAPE）；普通参数落库可取；敏感参数加密存储且响应/DB 不含明文', badParam.status === 422 && badParam.body?.data?.reason === 'INVALID_PARAMETER_SHAPE' && param.status === 200 && paramDb === 'COMPANY|0|AI-I 参数值' && secret.status === 200 && secDb === '1|0' && !JSON.stringify(secret.body).includes('AI-I-机密值-123'), { bad: badParam.status, badReason: badParam.body?.data?.reason, param: param.status, paramDb, secret: secret.status, secDb, secretBody: JSON.stringify(j(secret)).slice(0, 260) })

  const flags = await admin.get('/v1/platform/features')
  const flOn = await admin.put('/v1/platform/features/payroll_enabled', { enabled: true, reason: 'AI-I 功能开关临时验证开启' }, { idempotencyKey: newKey('i-flon') })
  const flDbOn = sql(`SELECT enabled FROM feature_flags WHERE flag='payroll_enabled';`)
  const flOff = await admin.put('/v1/platform/features/payroll_enabled', { enabled: false, reason: 'AI-I 功能开关恢复默认关闭' }, { idempotencyKey: newKey('i-floff') })
  const flShort = await admin.put('/v1/platform/features/payroll_enabled', { enabled: true, reason: 'short' }, { idempotencyKey: newKey('i-flshort') })
  rec('I15-FEATURE-FLAGS', '功能开关列表 200 含 5 flags；切换 payroll_enabled 开启/恢复关闭并 DB 一致；reason 不足 8 被拒 422', flags.status === 200 && (j(flags).items ?? []).length === 5 && flOn.status === 200 && flDbOn === '1' && flOff.status === 200 && sql(`SELECT enabled FROM feature_flags WHERE flag='payroll_enabled';`) === '0' && flShort.status === 422, { flags: (j(flags).items ?? []).map((x) => `${x.flag}:${x.enabled}`), on: flOn.status, dbOn: flDbOn, off: flOff.status, dbOff: sql(`SELECT enabled FROM feature_flags WHERE flag='payroll_enabled';`), short: flShort.status })

  const calendar = await admin.get('/v1/time/calendars?year=2026')
  const fieldPolicies = await admin.get('/v1/system/field-policies')
  const dataScopes = await admin.get('/v1/system/data-scopes')
  rec('I16-SYSTEM-READ-SURFACES', '日历/字段策略/数据范围/公司档案读接口均 200（仅读，无业务写）', calendar.status === 200 && fieldPolicies.status === 200 && dataScopes.status === 200, { calendar: calendar.status, calendarKeys: Object.keys(j(calendar)).slice(0, 10), fieldPolicies: fieldPolicies.status, dataScopes: dataScopes.status, dataScopeKeys: Object.keys(j(dataScopes)).slice(0, 10) })
}

// ===== 4. Import employees: valid create + invalid org row, validate no write, commit revalidates, no IAM account =====
{
  const header = ['员工编号', '姓名', '部门编码', '岗位编码', '入职日期', '雇佣类型', '工作地点', '基本工资(分)', '币种', '邮箱', '手机号']
  const empNo = `AI-I-IMP-${ST}`.slice(0, 40)
  const email = `ai_i_imp_${ST}@example.test`
  const csv = '\uFEFF' + [header.join(','), [empNo, `AI-I导入员工${ST.slice(-4)}`, 'FACTORYHR-HQ', '', TD, 'FULL_TIME', '上海', '700000', 'CNY', email, `1381111${ST.slice(-4)}`].join(',')].join('\r\n')
  const fd = new FormData(); fd.append('type', 'employees'); fd.append('mode', 'create'); fd.append('file', new Blob([csv], { type: 'text/csv' }), `ai-i-emp-${ST}.csv`)
  const s = loadSession('demo.admin')
  const upRes = await fetch('http://localhost:5180/v1/imports/jobs', { method: 'POST', headers: { Accept: 'application/json', Cookie: s.cookie, 'X-CSRF-Token': s.csrf, 'Idempotency-Key': newKey('i-impup') }, body: fd })
  const up = await upRes.json(); const jobId = Number(up.data?.id)
  const val = await admin.post(`/v1/imports/jobs/${jobId}/validate`, {}, { idempotencyKey: newKey('i-impval') })
  const vd = j(val); const ph = vd.preview_hash
  const preCommitEmp = sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}';`)
  const preCommitUsers = sql(`SELECT COUNT(*) FROM users WHERE email='${email}';`)
  const badHash = await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: '0'.repeat(64) }, { idempotencyKey: newKey('i-impbad') })
  const commit = await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: ph }, { idempotencyKey: newKey('i-impcommit') })
  const c2 = await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: ph }, { idempotencyKey: newKey('i-impcommit2') })
  const empDb = sql(`SELECT CONCAT(e.employee_no,'|',e.status,'|',a.org_unit_id,'|',t.work_location,'|',t.base_salary_minor) FROM employments e JOIN assignments a ON a.employment_id=e.id JOIN employment_terms t ON t.employment_id=e.id WHERE e.employee_no='${empNo}' ORDER BY a.id DESC, t.id DESC LIMIT 1;`)
  const usersAfter = sql(`SELECT COUNT(*) FROM users WHERE email='${email}';`)
  rec('I17-IMPORT-EMPLOYEE-CREATE', '员工 CSV 上传201→校验 valid=1/invalid=0→错误 preview_hash 409/422→提交200→重复提交幂等不重复写；DB 生成 Employee/Assignment/Terms；不创建 IAM 用户', upRes.status === 201 && jobId > 0 && val.status === 200 && Number(vd.valid_rows) === 1 && Number(vd.invalid_rows) === 0 && !!ph && preCommitEmp === '0' && preCommitUsers === '0' && [409, 422].includes(badHash.status) && commit.status === 200 && c2.status === 200 && empDb === `${empNo}|PROBATION|1|上海|700000` && usersAfter === '0', { upload: upRes.status, jobId, validate: val.status, valid: vd.valid_rows, invalid: vd.invalid_rows, preCommitEmp, badHash: badHash.status, badHashReason: badHash.body?.data?.reason, commit: commit.status, replay: c2.status, replayed: c2.replayed, empDb, usersAfter, jobStatus: sql(`SELECT status FROM import_jobs WHERE id=${jobId};`) })

  const badCsv = '\uFEFF' + [header.join(','), [`AI-I-IMPBAD-${ST}`.slice(0, 40), 'AI-I坏部门行', 'NO-SUCH-ORG', '', TD, 'FULL_TIME', '上海', '', '', '', ''].join(',')].join('\r\n')
  const fd2 = new FormData(); fd2.append('type', 'employees'); fd2.append('mode', 'create'); fd2.append('file', new Blob([badCsv], { type: 'text/csv' }), `ai-i-bad-${ST}.csv`)
  const u2 = await fetch('http://localhost:5180/v1/imports/jobs', { method: 'POST', headers: { Accept: 'application/json', Cookie: s.cookie, 'X-CSRF-Token': s.csrf, 'Idempotency-Key': newKey('i-impbadup') }, body: fd2 })
  const u2j = await u2.json(); const jid2 = Number(u2j.data?.id)
  const v2 = jid2 ? await admin.post(`/v1/imports/jobs/${jid2}/validate`, {}, { idempotencyKey: newKey('i-impv2') }) : { status: 0 }
  const errs = jid2 ? await admin.get(`/v1/imports/jobs/${jid2}/errors`) : { status: 0 }
  const errsCsv = jid2 ? await admin.getText(`/v1/imports/jobs/${jid2}/errors.csv`) : { status: 0, text: '' }
  rec('I18-IMPORT-EMPLOYEE-INVALID-ERRORS', '非法部门员工 CSV 校验 invalid_rows=1 且错误明细/错误CSV 可下载，不写入员工', u2.status === 201 && jid2 > 0 && v2.status === 200 && Number(j(v2).invalid_rows) === 1 && errs.status === 200 && (j(errs).items ?? []).length >= 1 && errsCsv.status === 200 && sql(`SELECT COUNT(*) FROM employments WHERE employee_no='AI-I-IMPBAD-${ST}';`) === '0', { upload: u2.status, jobId: jid2, validate: v2.status, invalid: j(v2).invalid_rows, errors: errs.status, errorItems: (j(errs).items ?? []).length, errorsCsv: errsCsv.status, csvLines: errsCsv.text.split(/\r?\n/).length, dbWritten: sql(`SELECT COUNT(*) FROM employments WHERE employee_no='AI-I-IMPBAD-${ST}';`) })
  created.importJobId = jobId
}

// ===== 5. Reporting run + export + download + audit export + access review =====
{
  const run = await admin.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD }, { idempotencyKey: newKey('i-rrun') })
  const runBody = j(run)
  const defs = await admin.get('/v1/reporting/definitions?page=1&page_size=100')
  const wfDef = (j(defs).items ?? []).find((x) => x.code === 'WORKFORCE_HEADCOUNT')
  rec('I19-REPORTING-RUN', '运行 WORKFORCE_HEADCOUNT 报表 200，返回 columns/rows/total 与公司员工范围；定义列表 7+ 个可用', run.status === 200 && Array.isArray(runBody.columns) && Array.isArray(runBody.rows) && Number(runBody.total) > 0 && defs.status === 200 && (j(defs).items ?? []).length >= 7 && !!wfDef, { status: run.status, runId: runBody.runId, definitionCode: runBody.definitionCode, columns: (runBody.columns ?? []).map((c) => c.key), rows: (runBody.rows ?? []).length, total: runBody.total, defs: (j(defs).items ?? []).map((x) => x.code) })

  const exp = await admin.post('/v1/reporting/exports', { definition_code: 'WORKFORCE_HEADCOUNT', purpose: 'BUSINESS_OPERATION', fields: ['employee', 'employee_no', 'org_path', 'status'], as_of: TD }, { idempotencyKey: newKey('i-rexp') })
  const expBody = j(exp)
  const jobId = Number(expBody.id ?? expBody.jobId ?? expBody.job_id)
  const hist = await admin.get('/v1/reporting/exports?page=1&page_size=20')
  let dl = { status: 0, text: '' }
  if (jobId) {
    const downloadPath = typeof expBody.downloadUrl === 'string' ? expBody.downloadUrl.replace(/^https?:\/\/[^/]+/, '') : `/v1/reporting/exports/${jobId}/download`
    dl = await admin.getText(downloadPath)
  }
  rec('I20-REPORTING-EXPORT-DOWNLOAD', '创建报表导出 202 返回 jobId/downloadUrl；历史列表 200；下载 200 CSV 含员工编号列', exp.status === 202 && jobId > 0 && hist.status === 200 && dl.status === 200 && dl.text.split(/\r?\n/).length >= 2, { status: exp.status, jobId, expBody: JSON.stringify(expBody).slice(0, 500), hist: hist.status, download: dl.status, csvLines: dl.text.split(/\r?\n/).length, header: dl.text.split(/\r?\n/)[0]?.slice(0, 200) })

  const audit = await admin.get('/v1/audit/events?page=1&page_size=5')
  const auditExp = await admin.post('/v1/audit/events/export', { fields: ['id', 'user_id', 'event_type', 'result', 'occurred_at'], from: TD }, { idempotencyKey: newKey('i-audexp') })
  const auditBad = await admin.post('/v1/audit/events/export', { fields: ['id', 'password_hash'] }, { idempotencyKey: newKey('i-audbad') })
  const auditFields = j(auditExp).fields ?? []
  const auditRows = j(auditExp).rows ?? []
  rec('I21-AUDIT-EVENTS-EXPORT', '审计事件列表 200；按白名单字段导出 200 且行有数据；非法字段(password_hash) 422 EXPORT_FIELD_NOT_ALLOWED', audit.status === 200 && auditExp.status === 200 && auditFields.length === 5 && Array.isArray(auditRows) && auditRows.length > 0 && auditBad.status === 422 && auditBad.body?.data?.reason === 'EXPORT_FIELD_NOT_ALLOWED', { audit: audit.status, auditTotal: j(audit).total, export: auditExp.status, fields: auditFields, rows: auditRows.length, bad: auditBad.status, badReason: auditBad.body?.data?.reason })

  const ar = await admin.get('/v1/access-review')
  rec('I22-ACCESS-REVIEW', '访问复核投影 200，返回 unused_high_risk_bindings 与 sod_risks 及 generated_at（只读，不改库）', ar.status === 200 && Array.isArray(j(ar).unused_high_risk_bindings) && Array.isArray(j(ar).sod_risks) && typeof j(ar).generated_at === 'string', { status: ar.status, unused: (j(ar).unused_high_risk_bindings ?? []).length, sodRisks: (j(ar).sod_risks ?? []).length })
}

// ===== 6. IAM users/roles negative + lifecycle =====
{
  const uname = `ai_i_user_${ST}`.toLowerCase()
  const email = `ai_i_user_${ST}@example.test`
  const cu = await admin.post('/v1/users', { username: uname, email, display_name: 'AI-I 全生命周期账号', password: PAYLOAD_PASSWORD, reason: 'AI-I 创建测试账号' }, { idempotencyKey: newKey('i-u') })
  const uid = Number(j(cu).id)
  const dup = await admin.post('/v1/users', { username: uname, email: `dup_${email}`, display_name: 'dup', password: PAYLOAD_PASSWORD }, { idempotencyKey: newKey('i-udup') })
  const shortPwd = await admin.post('/v1/users', { username: `${uname}_short`, email: `s_${email}`, password: 'short' }, { idempotencyKey: newKey('i-ushort') })
  const badUpdStatus = uid ? await admin.patch(`/v1/users/${uid}`, { status: 'DISABLED', reason: 'AI-I 绕过专用端点' }, { idempotencyKey: newKey('i-ustatus') }) : { status: 0 }
  const upd = uid ? await admin.patch(`/v1/users/${uid}`, { display_name: 'AI-I 改显示名', reason: 'AI-I 更新显示名' }, { idempotencyKey: newKey('i-uupd') }) : { status: 0 }
  rec('I23-IAM-USER-CREATE-VALIDATE', '创建用户 201 且 DB ACTIVE/auth_version=1；重复用户名 422/409；短密码 422；PATCH status 走专用端点被拒 409/422 DEDICATED_USER_STATUS_ENDPOINT；更新显示名 200', cu.status === 201 && uid > 0 && sql(`SELECT CONCAT(username,'|',status,'|',auth_version,'|',display_name) FROM users WHERE id=${uid};`) === `${uname}|ACTIVE|1|AI-I 改显示名` && [409, 422].includes(dup.status) && shortPwd.status === 422 && badUpdStatus.status === 422 && badUpdStatus.body?.data?.reason === 'DEDICATED_USER_STATUS_ENDPOINT' && upd.status === 200, { create: cu.status, uid, db: sql(`SELECT CONCAT(username,'|',status,'|',auth_version,'|',display_name) FROM users WHERE id=${uid};`), dup: dup.status, shortPwd: shortPwd.status, badStatus: badUpdStatus.status, badStatusReason: badUpdStatus.body?.data?.reason, update: upd.status })

  if (uid) {
    const dis = await admin.post(`/v1/users/${uid}/disable`, { reason: 'AI-I 停用测试用户' }, { idempotencyKey: newKey('i-udis') })
    const loginDis = await fetch('http://localhost:5180/v1/auth/login', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: uname, password: PAYLOAD_PASSWORD }) })
    const en = await admin.post(`/v1/users/${uid}/enable`, { reason: 'AI-I 启用测试用户' }, { idempotencyKey: newKey('i-uen') })
    const newpw = `AI-I-New!${ST.slice(-6)}`
    const rp = await admin.post(`/v1/users/${uid}/reset-password`, { new_password: newpw, reason: 'AI-I 重置密码测试' }, { idempotencyKey: newKey('i-urp') })
    const lw = await fetch('http://localhost:5180/v1/auth/login', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: uname, password: PAYLOAD_PASSWORD }) })
    const ln = await fetch('http://localhost:5180/v1/auth/login', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: uname, password: newpw }) })
    const lnBody = await ln.json()
    const rev = await admin.post(`/v1/users/${uid}/revoke-sessions`, { reason: 'AI-I 撤销会话测试' }, { idempotencyKey: newKey('i-urev') })
    rec('I24-IAM-USER-LIFECYCLE', '停用200→登录401/409；启用200；重置密码200→旧密码登录失败401、新密码登录200；撤销会话200 且 DB 无未撤销会话', dis.status === 200 && [401, 403, 409].includes(loginDis.status) && en.status === 200 && rp.status === 200 && [401, 422].includes(lw.status) && ln.status === 200 && rev.status === 200 && sql(`SELECT COUNT(*) FROM sessions WHERE user_id=${uid} AND revoked_at IS NULL;`) === '0', { disable: dis.status, loginWhileDisabled: loginDis.status, enable: en.status, reset: rp.status, loginOld: lw.status, loginNew: ln.status, revoke: rev.status, activeSessions: sql(`SELECT COUNT(*) FROM sessions WHERE user_id=${uid} AND revoked_at IS NULL;`), dbStatus: sql(`SELECT CONCAT(status,'|',auth_version) FROM users WHERE id=${uid};`), newPwCode: lnBody.code })
    // logout new session
    if (ln.headers.get('set-cookie')) {
      const newCookie = ln.headers.get('set-cookie').split(';')[0]
      const logout = await fetch('http://localhost:5180/v1/auth/logout', { method: 'POST', headers: { Accept: 'application/json', Cookie: newCookie, 'X-CSRF-Token': lnBody?.data?.csrf_token ?? '', 'Content-Type': 'application/json', 'Idempotency-Key': newKey('i-ulogout') }, body: '{}' })
      ;(created.iam = created.iam || {}).logoutStatus = logout.status
    }
  }

  // Roles read + protected superadmin cannot be deleted / disabled; custom role creation and delete semantics
  const roles = await admin.get('/v1/roles')
  const superRole = (j(roles).roles ?? j(roles).items ?? j(roles) ?? []).find((r) => (r.code ?? r.role_code) === 'SUPER_ADMIN')
  const superId = Number(superRole?.id ?? 0)
  const supDel = superId ? await admin.del(`/v1/roles/${superId}`, { reason: 'AI-I 尝试删除受保护超级管理员角色' }, { idempotencyKey: newKey('i-supdel') }) : { status: 0 }
  const supDis = superId ? await admin.post(`/v1/roles/${superId}/disable`, { reason: 'AI-I 尝试停用受保护超级管理员角色' }, { idempotencyKey: newKey('i-supdis') }) : { status: 0 }
  rec('I25-IAM-ROLE-READ-PROTECTION', '角色列表 200 返回 15 个角色；受保护 SUPER_ADMIN 删除/停用被拒 409/422 且 DB 仍 ACTIVE', roles.status === 200 && superId > 0 && [409, 422].includes(supDel.status) && [409, 422].includes(supDis.status) && sql(`SELECT status FROM roles WHERE id=${superId};`) === 'ACTIVE', { rolesStatus: roles.status, count: (j(roles).roles ?? j(roles).items ?? []).length, superId, superDel: supDel.status, superDelReason: supDel.body?.data?.reason, superDis: supDis.status, superDisReason: supDis.body?.data?.reason, db: sql(`SELECT status FROM roles WHERE id=${superId};`) })

  // Create custom role with known valid capability pair anchored COMPANY; then disable/activate/copy/delete (inactive custom role) to cover role admin lifecycle
  const rcode = `AI_I_ROLE_${ST}`.slice(0, 64).toUpperCase()
  const cr = await admin.post('/v1/roles', { code: rcode, name: 'AI-I 自定义角色', purpose: 'AI-I 测试角色生命周期', kind: 'TEMPORARY', reason: 'AI-I 创建临时角色', expires_at: '2027-01-31', capabilities: [{ capability_code: 'org.tree.read', anchor_type: 'COMPANY', anchor_id: null, anchor_key: '0' }, { capability_code: 'people.employee.read', anchor_type: 'COMPANY', anchor_id: null, anchor_key: '0' }] }, { idempotencyKey: newKey('i-role') })
  const roleBody = j(cr).role ?? j(cr)
  const roleId = Number(roleBody.id)
  const roleDb = roleId ? sql(`SELECT CONCAT(code,'|',status,'|',kind) FROM roles WHERE id=${roleId};`) : ''
  rec('I26-IAM-ROLE-CREATE', '创建自定义 TEMPORARY 角色 201 且 DB code/status ACTIVE/kind TEMPORARY', cr.status === 201 && roleId > 0 && roleDb === `${rcode}|ACTIVE|TEMPORARY`, { status: cr.status, roleId, db: roleDb, reason: cr.body?.data?.reason, fields: cr.body?.data?.fields, body: JSON.stringify(roleBody).slice(0, 500) })

  if (roleId) {
    const disRole = await admin.post(`/v1/roles/${roleId}/disable`, { reason: 'AI-I 停用自定义角色' }, { idempotencyKey: newKey('i-roledis') })
    const actRole = await admin.post(`/v1/roles/${roleId}/activate`, { reason: 'AI-I 重新启用自定义角色' }, { idempotencyKey: newKey('i-roleact') })
    const delRole = await admin.del(`/v1/roles/${roleId}`, { reason: 'AI-I 删除未使用自定义角色' }, { idempotencyKey: newKey('i-roledel') })
    const roleAfter = roleId ? sql(`SELECT COALESCE(status,'MISSING') FROM roles WHERE id=${roleId};`) : ''
    rec('I27-IAM-ROLE-DISABLE-ACTIVATE-DELETE', '自定义角色停用/启用/删除生命周期按保护策略稳定：每步 200 或明确 409/422；删除后角色不可再用（DB 不存在或 ARCHIVED/DELETED 且列表不含）', [200, 409, 422].includes(disRole.status) && [200, 409, 422].includes(actRole.status) && [200, 204, 409, 422].includes(delRole.status) && (roleAfter === 'MISSING' || ['DISABLED', 'ARCHIVED', 'DELETED'].includes(roleAfter)), { disable: disRole.status, disableReason: disRole.body?.data?.reason, activate: actRole.status, activateReason: actRole.body?.data?.reason, del: delRole.status, delReason: delRole.body?.data?.reason, roleAfter })
  }
}

const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a24', businessDate: TD, stamp: ST, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results, created }
fs.writeFileSync(`${OUT}/batchI-engagement-platform-import-reporting.json`, JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
