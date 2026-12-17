import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useSessionStore } from '@/stores/session'
import ElementPlus from 'element-plus'
import AttendanceWorkspacePage from '@/modules/time/attendance/pages/AttendanceWorkspacePage.vue'
import AttendanceRecordTable from '@/modules/time/attendance/components/AttendanceRecordTable.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import { exportAttendanceRecords } from '@/modules/time/attendance/api'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: (...args: unknown[]) => resource.get(...args),
  resourcePost: (...args: unknown[]) => resource.post(...args),
  resourcePatch: (...args: unknown[]) => resource.patch(...args),
}))

function monthPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    month: '2026-11',
    timezone: 'Asia/Shanghai',
    employment_id: 1,
    employee_name: 'E0001',
    days: [
      {
        date: '2026-11-24',
        business_date: '2026-11-24',
        weekday: 'Tuesday',
        status: 'LATE',
        employment_id: 1,
        employee_name: 'E0001',
        first_in: '2026-11-24T01:12:00Z',
        last_out: '2026-11-24T10:00:00Z',
        scheduled_minutes: 480,
        worked_minutes: 468,
        late_minutes: 12,
        early_leave_minutes: 0,
        absence_minutes: 12,
        exceptionLabel: '迟到 12 分钟',
      },
    ],
    summary: { expectedDays: 1, presentDays: 1, lateCount: 1, absentCount: 0, leaveDays: 0, remoteDays: 0 },
    exceptions: [],
    ...overrides,
  }
}

function recordPage(): Record<string, unknown> {
  return {
    items: [
      {
        employment_id: 1,
        employee_no: 'E0001',
        employee_name: '合成员工',
        business_date: '2026-11-24',
        first_in: '2026-11-24T01:12:00Z',
        last_out: '2026-11-24T10:00:00Z',
        source: 'DEVICE',
        status: 'LATE',
        late_minutes: 12,
        early_leave_minutes: 0,
        absence_minutes: 0,
        exception_label: '迟到 12 分钟',
      },
    ],
    page: 1,
    page_size: 20,
    total: 1,
    as_of: '2026-11-27',
    partial: false,
    partial_reason: null,
  }
}

function punchPage(): Record<string, unknown> {
  return {
    items: [
      {
        id: 9,
        employment_id: 1,
        punched_at_utc: '2026-11-24T01:12:00Z',
        source: 'DEVICE',
        device_id: 'DEV-SYNTH-01',
      },
    ],
    page: 1,
    page_size: 20,
    total: 1,
    as_of: '2026-11-27',
    partial: false,
    partial_reason: null,
  }
}

