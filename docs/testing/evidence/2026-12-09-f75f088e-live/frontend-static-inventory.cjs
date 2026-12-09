'use strict'

// Run from repository root; never evaluate repo code or execute the application.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { createRequire } = require('node:module')
const posix = path.posix

const COMMIT = 'f75f088e43251a6ac4fbe4cf64c8c599081c5391'
const PREFIX = 'frontend-static-inventory'
const OUT = 'docs/testing/evidence/2026-12-09-f75f088e-live'
const SRC = 'frontend/src/'
const FLAGS = process.argv.slice(2)
assert(FLAGS.length <= 1 && [undefined, '--write', '--check'].includes(FLAGS[0]),
  'usage: node .../frontend-static-inventory.cjs [--write|--check]')
const mode = FLAGS[0] || '--check'
const git = (args, opts = {}) => execFileSync('git', args, { maxBuffer: 64 << 20, ...opts })
const line = (x) => String(x ?? '').replace(/\s+/g, ' ').trim()
const uniq = (xs) => [...new Set(xs)]
const sort = (xs) => [...xs].sort()
const compact = (xs) => xs.filter(Boolean)
const csv = (xs) => xs.join(' ; ')
const bump = (o, k) => { o[k] = (o[k] ?? 0) + 1 }
const tally = (xs) => xs.reduce((out, x) => { bump(out, x); return out }, {})
const listCounts = (obj) => Object.keys(obj).sort().map((k) => k + ' ' + obj[k]).join(' / ')
const quote = (x) => String.fromCharCode(96) + x + String.fromCharCode(96)
const md = (x) => line(x).replace(/\|/g, '\|')
const root = git(['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const outDir = fs.realpathSync(path.resolve(root, OUT))
assert.equal(outDir, path.join(fs.realpathSync(root), ...OUT.split('/')), 'evidence directory must not redirect elsewhere')
assert.equal(git(['rev-parse', '--verify', COMMIT + '^{commit}'], { encoding: 'utf8' }).trim(), COMMIT)
const tree = git(['rev-parse', COMMIT + '^{tree}'], { encoding: 'utf8' }).trim()
const local = createRequire(path.join(root, 'frontend/package.json'))
const { parse } = local('vue/compiler-sfc')
const vueVersion = local('vue/package.json').version
const ts = local('typescript')
assert.equal(vueVersion, '3.5.46')
assert.equal(ts.version, '5.9.3')

const blobs = new Map(git(['ls-tree', '-rz', COMMIT, '--', SRC])
  .toString('utf8').split('\0').filter(Boolean).map((record) => {
    const tab = record.indexOf('\t')
    const [mode, type, oid] = record.slice(0, tab).split(' ')
    assert(type === 'blob' && mode !== '120000')
    return [record.slice(tab + 1), oid]
  }))
const vueFiles = sort([...blobs.keys()].filter((f) => f.endsWith('.vue')))
assert.equal(vueFiles.length, 219)
const batch = git(['cat-file', '--batch'], { input: vueFiles.map((f) => blobs.get(f)).join('\n') + '\n' })
let offset = 0
const sources = new Map()
for (const file of vueFiles) {
  const next = batch.indexOf(10, offset)
  const [oid, type, size] = batch.toString('ascii', offset, next).split(' ')
  assert.equal(oid, blobs.get(file))
  assert.equal(type, 'blob')
  const end = next + 1 + Number(size)
  const body = batch.toString('utf8', next + 1, end)
  assert.equal(batch[end], 10)
  assert.equal(Buffer.byteLength(body), Number(size))
  sources.set(file, body)
  offset = end + 1
}
assert.equal(offset, batch.length)
function source(file) {
  assert(blobs.has(file), 'not in pinned frontend tree: ' + file)
  if (!sources.has(file)) {
    sources.set(file, git(['show', COMMIT + ':' + file], { encoding: 'utf8' }))
  }
  return sources.get(file)
}
const ast = (body, file) => ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const literal = (x) => x && (ts.isStringLiteralLike(x) || ts.isNumericLiteral(x)
  ? x.text : x.kind === ts.SyntaxKind.TrueKeyword ? 'true' : x.kind === ts.SyntaxKind.FalseKeyword ? 'false' : '')
const uncast = (x) => {
  while (x && (ts.isAsExpression(x) || ts.isSatisfiesExpression(x) || ts.isParenthesizedExpression(x))) x = x.expression
  return x
}
const objProps = (obj) => {
  obj = uncast(obj)
  return obj && ts.isObjectLiteralExpression(obj)
    ? new Map(obj.properties.filter(ts.isPropertyAssignment)
      .filter((p) => p.name && (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)))
      .map((p) => [p.name.text, p.initializer]))
    : new Map()
}
function variable(sf, name) {
  const decl = sf.statements.filter(ts.isVariableStatement)
    .flatMap((stmt) => [...stmt.declarationList.declarations]).find((d) => d.name.getText(sf) === name)
  return uncast(decl?.initializer)
}
function readTS(file) {
  const sf = ast(source(file), file)
  assert.equal(sf.parseDiagnostics.length, 0, file)
  return sf
}
const loc = (file, sf, n, base = 0) => {
  const p = sf.getLineAndCharacterOfPosition(n.getStart(sf))
  return file + ':' + (p.line + 1 + base) + ':' + (p.character + 1)
}
const stringArray = (n) => ts.isArrayLiteralExpression(n) ? n.elements.map(literal).filter(Boolean) : []
const vueImports = (file, refs) => new Map([...objProps(refs)].map(([key, v]) => {
  const m = v.getText().match(/\bimport\(['"]([^'"]+\.vue)['"]\)/)
  assert(m, key)
  return [key, resolve(file, m[1])]
}))
function resolve(file, spec) {
  if (spec.startsWith('@/')) return SRC + spec.slice(2)
  if (spec.startsWith('.')) return posix.normalize(posix.join(posix.dirname(file), spec))
  return ''
}
const ROUTER = SRC + 'router/index.ts'
const REGISTRY = SRC + 'router/registry.ts'
const LOADERS = SRC + 'router/pageComponents.ts'
const ACTIONS = SRC + 'generated/pageActions.ts'
const UI_PERMISSIONS = SRC + 'generated/uiBusinessPermissions.ts'
const registrySf = readTS(REGISTRY)
const componentsSf = readTS(LOADERS)
assert.equal(variable(componentsSf, 'DOMAIN_LOADERS').elements.length, 0)
const base = vueImports(LOADERS, variable(componentsSf, 'BASE_VIEWS'))
const moduleLoaders = new Map(['reporting/pages', 'time/workspaces', 'payroll/pages', 'people/pages',
  'talent/pages', 'platform/pages'].map((mod) => {
  const file = SRC + 'modules/' + mod + '/index.ts'
  return [mod, vueImports(file, variable(readTS(file), 'PAGE_COMPONENTS'))]
}))
const reportingKeys = stringArray(variable(componentsSf, 'REPORTING_KEYS').arguments[0])
function pageLoader(k) {
  if (base.has(k)) return base.get(k)
  const tryModules = [...(reportingKeys.includes(k) ? ['reporting/pages'] : []), 'time/workspaces', 'payroll/pages', 'people/pages']
  if (!k.startsWith('hr/')) {
    if (['performance/', 'recruitment/', 'training/'].some((p) => k.startsWith(p))) tryModules.push('talent/pages')
    else if (['dashboard/', 'reports/', 'notices/', 'account', 'system/', 'workflow',
      'benefits', 'notifications'].some((p) => k.startsWith(p))) tryModules.push('platform/pages')
  }
  return tryModules.map((m) => moduleLoaders.get(m).get(k)).find(Boolean) ?? ''
}

const actionSf = readTS(ACTIONS)
const actionObject = variable(actionSf, 'PAGE_ACTIONS')
const actionManifest = JSON.parse(actionObject.getText(actionSf))
const actionLocations = new Map([...objProps(actionObject)].flatMap(([code, arr]) =>
  arr.elements.map((n) => [code + '\0' + literal(objProps(n).get('key')), loc(ACTIONS, actionSf, objProps(n).get('key'))])))
const uiSf = readTS(UI_PERMISSIONS)
const uiNode = variable(uiSf, 'UI_BUSINESS_PERMISSIONS')
const uiRows = uiNode.elements.map((n) => ({ ...JSON.parse(n.getText(uiSf)), source: loc(UI_PERMISSIONS, uiSf, n) }))
const actions = Object.entries(actionManifest).flatMap(([code, entries]) => entries.map((row) => {
  assert.equal(row.pageCode, code)
  return { ...row, source: actionLocations.get(code + '\0' + row.key) }
}))
assert.equal(actions.length, new Set(actions.map((a) => a.key)).size)
const pages = variable(registrySf, 'PAGE_REGISTRY').elements.map((entry) => {
  const o = objProps(entry), s = (k) => literal(o.get(k)) ?? ''
  const menu = objProps(o.get('menu'))
  const actions = o.get('actions')
  const actionPage = ts.isCallExpression(actions) ? literal(actions.arguments[0]) : ''
  assert(!actionPage || actionPage === s('name'), 'unexpected action reassignment')
  const loader = pageLoader(s('componentKey'))
  return {
    code: s('name'), route: s('path'), layer: s('layer'), kind: s('kind'),
    title: s('title') || literal(menu.get('label')) || s('name'),
    menuGroup: literal(menu.get('group')), menuLabel: literal(menu.get('label')), menuOrder: literal(menu.get('order')),
    capability: s('capability'), requiredRead: s('requiredRead'), detailOf: s('detailOf'),
    key: s('componentKey'), entry: loader || SRC + 'components/ResourcePage.vue', fallback: !loader,
    source: loc(REGISTRY, registrySf, o.get('path')), actionPage,
    requiredApis: stringArray(o.get('requiredApis')),
  }
})
assert.equal(pages.length, 38)
assert.deepEqual(tally(pages.map((p) => p.layer)), { base: 4, business: 23, platform: 11 })
assert.deepEqual(tally(pages.map((p) => p.kind)), { base: 4, workspace: 17, detail: 7, governance: 10 })
assert.equal(new Set(pages.map((p) => p.route)).size, pages.length)
assert.equal(new Set(pages.map((p) => p.code)).size, pages.length)
assert.deepEqual(sort(compact(pages.map((p) => p.actionPage))), sort(Object.keys(actionManifest)))
const childName = 'system-page-ui-permissions'
const childSource = source(ROUTER)
const childLines = childSource.split(/\r?\n/)
const childLine = childLines.findIndex((s) => s.includes("name: '" + childName + "'"))
const childPath = childLines[childLine - 1].match(/path: '([^']+)'/)[1]
const childEntry = childLines[childLine + 1].match(/import\('([^']+)'\)/)[1]
const parentPage = pages.find((p) => p.code === 'system-pages')
assert(childLine > 0 && childSource.includes("permissionKey: 'platform.page-ui-permissions', operation: 'read'"))
pages.push({
  code: childName, route: parentPage.route + '/' + childPath, kind: 'child', layer: 'router',
  title: '页面业务权限', detailOf: parentPage.code, capability: parentPage.capability,
  entry: resolve(ROUTER, childEntry), source: ROUTER + ':' + (childLine + 1),
  actionPage: '', requiredApis: [], key: '', uiGuard: 'platform.page-ui-permissions.read',
})
assert(pages.every((p) => vueFiles.includes(p.entry)))
assert.equal(pages.filter((p) => p.menuGroup).length, 27)
const navGroups = stringArray(variable(readTS(SRC + 'router/navigation.ts'), 'GROUP_ORDER'))

