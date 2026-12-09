// Functional observation of normal product UI on the audited local synthetic deployment.
// No storage state, traces, credentials, response values of business rows, or write commands in the evidence.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
const { chromium } = createRequire(resolve('frontend/package.json'))('@playwright/test');
const origin='http://localhost:5180', sha='f75f088e43251a6ac4fbe4cf64c8c599081c5391';
const safeQ='AI_AUDIT_NO_MATCH_20261209', businessDate='2026-12-09';
if(!process.env.PLAYWRIGHT_BROWSERS_PATH)process.env.PLAYWRIGHT_BROWSERS_PATH='D:/Develop/playwright-browsers';
const requireFullVersion = process.argv.includes('--filter-read');
const out={source:'independent local Playwright Chromium (not MCP); normal UI on the same audited deployment',businessDate,started:new Date().toISOString(),observations:[],unexpectedWrites:[],errors:[],cleanup:{}};
const pth=x=>new URL(x.url()).pathname;
const norm=x=>x.replace(/\/\d+(?=\/|$)/g,'/{id}');
const allowParams=new Set(['as_of','page','page_size','sort','direction','view','filter','within_days','state']);
function details(r,j={}){
 return {path:norm(pth(r)),http:r.status(),code:j.code??j.error?.code??null,requestId:j.request_id??r.headers()['x-request-id']??null,ms:Math.round(r.request().timing().responseEnd)};
}
let browser,context,page,stage='launch',logged=false;
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({timezoneId:'Asia/Singapore'});page=await context.newPage();
 // Keep this run to same-origin reads and ordinary UI sign-in/sign-out.
 await page.route('**/*', async route => {
   const request=route.request(), uri=new URL(request.url());
   const reads=['GET','HEAD','OPTIONS'].includes(request.method());
   const own=uri.origin===origin;
   const auth=own&&request.method()==='POST'&&['/v1/auth/login','/v1/auth/logout'].includes(uri.pathname);
   if(own&&(reads||auth))return route.continue();
   return route.abort();
 });
 const go=uri=>page.goto(origin+uri,{waitUntil:'domcontentloaded',timeout:14000});
 const wait=(endpoint,verb='GET',timeout=8500)=>page.waitForResponse(r=>r.request().method()===verb&&(typeof endpoint==='string'?pth(r)===endpoint:endpoint.test(pth(r))),{timeout});
 const t=k=>page.getByTestId(k), inp=k=>page.locator('input[data-testid="'+k+'"], [data-testid="'+k+'"] input');
 const vis=l=>l.waitFor({state:'visible',timeout:6000});
 let recording=true;
 page.on('request',r=>{
   const p=pth(r);
   if(recording&&p.startsWith('/v1/')&&!['GET','HEAD','OPTIONS'].includes(r.method())&&!['/v1/auth/login','/v1/auth/logout'].includes(p))out.unexpectedWrites.push({path:norm(p),method:r.method()});
 });
 page.on('pageerror',e=>out.errors.push({page:norm(new URL(page.url()).pathname),type:e.name}));
 stage='deployment';
 const check=await context.request.get(origin+'/v1/meta',{maxRedirects:0,timeout:6500});
 const meta=(await check.json()).data??{};
 const matchesBackend=meta.commit===sha;
 const local=meta.environment==='local';
 out.provenance={http:check.status(),matchesBackend,local};
 if(requireFullVersion)out.provenance.spaApiMetaMatches=meta.spa_build_sha===sha;
 if(!check.ok()||!matchesBackend||!local||(requireFullVersion&&!out.provenance.spaApiMetaMatches))throw Error('unverified target');
 stage='credentials';
 let password=execFileSync('docker',['exec','factoryhr-php-app-1','sh','-c','if [ "$APP_ENV" = local ]; then printf "%s" "$DEMO_SEED_PASSWORD"; fi'],{stdio:['ignore','pipe','ignore'],timeout:7000,encoding:'utf8'});
 if(typeof password!=='string'||password.length<12)throw Error('synthetic demo credential unavailable');
 stage='login';
 await go('/login');await page.locator('#login-username').fill('demo.admin');await page.locator('#login-password').fill(password);password=undefined;
 const pending=wait('/v1/me/permissions','GET',12000).catch(()=>null);
 const [login]=await Promise.all([wait('/v1/auth/login','POST'),page.getByRole('button',{name:'登录',exact:true}).click({timeout:5000})]);
 out.login={...details(login),bodyRead:false};logged=login.ok();if(!logged)throw Error('login rejected');
 const pr=await pending;if(!pr?.ok())throw Error('permissions unavailable');
 stage='ready';
 await page.waitForURL(u=>u.pathname==='/dashboard',{timeout:8500});
 const spa=await page.locator('meta[name="hrms-build-sha"]').getAttribute('content').catch(()=>null);
 out.provenance.spaMatches=spa==null?null:spa===sha;
 out.provenance.browserZone=await page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone);
 const extract=async(r,paths=[])=>{
   const j=await r.json().catch(()=>({}));const d=j.data??{};
   const keys=[...paths,'items','rows','definitions','flags','roles','permissions'];
   const dataRows=Array.isArray(d)?d:keys.map(k=>d[k]).find(Array.isArray);
   const info={...details(r,j),bodyList:Array.isArray(dataRows),total:Number.isInteger(d.total)?d.total:null,count:dataRows?.length??null,partial:d.partial===true};
   info.query=Object.fromEntries([...new URL(r.url()).searchParams].filter(([k,v])=>allowParams.has(k)||(v===safeQ&&['q','name','action','action_prefix','event_type','code'].includes(k))));
   return {data:d,rows:dataRows??[],info};
 };
 const ok=x=>x.info.http===200&&x.info.code==='OK';
 const mList=x=>ok(x)&&x.info.bodyList;
 let evidence=null;
 const take=async(endpoint,action,keys)=>{const [r]=await Promise.all([wait(endpoint),action()]);const x=await extract(r,keys);evidence.network.push(x.info);return x};
 const invoke=async(id,pageTemplate,fn)=>{
   evidence={id,pageTemplate,network:[]};out.observations.push(evidence);
   if(out.unexpectedWrites.length){Object.assign(evidence,{status:'BLOCKED',reason:'unexpected_write_observed'});return}
   try{const o=await fn();Object.assign(evidence,{...o,status:o.status??(o.pass?'PASS':'FAIL')});delete evidence.pass}
   catch(err){Object.assign(evidence,{status:'UNVERIFIED',toolError:err.name,finalPath:norm(new URL(page.url()).pathname)})}
 };
 const observeRows=async(sel,empty,n)=>{
   if(n===0){await vis(empty);return {shown:0,empty:true};}
   await vis(page.locator(sel).first());
   return {shown:await page.locator(sel).count(),empty:await empty.isVisible()};
 };
 const roots={report:'report-catalog', workflow:'workflow-empty'};
 const noMoreWrites=()=>out.unexpectedWrites.length===0;
 const mode=process.argv.slice(2).find(flag=>Object.hasOwn({
   '--retest':1,'--final-read':1,'--targeted-read':1,'--filter-read':1,
 },flag));
 if(mode) {
   const {run}=await import({
     '--retest':'./governance-readonly-retest-body.mjs',
     '--final-read':'./governance-readonly-final-body.mjs',
     '--targeted-read':'./governance-readonly-targeted-body.mjs',
     '--filter-read':'./governance-readonly-filter-body.mjs',
   }[mode]);
   await run({page,t,inp,vis,go,wait,take,extract,invoke,ok,mList,observeRows,safeQ,noMoreWrites,
     loginRequestId:out.login.requestId,syncNetwork: infos=>evidence.network.push(...infos)});
 } else {
 await invoke('LIVE-BASE-001','/workspace',async()=>{
   const x=await take('/v1/me/workspace',()=>go('/workspace'));
   const list=t('workspace-shortcuts');await vis(list);
   const rendered=await list.locator('[data-testid^="workspace-shortcut-"]').count();
   const identity=(await t('workspace-username').innerText()).trim()===x.data.actor?.username&&x.data.actor?.username==='demo.admin';
   const items=Array.isArray(x.data.shortcuts)?x.data.shortcuts.length:null;
   return {pass:ok(x)&&identity&&items!==null&&rendered===items&&x.data.businessDate===businessDate,identity,shortcutsApi:items,shortcutsUi:rendered,businessDate:x.data.businessDate};
 });
 await invoke('LIVE-RPT-001','/reports',async()=>{
   const x=await take('/v1/reporting/definitions',()=>go('/reports'));
   const list=t(roots.report);await vis(list);
   const shown=await list.locator('[data-testid^="report-definition-"]').count();
   const selected=await list.locator('[data-testid^="report-definition-"][aria-current="page"]').count();
   const idle=await t('report-idle').isVisible();
   return {pass:mList(x)&&shown>0&&shown===x.rows.length&&selected===1&&idle,shown,selected,idle};
 });
 await invoke('LIVE-RPT-002','/reports',async()=>{
   const option=t(roots.report).locator('[data-testid^="report-definition-"]:not([aria-current="page"])').first();
   if(!await option.isVisible())return {status:'BLOCKED',reason:'no alternative catalog option observed'};
   const key=(await option.getAttribute('data-testid')).slice('report-definition-'.length);
   await option.click({timeout:5000});await page.waitForURL(u=>u.searchParams.get('report')===key,{timeout:5000});
   const x=await take('/v1/reporting/definitions',()=>page.reload({waitUntil:'domcontentloaded',timeout:11000}));
   const entry=t('report-definition-'+key);await vis(entry);
   const reselected=(await entry.getAttribute('aria-current'))==='page';
   const listed=x.rows.some(row=>row.code===key||row.definition_code===key);
   return {pass:mList(x)&&reselected&&listed&&noMoreWrites(),reselected,listed,noReportRun:noMoreWrites()};
 });
 await invoke('LIVE-WF-001','/workflow',async()=>{
   const [a,b]=await Promise.all([wait('/v1/cases'),wait('/v1/tasks/my'),go('/workflow')]);
   const [cases,tasks]=await Promise.all([extract(a),extract(b)]);
   evidence.network.push(cases.info,tasks.info);
   const ui=await observeRows('[data-testid^="workflow-case-row-"]',t(roots.workflow),cases.rows.length);
   const active=await t('workflow-view-my_approvals').getAttribute('aria-pressed')==='true';
   return {pass:mList(cases)&&mList(tasks)&&cases.info.query.view==='my_approvals'&&ui.shown===cases.rows.length&&active,ui,active};
 });
 for(const [caseId,view] of [['LIVE-WF-002','my_requests'],['LIVE-WF-004','my_decided'],['LIVE-WF-005','my_cc']]){
   await invoke(caseId,'/workflow',async()=>{
     const button=t('workflow-view-'+view);
     const x=await take('/v1/cases',()=>button.click({timeout:5000}));
     const ui=await observeRows('[data-testid^="workflow-case-row-"]',t(roots.workflow),x.rows.length);
     const active=await button.getAttribute('aria-pressed')==='true';
     return {pass:mList(x)&&x.info.query.view===view&&ui.shown===x.rows.length&&active,ui,active};
   });
   if(view==='my_requests') await invoke('LIVE-WF-003','/workflow/cases/:id',async()=>{
     const link=page.locator('[data-testid^="workflow-case-link-"]').first();
     if(!await link.isVisible())return {status:'BLOCKED',reason:'no visible case in the sampled own queue'};
     const href=await link.getAttribute('href');
     if(!/^\/workflow\/cases\/\d+$/.test(href))return {status:'UNVERIFIED',reason:'case link not a recognized navigation'};
     const id=href.split('/').at(-1);
     const [one,two]=await Promise.all([wait('/v1/cases/'+id),wait('/v1/cases/'+id+'/timeline'),link.click({timeout:5000})]);
     const [detail,timeline]=await Promise.all([extract(one),extract(two)]);
     evidence.network.push(detail.info,timeline.info);
     await vis(t('workflow-case-summary'));await vis(t('workflow-timeline-panel'));
     const sameSubject=String(detail.data.id??detail.data.case_id)===id&&String(timeline.data.case_id)===id;
     const rendered=await t('workflow-timeline').locator('li').count();
     await page.goBack({waitUntil:'domcontentloaded',timeout:10000});
     return {pass:ok(detail)&&mList(timeline)&&sameSubject&&rendered===timeline.rows.length,sameSubject,rendered};
   });
 }
 await invoke('LIVE-NOTICE-001','/notices',async()=>{
   const x=await take('/v1/engagement/notices',()=>go('/notices'));
   const ui=await observeRows('[data-testid^="notice-item-"]',page.getByText('暂无公告',{exact:true}),x.rows.length);
   return {pass:mList(x)&&x.info.query.filter==='all'&&ui.shown===x.rows.length,ui};
 });
 await invoke('LIVE-NOTICE-002','/notices',async()=>{
   await t('notice-filter-select').locator('.el-select__wrapper').click({timeout:4500});
   await t('notice-filter-trash').click({timeout:4500});
   const x=await take('/v1/engagement/notices',()=>t('notice-filter-submit').click({timeout:5000}));
   const ui=await observeRows('[data-testid^="notice-item-"]',page.getByText('回收站为空',{exact:true}),x.rows.length);
   const reset=await take('/v1/engagement/notices',()=>t('notice-filter-reset').click({timeout:5000}));
   const resetUi=await observeRows('[data-testid^="notice-item-"]',page.getByText('暂无公告',{exact:true}),reset.rows.length);
   return {pass:mList(x)&&mList(reset)&&x.info.query.filter==='trash'&&reset.info.query.filter==='all'&&ui.shown===x.rows.length&&resetUi.shown===reset.rows.length,ui,resetUi,noNoticeMutation:noMoreWrites()};
 });
 await invoke('LIVE-INBOX-001','/notifications',async()=>{
   const x=await take('/v1/engagement/notifications',()=>go('/notifications'));
   const ui=await observeRows('[data-testid^="notification-row-"]',t('notification-empty'),x.rows.length);
   return {pass:mList(x)&&Array.isArray(x.data)&&ui.shown===x.rows.length,ui};
 });
 await invoke('LIVE-SET-001','/system/settings',async()=>{
   const x=await take('/v1/system/company-profile',()=>go('/system/settings'));
   await vis(inp('settings-company-country'));
   const zoneMatches=x.data.timezone==='Asia/Shanghai'&&(await t('settings-company-timezone').innerText()).includes('中国标准时间（上海）');
   const countryMatches=x.data.country_code===await inp('settings-company-country').inputValue();
   const currencyMatches=x.data.currency_code===await inp('settings-company-currency').inputValue();
   return {pass:ok(x)&&zoneMatches&&countryMatches&&currencyMatches,zoneMatches,countryMatches,currencyMatches};
 });
 await invoke('LIVE-SET-002','/system/settings',async()=>{
   const x=await take('/v1/platform/features',()=>t('settings-tabs').getByRole('tab',{name:'参数',exact:true}).click({timeout:5000}));
   const region=t('settings-feature-flags');await vis(region.locator('[data-testid^="settings-flag-"]').first());
   const flags=['payroll_enabled','time_enabled','self_service_enabled','recruitment_enabled','export_enabled'];
   const values={};
   for (const row of x.rows.filter(row=>flags.includes(row.flag))) {
     const state=await t('settings-flag-'+row.flag).getByRole('switch').getAttribute('aria-checked',{timeout:3500});
     values[row.flag]={api:row.enabled,ui:state==='true',hasState:state==='false'||state==='true'};
   }
   const uiCount=await region.locator('[data-testid^="settings-flag-"]').count();
   return {pass:mList(x)&&uiCount===5&&Object.keys(values).length===5&&Object.values(values).every(v=>v.hasState&&v.api===false&&v.ui===false),uiCount,values,flagsChanged:!noMoreWrites()};
 });
 await invoke('LIVE-ADM-001','/system/users',async()=>{
   const x=await take('/v1/users',()=>go('/system/users'));
   const ui=await observeRows('[data-testid="user-display-name"]',page.getByText('当前筛选下没有用户',{exact:true}),x.rows.length);
   return {pass:mList(x)&&x.info.query.page==='1'&&x.info.total===7&&x.rows.length===ui.shown,ui,newUserControl:await t('user-create').isVisible()};
 });
 await invoke('LIVE-ADM-002','/system/users',async()=>{
   await inp('user-search').fill(' '+safeQ+' ');
   const submit=t('user-filters').getByRole('button',{name:'查询',exact:true});
   const x=await take('/v1/users',()=>submit.click({timeout:5000}));
   const empty=page.getByText('当前筛选下没有用户',{exact:true});
   const ui=await observeRows('[data-testid="user-display-name"]',empty,x.rows.length);
   const reset=await take('/v1/users',()=>t('user-filter-reset').click({timeout:5000}));
   const resetUi=await observeRows('[data-testid="user-display-name"]',empty,reset.rows.length);
   return {pass:mList(x)&&mList(reset)&&x.info.query.q===safeQ&&x.info.total===0&&ui.empty&&resetUi.shown===reset.rows.length&&reset.info.total===7,ui,resetUi};
 });
 await invoke('LIVE-ADM-003','/system/roles',async()=>{
   const x=await take('/v1/roles',()=>go('/system/roles'));
   const row=t('role-row-SUPER_ADMIN');await vis(row);
   const selector='[data-testid^="role-row-"]';
   const displayed=await page.locator(selector).count();
   const apiProtected=x.rows.some(r=>r.code==='SUPER_ADMIN'&&r.protected===true);
   const uiProtected=(await row.innerText()).includes('系统保护');
   await inp('role-search-keyword').fill('SUPER_ADMIN');await t('role-search-submit').click({timeout:5000});
   await page.waitForFunction(()=>document.querySelectorAll('[data-testid^="role-row-"]').length===1,null,{timeout:4500});
   const single=await row.isVisible();
   await t('role-search-reset').click({timeout:5000});
   await page.waitForFunction(n=>document.querySelectorAll('[data-testid^="role-row-"]').length===n,displayed,{timeout:4500});
   return {pass:mList(x)&&x.rows.length===displayed&&apiProtected&&uiProtected&&single&&noMoreWrites(),displayed,apiProtected,uiProtected,filteredProtectedOnly:single};
 });
 await invoke('LIVE-ADM-004','/system/pages',async()=>{
   const x=await take('/v1/system/pages',()=>go('/system/pages'),['pages']);
   const table=t('system-pages-table');await vis(table.locator('tbody tr.el-table__row').first());
   const shown=await table.locator('tbody tr.el-table__row').count();
   const footer=await table.locator('.el-pagination').innerText().catch(()=>'');
   const version=Number(x.data.catalog_version??0);
   const configControl=await table.locator('[data-testid^="page-ui-permissions-"]').filter({visible:true}).count();
   return {pass:mList(x)&&version>0&&shown>0&&x.info.total>=x.rows.length&&configControl>0,shown,version,hasPagination:footer.length>0,configControl};
 });
 await invoke('LIVE-ADM-005','/system/pages/:pageCode/permissions',async()=>{
   const control=t('system-pages-table').locator('[data-testid^="page-ui-permissions-"]').filter({visible:true}).first();
   if(!await control.isVisible())return {status:'BLOCKED',reason:'no ordinary visible UI permissions entry'};
   const testId=await control.getAttribute('data-testid'),code=testId.slice('page-ui-permissions-'.length);
   const x=await take('/v1/system/pages/'+encodeURIComponent(code)+'/ui-permissions',()=>control.click({timeout:5000}),['permissions']);
   await vis(t('system-page-ui-permissions-view'));
   const ui=await observeRows('[data-testid^="page-ui-permission-detail-"]',t('page-ui-permission-empty'),x.rows.length);
   const samePage=decodeURIComponent(new URL(page.url()).pathname)==='/system/pages/'+code+'/permissions';
   return {pass:mList(x)&&samePage&&ui.shown===x.rows.length,ui,samePage,noPermissionMutation:noMoreWrites()};
 });
 await invoke('LIVE-ADM-006','/system/permissions',async()=>{
   const x=await take('/v1/system/permissions',()=>go('/system/permissions'),['permissions']);
   const table=t('system-permissions-table');await vis(table.locator('tbody tr.el-table__row').first());
   const shown=await table.locator('tbody tr.el-table__row').count();
   return {pass:mList(x)&&shown===x.rows.length&&Number(x.data.catalog_version)>0,shown,catalogVersion:Number(x.data.catalog_version??0)};
 });
 await invoke('LIVE-ADM-007','/system/audit',async()=>{
   const x=await take('/v1/audit/events',()=>go('/system/audit'),['events']);
   const empty=t('audit-empty');
   const ui=await observeRows('[data-testid="audit-table"] tbody tr.el-table__row',empty,x.rows.length);
   return {pass:mList(x)&&ui.shown===x.rows.length&&x.info.total>=x.rows.length,ui};
 });
 await invoke('LIVE-ACC-001','/account',async()=>{
   const [me,sessions,mfa]=await Promise.all([wait('/v1/me'),wait('/v1/auth/sessions'),wait('/v1/auth/mfa/status'),go('/account')]);
   const [actor,loginSessions,factor]=await Promise.all([extract(me),extract(sessions,['sessions']),extract(mfa)]);
   evidence.network.push(actor.info,loginSessions.info,factor.info);
   await vis(t('account-profile-facts'));await vis(t('mfa-section'));
   const identity=actor.data.username==='demo.admin';
   const passwordEntry=await t('open-change-password').isEnabled();
   const sessionArea=await t('account-sessions').isVisible();
   return {pass:ok(actor)&&mList(loginSessions)&&ok(factor)&&identity&&passwordEntry&&sessionArea,identity,passwordEntry,sessionArea,readOnly:true};
 });
 }
 stage='done';
}catch(err){out.blockedAt=stage;out.toolError=err.name;}
finally{
 if(logged&&page){
   try{
     await page.goto(origin+'/account',{waitUntil:'domcontentloaded',timeout:10000});
     await page.getByRole('button',{name:'打开账户菜单',exact:true}).click({timeout:5500});
     await page.getByText('退出登录',{exact:true}).filter({visible:true}).click({timeout:5000});
     const [logout]=await Promise.all([page.waitForResponse(r=>pth(r)==='/v1/auth/logout'&&r.request().method()==='POST',{timeout:8000}),page.getByRole('button',{name:'退出',exact:true}).click({timeout:5500})]);
     await page.waitForURL(u=>u.pathname==='/login',{timeout:5500});
     out.cleanup.logout={...details(logout),bodyRead:false,redirect:new URL(page.url()).pathname};
     const [after]=await Promise.all([page.waitForResponse(r=>pth(r)==='/v1/me'&&r.status()===401,{timeout:8000}),page.goto(origin+'/account',{waitUntil:'domcontentloaded',timeout:10000})]);
     await page.waitForURL(u=>u.pathname==='/login',{timeout:5500});
     out.cleanup.after={...details(after),bodyRead:false,redirect:new URL(page.url()).pathname,returnPath:new URL(page.url()).searchParams.get('redirect')};
   }catch(err){out.cleanup.toolError=err.name;}
 }
 if(context){await context.close();out.cleanup.contextClosed=true;}
 if(browser){await browser.close();out.cleanup.browserClosed=true;}
 out.finished=new Date().toISOString();
 process.stdout.write(JSON.stringify(out,null,2)+'\n');
}
