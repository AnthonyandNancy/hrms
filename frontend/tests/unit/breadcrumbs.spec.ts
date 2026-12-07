import { describe, expect, it } from 'vitest'
import {
  breadcrumbsForRoute,
  deriveBreadcrumbs,
  type BreadcrumbInput,
} from '@/shared/navigation/breadcrumbs'
import router from '@/router'

function labels(input: BreadcrumbInput): string[] {
  return deriveBreadcrumbs(input).map((item) => item.label)
}

describe('breadcrumb derivation', () => {
  it('derives a workspace group and page label from registry metadata', () => {
    expect(labels({
      pageCode: 'hr-employees',
      title: '员工列表',
      menuGroup: '员工档案',
    })).toEqual(['员工档案', '员工列表'])
  })

  it('falls back to the page title when the page has no menu group', () => {
    expect(labels({
      pageCode: 'workspace',
      title: '管理工作台',
    })).toEqual(['管理工作台'])
  })

  it('inserts the parent workspace before a detail label', () => {
    expect(labels({
      pageCode: 'employee-detail',
      title: '员工档案详情',
      detailOf: 'hr-employees',
    })).toEqual(['员工档案', '员工列表', '员工档案详情'])
  })

  it('links a detail parent to the real parent route', () => {
    const items = deriveBreadcrumbs({
      pageCode: 'employee-detail',
      title: '员工档案详情',
      detailOf: 'hr-employees',
    })

    expect(items).toEqual([
      { key: 'group', label: '员工档案' },
      { key: 'page', label: '员工列表', to: { name: 'hr-employees' } },
      { key: 'current', label: '员工档案详情' },
    ])
    expect(items.at(-1)?.to).toBeUndefined()
  })

  it('keeps the detail title when its parent page is unknown', () => {
    expect(labels({
      pageCode: 'employee-detail',
      title: '员工档案详情',
      detailOf: 'missing-parent',
    })).toEqual(['员工档案详情'])
  })

  it('removes empty and duplicate adjacent labels', () => {
    expect(labels({
      pageCode: 'system-roles',
      title: '系统管理',
      menuGroup: '系统管理',
    })).toEqual(['系统管理'])

    expect(labels({
      pageCode: 'dashboard',
      title: ' ',
      menuGroup: '',
    })).toEqual([])
  })

  it('never exposes page codes, route names, capabilities or API paths', () => {
    const breadcrumbs = deriveBreadcrumbs({
      pageCode: 'hr-employees',
      title: '员工列表',
      menuGroup: '员工档案',
    })
    const serialized = JSON.stringify(breadcrumbs)

    expect(serialized).not.toContain('hr-employees')
    expect(serialized).not.toContain('people.employee.read')
    expect(serialized).not.toContain('/v1/')
  })

  it('resolves breadcrumbs from the real router metadata', () => {
    // resolve() exercises the real route record without running the auth guard,
    // which needs a Pinia-backed session.
    const resolved = router.resolve('/hr/employees/1')

    expect(breadcrumbsForRoute(resolved).map((item) => item.label))
      .toEqual(['员工档案', '员工列表', '员工档案详情'])
  })
})
