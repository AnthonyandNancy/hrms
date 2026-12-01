#!/usr/bin/env node
/**
 * Page-action manifest gate.
 *
 * Thin CLI over the shared builder/validator in generate_action_manifest.mjs.
 * The production CLI reads the generated manifest and validates it back against
 * the registry, OpenAPI, capability catalog and explicit gap list.
 *
 * The only public write exception is POST /v1/auth/login. It is in the
 * documented backend allowlist and intentionally carries no x-capability.
 */

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { buildActionManifest, renderPageActionsPhp, renderPageActionsTs, serializeManifestJson } from './generate_action_manifest.mjs'
import { fileURLToPath } from 'node:url'
import {
  ACTION_CONFIRM,
  ACTION_UI,
  CAPABILITY_PATTERN,
  GAP_OWNER_PATTERN,
  PENDING_PAGE_GAPS,
  PUBLIC_WRITE_EXCEPTIONS,
  WRITE_METHODS,
  buildActionDispositions,
  buildRegisteredResources,
  buildServiceIndex,
  parseActionDispositionCsv,
  renderActionDispositionCsv,
  renderRegisteredResourcesPhp,
  serializeRegisteredResourcesJson,
  validateActionDisposition,
  validateRegisteredResources,
  parseCapabilityCatalog,
  parseCapabilityCodes,
  parseOpenApi,
  parseRegistryPages,
  splitApi,
  validateActionManifest,
  validateCapabilityGaps,
  validateWorkbenchCoverage,
} from './generate_action_manifest.mjs'

export { PUBLIC_WRITE_EXCEPTIONS }

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failure = (message) => `parse error: ${message}`

const canonicalApi = (api) => {
  const { method, path } = splitApi(api)
  return `${method} ${path}`
}

function read(relativePath) {
  return readFileSync(resolve(repoRoot, relativePath), 'utf8')
}

function readJson(relativePath) {
  try {
    return JSON.parse(read(relativePath))
  } catch (error) {
    throw new Error(`${relativePath}: ${error.message}`)
  }
}

function emptyResult(failures, pageCount = 0) {
  return {
    ok: false,
    failures,
    errors: failures,
    pageCount,
    writePageCount: 0,
    pagesWithActions: 0,
    actionCount: 0,
    gapsUsed: 0,
    capabilityGapsRetained: 0,
    workbenchSkipped: [],
    publicWriteExceptionsUsed: [],
  }
}

function validatePublicException(exception, page, writeApis, openapiDocument, failures) {
  const label = `page ${page.name}`
  if (page.capability !== 'public') {
    failures.push(`${label}: public write exception requires capability 'public', found '${page.capability}'`)
    return false
  }
  if (writeApis.length !== 1 || writeApis[0] !== exception.api) {
    failures.push(`${label}: public write exception does not match write APIs ${writeApis.join(', ') || '(none)'}`)
    return false
  }
  const [method, path] = exception.api.split(' ', 2)
  const operation = openapiDocument.paths?.[path]?.[method.toLowerCase()]
  if (operation === null || operation === undefined) {
    failures.push(`${label}: public write exception ${exception.api} is not documented in OpenAPI`)
    return false
  }
  if (operation.operationId !== exception.operationId) {
    failures.push(`${label}: public write exception operationId '${operation.operationId}' != '${exception.operationId}'`)
    return false
  }
  if (!Array.isArray(operation.security) || operation.security.length > 0) {
    failures.push(`${label}: public write exception ${exception.api} must explicitly declare security: []`)
    return false
  }
  return true
}

/**
 * Pure audit entry point.
 *
 * New signature:
 *   auditActionManifest({ manifest, registry, openapi, gaps = [], catalog })
 *
 * Legacy fixture signature (still used by scripts/tests): pass registrySource,
 * catalogSource and openapiSource instead. Only this fixture bridge reads the
 * registry's hand-written `actions:`; the production gate never does.
 */
export function auditActionManifest(options) {
  if (options?.registrySource !== undefined) return auditLegacyFixture(options)
  return auditGeneratedManifest(options)
}

