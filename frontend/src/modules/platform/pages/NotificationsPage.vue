<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { RouterLink } from 'vue-router'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import PageShell from '@/shared/ui/PageShell.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import { useSessionStore } from '@/stores/session'
import { formatDateTimeInTimezone } from '@/utils/format'
import { isForbidden, platformErrorCopy } from '../api'
import { ApiError } from '@/api/errors'
import { resourceGet } from '@/api/resourceClient'
import {
  listInboxNotifications,
  markInboxNotificationRead,
  type InboxNotification,
  listNotificationDeliveries, listNotificationTemplates, listNotificationRecipients,
  createNotificationTemplate, dispatchNotification, retryNotificationDelivery,
  type NotificationDelivery, type NotificationTemplate, type NotificationRecipient,
  type NotificationTemplateChannel, type NotificationDeliveryChannel, type DeliveryStatus,
} from '../api/notifications'
import { notificationTypeLabel } from '../labels'

type InboxFilter = 'all' | 'unread' | 'read'

type VisibleNotice = {
  id: number
  title: string
  summary: string
}

/**
 * Read the notice through its canonical API. The notification page owns no
 * notice facts and must not import another module's page or API code.
 */
async function fetchVisibleNotice(noticeId: number): Promise<VisibleNotice> {
  const raw = await resourceGet<unknown>(`/v1/engagement/notices/${noticeId}`)
  const row = raw !== null && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {}
  const id = typeof row.id === 'number' ? row.id : noticeId
  return {
    id,
    title: typeof row.title === 'string' ? row.title : '',
    summary: typeof row.summary === 'string' ? row.summary : '',
  }
}

const session = useSessionStore()
const canRead = computed(() => session.can('notification.read'))
const canMarkInboxRead = computed(() => session.canAction('notifications', 'engagementNotificationsRead'))
const canReadDeliveries = computed(() => session.uiCan('platform.notification.delivery', 'read') && session.can('notification.delivery.manage'))
const canReadTemplates = computed(() => session.uiCan('platform.notification.template', 'read') && session.can('notification.template.manage'))
const canDispatch = computed(() => canReadDeliveries.value && session.uiCan('platform.notification.delivery', 'create') && session.canAction('notifications', 'notifications.delivery.dispatch'))
const canCreateTemplate = computed(() => canReadTemplates.value && session.uiCan('platform.notification.template', 'create') && session.canAction('notifications', 'notifications.template.create'))
const canRetryDelivery = computed(() => canReadDeliveries.value && session.uiCan('platform.notification.delivery', 'update') && session.canAction('notifications', 'notifications.delivery.retry'))
const area = ref<'inbox' | 'deliveries' | 'templates'>('inbox')
const deliveries = ref<NotificationDelivery[]>([])
const templates = ref<NotificationTemplate[]>([])
const managedLoading = ref(false)
const managedError = ref('')
const deliveryPage = ref(1)
const deliveryPageSize = ref(20)
const deliveryTotal = ref(0)
const templatePage = ref(1)
const templatePageSize = ref(20)
const templateTotal = ref(0)
const deliveryStatusDraft = reactive<{ status: DeliveryStatus | '' }>({ status: '' })
const deliveryStatus = ref<DeliveryStatus | ''>('')
const retrying = ref<number | null>(null)
const retryKeys = new Map<number, string>()
const templateOpen = ref(false)
const dispatchOpen = ref(false)
const commandLoading = ref(false)
const commandError = ref('')
const commandKey = ref('')
const frozenCommand = ref<Record<string, unknown> | null>(null)
const templateForm = ref<InstanceType<typeof BusinessForm> | null>(null)
const dispatchForm = ref<InstanceType<typeof BusinessForm> | null>(null)
const templateDraft = reactive<{ code: string; channel: NotificationTemplateChannel; subject: string; body: string }>({ code: '', channel: 'IN_APP', subject: '', body: '' })
const dispatchDraft = reactive({ templateCode: '', recipientUserId: null as number | null, variables: [] as Array<{ name: string; value: string }> })
const eventKey = ref('')
const pickerTemplates = ref<NotificationTemplate[]>([])
const pickerTemplatePage = ref(0)
const pickerTemplateTotal = ref(0)
const pickerTemplateLoading = ref(false)
const recipients = ref<NotificationRecipient[]>([])
const recipientPage = ref(0)
const recipientTotal = ref(0)
const recipientQuery = ref('')
const recipientLoading = ref(false)
let recipientGeneration = 0
let managementGeneration = 0
let pickerTemplateGeneration = 0
let recipientTimer: ReturnType<typeof setTimeout> | undefined
const deliveryColumns: DataTableColumn[] = [
  { key: 'templateCode', label: '模板', minWidth: '150px' }, { key: 'recipientLabel', label: '收件账号', width: '110px' },
  { key: 'channelLabel', label: '渠道', width: '100px' }, { key: 'statusLabel', label: '状态', width: '90px' },
  { key: 'attempts', label: '次数', width: '70px' }, { key: 'lastError', label: '最近错误', minWidth: '180px' },
  { key: 'actions', label: '操作', width: '100px' },
]
const templateColumns: DataTableColumn[] = [
  { key: 'code', label: '模板代码', minWidth: '180px' }, { key: 'subject', label: '标题', minWidth: '200px' },
  { key: 'channelLabel', label: '渠道', width: '110px' }, { key: 'version', label: '版本', width: '70px' },
  { key: 'activeLabel', label: '状态', width: '90px' },
]
const templateChannelLabel = (value: NotificationTemplateChannel) => ({ IN_APP: '站内', EMAIL: '邮件', WECHAT_WORK: '企业微信' })[value]
const deliveryChannelLabel = (value: NotificationDeliveryChannel) => ({ IN_APP: '站内', EMAIL: '邮件', WECHAT_WORK: '企业微信', UNCONFIGURED: '未配置渠道' })[value]
const deliveryRows = computed(() => deliveries.value.map((row) => ({ ...row, recipientLabel: '账号 ' + row.recipientUserId,
  channelLabel: deliveryChannelLabel(row.channel), statusLabel: ({ PENDING: '待投递', SENT: '已发送', FAILED: '失败' })[row.status] })))
