import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-13b11149-live', S='20261215LIVE6'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const out=[];const rec=(id,n,ok,d)=>{out.push({id,name:n,status:ok?'PASS':'FAIL',detail:d});console.log((ok?'PASS ':'FAIL ')+id+' '+n+' :: '+JSON.stringify(d).slice(0,440))}
const sql=q=>{try{return execFileSync('docker',['exec','factoryhr-mysql-1','sh','-c','MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"','--',q],{encoding:'utf8'}).trim()}catch{return 'ERR'}}
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'},locale:'zh-CN',timezoneId:'Asia/Shanghai'})
let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}});let j=await r.json();const csrf=j.data.csrf_token
const raw=async(m,u,d,k)=>{const h={Accept:'application/json','X-CSRF-Token':csrf};if(d!==undefined)h['Content-Type']='application/json';if(k)h['Idempotency-Key']=k;const x=await ctx.request.fetch(BASE+u,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let body=null;try{body=await x.json()}catch{}return{status:x.status(),body}}
const multipart=async(u,mp,k)=>{const h={Accept:'application/json','X-CSRF-Token':csrf,'Idempotency-Key':k};const x=await ctx.request.post(BASE+u,{headers:h,multipart:mp});let body=null;try{body=await x.json()}catch{}return{status:x.status(),body}}
const get=async u=>{const x=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let body=null;try{body=await x.json()}catch{}return{status:x.status(),body}}
// import valid position using ORG-PLATFORM
const csv='\ufeff岗位编码,岗位名称,部门编码,职级,编制上限,生效日期,失效日期\n'+`AI_IMP3_${S},AI导入岗位3,ORG-PLATFORM,,2,2026-12-15,\n`+`,AI无编码,NO_SUCH_DEPT,,abc,2026-13-45,\n`
const up=await multipart('/v1/imports/jobs',{type:'positions',mode:'create',file:{name:`AI_IMP3_${S}.csv`,mimeType:'text/csv',buffer:Buffer.from(csv)}},`imp3-up-${S}`);const jid=up.body?.data?.id
rec('IMP3-UPLOAD','上传合法部门编码岗位 CSV 201',up.status===201&&jid>0,{status:up.status,id:jid})
if(jid){
 const v=await raw('POST',`/v1/imports/jobs/${jid}/validate`,{},`imp3-val-${S}`);const vd=v.body?.data??{};const ph=vd.preview_hash??vd.previewHash
 rec('IMP3-VAL','校验 1 有效 1 无效行',v.status===200&&vd.valid_rows===1&&vd.invalid_rows===1,{status:v.status,valid:vd.valid_rows,invalid:vd.invalid_rows,total:vd.total_rows,rows:(vd.rows??[]).map(x=>({n:x.source_row,st:x.validation_status,code:x.error_code}))})
 if(ph){const c=await raw('POST',`/v1/imports/jobs/${jid}/commit`,{preview_hash:ph},`imp3-commit-${S}`);const cd=c.body?.data??{};rec('IMP3-COMMIT','提交导入写入 1 个岗位',c.status===200&&cd.committed_rows===1,{status:c.status,committed:cd.committed_rows,failed:cd.failed_rows,db:sql(`SELECT CONCAT(code,':',title,':',org_unit_id) FROM positions WHERE code='AI_IMP3_${S}';`),reason:cd.reason,fields:cd.fields})}
}
// document upload: inspect error and try documented file field as standard multipart; compare with EmployeeDocumentController store requiring file and calling stageBytes
const doc=await multipart('/v1/employments/1014/documents',{category:'OTHER',retention_class:'STANDARD',file:{name:`AI_DOC_${S}.txt`,mimeType:'text/plain',buffer:Buffer.from('AI附件内容')}},`doc3-${S}`)
rec('DOC3-UPLOAD','员工附件上传（标准 multipart file）',doc.status===201,{status:doc.status,code:doc.body?.code,fields:doc.body?.data?.fields,reason:doc.body?.data?.reason,data:doc.body?.data})
fs.writeFileSync(`${OUT}/batch12-final-fix.json`,JSON.stringify({generatedAt:new Date().toISOString(),results:out},null,2))
await ctx.close();await browser.close()
