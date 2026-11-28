<script setup lang="ts">
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import EmptyState from '@/components/EmptyState.vue'
import type { AttendanceDevice } from '../api'

const props = defineProps<{
  devices: AttendanceDevice[]
}>()

const columns: DataTableColumn[] = [
  { key: 'code', label: '设备编码', width: '140px' },
  { key: 'name', label: '名称', minWidth: '140px' },
  { key: 'adapter', label: '适配器', width: '120px' },
  { key: 'health', label: '健康', width: '100px' },
  { key: 'lastSeenAt', label: '最近心跳', minWidth: '180px' },
  { key: 'active', label: '启用', width: '80px' },
]

function healthLabel(health: string): string {
  const labels: Record<string, string> = {
    ONLINE: '在线',
    DEGRADED: '降级',
    OFFLINE: '离线',
    UNKNOWN: '未知',
  }
  return labels[health] ?? health
}
</script>

<template>
  <section class="attendance-devices" data-testid="attendance-devices-tab" aria-labelledby="attendance-devices-title">
    <header class="attendance-devices__header">
      <div>
        <h2 id="attendance-devices-title">设备对接</h2>
        <p class="muted">设备健康由适配器流水回报；页面只读真实行，不写入或伪造设备状态。</p>
      </div>
      <span class="attendance-devices__count">{{ props.devices.length }} 台</span>
    </header>

    <EmptyState
      v-if="props.devices.length === 0"
      title="暂无已配置的考勤设备"
      description="服务端未返回真实设备行。该 Tab 默认隐藏；接入适配器并产生设备记录后才会出现。"
    />

    <DataTable
      v-else
      :columns="columns"
      :rows="props.devices as unknown as Array<Record<string, unknown>>"
      :total="props.devices.length"
      :page="1"
      :page-size="Math.max(1, props.devices.length)"
      row-key="id"
      :row-test-id="(row) => `attendance-device-${String(row.id)}`"
      data-testid="attendance-device-table"
      empty-title="暂无已配置的考勤设备"
    >
      <template #cell-code="{ row }"><span class="mono">{{ row.code }}</span></template>
      <template #cell-health="{ row }">
        <span class="attendance-devices__health" :class="`attendance-devices__health--${String(row.health).toLowerCase()}`">
          {{ healthLabel(String(row.health)) }}
        </span>
      </template>
      <template #cell-lastSeenAt="{ row }">{{ row.lastSeenAt ?? '——' }}</template>
      <template #cell-active="{ row }">{{ row.active ? '是' : '否' }}</template>
    </DataTable>

    <p class="attendance-devices__hint">设备配置与健康状态没有 HTTP 写接口；如需接入，请由运维通过设备适配器流程处理。</p>
  </section>
</template>

<style scoped>
.attendance-devices {
  background: #fff;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.attendance-devices__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-line);
}

.attendance-devices__header h2 {
  font-size: 15px;
}

.attendance-devices__header p {
  margin-top: 3px;
  font-size: 11.5px;
}

.attendance-devices__count {
  padding: 3px 8px;
  color: var(--color-ink-muted);
  font-size: 11px;
  background: #f5f8f7;
  border-radius: 999px;
}

.attendance-devices__health {
  padding: 2px 7px;
  font-size: 10.5px;
  border-radius: 999px;
}

.attendance-devices__health--online {
  color: #1f6b3a;
  background: #eef8f1;
}

.attendance-devices__health--degraded {
  color: #8f5b00;
  background: #fff5df;
}

.attendance-devices__health--offline {
  color: #9f1c12;
  background: #feecea;
}

.attendance-devices__health--unknown {
  color: var(--color-ink-muted);
  background: #f5f8f7;
}

.attendance-devices__hint {
  padding: 9px 16px;
  color: var(--color-ink-muted);
  font-size: 11px;
}
</style>