const templateRows = computed(() => templates.value.map((row) => ({ ...row, channelLabel: templateChannelLabel(row.channel), activeLabel: row.active ? '启用' : '停用' })))

function newCommandKey(): string {
  return 'notification-' + (globalThis.crypto?.randomUUID?.() ?? String(Date.now()) + '-' + Math.random().toString(36).slice(2))
}

function notificationErrorCopy(error: unknown): string {
  if (error instanceof ApiError && error.serverReason === 'RESPONSE_CONTRACT_MISMATCH') {
    const field = typeof error.details.field === 'string' ? error.details.field : '通知数据'
    return `通知数据格式与当前页面版本不一致（${field}），请刷新页面后重试。`
  }
  return platformErrorCopy(error)
}

async function loadDeliveries(): Promise<void> {
  if (!canReadDeliveries.value || area.value !== 'deliveries') return
  const generation = ++managementGeneration
  managedLoading.value = true
  managedError.value = ''
  try {
    const result = await listNotificationDeliveries({ status: deliveryStatus.value, page: deliveryPage.value, pageSize: deliveryPageSize.value })
    if (!canReadDeliveries.value || area.value !== 'deliveries' || generation !== managementGeneration) return
    deliveries.value = result.items
    deliveryTotal.value = result.total
  } catch (error) {
    if (generation === managementGeneration) { deliveries.value = []; managedError.value = notificationErrorCopy(error) }
  } finally { if (generation === managementGeneration) managedLoading.value = false }
}

async function loadTemplates(): Promise<void> {
  if (!canReadTemplates.value || area.value !== 'templates') return
  const generation = ++managementGeneration
  managedLoading.value = true
  managedError.value = ''
  try {
    const result = await listNotificationTemplates({ page: templatePage.value, pageSize: templatePageSize.value })
    if (!canReadTemplates.value || area.value !== 'templates' || generation !== managementGeneration) return
    templates.value = result.items
    templateTotal.value = result.total
  } catch (error) {
    if (generation === managementGeneration) { templates.value = []; managedError.value = notificationErrorCopy(error) }
  } finally { if (generation === managementGeneration) managedLoading.value = false }
}

function selectArea(value: 'inbox' | 'deliveries' | 'templates'): void {
  if ((value === 'deliveries' && !canReadDeliveries.value) || (value === 'templates' && !canReadTemplates.value)) return
  area.value = value
  ++managementGeneration
  managedLoading.value = false
  managedError.value = ''
  if (value === 'deliveries') void loadDeliveries()
  if (value === 'templates') void loadTemplates()
}

function queryDeliveries(value: Record<string, unknown>): void {
  deliveryStatus.value = (value.status ?? '') as DeliveryStatus | ''
  deliveryStatusDraft.status = deliveryStatus.value
  deliveryPage.value = 1
  void loadDeliveries()
}

async function retryDelivery(row: NotificationDelivery): Promise<void> {
  if (area.value !== 'deliveries' || !canRetryDelivery.value || row.status === 'SENT' || retrying.value !== null) return
  const generation = managementGeneration
  retrying.value = row.id
  managedError.value = ''
  const key = retryKeys.get(row.id) ?? newCommandKey()
  retryKeys.set(row.id, key)
  try {
    await retryNotificationDelivery(row.id, key)
    retryKeys.delete(row.id)
    await loadDeliveries()
  } catch (error) {
    if (area.value === 'deliveries' && canRetryDelivery.value && generation === managementGeneration) managedError.value = notificationErrorCopy(error)
  }
  finally { retrying.value = null }
}

function openTemplate(): void {
  if (!canCreateTemplate.value) return
  Object.assign(templateDraft, { code: '', channel: 'IN_APP', subject: '', body: '' })
  commandKey.value = newCommandKey()
  frozenCommand.value = null
  commandError.value = ''
  templateOpen.value = true
}

function openDispatch(): void {
  if (!canDispatch.value) return
  Object.assign(dispatchDraft, { templateCode: '', recipientUserId: null, variables: [] })
  recipients.value = []; recipientPage.value = 0; recipientTotal.value = 0; recipientQuery.value = ''
  commandKey.value = newCommandKey()
  eventKey.value = newCommandKey()
  frozenCommand.value = null
  commandError.value = ''
  dispatchOpen.value = true
}

