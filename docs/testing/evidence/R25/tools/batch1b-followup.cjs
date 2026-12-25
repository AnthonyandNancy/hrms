// Corrected checks for contract soft-delete/restore and future retirement.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, stamp, j, createRecorder, db } = require('./http-client.cjs')

const TD = '2026-12-25'
const ST = stamp()
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
const b1 = ledger.batches['batch1-org-people']
const empId = b1.employmentId
const eduId = b1.futureRetireEducationId
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch1b-followup.json'), {
  batch: 'org-people-followup',
  businessDate: TD,
})
const one = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}

async function main() {
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const admin = client(al.session)

  // Contract soft-delete / restore with intermediate DB read.
  const c = await admin.post(
    `/v1/employments/${empId}/contracts`,
    {
      contract_no: `AI_R25_CTDEL_${ST}`.slice(0, 80),
      contract_type: 'FIXED_TERM',
      start_date: TD,
      end_date: '2027-12-31',
      signed_on: TD,
      work_location: '上海',
      terms_summary: 'AI_TEST R25 软删恢复校验',
    },
    { idempotencyKey: newKey('r25-ctdel2') },
  )
  const cid = Number(j(c).id ?? j(c).contract_id)
  if (!cid) {
    rec('R25-C6-CONTRACT-SOFTDEL-INTERMEDIATE', '', '创建软删测试合同', false, { status: c.status, body: j(c) })
  } else {
    const act = await admin.post(`/v1/employment-contracts/${cid}/activate`, { effective_from: TD, reason: 'AI_TEST R25 激活' }, { idempotencyKey: newKey('r25-ctdelact') })
    const del = await admin.del(`/v1/employment-contracts/${cid}`, { reason: 'AI_TEST R25 软删合同' }, { idempotencyKey: newKey('r25-ctdel') })
    const afterDel = db.one(`SELECT id,status,deleted_at,deleted_by,delete_reason FROM employment_contracts WHERE id=${cid}`)
    const versionsAfterDel = one(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${cid}`)
    const rest = await admin.post(`/v1/employment-contracts/${cid}/restore`, {}, { idempotencyKey: newKey('r25-ctrest') })
    const afterRest = db.one(`SELECT id,status,deleted_at,deleted_by,delete_reason FROM employment_contracts WHERE id=${cid}`)
    const versionsAfterRest = one(`SELECT COUNT(*) FROM employment_contract_versions WHERE contract_id=${cid}`)
    rec(
      'R25-C6-CONTRACT-SOFTDEL-INTERMEDIATE',
      '',
      '激活后软删 200，中间态 deleted_at 非空且版本保留；恢复 200 后 deleted_at 清空且版本保留',
      act.status === 200 &&
        del.status === 200 &&
        afterDel?.deleted_at !== null &&
        afterDel?.delete_reason === 'AI_TEST R25 软删合同' &&
        versionsAfterDel === '2' &&
        rest.status === 200 &&
        afterRest?.deleted_at === null &&
        versionsAfterRest === '2',
      { cid, act: act.status, del: del.status, afterDel, versionsAfterDel, restore: rest.status, afterRest, versionsAfterRest, delReason: del.body?.data?.reason, restReason: rest.body?.data?.reason },
    )
    ledger.batches['batch1b-followup'] = { contractId: cid, at: new Date().toISOString() }
  }

  // Future retirement: current-date visibility and persisted effective date.
  const current = await admin.get(`/v1/employees/${empId}/education`)
  const items = j(current).items ?? j(current) ?? []
  const row = db.one(`SELECT id,superseded_at,retirement_effective_on FROM employee_educations WHERE id=${eduId}`)
  rec(
    'R25-PR9-RETIRE-FUTURE-CURRENT-VIEW',
    '',
    '未来生效退役记录在当前业务日仍可见，superseded_at 为空，retirement_effective_on 精确落库；未来日期过滤仅源码核对（列表接口无 as_of 参数）',
    current.status === 200 &&
      items.some(x => Number(x.id) === Number(eduId)) &&
      row?.superseded_at === null &&
      row?.retirement_effective_on === '2027-06-30',
    { status: current.status, total: j(current).total, visibleNow: items.some(x => Number(x.id) === Number(eduId)), row, note: 'OpenAPI GET /v1/employees/{employmentId}/education has no as_of parameter; future-date hiding is NOT RUN at runtime.' },
  )

  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
  flush({})
}

main().catch(e => {
  console.error(e.message)
  flush({ error: e.message })
  process.exit(1)
})
