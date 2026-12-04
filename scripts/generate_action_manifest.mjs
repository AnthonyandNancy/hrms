#!/usr/bin/env node
/**
 * Single-source page action manifest generator.
 *
 * Inputs:
 *   - frontend/src/router/registry.ts (path/name/capability/requiredApis only)
 *   - backend/app/Modules/IAM/Authorization/CapabilityCatalog.php
 *   - docs/openapi/openapi.yaml
 *   - docs/generated/action-input.json
 *   - docs/audit/2026-11-26-v2-action-gaps.json (explicit, per-operation gaps)
 *
 * Outputs:
 *   - docs/generated/page-actions.json
 *   - frontend/src/generated/pageActions.ts
 *   - backend/app/Modules/IAM/Authorization/pageActions.generated.php
 *   - docs/generated/registered-resources.json
 *   - backend/app/Modules/IAM/Authorization/registeredResources.generated.php
 *   - docs/implementation/v27/resource-contract.json
 *   - docs/implementation/v27/action-disposition.csv
 */

import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import YAML from 'yaml'

export const WRITE_METHODS = Object.freeze(['POST', 'PUT', 'PATCH', 'DELETE'])
export const WRITE_METHOD_NAMES = Object.freeze(['post', 'put', 'patch', 'delete'])
export const ACTION_UI = Object.freeze(['primary', 'secondary', 'danger', 'hidden'])
export const ACTION_CONFIRM = Object.freeze(['none', 'danger', 'sod'])
export const CAPABILITY_PATTERN = /^[a-z][a-z0-9]*(\.[a-z0-9-]+)+$/
export const GAP_OWNER_PATTERN = /^Volume (?:2|3) Task [1-9][0-9]*$/
export const SERVICE_REFERENCE_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(?:\\[A-Za-z_][A-Za-z0-9_]*)*::[A-Za-z_][A-Za-z0-9_]*$/
export const ACTION_DISPOSITIONS = Object.freeze(['PAGE_ACTION', 'SERVICE_ACTION', 'INTERNAL_ACTION', 'DEPRECATED', 'NO_UI'])
export const ACTION_DISPOSITION_COLUMNS = Object.freeze([
  'page_code',
  'action_key',
  'api',
  'current_capability',
  'new_capability',
  'disposition',
  'owner',
  'reason',
])
export const PENDING_PAGE_GAPS = Object.freeze([])

/**
 * Frozen permission-workbench coverage contract. A writable page must expose
 * at least one action once it declares a write API; a read-only page must
 * expose neither. Pages without a registry entry are reported as explicit
 * skips with the owning task rather than failing while those tasks land.
 */
export const WORKBENCH_PAGES = Object.freeze({
  'system-users': Object.freeze({ mode: 'writable', owner: 'Volume 2 Task 6' }),
  'system-roles': Object.freeze({ mode: 'writable', owner: 'Volume 2 Task 7' }),
  'system-menus': Object.freeze({ mode: 'writable', owner: 'Volume 2 Task 8' }),
  'system-permissions': Object.freeze({ mode: 'writable', owner: 'Volume 2 Task 12' }),
  'system-data-scopes': Object.freeze({ mode: 'writable', owner: 'Volume 2 Task 8' }),
  'system-field-policies': Object.freeze({ mode: 'writable', owner: 'Volume 2 Task 8' }),
})

/** Pages whose actions must declare the backend services they invoke. */
export const SERVICE_MANDATORY_PAGES = Object.freeze([
  'system-menus',
  'system-data-scopes',
  'system-field-policies',
])

/**
 * The only public write exception is the documented backend allowlisted
 * login operation. It carries no capability and therefore no action.
 */
export const PUBLIC_WRITE_EXCEPTIONS = Object.freeze([
  Object.freeze({
    pageCode: 'login',
    api: 'POST /v1/auth/login',
    operationId: 'login',
    reason: '/v1/auth/login is in the documented backend public allowlist and has no x-capability.',
  }),
])

/**
 * Exact pre-auth write allowlist. security: [] alone is never sufficient to
 * exempt an arbitrary write from capability registration.
 */
export const PUBLIC_WRITE_APIS = Object.freeze([
  'POST /v1/auth/login',
  'POST /v1/auth/mfa/challenge',
])

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const isWriteApi = (api) => /^(POST|PUT|PATCH|DELETE) /.test(String(api))

export function splitApi(api) {
  const [method, ...pathParts] = String(api).trim().split(/\s+/)
  return { method: (method ?? '').toUpperCase(), path: pathParts.join(' ') }
}

function skipSpaceAndComments(source, start) {
  let index = start
  while (index < source.length) {
    if (/\s/.test(source[index])) {
      index += 1
      continue
    }
    if (source.startsWith('//', index)) {
      const newline = source.indexOf('\n', index + 2)
      index = newline === -1 ? source.length : newline + 1
      continue
    }
    if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2)
      if (end === -1) throw new Error('unterminated block comment')
      index = end + 2
      continue
    }
    break
  }
  return index
}

function readQuoted(source, start) {
  const quote = source[start]
  if (quote !== "'" && quote !== '"') {
    throw new Error(`expected quoted string at offset ${start}`)
  }
  let value = ''
  let index = start + 1
  while (index < source.length) {
    const char = source[index]
    if (char === '\\') {
      const next = source[index + 1]
      if (next === undefined) throw new Error('unterminated string escape')
      value += next === 'n' ? '\n' : next === 't' ? '\t' : next
      index += 2
      continue
    }
    if (char === quote) return { value, end: index + 1 }
    value += char
    index += 1
  }
  throw new Error('unterminated quoted string')
}

function findMatching(source, start) {
  const open = source[start]
  const close = open === '{' ? '}' : open === '[' ? ']' : open === '(' ? ')' : null
  if (close === null) throw new Error(`unsupported delimiter ${open}`)
  let depth = 0
  let index = start
  while (index < source.length) {
    const char = source[index]
    if (char === "'" || char === '"') {
      index = readQuoted(source, index).end
      continue
    }
    if (char === '`') {
      const end = source.indexOf('`', index + 1)
      if (end === -1) throw new Error('unterminated template string')
      index = end + 1
      continue
    }
    if (source.startsWith('//', index)) {
      const newline = source.indexOf('\n', index + 2)
      index = newline === -1 ? source.length : newline + 1
      continue
    }
    if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2)
      if (end === -1) throw new Error('unterminated block comment')
      index = end + 2
      continue
    }
    if (char === open) depth += 1
    if (char === close) {
      depth -= 1
      if (depth === 0) return index
    }
    index += 1
  }
  throw new Error(`unterminated ${open}${close} block`)
}

function fieldValueStart(source, field, from = 0) {
  const match = new RegExp(`(?:^|[\\s,{])${field}\\s*:`, 'm').exec(source.slice(from))
  if (match === null) return null
  return skipSpaceAndComments(source, from + match.index + match[0].length)
}

function readStringField(source, field, label) {
  const start = fieldValueStart(source, field)
  if (start === null) throw new Error(`${label}: missing ${field}`)
  try {
    return readQuoted(source, start).value
  } catch (error) {
    throw new Error(`${label}: cannot read ${field}: ${error.message}`)
  }
}

function readArraySource(source, field, label) {
  const start = fieldValueStart(source, field)
  if (start === null || source[start] !== '[') {
    throw new Error(`${label}: missing ${field} array`)
  }
  return {
    body: source.slice(start + 1, findMatching(source, start)),
    start,
  }
}

function parseStringArray(body, field, label) {
  const values = []
  let index = 0
  while (index < body.length) {
    index = skipSpaceAndComments(body, index)
    if (index >= body.length) break
    if (body[index] === ',') {
      index += 1
      continue
    }
    if (body[index] === "'" || body[index] === '"') {
      const quoted = readQuoted(body, index)
      values.push(quoted.value)
      index = quoted.end
      continue
    }
    throw new Error(`${label}: ${field} contains a non-string value`)
  }
  return values
}

function readOptionalStringField(source, field, label) {
  const start = fieldValueStart(source, field)
  if (start === null) return undefined
  try {
    return readQuoted(source, start).value
  } catch (error) {
    throw new Error(`${label}: cannot read ${field}: ${error.message}`)
  }
}

function readNumberField(source, field, label) {
  const start = fieldValueStart(source, field)
  if (start === null) throw new Error(`${label}: missing ${field}`)
  const match = /^-?(?:\d+(?:\.\d+)?)/.exec(source.slice(start))
  if (match === null) throw new Error(`${label}: cannot read numeric ${field}`)
  return Number(match[0])
}

function readMenuField(source, label) {
  const start = fieldValueStart(source, 'menu')
  if (start === null) throw new Error(`${label}: missing menu`)
  if (source.startsWith('null', start)) return null
  if (source[start] !== '{') throw new Error(`${label}: menu must be an object or null`)
  const end = findMatching(source, start)
  const menuSource = source.slice(start, end + 1)
  return {
    group: readStringField(menuSource, 'group', `${label} menu`),
    label: readStringField(menuSource, 'label', `${label} menu`),
    order: readNumberField(menuSource, 'order', `${label} menu`),
    icon: readStringField(menuSource, 'icon', `${label} menu`),
  }
}

function parseActionObjects(body, label) {
  const actions = []
  let index = 0
  while (index < body.length) {
    index = skipSpaceAndComments(body, index)
    if (index >= body.length) break
    if (body[index] === ',') {
      index += 1
      continue
    }
    if (body[index] !== '{') {
      throw new Error(`${label}: actions contains a non-object value`)
    }
    const end = findMatching(body, index)
    const source = body.slice(index, end + 1)
    const actionLabel = `${label} action ${actions.length + 1}`
    actions.push({
      key: readStringField(source, 'key', actionLabel),
      label: readStringField(source, 'label', actionLabel),
      capability: readStringField(source, 'capability', actionLabel),
      api: readStringField(source, 'api', actionLabel),
      ui: readStringField(source, 'ui', actionLabel),
      confirm: fieldValueStart(source, 'confirm') === null
        ? undefined
        : readStringField(source, 'confirm', actionLabel),
    })
    index = end + 1
  }
  return actions
}

/**
 * Parse PAGE_REGISTRY without trusting or consuming hand-written `actions:`
 * unless a legacy caller explicitly asks for transitional compatibility.
 */
