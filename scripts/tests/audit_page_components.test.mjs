import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  DEFAULT_SHARED_ALLOWLIST,
  auditPageComponents,
  discoverPageComponentManifest,
  parseRegistryComponentKeys,
} from '../audit_page_components_lib.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const syntheticSharedView = 'frontend/src/views/SyntheticSharedView.vue'

function auditFixture(overrides = {}) {
  return auditPageComponents({
    registryKeys: ['a', 'b'],
    manifest: { a: './pages/A.vue', b: './pages/B.vue' },
    existingFiles: new Set(['./pages/A.vue', './pages/B.vue']),
    sharedAllowlist: [],
    ...overrides,
  })
}

test('fails when two page codes point to the same component', () => {
  const result = auditFixture({
    manifest: {
      a: './pages/EmployeeListPage.vue',
      b: './pages/EmployeeListPage.vue',
    },
    existingFiles: new Set(['./pages/EmployeeListPage.vue']),
  })

  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /shared component/)
})

test('passes when each key has its own file', () => {
  const result = auditFixture()

  assert.equal(result.ok, true)
  assert.deepEqual(result.failures, [])
})

test('fails when a registry key has no component mapping', () => {
  const result = auditFixture({ manifest: { a: './pages/A.vue' } })

  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /b: no page component mapping/)
  assert.deepEqual(result.missingMappings, ['b'])
})

test('fails when a mapped component file does not exist', () => {
  const result = auditFixture({ existingFiles: new Set(['./pages/A.vue']) })

  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /b: mapped file does not exist/)
  assert.deepEqual(result.missingFiles, ['b'])
})

test('fails when a registry key maps to a non-Vue file', () => {
  const result = auditFixture({
    manifest: { a: './pages/A.ts', b: './pages/B.vue' },
    existingFiles: new Set(['./pages/A.ts', './pages/B.vue']),
  })

  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /must be a \.vue file/)
})

test('fails when the registry no longer has the pinned 160 component keys', () => {
  const result = auditFixture({ expectedRegistryCount: 160 })

  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /registry componentKeys=2, expected 160/)
})

test('fails when the registry declares a duplicate component key', () => {
  const result = auditPageComponents({
    registryKeys: ['a', 'a'],
    manifest: { a: './pages/A.vue' },
    existingFiles: new Set(['./pages/A.vue']),
    sharedAllowlist: [],
  })

  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /duplicate registry componentKeys: a/)
})

test('fails when a manifest key is not declared by the registry', () => {
  const result = auditFixture({ manifest: { a: './pages/A.vue', b: './pages/B.vue', stale: './pages/B.vue' } })

  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /stale: manifest key is not in the registry/)
})

test('keeps the shared page-component allowlist empty and fails shared mappings closed', () => {
  const result = auditPageComponents({
    registryKeys: ['base/SyntheticAView', 'base/SyntheticBView'],
    manifest: {
      'base/SyntheticAView': syntheticSharedView,
      'base/SyntheticBView': syntheticSharedView,
    },
    existingFiles: new Set([syntheticSharedView]),
    expectedRegistryCount: 2,
  })

  assert.equal(result.ok, false)
  assert.deepEqual(DEFAULT_SHARED_ALLOWLIST, [])
  assert.deepEqual(result.allowedSharedGroups, [])
  assert.match(result.failures.join(' '), /shared component used by base\/SyntheticAView/)
})

test('honors an explicit documented shared group only when supplied at review time', () => {
  const explicitAllowlist = [
    {
      keys: ['base/SyntheticAView', 'base/SyntheticBView'],
      file: syntheticSharedView,
      reason: 'Synthetic explicit audit exception with named reviewer evidence.',
    },
  ]
  const result = auditPageComponents({
    registryKeys: ['base/SyntheticAView', 'base/SyntheticBView'],
    manifest: {
      'base/SyntheticAView': syntheticSharedView,
      'base/SyntheticBView': syntheticSharedView,
    },
    existingFiles: new Set([syntheticSharedView]),
    sharedAllowlist: explicitAllowlist,
    expectedRegistryCount: 2,
  })

  assert.equal(result.ok, true)
  assert.equal(result.allowedSharedGroups.length, 1)
})

