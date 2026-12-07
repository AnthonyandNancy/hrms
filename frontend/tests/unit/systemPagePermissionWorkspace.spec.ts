import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'
import router from '@/router'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { grantUi } from './helpers/uiPermissionFixture'
import SystemPagesPage from '@/modules/platform/pages/SystemPagesPage.vue'
import SystemPermissionsPage from '@/modules/platform/pages/SystemPermissionsPage.vue'
import SystemPagePermissionWorkspace from '@/modules/platform/pages/SystemPagePermissionWorkspace.vue'

describe('shared page and permission workspace', () => {
  it('keeps the pages and permission entry routes on one workspace component', async () => {
    const { PAGE_COMPONENTS } = await import('@/modules/platform/pages')
    const [pageRoute, permissionRoute] = await Promise.all([
      PAGE_COMPONENTS['system/system-pages'](),
      PAGE_COMPONENTS['system/system-permissions'](),
    ])

    expect(pageRoute.default).toBe(SystemPagePermissionWorkspace)
    const wrapper = mount(permissionRoute.default, {
      global: { components: { UiPermissionGate }, stubs: { SystemPagePermissionWorkspace: true } },
    })
    expect(wrapper.findComponent(SystemPagePermissionWorkspace).exists()).toBe(true)
    wrapper.unmount()
  })

  it('keeps page-only relation access under the pages identity and hides permission CRUD', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    useSessionStore().$patch({
      status: 'authenticated',
      principal: {
        userId: 7,
        employmentId: null,
        displayName: '合成管理员',
        email: 'admin@example.test',
        employmentNo: '',
        jobTitle: '',
        orgName: '',
        initials: '合',
        isPrivileged: false,
        hasMfa: true,
        authVersion: 1,
        tenantTimezone: 'Asia/Shanghai',
      },
      capabilities: ['iam.page.read', 'iam.permission.read', 'iam.page.bind-permission'],
      accessiblePages: [{
        page_code: 'system-pages',
        path: '/system/pages',
        state: 'ACTIVE',
        menu_visible: true,
        required_capability: 'iam.page.read',
        menu_group: '系统管理',
        menu_label: '页面管理',
      }],
      pageActions: { 'system-pages': ['system.pages.configure-permissions'] },
    })
    await router.replace('/system/pages')

    grantUi('platform.system-pages', ["read","create","update","publish","deactivate"])

    const wrapper = mount(SystemPagePermissionWorkspace, {
      global: {
        components: { UiPermissionGate }, plugins: [pinia, ElementPlus, router],
        stubs: { SystemPagesPage: true, SystemPermissionsPage: true },
      },
    })

    expect(wrapper.findComponent(SystemPagesPage).exists()).toBe(true)
    expect(wrapper.findComponent(SystemPermissionsPage).exists()).toBe(false)
    const pages = wrapper.findComponent(SystemPagesPage)
    expect(pages.props('showRelatedPermissions')).toBe(true)
    const selection = { code: 'hr-employees', name: '员工列表', catalogVersion: 12 }
    pages.vm.$emit('show-related-permissions', selection)
    await wrapper.vm.$nextTick()
    const permissions = wrapper.findComponent(SystemPermissionsPage)
    expect(permissions.props('relatedPage')).toEqual(selection)
    expect(permissions.props('canViewAll')).toBe(false)
    permissions.vm.$emit('clear-related-page')
    await wrapper.vm.$nextTick()
    expect(permissions.exists()).toBe(false)
    expect(wrapper.get('[data-testid="system-page-permission-workspace"]').text()).toContain('页面与权限')
    expect(wrapper.get('h1').classes()).toContain('visually-hidden')
    expect(wrapper.get('h1').text()).toBe('页面与权限')
    wrapper.unmount()
  })

  it('loads the permission area from its own page identity when the page identity is absent', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    useSessionStore().$patch({
      status: 'authenticated',
      capabilities: ['iam.page.read', 'iam.permission.read'],
      accessiblePages: [{
        page_code: 'system-permissions',
        path: '/system/permissions',
        state: 'ACTIVE',
        menu_visible: true,
        required_capability: 'iam.permission.read',
        menu_group: '系统管理',
        menu_label: '权限管理',
      }],
      pageActions: { 'system-permissions': ['system.permissions.create'] },
    })
    await router.replace('/system/permissions')

    useSessionStore().$patch({
      uiBusinessPermissions: [
        { permission_key: 'platform.system-pages', page_code: 'system-pages', operations: ['read', 'create', 'update', 'publish', 'deactivate'] },
        { permission_key: 'platform.system-permissions', page_code: 'system-permissions', operations: ['read', 'create'] },
      ],
    })

    const wrapper = mount(SystemPagePermissionWorkspace, {
      global: {
        components: { UiPermissionGate }, plugins: [pinia, ElementPlus, router],
        stubs: { SystemPagesPage: true, SystemPermissionsPage: true },
      },
    })

    expect(wrapper.findComponent(SystemPagesPage).exists()).toBe(false)
    expect(wrapper.findComponent(SystemPermissionsPage).exists()).toBe(true)
    wrapper.unmount()
  })
})
