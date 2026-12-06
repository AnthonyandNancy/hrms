<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { Close, Refresh } from '@element-plus/icons-vue'
import type { NavigationTab } from '@/stores/tabs'

const props = defineProps<{
  tabs: NavigationTab[]
  activeKey: string | null
}>()

const emit = defineEmits<{
  activate: [key: string]
  close: [key: string]
  refresh: []
}>()

const tabRefs = ref<Record<string, HTMLButtonElement | null>>({})

function tabId(key: string): string {
  return `navigation-tab-${key}`
}

function closeId(key: string): string {
  return `navigation-tab-close-${key}`
}

function focusTab(key: string): void {
  void nextTick(() => tabRefs.value[key]?.focus())
}

function activate(key: string): void {
  emit('activate', key)
  focusTab(key)
}

function onKeydown(event: KeyboardEvent, index: number): void {
  if (props.tabs.length === 0) return
  const last = props.tabs.length - 1
  let nextIndex: number | null = null

  if (event.key === 'ArrowRight') nextIndex = index === last ? 0 : index + 1
  else if (event.key === 'ArrowLeft') nextIndex = index === 0 ? last : index - 1
  else if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = last
  else return

  event.preventDefault()
  const next = props.tabs[nextIndex]
  if (next !== undefined) activate(next.key)
}

function setTabRef(key: string, element: Element | null): void {
  tabRefs.value[key] = element instanceof HTMLButtonElement ? element : null
}
</script>

<template>
  <div v-if="props.tabs.length > 0" class="navigation-tabs" data-testid="navigation-tabs">
    <div class="navigation-tabs__scroller" role="tablist" aria-label="已打开页面">
      <div
        v-for="(tab, index) in props.tabs"
        :key="tab.key"
        class="navigation-tabs__item"
        :class="{ 'navigation-tabs__item--active': tab.key === props.activeKey }"
      >
        <el-button
          :id="tabId(tab.key)"
          text
          role="tab"
          class="navigation-tabs__tab"
          :aria-selected="tab.key === props.activeKey ? 'true' : 'false'"
          :data-testid="tabId(tab.key)"
          @vue:mounted="setTabRef(tab.key, $event as unknown as Element)"
          @click="emit('activate', tab.key)"
          @keydown="onKeydown($event, index)"
        >
          {{ tab.title }}
        </el-button>
        <el-button
          v-if="tab.closeable"
          text
          class="navigation-tabs__close"
          :data-testid="closeId(tab.key)"
          :aria-label="`关闭 ${tab.title}`"
          @click.stop="emit('close', tab.key)"
        >
          <el-icon aria-hidden="true"><Close /></el-icon>
        </el-button>
      </div>
    </div>
    <el-button
      text
      class="navigation-tabs__refresh"
      data-testid="navigation-tab-refresh"
      aria-label="刷新当前页签"
      @click="emit('refresh')"
    >
      <el-icon aria-hidden="true"><Refresh /></el-icon>
    </el-button>
  </div>
</template>

<style scoped>
.navigation-tabs {
  display: flex;
  align-items: center;
  gap: var(--v25-space-2);
  min-width: 0;
  padding: var(--v25-space-1) var(--v25-content-padding);
  background: var(--v25-surface);
  border-bottom: 1px solid var(--v25-border);
}

.navigation-tabs__scroller {
  display: flex;
  flex: 1;
  gap: var(--v25-space-1);
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: thin;
}

.navigation-tabs__item {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  max-width: 240px;
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-control);
  background: var(--v25-layout);
}

.navigation-tabs__item--active {
  border-color: var(--v25-primary);
  background: var(--v25-primary-soft);
}

.navigation-tabs__tab {
  min-width: 0;
  overflow: hidden;
  color: var(--v25-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.navigation-tabs__item--active .navigation-tabs__tab {
  color: var(--v25-primary);
  font-weight: var(--v25-font-weight-heading);
}

.navigation-tabs__close,
.navigation-tabs__refresh {
  flex: 0 0 auto;
  width: var(--v25-control-height-compact);
  height: var(--v25-control-height-compact);
  padding: 0;
  color: var(--v25-text-muted);
}

.navigation-tabs__refresh {
  width: var(--v25-control-height);
  height: var(--v25-control-height);
}
</style>
