<script setup lang="ts">
import { computed } from 'vue'
import { useSessionStore } from '@/stores/session'

const props = defineProps<{
  capability?: string
  pageCode?: string
  actionKey?: string
  allowedActions?: readonly string[]
}>()
const session = useSessionStore()
const allowed = computed(() => {
  if (props.actionKey) {
    return session.canAction(props.pageCode ?? '', props.actionKey, props.allowedActions)
  }
  return session.can(props.capability)
})
</script>

<template>
  <slot v-if="allowed" />
  <slot v-else name="fallback" />
</template>
