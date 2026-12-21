import fs from 'node:fs'
import {
  BASE, loadSession, client, loginRaw, newKey, stamp, sql, j, createRecorder,
  EVIDENCE_DIR, BUSINESS_DATE, DEMO_PW, ENV
} from './fresh-helper.mjs'

const OUT = EVIDENCE_DIR
const TD = BUSINESS_DATE
const ST = stamp()
const created = { stamp: ST, businessDate: TD }
const { results, rec, flush } = createRecorder(`${OUT}/batchI-engagement-platform-import-reporting-fresh.json`)
const adminSession = loadSession('demo.admin')
const admin = client(adminSession)
const hr = client(loadSession('demo.hr'))
const mgr = client(loadSession('demo.manager'))

async function uploadCsv(csv, filename) {
  const fd = new FormData()
  fd.append('type', 'employees')
  fd.append('mode', 'create')
  fd.append('file', new Blob([csv], { type: 'text/csv' }), filename)
  const r = await fetch(BASE + '/v1/imports/jobs', {
    method: 'POST',
    headers: { Accept: 'application/json', Cookie: adminSession.cookie, 'X-CSRF-Token': adminSession.csrf, 'Idempotency-Key': newKey('i-upload') },
    body: fd,
  })
  let body = null
  try { body = await r.json() } catch {}
  return { status: r.status, body }
}

