'use strict';
// Literal actual-node tuples and separately authored model/event IDs; no AST range or FULL-file upgrades.
module.exports=function({rootSlots,byId,slots,ref,unique}) {
  const base='frontend/src/modules/time/attendance/',api=base+'api.ts',page=base+'pages/AttendanceWorkspacePage.vue';
  const ctx={
    'AttendanceCalendar.vue':{defs:[[10,150]],calls:[[152,160]],api:[[175,193],[857,878]],parents:[ref(page,267,338),ref(page,557,569),ref(page,841,847)]},
    'AttendanceClosingPanel.vue':{defs:[[21,95]],calls:[[97,250]],api:[[681,800]],parents:[ref(page,461,474),ref(page,936,943)]},
    'AttendanceCorrectionDrawer.vue':{defs:[[14,101]],calls:[[103,128]],api:[[857,878]],parents:[ref(page,557,569),ref(page,953,959)]},
    'AttendanceCorrectionPanel.vue':{defs:[[8,67]],calls:[[110,117]],api:[[857,878]],parents:[ref(page,195,216),ref(page,557,569),ref(page,892,900),ref(base+'components/AttendanceCorrectionDrawer.vue',103,128)]},
    'AttendanceDateTimePicker.vue':{defs:[[13,50]],calls:[[52,63]],api:[[623,647],[857,878]],parents:[ref(page,787,795),ref(base+'components/AttendanceCorrectionDrawer.vue',103,128),ref(base+'components/AttendanceCorrectionDrawer.vue',151,165),ref(base+'components/AttendanceRulePanel.vue',64,105),ref(base+'components/AttendanceSchedulePanel.vue',62,104),ref(base+'components/AttendanceShiftAdmin.vue',103,146)]},
    'AttendanceExceptionList.vue':{defs:[[9,46]],calls:[[48,79]],api:[[880,903]],parents:[ref(page,571,590),ref(page,857,863)]},
    'AttendanceRecordTable.vue':{defs:[[8,100]],calls:[[114,167]],api:[[470,550]],parents:[ref(page,592,644),ref(page,867,883)]},
    'AttendanceRulePanel.vue':{defs:[[16,62]],calls:[[64,105]],api:[[623,647]],parents:[ref(page,406,418),ref(page,617,620),ref(page,903,905)]},
    'AttendanceSchedulePanel.vue':{defs:[[20,60]],calls:[[62,104]],api:[[649,679]],parents:[ref(page,434,459),ref(page,635,644),ref(page,920,931)]},
    'AttendanceShiftAdmin.vue':{defs:[[21,117]],calls:[[119,183]],api:[[563,621]],parents:[ref(page,420,432),ref(page,617,620),ref(page,910,916)]},
    'AttendanceWorkspacePage.vue':{defs:[[57,261]],calls:[[267,722]],api:[[175,193],[470,903]],parents:[]},
  };
  const id=n=>'TIME-'+String(n).padStart(4,'0');const own=[];
  function add(file,line,column,tag,ids,bs,localOnly=false) {
    const p=base+(file.includes('Page.vue')?'pages/':'components/')+file,c=ctx[file];
    const matches=rootSlots.filter(s=>s.source_path===p&&s.line===line&&s.column===column&&s.tag===tag);
    if(matches.length!==1)throw Error('Attendance exact tuple mismatch '+[p,line,column,tag]);
    const s=matches[0],us=ids.map(n=>byId.get(id(n)));
    if(us.some(u=>!u||u.source[0].path!==p))throw Error('Attendance owning unit mismatch '+ids);
    const reviewed=bs.map(([binding,n])=>({binding,unit_local_id:id(n)}));
    const actual=s.models.map(m=>'model:'+m.expression).concat(s.events.map(e=>'event:'+e.event));if(!actual.length)actual.push('control');
    if(reviewed.length!==actual.length||actual.some(b=>reviewed.filter(x=>x.binding===b).length!==1)||reviewed.some(b=>!us.some(u=>u.local_id===b.unit_local_id)))throw Error('Attendance binding mismatch '+[p,line]);
    if(new Set(reviewed.map(b=>b.unit_local_id)).size!==reviewed.length)throw Error('Attendance multi directives share ID '+[p,line]);
    const caller=[ref(p,s.line,s.end_line),...c.parents];if(!localOnly)caller.push(...c.calls.map(([a,b])=>ref(p,a,b)),...c.api.map(([a,b])=>ref(api,a,b)));
    const m={source_path:p,line,column,tag,unit_local_ids:us.map(u=>u.local_id),bindings_reviewed:reviewed,definition_refs:unique([ref(p,s.line,s.end_line),...c.defs.map(([a,b])=>ref(p,a,b)),...us.flatMap(u=>u.source)]),caller_refs:unique(caller),behavior:reviewed.map(b=>b.binding+'→'+b.unit_local_id).join('；')+'；'+us.map(u=>u.functionality+'：'+u.expected).join('；')+'；每个实际model/event独立人工unit；本地query/model/emit不自动执行HTTP，后续API仅由所列明确handler触发；actor/subject/owning-record分离、Case/Effect/asyncjob不混；真实HTTP/DB/browser未运行。',reviewed_by:'time-read',status:'NOT_TESTED',review_basis:'EXPLICIT_MANUAL_TUPLE_AND_LITERAL_DIRECTIVE_UNIT_TABLE',external_dependency_boundary:'仅实际已全文核读的考勤源码；共享ActionGate/BusinessForm/Drawer/Dialog/DataTable/pickers、session/HTTP与compiled page/action/scope/field链由父任务处理，不自动升级HUMAN_FULL。'};
    slots.push(m);own.push(m);
  }
  let f='AttendanceCalendar.vue';
  add(f,184,7,'el-button',[980,978],[['event:click',980]],true);
  add(f,219,9,'el-button',[981,979],[['event:click',981]],true);
  add(f,250,7,'el-button',[982],[['event:click',982]]);
  f='AttendanceClosingPanel.vue';
  add(f,271,7,'el-button',[1133,1127],[['event:click',1133]]);
  add(f,280,9,'el-button',[1134,1129],[['event:click',1134]]);
  add(f,297,7,'BusinessForm',[1132,1121],[['event:submit',1132]]);
  add(f,305,11,'AttendanceDateTimePicker',[1117],[['model:closeForm.month',1117]]);
  add(f,308,11,'el-button',[1135,1121],[['control',1135]]);
  add(f,309,11,'el-button',[1136,1123],[['event:click',1136]]);
  add(f,338,13,'el-input',[1118],[['model:reopenReason',1118]]);
  add(f,345,13,'el-button',[1137,1122],[['event:click',1137]]);
  f='AttendanceCorrectionDrawer.vue';
  add(f,132,3,'FormDrawer',[938,928],[['model:open',938]],true);
  add(f,139,5,'BusinessForm',[939,937],[['event:submit',939]]);
  for(const [l,c,t,n,e] of [[151,9,'AttendanceDateTimePicker',930,'form.date'],[155,9,'el-select',931,'form.correctionType'],[161,9,'AttendanceDateTimePicker',932,'form.firstIn'],[165,9,'AttendanceDateTimePicker',933,'form.lastOut'],[169,9,'el-input',934,'form.reason']])add(f,l,c,t,[n],[['model:'+e,n]]);
  add(f,196,7,'el-button',[940],[['event:click',940]],true);
  add(f,197,7,'el-button',[941,937],[['event:click',941]]);
  f='AttendanceCorrectionPanel.vue';add(f,110,9,'el-button',[953],[['event:click',953]]);
  f='AttendanceDateTimePicker.vue';
  add(f,68,5,'el-time-picker',[1152,157],[['event:update:model-value',1152]],true);
  add(f,78,5,'el-date-picker',[1153,156,158],[['event:update:model-value',1153]],true);
  f='AttendanceExceptionList.vue';
  add(f,107,11,'BusinessForm',[962],[['control',962]],true);
  add(f,109,15,'el-input',[963],[['model:note',963]]);
  add(f,123,13,'el-button',[964,959],[['event:click',964]],true);
  add(f,126,13,'el-button',[965,960],[['event:click',965]]);
  add(f,138,9,'el-button',[966,958],[['event:click',966]],true);
  f='AttendanceRecordTable.vue';
  add(f,114,11,'el-button',[1000],[['event:click',1000]]);
  add(f,137,7,'DataTable',[998,999],[['event:update:page',998],['event:update:page-size',999]]);
  add(f,162,11,'el-button',[1001],[['event:click',1001]]);
  f='AttendanceRulePanel.vue';
  add(f,123,7,'BusinessForm',[1033,1032],[['event:submit',1033]]);
  for(const [l,t,n,e] of [[132,'el-input',1025,'form.version'],[135,'AttendanceDateTimePicker',1026,'form.effectiveFrom'],[138,'el-select',1027,'form.lateGraceSource'],[145,'el-input',1028,'form.incompleteThresholdMinutes'],[147,'el-checkbox',1029,'form.countBreak'],[148,'el-checkbox',1030,'form.overtimeAfterScheduled']])add(f,l,l<147?11:9,t,[n],[['model:'+e,n]]);
  add(f,150,11,'el-button',[1034,1032],[['control',1034]]);
  f='AttendanceSchedulePanel.vue';
  add(f,123,9,'el-button',[1053],[['event:click',1053]],true);
  add(f,135,5,'DataTable',[1058,1059],[['event:update:page',1058],['event:update:page-size',1059]]);
  add(f,157,5,'FormDialog',[1054],[['model:formOpen',1054]],true);
  add(f,158,7,'BusinessForm',[1055,1052],[['event:submit',1055]]);
  add(f,160,11,'EmployeePicker',[1049],[['model:form.employmentId',1049]]);
  add(f,168,11,'AttendanceDateTimePicker',[1050],[['model:form.businessDate',1050]]);
  add(f,171,11,'el-select',[1051],[['model:form.shiftTemplateId',1051]]);
  add(f,182,9,'el-button',[1056],[['event:click',1056]],true);
  add(f,183,9,'el-button',[1057,1052],[['event:click',1057]]);
  f='AttendanceShiftAdmin.vue';
  add(f,202,9,'el-button',[1096,1071],[['event:click',1096]],true);
  add(f,236,13,'el-button',[1097,1072],[['event:click',1097]],true);
  add(f,244,13,'el-button',[1098,1077],[['event:click',1098]],true);
  add(f,258,5,'FormDrawer',[1091,1092,1076],[['model:formOpen',1091],['event:confirm',1092]]);
  add(f,265,7,'BusinessForm',[1093,1076],[['event:submit',1093]]);
  for(const [l,t,n,e] of [[267,'el-input',1079,'form.code'],[270,'el-input',1080,'form.name'],[273,'AttendanceDateTimePicker',1081,'form.startLocalTime'],[276,'AttendanceDateTimePicker',1082,'form.endLocalTime'],[279,'el-checkbox',1083,'form.crossesMidnight'],[284,'el-input-number',1084,'form.breakMinutes'],[287,'AttendanceDateTimePicker',1085,'form.validFrom'],[290,'AttendanceDateTimePicker',1086,'form.validTo']])add(f,l,11,t,[n],[['model:'+e,n]]);
  add(f,294,9,'el-button',[1099],[['event:click',1099]],true);
  add(f,295,9,'el-button',[1100,1076],[['event:click',1100]]);
  add(f,306,5,'FormDialog',[1094],[['model:disableOpen',1094]],true);
  add(f,309,7,'BusinessForm',[1095],[['control',1095]],true);
  add(f,311,11,'el-input',[1087],[['model:disableReason',1087]]);
  add(f,320,9,'el-button',[1101],[['event:click',1101]],true);
  add(f,321,9,'el-button',[1102,1078],[['event:click',1102]]);
  f='AttendanceWorkspacePage.vue';
  add(f,737,13,'el-button',[906,899],[['event:click',906]],true);
  add(f,746,11,'el-button',[907],[['event:click',907]]);
  add(f,762,11,'el-button',[908],[['event:click',908]]);
  add(f,776,9,'SearchPanel',[883,884,885],[['event:query',884],['event:reset',885]]);
  add(f,787,13,'AttendanceDateTimePicker',[880],[['model:filterForm.month',880]]);
  add(f,790,13,'EmployeePicker',[881],[['model:filterForm.employee',881]]);
  add(f,793,13,'DepartmentPicker',[882],[['model:filterForm.orgUnit',882]]);
  add(f,801,9,'ErrorState',[909],[['event:retry',909]]);
  add(f,841,15,'AttendanceCalendar',[910,899],[['event:correct',910]],true);
  add(f,857,13,'AttendanceExceptionList',[911,901],[['event:resolve',911]]);
  add(f,867,13,'AttendanceRecordTable',[912,913,914,915],[['event:update:page',912],['event:update:page-size',913],['event:export',914],['event:correct',915]]);
  add(f,892,13,'AttendanceCorrectionPanel',[916,899],[['event:request-correction',916]],true);
  add(f,905,13,'AttendanceRulePanel',[917,903],[['event:changed',917]]);
  add(f,910,13,'AttendanceShiftAdmin',[918,903],[['event:changed',918]]);
  add(f,920,13,'AttendanceSchedulePanel',[919,920,921],[['event:changed',919],['event:update:page',920],['event:update:page-size',921]]);
  add(f,936,13,'AttendanceClosingPanel',[922,903],[['event:changed',922]]);
  add(f,953,9,'AttendanceCorrectionDrawer',[923,924,900],[['model:correctionOpen',923],['event:submitted',924]]);
  const expected=rootSlots.filter(s=>s.source_path.startsWith(base));const keys=new Set(own.map(s=>[s.source_path,s.line,s.column,s.tag].join(':')));
  const missing=expected.filter(s=>!keys.has([s.source_path,s.line,s.column,s.tag].join(':')));
  if(missing.length||keys.size!==own.length)throw Error('Attendance literal nodes incomplete '+JSON.stringify(missing));
  return {nodes:own.length,bindings:own.flatMap(m=>m.bindings_reviewed).filter(b=>b.binding!=='control').length,controls:own.flatMap(m=>m.bindings_reviewed).filter(b=>b.binding==='control').length,unmapped:missing.length,status:'NOT_TESTED'};
};
