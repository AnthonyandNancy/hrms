const path = require('node:path')
const { load } = require('./r34-adapt.cjs')

module.exports = load(path.join(__dirname, '../../R32_20261228_d4803aa2/tools/native-session.cjs'), __dirname)
