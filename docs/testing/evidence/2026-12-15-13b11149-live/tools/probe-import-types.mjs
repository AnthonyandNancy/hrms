import pkg from './imports.cjs'
const { chromium } = pkg
const BASE='http://localhost:5180'
const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const ctx=await b.newContext({extraHTTPHeaders:{Accept:'application/json'}})
let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}}); let j=await r.json(); const csrf=j.data.csrf_token
const rr=await ctx.request.get(BASE+'/v1/imports/types',{headers:{Accept:'application/json'}}); console.log('TYPES',rr.status(),(await rr.text()).slice(0,3500))
for(const t of ['employee','position']){
  const x=await ctx.request.get(BASE+`/v1/imports/types/${t}/template?format=csv`,{headers:{Accept:'text/csv, */*'}}); console.log('TPL',t,x.status(),x.headers()['content-type'],(await x.text()).slice(0,700))
}
await ctx.close(); await b.close()