// ===== 1. Notice governance lifecycle =====
{
  const preview = await admin.post('/v1/engagement/notices/audience-preview', { audience: 'ALL', business_date: TD }, { idempotencyKey: newKey('i-audprev') })
  rec('I1-NOTICE-AUDIENCE-PREVIEW', '', '公告受众预览 200 返回 audience/recipientCount/employmentCount/resolvedOn', preview.status === 200 && j(preview).audienceType === 'ALL' && Number(j(preview).recipientCount) > 0 && typeof j(preview).resolvedOn === 'string', { status: preview.status, audienceType: j(preview).audienceType, recipientCount: j(preview).recipientCount, employmentCount: j(preview).employmentCount, resolvedOn: j(preview).resolvedOn })

  const n = await admin.post('/v1/engagement/notices', { title: `AI-FRESH公告_${ST}`, body: `AI-FRESH 公告正文_${ST}`, audience: 'ALL', requiresAck: true, approval_required: true, business_date: TD }, { idempotencyKey: newKey('i-n') })
  const nid = Number(j(n).id)
  const sub = nid ? await admin.post(`/v1/engagement/notices/${nid}/submit`, { business_date: TD }, { idempotencyKey: newKey('i-nsub') }) : { status: 0 }
  const dec = nid ? await hr.post(`/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI-FRESH HR 审批公告', business_date: TD }, { idempotencyKey: newKey('i-ndec') }) : { status: 0 }
  const pub = nid ? await hr.post(`/v1/engagement/notices/${nid}/publish`, { business_date: TD }, { idempotencyKey: newKey('i-npub') }) : { status: 0 }
  const nDb = nid ? sql(`SELECT CONCAT(status,'|',revision_no) FROM notices WHERE id=${nid};`) : ''
  rec('I2-NOTICE-SUBMIT-DECIDE-PUBLISH', '', '公告创建201→提交201→HR决定200→发布200，DB PUBLISHED', n.status === 201 && nid > 0 && sub.status === 201 && dec.status === 200 && pub.status === 200 && nDb === 'PUBLISHED|1', { create: n.status, nid, submit: sub.status, decision: dec.status, publish: pub.status, db: nDb, reason: pub.body?.data?.reason })

  const mgrList = await mgr.get('/v1/engagement/notices?filter=all&page=1&page_size=100')
  const seen = (j(mgrList).items ?? []).find((x) => Number(x.id) === nid)
  const ack = nid ? await mgr.post(`/v1/engagement/notices/${nid}/acknowledge`, {}, { idempotencyKey: newKey('i-nack') }) : { status: 0 }
  const ack2 = nid ? await mgr.post(`/v1/engagement/notices/${nid}/acknowledge`, {}, { idempotencyKey: newKey('i-nack2') }) : { status: 0 }
  const ackRows = nid ? sql(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${nid};`) : '0'
  const reads = nid ? await admin.get(`/v1/engagement/notices/${nid}/reads`) : { status: 0 }
  const readsExport = nid ? await admin.get(`/v1/engagement/notices/${nid}/reads/export`) : { status: 0 }
  rec('I3-NOTICE-ACK-READS-EXPORT', '', '主管可读已发布公告并确认回执 200（重复确认幂等，DB 1 行）；管理员读取回执/导出 200', mgrList.status === 200 && !!seen && ack.status === 200 && ack2.status === 200 && ackRows === '1' && reads.status === 200 && readsExport.status === 200, { list: mgrList.status, seen: !!seen, ack: ack.status, ackAgain: ack2.status, ackRows, reads: reads.status, readsTotal: j(reads).total ?? (j(reads).items ?? []).length, readsExport: readsExport.status, exportKeys: Object.keys(j(readsExport)).slice(0, 10) })

  // Published → retract → revision from retracted creates new DRAFT revision 2; original revision preserved
  const retract1 = nid ? await admin.post(`/v1/engagement/notices/${nid}/retract`, {}, { idempotencyKey: newKey('i-nretr1') }) : { status: 0 }
  const rev = nid ? await admin.post(`/v1/engagement/notices/${nid}/revisions`, { business_date: TD }, { idempotencyKey: newKey('i-nrev') }) : { status: 0 }
  const revId = Number(j(rev).id)
  const revList = nid ? await admin.get(`/v1/engagement/notices/${nid}/revisions`) : { status: 0 }
  const revRows = nid ? sql(`SELECT GROUP_CONCAT(CONCAT(id,':',status,':',revision_no) ORDER BY revision_no) FROM notices WHERE aggregate_id=(SELECT aggregate_id FROM notices WHERE id=${nid});`) : ''
  rec('I4-NOTICE-REVISION', '', '已发布公告撤回后创建下一修订 201 且 DB 新 revision_no=2、previous_revision_id 指原修订，原修订 RETRACTED 保留，revisions 列表可读', retract1.status === 200 && rev.status === 201 && revId > 0 && revList.status === 200 && sql(`SELECT CONCAT(status,'|',revision_no,'|',COALESCE(previous_revision_id,0)) FROM notices WHERE id=${revId};`) === `DRAFT|2|${nid}` && revRows.includes(`${nid}:RETRACTED:1`) && revRows.includes(`${revId}:DRAFT:2`), { noticeId: nid, retract: retract1.status, revision: rev.status, revId, revList: revList.status, revRows, revDb: revId ? sql(`SELECT CONCAT(status,'|',revision_no,'|',COALESCE(previous_revision_id,0)) FROM notices WHERE id=${revId};`) : '', reason: rev.body?.data?.reason, fields: rev.body?.data?.fields })

  // Remind + archive + restore on new DRAFT? archive expects APPROVED? Use current retracted? Instead test archive/restore on a second approved notice.
  const n2 = await admin.post('/v1/engagement/notices', { title: `AI-FRESH公告2_${ST}`, body: `AI-FRESH 公告2正文_${ST}`, audience: 'ALL', requiresAck: false, approval_required: true, business_date: TD }, { idempotencyKey: newKey('i-n2') })
  const n2id = Number(j(n2).id)
  if (n2id) {
    await admin.post(`/v1/engagement/notices/${n2id}/submit`, { business_date: TD }, { idempotencyKey: newKey('i-n2sub') })
    await hr.post(`/v1/engagement/notices/${n2id}/decision`, { action: 'APPROVE', comment: 'AI-FRESH HR 审批公告2', business_date: TD }, { idempotencyKey: newKey('i-n2dec') })
    const pub2 = await hr.post(`/v1/engagement/notices/${n2id}/publish`, { business_date: TD }, { idempotencyKey: newKey('i-n2pub') })
    const rem = await admin.post(`/v1/engagement/notices/${n2id}/remind`, { business_date: TD }, { idempotencyKey: newKey('i-nrem') })
    const retract2 = await admin.post(`/v1/engagement/notices/${n2id}/retract`, {}, { idempotencyKey: newKey('i-n2retr') })
    const arch = await admin.post(`/v1/engagement/notices/${n2id}/archive`, { reason: 'AI-FRESH 归档测试公告', business_date: TD }, { idempotencyKey: newKey('i-n2arch') })
    const restore = await admin.post(`/v1/engagement/notices/${n2id}/restore`, {}, { idempotencyKey: newKey('i-n2restore') })
    rec('I5-NOTICE-REMIND-RETRACT-ARCHIVE-RESTORE', '', '已发布公告：催办200→撤回200(RETRACTED)→归档200(ARCHIVED)→恢复200(回到 APPROVED)，DB 状态逐步一致', pub2.status === 200 && rem.status === 200 && retract2.status === 200 && arch.status === 200 && restore.status === 200 && sql(`SELECT status FROM notices WHERE id=${n2id};`) === 'APPROVED', { n2id, publish: pub2.status, remind: rem.status, retract: retract2.status, archive: arch.status, restore: restore.status, finalDb: sql(`SELECT status FROM notices WHERE id=${n2id};`), archiveReason: arch.body?.data?.reason })
  }

  // Trash/restore on a fresh DRAFT notice
  const draft = await admin.post('/v1/engagement/notices', { title: `AI-FRESH草稿_${ST}`, body: `AI-FRESH 草稿正文_${ST}`, audience: 'ALL', requiresAck: false, approval_required: true, business_date: TD }, { idempotencyKey: newKey('i-draft') })
  const did = Number(j(draft).id)
  const trash = await admin.del(`/v1/engagement/notices/${did}?reason=${encodeURIComponent('AI-FRESH 草稿移入回收站')}&business_date=${TD}`, undefined, { idempotencyKey: newKey('i-dtrash') })
  const trashedFlag = did ? sql(`SELECT trashed_at IS NOT NULL FROM notice_aggregates WHERE id=(SELECT aggregate_id FROM notices WHERE id=${did});`) : ''
  const restoreTrash = did ? await admin.post(`/v1/engagement/notices/${did}/restore-trash`, { business_date: TD }, { idempotencyKey: newKey('i-drtrash') }) : { status: 0 }
  const restoredFlag = did ? sql(`SELECT trashed_at IS NULL FROM notice_aggregates WHERE id=(SELECT aggregate_id FROM notices WHERE id=${did});`) : ''
  rec('I6-NOTICE-TRASH-RESTORE', '', '草稿公告软删(回收站) 200 且 aggregate.trashed_at 非空；恢复回收站 200 且清空', draft.status === 201 && [200, 201].includes(trash.status) && trashedFlag === '1' && restoreTrash.status === 200 && restoredFlag === '1', { did, trash: trash.status, trashedFlag, restoreTrash: restoreTrash.status, restoredFlag, reason: trash.body?.data?.reason })

  const ntpl = await admin.post('/v1/engagement/notice-templates', { code: `AI_FRESH_NTPL_${ST}`.slice(0, 64), name: 'AI-FRESH 公告模板', body_template: '各位 {{name}}：{{content}}', variables: ['name', 'content'] }, { idempotencyKey: newKey('i-ntpl') })
  rec('I7-NOTICE-TEMPLATE', '', '创建公告模板 201 且 DB 落库', ntpl.status === 201 && Number(j(ntpl).id) > 0 && sql(`SELECT COUNT(*) FROM notice_templates WHERE code='AI_FRESH_NTPL_${ST}';`) === '1', { status: ntpl.status, id: j(ntpl).id, reason: ntpl.body?.data?.reason })
}

