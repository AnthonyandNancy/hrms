import { expect, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * V2.5 E04/E06 real-stack acceptance.
 *
 * These tests use the authenticated HR storage state created by the
 * real-auth.setup project. The employee number and department code are read
 * from the live tenant, so the same spec runs against the clean stack
 * (E002/DEMO fixtures) and the upgraded V2.4 stack supplied through
 * HRMS_UPGRADE_EMPLOYEE_NO.
 */
type EmployeeListPayload = {
  data?: {
    items?: Array<{
      employment_id?: number
      employee_no?: string
      person_name?: string | null
      status?: string
      hire_date?: string | null
      employment_type?: string | null
      current_assignment?: {
        org_unit_id?: number | null
        position_id?: number | null
      } | null
    }>
  }
}

type EmployeeDetailPayload = {
  data?: {
    hire_date?: string
    employment_type?: string
    person?: { legal_name?: string; email?: string | null } | null
    current_assignment?: {
      org_unit_id?: number | null
      position_id?: number | null
    } | null
  }
}

type DepartmentListPayload = {
  data?: { items?: Array<{ id?: number; code?: string }> }
}

type EmployeeSource = {
  employeeNo: string
  employmentId: number
  legalName: string
  email: string | null
  orgUnitCode: string
  hireDate: string
  employmentType: string
}

function csvRow(values: readonly string[]): string {
  return values.map((value) => `"${value.replaceAll('"', '""')}"`).join(',')
}

function fixturePath(name: string): string {
  const path = join(process.cwd(), 'test-results', 'fixtures', name)
  mkdirSync(dirname(path), { recursive: true })

  return path
}

test.describe('@real V2.5 import update and grade rejection', () => {
  test.describe.configure({ timeout: 120_000 })
  test.use({ storageState: 'test-results/auth/hr.json' })

  test('employee update changes a value, keeps a blank and applies a confirmed clear', async ({ page }) => {
    await page.goto('/hr/employees', { waitUntil: 'load' })
    await page.waitForLoadState('networkidle')
    await expect(page.locator('#main-content').getByRole('heading', { name: '员工列表', level: 1 })).toBeVisible()

    // Resolve the subject and its current assignment from the real API, using
    // the page's own session. The upgrade stack names the employee through
    // HRMS_UPGRADE_EMPLOYEE_NO; the clean stack falls back to its seeded
    // E002 demo employee or the first active directory row.
    const source = await page.evaluate(async (upgradeEmployeeNo): Promise<EmployeeSource> => {
      const getJson = async (path: string): Promise<unknown> => {
        const response = await fetch(new URL(path, window.location.origin).toString(), {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        })
        if (!response.ok) throw new Error(`${path} returned ${response.status}`)

        return response.json()
      }

      const upgrade = upgradeEmployeeNo.trim()
      const listPath = upgrade === ''
        ? '/v1/employees?page=1&page_size=20'
        : `/v1/employees?page=1&page_size=20&q=${encodeURIComponent(upgrade)}`
      const list = await getJson(listPath) as EmployeeListPayload
      const rows = list.data?.items ?? []
      const row = upgrade !== ''
        ? rows.find((candidate) => candidate.employee_no === upgrade)
        : rows.find((candidate) => candidate.employee_no === 'E002')
          ?? rows.find((candidate) => candidate.status === 'ACTIVE')
          ?? rows[0]

      if (row === undefined || typeof row.employment_id !== 'number' || typeof row.employee_no !== 'string') {
        throw new Error(`No live employee matched ${upgrade === '' ? 'the clean demo directory' : upgrade}`)
      }

      const detail = await getJson(`/v1/employees/${row.employment_id}`) as EmployeeDetailPayload
      const assignment = detail.data?.current_assignment ?? row.current_assignment ?? null
      const orgUnitId = Number(assignment?.org_unit_id ?? 0)
      let orgUnitCode = ''

      if (orgUnitId > 0) {
        const departments = await getJson('/v1/departments') as DepartmentListPayload
        orgUnitCode = departments.data?.items?.find((unit) => unit.id === orgUnitId)?.code ?? ''
      }

      return {
        employeeNo: row.employee_no,
        employmentId: row.employment_id,
        legalName: detail.data?.person?.legal_name ?? row.person_name ?? '',
        email: detail.data?.person?.email ?? null,
        orgUnitCode,
        hireDate: detail.data?.hire_date ?? row.hire_date ?? '',
        employmentType: detail.data?.employment_type ?? row.employment_type ?? '',
      }
    }, process.env.HRMS_UPGRADE_EMPLOYEE_NO ?? '')

    expect(source.employeeNo).not.toBe('')
    expect(source.employmentId).toBeGreaterThan(0)
    expect(source.orgUnitCode, 'the subject must resolve a live department code').not.toBe('')
    expect(source.hireDate).not.toBe('')
    expect(source.employmentType).not.toBe('')

    const changedName = `Synthetic Import Update ${Date.now()}`
    const headers = [
      '员工编号',
      '姓名',
      '部门编码',
      '岗位编码',
      '入职日期',
      '雇佣类型',
      '工作地点',
      '基本工资(分)',
      '币种',
      '邮箱',
      '手机号',
    ]
    const csv = [
      headers.join(','),
      csvRow([
        source.employeeNo,
        changedName,
        source.orgUnitCode,
        '',
        source.hireDate,
        source.employmentType,
        '',
        '',
        '',
        '',
        '__CLEAR__',
      ]),
    ].join('\n') + '\n'
    const csvPath = fixturePath('employee-update.csv')
    writeFileSync(csvPath, csv, 'utf8')

    await page.getByTestId('employee-import').click()
    await expect(page.getByTestId('import-mode')).toBeVisible()
    await page.getByTestId('import-mode').click()
    await page.getByRole('option', { name: '更新', exact: true }).click()
    await page.getByTestId('import-next-upload').click()
    await page.locator('input[type="file"]').setInputFiles(csvPath)
    await page.getByTestId('import-upload-validate').click()

    await expect(page.getByTestId('import-preview-mode')).toHaveText('更新', { timeout: 30_000 })
    await expect(page.getByTestId('import-clear-warning')).toBeVisible()
    await expect(page.getByTestId('import-clear-confirm')).toBeVisible()

    const commit = page.getByTestId('import-commit')
    await expect(commit).toBeDisabled()

    await page.getByTestId('import-clear-confirm').click()
    await expect(commit).toBeEnabled()
    await commit.click()

    await expect(page.getByText(/导入全部成功/)).toBeVisible({ timeout: 30_000 })

    // Read back from the real API: the rename persisted and the blank email
    // cell did not erase the stored contact value.
    const persisted = await page.evaluate(async (employeeNo) => {
      const listResponse = await fetch(
        new URL(`/v1/employees?page=1&page_size=20&q=${encodeURIComponent(employeeNo)}`, window.location.origin).toString(),
        { credentials: 'include', headers: { Accept: 'application/json' } },
      )
      const list = await listResponse.json() as EmployeeListPayload
      const row = list.data?.items?.find((candidate) => candidate.employee_no === employeeNo)
      if (row === undefined || typeof row.employment_id !== 'number') return null

      const detailResponse = await fetch(
        new URL(`/v1/employees/${row.employment_id}`, window.location.origin).toString(),
        { credentials: 'include', headers: { Accept: 'application/json' } },
      )
      const detail = await detailResponse.json() as EmployeeDetailPayload

      return {
        legalName: detail.data?.person?.legal_name ?? row.person_name ?? null,
        email: detail.data?.person?.email ?? null,
      }
    }, source.employeeNo)

    expect(persisted?.legalName).toBe(changedName)
    expect(persisted?.email).toBe(source.email)
  })

  test('position import rejects an unknown grade', async ({ page }) => {
    await page.goto('/hr/positions', { waitUntil: 'load' })
    await page.waitForLoadState('networkidle')
    await expect(page.locator('h1').first()).toContainText('岗位工作台')

    // The position workspace currently has no import launcher. Do not invent
    // a replacement UI or call the import API behind the page: report the
    // exact missing test id so the product gap stays BLOCKED rather than PASS.
    const launcher = page.getByTestId('position-import')
    if ((await launcher.count()) === 0) {
      test.info().annotations.push({
        type: 'BLOCKED',
        description: '/hr/positions is missing data-testid="position-import"',
      })
      expect(
        launcher,
        'BLOCKED: /hr/positions is missing data-testid="position-import"; position import has no launcher.',
      ).toHaveCount(1)

      return
    }

    const code = `SYN-POS-GRADE-${Date.now()}`
    const headers = ['岗位编码', '岗位名称', '部门编码', '职级', '编制上限', '生效日期', '失效日期']
    const csv = [
      headers.join(','),
      csvRow([code, 'Synthetic Unknown Grade Position', '', 'NO-SUCH-GRADE', '', '', '']),
    ].join('\n') + '\n'
    const csvPath = fixturePath('position-bad-grade.csv')
    writeFileSync(csvPath, csv, 'utf8')

    await launcher.click()
    await expect(page.getByTestId('import-next-upload')).toBeVisible()
    await page.getByTestId('import-next-upload').click()
    await page.locator('input[type="file"]').setInputFiles(csvPath)
    await page.getByTestId('import-upload-validate').click()

    await expect(page.getByText('职级不存在或已停用')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('import-commit')).toBeDisabled()
  })
})
