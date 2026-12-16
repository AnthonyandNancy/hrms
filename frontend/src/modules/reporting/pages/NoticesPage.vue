<script setup lang="ts">
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import ActionGate from '@/components/ActionGate.vue'
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  acknowledgeNotice,
  archiveNotice,
  cancelNoticeSchedule,
  decideNotice,
  getNotice,
  listNotices,
  listOrgUnits,
  listRevisions,
  noticeApplicationStatusText,
  noticeEffectStatusText,
  publishApprovedNotice,
  restoreNotice,
  restoreTrashNotice,
  retractNotice,
  scheduleNotice,
  submitNotice,
  trashNotice,
  type Notice,
  type NoticeDetailTab,
  type NoticeLifecycleStatus,
  type OrgUnitOption,
  type RoleOption,
} from '../components/noticeApi'
import { ApiError, apiReasonCopy, errorCopy } from '@/api/errors'
import { formatDateTimeInTimezone, todayBusinessDate } from '@/utils/format'
import { requestIdFromError } from '@/utils/renderErrors'
import { useSessionStore } from '@/stores/session'
import { resourceGet } from '@/api/resourceClient'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import NoticeComposer from '../components/NoticeComposer.vue'
import NoticeDetailDrawer from '../components/NoticeDetailDrawer.vue'
import PageShell, { type PageShellState } from '@/shared/ui/PageShell.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'

type NoticeFilter = 'all' | 'unread' | 'acknowledged' | 'managed' | 'trash'
type NoticeSearchState = { filter: NoticeFilter; status: NoticeLifecycleStatus | ''; query: string }

const DETAIL_TABS: ReadonlyArray<NoticeDetailTab> = ['content', 'approval', 'audience', 'reads', 'templates']

