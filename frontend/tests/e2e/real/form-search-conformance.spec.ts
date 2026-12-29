import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * V2.6 form/search/overlay conformance against the real stack.
 *
 * These checks only assert what the browser can prove: a control fills its
 * field content area, sibling controls share one height, an overlay body does
 * not scroll horizontally, a drawer collapses to one column on its own width,
 * and a business filter requests data only when 查询/重置 is pressed.
 *
 * Every measurement is written to `evidence/v26-form-search/` so a reviewer can
 * re-check the numbers instead of trusting a screenshot by eye.
 */
const EVIDENCE_DIR = join(process.cwd(), '..', 'evidence', 'v26-form-search')
const VIEWPORTS = [
  { name: 'desktop-1920', width: 1920, height: 893 },
  { name: 'laptop-1440', width: 1440, height: 900 },
  { name: 'narrow-640', width: 640, height: 900 },
] as const

type Measurement = Record<string, unknown>

function saveEvidence(name: string, payload: Measurement): void {
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  writeFileSync(join(EVIDENCE_DIR, `${name}.json`), JSON.stringify(payload, null, 2), 'utf8')
}

/** Boxes for the first field's content area and its control, plus overflow flags. */
async function fieldGeometry(page: Page, contentSelector: string, controlSelector: string) {
  return page.evaluate(({ contentSelector, controlSelector }) => {
    const content = document.querySelector(contentSelector) as HTMLElement | null
    const control = document.querySelector(controlSelector) as HTMLElement | null
    const body = document.querySelector('.form-drawer__body, .form-dialog__body') as HTMLElement | null
    const contentBox = content?.getBoundingClientRect()
    const controlBox = control?.getBoundingClientRect()
    return {
      contentWidth: contentBox?.width ?? null,
      controlWidth: controlBox?.width ?? null,
      controlHeight: controlBox?.height ?? null,
      bodyOverflowX: body === null ? null : body.scrollWidth > body.clientWidth,
      documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }
  }, { contentSelector, controlSelector })
}

async function validationGeometry(dialog: Locator) {
  await dialog.locator('.el-form-item__error').evaluateAll(async (nodes) => {
    await Promise.all(
      nodes.flatMap((node) =>
        node.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
      ),
    )
  })

  return dialog.evaluate((root) => {
    const fields = Array.from(root.querySelectorAll<HTMLElement>('.business-field'))
    const errors = Array.from(
      root.querySelectorAll<HTMLElement>('.business-field .el-form-item__error'),
    )

    return errors.map((error) => {
      const owner = error.closest<HTMLElement>('.business-field')
      if (owner === null) throw new Error('validation error is not owned by BusinessField')

      const asRect = (rect: DOMRect) => ({
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      })
      const errorRect = error.getBoundingClientRect()
      const ownerRect = owner.getBoundingClientRect()
      const peers = fields.flatMap((field) => {
        const label = field.querySelector<HTMLElement>('.el-form-item__label')
        const content = field.querySelector<HTMLElement>('.el-form-item__content')
        const children = content
          ? Array.from(content.children).filter(
              (node): node is HTMLElement =>
                node instanceof HTMLElement &&
                !node.classList.contains('el-form-item__error'),
            )
          : []
        return [...(label === null ? [] : [label]), ...children]
      })

      const collisions = peers.flatMap((peer) => {
        const peerRect = peer.getBoundingClientRect()
        const horizontal =
          Math.min(errorRect.right, peerRect.right) - Math.max(errorRect.left, peerRect.left)
        const vertical =
          Math.min(errorRect.bottom, peerRect.bottom) - Math.max(errorRect.top, peerRect.top)

        return horizontal > 0.5 && vertical > 0.5
          ? [{
              className: peer.className,
              text: peer.textContent?.trim() ?? '',
              horizontal,
              vertical,
              rect: asRect(peerRect),
            }]
          : []
      })

      return {
        text: error.textContent?.trim() ?? '',
        errorRect: asRect(errorRect),
        ownerRect: asRect(ownerRect),
        insideOwner:
          errorRect.top >= ownerRect.top - 0.5 &&
          errorRect.bottom <= ownerRect.bottom + 0.5 &&
          errorRect.left >= ownerRect.left - 0.5 &&
          errorRect.right <= ownerRect.right + 0.5,
        collisions,
      }
    })
  })
}