async function saveTemplate(): Promise<void> {
  if (!canCreateTemplate.value || commandLoading.value || !await templateForm.value?.validate()) return
  frozenCommand.value ??= { ...templateDraft }
  commandLoading.value = true
  commandError.value = ''
  try {
    await createNotificationTemplate(frozenCommand.value as typeof templateDraft, commandKey.value)
    templateOpen.value = false
    pickerTemplates.value = []; pickerTemplatePage.value = 0
    await loadTemplates()
  } catch (error) { commandError.value = notificationErrorCopy(error) }
  finally { commandLoading.value = false }
}

async function saveDispatch(): Promise<void> {
  if (!canDispatch.value || commandLoading.value || !await dispatchForm.value?.validate()) return
  const names = dispatchDraft.variables.map((row) => row.name.trim())
  if (names.some((name) => name === '') || new Set(names).size !== names.length) {
    commandError.value = '变量名称不能为空或重复。'; return
  }
  frozenCommand.value ??= { event_key: eventKey.value, template_code: dispatchDraft.templateCode,
    recipient_user_id: dispatchDraft.recipientUserId!, variables: Object.fromEntries(dispatchDraft.variables.map((row) => [row.name.trim(), row.value])) }
  commandLoading.value = true
  commandError.value = ''
  try {
    await dispatchNotification(frozenCommand.value as Parameters<typeof dispatchNotification>[0], commandKey.value)
    dispatchOpen.value = false
    await loadDeliveries()
  } catch (error) { commandError.value = notificationErrorCopy(error) }
  finally { commandLoading.value = false }
}

async function loadPickerTemplates(visible = true, next = false): Promise<void> {
  if (!visible || !dispatchOpen.value || area.value !== 'deliveries' || !canReadTemplates.value || pickerTemplateLoading.value || (!next && pickerTemplatePage.value > 0)) return
  const generation = ++pickerTemplateGeneration
  pickerTemplateLoading.value = true
  try {
    const result = await listNotificationTemplates({ page: next ? pickerTemplatePage.value + 1 : 1, pageSize: 100 })
    if (generation !== pickerTemplateGeneration || !dispatchOpen.value || !canReadTemplates.value) return
    pickerTemplates.value = next ? [...pickerTemplates.value, ...result.items] : result.items
    pickerTemplatePage.value = result.page; pickerTemplateTotal.value = result.total
  } catch (error) { if (generation === pickerTemplateGeneration) commandError.value = notificationErrorCopy(error) }
  finally { if (generation === pickerTemplateGeneration) pickerTemplateLoading.value = false }
}

async function loadRecipients(q: string, next = false): Promise<void> {
  if (!dispatchOpen.value || area.value !== 'deliveries' || !canDispatch.value || !session.can('iam.user.read')) return
  const generation = ++recipientGeneration
  recipientLoading.value = true
  try {
    const result = await listNotificationRecipients(q, next ? recipientPage.value + 1 : 1)
    if (generation !== recipientGeneration || !dispatchOpen.value || area.value !== 'deliveries' || !canDispatch.value || !session.can('iam.user.read')) return
    const selected = recipients.value.find((row) => row.id === dispatchDraft.recipientUserId)
    const rows = next ? [...recipients.value, ...result.items] : result.items
    recipients.value = selected && !rows.some((row) => row.id === selected.id) ? [selected, ...rows] : rows
    recipientPage.value = result.page; recipientTotal.value = result.total
  } catch (error) { if (generation === recipientGeneration) commandError.value = notificationErrorCopy(error) }
  finally { if (generation === recipientGeneration) recipientLoading.value = false }
}

function searchRecipients(q: string): void {
  if (!dispatchOpen.value || area.value !== 'deliveries' || !canDispatch.value || !session.can('iam.user.read')) return
  recipientQuery.value = q
  recipientPage.value = 0; recipientTotal.value = 0
  ++recipientGeneration
  clearTimeout(recipientTimer)
  recipientTimer = setTimeout(() => { void loadRecipients(q) }, 250)
}

function openRecipients(visible: boolean): void {
  if (visible && recipientPage.value === 0) void loadRecipients(recipientQuery.value)
}

watch([canReadDeliveries, canReadTemplates], () => {
  ++managementGeneration
  managedLoading.value = false
  if (!canReadDeliveries.value) { deliveries.value = []; dispatchOpen.value = false }
  if (!canReadTemplates.value) { templates.value = []; pickerTemplates.value = []; pickerTemplatePage.value = 0; templateOpen.value = false }
  if ((area.value === 'deliveries' && !canReadDeliveries.value) || (area.value === 'templates' && !canReadTemplates.value)) area.value = 'inbox'
})
watch([dispatchOpen, area, canDispatch, () => session.can('iam.user.read')], () => {
  if (!dispatchOpen.value || area.value !== 'deliveries' || !canDispatch.value || !session.can('iam.user.read')) {
    clearTimeout(recipientTimer); ++recipientGeneration; recipientLoading.value = false
  }
  if (!dispatchOpen.value || area.value !== 'deliveries' || !canDispatch.value) {
    ++pickerTemplateGeneration; pickerTemplateLoading.value = false
    if (area.value !== 'deliveries' || !canDispatch.value) dispatchOpen.value = false
  }
})
onBeforeUnmount(() => { clearTimeout(recipientTimer); ++recipientGeneration; ++managementGeneration; ++pickerTemplateGeneration })

