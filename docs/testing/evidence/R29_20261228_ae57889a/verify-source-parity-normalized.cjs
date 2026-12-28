const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')

const root = path.resolve(__dirname, '../../../..')
const parity = JSON.parse(fs.readFileSync(path.join(__dirname, 'after-source-parity.json'), 'utf8'))
const rows = parity.filter(row => !row.matches).map((row) => {
  const relative = row.file.replace(/^backend\//, '')
  const deployed = execFileSync(
    'docker',
    ['exec', 'factoryhr-php-app-1', 'cat', `/var/www/html/backend/${relative}`],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
  )
  const local = fs.readFileSync(path.join(root, row.file), 'utf8')
  const normalize = value => value.replace(/\r\n/g, '\n')
  const sha = value => crypto.createHash('sha256').update(normalize(value), 'utf8').digest('hex')
  return {
    file: row.file,
    deployedSha: row.deployedSha,
    sourceSha: row.sourceSha,
    deployedNormalizedSha: sha(deployed),
    sourceNormalizedSha: sha(local),
    normalizedMatches: sha(deployed) === sha(local),
    deployedLineEndings: {
      crlf: (deployed.match(/\r\n/g) || []).length,
      lf: (deployed.match(/(?<!\r)\n/g) || []).length,
    },
    sourceLineEndings: {
      crlf: (local.match(/\r\n/g) || []).length,
      lf: (local.match(/(?<!\r)\n/g) || []).length,
    },
  }
})

const result = {
  checkedAt: new Date().toISOString(),
  comparedFileCount: parity.length,
  rawMismatchCount: parity.filter(row => !row.matches).length,
  normalizedMatchCount: rows.filter(row => row.normalizedMatches).length,
  rows,
}
fs.writeFileSync(path.join(__dirname, 'source-parity-normalized.json'), JSON.stringify(result, null, 2) + '\n')
process.stdout.write(`${JSON.stringify(result)}\n`)
if (rows.some(row => !row.normalizedMatches)) process.exitCode = 1
