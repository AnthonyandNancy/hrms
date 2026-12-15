import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const roles=[['demo.admin',process.env.ADMIN_PASSWORD],['demo.hr',process.env.DEMO_SEED_PASSWORD],['demo.manager',process.env.DEMO_SEED_PASSWORD],['demo.payroll',process.env.DEMO_SEED_PASSWORD]];
const out={generatedAt:new Date().toISOString(),roles:[]};
for(const [username,password] of roles){
  const ctx=await browser.newContext({locale:'zh-CN',timezoneId:'Asia/Shanghai'});
  const lr=await ctx.request.post(BASE+'/v1/auth/login',{data:{username,password},headers:{Accept:'application/json'}});
  if(lr.status()!==200){out.roles.push({username,login:lr.status()});await ctx.close();continue;}
  const get=async(u)=>{const r=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let b=null;try{b=await r.json()}catch{}return{status:r.status(),code:b?.code,data:b?.data,error:b?.error}};
  const rec={username,login:lr.status(),probes:{}};
  for(const id of [1,2,3,18,999999]) rec.probes['GET /v1/employees/'+id]=await get('/v1/employees/'+id);
  rec.probes['GET /v1/employees/1?as_of=2026-12-15']=await get('/v1/employees/1?as_of=2026-12-15');
  rec.probes['GET /v1/employees/1/timeline']=await get('/v1/employees/1/timeline');
  rec.probes['GET /v1/employees?as_of=2026-12-15']=(({status,data})=>({status,total:data?.total}))(await get('/v1/employees?as_of=2026-12-15'));
  rec.probes['GET /v1/org-units/tree']=(({status,data})=>({status,keys:data?Object.keys(data):null}))(await get('/v1/org-units/tree'));
  rec.probes['GET /v1/positions']=(({status,data})=>({status,total:data?.total??null}))(await get('/v1/positions'));
  rec.probes['GET /v1/cases']=(({status,data})=>({status,total:data?.total??null}))(await get('/v1/cases'));
  rec.probes['GET /v1/employments/contracts/expiring']=(({status,data})=>({status,total:data?.total??null}))(await get('/v1/employments/contracts/expiring'));
  rec.probes['GET /v1/payroll/runs']=(({status,data})=>({status,total:data?.total??null}))(await get('/v1/payroll/runs'));
  rec.probes['GET /v1/performance/cycles']=(({status,data})=>({status,total:data?.total??null}))(await get('/v1/performance/cycles'));
  rec.probes['GET /v1/recruitment/candidates']=(({status,data})=>({status,total:data?.total??null}))(await get('/v1/recruitment/candidates'));
  out.roles.push(rec); await ctx.close();
}
fs.writeFileSync(OUT+'/detail-probe.json',JSON.stringify(out,null,2));
for(const r of out.roles){console.log(r.username, JSON.stringify(Object.fromEntries(Object.entries(r.probes).map(([k,v])=>[k,{s:v.status,code:v.code,total:v.total}]))))}
await browser.close();
