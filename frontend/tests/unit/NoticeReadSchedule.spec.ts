import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { defineComponent } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import NoticeComposer from '@/modules/reporting/components/NoticeComposer.vue'
import NoticeDetailDrawer from '@/modules/reporting/components/NoticeDetailDrawer.vue'
import NoticesPage from '@/modules/reporting/pages/NoticesPage.vue'
import { createDraft, getNotice, updateDraft, type Notice, type NoticeDraftInput } from '@/modules/reporting/components/noticeApi'

const resource = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
  resourcePatch: resource.patch,
  resourceDelete: resource.delete,
}))

type ProjectedNotice = Notice & { allowed?: { acknowledge: boolean; history: boolean } }
const plannedAt = '2026-12-20T09:30:00+08:00'

// Only Select/Option use the existing native-control jsdom workaround. The
// actual Pinia, permission gates, business components and other EP controls run.
// eslint-disable-next-line vue/one-component-per-file
const NativeSelectStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: [String, Number, Array], default: '' } },
  emits: ['update:modelValue', 'change'],
  setup(_props, { emit }) {
    return { onChange: (event: Event) => {
      const target = event.target as HTMLSelectElement
      const value = target.multiple ? Array.from(target.selectedOptions).map((option) => option.value) : target.value
      emit('update:modelValue', value)
      emit('change', value)
    } }
  },
  template: '<select v-bind="$attrs" :multiple="Array.isArray(modelValue)" :value="modelValue" @change="onChange"><slot /></select>',
})
// eslint-disable-next-line vue/one-component-per-file
const NativeOptionStub = defineComponent({
  props: { value: { type: [String, Number], default: '' }, label: { type: String, default: '' } },
  template: '<option :value="value">{{ label }}</option>',
})

function notice(overrides: Partial<ProjectedNotice> = {}): ProjectedNotice {
  return {
    id: 7, title: '合成安全公告', summary: '仅用于测试的摘要。', body: ['仅用于测试的公告正文，不能依赖历史请求。'],
    status: 'PUBLISHED', storedStatus: 'PUBLISHED', trashed: false,
    audience: 'ALL', audienceLabel: '全体员工', orgUnitIds: [], roleCodes: [],
    logicalId: 7, revisionNo: 1, previousRevisionId: null, isCurrent: true,
    publishedAt: '2026-12-13T01:00:00Z', scheduledAt: null, authorName: '合成管理员',
    requiresAck: true, acknowledged: false, acknowledgementCount: 0, audienceCount: 1,
    approvalCaseId: null, allowed: { acknowledge: true, history: false }, ...overrides,
  }
}

function sessionWith(operations = ['read'], capabilities = ['engagement.notice.read'], pageActions: string[] = ['engagementNoticesAcknowledge', 'engagement.notices.create', 'engagement.notices.update', 'engagement.notices.submit', 'engagement.notices.schedule', 'engagement.notices.schedule.cancel']) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated', capabilities,
    pageActions: { notices: pageActions },
    uiBusinessPermissions: [{ permission_key: 'platform.notice', page_code: 'notices', operations }],
  })
  return pinia
}

function mockNoticeReads(value: ProjectedNotice, history: () => Promise<unknown> = () => Promise.reject(new ApiError('NOT_FOUND', 'history unavailable'))) {
  resource.get.mockImplementation((path: string) => {
    if (path === '/v1/engagement/notices') return Promise.resolve({ items: [value], total: 1, page: 1, page_size: 20 })
    if (path === `/v1/engagement/notices/${value.id}`) return Promise.resolve(value)
    if (path === `/v1/engagement/notices/${value.id}/revisions`) return history()
    if (path === '/v1/org-units/tree') return Promise.resolve({ items: [] })
    return Promise.reject(new Error(`Unexpected transport path ${path}`))
  })
}

async function mountPage(value: ProjectedNotice, options: { history?: () => Promise<unknown>; capabilities?: string[]; path?: string; operations?: string[]; pageActions?: string[]; get?: (path: string) => Promise<unknown> } = {}) {
  mockNoticeReads(value, options.history)
  if (options.get !== undefined) resource.get.mockImplementation(options.get)
  const pinia = sessionWith(options.operations ?? ['read'], options.capabilities, options.pageActions)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/notices', name: 'notices', component: NoticesPage }] })
  await router.push(options.path ?? '/notices?notice=7&tab=content')
  await router.isReady()
  const wrapper = mount(NoticesPage, { attachTo: document.body, global: { plugins: [pinia, ElementPlus, router], stubs: { teleport: true, ElSelect: NativeSelectStub, ElOption: NativeOptionStub } } })
  await flushPromises()
  return wrapper
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((accept, decline) => { resolve = accept; reject = decline })
  return { promise, resolve, reject }
}