export function parseRegistryPages(source, { includeActions = false } = {}) {
  const registryMatch = /export\s+const\s+PAGE_REGISTRY\s*(?::\s*[A-Za-z_$][A-Za-z0-9_$]*(?:<[^;=]+>)?\[\])?\s*=\s*\[/.exec(source)
  if (registryMatch === null) throw new Error('PAGE_REGISTRY array not found')
  const arrayStart = registryMatch.index + registryMatch[0].lastIndexOf('[')
  const arrayEnd = findMatching(source, arrayStart)
  const body = source.slice(arrayStart + 1, arrayEnd)
  const pages = []
  let index = 0

  while (index < body.length) {
    index = skipSpaceAndComments(body, index)
    if (index >= body.length) break
    if (body[index] === ',') {
      index += 1
      continue
    }
    if (body[index] !== '{') {
      throw new Error(`PAGE_REGISTRY contains a non-object value at offset ${arrayStart + index + 1}`)
    }
    const end = findMatching(body, index)
    const entry = body.slice(index, end + 1)
    const name = readStringField(entry, 'name', 'registry page')
    const label = `page ${name}`
    const requiredApisSource = readArraySource(entry, 'requiredApis', label)
    const requiredApis = parseStringArray(requiredApisSource.body, 'requiredApis', label)
    const page = {
      path: readStringField(entry, 'path', label),
      name,
      componentKey: readStringField(entry, 'componentKey', label),
      kind: readStringField(entry, 'kind', label),
      capability: readStringField(entry, 'capability', label),
      menu: readMenuField(entry, label),
      requiredApis,
    }
    const explicitRequiredRead = readOptionalStringField(entry, 'requiredRead', label)
    page.requiredRead = explicitRequiredRead ?? page.capability
    page.title = readOptionalStringField(entry, 'title', label) ?? page.menu?.label ?? page.name
    const detailOf = readOptionalStringField(entry, 'detailOf', label)
    if (detailOf !== undefined) page.detailOf = detailOf
    if (includeActions) {
      try {
        const actionSource = readArraySource(entry, 'actions', label)
        page.actions = parseActionObjects(actionSource.body, label)
        page.hasActionsArray = true
      } catch (error) {
        if (!/missing actions array/.test(error.message)) throw error
        page.actions = []
        page.hasActionsArray = false
      }
    }
    pages.push(page)
    index = end + 1
  }

  if (pages.length === 0) throw new Error('no registry pages found')
  return pages
}

function splitTopLevel(source, delimiter) {
  const parts = []
  let depth = 0
  let start = 0
  let index = 0
  while (index < source.length) {
    const char = source[index]
    if (char === "'" || char === '"') {
      index = readQuoted(source, index).end
      continue
    }
    if (char === '[' || char === '(' || char === '{') depth += 1
    if (char === ']' || char === ')' || char === '}') depth -= 1
    if (char === delimiter && depth === 0) {
      parts.push(source.slice(start, index).trim())
      start = index + 1
    }
    index += 1
  }
  parts.push(source.slice(start).trim())
  return parts
}

/**
 * Parse CapabilityDefinition constructor calls into the catalog projection
 * needed by the manifest: code, anchorTypes and fieldProfileMax.
 */
export function parseCapabilityCatalog(source) {
  const entries = []
  let index = 0
  while (true) {
    const start = source.indexOf('new CapabilityDefinition', index)
    if (start === -1) break
    const open = source.indexOf('(', start)
    if (open === -1) throw new Error('CapabilityDefinition call has no argument list')
    const close = findMatching(source, open)
    const args = splitTopLevel(source.slice(open + 1, close), ',')
    if (args.length < 5) throw new Error('CapabilityDefinition call has too few arguments')
    let code
    let resource
    try {
      code = readQuoted(args[0], 0).value
      resource = readQuoted(args[1], 0).value
    } catch (error) {
      throw new Error(`cannot read CapabilityDefinition code or resource: ${error.message}`)
    }
    const actions = [...args[2].matchAll(/'([^']+)'/g)].map((match) => match[1])
    const anchorTypes = [...args[3].matchAll(/AnchorType::([A-Z0-9_]+)/g)].map((match) => match[1])
    const profileMatch = /FieldProfile::([A-Z0-9_]+)/.exec(args[4])
    const fieldProfileMax = profileMatch?.[1]
      ?? (/^['"]([^'"]+)['"]$/.exec(args[4])?.[1] ?? undefined)
    const risk = /^['"]([^'"]+)['"]$/.exec(args[5].trim())?.[1] ?? undefined
    const sodGroup = args[6].trim() === 'null'
      ? null
      : (/^['"]([^'"]+)['"]$/.exec(args[6].trim())?.[1] ?? undefined)
    const description = /^['"]([^'"]+)['"]$/.exec(args[7].trim())?.[1] ?? undefined
    entries.push({ code, resource, actions, anchorTypes, fieldProfileMax, risk, sodGroup, description, active: true })
    index = close + 1
  }

  if (entries.length === 0) throw new Error('no CapabilityDefinition codes found')
  return entries
}

export function parseCapabilityCodes(source) {
  return new Set(parseCapabilityCatalog(source).map((entry) => entry.code))
}

function phpFilesUnder(directory) {
  const files = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = resolve(directory, entry.name)
    if (entry.isDirectory()) files.push(...phpFilesUnder(absolute))
    else if (entry.isFile() && entry.name.endsWith('.php')) files.push(absolute)
  }
  return files.sort()
}

/**
 * Parse backend PHP classes into short-name and fully-qualified-name service
 * maps. An action may declare `services: ['RolePageService::save']`; the
 * generator rejects references that do not resolve to a real public method.
 * Short names must be unambiguous, so a duplicate service class name can
 * never silently validate the wrong class.
 */
