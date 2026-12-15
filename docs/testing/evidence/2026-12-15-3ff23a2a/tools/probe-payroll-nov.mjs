import pkg from './imports.cjs'; const { chromium } = pkg; import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const lr=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}}); const lj=await lr.json(); if(lr.status()!==200){console.log('login',lr.status());process.exit(1)} const t=lj.data.csrf_token;
const raw=async(m,u,d,k)=>{const h={Accept:'application/json','X-CSRF-Token':t};if(d!==undefined)h['Content-Type']='application/json';if(k)h['Idempotency-Key']=k;const r=await ctx.request.fetch(BASE+u,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};
const get=async u=>{const r=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});return{status:r.status(),body:await r.json().catch(()=>null)}};
const S='AI_TEST_20261215';
const create=await raw('POST','/v1/payroll/runs',{scheme_id:1,period:'2026-11',run_type:'REGULAR',pay_date:'2026-11-30'},`pay-nov-run-${S}`);
console.log('create',create.status,create.body?.code,JSON.stringify(create.body?.data).slice(0,300));
const id=create.body?.data?.id;
if(id){
 const lock=await raw('POST',`/v1/payroll/runs/${id}/lock-inputs`,{},`pay-nov-lock-${S}`);
 console.log('lock',lock.status,lock.body?.data?.status,lock.body?.data?.reason,JSON.stringify(lock.body?.data?.fields));
 const calc=await raw('POST',`/v1/payroll/runs/${id}/calculate`,{},`pay-nov-calc-${S}`);
 console.log('calc',calc.status,JSON.stringify(calc.body?.data).slice(0,500));
 const rr=await get(`/v1/payroll/runs/${id}`);
 console.log('detail status',rr.body?.data?.status,'empCount',rr.body?.data?.employee_count,'blocked',(rr.body?.data?.employees??[]).filter(e=>e.status==='BLOCKED').length,'failed',(rr.body?.data?.employees??[]).filter(e=>e.status==='FAILED').length,'sample',JSON.stringify((rr.body?.data?.employees??[])[0]));
}
await browser.close();
