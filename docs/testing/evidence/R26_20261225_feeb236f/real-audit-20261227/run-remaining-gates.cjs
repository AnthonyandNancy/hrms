const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '../../../../..')
const outDir = __dirname
const php = path.join(root, '.tools', 'php', 'php.exe')
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'

const gates = [
  ['backend:pint', 'backend', php, ['vendor/bin/pint', '--test']],
  ['backend:phpstan', 'backend', php, ['-d', 'memory_limit=1G', 'vendor/bin/phpstan', 'analyse', '--no-progress']],
  ['backend:capability', 'backend', php, ['artisan', 'capability:audit']],
  ['backend:arch', 'backend', php, ['artisan', 'arch:test']],
  ['contract:openapi-lint', '.', process.execPath, ['deploy/scripts/openapi-lint.mjs']],
  ['contract:openapi-validate', '.', pnpm, ['openapi:validate']],
  ['contract:actions-check', '.', pnpm, ['actions:check']],
  ['contract:action-manifest', '.', process.execPath, ['scripts/audit_action_manifest.mjs']],
  ['contract:openapi-check', '.', pnpm, ['openapi:check']],
  ['frontend:typecheck', '.', pnpm, ['typecheck']],
  ['frontend:lint', '.', pnpm, ['lint']],
  ['frontend:unit', '.', pnpm, ['test:unit']],
  ['frontend:build', 'frontend', pnpm, ['run', 'build']],
  ['product:page-model', '.', process.execPath, ['scripts/audit_page_model.mjs']],
  ['product:ui-primitives', '.', process.execPath, ['scripts/audit_ui_primitives.mjs']],
  ['product:user-copy', '.', process.execPath, ['scripts/audit_user_copy.mjs']],
  ['product:page-components', '.', process.execPath, ['scripts/audit_page_components.mjs']],
  ['product:route-coverage', '.', process.execPath, ['scripts/audit_route_coverage.mjs']],
  ['product:frontend-modules', '.', process.execPath, ['scripts/audit_frontend_modules.mjs']],
  ['product:single-company', '.', process.execPath, ['scripts/audit_single_company.mjs']],
  ['e2e:real-evidence', '.', process.execPath, ['scripts/verify_v25_real_gate_evidence.mjs']],
]

const rows = [{
  id: 'backend:phpunit',
  status: 1,
  seconds: 1165.8,
  log: 'gate-all.log',
  note: 'Deterministic failure: V27RoleAdminApiTest query budget 17, actual 18; 3465/3467 pass, 1 skip.',
}]

for (const [id, cwd, command, args] of gates) {
  const started = Date.now()
  const env = { ...process.env }
  if (id === 'frontend:build') env.VITE_API_MODE = 'http'
  const result = spawnSync(command, args, {
    cwd: path.join(root, cwd),
    env,
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    shell: process.platform === 'win32' && command === pnpm,
  })
  const seconds = (Date.now() - started) / 1000
  const logName = `${id.replaceAll(':', '-')}.log`
  fs.writeFileSync(
    path.join(outDir, logName),
    `${result.stdout || ''}${result.stderr || ''}`,
  )
  const status = result.error ? 2 : (result.status ?? 1)
  rows.push({
    id,
    status,
    seconds,
    log: logName,
    note: result.error ? result.error.message : null,
  })
  process.stdout.write(`${status === 0 ? 'PASS' : 'FAIL'} ${id} ${seconds.toFixed(1)}s\n`)
}

fs.writeFileSync(
  path.join(outDir, 'remaining-gate-matrix.json'),
  JSON.stringify({
    generatedAt: new Date().toISOString(),
    failed: rows.filter(row => row.status !== 0).map(row => row.id),
    rows,
  }, null, 2) + '\n',
)
process.exitCode = rows.some(row => row.status !== 0) ? 1 : 0
