import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { compileUiBusinessPermissionCatalog, renderArtifacts, validateUiBusinessPermissionCatalog, GENERATED_PHP, readCatalogSource, readRegisteredPages } from '../generate_ui_business_permission_manifest.mjs'

const pages = new Set(['hr-employees', 'attendance'])
const source = (permissions) => ({
  version: 1,
  operations: { read: '查看', create: '新增', update: '编辑', delete: '删除', approve: '审批' },
  permissions,
  consumers: { 'frontend/src/modules/people/pages/EmployeeListPage.vue': permissions.map((permission) => permission.key) },
})

test('rejects duplicate permission keys with the exact violation', () => {
  const result = validateUiBusinessPermissionCatalog(source([
    { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sortOrder: 10, operations: ['read'] },
    { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '重复', responsibility: '重复', sortOrder: 11, operations: ['update'] },
  ]), { pages })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /DUPLICATE_PERMISSION_KEY people\.employee/)
})

test('rejects duplicate operation keys within a permission', () => {
  const result = validateUiBusinessPermissionCatalog(source([
    { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sortOrder: 10, operations: ['read', 'read'] },
  ]), { pages })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /DUPLICATE_OPERATION_KEY people\.employee\.read/)
})

test('rejects an unknown page', () => {
  const result = validateUiBusinessPermissionCatalog(source([
    { key: 'people.employee', pageCode: 'unknown-page', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sortOrder: 10, operations: ['read'] },
  ]), { pages })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /UNKNOWN_PAGE unknown-page/)
})

test('rejects an empty operation list', () => {
  const result = validateUiBusinessPermissionCatalog(source([
    { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sortOrder: 10, operations: [] },
  ]), { pages })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /EMPTY_OPERATIONS people\.employee/)
})

test('rejects a missing responsibility', () => {
  const result = validateUiBusinessPermissionCatalog(source([
    { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工', responsibility: ' ', sortOrder: 10, operations: ['read'] },
  ]), { pages })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /MISSING_RESPONSIBILITY people\.employee/)
})

test('rejects a permission without a consumer', () => {
  const result = validateUiBusinessPermissionCatalog(source([
    { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sortOrder: 10, operations: ['read'] },
  ]), { pages, consumers: new Set() })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /PERMISSION_WITHOUT_CONSUMER people\.employee/)
})

test('rejects a consumer with an unknown key', () => {
  const result = validateUiBusinessPermissionCatalog(source([
    { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sortOrder: 10, operations: ['read'] },
  ]), { pages, consumerKeys: new Set(['people.unknown']) })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /CONSUMER_UNKNOWN_KEY people\.unknown/)
})

test('compiles stable sorted artifacts with one source hash', () => {
  const compiled = compileUiBusinessPermissionCatalog(source([
    { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sortOrder: 10, operations: ['update', 'read'] },
  ]), { pages })

  assert.match(compiled.sourceHash, /^[a-f0-9]{64}$/)
  assert.equal(compiled.rows[0].permission_key, 'people.employee')
  assert.equal(compiled.rows[0].operation_key, 'read')
  assert.equal(compiled.rows[1].operation_key, 'update')
  assert.equal(new Set(compiled.rows.map((row) => compiled.sourceHash)).size, 1)
  assert.ok(!JSON.stringify(compiled.databaseRows).match(/capability|component|scope|field|api|script/i))
})

test('rejects unknown operation strings at generation time', () => {
  assert.throws(() => compileUiBusinessPermissionCatalog(source([
    { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sortOrder: 10, operations: ['explode'] },
  ]), { pages }), /UNKNOWN_OPERATION people\.employee\.explode/)
})

test('rejects a stale generated file', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'hrms-ui-permissions-'))
  try {
    writeFileSync(join(fixture, 'generated.json'), '{"stale":true}')
    const result = validateUiBusinessPermissionCatalog(source([
      { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sortOrder: 10, operations: ['read'] },
    ]), { pages, generatedFiles: { 'generated.json': readFileSync(join(fixture, 'generated.json'), 'utf8') } })
    assert.equal(result.ok, false)
    assert.match(result.errors.join('\\n'), /STALE_GENERATED_FILE generated\.json/)
  } finally {
    rmSync(fixture, { recursive: true, force: true })
  }
})

