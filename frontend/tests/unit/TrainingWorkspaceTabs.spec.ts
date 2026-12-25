import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ElementPlus from 'element-plus'
import axios from 'axios'
import { defineComponent } from 'vue'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'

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

import TrainingWorkspacePage from '@/modules/talent/training/pages/TrainingWorkspacePage.vue'
import SessionOperationDrawer from '@/modules/talent/training/components/SessionOperationDrawer.vue'
import TrainingExamPanel from '@/modules/talent/training/components/TrainingExamPanel.vue'
import TrainingEnrollmentPanel from '@/modules/talent/training/components/TrainingEnrollmentPanel.vue'
import TrainingCheckinPanel from '@/modules/talent/training/components/TrainingCheckinPanel.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import { listEmployees as listTrainingEmployees, trainingActionErrorCopy } from '@/modules/talent/training/api'

function withUiPermission(operations = ['read','create','update','delete','publish'] as string[]): void {
  useSessionStore().uiBusinessPermissions = [{ permission_key: 'talent.training', page_code: 'training', operations }]
}

const OverlayStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue'],
  template: `<div v-if="modelValue" v-bind="$attrs" class="overlay-stub" role="dialog">
    <h2 v-if="title">{{ title }}</h2>
    <slot />
    <slot name="footer" />
  </div>`,
})

function page(items: unknown[], overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { items, page: 1, page_size: 20, total: items.length, ...overrides }
}

function programRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    program_id: 3,
    code: 'SAFE-2026',
    title: '合成安全培训',
    category: null,
    delivery_mode: 'ONLINE',
    capacity: 10,
    enrolled_count: 1,
    completed_count: 0,
    remaining_seats: 9,
    session_count: 1,
    training_cost_cents: 45600,
    status: 'ACTIVE',
    ...overrides,
  }
}

function sessionRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    session_id: 91,
    program_id: 3,
    plan_id: null,
    course_id: 5,
    starts_on: '2026-12-10',
    ends_on: '2026-12-10',
    starts_at: '2026-12-10T01:00:00Z',
    ends_at: '2026-12-10T09:00:00Z',
    capacity: 10,
    location: '合成培训室',
    status: 'SCHEDULED',
    ...overrides,
  }
}

function courseRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    course_id: 5, plan_id: 1, code: 'COURSE-1', title: '合成课程', instructor: '合成讲师',
    delivery_mode: 'ONSITE', duration_minutes: 90, cost_cents: 10000, currency: 'CNY',
    materials: null, status: 'ACTIVE', recorded_at: null, ...overrides,
  }
}

function checkinRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    checkin_id: 61, session_id: 91, employment_id: 101,
    checked_in_at: '2026-12-10T01:00:00Z', checked_out_at: null, study_minutes: 0,
    recorded_at: '2026-12-10T01:00:05Z', ...overrides,
  }
}

const ALL_CAPABILITIES = [
  'training.program.read',
  'training.program.manage',
  'training.plan.manage',
  'training.course.manage',
  'training.session.manage',
  'training.enrollment.manage',
  'training.completion.manage',
  'training.checkin.manage',
  'training.exam.manage',
  'training.feedback.manage',
  'training.record.read',
  'training.report.read',
  'people.employee.read',
]

function piniaWith(capabilities: string[]): ReturnType<typeof createPinia> {
  const pinia = createPinia()
  setActivePinia(pinia)
  const session = useSessionStore()
  session.capabilities = capabilities
  session.pageActions = {
    training: [
      'trainingCoursesStore',
      'trainingEnrollmentsComplete',
      'trainingEnrollmentsStore',
      'trainingExamsPublish',
      'trainingExamsStore',
      'trainingFeedbackStore',
      'trainingPlansStore',
      'trainingSessionCheckinsStore',
      'trainingSessionsStore',
    ],
  }
  session.status = 'authenticated'
  return pinia
}

async function mountAt(path: string, capabilities: string[] = ALL_CAPABILITIES): Promise<VueWrapper> {
  const pinia = piniaWith(capabilities)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/training', name: 'training', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  await router.isReady()

  withUiPermission()


  const wrapper = mount(TrainingWorkspacePage, {
    global: {
      components: { UiPermissionGate }, plugins: [pinia, router, ElementPlus],
      stubs: { ElDrawer: OverlayStub, ElDialog: OverlayStub },
    },
  })
  await flushPromises()
  return wrapper
}

