const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')

const target = process.argv[2]
const sourceRound = process.argv[3] || '../R29_20261228_ae57889a'

if (!target || !/^run-[a-z0-9-]+\.cjs$/.test(target)) {
  throw new Error('Usage: node run-adapted.cjs <run-script.cjs>')
}

const priorRoundDir = path.resolve(__dirname, sourceRound)
const sourcePath = path.join(priorRoundDir, target)
const filename = path.join(__dirname, target)
const replacements = [
  ['R29_20261228_ae57889a', 'R32_20261228_d4803aa2'],
  ['R30_20261228_attendance-recalculation-audit', 'R32_20261228_d4803aa2'],
  ['542170b496500ffc80a85992715f59e7c257cb69', 'd4803aa297168d371f5a1cf4d60bdf92403625eb'],
  ['ae57889a3bb89574fc7b9c6e1471ae86e79bf343', 'd4803aa297168d371f5a1cf4d60bdf92403625eb'],
  ['R29', 'R32'],
  ['r29', 'r32'],
  ['R30', 'R32'],
  ['r30', 'r32'],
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
