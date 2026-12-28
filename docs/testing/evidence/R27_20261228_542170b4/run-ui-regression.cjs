const fs = require('node:fs')
const path = require('node:path')
const { openNativeSession } = require('./tools/native-session.cjs')
const { composeEnv } = require('./tools/mcp-session.cjs')

const outDir = __dirname

function duplicateMap(values) {
  const counts = new Map()
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1)
  return [...counts.entries()].map(([text, count]) => ({ text, count }))
}

async function main() {
  const session = await openNativeSession(
    'R27-ui-regression',
    'demo.admin',
    composeEnv().DEMO_SEED_PASSWORD,
  )
  const consoleOffset = session.rawConsole.length
  const pageErrorOffset = session.rawPageErrors.length
  try {
    await session.navigate('/hr/employees')
    const employee = await session.run(async page => {
      await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
      await page.getByTestId('employee-create').click()
      const dialog = page.getByRole('dialog', { name: '新建员工' })
      await dialog.waitFor({ state: 'visible', timeout: 10000 })
      const department = dialog.getByRole('combobox', { name: '部门 *' })
      const initialDepartment = {
        value: await department.inputValue().catch(() => ''),
        ariaLabel: await department.getAttribute('aria-label'),
        placeholder: await department.getAttribute('placeholder'),
        surroundingText: await department.locator('xpath=ancestor::*[contains(@class,"el-form-item")][1]').innerText(),
      }
      await dialog.getByRole('button', { name: '保存' }).click()
      await page.waitForTimeout(250)
      const errors = await dialog
        .locator('.el-form-item__error, .business-field__error')
        .allTextContents()
      const errorCounts = duplicateMap(errors.map(text => text.trim()).filter(Boolean))
      const overlapCollisions = await dialog
        .locator('.el-form-item__error, .business-field__error')
        .evaluateAll(nodes => {
          const root = nodes[0]?.closest('[role="dialog"]')
          if (!root) return []
          const items = [...root.querySelectorAll('.el-form-item')]
          return nodes.map(node => {
            const errorRect = node.getBoundingClientRect()
            const currentItem = node.closest('.el-form-item')
            const collisions = []
            for (const item of items) {
              if (item === currentItem) continue
              const control = item.querySelector('input,textarea,.el-select__wrapper')
              if (!control) continue
              const rect = control.getBoundingClientRect()
              const horizontal = Math.min(errorRect.right, rect.right) - Math.max(errorRect.left, rect.left)
              const vertical = Math.min(errorRect.bottom, rect.bottom) - Math.max(errorRect.top, rect.top)
              if (horizontal > 1 && vertical > 1) {
                collisions.push({
                  label: item.querySelector('.el-form-item__label')?.textContent?.trim() || null,
                  overlapPx: { horizontal: Math.round(horizontal), vertical: Math.round(vertical) },
                })
              }
            }
            return {
              text: node.textContent?.trim() || '',
              rect: {
                top: Math.round(errorRect.top),
                bottom: Math.round(errorRect.bottom),
                left: Math.round(errorRect.left),
                right: Math.round(errorRect.right),
              },
              collisions,
            }
          })
        })
      return {
        dialogOpen: await dialog.isVisible(),
        initialDepartment,
        errorCounts,
        duplicateErrors: errorCounts.filter(entry => entry.count > 1),
        overlapCollisions: overlapCollisions.filter(entry => entry.collisions.length > 0),
      }
    })
    const employeeScreenshot = await session.run(async page => page
      .getByRole('dialog', { name: '新建员工' })
      .screenshot({ type: 'png' }))
    fs.writeFileSync(
      path.join(outDir, 'ui-employee-form-validation.png'),
      employeeScreenshot,
    )
    await session.run(async page => {
      const dialog = page.getByRole('dialog', { name: '新建员工' })
      await dialog.getByRole('button', { name: '取消' }).click()
      await dialog.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {})
    })

    await session.navigate('/travel?tab=reports')
    const travel = await session.run(async page => {
      await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
      await page.getByTestId('travel-report-from').fill('2026-12-01')
      await page.keyboard.press('Escape')
      await page.getByTestId('travel-report-load').click()
      await page.waitForTimeout(200)
      const validationAlerts = await page.getByRole('alert').allTextContents()
      await page.getByRole('button', { name: '重置' }).click()
      await page.waitForTimeout(200)
      return {
        validationAlerts: validationAlerts.map(text => text.trim()).filter(Boolean),
        afterReset: {
          from: await page.getByTestId('travel-report-from').inputValue(),
          to: await page.getByTestId('travel-report-to').inputValue(),
          alerts: (await page.getByRole('alert').allTextContents()).map(text => text.trim()).filter(Boolean),
          errorStates: await page.locator('.error-state').count(),
          emptyTitleVisible: await page.getByText('所选期间没有出差记录', { exact: true }).isVisible().catch(() => false),
          rowsText: await page.locator('text=0 行').first().textContent().catch(() => null),
        },
      }
    })
    const travelScreenshot = await session.safeScreenshot(['.account'])
    fs.writeFileSync(
      path.join(outDir, 'ui-travel-report-reset.png'),
      travelScreenshot,
    )
    const consoleErrors = session.rawConsole
      .slice(consoleOffset)
      .filter(entry => entry.type === 'error')
      .map(entry => entry.text)
    const pageErrors = session.rawPageErrors.slice(pageErrorOffset)
    const checks = [
      {
        key: 'employeeDialogStayedOpen',
        actual: employee.dialogOpen,
        expected: true,
        pass: employee.dialogOpen === true,
      },
      {
        key: 'noDuplicateFieldErrors',
        actual: employee.duplicateErrors,
        expected: [],
        pass: employee.duplicateErrors.length === 0,
      },
      {
        key: 'fieldErrorsDoNotOverlapOtherControls',
        actual: employee.overlapCollisions,
        expected: [],
        pass: employee.overlapCollisions.length === 0,
      },
      {
        key: 'oneErrorForEachRequiredField',
        actual: employee.errorCounts.length,
        expected: 5,
        pass: employee.errorCounts.length === 5,
      },
      {
        key: 'departmentNotRawForeignKey',
        actual: employee.initialDepartment,
        expected: 'placeholder or readable label without a standalone raw id',
        pass: (
          employee.initialDepartment.value === ''
          && /搜索并选择部门|锦禾/.test(employee.initialDepartment.surroundingText)
          && !/^\s*1\s*$/.test(employee.initialDepartment.surroundingText)
        ),
      },
      {
        key: 'travelValidationObserved',
        actual: travel.validationAlerts.some(text => text.includes('请选择统计开始日期与结束日期')),
        expected: true,
        pass: travel.validationAlerts.some(text => text.includes('请选择统计开始日期与结束日期')),
      },
      {
        key: 'travelResetClearsDates',
        actual: travel.afterReset,
        expected: 'empty dates, no alerts/error-state, neutral empty state',
        pass: (
          travel.afterReset.from === ''
          && travel.afterReset.to === ''
          && travel.afterReset.alerts.length === 0
          && travel.afterReset.errorStates === 0
          && travel.afterReset.emptyTitleVisible
        ),
      },
      {
        key: 'noNewConsoleErrors',
        actual: consoleErrors,
        expected: [],
        pass: consoleErrors.length === 0,
      },
      {
        key: 'noPageErrors',
        actual: pageErrors,
        expected: [],
        pass: pageErrors.length === 0,
      },
    ]
    await session.close()
    const result = {
      generatedAt: new Date().toISOString(),
      commit: '542170b496500ffc80a85992715f59e7c257cb69',
      transport: 'native Playwright Chromium; travel screenshot masks the account area; employee screenshot is dialog-only',
      employee,
      travel,
      consoleErrors,
      pageErrors,
      checks,
      passed: checks.every(check => check.pass),
      screenshots: [
        'ui-employee-form-validation.png',
        'ui-travel-report-reset.png',
      ],
      cleanup: session.cleanup,
    }
    fs.writeFileSync(
      path.join(outDir, 'ui-regression.json'),
      JSON.stringify(result, null, 2) + '\n',
    )
    process.stdout.write(`${JSON.stringify({
      passed: result.passed,
      checks: checks.map(check => ({ key: check.key, pass: check.pass })),
    })}\n`)
    if (!result.passed) process.exitCode = 1
  } finally {
    await session.close()
  }
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
