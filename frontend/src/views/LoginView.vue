<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowRight, Hide, Lock, Setting, View } from '@element-plus/icons-vue'
import { useSessionStore } from '@/stores/session'
import { loginSchema, totpSchema, validate } from '@/utils/validation'
import { errorCopy } from '@/api/errors'

const router = useRouter()
const route = useRoute()
const session = useSessionStore()

// Never ship a working credential in the bundle. The username is a harmless
// convenience prefill; the password must be typed by the human operating the
// Local development helper. Production builds must use the HTTP adapter.
const form = reactive({
  username: '',
  password: '',
})
const totpCode = ref('')
const errors = reactive<Record<string, string>>({})
const totpError = ref('')
const submitting = ref(false)
const passwordVisible = ref(false)
const totpSubmitting = ref(false)
const expiredVisible = ref(route.query.expired === '1')

const mfaRequired = computed(() => session.status === 'mfa_required')
const companyLabel = computed(() => session.principal?.companyName ?? 'HRMS')

function clearErrors(): void {
  for (const key of Object.keys(errors)) delete errors[key]
  totpError.value = ''
}

function togglePasswordVisibility(): void {
  const activeElement = document.activeElement
  passwordVisible.value = !passwordVisible.value
  void nextTick(() => {
    if (activeElement instanceof HTMLElement) activeElement.focus()
  })
}

function handlePasswordToggleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault()
    event.stopPropagation()
    togglePasswordVisibility()
  } else if (event.key === ' ') {
    event.preventDefault()
    event.stopPropagation()
  }
}

function handlePasswordToggleKeyup(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  if (event.key !== ' ') return
  event.preventDefault()
  event.stopPropagation()
  togglePasswordVisibility()
}

function requestedRedirect(): string | null {
  const redirect = route.query.redirect
  return typeof redirect === 'string' && redirect.startsWith('/') ? redirect : null
}

function redirectTarget(): string {
  return requestedRedirect() ?? session.landingPath
}

async function submitLogin(): Promise<void> {
  if (submitting.value) return
  clearErrors()
  const result = validate(loginSchema, form)
  if (!result.success) {
    for (const issue of result.issues) errors[issue.path] = issue.message
    return
  }
  submitting.value = true
  try {
    const outcome = await session.login(result.data!)
    if (outcome === 'authenticated') {
      await router.replace(redirectTarget())
    } else {
      const redirect = requestedRedirect()
      await router.replace({
        name: 'login',
        query: redirect === null ? { mfa: '1' } : { mfa: '1', redirect },
      })
    }
  } catch (error) {
    errors.form = errorCopy(error, 'login')
  } finally {
    submitting.value = false
  }
}

async function submitTotp(): Promise<void> {
  if (totpSubmitting.value) return
  totpError.value = ''
  const result = validate(totpSchema, { code: totpCode.value })
  if (!result.success) {
    totpError.value = result.issues[0]?.message ?? '请输入 6 位动态验证码'
    return
  }
  totpSubmitting.value = true
  try {
    await session.verifyTotp(totpCode.value)
    await router.replace(redirectTarget())
  } catch (error) {
    totpError.value = errorCopy(error)
  } finally {
    totpSubmitting.value = false
  }
}

function backToPassword(): void {
  session.handoffMfaChallenge()
  totpCode.value = ''
  totpError.value = ''
  clearErrors()
}

onMounted(() => {
  if (route.query.expired === '1') {
    expiredVisible.value = true
  }
})
</script>