const prop = (p) => p.type === 6 ? p.name : p.name === 'bind' && !p.arg ? 'v-bind' : p.arg
  ? ({ bind: ':', on: '@', slot: '#', model: 'v-model:' }[p.name] ?? ('v-' + p.name + ':')) + p.arg.content
  : 'v-' + p.name
const val = (p) => p.type === 6 ? (p.value?.content ?? '') : (p.exp?.content ?? '')
const own = (n, name) => n.props.find((p) => prop(p) === name)
const attr = (n, name) => own(n, name) || own(n, ':' + name)
const value = (n, name) => { const p = attr(n, name); return p ? val(p) : '' }
const raw = (p) => p ? line(p.loc.source) : ''
const at = (f, n) => f + ':' + n.loc.start.line + ':' + n.loc.start.column
const tagName = (tag) => tag.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
const records = (tags) => new Set(tags.split(' '))
const inputTags = records('input select textarea el-input el-input-number el-input-tag el-select el-select-v2 el-tree-select el-date-picker el-time-picker el-time-select el-switch el-checkbox el-checkbox-group el-radio-group el-upload el-cascader el-slider el-rate el-color-picker business-date-picker business-time-picker attendance-date-time-picker as-of-date-picker date-range-picker employee-picker department-picker position-picker contract-picker case-picker salary-scheme-picker payroll-run-picker')
const actionTags = records('a button el-button router-link el-dropdown-item')
const options = records('option optgroup el-option el-option-group el-radio el-radio-button')
const widgets = records('el-dropdown el-dropdown-menu el-pagination el-tree el-table table el-tabs el-tab-pane el-collapse el-collapse-item el-dialog el-drawer el-form form fieldset data-table workspace-tabs navigation-tabs form-dialog form-drawer business-form search-panel import-wizard')
const formHosts = records('form el-form business-form form-dialog form-drawer el-dialog el-drawer')
const fieldHosts = records('business-field search-field el-form-item label')
const displayTags = records('el-table-column el-descriptions-item dt th')
const displayRenderers = records('money-text masked-field status-badge')
const gates = records('can action-gate ui-permission-gate capability-gate')
const shared = (file) => file.startsWith(SRC + 'shared/ui/') || file.startsWith(SRC + 'components/')
const app = SRC + 'App.vue'
const shell = SRC + 'layouts/AppShell.vue'
const builtIns = records('router-view router-link suspense transition transition-group keep-alive teleport')
const nodes = []
const special = []
const descriptorRows = []
const edges = new Map()
const sharedSites = []
const probeKeys = new Set(actions.map((a) => a.key))
const actionRefs = new Map()
const addActionRef = (key, source) => {
  if (probeKeys.has(key)) {
    if (!actionRefs.has(key)) actionRefs.set(key, new Set())
    actionRefs.get(key).add(source)
  }
}