async function mountComposer(value: ProjectedNotice | null = null) {
  const pinia = sessionWith(['read', 'create', 'update'], ['engagement.notice.read', 'engagement.notice.manage'])
  resource.post.mockImplementation((path: string) => path.endsWith('/audience-preview')
    ? Promise.resolve({ recipientCount: 1, employmentCount: 1, linkedEmployeeCount: 1 })
    : Promise.reject(new Error(`Unexpected transport path ${path}`)))
  const wrapper = mount(NoticeComposer, { attachTo: document.body, props: { open: true, notice: value }, global: { plugins: [pinia, ElementPlus], stubs: { teleport: true, ElSelect: NativeSelectStub, ElOption: NativeOptionStub } } })
  await flushPromises()
  return wrapper
}

enableAutoUnmount(afterEach)
beforeEach(() => { resource.get.mockReset(); resource.post.mockReset(); resource.patch.mockReset(); resource.delete.mockReset() })

describe('safe notice read-only acknowledgement', () => {
  it('lets a read-only recipient acknowledge from the list without any management control', async () => {
    const value = notice()
    const wrapper = await mountPage(value, { path: '/notices' })
    expect(wrapper.find('[data-testid="notice-create"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-edit-7"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-archive-7"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-acknowledge-7"]').exists()).toBe(true)
    resource.post.mockResolvedValue(notice({ acknowledged: true, allowed: { acknowledge: false, history: false } }))
    await wrapper.get('[data-testid="notice-acknowledge-7"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith('/v1/engagement/notices/7/acknowledge', {}, expect.objectContaining({ idempotencyKey: expect.any(String) }))
    expect(wrapper.find('[data-testid="notice-acknowledge-7"]').exists()).toBe(false)
    expect(useSessionStore().can('engagement.notice.manage')).toBe(false)
  })

  it('uses the existing ACK action with the read UI operation in the actual detail component', async () => {
    const pinia = sessionWith()
    const wrapper = mount(NoticeDetailDrawer, { attachTo: document.body, props: { notice: notice(), activeTab: 'content', canManage: false, canPublish: false, canExport: false }, global: { plugins: [pinia, ElementPlus] } })
    expect(wrapper.find('[data-testid="notice-acknowledge-7"]').exists()).toBe(true)
    resource.post.mockResolvedValue(notice({ acknowledged: true }))
    await wrapper.get('[data-testid="notice-acknowledge-7"]').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('acknowledged')?.[0]?.[0]).toMatchObject({ id: 7, acknowledged: true })
  })

  it.each([
    ['missing', undefined],
    ['nonrecipient', { acknowledge: false, history: false }],
  ] as const)('fails closed for %s object permission in both list and detail', async (_label, allowed) => {
    const wrapper = await mountPage(notice({ allowed }))
    expect(wrapper.findAll('[data-testid="notice-acknowledge-7"]')).toHaveLength(0)
    expect(resource.post).not.toHaveBeenCalled()
  })

  it('normalizes only literal server true for object permissions', async () => {
    resource.get.mockResolvedValue({ ...notice(), allowed: { acknowledge: 'true', history: 1 } })
    expect(await getNotice(7)).toMatchObject({ allowed: { acknowledge: false, history: false } })
  })

  it('hides list ACK when its exact page action is removed despite read UI and object allowance', async () => {
    const wrapper = await mountPage(notice(), { path: '/notices' })
    useSessionStore().pageActions.notices = []
    await flushPromises()
    expect(useSessionStore().uiCan('platform.notice', 'read')).toBe(true)
    expect(wrapper.find('[data-testid="notice-acknowledge-7"]').exists()).toBe(false)
    expect(resource.post).not.toHaveBeenCalled()
  })

  it.each(['action', 'capability', 'read UI'] as const)('rechecks %s before a captured list ACK click can send a request', async (revoked) => {
    const wrapper = await mountPage(notice(), { path: '/notices' })
    const button = wrapper.get('[data-testid="notice-acknowledge-7"]')
    const session = useSessionStore()
    if (revoked === 'action') session.pageActions.notices = []
    if (revoked === 'capability') session.capabilities = []
    if (revoked === 'read UI') session.uiBusinessPermissions[0]!.operations = []
    resource.post.mockResolvedValue(notice({ acknowledged: true }))
    await button.trigger('click')
    await flushPromises()
    expect(resource.post).not.toHaveBeenCalled()
  })
})

