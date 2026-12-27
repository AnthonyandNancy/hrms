import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { h, nextTick, ref, resolveComponent } from 'vue'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import FormDialog from '@/shared/ui/FormDialog.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import PageShell from '@/shared/ui/PageShell.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import SearchField from '@/shared/ui/SearchField.vue'

const columns: DataTableColumn[] = [
  { key: 'employee_no', label: '员工编号', width: '120px' },
  { key: 'name', label: '姓名', minWidth: '160px', sortable: true },
  { key: 'actions', label: '操作', align: 'right', fixed: 'right' },
]

function mountWithElement(component: unknown, options: Record<string, unknown> = {}) {
  return mount(component as never, {
    global: { plugins: [ElementPlus] },
    attachTo: document.body,
    ...options,
  })
}

describe('FormDrawer lifecycle', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('keeps one shared footer wrapper around the default buttons', async () => {
    mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '默认操作' },
    })
    await flushPromises()

    const footers = document.querySelectorAll('.form-drawer__footer')
    expect(footers).toHaveLength(1)
    expect(footers[0]?.querySelectorAll(':scope > .el-button')).toHaveLength(2)
  })

  it('emits close only through the public contract and keeps the confirm event compatible', async () => {
    const wrapper = mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '编辑员工', confirmLoading: false },
      slots: { default: '<p>drawer body</p>' },
    })

    await flushPromises()
    expect(document.body.textContent).toContain('编辑员工')
    expect(document.querySelector('.form-drawer__body')).not.toBeNull()

    const save = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.includes('保存'))
    expect(save).toBeTruthy()
    save?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(wrapper.emitted('confirm')).toHaveLength(1)
  })

  it('disables confirmation without blocking cancel or close when confirmDisabled', async () => {
    const wrapper = mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '授权数据加载中', confirmDisabled: true },
    })
    await flushPromises()
    const save = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.includes('保存'))
    const control = wrapper.findComponent({ name: 'ElDrawer' })
    const cancel = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.includes('取消'))
    const close = document.querySelector<HTMLButtonElement>('.el-drawer__close-btn')
    expect(save?.disabled).toBe(true)
    expect(cancel?.disabled).toBe(false)
    expect(close).not.toBeNull()
    expect(control.props('closeOnClickModal')).toBe(true)
    expect(control.props('closeOnPressEscape')).toBe(true)
    expect(control.props('showClose')).toBe(true)
    cancel?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
  })

  it('keeps submitting confirmation locked through the close path', async () => {
    const wrapper = mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '正在提交', confirmLoading: true },
    })
    await flushPromises()
    const drawer = wrapper.findComponent({ name: 'ElDrawer' })
    const save = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.includes('保存'))
    const cancel = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.includes('取消'))
    const close = document.querySelector<HTMLButtonElement>('.el-drawer__close-btn')
    expect(save?.disabled).toBe(true)
    expect(cancel?.disabled).toBe(true)
    expect(close).toBeNull()
    drawer.vm.$emit('close')
    await nextTick()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('blocks duplicate confirmation while saving', async () => {
    const wrapper = mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '保存中', confirmLoading: true },
    })
    await flushPromises()

    const save = Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.includes('保存'))
    expect(save?.disabled).toBe(true)
    expect(wrapper.emitted('confirm')).toBeUndefined()
  })

  it('exposes a dirty-close guard and does not close immediately when dirty', async () => {
    const wrapper = mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '脏表单', dirty: true },
    })
    await flushPromises()

    await wrapper.get('.el-drawer__close-btn').trigger('click')
    await flushPromises()

    // A dirty user request is observable while the shared confirmation is open.
    expect(wrapper.emitted('close-request')).toHaveLength(1)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(document.body.textContent).toContain('放弃未保存的修改')
  })

  it('does not close while loading and focuses the body once opened', async () => {
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()

    const wrapper = mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '加载中', confirmLoading: true },
      slots: { default: '<input aria-label="姓名" />' },
    })
    await flushPromises()

    const control = wrapper.findComponent({ name: 'ElDrawer' })
    control.vm.$emit('open')
    await nextTick()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('姓名')
    control.vm.$emit('close')
    await nextTick()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('keeps field errors inside the single scrolling body', async () => {
    mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '错误', fieldErrors: { name: '姓名必填' }, submitError: '保存失败' },
      slots: { default: '<input />' },
    })
    await flushPromises()

    const body = document.querySelector('.form-drawer__body')
    expect(body?.querySelector('.form-drawer__errors')).not.toBeNull()
    expect(body?.querySelector('.form-drawer__alert')).not.toBeNull()
    expect(document.querySelectorAll('.form-drawer__body').length).toBe(1)
  })

  it('uses a shared spaced footer for custom buttons without changing their order', async () => {
    mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '确认操作' },
      slots: { footer: '<button>取消</button><button>确认</button>' },
    })
    await flushPromises()

    const footer = document.querySelector('.form-drawer__footer')
    expect(footer).not.toBeNull()
    expect(footer?.textContent).toContain('取消')
    expect(footer?.textContent).toContain('确认')
    expect(footer?.querySelectorAll(':scope > button')).toHaveLength(2)
  })

  it('keeps single conditional-style footer content inside the shared wrapper', async () => {
    mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '关闭' },
      slots: { footer: '<button>关闭</button>' },
    })
    await flushPromises()

    const footer = document.querySelector('.form-drawer__footer')
    expect(footer?.querySelectorAll(':scope > button')).toHaveLength(1)
    expect(footer?.textContent).toContain('关闭')
  })

  it('preserves caller-owned full-width space-between footer content', async () => {
    mountWithElement(FormDrawer, {
      props: { modelValue: true, title: '工资条' },
      slots: { footer: '<footer class="custom-footer" style="display:flex;width:100%;justify-content:space-between"><span>实发合计</span><button>关闭</button></footer>' },
    })
    await flushPromises()

    const footer = document.querySelector('.form-drawer__footer')
    const custom = footer?.querySelector<HTMLElement>('.custom-footer')
    expect(custom).not.toBeNull()
    expect(custom?.textContent).toContain('实发合计')
    expect(custom?.querySelectorAll(':scope > button')).toHaveLength(1)
    expect(document.querySelectorAll('.form-drawer__footer')).toHaveLength(1)
  })

  it('supports a server field-error slot and retry-safe footer state', async () => {
    const wrapper = mountWithElement(FormDrawer, {
      props: {
        modelValue: true,
        title: '字段报错',
        fieldErrors: { employee_no: '员工编号已存在' },
        submitError: '保存失败，请重试',
      },
    })
    await flushPromises()

    expect(document.body.textContent).toContain('员工编号已存在')
    expect(document.body.textContent).toContain('保存失败，请重试')
    expect(wrapper.find('.form-drawer__errors').exists()).toBe(true)
  })
})

