import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, relative, dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { parseRegistryPages, parseCapabilityCatalog, parseOpenApi } from '../../../../scripts/generate_action_manifest.mjs'

const directory = dirname(fileURLToPath(import.meta.url))
const root = resolve(directory, '../../../..')
const config = JSON.parse(readFileSync(join(directory, 'run.config.json'), 'utf8'))
const frontendRequire = createRequire(join(root, 'frontend/package.json'))
const { parse } = frontendRequire('vue/compiler-sfc')
const { baseParse } = createRequire(frontendRequire.resolve('vue'))('@vue/compiler-dom')
const require = createRequire(import.meta.url)
const { select } = require('../R29_20261228_ae57889a/tools/runtime-baseline.cjs')
const newline = String.fromCharCode(10)
const tick = String.fromCharCode(96)
const hash = value => createHash('sha256').update(value).digest('hex')
const read = filename => readFileSync(join(root, filename), 'utf8')
const execute = (command, args) => execFileSync(command, args, { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 }).trim()
const output = (filename, value) => writeFileSync(join(directory, filename), JSON.stringify(value, null, 2) + newline)
const normalizePath = filename => filename.split(String.fromCharCode(92)).join('/')

function filesBelow(directoryPath) {
  return readdirSync(directoryPath, { withFileTypes: true }).flatMap(entry => {
    if (['node_modules', 'vendor', 'dist', 'test-results', 'playwright-report'].includes(entry.name)) return []
    const filename = join(directoryPath, entry.name)
    return entry.isDirectory() ? filesBelow(filename) : [filename]
  })
}

function controlsIn(filename, source) {
  const descriptor = parse(source, { filename }).descriptor
  if (!descriptor.template) return []
  const ast = baseParse(descriptor.template.content)
  const controls = []
  const categories = new Map([['BusinessField', 'field'], ['SearchField', 'search'], ['el-button', 'button'], ['el-input', 'input'], ['el-input-number', 'input'], ['el-select', 'input'], ['el-date-picker', 'input'], ['el-switch', 'input'], ['el-checkbox', 'input'], ['el-radio', 'input'], ['el-upload', 'file'], ['el-pagination', 'pagination'], ['FormDrawer', 'overlay'], ['el-dialog', 'overlay'], ['ActionGate', 'permission'], ['UiPermissionGate', 'permission']])
  const walk = node => {
    if (node.type === 1 && categories.has(node.tag)) {
      const properties = Object.fromEntries((node.props || []).map(property => property.type === 6 ? [property.name, property.value?.content ?? true] : [property.name + (property.arg ? ':' + property.arg.content : ''), property.exp?.content ?? true]))
      const line = descriptor.template.loc.start.line - 1 + node.loc.start.line
      controls.push({ id: 'CTRL-' + hash(filename + ':' + line + ':' + node.loc.start.column + ':' + node.tag).slice(0, 12), category: categories.get(node.tag), tag: node.tag, source: filename, line, column: node.loc.start.column, properties, label: properties.label ?? properties['bind:label'] ?? node.children.filter(child => child.type === 2).map(child => child.content.trim()).filter(Boolean).join(' '), status: 'NOT_TESTED' })
    }
    for (const child of node.children || []) walk(child)
  }
  walk(ast)
  return controls
}