<template>
  <div class="login-screen">
    <section class="login-brand" aria-label="产品介绍">
      <div class="login-brand__top">
        <span class="login-brand__mark" aria-hidden="true">菁</span>
        <div>
          <p class="login-brand__name">菁禾包装 HR</p>
          <p class="login-brand__tenant">{{ companyLabel }}</p>
        </div>
      </div>

      <div class="login-brand__hero">
        <p class="login-brand__eyebrow">HRMS V1.0 · 人事工作台</p>
        <h1>让每一项人事决定<br />都解释得清楚。</h1>
        <p class="login-brand__lede">
          人员、组织、假勤、审批与薪酬共用同一套时间坐标与授权证据。你看到的数字有来源，做出的决定可追溯。
        </p>
        <ul class="login-brand__principles">
          <li>
            <span class="login-brand__bullet" aria-hidden="true">01</span>
            <span><strong>申请与生效分开</strong><br />审批通过不等于业务已生效</span>
          </li>
          <li>
            <span class="login-brand__bullet" aria-hidden="true">02</span>
            <span><strong>权限可解释</strong><br />角色 → 能力 → 锚点 → 字段 → 目的</span>
          </li>
          <li>
            <span class="login-brand__bullet" aria-hidden="true">03</span>
            <span><strong>操作可审计</strong><br />敏感查看与导出都会留下证据</span>
          </li>
        </ul>
      </div>

      <p class="login-brand__footer">报告问题请联系 IT 服务台</p>
    </section>

    <main class="login-panel">
      <div class="login-card">
        <template v-if="!mfaRequired">
          <div class="login-card__heading">
            <p class="login-card__eyebrow">安全登录</p>
            <h2>欢迎回来</h2>
            <p>使用公司账号和密码进入人事工作台。会话使用 HttpOnly Cookie，不在浏览器存储中保存访问令牌。</p>
          </div>

          <el-alert
            v-if="errors.form"
            :title="errors.form"
            type="error"
            show-icon
            :closable="false"
            class="login-card__alert"
          />

          <form class="login-form" novalidate @submit.prevent="submitLogin">
            <label class="field-label" for="login-username">账号</label>
            <el-input
              id="login-username"
              v-model="form.username"
              autocomplete="username"
              size="large"
              placeholder="登录账号或邮箱"
              :class="{ 'input-invalid': errors.username }"
              :aria-invalid="Boolean(errors.username)"
              aria-describedby="login-username-error"
              @keyup.enter="submitLogin"
            />
            <p v-if="errors.username" id="login-username-error" class="field-error">{{ errors.username }}</p>

            <div class="label-row">
              <label class="field-label" for="login-password">密码</label>
              <span class="field-hint">至少 8 位</span>
            </div>
            <el-input
              id="login-password"
              v-model="form.password"
              :type="passwordVisible ? 'text' : 'password'"
              autocomplete="current-password"
              size="large"
              placeholder="请输入密码"
              :class="{ 'input-invalid': errors.password }"
              :aria-invalid="Boolean(errors.password)"
              aria-describedby="login-password-error"
              @keyup.enter="submitLogin"
            >
              <template #suffix>
                <el-button
                  link
                  native-type="button"
                  :aria-label="passwordVisible ? '隐藏密码' : '显示密码'"
                  :aria-pressed="passwordVisible"
                  class="login-password__toggle"
                  @mousedown.prevent
                  @click="togglePasswordVisibility"
                  @keydown="handlePasswordToggleKeydown"
                  @keyup="handlePasswordToggleKeyup"
                >
                  <el-icon aria-hidden="true"><View v-if="passwordVisible" /><Hide v-else /></el-icon>
                </el-button>
              </template>
            </el-input>
            <p v-if="errors.password" id="login-password-error" class="field-error">{{ errors.password }}</p>

            <el-button
              type="primary"
              size="large"
              native-type="submit"
              :loading="submitting"
              class="login-form__submit"
            >
              登录
              <el-icon class="el-icon--right" aria-hidden="true"><ArrowRight /></el-icon>
            </el-button>
          </form>

          <div class="login-card__secondary-actions">
            <span class="login-card__help">忘记密码请联系 IT 服务台</span>
          </div>
        </template>

        <template v-else>
          <div class="login-card__heading">
            <el-icon class="login-card__step-icon" aria-hidden="true"><Lock /></el-icon>
            <p class="login-card__eyebrow">第二步 · 动态口令</p>
            <h2>验证你的身份</h2>
            <p>请输入认证器中为 HRMS 生成的 6 位动态验证码。验证码每 30 秒更新一次。</p>
          </div>

          <div class="mfa-destination" role="note">
            <el-icon aria-hidden="true"><Setting /></el-icon>
            验证目标：{{ session.mfaMaskedDestination }}
          </div>

          <form class="login-form" novalidate @submit.prevent="submitTotp">
            <label class="field-label" for="login-totp">动态验证码</label>
            <el-input
              id="login-totp"
              v-model="totpCode"
              inputmode="numeric"
              maxlength="6"
              size="large"
              placeholder="000000"
              autocomplete="one-time-code"
              :aria-invalid="Boolean(totpError)"
              aria-describedby="login-totp-error"
              class="totp-input"
            />
            <p v-if="totpError" id="login-totp-error" class="field-error" role="alert">{{ totpError }}</p>
            

            <el-button
              type="primary"
              size="large"
              native-type="submit"
              :loading="totpSubmitting"
              class="login-form__submit"
            >
              验证并进入工作台
            </el-button>
            <el-button text class="login-form__back" @click="backToPassword">返回重新输入账号</el-button>
          </form>
        </template>

        <p class="login-card__legal">
          登录即表示你同意遵守公司信息安全与数据使用规范。所有受保护操作均记录
          <span class="mono">request_id</span> 与操作者身份。
        </p>
      </div>
    </main>

    <el-dialog
      v-model="expiredVisible"
      title="登录状态已失效"
      width="420px"
      :close-on-click-modal="false"
    >
      <p class="dialog-copy">
        为保护人事与薪酬数据，当前会话已结束。请重新登录后继续刚才的操作；未提交的输入不会被保存。
      </p>
      <template #footer>
        <el-button type="primary" @click="expiredVisible = false">重新登录</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.login-screen {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(400px, 440px);
  min-height: 100vh;
  background: var(--v25-layout);
}