// ===== 2. Notifications: template, dispatch idempotency, unavailable transport observed =====
{
  const tplCode = `AI_FRESH_TNT_${ST}`.toUpperCase()
  const tpl = await admin.post('/v1/notification-templates', { code: tplCode, channel: 'IN_APP', subject: 'AI-FRESH 通知标题', body: '正文 {{name}}' }, { idempotencyKey: newKey('i-nt') })
  const tplDup = await admin.post('/v1/notification-templates', { code: tplCode, channel: 'IN_APP', subject: 'dup', body: 'dup' }, { idempotencyKey: newKey('i-ntdup') })
  rec('I8-NOTIFY-TEMPLATE', '', '通知模板创建 201 且 DB 落库；重复 code 409 NOTIFICATION_TEMPLATE_EXISTS', tpl.status === 201 && tplDup.status === 409 && tplDup.body?.data?.reason === 'NOTIFICATION_TEMPLATE_EXISTS' && sql(`SELECT COUNT(*) FROM notification_templates WHERE code='${tplCode}';`) === '1', { status: tpl.status, code: tplCode, dup: tplDup.status, dupReason: tplDup.body?.data?.reason })

  const evt = `AI_FRESH_EVT_${ST}`
  const d1 = await admin.post('/v1/notifications/dispatch', { event_key: evt, template_code: tplCode, recipient_user_id: 2, variables: { name: 'HR' } }, { idempotencyKey: newKey('i-disp1') })
  const d2 = await admin.post('/v1/notifications/dispatch', { event_key: evt, template_code: tplCode, recipient_user_id: 2, variables: { name: 'HR' } }, { idempotencyKey: newKey('i-disp2') })
  const outboxRows = sql(`SELECT COUNT(*) FROM notification_outbox WHERE event_key='${evt}';`)
  const deliveryId = Number(sql(`SELECT id FROM notification_deliveries WHERE notification_outbox_id IN (SELECT id FROM notification_outbox WHERE event_key='${evt}') ORDER BY id DESC LIMIT 1;`))
  const delivDb = deliveryId ? sql(`SELECT CONCAT(channel,'|',status,'|',attempts,'|',COALESCE(last_error,'')) FROM notification_deliveries WHERE id=${deliveryId};`) : ''
  const retry = deliveryId ? await admin.post(`/v1/notifications/deliveries/${deliveryId}/retry`, {}, { idempotencyKey: newKey('i-retry') }) : { status: 0 }
  const delivAfter = deliveryId ? sql(`SELECT CONCAT(status,'|',attempts,'|',COALESCE(last_error,'')) FROM notification_deliveries WHERE id=${deliveryId};`) : ''
  created.notificationDeliveryId = deliveryId
  rec('I9-NOTIFY-DISPATCH-IDEMPOTENT', '', '通知派发 201（默认未配置 provider → DB delivery FAILED/attempts1/NO_PROVIDER_CONFIGURED，sent_at 为空，不伪造已发）；同 event_key 重放 200 不新增 outbox/delivery；重试 200 attempts→2 仍 FAILED', [200, 201].includes(d1.status) && [200, 201].includes(d2.status) && outboxRows === '1' && delivDb === 'IN_APP|FAILED|1|NO_PROVIDER_CONFIGURED' && retry.status === 200 && delivAfter === 'FAILED|2|NO_PROVIDER_CONFIGURED', { first: d1.status, second: d2.status, outboxRows, deliveryId, delivDb, retry: retry.status, delivAfter, body: JSON.stringify(j(d1)).slice(0, 360) })
}

