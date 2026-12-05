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
  const known = new Set((catalog?.rows ?? []).map((row) => row.permission_key))
  const consumed = new Set()
  for (const [file, keys] of consumers) {
    for (const key of keys ?? []) {
      consumed.add(key)
      if (!known.has(key)) errors.push('UNKNOWN_CONSUMER_KEY ' + key + ' in ' + file)
      const row = (catalog?.rows ?? []).find((candidate) => candidate.permission_key === key)
      const expectedPage = consumerPages.get(file)
      if (row && expectedPage !== undefined && row.page_code !== expectedPage) errors.push('PAGE_OWNERSHIP_MISMATCH ' + key + ' consumer=' + file + ' page=' + expectedPage + ' catalog=' + row.page_code)
    }
  }
  for (const key of known) if (!consumed.has(key)) errors.push('UNCONSUMED_PERMISSION ' + key)
  return { ok: errors.length === 0, errors }
}

function collectConsumers(root) {
  const consumers = new Map()
  const dirs = ['frontend/src/modules', 'frontend/src/components']
  const visit = (dir) => {
    for (const name of readdirSync(dir)) {
      const absolute = join(dir, name)
      if (statSync(absolute).isDirectory()) { visit(absolute); continue }
      if (!name.endsWith('.vue')) continue
      const source = readFileSync(absolute, 'utf8')
      const keys = new Set()
      for (const match of source.matchAll(/ui-business-permission[\s\S]{0,200}?key=["']([^"']+)["']/g)) keys.add(match[1])
      for (const match of source.matchAll(/uiCan\(\s*['"]([^'"]+)['"]/g)) keys.add(match[1])
      if (keys.size > 0) consumers.set(relative(root, absolute).split('\\').join('/'), [...keys])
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
  const consumerMap = collectConsumers(repoRoot)
  const declaredConsumers = new Map(Object.entries(source.consumers ?? {}).map(([file, keys]) => [file, keys]))
  const audit = auditUiBusinessPermissions({ catalog: compiled, consumers: new Map([...Object.entries(source.consumers ?? {}), ...consumerMap]), consumerPages: new Map(Object.entries(source.consumers ?? {}).map(([file, keys]) => [file, compiled.rows.find((row) => row.permission_key === keys[0])?.page_code])) })
  errors.push(...audit.errors)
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
