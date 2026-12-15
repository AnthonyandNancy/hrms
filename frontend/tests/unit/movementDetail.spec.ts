import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { useSessionStore } from '@/stores/session'
import { ApiError } from '@/api/errors'
import MovementDetailPage from '@/modules/people/lifecycle/pages/MovementDetailPage.vue'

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

const NativeInputStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: [String, Number], default: '' }, type: { type: String, default: 'text' } },
  emits: ['update:modelValue'],
  setup(_props, { emit }) {
    return {
      onInput: (event: Event) => {
        emit('update:modelValue', (event.target as HTMLInputElement).value)
      },
    }
  },
  template: `<textarea v-if="type === 'textarea'" v-bind="$attrs" :value="modelValue" @input="onInput" /><input v-else v-bind="$attrs" :value="modelValue" @input="onInput" />`,
})

const CAPABILITIES = [
  'lifecycle.case.read',
  'lifecycle.transfer.manage',
  'workflow.case.read',
  'workflow.case.create',
  'workflow.case.decide',
  'people.employee.read',
  'org.unit.read',
  'iam.user.read',
]

function page(items: unknown[]): Record<string, unknown> {
  return { items, page: 1, page_size: 100, total: items.length }
}

function lifecycleDetail(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    case_id: 31,
    case_no: 'CASE-2026-0031',
    title: 'Assignment change for employment 21',
    case_type: 'ASSIGNMENT_CHANGE',
    kind: 'transfer',
    application_status: 'APPROVED',
    effect_status: 'APPLIED',
    domain_status: 'EFFECTIVE',
    subject_type: 'employment',
    subject_id: 21,
    payload: {
      employment_id: 21,
      org_unit_id: 4,
      effective_date: '2026-12-01',
      reason: 'Synthetic department transfer',
      base_salary_minor: 123456,
      salary_currency: 'CNY',
    },
    employment_id: 21,
    result_employment_id: 21,
    effective_date: '2026-12-01',
    requester_user_id: 10,
    requester_display_name: 'Synthetic HR',
    current_assignee_user_id: null,
    current_assignee_display_name: null,
    current_node_key: 'hr_review',
    is_mine: true,
    is_awaiting_me: false,
    submitted_at: '2026-11-20T01:00:00Z',
    closed_at: '2026-11-21T02:30:00Z',
    before: {
      employment_id: 21,
      employment_status: 'ACTIVE',
      assignment: { assignment_id: 5, org_unit_id: 3, valid_from: '2026-01-01' },
    },
    after: {
      employment_id: 21,
      assignment_id: 6,
      org_unit_id: 4,
      effective_date: '2026-12-01',
    },
    effect_result: { employment_id: 21, assignment_id: 6, effective_date: '2026-12-01' },
    detail_frozen_at: '2026-11-21T02:30:00Z',
    employment: {
      employment_id: 21,
      person_id: 11,
      employee_no: 'E-1001',
      status: 'ACTIVE',
      valid_from: '2026-01-01',
      valid_to: '9999-12-31',
    },
    checklist: [],
    ...overrides,
  }
}

function workflowCase(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 31,
    case_no: 'CASE-2026-0031',
    type: 'ASSIGNMENT_CHANGE',
    subject_type: 'employment',
    subject_id: 21,
    title: 'Assignment change for employment 21',
    payload: {
      employment_id: 21,
      org_unit_id: 4,
      effective_date: '2026-12-01',
      reason: 'Synthetic department transfer',
    },
    application_status: 'SUBMITTED',
    effect_status: 'NONE',
    requester_user_id: 10,
    requester_display_name: 'Synthetic HR',
    template_id: 3,
    template_version: 1,
    business_date: '2026-11-20',
    submitted_at: '2026-11-20T01:00:00Z',
    closed_at: null,
    current_node_key: 'hr_review',
    is_mine: true,
    is_awaiting_me: true,
    effects: [],
    ...overrides,
  }
}

function timeline(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    case_id: 31,
    application: { status: 'SUBMITTED', submitted_at: '2026-11-20T01:00:00Z', closed_at: null },
    effect: { status: 'NONE', effects: [] },
    items: [
      {
        type: 'DECISION',
        decision_id: 5,
        action: 'APPROVE',
        node_key: 'hr_review',
        actor_user_id: 10,
        comment: 'Synthetic approval',
        occurred_at: '2026-11-21T02:30:00Z',
      },
    ],
    ...overrides,
  }
}

