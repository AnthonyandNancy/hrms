import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  PUBLIC_WRITE_EXCEPTIONS,
  auditActionManifest,
} from '../audit_action_manifest.mjs'
import { parseActionDispositionCsv } from '../generate_action_manifest.mjs'

const CATALOG = `
final class CapabilityCatalog
{
    private function build(): array
    {
        return [
            new CapabilityDefinition('people.employee.read', 'employee', ['read'], [], 'P1', 'low', null, 'Read.'),
            new CapabilityDefinition('people.employee.manage', 'employee', ['create'], [], 'P2', 'high', null, 'Manage.'),
        ];
    }
}
`

function registry({ actions = '[]', capability = 'people.employee.read', name = 'fixture-page' } = {}) {
  return `
    export const PAGE_REGISTRY: PageSpec[] = [
      {
        path: '/fixture',
        name: '${name}',
        componentKey: 'fixture/page',
        kind: 'workspace',
        capability: '${capability}',
        menu: { group: 'Fixture', label: 'Fixture', order: 1, icon: 'Grid' },
        layer: 'business',
        wave: 'Wave 5',
        requiredApis: ['GET /v1/fixture', 'POST /v1/fixture'],
        actions: ${actions},
        states: [...REQUIRED_STATES],
        e2e: ['fixture'],
        negativeTests: [...REQUIRED_NEGATIVE_TESTS],
      },
    ]
  `
}

function openapi({ xCapability = 'people.employee.manage', path = '/v1/fixture' } = {}) {
  return `
openapi: 3.1.0
info:
  title: Fixture
  version: 1.0.0
paths:
  ${path}:
    post:
      operationId: createFixture
      x-capability: ${xCapability}
      responses:
        "201":
          description: Created
`
}

function audit(overrides = {}) {
  return auditActionManifest({
    registrySource: registry(),
    catalogSource: CATALOG,
    openapiSource: openapi(),
    publicWriteExceptions: [],
    ...overrides,
  })
}

const validAction = `[
  {
    key: 'fixture.create',
    label: '新增',
    capability: 'people.employee.manage',
    api: 'POST /v1/fixture',
    ui: 'primary',
  },
]`

test('passes when a write page has a catalogued action matching OpenAPI', () => {
  const result = audit({ registrySource: registry({ actions: validAction }) })

  assert.equal(result.ok, true, result.failures.join('\n'))
  assert.deepEqual(result.failures, [])
  assert.equal(result.writePageCount, 1)
  assert.equal(result.pagesWithActions, 1)
  assert.equal(result.actionCount, 1)
})

test('fails when a write page has no declared action', () => {
  const result = audit()

  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /fixture-page: write page declares no action/)
})

test('fails when an action capability is not in CapabilityCatalog', () => {
  const result = audit({
    registrySource: registry({
      actions: validAction.replace('people.employee.manage', 'people.employee.invent'),
    }),
  })

  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /unknown capability people\.employee\.invent/)
})

test('fails when OpenAPI x-capability does not equal the action capability', () => {
  const result = audit({
    registrySource: registry({ actions: validAction }),
    openapiSource: openapi({ xCapability: 'people.employee.read' }),
  })

  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /x-capability people\.employee\.read != people\.employee\.manage/)
})

test('fails when an action API is missing from OpenAPI', () => {
  const result = audit({
    registrySource: registry({ actions: validAction }),
    openapiSource: openapi({ path: '/v1/other' }),
  })

  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /POST \/v1\/fixture is not documented in OpenAPI/)
})

