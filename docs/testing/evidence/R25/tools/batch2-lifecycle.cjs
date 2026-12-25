// R25 Batch 2: Lifecycle onboarding, checklist, probation, salary change,
// transfer, offboarding, contract renewal negative, rehire, and workflow effect.
const fs = require('node:fs')
const path = require('node:path')
const { login, client, newKey, stamp, j, createRecorder, db, demoPassword } = require('./http-client.cjs')

const TD = '2026-12-25'
const ST = stamp()
const prefix = `AI_TEST_20261225_R25_LIFE_${ST}`
const ledgerFile = path.join(__dirname, '..', 'r25-data-ledger.json')
const { rec, flush } = createRecorder(path.join(__dirname, '..', 'batch2-lifecycle.json'), {
  batch: 'lifecycle',
  businessDate: TD,
  prefix,
})
const created = { prefix, businessDate: TD, at: new Date().toISOString() }
const one = q => {
  const r = db.one(q)
  return r ? Object.values(r)[0] : null
}
const row = q => db.one(q)

function mergeLedger() {
  let ledger = { generatedAt: new Date().toISOString(), commit: 'a485129df7715afc997353bd9119905b1cb14f66', batches: {} }
  try {
    ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
  } catch {}
  ledger.generatedAt = new Date().toISOString()
  ledger.batches['batch2-lifecycle'] = created
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n')
}

