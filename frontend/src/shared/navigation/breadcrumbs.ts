import type {
  RouteLocationNormalizedLoadedGeneric,
  RouteLocationRaw,
  RouteLocationResolvedGeneric,
} from 'vue-router'
import { pageByName, type PageSpec } from '@/router/registry'
import type { PageMenu } from '@/shared/navigation/pageModel'

export type BreadcrumbItem = {
  key: string
  label: string
  to?: RouteLocationRaw
}

export type BreadcrumbInput = {
  pageCode: string
  title: string
  menuGroup?: string
  parentPageCode?: string
  detailOf?: string
}

function cleanLabel(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : ''
}

function pageLabel(page: PageSpec): string {
  return cleanLabel(page.title) || cleanLabel(page.menu?.label) || cleanLabel(page.name)
}

function menuGroupOf(menu: PageMenu | undefined): string {
  return cleanLabel(menu?.group)
}

function compact(items: BreadcrumbItem[]): BreadcrumbItem[] {
  const output: BreadcrumbItem[] = []
  for (const item of items) {
    const label = item.label.trim()
    if (label === '') continue
    const previous = output.at(-1)
    if (previous?.label === label) continue
    output.push({ ...item, label })
  }
  return output
}

export function deriveBreadcrumbs(input: BreadcrumbInput): BreadcrumbItem[] {
  const title = cleanLabel(input.title)
  const parentPageCode = cleanLabel(input.parentPageCode)
  const detailOf = cleanLabel(input.detailOf)
  const parent = pageByName(detailOf !== '' ? detailOf : parentPageCode)

  const parentLabel = parent === undefined
    ? ''
    : pageLabel(parent)
  const parentGroup = parent === undefined
    ? ''
    : menuGroupOf(parent.menu)
  const group = cleanLabel(input.menuGroup) || parentGroup

  const parentTo = parent === undefined ? undefined : { name: parent.name }

  const tail: BreadcrumbItem[] = []
  if (parentLabel !== '') {
    tail.push({
      key: 'page',
      label: parentLabel,
      ...(parentTo === undefined ? {} : { to: parentTo }),
    })
  }
  if (title !== '') tail.push({ key: 'current', label: title })

  return compact([
    ...(group === '' ? [] : [{ key: 'group', label: group } satisfies BreadcrumbItem]),
    ...tail,
  ])
}

export type BreadcrumbRoute = RouteLocationNormalizedLoadedGeneric | RouteLocationResolvedGeneric

export function breadcrumbsForRoute(route: BreadcrumbRoute): BreadcrumbItem[] {
  const title = typeof route.meta.title === 'string' ? route.meta.title : ''
  const pageCode = typeof route.meta.pageCode === 'string' ? route.meta.pageCode : ''
  const menu = typeof route.meta.menu === 'object' && route.meta.menu !== null
    ? route.meta.menu as PageMenu
    : undefined
  const registry = typeof route.meta.registry === 'object' && route.meta.registry !== null
    ? route.meta.registry as PageSpec
    : undefined
  const parentPageCode = typeof route.meta.parentPageCode === 'string' ? route.meta.parentPageCode : ''
  const detailOf = typeof route.meta.detailOf === 'string'
    ? route.meta.detailOf
    : registry?.detailOf ?? ''

  return deriveBreadcrumbs({
    pageCode: pageCode || registry?.name || '',
    title: title || (registry === undefined ? '' : pageLabel(registry)),
    menuGroup: menuGroupOf(menu),
    parentPageCode,
    detailOf,
  })
}
