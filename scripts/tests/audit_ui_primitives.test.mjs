import assert from 'node:assert/strict'
import { test } from 'node:test'
import { auditStyles, auditUiPrimitives } from '../audit_ui_primitives.mjs'

const node = (tag, props = [], line = 1, children = []) => ({
  type: 1,
  tag,
  props,
  children,
  loc: { start: { line } },
})
const attribute = (name, content) => ({ type: 6, name, value: { content } })
const directive = (name, content) => ({ type: 7, name, exp: { content } })

test('rejects raw controls, tables, forms and direct overlays in templates', () => {
  const result = auditUiPrimitives({
    files: [
      {
        path: 'frontend/src/modules/platform/pages/SystemUsersPage.vue',
        nodes: [
          node('table', [], 2, [
            node('thead', [], 3),
            node('tr', [], 4, [node('th', [], 5)]),
            node('td', [], 6, [node('input', [], 7), node('select', [], 8), node('textarea', [], 9)]),
          ]),
          node('button', [], 10),
          node('form', [], 11),
          node('details', [], 12),
          node('el-drawer', [], 13),
          node('el-dialog', [], 14),
        ],
      },
    ],
  })

  assert.equal(result.ok, false)
  const failures = result.failures.join('\n')
  for (const fragment of [
    'raw <table>',
    'raw <input>',
    'raw <select>',
    'raw <textarea>',
    'raw <button>',
    'raw <form>',
    'raw <details>',
    'FormDrawer/FormDialog',
  ]) {
    assert.ok(failures.includes(fragment), `missing ${fragment}`)
  }
})

test('accepts the approved shared primitives', () => {
  const result = auditUiPrimitives({
    files: [
      { path: 'frontend/src/shared/ui/FormDrawer.vue', nodes: [node('el-drawer', [], 3)] },
      { path: 'frontend/src/shared/ui/FormDialog.vue', nodes: [node('el-dialog', [], 3)] },
      { path: 'frontend/src/components/PageErrorBoundary.vue', nodes: [node('button', [], 3)] },
      { path: 'frontend/src/modules/example/GoodPage.vue', nodes: [node('el-button', [], 3), node('el-table', [], 4)] },
      { path: 'frontend/src/modules/example/FormConsumer.vue', nodes: [node('FormDrawer', [], 5), node('FormDialog', [], 6)] },
    ],
  })

  assert.deepEqual(result, { ok: true, failures: [] })
})

test('accepts the shared form, pickers and overlay consumers without a false overlay finding', () => {
  const result = auditUiPrimitives({
    files: [{
      path: 'frontend/src/modules/example/PickerConsumer.vue',
      nodes: [
        node('FormDrawer', [], 3),
        node('BusinessForm', [], 4),
        node('EmployeePicker', [directive('model', 'employeeId')], 5),
        node('DepartmentPicker', [directive('model', 'orgUnitId')], 6),
        node('SalarySchemePicker', [directive('model', 'salarySchemeId')], 7),
        node('el-form', [], 8),
        node('el-button', [], 9),
      ],
    }],
  })

  assert.deepEqual(result, { ok: true, failures: [] })
})

test('rejects native date controls and manual foreign-key controls', () => {
  const result = auditUiPrimitives({
    files: [
      {
        path: 'frontend/src/modules/people/contracts/ContractFormDrawer.vue',
        nodes: [
          node('el-input', [attribute('type', 'date')], 4),
          node('input', [attribute('type', 'month')], 5),
          node('el-input', [directive('model', 'employment_id')], 6),
          node('el-input-number', [directive('model', 'scheme_code')], 7),
          node('el-select', [directive('model', 'contract_id')], 8),
        ],
      },
    ],
  })

  assert.equal(result.ok, false)
  const failures = result.failures.join('\n')
  assert.ok(failures.includes('native date input'))
  assert.ok(failures.includes('native month input'))
  assert.ok(failures.includes('manual foreign-key field employment_id'))
  assert.ok(failures.includes('manual foreign-key field scheme_code'))
  assert.ok(failures.includes('foreign-key select'))
})

test('does not scan arbitrary text for hex colors', () => {
  const result = auditStyles({
    files: [
      { path: 'frontend/src/modules/example/GoodPage.vue', source: '<p>#ffffff is a code</p>' },
    ],
  })

  assert.deepEqual(result, { ok: true, failures: [] })
})

test('rejects global drawer padding reset and transition: all', () => {
  const result = auditStyles({
    files: [
      {
        path: 'frontend/src/layouts/AppShell.vue',
        source: '.el-drawer { --el-drawer-padding-primary: 0; }\n.a { transition: all 200ms ease; }\n',
      },
    ],
  })

  assert.equal(result.ok, false)
  assert.ok(result.failures.join('\n').includes('zero global drawer padding'))
  assert.ok(result.failures.join('\n').includes('transition: all'))
})

test('allows raw hex only in the shared token source', () => {
  const result = auditStyles({
    files: [
      { path: 'frontend/src/shared/theme/tokens.css', source: ':root { --v25-primary: #646cff; }' },
      { path: 'frontend/src/shared/ui/Example.vue', source: '.x { color: #ff0000; }' },
    ],
  })

  assert.equal(result.ok, false)
  assert.ok(result.failures.join('\n').includes('frontend/src/shared/ui/Example.vue'))
})

