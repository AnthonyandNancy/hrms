<script setup lang="ts">
import { computed, defineComponent, h, onBeforeUnmount, onMounted, ref, resolveComponent, watch, type PropType } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ElMessageBox } from 'element-plus'
import PageErrorBoundary from '@/components/PageErrorBoundary.vue'
import NavigationTabs from '@/shared/ui/NavigationTabs.vue'
import { breadcrumbsForRoute } from '@/shared/navigation/breadcrumbs'
import { isChunkLoadError } from '@/utils/renderErrors'
import {
  ArrowDown,
  ArrowRight,
  Bell,
  Briefcase,
  Calendar,
  Clock,
  DataAnalysis,
  Document,
  Fold,
  HomeFilled,
  Lock,
  Menu,
  Money,
  Share,
  Stamp,
  User,
  Wallet,
  Expand,
  Refresh,
  Files,
  Timer,
  Van,
  TrendCharts,
  Search,
  UserFilled,
  Reading,
} from '@element-plus/icons-vue'
import { useSessionStore } from '@/stores/session'
import { useAppStore } from '@/stores/app'
import { useTabsStore } from '@/stores/tabs'
import { tabKeyFor } from '@/stores/tabs'
import type { NavigationDirectoryNode, NavigationNode } from '@/router/navigation'
import { PAGE_REGISTRY } from '@/router/registry'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const tabs = useTabsStore()

const routeChunkLoadFailed = ref(false)
let removeRouterErrorListener: (() => void) | null = null

function reloadPage(): void {
  window.location.reload()
}

watch(
  () => route.name ?? route.path,
  () => {
    routeChunkLoadFailed.value = false
  },
)

watch(
  () => tabKeyFor(route),
  () => {
    if (session.isAuthenticated) tabs.openTab(route)
  },
  { immediate: true },
)

watch(
  () => session.isAuthenticated,
  (authenticated) => {
    if (!authenticated) tabs.resetTabs()
  },
  { immediate: true },
)

watch(
  () => session.accessiblePages.map((page) => `${page.page_code}:${page.state}`).join('|'),
  () => {
    if (!session.isAuthenticated) return
    const activeBefore = tabs.activeTab
    for (const tab of [...tabs.tabs]) {
      const pageCode = pageCodeOf(tab.routeName)
      if (pageCode !== null && !session.canPage(pageCode)) tabs.removeTab(tab.key)
    }
    if (activeBefore !== null && !session.canPage(pageCodeOf(activeBefore.routeName) ?? activeBefore.routeName)) {
      void router.push(session.landingPath)
    }
  },
)

function pageCodeOf(routeName: string): string | null {
  const page = PAGE_REGISTRY.find((candidate) => candidate.name === routeName)
  return page === undefined ? null : page.name
}

const mfaEnabled = false
const companyLabel = computed(() => session.principal?.companyName ?? 'HRMS')

const app = useAppStore()

const icons: Record<string, unknown> = {
  ArrowDown,
  ArrowRight,
  Bell,
  Briefcase,
  Calendar,
  Clock,
  DataAnalysis,
  Document,
  HomeFilled,
  Lock,
  Menu,
  Money,
  Share,
  Stamp,
  User,
  Wallet,
  Refresh,
  Files,
  Timer,
  Van,
  TrendCharts,
  Search,
  UserFilled,
  Reading,
}