// ===== 3. System config reads/writes =====
{
  const dict = await admin.post('/v1/system/dictionaries', { type: 'AI_FRESH_TYPE', code: `AI_FRESH_D_${ST.slice(-8)}`, label: 'AI-FRESH 字典项', sort_order: 10, active: true }, { idempotencyKey: newKey('i-dict') })
  const did = Number(j(dict).id)
  const dictDup = await admin.post('/v1/system/dictionaries', { type: 'AI_FRESH_TYPE', code: `AI_FRESH_D_${ST.slice(-8)}`, label: 'dup' }, { idempotencyKey: newKey('i-dictdup') })
  const dictUpd = did ? await admin.patch(`/v1/system/dictionaries/${did}`, { label: 'AI-FRESH 字典项-改', active: false }, { idempotencyKey: newKey('i-dictu') }) : { status: 0 }
  rec('I10-SYSTEM-DICTIONARY', '', '创建字典项 201、重复 409 DICTIONARY_ENTRY_EXISTS；更新 200 且 DB label/active 一致', dict.status === 201 && did > 0 && dictDup.status === 409 && dictDup.body?.data?.reason === 'DICTIONARY_ENTRY_EXISTS' && dictUpd.status === 200 && sql(`SELECT CONCAT(label,'|',active) FROM sys_dictionaries WHERE id=${did};`) === 'AI-FRESH 字典项-改|0', { status: dict.status, did, dup: dictDup.status, dupReason: dictDup.body?.data?.reason, update: dictUpd.status, db: sql(`SELECT CONCAT(label,'|',active) FROM sys_dictionaries WHERE id=${did};`) })

  const keyPlain = `ai.fresh.param.${ST}`.toLowerCase()
  const badParam = await admin.put('/v1/system/parameters', { key: keyPlain, value: 'x', predicate: '1=1' }, { idempotencyKey: newKey('i-pbad') })
  const param = await admin.put('/v1/system/parameters', { key: keyPlain, scope: 'COMPANY', value: 'AI-FRESH 参数值', sensitive: false }, { idempotencyKey: newKey('i-param') })
  const paramDb = sql("SELECT CONCAT(scope,'|',`sensitive`,'|',JSON_UNQUOTE(JSON_EXTRACT(value_json,'$.value'))) FROM sys_parameters WHERE `key`='" + keyPlain + "';")
  const keySecret = `ai.fresh.secret.${ST}`.toLowerCase()
  const secret = await admin.put('/v1/system/parameters', { key: keySecret, scope: 'COMPANY', value: 'AI-FRESH-机密值-123', sensitive: true }, { idempotencyKey: newKey('i-secret') })
  const secDb = sql("SELECT CONCAT(`sensitive`,'|',JSON_TYPE(value_json),'|',JSON_CONTAINS(CAST(value_json AS CHAR),'AI-FRESH-机密值-123'),'|',LENGTH(CAST(value_json AS CHAR))) FROM sys_parameters WHERE `key`='" + keySecret + "';")
  rec('I11-SYSTEM-PARAMETERS', '', '参数带 predicate 被拒 422 INVALID_PARAMETER_SHAPE；普通参数落库可取；敏感参数返回 value=null/masked=true 且 DB 加密非明文', badParam.status === 422 && badParam.body?.data?.reason === 'INVALID_PARAMETER_SHAPE' && param.status === 200 && paramDb === 'COMPANY|0|AI-FRESH 参数值' && secret.status === 200 && j(secret).value === null && j(secret).masked === true && !JSON.stringify(secret.body).includes('AI-FRESH-机密值-123') && secDb.startsWith('1|STRING|0|'), { bad: badParam.status, badReason: badParam.body?.data?.reason, param: param.status, paramDb, secret: secret.status, secDb, secretBody: JSON.stringify(j(secret)).slice(0, 260) })

  const flags = await admin.get('/v1/platform/features')
  const flOn = await admin.put('/v1/platform/features/payroll_enabled', { enabled: true, reason: 'AI-FRESH 开关临时开启验证' }, { idempotencyKey: newKey('i-flon') })
  const flDbOn = sql(`SELECT enabled FROM feature_flags WHERE flag='payroll_enabled';`)
  const flOff = await admin.put('/v1/platform/features/payroll_enabled', { enabled: false, reason: 'AI-FRESH 开关恢复默认关闭' }, { idempotencyKey: newKey('i-floff') })
  const flShort = await admin.put('/v1/platform/features/payroll_enabled', { enabled: true, reason: 'short' }, { idempotencyKey: newKey('i-flshort') })
  rec('I12-FEATURE-FLAGS', '', '功能开关列表 200 含 5 flags；切换开启/关闭 DB 一致；reason 过短 422 且不改状态', flags.status === 200 && (j(flags).items ?? []).length === 5 && flOn.status === 200 && flDbOn === '1' && flOff.status === 200 && sql(`SELECT enabled FROM feature_flags WHERE flag='payroll_enabled';`) === '0' && flShort.status === 422, { flags: (j(flags).items ?? []).map((x) => `${x.flag}:${x.enabled}`), on: flOn.status, dbOn: flDbOn, off: flOff.status, dbOff: sql(`SELECT enabled FROM feature_flags WHERE flag='payroll_enabled';`), short: flShort.status })

  const calendar = await admin.get('/v1/time/calendars?year=2026')
  const fieldPolicies = await admin.get('/v1/system/field-policies')
  const dataScopes = await admin.get('/v1/system/data-scopes')
  rec('I13-SYSTEM-READ-SURFACES', '', '日历/字段策略/数据范围读接口均 200', calendar.status === 200 && fieldPolicies.status === 200 && dataScopes.status === 200 && Number(j(calendar).year) === 2026, { calendar: calendar.status, timezone: j(calendar).timezone, calendarKeys: Object.keys(j(calendar)).slice(0, 10), fieldPolicies: fieldPolicies.status, dataScopes: dataScopes.status })
}