function localVueImports(sf, file) {
  const found = new Map()
  const add = (alias, spec, kind) => {
    const to = resolve(file, spec)
    if (to.endsWith('.vue')) {
      assert(blobs.has(to), file + ' import missing from pinned tree: ' + to)
      found.set(tagName(alias), { to, kind, alias })
    }
  }
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteralLike(stmt.moduleSpecifier)) {
      const def = stmt.importClause
      if (def?.name && !def.isTypeOnly) add(def.name.text, stmt.moduleSpecifier.text, 'static')
    } else if (ts.isVariableStatement(stmt)) {
      for (const d of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer || !ts.isCallExpression(d.initializer)) continue
        if (d.initializer.expression.getText(sf) !== 'defineAsyncComponent') continue
        ts.forEachChild(d.initializer, function walk(n) {
          if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments.length === 1) {
            const spec = literal(n.arguments[0])
            if (spec) add(d.name.text, spec, 'async-literal')
          }
          ts.forEachChild(n, walk)
        })
      }
    }
  }
  return found
}
function textOf(n) {
  if (n.type === 2) return n.content
  if (n.type === 5) return n.loc.source
  if (n.type !== 1) return ''
  return compact(n.children.map(textOf)).join(' ')
}
function clipText(s) {
  const normalized = line(s)
  return normalized.length > 160 ? normalized.slice(0, 159) + '…' : normalized
}
function roleList(n, parents) {
  const t = tagName(n.tag)
  const flags = []
  const hasHandler = (re) => n.props.some((p) => p.type === 7 && p.name === 'on' &&
    (re.test(p.arg?.content ?? '')) && !!p.exp?.content?.trim())
  if (actionTags.has(t) || hasHandler(/^(?:click|dblclick|command)$/) ||
    (['el-checkbox', 'el-switch'].includes(t) && hasHandler(/^(?:change|update:model-value|update:modelValue)$/))) flags.push('action')
  if (inputTags.has(t)) flags.push('input')
  if (widgets.has(t)) flags.push('widget')
  if (options.has(t)) flags.push('option')
  if (fieldHosts.has(t)) flags.push('field-host')
  if (displayTags.has(t)) flags.push('display')
  if (displayRenderers.has(t)) flags.push('display-renderer')
  if (gates.has(t)) flags.push('gate')
  if (['component', 'router-view'].includes(t)) flags.push('outlet')
  if (['h1', 'page-shell'].includes(t)) flags.push('heading')
  if (t === 'search-field' || (t === 'el-table-column' && (!!attr(n, 'filters') || !!attr(n, 'filter-method')))) flags.push('filter-def')
  const lookup = inputTags.has(t) && (attr(n, 'filterable') || attr(n, 'remote'))
  if (lookup) flags.push('option-search-signal')
  if (inputTags.has(t)) {
    if (parents.some((p) => ['search-field','search-panel'].includes(tagName(p.tag)))) flags.push('filter-input-explicit')
    else if (t === 'as-of-date-picker' || t === 'date-range-picker' || (!lookup &&
      n.props.some((p) => /^(?:v-model(?::.*)?|:?(?:label|aria-label|name|placeholder|data-testid|model-value|modelValue|value))$/.test(prop(p)) &&
        /搜索|筛选|过滤|查询|(?:search|filter|keyword)|(?:\bq\b)|asOfInput/i.test(val(p))))) flags.push('filter-input-candidate')
  }
  if (t === 'data-table' && (attr(n, 'show-search') || attr(n, 'showSearch') || attr(n, 'search-value') || attr(n, 'searchValue') || own(n, '@search') || own(n, '@update:search-value'))) flags.push('filter-host-candidate')
  if (hasHandler(/^(?:click|change|tab-change)$/) && n.props.some((p) => p.name === 'on' && /^(?:set|apply|select|change|reset|clear|toggle)/.test(val(p)) && val(p).includes('Filter'))) flags.push('filter-trigger-signal')
  if (attr(n, 'sortable') || hasHandler(/^sort-change$/)) flags.push('sort-signal')
  return flags
}

