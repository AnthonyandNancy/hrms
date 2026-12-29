const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')

const previous = path.resolve(__dirname, '..')
const config = JSON.parse(fs.readFileSync(path.join(previous, 'run.config.json'), 'utf8'))
const sourceRound = path.resolve(previous, '../R32_20261228_d4803aa2')

function load(filename, directory) {
  const absolute = path.resolve(filename)
  if (!absolute.startsWith(sourceRound + path.sep)) throw new Error('ONLY_REVIEWED_PRIOR_TEST_SOURCE_IS_ALLOWED')
  let source = fs.readFileSync(absolute, 'utf8')
  const replacements = [
    ['R32_20261228_d4803aa2', config.run],
    ['R29_20261228_ae57889a', config.run],
    ['R30_20261228_attendance-recalculation-audit', config.run],
    ['d4803aa297168d371f5a1cf4d60bdf92403625eb', config.expectedCommit],
    ['ae57889a3bb89574fc7b9c6e1471ae86e79bf343', config.expectedCommit],
    ['542170b496500ffc80a85992715f59e7c257cb69', config.expectedCommit],
    ['2026-12-28', '2026-12-29'],
    ['20261228', '20261229'],
    ['R32', 'R33'],
    ['r32', 'r33'],
    ['R29', 'R33'],
    ['r29', 'r33'],
    ['R30', 'R33'],
    ['r30', 'r33'],
    ['65000', '55000'],
  ]
  for (const [from, to] of replacements) source = source.split(from).join(to)
  const virtualFile = path.join(directory, path.basename(absolute))
  const adapted = new Module(virtualFile, module)
  adapted.filename = virtualFile
  adapted.paths = Module._nodeModulePaths(directory)
  adapted._compile(source, virtualFile)
  return adapted.exports
}

module.exports = { load, config, sourceRound, previous }