async function mountPage(
  capabilities: string[],
  query = '',
  employmentId: number | null = 1,
  attendanceOperations: string[] = ['read', 'create', 'update', 'delete', 'export', 'import', 'approve'],
): Promise<{ wrapper: ReturnType<typeof mount>; router: Router }> {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities,
    principal: employmentId === null ? null : { employmentId } as never,
  })
  useSessionStore().uiBusinessPermissions = [{ permission_key: 'time.attendance', page_code: 'attendance', operations: attendanceOperations }]

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/attendance', name: 'attendance', component: { template: '<div />' } }],
  })
  await router.push(`/attendance${query}`)
  await router.isReady()

  const wrapper = mount(AttendanceWorkspacePage, {
    global: {
      plugins: [pinia, router, ElementPlus],
    },
  })
  return { wrapper, router }
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
  resource.get.mockImplementation((path: string) => {
    if (path === '/v1/time/attendance') return Promise.resolve(monthPayload())
    if (path === '/v1/time/attendance/records') return Promise.resolve(recordPage())
    if (path === '/v1/time/punches') return Promise.resolve(punchPage())
    if (path === '/v1/time/attendance/rules') {
      return Promise.resolve({
        items: [
          {
            id: 1,
            version: 'TIME-RULES-2026.1',
            effective_from: '2026-01-01',
            checksum: 'a'.repeat(64),
            config: { count_break: true, overtime_after_scheduled: true, incomplete_threshold_minutes: 1 },
            is_effective: true,
          },
        ],
      })
    }
    if (path === '/v1/time/shifts') {
      return Promise.resolve({
        items: [
          {
            id: 1,
            code: 'DAY',
            name: '白班',
            start_local_time: '09:00',
            end_local_time: '18:00',
            crosses_midnight: false,
            break_minutes: 60,
            late_grace_minutes: 0,
            early_grace_minutes: 0,
            standard_hours_decimal: '8.000000',
            version: 1,
            valid_from: '2026-01-01',
            valid_to: '9999-12-31',
          },
        ],
      })
    }
    if (path === '/v1/time/shift-schedules') {
      return Promise.resolve({
        items: [
          {
            id: 3,
            employment_id: 1,
            business_date: '2026-11-24',
            shift_template_id: 1,
            shift_code: 'DAY',
            shift_name: '白班',
            start_local_time: '09:00',
            end_local_time: '18:00',
            crosses_midnight: false,
          },
        ],
        page: 1,
        page_size: 20,
        total: 1,
        as_of: '2026-11-27',
      })
    }
    if (path === '/v1/time/attendance/closings') {
      return Promise.resolve({
        items: [
          {
            id: 5,
            month: '2026-11',
            status: 'CLOSED',
            closed_by: 10,
            closed_at: '2026-11-27T01:00:00Z',
            reopened_by: null,
            reopened_at: null,
            reopen_reason: null,
          },
        ],
        page: 1,
        page_size: 20,
        total: 1,
        as_of: '2026-11-27',
      })
    }
    if (path === '/v1/time/attendance/devices') {
      return Promise.resolve({
        items: [
          {
            id: 7,
            code: 'DEV-SYNTH-01',
            name: '合成门禁',
            adapter: 'ZK-LAN',
            health: 'ONLINE',
            last_seen_at: '2026-11-27T01:00:00Z',
            active: true,
          },
        ],
        page: 1,
        page_size: 20,
        total: 1,
        as_of: '2026-11-27',
      })
    }
    return Promise.resolve({ items: [] })
  })
})