for (const file of vueFiles) {
  const content = source(file)
  const { descriptor, errors } = parse(content, { filename: file, sourceMap: false })
  assert.equal(errors.length, 0, file + ' Vue parse errors: ' + JSON.stringify(errors))
  assert(descriptor.template?.ast, file + ' has no Vue template AST')
  const imports = new Map()
  const used = new Set()
  for (const block of compact([descriptor.script, descriptor.scriptSetup])) {
    const sf = ast(block.content, file + '.ts')
    assert.equal(sf.parseDiagnostics.length, 0, file + ' TS parse errors')
    const baseLine = block.loc.start.line - 1
    for (const [alias, entry] of localVueImports(sf, file)) imports.set(alias, entry)
    ts.forEachChild(sf, function visit(n) {
      if (ts.isStringLiteralLike(n)) addActionRef(n.text, loc(file, sf, n, baseLine))
      if (ts.isObjectLiteralExpression(n)) {
        const o = objProps(n), label = o.get('label')
        const keyNode = ['key', 'name', 'prop', 'value', 'id', 'code'].map((k) => o.get(k)).find((x) => x && literal(x))
        if (label && literal(label) && keyNode) {
          const owners = []
          for (let p = n.parent; p && !ts.isSourceFile(p); p = p.parent) {
            if (ts.isPropertyAssignment(p) || ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p)) {
              if (p.name) owners.push(p.name.getText(sf))
            }
          }
          const owner = owners.find((o) => /columns(?:For)?$|tabs$|filter(?:s|rows)$|fields$|options$/i.test(o))
          if (owner) {
            const family = /columns(?:For)?$/i.test(owner) ? 'column' : /tabs$/i.test(owner) ? 'tab'
              : /filters?$|filterrows$/i.test(owner) ? 'filter' : /fields$/i.test(owner) ? 'field' : 'option'
            descriptorRows.push({
              file, source: loc(file, sf, n, baseLine), family, owners: owners.reverse().join(' > '),
              key: literal(keyNode), label: literal(label), options: line(o.get('options')?.getText(sf) ?? ''),
              type: literal(o.get('type')), required: line(o.get('required')?.getText(sf) ?? ''),
            })
          }
        }
      }
      ts.forEachChild(n, visit)
    })
  }
  edges.set(file, [])
  function walk(n, ancestors = [], siblings = [], index = 0) {
    if (n.type !== 1) {
      ;(n.children || []).forEach((c, i, xs) => walk(c, ancestors, xs, i))
      return
    }
    const t = tagName(n.tag)
    const edge = imports.get(t)
    if (edge) {
      edges.get(file).push({ ...edge, source: at(file, n), tag: n.tag })
      used.add(t)
    } else if (n.tagType === 1 && !t.startsWith('el-') && !builtIns.has(t) && t !== 'component') {
      // Recursive self references and the installed icon set do not add a Vue source edge.
      if (!(file === shell && t === 'nav-tree-node') && t !== tagName(posix.basename(file, '.vue')) &&
          !['arrow-down', 'arrow-right', 'arrow-left', 'bell', 'close', 'expand', 'fold', 'lock',
            'menu', 'refresh', 'setting', 'view'].includes(t)) {
        special.push({ kind: 'unresolved-component', file, source: at(file, n), family: n.tag, detail: raw(attr(n, 'is')) })
      }
    }
    const chain = [...ancestors, n]
    const flags = roleList(n, ancestors)
    if (edge && shared(edge.to)) flags.push('shared-use')
    if (edge && edge.kind !== 'static') flags.push('async-use')
    const guardsOf = (entries) => entries.flatMap((p) => {
      const gate = gates.has(tagName(p.tag))
      const guardProps = p.props.filter((q) => /^v-(?:if|else-if|else|show)$/.test(prop(q)) ||
        (gate && /^(?::)?(?:capability|capabilities|page-code|action-key|permission-key|operation|required-read|all|any|mode)$/.test(prop(q))))
      return guardProps.length ? ['<' + p.tag + '> ' + guardProps.map(raw).join(' ')] : []
    })
    const loops = chain.flatMap((p) => p.props.filter((q) => q.name === 'for').map((q) => ({ p, q })))
    const slot = [...chain].reverse().map((p) => p.props.find((q) => q.name === 'slot')).find(Boolean)
    if (flags.length) {
      const fieldHost = [...ancestors].reverse().find((p) => fieldHosts.has(tagName(p.tag)))
      const formHost = [...ancestors].reverse().find((p) => formHosts.has(tagName(p.tag)))
      const isFieldLabel = flags.includes('input') || flags.includes('field-host') || flags.includes('display')
      const labelAttrs = compact(['label', 'aria-label', 'title', 'placeholder', 'action-label', 'active-text', 'inactive-text'].map((k) => raw(attr(n, k))))
      const inheritedLabel = isFieldLabel && fieldHost ? raw(attr(fieldHost, 'label')) : ''
      const label = csv(compact([...labelAttrs, inheritedLabel, flags.some((f) => ['action', 'display', 'field-host', 'heading', 'option'].includes(f))
        ? clipText(textOf(n)) : '']))
      const displayNext = t === 'dt' ? siblings.slice(index + 1).find((s) => s.type === 1) : null
      const modelAttrs = n.props.filter((p) => /^(?:v-model(?::.*)?|:?model(?:-value|Value)|:?checked|:?value|:?prop|:?name|:?file-list|:?columns|:?filters|:?tabs)$/.test(prop(p))
        || (flags.includes('input') && p.name === 'model'))
      const anchorGate = [...chain].reverse().find((p) => tagName(p.tag) === 'action-gate' && own(p, 'action-key'))
      const gateKey = anchorGate ? val(own(anchorGate, 'action-key')) : ''
      if (gateKey && flags.includes('action')) addActionRef(gateKey, at(file, n))
      if (t === 'action-gate' && own(n, 'action-key')) addActionRef(val(own(n, 'action-key')), at(file, n))
      nodes.push({
        file, source: at(file, n), tag: n.tag, flags, label,
        binding: csv(compact([...modelAttrs.map(raw), fieldHost ? raw(attr(fieldHost, 'prop')) : '',
          displayNext?.tag === 'dd' ? clipText(textOf(displayNext)) : ''])),
        selectors: csv(compact(['data-testid', 'aria-label', 'id', 'name', 'role'].map((k) => raw(attr(n, k))))),
        handlers: csv(n.props.filter((p) => p.type === 7 && p.name === 'on').map(raw)),
        conditions: csv(guardsOf(chain)), repeat: csv(loops.map(({p, q}) => at(file, p) + ' ' + raw(q))),
        slot: raw(slot), modifiers: csv(n.props.filter((p) =>
          /^:?(?:disabled|readonly|required|clearable|sortable|type|aria-pressed|command|to|href|native-type|multiple|rules|trigger|filterable|whitelist|defaults)$/.test(prop(p))).map(raw)),
        form: formHost ? at(file, formHost) : '', fieldHost: fieldHost ? at(file, fieldHost) : '',
        target: edge?.to ?? '', literalKey: gateKey,
        literalGatePage: anchorGate && own(anchorGate, 'page-code') ? val(own(anchorGate, 'page-code')) : '',
      })
    }
    const loop = own(n, 'v-for')
    if (loop) special.push({ kind: 'template-loop', file, source: at(file, n), family: n.tag,
      detail: raw(loop) + (value(n, 'key') ? ' ; key=' + value(n, 'key') : '') })
    if (['component', 'router-view', 'slot'].includes(t)) {
      special.push({ kind: 'render-slot/outlet', file, source: at(file, n), family: n.tag, detail: csv(n.props.map(raw)) })
    }
    if (edge && (shared(edge.to) || edge.kind !== 'static')) {
      sharedSites.push({ kind: shared(edge.to) ? 'shared-host' : 'async-literal', file, source: at(file, n),
        family: n.tag, detail: edge.kind + ' → ' + edge.to + (guardsOf(chain).length ? ' ; ' + csv(guardsOf(chain)) : '') })
    }
    n.children.forEach((c, i, xs) => walk(c, chain, xs, i))
  }
  walk(descriptor.template.ast)
  for (const [alias, edge] of imports) {
    if (!used.has(alias)) special.push({ kind: 'import-without-template-tag', file, source: file,
      family: edge.alias, detail: edge.kind + ' → ' + edge.to })
  }
}

