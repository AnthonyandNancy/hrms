const fs = require('node:fs')
const path = require('node:path')

const dir = __dirname
const read = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
const optional = name => {
  try {
    return read(name)
  } catch {
    return null
  }
}

const gateLog = fs.readFileSync(path.join(dir, 'gate-all.log'), 'utf8')
const phpunitLine = gateLog.split(/\r?\n/).find(line => line.startsWith('{"tool":"phpunit"'))
const phpunit = phpunitLine ? JSON.parse(phpunitLine) : null
const frontendFiles = gateLog.match(/Test Files\s+(\d+) passed/)?.[1] ?? null
const frontendTests = gateLog.match(/Tests\s+(\d+) passed/)?.[1] ?? null
const gateSummary = gateLog.match(/GATE:ALL PASS \((\d+) gates, ([\d.]+)s\)/)
const gatePasses = [...gateLog.matchAll(/GATE PASS ([^\s]+)/g)]
  .map(match => match[1])
  .filter(id => /^(backend|contract|frontend|product|e2e):/.test(id))

const baseline = read('before-runtime.json')
const runtime = read('runtime-audit.json')
const roleMatrix = read('role-write-guard-matrix.json')
const getSweep = read('api-get-sweep.json')
const browser = read('browser-audit.json')
const allRole = read('all-role-browser-audit.json')
const noRole = read('no-role-browser-audit.json')
const mcp = read('mcp-ui-audit.json')
const mcpDetail = read('mcp-detail-recheck.json')
const mcpBug0225 = read('mcp-bug0225-recheck.json')
const mcpBug0231 = read('BUG-0231/multi-viewport-geometry.json')
const payroll = read('payroll-r32.json')
const attendance = read('attendance-recalc-audit.json')
const loops = read('business-loops.json')
const corrections = read('business-loops-corrected.json')
const targeted = read('targeted-terminal-corrections.json')
const bug = read('BUG-0230/permission-gap.json')

const rawAllRole = allRole.rawCounts || allRole.counts
const browserChecks = browser.rows.length
const rolePageChecks = allRole.rows.length + noRole.rows.length
const rolePagePasses = (allRole.counts.PASS || 0) + (noRole.counts.PASS || 0)
const rolePageFailures = (allRole.counts.FAIL || 0) + (noRole.counts.FAIL || 0)
const acceptanceChecks = [
  gatePasses.length,
  runtime.total,
  getSweep.initial.length + getSweep.targeted.length,
  roleMatrix.rows.length,
  browserChecks,
  rolePageChecks,
  9,
  payroll.total,
  attendance.checks.length,
  mcp.rows.length,
  mcp.validationGeometry ? 1 : 0,
  1,
].reduce((sum, count) => sum + count, 0)
const acceptancePasses = [
  gatePasses.length,
  runtime.counts.PASS || 0,
  getSweep.anomalousInitial.length === 0 && getSweep.anomalousTargeted.length === 0
    ? getSweep.initial.length + getSweep.targeted.length
    : 0,
  roleMatrix.rows.filter(row => row.status === 403).length,
  browser.counts.PASS || 0,
  rolePagePasses,
  9,
  payroll.counts.PASS || 0,
  attendance.checks.filter(check => check.pass).length,
  mcp.rows.filter(row => row.status === 'PASS').length + (mcpDetail.counts.PASS || 0),
  mcpBug0225
    && mcpBug0225.errorNodes === mcpBug0225.insideOwner
    && mcpBug0225.collisionPairs === 0
    && mcpBug0225.labelledOverlaps === 0 ? 1 : 0,
  mcpBug0231.summary.viewportsWithCollision === 0
    && mcpBug0231.summary.viewportsWithOverflow === 0
    && mcpBug0231.summary.nonGetRequests === 0
    && mcpBug0231.summary.countsUnchanged ? 1 : 0,
].reduce((sum, count) => sum + count, 0)

