import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ElementPlus from 'element-plus'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}))

const axiosState = vi.hoisted(() => ({
  requestInterceptor: null as unknown,
}))

const axiosDelete = vi.hoisted(() => vi.fn())

const messages = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}))

const dialogs = vi.hoisted(() => ({
  prompt: vi.fn(),
}))

vi.mock('@/api/resourceClient', async (importOriginal) => ({
  ...(await importOriginal()),
  resourceGet: resource.get,
  resourcePost: resource.post,
  resourcePatch: resource.patch,
}))

vi.mock('axios', () => ({
  default: {
    create: () => ({
      delete: axiosDelete,
      interceptors: {
        request: {
          use: (handler: unknown) => {
            axiosState.requestInterceptor = handler
          },
        },
      },
    }),
  },
}))

vi.mock('element-plus', async (importOriginal) => {
  const actual = await importOriginal<typeof import('element-plus')>()
  return {
    ...actual,
    ElMessage: { success: messages.success, error: messages.error },
    ElMessageBox: { ...actual.ElMessageBox, prompt: dialogs.prompt },
  }
})

import EmployeeProfileSection from '@/modules/people/employees/components/EmployeeProfileSection.vue'

const ROW = {
  id: 61,
  employment_id: 1,
  school: '合成大学',
  degree: 'BACHELOR',
  major: '计算机科学',
  start_date: '2010-09-01',
  end_date: '2014-06-30',
}

const RETIRE_FIXTURES = [
  {
    resource: 'education' as const,
    label: '教育经历',
    row: ROW,
  },
  {
    resource: 'certificates' as const,
    label: '证照',
    row: {
      id: 62,
      employment_id: 1,
      certificate_type: 'PROFESSIONAL',
      certificate_no: 'CERT-0001',
      issuer: '合成机构',
      issued_on: '2020-01-01',
      expires_on: '2030-01-01',
    },
  },
  {
    resource: 'contacts' as const,
    label: '联系人',
    row: {
      id: 63,
      employment_id: 1,
      name: '合成联系人',
      relationship: 'EMERGENCY',
      phone: { masked: true, value: '******' },
      email: 'contact@example.test',
      is_emergency: true,
    },
  },
  {
    resource: 'experiences' as const,
    label: '工作经历',
    row: {
      id: 64,
      employment_id: 1,
      company: '合成公司',
      title: '工程师',
      start_date: '2015-01-01',
      end_date: '2019-12-31',
      leave_reason: '职业发展',
    },
  },
] as const

async function mountSection(
  resourceName: (typeof RETIRE_FIXTURES)[number]['resource'] = 'education',
  capabilities: string[] = ['people.employee.read', 'people.employee.manage'],
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    csrfToken: 'csrf-synthetic-token',
    capabilities,
    pageActions: capabilities.includes('people.employee.manage')
      ? { 'employee-detail': ['createEmployeeEducation', 'updateEmployeeEducation'] }
      : {},
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { template: '<div />' } }],
  })
  await router.push('/')
  await router.isReady()
  const wrapper = mount(EmployeeProfileSection, {
    props: { employmentId: 1, resource: resourceName },
    global: { plugins: [pinia, router, ElementPlus] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
  axiosDelete.mockReset()
  messages.success.mockReset()
  messages.error.mockReset()
  dialogs.prompt.mockReset()
  dialogs.prompt.mockResolvedValue({ value: '合成重复记录，经员工确认退役' })
  resource.get.mockResolvedValue({ items: [ROW], total: 1 })
  axiosDelete.mockImplementation((_path: string, config: { headers?: Record<string, unknown>; method?: string }) => {
    const headers = {
      ...(config.headers ?? {}),
      set(name: string, value: string) {
        Object.assign(this, { [name]: value })
      },
    }
    config.headers = headers
    config.method = 'delete'
    const interceptor = axiosState.requestInterceptor as
      | ((request: typeof config) => typeof config)
      | null
    interceptor?.(config)
    return Promise.resolve({ data: { data: { retired: true } } })
  })
  document.body.innerHTML = ''
})

describe('employee profile retire', () => {
  it('shows the retire action only when people.employee.manage is granted', async () => {
    const reader = await mountSection('education', ['people.employee.read'])
    expect(reader.find('[aria-label="退役教育经历 #61"]').exists()).toBe(false)

    const manager = await mountSection()
    expect(manager.find('[aria-label="退役教育经历 #61"]').exists()).toBe(true)
  })

  it.each(RETIRE_FIXTURES)(
    'sends DELETE with reason, effective date, idempotency key and CSRF token for $resource',
    async ({ resource: resourceName, label, row }) => {
      resource.get
        .mockReset()
        .mockResolvedValueOnce({ items: [row], total: 1 })
        .mockResolvedValueOnce({ items: [], total: 0 })

      const wrapper = await mountSection(resourceName)
      await wrapper.get(`[aria-label="退役${label} #${row.id}"]`).trigger('click')
      await flushPromises()

      expect(axiosDelete).toHaveBeenCalledWith(
        `/employees/1/${resourceName}/${row.id}`,
        expect.objectContaining({
          data: {
            reason: expect.any(String),
            effective_from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          },
          headers: expect.objectContaining({
            'Idempotency-Key': expect.any(String),
            'X-CSRF-Token': 'csrf-synthetic-token',
          }),
        }),
      )
      expect(messages.success).toHaveBeenCalled()
      expect(resource.get).toHaveBeenCalledTimes(2)
    },
  )

  it('reports a scheduled retirement date instead of claiming the row is already gone', async () => {
    axiosDelete.mockImplementation(() => {
      return Promise.resolve({ data: { data: { retired: false, retirement_scheduled: true, retirement_effective_on: '2026-12-10' } } })
    })

    const wrapper = await mountSection()
    await wrapper.get('[aria-label="退役教育经历 #61"]').trigger('click')
    await flushPromises()

    expect(messages.success).toHaveBeenCalledWith(expect.stringContaining('2026-12-10'))
    expect(messages.success).toHaveBeenCalledWith(expect.stringContaining('生效前仍保留在当前档案'))
    expect(messages.success).not.toHaveBeenCalledWith(expect.stringContaining('已退役；历史版本仍保留'))
    wrapper.unmount()
  })

  it('refreshes rather than pretending success when the row is already retired', async () => {
    axiosDelete.mockRejectedValue(
      new ApiError('CONFLICT', 'already retired', {
        status: 409,
        details: { reason: 'PROFILE_ALREADY_RETIRED' },
      }),
    )

    const wrapper = await mountSection()
    await wrapper.get('[aria-label="退役教育经历 #61"]').trigger('click')
    await flushPromises()

    expect(messages.error).toHaveBeenCalledWith(expect.stringContaining('已退役'))
    expect(resource.get).toHaveBeenCalledTimes(2)
  })

  it('does not send DELETE when the retire confirmation is cancelled', async () => {
    dialogs.prompt.mockRejectedValue(new Error('cancel'))
    const wrapper = await mountSection()

    await wrapper.get('[aria-label="退役教育经历 #61"]').trigger('click')
    await flushPromises()

    expect(dialogs.prompt).toHaveBeenCalledTimes(1)
    expect(axiosDelete).not.toHaveBeenCalled()
  })
})
