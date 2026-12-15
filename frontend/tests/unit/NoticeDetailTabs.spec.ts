import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import NoticesPage from '@/modules/reporting/pages/NoticesPage.vue'
import type { Notice } from '@/modules/reporting/components/noticeApi'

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


// Element Plus selects are rendered as native controls so detail-page tests
// exercise the workspace without popper teleports in jsdom.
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

// eslint-disable-next-line vue/one-component-per-file
const OverlayStub = defineComponent({
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue', 'close'],
  template: `<div v-if="modelValue" data-testid="overlay-stub"><slot /><slot name="footer" /></div>`,
})

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/notices', name: 'notices', component: { template: '<div />' } },
    { path: '/workflow/cases/:id', name: 'workflow-case-detail', component: { template: '<div />' } },
  ],
})

function notice(overrides: Partial<Notice> = {}): Notice {
  return {
    id: 7,
    title: '合成公告标题',
    summary: '合成公告摘要。',
    body: ['合成公告摘要。', '合成公告正文。'],
    status: 'DRAFT',
    storedStatus: 'DRAFT',
    trashed: false,
    audience: 'ALL',
    audienceLabel: '全体员工',
    orgUnitIds: [],
    roleCodes: [],
    logicalId: 7,
    revisionNo: 1,
    previousRevisionId: null,
    isCurrent: true,
    publishedAt: '2026-11-27T01:00:00Z',
    scheduledAt: '2026-11-27T01:00:00Z',
    retractedAt: null,
    expiresAt: null,
    authorName: null,
    requiresAck: true,
    acknowledged: false,
    allowed: { acknowledge: false, history: true },
    acknowledgementCount: 0,
    audienceCount: 20,
    approvalCaseId: 31,
    approvedAt: null,
    archivedAt: null,
    templateCode: null,
    templateVersion: null,
    ...overrides,
  }
}

async function mountNotices(capabilities: string[], path = '/notices?notice=7&tab=approval') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities,
    pageActions: {
      notices: [
        'engagementNoticesAcknowledge',
        'engagement.notices.update',
        'engagement.notices.submit',
        'engagement.notices.decide',
        'engagement.notices.publish-approved',
        'engagement.notices.archive',
        'engagement.notices.restore',
        'engagement.notices.retract',
        'engagement.notices.trash',
        'engagement.notices.restore-trash',
        'engagement.notices.create-revision',
      ],
    },
  })
  useSessionStore().uiBusinessPermissions = [{ permission_key: 'platform.notice', page_code: 'notices', operations: ['read', 'create', 'update', 'publish', 'archive'] }]
  await router.push(path)
  await router.isReady()
  return mount(NoticesPage, {
    global: {
      components: { UiPermissionGate }, plugins: [ElementPlus, pinia, router],
      stubs: {
        'el-dialog': OverlayStub,
        'el-drawer': OverlayStub,
        ElSelect: NativeSelectStub,
        ElOption: NativeOptionStub,
        teleport: true,
      },
    },
  })
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
})