const NavTreeNode = defineComponent({
  name: 'NavTreeNode',
  props: {
    node: { type: Object as PropType<NavigationNode>, required: true },
    level: { type: Number, default: 0 },
    icons: { type: Object as PropType<Record<string, unknown>>, required: true },
    isOpen: { type: Function as PropType<(node: NavigationNode) => boolean>, required: true },
    isActive: { type: Function as PropType<(node: NavigationNode) => boolean>, required: true },
    badgeFor: { type: Function as PropType<(node: NavigationNode) => string>, required: true },
    collapsed: { type: Boolean, default: false },
  },
  emits: {
    toggle: (_node: NavigationNode) => true,
    navigate: () => true,
  },
  setup(props, { emit }) {
    const ElementButton = resolveComponent('el-button')
    const ElementIcon = resolveComponent('el-icon')

    const iconNode = (name: string, className: string) => h(
      ElementIcon,
      { class: className, 'aria-hidden': 'true' },
      { default: () => h(props.icons[name] ?? Document) },
    )

    const renderNode = (node: NavigationNode): ReturnType<typeof h> => {
      if (node.kind === 'page') {
        const active = props.isActive(node)
        return h('div', { class: 'sidebar__group', 'data-nav-level': props.level }, [
          h(
            RouterLink,
            {
              to: node.path,
              class: ['nav-link', props.level > 0 ? 'nav-link--child' : 'nav-link--top', { 'nav-link--active': active }],
              'aria-current': active ? 'page' : undefined,
              title: props.collapsed ? node.label : undefined,
              onClick: () => emit('navigate'),
            },
            {
              default: () => [
                iconNode(node.icon, props.level > 0 ? 'nav-link__child-icon' : 'nav-link__icon'),
                h('span', { class: 'nav-link__label' }, node.label),
              ],
            },
          ),
        ])
      }

      const open = props.isOpen(node)
      const badge = props.badgeFor(node)
      const children = open && !props.collapsed
        ? h(
            'div',
            { id: `nav-group-${node.key}`, class: 'sidebar__children' },
            node.children.length > 0
              ? node.children.map((child) => h(NavTreeNode, {
                key: child.key,
                node: child,
                level: props.level + 1,
                icons: props.icons,
                isOpen: props.isOpen,
                isActive: props.isActive,
                badgeFor: props.badgeFor,
                collapsed: props.collapsed,
                onToggle: (toggled: NavigationNode) => emit('toggle', toggled),
                onNavigate: () => emit('navigate'),
              }))
              : [h('p', { class: 'sidebar__empty', role: 'status' }, '此目录暂无可用页面')],
          )
        : null

      return h('div', { class: 'sidebar__group', 'data-nav-level': props.level }, [
        h(
          ElementButton,
          {
            text: true,
            class: ['nav-link', 'nav-link--group', { 'nav-link--group-active': open }],
            'aria-expanded': String(open),
            'aria-controls': `nav-group-${node.key}`,
            title: props.collapsed ? node.label : undefined,
            onClick: () => emit('toggle', node),
          },
          {
            default: () => [
              iconNode(node.icon, 'nav-link__icon'),
              h('span', { class: 'nav-link__label' }, node.label),
              ...(badge === ''
                ? []
                : [h('span', { class: 'nav-link__badge', 'aria-label': node.badge === 'notices' ? `未读公告 ${badge} 条` : `${badge} 条` }, badge)]),
              iconNode(open ? 'ArrowDown' : 'ArrowRight', 'nav-link__chevron'),
            ],
          },
        ),
        children,
      ])
    }

    return () => renderNode(props.node)
  },
})

const buildSha = import.meta.env.VITE_BUILD_SHA ?? 'unknown'
const currentNavKey = computed(() => (typeof route.meta.navKey === 'string' ? route.meta.navKey : ''))
const groupedNavigation = computed(() => session.navigation)

const NAV_EXPANDED_KEY = 'hrms.nav.expanded'

/** Restore only the user's display preference, never an authorization result. */
function readExpandedGroups(): Set<string> {
  try {
    const raw = localStorage.getItem(NAV_EXPANDED_KEY)
    const parsed: unknown = raw === null ? [] : JSON.parse(raw)
    return new Set(
      Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [],
    )
  } catch {
    return new Set()
  }
}

const expandedGroups = ref<Set<string>>(readExpandedGroups())

function persistExpandedGroups(groups: Set<string>): void {
  try {
    localStorage.setItem(NAV_EXPANDED_KEY, JSON.stringify([...groups]))
  } catch {
    // Menu expansion remains usable when storage is unavailable or full.
  }
}

function nodeHasActive(node: NavigationNode): boolean {
  return node.kind === 'page'
    ? node.navKey === currentNavKey.value
    : node.children.some(nodeHasActive)
}

function isGroupOpen(item: NavigationNode): boolean {
  return item.kind === 'directory' && (expandedGroups.value.has(item.key) || nodeHasActive(item))
}

function toggleGroup(item: NavigationNode): void {
  if (item.kind !== 'directory') return
  const directory: NavigationDirectoryNode = item
  const next = new Set(expandedGroups.value)
  if (next.has(directory.key)) {
    next.delete(directory.key)
  } else {
    next.add(directory.key)
  }
  expandedGroups.value = next
  persistExpandedGroups(next)
}

