import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ElementPlus from 'element-plus'
import { defineComponent } from 'vue'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import UiPermissionGate from '@/components/UiPermissionGate.vue'

const resource = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/api/resourceClient', () => ({
  resourceGet: resource.get,
  resourcePost: resource.post,
  resourcePatch: resource.patch,
  resourceDelete: resource.delete,
}))

import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import ContractWorkspacePage from '@/modules/people/contracts/pages/ContractWorkspacePage.vue'
import ContractDetailPage from '@/modules/people/contracts/pages/ContractDetailPage.vue'
import ContractVersionList from '@/modules/people/contracts/components/ContractVersionList.vue'
import { changeTypeLabel, createContract, getContract, listContracts, listContractVersions } from '@/modules/people/contracts/api'

// eslint-disable-next-line vue/one-component-per-file
const OverlayStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue', 'close'],
  template: `<div v-if="modelValue" v-bind="$attrs" class="el-overlay-stub" role="dialog">
    <h2 v-if="title">{{ title }}</h2>
    <slot />
    <slot name="footer" />
  </div>`,
})

// Element Plus inputs are rendered as native controls here so v-model updates
// can be exercised without the real overlay/teleport internals in jsdom.
// eslint-disable-next-line vue/one-component-per-file
const NativeInputStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: [String, Number], default: '' } },
  emits: ['update:modelValue'],
  setup(_props, { emit }) {
    return {
      onInput: (event: Event) => {
        emit('update:modelValue', (event.target as HTMLInputElement).value)
      },
    }
  },
  template: `<input v-bind="$attrs" :value="modelValue" @input="onInput" />`,
})

// eslint-disable-next-line vue/one-component-per-file
const NativeSelectStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: { type: [String, Number, Array], default: '' } },
  emits: ['update:modelValue', 'visible-change'],
  setup(_props, { emit }) {
    return {
      onChange: (event: Event) => {
        emit('update:modelValue', (event.target as HTMLSelectElement).value)
      },
      onClick: () => emit('visible-change', true),
    }
  },
  template: `<select v-bind="$attrs" :value="modelValue" @change="onChange" @click="onClick"><slot /></select>`,
})

// eslint-disable-next-line vue/one-component-per-file
const NativeOptionStub = defineComponent({
  props: { value: { type: [String, Number], default: '' }, label: { type: String, default: '' } },
  template: `<option :value="value">{{ label }}</option>`,
})

const CONTRACTS = [
  {
    id: 31,
    employment_id: 1,
    employee_no: 'DEMO-0001',
    employee_name: '合成员工甲',
    contract_no: 'CT-2026-0031',
    contract_type: 'FIXED_TERM',
    start_date: '2026-01-01',
    end_date: '2026-11-30',
    signed_on: '2025-12-20',
    status: 'ACTIVE',
    version: 2,
    previous_contract_id: 30,
    renewed_by_id: null,
    days_to_expiry: 7,
  },
  {
    id: 32,
    employment_id: 2,
    employee_no: 'DEMO-0002',
    employee_name: '合成员工乙',
    contract_no: 'CT-2026-0032',
    contract_type: 'OPEN_ENDED',
    start_date: '2026-01-01',
    end_date: null,
    signed_on: '2025-12-20',
    status: 'ACTIVE',
    version: 1,
    previous_contract_id: null,
    renewed_by_id: null,
    days_to_expiry: null,
  },
  {
    id: 33,
    employment_id: 3,
    employee_no: 'DEMO-0003',
    employee_name: '合成员工丙',
    contract_no: 'CT-2025-0033',
    contract_type: 'INTERNSHIP',
    start_date: '2025-01-01',
    end_date: '2025-12-31',
    signed_on: '2024-12-20',
    status: 'TERMINATED',
    version: 1,
    previous_contract_id: null,
    renewed_by_id: null,
    days_to_expiry: -331,
  },
]

const CONTRACT_STATUS_CASES = [
  { state: 'DRAFT', row: { status: 'DRAFT', start_date: '2027-01-01', end_date: '2027-12-31' }, label: '草稿', activate: true, mutate: false },
  { state: 'PENDING_EFFECTIVE', row: { status: 'PENDING_EFFECTIVE', start_date: '2027-01-01', end_date: '2027-12-31' }, label: '待生效', activate: true, mutate: false },
  { state: 'EFFECTIVE', row: { status: 'ACTIVE', end_date: null, days_to_expiry: null }, label: '生效中', activate: false, mutate: true },
  { state: 'EXPIRING', row: { status: 'EXPIRING' }, label: '即将到期', activate: false, mutate: true },
  { state: 'EXPIRED', row: { status: 'ACTIVE', end_date: '2026-11-22', days_to_expiry: -1 }, label: '已到期', activate: false, mutate: false },
  { state: 'TERMINATED', row: { status: 'TERMINATED' }, label: '已终止', activate: false, mutate: false },
  { state: 'RENEWED', row: { status: 'RENEWED' }, label: '已续签', activate: false, mutate: false },
  { state: 'ARCHIVED', row: { status: 'ARCHIVED' }, label: '已归档', activate: false, mutate: false },
  { state: 'UNKNOWN', row: { status: 'UNKNOWN' }, label: '未知状态', activate: false, mutate: false },
]

const EMPLOYEES = [
  { employment_id: 1, person_name: '合成员工甲', employee_no: 'DEMO-0001', status: 'ACTIVE' },
  { employment_id: 2, person_name: '合成员工乙', employee_no: 'DEMO-0002', status: 'ACTIVE' },
]

