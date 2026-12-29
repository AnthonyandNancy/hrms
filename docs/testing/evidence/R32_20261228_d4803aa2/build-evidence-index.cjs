const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const root = __dirname
const outputName = 'evidence-index.json'
const files = []

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      walk(absolute)
      continue
    }
    if (entry.name === outputName) continue
    const relative = path.relative(root, absolute).replace(/\\/g, '/')
    const content = fs.readFileSync(absolute)
    files.push({
      path: relative,
      bytes: content.length,
      sha256: crypto.createHash('sha256').update(content).digest('hex'),
    })
  }
}

walk(root)
files.sort((left, right) => left.path.localeCompare(right.path))
const grouped = files.reduce((accumulator, file) => {
  const group = file.path.startsWith('BUG-')
    ? 'defect'
    : file.path.startsWith('mcp/')
      ? 'mcp'
      : /gate|summary|baseline|inventory|source|exit/.test(file.path)
        ? 'control'
        : 'runtime'
  accumulator[group] = (accumulator[group] || 0) + 1
  return accumulator
}, {})
const index = {
  generatedAt: new Date().toISOString(),
  run: 'R32_20261228_d4803aa2',
  sourceHead: 'd4803aa297168d371f5a1cf4d60bdf92403625eb',
  fileCount: files.length,
  totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
  groups: grouped,
  files,
}
fs.writeFileSync(path.join(root, outputName), `${JSON.stringify(index, null, 2)}\n`)
process.stdout.write(`${JSON.stringify({ fileCount: index.fileCount, totalBytes: index.totalBytes, groups: grouped })}\n`)