function isChildActive(node: NavigationNode): boolean {
  return node.kind === 'page' && node.navKey === currentNavKey.value
}

const breadcrumbs = computed(() => breadcrumbsForRoute(route))

function badgeFor(item: NavigationNode): string {
  if (item.kind === 'page') return ''
  if (item.badge === 'approvals') return app.approvalBadge === '' ? '' : `待我处理 ${app.approvalBadge}`
  if (item.badge === 'notices') return app.noticeBadge
  return ''
}

function closeMobileNav(): void {
  app.toggleMobileNav(false)
}

function activateTab(key: string): void {
  const tab = tabs.tabs.find((candidate) => candidate.key === key)
  if (tab === undefined || tab.key === tabs.activeKey) return
  void router.push({ name: tab.routeName, params: paramsOf(tab.key) })
}

function paramsOf(key: string): Record<string, string> {
  const tab = tabs.tabs.find((candidate) => candidate.key === key)
  if (tab === undefined) return {}
  const params: Record<string, string> = {}
  const suffix = tab.key.startsWith(`${tab.routeName}:`) ? tab.key.slice(tab.routeName.length + 1) : ''
  for (const part of suffix.split(',')) {
    const [name, value] = part.split('=')
    if (name !== undefined && value !== undefined && name !== '') params[name] = value
  }
  return params
}

function closeTab(key: string): void {
  const activeBefore = tabs.activeKey
  const nextKey = tabs.closeTab(key)
  if (nextKey === null || activeBefore !== key) return
  const next = tabs.tabs.find((candidate) => candidate.key === nextKey)
  if (next !== undefined) void router.push({ name: next.routeName, params: paramsOf(next.key) })
}

function refreshActiveTab(): void {
  if (tabs.activeKey !== null) tabs.evictCache(tabs.activeKey)
}

function cacheKeyOf(currentRoute: typeof route): string {
  const key = tabKeyFor(currentRoute)
  return `${key}#${tabs.refreshKeyFor(key)}`
}

function handleResize(): void {
  if (window.innerWidth > 960) app.toggleMobileNav(false)
}

async function handleCommand(command: string): Promise<void> {
  if (command === 'logout') {
    await ElMessageBox.confirm('确定要退出当前登录吗？未保存的输入将丢失。', '退出登录', {
      confirmButtonText: '退出',
      cancelButtonText: '取消',
      type: 'warning',
    })
    await session.logout()
    tabs.resetTabs()
    await router.push({ name: 'login' })
  } else if (command === 'mfa') {
    await router.push({ name: 'login', query: { mfa: 'enroll' } })
  }
}

onMounted(() => {
  window.addEventListener('resize', handleResize)
  // A lazy route component can fail in the router guard before RouterView
  // renders. Keep that failure local to the shell instead of letting it reach
  // the app-level boundary.
  removeRouterErrorListener = router.onError((error) => {
    if (isChunkLoadError(error)) routeChunkLoadFailed.value = true
  })
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize)
  removeRouterErrorListener?.()
})
</script>

