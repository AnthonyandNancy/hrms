// Offline inventory only. No framework bootstrap, local configuration, HTTP or database.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const out = new URL('./', import.meta.url)
const root = new URL('../../../../../', out)
const iam = 'backend/app/Modules/IAM/'
const auth = iam + 'Authorization/'
const sources = {
  templates: auth + 'RoleTemplateCatalog.php', assignments: auth + 'RolePageAssignmentCatalog.php',
  catalog: auth + 'CapabilityCatalog.php', registry: 'docs/generated/registered-resources.json',
  actions: 'docs/generated/page-actions.json', ui: 'docs/generated/ui-business-permissions.json',
  sql: 'backend/database/seeders/sql/iam_ui_permissions.sql', spec: 'docs/openapi/openapi.yaml',
  routes: 'backend/routes/api.php', router: 'frontend/src/router/index.ts',session:'frontend/src/stores/session.ts',
  materialize:iam+'Services/UiPermissionCatalogMaterializer.php',
  seed: iam + 'Console/Commands/SeedRolePresetsCommand.php', sync: iam + 'Console/Commands/SyncCatalogCommand.php',
  install: iam + 'Console/Commands/InstallCommand.php', projection: auth + 'PermissionProjection.php',
  owners: auth + 'RegisteredResourceCatalog.php', publication: auth + 'PageCatalogRepository.php',
  actionState: auth + 'PageActionCatalog.php', active: auth + 'CapabilityAvailability.php',
  cases: auth + 'AssignedCaseAuthority.php', runs: auth + 'AssignedRunAuthority.php',
  guard: iam + 'Http/Middleware/RequireCapability.php', authorizer: iam + 'Auth/CapabilityAuthorizer.php',
  policy: 'docs/02-permissions.md', utc: 'docs/adr/0043-v27-iam-binding-validity-utc-calendar-dates.md',
  uiPolicy: 'docs/adr/0047-v27-frontend-business-permission-boundary.md',
  tree: 'docs/adr/0048-v27-ui-resource-administration.md', scope: 'docs/adr/0049-role-scope-ownership.md',
}
const text = k => readFileSync(new URL(sources[k], root), 'utf8').replaceAll('\r','')
const lines = k => text(k).split('\n')
const quoteList = s => [...s.matchAll(/'([^']+)'/g)].map(m => m[1])
const indexed = (xs, key) => {
  const result = Object.fromEntries(xs.map(x => [x[key], x]))
  assert.equal(Object.keys(result).length, xs.length, `unique ${key}`)
  return result
}
const positions = (k, pattern) => lines(k).flatMap((s,i) => pattern.test(s) ? [i+1] : [])
const refs = (k, n) => `${k}:${n}`
const registry = JSON.parse(text('registry'))
const pages = Object.values(registry.pages)
const actions = Object.values(JSON.parse(text('actions')).pages).flat()
const ui = JSON.parse(text('ui')).rows
const serviceActions = registry.service_actions
const capabilityLines = lines('catalog')
const anchors = s => [...s.matchAll(/AnchorType::([A-Z_]+)/g)].map(m=>m[1])
const allAnchors = anchors(capabilityLines.find(s=>s.includes('$allFields =')))
const capabilities = []
for (const [i,s] of capabilityLines.entries()) {
  if (!s.includes('new CapabilityDefinition(')) continue
  const [,code,resource,ops,scope,max] = s.match(/new CapabilityDefinition\('([^']+)', '([^']+)', \[([^\]]+)\], (\[[^\]]+\]|\$allFields), FieldProfile::(P\w+)/)
  capabilities.push({code,resource,operations:quoteList(ops),allowedAnchors:scope==='$allFields'?allAnchors:anchors(scope),max,
    name:s.match(/nameZh: '([^']+)'/)?.[1],state:s.match(/state: '([^']+)'/)?.[1]??'ACTIVE',ref:refs('catalog',i+1)})
}
const caps = indexed(capabilities,'code')
const roles = [], aliases = {}
for (const [i,s] of lines('templates').entries()) {
  const alias=s.match(/\$(\w+) = AnchorType::(\w+);/)
  if (alias) aliases[alias[1]]=alias[2]
  const role=s.match(/new RoleTemplate\('(\w+)', '([^']+)'/)
  if(role) roles.push({code:role[1],name:role[2],ref:refs('templates',i+1),seed:role[1]==='EMPLOYEE'?'TEMPLATE_ONLY':role[1]==='SUPER_ADMIN'?'PROTECTED':'CREATE_IF_MISSING',grants:[],pageRefs:{},uiRefs:{}})
  if (!s.trim().startsWith('$grant(')) continue
  const [,owner,raw,anchor,profile]=s.match(/\$grant\(('\w+'|\$template->code), ('[^']+'|CapabilityWildcard::WILDCARD), \$(\w+), FieldProfile::(P\w+)\)/)
  const code=raw.includes('WILDCARD')?'*':raw.slice(1,-1)
  assert.ok(code==='*'||caps[code]); assert.ok(aliases[anchor])
  const targets = owner.startsWith('$') ? roles.filter(r=>!r.grants.some(g=>[code,'*'].includes(g.code))) : [roles.at(-1)]
  for(const r of targets){
    if (!owner.startsWith('$')) assert.equal(r.code,owner.slice(1,-1))
    const a=aliases[anchor]
    r.grants.push({code,anchor:a,profile,mode:({CASE:'assigned_case',PAYROLL_RUN:'assigned_run'})[a]??'FIXED',ref:refs('templates',i+1)})
  }
}
const byRole=indexed(roles,'code')
const assignmentLines=lines('assignments')
let preset, pageRole
for(const [i,s] of assignmentLines.entries()){
  const start=s.match(/^ {12}'([A-Z_]+)' => \[/)
  if(start) preset=byRole[start[1]]
  const entry=s.match(/^ {16}'([a-z.\-]+)' => \[(.+)\]/)
  if(entry && preset) for (const op of quoteList(entry[2])) preset.uiRefs[entry[1]+':'+op]=refs('assignments',i+1)
  if(s.trim()===';'||s==='        ];') preset=null
  const m=s.match(/\$rolePages\['([A-Z_]+)'\] = (.*)/)
  if(m) pageRole=byRole[m[1]]
  if(pageRole){
    const codes=pageRole.code==='SUPER_ADMIN'?Object.keys(registry.pages):quoteList(m?.[2]??s)
    for(const code of codes) {assert.ok(registry.pages[code]); pageRole.pageRefs[code]=refs('assignments',i+1)}
    if(s.includes(';')) pageRole=null
  }
}
for(const role of roles) if(role.pageRefs.workflow) role.pageRefs['workflow-case-detail']??='assignments:395'
const sql=lines('sql')
const uiLines=positions('ui',/^      "permission_key":/)
const operationRows=ui.map((u,i)=>{
  const id=u.permission_key+':'+u.operation_key
  const line=sql.findIndex(s=>s.startsWith(`('${u.permission_key}', '${u.operation_key}', '${u.page_code}',`))+1
  assert.ok(line && uiLines[i] && registry.pages[u.page_code])
  byRole.SUPER_ADMIN.uiRefs[id]='assignments:88'
  return {id,page:u.page_code,kind:u.kind,label:u.label_zh,operation:u.operation_label_zh,ref:refs('ui',uiLines[i]),sqlRef:refs('sql',line)}
})
const byUi=indexed(operationRows,'id')
const pageLines=positions('registry',/^      "page_code":/)
const pageRows=pages.map((p,i)=>{
  const detailOf=p.kind==='detail'?pages.filter(c=>!['base','detail'].includes(c.kind)&&p.path.startsWith(c.path+'/')).sort((a,b)=>b.path.length-a.path.length)[0]?.page_code:null
  return {code:p.page_code,label:p.name_zh,path:p.path,kind:p.kind,detailOf,read:p.required_read_code,
    group:p.menu?.group??null,menuLabel:p.menu?.label??null,requiredApis:p.required_apis,ref:refs('registry',pageLines[i])}
})
const registryLines=lines('registry')
const menuGroups=Object.values(registry.menus).map(g=>({name:g.label,order:g.order,
  pages:pageRows.filter(p=>p.group===g.label).map(p=>p.code),
  ref:refs('registry',registryLines.findIndex(t=>t===`    "${g.menu_key}": {`)+1)}))
assert.equal(menuGroups.flatMap(g=>g.pages).length,pages.filter(p=>p.menu).length)
const actionLines=positions('actions',/^        "key":/)
const actionRows=actions.map((a,i)=>({page:a.pageCode,key:a.key,label:a.label,cap:a.capability,api:a.api,ref:refs('actions',actionLines[i])}))
const serviceLines=positions('registry',/^      "action_key":/)
const serviceRows=serviceActions.map((a,i)=>({key:a.action_key,cap:a.capability_code,api:a.api,ref:refs('registry',serviceLines[i])}))

// Recognize the literal route groups, nested import routes and the two profile-resource lists.
const routeLines=lines('routes'), groups=[], routes=[]
let resources=[]
function guards(s,i){
  return [...s.matchAll(/'capability:([\w.\-]+)(?:,(\w+)(?:,(\w+))?)?'/g)].map(([,code,a,param])=>({code,check:!a||a==='SELF'&&!param?'FEATURE':a,param,ref:refs('routes',i+1)}))
}
for(let i=0;i<routeLines.length;i++){
  const line=routeLines[i].trim()
  if(line.startsWith('Route::')&&line.includes('->group(function')){
    groups.push({prefix:line.match(/prefix\('([^']+)'/)?.[1],guards:guards(line,i)}); continue
  }
  if(line==='});'){groups.pop();continue}
  if(line.startsWith('foreach (')){resources=quoteList(line);continue}
  if(line==='}'){resources=[];continue}
  const m=line.match(/^Route::(post|get|patch|put|delete)\(([^,]+),/)
  if(!m)continue
  const begin=i, all=groups.flatMap(g=>g.guards)
  while(!routeLines[i].trimEnd().endsWith(';'))i++
  const chunk=routeLines.slice(begin,i+1)
  chunk.forEach((s,j)=>all.push(...guards(s,begin+j)))
  for(const part of m[2].includes('$profileResource')?resources:['']){
    const local=quoteList(m[2].replace('$profileResource',`'${part}'`)).join('')
    const path=['','v1',...groups.map(g=>g.prefix).filter(Boolean),local].join('/').replace(/\/+/g,'/').replace(/\/$/,'')
    routes.push({api:m[1].toUpperCase()+' '+path,guards:all,ref:refs('routes',begin+1)})
  }
}
const byRoute=Object.groupBy(routes,x=>x.api)
const apiRows=[]
let path,op
for(const [i,line] of lines('spec').entries()){
  const p=line.match(/^  (\/v1[^:]*):$/)
  if(p)path=p[1]
  const m=line.match(/^    (get|post|patch|put|delete):$/)
  if(m){
    op={api:m[1].toUpperCase()+' '+path,contractCaps:[],responses:[],ref:refs('spec',i+1)}
    apiRows.push(op)
  }
  if(!op)continue
  if(line.startsWith('      operationId: '))op.operation=line.split(': ')[1]
  if(line.startsWith('      x-capability: ')){op.contractCaps=line.split(': ')[1].split(/,\s*/); op.capRef=refs('spec',i+1)}
  if(line==='      deprecated: true')op.deprecated=true
  const status=line.match(/^        ['"]?(\d{3})['"]?:/)
  if(status)op.responses.push(status[1])
}
const apiLines=positions('registry',/^      "api":/)
const byApi=indexed(apiRows,'api')
for(const a of apiRows){
  const declarations=byRoute[a.api]??[]
  const route=declarations.find(x=>a.contractCaps.every(c=>x.guards.some(g=>g.code===c)))
  if(declarations.length>1)a.declarations=declarations
  assert.ok(route,`unmapped route ${a.api}`)
  a.routeRef=route.ref; a.guards=route.guards
  const j=registry.api_capabilities.findIndex(row=>row.api===a.api)
  if(j>=0){a.registryRef=refs('registry',apiLines[j]);assert.deepEqual(a.contractCaps,registry.api_capabilities[j].capability_codes)}
  a.serviceOnly=registry.service_apis.some(row=>row.api===a.api)
  a.pages=pageRows.filter(p=>p.requiredApis.includes(a.api)).map(p=>p.code)
  a.actions=actionRows.filter(x=>x.api===a.api).map(x=>x.key)
  a.serviceActions=serviceRows.filter(x=>x.api===a.api).map(x=>x.key)
  for(const g of a.guards)assert.ok(caps[g.code],g.code)
  assert.ok(a.contractCaps.every(c=>a.guards.some(g=>g.code===c)),a.api)
}
assert.equal(apiRows.length,Object.keys(byRoute).length)
assert.equal(apiRows.length,positions('spec',/^      operationId:/).length)
assert.equal(actionRows.length,pages.flatMap(p=>p.actions).length)
for(const a of [...actionRows,...serviceRows]){
  assert.ok(byApi[a.api]?.contractCaps.includes(a.cap),a.key)
  if(a.page)assert.ok(registry.pages[a.page].actions.some(x=>x.action_key===a.key&&x.api===a.api&&x.capability_code===a.cap))
}
for(const p of pageRows)for(const api of p.requiredApis)assert.ok(byApi[api],api)
assert.equal(roles.length,15)
assert.equal(pageRows.length,38)
assert.equal(allAnchors.length,7)
assert.equal(actionLines.length,actions.length)
assert.equal(serviceLines.length,serviceRows.length)
assert.equal(pageLines.length,pageRows.length)
assert.equal(uiLines.length,ui.length)
const histogram=xs=>Object.fromEntries([...new Set(xs)].map(x=>[x,xs.filter(y=>y===x).length]))
const summary={status:'STATIC_ONLY',runtime:'NOT RUN',roles:roles.length,firstInstallRoles:roles.filter(r=>r.seed!=='TEMPLATE_ONLY').length,
  pages:pages.length,menuGroups:Object.keys(registry.menus).length,menuPages:pages.filter(p=>p.menu).length,
  actions:actions.length,uiPairs:ui.length,capabilities:capabilities.length,api:apiRows.length,contractWithCapability:apiRows.filter(a=>a.contractCaps.length).length,
  serviceOnly:registry.service_apis.length,serviceActions:serviceRows.length,pageApiLinks:pageRows.flatMap(p=>p.requiredApis).length,
  routeDeclarations:routes.length,multipleDeclarations:apiRows.filter(a=>a.declarations).length,
  grantRows:roles.flatMap(r=>r.grants).length,anchorTypes:histogram(roles.flatMap(r=>r.grants.map(g=>g.anchor))),
  perRole:{}}
const matrix={}
for(const role of roles){
  assert.ok(role.pageRefs.workspace && role.pageRefs.account)
  const grants=indexed(role.grants,'code')
  const grant=c=>caps[c]?.state==='ACTIVE'?(grants[c]??grants['*']):null
  const pairs=Object.keys(role.uiRefs)
  assert.ok(pairs.every(x=>byUi[x]))
  for(const g of role.grants){
    if(g.code==='*'){assert.equal(role.code,'SUPER_ADMIN');continue}
    assert.ok(caps[g.code].allowedAnchors.includes(g.anchor) && g.profile<=caps[g.code].max)
  }
  const owned=new Set(pairs.map(x=>byUi[x].page))
  const ancestors=new Set(pageRows.filter(p=>owned.has(p.code)&&p.detailOf).map(p=>p.detailOf))
  const entry={},menu={},api={},projectedActions={},capability={},uiPairs={}
  for(const c of capabilities) capability[c.code]=grant(c.code)?.code??null
  for(const x of operationRows) uiPairs[x.id]=role.uiRefs[x.id]??null
  for(const p of pageRows){
    entry[p.code]=p.read==='public'?'BASE_ROUTE':owned.has(p.code)?'UI_OWNER':ancestors.has(p.code)?'UI_PARENT':!role.pageRefs[p.code]?'NO_PAGE':grant(p.read)?'PAGE_READ':'NO_READ'
    menu[p.code]=p.group&& !entry[p.code].startsWith('NO_')?'VISIBLE':'HIDDEN'
  }
  if(menu['system-pages']==='VISIBLE'&&menu['system-permissions']==='VISIBLE')menu['system-permissions']='MERGED'
  for(const a of apiRows){
    const matched=g=>grant(g.code)
    const scoped=g=>g.check==='FEATURE'||matched(g).code==='*'||matched(g).anchor===g.check||g.check==='CASE'&&g.code==='workflow.case.decide'&&matched(g).anchor==='MANAGED'
    api[a.api]=!a.guards.length?'NON_ROLE_FLOW':!a.guards.every(matched)?'NO_GRANT':!a.guards.every(scoped)?'SCOPE_NOT_MATCHED':a.deprecated&&a.responses.includes('410')?'RETIRED_410':'CONDITIONAL'
    if(a.declarations)api[a.api]='CONTRACT_ONLY_'+api[a.api]
  }
  for(const a of actionRows) projectedActions[a.page+':'+a.key]=entry[a.page].startsWith('NO_')?'NO_PAGE':grant(a.cap)?'CANDIDATE':'NO_GRANT'
  const child=!!uiPairs['platform.page-ui-permissions:read']&&!entry['system-pages'].startsWith('NO_')
  const groups=Object.fromEntries(menuGroups.map(g=>[g.name,g.pages.filter(p=>menu[p]==='VISIBLE')]))
  const scopes=Object.fromEntries(allAnchors.map(a=>[a,role.grants.filter(g=>g.anchor===a).map(g=>g.code)]))
  matrix[role.code]={entry,menu,groups,scopes,capability,uiPairs,projectedActions,api,systemPageUiPermissionsChild:child}
  summary.perRole[role.code]={entry:histogram(Object.values(entry)),menu:histogram(Object.values(menu)),capabilityCandidates:Object.values(capability).filter(Boolean).length,
    uiPairs:pairs.length,actions:histogram(Object.values(projectedActions)),api:histogram(Object.values(api))}
}
summary.cells=Object.fromEntries(['entry','menu','groups','scopes','capability','uiPairs','projectedActions','api'].map(k=>[k, Object.values(matrix).reduce((n,r)=>n+Object.keys(r[k]).length,0)]))
summary.cells.pageApiLinks=summary.pageApiLinks*roles.length
summary.cells.serviceActions=summary.serviceActions*roles.length
summary.cells.systemPageUiPermissionsChild=roles.length
summary.totals=Object.fromEntries(['entry','menu','projectedActions','api'].map(k=>[k,histogram(Object.values(matrix).flatMap(row=>Object.values(row[k])))]))
const guide={
  schema:1,execution:'STATIC_ONLY / NOT RUN',regenerate:'Node 22+ : node docs/testing/evidence/R25/iam/generate.mjs',
  assumptions:'单公司、单角色、首次成功发布、正常有效会话和角色、模板未改、时窗有效、根组织可解析。仅静态测试预期，不读取服务或环境，不作实际授权决策，不证明 HTTP、渲染、查询、写入或审计结果。',
  lookup:[
    'catalog.sources 解析 ref = 别名:1 起始行号。roles[].code 连接 matrix[role]；pageRefs/uiRefs 是模板声明行。grants[] 保留授权原始 anchor、mode、profile、行号。',
    'catalog.pages[].code → matrix.entry/menu；pages[].group → matrix.groups[组] 可见页；detailOf 找列表。requiredApis[] → catalog.apis[].api → matrix.api[方法 空格 路径]。页面关联不是所有请求同时执行，也不是 API 许可。',
    'catalog.actions[].page:key → matrix.projectedActions；action.api → matrix.api；action.cap → matrix.capability。serviceActions 无独立页面，以 api 连接矩阵。catalog.ui[].id = permission_key:operation_key → matrix.uiPairs，值为预设行或 null；仅按 page 关联 UI 对，不假设 UI 对与动作一一对应。',
    'catalog.apis[].contractCaps 为 OpenAPI；guards[] 含代码路由的全部能力及显式范围，各 code → matrix.capability[code] → roles[].grants[].code → 具体范围和模板档位。null 未声明，* 对应 COMPANY 通配声明。catalog.capabilities[].allowedAnchors/max 是该能力代码允许的锚点及档位上限，不是实际对象或字段。matrix.scopes[锚点] 是原始授权反向索引，空数组表示无直接声明。',
    'summary.cells 为各规范化关系的行数，pageApiLinks 和 serviceActions 按 api 联接推得，不是额外请求。summary.totals 与 perRole 统计预期状态，不是测试通过数。suites 列静态筛选的测试及隔离前提。'
  ],
  decisions:[
    {dimension:'模板',expected:'代码 15 个模板；文档 14 不作为全量枚举。EMPLOYEE 只作历史账号安全模板，不随首装创建，无业务自助；SUPER_ADMIN 唯一受保护通配，SYSTEM_ADMIN 是普通显式模板。已存在普通角色不整体重置，系统权限页及缺失 UI 预设有补齐逻辑。',refs:['policy:42-46','policy:75-81','policy:118-121','templates:66-528','templates:530-550','install:103-104','seed:73-190']},
    {dimension:'发布与有效期',expected:'首发页面和 UI 候选按 ACTIVE 计算。后续发布状态、父链、角色版本、停用、会话、UTC 日期 [valid_from,valid_to)、多角色和直接授权需另验。',refs:['sync:417-431','sync:633-646','materialize:29-87','utc:19-23','active:20-56','projection:207-278','projection:302-382']},
    {dimension:'入口',expected:'BASE_ROUTE 是登录/终态路由，不表示已授予角色；已登录通常跳过登录。UI_OWNER 或 UI_PARENT 为业务操作带入页面或列表入口，不增加后端能力；否则显式页面加读取能力为 PAGE_READ；NO_PAGE、NO_READ 不进入。systemPageUiPermissionsChild 为 /system/pages/:pageCode/permissions 子路由，沿用 system-pages 且要求 platform.page-ui-permissions:read。',refs:['assignments:321-422','assignments:83-237','owners:361-393','tree:43-56','projection:491-532','projection:568-619','router:65-81','router:109-147']},
    {dimension:'菜单',expected:'VISIBLE=可见候选；HIDDEN=无可见菜单或不可进入。详情及 base 不独立显示。页面管理与权限管理同时可见则后者标 MERGED，仅显示一个页面与权限入口。目录独立入口、实时 parent、menu_visible、排序及改名不可从模板断言。',refs:['sync:1164-1191','publication:97-109','projection:626-678','projection:718-740','tree:46-47']},
    {dimension:'页面动作与 UI',expected:'CANDIDATE=页面入口和动作能力均有；NO_PAGE=无入口；NO_GRANT=缺动作能力。不等价于按钮显示或 API 成功。UI 对单独判断；还受对象 allowed_actions、消费端、发布状态和自定义业务对影响。',refs:['projection:108-144','projection:446-488','actionState:79-127','session:75-89','uiPolicy:34-43','tree:35-39']},
    {dimension:'API',expected:'NON_ROLE_FLOW=健康/元数据或认证流程，不承诺匿名成功。NO_GRANT=缺模板能力；SCOPE_NOT_MATCHED=显式路由锚点与模板不匹配；RETIRED_410=满足前置条件后按退役契约；CONDITIONAL=具备路由声明前提，不代表成功。CONTRACT_ONLY_ 前缀表示同一方法和路径有多个声明，按契约匹配且保留 declarations，实际绑定未判定。responses 仅契约列举。',refs:['routes:106-119','guard:53-118','publication:377-426','owners:285-359','routes:1143-1151','routes:1223-1231']},
    {dimension:'锚点及字段',expected:'FEATURE 仅表示功能层，多个路由 guard 取交集。会话权限是本账号 SELF。ORG_UNIT=指定组织，ORG_SUBTREE=指定根及后代；首装组织根需动态解析。MANAGED=当日管理关系，CASE/薪资批次须具体待办/分能力成员关系，声明可以没有匹配行。COMPANY 为单公司；通配也要考虑业务约束。字段按同一行适用绑定、字段策略与代码上限判断；导出和分离职责独立。',refs:['policy:23-36','policy:104-142','policy:155-165','scope:35-55','seed:239-276','cases:92-173','runs:43-124','authorizer:243-286','authorizer:436-477','authorizer:859-915']}
  ],
  limits:['未计算具体对象、ID、动态数据行或个人信息；不模拟控制器或领域服务。未判断 MFA/二次确认、幂等、业务状态、审批职责、导入领域再授权等实际条件。','只处理当前代码的字面量清单、路由分组及 profileResource 枚举，不执行 PHP/TS 或读取现有部署。动态生成的目录入口、管理员自定义项、运行时发布及历史迁移数据不计入 124 个编译 UI 对。'],
  next:['获批后先按 suites 隔离执行纯单元和清单套件，再用独立内存夹具检验菜单隐藏与深链、页面与 UI 选择分离、无待办与有待办、同范围不同档位、UTC 开始与结束日。','补测 EMPLOYEE 账号安全、SUPER_ADMIN 与 SYSTEM_ADMIN 区分、两个有效角色的并集与按行档位、角色调整后的新投影；真实系统证据须另行授权并独立登记。']
}
const suites={
  status:'NOT RUN', boundary:'以下只列候选套件，未执行。仅限后续获准的隔离副本、预装可信依赖、断网、无用户配置与凭证、合成夹具；禁止连接真实服务、共享库和已有数据。',
  checks:[
    {type:'PHPUNIT_PURE',safety:'低风险，PHPUnit 原生 TestCase；仅选这些文件，不按整个 Unit 目录运行。禁用结果缓存，确认 vendor/autoload 无外部副作用。',
      cwd:'backend',command:'../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --do-not-cache-result tests/Unit/Authorization/CapabilityCatalogTest.php tests/Unit/Authorization/V27CapabilityCatalogTest.php tests/Unit/Authorization/RoleTemplateCoverageTest.php tests/Unit/Authorization/AnchorTypeTest.php tests/Unit/Authorization/FieldProfileTest.php tests/Unit/Authorization/BindingDateRangeTest.php tests/Unit/Authorization/SodConflictTest.php tests/Contract/PagePermissionCoverageTest.php',
      covers:'模板枚举、锚点/档位、UTC、SoD、页面动作与契约；不是数据库投影。',refs:['backend/tests/Unit/Authorization/CapabilityCatalogTest.php:85,149,175','backend/tests/Unit/Authorization/V27CapabilityCatalogTest.php:163,173,223','backend/tests/Contract/PagePermissionCoverageTest.php:12,19,113,195,240,363']},
    {type:'NODE_LOCAL',safety:'低风险，清单源扫描；第二个套件另写删临时夹具并调用本地 PHP lint，非纯只读。',cwd:'.',command:'node --test scripts/tests/audit_ui_business_permission_manifest.test.mjs scripts/tests/generate_ui_business_permission_manifest.test.mjs',covers:'UI 对及消费者声明、幂等生成和落盘一致性。',refs:['scripts/tests/audit_ui_business_permission_manifest.test.mjs:53,143','scripts/tests/generate_ui_business_permission_manifest.test.mjs:101,140,151,199']},
    {type:'VITEST',safety:'低风险 jsdom 及 mock；可能写缓存，不独立证明实际 UI 与服务端闭环。',cwd:'frontend',command:'pnpm exec vitest run tests/unit/uiPermissionGate.spec.ts tests/unit/sessionUiPermission.spec.ts tests/unit/roleScopeEditor.spec.ts tests/unit/roleUiPermissionSelection.spec.ts tests/unit/systemRolesPage.spec.ts tests/unit/shellMenu.spec.ts',covers:'菜单、会话、范围编辑、UI 选择与单次保存。rolePermissionMatrix 只是指向新套件的检查。',refs:['frontend/vitest.config.ts:12-15','frontend/tests/unit/roleUiPermissionSelection.spec.ts:16-22','frontend/tests/unit/shellMenu.spec.ts:19-23','frontend/tests/unit/systemRolesPage.spec.ts:17-25','frontend/tests/unit/rolePermissionMatrix.spec.ts:1-18']},
    {type:'LARAVEL_SQLITE',safety:'有条件。RefreshDatabase 会执行迁移、重建和业务写入。phpunit.xml 默认 testing + sqlite :memory: 并非强制；须在一次性干净容器内硬隔离，仅允许内存库，排除环境覆盖、配置缓存、外部驱动和共享存储，不满足则禁跑。',cwd:'backend',command:'../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --do-not-cache-result tests/Feature/IAM/V27PermissionProjectionTest.php tests/Feature/IAM/V27FrontendUiPermissionProjectionTest.php tests/Feature/IAM/AssignedRunAuthorityTest.php tests/Feature/Authorization/AnchorScopeTest.php tests/Feature/Authorization/FieldProjectionTest.php tests/Feature/Authorization/FeatureAccessVersusRowScopeTest.php tests/Feature/Authorization/RoleMatrixTest.php',covers:'投影、目录、生命周期、动态锚点、逐行字段和角色样例；RoleMatrix 的测试夹具不是全量首装模板。',refs:['backend/phpunit.xml:31,37-43','backend/tests/Feature/IAM/V27PermissionProjectionTest.php:41,56,111,384,446','backend/tests/Feature/IAM/V27FrontendUiPermissionProjectionTest.php:22,34,64,76,91','backend/tests/Feature/IAM/AssignedRunAuthorityTest.php:20-72','backend/tests/Feature/Authorization/AuthorizationTestSupport.php:38,70','backend/tests/Feature/Authorization/RoleMatrixTest.php:18,30,168,201','backend/tests/Support/PeopleTestCase.php:22']},
    {type:'EXCLUDED',safety:'非本轮安全范围：real 浏览器、MySQL 8.4、真实登录、安装与同步命令、全量门禁不得直接运行。',refs:['frontend/playwright.real.config.ts:39-48','backend/tests/Support/MySql84/v27-iam-expected-tests.json:84-88','backend/tests/Feature/IAM/RealEntrypointClientLoginTest.php:16-18','install:103-104']}
  ]
}
for(const [key,n] of Object.entries({entry:pages.length,menu:pages.length,groups:menuGroups.length,scopes:7,capability:capabilities.length,uiPairs:ui.length,projectedActions:actions.length,api:apiRows.length})) assert.equal(summary.cells[key],roles.length*n,key)
assert.ok(menuGroups.every(g=>g.pages.length && !g.ref.endsWith(':0')))
assert.equal(matrix.EMPLOYEE.capability['iam.session.manage'],'iam.session.manage')
assert.equal(matrix.EMPLOYEE.entry['hr-employees'],'NO_PAGE')
assert.equal(matrix.SYSTEM_ADMIN.menu['system-permissions'],'MERGED')
assert.equal(matrix.SUPER_ADMIN.menu['employee-detail'],'HIDDEN')
assert.equal(matrix.HR_ADMIN.capability['payroll.run.read'],null)
assert.equal(matrix.HR_ADMIN.entry.payroll,'UI_OWNER')
const save=(name,value)=>writeFileSync(new URL(name+'.json',out),JSON.stringify(value,null,2)+'\n')
save('suites',suites)
save('guide',guide)
save('catalog',{sources,roles,capabilities,menuGroups,pages:pageRows,actions:actionRows,ui:operationRows,serviceActions:serviceRows,apis:apiRows})
save('matrix',matrix)
save('summary',summary)
const {perRole,...totals}=summary
console.log(totals)