describe('notice selection request generations', () => {
  it.each(['success', 'failure'] as const)('ignores an old detail %s after selecting another notice', async (completion) => {
    const old = deferred<unknown>()
    const a = notice({ approvalCaseId: 31, allowed: { acknowledge: true, history: true } })
    const b = notice({ id: 8, title: '当前选择的公告八', logicalId: 8 })
    const wrapper = await mountPage(a, { get: (path) => {
      if (path === '/v1/engagement/notices') return Promise.resolve({ items: [a, b], total: 2 })
      if (path === '/v1/engagement/notices/7') return old.promise
      if (path === '/v1/engagement/notices/8') return Promise.resolve(b)
      return Promise.resolve({ items: [] })
    } })
    await wrapper.vm.$router.replace('/notices?notice=8&tab=content')
    await flushPromises()
    expect(wrapper.getComponent(NoticeDetailDrawer).props('notice')?.id).toBe(8)
    if (completion === 'success') old.resolve(a)
    else old.reject(new ApiError('NOT_FOUND', '旧请求不可见'))
    await flushPromises()
    expect(wrapper.findComponent(NoticeDetailDrawer).exists()).toBe(true)
    expect(wrapper.getComponent(NoticeDetailDrawer).props('notice')?.id).toBe(8)
    expect(wrapper.find('[data-testid="notice-detail-error"]').exists()).toBe(false)
    expect(resource.get.mock.calls.some(([path]) => path === '/v1/engagement/notices/7/revisions' || path === '/v1/cases/31')).toBe(false)
  })

  it('does not reopen detail after closing a pending selection', async () => {
    const old = deferred<unknown>()
    const wrapper = await mountPage(notice(), { get: (path) => path === '/v1/engagement/notices/7'
      ? old.promise : Promise.resolve({ items: [notice()], total: 1 }) })
    await wrapper.vm.$router.replace('/notices')
    await flushPromises()
    old.resolve(notice())
    await flushPromises()
    expect(wrapper.findComponent(NoticeDetailDrawer).exists()).toBe(false)
  })

  it.each(['success', 'failure'] as const)('ignores old history %s after closing and reopening the same notice id', async (completion) => {
    const old = deferred<unknown>()
    const fresh = deferred<unknown>()
    let historyCalls = 0
    const value = notice({ allowed: { acknowledge: true, history: true } })
    const wrapper = await mountPage(value, { history: () => ++historyCalls === 1 ? old.promise : fresh.promise })
    await wrapper.get('[data-testid="notice-detail-overlay-close"]').trigger('click')
    await flushPromises()
    await wrapper.vm.$router.replace('/notices?notice=7&tab=content')
    await flushPromises()
    expect(historyCalls).toBe(2)
    if (completion === 'success') old.resolve({ items: [notice({ title: '上次打开的旧历史' })] })
    else old.reject(new ApiError('FORBIDDEN', '上次打开的历史失败'))
    await flushPromises()
    const detail = wrapper.getComponent(NoticeDetailDrawer)
    expect(detail.props('revisions')).toEqual([])
    expect(detail.props('revisionsLoading')).toBe(true)
    expect(detail.props('revisionsError')).toBe('')
    fresh.resolve({ items: [notice({ title: '本次打开的新历史' })] })
    await flushPromises()
    expect(detail.props('revisions')?.[0]?.title).toBe('本次打开的新历史')
  })

  it('ignores a pending assigned-case result from the previous opening of the same notice', async () => {
    const old = deferred<unknown>()
    const fresh = deferred<unknown>()
    let detailCalls = 0
    const wrapper = await mountPage(notice(), { get: (path) => {
      if (path === '/v1/engagement/notices') return Promise.resolve({ items: [notice()], total: 1 })
      if (path === '/v1/engagement/notices/7') return Promise.resolve(notice({ approvalCaseId: ++detailCalls === 1 ? 31 : 32 }))
      if (path === '/v1/cases/31') return old.promise
      if (path === '/v1/cases/32') return fresh.promise
      return Promise.resolve({ items: [] })
    } })
    await wrapper.get('[data-testid="notice-detail-overlay-close"]').trigger('click')
    await flushPromises()
    await wrapper.vm.$router.replace('/notices?notice=7&tab=content')
    await flushPromises()
    old.resolve({ id: 31, is_awaiting_me: true })
    await flushPromises()
    const detail = wrapper.getComponent(NoticeDetailDrawer)
    expect(detail.props('assignedCaseId')).toBeNull()
    fresh.resolve({ id: 32, is_awaiting_me: true })
    await flushPromises()
    expect(detail.props('assignedCaseId')).toBe(32)
  })

  it('does not launch history or case reads when pending detail resolves after unmount', async () => {
    const old = deferred<unknown>()
    const value = notice({ approvalCaseId: 31, allowed: { acknowledge: true, history: true } })
    const wrapper = await mountPage(value, { get: (path) => path === '/v1/engagement/notices/7'
      ? old.promise : Promise.resolve({ items: [value], total: 1 }) })
    wrapper.unmount()
    old.resolve(value)
    await flushPromises()
    expect(resource.get.mock.calls.some(([path]) => path === '/v1/engagement/notices/7/revisions' || path === '/v1/cases/31')).toBe(false)
  })
})

