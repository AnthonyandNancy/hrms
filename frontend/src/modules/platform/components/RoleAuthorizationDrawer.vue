<script setup lang="ts">
import { computed, ref, toRaw, watch } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourceGet, resourcePut } from '@/api/resourceClient'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import RolePageTree, { type RolePageOption } from './RolePageTree.vue'
import RoleActionMatrix, { type RoleActionCapability, type RoleActionDefinition, type RoleActionGrant } from './RoleActionMatrix.vue'
import RoleScopeEditor, { type OrgUnitOption, type ScopeCapability, type ScopeUpdatePayload } from './RoleScopeEditor.vue'
import RoleFieldPolicyEditor, { type FieldPolicyCapability } from './RoleFieldPolicyEditor.vue'
import { nextIdempotencyKey, rowsFrom, rowText, type PlatformRow } from '../platformRead'
import { DISPLAY_CODES } from '@/shared/display/dictionary'

export type RoleAuthorizationDraftGrant = RoleActionGrant & { anchor_mode: string; anchor_key: string; grant_key: string }
const props = defineProps<{ roleCode: string; roleVersion: number; catalogVersion?: number; open: boolean; editable?: boolean }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; saved: []; conflict: [reason: string] }>()
const loaded = ref(false)
const loading = ref(false)
const saving = ref(false)
const loadError = ref('')
const error = ref('')
const message = ref('')
const dirtyPrompt = ref(false)
const pageRemovalPrompt = ref(false)
const pendingRemoval = ref<{ pages: string[]; capabilities: string[] } | null>(null)
const diffOpen = ref(false)
const activeTab = ref<'pages' | 'actions' | 'scopes' | 'fields'>('pages')
const pageRows = ref<RolePageOption[]>([])
const pageReadByCode = ref<Record<string, string>>({})
const pageActions = ref<Record<string, RoleActionDefinition[]>>({})
const pageCodes = ref<string[]>([])
const originalPageCodes = ref<string[]>([])
const grants = ref<RoleAuthorizationDraftGrant[]>([])
const originalGrants = ref<RoleAuthorizationDraftGrant[]>([])
const capabilityRows = ref<PlatformRow[]>([])
const serviceActionCapabilities = ref<Set<string>>(new Set())
const serviceOwnerDataAvailable = ref(false)
const units = ref<OrgUnitOption[]>([])
const catalogVersion = ref(props.catalogVersion ?? 0)
const roleVersion = ref(props.roleVersion)
const confirmedHighRiskKeys = ref<Set<string>>(new Set())
const highRiskPending = ref<{ grant: RoleAuthorizationDraftGrant; action?: RoleActionDefinition; pageCode?: string } | null>(null)
const highRiskDialogOpen = computed({ get: () => highRiskPending.value !== null, set: (open: boolean) => { if (!open) highRiskPending.value = null } })
const requestGeneration = ref(0)
const draftRevision = ref(0)
const before = ref('')

const capabilities = computed<RoleActionCapability[]>(() => capabilityRows.value.map((row) => ({ code: rowText(row, 'code', ''), anchor_types: strArray(row.anchor_types), field_profile_max: rowText(row, 'field_profile_max', DISPLAY_CODES.fieldProfile.p0Public), risk: rowText(row, 'risk', '') })))
const scopeCapabilities = computed<ScopeCapability[]>(() => capabilities.value.map((row) => ({ code: row.code, anchor_types: row.anchor_types })))
const fieldCapabilities = computed<FieldPolicyCapability[]>(() => capabilities.value.map((row) => ({ code: row.code, field_profile_max: row.field_profile_max })))
const selectedCapabilities = computed(() => [...new Set(grants.value.map((grant) => grant.capability))])
const currentPageActions = computed<RoleActionDefinition[]>(() => pageActions.value[pageForActions.value] ?? [])
const pageForActions = ref('')
const selectedReadMissing = computed(() => pageCodes.value.flatMap((code) => {
  const required = pageReadByCode.value[code]
  if (!required || required === 'public' || grants.value.some((grant) => grant.capability === required)) return []
  return [`${code}（${required}）`]
}))
const changed = computed(() => JSON.stringify({ pages: sorted(pageCodes.value), grants: canonicalRows() }) !== before.value)
const addedHighRisk = computed(() => grants.value.filter((grant) => !originalGrants.value.some((prior) => prior.grant_key === grant.grant_key) && isHighRisk(grant.capability)))
const unconfirmedHighRisk = computed(() => addedHighRisk.value.filter((grant) => !confirmedHighRiskKeys.value.has(riskFingerprint(grant))))
const pageCountDiff = computed(() => pageCodes.value.length - originalPageCodes.value.length)
const grantCountDiff = computed(() => grants.value.length - originalGrants.value.length)
const affectedUsers = ref(0)

