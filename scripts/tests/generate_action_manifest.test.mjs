import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  buildActionDispositions,
  buildActionManifest,
  buildRegisteredResources,
  parseCapabilityCatalog,
  parseRegistryPages,
  renderRegisteredResourcesPhp,
  validateActionDisposition,
  validateActionManifest,
  validateCapabilityGaps,
  validateRegisteredResources,
  validateWorkbenchCoverage,
} from '../generate_action_manifest.mjs'

test('generates deterministic actions from registry, catalog and OpenAPI', () => {
  const manifest = buildActionManifest({
    pages: [{ name: 'system-users', path: '/system/users', requiredApis: ['GET /v1/users', 'POST /v1/users'] }],
    catalog: [{ code: 'iam.user.manage', anchorTypes: ['COMPANY'], fieldProfileMax: 'P3_RESTRICTED' }],
    openapi: { paths: { '/v1/users': { post: { 'x-capability': 'iam.user.manage', 'x-action-label': '新增用户' } } } },
    actions: [{ pageCode: 'system-users', key: 'system-users.create', label: '新增用户', capability: 'iam.user.manage', api: 'POST /v1/users', ui: 'primary', confirm: 'none' }],
  })
  assert.deepEqual(manifest.pages['system-users'].map((action) => action.key), ['system-users.create'])
  assert.equal(manifest.pages['system-users'][0].fieldProfileMax, 'P3_RESTRICTED')
})

test('rejects an action whose API is absent from OpenAPI', () => {
  assert.throws(
    () => buildActionManifest({
      pages: [{ name: 'system-users', path: '/system/users', requiredApis: ['POST /v1/users'] }],
      catalog: [{ code: 'iam.user.manage', anchorTypes: ['COMPANY'], fieldProfileMax: 'P3_RESTRICTED' }],
      openapi: { paths: {} },
      actions: [{ pageCode: 'system-users', key: 'system-users.create', label: '新增用户', capability: 'iam.user.manage', api: 'POST /v1/users', ui: 'primary', confirm: 'none' }],
    }),
    /missing OpenAPI operation/,
  )
})

