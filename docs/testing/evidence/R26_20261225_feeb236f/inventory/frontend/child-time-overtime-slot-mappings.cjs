'use strict';
// Literal actual-template tuples, independently selected manual unit IDs. No FULL/AST matching rule.
module.exports=function({rootSlots,byId,slots,ref,unique}) {
  const base='frontend/src/modules/time/overtime/',api=base+'api.ts',page=base+'pages/OvertimeWorkspacePage.vue';
  const ctx={
    'BusinessTimePicker.vue':{defs:[[6,22]],calls:[[16,22]],api:[],parents:[ref(base+'components/OvertimeRequestDrawer.vue',289,300)]},
    'OvertimeConfirmPanel.vue':{defs:[[21,62]],calls:[[64,91]],api:[[936,949]],parents:[ref(page,491,498)]},
    'OvertimePolicyPanel.vue':{defs:[[27,121]],calls:[[123,180]],api:[[781,835]],parents:[ref(page,483,489)]},
    'OvertimeRecordTable.vue':{defs:[[18,80]],calls:[[82,114]],api:[[951,965]],parents:[],legacy:true},
    'OvertimeRequestDrawer.vue':{defs:[[22,186]],calls:[[188,231]],api:[[900,918]],parents:[ref(page,290,301),ref(page,546,551)]},
    'OvertimeSettlementPanel.vue':{defs:[[21,85]],calls:[[87,123]],api:[[951,965]],parents:[ref(page,535,541)]},
    'TravelExpensePanel.vue':{defs:[[21,122]],calls:[[124,155]],api:[[1009,1030]],parents:[],legacy:true},
    'TravelRequestDrawer.vue':{defs:[[18,102]],calls:[[104,136]],api:[[978,993]],parents:[],legacy:true},
    'OvertimeWorkspacePage.vue':{defs:[[36,174],[276,317]],calls:[[176,269],[297,313]],api:[[747,918]],parents:[]},
  };
  const id=n=>'TIME-'+String(n).padStart(4,'0'),own=[];
  function add(file,line,column,tag,bindings,localOnly=false) {
    const p=base+(file.includes('Page.vue')?'pages/':'components/')+file,c=ctx[file];
    const ss=rootSlots.filter(s=>s.source_path===p&&s.line===line&&s.column===column&&s.tag===tag);if(ss.length!==1)throw Error('Overtime exact tuple mismatch '+[p,line,column,tag]);
    const s=ss[0],reviewed=bindings.map(([binding,n])=>({binding,unit_local_id:id(n)})),us=reviewed.map(b=>byId.get(b.unit_local_id));
    if(us.some(u=>!u||u.source[0].path!==p))throw Error('Overtime owning ID mismatch '+JSON.stringify(bindings));
    const actual=s.models.map(m=>'model:'+m.expression).concat(s.events.map(e=>'event:'+e.event));if(!actual.length)actual.push('control');
    if(reviewed.length!==actual.length||actual.some(b=>reviewed.filter(x=>x.binding===b).length!==1)||new Set(reviewed.map(b=>b.unit_local_id)).size!==reviewed.length)throw Error('Overtime distinct directive mismatch '+[p,line]);
    const callers=[ref(p,s.line,s.end_line),...c.parents];if(!localOnly)callers.push(...c.calls.map(([a,b])=>ref(p,a,b)),...c.api.map(([a,b])=>ref(api,a,b)));
    const m={source_path:p,line,column,tag,unit_local_ids:us.map(u=>u.local_id),bindings_reviewed:reviewed,definition_refs:unique([ref(p,s.line,s.end_line),...c.defs.map(([a,b])=>ref(p,a,b)),...us.flatMap(u=>u.source)]),caller_refs:unique(callers),behavior:reviewed.map(b=>b.binding+'→'+b.unit_local_id).join('；')+'；'+us.map(u=>u.functionality+'：'+u.expected).join('；')+(c.legacy?'；legacy当前Workspace未挂载，实际caller/compiled入口未确认，HUMAN；不得恢复SELF来测试':'；本地实际host/handler已读；共享UI/session/company-clock/compiled foundation由父任务HUMAN核验')+'；model/emit/control不是HTTP执行证据。',status:'NOT_TESTED'};slots.push(m);own.push(m);
  }
  let f='BusinessTimePicker.vue';
  add(f,44,5,'el-time-picker',[['event:update:model-value',6935],['event:change',6936]],true);
  f='OvertimeConfirmPanel.vue';
  add(f,141,11,'BusinessForm',[['control',6808]],true);
  add(f,143,15,'el-input',[['model:minutes',6805]],true);
  add(f,153,13,'el-button',[['event:click',6809]],true);
  add(f,154,13,'el-button',[['event:click',6810]]);
  add(f,165,9,'el-button',[['event:click',6811]],true);
  f='OvertimePolicyPanel.vue';
  add(f,194,7,'el-button',[['event:click',6834]],true);
  add(f,236,11,'el-input',[['model:retireReason',6829]],true);
  add(f,244,13,'el-button',[['event:click',6835]],true);
  add(f,245,13,'el-button',[['event:click',6836]]);
  add(f,256,9,'el-button',[['event:click',6837]],true);
  add(f,272,5,'FormDialog',[['model:editorOpen',6838]],true);
  add(f,278,7,'BusinessForm',[['event:submit',6839]]);
  add(f,285,11,'el-date-picker',[['model:form.effectiveFrom',6819]],true);
  add(f,293,11,'el-date-picker',[['model:form.effectiveTo',6820]],true);
  add(f,301,11,'el-select',[['model:form.timeUnitMinutes',6821]],true);
  add(f,306,11,'el-input',[['model:form.multiplier',6822]],true);
  add(f,309,11,'el-input',[['model:form.statutoryHolidayMultiplier',6823]],true);
  add(f,312,11,'el-select',[['model:form.allocation',6824]],true);
  add(f,322,11,'el-select',[['model:form.rounding',6825]],true);
  add(f,332,11,'el-input',[['model:form.legalBasis',6826]],true);
  add(f,335,11,'el-checkbox',[['model:form.allowPay',6827]],true);
  add(f,336,11,'el-checkbox',[['model:form.allowTimeoff',6828]],true);
  add(f,341,9,'el-button',[['event:click',6840]],true);
  add(f,342,9,'el-button',[['event:click',6841]]);
  f='OvertimeRecordTable.vue';
  add(f,159,11,'BusinessForm',[['control',6875]],true);
  add(f,161,15,'el-select',[['model:method',6871]],true);
  add(f,171,15,'el-input',[['model:reason',6872]],true);
  add(f,186,13,'el-button',[['event:click',6876]],true);
  add(f,187,13,'el-button',[['event:click',6877]]);
  add(f,200,11,'el-button',[['event:click',6878]],true);
  f='OvertimeRequestDrawer.vue';
  add(f,235,3,'FormDrawer',[['event:update:model-value',6859]],true);
  add(f,242,5,'BusinessForm',[['event:submit',6860]]);
  add(f,253,9,'EmployeePicker',[['model:form.employmentId',6850]],true);
  add(f,284,9,'BusinessDatePicker',[['model:form.businessDate',6851]],true);
  add(f,289,11,'BusinessTimePicker',[['model:form.startTime',6852]],true);
  add(f,296,11,'BusinessTimePicker',[['model:form.endTime',6853]],true);
  add(f,310,9,'el-select',[['model:form.compensation',6854]],true);
  add(f,325,9,'el-input',[['model:form.reason',6855]],true);
  add(f,348,9,'el-button',[['event:click',6861]],true);
  add(f,349,9,'el-button',[['event:click',6862]]);
  f='OvertimeSettlementPanel.vue';
  add(f,161,9,'el-button',[['event:click',6891]],true);
  add(f,171,5,'FormDialog',[['event:update:model-value',6892]],true);
  add(f,178,7,'BusinessForm',[['control',6893]],true);
  add(f,180,11,'el-select',[['model:method',6886]],true);
  add(f,186,11,'el-input',[['model:reason',6887]],true);
  add(f,200,9,'el-button',[['event:click',6894]],true);
  add(f,201,9,'el-button',[['event:click',6895]]);
  f='TravelExpensePanel.vue';
  add(f,198,7,'BusinessForm',[['event:submit',6927]]);
  add(f,209,11,'el-select',[['model:form.travelId',6919]],true);
  add(f,224,13,'el-select',[['model:form.category',6920]],true);
  add(f,230,13,'el-input',[['model:form.amountCents',6921]],true);
  add(f,243,11,'el-input',[['model:form.note',6922]],true);
  add(f,255,11,'el-button',[['event:click',6928]],true);
  add(f,256,11,'el-button',[['control',6929]]);
  f='TravelRequestDrawer.vue';
  add(f,140,3,'FormDrawer',[['event:update:model-value',6909]],true);
  add(f,147,5,'BusinessForm',[['event:submit',6910]]);
  add(f,159,11,'BusinessDatePicker',[['model:form.fromDate',6901]],true);
  add(f,162,11,'BusinessDatePicker',[['model:form.toDate',6902]],true);
  add(f,167,9,'el-input',[['model:form.destination',6903]],true);
  add(f,171,9,'el-input',[['model:form.purpose',6904]],true);
  add(f,182,9,'el-input',[['model:form.estimatedCost',6905]],true);
  add(f,210,9,'el-button',[['event:click',6911]],true);
  add(f,211,9,'el-button',[['event:click',6912]]);
  f='OvertimeWorkspacePage.vue';
  add(f,336,11,'el-button',[['event:click',6781]],true);
  add(f,344,11,'el-button',[['event:click',6782]]);
  add(f,362,11,'el-button',[['event:click',6783]],true);
  add(f,379,11,'ErrorState',[['event:retry',6784]]);
  add(f,422,13,'SearchPanel',[['event:query',6773],['event:reset',6774]]);
  add(f,433,17,'EmployeePicker',[['model:subjectSearchDraft.employmentId',6771]],true);
  add(f,483,11,'OvertimePolicyPanel',[['event:changed',6785],['event:error',6786]]);
  add(f,491,11,'OvertimeConfirmPanel',[['event:confirmed',6787],['event:error',6788]]);
  add(f,535,13,'OvertimeSettlementPanel',[['event:settled',6789],['event:error',6790]]);
  add(f,546,7,'OvertimeRequestDrawer',[['model:drawerOpen',6791],['event:submitted',6792]]);
  const key=s=>[s.source_path,s.line,s.column,s.tag].join(':'),mapped=new Set(own.map(key)),expected=rootSlots.filter(s=>s.source_path.startsWith(base)),missing=expected.filter(s=>!mapped.has(key(s)));
  if(missing.length)throw Error('Unmapped actual overtime slots '+JSON.stringify(missing.map(s=>[s.source_path,s.line,s.tag])));
  return {mapped:own.length,bindings:own.flatMap(s=>s.bindings_reviewed).filter(b=>b.binding!=='control').length,pure_controls:own.flatMap(s=>s.bindings_reviewed).filter(b=>b.binding==='control').length,unmapped:missing.length};
};
