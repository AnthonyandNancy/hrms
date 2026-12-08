import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { useSessionStore } from '@/stores/session'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AttendanceClosingPanel from '@/modules/time/attendance/components/AttendanceClosingPanel.vue'
import * as api from '@/modules/time/attendance/api'
import { ApiError } from '@/api/errors'

vi.mock('@/modules/time/attendance/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/time/attendance/api')>()
  return {
    ...actual,
    closeAttendancePeriod: vi.fn(),
    reopenAttendancePeriod: vi.fn(),
    recalculateAttendancePeriod: vi.fn(),
    getAttendanceRecalculation: vi.fn(),
    retryAttendanceRecalculation: vi.fn(),
  }
})

function job(overrides: Partial<api.AttendanceRecalculationJob> = {}): api.AttendanceRecalculationJob {
  return {
    id: 41,
    month: '2026-11',
    status: 'RUNNING',
    requestedFrom: '2026-11-01',
    requestedTo: '2026-11-30',
    processableFrom: '2026-11-01',
    processableTo: '2026-11-30',
    employmentId: null,
    processedUnits: 4,
    failedUnits: 0,
    totalUnits: 22,
    failureReason: null,
    notProcessed: [],
    ...overrides,
  }
}

function mountPanel(employmentId: number | null = null) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities: ['time.attendance.manage'],
    pageActions: { attendance: ['attendance.recalculation.retry'] },
    principal: { employmentId: 1 } as never,
  })

  return mount(AttendanceClosingPanel, {
    props: { closures: [], loading: false, error: '', employmentId },
    global: { plugins: [pinia, ElementPlus] },
  })
}

describe('AttendanceClosingPanel recalculation polling', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('shows the accepted job, polls it and offers an explicit retry after an execution failure', async () => {
    vi.useFakeTimers()
    vi.mocked(api.recalculateAttendancePeriod).mockResolvedValue(job())
    vi.mocked(api.getAttendanceRecalculation).mockResolvedValue(job({
      status: 'FAILED',
      failureReason: 'DISPATCH_FAILED',
    }))
    vi.mocked(api.retryAttendanceRecalculation).mockResolvedValue(job({ status: 'QUEUED' }))

    const wrapper = mountPanel()
    await wrapper.get('[data-testid="attendance-close-month"]').setValue('2026-11')
    await wrapper.get('[data-testid="attendance-recalculate"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="attendance-recalculation-job"]').text()).toContain('#41')
    expect(wrapper.get('[data-testid="attendance-recalculation-job"]').text()).toContain('执行中')

    await vi.advanceTimersByTimeAsync(1500)
    await flushPromises()
    const retry = wrapper.find('[data-testid="attendance-recalculation-retry"]')
    expect(retry.exists()).toBe(true)
    await retry.trigger('click')
    await flushPromises()

    expect(api.retryAttendanceRecalculation).toHaveBeenCalledWith(41, expect.any(String))
    expect(wrapper.get('[data-testid="attendance-recalculation-job"]').text()).toContain('排队中')
    wrapper.unmount()
  })
  it('reuses the same submission key after an uncertain network result', async () => {
    vi.mocked(api.recalculateAttendancePeriod)
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'offline'))
      .mockResolvedValueOnce(job({ status: 'COMPLETED' }))
    const wrapper = mountPanel()
    await wrapper.get('[data-testid="attendance-close-month"]').setValue('2026-11')
    await wrapper.get('[data-testid="attendance-recalculate"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="attendance-recalculate"]').trigger('click')
    await flushPromises()

    expect(api.recalculateAttendancePeriod).toHaveBeenCalledTimes(2)
    expect(vi.mocked(api.recalculateAttendancePeriod).mock.calls[0]?.[2])
      .toBe(vi.mocked(api.recalculateAttendancePeriod).mock.calls[1]?.[2])
    wrapper.unmount()
  })

  it('keeps the task visible after a polling failure and refreshes its state explicitly', async () => {
    vi.useFakeTimers()
    vi.mocked(api.recalculateAttendancePeriod).mockResolvedValue(job())
    vi.mocked(api.getAttendanceRecalculation)
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'offline'))
      .mockResolvedValueOnce(job({ status: 'COMPLETED', processedUnits: 22 }))
    const wrapper = mountPanel()
    await wrapper.get('[data-testid="attendance-close-month"]').setValue('2026-11')
    await wrapper.get('[data-testid="attendance-recalculate"]').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(1500)
    await flushPromises()

    expect(wrapper.get('[data-testid="attendance-recalculation-job"]').text()).toContain('#41')
    await wrapper.get('[data-testid="attendance-recalculation-refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="attendance-recalculation-job"]').text()).toContain('已完成')
    expect(api.recalculateAttendancePeriod).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('does not schedule another poll when an in-flight query resolves after unmount', async () => {
    vi.useFakeTimers()
    vi.mocked(api.recalculateAttendancePeriod).mockResolvedValue(job())
    let resolveQuery!: (value: api.AttendanceRecalculationJob) => void
    vi.mocked(api.getAttendanceRecalculation).mockImplementationOnce(() => new Promise((resolve) => { resolveQuery = resolve }))
    const wrapper = mountPanel()
    await wrapper.get('[data-testid="attendance-close-month"]').setValue('2026-11')
    await wrapper.get('[data-testid="attendance-recalculate"]').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(1500)
    wrapper.unmount()
    resolveQuery(job())
    await flushPromises()
    await vi.advanceTimersByTimeAsync(5000)

    expect(api.getAttendanceRecalculation).toHaveBeenCalledTimes(1)
  })

  it('explains blocked current-day work and hides retry when the retry action is unavailable', async () => {
    vi.mocked(api.recalculateAttendancePeriod).mockResolvedValue(job({
      status: 'BLOCKED', processableFrom: null, processableTo: null,
      failureReason: 'CURRENT_DAY_BOUNDARY_REQUIRED', notProcessed: ['2026-11-01~2026-11-30'],
    }))
    const wrapper = mountPanel()
    useSessionStore().$patch({ pageActions: { attendance: [] } })
    await wrapper.get('[data-testid="attendance-close-month"]').setValue('2026-11')
    await wrapper.get('[data-testid="attendance-recalculate"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="attendance-recalculation-job"]').text()).toContain('尚未确定当日结算边界')
    expect(wrapper.find('[data-testid="attendance-recalculation-retry"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('explains a lost dispatch and offers an explicit retry', async () => {
    vi.mocked(api.recalculateAttendancePeriod).mockResolvedValue(job({
      status: 'FAILED', failureReason: 'DISPATCH_UNCONFIRMED',
    }))
    const wrapper = mountPanel()
    await wrapper.get('[data-testid="attendance-close-month"]').setValue('2026-11')
    await wrapper.get('[data-testid="attendance-recalculate"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="attendance-recalculation-job"]').text()).toContain('未确认任务投递')
    expect(wrapper.find('[data-testid="attendance-recalculation-retry"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('submits the explicitly selected employment instead of a whole-company job', async () => {
    vi.mocked(api.recalculateAttendancePeriod).mockResolvedValue(job({ status: 'COMPLETED', employmentId: 22 }))
    const wrapper = mountPanel(22)
    await wrapper.get('[data-testid="attendance-close-month"]').setValue('2026-11')
    await wrapper.get('[data-testid="attendance-recalculate"]').trigger('click')
    await flushPromises()

    expect(api.recalculateAttendancePeriod).toHaveBeenCalledWith('2026-11', 22, expect.any(String))
    expect(wrapper.get('[data-testid="attendance-recalculation-subject"]').text()).toContain('已选员工')
    wrapper.unmount()
  })

})