const metaResponse = await fetch(config.origin + '/v1/meta', { headers: { Accept: 'application/json' } })
const meta = await metaResponse.json()
const ready = await (await fetch(config.origin + '/v1/health/ready')).json()
const head = execute('git', ['rev-parse', 'HEAD'])
if (metaResponse.status !== 200 || meta.data?.environment !== config.environment || meta.data.commit !== config.expectedCommit || meta.data.spa_build_sha !== config.expectedCommit || head !== config.expectedCommit) throw new Error('CURRENT_AUTHORIZED_DEPLOYMENT_IDENTITY_REQUIRED')
const sourceFiles = ['frontend/src', 'backend/app', 'backend/routes', 'backend/config', 'backend/database/migrations', 'backend/database/seeders', 'scripts', 'deploy/scripts'].flatMap(sourceDirectory => filesBelow(join(root, sourceDirectory))).filter(filename => ['.vue', '.ts', '.mjs', '.cjs', '.php', '.sh'].includes(extname(filename)))
const sourceInventory = []
const controls = []
const sourceCandidates = []
const modelTables = []
for (const absolute of sourceFiles) {
  const filename = normalizePath(relative(root, absolute))
  const source = readFileSync(absolute, 'utf8')
  sourceInventory.push({ file: filename, bytes: Buffer.byteLength(source), lines: source.split(newline).length, sha256: hash(source) })
  if (filename.endsWith('.vue')) controls.push(...controlsIn(filename, source))
  if (filename.startsWith('backend/app/Modules/') && filename.includes('/Models/')) {
    const table = source.match(/[$]table *= *['"]([^'"]+)['"]/)?.[1]
    if (table) modelTables.push({ table, owner: filename.split('/')[3], source: filename, evidence: 'explicit-model-table' })
  }
  for (const match of source.matchAll(/TODO|FIXME|not implemented|placeholder|mock/gi)) sourceCandidates.push({ source: filename, line: source.slice(0, match.index).split(newline).length, marker: match[0], status: 'UNVERIFIED', reason: 'A source marker alone is not runtime evidence' })
}
const pages = parseRegistryPages(read('frontend/src/router/registry.ts'), { includeActions: true })
const catalog = parseCapabilityCatalog(read('backend/app/Modules/IAM/Authorization/CapabilityCatalog.php'))
const openapi = parseOpenApi(read('docs/openapi/openapi.yaml'))
const manifest = JSON.parse(read('docs/generated/page-actions.json'))
const resources = JSON.parse(read('docs/generated/registered-resources.json'))
const actions = Object.values(manifest.pages).flat()
const operations = []
for (const [apiPath, pathItem] of Object.entries(openapi.paths)) for (const [method, operation] of Object.entries(pathItem)) {
  if (!['get', 'post', 'put', 'patch', 'delete', 'options', 'head'].includes(method)) continue
  operations.push({ id: operation.operationId ?? method.toUpperCase() + ' ' + apiPath, method: method.toUpperCase(), path: apiPath, capability: operation['x-capability'] ?? null, parameters: [...(pathItem.parameters || []), ...(operation.parameters || [])], requestBody: operation.requestBody ?? null, responses: Object.keys(operation.responses || {}), status: 'NOT_TESTED' })
}
const routes = JSON.parse(execute('docker', ['exec', '-w', '/var/www/html/backend', 'factoryhr-php-app-1', 'php', 'artisan', 'route:list', '--path=v1', '--json', '--except-vendor']))
const routeOperations = routes.flatMap(route => route.method.split('|').filter(method => method !== 'HEAD').map(method => ({ method, path: '/' + route.uri, middleware: route.middleware, action: route.action, capability: route.middleware.find(value => value.startsWith('capability:'))?.slice('capability:'.length).split(',')[0] ?? null })))
const operationKey = operation => operation.method + ' ' + operation.path
const routeKeys = new Set(routeOperations.map(operationKey))
const contractKeys = new Set(operations.map(operationKey))
const queries = {
  tables: 'SELECT TABLE_NAME AS table_name,ENGINE AS engine FROM information_schema.tables WHERE table_schema=DATABASE() ORDER BY TABLE_NAME',
  columns: 'SELECT TABLE_NAME AS table_name,COLUMN_NAME AS column_name,DATA_TYPE AS data_type,COLUMN_TYPE AS column_type,IS_NULLABLE AS nullable,COLUMN_DEFAULT AS default_value,COLUMN_KEY AS column_key FROM information_schema.columns WHERE table_schema=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION',
  foreignKeys: 'SELECT TABLE_NAME AS table_name,COLUMN_NAME AS column_name,CONSTRAINT_NAME AS constraint_name,REFERENCED_TABLE_NAME AS reference_table,REFERENCED_COLUMN_NAME AS reference_column FROM information_schema.key_column_usage WHERE table_schema=DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME,CONSTRAINT_NAME',
  indexes: 'SELECT TABLE_NAME AS table_name,INDEX_NAME AS index_name,NON_UNIQUE AS non_unique,SEQ_IN_INDEX AS sequence,COLUMN_NAME AS column_name FROM information_schema.statistics WHERE table_schema=DATABASE() ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX',
  migrations: 'SELECT migration,batch FROM migrations ORDER BY id',
  roles: 'SELECT code,status FROM roles ORDER BY code',
  capabilities: 'SELECT code,field_profile_max,state,module_code FROM capabilities ORDER BY code',
  pages: 'SELECT page_code,node_type,menu_visible,state,required_read_code FROM iam_pages ORDER BY page_code',
  pageActions: 'SELECT page_code,action_key,capability_code,state FROM iam_page_actions ORDER BY page_code,action_key',
  roleCapabilities: 'SELECT role_code,capability_code,anchor_type,anchor_mode,field_profile FROM role_capabilities ORDER BY role_code,capability_code,anchor_type',
  rolePages: 'SELECT role_code,page_code FROM role_pages ORDER BY role_code,page_code',
  flags: 'SELECT flag,enabled FROM feature_flags ORDER BY flag',
  company: 'SELECT timezone FROM company_profile',
  employmentGroups: 'SELECT source_type,status,COUNT(*) AS count FROM employments GROUP BY source_type,status',
}
const database = {}
for (const [name, query] of Object.entries(queries)) {
  try { database[name] = select(query) } catch { database[name] = { status: 'BLOCKED', reason: 'READ_ONLY_DATABASE_QUERY_FAILED', query } }
}
database.counts = select('SELECT ' + database.tables.map(table => '(SELECT COUNT(*) FROM ' + tick + table.table_name + tick + ') AS ' + tick + table.table_name + tick).join(','))[0]
const remoteHashes = execute('docker', ['exec', '-w', '/var/www/html/backend', 'factoryhr-php-app-1', 'sh', '-c', 'find app routes config database/migrations database/seeders -type f -name "*.php" -exec sha256sum {} +'])
const parity = remoteHashes.split(newline).map(line => {
  const [runtimeSha, remoteFile] = line.trim().split(/ +/)
  const filename = 'backend/' + remoteFile
  const local = existsSync(join(root, filename)) ? read(filename) : null
  const sourceSha = local === null ? null : hash(local.split(String.fromCharCode(13) + newline).join(newline))
  return { source: filename, runtimeSha256: runtimeSha, normalizedSourceSha256: sourceSha, matches: sourceSha === runtimeSha }
})
const publicSource = read('backend/app/Console/Commands/CapabilityAuditCommand.php')
const publicArray = publicSource.slice(publicSource.indexOf('public const PUBLIC_ALLOWLIST'), publicSource.indexOf('];', publicSource.indexOf('public const PUBLIC_ALLOWLIST')))
const declaredPublic = [...publicArray.matchAll(/'([^']+)'/g)].map(match => '/' + match[1])
const reconciliation = { routeOnly: routeOperations.filter(operation => !contractKeys.has(operationKey(operation))), contractOnly: operations.filter(operation => !routeKeys.has(operationKey(operation))), declaredPublic, unguarded: routeOperations.filter(operation => !operation.capability && !declaredPublic.includes(operation.path)), runtimeParity: { total: parity.length, matched: parity.filter(record => record.matches).length, mismatches: parity.filter(record => !record.matches) } }
const inventory = { run: config.run, recordedAt: new Date().toISOString(), source: { branch: execute('git', ['branch', '--show-current']), head, runtimeCommit: meta.data.commit, frontendBuildSha: meta.data.spa_build_sha, meta, ready }, sourceFiles: sourceInventory, pages, actions, serviceActions: resources.service_actions || [], resources, controls, sourceCandidates, operations, routes: routeOperations, compiledCapabilities: catalog, database, modelTables, reconciliation }
output('inventory.json', inventory)
output('runtime-source-parity.json', parity)
output('before-runtime-routes.json', routes)
output('before-database.json', database)
const cases = [
  ...pages.flatMap(page => ['load', 'refresh', 'direct-url', 'history', 'permissions'].map(scenario => ({ id: 'PAGE-' + page.name + '-' + scenario, featureId: page.name, category: 'page', page: page.path, scenario, requiredApis: page.requiredApis, capability: page.requiredRead, status: 'NOT_TESTED' }))),
  ...actions.map(action => ({ id: 'ACTION-' + action.key, featureId: action.key, category: 'action', ...action, status: 'NOT_TESTED' })),
  ...controls.filter(control => ['field', 'search', 'input', 'button', 'file', 'pagination', 'overlay'].includes(control.category)).flatMap(control => ['normal', 'invalid', 'result'].map(scenario => ({ id: control.id + '-' + scenario, featureId: control.id, category: control.category, source: control.source, line: control.line, label: control.label, scenario, status: 'NOT_TESTED' }))),
  ...operations.flatMap(operation => ['positive', 'unauthenticated', 'no-capability'].map(scenario => ({ id: 'API-' + hash(operationKey(operation)).slice(0, 12) + '-' + scenario, featureId: operation.id, category: 'api', method: operation.method, path: operation.path, capability: operation.capability, scenario, status: 'NOT_TESTED' }))),
]
output('case-register.json', { run: config.run, denominatorPolicy: 'Minimum cases retain NOT_TESTED until current evidence meets every assertion. Static inventory and historical runs are never PASS.', cases })
const summary = { sourceFiles: sourceInventory.length, sourceLines: sourceInventory.reduce((total, file) => total + file.lines, 0), modules: [...new Set(database.capabilities.map(capability => capability.module_code))], pages: pages.length, actions: actions.length, operations: operations.length, apiPaths: Object.keys(openapi.paths).length, capabilities: catalog.length, roles: database.roles.length, tables: database.tables.length, columns: database.columns.length, migrations: database.migrations.length, controls: Object.fromEntries([...new Set(controls.map(control => control.category))].map(category => [category, controls.filter(control => control.category === category).length])), cases: cases.length, reconciliation }
output('inventory-summary.json', summary)
process.stdout.write(JSON.stringify(summary) + newline)
