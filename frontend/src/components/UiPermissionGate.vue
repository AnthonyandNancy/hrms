<script setup lang="ts">
import { computed } from 'vue'
import { useSessionStore } from '@/stores/session'

const props = defineProps<{
  permissionKey: string
  operation: string
}>()

const session = useSessionStore()
const allowed = computed(() => session.uiCan(props.permissionKey, props.operation))
</script>

<template>
  <slot v-if="allowed" />
  <slot v-else name="fallback" />
</template>
