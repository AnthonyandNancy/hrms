'use strict';
// Explicit manual tuples and literal directive-to-unit bindings; never inferred from AST ranges or file FULL.
module.exports=function({rootSlots,byId,slots,ref,unique}) {
  const base='frontend/src/modules/talent/performance/',api=base+'api.ts';
  const ctx={
    'PerformanceBonusMappingDialog.vue':{defs:[[20,54]],calls:[[56,146]],api:[[345,395]],parents:[['pages/PerformanceWorkspacePage.vue',232,238],['pages/PerformanceWorkspacePage.vue',401,401]]},
    'PerformanceGoalTable.vue':{defs:[[11,46]],calls:[[48,76]],api:[[504,549]],parents:[['components/PerformanceScoreDrawer.vue',273,278],['pages/PerformanceCycleDetailPage.vue',352,383]]},
    'PerformanceScoreDrawer.vue':{defs:[[18,132]],calls:[[134,165]],api:[[410,471],[504,561]],parents:[['pages/PerformanceCycleDetailPage.vue',352,406],['pages/PerformanceCycleDetailPage.vue',1015,1025]]},
    'PerformanceWorkspacePage.vue':{defs:[[27,81]],calls:[[97,218]],api:[[247,283]],parents:[]},
    'PerformanceCycleDetailPage.vue':{defs:[[116,256]],calls:[[274,601]],api:[[247,302],[410,471],[593,628],[847,983]],parents:[['pages/PerformanceWorkspacePage.vue',356,362]]},
  };
  const id=n=>'TIME-'+String(n).padStart(4,'0');
  function add(file,line,column,tag,ids,bindings,localOnly=false){
    const p=base+(file.includes('Page.vue')?'pages/':'components/')+file,c=ctx[file];
    const matches=rootSlots.filter(s=>s.source_path===p&&s.line===line&&s.column===column&&s.tag===tag);
    if(matches.length!==1)throw Error('Exact performance tuple mismatch '+[p,line,column,tag]);
    const s=matches[0],us=ids.map(n=>byId.get(id(n)));
    if(us.some(u=>!u||u.source[0].path!==p))throw Error('Wrong owning performance unit '+ids);
    const reviewed=bindings.map(([binding,n])=>({binding,unit_local_id:id(n)}));
    const actual=s.models.map(m=>'model:'+m.expression).concat(s.events.map(e=>'event:'+e.event));if(!actual.length)actual.push('control');
    if(reviewed.length!==actual.length||actual.some(x=>reviewed.filter(b=>b.binding===x).length!==1)||reviewed.some(b=>!us.some(u=>u.local_id===b.unit_local_id)))throw Error('Performance directive binding mismatch '+[p,line]);
    if(new Set(reviewed.map(b=>b.unit_local_id)).size!==reviewed.length)throw Error('Distinct directives share performance ID '+[p,line]);
    const callers=[ref(p,s.line,s.end_line),...c.parents.map(([f,a,b])=>ref(base+f,a,b))];
    if(!localOnly)callers.push(...c.calls.map(([a,b])=>ref(p,a,b)),...c.api.map(([a,b])=>ref(api,a,b)));
    slots.push({source_path:p,line,column,tag,unit_local_ids:us.map(u=>u.local_id),bindings_reviewed:reviewed,definition_refs:unique([ref(p,s.line,s.end_line),...c.defs.map(([a,b])=>ref(p,a,b)),...us.flatMap(u=>u.source)]),caller_refs:unique(callers),behavior:bindings.map(([b,n])=>b+'→'+id(n)).join('；')+'；'+us.map(u=>u.functionality+'：'+u.expected).join('；')+'；每model/event为独立人工unit；定义→校验/handler→实际API/父caller已全文核对；共享picker/UI/session/HTTP编译链待父任务，不以visible替代授权，不含真实HTTP/DB/browser验收。',reviewed_by:'time-read',status:'NOT_TESTED',review_basis:'EXPLICIT_MANUAL_TUPLE_AND_LITERAL_DIRECTIVE_UNIT_TABLE',external_dependency_boundary:'仅所列performance及已读recruiting/time源码；共享EmployeePicker/BusinessDatePicker/UI及compiled page/action/session/HTTP基础链由父任务核验，不能自动升为HUMAN_FULL。'});
  }
  let f='PerformanceBonusMappingDialog.vue';
  add(f,150,3,'FormDialog',[631],[['event:update:model-value',631]],true);
  add(f,161,5,'BusinessForm',[632,629],[['event:submit',632]]);
  for(const [l,n,e] of [[163,624,'form.snapshotId'],[166,625,'form.payrollItemCode'],[169,626,'form.period'],[172,627,'form.amountYuan'],[175,628,'form.mappingVersion']])add(f,l,9,'el-input',[n],[['model:'+e,n]]);
  add(f,178,9,'el-button',[633,629],[['event:click',633]]);
  add(f,198,9,'el-button',[634,630],[['event:click',634]]);
  add(f,212,7,'el-button',[635],[['event:click',635]],true);
  f='PerformanceGoalTable.vue';
  for(const [l,c,n,ev] of [[116,9,646,647],[129,9,648,649],[146,9,650,651],[162,11,652,653],[183,11,654,655]])add(f,l,c,'el-input',[n,ev],[['event:update:model-value',ev]]);
  add(f,200,9,'el-button',[658,657],[['event:click',658]],true);
  add(f,211,5,'el-button',[659,656],[['event:click',659]],true);
  f='PerformanceScoreDrawer.vue';
  add(f,169,3,'FormDrawer',[679],[['event:update:model-value',679]],true);
  add(f,216,9,'BusinessForm',[680,682],[['event:submit',680]]);
  for(const [l,c,n,e] of [[221,17,670,'selfRating'],[235,17,671,'managerRating'],[251,15,672,'selfAssessment'],[261,15,673,'managerAssessment']])add(f,l,c,'el-input',[n],[['model:'+e,n]]);
  add(f,273,13,'PerformanceGoalTable',[681],[['event:update:goals',681]]);
  add(f,296,9,'el-button',[686],[['event:click',686]],true);
  add(f,302,11,'el-button',[687,682],[['event:click',687]]);
  add(f,316,11,'el-button',[688,684],[['event:click',688]]);
  add(f,330,3,'FormDialog',[689],[['model:confirmSaveOpen',689]],true);
  add(f,341,7,'el-button',[690],[['event:click',690]],true);
  add(f,343,9,'el-button',[691,683],[['event:click',691]]);
  add(f,350,3,'FormDialog',[692],[['model:confirmSubmitOpen',692]],true);
  add(f,361,7,'el-button',[693],[['event:click',693]],true);
  add(f,363,9,'el-button',[694,685],[['event:click',694]]);
  f='PerformanceWorkspacePage.vue';
  add(f,232,11,'el-button',[705],[['event:click',705]],true);
  add(f,239,11,'el-button',[706],[['event:click',706]],true);
  add(f,247,11,'el-button',[707,699],[['event:click',707]]);
  add(f,259,9,'SearchPanel',[702,703,704],[['model:searchModel',702],['event:query',703],['event:reset',704]]);
  add(f,270,13,'el-input',[700],[['model:searchModel.name as string',700]]);
  add(f,279,13,'el-select',[701],[['model:searchModel.status as string',701]]);
  add(f,290,9,'ErrorState',[708,699],[['event:retry',708]]);
  add(f,305,11,'EmptyState',[709],[['event:action',709]]);
  add(f,325,15,'DataTable',[710,711],[['event:update:page',710],['event:update:page-size',711]]);
  add(f,356,19,'router-link',[714],[['control',714]],true);
  add(f,369,17,'el-button',[712],[['event:click',712]]);
  add(f,370,17,'el-button',[713],[['event:click',713]]);
  add(f,377,7,'FormDialog',[721],[['model:createOpen',721]],true);
  add(f,384,9,'BusinessForm',[722,726],[['event:submit',722]]);
  for(const [l,t,n,e] of [[386,'el-input',723,'cycleForm.name'],[389,'BusinessDatePicker',724,'cycleForm.periodFrom'],[392,'BusinessDatePicker',725,'cycleForm.periodTo']])add(f,l,13,t,[n],[['model:'+e,n]]);
  add(f,397,11,'el-button',[727],[['event:click',727]],true);
  add(f,398,11,'el-button',[728,726],[['event:click',728]]);
  add(f,401,7,'PerformanceBonusMappingDialog',[729],[['model:bonusDialogOpen',729]],true);
  f='PerformanceCycleDetailPage.vue';
  add(f,608,9,'el-button',[737,736],[['event:click',737]],true);
  add(f,620,9,'el-button',[756,755],[['event:click',756]]);
  add(f,639,5,'ErrorState',[739,733],[['event:retry',739]]);
  add(f,656,9,'el-button',[738,735],[['event:click',738]]);
  add(f,673,9,'el-button',[740,734],[['event:click',740]]);
  add(f,725,13,'el-button',[761,759],[['event:click',761]],true);
  add(f,827,15,'el-button',[779,777],[['event:click',779]],true);
  add(f,888,19,'el-button',[762,751],[['event:click',762]],true);
  add(f,903,21,'el-button',[763,757],[['event:click',763]],true);
  add(f,912,19,'el-button',[764,759],[['event:click',764]],true);
  add(f,928,7,'FormDialog',[765],[['model:calibrationOpen',765]],true);
  add(f,936,11,'el-input',[766],[['model:calibrationRating',766]]);
  add(f,939,11,'el-input',[767],[['model:calibrationReason',767]]);
  add(f,943,11,'el-button',[768],[['event:click',768]],true);
  add(f,945,13,'el-button',[769,758],[['event:click',769]]);
  add(f,952,7,'FormDialog',[770],[['model:appealOpen',770]],true);
  add(f,960,11,'el-input',[771],[['model:appealReason',771]]);
  add(f,964,11,'el-button',[772],[['event:click',772]],true);
  add(f,965,11,'el-button',[773,760],[['event:click',773]]);
  add(f,971,7,'FormDialog',[774],[['model:publishConfirmOpen',774]],true);
  add(f,980,11,'el-button',[775],[['event:click',775]],true);
  add(f,981,11,'el-button',[776,755],[['event:click',776]]);
  add(f,987,7,'FormDialog',[780],[['model:participantOpen',780]],true);
  add(f,988,9,'BusinessForm',[781],[['control',781]],true);
  add(f,990,13,'EmployeePicker',[782],[['model:participantForm.employmentId',782]]);
  add(f,998,13,'EmployeePicker',[783],[['model:participantForm.managerEmploymentId',783]]);
  add(f,1008,11,'el-button',[784],[['event:click',784]],true);
  add(f,1010,13,'el-button',[785,778],[['event:click',785]]);
  add(f,1015,7,'PerformanceScoreDrawer',[786,787,788],[['model:drawerOpen',786],['event:save',787],['event:submit',788]]);
  const subset=slots.filter(s=>s.source_path.startsWith(base)),keys=new Set(subset.map(s=>[s.source_path,s.line,s.column,s.tag].join(':')));
  const missing=rootSlots.filter(s=>s.source_path.startsWith(base)&&!keys.has([s.source_path,s.line,s.column,s.tag].join(':')));
  if(missing.length)throw Error('Unmapped performance real slots '+JSON.stringify(missing.map(s=>[s.source_path,s.line,s.tag])));
  return {mapped:subset.length,unmapped:missing.length,bindings_reviewed:subset.flatMap(s=>s.bindings_reviewed).filter(b=>b.binding!=='control').length,controls:subset.flatMap(s=>s.bindings_reviewed).filter(b=>b.binding==='control').length};
};