export function buildServiceIndex(root = resolve(repoRoot, 'backend/app')) {
  let directory
  try {
    directory = statSync(root).isDirectory() ? root : null
  } catch {
    throw new Error(`backend/app directory not found at ${root}`)
  }
  if (directory === null) throw new Error(`backend/app is not a directory: ${root}`)

  const entries = []
  for (const file of phpFilesUnder(directory)) {
    const source = readFileSync(file, 'utf8')
    const namespace = /^namespace\s+([A-Za-z0-9_\\]+)\s*;/m.exec(source)?.[1]
    const classMatch = /^[ \t]*(?:final\s+|abstract\s+|readonly\s+)*class\s+([A-Za-z_][A-Za-z0-9_]*)/m.exec(source)
    const interfaceMatch = /^[ \t]*(?:abstract\s+)*interface\s+([A-Za-z_][A-Za-z0-9_]*)/m.exec(source)
    const match = classMatch ?? interfaceMatch
    if (match === null) continue
    const shortName = match[1]
    const methods = new Set()
    for (const methodMatch of source.matchAll(/^[ \t]*public\s+(?:static\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/gm)) {
      methods.add(methodMatch[1])
    }
    entries.push({
      shortName,
      fullyQualified: namespace === undefined ? shortName : `${namespace}\\${shortName}`,
      file,
      methods,
    })
  }

  const shortNameCounts = new Map()
  for (const entry of entries) {
    shortNameCounts.set(entry.shortName, (shortNameCounts.get(entry.shortName) ?? 0) + 1)
  }

  const index = new Map()
  for (const entry of entries) {
    const value = Object.freeze({ file: entry.file, methods: entry.methods })
    index.set(entry.fullyQualified, value)
    if (shortNameCounts.get(entry.shortName) === 1) index.set(entry.shortName, value)
    else index.set(entry.shortName, Object.freeze({ ambiguous: true, methods: new Set(), file: entry.file }))
  }
  return index
}

function assertServiceReferences(services, serviceIndex, label) {
  if (services === undefined) return
  if (!Array.isArray(services) || services.length === 0) {
    throw new Error(`${label}: services must be a non-empty array when present`)
  }
  const seen = new Set()
  for (const reference of services) {
    if (typeof reference !== 'string' || !SERVICE_REFERENCE_PATTERN.test(reference)) {
      throw new Error(`${label}: invalid service reference ${String(reference)}; expected Class::method`)
    }
    if (seen.has(reference)) throw new Error(`${label}: duplicate service reference ${reference}`)
    seen.add(reference)
    const [className, method] = reference.split('::')
    const entry = serviceIndex?.get(className)
    if (entry === undefined) throw new Error(`${label}: unknown service class ${className}`)
    if (entry.ambiguous === true) throw new Error(`${label}: ambiguous service class ${className}; use a fully-qualified name`)
    if (!entry.methods.has(method)) throw new Error(`${label}: ${className} has no method ${method}`)
  }
}

export function parseOpenApi(source) {
  let document
  try {
    document = YAML.parse(source)
  } catch (error) {
    throw new Error(`OpenAPI YAML is invalid: ${error.message}`)
  }
  if (document === null || typeof document !== 'object' || document.paths === null || typeof document.paths !== 'object') {
    throw new Error('OpenAPI document has no paths object')
  }
  return document
}

export function operationFor(openapi, method, path) {
  const item = openapi?.paths?.[path]
  if (item === null || typeof item !== 'object') return undefined
  return item[method.toLowerCase()]
}

function actionLabel(api, openapi) {
  const { method, path } = splitApi(api)
  return operationFor(openapi, method, path)?.['x-action-label']
}

/**
 * Build the deterministic action manifest. The `gaps` list is optional in the
 * pure API for fixture use; the CLI always supplies it, so any capability-
 * guarded write outside the explicit gap list must carry x-action-label.
 */
export function buildActionManifest({ pages, catalog, openapi, actions, gaps = [], serviceIndex }) {
  if (!Array.isArray(pages)) throw new Error('pages must be an array')
  if (!Array.isArray(catalog)) throw new Error('catalog must be an array')
  if (!Array.isArray(actions)) throw new Error('actions must be an array')
  if (!Array.isArray(gaps)) throw new Error('gaps must be an array')
  if (serviceIndex !== undefined && !(serviceIndex instanceof Map)) throw new Error('serviceIndex must be a Map')

  const pageNames = new Set(pages.map((page) => page.name))
  const capabilities = new Map(catalog.map((entry) => [entry.code, entry]))
  const gapApis = new Set(gaps.map((gap) => gap.api))
  const result = { version: 1, pages: {} }
  const keys = new Set()
  const pageApis = new Set()

  for (const action of actions) {
    if (typeof action.pageCode !== 'string' || action.pageCode.trim() === '') {
      throw new Error('action pageCode is required')
    }
    if (action.disposition !== undefined && action.disposition !== 'PAGE_ACTION') {
      throw new Error(`action ${action.key}: ${action.disposition} must not appear in the page action matrix`)
    }
    if (!pageNames.has(action.pageCode)) throw new Error(`unknown page ${action.pageCode}`)
    if (!keys.has(action.key)) keys.add(action.key)
    else throw new Error(`duplicate action key ${action.key}`)

    const capability = capabilities.get(action.capability)
    if (capability === undefined) throw new Error(`unknown capability ${action.capability}`)
    if (typeof capability.fieldProfileMax !== 'string' || !Array.isArray(capability.anchorTypes)) {
      throw new Error(`capability ${action.capability} is missing anchorTypes or fieldProfileMax`)
    }

    if (!isWriteApi(action.api)) throw new Error(`action ${action.key} must use a write API`)
    const pageApi = JSON.stringify([action.pageCode, action.api])
    if (pageApis.has(pageApi)) {
      throw new Error(`duplicate action API ${action.api} on page ${action.pageCode}`)
    }

    const { method, path } = splitApi(action.api)
    const operation = operationFor(openapi, method, path)
    if (operation === undefined) throw new Error(`missing OpenAPI operation ${action.api}`)
    if (operation['x-capability'] !== action.capability) {
      throw new Error(
        `capability mismatch for ${action.key}: ${String(operation['x-capability'])} != ${action.capability}`,
      )
    }
    if (typeof operation['x-action-label'] !== 'string' || operation['x-action-label'].trim() === '') {
      throw new Error(`missing x-action-label for ${action.api}`)
    }
    if (serviceIndex !== undefined) assertServiceReferences(action.services, serviceIndex, action.key)

    pageApis.add(pageApi)
    result.pages[action.pageCode] ??= []
    const projected = {
      ...action,
      anchorTypes: [...capability.anchorTypes],
      fieldProfileMax: capability.fieldProfileMax,
    }
    if (action.services === undefined) delete projected.services
    else projected.services = [...action.services]
    result.pages[action.pageCode].push(projected)
  }

  // A capability-guarded write outside the explicit gap list is a live page
  // action and must carry its OpenAPI label. Gap exemptions are per-operation.
  for (const [path, operations] of Object.entries(openapi.paths ?? {})) {
    for (const method of WRITE_METHOD_NAMES) {
      const operation = operations?.[method]
      if (operation === undefined || operation['x-capability'] === undefined) continue
      const api = `${method.toUpperCase()} ${path}`
      if (gapApis.has(api)) continue
      if (typeof operation['x-action-label'] !== 'string' || operation['x-action-label'].trim() === '') {
        throw new Error(`missing x-action-label for ${api}`)
      }
    }
  }

  const sortedPages = {}
  for (const pageCode of Object.keys(result.pages).sort()) {
    sortedPages[pageCode] = [...result.pages[pageCode]].sort((left, right) => left.key.localeCompare(right.key))
  }
  result.pages = sortedPages
  return result
}

/**
 * Validate registry -> manifest, manifest -> OpenAPI/registry, and
 * OpenAPI -> manifest with exact, explicit gap matching.
 */
export function validateActionManifest({
  pages,
  manifest,
  openapi,
  gaps = [],
  requireGapReason = false,
  requireLabels = false,
  publicWriteExceptions = [],
  serviceIndex,
}) {
  const errors = []
  const pageByName = new Map(pages.map((page) => [page.name, page]))
  const manifestPages = manifest?.pages ?? {}
  const perPageCounts = new Map()
  const coveredApis = new Set()
  const exceptionsByPage = new Map(publicWriteExceptions.map((exception) => [exception.pageCode, exception]))
  const publicWriteExceptionsUsed = []

  if (manifest?.version !== 1) errors.push('manifest version must be 1')
  if (serviceIndex !== undefined && !(serviceIndex instanceof Map)) errors.push('serviceIndex must be a Map')

  // Registry -> manifest: every declared write API must have an action, except
  // the exact, explicitly documented public write exception.
  for (const page of pages) {
    const declared = new Set((manifestPages[page.name] ?? []).map((action) => action.api))
    const exception = exceptionsByPage.get(page.name)
    for (const api of page.requiredApis.filter(isWriteApi)) {
      if (exception?.api === api) continue
      if (!declared.has(api)) errors.push(`${page.name}: write API ${api} has no action`)
    }
  }

  // Manifest -> registry and OpenAPI: every action must be real in both.
  const actionKeys = new Set()
  for (const [pageCode, actions] of Object.entries(manifestPages)) {
    if (!Array.isArray(actions)) {
      errors.push(`${pageCode}: manifest actions must be an array`)
      continue
    }
    const page = pageByName.get(pageCode)
    if (page === undefined) {
      errors.push(`${pageCode}: action page does not exist in the registry`)
      continue
    }
    for (const action of actions) {
      if (typeof action.key !== 'string' || action.key.trim() === '') {
        errors.push(`${pageCode}: action is missing key`)
        continue
      }
      if (actionKeys.has(action.key)) errors.push(`${action.key}: duplicate action key`)
      actionKeys.add(action.key)
      if (!isWriteApi(action.api)) errors.push(`${pageCode}/${action.key}: action API must be a write`)
      coveredApis.add(action.api)
      const pageApi = JSON.stringify([pageCode, action.api])
      perPageCounts.set(pageApi, (perPageCounts.get(pageApi) ?? 0) + 1)

      const { method, path } = splitApi(action.api)
      const operation = operationFor(openapi, method, path)
      if (operation === undefined) errors.push(`${pageCode}/${action.key}: missing API ${action.api}`)
      else {
        if (operation['x-capability'] !== action.capability) {
          errors.push(`${pageCode}/${action.key}: capability mismatch with OpenAPI`)
        }
        if (requireLabels && (typeof operation['x-action-label'] !== 'string' || operation['x-action-label'].trim() === '')) {
          errors.push(`${pageCode}/${action.key}: missing x-action-label for ${action.api}`)
        }
      }
      if (!page.requiredApis.includes(action.api)) {
        errors.push(`${pageCode}/${action.key}: API ${action.api} is not in requiredApis`)
      }
      if (serviceIndex !== undefined) {
        if (action.services === undefined) {
          if (SERVICE_MANDATORY_PAGES.includes(pageCode)) {
            errors.push(`${pageCode}/${action.key}: must declare at least one backend service`)
          }
        } else {
          try {
            assertServiceReferences(action.services, serviceIndex, `${pageCode}/${action.key}`)
          } catch (error) {
            errors.push(error.message)
          }
        }
      }
    }
  }

  for (const [pageApi, count] of perPageCounts) {
    if (count === 1) continue
    const [pageCode, api] = JSON.parse(pageApi)
    errors.push(`${api} has ${count} actions on ${pageCode}; exactly one per page is required`)
  }

  // OpenAPI -> manifest: every capability-guarded write operation must have
  // exactly one action unless it is named in the explicit gap list.
  const covered = coveredApis
  const gapByApi = new Map()
  const duplicateGaps = new Set()
  for (const gap of gaps) {
    if (gapByApi.has(gap.api)) duplicateGaps.add(gap.api)
    gapByApi.set(gap.api, gap)
  }
  for (const api of duplicateGaps) errors.push(`gap ${api} is duplicated`)

  const pageApiOwners = new Map()
  for (const page of pages) {
    for (const api of page.requiredApis) {
      if (!pageApiOwners.has(api)) pageApiOwners.set(api, [])
      pageApiOwners.get(api).push(page.name)
    }
  }

  for (const [path, operations] of Object.entries(openapi.paths ?? {})) {
    for (const method of WRITE_METHOD_NAMES) {
      const operation = operations?.[method]
      if (operation === undefined || operation['x-capability'] === undefined) continue
      const api = `${method.toUpperCase()} ${path}`
      if (covered.has(api)) continue
      const gap = gapByApi.get(api)
      if (
        gap === undefined
        || typeof gap.owner !== 'string'
        || !GAP_OWNER_PATTERN.test(gap.owner)
        || (requireGapReason && (typeof gap.reason !== 'string' || gap.reason.trim() === ''))
      ) {
        errors.push(`OpenAPI write ${api} has no action`)
      }
    }
  }

  for (const gap of gaps) {
    if (!/^(POST|PUT|PATCH|DELETE) \//.test(String(gap.api))) errors.push(`gap has invalid api: ${gap.api}`)
    const { method, path } = splitApi(gap.api)
    const operation = operationFor(openapi, method, path)
    if (operation === undefined) {
      errors.push(`gap ${gap.api} does not match an OpenAPI operation`)
    } else if (operation['x-capability'] === undefined) {
      errors.push(`gap ${gap.api} does not match a capability-guarded OpenAPI write`)
    }
    if (typeof gap.owner !== 'string' || !GAP_OWNER_PATTERN.test(gap.owner)) {
      errors.push(`gap ${gap.api} has invalid owner: ${String(gap.owner)}`)
    }
    if (gap.reason !== undefined && (typeof gap.reason !== 'string' || gap.reason.trim() === '')) {
      errors.push(`gap ${gap.api} has empty reason`)
    }
    if (requireGapReason && (typeof gap.reason !== 'string' || gap.reason.trim() === '')) {
      errors.push(`gap ${gap.api} is missing reason`)
    }
    if (covered.has(gap.api)) errors.push(`gap ${gap.api} is already covered by an action; remove the gap`)
    const owners = pageApiOwners.get(gap.api)
    if (owners !== undefined && !covered.has(gap.api)) {
      errors.push(`gap ${gap.api} is declared by page ${owners.join(', ')}; it must have an action`)
    }
  }

  for (const exception of publicWriteExceptions) {
    const page = pageByName.get(exception.pageCode)
    if (page === undefined) {
      errors.push(`public write exception references unknown page ${exception.pageCode}`)
      continue
    }
    if (!page.requiredApis.includes(exception.api)) {
      errors.push(`public write exception ${exception.api} is not in ${exception.pageCode} requiredApis`)
      continue
    }
    const { method, path } = splitApi(exception.api)
    const operation = operationFor(openapi, method, path)
    if (operation === undefined) {
      errors.push(`public write exception ${exception.api} is not documented in OpenAPI`)
      continue
    }
    if (operation.operationId !== exception.operationId) {
      errors.push(`public write exception operationId ${String(operation.operationId)} != ${exception.operationId}`)
      continue
    }
    if (!Array.isArray(operation.security) || operation.security.length > 0) {
      errors.push(`public write exception ${exception.api} must explicitly declare security: []`)
      continue
    }
    publicWriteExceptionsUsed.push(`${exception.pageCode}: ${exception.api}`)
  }

  return { ok: errors.length === 0, errors, publicWriteExceptionsUsed }
}

/**
 * Validate the separately tracked page capability gaps. A gap entry is only
 * legitimate when:
 *   - its capability exists in CapabilityCatalog;
 *   - every listed page exists in the registry and actually declares the
 *     capability in PermissionResourceCatalog (`page.actions`);
 *   - no OpenAPI operation carries the exact x-capability yet (otherwise the
 *     gap is stale and the capability must become a real page action);
 *   - it has a one-line reason and an explicit Volume 2/3 owner.
 * This section never exempts a capability-guarded write; it tracks missing
 * read/export/admin contracts only.
 */
export function validateCapabilityGaps({
  capabilityGaps = [],
  pages,
  catalog,
  openapi,
  permissionPages,
  requireReason = true,
}) {
  const errors = []
  if (!Array.isArray(capabilityGaps)) return { ok: false, errors: ['capabilityGaps must be an array'], retained: [], resolved: [] }
  if (!Array.isArray(pages)) errors.push('pages must be an array')
  if (!Array.isArray(catalog)) errors.push('catalog must be an array')

  const catalogCodes = new Set(catalog.map((entry) => (typeof entry === 'string' ? entry : entry.code)))
  const pageNames = new Set((pages ?? []).map((page) => page.name))
  const permissionByName = new Map((permissionPages ?? []).map((page) => [page.page_code, page]))
  const opByCapability = new Map()
  for (const [path, operations] of Object.entries(openapi?.paths ?? {})) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      const operation = operations?.[method]
      const capability = operation?.['x-capability']
      if (typeof capability !== 'string') continue
      opByCapability.set(capability, [...(opByCapability.get(capability) ?? []), `${method.toUpperCase()} ${path}`])
    }
  }

  const seen = new Set()
  const retained = []
  const resolved = []
  for (const gap of capabilityGaps) {
    const capability = gap?.capability
    const label = typeof capability === 'string' && capability !== '' ? capability : '(missing capability)'
    if (typeof capability !== 'string' || !CAPABILITY_PATTERN.test(capability)) {
      errors.push(`gap ${label} has an invalid capability`)
      continue
    }
    if (seen.has(capability)) errors.push(`duplicate capability gap ${capability}`)
    seen.add(capability)
    if (!catalogCodes.has(capability)) errors.push(`gap ${capability} is not in CapabilityCatalog`)
    if (typeof gap.owner !== 'string' || !GAP_OWNER_PATTERN.test(gap.owner)) {
      errors.push(`gap ${capability} has invalid owner: ${String(gap.owner)}`)
    }
    if (requireReason && (typeof gap.reason !== 'string' || gap.reason.trim() === '' || /[\r\n]/.test(gap.reason))) {
      errors.push(`gap ${capability} must have a one-line reason`)
    }
    if (!Array.isArray(gap.pages) || gap.pages.length === 0) {
      errors.push(`gap ${capability} must list at least one page`)
      continue
    }
    for (const pageName of gap.pages) {
      if (!pageNames.has(pageName)) errors.push(`gap ${capability} references unknown page ${pageName}`)
      if (permissionPages !== undefined) {
        const permissionPage = permissionByName.get(pageName)
        if (permissionPage !== undefined && !(permissionPage.actions ?? []).includes(capability)) {
          errors.push(`gap ${capability} is not declared by page ${pageName} in PermissionResourceCatalog`)
        }
      }
    }
    const operations = opByCapability.get(capability)
    if (operations !== undefined && operations.length > 0) {
      errors.push(`stale capability gap ${capability}: OpenAPI already carries it on ${operations.join(', ')}; add the page action and remove the gap`)
      continue
    }
    retained.push(gap)
  }

  return { ok: errors.length === 0, errors, retained, resolved }
}

/**
 * Enforce the frozen permission-workbench shape. Writable pages need at least
 * one action and at least one write API; the read-only permission catalogue
 * must have neither. Pages not yet present in the registry are explicit skips
 * owned by the landing task, so this tightens automatically once they land.
 */
