const fs = require('node:fs')
const path = require('node:path')
const YAML = require('yaml')

const root = path.resolve(__dirname, '../../../..')
const document = YAML.parse(
  fs.readFileSync(path.join(root, 'docs/openapi/openapi.yaml'), 'utf8'),
)
const targets = [
  ['/v1/time/attendance/records', 'get'],
  ['/v1/time/punches', 'get'],
  ['/v1/time/leave/reports/summary', 'get'],
  ['/v1/travel/reports/summary', 'get'],
]

function resolveParameter(parameter) {
  if (!parameter?.$ref) return parameter
  const parts = String(parameter.$ref).replace(/^#\//, '').split('/')
  return parts.reduce((node, key) => node?.[key], document)
}

const rows = targets.map(([apiPath, method]) => {
  const operation = document?.paths?.[apiPath]?.[method]
  const parameters = (operation?.parameters || []).map(resolveParameter).filter(Boolean)
  const query = parameters.filter(parameter => parameter.in === 'query')
  return {
    path: apiPath,
    method: method.toUpperCase(),
    operationId: operation?.operationId || null,
    hasOperation: Boolean(operation),
    queryNames: query.map(parameter => parameter.name),
    fromRequired: query.some(parameter => parameter.name === 'from' && parameter.required === true),
    toRequired: query.some(parameter => parameter.name === 'to' && parameter.required === true),
  }
})

const result = {
  generatedAt: new Date().toISOString(),
  contract: 'docs/openapi/openapi.yaml',
  rows,
  allFourFixed: rows.every(row => row.hasOperation && row.fromRequired && row.toRequired),
}
fs.writeFileSync(
  path.join(__dirname, 'bug0224-contract-check.json'),
  JSON.stringify(result, null, 2) + '\n',
)
process.stdout.write(`${JSON.stringify(result)}\n`)
if (!result.allFourFixed) process.exitCode = 1