describe('M09 attendance role-aware workspace tabs', () => {
  it('keeps the deep-linked employee as the explicit recalculation subject', async () => {
    resource.post.mockResolvedValue({
      id: 81, month: '2026-11', status: 'COMPLETED',
      requestedFrom: '2026-11-01', requestedTo: '2026-11-30',
      processableFrom: '2026-11-01', processableTo: '2026-11-30',
      employmentId: 22, processedUnits: 30, failedUnits: 0, totalUnits: 30,
      failureReason: null, notProcessed: [],
    })
    const { wrapper } = await mountPage(['time.attendance.read', 'time.attendance.manage'], '?month=2026-11&tab=closing&employee=22')
    await flushPromises()
    await wrapper.get('[data-testid="attendance-close-month"]').setValue('2026-11')
    await wrapper.get('[data-testid="attendance-recalculate"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/time/attendance/recalculate',
      { month: '2026-11', employment_id: 22 },
      { idempotencyKey: expect.any(String) },
    )
    wrapper.unmount()
  })

  it('declares the ten-tab type and visibleTabs gate and no TimePayrollPage dependency', () => {
    const page = readFileSync(resolve('src/modules/time/attendance/pages/AttendanceWorkspacePage.vue'), 'utf8')

    expect(page).toContain("type AttendanceTab = 'summary' | 'punches' | 'calendar' | 'exceptions' | 'corrections' | 'rules' | 'shifts' | 'schedules' | 'closing' | 'devices'")
    expect(page).toContain('visibleTabs')
    expect(page).not.toContain('TimePayrollPage')
  })

  it('shows only self-service tabs for an actor without management capabilities', async () => {
    const { wrapper } = await mountPage(['time.attendance.read'], '?month=2026-11')
    await flushPromises()

    expect(wrapper.find('[data-testid="attendance-tab-summary"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="attendance-tab-my"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="attendance-tab-punches"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="attendance-tab-rules"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="attendance-tab-shifts"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="attendance-tab-closing"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="attendance-tab-devices"]').exists()).toBe(false)
  })

  it.each([
    ['has both grants', true, true, true],
    ['has only the capability', true, false, false],
    ['has only the UI operation', false, true, false],
  ])('requires both attendance export grants when showing the export button: %s', async (_label, hasCapability, hasUiOperation, expectedVisible) => {
    const capabilities = ['time.attendance.read', 'time.punch.read']
    if (hasCapability) capabilities.push('time.attendance.export')
    const operations = hasUiOperation ? ['read', 'export'] : ['read']
    const { wrapper } = await mountPage(
      capabilities,
      '?tab=punches&month=2026-11&employee=1',
      1,
      operations,
    )
    await flushPromises()

    expect(wrapper.find('[data-testid="attendance-export"]').exists()).toBe(expectedVisible)
  })

  it('shows management tabs only when the actor holds their read capabilities and real devices exist', async () => {
    const { wrapper } = await mountPage([
      'time.attendance.read',
      'time.punch.read',
      'time.attendance.correct.request',
      'time.attendance.manage',
      'time.attendance.reopen',
      'time.attendance.rule.read',
      'time.shift.read',
      'time.shift.manage',
      'time.shift.schedule.read',
      'time.attendance.device.read',
      'time.attendance.export',
    ], '?month=2026-11')
    await flushPromises()

    for (const tab of ['summary', 'punches', 'calendar', 'exceptions', 'corrections', 'rules', 'shifts', 'schedules', 'closing', 'devices']) {
      expect(wrapper.find(`[data-testid="attendance-tab-${tab}"]`).exists(), tab).toBe(true)
    }
  })

  it('hides the devices tab when the real device list is empty', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/time/attendance') return Promise.resolve(monthPayload())
      if (path === '/v1/time/attendance/devices') return Promise.resolve({ items: [], total: 0 })
      return Promise.resolve({ items: [] })
    })

    const { wrapper } = await mountPage(['time.attendance.read', 'time.attendance.device.read', 'time.attendance.manage'], '?month=2026-11')
    await flushPromises()

    expect(wrapper.find('[data-testid="attendance-tab-devices"]').exists()).toBe(false)
  })

  it('restores an authorised active tab from the query string', async () => {
    const { wrapper } = await mountPage(
      ['time.attendance.read', 'time.attendance.rule.read'],
      '?tab=rules&month=2026-11',
    )
    await flushPromises()

    expect(wrapper.get('[data-testid="attendance-tab-rules"]').attributes('aria-current')).toBe('page')
    expect(wrapper.text()).toContain('TIME-RULES-2026.1')
  })

  it('requests both scoped records and raw punches for the punches tab', async () => {
    const { wrapper } = await mountPage(
      ['time.attendance.read', 'time.punch.read', 'time.attendance.manage'],
      '?tab=punches&month=2026-11&employee=1',
    )
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith(
      '/v1/time/attendance/records',
      expect.objectContaining({ from: '2026-11-01', to: '2026-11-30', employment_id: 1, page: 1, page_size: 20 }),
    )
    expect(resource.get).toHaveBeenCalledWith(
      '/v1/time/punches',
      expect.objectContaining({ from: '2026-11-01', to: '2026-11-30', employment_id: 1 }),
    )
    expect(wrapper.text()).toContain('考勤明细')
    expect(wrapper.text()).toContain('原始打卡')
  })

  it('clears nonempty projections when querying with an empty month', async () => {
    const { wrapper } = await mountPage(['time.attendance.read', 'time.punch.read', 'time.attendance.manage'], '?tab=punches&month=2026-11&employee=1')
    await flushPromises()
    resource.get.mockImplementation((path: string) => Promise.resolve(path === '/v1/time/attendance/records'
      ? { ...recordPage(), page: 2, total: 41 }
      : punchPage()))
    const table = wrapper.getComponent(AttendanceRecordTable)
    table.vm.$emit('update:page', 2)
    await flushPromises()
    expect(table.props()).toMatchObject({ records: expect.any(Array), punches: expect.any(Array), page: 2, total: 41 })
    const calls = resource.get.mock.calls.length

    await wrapper.get('[data-testid="attendance-month"]').setValue('')
    wrapper.getComponent(SearchPanel).vm.$emit('query', {})
    await flushPromises()

    expect(resource.get.mock.calls).toHaveLength(calls)
    expect(table.props()).toMatchObject({ records: [], punches: [], page: 1, total: 0, loading: false, error: '' })
    wrapper.unmount()
  })

  it.each(['resolve', 'reject'] as const)('ignores late punches responses after punch.read is revoked: %s', async (outcome) => {
    const { wrapper } = await mountPage(['time.attendance.read', 'time.punch.read', 'time.attendance.manage'], '?tab=punches&month=2026-11&employee=1')
    await flushPromises()
    const pending: Record<string, Array<{ resolve: (value: unknown) => void; reject: (reason: unknown) => void }>> = {
      '/v1/time/attendance/records': [],
      '/v1/time/punches': [],
    }
    resource.get.mockImplementation((path: string) => {
      if (path in pending) {
        return new Promise((resolve, reject) => pending[path]!.push({ resolve, reject }))
      }
      return Promise.resolve({ items: [] })
    })
    const table = wrapper.getComponent(AttendanceRecordTable)
    table.vm.$emit('update:page', 2)
    await flushPromises()
    expect(pending['/v1/time/attendance/records']).toHaveLength(1)
    expect(pending['/v1/time/punches']).toHaveLength(1)

    useSessionStore().$patch({ capabilities: ['time.attendance.read', 'time.attendance.manage'] })
    await flushPromises()
    expect(table.props()).toMatchObject({ punches: [], error: '', loading: true })

    pending['/v1/time/attendance/records']![0]!.resolve({ ...recordPage(), page: 2, total: 41 })
    await flushPromises()
    expect(table.props()).toMatchObject({ records: expect.any(Array), punches: [], page: 2, total: 41, loading: false, error: '' })
    if (outcome === 'resolve') {
      pending['/v1/time/punches']![0]!.resolve(punchPage())
    } else {
      pending['/v1/time/punches']![0]!.reject(new Error('obsolete punch error'))
    }
    await flushPromises()
    expect(table.props()).toMatchObject({ punches: [], loading: false, error: '' })
    wrapper.unmount()
  })

  it('keeps records loading while a stale request settles after a newer request starts', async () => {
    const { wrapper } = await mountPage(['time.attendance.read', 'time.punch.read', 'time.attendance.manage'], '?tab=punches&month=2026-11&employee=1')
    await flushPromises()
    const pending: Array<{ resolve: (value: unknown) => void; reject: (reason: unknown) => void }> = []
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/time/attendance/records') {
        return new Promise((resolve, reject) => pending.push({ resolve, reject }))
      }
      if (path === '/v1/time/punches') return Promise.resolve(punchPage())
      return Promise.resolve({ items: [] })
    })
    const table = wrapper.getComponent(AttendanceRecordTable)
    const originalRecords = table.props('records')
    table.vm.$emit('update:page', 2)
    await flushPromises()
    table.vm.$emit('update:page', 3)
    await flushPromises()
    expect(pending).toHaveLength(2)
    expect(table.props('loading')).toBe(true)

    pending[0]!.resolve({ ...recordPage(), page: 2, total: 41 })
    await flushPromises()
    expect(table.props('loading')).toBe(true)
    expect(table.props('records')).toEqual(originalRecords)
    expect(table.props('page')).toBe(1)

    pending[1]!.resolve({ ...recordPage(), page: 3, total: 42 })
    await flushPromises()
    expect(table.props()).toMatchObject({ records: expect.any(Array), page: 3, total: 42, loading: false })
    wrapper.unmount()
  })

  it('resets nonempty page two projections to an empty first page', async () => {
    const { wrapper } = await mountPage(['time.attendance.read', 'time.punch.read', 'time.attendance.manage'], '?tab=punches&month=2026-11&employee=1')
    await flushPromises()
    resource.get.mockImplementation((path: string) => Promise.resolve(path === '/v1/time/attendance/records' ? { ...recordPage(), page: 2, total: 41 } : punchPage()))
    const table = wrapper.getComponent(AttendanceRecordTable)
    table.vm.$emit('update:page', 2)
    await flushPromises()
    expect(table.props('page')).toBe(2)
    const calls = resource.get.mock.calls.length
    wrapper.getComponent(SearchPanel).vm.$emit('reset', {})
    await flushPromises()
    expect(table.props()).toMatchObject({ records: [], punches: [], page: 1, total: 0, error: '', loading: false })
    expect(wrapper.text()).toContain('当前条件下没有考勤明细')
    expect(resource.get.mock.calls).toHaveLength(calls)
    wrapper.unmount()
  })

  it.each(['resolve', 'reject'] as const)('ignores late page responses after reset: %s', async (outcome) => {
    const { wrapper } = await mountPage(['time.attendance.read', 'time.punch.read', 'time.attendance.manage'], '?tab=punches&month=2026-11&employee=1')
    await flushPromises()
    const pending: Array<{ resolve: (value: unknown) => void; reject: (reason: unknown) => void }> = []
    resource.get.mockImplementation(() => new Promise((resolve, reject) => pending.push({ resolve, reject })))
    const table = wrapper.getComponent(AttendanceRecordTable)
    table.vm.$emit('update:page', 2)
    await flushPromises()
    expect(pending).toHaveLength(2)
    wrapper.getComponent(SearchPanel).vm.$emit('reset', {})
    await flushPromises()
    expect(table.props()).toMatchObject({ records: [], punches: [], page: 1, total: 0, error: '', loading: false })
    if (outcome === 'resolve') {
      pending[0]!.resolve({ ...recordPage(), page: 2, total: 41 })
      pending[1]!.resolve(punchPage())
    } else {
      pending.forEach((request) => request.reject(new Error('obsolete page error')))
    }
    await flushPromises()
    expect(table.props()).toMatchObject({ records: [], punches: [], page: 1, total: 0, error: '', loading: false })
    wrapper.unmount()
  })

  it('clears previous records and punches errors on reset', async () => {
    resource.get.mockImplementation(() => Promise.reject(new Error('old load error')))
    const { wrapper } = await mountPage(['time.attendance.read', 'time.punch.read', 'time.attendance.manage'], '?tab=punches&month=2026-11&employee=1')
    await flushPromises()
    const table = wrapper.getComponent(AttendanceRecordTable)
    expect(table.props('error')).toContain('old load error')
    wrapper.getComponent(SearchPanel).vm.$emit('reset', {})
    await flushPromises()
    expect(table.props('error')).toBe('')
    wrapper.unmount()
  })

  it('downloads the server CSV through the audited export endpoint', async () => {
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createObjectURL = vi.fn(() => 'blob:attendance-export')
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL })
    const fetchMock = vi.fn(async () => new Response('employee_no,status\nE0001,LATE\n', {
      status: 200,
      headers: { 'Content-Type': 'text/csv; charset=UTF-8' },
    }))
    vi.stubGlobal('fetch', fetchMock)

    try {
      const { wrapper } = await mountPage(
        ['time.attendance.read', 'time.punch.read', 'time.attendance.manage', 'time.attendance.export'],
        '?tab=punches&month=2026-11&employee=1',
      )
      await flushPromises()
      await wrapper.get('[data-testid="attendance-export"]').trigger('click')
      await flushPromises()

      expect(fetchMock).toHaveBeenCalledWith(
        `${window.location.origin}/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30&employment_id=1`,
        expect.objectContaining({ credentials: 'include' }),
      )
      const firstExportUrl = String((fetchMock.mock.calls as unknown as Array<[string]>)[0]?.[0] ?? '')
      expect(firstExportUrl).toContain('from=2026-11-01')
      expect(firstExportUrl).toContain('to=2026-11-30')
      expect(firstExportUrl).toContain('employment_id=1')
      expect(createObjectURL).toHaveBeenCalledTimes(1)
      expect(wrapper.text()).toContain('考勤明细 CSV 已生成并下载')
    } finally {
      vi.unstubAllGlobals()
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreate })
      Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevoke })
    }
  })

  it.each(['/v1', '/v1/', 'https://api.example.test/v1', 'https://api.example.test/v1/'])(
    'preserves the complete versioned export path for base %s', async (base) => {
      vi.stubEnv('VITE_API_BASE_URL', base)
      const fetchMock = vi.fn(async () => new Response('employee_no,status\nE0001,LATE\n', {
        headers: { 'Content-Type': 'text/csv; charset=UTF-8' },
      }))
      vi.stubGlobal('fetch', fetchMock)
      try {
        await exportAttendanceRecords({ from: '2026-11-01', to: '2026-11-30', employmentId: 22 })
        const origin = base.startsWith('https:') ? 'https://api.example.test' : window.location.origin
        expect(fetchMock).toHaveBeenCalledWith(
          `${origin}/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30&employment_id=22`,
          expect.objectContaining({ credentials: 'include', headers: { Accept: 'text/csv' } }),
        )
      } finally {
        vi.unstubAllEnvs()
        vi.unstubAllGlobals()
      }
    },
  )

  it.each([
    ['text/html', '<!doctype html><html><body>Login</body></html>'],
    ['application/json', '{"message":"unauthenticated"}'],
    ['text/plain', 'not a CSV export'],
    ['text/csv', '<html><body>Login</body></html>'],
  ])('rejects a 200 %s response without a download or success message', async (mime, body) => {
    const originalCreate = URL.createObjectURL
    const createObjectURL = vi.fn(() => 'blob:invalid-export')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, {
      status: 200, headers: { 'Content-Type': mime },
    })))
    let wrapper: ReturnType<typeof mount> | undefined
    try {
      ;({ wrapper } = await mountPage(
        ['time.attendance.read', 'time.punch.read', 'time.attendance.manage', 'time.attendance.export'],
        '?tab=punches&month=2026-11&employee=1',
      ))
      await flushPromises()
      await wrapper.get('[data-testid="attendance-export"]').trigger('click')
      await flushPromises()
      expect(createObjectURL).not.toHaveBeenCalled()
      expect(wrapper.text()).not.toContain('考勤明细 CSV 已生成并下载')
      expect(wrapper.text()).toContain('导出失败')
    } finally {
      wrapper?.unmount()
      vi.unstubAllGlobals()
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreate })
    }
  })

  it('does not call the punch endpoint without time.punch.read', async () => {
    const { wrapper } = await mountPage(
      ['time.attendance.read', 'time.attendance.manage'],
      '?tab=punches&month=2026-11&employee=1',
    )
    await flushPromises()

    expect(resource.get).not.toHaveBeenCalledWith('/v1/time/punches', expect.anything())
    expect(wrapper.find('[data-testid="attendance-punch-table"]').exists()).toBe(false)
  })

  it('renders the explicit unconfigured message rather than fabricating shift data', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/time/attendance') return Promise.resolve(monthPayload())
      if (path === '/v1/time/shifts') return Promise.resolve({ items: [], total: 0 })
      return Promise.resolve({ items: [] })
    })

    const { wrapper } = await mountPage(
      ['time.attendance.read', 'time.shift.read', 'time.shift.manage'],
      '?tab=shifts&month=2026-11',
    )
    await flushPromises()

    expect(wrapper.text()).toContain('还没有配置班次')
    // The editor lives in a drawer; the empty state still offers the entry.
    expect(wrapper.find('[data-testid="attendance-shift-create"]').exists()).toBe(true)
  })
})