// A static edge requires a matched template component alias, not just an import.
// Shared primitives and literal async paths are included in graph, but counted separately.
function graph(roots) {
  const reached = new Map()
  const queue = roots.map((f) => [f, 0])
  for (let i = 0; i < queue.length; i++) {
    const [f, asyncOnly] = queue[i]
    if (reached.has(f) && reached.get(f) <= asyncOnly) continue
    reached.set(f, asyncOnly)
    for (const edge of edges.get(f)) queue.push([edge.to, asyncOnly || Number(edge.kind !== 'static')])
  }
  return reached
}
const appGraph = graph([app, shell])
const pageGraphs = new Map(pages.map((p) => [p.code, graph([p.entry])]))
const pageRefs = new Map(vueFiles.map((f) => [f, { static: [], async: [] }]))
for (const [code, deps] of pageGraphs) for (const [f, kind] of deps) pageRefs.get(f)[kind ? 'async' : 'static'].push(code)
function scope(f) {
  const ref = pageRefs.get(f)
  return shared(f) ? 'shared' : ref.static.length || ref.async.length ? 'page-local'
    : appGraph.has(f) ? 'app-shell' : 'not-joined'
}
const nodesByFile = new Map(vueFiles.map((f) => [f, []]))
for (const n of nodes) nodesByFile.get(n.file).push(n)
assert.equal(nodes.length, new Set(nodes.map((n) => n.source)).size)
const countRoles = (rows) => {
  const o = {}
  for (const n of rows) {
    for (const role of n.flags) bump(o, role)
    if (n.flags.some((r) => ['action', 'input', 'widget'].includes(r))) bump(o, 'control')
  }
  return o
}
const stats = (rows) => {
  const r = countRoles(rows)
  return {
    nodes: rows.length, controls: r.control ?? 0, actions: r.action ?? 0, inputs: r.input ?? 0,
    filters: r['filter-def'] ?? 0, filterInputs: r['filter-input-explicit'] ?? 0,
    filterCandidates: r['filter-input-candidate'] ?? 0, displayed: r.display ?? 0,
    fieldHosts: r['field-host'] ?? 0, widgets: r.widget ?? 0, options: r.option ?? 0,
    repeatedNodes: rows.filter((n) => !!n.repeat).length,
  }
}
const pageStats = new Map(pages.map((p) => {
  const partitions = { local: [], async: [], shared: [] }
  const graph = pageGraphs.get(p.code)
  for (const [file, kind] of graph) partitions[shared(file) ? 'shared' : kind ? 'async' : 'local'].push(file)
  return [p.code, { partitions, metrics: Object.fromEntries(Object.entries(partitions)
    .map(([key, fs]) => [key, stats(fs.flatMap((f) => nodesByFile.get(f)))])) }]
}))
const scopes = ['page-local', 'shared', 'app-shell', 'not-joined']
const scopeStats = Object.fromEntries(scopes.map((s) => [s, {
  files: vueFiles.filter((f) => scope(f) === s).length,
  ...stats(nodes.filter((n) => scope(n.file) === s)),
}]))
const localStatic = nodes.filter((n) => scope(n.file) === 'page-local' && pageRefs.get(n.file).static.length)
const localAsyncOnly = nodes.filter((n) => scope(n.file) === 'page-local' && !pageRefs.get(n.file).static.length)
const pageLocalFiles = vueFiles.filter((f) => scope(f) === 'page-local')
const staticFiles = pageLocalFiles.filter((f) => pageRefs.get(f).static.length)
const asyncOnlyFiles = pageLocalFiles.filter((f) => !pageRefs.get(f).static.length)
const localOccurrences = pages.flatMap((p) => pageStats.get(p.code).partitions.local.flatMap((f) => nodesByFile.get(f)))
const asyncOccurrences = pages.flatMap((p) => pageStats.get(p.code).partitions.async.flatMap((f) => nodesByFile.get(f)))
const reachableActionNodes = new Map()
for (const n of nodes) {
  if (!n.literalKey || !n.literalGatePage || !n.flags.includes('action') || !pageRefs.get(n.file).static.includes(n.literalGatePage)) continue
  const k = n.literalGatePage + '\0' + n.literalKey
  if (!reachableActionNodes.has(k)) reachableActionNodes.set(k, [])
  reachableActionNodes.get(k).push(n.source)
}
const results = new Map()
const relative = (suffix) => PREFIX + suffix
function writePart(suffix, text) { results.set(relative(suffix), text) }
function table(suffix, headers, rows) {
  assert(rows.every((r) => r.length === headers.length), suffix + ' row width')
  writePart(suffix, [headers, ...rows].map((row) => row.map(line).join('\t')).join('\n') + '\n')
}
const joined = (f) => [scope(f), pageRefs.get(f).static.join(','), pageRefs.get(f).async.join(','), appGraph.has(f) ? 'yes' : '']
const joinCols = ['scope', 'static_pages', 'async_only_pages', 'app_shell_graph']
const routeRecords = pages.length + 3
assert.equal(routeRecords, 42)
assert.equal(pages.filter((p) => p.layer !== 'router' && p.route.includes(':')).length, 7)
const metricCols = Object.keys(stats([]))
const orderedStats = (s) => metricCols.map((c) => s[c])
table('-nodes.tsv',
  ['source', ...joinCols, 'tag', 'roles', 'input_context', 'label_or_text', 'binding', 'selectors', 'handlers', 'conditions', 'repeat_at', 'slot', 'modifiers', 'form_host', 'field_host', 'shared_or_async_target', 'literal_action_page', 'literal_action_key'],
  nodes.map((n) => [n.source, ...joined(n.file), n.tag, n.flags.join(','), !n.flags.includes('input') ? ''
    : n.flags.includes('filter-input-explicit') ? 'SearchPanel/SearchField'
      : n.form ? 'form/overlay' : n.slot ? 'slot' : 'inline',
    n.label, n.binding, n.selectors, n.handlers, n.conditions, n.repeat, n.slot, n.modifiers, n.form, n.fieldHost,
    n.target, n.literalGatePage, n.literalKey]))
table('-sources.tsv', ['file', 'blob', ...joinCols, ...metricCols, 'matched_vue_children'],
  vueFiles.map((f) => [f, blobs.get(f), ...joined(f), ...orderedStats(stats(nodesByFile.get(f))),
    csv(edges.get(f).map((e) => e.source + ' ' + e.kind + ' → ' + e.to))]))
table('-pages.tsv',
  ['route', 'resolved_route_pattern', 'route_name', 'registry_page_code', 'layer', 'kind', 'registry_label', 'menu_group', 'menu_label', 'menu_order',
    'route_capability', 'required_read_declared', 'extra_route_ui_gate', 'parent', 'registry_source', 'component_key', 'entry_sfc', 'fallback',
    'static_local_sfc', 'async_only_local_sfc', 'shared_sfc', ...metricCols.map((k) => 'local_' + k),
    ...metricCols.map((k) => 'async_' + k), 'manifest_action_keys_count', 'ui_permission_rows_attributed_to_registry_code',
    'required_apis_declared', 'local_filter_definitions'],
  pages.map((p) => {
    const { partitions, metrics } = pageStats.get(p.code)
    const ui = uiRows.filter((r) => p.code === childName ? r.permission_key === 'platform.page-ui-permissions' : r.page_code === p.code)
    const pattern = p.code === childName ? p.route : p.route.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, (_, name) => ':' + name + String.raw`(\d+)`)
    return [p.route, pattern, p.code, p.code === childName ? parentPage.code : p.code, p.layer, p.kind, p.title, p.menuGroup,
      p.menuLabel, p.menuOrder, p.capability, p.requiredRead, p.uiGuard, p.detailOf, p.source, p.key, p.entry,
      p.fallback ? 'ResourcePage' : '', partitions.local.length, partitions.async.length, partitions.shared.length,
      ...orderedStats(metrics.local), ...orderedStats(metrics.async), actionManifest[p.actionPage]?.length ?? 0,
      ui.length, csv(p.requiredApis),
      csv(partitions.local.flatMap((f) => nodesByFile.get(f).filter((n) => n.flags.includes('filter-def'))
        .map((n) => n.source + ' ' + n.label + ' ' + n.binding)))]
  }))
