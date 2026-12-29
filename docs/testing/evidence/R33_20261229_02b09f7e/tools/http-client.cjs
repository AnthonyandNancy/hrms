const path = require('node:path')
const { load, oldRound } = require('./adapt.cjs')

module.exports = load(path.join(oldRound, 'tools/http-client.cjs'), __dirname)
