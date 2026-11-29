#!/usr/bin/env node
/**
 * Release-gate verification for the V2.5 real browser evidence.
 *
 * `gate:all` must not treat Playwright collection as execution. This check
 * requires both committed exact-HEAD summaries to report 58/58 executed with
 * zero failures and zero skips. Missing or contradictory evidence fails.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const environments = [
  ['clean', join(root, 'evidence/v25/release-browser-final-clean')],
  ['upgrade', join(root, 'evidence/v25/release-browser-final-upgrade')],
]
let failed = false
for (const [name, dir] of environments) {
  const resultPath = join(dir, 'result.txt')
  const summaryPath = join(dir, 'summary.txt')
  if (!existsSync(resultPath) || !existsSync(summaryPath)) {
    console.error(`BLOCKED: ${name} real-browser evidence is missing (${resultPath}).`)
    failed = true
    continue
  }
  const result = readFileSync(resultPath, 'utf8').trim()
  const summary = readFileSync(summaryPath, 'utf8')
  const line = summary.split('\n').find((entry) => entry.startsWith('total=')) ?? ''
  const match = /total=(\d+) passed=(\d+) failed=(\d+) skipped=(\d+)/.exec(line)
  if (!result.startsWith('PASS:') || match === null || match[2] !== '58' || match[3] !== '0' || match[4] !== '0') {
    console.error(`FAIL: ${name} evidence does not prove 58/58 executed with zero failures/skips.`)
    console.error(`  result=${JSON.stringify(result)} summary=${JSON.stringify(line)}`)
    failed = true
    continue
  }
  console.log(`PASS: ${name} real-browser evidence executed 58/58 with 0 failed, 0 skipped.`)
}
if (failed) process.exit(1)
