const path = require('node:path')
const { config, round } = require('./adapt.cjs')
const baseline = require('../../R29_20261228_ae57889a/tools/runtime-baseline.cjs')

module.exports = { ...baseline, expectedCommit: config.expectedCommit, out: round, root: path.resolve(round, '../../../..') }
