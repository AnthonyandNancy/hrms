import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { defineComponent } from 'vue'
import { describe, expect, it } from 'vitest'
import PayrollActionBar from '@/modules/payroll/components/PayrollActionBar.vue'
import type { PayrollRunStatus } from '@/modules/payroll/api'

const OverlayStub = defineComponent({
  inheritAttrs: false,
  props: { modelValue: Boolean, title: String },
  emits: ['update:modelValue'],
  template: `<div v-if="modelValue" v-bind="$attrs" class="overlay-stub" role="dialog">
    <h2 v-if="title">{{ title }}</h2>
    <slot />
    <slot name="footer" />
  </div>`,
})

describe('payroll object allowed actions', () => {
  it('uses the server action list instead of local capability/status inference', () => {
    const wrapper = mount(PayrollActionBar, {
      props: {
        status: 'REVIEWED',
        period: '2026-11',
        allowedActions: ['payroll.run.detail.approve'],
      },
      global: { plugins: [ElementPlus], stubs: { ElDialog: OverlayStub, teleport: true } },
    })

    expect(wrapper.get('[data-testid="payroll-action-approve"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.find('[data-testid="payroll-action-review"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="payroll-action-publish"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('payroll.run.approve')
    expect(wrapper.text()).not.toContain('payroll.run.publish')
  })
})


describe('Step23 and Step24 server-authorized payroll actions', () => {
  it('renders real payment evidence inputs after opening an allowed published action', async () => {
    const wrapper = mount(PayrollActionBar, {
      props: { status: 'PUBLISHED', period: '2026-11', allowedActions: ['payroll.run.detail.mark-paid'] },
      global: { plugins: [ElementPlus], stubs: { ElDialog: OverlayStub, teleport: true } },
    })
    await wrapper.get('[data-testid="payroll-action-mark-paid"]').trigger('click')
    await flushPromises()
    const dialog = wrapper.get('[data-testid="payroll-action-confirm"]')
    expect(dialog.text()).toContain('2026-11')
    expect(dialog.find('input[aria-label="付款凭证编号"]').exists()).toBe(true)
    expect(dialog.find('textarea[aria-label="手工确认原因"]').exists()).toBe(true)
    expect(wrapper.emitted('action')).toBeUndefined()
    wrapper.unmount()
  })

  it.each([
    ['CALCULATED', 'review'],
    ['REVIEWED', 'approve'],
    ['APPROVED', 'publish'],
  ] as const)('hides the %s action removed by the server SoD decision', (status, action) => {
    const wrapper = mount(PayrollActionBar, {
      props: { status, period: '2026-11', allowedActions: [] },
      global: { plugins: [ElementPlus], stubs: { ElDialog: OverlayStub, teleport: true } },
    })
    expect(wrapper.find(`[data-testid="payroll-action-${action}"]`).exists()).toBe(false)
    wrapper.unmount()
  })

  it.each([
    ['PUBLISHED', 'mark-paid'],
    ['PAID', 'close'],
    ['CLOSED', 'close'],
  ] as const)('keeps server-authorized %s %s available while financial data is read-only', async (status, action) => {
    const wrapper = mount(PayrollActionBar, {
      props: { status: status as PayrollRunStatus, period: '2026-11', readOnly: true, allowedActions: [`payroll.run.detail.${action}`] },
      global: { plugins: [ElementPlus], stubs: { ElDialog: OverlayStub, teleport: true } },
    })
    const button = wrapper.get(`[data-testid="payroll-action-${action}"]`)
    expect(button.attributes('disabled')).toBeUndefined()
    await button.trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="payroll-action-confirm"]').text()).toContain('2026-11')
    wrapper.unmount()
  })
})