export function validateWorkbenchCoverage({ pages, manifest, serviceIndex }) {
  const errors = []
  const manifestPages = manifest?.pages ?? {}
  const pageByName = new Map((pages ?? []).map((page) => [page.name, page]))
  const skipped = []
  let writableChecked = 0
  let readOnlyChecked = 0

  for (const [pageCode, spec] of Object.entries(WORKBENCH_PAGES)) {
    const page = pageByName.get(pageCode)
    if (page === undefined) {
      skipped.push({
        pageCode,
        owner: spec.owner,
        reason: 'page is not yet present in PAGE_REGISTRY; the owning task has not landed it',
      })
      continue
    }
    const actions = manifestPages[pageCode] ?? []
    if (!Array.isArray(actions)) {
      errors.push(`${pageCode}: manifest actions must be an array`)
      continue
    }
    const writeApis = (page.requiredApis ?? []).filter(isWriteApi)

    if (spec.mode === 'read-only') {
      readOnlyChecked += 1
      if (actions.length !== 0) errors.push(`${pageCode} is read-only but declares ${actions.length} action(s)`)
      if (writeApis.length !== 0) errors.push(`${pageCode} is read-only but declares write API ${writeApis.join(', ')}`)
      continue
    }

    if (writeApis.length === 0) {
      skipped.push({
        pageCode,
        owner: spec.owner,
        reason: 'writable page has no declared write API yet; the owning task has not landed its governance write declaration',
      })
      continue
    }
    writableChecked += 1
    if (actions.length === 0) {
      errors.push(`${pageCode} is writable but has no action`)
      continue
    }
    const actionApis = new Set(actions.map((action) => action.api))
    for (const writeApi of writeApis) {
      if (!actionApis.has(writeApi)) errors.push(`${pageCode} is writable but write API ${writeApi} has no action`)
    }
    if (SERVICE_MANDATORY_PAGES.includes(pageCode) && serviceIndex !== undefined) {
      for (const action of actions) {
        if (action.services === undefined) {
          errors.push(`${pageCode}/${action.key}: must declare at least one backend service`)
          continue
        }
        try {
          assertServiceReferences(action.services, serviceIndex, `${pageCode}/${action.key}`)
        } catch (error) {
          errors.push(error.message)
        }
      }
    }
  }

  return { ok: errors.length === 0, errors, skipped, writableChecked, readOnlyChecked }
}

export function normaliseCapabilityList(value) {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) {
    return value.flatMap((entry) => String(entry).split(','))
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '')
  }
  return String(value).split(',').map((entry) => entry.trim()).filter((entry) => entry !== '')
}

function writeOperationEntries(openapi) {
  const entries = []
  for (const [path, item] of Object.entries(openapi?.paths ?? {})) {
    if (item === null || typeof item !== 'object') continue
    for (const method of WRITE_METHOD_NAMES) {
      const operation = item[method]
      if (operation === undefined || operation === null || typeof operation !== 'object') continue
      entries.push({
        api: `${method.toUpperCase()} ${path}`,
        method: method.toUpperCase(),
        path,
        operation,
        capabilities: normaliseCapabilityList(operation['x-capability']),
      })
    }
  }
  return entries
}

const HTTP_METHOD_NAMES = Object.freeze(['get', 'post', 'put', 'patch', 'delete'])

function httpOperationEntries(openapi) {
  const entries = []
  for (const [path, item] of Object.entries(openapi?.paths ?? {})) {
    if (item === null || typeof item !== 'object') continue
    for (const method of HTTP_METHOD_NAMES) {
      const operation = item[method]
      if (operation === undefined || operation === null || typeof operation !== 'object') continue
      entries.push({
        api: `${method.toUpperCase()} ${path}`,
        method: method.toUpperCase(),
        path,
        operation,
        capabilities: normaliseCapabilityList(operation['x-capability']),
      })
    }
  }
  return entries
}

export function buildApiCapabilities(openapi) {
  const apiCapabilities = []

  for (const entry of httpOperationEntries(openapi)) {
    if (entry.capabilities.length === 0) continue
    apiCapabilities.push({
      api: entry.api,
      capability_codes: entry.capabilities,
    })
  }

  apiCapabilities.sort((left, right) => left.api.localeCompare(right.api))
  return apiCapabilities
}

export function buildServiceApis(openapi, pages, apiCapabilities = buildApiCapabilities(openapi)) {
  const pageApis = new Set()
  for (const page of pages) {
    for (const api of page.requiredApis ?? []) pageApis.add(String(api))
  }

  return apiCapabilities
    .filter((entry) => !pageApis.has(entry.api))
    .map((entry) => ({ api: entry.api, capability_codes: [...entry.capability_codes] }))
}

const MODULE_OWNER_BY_CAPABILITY_PREFIX = Object.freeze({
  iam: 'IAM module owner',
  org: 'Organization module owner',
  people: 'People module owner',
  lifecycle: 'People module owner',
  workflow: 'Workflow module owner',
  time: 'Time module owner',
  payroll: 'Payroll module owner',
  benefit: 'Benefits module owner',
  performance: 'Talent module owner',
  training: 'Talent module owner',
  recruitment: 'Talent module owner',
  talent: 'Talent module owner',
  engagement: 'Engagement module owner',
  notification: 'Engagement module owner',
  reporting: 'Reporting module owner',
  system: 'Platform module owner',
  platform: 'Platform module owner',
})

export function moduleOwnerForCapability(capability) {
  const prefix = String(capability).split('.', 1)[0]
  return MODULE_OWNER_BY_CAPABILITY_PREFIX[prefix] ?? 'Platform contract owner'
}

export function menuKeyForGroup(group) {
  return `menu-group-${createHash('sha256').update(String(group)).digest('hex').slice(0, 16)}`
}

export function registeredResourcesDigest(pages, serviceActions, menus = {}, serviceApis = [], apiCapabilities = []) {
  return createHash('sha256')
    .update(JSON.stringify({ pages, menus, api_capabilities: apiCapabilities, service_apis: serviceApis, service_actions: serviceActions }))
    .digest('hex')
}

/**
 * Compile the code-owned page/action/API contract into the canonical runtime
 * resource shape. Page actions come only from action-input; every
 * capability-guarded write that has no page action is registered as a service
 * action so no executable operation is silently absent from the contract.
 */
export function buildRegisteredResources({ pages, catalog, openapi, actions, dispositions = [] }) {
  if (!Array.isArray(pages)) throw new Error('pages must be an array')
  if (!Array.isArray(catalog)) throw new Error('catalog must be an array')
  if (openapi === null || typeof openapi !== 'object') throw new Error('openapi must be an object')
  if (!Array.isArray(actions)) throw new Error('actions must be an array')
  if (!Array.isArray(dispositions)) throw new Error('dispositions must be an array')

  const pageByName = new Map(pages.map((page) => [page.name, page]))
  const capabilityByCode = new Map(catalog.map((entry) => [entry.code, entry]))
  const actionsByPage = new Map()
  const actionByApi = new Map()
  const pageApis = new Set()

  for (const action of actions) {
    if (action?.pageCode === undefined) continue
    const key = String(action.key ?? '')
    const pageCode = String(action.pageCode)
    const page = pageByName.get(pageCode)
    if (page === undefined) {
      throw new Error(`orphan action ${key || '(missing key)'}: unknown page ${pageCode}`)
    }
    if (action.disposition !== undefined && action.disposition !== 'PAGE_ACTION') {
      throw new Error(`${pageCode}/${key}: ${action.disposition} must not appear in the page action matrix`)
    }
    if (key.trim() === '') throw new Error(`${pageCode}: action key is required`)
    if (!capabilityByCode.has(action.capability)) {
      throw new Error(`${pageCode}/${key}: unknown capability ${String(action.capability)}`)
    }
    const { method, path } = splitApi(action.api)
    if (!WRITE_METHODS.includes(method)) {
      throw new Error(`${pageCode}/${key}: page action API must be a write operation`)
    }
    const route = operationFor(openapi, method, path)
    if (route === undefined) throw new Error(`${pageCode}/${key}: missing OpenAPI operation ${action.api}`)
    const routeCapabilities = normaliseCapabilityList(route['x-capability'])
    if (routeCapabilities.join(',') !== String(action.capability)) {
      throw new Error(
        `${pageCode}/${key}: route capability ${routeCapabilities.join(',') || '(none)'} does not exactly match action capability ${action.capability}`,
      )
    }
    if (typeof action.label !== 'string' || action.label.trim() === '') {
      throw new Error(`${pageCode}/${key}: label is required`)
    }

    const pageActions = actionsByPage.get(pageCode) ?? []
    if (pageActions.some((existing) => existing.key === key)) {
      throw new Error(`${pageCode}: duplicate action key ${key}`)
    }
    if (pageActions.some((existing) => existing.api === action.api)) {
      throw new Error(`${pageCode}: duplicate action API ${action.api}`)
    }
    const sharedCapability = actionByApi.get(action.api)
    if (sharedCapability !== undefined && sharedCapability !== action.capability) {
      throw new Error(`shared API ${action.api} uses conflicting page action capabilities`)
    }
    actionByApi.set(action.api, action.capability)
    pageApis.add(action.api)
    pageActions.push(action)
    actionsByPage.set(pageCode, pageActions)
  }

  const compiledPages = {}
  const menus = {}
  for (const page of [...pages].sort((left, right) => left.name.localeCompare(right.name))) {
    const pageActions = [...(actionsByPage.get(page.name) ?? [])]
      .sort((left, right) => left.key.localeCompare(right.key))
      .map((action) => ({
        action_key: action.key,
        capability_code: action.capability,
        api: action.api,
        label: action.label,
      }))
    const menuKey = page.menu === null ? null : menuKeyForGroup(page.menu.group)
    const menu = page.menu === null
      ? null
      : {
          key: menuKey,
          group: page.menu.group,
          label: page.menu.label,
          order: page.menu.order,
          icon: page.menu.icon,
        }
    compiledPages[page.name] = {
      page_code: page.name,
      path: page.path,
      route_key: page.name,
      component_key: page.componentKey,
      kind: page.kind,
      name_zh: page.title ?? page.menu?.label ?? page.name,
      required_read_code: page.requiredRead ?? page.capability,
      menu_key: menuKey,
      menu,
      required_apis: [...(page.requiredApis ?? [])],
      actions: pageActions,
    }

    if (menu !== null) {
      const current = menus[menuKey]
      if (current === undefined || menu.order < current.order) {
        menus[menuKey] = {
          menu_key: menuKey,
          label: menu.group,
          order: menu.order,
          icon: menu.icon,
        }
      }
    }
  }

  const dispositionByApi = new Map()
  for (const row of dispositions) {
    if (typeof row?.api !== 'string' || row.disposition === 'PAGE_ACTION') continue
    if (!dispositionByApi.has(row.api)) dispositionByApi.set(row.api, row)
  }

  const serviceActions = []
  for (const entry of writeOperationEntries(openapi)) {
    if (entry.capabilities.length === 0 || pageApis.has(entry.api)) continue
    const disposition = dispositionByApi.get(entry.api)
    const summary = typeof entry.operation.summary === 'string' ? entry.operation.summary.trim() : ''
    const fallbackReason = summary === ''
      ? `${entry.api} is a capability-guarded service operation with no PAGE_ACTION registered.`
      : `${summary}; no PAGE_ACTION is registered for this API.`
    const actionKey = String(
      disposition?.action_key
      || entry.operation.operationId
      || `${entry.method.toLowerCase()}.${entry.path.replace(/[^A-Za-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '')}`,
    )
    serviceActions.push({
      action_key: actionKey,
      capability_code: entry.capabilities.join(','),
      api: entry.api,
      reason: String(disposition?.reason ?? fallbackReason).trim(),
    })
  }
  serviceActions.sort((left, right) => (
    left.action_key.localeCompare(right.action_key) || left.api.localeCompare(right.api)
  ))

  const sortedMenus = Object.fromEntries(
    Object.entries(menus).sort(([left], [right]) => left.localeCompare(right)),
  )
  const apiCapabilities = buildApiCapabilities(openapi)
  const serviceApis = buildServiceApis(openapi, pages, apiCapabilities)

  return {
    registry_digest: registeredResourcesDigest(compiledPages, serviceActions, sortedMenus, serviceApis, apiCapabilities),
    pages: compiledPages,
    menus: sortedMenus,
    api_capabilities: apiCapabilities,
    service_apis: serviceApis,
    service_actions: serviceActions,
  }
}

