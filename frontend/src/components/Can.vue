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
  const hasActionIdentity = props.pageCode !== undefined
    || props.actionKey !== undefined
    || props.allowedActions !== undefined
  if (hasActionIdentity) {
    if (!props.pageCode || !props.actionKey) return false
    return session.canAction(props.pageCode, props.actionKey, props.allowedActions)
  }
  if (!props.capability) return false
  return session.can(props.capability)
})
</script>

<template>
  <slot v-if="allowed" />
  <slot v-else name="fallback" />
</template>