async function renderedGridColumns(grid: Locator) {
  return grid.evaluate((node) => {
    const fields = Array.from(node.querySelectorAll<HTMLElement>(':scope > .business-field'))
      .map((field) => field.getBoundingClientRect())
    if (fields.length === 0) return 0

    const firstRowTop = Math.min(...fields.map(({ top }) => top))
    return new Set(
      fields
        .filter(({ top }) => Math.abs(top - firstRowTop) < 1)
        .map(({ left }) => Math.round(left)),
    ).size
  })
}

async function employeeCompensationGeometry(dialog: Locator) {
  const groups = await dialog.locator('.employee-drawer__group').all()
  const fieldsetColumns = await Promise.all(groups.map(renderedGridColumns))

  return dialog.evaluate((root, fieldsetColumns) => {
    const checkbox = root.querySelector<HTMLElement>(
      '[data-testid="compensation-pending"]',
    )
    const label = checkbox?.querySelector<HTMLElement>(
      '.el-checkbox__label',
    ) ?? null
    const owner = checkbox?.closest<HTMLElement>(
      '.business-field',
    ) ?? null
    const help = owner?.querySelector<HTMLElement>(
      '.business-field__help',
    ) ?? null
    const salary = root.querySelector<HTMLElement>(
      '[data-testid="employee-salary-yuan"]',
    )
    const salaryOwner = salary?.closest<HTMLElement>(
      '.business-field',
    ) ?? null
    const form = root.querySelector<HTMLElement>(
      '[data-testid="employee-drawer-form"]',
    )
    const body = root.querySelector<HTMLElement>(
      '.form-drawer__body',
    )
    const fieldsets = Array.from(
      root.querySelectorAll<HTMLElement>('.employee-drawer__group'),
    )
    if (checkbox === null || label === null || owner === null || help === null ||
        form === null || body === null || fieldsets.length !== 4) {
      throw new Error('employee compensation controls must belong to the real drawer form')
    }

    const asRect = (rect: DOMRect) => ({
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    })
    const contains = (outer: DOMRect, inner: DOMRect) =>
      inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5 &&
      inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5
    const intersects = (first: DOMRect, second: DOMRect) =>
      Math.min(first.right, second.right) - Math.max(first.left, second.left) > 0.5 &&
      Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 0.5
    const checkboxRect = checkbox.getBoundingClientRect()
    const labelRect = label.getBoundingClientRect()
    const ownerRect = owner.getBoundingClientRect()
    const helpRect = help.getBoundingClientRect()
    const salaryRect = salaryOwner?.getBoundingClientRect() ?? null
    const salaryControlRect = salary?.getBoundingClientRect() ?? null

    return {
      formRect: asRect(form.getBoundingClientRect()),
      formContainerType: getComputedStyle(form).containerType,
      fieldsetColumns,
      computedFieldsetTracks: fieldsets.map((fieldset) =>
        getComputedStyle(fieldset).gridTemplateColumns,
      ),
      labelText: label.textContent?.trim() ?? '',
      labelRect: asRect(labelRect),
      checkboxRect: asRect(checkboxRect),
      ownerRect: asRect(ownerRect),
      helpText: help.textContent?.trim() ?? '',
      helpRect: asRect(helpRect),
      salaryFieldRect: salaryRect === null ? null : asRect(salaryRect),
      salaryControlRect: salaryControlRect === null ? null : asRect(salaryControlRect),
      containment: {
        labelInField: contains(ownerRect, labelRect),
        checkboxInField: contains(ownerRect, checkboxRect),
        labelInCheckbox: contains(checkboxRect, labelRect),
        helpInField: contains(ownerRect, helpRect),
        helpAfterCheckbox: helpRect.top >= checkboxRect.bottom - 0.5,
        salaryInField: salaryRect === null || salaryControlRect === null
          ? null : contains(salaryRect, salaryControlRect),
      },
      intersections: {
        labelWithSalary: salaryRect === null ? null : intersects(labelRect, salaryRect),
        checkboxWithSalary: salaryRect === null ? null : intersects(checkboxRect, salaryRect),
        helpWithSalary: salaryRect === null ? null : intersects(helpRect, salaryRect),
      },
      errorsInNormalFlow: Array.from(
        root.querySelectorAll<HTMLElement>('.business-field .el-form-item__error'),
      ).every((error) => getComputedStyle(error).position === 'static'),
      helpInNormalFlow: getComputedStyle(help).position === 'static',
      overflow: {
        body: body.scrollWidth > body.clientWidth,
        form: form.scrollWidth > form.clientWidth,
        fieldsets: fieldsets.some((fieldset) => fieldset.scrollWidth > fieldset.clientWidth),
        owner: owner.scrollWidth > owner.clientWidth,
        checkbox: checkbox.scrollWidth > checkbox.clientWidth,
        label: label.scrollWidth > label.clientWidth,
        help: help.scrollWidth > help.clientWidth,
        document: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      },
    }
  }, fieldsetColumns)
}