function install(overrides: Record<string, unknown> = {}): void {
  resource.get.mockImplementation((path: string) => {
    if (path in overrides) return Promise.resolve(overrides[path])
    if (path === '/v1/lifecycle/cases/31') return Promise.resolve(lifecycleDetail())
    if (path === '/v1/cases/31') return Promise.resolve(workflowCase())
    if (path === '/v1/cases/31/timeline') return Promise.resolve(timeline())
    if (path === '/v1/users') {
      return Promise.resolve(page([{ id: 10, username: 'demo.hr', display_name: 'Synthetic HR' }]))
    }
    if (path === '/v1/employees') {
      return Promise.resolve(page([{
        employment_id: 21,
        person_id: 11,
        person_name: 'Synthetic Employee',
        employee_no: 'E-1001',
        status: 'ACTIVE',
        valid_from: '2026-01-01',
      }]))
    }
    if (path === '/v1/departments') {
      return Promise.resolve(page([{ id: 4, code: 'PLATFORM', name: '平台部' }]))
    }
    return Promise.resolve(page([]))
  })
}

async function mountDetail(path = '/hr/movements/31'): Promise<{ wrapper: ReturnType<typeof mount>; router: Router }> {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities: CAPABILITIES,
    principal: {
      userId: 10,
      employmentId: 21,
      displayName: 'Synthetic HR',
      email: 'demo.hr@example.test',
      employmentNo: 'E-1001',
      jobTitle: 'HR',
      orgName: '平台部',
      initials: 'SH',
      isPrivileged: false,
      hasMfa: true,
      authVersion: 1,
      tenantTimezone: 'Asia/Shanghai',
    },
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/hr/movements', component: { template: '<div />' } },
      { path: '/hr/movements/:id', component: { template: '<div />' } },
      { path: '/hr/employees/:id', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(MovementDetailPage, {
    global: {
      plugins: [pinia, router],
      stubs: {
        'el-button': { template: '<button type="button"><slot /></button>' },
        'el-input': NativeInputStub,
      },
    },
  })
  return { wrapper, router }
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
})

