import pkg from './imports.cjs'; const { chromium } = pkg;
const BASE='http://localhost:5180';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
for(const [u,p] of [['demo.admin',process.env.ADMIN_PASSWORD],['demo.hr',process.env.DEMO_SEED_PASSWORD]]){
 const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
 const lj=await (await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}})).json();
 const get=async(url)=>{const r=await ctx.request.get(BASE+url,{headers:{Accept:'application/json'}});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};
 const perms=await get('/v1/me/permissions');
 const grants=(perms.body?.data?.grants??[]).filter(g=>String(g.capability||'').startsWith('people.contract'));
 console.log('\n'+u,'contract grants:',JSON.stringify(grants));
 for(const url of ['/v1/employments/contracts?as_of=2026-12-15&page=1&page_size=20','/v1/employments/contracts/export?as_of=2026-12-15','/v1/employments/1013/contracts','/v1/employments/1013/contracts/2','/v1/employment-contracts/2/amendments?as_of=2026-12-15']){
  const r=await get(url);console.log(' ',r.status,url,JSON.stringify(r.body?.code),JSON.stringify(r.body?.data)?.slice(0,200));
 }
 await ctx.close();
}
await browser.close();