<template>
  <div class="app-shell" :class="{ 'app-shell--collapsed': app.sidebarCollapsed }">
    <a class="skip-link" href="#main-content">跳到主要内容</a>
    <div v-if="app.mobileNavOpen" class="nav-scrim" aria-hidden="true" @click="closeMobileNav" />

    <aside class="sidebar" :class="{ 'sidebar--open': app.mobileNavOpen }" aria-label="主导航">
      <div class="sidebar__brand">
        <span class="sidebar__mark" aria-hidden="true">菁</span>
        <span class="sidebar__brand-copy">
          <span class="sidebar__name">菁禾包装 HR</span>
          <span class="sidebar__tenant">{{ companyLabel }}</span>
        </span>
        <el-button
          class="sidebar__collapse"
          text
          :aria-label="app.sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'"
          :aria-expanded="!app.sidebarCollapsed"
          @click="app.toggleSidebar()"
        >
          <el-icon aria-hidden="true">
            <Expand v-if="app.sidebarCollapsed" />
            <Fold v-else />
          </el-icon>
        </el-button>
      </div>

      <nav class="sidebar__nav" aria-label="主导航">
        <NavTreeNode
          v-for="item in groupedNavigation"
          :key="item.key"
          :node="item"
          :level="0"
          :icons="icons"
          :is-open="isGroupOpen"
          :is-active="isChildActive"
          :badge-for="badgeFor"
          :collapsed="app.sidebarCollapsed"
          @toggle="toggleGroup"
          @navigate="closeMobileNav"
        />
      </nav>
    </aside>

    <div class="main-area">
      <header class="topbar">
        <el-button
          class="topbar__menu"
          text
          :aria-label="app.mobileNavOpen ? '关闭主导航' : '打开主导航'"
          :aria-expanded="app.mobileNavOpen"
          @click="app.toggleMobileNav()"
        >
          <el-icon aria-hidden="true"><Menu /></el-icon>
        </el-button>
        <div class="topbar__context">
          <nav v-if="breadcrumbs.length > 0" class="topbar__breadcrumb" aria-label="面包屑">
            <span
              v-for="(item, index) in breadcrumbs"
              :key="`${item.key}-${index}`"
              class="topbar__breadcrumb-item"
            >
              <span v-if="index > 0" class="topbar__breadcrumb-separator" aria-hidden="true">/</span>
              <RouterLink
                v-if="item.to"
                :to="item.to"
                class="topbar__breadcrumb-link"
              >
                {{ item.label }}
              </RouterLink>
              <span
                v-else
                class="topbar__breadcrumb-current"
                :aria-current="index === breadcrumbs.length - 1 ? 'page' : undefined"
              >
                {{ item.label }}
              </span>
            </span>
          </nav>
        </div>
        <div class="topbar__spacer" />
        <RouterLink to="/notices" class="topbar__notice" aria-label="查看未读公告">
          <el-badge :value="app.unreadNoticeCount" :hidden="app.unreadNoticeCount === 0" :max="9">
            <el-icon aria-hidden="true"><Bell /></el-icon>
          </el-badge>
        </RouterLink>
        <el-dropdown trigger="click" @command="handleCommand">
          <el-button text class="account" aria-label="打开账户菜单">
            <span class="account__avatar" aria-hidden="true">{{ session.principal?.initials }}</span>
            <span class="account__copy">
              <span class="account__name">{{ session.principal?.displayName }}</span>
              <span class="account__role">{{ session.principal?.jobTitle }}</span>
            </span>
            <el-icon aria-hidden="true"><ArrowDown /></el-icon>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-if="mfaEnabled" command="mfa">
                {{ session.principal?.hasMfa ? '重新绑定 MFA' : '启用 MFA' }}
              </el-dropdown-item>
              <el-dropdown-item divided command="logout">退出登录</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </header>

      <NavigationTabs
        :tabs="tabs.tabs"
        :active-key="tabs.activeKey"
        @activate="activateTab"
        @close="closeTab"
        @refresh="refreshActiveTab"
      />

      <div v-if="session.unauthorizedMessage" class="inline-banner inline-banner--warning" role="status">
        <span>{{ session.unauthorizedMessage }}</span>
        <RouterLink to="/login">重新登录</RouterLink>
      </div>

      <main id="main-content" class="main-content" tabindex="-1">
        <section v-if="routeChunkLoadFailed" class="state-panel error-state page-boundary" role="alert">
          <div class="state-panel__mark" aria-hidden="true">!</div>
          <div class="state-panel__content">
            <h2 class="state-panel__title">页面版本已更新，请刷新</h2>
            <p class="state-panel__body">
              当前页面引用的资源版本已过期。刷新后会加载最新版本，不会影响已保存的数据。
            </p>
          </div>
          <el-button type="primary" plain @click="reloadPage">刷新页面</el-button>
        </section>
        <RouterView v-else v-slot="{ Component, route: currentRoute }">
          <Transition name="v25-rise" mode="out-in">
            <KeepAlive :max="32">
              <PageErrorBoundary :key="cacheKeyOf(currentRoute)">
                <Suspense>
                  <component
                    :is="Component"
                    v-if="Component"
                    :key="cacheKeyOf(currentRoute)"
                  />
                  <template #fallback>
                    <div class="route-loading" role="status">正在加载页面…</div>
                  </template>
                </Suspense>
              </PageErrorBoundary>
            </KeepAlive>
          </Transition>
        </RouterView>
      </main>

      <footer class="app-footer">
        <span>菁禾包装 HRMS</span>
        <span>审计与导出操作会记录操作者、目的与时间</span>
        <span data-testid="build-sha" class="mono">构建 {{ buildSha }}</span>
      </footer>
    </div>
  </div>
</template>