table('-actions.tsv', ['manifest_source', 'page_code', 'action_key', 'label', 'capability', 'api', 'ui', 'confirm',
  'anchor_types', 'field_profile_max', 'disposition', 'services', 'same_page_literal_gate_action_nodes', 'other_sfc_literal_refs_non_exhaustive'],
  actions.map((a) => [a.source, a.pageCode, a.key, a.label, a.capability, a.api, a.ui, a.confirm,
    a.anchorTypes?.join(','), a.fieldProfileMax, a.disposition, a.services?.join(','),
    csv(reachableActionNodes.get(a.pageCode + '\0' + a.key) ?? []), csv(sort(actionRefs.get(a.key) ?? []))]))
table('-ui-permissions.tsv', ['source', 'page_code', 'permission_key', 'operation_key', 'kind', 'label',
  'operation_label', 'responsibility', 'order'], uiRows.map((r) => [r.source,
  r.page_code, r.permission_key, r.operation_key, r.kind, r.label_zh, r.operation_label_zh, r.responsibility_zh, r.sort_order]))
table('-descriptors.tsv', ['source', ...joinCols, 'family_candidate', 'owner_expression', 'key_or_value', 'label', 'type', 'required', 'option_expression'],
  descriptorRows.map((r) => [r.source, ...joined(r.file), r.family, r.owners, r.key, r.label, r.type, r.required, r.options]))
function note(kind, file, re, family, detail) {
  const index = source(file).split(/\r?\n/).findIndex((s) => re.test(s))
  assert(index >= 0, family)
  special.push({ kind, file, source: file + ':' + (index + 1), family, detail })
}
note('config-expandable', SRC + 'modules/people/employees/components/EmployeeProfileSection.vue', /const RESOURCE_CONFIG/,
  '员工档案子档案', '教育、经历、联系人、证件共用渲染器；字面列及字段候选见 descriptors；不能按每个类型乘以全部 v-if 分支。')
note('runtime-cardinality', SRC + 'modules/reporting/components/ReportRunner.vue', /props\.definition\.filters\)/,
  '报表动态筛选', '由选中报表 definition.filters 决定 key、类型、选项；1 个循环 SearchField 不等于 1 个实际筛选项。')
note('runtime-cardinality', SRC + 'modules/payroll/components/PayrollActionBar.vue', /const serverActions = props.allowedActions/,
  '薪资批次动作条', '模板重复实例取决于 allowedActions、状态与权限；不将一枚按钮展开为所有批次可执行动作。')
note('runtime-cardinality', SRC + 'modules/platform/components/RolePageTree.vue', /:data="visibleTree"/,
  '角色授权树', '页面树、动作树、目录展开与勾选由当前角色和编译/服务端投影决定。')
note('runtime-cardinality', SRC + 'modules/platform/components/RoleUiPermissionTree.vue', /:data="visibleTree"/,
  '角色业务权限树', '权限操作可按目录/页面/操作展开；不能把清单行数视为此组件所有可交互叶子数。')
note('runtime-cardinality', SRC + 'modules/platform/components/PageUiPermissionItemDialog.vue', /v-for="\(operation, index\) in form.operations"/,
  '页面业务权限条目编辑器', '可追加/移除的操作编辑行，源码只计一次字段模板。')
note('runtime-cardinality', SRC + 'router/navigation.ts', /export function visibleNavigationFromProjection/,
  '侧栏菜单', '静态 menu 元数据与 GROUP_ORDER 不锁定菜单发布版本、层级、用户权限、可见页和徽标。')
note('runtime-cardinality', SRC + 'shared/ui/ImportWizard.vue', /v-for="column in selectedDefinition.columns"/,
  '导入向导', '按导入定义展开模板字段，预览和行结果依赖上传内容；共享向导宿主与实现分别记账。')
note('route-conditional-share', SRC + 'modules/platform/pages/SystemPagePermissionWorkspace.vue', /<RouterView v-if="isUiPermissionChild"/,
  '页面与权限双入口', '两个注册入口复用条件面板；手写子路由只统计自己的 SFC 树。父布局的 RouterView/守卫不把兄弟面板并入该子路由。')
note('script-renderer', shell, /const NavTreeNode = defineComponent/,
  '侧栏本地渲染器', 'Vue h() 而非 SFC 模板；另查此文件的 RouterLink、目录 ElementButton 与递归子目录实现。')
note('script-renderer', shell, /aria-current/,
  '页节点链接', '链接目标 node.path，onClick 发 navigate；按服务端菜单节点重复。')
note('script-renderer', shell, /onClick.*toggle/,
  '目录展开按钮', '目录分支触发 toggle，读取 isOpen 与 children；目录数量未锁定。')
note('filter-legacy', SRC + 'modules/platform/components/PagePermissionDrawer.vue', /placeholder="搜索动作或能力"/,
  '页面权限抽屉', '搜索备选动作/能力，非 SearchField；父/兄弟面板是否挂载取决于权限和当前页面。')
note('filter-legacy', SRC + 'modules/platform/components/RolePageTree.vue', /aria-label="搜索页面或动作"/,
  '角色页面树', '页面和动作的树内查询，采用内联输入。')
note('filter-legacy', SRC + 'modules/platform/components/RoleUiPermissionTree.vue', /placeholder="搜索业务页面或操作"/,
  '角色业务权限树', '树内业务页面和操作的查询，采用内联输入。')
note('filter-trigger', SRC + 'modules/people/lifecycle/pages/MovementWorkspacePage.vue', /@click=.*setTypeFilter/,
  '异动类型快捷过滤', '按钮与 SearchField 的 typeFilter 有关；不会把标签实例当新增明示过滤定义。')
note('shared-conditional', SRC + 'components/DataTable.vue', /showSearch: false/,
  '通用表格搜索', '默认 showSearch=false；各宿主条件、列配置、空态和分页与数据关联，不能按宿主数等倍展开。')
for (const file of vueFiles.filter((f) => !pageRefs.get(f).static.length && !pageRefs.get(f).async.length && !appGraph.has(f))) {
  special.push({ kind: 'no-matched-page-or-shell-path', file, source: file, family: scope(file), detail: '本提取口径未接入，不等于运行时死代码。' })
}
const exceptions = [...special, ...sharedSites]
table('-dynamic-shared.tsv', ['kind', 'source', ...joinCols, 'family', 'detail'], exceptions.map((r) => [
  r.kind, r.source, ...(pageRefs.has(r.file) ? joined(r.file) : ['', '', '', '']), r.family, r.detail,
]))

const total = stats(nodes)
const statics = { files: staticFiles.length, ...stats(localStatic) }
const asyncOnly = { files: asyncOnlyFiles.length, ...stats(localAsyncOnly) }
const repeatsStatic = stats(localOccurrences)
const repeatsAsync = stats(asyncOccurrences)
const metric = (m) => [m.files, m.nodes, m.controls, m.actions, m.inputs, m.filters, m.filterInputs,
  m.filterCandidates, m.displayed, m.repeatedNodes].map((x) => x ?? '—').join(' | ')
