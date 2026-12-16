import pkg from './imports.cjs'
const { chromium } = pkg
const BASE='http://localhost:5180'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}})
let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}})
const j=await r.json();const t=j.data.csrf_token
const get=async(url)=>{const x=await ctx.request.get(BASE+url,{headers:{Accept:'application/json'}});let b=null;try{b=await x.json()}catch{}return{status:x.status(),body:b,reqId:x.headers()['x-request-id']}}
for(const [k,u] of Object.entries({
  asof20270114:'/v1/employees?as_of=2027-01-14&page_size=100&include_archived=1',
  asof20270115:'/v1/employees?as_of=2027-01-15&page_size=100&include_archived=1',
  asof20261215:'/v1/employees?as_of=2026-12-15&include_archived=1&page_size=100',
  q20270114:'/v1/employees?q=AI_REHIRE_20261215233621&as_of=2027-01-14&include_archived=1',
  q20261216:'/v1/employees?q=AI_REHIRE_20261215233621&as_of=2026-12-16&include_archived=1',
})){
  const x=await get(u);console.log(k,x.status,x.body?.code,x.body?.data?.total,JSON.stringify(x.body?.data?.reason??x.body?.data?.fields??null))
}
await ctx.close();await browser.close()
