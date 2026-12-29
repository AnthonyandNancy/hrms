// R34 audit evidence only. All database access is read-only; no credentials leave Docker.
const fs = require('node:fs')
const path = require('node:path')
const cp = require('node:child_process')
const crypto = require('node:crypto')

const root = path.resolve(__dirname, '../../../../../..')
const out = path.resolve(__dirname, '..')
const expectedCommit = '02b09f7eb093b8a26670f8ef460eec6dfe8e4482'
const sourceCommit = '02b09f7eb093b8a26670f8ef460eec6dfe8e4482'
const base = 'http://localhost:5180'
const appDir = '/var/www/html/backend'

function exec(cmd, args, input) {
  return cp.execFileSync(cmd, args, {
    cwd: root, encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024,
  }).trim()
}

function select(sql) {
  if (!/^SELECT\s/i.test(sql) || /;|\bINTO\b|\bFOR\s+UPDATE\b|\bOUTFILE\b/i.test(sql)) {
    throw new Error('Only a single read-only SELECT is permitted')
  }
  const text = exec('docker', [
    'exec', '-i', 'factoryhr-mysql-1', 'sh', '-c',
    'MYSQL_PWD="$MYSQL_PASSWORD" mysql --default-character-set=utf8mb4 -u"$MYSQL_USER" -D"$MYSQL_DATABASE" -B',
  ], `START TRANSACTION READ ONLY; ${sql}; ROLLBACK;`)
  if (!text) return []
  const [head, ...rows] = text.split(/\r?\n/)
  const keys = head.split('\t')
  return rows.map(row => Object.fromEntries(row.split('\t').map((v, i) => [keys[i], v === 'NULL' ? null : v])))
}

function write(name, data) {
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(path.join(out, name), JSON.stringify(data, null, 2) + '\n')
}

function normalizedSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