const loading = ref(true)
const loadError = ref<unknown>(null)
const notifications = ref<InboxNotification[]>([])
const defaultSearch: { filter: InboxFilter; type: string } = { filter: 'all', type: '' }
/** Client-side inbox filters keep the same draft/applied contract. */
const searchDraft = reactive<{ filter: InboxFilter; type: string }>({ ...defaultSearch })
const filter = ref<InboxFilter>('all')
const selectedType = ref('')
const marking = ref<number | null>(null)
const markingAll = ref(false)
const partial = ref(false)
const partialReason = ref('')
const actionError = ref('')
const actionMessage = ref('')
const openedNotice = ref<VisibleNotice | null>(null)
const openingNoticeId = ref<number | null>(null)

const isUnread = (item: { valid: boolean; read: boolean }): boolean => item.valid && !item.read
const unreadCount = computed(() => notifications.value.filter(isUnread).length)

const typeOptions = computed(() => {
  const seen = new Map<string, { type: string; label: string; count: number }>()
  for (const item of notifications.value) {
    const current = seen.get(item.type)
    if (current === undefined) {
      seen.set(item.type, { type: item.type, label: notificationTypeLabel(item.type), count: 1 })
    } else {
      current.count += 1
    }
  }
  return [...seen.values()]
})

const rows = computed(() => {
  const filtered = notifications.value.filter((item) => {
    if (filter.value === 'unread' && !isUnread(item)) return false
    if (filter.value === 'read' && !item.read) return false
    if (selectedType.value !== '' && item.type !== selectedType.value) return false
    return true
  })
  return filtered.map((item) => ({
    ...item,
    label: notificationTypeLabel(item.type),
    summary: item.valid
      ? notificationSummary(item)
      : (item.invalidReason ?? '该通知已失效，原内容不可查看。'),
    link: item.valid ? notificationLink(item) : null,
    noticeId: item.valid ? noticeIdOf(item) : null,
    isNotice: item.valid && (item.type === 'NOTICE_PUBLISHED' || item.type === 'NOTICE_REMINDER'),
    statusLabel: item.valid ? (item.read ? '已读' : '未读') : '已失效',
    statusTone: item.valid ? (item.read ? 'plain-chip--muted' : 'plain-chip--warning') : 'plain-chip--muted',
    time: formatDateTimeInTimezone(item.createdAt),
  }))
})

const isEmpty = computed(
  () => !loading.value && loadError.value === null && rows.value.length === 0,
)

const emptyTitle = computed(() => {
  if (notifications.value.length === 0) return '当前没有站内通知'
  if (filter.value === 'unread') return '没有未读通知'
  if (selectedType.value !== '') return `没有${notificationTypeLabel(selectedType.value)}通知`
  return '当前筛选下没有通知'
})

function notificationSummary(item: InboxNotification): string {
  // Notice title/body/status are deliberately absent from notification
  // payloads. The inbox may describe the event type and whether it asks for an
  // acknowledgement; the notice facts themselves are loaded from the notice API.
  if (item.type === 'NOTICE_PUBLISHED') {
    const requiresAck = item.payload.requires_ack === true
    return requiresAck ? '公司公告已发布，需要阅读并确认。' : '公司公告已发布，点击查看公告详情。'
  }
  if (item.type === 'NOTICE_REMINDER') {
    return '你有一条公告尚未确认阅读，请查看公告并完成确认。'
  }
  if (item.type === 'APPROVAL_PENDING') return '有新的审批任务等待处理。'
  if (item.type === 'CASE_APPROVED') return '你发起的审批已通过，请查看业务结果。'
  if (item.type === 'CASE_REJECTED') return '你发起的审批被驳回，请查看审批意见。'
  if (item.type === 'CASE_ASSIGNED') return '有审批案例指派给你。'
  if (item.type === 'PAYSLIP_PUBLISHED') return '工资条已发布，可前往工资条页面查看详情。'
  if (item.type === 'REPORT_READY') return '订阅报表已生成，点击查看按当前权限重算的结果。'
  return '有新的业务通知，请查看关联对象。'
}

function noticeIdOf(item: InboxNotification): number | null {
  const noticeId = item.payload.notice_id
  if (typeof noticeId === 'number' && Number.isSafeInteger(noticeId) && noticeId > 0) return noticeId
  if (typeof noticeId === 'string' && /^\d+$/.test(noticeId)) return Number(noticeId)
  return null
}

function notificationLink(item: InboxNotification): string | null {
  if (item.type === 'REPORT_READY') {
    const raw = item.payload.execution_id
    const executionId = typeof raw === 'number' ? raw : Number(raw)
    return Number.isSafeInteger(executionId) && executionId > 0
      ? `/reports?subscription_execution=${executionId}`
      : null
  }
  const noticeId = noticeIdOf(item)
  if ((item.type === 'NOTICE_PUBLISHED' || item.type === 'NOTICE_REMINDER') && noticeId !== null) {
    return `/notices?notice=${noticeId}`
  }
  const caseId = item.payload.case_id
  if (typeof caseId === 'number' && item.type !== 'NOTICE_PUBLISHED' && item.type !== 'NOTICE_REMINDER') {
    return `/workflow/cases/${caseId}`
  }
  return null
}

/**
 * Follow a notice notification strictly by notice_id. The inbox resolves the
 * current notice before navigating so revoked notices and audience denials show
 * the same stable Chinese message instead of rendering stale notification copy.
 */