function mockReads(): void {
  resource.get.mockImplementation((path: string, params: Record<string, unknown> = {}) => {
    if (path === '/v1/training/programs') return Promise.resolve(page([programRaw()]))
    if (path === '/v1/training/plans') {
      return Promise.resolve(page([{ plan_id: 1, code: 'PLAN-1', title: '合成年度计划', year: 2027, budget_cents: 1250000, currency: 'CNY', status: 'ACTIVE', recorded_at: null }]))
    }
    if (path === '/v1/training/sessions') return Promise.resolve(page([sessionRaw()]))
    if (path === '/v1/training/enrollments') {
      return Promise.resolve(page([{ enrollment_id: 21, session_id: 91, employment_id: 101, status: 'ENROLLED', attended: false, completion_result: null, score: null, completed_at: null }]))
    }
    if (path === '/v1/training/courses') {
      return Promise.resolve(page([{ course_id: 5, plan_id: null, code: 'COURSE-1', title: '合成课程', instructor: '合成讲师', delivery_mode: 'ONSITE', duration_minutes: 90, cost_cents: 10000, currency: 'CNY', materials: null, status: 'ACTIVE', recorded_at: null }]))
    }
    if (path === '/v1/training/exams') {
      return Promise.resolve(page([{ exam_id: 71, course_id: 5, session_id: 91, code: 'EXAM-1', title: '合成考试', version: 1, passing_score: 60, max_score: 100, status: 'DRAFT', published_at: null, recorded_at: null }]))
    }
    if (path.startsWith('/v1/training/sessions/') && path.endsWith('/checkins')) {
      return Promise.resolve(page([{ checkin_id: 61, session_id: 91, employment_id: 101, checked_in_at: '2026-12-10T01:00:00Z', checked_out_at: '2026-12-10T03:30:00Z', study_minutes: 150, recorded_at: null }]))
    }
    if (path === '/v1/training/feedback') {
      return Promise.resolve(page([{ training_feedback_id: 81, enrollment_id: 21, session_id: 91, employment_id: 101, rating: 5, comments: '合成反馈', questionnaire: null, status: 'RECORDED', recorded_at: null }]))
    }
    if (path === '/v1/training/records') {
      return Promise.resolve(page([{ enrollment_id: 21, employment_id: 101, session_id: 91, course_code: 'COURSE-1', course_title: '合成课程', session_starts_on: '2026-12-10', status: 'COMPLETED', attended: true, completion_result: 'PASS', score: 88, completed_at: null, checkin_count: 1, study_minutes: 150, feedback_count: 1, latest_exam_version: 2 }]))
    }
    if (path === '/v1/training/reports') {
      return Promise.resolve(page([{ plan_id: 1, code: 'PLAN-1', title: '合成年度计划', year: 2027, budget_cents: 1250000, training_cost_cents: 10000, currency: 'CNY', course_count: 1, session_count: 1, enrolled_count: 1, completed_count: 1, completion_rate_bps: 10000, exam_pass_count: 1, exam_pass_rate_bps: 10000, study_minutes_total: 150, feedback_count: 1, average_feedback_rating_bps: 10000 }]))
    }
    if (path === '/v1/employees') {
      return Promise.resolve(page([{ employment_id: 101, person_name: '合成员工', employee_no: 'EMP-101', status: 'ACTIVE' }]))
    }
    void params
    return Promise.resolve(page([]))
  })
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
  resource.post.mockResolvedValue({})
  resource.patch.mockResolvedValue({})
})

  it('hides training program creation when only the entry is granted', async () => {
    mockReads()
    const wrapper = await mountAt('/training')
    useSessionStore().uiBusinessPermissions = [{ permission_key: 'talent.training', page_code: 'training', operations: ['read'] }]
    await flushPromises()
    expect(wrapper.find('[data-testid="training-program-create"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows training program creation only with the exact create operation', async () => {
    mockReads()
    const wrapper = await mountAt('/training')
    useSessionStore().uiBusinessPermissions = [{ permission_key: 'talent.training', page_code: 'training', operations: ['read', 'create'] }]
    await flushPromises()
    expect(wrapper.find('[data-testid="training-program-create"]').exists()).toBe(true)
    wrapper.unmount()
  })

describe('training nine-tab workspace', () => {
  it('loads training plans once on normal entry to the default plans tab', async () => {
    mockReads()
    const wrapper = await mountAt('/training')
    await flushPromises()

    expect(resource.get.mock.calls.filter(([path]) => path === '/v1/training/plans')).toHaveLength(1)
    expect(wrapper.find('[data-testid="training-plans-panel"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('renders one workspace with every required training tab and the sessions query read', async () => {
    mockReads()

    const wrapper = await mountAt('/training?tab=sessions')

    const tabs = wrapper.find('[data-testid="training-workspace-tabs"]').text()
    for (const label of ['计划', '课程', '场次', '报名', '签到', '考试', '反馈', '档案', '报表']) {
      expect(tabs).toContain(label)
    }
    expect(resource.get).toHaveBeenCalledWith('/v1/training/programs', expect.objectContaining({ as_of: expect.any(String) }))
    expect(resource.get).toHaveBeenCalledWith('/v1/training/sessions', expect.objectContaining({ program_id: 3, as_of: expect.any(String) }))
    expect(wrapper.text()).toContain('合成培训室')
  })

  it('reloads sessions and enrollments for the chosen session business date', async () => {
    mockReads()

    const wrapper = await mountAt('/training?tab=enrollments&session=91')
    await flushPromises()

    const callsTo = (path: string) => resource.get.mock.calls.filter(([called]) => called === path)
    expect(callsTo('/v1/training/sessions').at(-1)?.[1]).toMatchObject({ program_id: 3, as_of: expect.any(String) })
    expect(callsTo('/v1/training/enrollments').at(-1)?.[1]).toMatchObject({ session_id: 91, as_of: expect.any(String) })

    const workspacePicker = wrapper.findAllComponents(BusinessDatePicker).find((item) => item.element.closest('.training-workspace__as-of') !== null)
    expect(workspacePicker).toBeTruthy()
    workspacePicker!.findComponent({ name: 'ElDatePicker' }).vm.$emit('update:modelValue', '2028-06-05')
    await flushPromises()
    await flushPromises()

    expect(callsTo('/v1/training/sessions').at(-1)?.[1]).toMatchObject({ program_id: 3, as_of: '2028-06-05' })
    expect(callsTo('/v1/training/enrollments').at(-1)?.[1]).toMatchObject({ session_id: 91, as_of: '2028-06-05' })
    expect(wrapper.findComponent({ name: 'TrainingEnrollmentPanel' }).props('asOf')).toBe('2028-06-05')
    wrapper.unmount()
  })

  it('opens the session operation drawer from program/session query parameters without a new route', async () => {
    mockReads()

    const wrapper = await mountAt('/training?program=3&session=91')
    await flushPromises()

    expect(wrapper.find('[data-testid="training-session-drawer"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="training-session-tabs"]').text()).toContain('报名')
    expect(resource.get).toHaveBeenCalledWith('/v1/training/sessions/91/checkins', expect.objectContaining({ as_of: expect.any(String) }))
  })

  it('shows unconfigured before a session is selected and never renders an empty enrollment table', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/training/programs') return Promise.resolve(page([]))
      return Promise.resolve(page([]))
    })

    const wrapper = await mountAt('/training?tab=enrollments')
    await flushPromises()

    expect(wrapper.text()).toContain('请选择培训场次')
    expect(wrapper.find('[data-testid="training-enrollment-table"]').exists()).toBe(false)
  })

  it('keeps forbidden honest and issues no training reads', async () => {
    const wrapper = await mountAt('/training', ['people.employee.read'])

    expect(wrapper.find('[data-testid="training-forbidden"]').text()).toContain('training.program.read')
    expect(resource.get).not.toHaveBeenCalled()
  })
})

describe('training employee directory boundary', () => {
  async function mountEnrollmentPanel(): Promise<VueWrapper> {
    const pinia = piniaWith(ALL_CAPABILITIES)
    withUiPermission()
    const wrapper = mount(TrainingEnrollmentPanel, {
      props: { sessionId: 91, selectedProgramId: 3 },
      global: { components: { UiPermissionGate }, plugins: [pinia, ElementPlus], stubs: { ElDialog: OverlayStub } },
    })
    await flushPromises()
    return wrapper
  }

  it('serializes the training name directory query with numeric include_archived=0', async () => {
    resource.get.mockResolvedValue(page([]))

    await listTrainingEmployees()

    const [path, params] = resource.get.mock.calls[0] as [string, Record<string, unknown>]
    const query = new URL(axios.getUri({ url: path, params }), 'http://synthetic.test').searchParams
    expect(query.get('include_archived')).toBe('0')
    expect(query.get('page_size')).toBe('100')
    expect(resource.get).toHaveBeenCalledWith('/v1/employees', {
      as_of: expect.any(String), page: 1, page_size: 100, include_archived: 0,
    })
  })

  it('opens enrollment with no employee selected and requires an explicit picker subject', async () => {
    mockReads()
    const wrapper = await mountEnrollmentPanel()
    try {
      await wrapper.get('[data-testid="training-enroll-open"]').trigger('click')
      const picker = wrapper.getComponent(EmployeePicker)
      expect(picker.props('modelValue')).toBeNull()
      expect(picker.props('purpose')).toBe('write')

      await wrapper.get('[data-testid="training-enroll-submit"]').trigger('click')
      await flushPromises()
      expect(resource.post).not.toHaveBeenCalled()
      expect(wrapper.get('[data-testid="training-enroll-error"]').text()).toBe('请选择员工。')

      resource.post
        .mockRejectedValueOnce(new ApiError('NETWORK_ERROR', '连接失败'))
        .mockResolvedValue({
          enrollment_id: 22, session_id: 91, employment_id: 202, status: 'ENROLLED',
          attended: false, completion_result: null, score: null, completed_at: null,
        })
      picker.vm.$emit('update:modelValue', 202)
      await flushPromises()
      await wrapper.get('[data-testid="training-enroll-submit"]').trigger('click')
      await flushPromises()
      expect(wrapper.getComponent(EmployeePicker).props('modelValue')).toBe(202)
      expect(wrapper.get('[data-testid="training-enroll-error"]').text()).toContain('连接失败')
      const firstAttempt = resource.post.mock.calls[0] as [string, Record<string, unknown>, { idempotencyKey: string }]
      await wrapper.get('[data-testid="training-enroll-submit"]').trigger('click')
      await flushPromises()
      expect(resource.post).toHaveBeenCalledTimes(2)
      const secondAttempt = resource.post.mock.calls[1] as [string, Record<string, unknown>, { idempotencyKey: string }]
      expect(firstAttempt[0]).toBe('/v1/training/enrollments')
      expect(firstAttempt[1]).toEqual({ session_id: 91, employment_id: 202 })
      expect(secondAttempt[1]).toEqual(firstAttempt[1])
      expect(secondAttempt[2].idempotencyKey).toBe(firstAttempt[2].idempotencyKey)
      expect(firstAttempt[2].idempotencyKey).toMatch(/^training-enroll-/)
      expect(wrapper.get('[data-testid="training-enrollment-feedback"]').text()).toContain('报名成功')

      await wrapper.get('[data-testid="training-enroll-open"]').trigger('click')
      expect(wrapper.getComponent(EmployeePicker).props('modelValue')).toBeNull()
    } finally {
      wrapper.unmount()
    }
  })

  it('keeps directory 422 local to the enrollment panel and retries name enrichment', async () => {
    mockReads()
    const reads = resource.get.getMockImplementation()!
    let directoryFailed = false
    resource.get.mockImplementation((path: string, params: Record<string, unknown> = {}) => {
      if (path === '/v1/employees' && !directoryFailed) {
        directoryFailed = true
        return Promise.reject(new ApiError('VALIDATION_FAILED', 'The include archived field must be true or false.', {
          status: 422, fieldErrors: { include_archived: ['The include archived field must be true or false.'] },
        }))
      }
      return reads(path, params)
    })
    const wrapper = await mountEnrollmentPanel()
    try {
      expect(wrapper.get('[data-testid="training-enrollment-table"]').text()).toContain('员工 #101')
      const warning = wrapper.get('.training-panel__warning')
      expect(warning.text()).toContain('员工目录暂不可读')
      expect(warning.text()).not.toContain('include_archived')
      expect(warning.text()).not.toContain('true or false')
      expect(wrapper.findComponent({ name: 'ErrorState' }).exists()).toBe(false)
      const retry = wrapper.find('[data-testid="training-employee-directory-retry"]')
      expect(retry.exists()).toBe(true)
      await retry.trigger('click')
      await flushPromises()
      expect(wrapper.find('.training-panel__warning').exists()).toBe(false)
      expect(wrapper.get('[data-testid="training-enrollment-table"]').text()).toContain('合成员工')
      expect(resource.get.mock.calls.filter(([path]) => path === '/v1/employees')).toHaveLength(2)
    } finally {
      wrapper.unmount()
    }
  })
})

describe('session operation center', () => {
  it('cancels an enrollment through the real command and exposes the success evidence', async () => {
    mockReads()
    resource.post.mockResolvedValue({
      enrollment_id: 21,
      session_id: 91,
      employment_id: 101,
      status: 'CANCELLED',
      attended: false,
      completion_result: null,
      score: null,
      completed_at: null,
    })

    const wrapper = await mountAt('/training?program=3&session=91')
    await flushPromises()

    await wrapper.find('[data-testid="training-cancel-enrollment"] button').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="training-cancel-submit"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/training/enrollments/21/cancel',
      { reason: null },
      expect.objectContaining({ idempotencyKey: expect.stringMatching(/^training-cancel-enrollment-/) }),
    )
    expect(wrapper.find('[data-testid="training-enrollment-cancelled"]').text()).toContain('名额已释放')
  })

  it('maps a non-cancellable state to Chinese without inventing a local status change', async () => {
    mockReads()
    resource.post.mockRejectedValue(
      new ApiError('CONFLICT', 'Only an active training enrollment can be cancelled.', {
        status: 409,
        details: { reason: 'TRAINING_ENROLLMENT_NOT_CANCELLABLE', status: 'COMPLETED' },
      }),
    )

    const wrapper = await mountAt('/training?program=3&session=91')
    await flushPromises()

    await wrapper.find('[data-testid="training-cancel-enrollment"] button').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="training-cancel-submit"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="training-cancel-error"]').text()).toContain('仅处于')
    expect(wrapper.find('[data-testid="training-enrollment-cancelled"]').exists()).toBe(false)
  })

  it('creates a session-scoped exam only when a real session is selected', async () => {
    mockReads()
    resource.post.mockResolvedValue({
      exam_id: 72,
      course_id: 5,
      session_id: 91,
      code: 'EXAM-NEW',
      title: '合成场次考试',
      version: 1,
      passing_score: 60,
      max_score: 100,
      status: 'DRAFT',
      published_at: null,
      recorded_at: null,
    })

    const wrapper = await mountAt('/training?program=3&session=91')
    await flushPromises()

    await wrapper.findAll('[data-testid="training-session-tabs"] .el-tabs__item')[2]?.trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="training-exam-create"]').trigger('click')
    await wrapper.find('[data-testid="training-exam-code"]').setValue('EXAM-NEW')
    await wrapper.find('[data-testid="training-exam-title"]').setValue('合成场次考试')
    await wrapper.find('[data-testid="training-exam-submit"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/training/exams',
      expect.objectContaining({ session_id: 91, course_id: 5, code: 'EXAM-NEW' }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })
})

  it('submits an exam attempt with enrollment and score and shows the source result', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/training/enrollments') {
        return Promise.resolve(page([{
          enrollment_id: 21,
          session_id: 91,
          employment_id: 101,
          status: 'ATTENDED',
          attended: true,
          completion_result: null,
          score: null,
          completed_at: null,
        }]))
      }
      return Promise.resolve(page([{
        exam_id: 71,
        course_id: 5,
        session_id: 91,
        code: 'EXAM-1',
        title: '合成考试',
        version: 1,
        passing_score: 60,
        max_score: 100,
        status: 'PUBLISHED',
        published_at: '2026-01-01T00:00:00Z',
        recorded_at: null,
      }]))
    })
    resource.post.mockResolvedValue({
      attempt_id: 301,
      exam_id: 71,
      enrollment_id: 21,
      employment_id: 101,
      attempt_no: 1,
      score: 80,
      passed: true,
      source_hash: 'd'.repeat(64),
      submitted_at: '2026-01-01T00:00:00Z',
    })

    const pinia = piniaWith(['training.exam.manage'])
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/training', component: { template: '<div />' } }],
    })
    await router.push('/training')
    await router.isReady()
    const wrapper = mount(TrainingExamPanel, {
      props: { sessionId: 91, courseId: 5 },
      global: { components: { UiPermissionGate }, plugins: [pinia, router, ElementPlus], stubs: { ElDialog: OverlayStub } },
    })
    await flushPromises()

    await wrapper.get('[data-testid="training-exam-attempt-71"]').trigger('click')
    await flushPromises()
    const attemptEnrollment = wrapper.get('[data-testid="training-attempt-enrollment"]')
    // Enrollment is an object picker backed by the real session enrollment list,
    // never a free-text foreign-key field.
    expect(attemptEnrollment.find('input').exists()).toBe(true)
    attemptEnrollment.findComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', 21)
    await flushPromises()
    await wrapper.get('[data-testid="training-attempt-score"]').setValue('80')
    await wrapper.get('[data-testid="training-attempt-submit"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/training/exams/71/attempts',
      expect.objectContaining({ enrollment_id: 21, score: 80 }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.get('[data-testid="training-attempt-result"]').text()).toContain('尝试 #1')
    expect(wrapper.get('[data-testid="training-attempt-result"]').text()).toContain('通过')
  })