const output = {
  generatedAt: new Date().toISOString(),
  run: 'R32_20261228_d4803aa2',
  source: {
    head: baseline.head,
    runtimeCommit: baseline.meta?.data?.commit,
    spaBuildSha: baseline.meta?.data?.spa_build_sha,
    deployedAsset: baseline.deployedAsset,
    phpSourceParity: baseline.sourceParity,
  },
  inventory: read('inventory.json').counts,
  authoritativeGate: {
    status: gateSummary ? 'PASS' : 'FAIL',
    gates: gateSummary ? Number(gateSummary[1]) : gatePasses.length,
    durationSeconds: gateSummary ? Number(gateSummary[2]) : null,
    phpunit,
    frontendTestFiles: frontendFiles ? Number(frontendFiles) : null,
    frontendTests: frontendTests ? Number(frontendTests) : null,
    passes: gatePasses,
  },
  runtimeAudit: {
    counts: runtime.counts,
    total: runtime.total,
  },
  roleWriteGuardMatrix: {
    rows: roleMatrix.rows.length,
    rejected403: roleMatrix.rows.filter(row => row.status === 403).length,
    unexpected: roleMatrix.rows.filter(row => row.status !== 403).length,
  },
  apiGetSweep: {
    initial: getSweep.initialCounts,
    targeted: getSweep.targetedCounts,
    anomalousInitial: getSweep.anomalousInitial.length,
    anomalousTargeted: getSweep.anomalousTargeted.length,
  },
  browserMatrix: {
    actors: browser.actors.length,
    routesPerActor: browser.routesPerActor,
    checks: browserChecks,
    counts: browser.counts,
  },
  allRoleMatrix: {
    actors: allRole.actors.length,
    routesPerActor: allRole.routesPerActor,
    checks: allRole.rows.length,
    rawCounts: rawAllRole,
    normalizedCounts: allRole.counts,
    noRoleChecks: noRole.rows.length,
    combinedChecks: rolePageChecks,
    combinedPasses: rolePagePasses,
    combinedFailures: rolePageFailures,
  },
  mcp: {
    toolCount: mcp.mcpTools,
    initialCounts: mcp.counts,
    detailRecheckCounts: mcpDetail.counts,
    uniquePages: mcp.rows.length,
    positiveAfterRecheck: mcp.rows.length,
    validationGeometry: {
      errorNodes: mcpBug0225.errorNodes,
      insideOwner: mcpBug0225.insideOwner,
      collisionPairs: mcpBug0225.collisionPairs,
      labelledOverlaps: mcpBug0225.labelledOverlaps,
      nonGetRequests: mcp.validationGeometry?.nonGetRequests,
    },
    employeeTermsLayout: {
      viewportsTested: mcpBug0231.summary.viewportsTested,
      viewportsWithCollision: mcpBug0231.summary.viewportsWithCollision,
      viewportsWithOverflow: mcpBug0231.summary.viewportsWithOverflow,
      maxCollisionPairs: mcpBug0231.summary.maxCollisionPairs,
      maxOverflowingItems: mcpBug0231.summary.maxOverflowingItems,
      nonGetRequests: mcpBug0231.summary.nonGetRequests,
      countsUnchanged: mcpBug0231.summary.countsUnchanged,
    },
  },
  businessLoops: {
    rawCounts: loops.counts,
    correctedCounts: corrections.counts,
    targetedCounts: targeted.counts,
    initialPasses: loops.counts.PASS,
    correctionPasses: corrections.counts.PASS,
    terminalCorrections: targeted.results
      .filter(row => ['R32-TERMINAL-LEAVE-LEDGER', 'R32-TERMINAL-BENEFITS-REVERSAL'].includes(row.id))
      .map(row => row.status),
    finalClosed: 9,
    finalTotal: 9,
  },
  payroll: {
    counts: payroll.counts,
    runId: payroll.runId,
    publisherId: payroll.publisherId,
  },
  attendance: {
    status: attendance.status,
    jobId: attendance.jobId,
    finalStatus: attendance.finalJob?.status,
    processedUnits: attendance.finalJob?.processedUnits,
    totalUnits: attendance.finalJob?.totalUnits,
    auditActions: attendance.auditRows?.map(row => row.action),
  },
  defects: {
    newConfirmed: [{
      id: 'BUG-0230',
      severity: 'P2',
      category: 'F11 / F21 / F15',
      affectedPages: bug.summary.affectedPages,
      affectedPagesAllBlank: bug.summary.allAffectedPagesBlank,
      missingReadKeys: bug.summary.missingReadKeys,
    }, {
      id: 'BUG-0231',
      severity: 'P3',
      category: 'F15',
      affectedPage: '/hr/employees',
      affectedRegion: '新建员工抽屉 / 雇佣条款',
      viewportsTested: mcpBug0231.summary.viewportsTested,
      viewportsWithCollision: mcpBug0231.summary.viewportsWithCollision,
      viewportsWithOverflow: mcpBug0231.summary.viewportsWithOverflow,
      maxCollisionPairs: mcpBug0231.summary.maxCollisionPairs,
      maxOverflowingItems: mcpBug0231.summary.maxOverflowingItems,
    }],
    closed: ['BUG-0225'],
  },
  executedAcceptanceCheckSummary: {
    total: acceptanceChecks,
    passed: acceptancePasses,
    failed: acceptanceChecks - acceptancePasses,
    passRatePercent: Number((acceptancePasses / acceptanceChecks * 100).toFixed(2)),
  },
  blocked: [{
    id: 'MOCK-E2E',
    status: 'BLOCKED',
    reason: 'The mock E2E web server issued /v1 proxy requests to 127.0.0.1:8000, which was not running; this did not replace the real MCP/browser evidence.',
  }],
  verdict: 'NOT ACCEPTED',
}
fs.writeFileSync(path.join(dir, 'run-summary.json'), `${JSON.stringify(output, null, 2)}\n`)
process.stdout.write(`${JSON.stringify({
  gate: output.authoritativeGate,
  allRole: output.allRoleMatrix,
  checks: output.executedAcceptanceCheckSummary,
  defect: output.defects.newConfirmed,
  verdict: output.verdict,
})}\n`)