function assertSafeGeneratedValue(value, label = 'resources') {
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return
  if (typeof value === 'string') {
    if (/<\?|<\?=|<script|<\/script|javascript:|__DIR__|file_get_contents\s*\(|function\s*\(/i.test(value)) {
      throw new Error(`${label}: generated resources contain executable or HTML content`)
    }
    if (/^[A-Za-z]:[\\/]|^\\\\/.test(value)) {
      throw new Error(`${label}: generated resources contain a disk path`)
    }
    return
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertSafeGeneratedValue(entry, `${label}[${index}]`))
    return
  }
  if (typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      assertSafeGeneratedValue(key, `${label} key`)
      assertSafeGeneratedValue(entry, `${label}.${key}`)
    }
    return
  }
  throw new Error(`${label}: cannot render ${typeof value}`)
}

export function renderRegisteredResourcesPhp(resources) {
  if (resources === null || typeof resources !== 'object' || Array.isArray(resources)) {
    throw new Error('registered resources must be an object')
  }
  assertSafeGeneratedValue(resources)
  const keys = Object.keys(resources)
  if (keys.join(',') !== 'registry_digest,pages,menus,api_capabilities,service_apis,service_actions') {
    throw new Error('registered resources must contain registry_digest, pages, menus, api_capabilities, service_apis and service_actions only')
  }
  return [
    '<?php',
    '',
    'declare(strict_types=1);',
    '',
    '// @generated. Do not edit by hand.',
    '',
    `return ${renderPhpValue(resources)};`,
    '',
  ].join('\n')
}

export function serializeRegisteredResourcesJson(resources) {
  return `${JSON.stringify(resources, null, 2)}\n`
}

