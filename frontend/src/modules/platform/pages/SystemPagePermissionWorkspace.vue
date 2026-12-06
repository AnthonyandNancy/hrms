<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import PageShell from '@/shared/ui/PageShell.vue'
import { useSessionStore } from '@/stores/session'
import SystemPagesPage from './SystemPagesPage.vue'
import SystemPermissionsPage from './SystemPermissionsPage.vue'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const pageEntry = computed(() => route.meta.pageCode === 'system-pages')
const showPages = computed(() => session.canPage('system-pages') && session.can('iam.page.read'))
const canReadPermissionCatalog = computed(() => session.canPage('system-permissions') && session.can('iam.permission.read'))
const canViewRelations = computed(() => session.can('iam.permission.read') && (
  canReadPermissionCatalog.value || (showPages.value && session.canAction('system-pages', 'system.pages.configure-permissions'))
))
const entryAllowed = computed(() => pageEntry.value ? showPages.value : canReadPermissionCatalog.value)
const relatedPage = ref<{ code: string; name: string; catalogVersion: number } | null>(null)
const showPermissions = computed(() => canReadPermissionCatalog.value || (canViewRelations.value && relatedPage.value !== null))
const pagesRefresh = ref(0)
const permissionsRefresh = ref(0)
const isUiPermissionChild = computed(() => route.name === 'system-page-ui-permissions')

function openUiPermissions(pageCode: string): void {
  void router.push({ name: 'system-page-ui-permissions', params: { pageCode } })
}

watch([showPages, canViewRelations], ([pagesVisible, relationsVisible]) => {
  if (!pagesVisible || !relationsVisible) relatedPage.value = null
})
</script>

<template>
  <PageShell
    title="页面与权限"
    :state="entryAllowed ? 'ready' : 'forbidden'"
    data-testid="system-page-permission-workspace"
  >
    <RouterView v-if="isUiPermissionChild" />
    <template v-else>
      <UiPermissionGate permission-key="platform.system-pages" operation="read">
        <SystemPagesPage
          v-if="showPages"
          :show-related-permissions="canViewRelations"
          :refresh-key="pagesRefresh"
          :expanded-page-code="relatedPage?.code"
          @show-related-permissions="relatedPage = $event"
          @open-ui-permissions="openUiPermissions"
          @catalog-changed="permissionsRefresh++"
        />
      </UiPermissionGate>
      <SystemPermissionsPage
        v-if="showPermissions"
        :related-page="relatedPage"
        :can-view-all="canReadPermissionCatalog"
        :refresh-key="permissionsRefresh"
        @clear-related-page="relatedPage = null"
        @catalog-changed="pagesRefresh++"
      />
    </template>
  </PageShell>
</template>