describe('FormDialog primitive', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('uses a controlled dialog shell with size, body and footer regions', async () => {
    mountWithElement(FormDialog, {
      props: { modelValue: true, title: '确认操作', size: 'sm' },
      slots: { default: '<p>dialog body</p>' },
    })
    await flushPromises()

    expect(document.querySelector('.form-dialog__body')).not.toBeNull()
    const footers = document.querySelectorAll('.form-dialog__footer')
    expect(footers).toHaveLength(1)
    expect(footers[0]?.querySelectorAll(':scope > .el-button')).toHaveLength(2)
    expect(document.body.textContent).toContain('确认操作')
  })

  it('uses a shared spaced footer for custom buttons without changing their order', async () => {
    mountWithElement(FormDialog, {
      props: { modelValue: true, title: '确认操作' },
      slots: { footer: '<button>取消</button><button>确认</button>' },
    })
    await flushPromises()

    const footer = document.querySelector('.form-dialog__footer')
    expect(footer).not.toBeNull()
    expect(footer?.textContent).toContain('取消')
    expect(footer?.textContent).toContain('确认')
    expect(footer?.querySelectorAll('button')).toHaveLength(2)
  })

  it('guards dirty close and keeps errors in the scrolling body', async () => {
    const wrapper = mountWithElement(FormDialog, {
      props: { modelValue: true, title: '确认操作', dirty: true, fieldErrors: { name: '姓名必填' }, submitError: '保存失败' },
      slots: { default: '<p>dialog body</p>' },
    })
    await flushPromises()

    await wrapper.get('.el-dialog__headerbtn').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.emitted('close-request')).toHaveLength(1)
    const body = document.querySelector('.form-dialog__body')
    expect(body?.querySelector('.form-dialog__errors')).not.toBeNull()
    expect(body?.querySelector('.form-dialog__alert')).not.toBeNull()
  })
})