function strArray(value: unknown): string[] { return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [] }
function sorted(rows: string[]): string[] { return [...new Set(rows)].sort((a, b) => a.localeCompare(b)) }
function grantKey(grant: { capability: string; anchor_mode?: string; anchor_key?: string; anchor_type: string; anchor_id?: number | null }): string {
  return `${grant.capability}|${grant.anchor_mode ?? 'FIXED'}|${grant.anchor_id ?? grant.anchor_key ?? '0'}|${grant.anchor_type}`
}
function riskFingerprint(grant: Pick<RoleAuthorizationDraftGrant, 'capability' | 'anchor_mode' | 'anchor_key' | 'anchor_type' | 'anchor_id' | 'field_profile'>): string {
  return `${grant.capability}|${grant.anchor_mode ?? 'FIXED'}|${grant.anchor_type}`
}
function isHighRisk(code: string): boolean {
  const risk = rowText(capabilityRows.value.find((row) => rowText(row, 'code', '') === code) ?? {}, 'risk', '').trim().toLowerCase()
  if (['high', 'critical', 'high_risk', 'p0', 'p1'].includes(risk)) return true
  return !['low', 'medium', 'normal', 'p2', 'p3'].includes(risk)
}
function anchorsFor(code: string): string[] { return capabilities.value.find((row) => row.code === code)?.anchor_types ?? [] }
function defaultAnchor(code: string): string { return anchorsFor(code)[0] ?? 'COMPANY' }
function normaliseGrant(row: PlatformRow): RoleAuthorizationDraftGrant | null {
  const capability = rowText(row, 'capability', '')
  if (!capability) return null
  const anchorMode = rowText(row, 'anchor_mode', 'FIXED').trim().toUpperCase() === 'BINDING' ? 'BINDING' : 'FIXED'
  const anchorId = typeof row.anchor_id === 'number' && row.anchor_id > 0 ? row.anchor_id : null
  const anchorKey = anchorMode === 'BINDING'
    ? rowText(row, 'anchor_key', '')
    : anchorId === null ? rowText(row, 'anchor_key', '0') : String(anchorId)
  const raw = { capability, anchor_type: rowText(row, 'anchor_type', defaultAnchor(capability)), anchor_mode: anchorMode, anchor_key: anchorKey, anchor_id: anchorMode === 'BINDING' ? null : anchorId, field_profile: rowText(row, 'field_profile', DISPLAY_CODES.fieldProfile.p0Public) }
  return { ...raw, grant_key: grantKey(raw) }
}
function normaliseActionDefinition(value: unknown): RoleActionDefinition | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const row = value as PlatformRow
  const key = rowText(row, 'key', '').trim()
  const capability = rowText(row, 'capability', '').trim()
  if (key === '' || capability === '') return null
  return {
    key,
    capability,
    label: rowText(row, 'label', key),
    ...(rowText(row, 'api', '') !== '' ? { api: rowText(row, 'api', '') } : {}),
    ...(rowText(row, 'state', '') !== '' ? { state: rowText(row, 'state', '') } : {}),
    ...(typeof row.sort_order === 'number' ? { sort_order: row.sort_order } : {}),
  }
}
function canonicalRows(): Array<Record<string, unknown>> {
  return grants.value.map((grant) => {
    const anchorMode = grant.anchor_mode === 'BINDING' ? 'BINDING' : 'FIXED'
    if (anchorMode === 'BINDING') {
      return { capability: grant.capability, anchor_type: grant.anchor_type, anchor_mode: 'BINDING', anchor_key: grant.anchor_key.trim(), anchor_id: null, field_profile: grant.field_profile }
    }
    if (anchorsRequiringId.has(grant.anchor_type)) {
      return { capability: grant.capability, anchor_type: grant.anchor_type, anchor_mode: 'FIXED', anchor_key: grant.anchor_id ? String(grant.anchor_id) : '', anchor_id: grant.anchor_id ?? null, field_profile: grant.field_profile }
    }
    return { capability: grant.capability, anchor_type: grant.anchor_type, anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: grant.field_profile }
  })
}
function setBaseline(): void {
  originalPageCodes.value = sorted(pageCodes.value)
  originalGrants.value = structuredClone(toRaw(grants.value))
  before.value = JSON.stringify({ pages: sorted(pageCodes.value), grants: canonicalRows() })
  draftRevision.value += 1
}

