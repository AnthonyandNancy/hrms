import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ImportWizard from '@/shared/ui/ImportWizard.vue'
import { ApiError } from '@/api/errors'

const axiosMock = vi.hoisted(() => ({
  post: vi.fn(),
  get: vi.fn(),
}))

vi.mock('axios', () => ({
  default: {
    post: axiosMock.post,
    get: axiosMock.get,
  },
}))

const api = vi.hoisted(() => ({
  listTypes: vi.fn(),
  upload: vi.fn(),
  validate: vi.fn(),
  commit: vi.fn(),
  retry: vi.fn(),
  refresh: vi.fn(),
  downloadTemplate: vi.fn(),
  errorsUrl: vi.fn(),
}))

vi.mock('@/modules/platform/imports/api', () => ({
  listImportTypes: api.listTypes,
  uploadImportFile: api.upload,
  validateImportJob: api.validate,
  commitImportJob: api.commit,
  retryFailedImportRows: api.retry,
  refreshImportJob: api.refresh,
  downloadImportTemplate: api.downloadTemplate,
  importErrorsUrl: api.errorsUrl,
}))

const type = {
  type: 'employees',
  label: '员工主数据',
  schemaVersion: 'v1',
  capability: 'people.employee.import',
  columns: [
    { key: 'employee_no', header: '员工编号', required: true, type: 'string', description: '公司内唯一' },
    { key: 'legal_name', header: '姓名', required: true, type: 'string', description: '法定姓名' },
    { key: 'email', header: '邮箱', required: false, type: 'string', description: '邮箱地址' },
    { key: 'mobile', header: '手机号', required: false, type: 'string', description: '手机号码' },
  ],
}

function job(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 41,
    type: 'employees',
    mode: 'create',
    schemaVersion: 'v1',
    format: 'csv',
    status: 'READY',
    originalName: 'employees.csv',
    totalRows: 2,
    validRows: 2,
    invalidRows: 0,
    committedRows: 0,
    failedRows: 0,
    previewHash: 'a'.repeat(64),
    preview: {
      total: 2,
      new: 2,
      update: 0,
      skipped: 0,
      error: 0,
      rows: [
        { sourceRow: 2, externalKey: 'E1', status: 'VALID', action: 'new', errorCode: null, field: null, message: null, old: null, new: null, conflicts: [] },
        { sourceRow: 3, externalKey: 'E2', status: 'VALID', action: 'new', errorCode: null, field: null, message: null, old: null, new: null, conflicts: [] },
      ],
    },
    expiresAt: '2026-11-30T00:00:00Z',
    validatedAt: '2026-11-29T00:00:00Z',
    committedAt: null,
    createdAt: '2026-11-29T00:00:00Z',
    updatedAt: '2026-11-29T00:00:00Z',
    rows: [],
    ...overrides,
  }
}

function mountWizard(props: Record<string, unknown> = {}): ReturnType<typeof mount> {
  return mount(ImportWizard as never, {
    props: { modelValue: true, ...props } as never,
    global: { plugins: [ElementPlus] },
    attachTo: document.body,
  }) as ReturnType<typeof mount>
}

async function openReadyPreview(wrapper: ReturnType<typeof mount>, previewJob: Record<string, unknown> = job()): Promise<void> {
  api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
  api.validate.mockResolvedValue(previewJob)
  await flushPromises()
  await wrapper.get('[data-testid="import-next-upload"]').trigger('click')

  const input = wrapper.find('input[type="file"]')
  Object.defineProperty(input.element, 'files', {
    value: [new File(['x'], 'employees.csv', { type: 'text/csv' })],
    configurable: true,
  })
  await input.trigger('change')
  await flushPromises()
  await wrapper.get('[data-testid="import-upload-validate"]').trigger('click')
  await flushPromises()
}