describe.each([
  { name: 'drawer', component: FormDrawer, selector: '.form-drawer', closeButton: '.el-drawer__close-btn', mask: '.el-overlay' },
  { name: 'dialog', component: FormDialog, selector: '.form-dialog', closeButton: '.el-dialog__headerbtn', mask: '.el-overlay-dialog' },
])('Form $name controlled close', ({ component, selector, closeButton, mask }) => {
  function mountOverlay(dirty = true) {
    const open = ref(false)
    const loading = ref(false)
    const closeRequest = vi.fn()
    const modelUpdate = vi.fn((value: boolean) => { open.value = value })
    const closed = vi.fn()
    const wrapper = mountWithElement({
      setup: () => () => [
        h('button', '打开表单'),
        h(component, {
          modelValue: open.value,
          title: '表单',
          dirty,
          confirmLoading: loading.value,
          onCloseRequest: closeRequest,
          'onUpdate:modelValue': modelUpdate,
          onClosed: closed,
        }, { default: () => h('input', { 'aria-label': '草稿' }) }),
      ],
    }, { global: { plugins: [ElementPlus], stubs: { transition: false } } })
    onTestFinished(() => wrapper.unmount())
    const trigger = wrapper.get('button').element as HTMLButtonElement
    const reopen = async () => {
      trigger.focus()
      open.value = true
      await flushPromises()
    }
    return { wrapper, trigger, reopen, open, loading, closeRequest, modelUpdate, closed }
  }

  function prompt() {
    return Array.from(document.querySelectorAll<HTMLElement>('body > .el-overlay'))
      .find((overlay) => overlay.style.display !== 'none' && overlay.textContent?.includes('放弃未保存的修改？'))
  }

  function clickButton(container: Element, label: string) {
    const button = Array.from(container.querySelectorAll('button')).find((item) => item.textContent?.trim() === label)
    expect(button).toBeDefined()
    button!.click()
  }

  it.each(['X', 'Esc', 'mask', 'cancel'])('makes one dirty close decision via %s', async (action) => {
    const { wrapper, trigger, reopen, closeRequest, modelUpdate, closed } = mountOverlay()
    await reopen()
    const input = wrapper.get<HTMLInputElement>('input')
    await input.setValue('未保存的输入')
    const request = async () => {
      if (action === 'X') await wrapper.get(closeButton).trigger('click')
      if (action === 'Esc') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }))
      if (action === 'mask') {
        const surface = wrapper.get(selector).element.closest(mask)!
        for (const event of ['mousedown', 'mouseup', 'click']) {
          surface.dispatchEvent(new MouseEvent(event, { bubbles: true }))
        }
      }
      if (action === 'cancel') clickButton(wrapper.get(selector).element, '取消')
      await flushPromises()
    }

    await request()
    expect(prompt()).toBeDefined()
    expect(closeRequest).toHaveBeenCalledTimes(1)
    expect(modelUpdate).not.toHaveBeenCalled()
    clickButton(prompt()!, '继续编辑')
    await vi.waitFor(() => expect(prompt()).toBeUndefined())
    expect(input.element.value).toBe('未保存的输入')

    await request()
    expect(closeRequest).toHaveBeenCalledTimes(2)
    clickButton(prompt()!, '放弃并关闭')
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1))
    expect(closeRequest).toHaveBeenCalledTimes(2)
    expect(modelUpdate.mock.calls).toEqual([[false]])
    expect(prompt()).toBeUndefined()
    expect(document.activeElement).toBe(trigger)
  })

  it('honors a parent close during save, clears a pending prompt and reopens normally', async () => {
    const { wrapper, trigger, reopen, loading, open, closeRequest, modelUpdate, closed } = mountOverlay()
    await reopen()
    await wrapper.get(closeButton).trigger('click')
    expect(prompt()).toBeDefined()
    loading.value = true
    await nextTick()
    expect(wrapper.find(closeButton).exists()).toBe(false)
    expect(wrapper.get(selector).findAll('button').every((button) => button.element.disabled)).toBe(true)
    expect(modelUpdate).not.toHaveBeenCalled()
    open.value = false
    await nextTick()
    loading.value = false
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1))
    expect(prompt()).toBeUndefined()
    expect(modelUpdate).not.toHaveBeenCalled()
    expect(closeRequest).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(trigger)

    await reopen()
    expect(wrapper.get(selector).isVisible()).toBe(true)
    await wrapper.get(closeButton).trigger('click')
    expect(prompt()).toBeDefined()
    expect(closeRequest).toHaveBeenCalledTimes(2)
  })

  it('honors a successful parent save with a dirty form and no pending prompt', async () => {
    const { reopen, open, closeRequest, modelUpdate, closed } = mountOverlay()
    await reopen()
    open.value = false
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1))
    expect(prompt()).toBeUndefined()
    expect(closeRequest).not.toHaveBeenCalled()
    expect(modelUpdate).not.toHaveBeenCalled()
  })
})

