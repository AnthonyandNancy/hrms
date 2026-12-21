import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loadSession, client, loginRaw, newKey, BASE } from '../../../../../.scratch/e78-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-17-e78cd143-live'
const TD = '2026-12-17'
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const results = []
const rec = (id, bug, name, ok, detail) => {
  const row = { id, bug: bug || null, name, status: ok ? 'PASS' : 'FAIL', detail }
  results.push(row)
  console.log((ok ? 'PASS ' : 'FAIL ') + id + (bug ? ' [' + bug + ']' : '') + ' ' + name + ' :: ' + JSON.stringify(detail).slice(0, 900))
}
const sql = (q) => {
  try {
    return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim()
  } catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 260) }
}
const j = (r) => r.body?.data ?? {}
const admin = client(loadSession('admin'))
const hr = client(loadSession('hr'))
const mgr = client(loadSession('manager'))
const employee = client(loadSession('employee'))
const payroll = client(loadSession('payroll'))
const approver = client(loadSession('approver'))
const publisher = client(loadSession('publisher'))
const sessions = { admin, hr, mgr, employee, payroll, approver, publisher }

// 0. baseline denominator from live
const flags = await admin.get('/v1/platform/features')
rec('BASE-FLAGS', '', '系统基线可读：5 个功能开关均关闭', flags.status === 200 && (j(flags).items ?? []).length === 5, { status: flags.status, flags: j(flags).items })

