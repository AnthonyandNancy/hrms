import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ElementPlus from 'element-plus'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import WorkspaceView from '@/views/WorkspaceView.vue'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
  resourcePut: resource.put,
  resourcePatch: resource.patch,
  resourceDelete: resource.delete,
}))

const workspacePayload = {
  employment_linked: false,
  actor: {
    userId: 42,
    username: 'hr.workbench',
    roles: ['HR_ADMIN'],
  },
  businessDate: '2026-11-23',
  shortcuts: [
    { key: 'employees', label: '员工列表', path: '/hr/employees', capability: 'people.employee.read' },
    { key: 'leave', label: '请假管理', path: '/leave', capability: 'time.leave.read' },
    { key: 'workflow', label: '审批中心', path: '/workflow', capability: 'workflow.case.read' },
  ],
  notices: [
    {
      id: 7,
      title: '合成管理公告',
      publishedAt: '2026-11-22T08:00:00Z',
      requiresAck: true,
      acknowledged: false,
      authorName: null,
    },
  ],
  freshness: '2026-11-23T06:00:00Z',
}

const taskPayload = {
  items: [
    {
      task_id: 61,
      case_id: 88,
      case_no: 'CASE-SELF-0088',
      title: '合成请假审批任务',
      node_key: 'manager_approval',
      application_status: 'SUBMITTED',
      effect_status: 'NONE',
      due_at: '2026-11-26T06:00:00Z',
      sla_state: 'ON_TRACK',
    },
  ],
  page: 1,
  page_size: 20,
  total: 1,
}

async function mountWorkspace(capabilities: string[] = ['iam.session.manage', 'workflow.case.read']) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const session = useSessionStore()
  session.capabilities = capabilities

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/workspace', name: 'workspace', component: { template: '<div />' } },
      { path: '/workflow/cases/:id', name: 'workflow-case-detail', component: { template: '<div />' } },
      { path: '/workflow', name: 'workflow', component: { template: '<div />' } },
      { path: '/forbidden', name: 'forbidden', component: { template: '<div />' } },
    ],
  })
  await router.push('/workspace')
  await router.isReady()

  const wrapper = mount(WorkspaceView, { global: { plugins: [pinia, router, ElementPlus] } })
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.put.mockReset()
  resource.patch.mockReset()
  resource.delete.mockReset()
})

describe('workspace home', () => {
  it('loads the caller workspace and personal tasks from the real APIs', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/me/workspace') return Promise.resolve(workspacePayload)
      if (path === '/v1/tasks/my') return Promise.resolve(taskPayload)
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })

    const { wrapper } = await mountWorkspace()

    expect(resource.get).toHaveBeenCalledWith('/v1/me/workspace')
    expect(resource.get).toHaveBeenCalledWith('/v1/tasks/my')
    expect(wrapper.text()).toContain('管理工作台')
    expect(wrapper.text()).toContain('hr.workbench')
    expect(wrapper.text()).toContain('HR_ADMIN')
    expect(wrapper.text()).toContain('合成请假审批任务')
    expect(wrapper.get('[data-testid="workspace-shortcut-employees"]').text()).toContain('员工列表')
    expect(wrapper.get('[data-testid="workspace-task-link-88"]').attributes('href')).toBe('/workflow/cases/88')

    // The personal projection and self-service shortcuts are gone.
    expect(wrapper.find('[data-testid="workspace-self-payslips"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="workspace-start-leave"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="workspace-quick-actions"]').exists()).toBe(false)
  })

  it('never requests a self payslip or personal attendance endpoint', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/me/workspace') return Promise.resolve(workspacePayload)
      if (path === '/v1/tasks/my') return Promise.resolve(taskPayload)
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })

    const { wrapper } = await mountWorkspace()

    expect(resource.get).not.toHaveBeenCalledWith('/v1/payroll/payslips', expect.anything())
    expect(resource.get).not.toHaveBeenCalledWith('/v1/time/attendance', expect.anything())
    expect(resource.get).not.toHaveBeenCalledWith('/v1/time/leave/balances', expect.anything())
    expect(wrapper.find('[data-testid="workspace-self-payslips"]').exists()).toBe(false)
  })

  it('shows the management workbench even when the account has no employment link', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/me/workspace') return Promise.resolve({ ...workspacePayload, employment_linked: false })
      if (path === '/v1/tasks/my') return Promise.resolve(taskPayload)
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })

    const { wrapper } = await mountWorkspace()

    expect(wrapper.text()).toContain('未关联员工业务档案')
    expect(wrapper.text()).toContain('管理入口')
    expect(wrapper.text()).toContain('合成请假审批任务')
    expect(wrapper.find('[data-testid="workspace-start-leave"]').exists()).toBe(false)
  })

  it('renders the honest empty-shortcut state for an account-security-only account', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/me/workspace') {
        return Promise.resolve({ ...workspacePayload, shortcuts: [], notices: [] })
      }
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })

    const { wrapper } = await mountWorkspace(['iam.session.manage'])

    expect(wrapper.text()).toContain('暂无管理入口')
    expect(wrapper.text()).toContain('账号安全权限')
    // The task panel may explain the missing workflow capability, but it must
    // never call the task API without that capability.
    expect(resource.get).not.toHaveBeenCalledWith('/v1/tasks/my')
  })

  it('does not call the task API without workflow read and explains the missing capability', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/me/workspace') return Promise.resolve(workspacePayload)
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })

    const { wrapper } = await mountWorkspace(['iam.session.manage'])

    expect(resource.get).not.toHaveBeenCalledWith('/v1/tasks/my')
    expect(wrapper.find('[data-testid="workspace-tasks"]').exists()).toBe(false)
  })

  it('keeps the workspace visible and marks tasks as partial when only the task read fails', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/me/workspace') return Promise.resolve(workspacePayload)
      if (path === '/v1/tasks/my') {
        return Promise.reject(new ApiError('SERVICE_UNAVAILABLE', 'Unavailable.', { status: 503 }))
      }
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })

    const { wrapper } = await mountWorkspace()

    expect(wrapper.text()).toContain('hr.workbench')
    expect(wrapper.text()).toContain('待办列表暂时无法加载')
    expect(wrapper.text()).not.toContain('{"')
  })
})