function auditGeneratedManifest({
  manifest,
  registry,
  openapi,
  gaps = [],
  capabilityGaps = [],
  catalog,
  serviceIndex,
  publicWriteExceptions = PUBLIC_WRITE_EXCEPTIONS,
}) {
  const failures = []
  const pages = registry
  const openapiDocument = openapi
  let capabilities = catalog

  if (!Array.isArray(pages)) failures.push(failure('registry pages must be an array'))
  if (openapiDocument === null || typeof openapiDocument !== 'object') {
    failures.push(failure('OpenAPI document is required'))
  }
  if (capabilities === undefined) failures.push(failure('capability catalog is required'))
  if (failures.length > 0) return emptyResult(failures, pages?.length ?? 0)

  if (!(capabilities instanceof Set)) capabilities = new Set(capabilities)
  const manifestPages = manifest?.pages ?? {}
  const actions = Object.values(manifestPages).flat()

  for (const page of pages) {
    if (new Set(page.requiredApis).size !== page.requiredApis.length) {
      failures.push(`page ${page.name}: requiredApis contains duplicates`)
    }
  }

  const actionKeys = new Set()
  for (const [pageCode, pageActions] of Object.entries(manifestPages)) {
    if (!Array.isArray(pageActions)) {
      failures.push(`${pageCode}: manifest actions must be an array`)
      continue
    }
    for (const action of pageActions) {
      const label = `page ${pageCode} action ${action.key || '(missing key)'}`
      if (action.pageCode !== pageCode) {
        failures.push(`${label}: pageCode ${String(action.pageCode)} != ${pageCode}`)
      }
      if (actionKeys.has(action.key)) failures.push(`${label}: duplicate action key`)
      actionKeys.add(action.key)
      if (typeof action.capability !== 'string' || !CAPABILITY_PATTERN.test(action.capability)) {
        failures.push(`${label}: invalid capability '${String(action.capability)}'`)
      }
      if (typeof action.capability === 'string' && !capabilities.has(action.capability)) {
        failures.push(`${label}: unknown capability ${action.capability}`)
      }
      if (action.disposition !== undefined && action.disposition !== 'PAGE_ACTION') {
        failures.push(`${label}: ${action.disposition} must not appear in the page action matrix`)
      }
      if (!ACTION_UI.includes(action.ui)) failures.push(`${label}: invalid ui '${String(action.ui)}'`)
      if (action.confirm !== undefined && !ACTION_CONFIRM.includes(action.confirm)) {
        failures.push(`${label}: invalid confirm '${String(action.confirm)}'`)
      }
      const actionMethod = splitApi(action.api).method
      if (!WRITE_METHODS.includes(actionMethod)) {
        failures.push(`${label}: write page action API must use POST/PUT/PATCH/DELETE, found '${actionMethod}'`)
      }
      if (typeof action.label !== 'string' || action.label.trim() === '') {
        failures.push(`${label}: label is required`)
      }
      if (!Array.isArray(action.anchorTypes) || action.anchorTypes.length === 0) {
        failures.push(`${label}: anchorTypes must be a non-empty array`)
      }
      if (typeof action.fieldProfileMax !== 'string' || !/^P[0-3]_[A-Z_]+$/.test(action.fieldProfileMax)) {
        failures.push(`${label}: invalid fieldProfileMax '${String(action.fieldProfileMax)}'`)
      }
    }
  }

  const validation = validateActionManifest({
    pages,
    manifest,
    openapi: openapiDocument,
    gaps,
    requireGapReason: true,
    requireLabels: true,
    publicWriteExceptions,
    serviceIndex,
  })
  failures.push(...validation.errors)

  const capabilityValidation = validateCapabilityGaps({
    capabilityGaps,
    pages,
    catalog: [...capabilities],
    openapi: openapiDocument,
    requireReason: true,
  })
  failures.push(...capabilityValidation.errors)

  const workbenchValidation = validateWorkbenchCoverage({
    pages,
    manifest,
    serviceIndex,
  })
  failures.push(...workbenchValidation.errors)

  let writePageCount = 0
  let pagesWithActions = 0
  for (const page of pages) {
    if (page.requiredApis.some((api) => WRITE_METHODS.includes(splitApi(api).method))) writePageCount += 1
    if ((manifestPages[page.name] ?? []).length > 0) pagesWithActions += 1
  }

  const covered = new Set(actions.map((action) => canonicalApi(action.api)))
  const gapsUsed = gaps.filter((gap) => (
    !covered.has(canonicalApi(gap.api)) && GAP_OWNER_PATTERN.test(String(gap.owner))
  )).length

  return {
    ok: failures.length === 0,
    failures,
    errors: failures,
    pageCount: pages.length,
    writePageCount,
    pagesWithActions,
    actionCount: actions.length,
    gapsUsed,
    capabilityGapsRetained: capabilityValidation.retained.length,
    workbenchSkipped: workbenchValidation.skipped,
    publicWriteExceptionsUsed: validation.publicWriteExceptionsUsed ?? [],
  }
}

