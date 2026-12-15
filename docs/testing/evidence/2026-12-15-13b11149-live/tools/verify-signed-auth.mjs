import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
const BASE='http://localhost:5180', S='20261215LIVE9'
const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const ctx=await b.newContext({extraHTTPHeaders:{Accept:'application/json'}})
let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}});let j=await r.json();const csrf=j.data.csrf_token
const h={Accept:'application/json','X-CSRF-Token':csrf,'Idempotency-Key':`doc6-up-${S}`}
const up=await ctx.request.post(BASE+'/v1/employments/1014/document-files',{headers:h,multipart:{category:'OTHER',retention_class:'STANDARD',file:{name:`AI_DOC_${S}.txt`,mimeType:'text/plain',buffer:Buffer.from(`AI全量测试附件内容_${S}\n`)}}});const ub=await up.json();const id=ub.data?.id
const sg=await ctx.request.get(BASE+`/v1/documents/${id}/signed-download`,{headers:{Accept:'application/json'}});const sb=await sg.json();const url=sb.data?.url
const signed=await ctx.request.get(url,{headers:{Accept:'*/*'}});const body=await signed.text().catch(()=> '')
const noSig=await ctx.request.get(BASE+`/v1/documents/${id}/content`,{headers:{Accept:'*/*'}})
const res={id,signStatus:sg.status(),signedAuthStatus:signed.status(),contentMatch:body.includes(`AI全量测试附件内容_${S}`),bodyLen:body.length,noSigStatus:noSig.status()}
const del=await ctx.request.fetch(BASE+`/v1/documents/${id}`,{method:'DELETE',headers:{...h,'Content-Type':'application/json'},data:JSON.stringify({reason:'AI全量测试清理附件'})});res.deleteStatus=del.status()
console.log(JSON.stringify(res,null,2));fs.writeFileSync('docs/testing/evidence/2026-12-15-13b11149-live/DOC-SIGNED-AUTH-VERIFY.json',JSON.stringify({generatedAt:new Date().toISOString(),...res},null,2))
await ctx.close();await b.close()
