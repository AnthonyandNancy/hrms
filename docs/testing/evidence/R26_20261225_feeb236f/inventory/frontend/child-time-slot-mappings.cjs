'use strict';
const fs=require('node:fs');const path=require('node:path');
const dir='docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend';
const data=JSON.parse(fs.readFileSync(dir+'/child-time.json','utf8'));
const rootSlots=JSON.parse(fs.readFileSync(dir+'/semantic-slots.json','utf8')).slots;
const byId=new Map(data.units.map(u=>[u.local_id,u]));const slots=[];
const base='frontend/src/modules/talent/recruiting/';const api=base+'api.ts';
const ref=(p,a,b)=>({path:p,start_line:a,end_line:b});
const contexts={
  'CandidateApplicationsPanel.vue':{defs:[[19,53]],calls:[[55,116]],api:[[749,795],[1018,1021],[489,502]],parent:['CandidateDetailPage.vue',315,320]},
  'CandidateInterviewsPanel.vue':{defs:[[19,48]],calls:[[50,107]],api:[[638,661],[749,778],[797,811]],parent:['CandidateDetailPage.vue',321,326]},
  'CandidateEvaluationsPanel.vue':{defs:[[17,37]],calls:[[39,92]],api:[[813,861],[638,661]],parent:['CandidateDetailPage.vue',327,331]},
  'CandidateCommunicationsPanel.vue':{defs:[[11,29]],calls:[[31,68]],api:[[863,909]],parent:['CandidateDetailPage.vue',338,342]},
  'CandidateTalentPoolPanel.vue':{defs:[[11,23]],calls:[[25,61]],api:[[911,945]],parent:['CandidateDetailPage.vue',343,347]},
  'CandidateConversionPanel.vue':{defs:[[18,52]],calls:[[54,112]],api:[[683,729]],parent:['CandidateDetailPage.vue',348,352]},
  'CandidateOffersPanel.vue':{defs:[[19,49]],calls:[[51,148]],api:[[947,1004],[683,690],[749,778]],parent:['CandidateDetailPage.vue',332,337]},
  'CandidatePipeline.vue':{defs:[[13,61]],calls:[[104,126]],api:[],parent:['CandidateWorkspacePage.vue',183,248]},
  'CandidateImportDrawer.vue':{defs:[[6,17]],calls:[[19,26]],api:[],parent:['CandidateWorkspacePage.vue',423,427]},
  'RequisitionDetailTabs.vue':{defs:[[24,60]],calls:[[62,116]],api:[[1018,1031]],parent:['RequisitionWorkspacePage.vue',390,394]},
  'RequisitionFormDrawer.vue':{defs:[[29,86]],calls:[[88,233]],api:[[519,555]],parent:['RequisitionWorkspacePage.vue',396,404],additional:[ref(base+'pages/RequisitionWorkspacePage.vue',160,175)]},
  'CandidateWorkspacePage.vue':{defs:[[36,99]],calls:[[101,277]],api:[[489,502],[595,636]],wrapper:'CandidateListPage.vue'},
  'CandidateDetailPage.vue':{defs:[[45,104]],calls:[[106,216]],api:[[595,729],[504,517]],wrapper:'CandidateDetailPage.vue'},
  'RequisitionWorkspacePage.vue':{defs:[[37,89]],calls:[[91,238]],api:[[489,564]],wrapper:'RequisitionListPage.vue'},
};
function unique(refs){return [...new Map(refs.map(r=>[[r.path,r.start_line,r.end_line].join(':'),r])).values()];}
function add(file,line,column,tag,ids,extra='',localOnly=false){
  const p=base+(file.includes('Page.vue')?'pages/':'components/')+file;
  const matches=rootSlots.filter(s=>s.source_path===p&&s.line===line&&s.column===column&&s.tag===tag);
  if(matches.length!==1)throw new Error('Exact slot mismatch '+[p,line,column,tag]);
  const s=matches[0], ctx=contexts[file];const us=ids.map(id=>byId.get('TIME-'+String(id).padStart(4,'0')));
  if(us.some(u=>!u))throw new Error('Missing stable local ID '+JSON.stringify(ids));
  if(us.some(u=>u.source[0].path!==p))throw new Error('Wrong owning unit '+JSON.stringify(ids));
  const defs=unique([ref(p,s.line,s.end_line),...ctx.defs.map(([a,b])=>ref(p,a,b)),...us.flatMap(u=>u.source)]);
  const caller=[ref(p,s.line,s.end_line)];
  if(!localOnly)caller.push(...ctx.calls.map(([a,b])=>ref(p,a,b)),...ctx.api.map(([a,b])=>ref(api,a,b)),...(ctx.additional??[]));
  if(ctx.parent)caller.push(ref(base+'pages/'+ctx.parent[0],ctx.parent[1],ctx.parent[2]));
  if(ctx.wrapper)caller.push(ref('frontend/src/modules/talent/pages/'+ctx.wrapper,1,9));
  const binding=s.models.map(m=>'v-model '+m.expression).concat(s.events.map(e=>'@'+e.event+'='+e.handler)).join('；')||'声明/引用型真实模板节点';
  slots.push({source_path:p,line,column,tag,unit_local_ids:us.map(u=>u.local_id),definition_refs:defs,caller_refs:unique(caller),behavior:binding+'；'+us.map(u=>u.functionality+'：'+u.expected).join('；')+(extra?'；'+extra:'')+'；UI可见/动作/对象范围/字段天花板独立，真实HTTP/DB/浏览器均未执行，动态状态NOT_TESTED。',reviewed_by:'time-read',status:'NOT_TESTED',review_basis:'EXPLICIT_MANUAL_SLOT_TABLE_WITH_COMPLETE_LOCAL_SOURCE_AND_OBSERVED_CALLER',external_dependency_boundary:'共享UI primitive、session/HTTP基础链及编译合同由父任务所属读员核验；本文只声明所列实际已读源码。'});
}
function fields(file,rows){for(const [l,c,t,id,extra=''] of rows)add(file,l,c,t,[id],extra);}
// Each row below was manually compared with the real source node and root path/line/column/tag.
// Dialog nodes, actual submit event hosts and physical footer buttons are never merged into a feature unit.
const dialogs=[
  ['CandidateApplicationsPanel.vue',141,144,145,183,184,408],
  ['CandidateInterviewsPanel.vue',133,137,138,185,187,413],
  ['CandidateEvaluationsPanel.vue',115,119,120,164,166,418],
  ['CandidateCommunicationsPanel.vue',90,94,95,133,135,423],
  ['CandidateTalentPoolPanel.vue',84,87,88,110,111,428],
  ['CandidateConversionPanel.vue',141,144,145,182,183,433],
  ['CandidateOffersPanel.vue',181,184,185,217,218,438],
];
for(const [f,op,mod,form,can,sub,id] of dialogs){
  const openColumn=['CandidateApplicationsPanel.vue','CandidateTalentPoolPanel.vue','CandidateConversionPanel.vue','CandidateOffersPanel.vue'].includes(f)?7:9;
  add(f,op,openColumn,'el-button',[id],'本click仅本地open赋true，不立即业务写；独立权限门禁在模板/父props。',true);
  add(f,mod,5,'FormDialog',[id+1],'本地ref v-model，关闭无业务命令；重开草稿遵循具体初始化而非持久化假设。',true);
  add(f,form,7,'BusinessForm',[id+2],'实际表单submit进入同一完整handler；字段各有独立unit，原生/键盘双触发需真实验证。');
  add(f,can,9,'el-button',[id+3],'只关闭，不POST/PATCH；loading disabled是UI不是服务器授权。',true);
  const submitColumn=['CandidateInterviewsPanel.vue','CandidateEvaluationsPanel.vue','CandidateCommunicationsPanel.vue'].includes(f)?11:9;
  add(f,sub,submitColumn,'el-button',[id+4],'实际click submit，成功/失败/权限/重复触发独立测试；record subject取显式candidate。');
}
fields('CandidateApplicationsPanel.vue',[[156,11,'el-select',262],[168,11,'el-select',263],[178,11,'el-input',264]]);
fields('CandidateInterviewsPanel.vue',[[150,11,'el-select',276],[161,11,'el-date-picker',277],[170,11,'el-input',278],[173,11,'el-input',279],[176,11,'el-select',280]]);
fields('CandidateEvaluationsPanel.vue',[[131,11,'el-select',288],[142,11,'el-input',289],[145,11,'el-select',290],[153,11,'el-input',291],[156,11,'el-input',292],[159,11,'el-input',293]]);
fields('CandidateCommunicationsPanel.vue',[[106,11,'el-select',303],[116,11,'el-select',304],[122,11,'el-input',305],[125,11,'el-input',306],[128,11,'el-input',307]]);
fields('CandidateTalentPoolPanel.vue',[[99,11,'el-input',316],[102,11,'el-input',317],[105,11,'BusinessDatePicker',318]]);
fields('CandidateConversionPanel.vue',[[154,11,'DepartmentPicker',327],[163,11,'el-input',328],[167,13,'el-date-picker',329]]);
fields('CandidateOffersPanel.vue',[[195,11,'el-select',339],[207,11,'el-input',340],[210,11,'el-input',341],[213,11,'BusinessDatePicker',342],[238,13,'DepartmentPicker',345],[246,13,'el-input',346],[249,13,'BusinessDatePicker',347]]);
add('CandidateOffersPanel.vue',169,9,'el-button',[447],'openAccept选当前Offer清acceptForm，canAccept且APPROVED才可见，尚不发送接受。',true);
add('CandidateOffersPanel.vue',222,5,'FormDialog',[448,449,577],'两个独立事件：update:model-value→closeAccept有saving guard；confirm→submitAccept真实接受；model-value accepting!==null。');
add('CandidateOffersPanel.vue',236,9,'BusinessForm',[571],'三字段模型协调；没有@submit监听，不能把键盘Enter推定为submitAccept。');
add('CandidateOffersPanel.vue',254,9,'el-button',[450],'cancel→dialog closeAccept；正常取消零业务写。',true);
add('CandidateOffersPanel.vue',255,9,'el-button',[451],'submitAccept取当前selected Offer ID和3accept字段，创建唯一onboarding而非IAM账号。');
add('CandidatePipeline.vue',88,13,'router-link',[361],'当前candidate.id详情链接，链接目的page/对象read独立。',true);
add('CandidatePipeline.vue',105,13,'BusinessForm',[572],'model targets以candidate.id分隔，没有form submit或HTTP。',true);
add('CandidatePipeline.vue',107,17,'el-select',[360,446],'model-value targetFor(candidate)，update setTarget写targets[id]；选择不改变业务stage或发HTTP，parent move另二次确认。',true);
add('CandidatePipeline.vue',117,13,'el-button',[362],'emit move(candidate,targetFor)，canMove/nonHIRED/movingId UI门禁；父askMove→confirmMove才PATCH。');
add('CandidateImportDrawer.vue',30,3,'FormDrawer',[226,444],'canImport false forbidden分支，update:model-value只转父model。',true);
add('CandidateImportDrawer.vue',40,9,'el-button',[443],'close→emit update:modelValue false，零导入写。',true);
add('CandidateImportDrawer.vue',44,3,'ImportWizard',[227,445,578],'两个事件逐条：update:model-value转发；completed→emit imported(job)后close。default-type candidates；不是同模块legacy direct rows imports。');
add('RequisitionDetailTabs.vue',120,3,'FormDrawer',[453],'model-value props；update:model-value emit到父detailOpen，零业务写。',true);
add('RequisitionDetailTabs.vue',139,7,'el-tabs',[452],'activeTab当前key，6tab手动切换，open时合法route.query初始化。',true);
add('RequisitionDetailTabs.vue',140,9,'el-tab-pane',[576,370,371,372,373,374,375],'动态6tab key/name/label协调，各内容独立unit；预算/看板/统计实际全公司API无selected req props。',true);
add('RequisitionDetailTabs.vue',179,11,'BusinessForm',[454],'publishOpening事件方法null/canManage guard；未APPROVED键盘submit仍须真实HTTP拒绝。');
add('RequisitionDetailTabs.vue',189,15,'el-select',[378],'openingChannel四固定options，提交取当前req.id，不写其他需求。');
add('RequisitionDetailTabs.vue',193,13,'el-button',[455],'click.prevent publishOpening，saving/nonAPPROVED disabled；多触发与API状态独立。');
add('RequisitionDetailTabs.vue',222,7,'el-button',[391],'cancel仅关闭详情，零POST/PATCH。',true);
add('RequisitionFormDrawer.vue',237,3,'FormDrawer',[456,457],'v-model open computed透传父model；独立confirm→submit校验→save emit，不直接HTTP。');
add('RequisitionFormDrawer.vue',248,7,'el-button',[459],'cancel只close，loading禁用。',true);
add('RequisitionFormDrawer.vue',249,7,'el-button',[460],'slot confirm→FormDrawer confirm→submit→父save，本组件不直接HTTP。');
add('RequisitionFormDrawer.vue',258,5,'BusinessForm',[458],'draft model/fieldErrors与submit→同校验/save emit；父根据create/edit调用API。');
fields('RequisitionFormDrawer.vue',[[265,9,'DepartmentPicker',392],[274,9,'PositionPicker',393,'positionId只UI目录/clear，payload未存，不能宣称绑定'],[286,9,'el-input',394],[296,9,'EmployeePicker',395,'owner是显式employment，非actor自动链接'],[306,9,'el-input',396],[317,9,'el-input',397],[322,9,'el-input',398],[333,9,'el-input',399],[337,9,'BusinessDatePicker',400]]);

