<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import { ApiError, errorCopy } from '@/api/errors'
import { resourceGet, resourcePut } from '@/api/resourceClient'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import RolePageTree, { type RoleDirectoryOption, type RolePageOption } from './RolePageTree.vue'
import RoleUiPermissionTree, { type RoleUiSelection } from './RoleUiPermissionTree.vue'
import type { RoleTreeUiNode } from '../roleTreeSelection'
import { UI_BUSINESS_PERMISSIONS } from '@/authorization/uiBusinessPermissionCatalog'
import type { RoleActionCapability, RoleActionDefinition, RoleActionGrant } from './RoleActionMatrix.vue'
import RoleScopeEditor, { type OrgUnitOption, type ScopeCapability, type ScopeUpdatePayload } from './RoleScopeEditor.vue'
import RoleFieldPolicyEditor, { type FieldPolicyCapability } from './RoleFieldPolicyEditor.vue'
import { nextIdempotencyKey, rowsFrom, rowText, type PlatformRow } from '../platformRead'
import { DISPLAY_CODES } from '@/shared/display/dictionary'

export type RoleAuthorizationDraftGrant = RoleActionGrant & { anchor_mode: string; anchor_key: string; grant_key: string }
const props = defineProps<{ roleCode: string; roleVersion: number; catalogVersion?: number; open: boolean; editable?: boolean }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; saved: []; conflict: [reason: string] }>()
const loaded = ref(false)
const authorizationSnapshotReady = ref(false)
const loading = ref(false)
const saving = ref(false)
const loadError = ref('')
const error = ref('')
const message = ref('')
const technicalOpen = ref('')
const pageRemovalPrompt = ref(false)
const pendingRemoval = ref<{ pages: string[]; capabilities: string[] } | null>(null)
const diffOpen = ref(false)
const pageRows = ref<RolePageOption[]>([])
const directories = ref<RoleDirectoryOption[]>()
const assignablePageCodes = ref<string[]>()
const pageReadByCode = ref<Record<string, string>>({})
const pageActions = ref<Record<string, RoleActionDefinition[]>>({})
const uiNodes = ref<RoleTreeUiNode[]>([])
const explicitlyGrantedPageCodes = ref<string[]>([])
const displayPageCodes = ref<string[]>([])
const uiPermissions = ref<RoleUiSelection[]>([])
const originalUiPermissions = ref<RoleUiSelection[]>([])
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
const highRiskPending = ref<{ grants: RoleAuthorizationDraftGrant[]; apply: () => void } | null>(null)
const highRiskDialogOpen = computed({ get: () => highRiskPending.value !== null, set: (open: boolean) => { if (!open) highRiskPending.value = null } })
const editingNode = ref('')
const actionRemoval = ref<{ capability: string; pages: string[]; grants: RoleAuthorizationDraftGrant[] } | null>(null)
const actionRemovalOpen = computed({ get: () => actionRemoval.value !== null, set: (open: boolean) => { if (!open) actionRemoval.value = null } })
const requestGeneration = ref(0)
const draftRevision = ref(0)
const before = ref('')

