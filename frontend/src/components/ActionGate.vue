<script setup lang="ts">
import { computed } from 'vue'
import Can from '@/components/Can.vue'

const props = withDefaults(
  defineProps<{
    capability?: string
    pageCode?: string
    actionKey?: string
    allowedActions?: readonly string[]
    mode?: 'default' | 'disable'
  }>(),
  { mode: 'default' },
)

const deniedLabel = computed(() => {
  if (props.actionKey) return `缺少动作权限 ${props.actionKey}`
  if (props.pageCode !== undefined || props.allowedActions !== undefined) {
    return '缺少完整的页面动作标识'
  }
  return props.capability ? `缺少动作能力 ${props.capability}` : '未提供可用的页面动作标识'
})
</script>

<template>
  <Can
    :capability="capability"
    :page-code="pageCode"
    :action-key="actionKey"
    :allowed-actions="allowedActions"
  >
    <slot />
    <template #fallback>
      <span
        v-if="mode === 'disable'"
        class="action-gate__denied"
        role="note"
      >{{ deniedLabel }}</span>
      <slot v-else name="fallback" />
    </template>
  </Can>
</template>

<style scoped>
.action-gate__denied {
  color: var(--color-ink-muted);
  font-size: 12px;
}
</style>
