import pkg from './imports.cjs'; const { chromium } = pkg;
const BASE='http://localhost:5180';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const lj=await (await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}})).json(); const t=lj.data.csrf_token;
const raw=async(m,url,d,key)=>{const h={Accept:'application/json','X-CSRF-Token':t};if(d!==undefined)h['Content-Type']='application/json';if(key)h['Idempotency-Key']=key;const r=await ctx.request.fetch(BASE+url,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};
// Use existing employee 1 (not archived) to test archive then repeat archive scenario; note admin archive itself 500 due BUG-0129, so use demo.hr company-only to test period logic
const hrCtx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const hj=await (await hrCtx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.hr',password:process.env.DEMO_SEED_PASSWORD}})).json(); const ht=hj.data.csrf_token;
const hraw=async(m,url,d,key)=>{const h={Accept:'application/json','X-CSRF-Token':ht};if(d!==undefined)h['Content-Type']='application/json';if(key)h['Idempotency-Key']=key;const r=await hrCtx.request.fetch(BASE+url,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};
// pick an existing active employment not 1013 (id 2)
const empId=2;
console.log('archive1',JSON.stringify(await hraw('DELETE',`/v1/employees/${empId}`,{reason:'AI测试归档周期-1'})).slice(0,300));
const r1=await hrCtx.request.get(BASE+`/v1/employees/${empId}/timeline`,{headers:{Accept:'application/json'}});
console.log('timeline',r1.status());
console.log('restore1',JSON.stringify(await hraw('POST',`/v1/employees/${empId}/restore`,{reason:'AI测试恢复周期-1'},`restore-test-${empId}-1`)).slice(0,300));
console.log('archive2',JSON.stringify(await hraw('DELETE',`/v1/employees/${empId}`,{reason:'AI测试归档周期-2'})).slice(0,400));
await browser.close();