async function openNotice(item: InboxNotification): Promise<void> {
  const noticeId = noticeIdOf(item)
  if (noticeId === null) {
    actionError.value = '该通知没有关联可打开的公告。'
    return
  }

  openingNoticeId.value = item.id
  actionError.value = ''
  actionMessage.value = ''
  try {
    const notice = await fetchVisibleNotice(noticeId)
    openedNotice.value = notice
    ElMessage.success(`已读取公告：${notice.title}`)
  } catch (error) {
    openedNotice.value = null
    if (error instanceof ApiError && (error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN')) {
      actionError.value = '该公告不可见或已撤回。'
    } else {
      actionError.value = '公告暂时无法读取，请稍后重试。'
    }
  } finally {
    openingNoticeId.value = null
  }
}

async function loadNotifications(): Promise<void> {
  loading.value = true
  loadError.value = null
  partial.value = false
  partialReason.value = ''
  actionError.value = ''
  actionMessage.value = ''
  try {
    notifications.value = await listInboxNotifications()
  } catch (error) {
    notifications.value = []
    loadError.value = error
  } finally {
    loading.value = false
  }
}

function querySearch(value: Record<string, unknown>): void {
  applySearch(value)
}

function resetSearch(value: Record<string, unknown>): void {
  applySearch(value)
}

/**
 * Notifications are the current account's own inbox and are filtered locally,
 * so query/reset only move the applied snapshot; no API request is issued.
 */
function applySearch(value: Record<string, unknown>): void {
  const nextFilter = typeof value.filter === 'string' && value.filter !== '' ? value.filter : defaultSearch.filter
  filter.value = nextFilter as InboxFilter
  selectedType.value = typeof value.type === 'string' ? value.type : ''
  searchDraft.filter = filter.value
  searchDraft.type = selectedType.value
}

async function markRead(item: InboxNotification): Promise<void> {
  if (!canMarkInboxRead.value || !item.valid || item.read || marking.value !== null || markingAll.value) return
  marking.value = item.id
  actionError.value = ''
  actionMessage.value = ''
  try {
    const updated = await markInboxNotificationRead(item.id)
    notifications.value = notifications.value.map((notification) =>
      notification.id === updated.id ? updated : notification,
    )
    actionMessage.value = '已标记为已读。'
    ElMessage.success(actionMessage.value)
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      notifications.value = notifications.value.filter((notification) => notification.id !== item.id)
    }
    actionError.value = platformErrorCopy(error)
    ElMessage.error(actionError.value)
  } finally {
    marking.value = null
  }
}

async function markAllRead(): Promise<void> {
  if (!canMarkInboxRead.value || marking.value !== null) return
  const pending = notifications.value.filter(isUnread)
  if (pending.length === 0 || markingAll.value) return
  markingAll.value = true
  actionError.value = ''
  actionMessage.value = ''
  partial.value = false
  partialReason.value = ''
  let completed = 0
  let removed = 0
  for (const item of pending) {
    try {
      const updated = await markInboxNotificationRead(item.id)
      notifications.value = notifications.value.map((notification) =>
        notification.id === updated.id ? updated : notification,
      )
      completed += 1
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        notifications.value = notifications.value.filter((notification) => notification.id !== item.id)
        removed += 1
        continue
      }
      actionError.value = platformErrorCopy(error)
      partial.value = true
      partialReason.value = completed === 0 && removed === 0
        ? '全部标记已读未完成，未读通知保持不变。'
        : [
            completed > 0 ? `已标记 ${completed} 条` : '',
            removed > 0 ? `已移除 ${removed} 条失效通知` : '',
            '剩余未读通知未能标记；请稍后重试。',
          ].filter(Boolean).join('，')
      ElMessage.error(actionError.value)
      markingAll.value = false
      return
    }
  }
  actionMessage.value = completed === 0 && removed > 0
    ? `已移除 ${removed} 条失效通知。`
    : removed > 0
      ? `已标记 ${completed} 条通知，并移除 ${removed} 条失效通知。`
      : '全部未读通知已标记为已读。'
  ElMessage.success(actionMessage.value)
  markingAll.value = false
}

function retry(): void {
  void loadNotifications()
}

onMounted(() => {
  if (!canRead.value) {
    loading.value = false
    return
  }
  void loadNotifications()
})
</script>

