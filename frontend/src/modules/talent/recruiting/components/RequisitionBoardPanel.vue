<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ApiError } from '@/api/errors'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { listRecruitmentBoard, requisitionStatusLabel, type RecruitmentBoardRow } from '../api'

const rows = ref<RecruitmentBoardRow[]>([])
const loading = ref(false)
const error = ref('')

const columns: DataTableColumn[] = [
  { key: 'requisition', label: '需求', minWidth: '220px' },
  { key: 'statusLabel', label: '状态', width: '100px' },
  { key: 'headcount', label: '编制', width: '80px' },
  { key: 'candidateCount', label: '候选人', width: '90px' },
  { key: 'interviewCount', label: '面试', width: '80px' },
  { key: 'offerCount', label: 'Offer', width: '80px' },
  { key: 'hiredCount', label: '已入职', width: '90px' },
  { key: 'vacancyCount', label: '缺口', width: '80px' },
]

const tableRows = () => rows.value.map((row) => ({
  ...row,
  id: row.requisitionId,
  requisition: `${row.requisitionNo} · ${row.title}`,
  statusLabel: requisitionStatusLabel(row.status),
}))

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    rows.value = await listRecruitmentBoard()
  } catch (failure) {
    rows.value = []
    error.value = failure instanceof ApiError && failure.message !== '' ? failure.message : '招聘进度看板加载失败。'
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section data-testid="requisition-tab-board">
    <h3>招聘进度看板</h3>
    <p v-if="loading" class="panel-muted">正在加载招聘进度。</p>
    <p v-else-if="error !== ''" class="panel-error" role="alert">{{ error }}</p>
    <p v-else-if="rows.length === 0" class="panel-muted">还没有招聘需求，看板没有可展示的数据。</p>
    <DataTable
      v-else
      :columns="columns"
      :rows="tableRows() as unknown as Array<Record<string, unknown>>"
      :total="rows.length"
      :page="1"
      :page-size="Math.max(1, rows.length)"
      row-key="id"
      data-testid="requisition-board-table"
      empty-title="还没有招聘需求"
    />
  </section>
</template>

<style scoped>
.panel-muted { color: #64748b; font-size: 12px; }
.panel-error { color: #b91c1c; font-size: 12px; }
</style>
