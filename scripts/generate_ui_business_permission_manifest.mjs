#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const SOURCE_PATH = 'frontend/src/authorization/uiBusinessPermissionCatalog.ts'
export const GENERATED_TS = 'frontend/src/generated/uiBusinessPermissions.ts'
export const GENERATED_PHP = 'backend/app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php'
export const GENERATED_JSON = 'docs/generated/ui-business-permissions.json'
export const GENERATED_SQL = 'backend/database/seeders/sql/iam_ui_permissions.sql'
export const GENERATED_PATHS = [GENERATED_TS, GENERATED_PHP, GENERATED_JSON, GENERATED_SQL]

function stableStringify(value) {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}'
  }
  return JSON.stringify(value)
}

function hash(value) {
  return createHash('sha256').update(stableStringify(value)).digest('hex')
}

export const DIRECTORY_ENTRY_TEMPLATE = Object.freeze({
  nodeType: 'DIRECTORY',
  permissionKeyPrefix: 'nav.directory.entry.',
  operationKey: 'read',
  label: '显示目录入口',
})

export function directoryEntryPermissionKey(pageCode) {
  return DIRECTORY_ENTRY_TEMPLATE.permissionKeyPrefix + createHash('sha256').update(String(pageCode)).digest('hex')
}

function extractBracketInitializer(source, equalsIndex) {
  let start = equalsIndex + 1
  while (start < source.length) {
    if (/\s/.test(source[start])) {
      start += 1
      continue
    }
    if (source.startsWith('//', start)) {
      const newline = source.indexOf('\n', start + 2)
      start = newline < 0 ? source.length : newline + 1
      continue
    }
    if (source.startsWith('/*', start)) {
      const commentEnd = source.indexOf('*/', start + 2)
      if (commentEnd < 0) throw new Error('Unterminated catalog comment')
      start = commentEnd + 2
      continue
    }
    break
  }

  const closingFor = { '(': ')', '[': ']', '{': '}' }
  const opening = source[start]
  if (!(opening in closingFor)) throw new Error('Catalog initializer must start with a bracket')
  const brackets = [closingFor[opening]]
  let quote

  for (let index = start + 1; index < source.length; index += 1) {
    const character = source[index]
    if (quote !== undefined) {
      if (character === '\\') {
        index += 1
      } else if (character === quote) {
        quote = undefined
      }
      continue
    }
    if (character === "'" || character === '"' || character === '`') {
      quote = character
      continue
    }
    if (source.startsWith('//', index)) {
      const newline = source.indexOf('\n', index + 2)
      index = newline < 0 ? source.length : newline
      continue
    }
    if (source.startsWith('/*', index)) {
      const commentEnd = source.indexOf('*/', index + 2)
      if (commentEnd < 0) throw new Error('Unterminated catalog comment')
      index = commentEnd + 1
      continue
    }
    if (character in closingFor) {
      brackets.push(closingFor[character])
      continue
    }
    if (character === brackets[brackets.length - 1]) {
      brackets.pop()
      if (brackets.length === 0) return source.slice(start, index + 1).trim()
      continue
    }
    if (Object.values(closingFor).includes(character)) throw new Error('Mismatched catalog initializer brackets')
  }

  throw new Error('Unterminated catalog initializer')
}

export function readCatalogSource(root = repoRoot) {
  const path = join(root, SOURCE_PATH)
  const source = readFileSync(path, 'utf8')
  const permissionsStart = source.indexOf('export const UI_BUSINESS_PERMISSIONS')
  const consumersStart = source.indexOf('export const UI_BUSINESS_CONSUMERS')
  const operationsStart = source.indexOf('export const UI_BUSINESS_OPERATION_LABELS')
  if (permissionsStart < 0 || consumersStart < 0 || operationsStart < 0) throw new Error('Catalog declarations not found')
  const permissionEquals = source.indexOf('=', permissionsStart)
  const permissionBlock = extractBracketInitializer(source, permissionEquals)
  const consumerEquals = source.indexOf('=', consumersStart)
  const consumerBlock = extractBracketInitializer(source, consumerEquals)
  const operationEquals = source.indexOf('=', operationsStart)
  const operationBlock = extractBracketInitializer(source, operationEquals)
  const definitions = Function('return (' + permissionBlock + ')')()
  const consumers = Function('return (' + consumerBlock + ')')()
  const operationLabels = Function('return (' + operationBlock + ')')()
  return {
    version: 1,
    operations: operationLabels,
    permissions: definitions,
    consumers,
  }
}

