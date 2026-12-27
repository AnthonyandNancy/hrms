'use strict';
// Literal source tuples and deliberately selected owning IDs; FULL status and AST ranges are not selectors.
module.exports=function({rootSlots,byId,slots,ref,unique}) {
  const base='frontend/src/modules/time/leave/',api=base+'api.ts',page=base+'pages/LeaveWorkspacePage.vue';
  const ctx={
    'LeaveBalancePanel.vue':{defs:[[22,69]],calls:[[74,218]],api:[[527,549],[693,708]],parents:[ref(page,490,506)]},
    'LeaveCalendarPanel.vue':{defs:[[11,74]],calls:[[26,74]],api:[[369,394]],parents:[ref(page,423,430),ref(page,493,496)]},
    'LeaveLedgerPanel.vue':{defs:[[17,62]],calls:[[64,158]],api:[[693,708],[748,805]],parents:[ref(page,461,464)]},
    'LeavePoliciesPanel.vue':{defs:[[22,116]],calls:[[118,210]],api:[[571,590]],parents:[ref(page,478,488)]},
    'LeaveRequestDrawer.vue':{defs:[[23,108]],calls:[[110,340]],api:[[592,648]],parents:[ref(page,167,182),ref(page,508,516)]},
    'LeaveRequestList.vue':{defs:[[20,160]],calls:[[162,244]],api:[[650,691]],parents:[ref(page,298,303),ref(page,448,464)]},
    'LeaveTypesPanel.vue':{defs:[[17,67]],calls:[[69,175]],api:[[551,569]],parents:[ref(page,467,476)]},
    'LeaveWorkspacePage.vue':{defs:[[46,150]],calls:[[153,303]],api:[[513,730]],parents:[]},
  };
  const id=n=>'TIME-'+String(n).padStart(4,'0');const own=[];
  function add(file,line,column,tag,ids,bindings,localOnly=false) {
    const p=base+(file.includes('Page.vue')?'pages/':'components/')+file,c=ctx[file];
    const ss=rootSlots.filter(s=>s.source_path===p&&s.line===line&&s.column===column&&s.tag===tag);if(ss.length!==1)throw Error('Leave exact tuple mismatch '+[p,line,column,tag]);
    const s=ss[0],us=ids.map(n=>byId.get(id(n)));if(us.some(u=>!u||u.source[0].path!==p))throw Error('Leave owning ID mismatch '+ids);
    const actual=s.models.map(m=>'model:'+m.expression).concat(s.events.map(e=>'event:'+e.event));if(!actual.length)actual.push('control');
    const reviewed=bindings.map(([binding,n])=>({binding,unit_local_id:id(n)}));
    if(reviewed.length!==actual.length||actual.some(b=>reviewed.filter(x=>x.binding===b).length!==1)||reviewed.some(b=>!us.some(u=>u.local_id===b.unit_local_id)))throw Error('Leave binding mismatch '+[p,line]);
    if(new Set(reviewed.map(b=>b.unit_local_id)).size!==reviewed.length)throw Error('Leave independent binding ID mismatch '+[p,line]);
    const callers=[ref(p,s.line,s.end_line),...c.parents];if(!localOnly)callers.push(...c.calls.map(([a,b])=>ref(p,a,b)),...c.api.map(([a,b])=>ref(api,a,b)));
    const m={source_path:p,line,column,tag,unit_local_ids:us.map(u=>u.local_id),bindings_reviewed:reviewed,definition_refs:unique([ref(p,s.line,s.end_line),...c.defs.map(([a,b])=>ref(p,a,b)),...us.flatMap(u=>u.source)]),caller_refs:unique(callers),behavior:reviewed.map(b=>b.binding+'→'+b.unit_local_id).join('；')+'；'+us.map(u=>u.functionality+'：'+u.expected).join('；')+'；model/emit/local control并非HTTP执行证据；共享UI/session/company-clock/compiled foundation由父任务核验。',status:'NOT_TESTED'};slots.push(m);own.push(m);
  }
  let f='LeaveBalancePanel.vue';
  add(f,231,9,'el-button',[5654],[['event:click',5654]]);
  add(f,232,9,'el-button',[5655],[['event:click',5655]]);
  add(f,236,5,'SearchPanel',[5651,5652,5653],[['event:query',5652],['event:reset',5653]]);
  add(f,247,9,'EmployeePicker',[5647],[['model:subjectDraft.employmentId',5647]],true);
  add(f,254,7,'el-button',[5656],[['event:click',5656]],true);
  add(f,281,9,'el-select',[5648,5657],[['model:selectedCode',5648],['event:change',5657]]);
  add(f,318,11,'el-date-picker',[5649],[['model:summaryFrom',5649]],true);
  add(f,319,11,'el-date-picker',[5650],[['model:summaryTo',5650]],true);
  add(f,320,11,'el-button',[5658],[['event:click',5658]]);
  f='LeaveCalendarPanel.vue';
  add(f,105,9,'el-button',[5673],[['control',5673]],true);
  f='LeaveLedgerPanel.vue';
  add(f,173,5,'BusinessForm',[5685],[['control',5685]],true);
  add(f,175,9,'el-select',[5686,5687],[['model:selectedCode',5686],['event:change',5687]]);
  add(f,184,7,'el-button',[5688],[['event:click',5688]]);
  add(f,220,9,'el-button',[5689],[['event:click',5689]]);
  f='LeavePoliciesPanel.vue';
  add(f,223,9,'el-button',[5750],[['event:click',5750]],true);
  add(f,226,9,'el-button',[5751],[['event:click',5751]],true);
  add(f,279,11,'el-button',[5752],[['event:click',5752]],true);
  add(f,282,11,'el-button',[5753],[['event:click',5753]],true);
  add(f,295,5,'FormDrawer',[5754],[['event:update:model-value',5754]],true);
  add(f,303,7,'BusinessForm',[5755],[['event:submit',5755]]);
  add(f,310,11,'el-select',[5739],[['model:form.leaveTypeId',5739]],true);
  add(f,315,11,'BusinessDatePicker',[5740],[['model:form.effectiveFrom',5740]],true);
  add(f,318,11,'BusinessDatePicker',[5741],[['model:form.effectiveTo',5741]],true);
  add(f,321,11,'el-select',[5742],[['model:form.accrualMode',5742]],true);
  add(f,326,11,'el-input-number',[5743],[['model:form.entitlementDays',5743]],true);
  add(f,337,11,'el-input-number',[5744],[['model:form.minNoticeDays',5744]],true);
  add(f,340,11,'el-input-number',[5745],[['model:form.maxConsecutiveDays',5745]],true);
  add(f,349,11,'el-input-number',[5746],[['model:form.attachmentOverDays',5746]],true);
  add(f,358,11,'el-checkbox',[5747],[['model:form.allowHalfDay',5747]],true);
  add(f,361,11,'el-input',[5748],[['model:form.legalBasis',5748]],true);
  add(f,366,9,'el-button',[5756],[['event:click',5756]],true);
  add(f,367,9,'el-button',[5757],[['event:click',5757]]);
  add(f,371,5,'FormDialog',[5758],[['event:update:model-value',5758]],true);
  add(f,379,7,'BusinessForm',[5759],[['event:submit',5759]]);
  add(f,388,11,'el-input',[5749],[['model:retireForm.reason',5749]],true);
  add(f,400,9,'el-button',[5760],[['event:click',5760]],true);
  add(f,401,9,'el-button',[5761],[['event:click',5761]]);
  f='LeaveRequestDrawer.vue';
  add(f,344,3,'FormDrawer',[5590],[['event:update:model-value',5590]],true);
  add(f,357,5,'BusinessForm',[5591],[['event:submit',5591]]);
  add(f,365,9,'el-select',[5573],[['model:form.leaveTypeCode',5573]],true);
  add(f,390,9,'BusinessDatePicker',[5574],[['model:form.startDate',5574]],true);
  add(f,393,9,'BusinessDatePicker',[5575],[['model:form.endDate',5575]],true);
  add(f,397,9,'el-checkbox',[5576],[['model:form.halfDay',5576]],true);
  add(f,407,9,'el-input',[5577],[['model:form.reason',5577]],true);
  add(f,492,9,'el-button',[5592],[['event:click',5592]],true);
  add(f,493,9,'el-button',[5593],[['event:click',5593]]);
  f='LeaveRequestList.vue';
  add(f,256,7,'el-button',[5606],[['event:click',5606]],true);
  add(f,267,7,'el-button',[5607],[['event:click',5607]],true);
  add(f,340,15,'el-button',[5614],[['event:click',5614]],true);
  add(f,350,15,'el-button',[5615],[['event:click',5615]],true);
  add(f,367,5,'FormDialog',[5616],[['event:update:model-value',5616]],true);
  add(f,375,7,'BusinessForm',[5617],[['event:submit',5617]]);
  add(f,387,11,'el-input',[5610],[['model:cancelReason',5610]],true);
  add(f,405,11,'el-button',[5618],[['event:click',5618]],true);
  add(f,406,11,'el-button',[5619],[['event:click',5619]]);
  f='LeaveTypesPanel.vue';
  add(f,188,9,'el-button',[5715],[['event:click',5715]],true);
  add(f,191,9,'el-button',[5716],[['event:click',5716]],true);
  add(f,240,11,'el-button',[5717],[['event:click',5717]],true);
  add(f,243,11,'el-button',[5718],[['event:click',5718]]);
  add(f,256,5,'FormDialog',[5719],[['event:update:model-value',5719]],true);
  add(f,264,7,'BusinessForm',[5720],[['event:submit',5720]]);
  add(f,271,11,'el-input',[5708],[['model:form.code',5708]],true);
  add(f,281,11,'el-input',[5709],[['model:form.name',5709]],true);
  add(f,284,11,'el-select',[5710],[['model:form.unit',5710]],true);
  add(f,291,11,'el-checkbox',[5711],[['model:form.is_statutory',5711]],true);
  add(f,292,11,'el-checkbox',[5712],[['model:form.is_annual',5712]],true);
  add(f,293,11,'el-checkbox',[5713],[['model:form.requires_attachment',5713]],true);
  add(f,294,11,'el-checkbox',[5714],[['model:form.allow_negative',5714]],true);
  add(f,299,9,'el-button',[5721],[['event:click',5721]],true);
  add(f,300,9,'el-button',[5722],[['event:click',5722]]);
  f='LeaveWorkspacePage.vue';
  add(f,325,11,'el-button',[5550],[['event:click',5550]],true);
  add(f,333,11,'el-button',[5551],[['event:click',5551]],true);
  add(f,342,11,'el-button',[5552],[['event:click',5552]]);
  add(f,347,9,'el-button',[5553],[['event:click',5553]]);
  add(f,368,7,'SearchPanel',[5541,5542,5543],[['event:query',5542],['event:reset',5543]]);
  add(f,379,11,'EmployeePicker',[5540],[['model:subjectSearchDraft.employmentId',5540]],true);
  add(f,387,9,'el-button',[5554],[['event:click',5554]],true);
  add(f,406,7,'ErrorState',[5555],[['event:retry',5555]]);
  add(f,420,9,'el-button',[5556],[['event:click',5556]]);
  add(f,437,15,'BusinessDatePicker',[5545],[['event:update:model-value',5545]]);
  add(f,448,15,'LeaveRequestList',[5557,5558],[['event:cancel',5557],['event:revoke',5558]]);
  add(f,467,11,'LeaveTypesPanel',[5559,5560],[['event:refresh',5559],['event:saved',5560]]);
  add(f,478,11,'LeavePoliciesPanel',[5561,5562],[['event:refresh',5561],['event:saved',5562]]);
  add(f,508,7,'LeaveRequestDrawer',[5563,5564],[['model:drawerOpen',5563],['event:submitted',5564]]);
  const key=s=>[s.source_path,s.line,s.column,s.tag].join(':');const mapped=new Set(own.map(key));
  const expected=rootSlots.filter(s=>s.source_path.startsWith(base)),missing=expected.filter(s=>!mapped.has(key(s)));if(missing.length)throw Error('Leave manually unmapped nodes '+JSON.stringify(missing.map(s=>[s.source_path,s.line,s.tag])));
  return {mapped:own.length,reviewed_bindings:own.flatMap(s=>s.bindings_reviewed).filter(b=>b.binding!=='control').length,controls:own.flatMap(s=>s.bindings_reviewed).filter(b=>b.binding==='control').length,missing:missing.length,status:'NOT_TESTED'};
};
