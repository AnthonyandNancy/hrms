import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const lr=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}});
if(lr.status()!==200){console.log('login',lr.status());process.exit(1)}
const get=async(u)=>{const r=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});return{status:r.status(),body:await r.json().catch(()=>null)}};
const detail=await get('/v1/payroll/runs/1');
console.log('run',detail.status,JSON.stringify(detail.body?.data).slice(0,1200));
const emps=await get('/v1/payroll/runs/1/employees');
const items=emps.body?.data?.items??[]; const blocked=items.filter(x=>x.status==='BLOCKED');
console.log('emp total',items.length,'blocked',blocked.length, JSON.stringify(blocked).slice(0,1000));
const snapshots=await get('/v1/payroll/runs/1/inputs');
console.log('inputs',snapshots.status,(snapshots.body?.data?.items??[]).length,JSON.stringify(snapshots.body?.data?.items?.[0]).slice(0,800));
await browser.close();
