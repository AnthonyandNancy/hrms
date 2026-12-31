import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent, nextTick } from 'vue'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import NotificationsPage from '@/modules/platform/pages/NotificationsPage.vue'
import SystemAuditPage from '@/modules/platform/pages/SystemAuditPage.vue'
import DataTable from '@/components/DataTable.vue'
import { listNotificationDeliveries, listNotificationTemplates } from '@/modules/platform/api/notifications'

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

const OverlayStub = defineComponent({
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue', 'close'],
  template: `<div v-if="modelValue" class="el-overlay-stub" role="dialog">
    <h2>{{ title }}</h2>
    <slot />
    <slot name="footer" />
  </div>`,
})

const SelectStub = {
  name: 'ElSelect',
  props: { modelValue: { type: [String, Number], default: null }, remoteMethod: Function, loading: Boolean, disabled: Boolean },
  emits: ['update:modelValue', 'visible-change'],
  template: '<div><slot /><slot name="footer" /></div>',
}

function pickerOf(wrapper: VueWrapper, testId: string) {
  const picker = wrapper.findAllComponents(SelectStub).find(component => component.attributes('data-testid') === testId)
  if (!picker) throw new Error('Missing notification picker: ' + testId)
  return picker
}

function listResponse(items: unknown[], overrides: Record<string, unknown> = {}) {
  return { items, page: 1, page_size: 20, total: items.length, ...overrides }
}

function inboxNotification(overrides: Record<string, unknown> = {}) {
  return {
    id: 9,
    type: 'NOTICE_PUBLISHED',
    payload: { notice_id: 42, requires_ack: false },
    read: false,
    valid: true,
    invalidReason: null,
    createdAt: '2026-11-27T01:00:00Z',
    ...overrides,
  }
}

function auditEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    user_id: 15,
    event_type: 'login.succeeded',
    result: 'SUCCESS',
    metadata: { method: 'PASSWORD', session_id: 'sess-1' },
    request_id: 'req-audit-1',
    occurred_at: '2026-11-27T01:00:00Z',
    ...overrides,
  }
}

function mountPage(
  component: object,
  capabilities: string[],
  options: Record<string, unknown> = {},
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities,
    pageActions: { notifications: ['engagementNotificationsRead'] },
  })
  useSessionStore().uiBusinessPermissions = [{ permission_key: 'platform.audit', page_code: 'system-audit', operations: ['read', 'export'] }]

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/notifications', name: 'notifications', component: { template: '<div />' } },
      { path: '/system/audit', name: 'system-audit', component: { template: '<div />' } },
      { path: '/notices', name: 'notices', component: { template: '<div />' } },
      { path: '/workflow/cases/:id', name: 'workflow-case-detail', component: { template: '<div />' } },
    ],
  })

  return router.push('/notifications').then(() => router.isReady()).then(() =>
    mount(component, {
      global: {
        plugins: [pinia, router, ElementPlus],
        stubs: {
          'el-dialog': OverlayStub,
          'el-drawer': OverlayStub,
          'el-select': SelectStub,
          'el-option': true,
          teleport: true,
        },
      },
      ...options,
    }),
  )
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.put.mockReset()
  resource.patch.mockReset()
  resource.delete.mockReset()
})

  it('hides the audit export when only the audit entry is granted', async () => {
    resource.get.mockResolvedValue(listResponse([]))
    const wrapper = await mountPage(SystemAuditPage, ['iam.audit.read'])
    useSessionStore().uiBusinessPermissions = [{ permission_key: 'platform.audit', page_code: 'system-audit', operations: ['read'] }]
    await flushPromises()
    expect(wrapper.find('[data-testid="audit-export"]').exists()).toBe(false)
    wrapper.unmount()
  })