test('validate reports a write API in the registry that has no action', () => {
  const result = validateActionManifest({
    pages: [{ name: 'system-users', requiredApis: ['GET /v1/users', 'POST /v1/users'] }],
    manifest: { version: 1, pages: { 'system-users': [] } },
    openapi: { paths: { '/v1/users': { post: { 'x-capability': 'iam.user.manage' } } } },
    gaps: [],
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /write API POST \/v1\/users has no action/)
})

test('validate reports a capability-guarded OpenAPI write that has no action', () => {
  const result = validateActionManifest({
    pages: [{ name: 'system-users', requiredApis: ['GET /v1/users'] }],
    manifest: { version: 1, pages: {} },
    openapi: { paths: { '/v1/users': { post: { 'x-capability': 'iam.user.manage' } } } },
    gaps: [],
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /OpenAPI write POST \/v1\/users has no action/)
})

test('validate honours only explicitly listed gaps', () => {
  const result = validateActionManifest({
    pages: [{ name: 'system-users', requiredApis: ['GET /v1/users'] }],
    manifest: { version: 1, pages: {} },
    openapi: { paths: { '/v1/users': { post: { 'x-capability': 'iam.user.manage' } } } },
    gaps: [{ api: 'POST /v1/users', owner: 'Volume 2 Task 5' }],
  })
  assert.equal(result.ok, true)
})

test('rejects action capability that differs from OpenAPI', () => {
  assert.throws(
    () => buildActionManifest({
      pages: [{ name: 'system-users', path: '/system/users', requiredApis: ['GET /v1/users', 'POST /v1/users'] }],
      catalog: [{ code: 'iam.user.manage', anchorTypes: ['COMPANY'], fieldProfileMax: 'P3_RESTRICTED' }],
      openapi: { paths: { '/v1/users': { post: { 'x-capability': 'iam.user.read' } } } },
      actions: [{ pageCode: 'system-users', key: 'system-users.create', label: '新增用户', capability: 'iam.user.manage', api: 'POST /v1/users', ui: 'primary', confirm: 'none' }],
    }),
    /capability mismatch/,
  )
})

test('accepts an action whose declared service class and method exist', () => {
  const serviceIndex = new Map([['RolePageService', { methods: new Set(['replace']) }]])
  const manifest = buildActionManifest({
    pages: [{ name: 'system-roles', path: '/system/roles', requiredApis: ['PUT /v1/roles/{id}/pages'] }],
    catalog: [{ code: 'iam.role.manage', anchorTypes: ['COMPANY'], fieldProfileMax: 'P2_SENSITIVE' }],
    openapi: { paths: { '/v1/roles/{id}/pages': { put: { 'x-capability': 'iam.role.manage', 'x-action-label': '保存角色页面权限' } } } },
    actions: [{
      pageCode: 'system-roles',
      key: 'system.roles.save.pages',
      label: '保存页面授权',
      capability: 'iam.role.manage',
      api: 'PUT /v1/roles/{id}/pages',
      ui: 'primary',
      confirm: 'none',
      services: ['RolePageService::replace'],
    }],
    serviceIndex,
  })
  assert.deepEqual(manifest.pages['system-roles'][0].services, ['RolePageService::replace'])
})

test('rejects an action whose declared service class is absent', () => {
  assert.throws(
    () => buildActionManifest({
      pages: [{ name: 'system-roles', path: '/system/roles', requiredApis: ['PUT /v1/roles/{id}/pages'] }],
      catalog: [{ code: 'iam.role.manage', anchorTypes: ['COMPANY'], fieldProfileMax: 'P2_SENSITIVE' }],
      openapi: { paths: { '/v1/roles/{id}/pages': { put: { 'x-capability': 'iam.role.manage', 'x-action-label': '保存角色页面权限' } } } },
      actions: [{
        pageCode: 'system-roles',
        key: 'system.roles.save.pages',
        label: '保存页面授权',
        capability: 'iam.role.manage',
        api: 'PUT /v1/roles/{id}/pages',
        ui: 'primary',
        confirm: 'none',
        services: ['MissingPageService::save'],
      }],
      serviceIndex: new Map([['RolePageService', { methods: new Set(['replace']) }]]),
    }),
    /unknown service class MissingPageService/,
  )
})

test('rejects an action whose declared service method is absent', () => {
  assert.throws(
    () => buildActionManifest({
      pages: [{ name: 'system-roles', path: '/system/roles', requiredApis: ['PUT /v1/roles/{id}/pages'] }],
      catalog: [{ code: 'iam.role.manage', anchorTypes: ['COMPANY'], fieldProfileMax: 'P2_SENSITIVE' }],
      openapi: { paths: { '/v1/roles/{id}/pages': { put: { 'x-capability': 'iam.role.manage', 'x-action-label': '保存角色页面权限' } } } },
      actions: [{
        pageCode: 'system-roles',
        key: 'system.roles.save.pages',
        label: '保存页面授权',
        capability: 'iam.role.manage',
        api: 'PUT /v1/roles/{id}/pages',
        ui: 'primary',
        confirm: 'none',
        services: ['RolePageService::save'],
      }],
      serviceIndex: new Map([['RolePageService', { methods: new Set(['replace']) }]]),
    }),
    /RolePageService has no method save/,
  )
})

test('buildServiceIndex reads class names and public methods from PHP files', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const root = mkdtempSync(join(tmpdir(), 'page-action-services-'))
  try {
    mkdirSync(join(root, 'Services'), { recursive: true })
    writeFileSync(join(root, 'Services', 'RolePageService.php'), `<?php
namespace App\Modules\IAM\Services;
final class RolePageService
{
    public function replace(string $roleCode, array $pages): array { return []; }
    private function hidden(): void {}
}
`, 'utf8')
    const { buildServiceIndex } = await import('../generate_action_manifest.mjs')
    const index = buildServiceIndex(root)
    assert.ok(index.get('RolePageService')?.methods.has('replace'))
    assert.equal(index.get('RolePageService')?.methods.has('hidden'), false)
    assert.ok([...index.keys()].some((key) => key.endsWith('RolePageService') && key.includes('Services') && index.get(key)?.methods.has('replace')))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('capability gap validation requires an exact owner and a one-line reason', () => {
  const result = validateCapabilityGaps({
    capabilityGaps: [{ capability: 'people.employee.export', pages: ['hr-employees'], reason: 'API absent.' }],
    pages: [{ name: 'hr-employees' }],
    catalog: ['people.employee.export'],
    openapi: { paths: {} },
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /people\.employee\.export has invalid owner/)
})

test('capability gap validation rejects a stale gap once OpenAPI carries the capability', () => {
  const result = validateCapabilityGaps({
    capabilityGaps: [{
      capability: 'people.employee.export',
      pages: ['hr-employees'],
      owner: 'Volume 3 Task 4',
      reason: 'Employee export operation is absent.',
    }],
    pages: [{ name: 'hr-employees' }],
    catalog: ['people.employee.export'],
    openapi: { paths: { '/v1/employees/export': { get: { 'x-capability': 'people.employee.export' } } } },
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /stale capability gap people\.employee\.export.*GET \/v1\/employees\/export/)
})

test('capability gap validation keeps an owned gap when the API is still missing', () => {
  const result = validateCapabilityGaps({
    capabilityGaps: [{
      capability: 'people.employee.export',
      pages: ['hr-employees'],
      owner: 'Volume 3 Task 4',
      reason: 'Employee export operation is absent.',
    }],
    pages: [{ name: 'hr-employees' }],
    catalog: ['people.employee.export'],
    openapi: { paths: {} },
  })
  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.deepEqual(result.retained.map((gap) => gap.capability), ['people.employee.export'])
  assert.deepEqual(result.resolved, [])
})

test('capability gap validation rejects a capability that is not in CapabilityCatalog', () => {
  const result = validateCapabilityGaps({
    capabilityGaps: [{
      capability: 'people.employee.invent',
      pages: ['hr-employees'],
      owner: 'Volume 3 Task 4',
      reason: 'Invented capability.',
    }],
    pages: [{ name: 'hr-employees' }],
    catalog: ['people.employee.export'],
    openapi: { paths: {} },
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /gap people\.employee\.invent is not in CapabilityCatalog/)
})

test('capability gap validation rejects a page that does not declare the capability', () => {
  const result = validateCapabilityGaps({
    capabilityGaps: [{
      capability: 'people.employee.export',
      pages: ['hr-employees'],
      owner: 'Volume 3 Task 4',
      reason: 'Export absent.',
    }],
    pages: [{ name: 'hr-employees' }],
    catalog: ['people.employee.export'],
    permissionPages: [{ page_code: 'hr-employees', actions: ['people.employee.read'] }],
    openapi: { paths: {} },
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /gap people\.employee\.export is not declared by page hr-employees/)
})

test('capability gap validation rejects an unknown page and duplicate capability gap', () => {
  const result = validateCapabilityGaps({
    capabilityGaps: [
      { capability: 'people.employee.export', pages: ['missing-page'], owner: 'Volume 3 Task 4', reason: 'Absent.' },
      { capability: 'people.employee.export', pages: ['hr-employees'], owner: 'Volume 3 Task 4', reason: 'Absent.' },
    ],
    pages: [{ name: 'hr-employees' }],
    catalog: ['people.employee.export'],
    openapi: { paths: {} },
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /gap people.employee.export references unknown page missing-page/)
  assert.match(result.errors.join('\n'), /duplicate capability gap people\.employee\.export/)
})

test('workbench coverage reports missing registry pages as explicit skips', () => {
  const result = validateWorkbenchCoverage({
    pages: [],
    manifest: { version: 1, pages: {} },
    serviceIndex: new Map(),
  })
  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.equal(result.skipped.length, Object.keys({
    'system-users': 1, 'system-roles': 1, 'system-menus': 1, 'system-permissions': 1, 'system-data-scopes': 1, 'system-field-policies': 1,
  }).length)
  assert.ok(result.skipped.every((skip) => skip.owner.startsWith('Volume 2 Task')))
})

test('workbench coverage accepts a writable page whose read-only API is declared without actions', () => {
  const result = validateWorkbenchCoverage({
    pages: [{ name: 'system-permissions', requiredApis: ['GET /v1/capabilities'] }],
    manifest: { version: 1, pages: {} },
    serviceIndex: new Map(),
  })
  assert.equal(result.ok, true, result.errors.join('\n'))
})

test('workbench coverage rejects a writable page with write APIs but no corresponding actions', () => {
  const result = validateWorkbenchCoverage({
    pages: [{ name: 'system-permissions', requiredApis: ['GET /v1/capabilities', 'PUT /v1/capabilities'] }],
    manifest: {
      version: 1,
      pages: { 'system-permissions': [] },
    },
    serviceIndex: new Map(),
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join(String.fromCharCode(10)), /system-permissions is writable but has no action/)
})

test('workbench coverage rejects a writable page with write APIs but no actions', () => {
  const result = validateWorkbenchCoverage({
    pages: [{ name: 'system-menus', requiredApis: ['GET /v1/system/menus', 'POST /v1/system/menus'] }],
    manifest: { version: 1, pages: {} },
    serviceIndex: new Map([['MenuOverrideService', { methods: new Set(['create']) }]]),
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /system-menus is writable but has no action/)
})

test('workbench coverage skips a writable page whose write APIs have not landed yet', () => {
  const result = validateWorkbenchCoverage({
    pages: [{ name: 'system-data-scopes', requiredApis: ['GET /v1/me/permissions'] }],
    manifest: { version: 1, pages: {} },
    serviceIndex: new Map(),
  })
  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.ok(result.skipped.some((skip) => skip.pageCode === 'system-data-scopes'
    && skip.owner === 'Volume 2 Task 8'
    && /no declared write API/.test(skip.reason)))
})

test('workbench coverage requires every action on a governance page to declare existing services', () => {
  const page = {
    name: 'system-menus',
    requiredApis: ['GET /v1/system/menus', 'POST /v1/system/menus'],
  }
  const manifest = {
    version: 1,
    pages: {
      'system-menus': [{
        key: 'system.menus.create',
        pageCode: 'system-menus',
        capability: 'iam.menu.manage',
        api: 'POST /v1/system/menus',
        services: ['MissingService::create'],
      }],
    },
  }
  const missingService = validateWorkbenchCoverage({
    pages: [page],
    manifest,
    serviceIndex: new Map([['MenuOverrideService', { methods: new Set(['create']) }]]),
  })
  assert.equal(missingService.ok, false)
  assert.match(missingService.errors.join('\n'), /unknown service class MissingService/)

  const missingDeclaration = validateWorkbenchCoverage({
    pages: [page],
    manifest: { version: 1, pages: { 'system-menus': [{ ...manifest.pages['system-menus'][0], services: undefined }] } },
    serviceIndex: new Map([['MenuOverrideService', { methods: new Set(['create']) }]]),
  })
  assert.equal(missingDeclaration.ok, false)
  assert.match(missingDeclaration.errors.join('\n'), /system-menus\/system\.menus\.create: must declare at least one backend service/)

  const valid = validateWorkbenchCoverage({
    pages: [page],
    manifest: { version: 1, pages: { 'system-menus': [{ ...manifest.pages['system-menus'][0], services: ['MenuOverrideService::create'] }] } },
    serviceIndex: new Map([['MenuOverrideService', { methods: new Set(['create']) }]]),
  })
  assert.equal(valid.ok, true, valid.errors.join('\n'))
})

test('allows one real API to be represented by one action on each of two pages', () => {
  const manifest = buildActionManifest({
    pages: [
      { name: 'system-roles', path: '/system/roles', requiredApis: ['PUT /v1/system/data-scopes/{id}'] },
      { name: 'system-data-scopes', path: '/system/data-scopes', requiredApis: ['PUT /v1/system/data-scopes/{id}'] },
    ],
    catalog: [{ code: 'iam.scope.manage', anchorTypes: ['COMPANY'], fieldProfileMax: 'P1_INTERNAL' }],
    openapi: { paths: { '/v1/system/data-scopes/{id}': { put: { 'x-capability': 'iam.scope.manage', 'x-action-label': '保存数据范围' } } } },
    actions: [
      { pageCode: 'system-roles', key: 'system.roles.save.scope', label: '保存数据范围', capability: 'iam.scope.manage', api: 'PUT /v1/system/data-scopes/{id}', ui: 'primary', confirm: 'none' },
      { pageCode: 'system-data-scopes', key: 'system.data.scopes.save', label: '保存数据范围', capability: 'iam.scope.manage', api: 'PUT /v1/system/data-scopes/{id}', ui: 'primary', confirm: 'none' },
    ],
  })
  assert.equal(manifest.pages['system-roles'].length, 1)
  assert.equal(manifest.pages['system-data-scopes'].length, 1)
})

test('rejects two actions for the same API on one page', () => {
  assert.throws(
    () => buildActionManifest({
      pages: [{ name: 'system-users', path: '/system/users', requiredApis: ['POST /v1/users'] }],
      catalog: [{ code: 'iam.user.manage', anchorTypes: ['COMPANY'], fieldProfileMax: 'P2_SENSITIVE' }],
      openapi: { paths: { '/v1/users': { post: { 'x-capability': 'iam.user.manage', 'x-action-label': '新增用户' } } } },
      actions: [
        { pageCode: 'system-users', key: 'system.users.create', label: '新增用户', capability: 'iam.user.manage', api: 'POST /v1/users', ui: 'primary', confirm: 'none' },
        { pageCode: 'system-users', key: 'system.users.create.duplicate', label: '新增用户', capability: 'iam.user.manage', api: 'POST /v1/users', ui: 'primary', confirm: 'none' },
      ],
    }),
    /duplicate action API POST \/v1\/users on page system-users/,
  )
})

test('validate reports two actions for the same API on one page', () => {
  const result = validateActionManifest({
    pages: [{ name: 'system-users', requiredApis: ['POST /v1/users'] }],
    manifest: {
      version: 1,
      pages: {
        'system-users': [
          { key: 'system.users.create', api: 'POST /v1/users', capability: 'iam.user.manage' },
          { key: 'system.users.create.duplicate', api: 'POST /v1/users', capability: 'iam.user.manage' },
        ],
      },
    },
    openapi: { paths: { '/v1/users': { post: { 'x-capability': 'iam.user.manage' } } } },
    gaps: [],
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /POST \/v1\/users has 2 actions on system-users; exactly one per page is required/)
})

test('a gap cannot exempt a write API that a page now declares', () => {
  const result = validateActionManifest({
    pages: [{ name: 'system-menus', requiredApis: ['GET /v1/system/menus', 'POST /v1/system/menus'] }],
    manifest: { version: 1, pages: {} },
    openapi: { paths: { '/v1/system/menus': { post: { 'x-capability': 'iam.menu.manage' } } } },
    gaps: [{ api: 'POST /v1/system/menus', owner: 'Volume 2 Task 8', reason: 'Was a gap.' }],
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /system-menus: write API POST \/v1\/system\/menus has no action/)
  assert.match(result.errors.join('\n'), /gap POST \/v1\/system\/menus is declared by page system-menus; it must have an action/)
})

test('validateActionManifest reports service problems for a manifest action', () => {
  const result = validateActionManifest({
    pages: [{ name: 'system-field-policies', requiredApis: ['PUT /v1/system/field-policies/{field_key}'] }],
    manifest: {
      version: 1,
      pages: {
        'system-field-policies': [{
          key: 'system.field.policies.save',
          api: 'PUT /v1/system/field-policies/{field_key}',
          capability: 'iam.field.manage',
          services: ['FieldPolicyService::delete'],
        }],
      },
    },
    openapi: { paths: { '/v1/system/field-policies/{field_key}': { put: { 'x-capability': 'iam.field.manage', 'x-action-label': '保存字段策略' } } } },
    gaps: [],
    serviceIndex: new Map([['FieldPolicyService', { methods: new Set(['update']) }]]),
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /FieldPolicyService has no method delete/)
})

test('validateActionManifest requires services on the newly added workbench pages', () => {
  const result = validateActionManifest({
    pages: [{ name: 'system-data-scopes', requiredApis: ['PUT /v1/system/data-scopes/{id}'] }],
    manifest: {
      version: 1,
      pages: {
        'system-data-scopes': [{
          key: 'system.data.scopes.save',
          api: 'PUT /v1/system/data-scopes/{id}',
          capability: 'iam.scope.manage',
        }],
      },
    },
    openapi: { paths: { '/v1/system/data-scopes/{id}': { put: { 'x-capability': 'iam.scope.manage', 'x-action-label': '保存数据范围' } } } },
    gaps: [],
    serviceIndex: new Map([['DataScopePolicyService', { methods: new Set(['upsert']) }]]),
  })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /system-data-scopes\/system\.data\.scopes\.save: must declare at least one backend service/)
})

const RESOURCE_CATALOG = [
  { code: 'fixture.read', actions: ['read'], anchorTypes: ['COMPANY'], fieldProfileMax: 'P1_INTERNAL' },
  { code: 'fixture.manage', actions: ['create', 'update'], anchorTypes: ['COMPANY'], fieldProfileMax: 'P2_SENSITIVE' },
]

const RESOURCE_PAGE = {
  path: '/fixture',
  name: 'fixture-page',
  componentKey: 'fixture/page',
  kind: 'workspace',
  menu: { group: 'Fixture', label: 'Fixture', order: 1, icon: 'Grid' },
  detailOf: undefined,
  capability: 'fixture.read',
  requiredRead: undefined,
  requiredApis: ['GET /v1/fixture', 'POST /v1/fixture'],
}

const RESOURCE_OPENAPI = {
  paths: {
    '/v1/fixture': {
      get: { operationId: 'getFixture', 'x-capability': 'fixture.read' },
      post: { operationId: 'createFixture', 'x-capability': 'fixture.manage', 'x-action-label': 'Create fixture' },
    },
    '/v1/fixture/service': {
      post: { operationId: 'runFixtureService', 'x-capability': 'fixture.manage', summary: 'Run the service-only fixture operation' },
    },
  },
}

const RESOURCE_ACTIONS = [{
  pageCode: 'fixture-page',
  key: 'fixture.create',
  label: 'Create fixture',
  capability: 'fixture.manage',
  api: 'POST /v1/fixture',
  ui: 'primary',
  confirm: 'none',
  disposition: 'PAGE_ACTION',
}]

function resourceFixture(overrides = {}) {
  return {
    pages: [RESOURCE_PAGE],
    catalog: RESOURCE_CATALOG,
    openapi: RESOURCE_OPENAPI,
    actions: RESOURCE_ACTIONS,
    ...overrides,
  }
}

test('parseRegistryPages reads route, component, kind, menu, detail and required read metadata', () => {
  const source = `
    export const PAGE_REGISTRY: RegistryPageSpec[] = [
      {
        path: '/fixture',
        name: 'fixture-page',
        componentKey: 'fixture/page',
        kind: 'workspace',
        capability: 'fixture.read',
        requiredRead: 'fixture.report.read',
        menu: { group: 'Fixture', label: 'Fixture page', order: 12, icon: 'Grid' },
        requiredApis: ['GET /v1/fixture'],
        actions: [],
      },
      {
        path: '/fixture/:id',
        name: 'fixture-detail',
        title: '示例详情',
        componentKey: 'fixture/by-id',
        kind: 'detail',
        capability: 'fixture.read',
        menu: null,
        detailOf: 'fixture-page',
        requiredApis: ['GET /v1/fixture'],
        actions: [],
      },
    ]
  `

  const pages = parseRegistryPages(source)

  assert.deepEqual(pages[0], {
    path: '/fixture',
    name: 'fixture-page',
    componentKey: 'fixture/page',
    kind: 'workspace',
    capability: 'fixture.read',
    requiredRead: 'fixture.report.read',
    title: 'Fixture page',
    menu: { group: 'Fixture', label: 'Fixture page', order: 12, icon: 'Grid' },
    requiredApis: ['GET /v1/fixture'],
  })
  assert.equal(pages[1].detailOf, 'fixture-page')
  assert.equal(pages[1].menu, null)
  assert.equal(pages[1].requiredRead, 'fixture.read')
  assert.equal(pages[1].title, '示例详情')
})

test('buildRegisteredResources emits one page action matrix and service-only actions', () => {
  const resources = buildRegisteredResources(resourceFixture())

  assert.match(resources.registry_digest, /^[a-f0-9]{64}$/)
  assert.deepEqual(Object.keys(resources), ['registry_digest', 'pages', 'menus', 'api_capabilities', 'service_apis', 'service_actions'])
  const menuKey = Object.keys(resources.menus)[0]
  assert.match(menuKey, /^menu-group-[0-9a-f]{16}$/)
  assert.deepEqual(resources.menus, {
    [menuKey]: { menu_key: menuKey, label: 'Fixture', order: 1, icon: 'Grid' },
  })
  assert.deepEqual(resources.pages['fixture-page'], {
    page_code: 'fixture-page',
    path: '/fixture',
    route_key: 'fixture-page',
    component_key: 'fixture/page',
    kind: 'workspace',
    name_zh: 'Fixture',
    required_read_code: 'fixture.read',
    menu_key: menuKey,
    menu: { key: menuKey, group: 'Fixture', label: 'Fixture', order: 1, icon: 'Grid' },
    required_apis: ['GET /v1/fixture', 'POST /v1/fixture'],
    actions: [{
      action_key: 'fixture.create',
      capability_code: 'fixture.manage',
      api: 'POST /v1/fixture',
      label: 'Create fixture',
    }],
  })
  assert.deepEqual(resources.api_capabilities, [
    { api: 'GET /v1/fixture', capability_codes: ['fixture.read'] },
    { api: 'POST /v1/fixture', capability_codes: ['fixture.manage'] },
    { api: 'POST /v1/fixture/service', capability_codes: ['fixture.manage'] },
  ])
  assert.deepEqual(resources.service_apis, [{
    api: 'POST /v1/fixture/service',
    capability_codes: ['fixture.manage'],
  }])
  assert.deepEqual(resources.service_actions, [{
    action_key: 'runFixtureService',
    capability_code: 'fixture.manage',
    api: 'POST /v1/fixture/service',
    reason: 'Run the service-only fixture operation; no PAGE_ACTION is registered for this API.',
  }])

  const php = renderRegisteredResourcesPhp(resources)
  assert.match(php, /^<\?php\n\ndeclare\(strict_types=1\);/)
  assert.match(php, /'registry_digest' => '[a-f0-9]{64}'/)
  assert.match(php, /'service_actions' => \[/)
  assert.doesNotMatch(php, /__DIR__|file_get_contents|<\?=|<script/i)
})

test('registered resources expose exact page-code, menu-key and canonical API ownership metadata', () => {
  const resources = buildRegisteredResources(resourceFixture())
  const page = resources.pages['fixture-page']
  const menuKey = page.menu_key

  assert.deepEqual(Object.keys(resources.pages), ['fixture-page'])
  assert.equal(menuKey, page.menu.key)
  assert.deepEqual(Object.keys(resources.menus), [menuKey])
  assert.deepEqual(page.required_apis, RESOURCE_PAGE.requiredApis)
  assert.deepEqual(page.menu, {
    key: menuKey,
    group: 'Fixture',
    label: 'Fixture',
    order: 1,
    icon: 'Grid',
  })
  assert.deepEqual(resources.menus[menuKey], {
    menu_key: menuKey,
    label: 'Fixture',
    order: 1,
    icon: 'Grid',
  })
})

test('buildRegisteredResources fails loudly for an orphan action', () => {
  assert.throws(
    () => buildRegisteredResources(resourceFixture({ pages: [] })),
    /orphan action fixture\.create.*unknown page fixture-page/i,
  )
})

test('validateRegisteredResources accepts a complete page/read/action/API contract', () => {
  const resources = buildRegisteredResources(resourceFixture())
  const result = validateRegisteredResources({ resources, ...resourceFixture() })

  assert.equal(result.ok, true, result.errors.join('\n'))
})

test('validateRegisteredResources requires generated menu and required API metadata', () => {
  const resources = buildRegisteredResources(resourceFixture())
  delete resources.pages['fixture-page'].required_apis
  delete resources.pages['fixture-page'].menu
  delete resources.menus[resources.pages['fixture-page'].menu_key]
  delete resources.api_capabilities
  delete resources.service_apis

  const result = validateRegisteredResources({ resources, ...resourceFixture() })

  assert.equal(result.ok, false)
  const errors = result.errors.join('\n')
  assert.match(errors, /fixture-page: required_apis must match PAGE_REGISTRY/)
  assert.match(errors, /fixture-page: menu metadata must match PAGE_REGISTRY/)
  assert.match(errors, /resources.api_capabilities must be an array/)
  assert.match(errors, /resources.service_apis must be an array/)
})

test('validateRegisteredResources rejects inactive or missing page required reads', () => {
  const resources = buildRegisteredResources(resourceFixture())
  const result = validateRegisteredResources({
    resources,
    ...resourceFixture({
      catalog: [
        { code: 'fixture.read', actions: ['export'], anchorTypes: ['COMPANY'], fieldProfileMax: 'P1_INTERNAL' },
        RESOURCE_CATALOG[1],
      ],
    }),
  })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /fixture-page: required_read fixture\.read is not an active read capability/)
})

test('validateRegisteredResources rejects action and route capability mismatches', () => {
  const resources = buildRegisteredResources(resourceFixture())
  const openapi = structuredClone(RESOURCE_OPENAPI)
  openapi.paths['/v1/fixture'].post['x-capability'] = 'fixture.read'
  const result = validateRegisteredResources({ resources, ...resourceFixture({ openapi }) })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /fixture-page\/fixture\.create: route capability fixture\.read does not exactly match action capability fixture\.manage/)
})

test('validateRegisteredResources rejects page actions whose API is absent from OpenAPI', () => {
  const resources = buildRegisteredResources(resourceFixture())
  const openapi = structuredClone(RESOURCE_OPENAPI)
  delete openapi.paths['/v1/fixture'].post
  const result = validateRegisteredResources({ resources, ...resourceFixture({ openapi }) })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /fixture-page\/fixture\.create: API POST \/v1\/fixture is absent from OpenAPI/)
})

test('validateRegisteredResources rejects duplicate page action keys and mismatched shared API capabilities', () => {
  const resources = buildRegisteredResources(resourceFixture())
  resources.pages['fixture-page'].actions.push({
    action_key: 'fixture.create',
    capability_code: 'fixture.manage',
    api: 'PATCH /v1/fixture',
    label: 'Duplicate fixture create',
  })
  const result = validateRegisteredResources({
    resources,
    ...resourceFixture({
      actions: [
        ...RESOURCE_ACTIONS,
        {
          ...RESOURCE_ACTIONS[0],
          api: 'PATCH /v1/fixture',
          label: 'Duplicate fixture create',
        },
      ],
      openapi: {
        paths: {
          ...RESOURCE_OPENAPI.paths,
          '/v1/fixture': {
            ...RESOURCE_OPENAPI.paths['/v1/fixture'],
            patch: { operationId: 'updateFixture', 'x-capability': 'fixture.read', 'x-action-label': 'Update fixture' },
          },
        },
      },
    }),
  })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /fixture-page: duplicate action key fixture\.create/)
  assert.match(result.errors.join('\n'), /fixture-page\/fixture\.create: route capability fixture\.read does not exactly match action capability fixture\.manage/)
})

test('shared API page actions may reuse one capability on multiple pages', () => {
  const pages = [
    RESOURCE_PAGE,
    {
      ...RESOURCE_PAGE,
      path: '/fixture-two',
      name: 'fixture-page-two',
      componentKey: 'fixture/page-two',
    },
  ]
  const actions = [
    RESOURCE_ACTIONS[0],
    { ...RESOURCE_ACTIONS[0], pageCode: 'fixture-page-two', key: 'fixture.two.create' },
  ]
  const resources = buildRegisteredResources(resourceFixture({ pages, actions }))
  const result = validateRegisteredResources({ resources, ...resourceFixture({ pages, actions }) })

  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.equal(resources.pages['fixture-page'].actions[0].capability_code, 'fixture.manage')
  assert.equal(resources.pages['fixture-page-two'].actions[0].capability_code, 'fixture.manage')
})
test('validateActionDisposition covers page actions, write gaps and capability gaps exactly', () => {
  const resources = buildRegisteredResources(resourceFixture())
  const gaps = {
    gaps: [{ api: 'POST /v1/fixture/service', owner: 'Volume 2 Task 1', reason: 'Service-only operation.', disposition: 'SERVICE_ACTION' }],
    capabilityGaps: [{
      capability: 'fixture.export',
      pages: ['fixture-page'],
      owner: 'Volume 2 Task 2',
      reason: 'Export operation has not landed.',
      disposition: 'NO_UI',
    }],
  }
  const dispositions = [
    {
      page_code: 'fixture-page',
      action_key: 'fixture.create',
      api: 'POST /v1/fixture',
      current_capability: 'fixture.manage',
      new_capability: 'fixture.manage',
      disposition: 'PAGE_ACTION',
      owner: 'Fixture module owner',
      reason: 'Existing UI action.',
    },
    {
      page_code: 'N/A',
      action_key: 'runFixtureService',
      api: 'POST /v1/fixture/service',
      current_capability: 'fixture.manage',
      new_capability: 'fixture.manage',
      disposition: 'SERVICE_ACTION',
      owner: 'Volume 2 Task 1',
      reason: 'Service-only operation with no page button.',
    },
    {
      page_code: 'fixture-page',
      action_key: 'fixture.export',
      api: 'NO_OPENAPI_OPERATION',
      current_capability: 'NONE',
      new_capability: 'fixture.export',
      disposition: 'NO_UI',
      owner: 'Volume 2 Task 2',
      reason: 'No API or UI action exists yet.',
    },
  ]

  const complete = validateActionDisposition({ actions: dispositions, gaps, resources })
  assert.equal(complete.ok, true, complete.errors.join('\n'))
  assert.equal(complete.pageActionCount, 1)
  assert.equal(complete.writeGapCount, 1)
  assert.equal(complete.capabilityGapCount, 1)

  const missing = validateActionDisposition({ actions: dispositions.slice(0, 2), gaps, resources })
  assert.equal(missing.ok, false)
  assert.match(missing.errors.join('\n'), /missing disposition for capability gap fixture\.export/)
})
test('validateActionDisposition rejects fake PAGE_ACTION rows and service rows without owner or reason', () => {
  const resources = buildRegisteredResources(resourceFixture())
  const gaps = {
    gaps: [{ api: 'POST /v1/fixture/service', owner: 'Volume 2 Task 1', reason: 'Service-only operation.', disposition: 'SERVICE_ACTION' }],
    capabilityGaps: [],
  }
  const pageAction = {
    page_code: 'fixture-page',
    action_key: 'fixture.create',
    api: 'POST /v1/fixture',
    current_capability: 'fixture.manage',
    new_capability: 'fixture.manage',
    disposition: 'PAGE_ACTION',
    owner: 'Fixture module owner',
    reason: 'Existing UI action.',
  }

  const fake = validateActionDisposition({
    actions: [
      pageAction,
      {
        page_code: 'N/A',
        action_key: 'runFixtureService',
        api: 'POST /v1/fixture/service',
        current_capability: 'fixture.manage',
        new_capability: 'fixture.manage',
        disposition: 'PAGE_ACTION',
        owner: 'Volume 2 Task 1',
        reason: 'Pretends to be a page action.',
      },
    ],
    gaps,
    resources,
  })
  assert.equal(fake.ok, false)
  assert.match(fake.errors.join('\n'), /write gap POST \/v1\/fixture\/service must not be PAGE_ACTION/)

  const missingOwner = validateActionDisposition({
    actions: [
      pageAction,
      {
        page_code: 'N/A',
        action_key: 'runFixtureService',
        api: 'POST /v1/fixture/service',
        current_capability: 'fixture.manage',
        new_capability: 'fixture.manage',
        disposition: 'SERVICE_ACTION',
        owner: '',
        reason: 'Service-only operation.',
      },
    ],
    gaps,
    resources,
  })
  assert.equal(missingOwner.ok, false)
  assert.match(missingOwner.errors.join('\n'), /runFixtureService: owner is required for SERVICE_ACTION/)
})
test('workbench coverage checks system-permissions after the Step 12 page lands', () => {
  const result = validateWorkbenchCoverage({
    pages: [{ name: 'system-permissions', requiredApis: ['GET /v1/system/permissions', 'PATCH /v1/system/permissions/{code}'] }],
    manifest: {
      version: 1,
      pages: {
        'system-permissions': [{ key: 'system.permissions.update', api: 'PATCH /v1/system/permissions/{code}' }],
      },
    },
    serviceIndex: new Map(),
  })
  assert.equal(result.skipped.some((skip) => skip.pageCode === 'system-permissions'), false)
  assert.equal(result.ok, true, result.errors.join(String.fromCharCode(10)))
})

test('checked-in system-settings read uses the real platform.settings.read capability', () => {
  const resources = JSON.parse(readFileSync('docs/generated/registered-resources.json', 'utf8'))
  const catalog = parseCapabilityCatalog(readFileSync('backend/app/Modules/IAM/Authorization/CapabilityCatalog.php', 'utf8'))
  const settingsRead = catalog.find((entry) => entry.code === 'platform.settings.read')

  assert.ok(settingsRead)
  assert.equal(settingsRead.resource, 'system_setting')
  assert.deepEqual(settingsRead.actions, ['read'])
  assert.deepEqual(settingsRead.anchorTypes, ['COMPANY'])
  assert.equal(settingsRead.fieldProfileMax, 'P1_INTERNAL')
  assert.equal(settingsRead.risk, 'low')
  assert.equal(resources.pages['system-settings'].required_read_code, 'platform.settings.read')
})

test('buildActionDispositions rejects an unclassified write gap instead of defaulting to NO_UI', () => {
  const resources = buildRegisteredResources(resourceFixture())

  assert.throws(
    () => buildActionDispositions({
      actions: RESOURCE_ACTIONS,
      gaps: [{ api: 'POST /v1/fixture/service', owner: 'Volume 2 Task 1', reason: 'Unclassified.' }],
      capabilityGaps: [],
      resources,
    }),
    /missing disposition/i,
  )
})

test('validateRegisteredResources requires required_read_code to equal the registry value exactly', () => {
  const resources = buildRegisteredResources(resourceFixture())
  resources.pages['fixture-page'].required_read_code = 'fixture.report.read'
  const result = validateRegisteredResources({
    resources,
    ...resourceFixture({
      catalog: [
        ...RESOURCE_CATALOG,
        { code: 'fixture.report.read', actions: ['read'], anchorTypes: ['COMPANY'], fieldProfileMax: 'P1_INTERNAL' },
      ],
    }),
  })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /required_read_code fixture\.report\.read must equal fixture\.read/)
})
test('validateActionDisposition cross-checks write-gap page, action, capability, owner and disposition', () => {
  const resources = buildRegisteredResources(resourceFixture())
  const gaps = {
    gaps: [{
      api: 'POST /v1/fixture/service',
      owner: 'Volume 2 Task 1',
      reason: 'Service-only operation.',
      disposition: 'SERVICE_ACTION',
    }],
    capabilityGaps: [],
  }
  const pageRow = {
    page_code: 'fixture-page',
    action_key: 'fixture.create',
    api: 'POST /v1/fixture',
    current_capability: 'fixture.manage',
    new_capability: 'fixture.manage',
    disposition: 'PAGE_ACTION',
    owner: 'Fixture module owner',
    reason: 'Existing UI action.',
  }
  const gapRow = {
    page_code: 'N/A',
    action_key: 'runFixtureService',
    api: 'POST /v1/fixture/service',
    current_capability: 'fixture.manage',
    new_capability: 'fixture.manage',
    disposition: 'SERVICE_ACTION',
    owner: 'Volume 2 Task 1',
    reason: 'Service-only operation with no page button.',
  }

  const valid = validateActionDisposition({ actions: [pageRow, gapRow], gaps, resources })
  assert.equal(valid.ok, true, valid.errors.join('\n'))

  const fakeCapability = validateActionDisposition({
    actions: [pageRow, { ...gapRow, current_capability: 'fixture.read', new_capability: 'fixture.read' }],
    gaps,
    resources,
  })
  assert.equal(fakeCapability.ok, false)
  assert.match(fakeCapability.errors.join('\n'), /write gap POST \/v1\/fixture\/service current_capability must equal fixture\.manage/)
  assert.match(fakeCapability.errors.join('\n'), /write gap POST \/v1\/fixture\/service new_capability must equal fixture\.manage/)

  const fakePage = validateActionDisposition({
    actions: [pageRow, { ...gapRow, page_code: 'fixture-page' }],
    gaps,
    resources,
  })
  assert.equal(fakePage.ok, false)
  assert.match(fakePage.errors.join('\n'), /write gap POST \/v1\/fixture\/service page_code must be N\/A/)

  const fakeOwner = validateActionDisposition({
    actions: [pageRow, { ...gapRow, owner: 'Someone Else' }],
    gaps,
    resources,
  })
  assert.equal(fakeOwner.ok, false)
  assert.match(fakeOwner.errors.join('\n'), /write gap POST \/v1\/fixture\/service owner must equal Volume 2 Task 1/)

  const fakeDisposition = validateActionDisposition({
    actions: [pageRow, { ...gapRow, disposition: 'INTERNAL_ACTION' }],
    gaps,
    resources,
  })
  assert.equal(fakeDisposition.ok, false)
  assert.match(fakeDisposition.errors.join('\n'), /write gap POST \/v1\/fixture\/service disposition must equal SERVICE_ACTION/)
})
test('validateActionDisposition cross-checks capability-gap page and API against the source gap', () => {
  const pages = [
    RESOURCE_PAGE,
    { ...RESOURCE_PAGE, path: '/fixture-two', name: 'fixture-page-two', componentKey: 'fixture/page-two' },
  ]
  const resources = buildRegisteredResources(resourceFixture({ pages }))
  const gaps = {
    gaps: [],
    capabilityGaps: [{
      capability: 'fixture.export',
      pages: ['fixture-page'],
      missing: 'Fixture export operation (GET /v1/fixture/export) is absent from OpenAPI and routes.',
      owner: 'Volume 2 Task 2',
      reason: 'Export operation has not landed.',
      disposition: 'NO_UI',
    }],
  }
  const pageRow = {
    page_code: 'fixture-page',
    action_key: 'fixture.create',
    api: 'POST /v1/fixture',
    current_capability: 'fixture.manage',
    new_capability: 'fixture.manage',
    disposition: 'PAGE_ACTION',
    owner: 'Fixture module owner',
    reason: 'Existing UI action.',
  }
  const capabilityRow = {
    page_code: 'fixture-page',
    action_key: 'fixture.export',
    api: 'GET /v1/fixture/export',
    current_capability: 'NONE',
    new_capability: 'fixture.export',
    disposition: 'NO_UI',
    owner: 'Volume 2 Task 2',
    reason: 'No API or UI action exists yet.',
  }

  const invalidPage = validateActionDisposition({
    actions: [pageRow, { ...capabilityRow, page_code: 'fixture-page-two' }],
    gaps,
    resources,
  })
  assert.equal(invalidPage.ok, false)
  assert.match(invalidPage.errors.join('\n'), /capability gap fixture\.export page_code fixture-page-two is not in the declared pages/)

  const wrongApi = validateActionDisposition({
    actions: [pageRow, { ...capabilityRow, api: 'GET /v1/elsewhere' }],
    gaps,
    resources,
  })
  assert.equal(wrongApi.ok, false)
  assert.match(wrongApi.errors.join('\n'), /capability gap fixture\.export api must equal GET \/v1\/fixture\/export/)
})

test('public write detection uses the exact allowlist and rejects an arbitrary security-empty write', () => {
  const resources = buildRegisteredResources(resourceFixture())
  const openapi = structuredClone(RESOURCE_OPENAPI)
  openapi.paths['/v1/evil'] = {
    post: { operationId: 'evilPost', security: [], responses: { 200: { description: 'No.' } } },
  }
  const result = validateRegisteredResources({ resources, ...resourceFixture({ openapi }) })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /POST \/v1\/evil.*no real capability.*public write allowlist/)
})

test('page action capabilities must equal the complete route capability exactly', () => {
  const openapi = structuredClone(RESOURCE_OPENAPI)
  openapi.paths['/v1/fixture'].post['x-capability'] = 'fixture.manage,fixture.read'

  assert.throws(
    () => buildRegisteredResources(resourceFixture({ openapi })),
    /route capability fixture\.manage,fixture\.read does not exactly match action capability fixture\.manage/,
  )
})
