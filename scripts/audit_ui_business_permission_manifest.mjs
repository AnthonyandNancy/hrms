#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  GENERATED_JSON, GENERATED_PATHS, GENERATED_PHP, GENERATED_SQL, GENERATED_TS,
  compileUiBusinessPermissionCatalog, readCatalogSource, readRegisteredPages, renderArtifacts,
} from './generate_ui_business_permission_manifest.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function auditUiBusinessPermissions({ catalog, consumers = new Map(), consumerPages = new Map() } = {}) {
  const errors = []
  const rows = catalog?.rows ?? []
  const known = new Set(rows.map((row) => row.permission_key))
  const knownPairs = new Set(rows.map((row) => row.permission_key + '.' + row.operation_key))
  const consumed = new Set()
  for (const [file, entries] of consumers) {
    for (const entry of entries ?? []) {
      const key = typeof entry === 'string' ? entry : entry.permissionKey
      const operation = typeof entry === 'string' ? null : entry.operation
      consumed.add(key)
      if (!known.has(key)) {
        errors.push('UNKNOWN_CONSUMER_KEY ' + key + ' in ' + file)
        continue
      }
      if (operation !== null && !knownPairs.has(key + '.' + operation)) errors.push('UNKNOWN_CONSUMER_OPERATION ' + key + '.' + operation + ' in ' + file)
      const row = rows.find((candidate) => candidate.permission_key === key)
      const pageValue = consumerPages.get(file)
      const expectedPage = pageValue instanceof Map ? pageValue.get(key) : pageValue
      if (row && expectedPage !== undefined && row.page_code !== expectedPage) errors.push('PAGE_OWNERSHIP_MISMATCH ' + key + ' consumer=' + file + ' page=' + expectedPage + ' catalog=' + row.page_code)
    }
  }
  for (const key of known) if (!consumed.has(key)) errors.push('UNCONSUMED_PERMISSION ' + key)
  return { ok: errors.length === 0, errors }
}

/**
 * The consumer declaration and the component scan are two views of the same
 * truth: every real permission reference must be declared and every declared
 * reference must still exist in source. Both directions are required so a
 * forgotten multi-key consumer cannot hide behind a first-key-only check.
 */
export function auditUiBusinessConsumerDeclarations({ declared = {}, scanned = new Map() } = {}) {
  const errors = []
  const declaredFiles = new Set(Object.keys(declared))
  for (const [file, entries] of scanned) {
    const scannedKeys = new Set((entries ?? []).map((entry) => typeof entry === 'string' ? entry : entry.permissionKey))
    if (!declaredFiles.has(file)) {
      errors.push('UNDECLARED_CONSUMER_FILE ' + file)
      continue
    }
    const declaredKeys = new Set(declared[file] ?? [])
    for (const key of scannedKeys) {
      if (!declaredKeys.has(key)) errors.push('UNDECLARED_CONSUMER_KEY ' + key + ' in ' + file)
    }
  }
  for (const [file, keys] of Object.entries(declared)) {
    const scannedKeys = new Set((scanned.get(file) ?? []).map((entry) => typeof entry === 'string' ? entry : entry.permissionKey))
    for (const key of keys ?? []) {
      if (!scannedKeys.has(key)) errors.push('DECLARED_CONSUMER_NOT_SCANNED ' + key + ' in ' + file)
    }
  }
  return { ok: errors.length === 0, errors }
}

export function collectUiBusinessPermissionConsumers(root) {
  const consumers = new Map()
  const dirs = ['frontend/src/modules', 'frontend/src/components']
  const visit = (dir) => {
    for (const name of readdirSync(dir)) {
      const absolute = join(dir, name)
      if (statSync(absolute).isDirectory()) { visit(absolute); continue }
      if (!name.endsWith('.vue')) continue
      const source = readFileSync(absolute, 'utf8')
      const entries = []
      for (const match of source.matchAll(/ui-business-permission[\s\S]{0,200}?key=["']([^"']+)["']/g)) entries.push({ permissionKey: match[1], operation: null })
      for (const match of source.matchAll(/UiPermissionGate[^>]*?permission-key=["']([^"']+)["'][^>]*?operation=["']([^"']+)["']/g)) entries.push({ permissionKey: match[1], operation: match[2] })
      for (const match of source.matchAll(/uiCan\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]/g)) entries.push({ permissionKey: match[1], operation: match[2] })
      if (entries.length > 0) consumers.set(relative(root, absolute).split('\\').join('/'), entries)
    }
  }
  for (const dir of dirs) if (existsSync(join(root, dir))) visit(join(root, dir))
  return consumers
}

function main() {
  const source = readCatalogSource(repoRoot)
  const pages = readRegisteredPages(repoRoot)
  const compiled = compileUiBusinessPermissionCatalog(source, { pages, root: repoRoot })
  const artifacts = renderArtifacts(compiled)
  const errors = []
  for (const path of GENERATED_PATHS) {
    const absolute = join(repoRoot, path)
    if (!existsSync(absolute)) { errors.push('MISSING_GENERATED_FILE ' + path); continue }
    if (readFileSync(absolute, 'utf8') !== artifacts[path]) errors.push('STALE_GENERATED_FILE ' + path)
  }
  const sqlHash = existsSync(join(repoRoot, GENERATED_SQL)) ? createHash('sha256').update(readFileSync(join(repoRoot, GENERATED_SQL))).digest('hex') : ''
  const consumerMap = collectUiBusinessPermissionConsumers(repoRoot)
  const declaredConsumers = new Map(Object.entries(source.consumers ?? {}).map(([file, keys]) => [file, keys]))
  const audit = auditUiBusinessPermissions({
    catalog: compiled,
    consumers: consumerMap,
    consumerPages: new Map(Object.entries(source.consumers ?? {}).map(([file, keys]) => [
      file,
      new Map(keys.map((key) => [key, compiled.rows.find((row) => row.permission_key === key)?.page_code])),
    ])),
  })
  errors.push(...audit.errors)
  const declarationAudit = auditUiBusinessConsumerDeclarations({ declared: source.consumers ?? {}, scanned: consumerMap })
  errors.push(...declarationAudit.errors)
  for (const [file, keys] of declaredConsumers) {
    if (!existsSync(join(repoRoot, file))) errors.push('MISSING_CONSUMER_FILE ' + file)
    for (const key of keys) if (!compiled.rows.some((row) => row.permission_key === key)) errors.push('DECLARED_CONSUMER_UNKNOWN_KEY ' + key)
  }
  if (errors.length > 0) {
    console.error('ui-permissions:check FAIL')
    for (const error of errors) console.error('  - ' + error)
    process.exitCode = 1
    return
  }
  console.log('ui-permissions:check OK rows=' + compiled.rows.length + ' source_hash=' + compiled.sourceHash + ' sql_hash=' + sqlHash)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
