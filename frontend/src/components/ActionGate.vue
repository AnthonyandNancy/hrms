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

const deniedLabel = computed(() =>
  props.actionKey
    ? `缺少动作权限 ${props.actionKey}`
    : `缺少动作能力 ${props.capability ?? ''}`,
)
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
