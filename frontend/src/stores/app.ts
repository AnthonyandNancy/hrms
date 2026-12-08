import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { listNotices as listResourceNotices, type Notice } from '@/modules/reporting/components/noticeApi'
import { loadMyTasks } from '@/modules/platform/workbench/api'
import { useSessionStore } from '@/stores/session'

/**
 * Shell-level data used by navigation badges and the session-expiry banner.
 * Page data remains local to pages; this store only holds cross-page counters.
 */
export const useAppStore = defineStore('app', () => {
  const sidebarCollapsed = ref(false)
  const mobileNavOpen = ref(false)
  const pendingApprovalCount = ref(0)
  const unreadNoticeCount = ref(0)
  const globalBanner = ref<{ tone: 'warning' | 'danger' | 'info'; text: string } | null>(null)
  const notices = ref<Notice[]>([])
  const session = useSessionStore()
  const acknowledgedNoticeIds = new Set<number>()
  let counterRequest = 0
  const counterIdentity = computed(() => JSON.stringify([
    session.status,
    session.principal?.userId,
    session.principal?.authVersion,
    session.authVersion,
    session.csrfToken,
    [...session.capabilities].sort(),
  ]))

  const approvalBadge = computed(() => (pendingApprovalCount.value > 0 ? String(pendingApprovalCount.value) : ''))
  const noticeBadge = computed(() => (unreadNoticeCount.value > 0 ? String(unreadNoticeCount.value) : ''))

  function toggleSidebar(): void {
    sidebarCollapsed.value = !sidebarCollapsed.value
  }

  function toggleMobileNav(value?: boolean): void {
    mobileNavOpen.value = value ?? !mobileNavOpen.value
  }

  async function loadShellCounters(): Promise<void> {
    const request = ++counterRequest
    const identity = counterIdentity.value
    pendingApprovalCount.value = 0
    unreadNoticeCount.value = 0
    notices.value = []
    if (!session.isAuthenticated) return

    const isCurrent = (): boolean => request === counterRequest && identity === counterIdentity.value
    await Promise.allSettled([
      session.can('workflow.case.read')
        ? loadMyTasks().then((tasks) => {
          if (isCurrent()) pendingApprovalCount.value = tasks.length
        })
        : Promise.resolve(),
      session.can('engagement.notice.read')
        ? listResourceNotices({ filter: 'unread', page: 1, pageSize: 1 }).then((unread) => {
          if (!isCurrent()) return
          notices.value = unread.items
          unreadNoticeCount.value = unread.total
        })
        : Promise.resolve(),
    ])
    // Failed sources remain zero; page-level error states own the detail.
  }

  watch(counterIdentity, () => {
    acknowledgedNoticeIds.clear()
    void loadShellCounters()
  }, { immediate: true })

  function decrementApprovals(): void {
    pendingApprovalCount.value = Math.max(0, pendingApprovalCount.value - 1)
  }

  function markNoticeRead(notice: Notice): void {
    if (!session.isAuthenticated || !session.can('engagement.notice.read')) return
    if (acknowledgedNoticeIds.has(notice.id)) return
    const cached = notices.value.find((item) => item.id === notice.id)
    acknowledgedNoticeIds.add(notice.id)
    if (cached?.acknowledged) return
    if (cached) cached.acknowledged = true
    unreadNoticeCount.value = Math.max(0, unreadNoticeCount.value - 1)
  }

  return {
    sidebarCollapsed,
    mobileNavOpen,
    pendingApprovalCount,
    unreadNoticeCount,
    globalBanner,
    notices,
    approvalBadge,
    noticeBadge,
    toggleSidebar,
    toggleMobileNav,
    loadShellCounters,
    decrementApprovals,
    markNoticeRead,
  }
})