test('rejects hand-written field labels that wrap form controls', () => {
  const result = auditUiPrimitives({
    files: [
      {
        path: 'frontend/src/modules/example/LegacyForm.vue',
        nodes: [
          node('label', [], 2, [
            node('span', [], 3),
            node('el-input', [directive('model', 'name')], 4),
          ]),
        ],
      },
      {
        path: 'frontend/src/modules/example/SemanticCheckbox.vue',
        nodes: [
          node('label', [], 2, [node('el-checkbox', [directive('model', 'enabled')], 3, [])]),
        ],
      },
    ],
  })

  assert.equal(result.ok, false)
  const text = result.failures.join('\n')
  assert.ok(text.includes('hand-written <label> must use BusinessField'))
  assert.ok(!text.includes('SemanticCheckbox.vue'))
})

test('rejects permanent picker listboxes and forms without field props', () => {
  const result = auditUiPrimitives({
    files: [
      {
        path: 'frontend/src/modules/example/BadForm.vue',
        nodes: [
          node('business-form', [], 1, [node('el-input', [], 2)]),
          node('el-form-item', [], 3, [node('el-select', [], 4)]),
          node('ul', [attribute('role', 'listbox')], 5),
        ],
      },
    ],
  })

  assert.equal(result.ok, false)
  const text = result.failures.join('\n')
  assert.ok(text.includes('must be wrapped in BusinessField/ElFormItem'))
  assert.ok(text.includes('ElFormItem must declare a prop'))
  assert.ok(text.includes('permanent picker listbox'))
})

test('enforces the V2.6 legacy layout and color selectors in main.css', () => {
  const result = auditStyles({
    files: [
      {
        path: 'frontend/src/styles/main.css',
        source: '.page { max-width: 1480px; }\n.filters { display: flex; }\n.el-button--primary { --el-button-hover-bg-color: #176375; }\n',
      },
    ],
  })

  assert.equal(result.ok, false)
  const text = result.failures.join('\n')
  assert.ok(text.includes('legacy centered .page max-width'))
  assert.ok(text.includes('legacy .filters layout owner'))
  assert.ok(text.includes('legacy green primary hover'))
})

test('main.css keeps its tracked palette debt but not legacy layout debt', () => {
  const result = auditStyles({
    files: [
      {
        path: 'frontend/src/styles/main.css',
        source: '.panel { background: #fafcfb; padding: 18px; }\n',
      },
    ],
  })

  assert.deepEqual(result, { ok: true, failures: [] })
})

test('rejects custom pickers and date controls wrapped in hand-written labels', () => {
  const result = auditUiPrimitives({
    files: [
      {
        path: 'frontend/src/modules/example/CustomPickerLabel.vue',
        nodes: [
          node('label', [], 2, [
            node('employee-picker', [directive('model', 'employmentId')], 3),
          ]),
          node('label', [], 4, [
            node('business-date-picker', [directive('model', 'startDate')], 5),
          ]),
          node('label', [], 6, [
            node('attendance-date-time-picker', [directive('model', 'clockIn')], 7),
          ]),
          node('label', [], 8, [
            node('department-picker', [directive('model', 'orgUnitId')], 9),
          ]),
          node('label', [], 10, [
            node('el-checkbox', [directive('model', 'enabled')], 11),
          ]),
        ],
      },
    ],
  })

  assert.equal(result.ok, false)
  const text = result.failures.join('\n')
  assert.ok(text.includes('employee-picker'))
  assert.ok(text.includes('business-date-picker'))
  assert.ok(text.includes('attendance-date-time-picker'))
  assert.ok(text.includes('department-picker'))
  assert.ok(!text.includes('el-checkbox'))
})

test('rejects custom pickers placed directly inside BusinessForm without a field', () => {
  const result = auditUiPrimitives({
    files: [
      {
        path: 'frontend/src/modules/example/BarePickerForm.vue',
        nodes: [
          node('business-form', [], 1, [
            node('employee-picker', [directive('model', 'employmentId')], 2),
            node('business-date-picker', [directive('model', 'startDate')], 3),
          ]),
        ],
      },
    ],
  })

  assert.equal(result.ok, false)
  const text = result.failures.join('\n')
  assert.ok(text.includes('must be wrapped in BusinessField/ElFormItem'))
})

test('accepts custom pickers wrapped in BusinessField with a prop', () => {
  const result = auditUiPrimitives({
    files: [
      {
        path: 'frontend/src/modules/example/GoodPickerForm.vue',
        nodes: [
          node('business-form', [], 1, [
            node('el-form-item', [attribute('prop', 'employmentId')], 2, [
              node('employee-picker', [directive('model', 'employmentId')], 3),
            ]),
            node('el-form-item', [attribute('prop', 'startDate')], 4, [
              node('business-date-picker', [directive('model', 'startDate')], 5),
            ]),
          ]),
        ],
      },
    ],
  })

  assert.equal(result.ok, true, result.failures.join('\n'))
})
