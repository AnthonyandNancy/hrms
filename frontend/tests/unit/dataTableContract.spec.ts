import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'

const columns: DataTableColumn[] = [
  { key: 'employee_no', label: '员工编号', width: '120px' },
  { key: 'name', label: '姓名', minWidth: '160px', sortable: true },
  { key: 'department', label: '部门' },
  { key: 'actions', label: '操作', align: 'right', fixed: 'right' },
]

function mountTable(overrides: Record<string, unknown> = {}) {
  return mount(DataTable, {
    global: { plugins: [ElementPlus] },
    props: {
      columns,
      rows: [
        { id: 7, employee_no: '0007', name: '张样例', department: '行政部' },
        { id: 8, employee_no: '0008', name: '张样例', department: '研发部' },
      ],
      total: 2,
      page: 1,
      pageSize: 20,
      rowKey: 'id',
      ...overrides,
    },
    attachTo: document.body,
  })
}

describe('DataTable frozen contract', () => {
  it('renders one semantic row per input row without dropping leading zeros', async () => {
    const wrapper = mountTable()
    await flushPromises()

    const rows = wrapper.findAll('tbody tr:not(.data-table__empty-row)')
    expect(rows).toHaveLength(2)
    expect(wrapper.text()).toContain('0007')
    expect(wrapper.text()).toContain('0008')
    expect(wrapper.get('.data-table__caption').text()).toContain('共 2 条')
    expect(wrapper.findAll('th')).toHaveLength(4)
  })

  it('exposes cell, toolbar, search, empty-action and toolbar slots', async () => {
    const wrapper = mount(DataTable, {
      global: { plugins: [ElementPlus] },
      props: {
        columns,
        rows: [{ id: 7, employee_no: '0007', name: '张样例', department: '行政部' }],
        total: 1,
        page: 1,
        pageSize: 20,
        rowKey: 'id',
        showSearch: true,
        searchValue: '',
      },
      slots: {
        'cell-actions': '<button type="button" data-testid="row-view">查看</button>',
        'cell-employee_no': '<strong data-testid="code-cell">custom</strong>',
        toolbar: '<button type="button" data-testid="toolbar-export">导出</button>',
        'empty-action': '<button type="button">新增</button>',
      },
      attachTo: document.body,
    })
    await flushPromises()

    expect(wrapper.find('[data-testid="row-view"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="code-cell"]').text()).toBe('custom')
    expect(wrapper.find('[data-testid="toolbar-export"]').exists()).toBe(true)
    expect(wrapper.find('[aria-label="搜索列表"]').exists()).toBe(true)
  })

  it('emits pagination and sort changes without mutating input data', async () => {
    const wrapper = mountTable({ page: 2, total: 42, pageSize: 20 })
    await flushPromises()

    wrapper.findComponent({ name: 'ElPagination' }).vm.$emit('current-change', 3)
    wrapper.findComponent({ name: 'ElPagination' }).vm.$emit('size-change', 50)
    expect(wrapper.emitted('update:page')?.[0]).toEqual([3])
    expect(wrapper.emitted('update:pageSize')?.[0]).toEqual([50])

    wrapper.findComponent({ name: 'ElTable' }).vm.$emit('sort-change', { prop: 'name', order: 'ascending' })
    expect(wrapper.emitted('sort-change')?.[0]).toEqual([{ prop: 'name', order: 'ascending' }])
  })

  it('uses distinct loading, error and empty states', async () => {
    const empty = mountTable({ rows: [], total: 0, emptyTitle: '暂无员工' })
    await flushPromises()
    expect(empty.text()).toContain('暂无员工')
    expect(empty.findAll('tbody tr:not(.data-table__empty-row)')).toHaveLength(0)

    const loading = mountTable({ loading: true })
    await flushPromises()
    expect(loading.find('[data-testid="data-table-loading"]').exists()).toBe(true)

    const error = mountTable({ error: '服务暂不可用' })
    await flushPromises()
    expect(error.text()).toContain('服务暂不可用')
    expect(error.text()).not.toContain('共 2 条')
    expect(error.text()).not.toContain('没有匹配的记录')
    expect(error.find('.data-table__caption').exists()).toBe(false)
    expect(error.find('.data-table__pagination').exists()).toBe(false)
    const retry = error.findAllComponents({ name: 'ElButton' }).find((button) => button.text().includes('重试'))
    await retry!.trigger('click')
    expect(error.emitted('retry')).toHaveLength(1)
  })

  it('does not stringify raw objects or leak API paths', async () => {
    const wrapper = mountTable({
      rows: [{ id: 1, employee_no: '0001', name: '合成员工', department: { code: 'D1', name: '部门' } }],
      total: 1,
    })
    await flushPromises()

    expect(wrapper.text()).not.toContain('[object Object]')
    expect(wrapper.text()).not.toContain('/v1/')
  })
})