const VERSIONS = [
  {
    id: 101,
    contract_id: 31,
    employment_id: 1,
    change_type: 'CREATION',
    terms_version: 1,
    document_version: 1,
    effective_from: '2026-01-01',
    effective_to: '2026-11-30',
    reason: '首次签订',
    recorded_at: '2025-12-20T08:00:00Z',
    snapshot: {
      contract_no: 'CT-2026-0031',
      signed_on: '2025-12-20',
      signer: '合成签署人',
      work_location: '上海合成办公室',
      probation_end_date: '2026-04-01',
    },
  },
  {
    id: 102,
    contract_id: 31,
    employment_id: 1,
    change_type: 'RENEWAL',
    terms_version: 2,
    document_version: 1,
    effective_from: '2026-11-01',
    effective_to: '2026-11-30',
    reason: '续签合成测试',
    recorded_at: '2026-10-20T08:00:00Z',
    snapshot: {
      contract_no: 'CT-2026-0031',
      signed_on: '2026-10-20',
      signer: '合成签署人',
      previous_contract_id: 30,
    },
  },
]

const ATTACHMENTS = [
  {
    id: 501,
    employment_id: 1,
    category: 'CONTRACT',
    version: 1,
    original_name: '合成劳动合同.pdf',
    mime: 'application/pdf',
    size_bytes: 1024,
    signed_at: '2025-12-20T00:00:00Z',
    expires_at: null,
    retention_class: 'CONTRACT_7Y',
    legal_hold: true,
    created_at: '2025-12-20T08:00:00Z',
  },
]

function listEnvelope(items: unknown[]) {
  return { items, page: 1, page_size: 100, total: items.length, partial: false, partial_reason: null }
}

function projectionEnvelope(items: unknown[], extra: Record<string, unknown> = {}) {
  return {
    items,
    page: 1,
    page_size: 100,
    total: items.length,
    as_of: '2026-11-23',
    freshness: 'LIVE',
    source_hash: 'a'.repeat(64),
    partial: false,
    partial_reason: null,
    drilldown: null,
    ...extra,
  }
}

function mockWorkspaceGet(): void {
  resource.get.mockImplementation((path: string) => {
    if (path === '/v1/employments/contracts') return Promise.resolve(projectionEnvelope(CONTRACTS))
    if (path === '/v1/employees') return Promise.resolve(listEnvelope(EMPLOYEES))
    return Promise.reject(new Error(`Unexpected GET ${path}`))
  })
}

function piniaWith(capabilities: string[], component: typeof ContractWorkspacePage | typeof ContractDetailPage = ContractWorkspacePage) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const session = useSessionStore()
  session.capabilities = capabilities
  session.pageActions = {
    'hr-contracts': ['createContractTemplate', 'publishContractTemplate'],
  }
  session.uiBusinessPermissions = component === ContractDetailPage
    ? [{ permission_key: 'people.contract.detail', page_code: 'hr-contracts-by-id', operations: ['read', 'update'] }]
    : [{ permission_key: 'people.contract', page_code: 'hr-contracts', operations: ['read', 'create', 'update', 'archive', 'restore'] }]
  session.status = 'authenticated'
  return pinia
}

async function mountPage(
  component: typeof ContractWorkspacePage | typeof ContractDetailPage,
  path: string,
  capabilities: string[] = [
    'people.contract.read',
    'people.contract.manage',
    'people.contract.amend',
    'people.contract.terminate',
    'people.document.read',
  ],
): Promise<VueWrapper> {
  const pinia = piniaWith(capabilities, component)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/hr/contracts', name: 'hr-contracts', component: { template: '<div />' } },
      { path: '/hr/contracts/:id', name: 'hr-contracts-by-id', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  await router.isReady()

  const wrapper = mount(component, {
    global: {
      components: { UiPermissionGate }, plugins: [pinia, router, ElementPlus],
      stubs: {
        ElDrawer: OverlayStub,
        ElDialog: OverlayStub,
        ElPagination: true,
        ElInput: NativeInputStub,
        ElDatePicker: NativeInputStub,
        ElSelect: NativeSelectStub,
        ElOption: NativeOptionStub,
        teleport: true,
      },
    },
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  resource.get.mockReset()
  resource.post.mockReset()
  resource.patch.mockReset()
  resource.delete.mockReset()
  resource.post.mockResolvedValue({})
  mockWorkspaceGet()
})

  it.each(['DRAFT', 'PENDING_EFFECTIVE', 'ACTIVE'])('hides %s contract detail mutations when only the entry is granted', async (status) => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/1/contracts/31') return Promise.resolve({ ...CONTRACTS[0], status })
      if (path === '/v1/employment-contracts/31/amendments') return Promise.resolve(projectionEnvelope(VERSIONS))
      if (path === '/v1/employments/1/document-files') return Promise.resolve(projectionEnvelope(ATTACHMENTS))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })
    const wrapper = await mountPage(ContractDetailPage, '/hr/contracts/31?employment_id=1')
    useSessionStore().uiBusinessPermissions = [{ permission_key: 'people.contract.detail', page_code: 'hr-contracts-by-id', operations: ['read'] }]
    await flushPromises()
    expect(wrapper.find('[data-testid="contract-amend"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="contract-terminate"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="contract-activate"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="contract-detail"]').text()).toContain('CT-2026-0031')
    expect(resource.post).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each(['DRAFT', 'PENDING_EFFECTIVE', 'ACTIVE'])('shows only legal %s contract detail mutations when the exact update operation is granted', async (status) => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/1/contracts/31') return Promise.resolve({ ...CONTRACTS[0], status })
      if (path === '/v1/employment-contracts/31/amendments') return Promise.resolve(projectionEnvelope(VERSIONS))
      if (path === '/v1/employments/1/document-files') return Promise.resolve(projectionEnvelope(ATTACHMENTS))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })
    const wrapper = await mountPage(ContractDetailPage, '/hr/contracts/31?employment_id=1')
    useSessionStore().uiBusinessPermissions = [{ permission_key: 'people.contract.detail', page_code: 'hr-contracts-by-id', operations: ['read', 'update'] }]
    await flushPromises()
    expect(wrapper.find('[data-testid="contract-activate"]').exists()).toBe(status !== 'ACTIVE')
    expect(wrapper.find('[data-testid="contract-amend"]').exists()).toBe(status === 'ACTIVE')
    expect(wrapper.find('[data-testid="contract-terminate"]').exists()).toBe(status === 'ACTIVE')
    wrapper.unmount()
  })

