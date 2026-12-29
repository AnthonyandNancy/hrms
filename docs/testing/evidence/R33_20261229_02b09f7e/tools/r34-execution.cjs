const fs = require('node:fs')
const path = require('node:path')
const { config, previous, sourceRound } = require('./r34-adapt.cjs')

const execution = path.join(previous, 'R34_20261229_02b09f7e_fresh')
fs.mkdirSync(execution, { recursive: true })
fs.writeFileSync(path.join(execution, 'run.config.json'), `${JSON.stringify({
  ...config,
  run: 'R34_20261229_02b09f7e_fresh',
  origin: 'http://localhost:5180',
  startedAt: new Date().toISOString(),
  sourceRound: path.basename(sourceRound),
  note: 'Independent fresh full audit execution; no credentials or session tokens stored.',
}, null, 2)}\n`)

module.exports = { execution, previous, sourceRound, config }