describe('notification center workspace', () => {
  it('does not put an old delivery retry failure into the selected template table', async () => {
    let failRetry!: (reason: unknown) => void
    const delivery = { id: 15, template_code: 'SYNTHETIC_TEMPLATE', recipient_user_id: 7, channel: 'IN_APP', status: 'FAILED', attempts: 1, last_error: null, sent_at: null }
    const template = { id: 5, code: delivery.template_code, channel: 'IN_APP', subject: '合成模板', body: '合成正文', version: 1, active: true }
    resource.get.mockImplementation((url: string) => Promise.resolve(url === '/v1/engagement/notifications' ? [] : listResponse(url === '/v1/notification-templates' ? [template] : [delivery])))
    resource.post.mockImplementation(() => new Promise((_, reject) => { failRetry = reject }))
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.delivery.manage', 'notification.template.manage'])
    useSessionStore().$patch({ uiBusinessPermissions: [
      { permission_key: 'platform.notification.delivery', page_code: 'notifications', operations: ['read', 'update'] },
      { permission_key: 'platform.notification.template', page_code: 'notifications', operations: ['read'] },
    ], pageActions: { notifications: ['notifications.delivery.retry'] } })
    await flushPromises()
    await wrapper.get('[data-testid="notification-view-deliveries"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="notification-delivery-retry-15"]').trigger('click')
    await wrapper.get('[data-testid="notification-view-templates"]').trigger('click')
    await flushPromises()
    failRetry(new ApiError('INTERNAL', 'Synthetic retry unavailable', { status: 503 }))
    await flushPromises()
    expect(wrapper.getComponent(DataTable).props('error')).toBeNull()
    expect(wrapper.getComponent(DataTable).props('rows')).toEqual([expect.objectContaining({ id: 5 })])
    wrapper.unmount()
  })

  it('dispatches scalar variables and reuses the complete command after failure until an explicit new dispatch', async () => {
    const template = { id: 5, code: 'SYNTHETIC_TEMPLATE', channel: 'IN_APP', subject: '合成', body: '合成', version: 1, active: true }
    const delivery = { id: 15, template_code: template.code, recipient_user_id: 7, channel: 'IN_APP', status: 'SENT', attempts: 1, last_error: null, sent_at: null }
    resource.get.mockImplementation((url: string) => Promise.resolve(url === '/v1/engagement/notifications' ? [] : listResponse(
      url === '/v1/notification-templates' ? [template] : url === '/v1/users' ? [{ id: 7, display_name: '合成收件人' }] : [],
    )))
    resource.post.mockRejectedValueOnce(new ApiError('INTERNAL', 'Synthetic unavailable', { status: 503 })).mockResolvedValue(delivery)
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.delivery.manage', 'notification.template.manage', 'iam.user.read'])
    useSessionStore().$patch({ uiBusinessPermissions: [
      { permission_key: 'platform.notification.delivery', page_code: 'notifications', operations: ['read', 'create'] },
      { permission_key: 'platform.notification.template', page_code: 'notifications', operations: ['read'] },
    ], pageActions: { notifications: ['notifications.delivery.dispatch'] } })
    await flushPromises()
    await wrapper.get('[data-testid="notification-view-deliveries"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="notification-dispatch-open"]').trigger('click')
    await flushPromises()
    expect(resource.get.mock.calls.some(([url]) => url === '/v1/users' || url === '/v1/notification-templates')).toBe(false)
    const templatePicker = pickerOf(wrapper, 'notification-dispatch-template')
    templatePicker.vm.$emit('visible-change', true)
    await flushPromises()
    expect(resource.get).toHaveBeenCalledWith('/v1/notification-templates', { page: 1, page_size: 100 })
    templatePicker.vm.$emit('update:modelValue', template.code)
    const recipientPicker = pickerOf(wrapper, 'notification-dispatch-recipient')
    recipientPicker.vm.$emit('visible-change', true)
    await flushPromises()
    expect(resource.get).toHaveBeenCalledWith('/v1/users', { q: '', status: 'ACTIVE', page: 1, page_size: 100 })
    recipientPicker.vm.$emit('update:modelValue', 7)
    await wrapper.findAll('button').find(button => button.text() === '添加变量')!.trigger('click')
    const variableInputs = wrapper.findAll('.form-dialog__body input')
    await variableInputs[0]!.setValue('person')
    await variableInputs[1]!.setValue('合成')
    await wrapper.get('.form-dialog__footer .el-button--primary').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith('/v1/notifications/dispatch', {
      event_key: expect.any(String), template_code: template.code, recipient_user_id: 7, variables: { person: '合成' },
    }, { idempotencyKey: expect.any(String) })
    await wrapper.get('.form-dialog__footer .el-button--primary').trigger('click')
    await flushPromises()
    expect(resource.post.mock.calls[1]).toEqual(resource.post.mock.calls[0])
    await wrapper.get('[data-testid="notification-dispatch-open"]').trigger('click')
    await flushPromises()
    pickerOf(wrapper, 'notification-dispatch-template').vm.$emit('update:modelValue', template.code)
    pickerOf(wrapper, 'notification-dispatch-recipient').vm.$emit('update:modelValue', 7)
    await wrapper.get('.form-dialog__footer .el-button--primary').trigger('click')
    await flushPromises()
    expect(resource.post.mock.calls[2]?.[1]?.event_key).not.toBe(resource.post.mock.calls[0]?.[1]?.event_key)
    expect(resource.post.mock.calls[2]?.[2]?.idempotencyKey).not.toBe(resource.post.mock.calls[0]?.[2]?.idempotencyKey)
    wrapper.unmount()
  })

  it('keeps a dispatch recipient picker disabled without IAM read and never requests its directory', async () => {
    resource.get.mockImplementation((url: string) => Promise.resolve(url === '/v1/engagement/notifications' ? [] : listResponse([])))
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.delivery.manage'])
    useSessionStore().$patch({ uiBusinessPermissions: [{ permission_key: 'platform.notification.delivery', page_code: 'notifications', operations: ['read', 'create'] }], pageActions: { notifications: ['notifications.delivery.dispatch'] } })
    await flushPromises()
    await wrapper.get('[data-testid="notification-view-deliveries"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="notification-dispatch-open"]').trigger('click')
    await flushPromises()
    const picker = pickerOf(wrapper, 'notification-dispatch-recipient')
    expect(picker.props('disabled')).toBe(true)
    picker.vm.$emit('visible-change', true)
    await flushPromises()
    expect(resource.get.mock.calls.some(([url]) => url === '/v1/users')).toBe(false)
    wrapper.unmount()
  })

  it('rejects malformed required delivery values and a nonpositive template version', async () => {
    const delivery = { id: 1, template_code: 'SYNTHETIC', recipient_user_id: 7, channel: 'IN_APP', status: 'FAILED', attempts: 1, last_error: null, sent_at: null }
    for (const invalid of [{ attempts: -1 }, { last_error: {} }, { last_error: undefined }, { sent_at: undefined }]) {
      resource.get.mockResolvedValue(listResponse([{ ...delivery, ...invalid }]))
      await expect(listNotificationDeliveries({ page: 1, pageSize: 20 })).rejects.toBeInstanceOf(ApiError)
    }
    resource.get.mockResolvedValue(listResponse([{ id: 1, code: 'SYNTHETIC', channel: 'IN_APP', subject: '合成', body: '合成', version: 0, active: true }]))
    await expect(listNotificationTemplates({ page: 1, pageSize: 20 })).rejects.toBeInstanceOf(ApiError)
  })

  it('decodes an unconfigured delivery without widening the template channel contract', async () => {
    const delivery = {
      id: 49,
      template_code: 'IN_APP_UNCONFIGURED',
      recipient_user_id: 7,
      channel: 'UNCONFIGURED',
      status: 'FAILED',
      attempts: 1,
      last_error: 'NO_PROVIDER_CONFIGURED',
      sent_at: null,
    }
    resource.get.mockResolvedValue(listResponse([delivery]))
    await expect(listNotificationDeliveries({ page: 1, pageSize: 20 })).resolves.toEqual({
      items: [expect.objectContaining({
        channel: 'UNCONFIGURED',
        status: 'FAILED',
        lastError: 'NO_PROVIDER_CONFIGURED',
      })],
      page: 1,
      pageSize: 20,
      total: 1,
    })

    resource.get.mockResolvedValue(listResponse([{
      id: 1,
      code: 'SYNTHETIC',
      channel: 'UNCONFIGURED',
      subject: '合成',
      body: '合成',
      version: 1,
      active: true,
    }]))
    await expect(listNotificationTemplates({ page: 1, pageSize: 20 })).rejects.toBeInstanceOf(ApiError)
  })

  it('discards an older authorization page response after a later page completes', async () => {
    let finishOlder!: (value: unknown) => void
    resource.get.mockImplementation((url: string, params?: { page: number }) => {
      if (url !== '/v1/auth/events') return Promise.resolve(listResponse([]))
      if (params?.page === 1) return new Promise(resolve => { finishOlder = resolve })
      return Promise.resolve(listResponse([auditEvent({ id: 22 })], { page: 2, total: 40 }))
    })
    const wrapper = await mountPage(SystemAuditPage, ['iam.audit.read'])
    await flushPromises()
    await wrapper.get('[data-testid="audit-authorization-events-toggle"]').trigger('click')
    await flushPromises()
    wrapper.getComponent(DataTable).vm.$emit('update:page', 2)
    await flushPromises()
    finishOlder(listResponse([auditEvent({ id: 11 })], { total: 40 }))
    await flushPromises()
    expect(wrapper.getComponent(DataTable).props('rows')).toEqual([expect.objectContaining({ id: 22 })])
    wrapper.unmount()
  })

  it('creates a template through the registered API and does not request the account directory on mount', async () => {
    resource.get.mockImplementation((url: string) => Promise.resolve(url === '/v1/engagement/notifications' ? [] : listResponse([])))
    resource.post.mockResolvedValue({ id: 2, code: 'SYNTHETIC_TEMPLATE', channel: 'IN_APP', subject: '合成通知', body: '合成正文', version: 1, active: true })
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.template.manage', 'iam.user.read'])
    useSessionStore().$patch({ uiBusinessPermissions: [
      { permission_key: 'platform.notification.template', page_code: 'notifications', operations: ['read', 'create'] },
    ], pageActions: { notifications: ['notifications.template.create'] } })
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(1)
    await wrapper.get('[data-testid="notification-view-templates"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="notification-template-open"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="notification-template-code"]').setValue('SYNTHETIC_TEMPLATE')
    await wrapper.get('[data-testid="notification-template-subject"]').setValue('合成通知')
    await wrapper.get('[data-testid="notification-template-body"]').setValue('合成正文')
    await wrapper.get('.form-dialog__footer .el-button--primary').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith('/v1/notification-templates', {
      code: 'SYNTHETIC_TEMPLATE', channel: 'IN_APP', subject: '合成通知', body: '合成正文',
    }, { idempotencyKey: expect.any(String) })
    expect(resource.get.mock.calls.some(([url]) => url === '/v1/users')).toBe(false)
    wrapper.unmount()
  })

  it('does not turn a malformed management envelope into an empty success', async () => {
    resource.get.mockImplementation((url: string) => Promise.resolve(url === '/v1/engagement/notifications' ? [] : { items: [] }))
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.delivery.manage'])
    useSessionStore().uiBusinessPermissions = [{ permission_key: 'platform.notification.delivery', page_code: 'notifications', operations: ['read'] }]
    await flushPromises()
    await wrapper.get('[data-testid="notification-view-deliveries"]').trigger('click')
    await flushPromises()
    const management = wrapper.get('[data-testid="notification-delivery-management"]')
    expect(management.get('[role="alert"]').text()).toContain('通知数据格式与当前页面版本不一致（当前页）')
    expect(management.text()).not.toContain('共 0 条')
    expect(management.text()).not.toContain('没有匹配的投递记录')
    wrapper.unmount()
  })

  it('shows an unconfigured failed delivery as real ledger data', async () => {
    const delivery = {
      id: 49,
      template_code: 'IN_APP_UNCONFIGURED',
      recipient_user_id: 7,
      channel: 'UNCONFIGURED',
      status: 'FAILED',
      attempts: 1,
      last_error: 'NO_PROVIDER_CONFIGURED',
      sent_at: null,
    }
    resource.get.mockImplementation((url: string) => Promise.resolve(
      url === '/v1/engagement/notifications' ? [] : listResponse([delivery], { total: 49 }),
    ))
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.delivery.manage'])
    useSessionStore().uiBusinessPermissions = [{ permission_key: 'platform.notification.delivery', page_code: 'notifications', operations: ['read'] }]
    await flushPromises()
    await wrapper.get('[data-testid="notification-view-deliveries"]').trigger('click')
    await flushPromises()

    const row = wrapper.get('[data-testid="notification-delivery-49"]')
    expect(row.text()).toContain('未配置渠道')
    expect(row.text()).toContain('失败')
    expect(row.text()).toContain('NO_PROVIDER_CONFIGURED')
    expect(wrapper.find('[data-testid="notification-delivery-management"] [role="alert"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps contract diagnostics actionable without reporting an unknown total as zero', async () => {
    const malformed = {
      id: 49,
      template_code: 'IN_APP_UNCONFIGURED',
      recipient_user_id: 7,
      channel: 'SYNTHETIC_UNKNOWN_CHANNEL',
      status: 'FAILED',
      attempts: 1,
      last_error: 'NO_PROVIDER_CONFIGURED',
      sent_at: null,
    }
    resource.get.mockImplementation((url: string) => Promise.resolve(
      url === '/v1/engagement/notifications' ? [] : listResponse([malformed], { total: 49 }),
    ))
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.delivery.manage'])
    useSessionStore().uiBusinessPermissions = [{ permission_key: 'platform.notification.delivery', page_code: 'notifications', operations: ['read'] }]
    await flushPromises()
    await wrapper.get('[data-testid="notification-view-deliveries"]').trigger('click')
    await flushPromises()

    const management = wrapper.get('[data-testid="notification-delivery-management"]')
    expect(management.get('[role="alert"]').text()).toContain('通知数据格式与当前页面版本不一致（通知渠道）')
    expect(management.text()).not.toContain('共 0 条')
    expect(management.text()).not.toContain('没有匹配的投递记录')
    wrapper.unmount()
  })

  it('hides management areas and issues no management request without both precise UI and capability grants', async () => {
    resource.get.mockResolvedValue([])
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.delivery.manage', 'notification.template.manage'])
    await flushPromises()
    expect(wrapper.find('[data-testid="notification-view-deliveries"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notification-view-templates"]').exists()).toBe(false)
    expect(resource.get.mock.calls.map(([url]) => url)).toEqual(['/v1/engagement/notifications'])
    useSessionStore().$patch({ capabilities: ['notification.read'], uiBusinessPermissions: [
      { permission_key: 'platform.notification.delivery', page_code: 'notifications', operations: ['read', 'update'] },
      { permission_key: 'platform.notification.template', page_code: 'notifications', operations: ['read', 'create'] },
    ] })
    await flushPromises()
    expect(wrapper.find('[data-testid="notification-view-deliveries"]').exists()).toBe(false)
    expect(resource.get).toHaveBeenCalledTimes(1)
  })

  it('discards an older delivery page response after a newer page has completed', async () => {
    let finishOlder!: (value: unknown) => void
    const delivery = (id: number) => ({ id, template_code: 'SYNTHETIC', recipient_user_id: 7, channel: 'IN_APP', status: 'SENT', attempts: 1, last_error: null, sent_at: null })
    resource.get.mockImplementation((url: string, params?: { page: number }) => {
      if (url === '/v1/engagement/notifications') return Promise.resolve([])
      if (params?.page === 1) return new Promise(resolve => { finishOlder = resolve })
      return Promise.resolve(listResponse([delivery(22)], { page: 2, total: 40 }))
    })
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.delivery.manage'])
    useSessionStore().uiBusinessPermissions = [{ permission_key: 'platform.notification.delivery', page_code: 'notifications', operations: ['read'] }]
    await flushPromises()
    await wrapper.get('[data-testid="notification-view-deliveries"]').trigger('click')
    await flushPromises()
    wrapper.findComponent(DataTable).vm.$emit('update:page', 2)
    await flushPromises()
    finishOlder(listResponse([delivery(11)], { total: 40 }))
    await flushPromises()
    expect(wrapper.findComponent(DataTable).props('rows')).toEqual([expect.objectContaining({ id: 22 })])
    wrapper.unmount()
  })

  it('cancels a pending recipient search when its dispatch dialog closes', async () => {
    resource.get.mockImplementation((url: string) => Promise.resolve(url === '/v1/engagement/notifications' ? [] : listResponse([])))
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.delivery.manage', 'iam.user.read'])
    useSessionStore().$patch({ uiBusinessPermissions: [{ permission_key: 'platform.notification.delivery', page_code: 'notifications', operations: ['read', 'create'] }], pageActions: { notifications: ['notifications.delivery.dispatch'] } })
    await flushPromises()
    await wrapper.get('[data-testid="notification-view-deliveries"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="notification-dispatch-open"]').trigger('click')
    await flushPromises()
    const picker = pickerOf(wrapper, 'notification-dispatch-recipient')
    const remote = picker.props('remoteMethod') as (q: string) => void
    remote('synthetic')
    await wrapper.get('.form-dialog__footer .el-button').trigger('click')
    await new Promise(resolve => setTimeout(resolve, 300))
    await flushPromises()
    expect(resource.get.mock.calls.some(([url]) => url === '/v1/users')).toBe(false)
    wrapper.unmount()
  })

  it('loads the selected delivery area and retries a real failed delivery, never the inbox', async () => {
    const delivery = { id: 15, delivery_id: 15, template_code: 'SYNTHETIC', recipient_user_id: 7, channel: 'IN_APP', status: 'FAILED', attempts: 1, last_error: 'Synthetic unavailable', sent_at: null }
    resource.get.mockImplementation((url: string) => Promise.resolve(url === '/v1/engagement/notifications' ? [] : listResponse([delivery])))
    resource.post.mockResolvedValue({ ...delivery, status: 'SENT', attempts: 2 })
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.delivery.manage'])
    useSessionStore().$patch({ uiBusinessPermissions: [
      { permission_key: 'platform.notification.delivery', page_code: 'notifications', operations: ['read', 'update'] },
    ], pageActions: { notifications: ['notifications.delivery.retry', 'engagementNotificationsRead'] } })
    await flushPromises()
    expect(resource.get).toHaveBeenCalledTimes(1)
    await wrapper.get('[data-testid="notification-view-deliveries"]').trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledWith('/v1/notifications/deliveries', { page: 1, page_size: 20 })
    await wrapper.get('[data-testid="notification-delivery-retry-15"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith('/v1/notifications/deliveries/15/retry', {}, { idempotencyKey: expect.any(String) })
    expect(resource.get.mock.calls.filter(([url]) => url === '/v1/engagement/notifications')).toHaveLength(1)
    expect(resource.get.mock.calls.filter(([url]) => url === '/v1/notifications/deliveries')).toHaveLength(2)
  })

  it('keeps a failed delivery retry key stable and hides SENT retry', async () => {
    resource.get.mockImplementation((url: string) => Promise.resolve(url === '/v1/engagement/notifications' ? [] : listResponse([
      { id: 15, template_code: 'SYNTHETIC', recipient_user_id: 7, channel: 'IN_APP', status: 'FAILED', attempts: 1, last_error: null, sent_at: null },
      { id: 16, template_code: 'SYNTHETIC', recipient_user_id: 7, channel: 'IN_APP', status: 'SENT', attempts: 1, last_error: null, sent_at: '2026-12-29T00:00:00Z' },
    ])))
    resource.post.mockRejectedValue(new ApiError('INTERNAL', 'Synthetic failure', { status: 500 }))
    const wrapper = await mountPage(NotificationsPage, ['notification.read', 'notification.delivery.manage'])
    useSessionStore().$patch({ uiBusinessPermissions: [{ permission_key: 'platform.notification.delivery', page_code: 'notifications', operations: ['read', 'update'] }], pageActions: { notifications: ['notifications.delivery.retry'] } })
    await flushPromises()
    await wrapper.get('[data-testid="notification-view-deliveries"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="notification-delivery-retry-16"]').exists()).toBe(false)
    await wrapper.get('[data-testid="notification-delivery-retry-15"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="notification-delivery-retry-15"]').trigger('click')
    await flushPromises()
    expect(resource.post.mock.calls[0]?.[2]).toEqual(resource.post.mock.calls[1]?.[2])
  })

  it('reads access review and authorization events only after expansion', async () => {
    resource.get.mockImplementation((url: string) => Promise.resolve(url === '/v1/access-review'
      ? { generated_at: '2026-12-29T00:00:00Z', unused_high_risk_bindings: [], sod_risks: [] }
      : listResponse(url === '/v1/auth/events' ? [auditEvent()] : [])))
    const wrapper = await mountPage(SystemAuditPage, ['iam.audit.read'])
    await flushPromises()
    expect(resource.get.mock.calls.some(([url]) => ['/v1/access-review', '/v1/auth/events'].includes(url))).toBe(false)
    await wrapper.get('[data-testid="audit-access-review-toggle"]').trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledWith('/v1/access-review')
    expect(wrapper.get('[data-testid="audit-access-review"]').text()).toContain('高风险绑定')
    await wrapper.get('[data-testid="audit-authorization-events-toggle"]').trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledWith('/v1/auth/events', { page: 1, page_size: 20 })
  })

  it('lists the caller inbox with Chinese type, time and read state, and marks one notification read', async () => {
    resource.get.mockResolvedValue([
      inboxNotification(),
      inboxNotification({ id: 10, type: 'APPROVAL_PENDING', payload: { case_id: 71 }, read: true, createdAt: '2026-11-26T01:00:00Z' }),
    ])
    resource.post.mockResolvedValue(inboxNotification({ read: true }))

    const wrapper = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()

    expect(wrapper.find('[data-testid="notifications-page"]').exists()).toBe(true)
    const first = wrapper.get('[data-testid="notification-row-9"]')
    expect(first.text()).toContain('公告发布')
    expect(first.text()).toContain('2026-11-27')
    expect(first.text()).toContain('未读')
    expect(first.text()).not.toContain('NOTICE_PUBLISHED')
    expect(wrapper.get('[data-testid="notification-row-10"]').text()).toContain('已读')
    expect(wrapper.find('[data-testid="notification-mark-all-read"]').exists()).toBe(true)

    await wrapper.get('[data-testid="notification-mark-read-9"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notifications/9/read',
      {},
      { idempotencyKey: 'notification-read-9' },
    )
    expect(wrapper.get('[data-testid="notification-row-9"]').text()).toContain('已读')
  })

  it('marks only valid unread notifications through the existing per-item API and keeps invalid history', async () => {
    resource.get.mockResolvedValue([
      inboxNotification(),
      inboxNotification({ id: 10, type: 'APPROVAL_PENDING', payload: { case_id: 71 } }),
      inboxNotification({ id: 11, read: true }),
      inboxNotification({ id: 31, valid: false, payload: {}, invalidReason: '公告已过期，原通知内容不可查看。' }),
      inboxNotification({ id: 32, read: true, valid: false, payload: {}, invalidReason: '公告已撤回，原通知内容不可查看。' }),
    ])
    resource.post
      .mockResolvedValueOnce(inboxNotification({ read: true }))
      .mockResolvedValueOnce(inboxNotification({ id: 10, type: 'APPROVAL_PENDING', payload: { case_id: 71 }, read: true }))

    const wrapper = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()

    expect(wrapper.text()).toContain('未读 2 条 · 共 5 条')
    const channelNote = wrapper.get('[data-testid="notification-channel-unavailable"]')
    expect(channelNote.text()).toContain('暂不可用')
    expect(wrapper.find('[data-testid="notification-channel-toggle"]').exists()).toBe(false)

    await wrapper.get('[data-testid="notification-mark-all-read"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledTimes(2)
    expect(resource.post).toHaveBeenNthCalledWith(
      1,
      '/v1/engagement/notifications/9/read',
      {},
      { idempotencyKey: 'notification-read-9' },
    )
    expect(resource.post).toHaveBeenNthCalledWith(
      2,
      '/v1/engagement/notifications/10/read',
      {},
      { idempotencyKey: 'notification-read-10' },
    )
    expect(wrapper.find('[data-testid="notification-unread-9"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notification-unread-10"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('未读 0 条 · 共 5 条')
    expect(wrapper.findAll('[data-testid^="notification-row-"]')).toHaveLength(5)
    expect(wrapper.get('[data-testid="notification-row-11"]').text()).toContain('已读')
    for (const id of [31, 32]) {
      expect(wrapper.get(`[data-testid="notification-row-${id}"]`).text()).toContain('已失效')
      expect(wrapper.find(`[data-testid="notification-mark-read-${id}"]`).exists()).toBe(false)
    }
    expect(wrapper.find('[data-testid="notification-mark-all-read"]').exists()).toBe(false)
  })

  it('reuses the same command key when a failed single read is retried', async () => {
    resource.get.mockResolvedValue([inboxNotification({ id: 9 })])
    resource.post
      .mockRejectedValueOnce(new ApiError('INTERNAL', 'Internal error.', { status: 500 }))
      .mockResolvedValueOnce(inboxNotification({ id: 9, read: true }))

    const wrapper = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()

    await wrapper.get('[data-testid="notification-mark-read-9"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="notification-row-9"]').text()).toContain('未读')

    await wrapper.get('[data-testid="notification-mark-read-9"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledTimes(2)
    expect(resource.post.mock.calls[0]?.[2]).toEqual({ idempotencyKey: 'notification-read-9' })
    expect(resource.post.mock.calls[1]?.[2]).toEqual(resource.post.mock.calls[0]?.[2])
    expect(wrapper.get('[data-testid="notification-row-9"]').text()).toContain('已读')
  })

  it('keeps a single notification unread when the read command is rejected by the contract', async () => {
    resource.get.mockResolvedValue([inboxNotification({ id: 9 })])
    resource.post.mockRejectedValueOnce(new ApiError('VALIDATION_FAILED', 'A valid Idempotency-Key header is required.', { status: 422 }))

    const wrapper = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()

    await wrapper.get('[data-testid="notification-mark-read-9"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="notification-row-9"]').text()).toContain('未读')
    expect(wrapper.get('[data-testid="notification-action-error"]').text()).not.toBe('')
    expect(wrapper.find('[data-testid="notification-action-message"]').exists()).toBe(false)
  })

  it('stops mark-all without hiding unread rows when the first read command is rejected by the contract', async () => {
    resource.get.mockResolvedValue([
      inboxNotification({ id: 9 }),
      inboxNotification({ id: 10 }),
    ])
    resource.post.mockRejectedValueOnce(new ApiError('VALIDATION_FAILED', 'A valid Idempotency-Key header is required.', { status: 422 }))

    const wrapper = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()

    await wrapper.get('[data-testid="notification-mark-all-read"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="notification-row-9"]').text()).toContain('未读')
    expect(wrapper.get('[data-testid="notification-row-10"]').text()).toContain('未读')
    expect(wrapper.get('[data-testid="notification-partial"]').text()).toContain('全部标记已读未完成')
    expect(wrapper.get('[data-testid="notification-action-error"]').text()).not.toBe('')
  })

  it('does not start mark-all while a single read command is still pending', async () => {
    resource.get.mockResolvedValue([
      inboxNotification({ id: 9 }),
      inboxNotification({ id: 10 }),
    ])
    let resolveRead!: (value: unknown) => void
    resource.post.mockReturnValue(new Promise((resolve) => {
      resolveRead = resolve
    }))

    const wrapper = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()

    await wrapper.get('[data-testid="notification-mark-read-9"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="notification-mark-all-read"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledTimes(1)
    expect(resource.post.mock.calls[0]?.[0]).toBe('/v1/engagement/notifications/9/read')

    resolveRead(inboxNotification({ id: 9, read: true }))
    await flushPromises()
    expect(wrapper.get('[data-testid="notification-row-9"]').text()).toContain('已读')
  })

  it('continues mark-all when the current notification became invalid before the read command', async () => {
    resource.get.mockResolvedValue([
      inboxNotification({ id: 9 }),
      inboxNotification({ id: 10 }),
    ])
    resource.post
      .mockRejectedValueOnce(new ApiError('NOT_FOUND', 'Notification is no longer available.', { status: 404 }))
      .mockResolvedValueOnce(inboxNotification({ id: 10, read: true }))

    const wrapper = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()
    await wrapper.get('[data-testid="notification-mark-all-read"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="notification-row-9"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="notification-row-10"]').text()).toContain('已读')
    expect(wrapper.text()).toContain('未读 0 条 · 共 1 条')
    expect(wrapper.find('[data-testid="notification-partial"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="notification-action-message"]').text()).toContain('移除 1 条失效通知')
  })

  it('stops mark-all on authorization failure without hiding the remaining notification', async () => {
    resource.get.mockResolvedValue([
      inboxNotification({ id: 9 }),
      inboxNotification({ id: 10 }),
    ])
    resource.post.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Forbidden.', { status: 403 }))

    const wrapper = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()
    await wrapper.get('[data-testid="notification-mark-all-read"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="notification-row-9"]').text()).toContain('未读')
    expect(wrapper.get('[data-testid="notification-row-10"]').text()).toContain('未读')
    expect(wrapper.find('[data-testid="notification-partial"]').exists()).toBe(true)
  })

  it('renders a live-invalid notification without a payload or mark-read action', async () => {
    resource.get.mockResolvedValue([
      inboxNotification({
        id: 31,
        payload: {},
        valid: false,
        invalidReason: '公告已撤回、过期或不再属于有效受众，原通知内容不可查看。',
      }),
    ])

    const wrapper = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()

    expect(wrapper.find('[data-testid="notification-invalid-31"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="notification-row-31"]').classes()).not.toContain('notification-row--unread')
    expect(wrapper.get('[data-testid="notification-summary-31"]').text()).toContain('原通知内容不可查看')
    expect(wrapper.find('[data-testid="notification-mark-read-31"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notification-mark-all-read"]').exists()).toBe(false)
  })

  it('renders loading, empty, error, forbidden and partial states without fabricated rows', async () => {
    resource.get.mockReturnValue(new Promise(() => {}))
    const loading = await mountPage(NotificationsPage, ['notification.read'])
    await nextTick()
    expect(loading.find('[data-testid="notification-loading"]').exists()).toBe(true)
    expect(loading.find('[data-testid="notification-row-9"]').exists()).toBe(false)

    resource.get.mockResolvedValue([])
    const empty = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()
    expect(empty.find('[data-testid="notification-empty"]').exists()).toBe(true)
    expect(empty.text()).not.toContain('通知编号')

    resource.get.mockRejectedValue(new ApiError('INTERNAL', 'Internal error.', { status: 500, requestId: 'req-notification-500' }))
    const error = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()
    expect(error.find('[data-testid="notification-error"]').exists()).toBe(true)
    expect(error.find('[data-testid="notification-empty"]').exists()).toBe(false)

    resource.get.mockReturnValue(new Promise(() => {}))
    const forbidden = await mountPage(NotificationsPage, [])
    await nextTick()
    expect(forbidden.find('[data-testid="notification-forbidden"]').exists()).toBe(true)
    expect(forbidden.find('[data-testid="notification-loading"]').exists()).toBe(false)

    resource.get.mockResolvedValue([inboxNotification(), inboxNotification({ id: 10 })])
    resource.post
      .mockResolvedValueOnce(inboxNotification({ read: true }))
      .mockRejectedValueOnce(new ApiError('INTERNAL', 'Internal error.', { status: 500, requestId: 'req-mark-all-500' }))
    const partial = await mountPage(NotificationsPage, ['notification.read'])
    await flushPromises()
    await partial.get('[data-testid="notification-mark-all-read"]').trigger('click')
    await flushPromises()

    expect(partial.find('[data-testid="notification-partial"]').exists()).toBe(true)
    expect(partial.get('[data-testid="notification-partial"]').text()).toContain('剩余未读通知未能标记')
    expect(partial.get('[data-testid="notification-action-error"]').text()).toContain('系统暂时无法完成该操作')
    expect(partial.find('[data-testid="notification-mark-read-9"]').exists()).toBe(false)
    expect(partial.find('[data-testid="notification-mark-read-10"]').exists()).toBe(true)
  })
})

describe('audit log workspace', () => {
  it('requests the server-filtered audit page and renders readable actor, action, result and request id', async () => {
    resource.get.mockImplementation((path: string, query: Record<string, unknown>) => {
      if (path === '/v1/health/ready') {
        return Promise.resolve({ status: 'ready', version: '1.0.0', checks: { db: true, cache: true, storage: true }, time: '2026-11-27T01:00:00Z' })
      }
      return Promise.resolve(listResponse([
        auditEvent(),
        auditEvent({
          id: 2,
          user_id: 16,
          event_type: 'role.assigned',
          metadata: { role_code: 'SYNTHETIC_ROLE' },
          request_id: 'req-audit-2',
          occurred_at: '2026-11-26T01:00:00Z',
        }),
      ], { page: query.page ?? 1, page_size: query.page_size ?? 20, total: 47 }))
    })

    const wrapper = await mountPage(SystemAuditPage, ['iam.audit.read'])
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/audit/events', {
      page: 1,
      page_size: 20,
    })
    const row = wrapper.get('[data-testid="audit-row-1"]')
    expect(row.text()).toContain('登录成功')
    expect(row.text()).toContain('账号会话')
    expect(row.text()).toContain('成功')
    expect(row.text()).toContain('req-audit-1')
    expect(row.text()).toContain('用户 15')
    expect(row.text()).not.toContain('login.succeeded')

    const table = wrapper.findComponent(DataTable)
    expect(table.props('total')).toBe(47)
    table.vm.$emit('update:page', 2)
    await flushPromises()
    expect(resource.get).toHaveBeenLastCalledWith('/v1/audit/events', expect.objectContaining({ page: 2, page_size: 20 }))
  })

  it('applies actor, action, result and date filters on the server and exports the allow-listed fields', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/health/ready') {
        return Promise.resolve({ status: 'ready', version: '1.0.0', checks: { db: true, cache: true, storage: true }, time: '2026-11-27T01:00:00Z' })
      }
      return Promise.resolve(listResponse([auditEvent()], { total: 1 }))
    })
    resource.post.mockResolvedValue({ fields: ['event_type', 'result', 'user_id', 'request_id', 'occurred_at'], rows: [auditEvent()] })

    const wrapper = await mountPage(SystemAuditPage, ['iam.audit.read'])
    await flushPromises()

    await wrapper.get('[data-testid="audit-filter-actor"]').setValue('15')
    await wrapper.get('[data-testid="audit-filter-action"]').setValue('login')
    await wrapper.get('[data-testid="audit-filter-result-SUCCESS"]').trigger('click')
    const datePickers = wrapper.findAllComponents({ name: 'ElDatePicker' })
    datePickers[0]?.vm.$emit('update:modelValue', '2026-11-01')
    datePickers[1]?.vm.$emit('update:modelValue', '2026-11-30')
    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()

    expect(resource.get).toHaveBeenLastCalledWith('/v1/audit/events', expect.objectContaining({
      actor: '15',
      action: 'login',
      result: 'SUCCESS',
      from: '2026-11-01',
      to: '2026-11-30',
    }))

    await wrapper.get('[data-testid="audit-export"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/audit/events/export',
      expect.objectContaining({
        fields: ['event_type', 'result', 'user_id', 'request_id', 'occurred_at'],
        actor: '15',
        action: 'login',
        result: 'SUCCESS',
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.get('[data-testid="audit-export-message"]').text()).toContain('已导出 1 条')
  })

  it('shows real readiness and explicitly discloses that backup status has no API', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/health/ready') {
        return Promise.resolve({ status: 'ready', version: '1.0.0', checks: { db: true, cache: false, storage: true }, time: '2026-11-27T01:00:00Z' })
      }
      return Promise.resolve(listResponse([], { total: 0 }))
    })

    const wrapper = await mountPage(SystemAuditPage, ['iam.audit.read'])
    await flushPromises()

    expect(wrapper.get('[data-testid="audit-health-panel"]').text()).toContain('版本 1.0.0')
    expect(wrapper.get('[data-testid="audit-health-check-db"]').text()).toContain('正常')
    expect(wrapper.get('[data-testid="audit-health-check-cache"]').text()).toContain('异常')
    expect(wrapper.get('[data-testid="audit-backup-unavailable"]').text()).toContain('未提供备份状态 API')
  })

  it('keeps the raw event code inside the operator detail only', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/health/ready') {
        return Promise.resolve({ status: 'ready', version: '1.0.0', checks: { db: true, cache: true, storage: true }, time: '2026-11-27T01:00:00Z' })
      }
      return Promise.resolve(listResponse([auditEvent()]))
    })
    const wrapper = await mountPage(SystemAuditPage, ['iam.audit.read'])
    await flushPromises()

    expect(wrapper.get('[data-testid="audit-row-1"]').text()).not.toContain('login.succeeded')
    await wrapper.get('[data-testid="audit-row-1"]').findAll('button').at(-1)?.trigger('click')
    await flushPromises()

    const detail = wrapper.get('[data-testid="audit-detail-dialog"]')
    expect(detail.text()).toContain('事件代码')
    expect(detail.text()).toContain('login.succeeded')
    expect(detail.get('[data-testid="audit-detail-request-id"]').text()).toContain('req-audit-1')
  })

  it('renders loading, empty, error and forbidden states without fabricating events', async () => {
    resource.get.mockReturnValue(new Promise(() => {}))
    const loading = await mountPage(SystemAuditPage, ['iam.audit.read'])
    await nextTick()
    expect(loading.find('[data-testid="audit-loading"]').exists()).toBe(true)

    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/health/ready') {
        return Promise.resolve({ status: 'ready', version: '1.0.0', checks: { db: true, cache: true, storage: true }, time: '2026-11-27T01:00:00Z' })
      }
      return Promise.resolve(listResponse([], { total: 0 }))
    })
    const empty = await mountPage(SystemAuditPage, ['iam.audit.read'])
    await flushPromises()
    expect(empty.find('[data-testid="audit-empty"]').exists()).toBe(true)

    resource.get.mockRejectedValue(new ApiError('INTERNAL', 'Internal error.', { status: 500, requestId: 'req-audit-500' }))
    const error = await mountPage(SystemAuditPage, ['iam.audit.read'])
    await flushPromises()
    expect(error.find('[data-testid="audit-error"]').exists()).toBe(true)
    expect(error.get('[data-testid="audit-error"]').text()).toContain('req-audit-500')

    resource.get.mockReturnValue(new Promise(() => {}))
    const forbidden = await mountPage(SystemAuditPage, ['iam.user.read'])
    await nextTick()
    expect(forbidden.find('[data-testid="audit-forbidden"]').exists()).toBe(true)
    expect(forbidden.find('[data-testid="audit-loading"]').exists()).toBe(false)
  })
})

