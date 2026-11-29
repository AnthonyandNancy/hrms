import { expect, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * V2.5 E04/E06 real-stack acceptance.
 *
 * Both cases use the real authenticated session created by
 * real-auth.setup.ts. The employee source row is discovered from the live
 * directory rather than assuming a clean-install or upgrade fixture number.
 * The position case uses the real import API because /hr/positions does not
 * expose an import launcher; that is still an API + DB assertion, not a mock.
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

type PositionListPayload = {
  data?: { items?: Array<{ id?: number; code?: string }> }
}

type EmployeeSource = {
  employeeNo: string
  employmentId: number
  legalName: string
  email: string | null
  orgUnitCode: string
  positionCode: string
  hireDate: string
  employmentType: string
}

type ApiResult = { status: number; body: unknown }

function csvRow(values: readonly string[]): string {
  return values.map((value) => `"${value.replaceAll('"', '""')}"`).join(',')
}

test.describe('@real V2.5 E04/E06 import update and grade rejection', () => {
  test.describe.configure({ timeout: 120_000 })
  test.use({ storageState: 'test-results/auth/hr.json' })

  test('employee import update mode previews, confirms a clear and persists a rename', async ({ page }) => {
    await page.goto('/hr/employees', { waitUntil: 'load' })
    await expect(page.getByRole('heading', { name: '员工列表', level: 1 })).toBeVisible({ timeout: 20_000 })

    // Resolve the real source employee and its current org/position/date data
    // through the same in-page session the UI uses. No employee number is
    // hardcoded; the upgrade stack can supply its own number explicitly.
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
      const query = upgrade === ''
        ? '?page=1&page_size=20&status=ACTIVE'
        : `?page=1&page_size=20&q=${encodeURIComponent(upgrade)}`
      const list = await getJson(`/v1/employees${query}`) as EmployeeListPayload
      const rows = list.data?.items ?? []
      const row = upgrade === ''
        ? rows.find((candidate) => candidate.status === 'ACTIVE')
        : rows.find((candidate) => candidate.employee_no === upgrade)

      if (!row || typeof row.employment_id !== 'number' || typeof row.employee_no !== 'string') {
        throw new Error(`No live employee matched ${upgrade === '' ? 'the first ACTIVE directory row' : upgrade}`)
      }

      const detail = await getJson(`/v1/employees/${row.employment_id}`) as EmployeeDetailPayload
      const assignment = detail.data?.current_assignment ?? row.current_assignment ?? null
      const orgUnitId = Number(assignment?.org_unit_id ?? 0)
      const positionId = Number(assignment?.position_id ?? 0)

      let orgUnitCode = ''
      if (orgUnitId > 0) {
        const departments = await getJson('/v1/departments?page=1&page_size=100') as DepartmentListPayload
        orgUnitCode = departments.data?.items?.find((unit) => unit.id === orgUnitId)?.code ?? ''
      }

      let positionCode = ''
      if (positionId > 0) {
        const positions = await getJson('/v1/positions?page=1&page_size=100') as PositionListPayload
        positionCode = positions.data?.items?.find((position) => position.id === positionId)?.code ?? ''
      }

      return {
        employeeNo: row.employee_no,
        employmentId: row.employment_id,
        legalName: detail.data?.person?.legal_name ?? row.person_name ?? '',
        email: detail.data?.person?.email ?? null,
        orgUnitCode,
        positionCode,
        hireDate: detail.data?.hire_date ?? row.hire_date ?? '',
        employmentType: detail.data?.employment_type ?? row.employment_type ?? '',
      }
    }, process.env.HRMS_UPGRADE_EMPLOYEE_NO ?? '')

    expect(source.employeeNo).not.toBe('')
    expect(source.employmentId).toBeGreaterThan(0)
    expect(source.orgUnitCode, 'the source employee must resolve a live department code').not.toBe('')
    expect(source.hireDate).not.toBe('')
    expect(source.employmentType).not.toBe('')

    // The employee update contract accepts only legal_name/email/mobile.
    // CREATE_ONLY_FIELDS are hard row errors even when they repeat the stored
    // value, so those template columns stay present but blank. This proves the
    // E06 blank-is-unchanged and explicit-clear semantics without inventing an
    // unsupported org/date write path.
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
    const changedName = `Synthetic Import Update ${Date.now()}`
    const csv = [
      headers.join(','),
      csvRow([
        source.employeeNo,
        changedName,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '__CLEAR__',
      ]),
    ].join('\n') + '\n'

    // test-results/fixtures is runtime evidence, not a committed fixture.
    const csvPath = join(process.cwd(), 'test-results', 'fixtures', 'employee-update.csv')
    mkdirSync(dirname(csvPath), { recursive: true })
    writeFileSync(csvPath, csv, 'utf8')

    await page.getByTestId('employee-import').click()
    await expect(page.getByTestId('import-mode')).toBeVisible()
    await page.getByTestId('import-mode').click()
    await page.getByRole('option', { name: '更新', exact: true }).click()
    // The template is deliberately never downloaded in this journey.
    await page.getByTestId('import-next-upload').click()
    await page.locator('input[type="file"]').setInputFiles(csvPath)
    await page.getByTestId('import-upload-validate').click()

    const clearWarning = page.getByTestId('import-clear-warning')
    await expect(clearWarning).toBeVisible({ timeout: 30_000 })
    await expect(clearWarning).toContainText('更新')
    await expect(page.getByTestId('import-clear-confirm')).toBeVisible()

    const commit = page.getByTestId('import-commit')
    await expect(commit).toBeVisible()
    await expect(commit).toBeDisabled()

    await page.getByTestId('import-clear-confirm').locator('input[type="checkbox"]').check()
    await expect(commit).toBeEnabled()
    await commit.click()

    await expect(page.getByText(/导入全部成功/)).toBeVisible({ timeout: 30_000 })

    // Server read-back: the rename is persisted and the blank email cell
    // preserved the stored contact value. The read does not trust the preview.
    const persisted = await page.evaluate(async (employeeNo) => {
      const response = await fetch(
        new URL(`/v1/employees?page=1&page_size=20&q=${encodeURIComponent(employeeNo)}`, window.location.origin).toString(),
        { credentials: 'include', headers: { Accept: 'application/json' } },
      )
      const body = await response.json() as EmployeeListPayload
      const row = body.data?.items?.find((item) => item.employee_no === employeeNo)
      if (!row || typeof row.employment_id !== 'number') return null
      const detailResponse = await fetch(
        new URL(`/v1/employees/${row.employment_id}`, window.location.origin).toString(),
        { credentials: 'include', headers: { Accept: 'application/json' } },
      )
      const detail = await detailResponse.json().catch(() => null) as EmployeeDetailPayload | null
      return {
        name: row.person_name ?? null,
        email: detail?.data?.person?.email ?? null,
      }
    }, source.employeeNo)
    expect(persisted?.name).toBe(changedName)
    expect(persisted?.email).toBe(source.email)
  })

  test('position import preview rejects an unknown grade and creates no position row', async ({ page }) => {
    await page.goto('/hr/positions', { waitUntil: 'load' })
    await expect(page.getByRole('heading', { name: '岗位工作台', level: 1 })).toBeVisible({ timeout: 20_000 })

    // There is intentionally no position import launcher today. Do not invent
    // UI: use the same real authenticated API and DB boundary instead.
    await expect(page.getByTestId('position-import')).toHaveCount(0)

    const csrf = await page.evaluate(async () => {
      const response = await fetch(new URL('/v1/auth/csrf', window.location.origin).toString(), {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      })
      const body = await response.json() as { data?: { csrf_token?: string } }
      return body.data?.csrf_token ?? ''
    })
    expect(csrf).not.toBe('')

    const code = `SYN-POS-GRADE-${Date.now()}`
    const headers = ['岗位编码', '岗位名称', '部门编码', '职级', '编制上限', '生效日期', '失效日期']
    const csv = '\uFEFF' + [
      headers.join(','),
      csvRow([code, 'Synthetic Unknown Grade Position', '', 'NO-SUCH-GRADE', '', '', '']),
    ].join('\n') + '\n'

    const upload = await page.evaluate(async ({ csvText, csrfToken, positionCode }): Promise<ApiResult> => {
      const body = new FormData()
      body.append('type', 'positions')
      body.append('mode', 'create')
      body.append('file', new File([csvText], `position-bad-grade-${positionCode}.csv`, { type: 'text/csv' }))
      const response = await fetch(new URL('/v1/imports/jobs', window.location.origin).toString(), {
        method: 'POST',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'X-CSRF-Token': csrfToken,
          'Idempotency-Key': `v25-position-upload-${positionCode}`,
        },
        body,
      })
      return { status: response.status, body: await response.json().catch(() => null) }
    }, { csvText: csv, csrfToken: csrf, positionCode: code })

    expect(upload.status, JSON.stringify(upload.body)).toBe(201)
    const jobId = Number((upload.body as { data?: { id?: number } }).data?.id ?? 0)
    expect(jobId).toBeGreaterThan(0)

    const validation = await page.evaluate(async ({ id, csrfToken, positionCode }): Promise<ApiResult> => {
      const response = await fetch(
        new URL(`/v1/imports/jobs/${id}/validate`, window.location.origin).toString(),
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-CSRF-Token': csrfToken,
            'Idempotency-Key': `v25-position-validate-${positionCode}`,
          },
          body: JSON.stringify({}),
        },
      )
      return { status: response.status, body: await response.json().catch(() => null) }
    }, { id: jobId, csrfToken: csrf, positionCode: code })

    expect(validation.status, JSON.stringify(validation.body)).toBe(200)
    const validated = (validation.body as {
      data?: {
        status?: string
        invalid_rows?: number
        preview?: { rows?: Array<{ error_code?: string | null; message?: string | null }> }
      }
    }).data
    expect(validated?.status).toBe('INVALID')
    expect(validated?.invalid_rows ?? 0).toBeGreaterThan(0)
    const previewRows = validated?.preview?.rows ?? []
    expect(
      previewRows.some((row) => row.error_code === 'POSITION_GRADE_NOT_FOUND'),
      JSON.stringify(previewRows),
    ).toBe(true)

    // Preview is zero-write and the unknown-grade row was never committed.
    const positions = await page.evaluate(async (positionCode): Promise<ApiResult> => {
      const response = await fetch(
        new URL(`/v1/positions?q=${encodeURIComponent(positionCode)}&page=1&page_size=20`, window.location.origin).toString(),
        { credentials: 'include', headers: { Accept: 'application/json' } },
      )
      return { status: response.status, body: await response.json().catch(() => null) }
    }, code)

    expect(positions.status, JSON.stringify(positions.body)).toBe(200)
    const items = (positions.body as { data?: { items?: Array<{ code?: string }> } }).data?.items ?? []
    expect(items.filter((position) => position.code === code)).toHaveLength(0)
  })
})
