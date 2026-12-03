import { beforeEach, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { normalisePermissionsProjection } from '@/api/contracts'
import { useSessionStore } from '@/stores/session'
import { pageAccessGuard, default as router } from '@/router'
import ActionGate from '@/components/ActionGate.vue'

beforeEach(() => setActivePinia(createPinia()))

it('renders an action only when its actionKey is in the page projection', () => {
  const session = useSessionStore()
  session.capabilities = ['iam.user.manage']
  session.pageActions = { 'system-users': ['system.users.create'] }
  const wrapper = mount(ActionGate, {
    props: { capability: 'iam.user.manage', pageCode: 'system-users', actionKey: 'system.users.update' },
    slots: { default: '<button>编辑</button>' },
  })
  expect(wrapper.find('button').exists()).toBe(false)
})

it('allows a hidden-menu deep link but denies a disabled page', async () => {
  const session = useSessionStore()
  session.$patch({ status: 'authenticated', capabilities: ['iam.user.read'], principal: { userId: 1 } as never })
  session.accessiblePages = normalisePermissionsProjection({ accessible_pages: [
    { page_code: 'system-users', path: '/system/users', state: 'ACTIVE', menu_visible: false },
    { page_code: 'system-roles', path: '/system/roles', state: 'DISABLED', menu_visible: true },
  ] }).accessible_pages
  expect(session.navigation.flatMap((menu) => menu.children).map((page) => page.path)).not.toContain('/system/users')
  const active = router.resolve('/system/users')
  const disabled = router.resolve('/system/roles')
  expect(await pageAccessGuard({ ...active, name: active.name ?? 'system-users' } as never, session)).toBe(true)
  expect(await pageAccessGuard({ ...disabled, name: disabled.name ?? 'system-roles' } as never, session)).toMatchObject({ name: 'forbidden' })
})