describe('SessionOperationDrawer contract seam', () => {
  it('renders a forbidden placeholder instead of issuing hidden panel reads', async () => {
    const pinia = piniaWith(['training.program.read'])
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/training', component: { template: '<div />' } }],
    })
    await router.push('/training')
    await router.isReady()

    const wrapper = mount(SessionOperationDrawer, {
      props: { open: true, programId: 3, sessionId: 91, sessionRow: null },
      global: { components: { UiPermissionGate }, plugins: [pinia, router, ElementPlus], stubs: { ElDrawer: OverlayStub } },
    })
    await flushPromises()

    expect(wrapper.text()).toContain('缺少 training.enrollment.manage')
    expect(resource.get).not.toHaveBeenCalled()
  })
})

describe('training session local-time contract', () => {
  it('submits a company-zone RFC3339 instant instead of the raw HH:mm wall clock', async () => {
    mockReads()
    const wrapper = await mountAt('/training?tab=sessions')
    useSessionStore().$patch({ principal: { userId: 1, tenantTimezone: 'Asia/Shanghai' } as never })
    await flushPromises()

    await wrapper.get('[data-testid="training-session-create"]').trigger('click')
    await flushPromises()

    // Scope to the open dialog: the workspace shell also renders date pickers.
    const panel = wrapper.getComponent({ name: 'TrainingSessionsPanel' })
    const datePickers = panel.findAllComponents({ name: 'BusinessDatePicker' })
    expect(datePickers).toHaveLength(2)
    datePickers[0]!.vm.$emit('update:modelValue', '2026-12-10')
    datePickers[1]!.vm.$emit('update:modelValue', '2026-12-10')

    // Element Plus time pickers emit a bare "HH:mm" wall clock. The panel must
    // convert it through the company timezone before calling the API.
    const timePickers = panel.findAllComponents({ name: 'ElTimePicker' })
    expect(timePickers).toHaveLength(2)
    timePickers[0]!.vm.$emit('update:modelValue', '09:00')
    timePickers[1]!.vm.$emit('update:modelValue', '11:00')
    await flushPromises()

    resource.post.mockResolvedValueOnce(sessionRaw({ starts_at: '2026-12-10T01:00:00Z', ends_at: '2026-12-10T03:00:00Z' }))
    await wrapper.get('[data-testid="training-session-submit"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/training/sessions',
      expect.objectContaining({
        starts_on: '2026-12-10',
        ends_on: '2026-12-10',
        starts_at: '2026-12-10T01:00:00.000Z',
        ends_at: '2026-12-10T03:00:00.000Z',
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    const payload = resource.post.mock.calls[0]?.[1] as Record<string, unknown>
    expect(payload.starts_at).not.toBe('09:00')
    expect(payload.ends_at).not.toBe('11:00')
    wrapper.unmount()
  })
})

describe('Q05 training plan association', () => {
  async function fillSessionTimes(wrapper: VueWrapper): Promise<void> {
    const panel = wrapper.getComponent({ name: 'TrainingSessionsPanel' })
    for (const picker of panel.findAllComponents({ name: 'BusinessDatePicker' })) {
      picker.vm.$emit('update:modelValue', '2026-12-10')
    }
    const times = panel.findAllComponents({ name: 'ElTimePicker' })
    times[0]!.vm.$emit('update:modelValue', '09:00')
    times[1]!.vm.$emit('update:modelValue', '11:00')
    await flushPromises()
  }

  function mockSessionPlan(planId: number): void {
    mockReads()
    const reads = resource.get.getMockImplementation()!
    resource.get.mockImplementation((path: string, params: Record<string, unknown> = {}) =>
      path === '/v1/training/sessions'
        ? Promise.resolve(page([sessionRaw({ plan_id: planId })]))
        : reads(path, params),
    )
  }

  it('creates a session with a selected parent plan without an extra plan request', async () => {
    mockReads()
    const wrapper = await mountAt('/training?tab=sessions')
    try {
      useSessionStore().$patch({ principal: { userId: 1, tenantTimezone: 'Asia/Shanghai' } as never })
      await wrapper.get('[data-testid="training-session-create"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-testid="training-session-plan"]').exists()).toBe(true)
      const picker = wrapper.get('[data-testid="training-session-plan"]').findComponent({ name: 'ElSelect' })
      expect(picker.props('filterable')).toBe(true)
      expect(picker.findAllComponents({ name: 'ElOption' }).map((option) => option.props('label'))).toContain('PLAN-1 · 合成年度计划')
      picker.vm.$emit('update:modelValue', '1')
      await fillSessionTimes(wrapper)
      resource.post.mockResolvedValueOnce(sessionRaw({ plan_id: 1, ends_at: '2026-12-10T03:00:00Z' }))
      await wrapper.get('[data-testid="training-session-submit"]').trigger('click')
      await flushPromises()
      expect(resource.post).toHaveBeenCalledWith('/v1/training/sessions', expect.objectContaining({
        program_id: 3, plan_id: 1, starts_at: '2026-12-10T01:00:00.000Z', ends_at: '2026-12-10T03:00:00.000Z',
      }), expect.objectContaining({ idempotencyKey: expect.stringMatching(/^training-session-/) }))
      expect(resource.get.mock.calls.filter(([path]) => path === '/v1/training/plans')).toHaveLength(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('edits and explicitly clears a session plan using the same existing PATCH', async () => {
    mockSessionPlan(1)
    const wrapper = await mountAt('/training?tab=sessions')
    try {
      await wrapper.get('[data-testid="training-session-edit-91"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-testid="training-session-plan"]').exists()).toBe(true)
      const picker = wrapper.get('[data-testid="training-session-plan"]').findComponent({ name: 'ElSelect' })
      expect(picker.props('modelValue')).toBe('1')
      picker.vm.$emit('update:modelValue', '')
      await flushPromises()
      resource.patch.mockResolvedValueOnce(sessionRaw({ plan_id: null }))
      await wrapper.get('[data-testid="training-session-submit"]').trigger('click')
      await flushPromises()
      expect(resource.patch).toHaveBeenCalledWith('/v1/training/sessions/91', expect.objectContaining({ plan_id: null }), expect.any(Object))
      expect(resource.get.mock.calls.filter(([path]) => path === '/v1/training/plans')).toHaveLength(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('normalizes the compact plan picker clear event to an explicit null PATCH', async () => {
    mockSessionPlan(1)
    const wrapper = await mountAt('/training?tab=sessions')
    try {
      await wrapper.get('[data-testid="training-session-edit-91"]').trigger('click')
      await flushPromises()
      const picker = wrapper.get('[data-testid="training-session-plan"]').findComponent({ name: 'ElSelect' })
      picker.vm.$emit('update:modelValue', undefined)
      await flushPromises()
      resource.patch.mockResolvedValueOnce(sessionRaw({ plan_id: null }))
      await wrapper.get('[data-testid="training-session-submit"]').trigger('click')
      await flushPromises()
      expect(resource.patch.mock.calls[0]?.[1]).toHaveProperty('plan_id', null)
    } finally {
      wrapper.unmount()
    }
  })

  it('preserves an existing session plan without fetching or sending a plan when its server capability is absent', async () => {
    mockSessionPlan(1)
    const wrapper = await mountAt('/training?tab=sessions', ['training.program.read', 'training.session.manage'])
    try {
      await wrapper.get('[data-testid="training-session-edit-91"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-testid="training-session-plan"]').exists()).toBe(false)
      resource.patch.mockResolvedValueOnce(sessionRaw({ plan_id: 1, location: '合成新地点' }))
      await wrapper.get('[data-testid="training-session-location"]').setValue('合成新地点')
      await wrapper.get('[data-testid="training-session-submit"]').trigger('click')
      await flushPromises()
      const payload = resource.patch.mock.calls[0]?.[1] as Record<string, unknown>
      expect(payload).not.toHaveProperty('plan_id')
      expect(resource.get.mock.calls.filter(([path]) => path === '/v1/training/plans')).toHaveLength(0)
      expect(useSessionStore().capabilities).not.toContain('training.plan.manage')
    } finally {
      wrapper.unmount()
    }
  })

  it('associates a new course with an authorized parent plan', async () => {
    mockReads()
    const wrapper = await mountAt('/training?tab=courses')
    try {
      await wrapper.get('[data-testid="training-course-create"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-testid="training-course-plan"]').exists()).toBe(true)
      wrapper.get('[data-testid="training-course-plan"]').findComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', 1)
      await wrapper.get('[data-testid="training-course-code"]').setValue('COURSE-NEW')
      await wrapper.get('[data-testid="training-course-title"]').setValue('合成新课程')
      resource.post.mockResolvedValueOnce(courseRaw({ code: 'COURSE-NEW', title: '合成新课程' }))
      await wrapper.get('[data-testid="training-course-submit"]').trigger('click')
      await flushPromises()
      expect(resource.post).toHaveBeenCalledWith('/v1/training/courses', expect.objectContaining({ plan_id: 1, code: 'COURSE-NEW' }), expect.any(Object))
      expect(resource.get.mock.calls.filter(([path]) => path === '/v1/training/plans')).toHaveLength(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('keeps course plan selection unavailable and performs no plan fetch without server plan manage', async () => {
    mockReads()
    const wrapper = await mountAt('/training?tab=courses', ['training.program.read', 'training.course.manage'])
    try {
      await wrapper.get('[data-testid="training-course-create"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-testid="training-course-plan"]').exists()).toBe(false)
      await wrapper.get('[data-testid="training-course-code"]').setValue('COURSE-NEW')
      await wrapper.get('[data-testid="training-course-title"]').setValue('合成新课程')
      resource.post.mockResolvedValueOnce(courseRaw({ plan_id: null }))
      await wrapper.get('[data-testid="training-course-submit"]').trigger('click')
      await flushPromises()
      expect(resource.post.mock.calls[0]?.[1]).not.toHaveProperty('plan_id')
      expect(resource.get.mock.calls.filter(([path]) => path === '/v1/training/plans')).toHaveLength(0)
    } finally {
      wrapper.unmount()
    }
  })

  it('shows immutable course facts as readonly and PATCHes only mutable fields', async () => {
    mockReads()
    const reads = resource.get.getMockImplementation()!
    resource.get.mockImplementation((path: string, params: Record<string, unknown> = {}) =>
      path === '/v1/training/courses' ? Promise.resolve(page([courseRaw()])) : reads(path, params),
    )
    const wrapper = await mountAt('/training?tab=courses')
    try {
      await wrapper.get('[data-testid="training-course-edit-5"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-testid="training-course-code"]').exists()).toBe(true)
      for (const field of ['code', 'delivery-mode', 'cost', 'currency']) {
        expect(wrapper.get(`input[data-testid="training-course-${field}"]`).attributes()).toHaveProperty('readonly')
      }
      expect(wrapper.get('[data-testid="training-course-plan-readonly"]').text()).toContain('PLAN-1')
      expect(wrapper.find('[data-testid="training-course-plan"]').exists()).toBe(false)
      await wrapper.get('[data-testid="training-course-title"]').setValue('合成修订课程')
      resource.patch.mockResolvedValueOnce(courseRaw({ title: '合成修订课程' }))
      await wrapper.get('[data-testid="training-course-submit"]').trigger('click')
      await flushPromises()
      expect(resource.patch).toHaveBeenCalledWith('/v1/training/courses/5', {
        title: '合成修订课程', instructor: '合成讲师', duration_minutes: 90, materials: null,
      }, expect.any(Object))
      const payload = resource.patch.mock.calls[0]?.[1] as Record<string, unknown>
      for (const key of ['code', 'plan_id', 'delivery_mode', 'cost_cents', 'currency']) expect(payload).not.toHaveProperty(key)
    } finally {
      wrapper.unmount()
    }
  })
})

describe('Q05 explicit checkout on an existing checkin', () => {
  async function mountCheckins(capabilities = ['training.checkin.manage']): Promise<VueWrapper> {
    const pinia = piniaWith(capabilities)
    withUiPermission()
    useSessionStore().$patch({ principal: { userId: 1, tenantTimezone: 'Asia/Shanghai' } as never })
    const wrapper = mount(TrainingCheckinPanel, {
      props: { sessionId: 91 },
      global: { plugins: [pinia, ElementPlus], stubs: { ElDialog: OverlayStub } },
    })
    await flushPromises()
    return wrapper
  }

  function mockPendingCheckin(): void {
    mockReads()
    const reads = resource.get.getMockImplementation()!
    resource.get.mockImplementation((path: string, params: Record<string, unknown> = {}) => {
      if (path === '/v1/training/sessions/91/checkins') return Promise.resolve(page([
        checkinRaw(), checkinRaw({ checkin_id: 62, employment_id: 202, checked_out_at: '2026-12-10T02:00:00Z', study_minutes: 60 }),
      ]))
      if (path === '/v1/training/enrollments') return Promise.reject(new ApiError('FORBIDDEN', 'Synthetic enrollment read denied.'))
      return reads(path, params)
    })
  }

  async function openCheckout(wrapper: VueWrapper, value = '2026-12-10T11:30:00'): Promise<void> {
    expect(wrapper.find('[data-testid="training-checkout-61"]').exists()).toBe(true)
    await wrapper.get('[data-testid="training-checkout-61"]').trigger('click')
    await flushPromises()
    const pickers = wrapper.findAllComponents({ name: 'ElDatePicker' })
    expect(pickers).toHaveLength(1)
    pickers[0]!.vm.$emit('update:modelValue', value)
    await flushPromises()
  }

  it('fills only a null checkout through the existing POST and displays the returned study minutes without directory reads', async () => {
    mockPendingCheckin()
    resource.post.mockResolvedValueOnce(checkinRaw({ checked_out_at: '2026-12-10T03:30:00Z', study_minutes: 150 }))
    const wrapper = await mountCheckins()
    try {
      expect(wrapper.find('[data-testid="training-checkout-62"]').exists()).toBe(false)
      await openCheckout(wrapper)
      expect(wrapper.get('[data-testid="training-checkin-dialog"]').text()).toContain('补登记签退')
      expect(wrapper.findComponent(EmployeePicker).exists()).toBe(false)
      expect(wrapper.find('[data-testid="training-checkin-in"]').exists()).toBe(false)
      await wrapper.get('[data-testid="training-checkin-submit"]').trigger('click')
      await flushPromises()
      expect(resource.post).toHaveBeenCalledWith('/v1/training/sessions/91/checkins', {
        employment_id: 101, checked_out_at: '2026-12-10T03:30:00.000Z',
      }, expect.objectContaining({ idempotencyKey: expect.stringMatching(/^training-checkin-/) }))
      expect(resource.patch).not.toHaveBeenCalled()
      expect(wrapper.get('[data-testid="training-checkin-row-61"]').text()).toContain('150 分钟')
      expect(wrapper.get('[role="status"]').text()).toContain('签退已记录')
      expect(wrapper.find('[data-testid="training-checkout-61"]').exists()).toBe(false)
      expect(resource.get.mock.calls.filter(([path]) => String(path).startsWith('/v1/employees'))).toHaveLength(0)
    } finally {
      wrapper.unmount()
    }
  })

  it('compares converted checkout against the ORIGINAL UTC checkin and blocks reverse time without a POST', async () => {
    mockPendingCheckin()
    const wrapper = await mountCheckins()
    try {
      await openCheckout(wrapper, '2026-12-10T08:59:59')
      await wrapper.get('[data-testid="training-checkin-submit"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="training-checkin-error"]').text()).toContain('签退时间不得早于原签到时间')
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('requires an explicit checkout instant rather than treating an empty replay as success', async () => {
    mockPendingCheckin()
    const wrapper = await mountCheckins()
    try {
      await openCheckout(wrapper, '')
      await wrapper.get('[data-testid="training-checkin-submit"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="training-checkin-error"]').text()).toContain('请填写签退时间')
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it.each([
    ['VALIDATION_FAILED', 422, 'TRAINING_CHECKOUT_TIME_INVALID', '签退时间不得早于原签到时间'],
    ['CONFLICT', 409, 'TRAINING_CHECKOUT_CONFLICT', '已记录不同的签退时间'],
  ] as const)('keeps %s checkout feedback in Chinese and preserves the draft and row', async (code, status, reason, copy) => {
    mockPendingCheckin()
    resource.post.mockRejectedValueOnce(new ApiError(code, 'Synthetic server provider message.', {
      status, details: { reason }, fieldErrors: { checked_out_at: ['Synthetic provider field error.'] },
    }))
    const wrapper = await mountCheckins()
    try {
      await openCheckout(wrapper)
      await wrapper.get('[data-testid="training-checkin-submit"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="training-checkin-error"]').text()).toContain(copy)
      expect(wrapper.get('[data-testid="training-checkin-error"]').text()).not.toContain('Synthetic')
      expect(wrapper.findAllComponents({ name: 'ElDatePicker' })[0]!.props('modelValue')).toBe('2026-12-10T11:30:00')
      expect(wrapper.get('[data-testid="training-checkin-row-61"]').text()).toContain('未签退')
      expect(wrapper.find('.training-panel__success').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('retries the same checkout value after a network failure without sending the original checkin', async () => {
    mockPendingCheckin()
    resource.post.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', '合成连接失败'))
      .mockResolvedValueOnce(checkinRaw({ checked_out_at: '2026-12-10T03:30:00Z', study_minutes: 150 }))
    const wrapper = await mountCheckins()
    try {
      await openCheckout(wrapper)
      await wrapper.get('[data-testid="training-checkin-submit"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="training-checkin-error"]').text()).toContain('合成连接失败')
      await wrapper.get('[data-testid="training-checkin-submit"]').trigger('click')
      await flushPromises()
      expect(resource.post).toHaveBeenCalledTimes(2)
      expect(resource.post.mock.calls[0]?.[1]).toEqual(resource.post.mock.calls[1]?.[1])
      expect(resource.post.mock.calls[1]?.[1]).not.toHaveProperty('checked_in_at')
      expect(wrapper.get('[data-testid="training-checkin-row-61"]').text()).toContain('150 分钟')
    } finally {
      wrapper.unmount()
    }
  })

  it('issues no checkin reads or writes and offers no checkout without its server capability', async () => {
    mockPendingCheckin()
    const wrapper = await mountCheckins(['people.employee.read'])
    try {
      expect(wrapper.get('[data-testid="training-checkins-forbidden"]').text()).toContain('training.checkin.manage')
      expect(wrapper.find('[data-testid="training-checkout-61"]').exists()).toBe(false)
      expect(resource.get).not.toHaveBeenCalled()
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('keeps ledger reads independent but hides checkout and makes no POST without the existing action', async () => {
    mockPendingCheckin()
    const wrapper = await mountCheckins()
    try {
      useSessionStore().pageActions = { training: [] }
      await flushPromises()
      expect(wrapper.get('[data-testid="training-checkin-row-61"]').text()).toContain('未签退')
      expect(wrapper.find('[data-testid="training-checkout-61"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="training-checkin-create"]').exists()).toBe(false)
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it.each(['capability', 'action', 'ui-operation'])('reauthorizes an open checkin form before submit after %s revocation', async (authority) => {
    mockReads()
    const reads = resource.get.getMockImplementation()!
    resource.get.mockImplementation((path: string, params: Record<string, unknown> = {}) =>
      path === '/v1/training/sessions/91/checkins' ? Promise.resolve(page([])) : reads(path, params),
    )
    const wrapper = await mountCheckins(ALL_CAPABILITIES)
    try {
      await wrapper.get('[data-testid="training-checkin-create"]').trigger('click')
      await flushPromises()
      wrapper.getComponent(EmployeePicker).vm.$emit('update:modelValue', 101)
      const pickers = wrapper.findAllComponents({ name: 'ElDatePicker' })
      pickers[0]!.vm.$emit('update:modelValue', '2026-12-10T09:00:00')
      await flushPromises()
      if (authority === 'capability') useSessionStore().capabilities = ['people.employee.read']
      if (authority === 'action') useSessionStore().pageActions = { training: [] }
      if (authority === 'ui-operation') withUiPermission(['read'])
      await flushPromises()
      wrapper.getComponent(BusinessForm).vm.$emit('submit')
      await flushPromises()
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('does not resend original checkin data from the create form for an already checked-in employee', async () => {
    mockReads()
    const wrapper = await mountCheckins(ALL_CAPABILITIES)
    try {
      await wrapper.get('[data-testid="training-checkin-create"]').trigger('click')
      await flushPromises()
      const pickers = wrapper.findAllComponents({ name: 'ElDatePicker' })
      pickers[0]!.vm.$emit('update:modelValue', '2026-12-10T10:00:00')
      pickers[1]!.vm.$emit('update:modelValue', '2026-12-10T11:30:00')
      await flushPromises()
      await wrapper.get('[data-testid="training-checkin-submit"]').trigger('click')
      await flushPromises()
      expect(resource.post).not.toHaveBeenCalled()
      expect(wrapper.get('[data-testid="training-checkin-error"]').text()).toContain('已签到')
    } finally {
      wrapper.unmount()
    }
  })

  it('closes a stale checkout when the selected session changes instead of posting its old employee to a new session', async () => {
    mockPendingCheckin()
    const wrapper = await mountCheckins()
    try {
      await openCheckout(wrapper)
      await wrapper.setProps({ sessionId: 92 })
      await flushPromises()
      expect(wrapper.find('[data-testid="training-checkin-dialog"]').exists()).toBe(false)
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it.each([
    ['success', 'resolved'] as const,
    ['error', 'rejected'] as const,
  ])('ignores an in-flight checkout %s after switching to another session', async (_outcome, resolution) => {
    mockPendingCheckin()
    const reads = resource.get.getMockImplementation()!
    resource.get.mockImplementation((path: string, params: Record<string, unknown> = {}) => {
      if (path === '/v1/training/sessions/92/checkins') {
        return Promise.resolve(page([
          checkinRaw({ checkin_id: 92, session_id: 92, employment_id: 202, checked_out_at: '2026-12-10T02:00:00Z', study_minutes: 60 }),
        ]))
      }
      if (path === '/v1/training/enrollments' && params.session_id === 92) {
        return Promise.resolve(page([{ enrollment_id: 92, session_id: 92, employment_id: 202, status: 'ENROLLED', attended: false, completion_result: null, score: null, completed_at: null }]))
      }
      return reads(path, params)
    })

    let resolvePost!: (value: unknown) => void
    let rejectPost!: (reason: unknown) => void
    resource.post.mockReturnValueOnce(new Promise<unknown>((resolve, reject) => {
      resolvePost = resolve
      rejectPost = reject
    }))

    const wrapper = await mountCheckins()
    try {
      await openCheckout(wrapper)
      await wrapper.get('[data-testid="training-checkin-submit"]').trigger('click')
      await flushPromises()
      expect(resource.post).toHaveBeenCalledTimes(1)
      expect(resource.post.mock.calls[0]?.[0]).toBe('/v1/training/sessions/91/checkins')

      await wrapper.setProps({ sessionId: 92 })
      await flushPromises()
      await wrapper.get('[data-testid="training-checkin-create"]').trigger('click')
      expect(wrapper.get('[data-testid="training-checkin-dialog"] h2').text()).toBe('登记签到')

      if (resolution === 'resolved') {
        resolvePost(checkinRaw({ checked_out_at: '2026-12-10T03:30:00Z', study_minutes: 150 }))
      } else {
        rejectPost(new ApiError('NETWORK_ERROR', 'Synthetic connection failure.'))
      }
      await flushPromises()

      expect(resource.post).toHaveBeenCalledTimes(1)
      expect(wrapper.get('[data-testid="training-checkin-row-92"]').text()).toContain('60 分钟')
      expect(wrapper.find('[data-testid="training-checkin-row-61"]').exists()).toBe(false)
      expect(wrapper.find('[role="status"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="training-checkin-dialog"] h2').text()).toBe('登记签到')
      expect(wrapper.find('[data-testid="training-checkin-error"]').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it.each(['success', 'error'] as const)('ignores an obsolete checkin ledger %s after the next session has loaded', async (outcome) => {
    mockPendingCheckin()
    const reads = resource.get.getMockImplementation()!
    let resolveRead!: (value: unknown) => void
    let rejectRead!: (reason: unknown) => void
    const pendingRead = new Promise<unknown>((resolve, reject) => {
      resolveRead = resolve
      rejectRead = reject
    })
    resource.get.mockImplementation((path: string, params: Record<string, unknown> = {}) => {
      if (path === '/v1/training/sessions/91/checkins') return pendingRead
      if (path === '/v1/training/sessions/92/checkins') {
        return Promise.resolve(page([
          checkinRaw({ checkin_id: 92, session_id: 92, employment_id: 202, checked_out_at: '2026-12-10T02:00:00Z', study_minutes: 60 }),
        ]))
      }
      return reads(path, params)
    })

    const wrapper = await mountCheckins()
    try {
      await wrapper.setProps({ sessionId: 92 })
      await flushPromises()
      expect(wrapper.find('[data-testid="training-checkin-row-92"]').exists(), 'B ledger must be visible before A settles').toBe(true)
      const nextLedger = wrapper.get('[data-testid="training-checkin-row-92"]').text()

      if (outcome === 'success') resolveRead(page([checkinRaw()]))
      else rejectRead(new ApiError('FORBIDDEN', 'Synthetic obsolete ledger denied.'))
      await flushPromises()

      expect(wrapper.find('[data-testid="training-checkin-row-92"]').exists(), 'A response must not remove B ledger').toBe(true)
      expect(wrapper.get('[data-testid="training-checkin-row-92"]').text()).toBe(nextLedger)
      expect(wrapper.find('[data-testid="training-checkin-row-61"]').exists()).toBe(false)
      expect(wrapper.findComponent({ name: 'ErrorState' }).exists()).toBe(false)
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

})

it('Q05 explains immutable course rejection without exposing the raw server reason', () => {
  const copy = trainingActionErrorCopy(new ApiError('VALIDATION_FAILED', 'Synthetic immutable course provider message.', {
    status: 422, details: { reason: 'TRAINING_COURSE_IMMUTABLE_FIELD' },
  }))
  expect(copy).toContain('课程编码、计划、交付形式、成本和币种创建后不可修改')
  expect(copy).not.toContain('TRAINING_COURSE_IMMUTABLE_FIELD')
})
