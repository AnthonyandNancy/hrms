const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const root = path.resolve(__dirname, '../../../..')
const bugDir = path.join(__dirname, 'BUG-0231')
const anchors = [
  {
    file: 'frontend/src/shared/ui/BusinessForm.vue',
    lines: [93, 100],
    fact: 'BusinessForm declares inline-size containment so column rules respond to the form width instead of the viewport.',
  },
  {
    file: 'frontend/src/shared/ui/BusinessForm.vue',
    lines: [141, 149],
    fact: 'At a container width of at most 759px, every .business-field--span-2 is forced to grid-column: span 1.',
  },
  {
    file: 'frontend/src/shared/ui/BusinessField.vue',
    lines: [84, 86],
    fact: 'The normal span-2 field contract is grid-column: span 2.',
  },
  {
    file: 'frontend/src/shared/ui/BusinessField.vue',
    lines: [96, 100],
    fact: 'The field component also collapses span-2 to one column under a viewport width of at most 879px.',
  },
  {
    file: 'frontend/src/shared/ui/FormDrawer.vue',
    lines: [45, 50],
    fact: 'The default FormDrawer size is 640px; the employee drawer does not override that size.',
  },
  {
    file: 'frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue',
    lines: [325, 338],
    fact: 'The employee creation drawer uses the default-size FormDrawer and places BusinessForm with columns=1.',
  },
  {
    file: 'frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue',
    lines: [412, 428],
    fact: 'The compensation-pending field requests span=2 and contains the long checkbox label beside the base-salary field.',
  },
  {
    file: 'frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue',
    lines: [456, 464],
    fact: 'Each employee-drawer fieldset remains an independent two-column grid, so a child collapsed to span 1 still occupies one of two columns.',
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
