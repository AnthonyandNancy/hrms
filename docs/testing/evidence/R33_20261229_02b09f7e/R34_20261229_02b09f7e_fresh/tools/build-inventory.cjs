const fs = require('node:fs')
const path = require('node:path')
const YAML = require('yaml')

const root = path.resolve(__dirname, '../../../../..')
const evidence = path.resolve(__dirname, '..')

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'))
}

function walk(directory, predicate, output = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      walk(absolute, predicate, output)
    } else if (predicate(absolute)) {
      output.push(absolute)
    }
  }
  return output
}

function extractRegistryEntries(source) {
  const declaration = 'export const PAGE_REGISTRY'
  const declarationAt = source.indexOf(declaration)
  const assignmentAt = source.indexOf('=', declarationAt)
  const arrayAt = source.indexOf('[', assignmentAt)
  if (declarationAt < 0 || assignmentAt < 0 || arrayAt < 0) {
    throw new Error('PAGE_REGISTRY array not found')
  }

  const objects = []
  let objectStart = -1
  let objectDepth = 0
  let arrayDepth = 0
  let quote = null
  let escaped = false

  for (let index = arrayAt; index < source.length; index += 1) {
    const char = source[index]
    if (quote) {
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
      continue
    }
    if (char === '[') {
      arrayDepth += 1
      continue
    }
    if (char === ']') {
      arrayDepth -= 1
      if (arrayDepth === 0) break
      continue
    }
    if (arrayDepth !== 1) continue
    if (char === '{') {
      if (objectDepth === 0) objectStart = index
      objectDepth += 1
    } else if (char === '}') {
      objectDepth -= 1
      if (objectDepth === 0 && objectStart >= 0) {
        objects.push(source.slice(objectStart, index + 1))
        objectStart = -1
      }
    }
  }

  return objects.map((text) => {
    const pick = (name) => text.match(new RegExp(`${name}:\\s*'([^']+)'`))?.[1] ?? null
    const actionsPage = text.match(/actionsForPage\('([^']+)'\)/)?.[1] ?? null
    return {
      path: pick('path'),
      name: pick('name'),
      title: pick('title'),
      capability: pick('capability') ?? pick('requiredRead'),
      requiredRead: pick('requiredRead'),
      kind: pick('kind'),
      layer: pick('layer'),
      actionsPage,
    }
  })
}

function operationKey(method, apiPath) {
  return `${method.toUpperCase()} ${apiPath}`
}

function routeRows(routeCatalog) {
  return routeCatalog.map((route) => {
    const methods = String(route.method || '')
      .split('|')
      .filter((method) => method && method !== 'HEAD')
    const middleware = Array.isArray(route.middleware) ? route.middleware : String(route.middleware || '').split(',')
    const capability = middleware
      .map((entry) => String(entry))
      .find((entry) => entry.startsWith('capability:'))
      ?.slice('capability:'.length)
      .split(',')[0] ?? null
    return {
      methods,
      uri: `/${String(route.uri || '').replace(/^\/+/, '')}`,
      name: route.name ?? null,
      capability,
      middleware,
    }
  })
}

function fieldInventory() {
  const files = walk(path.join(root, 'frontend/src'), (file) => file.endsWith('.vue'))
  const counts = {}
  const labels = new Map()
  const searchLabels = new Map()
  const tokens = [
    'BusinessField',
    'BusinessForm',
    'SearchField',
    'SearchPanel',
    'el-input',
    'el-input-number',
    'el-select',
    'el-date-picker',
    'el-switch',
    'el-checkbox',
    'el-radio',
    'el-button',
  ]
  for (const token of tokens) counts[token] = 0

  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8')
    for (const token of tokens) {
      const pattern = new RegExp(`<${token}(?=[\\s>/])`, 'g')
      counts[token] += [...source.matchAll(pattern)].length
    }
    for (const match of source.matchAll(/<BusinessField\b[\s\S]*?>/g)) {
      const label = match[0].match(/\blabel="([^"]+)"/)?.[1]
      if (label) labels.set(label, (labels.get(label) || 0) + 1)
    }
    for (const match of source.matchAll(/<SearchField\b[\s\S]*?>/g)) {
      const label = match[0].match(/\blabel="([^"]+)"/)?.[1]
      if (label) searchLabels.set(label, (searchLabels.get(label) || 0) + 1)
    }
  }

  const sorted = (map) => [...map.entries()]
    .sort(([left], [right]) => left.localeCompare(right, 'zh-CN'))
    .map(([label, count]) => ({ label, count }))
  return {
    vueFiles: files.length,
    tokens: counts,
    businessFieldLabelInstances: [...labels.values()].reduce((sum, value) => sum + value, 0),
    uniqueBusinessFieldLabels: labels.size,
    searchFieldLabelInstances: [...searchLabels.values()].reduce((sum, value) => sum + value, 0),
    uniqueSearchFieldLabels: searchLabels.size,
    businessFieldLabels: sorted(labels),
    searchFieldLabels: sorted(searchLabels),
  }
}