describe('notice body independent from object-scoped history', () => {
  it.each([
    ['missing', undefined],
    ['denied', { acknowledge: true, history: false }],
  ] as const)('does not request or render %s history even when manage capability is present', async (_label, allowed) => {
    const wrapper = await mountPage(notice({ allowed }), { capabilities: ['engagement.notice.read', 'engagement.notice.manage'] })
    expect(wrapper.get('[data-testid="notice-panel-content"]').text()).toContain('不能依赖历史请求')
    expect(resource.get.mock.calls.some(([path]) => String(path).endsWith('/revisions'))).toBe(false)
    expect(wrapper.find('[data-testid="notice-revision-history"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-revisions-error"]').exists()).toBe(false)
  })

  it('finishes body loading while explicitly allowed history is still pending', async () => {
    let resolveHistory!: (value: unknown) => void
    const pending = new Promise((resolve) => { resolveHistory = resolve })
    const wrapper = await mountPage(notice({ allowed: { acknowledge: true, history: true } }), { history: () => pending })
    expect(wrapper.get('[data-testid="notice-panel-content"]').text()).toContain('不能依赖历史请求')
    expect(wrapper.findComponent(NoticeDetailDrawer).props('busy')).toBe(false)
    expect(wrapper.get('[data-testid="notice-revision-history"]').text()).toContain('正在加载版本历史')
    resolveHistory({ items: [notice()] })
    await flushPromises()
    expect(wrapper.findAll('[data-testid="notice-revision-row"]')).toHaveLength(1)
  })

  it.each(['NOT_FOUND', 'FORBIDDEN'] as const)('keeps a %s history failure local and retains the body', async (code) => {
    const wrapper = await mountPage(notice({ allowed: { acknowledge: true, history: true } }), { history: () => Promise.reject(new ApiError(code, 'history unavailable')) })
    expect(wrapper.get('[data-testid="notice-panel-content"]').text()).toContain('不能依赖历史请求')
    expect(wrapper.find('[data-testid="notice-revisions-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="notice-detail-error"]').exists()).toBe(false)
    expect(useSessionStore().can('engagement.notice.manage')).toBe(false)
  })
})