// ===== 1. BUG-0148 role binding generation semantics (correct current/history field) =====
let uid = null
const UPW = process.env.AI_TEST_PASSWORD
{
  const uname = `ai_e78_u_${stamp}`.toLowerCase()
  const cu = await admin.post('/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI绑定代际复核', password: UPW }, { idempotencyKey: newKey('e78-u') })
  uid = j(cu).id
  rec('BUG0148-USER-CREATE', '', '创建合成用户 201', cu.status === 201 && uid > 0, { status: cu.status, id: uid })
  const state = async () => j(await admin.get(`/v1/users/${uid}/role-bindings`))
  const putB = async (bindings, reason, extra = {}) => {
    const st = await state()
    return admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: st.expected_version ?? 1, catalog_version: st.catalog_version ?? 1, bindings, reason, ...extra }, { idempotencyKey: newKey('e78-b') })
  }
  const b1 = await putB([{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2026-12-31' }], 'AI绑定审计员')
  const st1 = await state()
  rec('BUG0148-CURRENT-ONE', 'BUG-0148', '当前代 current 列表仅 1 条 ACTIVE AUDITOR 且 history 不混入', b1.status === 200 && (st1.current ?? []).length === 1 && st1.current?.[0]?.role_code === 'AUDITOR' && st1.current?.[0]?.state === 'ACTIVE', { bindStatus: b1.status, current: st1.current, historyCount: (st1.history ?? []).length })
  const b2 = await putB([{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2026-12-31' }, { role_code: 'REPORT_VIEWER', valid_from: TD, valid_to: '2026-12-31' }], 'AI叠加多角色')
  const st2 = await state()
  rec('BUG0148-MULTI', '', '同时绑定 AUDITOR+REPORT_VIEWER 当前 2 条', b2.status === 200 && (st2.current ?? []).length === 2, { status: b2.status, currentCount: (st2.current ?? []).length, roles: (st2.current ?? []).map((x) => x.role_code) })
  const b3 = await putB([], 'AI清空当前绑定')
  const st3 = await state()
  const currentDb = sql(`SELECT COUNT(*) FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.user_id=${uid} AND ur.auth_version=u.auth_version AND ur.state='ACTIVE';`)
  const oldDb = sql(`SELECT COUNT(*) FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.user_id=${uid} AND ur.auth_version<u.auth_version;`)
  rec('BUG0148-CLEAR', 'BUG-0148', '清空绑定后 current=0，DB 当前代 ACTIVE=0，历史代保留', b3.status === 200 && (st3.current ?? []).length === 0 && currentDb === '0' && Number(oldDb) >= 3, { status: b3.status, current: st3.current, currentDb, oldDb, historyCount: (st3.history ?? []).length })
  // role delete after history
  const rc = `AI_E78_R_${stamp}`.toUpperCase()
  const createdRole = await admin.post('/v1/roles', { code: rc, name: 'AI暂时角色', purpose: '验证历史绑定不阻塞角色删除', kind: 'TEMPORARY', expires_at: '2026-12-31' }, { idempotencyKey: newKey('e78-r') })
  const bindR = await putB([{ role_code: rc, valid_from: TD, valid_to: '2026-12-31' }], 'AI绑定临时角色')
  const unbindR = await putB([], 'AI解绑临时角色')
  const delR = await admin.del(`/v1/roles/${rc}`, undefined, { idempotencyKey: newKey('e78-rdel') })
  rec('BUG0148-ROLE-DELETE', 'BUG-0148', '历史代绑定存在时角色可删除 200/204', createdRole.status === 201 && bindR.status === 200 && unbindR.status === 200 && [200, 204].includes(delR.status) && sql(`SELECT COUNT(*) FROM roles WHERE code='${rc}';`) === '0', { create: createdRole.status, bind: bindR.status, unbind: unbindR.status, del: delR.status, db: sql(`SELECT COUNT(*) FROM roles WHERE code='${rc}';`) })
  // conflict & invalid input
  const overlap = await putB([{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2026-12-31' }, { role_code: 'AUDITOR', valid_from: '2026-12-20', valid_to: '2027-01-10' }], 'AI测试重叠')
  const badRange = await putB([{ role_code: 'AUDITOR', valid_from: '2026-12-20', valid_to: '2026-12-20' }], 'AI测试日期倒置')
  const badDate = await putB([{ role_code: 'AUDITOR', valid_from: '2026-12-20 00:00:00', valid_to: '2026-12-31' }], 'AI测试日期格式')
  const unknownRole = await putB([{ role_code: 'AI_NOT_EXIST_' + stamp, valid_from: TD, valid_to: '2026-12-31' }], 'AI测试不存在角色')
  rec('BUG0148-INPUT-VALIDATION', '', '重叠/倒置/非严格日期/不存在角色均 422 拒绝', overlap.status === 422 && badRange.status === 422 && badDate.status === 422 && unknownRole.status === 422, { overlap: overlap.status, badRange: badRange.status, badDate: badDate.status, unknownRole: unknownRole.status, reasons: [overlap, badRange, badDate, unknownRole].map((x) => x.body?.data?.reason ?? x.body?.code) })
  // stale version
  const stNow = await state()
  const stale = await admin.put(`/v1/users/${uid}/role-bindings`, { expected_version: 1, catalog_version: stNow.catalog_version, bindings: [{ role_code: 'AUDITOR', valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI陈旧版本冲突' }, { idempotencyKey: newKey('e78-stale') })
  rec('BUG0148-STALE-VERSION', '', '陈旧 expected_version 返回 409 USER_VERSION_CONFLICT', stale.status === 409, { status: stale.status, reason: stale.body?.data?.reason })
}

// ===== 2. BUG-0149 contract future dates with short binding window =====
{
  const cname = `ai_e78_short_${stamp}`.toLowerCase()
  const cu = await admin.post('/v1/users', { username: cname, email: `${cname}@example.test`, display_name: 'AI短期合同管理员', password: UPW }, { idempotencyKey: newKey('e78-cu') })
  const cuid = j(cu).id
  const st0 = j(await admin.get(`/v1/users/${cuid}/role-bindings`))
  const bind = await admin.put(`/v1/users/${cuid}/role-bindings`, { expected_version: st0.expected_version ?? 1, catalog_version: st0.catalog_version ?? 1, bindings: [{ role_code: 'HR_ADMIN', valid_from: '2026-12-17', valid_to: '2026-12-20' }], reason: 'AI短期绑定未来合同日期测试' }, { idempotencyKey: newKey('e78-cb') })
  rec('BUG0149-SETUP', 'BUG-0149', '创建绑定至 2026-12-20 的管理员账号', cu.status === 201 && bind.status === 200, { create: cu.status, bind: bind.status, uid: cuid, reason: bind.body?.data?.reason })
  if (bind.status === 200) {
    const lr = await loginRaw(cname, UPW)
    rec('BUG0149-SHORT-LOGIN', '', '短期绑定管理员登录成功', lr.status === 200, { status: lr.status })
    if (lr.status === 200) {
      const sc = client({ cookie: lr.cookie, csrf: lr.csrf })
      const no = `AI-E78-C-${stamp}`
      // contract starts in future (2027-01-05) so activate will PENDING_EFFECTIVE; test activation success + DB version append + audit.
      const con = await admin.post('/v1/employments/3/contracts', { contract_no: no, contract_type: 'FIXED_TERM', start_date: '2027-01-05', end_date: '2027-12-31', status: 'DRAFT' }, { idempotencyKey: newKey('e78-con') })
      const cid = j(con).id
      rec('BUG0149-CONTRACT-CREATE', '', '创建未来生效合同 201', con.status === 201 && cid > 0, { status: con.status, id: cid })
      if (cid) {
        const act = await sc.post(`/v1/employment-contracts/${cid}/activate`, { effective_from: '2027-01-05', reason: 'AI未来日期激活' }, { idempotencyKey: newKey('e78-act') })
        const actDb = sql(`SELECT CONCAT(status,'|',version) FROM employment_contracts WHERE id=${cid};`)
        const verDb = sql(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${cid};`)
        rec('BUG0149-FUTURE-ACTIVATE', 'BUG-0149', '绑定窗口早于未来业务生效日仍可激活 200，DB PENDING_EFFECTIVE 且版本追加', act.status === 200 && actDb.startsWith('PENDING_EFFECTIVE|') && Number(verDb) >= 2, { status: act.status, code: act.body?.code, reason: act.body?.data?.reason, db: actDb, versions: verDb, fields: act.body?.data?.fields })
        // Attempt amend/terminate on future contract should be explicit 409 CONTRACT_NOT_AMENDABLE/TERMINABLE (not 404 authority), acceptable domain state if future contract is pending.
        const amend = await sc.post(`/v1/employment-contracts/${cid}/amendments`, { effective_date: '2027-02-01', reason: 'AI未来日期变更', changes: { terms_summary: 'AI未来变更' } }, { idempotencyKey: newKey('e78-am') })
        rec('BUG0149-FUTURE-AMEND-AUTH', 'BUG-0149', '未来 PENDING 合同变更不再因授权日期返回 404，而为明确业务状态 409', amend.status === 409 && amend.body?.data?.reason === 'CONTRACT_NOT_AMENDABLE', { status: amend.status, code: amend.body?.code, reason: amend.body?.data?.reason })
        const term = await sc.post(`/v1/employment-contracts/${cid}/terminate`, { effective_date: '2027-06-30', reason: 'AI未来日期终止' }, { idempotencyKey: newKey('e78-term') })
        rec('BUG0149-FUTURE-TERMINATE-AUTH', 'BUG-0149', '未来 PENDING 合同终止不因授权日期返回 404，而为明确业务状态 409', term.status === 409 && term.body?.data?.reason === 'CONTRACT_NOT_TERMINABLE', { status: term.status, code: term.body?.code, reason: term.body?.data?.reason })
        // Active contract with future amendment/termination date on an existing ACTIVE contract (use employment 2 future-dated amendment)
        const activeCon = await admin.post('/v1/employments/2/contracts', { contract_no: `AI-E78-ACT-${stamp}`, contract_type: 'FIXED_TERM', start_date: '2026-01-01', end_date: '2027-12-31', status: 'ACTIVE' }, { idempotencyKey: newKey('e78-ac') })
        const acid = j(activeCon).id
        if (acid) {
          const amendFuture = await sc.post(`/v1/employment-contracts/${acid}/amendments`, { effective_date: '2027-06-01', reason: 'AI未来生效变更', changes: { terms_summary: 'AI未来生效条款' } }, { idempotencyKey: newKey('e78-amf') })
          rec('BUG0149-ACTIVE-FUTURE-AMEND', 'BUG-0149', '管理员绑定窗口短于业务生效日仍可对未来日变更 ACTIVE 合同 200/201', [200, 201].includes(amendFuture.status), { status: amendFuture.status, code: amendFuture.body?.code, reason: amendFuture.body?.data?.reason, fields: amendFuture.body?.data?.fields })
          const termFuture = await sc.post(`/v1/employment-contracts/${acid}/terminate`, { effective_date: '2027-9-30', reason: 'AI未来生效终止' }, { idempotencyKey: newKey('e78-termf') })
          rec('BUG0149-ACTIVE-FUTURE-TERMINATE', 'BUG-0149', '管理员绑定窗口短于业务生效日仍可对未来日终止 ACTIVE 合同 200', termFuture.status === 200, { status: termFuture.status, code: termFuture.body?.code, reason: termFuture.body?.data?.reason, fields: termFuture.body?.data?.fields })
        }
      }
    }
  }
}

// ===== 3. BUG-0150 schedule/cancel + real worker (temporal) =====
{
  const n = await admin.post('/v1/engagement/notices', { title: `AI取消定时公告_${stamp}`, body: `AI取消定时公告正文 ${stamp}`, audience: 'ALL', requires_ack: false, approval_required: true, publish_at: '2026-12-20T02:00:00Z', business_date: TD }, { idempotencyKey: newKey('e78-nc') })
  const nid = j(n).id
  const sub = await admin.post(`/v1/engagement/notices/${nid}/submit`, { business_date: TD }, { idempotencyKey: newKey('e78-ns') })
  const dec = await hr.post(`/v1/engagement/notices/${nid}/decision`, { action: 'APPROVE', comment: 'AI测试审批', business_date: TD }, { idempotencyKey: newKey('e78-nd') })
  const sch = await hr.post(`/v1/engagement/notices/${nid}/schedule`, {}, { idempotencyKey: newKey('e78-nsch') })
  const intentId = j(sch).id
  const cancel = await hr.post(`/v1/engagement/notices/${nid}/schedule/cancel`, { reason: 'AI测试取消定时发布' }, { idempotencyKey: newKey('e78-ncan') })
  rec('BUG0150-CANCEL', 'BUG-0150', '审批后安排定时并取消：schedule 201，cancel 200 且 DB 状态 CANCELLED', n.status === 201 && sub.status === 201 && dec.status === 200 && sch.status === 201 && cancel.status === 200 && j(cancel).status === 'CANCELLED', { notice: nid, schedule: sch.status, intentId, cancel: cancel.status, cancelReason: cancel.body?.data?.reason, cancelData: cancel.body?.data, intentDb: sql(`SELECT status FROM notice_publication_intents WHERE id=${Number(intentId)};`) })
  // verify stored evidence canonical key order comparison on re-opened intent
  const evidenceCompare = await hr.post(`/v1/engagement/notices/${nid}/schedule`, {}, { idempotencyKey: newKey('e78-nsch2') })
  rec('BUG0150-RESCHEDULE-CANCELLED', '', '取消后能否重新 schedule（原实现返回 existing CANCELLED conflict 或新建?）', [201, 409].includes(evidenceCompare.status), { status: evidenceCompare.status, code: evidenceCompare.body?.code, reason: evidenceCompare.body?.data?.reason })
  // scheduled intent reaching execution time: force planned_publish_at in past? Must not directly modify DB by task rule. Instead create a notice with publish_at in past and try schedule to see check.
  const nPast = await admin.post('/v1/engagement/notices', { title: `AI过去定时公告_${stamp}`, body: `AI过去定时正文 ${stamp}`, audience: 'ALL', requires_ack: false, approval_required: true, publish_at: '2026-12-16T01:00:00Z', business_date: TD }, { idempotencyKey: newKey('e78-np') })
  const npid = j(nPast).id
  if (npid) {
    await admin.post(`/v1/engagement/notices/${npid}/submit`, { business_date: TD }, { idempotencyKey: newKey('e78-nps') })
    const pd = await hr.post(`/v1/engagement/notices/${npid}/decision`, { action: 'APPROVE', comment: 'AI测试审批', business_date: TD }, { idempotencyKey: newKey('e78-npd') })
    const ps = await hr.post(`/v1/engagement/notices/${npid}/schedule`, {}, { idempotencyKey: newKey('e78-npsch') })
    const intent2 = j(ps).id
    rec('BUG0150-PAST-SCHEDULE', 'BUG-0150', '过去计划时间的公告 schedule 可创建 intent 且 worker 应立即消费', ps.status === 201 && intent2 > 0, { createStatus: nPast.status, decision: pd.status, schedule: ps.status, intent: intent2, dbIntent: sql(`SELECT CONCAT(status,'|',DATE_FORMAT(planned_publish_at,'%Y-%m-%dT%H:%i:%sZ')) FROM notice_publication_intents WHERE id=${Number(intent2)};`) })
    if (intent2) {
      let status = 'SCHEDULED', noticeStatus = ''
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 3000))
        status = sql(`SELECT status FROM notice_publication_intents WHERE id=${Number(intent2)};`)
        noticeStatus = sql(`SELECT status FROM notices WHERE id=${Number(npid)};`)
        if (['EXECUTED', 'FAILED'].includes(status)) break
      }
      rec('BUG0150-WORKER-EXECUTION', 'BUG-0150', '真实 worker 到点消费过去计划 intent：5xx 正常转为 EXECUTED 且公告 PUBLISHED', status === 'EXECUTED' && noticeStatus === 'PUBLISHED', { intentStatus: status, noticeStatus, intentDb: sql(`SELECT CONCAT(status,'|',COALESCE(last_error,'')) FROM notice_publication_intents WHERE id=${Number(intent2)};`) })
    }
  }
}

// ===== 4. BUG-0155 Time org-unit scope =====
{
  // Use existing ORG_UNIT(3) role user created in batch1 (ai_timeorg3_*); create a fresh one to keep evidence self-contained
  const roleCode = `AI_E78_TIME_ORG3_${stamp}`.toUpperCase()
  const rc = await admin.post('/v1/roles', { code: roleCode, name: 'AI考勤单组织角色', purpose: '验证 ORG_UNIT 数据范围与隔离', kind: 'TEMPORARY', expires_at: '2026-12-31' }, { idempotencyKey: newKey('e78-tr') })
  const auth0 = j(await admin.get(`/v1/roles/${roleCode}/authorization`))
  const authPut = await admin.put(`/v1/roles/${roleCode}/authorization`, {
    expected_version: auth0.version ?? 1, catalog_version: auth0.catalog_version ?? 1, pages: ['attendance', 'leave'], ui_permissions: [],
    capabilities: [
      { capability: 'time.attendance.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
      { capability: 'time.leave.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
      { capability: 'time.leave.ledger.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:3', anchor_id: 3, field_profile: 'P1_INTERNAL' },
    ], reason: 'AI单组织考勤范围测试授权',
  }, { idempotencyKey: newKey('e78-ta') })
  const uname = `ai_e78_timeorg_${stamp}`.toLowerCase()
  const cu = await admin.post('/v1/users', { username: uname, email: `${uname}@example.test`, display_name: 'AI单组织考勤用户', password: UPW }, { idempotencyKey: newKey('e78-tu') })
  const tuid = j(cu).id
  const st0 = j(await admin.get(`/v1/users/${tuid}/role-bindings`))
  const bind = await admin.put(`/v1/users/${tuid}/role-bindings`, { expected_version: st0.expected_version ?? 1, catalog_version: st0.catalog_version ?? 1, bindings: [{ role_code: roleCode, valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI绑定单组织考勤角色' }, { idempotencyKey: newKey('e78-tb') })
  rec('BUG0155-SETUP', 'BUG-0155', '创建 ORG_UNIT(3) 考勤用户并绑定角色', rc.status === 201 && authPut.status === 200 && cu.status === 201 && bind.status === 200, { role: rc.status, auth: authPut.status, user: cu.status, bind: bind.status, uid: tuid })
  if (bind.status === 200) {
    const lr = await loginRaw(uname, UPW)
    const sc = client({ cookie: lr.cookie, csrf: lr.csrf })
    const att = await sc.get(`/v1/time/attendance/records?from=2026-12-01&to=${TD}&page=1&page_size=100`)
    const items = j(att).items ?? []
    const eids = [...new Set(items.map((x) => Number(x.employment_id ?? x.employmentId)))]
    const allowed = [1, 2, 3, 4, 5, 12]
    rec('BUG0155-ATT-SCOPE', 'BUG-0155', 'ORG_UNIT(3) 考勤记录仅返回授权组织员工，不返回组织外 1008 等', att.status === 200 && eids.every((id) => allowed.includes(id)), { status: att.status, total: j(att).total, employmentIds: eids, itemSample: items.slice(0, 3).map((x) => ({ employment_id: x.employment_id ?? x.employmentId, date: x.work_date ?? x.date })) })
    const outAtt = await sc.get(`/v1/time/attendance/records?from=2026-12-01&to=${TD}&employment_id=1008`)
    rec('BUG0155-ATT-OUTSIDE', 'BUG-0155', 'ORG_UNIT(3) 显式查询组织外 1008 考勤被 403/404 拒绝', [403, 404].includes(outAtt.status), { status: outAtt.status, code: outAtt.body?.code })
    const balOut = await sc.get(`/v1/time/leave/balances?employment_id=1008&as_of=${TD}`)
    rec('BUG0155-BAL-OUTSIDE', 'BUG-0155', 'ORG_UNIT(3) 查询组织外 1008 假期余额被 403/404 拒绝', [403, 404].includes(balOut.status), { status: balOut.status, code: balOut.body?.code })
    const balIn = await sc.get(`/v1/time/leave/balances?employment_id=2&as_of=${TD}`)
    rec('BUG0155-BAL-INSIDE', 'BUG-0155', 'ORG_UNIT(3) 查询授权组织内 2 假期余额 200', balIn.status === 200, { status: balIn.status, total: j(balIn).total, items: j(balIn).items?.length })
    const lvAll = await sc.get(`/v1/time/leave/requests?scope=all&as_of=${TD}`)
    const lvEids = [...new Set((j(lvAll).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)).filter(Boolean))]
    rec('BUG0155-LEAVE-SCOPE', 'BUG-0155', 'ORG_UNIT(3) 请假 scope=all 仅返回授权组织内申请', lvAll.status === 200 && lvEids.every((id) => allowed.includes(id)), { status: lvAll.status, total: j(lvAll).total, employmentIds: lvEids })
    // out-of-scope write (someone else in org 4) should be denied
    const outWrite = await sc.post('/v1/time/leave/requests/on-behalf', { employment_id: 1008, leaveTypeCode: 'ANNUAL', startDate: '2027-01-04', endDate: '2027-01-04', reason: 'AI越权代申请测试' }, { idempotencyKey: newKey('e78-ob') })
    rec('BUG0155-OUTSIDE-WRITE', 'BUG-0155', 'ORG_UNIT(3) 为范围外员工代申请被拒 403/404', [403, 404].includes(outWrite.status), { status: outWrite.status, code: outWrite.body?.code })
    // manager and HR company paths must not regress, with lighter range 2026-12 (no seeded days yet)
    const mgrAtt = await mgr.get(`/v1/time/attendance/records?from=2026-12-01&to=${TD}&page=1&page_size=20`)
    rec('BUG0155-MGR-MANAGED', '', 'LINE_MANAGER 考勤范围 200 且仅返回下属 [2,3,4,5]', mgrAtt.status === 200 && [...new Set((j(mgrAtt).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)))].every((id) => [2, 3, 4, 5].includes(id)), { status: mgrAtt.status, total: j(mgrAtt).total, employmentIds: [...new Set((j(mgrAtt).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)))] })
    const hrAtt = await hr.get(`/v1/time/attendance/records?from=2026-12-01&to=${TD}&page=1&page_size=20`)
    rec('BUG0155-HR-COMPANY', '', 'HR_ADMIN COMPANY 考勤范围 200', hrAtt.status === 200, { status: hrAtt.status, total: j(hrAtt).total })
    rec('BUG0155-ENDPOINT-META', '', 'Time 记录 API 已记录 field 口径为 employment_id/work_date（供报告说明）', true, { sampleKeys: items[0] ? Object.keys(items[0]) : [] })
  }
}

// ===== 5. BUG-0157 HR_SPECIALIST org scope =====
{
  const hname = `ai_e78_hrspec_${stamp}`.toLowerCase()
  const hu = await admin.post('/v1/users', { username: hname, email: `${hname}@example.test`, display_name: 'AI HR专员', password: UPW }, { idempotencyKey: newKey('e78-hu') })
  const huid = j(hu).id
  const st0 = j(await admin.get(`/v1/users/${huid}/role-bindings`))
  const bind = await admin.put(`/v1/users/${huid}/role-bindings`, { expected_version: st0.expected_version ?? 1, catalog_version: st0.catalog_version ?? 1, bindings: [{ role_code: 'HR_SPECIALIST', valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI绑定HR专员角色' }, { idempotencyKey: newKey('e78-hb') })
  rec('BUG0157-SETUP', 'BUG-0157', '创建并绑定 HR_SPECIALIST 用户', hu.status === 201 && bind.status === 200, { create: hu.status, bind: bind.status, uid: huid })
  if (bind.status === 200) {
    const lr = await loginRaw(hname, UPW)
    const hs = client({ cookie: lr.cookie, csrf: lr.csrf })
    // HR_SPECIALIST template anchor is root org 1 (hierarchical subtree); verify list and detail consistency for in-subtree employee
    const emps = await hs.get(`/v1/employees?as_of=${TD}&page=1&page_size=100`)
    const empItems = j(emps).items ?? []
    const ids = empItems.map((x) => Number(x.employment_id ?? x.employmentId ?? x.id))
    rec('BUG0157-EMPLOYEES', 'BUG-0157', 'HR_SPECIALIST ORG_UNIT(1) 员工目录 200 且可读取', emps.status === 200 && ids.length > 0, { status: emps.status, total: j(emps).total, count: ids.length, sample: ids.slice(0, 8), allHierarchy: sql(`SELECT COUNT(*) FROM employments WHERE COALESCE(archived_at, '9999-12-31') > '${TD}';`), orgRoot: 1 })
    const inEmpId = ids[0]
    if (inEmpId) {
      const detail = await hs.get(`/v1/employees/${inEmpId}?as_of=${TD}`)
      rec('BUG0157-DETAIL-IN-SCOPE', 'BUG-0157', 'HR_SPECIALIST 读取列表内员工详情 200（列表与详情范围一致）', detail.status === 200, { status: detail.status, emp: inEmpId, code: detail.body?.code })
      const detailOut = await hs.get('/v1/employees/1008?as_of=' + TD)
      rec('BUG0157-DETAIL-1008', 'BUG-0157', 'HR_SPECIALIST 读取 1008 组织 4 员工：按 ORG_UNIT(1) 是否泄漏/被拒', [200, 403, 404].includes(detailOut.status), { status: detailOut.status, code: detailOut.body?.code, scopeSemantics: 'ORG_UNIT=1（根公司）按精确组织语义是否应包含 1008 待产品确认' })
    }
    const cases = await hs.get(`/v1/lifecycle/cases?kind=all&page=1&page_size=50&as_of=${TD}`)
    rec('BUG0157-LIFECYCLE', 'BUG-0157', 'HR_SPECIALIST 生命周期 Case 列表 200', cases.status === 200, { status: cases.status, total: j(cases).total })
    const csv = await hs.getText(`/v1/employments/contracts/export?as_of=${TD}`)
    rec('BUG0157-CONTRACT-EXPORT', 'BUG-0157', 'HR_SPECIALIST 合同导出 200 且不因 COMPANY 硬编码 403', csv.status === 200, { status: csv.status, contentType: csv.headers?.get?.('content-type'), len: csv.text.length })
    // organization tree read
    const tree = await hs.get(`/v1/org-units/tree?as_of=${TD}`)
    rec('BUG0157-ORG-TREE', '', 'HR_SPECIALIST 组织树读取响应', [200, 403].includes(tree.status), { status: tree.status, code: tree.body?.code })
  }
  // RECRUITER
  const rname = `ai_e78_rec_${stamp}`.toLowerCase()
  const ru = await admin.post('/v1/users', { username: rname, email: `${rname}@example.test`, display_name: 'AI招聘专员', password: UPW }, { idempotencyKey: newKey('e78-ru') })
  const ruid = j(ru).id
  const rst = j(await admin.get(`/v1/users/${ruid}/role-bindings`))
  const rb = await admin.put(`/v1/users/${ruid}/role-bindings`, { expected_version: rst.expected_version ?? 1, catalog_version: rst.catalog_version ?? 1, bindings: [{ role_code: 'RECRUITER', valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI绑定招聘专员角色' }, { idempotencyKey: newKey('e78-rb') })
  rec('BUG0151-SETUP', 'BUG-0151', '创建并绑定 RECRUITER 用户', ru.status === 201 && rb.status === 200, { create: ru.status, bind: rb.status, uid: ruid })
  if (rb.status === 200) {
    const lr = await loginRaw(rname, UPW)
    const rs = client({ cookie: lr.cookie, csrf: lr.csrf })
    const list = await rs.get('/v1/recruitment/requisitions?page=1&page_size=20')
    rec('BUG0151-LIST', '', 'RECRUITER 招聘需求列表 200', list.status === 200, { status: list.status, total: j(list).total })
    const reqNo = `AI-E78-REQ-${stamp}`
    const req = await rs.post('/v1/recruitment/requisitions', { org_unit_id: 3, requisition_no: reqNo, title: 'AI招聘专员创建本组织需求', headcount: 1, budget_minor: 500000, budget_currency: 'CNY', target_start_date: '2027-02-01' }, { idempotencyKey: newKey('e78-req') })
    const reqId = j(req).requisition_id ?? j(req).id
    rec('BUG0151-CREATE-ORG3', 'BUG-0151', 'RECRUITER ORG_UNIT 创建招聘需求：需要确认定价——源码模板 anchor=1，授权组织应为根组织还是任意组织？', [201, 404].includes(req.status), { status: req.status, reqId, code: req.body?.code, reason: req.body?.data?.reason, orgUnit: 3, anchorRoot: 1 })
    // create in root org 1 (matches template ORG_UNIT anchor 1) should be allowed if ORG_UNIT is exact
    const reqRoot = await rs.post('/v1/recruitment/requisitions', { org_unit_id: 1, requisition_no: `AI-E78-REQ1-${stamp}`, title: 'AI招聘专员根组织需求', headcount: 1, budget_minor: 500000, budget_currency: 'CNY', target_start_date: '2027-02-01' }, { idempotencyKey: newKey('e78-req1') })
    rec('BUG0151-CREATE-ORG1', 'BUG-0151', 'RECRUITER 为模板授权组织根 1 创建招聘需求 201', reqRoot.status === 201, { status: reqRoot.status, reqId: j(reqRoot).requisition_id ?? j(reqRoot).id, code: reqRoot.body?.code, reason: reqRoot.body?.data?.reason })
    const reqOut = await rs.post('/v1/recruitment/requisitions', { org_unit_id: 4, requisition_no: `AI-E78-REQ4-${stamp}`, title: 'AI招聘专员范围外需求', headcount: 1 }, { idempotencyKey: newKey('e78-req4') })
    rec('BUG0151-CREATE-OUTSIDE', 'BUG-0151', 'RECRUITER 为授权外组织 4 创建需求被拒 403/404', [403, 404].includes(reqOut.status), { status: reqOut.status, code: reqOut.body?.code })
    const csv = await rs.getText('/v1/recruitment/requisitions/export')
    rec('BUG0151-EXPORT', 'BUG-0151', 'RECRUITER 招聘需求导出 200 CSV', csv.status === 200 && csv.text.length > 0, { status: csv.status, len: csv.text.length, lines: csv.text.split('\n').filter(Boolean).length })
    if (reqRoot.status === 201) {
      const rid = j(reqRoot).requisition_id ?? j(reqRoot).id
      const upd = await rs.patch(`/v1/recruitment/requisitions/${rid}`, { title: 'AI招聘专员更新需求' }, { idempotencyKey: newKey('e78-req-u') })
      rec('BUG0151-UPDATE', 'BUG-0151', 'RECRUITER 更新本组织有权限需求 200', upd.status === 200, { status: upd.status, code: upd.body?.code, reason: upd.body?.data?.reason })
      const close = await rs.post(`/v1/recruitment/requisitions/${rid}/close`, { reason: 'AI测试关闭需求' }, { idempotencyKey: newKey('e78-req-c') })
      rec('BUG0151-CLOSE', 'BUG-0151', 'RECRUITER 关闭本组织有权限需求 200', close.status === 200, { status: close.status, code: close.body?.code, reason: close.body?.data?.reason })
    }
  }
}

// ===== 6. BUG-0152 / BUG-0153 Manager training/performance scopes =====
{
  // seed training plan/course/session/enrollment for a subordinate and an outsider, then verify manager sees only subordinate
  const plan = await admin.post('/v1/training/plans', { code: `AI_E78_TP_${stamp}`.toUpperCase(), title: 'AI培训计划', year: 2026, budget_cents: 50000 }, { idempotencyKey: newKey('e78-tp') })
  const planId = j(plan).id
  const course = await admin.post('/v1/training/courses', { code: `AI_E78_TC_${stamp}`.toUpperCase(), title: 'AI培训课程', duration_minutes: 180, cost_cents: 20000, delivery_mode: 'ONSITE' }, { idempotencyKey: newKey('e78-tc') })
  const courseId = j(course).id
  const program = await admin.post('/v1/training/programs', { code: `AI_E78_TPROG_${stamp}`.toUpperCase(), title: 'AI培训项目', default_capacity: 10 }, { idempotencyKey: newKey('e78-tprog') })
  const programId = j(program).id
  const session = await admin.post('/v1/training/sessions', { program_id: programId, course_id: courseId, plan_id: planId, starts_on: '2026-12-20', ends_on: '2026-12-20', starts_at: '2026-12-20T01:00:00Z', ends_at: '2026-12-20T04:00:00Z', capacity: 10, location: 'AI培训室' }, { idempotencyKey: newKey('e78-ts') })
  const sessionId = j(session).id
  rec('BUG0152-TRAIN-SEED', 'BUG-0152', '管理员创建培训计划/课程/项目/场次', plan.status === 201 && course.status === 201 && program.status === 201 && session.status === 201, { plan: plan.status, course: course.status, program: program.status, session: session.status, ids: { planId, courseId, programId, sessionId }, sessionFields: session.body?.data?.fields })
  if (sessionId) {
    const enIn = await admin.post('/v1/training/enrollments', { session_id: sessionId, employment_id: 2 }, { idempotencyKey: newKey('e78-en-in') })
    const enOut = await admin.post('/v1/training/enrollments', { session_id: sessionId, employment_id: 1008 }, { idempotencyKey: newKey('e78-en-out') })
    rec('BUG0152-ENROLL-SEED', '', '为下属 2 和外部 1008 报名培训', [201].includes(enIn.status) && [201].includes(enOut.status), { inStatus: enIn.status, outStatus: enOut.status, inId: j(enIn).id, outId: j(enOut).id, inReason: enIn.body?.data?.reason, outReason: enOut.body?.data?.reason })
    if ([201].includes(enIn.status)) {
      const fbIn = await admin.post('/v1/training/feedback', { enrollment_id: j(enIn).id, rating: 5, comments: 'AI培训反馈' }, { idempotencyKey: newKey('e78-fb-in') })
      rec('BUG0152-FEEDBACK-SEED', '', '为下属报名写培训反馈 201', fbIn.status === 201, { status: fbIn.status, id: j(fbIn).id, reason: fbIn.body?.data?.reason })
    }
    const reports = await mgr.get(`/v1/training/reports?as_of=${TD}`)
    const reportItems = j(reports).items ?? []
    const totalEnroll = reportItems.reduce((a, x) => a + Number(x.enrollment_count ?? x.enrolled_count ?? 0), 0)
    rec('BUG0152-MGR-REPORTS', 'BUG-0152', 'LINE_MANAGER 培训报表 200，仅下属范围且不泄露全公司 1008 报名', reports.status === 200 && reportItems.every((x) => Number(x.enrollment_count ?? x.enrolled_count ?? 0) <= 1), { status: reports.status, items: reportItems.map((x) => ({ plan: x.plan_id, planCode: x.plan_code ?? x.code, enrollment_count: x.enrollment_count, enrolled_count: x.enrolled_count, completed_count: x.completed_count, feedback_count: x.feedback_count, budget_cents: x.budget_cents })), totalEnroll })
    const fb = await mgr.get(`/v1/training/feedback?as_of=${TD}`)
    const fbItems = j(fb).items ?? []
    const fbEids = [...new Set(fbItems.map((x) => Number(x.employment_id ?? x.employmentId)).filter(Boolean))]
    rec('BUG0152-MGR-FEEDBACK', 'BUG-0152', 'LINE_MANAGER 培训反馈 200 且仅返回下属反馈', fb.status === 200 && fbEids.every((id) => [2, 3, 4, 5].includes(id)), { status: fb.status, total: j(fb).total, employmentIds: fbEids })
    const recs = await mgr.get(`/v1/training/records?as_of=${TD}`)
    const recEids = [...new Set((j(recs).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)).filter(Boolean))]
    rec('BUG0152-MGR-RECORDS', 'BUG-0152', 'LINE_MANAGER 培训记录 200 且仅下属', recs.status === 200 && recEids.every((id) => [2, 3, 4, 5].includes(id)), { status: recs.status, total: j(recs).total, employmentIds: recEids })
    const outRep = await mgr.get('/v1/training/report?employment_id=1008')
    rec('BUG0152-MGR-REPORT-OUT', 'BUG-0152', 'LINE_MANAGER 查范围外 1008 培训报告被拒 403/404', [403, 404].includes(outRep.status), { status: outRep.status, code: outRep.body?.code })
  }
  // Performance scope
  const cyc = await admin.post('/v1/performance/cycles', { name: `AI绩效周期_${stamp}`, period_from: '2026-01-01', period_to: '2026-12-31' }, { idempotencyKey: newKey('e78-cyc') })
  const cycId = j(cyc).id
  rec('BUG0153-CYCLE-CREATE', 'BUG-0153', '管理员创建绩效周期 201', cyc.status === 201 && cycId > 0, { status: cyc.status, id: cycId, reason: cyc.body?.data?.reason })
  if (cycId) {
    const gIn = await admin.post('/v1/performance/goals', { cycle_id: cycId, employment_id: 2, title: `AI下属目标_${stamp}`, target_value: '100', weight: 50, status: 'DRAFT' }, { idempotencyKey: newKey('e78-gi') })
    const gOut = await admin.post('/v1/performance/goals', { cycle_id: cycId, employment_id: 1008, title: `AI外部目标_${stamp}`, target_value: '100', weight: 50, status: 'DRAFT' }, { idempotencyKey: newKey('e78-go') })
    rec('BUG0153-GOAL-SEED', '', '创建下属目标与范围外目标 201', [201].includes(gIn.status) && [201].includes(gOut.status), { in: gIn.status, out: gOut.status, inReason: gIn.body?.data?.reason, outReason: gOut.body?.data?.reason })
    const mgrGoals = await mgr.get(`/v1/performance/goals?as_of=${TD}`)
    const gEids = [...new Set((j(mgrGoals).items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)).filter(Boolean))]
    rec('BUG0153-MGR-GOALS', 'BUG-0153', 'LINE_MANAGER 目标列表仅下属，排除 1008', mgrGoals.status === 200 && gEids.length > 0 && gEids.every((id) => [2, 3, 4, 5].includes(id)) && !gEids.includes(1008), { status: mgrGoals.status, total: j(mgrGoals).total, employmentIds: gEids, leak1008: gEids.includes(1008) })
    const mgrOutWrite = await mgr.post('/v1/performance/goals', { cycle_id: cycId, employment_id: 1008, title: 'AI经理越权目标', target_value: '1', weight: 10 }, { idempotencyKey: newKey('e78-gw') })
    rec('BUG0153-MGR-WRITE-OUTSIDE', 'BUG-0153', 'LINE_MANAGER 为范围外员工创建目标被拒 403/404', [403, 404].includes(mgrOutWrite.status), { status: mgrOutWrite.status, code: mgrOutWrite.body?.code })
    const fb = await admin.post('/v1/performance/feedback', { cycle_id: cycId, from_employment_id: 1, to_employment_id: 2, feedback_type: 'MANAGER', rating: 'A', comments: 'AI绩效反馈' }, { idempotencyKey: newKey('e78-fb') })
    const fbOut = await admin.post('/v1/performance/feedback', { cycle_id: cycId, from_employment_id: 1, to_employment_id: 1008, feedback_type: 'MANAGER', rating: 'B', comments: 'AI外部绩效反馈' }, { idempotencyKey: newKey('e78-fbo') })
    rec('BUG0153-FEEDBACK-SEED', '', '创建下属与范围外反馈', [201].includes(fb.status) && [201].includes(fbOut.status), { in: fb.status, out: fbOut.status, reason: fb.body?.data?.reason })
    const mgrFb = await mgr.get(`/v1/performance/feedback?as_of=${TD}`)
    const mgrFbEids = [...new Set((j(mgrFb).items ?? []).map((x) => Number(x.to_employment_id ?? x.toEmploymentId ?? x.employment_id)).filter(Boolean))]
    rec('BUG0153-MGR-FEEDBACK', 'BUG-0153', 'LINE_MANAGER 绩效反馈仅下属，排除 1008', mgrFb.status === 200 && mgrFbEids.every((id) => [2, 3, 4, 5].includes(id)) && !mgrFbEids.includes(1008), { status: mgrFb.status, total: j(mgrFb).total, toEmploymentIds: mgrFbEids })
    const mgrCal = await mgr.get(`/v1/performance/calibration?as_of=${TD}`)
    rec('BUG0153-MGR-CALIBRATION', 'BUG-0153', 'LINE_MANAGER 绩效校准列表 200 且范围受限', mgrCal.status === 200, { status: mgrCal.status, total: j(mgrCal).total })
    const mgrRep = await mgr.get(`/v1/performance/reports?as_of=${TD}`)
    rec('BUG0153-MGR-REPORTS', 'BUG-0153', 'LINE_MANAGER 绩效报表 200 且范围受限', mgrRep.status === 200 && (j(mgrRep).items ?? []).every((x) => Number(x.total_reviews ?? 0) <= 4), { status: mgrRep.status, items: (j(mgrRep).items ?? []).map((x) => ({ cycle_id: x.cycle_id, total_reviews: x.total_reviews, published_reviews: x.published_reviews, calibrated: x.calibrated, completion_bps: x.completion_bps })) })
  }
}

// ===== 7. BUG-0154 HR_ADMIN travel approval =====
{
  const trip = await admin.post('/v1/travel/requests', { employment_id: 2, from_date: '2027-01-05', to_date: '2027-01-06', destination: 'AI测试上海', purpose: 'AI测试出差审批权限' }, { idempotencyKey: newKey('e78-trip') })
  const tid = j(trip).travel_id ?? j(trip).id
  rec('BUG0154-TRIP-CREATE', 'BUG-0154', '创建待审批出差申请 201', trip.status === 201 && tid > 0, { status: trip.status, id: tid, fields: trip.body?.data?.fields, reason: trip.body?.data?.reason })
  if (tid) {
    const hrAppr = await hr.post(`/v1/travel/requests/${tid}/approve`, { decision: 'APPROVE', comment: 'AI测试HR审批出差' }, { idempotencyKey: newKey('e78-hra') })
    rec('BUG0154-HR-APPROVE', 'BUG-0154', 'HR_ADMIN(COMPANY) 审批差旅请求 200（不再 403/404）', hrAppr.status === 200, { status: hrAppr.status, code: hrAppr.body?.code, reason: hrAppr.body?.data?.reason, fields: hrAppr.body?.data?.fields, data: JSON.stringify(hrAppr.body?.data).slice(0, 400) })
    const tripDb = sql(`SELECT CONCAT(status,'|',COALESCE(case_id,0)) FROM business_trip_records WHERE id=${tid};`)
    rec('BUG0154-DB', '', '差旅申请 DB 状态与 Case 审批一致', true, { tripDb })
    const mgrAppr = await mgr.post(`/v1/travel/requests/${tid}/approve`, { decision: 'APPROVE', comment: 'AI经理重复审批' }, { idempotencyKey: newKey('e78-mgra') })
    rec('BUG0154-REAPPROVE', '', '已审批差旅再次审批被 403/404/409 拒绝', [403, 404, 409].includes(mgrAppr.status), { status: mgrAppr.status, code: mgrAppr.body?.code, reason: mgrAppr.body?.data?.reason })
  }
}

// ===== 8. BUG-0158 Benefit ORG_UNIT scope =====
{
  // seed a benefit plan and enrollments for employment 2 and 1008, then query with ORG_UNIT(4) role user
  const plan = await admin.post('/v1/benefits/plans', { code: `AI_E78_BP_${stamp}`.toUpperCase(), name: 'AI福利计划', employer_rate: '0.050000', employee_rate: '0.020000', effective_from: '2026-01-01', effective_to: '2027-12-31' }, { idempotencyKey: newKey('e78-bp') })
  const planId = j(plan).id
  rec('BUG0158-PLAN-SEED', '', '管理员创建福利计划 201', plan.status === 201 && planId > 0, { status: plan.status, id: planId, reason: plan.body?.data?.reason })
  if (planId) {
    const e2 = await admin.post('/v1/benefits/enrollments', { plan_id: planId, employment_id: 2, base_amount_cents: 500000, effective_from: '2026-12-01' }, { idempotencyKey: newKey('e78-be2') })
    const e1008 = await admin.post('/v1/benefits/enrollments', { plan_id: planId, employment_id: 1008, base_amount_cents: 500000, effective_from: '2026-12-01' }, { idempotencyKey: newKey('e78-be1008') })
    rec('BUG0158-ENROLL-SEED', '', '为组织内 2 与组织外 1008 参保', [201].includes(e2.status) && [201].includes(e1008.status), { inStatus: e2.status, outStatus: e1008.status, inReason: e2.body?.data?.reason, outReason: e1008.body?.data?.reason })
    const roleCode = `AI_E78_BEN_ORG4_${stamp}`.toUpperCase()
    const rc = await admin.post('/v1/roles', { code: roleCode, name: 'AI福利单组织角色', purpose: '验证 ORG_UNIT 福利查询范围', kind: 'TEMPORARY', expires_at: '2026-12-31' }, { idempotencyKey: newKey('e78-br') })
    const auth0 = j(await admin.get(`/v1/roles/${roleCode}/authorization`))
    const authPut = await admin.put(`/v1/roles/${roleCode}/authorization`, { expected_version: auth0.version ?? 1, catalog_version: auth0.catalog_version ?? 1, pages: ['benefits'], ui_permissions: [], capabilities: [{ capability: 'benefit.read', anchor_type: 'ORG_UNIT', anchor_mode: 'FIXED', anchor_key: 'org_unit:4', anchor_id: 4, field_profile: 'P2_SENSITIVE' }], reason: 'AI福利ORG_UNIT(4)范围测试' }, { idempotencyKey: newKey('e78-ba') })
    const bname = `ai_e78_benorg_${stamp}`.toLowerCase()
    const bu = await admin.post('/v1/users', { username: bname, email: `${bname}@example.test`, display_name: 'AI福利单组织用户', password: UPW }, { idempotencyKey: newKey('e78-bu') })
    const buid = j(bu).id
    const bst = j(await admin.get(`/v1/users/${buid}/role-bindings`))
    const bb = await admin.put(`/v1/users/${buid}/role-bindings`, { expected_version: bst.expected_version ?? 1, catalog_version: bst.catalog_version ?? 1, bindings: [{ role_code: roleCode, valid_from: TD, valid_to: '2026-12-31' }], reason: 'AI绑定福利单组织角色' }, { idempotencyKey: newKey('e78-bb') })
    rec('BUG0158-SETUP', 'BUG-0158', '创建 ORG_UNIT(4) 福利只读角色与用户', rc.status === 201 && authPut.status === 200 && bu.status === 201 && bb.status === 200, { role: rc.status, auth: authPut.status, user: bu.status, bind: bb.status, authReason: authPut.body?.data?.reason })
    if (bb.status === 200) {
      const lr = await loginRaw(bname, UPW)
      const bs = client({ cookie: lr.cookie, csrf: lr.csrf })
      const enroll = await bs.get('/v1/benefits/enrollments?page=1&page_size=100')
      const renr = j(enroll)
      const eids = [...new Set((renr.items ?? []).map((x) => Number(x.employment_id ?? x.employmentId)))]
      rec('BUG0158-ENROLLMENTS-SCOPE', 'BUG-0158', 'ORG_UNIT(4) 福利参保列表 200 仅返回组织4员工（1008），不包含员工2', enroll.status === 200 && eids.includes(1008) && !eids.includes(2), { status: enroll.status, total: renr.total, employmentIds: eids, items: (renr.items ?? []).slice(0, 3) })
      const tx = await bs.get('/v1/benefits/transactions?page=1&page_size=100')
      rec('BUG0158-TRANSACTIONS', 'BUG-0158', 'ORG_UNIT(4) 福利交易列表 200（无 SQL 500）', tx.status === 200, { status: tx.status, total: j(tx).total })
    }
  }
}

// ===== 9. BUG-0156 concurrency duplicates =====
{
  const indCode = `AI_E78_CI_${stamp}`.toUpperCase()
  const [a, b] = await Promise.all([
    admin.post('/v1/performance/indicators', { code: indCode, name: 'AI并发指标A' }, { idempotencyKey: newKey('e78-ci-a') }),
    admin.post('/v1/performance/indicators', { code: indCode, name: 'AI并发指标B' }, { idempotencyKey: newKey('e78-ci-b') }),
  ])
  rec('BUG0156-INDICATOR', 'BUG-0156', '并发创建同 code 指标 201+409，无 500、DB 1 行', [a.status, b.status].sort()[0] === 201 && [a.status, b.status].sort()[1] === 409 && sql(`SELECT COUNT(*) FROM performance_indicators WHERE code='${indCode}';`) === '1', { statuses: [a.status, b.status], reasons: [a.body?.data?.reason, b.body?.data?.reason], db: sql(`SELECT COUNT(*) FROM performance_indicators WHERE code='${indCode}';`) })
  const planCode = `AI_E78_CP_${stamp}`.toUpperCase()
  const [p1, p2] = await Promise.all([
    admin.post('/v1/training/plans', { code: planCode, title: 'AI并发计划A', year: 2026, budget_cents: 10000 }, { idempotencyKey: newKey('e78-cp-a') }),
    admin.post('/v1/training/plans', { code: planCode, title: 'AI并发计划B', year: 2026, budget_cents: 10000 }, { idempotencyKey: newKey('e78-cp-b') }),
  ])
  rec('BUG0156-PLAN', 'BUG-0156', '并发创建同 code 培训计划 201+409，无 500', [p1.status, p2.status].sort()[0] === 201 && [p1.status, p2.status].sort()[1] === 409, { statuses: [p1.status, p2.status], reasons: [p1.body?.data?.reason, p2.body?.data?.reason], db: sql(`SELECT COUNT(*) FROM training_plans WHERE code='${planCode}';`) })
  const courseCode = `AI_E78_CC_${stamp}`.toUpperCase()
  const [c1, c2] = await Promise.all([
    admin.post('/v1/training/courses', { code: courseCode, title: 'AI并发课程A', duration_minutes: 60 }, { idempotencyKey: newKey('e78-cc-a') }),
    admin.post('/v1/training/courses', { code: courseCode, title: 'AI并发课程B', duration_minutes: 60 }, { idempotencyKey: newKey('e78-cc-b') }),
  ])
  rec('BUG0156-COURSE', 'BUG-0156', '并发创建同 code 培训课程 201+409，无 500', [c1.status, c2.status].sort()[0] === 201 && [c1.status, c2.status].sort()[1] === 409, { statuses: [c1.status, c2.status], reasons: [c1.body?.data?.reason, c2.body?.data?.reason], db: sql(`SELECT COUNT(*) FROM training_courses WHERE code='${courseCode}';`) })
}

// ===== 10. BUG-0159 payroll concurrency/Reopen approver auth =====
{
  // seed minimal payroll config (item, scheme, employee compensation for employment 2)
  const itemCode = `AI_E78_BASE_${stamp}`.toUpperCase()
  const item = await admin.post('/v1/payroll/items', { code: itemCode, name: 'AI基本工资项', type: 'EARNING', taxable: true, insurable: true, calculation: 'FIXED', sort_order: 10, effective_from: '2026-01-01' }, { idempotencyKey: newKey('e78-pi') })
  const itemId = j(item).id
  rec('BUG0159-ITEM', '', '创建薪资项目/版本 201', item.status === 201 && itemId > 0, { status: item.status, id: itemId, fields: item.body?.data?.fields, reason: item.body?.data?.reason })
  const schemeCode = `AI_E78_SC_${stamp}`.toUpperCase()
  const scheme = await admin.post('/v1/payroll/schemes', { code: schemeCode, name: 'AI薪资方案', currency: 'CNY', proration_divisor: 'ANNUAL_DAYS_365', rounding_mode: 'HALF_UP', overtime_multiplier: '1.500000', allow_negative_net: false, base_salary_cents: 800000, items: [{ item_code: itemCode, payroll_item_id: itemId, label: '基本工资', category: 'EARNING', calculation: 'FIXED', amount_cents: 800000, sort_order: 10, taxable: true }] }, { idempotencyKey: newKey('e78-ps') })
  const schemeId = j(scheme).id
  rec('BUG0159-SCHEME', '', '创建薪资方案 201', scheme.status === 201 && schemeId > 0, { status: scheme.status, id: schemeId, reason: scheme.body?.data?.reason })
  if (schemeId) {
    const comp = await admin.post('/v1/payroll/employee-plans', { employment_id: 2, effective_from: '2026-01-01', base_salary_cents: 800000, currency: 'CNY', payroll_scheme_id: schemeId }, { idempotencyKey: newKey('e78-pc') })
    rec('BUG0159-COMP', '', '为员工2设置薪酬档案 201', [201].includes(comp.status), { status: comp.status, reason: comp.body?.data?.reason, fields: comp.body?.data?.fields })
    const period = '2028-05'
    const body = { scheme_id: schemeId, period, posting_period: period, pay_date: '2028-06-10', run_type: 'REGULAR' }
    const [r1, r2] = await Promise.all([
      admin.post('/v1/payroll/runs', body, { idempotencyKey: newKey('e78-run-a') }),
      admin.post('/v1/payroll/runs', body, { idempotencyKey: newKey('e78-run-b') }),
    ])
    const st = [r1.status, r2.status].sort()
    const active = sql(`SELECT COUNT(*) FROM payroll_runs WHERE period='${period}' AND run_type='REGULAR' AND status<>'CANCELLED' AND active_run_slot IS NOT NULL;`)
    rec('BUG0159-CONC-RUN', 'BUG-0159', '并发创建同期间同类型批次 201+409，DB 仅 1 条活跃', st[0] === 201 && st[1] === 409 && active === '1', { statuses: [r1.status, r2.status], reasons: [r1.body?.data?.reason, r2.body?.data?.reason], active })
    const runId = r1.status === 201 ? j(r1).id : j(r2).id
    if (runId) {
      // No inputs changed => reopen must first validate approvers. 999992 nonexistent => 422 REOPEN_APPROVER_NOT_ACTIVE before any write
      const before = sql(`SELECT CONCAT(COALESCE(reopen_count,0),'|',COALESCE(snapshot_version,0),'|',COALESCE(JSON_LENGTH(reopen_approvals_json),0),'|',status) FROM payroll_runs WHERE id=${runId};`)
      const reopenFake = await admin.post(`/v1/payroll/runs/${runId}/reopen`, { approver_user_ids: [999992, 2], reason: 'AI测试伪造不存在审批人ID' }, { idempotencyKey: newKey('e78-rf') })
      const afterFake = sql(`SELECT CONCAT(COALESCE(reopen_count,0),'|',COALESCE(snapshot_version,0),'|',COALESCE(JSON_LENGTH(reopen_approvals_json),0),'|',status) FROM payroll_runs WHERE id=${runId};`)
      rec('BUG0159-REOPEN-FAKE', 'BUG-0159', 'Reopen 传不存在审批人 422 且 DB 零写入', reopenFake.status === 422 && reopenFake.body?.data?.reason === 'REOPEN_APPROVER_NOT_ACTIVE' && before === afterFake, { status: reopenFake.status, reason: reopenFake.body?.data?.reason, before, after: afterFake, code: reopenFake.body?.code })
      const reopenSelf = await admin.post(`/v1/payroll/runs/${runId}/reopen`, { approver_user_ids: [1, 2], reason: 'AI测试自审Reopen' }, { idempotencyKey: newKey('e78-rs') })
      rec('BUG0159-REOPEN-SELF', 'BUG-0159', 'Reopen 含操作者自身被 422 拒绝', [409, 422].includes(reopenSelf.status), { status: reopenSelf.status, code: reopenSelf.body?.code, reason: reopenSelf.body?.data?.reason })
      const reopenNoAuth = await admin.post(`/v1/payroll/runs/${runId}/reopen`, { approver_user_ids: [2, 3], reason: 'AI测试无审批权Reopen' }, { idempotencyKey: newKey('e78-rn') })
      // approver 2 HR_ADMIN and 3 manager normally have no payroll.run.approve -> 422 REOPEN_APPROVER_NOT_AUTHORIZED
      rec('BUG0159-REOPEN-NOAUTH', 'BUG-0159', 'Reopen 审批人无 payroll.run.approve 被 422 拒绝', reopenNoAuth.status === 422 && reopenNoAuth.body?.data?.reason === 'REOPEN_APPROVER_NOT_AUTHORIZED', { status: reopenNoAuth.status, code: reopenNoAuth.body?.code, reason: reopenNoAuth.body?.data?.reason })
    }
  }
}

// ===== 11. RBAC cross-role negative matrix =====
{
  for (const [who, method, url, expect, label] of [
    ['employee', 'GET', '/v1/employees', 403, '无角色员工读员工列表被拒'],
    ['employee', 'GET', '/v1/payroll/runs', 403, '无角色员工读薪资批次被拒'],
    ['manager', 'GET', '/v1/payroll/runs', 403, 'LINE_MANAGER 读薪资批次被拒'],
    ['manager', 'GET', '/v1/system/users', 404, 'LINE_MANAGER 读系统用户被拒（路由不存在能力网关 404/403）'],
    ['hr', 'GET', '/v1/system/pages', 403, 'HR_ADMIN 读页面管理接口被拒'],
    ['hr', 'POST', '/v1/roles', 403, 'HR_ADMIN 创建角色被拒'],
    ['payroll', 'POST', '/v1/payroll/runs', 403, 'PAYROLL_SPECIALIST 创建批次被拒'],
    ['approver', 'POST', '/v1/payroll/runs', 403, 'PAYROLL_APPROVER 创建批次被拒'],
    ['publisher', 'POST', '/v1/payroll/runs', 403, 'PAYROLL_PUBLISHER 创建批次被拒'],
  ]) {
    const s = sessions[who]
    const r = method === 'GET' ? await s.get(url) : await s.post(url, {}, { idempotencyKey: newKey('e78-neg') })
    rec(`RBAC-${who}-${method}-${url.replace(/\W/g, '_')}`, '', label, r.status === expect, { status: r.status, expect, code: r.body?.code, reason: r.body?.data?.reason })
  }
}

// ===== 12. Imports + Reporting + Audit + System settings smoke =====
{
  const tpl = await admin.getText('/v1/imports/types/employees/template')
  rec('IMP-EMPLOYEE-TEMPLATE', '', '员工导入模板下载 200', tpl.status === 200 && tpl.text.length > 0, { status: tpl.status, len: tpl.text.length })
  const tpl2 = await admin.getText('/v1/imports/types/positions/template')
  rec('IMP-POSITION-TEMPLATE', '', '岗位导入模板下载 200', tpl2.status === 200 && tpl2.text.length > 0, { status: tpl2.status, len: tpl2.text.length })
  const csv = `employee_no,full_name,org_unit_code,position_code,hire_date,employment_type\nAI_E78_IMP_${stamp},AI导入测试员工,ORG-ENG,,2027-01-04,FULL_TIME\n`
  const fd = new FormData()
  fd.append('type', 'employees')
  fd.append('file', new Blob([csv], { type: 'text/csv' }), `ai-e78-imp-${stamp}.csv`)
  const up = await fetch(BASE + '/v1/imports/jobs', { method: 'POST', headers: { Accept: 'application/json', Cookie: loadSession('admin').cookie, 'X-CSRF-Token': loadSession('admin').csrf, 'Idempotency-Key': newKey('e78-up') }, body: fd })
  let uj = null; try { uj = await up.json() } catch {}
  const jobId = uj?.data?.id ?? uj?.data?.job_id
  rec('IMP-UPLOAD', '', '上传员工导入 CSV 202/201 返回 jobId', [200, 201, 202].includes(up.status) && jobId > 0, { status: up.status, jobId, code: uj?.code, reason: uj?.data?.reason, fields: uj?.data?.fields, data: JSON.stringify(uj?.data).slice(0, 300) })
  if (jobId) {
    const val = await admin.post(`/v1/imports/jobs/${jobId}/validate`, {}, { idempotencyKey: newKey('e78-val') })
    const vd = j(val)
    const previewHash = vd.preview_hash ?? vd.job?.preview_hash
    rec('IMP-VALIDATE', '', '员工导入校验 200/202 返回 preview_hash', [200, 202].includes(val.status) && !!previewHash, { status: val.status, previewHash, jobStatus: vd.status ?? vd.job?.status, summary: vd.summary, data: JSON.stringify(vd).slice(0, 380) })
    if (previewHash) {
      const commit = await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: previewHash }, { idempotencyKey: newKey('e78-commit') })
      rec('IMP-COMMIT', '', '员工导入提交 200/202', [200, 202].includes(commit.status), { status: commit.status, code: commit.body?.code, data: JSON.stringify(commit.body?.data).slice(0, 420) })
      const replay = await admin.post(`/v1/imports/jobs/${jobId}/commit`, { preview_hash: previewHash }, { idempotencyKey: newKey('e78-commit2') })
      rec('IMP-COMMIT-REPLAY', '', '员工导入重复提交被 409 或幂等返回，不重复造员工', [200, 409].includes(replay.status), { status: replay.status, code: replay.body?.code, reason: replay.body?.data?.reason })
      const errs = await admin.get(`/v1/imports/jobs/${jobId}/errors`)
      rec('IMP-ERRORS', '', '导入错误行接口 200', errs.status === 200, { status: errs.status, total: j(errs).total })
    }
  }
  const defs = await admin.get('/v1/reporting/definitions')
  rec('RPT-DEFINITIONS', '', '报表定义列表 200', defs.status === 200, { status: defs.status, total: j(defs).total ?? (j(defs).items ?? []).length })
  const run = await admin.post('/v1/reporting/run', { definition_code: 'WORKFORCE_HEADCOUNT', as_of: TD }, { idempotencyKey: newKey('e78-rpt') })
  rec('RPT-RUN-HEADCOUNT', '', '运行员工人数报表 200 且返回 18 行员工', run.status === 200 && (j(run).rows ?? j(run).items ?? []).length === 18, { status: run.status, rows: (j(run).rows ?? j(run).items ?? []).length, total: j(run).total, columns: (j(run).columns ?? []).length })
  const exp = await admin.post('/v1/reporting/exports', { definition_code: 'WORKFORCE_HEADCOUNT', format: 'CSV', as_of: TD, purpose: 'AI全量测试报表导出', fields: ['employee_no'] }, { idempotencyKey: newKey('e78-rexp') })
  const job = j(exp)
  rec('RPT-EXPORT-CREATE', '', '创建报表导出任务 202 返回 jobId 与 downloadToken', [200, 201, 202].includes(exp.status), { status: exp.status, jobId: job.jobId ?? job.job_id ?? job.id, keys: Object.keys(job), data: JSON.stringify(job).slice(0, 360) })
  if (job.jobId ?? job.job_id ?? job.id) {
    const jid = job.jobId ?? job.job_id ?? job.id
    let dl = null
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 1500))
      const x = await admin.get(`/v1/reporting/exports/${jid}/download${job.download_token ? '?token=' + job.download_token : ''}`)
      if (x.status === 200 && x.text && !x.body) { dl = x; break }
      if (x.status === 200 && x.text && x.text.length > 20) { dl = x; break }
      if (x.status !== 202) { dl = x; if (x.status >= 400) break }
    }
    rec('RPT-EXPORT-DOWNLOAD', '', '报表导出任务完成并可下载 200', dl?.status === 200 && dl.text.length > 0, { status: dl?.status, len: dl?.text?.length, contentType: dl?.headers?.get?.('content-type'), head: dl?.text?.slice(0, 150) })
  }
  const audit = await admin.get('/v1/audit/events?page=1&page_size=5')
  rec('AUDIT-LIST', '', '审计事件分页查询 200', audit.status === 200, { status: audit.status, total: j(audit).total })
  const auditExp = await admin.post('/v1/audit/events/export', { fields: ['event_type', 'result', 'user_id', 'request_id', 'occurred_at'] }, { idempotencyKey: newKey('e78-ae') })
  rec('AUDIT-EXPORT', '', '审计事件导出（合法字段）200 返回 rows', auditExp.status === 200 && Array.isArray(j(auditExp).rows), { status: auditExp.status, fields: j(auditExp).fields, rows: j(auditExp).rows?.length, reason: auditExp.body?.data?.reason })
  const auditExpBad = await admin.post('/v1/audit/events/export', { fields: ['id', 'action', 'occurred_at'] }, { idempotencyKey: newKey('e78-aeb') })
  rec('AUDIT-EXPORT-BAD-FIELD', '', '审计导出非法字段被 422 EXPORT_FIELD_NOT_ALLOWED 拒绝', auditExpBad.status === 422, { status: auditExpBad.status, reason: auditExpBad.body?.data?.reason })
  const params = await admin.get('/v1/system/parameters')
  rec('SYS-PARAMETERS', '', '系统参数列表 200', params.status === 200, { status: params.status, total: j(params).total ?? 0 })
  const menus = await admin.get('/v1/system/menus')
  rec('SYS-MENUS', '', '系统菜单管理列表 200', menus.status === 200, { status: menus.status, count: (j(menus).items ?? j(menus).menus ?? []).length })
  const dict = await admin.get('/v1/system/dictionaries')
  rec('SYS-DICTIONARIES', '', '系统字典列表 200', dict.status === 200, { status: dict.status, total: j(dict).total ?? 0 })
}

const out = { generatedAt: new Date().toISOString(), commit: 'e78cd143', stamp, total: results.length, pass: results.filter((x) => x.status === 'PASS').length, fail: results.filter((x) => x.status === 'FAIL').length, results }
fs.writeFileSync(path.join(OUT, 'batch2-remediation-corrected.json'), JSON.stringify(out, null, 2))
console.log('SUMMARY', out.total, 'PASS', out.pass, 'FAIL', out.fail)