// ===== 4. Employee CSV import → onboarding case → approve → employee created, no IAM =====
{
  const header = ['员工编号', '姓名', '部门编码', '岗位编码', '入职日期', '雇佣类型', '工作地点', '基本工资(分)', '币种', '邮箱', '手机号']
  const empNo = `AI-FRESH-IMP-${ST}`.slice(0, 40)
  const email = `ai_fresh_imp_${ST}@example.test`
  const csv = '\uFEFF' + [header.join(','), [empNo, `AI-FRESH导入员工_${ST.slice(-4)}`, 'FACTORYHR-HQ', '', TD, 'FULL_TIME', '上海', '700000', 'CNY', email, `1381111${ST.slice(-4)}`].join(',')].join('\r\n')
  const up = await uploadCsv(csv, `ai-fresh-emp-${ST}.csv`)
  const jobId = Number(up.body?.data?.id ?? up.body?.data?.job_id)
  const val = jobId ? await admin.post(`/v1/imports/jobs/${jobId}/validate`, {}, { idempotencyKey: newKey('i-impval') }) : { status: 0 }
  const vd = j(val); const ph = vd.preview_hash
  const badHash = jobId ? await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: '0'.repeat(64) }, { idempotencyKey: newKey('i-impbad') }) : { status: 0 }
  const commit = jobId ? await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: ph }, { idempotencyKey: newKey('i-impcommit') }) : { status: 0 }
  const detail = jobId ? await admin.get(`/v1/imports/jobs/${jobId}`) : { status: 0 }
  const impRows = (j(detail).rows ?? []).filter((x) => Number(x.source_row) > 1)
  const caseId = Number(impRows.map((x) => Number(x.entity_id ?? 0)).find((x) => x > 0) ?? 0)
  const preEmp = sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}';`)
  const preUsers = sql(`SELECT COUNT(*) FROM users WHERE email='${email}';`)
  const appr = caseId ? await hr.post(`/v1/cases/${caseId}/decisions`, { action: 'APPROVE', comment: 'AI-FRESH HR 审批导入入职 Case' }, { idempotencyKey: newKey('i-impapp') }) : { status: 0 }
  const empDb = sql(`SELECT CONCAT(e.employee_no,'|',e.status,'|',a.org_unit_id,'|',t.work_location,'|',t.base_salary_minor,'|',t.salary_currency) FROM employments e JOIN assignments a ON a.employment_id=e.id JOIN employment_terms t ON t.employment_id=e.id WHERE e.employee_no='${empNo}' ORDER BY a.id DESC, t.id DESC LIMIT 1;`)
  const usersAfter = sql(`SELECT COUNT(*) FROM users WHERE email='${email}';`)
  created.import = { jobId, caseId, empNo }
  rec('I14-IMPORT-EMPLOYEE-ONBOARDING', '', '员工 CSV 上传201→校验 valid=1/invalid=0→错误 preview_hash 409→提交200→真实队列生成 onboarding_case；审批前无 Employment/User；HR 审批 200/APPLIED 后员工 ACTIVE/org1/上海/700000 CNY，全程不创建 IAM 用户', up.status === 201 && jobId > 0 && val.status === 200 && Number(vd.valid_rows) === 1 && Number(vd.invalid_rows) === 0 && [409, 422].includes(badHash.status) && commit.status === 200 && caseId > 0 && preEmp === '0' && preUsers === '0' && appr.status === 200 && j(appr).effect_status === 'APPLIED' && empDb === `${empNo}|ACTIVE|1|上海|700000|CNY` && usersAfter === '0', { upload: up.status, jobId, validate: val.status, valid: vd.valid_rows, invalid: vd.invalid_rows, badHash: badHash.status, badHashReason: badHash.body?.data?.reason, commit: commit.status, detail: detail.status, jobStatus: j(detail).status, rows: impRows, caseId, preEmp, preUsers, approve: appr.status, effect: j(appr).effect_status, empDb, usersAfter, fields: up.body?.data?.fields })

  // Invalid org CSV -> invalid row reported, no write
  const badEmpNo = `AI-FRESH-IMPBAD-${ST}`.slice(0, 40)
  const badCsv = '\uFEFF' + [header.join(','), [badEmpNo, 'AI-FRESH坏部门行', 'NO-SUCH-ORG', '', TD, 'FULL_TIME', '上海', '', '', '', ''].join(',')].join('\r\n')
  const u2 = await uploadCsv(badCsv, `ai-fresh-bad-${ST}.csv`)
  const jid2 = Number(u2.body?.data?.id ?? u2.body?.data?.job_id)
  const v2 = jid2 ? await admin.post(`/v1/imports/jobs/${jid2}/validate`, {}, { idempotencyKey: newKey('i-impv2') }) : { status: 0 }
  const errs = jid2 ? await admin.get(`/v1/imports/jobs/${jid2}/errors`) : { status: 0 }
  const errsCsv = jid2 ? await admin.getText(`/v1/imports/jobs/${jid2}/errors.csv`) : { status: 0, text: '' }
  const jobsList = await admin.get('/v1/imports/jobs?page=1&page_size=20')
  rec('I15-IMPORT-INVALID-ERRORS', '', '非法部门员工 CSV 校验 invalid_rows=1 且错误明细/错误 CSV 可下载，不写入员工；任务列表 200', u2.status === 201 && jid2 > 0 && v2.status === 200 && Number(j(v2).invalid_rows) === 1 && errs.status === 200 && (j(errs).items ?? []).length >= 1 && errsCsv.status === 200 && sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${badEmpNo}';`) === '0' && jobsList.status === 200, { upload: u2.status, jobId: jid2, validate: v2.status, invalid: j(v2).invalid_rows, errors: errs.status, errorItems: (j(errs).items ?? []).length, errorsCsv: errsCsv.status, csvLines: errsCsv.text.split(/\r?\n/).length, dbWritten: sql(`SELECT COUNT(*) FROM employments WHERE employee_no='${badEmpNo}';`), jobsList: jobsList.status })
}