async function load(): Promise<void> {
  const request = ++requestGeneration.value
  confirmedHighRiskKeys.value = new Set()
  loading.value = true; loadError.value = ''; error.value = ''; loaded.value = false
  try {
    const [detail, pageCatalog, capabilityCatalog, roleDetail] = await Promise.all([
      resourceGet<unknown>(`/v1/roles/${encodeURIComponent(props.roleCode)}/authorization`),
      resourceGet<unknown>('/v1/pages/catalog'),
      resourceGet<unknown>('/v1/capabilities'),
      resourceGet<unknown>(`/v1/roles/${encodeURIComponent(props.roleCode)}`),
    ])
    if (request !== requestGeneration.value || !props.open) return
    const pagePayload = (pageCatalog && typeof pageCatalog === 'object' ? pageCatalog : {}) as PlatformRow
    const actionPayload = (capabilityCatalog && typeof capabilityCatalog === 'object' ? capabilityCatalog : {}) as PlatformRow
    const detailPayload = (detail && typeof detail === 'object' ? detail : {}) as PlatformRow
    const rolePayload = (roleDetail && typeof roleDetail === 'object' ? roleDetail : {}) as PlatformRow
    pageRows.value = rowsFrom(pageCatalog, 'pages').map((row) => ({
      page_code: rowText(row, 'page_code', ''), path: rowText(row, 'path', ''), menu_group: rowText(row, 'menu_group', '其他页面'),
      menu_label: rowText(row, 'menu_label', rowText(row, 'page_code', '')), order: Number(row.order ?? 999),
      required_capability: rowText(row, 'required_capability', rowText(row, 'required_read_code', '')),
      required_read_code: rowText(row, 'required_read_code', rowText(row, 'required_capability', '')),
      detail_of: typeof row.detail_of === 'string' ? row.detail_of : null,
    }))
    pageReadByCode.value = Object.fromEntries(pageRows.value.map((page) => [page.page_code, page.required_capability ?? page.required_read_code ?? '']))
    try {
      const registered = await resourceGet<unknown>('/v1/system/registered-resources')
      if (request !== requestGeneration.value || !props.open) return
      const registeredPayload = (registered && typeof registered === 'object' ? registered : {}) as PlatformRow
      const serviceRows = registeredPayload.service_actions
      if (Array.isArray(serviceRows)) {
        serviceActionCapabilities.value = new Set(serviceRows
          .map((row) => (row && typeof row === 'object' ? rowText(row as PlatformRow, 'capability_code', '') : ''))
          .filter((code) => code !== ''))
        serviceOwnerDataAvailable.value = true
      } else {
        serviceActionCapabilities.value = new Set()
        serviceOwnerDataAvailable.value = false
      }
    } catch {
      serviceActionCapabilities.value = new Set()
      serviceOwnerDataAvailable.value = false
    }
    const actionDefinitions = pagePayload.action_definitions
    const normalisedActions: Record<string, RoleActionDefinition[]> = {}
    if (actionDefinitions !== null && typeof actionDefinitions === 'object' && !Array.isArray(actionDefinitions)) {
      for (const [pageCode, rows] of Object.entries(actionDefinitions)) {
        normalisedActions[pageCode] = Array.isArray(rows)
          ? rows.map(normaliseActionDefinition).filter((row): row is RoleActionDefinition => row !== null)
          : []
      }
    }
    pageActions.value = normalisedActions
    const capabilityList = rowsFrom(capabilityCatalog, 'capabilities')
    const published = new Map(capabilityList.map((row) => [rowText(row, 'code', ''), row]))
    capabilityRows.value = [...published.values()]
    const version = Number(pagePayload.catalog_version ?? actionPayload.catalog_version ?? 0)
    catalogVersion.value = Number.isSafeInteger(version) && version >= 0 ? version : 0
    roleVersion.value = Number(detailPayload.version ?? props.roleVersion)
    const sourceGrants = rowsFrom(detail, 'grants').map(normaliseGrant).filter((row): row is RoleAuthorizationDraftGrant => row !== null)
    grants.value = sourceGrants
    pageCodes.value = sorted(strArray(detailPayload.page_codes))
    pageForActions.value = pageCodes.value[0] ?? ''
    affectedUsers.value = Number((rolePayload.counts as PlatformRow | undefined)?.members ?? rolePayload.member_count ?? 0)
    try {
      const org = await resourceGet<unknown>('/v1/org-units/tree')
      if (request === requestGeneration.value && props.open) units.value = rowsFrom(org).map((row) => ({ id: Number(row.id), parent_id: typeof row.parent_id === 'number' ? row.parent_id : null, code: rowText(row, 'code', ''), name: rowText(row, 'name', ''), type: rowText(row, 'type', '') }))
    } catch { units.value = [] }
    if (request !== requestGeneration.value || !props.open) return
    setBaseline(); loaded.value = true
  } catch (reason) {
    if (request === requestGeneration.value) loadError.value = errorCopy(reason)
  } finally {
    if (request === requestGeneration.value) loading.value = false
  }
}