export function validateRegisteredResources({
  resources,
  pages,
  catalog,
  openapi,
  actions,
  dispositions = [],
}) {
  const errors = []
  const pageList = Array.isArray(pages) ? pages : []
  const actionList = Array.isArray(actions) ? actions : []
  const catalogEntries = Array.isArray(catalog) ? catalog : []
  const capabilityByCode = new Map(catalogEntries.map((entry) => [entry.code, entry]))
  const pageByName = new Map(pageList.map((page) => [page.name, page]))
  const resourcePages = resources?.pages ?? {}
  const resourceMenus = resources?.menus ?? {}
  const apiCapabilities = resources?.api_capabilities
  const serviceApis = resources?.service_apis
  const serviceActions = resources?.service_actions

  if (resources === null || typeof resources !== 'object' || Array.isArray(resources)) {
    return { ok: false, errors: ['resources must be an object'], pageCount: 0, pageActionCount: 0, serviceActionCount: 0 }
  }
  if (openapi === null || typeof openapi !== 'object') errors.push('openapi must be an object')
  if (!Array.isArray(actions)) errors.push('actions must be an array')
  if (!Array.isArray(apiCapabilities)) errors.push('resources.api_capabilities must be an array')
  if (!Array.isArray(serviceApis)) errors.push('resources.service_apis must be an array')
  if (!Array.isArray(serviceActions)) errors.push('resources.service_actions must be an array')
  if (resourceMenus === null || typeof resourceMenus !== 'object' || Array.isArray(resourceMenus)) {
    errors.push('resources.menus must be an object')
  }
  if (typeof resources.registry_digest !== 'string' || !/^[a-f0-9]{64}$/.test(resources.registry_digest)) {
    errors.push('resources.registry_digest must be a lowercase sha256 digest')
  }
  if (Object.keys(resourcePages).length !== pageList.length) {
    errors.push(`registered page count ${Object.keys(resourcePages).length} does not match PAGE_REGISTRY count ${pageList.length}`)
  }

  const resourcePageNames = new Set(Object.keys(resourcePages))
  for (const page of pageList) {
    if (!resourcePageNames.has(page.name)) errors.push(`${page.name}: missing registered page resource`)
  }
  for (const pageCode of resourcePageNames) {
    if (!pageByName.has(pageCode)) errors.push(`${pageCode}: registered page has no PAGE_REGISTRY entry`)
  }

  const actionInputByPageKey = new Map()
  const actionInputByPageApi = new Map()
  for (const action of actionList) {
    const pageCode = String(action?.pageCode ?? '')
    const key = String(action?.key ?? '')
    if (action?.disposition !== undefined && action.disposition !== 'PAGE_ACTION') {
      errors.push(`${pageCode || '(missing page)'}/${key || '(missing key)'}: ${action.disposition} must not appear in the page action matrix`)
    }
    if (!pageByName.has(pageCode)) {
      errors.push(`orphan action ${key || '(missing key)'}: unknown page ${pageCode || '(missing page)'}`)
      continue
    }
    if (key === '') {
      errors.push(`${pageCode}: page action is missing key`)
      continue
    }
    if (actionInputByPageKey.has(`${pageCode}\0${key}`)) {
      errors.push(`${pageCode}: duplicate action key ${key}`)
    }
    actionInputByPageKey.set(`${pageCode}\0${key}`, action)
    const pageApiKey = `${pageCode}\0${action.api}`
    if (actionInputByPageApi.has(pageApiKey)) {
      errors.push(`${pageCode}: duplicate action API ${action.api}`)
    }
    actionInputByPageApi.set(pageApiKey, action)
  }

  let pageActionCount = 0
  const sharedApiCapabilities = new Map()
  const coveredPageApis = new Set()
  const expectedMenus = {}
  for (const page of pageList) {
    const resourcePage = resourcePages[page.name]
    if (resourcePage === undefined || resourcePage === null || typeof resourcePage !== 'object') continue

    if (resourcePage.page_code !== page.name) errors.push(`${page.name}: page_code does not match PAGE_REGISTRY`)
    if (resourcePage.path !== page.path) errors.push(`${page.name}: path does not match PAGE_REGISTRY`)
    if (resourcePage.route_key !== page.name) errors.push(`${page.name}: route_key must be the registry page name`)
    if (resourcePage.component_key !== page.componentKey) errors.push(`${page.name}: component_key does not match PAGE_REGISTRY`)
    if (resourcePage.kind !== page.kind) errors.push(`${page.name}: kind does not match PAGE_REGISTRY`)
    if (!['base', 'workspace', 'detail', 'governance'].includes(resourcePage.kind)) {
      errors.push(`${page.name}: invalid page kind ${String(resourcePage.kind)}`)
    }
    if (Object.keys(resourcePage).join(',') !== 'page_code,path,route_key,component_key,kind,name_zh,required_read_code,menu_key,menu,required_apis,actions') {
      errors.push(`${page.name}: registered page shape is invalid`)
    }
    if (resourcePage.name_zh !== (page.title ?? page.menu?.label ?? page.name)) {
      errors.push(`${page.name}: name_zh must match PAGE_REGISTRY`)
    }

    const expectedRequiredApis = [...(page.requiredApis ?? [])]
    if (JSON.stringify(resourcePage.required_apis) !== JSON.stringify(expectedRequiredApis)) {
      errors.push(`${page.name}: required_apis must match PAGE_REGISTRY`)
    } else if (new Set(resourcePage.required_apis).size !== resourcePage.required_apis.length) {
      errors.push(`${page.name}: required_apis contains duplicates`)
    }

    const expectedMenuKey = page.menu === null ? null : menuKeyForGroup(page.menu.group)
    if ((resourcePage.menu_key ?? null) !== expectedMenuKey) {
      errors.push(`${page.name}: menu_key must match PAGE_REGISTRY menu group`)
    }
    if (page.menu === null) {
      if (resourcePage.menu !== null) errors.push(`${page.name}: menu metadata must be null for a non-menu page`)
    } else if (resourcePage.menu === null || typeof resourcePage.menu !== 'object' || Array.isArray(resourcePage.menu)) {
      errors.push(`${page.name}: menu metadata must match PAGE_REGISTRY`)
    } else if (Object.keys(resourcePage.menu).join(',') !== 'key,group,label,order,icon') {
      errors.push(`${page.name}: menu metadata shape is invalid`)
    } else {
      const expectedMenu = {
        key: expectedMenuKey,
        group: page.menu.group,
        label: page.menu.label,
        order: page.menu.order,
        icon: page.menu.icon,
      }
      if (JSON.stringify(resourcePage.menu) !== JSON.stringify(expectedMenu)) {
        errors.push(`${page.name}: menu metadata must match PAGE_REGISTRY`)
      }
      const current = expectedMenus[expectedMenuKey]
      if (current === undefined || expectedMenu.order < current.order) {
        expectedMenus[expectedMenuKey] = {
          menu_key: expectedMenuKey,
          label: expectedMenu.group,
          order: expectedMenu.order,
          icon: expectedMenu.icon,
        }
      }
    }

    const requiredRead = String(resourcePage.required_read_code ?? '')
    const expectedRequiredRead = page.requiredRead ?? page.capability
    if (requiredRead.trim() === '') {
      errors.push(`${page.name}: required_read_code is required`)
    } else if (requiredRead !== expectedRequiredRead) {
      errors.push(`${page.name}: required_read_code ${requiredRead} must equal ${expectedRequiredRead}`)
    } else if (page.capability === 'public') {
      if (requiredRead !== 'public') errors.push(`${page.name}: public page required_read_code must be public`)
    } else {
      const definition = capabilityByCode.get(requiredRead)
      if (definition === undefined) {
        errors.push(`${page.name}: required_read ${requiredRead} is absent from CapabilityCatalog`)
      } else if (definition.active === false || !Array.isArray(definition.actions) || !definition.actions.includes('read')) {
        errors.push(`${page.name}: required_read ${requiredRead} is not an active read capability`)
      }
    }

    for (const api of page.requiredApis ?? []) {
      const { method, path } = splitApi(api)
      if (operationFor(openapi, method, path) === undefined) {
        errors.push(`${page.name}: required API ${api} is absent from OpenAPI`)
      }
    }

    if (!Array.isArray(resourcePage.actions)) {
      errors.push(`${page.name}: actions must be an array`)
      continue
    }
    const actionKeys = new Set()
    for (const action of resourcePage.actions) {
      if (action === null || typeof action !== 'object' || Array.isArray(action)) {
        errors.push(`${page.name}: page action must be an object`)
        continue
      }
      const actionKeysList = Object.keys(action)
      if (actionKeysList.join(',') !== 'action_key,capability_code,api,label') {
        errors.push(`${page.name}/${String(action.action_key ?? '(missing key)')}: page action shape is invalid`)
      }
      const key = String(action.action_key ?? '')
      const capability = String(action.capability_code ?? '')
      const api = String(action.api ?? '')
      const label = String(action.label ?? '')
      const actionLabel = `${page.name}/${key || '(missing key)'}`

      if (key.trim() === '') errors.push(`${page.name}: page action key is required`)
      else if (actionKeys.has(key)) errors.push(`${page.name}: duplicate action key ${key}`)
      actionKeys.add(key)
      pageActionCount += 1
      coveredPageApis.add(api)

      if (label.trim() === '') errors.push(`${actionLabel}: label is required`)
      if (!capabilityByCode.has(capability)) {
        errors.push(`${actionLabel}: capability ${capability || '(missing)'} is absent from CapabilityCatalog`)
      }
      const { method, path } = splitApi(api)
      if (!WRITE_METHODS.includes(method)) errors.push(`${actionLabel}: page action API must be a write operation`)
      const operation = operationFor(openapi, method, path)
      if (operation === undefined) {
        errors.push(`${actionLabel}: API ${api} is absent from OpenAPI`)
      } else {
        const routeCapabilities = normaliseCapabilityList(operation['x-capability'])
        if (routeCapabilities.join(',') !== capability) {
          errors.push(
            `${actionLabel}: route capability ${routeCapabilities.join(',') || '(none)'} does not exactly match action capability ${capability}`,
          )
        }
      }
      if (!(page.requiredApis ?? []).includes(api)) {
        errors.push(`${actionLabel}: API ${api} is not declared by page ${page.name}`)
      }
      const input = actionInputByPageKey.get(`${page.name}\0${key}`)
      if (input === undefined) {
        errors.push(`${actionLabel}: PAGE_ACTION has no matching action-input row with a UI pageCode`)
      } else {
        if (input.api !== api) errors.push(`${actionLabel}: API does not match action-input`)
        if (input.capability !== capability) errors.push(`${actionLabel}: capability does not match action-input`)
        if (input.disposition !== undefined && input.disposition !== 'PAGE_ACTION') {
          errors.push(`${actionLabel}: action-input disposition must be PAGE_ACTION`)
        }
      }

      if (!sharedApiCapabilities.has(api)) sharedApiCapabilities.set(api, new Set())
      sharedApiCapabilities.get(api).add(capability)
    }
  }

  for (const menuKey of Object.keys(resourceMenus)) {
    const menu = resourceMenus[menuKey]
    if (menu === null || typeof menu !== 'object' || Array.isArray(menu)) {
      errors.push(`${menuKey}: menu map entry must be an object`)
      continue
    }
    if (Object.keys(menu).join(',') !== 'menu_key,label,order,icon') {
      errors.push(`${menuKey}: menu map entry shape is invalid`)
    }
    if (menu.menu_key !== menuKey) errors.push(`${menuKey}: menu_key must equal its map key`)
  }
  const sortedResourceMenus = Object.fromEntries(
    Object.entries(resourceMenus).sort(([left], [right]) => left.localeCompare(right)),
  )
  const sortedExpectedMenus = Object.fromEntries(
    Object.entries(expectedMenus).sort(([left], [right]) => left.localeCompare(right)),
  )
  if (JSON.stringify(sortedResourceMenus) !== JSON.stringify(sortedExpectedMenus)) {
    errors.push('resources.menus must exactly equal PAGE_REGISTRY menu groups')
  }

  for (const api of coveredPageApis) {
    const capabilities = sharedApiCapabilities.get(api) ?? new Set()
    if (capabilities.size > 1) {
      errors.push(`shared API ${api} uses multiple page action capabilities: ${[...capabilities].sort().join(', ')}`)
    }
  }

  const resourceActionKeys = new Set()
  for (const [pageCode, resourcePage] of Object.entries(resourcePages)) {
    for (const action of resourcePage?.actions ?? []) {
      resourceActionKeys.add(`${pageCode}\0${action.action_key}`)
    }
  }
  for (const [key] of actionInputByPageKey) {
    if (!resourceActionKeys.has(key)) {
      const [pageCode, actionKey] = key.split('\0')
      errors.push(`${pageCode}/${actionKey}: action-input row is absent from the PAGE_ACTION matrix`)
    }
  }

  if (Array.isArray(apiCapabilities)) {
    const seenApiCapabilities = new Set()
    for (const apiCapability of apiCapabilities) {
      if (apiCapability === null || typeof apiCapability !== 'object' || Array.isArray(apiCapability)) {
        errors.push('API capability must be an object')
        continue
      }
      if (Object.keys(apiCapability).join(',') !== 'api,capability_codes') {
        errors.push(`${String(apiCapability.api ?? '(missing API)')}: API capability shape is invalid`)
      }
      const api = String(apiCapability.api ?? '')
      const capabilities = apiCapability.capability_codes
      if (seenApiCapabilities.has(api)) errors.push(`duplicate API capability ${api}`)
      seenApiCapabilities.add(api)
      if (!Array.isArray(capabilities) || capabilities.length === 0) {
        errors.push(`API capability ${api}: capability_codes must be a non-empty array`)
        continue
      }
      for (const capability of capabilities) {
        if (!capabilityByCode.has(String(capability))) {
          errors.push(`API capability ${api}: capability ${String(capability)} is absent from CapabilityCatalog`)
        }
      }
      const { method, path } = splitApi(api)
      const operation = operationFor(openapi, method, path)
      if (operation === undefined) {
        errors.push(`API capability ${api} is absent from OpenAPI`)
      } else {
        const routeCapabilities = normaliseCapabilityList(operation['x-capability'])
        if (routeCapabilities.join(',') !== capabilities.map(String).join(',')) {
          errors.push(`API capability ${api} does not match OpenAPI x-capability`)
        }
      }
    }
    const expectedApiCapabilities = buildApiCapabilities(openapi)
    if (JSON.stringify(apiCapabilities) !== JSON.stringify(expectedApiCapabilities)) {
      errors.push('resources.api_capabilities must exactly equal capability-guarded OpenAPI operations')
    }
    const apiCapabilityIndex = new Map(apiCapabilities.map((entry) => [entry?.api, entry?.capability_codes]))
    for (const page of pageList) {
      for (const api of page.requiredApis ?? []) {
        const { method, path } = splitApi(String(api))
        const operation = operationFor(openapi, method, path)
        const routeCapabilities = normaliseCapabilityList(operation?.['x-capability'])
        if (routeCapabilities.length > 0 && !apiCapabilityIndex.has(String(api))) {
          errors.push(`${page.name}: required API ${String(api)} is absent from api_capabilities`)
        }
      }
    }
  }

  if (Array.isArray(serviceApis)) {
    const seenServiceApis = new Set()
    const pageApis = new Set(pageList.flatMap((page) => (page.requiredApis ?? []).map(String)))
    for (const serviceApi of serviceApis) {
      if (serviceApi === null || typeof serviceApi !== 'object' || Array.isArray(serviceApi)) {
        errors.push('service API must be an object')
        continue
      }
      if (Object.keys(serviceApi).join(',') !== 'api,capability_codes') {
        errors.push(`${String(serviceApi.api ?? '(missing API)')}: service API shape is invalid`)
      }
      const api = String(serviceApi.api ?? '')
      const capabilities = serviceApi.capability_codes
      if (seenServiceApis.has(api)) errors.push(`duplicate service API ${api}`)
      seenServiceApis.add(api)
      if (pageApis.has(api)) errors.push(`service API ${api} is also declared by a page`)
      if (!Array.isArray(capabilities) || capabilities.length === 0) {
        errors.push(`service API ${api}: capability_codes must be a non-empty array`)
        continue
      }
      for (const capability of capabilities) {
        if (!capabilityByCode.has(String(capability))) {
          errors.push(`service API ${api}: capability ${String(capability)} is absent from CapabilityCatalog`)
        }
      }
      const { method, path } = splitApi(api)
      if (operationFor(openapi, method, path) === undefined) {
        errors.push(`service API ${api} is absent from OpenAPI`)
      }
    }
    const expectedServiceApis = buildServiceApis(openapi, pageList, apiCapabilities)
    if (JSON.stringify(serviceApis) !== JSON.stringify(expectedServiceApis)) {
      errors.push('resources.service_apis must exactly equal capability-guarded non-page APIs')
    }
  }

  const serviceActionApis = new Set()
  const serviceKeys = new Set()
  if (Array.isArray(serviceActions)) {
    for (const action of serviceActions) {
      if (action === null || typeof action !== 'object' || Array.isArray(action)) {
        errors.push('service action must be an object')
        continue
      }
      if (Object.keys(action).join(',') !== 'action_key,capability_code,api,reason') {
        errors.push(`${String(action.action_key ?? '(missing key)')}: service action shape is invalid`)
      }
      const actionKey = String(action.action_key ?? '')
      const api = String(action.api ?? '')
      const reason = String(action.reason ?? '')
      const capabilities = normaliseCapabilityList(action.capability_code)
      if (actionKey.trim() === '') errors.push('service action key is required')
      if (serviceKeys.has(actionKey)) errors.push(`duplicate service action key ${actionKey}`)
      serviceKeys.add(actionKey)
      if (serviceActionApis.has(api)) errors.push(`duplicate service action API ${api}`)
      serviceActionApis.add(api)
      if (reason.trim() === '') errors.push(`${actionKey}: service action reason is required`)
      if (capabilities.length === 0) errors.push(`${actionKey}: service action capability is required`)
      for (const capability of capabilities) {
        if (!capabilityByCode.has(capability)) {
          errors.push(`${actionKey}: capability ${capability} is absent from CapabilityCatalog`)
        }
      }
      const { method, path } = splitApi(api)
      if (!WRITE_METHODS.includes(method)) errors.push(`${actionKey}: service action API must be a write operation`)
      const operation = operationFor(openapi, method, path)
      if (operation === undefined) {
        errors.push(`${actionKey}: API ${api} is absent from OpenAPI`)
      } else {
        const routeCapabilities = normaliseCapabilityList(operation['x-capability'])
        if (routeCapabilities.join(',') !== capabilities.join(',')) {
          errors.push(`${actionKey}: service action capability does not match route capability for ${api}`)
        }
      }
      if (coveredPageApis.has(api)) errors.push(`${actionKey}: service action API ${api} is already a page action`)
      if (!(serviceApis ?? []).some((entry) => entry?.api === api)) errors.push(`${actionKey}: service action API ${api} is absent from service_apis`)
    }
  }

  for (const entry of writeOperationEntries(openapi)) {
    if (entry.capabilities.length === 0) {
      if (!PUBLIC_WRITE_APIS.includes(entry.api)) {
        errors.push(`OpenAPI write ${entry.api} has no real capability and is not in the public write allowlist`)
      }
      continue
    }
    for (const capability of entry.capabilities) {
      if (!capabilityByCode.has(capability)) {
        errors.push(`OpenAPI write ${entry.api} carries unknown capability ${capability}`)
      }
    }
    if (coveredPageApis.has(entry.api)) continue
    if (!serviceActionApis.has(entry.api)) {
      errors.push(`OpenAPI write ${entry.api} has no page or service action`)
    }
  }
  for (const api of serviceActionApis) {
    if (!coveredPageApis.has(api) && !writeOperationEntries(openapi).some((entry) => entry.api === api)) {
      errors.push(`service action ${api} does not match an OpenAPI write operation`)
    }
  }

  if (typeof resources.registry_digest === 'string') {
    const expectedDigest = registeredResourcesDigest(resourcePages, serviceActions ?? [], resourceMenus, serviceApis ?? [], apiCapabilities ?? [])
    if (resources.registry_digest !== expectedDigest) {
      errors.push('resources.registry_digest does not match pages and service_actions')
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    pageCount: Object.keys(resourcePages).length,
    pageActionCount,
    serviceActionCount: Array.isArray(serviceActions) ? serviceActions.length : 0,
  }
}

function explicitDisposition(record, label) {
  const disposition = record?.disposition
  if (disposition === undefined || disposition === null || String(disposition).trim() === '') {
    throw new Error(`${label}: missing disposition`)
  }
  if (!ACTION_DISPOSITIONS.includes(disposition)) {
    throw new Error(`${label}: invalid disposition ${String(disposition)}`)
  }
  if (disposition === 'PAGE_ACTION') {
    throw new Error(`${label}: PAGE_ACTION is not a valid non-page disposition`)
  }
  return disposition
}

function dispositionForGap(gap) {
  return explicitDisposition(gap, `write gap ${String(gap?.api ?? '(missing api)')}`)
}

function dispositionForCapabilityGap(gap) {
  return explicitDisposition(gap, `capability gap ${String(gap?.capability ?? '(missing capability)')}`)
}

function dispositionReasonForGap(gap, disposition) {
  const baseReason = String(gap.reason ?? '').trim()
  if (disposition === 'INTERNAL_ACTION') {
    return `Internal authentication or delivery flow; ${baseReason || 'the endpoint is not a page button.'}`
  }
  if (disposition === 'DEPRECATED') {
    return `Deprecated compatibility or alias endpoint; ${baseReason || 'the canonical operation is the page contract.'}`
  }
  if (disposition === 'SERVICE_ACTION') {
    return `Service-only operation used by an owning backend/UI workflow; ${baseReason || 'no PAGE_ACTION is registered.'}`
  }
  return `No page action is exposed; ${baseReason || 'no current PAGE_REGISTRY page maps this API.'}`
}

function serviceActionKeyForApi(api, resources) {
  const existing = (resources?.service_actions ?? []).find((action) => action.api === api)
  if (existing?.action_key) return existing.action_key
  const { method, path } = splitApi(api)
  return `${method.toLowerCase()}.${path.replace(/[^A-Za-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '')}`
}

function capabilityGapApi(gap) {
  const missing = String(gap.missing ?? '')
  if (!/absent/i.test(missing)) return 'NO_OPENAPI_OPERATION'
  const candidate = /\b((?:GET|POST|PUT|PATCH|DELETE) \/v1\/[^\s).,;]+)/.exec(missing)
  return candidate?.[1] ?? 'NO_OPENAPI_OPERATION'
}

