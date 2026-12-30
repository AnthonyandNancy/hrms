<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { errorCopy } from '@/api/errors'
import { resourceGet } from '@/api/resourceClient'
import { useSessionStore } from '@/stores/session'
import {
  createReportSubscription,
  deleteReportSubscription,
  listReportSubscriptions,
  listSubscriptionHistory,
  retrySubscriptionExecution,
  updateReportSubscription,
  type ReportDefinition,
  type ReportSubscription,
  type ReportSubscriptionHistoryItem,
} from '../api'
import { formatDateTimeInTimezone } from '@/utils/format'

const props = defineProps<{ definitions: ReportDefinition[] }>()
const session = useSessionStore()
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const subscriptions = ref<ReportSubscription[]>([])
const history = ref<ReportSubscriptionHistoryItem[]>([])
const draft = reactive({ definitionCode: '', recipientUserId: null as number | null, frequency: 'MONTHLY' })
const users = ref<Array<{ id: number; label: string }>>([])
const canManage = computed(() => session.can('reporting.subscription.manage'))
const canRead = computed(() => session.can('reporting.report.read'))

const subscriptionColumns: DataTableColumn[] = [
  { key: 'definitionCode', label: '报表', minWidth: '160px' },
  { key: 'frequencyLabel', label: '周期', width: '90px' },
  { key: 'stateLabel', label: '状态', width: '90px' },
  { key: 'nextRun', label: '下次计划', minWidth: '165px' },
  { key: 'actions', label: '操作', width: '170px' },
]
const historyColumns: DataTableColumn[] = [
  { key: 'scheduled', label: '原计划', minWidth: '165px' },
  { key: 'statusLabel', label: '结果', width: '130px' },
  { key: 'detail', label: '说明', minWidth: '220px' },
  { key: 'actions', label: '操作', width: '100px' },
]
const subscriptionRows = computed(() => subscriptions.value.map(row => ({
  ...row,
  frequencyLabel: ({ DAILY: '每日', WEEKLY: '每周', MONTHLY: '每月', QUARTERLY: '每季度' })[row.frequency] ?? row.frequency,
  stateLabel: row.active ? '启用' : '暂停',
  nextRun: row.nextRunAt === null ? '—' : formatDateTimeInTimezone(row.nextRunAt),
})))
const historyRows = computed(() => history.value.map(row => ({
  ...row,
  scheduled: row.kind === 'SKIPPED' ? formatDateTimeInTimezone(row.scheduledFor) : formatDateTimeInTimezone(row.scheduledFor),
  statusLabel: row.kind === 'SKIPPED'
    ? '因中断跳过'
    : ({
        COMPLETED: row.resultKind === 'EMPTY' ? '成功（无数据）' : '成功',
        FAILED: row.failureReason === 'RECIPIENT_NOT_AUTHORIZED' ? '权限不足' : '失败',
        WAITING_RETRY: '等待重试',
        CANCELLED: '已取消',
        RUNNING: '执行中',
        QUEUED: '等待执行',
      })[row.status] ?? row.status,
  detail: row.kind === 'SKIPPED'
    ? `${row.occurrences ?? 0} 次计划因系统中断未执行`
    : (row.failureReason ?? (row.notificationState === 'FAILED' ? '报表已生成，站内通知失败' : '按接收人当前权限查看')),
})))

function key(): string {
  return globalThis.crypto?.randomUUID?.() ?? `subscription-${Date.now()}-${Math.random()}`
}

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const [owned, recipientHistory] = await Promise.all([
      canManage.value ? listReportSubscriptions() : Promise.resolve([]),
      canRead.value ? listSubscriptionHistory() : Promise.resolve([]),
    ])
    subscriptions.value = owned
    history.value = recipientHistory
  } catch (reason) {
    error.value = errorCopy(reason)
  } finally {
    loading.value = false
  }
}