const capabilities = computed<RoleActionCapability[]>(() => capabilityRows.value.map((row) => ({ code: rowText(row, 'code', ''), anchor_types: strArray(row.anchor_types), field_profile_max: rowText(row, 'field_profile_max', DISPLAY_CODES.fieldProfile.p0Public), risk: rowText(row, 'risk', '') })))
const scopeCapabilities = computed<ScopeCapability[]>(() => capabilities.value.map((row) => ({ code: row.code, anchor_types: row.anchor_types })))
const uiDirectories = computed(() => (directories.value ?? []).map((directory) => ({ code: directory.page_code, label: directory.name_zh })))
const uiPageLabels = computed(() => Object.fromEntries(pageRows.value.map((page) => [page.page_code, page.menu_label])) as Record<string, string>)
const uiPageGroups = computed(() => Object.fromEntries(pageRows.value.map((page) => [page.page_code, page.menu_group])) as Record<string, string>)
const fieldCapabilities = computed<FieldPolicyCapability[]>(() => capabilities.value.map((row) => ({ code: row.code, field_profile_max: row.field_profile_max })))
const selectedCapabilities = computed(() => [...new Set(grants.value.map((grant) => grant.capability))])
const changed = computed(() => JSON.stringify({ pages: sorted(explicitlyGrantedPageCodes.value), ui_permissions: sortedUiPermissions(), grants: canonicalRows() }) !== before.value)
const addedHighRisk = computed(() => grants.value.filter((grant) => !originalGrants.value.some((prior) => prior.grant_key === grant.grant_key) && isHighRisk(grant.capability)))
const unconfirmedHighRisk = computed(() => addedHighRisk.value.filter((grant) => !confirmedHighRiskKeys.value.has(riskFingerprint(grant))))
const affectedUsers = ref(0)
const grantsByCapability = computed(() => {
  const grouped = new Map<string, RoleAuthorizationDraftGrant[]>()
  for (const grant of grants.value) {
    const rows = grouped.get(grant.capability) ?? []
    rows.push(grant)
    grouped.set(grant.capability, rows)
  }
  return grouped
})
const standaloneGrants = computed(() => {
  const represented = new Set<string>()
  const assignable = new Set(assignablePageCodes.value ?? pageRows.value.map((page) => page.page_code))
  for (const code of explicitlyGrantedPageCodes.value) {
    if (!assignable.has(code)) continue
    represented.add(pageReadByCode.value[code] ?? '')
    for (const action of pageActions.value[code] ?? []) represented.add(action.capability)
  }
  return grants.value.filter((grant) => !represented.has(grant.capability))
})
const changes = computed(() => {
  const previous = new Map(originalGrants.value.map((grant) => [grantKey(grant), grant]))
  const current = new Map(grants.value.map((grant) => [grantKey(grant), grant]))
  return [
    ...explicitlyGrantedPageCodes.value.filter((code) => !originalPageCodes.value.includes(code)).map((code) => `新增页面 ${code}`),
    ...originalPageCodes.value.filter((code) => !explicitlyGrantedPageCodes.value.includes(code)).map((code) => `撤销页面 ${code}`),
    ...sortedUiPermissions().filter((entry) => !originalUiPermissions.value.some((prior) => prior.permission_key === entry.permission_key && JSON.stringify(prior.operations) === JSON.stringify(entry.operations))).map((entry) => `更新业务操作 ${entry.permission_key}：${entry.operations.join('、')}`),
    ...grants.value.flatMap((grant) => {
      const prior = previous.get(grantKey(grant))
      if (!prior) return [`新增授权 ${grantDescription(grant)}`]
      return prior.field_profile === grant.field_profile ? [] : [`调整字段档位 ${grantDescription(prior)} → ${grant.field_profile}`]
    }),
    ...originalGrants.value.filter((grant) => !current.has(grantKey(grant))).map((grant) => `撤销授权 ${grantDescription(grant)}`),
  ]
})

function grantDescription(grant: RoleAuthorizationDraftGrant): string {
  return `${grant.capability} · ${grant.anchor_type} · ${grant.anchor_mode} ${grant.anchor_id ?? grant.anchor_key} · ${grant.field_profile}`
}