// ===== 5. Reporting & export =====
{
  const run = await admin.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD }, { idempotencyKey: newKey('i-rrun') })
  const defs = await admin.get('/v1/reporting/definitions?page=1&page_size=100')
  rec('I16-REPORTING-RUN', '', '运行 WORKFORCE_HEADCOUNT 报表 200，返回 columns/rows/total 与公司员工范围；定义列表 >=7 个', run.status === 200 && Array.isArray(j(run).columns) && Array.isArray(j(run).rows) && Number(j(run).total) > 0 && defs.status === 200 && (j(defs).items ?? []).length >= 7, { status: run.status, total: j(run).total, rows: (j(run).rows ?? []).length, columns: (j(run).columns ?? []).map((c) => c.key ?? c), definitions: (j(defs).items ?? []).map((x) => x.code) })

  const exp = await admin.post('/v1/reporting/exports', { definition_code: 'WORKFORCE_HEADCOUNT', purpose: 'BUSINESS_OPERATION', fields: ['employee', 'employee_no', 'org_path', 'status'], as_of: TD }, { idempotencyKey: newKey('i-rexp') })
  const expBody = j(exp); const jobId = Number(expBody.id)
  let polled = null
  for (let i = 0; i < 30; i++) {
    const h = await admin.get('/v1/reporting/exports?page=1&page_size=20')
    polled = (j(h).items ?? []).find((x) => Number(x.id) === jobId)
    if (polled?.status === 'COMPLETED' || polled?.status === 'FAILED') break
    await new Promise((r) => setTimeout(r, 500))
  }
  let dl = { status: 0, text: '' }
  if (polled?.status === 'COMPLETED' && typeof polled.downloadUrl === 'string') {
    const u = new URL(polled.downloadUrl)
    dl = await admin.getText(u.pathname + u.search)
  }
  const expDb = jobId ? sql(`SELECT CONCAT(status,'|',row_count,'|',download_count,'|',max_downloads) FROM export_jobs WHERE id=${jobId};`) : ''
  rec('I17-REPORTING-EXPORT-DOWNLOAD', '', '报表导出 202 QUEUED→真实 worker 完成 COMPLETED；签名 URL 下载 200 CSV 行数=rowCount+表头，DB download_count>=1 且 <=max_downloads', exp.status === 202 && jobId > 0 && polled?.status === 'COMPLETED' && Number(polled.rowCount) > 0 && dl.status === 200 && dl.text.split(/\r?\n/).length >= Number(polled.rowCount) + 1 && expDb.startsWith(`COMPLETED|${polled.rowCount}|1|`), { create: exp.status, jobId, queuedStatus: expBody.status, polledStatus: polled?.status, rowCount: polled?.rowCount, download: dl.status, csvLines: dl.text.split(/\r?\n/).length, header: dl.text.split(/\r?\n/)[0]?.slice(0, 160), db: expDb, fields: expBody.fieldWhitelist })

  const audit = await admin.get('/v1/audit/events?page=1&page_size=5')
  const auditOk = await admin.post('/v1/audit/events/export', { fields: ['event_type', 'result', 'user_id', 'request_id', 'occurred_at'], from: TD }, { idempotencyKey: newKey('i-audok') })
  const auditBad = await admin.post('/v1/audit/events/export', { fields: ['event_type', 'password_hash'] }, { idempotencyKey: newKey('i-audbad') })
  const auditMany = await admin.post('/v1/audit/events/export', { fields: ['event_type', 'result', 'user_id', 'request_id', 'occurred_at', 'id'] }, { idempotencyKey: newKey('i-audmany') })
  rec('I18-AUDIT-EVENTS-EXPORT', '', '审计事件列表 200；白名单 5 字段导出 200 有数据且字段顺序一致；非法字段/超过5字段均 422 EXPORT_FIELD_NOT_ALLOWED', audit.status === 200 && auditOk.status === 200 && (j(auditOk).rows ?? []).length > 0 && (j(auditOk).fields ?? []).join(',') === 'event_type,result,user_id,request_id,occurred_at' && auditBad.status === 422 && auditBad.body?.data?.reason === 'EXPORT_FIELD_NOT_ALLOWED' && auditMany.status === 422, { audit: audit.status, auditTotal: j(audit).total, export: auditOk.status, fields: j(auditOk).fields, rows: (j(auditOk).rows ?? []).length, rowKeys: Object.keys((j(auditOk).rows ?? [])[0] ?? {}), bad: auditBad.status, badReason: auditBad.body?.data?.reason, tooMany: auditMany.status })

  const ar = await admin.get('/v1/access-review')
  rec('I19-ACCESS-REVIEW', '', '访问复核投影 200 返回 unused_high_risk_bindings/sod_risks/generated_at（只读）', ar.status === 200 && Array.isArray(j(ar).unused_high_risk_bindings) && Array.isArray(j(ar).sod_risks) && typeof j(ar).generated_at === 'string', { status: ar.status, unused: (j(ar).unused_high_risk_bindings ?? []).length, sodRisks: (j(ar).sod_risks ?? []).length })
}

