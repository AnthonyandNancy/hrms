import assert from 'node:assert/strict'
import { test } from 'node:test'
import { auditUserCopy } from '../audit_user_copy.mjs'

test('rejects technical copy and English enums in user-facing templates', () => {
  const result = auditUserCopy({
    files: [
      { path: 'frontend/src/modules/platform/pages/SystemUsersPage.vue', source: '<template><p>角色来自 GET /v1/roles；状态 ACTIVE</p></template>' },
    ],
  })
  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /GET \/v1\//)
  assert.match(result.failures.join('\n'), /ACTIVE/)
})


test('rejects lifecycle enums, lowercase offer stage labels and internal English copy', () => {
  const result = auditUserCopy({
    files: [
      {
        path: 'frontend/src/modules/talent/recruiting/pages/CandidateWorkspacePage.vue',
        source: "<template><p>发起 onboarding</p></template>",
      },
      {
        path: 'frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue',
        source: '<template><p>SELF 仅本人，MANAGED 仅直属，COMPANY 全量。</p></template>',
      },
    ],
  })
  assert.equal(result.ok, false)
  const failures = result.failures.join(String.fromCharCode(10))
  assert.match(failures, /lifecycle enum/)
  assert.match(failures, /English scope explanation/)
})

test('keeps technical identifiers and the Offer product term out of scope', () => {
  const result = auditUserCopy({
    files: [
      {
        path: 'frontend/src/modules/talent/recruiting/components/CandidateOffersPanel.vue',
        source: '<template><h3>Offer</h3><p>已接受 Offer</p></template>',
      },
      {
        path: 'frontend/src/modules/platform/pages/SystemRolesPage.vue',
        source: '<template><code>lifecycle.onboarding.manage</code><span>策略 as-of</span></template>',
      },
    ],
  })
  assert.equal(result.ok, true)
})