function strArray(value: unknown): string[] { return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [] }
function sorted(rows: string[]): string[] { return [...new Set(rows)].sort((a, b) => a.localeCompare(b)) }
function grantKey(grant: { capability: string; anchor_mode?: string; anchor_key?: string; anchor_type: string; anchor_id?: number | null }): string {
  return `${grant.capability}|${grant.anchor_mode ?? 'FIXED'}|${grant.anchor_id ?? grant.anchor_key ?? '0'}|${grant.anchor_type}`
}
function riskFingerprint(grant: Pick<RoleAuthorizationDraftGrant, 'capability' | 'anchor_mode' | 'anchor_key' | 'anchor_type' | 'anchor_id' | 'field_profile'>): string {
  return `${grant.capability}|${grant.anchor_mode}|${grant.anchor_type}`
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
  const anchorMode = rowText(row, 'anchor_mode', 'FIXED').trim().toUpperCase() === 'DYNAMIC' ? 'DYNAMIC' : 'FIXED'
  const anchorId = typeof row.anchor_id === 'number' && row.anchor_id > 0 ? row.anchor_id : null
  const anchorKey = anchorMode === 'DYNAMIC'
    ? rowText(row, 'anchor_key', '')
    : anchorId === null ? rowText(row, 'anchor_key', '0') : String(anchorId)
  const raw = { capability, anchor_type: rowText(row, 'anchor_type', defaultAnchor(capability)), anchor_mode: anchorMode, anchor_key: anchorKey, anchor_id: anchorMode === 'DYNAMIC' ? null : anchorId, field_profile: rowText(row, 'field_profile', DISPLAY_CODES.fieldProfile.p0Public) }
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
function canonicalRows(rows = grants.value): Array<Record<string, unknown>> {
  return rows.map((grant) => {
    const anchorMode = grant.anchor_mode === 'DYNAMIC' ? 'DYNAMIC' : 'FIXED'
    if (anchorMode === 'DYNAMIC') {
      return { capability: grant.capability, anchor_type: grant.anchor_type, anchor_mode: 'DYNAMIC', anchor_key: grant.anchor_key.trim(), anchor_id: null, field_profile: grant.field_profile }
    }
    if (anchorsRequiringId.has(grant.anchor_type)) {
      return { capability: grant.capability, anchor_type: grant.anchor_type, anchor_mode: 'FIXED', anchor_key: grant.anchor_id ? String(grant.anchor_id) : '', anchor_id: grant.anchor_id ?? null, field_profile: grant.field_profile }
    }
    return { capability: grant.capability, anchor_type: grant.anchor_type, anchor_mode: 'FIXED', anchor_key: '0', anchor_id: null, field_profile: grant.field_profile }
  })
}
function operationPageCodes(entries: RoleUiSelection[]): string[] {
  return sorted(entries.flatMap((entry) => UI_BUSINESS_PERMISSIONS
    .filter((definition) => definition.key === entry.permission_key && entry.operations.length > 0)
    .map((definition) => definition.pageCode)))
}
function updateDisplayPageCodes(): void {
  displayPageCodes.value = sorted([...explicitlyGrantedPageCodes.value, ...operationPageCodes(uiPermissions.value)])
}
function setExplicitPageCodes(value: string[]): void {
  explicitlyGrantedPageCodes.value = sorted(value)
  updateDisplayPageCodes()
}
function sortedUiPermissions(): RoleUiSelection[] {
  return [...uiPermissions.value]
    .map((entry) => ({ permission_key: entry.permission_key, operations: [...entry.operations].sort() }))
    .filter((entry) => entry.operations.length > 0)
    .sort((left, right) => left.permission_key.localeCompare(right.permission_key))
}
function setBaseline(): void {
  originalPageCodes.value = sorted(explicitlyGrantedPageCodes.value)
  originalUiPermissions.value = uiPermissions.value.map((entry) => ({ permission_key: entry.permission_key, operations: [...entry.operations] }))
  originalGrants.value = grants.value.map((grant) => ({ ...grant }))
  before.value = JSON.stringify({ pages: sorted(explicitlyGrantedPageCodes.value), ui_permissions: sortedUiPermissions(), grants: canonicalRows() })
  draftRevision.value += 1
}

async function load(): Promise<void> {
  const request = ++requestGeneration.value
  confirmedHighRiskKeys.value = new Set()
  loading.value = true; loadError.value = ''; error.value = ''; loaded.value = false; authorizationSnapshotReady.value = false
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
    uiNodes.value = Array.isArray(pagePayload.ui_nodes) ? pagePayload.ui_nodes.filter((row): row is RoleTreeUiNode => row !== null && typeof row === 'object' && typeof (row as PlatformRow).page_code === 'string') : []
    pageRows.value = rowsFrom(pageCatalog, 'pages').map((row) => ({
      page_code: rowText(row, 'page_code', ''), path: rowText(row, 'path', ''), menu_group: rowText(row, 'menu_group', '其他页面'),
      parent_code: typeof row.parent_code === 'string' ? row.parent_code : null,
      menu_label: rowText(row, 'menu_label', rowText(row, 'page_code', '')), order: Number(row.order ?? row.sort_order ?? 999),
      required_capability: rowText(row, 'required_capability', rowText(row, 'required_read_code', '')),
      required_read_code: rowText(row, 'required_read_code', rowText(row, 'required_capability', '')),
      detail_of: typeof row.detail_of === 'string' ? row.detail_of : null,
    }))
    directories.value = Array.isArray(pagePayload.directories) ? rowsFrom(pageCatalog, 'directories').map((row) => ({
      page_code: rowText(row, 'page_code', ''),
      parent_code: typeof row.parent_code === 'string' ? row.parent_code : null,
      name_zh: rowText(row, 'name_zh', rowText(row, 'page_code', '')),
      sort_order: Number(row.sort_order ?? 999),
    })).filter((row) => row.page_code !== '') : undefined
    assignablePageCodes.value = Array.isArray(pagePayload.assignable_page_codes) ? strArray(pagePayload.assignable_page_codes) : undefined
    pageReadByCode.value = Object.fromEntries(pageRows.value.map((page) => [page.page_code, page.required_capability ?? page.required_read_code ?? '']))
    try {
      const registered = await resourceGet<unknown>('/v1/system/registered-resources')
      if (request !== requestGeneration.value || !props.open) return
      const registeredPayload = (registered && typeof registered === 'object' ? registered : {}) as PlatformRow
      const serviceRows = registeredPayload.service_actions
      if (Array.isArray(serviceRows)) {
        serviceActionCapabilities.value = new Set(serviceRows
          .map((row) => (row && typeof row === 'object' ? rowText(row as PlatformRow, 'capability_code', '') : ''))
          .flatMap((code) => code.split(',').map((part) => part.trim()).filter(Boolean)))
        serviceOwnerDataAvailable.value = true
      } else {
        serviceActionCapabilities.value = new Set()
        serviceOwnerDataAvailable.value = false
      }
    } catch {
      if (request !== requestGeneration.value || !props.open) return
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
    const capabilityList = rowsFrom(capabilityCatalog, 'capabilities')
    const published = new Map(capabilityList.map((row) => [rowText(row, 'code', ''), row]))
    capabilityRows.value = [...published.values()]
    for (const [pageCode, actions] of Object.entries(normalisedActions)) {
      normalisedActions[pageCode] = actions.map((action) => ({
        ...action,
        risk: rowText(published.get(action.capability) ?? {}, 'risk', ''),
      }))
    }
    pageActions.value = normalisedActions
    const version = Number(pagePayload.catalog_version ?? actionPayload.catalog_version ?? 0)
    catalogVersion.value = Number.isSafeInteger(version) && version >= 0 ? version : 0
    const snapshotPages = detailPayload.page_codes
    const snapshotUi = detailPayload.ui_permissions
    const snapshotGrants = detailPayload.grants
    const validGrant = (value: unknown): value is PlatformRow => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
      const grant = value as PlatformRow
      if (typeof grant.capability !== 'string' || grant.capability.trim() === ''
        || typeof grant.anchor_type !== 'string' || !['SELF', 'MANAGED', 'ORG_UNIT', 'ORG_SUBTREE', 'CASE', 'PAYROLL_RUN', 'COMPANY'].includes(grant.anchor_type)
        || typeof grant.anchor_mode !== 'string' || !['FIXED', 'DYNAMIC'].includes(grant.anchor_mode)
        || typeof grant.anchor_key !== 'string' || grant.anchor_key.trim() === ''
        || typeof grant.field_profile !== 'string' || !Object.values(DISPLAY_CODES.fieldProfile).includes(grant.field_profile as typeof DISPLAY_CODES.fieldProfile[keyof typeof DISPLAY_CODES.fieldProfile])) return false
      if (grant.anchor_mode === 'DYNAMIC') return anchorsRequiringId.has(grant.anchor_type) && grant.anchor_id === null && grant.anchor_key !== '0'
      return anchorsRequiringId.has(grant.anchor_type)
        ? Number.isSafeInteger(grant.anchor_id) && Number(grant.anchor_id) > 0 && grant.anchor_key === String(grant.anchor_id)
        : grant.anchor_id === null && grant.anchor_key === '0'
    }
    const validCode = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
    const validUiSelection = (value: unknown): value is RoleUiSelection => {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
      const entry = value as PlatformRow
      return validCode(entry.permission_key) && Array.isArray(entry.operations) && entry.operations.length > 0 && entry.operations.every(validCode)
    }
    authorizationSnapshotReady.value = Number.isSafeInteger(detailPayload.version) && Number(detailPayload.version) >= 1
      && Array.isArray(snapshotGrants) && snapshotGrants.every(validGrant)
      && Array.isArray(snapshotPages) && snapshotPages.every(validCode)
      && Array.isArray(snapshotUi) && snapshotUi.every(validUiSelection)
      && Number.isSafeInteger(detailPayload.catalog_version) && detailPayload.catalog_version === catalogVersion.value
      && Number.isSafeInteger(pagePayload.catalog_version) && pagePayload.catalog_version === catalogVersion.value
      && Number.isSafeInteger(actionPayload.catalog_version) && actionPayload.catalog_version === catalogVersion.value
    if (!authorizationSnapshotReady.value || !Array.isArray(snapshotPages) || !Array.isArray(snapshotUi) || !Array.isArray(snapshotGrants)) {
      throw new Error('角色授权快照不完整或目录版本不一致，请重新读取后再保存。')
    }
    roleVersion.value = Number(detailPayload.version)
    const sourceGrants = (snapshotGrants as PlatformRow[]).map(normaliseGrant) as RoleAuthorizationDraftGrant[]
    grants.value = sourceGrants
    setExplicitPageCodes(snapshotPages as string[])
    uiPermissions.value = (snapshotUi as RoleUiSelection[]).map((entry) => ({ permission_key: entry.permission_key, operations: [...entry.operations] }))
    updateDisplayPageCodes()
    affectedUsers.value = Number((rolePayload.counts as PlatformRow | undefined)?.members ?? rolePayload.member_count ?? 0)
    try {
      const org = await resourceGet<unknown>('/v1/org-units/tree')
      if (request === requestGeneration.value && props.open) units.value = rowsFrom(org).map((row) => ({ id: Number(row.id), parent_id: typeof row.parent_id === 'number' ? row.parent_id : null, code: rowText(row, 'code', ''), name: rowText(row, 'name', ''), type: rowText(row, 'type', '') }))
    } catch { if (request === requestGeneration.value && props.open) units.value = [] }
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
  const operationPages = new Set(operationPageCodes(uiPermissions.value))
  const requestedExplicit = next.filter((code) => !operationPages.has(code))
  const addedExplicit = requestedExplicit.filter((code) => !explicitlyGrantedPageCodes.value.includes(code))
  const removed = displayPageCodes.value.filter((code) => !next.includes(code))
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
  applyTechnicalPages(requestedExplicit, addedExplicit, next)
}
function setUiPermissions(value: RoleUiSelection[]): void {
  if (props.editable === false) return
  uiPermissions.value = value
  updateDisplayPageCodes()
}
function setRoleTreeDraft(value: { pages: string[]; ui_permissions: RoleUiSelection[] }): void {
  if (props.editable === false) return
  uiPermissions.value = value.ui_permissions.map((entry) => ({ permission_key: entry.permission_key, operations: [...entry.operations] }))
  setExplicitPageCodes(value.pages)
  updateDisplayPageCodes()
}
function onUiPageCodes(value: string[]): void {
  if (props.editable === false) return
  const operationPages = new Set(operationPageCodes(uiPermissions.value))
  setExplicitPageCodes(value.filter((code) => !operationPages.has(code)))
}
function selectTechnicalPages(next: string[]): void {
  const operationPages = new Set(operationPageCodes(uiPermissions.value))
  const requestedExplicit = next.filter((code) => !operationPages.has(code))
  const addedExplicit = requestedExplicit.filter((code) => !explicitlyGrantedPageCodes.value.includes(code))
  applyTechnicalPages(requestedExplicit, addedExplicit, next)
}
function applyTechnicalPages(requestedExplicit: string[], addedExplicit: string[], displayNext: string[]): void {
  const readCodes = addedExplicit.map((code) => pageReadByCode.value[code] ?? '')
  addGrants(readCodes, () => {
    setExplicitPageCodes(requestedExplicit)
    displayPageCodes.value = sorted(displayNext)
  })
}
function confirmPageRemoval() {
  if (!pendingRemoval.value) return
  const removal = pendingRemoval.value
  grants.value = grants.value.filter((grant) => !removal.capabilities.includes(grant.capability))
  selectTechnicalPages(removal.pages)
  pageRemovalPrompt.value = false
  pendingRemoval.value = null
}
const anchorsRequiringId = new Set(['ORG_UNIT', 'ORG_SUBTREE', 'CASE', 'PAYROLL_RUN'])
const DYNAMIC_KEYS: Record<string, string> = { CASE: 'assigned_case', PAYROLL_RUN: 'assigned_run' }
function draftGrant(capability: string, anchorType: string): RoleAuthorizationDraftGrant {
  const grant = { capability, anchor_type: anchorType, anchor_mode: 'FIXED', anchor_key: anchorsRequiringId.has(anchorType) ? '' : '0', anchor_id: null, field_profile: DISPLAY_CODES.fieldProfile.p0Public }
  return { ...grant, grant_key: grantKey(grant) }
}
function applyWithRisk(candidates: RoleAuthorizationDraftGrant[], apply: () => void): void {
  const risky = candidates.filter((grant) => isHighRisk(grant.capability) && !confirmedHighRiskKeys.value.has(riskFingerprint(grant)))
  if (risky.length) highRiskPending.value = { grants: risky, apply }
  else apply()
}
function addGrants(codes: string[], update: () => void): void {
  const missing = sorted(codes).filter((code) => code !== '' && code !== 'public' && !grantsByCapability.value.has(code))
  const unavailable = missing.filter((code) => anchorsFor(code).length === 0)
  if (unavailable.length) {
    error.value = `权限目录缺少可选范围：${unavailable.join('、')}。请刷新目录后重试。`
    draftRevision.value += 1
    return
  }
  const candidates = missing.map((code) => draftGrant(code, defaultAnchor(code)))
  applyWithRisk(candidates, () => {
    grants.value = [...grants.value, ...candidates]
    update()
    draftRevision.value += 1
  })
}
function actionToggle(action: RoleActionDefinition, checked: boolean, pageCode: string) {
  if (props.editable === false) return
  if (checked) {
    addGrants([action.capability, pageReadByCode.value[pageCode] ?? ''], () => setExplicitPageCodes([...explicitlyGrantedPageCodes.value, pageCode]))
    return
  }
  const required = displayPageCodes.value.filter((code) => pageReadByCode.value[code] === action.capability)
  if (required.length) {
    error.value = `此权限仍是页面 ${required.join('、')} 的查看能力，请先撤销对应页面。`
    draftRevision.value += 1
    return
  }
  const pages = [...(capabilityOwners().get(action.capability) ?? [])].filter((code) => displayPageCodes.value.includes(code))
  if (pages.length > 1 || !serviceOwnerDataAvailable.value || serviceActionCapabilities.value.has(action.capability)) {
    actionRemoval.value = { capability: action.capability, pages, grants: grantsByCapability.value.get(action.capability) ?? [] }
    return
  }
  removeCapability(action.capability)
}
function removeCapability(capability: string): void {
  grants.value = grants.value.filter((grant) => grant.capability !== capability)
  for (const key of confirmedHighRiskKeys.value) if (key.startsWith(`${capability}|`)) confirmedHighRiskKeys.value.delete(key)
  actionRemoval.value = null
  draftRevision.value += 1
}
function addAnchor(capability: string): void {
  const available = anchorsFor(capability).find((anchor) => !grants.value.some((grant) => grant.capability === capability && grant.anchor_type === anchor))
  if (!available) return
  const grant = draftGrant(capability, available)
  applyWithRisk([grant], () => {
    grants.value = [...grants.value, grant]
    draftRevision.value += 1
  })
}
function acceptHighRisk(): void {
  const pending = highRiskPending.value
  if (!pending) return
  for (const grant of pending.grants) confirmedHighRiskKeys.value.add(riskFingerprint(grant))
  highRiskPending.value = null
  pending.apply()
}
type GrantUpdatePayload = Partial<ScopeUpdatePayload> & { capability: string; anchor_type: string }
function updateGrant(payload: GrantUpdatePayload) {
  if (props.editable === false) return
  grants.value = grants.value.map((grant) => {
    if (payload.grant_key ? grant.grant_key !== payload.grant_key : grant.capability !== payload.capability || (payload.anchor_type !== grant.anchor_type && grants.value.filter((entry) => entry.capability === payload.capability).length > 1)) return grant
    const anchorType = payload.anchor_type
    const anchorChanged = anchorType !== grant.anchor_type
    const requestedMode = payload.anchor_mode === 'DYNAMIC'
      ? 'DYNAMIC'
      : payload.anchor_mode === 'FIXED' ? 'FIXED' : anchorChanged ? 'FIXED' : grant.anchor_mode === 'DYNAMIC' ? 'DYNAMIC' : 'FIXED'
    let anchorId: number | null = null
    let anchorKey = '0'
    if (requestedMode === 'DYNAMIC' && anchorsRequiringId.has(anchorType)) {
      anchorKey = payload.anchor_key !== undefined
        ? payload.anchor_key
        : (grant.anchor_mode === 'DYNAMIC' && !anchorChanged ? grant.anchor_key : '')
    } else if (anchorsRequiringId.has(anchorType)) {
      anchorId = payload.anchor_id === undefined
        ? (anchorChanged ? null : grant.anchor_id ?? null)
        : payload.anchor_id
      anchorKey = anchorId === null ? '' : String(anchorId)
    }
    const next = { ...grant, anchor_type: anchorType, anchor_mode: requestedMode === 'DYNAMIC' && anchorsRequiringId.has(anchorType) ? 'DYNAMIC' : 'FIXED', anchor_key: anchorKey, anchor_id: anchorId }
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
function requestSave(): void {
  error.value = ''
  if (!changed.value) { message.value = '没有需要保存的授权差异。'; return }
  if (grants.value.some((grant) => grant.anchor_mode === 'DYNAMIC' && !(grant.anchor_type in DYNAMIC_KEYS))) { error.value = '动态范围只适用于按成员解析的审批事项或薪资批次。'; return }
  if (grants.value.some((grant) => grant.anchor_mode === 'DYNAMIC' && grant.anchor_id !== null)) { error.value = '动态范围不能携带具体锚点 ID。'; return }
  if (grants.value.some((grant) => grant.anchor_mode === 'DYNAMIC' && grant.anchor_key.trim() !== (DYNAMIC_KEYS[grant.anchor_type] ?? ''))) { error.value = '动态范围必须使用服务端支持的解析器。'; return }
  if (grants.value.some((grant) => grant.anchor_mode !== 'DYNAMIC' && anchorsRequiringId.has(grant.anchor_type) && (!grant.anchor_id || grant.anchor_id < 1))) { error.value = '请为所有固定范围锚点选择有效组织单元或对象。'; return }
  if (grants.value.some((grant) => grant.anchor_mode !== 'DYNAMIC' && !anchorsRequiringId.has(grant.anchor_type) && grant.anchor_id !== null)) { error.value = '无具体对象的锚点不能携带锚点 ID。'; return }
  applyWithRisk(unconfirmedHighRisk.value, () => { diffOpen.value = true })
}
async function confirmSave(): Promise<void> {
  if (saving.value || !loaded.value || !authorizationSnapshotReady.value || !props.open || props.roleCode === '' || props.editable === false) return
  const submittedRevision = draftRevision.value
  const request = requestGeneration.value
  saving.value = true; error.value = ''; message.value = ''
  try {
    const payload: Record<string, unknown> = {
      expected_version: roleVersion.value,
      catalog_version: catalogVersion.value,
      pages: sorted(explicitlyGrantedPageCodes.value),
      ui_permissions: sortedUiPermissions(),
    }
    if (JSON.stringify(canonicalRows()) !== JSON.stringify(canonicalRows(originalGrants.value))) payload.capabilities = canonicalRows()
    await resourcePut<unknown>(`/v1/roles/${encodeURIComponent(props.roleCode)}/authorization`, payload, { idempotencyKey: nextIdempotencyKey(`role-authorization-${props.roleCode}`) })
    if (request !== requestGeneration.value || submittedRevision !== draftRevision.value) return
    setBaseline()
    diffOpen.value = false
    message.value = '角色授权已保存。'
    emit('saved')
    await load()
  } catch (reason) {
    if (request !== requestGeneration.value) return
    if (reason instanceof ApiError && reason.code === 'CONFLICT') {
      diffOpen.value = false
      error.value = '目录或授权版本冲突。当前输入已保留，请复核冲突后重新加载再提交。'
      emit('conflict', error.value)
    } else error.value = errorCopy(reason)
  } finally { saving.value = false }
}
watch(() => [props.open, props.roleCode] as const, ([open]) => {
  editingNode.value = ''
  highRiskPending.value = null
  pageRemovalPrompt.value = false
  pendingRemoval.value = null
  actionRemoval.value = null
  diffOpen.value = false
  if (open) { message.value = ''; void load() } else { requestGeneration.value += 1; loaded.value = false }
}, { immediate: true })
</script>

<template>
  <FormDrawer :model-value="props.open" title="角色授权" size="xl" :dirty="changed" :confirm-loading="saving" :submit-error="error" @update:model-value="emit('update:open', $event)">
    <template #default>
      <section class="role-auth-drawer__body" data-testid="role-authorization-drawer">
        <p v-if="loading" role="status">正在读取角色与权限目录…</p>
        <el-alert v-if="loadError" type="error" :closable="false" :title="loadError"><el-button text @click="load">重试读取</el-button></el-alert>
        <p v-if="message" role="status" class="inline-success">{{ message }}</p>
        <template v-if="loaded">
          <header class="role-auth-drawer__summary">
            <div><h2>{{ props.roleCode }}</h2><p class="muted">角色版本 {{ roleVersion }} · 目录版本 {{ catalogVersion }} · 影响 {{ affectedUsers }} 个用户</p></div>
          </header>
          <section class="role-auth-drawer__panel" aria-label="页面业务权限">
            <h3>页面业务权限</h3>
            <p class="muted small">页面入口与页面内业务操作分别授权。目录只展示，不写为授权。</p>
            <RoleUiPermissionTree :model-value="uiPermissions" :page-codes="displayPageCodes" :directories="uiDirectories" :page-labels="uiPageLabels" :page-groups="uiPageGroups" :ui-nodes="uiNodes" :assignable-page-codes="assignablePageCodes" :explicit-page-codes="explicitlyGrantedPageCodes" :disabled="props.editable === false" @update:model-value="setUiPermissions" @update:page-codes="onUiPageCodes" @update:draft="setRoleTreeDraft" />
          </section>
          <section class="role-auth-drawer__panel" aria-label="页面范围与字段技术授权">
            <el-collapse v-model="technicalOpen">
              <p class="muted small">技术授权仅保留给管理员核对既有能力范围与字段档位；日常业务授权请使用上方页面业务权限。</p>
              <el-collapse-item title="管理员技术授权（兼容）" name="technical">
                <div v-show="technicalOpen === 'technical'">
                  <RolePageTree
                    :pages="pageRows"
                    :directories="directories"
                    :assignable-page-codes="assignablePageCodes"
                    :actions="pageActions"
                    :selected-capabilities="selectedCapabilities"
                    :model-value="displayPageCodes"
                    :disabled="props.editable === false"
                    @update:model-value="onPages"
                    @toggle-action="actionToggle"
                  >
                    <template #grant="{ nodeId, capability }">
                      <template v-if="capability">
                        <el-button
                          text
                          size="small"
                          :data-testid="`role-grant-settings-${nodeId}`"
                          :aria-expanded="editingNode === nodeId"
                          @click="editingNode = editingNode === nodeId ? '' : nodeId"
                        >
                          范围与字段
                        </el-button>
                        <div v-if="editingNode === nodeId" class="role-auth-drawer__grant-settings">
                          <RoleScopeEditor :grants="grantsByCapability.get(capability) ?? []" :capabilities="scopeCapabilities" :org-units="units" :disabled="props.editable === false" @update-anchor="updateGrant" @add-anchor="addAnchor" />
                          <RoleFieldPolicyEditor :grants="grantsByCapability.get(capability) ?? []" :capabilities="fieldCapabilities" :disabled="props.editable === false" @update-field-profile="updateProfile" />
                        </div>
                      </template>
                    </template>
                  </RolePageTree>
                  <p v-if="unconfirmedHighRisk.length" class="inline-warning">已请求新增 {{ unconfirmedHighRisk.map((grant) => grant.capability).join('、') }}，请确认高风险授权。</p>
                </div>
              </el-collapse-item>
            </el-collapse>
          </section>
          <section v-if="standaloneGrants.length" class="role-auth-drawer__panel" aria-label="服务及其他既有授权">
            <h3>服务及其他既有授权</h3>
            <RoleScopeEditor :grants="standaloneGrants" :capabilities="scopeCapabilities" :org-units="units" :disabled="props.editable === false" @update-anchor="updateGrant" @add-anchor="addAnchor" />
            <RoleFieldPolicyEditor :grants="standaloneGrants" :capabilities="fieldCapabilities" :disabled="props.editable === false" @update-field-profile="updateProfile" />
          </section>
        </template>
        <FormDialog v-model="pageRemovalPrompt" title="移除页面及依赖动作？" size="sm" append-to-body><p data-testid="page-action-removal-prompt">移除页面会清除不再属于已授权页面的动作：{{ pendingRemoval?.capabilities.join('、') }}。</p><template #footer><el-button @click="pageRemovalPrompt = false; pendingRemoval = null">保留页面</el-button><el-button type="danger" data-testid="confirm-clear-page-actions" @click="confirmPageRemoval">移除页面并清除动作</el-button></template></FormDialog>
        <FormDialog v-model="highRiskDialogOpen" title="确认高风险授权" size="md" append-to-body>
          <ul><li v-for="grant in highRiskPending?.grants" :key="grant.grant_key">{{ grantDescription(grant) }}</li></ul>
          <template #footer><el-button data-testid="cancel-high-risk-action" @click="highRiskDialogOpen = false">取消</el-button><el-button type="danger" data-testid="confirm-high-risk-action" @click="acceptHighRisk">确认继续</el-button></template>
        </FormDialog>
        <FormDialog v-model="actionRemovalOpen" title="撤销能力授权" size="md" append-to-body>
          <p>受影响页面 {{ actionRemoval?.pages.join('、') || '无' }}</p>
          <p v-if="!serviceOwnerDataAvailable">服务归属暂时不可用。</p>
          <p v-else-if="actionRemoval && serviceActionCapabilities.has(actionRemoval.capability)">此撤销也会影响服务能力。</p>
          <ul><li v-for="grant in actionRemoval?.grants" :key="grant.grant_key">{{ grantDescription(grant) }}</li></ul>
          <template #footer><el-button @click="actionRemovalOpen = false">保留授权</el-button><el-button type="danger" @click="actionRemoval && removeCapability(actionRemoval.capability)">确认撤销</el-button></template>
        </FormDialog>
        <FormDialog v-model="diffOpen" title="确认保存授权差异" size="md" append-to-body data-testid="role-authorization-save-preview">
          <p>当前角色成员 {{ affectedUsers }} 人。</p>
          <ul class="role-auth-drawer__changes"><li v-for="(change, index) in changes" :key="index">{{ change }}</li></ul>
          <template #footer><el-button :disabled="saving" @click="diffOpen = false">继续编辑</el-button><el-button type="primary" data-testid="confirm-save-role" :loading="saving" :disabled="saving" @click="confirmSave">确认原子保存</el-button></template>
        </FormDialog>
      </section>
    </template>
    <template #footer="{ cancel }"><div class="form-drawer__footer"><el-button :disabled="saving" @click="cancel">关闭</el-button><el-button v-if="props.editable !== false" type="primary" data-testid="save-role" :loading="saving" :disabled="!loaded || !authorizationSnapshotReady || saving" @click="requestSave">保存授权</el-button></div></template>
  </FormDrawer>
</template>

<style scoped>
.role-auth-drawer__body { display: grid; gap: 16px; min-width: 0; }
.role-auth-drawer__summary { display: flex; justify-content: space-between; align-items: center; gap: 16px; border-bottom: 1px solid var(--v25-border); padding-bottom: 12px; }
.role-auth-drawer__summary h2, .role-auth-drawer__summary p { margin: 0; }
.role-auth-drawer__panel { min-width: 0; }
.role-auth-drawer__grant-settings { display: grid; gap: 12px; min-width: 0; padding: 8px 0; }
.role-auth-drawer__changes { max-height: 50vh; overflow: auto; overflow-wrap: anywhere; }
</style>
