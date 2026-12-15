import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ElementPlus from 'element-plus'
import LoginView from '@/views/LoginView.vue'
import { useSessionStore } from '@/stores/session'
import { ApiError } from '@/api/errors'

const auth = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  permissions: vi.fn(),
  login: vi.fn(),
  verifyTotp: vi.fn(),
  logout: vi.fn(),
  enrollMfa: vi.fn(),
  confirmMfa: vi.fn(),
  demoAccounts: vi.fn(),
}))

vi.mock('@/api', () => ({
  getApi: () => ({ auth }),
}))

const authenticatedSession = {
  authenticated: true,
  principal: {
    userId: 3,
    tenantId: 1,
    employmentId: 1,
    displayName: 'Synthetic Operator',
    email: 'operator@example.invalid',
    employmentNo: 'E1003',
    jobTitle: 'HR administrator',
    orgName: 'Synthetic Manufacturing',
    initials: 'SO',
    isPrivileged: true,
    hasMfa: true,
    authVersion: 1,
    tenantTimezone: 'Asia/Shanghai',
    companyName: 'Synthetic Manufacturing',
  },
  capabilities: ['iam.session.manage'],
  csrfToken: 'csrf-token',
  sessionExpiresAt: '2026-11-26T21:00:00Z',
  mfaEnrollmentRequired: false,
}

async function mountLogin(path = '/login', attachTo?: HTMLElement) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'login', component: LoginView },
      { path: '/workspace', name: 'workspace', component: { template: '<div>workspace</div>' } },
      { path: '/account', name: 'account', component: { template: '<div>account</div>' } },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(LoginView, { attachTo, global: { plugins: [pinia, router, ElementPlus] } })
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  auth.bootstrap.mockReset()
  auth.permissions.mockReset()
  auth.login.mockReset()
  auth.verifyTotp.mockReset()
  auth.logout.mockReset()
  auth.enrollMfa.mockReset()
  auth.confirmMfa.mockReset()
  auth.demoAccounts.mockReset()
  auth.bootstrap.mockResolvedValue({ ...authenticatedSession, authenticated: false, principal: null })
  auth.permissions.mockResolvedValue({
    pages: [],
    menus: [],
    actions: [],
    field_capabilities: [],
    scope_labels: [],
    auth_version: 1,
    wildcard: false,
  })
})

