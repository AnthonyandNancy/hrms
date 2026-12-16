import assert from 'node:assert/strict'
import test from 'node:test'
import { auditUiBusinessConsumerDeclarations, auditUiBusinessPermissions, collectUiBusinessPermissionConsumers } from '../audit_ui_business_permission_manifest.mjs'
import { readCatalogSource } from '../generate_ui_business_permission_manifest.mjs'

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

const multiPageCatalog = {
  rows: [
    { permission_key: 'people.employee.detail', page_code: 'employee-detail', operation_key: 'read', kind: 'RESOURCE', label: '员工档案详情', responsibility: '详情', sort_order: 20 },
    { permission_key: 'people.employee.detail', page_code: 'employee-detail', operation_key: 'update', kind: 'RESOURCE', label: '员工档案详情', responsibility: '详情', sort_order: 20 },
    { permission_key: 'people.employee', page_code: 'hr-employees', operation_key: 'delete', kind: 'RESOURCE', label: '员工', responsibility: '档案', sort_order: 10 },
    { permission_key: 'people.employee', page_code: 'hr-employees', operation_key: 'restore', kind: 'RESOURCE', label: '员工', responsibility: '档案', sort_order: 10 },
    { permission_key: 'people.employee', page_code: 'hr-employees', operation_key: 'update', kind: 'RESOURCE', label: '员工', responsibility: '档案', sort_order: 10 },
  ],
}

const pageConsumerMap = new Map([
  ['frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue', new Map([
    ['people.employee.detail', 'employee-detail'],
    ['people.employee', 'hr-employees'],
  ])],
])

test('accepts one file consuming keys owned by different pages when each key matches its own page', () => {
  const result = auditUiBusinessPermissions({
    catalog: multiPageCatalog,
    consumers: new Map([
      ['frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue', [
        { permissionKey: 'people.employee.detail', operation: 'update' },
        { permissionKey: 'people.employee', operation: 'delete' },
      ]],
    ]),
    consumerPages: pageConsumerMap,
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.errors, [])
})

test('rejects a single mismatched key in a multi-key file while keeping other keys checked', () => {
  const result = auditUiBusinessPermissions({
    catalog: multiPageCatalog,
    consumers: new Map([
      ['frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue', [
        { permissionKey: 'people.employee.detail', operation: 'update' },
        { permissionKey: 'people.employee', operation: 'delete' },
      ]],
    ]),
    consumerPages: new Map([
      ['frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue', new Map([
        ['people.employee.detail', 'employee-detail'],
        ['people.employee', 'employee-detail'],
      ])],
    ]),
  })
  assert.equal(result.ok, false)
  const errors = result.errors.join('\n')
  assert.match(errors, /PAGE_OWNERSHIP_MISMATCH people\.employee /)
  assert.doesNotMatch(errors, /PAGE_OWNERSHIP_MISMATCH people\.employee\.detail /)
})

test('rejects a scanned consumer file or key missing from the declaration', () => {
  const result = auditUiBusinessConsumerDeclarations({
    declared: {
      'frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue': ['people.employee.detail'],
    },
    scanned: new Map([
      ['frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue', [
        { permissionKey: 'people.employee.detail', operation: 'read' },
        { permissionKey: 'people.employee', operation: 'delete' },
      ]],
      ['frontend/src/modules/platform/pages/SystemPagesPage.vue', [
        { permissionKey: 'platform.page-ui-permissions', operation: 'read' },
      ]],
    ]),
  })
  assert.equal(result.ok, false)
  const errors = result.errors.join('\n')
  assert.match(errors, /UNDECLARED_CONSUMER_KEY people\.employee in frontend\/src\/modules\/people\/employees\/pages\/EmployeeDetailPage\.vue/)
  assert.match(errors, /UNDECLARED_CONSUMER_FILE frontend\/src\/modules\/platform\/pages\/SystemPagesPage\.vue/)
})

test('rejects a declared key that no longer appears in source', () => {
  const result = auditUiBusinessConsumerDeclarations({
    declared: { 'fixture.vue': ['people.employee', 'people.employee.detail'] },
    scanned: new Map([['fixture.vue', [{ permissionKey: 'people.employee', operation: 'read' }]]]),
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /DECLARED_CONSUMER_NOT_SCANNED people\.employee\.detail in fixture\.vue/)
})

test('real catalog declarations cover every scanned consumer file and permission key', () => {
  const source = readCatalogSource(process.cwd())
  const scanned = collectUiBusinessPermissionConsumers(process.cwd())
  const result = auditUiBusinessConsumerDeclarations({ declared: source.consumers, scanned })
  assert.equal(result.ok, true, result.errors.join('\n'))
})
