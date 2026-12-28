const fs = require('node:fs')
const path = require('node:path')
const {
  client,
  j,
  login,
} = require('./tools/http-client.cjs')

const outDir = __dirname
const routes = require('./before-runtime-routes.json')
const targeted = require('../R26_20261225_feeb236f/real-audit/targeted-validation-probes.json')
  .rows
  .map(row => row.path)

function methods(route) {
  return String(route.method || '')
    .split('|')
    .filter(method => method === 'GET')
}

function isSafeRead(route) {
  const uri = String(route.uri || '')
  if (!methods(route).length) return false
  if (/\{[^}]+\}/.test(uri)) return false
  if (/export|download|template|file|attachment|content|signed-download/i.test(uri)) return false
  return true
}

function summarize(response) {
  const data = j(response)
  return {
    status: response.status,
    code: response.body?.code || null,
    requestId: response.reqId,
    bytes: response.bytes,
    keys: data && typeof data === 'object' ? Object.keys(data).slice(0, 20) : [],
    total: typeof data.total === 'number' ? data.total : null,
    itemCount: Array.isArray(data.items) ? data.items.length : null,
    rowCount: Array.isArray(data.rows) ? data.rows.length : null,
  }
}

async function main() {
  let loggedIn = await login('demo.admin')
  for (let attempt = 0; loggedIn.status === 429 && attempt < 2; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 65000))
    loggedIn = await login('demo.admin')
  }
  if (loggedIn.status !== 200 || !loggedIn.session) {
    throw new Error(`Admin login failed with HTTP ${loggedIn.status}`)
  }
  const admin = client(loggedIn.session)
  const candidates = [...new Set(routes.filter(isSafeRead).map(route => `/${route.uri}`))]
  const initial = []
  for (const apiPath of candidates) {
    const response = await admin.get(apiPath)
    initial.push({ path: apiPath, ...summarize(response) })
  }

  const targetedRows = []
  for (const apiPath of targeted) {
    const response = await admin.get(apiPath)
    targetedRows.push({ path: apiPath, ...summarize(response) })
  }

  const initialCounts = initial.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1
    return acc
  }, {})
  const targetedCounts = targetedRows.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1
    return acc
  }, {})
  const anomalousInitial = initial.filter(row => ![200, 422, 403].includes(row.status))
  const anomalousTargeted = targetedRows.filter(row => ![200, 422, 403].includes(row.status))
  const result = {
    generatedAt: new Date().toISOString(),
    commit: '542170b496500ffc80a85992715f59e7c257cb69',
    candidateCount: candidates.length,
    initialCounts,
    targetedCounts,
    anomalousInitial,
    anomalousTargeted,
    initial,
    targeted: targetedRows,
  }
  fs.writeFileSync(path.join(outDir, 'api-get-sweep.json'), JSON.stringify(result, null, 2) + '\n')
  await admin.logout()
  process.stdout.write(`${JSON.stringify({
    candidateCount: candidates.length,
    initialCounts,
    targetedCount: targetedRows.length,
    targetedCounts,
    anomalousInitial: anomalousInitial.length,
    anomalousTargeted: anomalousTargeted.length,
  })}\n`)
  if (anomalousInitial.length || anomalousTargeted.length) process.exitCode = 1
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