describe('PageShell primitive', () => {
  it('gives PageShell body a tokenized vertical gap between direct content blocks', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/shared/ui/PageShell.vue'), 'utf8')
    expect(source).toMatch(/\.page-shell__body\s*\{[^}]*display:\s*flex/s)
    expect(source).toMatch(/\.page-shell__body\s*\{[^}]*flex-direction:\s*column/s)
    expect(source).toMatch(/\.page-shell__body\s*\{[^}]*gap:\s*var\(--v25-space-4\)/s)
  })

  it('renders title, description, actions and body slots', () => {
    const wrapper = mount(PageShell, {
      global: { plugins: [ElementPlus] },
      props: { title: '员工列表', description: '管理员工主数据' },
      slots: { actions: '<button>新增</button>', default: '<p>body</p>' },
    })

    expect(wrapper.get('h1').text()).toBe('员工列表')
    expect(wrapper.get('h1').classes()).toContain('visually-hidden')
    expect(wrapper.text()).toContain('管理员工主数据')
    expect(wrapper.get('.page-shell__actions').text()).toContain('新增')
    expect(wrapper.get('.page-shell__body').text()).toContain('body')
  })

  it('keeps every route-level page h1 accessible but visually hidden', () => {
    const exemptions = new Set([
      'src/App.vue',
      'src/views/LoginView.vue',
      'src/views/ForbiddenView.vue',
      'src/views/NotFoundView.vue',
    ])
    const root = resolve(process.cwd(), 'src')
    const violations: string[] = []

    const visit = (directory: string): void => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const absolutePath = join(directory, entry.name)
        if (entry.isDirectory()) {
          visit(absolutePath)
          continue
        }
        if (!entry.name.endsWith('.vue')) continue

        const relativePath = absolutePath
          .slice(resolve(process.cwd()).length + 1)
          .replaceAll('\\', '/')
        if (exemptions.has(relativePath)) continue

        const source = readFileSync(absolutePath, 'utf8')
        for (const match of source.matchAll(/<h1\b[^>]*>/g)) {
          if (!match[0].includes('visually-hidden')) {
            violations.push(`${relativePath}: ${match[0]}`)
          }
        }
      }
    }

    visit(root)
    expect(violations).toEqual([])
  })
})

