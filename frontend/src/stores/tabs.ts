import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { RouteLocationNormalizedLoadedGeneric, RouteLocationResolvedGeneric } from 'vue-router'

export type NavigationTab = {
  key: string
  routeName: string
  path: string
  title: string
  cacheKey: string
  closeable: boolean
}

const TERMINAL_ROUTES = new Set(['login', 'forbidden', 'not-found', 'not-found-catchall'])

export type TabRoute = RouteLocationNormalizedLoadedGeneric | RouteLocationResolvedGeneric

function routeNameOf(route: TabRoute): string {
  return typeof route.name === 'string' ? route.name : ''
}

function pathParamsOf(route: TabRoute): Array<[string, string]> {
  return Object.entries(route.params)
    .flatMap(([key, value]) => {
      if (Array.isArray(value)) return value.length === 0 ? [] : [[key, value.join('/')] as [string, string]]
      return typeof value === 'string' && value !== '' ? [[key, value] as [string, string]] : []
    })
    .sort(([left], [right]) => left.localeCompare(right))
}

export function tabKeyFor(route: TabRoute): string {
  const name = routeNameOf(route)
  if (name === '') return ''
  const params = pathParamsOf(route)
  return params.length === 0
    ? name
    : `${name}:${params.map(([key, value]) => `${key}=${value}`).join(',')}`
}

function isTerminal(name: string): boolean {
  return TERMINAL_ROUTES.has(name) || name === ''
}

function titleOf(route: TabRoute): string {
  if (typeof route.meta.title === 'string' && route.meta.title.trim() !== '') {
    return route.meta.title
  }
  return routeNameOf(route)
}

/**
 * Shell-level tab state. Authorization is deliberately absent: every tab
 * activation goes back through the router guard.
 */
export const useTabsStore = defineStore('tabs', () => {
  const tabs = ref<NavigationTab[]>([])
  const activeKey = ref<string | null>(null)
  const refreshGenerations = ref<Record<string, number>>({})

  const activeTab = computed(() => tabs.value.find((tab) => tab.key === activeKey.value) ?? null)

  function openTab(route: TabRoute): NavigationTab | null {
    const name = routeNameOf(route)
    if (isTerminal(name)) return null

    const key = tabKeyFor(route)
    const existing = tabs.value.find((tab) => tab.key === key)
    if (existing !== undefined) {
      existing.title = titleOf(route)
      existing.path = route.fullPath
      activeKey.value = key
      return existing
    }

    const tab: NavigationTab = {
      key,
      routeName: name,
      path: route.fullPath,
      title: titleOf(route),
      cacheKey: key,
      closeable: tabs.value.length > 0,
    }
    tabs.value = [...tabs.value, tab]
    activeKey.value = key
    return tab
  }

  function activateTab(key: string): void {
    if (tabs.value.some((tab) => tab.key === key)) activeKey.value = key
  }

  function closeTab(key: string): string | null {
    const index = tabs.value.findIndex((tab) => tab.key === key)
    if (index < 0) return null
    if (tabs.value[index]?.closeable === false) return null

    tabs.value = tabs.value.filter((tab) => tab.key !== key)
    const nextGeneration = (refreshGenerations.value[key] ?? 0) + 1
    refreshGenerations.value = { ...refreshGenerations.value, [key]: nextGeneration }

    if (activeKey.value !== key) return null

    const neighbor = tabs.value[index] ?? tabs.value[index - 1] ?? tabs.value[0] ?? null
    activeKey.value = neighbor?.key ?? null
    return activeKey.value
  }

  function removeTab(key: string): void {
    tabs.value = tabs.value.filter((tab) => tab.key !== key)
    const nextGeneration = (refreshGenerations.value[key] ?? 0) + 1
    refreshGenerations.value = { ...refreshGenerations.value, [key]: nextGeneration }
    if (activeKey.value === key) activeKey.value = tabs.value[0]?.key ?? null
  }

  function resetTabs(): void {
    tabs.value = []
    activeKey.value = null
    refreshGenerations.value = {}
  }

  function evictCache(key: string): void {
    refreshGenerations.value = {
      ...refreshGenerations.value,
      [key]: (refreshGenerations.value[key] ?? 0) + 1,
    }
  }

  function refreshKeyFor(key: string): number {
    return refreshGenerations.value[key] ?? 0
  }

  return {
    tabs,
    activeKey,
    activeTab,
    openTab,
    activateTab,
    closeTab,
    removeTab,
    resetTabs,
    evictCache,
    refreshKeyFor,
  }
})
