const path = require('node:path')
const { load, oldRound } = require('./tools/adapt.cjs')

const script = process.argv[2]
const allowed = new Set(['run-api-sweep.cjs', 'run-business-loops.cjs', 'run-business-loop-corrections.cjs', 'run-targeted-terminal-corrections.cjs', 'run-runtime-audit.cjs', 'run-ui-regression.cjs', 'run-payroll-r29.cjs', 'run-attendance-recalc.cjs', 'run-cleanup-r29.cjs'])
if (!allowed.has(script)) throw new Error('REVIEWED_TEST_SCRIPT_REQUIRED')
load(path.join(oldRound, script), __dirname)
