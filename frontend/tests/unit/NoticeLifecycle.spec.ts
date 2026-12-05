import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { grantUi } from './helpers/uiPermissionFixture'
import NoticeComposer from '@/modules/reporting/components/NoticeComposer.vue'
import NoticesPage from '@/modules/reporting/pages/NoticesPage.vue'
import DataTable from '@/components/DataTable.vue'
import PageShell from '@/shared/ui/PageShell.vue'
import { listNotices, type Notice } from '@/modules/reporting/components/noticeApi'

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

// Element Plus selects are rendered as labelled native controls so the
// lifecycle flow can be exercised without popper teleports in jsdom.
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

const NOTICE_ACTIONS = [
  'engagement.notices.create',
  'engagement.notices.update',
  'engagement.notices.create-revision',
  'engagement.notices.submit',
  'engagement.notices.publish-approved',
  'engagement.notices.archive',
  'engagement.notices.restore',
  'engagement.notices.trash',
  'engagement.notices.restore-trash',
  'engagement.notices.retract',
  'engagement.notices.decide',
  'engagement.notices.remind',
  'engagementNoticesAcknowledge',
] as const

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
    publishedAt: '2026-11-27T01:00:00Z',
    retractedAt: null,
    expiresAt: null,
    authorName: '合成管理员',
    requiresAck: true,
    acknowledged: false,
    acknowledgementCount: 0,
    audienceCount: 20,
    approvalCaseId: null,
    approvedAt: null,
    archivedAt: null,
    templateCode: null,
    templateVersion: null,
    logicalId: 7,
    revisionNo: 1,
    previousRevisionId: null,
    isCurrent: true,
    ...overrides,
  }
}

function seedSession(capabilities: string[], pageActions: string[] = [...NOTICE_ACTIONS]) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities,
    pageActions: { notices: pageActions },
  })
  return pinia
}

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/notices', name: 'notices', component: { template: '<div />' } },
      { path: '/workflow/cases/:id', name: 'workflow-case-detail', component: { template: '<div />' } },
    ],
  })
}

async function mountPage(
  options: {
    path?: string
    capabilities?: string[]
    pageActions?: string[]
  } = {},
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities: options.capabilities ?? ['engagement.notice.read', 'engagement.notice.manage', 'engagement.notice.publish'],
    pageActions: { notices: options.pageActions ?? [...NOTICE_ACTIONS] },
  })
  const router = makeRouter()
  await router.push(options.path ?? '/notices')
  await router.isReady()
  grantUi('platform.notice', ['read', 'create', 'update', 'publish', 'archive', 'delete'])
  const wrapper = mount(NoticesPage, {
    global: {
      components: { UiPermissionGate }, plugins: [ElementPlus, pinia, router],
      stubs: {
        teleport: true,
        ElSelect: NativeSelectStub,
        ElOption: NativeOptionStub,
      },
    },
  })
  await flushPromises()
  return { wrapper, router }
}

function mockListAndCatalogs(items: Notice[] = [notice()]): void {
  resource.get.mockImplementation((path: string) => {
    if (path === '/v1/engagement/notices') {
      return Promise.resolve({ items, total: items.length, page: 1, page_size: 20 })
    }
    if (path === '/v1/org-units/tree') return Promise.resolve({ items: [] })
    if (path === '/v1/roles') return Promise.resolve({ roles: [] })
    return Promise.reject(new Error(`Unexpected path ${path}`))
  })
}

function noticeListCalls(): number {
  return resource.get.mock.calls.filter(([path]) => path === '/v1/engagement/notices').length
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
  resource.put.mockReset()
  resource.delete.mockReset()
})

  it('hides notice writes when only the entry is granted', async () => {
    mockListAndCatalogs([notice({ status: 'DRAFT' })])
    const { wrapper } = await mountPage()
    grantUi('platform.notice', ['read'])
    await flushPromises()
    expect(wrapper.find('[data-testid="notice-create"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-edit-7"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-publish-7"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-archive-7"]').exists()).toBe(false)
    wrapper.unmount()
  })

