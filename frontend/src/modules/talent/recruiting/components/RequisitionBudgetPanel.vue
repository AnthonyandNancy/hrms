<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ApiError } from '@/api/errors'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { formatMoney } from '@/utils/format'
import { listRecruitmentBudget, type RecruitmentBudgetRow } from '../api'

const rows = ref<RecruitmentBudgetRow[]>([])
const loading = ref(false)
const error = ref('')

const columns: DataTableColumn[] = [
  { key: 'requisition', label: '需求', minWidth: '220px' },
  { key: 'headcount', label: '编制', width: '80px' },
  { key: 'budget', label: '预算', minWidth: '120px' },
  { key: 'committedOffer', label: '已承诺 Offer', minWidth: '130px' },
  { key: 'budgetVariance', label: '差异', minWidth: '120px' },
  { key: 'filledHeadcount', label: '已入职', width: '90px' },
  { key: 'vacancyCount', label: '缺口', width: '80px' },
]

const tableRows = () => rows.value.map((row) => ({
  ...row,
  id: row.requisitionId,
  requisition: `${row.requisitionNo} · ${row.title}`,
  budget: row.budgetMinor === null ? '未设置' : formatMoney(row.budgetMinor),
  committedOffer: formatMoney(row.committedOfferMinor),
  budgetVariance: row.budgetVarianceMinor === null ? '—' : formatMoney(row.budgetVarianceMinor),
}))

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    rows.value = await listRecruitmentBudget()
  } catch (failure) {
    rows.value = []
    error.value = failure instanceof ApiError && failure.message !== '' ? failure.message : '招聘预算加载失败。'
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section data-testid="requisition-tab-budget">
    <h3>预算与编制</h3>
    <p v-if="loading" class="panel-muted">正在加载预算与编制。</p>
    <p v-else-if="error !== ''" class="panel-error" role="alert">{{ error }}</p>
    <p v-else-if="rows.length === 0" class="panel-muted">还没有招聘需求，预算没有可展示的数据。</p>
    <DataTable
      v-else
      :columns="columns"
      :rows="tableRows() as unknown as Array<Record<string, unknown>>"
      :total="rows.length"
      :page="1"
      :page-size="Math.max(1, rows.length)"
      row-key="id"
      data-testid="requisition-budget-table"
      empty-title="还没有招聘需求"
    />
  </section>
</template>

<style scoped>
.panel-muted { color: #64748b; font-size: 12px; }
.panel-error { color: #b91c1c; font-size: 12px; }
</style>
