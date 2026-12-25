// Read-only database helper for the R25 audit. Credentials never enter logs or evidence.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '../../../../..')
const envText = fs.readFileSync(path.join(root, 'deploy/compose/.env'), 'utf8')
const env = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .filter(line => /^[A-Z0-9_]+=/.test(line))
    .map(line => {
      const i = line.indexOf('=')
      return [line.slice(0, i), line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')]
    }),
)

function runMysql(sql, noHeaders) {
  const wrapped = `START TRANSACTION READ ONLY;\n${sql.trim().replace(/;+\s*$/, '')};\nROLLBACK;`
  const args = [
    'exec',
    '-i',
    '-e',
    'MYSQL_PWD',
    'factoryhr-mysql-1',
    'mysql',
    `-u${env.DB_USERNAME}`,
    '-B',
    '--raw',
    '--default-character-set=utf8mb4',
  ]
  if (noHeaders) args.push('-N')
  args.push(env.DB_DATABASE, '-e', wrapped)
  const result = spawnSync(
    'docker',
    args,
    {
      encoding: 'utf8',
      maxBuffer: 128 * 1024 * 1024,
      env: { ...process.env, MYSQL_PWD: env.DB_PASSWORD },
    },
  )
  if (result.status !== 0) {
    throw new Error(`read-only query failed (${result.status}): ${String(result.stderr).slice(0, 500)}`)
  }
  return result.stdout
}

function query(sql) {
  return runMysql(sql, false)
}

function rows(sql) {
  const text = query(sql)
  if (!text.trim()) return []
  const lines = text.replace(/\r/g, '').trimEnd().split('\n')
  const headers = lines.shift().split('\t')
  return lines.map(line => {
    const cells = line.split('\t')
    return Object.fromEntries(headers.map((h, i) => [h, cells[i] === 'NULL' ? null : cells[i]]))
  })
}

function one(sql) {
  return rows(sql)[0] || null
}

function scalar(sql) {
  const text = runMysql(sql, true)
  const first = text.replace(/\r/g, '').split('\n')[0] || ''
  if (!first) return null
  const value = first.split('\t')[0]
  return value === 'NULL' ? null : value
}

module.exports = { query, rows, one, scalar, root }

if (require.main === module) {
  const sql = process.argv.slice(2).join(' ') || 'SELECT 1 AS ok'
  process.stdout.write(query(sql))
}