test('fails closed when an explicitly configured shared group has no documented reason', () => {
  const result = auditPageComponents({
    registryKeys: ['base/SyntheticAView', 'base/SyntheticBView'],
    manifest: {
      'base/SyntheticAView': syntheticSharedView,
      'base/SyntheticBView': syntheticSharedView,
    },
    existingFiles: new Set([syntheticSharedView]),
    sharedAllowlist: [
      {
        keys: ['base/SyntheticAView', 'base/SyntheticBView'],
        file: syntheticSharedView,
        reason: '',
      },
    ],
    expectedRegistryCount: 2,
  })

  assert.equal(result.ok, false)
  assert.match(result.failures.join(' '), /must document a reason/)
})

test('parses the actual registry component keys and pins 38 unique keys', () => {
  const source = readFileSync(join(repoRoot, 'frontend/src/router/registry.ts'), 'utf8')
  const parsed = parseRegistryComponentKeys(source)

  assert.deepEqual(parsed.errors, [])
  // V2.7 Step 12 adds system-permissions to the consolidated registry.
  assert.equal(parsed.keys.length, 38)
  assert.equal(new Set(parsed.keys).size, 38)
  assert.ok(parsed.keys.includes('hr/employees/index'))
  assert.ok(parsed.keys.includes('system/system-permissions'))
})

test('parses double-quoted registry entries and ignores comments', () => {
  const parsed = parseRegistryComponentKeys(`
    // componentKey: 'not/a/page'
    export const PAGE_REGISTRY: PageSpec[] = [
      { path: '/a', "componentKey": 'a/page', name: 'a' },
      { path: '/b', componentKey: "b/page", name: 'b' },
    ]
  `)

  assert.deepEqual(parsed.errors, [])
  assert.deepEqual(parsed.keys, ['a/page', 'b/page'])
})

test('fails closed when PAGE_REGISTRY has a non-string componentKey', () => {
  const parsed = parseRegistryComponentKeys(`
    export const PAGE_REGISTRY: PageSpec[] = [
      { componentKey: 42 },
    ]
  `)

  assert.equal(parsed.keys.length, 0)
  assert.match(parsed.errors.join('\n'), /componentKey/)
})

test('discovers module manifests and base views as repo-relative component paths', () => {
  const fixtureRoot = mkdtempSync(join(tmpdir(), 'hrms-page-components-'))

  try {
    const pagesDir = join(fixtureRoot, 'frontend/src/modules/people/pages')
    const viewsDir = join(fixtureRoot, 'frontend/src/views')
    const routerDir = join(fixtureRoot, 'frontend/src/router')
    mkdirSync(pagesDir, { recursive: true })
    mkdirSync(viewsDir, { recursive: true })
    mkdirSync(routerDir, { recursive: true })

    writeFileSync(
      join(pagesDir, 'index.ts'),
      [
        'export const PAGE_COMPONENTS = {',
        "  'hr/employees/index': () => import('./EmployeeListPage.vue'),",
        '} as const',
      ].join('\n'),
    )
    writeFileSync(join(pagesDir, 'EmployeeListPage.vue'), '<template><div /></template>')
    writeFileSync(join(viewsDir, 'LoginView.vue'), '<template><div /></template>')
    writeFileSync(
      join(routerDir, 'pageComponents.ts'),
      [
        'const BASE_VIEWS: Record<string, Loader> = {',
        "  'base/LoginView': () => import('@/views/LoginView.vue'),",
        "  'dashboard/index': () => import('@/views/DashboardView.vue'),",
        '}',
      ].join('\n'),
    )

    const discovered = discoverPageComponentManifest({ root: fixtureRoot })

    assert.deepEqual(discovered.errors, [])
    assert.equal(
      discovered.manifest['hr/employees/index'],
      'frontend/src/modules/people/pages/EmployeeListPage.vue',
    )
    assert.equal(discovered.manifest['base/LoginView'], 'frontend/src/views/LoginView.vue')
    assert.equal(discovered.manifest['dashboard/index'], undefined)
    assert.ok(
      discovered.existingFiles.has('frontend/src/modules/people/pages/EmployeeListPage.vue'),
    )
    assert.ok(discovered.existingFiles.has('frontend/src/views/LoginView.vue'))
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true })
  }
})