add('CandidateDetailPage.vue',222,7,'el-button',[504,501],'load当前路由candidate id，allSettled主/次请求、sequence、read gate。');
add('CandidateDetailPage.vue',232,5,'ErrorState',[505,501],'retry load；errorCopy和requestId真实。');
add('CandidateDetailPage.vue',253,7,'el-tabs',[503,502],'activeTab v-model，query白名单和能力；手动切不改URL，挂对应子panel。',true);
add('CandidateDetailPage.vue',254,9,'el-tab-pane',[575,526,527,528,529,530,531,532,533],'声明基本3+按5cap可见tab，name/key精确；子panel接candidate.id。',true);
add('CandidateDetailPage.vue',315,7,'CandidateApplicationsPanel',[527,534],'changed→load；canManageCandidate props；成功申请才emit。');
add('CandidateDetailPage.vue',321,7,'CandidateInterviewsPanel',[528,535],'changed→load；props candidate.manage OR interview.manage，而子ActionGate和HTTP interview.manage独立。');
add('CandidateWorkspacePage.vue',288,11,'el-button',[470,472],'setViewMode pipeline并router.replace保留其他query，不业务写。',true);
add('CandidateWorkspacePage.vue',296,11,'el-button',[471,472],'setViewMode list并router.replace，不新增候选或变范围。',true);
add('CandidateWorkspacePage.vue',306,11,'el-button',[473],'Ui create gate+canImport→openImport再次guard→drawer，平台导入不直接rows。',true);
add('CandidateWorkspacePage.vue',315,9,'el-button',[474,463],'load沿applied筛选/即时人才库与当前page，directory部分失败不吞candidate。');
add('CandidateWorkspacePage.vue',325,7,'ErrorState',[475,463],'retry→load，真正error/requestId，不demo恢复。');
add('CandidateWorkspacePage.vue',338,9,'SearchPanel',[467,468,469],'两个独立事件query→applyFilters(page1/trim/applied/GET)，reset→清3项/应用值/page1/GET；model-value snapshot，whitelist3项。');
fields('CandidateWorkspacePage.vue',[[349,13,'el-select',464],[364,13,'el-input',465],[371,13,'el-checkbox',466]]);
add('CandidateWorkspacePage.vue',382,11,'CandidatePipeline',[486,487],'canMove=uiCan update AND manage；move→askMove选candidate/status清reason/error，仅开二次dialog不PATCH。');
add('CandidateWorkspacePage.vue',388,11,'el-pagination',[477,476],'current-change→changePage，仅改合法不同page→服务器GET，total/pageSize实际响应/refs。');
add('CandidateWorkspacePage.vue',400,11,'DataTable',[478,479,476],'两个独立事件update:page→changePage；update:page-size→changePageSize+page1；同真实分页API。');
add('CandidateWorkspacePage.vue',413,15,'router-link',[485],'当前row.id详情链接，destination scope/read独立。',true);
add('CandidateWorkspacePage.vue',423,7,'CandidateImportDrawer',[496,497],'v-model importOpen，imported→onImported真实load；取消/失败不假定imported。');
add('CandidateWorkspacePage.vue',429,7,'FormDialog',[489,490,491],'两个独立事件update→closeMoveDialog moving guard/清状态；confirm→confirmMove，显式target.id，服务器管理scope/stage。');
add('CandidateWorkspacePage.vue',445,9,'BusinessForm',[573],'只有moveReason新model对象，没有@submit监听，按钮/confirm才执行。');
fields('CandidateWorkspacePage.vue',[[447,13,'el-input',488]]);
add('CandidateWorkspacePage.vue',451,11,'el-button',[492],'cancel→closeMoveDialog，moving禁用，零PATCH。',true);
add('CandidateWorkspacePage.vue',452,11,'el-button',[493,494],'confirmMove PATCH后仅local map，不真正重读且省略applicationId；多申请/响应丢失必须HTTP核验。');

