const test = require('node:test')
const assert = require('node:assert/strict')
const { expectedCommit } = require('./runtime-baseline.cjs')

test('baseline identity is the observed 40-character deployed revision', () => {
  assert.equal(expectedCommit, 'feeb236fe23cd2d9601058e716d24a3aef5d48b2')
  assert.match(expectedCommit, /^[0-9a-f]{40}$/)
})
