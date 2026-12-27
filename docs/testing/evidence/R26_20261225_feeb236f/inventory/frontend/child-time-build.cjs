const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = process.cwd();
const outDir = path.resolve(root, 'docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend');
if (!outDir.startsWith(path.resolve(root,'docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend'))) throw Error('unexpected evidence target');
const ts = require(require.resolve('typescript', {paths:[path.join(root,'frontend')]}));
function vuePackage(name) { const dir=fs.readdirSync(path.join(root,'node_modules/.pnpm')).find(x=>x.startsWith('@vue+'+name+'@')); return require(path.join(root,'node_modules/.pnpm',dir,'node_modules/@vue',name)); }
const sfc = vuePackage('compiler-sfc');
const dom = vuePackage('compiler-dom');
const target = path.join(outDir,'child-time-ast-reference.json');
const evidence = fs.existsSync(target) ? JSON.parse(fs.readFileSync(target,'utf8')) : null;
const readLedger = evidence ? Object.fromEntries(evidence.files.map(x=>[x.path,x.read_line_ranges])) : {};
function filesAt(dir) {return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?filesAt(path.join(dir,x.name)):[path.join(dir,x.name)]).sort();}
const files = [...filesAt(path.join(root,'frontend/src/modules/time')), ...filesAt(path.join(root,'frontend/src/modules/talent'))];
const rel = p=>path.relative(root,p).replaceAll('\\','/');
const line = (text,pos)=>text.slice(0,pos).split('\n').length;
const compact = s=>String(s??'').replace(/\s+/g,' ').trim();
const routeMap={attendance:'/attendance',leave:'/leave',overtime:'/overtime',travel:'/travel',recruiting:'/recruitment/candidates',performance:'/performance',training:'/training',talent:'/recruitment/candidates',workspaces:null};
const pageCaps={attendance:'time.attendance.read',leave:'time.leave.read',overtime:'time.overtime.read',travel:'time.travel.read',recruiting:'talent.candidate.read',performance:'performance.cycle.read',training:'training.program.read',talent:'talent.candidate.read'};
const roles={attendance:['HR_ADMIN','ATTENDANCE_SPECIALIST','LINE_MANAGER'],leave:['HR_ADMIN','ATTENDANCE_SPECIALIST','LINE_MANAGER'],overtime:['HR_ADMIN','ATTENDANCE_SPECIALIST','LINE_MANAGER'],travel:['HR_ADMIN','LINE_MANAGER','PAYROLL_ADMIN'],recruiting:['HR_ADMIN','RECRUITER','LINE_MANAGER'],performance:['HR_ADMIN','LINE_MANAGER'],training:['HR_ADMIN','TRAINING_ADMIN','LINE_MANAGER'],talent:['HR_ADMIN','RECRUITER','LINE_MANAGER']};
let id=0; const units=[]; const risks=[]; const models=[]; const fileRecords=[];
function add(ctx, kind, functionality, start,end, expected, extra={}) {
  const u={local_id:'TIME-'+String(++id).padStart(4,'0'),module:ctx.module,route:ctx.route,component:ctx.component,functionality,kind,source:[{path:ctx.path,start_line:start,end_line:end}],rule:extra.rule??ctx.rule,api:extra.api??ctx.api,entity:extra.entity??ctx.entity,applicable_roles:roles[ctx.module]??['以发布的角色/权限白名单为准，未核对实际角色分配'],permissions:[{layer:'page',code:pageCaps[ctx.module]??'以registry为准'},...(extra.permissions??ctx.permissions)],preconditions:extra.preconditions??['具有页面可见性且API能力/对象范围已由真实会话授权；使用合成业务对象'],expected,status:'NOT_TESTED',required_scenarios:extra.required_scenarios??[]};
  units.push(u); return u;
}
function apiCalls(node,sf) {
 const list=[]; function walk(n) {if(ts.isCallExpression(n)) { const cal=n.expression.getText(sf); const verb=(/resourceGet|\bget$|getJson|apiGet/.test(cal)?'GET':/resourcePost|postJson|apiPost|\bpost$/.test(cal)?'POST':/resourcePatch|patchJson|apiPatch|\bpatch$/.test(cal)?'PATCH':/resourcePut|\bput$/.test(cal)?'PUT':/resourceDelete|\bdelete$/.test(cal)?'DELETE':null); const a=n.arguments[0]; if(verb&&a) {let p=a.getText(sf).replace(/^['"`]|['"`]$/g,'').replace(/\$\{([^}]+)\}/g,'{$1}'); if(p.includes('/v1/')) list.push({method:verb,path:p});}}ts.forEachChild(n,walk);} walk(node); return [...new Map(list.map(x=>[x.method+x.path,x])).values()];
}
function capabilityCodes(text){return [...new Set([...text.matchAll(/['"]((?:time|talent|performance|training|workflow|file|platform|people|iam)\.[a-z0-9_.-]+)['"]/g)].map(x=>x[1]))];}
function nameKind(name,body){if(/load|fetch|get[A-Z]|list|query|search|refresh/.test(name))return 'query_or_refresh';if(/validate|valid|isRecord|integer|numberValue|parse|require|assert/.test(name))return 'validation';if(/save|submit|create|update|cancel|delete|approve|reject|withdraw|confirm|replay|publish|retire|settle|convert|import|export|record|complete|enroll|pay/i.test(name))return 'command';if(/key|fingerprint|cache|map|memo|token|snapshot|draft/i.test(name))return 'cache_or_idempotency';if(/can|permission|capability|allowed/i.test(name))return 'permission_or_visibility';if(/watch|onMounted|onUnmounted|onBefore|on[A-Z]/.test(name))return 'event';if(/label|format|normal|map|adapt|unwrap|page|range|date|time/i.test(name))return 'projection';return 'source_function';}
function scenarios(kind, label, source) {
 if(kind==='command'||kind==='button'||kind==='operation_entry')return ['success','server_failure','permission_denied','object_scope_denied',...(/submit|save|create|update|confirm|publish|approve|reject|提交|保存|通过|驳回|确认|发布/.test(label+source)?['duplicate_click_or_same_key_retry']:[])];
 if(kind==='query_or_refresh')return ['exact_filter','combined_filter','empty_result','server_failure','permission_denied',...(/page|页/.test(source)?['page_change']:[]),...(/reset|clear|重置/.test(label+source)?['reset']:[])];
 if(kind==='form_field')return ['normal','empty',...(/number|date|time|min|max|length|Picker|小时|分钟|金额|日期|时间|days/i.test(source+label)?['boundary']:[]),...(/text|textarea|reason|name|purpose|destination|comment|note|说明|原因|名称/.test(source+label)?['special_characters']:[]),'echo',...(/form|draft|model/i.test(source)?['save_projection']:[])];
 if(kind==='validation')return ['normal','empty','boundary','invalid_type'];
 if(kind==='permission_or_visibility')return ['authorized_visible','unauthorized_hidden_or_disabled','real_http_denial'];
 if(kind==='cache_or_idempotency')return ['same_payload_retry','changed_payload_new_key','close_reopen_reset'];
 if(kind==='projection'||kind==='display_field')return ['normal','empty','unknown_or_partial_projection'];
 if(kind==='event')return ['trigger_updates','unmount_or_close','rapid_change_stale_response'];
 return ['normal','empty_or_unavailable'];
}
for(const p of files) {
 const text=fs.readFileSync(p,'utf8'); const rp=rel(p); const parts=rp.split('/'); let module=parts[4]; module=rp.includes('/talent/')?(rp.includes('/recruiting/')?'recruiting':rp.includes('/performance/')?'performance':rp.includes('/training/')?'training':'talent'):parts[4];
 const component=path.basename(p); const route=/Requisition/.test(component)?'/recruitment/requests':/CandidateDetail/.test(component)?'/recruitment/candidates/:id':/PerformanceCycleDetail/.test(component)?'/performance/cycles/:id':routeMap[module];
 const ranges=readLedger[rp]??[]; const nlines=text.split('\n').length-(text.endsWith('\n')?1:0); const complete=ranges.length&&ranges[0][0]===1&&ranges[0][1]>=nlines;
 const classification=p.endsWith('README.md')?'module_documentation':p.endsWith('/index.ts')?'barrel_or_page_registry':p.endsWith('api.ts')?'handwritten_api_boundary':rp.includes('/pages/')&&nlines<30?'legacy_page_wrapper':rp.includes('/pages/')?'workspace_or_detail_page':p.endsWith('.vue')?'vue_component':'handwritten_shared_source';
 fileRecords.push({path:rp,sha256:crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),classification,reading_status:complete?'FULL_SOURCE_READ':ranges.length?'PARTIAL_SOURCE_READ':'AST_INVENTORIED_FULL_READ_PENDING',read_line_ranges:ranges,notes:[`总行数=${nlines}；AST只是初盘辅助，不等于完成逐行阅读。`, ...(p.includes('/overtime/components/Travel')?['旧overtime内travel入口，与独立travel模块需分别核对可达性。']:[])]});
 const ctx={path:rp,module,route,component,entity:module,rule:'AGENTS.md #10/#11/#13/#16/#20；docs/05-ui-guidelines.md；docs/06-workflows.md（审批与生效分离）；docs/07-business-rules.md。角色只是拟用测试角色，实际页面分配/原子能力须动态核对。',api:[],permissions:[]};
 if(p.endsWith('README.md')) {add(ctx,'module_documentation','模块入口与功能范围说明',1,nlines,'README与registry、实际路由/Tab一致；文档不作为真实集成成功证据。',{required_scenarios:['documentation_vs_runtime']});continue;}
 let scriptText=text, scriptOffset=0, template=null, styleModels=[];
 if(p.endsWith('.vue')) {
  const parsed=sfc.parse(text,{filename:rp}).descriptor; const script=parsed.scriptSetup??parsed.script; scriptText=script?.content??''; scriptOffset=script?.loc.start.offset??0; template=parsed.template;
  styleModels=parsed.styles.map(x=>({lines:[line(text,x.loc.start.offset),line(text,x.loc.end.offset)],text:compact(x.content)}));
 }
 const sf=ts.createSourceFile(rp,scriptText,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
 const allapis=apiCalls(sf,sf); ctx.api=allapis; const caps=capabilityCodes(scriptText);ctx.permissions=caps.map(code=>({layer:'source_reference',code}));
 const sourceModel={path:rp,module,route,line_count:nlines,imports:[],types:[],declarations:[],functions:[],template:[],styles:styleModels};
 function span(n){return [line(text,scriptOffset+n.getStart(sf)),line(text,scriptOffset+n.end)];}
 const top=sf.statements;
 for(const st of top) {
  const [a,b]=span(st);
  if(ts.isImportDeclaration(st)){sourceModel.imports.push(compact(st.getText(sf)));continue;}
  if(ts.isTypeAliasDeclaration(st)||ts.isInterfaceDeclaration(st)) {
   sourceModel.types.push({lines:[a,b],text:compact(st.getText(sf))});
   let holder=ts.isTypeAliasDeclaration(st)?st.type:st;
   const members=holder.members??[];
   for(const member of members)if(ts.isPropertySignature(member)&&member.name){const [c,d]=span(member); const name=member.name.getText(sf); const t=compact(member.type?.getText(sf));add(ctx,'contract_field',`${st.name.text}.${name}`,c,d,`源DTO字段类型为${t}${member.questionToken?'（可选）':'（必需）'}；归一化不得伪造业务状态、时间或金额，空/缺字段按实际转换路径处理。`,{required_scenarios:['normal','missing_or_null','invalid_type']});}
   continue;
  }
  if(ts.isFunctionDeclaration(st)&&st.name) {
   const name=st.name.text; const body=compact(st.getText(sf));sourceModel.functions.push({name,lines:[a,b],text:body});const kind=nameKind(name,body);
   add(ctx,kind,`${name}()`,a,b,`按${name}源码执行：${body.slice(0,950)}${body.length>950?'…（完整源码模型见辅助脚本输出；执行需核对所有分支）':''}`,{api:apiCalls(st,sf),required_scenarios:scenarios(kind,name,body)});
   function nested(n){if(ts.isIfStatement(n)){const [c,d]=span(n); const condition=compact(n.expression.getText(sf));const k=/permission|capabil|\.can|allowed|can[A-Z]/i.test(condition)?'permission_or_visibility':/throw|errors|Error|valid|return null|return false/.test(n.thenStatement.getText(sf))?'validation':'branch';add(ctx,k,`${name}: ${condition}`,c,d,`条件${condition}为真时只执行${compact(n.thenStatement.getText(sf)).slice(0,600)}；反向分支依源码，失败不得显示已成功。`,{required_scenarios:scenarios(k,name,condition)});}ts.forEachChild(n,nested);} if(st.body)nested(st.body);
   continue;
  }
  const body=compact(st.getText(sf)); sourceModel.declarations.push({lines:[a,b],text:body});
  if(ts.isVariableStatement(st))for(const decl of st.declarationList.declarations){const [c,d]=span(decl);const name=compact(decl.name.getText(sf));const init=compact(decl.initializer?.getText(sf));const kind=nameKind(name,init);if(ts.isArrowFunction(decl.initializer)||ts.isFunctionExpression(decl.initializer)){sourceModel.functions.push({name,lines:[c,d],text:compact(decl.getText(sf))});add(ctx,kind,`${name}()`,c,d,`按源码${compact(decl.getText(sf)).slice(0,950)}`,{api:apiCalls(decl,sf),required_scenarios:scenarios(kind,name,init)});}else if(/computed|reactive|ref\(|Map|Set|stable|key|can|permission|tabs|PAGE_COMPONENTS/.test(name+init)){add(ctx,kind==='source_function'?'state_or_config':kind,`${name} 状态/配置`,c,d,`初始值/派生规则：${init.slice(0,800)}；页面关闭、筛选变更和权限变更后的生命周期按源码，不混淆管理actor与受管subject。`,{required_scenarios:scenarios(kind,name,init)});}}
  if(ts.isExpressionStatement(st)&&ts.isCallExpression(st.expression)){const name=compact(st.expression.expression.getText(sf));add(ctx,/watch|onMounted|onUnmounted|onBefore/.test(name)?'event':'source_configuration',`${name} 注册/执行`,a,b,`源码${body.slice(0,1200)}；事件与异步请求失败不产生伪成功。`,{required_scenarios:['trigger_updates','rapid_change_stale_response','unmount_or_close']});}
 }
 if(template){
  const ast=dom.baseParse(template.content);const offset=template.loc.start.offset;
  function tsSpan(node){return [line(text,offset+node.loc.start.offset),line(text,offset+node.loc.end.offset)];}
  function attrs(n){return (n.props??[]).map(x=>({type:x.type,name:x.name,arg:x.arg?.content,value:x.value?.content??x.exp?.content??null,lines:tsSpan(x)}));}
  function txt(n){return (n.children??[]).map(c=>c.type===2?compact(c.content):c.type===5?`{{${c.content.content}}}`:c.type===1?txt(c):'').join(' ').trim();}
  function walk(n, inherited=[], labels=[]){
   if(n.type===1){const ps=attrs(n);const labelAttr=ps.find(x=>x.name==='label'&&x.type===6)?.value;const titleAttr=ps.find(x=>x.name==='title'&&x.type===6)?.value;const newLabels=[...labels,...(labelAttr||titleAttr?[labelAttr??titleAttr]:[])];const conds=ps.filter(x=>['if','show','else-if'].includes(x.name)).map(x=>x.value??'');const conditions=[...inherited,...conds];const [a,b]=tsSpan(n);const label=txt(n)||ps.find(x=>['label','aria-label','title','name','placeholder'].includes(x.name))?.value||n.tag;const atom={tag:n.tag,lines:[a,b],props:ps,text:label.slice(0,320),conditions};sourceModel.template.push(atom);
    for(const p of ps){const [c,d]=p.lines;if(p.name==='model'){const name=p.value??p.arg??'';const fieldLabel=newLabels.at(-1)??ps.find(x=>['placeholder','aria-label','label'].includes(x.name))?.value??name;add(ctx,'form_field',`${fieldLabel} [${name}]`,c,d,`控件${n.tag}双向绑定${name}；${ps.filter(x=>['type','min','max','minlength','maxlength','required','disabled','clearable','value-format','format','step','precision'].includes(x.name)||x.arg&&['min','max','disabled','clearable'].includes(x.arg)).map(x=>x.name+':'+x.arg+'='+x.value).join('，')||'未在控件声明额外约束'}；显示/可用条件${conditions.join(' && ')||'继承页面授权'}。提交字段与受管对象从实际提交函数核对。`,{required_scenarios:scenarios('form_field',fieldLabel,JSON.stringify(ps))});}
     if(p.name==='on'){const event=p.arg??'';const handler=p.value??'';add(ctx,'event',`${n.tag} @${event} → ${handler}`,c,d,`事件${event}调用${handler}；条件${conditions.join(' && ')||'继承页面授权'}；需核对emit与父组件监听匹配。`,{required_scenarios:['trigger_updates','disabled_does_not_execute','server_failure']});}
     if(['if','show','else-if'].includes(p.name)||p.name==='bind'&&['disabled','loading'].includes(p.arg??'')){const k=/can|permission|capabil|allowed/.test(p.value??'')?'permission_or_visibility':'conditional_state';add(ctx,k,`${n.tag} ${p.name}${p.arg?':'+p.arg:''}=${p.value}`,c,d,`条件${p.value}驱动${p.name==='show'?'显示隐藏':p.arg==='disabled'?'禁用':p.arg==='loading'?'加载反馈':'条件渲染'}；UI门禁不是服务端授权证据；${label.slice(0,100)}。`,{required_scenarios:scenarios(k,label,p.value??'')});}}
    if(/^(?:ElButton|el-button|button|a|RouterLink|router-link)$/.test(n.tag)){const handler=ps.find(x=>x.name==='on'&&x.arg==='click')?.value;const href=ps.find(x=>['href','to'].includes(x.name)||['href','to'].includes(x.arg??''))?.value;add(ctx,handler||href?'button':'unbound_or_placeholder_entry',`${label.slice(0,150)} ${handler?'→ '+handler:href?'→ '+href:'（未声明click/to/href）'}`,a,b,`入口${n.tag}；显示条件${conditions.join(' && ')||'页面授权'}；${handler?'点击执行'+handler:href?'导航目标'+href:'需核对是否提交表单、嵌套处理或纯占位，不假定成功'}。成功后仅据真实响应提示，失败保留可恢复路径。`,{required_scenarios:scenarios('button',label,handler??href??'')});}
    if(/Column$|-column$/.test(n.tag)||/^(?:th|dt)$/.test(n.tag)){const prop=ps.find(x=>x.name==='prop'||x.arg==='prop')?.value;add(ctx,'display_field',`${labelAttr??label.slice(0,100)} ${prop?'['+prop+']':''}`,a,b,`展示来源${prop??'slot/interpolation'}；空值、未知状态、权限字段天花板与公司时区转换按源码，双状态不得合并为审批成功即生效。`,{required_scenarios:['normal','empty','unknown_or_partial_projection']});}
    if(/TabPane|-tab-pane/.test(n.tag)){add(ctx,'tab_entry',`${labelAttr??label.slice(0,80)} Tab`,a,b,`按${ps.map(x=>x.name+'='+x.value).join(',')}挂载Tab；显示门禁${conditions.join(' && ')||'父级统一'}；切换只加载获授权数据，无SELF业务入口。`,{required_scenarios:['select_tab','permission_denied','lazy_load_or_refresh']});}
    if(/State$/.test(n.tag)||['LoadingState','EmptyState','ErrorState'].includes(n.tag)){add(ctx,'feedback_state',`${n.tag} ${label.slice(0,100)}`,a,b,`条件${conditions.join(' && ')||'父组件控制'}；错误/空/加载分别展示，重试事件需绑定且不能伪造成功。`,{required_scenarios:['loading','empty_result','server_failure','retry']});}
    for(const child of n.children??[])walk(child,conditions,newLabels);
   }else if(n.type===5){const [a,b]=tsSpan(n);add(ctx,'display_field',`回显 {{${n.content.content}}}`,a,b,`回显表达式${n.content.content}；继承条件${inherited.join(' && ')||'页面授权'}；不得泄露权限字段或把未知投影补成有效状态。`,{required_scenarios:['normal','empty','unknown_or_partial_projection']});}else for(const child of n.children??[])walk(child,inherited,labels);
  }walk(ast);
 }
 if(p.endsWith('index.ts'))add(ctx,'route_or_export','组件/模块索引导出与懒加载映射',1,nlines,'index导出的工作台/详情应与registry和pageComponents一一匹配，旧包装不能形成第二授权路径。',{required_scenarios:['route_resolution','legacy_wrapper_parity']});
 models.push(sourceModel);
}
const counts={files:fileRecords.length,full_source_read:fileRecords.filter(x=>x.reading_status==='FULL_SOURCE_READ').length,partial_source_read:fileRecords.filter(x=>x.reading_status==='PARTIAL_SOURCE_READ').length,full_read_pending:fileRecords.filter(x=>x.reading_status==='AST_INVENTORIED_FULL_READ_PENDING').length,units:units.length,cases:0,risks:risks.length,units_by_module:{},units_by_kind:{}};
for(const u of units){counts.units_by_module[u.module]=(counts.units_by_module[u.module]??0)+1;counts.units_by_kind[u.kind]=(counts.units_by_kind[u.kind]??0)+1;}
const result={scope:{paths:['frontend/src/modules/time/**','frontend/src/modules/talent/**'],head:'190ee518fa6a6a109241bcc2c8033b7f05e0a0c4',runtime_deployment:'feeb236f',mode:'READ_ONLY_STATIC_STAGE_INVENTORY',constraints:['不改业务源码/数据库/权限','不使用浏览器','不采信历史PASS','不输出真实凭证或PII','唯一产物child-time.json及同目录child-time-*辅助脚本'],stage:'AST全量初盘；手工全文阅读进行中；不可当作已完成审计'},files:fileRecords,units,cases:[],risks,summary:{counts,possible_omissions:['AST只是列出结构；未全文阅读文件中的闭包内部校验、watch竞态、缓存失效、跨组件emit/props与真实HTTP权限尚须人工完整核对。','适用角色尚未与RoleTemplateCatalog实际发布分配逐条核对，不等于已授予权限。'],dynamic_completion:{status:'NOT_TESTED',browser:'禁止使用，未执行',api:'未执行真实HTTP',database:'禁止变更，未查询DB',pending:['所有单元真实浏览器/HTTP正反例','actor-subject分离','UTC到公司时区与DST边界','申请状态/生效状态闭环','原子能力、页面可见性、menu_visible、数据范围与字段天花板','审批/考勤/余额/费用/工资及招聘转员工/绩效奖金/培训完成的下游一致性']}}};
fs.mkdirSync(outDir,{recursive:true}); fs.writeFileSync(target,JSON.stringify(result,null,2)+'\n');
if(process.argv.includes('--model')) { const wanted=process.argv[process.argv.indexOf('--model')+1]; const picked=models.filter(x=>!wanted||x.path.includes(wanted)); for(const m of picked)process.stdout.write(JSON.stringify(m)+'\n'); } else process.stdout.write(JSON.stringify(counts,null,2)+'\n');