add('RequisitionWorkspacePage.vue',247,7,'el-button',[543,537],'load真实status/search、默认首50；orgUnitsLoaded一次目录，retry风险未确认。');
add('RequisitionWorkspacePage.vue',248,7,'el-button',[544],'openCreate设置mode/editing/error/open，manage guard，不立即POST。',true);
add('RequisitionWorkspacePage.vue',265,5,'ErrorState',[545,537],'retry→load，requestId真正错误，目录失败缓存不重试。');
add('RequisitionWorkspacePage.vue',278,7,'SearchPanel',[540,541,542],'v-model searchModel；query→applyFilters两个string→GET，reset清model/应用过滤→GET，whitelist两字段。');
fields('RequisitionWorkspacePage.vue',[[289,11,'el-select',538],[299,11,'el-input',539]]);
add('RequisitionWorkspacePage.vue',307,7,'EmptyState',[546],'action→openCreate再次manage guard，空态无demo。',true);
add('RequisitionWorkspacePage.vue',349,13,'el-button',[555],'openDetail当前row→target/open，未另GET详情；读scope独立。',true);
add('RequisitionWorkspacePage.vue',358,13,'el-button',[556],'openEdit manage/nonCLOSED guard，选current row/edit模式/clear error；不立即PATCH。',true);
add('RequisitionWorkspacePage.vue',369,13,'el-button',[557],'askClose manage/nonCLOSED guard→当前target/原因错误清，二次确认；非直接关闭。',true);
add('RequisitionWorkspacePage.vue',390,5,'RequisitionDetailTabs',[558],'detailOpen v-model，current target/canManage props；子model回父，仅展示/关闭。',true);
add('RequisitionWorkspacePage.vue',396,5,'RequisitionFormDrawer',[559,560,561],'drawerOpen模型独立，save事件→父save mode选POST/PATCH/upsert真实response/close；失败ApiError回子。');
add('RequisitionWorkspacePage.vue',407,5,'FormDialog',[563,564,565],'两个独立事件update inline target=null（无closing method guard）；confirm→confirmClose当前ID/原因，HTTP状态授权独立。');
add('RequisitionWorkspacePage.vue',423,7,'BusinessForm',[574],'closeReason model新对象，无@submit监听，确认走dialog/按钮。');
fields('RequisitionWorkspacePage.vue',[[425,11,'el-input',562]]);
add('RequisitionWorkspacePage.vue',429,9,'el-button',[566],'cancel仅target=null；closing disabled，零命令。',true);
add('RequisitionWorkspacePage.vue',430,9,'el-button',[567,568],'confirmClose当前target POST→response replaceRow→clear，失败error；保留历史/停止新增依服务端，不以UI断言成功。');