/**
 * Transitional fixture bridge for the pre-manifest unit tests. It reads the
 * fixture registry's hand-written actions solely to reproduce the historical
 * assertion messages; the production CLI never takes this path.
 */
function auditLegacyFixture({
  registrySource,
  catalogSource,
  openapiSource,
  publicWriteExceptions = PUBLIC_WRITE_EXCEPTIONS,
}) {
  const failures = []
  let pages
  let capabilities
  let openapiDocument

  try {
    pages = parseRegistryPages(registrySource, { includeActions: true })
  } catch (error) {
    failures.push(failure(error.message))
  }
  try {
    capabilities = parseCapabilityCodes(catalogSource)
  } catch (error) {
    failures.push(failure(error.message))
  }
  try {
    openapiDocument = parseOpenApi(openapiSource)
  } catch (error) {
    failures.push(failure(error.message))
  }

  if (pages === undefined || capabilities === undefined || openapiDocument === undefined) {
    return emptyResult(failures, pages?.length ?? 0)
  }

  const exceptionByPage = new Map(publicWriteExceptions.map((exception) => [exception.pageCode, exception]))
  const publicWriteExceptionsUsed = []
  let writePageCount = 0
  let pagesWithActions = 0
  let actionCount = 0

  for (const page of pages) {
    const label = `page ${page.name}`
    if (new Set(page.requiredApis).size !== page.requiredApis.length) {
      failures.push(`${label}: requiredApis contains duplicates`)
    }

    const writeApis = page.requiredApis.filter((api) => WRITE_METHODS.includes(splitApi(api).method))
    if (writeApis.length === 0) continue
    writePageCount += 1
    if (page.actions.length > 0) pagesWithActions += 1
    actionCount += page.actions.length

    if (page.actions.length === 0) {
      const exception = exceptionByPage.get(page.name)
      if (exception !== undefined && validatePublicException(exception, page, writeApis, openapiDocument, failures)) {
        publicWriteExceptionsUsed.push(`${page.name}: ${exception.api}`)
      } else if (exception === undefined) {
        failures.push(`${label}: write page declares no action`)
      }
      continue
    }

    const coveredApis = new Set()
    const actionKeys = new Set()
    for (const action of page.actions) {
      const actionLabel = `${label} action ${action.key || '(missing key)'}`
      if (actionKeys.has(action.key)) failures.push(`${actionLabel}: duplicate action key`)
      actionKeys.add(action.key)

      if (!CAPABILITY_PATTERN.test(action.capability)) {
        failures.push(`${actionLabel}: invalid capability '${action.capability}'`)
      }
      if (!capabilities.has(action.capability)) {
        failures.push(`${actionLabel}: unknown capability ${action.capability}`)
      }
      if (!ACTION_UI.includes(action.ui)) {
        failures.push(`${actionLabel}: invalid ui '${action.ui}'`)
      }
      if (action.confirm !== undefined && !ACTION_CONFIRM.includes(action.confirm)) {
        failures.push(`${actionLabel}: invalid confirm '${action.confirm}'`)
      }

      const { method, path } = splitApi(action.api)
      if (!WRITE_METHODS.includes(method)) {
        failures.push(`${actionLabel}: write page action API must use POST/PUT/PATCH/DELETE, found '${method}'`)
      }
      if (!page.requiredApis.includes(action.api)) {
        failures.push(`${actionLabel}: API ${action.api} is not in requiredApis`)
      }
      coveredApis.add(action.api)

      const operation = openapiDocument.paths?.[path]?.[method.toLowerCase()]
      if (operation === undefined) {
        failures.push(`${actionLabel}: ${action.api} is not documented in OpenAPI`)
        continue
      }
      if (operation['x-capability'] !== action.capability) {
        failures.push(
          `${actionLabel}: OpenAPI x-capability ${String(operation['x-capability'])} != ${action.capability}`,
        )
      }
    }

    for (const writeApi of writeApis) {
      if (!coveredApis.has(writeApi)) failures.push(`${label}: write API ${writeApi} has no declared action`)
    }
  }

  for (const exception of publicWriteExceptions) {
    if (!pages.some((page) => page.name === exception.pageCode)) {
      failures.push(`public write exception references unknown page ${exception.pageCode}`)
    }
  }

  return {
    ok: failures.length === 0,
    failures,
    errors: failures,
    pageCount: pages.length,
    writePageCount,
    pagesWithActions,
    actionCount,
    gapsUsed: 0,
    publicWriteExceptionsUsed,
  }
}