async function main(label = 'before') {
  if (!/^(before|after|check\d+)$/.test(label)) throw new Error('Invalid snapshot label')
  const meta = await (await fetch(`${base}/v1/meta`)).json()
  const ready = await (await fetch(`${base}/v1/health/ready`)).json()
  if (meta?.data?.environment !== 'local' || meta.data.commit !== expectedCommit || meta.data.spa_build_sha !== expectedCommit) {
    throw new Error('The authorized local deployment identity changed; stop mutations')
  }
  const gitDelta = exec('git', ['diff', '--name-only', `${expectedCommit}..HEAD`]).split(/\r?\n/).filter(Boolean)
  const reviewedFrontendDelta = new Set([
    'frontend/src/shared/ui/BusinessField.vue',
    'frontend/tests/e2e/real/form-search-conformance.spec.ts',
  ])
  const artifact = {
    run: 'R34_20261229_02b09f7e_fresh', at: new Date().toISOString(), timeZone: 'Asia/Singapore',
    base, branch: exec('git', ['branch', '--show-current']), head: exec('git', ['rev-parse', 'HEAD']),
    expectedCommit, sourceCommit, meta, ready, gitDelta,
    reviewedFrontendDelta: [...reviewedFrontendDelta],
    frontendBuildSha: expectedCommit,
    deployedAsset: (await (await fetch(`${base}/`)).text()).match(/src="([^"]+\.js)"/)?.[1] ?? null,
    runtimeEnv: exec('docker', ['exec', 'factoryhr-php-app-1', 'sh', '-c',
      'printenv | grep -E "^(APP_ENV|APP_DEBUG|APP_URL|APP_TIMEZONE|APP_COMMIT|DB_CONNECTION|DB_DATABASE|QUEUE_CONNECTION|IAM_MFA_ENABLED|MAIL_MAILER)="']),
    projectContainers: exec('docker', ['ps', '--filter', 'name=factoryhr-', '--format', '{{.Names}}|{{.Image}}|{{.Status}}|{{.Ports}}']),
    db: {},
  }
  const queries = {
    tables: 'SELECT TABLE_NAME AS table_name,ENGINE AS engine FROM information_schema.tables WHERE table_schema=DATABASE() ORDER BY TABLE_NAME',
    columns: 'SELECT TABLE_NAME AS table_name,COLUMN_NAME AS column_name,ORDINAL_POSITION AS ordinal,DATA_TYPE AS data_type,COLUMN_TYPE AS column_type,IS_NULLABLE AS nullable,COLUMN_DEFAULT AS default_value,COLUMN_KEY AS column_key,EXTRA AS extra FROM information_schema.columns WHERE table_schema=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION',
    indexes: 'SELECT TABLE_NAME AS table_name,INDEX_NAME AS index_name,NON_UNIQUE AS non_unique,SEQ_IN_INDEX AS sequence,COLUMN_NAME AS column_name FROM information_schema.statistics WHERE table_schema=DATABASE() ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX',
    foreignKeys: 'SELECT TABLE_NAME AS table_name,COLUMN_NAME AS column_name,CONSTRAINT_NAME AS constraint_name,REFERENCED_TABLE_NAME AS reference_table,REFERENCED_COLUMN_NAME AS reference_column FROM information_schema.key_column_usage WHERE table_schema=DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME,CONSTRAINT_NAME',
    migrations: 'SELECT migration,batch FROM migrations ORDER BY id',
    roles: 'SELECT code,status FROM roles ORDER BY code',
    capabilities: 'SELECT code,field_profile_max,state,module_code FROM capabilities ORDER BY code',
    pages: 'SELECT page_code,node_type,menu_visible,state,required_read_code FROM iam_pages ORDER BY page_code',
    pageActions: 'SELECT page_code,action_key,capability_code,state FROM iam_page_actions ORDER BY page_code,action_key',
    roleCapabilities: 'SELECT role_code,capability_code,anchor_type,anchor_mode,field_profile FROM role_capabilities ORDER BY role_code,capability_code,anchor_type',
    flags: 'SELECT flag,enabled FROM feature_flags ORDER BY flag',
    company: 'SELECT timezone FROM company_profile',
    employmentGroups: 'SELECT source_type,status,COUNT(*) AS n FROM employments GROUP BY source_type,status',
    demoActors: "SELECT CASE u.username WHEN 'demo.admin' THEN 'A' WHEN 'demo.hr' THEN 'H' WHEN 'demo.manager' THEN 'M' WHEN 'demo.employee' THEN 'E' WHEN 'demo.payroll' THEN 'P' WHEN 'demo.payroll.approver' THEN 'Q' WHEN 'demo.payroll.publisher' THEN 'R' END AS actor,u.status,ur.role_code,ur.valid_from_date,ur.valid_to_date FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.id AND ur.auth_version=u.auth_version AND ur.state='ACTIVE' WHERE u.username LIKE 'demo.%' ORDER BY actor,role_code",
  }
  for (const [key, query] of Object.entries(queries)) artifact.db[key] = select(query)
  const tableNames = artifact.db.tables.map(t => t.table_name)
  artifact.db.counts = select('SELECT ' + tableNames.map(t => `(SELECT COUNT(*) FROM \`${t}\`) AS \`${t}\``).join(','))[0]
  const routes = JSON.parse(exec('docker', ['exec', '-w', appDir, 'factoryhr-php-app-1', 'php', 'artisan', 'route:list', '--path=v1', '--json', '--except-vendor']))
  write(`${label}-runtime-routes.json`, routes)
  const hashes = exec('docker', ['exec', '-w', appDir, 'factoryhr-php-app-1', 'sh', '-c',
    'find app routes config database/migrations database/seeders -type f -name "*.php" -exec sh -c \'for f do h=$(tr -d "\\r" < "$f" | sha256sum | cut -d" " -f1); printf "%s  %s\\n" "$h" "$f"; done\' sh {} +']).split(/\r?\n/).map(line => {
    const match = line.match(/^([a-f0-9]{64})\s+(.+)$/)
    if (!match) throw new Error('Invalid runtime hash output')
    const file = 'backend/' + match[2]
    const local = path.join(root, file)
    const sourceSha = fs.existsSync(local)
      ? normalizedSha256(fs.readFileSync(local).toString('utf8').replace(/\r\n?/g, '\n'))
      : null
    return { file, deployedSha: match[1], sourceSha, matches: sourceSha === match[1] }
  })
  write(`${label}-source-parity.json`, hashes)
  const mismatches = hashes.filter(h => !h.matches)
  if (mismatches.length > 0) {
    throw new Error(`Runtime and audited source differ in ${mismatches.length} PHP files`)
  }
  artifact.routeCount = routes.length
  artifact.sourceParity = {
    normalization: 'UTF-8 content with CRLF and lone CR normalized to LF before SHA-256',
    files: hashes.length,
    matched: hashes.filter(h => h.matches).length,
    mismatches: hashes.filter(h => !h.matches),
  }
  write(`${label}-runtime.json`, artifact)
  // Copy, never modify, the prior-round real MCP helper into this round's evidence.
  const prior = path.join(root, 'docs/testing/evidence/R25/tools/mcp-session.cjs')
  const current = path.join(__dirname, 'mcp-session.cjs')
  if (!fs.existsSync(current)) {
    let source = fs.readFileSync(prior, 'utf8').replace(/R25/g, 'R34').replace(/r25/g, 'r34')
    source = source.replace('this.tools = listed.result.tools.map(t => t.name)',
      'this.toolDefinitions = listed.result.tools; this.tools = this.toolDefinitions.map(t => t.name)')
    fs.writeFileSync(current, source)
  }
  const { McpSession } = require(current)
  const session = new McpSession('R34-capability-probe')
  try {
    await session.connect()
    write('mcp-tools.json', { at: new Date().toISOString(), tools: session.toolDefinitions })
  } finally {
    await session.close()
  }
  process.stdout.write(JSON.stringify({ at: artifact.at, label, commit: meta.data.commit,
    routes: routes.length, tables: tableNames.length, columns: artifact.db.columns.length,
    roles: artifact.db.roles.length, capabilities: artifact.db.capabilities.length,
    pages: artifact.db.pages.length, sourceParity: artifact.sourceParity }, null, 2) + '\n')
}

module.exports = { select, exec, write, root, out, base, expectedCommit, appDir }
if (require.main === module) main(process.argv[2]).catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1 })
