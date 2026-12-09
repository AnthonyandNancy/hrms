'use strict';
// Offline join of the recorded, sanitized evidence. No HTTP, database or browser calls.
// Usage: node iam-live-crosswalk-build.cjs [--check | --refresh]
const fs = require('fs');
const assert = require('node:assert/strict');
const {resolve} = require('node:path');
const {execFileSync} = require('node:child_process');
const base = 'f75f088e43251a6ac4fbe4cf64c8c599081c5391';
const dir = __dirname;
const repo = resolve(dir, '../../../..');
const reportPath = 'docs/testing/后台管理系统全量测试与缺陷审计报告.md';
const report = fs.readFileSync(resolve(repo,reportPath),'utf8').replace(/\r\n/g,'\n');
const chapter = report.slice(report.indexOf('## 26. 2026-12-09 ')).split(/^## 27[. ]/m)[0];
assert(chapter.includes(base) && chapter.includes('### 26.16 '));
const fromGit = f => JSON.parse(execFileSync('git',['show',base+':'+f],{cwd:repo,encoding:'utf8',maxBuffer:4194304}));
const read = f => fs.readFileSync(resolve(dir,f),'utf8');
const json = f => JSON.parse(read(f+'.json'));
const pRows = csvRead('iam-matrix-pages.csv');
const aRows = csvRead('iam-matrix-actions.csv');
const cat = json('iam-matrix-db-catalog');
const demo = json('iam-matrix-db-demo');
const matrixSource = read('role-publication-inventory.jsonl').trim().split(/\r?\n/).map(JSON.parse);
const roleCodes = matrixSource.map(r=>r.role);
const actorKeys = ['demo.admin','demo.hr','demo.manager','demo.employee'];
const staticActors = new Map([['demo.admin','SUPER_ADMIN'],...actorKeys.slice(1).map(a=>[a,a])]);
const roleBrowser = new Map(json('role-browser-live').results.map(r=>[r.actor,r]));
const childPath = '/system/pages/:pageCode/permissions';
const loginPath = '/login';
const NO = 'NOT_TESTED';
const check = process.argv.slice(2).includes('--check');
const refresh = process.argv.slice(2).includes('--refresh');
assert(!(check && refresh));
const output = {};
const uniq = x => [...new Set(x)];
const listed = x => x ? x.split('|') : [];
const key = (a,p) => a+'~'+p;
const pad2 = n => String(n).padStart(2,'0');
const actorRole = a=>a==='demo.admin'?'SUPER_ADMIN（报告归属；仅对照）':roleBrowser.has(a)
  ? roleBrowser.get(a).permissions.roles.map(r=>r.code).sort().join('|') || '(无角色)' : '';
function csvRead(file) {
  const lines = read(file).trimEnd().split(/\r?\n/);
  const parse = l => {
    const parts = [...l.matchAll(/"((?:[^"]|"")*)"(?=,|$)/g)];
    assert.equal(parts.map(m=>m[0]).join(','),l,file);
    return parts.map(m=>m[1].replace(/""/g,'"'));
  };
  const header = parse(lines.shift());
  return lines.map(l=>{
    const row = parse(l); assert.equal(row.length,header.length,file);
    return Object.fromEntries(header.map((h,i)=>[h,row[i]]));
  });
}
function csvWrite(file,headers,items) {
  const line = row => row.map(v=>{
    const s=String(v??''); assert(!/[\r\n]/.test(s),file);
    return '"'+s.replace(/"/g,'""')+'"';
  }).join(',');
  output[file] = [line(headers),...items.map(o=>line(headers.map(h=>o[h])))].join('\n')+'\n';
}
function subset(ref,section) {
  assert(chapter.includes('### '+section+' '),section);
  for (const f of ref.split('|')) assert(fs.statSync(resolve(dir,f)).isFile(),f);
}
const caseRows = [];
const pageReadClaims = new Map();
const pageClaims = new Map();
function addClaim(map,id,claim) {
  if (!map.has(id)) map.set(id,[]);
  map.get(id).push(claim);
}
function c(id, actor, path, via, section, evidence, status, layer, claim, boundary, obs={}) {
  assert(!caseRows.some(x=>x.case_id===id&&x.actor===actor),id+' duplicate');
  subset(evidence,section);
  if (section!=='26.17' && !/^LIVE-WS-\d\d$/.test(id)) assert(chapter.includes(id) ||
    /^LIVE-(?:RPT-002|WF-00[245]|NOTICE-002|SET-002|ADM-00[3467])$/.test(id),id);
  caseRows.push({case_id:id,actor,identity_reference:actorRole(actor),channel:via,report_section:section,route_template:path,
    source_files:evidence,recorded_result:status,assertion_layer:layer,observed_assertion:claim,not_inferred:boundary});
  if (actorKeys.includes(actor) && path) {
    const k = key(actor,path);
    if (obs.page) addClaim(pageClaims,k,{id,status:obs.page});
    if (obs.read) addClaim(pageReadClaims,k,{id,status:obs.read});
  }
}
const ADMIN='demo.admin', HR='demo.hr', MAN='demo.manager', EMP='demo.employee', ANON='匿名';
const CH='独立 Chromium（非 MCP）', MCP='Playwright MCP', ISO='既有隔离 SQLite';
const GOV=CH+'（治理批次单项后端匹配；另有部署 SPA 基线）';
const R='role-browser-live.json', D='auth-dashboard.json', P='browser-preflight.json';
const G='governance-readonly-first.json', GT='governance-readonly-targeted.json', GA='governance-aggregate-read-only.json';
const WS='live-workspaces-observed.json', PC='mcp-people-workspaces.json';
const S='LIMITED_PASS', F='FAIL', N=NO, B='PENDING';
const RO='非授权执行，不验证写入、越界或字段分级';
const protRead='AUTHORIZED_READ_SAMPLE';
const emptyRead='EMPTY_READ_SAMPLE';
const pv='RENDERED_SAMPLE';
const adminPath=(id,path,section,e,status,layer,claim,boundary,obs)=>c(id,ADMIN,path,MCP,section,e,status,layer,claim,boundary,obs);
const role=(id,actor,path,status,layer,claim,boundary,obs,e=R)=>c(id,actor,path,CH,'26.10',e,status,layer,claim,boundary,obs);
assert.equal(cat.baseline,base);
assert.equal(demo.baseline,base);
assert.equal(pRows.length,646);
assert.equal(aRows.length,208);
assert.equal(new Set(aRows.map(a=>a.action_key)).size,208);
assert.equal(roleCodes.length,14);
assert.equal(matrixSource.reduce((s,r)=>s+r.grants.length,0),430);
assert.equal(matrixSource.reduce((s,r)=>s+r.legacyRolePageRelations.length,0),181);

c('LIVE-ENV-001','环境','',MCP,'26.4',P,S,'环境','健康就绪及版本一致','不是角色登录或 API 权限');
c('LIVE-AUTH-001',ANON,'/dashboard',MCP,'26.4',D,S,'匿名路由','保护页进入登录且保留返回地址','未访问任何账号业务数据');
c('LIVE-AUTH-002',ANON,loginPath,MCP,'26.4',P,S,'输入','空表单字段提示，未发登录 POST','不验证账号策略');
c('LIVE-AUTH-003',ANON,loginPath,MCP,'26.4',D,S,'认证','单次合成无效登录被拒，中文提示','不验证批量或其他凭据');
adminPath('LIVE-AUTH-004','/dashboard','26.4',D,S,'登录与页面','超管正常登录，权限请求成功，渲染看板','不代表其他角色',{page:pv});
adminPath('LIVE-DASH-001','/dashboard','26.4',D+'|db-aggregate.json',S,'读取对账','当日在职/试用期界面、API、聚合为 18/1','非行级字段政策',{read:protRead});
adminPath('LIVE-DASH-002','/dashboard','26.4',D,S,'业务日','修改草稿不读；提交非默认日后范围内为 0','范围内 0 不等于全公司历史为 0',{read:'EMPTY_AUTH_DATE_SAMPLE'});
adminPath('LIVE-DASH-003','/dashboard','26.4','BUG-0025-dashboard-drilldown.json|dashboard-authorized-date-retest.json',F,'日期传递','非默认业务日下钻到员工表被替换','BUG-0025；不是授权绕过',{read:'DRILLDOWN_DATE_FAIL'});
adminPath('LIVE-DASH-004','/dashboard','26.4','BUG-0025-dashboard-drilldown.json',F,'筛选传递','试用期下钻返回未按指标筛选的员工表','同 BUG-0025；无导出执行',{read:'DRILLDOWN_FILTER_FAIL'});

const empFirst='employee-list-cases.json', empDate='employee-list-retest.json', empMore='employee-department-pagination-retest.json';
for (const [id,f,reason,result] of [
  ['001',empFirst,'默认业务日 API/UI 18，匹配有效未归档聚合',protRead],
  ['002',empFirst,'工号去空格后 1 行且匹配',protRead],
  ['003',empFirst,'已知合成前缀 6 行，集合一致',protRead],
  ['004',empFirst,'无匹配查询返回 0，正确空态',emptyRead],
  ['005',empFirst,'纯空格等同不传 q，恢复 18',protRead],
  ['006A',empDate+'|employee-date-aggregate.json','低于绑定生效日的正常日期提交查询得到 403','AUTH_START_DENIAL_SAMPLE'],
  ['006B',empDate+'|employee-date-aggregate.json','授权期内非默认日 18，与聚合一致',protRead],
  ['007',empDate,'切换含归档参数及重置；没有实际归档样本',protRead],
  ['008',empDate,'每页 10，10+8，集合完整不重叠',protRead],
  ['009',empFirst,'从可见名册进入同一任职详情，API 200',protRead],
  ['010',empMore,'部门筛选 7，API/UI/MySQL 一致；叠加查询为零，重置 18',protRead],
  ['011',empMore,'第 2 页筛选回第 1 页，唯一匹配行',protRead],
]) {
  const detail=id==='009';
  adminPath('LIVE-EMP-'+id,detail?'/hr/employees/:id':'/hr/employees','26.7',f,S,detail?'对象一致身份':'读取/筛选/有效期',
    reason,'只限超管样本；未验证所有锚点、字段或归档历史',{page:detail?pv:id==='001'?pv:undefined,read:result,dom:id==='001'||detail});
}
const [hr,manager,employee]=[HR,MAN,EMP].map(a=>roleBrowser.get(a));
assert.deepEqual(hr.permissions.roles.map(r=>r.code).sort(),['ATTENDANCE_SPECIALIST','AUDITOR','HR_ADMIN']);
assert.deepEqual(manager.permissions.roles.map(r=>r.code),['LINE_MANAGER']);
assert.equal(employee.permissions.roles.length,0);
assert.equal(hr.permissions.activeCount,32); assert.equal(manager.permissions.activeCount,16); assert.equal(employee.permissions.activeCount,0);
assert.equal(hr.employeeList.total,18); assert.equal(manager.employeeList.total,4);
assert.equal(hr.employeeDetail.http,500); assert.equal(manager.employeeDetail.http,200); assert.equal(manager.employeeDetail.sameAsVisibleRow,true);
assert.equal(hr.deniedPage.protectedPageApiCount,0); assert.equal(manager.deniedPage.protectedPageApiCount,0);
assert.equal(employee.deniedPage.protectedPageApiCount,0);
assert.equal(employee.landing,'/forbidden');
role('LIVE-IAM-001',HR,'/hr/employees',S,'投影/菜单/读取','混合角色账户；真实员工导航和列表 18，与公司聚合一致','不是纯 HR_ADMIN；无字段脱敏或写入',{page:pv,read:protRead},R+'|iam-matrix-db-demo.json|db-aggregate.json');
role('LIVE-IAM-002',HR,'/system/roles',S,'正常路由拒绝及异页控件','角色页 PAGE_NOT_GRANTED，未发角色读；员工列表四个采样控件无可见实例','未访问被拒的业务 API 或执行隐藏动作',{page:'FRONTEND_DENIAL_SAMPLE'});
role('LIVE-IAM-003',HR,'/hr/employees/:id',F,'详情业务读取','名册合法行进入详情；到路由后 employees.show 500 / SQLSTATE 42S22','BUG-0027；不是页面拒绝或字段泄露',{page:'ROUTED_BUSINESS_READ_FAILED',read:'AUTHORIZED_ROW_READ_FAIL'},R+'|employee-detail-server-log.json');
role('LIVE-IAM-004',MAN,'/hr/employees',S,'投影/菜单/读取及控件','LINE_MANAGER；名册 4，与已核对直属样本一致；四个采样控件无可见实例','不证明其他组织、时间或对象全量边界',{page:pv,read:protRead},R+'|iam-matrix-db-demo.json');
role('LIVE-IAM-005',MAN,'/hr/employees/:id',S,'对象及异页拒绝','详情 200，同名册行；角色管理正常路由被拒无业务读','单个合法对象；字段只采样存在性，未测掩码',{page:pv,read:protRead});
for (const a of [HR,MAN]) role('LIVE-IAM-006',a,'/account',S,'账号只读与本会话退出','自身资料和改密入口可见；正常退出后重访 /me 401 与回跳','未改密、未改 MFA、未撤销其他会话',{page:pv,read:'OWN_PROFILE_SAMPLE'});
role('LIVE-IAM-007',EMP,'/hr/employees',S,'无角色、路由和菜单','登录成功、0 个活动页面、落 /forbidden、无业务菜单；员工页 PAGE_NOT_GRANTED 且无业务读','不是名册 API 403；补偿 logout 200，无完整重访 401',{page:'FRONTEND_DENIAL_SAMPLE'});
role('LIVE-IAM-008',EMP,'/account',N,'账号安全功能','无 /account 投影；资料等待超时，控件和账号安全接口没有得到验证','固有 IAM SELF 不等于业务权限；不记账号安全 PASS/FAIL');
role('LIVE-IAM-009','多角色夹具','',N,'对象/字段/角色','暂缺纯角色、无任职管理人、时效、P0–P3 实际掩码对照','不复制已有子样本到全体角色',{},R+'|iam-matrix-summary.md');
addClaim(pageClaims,key(MAN,'/system/roles'),{id:'LIVE-IAM-005',status:'FRONTEND_DENIAL_SAMPLE'});
for (const a of [HR,MAN]) addClaim(pageClaims,key(a,'/dashboard'),{id:a===HR?'LIVE-IAM-001':'LIVE-IAM-004',status:'LANDING_URL_ONLY'});
addClaim(pageClaims,key(EMP,'/forbidden'),{id:'LIVE-IAM-007',status:'LANDING_AND_DENIAL_TARGET'});

const posEv = {baseline:'position-db-before.json|position-form-negative.json',create:'position-create-response.json|position-db-created.json',
  edit:'position-edit-disable.json',end:'position-reenable-final-disable.json|position-db-final.json'};
for (const [id,e,status,layer,claim,boundary] of [
  ['001',posEv.baseline,S,'名册初读','初始业务日、0 行、空态一致','非空列表尚未创建'],
  ['002',posEv.baseline,S,'表单','空编码和名称的本地校验；无变更请求','未命中 API'],
  ['003',posEv.baseline,S,'表单','负数编制提示；无变更请求','未命中 API'],
  ['004',posEv.baseline,S,'表单','起止同日提示；无变更请求','未命中 API'],
  ['005',posEv.baseline,S,'取消','关表单并保持空态；无变更请求','不等于创建'],
  ['006',posEv.create,F,'变更结果','新建实际 201 且持久 ACTIVE；响应/创建审计缺状态','BUG-0028；不能算动作契约通过'],
  ['007',posEv.edit,S,'变更结果','编辑唯一合成行，PATCH 200，API/UI/持久对照','只限该样本'],
  ['008',posEv.edit,S,'取消','取消停用，无 PATCH，状态仍启用','不作为 API 命令'],
  ['009',posEv.edit,S,'状态变更','零任命合成岗位停用，审计 ACTIVE→DISABLED','未测试有任命约束'],
  ['010',posEv.end,S,'状态变更','启用后整页读取仍 ACTIVE，有状态审计','非全生命周期'],
  ['011',posEv.end,S,'查询','启用=1、停用=0，重置去掉 q/status','不证明其他角色或分页'],
  ['012',posEv.end,S,'状态变更及善后','最终停用，历史保留、零任命','并非硬删除'],
  ['013',posEv.end,N,'业务命令','未测有任命停用、重复编码、职级/编制/导入','不可从无任命样本外推']
]) adminPath('LIVE-POS-'+id,'/hr/positions','26.11',e,status,layer,claim,boundary,
  {page:id==='001'?pv:undefined,read:id==='001'?emptyRead:id==='011'?protRead:undefined});

const org = json('mcp-people-workspaces'); assert.equal(org.actor,ADMIN);
for (const [id,path,layer,claim,result] of [
  ['DEPT-001','/hr/departments','读取','部门 8、树 8、选定部门成员 1',protRead],
  ['DEPT-002','/hr/departments','读取','列表态 8 行与投影一致',protRead],
  ['DEPT-003','/hr/departments','前端过滤','本地树过滤至空并重置，API 保持 8',protRead],
  ['DEPT-004','/hr/departments','读取','编制只读 1 条，与同一组织展示一致',protRead],
  ['CON-001','/hr/contracts','读取/控件','默认合同空态，新建入口可见未打开',emptyRead],
  ['CON-002','/hr/contracts','过滤','q 提交和复位，空态一致',emptyRead],
  ['CON-003','/hr/contracts','读取','到期标签默认 60 天，空态正确',emptyRead],
  ['CON-004','/hr/contracts','过滤','明确提交 7 天，返回 0，与界面一致',emptyRead],
  ['CON-005','/hr/contracts','读取','模板独立空态，返回 0',emptyRead],
  ['MOVE-001','/hr/movements','读取','台账 1，日和页匹配',protRead],
  ['MOVE-002','/hr/movements','过滤','q 去空格提交后 0，正确空态',emptyRead],
  ['MOVE-003','/hr/movements','过滤','重置去掉 q，恢复 1',protRead],
]) {
  assert(org.steps.some(s=>s.id==='LIVE-'+id));
  adminPath('LIVE-'+id,path,'26.12',PC,S,layer,claim,RO,{page:id.endsWith('001')?pv:undefined,read:result});
}
c('LIVE-ARCHIVE-001','未部署夹具','/hr/employees','未运行','26.12','workflow-gaps-and-archive.md|isolated-people-archive.log',B,'时点流程','未在当前部署执行归档与恢复','SQLite 隔离通过不作实机授权证据');

const govData = new Map(['first','retest','final','targeted','filter-retest'].map(n=>['governance-readonly-'+n+'.json',json('governance-readonly-'+n)]));
const controlCases = [];
function gov(id,path,file,raw,sec,status,layer,claim,boundary,obs,extra=''){
  const caseId='LIVE-'+id;
  const record=govData.get(file).observations.find(o=>o.id===caseId);
  assert.equal(record?.status,raw,caseId);
  c(caseId,ADMIN,path,GOV,sec,file+(extra?'|'+extra:''),status,layer,claim,boundary,obs);
  return record;
}
const GF='governance-readonly-final.json', GR='governance-readonly-retest.json';
const gov14=(id,path,file,raw,status,layer,claim,boundary,obs,extra)=>gov(id,path,file,raw,'26.14',status,layer,claim,boundary,obs,extra);
const gov16=(id,path,status,layer,claim,boundary,obs,extra)=>gov(id,path,GT,status===F?'FAIL':'PASS','26.16',status,layer,claim,boundary,obs,extra);
gov14('BASE-001','/workspace',G,'PASS',S,'读取/隐藏页','工作台主体、日期与 20 项快捷链接相符；正常直达','快捷链接不是侧栏或独立业务许可',{page:pv,read:protRead});
const anon404 = json('mcp-governance-reporting').steps.find(s=>s.id==='LIVE-BASE-002');
assert.equal(anon404.status,'PASS'); assert.equal(anon404.redirect,'/not-found');
c('LIVE-BASE-002',ANON,'/not-found',MCP,'26.14','mcp-governance-reporting.json',S,'公开终止路由','不存在路径到 404 页面','同文件其余未进入认证区；不给超管路由或治理动作信用');
gov14('RPT-001','/reports',G,'PASS',S,'目录读取','7 条报表定义、选择项与界面一致','未运行报表、未下载、无范围/字段样本',{page:pv,read:protRead});
gov14('RPT-002','/reports',G,'PASS',S,'选中态','目录选择保存在 URL 和重访，尚未运行','没有 report_runs 业务结果');
for(const [id,claim] of [['001','默认案例与待办两次读取及空态'],['002','采样页签读取与空态'],['004','采样页签读取与空态'],['005','采样页签读取与空态']]) {
  gov14('WF-'+id,'/workflow',G,'PASS',S,'读取/页签',claim,'无真实 CASE 决定或状态转换',{page:id==='001'?pv:undefined,read:emptyRead});
}
gov14('WF-003','/workflow/cases/:id',G,'BLOCKED',B,'详情','无可打开工作流案例','借调任职详情不是工作流案例；等待可归属夹具',{page:'PENDING_NO_CASE'});
for(const [id,path,claim] of [
  ['NOTICE-001','/notices','公告默认空态与接口一致'],
  ['NOTICE-002','/notices','回收分组空态和重置一致'],
  ['INBOX-001','/notifications','收件箱计数和空态相符']
]) gov14(id,path,G,'PASS',S,'读取',claim,'无公告/通知写入、送达或恢复',{page:id==='NOTICE-002'?undefined:pv,read:emptyRead});
gov14('SET-001','/system/settings',G,'PASS',S,'读取','公司时区、国家和币种相符',RO,{page:pv,read:protRead});
gov14('SET-002','/system/settings',G,'PASS',S,'开关展示','5 个开关均 false，未改','展示与入口是否执行不是同一事实',{read:protRead});
const newUser=gov14('ADM-001','/system/users',G,'PASS',S,'读取/控件','默认用户 7→7；新建控件可见','未点创建、未分配角色或授权',{page:pv,read:protRead});
assert.equal(newUser.newUserControl,true);
gov14('ADM-002','/system/users',GF,'FAIL',F,'筛选','关键词查询 7→0→重置仍 0→手清才 7','BUG-0030；同断言的多次运行只记一次',{read:'FILTER_RESET_FAIL'},'correlated-server-requests.json');
gov14('ADM-003','/system/roles',G,'PASS',S,'目录读取','14 角色及保护样本筛选','角色名被读不等于以该角色登录、绑定或发布',{page:pv,read:protRead});
gov14('ADM-004','/system/pages',G,'PASS',S,'目录读取','API 20/55，带上下文的 UI 树 31 行','只读治理目录，不是回放 55 节点权限',{page:pv,read:protRead});
gov14('ADM-005',childPath,GR,'PASS',S,'子路由及目录读取','系统页样本的业务权限子路由，空目录 0 行、版本 1','不验证非空明细或授权替换',{page:pv,read:emptyRead});
gov14('ADM-006','/system/permissions',G,'PASS',S,'目录读取','权限目录 20 行','合并后的菜单路由不由本断言验证；非授权变更',{page:pv,read:protRead});
gov14('ADM-007','/system/audit',G,'PASS',S,'事件读取','当次安全审计约定窗口 19 行','不是所有业务审计',{page:pv,read:protRead});
const users=gov16('ADM-008','/system/users',S,'提交和数据对照','ACTIVE/LOCKED 实际参数分别正确；API/UI/MySQL 7/0','LOCKED 只有空态，无锁定正样本；先前证据投影假 FAIL 不另计',{read:'ACTIVE_AND_LOCKED_FILTER_SAMPLE'},GA);
assert(users.allActive && users.allLocked && !users.lockedPositiveSample);
gov16('ADM-009',childPath,S,'子路由和只读控件','按名称唯一定位，展开上级，员工列表业务权限 API/UI 1 行，查看弹窗只读','不证明操作 grant 或 PUT 成功',{page:pv,read:protRead},GA);
gov16('ADM-010','/system/audit',S,'只读审计','login.succeeded 页面/详情对本次登录请求匹配，MySQL 1 条','非岗位业务审计，不代表所有写入可被审计',{read:protRead},GA);
gov16('ADM-011','/system/users',F,'复位','已锁定选项重置不清除；手动切全量恢复 7','同 BUG-0030；与关键词复位为两条断言，不是两项缺陷',{read:'FILTER_RESET_FAIL'},GA);
const filterFile='governance-readonly-filter-retest.json';
const filterDb='governance-filter-aggregate-read-only.json';
const filterLog='correlated-governance-filter.json';
const filterExtras=filterDb+'|'+filterLog;
const filterDbCounts=json('governance-filter-aggregate-read-only');
const filterLogs=json('correlated-governance-filter');
const filterRun=govData.get(filterFile);
assert(filterRun.provenance.matchesBackend && filterRun.provenance.spaApiMetaMatches && filterRun.provenance.local);
assert.deepEqual(filterRun.unexpectedWrites,[]);
assert(filterRun.cleanup.logout.http===200 && filterRun.cleanup.after.http===401 && filterRun.cleanup.contextClosed);
assert.equal(filterLogs.expected,11);
assert.equal(filterLogs.matched,11);
const addu=(id,result,claim,limit)=>gov(id,'/system/users',filterFile,result===F?'FAIL':'PASS','26.16',
  result,'正常治理筛选',claim,limit,{read:result===F?'FILTER_RESET_FAIL':'ROLE_FILTER_SAMPLE'},filterExtras);
const positiveRole=addu('ADM-012',S,'默认 7；直属主管选中并成功提交，API/UI/MySQL 同为 1',
  '由超管操作；筛选成员不等于该角色登录、授权或执行命令');
const resetRole=addu('ADM-013',F,'角色复位后仍为 1、仍带 role_code；手清后恢复 7',
  'BUG-0030，单角色筛选复位；后端正常按发送的条件过滤');
const resetCombo=addu('ADM-014',F,'三条件 7→0、重置仍 0；逐项清除后回 7，观察请求与 UI 都保留旧值',
  'BUG-0030，组合筛选复位；第 2 页和非空组合不在此样本');
assert.equal(positiveRole.filtered,filterDbCounts.line_manager_users);
assert.equal(positiveRole.baseline,filterDbCounts.users_all);
assert(positiveRole.roleRowsOnAPI && positiveRole.roleRowsOnUI);
assert.equal(resetRole.afterReset,positiveRole.filtered);
assert.equal(resetRole.afterManual,positiveRole.baseline);
assert(resetRole.resetSelection.roleStillSelected && resetRole.manualSelection.roleDefault);
assert.equal(resetCombo.afterReset,filterDbCounts.active_line_manager_users_matching_synthetic_keyword);
assert.equal(resetCombo.afterManual,positiveRole.baseline);
assert(resetCombo.resetSelection.roleStillSelected && resetCombo.resetSelection.activeStillSelected && resetCombo.resetSelection.keywordUnchanged);
for(const o of [positiveRole,resetRole,resetCombo]) {
  const logs=filterLogs.matchRows.filter(m=>m.group===o.id);
  assert.equal(logs.length,o.network.length);
  assert(logs.every(m=>m.route==='users.index'&&m.method==='GET'&&m.status===200));
  assert.deepEqual(logs.map(m=>m.request_id).sort(),o.network.map(n=>n.requestId).sort());
}
const agg=json('governance-aggregate-read-only');
assert.equal(agg.users_all,7); assert.equal(agg.users_active,7); assert.equal(agg.users_locked,0);
assert.equal(agg.authentication_success_event_matches,1); assert.equal(agg.secondment_assignments_all,1);
assert.equal(agg.secondment_assignments_effective_on_business_date,0); assert.equal(agg.cases_all,0);
gov14('ACC-001','/account',GR,'PASS',S,'账号读取/控件','主体一致；5 会话中当前 1；MFA 状态和改密入口只读','不验证改密码、变更 MFA 或撤销其他会话',{page:pv,read:'OWN_ACCOUNT_SECURITY_READ_SAMPLE'});
gov14('MOVE-004','/hr/movements/:id',GF,'PASS',S,'详情与对象','正常从台账到同一借调任职，API 1 并显示日期','历史总量 1、当日有效子集 0；不判时点语义、不验证 CASE 或撤销',{page:pv,read:protRead},GA);

const work = json('live-workspaces-observed');
const views = work.views;
assert(work.deployment.backendMatches && work.deployment.spaMatches);
assert.equal(views.length,20); assert.equal(new Set(views.map(v=>v.requestedPath)).size,10);
const workById = new Map();
const workText = [
  '未选员工，提示选择；设备 0，不验证个人考勤',
  '当月打卡/明细 0+0，列表显示一致',
  '请假台账 0；代请控件可见但禁用',
  '重用读取的活动假期类型 3 条，与 UI 一致',
  '加班台账 0 和规则未配置',
  '加班政策 0；重用默认读取；新建入口可见',
  '差旅申请 0；入口可见',
  '差旅政策 0；发布入口可见',
  '招聘需求 0；新建入口可见',
  '招聘需求查询参数正确，仅零结果',
  '候选人台账 0；导入入口可见',
  '候选查询参数正确，仅零结果',
  '培训计划 0、空态正确；读次数另有失败',
  '培训课程 0、空态正确',
  '绩效周期 0、空态正确',
  '绩效查询参数正确，仅零结果',
  '福利方案/参保 0，显示一致',
  '福利经办记录 0，显示一致',
  '薪酬批次 0；新建入口可见',
  '薪酬查询参数正确，仅零结果',
];
for(const [i,v] of views.entries()){
  assert.equal(v.ui.rootVisible,true); assert.equal(v.ui.buildMatches,true); assert.equal(v.ui.finalPath,v.requestedPath);
  const id='LIVE-WS-'+pad2(i+1);
  const page=!workById.size || ![...workById.values()].some(other=>other.requestedPath===v.requestedPath)?pv:undefined;
  workById.set(id,v);
  c(id,ADMIN,v.requestedPath,CH,'26.14',WS+'|live-workspaces-summary.md',S,'视图与只读数量',workText[i],
    [9,11,15,19].includes(i)?'非空筛选、对象权与写入 NOT_TESTED':'读取/显示，不证明业务对象授权或写入',
    {page,read:i===3?protRead:emptyRead});
  for(const [control,info] of Object.entries(v.ui.actionControls??{})) controlCases.push({
    actor:ADMIN,path:v.requestedPath,control,id,status:info.visible>0?(info.disabled>=info.visible?'VISIBLE_DISABLED':'VISIBLE'):'IN_DOM_NOT_VISIBLE'
  });
}
controlCases.push({actor:ADMIN,path:'/overtime',control:'open-overtime-request',id:'LIVE-WS-05',status:'NOT_IN_DOM'});
c('LIVE-TRAIN-001',ADMIN,'/training',CH,'26.15',WS+'|live-workspaces-summary.md|correlated-server-requests.json',F,'读频次',
  '两次正常进入，每次同参数 3 次 GET/200，UI 空态另行通过','BUG-0031；不是训练写入或权限失败',{read:'READ_DUPLICATION_FAIL'});

c('ISO-GATE-001','隔离门禁','',ISO,'26.9','gate-all.log','ISOLATED_FAIL','合约/隔离门禁','首步 2736 tests / 73112 assertions / 1 fail，退出 1','BUG-0026；非实机写入或 actor 权限');
c('ISO-GATE-002','隔离门禁','',ISO,'26.9','gate-all.log','ISOLATED_FAIL','定向合约','冻结签名定向组 2 tests / 2 assertions，同一失败','BUG-0026 复核，不加新缺陷');
c('ISO-GATE-003','隔离门禁','',ISO,'26.9','gate-all.log',N,'其余门禁','首次失败后 Pint/PHPStan/Capability/Arch/OpenAPI 等未启动','不继承既有结果');
c('ISO-PEOPLE-001','隔离归档','',ISO,'26.12','isolated-people-archive.log','ISOLATED_PASS','归档与恢复','7 tests / 80 assertions，退出 0','实机归档 / 恢复仍 PENDING');
const isoEvidence='isolated-domain-regressions.log|isolated-domain-regressions-resume.log';
const isoRows = [
  ['Lifecycle',11,154,'入职 effect、未来调动、离职、招聘转任职'],
  ['Contracts',6,97,'合同生命周期与续签'],
  ['Time',23,181,'请假、加班、差旅和考勤'],
  ['Payroll',2,5,'只验证相连审批样本'],
  ['Talent',12,121,'培训报名与绩效周期'],
  ['Engagement',15,153,'公告、通知，用隔离测试通道'],
  ['History',12,73,'部门人数及报表投影身份'],
];
for(const [i,[group,tests,assertions,claim]] of isoRows.entries()){
  const id='ISO-DOM-'+pad2(i+1);
  assert(chapter.includes('| '+id+' |') && chapter.includes(tests+' / '+assertions+' / 0'));
  c(id,'隔离领域夹具','',ISO,'26.16',isoEvidence,'ISOLATED_PASS',group,
    claim+'；'+tests+' tests / '+assertions+' assertions / 0','不计部署 MySQL、浏览器、actor 或动作许可');
}

const mapControls = new Map(Object.entries({
  'open-correction':'attendance.correction.request',
  'open-leave-on-behalf':'leave.request.on-behalf',
  'leave-on-behalf-open':'leave.request.on-behalf',
  'leave-type-create':'leave.type.create',
  'leave-type-edit-{row}':'leave.type.update',
  'overtime-policy-create':'overtime.policy.create',
  'travel-request-open':'travel.request.create',
  'travel-policy-publish':'travel.policy.publish',
  'requisition-create':'recruitment.requisitions.create',
  'candidate-import-open':'recruitment.candidates.import',
  'training-program-create':'training.program.create',
  'training-plan-create':'trainingPlansStore',
  'training-course-create':'trainingCoursesStore',
  'performance-bonus-mapping-open':'performance.bonus-mapping.create',
  'performance-cycle-create':'performance.cycle.create',
  'benefit-plan-create':'benefit.plan.create',
  'benefit-transaction-create':'benefit.transaction.record',
  'payroll-run-create':'payroll.run.create'
}));
for(const x of controlCases){
  x.action = mapControls.get(x.control)??'';
  x.source = WS+'|live-workspaces-summary.md';
  x.limit='视图内入口或禁用状态；不等于提交或 API 允许';
}
function co(actor,path,control,id,status,action,source,limit){
  assert(caseRows.some(c=>c.actor===actor && c.case_id===id),[actor,control,id].join('~'));
  controlCases.push({actor,path,control,id,status,action,source,limit});
}
for(const [a,r,id] of [[HR,hr,'LIVE-IAM-002'],[MAN,manager,'LIVE-IAM-004']]){
  const button = r.employeeList.buttons;
  assert.deepEqual([button.create,button.import,button.export,button.archive],[false,false,false,0]);
  for(const [ctl,act] of [
    ['employee-create','people.employee.onboard'],['employee-import','people.employee.import.upload'],
    ['employee-export',''],['列表行归档',''],
  ]) co(a,'/hr/employees',ctl,id,'NOT_VISIBLE',act,R,
    '限当前非空列表；不能推定详情页控件、恢复、空态入口或动作 API 拒绝');
  assert(r.account.profileShown && r.account.expectedActor && r.account.passwordControl);
  co(a,'/account','改密入口','LIVE-IAM-006','VISIBLE','account.password.change',R,'仅入口，未提交');
}
co(ADMIN,'/account','改密入口','LIVE-ACC-001','VISIBLE','account.password.change',GR,'只读资料及会话，未提交改密');
co(ADMIN,'/system/users','新建用户入口','LIVE-ADM-001','VISIBLE','system.users.create',G,'未点创建或变更授权');
co(ADMIN,'/hr/contracts','合同新建入口','LIVE-CON-001','VISIBLE','people.contracts.create',PC,'未打开；无合同详情与到期正样本');
co(ADMIN,childPath,'业务权限查看弹窗','LIVE-ADM-009','READ_ONLY', '',GT,'只读现有条目，未执行权限授予/撤回或修改');
co(ADMIN,'/system/users','状态提交与复位','LIVE-ADM-008','READ_ONLY','',GT,'只读列表参数；BUG-0030 复位失败另见 LIVE-ADM-011');
co(ADMIN,'/system/users','角色筛选','LIVE-ADM-012','READ_ONLY','',filterFile,'只读用户列表；不算角色登录、已授权动作或字段掩码');
co(ADMIN,'/system/users','角色复位','LIVE-ADM-013','FILTER_RESET_FAIL','',filterFile,'BUG-0030；手动清除正确，不算权限操作');
co(ADMIN,'/system/users','组合复位','LIVE-ADM-014','FILTER_RESET_FAIL','',filterFile,'BUG-0030；只验证第 1 页，不算权限操作');
co(ADMIN,'/reports','报表定义选择','LIVE-RPT-002','READ_ONLY','',G,'目录与选择，不是运行/下载');
co(ADMIN,'/system/settings','五个配置开关展示','LIVE-SET-002','READ_ONLY','',G,'状态只读，未切换');
co(ADMIN,'/system/audit','认证事件详情','LIVE-ADM-010','READ_ONLY','',GT,'读取审计，不是授权执行');
for(const n of ['002','003','004','005'])
  co(ADMIN,'/hr/positions','新增岗位表单','LIVE-POS-'+n,'FORM_NO_REQUEST','org.positions.create','position-form-negative.json','仅本地提示或取消，无变更请求');
co(ADMIN,'/hr/positions','新增岗位提交','LIVE-POS-006','SUBMITTED','org.positions.create','position-create-response.json','契约/审计断言失败，独立记录执行结果');
co(ADMIN,'/hr/positions','岗位编辑提交','LIVE-POS-007','SUBMITTED','org.positions.edit','position-edit-disable.json','限同一合成样本');
co(ADMIN,'/hr/positions','停用取消','LIVE-POS-008','CANCEL_NO_REQUEST','org.positions.edit','position-edit-disable.json','同一更新路由家族；本条不计执行');
for(const [id,ctl,src] of [['009','停用','position-edit-disable.json'],['010','启用','position-reenable-final-disable.json'],['012','再次停用','position-reenable-final-disable.json']]){
  co(ADMIN,'/hr/positions',ctl,'LIVE-POS-'+id,'SUBMITTED','org.positions.edit',src,'仅 PATCH 路由家族关联；状态操作不计为表单编辑动作执行');
}

// Use the parent audit's adjudicated case IDs, not transient raw script statuses.
function tsvRead(file) {
  const lines=read(file).trimEnd().split(/\r?\n/);
  const head=lines.shift().split('\t');
  return lines.map(l=>{
    const cells=l.split('\t'); assert.equal(cells.length,head.length,file);
    return Object.fromEntries(head.map((h,i)=>[h,cells[i]]));
  });
}
const liveIndex = tsvRead('live-case-index.tsv');
const indexed = new Map(liveIndex.map(c=>[c.case_id,c]));
assert.equal(indexed.size,liveIndex.length);
const pending = new Map(Object.entries({
  'LIVE-RPT-RUN-001':'报表运行会写入历史；需专属数据、隔离产物和保留策略',
  'LIVE-CON-DETAIL-001':'无可打开的合成合同正样本',
  'LIVE-PAY-DETAIL-001':'无合法可见的工资批次样本',
  'LIVE-PERF-DETAIL-001':'无可打开的合成绩效周期',
  'LIVE-REC-DETAIL-001':'无可打开的合成候选人'
}));
for (const [id,claim] of pending) {
  const ledger=indexed.get(id);
  assert.equal(ledger.status,'BLOCKED',id);
  c(id,ADMIN,ledger.page_templates,'计划 '+(ledger.channel==='MCP'?MCP:CH),'26.17',ledger.evidence,B,
    '待夹具',claim,'试验未执行；不证明对象权限、字段或命令',
    ledger.page_templates==='/reports'?{}:{page:'PENDING_NO_FIXTURE'});
}
const coveredLiveIds=uniq(caseRows.filter(c=>c.case_id.startsWith('LIVE-')).map(c=>c.case_id));
assert.deepEqual(coveredLiveIds.sort(),[...indexed.keys()].sort());
for (const row of caseRows) {
  const item=indexed.get(row.case_id);
  if (!item) continue;
  const expected={PASS:S,FAIL:F,BLOCKED:B,NOT_TESTED:N}[item.status];
  assert.equal(row.recorded_result,expected,row.case_id);
  row.parent_ledger_status=item.status;
  row.parent_ledger_paths=item.page_templates;
  row.parent_ledger_api=item.api_observations;
}
const caseCols=['case_id','actor','identity_reference','channel','report_section','route_template','source_files','recorded_result',
  'assertion_layer','observed_assertion','not_inferred','parent_ledger_status','parent_ledger_paths','parent_ledger_api'];
csvWrite('iam-live-crosswalk-cases.csv',caseCols,caseRows);

const resource=fromGit('docs/generated/registered-resources.json');
const compiledUi=fromGit('docs/generated/ui-business-permissions.json').rows;
const actionDefs=Object.values(fromGit('docs/generated/page-actions.json').pages).flat();
const counts=json('contract-counts');
const pageTemplates=new Map(Object.values(resource.pages).map(x=>[x.path,x.page_code]));
const authoritativePages=tsvRead('live-coverage-pages.tsv');
assert.equal(pageTemplates.size,38);
assert.equal(authoritativePages.length,39);
assert.deepEqual(new Set(authoritativePages.map(x=>x.route)),new Set([...pageTemplates.keys(),childPath]));
assert.equal(actionDefs.length,aRows.length);
const defsByKey=new Map(actionDefs.map(a=>[a.key,a]));
const aByKey=new Map(aRows.map(a=>[a.action_key,a]));
for(const a of aRows){
  const def=defsByKey.get(a.action_key);
  assert.equal(def.pageCode,a.page_code); assert.equal(def.api,a.api); assert.equal(def.capability,a.compiled_and_published_capability);
  assert.equal(def.fieldProfileMax,a.compiled_field_ceiling);
}
assert.equal(compiledUi.length,124);
assert.equal(Object.keys(resource.menus).length,17);
assert.equal(Object.keys(cat.compiled_capabilities).length,204);
assert.equal(cat.page_publication.length,55);
assert.equal(cat.ui_grant_publication.reduce((s,x)=>s+x.publication_rows,0),199);
assert.equal(counts.runtimeOperations,449);
assert.equal(counts.contractPaths,350);
const pByActorPath=new Map(pRows.map(p=>[key(p.role_or_actor,p.route_path),p]));
const workProjects = new Map();
for (const v of views) for (const req of v.api.filter(r=>r.path==='/v1/me/permissions')) {
  for(const [path, item] of Object.entries(req.targetPageProjection??{})) {
    assert(item.present && item.state==='ACTIVE'); workProjects.set(path,item);
  }
}
assert.equal(workProjects.size,10);

// Only real evidence maps to actor cells; static grant affiliations stay in their own columns.
const actionExecuted = new Map();
function recordExecution(actor,action,ids,result,note) {
  for(const id of ids.split('|')) assert(indexed.get(id).api_observations.split('|').some(obs=>obs.slice(2)===aByKey.get(action).api),id);
  actionExecuted.set(key(actor,action),{ids,result,note});
}
recordExecution(ADMIN,'org.positions.create','LIVE-POS-006',F,'201 且持久 ACTIVE；响应及创建审计 status 空。一次实际执行、非契约通过。');
recordExecution(ADMIN,'org.positions.edit','LIVE-POS-007',S,
  '一次普通表单编辑 PATCH，限唯一零任命合成岗位。另三次停启走状态专用分支，不计本键执行。');
const positionStateOnlyCases = ['LIVE-POS-009','LIVE-POS-010','LIVE-POS-012'];
for (const id of positionStateOnlyCases) {
  assert.equal(indexed.get(id).status,'PASS');
  assert(indexed.get(id).api_observations.split('|').some(obs=>obs.slice(2)===aByKey.get('org.positions.edit').api));
}
const sameIntentRequestCount = [...actionExecuted.values()].reduce((n,r)=>n+r.ids.split('|').length,0);
const actionPending=new Map([
  [key(ADMIN,'reportingRun'),'LIVE-RPT-RUN-001'],
  [key(ADMIN,'employee.detail.archive'),'LIVE-ARCHIVE-001'],
  [key(ADMIN,'employee.detail.restore'),'LIVE-ARCHIVE-001'],
]);
const titleForPath=route=>pageTemplates.get(route)??(route===childPath?'system-pages':undefined);
const scopeFields = refs => {
  const parsed=refs?refs.split('|').map(ref=>ref.split('/')):[];
  return {anchors:uniq(parsed.map(x=>x[1])).filter(Boolean).join('|'),profiles:uniq(parsed.map(x=>x[3])).filter(Boolean).join('|')};
};
const reads = demo.known_fixture_employee_scope;
assert.deepEqual([HR,MAN,EMP].map(a=>reads.find(r=>r.actor===a).subset_employments_matching_stored_company_or_managed_read),[6,4,0]);
const scopeCases = new Map([
  [key(HR,'/hr/employees'),['COMPANY_COUNT_SAMPLE','名册合计 18，与当日公司有效未归档聚合一致；六个合成样本交集为 6。','LIVE-IAM-001']],
  [key(HR,'/hr/employees/:id'),['AUTHORIZED_ROW_READ_FAILED','同一合法可见行到详情 API 500；缺项不代表过滤拒绝。','LIVE-IAM-003']],
  [key(MAN,'/hr/employees'),['MANAGED_DIRECT_REPORT_SAMPLE','名册 4，匹配已核对直属样本；未检其他期间和组织。','LIVE-IAM-004']],
  [key(MAN,'/hr/employees/:id'),['ONE_AUTHORIZED_SUBJECT_SAMPLE','单个详情主体与已呈现行相符。','LIVE-IAM-005']],
  [key(ADMIN,'/hr/employees'),['COMPANY_TIME_AND_LIST_SAMPLE','当前总数 18；授权开始日前 403，范围内日期 18；部门过滤不等于组织锚点。','LIVE-EMP-001|LIVE-EMP-006A|LIVE-EMP-006B|LIVE-EMP-010']],
  [key(ADMIN,'/hr/employees/:id'),['ONE_AUTHORIZED_SUBJECT_SAMPLE','合法可见行和详情主体一致。','LIVE-EMP-009']],
  [key(ADMIN,'/hr/movements/:id'),['ONE_AUTHORIZED_SUBJECT_SAMPLE','唯一借调任职对应，不认定业务日筛选口径。','LIVE-MOVE-004']],
  [key(ADMIN,'/account'),['OWN_ACCOUNT_READ_SAMPLE','本人资料、会话和 MFA 状态读取，未变更。','LIVE-ACC-001']],
  [key(HR,'/account'),['OWN_ACCOUNT_PROFILE_SAMPLE','自身资料可见，未验证其他会话对象。','LIVE-IAM-006']],
  [key(MAN,'/account'),['OWN_ACCOUNT_PROFILE_SAMPLE','自身资料可见，未验证其他会话对象。','LIVE-IAM-006']],
]);
const fieldNote = new Map([
  [key(MAN,'/hr/employees/:id'),'单条合法详情检查少数字段/键是否出现，不证明 P1 掩码或 P2/P3 排除规则。'],
  [key(MAN,'/hr/employees'),'有限列表键存在性，不证明其他行或序列化分级。'],
  [key(HR,'/hr/employees/:id'),'HTTP 500 无可比较的成功字段投影；未把失败响应字段误作脱敏。'],
  [key(HR,'/hr/employees'),'有限列表键存在性，非 P2 掩码断言。'],
]);

function describeClaims(map,k) {
  return (map.get(k)??[]).map(x=>x.status+':'+x.id).join('|')||NO;
}
function joinCases(map,k){return uniq((map.get(k)??[]).map(x=>x.id)).join('|');}
function joined(items){return uniq(items.filter(Boolean)).join('|');}
const nodeKind=new Map(cat.page_publication.map(p=>[p.page_code,p.node_type]));
const pageOut=[];
for(const who of [...roleCodes,...actorKeys]){
  const isActor=actorKeys.includes(who);
  const roleProj=staticActors.get(who)??who;
  const sampled=roleBrowser.get(who);
  const source=!isActor?'ROLE_PUBLICATION':who===ADMIN?'WILDCARD_ROLE_COMPARATOR':'DEMO_DB_SNAPSHOT';
  for(const [route,code] of [...pageTemplates,[childPath,'system-pages']]){
    const child=route===childPath;
    const p=pByActorPath.get(key(roleProj,child?'/system/pages':route));
    assert(p,who+' '+route);
    const k=key(who,route);
    const projected=sampled&&Object.hasOwn(sampled.permissions.access,route)?sampled.permissions.access[route]:undefined;
    const directProjection=projected===null?'ABSENT_IN_PROJECTION_SAMPLE':projected?.state==='ACTIVE'?'ACTIVE_IN_PROJECTION_SAMPLE':
      who===ADMIN&&workProjects.has(route)?'ACTIVE_IN_PROJECTION_SAMPLE':NO;
    const menuFlag=projected?.menuVisible===true?'TRUE':projected?.menuVisible===false?'FALSE':NO;
    const menuPayload=projected===undefined?NO:sampled.permissions.menuTargets.includes(route)?'PRESENT_IN_MENU_SAMPLE':'ABSENT_IN_MENU_SAMPLE';
    const menuDom=sampled?.navigation.employeeLink===true&&route==='/hr/employees'?'VISIBLE_LINK_SAMPLE':NO;
    let routeObs=describeClaims(pageClaims,k);
    if(route==='/login') {
      if(isActor) routeObs='PUBLIC_FORM_OBSERVED:'+(who===ADMIN?'LIVE-AUTH-004':who===HR?'LIVE-IAM-001':who===MAN?'LIVE-IAM-004':'LIVE-IAM-007');
    } else if(route==='/forbidden'&&[HR,MAN].includes(who)) {
      assert.equal(sampled.deniedPage.path,route);
      routeObs='DENIAL_TARGET_OBSERVED:'+(who===HR?'LIVE-IAM-002':'LIVE-IAM-005');
    } else if(who===EMP&&route==='/account') routeObs='NOT_TESTED_UI_NOT_REACHED:LIVE-IAM-008';
    const subject=scopeCases.get(k);
    const controls=controlCases.filter(x=>x.actor===who&&x.path===route);
    const staticAllowsChild=p.route_expectation.startsWith('EXPECTED')||p.route_expectation==='UI_ONLY_EXPECTED';
    const canChild=staticAllowsChild&&listed(p.ui_operations_direct_on_page).includes('platform.page-ui-permissions:read');
    const childExpectation=!staticAllowsChild?'NO_PARENT_PAGE':canChild?'EXPECTED_CHILD_UI_GATE':'NO_CHILD_UI_READ_GRANT';
    const templateDecls=matrixSource.find(r=>r.role===roleProj)?.grants;
    const childGrants=templateDecls??demo.known_actor_stored_bindings.filter(g=>g.actor===who);
    const grantRefs=child?joined(childGrants.filter(g=>['*','iam.permission.read'].includes(g.capability_code))
      .map(g=>[g.capability_code,g.anchor_type,g.anchor_mode??'STORED',g.field_profile].join('/'))):p.read_binding_scope_mode_profile;
    const {anchors,profiles}=scopeFields(grantRefs);
    const roleMatrixState=isActor?'ACTOR_SAMPLE_ONLY':'NOT_TESTED_AS_ROLE_MATRIX';
    const evidenceIds=joined([joinCases(pageClaims,k),joinCases(pageReadClaims,k),subject?.[2],...controls.map(x=>x.id),
      ...caseRows.filter(c=>c.actor===who&&c.route_template===route).map(c=>c.case_id)]);
    const projectionSource=projected!==undefined?R:who===ADMIN&&workProjects.has(route)?WS:'';
    pageOut.push({subject_type:isActor?'ACTOR':'ROLE',subject:who,identity_basis:isActor?actorRole(who):who,
      expectation_basis:source,route_template:route,page_code:code,node_kind:child?'SUBROUTE_NO_PAGE_NODE':nodeKind.get(code),
      db_page_state:child?'INHERITS_PARENT':p.db_publication_state,db_menu_visible:child?'':p.db_menu_visible,
      legacy_page_relation:child?'INHERITS_PARENT':p.legacy_role_page,ui_owned_path:child?'CHECK_CHILD_UI_GATE':p.ui_owned_path,
      route_expectation:child?childExpectation:p.route_expectation,sidebar_expectation:child?'NO_NOT_A_SEPARATE_MENU_NODE':p.sidebar_page_expectation,
      ui_operations_published:child?'required platform.page-ui-permissions:read':p.ui_operations_direct_on_page,
      parent_read_capability:child?p.required_read_capability:'',
      read_capability:child?'iam.permission.read':p.required_read_capability,
      binding_refs:grantRefs,binding_anchor_types:anchors,binding_profiles:profiles,
      compiled_read_ceiling:child?cat.compiled_capabilities['iam.permission.read'].field_ceiling:p.compiled_field_ceiling,
      fixed_or_stored_action_candidates:child?'':p.fixed_or_stored_action_candidates,
      dynamic_or_resolution_action_candidates:child?'':p.resolution_only_action_candidates,
      projection_observation:directProjection,projection_source:projectionSource,
      projection_menu_visible:menuFlag,menu_tree_observation:menuPayload,dom_sidebar_link_observation:menuDom,
      route_observation:routeObs,business_read_observation:describeClaims(pageReadClaims,k),
      scope_observation:subject?.[0]??NO,scope_limit:subject?.[1]??'',
      field_masking_observation:NO,field_presence_note:fieldNote.get(k)??'',
      control_observation:controls.length?'SEE_CONTROLS_CSV':NO,
      scoped_case_ids:evidenceIds,coverage_type:roleMatrixState});
  }
}
assert.equal(pageOut.length,702);
assert.equal(pageOut.filter(p=>p.subject_type==='ROLE').length,546);
assert.equal(pageOut.filter(p=>p.subject_type==='ACTOR').length,156);
const pageCols=Object.keys(pageOut[0]);
csvWrite('iam-live-crosswalk-pages.csv',pageCols,pageOut);

function indexRefs(ref){
  return new Map((ref?ref.split(';'):[]).map(entry=>{
    const eq=entry.indexOf('='); assert(eq>0,entry);
    return [entry.slice(0,eq),entry.slice(eq+1)];
  }));
}
const actionOut=[];
for (const a of aRows){
  const roleRefs=indexRefs(a.role_pub_binding_refs), actorRefs=indexRefs(a.actor_db_binding_refs);
  const routes=listed(a.role_page_projection_candidate_if_materialized), actorRoutes=listed(a.actor_page_projection_candidate);
  const requiresResolver=listed(a.actor_resolution_only_for_object);
  for(const who of [...roleCodes,...actorKeys]){
    const isActor=actorKeys.includes(who);
    const template=!isActor||who===ADMIN;
    const label=who===ADMIN?'SUPER_ADMIN':who;
    const binding=template?roleRefs.get(label):actorRefs.get(who);
    const candidate=(template?routes:actorRoutes).includes(label);
    const exact=controlCases.filter(c=>c.actor===who&&c.action===a.action_key);
    const k=key(who,a.action_key), observed=actionExecuted.get(k), blocked=actionPending.get(k);
    const capCode=a.compiled_and_published_capability;
    const capSample=roleBrowser.get(who)?.permissions.actions?.[capCode];
    const {anchors,profiles}=scopeFields(binding);
    if (binding) assert.ok(anchors&&profiles,[who,a.action_key,binding].join(' '));
    actionOut.push({subject_type:isActor?'ACTOR':'ROLE',subject:who,identity_basis:isActor?actorRole(who):who,
      binding_basis:who===ADMIN?'WILDCARD_ROLE_COMPARATOR':template?'ROLE_PUBLICATION':'DEMO_DB_SNAPSHOT',
      page_code:a.page_code,action_key:a.action_key,method_path:a.api,published_state:a.db_action_state,compiled_capability:capCode,
      compiled_anchor_whitelist:a.compiled_anchor_types,compiled_field_ceiling:a.compiled_field_ceiling,
      binding_refs:binding??'',binding_anchor_types:anchors,binding_profiles:profiles,
      page_projection_candidate:candidate?'CANDIDATE_ONLY':'NO_MATCH_IN_STATIC_JOIN',
      dynamic_or_unresolved_object:requiresResolver.includes(who)?'YES':(candidate&&binding?.includes('/DYNAMIC/'))?'HAS_DYNAMIC_DECLARATION':'',
      live_capability_code_observation:capSample===true?'GLOBAL_CODE_PRESENT_SAMPLE':capSample===false?'GLOBAL_CODE_ABSENT_SAMPLE':NO,
      live_page_action_key_observation:NO,
      live_control_observation:joined(exact.map(c=>c.status))||NO,
      control_sample_refs:joined(exact.map(c=>c.control+':'+c.id)),
      live_execution_result:observed?.result??(blocked?B:NO),execution_or_pending_case_ids:observed?.ids??blocked??'',
      execution_limit:observed?.note??(blocked?'缺专属合法夹具；未执行。':exact.length?'仅所列 UI 片段；没有执行证据。':''),
      object_authority_matrix:NO,field_masking_observation:NO});
  }
}
assert.equal(actionOut.length,3744);
assert.equal(actionOut.filter(x=>x.subject_type==='ROLE').length,2912);
assert.equal(actionOut.filter(x=>x.subject_type==='ACTOR').length,832);
assert.equal(actionOut.filter(x=>[F,S].includes(x.live_execution_result)).length,2);
assert(actionOut.filter(x=>[F,S].includes(x.live_execution_result)).every(x=>x.subject===ADMIN));
assert.equal(actionOut.filter(x=>x.live_execution_result===B).length,3);
for(const ctl of controlCases){
  assert(caseRows.some(c=>c.case_id===ctl.id&&c.actor===ctl.actor),ctl.id);
  if(ctl.action) assert.equal(aByKey.get(ctl.action)?.page_code,titleForPath(ctl.path),ctl.action);
}
csvWrite('iam-live-crosswalk-actions.csv',Object.keys(actionOut[0]),actionOut);
const ctlOut = controlCases.map(c=>({actor:c.actor,actor_roles:actorRole(c.actor),route_template:c.path,control:c.control,
  observed_ui:c.status,related_compiled_action:c.action,case_id:c.id,evidence:c.source,note:c.limit,
  execution_status_in_this_case:c.status==='SUBMITTED'?caseRows.find(x=>x.actor===c.actor&&x.case_id===c.id).recorded_result:NO}));
csvWrite('iam-live-crosswalk-controls.csv',Object.keys(ctlOut[0]),ctlOut);

const observations = new Map([
  ['HR_ADMIN','混合 actor demo.hr；不单独认定该角色'],['ATTENDANCE_SPECIALIST','只在混合 demo.hr 生效角色中出现'],
  ['AUDITOR','只在混合 demo.hr 生效角色中出现'],['LINE_MANAGER','demo.manager 单有效角色 + 存储直接候选；只索引该 actor 局部观察'],
  ['SUPER_ADMIN','demo.admin wildcard 对照；不替代任何普通角色']
]);
const fixture = new Map(Object.entries({
  ATTENDANCE_SPECIALIST:'指定 ORG_UNIT 的有效考勤/当日任职，有数据和可归属连续区间',
  AUDITOR:'独立只读审计账号，匹配自身时间窗的 AUTH 事件和权限目录对照',
  BENEFITS_ADMIN:'非空福利方案、参保、缴费和反冲历史；不与薪资发布合并',
  HR_ADMIN:'纯 HR、无额外组织授权与另一个已批准组合样本；员工档案、合同/异动、已分配待办',
  HR_SPECIALIST:'分别 ORG_UNIT 与合法对照任职；单独对齐列表/详情入口与时点',
  LINE_MANAGER:'透明的直接授权与角色来源；直属名单、同部门非下属、跨期换主管及分离待办',
  ONBOARDING_CLERK:'被选合成员工、入职前后、无暗建 IAM 账号、归属审核人',
  PAYROLL_APPROVER:'独立审查/批准/发布人员，已授权批次，分离职责记录',
  PAYROLL_SPECIALIST:'独立准备者、可见批次有效关系和批准角色对照',
  RECRUITER:'有效归属的非空需求、候选人、Offer 和转任职链',
  REPORT_VIEWER:'组织内非空报表事实、专用历史运行/导出及受控产物',
  SUPER_ADMIN:'保留对照，作用于可归属合成记录；不拿 wildcard 替代范围对照',
  SYSTEM_ADMIN:'非 wildcard 的治理账号、专用角色/用户/页面目标、审批/MFA 预置，保留审计',
  TRAINING_ADMIN:'非空项目/计划/课程/场次，范围、报名与时区样本',
}));
const roleOut = matrixSource.map(r=>{
  const stat=pageOut.filter(x=>x.subject===r.role);
  const ra=actionOut.filter(x=>x.subject===r.role);
  return {role_code:r.role,role_status:r.status,kind:r.kind,compiled_page_cells:38,additional_child_routes:1,
    legacy_page_relations:r.legacyRolePageRelations.length,capability_declarations:r.grants.length,
    active_published_ui_grant_rows:cat.ui_grant_publication.filter(x=>x.role_code===r.role).reduce((s,x)=>s+x.publication_rows,0),
    projected_compiled_page_candidates:stat.filter(x=>['EXPECTED','EXPECTED_FEATURE_ONLY','UI_ONLY_EXPECTED'].includes(x.route_expectation)).length,
    sidebar_page_candidates:stat.filter(x=>x.sidebar_expectation==='EXPECTED').length,
    child_route_expectation:stat.find(x=>x.route_template===childPath).route_expectation,
    compiled_action_cells:ra.length,static_action_candidates:ra.filter(x=>x.page_projection_candidate==='CANDIDATE_ONLY').length,
    binding_anchor_modes:joined(r.grants.map(g=>g.anchor_type+'/'+g.anchor_mode)),
    declared_profiles:joined(r.grants.map(g=>g.field_profile)),actor_evidence_link:observations.get(r.role)??'无独立实机 actor 证据',
    role_matrix_live_acceptance:NO,fixture_requirement:fixture.get(r.role)};
});
assert.equal(roleOut.length,14);
assert(roleOut.every(r=>r.fixture_requirement));
csvWrite('iam-live-crosswalk-roles.csv',Object.keys(roleOut[0]),roleOut);

const bucket=(rows,fn)=>rows.reduce((a,x)=>{const k=fn(x);a[k]=(a[k]??0)+1;return a;},{});
const digest=require('node:crypto').createHash;
const fingerprints=['iam-matrix-pages.csv','iam-matrix-actions.csv','role-publication-inventory.jsonl','iam-matrix-db-catalog.json',
  'iam-matrix-db-demo.json',R,G,GR,GF,GT,GA,filterFile,filterDb,filterLog,WS,PC,'live-case-index.tsv','live-coverage-pages.tsv','live-coverage-summary.json'];
const official=json('live-coverage-summary');
const statActors=actorKeys.map(who=>{
  const core=pageOut.filter(x=>x.subject===who), acts=actionOut.filter(x=>x.subject===who);
  const nonTerminal=core.filter(x=>!['/login','/forbidden','/not-found'].includes(x.route_template));
  return {
    actor:who,identity:actorRole(who),
    runtime_accessible_page_count_reported:roleBrowser.get(who)?.permissions.activeCount??null,
    projection_cells:bucket(core,x=>x.projection_observation),
    menu_tree_cells:bucket(core,x=>x.menu_tree_observation),
    dom_sidebar_link_samples:core.filter(x=>x.dom_sidebar_link_observation!==NO).length,
    public_form_or_terminal_observed_routes:core.filter(x=>['/login','/forbidden','/not-found'].includes(x.route_template)&&x.route_observation!==NO).map(x=>x.route_template),
    nonterminal_routed_or_rendered_nonfailure:nonTerminal.filter(x=>x.route_observation.startsWith('RENDERED_SAMPLE')).map(x=>x.route_template),
    nonterminal_routed_read_failure:nonTerminal.filter(x=>x.route_observation.startsWith('ROUTED_BUSINESS_READ_FAILED')).map(x=>x.route_template),
    frontend_denial_routes:nonTerminal.filter(x=>x.route_observation.startsWith('FRONTEND_DENIAL_SAMPLE')).map(x=>x.route_template),
    business_read_pages_with_sample:core.filter(x=>x.business_read_observation!==NO).length,
    scope_pages_with_sample_or_failed_attempt:core.filter(x=>x.scope_observation!==NO).length,
    field_masking_pages_tested:0,
    compiled_action_keys_with_ui_observation:acts.filter(x=>x.live_control_observation!==NO).length,
    compiled_action_execution:bucket(acts,x=>x.live_execution_result)
  };
});
const verifyPub=pageOut.filter(p=>p.subject_type==='ROLE');
assert(verifyPub.every(p=>p.projection_observation===NO&&p.menu_tree_observation===NO&&p.field_masking_observation===NO));
assert(actionOut.filter(a=>a.subject_type==='ROLE').every(a=>a.live_execution_result===NO&&a.live_control_observation===NO));
assert.equal(pageOut.filter(x=>x.projection_observation!==NO).length,31);
assert.equal(pageOut.filter(x=>x.menu_tree_observation!==NO).length,21);
assert.equal(actionOut.filter(a=>a.field_masking_observation!==NO).length,0);
assert.equal(official.case_rows,indexed.size);
for (const [k,v] of Object.entries(bucket(liveIndex,x=>x.status))) assert.equal(official.case_disposition[k],v,k);
const totals={
  revision:base,
  reviewed_report_sections:'26.1–26.17',
  verification_mode:'Offline evidence reconciliation. No browser, HTTP, database, auth changes or writes to application data.',
  denominators:{published_roles:14,roles_full_live_matrix_accepted:0,named_actual_actors:4,
    published_role_capability_declarations:430,published_legacy_role_page_rows:181,
    compiled_pages:38,attached_frontend_only_subroutes:1,frontend_templates:39,compiled_detail_pages:7,
    db_page_and_directory_nodes:55,compiled_menu_directories:17,
    catalog_capabilities:204,compiled_business_ui_definitions:124,active_published_role_ui_grant_rows:199,
    compiled_actions:208,action_pages:31,distinct_literal_action_method_paths:new Set(aRows.map(a=>a.api)).size,
    distinct_api_paths:350,api_method_paths:449,
    role_page_cells:546,actor_page_cells:156,total_page_cells:702,
    role_action_cells:2912,actor_action_cells:832,total_action_cells:3744},
  source_case_ledger:{unique_case_ids:indexed.size,adjudicated_case_ids:official.executed_case_count,disposition:bucket(liveIndex,x=>x.status),
    case_actor_rows_for_live:caseRows.filter(x=>x.case_id.startsWith('LIVE-')).length,
    case_actor_rows_with_isolated:caseRows.length,
    duplicate_by_actor:'LIVE-IAM-006 splits into two actors but remains one live ID.',
    page_templates_with_any_parent_adjudication:official.page_templates_with_pass_or_fail_case,
    api_method_paths_with_parent_request_sample:official.operations_with_observed_request},
  overlay_coverage:{
    direct_projection_sample_cells:31,sampled_menu_payload_cells:21,
    full_field_masking_differentials:0,
    compiled_action_execution_keys:2,compiled_action_execution_keys_with_limited_pass:1,
    compiled_action_execution_keys_with_failure:1,executed_same_intent_mutating_requests:sameIntentRequestCount,
    position_state_only_request_cases:positionStateOnlyCases,owned_position_mutating_requests:sameIntentRequestCount+positionStateOnlyCases.length,
    action_actor_pending_cells:actionPending.size,actor_execution_disposition:bucket(actionOut.filter(x=>x.subject_type==='ACTOR'),x=>x.live_execution_result),
    control_case_rows:ctlOut.length,control_case_rows_linked_to_action_key:ctlOut.filter(x=>x.related_compiled_action).length,
    full_role_matrix_status:NO},
  isolated_preexisting:{domain_groups:isoRows.length,domain_tests:isoRows.reduce((s,x)=>s+x[1],0),domain_assertions:isoRows.reduce((s,x)=>s+x[2],0),
    separate_people_archive_tests:7,separate_people_archive_assertions:80,not_live_coverage:true},
  actors:statActors,
  source_sha256:Object.fromEntries(fingerprints.map(f=>[f,digest('sha256').update(fs.readFileSync(resolve(dir,f))).digest('hex')]))
};
assert.equal(totals.isolated_preexisting.domain_tests,81);
assert.equal(totals.isolated_preexisting.domain_assertions,784);
output['iam-live-crosswalk-coverage.json']=JSON.stringify(totals,null,2)+'\n';
for(const [f,bytes] of Object.entries(output)){
  if (check) assert.equal(read(f).replace(/\r\n/g,'\n'),bytes,f);
  else fs.writeFileSync(resolve(dir,f),bytes,{encoding:'utf8',flag:refresh?'w':'wx'});
}
console.log(JSON.stringify({mode:check?'checked-existing':'generated',files:Object.keys(output),
  denominators:totals.denominators,case_ledger:totals.source_case_ledger,coverage:totals.overlay_coverage}));