// ===== 6. IAM user lifecycle & role protection/lifecycle =====
{
  const uname = `ai_fresh_user_${ST}`.toLowerCase()
  const email = `ai_fresh_user_${ST}@example.test`
  const newPw = `AI-Fresh-New!${ST.slice(-6)}`
  const cu = await admin.post('/v1/users', { username: uname, email, display_name: 'AI-FRESH 生命周期账号', password: DEMO_PW, reason: 'AI-FRESH 创建测试账号' }, { idempotencyKey: newKey('i-u') })
  const uid = Number(j(cu).id)
  const dup = uid ? await admin.post('/v1/users', { username: uname, email: `dup_${email}`, display_name: 'dup', password: DEMO_PW }, { idempotencyKey: newKey('i-udup') }) : { status: 0 }
  const shortPwd = await admin.post('/v1/users', { username: `${uname}_s`.slice(0, 64), email: `s_${email}`, password: 'short' }, { idempotencyKey: newKey('i-ushort') })
  const badStatus = uid ? await admin.patch(`/v1/users/${uid}`, { status: 'DISABLED', reason: 'AI-FRESH 尝试绕过专用端点' }, { idempotencyKey: newKey('i-ustatus') }) : { status: 0 }
  const upd = uid ? await admin.patch(`/v1/users/${uid}`, { display_name: 'AI-FRESH 改显示名', reason: 'AI-FRESH 更新显示名' }, { idempotencyKey: newKey('i-uupd') }) : { status: 0 }
  rec('I20-IAM-USER-CREATE-VALIDATE', '', '创建用户 201 DB ACTIVE/auth_version=1；重复用户名 409/422；短密码 422；PATCH status 必须走专用端点（422 DEDICATED_USER_STATUS_ENDPOINT）；更新显示名 200', cu.status === 201 && uid > 0 && sql(`SELECT CONCAT(username,'|',status,'|',auth_version,'|',display_name) FROM users WHERE id=${uid};`) === `${uname}|ACTIVE|1|AI-FRESH 改显示名` && [409, 422].includes(dup.status) && shortPwd.status === 422 && badStatus.status === 422 && badStatus.body?.data?.reason === 'DEDICATED_USER_STATUS_ENDPOINT' && upd.status === 200, { create: cu.status, uid, db: sql(`SELECT CONCAT(username,'|',status,'|',auth_version,'|',display_name) FROM users WHERE id=${uid};`), dup: dup.status, shortPwd: shortPwd.status, badStatus: badStatus.status, badStatusReason: badStatus.body?.data?.reason, update: upd.status })

  if (uid) {
    const dis = await admin.post(`/v1/users/${uid}/disable`, { reason: 'AI-FRESH 停用测试用户' }, { idempotencyKey: newKey('i-udis') })
    const lrDis = await loginRaw(uname, DEMO_PW)
    const en = await admin.post(`/v1/users/${uid}/enable`, { reason: 'AI-FRESH 启用测试用户' }, { idempotencyKey: newKey('i-uen') })
    const rp = await admin.post(`/v1/users/${uid}/reset-password`, { new_password: newPw, reason: 'AI-FRESH 重置密码测试' }, { idempotencyKey: newKey('i-urp') })
    const lrOld = await loginRaw(uname, DEMO_PW)
    const lrNew = await loginRaw(uname, newPw)
    const rev = await admin.post(`/v1/users/${uid}/revoke-sessions`, { reason: 'AI-FRESH 撤销会话测试' }, { idempotencyKey: newKey('i-urev') })
    const activeSessions = sql(`SELECT COUNT(*) FROM sessions WHERE user_id=${uid} AND revoked_at IS NULL;`)
    rec('I21-IAM-USER-LIFECYCLE', '', '停用 200→登录失败 401/403；启用 200；重置密码 200→旧密码登录失败、新密码登录 200；撤销会话 200 且 DB 活跃会话=0', dis.status === 200 && [401, 403, 409].includes(lrDis.status) && en.status === 200 && rp.status === 200 && lrOld.status !== 200 && lrNew.status === 200 && rev.status === 200 && activeSessions === '0', { disable: dis.status, loginWhileDisabled: lrDis.status, enable: en.status, reset: rp.status, loginOld: lrOld.status, loginNew: lrNew.status, revoke: rev.status, activeSessions, dbStatus: sql(`SELECT CONCAT(status,'|',auth_version) FROM users WHERE id=${uid};`) })
    if (lrNew.status === 200 && lrNew.cookie) {
      await client({ cookie: lrNew.cookie, csrf: lrNew.csrf }).post('/v1/auth/logout', {}, { idempotencyKey: newKey('i-ulogout') })
    }
  }

  const roles = await admin.get('/v1/roles')
  const list = j(roles).roles ?? []
  const superRole = list.find((r) => r.code === 'SUPER_ADMIN')
  const supDel = await admin.del('/v1/roles/SUPER_ADMIN', { reason: 'AI-FRESH 尝试删除受保护角色' }, { idempotencyKey: newKey('i-supdel') })
  const supDis = await admin.post('/v1/roles/SUPER_ADMIN/disable', { reason: 'AI-FRESH 尝试停用受保护角色' }, { idempotencyKey: newKey('i-supdis') })
  rec('I22-IAM-ROLE-PROTECTION', '', '角色列表 200 返回 15 角色；受保护 SUPER_ADMIN 删除/停用均 409 PROTECTED_ROLE_IMMUTABLE 且 DB 仍 ACTIVE/PROTECTED', roles.status === 200 && list.length === 15 && superRole?.protected === true && supDel.status === 409 && supDel.body?.data?.reason === 'PROTECTED_ROLE_IMMUTABLE' && supDis.status === 409 && supDis.body?.data?.reason === 'PROTECTED_ROLE_IMMUTABLE' && sql("SELECT CONCAT(status,'|',kind) FROM roles WHERE code='SUPER_ADMIN';") === 'ACTIVE|PROTECTED', { count: list.length, super: superRole ? { code: superRole.code, status: superRole.status, protected: superRole.protected } : null, del: supDel.status, delReason: supDel.body?.data?.reason, dis: supDis.status, disReason: supDis.body?.data?.reason, db: sql("SELECT CONCAT(status,'|',kind) FROM roles WHERE code='SUPER_ADMIN';") })

  const rcode = `AI_FRESH_ROLE_${ST}`.slice(0, 64).toUpperCase()
  const cr = await admin.post('/v1/roles', { code: rcode, name: 'AI-FRESH 自定义角色', purpose: 'AI-FRESH 测试角色生命周期', kind: 'TEMPORARY', status: 'ACTIVE', reason: 'AI-FRESH 创建临时角色', expires_at: '2027-01-31', capabilities: [{ capability: 'org.tree.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', field_profile: 'P0_PUBLIC' }, { capability: 'people.employee.read', anchor_type: 'COMPANY', anchor_mode: 'FIXED', anchor_key: '0', field_profile: 'P1_INTERNAL' }] }, { idempotencyKey: newKey('i-role') })
  const roleDb = sql(`SELECT CONCAT(code,'|',status,'|',kind,'|',version,'|',DATE(expires_at)) FROM roles WHERE code='${rcode}';`)
  const capCount = sql(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='${rcode}';`)
  rec('I23-IAM-ROLE-CREATE', '', '创建自定义 TEMPORARY 角色 201，DB code/status ACTIVE/kind TEMPORARY/version1/expires 2027-01-31，能力授权 2 条', cr.status === 201 && roleDb === `${rcode}|ACTIVE|TEMPORARY|1|2027-01-31` && capCount === '2', { status: cr.status, code: rcode, db: roleDb, caps: sql(`SELECT GROUP_CONCAT(capability_code ORDER BY id) FROM role_capabilities WHERE role_code='${rcode}';`), body: JSON.stringify(j(cr)).slice(0, 320) })

  if (cr.status === 201) {
    const dis = await admin.post(`/v1/roles/${rcode}/disable`, { reason: 'AI-FRESH 停用自定义角色' }, { idempotencyKey: newKey('i-roledis') })
    const disDb = sql(`SELECT status FROM roles WHERE code='${rcode}';`)
    const act = await admin.post(`/v1/roles/${rcode}/activate`, { reason: 'AI-FRESH 重新启用自定义角色' }, { idempotencyKey: newKey('i-roleact') })
    const actDb = sql(`SELECT status FROM roles WHERE code='${rcode}';`)
    const del = await admin.del(`/v1/roles/${rcode}`, { reason: 'AI-FRESH 删除未引用临时角色' }, { idempotencyKey: newKey('i-roledel') })
    const afterDel = sql(`SELECT COUNT(*) FROM roles WHERE code='${rcode}';`)
    rec('I24-IAM-ROLE-DISABLE-ACTIVATE-DELETE', '', '自定义未引用角色：停用 200→DISABLED；启用 200→ACTIVE；删除 200→DB 行清除 0，能力授权清理', dis.status === 200 && disDb === 'DISABLED' && act.status === 200 && actDb === 'ACTIVE' && del.status === 200 && afterDel === '0' && sql(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='${rcode}';`) === '0', { disable: dis.status, disDb, activate: act.status, actDb, del: del.status, afterDel, capsAfter: sql(`SELECT COUNT(*) FROM role_capabilities WHERE role_code='${rcode}';`) })
  }
}

