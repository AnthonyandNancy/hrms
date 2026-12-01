#!/usr/bin/env node
/**
 * V2.5 UI primitive and style gate.
 *
 * This gate parses every Vue single-file component with the official Vue SFC
 * compiler and walks the template AST. It replaces the V1 string search, which
 * skipped shared components and could be defeated by formatting or attributes.
 *
 * The pure `auditUiPrimitives` entry point accepts already parsed template
 * nodes so fixtures do not need the compiler. The repository CLI parses real
 * SFCs and scans style sources for global resets and hardcoded values.
 *
 * Legitimate semantic HTML, chart SVG and the shared primitives themselves are
 * allowed only through the explicit exception registry below. Every exception
 * names a reason, an owner and an expiry date.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const RAW_CONTROLS = new Set(['input', 'select', 'textarea', 'button', 'details'])
const RAW_TABLES = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'])
const RAW_FORM = new Set(['form'])
const OVERLAYS = new Set(['el-drawer', 'el-dialog'])

/**
 * Approved exceptions. Paths are repository-relative POSIX paths. An exception
 * may narrow itself to a tag; an exact tag match is preferred over a directory
 * prefix so a broad exception cannot silently cover new code.
 */
export const EXCEPTIONS = [
  {
    path: 'frontend/src/shared/ui/FormDrawer.vue',
    tags: ['el-drawer', 'el-dialog', 'button', 'form-drawer'],
    reason: 'Shared overlay primitive encapsulates the Element Plus drawer lifecycle and its discard confirmation.',
    owner: 'Shared UI',
    expires: '2027-06-30',
  },
  {
    path: 'frontend/src/shared/ui/FormDialog.vue',
    tags: ['el-dialog', 'button', 'form-dialog'],
    reason: 'Shared overlay primitive encapsulates the Element Plus dialog lifecycle.',
    owner: 'Shared UI',
    expires: '2027-06-30',
  },
  {
    path: 'frontend/src/shared/ui/BusinessForm.vue',
    tags: ['button', 'el-form'],
    reason: 'BusinessForm is the shared Element Plus form adapter and its field-error jump control.',
    owner: 'Shared UI',
    expires: '2027-06-30',
  },
  {
    path: 'frontend/src/shared/ui/SearchPanel.vue',
    tags: ['form', 'el-form'],
    reason: 'SearchPanel owns the semantic search form used by shared filters.',
    owner: 'Shared UI',
    expires: '2027-06-30',
  },
  {
    path: 'frontend/src/components/PageErrorBoundary.vue',
    tags: ['button'],
    reason: 'The error boundary must render a recovery button even if Element Plus failed to load.',
    owner: 'Shared UI',
    expires: '2027-06-30',
  },
  {
    path: 'frontend/src/views/LoginView.vue',
    tags: ['form', 'el-dialog'],
    reason: 'The authentication forms are native so login remains usable before Element Plus hydration; the single expiry notice is a non-form dialog.',
    owner: 'Authentication UI',
    expires: '2027-06-30',
  },
]

/**
 * Global/shared style sources must use the single V2.5 token layer. Scoped page
 * styles are migrated module by module in later steps, so they are not yet
 * forced through this list; their raw controls and overlays still are.
 */
const GLOBAL_STYLE_PATHS = [
  'frontend/src/styles/shell.css',
  'frontend/src/shared/theme/',
  'frontend/src/shared/ui/',
  'frontend/src/layouts/',
  'frontend/src/views/LoginView.vue',
  'frontend/src/modules/reporting/pages/DashboardPage.vue',
  'frontend/src/styles/main.css',
]

