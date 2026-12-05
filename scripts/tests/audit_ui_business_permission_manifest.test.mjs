import assert from 'node:assert/strict'
import test from 'node:test'
import { auditUiBusinessPermissions, collectUiBusinessPermissionConsumers } from '../audit_ui_business_permission_manifest.mjs'

const catalog = {
  rows: [
    { permission_key: 'people.employee', page_code: 'hr-employees', operation_key: 'read', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sort_order: 10 },
    { permission_key: 'people.employee', page_code: 'hr-employees', operation_key: 'create', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sort_order: 10 },
  ],
}

test('passes when every catalog entry has a consumer and every consumer key is registered', () => {
  const result = auditUiBusinessPermissions({ catalog, consumers: new Map([
    ['frontend/src/modules/people/pages/EmployeeListPage.vue', ['people.employee']],
  ]) })
  assert.equal(result.ok, true)
  assert.deepEqual(result.errors, [])
})

test('rejects an unconsumed catalog entry', () => {
  const result = auditUiBusinessPermissions({ catalog, consumers: new Map() })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /UNCONSUMED_PERMISSION people\.employee/)
})

test('rejects an unregistered consumer key', () => {
  const result = auditUiBusinessPermissions({ catalog, consumers: new Map([
    ['frontend/src/modules/people/pages/EmployeeListPage.vue', ['people.unknown']],
  ]) })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /UNKNOWN_CONSUMER_KEY people\.unknown/)
})

test('rejects a consumer whose page differs from catalog ownership', () => {
  const result = auditUiBusinessPermissions({ catalog, consumers: new Map([
    ['frontend/src/modules/people/pages/EmployeeListPage.vue', ['people.employee']],
  ]), consumerPages: new Map([
    ['frontend/src/modules/people/pages/EmployeeListPage.vue', 'attendance'],
  ]) })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /PAGE_OWNERSHIP_MISMATCH people\.employee/)
})

test('rejects a consumed operation pair that is absent from the compiled catalog', () => {
  const result = auditUiBusinessPermissions({ catalog: { rows: [{ permission_key: 'people.employee', page_code: 'hr-employees', operation_key: 'read' }] }, consumers: new Map([
    ['frontend/src/modules/people/employees/pages/EmployeeListPage.vue', [{ permissionKey: 'people.employee', operation: 'import' }]],
  ]) })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /UNKNOWN_CONSUMER_OPERATION people\.employee\.import/)
})

test('scans exact UiPermissionGate permission and operation pairs', () => {
  const consumers = collectUiBusinessPermissionConsumers(process.cwd())
  const pairs = consumers.get('frontend/src/modules/people/employees/pages/EmployeeListPage.vue') ?? []
  assert.ok(pairs.some((entry) => entry.permissionKey === 'people.employee' && entry.operation === 'import'))
})