.login-brand {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  overflow: hidden;
  min-height: 100vh;
  padding: var(--v25-space-8) var(--v25-space-8) var(--v25-space-6);
  color: var(--v25-text);
  background: var(--v25-surface);
  border-right: 1px solid var(--v25-border);
}

.login-brand__top {
  display: flex;
  align-items: center;
  gap: var(--v25-space-3);
}

.login-brand__mark {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  color: var(--v25-primary-contrast);
  font-size: 19px;
  font-weight: var(--v25-font-weight-heading);
  background: var(--v25-primary);
  border-radius: var(--v25-radius-card);
}

.login-brand__name {
  color: var(--v25-text);
  font-size: 17px;
  font-weight: var(--v25-font-weight-heading);
  letter-spacing: 0.02em;
}

.login-brand__tenant {
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
  letter-spacing: 0.04em;
}

.login-brand__hero {
  max-width: 520px;
  margin: auto 0;
  padding: var(--v25-space-8) 0;
}

.login-brand__eyebrow {
  color: var(--v25-primary);
  font-size: var(--v25-font-size-small);
  font-weight: var(--v25-font-weight-heading);
  letter-spacing: 0.1em;
}

.login-brand__hero h1 {
  margin-top: var(--v25-space-4);
  color: var(--v25-text);
  font-size: clamp(32px, 3.6vw, 46px);
  font-weight: var(--v25-font-weight-heading);
  letter-spacing: -0.03em;
  line-height: 1.22;
}

.login-brand__lede {
  max-width: 470px;
  margin-top: var(--v25-space-4);
  color: var(--v25-text-secondary);
  font-size: var(--v25-font-size-base);
  line-height: 1.8;
}

.login-brand__principles {
  display: grid;
  gap: var(--v25-space-4);
  margin: var(--v25-space-8) 0 0;
  padding: 0;
  list-style: none;
}

.login-brand__principles li {
  display: flex;
  gap: var(--v25-space-3);
  font-size: var(--v25-font-size-small);
  line-height: 1.65;
}

.login-brand__principles strong {
  color: var(--v25-text);
  font-weight: var(--v25-font-weight-heading);
}

.login-brand__principles span:last-child {
  color: var(--v25-text-secondary);
}

.login-brand__bullet {
  flex: 0 0 26px;
  width: 26px;
  height: 26px;
  color: var(--v25-primary);
  font-size: 11px;
  font-weight: var(--v25-font-weight-heading);
  letter-spacing: 0.04em;
  text-align: center;
  line-height: 24px;
  border: 1px solid var(--v25-primary-soft);
  border-radius: 50%;
}