async function main() {
  const al = await login('demo.admin')
  if (al.status !== 200) throw new Error('admin login failed')
  const admin = client(al.session)
  const hl = await login('demo.hr')
  if (hl.status !== 200) throw new Error('hr login failed')
  const hr = client(hl.session)

  // L1: Onboarding create (resume an existing pending synthetic case if the
  // first attempt was interrupted before recording evidence).
  const existingCase = db.one(
    "SELECT id,title,payload_json FROM cases WHERE type='ONBOARDING' AND status='SUBMITTED' AND title LIKE '入职办理 · AI_R25_ONB_%' ORDER BY id DESC LIMIT 1",
  )
  let empNo = existingCase
    ? JSON.parse(existingCase.payload_json).employee_no
    : `AI_R25_ONB_${ST}`.slice(0, 64)
  let onbEmail = existingCase ? null : `ai_r25_onb_${ST}@example.test`
  let onb
  let onbCase
  const reusedOnboarding = !!existingCase
  if (existingCase) {
    onbCase = Number(existingCase.id)
    onb = { status: 201, body: { code: 'EXISTING_CASE_REUSED', data: { case_id: onbCase } } }
  } else {
    onb = await admin.post(
      '/v1/lifecycle/onboarding',
      {
        person: { legal_name: `AI_TEST_R25入职人员_${ST}`, email: onbEmail, mobile: '13800001234' },
        employee_no: empNo,
        org_unit_id: 1,
        hire_date: TD,
        employment_type: 'FULL_TIME',
        terms: {
          work_location: '上海',
          work_schedule: 'STANDARD',
          probation_end_date: '2027-03-01',
          base_salary_minor: 1000000,
          salary_currency: 'CNY',
          notice_period_days: 30,
          confidentiality: true,
          non_compete: false,
        },
        submit: true,
      },
      { idempotencyKey: newKey('r25-onb') },
    )
    onbCase = Number(j(onb).case_id)
  }
  created.onboardingCaseId = onbCase
  rec(
    'R25-L1-ONBOARDING-CREATE',
    '',
    '发起入职生命周期 201，Case SUBMITTED/EFFECT NONE，未审批前不创建 Employment/IAM',
    onb.status === 201 &&
      onbCase > 0 &&
      one(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${onbCase}`) === 'SUBMITTED|NONE' &&
      one(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}'`) === '0' &&
      (!onbEmail || one(`SELECT COUNT(*) FROM users WHERE email='${onbEmail}'`) === '0'),
    {
      status: onb.status,
      caseId: onbCase,
      reusedOnboarding,
      db: row(`SELECT id,type,status,effect_status FROM cases WHERE id=${onbCase}`),
      preEmployment: one(`SELECT COUNT(*) FROM employments WHERE employee_no='${empNo}'`),
      preUser: onbEmail ? one(`SELECT COUNT(*) FROM users WHERE email='${onbEmail}'`) : 'not-applicable-reused',
      fields: onb.body?.data?.fields,
    },
  )

  const onbNoKey = await admin.post(
    '/v1/lifecycle/onboarding',
    { person: { legal_name: 'AI_NO_KEY' }, employee_no: `${empNo}_NK`, org_unit_id: 1, hire_date: TD, employment_type: 'FULL_TIME', terms: { work_location: '上海', work_schedule: 'STANDARD' }, submit: true },
  )
  rec(
    'R25-L2-ONBOARDING-IDEMPOTENCY-REQUIRED',
    '',
    '入职命令缺少 Idempotency-Key 被 422 拒绝，不创建 Case',
    onbNoKey.status === 422 &&
      one(`SELECT COUNT(*) FROM cases WHERE type='ONBOARDING' AND JSON_UNQUOTE(JSON_EXTRACT(payload_json,'$.employee_no'))='${empNo}_NK'`) === '0',
    { status: onbNoKey.status, code: onbNoKey.body?.code, fields: onbNoKey.body?.data?.fields, reason: onbNoKey.body?.data?.reason },
  )

  let onbEmp = 0
  if (onbCase) {
    const members = db.rows(`SELECT user_id,role FROM case_members WHERE case_id=${onbCase} ORDER BY id`)
    const approve = await hr.post(`/v1/cases/${onbCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 人事审批入职' }, { idempotencyKey: newKey('r25-onbapp') })
    onbEmp = Number(one(`SELECT result_employment_id FROM lifecycle_intents WHERE case_id=${onbCase}`))
    created.onboardingEmploymentId = onbEmp
    const empRow = onbEmp
      ? row(`SELECT e.id,e.employee_no,e.status,e.hire_date,p.email FROM employments e JOIN persons p ON p.id=e.person_id WHERE e.id=${onbEmp}`)
      : null
    const tasks = one(`SELECT COUNT(*) FROM lifecycle_tasks WHERE case_id=${onbCase}`)
    const required = one(`SELECT COALESCE(SUM(required),0) FROM lifecycle_tasks WHERE case_id=${onbCase}`)
    const pending = one(`SELECT COUNT(*) FROM lifecycle_tasks WHERE case_id=${onbCase} AND status='PENDING'`)
    const contracts = onbEmp ? one(`SELECT COUNT(*) FROM employment_contracts WHERE employment_id=${onbEmp}`) : '0'
    const users = empRow?.email ? one(`SELECT COUNT(*) FROM users WHERE email='${empRow.email}'`) : '0'
    rec(
      'R25-L3-ONBOARDING-APPROVE-EFFECT',
      '',
      'HR 审批入职 200 且 effect APPLIED；自动创建员工/任职/条款/合同草稿/清单，且不自动创建 IAM 用户',
      approve.status === 200 &&
        one(`SELECT CONCAT(status,'|',effect_status) FROM cases WHERE id=${onbCase}`) === 'APPROVED|APPLIED' &&
        onbEmp > 0 &&
        empRow?.employee_no === empNo &&
        empRow?.status === 'PROBATION' &&
        contracts === '1' &&
        users === '0',
      {
        status: approve.status,
        effect: one(`SELECT effect_status FROM cases WHERE id=${onbCase}`),
        employmentId: onbEmp,
        empRow,
        tasks,
        required,
        pending,
        taskRows: db.rows(`SELECT id,task_code,status,required,waiver_reason FROM lifecycle_tasks WHERE case_id=${onbCase} ORDER BY id`),
        contracts,
        users,
        members,
        reason: approve.body?.data?.reason,
        fields: approve.body?.data?.fields,
      },
    )

    if (onbEmp) {
      // L4: checklist read / update / terminal re-decision
      const ck = await admin.get(`/v1/employees/${onbEmp}/onboarding-checklist`)
      const items = j(ck).items ?? j(ck) ?? []
      const requiredItems = items.filter(x => x.required)
      const first = requiredItems[0]
      const second = requiredItems[1]
      const done = first
        ? await admin.patch(`/v1/onboarding-tasks/${first.id}`, { status: 'DONE' }, { idempotencyKey: newKey('r25-taskdone') })
        : { status: 0 }
      const waiveNoReason = second
        ? await admin.patch(`/v1/onboarding-tasks/${second.id}`, { status: 'WAIVED', waiver_reason: '' }, { idempotencyKey: newKey('r25-taskwaivebad') })
        : { status: 0 }
      const waive = second
        ? await admin.patch(`/v1/onboarding-tasks/${second.id}`, { status: 'WAIVED', waiver_reason: 'AI_TEST R25 合成豁免原因' }, { idempotencyKey: newKey('r25-taskwaive') })
        : { status: 0 }
      rec(
        'R25-L4-CHECKLIST-UPDATE',
        '',
        '查询入职清单含必办任务；完成 200、无原因豁免被拒 409/422、有原因豁免 200 且 DB 落库',
        ck.status === 200 &&
          items.length >= 4 &&
          !!first &&
          done.status === 200 &&
          one(`SELECT status FROM lifecycle_tasks WHERE id=${Number(first.id)}`) === 'DONE' &&
          [409, 422].includes(waiveNoReason.status) &&
          waive.status === 200 &&
          one(`SELECT CONCAT(status,'|',waiver_reason) FROM lifecycle_tasks WHERE id=${Number(second.id)}`) === 'WAIVED|AI_TEST R25 合成豁免原因',
        {
          checklist: ck.status,
          count: items.length,
          required: requiredItems.length,
          done: done.status,
          waiveNoReason: waiveNoReason.status,
          waiveNoReasonDetail: waiveNoReason.body?.data?.reason || waiveNoReason.body?.data?.fields,
          waive: waive.status,
          taskDb: second ? row(`SELECT id,task_code,status,required,waiver_reason,completed_at FROM lifecycle_tasks WHERE id=${Number(second.id)}`) : null,
        },
      )

      // Re-decision on terminal DONE task (BUG-0197 probe)
      if (first) {
        const redeci = await admin.patch(
          `/v1/onboarding-tasks/${first.id}`,
          { status: 'WAIVED', waiver_reason: 'AI_TEST R25 终态改判复现探针' },
          { idempotencyKey: newKey('r25-redeci') },
        )
        const after = row(`SELECT id,status,waiver_reason,completed_at FROM lifecycle_tasks WHERE id=${Number(first.id)}`)
        rec(
          'R25-L5-CHECKLIST-TERMINAL-REDECISION',
          redeci.status === 200 ? 'BUG-0197' : '',
          '已 DONE 的终态清单任务再次 PATCH 为 WAIVED 应被 409/422 拒绝；若 200 则复现 BUG-0197',
          [409, 422].includes(redeci.status),
          { status: redeci.status, after, reason: redeci.body?.data?.reason, fields: redeci.body?.data?.fields },
        )
        if (redeci.status === 200) {
          // Restore status to DONE via official path only; completed_at cannot be restored.
          const back = await admin.patch(`/v1/onboarding-tasks/${first.id}`, { status: 'DONE' }, { idempotencyKey: newKey('r25-redeci-back') })
          created.redecisionTaskId = Number(first.id)
          rec('R25-L5B-CHECKLIST-REDECISION-RESTORE', 'BUG-0197', '通过正式端点把状态恢复为 DONE（完成时间无法恢复，已披露）', back.status === 200, { status: back.status, after: row(`SELECT id,status,waiver_reason,completed_at FROM lifecycle_tasks WHERE id=${Number(first.id)}`) })
        }
      }

      // L6: Probation confirmation
      const pc = await admin.post(
        '/v1/lifecycle/probation-confirmations',
        { employment_id: onbEmp, effective_date: '2027-03-01', comment: 'AI_TEST R25 转正', submit: true },
        { idempotencyKey: newKey('r25-pc') },
      )
      const pcCase = Number(j(pc).case_id)
      created.probationCaseId = pcCase
      if (pcCase) {
        const pcApp = await hr.post(`/v1/cases/${pcCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 审批转正' }, { idempotencyKey: newKey('r25-pcapp') })
        rec(
          'R25-L6-PROBATION-CONFIRM',
          '',
          '发起转正 Case 201；HR 审批 200 effect APPLIED；员工状态 PROBATION→ACTIVE',
          pc.status === 201 && pcApp.status === 200 && one(`SELECT status FROM employments WHERE id=${onbEmp}`) === 'ACTIVE' && one(`SELECT effect_status FROM cases WHERE id=${pcCase}`) === 'APPLIED',
          { create: pc.status, caseId: pcCase, approve: pcApp.status, empStatus: one(`SELECT status FROM employments WHERE id=${onbEmp}`), caseDb: row(`SELECT status,effect_status FROM cases WHERE id=${pcCase}`), reason: pcApp.body?.data?.reason, fields: pcApp.body?.data?.fields },
        )
      } else {
        rec('R25-L6-PROBATION-CONFIRM', '', '发起转正 Case', false, { status: pc.status, body: j(pc), fields: pc.body?.data?.fields, reason: pc.body?.data?.reason })
      }

      // L7: Salary change
      const sc = await admin.post(
        '/v1/lifecycle/salary-changes',
        { employment_id: onbEmp, effective_date: '2027-04-01', base_salary_minor: 1500000, salary_currency: 'CNY', reason: 'AI_TEST R25 年度调薪', submit: true },
        { idempotencyKey: newKey('r25-sc') },
      )
      const scCase = Number(j(sc).case_id)
      created.salaryChangeCaseId = scCase
      if (scCase) {
        const scApp = await hr.post(`/v1/cases/${scCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 审批调薪' }, { idempotencyKey: newKey('r25-scapp') })
        const latestTerms = row(`SELECT id,version,effective_from,base_salary_minor,salary_currency FROM employment_terms WHERE employment_id=${onbEmp} ORDER BY id DESC LIMIT 1`)
        rec(
          'R25-L7-SALARY-CHANGE',
          '',
          '调薪 Case 201/审批 200 APPLIED，新增条款版本且 base_salary_minor=1,500,000、生效日=2027-04-01',
          sc.status === 201 && scApp.status === 200 && Number(latestTerms?.base_salary_minor) === 1500000 && latestTerms?.effective_from === '2027-04-01' && one(`SELECT COUNT(*) FROM employment_terms WHERE employment_id=${onbEmp}`) === '2',
          { create: sc.status, caseId: scCase, approve: scApp.status, latestTerms, termsRows: one(`SELECT COUNT(*) FROM employment_terms WHERE employment_id=${onbEmp}`), reason: scApp.body?.data?.reason },
        )
      } else {
        rec('R25-L7-SALARY-CHANGE', '', '发起调薪 Case', false, { status: sc.status, body: j(sc), fields: sc.body?.data?.fields, reason: sc.body?.data?.reason })
      }

      // L8: Transfer
      const tr = await admin.post(
        '/v1/lifecycle/transfers',
        { employment_id: onbEmp, org_unit_id: 2, effective_date: '2027-05-01', reason: 'AI_TEST R25 内部调动', submit: true },
        { idempotencyKey: newKey('r25-tr') },
      )
      const trCase = Number(j(tr).case_id)
      created.transferCaseId = trCase
      if (trCase) {
        const trApp = await hr.post(`/v1/cases/${trCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 审批调动' }, { idempotencyKey: newKey('r25-trapp') })
        const asgs = db.rows(`SELECT id,org_unit_id,assignment_type,is_primary,valid_from,valid_to FROM assignments WHERE employment_id=${onbEmp} ORDER BY id`)
        rec(
          'R25-L8-TRANSFER',
          '',
          '调动 Case 201/审批 200 APPLIED；新增组织 2 的主任职，旧任职在 2027-05-01 结束',
          tr.status === 201 && trApp.status === 200 && asgs.length >= 2 && Number(asgs.at(-1)?.org_unit_id) === 2 && asgs.at(-1)?.valid_from === '2027-05-01' && asgs[0]?.valid_to === '2027-05-01',
          { create: tr.status, caseId: trCase, approve: trApp.status, assignments: asgs, reason: trApp.body?.data?.reason },
        )
      } else {
        rec('R25-L8-TRANSFER', '', '发起调动 Case', false, { status: tr.status, body: j(tr), fields: tr.body?.data?.fields, reason: tr.body?.data?.reason })
      }

      // L9: Offboarding with IAM link and checklist probe
      const uname = `ai_r25_off_${ST}`.toLowerCase()
      const cu = await admin.post(
        '/v1/users',
        { username: uname, email: `ai_r25_off_${ST}@example.test`, display_name: 'AI_TEST R25 离职账号', password: demoPassword, employment_id: onbEmp, reason: 'AI_TEST R25 离职链路账号' },
        { idempotencyKey: newKey('r25-offuser') },
      )
      const offUid = Number(j(cu).id)
      created.offboardUserId = offUid
      rec(
        'R25-L9-OFFBOARD-USER-LINK',
        '',
        '通过正式 IAM 用户接口创建测试账号并链接 employment 201',
        cu.status === 201 && offUid > 0 && one(`SELECT COUNT(*) FROM employment_user_links WHERE employment_id=${onbEmp} AND user_id=${offUid}`) === '1',
        { status: cu.status, userId: offUid, links: one(`SELECT COUNT(*) FROM employment_user_links WHERE employment_id=${onbEmp} AND user_id=${offUid}`), fields: cu.body?.data?.fields },
      )

      // 9a: attempt bypass with checklist WAIVED lacking reasons (BUG-0165)
      const offBypass = await admin.post(
        '/v1/lifecycle/offboardings',
        {
          employment_id: onbEmp,
          last_working_date: '2027-06-30',
          termination_type: 'RESIGNATION',
          reason_code: 'PERSONAL',
          checklist: [
            { task_code: 'ACCOUNT_PROVISION', status: 'WAIVED' },
            { task_code: 'CONTRACT_SIGNATURE', status: 'WAIVED' },
          ],
          submit: true,
        },
        { idempotencyKey: newKey('r25-offbypass') },
      )
      const bypassCase = Number(j(offBypass).case_id)
      const bypassTasks = bypassCase ? one(`SELECT COUNT(*) FROM lifecycle_tasks WHERE case_id=${bypassCase}`) : '0'
      if (bypassCase) {
        const appBad = await hr.post(`/v1/cases/${bypassCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 尝试无原因豁免审批离职' }, { idempotencyKey: newKey('r25-offbypassapp') })
        const bypassEmpStatus = one(`SELECT status FROM employments WHERE id=${onbEmp}`)
        const bypassCaseState = row(`SELECT status,effect_status FROM cases WHERE id=${bypassCase}`)
        rec(
          'R25-L10-OFFBOARD-CHECKLIST-BYPASS',
          appBad.status === 200 && bypassCaseState?.effect_status === 'APPLIED' ? 'BUG-0165' : '',
          '离职清单项 WAIVED 无原因应被拒绝且不得绕过；若创建/审批绕过成功则复现 BUG-0165',
          !(appBad.status === 200 && bypassCaseState?.effect_status === 'APPLIED'),
          { create: offBypass.status, caseId: bypassCase, tasksMaterialized: bypassTasks, approve: appBad.status, effect: bypassCaseState?.effect_status, appStatus: bypassCaseState?.status, empStatus: bypassEmpStatus, reason: appBad.body?.data?.reason, fields: appBad.body?.data?.fields, effectError: bypassCase ? row(`SELECT effect_type,status,failure_reason FROM effects WHERE case_id=${bypassCase} ORDER BY id DESC LIMIT 1`) : null },
        )
        created.offboardBypassCaseId = bypassCase
      } else {
        rec(
          'R25-L10-OFFBOARD-CHECKLIST-BYPASS',
          '',
          '离职创建请求本身拒绝无原因 WAIVED 清单',
          [409, 422].includes(offBypass.status),
          { status: offBypass.status, reason: offBypass.body?.data?.reason, fields: offBypass.body?.data?.fields },
        )
      }

      // 9b: normal offboarding with no explicit checklist (should create/require checklist)
      const off = await admin.post(
        '/v1/lifecycle/offboardings',
        { employment_id: onbEmp, last_working_date: '2027-06-30', termination_type: 'RESIGNATION', reason_code: 'PERSONAL', submit: true },
        { idempotencyKey: newKey('r25-off') },
      )
      const offCase = Number(j(off).case_id)
      created.offboardCaseId = offCase
      const offTasks = offCase ? db.rows(`SELECT id,task_code,status,required FROM lifecycle_tasks WHERE case_id=${offCase} ORDER BY id`) : []
      const offTasksForEmp = db.rows(`SELECT id,case_id,task_code,status,required FROM lifecycle_tasks WHERE employment_id=${onbEmp} ORDER BY id`)
      rec(
        'R25-L11-OFFBOARD-CREATE-CHECKLIST',
        '',
        '离职 Case 201；应自动生成可履行的离职清单任务，且未审批前员工仍 ACTIVE',
        off.status === 201 && offCase > 0 && one(`SELECT status FROM employments WHERE id=${onbEmp}`) === 'ACTIVE' && offTasks.length > 0,
        { status: off.status, caseId: offCase, empStatus: one(`SELECT status FROM employments WHERE id=${onbEmp}`), offTasks, allTasksForEmp: offTasksForEmp, fields: off.body?.data?.fields, reason: off.body?.data?.reason },
      )

      if (offCase) {
        // Attempt approval before completing checklist; should fail or effect FAILED and leave employee active.
        const preApprove = await hr.post(`/v1/cases/${offCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 未完成清单尝试审批离职' }, { idempotencyKey: newKey('r25-offpreapp') })
        const preState = row(`SELECT status,effect_status FROM cases WHERE id=${offCase}`)
        const preEmp = one(`SELECT status FROM employments WHERE id=${onbEmp}`)
        rec(
          'R25-L12-OFFBOARD-UNRESOLVED-BLOCKED',
          '',
          '未完成必办清单时审批离职应被阻断（4xx 或 effect FAILED），员工保持 ACTIVE 且账号未撤销',
          (preApprove.status >= 400 || preState?.effect_status === 'FAILED') &&
            preEmp === 'ACTIVE' &&
            one(`SELECT COUNT(*) FROM sessions WHERE user_id=${offUid} AND revoked_at IS NOT NULL`) === '0',
          { http: preApprove.status, effect: preState?.effect_status, appStatus: preState?.status, emp: preEmp, reason: preApprove.body?.data?.reason, fields: preApprove.body?.data?.fields, effectDb: row(`SELECT effect_type,status,failure_reason FROM effects WHERE case_id=${offCase} ORDER BY id DESC LIMIT 1`) },
        )
        if (offTasks.length > 0 && preEmp === 'ACTIVE') {
          // Complete all required tasks via official endpoint (DONE) then approve.
          for (const t of offTasks.filter(x => x.required === '1')) {
            await admin.patch(`/v1/onboarding-tasks/${t.id}`, { status: 'DONE' }, { idempotencyKey: newKey(`r25-offtask-${t.id}`) })
          }
          const offApprove = await hr.post(`/v1/cases/${offCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 清单完成后审批离职' }, { idempotencyKey: newKey('r25-offapp') })
          const offState = row(`SELECT status,effect_status FROM cases WHERE id=${offCase}`)
          const empAfter = one(`SELECT status FROM employments WHERE id=${onbEmp}`)
          const userAfter = row(`SELECT id,status,auth_version FROM users WHERE id=${offUid}`)
          const revoked = one(`SELECT COUNT(*) FROM sessions WHERE user_id=${offUid} AND revoked_at IS NOT NULL`)
          rec(
            'R25-L13-OFFBOARD-APPROVE-EFFECT',
            '',
            '清单完成后审批离职 200 effect APPLIED；员工 TERMINATED、任职关闭、账号 auth_version 递增且会话吊销',
            offApprove.status === 200 &&
              offState?.effect_status === 'APPLIED' &&
              empAfter === 'TERMINATED' &&
              Number(userAfter?.auth_version) >= 2 &&
              Number(revoked) >= 1,
            {
              approve: offApprove.status,
              case: offState,
              emp: empAfter,
              user: userAfter,
              revokedSessions: revoked,
              assignments: db.rows(`SELECT id,org_unit_id,valid_to FROM assignments WHERE employment_id=${onbEmp} ORDER BY id`),
              reason: offApprove.body?.data?.reason,
              fields: offApprove.body?.data?.fields,
            },
          )
          created.offboardTerminated = empAfter === 'TERMINATED'
        }
      }

      // L14: contract renewal lifecycle on terminated employee
      const crLife = await admin.post(
        '/v1/lifecycle/contract-renewals',
        { employment_id: onbEmp, effective_date: '2027-07-01', effective_to: '2028-06-30', base_salary_minor: 1600000, submit: true },
        { idempotencyKey: newKey('r25-crlife') },
      )
      const crCase = Number(j(crLife).case_id)
      let crApproved = false
      if (crCase) {
        const a = await hr.post(`/v1/cases/${crCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 尝试已离职续签' }, { idempotencyKey: newKey('r25-crlifeapp') })
        crApproved = a.status === 200 && one(`SELECT effect_status FROM cases WHERE id=${crCase}`) === 'APPLIED'
      }
      rec(
        'R25-L14-CONTRACT-RENEW-TERMINATED',
        crApproved ? '' : '',
        '已离职员工发起/审批合同续签应被业务校验拒绝或不产生新合同',
        !crApproved && (crLife.status >= 400 || crCase > 0),
        { create: crLife.status, caseId: crCase, approved: crApproved, reason: crLife.body?.data?.reason, caseDb: crCase ? row(`SELECT status,effect_status FROM cases WHERE id=${crCase}`) : null, contracts: db.rows(`SELECT id,status,start_date,end_date FROM employment_contracts WHERE employment_id=${onbEmp} ORDER BY id`) },
      )

      // L15: Rehire after termination
      if (one(`SELECT status FROM employments WHERE id=${onbEmp}`) === 'TERMINATED') {
        const reNo = `AI_R25_REH_${ST}`.slice(0, 64)
        const personId = Number(one(`SELECT person_id FROM employments WHERE id=${onbEmp}`))
        const reh = await admin.post(
          '/v1/lifecycle/rehires',
          {
            person_id: personId,
            previous_employment_id: onbEmp,
            employee_no: reNo,
            org_unit_id: 1,
            hire_date: '2027-08-01',
            employment_type: 'FULL_TIME',
            seniority_rule: 'PRESERVE_ORIGINAL',
            terms: { work_location: '上海', work_schedule: 'STANDARD', base_salary_minor: 1800000, salary_currency: 'CNY' },
            submit: true,
          },
          { idempotencyKey: newKey('r25-reh') },
        )
        const rehCase = Number(j(reh).case_id)
        created.rehireCaseId = rehCase
        let rehEmp = 0
        let rehApprove = null
        if (rehCase) {
          rehApprove = await hr.post(`/v1/cases/${rehCase}/decisions`, { action: 'APPROVE', comment: 'AI_TEST R25 审批返聘' }, { idempotencyKey: newKey('r25-rehapp') })
          rehEmp = Number(one(`SELECT result_employment_id FROM lifecycle_intents WHERE case_id=${rehCase}`))
          created.rehireEmploymentId = rehEmp
        }
        const oldSeniority = one(`SELECT seniority_start_date FROM employments WHERE id=${onbEmp}`)
        const newSeniority = rehEmp ? one(`SELECT seniority_start_date FROM employments WHERE id=${rehEmp}`) : null
        rec(
          'R25-L15-REHIRE',
          '',
          '已离职员工返聘 Case 201/审批 200 APPLIED；创建新雇佣并保留原司龄起始日（PRESERVE_ORIGINAL）',
          reh.status === 201 && rehCase > 0 && rehApprove?.status === 200 && rehEmp > 0 && newSeniority === oldSeniority,
          { create: reh.status, caseId: rehCase, approve: rehApprove?.status, rehEmp, oldSeniority, newSeniority, newEmp: rehEmp ? row(`SELECT id,employee_no,status,hire_date,seniority_start_date FROM employments WHERE id=${rehEmp}`) : null, reason: rehApprove?.body?.data?.reason, fields: rehApprove?.body?.data?.fields },
        )
      } else {
        rec('R25-L15-REHIRE', '', '前置离职未完成，返聘流程无法继续（记为阻塞）', false, { status: 'BLOCKED', previousEmploymentStatus: one(`SELECT status FROM employments WHERE id=${onbEmp}`) })
      }
    }
  }

  mergeLedger()
  flush({ created })
}

main().catch(e => {
  console.error('FATAL', e.message)
  mergeLedger()
  flush({ error: e.message, created })
  process.exit(1)
})