test('rejects an altered SQL hash', () => {
  const result = validateUiBusinessPermissionCatalog(source([
    { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sortOrder: 10, operations: ['read'] },
  ]), { pages, expectedSqlHash: 'expected', sqlHash: 'deadbeef' })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /SQL_HASH_MISMATCH/)
})

test('rejects a directory entry template that violates ADR-0048', () => {
  const result = validateUiBusinessPermissionCatalog(source([]), {
    pages,
    directoryTemplates: [{
      nodeType: 'DIRECTORY',
      pageCode: 'hr-employees',
      permissionKey: 'nav.directory.entry.not-the-page-hash',
      operationKey: 'create',
      label: '错误目录入口',
      ownerPageCode: 'hr-employees',
    }],
  })

  assert.equal(result.ok, false)
  assert.match(result.errors.join('\\n'), /INVALID_DIRECTORY_ENTRY_TEMPLATE/)
})

test('renders a PHP artifact that parses', () => {
  const compiled = compileUiBusinessPermissionCatalog(source([
    { key: 'people.employee', pageCode: 'hr-employees', kind: 'RESOURCE', label: '员工', responsibility: '员工档案', sortOrder: 10, operations: ['read', 'update'] },
  ]), { pages })
  const artifacts = renderArtifacts(compiled)
  const fixture = mkdtempSync(join(tmpdir(), 'hrms-ui-permissions-php-'))
  try {
    const phpFile = join(fixture, 'generated.php')
    writeFileSync(phpFile, artifacts[GENERATED_PHP])
    const php = process.env.PHP_BINARY ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../../.tools/php/php.exe')
    assert.equal(existsSync(php), true, 'repository PHP binary is required')
    const lint = spawnSync(php, ['-l', phpFile], { encoding: 'utf8' })
    assert.equal(lint.status, 0, lint.stdout + lint.stderr)
  } finally {
    rmSync(fixture, { recursive: true, force: true })
  }
})

test('bounds catalog initializers before trailing exports and ignores bracket-like strings/comments', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'hrms-ui-permissions-catalog-'))
  try {
    const catalog = `export const UI_BUSINESS_OPERATION_LABELS = {
  read: '查看 (详情) as const []',
  create: '新增',
} as const

export const UI_BUSINESS_PERMISSIONS: UiBusinessPermissionDefinition[] = [
  {
    key: 'people.employee',
    pageCode: 'hr-employees',
    kind: 'RESOURCE',
    label: '员工 [档案]',
    responsibility: '说明包含 ) } ] 和 // 字符',
    sortOrder: 10,
    operations: [{ key: 'read', label: '查看 (档案)' }],
  },
]

export const UI_BUSINESS_CONSUMERS: Record<string, string[]> = {
  'fixture.vue': ['people.employee'],
  // comment with unmatched brackets: ( [ {
  /* comment with unmatched brackets: ) ] } */
}

export const TRAILING_EXPORT = 'after catalog'
`
    mkdirSync(join(fixture, 'frontend/src/authorization'), { recursive: true })
    writeFileSync(join(fixture, 'frontend/src/authorization/uiBusinessPermissionCatalog.ts'), catalog)

    const parsed = readCatalogSource(fixture)
    assert.deepEqual(parsed.operations, { read: '查看 (详情) as const []', create: '新增' })
    assert.equal(parsed.permissions.length, 1)
    assert.equal(parsed.permissions[0].key, 'people.employee')
    assert.deepEqual(parsed.consumers, { 'fixture.vue': ['people.employee'] })
  } finally {
    rmSync(fixture, { recursive: true, force: true })
  }
})

test('generation is idempotent for the real catalog', () => {
  const source = readCatalogSource()
  const compiled = compileUiBusinessPermissionCatalog(source, { pages: readRegisteredPages(), root: resolve(dirname(fileURLToPath(import.meta.url)), '../..') })
  const first = renderArtifacts(compiled)
  const second = renderArtifacts(compileUiBusinessPermissionCatalog(source, { pages: readRegisteredPages(), root: resolve(dirname(fileURLToPath(import.meta.url)), '../..') }))
  assert.deepEqual(second, first)
  for (const path of Object.keys(first)) {
    const absolute = resolve(dirname(fileURLToPath(import.meta.url)), '../..', path)
    assert.equal(readFileSync(absolute, 'utf8'), first[path], path + ' must match the committed generated artifact')
  }
})