.login-brand__footer {
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.login-panel {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--v25-space-8) var(--v25-space-6);
}

.login-card {
  width: min(400px, 100%);
  padding: var(--v25-space-8);
  background: var(--v25-surface);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-overlay);
  box-shadow: var(--v25-shadow-overlay);
}

.login-card__heading {
  margin-bottom: var(--v25-space-6);
}

.login-card__eyebrow {
  color: var(--v25-primary);
  font-size: var(--v25-font-size-small);
  font-weight: var(--v25-font-weight-heading);
  letter-spacing: 0.08em;
}

.login-card__heading h2 {
  margin-top: var(--v25-space-1);
  color: var(--v25-text);
  font-size: 26px;
  font-weight: var(--v25-font-weight-heading);
  letter-spacing: -0.02em;
}

.login-card__heading p {
  margin-top: var(--v25-space-2);
  color: var(--v25-text-secondary);
  font-size: var(--v25-font-size-small);
  line-height: 1.7;
}

.login-card__step-icon {
  display: grid;
  width: var(--v25-control-height-login);
  height: var(--v25-control-height-login);
  margin-bottom: var(--v25-space-3);
  place-items: center;
  color: var(--v25-primary);
  background: var(--v25-primary-soft);
  border-radius: 50%;
}

.login-card__alert {
  margin-bottom: var(--v25-space-4);
}

.login-form {
  display: flex;
  flex-direction: column;
}

.field-label {
  margin-bottom: var(--v25-space-1);
  color: var(--v25-text);
  font-size: var(--v25-font-size-label);
  font-weight: var(--v25-font-weight-heading);
}

.label-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-top: var(--v25-space-4);
}

.field-hint {
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.field-error {
  margin-top: var(--v25-space-1);
  color: var(--v25-danger);
  font-size: var(--v25-font-size-small);
}

.login-form__submit {
  width: 100%;
  margin-top: var(--v25-space-5);
}

.login-password__toggle {
  padding: 0;
}

.login-form__back {
  align-self: center;
  margin-top: var(--v25-space-2);
}

.login-card__secondary-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--v25-space-1);
  margin-top: var(--v25-space-3);
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.login-card__separator {
  margin: 0 var(--v25-space-1);
}

.login-card__help {
  color: var(--v25-text-muted);
}

.mfa-destination {
  display: flex;
  align-items: center;
  gap: var(--v25-space-2);
  padding: var(--v25-space-2) var(--v25-space-3);
  margin-bottom: var(--v25-space-4);
  color: var(--v25-info);
  font-size: var(--v25-font-size-small);
  background: var(--v25-info-soft);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-control);
}

.totp-input :deep(input) {
  font-family: var(--v25-font-mono);
  font-size: 20px;
  letter-spacing: 0.35em;
}

.login-card__legal {
  margin-top: var(--v25-space-6);
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
  line-height: 1.6;
}

.dialog-copy {
  color: var(--v25-text-secondary);
  font-size: var(--v25-font-size-base);
  line-height: 1.7;
}

@media (max-width: 900px) {
  .login-screen {
    grid-template-columns: minmax(0, 1fr);
  }

  .login-brand {
    min-height: auto;
    padding: var(--v25-space-6) var(--v25-space-6) var(--v25-space-4);
    border-right: 0;
    border-bottom: 1px solid var(--v25-border);
  }

  .login-brand__hero {
    padding: var(--v25-space-6) 0 var(--v25-space-4);
  }

  .login-brand__principles,
  .login-brand__footer {
    display: none;
  }

  .login-panel {
    padding: var(--v25-space-6) var(--v25-space-4) var(--v25-space-8);
  }
}

@media (max-width: 480px) {
  .login-brand__hero h1 {
    font-size: 28px;
  }

  .login-brand__lede {
    font-size: var(--v25-font-size-small);
  }

  .login-card {
    padding: var(--v25-space-6);
  }
}
</style>