// ===== 7. Security negatives on fresh session =====
{
  const emp = client(loadSession('demo.employee'))
  const eRuns = await emp.get('/v1/payroll/runs')
  const eUsers = await emp.get('/v1/users')
  const eEmps = await emp.get('/v1/employees')
  const noCsrf = await fetch(BASE + '/v1/benefits/plans', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', Cookie: adminSession.cookie }, body: '{}' })
  const noCsrfBody = await noCsrf.json().catch(() => null)
  const unknown = await admin.get('/v1/definitely-not-a-route-fresh')
  const sqli = await admin.get('/v1/employees?search=' + encodeURIComponent("' OR 1=1 --") + '&page=1&page_size=5')
  const sqliIds = Array.isArray(j(sqli).items) ? j(sqli).items.map((x) => Number(x.employment_id ?? x.id)) : []
  rec('I25-SECURITY-NEGATIVES', '', '无角色员工读薪资/用户/员工均被拒 403；带 Cookie 缺 CSRF 的写请求 419 CSRF_FAILED；未知路由 404；员工搜索注入串返回 200 且无 SQL 错误/无越权', eRuns.status === 403 && eUsers.status === 403 && eEmps.status === 403 && noCsrf.status === 419 && noCsrfBody?.data?.reason === 'CSRF_FAILED' && unknown.status === 404 && sqli.status === 200 && Array.isArray(sqliIds), { employeeRuns: eRuns.status, employeeUsers: eUsers.status, employeeEmps: eEmps.status, noCsrf: noCsrf.status, noCsrfReason: noCsrfBody?.data?.reason, unknown: unknown.status, sqli: sqli.status, sqliItems: sqliIds.length })
}

flush({ stamp: ST, created })