assert.equal(Object.values(scopeStats).reduce((n, s) => n + s.files, 0), vueFiles.length)
assert.equal(Object.values(scopeStats).reduce((n, s) => n + s.nodes, 0), nodes.length)
assert.equal(statics.nodes + asyncOnly.nodes, scopeStats['page-local'].nodes)
assert.equal(repeatsStatic.nodes, pages.reduce((n, p) => n + pageStats.get(p.code).metrics.local.nodes, 0))
assert.equal(repeatsAsync.nodes, pages.reduce((n, p) => n + pageStats.get(p.code).metrics.async.nodes, 0))

const registry = pages.filter((p) => p.layer !== 'router')
const types = listCounts(tally(registry.map((p) => p.kind)))
const layers = listCounts(tally(registry.map((p) => p.layer)))
const menuGroups = uniq(compact(registry.map((p) => p.menuGroup)))
const actionApis = uniq(actions.map((a) => a.api))
const uiKeyCount = uniq(uiRows.map((r) => r.permission_key)).length
const uiPageCount = uniq(uiRows.map((r) => r.page_code)).length
const uiCombinations = uniq(uiRows.map((r) => [r.page_code, r.permission_key, r.operation_key].join('\0'))).length
const gatesFound = actions.filter((a) => reachableActionNodes.has(a.pageCode + '\0' + a.key)).length
const unknowns = tally(exceptions.map((n) => n.kind))
const declaredFilters = nodes.filter((n) => n.flags.includes('filter-def'))
const historical = 'docs/testing/_inventory_frontend.md'
const filename = (suffix) => '[' + relative(suffix) + '](' + relative(suffix) + ')'
const mdBody = [
  '# 前端静态目录：f75f088e',
  '',
  '> **仅静态证据；实机 NOT RUN。** 查阅的是 Git 提交 ' + quote(COMMIT) + '（树 ' + quote(tree) +
    '），不是并行修改的工作树或部署包。未启动浏览器、读业务数据、写业务记录或运行产品门禁。本文不证明实机可见性、交互结果或权限生效。',
  '',
  '## 分母与对账',
  '',
  '| 项目 | 锁定分母与口径 |',
  '|---|---|',
  '| 注册页（PAGE_REGISTRY） | **' + registry.length + '**；' + layers + '；' + types + '。源：' + quote(REGISTRY) + ' |',
  '| 独立页级路由模板 | **' + pages.length + '**：38 注册页 + 1 手写子页。' + quote(pages.at(-1).route) + ' 复用 ' + quote(parentPage.code) + ' 的 pageCode，并另设业务权限 read。 |',
  '| Vue Router 记录 | **' + routeRecords + '**：' + pages.length + ' 页级入口，外加 AppShell 父布局、home 与 catch-all；后二者是跳转入口。源：' + quote(ROUTER) + ' |',
  '| 菜单元数据 | **27** 个非空 registry menu，' + menuGroups.length + ' 个原始 group、' + navGroups.length + ' 个静态 GROUP_ORDER 目录位置；不是实机菜单数。 |',
  '| 组件装配 | ' + registry.filter((p) => !p.fallback).length + ' 个注册页解析为具体组件；ResourcePage fallback ' + registry.filter((p) => p.fallback).length + ' 页。不把 UI 权限子路由与父页两个面板一起计数。 |',
  '| 编译 PageAction | **' + actions.length + '** 唯一 key，' + Object.keys(actionManifest).length + ' 个已关联注册页、' + actionApis.length +
    ' 种字面 METHOD+path；' + listCounts(tally(actions.map((a) => a.ui))) + '。 |',
  '| 编译业务权限 | **' + uiRows.length + '** 行、' + uiKeyCount + ' 个 permission key、' + uiPageCount + ' 个 page code；' +
    uiCombinations + ' 个唯一 (page, permission, operation) 组合。不是 PageAction 数。 |',
  '| 源码全集 | **' + blobs.size + '** source tree blobs；其中 **' + vueFiles.length + '** 个 Vue SFC 均取得模板 AST，无解析错误。Vue ' +
    vueVersion + ' / TypeScript ' + ts.version + '（只用解析器）。 |',
  '',
  '## 控件、字段、过滤：以模板定义而非实机实例计数',
  '',
  '| 统计集合 | SFC | 目录行 | 控件 | 触发动作 | 输入字段 | 明示过滤定义 | 明示过滤输入 | 未分类筛选候选输入 | 显示字段锚点 | 含循环目录行 |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  '| 全部锁定 SFC（唯一） | ' + metric({ files: vueFiles.length, ...total }) + ' |',
  '| 页图普通连边并集（不含共享实现） | ' + metric(statics) + ' |',
  '| 仅沿字面异步连边接入（不含共享实现） | ' + metric(asyncOnly) + ' |',
  '| 共享实现，含无宿主的源码（唯一，不分摊） | ' + metric(scopeStats.shared) + ' |',
  '| 全局壳/应用，只计非共享实现（唯一） | ' + metric(scopeStats['app-shell']) + ' |',
  '| 未归入上述路径的本地 SFC（唯一） | ' + metric(scopeStats['not-joined']) + ' |',
  '| 39 页普通连边逐页累加（允许跨页重复） | ' + metric(repeatsStatic) + ' |',
  '| 39 页仅字面异步连边逐页累加（另列） | ' + metric(repeatsAsync) + ' |',
  '',
  '- **计数单位**：唯一 ' + quote('file:line:column') + ' 为一个符合规则的模板元素。' +
    '控件是 action（按钮、链接、下拉项、明确 click/command 等）、input（输入、选择、日期、上传、对象选择器等）与 widget（分页、表格、树、表单、标签页等）的并集。' +
    '同一开关可同时为输入和动作；不可把各列相加。属性、条件、点击/命令表达式、插槽、最近字段/表单宿主均保留。' +
    '静态按钮可能依赖 submit、父下拉或 slot；有或没有事件都不能表明是否可用。通用库的隐式内部控件未展开。',
  '- **字段**：输入字段不含 BusinessField/SearchField 宿主（这些有 field-host 标签）。显示字段为 el-table-column、el-descriptions-item、dt 和 th 锚点，含操作栏等结构列；不代表 API schema、全部页面文案、或字段实际披露。' +
    '表格配置候选另见 descriptors；未将 TS 配置或动态显示字段强行并入模板字段分母。全库有 ' + total.fieldHosts + ' 个字段宿主、' + total.options + ' 个选项模板。',
  '- **过滤**：明示定义取 SearchField 或带 filters/filter-method 绑定的 ElTableColumn；其中 ' +
    declaredFilters.filter((n) => n.repeat).length + ' 个受循环控制。明示过滤输入为 SearchPanel/SearchField 后代输入定义，一项定义可承载多个分支。' +
    '其他输入按绑定/标签中的搜索、筛选、filter、search 等信号列为候选，不计入明示定义；日期快捷项、行内搜索、排序、页签过滤须看对应事件和运行态，候选并非穷尽。' +
    'DataTable 的搜索宿主、选项搜索、排序及调用过滤函数的触发器单独打标，不算成实际过滤输入实例。不要把过滤定义、过滤输入、筛选候选相加。',
  '- **页图**：从路由组件入口，仅沿能匹配模板标签的本仓 .vue 默认导入及字面 defineAsyncComponent import，去重每页的源码文件。' +
    '不推断 JS render 函数、分支在角色下能否同时挂载、组件输出数量或库内部 DOM；保留解析不到的标签/未接入 SFC。' +
    '两条“页面与权限”入口的条件面板会跨页重复记账；唯一并集不会。独立子页只计自身组件，父壳不复制。' +
    'shared/ui 与 components 的模板实现单列；调用点可在对应页面出现。',
  '- **编译动作与模板并非 1:1**：' + gatesFound + ' 个清单 key 在其普通静态页图中找到显式同页 page-code + action-key 守卫下的动作节点。' +
    '其余不据此认定未实现；变量、配置或 capability/UI gate 等不计入该字面匹配。字面引用列只提供定位，不判定是否触发 API，也不判定权限。',
  '',
  '## 逐页索引（普通静态页图；不含共享实现、字面异步专属）',
  '',
  '| 页路由 | 标题 | 控件 | 触发动作 | 输入字段 | 明示过滤定义 | 显示字段锚点 | 编译动作 key |',
  '|---|---|---:|---:|---:|---:|---:|---:|',
  ...pages.map((p) => {
    const m = pageStats.get(p.code).metrics.local
    return '| ' + quote(p.route) + ' | ' + md(p.title) + ' | ' +
      [m.controls, m.actions, m.inputs, m.filters, m.displayed, actionManifest[p.actionPage]?.length ?? '—'].join(' | ') + ' |'
  }),
  '',
  '七个注册详情路径的参数由 router/index.ts 统一转为数字正则（见 pages.tsv 的 resolved_route_pattern 列）；手写 pageCode 子路径不套用该数字约束。路由模板数不是 URL 实例数。',
  '',
  '## 动态、共享、无法锁定项',
  '',
  '- ' + filename('-dynamic-shared.tsv') + ' 记录循环/动态 outlet、共享宿主、字面异步接入、无静态路径与定点说明：' +
    listCounts(unknowns) + '。循环和 slot 行是定义锚点，不能乘以运行时数据、条件、角色或状态。' +
    '重点另列报表定义筛选、员工子档案、薪资批次状态动作、IAM 授权树、页面业务权限的动态行和共享导入向导。',
  '- ' + filename('-descriptors.tsv') + ' 给出 ' + descriptorRows.length + ' 个 SFC 脚本对象字面量候选（' +
    listCounts(tally(descriptorRows.map((r) => r.family))) + '）；按具备字面 key/name/value/prop/id/code 和 label、外层 columns/tabs/fields 等命名提取。' +
    '是补充线索，可能未挂载或有重复；TS 内联模板表达式、跨文件配置、动态计算结果和没有字面 label 的情况不穷举。',
  '- **需要实机另证**：部署版本/编译包、服务端菜单与角色投影、实体/记录导致的行按钮、选择器或导入结果的真实数量、动态过滤选项与过滤结果、字段遮罩、可用/禁用/空态/失败态、以及每个动作的实际 API、持久化与下游结果。全部 NOT RUN。',
  '',
  '## 逐行证据与复核',
  '',
  '- ' + filename('-pages.tsv') + '：39 路由的入口、声明权限、菜单、注册 API、图规模、独立按页计数及明示过滤列表；子路由业务权限行是父注册编码的子集，勿二次汇总。',
  '- ' + filename('-nodes.tsv') + '：按源码位置找控件/触发器/字段/过滤；按 roles 精确分组、按 static_pages/async_only_pages 找页、按 scope 分离共享和全局组件。',
  '- ' + filename('-sources.tsv') + '：219 个 SFC 的 commit blob、每源计数和图边；shared 的调用点与实现区分。',
  '- ' + filename('-actions.tsv') + ' 和 ' + filename('-ui-permissions.tsv') + '：两套生成清单全量行及源码定位，动作另附窄口径字面交叉引用。',
  '- 从仓库根运行 ' + quote('node ' + OUT + '/' + relative('.cjs') + ' --check') + '：只读，重新解析并逐字节核对输出；' +
    quote('--write') + ' 仅重生成此目录同前缀证据。脚本以 git ls-tree 枚举、git cat-file 读已锁定 blob、git show 读取锁定路由和编译清单。' +
    'TSV 各字段压缩空白保留单行；源码定位以锁定提交为准。',
  '- ' + filename('-snapshot.json') + '：精确 commit/tree、解析器版本、分母摘要及 frontend/src 全部 Git blob，可核对读取对象。',
  '- 历史 ' + quote(historical) + ' 只作为线索；旧数字不带入。由于代码版本、动作和字段分类、字面异步与共享处理口径不同，不直接比较旧模板节点总数。',
  '',
]
writePart('.md', mdBody.join('\n'))
writePart('-snapshot.json', JSON.stringify({
  commit: COMMIT, tree, scope: 'frontend/src at pinned git objects', runtimeStatus: 'NOT RUN',
  parsers: { vue: vueVersion, typescript: ts.version },
  denominators: { registry: registry.length, pageRouteTemplates: pages.length, routeRecords,
    menuDeclarations: registry.filter((p) => p.menuGroup).length, manifestActions: actions.length,
    actionApis: actionApis.length, uiPermissionRows: uiRows.length, uiPermissionKeys: uiKeyCount,
    vueSfc: vueFiles.length, allVue: total, uniquePageLocalStatic: statics, uniqueLocalAsyncOnly: asyncOnly,
    scopes: scopeStats, perPageOccurrences: { static: repeatsStatic, async: repeatsAsync } },
  sourceBlobs: Object.fromEntries([...blobs].sort(([a], [b]) => a.localeCompare(b))),
}, null, 2) + '\n')
for (const [name, content] of results) {
  const file = path.join(outDir, name)
  assert(name.startsWith(PREFIX) && posix.basename(name) === name)
  if (fs.existsSync(file)) assert(fs.lstatSync(file).isFile(), 'unsafe evidence target ' + name)
  if (mode === '--write') fs.writeFileSync(file, content, 'utf8')
  else assert(fs.readFileSync(file).equals(Buffer.from(content)), name + ' is not byte-identical to regenerated evidence')
}
console.log(JSON.stringify({
  mode, commit: COMMIT, artifacts: results.size, registry: registry.length, pages: pages.length,
  menu: registry.filter((p) => p.menuGroup).length, actions: actions.length, actionApis: actionApis.length,
  uiRows: uiRows.length, uiKeys: uiKeyCount, vueParsed: vueFiles.length, total, statics, asyncOnly,
  scopes: scopeStats, occurrences: { static: repeatsStatic, async: repeatsAsync }, exceptions: unknowns,
}, null, 2))
