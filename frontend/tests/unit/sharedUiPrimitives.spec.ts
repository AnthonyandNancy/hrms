import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { afterEach, describe, expect, it } from 'vitest'
import { h, nextTick, resolveComponent } from 'vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import PageShell from '@/shared/ui/PageShell.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'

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

    const control = wrapper.findComponent({ name: 'ElDrawer' })
    control.vm.$emit('close')
    await nextTick()
    await flushPromises()

    // The component emits an explicit close request; the parent decides whether
    // to discard. It must not silently emit update:modelValue=false.
    expect(wrapper.emitted('close-request')).toHaveLength(1)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(document.body.textContent).toContain('放弃未保存的修改')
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
    expect(document.querySelector('.form-dialog__footer')).not.toBeNull()
    expect(document.body.textContent).toContain('确认操作')
  })
})

describe('PageShell primitive', () => {
  it('renders title, description, actions and body slots', () => {
    const wrapper = mount(PageShell, {
      global: { plugins: [ElementPlus] },
      props: { title: '员工列表', description: '管理员工主数据' },
      slots: { actions: '<button>新增</button>', default: '<p>body</p>' },
    })

    expect(wrapper.get('h1').text()).toBe('员工列表')
    expect(wrapper.text()).toContain('管理员工主数据')
    expect(wrapper.get('.page-shell__actions').text()).toContain('新增')
    expect(wrapper.get('.page-shell__body').text()).toContain('body')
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
  it('renders breadcrumb, partial warning and normal body without leaking API paths', () => {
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

    expect(wrapper.get('.page-shell__breadcrumb').text()).toContain('劳动合同')
    expect(wrapper.text()).toContain('合同模板服务暂不可用')
    expect(wrapper.text()).not.toContain('/v1/')
    expect(wrapper.find('.page-shell__body').exists()).toBe(false)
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

describe('SearchPanel contract', () => {
  it('serializes only whitelisted non-empty filters and resets to page one', async () => {
    const wrapper = mount(SearchPanel, {
      global: { plugins: [ElementPlus] },
      props: {
        modelValue: { name: ' 员工 ', status: '', page: '2', rogue: 'x' },
        whitelist: ['name', 'status', 'page'],
      },
      slots: { default: '<input aria-label="姓名" v-model="name" />' },
    })

    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('query')?.at(-1)?.[0]).toEqual({ name: '员工', page: '2' })

    await wrapper.findAllComponents({ name: 'ElButton' })[1]!.trigger('click')
    expect(wrapper.emitted('reset')).toHaveLength(1)
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toEqual({})
  })
})