describe('contract workspace', () => {
  it('lazily selects an exact published template for native create without copying its body', async () => {
    const template = { id: 51, code: 'CT-PUBLISHED', name: '合成模板', version: 2, status: 'PUBLISHED', body: 'Synthetic template body' }
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/contracts') return Promise.resolve(projectionEnvelope(CONTRACTS))
      if (path === '/v1/employees') return Promise.resolve(listEnvelope(EMPLOYEES))
      if (path === '/v1/contract-templates') return Promise.resolve(projectionEnvelope([template]))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })
    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts')
    try {
      await wrapper.get('[data-testid="contract-create"]').trigger('click')
      await flushPromises()
      expect(resource.get.mock.calls.filter(([path]) => path === '/v1/contract-templates')).toHaveLength(0)
      expect(wrapper.get('[data-testid="contract-template"]').element).toHaveProperty('value', '')
      await wrapper.get('[data-testid="contract-template"]').trigger('click')
      await flushPromises()
      expect(resource.get).toHaveBeenCalledWith('/v1/contract-templates', expect.objectContaining({
        as_of: expect.any(String), status: 'PUBLISHED', page: 1,
      }))
      expect(wrapper.get('[data-testid="contract-template-option-51"]').text()).toContain('合成模板')
      expect(wrapper.get('[data-testid="contract-template-option-51"]').text()).toContain('第 2 版')
      expect(wrapper.get('[data-testid="contract-template"]').element).toHaveProperty('value', '')
      await wrapper.get('[data-testid="contract-template"]').setValue('51')
      wrapper.findComponent(EmployeePicker).vm.$emit('update:modelValue', 1)
      await wrapper.get('[data-testid="contract-no"]').setValue('CT-2027-0051')
      await wrapper.get('[data-testid="contract-start"]').setValue('2027-01-01')
      await wrapper.get('[data-testid="contract-end"]').setValue('2027-12-31')
      await wrapper.get('[data-testid="contract-save"]').trigger('click')
      await flushPromises()
      expect(resource.post).toHaveBeenCalledWith('/v1/employments/1/contracts', expect.objectContaining({ template_id: 51 }), expect.any(Object))
      const body = resource.post.mock.calls[0]?.[1] as Record<string, unknown>
      expect(body).not.toHaveProperty('body')
      expect(body.terms_summary).toBeNull()
    } finally {
      wrapper.unmount()
    }
  })

  it('clears the optional template reference and maps invalid-template validation inline', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/contracts') return Promise.resolve(projectionEnvelope(CONTRACTS))
      if (path === '/v1/employees') return Promise.resolve(listEnvelope(EMPLOYEES))
      if (path === '/v1/contract-templates') return Promise.resolve(projectionEnvelope([
        { id: 51, code: 'CT-CLEAR', name: '合成可清空模板', version: 1, status: 'PUBLISHED' },
      ]))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })
    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts')
    try {
      await wrapper.get('[data-testid="contract-create"]').trigger('click')
      await flushPromises()
      await wrapper.get('[data-testid="contract-template"]').trigger('click')
      await flushPromises()
      await wrapper.get('[data-testid="contract-template"]').setValue('51')
      wrapper.findComponent(EmployeePicker).vm.$emit('update:modelValue', 1)
      await wrapper.get('[data-testid="contract-no"]').setValue('CT-2027-CLEAR')
      await wrapper.get('[data-testid="contract-start"]').setValue('2027-01-01')
      await wrapper.get('[data-testid="contract-end"]').setValue('2027-12-31')
      resource.post.mockRejectedValueOnce(new ApiError('VALIDATION_FAILED', '提交内容未通过校验', {
        status: 422, fieldErrors: { template_id: ['所选合同模板未发布。'] },
      }))
      await wrapper.get('[data-testid="contract-save"]').trigger('click')
      await flushPromises()
      await vi.waitFor(() => {
        expect(wrapper.get('[data-testid="contract-template-error"]').text()).toContain('所选合同模板未发布。')
      })
      expect(wrapper.find('[data-testid="contract-form-drawer"]').exists()).toBe(true)
      await wrapper.get('[data-testid="contract-template"]').setValue('')
      await wrapper.get('[data-testid="contract-save"]').trigger('click')
      await flushPromises()
      expect(resource.post).toHaveBeenLastCalledWith('/v1/employments/1/contracts', expect.objectContaining({ template_id: null }), expect.any(Object))
    } finally {
      wrapper.unmount()
    }
  })

  it.each([51, null, undefined])('keeps the optional template reference %s in create and cold-read API boundaries', async (templateId) => {
    const input = {
      employment_id: 1,
      contract_no: 'CT-TEMPLATE-API',
      contract_type: 'FIXED_TERM' as const,
      start_date: '2027-01-01', end_date: '2027-12-31', probation_end_date: null,
      work_location: null, signed_on: null, terms_summary: null, status: 'DRAFT' as const,
      reason: null, renewal_of_contract_id: null, template_id: templateId,
    }
    const expectedId = templateId ?? null
    resource.post.mockResolvedValueOnce({ ...CONTRACTS[0], template_id: expectedId })
    const created = await createContract(1, input)
    expect(resource.post).toHaveBeenCalledWith('/v1/employments/1/contracts', expect.objectContaining({ template_id: expectedId }), expect.any(Object))
    expect(created).toHaveProperty('template_id', expectedId)
    resource.get.mockResolvedValueOnce({ ...CONTRACTS[0], template_id: expectedId })
    expect(await getContract(1, 31)).toHaveProperty('template_id', expectedId)
  })

  it('uses the drilldown as_of query for the contract workspace ledger request', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/contracts') return Promise.resolve(projectionEnvelope(CONTRACTS, { as_of: '2026-12-10' }))
      if (path === '/v1/employees') return Promise.resolve(listEnvelope(EMPLOYEES))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })
    await mountPage(ContractWorkspacePage, '/hr/contracts?as_of=2026-12-10')
    expect(resource.get).toHaveBeenCalledWith(
      '/v1/employments/contracts',
      expect.objectContaining({ as_of: '2026-12-10', page: 1, page_size: 20 }),
    )
  })

  it('uses the drilldown as_of query for the contract detail request', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/1/contracts/31') return Promise.resolve(CONTRACTS[0])
      if (path === '/v1/employment-contracts/31/amendments') return Promise.resolve(projectionEnvelope(VERSIONS))
      if (path === '/v1/employments/1/document-files') return Promise.resolve(projectionEnvelope(ATTACHMENTS))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })
    await mountPage(ContractDetailPage, '/hr/contracts/31?employment_id=1&as_of=2026-12-10')
    expect(resource.get).toHaveBeenCalledWith('/v1/employments/1/contracts/31', { as_of: '2026-12-10' })
  })

  it('renders the live ledger with Chinese types, statuses, dates, renewal count and a server-side expiry tab', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/contracts') return Promise.resolve(projectionEnvelope(CONTRACTS))
      if (path === '/v1/employments/contracts/expiring') return Promise.resolve(projectionEnvelope([CONTRACTS[0]]))
      if (path === '/v1/employees') return Promise.resolve(listEnvelope(EMPLOYEES))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })
    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts')

    expect(resource.get).toHaveBeenCalledWith(
      '/v1/employments/contracts',
      expect.objectContaining({ as_of: expect.any(String), page: 1, page_size: 20 }),
    )
    expect(wrapper.get('[data-testid="contract-table"]').text()).toContain('合成员工甲')
    expect(wrapper.text()).toContain('CT-2026-0031')
    expect(wrapper.text()).toContain('固定期限')
    expect(wrapper.text()).toContain('即将到期')
    expect(wrapper.text()).toContain('生效中')
    expect(wrapper.text()).toContain('已终止')
    expect(wrapper.text()).toContain('续签 1 次')
    expect(wrapper.text()).not.toContain('FIXED_TERM')
    expect(wrapper.text()).not.toContain('TERMINATED')

    await wrapper.get('[data-testid="contract-tab-expiry"]').trigger('click')
    await flushPromises()

    expect(resource.get).toHaveBeenCalledWith(
      '/v1/employments/contracts/expiring',
      expect.objectContaining({ within_days: 60, as_of: expect.any(String) }),
    )
    expect(wrapper.get('[data-testid="contract-table"]').text()).toContain('CT-2026-0031')
    expect(wrapper.get('[data-testid="contract-table"]').text()).not.toContain('CT-2026-0032')
    expect(wrapper.get('[data-testid="contract-table"]').text()).not.toContain('CT-2025-0033')
  })

  it.each(CONTRACT_STATUS_CASES)('shows only legal list actions for $state', async ({ state, row, label, mutate }) => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/contracts') return Promise.resolve(projectionEnvelope([{ ...CONTRACTS[0], ...row }]))
      if (path === '/v1/employees') return Promise.resolve(listEnvelope(EMPLOYEES))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })
    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts?as_of=2026-11-23')
    try {
      const badge = wrapper.get('[data-testid="contract-table"] .status-badge')
      expect(badge.text()).toBe(label)
      if (state === 'PENDING_EFFECTIVE') expect(badge.classes()).toContain('status-badge--warning')
      expect(wrapper.find('[data-testid="contract-renew-31"]').exists()).toBe(mutate)
      expect(wrapper.find('[data-testid="contract-terminate-31"]').exists()).toBe(mutate)
      expect(wrapper.find('[data-testid="contract-activate"]').exists()).toBe(false)
      expect(resource.post).not.toHaveBeenCalled()
      expect(resource.patch).not.toHaveBeenCalled()
      expect(resource.delete).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it.each([
    { capability: 'people.contract.manage', renew: true, terminate: false },
    { capability: 'people.contract.terminate', renew: false, terminate: true },
  ])('keeps the list action capability $capability independent', async ({ capability, renew, terminate }) => {
    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts', ['people.contract.read', capability])
    try {
      expect(wrapper.find('[data-testid="contract-renew-31"]').exists()).toBe(renew)
      expect(wrapper.find('[data-testid="contract-terminate-31"]').exists()).toBe(terminate)
    } finally {
      wrapper.unmount()
    }
  })

  it.each([
    { operations: ['read'] },
    { operations: ['read', 'create'] },
    { operations: ['read', 'update'] },
  ])('requires the exact list update UI operation: $operations', async ({ operations }) => {
    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts')
    try {
      useSessionStore().uiBusinessPermissions = [
        { permission_key: 'people.contract', page_code: 'hr-contracts', operations },
        { permission_key: 'people.contract.detail', page_code: 'hr-contracts-by-id', operations: ['read', 'update'] },
      ]
      await flushPromises()
      expect(wrapper.get('[data-testid="contract-table"]').text()).toContain('CT-2026-0031')
      expect(wrapper.find('[data-testid="contract-renew-31"]').exists()).toBe(operations.includes('update'))
      expect(wrapper.find('[data-testid="contract-terminate-31"]').exists()).toBe(operations.includes('update'))
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('requires both contract manage capability and the exact create UI operation for the button and openCreate', async () => {
    const capabilityOnly = await mountPage(ContractWorkspacePage, '/hr/contracts')
    useSessionStore().uiBusinessPermissions = [{
      permission_key: 'people.contract',
      page_code: 'hr-contracts',
      operations: ['read'],
    }]
    await flushPromises()
    expect(capabilityOnly.find('[data-testid="contract-create"]').exists()).toBe(false)
    ;(capabilityOnly.vm as unknown as { openCreate: () => void }).openCreate()
    await flushPromises()
    expect(capabilityOnly.find('[data-testid="contract-form-drawer"]').exists()).toBe(false)
    capabilityOnly.unmount()

    const uiOnly = await mountPage(ContractWorkspacePage, '/hr/contracts', ['people.contract.read'])
    useSessionStore().uiBusinessPermissions = [{
      permission_key: 'people.contract',
      page_code: 'hr-contracts',
      operations: ['read', 'create'],
    }]
    await flushPromises()
    expect(uiOnly.find('[data-testid="contract-create"]').exists()).toBe(false)
    ;(uiOnly.vm as unknown as { openCreate: () => void }).openCreate()
    await flushPromises()
    expect(uiOnly.find('[data-testid="contract-form-drawer"]').exists()).toBe(false)
    uiOnly.unmount()

    const both = await mountPage(ContractWorkspacePage, '/hr/contracts')
    expect(both.find('[data-testid="contract-create"]').exists()).toBe(true)
    ;(both.vm as unknown as { openCreate: () => void }).openCreate()
    await flushPromises()
    expect(both.find('[data-testid="contract-form-drawer"]').exists()).toBe(true)
    both.unmount()
  })

  it('uses the Shanghai business day for the employee picker unless a start date is entered', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T16:30:00Z'))
    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts')
    try {
      await wrapper.get('[data-testid="contract-create"]').trigger('click')
      await flushPromises()
      expect(wrapper.findComponent(EmployeePicker).props('asOf')).toBe('2026-12-11')
      await wrapper.get('[data-testid="contract-start"]').setValue('2027-01-01')
      expect(wrapper.findComponent(EmployeePicker).props('asOf')).toBe('2027-01-01')
      await wrapper.get('[data-testid="contract-start"]').setValue('')
      expect(wrapper.findComponent(EmployeePicker).props('asOf')).toBe('2026-12-11')
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  it('validates contract dates and probation locally and maps a 422 for the contract number inline', async () => {
    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts')

    await wrapper.get('[data-testid="contract-create"]').trigger('click')
    await flushPromises()
    wrapper.findComponent({ name: 'EmployeePicker' }).vm.$emit('update:modelValue', 1)
    await wrapper.get('[data-testid="contract-no"]').setValue('CT-2027-0099')
    await wrapper.get('[data-testid="contract-start"]').setValue('2027-01-01')
    await wrapper.get('[data-testid="contract-end"]').setValue('2026-12-31')
    await wrapper.get('[data-testid="contract-save"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('结束日期必须晚于开始日期')
    expect(resource.post).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="contract-end"]').setValue('2027-12-31')
    await wrapper.get('[data-testid="contract-probation"]').setValue('2027-08-01')
    await wrapper.get('[data-testid="contract-save"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('试用期不得超过六个月')
    expect(resource.post).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="contract-probation"]').setValue('2027-04-01')
    await wrapper.get('[data-testid="contract-location"]').setValue('上海合成办公室')
    resource.post.mockRejectedValueOnce(
      new ApiError('VALIDATION_FAILED', '提交内容未通过校验', {
        status: 422,
        fieldErrors: { contract_no: ['合同编号已存在。'] },
      }),
    )
    await wrapper.get('[data-testid="contract-save"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/employments/1/contracts',
      expect.objectContaining({
        contract_no: 'CT-2027-0099',
        start_date: '2027-01-01',
        end_date: '2027-12-31',
        probation_end_date: '2027-04-01',
        work_location: '上海合成办公室',
        status: 'DRAFT',
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    expect(wrapper.text()).toContain('合同编号已存在。')
  })

  it('requires a renewal reason and shows the previous version before appending a new one', async () => {
    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts')

    await wrapper.get('[data-testid="contract-renew-31"]').trigger('click')
    await flushPromises()

    const comparison = wrapper.get('[data-testid="renewal-comparison"]')
    expect(comparison.text()).toContain('当前版本')
    expect(comparison.text()).toContain('CT-2026-0031')
    expect(comparison.text()).toContain('2026-01-01')

    await wrapper.get('[data-testid="contract-no"]').setValue('CT-2027-0031')
    await wrapper.get('[data-testid="contract-save"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('请填写续签原因')
    expect(resource.post).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="contract-start"]').setValue('2026-12-01')
    await wrapper.get('[data-testid="contract-end"]').setValue('2027-11-30')
    await wrapper.get('[data-testid="contract-reason"]').setValue('合成续签原因')
    await wrapper.get('[data-testid="contract-save"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/employments/1/contracts',
      expect.objectContaining({
        contract_no: 'CT-2027-0031',
        renewal_of_contract_id: 31,
        reason: '合成续签原因',
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it('shows the version timeline with signer, contract attachments and a termination confirmation naming the employee', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/1/contracts/31') return Promise.resolve(CONTRACTS[0])
      if (path === '/v1/employment-contracts/31/amendments') return Promise.resolve(projectionEnvelope(VERSIONS))
      if (path === '/v1/employments/1/document-files') return Promise.resolve(projectionEnvelope(ATTACHMENTS))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })

    const wrapper = await mountPage(ContractDetailPage, '/hr/contracts/31?employment_id=1')
    await flushPromises()

    const timeline = wrapper.get('[data-testid="contract-version-list"]')
    expect(timeline.text()).toContain('首次签订')
    expect(timeline.text()).toContain('续签合成测试')
    expect(timeline.text()).toContain('2026年1月1日')
    expect(timeline.text()).toContain('合成签署人')
    expect(wrapper.get('[data-testid="contract-attachments"]').text()).toContain('合成劳动合同.pdf')

    await wrapper.get('[data-testid="contract-terminate"]').trigger('click')
    await flushPromises()
    const dialog = wrapper.get('[data-testid="contract-terminate-dialog"]')
    expect(dialog.text()).toContain('合成员工甲')
    expect(dialog.text()).toContain('终止不可撤销')
    expect(dialog.text()).toContain('历史版本会保留')

    await wrapper.get('[data-testid="terminate-date"]').setValue('2026-11-30')
    await wrapper.get('[data-testid="terminate-reason"]').setValue('合成终止原因')
    resource.post.mockResolvedValueOnce({
      contract: { ...CONTRACTS[0], status: 'TERMINATED', end_date: '2026-11-30' },
      version: { id: 103, change_type: 'TERMINATION' },
    })
    await wrapper.get('[data-testid="terminate-confirm"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/employment-contracts/31/terminate',
      { effective_date: '2026-11-30', reason: '合成终止原因' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
  })

  it.each(['DRAFT', 'PENDING_EFFECTIVE'])('activates a %s contract through an explicit future effective date', async (status) => {
    const draft = { ...CONTRACTS[0], status, start_date: '2027-01-01', end_date: '2027-12-31' }
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/1/contracts/31') return Promise.resolve(draft)
      if (path === '/v1/employment-contracts/31/amendments') return Promise.resolve(projectionEnvelope(VERSIONS))
      if (path === '/v1/employments/1/document-files') return Promise.resolve(projectionEnvelope(ATTACHMENTS))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })

    const wrapper = await mountPage(ContractDetailPage, '/hr/contracts/31?employment_id=1')
    await flushPromises()

    expect(wrapper.find('[data-testid="contract-activate"]').exists()).toBe(true)
    await wrapper.get('[data-testid="contract-activate"]').trigger('click')
    const dialog = wrapper.get('[data-testid="contract-activate-dialog"]')
    expect(dialog.text()).toContain('合成员工甲')
    expect(dialog.text()).toContain('确认与签署起始日期一致')

    await wrapper.get('[data-testid="activate-date"]').setValue('2027-01-01')
    await wrapper.get('[data-testid="activate-reason"]').setValue('合成合同激活')
    resource.post.mockResolvedValueOnce({})
    await wrapper.get('[data-testid="activate-confirm"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/employment-contracts/31/activate',
      { effective_from: '2027-01-01', reason: '合成合同激活' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    wrapper.unmount()
  })

  it.each(CONTRACT_STATUS_CASES)('shows only legal detail actions for $state', async ({ state, row, label, activate, mutate }) => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/1/contracts/31') return Promise.resolve({ ...CONTRACTS[0], ...row })
      if (path === '/v1/employment-contracts/31/amendments') return Promise.resolve(projectionEnvelope(VERSIONS))
      if (path === '/v1/employments/1/document-files') return Promise.resolve(projectionEnvelope(ATTACHMENTS))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })
    const wrapper = await mountPage(ContractDetailPage, '/hr/contracts/31?employment_id=1&as_of=2026-11-23')
    try {
      const badge = wrapper.get('[data-testid="contract-detail-status"]')
      expect(badge.text()).toBe(label)
      if (state === 'PENDING_EFFECTIVE') expect(badge.classes()).toContain('status-badge--warning')
      expect(wrapper.find('[data-testid="contract-activate"]').exists()).toBe(activate)
      expect(wrapper.find('[data-testid="contract-amend"]').exists()).toBe(mutate)
      expect(wrapper.find('[data-testid="contract-terminate"]').exists()).toBe(mutate)
      expect(wrapper.find('[data-testid="contract-renew-31"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="contract-expired-alert"]').exists()).toBe(state === 'EXPIRED')
      expect(resource.post).not.toHaveBeenCalled()
      expect(resource.patch).not.toHaveBeenCalled()
      expect(resource.delete).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it.each(['PENDING_EFFECTIVE', 'ACTIVE'])('does not grant %s detail mutations through the list UI permission', async (status) => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/1/contracts/31') return Promise.resolve({ ...CONTRACTS[0], status })
      if (path === '/v1/employment-contracts/31/amendments') return Promise.resolve(projectionEnvelope(VERSIONS))
      if (path === '/v1/employments/1/document-files') return Promise.resolve(projectionEnvelope(ATTACHMENTS))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })
    const wrapper = await mountPage(ContractDetailPage, '/hr/contracts/31?employment_id=1')
    try {
      useSessionStore().uiBusinessPermissions = [
        { permission_key: 'people.contract.detail', page_code: 'hr-contracts-by-id', operations: ['read'] },
        { permission_key: 'people.contract', page_code: 'hr-contracts', operations: ['read', 'update'] },
      ]
      await flushPromises()
      expect(wrapper.get('[data-testid="contract-detail"]').text()).toContain('CT-2026-0031')
      expect(wrapper.find('[data-testid="contract-activate"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="contract-amend"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="contract-terminate"]').exists()).toBe(false)
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it.each(['PENDING_EFFECTIVE', 'ACTIVE'])('keeps %s detail readable without mutation capabilities', async (status) => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/1/contracts/31') return Promise.resolve({ ...CONTRACTS[0], status })
      if (path === '/v1/employment-contracts/31/amendments') return Promise.resolve(projectionEnvelope(VERSIONS))
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })
    const wrapper = await mountPage(ContractDetailPage, '/hr/contracts/31?employment_id=1', ['people.contract.read'])
    try {
      expect(wrapper.get('[data-testid="contract-detail"]').text()).toContain('CT-2026-0031')
      expect(wrapper.find('[data-testid="contract-activate"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="contract-amend"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="contract-terminate"]').exists()).toBe(false)
      expect(resource.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('renders forbidden, error, empty and partial states without fabricating rows', async () => {
    resource.get.mockRejectedValueOnce(
      new ApiError('FORBIDDEN', 'Forbidden', { status: 403, requestId: 'req-contract-403' }),
    )
    const forbidden = await mountPage(ContractWorkspacePage, '/hr/contracts', ['people.contract.read'])
    expect(forbidden.text()).toContain('无权限查看劳动合同')
    expect(forbidden.text()).toContain('req-contract-403')

    resource.get.mockRejectedValueOnce(
      new ApiError('INTERNAL', 'Synthetic outage', { status: 500, requestId: 'req-contract-500' }),
    )
    const failed = await mountPage(ContractWorkspacePage, '/hr/contracts')
    expect(failed.get('[data-testid="contracts-error"]').text()).toContain('req-contract-500')

    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/contracts') {
        return Promise.resolve(projectionEnvelope([], { partial: true, partial_reason: '部分合同版本不可读。' }))
      }
      if (path === '/v1/employees') return Promise.resolve(listEnvelope(EMPLOYEES))
      return Promise.resolve(listEnvelope([]))
    })
    const empty = await mountPage(ContractWorkspacePage, '/hr/contracts')
    expect(empty.get('[data-testid="contracts-empty"]').text()).toContain('暂无劳动合同')
    expect(empty.get('[data-testid="contracts-partial"]').text()).toContain('部分合同版本不可读')
    expect(empty.find('[data-testid="contract-table"]').exists()).toBe(false)
  })

  it('shows the loading state before the ledger resolves and never renders placeholder rows', async () => {
    resource.get.mockReturnValue(new Promise(() => {}))
    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts')
    expect(wrapper.get('[role="status"]').text()).toContain('正在加载劳动合同台账')
    expect(wrapper.find('[data-testid="contract-table"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('refuses manual employment-id entry when the employee directory is not readable', async () => {
    resource.get.mockImplementation((path: string) => {
      if (path === '/v1/employments/contracts') return Promise.resolve(projectionEnvelope(CONTRACTS))
      if (path === '/v1/employees') {
        return Promise.reject(new ApiError('FORBIDDEN', 'Forbidden', { status: 403 }))
      }
      return Promise.reject(new Error(`Unexpected GET ${path}`))
    })

    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts')
    await wrapper.get('[data-testid="contract-create"]').trigger('click')
    await flushPromises()

    await wrapper.findComponent(EmployeePicker).find('select').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="contract-employee-manual"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="contract-form-drawer"]').text()).toContain('没有读取员工目录的权限')

    await wrapper.get('[data-testid="contract-no"]').setValue('CT-2027-0007')
    await wrapper.get('[data-testid="contract-start"]').setValue('2027-01-01')
    await wrapper.get('[data-testid="contract-save"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="contract-form-drawer"]').text()).toContain('请选择员工')
    expect(resource.post).not.toHaveBeenCalled()
  })

  it('hides write actions from a read-only role', async () => {
    const wrapper = await mountPage(ContractWorkspacePage, '/hr/contracts', ['people.contract.read'])
    expect(wrapper.find('[data-testid="contract-create"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="contract-renew-31"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="contract-terminate-31"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="contract-table"]').text()).toContain('CT-2026-0031')
    expect(resource.post).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})

describe('contract version display boundary', () => {
  it.each([
    ['ACTIVATION', '激活', 'PENDING_EFFECTIVE', '待生效'],
    ['AMENDMENT', '变更', 'ACTIVE', '生效中'],
  ])('renders %s after fields while keeping metadata on the version row', async (changeType, label, status, statusLabel) => {
    const after = {
      status,
      signer: '合成新签署人',
      contract_no: 'CT-AFTER-0031',
      signed_on: '2026-12-01',
      work_location: '合成新办公室',
      probation_end_date: '2027-03-01',
      effective_from: '2099-01-01',
      effective_to: '2099-12-31',
      recorded_at: '2099-01-01T00:00:00Z',
      reason: '不应显示的快照原因',
    }
    const snapshot = {
      before: { status: 'DRAFT', signer: '合成旧签署人', contract_no: 'CT-BEFORE-0031' },
      after,
      status: 'TERMINATED',
      signer: '合成顶层签署人',
      contract_no: 'CT-TOP-0031',
      signed_on: '2000-01-01',
      work_location: '合成顶层办公室',
      probation_end_date: '2000-04-01',
    }
    const rawHistory = JSON.stringify(snapshot)
    resource.get.mockResolvedValueOnce(projectionEnvelope([{ ...VERSIONS[0], change_type: changeType, snapshot }]))

    const page = await listContractVersions(31)
    const version = page.items[0]!
    expect(version.snapshot).toBe(snapshot)
    expect(version.displaySnapshot).toBe(after)
    expect(JSON.stringify(version.snapshot)).toBe(rawHistory)
    expect(version.change_type_label).toBe(label)
    expect(version.status_label).toBe(statusLabel)
    expect(version.signer).toBe(after.signer)
    expect(version.effective_from).toBe(VERSIONS[0]!.effective_from)
    expect(version.effective_to).toBe(VERSIONS[0]!.effective_to)
    expect(version.recorded_at).toBe(VERSIONS[0]!.recorded_at)
    expect(version.reason).toBe(VERSIONS[0]!.reason)

    const wrapper = mount(ContractVersionList, { props: { versions: page.items } })
    try {
      const row = wrapper.get('[data-testid="contract-version-101"]')
      expect(row.get('strong').text()).toBe(label)
      expect(row.get('.status-badge').text()).toBe(statusLabel)
      expect(row.get('.contract-versions__dates').text()).toBe('2026年1月1日 至 2026年11月30日')
      expect(row.findAll('dd').map((cell) => cell.text())).toEqual([
        '合成新签署人', 'CT-AFTER-0031', '2026年12月1日', '合成新办公室', '2027年3月1日', VERSIONS[0]!.recorded_at,
      ])
      expect(row.get('.contract-versions__reason').text()).toBe('原因：首次签订')
      expect(row.text()).not.toContain('合成旧签署人')
      expect(row.text()).not.toContain('CT-TOP-0031')
      expect(row.text()).not.toContain('2099')
    } finally {
      wrapper.unmount()
    }
    expect(JSON.stringify(snapshot)).toBe(rawHistory)
    expect(resource.get).toHaveBeenCalledWith('/v1/employment-contracts/31/amendments', { page: 1, page_size: 100 })
    expect(resource.post).not.toHaveBeenCalled()
  })

  it('keeps a flat CREATION snapshot as the display snapshot', async () => {
    const snapshot = { ...VERSIONS[0]!.snapshot, status: 'DRAFT' }
    resource.get.mockResolvedValueOnce(projectionEnvelope([{ ...VERSIONS[0], snapshot }]))
    const page = await listContractVersions(31)
    const version = page.items[0]!
    expect(version.snapshot).toBe(snapshot)
    expect(version.displaySnapshot).toBe(snapshot)
    expect(version.change_type_label).toBe('签订')
    expect(version.status_label).toBe('草稿')
    expect(version.signer).toBe('合成签署人')
    const wrapper = mount(ContractVersionList, { props: { versions: page.items } })
    try {
      expect(wrapper.get('[data-testid="contract-version-101"]').findAll('dd').map((cell) => cell.text())).toEqual([
        '合成签署人', 'CT-2026-0031', '2025年12月20日', '上海合成办公室', '2026年4月1日', VERSIONS[0]!.recorded_at,
      ])
    } finally {
      wrapper.unmount()
    }
  })

  it.each([
    { name: 'null', after: null },
    { name: 'array', after: [] },
    { name: 'empty string', after: '' },
    { name: 'zero', after: 0 },
  ])('uses the original snapshot when after is not a record: $name', async ({ after }) => {
    const snapshot = { ...VERSIONS[0]!.snapshot, status: 'DRAFT', after }
    resource.get.mockResolvedValueOnce(projectionEnvelope([{ ...VERSIONS[0], snapshot }]))
    const page = await listContractVersions(31)
    expect(page.items[0]!.snapshot).toBe(snapshot)
    expect(page.items[0]!.displaySnapshot).toBe(snapshot)
    expect(page.items[0]!.signer).toBe('合成签署人')
    expect(page.items[0]!.status_label).toBe('草稿')
  })

  it.each([{}, { status: null, signer: null, signed_on: null, work_location: '', contract_no: 0, probation_end_date: null }])(
    'does not recover missing or cleared after fields from before or the top level: %j', async (after) => {
      const hidden = {
        status: 'ACTIVE', signer: '合成受限签署人', signed_on: '2026-01-01',
        work_location: '合成受限地点', contract_no: 'CT-HIDDEN', probation_end_date: '2026-04-01',
      }
      const snapshot = { ...hidden, before: { ...hidden }, after }
      const rawHistory = JSON.stringify(snapshot)
      resource.get.mockResolvedValueOnce(projectionEnvelope([{ ...VERSIONS[0], change_type: 'AMENDMENT', snapshot }]))
      const page = await listContractVersions(31)
      const version = page.items[0]!
      expect(version.snapshot).toBe(snapshot)
      expect(version.displaySnapshot).toBe(after)
      expect(version.signer).toBeNull()
      expect(version.status_label).toBe('已变更')
      const wrapper = mount(ContractVersionList, { props: { versions: page.items } })
      try {
        expect(wrapper.get('[data-testid="contract-version-101"]').findAll('dd').map((cell) => cell.text())).toEqual([
          '接口未返回', 'contract_no' in after ? '0' : '—', '—', '—', '—', VERSIONS[0]!.recorded_at,
        ])
        expect(wrapper.text()).not.toContain('合成受限')
        expect(wrapper.text()).not.toContain('CT-HIDDEN')
      } finally {
        wrapper.unmount()
      }
      expect(JSON.stringify(snapshot)).toBe(rawHistory)
    },
  )

  it.each([
    ['CREATION', '签订'], ['ACTIVATION', '激活'], ['AMENDMENT', '变更'], ['TERMINATION', '终止'], ['RENEWAL', '续签'],
  ])('labels the Lifecycle change type %s as %s', (changeType, label) => {
    expect(changeTypeLabel(changeType)).toBe(label)
  })

  it.each(['2026-11-23', '2027-02-01'])('maps pending status consistently without changing immutable history or advancing it at %s', async (asOf) => {
    const snapshot = { after: { status: 'PENDING_EFFECTIVE' } }
    const rawHistory = JSON.stringify(snapshot)
    resource.get.mockResolvedValueOnce(projectionEnvelope([{ ...VERSIONS[0], change_type: 'ACTIVATION', snapshot }]))
    const versions = await listContractVersions(31)
    expect(versions.items[0]!.status_label).toBe('待生效')
    expect(versions.items[0]!.snapshot).toBe(snapshot)
    expect(snapshot.after.status).toBe('PENDING_EFFECTIVE')
    resource.get.mockResolvedValueOnce(projectionEnvelope([{
      ...CONTRACTS[0], status: 'PENDING_EFFECTIVE', start_date: '2027-01-01', end_date: '2027-12-31',
    }], { as_of: asOf }))
    const contracts = await listContracts({ asOf })
    expect(contracts.items[0]!.status).toBe('PENDING_EFFECTIVE')
    expect(contracts.items[0]!.display_status).toBe('PENDING_EFFECTIVE')
    expect(contracts.items[0]!.display_status_label).toBe('待生效')
    expect(JSON.stringify(snapshot)).toBe(rawHistory)
    expect(resource.post).not.toHaveBeenCalled()
  })
})
