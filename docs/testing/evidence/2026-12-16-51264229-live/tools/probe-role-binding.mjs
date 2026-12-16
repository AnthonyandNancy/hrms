import pkg from './imports.cjs'
const { chromium } = pkg
const BASE='http://localhost:5180'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}})
let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}})
const j=await r.json(); const csrf=j.data.csrf_token
const raw=async(m,u,d,k)=>{const h={Accept:'application/json','X-CSRF-Token':csrf};if(d!==undefined)h['Content-Type']='application/json';if(k)h['Idempotency-Key']=k;const x=await ctx.request.fetch(BASE+u,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await x.json()}catch{}return{status:x.status(),body:b}}
const get=async(u)=>{const x=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let b=null;try{b=await x.json()}catch{}return{status:x.status(),body:b}}
const rb=await get('/v1/users/11/role-bindings'); console.log('RB',JSON.stringify(rb.body?.data??rb.body).slice(0,1400))
for(const [label,payload] of [
 ['valid_to_20261231',{expected_version:rb.body?.data?.expected_version??1,catalog_version:rb.body?.data?.catalog_version??2,bindings:[{role_code:'PAYROLL_APPROVER',valid_from:'2026-12-15',valid_to:'2026-12-31'}],reason:'AI探针有效期内绑定'}],
 ['valid_to_20270114',{expected_version:rb.body?.data?.expected_version??1,catalog_version:rb.body?.data?.catalog_version??2,bindings:[{role_code:'PAYROLL_APPROVER',valid_from:'2026-12-15',valid_to:'2027-01-14'}],reason:'AI探针至授权窗口终点'}],
 ['valid_to_null',{expected_version:rb.body?.data?.expected_version??1,catalog_version:rb.body?.data?.catalog_version??2,bindings:[{role_code:'PAYROLL_APPROVER',valid_from:'2026-12-15',valid_to:null}],reason:'AI探针无限期绑定'}],
]){const x=await raw('PUT','/v1/users/11/role-bindings',payload,`probe-${label}`);console.log(label,x.status,x.body?.code,x.body?.data?.reason,JSON.stringify(x.body?.data?.fields??x.body?.data??{}).slice(0,300))}
await ctx.close();await browser.close()