describe('explicit planned time remains separate from actual publication', () => {
  const input = { title: '合成草稿标题', body: '合成草稿正文至少有十个字。', audience: 'ALL', audienceLabel: '全体员工', requiresAck: true } satisfies NoticeDraftInput

  it('preserves an explicit plan in create transport and never invents actual publication', async () => {
    resource.post.mockResolvedValue(notice({ status: 'DRAFT', publishedAt: null, scheduledAt: plannedAt }))
    const plannedInput = { ...input, publishAt: plannedAt }
    const saved = await createDraft(plannedInput)
    expect(resource.post).toHaveBeenCalledWith('/v1/engagement/notices', expect.objectContaining({ publishAt: plannedAt }), expect.anything())
    expect(saved).toMatchObject({ publishedAt: null, scheduledAt: plannedAt })
  })

  it('transports null to cancel a draft plan while omission preserves it', async () => {
    resource.patch.mockResolvedValue(notice({ status: 'DRAFT', publishedAt: null, scheduledAt: null }))
    await updateDraft(7, { ...input, publishAt: null } as NoticeDraftInput & { publishAt: null })
    expect(resource.patch.mock.calls[0]?.[1]).toHaveProperty('publishAt', null)
    await updateDraft(7, input)
    expect(resource.patch.mock.calls[1]?.[1]).not.toHaveProperty('publishAt')
  })

  it('lets a new draft explicitly plan and keeps the plan after saving and rehydration', async () => {
    const wrapper = await mountComposer()
    expect(wrapper.find('[data-testid="notice-publish-at"]').exists()).toBe(true)
    await wrapper.get('[data-testid="notice-title"]').setValue('合成草稿标题')
    await wrapper.get('[data-testid="notice-body"]').setValue('合成草稿正文至少有十个字。')
    await wrapper.get('[data-testid="notice-publish-at"]').setValue(plannedAt)
    resource.post.mockResolvedValue(notice({ status: 'DRAFT', storedStatus: 'DRAFT', publishedAt: null, scheduledAt: plannedAt }))
    await wrapper.get('[data-testid="notice-save-draft"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith('/v1/engagement/notices', expect.objectContaining({ publishAt: plannedAt }), expect.anything())
    expect((wrapper.get('[data-testid="notice-publish-at"]').element as HTMLInputElement).value).toBe(plannedAt)
    expect(wrapper.emitted('saved')?.[0]?.[0]).toMatchObject({ scheduledAt: plannedAt, publishedAt: null })
  })

  it('hydrates an existing plan and saves it before submitting without changing actual time', async () => {
    const draft = notice({ status: 'DRAFT', storedStatus: 'DRAFT', scheduledAt: plannedAt, publishedAt: null })
    const wrapper = await mountComposer(draft)
    expect(wrapper.find('[data-testid="notice-publish-at"]').exists()).toBe(true)
    expect((wrapper.get('[data-testid="notice-publish-at"]').element as HTMLInputElement).value).toBe(plannedAt)
    resource.patch.mockResolvedValue(draft)
    resource.post.mockResolvedValue({ ...draft, status: 'PENDING_APPROVAL', storedStatus: 'PENDING_APPROVAL', notice_status: 'PENDING_APPROVAL', application_status: 'SUBMITTED', case_id: 31 })
    await wrapper.get('[data-testid="notice-submit"]').trigger('click')
    await flushPromises()
    expect(resource.patch).toHaveBeenCalledWith('/v1/engagement/notices/7', expect.objectContaining({ publishAt: plannedAt }), expect.anything())
    expect(resource.patch.mock.invocationCallOrder.at(-1)).toBeLessThan(resource.post.mock.invocationCallOrder.at(-1)!)
    expect(wrapper.emitted('submitted')?.[0]?.[0]).toMatchObject({ scheduledAt: plannedAt, publishedAt: null })
  })

  it('clears an existing plan with an explicit null update', async () => {
    const wrapper = await mountComposer(notice({ status: 'DRAFT', storedStatus: 'DRAFT', scheduledAt: plannedAt, publishedAt: null }))
    expect(wrapper.find('[data-testid="notice-publish-at"]').exists()).toBe(true)
    await wrapper.get('[data-testid="notice-publish-at"]').setValue('')
    resource.patch.mockResolvedValue(notice({ status: 'DRAFT', storedStatus: 'DRAFT', scheduledAt: null, publishedAt: null }))
    await wrapper.get('[data-testid="notice-save-draft"]').trigger('click')
    await flushPromises()
    expect(resource.patch.mock.calls[0]?.[1]).toHaveProperty('publishAt', null)
  })

  it('rejects a schedule without an explicit timezone at the business field', async () => {
    const wrapper = await mountComposer(notice({ status: 'DRAFT', storedStatus: 'DRAFT', publishedAt: null }))
    expect(wrapper.find('[data-testid="notice-publish-at"]').exists()).toBe(true)
    await wrapper.get('[data-testid="notice-publish-at"]').setValue('2026-12-20T09:30:00')
    await wrapper.get('[data-testid="notice-save-draft"]').trigger('click')
    await flushPromises()
    expect(resource.patch).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="notice-publish-at"]').element.closest('.business-field')?.textContent).toContain('时区')
  })

  it('shows both planned and actual facts in the list and detail rather than falling back between them', async () => {
    const wrapper = await mountPage(notice({ scheduledAt: plannedAt }))
    expect(wrapper.get('[data-testid="notice-table"]').text()).toContain('计划发布时间')
    expect(wrapper.get('[data-testid="notice-table"]').text()).toContain('实际发布时间')
    const content = wrapper.get('[data-testid="notice-panel-content"]')
    expect(content.text()).toContain('计划发布时间')
    expect(content.text()).toContain('2026-12-20 09:30')
    expect(content.text()).toContain('实际发布时间')
    expect(content.text()).toContain('2026-12-13 09:00')
  })

  it.each([null, '2026-12-21T09:30:00+08:00'])('immediately uses a real Composer saved plan %s in selected detail and the next edit', async (publishAt) => {
    let current = notice({ status: 'DRAFT', storedStatus: 'DRAFT', publishedAt: null, scheduledAt: plannedAt, allowed: { acknowledge: false, history: false } })
    const wrapper = await mountPage(current, {
      capabilities: ['engagement.notice.read', 'engagement.notice.manage'], operations: ['read', 'update'],
      get: (path) => {
        if (path === '/v1/engagement/notices') return Promise.resolve({ items: [current], total: 1 })
        if (path === '/v1/engagement/notices/7') return Promise.resolve(current)
        return Promise.resolve({ items: [] })
      },
    })
    resource.post.mockResolvedValue({ recipientCount: 1, employmentCount: 1, linkedEmployeeCount: 1 })
    resource.patch.mockImplementation(() => {
      current = { ...current, scheduledAt: publishAt }
      return Promise.resolve(current)
    })
    await wrapper.get('[data-testid="notice-detail-tab-approval"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="notice-edit"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="notice-publish-at"]').setValue(publishAt ?? '')
    await wrapper.get('[data-testid="notice-save-draft"]').trigger('click')
    await flushPromises()
    expect(resource.patch).toHaveBeenCalledWith('/v1/engagement/notices/7', expect.objectContaining({ publishAt }), expect.anything())
    expect(wrapper.getComponent(NoticeDetailDrawer).props('notice')?.scheduledAt).toBe(publishAt)
    await wrapper.get('[data-testid="notice-detail-tab-approval"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="notice-edit"]').trigger('click')
    await flushPromises()
    expect(wrapper.getComponent(NoticeComposer).props('notice')?.scheduledAt).toBe(publishAt)
    expect((wrapper.get('[data-testid="notice-publish-at"]').element as HTMLInputElement).value).toBe(publishAt ?? '')
  })
})