function main() {
  let result
  let pages
  let openapiDocument
  let catalogEntries
  let manifestDocument
  let gapDocument
  let actionInput
  let generatedResources
  let generatedDispositions
  try {
    pages = parseRegistryPages(read('frontend/src/router/registry.ts'))
    openapiDocument = parseOpenApi(read('docs/openapi/openapi.yaml'))
    catalogEntries = parseCapabilityCatalog(read('backend/app/Modules/IAM/Authorization/CapabilityCatalog.php'))
    manifestDocument = readJson('docs/generated/page-actions.json')
    actionInput = readJson('docs/generated/action-input.json')
    gapDocument = readJson('docs/audit/2026-11-26-v2-action-gaps.json')
    generatedResources = readJson('docs/generated/registered-resources.json')
    generatedDispositions = parseActionDispositionCsv(read('docs/implementation/v27/action-disposition.csv'))
    if (!Array.isArray(actionInput.actions)) throw new Error('action-input.json must contain an actions array')
    if (!Array.isArray(gapDocument.gaps)) throw new Error('gap document must contain a gaps array')
    if (gapDocument.capabilityGaps !== undefined && !Array.isArray(gapDocument.capabilityGaps)) {
      throw new Error('gap document capabilityGaps must be an array')
    }

    result = auditActionManifest({
      manifest: manifestDocument,
      registry: pages,
      openapi: openapiDocument,
      catalog: new Set(catalogEntries.map((entry) => entry.code)),
      gaps: gapDocument.gaps,
      capabilityGaps: gapDocument.capabilityGaps ?? [],
      serviceIndex: buildServiceIndex(),
    })
  } catch (error) {
    console.error(`actions:check FAIL: ${error.message}`)
    process.exitCode = 1
    return
  }

  if (!result.ok) {
    console.error('actions:check FAIL')
    for (const error of result.errors) console.error(`  - ${error}`)
    process.exitCode = 1
    return
  }

  let expectedJson
  let expectedTs
  let expectedPhp
  let expectedResourcesJson
  let expectedResourcesPhp
  let expectedDispositionsCsv
  try {
    const manifest = buildActionManifest({
      pages,
      catalog: catalogEntries,
      openapi: openapiDocument,
      actions: actionInput.actions,
      gaps: gapDocument.gaps,
      serviceIndex: buildServiceIndex(),
    })
    const baseResources = buildRegisteredResources({
      pages,
      catalog: catalogEntries,
      openapi: openapiDocument,
      actions: actionInput.actions,
    })
    const dispositions = buildActionDispositions({
      actions: actionInput.actions,
      gaps: gapDocument.gaps,
      capabilityGaps: gapDocument.capabilityGaps ?? [],
      resources: baseResources,
    })
    const resources = buildRegisteredResources({
      pages,
      catalog: catalogEntries,
      openapi: openapiDocument,
      actions: actionInput.actions,
      dispositions,
    })
    const resourceValidation = validateRegisteredResources({
      resources,
      pages,
      catalog: catalogEntries,
      openapi: openapiDocument,
      actions: actionInput.actions,
      dispositions,
    })
    const dispositionValidation = validateActionDisposition({
      actions: dispositions,
      gaps: gapDocument,
      resources,
      expectedCounts: { pageActions: 150, writeGaps: 94, capabilityGaps: 8 },
    })
    const validationErrors = [...resourceValidation.errors, ...dispositionValidation.errors]
    if (validationErrors.length > 0) {
      console.error('actions:check FAIL')
      for (const error of validationErrors) console.error(`  - ${error}`)
      process.exitCode = 1
      return
    }
    expectedJson = serializeManifestJson(manifest)
    expectedTs = renderPageActionsTs(manifest)
    expectedPhp = renderPageActionsPhp(manifest)
    expectedResourcesJson = serializeRegisteredResourcesJson(resources)
    expectedResourcesPhp = renderRegisteredResourcesPhp(resources)
    expectedDispositionsCsv = renderActionDispositionCsv(dispositions)
    generatedResources = resources
  } catch (error) {
    console.error(`actions:check FAIL: regeneration failed: ${error.message}`)
    process.exitCode = 1
    return
  }

  const generatedJson = read('docs/generated/page-actions.json')
  const generatedTs = read('frontend/src/generated/pageActions.ts')
  const generatedPhp = read('backend/app/Modules/IAM/Authorization/pageActions.generated.php')
  const generatedResourcesJson = read('docs/generated/registered-resources.json')
  const generatedResourcesPhp = read('backend/app/Modules/IAM/Authorization/registeredResources.generated.php')
  const generatedResourceContractJson = read('docs/implementation/v27/resource-contract.json')
  const generatedDispositionsCsv = read('docs/implementation/v27/action-disposition.csv')
  const generatedFiles = [
    ['docs/generated/page-actions.json', generatedJson],
    ['frontend/src/generated/pageActions.ts', generatedTs],
    ['backend/app/Modules/IAM/Authorization/pageActions.generated.php', generatedPhp],
    ['docs/generated/registered-resources.json', generatedResourcesJson],
    ['backend/app/Modules/IAM/Authorization/registeredResources.generated.php', generatedResourcesPhp],
    ['docs/implementation/v27/resource-contract.json', generatedResourceContractJson],
    ['docs/implementation/v27/action-disposition.csv', generatedDispositionsCsv],
  ]
  for (const [path, contents] of generatedFiles) {
    if (!contents.endsWith('\n')) {
      console.error(`actions:check FAIL: ${path} must end with a newline`)
      process.exitCode = 1
      return
    }
  }

  const stale = [
    ['docs/generated/page-actions.json', expectedJson, generatedJson],
    ['frontend/src/generated/pageActions.ts', expectedTs, generatedTs],
    ['backend/app/Modules/IAM/Authorization/pageActions.generated.php', expectedPhp, generatedPhp],
    ['docs/generated/registered-resources.json', expectedResourcesJson, generatedResourcesJson],
    ['backend/app/Modules/IAM/Authorization/registeredResources.generated.php', expectedResourcesPhp, generatedResourcesPhp],
    ['docs/implementation/v27/resource-contract.json', expectedResourcesJson, generatedResourceContractJson],
    ['docs/implementation/v27/action-disposition.csv', expectedDispositionsCsv, generatedDispositionsCsv],
  ].filter(([, expected, actual]) => expected !== actual)
  if (stale.length > 0) {
    console.error('actions:check FAIL')
    for (const [path] of stale) {
      console.error(`  - ${path} is stale; run node scripts/generate_action_manifest.mjs`)
    }
    process.exitCode = 1
    return
  }

  const diskResourceValidation = validateRegisteredResources({
    resources: generatedResources,
    pages,
    catalog: catalogEntries,
    openapi: openapiDocument,
    actions: actionInput.actions,
    dispositions: generatedDispositions,
  })
  const diskDispositionValidation = validateActionDisposition({
    actions: generatedDispositions,
    gaps: gapDocument,
    resources: generatedResources,
    expectedCounts: { pageActions: 150, writeGaps: 94, capabilityGaps: 8 },
  })
  const diskErrors = [...diskResourceValidation.errors, ...diskDispositionValidation.errors]
  if (diskErrors.length > 0) {
    console.error('actions:check FAIL')
    for (const error of diskErrors) console.error(`  - ${error}`)
    process.exitCode = 1
    return
  }

  for (const pageGap of PENDING_PAGE_GAPS) {
    if (!pages.some((page) => page.name === pageGap.pageCode)) {
      console.log(`page gap ${pageGap.pageCode} (${pageGap.owner}): ${pageGap.reason}`)
    }
  }
  for (const skip of result.workbenchSkipped ?? []) {
    console.log(`workbench skip ${skip.pageCode} (${skip.owner}): ${skip.reason}`)
  }
  console.log(
    `actions:check OK (${Object.keys(generatedResources.pages).length} registered pages, `
    + `${Object.values(generatedResources.pages).flatMap((page) => page.actions).length} page actions, `
    + `${generatedResources.service_actions.length} service actions, ${result.gapsUsed} explicit write gaps, `
    + `${result.capabilityGapsRetained} owned capability gaps, ${result.publicWriteExceptionsUsed.length} public write exceptions)`,
  )
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
