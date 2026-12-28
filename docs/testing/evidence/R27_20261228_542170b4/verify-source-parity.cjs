const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')

const root = path.resolve(__dirname, '../../../..')
const partial = require('./after-source-parity.json')
const mismatches = partial.filter(item => !item.matches)
const rows = []

for (const item of mismatches) {
  const containerPath = `/var/www/html/${item.file}`
  const deployed = execFileSync('docker', [
    'exec',
    'factoryhr-php-app-1',
    'sh',
    '-c',
    `tr -d '\\r' < ${containerPath} | sha256sum`,
  ], { encoding: 'utf8' }).trim().split(/\s+/)[0]
  const content = fs.readFileSync(path.join(root, item.file))
    .toString('utf8')
    .replaceAll('\r\n', '\n')
  const local = crypto.createHash('sha256').update(content).digest('hex')
  rows.push({
    file: item.file,
    normalizedDeployedSha: deployed,
    normalizedLocalSha: local,
    matchesAfterLineEndingNormalization: deployed === local,
  })
}

const result = {
  generatedAt: new Date().toISOString(),
  totalHashedFiles: partial.length,
  exactMatches: partial.filter(item => item.matches).length,
  rawMismatches: mismatches.length,
  normalizedMatches: rows.filter(row => row.matchesAfterLineEndingNormalization).length,
  rows,
  conclusion: rows.every(row => row.matchesAfterLineEndingNormalization)
    ? 'All raw mismatches are CRLF-only; LF-normalized deployed and source bytes match.'
    : 'At least one deployed/source difference remains after LF normalization.',
}
fs.writeFileSync(
  path.join(__dirname, 'source-parity-normalized.json'),
  JSON.stringify(result, null, 2) + '\n',
)
process.stdout.write(`${JSON.stringify({
  exactMatches: result.exactMatches,
  rawMismatches: result.rawMismatches,
  normalizedMatches: result.normalizedMatches,
  conclusion: result.conclusion,
})}\n`)
if (result.normalizedMatches !== result.rawMismatches) process.exitCode = 1
