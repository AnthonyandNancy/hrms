import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/stores/session'
import SettingsParameterTab from '@/modules/platform/components/SettingsParameterTab.vue'
import { featureFlagDescription, featureFlagLabel } from '@/modules/platform/labels'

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

describe('Step42 reference-only feature flag disclosure', () => {
  beforeEach(() => {
    resource.get.mockReset()
    resource.put.mockReset()
    const pinia = createPinia()
    setActivePinia(pinia)
    useSessionStore().$patch({ status: 'authenticated', capabilities: ['platform.feature.manage'] })
  })

  it.each(['payroll_enabled', 'time_enabled', 'recruitment_enabled', 'export_enabled'])('does not claim the %s reference controls a live route or worker', (flag) => {
    const description = featureFlagDescription(flag)
    expect(description).toContain('仅作参考')
    expect(description).toContain('未接入业务路由')
    expect(description).not.toMatch(/控制.*(?:访问|创建)|实时停用|停止已入队/)
  })

  it('does not offer an employee self-service portal through a stored reference flag', () => {
    expect(featureFlagLabel('self_service_enabled')).toContain('历史')
    expect(featureFlagDescription('self_service_enabled')).toContain('不开放员工自助门户')
  })

  it('uses the same reference-only disclosure for an unknown presentation code', () => {
    expect(featureFlagDescription('synthetic_unknown_flag')).toContain('仅作参考')
    expect(featureFlagDescription('synthetic_unknown_flag')).toContain('未接入业务路由')
  })

  it('renders the honest labels on the existing settings consumer without enabling payroll authority', async () => {
    resource.get.mockImplementation((path: string) => Promise.resolve({
      items: path === '/v1/platform/features' ? [
        { flag: 'payroll_enabled', enabled: false, risky: true },
        { flag: 'self_service_enabled', enabled: true, risky: false },
      ] : [],
      total: 0,
      page: 1,
      page_size: 20,
    }))
    const wrapper = mount(SettingsParameterTab, {
      global: { plugins: [ElementPlus], stubs: { 'el-dialog': true, teleport: true } },
    })
    await flushPromises()

    expect(wrapper.get('[data-testid="settings-feature-flags"]').text()).toContain('仅作参考')
    expect(wrapper.get('[data-testid="settings-feature-flags"]').text()).toContain('不开放员工自助门户')
    expect(useSessionStore().can('payroll.run.prepare')).toBe(false)
    expect(resource.put).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
