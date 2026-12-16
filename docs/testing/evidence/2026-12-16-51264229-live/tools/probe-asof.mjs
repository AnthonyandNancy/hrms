import pkg from './imports.cjs'
const { chromium } = pkg
const BASE='http://localhost:5180'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}})
let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}})
const j=await r.json()
const get=async(url)=>{const x=await ctx.request.get(BASE+url,{headers:{Accept:'application/json'}});let b=null;try{b=await x.json()}catch{}return{status:x.status(),code:b?.code,reason:b?.data?.reason,message:b?.message,total:b?.data?.total}}
for(const d of ['2026-12-15','2026-12-16','2026-12-17','2026-12-31','2027-01-01','2027-01-14','2027-03-01','2028-01-01']){
  const x=await get(`/v1/employees?as_of=${d}&page_size=5`); console.log(d,JSON.stringify(x))
}
await ctx.close();await browser.close()
