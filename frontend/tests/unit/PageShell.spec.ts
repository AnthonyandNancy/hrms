import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import PageShell from '@/shared/ui/PageShell.vue'

describe('PageShell', () => {
  it('renders title, primary action slot and multiple body blocks', () => {
    const wrapper = mount(PageShell, {
      props: { title: '员工列表' },
      slots: {
        actions: '<button>新增员工</button>',
        default: '<section data-testid="search">搜索</section><section data-testid="results">结果</section>',
      },
    })
    expect(wrapper.text()).toContain('员工列表')
    expect(wrapper.get('h1').classes()).toContain('visually-hidden')
    expect(wrapper.text()).toContain('新增员工')
    expect(wrapper.get('.page-shell__body [data-testid="search"]').text()).toContain('搜索')
    expect(wrapper.get('.page-shell__body [data-testid="results"]').text()).toContain('结果')
  })

  it('does not render page-local breadcrumbs', () => {
    const wrapper = mount(PageShell, {
      props: { title: '员工列表', breadcrumb: ['人事', '员工列表'] },
    })

    expect(wrapper.find('.page-shell__breadcrumb').exists()).toBe(false)
    expect(wrapper.find('nav').exists()).toBe(false)
  })
})
