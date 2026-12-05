import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { useSessionStore } from '@/stores/session'

function session(ui: unknown[]) {
  setActivePinia(createPinia())
  const store = useSessionStore()
  store.$patch({ status: 'authenticated' })
  store.uiBusinessPermissions = ui as never
  return store
}

describe('UiPermissionGate', () => {
  it('renders its default slot only for the exact operation', () => {
    session([{ permission_key: 'people.employee', page_code: 'hr-employees', operations: ['create'] }])
    const wrapper = mount(UiPermissionGate, {
      props: { permissionKey: 'people.employee', operation: 'create' },
      slots: { default: '<button data-testid="create">新增</button>' },
    })
    expect(wrapper.find('[data-testid="create"]').exists()).toBe(true)
  })

  it('hides the default slot for a sibling operation and shows only the fallback', () => {
    session([{ permission_key: 'people.employee', page_code: 'hr-employees', operations: ['create'] }])
    const wrapper = mount(UiPermissionGate, {
      props: { permissionKey: 'people.employee', operation: 'read' },
      slots: {
        default: '<button data-testid="read">查看</button>',
        fallback: '<span data-testid="fallback">不可用</span>',
      },
    })
    expect(wrapper.find('[data-testid="read"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="fallback"]').text()).toBe('不可用')
  })

  it('renders nothing when the session projection is unavailable', () => {
    setActivePinia(createPinia())
    const wrapper = mount(UiPermissionGate, {
      props: { permissionKey: 'people.employee', operation: 'read' },
      slots: { default: '<button data-testid="read">查看</button>' },
    })
    expect(wrapper.find('[data-testid="read"]').exists()).toBe(false)
  })
})