describe('notice lifecycle transport', () => {
  it('normalizes array and paged object list responses without inventing rows', async () => {
    resource.get
      .mockResolvedValueOnce([notice()])
      .mockResolvedValueOnce({
        items: [notice({ id: 8, revisionNo: 2, logicalId: 7, previousRevisionId: 7 })],
        total: 9,
        page: 2,
        page_size: 5,
      })

    const legacy = await listNotices({ filter: 'all', page: 1, pageSize: 20 })
    const paged = await listNotices({ filter: 'managed', page: 2, pageSize: 5 })

    expect(resource.get).toHaveBeenNthCalledWith(1, '/v1/engagement/notices', {
      filter: 'all',
      status: undefined,
      q: undefined,
      page: 1,
      page_size: 20,
    })
    expect(legacy.items).toHaveLength(1)
    expect(legacy.total).toBe(1)
    expect(legacy.page).toBe(1)
    expect(paged.items[0]).toMatchObject({ id: 8, logicalId: 7, revisionNo: 2, previousRevisionId: 7 })
    expect(paged.total).toBe(9)
    expect(paged.page).toBe(2)
    expect(paged.pageSize).toBe(5)
  })
})

describe('notice composer draft semantics', () => {
  it('saves a new draft without publishing or notifying', async () => {
    const pinia = seedSession(['engagement.notice.manage'])
    const saved = notice({ id: 88, title: '新的合成公告', status: 'DRAFT' })
    resource.post.mockResolvedValue(saved)
    const router = makeRouter()
    await router.push('/notices')
    await router.isReady()
    const wrapper = mount(NoticeComposer, {
      props: { open: true, orgUnits: [], roles: [] },
      global: {
        components: { UiPermissionGate }, plugins: [ElementPlus, pinia, router],
        stubs: { teleport: true, ElSelect: NativeSelectStub, ElOption: NativeOptionStub },
      },
    })
    await flushPromises()

    await wrapper.get('[data-testid="notice-title"]').setValue('新的合成公告')
    await wrapper.get('[data-testid="notice-body"]').setValue('这是一条至少十个字的合成公告正文。')
    await wrapper.get('[data-testid="notice-save-draft"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices',
      expect.objectContaining({ title: '新的合成公告', body: '这是一条至少十个字的合成公告正文。', audience: 'ALL' }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(resource.post).not.toHaveBeenCalledWith(
      '/v1/engagement/notices/88/publish',
      expect.anything(),
      expect.anything(),
    )
    expect(wrapper.emitted('saved')?.[0]?.[0]).toMatchObject({ id: 88, status: 'DRAFT' })
    wrapper.unmount()
    await flushPromises()
  })

  it('does not bypass the drawer dirty-close confirmation', async () => {
    const pinia = seedSession(['engagement.notice.manage'])
    const router = makeRouter()
    await router.push('/notices')
    await router.isReady()
    const wrapper = mount(NoticeComposer, {
      props: { open: true, orgUnits: [], roles: [] },
      global: {
        components: { UiPermissionGate }, plugins: [ElementPlus, pinia, router],
        stubs: { teleport: true, ElSelect: NativeSelectStub, ElOption: NativeOptionStub },
      },
    })
    await flushPromises()

    await wrapper.get('[data-testid="notice-title"]').setValue('未保存的合成公告标题')
    await flushPromises()
    expect(wrapper.emitted('closed')).toBeUndefined()

    const drawer = wrapper.findComponent({ name: 'FormDrawer' })
    drawer.vm.$emit('close-request')
    await flushPromises()

    expect(wrapper.emitted('closed')).toBeUndefined()
    expect(wrapper.find('[data-testid="notice-composer"]').exists()).toBe(true)
    wrapper.unmount()
    await flushPromises()
  })

  it('saves the current draft before submitting it for approval', async () => {
    const pinia = seedSession(['engagement.notice.manage'])
    resource.patch.mockResolvedValue(notice({ id: 7, title: '已编辑的合成公告', status: 'DRAFT' }))
    resource.post.mockResolvedValue({
      notice: notice({ id: 7, title: '已编辑的合成公告', status: 'PENDING_APPROVAL' }),
      noticeStatus: 'PENDING_APPROVAL',
      applicationStatus: 'SUBMITTED',
      caseId: 31,
    })
    const router = makeRouter()
    await router.push('/notices')
    await router.isReady()
    const wrapper = mount(NoticeComposer, {
      props: { open: true, notice: notice({ id: 7, status: 'DRAFT' }) },
      global: {
        components: { UiPermissionGate }, plugins: [ElementPlus, pinia, router],
        stubs: { teleport: true, ElSelect: NativeSelectStub, ElOption: NativeOptionStub },
      },
    })
    await flushPromises()

    await wrapper.get('[data-testid="notice-title"]').setValue('已编辑的合成公告')
    await flushPromises()
    await wrapper.get('[data-testid="notice-submit"]').trigger('click')
    await flushPromises()

    expect(resource.patch).toHaveBeenCalledWith(
      '/v1/engagement/notices/7',
      expect.objectContaining({ title: '已编辑的合成公告' }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices/7/submit',
      {},
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    const patchOrder = resource.patch.mock.invocationCallOrder.at(-1) ?? 0
    const submitOrder = resource.post.mock.invocationCallOrder.at(-1) ?? 0
    expect(patchOrder).toBeLessThan(submitOrder)
    wrapper.unmount()
    await flushPromises()
  })

  it('does not show publish for an approved notice without the publish action key', async () => {
    const pinia = seedSession(
      ['engagement.notice.manage', 'engagement.notice.publish'],
      ['engagement.notices.update'],
    )
    const router = makeRouter()
    await router.push('/notices')
    await router.isReady()
    const wrapper = mount(NoticeComposer, {
      props: { open: true, notice: notice({ status: 'APPROVED', storedStatus: 'APPROVED' }) },
      global: {
        components: { UiPermissionGate }, plugins: [ElementPlus, pinia, router],
        stubs: {
          teleport: true,
          ElSelect: NativeSelectStub,
          ElOption: NativeOptionStub,
        },
      },
    })
    await flushPromises()

    expect(wrapper.find('[data-testid="notice-publish"]').exists()).toBe(false)
    wrapper.unmount()
    await flushPromises()
  })

  it('offers create-next-revision instead of in-place edit for a retracted revision', async () => {
    const pinia = seedSession(['engagement.notice.manage'])
    resource.post.mockResolvedValue(notice({ id: 9, status: 'DRAFT', revisionNo: 2, previousRevisionId: 7 }))
    const router = makeRouter()
    await router.push('/notices')
    await router.isReady()
    const wrapper = mount(NoticeComposer, {
      props: { open: true, notice: notice({ status: 'RETRACTED', storedStatus: 'RETRACTED' }) },
      global: {
        components: { UiPermissionGate }, plugins: [ElementPlus, pinia, router],
        stubs: { teleport: true, ElSelect: NativeSelectStub, ElOption: NativeOptionStub },
      },
    })
    await flushPromises()

    expect(wrapper.find('[data-testid="notice-save-draft"]').exists()).toBe(false)
    await wrapper.get('[data-testid="notice-create-revision"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices/7/revisions',
      {},
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.emitted('saved')?.[0]?.[0]).toMatchObject({ id: 9, revisionNo: 2, status: 'DRAFT' })
    wrapper.unmount()
    await flushPromises()
  })
})

describe('notice workspace lifecycle UI', () => {
  it('renders PageShell and DataTable and queries exactly once per explicit search action', async () => {
    mockListAndCatalogs([notice()])
    const { wrapper } = await mountPage()
    expect(wrapper.findComponent(PageShell).exists()).toBe(true)
    expect(wrapper.findComponent(DataTable).exists()).toBe(true)
    expect(noticeListCalls()).toBe(1)

    await wrapper.get('[data-testid="notice-filter-select"]').setValue('managed')
    await flushPromises()
    expect(noticeListCalls()).toBe(1)

    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()
    expect(noticeListCalls()).toBe(2)

    await wrapper.get('[data-testid="notice-filter-reset"]').trigger('click')
    await flushPromises()
    expect(noticeListCalls()).toBe(3)
  })

  it('sends keyword and lifecycle status to the server and keeps the server total', async () => {
    mockListAndCatalogs([notice()])
    const { wrapper } = await mountPage()
    expect(noticeListCalls()).toBe(1)

    await wrapper.get('[data-testid="notice-status-select"]').setValue('DRAFT')
    await wrapper.get('[data-testid="notice-filter-query"]').setValue('合成关键词')
    await flushPromises()
    expect(noticeListCalls()).toBe(1)

    await wrapper.get('form[role="search"]').trigger('submit')
    await flushPromises()

    const lastCall = resource.get.mock.calls.filter(([path]) => path === '/v1/engagement/notices').at(-1)
    expect(lastCall?.[1]).toMatchObject({
      filter: 'all',
      status: 'DRAFT',
      q: '合成关键词',
      page: 1,
      page_size: 20,
    })
    expect(wrapper.text()).toContain('共 1 条')
  })

  it('shows only restore-trash for a trashed row and never ordinary authoring actions', async () => {
    mockListAndCatalogs([
      notice({ id: 7, status: 'RETRACTED', storedStatus: 'RETRACTED', trashed: true }),
      notice({ id: 8, status: 'DRAFT', storedStatus: 'DRAFT', trashed: false }),
    ])
    const { wrapper } = await mountPage({ path: '/notices?filter=trash' })
    await flushPromises()

    expect(wrapper.find('[data-testid="notice-restore-trash-7"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="notice-edit-7"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-submit-7"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-archive-7"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-restore-7"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-trash-7"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-trashed-marker"]').exists()).toBe(true)

    expect(wrapper.find('[data-testid="notice-restore-trash-8"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="notice-edit-8"]').exists()).toBe(true)
  })

  it('keeps archive and recoverable trash actions distinct and manager-gated', async () => {
    mockListAndCatalogs([notice({ status: 'DRAFT', storedStatus: 'DRAFT' })])
    const { wrapper } = await mountPage()
    expect(wrapper.get('[data-testid="notice-archive-7"]').text()).toContain('归档')
    expect(wrapper.get('[data-testid="notice-trash-7"]').text()).toContain('回收站')
    expect(wrapper.find('[data-testid="notice-restore-trash-7"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="notice-archive-7"]').text()).not.toContain('删除')
    expect(wrapper.get('[data-testid="notice-trash-7"]').text()).not.toContain('永久')
  })

  it('renders revision history inside the existing detail drawer', async () => {
    const current = notice({
      id: 8,
      status: 'DRAFT',
      storedStatus: 'DRAFT',
      revisionNo: 2,
      previousRevisionId: 7,
      logicalId: 7,
    })
    const prior = notice({
      id: 7,
      status: 'RETRACTED',
      storedStatus: 'RETRACTED',
      revisionNo: 1,
      previousRevisionId: null,
      logicalId: 7,
      isCurrent: false,
    })
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/engagement/notices') {
        return Promise.resolve({ items: [current], total: 1, page: 1, page_size: 20 })
      }
      if (path === '/v1/engagement/notices/8') return Promise.resolve(current)
      if (path === '/v1/engagement/notices/8/revisions') {
        return Promise.resolve({ items: [current, prior], total: 2 })
      }
      if (path === '/v1/org-units/tree') return Promise.resolve({ items: [] })
      if (path === '/v1/roles') return Promise.resolve({ roles: [] })
      return Promise.reject(new Error(`Unexpected path ${path}`))
    })
    const { wrapper } = await mountPage({ path: '/notices?notice=8&tab=content' })
    await flushPromises()

    const history = wrapper.get('[data-testid="notice-revision-history"]')
    expect(history.text()).toContain('版本 2')
    expect(history.text()).toContain('版本 1')
    expect(history.text()).toContain('当前')
    expect(history.text()).toContain('已撤回')
  })

  it('does not render publish without the exact publish action key even when the capability is present', async () => {
    mockListAndCatalogs([notice({ status: 'APPROVED', storedStatus: 'APPROVED' })])
    const { wrapper } = await mountPage({
      capabilities: ['engagement.notice.read', 'engagement.notice.manage', 'engagement.notice.publish'],
      pageActions: ['engagementNoticesAcknowledge'],
    })
    grantUi('platform.notice', ['read', 'create', 'update', 'archive', 'delete'])
    await flushPromises()
    expect(wrapper.find('[data-testid="notice-publish-7"]').exists()).toBe(false)
  })

  it('uses only V2.5 tokens in the notice page and composer scoped styles', () => {
    for (const relative of [
      'src/modules/reporting/pages/NoticesPage.vue',
      'src/modules/reporting/components/NoticeComposer.vue',
    ]) {
      const source = readFileSync(resolve(process.cwd(), relative), 'utf8')
      const style = source.match(/<style\s+scoped>([\s\S]*?)<\/style>/)?.[1] ?? ''
      expect(style, relative).not.toMatch(/#[0-9a-f]{3,8}\b/i)
      expect(style, relative).not.toMatch(/\b(?:padding|margin|gap)\s*:\s*\d+px\b/i)
      expect(style, relative).not.toMatch(/transition\s*:\s*all\b/i)
    }
  })
})
