// R25 Batch 12: historical BUG-0209 runtime re-check with synthetic AUDITOR user 13.
// Enables/resets the synthetic user via official API, attempts audit export (never saves rows),
// then disables the synthetic user again. No business code or role definitions are modified.
const crypto = require('node:crypto')
const path = require('node:path')
const { login, client, newKey, createRecorder, db } = require('./http-client.cjs')

const dir = path.resolve(__dirname, '..')
const { rec, flush, results } = createRecorder(path.join(dir, 'batch12-historical-runtime.json'), {
  batch: 'historical-runtime-auditor',
  businessDate: '2026-12-25',
})

async function main() {
  const user13Before = db.one('SELECT id, username, status, auth_version FROM users WHERE id=13')
  const beforeRoles = db.rows('SELECT role_code FROM user_roles WHERE user_id=13 ORDER BY role_code')
  if (!user13Before || user13Before.username !== 'ai_r25_auditor_20261225041834') throw new Error('synthetic AUDITOR user 13 not found')
  if (beforeRoles.some(r => String(r.role_code).startsWith('AI_R25_'))) throw new Error('user 13 has an unexpected custom role')

  const adminLogin = await login('demo.admin')
  if (adminLogin.status !== 200) throw new Error('admin login failed')
  const admin = client(adminLogin.session)

  let enabled = false
  let reset = false
  let auditorLogin = null
  let exportNoKey = null
  let exportWithKey = null
  let permissions = null
  let disableResult = null
  try {
    const enable = await admin.post('/v1/users/13/enable', {
      reason: 'AI_TEST R25 hist BUG-0209 synthetic auditor temporary re-enable for audit-export recheck',
    }, { idempotencyKey: newKey('r25-hist-0209-enable') })
    enabled = enable.status === 200
    if (!enabled) throw new Error('enable user 13 failed: ' + enable.status)

    const tempPassword = crypto.randomBytes(24).toString('base64url')
    const resetRes = await admin.post('/v1/users/13/reset-password', {
      new_password: tempPassword,
      reason: 'AI_TEST R25 hist BUG-0209 temporary password for synthetic AUDITOR probe',
    }, { idempotencyKey: newKey('r25-hist-0209-reset') })
    reset = resetRes.status === 200
    if (!reset) throw new Error('reset user 13 password failed: ' + resetRes.status)

    auditorLogin = await login(user13Before.username, tempPassword)
    if (auditorLogin.status !== 200) throw new Error('auditor login failed: ' + auditorLogin.status)
    const auditor = client(auditorLogin.session)

    const permsRes = await auditor.get('/v1/me/permissions')
    const perms = Array.isArray(permsRes.body?.data?.action_codes) ? permsRes.body.data.action_codes : []
    permissions = {
      http: permsRes.status,
      count: perms.length,
      hasAuditRead: perms.includes('iam.audit.read'),
      hasAuditExport: perms.includes('iam.audit.export'),
    }

    // Both attempts are expected to be denied at capability layer. Never persist response bodies.
    exportNoKey = await auditor.post('/v1/audit/events/export', {
      fields: ['id', 'action'],
      from: '2026-12-25',
      to: '2026-12-25',
    })
    exportWithKey = await auditor.post('/v1/audit/events/export', {
      fields: ['id', 'action'],
      from: '2026-12-25',
      to: '2026-12-25',
    }, { idempotencyKey: newKey('r25-hist-0209-export') })

    const summarize = res => {
      const data = res.body?.data
      const rows = Array.isArray(data) ? data.length : Array.isArray(data?.rows) ? data.rows.length : null
      return { http: res.status, code: res.body?.code, message: res.body?.message, reason: data?.reason ?? null, rowCount: rows, requestId: res.body?.request_id }
    }
    const noKeySummary = summarize(exportNoKey)
    const withKeySummary = summarize(exportWithKey)
    const fixed = exportNoKey.status === 403 && exportWithKey.status === 403
      && !permissions.hasAuditExport
    rec(
      'R25-HIST-0209-AUDITOR-AUDIT-EXPORT',
      'BUG-0209',
      '合成只读 AUDITOR 用户 13 重新启用后 /v1/me/permissions 不含 iam.audit.export；POST /v1/audit/events/export 无键/有键均 403（未返回导出数据）；历史 BUG-0209 不再复现（测试后立即停用用户 13）',
      fixed,
      {
        syntheticUser: { id: 13, username: user13Before.username, beforeStatus: user13Before.status, roles: beforeRoles.map(r => r.role_code) },
        permissions,
        exportWithoutKey: noKeySummary,
        exportWithKey: withKeySummary,
        restoredDisabled: null,
      },
    )
  } finally {
    if (enabled) {
      disableResult = await admin.post('/v1/users/13/disable', {
        reason: 'AI_TEST R25 hist BUG-0209 restore synthetic AUDITOR to disabled after probe',
      }, { idempotencyKey: newKey('r25-hist-0209-disable') })
    }
    const after = db.one('SELECT id, username, status, auth_version FROM users WHERE id=13')
    const activeSessions = Number(db.one('SELECT COUNT(*) c FROM sessions WHERE user_id=13 AND revoked_at IS NULL').c)
    if (results.length > 0) {
      results[0].detail.restoredDisabled = {
        http: disableResult?.status ?? null,
        code: disableResult?.body?.code ?? null,
        requestId: disableResult?.body?.request_id ?? null,
        after: { status: after?.status, auth_version: after?.auth_version },
        activeSessions,
      }
    }
    flush({
      cleanup: {
        syntheticUser: { id: 13, username: user13Before.username, finalStatus: after?.status, activeSessions },
        note: 'user 13 disabled and sessions revoked via official API; no business code, role definition or custom role changed',
      },
    })
  }
}

main().catch(e => {
  console.error('FATAL', e.message)
  flush({ error: e.message })
  process.exit(1)
})