export function readRegisteredPages(root = repoRoot) {
  const source = readFileSync(join(root, 'frontend/src/router/registry.ts'), 'utf8')
  const names = new Set()
  for (const match of source.matchAll(/\bname:\s*['\"]([^'\"]+)['\"]/g)) names.add(match[1])
  return names
}

export function validateUiBusinessPermissionCatalog(input, options = {}) {
  const pages = options.pages instanceof Set ? options.pages : new Set(options.pages ?? [])
  const errors = []
  const permissions = Array.isArray(input?.permissions) ? input.permissions : []
  const operationLabels = input?.operations ?? {}
  const seen = new Set()
  const consumers = options.consumers ?? input?.consumers ?? {}
  const consumerKeys = options.consumerKeys instanceof Set ? options.consumerKeys : (options.consumers !== undefined || input?.consumers !== undefined ? new Set(Object.values(consumers).flat(1)) : undefined)
  const consumed = new Set()
  const directoryTemplates = options.directoryTemplates ?? input?.directoryTemplates

  if (directoryTemplates !== undefined) {
    const templates = Array.isArray(directoryTemplates) ? directoryTemplates : [directoryTemplates]
    for (const template of templates) {
      const pageCode = template?.pageCode
      const valid = template !== null
        && typeof template === 'object'
        && template.nodeType === DIRECTORY_ENTRY_TEMPLATE.nodeType
        && typeof pageCode === 'string'
        && pageCode.length > 0
        && template.ownerPageCode === pageCode
        && pages.has(pageCode)
        && template.permissionKey === directoryEntryPermissionKey(pageCode)
        && template.operationKey === DIRECTORY_ENTRY_TEMPLATE.operationKey
        && template.label === DIRECTORY_ENTRY_TEMPLATE.label
      if (!valid) errors.push('INVALID_DIRECTORY_ENTRY_TEMPLATE ' + String(pageCode ?? template?.ownerPageCode ?? ''))
    }
  }

  Object.entries(consumers).forEach(([file, keys]) => {
    if (options.root === undefined && file.includes('/')) { /* repo root consumer paths are checked by caller */ }
    for (const key of keys ?? []) {
      consumerKeys?.add?.(key)
      consumed.add(key)
    }
    if (options.root !== undefined && !existsSync(join(options.root, file))) errors.push('MISSING_CONSUMER_FILE ' + file)
  })

  for (const permission of permissions) {
    if (!permission || typeof permission.key !== 'string' || permission.key.trim() === '') {
      errors.push('INVALID_PERMISSION_KEY ' + String(permission?.key))
      continue
    }
    if (seen.has(permission.key)) errors.push('DUPLICATE_PERMISSION_KEY ' + permission.key)
    seen.add(permission.key)
    if (!pages.has(permission.pageCode)) errors.push('UNKNOWN_PAGE ' + permission.pageCode)
    if (!['RESOURCE', 'TAB', 'SECTION'].includes(permission.kind)) errors.push('INVALID_KIND ' + permission.key)
    if (typeof permission.label !== 'string' || permission.label.trim() === '') errors.push('MISSING_LABEL ' + permission.key)
    if (typeof permission.responsibility !== 'string' || permission.responsibility.trim() === '') errors.push('MISSING_RESPONSIBILITY ' + permission.key)
    if (!Number.isInteger(permission.sortOrder)) errors.push('INVALID_SORT_ORDER ' + permission.key)
    if (!Array.isArray(permission.operations) || permission.operations.length === 0) {
      errors.push('EMPTY_OPERATIONS ' + permission.key)
      continue
    }
    const ops = new Set()
    for (const operationKey of permission.operations) {
      const operation = typeof operationKey === 'string' ? { key: operationKey } : operationKey
      if (!operation || typeof operation.key !== 'string') {
        errors.push('INVALID_OPERATION ' + permission.key)
        continue
      }
      if (ops.has(operation.key)) errors.push('DUPLICATE_OPERATION_KEY ' + permission.key + '.' + operation.key)
      ops.add(operation.key)
      if (!(operation.key in operationLabels)) errors.push('UNKNOWN_OPERATION ' + permission.key + '.' + operation.key)
      if (operation.label !== undefined && (typeof operation.label !== 'string' || operation.label.trim() === '')) errors.push('MISSING_OPERATION_LABEL ' + permission.key + '.' + operation.key)
    }
    if (consumerKeys !== undefined && !consumed.has(permission.key)) errors.push('PERMISSION_WITHOUT_CONSUMER ' + permission.key)
  }

  if (consumerKeys instanceof Set && options.consumerKeys instanceof Set) {
    for (const key of consumerKeys) if (!seen.has(key)) errors.push('CONSUMER_UNKNOWN_KEY ' + key)
  }

  if (options.generatedFiles) {
    for (const [path, contents] of Object.entries(options.generatedFiles)) {
      if (options.expectedGeneratedFiles === undefined || typeof contents !== 'string' || contents !== options.expectedGeneratedFiles[path]) errors.push('STALE_GENERATED_FILE ' + path)
    }
  }
  if (options.expectedSqlHash !== undefined && options.sqlHash !== options.expectedSqlHash) {
    errors.push('SQL_HASH_MISMATCH expected ' + options.expectedSqlHash + ' actual ' + String(options.sqlHash))
  }

  return { ok: errors.length === 0, errors: [...new Set(errors)] }
}

export function compileUiBusinessPermissionCatalog(input, options = {}) {
  const pages = options.pages instanceof Set ? options.pages : new Set(options.pages ?? [])
  for (const permission of input.permissions ?? []) {
    for (const operation of permission.operations ?? []) {
      const key = typeof operation === 'string' ? operation : operation?.key
      if (!(key in (input.operations ?? {}))) throw new Error('UNKNOWN_OPERATION ' + permission.key + '.' + key)
    }
  }
  const validation = validateUiBusinessPermissionCatalog(input, { pages, root: options.root, consumers: options.consumers !== undefined ? options.consumers : input?.consumers })
  if (Object.keys(input.operations ?? {}).length === 0 || (input.permissions ?? []).some((p) => (p.operations ?? []).length === 0)) {
    if (!validation.errors.some((error) => error.startsWith('EMPTY_OPERATIONS'))) throw new Error('EMPTY_OPERATIONS')
  }
  if (!validation.ok) throw new Error(validation.errors.join('\n'))

  const rows = []
  for (const permission of input.permissions) {
    for (const operation of permission.operations) {
      const key = typeof operation === 'string' ? operation : operation.key
      const operationLabel = typeof operation === 'string' ? operation : operation.label
      rows.push({
        permission_key: permission.key,
        operation_key: key,
        page_code: permission.pageCode,
        kind: permission.kind,
        label_zh: permission.label,
        operation_label_zh: operationLabel ?? key,
        responsibility_zh: permission.responsibility,
        sort_order: permission.sortOrder,
      })
    }
  }
  rows.sort((left, right) => left.page_code.localeCompare(right.page_code)
    || left.sort_order - right.sort_order
    || left.permission_key.localeCompare(right.permission_key)
    || left.operation_key.localeCompare(right.operation_key))

  const sourceHash = hash({ version: input.version, operations: input.operations, permissions: input.permissions })
  const databaseRows = rows.map(({ permission_key, operation_key, page_code, kind, label_zh, operation_label_zh, responsibility_zh, sort_order }) => ({
    permission_key, operation_key, page_code, kind, label_zh, operation_label_zh, responsibility_zh, sort_order,
  }))
  return { version: input.version ?? 1, sourceHash, rows, databaseRows }
}

function phpArray(value, indent) {
  const padding = ' '.repeat(indent)
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]'
    return '[\n' + value.map((item) => ' '.repeat(indent + 4) + phpArray(item, indent + 4) + ',').join('\n') + '\n' + padding + ']'
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
    if (entries.length === 0) return '[]'
    return '[\n' + entries.map(([key, item]) => ' '.repeat(indent + 4) + "'" + key.replaceAll("'", "\\'") + "' => " + phpArray(item, indent + 4)).join(',\n') + ',\n' + padding + ']'
  }
  if (typeof value === 'number') return String(value)
  return "'" + String(value).replaceAll("\\", "\\\\").replaceAll("'", "\\'") + "'"
}

export function renderArtifacts(compiled) {
  const tsRows = compiled.rows.map((row) => JSON.stringify(row)).join(',\n  ')
  const ts = '// generated by scripts/generate_ui_business_permission_manifest.mjs; do not edit\n'
    + 'export const UI_BUSINESS_PERMISSIONS_SOURCE_HASH = ' + JSON.stringify(compiled.sourceHash) + '\n'
    + 'export const UI_BUSINESS_PERMISSIONS_VERSION = ' + JSON.stringify(compiled.version) + '\n'
    + 'export type GeneratedUiBusinessPermissionRow = { permission_key: string; operation_key: string; page_code: string; kind: string; label_zh: string; operation_label_zh: string; responsibility_zh: string; sort_order: number }\n'
    + 'export const UI_BUSINESS_PERMISSIONS = [\n  ' + tsRows + '\n] as const satisfies readonly GeneratedUiBusinessPermissionRow[]\n'
  const phpRows = compiled.rows.map((row) => '        ' + phpArray(row, 8) + ',').join('\n')
  const php = '<?php\n\ndeclare(strict_types=1);\n\n// generated by scripts/generate_ui_business_permission_manifest.mjs; do not edit\nreturn [\n    \'source_hash\' => ' + JSON.stringify(compiled.sourceHash).replace(/"/g, "'") + ',\n    \'version\' => ' + compiled.version + ',\n    \'rows\' => [\n' + phpRows + '\n    ],\n];\n'
  const json = JSON.stringify({ version: compiled.version, source_hash: compiled.sourceHash, rows: compiled.databaseRows }, null, 2) + '\n'
  const sqlRows = compiled.databaseRows.map((row) => '(' + [row.permission_key, row.operation_key, row.page_code, row.kind, row.label_zh, row.operation_label_zh, row.responsibility_zh, String(row.sort_order)].map((value) => typeof value === 'number' ? value : "'" + String(value).replaceAll("'", "''") + "'").join(', ') + ')').join(',\n')
  const sql = '-- generated by scripts/generate_ui_business_permission_manifest.mjs; do not edit\n-- source_hash: ' + compiled.sourceHash + '\nINSERT INTO iam_ui_permissions (permission_key, operation_key, page_code, kind, label_zh, operation_label_zh, responsibility_zh, sort_order) VALUES\n' + sqlRows + ';\n'
  return { [GENERATED_TS]: ts, [GENERATED_PHP]: php, [GENERATED_JSON]: json, [GENERATED_SQL]: sql }
}

export function writeArtifacts(root = repoRoot) {
  const source = readCatalogSource(root)
  const pages = readRegisteredPages(root)
  const compiled = compileUiBusinessPermissionCatalog(source, { pages, root })
  const artifacts = renderArtifacts(compiled)
  for (const [path, contents] of Object.entries(artifacts)) {
    const absolute = join(root, path)
    mkdirSync(dirname(absolute), { recursive: true })
    writeFileSync(absolute, contents)
  }
  return { compiled, artifacts }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { compiled } = writeArtifacts()
  console.log('ui-permissions:generate OK rows=' + compiled.rows.length + ' source_hash=' + compiled.sourceHash)
}
