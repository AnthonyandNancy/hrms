import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import ElementPlus from 'element-plus'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import NoticeComposer from '@/modules/reporting/components/NoticeComposer.vue'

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
// operator flow can be exercised without popper teleports in jsdom.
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
    { path: '/notices', name: 'notices', component: { template: '<div />' } },
  ],
})

async function mountComposer(capabilities: string[]) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().$patch({
    status: 'authenticated',
    capabilities,
    pageActions: {
      notices: [
        'engagement.notices.create',
        'engagement.notices.update',
        'engagement.notices.create-revision',
        'engagement.notices.submit',
        'engagement.notices.publish-approved',
        'engagement.notices.audience-preview',
      ],
    },
  })

  await router.push('/notices')
  await router.isReady()
  const wrapper = mount(NoticeComposer, {
    props: {
      open: true,
      orgUnits: [{ id: 12, parentId: null, name: '人力资源部', label: '人力资源部' }],
      roles: [
        { code: 'HR_ADMIN', name: '人力资源管理员' },
        { code: 'EMPLOYEE', name: '员工' },
      ],
    },
    global: {
      plugins: [ElementPlus, pinia, router],
      stubs: { teleport: true, ElSelect: NativeSelectStub, ElOption: NativeOptionStub, ElCheckbox: true },
    },
  })
  await flushPromises()
  return wrapper
}

const savedDraft = {
  id: 77,
  title: '角色公告',
  summary: '合成公告正文',
  body: ['合成公告正文至少十个字。'],
  status: 'DRAFT',
  storedStatus: 'DRAFT',
  audience: 'ROLE',
  audienceLabel: '人力资源管理员',
  orgUnitIds: [],
  roleCodes: ['HR_ADMIN'],
  logicalId: 77,
  revisionNo: 1,
  previousRevisionId: null,
  isCurrent: true,
  publishedAt: '2026-11-27T01:00:00Z',
  retractedAt: null,
  expiresAt: null,
  authorName: null,
  requiresAck: true,
  acknowledged: false,
  acknowledgementCount: 0,
  audienceCount: 3,
  approvalCaseId: null,
  approvedAt: null,
  archivedAt: null,
  templateCode: null,
  templateVersion: null,
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
})

describe('notice role audience', () => {
  it('publishes a role audience and previews the real count', async () => {
    resource.post
      .mockResolvedValueOnce({
        audienceType: 'ROLE',
        audienceLabel: '人力资源管理员',
        orgUnitIds: [],
        roleCodes: ['HR_ADMIN'],
        recipientCount: 3,
        employmentCount: 5,
        linkedEmployeeCount: 3,
        hasAccountLinkedEmployees: true,
        resolvedOn: '2026-11-27',
      })
      .mockResolvedValueOnce(savedDraft)

    const wrapper = await mountComposer(['engagement.notice.manage'])
    await wrapper.get('[data-testid="notice-title"]').setValue('角色公告')
    await wrapper.get('[data-testid="notice-body"]').setValue('合成公告正文至少十个字。')
    await wrapper.get('[data-testid="notice-audience"]').setValue('ROLE')
    const roleSelect = wrapper.get('[data-testid="notice-role-select"]')
    const select = roleSelect.element as HTMLSelectElement
    expect(select.multiple).toBe(true)
    const option = Array.from(select.options).find((item) => item.value === 'HR_ADMIN')
    if (option === undefined) throw new Error('role option missing')
    option.selected = true
    await roleSelect.trigger('change')
    await flushPromises()

    await wrapper.get('[data-testid="notice-audience-preview"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices/audience-preview',
      expect.objectContaining({ audience: 'ROLE', roleCodes: ['HR_ADMIN'] }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.get('[data-testid="notice-audience-preview"]').text()).toContain('3 个可登录接收人')
    expect(wrapper.get('[data-testid="notice-audience-account-distinction"]').text()).toContain('员工记录 5 名')
    expect(wrapper.get('[data-testid="notice-audience-account-distinction"]').text()).toContain('已关联账号 3 名')

    await wrapper.get('[data-testid="notice-save-draft"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/engagement/notices',
      expect.objectContaining({ audience: 'ROLE', roleCodes: ['HR_ADMIN'] }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('does not invent roles when the role directory is unavailable', async () => {
    const wrapper = await mountComposer(['engagement.notice.manage'])
    await wrapper.setProps({ rolesUnavailable: true, roles: [] })

    await wrapper.get('[data-testid="notice-audience"]').setValue('ROLE')

    expect(wrapper.get('[data-testid="notice-roles-unavailable"]').text()).toContain('没有角色目录读取能力')
    expect(wrapper.get('[data-testid="notice-role-select"]').findAll('option')).toHaveLength(0)
  })
})
