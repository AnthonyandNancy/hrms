// Run after inventory.mjs. Independently enumerate template entry sites using Vue AST.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../../../../../', import.meta.url))
const {parse} = createRequire(root+'frontend/package.json')('vue/compiler-sfc')
const load = name => JSON.parse(fs.readFileSync(new URL(name+'.json',import.meta.url),'utf8'))
assert.ok(fs.existsSync(new URL('controls.json',import.meta.url)), 'Missing static control inventory')
const controls = load('controls'), routes = load('routes'), components = load('components')
const ids = new Set(controls.map(c=>c.id))
assert.equal(ids.size,controls.length)
const sites = new Set(controls.map(c=>[c.file,c.line,c.column,c.tag].join(':')))
let expected=0
for (const f of fs.readdirSync(root+'frontend/src',{recursive:true}).filter(s=>s.endsWith('.vue'))) {
  const file='frontend/src/'+f.replaceAll('\\','/')
  assert.ok(components.some(c=>c.file===file),file)
  const {descriptor:{template}}=parse(fs.readFileSync(root+file,'utf8'))
  function walk(n) {
    if (n.tag && (/^(el-|El[A-Z]|input$|button$|select$|form$|a$|textarea$|component$|RouterLink|router-link|Search|Business|DataTable|FormDialog|FormDrawer)/.test(n.tag)||n.props.some(p=>p.type===7&&['on','model'].includes(p.name)))) {
      const key=[file,n.loc.start.line,n.loc.start.column,n.tag].join(':')
      assert.ok(sites.has(key),key); expected++
    }
    n.children?.forEach(walk)
  }
  if(template) walk(template.ast)
}
for(const c of controls) {
  assert.ok(c.line>0 && c.column>0 && c.mapping && c.binding && c.rules)
  if(c.parentId) assert.ok(ids.has(c.parentId))
  for(const key of c.routes) assert.ok(routes.some(r=>r.name===key))
}
assert.ok(routes.some(r=>r.name==='system-page-ui-permissions'&&r.pageKey==='system-pages'))
assert.ok(controls.some(c=>c.origin==='h'&&c.tag==='RouterLink'&&c.routes.includes('hr-employees')))
assert.ok(controls.some(c=>c.origin==='dom'&&c.tag==='button'))
assert.ok(controls.some(c=>c.file.endsWith('ImportWizard.vue')&&c.pageKeys.includes('hr-employees')))
assert.ok(controls.some(c=>c.tag==='SearchPanel'&&c.events['@query']&&c.events['@reset']))
assert.ok(controls.some(c=>c.tag==='el-button'&&c.mapping.action==='system.roles.create'&&c.mapping.declaredApi==='POST /v1/roles'))
assert.ok(controls.some(c=>c.mapping.calls.some(call=>call.api==='GET /v1/roles')))
assert.equal(load('summary').controls,controls.length)
const declarations=load('mappings').declarations.flatMap(d=>d.options)
assert.ok(declarations.some(x=>x.key==='certificate_type'&&x.required===true&&x.type==='select'))
assert.equal(new Set(declarations.map(x=>x.id)).size,declarations.length)
assert.equal(load('differences').noBinding.filter(b=>b.parentTrigger).length,3)
console.log({uniqueIds:ids.size,requiredTemplateSites:expected,routes:routes.length})
