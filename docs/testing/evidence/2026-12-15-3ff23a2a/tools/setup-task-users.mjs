import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const lr=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}});
const login=await lr.json();
const csrf=login.data.csrf_token;
const H={'Accept':'application/json','Content-Type':'application/json','X-CSRF-Token':csrf};
const call=async(method,url,data,key)=>{const headers={...H};if(key)headers['Idempotency-Key']=key;const r=await ctx.request.fetch(BASE+url,{method,headers,data:data?JSON.stringify(data):undefined});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};
const out={loginStatus:lr.status(),steps:[]};
const get=async(u)=>{const r=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};

// Check key read endpoints with proper params
const readsAu={
 'GET /v1/time/calendars?year=2026':await get('/v1/time/calendars?year=2026'),
 'GET /v1/travel/requests?employment_id=1':await get('/v1/travel/requests?employment_id=1'),
 'GET /v1/time/attendance/records?from=2026-12-01&to=2026-12-15&employment_id=1':await get('/v1/time/attendance/records?from=2026-12-01&to=2026-12-15&employment_id=1'),
 'GET /v1/time/leave/ledger?employment_id=1&leave_type=ANNUAL':await get('/v1/time/leave/ledger?employment_id=1&leave_type=ANNUAL'),
 'GET /v1/time/leave/reports/summary?from=2026-12-01&to=2026-12-15':await get('/v1/time/leave/reports/summary?from=2026-12-01&to=2026-12-15'),
 'GET /v1/travel/reports/summary?from=2026-12-01&to=2026-12-15':await get('/v1/travel/reports/summary?from=2026-12-01&to=2026-12-15'),
 'GET /v1/time/punches?from=2026-12-01&to=2026-12-15&employment_id=1':await get('/v1/time/punches?from=2026-12-01&to=2026-12-15&employment_id=1'),
 'GET /v1/org-units/1/impact?new_parent_id=2&as_of=2026-12-15':await get('/v1/org-units/1/impact?new_parent_id=2&as_of=2026-12-15'),
 'GET /v1/payroll/rules?scheme_item_id=1':await get('/v1/payroll/rules?scheme_item_id=1'),
};
out.reads=Object.fromEntries(Object.entries(readsAu).map(([k,v])=>[k,{status:v.status,code:v.body?.code,total:v.body?.data?.total??null}]));

// Create synthetic department, position, user (no employee creation) to validate normal CRUD and account permissions
const suffix='AI_TEST_20261215';
const deptBody={code:`AI_TEST_DEPT_${suffix}`,name:`AI测试部门_${suffix}`,parent_id:1,type:'DEPARTMENT',status:'ACTIVE',valid_from:'2026-12-15'};
const dept=await call('POST','/v1/departments',deptBody,`dept-${suffix}-1`);
out.steps.push({name:'create_department',status:dept.status,code:dept.body?.code,data:dept.body?.data});
await browser.close();
fs.writeFileSync(OUT+'/setup-task-users.json',JSON.stringify(out,null,2));
console.log(JSON.stringify(out,null,2).slice(0,4000));
