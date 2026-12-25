// Node 22+; local parsers only. Never load application code, browser, env or data.
import fs from 'node:fs'
import {posix as path} from 'node:path'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('../../../../../',import.meta.url))
const require=createRequire(root+'frontend/package.json'), ts=require('typescript'), vue=require('vue/compiler-sfc')
const src='frontend/src/', U='UNKNOWN', read=f=>fs.readFileSync(root+f,'utf8')
const digest=s=>createHash('sha256').update(s).digest('hex')
const output=(name,data)=>fs.writeFileSync(new URL(name+'.json',import.meta.url),JSON.stringify(data,null,2)+'\n')
const docs=name=>JSON.parse(read('docs/generated/'+name+'.json'))
const registered=docs('registered-resources'), actions=docs('page-actions').pages, input=docs('action-input').actions, ui=docs('ui-business-permissions').rows
const files=fs.readdirSync(root+src,{recursive:true}).map(x=>src+x.replaceAll('\\','/')).filter(f=>/\.(vue|tsx?|jsx?)$/.test(f)).sort()
const source=new Map(), controls=[], nav=[], gates=[], apiSites=[], placeholders=[], mismatches=[], seq=new Map()
const unique=a=>[...new Set(a)].sort(), group=(arr,key)=>Object.fromEntries(unique(arr.map(key)).map(k=>[k,arr.filter(x=>key(x)===k).length]))
const moduleOf=f=>f?.match(/frontend\/src\/modules\/([^/]+)/)?.[1]??(f?.includes('/views/')?'base':f?'shared':U)
const clean=s=>typeof s!=='string'?s:s.trim().replace(/\s+/g,' ').replace(/[\w.-]+@[\w.-]+\.[a-z]+|\d{8,}|\bBearer\s+[\w.-]+/gi,'[redacted]').slice(0,320)
const fields=(a,re)=>Object.fromEntries(Object.entries(a).filter(([k])=>re.test(k)))
const loc=(s,n)=>{const p=s.ast.getLineAndCharacterOfPosition(n.getStart());return {file:s.file,line:p.line+1,column:p.character+1}}
function walk(n,fn){if(!n)return; fn(n);ts.forEachChild(n,k=>walk(k,fn))}
function unwrap(n){while(n&&(ts.isAsExpression(n)||ts.isParenthesizedExpression(n)||ts.isSatisfiesExpression(n)))n=n.expression;return n}
function literal(n){n=unwrap(n);if(!n)return undefined
  if(ts.isStringLiteralLike(n))return n.text
  if(ts.isNumericLiteral(n))return +n.text
  if(n.kind===ts.SyntaxKind.TrueKeyword||n.kind===ts.SyntaxKind.FalseKeyword)return n.kind===ts.SyntaxKind.TrueKeyword
  if(ts.isArrayLiteralExpression(n))return n.elements.map(literal)
  if(ts.isObjectLiteralExpression(n))return Object.fromEntries(n.properties.filter(ts.isPropertyAssignment).map(p=>[p.name.text,literal(p.initializer)]))
  if(n.kind===ts.SyntaxKind.NullKeyword)return null
}
function resolve(f,target){if(!target||!/^(@\/|\.)/.test(target))return
  const p=target.startsWith('@/')?src+target.slice(2):path.join(path.dirname(f),target)
  return [p,p+'.ts',p+'/index.ts',p+'.vue'].find(x=>files.includes(x))
}
function imported(n){let out;walk(n,k=>{if(ts.isCallExpression(k)&&k.expression.kind===ts.SyntaxKind.ImportKeyword)out=literal(k.arguments[0])});return out}
const skipped=[]
for(const file of files){
  if(file.includes('/mocks/')||file.endsWith('.d.ts')||file===src+'generated/api.ts'){skipped.push(file);continue}
  const text=read(file), isVue=file.endsWith('.vue');let template,script=text
  if(isVue){const {descriptor:d,errors}=vue.parse(text,{filename:file});assert.equal(errors.length,0,file);template=d.template?.ast
    // Preserve physical line/column positions (including mixed Windows EOLs).
    script='';for(const b of [d.script,d.scriptSetup].filter(Boolean).sort((a,b)=>a.loc.start.offset-b.loc.start.offset)){
      script+=text.slice(script.length,b.loc.start.offset).replace(/[^\n]/g,' ')+b.content
    }
  }
  const ast=ts.createSourceFile(file,script.replace(/\r(?!\n)/g,' '),ts.ScriptTarget.Latest,true,ts.ScriptKind.TS)
  assert.equal(ast.parseDiagnostics.length,0,file)
  const s={file,ast,template,isVue,hash:digest(text),imports:{},vars:{},functions:new Map(),edges:[],routes:new Set(),elements:{}}
  source.set(file,s)
  for(const st of ast.statements){
    if(ts.isImportDeclaration(st)){
      const target=resolve(file,st.moduleSpecifier.text), cl=st.importClause
      if(!target||!cl||cl.isTypeOnly)continue
      if(cl.name)s.imports[cl.name.text]={target,name:'default'}
      for(const e of cl.namedBindings?.elements??[])if(!e.isTypeOnly)s.imports[e.name.text]={target,name:e.propertyName?.text??e.name.text}
    }
    if(ts.isFunctionDeclaration(st)&&st.name&&st.body)s.functions.set(st.name.text,st)
    if(ts.isVariableStatement(st))for(const v of st.declarationList.declarations){
      const name=v.name.text,n=unwrap(v.initializer);if(!name||!n)continue
      s.vars[name]=n
      if(ts.isArrowFunction(n)||ts.isFunctionExpression(n))s.functions.set(name,n)
      if(ts.isCallExpression(n)&&n.expression.getText()==='defineAsyncComponent')s.imports[name]={target:resolve(file,imported(n)),lazy:true}
    }
  }
  if(!file.includes('/generated/'))text.split('\n').forEach((line,i)=>{
    const hit=line.match(/占位|开发中|建设中|即将上线|待接入|尚未实现|暂未实现|敬请期待|TODO|FIXME|Lorem ipsum|Not implemented|coming soon/i)
    if(hit)placeholders.push({file,line:i+1,column:hit.index+1,marker:hit[0],negatedHint:/不会|禁止|不使用|不生成|不展示/.test(line)})
  })
}
const get=f=>source.get(src+f), val=(f,k)=>literal(get(f).vars[k])
const registry=get('router/registry.ts'), router=get('router/index.ts'), loaders=get('router/pageComponents.ts')
const groups=val('router/navigation.ts','GROUP_BY_MENU'), overrides=val('router/navigation.ts','GROUP_OVERRIDE_BY_PAGE')
const loaderMap=new Map()
for(const s of [loaders,...unique(Object.values(loaders.imports).map(i=>i.target)).map(t=>source.get(t))]){
  for(const p of (s.vars.PAGE_COMPONENTS??s.vars.BASE_VIEWS).properties){
    const key=p.name.text;assert.ok(!loaderMap.has(key),key)
    loaderMap.set(key,{component:resolve(s.file,imported(p)),loader:loc(s,p)})
  }
}
const routes=registry.vars.PAGE_REGISTRY.elements.map(n=>{
  const p=literal(n),load=loaderMap.get(p.componentKey), g=p.menu?(overrides[p.name]??groups[p.menu.group]??'system'):null
  return {name:p.name,pageKey:p.name,path:p.path,kind:p.kind,title:p.title??p.menu?.label,detailOf:p.detailOf,componentKey:p.componentKey,
    ...load,module:moduleOf(load?.component),source:loc(registry,n),menu:p.menu,fallbackGroup:g,requiredRead:p.requiredRead??p.capability,requiredApis:p.requiredApis,
    actionSource:n.properties.find(q=>q.name.text==='actions')?.initializer.getText(),shell:!['/login','/not-found'].includes(p.path)}
})
const pages=routes.slice(), routesByPage=Object.fromEntries(pages.map(p=>[p.name,p]))
walk(router.vars.routes,n=>{
  if(!ts.isObjectLiteralExpression(n))return
  const p=literal(n);if(!p.name||p.path===undefined)return
  const component=resolve(router.file,imported(n)), parent=p.meta?.parentPageCode===undefined&&n.getText().includes('parentPageCode: systemPagesEntry.name')?'system-pages':p.meta?.parentPageCode
  routes.push({name:p.name,pageKey:parent??U,path:parent?routesByPage[parent].path+'/'+p.path:p.path||'/',kind:parent?'child':p.redirect?'redirect':'landing',component,module:moduleOf(component),source:loc(router,n),menu:null,shell:!p.redirect,redirect:p.redirect,uiPermission:p.meta?.uiPermission})
})
const docActions=Object.values(actions).flat(), sourceActions=Object.values(val('generated/pageActions.ts','PAGE_ACTIONS')).flat(), sourceUi=val('generated/uiBusinessPermissions.ts','UI_BUSINESS_PERMISSIONS')
const actionId=x=>x.pageCode+':'+x.key, permId=x=>[x.page_code,x.permission_key,x.operation_key].join(':')
const byAction=new Map(docActions.map(a=>[actionId(a),a]))
function diff(label,a,b){const left=new Set(a),right=new Set(b);return {label,leftOnly:unique(a.filter(i=>!right.has(i))),rightOnly:unique(b.filter(i=>!left.has(i)))}}
for(const p of pages){const d=registered.pages[p.name]
  if(!d)continue
  for(const [key,a,b] of [['path',p.path,d.path],['componentKey',p.componentKey,d.component_key],['routeKey',p.name,d.route_key],['kind',p.kind,d.kind],['requiredRead',p.requiredRead,d.required_read_code],['apis',unique(p.requiredApis),unique(d.required_apis)],...['group','label','order','icon'].map(k=>['menu.'+k,p.menu?.[k],d.menu?.[k]])]){
    if(JSON.stringify(a)!==JSON.stringify(b))mismatches.push({page:p.name,key,source:a??null,doc:b??null})
  }
}
const apiKey=a=>[actionId(a),a.api,a.capability].join('|'), documented=docActions.map(apiKey)
const comparisons=[diff('registry vs registered pages',Object.keys(routesByPage),Object.keys(registered.pages)),diff('registry menu groups vs registered menus',pages.filter(p=>p.menu).map(p=>p.menu.group),Object.values(registered.menus).map(m=>m.label)),diff('registry keys vs loader keys',pages.map(p=>p.componentKey),[...loaderMap.keys()]),diff('page-actions vs action-input',documented,input.map(apiKey)),diff('page-actions vs TS',documented,sourceActions.map(apiKey)),diff('page-actions vs registered actions',documented,Object.values(registered.pages).flatMap(p=>p.actions.map(a=>apiKey({pageCode:p.page_code,key:a.action_key,api:a.api,capability:a.capability_code})))),diff('ui operations vs TS',ui.map(permId),sourceUi.map(permId))]