test('allows only the explicit public login write exception', () => {
  assert.equal(PUBLIC_WRITE_EXCEPTIONS.length, 1)
  assert.deepEqual(PUBLIC_WRITE_EXCEPTIONS[0].pageCode, 'login')
  assert.deepEqual(PUBLIC_WRITE_EXCEPTIONS[0].api, 'POST /v1/auth/login')

  const loginRegistry = `
    export const PAGE_REGISTRY: PageSpec[] = [
      {
        path: '/login',
        name: 'login',
        componentKey: 'base/LoginView',
        kind: 'base',
        capability: 'public',
        menu: null,
        requiredApis: ['POST /v1/auth/login'],
        actions: [],
      },
    ]
  `
  const loginOpenApi = `
openapi: 3.1.0
paths:
  /v1/auth/login:
    post:
      operationId: login
      security: []
      responses:
        "200":
          description: Session issued
`
  const login = audit({
    registrySource: loginRegistry,
    openapiSource: loginOpenApi,
    publicWriteExceptions: PUBLIC_WRITE_EXCEPTIONS,
  })
  assert.equal(login.ok, true, login.failures.join('\n'))
  assert.deepEqual(login.publicWriteExceptionsUsed, ['login: POST /v1/auth/login'])

  const otherPublicPage = loginRegistry.replace("name: 'login'", "name: 'other-public'")
  const rejected = audit({
    registrySource: otherPublicPage,
    openapiSource: loginOpenApi,
    publicWriteExceptions: PUBLIC_WRITE_EXCEPTIONS,
  })
  assert.equal(rejected.ok, false)
  assert.match(rejected.failures.join('\n'), /other-public: write page declares no action/)
})

test('fails loudly when the registry or capability catalog cannot be parsed', () => {
  const noPages = audit({ registrySource: 'export const PAGE_REGISTRY: PageSpec[] = []' })
  assert.equal(noPages.ok, false)
  assert.match(noPages.failures.join('\n'), /parse error: no registry pages found/)

  const noCapabilities = audit({ catalogSource: 'final class CapabilityCatalog {}' })
  assert.equal(noCapabilities.ok, false)
  assert.match(noCapabilities.failures.join('\n'), /parse error: no CapabilityDefinition codes found/)
})

test('checked-in resource contract has complete page, service and disposition counts', () => {
  const resources = JSON.parse(readFileSync('docs/generated/registered-resources.json', 'utf8'))
  const dispositions = parseActionDispositionCsv(readFileSync('docs/implementation/v27/action-disposition.csv', 'utf8'))
  const pageActions = Object.values(resources.pages).flatMap((page) => page.actions)

  assert.equal(Object.keys(resources.pages).length, 37)
  assert.equal(pageActions.length, 150)
  assert.equal(resources.service_actions.length, 85)
  assert.equal(dispositions.length, 243)
  assert.equal(dispositions.filter((row) => row.disposition === 'PAGE_ACTION').length, 150)
  assert.equal(Object.hasOwn(resources.pages, 'system-permissions'), false)
  assert.ok(dispositions.every((row) => Object.values(row).every((value) => String(value).trim() !== '')))
})

test('gap source carries explicit dispositions and current measurement metadata', () => {
  const document = JSON.parse(readFileSync('docs/audit/2026-11-26-v2-action-gaps.json', 'utf8'))
  const allowed = new Set(['SERVICE_ACTION', 'INTERNAL_ACTION', 'DEPRECATED', 'NO_UI'])

  assert.equal(document.gaps.length, 85)
  assert.equal(document.capabilityGaps.length, 8)
  assert.ok(document.gaps.every((gap) => allowed.has(gap.disposition)))
  assert.ok(document.capabilityGaps.every((gap) => allowed.has(gap.disposition)))
  assert.ok(document.measurement.historical, 'The old measurement must be explicitly labelled historical.')
  assert.deepEqual(document.measurement.current, {
    measuredAt: '2026-12-01',
    capabilityGuardedWrites: 231,
    labelledWrites: 231,
    unlabelledWrites: 0,
    unguardedPublicWrites: ['POST /v1/auth/login', 'POST /v1/auth/mfa/challenge'],
    registeredPages: 37,
    pageActions: 150,
    uniquePageActionApis: 146,
    serviceActions: 85,
    writeGaps: 85,
    capabilityGaps: 8,
    dispositionRows: 243,
  })
})
