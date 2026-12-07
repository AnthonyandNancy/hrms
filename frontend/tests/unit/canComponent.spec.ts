import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import ActionGate from '@/components/ActionGate.vue'
import Can from '@/components/Can.vue'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { useSessionStore } from '@/stores/session'

function sessionWith(capabilities: string[]): void {
  setActivePinia(createPinia())
  useSessionStore().$patch({ status: 'authenticated', capabilities })
}

describe('Can', () => {
  it('hides the default slot and its button without the capability', () => {
    sessionWith([])
    const wrapper = mount(Can, {
      props: { capability: 'people.employee.manage' },
      slots: { default: '<button data-testid="create">新增员工</button>' },
    })

    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.text()).toBe('')
  })

  it('renders the default slot with the capability', () => {
    sessionWith(['people.employee.manage'])
    const wrapper = mount(Can, {
      props: { capability: 'people.employee.manage' },
      slots: { default: '<button data-testid="create">新增员工</button>' },
    })

    expect(wrapper.find('[data-testid="create"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('新增员工')
  })

  it('renders only the fallback slot when denied', () => {
    sessionWith([])
    const wrapper = mount(Can, {
      props: { capability: 'people.employee.manage' },
      slots: {
        default: '<button>新增员工</button>',
        fallback: '<span data-testid="fallback">只读</span>',
      },
    })

    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.find('[data-testid="fallback"]').text()).toBe('只读')
  })
})

describe('ActionGate', () => {
  it('behaves like Can in the default mode', () => {
    sessionWith([])
    const denied = mount(ActionGate, {
      props: { capability: 'people.employee.manage' },
      slots: { default: '<button>新增员工</button>' },
    })
    expect(denied.find('button').exists()).toBe(false)

    sessionWith(['people.employee.manage'])
    const allowed = mount(ActionGate, {
      props: { capability: 'people.employee.manage' },
      slots: { default: '<button>新增员工</button>' },
    })
    expect(allowed.find('button').exists()).toBe(true)
  })

  it('renders explanatory text and never a button in disable mode', () => {
    sessionWith([])
    const wrapper = mount(ActionGate, {
      props: { capability: 'people.employee.manage', mode: 'disable' },
      slots: { default: '<button>新增员工</button>' },
    })

    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.text()).toContain('缺少动作能力 people.employee.manage')
  })
})

describe('multi-role permission gate consistency', () => {
  it('keeps capability, page-action and UI-operation gates consistent for one multi-role snapshot', async () => {
    setActivePinia(createPinia())
    const session = useSessionStore()
    session.$patch({
      status: 'authenticated',
      capabilities: ['people.employee.manage', 'benefit.manage'],
      pageActions: { 'employee-detail': ['employee.change.submit'] },
      accessiblePages: [{ page_code: 'employee-detail', path: '/hr/employees/1', state: 'ACTIVE' }] as never,
      uiBusinessPermissions: [
        { permission_key: 'people.employee.detail', page_code: 'employee-detail', operations: ['update'] },
        { permission_key: 'benefits.plan', page_code: 'benefits', operations: ['read'] },
      ],
    })

    const capabilityGate = mount(Can, {
      props: { capability: 'people.employee.manage' },
      slots: { default: '<button data-testid="capability" />' },
    })
    const actionGate = mount(ActionGate, {
      props: { pageCode: 'employee-detail', actionKey: 'employee.change.submit' },
      slots: { default: '<button data-testid="action" />' },
    })
    const uiGate = mount(UiPermissionGate, {
      props: { permissionKey: 'people.employee.detail', operation: 'update' },
      slots: { default: '<button data-testid="ui" />' },
    })

    expect(capabilityGate.find('[data-testid="capability"]').exists()).toBe(true)
    expect(actionGate.find('[data-testid="action"]').exists()).toBe(true)
    expect(uiGate.find('[data-testid="ui"]').exists()).toBe(true)

    session.pageActions = {}
    session.$patch({ capabilities: ['benefit.manage'], uiBusinessPermissions: [] })
    await flushPromises()

    expect(capabilityGate.find('[data-testid="capability"]').exists()).toBe(false)
    expect(actionGate.find('[data-testid="action"]').exists()).toBe(false)
    expect(uiGate.find('[data-testid="ui"]').exists()).toBe(false)
  })
})
