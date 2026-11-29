#!/usr/bin/env node
/**
 * V2.5 real-browser release gate.
 *
 * Executes (never --list) the Playwright real-backend suite against a running
 * exact-HEAD stack, then parses the JSON reporter output. Any failed, skipped,
 * interrupted or "did not run" test makes the gate fail. Unset credentials or
 * an unreachable stack are reported as BLOCKED, never PASS.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const frontend = join(root, 'frontend')
const evidenceDir = process.env.RELEASE_EVIDENCE_DIR ?? join(root, 'evidence', 'v25', 'release-browser')
const reportPath = join(evidenceDir, 'playwright-report.json')
const logPath = join(evidenceDir, 'playwright-run.log')
mkdirSync(evidenceDir, { recursive: true })

const password = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''
if (!password) {
  console.error('BLOCKED: set HRMS_DEMO_PASSWORD (or DEMO_SEED_PASSWORD) to the synthetic demo password.')
  writeFileSync(join(evidenceDir, 'result.txt'), 'BLOCKED: missing HRMS_DEMO_PASSWORD\n')
  process.exit(2)
}

const frontendUrl = process.env.HRMS_FRONTEND_URL ?? 'http://127.0.0.1:5181'
const backendUrl = process.env.HRMS_BACKEND_URL ?? frontendUrl
const result = spawnSync(
  'pnpm',
  ['exec', 'playwright', 'test', '--config=playwright.real.config.ts', '--reporter=json'],
  {
    cwd: frontend,
    env: {
      ...process.env,
      HRMS_DEMO_PASSWORD: password,
      HRMS_FRONTEND_URL: frontendUrl,
      HRMS_BACKEND_URL: backendUrl,
      RELEASE_EVIDENCE_DIR: evidenceDir,
      PLAYWRIGHT_JSON_OUTPUT_NAME: reportPath,
    },
    encoding: 'utf8',
    shell: process.platform === 'win32',
    maxBuffer: 128 * 1024 * 1024,
  },
)
const combined = `${result.stdout ?? ''}\n${result.stderr ?? ''}\n`
writeFileSync(logPath, combined, 'utf8')

if (result.error) {
  console.error(`BLOCKED: Playwright could not start: ${result.error.message}`)
  writeFileSync(join(evidenceDir, 'result.txt'), `BLOCKED: ${result.error.message}\n`)
  process.exit(2)
}

if (!existsSync(reportPath)) {
  console.error('FAIL: Playwright did not write a JSON report.')
  writeFileSync(join(evidenceDir, 'result.txt'), 'FAIL: missing Playwright JSON report\n')
  process.exit(1)
}

const report = JSON.parse(readFileSync(reportPath, 'utf8'))
const tests = []
function walk(suite) {
  for (const spec of suite.specs ?? []) {
    for (const testCase of spec.tests ?? []) {
      for (const result of testCase.results ?? []) {
        tests.push({
          title: `${suite.title ? `${suite.title} › ` : ''}${spec.title}`,
          project: testCase.projectName ?? 'unknown',
          status: result.status,
        })
      }
    }
  }
  for (const child of suite.suites ?? []) walk(child)
}
for (const suite of report.suites ?? []) walk(suite)

const skipped = tests.filter((test) => test.status === 'skipped')
const failed = tests.filter((test) => test.status === 'failed' || test.status === 'interrupted')
const passed = tests.filter((test) => test.status === 'passed')
const notRun = report.stats?.expected !== undefined && tests.length < report.stats.expected

const lines = [
  `# V2.5 real-browser gate ${new Date().toISOString()}`,
  `frontend=${frontendUrl}`,
  `backend=${backendUrl}`,
  `total=${tests.length} passed=${passed.length} failed=${failed.length} skipped=${skipped.length}`,
  `expected=${report.stats?.expected ?? 'unknown'} unexpected=${report.stats?.unexpected ?? 'unknown'} flaky=${report.stats?.flaky ?? 'unknown'}`,
  '',
]
for (const test of tests) lines.push(`${test.status.toUpperCase()} [${test.project}] ${test.title}`)
writeFileSync(join(evidenceDir, 'summary.txt'), lines.join('\n') + '\n')

console.log(lines.slice(0, 5).join('\n'))

if (failed.length > 0 || skipped.length > 0 || notRun) {
  console.error(`FAIL: ${failed.length} failed, ${skipped.length} skipped, notRun=${notRun}`)
  writeFileSync(join(evidenceDir, 'result.txt'), `FAIL: failed=${failed.length} skipped=${skipped.length} notRun=${notRun}\n`)
  process.exit(1)
}

if (passed.length === 0) {
  console.error('FAIL: no tests executed.')
  writeFileSync(join(evidenceDir, 'result.txt'), 'FAIL: no tests executed\n')
  process.exit(1)
}

writeFileSync(join(evidenceDir, 'result.txt'), `PASS: ${passed.length} tests passed\n`)
console.log(`PASS: ${passed.length} real browser tests executed.`)
console.log(`evidence: ${evidenceDir}`)
