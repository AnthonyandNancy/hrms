// Offline reconciliation only. Never copy sessions, accounts, request bodies, query strings or DOM text.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const here = new URL('./', import.meta.url)
const text = name => readFileSync(new URL(name, here), 'utf8')
const json = name => JSON.parse(text(name))
const subjects = [...'AHMEPQR']
const { db } = json('../before.json')
const snapshot = json('../db-iam.json')
const source = json('catalog.json')
const matrix = json('matrix.json')
const registry = json('../../../../generated/registered-resources.json')
const lineRows = name => {
  const lines = text(name).split('\n')
  const records = []
  for (const [i,s] of lines.entries()) {
    if (!s.trim()) continue
    try { records.push({ ...JSON.parse(s), line:i+1 }) }
    catch { if (i !== lines.length-1) throw Error(`${name}:${i+1}: invalid complete JSONL record`) }
  }
  return records
}
const nav = lineRows('../nav.jsonl')
const menuDetails = lineRows('../menus.jsonl')
const index = (xs, f) => {
  assert.ok(Array.isArray(xs))
  const map = new Map(xs.map(x=>[f(x),x]))
  assert.equal(map.size,xs.length,'duplicate index key in baseline')
  return map
}
const unique = values => [...new Set(values)].sort()
const active = r => r?.state==='ACTIVE'
const liveAt = (r,date) => (!r.valid_from_date||r.valid_from_date<=date) && (!r.valid_to_date||date<r.valid_to_date)
const pair = u => `${u.permission_key}:${u.operation_key}`
const action = a => `${a.page_code}:${a.action_key}`
const pageKey = p => p.page_code
const roles = index(source.roles,r=>r.code)
const roleRows = index(db.roles,r=>r.code)
const published = index(db.pages,pageKey)
const parents = index(snapshot.pages,pageKey)
const dbActions = index(db.actions,action)
const dbUi = index(db.ui,pair)
const dbCaps = index(db.capabilities,c=>c.code)
const pages = source.pages.map(p=>p.code).sort()
const caps = source.capabilities.map(c=>c.code).sort()
const actions = index(source.actions,a=>`${a.page}:${a.key}`)
const directories = Object.keys(registry.menus).sort()
const uiDefs = new Map(source.ui.map(u=>[u.id,u.page]))
for(const dir of directories) uiDefs.set('nav.directory.entry.'+createHash('sha256').update(dir).digest('hex')+':read',dir)
const ui = [...uiDefs.keys()].sort()
const menuPages = pages.filter(k=>registry.pages[k].menu)
const selector = (actor,type) => nav.filter(r=>r.id===`${type}-${actor}` && r.role===actor)
const okNetwork = r => r?.network?.findLast(n=>n.url?.endsWith('/me/permissions') && n.http===200 && n.code==='OK')
const isAuth = r => r.status==='PASS' && r.observed?.principalMatch===true && okNetwork(r)
const strings = x => Array.isArray(x)&&x.every(v=>typeof v==='string')
const same = (l,r) => JSON.stringify(l)===JSON.stringify(r)
const sumBy = (rows,fn) => Object.fromEntries(Object.entries(Object.groupBy(rows,fn)).map(([k,v])=>[k,v.length]))
const stats = rows => ({total:rows.length,PASS:0,FAIL:0,BLOCKED:0,...sumBy(rows,r=>r.status)})
const distribution = rows => Object.fromEntries(Object.entries(Object.groupBy(rows,r=>r.dimension)).map(([d,v])=>[d,{
  ...stats(v),...(!v.some(r=>typeof r.expected!=='boolean')?{
    presentMatches:v.filter(x=>x.status==='PASS'&&x.expected).length,
    absentMatches:v.filter(x=>x.status==='PASS'&&!x.expected).length,
  }:{})
}]))
const assertions = [], serial = new Map()
const add = (actor,dimension,key,expected,observed,reason=null,sourceExpected=undefined) => {
  const prefix=`R25-IAM-${actor}-${dimension}`
  serial.set(prefix,1+(serial.get(prefix)??0))
  const id=`${prefix}-${String(serial.get(prefix)).padStart(3,'0')}`
  const status=observed==null||expected==null?'BLOCKED':same(observed,expected)?'PASS':'FAIL'
  assertions.push({id,actor,dimension,key,expected:expected??null,observed:observed??null,status,
    ...(sourceExpected!==undefined?{sourceExpected}:{}),...(status!=='PASS'?{reason:reason??'COMPARE_REDACTED_KEYS'}:{})})
}
const baseline = (...args) => add('BASE',...args)
const available = new Set(source.capabilities.filter(c=>c.state==='ACTIVE'&&active(dbCaps.get(c.code))).map(c=>c.code))
const chain = (k,visible=false) => {
  const seen=new Set()
  while(k){
    if(seen.has(k)||!parents.has(k)||!active(published.get(k))||(visible&&String(published.get(k).menu_visible)!=='1'))return false
    seen.add(k); k=parents.get(k).parent_code
  }
  return true
}
// Layer 1: code-owned definitions versus the published baseline (not the login projection).
for(const [dim,expected,actual] of [['NODES',pages.length+directories.length,published.size],['PARENTS',pages.length+directories.length,parents.size],['ACTIONS',actions.size,dbActions.size],['UI',ui.length,dbUi.size],['CAPS',caps.length,dbCaps.size]]) baseline('COUNT',dim,expected,actual)
for(const k of [...pages,...directories]){
  const p=registry.pages[k],d=published.get(k),tree=parents.get(k)
  const c=source.pages.find(p=>p.code===k)
  const wanted=[p?.kind??'DIRECTORY','ACTIVE',p?.required_read_code??null,!!p?.menu||!p,p?.menu?.key??null,c?.detailOf??null]
  baseline('NODE',k,wanted,d&&tree?[d.node_type,d.state,d.required_read_code,d.menu_visible==='1',tree.parent_code,tree.detail_of]:null,'NODE_KIND_STATE_READ_MENU_PARENT_DETAIL')
}
for(const c of [...source.capabilities].sort((a,b)=>a.code.localeCompare(b.code,'en'))){
  const row=dbCaps.get(c.code)
  baseline('CAP',c.code,[c.state,c.max],row?[row.state,row.field_profile_max]:null,'STATE_OR_FIELD_CEILING')
}
for(const k of [...actions.keys()].sort()){
  const a=dbActions.get(k)
  baseline('ACTION',k,[actions.get(k).cap,'ACTIVE'],a?[a.capability_code,a.state]:null,'ACTION_CAPABILITY_OR_STATE')
}
for(const k of ui){
  const row=dbUi.get(k)
  baseline('UI',k,[uiDefs.get(k),'ACTIVE','1','1'],row?[row.page_code,row.state,row.configured,row.source_present]:null,'UI_OWNER_STATE_CONFIGURED_SOURCE')
}
const roleCodes=unique(db.subjects.filter(s=>subjects.includes(s.actor)&&s.role_code).map(s=>s.role_code))
assert.ok(roleCodes.every(code=>roles.has(code)))
for(const code of roleCodes){
  const t=roles.get(code),p=snapshot.rolePages.filter(x=>x.role_code===code),u=db.roleUi.filter(x=>x.role_code===code),g=db.grants.filter(x=>x.role_code===code)
  baseline('ROLE',code,'ACTIVE',roleRows.get(code)?.status,'ROLE_STATE')
  for(const [type,exp,obs] of [['PAGES',Object.keys(t.pageRefs),p.map(pageKey)],['UI',Object.keys(t.uiRefs),u.map(pair)],['GRANTS',t.grants,g]]) baseline('ASSIGNED',`${code}:${type}`,exp.length,obs.length,'ASSIGNMENT_COUNT')
  for(const k of pages)baseline('ROLEPAGE',`${code}:${k}`,!!t.pageRefs[k],p.some(x=>x.page_code===k),'EXPLICIT_ROLE_PAGE')
  for(const k of ui)baseline('ROLEUI',`${code}:${k}`,!!matrix[code].uiPairs[k],u.some(x=>pair(x)===k),'EXACT_UI_PAIR')
  for(const k of [...caps,'*']){
    const exp=t.grants.filter(x=>x.code===k).map(x=>[x.anchor,x.mode==='FIXED'?'FIXED':'DYNAMIC',x.profile].join('/')).sort()
    const obs=g.filter(x=>x.capability_code===k).map(x=>[x.anchor_type,x.anchor_mode,x.field_profile].join('/')).sort()
    baseline('ROLECAP',`${code}:${k}`,exp,obs,'ANCHOR_MODE_PROFILE')
  }
}
const baselineCount=assertions.length
const actors={}
for(const actor of subjects){
  const start=assertions.length
  const auth=selector(actor,'AUTH').findLast(isAuth)
  const nextLogin=nav.find(r=>r.line>auth?.line && /^AUTH-[AHMEPQR]$/.test(r.id))
  const menuRows=selector(actor,'MENU').filter(r=>r.line>auth?.line&&(!nextLogin||r.line<nextLogin.line))
  const menu=menuRows.findLast(r=>r.status==='PASS')
  const menuEvidence=menu??menuRows.at(-1)
  const day=auth?new Date(auth.at).toISOString().slice(0,10):snapshot.at.slice(0,10)
  const subjectRows=db.subjects.filter(x=>x.actor===actor)
  const assigned=unique(subjectRows.filter(x=>x.status==='ACTIVE' && x.role_code && roleRows.get(x.role_code)?.status==='ACTIVE' && liveAt(x,day)).map(x=>x.role_code))
  const member=r=>assigned.includes(r.role_code)
  const hasActor=subjectRows.length>0
  const authority=snapshot.bindings.filter(b=>b.actor===actor&&liveAt(b,day))
  const declared=db.grants.filter(member)
  const dynamic=declared.filter(g=>g.anchor_mode==='DYNAMIC'&&['CASE','PAYROLL_RUN'].includes(g.anchor_type))
  const expanded=[...authority,...dynamic]
  const holds=(entries,cap)=>available.has(cap)&&entries.some(g=>g.capability_code===cap||g.capability_code==='*')
  const selectedCaps=caps.filter(c=>holds(expanded,c))
  const selectedUi=new Set(db.roleUi.filter(member).map(pair).filter(k=>active(dbUi.get(k))))
  const explicit=new Set(snapshot.rolePages.filter(member).map(pageKey))
  const owned=new Set()
  for(const k of selectedUi){
    let code=dbUi.get(k).page_code
    while(code&&!owned.has(code)){
      owned.add(code);const link=parents.get(code);code=link?.detail_of||link?.parent_code
    }
  }
  const entry=new Set(pages.filter(k=>{
    const required=published.get(k)?.required_read_code
    return chain(k)&&(owned.has(k)||(explicit.has(k)&&(required==='public'||selectedCaps.includes(required))))
  }))
  const visible=new Set(menuPages.filter(k=>entry.has(k)&&chain(k,true)))
  if(visible.has('system-pages'))visible.delete('system-permissions')
  const groups=new Map(directories.map(d=>[d,[...visible].filter(k=>parents.get(k)?.parent_code===d).sort()]))
  const menuCount=[...groups].filter(([d,x])=>x.length||[...selectedUi].some(k=>k.startsWith('nav.directory.entry.')&&dbUi.get(k).page_code===d)).length
  const projectedAction=k=>{
    const a=actions.get(k),pub=dbActions.get(k)
    return entry.has(a.page)&&active(pub)&&selectedCaps.includes(pub.capability_code)
  }
  const o=auth?.observed??{},net=okNetwork(auth)?.arrays??{}
  const hasKey=key=>!!auth&&strings(o.projection)&&o.projection.includes(key)
  const complete=(key,values)=>hasKey(key)&&strings(values)&&net[key]===values.length
  const okRoles=complete('roles',o.roles),okCaps=complete('action_codes',o.caps),okPages=complete('accessible_pages',o.pages)
  const okUi=hasKey('ui_business_permissions')&&Array.isArray(o.ui)&&net.ui_business_permissions===o.ui.length&&o.ui.every(x=>Array.isArray(x)&&x.length===2&&typeof x[0]==='string'&&strings(x[1]))
  const okActions=okPages&&hasKey('page_actions')&&o.actions!=null&&typeof o.actions==='object'&&Object.values(o.actions).every(strings)
  const okMenus=!!menu&&strings(menu.observed?.links)&&Array.isArray(menu.observed.groups)&&menu.observed.groups.every(strings)
  const actualUi=okUi?o.ui.flatMap(([k,ops])=>ops.map(op=>k+':'+op)):[]
  const actualActions=okActions?Object.entries(o.actions).flatMap(([p,keys])=>keys.map(k=>p+':'+k)):[]
  const src=(fn)=>assigned.some(k=>fn(matrix[k],roles.get(k)))
  const sourcePage=k=>src((m,r)=>m.entry[k]==='BASE_ROUTE'?!!r.pageRefs[k]:['PAGE_READ','UI_OWNER','UI_PARENT'].includes(m.entry[k]))
  const check=(dim,key,exp,value,reason,template)=>add(actor,dim,key,hasActor?exp:null,value,!hasActor?'NO_SUBJECT_BASELINE':!auth?'NO_SUCCESSFUL_AUTH':value==null?'INCOMPLETE_'+dim:reason,template)
  for(const roleCode of [...roles.keys()].sort())check('ROLE',roleCode,assigned.includes(roleCode),okRoles?o.roles.includes(roleCode):null,'SUBJECT_ROLE_MEMBERSHIP')
  for(const k of caps){
    const fromCode=src(m=>!!m.capability[k])
    check('CAP',k,selectedCaps.includes(k),okCaps?o.caps.includes(k):null,'BINDING_WILDCARD_OR_DYNAMIC_DECLARATION',fromCode)
  }
  for(const k of pages)check('PAGE',k,entry.has(k),okPages?o.pages.includes(k):null,'PAGE_ROLE_READ_OR_UI_ANCESTOR',sourcePage(k))
  for(const k of [...actions.keys()].sort()){
    const page=actions.get(k).page
    const captured=okActions&&(!o.pages.includes(page)||Object.hasOwn(o.actions,page))
    check('ACTION',k,projectedAction(k),captured?actualActions.includes(k):null,'PAGE_ACTION_AND_EFFECTIVE_CAPABILITY',src(m=>m.projectedActions[k]==='CANDIDATE'))
  }
  for(const k of ui)check('UI',k,selectedUi.has(k),okUi?actualUi.includes(k):null,'ACTIVE_EXACT_ROLE_UI_PAIR',src(m=>!!m.uiPairs[k]))
  const links=okMenus?menu.observed.links:[]
  for(const k of pages)check('LINK',k,visible.has(k),okMenus?links.includes(registry.pages[k].path):null,'VISIBLE_PARENT_CHAIN_OR_WORKBENCH_MERGE',src(m=>m.menu[k]==='VISIBLE'))
  const keyOf=new Map(pages.map(k=>[registry.pages[k].path,k]))
  const groupSets=okMenus?menu.observed.groups.map(group=>group.map(x=>keyOf.get(x)??'UNKNOWN').sort()):[]
  for(const [dir,keys] of groups){
    const groupLinks=groupSets.flat().filter(k=>registry.pages[k]?.menu?.key===dir)
    const actual=groupLinks.length===0?[]:groupSets.find(g=>g.some(k=>groupLinks.includes(k)))
    check('GROUP',dir,keys,okMenus?actual:null,'EXPANDED_LINK_GROUP')
  }
  const cardinality={
    roles:[assigned.length,okRoles?o.roles.length:null],pages:[entry.size,okPages?o.pages.length:null],
    caps:[selectedCaps.length,okCaps?o.caps.length:null],uiPairs:[selectedUi.size,okUi?actualUi.length:null],
    uiResources:[unique([...selectedUi].map(k=>k.split(':')[0])).length,okUi?o.ui.length:null],
    actionPages:[entry.size,okActions?Object.keys(o.actions).length:null],actions:[[...actions.keys()].filter(projectedAction).length,okActions?actualActions.length:null],
    menuGroups:[menuCount,okMenus?groupSets.length:null],links:[visible.size,okMenus?links.length:null],
    menuProjection:[menuCount,hasKey('menus')?net.menus:null],denied:[pages.length-entry.size,hasKey('denied')?net.denied:null],
    scopeLabelCount:[unique(expanded.map(g=>g.anchor_type)).length,hasKey('scope_labels')?net.scope_labels:null],
    fieldProfileCount:[unique(expanded.map(g=>g.field_profile)).length,hasKey('field_capabilities')?net.field_capabilities:null],
  }
  for(const [key,[expected,observed]] of Object.entries(cardinality))check('COUNT',key,expected,observed,'PROJECTION_CARDINALITY')
  const supplementary=menuDetails.filter(x=>x.role===actor&&x.at>=auth?.at&&(!nextLogin||x.at<nextLogin.at))
  const observedLinks=menuEvidence?.observed?.links
  const corroborated=menuPages.filter(k=>{
    const record=supplementary.findLast(x=>x.id===`MENU-${actor}-${k}`)
    return strings(observedLinks)&&record?.observed?.path===registry.pages[k].path&&record.observed.visible===observedLinks.includes(registry.pages[k].path)
  })
  const rawWildcard=authority.filter(x=>x.capability_code==='*').length
  const nonWildcard=authority.filter(x=>x.capability_code!=='*'&&available.has(x.capability_code)).length
  const declaredShape=unique(declared.map(g=>[g.capability_code,g.anchor_type,g.field_profile].join('/')))
  const expandedShape=unique(expanded.map(g=>[g.capability_code,g.anchor_type,g.field_profile].join('/')))
  const current=assertions.slice(start)
  const entryNotes=[]
  for(const page of pages){
    const required=published.get(page)?.required_read_code
    if(required==='public'||selectedCaps.includes(required)||(!explicit.has(page)&&!entry.has(page))) continue
    const operationKeys=[...selectedUi].filter(k=>dbUi.get(k)?.page_code===page).sort()
    const keys=[page,required,...operationKeys]
    entryNotes.push({page,required,explicit:explicit.has(page),operationKeys,
      reason:owned.has(page)?'业务操作带入可见入口；不随之授予后端读取能力。':'虽显式分配页面，但缺少读取能力且没有 UI 操作带入，预期不进入页面投影。',
      ids:current.filter(x=>['PAGE','CAP','UI'].includes(x.dimension)&&keys.includes(x.key)).map(x=>x.id)})
  }
  actors[actor]={assigned,authLine:auth?.line??null,menuLine:menu?.line??null,knownAuthRecords:selector(actor,'AUTH').length,
    rawMenuEvidence:{line:menuEvidence?.line??null,status:menuEvidence?.status??null,links:observedLinks?.length??null,groups:menuEvidence?.observed?.groups?.length??null},
    supplementaryMenu:{sameAsRawLinkSet:corroborated.length,expected:menuPages.length,rows:supplementary.length,firstLine:supplementary[0]?.line??null,lastLine:supplementary.at(-1)?.line??null},
    authority:{roleDeclarations:declared.length,bindingRows:authority.length,wildcardRows:rawWildcard,dynamicDeclarations:dynamic.length,
      capabilityAnchorProfileSetMatches:same(declaredShape,expandedShape),bindingPlusOnePerDeclaration:nonWildcard+rawWildcard*available.size+dynamic.length,
      observedGrantCount:hasKey('grants')?net.grants??null:null},
    cardinality,uiDerivedOnly:[...entry].filter(k=>owned.has(k)&&!explicit.has(k)),
    explicitWithoutEntry:[...explicit].filter(k=>!entry.has(k)&&pages.includes(k)).sort(),
    pageWithoutRead:[...entry].filter(k=>published.get(k).required_read_code!=='public'&&!selectedCaps.includes(published.get(k).required_read_code)),
    entryNotes,stats:stats(current),byDimension:distribution(current)}
}
const publication=assertions.slice(0,baselineCount),projection=assertions.slice(baselineCount)
const identifiers=projection.filter(x=>['ROLE','CAP','PAGE','ACTION','UI'].includes(x.dimension))
const expandedMenu=projection.filter(x=>['LINK','GROUP'].includes(x.dimension)||(x.dimension==='COUNT'&&['links','menuGroups'].includes(x.key)))
const aggregate=projection.filter(x=>x.dimension==='COUNT'&&!expandedMenu.includes(x))
assert.equal(identifiers.length+expandedMenu.length+aggregate.length,projection.length)
const report={schema:1,scope:'LOCAL_REDACTED_LOGIN_PROJECTION_ONLY',
  method:'只比较预置演示身份的登录投影与展开菜单。PASS 指该单一字段有证据且与已知预期一致，不代表后台业务允许、数据可见或操作成功；没有相应成功证据标 BLOCKED。',
  inputs:{'../before.json':'db.subjects/roles/pages/actions/ui/roleUi/capabilities/grants','../db-iam.json':'rolePages/pages/bindings；NULL 日期暂保留',
    'catalog.json':'源码实体、角色显式授权、来源文件及行号','matrix.json':'单模板入口、动作、能力、菜单、UI 预期',
    '../../../../generated/registered-resources.json':'页面路径、目录、菜单关系','../nav.jsonl':'按代号最后一条 AUTH-PASS、principalMatch 和 /me/permissions 200 OK；展开菜单须在同一登录段内。行号从 1 起。','../menus.jsonl':'逐菜单可见性佐证，与展开链接同源，不重复计数'},
  rules:{BASE:'源码模板与发布状态/分配原表单独比较。NODE=[类型,状态,读能力,菜单可见,父目录,详情所属页]；CAP=[状态,上限]；ACTION=[能力,状态]；UI=[所属页,状态,已配置,来源存在]；ROLECAP=[锚点/模式/档位]。',
    projection:'expected 为发布基线+分配+绑定+动态声明推导；observed 来自成功投影或其展开菜单。sourceExpected 单独记录源码模板预期。A 是双角色联合；E 为空角色，不套用 EMPLOYEE；公共前端路由可打开不意味着进入 accessible_pages。',
    menu:'LINK 比较完整展开路径而非首页折叠片段；GROUP 比较每组成员集合而非排序。合并仅改变导航，详情与基础页不单独展示。MENU 上游非 PASS 时，rawMenuEvidence 和逐菜单证据仅供查阅，未自动转为通过。',
    coverage:'仅断言完整捕获的标识集合或明确长度。COUNT 独立验证基数；cardinality 值为 [预期,观察]。每个 assertion.id 唯一；BASE 不与投影统计混算。',
    scope:'字段档位和范围只检验发布与分配形状、投影数组长度，不据此确认具体范围、档位、行、对象权限。grants 允许按来源/对象重复，bindingPlusOnePerDeclaration 是每动态声明暂算一条的说明量，不判 PASS。'},
  refs:['backend/app/Modules/IAM/Http/Controllers/MeController.php:95-124','backend/app/Modules/IAM/Authorization/PermissionProjection.php:43-146,176-193,207-273,278-398,446-532,538-619,626-740,844-864','backend/app/Modules/IAM/Authorization/PageCatalogRepository.php:32-39,211-255','backend/app/Modules/IAM/Authorization/PageActionCatalog.php:79-127','backend/app/Modules/IAM/Authorization/AssignedCaseAuthority.php:92-173','backend/app/Modules/IAM/Authorization/AssignedRunAuthority.php:43-132','backend/app/Shared/Authorization/RoleAuthorityPlanner.php:180-193','backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php:73-190,239-266'],
  limits:['分时脱敏快照；未核验实际会话密钥、绑定来源键、授权版本逐行关联、锚点 ID、审批与薪资成员、具体字段值、后端操作或 UI 点击。仅按给定有效期和状态；不对缺失列作通过断言。','模板首装只是一项独立基准，普通角色可调整。实际投影差异需要结合目录版本、绑定源及有效期调查。'],
  interpretation:[
    '标识结果中 true 为存在、false 为在已捕获的完整投影集合中未出现。false 不等价于实际请求被拒。summary.projection 拆成 identifiers、networkCounts、expandedMenu，三者互斥；baseline 另计。',
    'A 的同形通配行按原始条数保留；投影源码逐条展开后按来源和锚点等去重，能力代码按集合取并集。无来源标识时不能判断同形行来历。E 无角色，不补授 EMPLOYEE；认证自身会话与 account 页面投影是不同问题。',
    '动态 CASE 或 PAYROLL_RUN 声明由读取时按成员关系展开；未命中具体对象仍可产生声明占位。物化行数不等于权限代码数，不能据数量断言具体对象。',
    'actors[].entryNotes 解释显式页缺读取能力与 UI 操作带入的区别，可用 ids 回查单项。A 双角色按同一投影求并集；Q/R 分别独立比对，不能以相同角色替代另一份观测。'
  ],
  summary:{baseline:stats(publication),projection:stats(projection),identifiers:stats(identifiers),networkCounts:stats(aggregate),expandedMenu:stats(expandedMenu),
    byDimension:distribution(projection),actorsCaptured:subjects.filter(a=>actors[a].authLine!==null).length,menusCaptured:subjects.filter(a=>actors[a].menuLine!==null).length},
  issues:{failed:assertions.filter(a=>a.status==='FAIL').map(x=>x.id),blockedByReason:sumBy(assertions.filter(a=>a.status==='BLOCKED'),a=>a.reason),templateDifferences:projection.filter(a=>a.sourceExpected!==undefined&&a.sourceExpected!==a.expected).map(a=>a.id)},actors,assertions}
assert.equal(new Set(assertions.map(a=>a.id)).size,assertions.length)
assert.ok(assertions.every(a=>a.status!=='PASS'||(a.observed!==null&&a.expected!==null&&same(a.observed,a.expected))))
assert.ok(projection.every(a=>a.status!=='PASS'||actors[a.actor].authLine!==null))
writeFileSync(new URL('project.json',here), JSON.stringify(report,null,2)+'\n')
console.log(report.summary,report.issues.blockedByReason,{differences:report.issues.templateDifferences.length})
