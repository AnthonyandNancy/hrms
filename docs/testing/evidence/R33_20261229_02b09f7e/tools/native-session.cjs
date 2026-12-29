const path = require('node:path')
const { load, oldRound } = require('./adapt.cjs')

module.exports = load(path.join(oldRound, 'tools/native-session.cjs'), __dirname)