describe('DataTable contract', () => {
  it('renders a semantic table with caption, headers, cell slots and pagination events', async () => {
    const wrapper = mountWithElement(DataTable, {
      props: {
        columns,
        rows: [
          { id: 1, employee_no: '0007', name: '合成员工' },
          { id: 2, employee_no: '0008', name: '同名员工' },
        ],
        total: 42,
        page: 2,
        pageSize: 20,
        rowKey: 'id',
        rowTestId: (row: Record<string, unknown>) => `table-row-${String(row.id)}`,
      },
      slots: {
        'cell-actions': '<button type="button">查看</button>',
      },
      attachTo: document.body,
    })
    await flushPromises()

    expect(wrapper.find('table').exists()).toBe(true)
    expect(wrapper.get('.data-table__caption').text()).toContain('42')
    expect(wrapper.findAll('th')).toHaveLength(3)
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
    expect(wrapper.text()).toContain('0007')
    expect(wrapper.text()).toContain('查看')
    // The rowTestId contract survives the Element Plus table conversion so
    // page tests and browser automation can address real server rows.
    expect(wrapper.get('[data-testid="table-row-1"]').text()).toContain('0007')
    expect(wrapper.get('[data-testid="table-row-2"]').text()).toContain('0008')

    wrapper.findComponent({ name: 'ElPagination' }).vm.$emit('current-change', 3)
    wrapper.findComponent({ name: 'ElPagination' }).vm.$emit('size-change', 50)
    expect(wrapper.emitted('update:page')?.[0]).toEqual([3])
    expect(wrapper.emitted('update:pageSize')?.[0]).toEqual([50])
  })

  it('renders loading and empty states without fabricating rows', async () => {
    const wrapper = mountWithElement(DataTable, {
      props: {
        columns,
        rows: [],
        total: 0,
        page: 1,
        pageSize: 20,
        loading: false,
        emptyTitle: '暂无员工',
      },
      attachTo: document.body,
    })
    await flushPromises()

    expect(wrapper.text()).toContain('暂无员工')
    expect(wrapper.findAll('tbody tr:not(.data-table__empty-row)')).toHaveLength(0)

    await wrapper.setProps({ loading: true } as never)
    expect(wrapper.find('[data-testid="data-table-loading"]').exists()).toBe(true)
  })

  it('preserves toolbar and search slots and emits search updates', async () => {
    const wrapper = mountWithElement(DataTable, {
      props: {
        columns,
        rows: [{ id: 1, name: '合成员工' }],
        total: 1,
        page: 1,
        pageSize: 20,
        showSearch: true,
        searchValue: '',
      },
      slots: { toolbar: '<button type="button">导出</button>' },
      attachTo: document.body,
    })
    await flushPromises()

    expect(wrapper.text()).toContain('导出')
    const input = wrapper.find('input')
    expect(input.exists()).toBe(true)
    await input.setValue('0007')
    expect(wrapper.emitted('update:searchValue')?.at(-1)).toEqual(['0007'])
  })

  it('renders a retry action for errors and an accessible row region', async () => {
    const wrapper = mountWithElement(DataTable, {
      props: {
        columns,
        rows: [],
        total: 0,
        page: 1,
        pageSize: 20,
        error: '服务暂不可用',
      },
      attachTo: document.body,
    })
    await flushPromises()

    expect(wrapper.text()).toContain('服务暂不可用')
    const retry = wrapper.findAll('button').find((button) => button.text().includes('重试'))
    expect(retry).toBeTruthy()
    await retry?.trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
    expect(wrapper.find('[role="region"]').attributes('aria-label')).toContain('数据表格')
  })
})

describe('PageShell state contract', () => {
  it('does not own breadcrumbs, but keeps the partial warning and body without leaking API paths', () => {
    const wrapper = mount(PageShell, {
      global: { plugins: [ElementPlus] },
      props: {
        title: '合同台账',
        description: '维护合同版本',
        breadcrumb: ['人事', '劳动合同'],
        state: 'partial',
        partialReason: '合同模板服务暂不可用',
      },
      slots: { default: '<p>body</p>' },
    })

    expect(wrapper.find('.page-shell__breadcrumb').exists()).toBe(false)
    expect(wrapper.text()).toContain('合同模板服务暂不可用')
    expect(wrapper.text()).not.toContain('/v1/')
    expect(wrapper.get('.page-shell__body').text()).toContain('body')
  })

  it('renders loading, empty, error and forbidden states distinctly', async () => {
    const wrapper = mount(PageShell, { props: { title: 'x', state: 'loading' }, global: { plugins: [ElementPlus] } })
    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    expect(wrapper.find('.page-shell__body').exists()).toBe(false)

    await wrapper.setProps({ state: 'empty' })
    expect(wrapper.text()).toContain('暂无数据')

    await wrapper.setProps({ state: 'error' })
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    await wrapper.findAllComponents({ name: 'ElButton' })[0]!.trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)

    await wrapper.setProps({ state: 'forbidden' })
    expect(wrapper.text()).toContain('没有访问此页面的权限')
  })
})