/**
 * Turn the complete action inventory, explicit write gaps and owned capability
 * gaps into the fixed eight-column disposition contract. No gap is promoted to
 * a page action; PAGE_ACTION is reserved for the 156 compiled UI actions.
 */
export function buildActionDispositions({ actions, gaps = [], capabilityGaps = [], resources }) {
  const rows = []
  for (const pageCode of Object.keys(resources?.pages ?? {}).sort()) {
    for (const action of resources.pages[pageCode].actions ?? []) {
      rows.push({
        page_code: pageCode,
        action_key: action.action_key,
        api: action.api,
        current_capability: action.capability_code,
        new_capability: action.capability_code,
        disposition: 'PAGE_ACTION',
        owner: moduleOwnerForCapability(action.capability_code),
        reason: 'Existing PAGE_REGISTRY UI action; the current capability is preserved until the Step 15 capability review.',
      })
    }
  }

  for (const gap of [...gaps].sort((left, right) => left.api.localeCompare(right.api))) {
    const disposition = dispositionForGap(gap)
    rows.push({
      page_code: 'N/A',
      action_key: serviceActionKeyForApi(gap.api, resources),
      api: gap.api,
      current_capability: currentCapabilityForGap(gap.api, resources),
      new_capability: currentCapabilityForGap(gap.api, resources),
      disposition,
      owner: gap.owner,
      reason: dispositionReasonForGap(gap, disposition),
    })
  }

  for (const gap of [...capabilityGaps].sort((left, right) => left.capability.localeCompare(right.capability))) {
    rows.push({
      page_code: gap.pages?.[0] ?? 'N/A',
      action_key: gap.capability,
      api: capabilityGapApi(gap),
      current_capability: 'NONE',
      new_capability: gap.capability,
      disposition: dispositionForCapabilityGap(gap),
      owner: gap.owner,
      reason: `Capability contract gap; ${String(gap.reason ?? 'no OpenAPI operation or PAGE_ACTION exists yet.').trim()}`,
    })
  }

  return rows
}

function currentCapabilityForGap(api, resources) {
  const serviceAction = (resources?.service_actions ?? []).find((action) => action.api === api)
  return serviceAction?.capability_code ?? 'NONE'
}

function csvCell(value) {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function renderActionDispositionCsv(rows) {
  const lines = [ACTION_DISPOSITION_COLUMNS.join(',')]
  for (const row of rows) {
    lines.push(ACTION_DISPOSITION_COLUMNS.map((column) => csvCell(row[column])).join(','))
  }
  return `${lines.join('\n')}\n`
}

export function parseActionDispositionCsv(source) {
  const text = String(source).replace(/^\uFEFF/, '')
  const records = []
  let record = []
  let field = ''
  let quoted = false

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"'
        index += 1
      } else if (char === '"') {
        quoted = false
      } else {
        field += char
      }
      continue
    }
    if (char === '"' && field === '') {
      quoted = true
      continue
    }
    if (char === ',') {
      record.push(field)
      field = ''
      continue
    }
    if (char === '\n') {
      record.push(field.replace(/\r$/, ''))
      if (record.some((value) => value !== '')) records.push(record)
      record = []
      field = ''
      continue
    }
    field += char
  }
  if (field !== '' || record.length > 0) {
    record.push(field.replace(/\r$/, ''))
    if (record.some((value) => value !== '')) records.push(record)
  }

  if (records.length === 0) throw new Error('action disposition CSV is empty')
  const header = records[0]
  if (header.join(',') !== ACTION_DISPOSITION_COLUMNS.join(',')) {
    throw new Error(`action disposition CSV header must be ${ACTION_DISPOSITION_COLUMNS.join(',')}`)
  }
  return records.slice(1).map((values, index) => {
    if (values.length !== ACTION_DISPOSITION_COLUMNS.length) {
      throw new Error(`action disposition CSV row ${index + 2} has ${values.length} columns, expected ${ACTION_DISPOSITION_COLUMNS.length}`)
    }
    return Object.fromEntries(ACTION_DISPOSITION_COLUMNS.map((column, columnIndex) => [column, values[columnIndex]]))
  })
}

export function validateActionDisposition({
  actions,
  gaps = [],
  resources,
  expectedCounts,
  requireGapCoverage = true,
}) {
  const errors = []
  const rows = Array.isArray(actions) ? actions : []
  const gapList = Array.isArray(gaps) ? gaps : (gaps?.gaps ?? [])
  const capabilityGaps = Array.isArray(gaps?.capabilityGaps) ? gaps.capabilityGaps : []
  const resourcePages = resources?.pages ?? {}
  const serviceActions = Array.isArray(resources?.service_actions) ? resources.service_actions : []
  const pageActionByPageKey = new Map()
  for (const [pageCode, page] of Object.entries(resourcePages)) {
    for (const action of page.actions ?? []) {
      pageActionByPageKey.set(`${pageCode}\0${action.action_key}`, action)
    }
  }
  const gapByApi = new Map(gapList.map((gap) => [gap.api, gap]))
  const capabilityGapByCode = new Map(capabilityGaps.map((gap) => [gap.capability, gap]))
  const serviceActionByApi = new Map(serviceActions.map((action) => [action.api, action]))

  if (!Array.isArray(actions)) errors.push('actions must be an array')
  if (!Array.isArray(gapList)) errors.push('gaps must be an array')
  if (!Array.isArray(capabilityGaps)) errors.push('capabilityGaps must be an array')

  for (const gap of gapList) {
    if (!gapByApi.has(gap.api)) continue
    if (gap.disposition === undefined || gap.disposition === null || String(gap.disposition).trim() === '') {
      errors.push(`write gap ${gap.api} missing disposition`)
    } else if (!ACTION_DISPOSITIONS.includes(gap.disposition) || gap.disposition === 'PAGE_ACTION') {
      errors.push(`write gap ${gap.api} invalid disposition ${String(gap.disposition)}`)
    }
  }
  for (const gap of capabilityGaps) {
    if (gap.disposition === undefined || gap.disposition === null || String(gap.disposition).trim() === '') {
      errors.push(`capability gap ${gap.capability} missing disposition`)
    } else if (!ACTION_DISPOSITIONS.includes(gap.disposition) || gap.disposition === 'PAGE_ACTION') {
      errors.push(`capability gap ${gap.capability} invalid disposition ${String(gap.disposition)}`)
    }
  }

  const seenPageActions = new Set()
  const seenGapApis = new Set()
  const seenCapabilityGaps = new Set()
  const keyRows = new Map()
  let pageActionCount = 0
  let writeGapCount = 0
  let capabilityGapCount = 0

  for (const row of rows) {
    const rowLabel = String(row?.action_key ?? '(missing key)')
    for (const column of ACTION_DISPOSITION_COLUMNS) {
      if (String(row?.[column] ?? '').trim() === '') errors.push(`${rowLabel}: ${column} is required`)
    }
    if (!ACTION_DISPOSITIONS.includes(row?.disposition)) {
      errors.push(`${rowLabel}: invalid disposition ${String(row?.disposition)}`)
    }
    if (row?.disposition === 'SERVICE_ACTION') {
      if (String(row.owner ?? '').trim() === '') errors.push(`${rowLabel}: owner is required for SERVICE_ACTION`)
      if (String(row.reason ?? '').trim() === '') errors.push(`${rowLabel}: reason is required for SERVICE_ACTION`)
    }

    const pageAction = pageActionByPageKey.get(`${row.page_code}\0${row.action_key}`)
    const writeGap = gapByApi.get(row.api)
    const capabilityGap = capabilityGapByCode.get(row.action_key)
    let matched = false

    if (row.disposition === 'PAGE_ACTION') {
      matched = true
      pageActionCount += 1
      if (pageAction === undefined) {
        errors.push(`${rowLabel}: PAGE_ACTION has no UI pageCode/action in the page action matrix`)
      } else {
        if (pageAction.api !== row.api) errors.push(`${rowLabel}: PAGE_ACTION API does not match the page action matrix`)
        if (pageAction.capability_code !== row.current_capability) {
          errors.push(`${rowLabel}: current_capability does not match the page action matrix`)
        }
        if (pageAction.capability_code !== row.new_capability) {
          errors.push(`${rowLabel}: new_capability does not match the page action matrix`)
        }
        if (seenPageActions.has(`${row.page_code}\0${row.action_key}`)) {
          errors.push(`${rowLabel}: duplicate PAGE_ACTION disposition`)
        }
        seenPageActions.add(`${row.page_code}\0${row.action_key}`)
      }
    } else if (pageAction !== undefined) {
      errors.push(`${rowLabel}: a real page action must use disposition PAGE_ACTION`)
    }

    if (writeGap !== undefined) {
      matched = true
      writeGapCount += 1
      if (row.disposition === 'PAGE_ACTION') {
        errors.push(`write gap ${row.api} must not be PAGE_ACTION`)
      }
      if (seenGapApis.has(row.api)) errors.push(`${rowLabel}: duplicate disposition for write gap ${row.api}`)
      seenGapApis.add(row.api)
      const serviceAction = serviceActionByApi.get(row.api)
      if (serviceAction === undefined) {
        errors.push(`${rowLabel}: write gap ${row.api} is absent from service_actions`)
      } else {
        const expectedPageCode = writeGap.page_code ?? 'N/A'
        if (row.page_code !== expectedPageCode) {
          errors.push(`write gap ${row.api} page_code must be ${expectedPageCode}`)
        }
        if (row.action_key !== serviceAction.action_key) {
          errors.push(`write gap ${row.api} action_key must equal ${serviceAction.action_key}`)
        }
        if (row.current_capability !== serviceAction.capability_code) {
          errors.push(`write gap ${row.api} current_capability must equal ${serviceAction.capability_code}`)
        }
        if (row.new_capability !== serviceAction.capability_code) {
          errors.push(`write gap ${row.api} new_capability must equal ${serviceAction.capability_code}`)
        }
        if (row.owner !== writeGap.owner) {
          errors.push(`write gap ${row.api} owner must equal ${writeGap.owner}`)
        }
        if (row.disposition !== writeGap.disposition) {
          errors.push(`write gap ${row.api} disposition must equal ${String(writeGap.disposition)}`)
        }
      }
    }

    if (capabilityGap !== undefined) {
      matched = true
      capabilityGapCount += 1
      if (row.disposition === 'PAGE_ACTION') {
        errors.push(`capability gap ${capabilityGap.capability} must not be PAGE_ACTION`)
      }
      if (seenCapabilityGaps.has(capabilityGap.capability)) {
        errors.push(`${rowLabel}: duplicate disposition for capability gap ${capabilityGap.capability}`)
      }
      seenCapabilityGaps.add(capabilityGap.capability)
      const declaredPages = Array.isArray(capabilityGap.pages) ? capabilityGap.pages : []
      if (!declaredPages.includes(row.page_code)) {
        errors.push(`capability gap ${capabilityGap.capability} page_code ${row.page_code} is not in the declared pages`)
      }
      const expectedApi = capabilityGapApi(capabilityGap)
      if (row.api !== expectedApi) {
        errors.push(`capability gap ${capabilityGap.capability} api must equal ${expectedApi}`)
      }
      if (row.current_capability !== 'NONE') {
        errors.push(`capability gap ${capabilityGap.capability} current_capability must equal NONE`)
      }
      if (row.new_capability !== capabilityGap.capability) {
        errors.push(`capability gap ${capabilityGap.capability} new_capability must equal ${capabilityGap.capability}`)
      }
      if (row.owner !== capabilityGap.owner) {
        errors.push(`capability gap ${capabilityGap.capability} owner must equal ${capabilityGap.owner}`)
      }
      if (row.disposition !== capabilityGap.disposition) {
        errors.push(`capability gap ${capabilityGap.capability} disposition must equal ${String(capabilityGap.disposition)}`)
      }
    }

    if (!matched) {
      errors.push(`${rowLabel}: disposition row does not match a page action, write gap or capability gap`)
    }

    if (row.disposition === 'SERVICE_ACTION') {
      if (!serviceActions.some((action) => action.api === row.api && action.action_key === row.action_key)) {
        errors.push(`${rowLabel}: SERVICE_ACTION is absent from service_actions`)
      }
    }

    const key = `${row.page_code}\0${row.action_key}`
    const keyGroup = keyRows.get(key) ?? []
    keyGroup.push(row)
    keyRows.set(key, keyGroup)
  }

  for (const keyGroup of keyRows.values()) {
    const apis = new Set(keyGroup.map((row) => row.api))
    if (apis.size > 1 && !keyGroup.some((row) => row.disposition === 'SERVICE_ACTION')) {
      errors.push(`page action key ${keyGroup[0].action_key} maps to multiple APIs; only SERVICE_ACTION may share a key`)
    }
  }

  for (const [key, action] of pageActionByPageKey) {
    if (!seenPageActions.has(key)) {
      errors.push(`missing disposition for page action ${key.split('\0').join('/')} (${action.api})`)
    }
  }
  for (const gap of gapList) {
    if (!seenGapApis.has(gap.api)) errors.push(`missing disposition for write gap ${gap.api}`)
  }
  for (const gap of capabilityGaps) {
    if (!seenCapabilityGaps.has(gap.capability)) {
      errors.push(`missing disposition for capability gap ${gap.capability}`)
    }
  }

  if (requireGapCoverage) {
    const totalExpected = pageActionByPageKey.size + gapList.length + capabilityGaps.length
    if (rows.length !== totalExpected) {
      errors.push(`disposition row count ${rows.length} does not cover ${pageActionByPageKey.size} page actions + ${gapList.length} write gaps + ${capabilityGaps.length} capability gaps`)
    }
  }

  if (expectedCounts !== undefined) {
    const actualCounts = {
      pageActions: pageActionCount,
      writeGaps: writeGapCount,
      capabilityGaps: capabilityGapCount,
    }
    for (const [name, expected] of Object.entries(expectedCounts)) {
      if (actualCounts[name] !== expected) errors.push(`expected ${expected} ${name}, found ${String(actualCounts[name])}`)
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    pageActionCount,
    writeGapCount,
    capabilityGapCount,
  }
}

export function serializeManifestJson(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`
}

function renderPhpValue(value, depth = 0) {
  if (value === null) return 'null'
  if (value === true) return 'true'
  if (value === false) return 'false'
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('cannot render a non-finite number into PHP')
    return String(value)
  }
  if (typeof value === 'string') {
    return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`
  }

  const indent = '    '.repeat(depth)
  const childIndent = '    '.repeat(depth + 1)

  if (Array.isArray(value)) {
    if (value.length === 0) return '[]'
    const entries = value.map((entry) => `${childIndent}${renderPhpValue(entry, depth + 1)},`)
    return `[\n${entries.join('\n')}\n${indent}]`
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value).map(
      ([key, entry]) => `${childIndent}${renderPhpValue(key)} => ${renderPhpValue(entry, depth + 1)},`,
    )
    return `[\n${entries.join('\n')}\n${indent}]`
  }
  throw new Error(`cannot render ${typeof value} into PHP`)
}

