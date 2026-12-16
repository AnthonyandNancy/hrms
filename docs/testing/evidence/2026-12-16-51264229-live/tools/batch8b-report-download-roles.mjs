import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-16-51264229-live'
const S='A8B_'+new Date().toISOString().replace(/[-:.TZ]/g,'').slice(4,14)
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const res=[]; const rec=(id,n,ok,d)=>{res.push({id,name:n,status:ok?'PASS':'FAIL',detail:d});console.log((ok?'PASS ':'FAIL ')+id+' '+n+' :: '+JSON.stringify(d).slice(0,420))}
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}})
let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}});let j=await r.json();const t=j.data.csrf_token
const raw=async(m,u,d,k)=>{const h={Accept:'application/json','X-CSRF-Token':t};if(d!==undefined)h['Content-Type']='application/json';if(k)h['Idempotency-Key']=k;const rr=await ctx.request.fetch(BASE+u,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b,headers:rr.headers()}}
const get=async u=>{const rr=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b}}
const csv='\ufeff岗位编码,岗位名称,部门编码,职级,编制上限,生效日期,失效日期\n'+`AI_A8B_${S},AI八批补测岗位,ORG-PLATFORM,,1,2026-12-15,\n`
// Fresh export with legal fields -> capture downloadToken/downloadUrl
const code='WORKFORCE_HEADCOUNT'
const exp=await raw('POST','/v1/reporting/exports',{definition_code:code,format:'CSV',purpose:'AUDIT',fields:['employee','employee_no','org_path','status'],filters:{as_of:'2026-12-15'}},`a8b-exp-${S}`)
const ed=exp.body?.data??{}
rec('REPORT-EXPORT','合法导出任务 202 返回 id/downloadToken/downloadUrl',exp.status===202&&!!ed.downloadToken&&!!ed.downloadUrl,{status:exp.status,id:ed.id,hasToken:!!ed.downloadToken,hasUrl:!!ed.downloadUrl,urlScheme:String(ed.downloadUrl||'').slice(0,80)})
if(ed.id){await new Promise(x=>setTimeout(x,1500))}
if(ed.downloadUrl){
 const signed=await ctx.request.get(ed.downloadUrl,{headers:{Accept:'text/csv,*/*'}});const body=await signed.text().catch(()=>'');rec('REPORT-DOWNLOAD-SIGNED','签名 URL 下载 CSV 200 且非空',signed.status()===200&&body.length>20,{status:signed.status(),contentType:signed.headers()['content-type'],len:body.length,preview:body.slice(0,140)})
}
if(ed.id&&ed.downloadToken){
 const tok=await ctx.request.get(`${BASE}/v1/reporting/exports/${ed.id}/download?token=${encodeURIComponent(ed.downloadToken)}`,{headers:{Accept:'text/csv,*/*'}});const body=await tok.text().catch(()=>'');rec('REPORT-DOWNLOAD-TOKEN','downloadToken 下载 CSV 200 且非空',tok.status()===200&&body.length>20,{status:tok.status(),contentType:tok.headers()['content-type'],len:body.length,preview:body.slice(0,140)})
 const noTok=await ctx.request.get(`${BASE}/v1/reporting/exports/${ed.id}/download`,{headers:{Accept:'application/json'}});let nb=null;try{nb=await noTok.json()}catch{};rec('REPORT-DOWNLOAD-NO-TOKEN','无 token 下载被 404/403 拒绝',[403,404].includes(noTok.status()),{status:noTok.status(),code:nb?.code})
}
// role list shape
const roles=await get('/v1/roles?page=1&page_size=50'); const rd=roles.body?.data; const arr=Array.isArray(rd)?rd:(rd?.items??[]); rec('IAM-ROLES','角色列表返回内置角色（响应形状兼容）',roles.status===200&&arr.length>=14&&arr.some(x=>x.code==='HR_ADMIN'),{status:roles.status,keys:rd&&typeof rd==='object'&&!Array.isArray(rd)?Object.keys(rd):'array',count:arr.length})
// User HR preview roles
const prev=await get('/v1/users/2/permissions-preview'); rec('IAM-PREVIEW','用户权限预览可读且含有效页面',prev.status===200&&(prev.body?.data?.accessible_pages?.length??0)>=30,{status:prev.status,pages:prev.body?.data?.accessible_pages?.length,roles:prev.body?.data?.roles})
fs.writeFileSync(`${OUT}/batch8b-report-download-roles.json`,JSON.stringify({generatedAt:new Date().toISOString(),stamp:S,total:res.length,pass:res.filter(x=>x.status==='PASS').length,fail:res.filter(x=>x.status==='FAIL').length,results:res},null,2))
await ctx.close();await browser.close();console.log('SUMMARY',res.length,'PASS',res.filter(x=>x.status==='PASS').length,'FAIL',res.filter(x=>x.status==='FAIL').length)