const session = useSessionStore()
const route = useRoute()
const router = useRouter()
const defaultSearch = reactive<NoticeSearchState>({ filter: 'all', status: '', query: '' })
const searchDraft = reactive<NoticeSearchState>({ ...defaultSearch })
const appliedSearch = reactive<NoticeSearchState>({ ...defaultSearch })
const notices = ref<Notice[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const loading = ref(false)
const loadError = ref<unknown>(null)
const partialReason = ref('')
const selected = ref<Notice | null>(null)
const detailLoading = ref(false)
const detailError = ref('')
const detailRequestId = ref<string | null>(null)
const actionBusy = ref(false)
const actionMessage = ref('')
const actionError = ref('')
const composerOpen = ref(false)
const composerNotice = ref<Notice | null>(null)
const orgUnits = ref<OrgUnitOption[]>([])
const roleOptions = ref<RoleOption[]>([])
const rolesUnavailable = ref(false)
const activeTab = ref<NoticeDetailTab>(initialTab())
const assignedCaseId = ref<number | null>(null)
const overrideCaseId = ref<number | null>(null)
const overrideDecision = ref<{ notice: Notice; action: 'APPROVE' | 'REJECT' } | null>(null)
const overrideReason = ref('')
const overrideError = ref('')
const templatesView = ref(false)
const revisions = ref<Notice[]>([])
const revisionsLoading = ref(false)
const revisionsError = ref('')
const trashReason = ref('')
const trashDialogNotice = ref<Notice | null>(null)
const archiveDialogNotice = ref<Notice | null>(null)
const scheduleCancelNotice = ref<Notice | null>(null)
const scheduleCancelReason = ref('')
const scheduleCancelError = ref('')
const dialogSaving = ref(false)
let selectionGeneration = 0
let detailTargetId: number | null = null
let assignedCaseRequest = 0
let revisionsRequest = 0

const canRead = computed(() => session.can('engagement.notice.read'))
const canManage = computed(() => session.can('engagement.notice.manage'))
const canPublish = computed(() => session.can('engagement.notice.publish'))
const canExport = computed(() => session.can('engagement.notice.export'))
const errorMessage = computed(() => (loadError.value === null ? '' : errorCopy(loadError.value)))
const errorRequestId = computed(() => (loadError.value === null ? null : requestIdFromError(loadError.value)))
const filters = computed(() => [
  { key: 'all' as const, label: '全部公告' },
  { key: 'unread' as const, label: '待我确认' },
  { key: 'acknowledged' as const, label: '我已确认' },
  ...(canManage.value ? [
    { key: 'managed' as const, label: '管理视图' },
    { key: 'trash' as const, label: '回收站' },
  ] : []),
])
const lifecycleStatusOptions: ReadonlyArray<{ key: NoticeLifecycleStatus; label: string }> = [
  { key: 'DRAFT', label: '草稿' },
  { key: 'PENDING_APPROVAL', label: '审批中' },
  { key: 'APPROVED', label: '已批准' },
  { key: 'REJECTED', label: '已驳回' },
  { key: 'PUBLISHED', label: '已发布' },
  { key: 'RETRACTED', label: '已撤回' },
  { key: 'ARCHIVED', label: '已归档' },
]
const pageState = computed<PageShellState>(() => {
  if (!canRead.value) return 'forbidden'
  if (loadError.value !== null) return 'error'
  if (loading.value) return 'loading'
  if (partialReason.value !== '') return 'partial'
  return 'ready'
})
const tableRows = computed<Array<Record<string, unknown>>>(() =>
  notices.value.map((notice) => ({ ...notice })),
)
const emptyTitle = computed(() => {
  if (appliedSearch.query !== '' || appliedSearch.status !== '') return '没有符合筛选条件的公告'
  if (appliedSearch.filter === 'unread') return '没有待确认的公告'
  if (appliedSearch.filter === 'trash') return '回收站为空'
  if (appliedSearch.filter === 'managed') return '没有可管理的公告'
  return '暂无公告'
})
const columns: DataTableColumn[] = [
  { key: 'applicationStatus', label: '申请状态', width: 120 },
  { key: 'effectStatus', label: '生效状态', width: 120 },
  { key: 'title', label: '标题', minWidth: 240 },
  { key: 'revision', label: '逻辑公告 / 版本', width: 150 },
  { key: 'audience', label: '受众', minWidth: 140 },
  { key: 'author', label: '作者', width: 130 },
  { key: 'scheduled', label: '计划发布时间', width: 160 },
  { key: 'published', label: '实际发布时间', width: 160 },
  { key: 'acknowledgement', label: '确认进度', minWidth: 130 },
  { key: 'actions', label: '操作', width: 330, fixed: 'right' },
]
const archiveDialogOpen = computed({
  get: () => archiveDialogNotice.value !== null,
  set: (open: boolean) => {
    if (!open) archiveDialogNotice.value = null
  },
})
const trashDialogOpen = computed({
  get: () => trashDialogNotice.value !== null,
  set: (open: boolean) => {
    if (!open) {
      trashDialogNotice.value = null
      trashReason.value = ''
    }
  },
})
const scheduleCancelDialogOpen = computed({
  get: () => scheduleCancelNotice.value !== null,
  set: (open: boolean) => {
    if (!open) {
      scheduleCancelNotice.value = null
      scheduleCancelReason.value = ''
      scheduleCancelError.value = ''
    }
  },
})
const overrideDialogOpen = computed({
  get: () => overrideDecision.value !== null,
  set: (open: boolean) => {
    if (!open) {
      overrideDecision.value = null
      overrideReason.value = ''
      overrideError.value = ''
    }
  },
})

function initialTab(): NoticeDetailTab {
  const query = route?.query ?? {}
  const tab = Array.isArray(query.tab) ? query.tab[0] : query.tab
  return DETAIL_TABS.includes(tab as NoticeDetailTab) ? (tab as NoticeDetailTab) : 'content'
}

function queryNoticeId(): number | null {
  const raw = Array.isArray(route?.query.notice) ? route.query.notice[0] : route?.query.notice
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function syncQuery(patch: Record<string, string | undefined>): void {
  const query: Record<string, string> = {}
  for (const [key, value] of Object.entries({ ...(route?.query ?? {}), ...patch })) {
    if (typeof value === 'string' && value !== '') query[key] = value
  }
  if (patch.tab === undefined) delete query.tab
  void router?.replace({ query })
}

async function loadRoleCatalog(): Promise<void> {
  if (!canManage.value) return
  if (!session.can('iam.role.read')) {
    roleOptions.value = []
    rolesUnavailable.value = true
    return
  }
  try {
    const payload = await resourceGet<unknown>('/v1/roles')
    const record = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : {}
    const rows = Array.isArray(record.roles) ? record.roles : []
    roleOptions.value = rows
      .filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object' && !Array.isArray(row))
      .map((row) => ({
        code: typeof row.code === 'string' ? row.code : '',
        name: typeof row.name === 'string' ? row.name : '',
      }))
      .filter((role) => role.code !== '' && role.name !== '')
    rolesUnavailable.value = false
  } catch {
    roleOptions.value = []
    rolesUnavailable.value = true
  }
}

function invalidateSelection(): number {
  selectionGeneration += 1
  detailTargetId = null
  assignedCaseRequest += 1
  revisionsRequest += 1
  detailLoading.value = false
  detailError.value = ''
  detailRequestId.value = null
  assignedCaseId.value = null
  overrideCaseId.value = null
  revisions.value = []
  revisionsLoading.value = false
  revisionsError.value = ''
  return selectionGeneration
}

async function loadAssignedCase(caseId: number | null, generation = selectionGeneration): Promise<void> {
  const request = ++assignedCaseRequest
  assignedCaseId.value = null
  overrideCaseId.value = null
  if (caseId === null) return
  try {
    const raw = await resourceGet<unknown>(`/v1/cases/${caseId}`)
    if (generation !== selectionGeneration || request !== assignedCaseRequest || selected.value?.approvalCaseId !== caseId) return
    const row = raw !== null && typeof raw === 'object' && !Array.isArray(raw)
      ? raw as Record<string, unknown>
      : {}
    const context = row.decision_context !== null && typeof row.decision_context === 'object' && !Array.isArray(row.decision_context)
      ? row.decision_context as Record<string, unknown>
      : {}
    const awaiting = row.is_awaiting_me === true || context.is_awaiting_me === true
    const override = context.can_admin_override === true
    assignedCaseId.value = context.can_decide !== false && (awaiting || override) ? caseId : null
    overrideCaseId.value = !awaiting && override && context.requires_reason === true ? caseId : null
  } catch {
    if (generation === selectionGeneration && request === assignedCaseRequest) {
      assignedCaseId.value = null
      overrideCaseId.value = null
    }
  }
}

async function loadRevisions(id: number, generation = selectionGeneration): Promise<void> {
  if (generation !== selectionGeneration || selected.value?.id !== id || selected.value.allowed?.history !== true) return
  const request = ++revisionsRequest
  const isCurrent = () => generation === selectionGeneration && request === revisionsRequest
    && selected.value?.id === id && selected.value.allowed?.history === true
  revisionsLoading.value = true
  revisionsError.value = ''
  try {
    const items = await listRevisions(id)
    if (isCurrent()) revisions.value = items
  } catch (reason) {
    if (isCurrent()) {
      revisions.value = []
      revisionsError.value = errorCopy(reason)
    }
  } finally {
    if (isCurrent()) revisionsLoading.value = false
  }
}

async function loadDetail(id: number): Promise<void> {
  if (detailTargetId === id || (detailTargetId === null && selected.value?.id === id)) return
  const generation = invalidateSelection()
  detailTargetId = id
  selected.value = null
  detailLoading.value = true
  try {
    const notice = await getNotice(id)
    if (generation !== selectionGeneration) return
    selected.value = notice
    detailTargetId = null
    void loadAssignedCase(notice.approvalCaseId ?? null, generation)
    if (notice.allowed?.history === true) void loadRevisions(notice.id, generation)
  } catch (reason) {
    if (generation !== selectionGeneration) return
    selected.value = null
    assignedCaseId.value = null
    revisions.value = []
    detailError.value = reason instanceof ApiError && reason.code === 'NOT_FOUND'
      ? '该公告不可见，可能已撤回或不在你的受众范围内。'
      : errorCopy(reason)
    detailRequestId.value = requestIdFromError(reason)
  } finally {
    if (generation === selectionGeneration) {
      detailTargetId = null
      detailLoading.value = false
    }
  }
}

async function loadFromQuery(): Promise<void> {
  const id = queryNoticeId()
  const queryTab = Array.isArray(route?.query.tab) ? route.query.tab[0] : route?.query.tab
  activeTab.value = DETAIL_TABS.includes(queryTab as NoticeDetailTab)
    ? (queryTab as NoticeDetailTab)
    : 'content'
  templatesView.value = queryTab === 'templates' && id === null
  if (id === null) {
    invalidateSelection()
    selected.value = null
    return
  }
  await loadDetail(id)
}

async function load(): Promise<void> {
  if (!canRead.value) return
  loading.value = true
  loadError.value = null
  partialReason.value = ''
  try {
    const result = await listNotices({
      filter: appliedSearch.filter,
      status: appliedSearch.status,
      q: appliedSearch.query,
      page: page.value,
      pageSize: pageSize.value,
    })
    notices.value = result.items
    total.value = result.total
    page.value = result.page
    pageSize.value = result.pageSize
    if (result.partial) partialReason.value = result.partialReason ?? '公告列表只返回了部分结果。'
    if (canManage.value && orgUnits.value.length === 0) {
      orgUnits.value = await listOrgUnits(todayBusinessDate())
    }
  } catch (reason) {
    notices.value = []
    total.value = 0
    loadError.value = reason
  } finally {
    loading.value = false
  }
}

function applySearch(value: Record<string, unknown>): void {
  const nextFilter = typeof value.filter === 'string' && filters.value.some((item) => item.key === value.filter)
    ? value.filter as NoticeFilter
    : defaultSearch.filter
  const nextStatus = typeof value.status === 'string'
    && lifecycleStatusOptions.some((item) => item.key === value.status)
    ? value.status as NoticeLifecycleStatus
    : ''
  appliedSearch.filter = nextFilter
  appliedSearch.status = nextStatus
  appliedSearch.query = typeof value.query === 'string' ? value.query : ''
  searchDraft.filter = appliedSearch.filter
  searchDraft.status = appliedSearch.status
  searchDraft.query = appliedSearch.query
  page.value = 1
  void load()
}

function querySearch(value: Record<string, unknown>): void {
  applySearch(value)
}

function resetSearch(value: Record<string, unknown>): void {
  applySearch(value)
}

function changePage(next: number): void {
  page.value = next
  void load()
}

function changePageSize(next: number): void {
  pageSize.value = next
  page.value = 1
  void load()
}

function replaceNotice(updated: Notice): void {
  notices.value = notices.value.map((notice) => (notice.id === updated.id ? updated : notice))
  if (selected.value?.id === updated.id) selected.value = updated
}

async function openDetail(notice: Notice): Promise<void> {
  activeTab.value = 'content'
  templatesView.value = false
  syncQuery({ notice: String(notice.id), tab: 'content' })
  await loadDetail(notice.id)
}

function changeTab(tab: NoticeDetailTab): void {
  activeTab.value = tab
  syncQuery({ notice: selected.value?.id.toString(), tab })
}

function closeDetail(): void {
  invalidateSelection()
  selected.value = null
  syncQuery({ notice: undefined, tab: undefined })
}

async function acknowledge(notice: Notice): Promise<void> {
  const current = notices.value.find((item) => item.id === notice.id)
  if (!session.can('engagement.notice.read')
    || !session.canAction('notices', 'engagementNoticesAcknowledge')
    || !session.uiCan('platform.notice', 'read')
    || current?.allowed?.acknowledge !== true || !current.requiresAck || current.acknowledged || actionBusy.value) return
  actionBusy.value = true
  actionError.value = ''
  try {
    const updated = await acknowledgeNotice(notice.id)
    replaceNotice(updated)
    actionMessage.value = '已确认阅读，确认记录已保存。'
  } catch (reason) {
    actionError.value = actionCopy(reason, '确认阅读未完成')
  } finally {
    actionBusy.value = false
  }
}

async function submitApproval(notice: Notice): Promise<void> {
  if (actionBusy.value) return
  actionBusy.value = true
  actionError.value = ''
  try {
    const result = await submitNotice(notice.id)
    replaceNotice(result.notice)
    actionMessage.value = result.caseId !== null
      ? `公告已提交审批，审批案例 ${result.caseId}。`
      : '公告已提交审批。'
    await loadAssignedCase(result.notice.approvalCaseId ?? null)
    activeTab.value = 'approval'
    syncQuery({ notice: String(notice.id), tab: 'approval' })
    await load()
  } catch (reason) {
    actionError.value = actionCopy(reason, '提交审批未完成')
  } finally {
    actionBusy.value = false
  }
}

async function decide(notice: Notice, action: 'APPROVE' | 'REJECT', reason?: string): Promise<void> {
  if (actionBusy.value) return
  if (overrideCaseId.value !== null && overrideCaseId.value === notice.approvalCaseId && reason === undefined) {
    overrideDecision.value = { notice, action }
    overrideReason.value = ''
    overrideError.value = ''
    return
  }
  actionBusy.value = true
  actionError.value = ''
  try {
    const result = await decideNotice(notice.id, action, action === 'APPROVE' ? '公告审批通过' : '公告审批驳回', reason)
    overrideDialogOpen.value = false
    replaceNotice(result.notice)
    actionMessage.value = action === 'APPROVE' ? '公告审批已通过。' : '公告审批已驳回。'
    await loadAssignedCase(null)
    await loadRevisions(result.notice.id)
    await load()
  } catch (reason) {
    actionError.value = actionCopy(reason, '审批决定未完成')
    if (overrideDecision.value !== null) overrideError.value = actionError.value
  } finally {
    actionBusy.value = false
  }
}

async function confirmOverride(): Promise<void> {
  const target = overrideDecision.value
  if (target === null || actionBusy.value) return
  const reason = overrideReason.value.trim()
  if ([...reason].length < 10) {
    overrideError.value = '请输入至少10个字符的管理员覆核依据。'
    return
  }
  await decide(target.notice, target.action, reason)
}

async function publishApproved(notice: Notice): Promise<void> {
  if (actionBusy.value) return
  actionBusy.value = true
  actionError.value = ''
  try {
    const updated = await publishApprovedNotice(notice.id)
    replaceNotice(updated)
    actionMessage.value = '公告已发布；通知只携带公告编号。'
    await load()
  } catch (reason) {
    actionError.value = actionCopy(reason, '公告发布未完成')
  } finally {
    actionBusy.value = false
  }
}

async function retract(notice: Notice): Promise<void> {
  if (actionBusy.value) return
  actionBusy.value = true
  actionError.value = ''
  try {
    const updated = await retractNotice(notice.id)
    replaceNotice(updated)
    actionMessage.value = '公告已撤回。历史版本与确认记录保持不变。'
    await load()
  } catch (reason) {
    actionError.value = actionCopy(reason, '公告撤回未完成')
  } finally {
    actionBusy.value = false
  }
}

async function scheduleApproved(notice: Notice): Promise<void> {
  if (actionBusy.value) return
  actionBusy.value = true
  actionError.value = ''
  actionMessage.value = ''
  try {
    const intent = await scheduleNotice(notice.id)
    actionMessage.value = `已安排定时发布：${formatDateTimeInTimezone(intent.plannedPublishAt)}。`
    await load()
  } catch (reason) {
    actionError.value = actionCopy(reason, '公告排期未完成')
  } finally {
    actionBusy.value = false
  }
}

function requestCancelSchedule(notice: Notice): void {
  scheduleCancelNotice.value = notice
  scheduleCancelReason.value = ''
  scheduleCancelError.value = ''
  actionError.value = ''
  actionMessage.value = ''
}

async function confirmCancelSchedule(): Promise<void> {
  const notice = scheduleCancelNotice.value
  if (notice === null || actionBusy.value) return
  const reason = scheduleCancelReason.value.trim()
  if (reason === '') {
    scheduleCancelError.value = '取消定时发布必须填写原因。'
    return
  }
  actionBusy.value = true
  scheduleCancelError.value = ''
  actionError.value = ''
  actionMessage.value = ''
  try {
    await cancelNoticeSchedule(notice.id, reason)
    actionMessage.value = '已取消该版本的定时发布；公告保持已批准状态，该版本不可再次安排同一排期。'
    scheduleCancelNotice.value = null
    scheduleCancelReason.value = ''
    await load()
  } catch (failure) {
    scheduleCancelError.value = actionCopy(failure, '取消定时发布未完成')
  } finally {
    actionBusy.value = false
  }
}

function requestArchive(notice: Notice): void {
  archiveDialogNotice.value = notice
}

async function confirmArchive(): Promise<void> {
  if (archiveDialogNotice.value === null || dialogSaving.value) return
  const notice = archiveDialogNotice.value
  dialogSaving.value = true
  actionMessage.value = ''
  actionError.value = ''
  try {
    const updated = await archiveNotice(notice.id, '公告工作台归档')
    replaceNotice(updated)
    actionMessage.value = '公告已归档；归档是保留证据的独立状态。'
    archiveDialogNotice.value = null
    await load()
  } catch (reason) {
    actionError.value = actionCopy(reason, '公告归档未完成')
  } finally {
    dialogSaving.value = false
  }
}

async function restoreArchived(notice: Notice): Promise<void> {
  if (actionBusy.value) return
  actionBusy.value = true
  actionError.value = ''
  try {
    const updated = await restoreNotice(notice.id, '公告工作台恢复')
    replaceNotice(updated)
    actionMessage.value = '公告已从归档恢复。'
    await load()
  } catch (reason) {
    actionError.value = actionCopy(reason, '公告恢复未完成')
  } finally {
    actionBusy.value = false
  }
}

function requestTrash(notice: Notice): void {
  trashReason.value = ''
  trashDialogNotice.value = notice
}

async function confirmTrash(): Promise<void> {
  if (trashDialogNotice.value === null || dialogSaving.value) return
  const notice = trashDialogNotice.value
  dialogSaving.value = true
  actionMessage.value = ''
  actionError.value = ''
  try {
    const updated = await trashNotice(notice.id, trashReason.value)
    replaceNotice(updated)
    actionMessage.value = '公告已移入回收站；证据仍保留，可随时恢复。'
    trashDialogNotice.value = null
    trashReason.value = ''
    await load()
  } catch (reason) {
    actionError.value = actionCopy(reason, '移入回收站未完成')
  } finally {
    dialogSaving.value = false
  }
}

async function restoreTrash(notice: Notice): Promise<void> {
  if (actionBusy.value) return
  actionBusy.value = true
  actionError.value = ''
  try {
    const updated = await restoreTrashNotice(notice.id)
    replaceNotice(updated)
    actionMessage.value = '公告已从回收站恢复，未重新发布。'
    await load()
  } catch (reason) {
    actionError.value = actionCopy(reason, '回收站恢复未完成')
  } finally {
    actionBusy.value = false
  }
}

function openComposer(notice: Notice | null = null): void {
  composerNotice.value = notice
  composerOpen.value = true
}

function closeComposer(): void {
  composerOpen.value = false
  composerNotice.value = null
}

function onComposerSaved(saved: Notice): void {
  closeComposer()
  const updatesSelection = canManage.value || selected.value?.id === saved.id || detailTargetId === saved.id
  replaceNotice(saved)
  if (updatesSelection) {
    const generation = invalidateSelection()
    selected.value = saved
    void loadAssignedCase(saved.approvalCaseId ?? null, generation)
    if (saved.allowed?.history === true) void loadRevisions(saved.id, generation)
  }
  actionMessage.value = saved.status === 'DRAFT' ? '公告草稿已保存，未发布。' : '公告已保存。'
  actionError.value = ''
  if (canManage.value) {
    applySearch({ ...defaultSearch, filter: 'managed' })
    void openDetail(saved)
  } else {
    void load()
  }
}

function onComposerSubmitted(submitted: Notice): void {
  closeComposer()
  invalidateSelection()
  actionMessage.value = '公告已提交审批。'
  selected.value = submitted
  activeTab.value = 'approval'
  syncQuery({ notice: String(submitted.id), tab: 'approval' })
  void load()
}

function onComposerPublished(): void {
  closeComposer()
  actionMessage.value = '公告已发布；通知只携带公告编号。'
  void load()
}

function editNotice(notice: Notice): void {
  if (notice.status === 'DRAFT') {
    openComposer(notice)
    return
  }
  openComposer(notice)
}

function openTemplatesView(): void {
  invalidateSelection()
  templatesView.value = true
  selected.value = null
  activeTab.value = 'templates'
  syncQuery({ notice: undefined, tab: 'templates' })
}

function closeTemplatesView(): void {
  templatesView.value = false
  syncQuery({ tab: undefined })
}

function actionCopy(reason: unknown, prefix: string): string {
  const message = apiReasonCopy(reason) ?? (reason instanceof ApiError && reason.code === 'CONFLICT'
    ? `${prefix}：公告状态已变化，请刷新后重试。`
    : `${prefix}：${errorCopy(reason)}`)
  const requestId = requestIdFromError(reason)
  return requestId ? `${message} 请求编号：${requestId}` : message
}

onMounted(() => {
  if (!canRead.value) return
  void load()
  void loadRoleCatalog()
  void loadFromQuery()
})

onBeforeUnmount(() => {
  invalidateSelection()
  selected.value = null
})

watch(
  () => [route?.query.notice, route?.query.tab],
  () => {
    if (!canRead.value) return
    void loadFromQuery()
  },
)
</script>

<template>
  <PageShell
    title="公告工作台"
    description="公告草稿、审批、发布、受众快照、阅读回执与可恢复回收站统一在此工作台完成。发布是独立动作，保存草稿不会通知任何人。"
    :state="pageState"
    :partial-reason="partialReason"
    :request-id="errorRequestId"
    :loading-label="'正在加载公告'"
    :data-testid="!canRead ? 'notices-forbidden' : 'notices-page'"
    @retry="load"
  >
    <template #actions>
      <span v-if="notices.some((notice) => notice.requiresAck && !notice.acknowledged)" class="notices-page__pending">
        {{ notices.filter((notice) => notice.requiresAck && !notice.acknowledged).length }} 条待确认
      </span>
      <UiPermissionGate permission-key="platform.notice" operation="create">
        <el-button type="primary" data-testid="notice-create" @click="openComposer(null)">新建公告草稿</el-button>
      </UiPermissionGate>
      <el-button plain data-testid="notice-templates-entry" @click="openTemplatesView">模板设置</el-button>
    </template>

    <template #empty-action>
      <UiPermissionGate permission-key="platform.notice" operation="create">
        <el-button type="primary" data-testid="notice-create-empty" @click="openComposer(null)">新建公告草稿</el-button>
      </UiPermissionGate>
    </template>

    <section v-if="!templatesView" class="notices-page__filters">
      <SearchPanel
        :model-value="searchDraft"
        :defaults="defaultSearch"
        :loading="loading"
        submit-test-id="notice-filter-submit"
        reset-test-id="notice-filter-reset"
        @query="querySearch"
        @reset="resetSearch"
      >
        <SearchField label="公告筛选" prop="filter">
          <el-select v-model="searchDraft.filter" data-testid="notice-filter-select" placeholder="全部公告">
            <el-option
              v-for="item in filters"
              :key="item.key"
              :value="item.key"
              :label="item.label"
              :data-testid="`notice-filter-${item.key}`"
            />
          </el-select>
        </SearchField>
        <SearchField v-if="canManage" label="生命周期状态" prop="status">
          <el-select v-model="searchDraft.status" clearable data-testid="notice-status-select" placeholder="全部状态">
            <el-option
              v-for="item in lifecycleStatusOptions"
              :key="item.key"
              :value="item.key"
              :label="item.label"
              :data-testid="`notice-status-${item.key}`"
            />
          </el-select>
        </SearchField>
        <SearchField label="关键词" prop="query">
          <el-input
            v-model="searchDraft.query"
            clearable
            data-testid="notice-filter-query"
            placeholder="标题、摘要、受众或公告编号"
          />
        </SearchField>
      </SearchPanel>
    </section>

    <template v-if="!templatesView">
      <p v-if="actionMessage" class="notices-page__success" role="status" data-testid="notice-list-success">
        {{ actionMessage }}
      </p>
      <p v-if="actionError && selected === null" class="notices-page__error" role="alert" data-testid="notice-action-error">
        {{ actionError }}
      </p>
      <p v-if="detailError && selected === null" class="notices-page__error" role="alert" data-testid="notice-detail-error">
        {{ detailError }}
        <span v-if="detailRequestId" class="mono small">（请求编号：{{ detailRequestId }}）</span>
      </p>

      <DataTable
        :columns="columns"
        :rows="tableRows"
        :total="total"
        :page="page"
        :page-size="pageSize"
        :loading="loading"
        :error="loadError === null ? null : errorMessage"
        :empty-title="emptyTitle"
        row-key="id"
        layout="fixed"
        :row-test-id="(row) => `notice-item-${String(row.id)}`"
        data-testid="notice-table"
        @update:page="changePage"
        @update:page-size="changePageSize"
        @retry="load"
      >
        <template #cell-applicationStatus="{ row }">
          <span data-testid="notice-application-status">{{ noticeApplicationStatusText(row.applicationStatus) }}</span>
        </template>
        <template #cell-effectStatus="{ row }">
          <span data-testid="notice-effect-status">{{ noticeEffectStatusText(row.effectStatus) }}</span>
          <span v-if="row.trashed" class="notices-page__trashed" data-testid="notice-trashed-marker">回收站</span>
        </template>

        <template #cell-title="{ row }">
          <el-button
            text
            class="notices-page__title-button"
            :data-testid="`notice-detail-${String(row.id)}`"
            @click="openDetail(row as unknown as Notice)"
          >
            {{ row.title }}
          </el-button>
          <span class="notices-page__summary">{{ row.summary }}</span>
          <span v-if="row.requiresAck" class="notices-page__ack">
            {{ row.acknowledged ? '✓ 已确认' : '待确认' }}
          </span>
        </template>

        <template #cell-revision="{ row }">
          <span class="notices-page__revision">逻辑 #{{ row.logicalId ?? row.id }} · 版本 {{ row.revisionNo }}</span>
          <span v-if="row.isCurrent" class="notices-page__current">当前版本</span>
        </template>

        <template #cell-audience="{ row }">{{ row.audienceLabel || row.audience }}</template>
        <template #cell-author="{ row }">{{ row.authorName ?? '—' }}</template>
        <template #cell-scheduled="{ row }">
          <span>{{ row.scheduledAt ? `计划 ${formatDateTimeInTimezone(row.scheduledAt as string | null)}` : '—' }}</span>
        </template>
        <template #cell-published="{ row }">
          <span>{{ formatDateTimeInTimezone(row.publishedAt as string | null) }}</span>
        </template>
        <template #cell-acknowledgement="{ row }">
          <span v-if="row.requiresAck">{{ row.acknowledgementCount }} / {{ row.audienceCount }}</span>
          <span v-else>无需确认</span>
        </template>

        <template #cell-actions="{ row }">
          <div class="notices-page__row-actions">
            <el-button text size="small" :data-testid="`notice-view-${String(row.id)}`" @click="openDetail(row as unknown as Notice)">
              详情
            </el-button>

            <UiPermissionGate v-if="!row.trashed && row.status === 'DRAFT'" permission-key="platform.notice" operation="update">
              <el-button text size="small" :data-testid="`notice-edit-${String(row.id)}`" @click="editNotice(row as unknown as Notice)">
                编辑草稿
              </el-button>
            </UiPermissionGate>

            <UiPermissionGate v-if="!row.trashed && row.status === 'DRAFT'" permission-key="platform.notice" operation="update">
              <el-button text size="small" :data-testid="`notice-submit-${String(row.id)}`" @click="submitApproval(row as unknown as Notice)">
                提交审批
              </el-button>
            </UiPermissionGate>

            <UiPermissionGate v-if="!row.trashed && row.status === 'APPROVED'" permission-key="platform.notice" operation="publish">
              <el-button
                type="primary"
                text
                size="small"
                :data-testid="`notice-publish-${String(row.id)}`"
                @click="publishApproved(row as unknown as Notice)"
              >
                发布
              </el-button>
            </UiPermissionGate>

            <UiPermissionGate v-if="!row.trashed && row.status === 'PUBLISHED'" permission-key="platform.notice" operation="publish">
              <el-button
                type="warning"
                text
                size="small"
                :data-testid="`notice-retract-${String(row.id)}`"
                @click="retract(row as unknown as Notice)"
              >
                撤回
              </el-button>
            </UiPermissionGate>

            <UiPermissionGate v-if="!row.trashed && row.status === 'RETRACTED'" permission-key="platform.notice" operation="create">
              <el-button
                type="primary"
                text
                size="small"
                :data-testid="`notice-create-revision-${String(row.id)}`"
                @click="openComposer(row as unknown as Notice)"
              >
                创建下一版
              </el-button>
            </UiPermissionGate>

            <UiPermissionGate v-if="!row.trashed && row.status !== 'ARCHIVED'" permission-key="platform.notice" operation="archive">
              <el-button
                text
                size="small"
                :data-testid="`notice-archive-${String(row.id)}`"
                @click="requestArchive(row as unknown as Notice)"
              >
                归档
              </el-button>
            </UiPermissionGate>

            <UiPermissionGate v-if="!row.trashed && row.status === 'ARCHIVED'" permission-key="platform.notice" operation="archive">
              <el-button
                text
                size="small"
                :data-testid="`notice-restore-${String(row.id)}`"
                @click="restoreArchived(row as unknown as Notice)"
              >
                恢复归档
              </el-button>
            </UiPermissionGate>

            <UiPermissionGate v-if="row.trashed" permission-key="platform.notice" operation="archive">
              <el-button
                text
                size="small"
                :data-testid="`notice-restore-trash-${String(row.id)}`"
                @click="restoreTrash(row as unknown as Notice)"
              >
                从回收站恢复
              </el-button>
            </UiPermissionGate>

            <UiPermissionGate v-else-if="!row.trashed && (row.status === 'DRAFT' || row.status === 'RETRACTED')" permission-key="platform.notice" operation="delete">
              <el-button
                type="danger"
                text
                size="small"
                :data-testid="`notice-trash-${String(row.id)}`"
                @click="requestTrash(row as unknown as Notice)"
              >
                移入回收站
              </el-button>
            </UiPermissionGate>

            <UiPermissionGate v-if="row.requiresAck && !row.acknowledged && (row as unknown as Notice).allowed?.acknowledge === true" permission-key="platform.notice" operation="read">
              <ActionGate page-code="notices" action-key="engagementNoticesAcknowledge" ui-operation="read">
                <el-button
                  text
                  size="small"
                  :data-testid="`notice-acknowledge-${String(row.id)}`"
                  @click="acknowledge(row as unknown as Notice)"
                >
                  确认已读
                </el-button>
              </ActionGate>
            </UiPermissionGate>
          </div>
        </template>
      </DataTable>

      <FormDrawer
        v-if="selected"
        :model-value="true"
        title="公告详情"
        size="lg"
        data-testid="notice-detail-overlay"
        @update:model-value="(open: boolean) => { if (!open) closeDetail() }"
        @close-request="closeDetail"
      >
        <p v-if="actionError" class="notices-page__error" role="alert" data-testid="notice-action-error">
          {{ actionError }}
        </p>
        <NoticeDetailDrawer
          :notice="selected"
          :active-tab="activeTab"
          :can-manage="canManage"
          :can-publish="canPublish"
          :can-export="canExport"
          :org-units="orgUnits"
          :role-options="roleOptions"
          :assigned-case-id="assignedCaseId"
          :busy="actionBusy || detailLoading"
          :revisions="revisions"
          :revisions-loading="revisionsLoading"
          :revisions-error="revisionsError"
          @tab-change="changeTab"
          @submitted="submitApproval"
          @decided="(notice, decision) => decide(notice, decision)"
          @published="publishApproved"
          @archived="requestArchive"
          @restored="restoreArchived"
          @trashed="requestTrash"
          @restored-trash="restoreTrash"
          @edit="editNotice"
          @create-revision="openComposer"
          @retracted="retract"
          @scheduled="scheduleApproved"
          @schedule-cancelled="requestCancelSchedule"
          @acknowledged="replaceNotice"
          @closed="closeDetail"
        />
        <template #footer>
          <el-button data-testid="notice-detail-overlay-close" @click="closeDetail">关闭</el-button>
        </template>
      </FormDrawer>
    </template>

    <section v-else class="notices-page__templates" data-testid="notice-templates-view">
      <NoticeDetailDrawer
        :notice="null"
        :active-tab="'templates'"
        :can-manage="canManage"
        :can-publish="canPublish"
        :can-export="canExport"
        :org-units="orgUnits"
        :role-options="roleOptions"
        :assigned-case-id="assignedCaseId"
        :busy="actionBusy"
        standalone-templates
        @tab-change="changeTab"
        @closed="closeTemplatesView"
      />
    </section>

    <NoticeComposer
      :open="composerOpen"
      :notice="composerNotice"
      :org-units="orgUnits"
      :roles="roleOptions"
      :roles-unavailable="rolesUnavailable"
      :busy="actionBusy"
      @saved="onComposerSaved"
      @submitted="onComposerSubmitted"
      @published="onComposerPublished"
      @closed="closeComposer"
    />

    <FormDialog
      v-model="overrideDialogOpen"
      title="管理员覆核公告"
      :close-on-click-modal="false"
      :confirm-loading="actionBusy"
      data-testid="notice-override-dialog"
    >
      <p>此决定将由管理员以独立覆核方式记录，请填写可追溯的依据。</p>
      <BusinessForm :model="{ reason: overrideReason }" :columns="1">
        <BusinessField label="覆核依据" prop="reason" required :error="overrideError" help="至少10个字符，提交后写入审批审计记录。">
          <el-input v-model="overrideReason" type="textarea" :rows="3" :maxlength="2000" show-word-limit data-testid="notice-override-reason" />
        </BusinessField>
      </BusinessForm>
      <template #footer>
        <el-button :disabled="actionBusy" @click="overrideDialogOpen = false">取消</el-button>
        <el-button type="primary" :loading="actionBusy" data-testid="notice-override-confirm" @click="confirmOverride">确认覆核</el-button>
      </template>
    </FormDialog>

    <FormDialog
      v-model="archiveDialogOpen"
      title="归档公告"
      size="sm"
      :confirm-loading="dialogSaving"
      @confirm="confirmArchive"
    >
      <p>归档是保留公告与证据的独立状态，不等于删除，也不会移入回收站。</p>
      <p class="notices-page__dialog-copy">{{ archiveDialogNotice?.title }}</p>
      <template #footer>
        <el-button :disabled="dialogSaving" @click="archiveDialogNotice = null">取消</el-button>
        <el-button type="primary" :loading="dialogSaving" data-testid="notice-archive-confirm" @click="confirmArchive">
          确认归档
        </el-button>
      </template>
    </FormDialog>

    <FormDialog
      v-model="trashDialogOpen"
      title="移入回收站"
      size="sm"
      :confirm-loading="dialogSaving"
      @confirm="confirmTrash"
    >
      <p>公告将移入可恢复的回收站，历史版本、通知和阅读确认证据仍会保留。不会永久删除。</p>
      <p class="notices-page__dialog-copy">{{ trashDialogNotice?.title }}</p>
      <el-input
        v-model="trashReason"
        type="textarea"
        :rows="3"
        maxlength="500"
        data-testid="notice-trash-reason"
        placeholder="可选：填写移入回收站的原因"
      />
      <template #footer>
        <el-button :disabled="dialogSaving" @click="trashDialogNotice = null">取消</el-button>
        <el-button type="danger" :loading="dialogSaving" data-testid="notice-trash-confirm" @click="confirmTrash">
          移入回收站
        </el-button>
      </template>
    </FormDialog>

    <FormDialog
      v-model="scheduleCancelDialogOpen"
      title="取消定时发布"
      size="sm"
      :confirm-loading="actionBusy"
      @confirm="confirmCancelSchedule"
    >
      <p>取消显式排期不会撤回公告；公告保持已批准状态，但该版本已取消的排期不会再次执行。</p>
      <p class="notices-page__dialog-copy">{{ scheduleCancelNotice?.title }}</p>
      <BusinessForm :model="{ reason: scheduleCancelReason }" :columns="1">
        <BusinessField label="取消原因" prop="reason" required :error="scheduleCancelError">
          <el-input v-model="scheduleCancelReason" type="textarea" :rows="3" maxlength="500" data-testid="notice-schedule-cancel-reason" />
        </BusinessField>
      </BusinessForm>
      <template #footer>
        <el-button :disabled="actionBusy" @click="scheduleCancelDialogOpen = false">返回</el-button>
        <el-button type="primary" :loading="actionBusy" data-testid="notice-schedule-cancel-confirm" @click="confirmCancelSchedule">
          确认取消排期
        </el-button>
      </template>
    </FormDialog>
  </PageShell>
</template>

<style scoped>
.notices-page__pending {
  display: inline-flex;
  align-items: center;
  min-height: var(--v25-control-height);
  padding: 0 var(--v25-space-2);
  color: var(--v25-warning);
  font-size: var(--v25-font-size-small);
  background: var(--v25-warning-soft);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.notices-page__filters {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-3);
}

.notices-page__success,
.notices-page__error {
  margin: 0;
  padding: var(--v25-space-2) var(--v25-space-3);
  font-size: var(--v25-font-size-small);
  border-radius: var(--v25-radius-card);
}

.notices-page__success {
  color: var(--v25-success);
  background: var(--v25-success-soft);
  border: 1px solid var(--v25-border);
}

.notices-page__error {
  color: var(--v25-danger);
  background: var(--v25-danger-soft);
  border: 1px solid var(--v25-border);
}

.notices-page__lifecycle-status {
  display: inline-flex;
  align-items: center;
  gap: var(--v25-space-1);
  color: var(--v25-text-secondary);
  font-size: var(--v25-font-size-small);
  font-weight: var(--v25-font-weight-heading);
}

.notices-page__status-symbol {
  color: var(--v25-primary);
  font-weight: var(--v25-font-weight-heading);
}

.notices-page__stored {
  display: block;
  margin-top: var(--v25-space-1);
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.notices-page__title-button {
  display: block;
  max-width: 100%;
  padding: 0;
  overflow: hidden;
  color: var(--v25-text);
  font: inherit;
  font-weight: var(--v25-font-weight-heading);
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  background: transparent;
  border: 0;
  cursor: pointer;
}

.notices-page__summary {
  display: block;
  margin-top: var(--v25-space-1);
  overflow: hidden;
  color: var(--v25-text-secondary);
  font-size: var(--v25-font-size-small);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.notices-page__ack,
.notices-page__current {
  display: inline-flex;
  margin-top: var(--v25-space-1);
  padding: 0 var(--v25-space-1);
  color: var(--v25-info);
  font-size: var(--v25-font-size-small);
  background: var(--v25-info-soft);
  border-radius: var(--v25-radius-control);
}

.notices-page__revision {
  display: block;
  color: var(--v25-text-secondary);
  font-size: var(--v25-font-size-small);
}

.notices-page__row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--v25-space-1);
}

.notices-page__templates {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-3);
}

.notices-page__dialog-copy {
  color: var(--v25-text-secondary);
  font-size: var(--v25-font-size-small);
}
.notices-page__trashed {
  margin-inline-start: var(--v25-space-2);
  padding-inline: var(--v25-space-2);
  border: var(--v25-border-width-thin) solid var(--v25-color-warning-border);
  border-radius: var(--v25-radius-sm);
  color: var(--v25-color-warning-text);
  font-size: var(--v25-font-size-xs);
}
</style>