function clearingPreviewJob(): Record<string, unknown> {
  return job({
    mode: 'update',
    preview: {
      total: 2,
      new: 0,
      update: 2,
      skipped: 0,
      error: 0,
      requiresClearConfirmation: true,
      clearRows: [2, 4],
      rows: [
        { sourceRow: 2, externalKey: 'E1', status: 'VALID', action: 'update', errorCode: null, field: null, message: null, old: null, new: { mobile: 'clear' }, conflicts: [] },
        { sourceRow: 4, externalKey: 'E2', status: 'VALID', action: 'update', errorCode: null, field: null, message: null, old: null, new: { email: 'clear' }, conflicts: [] },
      ],
    },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  axiosMock.post.mockReset()
  axiosMock.get.mockReset()
  api.listTypes.mockResolvedValue([type])
  api.downloadTemplate.mockResolvedValue(undefined)
  api.errorsUrl.mockReturnValue('/v1/imports/jobs/41/errors.csv')
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('ImportWizard', () => {
  it('opens a legal controlled job id by refreshing its existing server job', async () => {
    const recovered = job({
      status: 'PARTIAL',
      committedRows: 1,
      failedRows: 1,
      rows: [
        { sourceRow: 3, externalKey: 'E2', validationStatus: 'VALID', action: 'new', errorCode: 'DOMAIN_ERROR', errorField: null, errorMessage: '部门不存在', entityType: null, entityId: null, resultStatus: 'FAILED', retryable: true },
      ],
    })
    api.refresh.mockResolvedValue(recovered)

    const wrapper = mountWizard({ defaultType: 'employees', jobId: 41 })
    await flushPromises()

    expect(api.refresh).toHaveBeenCalledWith(41)
    expect(api.validate).not.toHaveBeenCalled()
    expect(api.commit).not.toHaveBeenCalled()
    expect(api.retry).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('导入部分成功')
    expect(wrapper.find('[data-testid="import-retry"]').exists()).toBe(true)
  })

  it('rejects a missing or non-positive controlled job id without refreshing or showing success', async () => {
    const wrapper = mountWizard({ defaultType: 'employees', jobId: 0 })
    await flushPromises()

    expect(api.refresh).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('全部成功')
    expect(wrapper.text()).toContain('导入任务编号无效')
  })

  it('does not automatically retry a recovered successful job', async () => {
    api.refresh.mockResolvedValue(job({ status: 'SUCCEEDED', committedRows: 2, failedRows: 0 }))
    const wrapper = mountWizard({ defaultType: 'employees', jobId: 41 })
    await flushPromises()

    expect(api.refresh).toHaveBeenCalledWith(41)
    expect(api.retry).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('导入全部成功')
  })

  it('ignores deferred retry success after the controlled job changes', async () => {
    const recovered41 = job({
      id: 41,
      status: 'PARTIAL',
      committedRows: 1,
      failedRows: 1,
      rows: [{ sourceRow: 3, externalKey: 'E2', validationStatus: 'VALID', action: 'new', errorCode: 'DOMAIN_ERROR', errorField: null, errorMessage: '部门不存在', entityType: null, entityId: null, resultStatus: 'FAILED', retryable: true }],
    })
    const recovered42 = job({
      id: 42,
      status: 'READY',
      rows: [],
    })
    let resolveRetry: ((value: Record<string, unknown>) => void) | undefined
    let resolveCommit: ((value: Record<string, unknown>) => void) | undefined
    api.refresh.mockImplementation((id: number) => Promise.resolve(id === 41 ? recovered41 : recovered42))
    api.retry.mockImplementation(() => new Promise((resolve) => { resolveRetry = resolve }))
    api.commit.mockImplementation(() => new Promise((resolve) => { resolveCommit = resolve }))

    const wrapper = mountWizard({ defaultType: 'employees', jobId: 41 })
    await flushPromises()
    await wrapper.get('[data-testid="import-retry"]').trigger('click')
    await flushPromises()

    await wrapper.setProps({ jobId: 42 })
    await flushPromises()
    await wrapper.get('[data-testid="import-commit"]').trigger('click')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'FormDrawer' }).props('confirmDisabled')).toBe(true)

    resolveRetry?.(job({ id: 41, status: 'SUCCEEDED', committedRows: 2, failedRows: 0 }))
    await flushPromises()

    expect(wrapper.text()).toContain('批次 #42')
    expect(wrapper.text()).toContain('可提交')
    expect(wrapper.text()).not.toContain('全部成功')
    expect(wrapper.findComponent({ name: 'FormDrawer' }).props('confirmDisabled')).toBe(true)
    expect(wrapper.emitted('completed')).toBeUndefined()
    resolveCommit?.(job({ id: 42, status: 'SUCCEEDED', committedRows: 2, failedRows: 0 }))
    await flushPromises()
  })

  it('ignores deferred retry failure after the wizard closes', async () => {
    const recovered = job({
      status: 'PARTIAL',
      committedRows: 1,
      failedRows: 1,
      rows: [{ sourceRow: 3, externalKey: 'E2', validationStatus: 'VALID', action: 'new', errorCode: 'DOMAIN_ERROR', errorField: null, errorMessage: '部门不存在', entityType: null, entityId: null, resultStatus: 'FAILED', retryable: true }],
    })
    let rejectRetry: ((reason?: unknown) => void) | undefined
    api.refresh.mockResolvedValue(recovered)
    api.retry.mockImplementation(() => new Promise((_resolve, reject) => { rejectRetry = reject }))

    const wrapper = mountWizard({ defaultType: 'employees', jobId: 41 })
    await flushPromises()
    await wrapper.get('[data-testid="import-retry"]').trigger('click')
    await flushPromises()
    await wrapper.setProps({ modelValue: false })
    await flushPromises()

    rejectRetry?.(new Error('late retry failure'))
    await flushPromises()

    expect(wrapper.findComponent({ name: 'FormDrawer' }).props('submitError')).toBe(null)
    expect(wrapper.emitted('completed')).toBeUndefined()
  })

  it('ignores deferred commit success after the controlled job changes', async () => {
    let resolveCommit: ((value: Record<string, unknown>) => void) | undefined
    api.refresh.mockImplementation((id: number) => Promise.resolve(job({ id, status: 'READY' })))
    api.commit.mockImplementation(() => new Promise((resolve) => { resolveCommit = resolve }))

    const wrapper = mountWizard({ defaultType: 'employees', jobId: 41 })
    await flushPromises()
    await wrapper.get('[data-testid="import-commit"]').trigger('click')
    await flushPromises()

    await wrapper.setProps({ jobId: 42 })
    await flushPromises()
    resolveCommit?.(job({ id: 41, status: 'SUCCEEDED', committedRows: 2 }))
    await flushPromises()

    expect(wrapper.text()).toContain('批次 #42')
    expect(wrapper.emitted('completed')).toBeUndefined()
  })

  it('does not refresh or surface a stale commit failure after the controlled job changes', async () => {
    let rejectCommit: ((reason?: unknown) => void) | undefined
    api.refresh.mockImplementation((id: number) => Promise.resolve(job({ id, status: 'READY' })))
    api.commit.mockImplementation(() => new Promise((_resolve, reject) => { rejectCommit = reject }))

    const wrapper = mountWizard({ defaultType: 'employees', jobId: 41 })
    await flushPromises()
    await wrapper.get('[data-testid="import-commit"]').trigger('click')
    await flushPromises()

    await wrapper.setProps({ jobId: 42 })
    await flushPromises()
    const refreshCallsAfterSwitch = api.refresh.mock.calls.length
    rejectCommit?.(new Error('late commit failure'))
    await flushPromises()

    expect(api.refresh).toHaveBeenCalledTimes(refreshCallsAfterSwitch)
    expect(wrapper.findComponent({ name: 'FormDrawer' }).props('submitError')).toBe(null)
  })

  it('does not validate a stale upload after the controlled job changes', async () => {
    let resolveUpload: ((value: Record<string, unknown>) => void) | undefined
    api.upload.mockImplementation(() => new Promise((resolve) => { resolveUpload = resolve }))
    api.validate.mockResolvedValue(job({ id: 41 }))
    api.refresh.mockResolvedValue(job({ id: 42, status: 'READY' }))

    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()
    await wrapper.get('[data-testid="import-next-upload"]').trigger('click')
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['x'], 'employees.csv', { type: 'text/csv' })],
      configurable: true,
    })
    await input.trigger('change')
    await flushPromises()
    await wrapper.get('[data-testid="import-upload-validate"]').trigger('click')
    await flushPromises()

    await wrapper.setProps({ jobId: 42 })
    await flushPromises()
    resolveUpload?.(job({ id: 41, status: 'UPLOADED', previewHash: null, preview: null }))
    await flushPromises()

    expect(api.validate).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('批次 #42')
  })

  it('recovers a cold READY job with type metadata and labelled preview intents using only reads', async () => {
    api.listTypes.mockResolvedValue([type])
    api.refresh.mockResolvedValue(job({
      mode: 'update',
      preview: {
        total: 1,
        new: 0,
        update: 1,
        skipped: 0,
        error: 0,
        requiresClearConfirmation: false,
        clearRows: [],
        rows: [{
          sourceRow: 2,
          externalKey: 'E1',
          status: 'VALID',
          action: 'update',
          errorCode: null,
          field: null,
          message: null,
          old: { legal_name: 'Synthetic Before' },
          new: { legal_name: 'unchanged', email: 'clear', mobile: 'set' },
          conflicts: [],
        }],
      },
    }))

    const wrapper = mountWizard({ defaultType: 'employees', jobId: 41 })
    await flushPromises()

    expect(api.refresh).toHaveBeenCalledWith(41)
    expect(api.listTypes).toHaveBeenCalledTimes(1)
    expect(api.upload).not.toHaveBeenCalled()
    expect(api.validate).not.toHaveBeenCalled()
    expect(api.commit).not.toHaveBeenCalled()
    expect(api.retry).not.toHaveBeenCalled()
    expect(axiosMock.post).not.toHaveBeenCalled()

    const diff = wrapper.get('[data-testid="import-preview-diffs"]')
    expect(diff.text()).toContain('邮箱')
    expect(diff.text()).toContain('手机号')
    expect(diff.text()).toContain('unchanged')
    expect(diff.text()).toContain('clear')
    expect(diff.text()).toContain('set')
  })

  it('reloads type metadata for the new context after start over invalidates recovery', async () => {
    let resolveTypes: ((value: typeof type[]) => void) | undefined
    api.listTypes.mockImplementation(() => new Promise<typeof type[]>((resolve) => { resolveTypes = resolve }))
    api.refresh.mockResolvedValue(job())

    const wrapper = mountWizard({ defaultType: 'employees', jobId: 41 })
    await flushPromises()
    await wrapper.findAll('button').find((button) => button.text() === '重新上传')?.trigger('click')
    resolveTypes?.([type])
    await flushPromises()

    expect(api.listTypes).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="import-next-upload"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('员工编号')
  })

  it('keeps the latest recovered job when the controlled job id changes during recovery', async () => {
    let resolveFirst: ((value: Record<string, unknown>) => void) | undefined
    let resolveSecond: ((value: Record<string, unknown>) => void) | undefined
    api.refresh.mockImplementation((id: number) => id === 41
      ? new Promise<Record<string, unknown>>((resolve) => { resolveFirst = resolve })
      : new Promise<Record<string, unknown>>((resolve) => { resolveSecond = resolve }))

    const wrapper = mountWizard({ defaultType: 'employees', jobId: 41 })
    await flushPromises()
    await wrapper.setProps({ jobId: 42 })
    await flushPromises()

    resolveSecond?.(job({ id: 42 }))
    await flushPromises()
    resolveFirst?.(job({ id: 41 }))
    await flushPromises()

    expect(wrapper.text()).toContain('批次 #42')
    expect(wrapper.text()).not.toContain('批次 #41')
    expect(api.commit).not.toHaveBeenCalled()
    expect(api.retry).not.toHaveBeenCalled()
  })

  it.each([
    {
      state: 'forbidden',
      reason: new ApiError('FORBIDDEN', 'forbidden', { status: 403 }),
      message: '无权使用导入功能',
    },
    {
      state: 'error',
      reason: new Error('type metadata failed'),
      message: '操作未完成：type metadata failed',
    },
  ])('keeps recovered job detail visible when type metadata is $state', async ({ reason, message }) => {
    api.listTypes.mockRejectedValue(reason)
    api.refresh.mockResolvedValue(job())

    const wrapper = mountWizard({ defaultType: 'employees', jobId: 41 })
    await flushPromises()

    expect(wrapper.text()).toContain('批次 #41')
    expect(wrapper.text()).toContain(message)
    expect(wrapper.find('[data-testid="import-preview-diffs"]').exists()).toBe(false)
    expect(api.upload).not.toHaveBeenCalled()
    expect(api.validate).not.toHaveBeenCalled()
    expect(api.commit).not.toHaveBeenCalled()
    expect(api.retry).not.toHaveBeenCalled()
  })

  it('shows backend-owned template metadata and only the requested domain type', async () => {
    api.listTypes.mockResolvedValue([
      type,
      { ...type, type: 'contracts', label: '劳动合同' },
    ])
    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()

    expect(wrapper.text()).toContain('员工编号')
    expect(wrapper.text()).toContain('公司内唯一')
    expect(wrapper.text()).not.toContain('劳动合同')
    expect(wrapper.find('[data-testid="import-download-template"]').exists()).toBe(true)
  })

  it('selects update mode, explains blank and clear semantics, and forwards it to template and upload', async () => {
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null, mode: 'update' }))
    api.validate.mockResolvedValue(job({ mode: 'update' }))
    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()

    const select = wrapper.get('[data-testid="import-mode"]')
    const modeSelect = select.findComponent({ name: 'ElSelect' })
    modeSelect.vm.$emit('update:modelValue', 'update')
    await flushPromises()

    expect(wrapper.text()).toContain('空白单元格表示不修改')
    expect(wrapper.text()).toContain('__CLEAR__')
    expect(api.downloadTemplate).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="import-download-template"]').trigger('click')
    await flushPromises()
    expect(api.downloadTemplate).toHaveBeenCalledWith('employees', 'xlsx', 'update')

    await wrapper.get('[data-testid="import-next-upload"]').trigger('click')
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['x'], 'employees.csv', { type: 'text/csv' })],
      configurable: true,
    })
    await input.trigger('change')
    await flushPromises()
    await wrapper.get('[data-testid="import-upload-validate"]').trigger('click')
    await flushPromises()

    expect(api.upload).toHaveBeenCalledTimes(1)
    expect(api.upload.mock.calls[0]?.[0]).toBe('employees')
    expect(api.upload.mock.calls[0]?.[2]).toBe('update')
  })

  it('resets the selected mode to create when starting over', async () => {
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
    api.validate.mockResolvedValue(job({ status: 'INVALID', invalidRows: 1 }))
    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()

    const select = wrapper.get('[data-testid="import-mode"]')
    select.findComponent({ name: 'ElSelect' }).vm.$emit('update:modelValue', 'update')
    await flushPromises()

    await wrapper.get('[data-testid="import-next-upload"]').trigger('click')
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['x'], 'employees.csv', { type: 'text/csv' })],
      configurable: true,
    })
    await input.trigger('change')
    await flushPromises()
    await wrapper.get('[data-testid="import-upload-validate"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="import-mode"]').exists()).toBe(false)
    await wrapper.findAll('button').find((button) => button.text() === '重新上传')?.trigger('click')
    await flushPromises()

    const resetSelect = wrapper.get('[data-testid="import-mode"]').findComponent({ name: 'ElSelect' })
    expect(resetSelect.props('modelValue')).toBe('create')
  })

  it('puts the selected mode into the multipart upload FormData', async () => {
    axiosMock.get.mockResolvedValue({ data: { data: { csrf_token: 'csrf-test' } } })
    axiosMock.post.mockImplementation((_url: string, _body: FormData) => Promise.resolve({
      data: {
        data: job({ status: 'UPLOADED', previewHash: null, preview: null, mode: 'update' }),
      },
    }))
    api.listTypes.mockResolvedValue([type])
    const actual = await vi.importActual<typeof import('@/modules/platform/imports/api')>('@/modules/platform/imports/api')
    const file = new File(['x'], 'employees.csv', { type: 'text/csv' })

    await actual.uploadImportFile('employees', file, 'update', 'idem-mode-update')

    expect(axiosMock.post).toHaveBeenCalledTimes(1)
    const [url, body] = axiosMock.post.mock.calls[0] as [string, FormData]
    expect(axiosMock.get).toHaveBeenCalledWith('/v1/auth/csrf', expect.objectContaining({ withCredentials: true }))
    expect(url).toBe('/v1/imports/jobs')
    expect(body).toBeInstanceOf(FormData)
    expect(body.get('type')).toBe('employees')
    expect(body.get('mode')).toBe('update')
    expect(body.get('file')).toBeInstanceOf(File)
  })

  it('builds template URLs with the selected mode', async () => {
    const actual = await vi.importActual<typeof import('@/modules/platform/imports/api')>('@/modules/platform/imports/api')
    expect(actual.importTemplateUrl('employees', 'csv', 'update')).toContain('mode=update')
    expect(actual.importTemplateUrl('employees', 'csv', 'create')).toContain('mode=create')
  })

  it('rejects upload without a file and never invents a job', async () => {
    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()
    await wrapper.get('[data-testid="import-next-upload"]').trigger('click')

    expect(wrapper.get('[data-testid="import-upload-validate"]').attributes('disabled')).toBeDefined()
    expect(api.upload).not.toHaveBeenCalled()
  })

  it('uploads, validates and shows a zero-write preview with explicit confirm', async () => {
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
    api.validate.mockResolvedValue(job())
    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()
    await wrapper.get('[data-testid="import-next-upload"]').trigger('click')

    const input = wrapper.find('input[type="file"]')
    const file = new File(['员工编号,姓名\nE1,Synthetic'], 'employees.csv', { type: 'text/csv' })
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
    await flushPromises()

    await wrapper.get('[data-testid="import-upload-validate"]').trigger('click')
    await flushPromises()

    expect(api.upload).toHaveBeenCalledTimes(1)
    expect(api.upload.mock.calls[0]?.[0]).toBe('employees')
    expect(api.upload.mock.calls[0]?.[2]).toBe('create')
    expect(api.validate).toHaveBeenCalledWith(41, expect.any(String))
    expect(wrapper.text()).toContain('预览没有写入任何业务数据')
    expect(wrapper.find('[data-testid="import-commit"]').exists()).toBe(true)
    expect(api.commit).not.toHaveBeenCalled()
  })

  it('hides clear confirmation and leaves commit enabled when no row clears a field', async () => {
    const wrapper = mountWizard({ defaultType: 'employees' })
    await openReadyPreview(wrapper, job({
      mode: 'update',
      preview: {
        total: 1,
        new: 0,
        update: 1,
        skipped: 0,
        error: 0,
        requiresClearConfirmation: false,
        clearRows: [],
        rows: [
          { sourceRow: 2, externalKey: 'E1', status: 'VALID', action: 'update', errorCode: null, field: null, message: null, old: null, new: { legal_name: 'set' }, conflicts: [] },
        ],
      },
    }))

    expect(wrapper.find('[data-testid="import-clear-warning"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="import-clear-confirm"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="import-commit"]').attributes('disabled')).toBeUndefined()
  })

  it('blocks commit until an explicit clear confirmation is checked', async () => {
    const wrapper = mountWizard({ defaultType: 'employees' })
    await openReadyPreview(wrapper, clearingPreviewJob())

    expect(wrapper.get('[data-testid="import-clear-warning"]').text()).toContain('第 2、4 行')
    expect(wrapper.find('[data-testid="import-clear-confirm"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="import-commit"]').attributes('disabled')).toBeDefined()

    wrapper.findComponent({ name: 'FormDrawer' }).vm.$emit('confirm')
    await flushPromises()

    expect(api.commit).not.toHaveBeenCalled()
  })

  it('enables commit after the clear confirmation is checked', async () => {
    api.commit.mockResolvedValue(job({ status: 'SUCCEEDED', committedRows: 2 }))
    const wrapper = mountWizard({ defaultType: 'employees' })
    await openReadyPreview(wrapper, clearingPreviewJob())

    wrapper.get('[data-testid="import-clear-confirm"]')
      .findComponent({ name: 'ElCheckbox' })
      .vm.$emit('update:modelValue', true)
    await flushPromises()

    expect(wrapper.get('[data-testid="import-commit"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('[data-testid="import-commit"]').trigger('click')
    await flushPromises()

    expect(api.commit).toHaveBeenCalledTimes(1)
  })

  it('resets the clear confirmation when starting over', async () => {
    const wrapper = mountWizard({ defaultType: 'employees' })
    await openReadyPreview(wrapper, clearingPreviewJob())

    wrapper.get('[data-testid="import-clear-confirm"]')
      .findComponent({ name: 'ElCheckbox' })
      .vm.$emit('update:modelValue', true)
    await flushPromises()
    expect(wrapper.get('[data-testid="import-commit"]').attributes('disabled')).toBeUndefined()

    await wrapper.findAll('button').find((button) => button.text() === '重新上传')?.trigger('click')
    await flushPromises()
    await openReadyPreview(wrapper, clearingPreviewJob())

    const checkbox = wrapper.get('[data-testid="import-clear-confirm"]')
      .findComponent({ name: 'ElCheckbox' })
    expect(checkbox.props('modelValue')).toBe(false)
    expect(wrapper.get('[data-testid="import-commit"]').attributes('disabled')).toBeDefined()
  })

  it('disables commit when any preview row is invalid', async () => {
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
    api.validate.mockResolvedValue(job({
      status: 'INVALID',
      invalidRows: 1,
      preview: {
        total: 1,
        new: 0,
        update: 0,
        skipped: 0,
        error: 1,
        rows: [
          { sourceRow: 2, externalKey: 'E1', status: 'INVALID', action: null, errorCode: 'REQUIRED_FIELD', field: 'legal_name', message: '姓名为必填项。', old: null, new: null, conflicts: [] },
        ],
      },
    }))
    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()
    await wrapper.get('[data-testid="import-next-upload"]').trigger('click')
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['x'], 'employees.csv', { type: 'text/csv' })],
      configurable: true,
    })
    await input.trigger('change')
    await flushPromises()
    await wrapper.get('[data-testid="import-upload-validate"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="import-commit"]').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('存在校验失败行')
  })

  it('disables the FormDrawer footer for an invalid preview and never commits', async () => {
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
    const invalidPreview = job({
      status: 'INVALID',
      invalidRows: 1,
      preview: {
        total: 1, new: 0, update: 0, skipped: 0, error: 1,
        rows: [
          { sourceRow: 2, externalKey: 'E1', status: 'INVALID', action: null, errorCode: 'REQUIRED_FIELD', field: 'legal_name', message: '姓名为必填项。', old: null, new: null, conflicts: [] },
        ],
      },
    })
    const wrapper = mountWizard({ defaultType: 'employees' })
    await openReadyPreview(wrapper, invalidPreview)

    const drawer = wrapper.findComponent({ name: 'FormDrawer' })
    expect(drawer.props('confirmDisabled')).toBe(true)
    drawer.vm.$emit('confirm')
    await flushPromises()
    expect(api.commit).not.toHaveBeenCalled()
  })

  it('enables the FormDrawer footer for a READY preview and commits from the footer', async () => {
    api.commit.mockResolvedValue(job({ status: 'SUCCEEDED', committedRows: 2 }))
    const wrapper = mountWizard({ defaultType: 'employees' })
    await openReadyPreview(wrapper)

    const drawer = wrapper.findComponent({ name: 'FormDrawer' })
    expect(drawer.props('confirmDisabled')).toBe(false)
    drawer.vm.$emit('confirm')
    await flushPromises()
    expect(api.commit).toHaveBeenCalledTimes(1)
  })

  it('disables the result retry footer while retrying and only offers retryable failures', async () => {
    let resolveRetry: ((value: unknown) => void) | undefined
    const result = job({
      status: 'PARTIAL',
      committedRows: 1,
      failedRows: 1,
      rows: [
        { sourceRow: 2, externalKey: 'E1', validationStatus: 'VALID', action: 'new', errorCode: null, errorField: null, errorMessage: null, entityType: 'employee', entityId: 1, resultStatus: 'SUCCEEDED', retryable: false },
        { sourceRow: 3, externalKey: 'E2', validationStatus: 'VALID', action: 'new', errorCode: 'DOMAIN_ERROR', errorField: null, errorMessage: '部门不存在', entityType: null, entityId: null, resultStatus: 'FAILED', retryable: true },
      ],
    })
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
    api.validate.mockResolvedValue(result)
    api.retry.mockImplementation(() => new Promise((resolve) => { resolveRetry = resolve }))

    const wrapper = mountWizard({ defaultType: 'employees' })
    await openReadyPreview(wrapper, result)

    const drawer = wrapper.findComponent({ name: 'FormDrawer' })
    expect(drawer.props('confirmDisabled')).toBe(false)
    drawer.vm.$emit('confirm')
    await flushPromises()
    expect(api.retry).toHaveBeenCalledTimes(1)
    expect(drawer.props('confirmDisabled')).toBe(true)

    resolveRetry?.(job({ status: 'SUCCEEDED', committedRows: 2, failedRows: 0 }))
    await flushPromises()
    expect(wrapper.text()).toContain('全部成功')
  })

  it('renders labeled field intents and safe values for each preview row', async () => {
    const preview = job({
      mode: 'update',
      preview: {
        total: 1, new: 0, update: 1, skipped: 0, error: 0, requiresClearConfirmation: true, clearRows: [2],
        rows: [{
          sourceRow: 2, externalKey: 'E1', status: 'VALID', action: 'update', errorCode: null, field: null, message: null,
          old: { legal_name: 'Synthetic Before', has_email: true, secret: 'should-not-leak' },
          new: { legal_name: 'unchanged', email: 'clear', mobile: 'set', secret: { pii: 'should-not-leak' } }, conflicts: [],
        }],
      },
    })
    const wrapper = mountWizard({ defaultType: 'employees' })
    await openReadyPreview(wrapper, preview)

    const diff = wrapper.get('[data-testid="import-preview-diffs"]')
    expect(diff.text()).toContain('姓名')
    expect(diff.text()).toContain('邮箱')
    expect(diff.text()).toContain('手机号')
    expect(diff.text()).toContain('unchanged')
    expect(diff.text()).toContain('clear')
    expect(diff.text()).toContain('set')
    expect(diff.text()).not.toContain('should-not-leak')
    expect(diff.text()).not.toContain('[object Object]')
  })

  it('maps allowlisted old presence flags to factual values without exposing contacts', async () => {
    const preview = job({
      mode: 'update',
      preview: {
        total: 1, new: 0, update: 1, skipped: 0, error: 0, requiresClearConfirmation: false, clearRows: [],
        rows: [{
          sourceRow: 2, externalKey: 'E1', status: 'VALID', action: 'update', errorCode: null, field: null, message: null,
          old: {
            legal_name: 'Synthetic Before',
            has_email: true,
            has_mobile: false,
            nested: { email: 'secret@example.test', mobile: '+00000000000', pii: 'should-not-leak' },
          },
          new: { legal_name: 'unchanged', email: 'clear', mobile: 'set', nested: { pii: 'should-not-leak' } },
          conflicts: [],
        }],
      },
    })
    const wrapper = mountWizard({ defaultType: 'employees' })
    await openReadyPreview(wrapper, preview)

    const lines = wrapper.get('[data-testid="import-preview-diffs"]').findAll('li').map((line) => line.text())
    expect(lines.some((line) => line.includes('邮箱') && line.includes('旧：已有值') && line.includes('新：clear'))).toBe(true)
    expect(lines.some((line) => line.includes('手机号') && line.includes('旧：无值') && line.includes('新：set'))).toBe(true)
    expect(lines.join(' ')).not.toContain('secret@example.test')
    expect(lines.join(' ')).not.toContain('+00000000000')
    expect(lines.join(' ')).not.toContain('should-not-leak')
    expect(lines.join(' ')).not.toContain('[object Object]')
  })

  it('commits only once per explicit click and handles duplicate submit locks', async () => {
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
    api.validate.mockResolvedValue(job())
    let resolveCommit: ((value: unknown) => void) | undefined
    api.commit.mockImplementation(() => new Promise((resolve) => {
      resolveCommit = resolve
    }))

    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()
    await wrapper.get('[data-testid="import-next-upload"]').trigger('click')
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['x'], 'employees.csv', { type: 'text/csv' })],
      configurable: true,
    })
    await input.trigger('change')
    await flushPromises()
    await wrapper.get('[data-testid="import-upload-validate"]').trigger('click')
    await flushPromises()

    await wrapper.get('[data-testid="import-commit"]').trigger('click')
    await wrapper.get('[data-testid="import-commit"]').trigger('click')
    expect(api.commit).toHaveBeenCalledTimes(1)
    expect(api.commit.mock.calls[0]?.[1]).toBe('a'.repeat(64))

    resolveCommit?.(job({ status: 'SUCCEEDED', committedRows: 2 }))
    await flushPromises()
    expect(wrapper.text()).toContain('全部成功')
  })

  it('surfaces stale-preview conflict and recovers by refreshing the server job', async () => {
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
    api.validate.mockResolvedValue(job())
    api.commit.mockRejectedValue(new ApiError('CONFLICT', '预览已过期', { status: 409, requestId: 'req-stale' }))
    api.refresh.mockResolvedValue(job({ status: 'READY' }))

    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()
    await wrapper.get('[data-testid="import-next-upload"]').trigger('click')
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['x'], 'employees.csv', { type: 'text/csv' })],
      configurable: true,
    })
    await input.trigger('change')
    await flushPromises()
    await wrapper.get('[data-testid="import-upload-validate"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="import-commit"]').trigger('click')
    await flushPromises()

    expect(api.refresh).toHaveBeenCalledWith(41)
    expect(wrapper.text()).toContain('请求编号')
  })


  it('reuses the same commit key after an uncertain network failure and rotates on a new intent', async () => {
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
    api.validate.mockResolvedValue(job())
    api.refresh.mockResolvedValue(job())
    api.commit
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'network uncertain', { status: 503 }))
      .mockResolvedValue(job({ status: 'SUCCEEDED', committedRows: 2 }))
    const wrapper = mountWizard({ defaultType: 'employees' })
    await openReadyPreview(wrapper)

    await wrapper.get('[data-testid="import-commit"]').trigger('click')
    await flushPromises()
    wrapper.findComponent({ name: 'FormDrawer' }).vm.$emit('confirm')
    await flushPromises()

    expect(api.commit).toHaveBeenCalledTimes(2)
    expect(api.commit.mock.calls[0]?.[2]).toBe(api.commit.mock.calls[1]?.[2])
  })
  it('offers retry only for retryable failed rows and reuses the preview hash', async () => {
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
    api.validate.mockResolvedValue(job({
      status: 'PARTIAL',
      committedRows: 1,
      failedRows: 1,
      rows: [
        { sourceRow: 2, externalKey: 'E1', validationStatus: 'VALID', action: 'new', errorCode: null, errorField: null, errorMessage: null, entityType: 'employee', entityId: 1, resultStatus: 'SUCCEEDED', retryable: false },
        { sourceRow: 3, externalKey: 'E2', validationStatus: 'VALID', action: 'new', errorCode: 'DOMAIN_ERROR', errorField: null, errorMessage: '部门不存在', entityType: null, entityId: null, resultStatus: 'FAILED', retryable: true },
      ],
    }))
    api.retry.mockResolvedValue(job({ status: 'SUCCEEDED', committedRows: 2, failedRows: 0 }))

    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()
    await wrapper.get('[data-testid="import-next-upload"]').trigger('click')
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['x'], 'employees.csv', { type: 'text/csv' })],
      configurable: true,
    })
    await input.trigger('change')
    await flushPromises()
    await wrapper.get('[data-testid="import-upload-validate"]').trigger('click')
    await flushPromises()

    // A PARTIAL job is a result state, not a commit state.
    expect(wrapper.find('[data-testid="import-retry"]').exists()).toBe(true)
    await wrapper.get('[data-testid="import-retry"]').trigger('click')
    await flushPromises()

    expect(api.retry).toHaveBeenCalledWith(41, 'a'.repeat(64), expect.any(String))
  })

  it('shows a forbidden state when the server denies the job list', async () => {
    api.listTypes.mockRejectedValue(new ApiError('FORBIDDEN', 'forbidden', { status: 403 }))
    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()

    expect(wrapper.text()).toContain('无权使用导入功能')
    expect(api.upload).not.toHaveBeenCalled()
  })

  it('downloads errors only from a real job id and opens no fabricated URL', async () => {
    const wrapper = mountWizard({ defaultType: 'employees' })
    await flushPromises()
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)

    await wrapper.get('[data-testid="import-next-upload"]').trigger('click')
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['x'], 'employees.csv', { type: 'text/csv' })],
      configurable: true,
    })
    await input.trigger('change')
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
    api.validate.mockResolvedValue(job({
      status: 'FAILED',
      committedRows: 0,
      failedRows: 1,
      rows: [
        { sourceRow: 2, externalKey: 'E1', validationStatus: 'VALID', action: 'new', errorCode: 'DOMAIN_ERROR', errorField: null, errorMessage: 'fail', entityType: null, entityId: null, resultStatus: 'FAILED', retryable: true },
      ],
    }))
    await flushPromises()
    await wrapper.get('[data-testid="import-upload-validate"]').trigger('click')
    await flushPromises()

    // The wizard only shows results after a real commit; force the result
    // state through the server-reported status path by calling commit.
    api.commit.mockResolvedValue(job({
      status: 'FAILED',
      committedRows: 0,
      failedRows: 1,
      rows: [
        { sourceRow: 2, externalKey: 'E1', validationStatus: 'VALID', action: 'new', errorCode: 'DOMAIN_ERROR', errorField: null, errorMessage: 'fail', entityType: null, entityId: null, resultStatus: 'FAILED', retryable: true },
      ],
    }))
    // The preview remains READY because the forced validate result above is
    // intentionally not a valid commit state; rebuild the mount with a real
    // committed FAILED response.
    wrapper.unmount()
    const second = mountWizard({ defaultType: 'employees' })
    await flushPromises()
    await second.get('[data-testid="import-next-upload"]').trigger('click')
    const secondInput = second.find('input[type="file"]')
    Object.defineProperty(secondInput.element, 'files', {
      value: [new File(['x'], 'employees.csv', { type: 'text/csv' })],
      configurable: true,
    })
    api.upload.mockResolvedValue(job({ status: 'UPLOADED', previewHash: null, preview: null }))
    api.validate.mockResolvedValue(job())
    await secondInput.trigger('change')
    await flushPromises()
    await second.get('[data-testid="import-upload-validate"]').trigger('click')
    await flushPromises()
    await second.get('[data-testid="import-commit"]').trigger('click')
    await flushPromises()

    const download = second.find('[data-testid="import-download-errors"]')
    expect(download.exists()).toBe(true)
    await download.trigger('click')
    expect(open).toHaveBeenCalledWith('/v1/imports/jobs/41/errors.csv', '_blank', 'noopener')
  })
})