async function searchRecipients(query: string): Promise<void> {
  if (!session.can('iam.user.read')) return
  try {
    const raw = await resourceGet<unknown>('/v1/users', { q: query, status: 'ACTIVE', page: 1, page_size: 30 })
    const items = raw !== null && typeof raw === 'object' && Array.isArray((raw as { items?: unknown[] }).items)
      ? (raw as { items: Array<Record<string, unknown>> }).items
      : []
    users.value = items.map((row) => ({
      id: Number(row.id),
      label: String(row.display_name ?? row.username ?? `账号 #${row.id}`),
    })).filter(row => Number.isSafeInteger(row.id) && row.id > 0)
  } catch (reason) {
    error.value = errorCopy(reason)
  }
}

async function create(): Promise<void> {
  if (!canManage.value || saving.value || draft.definitionCode === '' || draft.recipientUserId === null) return
  saving.value = true
  error.value = ''
  try {
    await createReportSubscription({ ...draft, filters: {} }, key())
    draft.definitionCode = ''
    await load()
  } catch (reason) {
    error.value = errorCopy(reason)
  } finally {
    saving.value = false
  }
}

async function toggle(row: ReportSubscription): Promise<void> {
  await updateReportSubscription(row.id, { active: !row.active }, key())
  await load()
}

async function remove(row: ReportSubscription): Promise<void> {
  await deleteReportSubscription(row.id, key())
  await load()
}

async function retry(row: ReportSubscriptionHistoryItem): Promise<void> {
  if (row.kind !== 'EXECUTION') return
  try {
    await retrySubscriptionExecution(row.id, key())
    ElMessage.success('已提交重试，请查看最新状态。')
    await load()
  } catch (reason) {
    error.value = errorCopy(reason)
  }
}

onMounted(() => void load())
</script>

<template>
  <section class="panel" data-testid="subscription-workspace">
    <div class="panel__header">
      <div>
        <h2 class="panel__title">报表订阅</h2>
        <p class="panel__subtitle">按公司本地日历运行；查看时继续使用你当前的数据权限。</p>
      </div>
    </div>
    <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon />

    <template v-if="canManage">
      <div class="subscription-create">
        <el-select v-model="draft.definitionCode" placeholder="选择报表">
          <el-option v-for="item in props.definitions" :key="item.code" :label="item.name" :value="item.code" />
        </el-select>
        <el-select v-model="draft.recipientUserId" filterable remote :remote-method="searchRecipients" placeholder="选择接收账号">
          <el-option v-for="item in users" :key="item.id" :label="item.label" :value="item.id" />
        </el-select>
        <el-select v-model="draft.frequency">
          <el-option value="DAILY" label="每日" /><el-option value="WEEKLY" label="每周" />
          <el-option value="MONTHLY" label="每月" /><el-option value="QUARTERLY" label="每季度" />
        </el-select>
        <el-button type="primary" :loading="saving" :disabled="draft.definitionCode === '' || draft.recipientUserId === null" @click="create">创建订阅</el-button>
      </div>
      <DataTable :columns="subscriptionColumns" :rows="subscriptionRows" :total="subscriptionRows.length" :page="1" :page-size="100" :loading="loading" empty-title="还没有报表订阅">
        <template #cell-actions="{ row }">
          <el-button text @click="toggle(row as ReportSubscription)">{{ row.active ? '暂停' : '恢复' }}</el-button>
          <el-button text @click="remove(row as ReportSubscription)">删除</el-button>
        </template>
      </DataTable>
    </template>

    <template v-if="canRead">
      <h3>我的执行历史</h3>
      <DataTable :columns="historyColumns" :rows="historyRows" :total="historyRows.length" :page="1" :page-size="100" :loading="loading" empty-title="还没有订阅执行记录">
        <template #cell-actions="{ row }">
          <el-button v-if="row.kind === 'EXECUTION' && (row.status === 'FAILED' || row.notificationState === 'FAILED')" text @click="retry(row as ReportSubscriptionHistoryItem)">重试</el-button>
        </template>
      </DataTable>
    </template>
  </section>
</template>

<style scoped>
.subscription-create { display: flex; flex-wrap: wrap; gap: 8px; padding: 12px 16px; }
.subscription-create .el-select { width: 190px; }
h3 { padding: 16px 16px 0; margin: 0; font-size: 14px; }
</style>
