const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const dir = __dirname
const deployedFile = path.join(dir, 'runtime-diffs', 'deployed-AppShell.js')
const localFile = path.join(dir, '../../../..', 'frontend/dist/assets/AppShell-BDRG6HQQ.js')
const deployed = fs.readFileSync(deployedFile, 'utf8')
const local = fs.readFileSync(localFile, 'utf8')
const normalize = (text) => text.replace(/-[A-Za-z0-9_-]{8}\.js/g, '-HASH.js')
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex')
const result = {
  generatedAt: new Date().toISOString(),
  run: 'R32_20261228_d4803aa2',
  runtimeMeta: JSON.parse(fs.readFileSync(path.join(dir, 'final-health-meta.json'), 'utf8')),
  deployed: {
    mainAsset: 'index-5Gi31lKw.js',
    mainSha256: '39a711593e7b6061a6a241597d7dbce856be626b37e1d303ea46ee5a2517092d',
    mainBytes: 1269440,
    appShellAsset: 'AppShell-PEvYu7_w.js',
    appShellBytes: fs.statSync(deployedFile).size,
    appShellSha256: sha(deployed),
  },
  localRebuildSameMetadata: {
    mainAsset: 'index-BUsyiGSy.js',
    mainSha256: 'cd0badd46aa1b51e890a31460b48176e443ea586e721b467b4f7d8e646ee237f',
    mainBytes: fs.statSync(localFile.replace('AppShell-BDRG6HQQ.js', 'index-BUsyiGSy.js')).size,
    appShellAsset: 'AppShell-BDRG6HQQ.js',
    appShellBytes: fs.statSync(localFile).size,
    appShellSha256: sha(local),
  },
  appShellImportHashedNormalizedMatch: sha(normalize(deployed)) === sha(normalize(local)),
  conclusion: 'The release image and source commit metadata match and the tested behavior comes from the deployed d4803aa2 image. A local rebuild with the same VITE_* values did not produce byte-identical chunk hashes; exact cross-platform artifact reproducibility remains UNVERIFIED, not a product PASS.',
}
fs.writeFileSync(path.join(dir, 'build-reproducibility.json'), `${JSON.stringify(result, null, 2)}\n`)
process.stdout.write(`${JSON.stringify({
  normalizedMatch: result.appShellImportHashedNormalizedMatch,
  conclusion: result.conclusion,
})}\n`)
