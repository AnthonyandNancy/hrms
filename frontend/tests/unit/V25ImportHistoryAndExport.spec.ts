import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { defineComponent } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import SystemAuditPage from '@/modules/platform/pages/SystemAuditPage.vue'
import EmployeeImportDrawer from '@/modules/people/employees/components/EmployeeImportDrawer.vue'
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

const OverlayStub = defineComponent({
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue', 'close'],
  template: `<div v-if="modelValue" class="el-overlay-stub" role="dialog"><h2>{{ title }}</h2><slot /><slot name="footer" /></div>`,
})

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/system/audit', component: { template: '<div />' } },
    { path: '/hr/employees/:id', component: { template: '<div />' } },
  ],
})

function mountAudit(capabilities: string[]) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({ status: 'authenticated', capabilities })
  useSessionStore().uiBusinessPermissions = [{ permission_key: 'platform.audit', page_code: 'system-audit', operations: ['read', 'export'] }]
  return mount(SystemAuditPage, {
    global: {
      components: { UiPermissionGate }, plugins: [ElementPlus, pinia, router],
      stubs: {
        'el-dialog': OverlayStub,
        'el-drawer': OverlayStub,
        'el-select': true,
        'el-option': true,
        teleport: true,
      },
    },
  })
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
})

describe('V2.5 import history and audit evidence', () => {
  it('removes the uncalled legacy employee-imports loader and its private endpoint helper', () => {
    // No active page calls this branch, so jobs UI tests alone cannot detect its
    // residue. Vitest runs from the frontend package root (pnpm --dir frontend).
    const source = readFileSync(resolve('src/modules/people/peopleService.ts'), 'utf8')

    expect(source).not.toMatch(/case\s+['"]employee-imports['"]\s*:/)
    expect(source).not.toContain('importsForEmployees')
    expect(source).not.toContain('/v1/employees/${id}/imports')
  })

  it('uses the same explicit recovery entry for a history row', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/auth/events') return Promise.resolve({ items: [], page: 1, page_size: 20, total: 0 })
      if (path === '/v1/imports/jobs') {
        return Promise.resolve({
          items: [{
            id: 41,
            type: 'employees',
            schema_version: 'v1',
            format: 'csv',
            status: 'PARTIAL',
            original_name: 'synthetic-employees.csv',
            total_rows: 3,
            valid_rows: 2,
            invalid_rows: 1,
            committed_rows: 2,
            failed_rows: 1,
            validated_at: '2026-11-29T00:00:00Z',
            committed_at: '2026-11-29T00:01:00Z',
            created_at: '2026-11-29T00:00:00Z',
          }],
          page: 1,
          page_size: 10,
          total: 1,
        })
      }
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })

    const wrapper = mountAudit(['iam.audit.read', 'platform.import.job.manage', 'people.employee.import'])
    await flushPromises()

    const link = wrapper.get('[data-testid="import-history-41"] a')
    expect(link.attributes('href')).toBe('/system/audit?import=41')
  })

  it('shows real import status and counts only for authorized import monitors', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/auth/events') {
        return Promise.resolve({ items: [], page: 1, page_size: 20, total: 0 })
      }
      if (path === '/v1/imports/jobs') {
        return Promise.resolve({
          items: [{
            id: 41,
            type: 'employees',
            schema_version: 'v1',
            format: 'csv',
            status: 'PARTIAL',
            original_name: 'synthetic-employees.csv',
            total_rows: 3,
            valid_rows: 2,
            invalid_rows: 1,
            committed_rows: 2,
            failed_rows: 1,
            validated_at: '2026-11-29T00:00:00Z',
            committed_at: '2026-11-29T00:01:00Z',
            created_at: '2026-11-29T00:00:00Z',
          }],
          page: 1,
          page_size: 10,
          total: 1,
        })
      }
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })

    const wrapper = mountAudit(['iam.audit.read', 'platform.import.job.manage', 'people.employee.import'])
    await flushPromises()

    const history = wrapper.get('[data-testid="import-history"]')
    expect(history.text()).toContain('导入批次历史')
    expect(wrapper.get('[data-testid="import-history-table"]').text()).toContain('部分成功')
    expect(wrapper.get('[data-testid="import-history-table"]').text()).toContain('2 / 1 / 3')
  })

  it('uses the same recovery entry from the employee import history drawer', async () => {
    resource.get.mockResolvedValue({
      items: [{
        id: 41,
        type: 'employees',
        schema_version: 'v1',
        format: 'csv',
        status: 'PARTIAL',
        original_name: 'synthetic-employees.csv',
        total_rows: 3,
        valid_rows: 2,
        invalid_rows: 1,
        committed_rows: 2,
        failed_rows: 1,
        validated_at: '2026-11-29T00:00:00Z',
        committed_at: '2026-11-29T00:01:00Z',
        created_at: '2026-11-29T00:00:00Z',
      }],
      page: 1,
      page_size: 20,
      total: 1,
    })
    const wrapper = mount(EmployeeImportDrawer, {
      props: { modelValue: true },
      global: { plugins: [ElementPlus, router] },
    })
    await flushPromises()

    expect(resource.get).toHaveBeenCalledExactlyOnceWith('/v1/imports/jobs', {
      page: 1,
      page_size: 20,
      type: 'employees',
    })
    const historyRow = wrapper.get('[data-testid="import-batch-41"]')
    expect(historyRow.text()).toContain('synthetic-employees.csv')
    expect(historyRow.text()).toContain('部分成功')
    expect(historyRow.text()).toContain('2 / 1 / 3')
    const link = wrapper.get('[data-testid="import-batch-41"] a')
    expect(link.attributes('href')).toBe('/system/audit?import=41')
  })

  it('never requests or renders import history without both management capabilities', async () => {
    resource.get.mockResolvedValue({ items: [], page: 1, page_size: 20, total: 0 })

    const wrapper = mountAudit(['iam.audit.read'])
    await flushPromises()

    expect(wrapper.find('[data-testid="import-history"]').exists()).toBe(false)
    expect(resource.get).not.toHaveBeenCalledWith('/v1/imports/jobs', expect.anything())
  })
})