const recruitingSummary=require('./child-time-recruiting-slot-bindings.cjs')({rootSlots,byId,slots});
const performanceSummary=require('./child-time-performance-slot-mappings.cjs')({rootSlots,byId,slots,ref,unique});
const attendanceSummary=require('./child-time-attendance-slot-mappings.cjs')({rootSlots,byId,slots,ref,unique});
const leaveSummary=require('./child-time-leave-slot-mappings.cjs')({rootSlots,byId,slots,ref,unique});
const overtimeSummary=require('./child-time-overtime-slot-mappings.cjs')({rootSlots,byId,slots,ref,unique});
const trainingSummary=require('./child-time-training-slot-mappings.cjs')({rootSlots,byId,slots,ref,unique});
const travelSummary=require('./child-time-travel-slot-mappings.cjs')({rootSlots,byId,slots,ref,unique});
const smallTalentSummary=require('./child-time-small-talent-slot-mappings.cjs')({rootSlots});
const ownedPaths=new Set(data.files.map(f=>f.path));const expected=rootSlots.filter(s=>ownedPaths.has(s.source_path));
const keys=slots.map(s=>[s.source_path,s.line,s.column,s.tag].join(':'));
if(new Set(keys).size!==slots.length)throw new Error('Duplicate manual mapping');
const mapped=new Set(keys);const missing=expected.filter(s=>!mapped.has([s.source_path,s.line,s.column,s.tag].join(':')));
if(missing.length)throw new Error('Unmapped time/talent source scope slots '+JSON.stringify(missing.map(s=>[s.source_path,s.line,s.column,s.tag])));
for(const m of slots)for(const r of [...m.definition_refs,...m.caller_refs]){const text=fs.readFileSync(r.path,'utf8');const n=text.replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n').length;if(r.start_line<1||r.end_line<r.start_line||r.end_line>n)throw new Error('Invalid ref '+JSON.stringify(r));}
for(const m of slots){m.caller_chain_status='HUMAN';if(!m.external_dependency_boundary)m.external_dependency_boundary='仅本模块人工local source/caller refs；shared UI/session/HTTP/company-clock/generated/compiled及未挂载legacy host均父任务HUMAN，不宣称整链FULL。';}
const reviewed=slots.flatMap(s=>s.bindings_reviewed),actualModels=expected.reduce((n,s)=>n+s.models.length,0),actualEvents=expected.reduce((n,s)=>n+s.events.length,0),actualControls=expected.filter(s=>!s.models.length&&!s.events.length).length;
if(reviewed.filter(b=>b.binding.startsWith('model:')).length!==actualModels||reviewed.filter(b=>b.binding.startsWith('event:')).length!==actualEvents||reviewed.filter(b=>b.binding==='control').length!==actualControls)throw Error('Authoritative actual directive counters differ');
if(new Set(reviewed.map(b=>b.unit_local_id)).size!==reviewed.length)throw Error('A primitive owner is shared across actual directives');
const actualByModule={};for(const s of slots){const name=byId.get(s.bindings_reviewed[0].unit_local_id).module;if(!actualByModule[name])actualByModule[name]={nodes:0,actual_model_event_bindings:0,pure_controls:0,distinct_owners:0};const z=actualByModule[name];z.nodes++;for(const b of s.bindings_reviewed){z.distinct_owners++;if(b.binding==='control')z.pure_controls++;else z.actual_model_event_bindings++;}}
const result={schema_version:2,scope:'EXPLICIT_MANUAL_90_TIME_TALENT_SOURCES_REAL_SLOTS_ONLY',status:'NOT_TESTED',warning:'只由各模块人工literal tuple/独立binding owner表产生；未根据file FULL或AST候选自动升级。所有真实HTTP/DB/browser未执行；外部共享基础链仍父任务HUMAN。',slots,summary:{scope_files:data.files.length,expected_actual_nodes:expected.length,mapped:slots.length,unmapped_in_scope:missing.length,actual_models:actualModels,actual_events:actualEvents,actual_model_event_bindings:actualModels+actualEvents,pure_controls:actualControls,distinct_primitive_owners:reviewed.length,by_module_actual:actualByModule,unmapped_in_recruiting:missing.filter(s=>s.source_path.startsWith(base)).length,recruiting:recruitingSummary,performance:performanceSummary,attendance:attendanceSummary,leave:leaveSummary,overtime:overtimeSummary,training:trainingSummary,travel:travelSummary,small_talent:smallTalentSummary,directive_binding_nodes:slots.filter(s=>s.bindings_reviewed?.length).length,by_file:Object.fromEntries([...new Set(slots.map(s=>s.source_path))].map(p=>[p,slots.filter(s=>s.source_path===p).length]))}};
fs.writeFileSync(dir+'/reviewed-slot-mappings-time.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result.summary,null,2));