describe('movement detail and frozen effect result', () => {
  it('renders the effective banner, before/after snapshots and Workflow timeline', async () => {
    install()
    const { wrapper } = await mountDetail()
    await flushPromises()

    expect(wrapper.find('[data-testid="movement-snapshots"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('生效前')
    expect(wrapper.text()).toContain('生效后')
    expect(wrapper.text()).toContain('生效结果')
    expect(wrapper.text()).toContain('2026年12月1日')
    expect(wrapper.text()).toContain('已生效')
    expect(wrapper.text()).toContain('Synthetic approval')

    expect(resource.get).toHaveBeenCalledWith('/v1/lifecycle/cases/31')
    expect(resource.get).toHaveBeenCalledWith('/v1/cases/31')
    expect(resource.get).toHaveBeenCalledWith('/v1/cases/31/timeline')
  })

  it('keeps approved effects read-only and does not render a decision panel', async () => {
    install({
      '/v1/cases/31': workflowCase({
        application_status: 'APPROVED',
        effect_status: 'APPLIED',
        is_awaiting_me: false,
        closed_at: '2026-11-21T02:30:00Z',
      }),
      '/v1/cases/31/timeline': timeline({
        application: { status: 'APPROVED', submitted_at: '2026-11-20T01:00:00Z', closed_at: '2026-11-21T02:30:00Z' },
        effect: { status: 'APPLIED', effects: [] },
      }),
    })
    const { wrapper } = await mountDetail()
    await flushPromises()

    expect(wrapper.find('[data-testid="movement-decision-panel"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="movement-withdraw-panel"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="movement-readonly"]').exists()).toBe(true)
  })

  it('requires workflow decision capability and the exact movement approve UI operation for approval entry', async () => {
    install()
    const capabilityOnly = await mountDetail()
    useSessionStore().uiBusinessPermissions = []
    await flushPromises()
    expect(capabilityOnly.wrapper.find('[data-testid="movement-decision-panel"]').exists()).toBe(false)
    await (capabilityOnly.wrapper.vm as unknown as { decide: (action: 'APPROVE' | 'REJECT') => Promise<void> }).decide('APPROVE')
    expect(resource.post).not.toHaveBeenCalled()
    capabilityOnly.wrapper.unmount()

    install()
    const uiOnly = await mountDetail()
    useSessionStore().capabilities = CAPABILITIES.filter((capability) => capability !== 'workflow.case.decide')
    useSessionStore().uiBusinessPermissions = [{
      permission_key: 'people.movement',
      page_code: 'hr-movement-detail',
      operations: ['read', 'approve'],
    }]
    await flushPromises()
    expect(uiOnly.wrapper.find('[data-testid="movement-decision-panel"]').exists()).toBe(false)
    await (uiOnly.wrapper.vm as unknown as { decide: (action: 'APPROVE' | 'REJECT') => Promise<void> }).decide('APPROVE')
    expect(resource.post).not.toHaveBeenCalled()
    uiOnly.wrapper.unmount()

    install({
      '/v1/cases/31': workflowCase({ decision_context: { can_decide: false } }),
    })
    const contextDenied = await mountDetail()
    useSessionStore().uiBusinessPermissions = [{
      permission_key: 'people.movement',
      page_code: 'hr-movement-detail',
      operations: ['read', 'approve'],
    }]
    await flushPromises()
    expect(contextDenied.wrapper.find('[data-testid="movement-decision-panel"]').exists()).toBe(false)
    await (contextDenied.wrapper.vm as unknown as { decide: (action: 'APPROVE' | 'REJECT') => Promise<void> }).decide('APPROVE')
    expect(resource.post).not.toHaveBeenCalled()
    contextDenied.wrapper.unmount()

    install()
    const both = await mountDetail()
    useSessionStore().uiBusinessPermissions = [{
      permission_key: 'people.movement',
      page_code: 'hr-movement-detail',
      operations: ['read', 'approve'],
    }]
    await flushPromises()
    expect(both.wrapper.find('[data-testid="movement-decision-panel"]').exists()).toBe(true)
    both.wrapper.unmount()
  })

  it('shows a withdraw panel only for the requester of an open case and posts with an idempotency key', async () => {
    install({
      '/v1/lifecycle/cases/31': lifecycleDetail({
        application_status: 'SUBMITTED',
        effect_status: 'NONE',
        domain_status: 'DRAFT',
        current_assignee_user_id: 12,
        is_awaiting_me: false,
        before: {},
        after: {},
        effect_result: {},
      }),
      '/v1/cases/31': workflowCase({ is_awaiting_me: false }),
    })
    const { wrapper } = await mountDetail()
    await flushPromises()

    expect(wrapper.find('[data-testid="movement-withdraw-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="movement-decision-panel"]').exists()).toBe(false)

    await wrapper.get('[data-testid="movement-withdraw-comment"]').setValue('Synthetic withdrawal reason')
    resource.post.mockResolvedValueOnce({ id: 31, case_no: 'CASE-2026-0031', status: 'WITHDRAWN', effect_status: 'NONE' })
    await wrapper.get('[data-testid="movement-withdraw"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/cases/31/withdraw',
      { comment: 'Synthetic withdrawal reason' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('projects the lifecycle checklist on movement detail with required and waiver reason state', async () => {
    install({
      '/v1/lifecycle/cases/31': lifecycleDetail({
        case_type: 'ONBOARDING',
        kind: 'onboarding',
        application_status: 'SUBMITTED',
        effect_status: 'NONE',
        domain_status: 'SUBMITTED',
        checklist: [
          {
            id: 71,
            task_code: 'CONTRACT_SIGNATURE',
            title: '合同签署',
            status: 'PENDING',
            required: true,
            waiver_reason: null,
            completed_at: null,
          },
          {
            id: 72,
            task_code: 'EQUIPMENT',
            title: '设备领取',
            status: 'WAIVED',
            required: true,
            waiver_reason: 'Synthetic equipment exception',
            completed_at: '2026-11-21T02:30:00Z',
          },
        ],
      }),
      '/v1/cases/31': workflowCase({ application_status: 'SUBMITTED', effect_status: 'NONE' }),
      '/v1/cases/31/timeline': timeline({
        application: { status: 'SUBMITTED', submitted_at: '2026-11-20T01:00:00Z', closed_at: null },
        effect: { status: 'NONE', effects: [] },
      }),
    })
    const { wrapper } = await mountDetail()
    await flushPromises()

    expect(wrapper.find('[data-testid="movement-checklist"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('入职清单')
    expect(wrapper.text()).toContain('合同签署')
    expect(wrapper.text()).toContain('必填')
    expect(wrapper.text()).toContain('设备领取')
    expect(wrapper.text()).toContain('Synthetic equipment exception')
  })

  it('patches a pending checklist item and requires a waiver reason without adding an approval gate', async () => {
    install({
      '/v1/lifecycle/cases/31': lifecycleDetail({
        case_type: 'ONBOARDING',
        kind: 'onboarding',
        checklist: [{ id: 71, task_code: 'CONTRACT_SIGNATURE', title: '合同签署', status: 'PENDING', required: true }],
      }),
    })
    const { wrapper } = await mountDetail()
    useSessionStore().capabilities = [...CAPABILITIES, 'lifecycle.checklist.manage']
    useSessionStore().uiBusinessPermissions = [{
      permission_key: 'people.movement', page_code: 'hr-movements', operations: ['read', 'update', 'approve'],
    }]
    await flushPromises()

    expect(wrapper.find('[data-testid="movement-decision-panel"]').exists()).toBe(true)
    await wrapper.get('[data-testid="movement-checklist-waive-71"]').trigger('click')
    await flushPromises()
    expect(resource.patch).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('豁免必须填写原因')

    await wrapper.get('[data-testid="movement-checklist-reason-71"]').setValue('Synthetic reason for waiver')
    resource.patch.mockResolvedValueOnce({ id: 71, status: 'WAIVED', waiver_reason: 'Synthetic reason for waiver' })
    await wrapper.get('[data-testid="movement-checklist-waive-71"]').trigger('click')
    await flushPromises()

    expect(resource.patch).toHaveBeenCalledWith(
      '/v1/onboarding-tasks/71',
      { status: 'WAIVED', waiver_reason: 'Synthetic reason for waiver' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.text()).toContain('已豁免')
    expect(wrapper.text()).toContain('Synthetic reason for waiver')
    expect(wrapper.find('[data-testid="movement-checklist-waive-71"]').exists()).toBe(false)
  })

  it('keeps checklist edits read-only without both capability and the existing movement update operation', async () => {
    install({
      '/v1/lifecycle/cases/31': lifecycleDetail({
        checklist: [{ id: 71, task_code: 'CONTRACT_SIGNATURE', title: '合同签署', status: 'PENDING', required: true }],
      }),
    })
    const { wrapper } = await mountDetail()
    useSessionStore().capabilities = [...CAPABILITIES, 'lifecycle.checklist.manage']
    useSessionStore().uiBusinessPermissions = [{
      permission_key: 'people.movement', page_code: 'hr-movements', operations: ['read'],
    }]
    await flushPromises()
    expect(wrapper.find('[data-testid="movement-checklist-done-71"]').exists()).toBe(false)
    useSessionStore().capabilities = CAPABILITIES
    useSessionStore().uiBusinessPermissions = [{
      permission_key: 'people.movement', page_code: 'hr-movements', operations: ['read', 'update'],
    }]
    await flushPromises()
    expect(wrapper.find('[data-testid="movement-checklist-done-71"]').exists()).toBe(false)
    expect(resource.patch).not.toHaveBeenCalled()
  })

  it('retains the checklist reason and idempotency key after a failed patch and marks completion only after success', async () => {
    install({
      '/v1/lifecycle/cases/31': lifecycleDetail({
        checklist: [{ id: 71, task_code: 'CONTRACT_SIGNATURE', title: '合同签署', status: 'PENDING', required: true }],
      }),
    })
    const { wrapper } = await mountDetail()
    useSessionStore().capabilities = [...CAPABILITIES, 'lifecycle.checklist.manage']
    useSessionStore().uiBusinessPermissions = [{
      permission_key: 'people.movement', page_code: 'hr-movements', operations: ['read', 'update'],
    }]
    await flushPromises()
    await wrapper.get('[data-testid="movement-checklist-reason-71"]').setValue('Synthetic retained reason')
    resource.patch.mockRejectedValueOnce(new ApiError('INTERNAL', 'Synthetic failure', {
      requestId: 'checklist-failure',
      status: 500,
    }))
    await wrapper.get('[data-testid="movement-checklist-waive-71"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="movement-checklist-waive-71"]').exists()).toBe(true)
    expect((wrapper.get('[data-testid="movement-checklist-reason-71"]').element as HTMLTextAreaElement).value).toBe('Synthetic retained reason')
    expect(wrapper.text()).toContain('checklist-failure')
    resource.patch.mockResolvedValueOnce({ id: 71, status: 'WAIVED', waiver_reason: 'Synthetic retained reason' })
    await wrapper.get('[data-testid="movement-checklist-waive-71"]').trigger('click')
    await flushPromises()
    expect(resource.patch.mock.calls[1]?.[2]).toEqual(resource.patch.mock.calls[0]?.[2])
    expect(wrapper.text()).toContain('已豁免')
  })
})