describe('notice detail five tabs', () => {
  it('requires a separate reason for a server-authorized administrator override and submits it', async () => {
    const pending = notice({ status: 'PENDING_APPROVAL', applicationStatus: 'SUBMITTED', approvalCaseId: 31 })
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/engagement/notices') return Promise.resolve({ items: [pending], total: 1, partial: false, partial_reason: null })
      if (path === '/v1/engagement/notices/7') return Promise.resolve(pending)
      if (path === '/v1/engagement/notices/7/revisions') return Promise.resolve({ items: [pending], total: 1 })
      if (path === '/v1/cases/31') return Promise.resolve({ id: 31, is_awaiting_me: false, decision_context: { can_decide: true, can_admin_override: true, requires_reason: true } })
      if (path === '/v1/org-units/tree') return Promise.resolve({ items: [] })
      return Promise.resolve({ items: [], roles: [] })
    })
    resource.post.mockResolvedValue({ ...pending, status: 'APPROVED', applicationStatus: 'APPROVED', noticeStatus: 'APPROVED', caseId: 31 })

    const wrapper = await mountNotices(['engagement.notice.read', 'engagement.notice.publish', 'workflow.case.admin'], '/notices?notice=7&tab=approval')
    await flushPromises()
    await wrapper.get('[data-testid="notice-decision-approve"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="notice-override-reason"]').exists()).toBe(true)
    expect(resource.post).not.toHaveBeenCalled()
    await wrapper.get('[data-testid="notice-override-confirm"]').trigger('click')
    expect(resource.post).not.toHaveBeenCalled()
    const reasonField = wrapper.get('[data-testid="notice-override-reason"]')
    await reasonField.setValue('合成公告独立管理员覆核依据')
    await wrapper.get('[data-testid="notice-override-confirm"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith('/v1/engagement/notices/7/decision', {
      action: 'APPROVE', comment: '公告审批通过', reason: '合成公告独立管理员覆核依据',
    }, expect.any(Object))
  })

  it('submits a draft and links its workflow case', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/engagement/notices') return Promise.resolve({ items: [notice()], total: 1, partial: false, partial_reason: null })
      if (path === '/v1/engagement/notices/7') return Promise.resolve(notice())
      if (path === '/v1/engagement/notices/7/revisions') return Promise.resolve({ items: [notice()], total: 1 })
      if (path === '/v1/cases/31') return Promise.resolve({ id: 31, is_awaiting_me: true, decision_context: { is_awaiting_me: true } })
      if (path === '/v1/org-units/tree') return Promise.resolve({ items: [] })
      if (path === '/v1/roles') return Promise.resolve({ roles: [] })
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })
    resource.post.mockResolvedValue(notice({
      status: 'PENDING_APPROVAL',
      approvalCaseId: 31,
    }))

    const wrapper = await mountNotices(['engagement.notice.read', 'engagement.notice.manage'])
    await flushPromises()

    await wrapper.get('[data-testid="notice-submit"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices/7/submit',
      {},
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.get('[data-testid="notice-case-link"]').attributes('href')).toBe('/workflow/cases/31')
  })

  it('renders reads and template versions from real endpoints', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/engagement/notices') return Promise.resolve({ items: [notice({ status: 'PUBLISHED' })], total: 1, partial: false, partial_reason: null })
      if (path === '/v1/engagement/notices/7') return Promise.resolve(notice({ status: 'PUBLISHED', storedStatus: 'PUBLISHED' }))
      if (path === '/v1/engagement/notices/7/revisions') return Promise.resolve({ items: [notice({ status: 'PUBLISHED', storedStatus: 'PUBLISHED' })], total: 1 })
      if (path === '/v1/engagement/notices/7/reads') {
        return Promise.resolve({
          items: [{ user_id: 11, acknowledged_at: '2026-11-27T02:00:00Z', employment_id: 1, employee_no: 'E-A', display_name: '合成员工' }],
          page: 1,
          page_size: 20,
          total: 1,
          as_of: '2026-11-27',
          read_user_ids: [11],
          unread_user_ids: [12],
          read_count: 1,
          unread_count: 1,
        })
      }
      if (path === '/v1/engagement/notice-templates') {
        return Promise.resolve({
          items: [
            {
              id: 3,
              code: 'PAYROLL_REMINDER',
              name: '薪酬提醒',
              version: 2,
              body_template: 'Payroll {{period}}',
              variables: ['period'],
              status: 'PUBLISHED',
            },
            {
              id: 2,
              code: 'PAYROLL_REMINDER',
              name: '薪酬提醒',
              version: 1,
              body_template: 'Payroll {{period}}',
              variables: ['period'],
              status: 'PUBLISHED',
            },
          ],
          page: 1,
          page_size: 100,
          total: 2,
          as_of: '2026-11-27',
        })
      }
      if (path === '/v1/cases/31') return Promise.resolve({ id: 31, is_awaiting_me: false })
      if (path === '/v1/org-units/tree') return Promise.resolve({ items: [] })
      if (path === '/v1/roles') return Promise.resolve({ roles: [] })
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })

    const wrapper = await mountNotices(['engagement.notice.read'], '/notices?notice=7&tab=reads')
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith('/v1/engagement/notices/7/reads', { page: 1, page_size: 20 })
    expect(wrapper.get('[data-testid="notice-reads-unread"]').text()).toContain('未读 1 个账号')

    await wrapper.get('[data-testid="notice-detail-tab-templates"]').trigger('click')
    await flushPromises()
    expect(resource.get).toHaveBeenCalledWith('/v1/engagement/notice-templates')
    expect(wrapper.findAll('[data-testid="notice-template-version"]').length).toBeGreaterThanOrEqual(2)
  })
})
