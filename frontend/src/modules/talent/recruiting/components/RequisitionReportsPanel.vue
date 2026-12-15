<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ApiError } from '@/api/errors'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { listRecruitmentReports, type RecruitmentReportRow } from '../api'

const rows = ref<RecruitmentReportRow[]>([])
const loading = ref(false)
const error = ref('')

const columns: DataTableColumn[] = [
  { key: 'requisition', label: '需求', minWidth: '220px' },
  { key: 'headcount', label: '编制', width: '80px' },
  { key: 'candidateCount', label: '候选人', width: '90px' },
  { key: 'interviewCount', label: '面试', width: '80px' },
  { key: 'offerCount', label: 'Offer', width: '80px' },
  { key: 'acceptedOffers', label: '已接受', width: '90px' },
  { key: 'hiredCount', label: '已入职', width: '90px' },
  { key: 'fillRate', label: '填补率', width: '100px' },
  { key: 'timeToHire', label: '招聘时长', width: '110px' },
]

const tableRows = () => rows.value.map((row) => ({
  ...row,
  id: row.requisitionId,
  requisition: `${row.requisitionNo} · ${row.title}`,
  fillRate: `${(row.fillRateBps / 100).toFixed(2)}%`,
  timeToHire: row.timeToHireDays === null ? '—' : `${row.timeToHireDays} 天`,
}))

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    rows.value = await listRecruitmentReports()
  } catch (failure) {
    rows.value = []
    error.value = failure instanceof ApiError && failure.message !== '' ? failure.message : '招聘统计加载失败。'
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section data-testid="requisition-tab-reports">
    <h3>招聘统计</h3>
    <p class="panel-muted">统计口径来自服务端招聘事实；完整招聘转化报表在报表中心“招聘”类型查看。</p>
    <a href="/reports?report=RECRUITMENT_FUNNEL" data-testid="requisition-reports-link">打开报表中心 · 招聘漏斗</a>
    <p v-if="loading" class="panel-muted">正在加载招聘统计。</p>
    <p v-else-if="error !== ''" class="panel-error" role="alert">{{ error }}</p>
    <p v-else-if="rows.length === 0" class="panel-muted">还没有招聘需求，统计没有可展示的数据。</p>
    <DataTable
      v-else
      :columns="columns"
      :rows="tableRows() as unknown as Array<Record<string, unknown>>"
      :total="rows.length"
      :page="1"
      :page-size="Math.max(1, rows.length)"
      row-key="id"
      data-testid="requisition-reports-table"
      empty-title="还没有招聘需求"
    />
  </section>
</template>

<style scoped>
.panel-muted { color: #64748b; font-size: 12px; }
.panel-error { color: #b91c1c; font-size: 12px; }
</style>
