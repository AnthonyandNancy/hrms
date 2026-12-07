import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { normalisePermissionsProjection } from '@/api/contracts'
import type {
  LoginRequest,
  MenuNode,
  PermissionGrant,
  PermissionPage,
  PermissionSnapshot,
  Principal,
  UiBusinessPermissionGrant,
  SessionBootstrap,
} from '@/api/contracts'
import { ApiError } from '@/api/errors'
import { getApi } from '@/api'
import { firstNavigationPath, visibleCaseActions, visibleNavigation, visibleNavigationFromProjection } from '@/router/navigation'
import { hasUiOperation, hasUiPageAccess } from '@/authorization/uiBusinessPermission'

export type SessionStatus = 'idle' | 'bootstrapping' | 'anonymous' | 'mfa_required' | 'authenticated' | 'expired'

export const useSessionStore = defineStore('session', () => {
  const status = ref<SessionStatus>('idle')
  const principal = ref<Principal | null>(null)
  const capabilities = ref<string[]>([])
  const pages = ref<Array<{ pageCode: string; path: string }>>([])
  const catalogVersion = ref<number | null>(null)
  const authVersion = ref<number | null>(null)
  const accessiblePages = ref<PermissionPage[]>([])
  const serverMenus = ref<MenuNode[]>([])
  const canonicalMenusPresent = ref(false)
  const pageActions = ref<Record<string, string[]>>({})
  const grants = ref<PermissionGrant[]>([])
  const uiBusinessPermissions = ref<UiBusinessPermissionGrant[]>([])
  const permissionSnapshot = computed<PermissionSnapshot>(() => ({
    catalogVersion: catalogVersion.value,
    authVersion: authVersion.value,
    accessiblePages: accessiblePages.value,
    menus: serverMenus.value,
    pageActions: pageActions.value,
    uiBusinessPermissions: uiBusinessPermissions.value,
  }))
  const permissionsError = ref<string | null>(null)
  const csrfToken = ref<string | null>(null)
  const sessionExpiresAt = ref<string | null>(null)
  const mfaEnrollmentRequired = ref(false)
  const mfaChallengeId = ref<string | null>(null)
  const mfaMaskedDestination = ref('')
  const unauthorizedMessage = ref<string | null>(null)

  const isAuthenticated = computed(() => status.value === 'authenticated' && principal.value !== null)
  const navigation = computed(() => {
    if (!canonicalMenusPresent.value && accessiblePages.value.length === 0) {
      return visibleNavigation(capabilities.value, pages.value)
    }
    return visibleNavigationFromProjection(
      capabilities.value,
      accessiblePages.value,
      canonicalMenusPresent.value ? serverMenus.value : undefined,
    )
  })
  const landingPath = computed(() => firstNavigationPath(navigation.value))
  const can = (capability: string | undefined): boolean =>
    !capability || capabilities.value.includes(capability)
  const canPage = (pageCodeOrPath: string | undefined): boolean => {
    if (!pageCodeOrPath) return true
    const projectedPage = accessiblePages.value.find(
      (page) => page.page_code === pageCodeOrPath || page.path === pageCodeOrPath,
    )
    if (projectedPage !== undefined) return projectedPage.state === 'ACTIVE'
    // A canonical projection is authoritative. Only fall back to the legacy
    // camelCase guard page list when no projection has been loaded at all.
    if (accessiblePages.value.length > 0) return false
    return pages.value.some((page) => page.pageCode === pageCodeOrPath || page.path === pageCodeOrPath)
  }
  const canAction = (
    pageCode: string,
    actionKey: string | undefined,
    allowedActions?: readonly string[],
  ): boolean => {
    const normalizedPageCode = pageCode.trim()
    const normalizedActionKey = actionKey?.trim() ?? ''
    if (normalizedPageCode === '' || normalizedActionKey === '') return false
    const actionKeys = allowedActions ?? pageActions.value[normalizedPageCode] ?? []
    return actionKeys.includes(normalizedActionKey)
  }
  const uiCan = (permissionKey: string, operation: string): boolean =>
    status.value === 'authenticated' && hasUiOperation(uiBusinessPermissions.value, permissionKey, operation)
  const uiCanPage = (pageCodeOrPath: string | undefined): boolean =>
    status.value === 'authenticated' && hasUiPageAccess(accessiblePages.value, pageCodeOrPath)
  const caseActions = (actions: Parameters<typeof visibleCaseActions>[1]) =>
    visibleCaseActions(capabilities.value, actions)

  function resetPermissionSnapshot(): void {
    pages.value = []
    catalogVersion.value = null
    authVersion.value = null
    accessiblePages.value = []
    serverMenus.value = []
    canonicalMenusPresent.value = false
    pageActions.value = {}
    grants.value = []
    uiBusinessPermissions.value = []
    permissionsError.value = null
  }

  function adopt(session: SessionBootstrap): void {
    if (!session.authenticated || !session.principal) {
      clear()
      status.value = 'anonymous'
      return
    }
    principal.value = session.principal
    capabilities.value = [...session.capabilities]
    resetPermissionSnapshot()
    csrfToken.value = session.csrfToken
    sessionExpiresAt.value = session.sessionExpiresAt
    mfaEnrollmentRequired.value = session.mfaEnrollmentRequired
    mfaChallengeId.value = null
    status.value = 'authenticated'
  }

  function clear(): void {
    principal.value = null
    capabilities.value = []
    resetPermissionSnapshot()
    csrfToken.value = null
    sessionExpiresAt.value = null
    mfaEnrollmentRequired.value = false
    mfaChallengeId.value = null
    mfaMaskedDestination.value = ''
  }

  /**
   * Load the single page/action projection. A failed load must never degrade
   * to an empty menu: the caller sees the error and the shell renders an
   * explicit failure state.
   */
  async function loadPermissions(): Promise<void> {
    const result = normalisePermissionsProjection(await getApi().auth.permissions())
    catalogVersion.value = result.catalog_version
    authVersion.value = result.auth_version
    accessiblePages.value = result.accessible_pages
    serverMenus.value = result.menus
    canonicalMenusPresent.value = result.canonical_menus_present
    pageActions.value = Object.fromEntries(
      Object.entries(result.page_actions).map(([pageCode, actions]) => [pageCode, [...actions]]),
    )
    grants.value = result.grants
    uiBusinessPermissions.value = result.ui_business_permissions
    capabilities.value = [...result.action_codes]
    pages.value = result.accessible_pages.map((page) => ({ pageCode: page.page_code, path: page.path }))
    permissionsError.value = null
  }

  /**
   * Login and step-up change the effective principal, so the page projection
   * must be refreshed in the same turn. Skipping it left `pages` empty and the
   * router denied every page right after a successful login.
   */
  async function loadPermissionsOrFail(): Promise<void> {
    try {
      await loadPermissions()
    } catch (error) {
      permissionsError.value = error instanceof Error ? error.message : '无法加载页面权限'
      throw error
    }
  }

  async function bootstrap(): Promise<void> {
    if (status.value === 'bootstrapping') return
    status.value = 'bootstrapping'
    let session: SessionBootstrap
    try {
      session = await getApi().auth.bootstrap()
    } catch (error) {
      clear()
      status.value = 'anonymous'
      if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') return
      throw error
    }

    adopt(session)

    if (!session.authenticated || !session.principal) return

    try {
      await loadPermissions()
    } catch (error) {
      // Keep the authenticated principal but expose the projection failure;
      // the shell must not present an empty, apparently-authorized menu.
      permissionsError.value = error instanceof Error ? error.message : '无法加载页面权限'
      status.value = 'authenticated'
      throw error
    }
  }

  async function login(payload: LoginRequest): Promise<'authenticated' | 'mfa_required'> {
    const result = await getApi().auth.login(payload)
    if (result.status === 'MFA_REQUIRED') {
      mfaChallengeId.value = result.challengeId
      mfaMaskedDestination.value = result.maskedDestination
      status.value = 'mfa_required'
      return 'mfa_required'
    }
    adopt(result.session)
    await loadPermissionsOrFail()
    return 'authenticated'
  }

  async function verifyTotp(code: string): Promise<void> {
    if (!mfaChallengeId.value) {
      throw new ApiError('CONFLICT', '验证会话已过期，请重新登录')
    }
    const session = await getApi().auth.verifyTotp({ challengeId: mfaChallengeId.value, code })
    adopt(session)
    await loadPermissionsOrFail()
  }

  async function logout(): Promise<void> {
    try {
      await getApi().auth.logout()
    } finally {
      clear()
      status.value = 'anonymous'
    }
  }

  function expire(message = '登录状态已失效，为保护数据安全，请重新登录。'): void {
    clear()
    unauthorizedMessage.value = message
    status.value = 'expired'
  }

  function handleApiError(error: unknown): boolean {
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') {
      expire()
      return true
    }
    return false
  }

  function handoffMfaChallenge(): void {
    mfaChallengeId.value = null
    mfaMaskedDestination.value = ''
    if (status.value === 'mfa_required') status.value = 'anonymous'
  }

  return {
    status,
    principal,
    capabilities,
    pages,
    catalogVersion,
    authVersion,
    accessiblePages,
    serverMenus,
    canonicalMenusPresent,
    pageActions,
    grants,
    uiBusinessPermissions,
    permissionSnapshot,
    permissionsError,
    csrfToken,
    sessionExpiresAt,
    mfaEnrollmentRequired,
    mfaChallengeId,
    mfaMaskedDestination,
    unauthorizedMessage,
    isAuthenticated,
    navigation,
    landingPath,
    can,
    canPage,
    canAction,
    uiCan,
    uiCanPage,
    caseActions,
    loadPermissions,
    bootstrap,
    login,
    verifyTotp,
    logout,
    expire,
    handleApiError,
    handoffMfaChallenge,
  }
})
