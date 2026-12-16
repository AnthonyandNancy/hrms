import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-16-51264229-live'
const S='A11_'+new Date().toISOString().replace(/[-:.TZ]/g,'').slice(4,14)
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
async function login(u,p){const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}});let j=await r.json().catch(()=>({}));let tries=0;while(r.status()===429&&tries<5){await new Promise(x=>setTimeout(x,62000));r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}});j=await r.json().catch(()=>({}));tries++}if(r.status()!==200)throw new Error(u+' login '+r.status());const t=j.data.csrf_token;const raw=async(m,u2,d,k)=>{const h={Accept:'application/json','X-CSRF-Token':t};if(d!==undefined)h['Content-Type']='application/json';if(k)h['Idempotency-Key']=k;const rr=await ctx.request.fetch(BASE+u2,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b}};return{ctx,raw}}
const admin=await login('demo.admin',process.env.ADMIN_PASSWORD)
const uname=`ai_a11_${S.toLowerCase()}`; const pass='REDACTED_TEST_PASSWORD'
const cu=await admin.raw('POST','/v1/users',{username:uname,email:`${uname}@example.test`,display_name:`AI十一批停用测试_${S}`,password:pass,reason:'AI十一批停用复测'},`a11-u-${S}`)
const uid=cu.body?.data?.id
let out={stamp:S,created:cu.status,uid,disable:null,loginAfterDisable:null,loginBody:null,dbStatus:null}
if(uid){
 await new Promise(r=>setTimeout(r,500))
 const dis=await admin.raw('POST',`/v1/users/${uid}/disable`,{reason:'AI十一批停用账号验证'},`a11-dis-${S}`);out.disable=dis.status
 const c=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});const lr=await c.request.post(BASE+'/v1/auth/login',{data:{username:uname,password:pass}});out.loginAfterDisable=lr.status();out.loginBody=await lr.json().catch(()=>({}));await c.close()
 const ex=await admin.raw('GET',`/v1/users?q=${uname}`); const row=(ex.body?.data?.items??[]).find(x=>x.username===uname); out.dbStatus=row?.status??null
}
fs.writeFileSync(`${OUT}/batch11-iam-disable-retest.json`,JSON.stringify(out,null,2));console.log(JSON.stringify(out,null,2))
await admin.ctx.close();await browser.close()
