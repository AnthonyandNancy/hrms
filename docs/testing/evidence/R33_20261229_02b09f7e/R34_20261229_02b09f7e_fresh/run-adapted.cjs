const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')

const target = process.argv[2]
const sourceRound = process.argv[3] || '../R34_20261229_02b09f7e_fresh'

if (!target || !/^run-[a-z0-9-]+\.cjs$/.test(target)) {
  throw new Error('Usage: node run-adapted.cjs <run-script.cjs>')
}

const priorRoundDir = path.resolve(__dirname, sourceRound)
const sourcePath = path.join(priorRoundDir, target)
const filename = path.join(__dirname, target)
const replacements = [
  ['R34_20261229_02b09f7e_fresh', 'R34_20261229_02b09f7e_fresh'],
  ['R34_20261229_02b09f7e_fresh', 'R34_20261229_02b09f7e_fresh'],
  ['02b09f7eb093b8a26670f8ef460eec6dfe8e4482', '02b09f7eb093b8a26670f8ef460eec6dfe8e4482'],
  ['02b09f7eb093b8a26670f8ef460eec6dfe8e4482', '02b09f7eb093b8a26670f8ef460eec6dfe8e4482'],
  ['R34', 'R34'],
  ['r34', 'r34'],
  ['R34', 'R34'],
  ['r34', 'r34'],
]
const extraReplacements = process.env.AUDIT_REPLACEMENTS_JSON
  ? JSON.parse(process.env.AUDIT_REPLACEMENTS_JSON)
  : []

if (!Array.isArray(extraReplacements)
  || extraReplacements.some(pair => !Array.isArray(pair) || pair.length !== 2)) {
  throw new Error('AUDIT_REPLACEMENTS_JSON must be an array of [from, to] string pairs')
}

replacements.unshift(...extraReplacements)

let source = fs.readFileSync(sourcePath, 'utf8')

for (const [from, to] of replacements) {
  source = source.split(from).join(to)
}

if (process.env.AUDIT_COMPILE_ONLY === '1') {
  fs.writeFileSync(filename, source)
  process.stdout.write(`COMPILED ${target}\n`)
  process.exit(0)
}

const adaptedModule = new Module(filename, module)
adaptedModule.filename = filename
adaptedModule.paths = Module._nodeModulePaths(__dirname)
adaptedModule._compile(source, filename)
