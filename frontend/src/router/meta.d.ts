import type { PageMenu, PageSpec } from '@/shared/navigation/pageModel'

declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    navKey?: string
    pageCode?: string
    menu?: PageMenu
    registry?: PageSpec
    detailOf?: string
    parentPageCode?: string
    public?: boolean
    capability?: string
    uiPermission?: { permissionKey?: string; operation?: string }
  }
}