// Keep declaration evidence separate from handler reachability. A visibility gate
// doesn't prove its child button sends a request, or even appears at runtime.
const norm=t=>t.replaceAll('-','').toLowerCase()
function category(tag,a,child){
  const t=norm(tag)
  if(['button','elbutton'].includes(t))return 'button'
  if(['routerlink','a','ellink'].includes(t))return 'link'
  if(t==='searchpanel'||a.role==='search')return 'search'
  if(t==='searchfield')return 'searchField'
  if(/^(businessfield|elformitem|label)$/.test(t))return 'field'
  if(/^(businessform|elform|form)$/.test(t))return 'form'
  if(t==='eloption'||t==='option'||t==='elradiobutton')return 'option'
  if(/^(el)?(input|inputnumber|textarea|select|checkbox|checkboxgroup|switch|radiogroup|radio|upload|treeselect|autocomplete|slider|cascader)$|picker$/.test(t))return 'input'
  if(/dialog$|^elmessagebox|^window(confirm|prompt|alert)$/.test(t))return 'dialog'
  if(/drawer$/.test(t))return 'drawer'
  if(t.endsWith('tablecolumn'))return 'column'
  if(t.endsWith('table'))return 'table'
  if(/^(el)?pagination$/.test(t))return 'pagination'
  if(t.endsWith('tabs')||t==='eltabpane'||a.role==='tab')return 'tab'
  if(/tree$|^navtreenode$/.test(t))return 'tree'
  if(/gate$|^can$/.test(t))return 'gate'
  if(t==='component'||t==='routerview')return 'dynamic'
  if(t.startsWith('eldropdown'))return 'dropdown'
  if(Object.keys(a).some(k=>k.startsWith('@')||k.startsWith('v-model'))||['button','menuitem','link'].includes(a.role))return 'eventEntry'
  if(child||/^el-|^El[A-Z]/.test(tag))return 'component'
}
const attr=(a,k)=>a[k]??a[':'+k]
const modelRe=/^(v-model|:model$|:model-value$|:value$|:checked$|:open$|:selected$|:filter$|:rows$|:columns$|:data$|:page$|:page-size$|:total$|:tabs$|:defaults$|:whitelist$|v-bind$|:items$|:active-key$|:prop$|prop$|:is$|:to$|to$|:href$|href$|:node$|:actions$|:name$|name$|:command$|command$)/
const ruleRe=/^:?(rules|required|error|field-errors|pattern|max|min|maxlength|minlength|step|precision|disabled-date|disabled|readonly|read-only|dirty|confirm-disabled|confirm-loading|before-close|aria-invalid|aria-disabled|accept|limit|multiple|filterable|remote|clearable|type|native-type|value-format|inputmode|loading|validate-event)$/
function attrs(n){return Object.fromEntries(n.props.map(p=>[p.rawName??p.name,clean(p.type===6?p.value?.content??true:p.exp?.content??true)]))}
function staticKey(s,a,k){const x=a[':'+k];return a[k]??(typeof x==='string'?(x.match(/^['"]([\w.-]+)['"]$/)?.[1]??(s.vars[x]?literal(s.vars[x]):undefined)):undefined)}
function record(s,origin,where,tag,a,parents=[],text,owner){
  const target=s.imports[tag]?.target,child=target?.endsWith('.vue')?target:undefined
  const kind=category(tag,a,child);if(!kind)return
  const stack=[...parents,{tag,a,kind}], last=fn=>stack.findLast(fn), field=last(p=>['field','searchField'].includes(p.kind)),form=last(p=>['form','search'].includes(p.kind))
  const parent=parents.findLast(p=>p.id), ga=last(p=>p.kind==='gate'&&attr(p.a,'action-key'))?.a??{}, uiGate=last(p=>p.kind==='gate'&&attr(p.a,'permission-key'))?.a??{}
  const action=staticKey(s,ga,'action-key')??U, actionPage=staticKey(s,ga,'page-code')??U, doc=byAction.get(actionPage+':'+action)
  const binding=fields(a,modelRe), events=fields(a,/^@|^:(on-|remote-method|before-close|confirm$|cancel$)/), rules=fields(a,ruleRe)
  if(a.value!==undefined)binding.value='[static value omitted]'
  const label=clean(attr(a,'label')??attr(a,'aria-label')??attr(a,'title')??text??attr(field?.a??{},'label')??U)
  const testId=attr(a,'data-testid'), prop=attr(field?.a??{},'prop')??attr(a,'prop')
  const seed=JSON.stringify([s.file,origin,tag,testId??[binding,events,prop,label,owner]])
  const index=(seq.get(seed)??0)+1;seq.set(seed,index)
  const id='UI-'+digest(seed+'#'+index).slice(0,16)
  const submit=a['native-type']==='submit'||(tag==='button'&&a.type==='submit')
  const context=stack.flatMap(p=>Object.entries(fields(p.a,/^v-(if|for|show|else|else-if)$|^#|^v-slot|^:?can-|^:?(action-key|permission-key|operation|ui-operation|page-code|capability|allowed-actions)$/)).map(([k,v])=>[p.tag,k,v]))
  const search=stack.some(p=>p.kind==='search'||p.kind==='searchField')||/SearchPanel\.vue$/.test(s.file)||a.type==='search'
  const c={id,file:s.file,line:where.line,column:where.column,origin,tag,kind,module:moduleOf(s.file),label,testId,child,parentId:parent?.id,owner,search,prop,binding,events,rules,
    fieldRules:field&&field.a!==a?fields(field.a,ruleRe):undefined,formRules:form?.a[':rules'],formModel:form?.a[':model'],
    viaSubmit:submit?fields(form?.a??{},/^@submit/):undefined,context,
    mapping:{action,actionPage,declaredApi:doc?.api??U,permission:staticKey(s,uiGate,'permission-key')??U,operation:staticKey(s,uiGate,'operation')??staticKey(s,ga,'ui-operation')??U,calls:[]}}
  controls.push(c)
  if(child)s.edges.push({id,target:child,lazy:!!s.imports[tag].lazy})
  if(kind==='link'&&attr(a,'to'))entry(where,tag,a.to?JSON.stringify(a.to):a[':to'],id)
  for(const expr of Object.values(events))if(typeof expr==='string'&&/\brouter\.(push|replace)\(/.test(expr))entry(where,'inline',expr.split(/\brouter\.(?:push|replace)\(/)[1],id)
  if(kind==='gate')gates.push({...where,id,origin:'template',action,actionPage,permission:c.mapping.permission,operation:c.mapping.operation,capability:attr(a,'capability')})
  return {kind,id}
}
function entry(where,via,raw,id){
  const expr=String(raw??'').trim(), name=expr.match(/^\{\s*name:\s*['"]([\w-]+)['"]/)?.[1]
  const link=expr.match(/^(?:\{\s*path:\s*)?['"`]([^'"`]+)['"`]/)?.[1]?.split(/[?#]/)[0].replace(/\$\{[^}]+\}/g,':*')
  const found=routes.find(p=>p.name===name||p.path.replace(/:\w+/g,':*')===link)
  nav.push({...where,id,via,name,path:link?.startsWith('/')?clean(link):undefined,target:found?.name??U,queryOnly:/^\{\s*query\b/.test(expr)})
}
function visit(s,n,parents=[]){
  if(!n?.tag)return
  const a=attrs(n),tag=n.tag, where={file:s.file,line:n.loc.start.line,column:n.loc.start.column}
  const text=/button|link|dropdown-item|^a$|checkbox|radio/i.test(tag)?n.children.map(k=>k.type===2?k.content:k.type===5?'{{'+k.content.content+'}}':'').join('').trim():''
  const row=record(s,'template',where,tag,a,parents,text||undefined)
  const next=[...parents,{tag,a,...row}]
  for(const child of n.children)visit(s,child,next)
}
function parentFn(n){for(let p=n.parent;p;p=p.parent){if(ts.isFunctionDeclaration(p)||ts.isVariableDeclaration(p))return p.name?.text}}
function api(n){
  const name=n.expression.getText(), method=name.match(/^resource(Get|Post|Patch|Put|Delete)(?:Blob)?$/)?.[1]??name.match(/^axios\.(get|post|patch|put|delete)$/)?.[1]
  if(!method)return
  const arg=n.arguments[0], raw=arg?.getText()??''
  const uri=/^['"`]\/v1(?:\/|['"`])/.test(raw)&& (ts.isStringLiteralLike(arg)||ts.isTemplateExpression(arg))?raw.slice(1,-1).replace(/\$\{[^}]+\}/g,'{param}').split('?')[0]:null
  return {method:method.toUpperCase(),api:uri?method.toUpperCase()+' '+clean(uri):U}
}
for(const s of source.values()){
  for(const child of s.template?.children??[])visit(s,child)
  if(s.file.includes('/generated/'))continue
  const aliases={}, dom=new Map()
  walk(s.ast,n=>{
    if(!ts.isCallExpression(n))return
    const name=n.expression.getText(),args=n.arguments,where=loc(s,n),owner=parentFn(n)
    if(name==='resolveComponent'&&owner)aliases[owner]=literal(args[0])
    if(name==='h'||name==='createVNode'){
      const t=args[0]?.getText(),tag=aliases[t]??literal(args[0])??t,a={}
      for(const p of args[1]?.properties??[]){const k=p.name?.text;if(!k||!p.initializer)continue
        a[k.startsWith('on')?'@'+k.slice(2).toLowerCase():':'+k]=clean(p.initializer.getText())}
      record(s,'h',where,tag,a,[],undefined,owner)
    }
    if(name==='document.createElement'&&owner)dom.set(owner,{tag:literal(args[0]),a:{},where,owner})
    const d=dom.get(name.split('.')[0])
    if(d&&name.endsWith('.addEventListener'))d.a['@'+literal(args[0])]=clean(args[1].getText())
    if(d&&name.endsWith('.click'))d.a['@programmatic-click']='click()'
    if(/^(ElMessageBox\.(confirm|prompt|alert)|window\.(confirm|prompt|alert))$/.test(name)){
      const a={};for(const p of args[2]?.properties??[])if(/^input(Pattern|Validator|Type)$/.test(p.name?.text))a[p.name.text==='inputPattern'?'pattern':p.name.text==='inputType'?'type':':rules']=clean(p.initializer?.getText())
      record(s,'imperative',where,name,a,[],undefined,owner)
    }
    if(/^router\.(push|replace|resolve)$/.test(name))entry(where,name,args[0]?.getText())
    if(/\.(uiCan|canAction)$/.test(name)){
      const [k,v]=args.map(x=>literal(x)??(ts.isIdentifier(x)?literal(s.vars[x.text]):undefined)??U)
      gates.push({...where,owner,origin:'script',...(name.endsWith('uiCan')?{permission:k,operation:v}:{actionPage:k,action:v})})
    }
    const request=api(n);if(request)apiSites.push({...where,owner,...request})
  })
  for(const {tag,a,where,owner} of dom.values())if(tag)record(s,'dom',where,tag,a,[],undefined,owner)
}

// Resolve only actual Vue invocation edges, not every import. For TS helpers
// the consumer is necessarily less precise (transitive static imports only).
function assign(file,route){
  const s=source.get(file);if(!s||s.routes.has(route))return
  s.routes.add(route)
  for(const e of s.edges)assign(e.target,route)
  for(const e of Object.values(s.imports))if(e.target?.endsWith('.ts'))assign(e.target,route)
}
for(const p of routes){
  if(p.component)assign(p.component,p.name)
  if(p.shell)assign(src+'layouts/AppShell.vue',p.name)
  if(!p.redirect){assign(src+'App.vue',p.name);assign(src+'main.ts',p.name)}
}
const routeMap=new Map(routes.map(p=>[p.name,p]))
const refs=file=>unique([...source.get(file).routes])
const keys=file=>unique(refs(file).map(n=>routeMap.get(n).pageKey).filter(x=>x!==U))
const index=new Map(controls.map(c=>[c.id,c]));assert.equal(index.size,controls.length)
const components=[...source.values()].filter(s=>s.isVue||controls.some(c=>c.file===s.file)).map(s=>({file:s.file,sha256:s.hash,module:moduleOf(s.file),routes:refs(s.file),pageKeys:keys(s.file),children:s.edges,controls:controls.filter(c=>c.file===s.file).map(c=>c.id),unusedVueImports:Object.values(s.imports).filter(i=>i.target?.endsWith('.vue')&&!s.edges.some(e=>e.target===i.target)).map(i=>i.target)}))
function trace(s,name,via,seen,hits){
  if(!s||via.length>=8)return
  const imp=s.imports[name]
  if(imp?.target?.endsWith('.ts')){s=source.get(imp.target);name=imp.name}
  const fn=s?.functions.get(name),key=s?.file+':'+name
  if(!fn||seen.has(key))return
  seen.add(key)
  const chain=[...via,name]
  walk(fn.body,n=>{
    if(!ts.isCallExpression(n))return
    const request=api(n)
    if(request)hits.push({...loc(s,n),...request,via:chain})
    else if(ts.isIdentifier(n.expression))trace(s,n.expression.text,chain,seen,hits)
  })
}
const noBinding=[],dynamic=[],missingFieldProp=[],unboundSearch=[],gateMisses=[],unmatchedEntries=[]
const declaredActions=new Set(), declaredPerms=new Set(), permissionPairs=new Set(ui.map(x=>x.permission_key+':'+x.operation_key))
for(const g of gates){
  if(g.action&&g.action!==U&&g.actionPage!==U){const k=g.actionPage+':'+g.action;declaredActions.add(k);if(!byAction.has(k))gateMisses.push(g)}
  if(g.permission&&g.permission!==U&&g.operation!==U){const k=g.permission+':'+g.operation;declaredPerms.add(k);if(!permissionPairs.has(k))gateMisses.push(g)}
}
const isBound=c=>Object.keys(c.events).length||Object.keys(c.viaSubmit??{}).length
const isInputBound=c=>Object.keys(c.binding).some(k=>/^(v-model|:model-value|:checked|:value|v-bind)/.test(k))||Object.keys(c.events).some(k=>/^@(input|change|update|select)|^:on-change/.test(k))
for(const c of controls){
  const s=source.get(c.file),m=c.mapping
  c.routes=refs(c.file);c.pageKeys=keys(c.file)
  const handlers={...c.events,...c.viaSubmit},seen=new Set()
  for(const text of Object.values(handlers)){
    const names=[...String(text).matchAll(/(?<![.$\w])([a-zA-Z_$][\w$]*)\s*(?=\(|$)/g)].map(x=>x[1]);for(const n of names)trace(s,n,[],seen,m.calls)
  }
  m.handlerApi=m.calls.some(x=>x.api!==U)?'STATIC_CANDIDATE':U
  if(c.kind==='button'&&!isBound(c)){
    const parent=index.get(c.parentId)?.tag
    noBinding.push({id:c.id,reason:'NO_LOCAL_BUTTON_HANDLER',parentTrigger:parent&&['eldropdown','elupload'].includes(norm(parent))?parent:undefined})
  }
  if(c.kind==='input'&&!isInputBound(c))noBinding.push({id:c.id,reason:'NO_LOCAL_INPUT_MODEL_OR_CHANGE'})
  if(c.kind==='link'&&!isBound(c)&&!Object.keys(c.binding).some(k=>/to|href/.test(k)))noBinding.push({id:c.id,reason:'NO_LOCAL_LINK_TARGET'})
  if(c.kind==='search'&&c.tag==='SearchPanel'&&(!c.events['@query']||!c.events['@reset']))unboundSearch.push(c.id)
  if(['BusinessField','SearchField'].includes(c.tag)&&!c.prop)missingFieldProp.push(c.id)
  if(c.kind==='dynamic'||c.context.some(([,k])=>k==='v-for'||k.startsWith('#['))||c.origin!=='template')dynamic.push(c.id)
}
for(const n of nav){n.routes=refs(n.file);if(n.target===U&&(n.path||n.name))unmatchedEntries.push(n)}
for(const p of routes){p.entries=nav.filter(n=>n.target===p.name).map(n=>[n.file,n.line,n.column]);p.controlSites=controls.filter(c=>c.routes.includes(p.name)).length}
const declarations=[]
for(const s of source.values())if(s.isVue){
  for(const [name,varNode] of Object.entries(s.vars)){
    if(!/(tab|action|field|column|rule|option|button|filter|config|schema|definition|menu)/i.test(name))continue
    const options=[]
    walk(varNode,n=>{
      if(!ts.isObjectLiteralExpression(n))return
      const picked=Object.fromEntries(Object.entries(fields(literal(n),/^(key|label|name|action|actionKey|permissionKey|operation|prop|slotName|type|required|kind|create|update|confirmTitle)$/)).filter(([,v])=>['string','boolean'].includes(typeof v)).map(([k,v])=>[k,clean(v)]))
      if(!Object.keys(picked).length)return
      const seed=JSON.stringify([s.file,name,picked]),i=(seq.get(seed)??0)+1;seq.set(seed,i)
      const {line,column}=loc(s,n)
      options.push({id:'DEF-'+digest(seed+'#'+i).slice(0,16),line,column,...picked})
    })
    if(options.length)declarations.push({...loc(s,varNode),name,pageKeys:keys(s.file),options})
  }
}
const orphan=components.filter(x=>!x.routes.length),noStaticEntry=routes.filter(p=>!p.menu&&!p.entries.length).map(p=>p.name)
const differences={status:'STATIC_REVIEW_ONLY',comparisons,mismatches,menuAbsent:pages.filter(p=>!p.menu).map(p=>p.name),
  menuOverrides:pages.filter(p=>p.menu&&p.fallbackGroup!==groups[p.menu.group]).map(p=>({page:p.name,group:p.menu.group,fallbackGroup:p.fallbackGroup})),
  additionalRoutes:routes.filter(p=>!routesByPage[p.name]).map(p=>p.name),missingLoader:pages.filter(p=>!p.component).map(p=>p.name),
  noStaticEntry,unmatchedEntries,unresolvedEntry:nav.filter(n=>n.target===U&&!n.queryOnly&&!n.path&&!n.name),unboundComponents:orphan.map(s=>s.file),unboundControls:controls.filter(c=>!c.routes.length).map(c=>c.id),
  noBinding,unboundSearch,missingFieldProp,gateMisses,placeholders,dynamic,
  noExactActionGate:docActions.map(actionId).filter(x=>!declaredActions.has(x)),noExactUiGate:unique([...permissionPairs].filter(x=>!declaredPerms.has(x))),
  docsWithoutPage:unique([...docActions.map(x=>x.pageCode),...ui.map(x=>x.page_code)].filter(x=>!routesByPage[x]))}
const summary={schemaVersion:'R25.ui.1',status:'STATIC_ONLY',runtime:'NOT RUN',run:'node docs/testing/evidence/R25/ui/inventory.mjs && node docs/testing/evidence/R25/ui/verify.mjs',
  tools:{node:process.version,typescript:ts.version,vue:vue.version},files:files.length,skipped,vue:components.filter(c=>c.file.endsWith('.vue')).length,registry:pages.length,routeRecords:routes.length,registryMenu:pages.filter(p=>p.menu).length,menuGroups:Object.keys(registered.menus).length,
  controls:controls.length,byKind:group(controls,c=>c.kind),byModule:group(controls,c=>c.module),byOrigin:group(controls,c=>c.origin),searchInputs:controls.filter(c=>c.kind==='input'&&c.search).length,
  declarationCandidates:declarations.flatMap(d=>d.options).length,actionDocs:docActions.length,uiDocs:ui.length,explicitActionControls:controls.filter(c=>c.mapping.action!==U).length,handlerApiCandidates:controls.filter(c=>c.mapping.handlerApi!==U).length,apiSites:apiSites.length,navigation:nav.length,differenceCounts:Object.fromEntries(Object.entries(differences).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length])),
  schema:{controls:'One source site per id. UI- SHA256 prefix of relative file, origin, tag, testid or structural bindings and sibling occurrence; line/column 1-based. parentId nearest recorded ancestor; child invocation target. binding/events/rules and context [tag,directive,expression] are source expressions only. search marks SearchPanel/SearchField or explicit search role/type. Empty means not observed.',
    components:'file, sha256, controls ids, child edges (id,target,lazy), candidate routes and pageKeys. TS helper reachability via imports only.',routes:'Named registry + explicit route records. pageKey inherited for child. path before numeric constraint; menu is registry only, fallbackGroup for buildNavigation. entries [file,line,column] are static links/push/replace/resolve candidates.',
    mappings:'mapping on control: action/declaredApi from exact enclosing gate + page-actions, permission/operation from enclosing UI gate. calls via named handlers to literal resource* or axios sites only. mappings.json adds independent script gate, API, navigation and declaration indexes. UNKNOWN = not statically established.',
    differences:'Review queues, not defects. noExact* means no literal pair seen in script checks / gates. placeholders are lexical including negations and comments, not placeholder attributes. comparisons are set differences; mismatches are registry-vs-doc field differences.'},
  limitations:['No runtime execution. Shared, nested, v-if, v-for, slots, dynamic selectors and session/role branches are potential contexts, never instance counts. No external Element Plus internals.',
    'Server menu projection unknown; fallback combines system-pages/system-permissions in visibleNavigationFromProjection when menus absent. Menu presence does not establish access.',
    'Call candidates include branches, callbacks and reloads; depth 8, no event forwarding, adapter/store dispatch, namespace calls or computed expression resolution. {param} replaces interpolation. Page requiredApis are not action evidence.',
    'DEF- sites are candidate object declarations under local tab, action, field, column, rule, option, button, filter, config, schema, definition or menu symbols; not rendered instances. parentTrigger is a potential dropdown/upload delegate only.',
    'No runtime values, response content or form defaults; rules refer to local props and enclosing fields, not arbitrary validation code. Unknown binding may be indirect. Deduplicate wrappers and inner controls before counting interactions.']}
for(const [name,data] of Object.entries({controls,components,routes,mappings:{gates,apiSites,nav,declarations},differences,summary}))output(name,data)
console.log(JSON.stringify({...summary,schema:undefined,limitations:undefined},null,2))
