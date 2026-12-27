'use strict';
// Hand-authored per-model mapping. Navigation/range hits never create reviews.
const fs=require('fs'),assert=require('assert');
const BASE='docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/';
const child=JSON.parse(fs.readFileSync(BASE+'child-people-payroll.json','utf8'));
const reviewed=JSON.parse(fs.readFileSync(BASE+'reviewed-slot-mappings-people.json','utf8'));
const catalog=JSON.parse(fs.readFileSync(BASE+'semantic-slots.json','utf8'));
const originalUnits=JSON.parse(JSON.stringify(child.units)),originalCases=JSON.parse(JSON.stringify(child.cases));
const originalSlots=JSON.parse(JSON.stringify(reviewed.slots));
const scopes=new Set(child.files.map(f=>f.path));
function lines(p){const a=fs.readFileSync(p,'utf8').split(/\r?\n/);if(a.at(-1)==='')a.pop();return a;}
function fref(p,name){const a=lines(p),r=new RegExp('^(?:export\\s+)?(?:async\\s+)?function\\s+'+name+'(?:<[^>]+>)?\\('),h=a.flatMap((s,i)=>r.test(s)?[i]:[]);if(h.length!==1)throw Error('One explicit handler '+p+' '+name);const i=h[0],e=a.findIndex((s,n)=>n>i&&/^}/.test(s));if(e<i)throw Error('Function end');return {path:p,start_line:i+1,end_line:e+1};}
function vref(p,name){if(!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name))throw Error('One explicit model root required');const a=lines(p),r=new RegExp('^(?:export\\s+)?(?:const|let)\\s+'+name+'(?:\\s*[:=])'),h=a.flatMap((s,i)=>r.test(s)?[i]:[]);if(h.length!==1)throw Error('One explicit model definition '+p+' '+name+' '+h);const i=h[0],next=a.findIndex((s,n)=>n>i&&/^(?:export\s+)?(?:(?:const|let|type|interface|function|async function)\s|watch\(|onMounted\(|onBeforeUnmount\()/.test(s));return {path:p,start_line:i+1,end_line:next>=0?next:i+1};}
function oneUnit(id){const h=child.units.filter(u=>u.local_id===id);if(h.length!==1)throw Error('One published unit '+id);return h[0];}
let serial=Math.max(...[...child.units,...child.cases].map(v=>Number(v.local_id.replace(/^PPL-/,''))));
function nextId(){return 'PPL-'+String(++serial).padStart(4,'0');}
const modelOwner=new Map();for(const s of reviewed.slots)for(const b of s.bindings_reviewed.filter(b=>b.binding.startsWith('model:'))){const k=[s.source_path,s.line,s.column,s.tag,b.binding].join('|');if(modelOwner.has(b.unit_local_id)&&modelOwner.get(b.unit_local_id)!==k)throw Error('Existing shared model unit');modelOwner.set(b.unit_local_id,k);}
function appendModel(p,s,model,definition_refs,caller_refs,kind='INTERACTION'){
 const name='独立控制模型 '+p.split('/').pop()+' '+model+'（源节点'+s.line+'）';const old=child.units.filter(u=>u.functionality===name);if(old.length>1)throw Error('Duplicate model unit');if(old.length)return old[0];
 const context=child.units.find(u=>u.source.some(r=>r.path===p));if(!context)throw Error('Reviewed view context required');
 const rule='此真实model仅同步'+model+'的独立视图/草稿状态，定义与callers分别见源refs；不借其它字段单位、不默认actor为employee。关闭与成功/错误处理按当前caller，模型赋值自身不构成业务写入；共享dirty-close、busy与focus仍未动态验证。';
 const u={local_id:nextId(),module:context.module,route:context.route,component:p.split('/').pop(),functionality:name,kind,source:[{path:p,start_line:s.line,end_line:s.line},...definition_refs,...caller_refs],rule,api:[],entity:'独立受控视图/草稿；业务subject由所属command显式选择',applicable_roles:context.applicable_roles,permissions:context.permissions,preconditions:[...context.preconditions,'仅测试该model的显隐/编辑状态；业务写权限由独立submit动作与owning API检查。'],expected:rule,status:'NOT_TESTED',required_scenarios:['normal','close']};child.units.push(u);
 for(const [scenario,title,steps,expected]of [['normal','独立模型回显',['使用合成owner对象，通过源码实际入口打开该受控视图。','仅改变此model并观察状态与来源record，不调用其它字段或伪造backend成功。'],rule],['close','取消与关闭模型',['从当前callers的取消/关闭路径改变此model。','核对dirty-close、草稿处理、focus及没有因取消产生业务写入；不同shared组件结果按真实实现验证。'],rule]])child.cases.push({local_id:nextId(),unit_local_id:u.local_id,scenario,title:name+' — '+title,preconditions:u.preconditions,steps,expected,status:'NOT_TESTED'});
 return u;
}
function add(p,row,groupCallers){
 const [model,tag,id,rowCallers,atLine]=row;if(!scopes.has(p))throw Error('Original FULL scope required');const hit=catalog.slots.filter(s=>s.source_path===p&&s.tag===tag&&s.props['model:']===model&&(atLine===undefined||s.line===atLine));if(hit.length!==1)throw Error('One actual explicit model '+p+' '+model+' '+atLine+' '+hit.length);const s=hit[0],root=model.match(/^[A-Za-z_$][A-Za-z0-9_$]*/)?.[0];if(!root)throw Error('Explicit root missing');
 const dynamicRow=p==='frontend/src/modules/people/positions/components/PositionRequirementsPanel.vue'&&model==='row.value';
 const ids=Array.isArray(id)?id:[id];if(dynamicRow)assert.deepStrictEqual(ids,['PPL-1272','PPL-1276','PPL-1280']);else assert.equal(ids.length,1);
 const requirementsApi='frontend/src/modules/people/positions/api.ts';
 const definition_refs=dynamicRow?[vref(p,'draftRows'),fref(p,'buildDraftRows'),vref(requirementsApi,'REQUIRED_REQUIREMENT_FIELDS'),fref(requirementsApi,'requirementValueText'),{path:p,start_line:251,end_line:260}]:[vref(p,root)],callers=rowCallers||groupCallers,caller_refs=callers.map(n=>{if(!n.startsWith('inline:'))return fref(p,n);const literal=n.slice(7),h=lines(p).flatMap((s,i)=>s.includes(literal)?[i+1]:[]);if(h.length!==1)throw Error('One literal actual caller '+literal);return {path:p,start_line:h[0],end_line:h[0]};});if(!caller_refs.length)throw Error('Explicit callers required');
 if(p.endsWith('/EmployeeCreateDrawer.vue'))definition_refs.push(fref(p,'blankDraft'));
 if(p.endsWith('/MovementFormDrawer.vue'))definition_refs.push(fref(p,'emptyDraft'));
 if(p.endsWith('/PayrollConfigPanel.vue')&&model==='ruleEditorOpen'){definition_refs.push(vref('frontend/src/modules/payroll/components/PayrollRuleVersionEditor.vue','props'),vref('frontend/src/modules/payroll/components/PayrollRuleVersionEditor.vue','emit'));caller_refs.push(fref('frontend/src/modules/payroll/components/PayrollRuleVersionEditor.vue','close'));}
 const units=ids.map(id=>id==='APPEND'?appendModel(p,s,model,definition_refs,caller_refs):oneUnit(id)),binding='model:'+model,k=[s.source_path,s.line,s.column,s.tag].join('|'),owner=k+'|'+binding;
 for(const u of units){if(modelOwner.has(u.local_id)&&modelOwner.get(u.local_id)!==owner)throw Error('Never share unit across independent models '+u.local_id+' '+modelOwner.get(u.local_id)+' '+owner);modelOwner.set(u.local_id,owner);}
 let v=reviewed.slots.find(v=>[v.source_path,v.line,v.column,v.tag].join('|')===k);if(!v){v={source_path:s.source_path,line:s.line,column:s.column,tag:s.tag,unit_local_ids:[],bindings_reviewed:[],definition_refs:[],caller_refs:[],behavior:'',reviewed_by:'people-payroll-read'};reviewed.slots.push(v);}
 const old=v.bindings_reviewed.filter(b=>b.binding===binding);if(old.some(b=>!units.some(u=>u.local_id===b.unit_local_id)))throw Error('Do not overwrite published model mapping');let changed=false;
 for(const u of units)if(!old.some(b=>b.unit_local_id===u.local_id)){if(!v.unit_local_ids.includes(u.local_id))v.unit_local_ids.push(u.local_id);v.bindings_reviewed.push({binding,unit_local_id:u.local_id});changed=true;}
 if(!changed)return;v.definition_refs.push(...definition_refs);v.caller_refs.push(...caller_refs,{path:p,start_line:s.line,end_line:s.line});v.behavior+=(v.behavior?' 另一个独立手审model：':'')+model+'：'+units.map(u=>u.local_id+' '+u.functionality+' '+u.rule).join('；')+' 实际v-model指向上述定义，输入只改变该model；真实'+callers.join('/')+'是独立caller，权限/校验/owner写、clock、字段档位按已有单位及handler，未执行动态case。';
 if(dynamicRow){v.logical_model_fields=[{binding,unit_local_id:'PPL-1272',logical_field:'skills',definition_refs:[vref(requirementsApi,'REQUIRED_REQUIREMENT_FIELDS')]},{binding,unit_local_id:'PPL-1276',logical_field:'qualifications',definition_refs:[vref(requirementsApi,'REQUIRED_REQUIREMENT_FIELDS')]},{binding,unit_local_id:'PPL-1280',logical_field:'existing_extra_requirement_key',definition_refs:[fref(p,'buildDraftRows')]}];v.behavior+=' row是draftRows真实v-for别名，不是top-level变量；required skills/qualifications与已存在extra keys分别独立FIELD单位；完整baseline快照只把changed rows写为trim字符串，其余unknown types保留；一个真实model节点/一个directive不因三个logical字段单位被计为三个model。';}
}
function group(p,callers,rows){for(const row of rows)add(p,row,callers);}
// Payroll: exact model expressions and independently reviewed published IDs.
group('frontend/src/modules/payroll/components/PayrollBatchesPanel.vue',['applyFilters','clearFilters','load'],[
 ['periodFilter','el-input','PPL-1837'],['statusFilter','el-select','PPL-1841'],
 ['createPeriod','el-input','PPL-1845',['saveRun','openCreate']],['createSchemeId','el-select','PPL-1848',['saveRun','openCreate']],['createPayDate','BusinessDatePicker','PPL-1851',['saveRun','openCreate']],
]);
group('frontend/src/modules/payroll/components/PayrollConfigPanel.vue',['applyItemSearch'],[
 ['itemSearchDraft.itemSearch','el-input','PPL-2137'],
 ['itemDialogOpen','FormDialog','PPL-2271',['openCreateItem','saveItem']],
 ['versionDialogOpen','FormDialog','PPL-2275',['openVersion','saveVersion']],
 ['retireDialogOpen','FormDialog','PPL-2279',['openRetire','confirmRetire']],
 ['schemeDialogOpen','FormDialog','PPL-2283',['openCreateScheme','saveScheme']],
 ['compensationDialogOpen','FormDialog','PPL-2287',['openCompensation','saveCompensation']],
 ['ruleEditorOpen','PayrollRuleVersionEditor','PPL-2075',['inline:ruleEditorOpen = true']],
]);
group('frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue',['load','resetFilters'],[
 ['employmentId','EmployeePicker','PPL-1914'],['runId','el-select','PPL-1918',['load','resetFilters','loadPublishedRuns']],['period','el-input','PPL-1922'],
]);
group('frontend/src/modules/payroll/components/PayrollReportsPanel.vue',['load','refreshSummary','resetFilters'],[
 ['period','el-input','PPL-1986'],['groupBy','el-select','PPL-1990'],
]);
group('frontend/src/modules/payroll/components/PayrollRuleVersionEditor.vue',['create'],[
 ['schemeItemId','el-input','PPL-2038',['parsedSchemeItemId','create','load']],
 ['astText','el-input','PPL-2041',['parsedAst','create']],
 ['dependenciesText','el-input','PPL-2044',['parsedDependencies','create']],
 ['stage','el-input','PPL-2047'],['roundingMode','el-select','PPL-2050'],['retireReason','el-input','PPL-2053',['retire']],
]);
group('frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue',['openMore','closeMore','submitMore'],[
 ['moreOpen','FormDialog','APPEND'],['drawerOpen','PayslipDrawer','APPEND',['openPayslip']],
]);
// Contracts: drawer DTO camelCase models wire to reviewed snake_case fields;
// each parent controlled state has its own model unit, not the child open unit.
group('frontend/src/modules/people/contracts/components/ContractFormDrawer.vue',['hydrate','submit','validateDates'],[
 ['open','FormDrawer','PPL-0610',['hydrate','submit']],
 ['draft.contractNo','el-input','PPL-0570'],['draft.contractType','el-select','PPL-0573'],
 ['draft.startDate','BusinessDatePicker','PPL-0579'],['draft.endDate','BusinessDatePicker','PPL-0583'],['draft.probationEndDate','BusinessDatePicker','PPL-0587'],
 ['draft.workLocation','el-input','PPL-0591'],['draft.signedOn','BusinessDatePicker','PPL-0594'],['draft.effectiveDate','BusinessDatePicker','PPL-0597'],
 ['draft.reason','el-input','PPL-0601'],['draft.termsSummary','el-input','PPL-0604'],['draft.activateImmediately','el-checkbox','PPL-0607'],
]);
group('frontend/src/modules/people/contracts/pages/ContractDetailPage.vue',['confirmActivate'],[
 ['editOpen','ContractFormDrawer','APPEND',['openEdit','amend']],
 ['activateDate','BusinessDatePicker','PPL-0800',['openActivate','confirmActivate']],['activateReason','el-input','PPL-0803',['openActivate','confirmActivate']],
 ['terminateDate','BusinessDatePicker','PPL-0806',['openTerminate','confirmTerminate']],['terminateReason','el-input','PPL-0809',['openTerminate','confirmTerminate']],
]);
group('frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue',['load','submitSearch','resetSearch'],[
 ['search','el-input','PPL-0620'],['expiryWindowDraft','el-radio-group','PPL-0624',['queryExpirySearch','resetExpirySearch','applyExpirySearch']],
 ['templateSearch','el-input','PPL-0628',['loadTemplates','resetTemplateSearch']],
 ['drawerOpen','ContractFormDrawer','APPEND',['openCreate','openRenew','save']],
 ['templateDraft.code','el-input','PPL-0687',['openTemplateDialog','saveTemplate']],['templateDraft.name','el-input','PPL-0691',['openTemplateDialog','saveTemplate']],['templateDraft.body','el-input','PPL-0695',['openTemplateDialog','saveTemplate']],
]);
// Departments: explicit business-date queries, append-only owner commands,
// member employment IDs and independent move/headcount overlays.
group('frontend/src/modules/people/departments/components/DepartmentFormDrawer.vue',['hydrate','submit'],[
 ['open','FormDrawer','APPEND'],['draft.name','el-input','PPL-0857'],['draft.code','el-input','PPL-0860'],['draft.parentId','DepartmentPicker','PPL-0863'],
 ['draft.type','el-select','PPL-0866'],['draft.validFrom','el-date-picker','PPL-0869'],['draft.validTo','el-date-picker','PPL-0873'],['draft.managerEmploymentId','EmployeePicker','PPL-0877'],
]);
group('frontend/src/modules/people/departments/components/DepartmentMembersPanel.vue',['validateAdd','submitAdd'],[
 ['addOpen','FormDialog','APPEND',['inline:addOpen = true','submitAdd']],['draft.employmentId','EmployeePicker','PPL-1021'],['draft.effectiveFrom','BusinessDatePicker','PPL-1024'],['draft.reason','el-input','PPL-1027'],
 ['removalDate','el-date-picker','PPL-1030',['askRemove','closeRemoval','confirmRemoval']],['removalReason','el-input','PPL-1033',['askRemove','closeRemoval','confirmRemoval']],
]);
group('frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue',['querySearch','resetSearch','applySearch','loadWorkspace'],[
 ['searchDraft.q','el-input','PPL-0885'],['searchDraft.asOf','BusinessDatePicker','PPL-0889'],
 ['drawerOpen','DepartmentFormDrawer','APPEND',['openCreate','openEdit','saveDepartment']],
 ['moveOpen','FormDialog','APPEND',['openMove','closeMove','enterMoveConfirmation']],['moveParentId','el-select','PPL-0982',['openMove','enterMoveConfirmation','confirmMove']],['moveDate','el-date-picker','PPL-0985',['openMove','enterMoveConfirmation','confirmMove']],
 ['headcountOpen','FormDialog','APPEND',['openHeadcount','submitHeadcount']],['headcountLimit','el-input','PPL-0988',['openHeadcount','submitHeadcount']],['headcountDate','el-date-picker','PPL-0992',['openHeadcount','submitHeadcount']],
]);
// Employee management: person/employment/assignment/terms are business DTOs,
// not IAM account fields; each query/draft leaf has its own published unit.
group('frontend/src/modules/people/employees/components/EmployeeChangeList.vue',['openCreate','openEdit','submitDraftForm'],[
 ['draft.changeType','el-select','PPL-0485'],['draft.resource','el-select','PPL-0488'],['draft.recordId','el-input-number','PPL-0491'],
 ['draft.field','el-select','PPL-0494'],['draft.newValue','el-input','PPL-0497'],['draft.reason','el-input','PPL-0501'],
]);
group('frontend/src/modules/people/employees/components/EmployeeFileList.vue',['submitUpload','performUpload'],[
 ['uploadOpen','FormDialog','APPEND',['inline:uploadOpen = true','submitUpload']],['upload.category','el-select','PPL-0450'],['upload.retentionClass','el-select','PPL-0453'],
]);
group('frontend/src/modules/people/employees/components/EmployeeFilter.vue',['payload','query','reset'],[
 ['local.q','el-input','PPL-0093'],['local.asOf','el-date-picker','PPL-0097'],['local.orgUnitId','el-select','PPL-0101'],['local.includeArchived','el-checkbox','PPL-0105'],['local.status','el-select','PPL-0109'],
]);
group('frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue',['payload','validate','submit'],[
 ['draft.family_name','el-input','PPL-0167'],['draft.given_name','el-input','PPL-0170'],['draft.email','el-input','PPL-0173'],['draft.mobile','el-input','PPL-0176'],['draft.national_id','el-input','PPL-0179'],
 ['draft.employee_no','el-input','PPL-0182'],['draft.hire_date','el-date-picker','PPL-0186'],['draft.employment_type','el-select','PPL-0190'],
 ['draft.org_unit_id','DepartmentPicker','PPL-0193'],['draft.position_id','PositionPicker','PPL-0197'],['draft.manager_employment_id','EmployeePicker','PPL-0200'],['draft.valid_from','el-date-picker','PPL-0203'],
 ['draft.compensationPending','el-checkbox','PPL-0206'],['draft.salaryMinorYuan','el-input','PPL-0209',['minorUnitsOf','payload','validate','submit']],['draft.currency','el-input','PPL-0213'],['draft.work_location','el-input','PPL-0217'],['draft.work_schedule','el-input','PPL-0220'],['draft.effective_from','el-date-picker','PPL-0223'],
]);
group('frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue',['openMovement','onMovementCreated'],[
 ['movementOpen','MovementFormDrawer','APPEND'],
]);
group('frontend/src/modules/people/employees/pages/EmployeeListPage.vue',['openCreate','onCreated'],[
 ['createOpen','EmployeeCreateDrawer','APPEND'],['importsOpen','EmployeeImportDrawer','APPEND',['openImports','onImportCompleted']],['wizardOpen','ImportWizard','APPEND',['openWizard','onImportCompleted']],
]);
// Lifecycle: the two effectiveDate inputs and the two comment inputs are
// different physical models and retain separate original branch/command IDs.
group('frontend/src/modules/people/lifecycle/components/MovementFormDrawer.vue',['resetDraft','buildPayload','validateDateOrdering','submit'],[
 ['open','FormDrawer','PPL-1499',['close','resetDraft']],['draft.kind','el-select','PPL-1401'],
 ['draft.personLegalName','el-input','PPL-1407'],['draft.employeeNo','el-input','PPL-1410'],['draft.personEmail','el-input','PPL-1413'],
 ['draft.effectiveDate','BusinessDatePicker','PPL-1416',undefined,610],['draft.employmentType','el-select','PPL-1420'],['draft.managerEmploymentId','EmployeePicker','PPL-1426'],
 ['draft.workLocation','el-input','PPL-1429'],['draft.workSchedule','el-select','PPL-1432'],['draft.probationEndDate','BusinessDatePicker','PPL-1435'],
 ['draft.lastWorkingDate','BusinessDatePicker','PPL-1439'],['draft.effectiveDate','BusinessDatePicker','PPL-1443',undefined,672],['draft.comment','el-input','PPL-1447'],
 ['draft.managerAssignmentId','el-select','PPL-1456'],['draft.salaryMinor','el-input','PPL-1459'],['draft.salaryCurrency','el-input','PPL-1463'],['draft.salarySchemeCode','el-select','PPL-1466',['loadMovementSchemes','selectedSchemeLabel','buildPayload','submit']],
 ['draft.secondmentTo','BusinessDatePicker','PPL-1472'],['draft.terminationType','el-select','PPL-1476'],['draft.reasonCode','el-input','PPL-1479'],['draft.finalPayrollRequired','el-select','PPL-1482'],['draft.finalPayrollWaiverReason','el-input','PPL-1485'],['draft.reason','el-input','PPL-1488'],
]);
group('frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue',['updateChecklist'],[
 ['checklistReasons[task.id]','el-input','PPL-1645'],['comment','el-input','PPL-1648',['withdraw'],769],['comment','el-input','PPL-1651',['decide'],803],
]);
group('frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue',['hydrateFromRoute','syncRoute','loadRows','resetFiltersAndLoad'],[
 ['typeFilter','el-select','PPL-1504'],['statusFilter','el-select','PPL-1508'],['employeeFilter','el-select','PPL-1512'],['effectiveFrom','BusinessDatePicker','PPL-1516'],['effectiveTo','BusinessDatePicker','PPL-1520'],['search','el-input','PPL-1524'],
 ['drawerOpen','MovementFormDrawer','APPEND',['inline:drawerOpen = true','onDrawerCreated']],
]);
// Positions: lookup/query/create fields, grade boolean state, and one dynamic
// requirements model with three explicitly distinct logical field units.
group('frontend/src/modules/people/positions/components/PositionFormDrawer.vue',['hydrate','validateCreate','submit'],[
 ['open','FormDrawer','PPL-1112',['hydrate','submit']],['draft.code','el-input','PPL-1083'],['draft.title','el-input','PPL-1086'],['draft.orgUnitId','DepartmentPicker','PPL-1089'],['draft.grade','el-select','PPL-1092'],
 ['draft.headcountLimit','el-input','PPL-1095'],['draft.validFrom','el-date-picker','PPL-1099'],['draft.validTo','el-date-picker','PPL-1103'],
]);
group('frontend/src/modules/people/positions/components/PositionGradesPanel.vue',['resetDraft','openCreate','openEdit','validate','save'],[
 ['draft.code','el-input','PPL-1232'],['draft.name','el-input','PPL-1235'],['draft.level','el-input','PPL-1238'],['draft.active','el-switch','PPL-1242'],
]);
group('frontend/src/modules/people/positions/components/PositionRequirementsPanel.vue',['hydrateDraft','save'],[
 ['editorOpen','FormDrawer','APPEND',['inline:editorOpen = true','hydrateDraft','save']],
 ['row.value','el-input',['PPL-1272','PPL-1276','PPL-1280'],undefined,257],['effectiveFrom','BusinessDatePicker','PPL-1284'],
]);
group('frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue',['currentQuery','applyServerFilters','resetFilters','loadWorkspace'],[
 ['qInput','el-input','PPL-1114'],['asOfInput','el-date-picker','PPL-1118'],['statusFilter','el-select','PPL-1122'],['orgUnitFilter','el-select','PPL-1126'],['sort','el-select','PPL-1130'],
 ['drawerOpen','PositionFormDrawer','APPEND',['openCreate','openEdit','savePosition']],['importOpen','ImportWizard','APPEND',['inline:importOpen = true']],
]);
const unique=new Set(),ids=new Set(child.units.map(u=>u.local_id)),caseIds=new Set(child.cases.map(c=>c.local_id));assert.equal(ids.size,child.units.length);assert.equal(caseIds.size,child.cases.length);for(const c of child.cases)assert(ids.has(c.unit_local_id)&&c.status==='NOT_TESTED');
for(const s of reviewed.slots){const k=[s.source_path,s.line,s.column,s.tag].join('|');assert(!unique.has(k));unique.add(k);for(const r of [...s.definition_refs,...s.caller_refs])assert(r.start_line>=1&&r.end_line>=r.start_line&&r.end_line<=lines(r.path).length+1);}
assert.deepStrictEqual(child.units.slice(0,originalUnits.length),originalUnits);assert.deepStrictEqual(child.cases.slice(0,originalCases.length),originalCases);
for(const old of originalSlots){const current=reviewed.slots.find(s=>s.source_path===old.source_path&&s.line===old.line&&s.column===old.column&&s.tag===old.tag);assert(current);for(const b of old.bindings_reviewed)assert(current.bindings_reviewed.some(v=>v.binding===b.binding&&v.unit_local_id===b.unit_local_id));}
const actualModels=catalog.slots.filter(s=>scopes.has(s.source_path)).flatMap(s=>Object.entries(s.props).filter(([k])=>k.startsWith('model:')).map(([directive,model])=>({s,directive,binding:'model:'+model}))),total=catalog.slots.filter(s=>scopes.has(s.source_path)).reduce((n,s)=>n+s.models.length,0),models=reviewed.slots.flatMap(s=>s.bindings_reviewed.filter(b=>b.binding.startsWith('model:')));
assert.equal(actualModels.length,total);const missing=actualModels.filter(({s,binding})=>!reviewed.slots.some(v=>v.source_path===s.source_path&&v.line===s.line&&v.column===s.column&&v.tag===s.tag&&v.bindings_reviewed.some(b=>b.binding===binding)));
const modelNodes=new Set(reviewed.slots.filter(s=>s.bindings_reviewed.some(b=>b.binding.startsWith('model:'))).map(s=>[s.source_path,s.line,s.column,s.tag].join('|'))),modelIds=new Set(models.map(b=>b.unit_local_id));
reviewed.slot_count=reviewed.slots.length;reviewed.model_closure_summary={reviewed_nodes:reviewed.slots.length,true_model_nodes:modelNodes.size,true_model_bindings:total-missing.length,independent_models:total-missing.length,independent_model_unit_ids:modelIds.size,reviewed_model_binding_records:models.length,total_true_model_directives:total,remaining_models:missing.length,model_unit_reuse:0,dynamic_cases:0};
child.summary.counts={...child.summary.counts,units:child.units.length,cases:child.cases.length,units_not_tested:child.units.length,cases_not_tested:child.cases.length};
fs.writeFileSync(BASE+'child-people-payroll.json',JSON.stringify(child,null,2)+'\n');fs.writeFileSync(BASE+'reviewed-slot-mappings-people.json',JSON.stringify(reviewed,null,2)+'\n');
console.log(JSON.stringify({counts:child.summary.counts,model_closure:reviewed.model_closure_summary,published_units_cases_and_bindings_preserved:true}));
