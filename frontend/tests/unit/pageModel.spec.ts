import { describe, expect, it } from 'vitest'
import {
  PAGE_REGISTRY,
  findPage,
  pagesByCapability,
  pagesByCluster,
} from '@/router/registry'
import { validatePageModel, type PageSpec } from '@/shared/navigation/pageModel'

const base: PageSpec = {
  path: '/hr/employees',
  name: 'hr-employees',
  componentKey: 'hr/employees/index',
  capability: 'people.employee.read',
  kind: 'workspace',
  menu: { group: '员工档案', label: '员工列表', order: 16, icon: 'User' },
  primaryObject: 'employee',
  actorMode: 'management',
  subjectMode: 'managed_subject',
  layer: 'business',
  wave: 'Wave 2',
  requiredApis: ['GET /v1/employees'],
  actions: [],
  states: ['loading', 'empty', 'error', 'forbidden', 'partial'],
  e2e: ['16-hr-employees'],
  negativeTests: ['unauthenticated', 'no_capability', 'cross_anchor', 'field_or_export'],
}

describe('page model', () => {
  it('rejects action-like page paths outside the detail kind', () => {
    const result = validatePageModel([
      { ...base, path: '/hr/employees/create', name: 'hr-employees-create' },
    ])

    expect(result.ok).toBe(false)
    expect(result.errors.join('\n')).toContain('action-like path')
  })

  it('requires detail pages to have menu null and a detailOf that names an existing page', () => {
    const result = validatePageModel([
      base,
      {
        ...base,
        path: '/hr/employees/:id',
        name: 'employee-detail',
        kind: 'detail',
        menu: { group: '员工档案', label: '档案详情', order: 18, icon: 'User' },
        detailOf: 'missing-list',
      },
    ])

    expect(result.ok).toBe(false)
    expect(result.errors.join('\n')).toContain('detail page must have menu: null')
    expect(result.errors.join('\n')).toContain('detailOf missing-list is unknown')
  })

  it('accepts a valid workspace and hidden detail page pair', () => {
    const result = validatePageModel([
      base,
      {
        ...base,
        path: '/hr/employees/:id',
        name: 'employee-detail',
        kind: 'detail',
        menu: null,
        detailOf: 'hr-employees',
      },
    ])

    expect(result).toEqual({ ok: true, errors: [] })
  })

  it('requires workspace menus and forbids base menus', () => {
    const result = validatePageModel([
      { ...base, menu: null },
      {
        ...base,
        path: '/login',
        name: 'login',
        kind: 'base',
        menu: { group: '系统管理', label: '登录', order: 200, icon: 'Lock' },
        layer: 'base',
        wave: 'base',
      },
    ])

    expect(result.ok).toBe(false)
    expect(result.errors.join('\n')).toContain('workspace requires a menu entry')
    expect(result.errors.join('\n')).toContain('base page must have menu: null')
  })

  it('classifies the consolidated V2.7 registry', () => {
    expect(PAGE_REGISTRY).toHaveLength(38)
    expect(PAGE_REGISTRY.filter((page) => page.kind === 'detail')).toHaveLength(7)
    expect(PAGE_REGISTRY.filter((page) => page.kind === 'base')).toHaveLength(4)
    expect(PAGE_REGISTRY.filter((page) => page.kind === 'workspace')).toHaveLength(17)
    expect(PAGE_REGISTRY.filter((page) => page.kind === 'governance')).toHaveLength(10)
    expect(PAGE_REGISTRY.filter((page) => page.menu !== null)).toHaveLength(27)
    expect(PAGE_REGISTRY.filter((page) => page.menu !== null).length).toBe(
      PAGE_REGISTRY.filter((page) => page.kind !== 'detail' && page.kind !== 'base').length,
    )
    expect(PAGE_REGISTRY.filter((page) => page.kind === 'detail').every((page) => page.menu === null)).toBe(true)
    expect(PAGE_REGISTRY.filter((page) => page.kind === 'base').every((page) => page.menu === null)).toBe(true)
    expect(PAGE_REGISTRY.filter((page) => page.kind === 'detail').every((page) => page.detailOf !== undefined)).toBe(true)
  })

  it('requires every page to declare an explicit actor and subject mode', () => {
    const missingActor = validatePageModel([{ ...base, actorMode: undefined }])
    const missingSubject = validatePageModel([{ ...base, subjectMode: undefined }])

    expect(missingActor.ok).toBe(false)
    expect(missingActor.errors.join(String.fromCharCode(10))).toContain('actorMode is required')
    expect(missingSubject.ok).toBe(false)
    expect(missingSubject.errors.join(String.fromCharCode(10))).toContain('subjectMode is required')
  })

  it('keeps public and protected actor modes mutually exclusive', () => {
    const publicPage = validatePageModel([{ ...base, capability: 'public', actorMode: 'public' }])
    const protectedPage = validatePageModel([{ ...base, capability: 'people.employee.read', actorMode: 'public' }])

    expect(publicPage.ok).toBe(true)
    expect(protectedPage.ok).toBe(false)
    expect(protectedPage.errors.join(String.fromCharCode(10))).toContain('protected page cannot use actorMode public')
  })

  it('classifies every live route with management actors and explicit subjects', () => {
    expect(PAGE_REGISTRY.every((page) => page.actorMode !== undefined)).toBe(true)
    expect(PAGE_REGISTRY.every((page) => page.subjectMode !== undefined)).toBe(true)

    for (const name of ['attendance', 'leave', 'overtime', 'travel']) {
      const page = PAGE_REGISTRY.find((candidate) => candidate.name === name)
      expect(page?.actorMode, name).toBe('management')
      expect(page?.subjectMode, name).toBe('managed_subject')
    }

    for (const page of PAGE_REGISTRY.filter((candidate) => candidate.capability === 'public')) {
      expect(page.actorMode, page.name).toBe('public')
    }
  })

  it('keeps the frozen registry helper exports available', () => {
    expect(findPage('employee-detail')?.kind).toBe('detail')
    expect(findPage('missing-page')).toBeUndefined()
    expect(pagesByCapability('iam.role.manage').map((page) => page.name)).toEqual(['system-roles'])
    expect(pagesByCluster('K3')).toHaveLength(0)
  })
})
