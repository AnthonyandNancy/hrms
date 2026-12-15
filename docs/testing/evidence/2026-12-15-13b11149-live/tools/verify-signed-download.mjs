import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-13b11149-live', S='20261215LIVE8'
const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const ctx=await b.newContext({extraHTTPHeaders:{Accept:'application/json'}})
let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}});let j=await r.json();const csrf=j.data.csrf_token
const h={Accept:'application/json','X-CSRF-Token':csrf,'Idempotency-Key':`doc5-up-${S}`}
const up=await ctx.request.post(BASE+'/v1/employments/1014/document-files',{headers:h,multipart:{category:'OTHER',retention_class:'STANDARD',file:{name:`AI_DOC_${S}.txt`,mimeType:'text/plain',buffer:Buffer.from(`AI全量测试附件内容_${S}\n`)}}}); const ub=await up.json(); const id=ub.data?.id
const sg=await ctx.request.get(BASE+`/v1/documents/${id}/signed-download`,{headers:{Accept:'application/json'}}); const sb=await sg.json(); const url=sb.data?.url
const anon=await b.newContext(); const sgOpen=await anon.request.get(url,{headers:{Accept:'*/*'}}); const body=await sgOpen.text().catch(()=> '')
console.log(JSON.stringify({id,signStatus:sg.status(),urlOk:!!url,anonSignedStatus:sgOpen.status(),contentMatch:body.includes(`AI全量测试附件内容_${S}`),bodyLen:body.length,contentType:sgOpen.headers()['content-type']},null,2))
const del=await ctx.request.fetch(BASE+`/v1/documents/${id}`,{method:'DELETE',headers:{...h,'Content-Type':'application/json'},data:JSON.stringify({reason:'AI全量测试清理附件'})}); console.log('delete',del.status())
fs.writeFileSync(`${OUT}/DOC-SIGNED-VERIFY.json`,JSON.stringify({generatedAt:new Date().toISOString(),id,signStatus:sg.status(),urlOk:!!url,anonSignedStatus:sgOpen.status(),contentMatch:body.includes(`AI全量测试附件内容_${S}`),bodyLen:body.length,deleteStatus:del.status()},null,2))
await anon.close(); await ctx.close(); await b.close()
