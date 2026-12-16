import pkg from './imports.cjs'
import fs from 'node:fs'
const { chromium } = pkg
const BASE='http://localhost:5180'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}})
let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}})
const j=await r.json();const t=j.data.csrf_token
const get=async u=>{const x=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let b=null;try{b=await x.json()}catch{};return{status:x.status(),body:b}}
const runs=await get('/v1/payroll/runs?page=1&page_size=5');const one=await get('/v1/payroll/runs/1');const listItem=(runs.body?.data?.items??[])[0]
const keys=Object.keys(one.body?.data??{})
const out={generatedAt:new Date().toISOString(),detailStatus:one.status,detailKeys:keys,detail:one.body?.data,listItemKeys:listItem?Object.keys(listItem):null,listItem}
fs.writeFileSync('docs/testing/evidence/2026-12-16-51264229-live/payroll-run-contract-probe.json',JSON.stringify(out,null,2))
console.log('detail keys:',keys.join(','));console.log('has payslip_status:',keys.includes('payslip_status'),'disbursement_status:',keys.includes('disbursement_status'),'approval_effect_status:',keys.includes('approval_effect_status'))
console.log('list item keys:',listItem?Object.keys(listItem).join(','):null)
await ctx.close();await browser.close()
