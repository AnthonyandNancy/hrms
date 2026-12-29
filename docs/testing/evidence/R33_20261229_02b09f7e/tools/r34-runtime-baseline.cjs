const path = require('node:path')
const { config, previous } = require('./r34-adapt.cjs')
const baseline = require('../../R32_20261228_d4803aa2/tools/runtime-baseline.cjs')

module.exports = { ...baseline, expectedCommit: config.expectedCommit, sourceCommit: config.expectedCommit, out: previous, root: path.resolve(previous, '../../../..') }