function capabilityOwners(): Map<string, Set<string>> {
  const owners = new Map<string, Set<string>>()
  const add = (capability: string, pageCode: string): void => {
    if (capability === '' || pageCode === '') return
    const pages = owners.get(capability) ?? new Set<string>()
    pages.add(pageCode)
    owners.set(capability, pages)
  }
  for (const page of pageRows.value) {
    add(page.required_capability ?? page.required_read_code ?? '', page.page_code)
    for (const action of pageActions.value[page.page_code] ?? []) add(action.capability, page.page_code)
  }
  return owners
}
function onPages(codes: string[]) {
  if (props.editable === false) return
  const next = sorted(codes)
  const removed = pageCodes.value.filter((code) => !next.includes(code))
  const owners = capabilityOwners()
  const actionCatalogComplete = pageRows.value.every((page) => Object.prototype.hasOwnProperty.call(pageActions.value, page.page_code))
  const affected = [...new Set(grants.value
    .filter((grant) => {
      const capabilityPages = owners.get(grant.capability)
      if (capabilityPages === undefined || capabilityPages.size === 0) return false
      const ownedByRemoved = [...capabilityPages].some((pageCode) => removed.includes(pageCode))
      const ownedByRemaining = [...capabilityPages].some((pageCode) => next.includes(pageCode))
      const serviceOwnerDataProvesExclusive = serviceOwnerDataAvailable.value && !serviceActionCapabilities.value.has(grant.capability)
      return actionCatalogComplete && serviceOwnerDataProvesExclusive && ownedByRemoved && !ownedByRemaining
    })
    .map((grant) => grant.capability))]
  if (removed.length > 0 && affected.length > 0) {
    pendingRemoval.value = { pages: next, capabilities: affected }
    pageRemovalPrompt.value = true
    return
  }
  applyPages(next)
}
function applyPages(next: string[]) {
  pageCodes.value = next
  draftRevision.value += 1
  if (!pageCodes.value.includes(pageForActions.value)) pageForActions.value = pageCodes.value[0] ?? ''
}
function confirmPageRemoval() {
  if (!pendingRemoval.value) return
  const removal = pendingRemoval.value
  grants.value = grants.value.filter((grant) => !removal.capabilities.includes(grant.capability))
  applyPages(removal.pages)
  pageRemovalPrompt.value = false
  pendingRemoval.value = null
}
const anchorsRequiringId = new Set(['ORG_UNIT', 'ORG_SUBTREE', 'CASE', 'PAYROLL_RUN'])
function draftGrant(capability: string, anchorType: string): RoleAuthorizationDraftGrant {
  const grant = { capability, anchor_type: anchorType, anchor_mode: 'FIXED', anchor_key: anchorsRequiringId.has(anchorType) ? '' : '0', anchor_id: null, field_profile: DISPLAY_CODES.fieldProfile.p0Public }
  return { ...grant, grant_key: grantKey(grant) }
}
function confirmRisk(grant: RoleAuthorizationDraftGrant): boolean {
  if (!isHighRisk(grant.capability) || confirmedHighRiskKeys.value.has(riskFingerprint(grant))) return true
  highRiskPending.value = { grant }
  return false
}
function actionToggle(action: RoleActionDefinition, checked: boolean, pageCode: string) {
  if (props.editable === false) return
  if (checked) {
    if (!grants.value.some((grant) => grant.capability === action.capability)) {
      const candidate = draftGrant(action.capability, defaultAnchor(action.capability))
      if (isHighRisk(candidate.capability) && !confirmedHighRiskKeys.value.has(riskFingerprint(candidate))) {
        highRiskPending.value = { grant: candidate, action, pageCode }
        return
      }
      if (!pageCodes.value.includes(pageCode)) onPages([...pageCodes.value, pageCode])
      grants.value = [...grants.value, candidate]
    } else if (!pageCodes.value.includes(pageCode)) onPages([...pageCodes.value, pageCode])
    draftRevision.value += 1
    return
  }
  grants.value = grants.value.filter((grant) => grant.capability !== action.capability)
  for (const key of confirmedHighRiskKeys.value) if (key.startsWith(`${action.capability}|`)) confirmedHighRiskKeys.value.delete(key)
  draftRevision.value += 1
}
function addAnchor(capability: string): void {
  const available = anchorsFor(capability).find((anchor) => !grants.value.some((grant) => grant.capability === capability && grant.anchor_type === anchor))
  if (!available) return
  const grant = draftGrant(capability, available)
  if (!confirmRisk(grant)) return
  grants.value = [...grants.value, grant]
  draftRevision.value += 1
}
function acceptHighRisk(): void {
  const pending = highRiskPending.value
  if (!pending) return
  confirmedHighRiskKeys.value.add(riskFingerprint(pending.grant))
  highRiskPending.value = null
  if (pending.action) {
    actionToggle(pending.action, true, pending.pageCode ?? pageForActions.value)
    return
  }
  if (!grants.value.some((grant) => grant.grant_key === pending.grant.grant_key)) {
    grants.value = [...grants.value, pending.grant]
    draftRevision.value += 1
  }
}
type GrantUpdatePayload = Partial<ScopeUpdatePayload> & { capability: string; anchor_type: string }
function updateGrant(payload: GrantUpdatePayload) {
  if (props.editable === false) return
  grants.value = grants.value.map((grant) => {
    if (payload.grant_key ? grant.grant_key !== payload.grant_key : grant.capability !== payload.capability || (payload.anchor_type !== grant.anchor_type && grants.value.filter((entry) => entry.capability === payload.capability).length > 1)) return grant
    const anchorType = payload.anchor_type
    const anchorChanged = anchorType !== grant.anchor_type
    const requestedMode = payload.anchor_mode === 'BINDING'
      ? 'BINDING'
      : payload.anchor_mode === 'FIXED' ? 'FIXED' : anchorChanged ? 'FIXED' : grant.anchor_mode === 'BINDING' ? 'BINDING' : 'FIXED'
    let anchorId: number | null = null
    let anchorKey = '0'
    if (requestedMode === 'BINDING' && anchorsRequiringId.has(anchorType)) {
      anchorKey = payload.anchor_key !== undefined
        ? payload.anchor_key
        : (grant.anchor_mode === 'BINDING' && !anchorChanged ? grant.anchor_key : '')
    } else if (anchorsRequiringId.has(anchorType)) {
      anchorId = payload.anchor_id === undefined
        ? (anchorChanged ? null : grant.anchor_id ?? null)
        : payload.anchor_id
      anchorKey = anchorId === null ? '' : String(anchorId)
    }
    const next = { ...grant, anchor_type: anchorType, anchor_mode: requestedMode === 'BINDING' && anchorsRequiringId.has(anchorType) ? 'BINDING' : 'FIXED', anchor_key: anchorKey, anchor_id: anchorId }
    return { ...next, grant_key: grant.grant_key }
  })
  draftRevision.value += 1
}
function updateProfile(payload: { grant_key?: string; capability: string; field_profile: string }) {
  if (props.editable === false) return
  const matching = grants.value.filter((grant) => grant.capability === payload.capability)
  grants.value = grants.value.map((grant) => payload.grant_key ? (grant.grant_key === payload.grant_key ? { ...grant, field_profile: payload.field_profile } : grant) : (matching.length === 1 && grant.capability === payload.capability ? { ...grant, field_profile: payload.field_profile } : grant))
  draftRevision.value += 1
}
function askClose(): void { if (changed.value) dirtyPrompt.value = true; else emit('update:open', false) }
function closeAnyway(): void { dirtyPrompt.value = false; emit('update:open', false) }
function requestSave(): void {
  error.value = ''
  if (!changed.value) { message.value = '没有需要保存的授权差异。'; return }
  if (selectedReadMissing.value.length) { error.value = `请先授予页面的查看能力：${selectedReadMissing.value.join('、')}`; return }
  if (grants.value.some((grant) => grant.anchor_mode === 'BINDING' && !anchorsRequiringId.has(grant.anchor_type))) { error.value = 'BINDING 模式只适用于支持参数绑定的锚点。'; return }
  if (grants.value.some((grant) => grant.anchor_mode === 'BINDING' && grant.anchor_id !== null)) { error.value = 'BINDING 模式不能携带具体锚点 ID。'; return }
  if (grants.value.some((grant) => grant.anchor_mode === 'BINDING' && (grant.anchor_key.trim() === '' || grant.anchor_key.trim() === '0'))) { error.value = 'BINDING 参数键不能为空。'; return }
  if (grants.value.some((grant) => grant.anchor_mode !== 'BINDING' && anchorsRequiringId.has(grant.anchor_type) && (!grant.anchor_id || grant.anchor_id < 1))) { error.value = '请为所有固定范围锚点选择有效组织单元或对象。'; return }
  if (grants.value.some((grant) => grant.anchor_mode !== 'BINDING' && !anchorsRequiringId.has(grant.anchor_type) && grant.anchor_id !== null)) { error.value = '无具体对象的锚点不能携带锚点 ID。'; return }
  if (unconfirmedHighRisk.value.length) { error.value = '高风险动作尚未显式确认。'; return }
  diffOpen.value = true
}
async function confirmSave(): Promise<void> {
  if (saving.value || !loaded.value || !props.open || props.roleCode === '' || props.editable === false) return
  const submittedRevision = draftRevision.value
  saving.value = true; error.value = ''; message.value = ''
  try {
    await resourcePut<unknown>(`/v1/roles/${encodeURIComponent(props.roleCode)}/authorization`, {
      expected_version: roleVersion.value, catalog_version: catalogVersion.value, pages: sorted(pageCodes.value), capabilities: canonicalRows(),
    }, { idempotencyKey: nextIdempotencyKey(`role-authorization-${props.roleCode}`) })
    if (submittedRevision !== draftRevision.value) return
    diffOpen.value = false; message.value = '角色授权已原子保存。'; emit('saved'); await load()
  } catch (reason) {
    if (reason instanceof ApiError && reason.code === 'CONFLICT') {
      diffOpen.value = false
      error.value = '目录或授权版本冲突。当前输入已保留，请复核冲突后重新加载再提交。'
      emit('conflict', error.value)
    } else error.value = errorCopy(reason)
  } finally { saving.value = false }
}
function selectTab(tab: 'pages' | 'actions' | 'scopes' | 'fields') { activeTab.value = tab }
watch(() => [props.open, props.roleCode] as const, ([open]) => { if (open) { message.value = ''; dirtyPrompt.value = false; void load() } else { requestGeneration.value += 1; loaded.value = false } }, { immediate: true })
</script>

