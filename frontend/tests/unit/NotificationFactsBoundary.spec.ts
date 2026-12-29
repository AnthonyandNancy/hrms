import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import NotificationsPage from '@/modules/platform/pages/NotificationsPage.vue'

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

// Element Plus selects are rendered as native controls in jsdom. This avoids
// ElSelect's recursive render loop without weakening the page's v-model contract.
// eslint-disable-next-line vue/one-component-per-file
const NativeSelectStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: [String, Number, Array], default: '' } },
  emits: ['update:modelValue', 'change'],
  setup(_props, { emit }) {
    return {
      onChange: (event: Event) => {
        const target = event.target as HTMLSelectElement
        const value = target.multiple
          ? Array.from(target.selectedOptions).map((option) => option.value)
          : target.value
        emit('update:modelValue', value)
        emit('change', value)
      },
    }
  },
  template: `<select v-bind="$attrs" :multiple="Array.isArray(modelValue)" :value="modelValue" @change="onChange"><slot /></select>`,
})

// eslint-disable-next-line vue/one-component-per-file
const NativeOptionStub = defineComponent({
  props: { value: { type: [String, Number], default: '' }, label: { type: String, default: '' } },
  template: `<option :value="value">{{ label }}</option>`,
})

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/notifications', name: 'notifications', component: { template: '<div />' } },
    { path: '/notices', name: 'notices', component: { template: '<div />' } },
    { path: '/reports', name: 'reports', component: { template: '<div />' } },
    { path: '/workflow/cases/:id', name: 'workflow-case-detail', component: { template: '<div />' } },
  ],
})

// eslint-disable-next-line vue/one-component-per-file
const OverlayStub = defineComponent({
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue', 'close'],
  template: `<div v-if="modelValue"><slot /><slot name="footer" /></div>`,
})

async function mountInbox() {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({ status: 'authenticated', capabilities: ['notification.read'] })
  await router.push('/notifications')
  await router.isReady()
  const wrapper = mount(NotificationsPage, {
    global: {
      plugins: [ElementPlus, pinia, router],
      stubs: {
        'el-dialog': OverlayStub,
        'el-drawer': OverlayStub,
        ElSelect: NativeSelectStub,
        ElOption: NativeOptionStub,
        teleport: true,
      },
    },
  })
  await flushPromises()
  return wrapper
}

function notification(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    type: 'NOTICE_PUBLISHED',
    payload: { notice_id: 7, requires_ack: true },
    read: false,
    createdAt: '2026-11-27T01:00:00Z',
    ...overrides,
  }
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
})

describe('notification notice facts boundary', () => {
  it('uses the valid unread count for unread rows and keeps invalid history in all rows', async () => {
    resource.get.mockResolvedValue([
      notification(),
      notification({ id: 2, read: true }),
      notification({
        id: 3,
        valid: false,
        payload: {},
        invalidReason: '公告已过期，原通知内容不可查看。',
      }),
    ])

    const wrapper = await mountInbox()
    expect(wrapper.get('[data-testid="notification-filter-unread"]').text()).toBe('未读 1')
    expect(wrapper.findAll('[data-testid^="notification-row-"]')).toHaveLength(3)

    await wrapper.get('[data-testid="notification-filter-status"]').setValue('unread')
    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()

    expect(wrapper.findAll('[data-testid^="notification-row-"]')).toHaveLength(1)
    expect(wrapper.find('[data-testid="notification-row-1"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="notification-row-2"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notification-row-3"]').exists()).toBe(false)
    expect(resource.get).toHaveBeenCalledTimes(1)

    await wrapper.get('[data-testid="notification-filter-status"]').setValue('all')
    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()

    expect(wrapper.findAll('[data-testid^="notification-row-"]')).toHaveLength(3)
    expect(wrapper.get('[data-testid="notification-row-2"]').text()).toContain('已读')
    expect(wrapper.get('[data-testid="notification-row-3"]').text()).toContain('已失效')
    expect(wrapper.get('[data-testid="notification-summary-3"]').text()).toContain('原通知内容不可查看')
    expect(wrapper.find('[data-testid="notification-unread-3"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notification-mark-read-3"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notification-open-notice-3"]').exists()).toBe(false)
  })

  it('never renders a notice title from the notification payload', async () => {
    resource.get.mockResolvedValue([
      notification({
        // A malicious or accidental payload copy must not be rendered.
        payload: { notice_id: 7, requires_ack: true, title: '合成公告标题', body: '合成公告正文' },
      }),
    ])

    const wrapper = await mountInbox()
    await flushPromises()

    expect(wrapper.text()).not.toContain('合成公告标题')
    expect(wrapper.text()).not.toContain('合成公告正文')
    expect(wrapper.get('[data-testid="notification-open-notice-1"]').attributes('data-notice-id')).toBe('7')
  })

  it('loads the notice by id when opening and shows a stable Chinese message when it is revoked', async () => {
    resource.get
      .mockResolvedValueOnce([notification({
        type: 'NOTICE_REMINDER',
        payload: { notice_id: 7, requires_ack: true },
      })])
      .mockRejectedValueOnce(new ApiError('NOT_FOUND', 'Not found.', { status: 404 }))

    const wrapper = await mountInbox()
    await flushPromises()
    await wrapper.get('[data-testid="notification-open-notice-1"]').trigger('click')
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/engagement/notices/7')
    expect(wrapper.get('[data-testid="notification-action-error"]').text()).toContain('该公告不可见或已撤回')
  })
  it('links a report-ready notification to the recipient re-computation page', async () => {
    resource.get.mockResolvedValue([
      notification({ type: 'REPORT_READY', payload: { execution_id: 55 } }),
    ])

    const wrapper = await mountInbox()
    await flushPromises()

    expect(wrapper.text()).toContain('订阅报表已生成')
    expect(wrapper.text()).toContain('报表订阅')
    expect(wrapper.get('a[href="/reports?subscription_execution=55"]').text()).toBeTruthy()
  })
})
