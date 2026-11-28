<script setup lang="ts">
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import { computed } from 'vue'
import { formatBusinessDate } from '@/utils/format'
import { formatMinutes, type TimeoffBalancesResult } from '../api'

/**
 * TIMEOFF balance projection. The backend derives the balance from TIMEOFF
 * settlements; this panel never invents an opening, usage or expiry row.
 */
const props = defineProps<{
  timeoff: TimeoffBalancesResult | null
  canRead: boolean
}>()

const TIMEOFF_COLUMNS: DataTableColumn[] = [
  { key: 'businessDate', label: '业务日期', width: '120px' },
  { key: 'kind', label: '流水类型', width: '100px' },
  { key: 'minutes', label: '分钟', width: '100px' },
  { key: 'reason', label: '原因', minWidth: '180px' },
  { key: 'expiry', label: '到期日', width: '120px' },
  { key: 'recordedAt', label: '记录时间', minWidth: '180px' },
]

const items = computed(() => props.timeoff?.items ?? [])
const available = computed(() => props.timeoff?.availableMinutes ?? 0)
</script>

<template>
  <section class="overtime-timeoff-panel" data-testid="overtime-panel-timeoff" aria-labelledby="overtime-timeoff-title">
    <header class="overtime-timeoff-panel__header">
      <div>
        <h2 id="overtime-timeoff-title">调休余额</h2>
        <p>额度仅来自已确认加班记录的 TIMEOFF 结算；服务端没有余额表，也不把工资折算计入调休。</p>
      </div>
      <span class="overtime-timeoff-panel__badge">{{ props.timeoff?.settlementCount ?? 0 }} 笔</span>
    </header>

    <p v-if="!props.canRead" class="overtime-timeoff-panel__empty" role="status">
      当前账号没有 <code>time.timeoff.read</code> 权限。
    </p>
    <template v-else>
      <dl class="overtime-timeoff-panel__summary">
        <div>
          <dt>可用调休</dt>
          <dd data-testid="overtime-timeoff-available">{{ formatMinutes(available) }}</dd>
        </div>
        <div>
          <dt>流水笔数</dt>
          <dd>{{ props.timeoff?.settlementCount ?? 0 }}</dd>
        </div>
        <div>
          <dt>截至业务日期</dt>
          <dd>{{ props.timeoff?.asOf || '—' }}</dd>
        </div>
      </dl>

      <p v-if="items.length === 0" class="overtime-timeoff-panel__empty" data-testid="overtime-timeoff-empty" role="status">
        暂无调休结算流水。确认加班后选择“调休”结算即可产生一笔真实流水。
      </p>
      <DataTable
        v-else
        :columns="TIMEOFF_COLUMNS"
        :rows="items as unknown as Array<Record<string, unknown>>"
        :total="items.length"
        :page="1"
        :page-size="Math.max(1, items.length)"
        row-key="settlementId"
        :row-test-id="(row) => `overtime-timeoff-row-${String(row.settlementId)}`"
        data-testid="overtime-timeoff-table"
        empty-title="暂无调休结算流水"
      >
        <template #cell-businessDate="{ row }">
          {{ row.businessDate !== null ? formatBusinessDate(String(row.businessDate)) : '—' }}
        </template>
        <template #cell-kind>获取</template>
        <template #cell-minutes="{ row }"><span class="mono">+{{ formatMinutes(Number(row.minutes)) }}</span></template>
        <template #cell-reason="{ row }">{{ row.reason }}</template>
        <template #cell-expiry>服务端未返回</template>
        <template #cell-recordedAt="{ row }">{{ row.recordedAt ?? '—' }}</template>
      </DataTable>
    </template>
  </section>
</template>

<style scoped>
.overtime-timeoff-panel {
  display: grid;
  gap: 12px;
  padding: 16px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
}

.overtime-timeoff-panel__header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
}

.overtime-timeoff-panel__header h2 {
  margin: 0;
  font-size: 16px;
}

.overtime-timeoff-panel__header p {
  margin: 4px 0 0;
  color: #64748b;
  font-size: 11.5px;
}

.overtime-timeoff-panel__badge {
  padding: 3px 8px;
  color: #1d4ed8;
  font-size: 11px;
  background: #eff6ff;
  border-radius: 999px;
}

.overtime-timeoff-panel__summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
  margin: 0;
  padding: 12px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
}

.overtime-timeoff-panel__summary dt {
  color: #64748b;
  font-size: 10.5px;
}

.overtime-timeoff-panel__summary dd {
  margin: 3px 0 0;
  color: #0f172a;
  font-size: 15px;
}

.overtime-timeoff-panel__empty {
  margin: 0;
  padding: 14px;
  color: #64748b;
  font-size: 12px;
  background: #f8fafc;
  border-radius: 7px;
}

.mono {
  font-family: ui-monospace, monospace;
}
</style>