describe('BusinessForm contract', () => {
  it('does not override the contract BusinessForm with a second fixed field grid', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/modules/people/contracts/components/ContractFormDrawer.vue'),
      'utf8',
    )
    expect(source).not.toContain('contract-form__grid')
    expect(source).toMatch(/\.contract-form__comparison dl\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s)
    expect(source).not.toMatch(/<BusinessField\b(?:(?!<BusinessField\b)[\s\S])*?:span="2"/g)
  })


  it('defaults to left labels, one column and passes real form-item rules', async () => {
    const wrapper = mountWithElement(BusinessForm, {
      props: {
        model: { name: '' },
        rules: { name: [{ required: true, message: '请输入姓名', trigger: 'blur' }] },
      },
      slots: {
        default: () => h(BusinessField, {
          label: '姓名',
          prop: 'name',
          rules: [{ required: true, message: '请输入姓名', trigger: 'blur' }],
        }, () => h(resolveComponent('el-input')!, { modelValue: '' })),
      },
      attachTo: document.body,
    })
    await flushPromises()

    const form = wrapper.findComponent({ name: 'ElForm' })
    const item = wrapper.findComponent({ name: 'ElFormItem' })
    expect(form.props('labelPosition')).toBe('left')
    expect(form.props('labelWidth')).toBe('112px')
    expect(wrapper.classes()).toContain('business-form--1-column')
    expect(item.props('prop')).toBe('name')
    expect(item.props('rules')).toHaveLength(1)

    expect(item.props('rules')).toHaveLength(1)
  })

  it('exposes Element Plus validation and renders server field errors', async () => {
    const wrapper = mountWithElement(BusinessForm, {
      props: {
        model: { employee_no: '' },
        rules: { employee_no: [{ required: true, message: '请输入员工编号', trigger: 'blur' }] },
        fieldErrors: { employee_no: '员工编号已存在' },
        submitError: '保存失败，请重试',
      },
      slots: {
        default: () => h(resolveComponent('el-form-item')!, { label: '员工编号', prop: 'employee_no' }, () => h(resolveComponent('el-input')!, { modelValue: '' })),
      },
      attachTo: document.body,
    })
    await flushPromises()

    expect(wrapper.find('.business-form__grid').exists()).toBe(true)
    expect(wrapper.text()).toContain('员工编号已存在')
    expect(wrapper.text()).toContain('保存失败，请重试')
    expect(wrapper.text()).not.toContain('POST /v1')

    expect((wrapper.vm as unknown as { validate: () => Promise<boolean> }).validate).toBeTypeOf('function')
  })
})

  it('renders a spanning field with help text and forwards date-picker error state', async () => {
    const wrapper = mountWithElement(BusinessField, {
      props: { label: '备注', prop: 'remark', span: 2, help: '最多 500 字' },
      slots: { default: '<textarea />' },
    })
    expect(wrapper.classes()).toContain('business-field--span-2')
    expect(wrapper.text()).toContain('最多 500 字')

    const date = mountWithElement(BusinessDatePicker, {
      props: { modelValue: '2026-01-01', error: '日期无效' },
    })
    expect(date.text()).toContain('日期无效')
    expect(date.find('.is-error').exists()).toBe(true)
  })

  it('renders one accessible error for a shared business field', async () => {
    const wrapper = mountWithElement(BusinessField, {
      props: {
        label: '员工编号',
        prop: 'employee_no',
        error: '员工编号已存在',
      },
      slots: { default: '<input aria-label="员工编号" />' },
    })

    await vi.waitFor(() => {
      expect(wrapper.findAll('.el-form-item__error')).toHaveLength(1)
    })
    expect(wrapper.findAll('[role="alert"]')).toHaveLength(1)
    expect(wrapper.findAll('.business-field__error')).toHaveLength(0)
    expect(wrapper.text()).toContain('员工编号已存在')
  })