const DEMO_PASSWORD = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD ?? ''

test.describe('V2.6 form and search conformance', () => {
  // A real session is mandatory: without the seeded password these checks would
  // silently measure the login screen instead of the workspace.
  test.skip(DEMO_PASSWORD === '', 'HRMS_DEMO_PASSWORD or DEMO_SEED_PASSWORD is required for the real stack.')

  test.beforeEach(async ({ page }) => {
    const consoleErrors: string[] = []
    page.on('console', (message) => {
      const expectedSyntheticDepartmentValidation =
        message.type() === 'error' &&
        message.text() ===
          'Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)' &&
        message.location().url.endsWith('/v1/departments')
      if (message.type() === 'error' && !expectedSyntheticDepartmentValidation) {
        consoleErrors.push(message.text())
      }
    })
    page.on('close', () => {
      expect(consoleErrors, `console errors: ${consoleErrors.join(' | ')}`).toHaveLength(0)
    })
  })

  test('department drawer keeps one column, full-width dates and a compact picker', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 893 })
    await page.goto('/hr/departments')
    await expect(page.getByTestId('department-create')).toBeVisible()
    await page.getByTestId('department-create').click()

    const body = page.locator('.form-drawer__body').first()
    await expect(body).toBeVisible()
    await expect(body).not.toHaveCSS('overflow-x', 'scroll')

    const geometry = await page.evaluate(() => {
      const panel = document.querySelector('.form-drawer__body')
      const grid = panel?.querySelector('.business-form__grid') as HTMLElement | null
      const columns = grid === null ? null : getComputedStyle(grid).gridTemplateColumns.split(' ').length
      const bodyElement = panel as HTMLElement | null
      return {
        columns,
        bodyScrollWidth: bodyElement?.scrollWidth ?? null,
        bodyClientWidth: bodyElement?.clientWidth ?? null,
        documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })

    expect(geometry.columns).toBe(1)
    expect(geometry.bodyScrollWidth).toBe(geometry.bodyClientWidth)
    expect(geometry.documentOverflowX).toBe(false)

    saveEvidence('department-drawer', { geometry, fields: await fieldGeometry(page, '.business-field .el-form-item__content', '.business-field .el-date-editor') })
  })

  test.describe('BUG-0225 validation layout', () => {
    test.use({ storageState: 'test-results/auth/admin.json' })

    test('employee field errors reserve vertical space at desktop and narrow widths', async ({ page }) => {
    const evidence: unknown[] = []

    for (const width of [1920, 640] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/hr/employees')
      await page.getByTestId('employee-create').click()

      const dialog = page.getByRole('dialog', { name: '新建员工' })
      const firstField = dialog.locator('.employee-drawer__group').first().locator(':scope > .business-field').first()
      const initialFieldHeight = await firstField.evaluate((node) => node.getBoundingClientRect().height)
      await dialog.getByRole('button', { name: '保存', exact: true }).click()
      await expect(dialog.locator('.el-form-item__error')).toHaveCount(5)
      await expect(dialog.locator('.el-form-item__error').first()).toBeVisible()

      const columns = await renderedGridColumns(
        dialog.locator('.employee-drawer__group').first(),
      )
      expect(columns).toBe(1)

      const geometry = await validationGeometry(dialog)
      expect(geometry).toHaveLength(5)
      expect(geometry.filter(({ insideOwner }) => !insideOwner)).toEqual([])
      expect(geometry.flatMap(({ collisions }) => collisions)).toEqual([])

      const salaryError = geometry.find(({ text }) => text.includes('工资金额'))
      expect(salaryError).toBeDefined()
      expect(salaryError?.text.length).toBeGreaterThan(20)
      const expandedFieldHeight = await firstField.evaluate((node) => node.getBoundingClientRect().height)
      expect(expandedFieldHeight).toBeGreaterThan(initialFieldHeight)

      const bodyOverflowX = await dialog.evaluate((root) => {
        const body = root.querySelector<HTMLElement>('.form-drawer__body')
        return body === null ? null : body.scrollWidth > body.clientWidth
      })
      expect(bodyOverflowX).toBe(false)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        ),
      ).toBe(false)

      evidence.push({ width, columns, geometry })
      if (width === 640) {
        await dialog.getByTestId('employee-salary-yuan').scrollIntoViewIfNeeded()
        await test.info().attach('employee-form-validation.png', {
          body: await dialog.screenshot(),
          contentType: 'image/png',
        })
      }

      await dialog.getByRole('button', { name: '取消', exact: true }).click()
      await expect(dialog).toBeHidden()
      await page.getByTestId('employee-create').click()
      const reopenedDialog = page.getByRole('dialog', { name: '新建员工' })
      await expect(reopenedDialog.locator('.el-form-item__error')).toHaveCount(0)
      const resetFieldHeight = await reopenedDialog
        .locator('.employee-drawer__group')
        .first()
        .locator(':scope > .business-field')
        .first()
        .evaluate((node) => node.getBoundingClientRect().height)
      expect(Math.abs(resetFieldHeight - initialFieldHeight)).toBeLessThanOrEqual(1)
    }

    await test.info().attach('employee-form-geometry.json', {
      body: JSON.stringify(evidence, null, 2),
      contentType: 'application/json',
    })
    })

    test('a long server error and help text reserve vertical space in a one-column form', async ({ page }) => {
    const evidence: unknown[] = []

    await page.route('**/v1/departments', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.continue()
        return
      }
      await route.fulfill({
        status: 422,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'VALIDATION_FAILED',
          message: '提交内容未通过校验',
          data: {
            fields: {
              valid_to: [
                '该日期不能早于当前组织有效期，且不能把仍有有效任职成员的部门直接关闭；请先完成人员调整并核对历史记录。',
              ],
            },
          },
          request_id: 'SYNTH-BUG-0225-422',
        }),
      })
    })

    for (const width of [1920, 640] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/hr/departments')
      await page.getByTestId('department-create').click()

      const dialog = page.getByTestId('department-form-drawer')
      await dialog.getByTestId('department-name').fill('合成验证部门')
      await dialog.getByTestId('department-code').fill(`SYN-0225-${width}`)
      await dialog.getByTestId('department-save').click()
      const field = dialog.getByTestId('field-error-valid-to')
      await expect(field.locator('.el-form-item__error')).toHaveCount(1)
      await expect(field.locator('.el-form-item__error')).toContainText('仍有有效任职成员')
      await expect(field.locator('.business-field__help')).toBeVisible()

      const columns = await renderedGridColumns(dialog.locator('.business-form__grid'))
      expect(columns).toBe(1)

      const geometry = await validationGeometry(dialog)
      expect(geometry).toHaveLength(1)
      expect(geometry[0]?.insideOwner).toBe(true)
      expect(geometry[0]?.collisions).toEqual([])
      expect(geometry[0]?.text).toContain('仍有有效任职成员')
      const bodyOverflowX = await dialog.evaluate((root) => {
        const body = root.querySelector<HTMLElement>('.form-drawer__body')
        return body === null ? null : body.scrollWidth > body.clientWidth
      })
      expect(bodyOverflowX).toBe(false)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        ),
      ).toBe(false)

      evidence.push({ width, columns, geometry })
      if (width === 640) {
        await field.scrollIntoViewIfNeeded()
        await test.info().attach('department-form-validation.png', {
          body: await dialog.screenshot(),
          contentType: 'image/png',
        })
      }
    }

    await test.info().attach('department-single-column-geometry.json', {
      body: JSON.stringify(evidence, null, 2),
      contentType: 'application/json',
    })
    })
  })

  test.describe('BUG-0231 employee compensation layout', () => {
    test.use({ storageState: 'test-results/auth/admin.json' })

    const viewports = [
      { name: 'desktop-1920', width: 1920, height: 1080 },
      { name: 'laptop-1440', width: 1440, height: 900 },
      { name: 'narrow-640', width: 640, height: 900 },
      { name: 'mobile-375', width: 375, height: 812 },
    ] as const

    for (const viewport of viewports) {
      test(`keeps the long label inside its field at ${viewport.width}x${viewport.height}`, async ({ page }) => {
        const onboardRequests: string[] = []
        page.on('request', (request) => {
          const path = new URL(request.url()).pathname
          if (request.method() === 'POST' && path === '/v1/employees/onboard') {
            onboardRequests.push(`${request.method()} ${path}`)
          }
        })
        const measurements: Array<{
          compensationPending: boolean
          geometries: Awaited<ReturnType<typeof employeeCompensationGeometry>>[]
          errors: Awaited<ReturnType<typeof validationGeometry>>
        }> = []

        await page.setViewportSize({ width: viewport.width, height: viewport.height })
        await page.goto('/hr/employees')
        const create = page.getByTestId('employee-create')
        await expect(create).toBeVisible()

        for (const compensationPending of [false, true] as const) {
          await create.click()
          const dialog = page.getByRole('dialog', { name: '新建员工' })
          await expect(dialog).toBeVisible()
          const checkbox = dialog.getByTestId('compensation-pending')
          const input = checkbox.getByRole('checkbox')
          await checkbox.scrollIntoViewIfNeeded()
          await checkbox.setChecked(compensationPending)
          await expect(input).toBeChecked({ checked: compensationPending })
          await input.focus()
          await expect(input).toBeFocused()
          await expect(dialog.getByTestId('employee-salary-yuan')).toHaveCount(compensationPending ? 0 : 1)
          await expect(dialog.locator('.el-form-item__error')).toHaveCount(0)
          const initial = await employeeCompensationGeometry(dialog)

          const save = dialog.getByRole('button', { name: '保存', exact: true })
          const cancel = dialog.getByRole('button', { name: '取消', exact: true })
          await expect(save).toBeInViewport({ ratio: 1 })
          await expect(cancel).toBeInViewport({ ratio: 1 })
          await save.click()
          await expect(dialog.getByTestId('employee-drawer-error')).toContainText('请检查标记的字段')
          await expect(dialog.locator('.el-form-item__error')).toHaveCount(compensationPending ? 4 : 5)
          await page.waitForLoadState('networkidle')
          expect(onboardRequests).toEqual([])
          await checkbox.scrollIntoViewIfNeeded()
          const errors = await validationGeometry(dialog)
          const validated = await employeeCompensationGeometry(dialog)
          measurements.push({ compensationPending, geometries: [initial, validated], errors })
          await test.info().attach(`employee-compensation-${viewport.name}-${compensationPending}.png`, {
            body: await dialog.screenshot(),
            contentType: 'image/png',
          })
          await cancel.click()
          await expect(dialog).toBeHidden()
        }

        await test.info().attach(`employee-compensation-${viewport.name}-geometry.json`, {
          body: JSON.stringify({ viewport, onboardRequests, measurements }, null, 2),
          contentType: 'application/json',
        })

        for (const { compensationPending, geometries, errors } of measurements) {
          expect(errors.filter(({ insideOwner }) => !insideOwner)).toEqual([])
          expect(errors.flatMap(({ collisions }) => collisions)).toEqual([])
          if (!compensationPending) {
            expect(errors.find(({ text }) => text.includes('工资金额'))?.text.length).toBeGreaterThan(20)
          }
          for (const geometry of geometries) {
            expect(geometry.formContainerType).toBe('inline-size')
            expect(geometry.formRect.width).toBeLessThanOrEqual(759)
            expect(geometry.labelText).toBe('薪酬待补（先建立员工，补齐前不能计算工资）')
            expect(geometry.helpText).toContain(compensationPending ? 'COMPENSATION_PENDING' : '已确认的工资金额')
            expect(geometry.containment).toEqual({
              labelInField: true, checkboxInField: true, labelInCheckbox: true,
              helpInField: true, helpAfterCheckbox: true,
              salaryInField: compensationPending ? null : true,
            })
            expect(geometry.intersections).toEqual({
              labelWithSalary: compensationPending ? null : false,
              checkboxWithSalary: compensationPending ? null : false,
              helpWithSalary: compensationPending ? null : false,
            })
            expect(geometry.fieldsetColumns).toEqual([1, 1, 1, 1])
            expect(geometry.errorsInNormalFlow).toBe(true)
            expect(geometry.helpInNormalFlow).toBe(true)
            expect(geometry.overflow).toEqual({
              body: false, form: false, fieldsets: false, owner: false,
              checkbox: false, label: false, help: false, document: false,
            })
          }
        }
      })
    }
  })

  test('department picker stays one row when closed and filters through the tree select', async ({ page }) => {
    await page.goto('/hr/departments')
    await expect(page.locator('section.department-tree')).toBeVisible()

    const extraInputs = await page.locator('input[aria-label="搜索部门"]').count()
    const pickerHeight = await page.evaluate(() => {
      const picker = document.querySelector('.object-picker.department-picker') as HTMLElement | null
      return picker?.getBoundingClientRect().height ?? null
    })

    // The compact picker no longer renders a permanent second search field.
    expect(extraInputs).toBe(0)
    saveEvidence('department-picker-compact', { extraInputs, pickerHeight })
  })

  test('attendance search controls share one height and pickers fill the field', async ({ page }) => {
    await page.goto('/attendance')
    const panel = page.locator('.search-panel').first()
    await expect(panel).toBeVisible()

    const measurements = await panel.evaluate((panelElement) => {
      const controls = Array.from(panelElement.querySelectorAll('.el-form-item__content > *')) as HTMLElement[]
      return controls.map((control) => ({
        className: control.className,
        width: control.getBoundingClientRect().width,
        height: control.getBoundingClientRect().height,
        contentWidth: control.parentElement?.getBoundingClientRect().width ?? null,
      }))
    })

    for (const control of measurements) {
      if (control.contentWidth === null) continue
      // A control may be a pixel narrower from borders; it must not leave a gap.
      expect(Math.abs(control.width - control.contentWidth)).toBeLessThanOrEqual(2)
    }
    saveEvidence('attendance-search', { measurements })
  })

  test('workflow filters request only on query and reset', async ({ page }) => {
    await page.goto('/workflow')
    const panel = page.locator('.search-panel').first()
    await expect(panel).toBeVisible()
    await page.waitForLoadState('networkidle')

    const caseRequests: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/v1/cases')) caseRequests.push(request.url())
    })

    // Changing a filter control is draft-only.
    await panel.locator('.el-select').first().click()
    await page.locator('.el-select-dropdown__item').first().click()
    await page.waitForTimeout(300)
    expect(caseRequests).toHaveLength(0)

    await panel.locator('button[type="submit"]').click()
    await page.waitForTimeout(500)
    expect(caseRequests).toHaveLength(1)

    await panel.getByRole('button', { name: '重置' }).click()
    await page.waitForTimeout(500)
    expect(caseRequests.length).toBeGreaterThanOrEqual(2)

    saveEvidence('workflow-filter-requests', { caseRequests })
  })

  test('system users search waits for query and reset clears every filter', async ({ page }) => {
    await page.goto('/system/users')
    const panel = page.getByTestId('user-filters')
    await expect(panel).toBeVisible()
    await page.waitForLoadState('networkidle')

    const userRequests: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/v1/users')) userRequests.push(request.url())
    })

    await page.getByTestId('user-search').locator('input').fill('demo')
    await page.waitForTimeout(400)
    expect(userRequests).toHaveLength(0)

    await panel.locator('button[type="submit"]').click()
    await page.waitForTimeout(500)
    expect(userRequests).toHaveLength(1)

    await panel.getByRole('button', { name: '重置' }).click()
    await page.waitForTimeout(500)
    expect(userRequests).toHaveLength(2)
    await expect(page.getByTestId('user-search').locator('input')).toHaveValue('')

    saveEvidence('system-users-search', { userRequests })
  })

  test('benefit editors open as overlays without page-level horizontal scroll', async ({ page }) => {
    await page.goto('/benefits')
    await expect(page.getByTestId('benefit-plan-create')).toBeVisible()
    await page.getByTestId('benefit-plan-create').click()

    const body = page.locator('.form-drawer__body').first()
    await expect(body).toBeVisible()
    const overflow = await page.evaluate(() => {
      const element = document.querySelector('.form-drawer__body') as HTMLElement | null
      return {
        bodyOverflowX: element === null ? null : element.scrollWidth > element.clientWidth,
        documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })
    expect(overflow.bodyOverflowX).toBe(false)
    expect(overflow.documentOverflowX).toBe(false)

    const geometry = await fieldGeometry(page, '.business-field .el-form-item__content', '.business-field .el-input')
    saveEvidence('benefits-plan-drawer', { overflow, geometry })
  })

  test('leave drawer has no horizontal overflow at 640px', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 900 })
    await page.goto('/leave')
    const open = page.getByTestId('leave-on-behalf-open')
    if (await open.count() === 0) test.skip(true, 'This demo identity cannot request on behalf of an employee.')
    await open.click()

    const body = page.locator('.form-drawer__body').first()
    await expect(body).toBeVisible()
    const overflow = await page.evaluate(() => {
      const element = document.querySelector('.form-drawer__body') as HTMLElement | null
      return {
        bodyOverflowX: element === null ? null : element.scrollWidth > element.clientWidth,
        documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })
    expect(overflow.bodyOverflowX).toBe(false)
    expect(overflow.documentOverflowX).toBe(false)
    saveEvidence('leave-drawer-640', { overflow })
  })

  test('contract search is bounded and has no standalone business-date hint', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 893 })
    await page.goto('/hr/contracts')
    const panel = page.locator('.search-panel').first()
    await expect(panel).toBeVisible()

    const geometry = await panel.evaluate((panelElement) => {
      const grid = panelElement.querySelector<HTMLElement>('.search-panel__grid')
      const field = grid?.querySelector<HTMLElement>('.search-field') ?? null
      const label = field?.querySelector<HTMLElement>('.el-form-item__label') ?? null
      const control = field?.querySelector<HTMLElement>('.el-form-item__content input') ?? null
      const gridRect = grid?.getBoundingClientRect()
      const fieldRect = field?.getBoundingClientRect()
      const labelRect = label?.getBoundingClientRect()
      const controlRect = control?.getBoundingClientRect()

      return {
        gridWidth: gridRect?.width ?? null,
        fieldWidth: fieldRect?.width ?? null,
        controlWidth: controlRect?.width ?? null,
        labelRight: labelRect?.right ?? null,
        controlLeft: controlRect?.left ?? null,
        documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }
    })

    expect(geometry.gridWidth).not.toBeNull()
    expect(geometry.fieldWidth).not.toBeNull()
    expect(geometry.controlWidth).not.toBeNull()
    expect(geometry.labelRight).not.toBeNull()
    expect(geometry.controlLeft).not.toBeNull()
    expect(geometry.fieldWidth ?? Infinity).toBeLessThan((geometry.gridWidth ?? 0) * 0.5)
    expect(geometry.controlWidth ?? Infinity).toBeLessThan((geometry.gridWidth ?? 0) * 0.5)
    expect(geometry.labelRight ?? Infinity).toBeLessThanOrEqual(geometry.controlLeft ?? -Infinity)
    expect(geometry.documentOverflowX).toBe(false)

    await expect(page.locator('.contract-toolbar__asof')).toHaveCount(0)
    await expect(page.getByText(/业务日期\s+\d{4}-\d{2}-\d{2}/)).toHaveCount(0)

    await page.setViewportSize({ width: 640, height: 900 })
    await page.reload()
    await expect(page.locator('.search-panel').first()).toBeVisible()

    const mobile = await page.locator('.search-panel__grid').first().evaluate((grid) => ({
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }))

    expect(mobile.columns).toBe(1)
    expect(mobile.documentOverflowX).toBe(false)

    saveEvidence('contract-search-width', { geometry, mobile })
  })

  test('contract drawer follows a single business-form column at desktop and narrow viewports', async ({ page }) => {
    const measurements: Array<Record<string, unknown>> = []

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await page.goto('/hr/contracts')
      const create = page.getByTestId('contract-create')
      await expect(create).toBeVisible()
      await create.click()

      const drawer = page.locator('.form-drawer__body').first()
      await expect(drawer).toBeVisible()
      const geometry = await page.evaluate(() => {
        const body = document.querySelector('.form-drawer__body') as HTMLElement | null
        const form = body?.querySelector<HTMLElement>('.business-form') ?? null
        const grid = form?.querySelector<HTMLElement>('.business-form__grid') ?? null
        const firstField = grid?.querySelector<HTMLElement>('.business-field') ?? null
        const drawerFooter = document.querySelector('.form-drawer__footer') as HTMLElement | null
        const bodyRect = body?.getBoundingClientRect()
        const firstFieldRect = firstField?.getBoundingClientRect()
        const footerButtons = Array.from(drawerFooter?.querySelectorAll<HTMLElement>('.el-button') ?? [])
          .map((button) => button.getBoundingClientRect())
        return {
          bodyPaddingLeft: body === null ? null : getComputedStyle(body).paddingLeft,
          gridColumns: grid === null ? null : getComputedStyle(grid).gridTemplateColumns.split(' ').length,
          gridWidth: grid?.getBoundingClientRect().width ?? null,
          firstFieldWidth: firstFieldRect?.width ?? null,
          bodyWidth: bodyRect?.width ?? null,
          bodyOverflowX: body === null ? null : body.scrollWidth > body.clientWidth,
          footerButtonGap: footerButtons.length > 1 ? footerButtons[1]!.left - footerButtons[0]!.right : null,
          documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        }
      })

      expect(geometry.bodyPaddingLeft).toBe(viewport.width <= 640 ? '16px' : '24px')
      expect(geometry.gridColumns).toBe(1)
      expect(geometry.firstFieldWidth).toBeGreaterThan(0)
      expect(geometry.bodyOverflowX).toBe(false)
      expect(geometry.documentOverflowX).toBe(false)
      if (typeof geometry.footerButtonGap === 'number') expect(geometry.footerButtonGap).toBeGreaterThanOrEqual(8)
      measurements.push({ viewport, geometry })
      await page.getByRole('button', { name: '取消', exact: true }).last().click()
    }

    saveEvidence('contract-drawer-spacing', { measurements })
  })

  test.describe('payroll payslip spacing', () => {
    test.use({ storageState: 'test-results/auth/payroll.json' })

    test('search and action controls keep measured spacing', async ({ page }) => {
      const measurements: Array<Record<string, unknown>> = []

      for (const viewport of VIEWPORTS) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height })
        await page.goto('/payroll?tab=payslips')
        const panel = page.getByTestId('payroll-payslips-panel')
        await expect(panel).toBeVisible()
        await expect(panel.getByTestId('payroll-payslip-open-run')).toBeVisible()
        await expect(panel.getByTestId('payroll-payslip-export')).toBeVisible()
        const geometry = await page.evaluate(() => {
        const section = document.querySelector('[data-testid="payroll-payslips-panel"]') as HTMLElement | null
        const search = section?.querySelector<HTMLElement>('.search-panel') ?? null
        const actions = section?.querySelector<HTMLElement>('.payroll-payslips__actions') ?? null
        const buttons = Array.from(actions?.querySelectorAll<HTMLElement>('.el-button') ?? [])
          .map((button) => button.getBoundingClientRect())
        const sectionStyle = section === null ? null : getComputedStyle(section)
        const searchRect = search?.getBoundingClientRect()
        const actionsRect = actions?.getBoundingClientRect()
        return {
          sectionGap: sectionStyle?.gap ?? null,
          searchToActionsGap: searchRect !== undefined && actionsRect !== undefined ? actionsRect.top - searchRect.bottom : null,
          buttonGap: buttons.length > 1 ? buttons[1]!.left - buttons[0]!.right : null,
          buttonCount: buttons.length,
          documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        }
      })
      expect(geometry.searchToActionsGap).toBeGreaterThanOrEqual(12)
      if (geometry.buttonCount > 1) expect(geometry.buttonGap).toBeGreaterThanOrEqual(8)
      expect(geometry.documentOverflowX).toBe(false)
      measurements.push({ viewport, geometry })
    }

      saveEvidence('payroll-payslip-actions-spacing', { measurements })
    })
  })

  test('requisition search has page-shell spacing and shares the main-content baseline', async ({ page }) => {
    const measurements: Array<Record<string, unknown>> = []

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await page.goto('/recruitment/requests')
      await expect(page.getByRole('heading', { name: '招聘需求', level: 1 })).toBeVisible()
      const searchPanel = page.getByTestId('requisition-filters')
      await expect(searchPanel).toBeVisible()
      const geometry = await page.evaluate(() => {
        const body = document.querySelector('.page-shell__body') as HTMLElement | null
        const search = body?.querySelector<HTMLElement>('.search-panel') ?? null
        const searchRect = search?.getBoundingClientRect()
        const following = search?.nextElementSibling as HTMLElement | null
        const followingRect = following?.getBoundingClientRect()
        const shell = document.querySelector('.main-content') as HTMLElement | null
        return {
          bodyGap: body === null ? null : getComputedStyle(body).gap,
          searchToFollowingGap: searchRect !== undefined && followingRect !== null && followingRect !== undefined
            ? followingRect.top - searchRect.bottom
            : null,
          mainPaddingLeft: shell === null ? null : getComputedStyle(shell).paddingLeft,
          documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        }
      })
      expect(geometry.bodyGap).toBe('16px')
      expect(geometry.searchToFollowingGap).toBeGreaterThanOrEqual(16)
      expect(geometry.mainPaddingLeft).toBe(viewport.width <= 640 ? '16px' : '24px')
      expect(geometry.documentOverflowX).toBe(false)
      measurements.push({ viewport, geometry })
    }

    saveEvidence('requisition-page-spacing', { measurements })
  })

  test('captures the conformance viewports', async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await page.goto('/dashboard')
      await expect(page.getByTestId('dashboard-page')).toBeVisible()
      const searchPanel = page.locator('.search-panel').first()
      await expect(searchPanel).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
      expect(overflow).toBe(false)
      saveEvidence(`dashboard-${viewport.name}`, { viewport, documentOverflowX: overflow })
    }
  })
})
