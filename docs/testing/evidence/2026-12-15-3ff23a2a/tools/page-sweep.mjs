import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180';
const OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const password=process.env.ADMIN_PASSWORD;
const pages=[
 ['/workspace','workspace'],['/forbidden','forbidden'],['/not-found','not-found'],['/dashboard','dashboard'],['/reports','reports'],
 ['/hr/employees','hr-employees'],['/hr/departments','hr-departments'],['/hr/positions','hr-positions'],['/hr/movements','hr-movements'],
 ['/hr/contracts','hr-contracts'],['/attendance','attendance'],['/leave','leave'],['/overtime','overtime'],['/travel','travel'],
 ['/payroll','payroll'],['/performance','performance'],['/recruitment/requests','recruitment-requests'],['/recruitment/candidates','recruitment-candidates'],
 ['/training','training'],['/notices','notices'],['/account','account'],['/system/users','system-users'],['/system/roles','system-roles'],
 ['/system/pages','system-pages'],['/system/permissions','system-permissions'],['/workflow','workflow'],['/benefits','benefits'],
 ['/system/settings','system-settings'],['/notifications','notifications'],['/system/audit','system-audit'],
];
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const ctx=await browser.newContext({locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:1440,height:900}});
const page=await ctx.newPage();
const login=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password},headers:{Accept:'application/json'}});
if(login.status()!==200){console.error('login failed',login.status());process.exit(1)}
const results=[];
for(const [route,name] of pages){
  const consoleErrors=[],bad=[]; const cur={route,name,consoleErrors,bad};
  const onConsole=m=>{if(m.type()==='error')consoleErrors.push(m.text().slice(0,500))};
  const onResponse=r=>{if(r.url().includes('/v1/')&&r.status()>=400)bad.push({status:r.status(),method:r.request().method(),url:r.url().replace(BASE,'')})};
  page.on('console',onConsole); page.on('response',onResponse);
  const t0=Date.now();
  let navError=null;
  try{ await page.goto(BASE+route,{waitUntil:'networkidle',timeout:30000}); }catch(e){navError=String(e).slice(0,300)}
  await page.waitForTimeout(500);
  const inspect=await page.evaluate(()=>{
    const vis=e=>{const r=e.getBoundingClientRect();const s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
    const txt=e=>(e.innerText||e.textContent||'').trim().replace(/\s+/g,' ').slice(0,120);
    const buttons=[...document.querySelectorAll('button')].filter(vis).map(b=>({text:txt(b),disabled:b.disabled,aria:b.getAttribute('aria-label')}));
    const inputs=[...document.querySelectorAll('input,textarea,select')].filter(vis).map(i=>({tag:i.tagName.toLowerCase(),type:i.getAttribute('type'),name:i.getAttribute('name'),placeholder:i.getAttribute('placeholder'),aria:i.getAttribute('aria-label'),disabled:i.disabled}));
    const tables=document.querySelectorAll('.el-table').length;
    const rows=document.querySelectorAll('.el-table__body tbody tr').length;
    const tabs=[...document.querySelectorAll('.el-tabs__item,[role="tab"]')].filter(vis).map(t=>txt(t));
    const empty=[...document.querySelectorAll('.el-empty__description,.el-empty__image')].length;
    const alerts=[...document.querySelectorAll('.el-alert,.el-message,.el-message-box__message,[role="alert"]')].filter(vis).map(a=>txt(a));
    const main=document.querySelector('main')||document.body;
    const bodyText=(main.innerText||'').replace(/\s+/g,' ').trim();
    return {url:location.href,title:document.title,h1:[...document.querySelectorAll('h1')].filter(vis).map(txt),h2:[...document.querySelectorAll('h2')].filter(vis).map(txt).slice(0,20),
      buttons:buttons.slice(0,80),buttonCount:buttons.length,inputs:inputs.slice(0,60),inputCount:inputs.length,tables,rows,tabs:tabs.slice(0,30),empty,alerts,
      textLen:bodyText.length,textHead:bodyText.slice(0,500),loading:document.querySelectorAll('.el-loading-mask').length,
      errorText:/加载失败|无法加载|服务器错误|出错了|请求失败|TypeError|ReferenceError|该页面暂无/.test(bodyText)?bodyText.slice(0,300):null};
  });
  Object.assign(cur,{durationMs:Date.now()-t0,navError,...inspect});
  results.push(cur);
  page.off('console',onConsole); page.off('response',onResponse);
}
// Detail routes: discover current valid IDs from admin list APIs
const get=async(u)=>{const r=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};
const emp=await get('/v1/employees?page=1&page_size=1&as_of=2026-12-15');
const empId=emp.body?.data?.items?.[0]?.employment_id ?? emp.body?.data?.items?.[0]?.id;
const detailRoutes=[];
if(empId) detailRoutes.push(['/hr/employees/'+empId,'employee-detail']);
const cases=await get('/v1/cases?page=1&page_size=1');
const caseId=cases.body?.data?.items?.[0]?.id ?? cases.body?.data?.items?.[0]?.case_id;
if(caseId) detailRoutes.push(['/hr/movements/'+caseId,'hr-movements-by-id'],['/workflow/cases/'+caseId,'workflow-case-detail']);
const contracts=await get('/v1/employments/contracts/expiring?page=1&page_size=1');
const cid=contracts.body?.data?.items?.[0]?.id;
if(cid) detailRoutes.push(['/hr/contracts/'+cid,'hr-contracts-by-id']);
const runs=await get('/v1/payroll/runs?page=1&page_size=1');
const rid=runs.body?.data?.items?.[0]?.id;
if(rid) detailRoutes.push(['/payroll/runs/'+rid,'payroll-run-detail']);
const cycles=await get('/v1/performance/cycles?page=1&page_size=1');
const cyc=cycles.body?.data?.items?.[0]?.id;
if(cyc) detailRoutes.push(['/performance/cycles/'+cyc,'performance-cycle-detail']);
const cands=await get('/v1/recruitment/candidates?page=1&page_size=1');
const cand=cands.body?.data?.items?.[0]?.id;
if(cand) detailRoutes.push(['/recruitment/candidates/'+cand,'recruitment-candidates-by-id']);
const syspages=await get('/v1/system/pages?page=1&page_size=10');
detailRoutes.push(['/system/pages/system-users/permissions','system-page-ui-permissions']);
for(const [route,name] of detailRoutes){
  const consoleErrors=[],bad=[];const cur={route,name,consoleErrors,bad};
  const onConsole=m=>{if(m.type()==='error')consoleErrors.push(m.text().slice(0,500))};
  const onResponse=r=>{if(r.url().includes('/v1/')&&r.status()>=400)bad.push({status:r.status(),method:r.request().method(),url:r.url().replace(BASE,'')})};
  page.on('console',onConsole);page.on('response',onResponse);
  try{await page.goto(BASE+route,{waitUntil:'networkidle',timeout:30000})}catch(e){cur.navError=String(e).slice(0,300)}
  await page.waitForTimeout(500);
  const inspect=await page.evaluate(()=>{const txt=e=>(e.innerText||e.textContent||'').trim().replace(/\s+/g,' ').slice(0,120);const main=document.querySelector('main')||document.body;return{url:location.href,title:document.title,h1:[...document.querySelectorAll('h1')].map(txt),buttonCount:document.querySelectorAll('button').length,rows:document.querySelectorAll('.el-table__body tbody tr').length,textHead:(main.innerText||'').replace(/\s+/g,' ').trim().slice(0,400)}});
  Object.assign(cur,inspect);results.push(cur);page.off('console',onConsole);page.off('response',onResponse);
}
const summary={generatedAt:new Date().toISOString(),total:results.length,pages:results.map(r=>({route:r.route,name:r.name,url:r.url,title:r.title,h1:r.h1?.slice(0,2),buttons:r.buttonCount,inputs:r.inputCount,tables:r.tables,rows:r.rows,console:r.consoleErrors,httpBad:r.bad,navError:r.navError,errorText:r.errorText}))};
fs.writeFileSync(OUT+'/page-sweep.json',JSON.stringify({summary,results},null,2));
console.log(JSON.stringify(summary,null,2));
await browser.close();