describe('SearchPanel contract', () => {
  it('preserves typed values, drops empty values and only exposes whitelisted filters', async () => {
    const wrapper = mount(SearchPanel, {
      global: { plugins: [ElementPlus] },
      props: {
        modelValue: { name: ' 员工 ', status: '', page: 2, enabled: false, empty: null, missing: undefined, range: ['2026-01-01', '2026-01-31'], rogue: 'x' },
        defaults: {},
        whitelist: ['name', 'status', 'page', 'enabled', 'empty', 'missing', 'range'],
      },
      slots: { default: '<input aria-label="姓名" />' },
    })

    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('query')?.at(-1)?.[0]).toEqual({
      name: ' 员工 ',
      page: 2,
      enabled: false,
      range: ['2026-01-01', '2026-01-31'],
    })
    expect(wrapper.emitted('update:modelValue')).toHaveLength(1)
  })

  it('resets to a cloned defaults snapshot and emits exactly one reset query', async () => {
    const defaults = { status: 'OPEN', page: 1, range: ['2026-01-01', '2026-01-31'] }
    const wrapper = mount(SearchPanel, {
      global: { plugins: [ElementPlus] },
      props: { modelValue: { status: 'CLOSED', page: 3 }, defaults },
      slots: { default: '<input aria-label="姓名" />' },
    })

    await wrapper.findAllComponents({ name: 'ElButton' })[1]!.trigger('click')
    const resetValue = wrapper.emitted('reset')?.at(-1)?.[0]
    expect(resetValue).toEqual(defaults)
    expect(resetValue).not.toBe(defaults)
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toEqual(defaults)
    expect(wrapper.emitted('reset')).toHaveLength(1)
    expect(wrapper.emitted('query')).toBeUndefined()
  })

  it('renders a search field as a real left-label form item', async () => {
    const wrapper = mount(SearchField, {
      global: { plugins: [ElementPlus] },
      props: { label: '状态', prop: 'status' },
      slots: { default: '<input />' },
    })

    const item = wrapper.findComponent({ name: 'ElFormItem' })
    expect(item.exists()).toBe(true)
    expect(item.props('label')).toBe('状态')
    expect(item.props('prop')).toBe('status')
    expect(item.props('labelWidth')).toBe('80px')
  })
})

