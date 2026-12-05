import { describe, expect, it } from 'vitest'
import {
  PAGE_REGISTRY,
  REQUIRED_NEGATIVE_TESTS,
  REQUIRED_STATES,
  pageByName,
} from '@/router/registry'

describe('V1.1 controlled page registry', () => {
  it('registers the V2.7 38-page model derived from registry data', () => {
    expect(PAGE_REGISTRY).toHaveLength(38)
    expect(PAGE_REGISTRY.filter((page) => page.layer === 'business')).toHaveLength(23)
    expect(PAGE_REGISTRY.filter((page) => page.layer === 'platform')).toHaveLength(11)
    expect(PAGE_REGISTRY.filter((page) => page.layer === 'base')).toHaveLength(4)
    expect(PAGE_REGISTRY.filter((page) => page.layer === 'base').length
      + PAGE_REGISTRY.filter((page) => page.layer === 'business').length
      + PAGE_REGISTRY.filter((page) => page.layer === 'platform').length).toBe(PAGE_REGISTRY.length)
  })

  it('keeps the page and permission entry points distinct with dedicated capabilities and actions', () => {
    const pages = pageByName('system-pages')
    const permissions = pageByName('system-permissions')
    expect(pages?.path).toBe('/system/pages')
    expect(pages?.capability).toBe('iam.page.read')
    expect(pages?.actions.map((action) => action.key)).toEqual([
      'system.pages.configure-permissions',
      'system.pages.create',
      'system.pages.delete',
      'system.pages.disable',
      'system.pages.publish',
      'system.pages.sync',
      'system.pages.ui-permissions.manage',
      'system.pages.update',
    ])
    expect(permissions?.path).toBe('/system/permissions')
    expect(permissions?.capability).toBe('iam.permission.read')
    expect(permissions?.actions.map((action) => action.key)).toEqual([
      'deleteAdminPermissionDraft',
      'system.permissions.activate',
      'system.permissions.bind-page',
      'system.permissions.create',
      'system.permissions.retire',
      'system.permissions.update',
    ])
  })

  it('has a unique path and route name for every page', () => {
    const paths = PAGE_REGISTRY.map((page) => page.path)
    const names = PAGE_REGISTRY.map((page) => page.name)

    expect(new Set(paths).size).toBe(PAGE_REGISTRY.length)
    expect(new Set(names).size).toBe(PAGE_REGISTRY.length)
  })

  it('declares a page capability, component key, required API, five states and four negative tests for every page', () => {
    for (const page of PAGE_REGISTRY) {
      expect(page.capability, `${page.path} capability`).not.toBe('')
      expect(page.componentKey, `${page.path} componentKey`).toMatch(/^[A-Za-z0-9/_-]+$/)
      expect(page.requiredApis, `${page.path} requiredApis`).toBeInstanceOf(Array)
      expect(page.states, `${page.path} states`).toEqual(REQUIRED_STATES)
      expect(page.negativeTests, `${page.path} negativeTests`).toEqual(REQUIRED_NEGATIVE_TESTS)
      expect(page.e2e.length, `${page.path} e2e`).toBeGreaterThan(0)
    }
  })

  it('does not let a parent menu entry substitute for a child page', () => {
    expect(pageByName('hr-employees')?.path).toBe('/hr/employees')
    expect(pageByName('employee-detail')?.path).toBe('/hr/employees/:id')
    expect(pageByName('hr-employees')?.path).not.toBe(pageByName('employee-detail')?.path)
    expect(pageByName('hr-employees')).not.toBe(pageByName('employee-detail'))
  })

  it('covers the V2.7 menu groups after module folds', () => {
    const groups = new Set(
      PAGE_REGISTRY
        .filter((page) => page.layer === 'business' && page.menu !== null)
        .map((page) => page.menu?.group),
    )

    // ADR-0035: detail routes are deep links with menu: null and must not
    // contribute an `undefined` menu group.
    expect(groups.size).toBe(16)
  })
})
