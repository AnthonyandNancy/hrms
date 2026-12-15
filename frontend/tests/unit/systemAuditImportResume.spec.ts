import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { defineComponent } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import SystemAuditPage from '@/modules/platform/pages/SystemAuditPage.vue'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
  resourcePatch: resource.patch,
  resourcePut: resource.put,
  resourceDelete: resource.delete,
}))

const ResumeStub = defineComponent({
  name: 'ImportWizard',
  props: {
    modelValue: { type: Boolean, required: true },
    jobId: { type: Number, default: null },
  },
  emits: ['update:modelValue'],
  template: '<div v-if="modelValue" data-testid="import-resume"><span data-testid="import-resume-job">{{ jobId }}</span></div>',
})

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/system/audit', component: SystemAuditPage }],
})

function auditEvents() {
  return { items: [], page: 1, page_size: 20, total: 0 }
}

function importHistory() {
  return { items: [], page: 1, page_size: 10, total: 0 }
}

async function mountAudit(
  query: Record<string, string> = {},
  capabilities = ['iam.audit.read', 'platform.import.job.manage', 'people.employee.import'],
) {
  await router.push({ path: '/system/audit', query })
  await router.isReady()
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({ status: 'authenticated', capabilities })
  useSessionStore().uiBusinessPermissions = [{ permission_key: 'platform.audit', page_code: 'system-audit', operations: ['read', 'export'] }]
  return mount(SystemAuditPage, {
    global: {
      components: { UiPermissionGate }, plugins: [ElementPlus, pinia, router],
      stubs: { ImportWizard: ResumeStub, 'el-select': true, 'el-option': true, teleport: true },
    },
  })
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.get.mockImplementation((path: string) => {
    if (path === '/v1/auth/events') return Promise.resolve(auditEvents())
    if (path === '/v1/imports/jobs') return Promise.resolve(importHistory())
    return Promise.reject(new Error(`Unexpected GET ${path}`))
  })
})

describe('SystemAudit import recovery entry', () => {
  it('opens the existing job recovery wizard from ?import=id while retaining audit history', async () => {
    const wrapper = await mountAudit({ import: '41' })
    await flushPromises()

    expect(wrapper.find('[data-testid="system-audit-page"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="import-resume-job"]').text()).toBe('41')
    expect(wrapper.find('[data-testid="import-history"]').exists()).toBe(true)
  })

  it('updates the controlled recovery job when the query changes without any POST', async () => {
    const wrapper = await mountAudit({ import: '41' })
    await flushPromises()
    await router.push({ path: '/system/audit', query: { import: '42' } })
    await flushPromises()

    expect(wrapper.get('[data-testid="import-resume-job"]').text()).toBe('42')
    expect(resource.post).not.toHaveBeenCalled()
  })

  it('gates recovery to valid integer ids and closes it for invalid query values', async () => {
    const wrapper = await mountAudit({ import: 'not-an-id' })
    await flushPromises()

    expect(wrapper.find('[data-testid="import-resume"]').exists()).toBe(false)
    expect(resource.post).not.toHaveBeenCalled()
  })

  it('removes an import query when the reader lacks import capabilities', async () => {
    const wrapper = await mountAudit({ import: '123', keep: 'audit' }, ['iam.audit.read'])
    await flushPromises()

    expect(wrapper.find('[data-testid="import-resume"]').exists()).toBe(false)
    expect(router.currentRoute.value.query.import).toBeUndefined()
    expect(router.currentRoute.value.query.keep).toBe('audit')
  })
})