describe('password-only login page', () => {
  it('uses the Jinghe Packaging brand on the anonymous login screen', async () => {
    const { wrapper } = await mountLogin()

    expect(wrapper.get('.login-brand__mark').text()).toBe('菁')
    expect(wrapper.get('.login-brand__name').text()).toBe('菁禾包装 HR')
    expect(wrapper.text()).not.toContain('澄明')
  })

  it('renders username, password, a real visibility button and the submit button', async () => {
    const { wrapper } = await mountLogin()

    expect(wrapper.find('#login-username').exists()).toBe(true)
    expect(wrapper.find('#login-password').exists()).toBe(true)
    expect(wrapper.get('form.login-form').findAll('input')).toHaveLength(2)
    expect(wrapper.findAll('button')).toHaveLength(2)
    expect(wrapper.get('button[type="submit"]').text()).toContain('登录')
    expect(wrapper.get('button[aria-label="显示密码"]').attributes('type')).toBe('button')
  })

  it('toggles password visibility from click, Enter and Space without changing value, focus or posting', async () => {
    const { wrapper } = await mountLogin('/login', document.body)
    try {
      const password = wrapper.get('#login-password')
      const input = password.element as HTMLInputElement
      const toggle = wrapper.get('button[aria-label="显示密码"]')
      const button = toggle.element as HTMLButtonElement
      await wrapper.get('#login-username').setValue('synthetic.operator')
      await password.setValue('synthetic-password')
      input.focus()
      expect(document.activeElement).toBe(input)
      expect(toggle.attributes('aria-pressed')).toBe('false')

      await toggle.trigger('mousedown')
      await toggle.trigger('click')
      await flushPromises()
      expect(password.attributes('type')).toBe('text')
      expect(input.value).toBe('synthetic-password')
      expect(toggle.attributes('aria-label')).toBe('隐藏密码')
      expect(toggle.attributes('aria-pressed')).toBe('true')
      expect(document.activeElement).toBe(input)
      expect(auth.login).not.toHaveBeenCalled()

      expect(button.tabIndex).toBe(0)
      expect(wrapper.get('form.login-form').findAll('input, button').map((item) => item.element))
        .toEqual([wrapper.get('#login-username').element, input, button, wrapper.get('button[type="submit"]').element])
      button.focus()
      expect(document.activeElement).toBe(button)

      // jsdom does not synthesize a native button's keyboard click.
      await toggle.trigger('keydown', { key: 'Enter' })
      await toggle.trigger('keyup', { key: 'Enter' })
      await flushPromises()
      expect(password.attributes('type')).toBe('password')
      expect(input.value).toBe('synthetic-password')
      expect(toggle.attributes('aria-label')).toBe('显示密码')
      expect(toggle.attributes('aria-pressed')).toBe('false')
      expect(document.activeElement).toBe(button)
      expect(auth.login).not.toHaveBeenCalled()

      await toggle.trigger('keydown', { key: ' ' })
      expect(password.attributes('type')).toBe('password')
      await toggle.trigger('keyup', { key: ' ' })
      await flushPromises()
      expect(password.attributes('type')).toBe('text')
      expect(input.value).toBe('synthetic-password')
      expect(toggle.attributes('aria-label')).toBe('隐藏密码')
      expect(toggle.attributes('aria-pressed')).toBe('true')
      expect(document.activeElement).toBe(button)
      expect(auth.login).not.toHaveBeenCalled()
      expect(auth.verifyTotp).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('does not render MFA, CAPTCHA or enrollment controls before a login attempt', async () => {
    const { wrapper } = await mountLogin()

    expect(wrapper.find('#login-totp').exists()).toBe(false)
    expect(wrapper.find('.mfa-destination').exists()).toBe(false)
    expect(wrapper.find('[data-testid="mfa-enroll"]').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/动态验证码|验证你的身份|验证码|CAPTCHA|图形码|绑定动态口令/)
  })

  it('submits only username and password to POST /v1/auth/login and navigates on success', async () => {
    auth.login.mockResolvedValue({ status: 'AUTHENTICATED', session: authenticatedSession })
    const { wrapper, router } = await mountLogin('/login?redirect=/workspace')

    await wrapper.get('#login-username').setValue('synthetic.operator')
    await wrapper.get('#login-password').setValue('Synthetic-Pass-2026!')
    await wrapper.get('form.login-form').trigger('submit')
    await flushPromises()

    expect(auth.login).toHaveBeenCalledTimes(1)
    expect(auth.login).toHaveBeenCalledWith({
      username: 'synthetic.operator',
      password: 'Synthetic-Pass-2026!',
    })
    const session = useSessionStore()
    expect(session.status).toBe('authenticated')
    expect(router.currentRoute.value.path).toBe('/workspace')
  })

  it('lands on the first granted menu page when no redirect is requested', async () => {
    auth.login.mockResolvedValue({ status: 'AUTHENTICATED', session: authenticatedSession })
    auth.permissions.mockResolvedValue({
      pages: [{ page_code: 'account', path: '/account' }],
      actions: ['iam.session.manage'],
      action_codes: ['iam.session.manage'],
      field_capabilities: [],
      scope_labels: [],
      auth_version: 1,
      wildcard: false,
    })
    const { wrapper, router } = await mountLogin()

    await wrapper.get('#login-username').setValue('synthetic.operator')
    await wrapper.get('#login-password').setValue('Synthetic-Pass-2026!')
    await wrapper.get('form.login-form').trigger('submit')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/account')
  })

  it('shows the API error and never asks for a second factor when login is rejected', async () => {
    auth.login.mockRejectedValue(new Error('账号或密码不正确'))
    const { wrapper } = await mountLogin()

    await wrapper.get('#login-username').setValue('synthetic.operator')
    await wrapper.get('#login-password').setValue('Synthetic-Pass-2026!')
    await wrapper.get('form.login-form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('账号或密码不正确')
    expect(wrapper.find('#login-totp').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('动态验证码')
  })
})


describe('login error feedback and submission state', () => {
  it.each([
    ['UNAUTHENTICATED', 401, '账号或密码错误'],
    ['CSRF_FAILED', 419, '会话安全校验失败，请刷新会话后重试。'],
    ['RATE_LIMITED', 429, '操作过于频繁，请稍后再试。'],
    ['NETWORK_ERROR', 0, '网络连接失败，请检查网络后重试。'],
  ] as const)('shows the correct Chinese feedback for %s and keeps the form', async (code, status, copy) => {
    auth.login.mockRejectedValue(new ApiError(code, 'Request failed with status code ' + status, { status, requestId: 'login-request' }))
    const { wrapper, router } = await mountLogin()
    await wrapper.get('#login-username').setValue('synthetic.operator')
    await wrapper.get('#login-password').setValue('Synthetic-Pass-2026!')
    await wrapper.get('form.login-form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('.login-card__alert').text()).toContain(copy)
    expect(wrapper.text()).not.toMatch(/Request failed|undefined/)
    expect((wrapper.get('#login-username').element as HTMLInputElement).value).toBe('synthetic.operator')
    expect((wrapper.get('#login-password').element as HTMLInputElement).value).toBe('Synthetic-Pass-2026!')
    expect(router.currentRoute.value.path).toBe('/login')
    expect(auth.login).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('does not submit empty fields', async () => {
    const { wrapper } = await mountLogin()
    await wrapper.get('form.login-form').trigger('submit')
    await flushPromises()
    expect(auth.login).not.toHaveBeenCalled()
    expect(wrapper.findAll('.field-error')).toHaveLength(2)
    wrapper.unmount()
  })

  it('allows only one pending login when Enter and form submission overlap', async () => {
    let rejectLogin!: (error: Error) => void
    auth.login.mockReturnValue(new Promise((_resolve, reject) => { rejectLogin = reject }))
    const { wrapper } = await mountLogin()
    await wrapper.get('#login-username').setValue('synthetic.operator')
    await wrapper.get('#login-password').setValue('Synthetic-Pass-2026!')
    await wrapper.get('form.login-form').trigger('submit')
    await wrapper.get('#login-password').trigger('keyup', { key: 'Enter' })
    await wrapper.get('form.login-form').trigger('submit')
    expect(auth.login).toHaveBeenCalledTimes(1)
    rejectLogin(new ApiError('RATE_LIMITED', 'Too many requests'))
    await flushPromises()
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('keeps the MFA challenge screen and redirect after password acceptance', async () => {
    auth.login.mockResolvedValue({ status: 'MFA_REQUIRED', challengeId: 'challenge-1', maskedDestination: 'TOTP' })
    const { wrapper, router } = await mountLogin('/login?redirect=/workspace')
    await wrapper.get('#login-username').setValue('synthetic.operator')
    await wrapper.get('#login-password').setValue('Synthetic-Pass-2026!')
    await wrapper.get('form.login-form').trigger('submit')
    await flushPromises()
    expect(useSessionStore().status).toBe('mfa_required')
    expect(wrapper.get('#login-totp').isVisible()).toBe(true)
    expect(router.currentRoute.value.query).toEqual({ mfa: '1', redirect: '/workspace' })
    expect(auth.verifyTotp).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