describe('explicit notice scheduling UI', () => {
  it('schedules an approved notice with a planned time and cancels only after a reason is supplied', async () => {
    const approved = notice({
      status: 'APPROVED',
      storedStatus: 'APPROVED',
      publishedAt: null,
      scheduledAt: plannedAt,
      allowed: { acknowledge: false, history: false },
    })
    const wrapper = await mountPage(approved, {
      path: '/notices?notice=7&tab=approval',
      capabilities: ['engagement.notice.read', 'engagement.notice.publish'],
      operations: ['read', 'publish'],
      pageActions: ['engagement.notices.publish-approved', 'engagement.notices.schedule', 'engagement.notices.schedule.cancel'],
      get: (path) => {
        if (path === '/v1/engagement/notices') return Promise.resolve({ items: [approved], total: 1, page: 1, page_size: 20 })
        if (path === '/v1/engagement/notices/7') return Promise.resolve(approved)
        if (path === '/v1/org-units/tree') return Promise.resolve({ items: [] })
        return Promise.reject(new Error(`Unexpected transport path ${path}`))
      },
    })

    expect(wrapper.find('[data-testid="notice-schedule"]').exists()).toBe(true)
    resource.post.mockResolvedValue({
      id: 3, notice_id: 7, revision_no: 1, status: 'SCHEDULED',
      planned_publish_at: plannedAt, authorization_valid_until: '2027-01-01T00:00:00Z',
    })
    await wrapper.get('[data-testid="notice-schedule"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices/7/schedule',
      {},
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )

    resource.post.mockReset()
    await wrapper.get('[data-testid="notice-schedule-cancel"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="notice-schedule-cancel-confirm"]').exists()).toBe(true)

    await wrapper.get('[data-testid="notice-schedule-cancel-confirm"]').trigger('click')
    await flushPromises()
    expect(resource.post).not.toHaveBeenCalled()

    resource.post.mockResolvedValue({
      id: 3, notice_id: 7, revision_no: 1, status: 'CANCELLED',
      planned_publish_at: plannedAt, cancellation_reason: '计划调整', cancelled_at: '2026-12-16T02:00:00Z',
    })
    await wrapper.get('[data-testid="notice-schedule-cancel-reason"]').setValue('计划调整')
    await wrapper.get('[data-testid="notice-schedule-cancel-confirm"]').trigger('click')
    await flushPromises()
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices/7/schedule/cancel',
      { reason: '计划调整' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })
})
