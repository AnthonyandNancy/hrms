const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const root = path.resolve(__dirname, '../../../..')
const bugDir = path.join(__dirname, 'BUG-0230')
const anchors = [
  {
    file: 'backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php',
    lines: [338, 354],
    fact: 'HR_SPECIALIST page grants include hr-positions, hr-movements, hr-contracts and hr-contracts-by-id.',
  },
  {
    file: 'backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php',
    lines: [122, 131],
    fact: 'The HR_SPECIALIST UI-operation preset does not contain people.position.read, people.movement.read, people.contract.read or people.contract.detail.read.',
  },
  {
    file: 'frontend/src/router/index.ts',
    lines: [134, 145],
    fact: 'The route guard checks page projection and the route read capability, but not the page-root UI operation.',
  },
  {
    file: 'frontend/src/components/UiPermissionGate.vue',
    lines: [15, 18],
    fact: 'When the UI operation is denied and no fallback slot is supplied, the gate renders nothing.',
  },
  {
    file: 'frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue',
    lines: [472, 472],
    fact: 'The entire position workspace is wrapped by UiPermissionGate people.position/read with no fallback.',
  },
  {
    file: 'frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue',
    lines: [346, 346],
    fact: 'The entire movement workspace is wrapped by UiPermissionGate people.movement/read with no fallback.',
  },
  {
    file: 'frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue',
    lines: [439, 439],
    fact: 'The entire contract ledger is wrapped by UiPermissionGate people.contract/read with no fallback.',
  },
  {
    file: 'frontend/src/modules/people/contracts/pages/ContractDetailPage.vue',
    lines: [344, 344],
    fact: 'The entire contract detail page is wrapped by UiPermissionGate people.contract.detail/read with no fallback.',
  },
]

const rows = anchors.map((anchor) => {
  const absolute = path.join(root, anchor.file)
  const content = fs.readFileSync(absolute)
  return {
    ...anchor,
    sha256: crypto.createHash('sha256').update(content).digest('hex'),
  }
})
fs.writeFileSync(path.join(bugDir, 'source-anchors.json'), `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  run: 'R32_20261228_d4803aa2',
  sourceHead: 'd4803aa297168d371f5a1cf4d60bdf92403625eb',
  rows,
}, null, 2)}\n`)
process.stdout.write(`${JSON.stringify({ anchors: rows.length })}\n`)