<template>
  <PageShell
    data-testid="notifications-page"
    title="消息与通知中心"
    description="查看当前账号自己的站内业务通知，按业务类型和阅读状态筛选，并标记已读；列表只返回当前账号的消息。"
  >
    <template #actions>
      <el-button v-if="area === 'inbox'" plain :disabled="loading || markingAll" @click="retry">刷新</el-button>
      <template
        v-if="area === 'inbox' && canRead && canMarkInboxRead && unreadCount > 0 && filter !== 'read'"
      >
        <el-button
          type="primary"
          plain
          :loading="markingAll"
          :disabled="marking !== null"
          data-testid="notification-mark-all-read"
          @click="markAllRead"
        >
          全部标记已读
        </el-button>
      </template>
    </template>

    <div class="notification-areas" role="group" aria-label="通知区域">
      <el-button :type="area === 'inbox' ? 'primary' : 'default'" @click="selectArea('inbox')">我的通知</el-button>
      <el-button v-if="canReadDeliveries" data-testid="notification-view-deliveries" :type="area === 'deliveries' ? 'primary' : 'default'" @click="selectArea('deliveries')">投递管理</el-button>
      <el-button v-if="canReadTemplates" data-testid="notification-view-templates" :type="area === 'templates' ? 'primary' : 'default'" @click="selectArea('templates')">模板管理</el-button>
    </div>
    <section v-if="area === 'inbox' && !canRead" class="panel" data-testid="notification-forbidden">
      <div class="panel__body">
        <h2 class="panel__title">无权查看消息通知</h2>
        <p class="muted">当前账号没有站内通知查看权限。请联系系统管理员授予通知查看能力。</p>
      </div>
    </section>

    <template v-else-if="area === 'inbox'">
      <p v-if="actionMessage" class="inline-success" data-testid="notification-action-message">{{ actionMessage }}</p>
      <p v-if="actionError" class="inline-error" role="alert" data-testid="notification-action-error">{{ actionError }}</p>
      <p v-if="partial" class="inline-warning" data-testid="notification-partial">{{ partialReason }}</p>

      <SearchPanel
        :model-value="searchDraft"
        :defaults="defaultSearch"
        :loading="loading"
        submit-test-id="notification-filter-submit"
        reset-test-id="notification-filter-reset"
        data-testid="notification-filters"
        @query="querySearch"
        @reset="resetSearch"
      >
        <SearchField label="阅读状态" prop="filter">
          <el-select v-model="searchDraft.filter" data-testid="notification-filter-status" placeholder="全部">
            <el-option value="all" :label="`全部 ${notifications.length}`" data-testid="notification-filter-all" />
            <el-option value="unread" :label="`未读 ${unreadCount}`" data-testid="notification-filter-unread" />
            <el-option value="read" label="已读" data-testid="notification-filter-read" />
          </el-select>
        </SearchField>
        <SearchField v-if="typeOptions.length > 0" label="业务类型" prop="type">
          <el-select v-model="searchDraft.type" data-testid="notification-type-select" placeholder="全部类型">
            <el-option value="" label="全部类型" data-testid="notification-type-all" />
            <el-option
              v-for="option in typeOptions"
              :key="option.type"
              :value="option.type"
              :label="`${option.label} ${option.count}`"
              :data-testid="`notification-type-${option.type}`"
            />
          </el-select>
        </SearchField>
      </SearchPanel>

      <section class="panel">
        <div class="panel__body notification-preference">
          <span class="muted small" data-testid="notification-channel-unavailable">
            渠道偏好设置：该功能暂不可用。当前仅支持站内消息查看与已读标记，邮件、短信等通知渠道无法在此页面配置。
          </span>
        </div>
      </section>

      <section v-if="loading" class="panel" data-testid="notification-loading">
        <div class="panel__body">
          <el-skeleton :rows="4" animated />
          <span class="visually-hidden">正在加载站内通知</span>
        </div>
      </section>

      <section
        v-else-if="loadError !== null && isForbidden(loadError)"
        class="panel"
        data-testid="notification-forbidden"
      >
        <div class="panel__body">
          <h2 class="panel__title">消息通知不可查看</h2>
          <p class="muted">当前账号没有站内通知查看权限，或该账号已被停用。请联系系统管理员确认。</p>
        </div>
      </section>

      <section v-else-if="loadError !== null" class="panel" data-testid="notification-error">
        <div class="panel__body">
          <h2 class="panel__title">站内通知加载失败</h2>
          <p class="muted">{{ platformErrorCopy(loadError) }}</p>
          <el-button type="primary" plain @click="retry">重试</el-button>
        </div>
      </section>

      <section v-else-if="isEmpty" class="panel" data-testid="notification-empty">
        <div class="panel__body">
          <h2 class="panel__title">{{ emptyTitle }}</h2>
          <p class="muted">
            {{ notifications.length === 0
              ? '新的审批、公告与业务提醒会出现在这里。'
              : '调整阅读状态或业务类型筛选后再查看。' }}
          </p>
        </div>
      </section>

      <section v-if="openedNotice !== null" class="panel" data-testid="notification-opened-notice">
        <div class="panel__body">
          <p class="small muted">公告当前状态由公告接口读取，通知本身不保存公告正文。</p>
          <h2 class="panel__title">{{ openedNotice.title }}</h2>
          <p>{{ openedNotice.summary }}</p>
          <RouterLink :to="`/notices?notice=${openedNotice.id}`" class="notification-link">在公告工作台查看</RouterLink>
        </div>
      </section>

      <section v-if="rows.length > 0" class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">通知列表</h2>
            <p class="panel__subtitle">未读 {{ unreadCount }} 条 · 共 {{ notifications.length }} 条 · 当前筛选 {{ rows.length }} 条</p>
          </div>
        </div>
        <ul class="notification-list">
          <li
            v-for="item in rows"
            :key="item.id"
            class="notification-row"
            :class="{ 'notification-row--unread': isUnread(item) }"
            :data-testid="`notification-row-${item.id}`"
          >
            <div class="notification-row__main">
              <div class="notification-row__heading">
                <strong>{{ item.label }}</strong>
                <span v-if="!item.valid" class="plain-chip plain-chip--muted" :data-testid="`notification-invalid-${item.id}`">已失效</span>
                <span v-else-if="!item.read" class="plain-chip plain-chip--warning" :data-testid="`notification-unread-${item.id}`">未读</span>
                <span v-else class="plain-chip plain-chip--muted">{{ item.statusLabel }}</span>
                <time :datetime="item.createdAt ?? undefined">{{ item.time }}</time>
              </div>
              <p class="notification-row__summary" :data-testid="`notification-summary-${item.id}`">{{ item.summary }}</p>
            </div>
            <div class="notification-row__actions">
              <el-button
                v-if="item.isNotice"
                text
                class="notification-link notification-link--button"
                :data-notice-id="item.noticeId ?? ''"
                :data-testid="`notification-open-notice-${item.id}`"
                :loading="openingNoticeId === item.id"
                :disabled="openingNoticeId === item.id"
                @click="openNotice(item)"
              >
                {{ openingNoticeId === item.id ? '正在读取公告…' : '查看公告' }}
              </el-button>
              <RouterLink v-else-if="item.link !== null" :to="item.link" class="notification-link">查看关联对象</RouterLink>
              <template
                v-if="item.valid && !item.read && canMarkInboxRead"
              >
                <el-button
                  text
                  size="small"
                  :loading="marking === item.id"
                  :disabled="markingAll"
                  :data-testid="`notification-mark-read-${item.id}`"
                  @click="markRead(item)"
                >
                  标记已读
                </el-button>
              </template>
            </div>
          </li>
        </ul>
      </section>
    </template>
    <UiPermissionGate v-if="area === 'deliveries'" permission-key="platform.notification.delivery" operation="read">
      <section v-if="canReadDeliveries" class="panel" data-testid="notification-delivery-management">
        <div class="panel__header">
          <h2 class="panel__title">投递管理</h2>
          <UiPermissionGate permission-key="platform.notification.delivery" operation="create">
            <el-button v-if="canDispatch" type="primary" data-testid="notification-dispatch-open" @click="openDispatch">派发通知</el-button>
          </UiPermissionGate>
        </div>
        <SearchPanel :model-value="deliveryStatusDraft" :defaults="{ status: '' }" :loading="managedLoading" @query="queryDeliveries" @reset="queryDeliveries">
          <SearchField label="投递状态" prop="status">
            <el-select v-model="deliveryStatusDraft.status" clearable placeholder="全部状态">
              <el-option value="PENDING" label="待投递" /><el-option value="SENT" label="已发送" /><el-option value="FAILED" label="失败" />
            </el-select>
          </SearchField>
        </SearchPanel>
        <DataTable
          :columns="deliveryColumns" :rows="deliveryRows" :total="deliveryTotal" :page="deliveryPage" :page-size="deliveryPageSize"
          :loading="managedLoading" :error="managedError || null" :row-test-id="row => 'notification-delivery-' + row.id" empty-title="没有匹配的投递记录"
          @update:page="deliveryPage = $event; loadDeliveries()" @update:page-size="deliveryPageSize = $event; deliveryPage = 1; loadDeliveries()" @retry="loadDeliveries"
        >
          <template #cell-actions="{ row }">
            <UiPermissionGate permission-key="platform.notification.delivery" operation="update">
              <el-button
                v-if="canRetryDelivery && row.status !== 'SENT'" text :loading="retrying === row.id" :disabled="retrying !== null"
                :data-testid="'notification-delivery-retry-' + row.id" @click="retryDelivery(row as NotificationDelivery)"
              >
                重试投递
              </el-button>
            </UiPermissionGate>
          </template>
        </DataTable>
      </section>
    </UiPermissionGate>
    <UiPermissionGate v-if="area === 'templates'" permission-key="platform.notification.template" operation="read">
      <section v-if="canReadTemplates" class="panel" data-testid="notification-template-management">
        <div class="panel__header">
          <h2 class="panel__title">模板管理</h2>
          <UiPermissionGate permission-key="platform.notification.template" operation="create">
            <el-button v-if="canCreateTemplate" type="primary" data-testid="notification-template-open" @click="openTemplate">新建模板</el-button>
          </UiPermissionGate>
        </div>
        <DataTable
          :columns="templateColumns" :rows="templateRows" :total="templateTotal" :page="templatePage" :page-size="templatePageSize"
          :loading="managedLoading" :error="managedError || null" empty-title="没有通知模板"
          @update:page="templatePage = $event; loadTemplates()" @update:page-size="templatePageSize = $event; templatePage = 1; loadTemplates()" @retry="loadTemplates"
        />
      </section>
    </UiPermissionGate>
    <UiPermissionGate permission-key="platform.notification.template" operation="create">
      <FormDialog
        v-if="canCreateTemplate" v-model="templateOpen" title="新建通知模板" :confirm-loading="commandLoading" :submit-error="commandError"
        :dirty="templateDraft.code !== '' || templateDraft.subject !== '' || templateDraft.body !== ''" @confirm="saveTemplate"
      >
        <BusinessForm
          ref="templateForm" :model="templateDraft" :disabled="frozenCommand !== null" :rules="{
            code: [{ required: true, pattern: /^[A-Z][A-Z0-9_]{2,63}$/, message: '模板代码需为 3–64 位大写字母、数字或下划线，并以字母开头。' }],
            subject: [{ required: true, whitespace: true, max: 200, message: '请输入不超过 200 字的标题。' }],
            body: [{ required: true, whitespace: true, max: 10000, message: '请输入不超过 10000 字的正文。' }],
          }" @submit="saveTemplate"
        >
          <BusinessField label="模板代码" prop="code"><el-input v-model="templateDraft.code" maxlength="64" data-testid="notification-template-code" /></BusinessField>
          <BusinessField label="渠道" prop="channel"><el-select v-model="templateDraft.channel"><el-option value="IN_APP" label="站内" /><el-option value="EMAIL" label="邮件" /><el-option value="WECHAT_WORK" label="企业微信" /></el-select></BusinessField>
          <BusinessField label="标题" prop="subject"><el-input v-model="templateDraft.subject" maxlength="200" data-testid="notification-template-subject" /></BusinessField>
          <BusinessField label="正文" prop="body"><el-input v-model="templateDraft.body" type="textarea" :rows="5" maxlength="10000" data-testid="notification-template-body" /></BusinessField>
        </BusinessForm>
      </FormDialog>
    </UiPermissionGate>
    <UiPermissionGate permission-key="platform.notification.delivery" operation="create">
      <FormDialog
        v-if="canDispatch" v-model="dispatchOpen" title="派发通知" confirm-text="派发" :confirm-loading="commandLoading" :submit-error="commandError"
        :dirty="dispatchDraft.templateCode !== '' || dispatchDraft.recipientUserId !== null || dispatchDraft.variables.length > 0" @confirm="saveDispatch"
      >
        <BusinessForm
          ref="dispatchForm" :model="dispatchDraft" :disabled="frozenCommand !== null" :rules="{
            templateCode: [{ required: true, message: '请选择启用的通知模板。' }], recipientUserId: [{ required: true, message: '请选择收件账号。' }],
          }" @submit="saveDispatch"
        >
          <BusinessField label="模板" prop="templateCode" :help="canReadTemplates ? '' : '当前账号没有模板查看权限，请联系管理员。'">
            <el-select v-model="dispatchDraft.templateCode" :disabled="!canReadTemplates" :loading="pickerTemplateLoading" placeholder="选择启用模板" data-testid="notification-dispatch-template" @visible-change="loadPickerTemplates">
              <el-option v-for="item in pickerTemplates.filter(item => item.active)" :key="item.id" :value="item.code" :label="item.code + ' · ' + item.subject" />
              <template #footer><el-button v-if="pickerTemplatePage * 100 < pickerTemplateTotal" text :loading="pickerTemplateLoading" @click="loadPickerTemplates(true, true)">加载更多模板</el-button></template>
            </el-select>
          </BusinessField>
          <BusinessField label="收件账号" prop="recipientUserId" :help="session.can('iam.user.read') ? '' : '当前账号没有账号目录查看权限，请联系管理员。'">
            <el-select v-model="dispatchDraft.recipientUserId" filterable remote :remote-method="searchRecipients" :loading="recipientLoading" :disabled="!session.can('iam.user.read')" placeholder="搜索并选择账号" data-testid="notification-dispatch-recipient" @visible-change="openRecipients">
              <el-option v-for="item in recipients" :key="item.id" :value="item.id" :label="item.label" />
              <template #footer><el-button v-if="recipientPage * 100 < recipientTotal" text :loading="recipientLoading" @click="loadRecipients(recipientQuery, true)">加载更多账号</el-button></template>
            </el-select>
          </BusinessField>
          <template v-for="(variable, index) in dispatchDraft.variables" :key="index">
            <BusinessField :label="'变量名称 ' + (index + 1)"><el-input v-model="variable.name" maxlength="64" /></BusinessField>
            <BusinessField :label="'变量值 ' + (index + 1)"><el-input v-model="variable.value" /><el-button text @click="dispatchDraft.variables.splice(index, 1)">移除此变量</el-button></BusinessField>
          </template>
          <BusinessField label="通知变量"><el-button :disabled="frozenCommand !== null" plain @click="dispatchDraft.variables.push({ name: '', value: '' })">添加变量</el-button></BusinessField>
        </BusinessForm>
      </FormDialog>
    </UiPermissionGate>
  </PageShell>