const STYLE_FORBIDDEN = [
  { pattern: /transition\s*:\s*all\b/i, label: 'transition: all' },
  { pattern: /--el-drawer-padding-primary\s*:\s*0\b/, label: 'zero global drawer padding' },
  { pattern: /\.el-(drawer|dialog)\b[^{]*\{[^}]*(padding|margin)\s*:\s*0\b/i, label: 'global overlay padding reset' },
  { pattern: /#[0-9a-f]{3,8}\b/i, label: 'hardcoded hex color' },
  { pattern: /\b(?:padding|margin|gap)\s*:\s*\d+px\b/i, label: 'hardcoded spacing' },
  { pattern: /^\.page\s*\{[^}]*max-width\s*:/i, label: 'legacy centered .page max-width' },
  { pattern: /^\.filters\s*\{/i, label: 'legacy .filters layout owner' },
  { pattern: /#176375\b/i, label: 'legacy green primary hover' },
]

const ROOT_PAGE_PADDING_SELECTORS = new Map([
  ['frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue', '.payroll-detail'],
  ['frontend/src/modules/payroll/pages/PayrollWorkspacePage.vue', '.payroll-workspace'],
  ['frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue', '.movement-detail'],
  ['frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue', '.movement-workspace'],
  ['frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue', '.performance-detail'],
  ['frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue', '.performance-workspace'],
  ['frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue', '.leave-workspace'],
  ['frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue', '.overtime-workspace'],
])

const MANUAL_ID = /^(?:employment|employee|person|assignment|orgUnit|org_unit|department|position|contract|scheme|shift|policy|benefit|plan|approver|user|role|manager|owner)(?:_?id|_?code)$/i
const PERMANENT_PICKER_SELECTORS = ['ul[role="listbox"]', 'ul[role="listbox"]', '[role="listbox"]']
const FORM_CONTROL_SELECTORS = [
  'el-input',
  'el-select',
  'el-date-picker',
  'el-input-number',
  'el-checkbox',
  'el-radio-group',
  'el-switch',
  // Compact object pickers and date wrappers are field controls too. Without
  // them a hand-written <label> around <EmployeePicker> passed the audit even
  // though it bypasses ElFormItem labels, props and field errors.
  'employee-picker',
  'department-picker',
  'position-picker',
  'contract-picker',
  'salary-scheme-picker',
  'business-date-picker',
  'attendance-date-time-picker',
]

function toPosix(value) {
  return value.replaceAll('\\', '/')
}

function cssRules(source) {
  const rules = []
  const stack = []
  let boundary = 0

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (character === '{') {
      const selector = source.slice(boundary, index).trim()
      stack.push({ selector, bodyStart: index + 1 })
      boundary = index + 1
    } else if (character === '}') {
      const rule = stack.pop()
      if (rule !== undefined && rule.selector !== '' && !rule.selector.startsWith('@')) {
        rules.push({ selector: rule.selector, declarations: source.slice(rule.bodyStart, index) })
      }
      boundary = index + 1
    }
  }

  return rules
}

function cssDeclarations(source) {
  return source.split(';').flatMap((declaration) => {
    const separator = declaration.indexOf(':')
    if (separator < 0) return []
    return [{
      property: declaration.slice(0, separator).trim().toLowerCase(),
      value: declaration.slice(separator + 1).trim(),
    }]
  })
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length
}

function tagOf(node) {
  return typeof node?.tag === 'string' ? node.tag.toLowerCase() : ''
}

function walk(node, visitor, parent = null) {
  if (node === null || typeof node !== 'object') return
  visitor(node, parent)

  for (const child of node.children ?? []) walk(child, visitor, node)
  for (const branch of node.branches ?? []) {
    for (const child of branch.children ?? []) walk(child, visitor, node)
  }

  // v-for renders a child through a FOR node whose source/children differ.
  if (node.type === 11 && node.source) walk(node.source, visitor, node)
}

function walkChildren(node, visitor) {
  for (const child of node.children ?? []) {
    if (child === null || typeof child !== 'object') continue
    visitor(child)
    walkChildren(child, visitor)
  }
}

function attrValue(node, names) {
  for (const prop of node.props ?? []) {
    const propName = typeof prop.name === 'string' ? prop.name.toLowerCase() : ''
    if (!names.includes(propName)) continue
    if (prop.type === 6) return prop.value?.content ?? ''
    if (prop.type === 7) return typeof prop.exp?.content === 'string' ? prop.exp.content : null
  }
  return undefined
}

function isException(path, tag) {
  return EXCEPTIONS.some((exception) => {
    if (exception.path !== path) return false
    return exception.tags === undefined || exception.tags.includes(tag)
  })
}

/**
 * Pure AST audit. `files` entries are { path, nodes, source? } where nodes are
 * template AST root children. Returns deterministic failures.
 */
export function auditUiPrimitives({ files = [] } = {}) {
  const failures = []

  for (const file of files) {
    const path = toPosix(file.path)
    if (!path.endsWith('.vue')) continue

    const roots = Array.isArray(file.nodes) ? file.nodes : []
    for (const root of roots) {
      walk(root, (node, parent) => {
        const tag = tagOf(node)
        if (tag === '') return
        const line = node.loc?.start?.line ?? (file.source ? lineOf(file.source, node.loc?.start?.offset ?? 0) : 0)

        if (RAW_CONTROLS.has(tag) && !isException(path, tag)) {
          failures.push(`${path}:${line}: raw <${tag}> must use an Element Plus control or shared primitive`)
        }
        if (RAW_TABLES.has(tag) && !isException(path, tag)) {
          failures.push(`${path}:${line}: raw <${tag}> must use the shared table contract`)
        }
        if (RAW_FORM.has(tag) && !isException(path, tag)) {
          failures.push(`${path}:${line}: raw <form> must use BusinessForm`)
        }
        if (OVERLAYS.has(tag) && !isException(path, tag)) {
          failures.push(`${path}:${line}: <${tag}> must use FormDrawer/FormDialog`)
        }

        const type = String(attrValue(node, ['type']) ?? '').toLowerCase()
        if ((tag === 'input' || tag === 'el-input') && ['date', 'datetime-local', 'month', 'time', 'week'].includes(type)) {
          failures.push(`${path}:${line}: native ${type} input must use ElDatePicker/ElTimePicker`)
        }

        for (const prop of node.props ?? []) {
          const name = typeof prop.name === 'string' ? prop.name : ''
          const bound = prop.type === 7
            ? String(prop.exp?.content ?? '').trim()
            : name
          const matched = MANUAL_ID.exec(bound)?.[0]
          if (matched !== undefined && (tag === 'input' || tag === 'el-input' || tag === 'el-input-number')) {
            failures.push(`${path}:${line}: manual foreign-key field ${matched} must use an object picker`)
          }
        }

        // A select whose bound model names a foreign key is a manual-ID control
        // even when the visible options come from a list.
        if (tag === 'select' || tag === 'el-select') {
          const bound = (node.props ?? [])
            .filter((prop) => prop.type === 7)
            .map((prop) => String(prop.exp?.content ?? '').trim())
            .find((value) => MANUAL_ID.test(value))
          if (bound !== undefined) {
            failures.push(`${path}:${line}: foreign-key select must use an object picker`)
          }
        }

        // A permanent listbox inside an object picker means the directory is
        // always rendered instead of using a compact select/tree-select.
        if (tag === 'ul' && String(attrValue(node, ['role']) ?? '').toLowerCase() === 'listbox') {
          failures.push(`${path}:${line}: permanent picker listbox must use a compact picker`)
        }

        // Business forms must expose real ElFormItem labels. A control directly
        // inside BusinessForm without an ElFormItem in between is a manual
        // top-label field and bypasses prop/rules/error handling.
        if (FORM_CONTROL_SELECTORS.includes(tag) && parent !== null && tagOf(parent) === 'business-form') {
          failures.push(`${path}:${line}: form control must be wrapped in BusinessField/ElFormItem`)
        }

        // A form control inside an ElFormItem without a prop cannot participate
        // in validation or server field error mapping.
        if (FORM_CONTROL_SELECTORS.includes(tag) && parent !== null && tagOf(parent) === 'el-form-item') {
          const prop = attrValue(parent, ['prop'])
          if (prop === undefined || prop === null || String(prop).trim() === '') {
            failures.push(`${path}:${line}: ElFormItem must declare a prop for its form control`)
          }
        }

        // Legacy business forms wrapped a field control in a hand-written
        // label. That bypasses ElFormItem labels, props and field errors.
        // Pure semantic labels (checkbox/radio naming) remain valid.
        if (tag === 'label') {
          const controls = []
          walkChildren(node, (child) => {
            const childTag = tagOf(child)
            if (FORM_CONTROL_SELECTORS.includes(childTag)) controls.push(childTag)
          })
          const semanticOnly = controls.length > 0
            && controls.every((control) => control === 'el-checkbox' || control === 'el-radio-group')
          if (controls.length > 0 && !semanticOnly && !isException(path, 'label')) {
            failures.push(`${path}:${line}: hand-written <label> must use BusinessField for form controls (${[...new Set(controls)].join(', ')})`)
          }
        }

        // Native controls nested in a slot are still native controls; the walk
        // already visits them, so no special case is required.
        void parent
      })
    }
  }

  return { ok: failures.length === 0, failures: [...new Set(failures)].sort() }
}

/**
 * Scan CSS/SCSS/Vue style blocks for global design-system violations.
 */
export function auditStyles({ files = [] } = {}) {
  const failures = []

  for (const file of files) {
    const path = toPosix(file.path)
    const source = String(file.source ?? '').replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
    const lines = source.split('\n')

    const rules = cssRules(source)
    if (path === 'frontend/src/shared/ui/PageShell.vue') {
      const bodyRules = rules.filter((rule) => rule.selector.split(',').some((selector) => selector.trim() === '.page-shell__body'))
      const bodyDeclarations = bodyRules.flatMap((rule) => cssDeclarations(rule.declarations))
      const hasVerticalLayout = bodyDeclarations.some(({ property, value }) => property === 'display' && value === 'flex')
        && bodyDeclarations.some(({ property, value }) => property === 'flex-direction' && value === 'column')
      const hasVerticalGap = bodyDeclarations.some(({ property, value }) =>
        (property === 'gap' || property === 'row-gap') && value === 'var(--v25-space-4)',
      )
      if (!hasVerticalLayout || !hasVerticalGap) {
        failures.push(`${path}: PageShell body must use a vertical flex layout and own vertical spacing with the V2.6 token`)
      }
    }

    const rootSelector = ROOT_PAGE_PADDING_SELECTORS.get(path)
    if (rootSelector !== undefined) {
      const rootRules = rules.filter((rule) => rule.selector.split(',').some((selector) => selector.trim() === rootSelector))
      const hasRootPadding = rootRules.some((rule) => cssDeclarations(rule.declarations).some(({ property }) =>
        property === 'padding' || property.startsWith('padding-'),
      ))
      if (hasRootPadding) failures.push(`${path}: ${rootSelector} must not own duplicate outer page padding`)
    }

    if (path === 'frontend/src/modules/people/contracts/components/ContractFormDrawer.vue'
      && /\.contract-form__grid\s*\{[^}]*grid-template-columns\s*:\s*repeat\(\s*2\s*,/s.test(source)) {
      failures.push(`${path}: contract fields must use BusinessForm layout, not a nested fixed two-column grid`)
    }

    for (const [index, line] of lines.entries()) {
      const globalStyle = GLOBAL_STYLE_PATHS.some((prefix) => path.startsWith(prefix))
      const tokensFile = path.startsWith('frontend/src/shared/theme/')
      const mainStylesheet = path === 'frontend/src/styles/main.css'

      for (const rule of STYLE_FORBIDDEN) {
        if (!globalStyle) continue
        if (!rule.pattern.test(line)) continue
        if (tokensFile && (rule.label === 'hardcoded hex color' || rule.label === 'hardcoded spacing')) continue
        // main.css predates the token migration. Its palette/spacing debt is
        // tracked separately, but the V2.6 legacy layout selectors below are
        // enforced immediately.
        if (mainStylesheet && (rule.label === 'hardcoded hex color' || rule.label === 'hardcoded spacing')) continue
        failures.push(`${path}:${index + 1}: ${rule.label}`)
      }
    }
  }

  return { ok: failures.length === 0, failures }
}

let compilerPromise = null
function importCompiler() {
  compilerPromise ??= import(pathToFileURL(resolve(repoRoot, 'node_modules/.pnpm/@vue+compiler-sfc@3.5.46/node_modules/@vue/compiler-sfc/dist/compiler-sfc.esm-browser.js')).href)
  return compilerPromise
}

function walkFiles(directory, extensions, output) {
  for (const entry of readdirSync(directory)) {
    const absolute = join(directory, entry)
    const stat = statSync(absolute)
    if (stat.isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist') continue
      walkFiles(absolute, extensions, output)
    } else if (extensions.some((extension) => entry.endsWith(extension))) {
      output.push(absolute)
    }
  }
  return output
}

export async function auditRepository({ root = repoRoot } = {}) {
  const compiler = await importCompiler()
  const sourceRoot = join(root, 'frontend/src')
  const vueFiles = walkFiles(sourceRoot, ['.vue'], []).sort()
  const files = vueFiles.map((absolute) => {
    const source = readFileSync(absolute, 'utf8')
    const parsed = compiler.parse(source, { filename: absolute })
    return {
      path: toPosix(relative(root, absolute)),
      nodes: parsed.descriptor.template?.ast?.children ?? [],
      source,
    }
  })

  const primitiveReport = auditUiPrimitives({ files })

  // Style scanning covers shared CSS plus every SFC style block. The theme
  // token files are the only place allowed to declare raw hex and pixel spacing.
  const styleFiles = []
  styleFiles.push(...walkFiles(sourceRoot, ['.css', '.scss'], []).map((absolute) => ({
    path: toPosix(relative(root, absolute)),
    source: readFileSync(absolute, 'utf8'),
  })))
  for (const absolute of vueFiles) {
    const source = readFileSync(absolute, 'utf8')
    for (const match of source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)) {
      styleFiles.push({
        path: toPosix(relative(root, absolute)),
        source: match[1],
      })
    }
  }
  const styleReport = auditStyles({ files: styleFiles })

  const failures = [...primitiveReport.failures, ...styleReport.failures]
  return { ok: failures.length === 0, failures, scannedVueFiles: vueFiles.length }
}

function isMainModule() {
  if (process.argv[1] === undefined) return false
  return resolve(process.argv[1]) === fileURLToPath(import.meta.url)
}

async function main() {
  let report
  try {
    report = await auditRepository()
  } catch (error) {
    report = { ok: false, failures: [error instanceof Error ? error.message : String(error)] }
  }
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  if (!report.ok) process.exitCode = 1
}

if (isMainModule()) void main()
