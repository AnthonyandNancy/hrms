import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const ctx=await browser.newContext({locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:1440,height:900}});
const page=await ctx.newPage();
const lr=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD},headers:{Accept:'application/json'}});
if(lr.status()!==200) throw new Error('login '+lr.status());
const get=async(u)=>{const r=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};
const out={};
out.me=await get('/v1/me');
out.permissions=await get('/v1/me/permissions');
out.pages=await get('/v1/system/pages?page=1&page_size=100');
out.capabilities=await get('/v1/capabilities?page=1&page_size=200');
out.roles=await get('/v1/roles?page=1&page_size=100');
out.users=await get('/v1/users?page=1&page_size=100');
out.workspace=await get('/v1/me/workspace');
fs.writeFileSync(OUT+'/admin-baseline.json',JSON.stringify(out,null,2));
for(const [k,v] of Object.entries(out)){
 const d=v.body?.data; console.log(k,v.status,Array.isArray(d)?('array '+d.length):(d?Object.keys(d).join(','):''), d?.total?('total '+d.total):'');
 if(k==='capabilities') console.log('capabilities data keys', Array.isArray(d)?'array':(d?Object.keys(d):null), Array.isArray(d?.items)?'items '+d.items.length:'');
}
await browser.close();
