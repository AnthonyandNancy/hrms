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
  ['R29_20261228_ae57889a', 'R31_20261228_ee51582a'],
  ['R30_20261228_attendance-recalculation-audit', 'R31_20261228_ee51582a'],
  ['542170b496500ffc80a85992715f59e7c257cb69', 'ee51582a5aa8404c0465c9ed08b8aabcb6f275c8'],
  ['ae57889a3bb89574fc7b9c6e1471ae86e79bf343', 'ee51582a5aa8404c0465c9ed08b8aabcb6f275c8'],
  ['R29', 'R31'],
  ['r29', 'r31'],
  ['R30', 'R31'],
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

const adaptedModule = new Module(filename, module)
adaptedModule.filename = filename
adaptedModule.paths = Module._nodeModulePaths(__dirname)
adaptedModule._compile(source, filename)
