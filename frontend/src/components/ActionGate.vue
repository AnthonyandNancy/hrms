<script setup lang="ts">
import { computed } from 'vue'
import { useSessionStore } from '@/stores/session'
import { UI_PERMISSION_KEYS_BY_PAGE } from '@/authorization/uiBusinessPermissionCatalog'

const props = withDefaults(
  defineProps<{
    capability?: string
    pageCode?: string
    actionKey?: string
    allowedActions?: readonly string[]
    mode?: 'default' | 'disable'
    /** UI business operation this control performs; defaults to 'update'. */
    uiOperation?: string
  }>(),
  { mode: 'default', uiOperation: 'update' },
)

const session = useSessionStore()

/**
 * Both dimensions are required and neither is inferable from the other:
 * `page_actions` is compiled from capabilities alone, while the UI business
 * grant is an independent decision (AGENTS.md rule 20). Checking only the
 * action key lets a read-only operator see controls the backend rejects.
 */
const allowed = computed(() => {
  const hasActionIdentity =
    props.pageCode !== undefined || props.actionKey !== undefined || props.allowedActions !== undefined

  const capabilityOk = hasActionIdentity
    ? Boolean(props.pageCode && props.actionKey) &&
      session.canAction(props.pageCode!, props.actionKey!, props.allowedActions)
    : Boolean(props.capability) && session.can(props.capability)

  if (!capabilityOk) return false

  const pageCode = props.pageCode?.trim() ?? ''
  const keys = UI_PERMISSION_KEYS_BY_PAGE[pageCode]
  if (keys === undefined || keys.length === 0) return true

  // A canonical UI projection is authoritative once loaded. Only fall
  // back to the capability decision when no projection exists at all,
  // mirroring canPage()'s convention so fixtures without a projection work.
  if (session.uiBusinessPermissions.length === 0) return true
  return keys.some((key) => session.uiCan(key, props.uiOperation))
})

const deniedLabel = computed(() => {
  if (props.actionKey) return `缺少动作权限 ${props.actionKey}`
  if (props.pageCode !== undefined || props.allowedActions !== undefined) {
    return '缺少完整的页面动作标识'
  }
  return props.capability ? `缺少动作能力 ${props.capability}` : '未提供可用的页面动作标识'
})
</script>

<template>
  <slot v-if="allowed" />
  <template v-else>
    <span
      v-if="mode === 'disable'"
      class="action-gate__denied"
      role="note"
    >{{ deniedLabel }}</span>
    <slot v-else name="fallback" />
  </template>
</template>

<style scoped>
.action-gate__denied {
  color: var(--color-ink-muted);
  font-size: 12px;
}
</style>