describe('shared field layout contracts', () => {
  const sourceOf = (file: string): string =>
    readFileSync(resolve(process.cwd(), 'src/shared/ui', file), 'utf8')

  it('makes every control inside a business field fill the field content area', () => {
    const source = sourceOf('BusinessField.vue')
    expect(source).toMatch(/\.el-form-item__content\)\s*\{[^}]*width:\s*100%/s)
    expect(source).toMatch(/\.el-form-item__content\)\s*\{[^}]*display:\s*flex/s)
    expect(source).toMatch(/\.el-date-editor[\s\S]{0,400}?width:\s*100%/)
    expect(source).toMatch(/\.object-picker[\s\S]{0,400}?width:\s*100%/)
    expect(source).toMatch(/\.el-input-number[\s\S]{0,400}?width:\s*100%/)
  })

  it('makes every control inside a search field fill the field content area', () => {
    const source = sourceOf('SearchField.vue')
    expect(source).toMatch(/\.el-form-item__content\)\s*\{[^}]*display:\s*flex/s)
    expect(source).toMatch(/\.el-date-editor[\s\S]{0,400}?width:\s*100%/)
    expect(source).toMatch(/\.object-picker[\s\S]{0,400}?width:\s*100%/)
  })

  it('collapses business form columns by the form width, not the viewport', () => {
    const source = sourceOf('BusinessForm.vue')
    expect(source).toMatch(/container-type:\s*inline-size/)
    expect(source).toMatch(/@container\s*\(max-width:\s*759px\)/)
    expect(source).toMatch(/@media\s*\(max-width:\s*879px\)/)
  })

  it('collapses the search panel grid by the panel width and aligns actions with controls', () => {
    const source = sourceOf('SearchPanel.vue')
    expect(source).toMatch(/container-type:\s*inline-size/)
    expect(source).toMatch(/@container\s*\(max-width:\s*1199px\)/)
    expect(source).toMatch(/@container\s*\(max-width:\s*839px\)/)
    expect(source).toMatch(/search-panel__actions[\s\S]{0,200}?min-height:\s*var\(--v25-control-height\)/)
  })

  it('keeps a lone search field inside one responsive grid column', () => {
    const source = sourceOf('SearchPanel.vue')
    expect(source).not.toMatch(
      /\.search-panel__grid\s*>\s*:only-child\s*\{[^}]*grid-column\s*:\s*1\s*\/\s*-1/s,
    )
  })

  it('keeps the business date picker root full width', () => {
    const source = sourceOf('BusinessDatePicker.vue')
    expect(source).toMatch(/width:\s*100%/)
  })

  it('keeps the search panel as the only layout owner for its grid and actions', () => {
    const panel = sourceOf('SearchPanel.vue')
    expect(panel).toMatch(/\.search-panel\s*\{[^}]*display:\s*grid/s)
    expect(panel).toMatch(/\.search-panel\s*\{[^}]*width:\s*100%/s)
    expect(panel).toContain('search-panel__actions')

    // A caller class that declares display:flex on <SearchPanel> overrides the
    // panel grid and makes the actions row overlap the fields. Plain string
    // scanning keeps the check readable and avoids nested-regex escaping.
    const modules = readdirSync(resolve(process.cwd(), 'src/modules'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.vue'))
      .map((entry) => join(entry.parentPath ?? '', entry.name))
    const offenders: string[] = []
    for (const file of modules) {
      const source = readFileSync(file, 'utf8')
      for (const openTagMatch of source.matchAll(/<SearchPanel\b[\s\S]*?>/g)) {
        const openTag = openTagMatch[0]
        const classAttr = openTag.match(/class="([^"]+)"/)
        if (classAttr === null) continue
        for (const cls of (classAttr[1] ?? '').split(/\s+/).filter(Boolean)) {
          const ruleStart = source.indexOf('.' + cls + ' {')
          if (ruleStart === -1) continue
          const ruleEnd = source.indexOf('}', ruleStart)
          const rule = source.slice(ruleStart, ruleEnd)
          if (rule.includes('display: flex') || rule.includes('display: flex;')) {
            offenders.push(file + ': .' + cls)
          }
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('keeps FormDrawer and FormDialog as the only overlay body padding owners', () => {
    const drawer = readFileSync(resolve(process.cwd(), 'src/shared/ui/FormDrawer.vue'), 'utf8')
    const dialog = readFileSync(resolve(process.cwd(), 'src/shared/ui/FormDialog.vue'), 'utf8')
    expect(drawer).toMatch(/\.form-drawer__body\s*\{[^}]*padding:/s)
    expect(drawer).toMatch(/\.form-drawer__footer\s*\{[^}]*gap:\s*var\(--v25-space-2\)/s)
    expect(drawer).toMatch(/\.form-drawer__footer :deep\(> \.el-button \+ \.el-button\)\s*\{[^}]*margin-left:\s*0/s)
    expect(dialog).toMatch(/\.form-dialog__footer\s*\{[^}]*gap:\s*var\(--v25-space-2\)/s)
    expect(dialog).toMatch(/\.form-dialog__footer :deep\(> \.el-button \+ \.el-button\)\s*\{[^}]*margin-left:\s*0/s)

    expect(dialog).toMatch(/\.form-dialog__body\s*\{[^}]*padding:/s)

    // Callers must not re-add a full four-side page padding on the outer form.
    for (const file of [
      'modules/time/leave/components/LeaveRequestDrawer.vue',
      'modules/time/travel/components/TravelRequestDrawer.vue',
    ]) {
      const source = readFileSync(resolve(process.cwd(), 'src', file), 'utf8')
      expect(source, file).not.toMatch(/^\.(leave|travel)-drawer__form \{[^}]*padding:\s*\d+px\s+\d+px/sm)
    }
  })

  it('keeps every object picker root full width', () => {
    for (const file of [
      'pickers/EmployeePicker.vue',
      'pickers/DepartmentPicker.vue',
      'pickers/PositionPicker.vue',
      'pickers/ContractPicker.vue',
      'pickers/SalarySchemePicker.vue',
    ]) {
      expect(sourceOf(file), file).toMatch(/\.object-picker\s*\{[^}]*width:\s*100%/s)
    }
  })
})
