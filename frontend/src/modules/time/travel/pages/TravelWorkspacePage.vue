<script setup lang="ts">
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import TravelApprovalPanel from '../components/TravelApprovalPanel.vue'
import TravelExpensesPanel from '../components/TravelExpensesPanel.vue'
import TravelPoliciesPanel from '../components/TravelPoliciesPanel.vue'
import TravelReportPanel from '../components/TravelReportPanel.vue'
import TravelRequestsPanel from '../components/TravelRequestsPanel.vue'
import PageShell from '@/shared/ui/PageShell.vue'
import WorkspaceTabs from '@/shared/ui/WorkspaceTabs.vue'

defineOptions({ name: 'TravelWorkspacePage' })

type TravelTab = 'requests' | 'policies' | 'approval' | 'reports' | 'expenses'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const canRead = computed(() => session.can('time.travel.read'))
const canRequest = computed(() => session.can('time.travel.request'))
const canApprove = computed(() => session.can('time.travel.approve'))
const canPolicyRead = computed(() => session.can('time.travel.policy.read'))
const canPolicyManage = computed(() => session.can('time.travel.policy.manage'))
const canExpense = computed(() => session.can('time.travel.expense'))
const canExpenseManage = computed(() => session.can('time.travel.expense.manage'))
const canReport = computed(() => session.can('time.travel.read'))

const VALID_TABS: TravelTab[] = ['requests', 'policies', 'approval', 'reports', 'expenses']

const tab = ref<TravelTab>('requests')
const message = ref('')
const detailTravelId = ref<number | null>(null)

const availableTabs = computed(() => {
  const tabs: TravelTab[] = []
  if (canRead.value) tabs.push('requests')
  if (session.uiCan('time.travel', 'publish') && canPolicyRead.value) tabs.push('policies')
  if (session.uiCan('time.travel', 'approve') && canApprove.value) tabs.push('approval')
  if (canReport.value) tabs.push('reports')
  if (canExpense.value) tabs.push('expenses')
  return tabs
})

const tabMeta: Record<TravelTab, { label: string; testId: string }> = {
  requests: { label: '出差台账', testId: 'travel-tab-requests' },
  policies: { label: '差旅政策', testId: 'travel-tab-policies' },
  approval: { label: '出差审批', testId: 'travel-tab-approval' },
  reports: { label: '出差统计', testId: 'travel-tab-reports' },
  expenses: { label: '费用交接', testId: 'travel-tab-expenses' },
}

function parseTab(value: unknown): TravelTab {
  const raw = Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '')
  if (raw === 'summary') return 'requests'
  return VALID_TABS.includes(raw as TravelTab) ? (raw as TravelTab) : 'requests'
}

function parseTravelId(value: unknown): number | null {
  const raw = Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '')
  if (!/^\d+$/.test(raw)) return null
  const parsed = Number(raw)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

function syncFromRoute(): void {
  const requested = parseTab(route.query.tab)
  tab.value = availableTabs.value.includes(requested) ? requested : 'requests'
  detailTravelId.value = parseTravelId(route.query.travel_id)
}

function selectTab(next: TravelTab): void {
  if (!availableTabs.value.includes(next)) return
  tab.value = next
  message.value = ''
  void router.replace({
    path: route.path,
    query: {
      tab: next,
      ...(detailTravelId.value !== null ? { travel_id: String(detailTravelId.value) } : {}),
    },
  })
}

function onSuccess(text: string): void {
  message.value = text
}

function openTravelFromReport(travelId: number): void {
  if (!canRead.value || travelId <= 0) return
  detailTravelId.value = travelId
  tab.value = 'requests'
  void router.replace({ path: route.path, query: { tab: 'requests', travel_id: String(travelId) } })
}

function clearDetailTravelId(): void {
  if (detailTravelId.value === null) return
  detailTravelId.value = null
  const query = { ...route.query }
  delete query.travel_id
  void router.replace({ path: route.path, query })
}

watch(
  () => [route.query.tab, route.query.travel_id, availableTabs.value.join(',')] as const,
  () => syncFromRoute(),
  { immediate: true },
)
</script>

<template>
  <UiPermissionGate permission-key="time.travel" operation="read">
    <PageShell
      title="出差工作台"
      description="申请、审批、政策、台账、统计与费用统一入口；审批只由真实 Workflow 待办完成，考勤仅接收已批准行程的日期关联。"
      data-page="travel"
      data-testid="travel-workspace"
    >
      <template #actions>
        <span v-if="detailTravelId !== null" class="travel-workspace__detail-flag" data-testid="travel-detail-query">
          明细细单 #{{ detailTravelId }}
          <el-button link type="primary" size="small" @click="clearDetailTravelId">清除</el-button>
        </span>
      </template>

      <section v-if="!canRead" class="travel-workspace__state" data-testid="travel-forbidden" role="status">
        <h2>无权查看出差</h2>
        <p>当前账号没有 <code>time.travel.read</code> 权限。请通过角色授权申请后重试。</p>
      </section>

      <template v-else>
        <p v-if="message" class="travel-workspace__success" role="status" data-testid="travel-success">{{ message }}</p>

        <WorkspaceTabs
          :model-value="tab"
          :tabs="availableTabs.map((key) => ({ key, label: tabMeta[key].label }))"
          data-testid="travel-tabs"
          @update:model-value="(next) => selectTab(next as TravelTab)"
        />

        <TravelRequestsPanel
          v-if="tab === 'requests'"
          mode="requests"
          :can-request="session.uiCan('time.travel', 'create') && canRequest"
          :can-change="session.uiCan('time.travel', 'update') && canRequest"
          :can-cancel="session.uiCan('time.travel', 'update') && canRequest"
          :open-travel-id="detailTravelId"
          @success="onSuccess"
          @detail-closed="clearDetailTravelId"
        />
        <TravelPoliciesPanel v-else-if="tab === 'policies'" :can-publish="session.uiCan('time.travel', 'publish') && canPolicyManage" @success="onSuccess" />
        <TravelApprovalPanel v-else-if="tab === 'approval'" @success="onSuccess" />
        <TravelReportPanel v-else-if="tab === 'reports'" @success="onSuccess" @open-travel="openTravelFromReport" />
        <TravelExpensesPanel v-else-if="tab === 'expenses'" :can-submit="session.uiCan('time.travel', 'update') && canExpenseManage" @success="onSuccess" />
      </template>
    </PageShell>
  </UiPermissionGate>
</template>

<style scoped>
.travel-workspace__state { padding: 18px; background: var(--v25-surface); border: 1px solid var(--v25-border); border-radius: var(--v25-radius-card); }
.travel-workspace__state h2 { margin: 0 0 4px; font-size: 16px; }
.travel-workspace__state p { margin: 0; color: var(--v25-text-muted); font-size: 12px; }
.travel-workspace__success { margin: 0; padding: 9px 12px; color: var(--v25-success); font-size: 12px; background: var(--v25-success-soft); border: 1px solid var(--v25-border); border-radius: var(--v25-radius-card); }
.travel-workspace__detail-flag { display: inline-flex; gap: 6px; align-items: center; padding: 5px 9px; color: var(--v25-primary); font-size: 11px; background: var(--v25-primary-soft); border: 1px solid var(--v25-border); border-radius: 999px; }
</style>
