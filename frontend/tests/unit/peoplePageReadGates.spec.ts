import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ElementPlus from 'element-plus'
import { useSessionStore } from '@/stores/session'
import PositionPage from '@/modules/people/positions/pages/PositionWorkspacePage.vue'
import MovementPage from '@/modules/people/lifecycle/pages/MovementWorkspacePage.vue'
import ContractPage from '@/modules/people/contracts/pages/ContractWorkspacePage.vue'
import ContractDetail from '@/modules/people/contracts/pages/ContractDetailPage.vue'

vi.mock('@/api/resourceClient', () => ({
  resourceGet: vi.fn(() => new Promise(() => {})),
  resourcePost: vi.fn(), resourcePut: vi.fn(), resourcePatch: vi.fn(), resourceDelete: vi.fn(),
}))

const pages = [
  ['positions', 'people.position', PositionPage],
  ['movements', 'people.movement', MovementPage],
  ['contracts', 'people.contract', ContractPage],
  ['contract detail', 'people.contract.detail', ContractDetail],
] as const

beforeEach(() => vi.clearAllMocks())

describe('people page root read grants', () => {
  for (const [name, permissionKey, component] of pages) {
    async function render(operations: string[]) {
      const pinia = createPinia()
      setActivePinia(pinia)
      useSessionStore().$patch({ status: 'authenticated', capabilities: ['*'], uiBusinessPermissions: [
        { permission_key: permissionKey, page_code: 'synthetic-page', operations },
      ] })
      const router = createRouter({ history: createMemoryHistory(), routes: [
        { path: '/synthetic/:id', component: { template: '<div />' } },
      ] })
      await router.push('/synthetic/7')
      await router.isReady()
      return mount(component, { global: { plugins: [pinia, router, ElementPlus], stubs: { teleport: true } } })
    }

    it(name + ' explains a missing read grant even when write UI is granted', async () => {
      const wrapper = await render(['update'])
      expect(wrapper.find('h1').exists()).toBe(false)
      expect(wrapper.get('[role="status"]').text()).toContain('当前账号没有此页面的查看权限')
      wrapper.unmount()
    })

    it(name + ' renders its existing workspace with a read grant', async () => {
      const wrapper = await render(['read'])
      expect(wrapper.find('h1').exists()).toBe(true)
      expect(wrapper.text()).not.toContain('当前账号没有此页面的查看权限')
      wrapper.unmount()
    })
  }
})