/**
 * Backend runtime copy of the exact generated action manifest. Keeping the
 * generated PHP in the same commit as the JSON/TS artifacts prevents API
 * authorization from reading docs/ at request time.
 */
export function renderPageActionsPhp(manifest) {
  return [
    '<?php',
    '',
    'declare(strict_types=1);',
    '',
    '// backend/app/Modules/IAM/Authorization/pageActions.generated.php',
    '// Generated by scripts/generate_action_manifest.mjs. Do not edit by hand.',
    '',
    `return ${renderPhpValue(manifest.pages)};`,
    '',
  ].join('\n')
}

export function renderPageActionsTs(manifest) {
  return [
    '// frontend/src/generated/pageActions.ts — generated by scripts/generate_action_manifest.mjs',
    '// Do not edit by hand. Run `node scripts/generate_action_manifest.mjs`.',
    '',
    'export type GeneratedPageAction = {',
    '  key: string',
    '  pageCode: string',
    '  label: string',
    '  capability: string',
    '  api: string',
    "  ui: 'primary' | 'secondary' | 'danger' | 'hidden'",
    "  confirm?: 'none' | 'danger' | 'sod'",
    "  disposition?: 'PAGE_ACTION'",
    '  services?: string[]',
    '  anchorTypes: string[]',
    '  fieldProfileMax: string',
    '}',
    '',
    `export const PAGE_ACTIONS: Record<string, GeneratedPageAction[]> = ${JSON.stringify(manifest.pages, null, 2)}`,
    '',
  ].join('\n')
}

function read(relativePath) {
  return readFileSync(resolve(repoRoot, relativePath), 'utf8')
}

function relative(absolutePath) {
  return resolve(absolutePath).slice(repoRoot.length + 1).replaceAll('\\', '/')
}

export function runCli() {
  const jsonOutput = resolve(repoRoot, 'docs/generated/page-actions.json')
  const tsOutput = resolve(repoRoot, 'frontend/src/generated/pageActions.ts')
  const phpOutput = resolve(repoRoot, 'backend/app/Modules/IAM/Authorization/pageActions.generated.php')
  const resourcesJsonOutput = resolve(repoRoot, 'docs/generated/registered-resources.json')
  const resourcesPhpOutput = resolve(repoRoot, 'backend/app/Modules/IAM/Authorization/registeredResources.generated.php')
  const resourceContractOutput = resolve(repoRoot, 'docs/implementation/v27/resource-contract.json')
  const dispositionOutput = resolve(repoRoot, 'docs/implementation/v27/action-disposition.csv')
  const outputPaths = [
    relative(jsonOutput),
    relative(tsOutput),
    relative(phpOutput),
    relative(resourcesJsonOutput),
    relative(resourcesPhpOutput),
    relative(resourceContractOutput),
    relative(dispositionOutput),
  ]

  try {
    const pages = parseRegistryPages(read('frontend/src/router/registry.ts'))
    const catalog = parseCapabilityCatalog(read('backend/app/Modules/IAM/Authorization/CapabilityCatalog.php'))
    const openapi = parseOpenApi(read('docs/openapi/openapi.yaml'))
    const actionInput = JSON.parse(read('docs/generated/action-input.json'))
    const gapDocument = JSON.parse(read('docs/audit/2026-11-26-v2-action-gaps.json'))
    const actions = actionInput.actions
    const gaps = gapDocument.gaps
    const capabilityGaps = gapDocument.capabilityGaps ?? []
    if (!Array.isArray(actions)) throw new Error('action-input.json must contain an actions array')
    if (!Array.isArray(gaps)) throw new Error('gap document must contain a gaps array')
    if (!Array.isArray(capabilityGaps)) throw new Error('gap document capabilityGaps must be an array')
    const serviceIndex = buildServiceIndex()

    const manifest = buildActionManifest({ pages, catalog, openapi, actions, gaps, serviceIndex })
    const validation = validateActionManifest({
      pages,
      manifest,
      openapi,
      gaps,
      requireGapReason: true,
      publicWriteExceptions: PUBLIC_WRITE_EXCEPTIONS,
      serviceIndex,
    })
    const capabilityValidation = validateCapabilityGaps({
      capabilityGaps,
      pages,
      catalog,
      openapi,
      requireReason: true,
    })
    const workbenchValidation = validateWorkbenchCoverage({ pages, manifest, serviceIndex })

    const baseResources = buildRegisteredResources({ pages, catalog, openapi, actions })
    const dispositions = buildActionDispositions({
      actions,
      gaps,
      capabilityGaps,
      resources: baseResources,
    })
    const resources = buildRegisteredResources({ pages, catalog, openapi, actions, dispositions })
    const resourceValidation = validateRegisteredResources({
      resources,
      pages,
      catalog,
      openapi,
      actions,
      dispositions,
    })
    const dispositionValidation = validateActionDisposition({
      actions: dispositions,
      gaps: gapDocument,
      resources,
      expectedCounts: { pageActions: 206, writeGaps: 49, capabilityGaps: 0 },
   })
    const errors = [
      ...validation.errors,
      ...capabilityValidation.errors,
      ...workbenchValidation.errors,
      ...resourceValidation.errors,
      ...dispositionValidation.errors,
    ]
    if (errors.length > 0) {
      console.error('action manifest FAIL')
      for (const error of errors) console.error(`  - ${error}`)
      console.error(`not written: ${outputPaths.join(', ')}`)
      process.exitCode = 1
      return { ok: false, errors }
    }

    writeFileSync(jsonOutput, serializeManifestJson(manifest), 'utf8')
    writeFileSync(tsOutput, renderPageActionsTs(manifest), 'utf8')
    writeFileSync(phpOutput, renderPageActionsPhp(manifest), 'utf8')
    const resourcesJson = serializeRegisteredResourcesJson(resources)
    writeFileSync(resourcesJsonOutput, resourcesJson, 'utf8')
    writeFileSync(resourcesPhpOutput, renderRegisteredResourcesPhp(resources), 'utf8')
    writeFileSync(resourceContractOutput, resourcesJson, 'utf8')
    writeFileSync(dispositionOutput, renderActionDispositionCsv(dispositions), 'utf8')
    for (const outputPath of outputPaths) console.log(`wrote ${outputPath}`)
    for (const pageGap of PENDING_PAGE_GAPS) {
      if (!pages.some((page) => page.name === pageGap.pageCode)) {
        console.log(`page gap ${pageGap.pageCode} (${pageGap.owner}): ${pageGap.reason}`)
      }
    }
    for (const skip of workbenchValidation.skipped) {
      console.log(`workbench skip ${skip.pageCode} (${skip.owner}): ${skip.reason}`)
    }
    console.log(
      `action manifest OK (${Object.keys(resources.pages).length} registered pages, `
      + `${Object.values(manifest.pages).flat().length} page actions, ${resources.service_actions.length} service actions, `
      + `${gaps.length} explicit write gaps, ${capabilityValidation.retained.length} owned capability gaps)`,
    )
    return { ok: true, errors: [], manifest, resources, dispositions }
  } catch (error) {
    console.error(`action manifest FAIL: ${error.message}`)
    console.error(`not written: ${outputPaths.join(', ')}`)
    process.exitCode = 1
    return { ok: false, errors: [error.message] }
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli()
}
