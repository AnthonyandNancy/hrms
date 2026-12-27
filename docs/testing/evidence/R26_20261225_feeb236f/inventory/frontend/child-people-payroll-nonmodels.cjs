'use strict';
// Only explicit, individually hand-reviewed nonmodel rows below are promoted.
// Every new physical event/control has its own appended unit; old units/IDs stay unchanged.
const fs=require('node:fs'),assert=require('node:assert/strict');
const base='docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/';
const child=JSON.parse(fs.readFileSync(base+'child-people-payroll.json','utf8')),reviewed=JSON.parse(fs.readFileSync(base+'reviewed-slot-mappings-people.json','utf8')),catalog=JSON.parse(fs.readFileSync(base+'semantic-slots.json','utf8'));
const before={units:structuredClone(child.units),cases:structuredClone(child.cases),slots:structuredClone(reviewed.slots)},scope=new Set(child.files.map(f=>f.path));
const lines=p=>{const a=fs.readFileSync(p,'utf8').split(/\r?\n/);if(a.at(-1)==='')a.pop();return a;},key=s=>[s.source_path,s.line,s.column,s.tag].join('|');
function openingRef(p,s){const a=lines(p);assert(a[s.line-1].slice(s.column-1).startsWith('<'+s.tag),'Actual tag starts at exact source tuple');let quote='';for(let n=s.line-1;n<a.length;n++)for(let c=n===s.line-1?s.column-1:0;c<a[n].length;c++){const t=a[n][c];if(quote){if(t===quote)quote='';}else if(t==='"'||t==="'")quote=t;else if(t==='>')return {path:p,start_line:s.line,end_line:n+1,start_column:s.column,end_column:c+1};}throw Error('Actual opening tag not closed '+p+' '+s.line);}
function fref(p,name){const a=lines(p),re=new RegExp('^(?:export\\s+)?(?:async\\s+)?function\\s+'+name+'(?:<[^>]+>)?\\('),h=a.flatMap((s,i)=>re.test(s)?[i]:[]);assert.equal(h.length,1,'One actual function '+p+' '+name);const i=h[0],e=a.findIndex((s,n)=>n>i&&/^}/.test(s));assert(e>i);return {path:p,start_line:i+1,end_line:e+1};}
function vref(p,name){const a=lines(p),re=new RegExp('^(?:export\\s+)?(?:const|let)\\s+'+name+'(?:\\s*[:=])'),h=a.flatMap((s,i)=>re.test(s)?[i]:[]);assert.equal(h.length,1,'One actual definition '+p+' '+name);const i=h[0],n=a.findIndex((s,j)=>j>i&&/^(?:export\s+)?(?:(?:const|let|type|interface|function|async function)\s|watch\(|onMounted\(|onBeforeUnmount\()/.test(s));return {path:p,start_line:i+1,end_line:n>=0?n:i+1};}
function ref(p,r){if(Array.isArray(r)){const [start_line,end_line]=r;assert(start_line>=1&&end_line>=start_line&&end_line<=lines(p).length);return {path:p,start_line,end_line};}if(r.startsWith('f:'))return fref(p,r.slice(2));if(r.startsWith('v:'))return vref(p,r.slice(2));if(r.startsWith('l:')){const h=lines(p).flatMap((s,i)=>s.includes(r.slice(2))?[i+1]:[]);assert.equal(h.length,1,'One literal source definition '+p+' '+r);return {path:p,start_line:h[0],end_line:h[0]};}throw Error('Explicit definition required '+r);}
function unit(id){const h=child.units.filter(u=>u.local_id===id);assert.equal(h.length,1,'Related published unit '+id);return h[0];}
let serial=Math.max(...[...child.units,...child.cases].map(v=>Number(v.local_id.slice(4))));const next=()=> 'PPL-'+String(++serial).padStart(4,'0');
const nativeOwners=new Map();for(const s of reviewed.slots)for(const b of s.bindings_reviewed.filter(b=>b.binding.startsWith('event:'))){const k=key(s)+'|'+b.binding;assert(!nativeOwners.has(b.unit_local_id)||nativeOwners.get(b.unit_local_id)===k,'Old shared native unit');nativeOwners.set(b.unit_local_id,k);}
function append(p,s,binding,related,definition_refs,caller_refs,description,apiMode='related'){
 const name='独立物理 '+p.split('/').pop()+' '+s.line+':'+s.column+' '+binding;const old=child.units.filter(u=>u.functionality===name);assert(old.length<=1);if(old.length)return old[0];const context=related[0];assert(context);
 const handler=binding==='control'?(s.props['bind:model']||s.props['bind:to']||s.text||s.tag):s.events.find(e=>'event:'+e.event===binding).handler;
 const rule=(description||('实际'+binding+'='+handler+'；'+related.map(u=>u.functionality+'：'+u.rule).join('；')))+'。本单位只覆盖此真实native event/control及其独立响应；不能拿同handler其它物理入口代替，不以page/menu/model同步推断capability、scope、field ceiling、SoD或owner command通过。actor不默认为employee，员工不创建IAM；未执行动态验证。';
 assert(['none','related'].includes(apiMode));const u={...structuredClone(context),local_id:next(),component:p.split('/').pop(),functionality:name,kind:binding==='control'?'READ_PROJECTION':'INTERACTION',source:[caller_refs.at(-1),...definition_refs,...caller_refs],rule,api:binding==='control'||apiMode==='none'?[]:related.flatMap(u=>u.api||[]),preconditions:[...context.preconditions,'通过本真实物理event/control入口验证；owning API/角色/字段/对象scope与其它入口独立。'],expected:rule,status:'NOT_TESTED',required_scenarios:['normal','boundary']};child.units.push(u);
 for(const r of related)child.cases.push({local_id:next(),unit_local_id:u.local_id,scenario:'normal',title:name+' — '+r.functionality,preconditions:[...r.preconditions,'仅触发源节点'+s.line+':'+s.column+' '+binding],steps:['用合成业务subject与该逻辑entry上下文定位实际源节点。','触发实际'+binding+'='+handler+'，核对具名handler/真实slot或modifier的state/emit/error响应；不模拟别的物理入口或伪造后端成功。'],expected:description||r.rule,status:'NOT_TESTED'});
 child.cases.push({local_id:next(),unit_local_id:u.local_id,scenario:'boundary',title:name+' — 本入口边界与拒绝',preconditions:u.preconditions,steps:['在以上真实definition/caller存在的empty/busy/invalid/no-authority/error边界下触发同一事件。','核对本入口反馈、state/emit与backend执行边界；不把静态函数存在或其它入口成功当本入口通过。'],expected:rule,status:'NOT_TESTED'});return u;
}
function add(p,row){const [line,tag,event,relatedIds,defs,description,column,apiMode]=row;assert(scope.has(p));const binding=event==='control'?'control':'event:'+event,h=catalog.slots.filter(s=>s.source_path===p&&s.line===line&&s.tag===tag&&(column===undefined||s.column===column)&&(binding==='control'?s.models.length===0&&s.events.length===0:s.events.some(e=>'event:'+e.event===binding)));assert.equal(h.length,1,'One exact actual native tuple '+p+' '+line+' '+tag+' '+binding);const s=h[0],k=key(s),existing=reviewed.slots.find(v=>key(v)===k);if(existing?.bindings_reviewed.some(b=>b.binding===binding))return;
 const related=(Array.isArray(relatedIds)?relatedIds:[relatedIds]).map(unit),definition_refs=defs.map(r=>ref(p,r));assert(definition_refs.length);const opening=openingRef(p,s),caller_refs=[opening];let literalRef=null;
 if(binding.startsWith('event:')){const token=new RegExp('@'+event.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=[.\\s=/>])'),a=lines(p),h=a.flatMap((t,i)=>i+1>=s.line&&i+1<=opening.end_line&&token.test(t)?[i+1]:[]);assert.equal(h.length,1,'One actual event attribute in actual opening tag '+p+' '+line+' '+event);const column=a[h[0]-1].search(token)+1;literalRef={path:p,start_line:h[0],end_line:h[0],start_column:column,end_column:column+event.length};caller_refs.push(literalRef);}
 const u=append(p,s,binding,related,definition_refs,caller_refs,description,apiMode),owner=k+'|'+binding;assert(!nativeOwners.has(u.local_id)||nativeOwners.get(u.local_id)===owner,'Never share native unit');nativeOwners.set(u.local_id,owner);
 const v=existing||{source_path:p,line:s.line,column:s.column,tag:s.tag,unit_local_ids:[],bindings_reviewed:[],definition_refs:[],caller_refs:[],behavior:'',reviewed_by:'people-payroll-read'};if(!existing)reviewed.slots.push(v);v.unit_local_ids.push(u.local_id);v.bindings_reviewed.push({binding,unit_local_id:u.local_id});v.definition_refs.push(...definition_refs);v.caller_refs.push(...caller_refs);v.behavior+=(v.behavior?' 独立物理绑定：':'')+u.rule;v.related_existing_unit_ids=[...new Set([...(v.related_existing_unit_ids||[]),...related.map(u=>u.local_id)])];
 if(literalRef){if(!v.explicit_source_bindings)v.explicit_source_bindings=[];v.explicit_source_bindings.push({binding,unit_local_id:u.local_id,property:'on:'+event,expression:s.events.find(e=>e.event===event).handler,source_binding_refs:[literalRef],ast_props_changed:false});}
}
function group(p,rows){p='frontend/src/modules/'+p;for(const row of rows)add(p,row);}
// Payroll: all ninety remaining native event/control bindings, read source-only.
group('payroll/components/PayrollActionBar.vue',[
 [276,'BusinessForm','control','PPL-2412',['v:evidence','v:displayedFieldErrors','v:props','f:paymentPayload','f:validateEvidence','f:confirm'],'付款证据BusinessForm绑定evidence、fieldErrors/submitting/submitError及requestId；仅展示与字段校验状态，reference/manual_confirmation_reason由paymentPayload/validateEvidence决定，真正owner动作经独立confirm及父action事件，不由form挂载假写业务。'],
]);
group('payroll/components/PayrollBatchesPanel.vue',[
 [253,'el-button','click','PPL-1861',['f:load']],[254,'el-button','click','PPL-1859',['f:openCreate']],
 [272,'SearchPanel','query','PPL-1865',['f:applyFilters']],[272,'SearchPanel','reset','PPL-1867',['f:clearFilters']],
 [297,'ErrorState','retry','PPL-1863',['f:load']],[312,'EmptyState','action','PPL-1869',['f:clearFilters']],
 [324,'PayrollRunTable','open','PPL-1875',['f:openRun']],[324,'PayrollRunTable','page-change','PPL-1871',['f:changePage']],[324,'PayrollRunTable','page-size-change','PPL-1873',['f:changePageSize']],
 [343,'FormDialog','update:model-value','PPL-1877',['f:onCreateOpenChange']],
 [352,'BusinessForm','control',['PPL-1845','PPL-1848','PPL-1851'],['v:createPeriod','v:createSchemeId','v:createPayDate','f:saveRun'],'创建form仅绑定三个独立draft fields；校验period/active scheme/optional业务payDate由saveRun处理，owner创建由另一实际click，不是挂载写业务。'],
 [378,'el-button','click','PPL-1879',['l:#footer="{ cancel }"'],'真实cancel是FormDialog footer提供的slot alias；点击取消走共享dialog关闭，不调用saveRun，dirty/busy细节未动态验证。'],[379,'el-button','click','PPL-1854',['f:saveRun']],
]);
group('payroll/components/PayrollRunTable.vue',[
 [82,'DataTable','update:page','PPL-1910',['f:changePage']],[82,'DataTable','update:page-size','PPL-1912',['f:changePageSize']],
 [100,'el-button','click','PPL-1908',['v:emit','f:asRun']],[146,'el-button','click','PPL-3350',['v:emit','f:asRun']],
]);
group('payroll/pages/PayrollWorkspacePage.vue',[
 [118,'el-button','click',['PPL-2121','PPL-2123','PPL-2125','PPL-2127'],['v:visibleTabs','f:selectTab','f:isTabVisible']],[133,'PayrollConfigPanel','open-statutory','PPL-2129',['f:openStatutory']],
]);
group('payroll/components/PayrollPayslipsPanel.vue',[
 [190,'el-button','click','PPL-1936',['f:load']],[199,'SearchPanel','query','PPL-1940',['f:load']],[199,'SearchPanel','reset','PPL-1942',['f:resetFilters']],
 [222,'el-button','click','PPL-1934',['f:openRun']],[223,'el-button','click','PPL-1946',['f:exportRun']],[231,'ErrorState','retry','PPL-1938',['f:load']],
 [280,'el-button','click','PPL-1932',['f:openDetail']],[285,'FormDrawer','update:model-value','PPL-1944',['v:detail','v:detailError','v:detailLoading']],
]);
group('payroll/components/PayslipDrawer.vue',[
 [66,'FormDrawer','update:model-value','PPL-2119',['v:emit','v:props']],[151,'el-button','click','PPL-2117',['f:close']],
]);
group('payroll/components/PayrollReportsPanel.vue',[
 [106,'el-button','click','PPL-2030',['f:refreshSummary']],[115,'SearchPanel','query','PPL-2032',['f:refreshSummary']],[115,'SearchPanel','reset','PPL-2034',['f:resetFilters']],[136,'ErrorState','retry','PPL-2036',['f:load']],
]);
group('payroll/components/PayrollRuleVersionEditor.vue',[
 [170,'FormDialog','update:model-value','PPL-2075',['v:emit','v:props']],
 [181,'BusinessForm','control','PPL-2038',['v:schemeItemId','f:parsedSchemeItemId','f:load'],'此单字段form只绑定schemeItemId；加载按钮才执行GET，id安全整数校验见parsedSchemeItemId，不由form自动读取或写规则。'],
 [183,'el-button','click','PPL-2071',['f:load']],
 [186,'BusinessForm','control',['PPL-2047','PPL-2050','PPL-2044','PPL-2041'],['v:stage','v:roundingMode','v:dependenciesText','v:astText','f:parsedDependencies','f:parsedAst','f:create'],'规则草稿form绑定stage/roundingMode/dependenciesText/astText四独立field；解析与创建由独立create click处理，原AST不会在浏览器执行。'],
 [200,'el-button','click','PPL-2056',['f:create']],[218,'el-button','click','PPL-2061',['f:publish']],[228,'el-button','click','PPL-2066',['f:retire']],
 [240,'BusinessForm','control','PPL-2053',['v:retireReason','f:retire'],'retireReason单字段form仅展示草稿；真正retire由对应行按钮调用，保留历史，不是删除规则。'],[247,'el-button','click','PPL-2073',['f:close']],
]);
group('payroll/components/PayrollConfigPanel.vue',[
 [471,'el-button','click','PPL-2253',['f:load']],[475,'el-button','click',['PPL-2259','PPL-2261','PPL-2263'],['v:activeTab',[475,489]]],
 [498,'el-button','click','PPL-2243',['f:openCreateItem']],[506,'el-button','click','PPL-2267',['v:emit']],
 [511,'SearchPanel','query','PPL-2255',['f:applyItemSearch']],[511,'SearchPanel','reset','PPL-2257',['f:applyItemSearch']],
 [545,'el-button','click','PPL-2245',['f:openVersion']],[548,'el-button','click','PPL-2247',['f:openRetire']],[560,'el-button','click','PPL-2243',['f:openCreateItem']],
 [566,'el-button','click','PPL-2249',['f:openCreateScheme']],[569,'el-button','click','PPL-2265',['v:ruleEditorOpen']],[593,'el-button','click','PPL-2251',['f:openCompensation']],
 [642,'BusinessForm','submit','PPL-2233',['f:saveItem']],[666,'span','input','PPL-2153',['f:captureDateInput','v:itemForm'],'仅捕获真实input target.value（缺target为空）；空或YYYY-MM-DD形状才赋itemForm.effectiveFrom，非法形状不赋值，合法日历日期及owner保存由独立saveItem校验，不产生直接业务写。'],
 [677,'el-button','click','PPL-2269',['v:itemDialogOpen']],[678,'el-button','click','PPL-2207',['f:saveItem']],
 [690,'BusinessForm','submit','PPL-2235',['f:saveVersion']],[695,'span','input','PPL-2165',['f:captureDateInput','v:versionForm'],'仅捕获真实input target.value（缺target为空）；空或YYYY-MM-DD形状才赋versionForm.effectiveFrom，非法形状不赋值，owner追加版本由独立saveVersion，不重写历史。'],
 [705,'el-button','click','PPL-2273',['v:versionDialogOpen']],[706,'el-button','click','PPL-2212',['f:saveVersion']],
 [720,'BusinessForm','submit','PPL-2241',['f:confirmRetire']],[726,'el-button','click','PPL-2277',['v:retireDialogOpen']],[727,'el-button','click','PPL-2217',['f:confirmRetire']],
 [740,'BusinessForm','submit','PPL-2237',['f:saveScheme']],[751,'span','input','PPL-2183',['f:captureDateInput','v:schemeForm'],'仅捕获真实input target.value；空或YYYY-MM-DD形状才赋schemeForm.validFrom，非法形状不赋值，不计算默认UTC日、不调用owner保存。'],
 [761,'el-button','click','PPL-2281',['v:schemeDialogOpen']],[762,'el-button','click','PPL-2223',['f:saveScheme']],
 [773,'BusinessForm','submit','PPL-2239',['f:saveCompensation']],[792,'span','input','PPL-2195',['f:captureDateInput','v:compensationForm'],'仅捕获真实input target.value；空或YYYY-MM-DD形状才赋compensationForm.effectiveFrom，非法形状不赋值；employment来自明确draft/record，不是actor默认，无直接owner业务写。'],
 [810,'el-button','click','PPL-2285',['v:compensationDialogOpen']],[811,'el-button','click','PPL-2228',['f:saveCompensation']],
]);
group('payroll/pages/PayrollRunDetailPage.vue',[
 [504,'el-button','click','PPL-2501',['f:backToWorkspace']],[531,'ErrorState','retry','PPL-2503',['f:load']],
 [605,'PayrollActionBar','update:field-errors','PPL-2427',['v:actionFieldErrors'],'仅接收child emit的fieldErrors赋值；不改变capabilities/subject或调用owner command，submit/error路径为另一真实event。'],
 [605,'PayrollActionBar','action','PPL-2427',['f:performAction'],'当前detail非null才执行；清action状态，按action/payload选择body（review/approve缺payload为comment空，publish为reason空），runPayrollAction后load再记录成功sequence；ApiError保存requestId及首条fieldErrors，finally清submitting。没有前端再授权或initial busy guard，owner cap/SoD/scope仍须真实后端验证，不拿serverallowedActions/Model同步假通过。'],
 [622,'el-button','click','PPL-2445',['f:openMore']],[623,'el-button','click','PPL-2451',['f:openMore']],[624,'el-button','click','PPL-2457',['f:openMore']],[625,'el-button','click','PPL-2463',['f:openMore']],
 [636,'BusinessForm','submit','PPL-2471',['f:submitMore']],[649,'el-button','click','PPL-2473',['f:closeMore'],undefined,27],[649,'el-button','click','PPL-2469',['f:submitMore'],undefined,71],
 [656,'el-button','click',['PPL-2483','PPL-2485','PPL-2487','PPL-2489','PPL-2491'],['v:DETAIL_TABS','f:selectDetailTab']],
 [753,'el-button','click','PPL-2493',['f:download']],[762,'el-button','click','PPL-2497',['f:download']],[853,'el-button','click','PPL-2478',['f:voidCorrection']],[1075,'el-button','click','PPL-2505',['f:openPayslip','f:asPayrollEmployee']],
]);
// People contracts: fifty-five distinct physical bindings, not reused handler units.
group('people/contracts/components/ContractFormDrawer.vue',[
 [386,'BusinessForm','submit','PPL-0614',['f:submit']],
 [416,'el-input','control','PPL-0567',['v:employeeLabel','v:props'],'实际readonly员工label input，与423 picker是不同物理control；显示显式employment/record label而非actor，不输入raw foreign key。'],
 [423,'EmployeePicker','update:model-value','PPL-0567',['v:draft'],'真实picker更新null为draft.employmentId空字符串，否则String(value)；只改明确selected subject草稿，不改actor或创建IAM。',undefined,'none'],
 [456,'el-select','visible-change','PPL-0612',['f:onTemplateVisibleChange','f:loadTemplates']],[456,'el-select','update:model-value','PPL-0576',['f:selectTemplate']],
 [479,'el-button','click','PPL-0612',['f:loadTemplates']],
 [564,'el-button','click','PPL-0614',[[562,562]],'真实FormDrawer footer cancel alias关闭表单；不执行submit，不保存/续签/变更合同。',undefined,'none'],[565,'el-button','click','PPL-0614',['f:submit']],
]);
group('people/contracts/pages/ContractDetailPage.vue',[
 [350,'el-button','click','PPL-0812',['f:backToList']],
 [352,'el-button','click','PPL-0786',['f:openActivate'],'仅初始化并打开显式当前contract激活dialog；不执行confirmActivate，不因menu/page/read授权动作。',undefined,'none'],
 [362,'el-button','click','PPL-0782',['f:openEdit'],'仅打开当前contract追加变更表单，不执行amend、不开新IAM帐号。',undefined,'none'],
 [365,'el-button','click','PPL-0791',['f:openTerminate'],'仅初始化并打开当前contract终止确认，不执行不可撤销confirmTerminate。',undefined,'none'],
 [388,'el-button','click','PPL-0707',['f:load']],[391,'ErrorState','retry','PPL-0707',['f:load']],[402,'EmptyState','action','PPL-0812',['f:backToList']],
 [525,'el-button','click','PPL-0796',['f:downloadAttachment']],[538,'ContractFormDrawer','amend','PPL-0782',['f:amend']],
 [548,'FormDialog','update:model-value','PPL-0786',['v:activateOpen'],'此实际listener无条件置activateOpen=false，不借同model/confirm入口当激活成功。',undefined,'none'],
 [555,'BusinessForm','submit','PPL-0786',['f:confirmActivate']],
 [579,'el-button','click','PPL-0786',['v:activateOpen'],'独立cancel click只置activateOpen=false，不调用owner激活。',undefined,'none'],[580,'el-button','click','PPL-0786',['f:confirmActivate']],
 [591,'FormDialog','update:model-value','PPL-0791',['v:terminateOpen'],'此实际listener无条件置terminateOpen=false，不执行终止命令。',undefined,'none'],
 [598,'BusinessForm','submit','PPL-0791',['f:confirmTerminate']],
 [622,'el-button','click','PPL-0791',['v:terminateOpen'],'独立cancel click只置terminateOpen=false，不改合同历史。',undefined,'none'],[623,'el-button','click','PPL-0791',['f:confirmTerminate']],
]);
group('people/contracts/pages/ContractWorkspacePage.vue',[
 [445,'el-button','click',['PPL-0638','PPL-0628'],['v:activeTab','f:load','f:loadTemplates'],'真实refresh按activeTab===templates选择loadTemplates，否则load；台账/到期与模板read各走真实handler，不是写命令。'],
 [452,'el-button','click','PPL-0677',['f:openCreate']],
 [461,'el-button','click','PPL-0699',['f:openTemplateDialog'],'仅打开/reset模板草稿dialog，不调用saveTemplate/publishTemplate。',undefined,'none'],
 [484,'el-button','click','PPL-0638',['f:load']],
 [489,'el-button','click','PPL-0632',['f:setTab']],[497,'el-button','click','PPL-0634',['f:setTab']],[505,'el-button','click','PPL-0636',['f:setTab']],
 [515,'ErrorState','retry','PPL-0638',['f:load']],[530,'ErrorState','retry','PPL-0638',['f:loadTemplates']],
 [563,'SearchPanel','query','PPL-0638',['f:submitSearch']],[563,'SearchPanel','reset','PPL-0638',['f:resetSearch']],
 [585,'SearchPanel','query','PPL-0624',['f:queryExpirySearch','f:applyExpirySearch']],[585,'SearchPanel','reset','PPL-0624',['f:resetExpirySearch','f:applyExpirySearch']],
 [601,'el-radio-button','control','PPL-0624',['v:expiryWindowDraft',[601,601]],'真实7天choice在expiryWindowDraft group；与30/60节点独立，不拿group model代替此control。'],
 [602,'el-radio-button','control','PPL-0624',['v:expiryWindowDraft',[602,602]],'真实30天choice在expiryWindowDraft group；与7/60节点独立，无直接owner写。'],
 [603,'el-radio-button','control','PPL-0624',['v:expiryWindowDraft',[603,603]],'真实60天choice在expiryWindowDraft group；与7/30节点独立，query/reset另测。'],
 [612,'SearchPanel','query','PPL-0628',['f:loadTemplates']],[612,'SearchPanel','reset','PPL-0628',['f:resetTemplateSearch']],
 [661,'DataTable','update:page','PPL-0638',['f:onPageChange']],[661,'DataTable','update:page-size','PPL-0638',['f:onPageSizeChange']],
 [680,'el-button','click','PPL-0681',['f:view']],[704,'el-button','click','PPL-0681',['f:view']],[706,'el-button','click','PPL-0679',['f:openRenew']],
 [721,'el-button','click','PPL-0681',['f:view'],'真实终止label入口只view当前row到detail；它不是confirmTerminate API，不从label宣称终止已完成。',undefined,'none'],
 [750,'el-button','click','PPL-0703',['f:publishTemplate']],[776,'ContractFormDrawer','save','PPL-0683',['f:save']],
 [786,'FormDialog','update:model-value','PPL-0699',['v:templateDialogOpen'],'实际listener置templateDialogOpen=false，与template保存独立。',undefined,'none'],
 [793,'BusinessForm','submit','PPL-0699',['f:saveTemplate']],
 [821,'el-button','click','PPL-0699',['v:templateDialogOpen'],'只关闭模板dialog；不保存或发布。',undefined,'none'],[823,'el-button','click','PPL-0699',['f:saveTemplate']],
]);
// People departments: forty-four native bindings; preview and commit stay separate.
group('people/departments/components/DepartmentFormDrawer.vue',[
 [140,'FormDrawer','confirm','PPL-0880',['f:submit']],[147,'BusinessForm','submit','PPL-0880',['f:submit']],
 [251,'el-button','click','PPL-0880',['v:open'],'仅open computed setter关闭drawer；不执行submit/跨域写。',undefined,'none'],[252,'el-button','click','PPL-0880',['f:submit']],
]);
group('people/departments/components/DepartmentMembersPanel.vue',[
 [197,'el-button','click','PPL-0907',['v:emit','v:props'],'真实retry只emit refresh；Parent refreshMembers读取当前明确department，child不执行owning command。',undefined,'none'],
 [218,'router-link','control','PPL-1009',[[217,217]],'真实row:member slot构建/hr/employees/${member.employment_id}，是显式业务member id而非actor；route兼容/目标ID语义尚未动态验证，不宣称链接可用。'],
 [237,'el-button','click','PPL-1040',['f:askRemove'],'选择当前member并打开二次移除确认，不执行confirmRemoval，不删历史。',undefined,'none'],
 [255,'el-button','click','PPL-1036',['v:addOpen'],'仅addOpen=true打开调入draft；实际submitAdd另测，不从打开推定权限。',undefined,'none'],
 [260,'BusinessForm','submit','PPL-1036',['f:submitAdd']],
 [282,'el-button','click','PPL-1036',[[281,281]],'真实add footer cancel alias，不是top-level cancel函数；只取消，busy/dirty由共享overlay处理，未实测。',undefined,'none'],[284,'el-button','click','PPL-1036',['f:submitAdd']],
 [299,'FormDialog','update:model-value','PPL-1040',['f:closeRemoval'],'真实inline仅open=false调用closeRemoval；open=true不close，不触发owner移除。',undefined,'none'],
 [299,'FormDialog','confirm','PPL-1040',['f:confirmRemoval']],[313,'BusinessForm','submit','PPL-1040',['f:confirmRemoval']],
 [328,'el-button','click','PPL-1040',[[327,327]],'真实移除footer cancel alias，不执行confirmRemoval。',undefined,'none'],
 [329,'el-button','click','PPL-1040',[[327,327],'f:confirmRemoval'],'真实footer confirm alias触发FormDialog confirm，再到confirmRemoval；不是伪造具名confirm定义，不可用另一个submit节点代替。'],
]);
group('people/departments/components/DepartmentTree.vue',[
 [89,'div','click','PPL-0893',['v:emit'],'真实row click emit select(row.node.id)；与toggle是不同事件，不能把展开成功当选择成功，不写业务。',undefined,'none'],
 [96,'el-button','click','PPL-0893',['f:toggle'],'真实toggle(row.node.id)只改展开state；源click modifier/事件隔离按实际caller，不代替89 select。',undefined,'none'],
]);
group('people/departments/pages/DepartmentWorkspacePage.vue',[
 [606,'el-button','click','PPL-0904',['f:loadWorkspace']],[608,'el-button','click','PPL-0978',['f:openCreate'],'只打开顶层新部门drawer；不调用saveDepartment。',undefined,'none'],
 [620,'SearchPanel','query','PPL-0885',['f:querySearch','f:applySearch']],[620,'SearchPanel','reset','PPL-0885',['f:resetSearch','f:applySearch']],
 [652,'el-button','click','PPL-0904',['f:loadWorkspace']],[669,'el-button','click','PPL-0904',['f:loadWorkspace']],
 [719,'el-button','click','PPL-0978',['f:openCreate'],'空态另一物理new部门入口；只打开drawer，不借608结果。',undefined,'none'],
 [730,'DepartmentTree','select','PPL-0904',['f:selectDepartment']],
 [753,'el-button','click','PPL-0978',['f:openCreate','v:selectedNode'],'以显式selectedNode.id打开下级部门drawer，无直接save或actor subject fallback。',undefined,'none'],
 [763,'el-button','click','PPL-0978',['f:openEdit'],'仅打开当前部门编辑drawer，不直接修订事实。',undefined,'none'],
 [772,'el-button','click','PPL-0995',['f:openMove'],'仅打开迁移draft；preview/commit独立，不产生business write。',undefined,'none'],
 [784,'el-button','click',['PPL-0913','PPL-0915','PPL-0917','PPL-0919'],['v:DEPARTMENT_TABS','f:changeTab']],
 [869,'el-button','click','PPL-0904',['f:selectDepartment']],[883,'el-button','click','PPL-0907',['f:refreshMembers']],[919,'DepartmentMembersPanel','refresh','PPL-0907',['f:refreshMembers']],
 [939,'el-button','click','PPL-0910',['f:refreshStaffing']],
 [943,'el-button','click','PPL-1005',['f:openHeadcount'],'只打开追加编制draft，不调用submitHeadcount。',undefined,'none'],
 [1001,'DepartmentFormDrawer','save','PPL-0978',['f:saveDepartment']],
 [1023,'BusinessForm','submit','PPL-0995',['f:enterMoveConfirmation']],[1075,'el-button','click','PPL-0995',['f:closeMove'],'只关闭move overlay，不调用preview/commit。',undefined,'none'],
 [1076,'el-button','click','PPL-0995',['f:enterMoveConfirmation']],[1086,'el-button','click','PPL-0999',['f:confirmMove']],
 [1098,'FormDialog','confirm','PPL-1005',['f:submitHeadcount']],[1108,'BusinessForm','submit','PPL-1005',['f:submitHeadcount']],
 [1123,'el-button','click','PPL-1005',['v:headcountOpen'],'仅headcountOpen=false取消，不保存编制版本。',undefined,'none'],[1124,'el-button','click','PPL-1005',['f:submitHeadcount']],
]);
// Employee eighty-one native bindings; profile field-type sets are from RESOURCE_CONFIG.
group('people/employees/components/EmployeeCreateDrawer.vue',[
 [327,'FormDrawer','update:model-value','PPL-0226',['f:close'],'真实update调用close；不调用submit/创建employee或IAM，busy由close源规则独立处理。',undefined,'none'],
 [327,'FormDrawer','confirm','PPL-0226',['f:submit']],[334,'BusinessForm','submit','PPL-0226',['f:submit']],
]);
group('people/employees/components/EmployeeFilter.vue',[
 [77,'SearchPanel','query','PPL-0113',['f:query','f:payload']],[77,'SearchPanel','reset','PPL-0113',['f:reset','f:payload']],
]);
group('people/employees/components/EmployeeImportDrawer.vue',[
 [120,'ElDrawer','close','PPL-0144',['f:close'],'真实close emit关闭，不加载/创建import job，不提交owner employee写。',undefined,'none'],
 [142,'ElButton','click','PPL-0144',['f:load']],[147,'DataTable','update:page','PPL-0144',['f:changePage']],[147,'DataTable','update:page-size','PPL-0144',['f:changePageSize']],
 [163,'RouterLink','control','PPL-0165',[[163,163]],'真实平台导入审计deep link control，按该记录构建，不是执行employee import或读取user-supplied服务器路径。'],
]);
group('people/employees/components/EmployeeTable.vue',[
 [93,'el-table','row-click','PPL-0249',['v:emit'],'真实typed row-click只emit view(row)；业务subject是row，不是actor；owner操作按钮隔离另测。',undefined,'none'],
 [139,'div','click','PPL-0249',[[139,139]],'真实@click.stop没有handler body：只停止冒泡，不伪造函数/emit，也不当row view成功。',undefined,'none'],
 [141,'el-button','click','PPL-0249',['v:emit'],'真实只emit archive(row)，parent独立owner确认/授权；不从cell按钮推定归档成功。',undefined,'none'],
 [151,'el-button','click','PPL-0249',['v:emit'],'真实只emit restore(row)，与archive/view是不同物理primitive。',undefined,'none'],
 [176,'el-pagination','current-change','PPL-0249',['v:emit'],'真实current-change emit update:page原始event值；parent分页handler独立，不调用owner写。',undefined,'none'],
 [176,'el-pagination','size-change','PPL-0249',['v:emit'],'真实size-change emit update:pageSize原始event值；与page event独立，不伪造kebab source属性。',undefined,'none'],
]);
group('people/employees/components/EmployeeTabs.vue',[
 [356,'el-button','click',['PPL-0304','PPL-0306','PPL-0308','PPL-0310','PPL-0312','PPL-0314','PPL-0316','PPL-0318'],['v:TABS','f:selectTab']],
 [404,'el-button','click','PPL-0320',['v:activeTab','f:load']],
]);
group('people/employees/components/EmployeeSummary.vue',[
 [180,'el-button','click','PPL-0281',['v:emit'],'真实emit edit，只通知parent，不直接写employee档案或提供IAM。',undefined,'none'],
 [187,'el-button','click','PPL-0281',['v:emit'],'真实emit move，只通知parent打开explicit subject异动，不默认actor employment。',undefined,'none'],
 [197,'el-button','click','PPL-0281',['v:emit'],'真实emit archive，owner确认与cap/scope/field由parent/backend独立。',undefined,'none'],
 [207,'el-button','click','PPL-0281',['v:emit'],'真实emit restore，与archive primitive独立，旧employment/audit/history不删除。',undefined,'none'],
]);
group('people/employees/components/EmployeeChangeList.vue',[
 [441,'el-button','click','PPL-0510',['f:openCreate'],'只初始化并打开显式props.employmentId变更draft，不保存/提交审批。',undefined,'none'],
 [452,'ErrorState','retry','PPL-0507',['f:reload']],
 [472,'el-button','click','PPL-0518',['v:selectedId'],'只selectedId=Number(row.id)选择当前列表record；不把row id替换成actor/employee subject。',undefined,'none'],
 [482,'el-button','click','PPL-0514',['f:submitRequest','v:rows']],
 [510,'el-button','click','PPL-0518',['f:openEdit','v:selected'],'只打开selected draft编辑；不执行submitDraftForm或submitRequest。',undefined,'none'],
 [557,'RouterLink','control','PPL-0518',['v:selected',[555,561]],'真实selected.caseIdVisible且caseId非null才显示/workflow/cases/${selected.caseId}；显式owning record case，不从actor取subject。'],
 [579,'FormDialog','update:model-value','PPL-0510',['v:formOpen'],'实际listener formOpen=false，不执行变更草稿owner写。',undefined,'none'],
 [579,'FormDialog','confirm','PPL-0510',['f:submitDraftForm']],
 [587,'BusinessForm','control','PPL-0510',['v:draft','f:submitDraftForm'],'真实BusinessForm绑定draft/error/disabled与field布局；该control无submit event，outer579 confirm才保存，禁止造出BusinessForm submit。'],
]);
group('people/employees/components/EmployeeFileList.vue',[
 [414,'ErrorState','retry','PPL-0468',['f:reload']],[435,'el-button','click','PPL-0476',['f:downloadById']],[447,'el-button','click','PPL-0480',['f:removeById']],
 [464,'el-button','click','PPL-0471',['v:uploadOpen'],'仅打开显式props.employmentId附件draft，不触发上传owner command。',undefined,'none'],
 [469,'BusinessForm','submit','PPL-0471',['f:submitUpload','f:performUpload']],
 [471,'el-upload','control','PPL-0446',['f:onUploadChange','f:onUploadRemove','f:chooseFile'],'真实auto-upload=false、limit1、disabled uploading、accept白名单、on-change/on-remove回调控件；选文件/校验不产生business上传，submitUpload独立。'],
 [481,'el-button','control','PPL-0446',[[471,480],'f:onUploadChange'],'真实ElUpload子button选择文件control，没有@click/event handler；不得借471的model/回调ID代替，也不推定上传完成。'],
 [509,'el-button','click','PPL-0471',[[508,508]],'真实footer cancel alias，非top-level cancel函数；不执行performUpload，busy/dirty仍未动态验证。',undefined,'none'],
 [511,'el-button','click','PPL-0471',['f:submitUpload','f:performUpload']],
]);
group('people/employees/components/EmployeeProfileSection.vue',[
 [494,'el-button','click',['PPL-0344','PPL-0374','PPL-0406','PPL-0437'],['f:openCreate','v:RESOURCE_CONFIG'],'四resource各只打开/create draft，不调用submit；仅从明确props.employmentId/resource选择owner实体。',undefined,'none'],
 [505,'ErrorState','retry',['PPL-0341','PPL-0371','PPL-0403','PPL-0434'],['f:reload','v:RESOURCE_CONFIG']],
 [525,'el-button','click',['PPL-0344','PPL-0374','PPL-0406','PPL-0437'],['f:openEdit','v:RESOURCE_CONFIG'],'只按Number(row.id)找到当前resource row并开draft；不借actor、masked值或submit成功。',undefined,'none'],
 [536,'el-button','click',['PPL-0348','PPL-0378','PPL-0410','PPL-0441'],['f:retire','v:RESOURCE_CONFIG']],
 [551,'FormDialog','update:model-value',['PPL-0344','PPL-0374','PPL-0406','PPL-0437'],['f:closeForm'],'真实update调用closeForm，按源busy规则关闭/reset草稿，不提交owner修订。',undefined,'none'],
 [551,'FormDialog','confirm',['PPL-0344','PPL-0374','PPL-0406','PPL-0437'],['f:submit','v:RESOURCE_CONFIG']],
 [559,'BusinessForm','control',['PPL-0323','PPL-0326','PPL-0329','PPL-0332','PPL-0335','PPL-0338','PPL-0353','PPL-0356','PPL-0359','PPL-0362','PPL-0365','PPL-0368','PPL-0383','PPL-0386','PPL-0389','PPL-0393','PPL-0397','PPL-0400','PPL-0415','PPL-0418','PPL-0422','PPL-0425','PPL-0428','PPL-0431'],['v:draft','v:RESOURCE_CONFIG'],'实际RESOURCE_CONFIG四resource共24逻辑fields的draft/error/disabled wrapper；没有BusinessForm submit，不把不同field type或551 confirm合并为同一primitive。'],
 [569,'el-select','update:model-value',['PPL-0326','PPL-0386','PPL-0415'],['f:setText','v:RESOURCE_CONFIG'],'实际select仅degree/relationship/certificate_type；setText(field.key,String(event??空))改draft，无owner写。',undefined,'none'],
 [579,'el-input','update:model-value',['PPL-0323','PPL-0329','PPL-0353','PPL-0356','PPL-0365','PPL-0383','PPL-0389','PPL-0393','PPL-0418','PPL-0422'],['f:setText','v:RESOURCE_CONFIG'],'实际text10字段，setText(field.key,event)；电话/邮箱不得从旧masked/read响应恢复明文，submit独立owner授权。',undefined,'none'],
 [587,'el-checkbox','update:model-value',['PPL-0397','PPL-0400'],['f:setBoolean','v:RESOURCE_CONFIG'],'实际contacts is_emergency/is_primary，只有event===true写true，其他false；不把两个field合为一个逻辑案例。',undefined,'none'],
 [594,'el-date-picker','update:model-value',['PPL-0332','PPL-0335','PPL-0359','PPL-0362','PPL-0425','PPL-0428'],['f:setText','v:RESOURCE_CONFIG'],'实际六date fields，setText String(event??空)，value-format来自真实datepicker，不宣称calendar/owner验证已通过，不用UTC默认业务日。',undefined,'none'],
 [603,'el-input-number','update:model-value','PPL-0431',['f:setText','v:RESOURCE_CONFIG'],'实际certificates.document_id numeric input转null/undefined为空，否则String；这是源raw-number附件引用而非compact picker，兼容/合规仍UNVERIFIED，不造不存在picker。',undefined,'none'],
 [611,'el-input','update:model-value',['PPL-0338','PPL-0368'],['f:setText','v:RESOURCE_CONFIG'],'实际textarea仅education.notes/experiences.notes，setText原始event，不把text离职原因错配到此节点，无owner写。',undefined,'none'],
]);
group('people/employees/pages/EmployeeDetailPage.vue',[
 [361,'el-button','click','PPL-0288',['f:backToList']],[375,'el-button','click','PPL-0288',['f:backToList']],[382,'el-button','click','PPL-0288',['f:backToList']],
 [385,'ErrorState','retry','PPL-0285',['f:load']],
 [398,'EmployeeSummary','edit','PPL-0288',['f:editEmployee']],[398,'EmployeeSummary','archive','PPL-0290',['f:archive']],[398,'EmployeeSummary','restore','PPL-0295',['f:restore']],
 [398,'EmployeeSummary','move','PPL-0300',['f:openMovement']],[410,'EmployeeTabs','update:tab','PPL-0288',['f:onTabChange']],[458,'MovementFormDrawer','created','PPL-0300',['f:onMovementCreated']],
]);
group('people/employees/pages/EmployeeListPage.vue',[
 [351,'el-button','click','PPL-0115',['f:load']],[353,'el-button','click','PPL-0226',['f:openCreate'],'仅createOpen打开onboarding draft；不调用owner onboarding，不创建IAM。',undefined,'none'],
 [357,'el-button','click','PPL-0140',['f:openWizard'],'仅打开versioned平台import wizard；preview零business写/commit重授权由独立平台owner链验证，未执行。',undefined,'none'],
 [358,'el-button','click','PPL-0144',['f:openImports'],'仅打开导入历史drawer，不执行import job/owner写。',undefined,'none'],[363,'el-button','click','PPL-0134',['f:onExport']],
 [375,'EmployeeFilter','change','PPL-0115',['f:onFilterChange']],
 [386,'el-alert','close','PPL-0226',['v:successMessage','v:pendingCase'],'真实successMessage空、pendingCase=null，仅清已显示反馈，不撤销Case或删除历史。',undefined,'none'],
 [389,'RouterLink','control','PPL-0226',['v:pendingCase',[389,394]],'真实pendingCase且canReadLifecycleCase才显示/hr/movements/${pendingCase.case_id}；是owning onboarding record Case，不默认actor employment。'],
 [414,'el-button','click','PPL-0118',['v:router'],'真实router.push首页，仅navigation，不借page/menu授权业务。',undefined,'none'],[417,'ErrorState','retry','PPL-0121',['f:load']],
 [426,'EmptyState','action',['PPL-0226','PPL-0115'],['v:canOnboard','f:openCreate','f:resetFilters'],'真实canOnboard分支开onboarding draft，否则resetFilters；两分支独立，仅开UI/read，不执行owner employee或IAM写。',undefined,'none'],
 [434,'EmployeeTable','update:page','PPL-0118',['f:onPageChange']],[434,'EmployeeTable','update:page-size','PPL-0118',['f:onPageSizeChange']],
 [434,'EmployeeTable','view','PPL-0118',['f:view']],[434,'EmployeeTable','archive','PPL-0124',['f:onArchive']],[434,'EmployeeTable','restore','PPL-0129',['f:onRestore']],
 [453,'EmployeeCreateDrawer','created','PPL-0226',['f:onCreated'],'真实created callback关闭/反馈显式onboarding Case，owner创建在child submit；不重复POST或自动IAM provisioning。',undefined,'none'],
 [469,'ImportWizard','completed','PPL-0140',['f:onImportCompleted'],'真实completed callback刷新employee读projection，import commit owner链另测；不伪造command或沿用actor为subject。'],
]);
// Movement thirty-six native bindings: draft/submit/decision/task controls are not aliases.
group('people/lifecycle/components/MovementFormDrawer.vue',[
 [552,'FormDrawer','closed','PPL-1495',['f:resetDraft'],'真实closed仅reset局部draft/错误/idempotency状态，不撤销/删除owning movement或历史。',undefined,'none'],
 [559,'BusinessForm','submit','PPL-1497',['f:submitForApproval','f:submit','f:buildPayload']],
 [590,'EmployeePicker','update:model-value','PPL-1404',['v:draft'],'真实employment picker仅null为空，否则String(value)；显式chosen subject，不从actor employment默认。',undefined,'none'],
 [623,'DepartmentPicker','update:model-value','PPL-1423',['v:draft'],'真实onboarding orgUnit picker更新draft.orgUnitId；不拿690transfer节点代替，不直接写employee/IAM。',undefined,'none'],
 [690,'DepartmentPicker','update:model-value','PPL-1450',['v:draft'],'真实transfer orgUnit picker更新draft.orgUnitId；null为空否则String，与onboarding独立。',undefined,'none'],
 [700,'PositionPicker','update:model-value','PPL-1453',['v:draft'],'真实position picker更新显式draft.positionId，null为空否则String；不是raw FK文本或actor默认。',undefined,'none'],
 [756,'DepartmentPicker','update:model-value','PPL-1469',['v:draft'],'真实secondment hostOrgUnit picker更新draft.hostOrgUnitId；不与所属部门/actor混用。',undefined,'none'],
 [811,'el-button','click','PPL-1495',['f:close']],[814,'el-button','click','PPL-1491',['f:saveDraft','f:submit','f:buildPayload']],
 [822,'el-button','click','PPL-1493',['f:submitForApproval','f:submit','f:buildPayload']],
]);
group('people/lifecycle/pages/MovementDetailPage.vue',[
 [550,'el-button','click','PPL-1684',['f:backToList']],[559,'el-button','click','PPL-1688',['f:load']],[560,'el-button','click','PPL-1686',['f:openEmployee']],
 [577,'ErrorState','retry','PPL-1690',['f:load']],
 [700,'el-button','click','PPL-1674',['f:updateChecklist']],[708,'el-button','click','PPL-1679',['f:updateChecklist']],
 [746,'el-button','click','PPL-1654',['f:submitDraft']],
 [768,'ElFormItem','control','PPL-1648',[[768,777]],'真实withdraw comment的label/error/disabled wrapper；内部model与780 owner withdraw独立，此control不执行撤回或删除history。'],
 [780,'el-button','click','PPL-1659',['f:withdraw']],
 [802,'ElFormItem','control','PPL-1651',[[802,812]],'真实decision comment的label/error/disabled wrapper；815 REJECT/825 APPROVE是两个独立native/action，不从wrapper/read授予决定权限。'],
 [815,'el-button','click','PPL-1669',['f:decide']],[825,'el-button','click','PPL-1664',['f:decide']],
]);
group('people/lifecycle/pages/MovementWorkspacePage.vue',[
 [356,'el-button','click','PPL-1559',['f:load']],
 [358,'el-button','click','PPL-1555',['v:drawerOpen'],'仅drawerOpen=true打开显式movement draft，不创建/提交owner，不默认actor subject。',undefined,'none'],
 [377,'ErrorState','retry','PPL-1557',['f:load']],
 [395,'el-button','click',['PPL-1533','PPL-1535','PPL-1537','PPL-1539','PPL-1541','PPL-1543','PPL-1545'],['v:typeTabs','f:setTypeFilter']],
 [408,'el-button','click','PPL-1547',['f:setView']],[416,'el-button','click','PPL-1549',['f:setView']],
 [426,'SearchPanel','query','PPL-1528',['f:resetPageAndLoad']],[426,'SearchPanel','reset','PPL-1528',['f:resetFiltersAndLoad']],
 [476,'el-table','row-click','PPL-1561',['f:openCase']],[523,'el-button','click','PPL-1563',['f:openCase']],
 [537,'el-button','click','PPL-1551',['f:previousPage']],[538,'el-button','click','PPL-1553',['f:nextPage']],[549,'li','click','PPL-1565',['f:openCase']],
 [568,'MovementFormDrawer','created','PPL-1555',['f:onDrawerCreated'],'真实created callback仅关闭/刷新当前management projection；owner创建由drawer submit，不重复command或伪造成功。'],
]);
// Positions forty-one native bindings; existing three logical row.value model IDs remain.
group('people/positions/components/PositionFormDrawer.vue',[
 [209,'FormDrawer','confirm','PPL-1107',['f:submit']],[216,'BusinessForm','submit','PPL-1107',['f:submit']],
 [330,'el-button','click','PPL-1107',['v:open'],'真实open=false computed setter只关闭drawer，与331 submit独立，不写owner。',undefined,'none'],[331,'el-button','click','PPL-1107',['f:submit']],
]);
group('people/positions/components/PositionGradesPanel.vue',[
 [181,'el-button','click','PPL-1265',['f:load']],[188,'el-button','click','PPL-1261',['f:openCreate']],
 [207,'el-button','click','PPL-1229',['f:load']],[241,'el-button','click','PPL-1263',['f:openEdit']],
 [253,'FormDialog','update:model-value','PPL-1267',['v:editorOpen'],'真实inline仅open=false置editorOpen=false；open=true不close，不执行save。',undefined,'none'],
 [253,'FormDialog','confirm','PPL-1257',['f:save']],[262,'BusinessForm','submit','PPL-1257',['f:save']],
 [290,'el-button','click','PPL-1267',[[289,289]],'真实footer cancel alias，未定义top-level cancel，不调用save或owner upsert。',undefined,'none'],
 [291,'el-button','click','PPL-1257',[[289,289],'f:save'],'真实footer confirm alias→FormDialog confirm→save，与253/262不同primitive，不造具名confirm。'],
]);
group('people/positions/components/PositionRequirementsPanel.vue',[
 [187,'el-button','click','PPL-1295',['f:load']],[216,'el-button','click','PPL-1269',['f:load']],
 [229,'el-button','click','PPL-1297',['v:editorOpen'],'真实editorOpen=true仅打开资格draft，不写新snapshot或改old version。',undefined,'none'],
 [245,'BusinessForm','submit','PPL-1290',['f:save']],
 [291,'el-button','click','PPL-1299',['v:editorOpen'],'真实editorOpen=false只取消，与245/292 save及257三个logical row.value models独立。',undefined,'none'],[292,'el-button','click','PPL-1290',['f:save']],
]);
group('people/positions/components/PositionStaffPanel.vue',[
 [95,'el-button','click','PPL-1322',['f:load']],[118,'el-button','click','PPL-1322',['f:load']],
]);
group('people/positions/components/PositionTable.vue',[
 [173,'el-button','click','PPL-1178',['v:emit'],'真实只emit view(row)，subject来自position row；parent viewPosition独立，不执行业务写。',undefined,'none'],
 [192,'el-button','click','PPL-1174',['f:previousPage']],[202,'el-button','click','PPL-1176',['f:nextPage']],
]);
group('people/positions/pages/PositionWorkspacePage.vue',[
 [482,'el-button','click','PPL-1227',['f:loadWorkspace']],
 [490,'el-button','click','PPL-1223',['v:importOpen'],'真实importOpen=true仅打开versioned平台import UI，不执行preview/commit、不接user服务器路径。',undefined,'none'],
 [499,'el-button','click','PPL-1217',['f:openCreate']],[530,'el-button','click','PPL-1134',['f:loadWorkspace']],
 [535,'el-button','click',['PPL-1139','PPL-1141','PPL-1143'],['v:WORKSPACE_TABS','f:selectTab']],
 [551,'SearchPanel','query','PPL-1134',['f:applyServerFilters']],[551,'SearchPanel','reset','PPL-1134',['f:resetFilters']],
 [631,'el-button','click','PPL-1217',['f:openCreate']],[640,'PositionTable','update:page','PPL-1134',['f:onPageChange']],[640,'PositionTable','view','PPL-1137',['f:viewPosition']],
 [672,'el-button','click','PPL-1219',['f:openEdit','v:selected']],[682,'el-button','click','PPL-1211',['f:toggleSelectedStatus']],[691,'el-button','click','PPL-1225',['f:closeDetail']],
 [698,'el-button','click',['PPL-1145','PPL-1147','PPL-1149','PPL-1151'],['v:DETAIL_TABS','f:selectDetailTab']],
 [790,'el-button','click','PPL-1221',['f:openEdit','v:selected']],[804,'PositionFormDrawer','save','PPL-1207',['f:savePosition']],
 [818,'ImportWizard','completed','PPL-1227',['f:loadWorkspace'],'真实platform completed仅refresh position projection；owner import执行和重授权另测，不在callback再次commit。'],
]);
// Reporting one hundred three remaining physical bindings, hand-reviewed dispatch.
group('reporting/components/DashboardSections.vue',[
 [133,'RouterLink','control','PPL-3024',[[133,138]]],[171,'RouterLink','control','PPL-3026',[[171,176]]],[232,'RouterLink','control','PPL-3028',[[232,237]]],
]);
group('reporting/components/ExportPanel.vue',[
 [238,'BusinessForm','control','PPL-2927',['v:purpose'],'真实purpose cast model wrapper与240 purpose model独立，无submit event，不创建export job。'],
 [249,'el-checkbox','control','PPL-2930',['v:exportableFields','v:selectedFields',[249,256]],'真实for exportableFields只render definition.fields中exportable项，key/value=field.key及fieldLabel；checkbox独立于group model，empty/unknown/field-ceiling边界另测，无直接job写。'],
]);
group('reporting/components/NoticeComposer.vue',[
 [355,'FormDrawer','update:model-value','PPL-2922',['f:close'],'真实inline仅open=false调用close→emit closed，true不关闭，不调用save/publish。',undefined,'none'],
 [355,'FormDrawer','close-request','PPL-2920',[[365,365]],'真实() => undefined无state/emit/command；不能拿364 update或499 cancel当本listener响应，shared dirty/busy关闭链未实测。',undefined,'none'],
 [355,'FormDrawer','field-error-focus','PPL-2922',[[366,366]],'真实() => undefined无focus/emit/command；实际共享field focus链另验，不伪造具名handler或成功。',undefined,'none'],
 [468,'el-button','click','PPL-2918',['f:refreshAudiencePreview']],[499,'el-button','click','PPL-2920',['f:close']],
 [506,'el-button','click','PPL-2898',['f:saveDraft']],[522,'el-button','click','PPL-2906',['f:submitForApproval']],
 [532,'el-button','click','PPL-2910',['f:publishApproved']],[542,'el-button','click','PPL-2914',['f:createRevision']],
]);
group('reporting/components/ReportRunner.vue',[
 [103,'SearchPanel','query','PPL-2973',['f:runDraft'],'真实runDraft只shape-check asOf，否则props.asOf；过滤blank/null/undefined filters，再依次emit update:asOf/update:filters/run快照。无calendar-date成功推断或直接owner调用。',undefined,'none'],
 [103,'SearchPanel','reset','PPL-2977',['f:resetDraft','f:runDraft'],'真实reset恢复defaults的asOf/filter keys再runDraft发明确snapshot；不是仅清UI或自动owner写，parent execute独立。',undefined,'none'],
]);
group('reporting/components/NoticeDetailDrawer.vue',[
 [424,'el-button','click','PPL-3079',['v:emit'],'真实emit closed通知parent，不删除notice或撤销owner命令。',undefined,'none'],
 [434,'el-button','click',['PPL-3069','PPL-3071','PPL-3073','PPL-3075','PPL-3077'],['v:tabs','f:setTab']],
 [487,'el-button','click','PPL-3081',['f:acknowledge']],
 [560,'el-button','click','PPL-3093',['f:actionEdit'],'真实actionEdit只emit edit(notice)，parent editNotice打开draft；不直接owner PATCH。',undefined,'none'],
 [569,'el-button','click','PPL-3095',['f:actionDetail'],'真实只emit submitted(notice)，parent1034 submitApproval独立；不把emit当审批提交成功。',undefined,'none'],
 [583,'el-button','click','PPL-3099',['f:actionDecision'],'真实actionDecision只emit decided(notice,APPROVE)；parent决定与SoD/override/backend授权独立。',undefined,'none'],
 [591,'el-button','click','PPL-3103',['f:actionDecision'],'真实actionDecision只emit decided(notice,REJECT)，与583是两个独立native，不直接owner决定。',undefined,'none'],
 [606,'el-button','click','PPL-3107',['f:actionPublish'],'真实只emit published(notice)交parent publishApproved；不是发布API成功。',undefined,'none'],
 [620,'el-button','click','PPL-3111',['f:actionRetract'],'真实只emit retracted(notice)，parent owner撤回另验，历史不删除。',undefined,'none'],
 [636,'el-button','click','PPL-3115',['f:actionSchedule'],'真实只emit scheduled(notice)，parent显式scheduleApproved执行另验，不默认UTC日期。',undefined,'none'],
 [651,'el-button','click','PPL-3119',['f:actionCancelSchedule'],'真实只emit scheduleCancelled(notice)，parent先打开reason确认，不直接取消排期。',undefined,'none'],
 [666,'el-button','click','PPL-3121',['f:actionCreateRevision'],'真实只emit createRevision(notice)打开下一版composer，不改已发布snapshot。',undefined,'none'],
 [680,'el-button','click','PPL-3123',['f:actionArchive'],'真实只emit archived(notice)请求parent确认，不执行归档owner。',undefined,'none'],
 [695,'el-button','click','PPL-3125',['f:actionRestore'],'真实只emit restored(notice)，parent restoreArchived另执行，不删旧audit/history。',undefined,'none'],
 [710,'el-button','click','PPL-3129',['f:actionTrash'],'真实只emit trashed(notice)，parent二次确认另验，非物理删除。',undefined,'none'],
 [725,'el-button','click','PPL-3131',['f:actionRestoreTrash'],'真实emit restoredTrash camel name，parent source监听restored-trash；不伪造源emit名或直接restore API。',undefined,'none'],
 [771,'el-button','click','PPL-3085',['f:sendReminder']],[782,'el-button','click','PPL-3089',['f:exportReads']],
 [891,'el-button','control','PPL-3067',['f:saveTemplate',[891,893]],'真实native-type=submit按钮无@click；触发已独立映射BusinessForm submit→saveTemplate，产生新template version须owner cap，不能复用form handler ID代替此control。'],
]);
group('reporting/pages/DashboardPage.vue',[
 [188,'el-button','click','PPL-2993',['f:load']],[192,'SearchPanel','query','PPL-2987',['f:querySearch','f:applySearch']],
 [192,'SearchPanel','reset','PPL-2991',['f:resetSearch','f:applySearch']],[228,'ErrorState','retry','PPL-2995',['f:load']],
 [261,'MetricCard','drill','PPL-2998',['f:drill']],
 [286,'ErrorState','retry',['PPL-2998','PPL-2995'],['v:selectedMetric','f:drill','f:load'],'真实selectedMetric存在就drill(selectedMetric)，否则load主快照；两个branch正常case，不借其它refresh/metric入口，不执行business写。'],
]);
group('reporting/pages/ReportsPage.vue',[
 [225,'el-button','click','PPL-3030',['f:load']],[239,'ErrorState','retry','PPL-3032',['f:load']],
 [258,'ReportCatalog','select','PPL-3035',['v:selectedCode'],'真实selectedCode=event只选catalog code；未自动execute或export。',undefined,'none'],
 [266,'ReportRunner','update:as-of','PPL-3037',['v:asOf'],'真实asOf=event只更新父查询草稿；calendar/owner运行与独立run listener另验。',undefined,'none'],
 [266,'ReportRunner','update:filters','PPL-3037',['v:filters'],'真实Object.assign(filters,event)更新父filter对象；不假定替换对象/自动运行，不从event值授scope或field ceiling。',undefined,'none'],
 [266,'ReportRunner','run','PPL-3037',['f:execute']],[297,'ErrorState','retry','PPL-3041',['f:execute']],
]);
group('reporting/pages/NoticesPage.vue',[
 [768,'PageShell','retry','PPL-3166',['f:load']],
 [783,'el-button','click','PPL-3183',['f:openComposer'],'真实openComposer(null)只开新notice draft，不直接创建/提交/发布。',undefined,'none'],
 [785,'el-button','click','PPL-3187',['f:openTemplatesView']],[790,'el-button','click','PPL-3185',['f:openComposer']],
 [795,'SearchPanel','query','PPL-3156',['f:querySearch','f:applySearch']],[795,'SearchPanel','reset','PPL-3160',['f:resetSearch','f:applySearch']],
 [849,'DataTable','update:page','PPL-3162',['f:changePage']],[849,'DataTable','update:page-size','PPL-3164',['f:changePageSize']],[849,'DataTable','retry','PPL-3166',['f:load']],
 [875,'el-button','click','PPL-3189',['f:openDetail']],[909,'el-button','click','PPL-3191',['f:openDetail']],[914,'el-button','click','PPL-3193',['f:editNotice']],
 [920,'el-button','click','PPL-3203',['f:submitApproval']],[926,'el-button','click','PPL-3207',['f:publishApproved']],[938,'el-button','click','PPL-3211',['f:retract']],
 [950,'el-button','click','PPL-3195',['f:openComposer'],'只以明确notice打开下一版composer，不改已发布版本，不默认actor employee。',undefined,'none'],
 [962,'el-button','click','PPL-3197',['f:requestArchive'],'只设置archive确认subject，owner归档在1129 confirmArchive，不借label宣称执行。',undefined,'none'],
 [973,'el-button','click','PPL-3215',['f:restoreArchived']],[984,'el-button','click','PPL-3219',['f:restoreTrash']],
 [995,'el-button','click','PPL-3199',['f:requestTrash'],'只设置trash确认subject，owner回收在1154 confirmTrash，非删除历史。',undefined,'none'],[1008,'el-button','click','PPL-3223',['f:acknowledge']],
 [1022,'FormDrawer','update:model-value','PPL-3201',['f:closeDetail'],'真实inline仅open=false调用closeDetail；true不关闭，不能拿close-request或footer成功替代。',undefined,'none'],
 [1022,'FormDrawer','close-request','PPL-3201',['f:closeDetail']],
 [1034,'NoticeDetailDrawer','tab-change','PPL-3181',['f:changeTab']],
 [1034,'NoticeDetailDrawer','submitted','PPL-3203',['f:submitApproval']],
 [1034,'NoticeDetailDrawer','decided',['PPL-3099','PPL-3103'],['f:decide'],'真实(notice,decision)=>decide(notice,decision)，APPROVE/REJECT各normal；普通/override/SoD仅按实际函数与backend，不借child emit或menu授予。'],
 [1034,'NoticeDetailDrawer','published','PPL-3207',['f:publishApproved']],
 [1034,'NoticeDetailDrawer','archived','PPL-3197',['f:requestArchive'],'真实archived请求只打开archive确认，owner command是1129独立native。',undefined,'none'],
 [1034,'NoticeDetailDrawer','restored','PPL-3215',['f:restoreArchived']],
 [1034,'NoticeDetailDrawer','trashed','PPL-3199',['f:requestTrash'],'真实trashed请求只开trash确认，不执行confirmTrash。',undefined,'none'],
 [1034,'NoticeDetailDrawer','restored-trash','PPL-3219',['f:restoreTrash']],
 [1034,'NoticeDetailDrawer','edit','PPL-3193',['f:editNotice']],[1034,'NoticeDetailDrawer','create-revision','PPL-3195',['f:openComposer']],
 [1034,'NoticeDetailDrawer','retracted','PPL-3211',['f:retract']],[1034,'NoticeDetailDrawer','scheduled','PPL-3115',['f:scheduleApproved']],
 [1034,'NoticeDetailDrawer','schedule-cancelled','PPL-3119',['f:requestCancelSchedule'],'真实请求只打开required reason取消排期确认；1176 owner confirm独立，当前notice明确selected，不取actor subject。',undefined,'none'],
 [1034,'NoticeDetailDrawer','acknowledged','PPL-3223',['f:replaceNotice'],'child已完成ack回传后仅replaceNotice局部record；不重复ack API或更改employee/IAM link。',undefined,'none'],
 [1034,'NoticeDetailDrawer','closed','PPL-3201',['f:closeDetail']],[1064,'el-button','click','PPL-3201',['f:closeDetail']],
 [1070,'NoticeDetailDrawer','tab-change','PPL-3077',['f:changeTab']],[1070,'NoticeDetailDrawer','closed','PPL-3187',['f:closeTemplatesView']],
 [1086,'NoticeComposer','saved','PPL-3298',['f:onComposerSaved']],
 [1086,'NoticeComposer','submitted','PPL-2906',['f:onComposerSubmitted'],'真实完成后的submitted notice同步父selection/read；owner提交已经child执行，不重复POST或把callback当审批通过。',undefined,'none'],
 [1086,'NoticeComposer','published','PPL-2910',['f:onComposerPublished'],'真实完成后关闭composer/refresh父projection，不再次publish或改已发布history。',undefined,'none'],
 [1086,'NoticeComposer','closed','PPL-2920',['f:closeComposer']],
 [1107,'BusinessForm','control','PPL-3227',['v:overrideReason','f:confirmOverride'],'真实reason override model wrapper，无submit event；1114 confirm才执行显式管理员覆核，page/read/employee身份不可授override。'],
 [1113,'el-button','click','PPL-3260',['v:overrideDialogOpen'],'真实computed overrideDialogOpen=false取消，不执行confirmOverride。',undefined,'none'],[1114,'el-button','click','PPL-3244',['f:confirmOverride']],
 [1128,'el-button','click','PPL-3262',['v:archiveDialogNotice'],'真实archiveDialogNotice=null取消，不归档、不删历史。',undefined,'none'],[1129,'el-button','click','PPL-3248',['f:confirmArchive']],
 [1153,'el-button','click','PPL-3264',['v:trashDialogNotice'],'真实trashDialogNotice=null取消，不执行confirmTrash或物理删除。',undefined,'none'],[1154,'el-button','click','PPL-3252',['f:confirmTrash']],
 [1169,'BusinessForm','control','PPL-3233',['v:scheduleCancelReason','f:confirmCancelSchedule'],'真实required reason取消排期wrapper，无submit event；1176 owner action独立重授权，不从wrapper可见推定。'],
 [1175,'el-button','click','PPL-3266',['v:scheduleCancelDialogOpen'],'真实computed scheduleCancelDialogOpen=false仅返回，不取消owner排期。',undefined,'none'],[1176,'el-button','click','PPL-3256',['f:confirmCancelSchedule']],
]);
for(const [k,a]of Object.entries({units:before.units,cases:before.cases}))assert.deepStrictEqual(child[k].slice(0,a.length),a,'Preserve published '+k);
for(const old of before.slots){const now=reviewed.slots.find(s=>key(s)===key(old));assert(now);for(const field of ['bindings_reviewed','unit_local_ids','definition_refs','caller_refs'])assert.deepStrictEqual(now[field].slice(0,old[field].length),old[field],'Preserve old '+field);assert(now.behavior.startsWith(old.behavior));}
reviewed.slot_count=reviewed.slots.length;const all=catalog.slots.filter(s=>scope.has(s.source_path)),expected=s=>{const b=[...s.models.map(m=>'model:'+m.expression),...s.events.map(e=>'event:'+e.event)];return b.length?[...new Set(b)]:['control'];},missing=all.flatMap(s=>{const v=reviewed.slots.find(v=>key(v)===key(s)),got=new Set(v?.bindings_reviewed.map(b=>b.binding)||[]);return expected(s).filter(b=>!got.has(b)).map(binding=>({source_path:s.source_path,line:s.line,column:s.column,tag:s.tag,binding}));});
reviewed.nonmodel_closure_summary={actual_nodes:all.length,reviewed_nodes:reviewed.slots.length,missing_model_bindings:missing.filter(b=>b.binding.startsWith('model:')).length,missing_nonmodel_bindings:missing.filter(b=>!b.binding.startsWith('model:')).length,missing_event_bindings:missing.filter(b=>b.binding.startsWith('event:')).length,missing_control_bindings:missing.filter(b=>b.binding==='control').length,incomplete_nodes:new Set(missing.map(key)).size,dynamic_cases:0};
Object.assign(child.summary.counts,{units:child.units.length,cases:child.cases.length,units_not_tested:child.units.length,cases_not_tested:child.cases.length});reviewed.model_closure_summary.reviewed_nodes=reviewed.slots.length;
fs.writeFileSync(base+'child-people-payroll.json',JSON.stringify(child,null,2)+'\n');fs.writeFileSync(base+'reviewed-slot-mappings-people.json',JSON.stringify(reviewed,null,2)+'\n');console.log(JSON.stringify({counts:child.summary.counts,nonmodel_closure:reviewed.nonmodel_closure_summary,appended_native_units:child.units.length-before.units.length,appended_native_cases:child.cases.length-before.cases.length,published_units_cases_and_bindings_preserved:true}));