function main() {
  const baseline = readJson('docs/testing/evidence/R34_20261229_02b09f7e_fresh/before-runtime.json')
  const routeCatalog = readJson('docs/testing/evidence/R34_20261229_02b09f7e_fresh/before-runtime-routes.json')
  const pageActions = readJson('docs/generated/page-actions.json').pages
  const actionInput = readJson('docs/generated/action-input.json').actions
  const uiPermissions = readJson('docs/generated/ui-business-permissions.json')
  const registeredResources = readJson('docs/generated/registered-resources.json')
  const openapiText = fs.readFileSync(path.join(root, 'docs/openapi/openapi.yaml'), 'utf8')
  const openapi = YAML.parse(openapiText)

  const registry = extractRegistryEntries(
    fs.readFileSync(path.join(root, 'frontend/src/router/registry.ts'), 'utf8'),
  )
  const routes = routeRows(routeCatalog)
  const routeOperations = routes.flatMap((route) => route.methods.map((method) => ({
    ...route,
    method,
    operation: operationKey(method, route.uri),
  })))

  const openapiOperations = []
  for (const [apiPath, item] of Object.entries(openapi.paths || {})) {
    if (!apiPath.startsWith('/v1/')) continue
    for (const method of ['get', 'post', 'put', 'patch', 'delete', 'options', 'head']) {
      const operation = item?.[method]
      if (!operation) continue
      openapiOperations.push({
        method: method.toUpperCase(),
        path: apiPath,
        operation: operationKey(method, apiPath),
        operationId: operation.operationId ?? null,
        tags: operation.tags ?? [],
      })
    }
  }

  const routeSet = new Set(routeOperations.map((row) => row.operation))
  const contractSet = new Set(openapiOperations.map((row) => row.operation))
  const publicAuthenticatedEntry = new Set([
    'POST /v1/auth/login',
    'POST /v1/auth/mfa/challenge',
  ])
  const publicHealthMeta = routeOperations.filter((row) =>
    row.uri === '/v1/health' || row.uri === '/v1/meta' || row.uri.startsWith('/v1/health/'))
  const unguarded = routeOperations.filter((row) =>
    !row.capability && !publicAuthenticatedEntry.has(row.operation) && !publicHealthMeta.includes(row))

  const actionRows = Object.entries(pageActions).flatMap(([pageCode, actions]) =>
    actions.map((action) => ({ pageCode, ...action })))
  const pages = registry.map((page) => ({
    ...page,
    actions: page.actionsPage ? (pageActions[page.actionsPage] || []).map((action) => action.key) : [],
  }))

  const roles = baseline.db.roles.map((role) => ({
    ...role,
    capabilityBindings: baseline.db.roleCapabilities.filter((row) => row.role_code === role.code).length,
  }))

  const result = {
    generatedAt: new Date().toISOString(),
    run: 'R34_20261229_02b09f7e_fresh',
    source: {
      branch: baseline.branch,
      head: baseline.head,
      runtimeCommit: baseline.meta?.data?.commit,
      spaBuildSha: baseline.meta?.data?.spa_build_sha,
      frontendAsset: baseline.deployedAsset,
      phpParity: baseline.sourceParity,
    },
    counts: {
      routeEntries: routes.length,
      routeOperations: routeOperations.length,
      openapiOperations: openapiOperations.length,
      openapiPaths: Object.keys(openapi.paths || {}).filter((apiPath) => apiPath.startsWith('/v1/')).length,
      registryPages: registry.length,
      iamPageNodes: baseline.db.pages.length,
      pageActions: actionRows.length,
      actionInputs: actionInput.length,
      uiBusinessPermissionRows: uiPermissions.rows.length,
      registeredResources: Array.isArray(registeredResources)
        ? registeredResources.length
        : Object.keys(registeredResources.resources || registeredResources).length,
      roles: roles.length,
      capabilities: baseline.db.capabilities.length,
      roleCapabilityBindings: baseline.db.roleCapabilities.length,
      tables: baseline.db.tables.length,
      columns: baseline.db.columns.length,
      migrations: baseline.db.migrations.length,
    },
    routeMethodCounts: routeOperations.reduce((accumulator, row) => {
      accumulator[row.method] = (accumulator[row.method] || 0) + 1
      return accumulator
    }, {}),
    guardAudit: {
      publicHealthMetaOperations: publicHealthMeta.map((row) => row.operation),
      publicAuthenticationOperations: [...publicAuthenticatedEntry].filter((key) => routeSet.has(key)),
      capabilityGuardedOperations: routeOperations.filter((row) => row.capability).length,
      unguardedOperations: unguarded.map((row) => row.operation),
    },
    contractParity: {
      routeOnly: [...routeSet].filter((key) => !contractSet.has(key)),
      contractOnly: [...contractSet].filter((key) => !routeSet.has(key)),
      matched: [...routeSet].filter((key) => contractSet.has(key)).length,
    },
    actionCoverage: {
      actionsWithApi: actionRows.filter((action) => typeof action.api === 'string' && action.api.length > 0).length,
      actionsWithCapability: actionRows.filter((action) => typeof action.capability === 'string' && action.capability.length > 0).length,
      distinctActionCapabilities: new Set(actionRows.map((action) => action.capability).filter(Boolean)).size,
    },
    fields: fieldInventory(),
    pages,
    roles,
    routes: routeOperations,
    openapiOperations,
    actions: actionRows,
    capabilities: baseline.db.capabilities,
  }

  fs.writeFileSync(path.join(evidence, 'inventory.json'), `${JSON.stringify(result, null, 2)}\n`)
  const summary = [
    '# R34 inventory summary',
    '',
    `- Source/runtime: \`${result.source.head}\` / \`${result.source.runtimeCommit}\``,
    `- Registry pages: ${result.counts.registryPages}`,
    `- Route operations: ${result.counts.routeOperations}`,
    `- OpenAPI operations: ${result.counts.openapiOperations}`,
    `- Declared page actions: ${result.counts.pageActions}`,
    `- IAM roles: ${result.counts.roles}`,
    `- Capabilities: ${result.counts.capabilities}`,
    `- Role-capability bindings: ${result.counts.roleCapabilityBindings}`,
    `- Database tables/columns: ${result.counts.tables}/${result.counts.columns}`,
    `- Route/OpenAPI matched operations: ${result.contractParity.matched}`,
    `- Route-only operations: ${result.contractParity.routeOnly.length}`,
    `- Contract-only operations: ${result.contractParity.contractOnly.length}`,
    `- Unguarded operations outside declared public entry points: ${result.guardAudit.unguardedOperations.length}`,
    `- BusinessField instances / unique labels: ${result.fields.tokens.BusinessField}/${result.fields.uniqueBusinessFieldLabels}`,
    `- SearchField instances / unique labels: ${result.fields.tokens.SearchField}/${result.fields.uniqueSearchFieldLabels}`,
    `- Raw el-button tags (not de-duplicated): ${result.fields.tokens['el-button']}`,
    '',
  ].join('\n')
  fs.writeFileSync(path.join(evidence, 'inventory-summary.md'), summary)
  process.stdout.write(summary)
}

main()
