// R25 Batch 8: Notices, notifications, system settings, imports, reporting,
// audit export, IAM user lifecycle, and security negatives.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { login, client, newKey, stamp, j, createRecorder, db, base, demoPassword } = require('./http-client.cjs')

const TD = '2026-12-25'
const ST = stamp()
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch8-platform-engagement.json'), {
  batch: 'platform-engagement',
  businessDate: TD,
})
const created = { businessDate: TD, at: new Date().toISOString(), stamp: ST }
const one = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}
const row = q => db.one(q)
const rows = q => db.rows(q)
const sha = s => crypto.createHash('sha256').update(s).digest('hex')

async function main() {
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const adminSession = al.session
  const admin = client(adminSession)
  const hl = await login('demo.hr')
  if (hl.status !== 200) throw new Error('hr login failed')
  const hr = client(hl.session)

  // ===== 1. Notice lifecycle =====
  const prev = await admin.post('/v1/engagement/notices/audience-preview', { audience: 'ALL', business_date: TD }, { idempotencyKey: newKey('r25-audprev') })
  rec(
    'R25-E1-NOTICE-AUDIENCE-PREVIEW',
    '',
    '公告受众预览 200 返回 audienceType=ALL、recipientCount>0、resolvedOn 日期',
    prev.status === 200 && j(prev).audienceType === 'ALL' && Number(j(prev).recipientCount) > 0 && typeof j(prev).resolvedOn === 'string',
    { status: prev.status, audienceType: j(prev).audienceType, recipientCount: j(prev).recipientCount, employmentCount: j(prev).employmentCount, resolvedOn: j(prev).resolvedOn },
  )
  const notice = await admin.post(
    '/v1/engagement/notices',
    { title: `AI_TEST R25 公告 ${ST}`, body: `AI_TEST R25 公告正文 ${ST}`, audience: 'ALL', requiresAck: true, approval_required: true, business_date: TD },
    { idempotencyKey: newKey('r25-notice') },
  )
  const nid = Number(j(notice).id)
  created.noticeId = nid
  const noticeBad = await admin.post(
    '/v1/engagement/notices',
    { title: '', body: '', audience: 'ALL', business_date: TD },
    { idempotencyKey: newKey('r25-noticebad') },
  )
  const sub = nid ? await admin.post(`/v1/engagement/notices/${nid}/submit`, { business_date: TD }, { idempotencyKey: newKey('r25-noticesub') }) : { status: 0 }
  const dec = nid ? await hr.post(`/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI_TEST R25 HR 审批公告', business_date: TD }, { idempotencyKey: newKey('r25-noticedec') }) : { status: 0 }
  const pub = nid ? await hr.post(`/v1/engagement/notices/${nid}/publish`, { business_date: TD }, { idempotencyKey: newKey('r25-noticepub') }) : { status: 0 }
  rec(
    'R25-E2-NOTICE-GOVERNANCE',
    '',
    '空标题/正文 422；创建公告 201→提交 201→HR 审批 200→发布 200，DB PUBLISHED/revision 1',
    notice.status === 201 && nid > 0 && noticeBad.status === 422 && sub.status === 201 && dec.status === 200 && pub.status === 200 && one(`SELECT CONCAT(status,'|',revision_no) FROM notices WHERE id=${nid}`) === 'PUBLISHED|1',
    { create: notice.status, id: nid, badCreate: noticeBad.status, submit: sub.status, decision: dec.status, publish: pub.status, db: row(`SELECT id,aggregate_id,status,revision_no,publish_at FROM notices WHERE id=${nid}`), reason: pub.body?.data?.reason, fields: pub.body?.data?.fields },
  )
  const list = await admin.get('/v1/engagement/notices?filter=all&page=1&page_size=100')
  const seen = (j(list).items ?? []).find(x => Number(x.id) === nid)
  const ack = nid ? await admin.post(`/v1/engagement/notices/${nid}/acknowledge`, {}, { idempotencyKey: newKey('r25-ack') }) : { status: 0 }
  const ackAgain = nid ? await admin.post(`/v1/engagement/notices/${nid}/acknowledge`, {}, { idempotencyKey: newKey('r25-ack2') }) : { status: 0 }
  const reads = nid ? await admin.get(`/v1/engagement/notices/${nid}/reads`) : { status: 0 }
  const readsExport = nid ? await admin.getText(`/v1/engagement/notices/${nid}/reads/export`) : { status: 0, text: '' }
  rec(
    'R25-E3-NOTICE-ACK-READS',
    '',
    '公告列表可见；确认回执 200 且重复确认幂等仅 1 行；回执列表与导出 200',
    list.status === 200 && !!seen && ack.status === 200 && ackAgain.status === 200 && one(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${nid}`) === '1' && reads.status === 200 && readsExport.status === 200 && readsExport.text.length > 0,
    { list: list.status, found: !!seen, ack: ack.status, ackAgain: ackAgain.status, ackRows: one(`SELECT COUNT(*) FROM notice_acknowledgements WHERE notice_id=${nid}`), reads: reads.status, export: readsExport.status, exportBytes: readsExport.text.length },
  )
  const retract = nid ? await admin.post(`/v1/engagement/notices/${nid}/retract`, {}, { idempotencyKey: newKey('r25-retract') }) : { status: 0 }
  const rev = nid ? await admin.post(`/v1/engagement/notices/${nid}/revisions`, { business_date: TD }, { idempotencyKey: newKey('r25-revision') }) : { status: 0 }
  const revId = Number(j(rev).id)
  const revList = nid ? await admin.get(`/v1/engagement/notices/${nid}/revisions`) : { status: 0 }
  rec(
    'R25-E4-NOTICE-REVISION',
    '',
    '已发布公告撤回 200；基于撤回修订创建 revision 2 DRAFT，previous_revision_id 指向原公告；原修订保持 RETRACTED',
    retract.status === 200 && rev.status === 201 && revId > 0 && revList.status === 200 && one(`SELECT CONCAT(status,'|',revision_no,'|',COALESCE(previous_revision_id,0)) FROM notices WHERE id=${revId}`) === `DRAFT|2|${nid}` && one(`SELECT status FROM notices WHERE id=${nid}`) === 'RETRACTED',
    { retract: retract.status, revision: rev.status, revId, revisionsList: revList.status, oldDb: row(`SELECT id,status,revision_no FROM notices WHERE id=${nid}`), newDb: revId ? row(`SELECT id,status,revision_no,previous_revision_id FROM notices WHERE id=${revId}`) : null, reason: rev.body?.data?.reason, fields: rev.body?.data?.fields },
  )

  // Notice 2: publish → remind → retract → archive → restore
  const n2 = await admin.post(
    '/v1/engagement/notices',
    { title: `AI_TEST R25 公告2 ${ST}`, body: `AI_TEST R25 公告2正文 ${ST}`, audience: 'ALL', requiresAck: false, approval_required: true, business_date: TD },
    { idempotencyKey: newKey('r25-notice2') },
  )
  const n2id = Number(j(n2).id)
  if (n2id) {
    await admin.post(`/v1/engagement/notices/${n2id}/submit`, { business_date: TD }, { idempotencyKey: newKey('r25-n2sub') })
    await hr.post(`/v1/engagement/notices/${n2id}/decision`, { action: 'APPROVE', comment: 'AI_TEST R25 审批公告2', business_date: TD }, { idempotencyKey: newKey('r25-n2dec') })
    const pub2 = await hr.post(`/v1/engagement/notices/${n2id}/publish`, { business_date: TD }, { idempotencyKey: newKey('r25-n2pub') })
    const rem = await admin.post(`/v1/engagement/notices/${n2id}/remind`, { business_date: TD }, { idempotencyKey: newKey('r25-n2remind') })
    const retr2 = await admin.post(`/v1/engagement/notices/${n2id}/retract`, {}, { idempotencyKey: newKey('r25-n2retr') })
    const arch = await admin.post(`/v1/engagement/notices/${n2id}/archive`, { reason: 'AI_TEST R25 归档公告2', business_date: TD }, { idempotencyKey: newKey('r25-n2arch') })
    const rest = await admin.post(`/v1/engagement/notices/${n2id}/restore`, {}, { idempotencyKey: newKey('r25-n2rest') })
    rec(
      'R25-E5-NOTICE-REMIND-ARCHIVE-RESTORE',
      '',
      '已发布公告：催办 200→撤回 200→归档 200→恢复 200，最终回到 APPROVED',
      pub2.status === 200 && rem.status === 200 && retr2.status === 200 && arch.status === 200 && rest.status === 200 && one(`SELECT status FROM notices WHERE id=${n2id}`) === 'APPROVED',
      { id: n2id, publish: pub2.status, remind: rem.status, retract: retr2.status, archive: arch.status, restore: rest.status, finalDb: one(`SELECT status FROM notices WHERE id=${n2id}`), archiveReason: arch.body?.data?.reason },
    )
  }
  // Draft trash / restore
  const draft = await admin.post(
    '/v1/engagement/notices',
    { title: `AI_TEST R25 草稿 ${ST}`, body: `AI_TEST R25 草稿正文 ${ST}`, audience: 'ALL', requiresAck: false, approval_required: true, business_date: TD },
    { idempotencyKey: newKey('r25-draft') },
  )
  const did = Number(j(draft).id)
  if (did) {
    const trash = await admin.del(`/v1/engagement/notices/${did}?reason=${encodeURIComponent('AI_TEST R25 移入回收站')}&business_date=${TD}`, undefined, { idempotencyKey: newKey('r25-trash') })
    const trashed = one(`SELECT trashed_at IS NOT NULL FROM notice_aggregates WHERE id=(SELECT aggregate_id FROM notices WHERE id=${did})`)
    const restoreTrash = await admin.post(`/v1/engagement/notices/${did}/restore-trash`, { business_date: TD }, { idempotencyKey: newKey('r25-restore-trash') })
    const restored = one(`SELECT trashed_at IS NULL FROM notice_aggregates WHERE id=(SELECT aggregate_id FROM notices WHERE id=${did})`)
    rec(
      'R25-E6-NOTICE-TRASH-RESTORE',
      '',
      '草稿公告软删 200，aggregate.trashed_at 非空；恢复回收站 200 后清空',
      [200, 201].includes(trash.status) && trashed === '1' && restoreTrash.status === 200 && restored === '1',
      { id: did, trash: trash.status, trashed, restore: restoreTrash.status, restored, reason: trash.body?.data?.reason },
    )
  }
  const ntpl = await admin.post(
    '/v1/engagement/notice-templates',
    { code: `AI_R25_NTPL_${ST}`.slice(0, 64), name: 'AI_TEST R25 公告模板', body_template: '各位 {{name}}：{{content}}', variables: ['name', 'content'] },
    { idempotencyKey: newKey('r25-ntpl') },
  )
  rec(
    'R25-E7-NOTICE-TEMPLATE',
    '',
    '创建公告模板 201 且 DB 落库',
    ntpl.status === 201 && Number(j(ntpl).id) > 0 && one(`SELECT COUNT(*) FROM notice_templates WHERE code='AI_R25_NTPL_${ST}'`) === '1',
    { status: ntpl.status, id: j(ntpl).id, reason: ntpl.body?.data?.reason },
  )

  // ===== 2. Notifications =====
  const tplCode = `AI_R25_TNT_${ST}`.toUpperCase().slice(0, 64)
  const tpl = await admin.post(
    '/v1/notification-templates',
    { code: tplCode, channel: 'IN_APP', subject: 'AI_TEST R25 通知', body: '正文 {{name}}' },
    { idempotencyKey: newKey('r25-ntpl') },
  )
  const tplDup = await admin.post(
    '/v1/notification-templates',
    { code: tplCode, channel: 'IN_APP', subject: '重复', body: '重复' },
    { idempotencyKey: newKey('r25-ntpldup') },
  )
  rec(
    'R25-E8-NOTIFICATION-TEMPLATE',
    '',
    '通知模板创建 201 且 DB 落库；重复 code 409 NOTIFICATION_TEMPLATE_EXISTS',
    tpl.status === 201 && tplDup.status === 409 && tplDup.body?.data?.reason === 'NOTIFICATION_TEMPLATE_EXISTS' && one(`SELECT COUNT(*) FROM notification_templates WHERE code='${tplCode}'`) === '1',
    { status: tpl.status, code: tplCode, dup: tplDup.status, dupReason: tplDup.body?.data?.reason },
  )
  const evt = `AI_R25_EVT_${ST}`
  const d1 = await admin.post('/v1/notifications/dispatch', { event_key: evt, template_code: tplCode, recipient_user_id: 2, variables: { name: 'HR' } }, { idempotencyKey: newKey('r25-disp1') })
  const d2 = await admin.post('/v1/notifications/dispatch', { event_key: evt, template_code: tplCode, recipient_user_id: 2, variables: { name: 'HR' } }, { idempotencyKey: newKey('r25-disp2') })
  const outboxRows = one(`SELECT COUNT(*) FROM notification_outbox WHERE event_key='${evt}'`)
  const deliveryId = Number(one(`SELECT id FROM notification_deliveries WHERE notification_outbox_id IN (SELECT id FROM notification_outbox WHERE event_key='${evt}') ORDER BY id DESC LIMIT 1`))
  const delivDb = deliveryId ? one(`SELECT CONCAT(channel,'|',status,'|',attempts,'|',COALESCE(last_error,'')) FROM notification_deliveries WHERE id=${deliveryId}`) : ''
  const retry = deliveryId ? await admin.post(`/v1/notifications/deliveries/${deliveryId}/retry`, {}, { idempotencyKey: newKey('r25-nretry') }) : { status: 0 }
  const delivAfter = deliveryId ? one(`SELECT CONCAT(status,'|',attempts,'|',COALESCE(last_error,'')) FROM notification_deliveries WHERE id=${deliveryId}`) : ''
  rec(
    'R25-E9-NOTIFICATION-DISPATCH',
    '',
    '通知派发成功/重放各 200/201，同 event_key 仅 1 条 outbox；无 provider 时 delivery FAILED/attempts1/NO_PROVIDER_CONFIGURED，不伪造 sent_at；重试 200 attempts=2',
    [200, 201].includes(d1.status) && [200, 201].includes(d2.status) && outboxRows === '1' && deliveryId > 0 && delivDb === 'IN_APP|FAILED|1|NO_PROVIDER_CONFIGURED' && retry.status === 200 && delivAfter === 'FAILED|2|NO_PROVIDER_CONFIGURED',
    { first: d1.status, second: d2.status, outboxRows, deliveryId, delivDb, retry: retry.status, delivAfter, fields: d1.body?.data?.fields },
  )

  // ===== 3. System settings =====
  const dictCode = `AI_R25_D_${ST.slice(-8)}`
  const dict = await admin.post('/v1/system/dictionaries', { type: 'AI_R25_TYPE', code: dictCode, label: 'AI_TEST R25 字典项', sort_order: 10, active: true }, { idempotencyKey: newKey('r25-dict') })
  const did2 = Number(j(dict).id)
  const dictDup = await admin.post('/v1/system/dictionaries', { type: 'AI_R25_TYPE', code: dictCode, label: '重复' }, { idempotencyKey: newKey('r25-dictdup') })
  const dictUpd = did2 ? await admin.patch(`/v1/system/dictionaries/${did2}`, { label: 'AI_TEST R25 字典项改', active: false }, { idempotencyKey: newKey('r25-dictu') }) : { status: 0 }
  rec(
    'R25-E10-SYSTEM-DICTIONARY',
    '',
    '字典项创建 201、重复 409 DICTIONARY_ENTRY_EXISTS；更新 200 且 DB label/active 一致',
    dict.status === 201 && did2 > 0 && dictDup.status === 409 && dictDup.body?.data?.reason === 'DICTIONARY_ENTRY_EXISTS' && dictUpd.status === 200 && one(`SELECT CONCAT(label,'|',active) FROM sys_dictionaries WHERE id=${did2}`) === 'AI_TEST R25 字典项改|0',
    { status: dict.status, id: did2, dup: dictDup.status, dupReason: dictDup.body?.data?.reason, update: dictUpd.status, db: row(`SELECT id,type,code,label,active FROM sys_dictionaries WHERE id=${did2}`) },
  )
  const paramKey = `ai.r25.param.${ST}`.toLowerCase()
  const paramBad = await admin.put('/v1/system/parameters', { key: paramKey, value: 'x', predicate: '1=1' }, { idempotencyKey: newKey('r25-pbad') })
  const param = await admin.put('/v1/system/parameters', { key: paramKey, scope: 'COMPANY', value: 'AI_TEST R25 参数值', sensitive: false }, { idempotencyKey: newKey('r25-param') })
  const paramDb = one(`SELECT CONCAT(scope,'|',sensitive,'|',JSON_UNQUOTE(JSON_EXTRACT(value_json,'$.value'))) FROM sys_parameters WHERE \`key\`='${paramKey}'`)
  const secretKey = `ai.r25.secret.${ST}`.toLowerCase()
  const secret = await admin.put('/v1/system/parameters', { key: secretKey, scope: 'COMPANY', value: 'AI_TEST_R25_SECRET_123', sensitive: true }, { idempotencyKey: newKey('r25-secret') })
  const secDb = one(`SELECT CONCAT(sensitive,'|',JSON_TYPE(value_json),'|',JSON_CONTAINS(CAST(value_json AS CHAR),'"AI_TEST_R25_SECRET_123"')) FROM sys_parameters WHERE \`key\`='${secretKey}'`)
  rec(
    'R25-E11-SYSTEM-PARAMETERS',
    '',
    'predicate 非法参数 422；普通参数 200 且 DB 值正确；敏感参数响应 value=null/masked=true，DB 加密且不含明文',
    paramBad.status === 422 && paramBad.body?.data?.reason === 'INVALID_PARAMETER_SHAPE' && param.status === 200 && paramDb === 'COMPANY|0|AI_TEST R25 参数值' && secret.status === 200 && j(secret).value === null && j(secret).masked === true && !JSON.stringify(secret.body).includes('AI_TEST_R25_SECRET_123') && secDb.startsWith('1|STRING|0'),
    { bad: paramBad.status, badReason: paramBad.body?.data?.reason, param: param.status, paramDb, secret: secret.status, secDb, secretBody: j(secret) },
  )
  const flags = await admin.get('/v1/platform/features')
  const flagOn = await admin.put('/v1/platform/features/payroll_enabled', { enabled: true, reason: 'AI_TEST R25 开启 payroll 开关验证后恢复' }, { idempotencyKey: newKey('r25-flagon') })
  const flagDbOn = one(`SELECT enabled FROM feature_flags WHERE flag='payroll_enabled'`)
  const flagOff = await admin.put('/v1/platform/features/payroll_enabled', { enabled: false, reason: 'AI_TEST R25 恢复 payroll 开关为关闭' }, { idempotencyKey: newKey('r25-flagonoff') })
  const flagShort = await admin.put('/v1/platform/features/payroll_enabled', { enabled: true, reason: 'short' }, { idempotencyKey: newKey('r25-flagshort') })
  const flagDbOff = one(`SELECT enabled FROM feature_flags WHERE flag='payroll_enabled'`)
  rec(
    'R25-E12-FEATURE-FLAGS',
    '',
    '功能开关列表 200 含 5 项；payroll_enabled 开启→DB 1，恢复关闭→DB 0；过短 reason 422 且不改变状态',
    flags.status === 200 && (j(flags).items ?? []).length === 5 && flagOn.status === 200 && flagDbOn === '1' && flagOff.status === 200 && flagDbOff === '0' && flagShort.status === 422,
    { flags: (j(flags).items ?? []).map(x => `${x.flag}:${x.enabled}`), on: flagOn.status, dbOn: flagDbOn, off: flagOff.status, dbOff: flagDbOff, short: flagShort.status, shortReason: flagShort.body?.data?.reason },
  )
  const calendar = await admin.get('/v1/time/calendars?year=2026')
  const fieldPolicies = await admin.get('/v1/system/field-policies')
  const dataScopes = await admin.get('/v1/system/data-scopes')
  rec(
    'R25-E13-SYSTEM-READS',
    '',
    '公司日历年 2026、字段策略、数据范围读接口均 200',
    calendar.status === 200 && fieldPolicies.status === 200 && dataScopes.status === 200,
    { calendar: calendar.status, calendarKeys: Object.keys(j(calendar)).slice(0, 8), fieldPolicies: fieldPolicies.status, dataScopes: dataScopes.status },
  )

  // ===== 4. Imports =====
  async function uploadCsv(csv, filename, mime = 'text/csv') {
    const fd = new FormData()
    fd.append('type', 'employees')
    fd.append('mode', 'create')
    fd.append('file', new Blob([csv], { type: mime }), filename)
    const r = await fetch(base + '/v1/imports/jobs', {
      method: 'POST',
      headers: { Accept: 'application/json', Cookie: adminSession.cookie, 'X-CSRF-Token': adminSession.csrf, 'Idempotency-Key': newKey('r25-imupload') },
      body: fd,
    })
    const text = await r.text()
    let body = null
    try {
      body = JSON.parse(text)
    } catch {}
    return { status: r.status, body }
  }
  const header = ['员工编号', '姓名', '部门编码', '岗位编码', '入职日期', '雇佣类型', '工作地点', '基本工资(分)', '币种', '邮箱', '手机号']
  const impEmpNo = `AI_R25_IMP_${ST}`.slice(0, 40)
  const impEmail = `ai_r25_imp_${ST}@example.test`
  const csv = '\uFEFF' + [header.join(','), [impEmpNo, `AI_TEST导入员工_${ST.slice(-4)}`, 'FACTORYHR-HQ', '', TD, 'FULL_TIME', '上海', '700000', 'CNY', impEmail, '13800001234'].join(',')].join('\r\n')
  const up = await uploadCsv(csv, `ai-r25-emp-${ST}.csv`)
  const impJobId = Number(up.body?.data?.id ?? up.body?.data?.job_id)
  created.importJobId = impJobId
  created.importEmployeeNo = impEmpNo
  const val = impJobId ? await admin.post(`/v1/imports/jobs/${impJobId}/validate`, {}, { idempotencyKey: newKey('r25-imval') }) : { status: 0 }
  const vd = j(val)
  const badHash = impJobId ? await admin.post(`/v1/imports/jobs/${impJobId}/commit`, { preview_hash: '0'.repeat(64) }, { idempotencyKey: newKey('r25-imbad') }) : { status: 0 }
  const preCommitEmp = one(`SELECT COUNT(*) FROM employments WHERE employee_no='${impEmpNo}'`)
  const preCommitUsers = one(`SELECT COUNT(*) FROM users WHERE email='${impEmail}'`)
  const commit = impJobId ? await admin.post(`/v1/imports/jobs/${impJobId}/commit`, { preview_hash: vd.preview_hash }, { idempotencyKey: newKey('r25-imcommit') }) : { status: 0 }
  let detail = impJobId ? await admin.get(`/v1/imports/jobs/${impJobId}`) : { status: 0 }
  let rowIndexes = (j(detail).rows ?? []).filter(x => Number(x.source_row) > 1)
  let impCase = Number(rowIndexes.map(x => Number(x.entity_id ?? 0)).find(x => x > 0) ?? 0)
  for (let i = 0; i < 12 && !impCase; i++) {
    await new Promise(r => setTimeout(r, 500))
    detail = await admin.get(`/v1/imports/jobs/${impJobId}`)
    rowIndexes = (j(detail).rows ?? []).filter(x => Number(x.source_row) > 1)
    impCase = Number(rowIndexes.map(x => Number(x.entity_id ?? 0)).find(x => x > 0) ?? 0)
  }
  const afterCommitEmp = one(`SELECT COUNT(*) FROM employments WHERE employee_no='${impEmpNo}'`)
  const impAppr = impCase ? await hr.post(`/v1/cases/${impCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 HR 审批导入入职' }, { idempotencyKey: newKey('r25-imapp') }) : { status: 0 }
  const impEmpRow = row(`SELECT e.id,e.employee_no,e.status,a.org_unit_id,t.work_location,t.base_salary_minor,t.salary_currency FROM employments e JOIN assignments a ON a.employment_id=e.id JOIN employment_terms t ON t.employment_id=e.id WHERE e.employee_no='${impEmpNo}' ORDER BY a.id DESC,t.id DESC LIMIT 1`)
  const impUsersAfter = one(`SELECT COUNT(*) FROM users WHERE email='${impEmail}'`)
  rec(
    'R25-E14-IMPORT-EMPLOYEE-ONBOARDING',
    '',
    'CSV 上传 201→校验 valid=1/invalid=0→错误 preview_hash 409→提交 200 且预检/提交后均无 Employee（生成候选 Case）→HR 审批 200 APPLIED→创建员工 ACTIVE/org1/上海/700000 CNY；全程不创建 IAM 用户',
    up.status === 201 &&
      impJobId > 0 &&
      val.status === 200 &&
      Number(vd.valid_rows) === 1 &&
      Number(vd.invalid_rows) === 0 &&
      [409, 422].includes(badHash.status) &&
      commit.status === 200 &&
      impCase > 0 &&
      preCommitEmp === '0' &&
      afterCommitEmp === '0' &&
      impAppr.status === 200 &&
      one(`SELECT effect_status FROM cases WHERE id=${impCase}`) === 'APPLIED' &&
      impEmpRow?.status === 'ACTIVE' &&
      Number(impEmpRow?.org_unit_id) === 1 &&
      Number(impEmpRow?.base_salary_minor) === 700000 &&
      impEmpRow?.salary_currency === 'CNY' &&
      impUsersAfter === '0',
    { upload: up.status, jobId: impJobId, validate: val.status, valid: vd.valid_rows, invalid: vd.invalid_rows, badHash: badHash.status, badHashReason: badHash.body?.data?.reason, commit: commit.status, jobStatus: j(detail).status, rows: rowIndexes.map(x => ({ source_row: x.source_row, status: x.status, entity_type: x.entity_type, entity_id: x.entity_id })), caseId: impCase, preCommitEmp, afterCommitEmp, approve: impAppr.status, effect: impCase ? one(`SELECT effect_status FROM cases WHERE id=${impCase}`) : null, impEmpRow, usersAfter: impUsersAfter, fields: up.body?.data?.fields },
  )

  // Invalid org row + errors CSV auth for anonymous
  const badEmpNo = `AI_R25_IMPBAD_${ST}`.slice(0, 40)
  const badCsv = '\uFEFF' + [header.join(','), [badEmpNo, 'AI_TEST坏部门行', 'NO-SUCH-ORG', '', TD, 'FULL_TIME', '上海', '', '', '', ''].join(',')].join('\r\n')
  const u2 = await uploadCsv(badCsv, `ai-r25-bad-${ST}.csv`)
  const jid2 = Number(u2.body?.data?.id ?? u2.body?.data?.job_id)
  const v2 = jid2 ? await admin.post(`/v1/imports/jobs/${jid2}/validate`, {}, { idempotencyKey: newKey('r25-imv2') }) : { status: 0 }
  const errs = jid2 ? await admin.get(`/v1/imports/jobs/${jid2}/errors`) : { status: 0 }
  const errsCsv = jid2 ? await admin.getText(`/v1/imports/jobs/${jid2}/errors.csv`) : { status: 0, text: '' }
  const anonErr = jid2
    ? await fetch(`${base}/v1/imports/jobs/${jid2}/errors.csv`, { headers: { Accept: 'text/csv' } })
    : { status: 0 }
  const badFormat = await uploadCsv('not a csv', `ai-r25-${ST}.txt`, 'text/plain')
  rec(
    'R25-E15-IMPORT-INVALID-ERRORS',
    '',
    '非法部门 CSV 校验 invalid_rows=1，错误列表/错误 CSV 200；匿名下载错误 CSV 401；非 CSV 文本上传 4xx；不写入员工',
    u2.status === 201 && jid2 > 0 && v2.status === 200 && Number(j(v2).invalid_rows) === 1 && errs.status === 200 && (j(errs).items ?? []).length >= 1 && errsCsv.status === 200 && anonErr.status === 401 && badFormat.status >= 400 && one(`SELECT COUNT(*) FROM employments WHERE employee_no='${badEmpNo}'`) === '0',
    { upload: u2.status, jobId: jid2, validate: v2.status, invalid: j(v2).invalid_rows, errorsStatus: errs.status, errorItems: (j(errs).items ?? []).length, errorsCsv: errsCsv.status, errorsCsvBytes: errsCsv.text.length, anonErrorsCsv: anonErr.status, badFormatStatus: badFormat.status, badFormatReason: badFormat.body?.data?.reason, dbWritten: one(`SELECT COUNT(*) FROM employments WHERE employee_no='${badEmpNo}'`) },
  )

  // ===== 5. Reporting & audit =====
  const defs = await admin.get('/v1/reporting/definitions?page=1&page_size=100')
  const run = await admin.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD }, { idempotencyKey: newKey('r25-rpt') })
  rec(
    'R25-E16-REPORTING-RUN',
    '',
    '报表定义列表 200（>=7）；运行 WORKFORCE_HEADCOUNT 200，返回 columns/rows 且 total>0',
    defs.status === 200 && (j(defs).items ?? []).length >= 7 && run.status === 200 && Array.isArray(j(run).columns) && Array.isArray(j(run).rows) && Number(j(run).total) > 0,
    { definitions: defs.status, defCount: (j(defs).items ?? []).length, codes: (j(defs).items ?? []).map(x => x.code), run: run.status, total: j(run).total, rowCount: (j(run).rows ?? []).length, columns: (j(run).columns ?? []).map(c => c.key ?? c) },
  )

  // Subscription: valid recipient 2, invalid recipient 4 (no report read)
  const subBadRecipient = await admin.post('/v1/reporting/subscriptions', { definition_code: 'WORKFORCE_HEADCOUNT', recipient_user_id: 4, frequency: 'MONTHLY', filters: {} }, { idempotencyKey: newKey('r25-sub-badr') })
  const subCreate = await admin.post('/v1/reporting/subscriptions', { definition_code: 'WORKFORCE_HEADCOUNT', recipient_user_id: 2, frequency: 'MONTHLY', filters: {} }, { idempotencyKey: newKey('r25-sub') })
  const subId = Number(j(subCreate).id)
  created.subscriptionId = subId
  const subList = await admin.get('/v1/reporting/subscriptions?page=1&page_size=20')
  let subUpdate = null
  let subDel = null
  if (subId) {
    const sdb = await admin.get('/v1/reporting/subscriptions?page=1&page_size=20')
    const existing = (j(sdb).items ?? []).find(x => Number(x.id) === subId)
    // Update expects expected_version and optional fields; inspect contract if present.
    subUpdate = await admin.patch(`/v1/reporting/subscriptions/${subId}`, { expected_version: Number(existing?.version ?? 1), frequency: 'WEEKLY', enabled: true, reason: 'AI_TEST R25 更新订阅频率' }, { idempotencyKey: newKey('r25-subupd') })
    subDel = await admin.del(`/v1/reporting/subscriptions/${subId}`, { reason: 'AI_TEST R25 删除测试订阅' }, { idempotencyKey: newKey('r25-subdel') })
  }
  const execProbe = await admin.get('/v1/reporting/subscription-executions/999999')
  rec(
    'R25-E17-REPORTING-SUBSCRIPTION',
    '',
    '收件人无报表读取权（user 4）订阅被 422/403 拒绝；合法订阅 201；列表可见；更新/删除按实际结果；执行记录不存在返回 404（路由可达）',
    [403, 422].includes(subBadRecipient.status) &&
      subCreate.status === 201 &&
      subId > 0 &&
      subList.status === 200 &&
      execProbe.status === 404 &&
      [200, 204].includes(subUpdate?.status) &&
      [200, 204].includes(subDel?.status),
    { badRecipient: subBadRecipient.status, badReason: subBadRecipient.body?.data?.reason, create: subCreate.status, subId, list: subList.status, listCount: (j(subList).items ?? []).length, update: subUpdate?.status, updateReason: subUpdate?.body?.data?.reason, updateFields: subUpdate?.body?.data?.fields, delete: subDel?.status, deleteReason: subDel?.body?.data?.reason, execProbe: execProbe.status },
  )

  // Reporting export (worker asynchronous)
  const exp = await admin.post('/v1/reporting/exports', { definition_code: 'WORKFORCE_HEADCOUNT', purpose: 'BUSINESS_OPERATION', fields: ['employee', 'employee_no', 'org_path', 'status'], as_of: TD }, { idempotencyKey: newKey('r25-rexp') })
  const expId = Number(j(exp).id)
  created.reportExportId = expId
  let polled = null
  for (let i = 0; i < 24 && expId; i++) {
    const h = await admin.get('/v1/reporting/exports?page=1&page_size=20')
    polled = (j(h).items ?? []).find(x => Number(x.id) === expId)
    if (polled?.status === 'COMPLETED' || polled?.status === 'FAILED') break
    await new Promise(r => setTimeout(r, 500))
  }
  let dl = { status: 0, text: '' }
  if (polled?.status === 'COMPLETED' && typeof polled.downloadUrl === 'string') {
    const u = new URL(polled.downloadUrl)
    dl = await admin.getText(u.pathname + u.search)
  }
  const expJobRow = expId ? row(`SELECT id,status,row_count,download_count,max_downloads FROM export_jobs WHERE id=${expId}`) : null
  rec(
    'R25-E18-REPORTING-EXPORT',
    '',
    '报表导出请求 202；worker 完成 COMPLETED（或记录实际失败）；下载 200 CSV 行数=rowCount+表头，DB download_count 记录',
    exp.status === 202 && expId > 0 && polled?.status === 'COMPLETED' && dl.status === 200 && dl.text.split(/\r?\n/).filter(Boolean).length >= Number(polled.rowCount) + 1 && Number(expJobRow?.download_count) >= 1,
    { create: exp.status, expId, polledStatus: polled?.status, rowCount: polled?.rowCount, download: dl.status, bytes: dl.text.length, sha256: dl.text ? sha(dl.text) : null, lines: dl.text ? dl.text.split(/\r?\n/).filter(Boolean).length : 0, header: dl.text.split(/\r?\n/)[0]?.slice(0, 120), db: expJobRow, failureReason: polled?.failureReason, createReason: exp.body?.data?.reason },
  )

  // Audit events / export
  const audit = await admin.get('/v1/audit/events?page=1&page_size=5')
  const auditOk = await admin.post('/v1/audit/events/export', { fields: ['event_type', 'result', 'user_id', 'request_id', 'occurred_at'], from: TD }, { idempotencyKey: newKey('r25-audok') })
  const auditBad = await admin.post('/v1/audit/events/export', { fields: ['event_type', 'password_hash'] }, { idempotencyKey: newKey('r25-audbad') })
  const auditMany = await admin.post('/v1/audit/events/export', { fields: ['event_type', 'result', 'user_id', 'request_id', 'occurred_at', 'id'] }, { idempotencyKey: newKey('r25-audmany') })
  rec(
    'R25-E19-AUDIT-EVENTS-EXPORT',
    '',
    '审计事件列表 200；5 个白名单字段导出 200 有数据且字段顺序一致；非法字段/超过 5 字段均 422 EXPORT_FIELD_NOT_ALLOWED',
    audit.status === 200 && auditOk.status === 200 && (j(auditOk).rows ?? []).length > 0 && (j(auditOk).fields ?? []).join(',') === 'event_type,result,user_id,request_id,occurred_at' && auditBad.status === 422 && auditBad.body?.data?.reason === 'EXPORT_FIELD_NOT_ALLOWED' && auditMany.status === 422,
    { audit: audit.status, total: j(audit).total, export: auditOk.status, fields: j(auditOk).fields, rowsReturned: (j(auditOk).rows ?? []).length, bad: auditBad.status, badReason: auditBad.body?.data?.reason, tooMany: auditMany.status },
  )
  const ar = await admin.get('/v1/access-review')
  rec(
    'R25-E20-ACCESS-REVIEW',
    '',
    '访问复核投影 200 返回 unused_high_risk_bindings/sod_risks/generated_at 数组与时间',
    ar.status === 200 && Array.isArray(j(ar).unused_high_risk_bindings) && Array.isArray(j(ar).sod_risks) && typeof j(ar).generated_at === 'string',
    { status: ar.status, unused: (j(ar).unused_high_risk_bindings ?? []).length, sodRisks: (j(ar).sod_risks ?? []).length, generatedAt: j(ar).generated_at },
  )

  // ===== 6. IAM user lifecycle =====
  const uname = `ai_r25_iam_${ST}`.toLowerCase()
  const email = `ai_r25_iam_${ST}@example.test`
  const newPw = `AI-R25-New!${ST.slice(-6)}`
  const cu = await admin.post('/v1/users', { username: uname, email, display_name: 'AI_TEST R25 IAM 用户', password: demoPassword, reason: 'AI_TEST R25 创建 IAM 生命周期账号' }, { idempotencyKey: newKey('r25-iamuser') })
  const uid = Number(j(cu).id)
  created.iamUserId = uid
  const dup = uid ? await admin.post('/v1/users', { username: uname, email: `dup_${email}`, display_name: 'dup', password: demoPassword }, { idempotencyKey: newKey('r25-iamdup') }) : { status: 0 }
  const shortPwd = await admin.post('/v1/users', { username: `${uname}_s`, email: `s_${email}`, password: 'short', display_name: '短密码' }, { idempotencyKey: newKey('r25-iamshort') })
  const badPatch = uid ? await admin.patch(`/v1/users/${uid}`, { status: 'DISABLED', reason: 'AI_TEST 尝试绕过专用停用端点' }, { idempotencyKey: newKey('r25-iambadpatch') }) : { status: 0 }
  const upd = uid ? await admin.patch(`/v1/users/${uid}`, { display_name: 'AI_TEST R25 IAM 用户改', reason: 'AI_TEST 更新显示名' }, { idempotencyKey: newKey('r25-iamupd') }) : { status: 0 }
  rec(
    'R25-E21-IAM-USER-CREATE',
    '',
    '创建用户 201，DB ACTIVE/auth_version 1/display_name 更新；重复用户名 409/422；短密码 422；PATCH status 被 422 DEDICATED_USER_STATUS_ENDPOINT 拒绝',
    cu.status === 201 && uid > 0 && [409, 422].includes(dup.status) && shortPwd.status === 422 && badPatch.status === 422 && badPatch.body?.data?.reason === 'DEDICATED_USER_STATUS_ENDPOINT' && upd.status === 200 && one(`SELECT CONCAT(status,'|',display_name) FROM users WHERE id=${uid}`) === 'ACTIVE|AI_TEST R25 IAM 用户改',
    { create: cu.status, uid, dup: dup.status, dupReason: dup.body?.data?.reason, shortPwd: shortPwd.status, badPatch: badPatch.status, badPatchReason: badPatch.body?.data?.reason, update: upd.status, db: row(`SELECT id,username,status,auth_version,display_name FROM users WHERE id=${uid}`) },
  )
  if (uid) {
    const loginBefore = await login(uname)
    let sessionBefore = loginBefore.status === 200 ? client(loginBefore.session) : null
    const dis = await admin.post(`/v1/users/${uid}/disable`, { reason: 'AI_TEST R25 停用带活跃会话账号' }, { idempotencyKey: newKey('r25-iamdisable') })
    const oldMe = sessionBefore ? await sessionBefore.get('/v1/me') : { status: 0 }
    const loginDisabled = await login(uname)
    const en = await admin.post(`/v1/users/${uid}/enable`, { reason: 'AI_TEST R25 启用账号' }, { idempotencyKey: newKey('r25-iamenable') })
    const rp = await admin.post(`/v1/users/${uid}/reset-password`, { new_password: newPw, reason: 'AI_TEST R25 重置密码' }, { idempotencyKey: newKey('r25-iamreset') })
    const loginOld = await login(uname, demoPassword)
    const loginNew = await login(uname, newPw)
    let sessionNew = loginNew.status === 200 ? client(loginNew.session) : null
    const rev = await admin.post(`/v1/users/${uid}/revoke-sessions`, { reason: 'AI_TEST R25 撤销会话' }, { idempotencyKey: newKey('r25-iamrevoke') })
    const afterRev = sessionNew ? await sessionNew.get('/v1/me') : { status: 0 }
    const activeSessions = one(`SELECT COUNT(*) FROM sessions WHERE user_id=${uid} AND revoked_at IS NULL`)
    rec(
      'R25-E22-IAM-USER-LIFECYCLE',
      '',
      '登录 200→停用后旧会话 401 且停用期间登录失败；启用 200→重置密码 200 后旧密码失败/新密码 200；撤销会话 200 后旧会话 401 且 DB 活跃会话 0',
      loginBefore.status === 200 && dis.status === 200 && oldMe.status === 401 && loginDisabled.status !== 200 && en.status === 200 && rp.status === 200 && loginOld.status !== 200 && loginNew.status === 200 && rev.status === 200 && afterRev.status === 401 && activeSessions === '0',
      { loginBefore: loginBefore.status, disable: dis.status, oldSessionMe: oldMe.status, loginWhileDisabled: loginDisabled.status, enable: en.status, reset: rp.status, oldPasswordLogin: loginOld.status, newPasswordLogin: loginNew.status, revoke: rev.status, sessionAfterRevoke: afterRev.status, activeSessions, db: row(`SELECT status,auth_version FROM users WHERE id=${uid}`) },
    )
  }

  // ===== 7. Security negatives =====
  const noCsrf = await fetch(base + '/v1/benefits/plans', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Cookie: adminSession.cookie },
    body: '{}',
  })
  const noCsrfJson = await noCsrf.json().catch(() => null)
  const unknown = await admin.get('/v1/definitely-not-a-route-r25')
  const sqli = await admin.get('/v1/employees?q=' + encodeURIComponent("' OR 1=1 --") + '&page=1&page_size=5')
  rec(
    'R25-E23-SECURITY-NEGATIVES',
    '',
    '带会话无 CSRF 的写请求 419 CSRF_FAILED；未知路由 404；员工搜索注入串 200 且无 500/异常',
    noCsrf.status === 419 && noCsrfJson?.data?.reason === 'CSRF_FAILED' && unknown.status === 404 && sqli.status === 200,
    { noCsrf: noCsrf.status, noCsrfReason: noCsrfJson?.data?.reason, unknown: unknown.status, sqli: sqli.status, sqliRows: (j(sqli).items ?? []).length },
  )

  let ledger = { batches: {} }
  try {
    ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
  } catch {}
  ledger.batches['batch8-platform-engagement'] = created
  ledger.generatedAt = new Date().toISOString()
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({ created })
}

main().catch(e => {
  console.error('FATAL', e.message)
  flush({ error: e.message, created })
  process.exit(1)
})