<template>
  <FormDrawer :model-value="props.open" title="角色授权" size="xl" :dirty="changed" :confirm-loading="saving" :submit-error="error" @update:model-value="emit('update:open', $event)" @close-request="askClose">
    <template #default>
      <section class="role-auth-drawer__body" data-testid="role-authorization-drawer">
        <p v-if="loading" role="status">正在读取角色与权限目录…</p>
        <el-alert v-if="loadError" type="error" :closable="false" :title="loadError" />
        <template v-if="loaded">
          <header class="role-auth-drawer__summary">
            <div><h2>{{ props.roleCode }}</h2><p class="muted">角色版本 {{ roleVersion }} · 目录版本 {{ catalogVersion }} · 影响 {{ affectedUsers }} 个用户</p></div>
            <span class="plain-chip">Step 9 原子保存</span>
          </header>
          <nav class="platform-tabs" role="tablist">
            <el-button v-for="tab in [{ key: 'pages', label: '页面' }, { key: 'actions', label: '动作' }, { key: 'scopes', label: '范围' }, { key: 'fields', label: '字段' }]" :key="tab.key" :data-testid="`role-tab-${tab.key}`" role="tab" :aria-selected="activeTab === tab.key" @click="selectTab(tab.key as 'pages' | 'actions' | 'scopes' | 'fields')">{{ tab.label }}</el-button>
          </nav>
          <section v-if="activeTab === 'pages'" class="role-auth-drawer__panel"><RolePageTree :pages="pageRows" :model-value="pageCodes" :disabled="props.editable === false" @update:model-value="onPages" /></section>
          <section v-else-if="activeTab === 'actions'" class="role-auth-drawer__panel">
            <el-select v-model="pageForActions" aria-label="当前动作页面"><el-option v-for="page in pageRows" :key="page.page_code" :value="page.page_code" :label="page.menu_label" /></el-select>
            <p v-if="currentPageActions.some((action) => isHighRisk(action.capability))" class="inline-warning">高风险或未知风险动作默认不随全选授予；单项勾选时需再次确认。</p>
            <RoleActionMatrix :key="pageForActions" :page-code="pageForActions" :actions="currentPageActions" :selected-capabilities="selectedCapabilities" :grants="grants" :capabilities="capabilities" :disabled="props.editable === false" @toggle="actionToggle" />
            <p v-if="unconfirmedHighRisk.length" class="inline-warning">已请求新增 {{ unconfirmedHighRisk.map((grant) => grant.capability).join('、') }}，请确认高风险授权。</p>
          </section>
          <section v-else-if="activeTab === 'scopes'" class="role-auth-drawer__panel">
            <RoleScopeEditor :grants="grants" :capabilities="scopeCapabilities" :org-units="units" :disabled="props.editable === false" @update-anchor="updateGrant" @add-anchor="addAnchor" />
          </section>
          <section v-else class="role-auth-drawer__panel">
            <RoleFieldPolicyEditor :grants="grants" :capabilities="fieldCapabilities" :row-key="(grant) => grant.grant_key ?? grant.capability" :disabled="props.editable === false" @update-field-profile="updateProfile" />
          </section>
          <el-alert v-if="selectedReadMissing.length" type="warning" :closable="false" title="页面所需查看能力未授予，授权保存将被阻止。"><p>{{ selectedReadMissing.join('、') }}</p></el-alert>
          <p v-if="message" role="status" class="inline-success">{{ message }}</p>
        </template>
        <el-dialog v-model="dirtyPrompt" title="放弃未保存的授权？" width="min(420px, calc(100vw - 32px))" append-to-body><p>当前角色授权有未保存变更。</p><template #footer><el-button @click="dirtyPrompt = false">继续编辑</el-button><el-button type="danger" @click="closeAnyway">放弃并关闭</el-button></template></el-dialog>
        <el-dialog v-model="pageRemovalPrompt" title="移除页面及依赖动作？" width="min(460px, calc(100vw - 32px))" append-to-body><p data-testid="page-action-removal-prompt">移除页面会清除不再属于已授权页面的动作：{{ pendingRemoval?.capabilities.join('、') }}。</p><template #footer><el-button @click="pageRemovalPrompt = false; pendingRemoval = null">保留页面</el-button><el-button type="danger" data-testid="confirm-clear-page-actions" @click="confirmPageRemoval">移除页面并清除动作</el-button></template></el-dialog>
        <el-dialog v-model="highRiskDialogOpen" title="确认高风险动作" width="min(440px, calc(100vw - 32px))" append-to-body><p>此能力为高风险动作，只有在当前职责确有需要时才继续授予。</p><template #footer><el-button @click="highRiskDialogOpen = false">取消</el-button><el-button type="danger" data-testid="confirm-high-risk-action" @click="acceptHighRisk">确认添加</el-button></template></el-dialog>
        <el-dialog v-model="diffOpen" title="确认保存授权差异" width="min(560px, calc(100vw - 32px))" append-to-body data-testid="role-authorization-save-preview"><p>页面变更 {{ pageCountDiff }} 个；动作/范围记录变更 {{ grantCountDiff }} 行；将影响 {{ affectedUsers }} 个当前及未来成员。</p><p v-if="selectedReadMissing.length" class="inline-error">缺少页面查看能力：{{ selectedReadMissing.join('、') }}</p><template #footer><el-button :disabled="saving" @click="diffOpen = false">继续编辑</el-button><el-button type="primary" data-testid="confirm-save-role" :loading="saving" :disabled="saving || selectedReadMissing.length > 0" @click="confirmSave">确认原子保存</el-button></template></el-dialog>
      </section>
    </template>
    <template #footer><div class="form-drawer__footer"><el-button :disabled="saving" @click="askClose">关闭</el-button><el-button v-if="props.editable !== false" type="primary" data-testid="save-role" :loading="saving" :disabled="!loaded || saving" @click="requestSave">保存授权</el-button></div></template>
  </FormDrawer>
</template>

<style scoped>
.role-auth-drawer__body { display: grid; gap: 16px; min-width: 0; }
.role-auth-drawer__summary { display: flex; justify-content: space-between; align-items: center; gap: 16px; border-bottom: 1px solid var(--v25-border); padding-bottom: 12px; }
.role-auth-drawer__summary h2, .role-auth-drawer__summary p { margin: 0; }
.role-auth-drawer__panel { min-width: 0; }
</style>
