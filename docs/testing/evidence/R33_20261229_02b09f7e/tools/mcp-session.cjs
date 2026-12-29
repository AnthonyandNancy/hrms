const prior = require('../../R29_20261228_ae57889a/tools/mcp-session.cjs')

function composeEnv() {
  const credential = process.env.HRMS_DEMO_PASSWORD || process.env.DEMO_SEED_PASSWORD
  if (!credential) throw new Error('AUTHORIZED_TEST_CREDENTIAL_REQUIRED')
  return { DEMO_SEED_PASSWORD: credential }
}

module.exports = { ...prior, composeEnv }