</template>

<style scoped>
.notification-areas { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.notification-filter-group {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
  padding: 3px;
  background: var(--color-canvas);
  border: 1px solid var(--color-line);
  border-radius: 8px;
}
.notification-filter-label {
  padding: 0 7px;
  color: var(--color-ink-muted);
  font-size: 11px;
}
.notification-tab {
  border-radius: 6px;
}
.notification-tab--active {
  font-weight: 650;
}
.notification-preference {
  padding-top: 0;
}
.notification-list {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0;
  margin: 0;
  list-style: none;
}
.notification-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 13px 16px;
  border-top: 1px solid var(--color-line);
}
.notification-row--unread {
  background: #f9fcfd;
}
.notification-row__main {
  flex: 1 1 380px;
  min-width: 260px;
}
.notification-row__heading {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  align-items: center;
  font-size: 13px;
}
.notification-row__heading time {
  color: var(--color-ink-muted);
  font-size: 11px;
}
.notification-row__summary {
  margin: 5px 0 0;
  color: var(--color-ink-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.notification-row__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.notification-link {
  color: var(--color-brand);
  font-size: 12px;
  text-decoration: none;
}
.notification-link:hover,
.notification-link:focus-visible {
  text-decoration: underline;
}
.notification-link--button {
  height: auto;
  padding: 0;
}
.plain-chip--warning {
  color: #8a5a00;
  background: #fff6e5;
  border-color: #ead49f;
}
.plain-chip--muted {
  color: var(--color-ink-muted);
}
.inline-warning {
  padding: 9px 12px;
  color: #8a5a00;
  font-size: 12px;
  background: #fff6e5;
  border: 1px solid #ead49f;
  border-radius: 7px;
}
</style>
